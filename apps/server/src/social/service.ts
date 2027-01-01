import fs from "node:fs";
import path from "node:path";
import { paths, repoRoot } from "../config.js";
import { broadcast } from "../events.js";
import { normOutput, projectDirOf, projectExists, readMeta } from "../meta.js";
import { HttpError, toRepoRel } from "../util.js";
import {
  SOCIAL_PLATFORMS,
  alreadyPostedTo,
  countActiveForAccount,
  getPostRow,
  insertPost,
  listPendingRemote,
  updatePost,
  failStaleUploads,
  type SocialPlatform,
  type SocialPost,
  type SocialPostStatus,
  type SocialTarget,
  type TiktokOptions,
} from "./store.js";
import * as zernio from "./zernio.js";
import { startEngagementPoller } from "./engagement.js";

/**
 * Nghiệp vụ đăng bài: kiểm tra đầu vào + rào an toàn, tải video lên nhà cung
 * cấp, tạo bài (ngay hoặc theo lịch), rồi theo dõi trạng thái cho tới khi có
 * kết quả cuối. Lịch nằm trên cloud của nhà cung cấp - AIEV tắt thì bài vẫn
 * lên đúng giờ, chỉ trạng thái trong AIEV cập nhật trễ tới lần bật sau.
 */

/** Giờ Việt Nam cố định UTC+7 (không có giờ mùa hè) - dùng để chia "một ngày" */
const VN_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 24 * 3600_000;
/** Đặt lịch phải cách hiện tại ít nhất ngần này, nhà cung cấp cần thời gian xử lý video */
const MIN_LEAD_MS = 5 * 60_000;
const MAX_AHEAD_MS = 90 * DAY_MS;

/** Số bài tối đa mỗi tài khoản mỗi ngày (giờ VN). Đăng dày dễ bị nền tảng bóp tiếp cận. */
export function dailyCap(): number {
  const n = Number(process.env.SOCIAL_DAILY_CAP || 3);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
}

function vnDayRange(atMs: number): { from: string; to: string } {
  const start = Math.floor((atMs + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
  return { from: new Date(start).toISOString(), to: new Date(start + DAY_MS).toISOString() };
}

// ------------------------------------------------------------- Tài khoản

export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  username: string;
  displayName: string;
  avatar: string | null;
  profileUrl: string | null;
  active: boolean;
  needsReconnection: boolean;
  followers: number | null;
}

let accountsCache: { at: number; list: SocialAccount[] } | null = null;
const ACCOUNTS_TTL_MS = 60_000;

export async function listAccounts(force = false): Promise<SocialAccount[]> {
  if (!force && accountsCache && Date.now() - accountsCache.at < ACCOUNTS_TTL_MS) {
    return accountsCache.list;
  }
  const raw = await zernio.listAccounts();
  const list: SocialAccount[] = raw
    .filter((a) => SOCIAL_PLATFORMS.includes(a.platform as SocialPlatform))
    .map((a) => ({
      id: a._id,
      platform: a.platform as SocialPlatform,
      username: a.username ?? "",
      displayName: a.displayName || a.username || a._id,
      avatar: a.profilePicture ?? null,
      profileUrl: a.profileUrl ?? null,
      active: a.isActive !== false,
      needsReconnection: a.needsReconnection === true,
      followers: typeof a.followersCount === "number" ? a.followersCount : null,
    }));
  accountsCache = { at: Date.now(), list };
  return list;
}

export function clearAccountsCache(): void {
  accountsCache = null;
}

// ------------------------------------------------------------- Video nguồn

/**
 * File video final của project. Chỉ chấp nhận file trong outputs/ hoặc thư mục
 * của chính project (cùng rào với routes/publish.ts): meta.json sửa tay trỏ ra
 * .env hay data/ thì không được đem đi đăng.
 */
export function resolveProjectOutput(projectId: string): { abs: string; rel: string } {
  if (!projectExists(projectId)) {
    throw new HttpError(404, "PROJECT_NOT_FOUND", `Không tìm thấy video project "${projectId}"`);
  }
  const rel = normOutput(readMeta(projectId).output);
  if (!rel) {
    throw new HttpError(409, "NO_OUTPUT", "Project chưa có video final - render bản final trước khi đăng");
  }
  const abs = path.resolve(repoRoot, rel);
  const inside = [paths.outputsDir, projectDirOf(projectId)].some((root) =>
    abs.startsWith(path.resolve(root) + path.sep),
  );
  if (!inside || toRepoRel(abs).split("/").some((seg) => seg.startsWith("."))) {
    throw new HttpError(400, "OUTPUT_OUTSIDE", "Đường dẫn video final nằm ngoài vùng cho phép");
  }
  if (!fs.existsSync(abs)) {
    throw new HttpError(409, "NO_OUTPUT", "File video final không còn trên đĩa - render lại bản final");
  }
  return { abs, rel: toRepoRel(abs) };
}

// ------------------------------------------------------------- Tạo bài

export interface CreatePostInput {
  projectId: string;
  accountIds: string[];
  title: string;
  caption: string;
  hashtags: string[];
  /** ISO; null/rỗng = đăng ngay */
  scheduledFor: string | null;
  tiktok?: Partial<TiktokOptions> & { consent?: boolean };
  youtubeVisibility?: "public" | "unlisted" | "private";
  /** Bỏ qua cảnh báo "video này đã đăng lên tài khoản này rồi" */
  allowDuplicate?: boolean;
}

const TIKTOK_PRIVACY = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"];

function cleanHashtags(raw: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const h of raw) {
    const body = String(h).replace(/\s+/g, "").replace(/^#+/, "");
    if (!body) continue;
    const tag = `#${body}`;
    if (seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
    if (out.length >= 30) break;
  }
  return out;
}

const PRIVACY_VI: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Công khai",
  FOLLOWER_OF_CREATOR: "Người theo dõi",
  MUTUAL_FOLLOW_FRIENDS: "Bạn bè",
  SELF_ONLY: "Chỉ mình tôi",
};

/**
 * Mọi rào của một bài đăng, KHÔNG cần đã có video final: duyệt bản nháp kèm lịch
 * đăng (autoplan.ts) phải báo lỗi ngay lúc bấm, không đợi render xong mới báo.
 */
export async function checkPostInput(input: CreatePostInput): Promise<{
  scheduledFor: string | null;
  title: string;
  caption: string;
  hashtags: string[];
  targets: SocialTarget[];
  tiktok: TiktokOptions | undefined;
}> {
  const ids = [...new Set(input.accountIds.filter((s) => typeof s === "string" && s))];
  if (ids.length === 0) throw new HttpError(400, "NO_ACCOUNTS", "Chọn ít nhất một tài khoản để đăng");

  const accounts = await listAccounts();
  const chosen: SocialAccount[] = [];
  for (const id of ids) {
    const acc = accounts.find((a) => a.id === id);
    if (!acc) throw new HttpError(400, "ACCOUNT_NOT_FOUND", `Không tìm thấy tài khoản ${id} - tải lại danh sách`);
    if (!acc.active || acc.needsReconnection) {
      throw new HttpError(409, "ACCOUNT_DISCONNECTED", `Tài khoản ${acc.displayName} cần kết nối lại trên Zernio`);
    }
    chosen.push(acc);
  }

  // Thời điểm đăng
  let scheduledFor: string | null = null;
  if (input.scheduledFor) {
    const t = Date.parse(input.scheduledFor);
    if (!Number.isFinite(t)) throw new HttpError(400, "INVALID_TIME", "Giờ đăng không hợp lệ");
    if (t < Date.now() + MIN_LEAD_MS) {
      throw new HttpError(400, "TIME_TOO_SOON", "Giờ đăng phải sau hiện tại ít nhất 5 phút (hoặc chọn Đăng ngay)");
    }
    if (t > Date.now() + MAX_AHEAD_MS) throw new HttpError(400, "TIME_TOO_FAR", "Chỉ lên lịch trong vòng 90 ngày");
    scheduledFor = new Date(t).toISOString();
  }

  // Rào an toàn: số bài/ngày và đăng trùng
  const cap = dailyCap();
  const day = vnDayRange(scheduledFor ? Date.parse(scheduledFor) : Date.now());
  for (const acc of chosen) {
    const n = countActiveForAccount(acc.id, day.from, day.to);
    if (n >= cap) {
      throw new HttpError(
        409,
        "DAILY_CAP",
        `${acc.displayName} đã có ${n} bài trong ngày đó (giới hạn ${cap}/ngày). Chọn ngày khác hoặc đổi SOCIAL_DAILY_CAP trong .env.`,
      );
    }
    if (!input.allowDuplicate && alreadyPostedTo(input.projectId, acc.id)) {
      throw new HttpError(
        409,
        "DUPLICATE_POST",
        `Video này đã (hoặc sắp) đăng lên ${acc.displayName}. Đăng trùng dễ bị nền tảng đánh spam.`,
      );
    }
  }

  // TikTok: bắt buộc người dùng tự chọn quyền riêng tư + tương tác và xác nhận
  // đồng ý (luật UX của TikTok cho Content Posting API) - không được tự điền mặc định
  let tiktok: TiktokOptions | undefined;
  if (chosen.some((a) => a.platform === "tiktok")) {
    const t = input.tiktok ?? {};
    if (!t.consent) {
      throw new HttpError(400, "TIKTOK_CONSENT", "Phải tick xác nhận đồng ý đăng lên TikTok");
    }
    if (!t.draft && !TIKTOK_PRIVACY.includes(String(t.privacyLevel))) {
      throw new HttpError(400, "TIKTOK_PRIVACY", "Chọn ai được xem video TikTok");
    }
    // Hỏi TikTok tài khoản này được đăng kiểu nào (Business chỉ Công khai).
    // Không hỏi được thì để Zernio tự từ chối như trước - không chặn người dùng.
    // Tương tác tài khoản không cho phép (vd Stitch tắt) → TikTok từ chối cả bài: tự tắt
    const caps = { comment: true, duet: true, stitch: true };
    for (const acc of chosen.filter((a) => a.platform === "tiktok")) {
      let info: zernio.TiktokCreatorInfo | null = null;
      try {
        info = await zernio.getTiktokCreatorInfo(acc.id);
      } catch {
        info = null;
      }
      if (!info) continue;
      caps.comment &&= info.allowComment;
      caps.duet &&= info.allowDuet;
      caps.stitch &&= info.allowStitch;
      if (info.canPostMore === false) {
        throw new HttpError(
          409,
          "TIKTOK_CANNOT_POST",
          `TikTok báo ${acc.displayName} đã chạm giới hạn đăng trong ngày - thử lại sau.`,
        );
      }
      if (!t.draft && info.privacyLevels.length && !info.privacyLevels.includes(String(t.privacyLevel))) {
        const names = info.privacyLevels.map((v) => PRIVACY_VI[v] ?? v).join(", ");
        throw new HttpError(
          400,
          "TIKTOK_PRIVACY_NOT_ALLOWED",
          `${acc.displayName} chỉ cho phép đăng: ${names}. Tài khoản TikTok Business chỉ đăng Công khai được - chọn lại "Ai được xem" hoặc gửi vào bản nháp.`,
        );
      }
    }
    tiktok = {
      privacyLevel: String(t.privacyLevel || "SELF_ONLY"),
      allowComment: t.allowComment === true && caps.comment,
      allowDuet: t.allowDuet === true && caps.duet,
      allowStitch: t.allowStitch === true && caps.stitch,
      draft: t.draft === true,
    };
  }

  const caption = String(input.caption ?? "").trim();
  const title = String(input.title ?? "").trim();
  const hashtags = cleanHashtags(Array.isArray(input.hashtags) ? input.hashtags : []);
  if (!caption && !title) throw new HttpError(400, "EMPTY_CAPTION", "Nhập nội dung bài đăng");
  if (chosen.some((a) => a.platform === "youtube") && !title) {
    throw new HttpError(400, "YOUTUBE_TITLE", "YouTube cần tiêu đề video");
  }

  const targets: SocialTarget[] = chosen.map((a) => ({
    accountId: a.id,
    platform: a.platform,
    label: a.username ? `@${a.username}` : a.displayName,
    status: "pending",
    url: null,
    error: null,
  }));
  return { scheduledFor, title, caption, hashtags, targets, tiktok };
}

export async function createSocialPost(input: CreatePostInput): Promise<SocialPost> {
  const output = resolveProjectOutput(input.projectId);
  const { scheduledFor, title, caption, hashtags, targets, tiktok } = await checkPostInput(input);

  const post = insertPost({
    projectId: input.projectId,
    outputRel: output.rel,
    provider: "zernio",
    status: "uploading",
    scheduledFor,
    title,
    caption,
    hashtags,
    targets,
    options: { tiktok, youtubeVisibility: input.youtubeVisibility ?? "public" },
  });
  notify(post);

  // Tải lên + tạo bài chạy nền: video lớn mất vài phút, không giữ request
  void pushToProvider(post.id, output.abs);
  return post;
}

function buildZernioBody(post: SocialPost, mediaUrl: string): Record<string, unknown> {
  const content = [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n");
  const platforms = post.targets.map((t) => {
    const entry: Record<string, unknown> = { platform: t.platform, accountId: t.accountId };
    if (t.platform === "facebook") {
      entry.platformSpecificData = { contentType: "reel", ...(post.title ? { title: post.title } : {}) };
    } else if (t.platform === "youtube") {
      entry.platformSpecificData = {
        title: post.title.slice(0, 100),
        visibility: post.options.youtubeVisibility ?? "public",
        // Video do AI dựng: khai báo nội dung tổng hợp để YouTube gắn nhãn đúng
        containsSyntheticMedia: true,
      };
    } else if (t.platform === "instagram") {
      entry.platformSpecificData = { shareToFeed: true };
    }
    return entry;
  });

  const body: Record<string, unknown> = {
    content,
    mediaItems: [{ type: "video", url: mediaUrl }],
    platforms,
  };
  // Tag YouTube nằm ở cấp gốc của body (Zernio tự bỏ dấu # và lọc trùng)
  if (post.targets.some((t) => t.platform === "youtube") && post.hashtags.length) {
    body.tags = post.hashtags.map((h) => h.replace(/^#/, ""));
  }
  const tk = post.options.tiktok;
  if (tk) {
    body.tiktokSettings = tk.draft
      ? { draft: true, content_preview_confirmed: true, express_consent_given: true }
      : {
          privacy_level: tk.privacyLevel,
          allow_comment: tk.allowComment,
          allow_duet: tk.allowDuet,
          allow_stitch: tk.allowStitch,
          content_preview_confirmed: true,
          express_consent_given: true,
        };
  }
  if (post.scheduledFor) {
    body.scheduledFor = post.scheduledFor;
    body.timezone = "Asia/Ho_Chi_Minh";
  } else {
    body.publishNow = true;
  }
  return body;
}

async function pushToProvider(postId: string, absFile: string): Promise<void> {
  const post = getPostRow(postId);
  if (!post) return;
  try {
    const media = await zernio.uploadMedia(absFile);
    // Người dùng có thể đã hủy trong lúc đang tải lên
    const fresh = getPostRow(postId);
    if (!fresh || fresh.status === "cancelled") return;
    const remote = await zernio.createPost(buildZernioBody(fresh, media.url));
    const updated = updatePost(postId, { remoteId: remote._id, ...mapRemote(fresh, remote) });
    if (updated) notify(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const updated = updatePost(postId, { status: "failed", error: message });
    if (updated) notify(updated);
  }
}

// ------------------------------------------------------------- Trạng thái

const STATUS_MAP: Record<string, SocialPostStatus> = {
  draft: "scheduled",
  pending_approval: "scheduled",
  scheduled: "scheduled",
  publishing: "publishing",
  published: "published",
  partial: "partial",
  failed: "failed",
  cancelled: "cancelled",
};

function mapRemote(
  local: SocialPost,
  remote: zernio.ZernioPost,
): Pick<SocialPost, "status" | "targets" | "error"> {
  const status = STATUS_MAP[remote.status] ?? local.status;
  const targets = local.targets.map((t) => {
    const r = (remote.platforms ?? []).find(
      (p) => zernio.targetAccountId(p) === t.accountId && p.platform === t.platform,
    );
    if (!r) return t;
    return {
      ...t,
      status: r.status ?? t.status,
      url: r.platformPostUrl ?? t.url,
      error: r.errorMessage ?? null,
    };
  });
  const errors = targets.filter((t) => t.error).map((t) => `${t.label}: ${t.error}`);
  return { status, targets, error: errors.length ? errors.join(" | ") : null };
}

export async function syncPost(id: string): Promise<SocialPost> {
  const post = getPostRow(id);
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài đăng");
  if (!post.remoteId) return post;
  const remote = await zernio.getPost(post.remoteId);
  const updated = updatePost(id, mapRemote(post, remote))!;
  if (updated.status !== post.status || JSON.stringify(updated.targets) !== JSON.stringify(post.targets)) {
    notify(updated);
  }
  return updated;
}

export async function cancelPost(id: string): Promise<SocialPost> {
  const post = getPostRow(id);
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài đăng");
  if (!["uploading", "scheduled", "failed"].includes(post.status)) {
    throw new HttpError(409, "CANNOT_CANCEL", "Bài đã/đang lên nền tảng - xóa trực tiếp trên nền tảng đó");
  }
  if (post.remoteId && post.status === "scheduled") await zernio.deletePost(post.remoteId);
  const updated = updatePost(id, { status: "cancelled" })!;
  notify(updated);
  return updated;
}

export async function retrySocialPost(id: string): Promise<SocialPost> {
  const post = getPostRow(id);
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài đăng");
  if (post.status !== "failed" && post.status !== "partial") {
    throw new HttpError(409, "CANNOT_RETRY", "Chỉ đăng lại được bài lỗi");
  }
  if (post.remoteId) {
    await zernio.retryPost(post.remoteId);
    const updated = updatePost(id, { status: "publishing", error: null })!;
    notify(updated);
    return updated;
  }
  // Lỗi ngay từ bước tải lên: làm lại từ đầu. Giờ cũ đã qua thì đăng ngay.
  const output = resolveProjectOutput(post.projectId);
  const stillFuture = post.scheduledFor && Date.parse(post.scheduledFor) > Date.now() + MIN_LEAD_MS;
  const updated = updatePost(id, {
    status: "uploading",
    error: null,
    scheduledFor: stillFuture ? post.scheduledFor : null,
  })!;
  notify(updated);
  void pushToProvider(id, output.abs);
  return updated;
}

function notify(post: SocialPost): void {
  broadcast("social", { post });
}

// ------------------------------------------------------------- Poller

const POLL_MS = 2 * 60_000;
let pollTimer: NodeJS.Timeout | null = null;
let polling = false;

async function pollOnce(): Promise<void> {
  if (polling || !zernio.zernioConfigured()) return;
  polling = true;
  try {
    const now = Date.now();
    for (const p of listPendingRemote()) {
      // Bài lịch xa chưa cần hỏi - chỉ hỏi khi sắp tới giờ hoặc đang đẩy
      const due = !p.scheduledFor || Date.parse(p.scheduledFor) <= now + 10 * 60_000;
      if (p.status === "scheduled" && !due) continue;
      try {
        await syncPost(p.id);
      } catch (err) {
        console.warn(`[social] Không đồng bộ được bài ${p.id}: ${err instanceof Error ? err.message : err}`);
      }
    }
  } finally {
    polling = false;
  }
}

/** Gọi một lần lúc server khởi động */
export function startSocialPoller(): void {
  const stale = failStaleUploads();
  if (stale > 0) console.warn(`[social] ${stale} bài đang tải lên bị ngắt do server khởi động lại`);
  if (pollTimer) return;
  setTimeout(() => void pollOnce(), 20_000);
  pollTimer = setInterval(() => void pollOnce(), POLL_MS);
  pollTimer.unref();
  startEngagementPoller();
}

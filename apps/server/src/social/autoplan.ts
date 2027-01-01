import { broadcast } from "../events.js";
import { normOutput, projectExists, readMeta } from "../meta.js";
import { generatePublishPack, readPublishPack, type PublishPack } from "../routes/publish.js";
import { HttpError, nowIso } from "../util.js";
import { checkPostInput, createSocialPost, listAccounts, type CreatePostInput } from "./service.js";
import {
  SOCIAL_PLATFORMS,
  deletePostRow,
  getPostRow,
  insertPost,
  listPendingReview,
  socialDb,
  updatePost,
  updatePostContent,
  type SocialPlatform,
  type SocialPost,
  type SocialTarget,
  type TiktokOptions,
} from "./store.js";

/**
 * Kế hoạch đăng theo dự án + bài "Chờ duyệt".
 *
 * Người dùng chọn sẵn kênh và giờ đăng trong trang dự án. Khi render Final
 * xong, AIEV tự soạn caption (Gói xuất bản) và tạo một bài ở trạng thái
 * pending_review - CHƯA gửi gì lên Zernio. Người dùng mở AIEV (kể cả từ điện
 * thoại qua Cloudflare Tunnel), xem video, sửa caption nếu cần, bấm Duyệt thì
 * bài mới thật sự được tải lên và đăng / lên lịch. Không duyệt = không có gì lên mạng.
 */

const db = socialDb();
db.exec(`
  CREATE TABLE IF NOT EXISTS social_plans (
    projectId TEXT PRIMARY KEY,
    value     TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS social_approvals (
    jobId     TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    value     TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
`);

export interface SocialPlan {
  enabled: boolean;
  accountIds: string[];
  /** ISO giờ đăng mong muốn; null = đăng ngay khi duyệt */
  scheduledFor: string | null;
  youtubeVisibility: "public" | "unlisted" | "private";
  /** Gợi ý sẵn cho TikTok - người duyệt vẫn phải tick đồng ý lúc duyệt */
  tiktok: TiktokOptions;
}

/** Phần của kế hoạch đăng thuộc về KÊNH (không phải giờ đăng của một video) */
export type SocialPostOptions = Pick<SocialPlan, "youtubeVisibility" | "tiktok">;

const DEFAULT_PLAN: SocialPlan = {
  enabled: false,
  accountIds: [],
  scheduledFor: null,
  youtubeVisibility: "public",
  tiktok: { privacyLevel: "", allowComment: true, allowDuet: false, allowStitch: false, draft: false },
};

function normPlan(raw: unknown): SocialPlan {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const tk = o.tiktok && typeof o.tiktok === "object" ? (o.tiktok as Record<string, unknown>) : {};
  const when = typeof o.scheduledFor === "string" && Number.isFinite(Date.parse(o.scheduledFor)) ? o.scheduledFor : null;
  return {
    enabled: o.enabled === true,
    accountIds: Array.isArray(o.accountIds)
      ? [...new Set(o.accountIds.filter((x): x is string => typeof x === "string" && !!x))].slice(0, 20)
      : [],
    scheduledFor: when ? new Date(when).toISOString() : null,
    youtubeVisibility: ["public", "unlisted", "private"].includes(String(o.youtubeVisibility))
      ? (o.youtubeVisibility as SocialPlan["youtubeVisibility"])
      : "public",
    tiktok: {
      privacyLevel: typeof tk.privacyLevel === "string" ? tk.privacyLevel : "",
      allowComment: tk.allowComment !== false,
      allowDuet: tk.allowDuet === true,
      allowStitch: tk.allowStitch === true,
      draft: tk.draft === true,
    },
  };
}

export function normPostOptions(raw: unknown): SocialPostOptions {
  const { youtubeVisibility, tiktok } = normPlan(raw);
  return { youtubeVisibility, tiktok };
}

/** Project đã từng lưu kế hoạch đăng chưa - phân biệt "tắt" với "chưa đụng tới" */
export function hasPlan(projectId: string): boolean {
  return db.prepare("SELECT 1 FROM social_plans WHERE projectId = ?").get(projectId) !== undefined;
}

export function getPlan(projectId: string): SocialPlan {
  const r = db.prepare("SELECT value FROM social_plans WHERE projectId = ?").get(projectId) as { value: string } | undefined;
  if (!r) return { ...DEFAULT_PLAN, tiktok: { ...DEFAULT_PLAN.tiktok } };
  try {
    return normPlan(JSON.parse(r.value));
  } catch {
    return { ...DEFAULT_PLAN };
  }
}

export function savePlan(projectId: string, raw: unknown): SocialPlan {
  if (!projectExists(projectId)) throw new HttpError(404, "PROJECT_NOT_FOUND", "Không tìm thấy dự án");
  const plan = normPlan(raw);
  if (plan.enabled && plan.accountIds.length === 0) {
    throw new HttpError(400, "NO_ACCOUNTS", "Chọn ít nhất một kênh để tự tạo bài chờ duyệt");
  }
  db.prepare(
    "INSERT INTO social_plans (projectId, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(projectId) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt",
  ).run(projectId, JSON.stringify(plan), nowIso());
  return plan;
}

// ------------------------------------------- Duyệt bản nháp kèm lịch đăng

/**
 * Người dùng đã xem bản nháp, sửa lời đăng, chọn kênh + giờ rồi bấm "Lên lịch
 * đăng": đó là lời duyệt cho ĐÚNG lần render final vừa xếp hàng, nên gắn vào
 * jobId chứ không gắn vào project. Lần render final nào khác (sửa thêm rồi xuất
 * lại, AI tự xuất) vẫn chỉ ra bài "Chờ duyệt" như cũ.
 */
export async function checkApproval(input: CreatePostInput): Promise<CreatePostInput> {
  const ok = await checkPostInput(input);
  return {
    ...input,
    accountIds: ok.targets.map((t) => t.accountId),
    title: ok.title,
    caption: ok.caption,
    hashtags: ok.hashtags,
    scheduledFor: ok.scheduledFor,
  };
}

export function saveApproval(jobId: string, input: CreatePostInput): void {
  db.prepare("INSERT INTO social_approvals (jobId, projectId, value, createdAt) VALUES (?, ?, ?, ?)").run(
    jobId,
    input.projectId,
    JSON.stringify(input),
    nowIso(),
  );
}

/** Lấy ra là xóa luôn: một lời duyệt chỉ dùng cho một lần đăng */
function takeApproval(jobId: string): CreatePostInput | null {
  const r = db.prepare("SELECT value FROM social_approvals WHERE jobId = ?").get(jobId) as
    | { value: string }
    | undefined;
  if (!r) return null;
  db.prepare("DELETE FROM social_approvals WHERE jobId = ?").run(jobId);
  return JSON.parse(r.value) as CreatePostInput;
}

/** Lịch đăng đang chờ job final xong - null = không có */
export function approvalOf(jobId: string): Pick<CreatePostInput, "accountIds" | "scheduledFor"> | null {
  const r = db.prepare("SELECT value FROM social_approvals WHERE jobId = ?").get(jobId) as
    | { value: string }
    | undefined;
  if (!r) return null;
  const { accountIds, scheduledFor } = JSON.parse(r.value) as CreatePostInput;
  return { accountIds, scheduledFor };
}

// ---------------------------------------------------------- Bài chờ duyệt

const PACK_PRIORITY: SocialPlatform[] = ["tiktok", "facebook", "instagram", "youtube"];

function contentFromPack(
  pack: PublishPack | null,
  platforms: SocialPlatform[],
  fallbackTitle: string,
): { title: string; caption: string; hashtags: string[] } {
  if (!pack || pack.items.length === 0) return { title: fallbackTitle, caption: fallbackTitle, hashtags: [] };
  const order = PACK_PRIORITY.filter((p) => platforms.includes(p));
  const item = order.map((p) => pack.items.find((i) => i.platform === p)).find(Boolean) ?? pack.items[0];
  const yt = pack.items.find((i) => i.platform === "youtube");
  return {
    title: (platforms.includes("youtube") && yt ? yt.title : item.title) || fallbackTitle,
    caption: [item.title, item.description].filter(Boolean).join("\n\n"),
    hashtags: item.hashtags,
  };
}

/** Bỏ `consent`: đó là lời đồng ý cho một lần đăng, không phải cài đặt để lưu */
function pickTiktok(t: CreatePostInput["tiktok"]): Partial<TiktokOptions> {
  const { consent: _consent, ...rest } = t ?? {};
  return rest;
}

function notify(post: SocialPost): void {
  broadcast("social", { post });
}

/**
 * Gọi khi một lần render Final ghi xong meta.output. Chạy nền, không bao giờ
 * ném lỗi ra ngoài: lỗi ở đây không được làm hỏng job render.
 */
export async function onFinalRendered(projectId: string, outputRel: string, jobId: string): Promise<void> {
  try {
    const approved = takeApproval(jobId);
    const plan = getPlan(projectId);
    if (!approved && (!plan.enabled || plan.accountIds.length === 0)) return;

    // Bản render mới thay bản chờ duyệt cũ của cùng dự án
    for (const old of listPendingReview(projectId)) {
      updatePost(old.id, { status: "cancelled", error: "Đã có bản render Final mới hơn" });
    }

    let approvedError: string | null = null;
    if (approved) {
      // Render lâu hơn giờ hẹn → đăng ngay, cùng luật với approvePending
      const late = approved.scheduledFor && Date.parse(approved.scheduledFor) < Date.now() + 5 * 60_000;
      try {
        const posted = await createSocialPost({ ...approved, scheduledFor: late ? null : approved.scheduledFor });
        console.log(`[social] Đã gửi bài ${posted.id} theo lịch người dùng duyệt cho ${projectId}`);
        return;
      } catch (err) {
        // Không đăng được thì đừng làm mất lời đã duyệt: về "Chờ duyệt" kèm lý do
        approvedError = `Chưa đăng được: ${err instanceof Error ? err.message : err}`;
      }
    }
    const accountIds = approved?.accountIds ?? plan.accountIds;

    let accounts: Awaited<ReturnType<typeof listAccounts>> = [];
    try {
      accounts = await listAccounts();
    } catch {
      /* chưa nối Zernio / mạng lỗi - vẫn tạo bài để người dùng thấy, lúc duyệt sẽ báo */
    }
    const targets: SocialTarget[] = accountIds.map((id) => {
      const a = accounts.find((x) => x.id === id);
      return {
        accountId: id,
        platform: (a?.platform ?? "tiktok") as SocialPlatform,
        label: a ? (a.username ? `@${a.username}` : a.displayName) : id,
        status: "pending",
        url: null,
        error: a ? null : "Không tìm thấy tài khoản này trên Zernio",
      };
    });
    const platforms = [...new Set(targets.map((t) => t.platform))].filter((p) => SOCIAL_PLATFORMS.includes(p));

    // Caption: dùng Gói xuất bản có sẵn; chưa có thì nhờ AI soạn (cần transcript)
    let pack = readPublishPack(projectId);
    let note = approvedError;
    if (!pack && !approved) {
      try {
        pack = await generatePublishPack(projectId);
      } catch (err) {
        note = `Chưa soạn được caption tự động: ${err instanceof Error ? err.message : err}`;
      }
    }
    const name = (() => {
      try {
        const m = readMeta(projectId);
        return typeof m.name === "string" && m.name ? m.name : projectId;
      } catch {
        return projectId;
      }
    })();
    const content = approved ?? contentFromPack(pack, platforms, name);

    const post = insertPost({
      projectId,
      outputRel,
      provider: "zernio",
      status: "pending_review",
      scheduledFor: approved ? approved.scheduledFor : plan.scheduledFor,
      title: content.title,
      caption: content.caption,
      hashtags: content.hashtags,
      targets,
      options: {
        tiktok: { ...plan.tiktok, ...pickTiktok(approved?.tiktok) },
        youtubeVisibility: approved?.youtubeVisibility ?? plan.youtubeVisibility,
      },
    });
    const withNote = note ? updatePost(post.id, { error: note }) ?? post : post;
    notify(withNote);
    console.log(`[social] Đã tạo bài chờ duyệt ${post.id} cho ${projectId}`);
  } catch (err) {
    console.warn(`[social] Không tạo được bài chờ duyệt cho ${projectId}: ${err instanceof Error ? err.message : err}`);
  }
}

export interface ApproveInput {
  title?: string;
  caption?: string;
  hashtags?: string[];
  /** ISO; null = đăng ngay */
  scheduledFor?: string | null;
  youtubeVisibility?: "public" | "unlisted" | "private";
  tiktok?: Partial<TiktokOptions> & { consent?: boolean };
}

/** Duyệt: đi qua đúng các rào của luồng đăng thường, rồi gửi lên Zernio */
export async function approvePending(id: string, input: ApproveInput): Promise<SocialPost> {
  const pending = getPostRow(id);
  if (!pending) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài");
  if (pending.status !== "pending_review") throw new HttpError(409, "NOT_PENDING", "Bài này không còn ở trạng thái chờ duyệt");

  // Video phải đúng bản người duyệt đã xem
  const currentRel = (() => {
    try {
      return normOutput(readMeta(pending.projectId).output);
    } catch {
      return null;
    }
  })();
  if (currentRel && currentRel !== pending.outputRel) {
    throw new HttpError(409, "OUTPUT_CHANGED", "Dự án đã có bản render mới hơn - tải lại trang để duyệt bản mới");
  }

  // Giờ đã qua (duyệt muộn) → đăng ngay
  let when = input.scheduledFor === undefined ? pending.scheduledFor : input.scheduledFor;
  if (when && Date.parse(when) < Date.now() + 5 * 60_000) when = null;

  const body: CreatePostInput = {
    projectId: pending.projectId,
    accountIds: pending.targets.map((t) => t.accountId),
    title: input.title ?? pending.title,
    caption: input.caption ?? pending.caption,
    hashtags: input.hashtags ?? pending.hashtags,
    scheduledFor: when,
    youtubeVisibility: input.youtubeVisibility ?? pending.options.youtubeVisibility,
    tiktok: { ...(pending.options.tiktok ?? {}), ...(input.tiktok ?? {}) },
  };
  // Lưu lại phần đã sửa phòng khi bước dưới báo lỗi - người duyệt không phải gõ lại
  updatePostContent(id, {
    title: body.title,
    caption: body.caption,
    hashtags: body.hashtags,
    scheduledFor: when,
    options: {
      ...pending.options,
      youtubeVisibility: body.youtubeVisibility,
      tiktok: { ...(pending.options.tiktok ?? DEFAULT_PLAN.tiktok), ...(input.tiktok ?? {}) } as TiktokOptions,
    },
  });
  const posted = await createSocialPost(body);
  deletePostRow(id);
  return posted;
}

export function rejectPending(id: string): SocialPost {
  const pending = getPostRow(id);
  if (!pending) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài");
  if (pending.status !== "pending_review") throw new HttpError(409, "NOT_PENDING", "Bài này không còn ở trạng thái chờ duyệt");
  const out = updatePost(id, { status: "cancelled", error: "Người dùng bỏ qua, không đăng" })!;
  notify(out);
  return out;
}

export { listPendingReview };

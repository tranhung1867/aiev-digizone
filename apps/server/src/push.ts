import fs from "node:fs";
import path from "node:path";
import * as webpush from "web-push";
import { WebPushError, type PushSubscription } from "web-push";
import { paths } from "./config.js";
import * as db from "./db.js";
import { readMeta } from "./meta.js";
import { HttpError, ensureDir, nowIso } from "./util.js";

/**
 * THÔNG BÁO ĐẨY về điện thoại/trình duyệt: gửi clip xong cất máy, video xong thì
 * máy báo. Đi qua dịch vụ đẩy của chính trình duyệt (Apple, Google, Mozilla,
 * Microsoft); nội dung mã hóa đầu cuối nên các dịch vụ đó không đọc được.
 *
 * Chỉ báo khi CẦN NGƯỜI: video xem được, hoặc AI dừng hẳn. Không báo từng bước -
 * báo nhiều thì người dùng tắt luôn, mất cả tin quan trọng.
 *
 * Mọi đường gửi đều nuốt lỗi: báo là việc phụ, không được làm hỏng render.
 */

interface SavedSubscription {
  subscription: PushSubscription;
  /** Địa chỉ dashboard lúc bật - Apple/Google đòi mọi tin phải khai một địa chỉ liên hệ */
  origin: string;
  lang: Lang;
  createdAt: string;
}

type Lang = "vi" | "en";

interface PushStore {
  vapid: { publicKey: string; privateKey: string };
  subscriptions: SavedSubscription[];
}

const MAX_SUBSCRIPTIONS = 20;
/** Máy tắt hoặc mất mạng quá một ngày thì tin cũ không còn ý nghĩa */
const TTL_SECONDS = 24 * 60 * 60;

/**
 * Chỉ gửi tới dịch vụ đẩy thật. Endpoint do client đưa lên - không chặn thì đây
 * là cửa để sai server gọi vào địa chỉ bất kỳ trong mạng nội bộ.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
  "notify.windows.com",
];

const storeFile = (): string => path.join(paths.dataDir, "push.json");
let cached: PushStore | null = null;

function store(): PushStore {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), "utf8")) as PushStore;
    if (raw.vapid?.publicKey && raw.vapid.privateKey && Array.isArray(raw.subscriptions)) {
      cached = raw;
      return raw;
    }
  } catch {
    // Chưa có file hoặc hỏng - sinh khóa mới. Khóa đổi thì các máy cũ phải bật lại.
  }
  cached = { vapid: webpush.generateVAPIDKeys(), subscriptions: [] };
  save();
  return cached;
}

function save(): void {
  if (!cached) return;
  ensureDir(paths.dataDir);
  // Ghi ra file tạm rồi đổi tên: đứt giữa chừng mà mất khóa là mọi máy ngừng nhận tin
  const tmp = `${storeFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cached, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, storeFile());
}

export function pushPublicKey(): string {
  return store().vapid.publicKey;
}

export function isSubscribed(endpoint: string): boolean {
  return store().subscriptions.some((s) => s.subscription.endpoint === endpoint);
}

function parseSubscription(raw: unknown): PushSubscription {
  const s = (raw ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const bad = () => new HttpError(400, "INVALID_SUBSCRIPTION", "Đăng ký nhận thông báo không hợp lệ");
  if (typeof s.endpoint !== "string" || s.endpoint.length > 2000) throw bad();
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys.auth !== "string") throw bad();
  let url: URL;
  try {
    url = new URL(s.endpoint);
  } catch {
    throw bad();
  }
  const known = PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  if (url.protocol !== "https:" || url.port !== "" || !known) throw bad();
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

export function subscribe(body: Record<string, unknown>): void {
  const subscription = parseSubscription(body.subscription);
  const s = store();
  s.subscriptions = s.subscriptions.filter((x) => x.subscription.endpoint !== subscription.endpoint);
  s.subscriptions.push({
    subscription,
    origin: typeof body.origin === "string" ? body.origin.slice(0, 200) : "",
    lang: body.lang === "en" ? "en" : "vi",
    createdAt: nowIso(),
  });
  s.subscriptions = s.subscriptions.slice(-MAX_SUBSCRIPTIONS);
  save();
}

export function unsubscribe(endpoint: string): void {
  const s = store();
  s.subscriptions = s.subscriptions.filter((x) => x.subscription.endpoint !== endpoint);
  save();
}

/** Đổi mã truy cập: thiết bị lạ có thể đã đăng ký nhận tin, nên mọi máy phải bật lại */
export function clearSubscriptions(): void {
  const s = store();
  s.subscriptions = [];
  save();
}

type Text = Record<Lang, { title: string; body: string }>;

async function sendTo(target: SavedSubscription, text: Text, url: string, tag: string): Promise<void> {
  const { vapid } = store();
  await webpush.sendNotification(
    target.subscription,
    JSON.stringify({ ...text[target.lang], url, tag }),
    {
      TTL: TTL_SECONDS,
      urgency: "high",
      vapidDetails: {
        // Phải là https: hoặc mailto:, và Apple từ chối localhost
        subject: /^https:\/\/(?!localhost)/.test(target.origin)
          ? target.origin
          : "mailto:aiev@example.com",
        ...vapid,
      },
      timeout: 15_000,
    },
  );
}

async function sendAll(text: Text, url: string, tag: string): Promise<void> {
  const targets = [...store().subscriptions];
  await Promise.all(
    targets.map(async (target) => {
      try {
        await sendTo(target, text, url, tag);
      } catch (err) {
        // 404/410 = máy đó đã gỡ ứng dụng hoặc tắt thông báo - bỏ khỏi danh sách
        if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
          unsubscribe(target.subscription.endpoint);
          return;
        }
        console.warn(`[push] không gửi được: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );
}

/** Gửi thử tới đúng máy đang bấm - lỗi thì NÉM để người dùng biết vì sao */
export async function sendTest(endpoint: string): Promise<void> {
  const target = store().subscriptions.find((s) => s.subscription.endpoint === endpoint);
  if (!target) throw new HttpError(404, "NOT_SUBSCRIBED", "Máy này chưa bật thông báo");
  try {
    await sendTo(
      target,
      {
        vi: { title: "Thông báo đã bật", body: "Video xong AIEV sẽ báo ở đây." },
        en: { title: "Notifications are on", body: "AIEV will tell you here when a video is ready." },
      },
      "/",
      "test",
    );
  } catch (err) {
    const status = err instanceof WebPushError ? ` (${err.statusCode})` : "";
    throw new HttpError(
      502,
      "PUSH_FAILED",
      `Dịch vụ thông báo từ chối${status}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export type VideoNotice = "review" | "done" | "revised" | "stuck";

const NOTICES: Record<VideoNotice, (name: string) => Text> = {
  review: (name) => ({
    vi: { title: "Video sẵn sàng duyệt", body: `${name}. Chạm để xem và duyệt.` },
    en: { title: "Video ready to review", body: `${name}. Tap to watch and approve.` },
  }),
  done: (name) => ({
    vi: { title: "Video đã xong", body: `${name}. Chạm để xem bản hoàn chỉnh.` },
    en: { title: "Video finished", body: `${name}. Tap to watch the final version.` },
  }),
  revised: (name) => ({
    vi: { title: "AI làm xong yêu cầu", body: `${name}. Chạm để xem lại.` },
    en: { title: "The AI finished your request", body: `${name}. Tap to take a look.` },
  }),
  stuck: (name) => ({
    vi: { title: "Video đang vướng", body: `${name}. AI đã dừng, cần bạn xem.` },
    en: { title: "Video is stuck", body: `${name}. The AI stopped and needs you.` },
  }),
};

function notifyVideo(projectId: string, notice: VideoNotice): void {
  // Không ai bật thì thôi, đừng sinh khóa vô ích
  if (!cached && !fs.existsSync(storeFile())) return;
  try {
    const name = readMeta(projectId).name || projectId;
    void sendAll(NOTICES[notice](name), `/projects/${encodeURIComponent(projectId)}`, `video-${projectId}`);
  } catch (err) {
    console.warn(`[push] bỏ qua thông báo: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** ideaAuto.ts gọi khi AI vừa viết xong kịch bản trả lời khách */
export function notifyScriptsReady(count: number): void {
  if (!cached && !fs.existsSync(storeFile())) return;
  void sendAll(
    {
      vi: { title: "Có kịch bản chờ duyệt", body: `AI viết ${count} kịch bản trả lời bình luận khách. Chạm để đọc và duyệt.` },
      en: { title: "Scripts to approve", body: `The AI wrote ${count} scripts answering customer comments. Tap to read and approve.` },
    },
    "/ideas",
    "scripts",
  );
}

/** Trò chuyện ngắn thì người dùng còn đang ngồi đó, không cần báo */
const CHAT_NOTIFY_AFTER_MS = 60_000;

/** agent.ts gọi khi phiên AI kết thúc HẲN (không còn lượt tự chạy lại) */
export function notifySessionFinished(sessionId: string, status: db.ChatSessionStatus): void {
  const s = db.getChatSession(sessionId);
  if (!s?.projectId || (status !== "done" && status !== "error")) return;
  if (s.goal === null) {
    const ran = s.runStartedAt ? Date.now() - Date.parse(s.runStartedAt) : 0;
    if (ran < CHAT_NOTIFY_AFTER_MS) return;
  }
  if (status === "error") notifyVideo(s.projectId, "stuck");
  else notifyVideo(s.projectId, s.goal === "final" ? "done" : s.goal === "draft" ? "review" : "revised");
}

/**
 * queue.ts gọi khi job xong/hỏng. Chỉ quan tâm bản final người dùng tự bấm
 * render; phiên AI đang chạy thì nó tự báo lúc xong, báo ở đây nữa là hai lần.
 */
export function notifyJobFinished(job: db.JobRow | undefined): void {
  if (!job || job.type !== "assemble-final") return;
  if (job.status !== "done" && job.status !== "failed") return;
  if (db.hasRunningChatSession(job.projectId)) return;
  notifyVideo(job.projectId, job.status === "done" ? "done" : "stuck");
}

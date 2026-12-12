import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { HttpError } from "../util.js";

/**
 * Client tối giản cho Zernio API v1 (https://docs.zernio.com) - nhà cung cấp
 * trung gian đăng bài lên TikTok / Facebook / Instagram / YouTube.
 *
 * VÌ SAO QUA TRUNG GIAN chứ không gọi thẳng API từng nền tảng: TikTok chỉ cho
 * đăng CÔNG KHAI khi app đã qua audit, và audit từ chối công cụ nội bộ đăng lên
 * tài khoản do chính đội mình quản lý. Zernio đã qua audit. Họ cũng giữ lịch
 * trên cloud, nên tắt máy AIEV bài vẫn lên đúng giờ.
 *
 * Dùng v1 (base https://zernio.com/api/v1) vì tài liệu v1 có đủ ví dụ cho từng
 * nền tảng (tiktokSettings, platformSpecificData). Đổi sang v2 chỉ phải sửa file
 * này - phần còn lại của AIEV chỉ biết tới kiểu dữ liệu trong ./types.ts.
 *
 * Khóa API nằm trong .env (ZERNIO_API_KEY), không bao giờ trả về client.
 */

const BASE_URL = (process.env.ZERNIO_BASE_URL || "https://zernio.com/api/v1").replace(/\/+$/, "");
const TIMEOUT_MS = 60_000;

export function zernioKey(): string {
  return (process.env.ZERNIO_API_KEY ?? "").trim();
}

export function zernioConfigured(): boolean {
  return zernioKey().length > 0;
}

function requireKey(): string {
  const key = zernioKey();
  if (!key) {
    throw new HttpError(
      409,
      "SOCIAL_NOT_CONFIGURED",
      "Chưa nhập Zernio API key - vào trang Mạng xã hội > Kết nối để nhập.",
    );
  }
  return key;
}

/** Lỗi từ Zernio → HttpError tiếng Việt, giữ nguyên câu gốc để dễ tra */
function toHttpError(status: number, body: unknown): HttpError {
  let detail = "";
  if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    const err = o.error;
    if (typeof err === "string") detail = err;
    else if (err && typeof err === "object") {
      const e = err as Record<string, unknown>;
      detail = String(e.message ?? e.code ?? "");
    }
    if (!detail && typeof o.message === "string") detail = o.message;
  }
  if (status === 401 || status === 403) {
    return new HttpError(502, "SOCIAL_AUTH_FAILED", `Zernio từ chối API key (${status}). ${detail}`.trim());
  }
  if (status === 429) {
    return new HttpError(429, "SOCIAL_RATE_LIMITED", `Zernio báo vượt giới hạn, thử lại sau ít phút. ${detail}`.trim());
  }
  if (status === 402) {
    return new HttpError(402, "SOCIAL_PLAN_LIMIT", `Gói Zernio hiện tại không cho phép thao tác này. ${detail}`.trim());
  }
  return new HttpError(502, "SOCIAL_PROVIDER_ERROR", `Zernio trả lỗi ${status}. ${detail}`.trim());
}

async function call<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  pathname: string,
  body?: unknown,
  /** Mã HTTP được coi là "chưa có dữ liệu" thay vì lỗi (vd 202 số liệu đang đồng bộ) */
  softStatuses: number[] = [],
): Promise<T> {
  const key = requireKey();
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  // Idempotency-Key cho lệnh ghi: mạng chập chờn mà fetch thử lại thì không đăng trùng
  if (method === "POST") headers["Idempotency-Key"] = crypto.randomUUID();

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new HttpError(
      502,
      "SOCIAL_NETWORK",
      `Không gọi được Zernio: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
  }
  if (softStatuses.includes(res.status)) return { __status: res.status, ...(parsed as object) } as T;
  if (!res.ok) throw toHttpError(res.status, parsed);
  return parsed as T;
}

// ------------------------------------------------------------------ Accounts

export interface ZernioAccount {
  _id: string;
  platform: string;
  username?: string;
  displayName?: string | null;
  profilePicture?: string | null;
  profileUrl?: string | null;
  isActive?: boolean;
  needsReconnection?: boolean;
  followersCount?: number;
}

export async function listAccounts(): Promise<ZernioAccount[]> {
  const out = await call<{ accounts?: ZernioAccount[] }>("GET", "/accounts?limit=100");
  return Array.isArray(out?.accounts) ? out.accounts : [];
}

// ------------------------------------------------------- TikTok creator info

/**
 * Quyền đăng thật của một tài khoản TikTok, hỏi TikTok qua Zernio
 * (GET /accounts/{id}/tiktok/creator-info). Tài khoản Business chỉ có
 * PUBLIC_TO_EVERYONE - chọn "Chỉ mình tôi" sẽ bị TikTok trả 400 lúc đăng.
 */
export interface TiktokCreatorInfo {
  privacyLevels: string[];
  canPostMore: boolean | null;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  maxVideoDurationSec: number | null;
}

const creatorCache = new Map<string, { at: number; info: TiktokCreatorInfo }>();
const CREATOR_TTL_MS = 10 * 60_000;

export async function getTiktokCreatorInfo(accountId: string): Promise<TiktokCreatorInfo> {
  const hit = creatorCache.get(accountId);
  if (hit && Date.now() - hit.at < CREATOR_TTL_MS) return hit.info;
  type Setting = { enabled?: boolean } | null | undefined;
  const raw = await call<{
    creator?: { canPostMore?: boolean };
    privacyLevels?: { value?: string }[];
    postingLimits?: {
      maxVideoDurationSec?: number;
      interactionSettings?: { allow_comment?: Setting; allow_duet?: Setting; allow_stitch?: Setting };
    };
  }>("GET", `/accounts/${encodeURIComponent(accountId)}/tiktok/creator-info?mediaType=video`);
  const inter = raw?.postingLimits?.interactionSettings ?? {};
  const on = (x: Setting) => !!x && x.enabled !== false;
  const info: TiktokCreatorInfo = {
    privacyLevels: (raw?.privacyLevels ?? []).map((p) => String(p?.value ?? "")).filter(Boolean),
    canPostMore: typeof raw?.creator?.canPostMore === "boolean" ? raw.creator.canPostMore : null,
    allowComment: on(inter.allow_comment),
    allowDuet: on(inter.allow_duet),
    allowStitch: on(inter.allow_stitch),
    maxVideoDurationSec:
      typeof raw?.postingLimits?.maxVideoDurationSec === "number" ? raw.postingLimits.maxVideoDurationSec : null,
  };
  creatorCache.set(accountId, { at: Date.now(), info });
  return info;
}

// --------------------------------------------------------------------- Media

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".m4v": "video/x-m4v",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/**
 * Tải một file trên máy lên kho của Zernio, trả URL công khai để gắn vào bài.
 * 3 bước theo tài liệu: presign → PUT bytes thẳng lên storage (KHÔNG gửi
 * Authorization) → dùng publicUrl. URL upload sống 1 giờ, file sống 7 ngày.
 * Stream từ đĩa chứ không đọc cả file vào RAM - video final có thể vài trăm MB.
 */
export async function uploadMedia(absFile: string): Promise<{ url: string; type: "video" | "image" }> {
  const ext = path.extname(absFile).toLowerCase();
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) {
    throw new HttpError(400, "SOCIAL_MEDIA_TYPE", `Định dạng ${ext || "(không có đuôi)"} chưa hỗ trợ để đăng`);
  }
  const size = fs.statSync(absFile).size;
  const presign = await call<{ uploadUrl?: string; publicUrl?: string }>("POST", "/media/presign", {
    filename: path.basename(absFile),
    contentType,
    size,
  });
  if (!presign?.uploadUrl || !presign.publicUrl) {
    throw new HttpError(502, "SOCIAL_PROVIDER_ERROR", "Zernio không trả uploadUrl/publicUrl khi presign");
  }

  let res: Response;
  try {
    res = await fetch(presign.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType, "Content-Length": String(size) },
      body: Readable.toWeb(fs.createReadStream(absFile)) as unknown as BodyInit,
      // Node fetch bắt buộc khai báo duplex khi body là stream
      duplex: "half",
      signal: AbortSignal.timeout(30 * 60_000),
    } as RequestInit & { duplex: "half" });
  } catch (err) {
    throw new HttpError(
      502,
      "SOCIAL_UPLOAD_FAILED",
      `Tải video lên Zernio thất bại: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new HttpError(502, "SOCIAL_UPLOAD_FAILED", `Storage của Zernio trả lỗi ${res.status} khi tải video lên`);
  }
  return { url: presign.publicUrl, type: contentType.startsWith("video/") ? "video" : "image" };
}

// --------------------------------------------------------------------- Posts

export interface ZernioPlatformTarget {
  platform: string;
  accountId: string | { _id?: string };
  status?: string;
  platformPostId?: string | null;
  platformPostUrl?: string | null;
  publishedAt?: string | null;
  errorMessage?: string | null;
}

export interface ZernioPost {
  _id: string;
  status: string;
  scheduledFor?: string | null;
  platforms?: ZernioPlatformTarget[];
}

export async function createPost(body: Record<string, unknown>): Promise<ZernioPost> {
  const out = await call<{ post?: ZernioPost }>("POST", "/posts", body);
  if (!out?.post?._id) {
    throw new HttpError(502, "SOCIAL_PROVIDER_ERROR", "Zernio không trả về id bài đăng");
  }
  return out.post;
}

export async function getPost(id: string): Promise<ZernioPost> {
  const out = await call<{ post?: ZernioPost }>("GET", `/posts/${encodeURIComponent(id)}`);
  if (!out?.post?._id) {
    throw new HttpError(502, "SOCIAL_PROVIDER_ERROR", "Zernio trả bài đăng không hợp lệ");
  }
  return out.post;
}

export async function deletePost(id: string): Promise<void> {
  await call("DELETE", `/posts/${encodeURIComponent(id)}`);
}

export async function retryPost(id: string): Promise<void> {
  await call("POST", `/posts/${encodeURIComponent(id)}/retry`);
}

/** accountId trong platforms[] có thể là chuỗi hoặc object đã populate */
export function targetAccountId(t: ZernioPlatformTarget): string {
  if (typeof t.accountId === "string") return t.accountId;
  return t.accountId?._id ?? "";
}

// ----------------------------------------------------------------- Analytics

export interface ZernioMetrics {
  impressions?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  clicks?: number;
  views?: number;
  follows?: number;
  engagementRate?: number;
  lastUpdated?: string;
}

export interface ZernioPlatformAnalytics {
  platform: string;
  accountId?: string;
  platformPostId?: string | null;
  platformPostUrl?: string | null;
  syncStatus?: string;
  analytics?: ZernioMetrics;
}

/**
 * Số liệu một bài (theo id Zernio). null = đang đồng bộ (202) hoặc bài lỗi ở mọi
 * nền tảng (424). Zernio tự đồng bộ ~1 giờ/lần nên gọi dày hơn không được gì.
 */
export async function getPostAnalytics(postId: string): Promise<ZernioPlatformAnalytics[] | null> {
  const out = await call<{ __status?: number; platformAnalytics?: ZernioPlatformAnalytics[] }>(
    "GET",
    `/analytics?postId=${encodeURIComponent(postId)}`,
    undefined,
    [202, 424],
  );
  if (out?.__status) return null;
  return Array.isArray(out?.platformAnalytics) ? out.platformAnalytics : [];
}

// ------------------------------------------------------------------ Comments

export interface ZernioComment {
  id: string;
  message?: string;
  createdTime?: string;
  from?: { id?: string; name?: string; username?: string; isOwner?: boolean };
  likeCount?: number;
  replyCount?: number;
  replies?: ZernioComment[];
  platform?: string;
  url?: string | null;
  parentId?: string | null;
  isHidden?: boolean;
  canReply?: boolean;
  canHide?: boolean;
}

/** Bình luận của một bài trên một tài khoản (postId = id Zernio, tự quy đổi) */
export async function listComments(postId: string, accountId: string): Promise<ZernioComment[]> {
  const out: ZernioComment[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const qs = new URLSearchParams({ accountId, limit: "100" });
    if (cursor) qs.set("cursor", cursor);
    const r = await call<{ comments?: ZernioComment[]; pagination?: { hasMore?: boolean; cursor?: string } }>(
      "GET",
      `/inbox/comments/${encodeURIComponent(postId)}?${qs}`,
    );
    out.push(...(Array.isArray(r?.comments) ? r.comments : []));
    if (!r?.pagination?.hasMore || !r.pagination.cursor) break;
    cursor = r.pagination.cursor;
  }
  return out;
}

export async function replyComment(
  postId: string,
  accountId: string,
  commentId: string,
  message: string,
): Promise<void> {
  await call("POST", `/inbox/comments/${encodeURIComponent(postId)}`, { accountId, commentId, message });
}

export async function hideComment(postId: string, accountId: string, commentId: string): Promise<void> {
  await call("POST", `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/hide`, {
    accountId,
  });
}

export async function unhideComment(postId: string, accountId: string, commentId: string): Promise<void> {
  await call("DELETE", `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/hide`, {
    accountId,
  });
}

/** Nhắn riêng cho người bình luận (Messenger/Instagram/TikTok VN; mỗi bình luận một lần) */
export async function privateReply(
  postId: string,
  accountId: string,
  commentId: string,
  message: string,
): Promise<void> {
  await call(
    "POST",
    `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/private-reply`,
    { accountId, message },
  );
}

import path from "node:path";
import fs from "node:fs";
import Database from "better-sqlite3";
import { nanoid } from "nanoid";
import { paths } from "../config.js";
import { nowIso } from "../util.js";

/**
 * Lưu bài đăng mạng xã hội trong một file SQLite RIÊNG (data/social.sqlite),
 * không đụng app.sqlite: module social tách hẳn khỏi phần lõi để bản cập nhật
 * AIEV gốc khó ghi đè, và xóa file này là gỡ sạch tính năng.
 */

fs.mkdirSync(paths.dataDir, { recursive: true });
const db = new Database(path.join(paths.dataDir, "social.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS social_posts (
    id           TEXT PRIMARY KEY,
    projectId    TEXT NOT NULL,
    outputRel    TEXT NOT NULL,
    provider     TEXT NOT NULL DEFAULT 'zernio',
    remoteId     TEXT,
    status       TEXT NOT NULL,
    scheduledFor TEXT,
    title        TEXT NOT NULL DEFAULT '',
    caption      TEXT NOT NULL DEFAULT '',
    hashtags     TEXT NOT NULL DEFAULT '[]',
    targets      TEXT NOT NULL DEFAULT '[]',
    options      TEXT NOT NULL DEFAULT '{}',
    error        TEXT,
    createdAt    TEXT NOT NULL,
    updatedAt    TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_social_posts_sched ON social_posts (scheduledFor);
  CREATE INDEX IF NOT EXISTS idx_social_posts_project ON social_posts (projectId);
  CREATE INDEX IF NOT EXISTS idx_social_posts_status ON social_posts (status);
`);

export type SocialPlatform = "tiktok" | "facebook" | "instagram" | "youtube";
export const SOCIAL_PLATFORMS: SocialPlatform[] = ["tiktok", "facebook", "instagram", "youtube"];

/**
 * pending_review = AIEV tự tạo sau khi render Final, CHƯA gửi đi - chờ người duyệt
 * uploading  = AIEV đang tải video lên nhà cung cấp (chưa có remoteId)
 * scheduled  = đã nằm trên lịch của nhà cung cấp, chờ tới giờ
 * publishing = tới giờ, đang đẩy lên nền tảng
 * published / partial / failed / cancelled = kết quả cuối
 */
export type SocialPostStatus =
  | "pending_review"
  | "uploading"
  | "scheduled"
  | "publishing"
  | "published"
  | "partial"
  | "failed"
  | "cancelled";

export interface SocialTarget {
  accountId: string;
  platform: SocialPlatform;
  /** Tên hiển thị lúc đăng - để lịch vẫn đọc được khi tài khoản đã bị gỡ */
  label: string;
  status: string;
  url: string | null;
  error: string | null;
}

export interface TiktokOptions {
  privacyLevel: string;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  /** Gửi vào hộp thư nháp của TikTok thay vì đăng thẳng */
  draft: boolean;
}

export interface SocialPostOptions {
  tiktok?: TiktokOptions;
  youtubeVisibility?: "public" | "unlisted" | "private";
}

export interface SocialPost {
  id: string;
  projectId: string;
  outputRel: string;
  provider: string;
  remoteId: string | null;
  status: SocialPostStatus;
  /** ISO UTC; null = đăng ngay */
  scheduledFor: string | null;
  title: string;
  caption: string;
  hashtags: string[];
  targets: SocialTarget[];
  options: SocialPostOptions;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  id: string;
  projectId: string;
  outputRel: string;
  provider: string;
  remoteId: string | null;
  status: string;
  scheduledFor: string | null;
  title: string;
  caption: string;
  hashtags: string;
  targets: string;
  options: string;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    const v = JSON.parse(raw) as T;
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function fromRow(r: Row): SocialPost {
  return {
    ...r,
    status: r.status as SocialPostStatus,
    hashtags: parseJson<string[]>(r.hashtags, []),
    targets: parseJson<SocialTarget[]>(r.targets, []),
    options: parseJson<SocialPostOptions>(r.options, {}),
  };
}

export function insertPost(
  p: Omit<SocialPost, "id" | "createdAt" | "updatedAt" | "remoteId" | "error">,
): SocialPost {
  const now = nowIso();
  const id = nanoid(12);
  db.prepare(
    `INSERT INTO social_posts (id, projectId, outputRel, provider, remoteId, status, scheduledFor,
       title, caption, hashtags, targets, options, error, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(
    id,
    p.projectId,
    p.outputRel,
    p.provider,
    p.status,
    p.scheduledFor,
    p.title,
    p.caption,
    JSON.stringify(p.hashtags),
    JSON.stringify(p.targets),
    JSON.stringify(p.options),
    now,
    now,
  );
  return getPostRow(id)!;
}

export function getPostRow(id: string): SocialPost | null {
  const r = db.prepare("SELECT * FROM social_posts WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

export function updatePost(
  id: string,
  patch: Partial<Pick<SocialPost, "remoteId" | "status" | "targets" | "error" | "scheduledFor">>,
): SocialPost | null {
  const cur = getPostRow(id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  db.prepare(
    `UPDATE social_posts SET remoteId = ?, status = ?, targets = ?, error = ?, scheduledFor = ?, updatedAt = ?
     WHERE id = ?`,
  ).run(
    next.remoteId,
    next.status,
    JSON.stringify(next.targets),
    next.error,
    next.scheduledFor,
    nowIso(),
    id,
  );
  return getPostRow(id);
}

export function deletePostRow(id: string): void {
  db.prepare("DELETE FROM social_posts WHERE id = ?").run(id);
}

/**
 * Bài trong khoảng thời gian [from, to) theo giờ đăng; bài "đăng ngay" (scheduledFor
 * null) xếp theo lúc tạo. Sắp xếp theo thời điểm hiển thị trên lịch.
 */
export function listPosts(filter: { from?: string; to?: string; projectId?: string }): SocialPost[] {
  const where: string[] = [];
  const args: string[] = [];
  const when = "COALESCE(scheduledFor, createdAt)";
  if (filter.from) {
    where.push(`${when} >= ?`);
    args.push(filter.from);
  }
  if (filter.to) {
    where.push(`${when} < ?`);
    args.push(filter.to);
  }
  if (filter.projectId) {
    where.push("projectId = ?");
    args.push(filter.projectId);
  }
  const sql = `SELECT * FROM social_posts ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY ${when} ASC LIMIT 1000`;
  return (db.prepare(sql).all(...args) as Row[]).map(fromRow);
}

/** Bài còn đang chờ kết quả - poller hỏi lại nhà cung cấp */
export function listPendingRemote(): SocialPost[] {
  return (
    db
      .prepare(
        "SELECT * FROM social_posts WHERE remoteId IS NOT NULL AND status IN ('scheduled', 'publishing') ORDER BY COALESCE(scheduledFor, createdAt) ASC LIMIT 200",
      )
      .all() as Row[]
  ).map(fromRow);
}

/** Bài kẹt ở 'uploading' khi server tắt giữa chừng → đánh failed lúc khởi động */
export function failStaleUploads(): number {
  const r = db
    .prepare(
      "UPDATE social_posts SET status = 'failed', error = 'Server khởi động lại khi đang tải video lên - bấm Đăng lại.', updatedAt = ? WHERE status = 'uploading'",
    )
    .run(nowIso());
  return r.changes;
}

/**
 * Số bài còn hiệu lực (không tính failed/cancelled) của một tài khoản trong
 * khoảng [from, to) - dùng cho giới hạn số bài mỗi ngày.
 */
export function countActiveForAccount(accountId: string, from: string, to: string): number {
  const rows = db
    .prepare(
      `SELECT targets FROM social_posts
       WHERE status NOT IN ('failed', 'cancelled', 'pending_review')
         AND COALESCE(scheduledFor, createdAt) >= ? AND COALESCE(scheduledFor, createdAt) < ?`,
    )
    .all(from, to) as Array<{ targets: string }>;
  let n = 0;
  for (const r of rows) {
    if (parseJson<SocialTarget[]>(r.targets, []).some((t) => t.accountId === accountId)) n++;
  }
  return n;
}

/** Project này đã (hoặc sắp) lên tài khoản này chưa - chặn đăng trùng vô ý */
export function alreadyPostedTo(projectId: string, accountId: string): boolean {
  const rows = db
    .prepare(
      "SELECT targets FROM social_posts WHERE projectId = ? AND status NOT IN ('failed', 'cancelled', 'pending_review')",
    )
    .all(projectId) as Array<{ targets: string }>;
  return rows.some((r) => parseJson<SocialTarget[]>(r.targets, []).some((t) => t.accountId === accountId));
}

/** Dùng chung file social.sqlite cho các bảng Pha 2-3 (social/engagement.ts) */
export function socialDb(): Database.Database {
  return db;
}

/** Bài đã lên (published/partial) có remoteId, giờ đăng >= since - cho đồng bộ số liệu/bình luận */
export function listPublishedSince(sinceIso: string): SocialPost[] {
  return (
    db
      .prepare(
        `SELECT * FROM social_posts WHERE remoteId IS NOT NULL AND status IN ('published', 'partial')
           AND COALESCE(scheduledFor, createdAt) >= ? ORDER BY COALESCE(scheduledFor, createdAt) DESC LIMIT 500`,
      )
      .all(sinceIso) as Row[]
  ).map(fromRow);
}

/** Bài đang chờ duyệt (mới nhất trước) */
export function listPendingReview(projectId?: string): SocialPost[] {
  const rows = projectId
    ? db.prepare("SELECT * FROM social_posts WHERE status = 'pending_review' AND projectId = ? ORDER BY createdAt DESC").all(projectId)
    : db.prepare("SELECT * FROM social_posts WHERE status = 'pending_review' ORDER BY createdAt DESC LIMIT 100").all();
  return (rows as Row[]).map(fromRow);
}

/** Ghi đè nội dung bài khi người duyệt sửa trước khi đăng */
export function updatePostContent(
  id: string,
  patch: Partial<Pick<SocialPost, "title" | "caption" | "hashtags" | "options" | "targets" | "scheduledFor">>,
): SocialPost | null {
  const cur = getPostRow(id);
  if (!cur) return null;
  const n = { ...cur, ...patch };
  db.prepare(
    "UPDATE social_posts SET title = ?, caption = ?, hashtags = ?, options = ?, targets = ?, scheduledFor = ?, updatedAt = ? WHERE id = ?",
  ).run(n.title, n.caption, JSON.stringify(n.hashtags), JSON.stringify(n.options), JSON.stringify(n.targets), n.scheduledFor, nowIso(), id);
  return getPostRow(id);
}

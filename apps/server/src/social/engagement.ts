import { nanoid } from "nanoid";
import { broadcast } from "../events.js";
import { HttpError, nowIso } from "../util.js";
import {
  classifyByAi,
  classifyByRules,
  normalizeVi,
  type Classification,
  type CommentCategory,
} from "./classify.js";
import { getPostRow, listPublishedSince, socialDb, type SocialPost } from "./store.js";
import * as zernio from "./zernio.js";

/**
 * Pha 2-3: số liệu theo bài, bình luận (hàng đợi Tương tác), Bộ lọc bình luận
 * độc hại và Khách hàng tiềm năng. Dữ liệu nằm chung data/social.sqlite.
 *
 * Rào an toàn của Bộ lọc:
 * - Chỉ ẨN (ẩn được bỏ ẩn), không bao giờ XÓA bình luận của khách.
 * - Chỉ tự ẩn nhóm toxic/spam với độ chắc >= ngưỡng; khiếu nại, câu hỏi,
 *   khách tiềm năng KHÔNG BAO GIỜ bị ẩn tự động.
 * - Mặc định chế độ "gợi ý": AIEV chỉ đánh dấu, người bấm ẩn.
 * - Mọi lần ẩn / bỏ ẩn đều ghi nhật ký.
 */

const db = socialDb();

db.exec(`
  CREATE TABLE IF NOT EXISTS post_metrics (
    postId          TEXT NOT NULL,
    accountId       TEXT NOT NULL,
    platform        TEXT NOT NULL,
    impressions     INTEGER NOT NULL DEFAULT 0,
    reach           INTEGER NOT NULL DEFAULT 0,
    views           INTEGER NOT NULL DEFAULT 0,
    likes           INTEGER NOT NULL DEFAULT 0,
    comments        INTEGER NOT NULL DEFAULT 0,
    shares          INTEGER NOT NULL DEFAULT 0,
    saves           INTEGER NOT NULL DEFAULT 0,
    clicks          INTEGER NOT NULL DEFAULT 0,
    follows         INTEGER NOT NULL DEFAULT 0,
    engagementRate  REAL NOT NULL DEFAULT 0,
    url             TEXT,
    syncedAt        TEXT NOT NULL,
    PRIMARY KEY (postId, accountId)
  );
  CREATE TABLE IF NOT EXISTS social_comments (
    key            TEXT PRIMARY KEY,
    postId         TEXT NOT NULL,
    accountId      TEXT NOT NULL,
    platform       TEXT NOT NULL,
    commentId      TEXT NOT NULL,
    parentId       TEXT,
    authorId       TEXT,
    authorName     TEXT NOT NULL DEFAULT '',
    message        TEXT NOT NULL DEFAULT '',
    createdTime    TEXT,
    likeCount      INTEGER NOT NULL DEFAULT 0,
    url            TEXT,
    isHidden       INTEGER NOT NULL DEFAULT 0,
    canReply       INTEGER NOT NULL DEFAULT 1,
    canHide        INTEGER NOT NULL DEFAULT 0,
    category       TEXT NOT NULL DEFAULT 'other',
    confidence     REAL NOT NULL DEFAULT 0,
    reason         TEXT NOT NULL DEFAULT '',
    classifiedBy   TEXT NOT NULL DEFAULT 'rule',
    suggestedReply TEXT,
    status         TEXT NOT NULL DEFAULT 'new',
    replyText      TEXT,
    repliedAt      TEXT,
    fetchedAt      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sc_status ON social_comments (status);
  CREATE INDEX IF NOT EXISTS idx_sc_post ON social_comments (postId);
  CREATE TABLE IF NOT EXISTS leads (
    id          TEXT PRIMARY KEY,
    commentKey  TEXT UNIQUE,
    postId      TEXT,
    projectId   TEXT,
    platform    TEXT NOT NULL DEFAULT '',
    name        TEXT NOT NULL DEFAULT '',
    authorId    TEXT,
    phone       TEXT,
    email       TEXT,
    need        TEXT,
    score       INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'new',
    note        TEXT NOT NULL DEFAULT '',
    message     TEXT NOT NULL DEFAULT '',
    url         TEXT,
    createdAt   TEXT NOT NULL,
    updatedAt   TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_leads_status ON leads (status);
  CREATE TABLE IF NOT EXISTS moderation_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    commentKey TEXT NOT NULL,
    action     TEXT NOT NULL,
    category   TEXT NOT NULL,
    reason     TEXT NOT NULL DEFAULT '',
    actor      TEXT NOT NULL,
    ok         INTEGER NOT NULL,
    error      TEXT,
    at         TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS social_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// ------------------------------------------------------------------ Settings

export type BouncerMode = "off" | "suggest" | "auto";

export interface BouncerSettings {
  mode: BouncerMode;
  /** Ngưỡng độ chắc để tự ẩn (chế độ auto) */
  minConfidence: number;
  customBlock: string[];
  competitors: string[];
  /** Tên thương hiệu + giọng văn dùng cho AI gợi ý trả lời */
  brand: string;
  tone: string;
  /** Dùng AI phân loại phần luật không chắc + viết gợi ý trả lời */
  aiClassify: boolean;
}

const DEFAULT_SETTINGS: BouncerSettings = {
  mode: "suggest",
  minConfidence: 0.85,
  customBlock: [],
  competitors: [],
  brand: "Digizone",
  tone: "thân thiện, chuyên nghiệp",
  aiClassify: true,
};

function cleanList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out = new Set<string>();
  for (const x of v) {
    const s = String(x ?? "").trim().slice(0, 60);
    if (s) out.add(s);
    if (out.size >= 300) break;
  }
  return [...out];
}

export function getSettings(): BouncerSettings {
  const r = db.prepare("SELECT value FROM social_settings WHERE key = 'bouncer'").get() as
    | { value: string }
    | undefined;
  if (!r) return { ...DEFAULT_SETTINGS };
  try {
    return normalizeSettings(JSON.parse(r.value));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function normalizeSettings(raw: unknown): BouncerSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const mode = ["off", "suggest", "auto"].includes(String(o.mode)) ? (o.mode as BouncerMode) : DEFAULT_SETTINGS.mode;
  const conf = Number(o.minConfidence);
  return {
    mode,
    minConfidence: Number.isFinite(conf) ? Math.max(0.6, Math.min(0.99, conf)) : DEFAULT_SETTINGS.minConfidence,
    customBlock: cleanList(o.customBlock),
    competitors: cleanList(o.competitors),
    brand: typeof o.brand === "string" && o.brand.trim() ? o.brand.trim().slice(0, 80) : DEFAULT_SETTINGS.brand,
    tone: typeof o.tone === "string" && o.tone.trim() ? o.tone.trim().slice(0, 120) : DEFAULT_SETTINGS.tone,
    aiClassify: typeof o.aiClassify === "boolean" ? o.aiClassify : DEFAULT_SETTINGS.aiClassify,
  };
}

export function saveSettings(patch: unknown): BouncerSettings {
  const next = normalizeSettings({ ...getSettings(), ...(patch && typeof patch === "object" ? patch : {}) });
  db.prepare(
    "INSERT INTO social_settings (key, value) VALUES ('bouncer', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(next));
  return next;
}

// ------------------------------------------------------------------- Metrics

export interface PostMetricsRow {
  postId: string;
  accountId: string;
  platform: string;
  impressions: number;
  reach: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  follows: number;
  engagementRate: number;
  url: string | null;
  syncedAt: string;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export async function syncMetricsFor(post: SocialPost): Promise<number> {
  if (!post.remoteId) return 0;
  const data = await zernio.getPostAnalytics(post.remoteId);
  if (!data) return 0;
  const stmt = db.prepare(
    `INSERT INTO post_metrics (postId, accountId, platform, impressions, reach, views, likes, comments, shares,
       saves, clicks, follows, engagementRate, url, syncedAt)
     VALUES (@postId, @accountId, @platform, @impressions, @reach, @views, @likes, @comments, @shares,
       @saves, @clicks, @follows, @engagementRate, @url, @syncedAt)
     ON CONFLICT(postId, accountId) DO UPDATE SET platform = excluded.platform, impressions = excluded.impressions,
       reach = excluded.reach, views = excluded.views, likes = excluded.likes, comments = excluded.comments,
       shares = excluded.shares, saves = excluded.saves, clicks = excluded.clicks, follows = excluded.follows,
       engagementRate = excluded.engagementRate, url = COALESCE(excluded.url, post_metrics.url),
       syncedAt = excluded.syncedAt`,
  );
  let n = 0;
  for (const pa of data) {
    // Khớp về target của bài: ưu tiên accountId, không có thì theo nền tảng
    const target =
      post.targets.find((t) => pa.accountId && t.accountId === pa.accountId) ??
      post.targets.find((t) => t.platform === pa.platform);
    if (!target) continue;
    const m = pa.analytics ?? {};
    const views = num(m.views);
    const engaged = num(m.likes) + num(m.comments) + num(m.shares) + num(m.saves);
    // Tự tính khi nền tảng không trả tỷ lệ tương tác: tương tác / (lượt xem || hiển thị)
    const base = views || num(m.impressions) || num(m.reach);
    const rate = num(m.engagementRate) || (base ? (engaged / base) * 100 : 0);
    stmt.run({
      postId: post.id,
      accountId: target.accountId,
      platform: target.platform,
      impressions: num(m.impressions),
      reach: num(m.reach),
      views,
      likes: num(m.likes),
      comments: num(m.comments),
      shares: num(m.shares),
      saves: num(m.saves),
      clicks: num(m.clicks),
      follows: num(m.follows),
      engagementRate: Math.round(rate * 100) / 100,
      url: pa.platformPostUrl ?? target.url ?? null,
      syncedAt: nowIso(),
    });
    n++;
  }
  return n;
}

export function metricsFor(postIds: string[]): PostMetricsRow[] {
  if (postIds.length === 0) return [];
  const out: PostMetricsRow[] = [];
  for (let i = 0; i < postIds.length; i += 500) {
    const chunk = postIds.slice(i, i + 500);
    out.push(
      ...(db
        .prepare(`SELECT * FROM post_metrics WHERE postId IN (${chunk.map(() => "?").join(",")})`)
        .all(...chunk) as PostMetricsRow[]),
    );
  }
  return out;
}

function lastMetricsSync(postId: string): number {
  const r = db.prepare("SELECT MAX(syncedAt) AS t FROM post_metrics WHERE postId = ?").get(postId) as {
    t: string | null;
  };
  return r?.t ? Date.parse(r.t) : 0;
}

// ------------------------------------------------------------------ Comments

export type CommentStatus = "new" | "replied" | "done" | "hidden";

export interface SocialComment {
  key: string;
  postId: string;
  accountId: string;
  platform: string;
  commentId: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string;
  message: string;
  createdTime: string | null;
  likeCount: number;
  url: string | null;
  isHidden: boolean;
  canReply: boolean;
  canHide: boolean;
  category: CommentCategory;
  confidence: number;
  reason: string;
  classifiedBy: "rule" | "ai";
  suggestedReply: string | null;
  status: CommentStatus;
  replyText: string | null;
  repliedAt: string | null;
  fetchedAt: string;
  /** Gắn thêm khi trả về web */
  postTitle?: string;
  projectId?: string;
}

interface CommentRow extends Omit<SocialComment, "isHidden" | "canReply" | "canHide"> {
  isHidden: number;
  canReply: number;
  canHide: number;
}

function commentFromRow(r: CommentRow): SocialComment {
  return { ...r, isHidden: !!r.isHidden, canReply: !!r.canReply, canHide: !!r.canHide };
}

export function getComment(key: string): SocialComment | null {
  const r = db.prepare("SELECT * FROM social_comments WHERE key = ?").get(key) as CommentRow | undefined;
  return r ? commentFromRow(r) : null;
}

/** Thứ tự ưu tiên trong hàng đợi: khiếu nại → khách tiềm năng → câu hỏi → cần lọc → còn lại */
const PRIORITY: Record<CommentCategory, number> = {
  complaint: 0,
  lead: 1,
  question: 2,
  toxic: 3,
  spam: 3,
  positive: 4,
  other: 5,
};

export function listComments(filter: {
  status?: string;
  category?: string;
  postId?: string;
  limit?: number;
}): SocialComment[] {
  const where: string[] = [];
  const args: string[] = [];
  if (filter.status && filter.status !== "all") {
    where.push("status = ?");
    args.push(filter.status);
  }
  if (filter.category && filter.category !== "all") {
    where.push("category = ?");
    args.push(filter.category);
  }
  if (filter.postId) {
    where.push("postId = ?");
    args.push(filter.postId);
  }
  const limit = Math.max(1, Math.min(1000, filter.limit ?? 300));
  const rows = (
    db
      .prepare(
        `SELECT * FROM social_comments ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
         ORDER BY COALESCE(createdTime, fetchedAt) DESC LIMIT ${limit}`,
      )
      .all(...args) as CommentRow[]
  ).map(commentFromRow);
  rows.sort(
    (a, b) =>
      (a.status === "new" ? 0 : 1) - (b.status === "new" ? 0 : 1) ||
      PRIORITY[a.category] - PRIORITY[b.category] ||
      String(b.createdTime ?? b.fetchedAt).localeCompare(String(a.createdTime ?? a.fetchedAt)),
  );
  const titles = new Map<string, { title: string; projectId: string }>();
  for (const c of rows) {
    if (!titles.has(c.postId)) {
      const p = getPostRow(c.postId);
      titles.set(c.postId, { title: p?.title || p?.caption.slice(0, 60) || "", projectId: p?.projectId ?? "" });
    }
    const t = titles.get(c.postId)!;
    c.postTitle = t.title;
    c.projectId = t.projectId;
  }
  return rows;
}

export function commentCounts(): Record<string, number> {
  const rows = db
    .prepare("SELECT category, COUNT(*) AS n FROM social_comments WHERE status = 'new' GROUP BY category")
    .all() as Array<{ category: string; n: number }>;
  const out: Record<string, number> = { total: 0 };
  for (const r of rows) {
    out[r.category] = r.n;
    out.total += r.n;
  }
  return out;
}

function setCommentStatus(key: string, patch: Partial<Pick<SocialComment, "status" | "replyText" | "repliedAt" | "isHidden">>) {
  const cur = getComment(key);
  if (!cur) return null;
  const n = { ...cur, ...patch };
  db.prepare("UPDATE social_comments SET status = ?, replyText = ?, repliedAt = ?, isHidden = ? WHERE key = ?").run(
    n.status,
    n.replyText,
    n.repliedAt,
    n.isHidden ? 1 : 0,
    key,
  );
  return getComment(key);
}

function logModeration(
  c: SocialComment,
  action: "hide" | "unhide" | "flag",
  actor: "auto" | "user",
  ok: boolean,
  error: string | null = null,
) {
  db.prepare(
    "INSERT INTO moderation_log (commentKey, action, category, reason, actor, ok, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(c.key, action, c.category, c.reason, actor, ok ? 1 : 0, error, nowIso());
}

export interface ModerationEntry {
  id: number;
  commentKey: string;
  action: string;
  category: string;
  reason: string;
  actor: string;
  ok: boolean;
  error: string | null;
  at: string;
  authorName?: string;
  message?: string;
  platform?: string;
}

export function moderationLog(limit = 200): ModerationEntry[] {
  const rows = db
    .prepare(
      `SELECT m.*, c.authorName, c.message, c.platform FROM moderation_log m
       LEFT JOIN social_comments c ON c.key = m.commentKey ORDER BY m.id DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(1000, limit))) as Array<Omit<ModerationEntry, "ok"> & { ok: number }>;
  return rows.map((r) => ({ ...r, ok: !!r.ok }));
}

function remoteIdOf(c: SocialComment): string {
  const p = getPostRow(c.postId);
  if (!p?.remoteId) throw new HttpError(409, "POST_NOT_REMOTE", "Bài gốc không còn trên nhà cung cấp");
  return p.remoteId;
}

export async function replyTo(key: string, message: string, privately = false): Promise<SocialComment> {
  const c = getComment(key);
  if (!c) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
  const text = message.trim().slice(0, 2000);
  if (!text) throw new HttpError(400, "EMPTY_REPLY", "Nội dung trả lời trống");
  const remote = remoteIdOf(c);
  if (privately) await zernio.privateReply(remote, c.accountId, c.commentId, text);
  else await zernio.replyComment(remote, c.accountId, c.commentId, text);
  const out = setCommentStatus(key, {
    status: "replied",
    replyText: privately ? `[Nhắn riêng] ${text}` : text,
    repliedAt: nowIso(),
  })!;
  if (c.category === "lead") {
    db.prepare("UPDATE leads SET status = 'contacted', updatedAt = ? WHERE commentKey = ? AND status = 'new'").run(
      nowIso(),
      key,
    );
  }
  notify();
  return out;
}

export async function setHidden(key: string, hidden: boolean, actor: "auto" | "user" = "user"): Promise<SocialComment> {
  const c = getComment(key);
  if (!c) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
  const remote = remoteIdOf(c);
  try {
    if (hidden) await zernio.hideComment(remote, c.accountId, c.commentId);
    else await zernio.unhideComment(remote, c.accountId, c.commentId);
    logModeration(c, hidden ? "hide" : "unhide", actor, true);
  } catch (err) {
    logModeration(c, hidden ? "hide" : "unhide", actor, false, err instanceof Error ? err.message : String(err));
    throw err;
  }
  const out = setCommentStatus(key, { isHidden: hidden, status: hidden ? "hidden" : "new" })!;
  notify();
  return out;
}

export function markDone(key: string, done = true): SocialComment | null {
  const out = setCommentStatus(key, { status: done ? "done" : "new" });
  notify();
  return out;
}

/** Người dùng sửa nhóm phân loại (luật/AI sai) */
export function recategorize(key: string, category: CommentCategory): SocialComment | null {
  const c = getComment(key);
  if (!c) return null;
  db.prepare("UPDATE social_comments SET category = ?, confidence = 1, reason = ?, classifiedBy = 'rule' WHERE key = ?").run(
    category,
    "Người dùng sửa tay",
    key,
  );
  const next = getComment(key)!;
  if (category === "lead") upsertLeadFromComment(next, null);
  notify();
  return next;
}

// --------------------------------------------------------------------- Leads

export type LeadStatus = "new" | "contacted" | "won" | "lost";

export interface Lead {
  id: string;
  commentKey: string | null;
  postId: string | null;
  projectId: string | null;
  platform: string;
  name: string;
  authorId: string | null;
  phone: string | null;
  email: string | null;
  need: string | null;
  score: number;
  status: LeadStatus;
  note: string;
  message: string;
  url: string | null;
  createdAt: string;
  updatedAt: string;
}

function upsertLeadFromComment(c: SocialComment, cls: Classification | null): void {
  const post = getPostRow(c.postId);
  const existing = db.prepare("SELECT id FROM leads WHERE commentKey = ?").get(c.key) as { id: string } | undefined;
  if (existing) return;
  const now = nowIso();
  db.prepare(
    `INSERT INTO leads (id, commentKey, postId, projectId, platform, name, authorId, phone, email, need, score,
       status, note, message, url, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', '', ?, ?, ?, ?)`,
  ).run(
    nanoid(12),
    c.key,
    c.postId,
    post?.projectId ?? null,
    c.platform,
    c.authorName,
    c.authorId,
    cls?.phone ?? null,
    cls?.email ?? null,
    cls?.need ?? null,
    cls?.leadScore ?? 50,
    c.message.slice(0, 1000),
    c.url,
    now,
    now,
  );
}

export function listLeads(filter: { status?: string } = {}): Lead[] {
  const st = filter.status && filter.status !== "all" ? filter.status : null;
  return db
    .prepare(
      `SELECT * FROM leads ${st ? "WHERE status = ?" : ""} ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END, score DESC, createdAt DESC LIMIT 2000`,
    )
    .all(...(st ? [st] : [])) as Lead[];
}

export function updateLead(id: string, patch: Record<string, unknown>): Lead | null {
  const cur = db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Lead | undefined;
  if (!cur) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  const status = ["new", "contacted", "won", "lost"].includes(String(patch.status))
    ? (patch.status as LeadStatus)
    : cur.status;
  const next = {
    name: str(patch.name, 120) ?? cur.name,
    phone: str(patch.phone, 30) ?? cur.phone,
    email: str(patch.email, 120) ?? cur.email,
    need: str(patch.need, 300) ?? cur.need,
    note: str(patch.note, 2000) ?? cur.note,
    status,
  };
  db.prepare("UPDATE leads SET name = ?, phone = ?, email = ?, need = ?, note = ?, status = ?, updatedAt = ? WHERE id = ?").run(
    next.name,
    next.phone || null,
    next.email || null,
    next.need || null,
    next.note,
    next.status,
    nowIso(),
    id,
  );
  return db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Lead;
}

/** Xóa hẳn (khách yêu cầu xóa dữ liệu cá nhân - Nghị định 13/2023) */
export function deleteLead(id: string): boolean {
  return db.prepare("DELETE FROM leads WHERE id = ?").run(id).changes > 0;
}

export function leadsCountByPost(): Map<string, number> {
  const rows = db.prepare("SELECT postId, COUNT(*) AS n FROM leads WHERE postId IS NOT NULL GROUP BY postId").all() as Array<{
    postId: string;
    n: number;
  }>;
  return new Map(rows.map((r) => [r.postId, r.n]));
}

// ---------------------------------------------------------------------- Sync

function flatten(list: zernio.ZernioComment[], parentId: string | null = null): zernio.ZernioComment[] {
  const out: zernio.ZernioComment[] = [];
  for (const c of list) {
    if (!c?.id) continue;
    out.push({ ...c, parentId: c.parentId ?? parentId });
    if (Array.isArray(c.replies) && c.replies.length) out.push(...flatten(c.replies, c.id));
  }
  return out;
}

/** Đồng bộ bình luận một bài, phân loại bình luận mới, chạy Bộ lọc. Trả số bình luận mới. */
export async function syncCommentsFor(post: SocialPost, settings = getSettings()): Promise<number> {
  if (!post.remoteId) return 0;
  const fresh: SocialComment[] = [];
  const insert = db.prepare(
    `INSERT INTO social_comments (key, postId, accountId, platform, commentId, parentId, authorId, authorName, message,
       createdTime, likeCount, url, isHidden, canReply, canHide, status, fetchedAt)
     VALUES (@key, @postId, @accountId, @platform, @commentId, @parentId, @authorId, @authorName, @message,
       @createdTime, @likeCount, @url, @isHidden, @canReply, @canHide, @status, @fetchedAt)
     ON CONFLICT(key) DO UPDATE SET likeCount = excluded.likeCount, isHidden = excluded.isHidden,
       canReply = excluded.canReply, canHide = excluded.canHide`,
  );
  for (const target of post.targets) {
    if (target.status === "failed" || target.status === "cancelled") continue;
    let list: zernio.ZernioComment[];
    try {
      list = flatten(await zernio.listComments(post.remoteId, target.accountId));
    } catch (err) {
      console.warn(`[social] Không lấy được bình luận ${post.id}/${target.platform}: ${err instanceof Error ? err.message : err}`);
      continue;
    }
    for (const c of list) {
      if (c.from?.isOwner) continue; // bình luận của chính trang
      const key = `${target.accountId}:${c.id}`;
      const isNew = !getComment(key);
      insert.run({
        key,
        postId: post.id,
        accountId: target.accountId,
        platform: c.platform || target.platform,
        commentId: c.id,
        parentId: c.parentId ?? null,
        authorId: c.from?.id ?? null,
        authorName: (c.from?.name || c.from?.username || "").slice(0, 120),
        message: String(c.message ?? "").slice(0, 4000),
        createdTime: c.createdTime ?? null,
        likeCount: num(c.likeCount),
        url: c.url ?? null,
        isHidden: c.isHidden ? 1 : 0,
        canReply: c.canReply === false ? 0 : 1,
        canHide: c.canHide ? 1 : 0,
        status: c.isHidden ? "hidden" : "new",
        fetchedAt: nowIso(),
      });
      if (isNew) fresh.push(getComment(key)!);
    }
  }
  if (fresh.length) await classifyAndAct(fresh, settings);
  return fresh.length;
}

async function classifyAndAct(fresh: SocialComment[], settings: BouncerSettings): Promise<void> {
  const results = new Map<string, Classification>();
  const unsure: SocialComment[] = [];
  for (const c of fresh) {
    const norm = normalizeVi(c.message.trim());
    const repeat = c.authorId
      ? (
          db
            .prepare("SELECT message FROM social_comments WHERE authorId = ? AND postId = ?")
            .all(c.authorId, c.postId) as Array<{ message: string }>
        ).filter((r) => normalizeVi(r.message.trim()) === norm).length
      : 0;
    const r = classifyByRules(c.message, {
      customBlock: settings.customBlock,
      competitors: settings.competitors,
      repeatCount: repeat,
    });
    if (r) results.set(c.key, r);
    // AI xem lại: luật không chắc, hoặc nhóm cần câu trả lời mẫu
    const needsReply = r && ["lead", "question", "complaint"].includes(r.category);
    if (!r || r.confidence < 0.7 || needsReply) unsure.push(c);
  }
  if (settings.aiClassify && unsure.length) {
    for (let i = 0; i < unsure.length; i += 40) {
      const batch = unsure.slice(i, i + 40);
      const ai = await classifyByAi(
        batch.map((c) => ({ key: c.key, message: c.message, platform: c.platform })),
        { brand: settings.brand, tone: settings.tone },
      );
      for (const [key, a] of ai) {
        const rule = results.get(key);
        // Luật chắc (>= 0.8) giữ nhóm, AI chỉ bổ sung câu trả lời gợi ý / nhu cầu
        if (rule && rule.confidence >= 0.8) {
          results.set(key, {
            ...rule,
            suggestedReply: a.suggestedReply,
            need: a.need ?? rule.need,
            leadScore: rule.category === "lead" ? Math.max(rule.leadScore, a.leadScore) : rule.leadScore,
          });
        } else {
          // Khiếu nại theo luật không bao giờ bị AI hạ thành toxic/spam
          if (rule?.category === "complaint" && (a.category === "toxic" || a.category === "spam")) {
            results.set(key, { ...rule, suggestedReply: a.suggestedReply });
          } else results.set(key, a);
        }
      }
    }
  }
  const upd = db.prepare(
    "UPDATE social_comments SET category = ?, confidence = ?, reason = ?, classifiedBy = ?, suggestedReply = ? WHERE key = ?",
  );
  for (const c of fresh) {
    const cls = results.get(c.key) ?? {
      category: "other" as CommentCategory,
      confidence: 0.5,
      reason: "Không khớp luật nào",
      by: "rule" as const,
      leadScore: 0,
      phone: null,
      email: null,
      need: null,
      suggestedReply: null,
    };
    upd.run(cls.category, cls.confidence, cls.reason, cls.by, cls.suggestedReply, c.key);
    const cur = getComment(c.key)!;
    if (cls.category === "lead") upsertLeadFromComment(cur, cls);
    if ((cls.category === "toxic" || cls.category === "spam") && !cur.isHidden && settings.mode !== "off") {
      const canAuto = settings.mode === "auto" && cur.canHide && cls.confidence >= settings.minConfidence;
      if (canAuto) {
        try {
          await setHidden(cur.key, true, "auto");
        } catch {
          /* đã ghi nhật ký lỗi */
        }
      } else {
        logModeration(cur, "flag", "auto", true);
      }
    }
  }
  notify();
}

/** Người dùng bấm "Làm mới" trên một bài, hoặc poller */
export async function syncPostEngagement(postId: string): Promise<{ metrics: number; newComments: number }> {
  const post = getPostRow(postId);
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài đăng");
  const metrics = await syncMetricsFor(post);
  const newComments = await syncCommentsFor(post);
  return { metrics, newComments };
}

function notify(): void {
  broadcast("social-engagement", { counts: commentCounts() });
}

// -------------------------------------------------------------------- Poller

const COMMENTS_EVERY_MS = 10 * 60_000;
const METRICS_EVERY_MS = 60 * 60_000;
const DAY_MS = 24 * 3600_000;
let timer: NodeJS.Timeout | null = null;
let running = false;
let lastCommentsRun = 0;

async function tick(): Promise<void> {
  if (running || !zernio.zernioConfigured()) return;
  running = true;
  try {
    const now = Date.now();
    // Số liệu: bài <= 60 ngày, mỗi bài tối đa 1 lần/giờ (Zernio cũng chỉ cập nhật ~1 giờ/lần)
    for (const p of listPublishedSince(new Date(now - 60 * DAY_MS).toISOString())) {
      if (now - lastMetricsSync(p.id) < METRICS_EVERY_MS - 60_000) continue;
      try {
        await syncMetricsFor(p);
      } catch (err) {
        console.warn(`[social] Lỗi đồng bộ số liệu ${p.id}: ${err instanceof Error ? err.message : err}`);
      }
    }
    // Bình luận: bài <= 30 ngày, 10 phút/lần
    if (now - lastCommentsRun >= COMMENTS_EVERY_MS - 30_000) {
      lastCommentsRun = now;
      const settings = getSettings();
      for (const p of listPublishedSince(new Date(now - 30 * DAY_MS).toISOString()).slice(0, 60)) {
        try {
          await syncCommentsFor(p, settings);
        } catch (err) {
          console.warn(`[social] Lỗi đồng bộ bình luận ${p.id}: ${err instanceof Error ? err.message : err}`);
        }
      }
    }
  } finally {
    running = false;
  }
}

export function startEngagementPoller(): void {
  if (timer) return;
  setTimeout(() => void tick(), 60_000);
  timer = setInterval(() => void tick(), 5 * 60_000);
  timer.unref();
}

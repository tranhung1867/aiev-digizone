import { Router } from "express";
import { upsertEnvVar } from "../config.js";
import { hasRunningChatSession, listJobs, type JobRow } from "../db.js";
import { readMeta } from "../meta.js";
import { HttpError } from "../util.js";
import { enqueueProjectRender } from "./timeline.js";
import {
  cancelPost,
  clearAccountsCache,
  createSocialPost,
  dailyCap,
  listAccounts,
  retrySocialPost,
  syncPost,
  type CreatePostInput,
} from "../social/service.js";
import { getPostRow, listPosts } from "../social/store.js";
import { getTiktokCreatorInfo, listAccounts as zernioListAccounts, zernioKey } from "../social/zernio.js";
import {
  commentCounts,
  deleteLead,
  getSettings,
  listComments,
  listLeads,
  markDone,
  moderationLog,
  recategorize,
  replyTo,
  saveSettings,
  setHidden,
  syncPostEngagement,
  updateLead,
} from "../social/engagement.js";
import { buildReport, reportCsv, toCsv } from "../social/reports.js";
import {
  approvalOf,
  approvePending,
  checkApproval,
  getPlan,
  listPendingReview,
  rejectPending,
  saveApproval,
  savePlan,
} from "../social/autoplan.js";
import { COMMENT_CATEGORIES, type CommentCategory } from "../social/classify.js";

/**
 * Mạng xã hội (trang /social): kết nối nhà cung cấp, danh sách tài khoản,
 * đăng ngay / lên lịch video final của project, lịch đăng.
 * Chi tiết hợp đồng: docs/API.md mục "Mạng xã hội".
 */
const router = Router();

function activeFinalJob(projectId: string): JobRow | undefined {
  return listJobs(100, projectId).find(
    (j) => j.type === "assemble-final" && (j.status === "queued" || j.status === "running"),
  );
}

function maskKey(key: string): string {
  if (key.length <= 12) return `${key.slice(0, 3)}…`;
  return `${key.slice(0, 6)}…${key.slice(-4)}`;
}

// GET /api/social/status → { configured, provider, maskedKey, dailyCap }
router.get("/status", (_req, res) => {
  const key = zernioKey();
  res.json({
    provider: "zernio",
    configured: key.length > 0,
    maskedKey: key ? maskKey(key) : null,
    dailyCap: dailyCap(),
  });
});

// PUT /api/social/key { key } → thử key với Zernio rồi mới lưu vào .env
router.put("/key", async (req, res) => {
  const key = typeof req.body?.key === "string" ? req.body.key.trim() : "";
  if (!key || /\s/.test(key) || key.length > 500) {
    throw new HttpError(400, "INVALID_KEY", "API key không hợp lệ");
  }
  const previous = process.env.ZERNIO_API_KEY;
  process.env.ZERNIO_API_KEY = key;
  try {
    await zernioListAccounts();
  } catch (err) {
    if (previous === undefined) delete process.env.ZERNIO_API_KEY;
    else process.env.ZERNIO_API_KEY = previous;
    throw err;
  }
  upsertEnvVar("ZERNIO_API_KEY", key);
  clearAccountsCache();
  res.json({ configured: true, maskedKey: maskKey(key) });
});

// DELETE /api/social/key → gỡ key khỏi .env
router.delete("/key", (_req, res) => {
  upsertEnvVar("ZERNIO_API_KEY", null);
  delete process.env.ZERNIO_API_KEY;
  clearAccountsCache();
  res.status(204).end();
});

// GET /api/social/accounts?refresh=1 → { accounts }
router.get("/accounts", async (req, res) => {
  const accounts = await listAccounts(req.query.refresh === "1");
  res.json({ accounts });
});

// GET /api/social/accounts/:id/tiktok-info → { info } quyền đăng thật của tài khoản TikTok
router.get("/accounts/:id/tiktok-info", async (req, res) => {
  const info = await getTiktokCreatorInfo(String(req.params.id));
  res.json({ info });
});

function isoParam(v: unknown): string | undefined {
  if (typeof v !== "string" || !v) return undefined;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) throw new HttpError(400, "INVALID_TIME", "Tham số thời gian không hợp lệ");
  return new Date(t).toISOString();
}

// GET /api/social/posts?from&to&projectId → { posts }
router.get("/posts", (req, res) => {
  const posts = listPosts({
    from: isoParam(req.query.from),
    to: isoParam(req.query.to),
    projectId: typeof req.query.projectId === "string" ? req.query.projectId : undefined,
  });
  res.json({ posts });
});

function postInput(raw: unknown, projectId: string): CreatePostInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  return {
    projectId,
    accountIds: Array.isArray(b.accountIds) ? b.accountIds.map(String) : [],
    title: typeof b.title === "string" ? b.title : "",
    caption: typeof b.caption === "string" ? b.caption : "",
    hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : [],
    scheduledFor: typeof b.scheduledFor === "string" && b.scheduledFor ? b.scheduledFor : null,
    tiktok: b.tiktok && typeof b.tiktok === "object" ? (b.tiktok as CreatePostInput["tiktok"]) : undefined,
    youtubeVisibility: ["public", "unlisted", "private"].includes(String(b.youtubeVisibility))
      ? (b.youtubeVisibility as CreatePostInput["youtubeVisibility"])
      : undefined,
    allowDuplicate: b.allowDuplicate === true,
  };
}

// POST /api/social/posts → 202 { post } (tải lên + tạo bài chạy nền, theo dõi qua SSE "social")
router.post("/posts", async (req, res) => {
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId : "";
  if (!projectId) throw new HttpError(400, "NO_PROJECT", "Chọn video project để đăng");
  const post = await createSocialPost(postInput(req.body, projectId));
  res.status(202).json({ post });
});

// POST /api/social/projects/:projectId/approve-draft { như /posts } → 202 { jobs }
// Duyệt bản nháp kèm lịch đăng: xếp render final, XONG thì đăng đúng như đã chọn.
// Các rào của bài đăng được soát ngay ở đây, trước khi tốn công render.
router.post("/projects/:projectId/approve-draft", async (req, res) => {
  const { projectId } = req.params;
  readMeta(projectId); // ném 404 nếu không có
  const input = await checkApproval(postInput(req.body, projectId));
  if (hasRunningChatSession(projectId)) {
    throw new HttpError(409, "AGENT_BUSY", "AI đang sửa video này - đợi xong rồi duyệt");
  }
  if (activeFinalJob(projectId)) {
    throw new HttpError(409, "RENDER_BUSY", "Video này đang xuất bản hoàn chỉnh rồi");
  }
  const jobs = enqueueProjectRender(projectId, "final");
  saveApproval(jobs[jobs.length - 1].id, input);
  res.status(202).json({ jobs });
});

// GET /api/social/projects/:projectId/approval → { approval: { accountIds, scheduledFor } | null }
// Lịch đăng đang chờ bản final render xong
router.get("/projects/:projectId/approval", (req, res) => {
  const job = activeFinalJob(req.params.projectId);
  res.json({ approval: job ? approvalOf(job.id) : null });
});

// GET /api/social/posts/:id → { post }
router.get("/posts/:id", (req, res) => {
  const post = getPostRow(req.params.id);
  if (!post) throw new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài đăng");
  res.json({ post });
});

// POST /api/social/posts/:id/sync → hỏi lại nhà cung cấp ngay
router.post("/posts/:id/sync", async (req, res) => {
  res.json({ post: await syncPost(req.params.id) });
});

// POST /api/social/posts/:id/retry → đăng lại bài lỗi
router.post("/posts/:id/retry", async (req, res) => {
  res.json({ post: await retrySocialPost(req.params.id) });
});

// POST /api/social/posts/:id/cancel → hủy bài chưa lên (xóa khỏi lịch nhà cung cấp)
router.post("/posts/:id/cancel", async (req, res) => {
  res.json({ post: await cancelPost(req.params.id) });
});

// ------------------------------------------------------- Pha 2-3: báo cáo, tương tác, lead, bộ lọc

const q = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

function sendCsv(res: import("express").Response, name: string, body: string) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(body);
}

// GET /api/social/report?from&to&projectId → SocialReport ; &format=csv → file CSV
router.get("/report", async (req, res) => {
  const report = await buildReport({ from: q(req.query.from), to: q(req.query.to), projectId: q(req.query.projectId) });
  if (req.query.format === "csv") {
    sendCsv(res, `bao-cao-video-${new Date().toISOString().slice(0, 10)}.csv`, reportCsv(report));
    return;
  }
  res.json(report);
});

// POST /api/social/posts/:id/engagement-sync → kéo số liệu + bình luận mới của một bài ngay
router.post("/posts/:id/engagement-sync", async (req, res) => {
  res.json(await syncPostEngagement(req.params.id));
});

// GET /api/social/comments?status&category&postId → { comments, counts }
router.get("/comments", (req, res) => {
  res.json({
    comments: listComments({
      status: q(req.query.status) ?? "new",
      category: q(req.query.category),
      postId: q(req.query.postId),
    }),
    counts: commentCounts(),
  });
});

// POST /api/social/comments/reply { key, message, private? } → trả lời công khai hoặc nhắn riêng
router.post("/comments/reply", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const comment = await replyTo(String(b.key ?? ""), String(b.message ?? ""), b.private === true);
  res.json({ comment });
});

// POST /api/social/comments/hide { key, hidden } → ẩn / bỏ ẩn (không bao giờ xóa)
router.post("/comments/hide", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  res.json({ comment: await setHidden(String(b.key ?? ""), b.hidden !== false, "user") });
});

// POST /api/social/comments/done { key, done } → đánh dấu đã xử lý (không cần trả lời)
router.post("/comments/done", (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const comment = markDone(String(b.key ?? ""), b.done !== false);
  if (!comment) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
  res.json({ comment });
});

// POST /api/social/comments/category { key, category } → sửa nhóm khi máy phân loại sai
router.post("/comments/category", (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const cat = String(b.category ?? "") as CommentCategory;
  if (!COMMENT_CATEGORIES.includes(cat)) throw new HttpError(400, "BAD_CATEGORY", "Nhóm không hợp lệ");
  const comment = recategorize(String(b.key ?? ""), cat);
  if (!comment) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
  res.json({ comment });
});

// GET /api/social/leads?status ; &format=csv
router.get("/leads", (req, res) => {
  const leads = listLeads({ status: q(req.query.status) });
  if (req.query.format === "csv") {
    const header = ["Ngày", "Tên", "SĐT", "Email", "Nhu cầu", "Điểm", "Trạng thái", "Ghi chú", "Nền tảng", "Bình luận gốc", "Link"];
    const rows = leads.map((l) => [
      l.createdAt.slice(0, 10),
      l.name,
      l.phone ?? "",
      l.email ?? "",
      l.need ?? "",
      l.score,
      l.status,
      l.note,
      l.platform,
      l.message,
      l.url ?? "",
    ]);
    sendCsv(res, `khach-tiem-nang-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, rows));
    return;
  }
  res.json({ leads });
});

// PATCH /api/social/leads/:id { status?, note?, name?, phone?, email?, need? }
router.patch("/leads/:id", (req, res) => {
  const lead = updateLead(req.params.id, (req.body ?? {}) as Record<string, unknown>);
  if (!lead) throw new HttpError(404, "LEAD_NOT_FOUND", "Không tìm thấy khách tiềm năng");
  res.json({ lead });
});

// DELETE /api/social/leads/:id → xóa hẳn (khách yêu cầu xóa dữ liệu)
router.delete("/leads/:id", (req, res) => {
  if (!deleteLead(req.params.id)) throw new HttpError(404, "LEAD_NOT_FOUND", "Không tìm thấy khách tiềm năng");
  res.json({ ok: true });
});

// GET/PUT /api/social/bouncer → cài đặt Bộ lọc bình luận
router.get("/bouncer", (_req, res) => {
  res.json({ settings: getSettings() });
});
router.put("/bouncer", (req, res) => {
  res.json({ settings: saveSettings(req.body) });
});

// GET /api/social/bouncer/log → nhật ký ẩn / bỏ ẩn / gắn cờ
router.get("/bouncer/log", (_req, res) => {
  res.json({ log: moderationLog(300) });
});

// ------------------------------------------------ Kế hoạch đăng + bài chờ duyệt

// GET/PUT /api/social/plans/:projectId → { plan }
router.get("/plans/:projectId", (req, res) => {
  res.json({ plan: getPlan(req.params.projectId) });
});
router.put("/plans/:projectId", (req, res) => {
  res.json({ plan: savePlan(req.params.projectId, req.body) });
});

// GET /api/social/pending?projectId → { posts } (bài chờ duyệt, mới nhất trước)
router.get("/pending", (req, res) => {
  res.json({ posts: listPendingReview(q(req.query.projectId)) });
});

// POST /api/social/posts/:id/approve { title?, caption?, hashtags?, scheduledFor?, youtubeVisibility?, tiktok? }
// → 202 { post } (bài thật đã tạo, đang tải lên)
router.post("/posts/:id/approve", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const post = await approvePending(req.params.id, {
    title: typeof b.title === "string" ? b.title : undefined,
    caption: typeof b.caption === "string" ? b.caption : undefined,
    hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : undefined,
    scheduledFor: b.scheduledFor === null ? null : typeof b.scheduledFor === "string" ? b.scheduledFor : undefined,
    youtubeVisibility: ["public", "unlisted", "private"].includes(String(b.youtubeVisibility))
      ? (b.youtubeVisibility as "public" | "unlisted" | "private")
      : undefined,
    tiktok: b.tiktok && typeof b.tiktok === "object" ? (b.tiktok as Record<string, never>) : undefined,
  });
  res.status(202).json({ post });
});

// POST /api/social/posts/:id/reject → bỏ bài chờ duyệt (không đăng)
router.post("/posts/:id/reject", (req, res) => {
  res.json({ post: rejectPending(req.params.id) });
});

export default router;

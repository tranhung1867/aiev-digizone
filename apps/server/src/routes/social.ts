import { Router } from "express";
import { upsertEnvVar } from "../config.js";
import { HttpError } from "../util.js";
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
import { listAccounts as zernioListAccounts, zernioKey } from "../social/zernio.js";

/**
 * Mạng xã hội (trang /social): kết nối nhà cung cấp, danh sách tài khoản,
 * đăng ngay / lên lịch video final của project, lịch đăng.
 * Chi tiết hợp đồng: docs/API.md mục "Mạng xã hội".
 */
const router = Router();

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

// POST /api/social/posts → 202 { post } (tải lên + tạo bài chạy nền, theo dõi qua SSE "social")
router.post("/posts", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const input: CreatePostInput = {
    projectId: typeof b.projectId === "string" ? b.projectId : "",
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
  if (!input.projectId) throw new HttpError(400, "NO_PROJECT", "Chọn video project để đăng");
  const post = await createSocialPost(input);
  res.status(202).json({ post });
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

export default router;

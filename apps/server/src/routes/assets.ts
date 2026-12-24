import fs from "node:fs";
import path from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { paths } from "../config.js";
import { broadcast } from "../events.js";
import { listProjectAssets, projectDirOf, projectExists } from "../meta.js";
import { isKnownUploadToken, isValidUploadToken } from "./uploadSession.js";
import {
  HttpError,
  ensureDir,
  fileInfoOf,
  hasMasterToken,
  isLocalRequest,
  listFilesRecursive,
  moveFile,
  sanitizeFileName,
} from "../util.js";

const router = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(paths.uploadTmpDir);
      cb(null, paths.uploadTmpDir);
    },
    filename: (_req, _file, cb) => cb(null, `up-${Date.now()}-${Math.round(Math.random() * 1e9)}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024 * 1024 }, // video 360 5.7K-8K nặng khoảng 1GB mỗi phút
  // Trình duyệt gửi tên file multipart bằng UTF-8 thô; multer mặc định giải mã
  // latin1 nên "Giọng đọc.mp3" ra mojibake và sanitizeFileName cắt thành
  // "gi-ng-a-c.mp3" thay vì "giong-doc.mp3"
  defParamCharset: "utf8",
});

function qs(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Đuôi file được phép upload - chặn .exe/.bat/.ps1/.lnk… lọt vào thư mục
 * mà agent hoặc người dùng sẽ mở sau này. Tên file đã bị ép ASCII kebab-case
 * (sanitizeFileName) nên chỉ cần soi phần mở rộng.
 */
const ALLOWED_UPLOAD_EXT = new Set([
  // video
  ".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".insv",
  // audio
  ".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac",
  // ảnh
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif",
  // font
  ".ttf", ".otf", ".woff", ".woff2",
  // dữ liệu / phụ đề / ghi chú
  ".json", ".srt", ".vtt", ".txt", ".md", ".csv",
]);

// ============ Tiến trình upload → SSE kênh "upload" ============

interface UploadTracker {
  /** Upload thành công - phát event cuối kèm tên file đã lưu. */
  done(projectId: string | undefined, file: string): void;
  /** Upload thất bại - phát event lỗi (idempotent). */
  fail(projectId?: string): void;
}

/** Tracker của request đang upload - handler phía sau lấy ra để chốt done/fail. */
const uploadTrackers = new WeakMap<Request, UploadTracker>();

const UPLOAD_THROTTLE_MS = 400;
/** Chỉ soi ~64KB đầu stream để tìm field projectId (client gửi field trước file). */
const HEAD_SNIFF_LIMIT = 65536;
/** Quá lâu không nhận thêm byte nào (điện thoại tắt màn hình, WiFi rớt ngầm) → coi là stall. */
const UPLOAD_STALL_MS = 45_000;

/**
 * Middleware ĐẶT TRƯỚC multer: đếm bytes nhận được của request multipart và
 * broadcast SSE `upload` (throttle ~400ms) để web UI hiện thanh tiến trình
 * realtime. Listener "data" chạy song song, không tiêu thụ stream - multer
 * (pipe vào busboy) vẫn nhận đủ dữ liệu.
 *
 * projectId được đọc từ đầu stream multipart (client append scope/projectId
 * TRƯỚC file) để các event progress lọc được theo project; event done cuối
 * cùng luôn dùng projectId chính xác từ req.body sau khi multer parse xong.
 */
function uploadProgress(req: Request, res: Response, next: NextFunction): void {
  const id = `up_${nanoid(10)}`;
  const total = Number(req.headers["content-length"]) || 0;
  let received = 0;
  let projectId: string | undefined;
  let head = "";
  let settled = false;
  let lastSent = 0;

  // Stall watchdog: timer reset mỗi chunk - hết UPLOAD_STALL_MS mà không nhận
  // thêm data thì phát event lỗi (PC không kẹt thanh tiến trình) + hủy request
  // (điện thoại nhận lỗi thay vì treo). Node requestTimeout đã tắt cho upload
  // dài nên đây là lưới duy nhất bắt kết nối chết ngầm.
  let stallTimer: NodeJS.Timeout | null = null;
  const clearStall = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };
  const armStall = () => {
    clearStall();
    stallTimer = setTimeout(() => {
      if (settled || req.complete) return;
      uploadTrackers.get(req)?.fail();
      req.destroy(new Error("Upload stall: 45s không nhận thêm dữ liệu"));
    }, UPLOAD_STALL_MS);
  };
  armStall();

  uploadTrackers.set(req, {
    done(finalProjectId, file) {
      if (settled) return;
      settled = true;
      clearStall();
      broadcast("upload", {
        id,
        projectId: finalProjectId ?? projectId,
        file,
        received: total,
        total,
        done: true,
      });
    },
    fail(finalProjectId) {
      if (settled) return;
      settled = true;
      clearStall();
      broadcast("upload", {
        id,
        projectId: finalProjectId ?? projectId,
        done: true,
        error: true,
      });
    },
  });

  req.on("data", (chunk: Buffer) => {
    armStall();
    received += chunk.length;
    if (!projectId && head.length < HEAD_SNIFF_LIMIT) {
      head += chunk.toString("latin1", 0, Math.min(chunk.length, HEAD_SNIFF_LIMIT));
      const m = /name="projectId"\r\n\r\n([^\r]*)\r\n/.exec(head);
      if (m?.[1]) projectId = m[1];
    }
    const now = Date.now();
    if (now - lastSent >= UPLOAD_THROTTLE_MS) {
      lastSent = now;
      broadcast("upload", { id, projectId, received, total, done: false });
    }
  });

  // Client rớt mạng giữa chừng - body chưa nhận đủ mà socket đã đóng
  req.on("close", () => {
    clearStall();
    if (!settled && !req.complete) uploadTrackers.get(req)?.fail();
  });

  // Lưới an toàn: response đã gửi mà chưa chốt (vd multer lỗi file quá lớn,
  // FILE_REQUIRED…) - chốt theo status code để web UI không kẹt thanh tiến trình
  res.on("finish", () => {
    if (!settled && res.statusCode >= 400) uploadTrackers.get(req)?.fail();
  });

  next();
}

/** Xác định thư mục theo scope; ném HttpError nếu scope không hợp lệ */
function resolveScopeDir(scope: string, projectId: string, forUpload: boolean): string {
  switch (scope) {
    case "imports":
      return paths.importsDir;
    case "outputs":
      if (forUpload) {
        throw new HttpError(400, "INVALID_SCOPE", "Không upload trực tiếp vào outputs");
      }
      return paths.outputsDir;
    case "project": {
      if (!projectId) throw new HttpError(400, "PROJECT_ID_REQUIRED", "Thiếu projectId");
      if (!projectExists(projectId)) {
        throw new HttpError(404, "PROJECT_NOT_FOUND", `Không tìm thấy project "${projectId}"`);
      }
      return path.join(projectDirOf(projectId), "assets");
    }
    default:
      throw new HttpError(400, "INVALID_SCOPE", "scope phải là imports | outputs | project");
  }
}

// GET /api/assets?scope=imports|outputs  |  ?scope=project&projectId=<id>
router.get("/", (req, res) => {
  const scope = qs(req.query.scope);
  const projectId = qs(req.query.projectId);
  const dir = resolveScopeDir(scope, projectId, false); // validate scope + project tồn tại
  if (scope === "project") {
    // FileInfo + description? merge từ assets/assets.json của project
    res.json(listProjectAssets(projectId));
    return;
  }
  res.json(listFilesRecursive(dir));
});

/**
 * Bảo mật "Kết nối điện thoại": upload từ máy KHÁC máy chủ (điện thoại
 * LAN/tunnel) bắt buộc kèm token phiên upload còn hiệu lực - áp cho MỌI scope,
 * không riêng "project" (imports cũng là ghi file vào repo). Token do modal QR
 * tạo, ĐÓNG modal là thu hồi ngay → link hết hiệu lực.
 *
 * Dashboard mở qua tunnel mang TOKEN CHÍNH - đã là chủ máy, không phải bắt quét
 * thêm mã QR (token chính vốn mở được cả agent lẫn xóa project).
 */
function assertUploadAllowed(req: Request, scope: string, projectId: string, token: string): void {
  if (isLocalRequest(req) || hasMasterToken(req)) return;
  // Token gắn với đúng project khi scope=project; scope khác chỉ cần token của
  // một phiên còn hiệu lực (phiên nào cũng do người dùng vừa mở QR).
  const ok =
    scope === "project" ? isValidUploadToken(token, projectId) : isKnownUploadToken(token);
  if (!ok) {
    throw new HttpError(
      403,
      "UPLOAD_TOKEN_INVALID",
      "Link upload đã hết hạn - mở lại mã QR trên máy tính.",
    );
  }
}

/** Đặt file tạm vào đúng thư mục, tên ép ASCII, không đè file trùng tên → tên cuối */
function storeUpload(tmpAbs: string, originalName: string, scope: string, dir: string): string {
  ensureDir(dir);
  const safeName = sanitizeFileName(originalName);
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXT.has(ext)) {
    throw new HttpError(
      400,
      "FILE_TYPE_NOT_ALLOWED",
      `Không hỗ trợ định dạng "${ext || "(không có đuôi)"}" - chỉ nhận video, audio, ảnh, font, srt/vtt/txt/md/json.`,
    );
  }
  let finalName = safeName;
  const base = path.basename(safeName, ext);
  // assets.json của project là file metadata (mô tả/preset màu đưa vào prompt AI) -
  // upload trùng tên khi nó chưa tồn tại không được chiếm chỗ của nó
  const reserved = (name: string): boolean => scope === "project" && name === "assets.json";
  for (let n = 2; reserved(finalName) || fs.existsSync(path.join(dir, finalName)); n++) {
    finalName = `${base}-${n}${ext}`;
  }
  moveFile(tmpAbs, path.join(dir, finalName));
  return finalName;
}

// POST /api/assets - multipart: file + scope (+projectId) → FileInfo (tên ép ASCII kebab-case)
// Tiến trình nhận file phát realtime qua SSE kênh "upload" (middleware uploadProgress)
router.post("/", uploadProgress, upload.single("file"), (req, res) => {
  const uploaded = req.file;
  if (!uploaded) throw new HttpError(400, "FILE_REQUIRED", "Thiếu file (field `file`)");

  const body = (req.body ?? {}) as Record<string, unknown>;
  const projectId = qs(body.projectId) || undefined;
  try {
    const scope = qs(body.scope);
    const dir = resolveScopeDir(scope, projectId ?? "", true);
    // Token lấy từ field `token` (client append TRƯỚC file) hoặc query `?k=`.
    // Sai/thiếu → 403, file tạm đã nhận bị xóa ở catch bên dưới.
    assertUploadAllowed(req, scope, projectId ?? "", qs(body.token) || qs(req.query.k));
    const finalName = storeUpload(uploaded.path, uploaded.originalname, scope, dir);
    uploadTrackers.get(req)?.done(projectId, finalName);
    res.status(201).json(fileInfoOf(path.join(dir, finalName)));
  } catch (err) {
    uploadTrackers.get(req)?.fail(projectId);
    fs.rmSync(uploaded.path, { force: true });
    throw err;
  }
});

// ============ Gửi theo từng khúc ============

/**
 * Cloudflare cắt mọi request quá 100MB (gói Free/Pro), nên clip quay bằng điện
 * thoại gửi qua domain công cộng PHẢI chia khúc. Được thêm: rớt mạng hay khóa
 * màn hình giữa chừng thì gửi tiếp từ chỗ đã nhận chứ không làm lại từ đầu.
 *
 * Vị trí ghi luôn là kích thước THẬT của file tạm: khúc đứt giữa chừng vẫn giữ
 * phần đã tới, client hỏi lại bằng cách gửi tiếp và nhận 409 kèm `received`.
 */
const CHUNK_UPLOAD_ID = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_CHUNKED_BYTES = 20 * 1024 * 1024 * 1024;
const STALE_CHUNK_MS = 24 * 60 * 60 * 1000;
/** uploadId đang có request ghi dở - hai request cùng ghi một file là hỏng file */
const chunkWriting = new Set<string>();
/** Lượt vừa xong: đứt mạng đúng lúc trả lời thì client hỏi lại, không được bắt gửi lại cả file */
const chunkFinished = new Map<string, string>();

const chunkFileOf = (id: string): string => {
  if (!CHUNK_UPLOAD_ID.test(id)) {
    throw new HttpError(400, "INVALID_UPLOAD_ID", "Mã lượt gửi không hợp lệ");
  }
  return path.join(paths.uploadTmpDir, `chunk-${id}`);
};
const sizeOf = (abs: string): number => (fs.existsSync(abs) ? fs.statSync(abs).size : 0);

/** Khúc của lượt gửi bỏ dở (đóng trang giữa chừng) - dọn khi có lượt mới bắt đầu */
function removeStaleChunks(): void {
  for (const name of fs.readdirSync(paths.uploadTmpDir)) {
    if (!name.startsWith("chunk-") || chunkWriting.has(name.slice(6))) continue;
    const abs = path.join(paths.uploadTmpDir, name);
    try {
      if (Date.now() - fs.statSync(abs).mtimeMs > STALE_CHUNK_MS) fs.rmSync(abs, { force: true });
    } catch {
      // file vừa bị lượt khác dọn - bỏ qua
    }
  }
}

// POST /api/assets/chunk?id&offset&size&scope&projectId - body thô application/octet-stream
router.post("/chunk", async (req, res) => {
  const id = qs(req.query.id);
  const scope = qs(req.query.scope);
  const projectId = qs(req.query.projectId);
  const offset = Number(qs(req.query.offset));
  const total = Number(qs(req.query.size));
  const abs = chunkFileOf(id);
  resolveScopeDir(scope, projectId, true);
  assertUploadAllowed(req, scope, projectId, qs(req.query.k));
  if (!Number.isInteger(total) || total <= 0 || total > MAX_CHUNKED_BYTES) {
    throw new HttpError(400, "INVALID_SIZE", "Kích thước file không hợp lệ");
  }
  if (chunkWriting.has(id)) {
    throw new HttpError(409, "UPLOAD_BUSY", "Khúc trước còn đang ghi - thử lại sau giây lát");
  }
  ensureDir(paths.uploadTmpDir);
  let received = sizeOf(abs);
  if (offset !== received) {
    res.status(409).json({
      error: { code: "UPLOAD_OFFSET", message: "Gửi sai vị trí - tiếp từ received" },
      received,
    });
    return;
  }
  if (offset === 0) removeStaleChunks();

  chunkWriting.add(id);
  let lastSent = 0;
  let stall: NodeJS.Timeout | undefined;
  const armStall = () => {
    clearTimeout(stall);
    stall = setTimeout(() => req.destroy(new Error("Upload stall")), UPLOAD_STALL_MS);
  };
  const fd = fs.openSync(abs, "a");
  try {
    armStall();
    for await (const chunk of req as AsyncIterable<Buffer>) {
      armStall();
      if (received + chunk.length > total) {
        throw new HttpError(400, "UPLOAD_TOO_LONG", "Dữ liệu gửi lên dài hơn kích thước đã khai");
      }
      // Ghi thẳng, không qua stream: `received` phải khớp đúng số byte đã nằm trên đĩa
      fs.writeSync(fd, chunk);
      received += chunk.length;
      if (Date.now() - lastSent >= UPLOAD_THROTTLE_MS) {
        lastSent = Date.now();
        broadcast("upload", { id, projectId, received, total, done: false });
      }
    }
  } finally {
    clearTimeout(stall);
    fs.closeSync(fd);
    chunkWriting.delete(id);
  }
  res.json({ received });
});

// POST /api/assets/chunk-finish { id, name, size, scope, projectId? } → FileInfo
router.post("/chunk-finish", (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const id = qs(body.id);
  const scope = qs(body.scope);
  const projectId = qs(body.projectId);
  const abs = chunkFileOf(id);
  const dir = resolveScopeDir(scope, projectId, true);
  assertUploadAllowed(req, scope, projectId, qs(req.query.k));
  const finished = chunkFinished.get(id);
  if (finished && fs.existsSync(finished)) {
    res.status(201).json(fileInfoOf(finished));
    return;
  }
  const received = sizeOf(abs);
  if (chunkWriting.has(id) || received === 0 || received !== body.size) {
    res.status(409).json({
      error: { code: "UPLOAD_INCOMPLETE", message: "File chưa gửi đủ" },
      received,
    });
    return;
  }
  try {
    const finalName = storeUpload(abs, qs(body.name), scope, dir);
    chunkFinished.set(id, path.join(dir, finalName));
    if (chunkFinished.size > 50) chunkFinished.delete(chunkFinished.keys().next().value!);
    broadcast("upload", { id, projectId, file: finalName, received, total: received, done: true });
    res.status(201).json(fileInfoOf(path.join(dir, finalName)));
  } catch (err) {
    broadcast("upload", { id, projectId, done: true, error: true });
    fs.rmSync(abs, { force: true });
    throw err;
  }
});

export default router;

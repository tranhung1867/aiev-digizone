import os from "node:os";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  SERVER_PORT,
  apiToken,
  ensureBaseDirs,
  isAllowedWebOrigin,
  repoRoot,
  rotateApiToken,
} from "./config.js";
import { autoResumeStartup } from "./agent.js";
import { scanAutoCuts, patchAutoCut } from "./autoCutMeta.js";
import { patchTranslateVideo, scanTranslateVideos } from "./translateVideoMeta.js";
import { scanImageProjects, writeImageMeta } from "./imageMeta.js";
import { failStaleRunningJobs, hasActiveJobForProject } from "./db.js";
import { addSseClient, closeAllSseClients } from "./events.js";
import { clearSubscriptions } from "./push.js";
import {
  HttpError,
  cookieAuthAllowed,
  cookieValue,
  isLocalRequest,
  secretEquals,
} from "./util.js";
import {
  isKnownUploadToken,
  isValidUploadToken,
  revokeAllUploadSessions,
} from "./routes/uploadSession.js";

import healthRouter from "./routes/health.js";
import overviewRouter from "./routes/overview.js";
import metricsRouter from "./routes/metrics.js";
import doctorRouter, { warmDoctorCache } from "./routes/doctor.js";
import projectsRouter from "./routes/projects.js";
import jobsRouter from "./routes/jobs.js";
import skillsRouter from "./routes/skills.js";
import sfxRouter from "./routes/sfx.js";
import musicRouter from "./routes/music.js";
import assetsRouter from "./routes/assets.js";
import chatRouter from "./routes/chat.js";
import promptsRouter from "./routes/prompts.js";
import channelsRouter from "./routes/channels.js";
import ideasRouter from "./routes/ideas.js";
import scriptTemplatesRouter from "./routes/scriptTemplates.js";
import pushRouter from "./routes/push.js";
import speechRouter from "./routes/speech.js";
import usageRouter from "./routes/usage.js";
import providersRouter from "./routes/providers.js";
import stylesRouter from "./routes/stylesRoute.js";
import imagesRouter from "./routes/images.js";
import connectionsRouter from "./routes/connections.js";
import renderSettingsRouter from "./routes/renderSettingsRoute.js";
import illustrationsRouter from "./routes/illustrations.js";
import gatewaysRouter from "./routes/gateways.js";
import imageProvidersRouter from "./routes/imageProviders.js";
import generateImageRouter from "./routes/generateImage.js";
import generateTextRouter from "./routes/generateText.js";
import projectSourceRouter from "./routes/projectSource.js";
import narrationRouter from "./routes/narration.js";
import thumbnailsRouter from "./routes/thumbnails.js";
import publishRouter from "./routes/publish.js";
import qcRouter from "./routes/qc.js";
import clipsRouter from "./routes/clips.js";
import reviewRouter from "./routes/review.js";
import timelineRouter, { libraryRouter } from "./routes/timeline.js";
import autoCutRouter from "./routes/autoCut.js";
import autoTrimRouter from "./routes/autoTrim.js";
import view360Router from "./routes/view360.js";
import textToVideoRouter from "./routes/textToVideo.js";
import translateVideoRouter from "./routes/translateVideo.js";
import ttsRouter from "./routes/tts.js";
import voicesRouter from "./routes/voices.js";
import videoStylesRouter from "./routes/videoStyles.js";
import brandLogosRouter from "./routes/brandLogos.js";
import updateRouter from "./routes/update.js";
import revealRouter from "./routes/reveal.js";
import tunnelRouter, { quickTunnelHostname } from "./routes/tunnel.js";
import uploadSessionRouter from "./routes/uploadSession.js";
import { GRADE_PRESETS } from "./color.js";
import mediaRouter from "./routes/media.js";
import socialRouter from "./routes/social.js";
import { startSocialPoller } from "./social/service.js";
import { startIdeaAuto } from "./ideaAuto.js";

ensureBaseDirs();
// Job còn treo "running" từ lần chạy trước (server bị tắt giữa chừng) → failed
failStaleRunningJobs();
// Phiên kẹt trạng thái "đang chạy" vì job của nó vừa bị đánh failed ở trên (hoặc
// /translate đồng bộ chết theo tiến trình): catch của job không bao giờ chạy, nên
// không ai lùi trạng thái - phiên trả 409 BUSY mãi mãi (kể cả không xóa được).
// Chỉ quét LÚC KHỞI ĐỘNG: lúc này chắc chắn không có gì đang chạy thật, còn quét
// lúc đọc thì sẽ chữa nhầm phiên vừa bị hủy mà job chưa kịp dừng hẳn.
for (const m of scanAutoCuts()) {
  if (
    (m.status === "planning" || m.status === "cutting") &&
    !hasActiveJobForProject(m.id, "auto-cut")
  ) {
    patchAutoCut(m.id, {
      status: "failed",
      error: "Server khởi động lại giữa chừng - chạy lại bước này.",
      failedStep: m.status === "planning" ? "plan" : "cut",
    });
  }
}
for (const m of scanTranslateVideos()) {
  if (
    (m.status === "transcribing" || m.status === "rendering" || m.status === "translating") &&
    !hasActiveJobForProject(m.id, "translate-video")
  ) {
    patchTranslateVideo(m.id, {
      status:
        m.status === "rendering" && m.cues.length > 0
          ? "translated"
          : m.transcriptFile
            ? "transcribed"
            : "draft",
      error: `Bước "${m.status}" bị dừng giữa chừng vì server khởi động lại - chạy lại bước đó.`,
    });
  }
}
// Image project cũng vậy: job image-gen vừa bị đánh failed nhưng meta vẫn
// "generating" - trang chi tiết khóa nút tạo ảnh/hoàn thiện/tải nền mãi mãi
for (const m of scanImageProjects()) {
  if (m.status === "generating" && !hasActiveJobForProject(m.id, "image")) {
    writeImageMeta(m.id, {
      ...m,
      status: "error",
      error: "Server khởi động lại khi đang tạo ảnh - chạy lại bước này.",
    });
  }
}

const app = express();
app.disable("x-powered-by");

// Header an toàn cho MỌI phản hồi backend (JSON, /media, SSE): không đoán MIME,
// không gửi Referer (URL có thể mang ?t= / ?k=), không cho trang khác nhúng khung
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});

// CORS cho web UI :6868 - localhost (dev/debug) + IP LAN private (trang /m
// trên điện thoại upload file lớn gọi thẳng backend, không qua proxy Next)
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && isAllowedWebOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-aiev-token");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

// ============ Xác thực (đặt TRƯỚC mọi router) ============

function queryString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Đường được phép đi bằng TOKEN PHIÊN QR (`?k=`) - DANH SÁCH TRẮNG, đúng và chỉ
 * đúng những gì trang /m trên điện thoại gọi (apps/web/src/app/m/[id]/page.tsx):
 *  - GET  /api/projects/<id>   (getProject - hiện tên project)
 *  - POST /api/assets, /chunk, /chunk-finish (upload; route còn kiểm token gắn ĐÚNG project)
 *
 * Trước đây là danh sách ĐEN ("mọi /api/projects/* trừ timeline, media-info")
 * so khớp PHÂN BIỆT hoa thường, trong khi router Express thì KHÔNG: `/API/Projects/x/TIMELINE?k=`
 * lọt qua rào rồi vẫn tới đúng route timeline (export.xml lộ đường dẫn tuyệt
 * đối trên máy chủ, GET timeline chép logo vào project). Danh sách đen còn tự
 * mở cửa cho mọi route mới mount dưới /api/projects. Nên đổi hẳn sang danh sách
 * trắng, so trên đường dẫn đã chuẩn hóa GIỐNG cách Express khớp route: không
 * phân biệt hoa thường và bỏ MỘT dấu "/" cuối (strict routing tắt) - không
 * hơn, để không cho qua thứ mà router lại hiểu khác đi.
 */
const UPLOAD_TOKEN_ROUTES: ReadonlyArray<{ method: string; re: RegExp }> = [
  { method: "GET", re: /^\/api\/projects\/([^/]+)$/ },
  { method: "POST", re: /^\/api\/assets$/ },
  // Gửi theo từng khúc (qua domain công cộng) - route assets kiểm token y như trên
  { method: "POST", re: /^\/api\/assets\/chunk$/ },
  { method: "POST", re: /^\/api\/assets\/chunk-finish$/ },
];

/**
 * Token QR gắn với MỘT project: GET project phải đúng project của token (trước
 * đây token nào còn hạn cũng đọc được meta của MỌI project). POST /api/assets
 * mang projectId trong body multipart - route assets tự kiểm isValidUploadToken.
 */
function allowedForUploadToken(req: Request, k: string): boolean {
  const p = req.path.replace(/(.)\/$/, "$1");
  return UPLOAD_TOKEN_ROUTES.some((r) => {
    if (r.method !== req.method) return false;
    // So khớp không phân biệt hoa thường như router, nhưng lấy id từ đường dẫn GỐC
    const m = r.re.exec(p.toLowerCase());
    if (!m) return false;
    if (m[1] === undefined) return true;
    try {
      return isValidUploadToken(k, decodeURIComponent(p.slice(p.lastIndexOf("/") + 1)));
    } catch {
      return false; // %-encoding hỏng
    }
  });
}

/**
 * Chặn mọi truy cập không xác thực. Trước đây backend 6869 mở cho cả LAN
 * (upload từ điện thoại) nên bất kỳ ai trong mạng cũng gọi được API - kể cả
 * chạy agent, đọc .env qua /media, xóa project.
 *
 * Cho qua khi:
 *  (a) preflight OPTIONS (đã trả 204 ở trên, để chắc chắn)
 *  (b) /api/health - endpoint public, trả token cho loopback
 *  (c) request TRỰC TIẾP từ máy chủ (loopback, không qua proxy) - dashboard
 *      trên máy này, agent Claude, curl, script start
 *  (d) header `x-aiev-token` khớp AIEV_API_TOKEN (fetch của web dashboard)
 *  (e) cookie `aiev_token` khớp, CHỈ với GET/HEAD (img/video/EventSource -
 *      không set được header); cookie do POST /api/session đặt, HttpOnly
 *  (f) query `?t=` khớp (mở dashboard qua tunnel bằng link có token)
 *  (g) query `?k=` là token phiên upload QR còn hiệu lực (trang /m)
 */
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === "OPTIONS") {
    next();
    return;
  }
  if (req.path === "/api/health" || req.path.startsWith("/api/health/")) {
    next();
    return;
  }
  if (isLocalRequest(req)) {
    next();
    return;
  }
  const token = apiToken();
  const header = req.headers["x-aiev-token"];
  if (typeof header === "string" && secretEquals(header, token)) {
    next();
    return;
  }
  // Cookie chỉ mở đường ĐỌC - xem cookieAuthAllowed ở util.ts
  if (cookieAuthAllowed(req) && secretEquals(cookieValue(req, "aiev_token"), token)) {
    next();
    return;
  }
  if (secretEquals(queryString(req.query.t), token)) {
    next();
    return;
  }
  const k = queryString(req.query.k);
  if (k && isKnownUploadToken(k) && allowedForUploadToken(req, k)) {
    next();
    return;
  }
  res.status(401).json({
    error: { code: "UNAUTHORIZED", message: "Thiếu hoặc sai token truy cập" },
  });
});

app.use(express.json({ limit: "20mb" }));

function setTokenCookie(req: Request, res: Response): void {
  const https = String(req.headers["x-forwarded-proto"] ?? "").includes("https");
  res.setHeader(
    "Set-Cookie",
    `aiev_token=${encodeURIComponent(apiToken())}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict${https ? "; Secure" : ""}`,
  );
}

/**
 * POST /api/session → 204 + Set-Cookie `aiev_token` (đã qua xác thực ở trên,
 * dashboard gọi kèm header token). Cookie do SERVER đặt để được HttpOnly: cookie
 * không phân biệt cổng, nên bản cũ đặt bằng document.cookie thì mọi trang trên
 * localhost (HyperFrames Studio :3002, Remotion Studio, dev server khác) đọc
 * được token chính. Gọi same-origin qua proxy Next để cookie gắn đúng host
 * dashboard đang mở (localhost, IP LAN hay domain tunnel).
 */
app.post("/api/session", (req: Request, res: Response) => {
  setTokenCookie(req, res);
  res.status(204).end();
});

/**
 * POST /api/session/rotate → { token }. Lộ link truy cập thì bấm nút này: mã cũ,
 * cookie cũ, link QR, stream và đăng ký nhận thông báo của mọi thiết bị đều hết
 * hiệu lực; chỉ trình duyệt vừa bấm nhận mã mới.
 */
app.post("/api/session/rotate", (req: Request, res: Response) => {
  const token = rotateApiToken();
  revokeAllUploadSessions();
  clearSubscriptions();
  closeAllSseClients();
  setTokenCookie(req, res);
  res.json({ token });
});

// SSE - một stream chung cho job/joblog/agent
app.get("/api/events", addSseClient);

app.use("/api/health", healthRouter);
app.use("/api/overview", overviewRouter);
app.use("/api/metrics", metricsRouter);
// Kiểm tra môi trường + cài phần còn thiếu (không đặt dưới /api/health vì
// nhánh đó public, còn đây là đường chạy lệnh cài)
app.use("/api/doctor", doctorRouter);
app.use("/api/projects", projectsRouter);
// POST /api/projects/:id/thumbnail - projectsRouter không match nên rơi xuống đây
app.use("/api/projects", thumbnailsRouter);
// Các router phụ của project (đường dẫn con riêng, không đụng projectsRouter)
app.use("/api/projects", publishRouter); // phụ đề .srt/.vtt + gói metadata đăng bài
app.use("/api/projects", qcRouter); // QC tự động trên bản draft
app.use("/api/projects", clipsRouter); // cắt short + tái chế tỉ lệ khung
app.use("/api/projects", reviewRouter); // ghi chú duyệt draft theo mốc thời gian
app.use("/api/projects", view360Router); // chọn góc nhìn cho video 360
app.use("/api/projects", autoTrimRouter); // cắt khoảng lặng + mỡ thừa của một video project
// Trình chỉnh sửa video: timeline (meta.json), lịch sử, media-info, render + chat từ editor
app.use("/api/projects", timelineRouter);
// Thư viện SFX/nhạc dùng chung cho trình chỉnh sửa (chỉ file có trên đĩa)
app.use("/api/library", libraryRouter);
app.use("/api/auto-cut", autoCutRouter);
// Text to video: phiên nguồn (bài viết/đoạn văn) → tự sinh Videos Project
app.use("/api/text-to-video", textToVideoRouter);
// Dịch video: phiên nguồn (video) -> bóc lời -> dịch -> ghép phụ đề
app.use("/api/translate-video", translateVideoRouter);
app.use("/api/tts", ttsRouter);
app.use("/api/voices", voicesRouter); // giọng nhân bản chạy trên máy (VieNeu)
app.use("/api/video-styles", videoStylesRouter); // phong cách dựng (giấy gấp, mực tàu...)
app.use("/api/brand-logos", brandLogosRouter); // logo brand: có sẵn hoặc tự tải về
app.use("/api/jobs", jobsRouter);
app.use("/api/skills", skillsRouter);
app.use("/api/sfx", sfxRouter);
app.use("/api/music", musicRouter);
app.use("/api/assets", assetsRouter);
app.use("/api/chat", chatRouter);
app.use("/api/prompts", promptsRouter);
app.use("/api/channels", channelsRouter); // hồ sơ kênh: gu dựng dùng lại cho mọi video
app.use("/api/script-templates", scriptTemplatesRouter); // mẫu kịch bản quay dựng
app.use("/api/ideas", ideasRouter); // ý tưởng video từ bình luận khách + kịch bản
app.use("/api/push", pushRouter); // thông báo đẩy khi video xong
app.use("/api/speech", speechRouter); // nói thay gõ: ghi âm ngắn -> chữ
app.use("/api/usage", usageRouter);
app.use("/api/providers", providersRouter);
app.use("/api/styles", stylesRouter);
app.use("/api/images", imagesRouter);
app.use("/api/connections", connectionsRouter);
app.use("/api/render-settings", renderSettingsRouter);
app.use("/api/illustrations", illustrationsRouter);
// Gateway tạo ảnh bằng tài khoản web (ChatGPT / Gemini) + chọn nhà cung cấp mặc định
app.use("/api/gateways", gatewaysRouter);
app.use("/api/image-providers", imageProvidersRouter);
// POST/GET /api/projects/:id/generate-image - cảnh trám/layer ảnh AI từ trình chỉnh sửa (task nền)
app.use("/api/projects", generateImageRouter);
// POST /api/projects/:id/generate-text - một dòng chữ AI viết cho layer chữ tại một mốc timeline
app.use("/api/projects", generateTextRouter);
// GET/POST /api/projects/:id/source/article - nguồn "Link bài viết" của Video Project
app.use("/api/projects", projectSourceRouter);
// POST/GET /api/projects/:id/narration - giọng đọc cho video không footage (TTS theo brief / file thu sẵn)
app.use("/api/projects", narrationRouter);
app.use("/api/update", updateRouter);
app.use("/api/reveal", revealRouter);
app.use("/api/tunnel", tunnelRouter);
app.use("/api/upload-session", uploadSessionRouter);
// Mạng xã hội: đăng ngay / lên lịch video final qua nhà cung cấp trung gian (Zernio)
app.use("/api/social", socialRouter);

// Danh sách preset màu - UI dùng làm nguồn nhãn duy nhất (đồng bộ với color.ts)
app.get("/api/grade-presets", (_req: Request, res: Response) => {
  res.json(GRADE_PRESETS.map((p) => ({ id: p.id, label: p.label })));
});

// Thông tin LAN cho tính năng "Kết nối điện thoại" - QR trỏ http://<ip>:6868/m/<id>.
// IPv4 non-internal, ưu tiên dải LAN quen thuộc (192.168 → 10. → 172.) lên đầu.
app.get("/api/lan-info", (_req: Request, res: Response) => {
  const ips: string[] = [];
  // Bỏ adapter ảo (WSL/Hyper-V/VMware/Docker) - điện thoại không bao giờ tới được các IP đó
  const VIRTUAL_IF_RE = /wsl|vethernet|hyper-v|virtual|vmware|docker|loopback/i;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (VIRTUAL_IF_RE.test(name)) continue;
    for (const ni of list ?? []) {
      if (ni.family === "IPv4" && !ni.internal) ips.push(ni.address);
    }
  }
  const rank = (ip: string) =>
    ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : ip.startsWith("172.") ? 2 : 3;
  ips.sort((a, b) => rank(a) - rank(b));
  // Domain Cloudflare Tunnel - Quick Tunnel đang chạy (URL sống) ưu tiên hơn
  // TUNNEL_DOMAIN trong .env; env thì bỏ protocol/path nếu user lỡ dán kèm
  const rawTunnel = (process.env.TUNNEL_DOMAIN ?? "").trim();
  const tunnelDomain =
    quickTunnelHostname() ??
    (rawTunnel.replace(/^[a-z]+:\/\//i, "").replace(/[/?#].*$/, "").trim() || null);
  res.json({ ips, webPort: Number(process.env.WEB_PORT || 6868), tunnelDomain });
});
app.use("/media", mediaRouter);

// 404 cho các route /api không khớp
app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy endpoint" } });
});

// Error handler chuẩn { error: { code, message } } - Express 5 tự forward lỗi async
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    // extra trải TRƯỚC để không field nào của nó đè được `error`
    res
      .status(err.status)
      .json({ ...(err.extra ?? {}), error: { code: err.code, message: err.message } });
    return;
  }
  // Lỗi parse JSON body của express.json
  if (err instanceof SyntaxError && "status" in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Body JSON không hợp lệ" } });
    return;
  }
  // Lỗi upload của multer (file quá lớn, sai field...)
  if (err instanceof Error && err.name === "MulterError") {
    res.status(400).json({ error: { code: "UPLOAD_ERROR", message: err.message } });
    return;
  }
  // Lỗi không lường trước: chi tiết CHỈ vào log server (có thể chứa đường dẫn
  // tuyệt đối, tên biến env, stack) - client chỉ nhận thông báo chung.
  console.error("[server] Unhandled error:", err);
  res
    .status(500)
    .json({ error: { code: "INTERNAL", message: "Lỗi máy chủ nội bộ" } });
});

const server = app.listen(SERVER_PORT, () => {
  console.log(`[server] AI Edit Video backend chạy tại http://localhost:${SERVER_PORT}`);
  console.log(`[server] Repo root: ${repoRoot}`);
  // Dò môi trường sẵn (~6s, chạy trong tiến trình con) để trang Cấu hình mở là có ngay
  warmDoctorCache();
  // Theo dõi trạng thái bài đăng mạng xã hội (lịch nằm trên cloud nhà cung cấp)
  startSocialPoller();
  startIdeaAuto();
  // Phiên bị 'interrupted' do restart (autoResume bật) → tự chạy tiếp sau khi server ổn định
  setTimeout(() => {
    void autoResumeStartup();
  }, 15_000);
});

// Upload video lớn qua WiFi có thể kéo dài hơn requestTimeout mặc định ~300s
// của Node → request bị cắt giữa chừng. Bỏ giới hạn cho toàn server; stall
// thật sự đã có middleware uploadProgress (45s không nhận byte nào) xử lý.
server.requestTimeout = 0;
server.headersTimeout = 65_000;
server.keepAliveTimeout = 61_000;

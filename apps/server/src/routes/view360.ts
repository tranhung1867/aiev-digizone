import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { nanoid } from "nanoid";
import * as db from "../db.js";
import { broadcast } from "../events.js";
import { outputSizeOf, writeView360Request } from "../jobs/view360.js";
import { listProjectAssets, projectDirOf, projectExists } from "../meta.js";
import { queue } from "../queue.js";
import { HttpError, toRepoRel } from "../util.js";
import { repoRoot } from "../config.js";
import {
  FOV_DEFAULT,
  FOV_MAX,
  FOV_MIN,
  buildOverviewSheets,
  buildPreviewSheets,
  flatPathOf,
  parseLensFov,
  parseLevel,
  oneDirectionProblem,
  parsePlan,
  previewTimes,
  probe360,
  resolutionWarning,
  resolveLook,
  sampleTimes,
  type Sheet360,
  type Source360,
} from "../view360.js";

/**
 * Chọn góc nhìn cho video 360 của một video project. Mount dưới /api/projects:
 *   POST /:id/view360/analyze  (đồng bộ - trải khung 360 ra ảnh cho AI nhìn)
 *   POST /:id/view360/preview  (đồng bộ - ảnh tĩnh theo kịch bản góc máy, CHƯA render)
 *   POST /:id/view360/apply    (đẩy vào render queue - ra assets/<stem>.flat.mp4)
 */
const router = Router();

/** Trần số ảnh mỗi lượt: mỗi ô là một lần ffmpeg giải mã khung 5.7K-8K, và là token của agent */
const MAX_OVERVIEW_FRAMES = 40;
const MAX_PREVIEW_FRAMES = 48;

function bodyOf(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** Video 360 được chỉ định, hoặc file 360 DUY NHẤT của project */
function resolveSource(projectId: string, raw: unknown): string {
  if (!projectExists(projectId)) {
    throw new HttpError(404, "PROJECT_NOT_FOUND", `Không tìm thấy project "${projectId}"`);
  }
  if (raw === undefined || raw === null || raw === "") {
    const found = listProjectAssets(projectId).filter((f) => f.is360);
    if (found.length === 1) return path.join(repoRoot, found[0].relPath);
    if (found.length === 0) {
      throw new HttpError(404, "NO_360_SOURCE", `Project "${projectId}" không có video 360 nào trong assets/`);
    }
    throw new HttpError(
      400,
      "SOURCE_REQUIRED",
      `Project có ${found.length} video 360 - truyền \`source\`: ${found.map((f) => f.name).join(", ")}`,
    );
  }
  if (typeof raw !== "string") throw new HttpError(400, "INVALID_SOURCE", "source phải là chuỗi đường dẫn");
  const assetsDir = path.join(projectDirOf(projectId), "assets");
  const inside = (abs: string): boolean => abs.startsWith(assetsDir + path.sep);
  const candidates = [
    path.resolve(projectDirOf(projectId), raw),
    path.resolve(repoRoot, raw),
    path.resolve(assetsDir, raw),
  ].filter(inside);
  if (candidates.length === 0) {
    throw new HttpError(400, "PATH_OUTSIDE_PROJECT", `"${raw}" phải nằm trong assets/ của project`);
  }
  const abs = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
  if (!abs) throw new HttpError(404, "SOURCE_NOT_FOUND", `Không thấy video "${raw}"`);
  return abs;
}

function secondsOf(raw: unknown, fallback: number, min: number, max: number, label: string): number {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < min || raw > max) {
    throw new HttpError(400, "INVALID_RANGE", `${label} phải là số giây trong khoảng ${min}..${max.toFixed(1)}`);
  }
  return raw;
}

function resolutionWarnings(src: Source360, projectId: string): string[] {
  const w = resolutionWarning(src, outputSizeOf(projectId));
  return w ? [w] : [];
}

/** Ảnh xem để ở renders/ (đã gitignore), không lẫn vào asset của người dùng */
function sheetDirOf(projectId: string, sourceAbs: string): string {
  const stem = path.basename(sourceAbs, path.extname(sourceAbs));
  return path.join(projectDirOf(projectId), "renders", "view360", stem);
}

const sheetsJson = (sheets: Sheet360[]): Array<{ image: string; times: number[] }> =>
  sheets.map((s) => ({ image: toRepoRel(s.abs), times: s.times }));

// POST /:id/view360/analyze - { source?, start?, end?, everySec?, level?, lensFov? }
router.post("/:id/view360/analyze", async (req, res) => {
  const id = req.params.id;
  const body = bodyOf(req.body);
  const src = await probe360(resolveSource(id, body.source));
  const level = parseLevel(body.level);
  const lensFov = parseLensFov(body.lensFov);
  const start = secondsOf(body.start, 0, 0, src.durationSec, "start");
  const end = secondsOf(body.end, src.durationSec, 0, src.durationSec + 1, "end");
  if (end <= start) throw new HttpError(400, "INVALID_RANGE", "end phải lớn hơn start");
  const everySec = secondsOf(body.everySec, 2, 0.2, 3600, "everySec");
  const times = sampleTimes(start, Math.min(end, src.durationSec), everySec, MAX_OVERVIEW_FRAMES);
  const sheets = await buildOverviewSheets({
    src,
    times,
    level,
    lensFov,
    outDir: sheetDirOf(id, src.abs),
    // Mốc bắt đầu nằm trong tên: soi kỹ một đoạn không ghi đè lượt xem tổng
    prefix: `overview-${Math.round(start * 10)}`,
  });
  res.json({
    source: toRepoRel(src.abs),
    output: toRepoRel(flatPathOf(src.abs)),
    layout: src.layout,
    width: src.width,
    height: src.height,
    fps: src.fps,
    durationSec: src.durationSec,
    target: outputSizeOf(id),
    fov: { min: FOV_MIN, max: FOV_MAX, default: FOV_DEFAULT },
    level,
    warnings: resolutionWarnings(src, id),
    everySec: times.length > 1 ? Math.round((times[1] - times[0]) * 100) / 100 : everySec,
    sheets: sheetsJson(sheets),
  });
});

// POST /:id/view360/preview - { source?, level?, lensFov?, look?, shots[] }
router.post("/:id/view360/preview", async (req, res) => {
  const id = req.params.id;
  const body = bodyOf(req.body);
  const src = await probe360(resolveSource(id, body.source));
  const { plan, warnings, coverage } = parsePlan(body, src.durationSec);
  const size = outputSizeOf(id);
  const look = await resolveLook(src, plan, size, sheetDirOf(id, src.abs));
  const sheets = await buildPreviewSheets({
    src,
    plan,
    size,
    look,
    times: previewTimes(plan, MAX_PREVIEW_FRAMES),
    outDir: sheetDirOf(id, src.abs),
    prefix: "preview",
  });
  res.json({ warnings: [...resolutionWarnings(src, id), ...warnings], coverage, look, sheets: sheetsJson(sheets) });
});

// POST /:id/view360/apply - { source?, level?, lensFov?, look?, shots[], oneDirection? } -> 202 { job, output, warnings }
router.post("/:id/view360/apply", async (req, res) => {
  const id = req.params.id;
  const body = bodyOf(req.body);
  const src = await probe360(resolveSource(id, body.source));
  // Kiểm kịch bản NGAY tại đây: sai thì agent nhận 400 có lý do, không phải một job đỏ
  const { warnings, coverage } = parsePlan(body, src.durationSec);
  // Skill chỉ là lời khuyên: AI từng khóa một góc vào mặt người nói suốt gần ba phút dẫn khách đi xem nhà
  const stuck = oneDirectionProblem(coverage, src.durationSec);
  const reason = typeof body.oneDirection === "string" ? body.oneDirection.trim() : "";
  if (stuck && !reason) {
    throw new HttpError(
      409,
      "ONE_DIRECTION",
      `${stuck} Chỉ khi video thuần người ngồi nói, không nhắc tới gì xung quanh (hoặc người dùng muốn một góc) ` +
        "thì gửi lại kèm `oneDirection`: lý do bằng tiếng Việt.",
    );
  }
  if (db.hasActiveJobForProject(id, "video")) {
    throw new HttpError(409, "BUSY", `Project "${id}" đang có job chạy/chờ trong hàng đợi`);
  }
  const jobId = `job_${nanoid()}`;
  writeView360Request(id, {
    jobId,
    sourceRel: path.relative(projectDirOf(id), src.abs).split(path.sep).join("/"),
    plan: { level: body.level, lensFov: body.lensFov, look: body.look, shots: body.shots },
  });
  const job = db.createJob({ id: jobId, projectId: id, type: "view360" });
  const api = db.jobToApi(job);
  broadcast("job", api);
  queue.enqueue(job.id);
  res.status(202).json({
    job: api,
    output: toRepoRel(flatPathOf(src.abs)),
    coverage,
    warnings: [...resolutionWarnings(src, id), ...warnings],
  });
});

export default router;

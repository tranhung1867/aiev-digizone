import fs from "node:fs";
import path from "node:path";
import { updateJob } from "../db.js";
import { projectDirOf, readMeta } from "../meta.js";
import type { JobCtx } from "../queue.js";
import { chooseEncoder, type ReframeEncoder } from "../reframe.js";
import { ffprobeDurationMs, nowIso, toRepoRel } from "../util.js";
import {
  buildRenderArgs,
  buildSegments,
  flatPathOf,
  parsePlan,
  probe360,
  reportPathOf,
  resolveLook,
  type Layout360,
  type Plan360,
  type Size,
} from "../view360.js";
import type { Look360 } from "../view360Look.js";

/**
 * Job "view360" - render kịch bản góc máy của AI thành video phẳng `<stem>.flat.mp4`.
 * Kịch bản đi qua một file yêu cầu cạnh meta.json (cùng cách với auto-trim).
 */

export interface View360Request {
  jobId: string;
  /** Đường dẫn nguồn tính từ thư mục project, dấu / */
  sourceRel: string;
  /** Body gốc của route - job kiểm lại bằng cùng parsePlan */
  plan: Record<string, unknown>;
}

/** File báo cáo cạnh video phẳng - AI đọc để sửa góc, web UI đọc để hiện danh sách */
export interface View360Report {
  createdAt: string;
  jobId: string;
  /** relPath từ repo root */
  source: string;
  output: string;
  layout: Layout360;
  size: Size;
  fps: number;
  durationSec: number;
  plan: Plan360;
  look: Look360;
  warnings: string[];
}

const requestPathOf = (projectId: string): string =>
  path.join(projectDirOf(projectId), "view360-request.json");

export function writeView360Request(projectId: string, req: View360Request): void {
  fs.writeFileSync(requestPathOf(projectId), JSON.stringify(req, null, 2) + "\n", "utf8");
}

/** Khung đích = khung project; cạnh phải chẵn vì H.264 */
export function outputSizeOf(projectId: string): Size {
  const meta = readMeta(projectId);
  const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(meta.width), height: even(meta.height) };
}

/** Không render nhiều frame hơn project dùng: nguồn 60fps cho project 30fps là gấp đôi thời gian */
function outputFpsOf(projectId: string, sourceFps: number): number {
  return Math.round(Math.min(sourceFps, Math.max(24, readMeta(projectId).fps)) * 1000) / 1000;
}

export async function runView360(ctx: JobCtx): Promise<void> {
  const projectId = ctx.job.projectId;
  const projectDir = projectDirOf(projectId);
  const reqFile = requestPathOf(projectId);
  const req = JSON.parse(fs.readFileSync(reqFile, "utf8")) as View360Request;
  if (req.jobId !== ctx.job.id) throw new Error("Kịch bản góc máy không thuộc job này");
  fs.rmSync(reqFile, { force: true });

  const src = await probe360(path.join(projectDir, ...req.sourceRel.split("/")));
  const { plan, warnings } = parsePlan(req.plan, src.durationSec);
  const size = outputSizeOf(projectId);
  const fps = outputFpsOf(projectId, src.fps);
  const outAbs = flatPathOf(src.abs);

  ctx.log(`[360] Nguồn: ${toRepoRel(src.abs)} (${src.layout}, ${src.width}x${src.height}, ${src.durationSec.toFixed(1)}s)`);
  ctx.log(`[360] ${plan.shots.length} shot → ${size.width}x${size.height} @ ${fps}fps`);
  for (const s of plan.shots) {
    ctx.log(`[360] ${s.start.toFixed(1)}-${s.end.toFixed(1)}s, ${s.keyframes.length} keyframe: ${s.reason || "(không ghi lý do)"}`);
  }
  for (const w of warnings) ctx.log(`[360] ⚠ ${w}`);

  ctx.progress(1, "Đo ánh sáng và màu");
  const look = await resolveLook(src, plan, size, path.join(projectDir, "renders", "view360"));
  if (look.fix) {
    const { gain, gamma } = look.fix;
    ctx.log(`[360] Làm đẹp: cân trắng ${gain.map((g) => g.toFixed(3)).join("/")}, nâng sáng gamma ${gamma.toFixed(2)}`);
  }
  if (src.hdr) ctx.log("[360] Nguồn HDR: không tự nâng sáng, cần tonemap trước.");
  const segments = buildSegments(plan.shots, fps, size);
  const commandFiles = segments.map((_, i) => `view360-commands-${i}.txt`);
  // Render ra file tạm rồi mới đổi tên: job hỏng/bị hủy không được phá bản phẳng cũ
  const tmpAbs = path.join(projectDir, "view360-tmp.mp4");
  const render = (encoder: ReframeEncoder): Promise<void> =>
    ctx.exec(
      "ffmpeg",
      buildRenderArgs({ src, plan, size, fps, segments, look, commandFiles, outAbs: tmpAbs, encoder }),
      projectDir,
      (line) => {
        const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line);
        if (!m) return;
        const done = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        ctx.progress(Math.min(97, (done / src.durationSec) * 97), `Xuất góc nhìn 360: ${Math.round(done)}/${Math.round(src.durationSec)}s`);
      },
    );

  try {
    segments.forEach((s, i) => fs.writeFileSync(path.join(projectDir, commandFiles[i]), s.commands, "utf8"));
    ctx.progress(1, "Xuất góc nhìn 360");
    const encoder = await chooseEncoder();
    try {
      await render(encoder);
    } catch (err) {
      if (encoder !== "nvenc" || ctx.isCanceled()) throw err;
      ctx.log("[360] NVENC lỗi - chạy lại bằng CPU (libx264).");
      await render("x264");
    }

    const ms = await ffprobeDurationMs(tmpAbs);
    if (ms === null || Math.abs(ms / 1000 - src.durationSec) > 0.5) {
      throw new Error(
        `Bản phẳng dài ${ms === null ? "?" : (ms / 1000).toFixed(2)}s, nguồn ${src.durationSec.toFixed(2)}s - ` +
          "lệch thì transcript không còn khớp, không dùng bản này",
      );
    }
    fs.renameSync(tmpAbs, outAbs);
  } finally {
    for (const f of commandFiles) fs.rmSync(path.join(projectDir, f), { force: true });
    fs.rmSync(tmpAbs, { force: true });
  }

  const report: View360Report = {
    createdAt: nowIso(),
    jobId: ctx.job.id,
    source: toRepoRel(src.abs),
    output: toRepoRel(outAbs),
    layout: src.layout,
    size,
    fps,
    durationSec: src.durationSec,
    plan,
    look,
    warnings,
  };
  fs.writeFileSync(reportPathOf(src.abs), JSON.stringify(report, null, 2) + "\n", "utf8");
  updateJob(ctx.job.id, { outputPath: report.output });
  ctx.log(`[360] Xong: ${report.output}`);
  ctx.progress(100, "Đã xuất video phẳng");
}

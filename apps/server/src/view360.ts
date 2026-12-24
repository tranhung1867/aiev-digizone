import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ffmpegSafeArgs, ffprobeSafeArgs, isPlaylistFormat } from "./ffmpegSafe.js";
import type { ReframeEncoder } from "./reframe.js";
import { resolveLenses, stitchGraph, type LensPair } from "./view360Lens.js";
import { isPlainLook, lookGraph, measureTone, parseLook, type Look360, type LookRequest } from "./view360Look.js";
import { HttpError, ensureDir, execFileCaptureAll } from "./util.js";

/**
 * Video 360 (Insta360, GoPro MAX, Theta...) -> video phẳng, do AI chọn góc nhìn.
 *
 * Chia vai giống auto-trim: SERVER đo và dựng hình, AGENT quyết định.
 *  1. `buildOverviewSheets` - trải khung 360 ra ảnh có lưới yaw/pitch cho agent NHÌN.
 *  2. Agent viết "kịch bản góc máy" (shots + keyframes).
 *  3. `buildPreviewSheets`  - ảnh tĩnh đúng khung sẽ render, để agent tự soi rồi sửa.
 *  4. `buildRenderArgs`     - một lượt ffmpeg ra file phẳng, GIỮ NGUYÊN thời lượng và
 *     tiếng của nguồn, nên transcript/mốc giây của file 360 dùng thẳng cho file phẳng.
 *
 * Quy ước góc (đã kiểm bằng ảnh có chấm đánh dấu): yaw 0 = giữa khung trải phẳng,
 * dương = sang PHẢI, ±180 = sau lưng; pitch dương = ngước LÊN.
 */

// ------------------------------------------------------------------ Nhận diện

/** Đuôi file gốc của Insta360: mắt cá kép CHƯA ghép, không phải khung trải phẳng */
const RAW_EXT = new Set([".insv"]);
const PROBE_EXT = new Set([".mp4", ".mov", ".mkv", ".m4v", ".webm"]);

/**
 * equirect     - đã ghép, trải phẳng 2:1
 * dfisheye     - một khung 2:1 chứa hai mắt cá cạnh nhau
 * dual-stream  - một file, hai luồng video, mỗi luồng một mắt cá
 * dual-file    - hai file _00_ / _10_, mỗi file một mắt cá (X2/X3 5.7K)
 */
export type Layout360 = "equirect" | "dfisheye" | "dual-stream" | "dual-file";

export interface Source360 {
  abs: string;
  layout: Layout360;
  /** File mắt cá thứ hai - chỉ có khi layout = "dual-file" */
  partnerAbs: string | null;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  /** HLG/PQ: phải tonemap riêng, không tự nâng sáng */
  hdr: boolean;
  /** Số cân chỉnh hai ống kính của file .insv thô; null = file đã ghép, hoặc không có / không khớp */
  lenses: LensPair | null;
}

interface ProbeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  color_transfer?: string;
  side_data_list?: Array<Record<string, unknown>>;
  disposition?: { attached_pic?: number };
}
interface ProbeJson {
  streams?: ProbeStream[];
  format?: { duration?: string; format_name?: string };
}

const PROBE_ARGS = ["-v", "error", "-show_streams", "-show_format", "-of", "json"];

function videoStreamsOf(json: ProbeJson): ProbeStream[] {
  return (json.streams ?? []).filter(
    (s) => s.codec_type === "video" && !!s.width && !!s.height && s.disposition?.attached_pic !== 1,
  );
}

/** Metadata cầu ghi rõ, hoặc khung đúng 2:1 từ 4K trở lên (bản encode lại hay mất metadata) */
function isMarkedEquirect(v: ProbeStream): boolean {
  const spherical = (v.side_data_list ?? []).some(
    (d) =>
      String(d.side_data_type ?? "") === "Spherical Mapping" &&
      /equirectangular/i.test(String(d.projection ?? "")),
  );
  if (spherical) return true;
  const w = v.width ?? 0;
  const h = v.height ?? 0;
  return w >= 3840 && w === h * 2;
}

const SEAM_W = 320;
const SEAM_H = 160;

/**
 * Khung này có phải ảnh trải cầu không, xét bằng hai dấu hiệu video phẳng không có:
 * mép trái nối liền mép phải, và hàng trên cùng + dưới cùng gần như một màu (mỗi hàng
 * là MỘT điểm - đỉnh đầu / dưới chân - bị kéo giãn ra).
 */
function frameWraps(px: Buffer): boolean {
  const at = (x: number, y: number): number => px[y * SEAM_W + (x % SEAM_W)];
  const rowDetail = (y: number): number => {
    let sum = 0;
    for (let x = 0; x < SEAM_W; x++) sum += Math.abs(at(x, y) - at(x + 5, y));
    return sum / SEAM_W;
  };
  let wrap = 0;
  let near = 0;
  let far = 0;
  let detail = 0;
  // Bỏ hai cực: ở đó hàng nào cũng phẳng nên không nói lên điều gì về mép
  const y0 = SEAM_H / 8;
  const rows = SEAM_H - 2 * y0;
  for (let y = y0; y < SEAM_H - y0; y++) {
    wrap += Math.abs(at(0, y) - at(SEAM_W - 1, y)) / rows;
    detail += rowDetail(y) / rows;
    for (let x = 0; x < SEAM_W - 1; x++) near += Math.abs(at(x, y) - at(x + 1, y)) / (rows * (SEAM_W - 1));
    for (let x = 0; x < SEAM_W; x++) far += Math.abs(at(x, y) - at(x + SEAM_W / 2, y)) / (rows * SEAM_W);
  }
  return (
    wrap < near * 2 + 3 &&
    // Khung tối đen / một màu thì mép nào cũng "liền" - không đủ căn cứ
    wrap < far * 0.4 &&
    rowDetail(0) < detail * 0.4 &&
    rowDetail(SEAM_H - 1) < detail * 0.4
  );
}

/**
 * Bản 360 xuất nhẹ (ví dụ 1280x640) thường mất metadata, mà khung 2:1 cỡ này cũng có
 * thể là video phẳng quay bằng điện thoại 18:9 - phải nhìn vào hình mới biết.
 */
function wrapsAround(abs: string, durationSec: number): boolean {
  let hits = 0;
  for (const at of [0.2, 0.5, 0.8]) {
    const r = spawnSync(
      "ffmpeg",
      ffmpegSafeArgs([
        "-v", "error", "-ss", (durationSec * at).toFixed(2), "-i", abs, "-frames:v", "1",
        "-vf", `scale=${SEAM_W}:${SEAM_H}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1",
      ]),
      { timeout: 8_000, windowsHide: true },
    );
    if (r.stdout?.length === SEAM_W * SEAM_H && frameWraps(r.stdout)) hits++;
  }
  return hits >= 2;
}

const detectCache = new Map<string, boolean>();

/**
 * File này có phải video 360 không? ĐỒNG BỘ vì listProjectAssets đồng bộ; kết quả
 * nhớ theo đường dẫn + dung lượng + mtime nên mỗi file chỉ tốn một lần ffprobe.
 */
export function is360Video(abs: string): boolean {
  const ext = path.extname(abs).toLowerCase();
  if (RAW_EXT.has(ext)) return true;
  if (!PROBE_EXT.has(ext)) return false;
  let key: string;
  try {
    const st = fs.statSync(abs);
    key = `${abs}|${st.size}|${st.mtimeMs}`;
  } catch {
    return false;
  }
  const hit = detectCache.get(key);
  if (hit !== undefined) return hit;
  const r = spawnSync("ffprobe", ffprobeSafeArgs([...PROBE_ARGS, abs]), {
    encoding: "utf8",
    timeout: 8_000,
    windowsHide: true,
  });
  // Không chạy được ffprobe (chưa cài) hoặc quá giờ thì đừng nhớ - lần sau thử lại
  if (r.error) return false;
  let result = false;
  try {
    const json = JSON.parse(r.stdout) as ProbeJson;
    const v = videoStreamsOf(json)[0];
    result =
      !!v &&
      (isMarkedEquirect(v) ||
        (v.width === (v.height ?? 0) * 2 && wrapsAround(abs, Number(json.format?.duration) || 0)));
  } catch {
    result = false;
  }
  detectCache.set(key, result);
  return result;
}

/** Tên file phẳng dựng từ một nguồn 360: `<stem>.flat.mp4` cạnh file gốc */
export function flatPathOf(sourceAbs: string): string {
  const stem = path.basename(sourceAbs, path.extname(sourceAbs));
  return path.join(path.dirname(sourceAbs), `${stem}.flat.mp4`);
}

/** Báo cáo góc máy đi kèm file phẳng - AI và web UI cùng đọc */
export function reportPathOf(sourceAbs: string): string {
  const stem = path.basename(sourceAbs, path.extname(sourceAbs));
  return path.join(path.dirname(sourceAbs), `${stem}.view360.json`);
}

/**
 * Các khoảng tiny planet / xoay khung trong bản phẳng (giây) - [] nếu file không phải bản phẳng 360.
 * Những cú này thường đặt đúng chỗ KHÔNG có tiếng (mở đầu, vẫy tay chào): bước tự
 * động cắt mà coi là khoảng lặng thì xén mất hiệu ứng, nên nó phải chừa ra.
 */
export function effectSpansOf(flatAbs: string): Array<{ start: number; end: number }> {
  const m = /^(.*)\.flat\.mp4$/i.exec(flatAbs);
  if (!m) return [];
  let shots: unknown;
  try {
    shots = (JSON.parse(fs.readFileSync(`${m[1]}.view360.json`, "utf8")) as { plan?: { shots?: unknown } }).plan
      ?.shots;
  } catch {
    return [];
  }
  if (!Array.isArray(shots)) return [];
  const out: Array<{ start: number; end: number }> = [];
  for (const shot of shots as Shot360[]) {
    const keys = shot?.keyframes;
    if (!Array.isArray(keys) || keys.length < 2) continue;
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1];
      const b = keys[i];
      const rolls = (a.roll ?? 0) !== (b.roll ?? 0);
      if (!(shot.projection === "planet" || rolls) || !(b.t > a.t)) continue;
      const last = out[out.length - 1];
      if (last && a.t - last.end < 0.05) last.end = b.t;
      else out.push({ start: a.t, end: b.t });
    }
  }
  return out;
}

/** `VID_20240416_213000_00_001.insv` <-> `..._10_001.insv` (tên có thể đã đổi "_" thành "-") */
const LENS_NAME = /^(.*\d{8}[-_]\d{6}[-_])(00|10)([-_]\d+(?:-\d+)?\.insv)$/i;

/** File mắt cá thứ hai của một cặp - null nếu không phải cặp hoặc file kia không có */
function lensPartnerOf(abs: string): { lens: "00" | "10"; partner: string } | null {
  const m = LENS_NAME.exec(path.basename(abs));
  if (!m) return null;
  const partner = path.join(path.dirname(abs), `${m[1]}${m[2] === "00" ? "10" : "00"}${m[3]}`);
  return fs.existsSync(partner) ? { lens: m[2] as "00" | "10", partner } : null;
}

/** File `_10_` đi kèm `_00_`: không phải một nguồn riêng, đừng giao cho agent hai lần */
export function isSecondLens(abs: string): boolean {
  return lensPartnerOf(abs)?.lens === "10";
}

function parseRate(raw: string | undefined): number {
  const [a, b] = (raw ?? "").split("/").map(Number);
  const v = b ? a / b : a;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Đọc thông số + cách xếp mắt cá. Ném HttpError khi không phải nguồn 360 dùng được. */
export async function probe360(inputAbs: string): Promise<Source360> {
  let abs = inputAbs;
  const pair = lensPartnerOf(abs);
  if (pair?.lens === "10") abs = pair.partner;

  const { code, stdout, stderr } = await execFileCaptureAll(
    "ffprobe",
    ffprobeSafeArgs([...PROBE_ARGS, abs]),
    { timeoutMs: 60_000 },
  );
  const name = path.basename(abs);
  if (code !== 0) {
    throw new HttpError(400, "VIEW360_UNREADABLE", `ffprobe không đọc được "${name}": ${stderr.trim().slice(0, 300)}`);
  }
  const json = JSON.parse(stdout) as ProbeJson;
  if (isPlaylistFormat(json.format?.format_name)) {
    throw new HttpError(400, "VIEW360_UNREADABLE", `"${name}" là playlist, không phải video`);
  }
  const videos = videoStreamsOf(json);
  const v = videos[0];
  if (!v) throw new HttpError(400, "VIEW360_UNREADABLE", `"${name}" không có luồng video`);
  const w = v.width as number;
  const h = v.height as number;
  const isRaw = RAW_EXT.has(path.extname(abs).toLowerCase());

  let layout: Layout360;
  let partnerAbs: string | null = null;
  if (!isRaw) {
    // Người gọi chỉ đích danh file này: tỉ lệ 2:1 là đủ, không đòi 4K như lúc tự dò
    if (!isMarkedEquirect(v) && w !== h * 2) {
      throw new HttpError(
        400,
        "NOT_360",
        `"${name}" (${w}x${h}) không phải video 360 đã ghép (khung trải phẳng phải đúng tỉ lệ 2:1)`,
      );
    }
    layout = "equirect";
  } else if (videos.length >= 2 && videos[1].width === w && videos[1].height === h) {
    layout = "dual-stream";
  } else if (w === h * 2) {
    layout = "dfisheye";
  } else if (w === h && pair) {
    layout = "dual-file";
    partnerAbs = pair.lens === "00" ? pair.partner : inputAbs;
  } else {
    throw new HttpError(
      400,
      "INSV_LAYOUT_UNSUPPORTED",
      `"${name}" (${w}x${h}, ${videos.length} luồng video) chỉ có một ống kính hoặc xếp hình lạ. ` +
        "Máy quay ra hai file _00_ và _10_ thì tải lên CẢ HAI, giữ nguyên tên; " +
        "không thì xuất video 360 đã ghép (MP4 2:1) từ phần mềm của hãng.",
    );
  }

  const durationSec = Number(json.format?.duration) || 0;
  if (durationSec <= 0) {
    throw new HttpError(400, "VIEW360_UNREADABLE", `Không đo được thời lượng của "${name}"`);
  }
  const src: Source360 = {
    abs,
    layout,
    partnerAbs,
    width: layout === "dual-stream" || layout === "dual-file" ? w * 2 : w,
    height: h,
    fps: parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate) || 30,
    durationSec,
    hasAudio: (json.streams ?? []).some((s) => s.codec_type === "audio"),
    hdr: v.color_transfer === "arib-std-b67" || v.color_transfer === "smpte2084",
    lenses: null,
  };
  src.lenses = await resolveLenses(src, LENS_FOV_DEFAULT);
  return src;
}

// ------------------------------------------------------------------ Kịch bản góc máy

/** Xoay cả quả cầu trước khi chọn góc - chỉnh chân trời nghiêng / file gốc nằm ngang */
export interface Level360 {
  yaw: number;
  pitch: number;
  roll: number;
}

export interface Keyframe360 {
  /** Giây trong video nguồn */
  t: number;
  yaw: number;
  pitch: number;
  /** Góc nhìn theo CẠNH DÀI của khung đích, độ */
  fov: number;
  /** Xoay khung quanh trục nhìn, độ; dương = hình nghiêng ngược chiều kim đồng hồ. Không gập về ±180 */
  roll: number;
}

/**
 * flat   - phối cảnh thường, đường thẳng ra thẳng
 * planet - chiếu nổi (stereographic): nhìn xuống + fov lớn thành "tiny planet", thu fov về
 *          khoảng 100 thì gần như trùng khung thường nên bay từ hành tinh vào người được
 */
export type Projection360 = "flat" | "planet";

/**
 * Cách VÀO shot từ shot liền trước. "cut" = cắt thẳng; whip-* = máy quay vụt sang bên đó rồi khựng lại ở góc mới;
 * "zoom" = lao vào rồi bật ra ở góc mới. Không đổi mốc cắt nên tiếng và phụ đề vẫn khớp.
 */
export type Join360 = "cut" | "whip-left" | "whip-right" | "zoom";
const JOINS: readonly string[] = ["cut", "whip-left", "whip-right", "zoom"];

export interface Shot360 {
  start: number;
  end: number;
  projection: Projection360;
  keyframes: Keyframe360[];
  join: Join360;
  reason: string;
  /** Khung hình cho xem ai/cái gì. Agent không khai thì tính là người nói, để không lọt qua bước chặn */
  show: "speaker" | "place";
}

export interface Plan360 {
  level: Level360;
  /** Góc mở của mỗi mắt cá - chỉ dùng cho file .insv chưa ghép */
  lensFov: number;
  look: LookRequest;
  shots: Shot360[];
}

export const FOV_MIN = 40;
export const FOV_MAX = 120;
export const FOV_DEFAULT = 90;
const LENS_FOV_DEFAULT = 190;
/** Lia nhanh hơn mức này là người xem chóng mặt - cảnh báo, không chặn */
const PAN_WARN_DEG_PER_SEC = 45;
/** Hành tinh xoay quanh tâm khung, mắt chịu được nhanh hơn lia ngang */
const PLANET_WARN_DEG_PER_SEC = 90;
const ROLL_WARN_DEG_PER_SEC = 300;
const PLANET_FOV_MIN = 60;
const PLANET_FOV_MAX = 320;
const PLANET_FOV_DEFAULT = 270;
const MAX_ROLL = 1080;
const MIN_SHOT_SEC = 0.5;
const MAX_SHOTS = 400;
const MAX_KEYFRAMES = 4000;
/** Clip ngắn hơn mức này giữ một hướng là bình thường */
const ONE_DIRECTION_MIN_SEC = 30;
/** Hai hướng lệch nhau dưới mức này: chủ thể chính vẫn nằm trong khung, chưa phải nhìn sang chỗ khác */
const SAME_DIRECTION_DEG = 35;
const ONE_DIRECTION_SHARE = 0.9;
/** Quay 360 là để cho xem không gian: người nói chiếm quá nửa thời lượng là quá nhiều */
const SPEAKER_MAX_SHARE = 0.5;

const invalid = (msg: string): HttpError => new HttpError(400, "INVALID_PLAN", msg);

function numberIn(
  raw: unknown,
  fallback: number | null,
  min: number,
  max: number,
  label: string,
): number {
  if (raw === undefined || raw === null) {
    if (fallback === null) throw invalid(`Thiếu ${label}`);
    return fallback;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < min || raw > max) {
    throw invalid(`${label} phải là số trong khoảng ${min}..${max}, nhận ${JSON.stringify(raw)}`);
  }
  return raw;
}

function recordOf(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${label} phải là object`);
  return raw as Record<string, unknown>;
}

export function parseLevel(raw: unknown): Level360 {
  if (raw === undefined || raw === null) return { yaw: 0, pitch: 0, roll: 0 };
  const o = recordOf(raw, "level");
  return {
    yaw: numberIn(o.yaw, 0, -180, 180, "level.yaw"),
    pitch: numberIn(o.pitch, 0, -180, 180, "level.pitch"),
    roll: numberIn(o.roll, 0, -180, 180, "level.roll"),
  };
}

export function parseLensFov(raw: unknown): number {
  return numberIn(raw, LENS_FOV_DEFAULT, 170, 220, "lensFov");
}

/**
 * Kiểm + chuẩn hóa kịch bản agent gửi lên. Khoảng trống giữa hai shot được lấp bằng
 * cách kéo dài shot trước: file phẳng phải dài ĐÚNG bằng nguồn thì transcript mới khớp.
 */
export function parsePlan(
  body: Record<string, unknown>,
  durationSec: number,
): { plan: Plan360; warnings: string[]; coverage: Coverage360 } {
  const rawShots = body.shots;
  if (!Array.isArray(rawShots) || rawShots.length === 0) {
    throw invalid("shots phải là mảng có ít nhất một shot { start, end, keyframes, reason }");
  }
  if (rawShots.length > MAX_SHOTS) throw invalid(`Tối đa ${MAX_SHOTS} shot`);
  const warnings: string[] = [];
  let total = 0;

  const shots = rawShots.map((raw, i): Shot360 => {
    const label = `shots[${i}]`;
    const o = recordOf(raw, label);
    const start = numberIn(o.start, null, 0, durationSec, `${label}.start`);
    // Agent hay làm tròn lên mốc cuối - lệch dưới 1s thì kẹp, không bắt gửi lại
    const end = Math.min(durationSec, numberIn(o.end, null, 0, durationSec + 1, `${label}.end`));
    if (end - start < MIN_SHOT_SEC) throw invalid(`${label} ngắn hơn ${MIN_SHOT_SEC}s`);
    if (!Array.isArray(o.keyframes) || o.keyframes.length === 0) {
      throw invalid(`${label}.keyframes phải có ít nhất một mốc { t, yaw, pitch?, fov? }`);
    }
    const projection = o.projection ?? "flat";
    if (projection !== "flat" && projection !== "planet") throw invalid(`${label}.projection phải là "flat" hoặc "planet"`);
    const [fovMin, fovMax, fovDefault] =
      projection === "planet" ? [PLANET_FOV_MIN, PLANET_FOV_MAX, PLANET_FOV_DEFAULT] : [FOV_MIN, FOV_MAX, FOV_DEFAULT];
    const show = o.show ?? "speaker";
    if (show !== "speaker" && show !== "place") throw invalid(`${label}.show phải là "speaker" hoặc "place"`);
    total += o.keyframes.length;
    if (total > MAX_KEYFRAMES) throw invalid(`Tối đa ${MAX_KEYFRAMES} keyframe`);
    const keyframes = o.keyframes
      .map((k, j): Keyframe360 => {
        const kl = `${label}.keyframes[${j}]`;
        const ko = recordOf(k, kl);
        const t = numberIn(ko.t, start, 0, durationSec + 1, `${kl}.t`);
        if (t < start - 0.05 || t > end + 0.05) {
          throw invalid(`${kl}.t = ${t} nằm ngoài shot ${start}-${end}s`);
        }
        return {
          t: Math.min(end, Math.max(start, t)),
          yaw: wrapDeg(numberIn(ko.yaw, null, -360, 360, `${kl}.yaw`)),
          pitch: numberIn(ko.pitch, 0, -90, 90, `${kl}.pitch`),
          fov: numberIn(ko.fov, fovDefault, fovMin, fovMax, `${kl}.fov`),
          roll: numberIn(ko.roll, 0, -MAX_ROLL, MAX_ROLL, `${kl}.roll`),
        };
      })
      .sort((a, b) => a.t - b.t)
      // Hai keyframe cùng mốc: giữ cái sau, không thì nội suy chia cho 0
      .filter((k, j, all) => j === all.length - 1 || all[j + 1].t - k.t > 1e-3);
    const join = o.join ?? "cut";
    if (typeof join !== "string" || !JOINS.includes(join)) throw invalid(`${label}.join phải là một trong: ${JOINS.join(" | ")}`);
    return {
      start,
      end,
      projection,
      join: join as Join360,
      keyframes,
      reason: typeof o.reason === "string" ? o.reason.trim().slice(0, 500) : "",
      show,
    };
  });

  shots.sort((a, b) => a.start - b.start);
  for (let i = 1; i < shots.length; i++) {
    const gap = shots[i].start - shots[i - 1].end;
    if (gap < -0.05) {
      throw invalid(`Hai shot chồng nhau: ${shots[i - 1].start}-${shots[i - 1].end}s và ${shots[i].start}-${shots[i].end}s`);
    }
    if (gap > 0.05) warnings.push(`Khoảng trống ${shots[i - 1].end}-${shots[i].start}s: giữ tiếp góc của shot trước.`);
    shots[i - 1].end = shots[i].start;
  }
  if (shots[0].start > 0.05) warnings.push(`Chưa có góc cho 0-${shots[0].start}s: dùng luôn góc của shot đầu.`);
  shots[0].start = 0;
  const last = shots[shots.length - 1];
  if (durationSec - last.end > 0.05) warnings.push(`Chưa có góc cho ${last.end}-${durationSec}s: giữ tiếp góc của shot cuối.`);
  last.end = durationSec;

  for (const s of shots) {
    const path360 = shotPath(s);
    const peakOf = (curve: (t: number) => number): number => {
      let peak = 0;
      for (let t = s.start; t + 0.1 <= s.end; t += 0.1) peak = Math.max(peak, Math.abs(curve(t + 0.1) - curve(t)) / 0.1);
      return Math.round(peak);
    };
    const panLimit = s.projection === "planet" ? PLANET_WARN_DEG_PER_SEC : PAN_WARN_DEG_PER_SEC;
    const pan = peakOf(path360.yaw);
    if (pan > panLimit) {
      warnings.push(
        `Shot ${s.start}-${s.end}s lia tới ${pan}°/s (nên dưới ${panLimit}°/s) - ` +
          "tách thành hai shot (cắt thẳng) hoặc giãn keyframe.",
      );
    }
    const roll = peakOf(path360.roll);
    if (roll > ROLL_WARN_DEG_PER_SEC) {
      warnings.push(`Shot ${s.start}-${s.end}s xoay khung tới ${roll}°/s (nên dưới ${ROLL_WARN_DEG_PER_SEC}°/s) - giãn keyframe.`);
    }
  }
  const joins = shots.filter((s, i) => i > 0 && s.join !== "cut");
  for (const s of joins) {
    if (joinOf(shots, shots.indexOf(s)) === "cut") {
      warnings.push(`Shot ${s.start}-${s.end}s: cú nối "${s.join}" bị bỏ vì một bên là tiny planet - ở đó là cắt thẳng.`);
    }
  }
  if (joins.length > Math.max(3, durationSec / 10)) {
    warnings.push(`${joins.length} cú nối quét/zoom trong ${Math.round(durationSec)}s là quá dày: chỉ để ở chỗ đổi khu vực, còn lại cắt thẳng.`);
  }
  const coverage = coverageOf(shots);
  const stuck = oneDirectionProblem(coverage, durationSec);
  if (stuck) warnings.push(stuck);
  warnings.push(...speakerInPlaceShots(shots));
  const signature = shots.some(
    (s) => s.projection === "planet" || s.keyframes.some((k) => Math.abs(k.roll - s.keyframes[0].roll) >= 180),
  );
  if (durationSec >= 30 && !signature) {
    warnings.push(
      "Chưa có cú đặc trưng 360 nào (tiny planet, xoay lộn khung). Video tour/vlog/sự kiện nên có ít nhất hai cú: " +
        "mở đầu và chào kết / lúc nói diện tích / lúc đổi chỗ. Nội dung nghiêm túc thì bỏ qua cảnh báo này.",
    );
  }
  return {
    plan: { level: parseLevel(body.level), lensFov: parseLensFov(body.lensFov), look: parseLook(body.look), shots },
    warnings,
    coverage,
  };
}

/** Khung hình nhìn đi những đâu - để AI và người dùng thấy ngay kịch bản có khai thác 360 không */
export interface Coverage360 {
  /** Hướng được giữ lâu nhất */
  mainYaw: number;
  /** Tỷ lệ thời gian nhìn quanh hướng đó, 0..1 */
  mainShare: number;
  /** Số giây nhìn sang chỗ khác (tiny planet tính là nhìn chỗ khác) */
  awaySec: number;
  /** Tỷ lệ thời gian khung hình có người nói (shot khai show: "speaker" hoặc không khai), 0..1 */
  speakerShare: number;
}

export function coverageOf(shots: Shot360[]): Coverage360 {
  const step = 0.1;
  const yaws: number[] = [];
  let samples = 0;
  let speaker = 0;
  for (const s of shots) {
    const at = shotPath(s).yaw;
    for (let t = s.start + step / 2; t < s.end; t += step) {
      samples++;
      if (s.show === "speaker") speaker++;
      if (s.projection === "flat") yaws.push(wrapDeg(at(t)));
    }
  }
  let mainYaw = 0;
  let most = 0;
  for (let c = -180; c < 180; c += 5) {
    const offsets = yaws.map((y) => wrapDeg(y - c)).filter((d) => Math.abs(d) <= SAME_DIRECTION_DEG);
    if (offsets.length <= most) continue;
    most = offsets.length;
    // Báo hướng trung bình thật, không báo mép cửa sổ dò
    mainYaw = wrapDeg(c + offsets.reduce((sum, d) => sum + d, 0) / most);
  }
  return {
    mainYaw: Math.round(mainYaw),
    mainShare: samples ? Math.round((most / samples) * 100) / 100 : 0,
    awaySec: Math.round((samples - most) * step * 10) / 10,
    speakerShare: samples ? Math.round((speaker / samples) * 100) / 100 : 0,
  };
}

/** Kịch bản khai thác 360 quá ít: lý do để từ chối, null = ổn */
export function oneDirectionProblem(c: Coverage360, durationSec: number): string | null {
  if (durationSec < ONE_DIRECTION_MIN_SEC) return null;
  const pct = (n: number): string => `${Math.round(n * 100)}%`;
  const fix = "dành phần lớn thời lượng cho không gian đang được nhắc tới, người nói chỉ 20-35% (mục \"Tour\" của skill video-360).";
  if (c.mainShare >= ONE_DIRECTION_SHARE) {
    return `Kịch bản nhìn quanh yaw ${c.mainYaw} suốt ${pct(c.mainShare)} thời lượng, chỉ ${c.awaySec}s nhìn chỗ khác: ${fix}`;
  }
  if (c.speakerShare > SPEAKER_MAX_SHARE) {
    return (
      `Người nói chiếm ${pct(c.speakerShare)} thời lượng: ${fix} ` +
      "Shot cho xem không gian mà KHÔNG có người nói trong khung thì khai `show: \"place\"`."
    );
  }
  return null;
}

/**
 * Shot khai là cho xem không gian nhưng nhìn gần đúng hướng mặt người nói: nhiều khả năng chỉ là
 * lệch khung, người nói vẫn đứng đó. Chỉ nhắc, vì bản đã ghép thì người nói trôi khắp khung.
 */
function speakerInPlaceShots(shots: Shot360[]): string[] {
  const faces = shots.filter((s) => s.show === "speaker" && s.projection === "flat").map((s) => s.keyframes[0].yaw);
  return shots
    .filter((s) => s.show === "place" && s.projection === "flat")
    .filter((s) => s.keyframes.every((k) => faces.some((y) => Math.abs(wrapDeg(k.yaw - y)) <= SAME_DIRECTION_DEG)))
    .map((s) => `Shot ${s.start}-${s.end}s khai "place" nhưng nhìn gần hướng người nói: xem lại ảnh preview, còn người trong khung thì đổi góc.`);
}

/** Dưới mức này khung cắt ra phải phóng to quá đà - nói trước, đừng để render xong mới thấy mờ */
const MIN_SOURCE_SHARE = 0.5;

/** Nguồn đủ nét cho khung đích không? Tính ở góc nhìn mặc định; null = đủ */
export function resolutionWarning(src: Source360, size: Size): string | null {
  const real = Math.round((src.width * FOV_DEFAULT) / 360);
  const need = Math.max(size.width, size.height);
  if (real >= need * MIN_SOURCE_SHARE) return null;
  return (
    `Nguồn ${src.width}x${src.height} quá nhỏ: ở fov ${FOV_DEFAULT} chỉ có khoảng ${real}px thật cho cạnh ${need}px, ` +
    "hình sẽ mờ. Xuất lại video 360 ở độ phân giải gốc (5.7K/8K) nếu có."
  );
}

/** Về (-180, 180] */
export function wrapDeg(deg: number): number {
  const m = (((deg + 180) % 360) + 360) % 360;
  return m === 0 ? 180 : m - 180;
}

// ------------------------------------------------------------------ Nội suy

/**
 * Nội suy Hermite đơn điệu (Fritsch-Carlson), độ dốc 0 ở hai đầu.
 * Hai keyframe thì thành ease-in-out; nhiều keyframe bám chủ thể thì đi liền mạch,
 * không khựng ở từng mốc và không vọt quá góc đã chọn như Catmull-Rom.
 */
function monotoneCurve(ts: number[], vs: number[]): (t: number) => number {
  const n = ts.length;
  if (n === 1) return () => vs[0];
  const d = Array.from({ length: n - 1 }, (_, i) => (vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]));
  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const h0 = ts[i] - ts[i - 1];
    const h1 = ts[i + 1] - ts[i];
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  return (t) => {
    if (t <= ts[0]) return vs[0];
    if (t >= ts[n - 1]) return vs[n - 1];
    let i = 0;
    while (t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i];
    const u = (t - ts[i]) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * vs[i] +
      (u3 - 2 * u2 + u) * h * m[i] +
      (-2 * u3 + 3 * u2) * vs[i + 1] +
      (u3 - u2) * h * m[i + 1]
    );
  };
}

interface ShotPath {
  /** Yaw LIÊN TỤC (có thể vượt ±180) - wrapDeg trước khi đưa cho ffmpeg */
  yaw(t: number): number;
  pitch(t: number): number;
  fov(t: number): number;
  /** LIÊN TỤC như yaw: 0 -> 360 là lộn trọn một vòng */
  roll(t: number): number;
}

function shotPath(shot: Shot360): ShotPath {
  const ts = shot.keyframes.map((k) => k.t);
  // Trải yaw theo đường NGẮN: 170 -> -170 là lia 20°, không phải quay ngược 340°
  const yaws: number[] = [];
  for (const k of shot.keyframes) {
    const prev = yaws[yaws.length - 1];
    yaws.push(prev === undefined ? k.yaw : prev + wrapDeg(k.yaw - prev));
  }
  return {
    yaw: monotoneCurve(ts, yaws),
    pitch: monotoneCurve(ts, shot.keyframes.map((k) => k.pitch)),
    fov: monotoneCurve(ts, shot.keyframes.map((k) => k.fov)),
    roll: monotoneCurve(ts, shot.keyframes.map((k) => k.roll)),
  };
}

/** Mỗi bên điểm cắt của một cú nối, giây */
const JOIN_SEC = 0.2;
const JOIN_YAW = 65;

/** Cú nối chỉ chạy giữa hai khung thường: đổi kiểu chiếu là sang đoạn dựng khác, góc hai bên không nối được */
function joinOf(shots: Shot360[], i: number): Join360 {
  const [prev, next] = [shots[i - 1], shots[i]];
  return prev && next && prev.projection === "flat" && next.projection === "flat" ? next.join : "cut";
}

/** Nửa bề dài cú nối tại điểm cắt vào shot `i`: shot quá ngắn thì cú nối ngắn theo */
const joinSpan = (shots: Shot360[], i: number): number =>
  Math.min(JOIN_SEC, (shots[i].end - shots[i].start) / 4, (shots[i - 1].end - shots[i - 1].start) / 4);

/**
 * Đường đi của shot `i` kèm cú nối hai đầu: shot trước tăng tốc rời góc của nó, shot sau đang đà
 * cùng chiều thì hãm lại đúng góc đã chọn. Cắt nằm ở chỗ nhanh nhất nên mắt không thấy.
 */
function joinedPath(shots: Shot360[], i: number): ShotPath {
  const base = shotPath(shots[i]);
  const intoThis = i > 0 ? joinOf(shots, i) : "cut";
  const intoNext = i < shots.length - 1 ? joinOf(shots, i + 1) : "cut";
  if (intoThis === "cut" && intoNext === "cut") return base;
  // 0 = chưa bị ảnh hưởng, 1 = đúng điểm cắt
  const head = (t: number): number =>
    intoThis === "cut" ? 0 : Math.max(0, 1 - (t - shots[i].start) / joinSpan(shots, i)) ** 3;
  const tail = (t: number): number =>
    intoNext === "cut" ? 0 : Math.max(0, 1 - (shots[i].end - t) / joinSpan(shots, i + 1)) ** 3;
  const dir = (j: Join360): number => (j === "whip-right" ? 1 : j === "whip-left" ? -1 : 0);
  return {
    ...base,
    yaw: (t) => base.yaw(t) + JOIN_YAW * (dir(intoNext) * tail(t) - dir(intoThis) * head(t)),
    fov: (t) =>
      base.fov(t) * (1 - (intoNext === "zoom" ? 0.5 : 0) * tail(t)) * (1 + (intoThis === "zoom" ? 0.3 : 0) * head(t)),
  };
}

/**
 * Vệt nhòe quanh các cú nối, nhãn `from` -> `to`. Quét ngang 65 độ trong 0,2 giây mà khung nào cũng nét thì
 * thành giật hình chứ không ra cú lia. null = kịch bản không có cú nối nào.
 */
function joinBlur(shots: Shot360[], size: Size, from: string, to: string): string | null {
  const spans = (kinds: Join360[], part: number): string =>
    shots
      .map((s, i) => {
        if (i === 0 || !kinds.includes(joinOf(shots, i))) return null;
        const half = joinSpan(shots, i) * part;
        return `between(t,${(s.start - half).toFixed(3)},${(s.start + half).toFixed(3)})`;
      })
      .filter(Boolean)
      .join("+");
  const whips: Join360[] = ["whip-left", "whip-right"];
  const px = (k: number): number => Math.max(1, Math.round(size.width * k));
  const chain: string[] = [];
  if (spans(whips, 1)) {
    chain.push(`avgblur=sizeX=${px(0.012)}:sizeY=1:enable='${spans(whips, 0.8)}'`);
    chain.push(`avgblur=sizeX=${px(0.05)}:sizeY=1:enable='${spans(whips, 0.45)}'`);
  }
  if (spans(["zoom"], 1)) chain.push(`gblur=sigma=${px(0.008)}:enable='${spans(["zoom"], 0.45)}'`);
  return chain.length > 0 ? `[${from}]${chain.join(",")}[${to}]` : null;
}

export interface Size {
  width: number;
  height: number;
}

/** Góc theo cạnh dài -> góc theo ĐƯỜNG CHÉO: v360 tự suy ra cả hai chiều từ một số này */
export function diagonalFov(longSideFov: number, size: Size, projection: Projection360): number {
  const long = Math.max(size.width, size.height);
  // Phẳng: r = tan(góc/2); chiếu nổi: r = 2tan(góc/4)
  const part = projection === "planet" ? 720 : 360;
  const half = Math.tan((longSideFov * Math.PI) / part);
  return (Math.atan((half * Math.hypot(size.width, size.height)) / long) * part) / Math.PI;
}

interface ViewState {
  yaw: string;
  pitch: string;
  roll: string;
  d_fov: string;
}

function viewAt(p: ShotPath, t: number, size: Size, projection: Projection360): ViewState {
  return {
    yaw: wrapDeg(p.yaw(t)).toFixed(2),
    pitch: p.pitch(t).toFixed(2),
    roll: wrapDeg(p.roll(t)).toFixed(2),
    d_fov: diagonalFov(p.fov(t), size, projection).toFixed(2),
  };
}

const VIEW_KEYS = ["yaw", "pitch", "roll", "d_fov"] as const;

const viewOptions = (v: ViewState): string => VIEW_KEYS.map((k) => `${k}=${v[k]}`).join(":");
const outputOf = (projection: Projection360): string => (projection === "planet" ? "sg" : "flat");

/** Một dải shot liền nhau cùng kiểu chiếu: v360 không đổi được kiểu chiếu giữa chừng */
export interface ViewSegment {
  projection: Projection360;
  /** Mốc giây tuyệt đối, lùi nửa frame để làm tròn không đẩy lệnh/điểm cắt sang frame sau */
  from: number;
  to: number | null;
  initial: ViewState;
  /** Nội dung file lệnh cho filter `sendcmd` */
  commands: string;
}

/**
 * Kịch bản -> lệnh cho từng frame, CHỈ ghi thông số vừa đổi. Mỗi lệnh bắt v360 tính lại
 * cả bảng ánh xạ (~0,1s ở 1080x1920) nên shot đứng yên không được phát lệnh nào.
 */
export function buildSegments(shots: Shot360[], fps: number, size: Size): ViewSegment[] {
  const segments: ViewSegment[] = [];
  const frames = Math.ceil(shots[shots.length - 1].end * fps) + 1;
  let state: ViewState | null = null;
  let lines: string[] = [];
  let si = 0;
  let current = joinedPath(shots, 0);
  const flush = (): void => {
    const last = segments[segments.length - 1];
    if (last) last.commands = lines.join("\n") + "\n";
    lines = [];
  };
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    while (si < shots.length - 1 && t >= shots[si + 1].start - 0.5 / fps) {
      si++;
      current = joinedPath(shots, si);
    }
    const { projection } = shots[si];
    const next = viewAt(current, t, size, projection);
    const at = (f - 0.5) / fps;
    const open = segments[segments.length - 1];
    if (!state || open.projection !== projection) {
      flush();
      if (open) open.to = at;
      segments.push({ projection, from: Math.max(0, at), to: null, initial: next, commands: "" });
      state = next;
      continue;
    }
    const before: ViewState = state;
    const changed = VIEW_KEYS.filter((k) => next[k] !== before[k]);
    if (changed.length === 0) continue;
    const name = `v360@view${segments.length - 1}`;
    lines.push(`${at.toFixed(5)} ${changed.map((k) => `${name} ${k} ${next[k]}`).join(", ")};`);
    state = next;
  }
  flush();
  return segments;
}

// ------------------------------------------------------------------ Lệnh ffmpeg

function inputArgs(src: Source360, atSec?: number): string[] {
  const seek = atSec === undefined ? [] : ["-ss", atSec.toFixed(3)];
  const args = [...seek, "-i", src.abs];
  if (src.partnerAbs) args.push(...seek, "-i", src.partnerAbs);
  return args;
}

const isLevelled = (l: Level360): boolean => l.yaw === 0 && l.pitch === 0 && l.roll === 0;

/**
 * Chuỗi filter đưa mọi kiểu nguồn về khung TRẢI PHẲNG đã cân chân trời, nhãn ra [eq].
 * `width` có giá trị = thu nhỏ (ảnh xem), null = giữ cỡ gốc (render).
 */
function toEquirect(
  src: Source360,
  opts: { level: Level360; lensFov: number; width: number | null; head?: string },
): string {
  const head = opts.head ? `${opts.head},` : "";
  const w = opts.width ?? src.width;
  const h = Math.floor(w / 4) * 2;
  const rot = isLevelled(opts.level)
    ? ""
    : `:yaw=${opts.level.yaw}:pitch=${opts.level.pitch}:roll=${opts.level.roll}`;
  if (src.layout === "equirect") {
    const scale = opts.width ? `scale=${w}:${h}` : "";
    const level = rot ? `v360=e:e:w=${w}:h=${h}${rot}` : "";
    const chain = [scale, level].filter(Boolean).join(",") || "null";
    return `[0:v:0]${head}${chain}[eq]`;
  }
  const level = rot ? `[flat]v360=e:e:w=${w}:h=${h}${rot}[eq]` : "";
  const stitched = stitchGraph(src, { lensFov: opts.lensFov, w, h, head, out: level ? "flat" : "eq" });
  return level ? `${stitched};${level}` : stitched;
}

export function buildRenderArgs(input: {
  src: Source360;
  plan: Plan360;
  size: Size;
  fps: number;
  segments: ViewSegment[];
  look: Look360;
  /** Mỗi segment một tên file, TƯƠNG ĐỐI với cwd: "C:\..." trong chuỗi filter phải escape hai tầng, dễ hỏng */
  commandFiles: string[];
  outAbs: string;
  encoder: ReframeEncoder;
}): string[] {
  const { src, plan, size, segments } = input;
  const many = segments.length > 1;
  const views = segments.map((seg, i) => {
    const end = seg.to === null ? "" : `:end=${seg.to.toFixed(5)}`;
    const cut = many ? `trim=start=${seg.from.toFixed(5)}${end},` : "";
    // Góc đứng yên từ đầu tới cuối thì không có lệnh nào, mà sendcmd gặp file trống là lỗi
    const send = seg.commands.trim() ? `sendcmd=f=${input.commandFiles[i]},` : "";
    // Đặt TÊN cho filter: lệnh gửi tới "v360" trần sẽ trúng cả v360 cân chân trời phía trước
    return (
      `[eq${many ? i : ""}]${cut}${send}` +
      `v360@view${i}=e:${outputOf(seg.projection)}:w=${size.width}:h=${size.height}:interp=lanczos:reset_rot=1:` +
      `${viewOptions(seg.initial)},setsar=1${many ? ",setpts=PTS-STARTPTS" : ""}[seg${i}]`
    );
  });
  const blur = joinBlur(plan.shots, size, "sharp", "view");
  const flat = blur ? "sharp" : "view";
  const labels = (name: string): string => segments.map((_, i) => `[${name}${i}]`).join("");
  const filter = [
    toEquirect(src, { level: plan.level, lensFov: plan.lensFov, width: null, head: `fps=${input.fps}` }),
    ...(many ? [`[eq]split=${segments.length}${labels("eq")}`] : []),
    ...views,
    many ? `${labels("seg")}concat=n=${segments.length}:v=1:a=0[${flat}]` : `[seg0]null[${flat}]`,
    ...(blur ? [blur] : []),
    isPlainLook(input.look) ? "[view]format=yuv420p[v]" : lookGraph(input.look, "view", "v"),
  ].join(";");
  const enc =
    input.encoder === "nvenc"
      ? ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "19"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"];
  return ffmpegSafeArgs([
    "-y",
    "-hide_banner",
    "-stats_period",
    "2",
    ...inputArgs(src),
    "-filter_complex",
    filter,
    "-map",
    "[v]",
    "-map",
    "0:a:0?",
    ...enc,
    // Ghi rõ hệ màu: thiếu là trình phát tự đoán và lệch màu so với ảnh xem trước
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    // Keyframe dày: trình chỉnh sửa và Remotion tua liên tục trong file này
    "-g",
    String(Math.round(input.fps * 2)),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ac",
    "2",
    "-movflags",
    "+faststart",
    input.outAbs,
  ]);
}

// ------------------------------------------------------------------ Ảnh cho agent nhìn

interface Bitmap {
  width: number;
  height: number;
  data: Buffer;
}

/** Chữ số 5x7 vẽ thẳng vào ảnh: filter drawtext cần font hệ thống, máy Windows hay thiếu */
const GLYPHS: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["01110", "10001", "00001", "00110", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
};

type Rgb = [number, number, number];
const BLACK: Rgb = [0, 0, 0];
const YELLOW: Rgb = [255, 230, 0];
const CYAN: Rgb = [0, 230, 255];

function fillRect(img: Bitmap, x: number, y: number, w: number, h: number, c: Rgb, alpha = 1): void {
  const x1 = Math.min(img.width, Math.round(x + w));
  const y1 = Math.min(img.height, Math.round(y + h));
  for (let py = Math.max(0, Math.round(y)); py < y1; py++) {
    for (let px = Math.max(0, Math.round(x)); px < x1; px++) {
      const o = (py * img.width + px) * 3;
      for (let k = 0; k < 3; k++) img.data[o + k] = Math.round(img.data[o + k] * (1 - alpha) + c[k] * alpha);
    }
  }
}

function drawText(img: Bitmap, text: string, x: number, y: number, scale: number, color: Rgb): void {
  const width = text.length * 6 * scale + scale;
  const left = Math.max(0, Math.min(img.width - width, Math.round(x)));
  fillRect(img, left, y, width, 9 * scale, BLACK, 0.75);
  [...text].forEach((ch, i) => {
    GLYPHS[ch]?.forEach((row, gy) => {
      [...row].forEach((bit, gx) => {
        if (bit === "1") {
          fillRect(img, left + scale + (i * 6 + gx) * scale, y + scale + gy * scale, scale, scale, color);
        }
      });
    });
  });
}

/** PPM nhị phân (P6) do ffmpeg ghi ra -> bitmap RGB */
function decodePpm(buf: Buffer): Bitmap {
  let pos = 0;
  const token = (): string => {
    while (buf[pos] <= 32) pos++;
    const from = pos;
    while (buf[pos] > 32) pos++;
    return buf.toString("latin1", from, pos);
  };
  if (token() !== "P6") throw new Error("ffmpeg không trả ảnh PPM");
  const width = Number(token());
  const height = Number(token());
  token(); // maxval 255
  return { width, height, data: Buffer.from(buf.subarray(pos + 1, pos + 1 + width * height * 3)) };
}

/** Chạy một filter_complex kết thúc bằng [out] tại một mốc giây, lấy đúng một khung */
async function grabBitmap(src: Source360, atSec: number, filter: string, tmpAbs: string): Promise<Bitmap | null> {
  fs.rmSync(tmpAbs, { force: true });
  const { code } = await execFileCaptureAll(
    "ffmpeg",
    ffmpegSafeArgs([
      "-y", "-v", "error", ...inputArgs(src, atSec),
      "-filter_complex", filter,
      "-map", "[out]", "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "image2", "-c:v", "ppm", tmpAbs,
    ]),
    { timeoutMs: 120_000 },
  );
  // Mốc sát đuôi file: ffmpeg thoát 0 mà không ghi khung nào
  if (code !== 0 || !fs.existsSync(tmpAbs)) return null;
  const img = decodePpm(fs.readFileSync(tmpAbs));
  fs.rmSync(tmpAbs, { force: true });
  return img;
}

/** Ghép các ô cùng cỡ thành một ảnh JPEG */
async function writeSheet(tiles: Bitmap[], columns: number, outAbs: string): Promise<void> {
  const { width: tw, height: th } = tiles[0];
  const gap = 6;
  const cols = Math.min(columns, tiles.length);
  const rows = Math.ceil(tiles.length / cols);
  const width = cols * tw + (cols - 1) * gap;
  const height = rows * th + (rows - 1) * gap;
  const data = Buffer.alloc(width * height * 3);
  tiles.forEach((tile, i) => {
    const ox = (i % cols) * (tw + gap);
    const oy = Math.floor(i / cols) * (th + gap);
    for (let y = 0; y < th; y++) tile.data.copy(data, ((oy + y) * width + ox) * 3, y * tw * 3, (y + 1) * tw * 3);
  });
  const ppm = `${outAbs}.ppm`;
  fs.writeFileSync(ppm, Buffer.concat([Buffer.from(`P6\n${width} ${height}\n255\n`, "latin1"), data]));
  try {
    const { code, stderr } = await execFileCaptureAll(
      "ffmpeg",
      ffmpegSafeArgs(["-y", "-v", "error", "-i", ppm, "-q:v", "3", "-pix_fmt", "yuvj420p", outAbs]),
      { timeoutMs: 60_000 },
    );
    if (code !== 0) throw new Error(`Không ghi được ảnh ${path.basename(outAbs)}: ${stderr.trim().slice(0, 200)}`);
  } finally {
    fs.rmSync(ppm, { force: true });
  }
}

/** Chạy tối đa `limit` việc cùng lúc, giữ thứ tự kết quả */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const GRAB_CONCURRENCY = 3;

export interface Sheet360 {
  abs: string;
  /** Mốc giây của từng ô, trái sang phải rồi trên xuống dưới */
  times: number[];
}

/** Cỡ khung mẫu để đo màu: đủ cho thống kê, nhỏ cho nhanh */
const PROBE_LONG_SIDE = 320;
const PROBE_FRAMES = 10;

/** Đo màu trên chính các góc trong kịch bản rồi chốt bộ số làm đẹp dùng cho cả video */
export async function resolveLook(src: Source360, plan: Plan360, size: Size, tmpDir: string): Promise<Look360> {
  if (plan.look.tone === "off" || src.hdr) return { ...plan.look, tone: "off", fix: null };
  ensureDir(tmpDir);
  const tile = scaledSize(size, PROBE_LONG_SIDE);
  // Chỉ đo khung thường: hành tinh toàn trần/sàn, kéo lệch độ sáng của mặt người
  const flat = plan.shots.filter((s) => s.projection === "flat");
  const shots = flat.length > 0 ? flat : plan.shots;
  const times = thin(
    shots.flatMap((s) => [s.start + (s.end - s.start) * 0.25, s.start + (s.end - s.start) * 0.75]),
    PROBE_FRAMES,
  );
  const frames = await mapLimit(times, GRAB_CONCURRENCY, (t, i) =>
    grabBitmap(src, t, viewFilter(src, plan, size, tile, t, 1440), path.join(tmpDir, `look-tmp-${i}.ppm`)),
  );
  const ok = frames.filter((f): f is Bitmap => f !== null);
  return { ...plan.look, fix: ok.length > 0 ? measureTone(ok.map((f) => f.data)) : null };
}

function scaledSize(size: Size, longSide: number): Size {
  const k = longSide / Math.max(size.width, size.height);
  return { width: Math.round((size.width * k) / 2) * 2, height: Math.round((size.height * k) / 2) * 2 };
}

/** Filter lấy MỘT khung tĩnh của kịch bản tại giây `t`, nhãn ra [out] */
function viewFilter(
  src: Source360,
  plan: Plan360,
  size: Size,
  tile: Size,
  t: number,
  eqWidth: number,
  look?: Look360,
): string {
  const shot = plan.shots.find((s) => t < s.end) ?? plan.shots[plan.shots.length - 1];
  const v = viewAt(shotPath(shot), t, size, shot.projection);
  const view =
    toEquirect(src, { level: plan.level, lensFov: plan.lensFov, width: eqWidth }) +
    `;[eq]v360=e:${outputOf(shot.projection)}:w=${tile.width}:h=${tile.height}:${viewOptions(v)}`;
  if (!look || isPlainLook(look)) return `${view}[out]`;
  return `${view}[view];${lookGraph(look, "view", "out", tile.width / size.width)}`;
}

async function sheetsOf(
  tiles: Array<{ t: number; img: Bitmap | null }>,
  perSheet: number,
  columns: number,
  outOf: (index: number) => string,
): Promise<Sheet360[]> {
  const ok = tiles.filter((x): x is { t: number; img: Bitmap } => x.img !== null);
  if (ok.length === 0) throw new HttpError(500, "VIEW360_NO_FRAME", "ffmpeg không trích được khung hình nào từ video 360");
  const sheets: Sheet360[] = [];
  for (let i = 0; i < ok.length; i += perSheet) {
    const group = ok.slice(i, i + perSheet);
    const abs = outOf(sheets.length + 1);
    await writeSheet(group.map((g) => g.img), columns, abs);
    sheets.push({ abs, times: group.map((g) => g.t) });
  }
  return sheets;
}

const OVERVIEW_WIDTH = 1440;

/** Khung trải phẳng + lưới góc 30° + mốc giây, hai mốc mỗi ảnh */
export async function buildOverviewSheets(input: {
  src: Source360;
  times: number[];
  level: Level360;
  lensFov: number;
  outDir: string;
  prefix: string;
}): Promise<Sheet360[]> {
  ensureDir(input.outDir);
  const filter =
    toEquirect(input.src, { level: input.level, lensFov: input.lensFov, width: OVERVIEW_WIDTH }) + ";[eq]null[out]";
  const tiles = await mapLimit(input.times, GRAB_CONCURRENCY, async (t, i) => {
    const img = await grabBitmap(input.src, t, filter, path.join(input.outDir, `${input.prefix}-tmp-${i}.ppm`));
    if (img) drawAngleGrid(img, t);
    return { t, img };
  });
  return sheetsOf(tiles, 2, 1, (n) => path.join(input.outDir, `${input.prefix}-${String(n).padStart(2, "0")}.jpg`));
}

function drawAngleGrid(img: Bitmap, t: number): void {
  for (let yaw = -180; yaw < 180; yaw += 30) {
    const x = ((yaw + 180) / 360) * img.width;
    fillRect(img, x - 1, 0, yaw === 0 ? 3 : 1, img.height, YELLOW, yaw === 0 ? 0.7 : 0.4);
    drawText(img, String(yaw), x + 3, img.height - 24, 2, YELLOW);
  }
  for (const pitch of [60, 30, 0, -30, -60]) {
    const y = (0.5 - pitch / 180) * img.height;
    fillRect(img, 0, y, img.width, 1, CYAN, 0.4);
    drawText(img, String(pitch), 0, y - 9, 2, CYAN);
  }
  drawText(img, `${t.toFixed(1)}s`, 0, 0, 4, [255, 255, 255]);
}

/** Ảnh đúng khung sẽ render tại từng mốc giây của kịch bản */
export async function buildPreviewSheets(input: {
  src: Source360;
  plan: Plan360;
  size: Size;
  look: Look360;
  times: number[];
  outDir: string;
  prefix: string;
}): Promise<Sheet360[]> {
  ensureDir(input.outDir);
  const portrait = input.size.height > input.size.width;
  const tile = scaledSize(input.size, portrait ? 640 : 480);
  const tiles = await mapLimit(input.times, GRAB_CONCURRENCY, async (t, i) => {
    const img = await grabBitmap(
      input.src,
      t,
      viewFilter(input.src, input.plan, input.size, tile, t, 2880, input.look),
      path.join(input.outDir, `${input.prefix}-tmp-${i}.ppm`),
    );
    if (img) drawText(img, `${t.toFixed(1)}s`, 0, 0, 3, [255, 255, 255]);
    return { t, img };
  });
  const columns = portrait ? 4 : 3;
  return sheetsOf(tiles, columns * (portrait ? 2 : 4), columns, (n) =>
    path.join(input.outDir, `${input.prefix}-${String(n).padStart(2, "0")}.jpg`),
  );
}

/** Mốc xem trước: đầu, giữa, cuối mỗi shot + mọi keyframe - chỗ khung dễ lệch chủ thể nhất */
export function previewTimes(plan: Plan360, max: number): number[] {
  const set = new Set<number>();
  for (const s of plan.shots) {
    const span = s.end - s.start;
    for (const t of [s.start + Math.min(0.1, span / 4), s.start + span / 2, s.end - Math.min(0.2, span / 4)]) {
      set.add(round2(t));
    }
    for (const k of s.keyframes) set.add(round2(Math.min(k.t, s.end - 0.05)));
  }
  // Keyframe thường trùng đầu shot - hai ô cách nhau chưa tới 0,25s là hai ảnh giống hệt
  const times = [...set].sort((a, b) => a - b);
  const starts = new Set(plan.shots.map((s) => round2(s.start + Math.min(0.1, (s.end - s.start) / 4))));
  const kept: number[] = [];
  for (const t of times) {
    const prev = kept[kept.length - 1];
    if (prev === undefined || t - prev >= 0.25) kept.push(t);
    else if (starts.has(t)) kept[kept.length - 1] = t;
  }
  return thin(kept, max);
}

/** Lấy mẫu đều trong [start, end], không quá `max` mốc */
export function sampleTimes(start: number, end: number, everySec: number, max: number): number[] {
  const step = Math.max(everySec, (end - start) / max);
  const out: number[] = [];
  for (let t = start + Math.min(0.2, step / 2); t < end - 0.05 && out.length < max; t += step) out.push(round2(t));
  return out.length > 0 ? out : [round2(start)];
}

function thin(times: number[], max: number): number[] {
  if (times.length <= max) return times;
  return Array.from({ length: max }, (_, i) => times[Math.round((i * (times.length - 1)) / (max - 1))]);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

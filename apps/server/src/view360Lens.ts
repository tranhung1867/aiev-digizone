import fs from "node:fs";
import { ffmpegSafeArgs } from "./ffmpegSafe.js";
import { execFileCaptureAll } from "./util.js";
import type { Source360 } from "./view360.js";

/**
 * Ghép hai mắt cá của file .insv thô.
 *
 * Tâm quang học của từng ống kính lệch vài pixel và ống kính lắp xoay gần một độ so với khung hình.
 * Ghép như thể mọi thứ đều chuẩn thì bàn ghế, trần nhà gãy đôi ở yaw ±90. Máy Insta360 ghi sẵn số
 * cân chỉnh của CHÍNH chiếc máy đó ở cuối file:
 *   2_<r>_<cx>_<cy>_<yaw>_<pitch>_<roll>_<r>_<cx>_<cy>_<yaw>_<pitch>_<roll>_<rộng>_<cao>_<loại>
 * (tọa độ trên khung hai mắt cá cạnh nhau; roll quanh 90 độ vì cảm biến nằm ngang).
 */
export interface LensAlign {
  /** Tâm ống kính lệch khỏi tâm khung, theo tỉ lệ cạnh khung (dương = sang phải / xuống dưới) */
  dx: number;
  dy: number;
  /** Độ, theo chiều `roll` của filter v360 */
  roll: number;
}

/** Theo thứ tự luồng: [0] = nửa sau (yaw 180), [1] = nửa trước (yaw 0) - đúng quy ước dfisheye của v360 */
export type LensPair = [LensAlign, LensAlign];

const PLAIN: LensPair = [
  { dx: 0, dy: 0, roll: 0 },
  { dx: 0, dy: 0, roll: 0 },
];

const TAIL_BYTES = 1024 * 1024;
const NUM = "(-?\\d+(?:\\.\\d+)?)";
const OFFSET_RE = new RegExp(`2_${Array(14).fill(NUM).join("_")}_\\d+`, "g");

/** Số cân chỉnh trong đuôi file, theo thứ tự máy ghi. null = không có hoặc không hợp lý */
export function readLensCalibration(abs: string): LensPair | null {
  const fd = fs.openSync(abs, "r");
  let text: string;
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, TAIL_BYTES));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    text = buf.toString("latin1");
  } finally {
    fs.closeSync(fd);
  }
  for (const m of text.matchAll(OFFSET_RE)) {
    const n = m.slice(1).map(Number);
    const [width, height] = [n[12], n[13]];
    if (width !== height * 2 || height <= 0) continue;
    const lens = (at: number, centerX: number): LensAlign => ({
      dx: (n[at + 1] - centerX) / height,
      dy: (n[at + 2] - height / 2) / height,
      roll: n[at + 5] - 90,
    });
    const pair: LensPair = [lens(0, height / 2), lens(6, height * 1.5)];
    // Chuỗi kiểu khác trùng mẫu thì ra số vô lý - thà không cân còn hơn cân bậy
    if (pair.every((l) => Math.abs(l.dx) < 0.03 && Math.abs(l.dy) < 0.03 && Math.abs(l.roll) < 5)) return pair;
  }
  return null;
}

/** Hai mắt cá thành hai nhãn riêng, mỗi nhãn một khung VUÔNG */
function splitLenses(src: Source360, head: string): string {
  if (src.layout === "dfisheye") {
    return `[0:v:0]${head}split[l0][l1];[l0]crop=iw/2:ih:0:0[a];[l1]crop=iw/2:ih:iw/2:0[b]`;
  }
  const second = src.layout === "dual-stream" ? "[0:v:1]" : "[1:v:0]";
  return `[0:v:0]${head}null[a];${second}${head}null[b]`;
}

/** Một mắt cá -> khung trải phẳng: dời tâm ống kính về giữa khung rồi xoay lại cho thẳng */
function lensToEquirect(l: LensAlign, side: number, yaw: number, lensFov: number, w: number, h: number): string {
  // 4:2:0 chỉ cắt được theo pixel chẵn; sai số tối đa 1px, khoảng 0,1 độ
  const even = (k: number): number => Math.round((k * side) / 2) * 2;
  const pad = Math.ceil((side * 0.03) / 2) * 2 + 2;
  return (
    `pad=iw+${pad * 2}:ih+${pad * 2}:${pad}:${pad},crop=${side}:${side}:${pad + even(l.dx)}:${pad + even(l.dy)},` +
    `v360=fisheye:e:ih_fov=${lensFov}:iv_fov=${lensFov}:w=${w}:h=${h}:yaw=${yaw}:roll=${l.roll.toFixed(3)}`
  );
}

/** Nửa bề rộng dải trộn, độ. Hai ống kính chỉ chồng nhau khoảng 5 độ mỗi bên, trừ phần tâm lệch */
const FEATHER_DEG = 1.5;

/**
 * Hai mắt cá -> khung trải phẳng, nhãn ra `out`. Trộn mềm qua mối ghép thay vì cắt cứng: hai ống kính
 * tự chỉnh sáng riêng nên cắt cứng là thấy vệt dọc kể cả khi hình đã khớp.
 */
export function stitchGraph(
  src: Source360,
  opts: { lensFov: number; w: number; h: number; head: string; out: string },
): string {
  const side = src.height;
  const lenses = src.lenses ?? PLAIN;
  const { w, h } = opts;
  // Góc tính từ mặt phẳng ghép, không phải từ kinh tuyến ±90: gần đỉnh đầu kinh tuyến chụm lại
  const mask =
    `geq=lum='255*clip(0.5+asin(cos((Y/H-0.5)*PI)*cos((X/W-0.5)*2*PI))*180/PI/${FEATHER_DEG * 2},0,1)'`;
  return [
    splitLenses(src, opts.head),
    `[a]${lensToEquirect(lenses[0], side, 180, opts.lensFov, w, h)}[back]`,
    `[b]${lensToEquirect(lenses[1], side, 0, opts.lensFov, w, h)}[front]`,
    `color=black:s=${w}x${h}:r=1,trim=end_frame=1,format=gray,${mask}[mask]`,
    "[front][mask]alphamerge[frontsoft]",
    `[back][frontsoft]overlay=shortest=1:format=yuv420,format=yuv420p[${opts.out}]`,
  ].join(";");
}

// ------------------------------------------------------------------ Chọn bộ số khớp nhất

const CHECK_W = 1440;
const CHECK_AT = [0.15, 0.5, 0.85];

/** Hai ống kính nhìn CÙNG một dải ở yaw ±90: ghép đúng thì hai dải giống nhau. SSIM trung bình */
async function seamMatch(src: Source360, lenses: LensPair, lensFov: number, atSec: number): Promise<number | null> {
  const w = CHECK_W;
  const h = w / 2;
  const strip = Math.round((w * 6) / 360 / 2) * 2;
  const crop = (label: string): string =>
    `[${label}]split[${label}1][${label}2];` +
    `[${label}1]crop=${strip}:${h / 2}:${w / 4 - strip / 2}:${h / 4}[${label}l];` +
    `[${label}2]crop=${strip}:${h / 2}:${(w * 3) / 4 - strip / 2}:${h / 4}[${label}r];` +
    // Bỏ chênh sáng giữa hai ống kính, chỉ so đường nét
    `[${label}l][${label}r]hstack,format=gray,normalize[${label}s]`;
  const filter = [
    splitLenses(src, ""),
    `[a]${lensToEquirect(lenses[0], src.height, 180, lensFov, w, h)}[x]`,
    `[b]${lensToEquirect(lenses[1], src.height, 0, lensFov, w, h)}[y]`,
    crop("x"),
    crop("y"),
    "[xs][ys]ssim[out]",
  ].join(";");
  const seek = ["-ss", atSec.toFixed(3)];
  const { stderr } = await execFileCaptureAll(
    "ffmpeg",
    ffmpegSafeArgs([
      "-hide_banner", ...seek, "-i", src.abs, ...(src.partnerAbs ? [...seek, "-i", src.partnerAbs] : []),
      "-filter_complex", filter, "-map", "[out]", "-frames:v", "1", "-f", "null", "-",
    ]),
    { timeoutMs: 60_000 },
  );
  const m = /SSIM .*All:([\d.]+)/.exec(stderr);
  return m ? Number(m[1]) : null;
}

const alignCache = new Map<string, LensPair | null>();

/**
 * Số cân chỉnh dùng cho file này, null = ghép như ống kính chuẩn. Máy ghi ống nào trước không cố định
 * theo luồng video, nên thử cả hai thứ tự trên hình thật và chỉ dùng khi mối ghép khớp HƠN lúc không cân.
 */
export async function resolveLenses(src: Source360, lensFov: number): Promise<LensPair | null> {
  if (src.layout === "equirect") return null;
  const st = fs.statSync(src.abs);
  const key = `${src.abs}|${st.size}|${st.mtimeMs}|${lensFov}`;
  const known = alignCache.get(key);
  if (known !== undefined) return known;

  const read = readLensCalibration(src.abs);
  let best: LensPair | null = null;
  if (read) {
    const candidates: LensPair[] = [PLAIN, read, [read[1], read[0]]];
    const scores = await Promise.all(
      candidates.map(async (c) => {
        let sum = 0;
        for (const k of CHECK_AT) sum += (await seamMatch(src, c, lensFov, src.durationSec * k)) ?? 0;
        return sum / CHECK_AT.length;
      }),
    );
    const top = scores.indexOf(Math.max(...scores));
    if (top > 0) best = candidates[top];
  }
  alignCache.set(key, best);
  return best;
}

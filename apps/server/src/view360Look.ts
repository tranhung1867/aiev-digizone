import { HttpError } from "./util.js";

/**
 * Làm đẹp hình sau khi cắt góc từ video 360: khử nhiễu, cân trắng, nâng sáng, mịn da, nét.
 *
 * Máy 360 quay ống kính rất rộng ở chế độ tự động nên hình trong nhà thường xám, thiếu
 * sáng và ám màu. Server ĐO trên chính các khung sẽ render rồi tính một bộ số dùng chung
 * cho cả video: chỉnh theo từng khung thì hình nhấp nháy.
 */

export interface LookRequest {
  /** "auto" = đo rồi cân trắng + nâng sáng; "off" = giữ màu gốc (người dùng đã duyệt preset màu) */
  tone: "auto" | "off";
  /** Mịn da 0..1, 0 = tắt */
  smooth: number;
  /** Độ nét 0..1, 0 = tắt */
  sharpen: number;
  /** Khử nhiễu 0..1, 0 = tắt */
  denoise: number;
}

/** Bộ số màu đã đo */
export interface ToneFix {
  gain: [number, number, number];
  black: number;
  white: number;
  gamma: number;
}

export interface Look360 extends LookRequest {
  fix: ToneFix | null;
}

const DEFAULTS: LookRequest = { tone: "auto", smooth: 0.5, sharpen: 0.5, denoise: 0.5 };
const OFF: LookRequest = { tone: "off", smooth: 0, sharpen: 0, denoise: 0 };

export function parseLook(raw: unknown): LookRequest {
  if (raw === undefined || raw === null || raw === "auto") return { ...DEFAULTS };
  if (raw === "off") return { ...OFF };
  const bad = (msg: string): HttpError => new HttpError(400, "INVALID_LOOK", msg);
  if (typeof raw !== "object" || Array.isArray(raw)) throw bad('look phải là "auto", "off" hoặc object');
  const o = raw as Record<string, unknown>;
  const tone = o.tone ?? DEFAULTS.tone;
  if (tone !== "auto" && tone !== "off") throw bad('look.tone phải là "auto" hoặc "off"');
  const level = (key: "smooth" | "sharpen" | "denoise"): number => {
    const v = o[key] ?? DEFAULTS[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) throw bad(`look.${key} phải là số 0..1`);
    return v;
  };
  return { tone, smooth: level("smooth"), sharpen: level("sharpen"), denoise: level("denoise") };
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Vùng xám/trắng phải chiếm ít nhất chừng này thì mới đủ căn cứ cân trắng */
const MIN_NEUTRAL_SHARE = 0.03;
const MAX_GAIN_SHIFT = 0.1;
/**
 * Độ sáng muốn đạt (0..1). Có người thì ngắm theo MẶT: áo trắng, trần nhà làm trung vị cả
 * khung sáng giả trong khi mặt vẫn tối. Mức nâng có trần để cảnh đêm vẫn là đêm và màu da
 * không bị đổi thành người khác.
 */
const TARGET_SKIN = 0.64;
const TARGET_SCENE = 0.5;
const MAX_LIFT = 0.14;
/** Da phải chiếm ít nhất chừng này khung mới tính là có người */
const MIN_SKIN_SHARE = 0.015;

/** Đo trên các khung RGB24 mẫu */
export function measureTone(frames: Buffer[]): ToneFix {
  const sum = [0, 0, 0];
  let neutral = 0;
  let total = 0;
  const hist = new Uint32Array(256);
  const skin = new Uint32Array(256);
  let skinTotal = 0;
  for (const px of frames) {
    for (let i = 0; i + 2 < px.length; i += 3) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      total++;
      const y = (r * 54 + g * 183 + b * 19) >> 8;
      hist[y]++;
      const cb = 128 - 0.1146 * r - 0.3854 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.4542 * g - 0.0458 * b;
      if (y > 45 && cb > 98 && cb < 122 && cr > 137 && cr < 165) {
        skin[y]++;
        skinTotal++;
      }
      // Gần trắng/xám và không cháy: tường, trần, áo trắng
      if (y > 90 && y < 235 && Math.max(r, g, b) - Math.min(r, g, b) < 34) {
        sum[0] += r;
        sum[1] += g;
        sum[2] += b;
        neutral++;
      }
    }
  }
  const gain: ToneFix["gain"] = [1, 1, 1];
  if (total > 0 && neutral / total >= MIN_NEUTRAL_SHARE) {
    const mean = (sum[0] * 0.2126 + sum[1] * 0.7152 + sum[2] * 0.0722) / neutral;
    for (let c = 0; c < 3; c++) {
      gain[c] = clamp(mean / (sum[c] / neutral), 1 - MAX_GAIN_SHIFT, 1 + MAX_GAIN_SHIFT);
    }
  }
  const percentile = (counts: Uint32Array, count: number, p: number): number => {
    let left = count * p;
    for (let v = 0; v < 256; v++) {
      left -= counts[v];
      if (left <= 0) return v / 255;
    }
    return 1;
  };
  // Kẹp chặt hai đầu: cảnh cố ý tối hoặc nhạt không bị kéo căng thành gắt
  const black = clamp(percentile(hist, total, 0.01) * 0.5, 0, 0.03);
  const white = clamp(percentile(hist, total, 0.995), 0.85, 1);
  const hasSkin = skinTotal / Math.max(1, total) >= MIN_SKIN_SHARE;
  const measured = hasSkin ? percentile(skin, skinTotal, 0.5) : percentile(hist, total, 0.5);
  const mid = clamp((measured - black) / (white - black), 0.05, 0.95);
  const lift = clamp((hasSkin ? TARGET_SKIN : TARGET_SCENE) - mid, 0, MAX_LIFT);
  const gamma = clamp(Math.log(mid + lift) / Math.log(mid), 0.62, 1);
  return { gain, black, white, gamma };
}

const n = (v: number): string => v.toFixed(4);

/** Bảng màu một kênh: cân trắng -> kéo đen/trắng -> nâng vùng giữa -> cong nhẹ kiểu chữ S */
function channelExpr(fix: ToneFix, channel: number): string {
  const x = `pow(clip((val/255*${n(fix.gain[channel])}-${n(fix.black)})/${n(fix.white - fix.black)},0,1),${n(fix.gamma)})`;
  return `st(0,${x});255*(ld(0)+0.3*ld(0)*(1-ld(0))*(2*ld(0)-1))`;
}

/**
 * Đoạn filter_complex từ nhãn [from] tới [to]. `scale` = cỡ khung đang xử lý so với bản
 * xuất: ảnh xem trước nhỏ hơn thì bán kính lọc cũng phải nhỏ theo.
 */
export function lookGraph(look: Look360, from: string, to: string, scale = 1): string {
  const parts: string[] = [];
  const chain: string[] = [];
  if (look.denoise > 0) {
    chain.push(`hqdn3d=${n(3 * look.denoise)}:${n(3 * look.denoise)}:${n(8 * look.denoise)}:${n(8 * look.denoise)}`);
  }
  if (look.fix) {
    const [r, g, b] = [0, 1, 2].map((c) => channelExpr(look.fix as ToneFix, c));
    chain.push("scale=in_color_matrix=bt709", "format=gbrp", `lutrgb=r='${r}':g='${g}':b='${b}'`, "vibrance=intensity=0.25");
  }
  chain.push("scale=out_color_matrix=bt709:out_range=tv", "format=yuv444p");
  let label = from;
  if (look.smooth > 0) {
    // Mặt nạ theo MÀU DA (Cb/Cr), làm mềm mép. Chỉ lọc kênh sáng: màu da giữ nguyên
    const ramp = (lo: number, hi: number): string => `lut=y='255*clip(min(val-${lo},${hi}-val)/8,0,1)'`;
    const sigma = Math.max(1, 9 * scale);
    parts.push(
      `[${from}]${chain.join(",")},split=3[lk_base][lk_soft][lk_key]`,
      `[lk_soft]bilateral=sigmaS=${n(sigma)}:sigmaR=0.07:planes=1[lk_smooth]`,
      "[lk_key]extractplanes=u+v[lk_u][lk_v]",
      `[lk_u]${ramp(88, 124)}[lk_mu]`,
      `[lk_v]${ramp(134, 172)}[lk_mv]`,
      `[lk_mu][lk_mv]blend=all_mode=multiply,gblur=sigma=${n(Math.max(1, 6 * scale))},lut=y='val*${n(look.smooth)}',` +
        "split=3[lk_m0][lk_m1][lk_m2]",
      "[lk_m0][lk_m1][lk_m2]mergeplanes=0x001020:yuv444p[lk_mask]",
      "[lk_base][lk_smooth][lk_mask]maskedmerge=planes=1[lk_skin]",
    );
    label = "lk_skin";
    chain.length = 0;
  }
  if (look.sharpen > 0) chain.push(`unsharp=5:5:${n(1.1 * look.sharpen * Math.max(0.5, scale))}:5:5:0`);
  parts.push(`[${label}]${[...chain, "format=yuv420p"].join(",")}[${to}]`);
  return parts.join(";");
}

export const isPlainLook = (l: Look360): boolean =>
  l.fix === null && l.smooth === 0 && l.sharpen === 0 && l.denoise === 0;

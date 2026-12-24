import React, { useId } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import type { TransitionType } from "../manifest";

/**
 * Transition giữa hai scene. Mặc định cắt thẳng (overlap = 0).
 *
 * Scene TRƯỚC khai `transitionOverlap` = N frame (+ `transition.type`, mặc định
 * "fade") → scene SAU bắt đầu sớm N frame (Assemble trừ overlap khi cộng dồn
 * `from`) và nằm ĐÈ LÊN scene trước (Sequence render sau nằm trên).
 *
 * Mỗi scene được bọc một <Transition> biết CẢ HAI phía của nó:
 * - `enter` = chuyển cảnh ĐANG VÀO (lấy từ scene liền trước): chạy ở N frame đầu;
 * - `exit`  = chuyển cảnh ĐANG RA (của chính scene này sang scene kế): chạy ở N
 *   frame cuối. Chỉ các kiểu "đẩy" (slide/zoom/blur) mới đụng scene đang ra;
 *   fade/wipe/none chỉ làm ở scene đang vào (nó phủ lên trên).
 * Kiểu "che" (flash, dip-black, light-leak, cover) thêm một lớp phủ trên scene đang vào - overlayAt().
 *
 * "fade" giữ ĐÚNG đường cong cũ (opacity tuyến tính 0 → 1 ở scene đang vào,
 * scene đang ra đứng yên) - project cũ không khai `transition` ra y hệt trước.
 * Tự viết bằng interpolate, không dùng @remotion/transitions (plan mục 1.1).
 */

export interface TransitionSide {
  type: TransitionType;
  /** Số frame chồng lấn (0 = cắt thẳng, không làm gì) */
  frames: number;
  /** Màu tấm phủ của kiểu "cover" */
  color?: string;
}

const clampOpts = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeInOut = Easing.inOut(Easing.cubic);

type Style = {
  opacity?: number;
  translateX?: number; // % bề rộng
  translateY?: number; // % chiều cao
  scale?: number;
  rotate?: number; // độ
  blur?: number; // px
  /** Nhòe theo MỘT hướng (vệt lia máy), px */
  blurX?: number;
  blurY?: number;
  /** Tách kênh đỏ / xanh theo chiều ngang, px */
  split?: number;
  brightness?: number;
  clipPath?: string;
};

/** Tăng tốc gắt giữa chừng - cú quét máy, xoay, zoom xuyên */
const easeWhip = Easing.inOut(Easing.poly(4));
/** 0 → 1 → 0, đỉnh ở giữa chuyển cảnh */
const bump = (p: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
/** Nở thêm lúc nhòe: mép nhòe trong suốt của hai scene phủ lên nhau, không lộ khe nền */
const whipScale = (p: number): number => 1 + 0.18 * bump(p);
const WHIP_BLUR = 70;
/** Kiểu đổi scene ở đỉnh hiệu ứng thay vì hòa dần */
const swapAt = (p: number, at: number): number => (p < at ? 0 : 1);

/** Kiểu của scene ĐANG VÀO tại tiến độ p (0 = bắt đầu chồng, 1 = xong) */
export function enterStyle(type: TransitionType, p: number): Style {
  const e = easeInOut(p);
  switch (type) {
    case "fade":
      return { opacity: p };
    case "slide-left":
      return { translateX: (1 - e) * 100 };
    case "slide-right":
      return { translateX: -(1 - e) * 100 };
    case "slide-up":
      return { translateY: (1 - e) * 100 };
    case "slide-down":
      return { translateY: -(1 - e) * 100 };
    case "wipe-left":
      // Lộ dần từ mép PHẢI sang trái
      return { clipPath: `inset(0 0 0 ${(1 - e) * 100}%)` };
    case "wipe-right":
      return { clipPath: `inset(0 ${(1 - e) * 100}% 0 0)` };
    case "zoom-in":
      return { opacity: p, scale: 0.85 + 0.15 * e };
    case "zoom-out":
      return { opacity: p, scale: 1.2 - 0.2 * e };
    case "blur":
      return { opacity: p, blur: (1 - e) * 20 };
    case "whip-left":
      return { translateX: (1 - easeWhip(p)) * 100, scale: whipScale(p), blurX: WHIP_BLUR * bump(p) };
    case "whip-right":
      return { translateX: -(1 - easeWhip(p)) * 100, scale: whipScale(p), blurX: WHIP_BLUR * bump(p) };
    case "whip-up":
      return { translateY: (1 - easeWhip(p)) * 100, scale: whipScale(p), blurY: WHIP_BLUR * bump(p) };
    case "whip-down":
      return { translateY: -(1 - easeWhip(p)) * 100, scale: whipScale(p), blurY: WHIP_BLUR * bump(p) };
    case "zoom-through":
      // Lao xuyên qua scene trước (phóng 2.6 lần) rồi scene này từ hơi rộng khựng lại đúng khung
      return { opacity: swapAt(p, 0.5), scale: 1 + 0.6 * (1 - e), blur: 18 * bump(p) };
    case "spin":
      return {
        opacity: swapAt(p, 0.5),
        rotate: (1 - easeWhip(p)) * -120,
        // Xoay thì góc khung thò vào trong - phóng đủ để không lộ nền
        scale: 1 + 1.3 * bump(p),
        blur: 14 * bump(p),
      };
    case "iris":
      return { clipPath: `circle(${e * 75}% at 50% 50%)` };
    case "clock":
      return { clipPath: clockPolygon(e) };
    case "wipe-diagonal": {
      const x = e * 200;
      return { clipPath: `polygon(0% 0%, ${x}% 0%, 0% ${x}%)` };
    }
    case "flash":
      return { opacity: swapAt(p, 0.3), brightness: 1 + 1.2 * (1 - e) };
    case "dip-black":
    case "cover":
      return { opacity: swapAt(p, 0.5) };
    case "light-leak":
      return { opacity: interpolate(p, [0.25, 0.75], [0, 1], clampOpts), brightness: 1 + 0.15 * bump(p) };
    case "glitch":
      // Nhấp nháy hai scene ở quãng giữa, mốc cố định nên render lần nào cũng giống nhau
      return {
        opacity: p < 0.25 ? 0 : p < 0.4 ? 1 : p < 0.55 ? 0 : 1,
        split: 34 * (1 - p),
        translateX: 2.5 * Math.sin(p * 40) * (1 - p),
        // Che hai mép bị kênh màu lệch ra để hở
        scale: 1 + 0.12 * (1 - p),
      };
    case "none":
    default:
      return {};
  }
}

/** Kiểu của scene ĐANG RA tại tiến độ q (0 = bắt đầu chồng, 1 = scene kế phủ xong) */
export function exitStyle(type: TransitionType, q: number): Style {
  const e = easeInOut(q);
  switch (type) {
    case "slide-left":
      return { translateX: -e * 100 };
    case "slide-right":
      return { translateX: e * 100 };
    case "slide-up":
      return { translateY: -e * 100 };
    case "slide-down":
      return { translateY: e * 100 };
    case "zoom-in":
      return { scale: 1 + 0.2 * e };
    case "zoom-out":
      return { scale: 1 - 0.15 * e };
    case "blur":
      return { blur: e * 20 };
    case "whip-left":
      return { translateX: -easeWhip(q) * 100, scale: whipScale(q), blurX: WHIP_BLUR * bump(q) };
    case "whip-right":
      return { translateX: easeWhip(q) * 100, scale: whipScale(q), blurX: WHIP_BLUR * bump(q) };
    case "whip-up":
      return { translateY: -easeWhip(q) * 100, scale: whipScale(q), blurY: WHIP_BLUR * bump(q) };
    case "whip-down":
      return { translateY: easeWhip(q) * 100, scale: whipScale(q), blurY: WHIP_BLUR * bump(q) };
    case "zoom-through":
      return { scale: 1 + 1.6 * Easing.in(Easing.cubic)(Math.min(1, q * 2)), blur: 18 * bump(q) };
    case "spin":
      return { rotate: easeWhip(q) * 120, scale: 1 + 1.3 * bump(q), blur: 14 * bump(q) };
    case "flash":
      return { brightness: 1 + 2 * Math.min(1, q / 0.3) };
    case "glitch":
      return { split: 34 * q, translateX: 2.5 * Math.sin(q * 40) * q, scale: 1 + 0.12 * q };
    default:
      // fade / wipe / none: scene đang vào phủ lên, scene đang ra đứng yên
      return {};
  }
}

/** Kim đồng hồ quét từ 12 giờ, tiến độ 0..1. Bán kính vượt góc khung nên không cần tính cạnh */
function clockPolygon(e: number): string {
  if (e >= 1) return "none";
  const points = ["50% 50%", "50% -100%"];
  const end = e * 360;
  for (let deg = 15; deg < end; deg += 15) points.push(clockPoint(deg));
  points.push(clockPoint(end));
  return `polygon(${points.join(", ")})`;
}

const clockPoint = (deg: number): string => {
  const r = (deg * Math.PI) / 180;
  return `${(50 + 150 * Math.sin(r)).toFixed(2)}% ${(50 - 150 * Math.cos(r)).toFixed(2)}%`;
};

/** Lớp phủ trên cả hai scene tại tiến độ p - null = kiểu này không cần */
export function overlayAt(type: TransitionType, p: number, color?: string): React.CSSProperties | null {
  switch (type) {
    case "flash":
      // Lóe nhanh, tắt chậm: sáng nhất đúng lúc đổi scene
      return { backgroundColor: "#ffffff", opacity: interpolate(p, [0, 0.3, 1], [0, 0.95, 0], clampOpts) };
    case "dip-black":
      return { backgroundColor: "#000000", opacity: bump(p) };
    case "cover":
      // Tấm màu quét từ phải sang trái, phủ kín khung ở giữa chừng
      return {
        backgroundColor: color ?? "#101113",
        transform: `translateX(${interpolate(p, [0, 0.4, 0.6, 1], [100, 0, 0, -100], {
          ...clampOpts,
          easing: Easing.inOut(Easing.quad),
        })}%)`,
      };
    case "light-leak":
      return {
        inset: "-30%",
        width: "160%",
        height: "160%",
        background:
          "radial-gradient(closest-side at 50% 50%, rgba(255,236,190,1), rgba(255,150,60,0.85) 45%, rgba(255,70,40,0) 100%)",
        mixBlendMode: "screen",
        opacity: bump(p),
        transform: `translateX(${interpolate(p, [0, 1], [45, -45])}%)`,
      };
    default:
      return null;
  }
}

function toCss(a: Style, b: Style, filterId: string): React.CSSProperties | undefined {
  const opacity = (a.opacity ?? 1) * (b.opacity ?? 1);
  const tx = (a.translateX ?? 0) + (b.translateX ?? 0);
  const ty = (a.translateY ?? 0) + (b.translateY ?? 0);
  const scale = (a.scale ?? 1) * (b.scale ?? 1);
  const blur = (a.blur ?? 0) + (b.blur ?? 0);
  const clipPath = a.clipPath ?? b.clipPath;
  const css: React.CSSProperties = {};
  if (opacity !== 1) css.opacity = opacity;
  const transforms: string[] = [];
  if (tx !== 0 || ty !== 0) transforms.push(`translate(${tx}%, ${ty}%)`);
  const rotate = (a.rotate ?? 0) + (b.rotate ?? 0);
  if (rotate !== 0) transforms.push(`rotate(${rotate}deg)`);
  if (scale !== 1) transforms.push(`scale(${scale})`);
  if (transforms.length) css.transform = transforms.join(" ");
  const filters: string[] = [];
  if (blur > 0) filters.push(`blur(${blur}px)`);
  const brightness = (a.brightness ?? 1) * (b.brightness ?? 1);
  if (brightness !== 1) filters.push(`brightness(${brightness})`);
  if (needsSvgFilter(a, b)) filters.push(`url(#${filterId})`);
  if (filters.length) css.filter = filters.join(" ");
  if (clipPath) css.clipPath = clipPath;
  return Object.keys(css).length ? css : undefined;
}

const sum = (a: Style, b: Style, k: "blurX" | "blurY" | "split"): number => (a[k] ?? 0) + (b[k] ?? 0);
const needsSvgFilter = (a: Style, b: Style): boolean =>
  sum(a, b, "blurX") > 0.5 || sum(a, b, "blurY") > 0.5 || sum(a, b, "split") > 0.5;

/** CSS blur() chỉ nhòe đều mọi hướng; nhòe một chiều và tách kênh màu phải qua filter SVG */
const SvgFilter: React.FC<{ id: string; a: Style; b: Style }> = ({ id, a, b }) => {
  const split = sum(a, b, "split");
  const only = (r: number, g: number, bl: number): string =>
    `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${bl} 0 0  0 0 0 1 0`;
  return (
    <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
      <filter id={id} x="-15%" y="-15%" width="130%" height="130%" colorInterpolationFilters="sRGB">
        {split > 0.5 ? (
          <>
            <feColorMatrix in="SourceGraphic" type="matrix" values={only(1, 0, 0)} result="r" />
            <feOffset in="r" dx={split} result="r2" />
            <feColorMatrix in="SourceGraphic" type="matrix" values={only(0, 1, 1)} result="gb" />
            <feOffset in="gb" dx={-split} result="gb2" />
            <feBlend in="r2" in2="gb2" mode="screen" />
          </>
        ) : (
          <feGaussianBlur stdDeviation={`${sum(a, b, "blurX")} ${sum(a, b, "blurY")}`} />
        )}
      </filter>
    </svg>
  );
};

export const Transition: React.FC<{
  /** Chuyển cảnh đang vào (từ scene liền trước) - null/0 frame = cắt thẳng */
  enter?: TransitionSide | null;
  /** Chuyển cảnh đang ra (sang scene kế) - null/0 frame = không làm gì */
  exit?: TransitionSide | null;
  /** Độ dài scene (frame) - để biết N frame cuối bắt đầu ở đâu */
  durationInFrames: number;
  children: React.ReactNode;
}> = ({ enter, exit, durationInFrames, children }) => {
  const frame = useCurrentFrame();
  // useId sinh ký tự không hợp lệ trong url(#...)
  const filterId = `tr-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  let a: Style = {};
  let overlay: React.CSSProperties | null = null;
  if (enter && enter.frames > 0 && frame < enter.frames) {
    const p = interpolate(frame, [0, enter.frames], [0, 1], clampOpts);
    a = enterStyle(enter.type, p);
    overlay = overlayAt(enter.type, p, enter.color);
  }
  let b: Style = {};
  if (exit && exit.frames > 0) {
    const start = durationInFrames - exit.frames;
    if (frame >= start) {
      const q = interpolate(frame, [start, durationInFrames], [0, 1], clampOpts);
      b = exitStyle(exit.type, q);
    }
  }

  const style = toCss(a, b, filterId);
  const svg = needsSvgFilter(a, b);
  // Con của scene luôn ở CÙNG vị trí trong cây: thêm/bớt lớp quanh nó giữa chừng là React gắn lại
  // thẻ video, trình phát xem trước nháy đen
  return (
    <>
      <AbsoluteFill style={style}>{children}</AbsoluteFill>
      {svg ? <SvgFilter id={filterId} a={a} b={b} /> : null}
      {overlay ? (
        <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
          <AbsoluteFill style={overlay} />
        </AbsoluteFill>
      ) : null}
    </>
  );
};

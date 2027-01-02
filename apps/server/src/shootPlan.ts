import { urlsIn } from "./aiText.js";

/**
 * KỊCH BẢN QUAY DỰNG - bảng cảnh (giây, hình, lời, chữ trên màn hình, âm thanh) kèm
 * các câu mở đầu, lời kêu gọi, bài đăng và phần tra cứu.
 *
 * File này chỉ có kiểu dữ liệu và hàm thuần. Lưu ở ideas.ts, gọi AI ở planJob.ts.
 */

export interface Shot {
  /** Tên đoạn: "Mở đầu", "Đường vào"... */
  label: string;
  seconds: number;
  /** Cảnh quay: góc máy, chuyển động */
  visual: string;
  /** Lời nói - rỗng = cảnh không lời */
  voice: string;
  /** Chữ trên màn hình */
  text: string;
  sound: string;
}

/** Một phương án kèm lúc nào nên dùng */
export interface PlanOption {
  text: string;
  note: string;
}

export interface ShootPlan {
  templateName: string;
  shots: Shot[];
  hooks: PlanOption[];
  ctas: PlanOption[];
  captions: { platform: string; text: string }[];
  /** Phần còn lại mà mẫu yêu cầu: tra cứu, so sánh giá, góc bán, phản biện... */
  sections: { title: string; body: string }[];
  /** Điều phải kiểm chứng hoặc bổ sung trước khi đăng */
  checks: string[];
  /** Số lượt đã tra web */
  searches: number;
  createdAt: string;
  updatedAt: string;
}

const SHOTS_MAX = 40;
const FAKE_LINK = "[link không có trong kết quả tra web]";

const str = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

const objects = (v: unknown, max: number): Record<string, unknown>[] =>
  Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, max)
    : [];

export function normShots(raw: unknown): Shot[] {
  return objects(raw, SHOTS_MAX)
    .map((o) => {
      const seconds = Math.round(Number(o.seconds) * 2) / 2;
      return {
        label: str(o.label, 120),
        seconds: Number.isFinite(seconds) ? Math.min(120, Math.max(0.5, seconds)) : 3,
        visual: str(o.visual, 1000),
        voice: str(o.voice, 800),
        text: str(o.text, 300),
        sound: str(o.sound, 300),
      };
    })
    .filter((s) => s.visual || s.voice || s.text);
}

const options = (raw: unknown): PlanOption[] =>
  objects(raw, 10)
    .map((o) => ({ text: str(o.text, 400), note: str(o.note, 400) }))
    .filter((o) => o.text);

/**
 * JSON của AI → kế hoạch. null = không có cảnh nào dùng được.
 * `known` = các địa chỉ có thật; link nào không nằm trong đó thì bị thay, kẻo người
 * dùng tin vào một nguồn không tồn tại.
 */
export function planFromAi(
  raw: unknown,
  meta: { templateName: string; searches: number; known: ReadonlySet<string>; now: string },
): ShootPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const shots = normShots(o.shots);
  if (shots.length === 0) return null;
  const checked = (text: string): string =>
    urlsIn(text)
      .filter((u) => !meta.known.has(u))
      // Dài trước: link ngắn có thể là phần đầu của link dài
      .sort((a, b) => b.length - a.length)
      .reduce((out, u) => out.replaceAll(u, FAKE_LINK), text);
  return {
    templateName: meta.templateName,
    shots,
    hooks: options(o.hooks),
    ctas: options(o.ctas),
    captions: objects(o.captions, 8)
      .map((c) => ({ platform: str(c.platform, 60), text: checked(str(c.text, 5000)) }))
      .filter((c) => c.text),
    sections: objects(o.sections, 15)
      .map((s) => ({ title: str(s.title, 160), body: checked(str(s.body, 10_000)) }))
      .filter((s) => s.body),
    checks: (Array.isArray(o.checks) ? o.checks : [])
      .map((c) => checked(str(c, 600)))
      .filter(Boolean)
      .slice(0, 30),
    searches: meta.searches,
    createdAt: meta.now,
    updatedAt: meta.now,
  };
}

/** Lời trong bảng cảnh → kịch bản mở / thân / kết cho màn nhắc chữ. null = không có lời nào */
export function scriptOfShots(shots: Shot[]): { opening: string; body: string; ending: string } | null {
  const lines = shots.map((s) => s.voice).filter(Boolean);
  if (lines.length === 0) return null;
  return {
    opening: lines[0],
    body: lines.slice(1, -1).join("\n"),
    ending: lines.length > 1 ? lines[lines.length - 1] : "",
  };
}

/** File bảng cảnh nằm trong thư mục project, cho phiên AI dựng đọc */
export const PLAN_FILE = "kich-ban-quay-dung.md";

export const PLAN_NOTE = [
  `BẢNG CẢNH: đọc file ${PLAN_FILE} trong thư mục project trước khi dựng, dựng theo đúng thứ tự và thời lượng ở đó.`,
  'Mục "Hình" là chỉ dẫn quay, không phải chữ để hiện lên. Clip thật khác bảng thì theo clip. Các công tắc trong cấu hình project thắng bảng cảnh.',
].join("\n");

const clock = (s: number): string =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function planMarkdown(title: string, plan: ShootPlan): string {
  let at = 0;
  const blocks = plan.shots.map((s, i) => {
    const from = at;
    at += s.seconds;
    return [
      `## ${i + 1}. ${s.label || "Cảnh"} (${clock(from)} - ${clock(at)})`,
      `- Hình: ${s.visual || "tự chọn"}`,
      `- Lời: ${s.voice || "không lời"}`,
      `- Chữ trên màn hình: ${s.text || "không có"}`,
      `- Âm thanh: ${s.sound || "tự chọn"}`,
    ].join("\n");
  });
  const checks = plan.checks.length
    ? ["# Chưa kiểm chứng, KHÔNG đưa lên hình như sự thật", ...plan.checks.map((c) => `- ${c}`)]
    : [];
  return [`# Bảng cảnh: ${title}`, ...blocks, ...checks].join("\n\n") + "\n";
}

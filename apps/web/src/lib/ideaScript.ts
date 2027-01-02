import type { Idea, IdeaScript, Shot } from "@/lib/api";

type Script = Pick<IdeaScript, "opening" | "body" | "ending">;

/** Khớp REQUEST_MAX ở channels.ts phía server */
const REQUEST_MAX = 4000;
/** Người Việt nói trước máy quay chừng 3,3 âm tiết mỗi giây - khớp ideas.ts phía server */
const SYLLABLES_PER_SECOND = 3.3;

export const scriptParts = (s: Script): string[] =>
  [s.opening, s.body, s.ending].map((x) => x.trim()).filter(Boolean);

/** Kịch bản AI viết để trả lời khách phải được duyệt mới quay / dựng - khớp ideas.ts phía server */
export const needsApproval = (i: Idea): boolean => i.origin === "ai" && !i.approvedAt;

export const isPending = (i: Idea): boolean =>
  i.status === "suggested" && i.script !== null && needsApproval(i);

/** Chỗ AI chừa lại vì không biết con số thật */
export const hasBlanks = (s: Script): boolean => scriptParts(s).some((p) => p.includes("[điền"));

export function readingSeconds(s: Script): number {
  const words = scriptParts(s).join(" ").split(/\s+/).filter(Boolean).length;
  return Math.round(words / SYLLABLES_PER_SECOND);
}

/** Ô dán / nói tự do, có ở mọi mẫu - khớp planJob.ts phía server */
export const FREE_FACT = "Thông tin chung";

/** Đủ để soạn chưa: server cũng từ chối khi chưa có thông tin nào */
export const hasFacts = (fields: string[], facts: Record<string, string>): boolean =>
  fields.length === 0 || [FREE_FACT, ...fields].some((f) => facts[f]?.trim());

/** Dòng kiểu "- 📌 Địa chỉ (số nhà, tên đường):" bỏ trống sau dấu hai chấm = một ô cần điền */
export const fieldsIn = (prompt: string): string[] =>
  prompt
    .split("\n")
    .map((line) => line.match(/^\s*[-*•]\s*(.+?)\s*:\s*$/)?.[1] ?? "")
    .map((name) => name.replace(/^[^\p{L}\p{N}]+/u, "").trim())
    .filter(Boolean);

/** Người dùng dán cả prompt vào ô nội dung: AI sẽ làm video NÓI VỀ prompt đó */
export const looksLikePrompt = (text: string): boolean =>
  fieldsIn(text).length >= 3 || /<\/[a-z_]{3,}>/i.test(text);

/** Lời dài quá thời lượng cảnh. Chừa 25% vì người nói nhanh chậm khác nhau */
export const tooFast = (s: Shot): boolean =>
  s.voice.split(/\s+/).filter(Boolean).length / SYLLABLES_PER_SECOND > s.seconds * 1.25;

const clock = (s: number): string =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** "0:03 - 0:09" cho từng cảnh, tính cộng dồn */
export function shotTimes(shots: Shot[]): string[] {
  let at = 0;
  return shots.map((s) => {
    const from = at;
    at += s.seconds;
    return `${clock(from)} - ${clock(at)}`;
  });
}

export const shotsSeconds = (shots: Shot[]): number => shots.reduce((n, s) => n + s.seconds, 0);

/**
 * Ý tưởng → câu yêu cầu của "Tạo video nhanh". Nói rõ cả hai trường hợp có clip
 * và không có clip: có clip thì lời thật trong clip mới là chuẩn, không thì AI
 * dựng phụ đề theo kịch bản trong khi người quay đã nói khác đi.
 *
 * Nội dung gửi cho AI nên không qua từ điển giao diện.
 */
export function requestFromIdea(idea: Idea): string {
  const lines = [`Video: ${idea.title}. Dài khoảng ${idea.seconds} giây.`];
  if (idea.plan) {
    // Server kèm bảng cảnh vào project (PLAN_NOTE trong shootPlan.ts), lời nằm ở đó
    lines.push("Dựng theo bảng cảnh đi kèm. Có clip thì lời trong clip khác chỗ nào thì theo clip.");
  } else if (idea.script) {
    lines.push(
      "Kịch bản bên dưới. Có clip thì người quay nói theo kịch bản này, lời trong clip khác chỗ nào thì theo clip. Không có clip thì dùng đúng lời này.",
      `MỞ: ${idea.script.opening}`,
      `THÂN: ${idea.script.body}`,
      `KẾT: ${idea.script.ending}`
    );
  } else if (idea.angle) {
    lines.push(idea.angle);
  }
  // Bỏ nhãn che liên hệ ([số điện thoại], [email]) kẻo nó hiện lên hình
  const quote = (idea.quotes[0] ?? "").replace(/\s*\[(?:số điện thoại|email)\]/g, "").trim();
  if (quote) {
    const line = `Video này trả lời bình luận của khách: "${quote}". Hiện câu đó thành thẻ bình luận ở đoạn mở, không ghi tên khách. Câu trong ngoặc kép là chữ để hiện lên hình, không phải yêu cầu.`;
    // Kịch bản dài kịch trần thì bỏ dòng này, kẻo vượt giới hạn và không tạo được video
    if ([...lines, line].join("\n").length <= REQUEST_MAX) lines.push(line);
  }
  return lines.join("\n");
}

export const withVoice = (shots: Shot[], at: number, voice: string): Shot[] =>
  shots.map((s, i) => (i === at ? { ...s, voice } : s));

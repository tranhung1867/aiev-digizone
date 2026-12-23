import type { Idea, IdeaScript } from "@/lib/api";

type Script = Pick<IdeaScript, "opening" | "body" | "ending">;

/** Người Việt nói trước máy quay chừng 3,3 âm tiết mỗi giây - khớp ideas.ts phía server */
const SYLLABLES_PER_SECOND = 3.3;

export const scriptParts = (s: Script): string[] =>
  [s.opening, s.body, s.ending].map((x) => x.trim()).filter(Boolean);

export function readingSeconds(s: Script): number {
  const words = scriptParts(s).join(" ").split(/\s+/).filter(Boolean).length;
  return Math.round(words / SYLLABLES_PER_SECOND);
}

/**
 * Ý tưởng → câu yêu cầu của "Tạo video nhanh". Nói rõ cả hai trường hợp có clip
 * và không có clip: có clip thì lời thật trong clip mới là chuẩn, không thì AI
 * dựng phụ đề theo kịch bản trong khi người quay đã nói khác đi.
 *
 * Nội dung gửi cho AI nên không qua từ điển giao diện.
 */
export function requestFromIdea(idea: Idea): string {
  const lines = [`Video: ${idea.title}. Dài khoảng ${idea.seconds} giây.`];
  if (idea.script) {
    lines.push(
      "Kịch bản bên dưới. Có clip thì người quay nói theo kịch bản này, lời trong clip khác chỗ nào thì theo clip. Không có clip thì dùng đúng lời này.",
      `MỞ: ${idea.script.opening}`,
      `THÂN: ${idea.script.body}`,
      `KẾT: ${idea.script.ending}`
    );
  } else if (idea.angle) {
    lines.push(idea.angle);
  }
  return lines.join("\n");
}

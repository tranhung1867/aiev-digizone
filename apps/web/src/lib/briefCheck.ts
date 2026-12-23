import type { Brief } from "@/lib/api";

/**
 * Soát ghi chú viết tay với các công tắc của Brief.
 *
 * Vì sao có: công tắc là công tắc THẬT (CLAUDE.md mục 5.7) nên AI làm theo công
 * tắc, còn ghi chú nói ngược lại thì bị bỏ qua. Người dùng dán một prompt mẫu cũ
 * ("không cần chạy sub, giữ nguyên thời lượng") mà quên chỉnh công tắc là nhận
 * về video trái ý, không hiểu vì sao. Chỉ CẢNH BÁO, không tự sửa: hai bên trái
 * nhau thì chỉ người dùng biết bên nào đúng.
 *
 * Trả về các key dictionary của câu cảnh báo. Dò theo mẫu câu nên bắt được cách
 * nói hay gặp, không bắt hết - thà sót còn hơn cảnh báo oan.
 */
export function briefWarnings(
  brief: Pick<Brief, "notes" | "subtitles" | "autoCut" | "autoIllustrations" | "musicMode">,
  extraText = ""
): string[] {
  const text = `${brief.notes}\n${extraText}`.normalize("NFC").toLowerCase();
  if (!text.trim()) return [];
  const out: string[] = [];
  const NO = "(?:không|đừng|khỏi|bỏ|tắt)";

  if (/\{[^{}\n]{2,160}\}|\[điền [^\]\n]{1,80}\]/.test(text)) out.push("briefcheck.placeholder");
  if (
    brief.subtitles &&
    new RegExp(`${NO}[^.,;\\n]{0,20}(?:phụ đề|caption|sub(?![a-z]))`).test(text)
  ) {
    out.push("briefcheck.subtitles");
  }
  if (
    brief.autoCut &&
    /giữ nguyên (?:thời lượng|độ dài|nhịp)|(?:không|đừng)(?: cần| được)? cắt (?:video|clip|bớt|ngắn)/.test(text)
  ) {
    out.push("briefcheck.autocut");
  }
  const mentionsAiImage = /gemini|(?:ảnh|hình)[^.,;\n]{0,20} ai(?![a-zà-ỹ])/;
  const refusesAiImage = new RegExp(`${NO}[^.,;\\n]{0,25}(?:gemini|(?:ảnh|hình)[^.,;\\n]{0,20} ai(?![a-zà-ỹ]))`);
  if (!brief.autoIllustrations && mentionsAiImage.test(text) && !refusesAiImage.test(text)) {
    out.push("briefcheck.illustrations");
  }
  if (brief.musicMode === "auto" && /(?:không|đừng)(?: cần| dùng| chèn| có)* nhạc/.test(text)) {
    out.push("briefcheck.music");
  }
  return out;
}

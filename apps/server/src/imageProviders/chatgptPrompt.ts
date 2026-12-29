/**
 * Chuyển prompt ảnh (dựng cho model vẽ ảnh gọi thẳng, như Gemini API) sang dạng
 * gửi qua ChatGPT web.
 *
 * VÌ SAO CẦN: ChatGPT có một lớp chat đọc prompt TRƯỚC khi gọi công cụ vẽ ảnh.
 * Các câu kiểu "logo thật được ghép sau từ file", "chữ sẽ thêm sau bằng công cụ
 * thiết kế", "để trống các bề mặt đó", "dải trên/dưới sẽ bị thẻ che" khiến nó
 * hiểu là lệnh SỬA một ảnh có sẵn: nó gọi image_gen với prompt null, công cụ
 * trả "không có ảnh để sửa", và ChatGPT trả chữ đòi người dùng tải ảnh lên
 * (gateway báo upstream_text_reply). Đã gặp thật 29/12/2026: 7/7 lần hỏng.
 *
 * Cách sửa: mở đầu bằng câu nói rõ đây là ảnh MỚI vẽ từ đầu, không có ảnh đầu
 * vào, và viết lại các câu nghe như hậu kỳ thành mô tả trạng thái của ảnh. Ý
 * nghĩa ràng buộc (không chữ, không logo, chừa vùng thoáng) giữ nguyên.
 */

const NEW_IMAGE_PREFIX =
  "Generate a brand-new, original image from scratch using the image generation tool, based only on the description below. There is NO input, uploaded or reference image - this is NOT an edit or restore request, so do not ask for one; just create the image.";

/** [mẫu, thay bằng] - mẫu khớp các câu "hậu kỳ" do buildImagePrompt sinh ra */
const REWRITES: Array<[RegExp, string]> = [
  [/\s*The headline will be added later by a design tool\./g, ""],
  [/\s*The real logo is composited afterwards from an actual file by the design tool\./g, ""],
  [
    /Where a logo would naturally appear, render that surface as CLEAN AND COMPLETELY EMPTY \(a blank wall, a blank plaque, a blank screen\)\./g,
    "Walls, signs, plaques and screens in the scene are plain and unmarked.",
  ],
  [/ - leave those surfaces blank\./g, "."],
  [/will be covered by overlay cards and captions, so keep/g, "should stay calm, so keep"],
  [/for overlay text/g, "as calm breathing room"],
  [/ - captions will overlay there\./g, "."],
  [/ - overlay cards may sit there\./g, "."],
];

export function toChatgptPrompt(prompt: string): string {
  let out = prompt;
  for (const [pattern, replacement] of REWRITES) out = out.replace(pattern, replacement);
  return `${NEW_IMAGE_PREFIX}\n\n${out.trim()}`;
}

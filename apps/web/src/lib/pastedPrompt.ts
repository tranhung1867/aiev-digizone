/** Prompt dán nhầm vào ô ý tưởng, chờ trang "Viết kịch bản quay dựng" lưu thành mẫu. */
let pasted: string | null = null;

export const keepPrompt = (text: string) => {
  pasted = text;
};

/** Lấy ra rồi bỏ: mở lại trang không bật hộp thoại lần nữa */
export const takePrompt = (): string | null => {
  const text = pasted;
  pasted = null;
  return text;
};

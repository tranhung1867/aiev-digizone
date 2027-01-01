/**
 * Clip vừa quay trong màn chữ nhắc, chờ màn "Video mới" của đúng ý tưởng đó nhận.
 * Nằm trong bộ nhớ trang: chuyển màn thì còn, tải lại trang là mất (clip chưa ở
 * thư viện ảnh), nên giữ tới khi đã lên máy tính hoặc người dùng tự bỏ.
 */
let filmed: { ideaId: string; file: File } | null = null;

export const keepFilmedClip = (ideaId: string, file: File) => {
  filmed = { ideaId, file };
};

export const filmedClipOf = (ideaId: string | null): File | null =>
  filmed && filmed.ideaId === ideaId ? filmed.file : null;

export const dropFilmedClip = () => {
  filmed = null;
};

/**
 * Quay video bằng trình duyệt điện thoại: mở camera, chọn định dạng, ghi MP4.
 *
 * Trình duyệt chỉ GHI lại hình camera; cắt dựng vẫn ở máy tính.
 */

/** 8 Mbps ~ 60 MB mỗi phút: đủ nét cho 1080p, vẫn gửi được qua 4G */
const VIDEO_BPS = 8_000_000;
const AUDIO_BPS = 192_000;
/** Clip nằm trong bộ nhớ điện thoại tới khi gửi đi - quay dài quá thì trang bị đóng */
export const MAX_TAKE_SECONDS = 300;

const PROBE_MS = 600;
const PROBE_WAIT_MS = 4000;

/** Chỉ MP4: WebM của trình duyệt không ghi thời lượng. High đứng trước Baseline vì nét hơn. */
const FORMATS = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.42E028,mp4a.40.2",
  "video/mp4;codecs=avc1.640028,opus",
  "video/mp4",
];

export type Facing = "user" | "environment";

export class FilmError extends Error {
  constructor(readonly kind: "denied" | "insecure" | "unsupported" | "other", detail = "") {
    super(detail);
  }
}

export const stopStream = (s: MediaStream | null | undefined) =>
  s?.getTracks().forEach((track) => track.stop());

export async function openCamera(facing: Facing): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices) throw new FilmError("insecure");
  if (typeof MediaRecorder === "undefined") throw new FilmError("unsupported");
  try {
    return await navigator.mediaDevices.getUserMedia({
      // LUÔN xin khổ NGANG: máy tự xoay thành dọc theo tay cầm. Xin khổ dọc thì
      // iPhone ghi ra file nằm ngang (WebKit bug 323550)
      video: {
        facingMode: facing,
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 },
        // Chrome mặc định CẮT hình cho vừa khổ xin; camera vốn dọc sẽ còn 1080x1080.
        // Trình duyệt không có mục này thì bỏ qua (TypeScript chưa khai báo)
        ...{ resizeMode: { ideal: "none" } },
      },
      // Khử vọng bật lên là iPhone chuyển sang chế độ gọi điện, tiếng mỏng đi
      audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    throw new FilmError(
      name === "NotAllowedError" || name === "SecurityError" ? "denied" : "other",
      e instanceof Error ? e.message : String(e)
    );
  }
}

export interface Recording {
  /** Dừng và trả file; gọi nhiều lần vẫn ra cùng một kết quả */
  stop: () => Promise<Blob>;
}

/** onLost: máy tự ngừng ghi (camera bị ngắt, bộ mã hóa lỗi) */
export function record(stream: MediaStream, mimeType: string, onLost?: () => void): Recording {
  const rec = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: VIDEO_BPS,
    audioBitsPerSecond: AUDIO_BPS,
  });
  const chunks: Blob[] = [];
  let asked = false;
  const done = new Promise<Blob>((resolve) => {
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      resolve(new Blob(chunks, { type: "video/mp4" }));
      if (!asked) onLost?.();
    };
  });
  rec.start(1000);
  return {
    stop: () => {
      asked = true;
      if (rec.state !== "inactive") rec.stop();
      return done;
    },
  };
}

/** Kích thước lúc PHÁT của file vừa ghi. null = file hỏng, "unknown" = máy không chịu đọc thử */
function playedSize(blob: Blob): Promise<{ w: number; h: number } | null | "unknown"> {
  if (blob.size === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    const finish = (r: { w: number; h: number } | null | "unknown") => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => finish("unknown"), PROBE_WAIT_MS);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onloadeddata = () => finish({ w: video.videoWidth, h: video.videoHeight });
    video.onerror = () => finish(null);
    video.src = url;
    video.load();
  });
}

export interface Source {
  stream: MediaStream;
  mimeType: string;
  /** Nhả phần vẽ lại; KHÔNG tắt camera */
  release: () => void;
}

/**
 * Ghi thử hơn nửa giây rồi đọc lại. Mỗi đời iPhone/Android xử lý chiều xoay một
 * kiểu và khai sai kích thước, nên chỉ tin file ghi ra: lệch chiều so với hình
 * đang xem thì ghi qua canvas, nơi hình chắc chắn đã đứng thẳng.
 */
export async function prepareSource(
  camera: MediaStream,
  preview: HTMLVideoElement
): Promise<Source> {
  const portrait = preview.videoHeight > preview.videoWidth;
  for (const mimeType of FORMATS) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue;
    let size: Awaited<ReturnType<typeof playedSize>>;
    try {
      const test = record(camera, mimeType);
      await new Promise((resolve) => setTimeout(resolve, PROBE_MS));
      size = await playedSize(await test.stop());
    } catch {
      continue;
    }
    if (size === null) continue;
    if (size === "unknown" || size.h > size.w === portrait) {
      return { stream: camera, mimeType, release: () => {} };
    }
    return { ...redraw(camera, preview), mimeType };
  }
  throw new FilmError("unsupported");
}

function redraw(camera: MediaStream, preview: HTMLVideoElement): Omit<Source, "mimeType"> {
  const canvas = document.createElement("canvas");
  canvas.width = preview.videoWidth;
  canvas.height = preview.videoHeight;
  const ctx = canvas.getContext("2d");
  let raf = 0;
  const draw = () => {
    ctx?.drawImage(preview, 0, 0, canvas.width, canvas.height);
    raf = requestAnimationFrame(draw);
  };
  draw();
  const drawn = canvas.captureStream(30);
  return {
    stream: new MediaStream([...drawn.getVideoTracks(), ...camera.getAudioTracks()]),
    release: () => {
      cancelAnimationFrame(raf);
      stopStream(drawn);
    },
  };
}

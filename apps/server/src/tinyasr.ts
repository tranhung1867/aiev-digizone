import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { gunzipSync } from "node:zlib";
import { paths } from "./config.js";
import { extractAudioWav } from "./transcribe.js";
import { HttpError, ensureDir } from "./util.js";

/**
 * tinyasr (github.com/dkaraush/tinyasr, Apache 2.0) - chép lời nhẹ cho nút Nói.
 *
 * CHỈ dành cho nói thay gõ, CỐ Ý không nằm trong `SttProvider` của stt.ts: phụ đề,
 * tự cắt và dịch video vẫn dùng whisper.
 *
 * Model (~37 MB) tải một lần ở lượt dùng đầu tiên, sau đó chạy không cần mạng.
 * Ghim commit + sha256: file wasm là mã chạy trên máy người dùng, không được để
 * nội dung đổi sau lưng. Nâng bản mới = đổi COMMIT và cả ba mã sha256.
 */
const COMMIT = "82df8aaa266baacd80f54f80459028dd24e55b31";
const BASE_URL = `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}`;
/** Theo commit để nâng bản là tải mới, không lẫn file cũ */
const dir = path.join(paths.runtime.models, "tinyasr", COMMIT.slice(0, 12));

const FILES = {
  wasm: {
    url: "web/tinyasr.wasm",
    sha256: "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7",
  },
  model: {
    url: "models/vi.tzf.gz",
    sha256: "3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb",
  },
  vad: {
    url: "models/silero_vad.onnx.gz",
    sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  },
};

const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const RUN_TIMEOUT_MS = 10 * 60_000;

/** Đường dẫn file đã giải nén; chưa có thì tải về */
async function ensureFile({ url, sha256 }: { url: string; sha256: string }): Promise<string> {
  const abs = path.join(dir, path.basename(url, ".gz"));
  if (fs.existsSync(abs)) return abs;
  let bytes: Buffer;
  try {
    const res = await fetch(`${BASE_URL}/${url}`, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new HttpError(
      503,
      "TINYASR_DOWNLOAD",
      `Không tải được model tinyasr từ GitHub (${why}). Kiểm tra mạng (đang bật VPN thì thử tắt) rồi nói lại, hoặc chọn Whisper ở trang Cấu hình.`,
    );
  }
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
    throw new HttpError(
      503,
      "TINYASR_CHECKSUM",
      `File tinyasr tải về không đúng bản gốc (${url}). Thử lại, hoặc chọn Whisper ở trang Cấu hình.`,
    );
  }
  ensureDir(dir);
  // Ghi tạm rồi đổi tên: tắt máy giữa chừng không để lại model cụt
  const tmp = `${abs}.tmp`;
  fs.writeFileSync(tmp, url.endsWith(".gz") ? gunzipSync(bytes) : bytes);
  fs.renameSync(tmp, abs);
  return abs;
}

function runWorker(data: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(paths.serverDir, "workers", "tinyasr.mjs"), {
      workerData: data,
      execArgv: [], // không kéo loader của tsx (npm run dev) vào worker
    });
    const timer = setTimeout(() => {
      reject(new Error("tinyasr chạy quá 10 phút chưa xong - đã hủy"));
      void worker.terminate();
    }, RUN_TIMEOUT_MS);
    worker.once("message", (m: { text?: string; error?: string }) => {
      if (m.error) reject(new Error(`tinyasr không chép được: ${m.error}`));
      else resolve(m.text ?? "");
    });
    worker.once("error", reject);
    worker.once("exit", (code) => {
      clearTimeout(timer);
      // Đã có message thì lời gọi này không còn tác dụng
      reject(new Error(`tinyasr dừng giữa chừng (mã ${code})`));
    });
  });
}

/** Chép lời tiếng Việt của một đoạn ghi âm; "" khi không nghe thấy lời nào */
export async function transcribeTinyasr(audioAbs: string): Promise<string> {
  const wav = `${audioAbs}.wav`;
  try {
    const [wasm, model, vad] = await Promise.all([
      ensureFile(FILES.wasm),
      ensureFile(FILES.model),
      ensureFile(FILES.vad),
    ]);
    await extractAudioWav({ videoAbs: audioAbs, outWavAbs: wav });
    return await runWorker({ wasm, model, vad, wav, lang: "vi" });
  } finally {
    fs.rmSync(wav, { force: true });
  }
}

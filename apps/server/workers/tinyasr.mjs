/**
 * Worker chép lời bằng tinyasr (WebAssembly). Lời gọi wasm CHẶN luồng vài giây tới
 * vài chục giây nên phải nằm ngoài luồng chính, nếu không cả server đứng theo.
 *
 * Để .mjs thuần, nằm ngoài src/: worker_threads nạp thẳng file, không qua tsx, nên
 * `npm run dev` và `npm start` dùng chung một file.
 *
 * workerData: { wasm, model, vad, wav, lang } (đường dẫn, WAV 16kHz mono s16le)
 * Trả về đúng một message: { text } hoặc { error }
 */
import fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

const CHUNK_SAMPLES = 5 * 16_000;
const ERR_LEN = 512;

/** Phần `data` của WAV. ffmpeg chèn chunk LIST nên không được coi header là 44 byte */
function readPcm(file) {
  const b = fs.readFileSync(file);
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at + 4);
    const start = at + 8;
    if (b.toString("latin1", at, at + 4) === "data") {
      const n = Math.floor(Math.min(size, b.length - start) / 2);
      const pcm = new Float32Array(n);
      for (let i = 0; i < n; i += 1) pcm[i] = b.readInt16LE(start + i * 2) / 32768;
      return pcm;
    }
    at = start + size + (size % 2);
  }
  throw new Error("WAV không có phần data");
}

async function main() {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(workerData.wasm), {
    env: { now: () => performance.now() / 1000 },
  });
  const x = instance.exports;
  // Bộ nhớ wasm nở ra thì buffer cũ bị tách rời - luôn lấy lại view mới
  const mem = () => new Uint8Array(x.memory.buffer);
  const put = (bytes) => {
    const p = x.tinyasr_alloc(bytes.length);
    mem().set(bytes, p);
    return p;
  };
  const str = (p) => {
    const m = mem();
    return Buffer.from(m.subarray(p, m.indexOf(0, p))).toString("utf8");
  };
  const err = put(new Uint8Array(ERR_LEN));

  const load = (file) => {
    const bytes = fs.readFileSync(file);
    return [put(bytes), bytes.length];
  };
  const model = load(workerData.model);
  const vad = load(workerData.vad);
  const models = x.tinyasr_load(...model, ...vad, err, ERR_LEN);
  if (!models) throw new Error(str(err) || "không nạp được model");
  x.tinyasr_dealloc(...model); // thư viện đã chép riêng
  x.tinyasr_dealloc(...vad);

  const lang = put(Buffer.from(`${workerData.lang}\0`));
  const file = x.tinyasr_file_new(models, lang, 0, err, ERR_LEN);
  if (!file) throw new Error(str(err) || "không mở được lượt chép lời");

  let text = "";
  const drain = () => {
    for (let p; (p = x.tinyasr_file_next(file)); ) {
      for (const w of JSON.parse(str(p))) text += w.join || !text ? w.text : ` ${w.text}`;
    }
  };
  const pcm = readPcm(workerData.wav);
  for (let at = 0; at < pcm.length; at += CHUNK_SAMPLES) {
    const part = pcm.subarray(at, at + CHUNK_SAMPLES);
    const p = x.tinyasr_alloc(part.length * 4);
    new Float32Array(x.memory.buffer, p, part.length).set(part);
    x.tinyasr_file_push(file, p, part.length);
    x.tinyasr_dealloc(p, part.length * 4);
    drain();
  }
  x.tinyasr_file_finish(file);
  drain();
  // Không free: worker thoát là cả bộ nhớ wasm đi theo
  return text.trim();
}

main().then(
  (text) => parentPort.postMessage({ text }),
  (e) => parentPort.postMessage({ error: e instanceof Error ? e.message : String(e) }),
);

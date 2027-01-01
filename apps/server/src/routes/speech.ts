import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { paths } from "../config.js";
import { getPrefs, rememberPrefs } from "../prefs.js";
import { sttCapabilities, transcribeWith, type SttProvider } from "../stt.js";
import { transcribeTinyasr } from "../tinyasr.js";
import { HttpError, ensureDir } from "../util.js";

/**
 * NÓI THAY GÕ - bóc lời một đoạn ghi âm ngắn thành chữ để điền vào ô nhập.
 *
 * Chạy nền rồi hỏi lại thay vì giữ request: whisper mất từ vài giây tới cả phút
 * tùy máy, mà Cloudflare Tunnel (điện thoại đi đường này) cắt request sau 100 giây.
 *
 * File ghi âm và transcript bị XÓA ngay khi xong - chỉ có chữ quay về trình duyệt.
 */

/** tinyasr chỉ có ở nút Nói - phụ đề và dịch video không chọn được nó */
type SpeechProvider = SttProvider | "tinyasr";

interface SpeechTask {
  id: string;
  status: "running" | "done" | "error";
  text?: string;
  error?: string;
  finishedAt?: number;
}

const TASK_KEEP_MS = 10 * 60_000;
const tasks = new Map<string, SpeechTask>();
/** Mỗi lượt whisper nạp model ~3GB: chạy song song là hết VRAM, nên xếp hàng */
let tail: Promise<void> = Promise.resolve();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(paths.uploadTmpDir);
      cb(null, paths.uploadTmpDir);
    },
    filename: (_req, _file, cb) => cb(null, `speech-${nanoid(12)}`),
  }),
  // 5 phút opus chỉ vài MB; Safari ghi AAC cũng dưới mức này
  limits: { fileSize: 40 * 1024 * 1024 },
});

const router = Router();

/** Máy chép lời dùng được cho giọng nói ngắn. Trên máy đứng đầu: miễn phí, tiếng không rời máy */
function availableProviders(): SpeechProvider[] {
  const ids: SpeechProvider[] = sttCapabilities()
    .filter((c) => c.available)
    .map((c) => c.id);
  ids.splice(ids.indexOf("local") + 1, 0, "tinyasr"); // hai máy chép trên máy đứng cạnh nhau
  return ids;
}

/**
 * Máy chép lời đã chọn ở trang Cấu hình, chung cho mọi thiết bị. Lựa chọn không còn
 * dùng được (vd đã xóa key Gemini) thì về Whisper, không tự đẩy tiếng sang dịch vụ khác.
 */
function currentProvider(): SpeechProvider {
  const saved = getPrefs("speech").provider;
  return availableProviders().find((p) => p === saved) ?? "local";
}

const settings = () => ({ provider: currentProvider(), available: availableProviders() });

router.get("/settings", (_req, res) => {
  res.json(settings());
});

router.put("/settings", (req, res) => {
  const raw = (req.body as Record<string, unknown> | undefined)?.provider;
  const provider = availableProviders().find((p) => p === raw);
  if (!provider) {
    throw new HttpError(400, "STT_PROVIDER_INVALID", `Không dùng được máy chép lời "${String(raw)}"`);
  }
  rememberPrefs("speech", { provider });
  // rememberPrefs nuốt lỗi ghi; ở đây người dùng bấm lưu nên phải báo thật
  if (currentProvider() !== provider) {
    throw new HttpError(500, "SPEECH_SETTING_NOT_SAVED", "Không ghi được lựa chọn vào thư mục data.");
  }
  res.json(settings());
});

async function transcribe(
  provider: SpeechProvider,
  audioAbs: string,
  outJsonAbs: string,
): Promise<string> {
  if (provider === "tinyasr") return transcribeTinyasr(audioAbs);
  const result = await transcribeWith({
    provider,
    videoAbs: audioAbs,
    outJsonAbs,
    language: "vi",
    onLog: (l) => console.log(`[speech] ${l}`),
  });
  return result.segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(" ");
}

async function run(task: SpeechTask, audioAbs: string, provider: SpeechProvider): Promise<void> {
  const outJsonAbs = path.join(paths.uploadTmpDir, `${path.basename(audioAbs)}-out.json`);
  try {
    task.text = await transcribe(provider, audioAbs, outJsonAbs);
    task.status = "done";
  } catch (err) {
    task.status = "error";
    task.error = err instanceof Error ? err.message : String(err);
  } finally {
    task.finishedAt = Date.now();
    fs.rmSync(audioAbs, { force: true });
    fs.rmSync(outJsonAbs, { force: true });
  }
}

router.post("/", upload.single("file"), (req, res) => {
  const file = req.file;
  if (!file) throw new HttpError(400, "FILE_REQUIRED", "Thiếu file ghi âm (field `file`)");
  const provider = currentProvider();
  for (const [id, t] of tasks) {
    if (t.finishedAt && Date.now() - t.finishedAt > TASK_KEEP_MS) tasks.delete(id);
  }
  const task: SpeechTask = { id: nanoid(12), status: "running" };
  tasks.set(task.id, task);
  tail = tail.then(() => run(task, file.path, provider)); // run() không bao giờ reject
  res.status(202).json({ taskId: task.id });
});

router.get("/:taskId", (req, res) => {
  const task = tasks.get(req.params.taskId);
  if (!task) throw new HttpError(404, "SPEECH_TASK_NOT_FOUND", "Không còn lượt bóc lời này - hãy ghi âm lại.");
  res.json({ status: task.status, text: task.text ?? "", error: task.error ?? null });
});

export default router;

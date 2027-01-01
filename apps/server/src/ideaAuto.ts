import fs from "node:fs";
import path from "node:path";
import { listChannels, type Channel } from "./channels.js";
import { paths } from "./config.js";
import { answerComments, isPending, listIdeas, usefulComments, writeScript } from "./ideas.js";
import { notifyScriptsReady } from "./push.js";
import type { SocialComment } from "./social/engagement.js";
import { ensureDir, nowIso } from "./util.js";

/**
 * TỰ VIẾT KỊCH BẢN TRẢ LỜI KHÁCH - mỗi ngày một lượt, có bình luận mới mới chạy:
 * gom bình luận thành đề tài, viết sẵn kịch bản, báo người dùng vào duyệt.
 *
 * Dừng ở đó. Không tự tạo project, không tự dựng: việc đó chờ người dùng duyệt
 * (assertApproved trong ideas.ts).
 */

interface AutoFile {
  enabled: boolean;
  lastRunAt: string | null;
  /** Lỗi của lượt gần nhất - null = chạy trọn vẹn */
  lastError: string | null;
  /** Khóa các bình luận đã đưa cho AI - không đọc lại, kể cả khi AI thấy không đáng làm */
  seen: string[];
}

export type AutoState = Omit<AutoFile, "seen">;

const CHECK_EVERY_MS = 10 * 60_000;
const RUN_EVERY_MS = 24 * 3600_000;
const RETRY_AFTER_MS = 3600_000;
/** Chưa duyệt kịp thì viết thêm chỉ tốn token - bình luận mới vẫn được để dành */
const PENDING_MAX = 10;
/** Dư cho 30 ngày bình luận; cũ hơn thì usefulComments đã tự loại */
const SEEN_MAX = 5000;

const stateFile = (): string => path.join(paths.dataDir, "idea-auto.json");

function read(): AutoFile {
  const empty: AutoFile = { enabled: true, lastRunAt: null, lastError: null, seen: [] };
  if (!fs.existsSync(stateFile())) return empty;
  try {
    return { ...empty, ...(JSON.parse(fs.readFileSync(stateFile(), "utf8")) as Partial<AutoFile>) };
  } catch {
    // File hỏng: thà tắt còn hơn đọc lại từ đầu và viết trùng mọi kịch bản
    return { ...empty, enabled: false, lastError: `File bị hỏng: ${stateFile()}` };
  }
}

function patch(p: Partial<AutoFile>): AutoFile {
  const next = { ...read(), ...p };
  ensureDir(paths.dataDir);
  const tmp = `${stateFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, stateFile());
  return next;
}

const publicState = ({ enabled, lastRunAt, lastError }: AutoFile): AutoState => ({ enabled, lastRunAt, lastError });

export const autoState = (): AutoState => publicState(read());

export const setAutoEnabled = (enabled: boolean): AutoState => publicState(patch({ enabled, lastError: null }));

/** Chia bình luận về đúng kênh theo tài khoản đăng. Có một kênh thì mọi bình luận là của kênh đó */
function groupByChannel(comments: SocialComment[]): [Channel | null, SocialComment[]][] {
  const channels = listChannels();
  const groups = new Map<Channel | null, SocialComment[]>();
  for (const c of comments) {
    const owner =
      channels.find((ch) => ch.accountIds.includes(c.accountId)) ?? (channels.length === 1 ? channels[0] : null);
    groups.set(owner, [...(groups.get(owner) ?? []), c]);
  }
  return [...groups];
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Một lượt. Trả số kịch bản mới chờ duyệt. */
export async function runAuto(now = Date.now()): Promise<number> {
  const state = read();
  if (!state.enabled) return 0;
  const wait = state.lastError ? RETRY_AFTER_MS : RUN_EVERY_MS;
  if (state.lastRunAt && now - Date.parse(state.lastRunAt) < wait) return 0;
  if (listIdeas().filter(isPending).length >= PENDING_MAX) return 0;
  const seen = new Set(state.seen);
  const fresh = usefulComments(null, seen);
  if (fresh.length === 0) return 0;

  let written = 0;
  let lastError: string | null = null;
  for (const [channel, comments] of groupByChannel(fresh)) {
    try {
      const ideas = await answerComments(channel, comments);
      // Ghi ngay: kịch bản bên dưới có hỏng thì lượt sau cũng không gợi ý trùng
      patch({ seen: [...read().seen, ...comments.map((c) => c.key)].slice(-SEEN_MAX) });
      for (const idea of ideas) {
        try {
          await writeScript(idea.id, {});
          written++;
        } catch (err) {
          // Ý vẫn nằm ở mục Đề xuất, người dùng bấm viết lại được
          lastError = messageOf(err);
        }
      }
    } catch (err) {
      lastError = messageOf(err);
    }
  }
  patch({ lastRunAt: nowIso(), lastError });
  if (lastError) console.warn(`[ideas] Lượt tự viết kịch bản có lỗi: ${lastError}`);
  if (written > 0) notifyScriptsReady(written);
  return written;
}

let timer: NodeJS.Timeout | null = null;
let running = false;

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await runAuto();
  } catch (err) {
    console.warn(`[ideas] Không tự viết được kịch bản: ${messageOf(err)}`);
  } finally {
    running = false;
  }
}

export function startIdeaAuto(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  timer.unref();
}

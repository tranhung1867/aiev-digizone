import fs from "node:fs";
import path from "node:path";
import { paths } from "./config.js";
import {
  aiChoiceOf,
  applyBriefPatch,
  briefOf,
  defaultBrief,
  readMeta,
  type AiChoice,
  type Brief,
  type ProjectMeta,
} from "./meta.js";
import { parseModelEffort } from "./routes/providers.js";
import { getPlan, hasPlan, normPostOptions, type SocialPostOptions } from "./social/autoplan.js";
import { styleExists } from "./styles.js";
import { HttpError, ensureDir, nowIso, toKebabAscii } from "./util.js";

/**
 * HỒ SƠ KÊNH - gu dựng của một kênh, chọn một lần rồi dùng cho mọi video sau.
 *
 * Mỗi hồ sơ giữ khung hình + bộ cấu hình Brief (skill, giọng đọc, phong cách...) +
 * model AI + tài khoản và tùy chọn đăng mạng xã hội của kênh.
 * Tạo project với `channelId` là project nhận NGUYÊN bộ đó (chép sang, không
 * tham chiếu): sửa hồ sơ sau này không đổi ngược video đã tạo.
 *
 * Lưu ở data/channels.json (gitignore): đây là dữ liệu của người dùng trên máy
 * này, repo thì công khai.
 */

/**
 * Field của Brief thuộc về MỘT video cụ thể - không bao giờ nằm trong hồ sơ kênh,
 * không thì video sau dính nguồn / key chính của video trước.
 */
const PER_VIDEO_KEYS = [
  "sourceUrl",
  "sourceText",
  "narrationFile",
  "sourceDescription",
  "mainKey",
  "relatedKeys",
] as const satisfies readonly (keyof Brief)[];

export type ChannelBrief = Omit<Brief, (typeof PER_VIDEO_KEYS)[number]>;

export interface Channel {
  id: string;
  name: string;
  /** Kênh nói về gì, cho ai xem - đưa vào ghi chú của từng video làm bối cảnh */
  description: string;
  width: number;
  height: number;
  fps: number;
  brief: ChannelBrief;
  /** Model AI dựng video - null = chưa chọn, để Claude Code tự chọn */
  ai: AiChoice | null;
  /** Tài khoản Zernio của kênh - video mới tự có kế hoạch đăng "Chờ duyệt" */
  accountIds: string[];
  /** Quyền riêng tư TikTok / YouTube đặt sẵn cho kế hoạch đăng */
  social: SocialPostOptions;
  createdAt: string;
  updatedAt: string;
}

const NAME_MAX = 80;
const DESCRIPTION_MAX = 1000;
export const REQUEST_MAX = 4000;

const channelsFile = (): string => path.join(paths.dataDir, "channels.json");

function toChannelBrief(brief: Brief): ChannelBrief {
  const out: Partial<Brief> = { ...brief };
  for (const k of PER_VIDEO_KEYS) delete out[k];
  // narrationMode "file" trỏ vào file giọng của một video - hồ sơ không giữ được
  if (out.narrationMode === "file") out.narrationMode = "none";
  return out as ChannelBrief;
}

function normAccountIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === "string" && !!x))].slice(0, 20);
}

function normChannel(raw: unknown): Channel | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || typeof o.name !== "string") return null;
  const num = (v: unknown, d: number): number => (typeof v === "number" && v > 0 ? v : d);
  return {
    id: o.id,
    name: o.name,
    description: typeof o.description === "string" ? o.description : "",
    width: num(o.width, 1080),
    height: num(o.height, 1920),
    fps: num(o.fps, 30),
    brief: toChannelBrief(briefOf({ brief: o.brief } as ProjectMeta)),
    // Hồ sơ lưu trước khi có hai mục này: null / mặc định = chạy y như cũ
    ai: aiChoiceOf(o.ai),
    accountIds: normAccountIds(o.accountIds),
    social: normPostOptions(o.social),
    createdAt: typeof o.createdAt === "string" ? o.createdAt : "",
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "",
  };
}

export function listChannels(): Channel[] {
  const file = channelsFile();
  if (!fs.existsSync(file)) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // KHÔNG trả rỗng: lần lưu kế tiếp sẽ ghi đè mất toàn bộ hồ sơ cũ
    throw new HttpError(500, "CHANNELS_INVALID", `File hồ sơ kênh bị hỏng: ${file}`);
  }
  if (!Array.isArray(raw)) {
    throw new HttpError(500, "CHANNELS_INVALID", `File hồ sơ kênh bị hỏng: ${file}`);
  }
  return raw.map(normChannel).filter((c): c is Channel => c !== null);
}

function writeChannels(list: Channel[]): void {
  ensureDir(paths.dataDir);
  const tmp = `${channelsFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, channelsFile());
}

export function getChannel(id: string): Channel {
  const found = listChannels().find((c) => c.id === id);
  if (!found) throw new HttpError(404, "CHANNEL_NOT_FOUND", `Không tìm thấy hồ sơ kênh "${id}"`);
  return found;
}

/** Áp body JSON thô (không tin kiểu) lên một hồ sơ - dùng chung cho tạo và sửa */
function applyChannelPatch(base: Channel, body: Record<string, unknown>): Channel {
  const next: Channel = { ...base };
  if ("name" in body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > NAME_MAX) {
      throw new HttpError(400, "INVALID_NAME", `Tên kênh phải có 1-${NAME_MAX} ký tự`);
    }
    next.name = name;
  }
  if ("description" in body) {
    if (typeof body.description !== "string" || body.description.length > DESCRIPTION_MAX) {
      throw new HttpError(400, "INVALID_DESCRIPTION", `Mô tả kênh tối đa ${DESCRIPTION_MAX} ký tự`);
    }
    next.description = body.description.trim();
  }
  for (const key of ["width", "height"] as const) {
    if (!(key in body)) continue;
    const v = Number(body[key]);
    if (!Number.isInteger(v) || v <= 0 || v > 7680) {
      throw new HttpError(400, "INVALID_SIZE", "width/height phải là số nguyên từ 1 đến 7680");
    }
    next[key] = v;
  }
  if ("fps" in body) {
    const fps = Number(body.fps);
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) {
      throw new HttpError(400, "INVALID_FPS", "fps phải lớn hơn 0 và tối đa 120");
    }
    next.fps = fps;
  }
  if ("ai" in body) {
    const raw = body.ai;
    if (raw !== null && (typeof raw !== "object" || Array.isArray(raw))) {
      throw new HttpError(400, "INVALID_AI", "ai phải là object { model, effort } hoặc null");
    }
    next.ai = raw ? aiChoiceOf(parseModelEffort(raw as Record<string, unknown>)) : null;
  }
  if ("social" in body) next.social = normPostOptions(body.social);
  if ("accountIds" in body) next.accountIds = normAccountIds(body.accountIds);
  if ("brief" in body) {
    if (!body.brief || typeof body.brief !== "object" || Array.isArray(body.brief)) {
      throw new HttpError(400, "INVALID_BRIEF", "brief phải là object");
    }
    const patch = { ...(body.brief as Record<string, unknown>) };
    for (const k of PER_VIDEO_KEYS) delete patch[k];
    next.brief = toChannelBrief(
      applyBriefPatch({ ...defaultBrief(), ...base.brief }, patch, styleExists),
    );
  }
  return next;
}

export function createChannel(body: Record<string, unknown>): Channel {
  const list = listChannels();
  const now = nowIso();
  const channel = applyChannelPatch(
    {
      id: "",
      name: "",
      description: "",
      width: 1080,
      height: 1920,
      fps: 30,
      brief: toChannelBrief(defaultBrief()),
      ai: null,
      accountIds: [],
      social: normPostOptions(null),
      createdAt: now,
      updatedAt: now,
    },
    { ...body, name: body.name }, // luôn có khóa name -> thiếu tên là 400
  );
  const base = toKebabAscii(channel.name) || "kenh";
  let id = base;
  for (let n = 2; list.some((c) => c.id === id); n++) id = `${base}-${n}`;
  channel.id = id;
  writeChannels([...list, channel]);
  return channel;
}

export function updateChannel(id: string, body: Record<string, unknown>): Channel {
  const next = { ...applyChannelPatch(getChannel(id), body), updatedAt: nowIso() };
  writeChannels(listChannels().map((c) => (c.id === id ? next : c)));
  return next;
}

export function deleteChannel(id: string): void {
  getChannel(id); // 404 nếu không có
  writeChannels(listChannels().filter((c) => c.id !== id));
}

const REQUEST_HEADER = "YÊU CẦU RIÊNG CỦA VIDEO NÀY (ưu tiên khi trái với ghi chú chung của kênh):";
const aboutHeader = (name: string): string => `VỀ KÊNH "${name}":`;
const NOTES_HEADER = "GHI CHÚ CHUNG CỦA KÊNH:";

/**
 * Ghi chú dùng lại được cho video sau, rút từ ghi chú của một project.
 *
 * Project tạo từ kênh có notes do briefForNewVideo ghép (yêu cầu riêng + mô tả kênh +
 * ghi chú chung). Lưu nguyên khối đó ngược vào hồ sơ thì video sau dính yêu cầu của
 * video này, và mỗi vòng lưu lại lồng thêm một lớp tiêu đề.
 */
function reusableNotes(brief: Brief, channel: Channel | null): string {
  const notes = brief.notes.trim();
  const at = notes.indexOf(`${NOTES_HEADER}\n`);
  if (at >= 0) return notes.slice(at + NOTES_HEADER.length).trim();
  const about = notes.search(/^VỀ KÊNH ".*":$/m);
  if (about >= 0) {
    // Kênh chưa có ghi chú chung: chữ người dùng gõ thêm nằm SAU mô tả kênh
    const body = notes.slice(notes.indexOf("\n", about) + 1);
    const description = channel?.description ?? "";
    if (description && body.startsWith(description)) return body.slice(description.length).trim();
    return body.split(/\n{2,}/).slice(1).join("\n\n").trim();
  }
  if (notes.startsWith(REQUEST_HEADER)) return "";
  // Tạo nhanh không có clip, không có kênh: notes chính là yêu cầu của video đó
  return notes === brief.sourceText.trim() ? "" : notes;
}

/** Cài đặt của một project ở dạng lưu được vào hồ sơ kênh */
export interface ChannelDraft {
  /** Kênh đã sinh ra project - null nếu tạo tay hoặc hồ sơ đã bị xóa */
  channelId: string | null;
  width: number;
  height: number;
  fps: number;
  brief: ChannelBrief;
  /** null = project chưa từng lưu kế hoạch đăng, đừng ghi đè tài khoản của hồ sơ */
  accountIds: string[] | null;
  social: SocialPostOptions | null;
}

export function channelDraftOf(projectId: string): ChannelDraft {
  const meta = readMeta(projectId); // 404 nếu không có
  const channel = listChannels().find((c) => c.id === meta.channelId) ?? null;
  const brief = briefOf(meta);
  const plan = hasPlan(projectId) ? getPlan(projectId) : null;
  return {
    channelId: channel?.id ?? null,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    brief: toChannelBrief({ ...brief, notes: reusableNotes(brief, channel) }),
    accountIds: plan && (plan.enabled ? plan.accountIds : []),
    social: plan && normPostOptions(plan),
  };
}

/**
 * Brief của một video mới thuộc kênh: gu của kênh + câu yêu cầu riêng của video.
 *
 * Câu yêu cầu đứng TRƯỚC và nói rõ nó thắng gu chung - hai phần nằm lẫn nhau mà
 * không có thứ tự thì AI chọn đại một bên. `requestOnly` = không có footage: câu
 * yêu cầu chính là nguồn dựng (sourceKind "request"). false = người gọi sắp tải
 * clip lên; không gửi = giữ loại nguồn kênh hay dùng.
 */
export function briefForNewVideo(
  channel: Channel | null,
  request: string,
  requestOnly: boolean | undefined,
): Brief {
  const brief: Brief = { ...defaultBrief(), ...(channel?.brief ?? {}) };
  const parts: string[] = [];
  if (request) {
    parts.push(
      channel
        ? `${REQUEST_HEADER}\n${request}`
        : request,
    );
  }
  if (channel?.description) parts.push(`${aboutHeader(channel.name)}\n${channel.description}`);
  if (channel?.brief.notes.trim()) parts.push(`${NOTES_HEADER}\n${channel.brief.notes.trim()}`);
  brief.notes = parts.join("\n\n");
  if (requestOnly) {
    brief.sourceKind = "request";
    brief.sourceText = request;
  } else if (requestOnly === false) {
    brief.sourceKind = "video";
  }
  return brief;
}

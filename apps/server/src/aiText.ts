import { nanoid } from "nanoid";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { hasClaudeAuth, repoRoot } from "./config.js";
import { addTokenUsage } from "./db.js";
import { HttpError } from "./util.js";

/**
 * Gọi Claude MỘT LƯỢT, KHÔNG tool (trừ khi bật `webSearch`), không nạp settings/CLAUDE.md - dùng cho các
 * tác vụ sinh văn bản ngắn trong request HTTP (gợi ý clip, metadata đăng bài…).
 * Tách ra từ POST /api/skills/generate để mọi nơi dùng chung một cách tính token.
 *
 * KHÔNG dùng cho việc dựng video: việc đó chạy qua agent.ts (có tool, có phiên).
 */

export interface AiTextResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Số lượt đã tra web - luôn 0 khi không bật `webSearch` */
  searches: number;
  /** Mọi địa chỉ web có thật trong kết quả tra - để loại link AI tự nghĩ ra */
  foundUrls: Set<string>;
}

const URL_RE = /https?:\/\/[^\s"'<>\\()[\]{}]+/g;

/** Địa chỉ web trong một đoạn chữ, bỏ dấu câu dính ở cuối */
export const urlsIn = (text: string): string[] =>
  (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?/]+$/, ""));

/**
 * @param usageTag tiền tố ghi vào token_usage.sessionId (vd "cliphint", "publish")
 * @param projectId gắn usage vào project để Dashboard cộng đúng cột token
 */
export async function generateText(input: {
  prompt: string;
  usageTag: string;
  projectId?: string | null;
  timeoutMs?: number;
  /** Model Claude cụ thể - bỏ trống để dùng mặc định của SDK */
  model?: string | null;
  /**
   * Cho AI tra web (nhiều lượt). CHỈ WebSearch, không WebFetch: trang lạ có thể
   * xúi AI mở địa chỉ trong mạng nội bộ, kể cả chính server này.
   */
  webSearch?: boolean;
}): Promise<AiTextResult> {
  if (!hasClaudeAuth()) {
    throw new HttpError(
      503,
      "NO_CLAUDE_AUTH",
      "Chưa có xác thực Claude. Cách 1 (khuyên dùng): đăng nhập Claude Code trên máy này (VSCode extension hoặc chạy `claude` trong terminal rồi /login) - hệ thống tự dùng gói subscription. Cách 2: điền ANTHROPIC_API_KEY vào file .env rồi khởi động lại server.",
    );
  }

  const timeoutMs = input.timeoutMs ?? 3 * 60_000;
  const options: Record<string, unknown> = {
    cwd: repoRoot,
    maxTurns: 1,
    allowedTools: [],
    settingSources: [],
    permissionMode: "default",
  };
  if (input.webSearch) {
    options.tools = ["WebSearch"];
    options.allowedTools = ["WebSearch"];
    options.maxTurns = 30;
  }
  if (input.model) options.model = input.model;

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;
  let searches = 0;
  const foundUrls = new Set<string>();

  try {
    const q = query({
      prompt: input.prompt,
      options: options as Parameters<typeof query>[0]["options"],
    });

    const run = (async () => {
      for await (const raw of q) {
        const msg = raw as {
          type?: string;
          result?: string;
          total_cost_usd?: number;
          usage?: {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          };
        };
        // Kết quả của tool quay về dưới dạng tin nhắn "user"
        if (input.webSearch && msg.type === "user") {
          const content = (raw as { message?: { content?: unknown } }).message?.content;
          if (Array.isArray(content)) {
            searches += content.filter((c) => c?.type === "tool_result" && !c.is_error).length;
          }
          for (const url of urlsIn(JSON.stringify(raw))) foundUrls.add(url);
        }
        if (msg.type === "result") {
          // Cộng cache vào input như agent.ts để Dashboard nhất quán
          inputTokens =
            (msg.usage?.input_tokens ?? 0) +
            (msg.usage?.cache_creation_input_tokens ?? 0) +
            (msg.usage?.cache_read_input_tokens ?? 0);
          outputTokens = msg.usage?.output_tokens ?? 0;
          costUsd = typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : 0;
          if (typeof msg.result === "string") text = msg.result;
        }
      }
    })();
    // Timeout thắng race thì run reject sau đó (do interrupt) - nuốt để không unhandled
    run.catch(() => {});

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        void q.interrupt().catch(() => {});
        reject(new Error(`Quá ${Math.round(timeoutMs / 60_000)} phút chưa có kết quả`));
      }, timeoutMs);
    });
    try {
      await Promise.race([run, timeout]);
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    throw new HttpError(
      500,
      "AI_FAILED",
      `Gọi AI thất bại: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    // Token đã tiêu kể cả khi parse output lỗi - luôn ghi nhận
    try {
      if (inputTokens > 0 || outputTokens > 0 || costUsd > 0) {
        addTokenUsage(
          `${input.usageTag}_${nanoid(8)}`,
          input.projectId ?? null,
          inputTokens,
          outputTokens,
          costUsd,
          "claude",
        );
      }
    } catch {
      /* usage là phụ - không chặn luồng chính */
    }
  }

  return { text, inputTokens, outputTokens, costUsd, searches, foundUrls };
}

/**
 * Lấy JSON từ text AI trả về: ưu tiên fence ```json, sau đó fence trần, cuối
 * cùng là đoạn từ dấu `{`/`[` đầu tiên tới dấu đóng cuối cùng. null nếu không parse được.
 */
export function extractJson<T = unknown>(text: string): T | null {
  const tryParse = (s: string): T | null => {
    try {
      return JSON.parse(s) as T;
    } catch {
      return null;
    }
  };

  const fenceRe = /```(?:json)?[^\n]*\r?\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text)) !== null) {
    const parsed = tryParse(m[1].trim());
    if (parsed !== null) return parsed;
  }

  const trimmed = text.trim();
  const direct = tryParse(trimmed);
  if (direct !== null) return direct;

  for (const [open, close] of [
    ["{", "}"],
    ["[", "]"],
  ] as const) {
    const i = trimmed.indexOf(open);
    const j = trimmed.lastIndexOf(close);
    if (i >= 0 && j > i) {
      const parsed = tryParse(trimmed.slice(i, j + 1));
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

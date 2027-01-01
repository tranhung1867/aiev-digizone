"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getSpeechProviders,
  transcribeSpeech,
  type SpeechProvider,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { useT } from "@/lib/i18n";

const MAX_SECONDS = 300;
const PROVIDER_KEY = "aiev-speech-provider";

/** Đuôi file theo mimeType của MediaRecorder (Safari ghi mp4, Chrome ghi webm) */
const extOf = (mime: string) =>
  mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";

/**
 * NÓI THAY GÕ: bấm Nói, nói, bấm Xong, chữ trả về qua `onText`.
 *
 * Mặc định chép bằng Whisper trên máy chạy AIEV; máy yếu thì đổi sang tinyasr, cũng
 * trên máy. Ai có key Gemini / Soniox cũng đổi được - và đó là lựa chọn của họ, không
 * tự chuyển: đổi đồng nghĩa gửi giọng nói ra ngoài.
 */
export function DictateButton({
  onText,
  disabled = false,
}: {
  onText: (text: string) => void;
  disabled?: boolean;
}) {
  const { t, tf } = useT();
  const [phase, setPhase] = useState<"idle" | "recording" | "working">("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [providers, setProviders] = useState<SpeechProvider[]>([]);
  const [provider, setProvider] = useState<SpeechProvider>("local");
  const recorder = useRef<MediaRecorder | null>(null);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  // Chép lời mất hàng chục giây - gọi bản onText MỚI NHẤT, không phải bản lúc bấm Nói
  const latestOnText = useRef(onText);
  useEffect(() => {
    latestOnText.current = onText;
  });

  useEffect(() => {
    getSpeechProviders()
      .then((list) => {
        setProviders(list);
        try {
          const saved = localStorage.getItem(PROVIDER_KEY) as SpeechProvider | null;
          if (saved && list.includes(saved)) setProvider(saved);
        } catch {
          // localStorage bị chặn - dùng mặc định
        }
      })
      .catch(() => {});
  }, []);

  // Rời trang giữa chừng: nhả micro, bỏ kết quả
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
      const rec = recorder.current;
      if (rec) {
        rec.onstop = null;
        if (rec.state !== "inactive") rec.stop();
        rec.stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      setSeconds(sec);
      if (sec >= MAX_SECONDS) stop();
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase, stop]);

  async function start() {
    setError(null);
    let stream: MediaStream;
    try {
      // http không phải localhost thì mediaDevices là undefined - rơi vào catch
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      setError({ message: t("speech.no-mic") });
      return;
    }
    if (!alive.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      recorder.current = null;
      const type = rec.mimeType || "audio/webm";
      void transcribe(new File(chunks, `speech.${extOf(type)}`, { type }));
    };
    recorder.current = rec;
    setSeconds(0);
    setPhase("recording");
    rec.start();
  }

  async function transcribe(file: File) {
    setPhase("working");
    abort.current = new AbortController();
    try {
      const text = (await transcribeSpeech(file, provider, abort.current.signal)).trim();
      if (!alive.current) return;
      if (text) latestOnText.current(text);
      else setError({ message: t("speech.empty") });
    } catch (e) {
      if (!alive.current) return;
      setError({
        message: t("speech.error"),
        detail: e instanceof Error ? e.message : String(e),
      });
    }
    setPhase("idle");
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {phase === "recording" ? (
          <Button onClick={stop}>
            <Square size={14} strokeWidth={2} />
            {tf("speech.stop", { sec: seconds })}
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={disabled || phase === "working"}
            onClick={start}
            title={t("speech.start-label")}
          >
            {phase === "working" ? (
              <Loader2 size={15} strokeWidth={2} className="animate-spin" />
            ) : (
              <Mic size={15} strokeWidth={2} />
            )}
            {phase === "working" ? t("speech.working") : t("speech.start")}
          </Button>
        )}
        {phase === "idle" && providers.length > 1 && (
          <select
            className="input w-auto"
            aria-label={t("speech.provider")}
            title={t("speech.provider")}
            value={provider}
            onChange={(e) => {
              const next = e.target.value as SpeechProvider;
              setProvider(next);
              try {
                localStorage.setItem(PROVIDER_KEY, next);
              } catch {
                // không nhớ được cũng không sao
              }
            }}
          >
            {providers.map((p) => (
              <option key={p} value={p}>
                {t(`speech.provider.${p}`)}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && (
        <Banner tone="danger" message={error.message} detail={error.detail} />
      )}
    </div>
  );
}

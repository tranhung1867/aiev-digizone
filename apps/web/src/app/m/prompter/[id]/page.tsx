"use client";

/**
 * MÀN HÌNH NHẮC CHỮ - chữ chạy từ dưới lên cho người đứng trước máy quay.
 *
 * Nằm dưới /m/ để bỏ khung dashboard: dùng cả trên điện thoại (mở bằng QR qua
 * tunnel) lẫn trên màn hình máy tính đặt sau máy quay. Luôn nền tối: nền trắng
 * cả màn hình hắt sáng lên mặt và kính của người đang quay.
 */

import { FlipVertical2, Pause, Play, RotateCcw, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getIdea, type Idea } from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { IconButton } from "@/components/IconButton";
import { useT } from "@/lib/i18n";
import { readingSeconds, scriptParts } from "@/lib/ideaScript";

const COUNTDOWN = 3;

export default function PrompterPage() {
  const { t } = useT();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  /** Đếm ngược trước khi chạy từ đầu - đủ để bước vào khung hình */
  const [count, setCount] = useState(0);
  /** 1 = đọc hết đúng bằng thời lượng ước tính của kịch bản */
  const [speed, setSpeed] = useState(1);
  const [size, setSize] = useState(44);
  const [mirror, setMirror] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getIdea(id)
      .then(setIdea)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [id]);

  const parts = idea?.script ? scriptParts(idea.script) : [];
  const seconds = idea?.script ? Math.max(5, readingSeconds(idea.script)) : 0;
  const active = playing || count > 0;

  useEffect(() => {
    if (count === 0) return;
    const timer = setTimeout(() => {
      setCount(count - 1);
      if (count === 1) setPlaying(true);
    }, 1000);
    return () => clearTimeout(timer);
  }, [count]);

  useEffect(() => {
    const el = scroller.current;
    if (!playing || !el) return;
    let raf = 0;
    let last = performance.now();
    // Giữ vị trí lẻ ở ngoài: trình duyệt làm tròn scrollTop, tốc độ chậm cộng
    // thẳng vào scrollTop là đứng yên mãi
    let pos = el.scrollTop;
    const step = (now: number) => {
      const distance = el.scrollHeight - el.clientHeight;
      pos += ((now - last) / 1000) * (distance / seconds) * speed;
      last = now;
      el.scrollTop = pos;
      if (pos >= distance) setPlaying(false);
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, size, seconds]);

  // Màn hình điện thoại tự tắt giữa chừng là hỏng cảnh quay. Không phải trình
  // duyệt nào cũng có (và cần https) - thiếu thì chữ vẫn chạy.
  useEffect(() => {
    if (!active) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => {
        if (released) void l.release();
        else lock = l;
      })
      .catch(() => {});
    return () => {
      released = true;
      void lock?.release();
    };
  }, [active]);

  const toggle = useCallback(() => {
    if (active) {
      setPlaying(false);
      setCount(0);
      return;
    }
    const el = scroller.current;
    if (!el) return;
    if (el.scrollTop >= el.scrollHeight - el.clientHeight - 2) el.scrollTop = 0;
    if (el.scrollTop < 2) setCount(COUNTDOWN);
    else setPlaying(true);
  }, [active]);

  const restart = () => {
    setPlaying(false);
    setCount(0);
    scroller.current?.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  return (
    <div
      data-theme="dark"
      className="fixed inset-0 flex flex-col bg-[var(--bg)] text-[var(--text)]"
    >
      <div className="relative min-h-0 flex-1">
        {error && (
          <div className="p-4">
            <ErrorBanner message={t("ideas.load-error")} detail={error} />
          </div>
        )}
        {idea && parts.length === 0 && (
          <div className="p-4">
            <Banner tone="muted" message={t("prompter.empty")} />
          </div>
        )}
        {parts.length > 0 && (
          <>
            <div
              ref={scroller}
              onClick={toggle}
              className="h-full cursor-pointer overflow-y-auto px-6"
              style={{ transform: mirror ? "scaleX(-1)" : undefined }}
            >
              {/* Đệm trên + dưới = đúng một màn hình: dòng đầu nằm sẵn ở vạch đọc,
                  dòng cuối chạy tới vạch là hết */}
              <div
                className="mx-auto flex max-w-4xl flex-col font-semibold"
                style={{
                  fontSize: size,
                  lineHeight: 1.4,
                  gap: size * 0.7,
                  paddingTop: "30vh",
                  paddingBottom: "70vh",
                }}
              >
                {parts.map((p, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {p}
                  </p>
                ))}
              </div>
            </div>
            {/* Vạch đọc: mắt giữ một chỗ, gần ống kính */}
            <div
              className="pointer-events-none absolute inset-x-0 border-t-2 border-[var(--primary)]"
              style={{ top: "calc(30vh - 6px)", opacity: 0.6 }}
              aria-hidden="true"
            />
            {count > 0 && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center font-bold text-[var(--primary)]"
                style={{ fontSize: 160 }}
                role="status"
              >
                {count}
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[var(--border)] bg-[var(--bg-subtle)] p-3">
        <Button onClick={toggle} disabled={parts.length === 0}>
          {active ? <Pause size={16} strokeWidth={2} /> : <Play size={16} strokeWidth={2} />}
          {active ? t("prompter.pause") : t("prompter.play")}
        </Button>
        <IconButton label={t("prompter.restart")} onClick={restart}>
          <RotateCcw size={18} strokeWidth={2} />
        </IconButton>
        <IconButton label={t("prompter.mirror")} onClick={() => setMirror((m) => !m)}>
          <FlipVertical2 size={18} strokeWidth={2} />
        </IconButton>
        <label className="flex items-center gap-2 text-sm">
          {t("prompter.speed")}
          <input
            type="range"
            className="accent-[var(--primary)]"
            min={0.5}
            max={2}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          {t("prompter.size")}
          <input
            type="range"
            className="accent-[var(--primary)]"
            min={24}
            max={96}
            step={2}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
        <span className="hidden text-meta text-[var(--text-muted)] md:inline">
          {t("prompter.hint")}
        </span>
        <IconButton
          label={t("prompter.close")}
          className="ml-auto"
          onClick={() => router.push(`/ideas/${encodeURIComponent(id)}`)}
        >
          <X size={18} strokeWidth={2} />
        </IconButton>
      </div>
    </div>
  );
}

"use client";

/**
 * QUAY CÓ CHỮ NHẮC trên điện thoại: camera toàn màn, chữ chạy sát ống kính.
 *
 * Nằm dưới /m/ chứ không trong PhoneApp: xoay ngang máy là vượt ngưỡng 768px,
 * PhoneApp bị gỡ khỏi trang và mất luôn clip đang quay.
 */

import { Download, RotateCcw, SlidersHorizontal, SwitchCamera, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BigButton, Problem } from "@/components/phone/parts";
import { getIdea, type Idea } from "@/lib/api";
import { keepFilmedClip } from "@/lib/filmedClip";
import {
  FilmError,
  MAX_TAKE_SECONDS,
  openCamera,
  prepareSource,
  record,
  stopStream,
  type Facing,
  type Recording,
  type Source,
} from "@/lib/filmRecorder";
import { useT } from "@/lib/i18n";
import { needsApproval, readingSeconds, scriptParts } from "@/lib/ideaScript";
import { COUNTDOWN, useCountdown, usePrompterScroll, useScreenOn } from "@/lib/prompter";

type Phase = "opening" | "ready" | "countdown" | "recording" | "saving" | "review" | "blocked";
type StopReason = "turn" | "away" | "limit";

const TEXT_KEY = "aiev-film-text";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function fileName(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `quay-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.mp4`;
}

export default function FilmPage() {
  const { t } = useT();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  const [blocked, setBlocked] = useState<FilmError | null>(null);
  const [facing, setFacing] = useState<Facing>("user");
  const [count, setCount] = useState(0);
  const [scrolling, setScrolling] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState<StopReason | "broken" | null>(null);
  const [tuning, setTuning] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [size, setSize] = useState(28);
  const [take, setTake] = useState<{ file: File; url: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const preview = useRef<HTMLVideoElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const camera = useRef<MediaStream | null>(null);
  const source = useRef<Source | null>(null);
  const recording = useRef<Recording | null>(null);
  /** Tăng mỗi lần mở/đóng camera: lượt mở cũ về muộn thì tự tắt */
  const turn = useRef(0);

  const closeCamera = useCallback(() => {
    turn.current++;
    source.current?.release();
    source.current = null;
    stopStream(camera.current);
    camera.current = null;
  }, []);

  const open = useCallback(
    async (side: Facing) => {
      closeCamera();
      const mine = turn.current;
      setPhase("opening");
      setBlocked(null);
      try {
        const stream = await openCamera(side);
        if (mine !== turn.current) return stopStream(stream);
        camera.current = stream;
        const video = preview.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        // Kích thước chỉ đúng từ khung hình đầu tiên trở đi
        while (video.videoWidth === 0 && mine === turn.current) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        if (mine !== turn.current) return;
        const ready = await prepareSource(stream, video);
        if (mine !== turn.current) return ready.release();
        source.current = ready;
        setPhase("ready");
      } catch (e) {
        if (mine !== turn.current) return;
        closeCamera();
        setBlocked(
          e instanceof FilmError
            ? e
            : new FilmError("other", e instanceof Error ? e.message : String(e))
        );
        setPhase("blocked");
      }
    },
    [closeCamera]
  );

  useEffect(() => {
    getIdea(id)
      .then(setIdea)
      .catch((e) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, [id]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(TEXT_KEY) ?? "{}");
      if (typeof saved.speed === "number") setSpeed(saved.speed);
      if (typeof saved.size === "number") setSize(saved.size);
    } catch {
      // không đọc được thì dùng mặc định
    }
    void open("user");
    return () => {
      closeCamera();
      void recording.current?.stop();
      recording.current = null;
    };
  }, [open, closeCamera]);

  const url = take?.url;
  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url);
  }, [url]);

  const parts = idea?.script ? scriptParts(idea.script) : [];
  const waiting = idea !== null && needsApproval(idea);
  const nothingToRead = loadError !== null || waiting || (idea !== null && parts.length === 0);
  // Không có lời để quay thì đừng để đèn camera sáng
  useEffect(() => {
    if (nothingToRead) closeCamera();
  }, [nothingToRead, closeCamera]);
  const seconds = idea?.script ? Math.max(5, readingSeconds(idea.script)) : 0;

  usePrompterScroll(scroller, {
    playing: scrolling,
    seconds,
    speed,
    size,
    onEnd: () => setScrolling(false),
  });
  useScreenOn(phase === "countdown" || phase === "recording");

  const finish = useCallback(
    async (reason: StopReason | null) => {
      const current = recording.current;
      if (!current) return;
      recording.current = null;
      setScrolling(false);
      setPhase("saving");
      const blob = await current.stop();
      if (blob.size === 0) {
        setNotice("broken");
        void open(facing);
        return;
      }
      // Tắt camera trước khi xem lại: micro còn mở thì iPhone phát tiếng ra loa trong
      closeCamera();
      const file = new File([blob], fileName(), { type: "video/mp4" });
      setTake({ file, url: URL.createObjectURL(file) });
      setNotice(reason);
      setPhase("review");
    },
    [closeCamera, facing, open]
  );

  useCountdown(count, setCount, () => {
    if (!source.current) return;
    try {
      const { stream, mimeType } = source.current;
      recording.current = record(stream, mimeType, () => void finish("away"));
    } catch (e) {
      closeCamera();
      setBlocked(new FilmError("other", e instanceof Error ? e.message : String(e)));
      setPhase("blocked");
      return;
    }
    setElapsed(0);
    setScrolling(true);
    setPhase("recording");
  });

  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      setElapsed(sec);
      if (sec >= MAX_TAKE_SECONDS) void finish("limit");
    }, 250);
    return () => clearInterval(timer);
  }, [phase, finish]);

  // Xoay máy giữa chừng đổi khổ hình trong cùng một file, có máy ghi ra file hỏng
  useEffect(() => {
    const landscape = window.matchMedia("(orientation: landscape)");
    const onTurn = () => {
      if (phase === "recording") void finish("turn");
      else if (phase === "ready" || phase === "countdown" || phase === "opening") {
        setCount(0);
        void open(facing);
      }
    };
    landscape.addEventListener("change", onTurn);
    return () => landscape.removeEventListener("change", onTurn);
  }, [phase, facing, finish, open]);

  // Nghe gọi, chuyển app: máy cắt camera. Quay lại thì mở camera mới.
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) {
        if (phase === "recording") void finish("away");
        else if (phase === "countdown") {
          setCount(0);
          setPhase("ready");
        }
      } else if (phase === "ready") void open(facing);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [phase, facing, finish, open]);

  const tune = (next: { speed?: number; size?: number }) => {
    const value = { speed, size, ...next };
    setSpeed(value.speed);
    setSize(value.size);
    try {
      localStorage.setItem(TEXT_KEY, JSON.stringify(value));
    } catch {
      // không nhớ được cũng không sao
    }
  };

  function start() {
    scroller.current?.scrollTo({ top: 0 });
    setNotice(null);
    setTuning(false);
    setPhase("countdown");
    setCount(COUNTDOWN);
  }

  function retake() {
    setTake(null);
    setNotice(null);
    setSaveError(null);
    scroller.current?.scrollTo({ top: 0 });
    void open(facing);
  }

  async function saveToPhone() {
    if (!take) return;
    setSaveError(null);
    // iPhone chỉ đưa được vào Ảnh qua bảng chia sẻ; máy không có thì tải xuống
    if (navigator.canShare?.({ files: [take.file] })) {
      try {
        await navigator.share({ files: [take.file] });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setSaveError(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    const a = document.createElement("a");
    a.href = take.url;
    a.download = take.file.name;
    a.click();
  }

  function sendTake() {
    if (!take) return;
    keepFilmedClip(id, take.file);
    router.push(`/new?idea=${encodeURIComponent(id)}`);
  }

  const back = () => router.push(`/ideas/${encodeURIComponent(id)}`);
  const textOnly = () => router.push(`/m/prompter/${encodeURIComponent(id)}`);
  const busyCamera = phase === "recording" || phase === "countdown" || phase === "saving";

  if (nothingToRead || phase === "blocked") {
    const kind = blocked?.kind;
    return (
      <div className="ph-app">
        <div className="ph-scroll justify-center">
          {loadError ? (
            <Problem title={t("ideas.load-error")} detail={loadError} />
          ) : nothingToRead ? (
            <Problem title={t(waiting && parts.length > 0 ? "prompter.not-approved" : "prompter.empty")} />
          ) : (
            <Problem
              title={t(`ph.film.${kind === "other" || !kind ? "error" : kind}`)}
              detail={kind === "other" || !kind ? blocked?.message : t(`ph.film.${kind}-hint`)}
            />
          )}
        </div>
        <footer className="ph-foot">
          {!nothingToRead && phase === "blocked" && (
            <>
              <BigButton tone="primary" onClick={() => void open(facing)}>
                {t("common.retry")}
              </BigButton>
              <BigButton onClick={textOnly}>{t("ph.script.text-only")}</BigButton>
            </>
          )}
          <BigButton onClick={back}>{t("common.close")}</BigButton>
        </footer>
      </div>
    );
  }

  if (phase === "review" && take) {
    return (
      <div className="ph-app">
        <div className="ph-player">
          <div className="ph-player-view">
            <video
              src={`${take.url}#t=0.1`}
              controls
              playsInline
              preload="auto"
              aria-label={t("ph.film.review")}
            />
          </div>
          <div className="ph-player-foot">
            {notice && notice !== "broken" && (
              <p role="status">{t(`ph.film.stopped-${notice}`)}</p>
            )}
            {saveError && (
              <p role="alert">
                {t("ph.film.save-error")}: {saveError}
              </p>
            )}
            <BigButton tone="primary" onClick={sendTake}>
              {t("ph.film.use")}
            </BigButton>
            <div className="flex gap-3">
              <BigButton onClick={retake}>
                <RotateCcw size={18} strokeWidth={2} aria-hidden="true" />
                {t("ph.film.retake")}
              </BigButton>
              <BigButton onClick={() => void saveToPhone()}>
                <Download size={18} strokeWidth={2} aria-hidden="true" />
                {t("ph.film.save")}
              </BigButton>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ph-film">
      <video
        ref={preview}
        muted
        playsInline
        className="ph-film-view"
        data-mirror={facing === "user"}
      />

      <div
        className="ph-film-text"
        onClick={() => phase === "recording" && setScrolling((on) => !on)}
      >
        <div ref={scroller} className="ph-film-scroll" data-locked={busyCamera}>
          <div className="ph-film-lines" style={{ fontSize: size, gap: size * 0.6 }}>
            {parts.map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
          </div>
        </div>
        <span className="ph-film-mark" aria-hidden="true" />
      </div>

      {count > 0 && (
        <div className="ph-film-count" role="status">
          {count}
        </div>
      )}

      <div className="ph-film-foot">
        {notice === "broken" && <p role="alert">{t("ph.film.record-error")}</p>}
        {tuning && !busyCamera && (
          <div className="ph-film-tune">
            <label>
              {t("prompter.speed")}
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={speed}
                onChange={(e) => tune({ speed: Number(e.target.value) })}
              />
            </label>
            <label>
              {t("prompter.size")}
              <input
                type="range"
                min={20}
                max={48}
                step={1}
                value={size}
                onChange={(e) => tune({ size: Number(e.target.value) })}
              />
            </label>
          </div>
        )}
        <p role="status">
          {phase === "recording"
            ? t("ph.film.pause-hint")
            : phase === "opening"
              ? t("ph.film.opening")
              : phase === "saving"
                ? t("ph.film.saving")
                : t("ph.film.ready-hint")}
        </p>
        <div className="ph-film-bar">
          {phase === "recording" ? (
            <span className="ph-pill ph-film-time">{clock(elapsed)}</span>
          ) : (
            <button
              type="button"
              className="ph-round"
              aria-label={t("common.close")}
              disabled={busyCamera}
              onClick={back}
            >
              <X size={22} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="ph-shutter"
            data-on={phase === "recording" || phase === "countdown"}
            disabled={phase === "opening" || phase === "saving" || !idea}
            aria-label={t(
              phase === "recording"
                ? "ph.film.stop"
                : phase === "countdown"
                  ? "ph.film.cancel"
                  : "ph.film.start"
            )}
            onClick={() => {
              if (phase === "recording") void finish(null);
              else if (phase === "countdown") {
                setCount(0);
                setPhase("ready");
              } else start();
            }}
          >
            <span />
          </button>
          <div className="flex gap-2" data-hidden={busyCamera}>
            <button
              type="button"
              className="ph-round"
              aria-label={t("ph.film.settings")}
              aria-expanded={tuning}
              disabled={busyCamera}
              onClick={() => setTuning((on) => !on)}
            >
              <SlidersHorizontal size={20} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ph-round"
              aria-label={t("ph.film.flip")}
              disabled={busyCamera || phase === "opening"}
              onClick={() => {
                const next = facing === "user" ? "environment" : "user";
                setFacing(next);
                void open(next);
              }}
            >
              <SwitchCamera size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

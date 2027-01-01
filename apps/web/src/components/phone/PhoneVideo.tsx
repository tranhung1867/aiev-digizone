"use client";

/** Một video: đang dựng → xem và duyệt → đã xong. Trạng thái quyết định màn nào hiện. */

import { ArrowLeft, Check, Download, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_LABEL } from "@/app/social/shared";
import { DictateButton } from "@/components/DictateButton";
import { NotifyControl } from "@/components/NotifyControl";
import { DeleteButton } from "@/components/phone/DeleteButton";
import { usePhone, type PhoneVideoItem } from "@/components/phone/context";
import {
  BigButton,
  FullVersionLink,
  Problem,
  Sheet,
  Thumb,
  TopBar,
  videoUrl,
} from "@/components/phone/parts";
import { whenText } from "@/components/phone/slots";
import { Skeleton } from "@/components/Skeleton";
import {
  addReviewNote,
  ApiError,
  deleteProject,
  getSocialAccounts,
  getSocialApproval,
  REVIEW_TEXT_MAX,
  sendReviewNotes,
  startProjectEdit,
} from "@/lib/api";
import { clock } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { videoFileOf } from "@/lib/videoStage";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PhoneVideo({ id }: { id: string }) {
  const { t } = useT();
  const { videos, error, refresh } = usePhone();
  const video = videos?.find((v) => v.id === id);
  // Vừa tạo xong hoặc mở từ thông báo: danh sách đang giữ có thể cũ, hỏi lại rồi mới nói "không có"
  const [checked, setChecked] = useState(false);
  const missing = videos !== null && !video;
  useEffect(() => {
    if (missing) void refresh().then(() => setChecked(true));
  }, [missing, refresh]);

  if (!video) {
    return (
      <>
        <TopBar title={t("ph.all.title")} back="/" />
        <div className="ph-scroll">
          {error ? (
            <Problem title={t("ph.home.load-error")} detail={error} />
          ) : !missing || !checked ? (
            <Skeleton className="h-96 w-full" />
          ) : (
            <p>{t("ph.video.missing")}</p>
          )}
        </div>
      </>
    );
  }
  const { kind } = video.stage;
  if (kind === "building") return <Building video={video} step={video.stage.step} />;
  if (kind === "exporting") return <Exporting video={video} percent={video.stage.percent} />;
  const file = videoFileOf(video, video.stage);
  if ((kind === "review" || kind === "done") && file) return <Review video={video} file={file} />;
  return <Stopped video={video} />;
}

/** Xóa cả project. Server tự chặn khi đang dựng hoặc còn bài chờ giờ đăng. */
function DeleteVideo({ video, blocked }: { video: PhoneVideoItem; blocked?: string }) {
  const { t, tf } = useT();
  const router = useRouter();
  const { refresh, showToast } = usePhone();
  return (
    <DeleteButton
      title={t("ph.delete.video")}
      body={tf(video.output ? "ph.delete.video-body-output" : "ph.delete.video-body", {
        name: video.name,
      })}
      blocked={blocked}
      onDelete={async () => {
        await deleteProject(video.id).catch((e) => {
          const key = e instanceof ApiError ? BLOCKED[e.code] : undefined;
          throw key ? new Error(t(key)) : e;
        });
        showToast(t("ph.delete.video-done"));
        // Rời màn trước rồi mới tải lại danh sách, kẻo nháy câu "không tìm thấy video"
        router.push("/");
        void refresh();
      }}
    />
  );
}

const BLOCKED: Record<string, string> = {
  AGENT_BUSY: "ph.delete.building",
  JOB_RUNNING: "ph.delete.building",
  POST_SCHEDULED: "ph.delete.scheduled",
};

const STEPS = [1, 2, 3, 4, 5] as const;

function Heading({ video, note }: { video: PhoneVideoItem; note: string }) {
  return (
    <div className="flex items-center gap-4">
      <Thumb
        src={videoFileOf(video, video.stage)}
        version={video.lastDraftAt ?? video.updatedAt}
        width={90}
        height={120}
      />
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-xl font-bold">{video.name}</h2>
        <p className="ph-meta">{note}</p>
      </div>
    </div>
  );
}

function PutAway({ children }: { children: string }) {
  const { t } = useT();
  return (
    <div className="ph-note flex flex-col gap-3">
      <div>
        <p className="font-semibold">{t("ph.build.put-away")}</p>
        <p className="ph-meta">{children}</p>
      </div>
      <NotifyControl />
    </div>
  );
}

function HomeFoot() {
  const { t } = useT();
  const router = useRouter();
  return (
    <footer className="ph-foot">
      <BigButton tone="strong" onClick={() => router.push("/")}>
        {t("ph.build.home")}
      </BigButton>
    </footer>
  );
}

function Building({ video, step }: { video: PhoneVideoItem; step: number }) {
  const { t, tf } = useT();
  return (
    <>
      <TopBar
        title={t("ph.build.title")}
        back="/"
        right={<DeleteVideo video={video} blocked={t("ph.delete.building")} />}
      />
      <div className="ph-scroll">
        <Heading video={video} note={tf("ph.build.step-of", { n: step })} />
        <ol>
          {STEPS.map((n) => {
            const done = n < step;
            const now = n === step;
            return (
              <li key={n} className="ph-row cursor-default" aria-current={now ? "step" : undefined}>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    done
                      ? "bg-[var(--success-bg)] text-[var(--success)]"
                      : now
                        ? "bg-[var(--text)] text-[var(--bg)]"
                        : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                  }`}
                >
                  {done ? <Check size={16} strokeWidth={2.5} aria-label={t("ph.build.done")} /> : n}
                </span>
                <span
                  className={`flex-1 ${now ? "font-semibold" : done ? "" : "text-[var(--text-muted)]"}`}
                >
                  {t(`ph.step.${n}`)}
                </span>
                {now && <span className="ph-meta">{t("ph.build.doing")}</span>}
              </li>
            );
          })}
        </ol>
        <PutAway>{t("ph.build.put-away-hint")}</PutAway>
        <FullVersionLink label={t("ph.build.detail")} />
      </div>
      <HomeFoot />
    </>
  );
}

/** Đã duyệt, đang xuất bản hoàn chỉnh (rồi tự đăng nếu lúc duyệt có chọn lịch) */
function Exporting({ video, percent }: { video: PhoneVideoItem; percent: number | null }) {
  const { t, tf, lang } = useT();
  const [plan, setPlan] = useState<{ names: string; at: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([getSocialApproval(video.id), getSocialAccounts()])
      .then(([{ approval }, { accounts }]) => {
        if (!alive || !approval) return;
        const names = new Set(
          accounts
            .filter((a) => approval.accountIds.includes(a.id))
            .map((a) => PLATFORM_LABEL[a.platform])
        );
        setPlan({ names: [...names].join(", "), at: approval.scheduledFor });
      })
      // Chưa nối mạng xã hội thì không có lịch nào để nói
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [video.id]);
  return (
    <>
      <TopBar
        title={t("ph.export.title")}
        back="/"
        right={<DeleteVideo video={video} blocked={t("ph.delete.building")} />}
      />
      <div className="ph-scroll">
        <Heading
          video={video}
          note={percent === null ? t("ph.export.waiting") : `${percent}%`}
        />
        <div className="ph-bar">
          <span style={{ width: `${percent ?? 0}%` }} />
        </div>
        <PutAway>
          {plan
            ? plan.at
              ? tf("ph.export.then-schedule", { where: plan.names, when: whenText(new Date(plan.at), lang) })
              : tf("ph.export.then-post", { where: plan.names })
            : t("ph.export.hint")}
        </PutAway>
      </div>
      <HomeFoot />
    </>
  );
}

/** Chưa giao cho AI, hoặc AI dừng khi chưa ra bản nào */
function Stopped({ video }: { video: PhoneVideoItem }) {
  const { t } = useT();
  const { refresh } = usePhone();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stuck = video.stage.kind !== "idle";

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await startProjectEdit(video.id);
      await refresh();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  return (
    <>
      <TopBar
        title={t(stuck ? "ph.stuck.title" : "ph.idle.title")}
        back="/"
        right={<DeleteVideo video={video} />}
      />
      <div className="ph-scroll">
        <Heading video={video} note={t(stuck ? "ph.stuck.note" : "ph.idle.note")} />
        {error && <Problem title={t("ph.stuck.error")} detail={error} />}
        <FullVersionLink label={stuck ? t("ph.stuck.detail") : undefined} />
      </div>
      <footer className="ph-foot">
        <BigButton tone="primary" busy={busy} onClick={() => void start()}>
          {t(stuck ? "ph.stuck.resume" : "ph.new.build")}
        </BigButton>
      </footer>
    </>
  );
}

function Review({ video, file }: { video: PhoneVideoItem; file: string }) {
  const { t } = useT();
  const router = useRouter();
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [failed, setFailed] = useState(false);
  const [fixing, setFixing] = useState(false);

  const draft = video.stage.kind === "review";
  const problem = "problem" in video.stage ? video.stage.problem : null;
  const url = videoUrl(file, draft ? video.lastDraftAt : video.updatedAt);

  function toggle() {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setFailed(true));
    else el.pause();
  }

  return (
    <div className="ph-player">
      <div className="ph-player-view">
        <video
          ref={ref}
          src={url}
          playsInline
          preload="metadata"
          aria-label={video.name}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            setFailed(false);
            setLength(e.currentTarget.duration || 0);
          }}
          onError={() => setFailed(true)}
        />
        <button
          type="button"
          className="ph-player-play"
          onClick={toggle}
          aria-label={t(playing ? "ph.review.pause" : "ph.review.play")}
        >
          {!playing && !failed && (
            <span>
              <Play size={32} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />
            </span>
          )}
        </button>
        <div className="ph-player-top">
          <Link href="/" className="ph-round" aria-label={t("ph.back")}>
            <ArrowLeft size={22} strokeWidth={2} aria-hidden="true" />
          </Link>
          <span className="flex items-center gap-2">
            <span className="ph-pill">{t(draft ? "ph.review.draft" : "ph.review.final")}</span>
            {!draft && (
              <a href={url} download className="ph-round" aria-label={t("ph.review.download")}>
                <Download size={20} strokeWidth={2} aria-hidden="true" />
              </a>
            )}
            <DeleteVideo video={video} />
          </span>
        </div>
      </div>
      <div className="ph-player-foot">
        {failed && <p role="alert">{t("ph.review.video-error")}</p>}
        {problem && <p role="alert">{t(`ph.review.problem-${problem}`)}</p>}
        <div className="flex items-center gap-3 text-sm">
          <span>{clock(at)}</span>
          <input
            type="range"
            min={0}
            max={length || 1}
            step={0.1}
            value={Math.min(at, length || 1)}
            aria-label={t("ph.review.seek")}
            onChange={(e) => {
              const next = Number(e.target.value);
              setAt(next);
              if (ref.current) ref.current.currentTime = next;
            }}
          />
          <span>{clock(length)}</span>
        </div>
        <div className="flex gap-3">
          <BigButton
            onClick={() => {
              ref.current?.pause();
              setFixing(true);
            }}
          >
            {t("ph.review.fix")}
          </BigButton>
          <BigButton
            tone="primary"
            onClick={() => router.push(`/projects/${encodeURIComponent(video.id)}/post`)}
          >
            {t(draft ? "ph.review.approve" : "ph.post.title")}
          </BigButton>
        </div>
      </div>
      <FixSheet id={video.id} at={at} open={fixing} onClose={() => setFixing(false)} />
    </div>
  );
}

function FixSheet({
  id,
  at,
  open,
  onClose,
}: {
  id: string;
  at: number;
  open: boolean;
  onClose: () => void;
}) {
  const { t, tf } = useT();
  const { refresh, showToast } = usePhone();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Ghi chú đã lưu mà gửi hỏng - bấm lại thì gửi tiếp, không lưu thành hai */
  const saved = useRef<string | null>(null);

  async function send() {
    const note = text.trim();
    if (!note) return;
    setBusy(true);
    setError(null);
    try {
      if (saved.current !== note) {
        await addReviewNote(id, at, note);
        saved.current = note;
      }
      await sendReviewNotes(id);
      saved.current = null;
      setText("");
      showToast(t("ph.fix.sent"));
      onClose();
      await refresh();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "SESSION_BUSY" ? t("ph.fix.busy") : errorText(e)
      );
    }
    setBusy(false);
  }

  return (
    <Sheet
      title={tf("ph.fix.title", { time: clock(at) })}
      open={open}
      onClose={onClose}
      dismissible={!busy}
    >
      <textarea
        className="ph-input"
        rows={3}
        maxLength={REVIEW_TEXT_MAX}
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("ph.fix.placeholder")}
        aria-label={tf("ph.fix.title", { time: clock(at) })}
      />
      <div className="ph-dictate">
        <DictateButton
          label={t("ph.talk")}
          disabled={busy}
          onText={(said) =>
            setText((cur) => [cur.trim(), said].filter(Boolean).join(" ").slice(0, REVIEW_TEXT_MAX))
          }
        />
      </div>
      {error && <Problem title={t("ph.fix.error")} detail={error} />}
      <BigButton tone="primary" busy={busy} disabled={!text.trim()} onClick={() => void send()}>
        {t("ph.fix.send")}
      </BigButton>
    </Sheet>
  );
}

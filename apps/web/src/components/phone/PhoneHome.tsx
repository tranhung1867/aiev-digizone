"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePhone, type PhoneVideoItem } from "@/components/phone/context";
import { ChannelSheet, Problem, Thumb, TopBar, videoUrl } from "@/components/phone/parts";
import { Skeleton } from "@/components/Skeleton";
import { getSocialPosts, type SocialPost } from "@/lib/api";
import { FAVICON } from "@/lib/brand";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { videoFileOf } from "@/lib/videoStage";

const DONE_ON_HOME = 4;

const videoHref = (v: { id: string }) => `/projects/${encodeURIComponent(v.id)}`;

/** Câu mô tả một video trong danh sách - nói việc đang xảy ra, không nói tên job */
export function useStageText(): (v: PhoneVideoItem) => string {
  const { t } = useT();
  return ({ stage, updatedAt }) => {
    switch (stage.kind) {
      case "building":
        return t(`ph.step.${stage.step}-doing`);
      case "review":
        return t("ph.stage.review");
      case "done":
        return formatRelative(updatedAt);
      default:
        return t(`ph.stage.${stage.kind}`);
    }
  };
}

/** Video của kênh đang chọn. Video không thuộc kênh nào vẫn hiện, kẻo mất dấu */
function useChannelVideos(): PhoneVideoItem[] | null {
  const { videos, channel } = usePhone();
  return videos?.filter((v) => !v.channelId || !channel || v.channelId === channel.id) ?? null;
}

export function PhoneHome() {
  const { t, tf } = useT();
  const { channels, channel, videos: all, error, online } = usePhone();
  const [picking, setPicking] = useState(false);
  const videos = useChannelVideos();
  const stageText = useStageText();

  const waiting = videos?.filter((v) => v.stage.kind === "review") ?? [];
  const elsewhere =
    (all?.filter((v) => v.stage.kind === "review").length ?? 0) - waiting.length;
  const busy =
    videos?.filter((v) => ["building", "exporting", "stuck"].includes(v.stage.kind)) ?? [];
  const done = videos?.filter((v) => v.stage.kind === "done") ?? [];
  const canSwitch = (channels?.length ?? 0) > 1;
  const first = waiting[0];

  return (
    <>
      <header className="ph-top justify-between px-5">
        <button
          type="button"
          className="flex h-11 min-w-0 items-center gap-3"
          onClick={() => setPicking(true)}
          disabled={!canSwitch}
          aria-label={canSwitch ? t("ph.channel.pick") : undefined}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={FAVICON} alt="" className="h-9 w-9 shrink-0 object-contain" />
          <span className="truncate text-xl font-bold">{channel?.name ?? "AIEV"}</span>
          {canSwitch && <ChevronDown size={18} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />}
        </button>
        {online !== null && (
          <span className="ph-meta flex shrink-0 items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${online ? "bg-[var(--success)]" : "bg-[var(--danger)]"}`}
            />
            {t(online ? "ph.home.online" : "ph.home.offline")}
          </span>
        )}
      </header>
      <div className="ph-scroll">
        {error && <Problem title={t("ph.home.load-error")} detail={error} />}
        {videos === null ? (
          !error && (
            <>
              <Skeleton className="h-8 w-60" />
              <Skeleton className="h-72 w-full" />
            </>
          )
        ) : (
          <>
            <section className="ph-section">
              <h1 className="ph-h1">
                {waiting.length > 0
                  ? tf("ph.home.waiting", { n: waiting.length })
                  : t("ph.home.nothing")}
              </h1>
              {first ? (
                <HeroCard video={first} />
              ) : (
                <p className="ph-meta">{t("ph.home.nothing-hint")}</p>
              )}
              {waiting.slice(1).map((v) => (
                <VideoRow key={v.id} video={v} text={stageText(v)} />
              ))}
              {elsewhere > 0 && (
                <button
                  type="button"
                  className="ph-link self-start"
                  onClick={() => setPicking(true)}
                >
                  {tf("ph.home.waiting-elsewhere", { n: elsewhere })}
                </button>
              )}
            </section>

            {busy.length > 0 && (
              <section className="ph-section">
                <h2 className="ph-h2">{t("ph.home.building")}</h2>
                {busy.map((v) => (
                  <VideoRow key={v.id} video={v} text={stageText(v)} />
                ))}
              </section>
            )}

            {done.length > 0 && (
              <section className="ph-section">
                <div className="flex items-center justify-between">
                  <h2 className="ph-h2">{t("ph.home.done")}</h2>
                  <Link href="/projects" className="ph-link">
                    {t("ph.home.all")}
                  </Link>
                </div>
                <DoneGrid videos={done.slice(0, DONE_ON_HOME)} />
              </section>
            )}
            {done.length === 0 && videos.length > 0 && (
              <Link href="/projects" className="ph-link self-start">
                {t("ph.home.all")}
              </Link>
            )}
          </>
        )}
      </div>
      <ChannelSheet open={picking} onClose={() => setPicking(false)} />
    </>
  );
}

function HeroCard({ video }: { video: PhoneVideoItem }) {
  const { t } = useT();
  const router = useRouter();
  const file = videoFileOf(video, video.stage);
  return (
    <button type="button" className="ph-hero" onClick={() => router.push(videoHref(video))}>
      {file && (
        <video
          src={`${videoUrl(file, video.lastDraftAt)}#t=0.5`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-hidden="true"
        />
      )}
      <span className="ph-hero-bar">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{video.name}</span>
          <span className="text-sm text-[var(--ph-stage-muted)]">
            {formatRelative(video.lastDraftAt)}
          </span>
        </span>
        <span className="ph-hero-go">{t("ph.home.watch")}</span>
      </span>
    </button>
  );
}

/** Bước 1/5 … 5/5 thành độ dài thanh - khớp năm bước ở màn Đang dựng */
function barOf({ stage }: PhoneVideoItem): number | null {
  if (stage.kind === "building") return stage.step * 20 - 10;
  if (stage.kind === "exporting") return stage.percent ?? 5;
  return null;
}

export function VideoRow({ video, text }: { video: PhoneVideoItem; text: string }) {
  const bar = barOf(video);
  return (
    <Link href={videoHref(video)} className="flex items-center gap-4">
      <Thumb
        src={videoFileOf(video, video.stage)}
        version={video.lastDraftAt ?? video.updatedAt}
        width={54}
        height={72}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="ph-clamp font-medium">{video.name}</span>
        {bar !== null && (
          <span className="ph-bar block">
            <span style={{ width: `${bar}%` }} />
          </span>
        )}
        <span className="ph-meta">{text}</span>
      </span>
    </Link>
  );
}

function DoneGrid({ videos }: { videos: PhoneVideoItem[] }) {
  const { t } = useT();
  /** null = chưa biết (đang hỏi, hoặc chưa nối mạng xã hội) */
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  useEffect(() => {
    let alive = true;
    getSocialPosts()
      .then((r) => alive && setPosts(r.posts))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const posted = (v: PhoneVideoItem) => {
    if (!posts) return formatRelative(v.updatedAt);
    const own = posts.filter((p) => p.projectId === v.id).map((p) => p.status);
    if (own.includes("published") || own.includes("partial")) return t("ph.home.posted");
    if (own.some((s) => ["scheduled", "uploading", "publishing"].includes(s))) {
      return t("ph.home.scheduled");
    }
    return t("ph.home.not-posted");
  };
  return (
    <div className="ph-grid">
      {videos.map((v) => (
        <Link key={v.id} href={videoHref(v)} className="flex min-w-0 flex-col gap-2">
          <Thumb src={v.output} version={v.updatedAt} />
          <span className="ph-clamp text-sm font-medium">{v.name}</span>
          <span className="text-meta text-[var(--text-muted)]">{posted(v)}</span>
        </Link>
      ))}
    </div>
  );
}

/** "Xem tất cả" - mọi kênh, mọi trạng thái */
export function PhoneAllVideos() {
  const { t } = useT();
  const { videos, error } = usePhone();
  const stageText = useStageText();
  return (
    <>
      <TopBar title={t("ph.all.title")} back="/" />
      <div className="ph-scroll">
        {error && <Problem title={t("ph.home.load-error")} detail={error} />}
        {videos === null
          ? !error && <Skeleton className="h-96 w-full" />
          : videos.length === 0
            ? <p className="ph-meta">{t("ph.home.nothing-hint")}</p>
            : videos.map((v) => <VideoRow key={v.id} video={v} text={stageText(v)} />)}
      </div>
    </>
  );
}

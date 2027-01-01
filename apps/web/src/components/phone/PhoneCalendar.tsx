"use client";

/** Lịch đăng: hai tuần tới và một tuần vừa qua, chạm một ngày để xem bài ngày đó. */

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, isInFlight, PLATFORM_LABEL, sameDay } from "@/app/social/shared";
import { usePhone } from "@/components/phone/context";
import { BigButton, FullVersionLink, Problem, Row, Sheet, Thumb } from "@/components/phone/parts";
import { holdsSlot, postTime, whenText } from "@/components/phone/slots";
import { Skeleton } from "@/components/Skeleton";
import {
  cancelSocialPost,
  getSocialPending,
  getSocialPosts,
  getSocialStatus,
  retrySocialPost,
  type SocialPost,
} from "@/lib/api";
import { useT } from "@/lib/i18n";

const PAST_DAYS = 7;
const TOTAL_DAYS = 21;
const INFLIGHT_POLL_MS = 10_000;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const platformsOf = (p: SocialPost) =>
  [...new Set(p.targets.map((x) => PLATFORM_LABEL[x.platform]))].join(", ");

export function PhoneCalendar() {
  const { t, tf, lang } = useT();
  const router = useRouter();
  const { videos } = usePhone();
  const [today] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  });
  const days = useMemo(
    () => Array.from({ length: TOTAL_DAYS }, (_, i) => addDays(today, i - PAST_DAYS)),
    [today]
  );
  const [day, setDay] = useState(today);
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [pending, setPending] = useState<SocialPost[]>([]);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const todayRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const status = await getSocialStatus();
      setConfigured(status.configured);
      const [a, b] = await Promise.all([
        getSocialPosts({
          from: days[0].toISOString(),
          to: addDays(days[days.length - 1], 1).toISOString(),
        }),
        getSocialPending(),
      ]);
      setPosts(a.posts.filter((p) => p.status !== "pending_review" && p.status !== "cancelled"));
      setPending(b.posts);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!posts?.some((p) => isInFlight(p.status))) return;
    const timer = setInterval(load, INFLIGHT_POLL_MS);
    return () => clearInterval(timer);
  }, [posts, load]);
  useEffect(() => {
    // Cuộn riêng dải ngày cho hôm nay nằm đầu, không kéo cả trang theo
    const el = todayRef.current;
    if (el?.parentElement) el.parentElement.scrollLeft = el.offsetLeft - el.parentElement.offsetLeft - 20;
  }, []);

  const locale = lang === "en" ? "en-GB" : "vi-VN";
  const shown = (posts ?? [])
    .filter((p) => sameDay(postTime(p), day))
    .sort((a, b) => postTime(a).getTime() - postTime(b).getTime());
  const open = posts?.find((p) => p.id === openId) ?? null;
  const videoOf = (p: SocialPost) => videos?.find((v) => v.id === p.projectId);
  const nameOf = (p: SocialPost) => videoOf(p)?.name ?? p.title ?? p.projectId;
  const dayName = day.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric" });
  const past = day < today;

  return (
    <>
      <header className="ph-top">
        <h1 className="ph-h1">{t("ph.cal.title")}</h1>
      </header>
      <div className="ph-scroll">
        {error && <Problem title={t("ph.cal.load-error")} detail={error} />}
        {!configured && (
          <div className="ph-note">
            <p>{t("ph.post.not-connected")}</p>
            <FullVersionLink to="/social" label={t("ph.post.connect")} />
          </div>
        )}
        <div className="ph-days" role="group" aria-label={t("ph.cal.title")}>
          {days.map((d) => {
            const has = posts?.some((p) => holdsSlot(p) && sameDay(postTime(p), d)) ?? false;
            const isToday = sameDay(d, today);
            return (
              <button
                key={d.toISOString()}
                ref={isToday ? todayRef : undefined}
                type="button"
                className="ph-day"
                aria-pressed={sameDay(d, day)}
                aria-label={`${d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric" })}${has ? `, ${t("ph.cal.has-post")}` : ""}`}
                onClick={() => setDay(d)}
              >
                <span>{t(`ph.cal.dow.${d.getDay()}`)}</span>
                <b>{d.getDate()}</b>
                {has && <i />}
              </button>
            );
          })}
        </div>

        {pending.length > 0 && (
          <section className="ph-section">
            <h2 className="ph-h2">{tf("ph.cal.pending", { n: pending.length })}</h2>
            <div>
              {pending.map((p) => (
                <Row
                  key={p.id}
                  label={nameOf(p)}
                  hint={p.error ?? platformsOf(p)}
                  onClick={() => router.push(`/projects/${encodeURIComponent(p.projectId)}/post`)}
                />
              ))}
            </div>
          </section>
        )}

        <section className="ph-section">
          <h2 className="ph-h2">
            {sameDay(day, today) ? tf("ph.cal.today", { day: dayName }) : dayName}
          </h2>
          {posts === null ? (
            !error && <Skeleton className="h-24 w-full" />
          ) : shown.length === 0 ? (
            <>
              <p className="ph-meta">{t(past ? "ph.cal.empty-past" : "ph.cal.empty")}</p>
              {!past && (
                <BigButton onClick={() => router.push("/new")}>{t("ph.cal.make")}</BigButton>
              )}
            </>
          ) : (
            shown.map((p) => (
              <button
                key={p.id}
                type="button"
                className="flex items-center gap-4 text-left"
                onClick={() => setOpenId(p.id)}
              >
                <Thumb src={p.outputRel} width={66} height={88} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="ph-h2">
                    {postTime(p).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <span className="ph-clamp">{nameOf(p)}</span>
                  <span className={`ph-meta ${p.error ? "text-[var(--danger)]" : ""}`}>
                    {platformsOf(p)} · {t(`social.status.${p.status}`)}
                  </span>
                </span>
              </button>
            ))
          )}
        </section>
      </div>
      {open && (
        <PostSheet
          post={open}
          name={nameOf(open)}
          when={whenText(postTime(open), lang)}
          hasVideo={videoOf(open) !== undefined}
          onClose={() => setOpenId(null)}
          onChanged={load}
        />
      )}
    </>
  );
}

function PostSheet({
  post,
  name,
  when,
  hasVideo,
  onClose,
  onChanged,
}: {
  post: SocialPost;
  name: string;
  when: string;
  hasVideo: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canCancel = post.status === "scheduled" || post.status === "uploading";
  const canRetry = post.status === "failed" || post.status === "partial";

  async function act(fn: (id: string) => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn(post.id);
      await onChanged();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Sheet title={name} open onClose={onClose} dismissible={!busy}>
      <p className="ph-meta">
        {when} · {t(`social.status.${post.status}`)}
      </p>
      {(error ?? post.error) && (
        <Problem title={t("ph.cal.post-error")} detail={error ?? post.error} />
      )}
      <ul>
        {post.targets.map((x) => (
          <li key={x.accountId} className="ph-row cursor-default">
            <span className="min-w-0 flex-1 truncate">
              {PLATFORM_LABEL[x.platform]} {x.label}
            </span>
            {x.url && (
              <a href={x.url} target="_blank" rel="noreferrer" className="ph-link">
                {t("social.calendar.open")}
                <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
      </ul>
      {post.caption && <p className="ph-meta whitespace-pre-line">{post.caption}</p>}
      {hasVideo && (
        <Link
          href={`/projects/${encodeURIComponent(post.projectId)}`}
          className="ph-btn"
          data-tone="strong"
        >
          {t("ph.cal.open-video")}
        </Link>
      )}
      {canRetry && (
        <BigButton tone="primary" busy={busy} onClick={() => void act(retrySocialPost)}>
          {t("social.calendar.retry")}
        </BigButton>
      )}
      {canCancel && (
        <BigButton
          busy={busy}
          onClick={() => {
            if (window.confirm(t("social.calendar.cancel-confirm"))) void act(cancelSocialPost);
          }}
        >
          {t("ph.cal.cancel")}
        </BigButton>
      )}
    </Sheet>
  );
}

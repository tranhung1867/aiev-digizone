"use client";

import { ChevronLeft, ChevronRight, ExternalLink, RefreshCw, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import {
  cancelSocialPost,
  retrySocialPost,
  syncSocialPost,
  type ProjectSummary,
  type SocialPost,
} from "@/lib/api";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { IconButton } from "@/components/IconButton";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, SocialStatusBadge, addDays, errorText, sameDay } from "./shared";

function postTime(p: SocialPost): Date {
  return new Date(p.scheduledFor ?? p.createdAt);
}

/** Lịch tuần: 7 cột Thứ Hai → Chủ nhật, mỗi bài một thẻ nhỏ kèm thao tác */
export function CalendarCard({
  weekStart,
  posts,
  projects,
  onWeekChange,
  onChanged,
}: {
  weekStart: Date;
  posts: SocialPost[];
  projects: ProjectSummary[];
  onWeekChange: (next: Date) => void;
  onChanged: () => void;
}) {
  const { t, tf, lang } = useT();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = new Date();
  const locale = lang === "en" ? "en-GB" : "vi-VN";
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? id;

  async function act(id: string, fn: (id: string) => Promise<unknown>, confirmKey?: string) {
    if (busyId) return;
    if (confirmKey && !window.confirm(t(confirmKey))) return;
    setBusyId(id);
    setError(null);
    try {
      await fn(id);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  const range = `${days[0].toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })} - ${days[6].toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" })}`;

  return (
    <Card
      title={tf("social.calendar.title", { n: posts.length })}
      actions={
        <div className="flex items-center gap-1">
          <IconButton label={t("social.calendar.prev")} onClick={() => onWeekChange(addDays(weekStart, -7))}>
            <ChevronLeft size={16} strokeWidth={2} />
          </IconButton>
          <span className="min-w-36 text-center text-sm">{range}</span>
          <IconButton label={t("social.calendar.next")} onClick={() => onWeekChange(addDays(weekStart, 7))}>
            <ChevronRight size={16} strokeWidth={2} />
          </IconButton>
          <Button small variant="secondary" onClick={() => onWeekChange(today)}>
            {t("social.calendar.today")}
          </Button>
        </div>
      }
    >
      {error && <ErrorBanner message={error} />}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
        {days.map((d) => {
          const dayPosts = posts
            .filter((p) => sameDay(postTime(p), d))
            .sort((a, b) => postTime(a).getTime() - postTime(b).getTime());
          const isToday = sameDay(d, today);
          return (
            <div
              key={d.toISOString()}
              className={`flex min-h-32 flex-col gap-2 rounded-lg border p-2 ${
                isToday ? "border-[var(--primary)]" : "border-[var(--border)]"
              }`}
            >
              <p className="text-meta font-medium text-[var(--text-muted)]">
                {d.toLocaleDateString(locale, { weekday: "short", day: "2-digit", month: "2-digit" })}
              </p>
              {dayPosts.map((p) => (
                <div key={p.id} className="flex flex-col gap-1 rounded-md bg-[var(--bg-subtle)] p-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-meta font-semibold">
                      {postTime(p).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <SocialStatusBadge status={p.status} />
                  </div>
                  <p className="line-clamp-2 text-meta" title={nameOf(p.projectId)}>
                    {nameOf(p.projectId)}
                  </p>
                  <ul className="flex flex-col gap-1">
                    {p.targets.map((tg) => (
                      <li key={tg.accountId} className="flex items-center gap-1 text-meta text-[var(--text-muted)]">
                        <span className="truncate">
                          {PLATFORM_LABEL[tg.platform]} {tg.label}
                        </span>
                        {tg.url && (
                          <a href={tg.url} target="_blank" rel="noreferrer" className="shrink-0 text-[var(--primary)]" aria-label={t("social.calendar.open")}>
                            <ExternalLink size={12} strokeWidth={2} />
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                  {p.error && <p className="line-clamp-3 text-meta text-[var(--danger)]" title={p.error}>{p.error}</p>}
                  <div className="flex gap-1">
                    {p.remoteId && (p.status === "scheduled" || p.status === "publishing") && (
                      <IconButton size="sm" label={t("social.calendar.sync")} disabled={busyId === p.id} onClick={() => act(p.id, syncSocialPost)}>
                        <RefreshCw size={13} strokeWidth={2} />
                      </IconButton>
                    )}
                    {(p.status === "failed" || p.status === "partial") && (
                      <IconButton size="sm" label={t("social.calendar.retry")} disabled={busyId === p.id} onClick={() => act(p.id, retrySocialPost)}>
                        <RotateCcw size={13} strokeWidth={2} />
                      </IconButton>
                    )}
                    {(p.status === "scheduled" || p.status === "uploading" || p.status === "failed") && (
                      <IconButton size="sm"
                        label={t("social.calendar.cancel")}
                        disabled={busyId === p.id}
                        onClick={() => act(p.id, cancelSocialPost, "social.calendar.cancel-confirm")}
                      >
                        <X size={13} strokeWidth={2} />
                      </IconButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

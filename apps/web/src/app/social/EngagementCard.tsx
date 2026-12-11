"use client";

import { ExternalLink, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  getSocialComments,
  hideSocialComment,
  markSocialCommentDone,
  recategorizeSocialComment,
  replySocialComment,
  type CommentCategory,
  type SocialComment,
} from "@/lib/api";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, errorText } from "./shared";

export const CATEGORIES: CommentCategory[] = ["complaint", "lead", "question", "toxic", "spam", "positive", "other"];

const CAT_TONE: Record<CommentCategory, BadgeTone> = {
  complaint: "danger",
  lead: "success",
  question: "muted",
  toxic: "danger",
  spam: "muted",
  positive: "success",
  other: "muted",
};

export function CategoryBadge({ category }: { category: CommentCategory }) {
  const { t } = useT();
  return <Badge tone={CAT_TONE[category]} label={t(`social.cat.${category}`)} />;
}

type StatusFilter = "new" | "replied" | "done" | "hidden" | "all";

function CommentItem({ c, onChanged }: { c: SocialComment; onChanged: () => void }) {
  const { t, lang } = useT();
  const [reply, setReply] = useState(c.suggestedReply ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locale = lang === "en" ? "en-GB" : "vi-VN";

  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const canHideCat = c.category === "toxic" || c.category === "spam";

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center gap-2 text-meta">
        <CategoryBadge category={c.category} />
        <span className="font-semibold">{c.authorName || t("social.eng.anonymous")}</span>
        <span className="text-[var(--text-muted)]">
          {PLATFORM_LABEL[c.platform] ?? c.platform}
          {c.createdTime ? ` · ${new Date(c.createdTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}` : ""}
        </span>
        {c.postTitle && <span className="truncate text-[var(--text-muted)]">· {c.postTitle}</span>}
        {c.url && (
          <a href={c.url} target="_blank" rel="noreferrer" className="text-[var(--primary)]" aria-label={t("social.calendar.open")}>
            <ExternalLink size={12} strokeWidth={2} />
          </a>
        )}
      </div>
      <p className="text-sm whitespace-pre-wrap">{c.message}</p>
      <p className="text-meta text-[var(--text-muted)]">
        {c.classifiedBy === "ai" ? "AI" : t("social.eng.rule")}: {c.reason} ({Math.round(c.confidence * 100)}%)
      </p>
      {error && <ErrorBanner message={error} />}
      {c.status === "replied" && c.replyText && (
        <p className="rounded-md bg-[var(--bg-subtle)] p-2 text-meta">↳ {c.replyText}</p>
      )}
      {c.status !== "replied" && c.canReply && !c.isHidden && (
        <textarea
          className="input"
          rows={2}
          value={reply}
          placeholder={t("social.eng.reply-placeholder")}
          aria-label={t("social.eng.reply-placeholder")}
          onChange={(e) => setReply(e.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {c.status !== "replied" && c.canReply && !c.isHidden && (
          <>
            <Button small disabled={busy || !reply.trim()} onClick={() => run(() => replySocialComment(c.key, reply))}>
              {t("social.eng.reply")}
            </Button>
            <Button
              small
              variant="secondary"
              disabled={busy || !reply.trim()}
              onClick={() => run(() => replySocialComment(c.key, reply, true))}
            >
              {t("social.eng.private")}
            </Button>
          </>
        )}
        {c.canHide && (c.isHidden || canHideCat) && (
          <Button small variant={c.isHidden ? "secondary" : "destructive"} disabled={busy} onClick={() => run(() => hideSocialComment(c.key, !c.isHidden))}>
            {c.isHidden ? t("social.eng.unhide") : t("social.eng.hide")}
          </Button>
        )}
        {c.status === "new" && (
          <Button small variant="secondary" disabled={busy} onClick={() => run(() => markSocialCommentDone(c.key))}>
            {t("social.eng.done")}
          </Button>
        )}
        <select
          className="input w-auto"
          value={c.category}
          disabled={busy}
          aria-label={t("social.eng.recategorize")}
          onChange={(e) => run(() => recategorizeSocialComment(c.key, e.target.value as CommentCategory))}
        >
          {CATEGORIES.map((k) => (
            <option key={k} value={k}>
              {t(`social.cat.${k}`)}
            </option>
          ))}
        </select>
      </div>
    </li>
  );
}

/** Hàng đợi bình luận: khiếu nại và khách tiềm năng lên đầu, AI gợi ý sẵn câu trả lời */
export function EngagementCard() {
  const { t, tf } = useT();
  const [status, setStatus] = useState<StatusFilter>("new");
  const [category, setCategory] = useState<CommentCategory | "all">("all");
  const [comments, setComments] = useState<SocialComment[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getSocialComments({ status, category });
      setComments(r.comments);
      setCounts(r.counts);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [status, category]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <Card
      title={tf("social.eng.title", { n: counts.total ?? 0 })}
      actions={
        <Segmented
          label={t("social.eng.status-filter")}
          value={status}
          onChange={setStatus}
          options={(["new", "replied", "done", "hidden", "all"] as StatusFilter[]).map((v) => ({
            value: v,
            label: t(`social.eng.status.${v}`),
          }))}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label={t("social.eng.cat-filter")}
          value={category}
          onChange={setCategory}
          options={[
            { value: "all" as const, label: t("social.eng.all") },
            ...CATEGORIES.map((k) => ({
              value: k,
              label: counts[k] ? `${t(`social.cat.${k}`)} (${counts[k]})` : t(`social.cat.${k}`),
            })),
          ]}
        />
        <p className="text-meta text-[var(--text-muted)]">{t("social.eng.note")}</p>
        {error && <ErrorBanner message={error} />}
        {comments && comments.length === 0 && (
          <EmptyState icon={MessageCircle} title={t("social.eng.empty-title")} description={t("social.eng.empty")} />
        )}
        {comments && comments.length > 0 && (
          <ul className="flex flex-col gap-2">
            {comments.map((c) => (
              <CommentItem key={`${c.key}-${c.status}-${c.category}`} c={c} onChanged={load} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

"use client";

import { CalendarClock, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { getSocialPosts, getSocialStatus, type SocialPost } from "@/lib/api";
import { Card } from "@/components/Card";
import { LinkButton } from "@/components/LinkButton";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, SocialStatusBadge } from "@/app/social/shared";

/**
 * Lối tắt từ trang dự án sang biểu mẫu đăng / lên lịch (trang /social chọn
 * sẵn video này), kèm danh sách các lần đăng của chính video này.
 * Chưa kết nối nhà cung cấp thì không hiện gì: trang dự án không bị rối.
 */
export function ProjectSocialCard({ projectId, hasOutput }: { projectId: string; hasOutput: boolean }) {
  const { t, lang } = useT();
  const [configured, setConfigured] = useState(false);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const locale = lang === "en" ? "en-GB" : "vi-VN";

  useEffect(() => {
    let alive = true;
    getSocialStatus()
      .then(async (s) => {
        if (!alive) return;
        setConfigured(s.configured);
        if (!s.configured) return;
        const r = await getSocialPosts({ projectId });
        if (alive) setPosts(r.posts);
      })
      .catch(() => alive && setConfigured(false));
    return () => {
      alive = false;
    };
  }, [projectId]);

  if (!configured) return null;

  const href = `/social?project=${encodeURIComponent(projectId)}#social-compose`;

  return (
    <Card
      title={t("social.project.title")}
      actions={
        hasOutput ? (
          <LinkButton small variant="primary" href={href}>
            <CalendarClock size={14} strokeWidth={2} />
            {t("social.project.post")}
          </LinkButton>
        ) : undefined
      }
    >
      {!hasOutput && <p className="text-sm text-[var(--text-muted)]">{t("social.project.no-output")}</p>}
      {hasOutput && posts.length === 0 && (
        <p className="text-sm text-[var(--text-muted)]">{t("social.project.none")}</p>
      )}
      {posts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {[...posts].reverse().map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 text-meta">
              <SocialStatusBadge status={p.status} />
              <span className="font-medium">
                {new Date(p.scheduledFor ?? p.createdAt).toLocaleString(locale, {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </span>
              {p.targets.map((tg) => (
                <span key={tg.accountId} className="flex items-center gap-1 text-[var(--text-muted)]">
                  {PLATFORM_LABEL[tg.platform]}
                  {tg.url && (
                    <a href={tg.url} target="_blank" rel="noreferrer" className="text-[var(--primary)]" aria-label={t("social.calendar.open")}>
                      <ExternalLink size={12} strokeWidth={2} />
                    </a>
                  )}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

"use client";

import { CalendarClock, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getSocialAccounts,
  getSocialPlan,
  getSocialPosts,
  getSocialStatus,
  saveSocialPlan,
  type SocialAccount,
  type SocialPlan,
  type SocialPost,
  type TiktokPrivacy,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { CheckboxField, Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, SocialStatusBadge, errorText, toLocalInput, useTiktokPrivacyOptions } from "@/app/social/shared";

/**
 * Đăng mạng xã hội từ trang dự án:
 * - Kế hoạch đăng: chọn sẵn kênh + giờ. Render Final xong, AIEV tự soạn caption
 *   và tạo bài "Chờ duyệt" - CHƯA đăng. Người dùng duyệt ở trang Mạng xã hội.
 * - Lối tắt sang biểu mẫu đăng tay, kèm danh sách các lần đăng của video này.
 * Chưa kết nối nhà cung cấp thì không hiện gì.
 */
export function ProjectSocialCard({
  projectId,
  hasOutput,
  finishMode,
}: {
  projectId: string;
  hasOutput: boolean;
  finishMode: "draft" | "final";
}) {
  const { t, lang } = useT();
  const [configured, setConfigured] = useState(false);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [plan, setPlan] = useState<SocialPlan | null>(null);
  const [whenMode, setWhenMode] = useState<"review" | "at">("review");
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 24 * 3600_000)));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locale = lang === "en" ? "en-GB" : "vi-VN";

  useEffect(() => {
    let alive = true;
    getSocialStatus()
      .then(async (s) => {
        if (!alive) return;
        setConfigured(s.configured);
        if (!s.configured) return;
        const [r, a, p] = await Promise.all([
          getSocialPosts({ projectId }),
          getSocialAccounts().catch(() => ({ accounts: [] as SocialAccount[] })),
          getSocialPlan(projectId),
        ]);
        if (!alive) return;
        setPosts(r.posts);
        setAccounts(a.accounts.filter((x) => x.active));
        setPlan(p.plan);
        if (p.plan.scheduledFor) {
          setWhenMode("at");
          setWhen(toLocalInput(new Date(p.plan.scheduledFor)));
        }
      })
      .catch(() => alive && setConfigured(false));
    return () => {
      alive = false;
    };
  }, [projectId]);

  const ttIds = accounts
    .filter((a) => a.platform === "tiktok" && plan?.accountIds.includes(a.id))
    .map((a) => a.id);
  const { options: ttOptions, onlyPublic } = useTiktokPrivacyOptions(ttIds);
  // Lựa chọn cũ không còn hợp lệ với tài khoản này (vd Business) → bỏ chọn để người dùng chọn lại
  useEffect(() => {
    if (plan?.tiktok.privacyLevel && !ttOptions.includes(plan.tiktok.privacyLevel as TiktokPrivacy)) {
      setPlan((cur) => (cur ? { ...cur, tiktok: { ...cur.tiktok, privacyLevel: "" } } : cur));
    }
  }, [ttOptions, plan?.tiktok.privacyLevel]);

  if (!configured) return null;

  const href = `/social?project=${encodeURIComponent(projectId)}#social-compose`;
  const pending = posts.filter((p) => p.status === "pending_review");
  const history = posts.filter((p) => p.status !== "pending_review");
  const chosen = accounts.filter((a) => plan?.accountIds.includes(a.id));
  const hasTiktok = chosen.some((a) => a.platform === "tiktok");
  const hasYoutube = chosen.some((a) => a.platform === "youtube");

  function patch(p: Partial<SocialPlan>) {
    setPlan((cur) => (cur ? { ...cur, ...p } : cur));
    setSaved(false);
  }

  function toggleAccount(id: string) {
    if (!plan) return;
    const ids = plan.accountIds.includes(id) ? plan.accountIds.filter((x) => x !== id) : [...plan.accountIds, id];
    patch({ accountIds: ids });
  }

  async function save() {
    if (!plan || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = { ...plan, scheduledFor: whenMode === "at" ? new Date(when).toISOString() : null };
      setPlan((await saveSocialPlan(projectId, body)).plan);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title={t("social.project.title")}
      actions={
        hasOutput ? (
          <LinkButton small href={href}>
            <CalendarClock size={14} strokeWidth={2} />
            {t("social.project.post")}
          </LinkButton>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        {pending.length > 0 && (
          <Banner
            tone="success"
            message={t("social.plan.pending")}
            actions={
              <LinkButton small variant="primary" href="/social#social-review">
                {t("social.plan.review")}
              </LinkButton>
            }
          />
        )}

        {plan && (
          <div className="flex flex-col gap-4">
            <CheckboxField
              id={`plan-on-${projectId}`}
              label={t("social.plan.enable")}
              hint={t("social.plan.enable-hint")}
              checked={plan.enabled}
              onChange={(v) => patch({ enabled: v })}
            />
            {plan.enabled && finishMode === "draft" && <Banner tone="muted" message={t("social.plan.draft-mode")} />}
            {plan.enabled && (
              <>
                <Field label={t("social.compose.accounts")}>
                  <div className="flex flex-wrap gap-2">
                    {accounts.map((a) => {
                      const on = plan.accountIds.includes(a.id);
                      return (
                        <Button key={a.id} small variant={on ? "primary" : "secondary"} onClick={() => toggleAccount(a.id)}>
                          {PLATFORM_LABEL[a.platform]} · {a.username ? `@${a.username}` : a.displayName}
                        </Button>
                      );
                    })}
                  </div>
                </Field>
                <Field label={t("social.compose.when")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Segmented
                      label={t("social.compose.when")}
                      value={whenMode}
                      onChange={(v) => {
                        setWhenMode(v);
                        setSaved(false);
                      }}
                      options={[
                        { value: "review", label: t("social.plan.when-review") },
                        { value: "at", label: t("social.plan.when-at") },
                      ]}
                    />
                    {whenMode === "at" && (
                      <input
                        type="datetime-local"
                        className="input w-auto"
                        aria-label={t("social.compose.when")}
                        value={when}
                        onChange={(e) => {
                          setWhen(e.target.value);
                          setSaved(false);
                        }}
                      />
                    )}
                  </div>
                </Field>
                {hasTiktok && (
                  <Field label={t("social.tiktok.privacy")} htmlFor={`plan-tt-${projectId}`} hint={t("social.plan.tiktok-hint")}>
                    <select
                      id={`plan-tt-${projectId}`}
                      className="input"
                      value={plan.tiktok.privacyLevel}
                      onChange={(e) => patch({ tiktok: { ...plan.tiktok, privacyLevel: e.target.value } })}
                    >
                      <option value="">{t("social.tiktok.privacy-pick")}</option>
                      {ttOptions.map((p) => (
                        <option key={p} value={p}>
                          {t(`social.tiktok.privacy.${p}`)}
                        </option>
                      ))}
                    </select>
                    {onlyPublic && <p className="text-meta text-[var(--text-muted)]">{t("social.tiktok.only-public")}</p>}
                  </Field>
                )}
                {hasYoutube && (
                  <Field label={t("social.compose.yt-visibility")}>
                    <Segmented
                      label={t("social.compose.yt-visibility")}
                      value={plan.youtubeVisibility}
                      onChange={(v) => patch({ youtubeVisibility: v })}
                      options={(["public", "unlisted", "private"] as const).map((v) => ({ value: v, label: t(`social.yt.${v}`) }))}
                    />
                  </Field>
                )}
              </>
            )}
            {error && <ErrorBanner message={error} />}
            <div className="flex items-center gap-2">
              <Button small onClick={save} disabled={busy}>
                {t("social.plan.save")}
              </Button>
              {saved && <span className="text-meta text-[var(--text-muted)]">{t("social.bouncer.saved")}</span>}
            </div>
          </div>
        )}

        {history.length > 0 && (
          <ul className="flex flex-col gap-2 border-t border-[var(--border)] pt-4">
            {[...history].reverse().map((p) => (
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
      </div>
    </Card>
  );
}

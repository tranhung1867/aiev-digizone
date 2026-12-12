"use client";

import { useEffect, useState } from "react";
import {
  approveSocialPost,
  mediaUrl,
  rejectSocialPost,
  type ProjectSummary,
  type SocialPost,
  type TiktokPrivacy,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { CheckboxField, Field } from "@/components/Field";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, errorText, toLocalInput, useTiktokPrivacyOptions } from "./shared";

/** Một bài chờ duyệt: xem video, sửa nội dung, duyệt là đăng */
function PendingItem({ post, projectName, onDone }: { post: SocialPost; projectName: string; onDone: () => void }) {
  const { t, tf } = useT();
  const tk0 = post.options?.tiktok;
  const hasTiktok = post.targets.some((x) => x.platform === "tiktok");
  const { options: ttOptions, onlyPublic } = useTiktokPrivacyOptions(
    post.targets.filter((x) => x.platform === "tiktok").map((x) => x.accountId),
  );
  const hasYoutube = post.targets.some((x) => x.platform === "youtube");
  const [title, setTitle] = useState(post.title);
  const [caption, setCaption] = useState(post.caption);
  const [hashtags, setHashtags] = useState(post.hashtags.join(" "));
  const future = post.scheduledFor && Date.parse(post.scheduledFor) > Date.now() + 5 * 60_000;
  const [mode, setMode] = useState<"now" | "schedule">(future ? "schedule" : "now");
  const [when, setWhen] = useState(
    toLocalInput(future ? new Date(post.scheduledFor!) : new Date(Date.now() + 60 * 60_000)),
  );
  const [privacy, setPrivacy] = useState(tk0?.privacyLevel ?? "");
  const [draft, setDraft] = useState(tk0?.draft ?? false);
  const [consent, setConsent] = useState(false);
  // Kế hoạch lưu "Chỉ mình tôi" mà tài khoản là Business → bỏ chọn để chọn lại
  useEffect(() => {
    if (privacy && !ttOptions.includes(privacy as TiktokPrivacy)) setPrivacy("");
  }, [ttOptions, privacy]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const canApprove =
    !busy &&
    (caption.trim() || title.trim()) &&
    (!hasYoutube || title.trim()) &&
    (!hasTiktok || (consent && (draft || privacy))) &&
    (mode === "now" || !!when);

  const missing: string[] = [];
  if (!caption.trim() && !title.trim()) missing.push(t("social.compose.need.caption"));
  if (hasYoutube && !title.trim()) missing.push(t("social.compose.need.yt-title"));
  if (hasTiktok && !draft && !privacy) missing.push(t("social.compose.need.tt-privacy"));
  if (hasTiktok && !consent) missing.push(t("social.compose.need.tt-consent"));
  if (mode === "schedule" && !when) missing.push(t("social.compose.need.time"));

  async function approve() {
    if (!canApprove) return;
    setBusy(true);
    setError(null);
    try {
      await approveSocialPost(post.id, {
        title,
        caption,
        hashtags: hashtags.split(/[\s,]+/).filter(Boolean),
        scheduledFor: mode === "schedule" ? new Date(when).toISOString() : null,
        tiktok: hasTiktok
          ? {
              privacyLevel: privacy,
              allowComment: tk0?.allowComment ?? true,
              allowDuet: tk0?.allowDuet ?? false,
              allowStitch: tk0?.allowStitch ?? false,
              draft,
              consent,
            }
          : undefined,
      });
      setDone(mode === "schedule" ? t("social.compose.done-scheduled") : t("social.compose.done-now"));
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (busy || !window.confirm(t("social.review.reject-confirm"))) return;
    setBusy(true);
    try {
      await rejectSocialPost(post.id);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) return <Banner tone="success" message={done} />;

  return (
    <li className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border)] p-4 md:grid-cols-[minmax(0,240px)_1fr]">
      <video
        src={mediaUrl(post.outputRel)}
        controls
        playsInline
        preload="metadata"
        className="max-h-[480px] w-full rounded-md bg-black"
      />
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">{projectName}</p>
          <p className="text-meta text-[var(--text-muted)]">
            {post.targets.map((x) => `${PLATFORM_LABEL[x.platform]} ${x.label}`).join(" · ")}
          </p>
        </div>
        {post.error && <Banner tone="muted" message={post.error} />}
        {error && <ErrorBanner message={error} />}
        <Field label={t("social.compose.video-title")} htmlFor={`rv-title-${post.id}`}>
          <input id={`rv-title-${post.id}`} className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("social.compose.caption")} htmlFor={`rv-cap-${post.id}`}>
          <textarea id={`rv-cap-${post.id}`} className="input" rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </Field>
        <Field label={t("social.compose.hashtags")} htmlFor={`rv-tags-${post.id}`}>
          <input id={`rv-tags-${post.id}`} className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
        </Field>
        <Field label={t("social.compose.when")}>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label={t("social.compose.when")}
              value={mode}
              onChange={setMode}
              options={[
                { value: "now", label: t("social.review.now") },
                { value: "schedule", label: t("social.compose.schedule") },
              ]}
            />
            {mode === "schedule" && (
              <input
                type="datetime-local"
                className="input w-auto"
                aria-label={t("social.compose.when")}
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
            )}
          </div>
        </Field>
        {hasTiktok && (
          <div className="flex flex-col gap-2 rounded-md bg-[var(--bg-subtle)] p-3">
            <p className="text-sm font-semibold">{t("social.tiktok.title")}</p>
            <CheckboxField id={`rv-draft-${post.id}`} label={t("social.tiktok.draft")} checked={draft} onChange={setDraft} />
            {!draft && (
              <select
                className="input"
                value={privacy}
                aria-label={t("social.tiktok.privacy")}
                onChange={(e) => setPrivacy(e.target.value)}
              >
                <option value="">{t("social.tiktok.privacy-pick")}</option>
                {ttOptions.map((p) => (
                  <option key={p} value={p}>
                    {t(`social.tiktok.privacy.${p}`)}
                  </option>
                ))}
              </select>
            )}
            {!draft && onlyPublic && <p className="text-meta text-[var(--text-muted)]">{t("social.tiktok.only-public")}</p>}
            <CheckboxField id={`rv-consent-${post.id}`} label={t("social.tiktok.consent")} checked={consent} onChange={setConsent} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={approve} disabled={!canApprove}>
            {t("social.review.approve")}
          </Button>
          <Button variant="secondary" onClick={reject} disabled={busy}>
            {t("social.review.reject")}
          </Button>
        </div>
        {!busy && missing.length > 0 && (
          <p className="text-meta text-[var(--text-muted)]">{tf("social.compose.need", { items: missing.join(", ") })}</p>
        )}
      </div>
    </li>
  );
}

/** Bài AIEV tự tạo sau khi render Final - chưa gửi đi đâu cho tới khi được duyệt */
export function ReviewCard({
  posts,
  projects,
  onChanged,
}: {
  posts: SocialPost[];
  projects: ProjectSummary[];
  onChanged: () => void;
}) {
  const { tf, t } = useT();
  if (posts.length === 0) return null;
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
  return (
    <div id="social-review" className="scroll-mt-4">
      <Card title={tf("social.review.title", { n: posts.length })}>
        <div className="flex flex-col gap-4">
          <p className="text-meta text-[var(--text-muted)]">{t("social.review.note")}</p>
          <ul className="flex flex-col gap-4">
            {posts.map((p) => (
              <PendingItem key={p.id} post={p} projectName={nameOf(p.projectId)} onDone={onChanged} />
            ))}
          </ul>
        </div>
      </Card>
    </div>
  );
}

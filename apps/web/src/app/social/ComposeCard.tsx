"use client";

import { Send, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  createSocialPost,
  getPublishPack,
  type ProjectSummary,
  type PublishPack,
  type SocialAccount,
  type SocialPlatform,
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

/** Thứ tự ưu tiên khi lấy caption từ Gói xuất bản cho nhóm nền tảng đã chọn */
const PACK_PRIORITY: SocialPlatform[] = ["tiktok", "instagram", "facebook", "youtube"];

/**
 * Biểu mẫu đăng video final của một project lên các tài khoản đã chọn - ngay
 * hoặc theo lịch. Caption lấy được từ Gói xuất bản (AI soạn sẵn ở trang project).
 */
export function ComposeCard({
  projects,
  accounts,
  initialProjectId,
  onPosted,
}: {
  projects: ProjectSummary[];
  accounts: SocialAccount[];
  initialProjectId: string | null;
  onPosted: () => void;
}) {
  const { t, tf } = useT();
  const ready = useMemo(() => projects.filter((p) => !!p.output), [projects]);

  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [mode, setMode] = useState<"now" | "schedule">("schedule");
  const [when, setWhen] = useState(() => toLocalInput(new Date(Date.now() + 2 * 3600_000)));

  const [ttPrivacy, setTtPrivacy] = useState<TiktokPrivacy | "">("");
  const [ttComment, setTtComment] = useState(false);
  const [ttDuet, setTtDuet] = useState(false);
  const [ttStitch, setTtStitch] = useState(false);
  const [ttDraft, setTtDraft] = useState(false);
  const [ttConsent, setTtConsent] = useState(false);
  const [ytVisibility, setYtVisibility] = useState<"public" | "unlisted" | "private">("public");

  const [pack, setPack] = useState<PublishPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (initialProjectId) setProjectId(initialProjectId);
  }, [initialProjectId]);

  // Đổi project → tải Gói xuất bản của nó (nếu đã soạn)
  useEffect(() => {
    setPack(null);
    if (!projectId) return;
    let alive = true;
    getPublishPack(projectId)
      .then((r) => alive && setPack(r.pack))
      .catch(() => alive && setPack(null));
    return () => {
      alive = false;
    };
  }, [projectId]);

  // Mở từ trang dự án: tự điền tiêu đề / caption / hashtag từ Gói xuất bản một lần,
  // chỉ khi các ô còn trống (không đè lên chữ người dùng đã gõ)
  const [autoFilled, setAutoFilled] = useState(false);
  useEffect(() => {
    if (autoFilled || !pack || !initialProjectId || projectId !== initialProjectId) return;
    if (title.trim() || caption.trim() || hashtags.trim()) return;
    setAutoFilled(true);
    fillFromPack();
    // fillFromPack đọc state hiện tại - chỉ cần chạy lại khi pack về
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack]);

  const chosen = accounts.filter((a) => accountIds.includes(a.id));
  const hasTiktok = chosen.some((a) => a.platform === "tiktok");
  const { options: ttOptions, onlyPublic, caps: ttCaps } = useTiktokPrivacyOptions(
    chosen.filter((a) => a.platform === "tiktok").map((a) => a.id),
  );
  useEffect(() => {
    if (ttPrivacy && !ttOptions.includes(ttPrivacy)) setTtPrivacy("");
  }, [ttOptions, ttPrivacy]);
  // Tài khoản tắt Duet/Stitch/bình luận → bỏ tick, TikTok từ chối nếu vẫn bật
  useEffect(() => {
    if (!ttCaps.comment) setTtComment(false);
    if (!ttCaps.duet) setTtDuet(false);
    if (!ttCaps.stitch) setTtStitch(false);
  }, [ttCaps]);
  const hasYoutube = chosen.some((a) => a.platform === "youtube");

  function toggleAccount(id: string) {
    setAccountIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function fillFromPack() {
    if (!pack) return;
    const platforms = chosen.map((a) => a.platform);
    const order = PACK_PRIORITY.filter((p) => platforms.length === 0 || platforms.includes(p));
    const item =
      order.map((p) => pack.items.find((i) => i.platform === p)).find(Boolean) ?? pack.items[0];
    if (!item) return;
    // YouTube cần tiêu đề riêng - có bản YouTube thì lấy tiêu đề của nó
    const yt = pack.items.find((i) => i.platform === "youtube");
    setTitle((hasYoutube && yt ? yt.title : item.title) || "");
    setCaption([item.title, item.description].filter(Boolean).join("\n\n"));
    setHashtags(item.hashtags.join(" "));
  }

  async function submit(allowDuplicate = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setDuplicate(null);
    try {
      const scheduledFor = mode === "schedule" ? new Date(when).toISOString() : null;
      await createSocialPost({
        projectId,
        accountIds,
        title,
        caption,
        hashtags: hashtags.split(/[\s,]+/).filter(Boolean),
        scheduledFor,
        tiktok: hasTiktok
          ? {
              privacyLevel: ttPrivacy,
              allowComment: ttComment,
              allowDuet: ttDuet,
              allowStitch: ttStitch,
              draft: ttDraft,
              consent: ttConsent,
            }
          : undefined,
        youtubeVisibility: hasYoutube ? ytVisibility : undefined,
        allowDuplicate,
      });
      setDone(mode === "schedule" ? t("social.compose.done-scheduled") : t("social.compose.done-now"));
      setAccountIds([]);
      setTtConsent(false);
      onPosted();
    } catch (e) {
      if (e instanceof ApiError && e.code === "DUPLICATE_POST") setDuplicate(e.message);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const canSubmit =
    !!projectId &&
    accountIds.length > 0 &&
    (caption.trim() || title.trim()) &&
    (!hasTiktok || (ttConsent && (ttDraft || ttPrivacy))) &&
    (!hasYoutube || title.trim()) &&
    (mode === "now" || !!when);

  // Nút mờ mà không nói vì sao thì người dùng tưởng app hỏng: liệt kê cái còn thiếu
  const missing: string[] = [];
  if (!projectId) missing.push(t("social.compose.need.project"));
  if (accountIds.length === 0) missing.push(t("social.compose.need.account"));
  if (!caption.trim() && !title.trim()) missing.push(t("social.compose.need.caption"));
  if (hasYoutube && !title.trim()) missing.push(t("social.compose.need.yt-title"));
  if (hasTiktok && !ttDraft && !ttPrivacy) missing.push(t("social.compose.need.tt-privacy"));
  if (hasTiktok && !ttConsent) missing.push(t("social.compose.need.tt-consent"));
  if (mode === "schedule" && !when) missing.push(t("social.compose.need.time"));

  return (
    <Card title={t("social.compose.title")}>
      <div className="flex flex-col gap-4">
        {error && <ErrorBanner message={error} />}
        {duplicate && (
          <Banner
            tone="danger"
            message={duplicate}
            actions={
              <Button small variant="secondary" onClick={() => submit(true)}>
                {t("social.compose.post-anyway")}
              </Button>
            }
          />
        )}
        {done && <Banner tone="success" message={done} />}

        <Field label={t("social.compose.project")} htmlFor="social-project" hint={t("social.compose.project-hint")}>
          <select
            id="social-project"
            className="input"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">{t("social.compose.project-pick")}</option>
            {ready.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t("social.compose.accounts")}>
          {accounts.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{t("social.accounts.empty")}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => {
                const on = accountIds.includes(a.id);
                const off = !a.active || a.needsReconnection;
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={off}
                    onClick={() => toggleAccount(a.id)}
                    className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                      on
                        ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                        : "border-[var(--border)] hover:border-[var(--primary)]"
                    } ${off ? "opacity-40" : ""}`}
                    aria-pressed={on}
                  >
                    {PLATFORM_LABEL[a.platform]} · {a.username ? `@${a.username}` : a.displayName}
                  </button>
                );
              })}
            </div>
          )}
        </Field>

        <div className="flex items-center justify-between gap-2">
          <span className="label mb-0">{t("social.compose.content")}</span>
          <Button small variant="secondary" disabled={!pack} onClick={fillFromPack} title={pack ? "" : t("social.compose.no-pack")}>
            <Wand2 size={14} strokeWidth={2} />
            {t("social.compose.from-pack")}
          </Button>
        </div>
        {projectId && !pack && (
          <p className="-mt-2 text-meta text-[var(--text-muted)]">{t("social.compose.no-pack")}</p>
        )}

        <Field
          label={t("social.compose.video-title")}
          htmlFor="social-title"
          hint={t("social.compose.video-title-hint")}
          required={hasYoutube}
        >
          <input id="social-title" className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("social.compose.caption")} htmlFor="social-caption" hint={tf("social.compose.caption-count", { n: Array.from(caption).length })}>
          <textarea id="social-caption" className="input" rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </Field>
        <Field label={t("social.compose.hashtags")} htmlFor="social-hashtags" hint={t("social.compose.hashtags-hint")}>
          <input id="social-hashtags" className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
        </Field>

        <Field label={t("social.compose.when")}>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label={t("social.compose.when")}
              size="md"
              value={mode}
              onChange={setMode}
              options={[
                { value: "schedule", label: t("social.compose.schedule") },
                { value: "now", label: t("social.compose.now") },
              ]}
            />
            {mode === "schedule" && (
              <input
                type="datetime-local"
                className="input w-auto"
                value={when}
                min={toLocalInput(new Date(Date.now() + 5 * 60_000))}
                onChange={(e) => setWhen(e.target.value)}
              />
            )}
          </div>
        </Field>

        {hasYoutube && (
          <Field label={t("social.compose.yt-visibility")} htmlFor="social-yt">
            <select
              id="social-yt"
              className="input"
              value={ytVisibility}
              onChange={(e) => setYtVisibility(e.target.value as typeof ytVisibility)}
            >
              <option value="public">{t("social.yt.public")}</option>
              <option value="unlisted">{t("social.yt.unlisted")}</option>
              <option value="private">{t("social.yt.private")}</option>
            </select>
          </Field>
        )}

        {hasTiktok && (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--border)] p-3">
            <p className="text-sm font-medium">{t("social.tiktok.title")}</p>
            <CheckboxField
              id="tt-draft"
              label={t("social.tiktok.draft")}
              hint={t("social.tiktok.draft-hint")}
              checked={ttDraft}
              onChange={setTtDraft}
            />
            {!ttDraft && (
              <>
                <Field label={t("social.tiktok.privacy")} htmlFor="tt-privacy" required>
                  <select
                    id="tt-privacy"
                    className="input"
                    value={ttPrivacy}
                    onChange={(e) => setTtPrivacy(e.target.value as TiktokPrivacy | "")}
                  >
                    {/* TikTok cấm chọn sẵn - người dùng phải tự chọn */}
                    <option value="">{t("social.tiktok.privacy-pick")}</option>
                    {ttOptions.map((p) => (
                      <option key={p} value={p}>
                        {t(`social.tiktok.privacy.${p}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                {onlyPublic && <p className="text-meta text-[var(--text-muted)]">{t("social.tiktok.only-public")}</p>}
                <div className="flex flex-wrap gap-4">
                  <CheckboxField id="tt-comment" label={t("social.tiktok.allow-comment")} checked={ttComment} onChange={setTtComment} disabled={!ttCaps.comment} />
                  <CheckboxField id="tt-duet" label={t("social.tiktok.allow-duet")} checked={ttDuet} onChange={setTtDuet} disabled={!ttCaps.duet} />
                  <CheckboxField id="tt-stitch" label={t("social.tiktok.allow-stitch")} checked={ttStitch} onChange={setTtStitch} disabled={!ttCaps.stitch} />
                </div>
                {(!ttCaps.comment || !ttCaps.duet || !ttCaps.stitch) && (
                  <p className="text-meta text-[var(--text-muted)]">{t("social.tiktok.caps-off")}</p>
                )}
              </>
            )}
            <CheckboxField
              id="tt-consent"
              label={t("social.tiktok.consent")}
              checked={ttConsent}
              onChange={setTtConsent}
            />
          </div>
        )}

        <div>
          <Button onClick={() => submit(false)} disabled={!canSubmit || busy}>
            <Send size={16} strokeWidth={2} />
            {busy
              ? t("social.compose.sending")
              : mode === "schedule"
                ? t("social.compose.submit-schedule")
                : t("social.compose.submit-now")}
          </Button>
          {!busy && missing.length > 0 && (
            <p className="mt-2 text-meta text-[var(--text-muted)]">
              {tf("social.compose.need", { items: missing.join(", ") })}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

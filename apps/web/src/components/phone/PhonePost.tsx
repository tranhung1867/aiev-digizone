"use client";

/**
 * "Đăng video": chọn nơi đăng, xem lại lời, chọn giờ, bấm một nút.
 *
 * Bản nháp thì nút này là lời DUYỆT: server xuất bản hoàn chỉnh rồi đăng đúng như
 * đã chọn. Bản đã hoàn chỉnh thì đăng thẳng.
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_LABEL, toLocalInput, useTiktokPrivacyOptions } from "@/app/social/shared";
import { usePhone, type PhoneVideoItem } from "@/components/phone/context";
import {
  BigButton,
  Chip,
  FullVersionLink,
  Problem,
  RadioRow,
  Sheet,
  TopBar,
} from "@/components/phone/parts";
import { nextFreeSlot, whenText } from "@/components/phone/slots";
import { Skeleton } from "@/components/Skeleton";
import {
  ApiError,
  approveDraftAndPost,
  createPublishPack,
  createSocialPost,
  getPublishPack,
  getSocialAccounts,
  getSocialPending,
  getSocialPlan,
  getSocialPosts,
  getSocialStatus,
  rejectSocialPost,
  runProjectQc,
  saveSocialPlan,
  startEditorRender,
  type CreateSocialPostInput,
  type PublishPack,
  type SocialAccount,
  type SocialPlan,
  type SocialPlatform,
  type SocialPost,
  type TiktokPrivacy,
} from "@/lib/api";
import { useT } from "@/lib/i18n";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Bản hoàn chỉnh phải qua bước đo chất lượng (hình đen, mất tiếng…). Thường AI đã
 * đo sẵn; chưa đo hoặc bản nháp mới hơn lần đo thì đo luôn ở đây rồi xuất tiếp,
 * chứ không bắt người dùng mở bản đầy đủ. Đo KHÔNG ĐẠT thì dừng và nói ra.
 */
async function withQualityCheck(id: string, onCheck: () => void, go: () => Promise<unknown>) {
  try {
    await go();
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "QC_REQUIRED")) throw e;
    onCheck();
    await runProjectQc(id);
    await go();
  }
}

type When = "slot" | "pick" | "now" | "none";

/** Lời đăng dài nhất áp cho mọi nơi - cùng thứ tự ưu tiên với server (autoplan.ts) */
const PRIORITY: SocialPlatform[] = ["tiktok", "facebook", "instagram", "youtube"];

function textOf(pack: PublishPack, platforms: SocialPlatform[]): { title: string; text: string } {
  const item =
    PRIORITY.filter((p) => platforms.includes(p))
      .map((p) => pack.items.find((i) => i.platform === p))
      .find(Boolean) ?? pack.items[0];
  const youtube = pack.items.find((i) => i.platform === "youtube");
  if (!item) return { title: "", text: "" };
  return {
    title: (platforms.includes("youtube") && youtube?.title) || item.title,
    text: [item.title, item.description, item.hashtags.join(" ")].filter(Boolean).join("\n\n"),
  };
}

/** Hàng hashtag ở cuối lời đăng tách ra thành thẻ riêng (YouTube cần) */
function splitHashtags(text: string): { caption: string; hashtags: string[] } {
  const m = text.trim().match(/^([\s\S]*?)((?:\s*#[^\s#]+)+)$/);
  if (!m) return { caption: text.trim(), hashtags: [] };
  return { caption: m[1].trim(), hashtags: m[2].match(/#[^\s#]+/g) ?? [] };
}

interface Loaded {
  /** false = chưa nối tài khoản mạng xã hội nào */
  configured: boolean;
  accounts: SocialAccount[];
  plan: SocialPlan;
  posts: SocialPost[];
  /** Bài AIEV tự tạo lúc AI làm tới bản hoàn chỉnh - đăng từ đây thì bỏ nó đi */
  pending: SocialPost | null;
}

async function loadAll(id: string): Promise<Loaded> {
  const [status, { plan }] = await Promise.all([getSocialStatus(), getSocialPlan(id)]);
  if (!status.configured) {
    return { configured: false, accounts: [], plan, posts: [], pending: null };
  }
  const [{ accounts }, { posts }, { posts: pending }] = await Promise.all([
    getSocialAccounts(),
    getSocialPosts(),
    getSocialPending(id),
  ]);
  return { configured: true, accounts, plan, posts, pending: pending[0] ?? null };
}

export function PhonePost({ id }: { id: string }) {
  const { t } = useT();
  const { videos } = usePhone();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadAll(id)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  const video = videos?.find((v) => v.id === id);
  const back = `/projects/${encodeURIComponent(id)}`;
  const ready = video && (video.stage.kind === "review" || video.stage.kind === "done");
  if (data && ready) return <Form video={video} data={data} back={back} />;
  return (
    <>
      <TopBar title={t("ph.post.title")} back={back} />
      <div className="ph-scroll">
        {error ? (
          <Problem title={t("ph.post.load-error")} detail={error} />
        ) : videos && !ready ? (
          <p>{t(video ? "ph.post.not-ready" : "ph.video.missing")}</p>
        ) : (
          <Skeleton className="h-96 w-full" />
        )}
      </div>
    </>
  );
}

function Form({ video, data, back }: { video: PhoneVideoItem; data: Loaded; back: string }) {
  const { t, lang } = useT();
  const router = useRouter();
  const { refresh, showToast } = usePhone();
  const { accounts, plan, pending } = data;
  const draft = video.stage.kind === "review";

  const [picked, setPicked] = useState<string[]>(() =>
    plan.accountIds.filter((id) => accounts.some((a) => a.id === id))
  );
  const chosen = accounts.filter((a) => picked.includes(a.id));
  const platforms = chosen.map((a) => a.platform);
  const hasYoutube = platforms.includes("youtube");
  const tiktokIds = chosen.filter((a) => a.platform === "tiktok").map((a) => a.id);
  const hasTiktok = tiktokIds.length > 0;

  // ---- Lời đăng: AI viết sẵn, người dùng gõ vào là giữ bản của người dùng
  const [pack, setPack] = useState<PublishPack | null>(null);
  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [typed, setTyped] = useState<{ title?: string; text?: string }>(() =>
    pending
      ? {
          title: pending.title,
          text: [pending.caption, pending.hashtags.join(" ")].filter(Boolean).join("\n\n"),
        }
      : {}
  );
  const asked = useRef(false);
  useEffect(() => {
    // Đã có lời trong bài chờ duyệt thì khỏi nhờ AI; effect chạy hai lần cũng chỉ nhờ một lần
    if (!data.configured || pending || asked.current) return;
    asked.current = true;
    (async () => {
      const { pack: old } = await getPublishPack(video.id);
      if (old) return setPack(old);
      setWriting(true);
      setPack((await createPublishPack(video.id)).pack);
    })()
      .catch((e) => setWriteError(errorText(e)))
      .finally(() => setWriting(false));
  }, [data.configured, pending, video.id]);
  const suggested = pack ? textOf(pack, platforms) : { title: video.name, text: "" };
  const title = typed.title ?? suggested.title;
  const text = typed.text ?? suggested.text;

  // ---- Giờ đăng
  const [when, setWhen] = useState<When>(data.configured ? "slot" : "none");
  const [slot] = useState(() => nextFreeSlot(data.posts));
  const [pickedTime, setPickedTime] = useState(() => toLocalInput(slot));
  const posting = when !== "none";

  // ---- TikTok: luật của TikTok bắt người dùng tự chọn, không đặt sẵn hộ
  const { options, onlyPublic } = useTiktokPrivacyOptions(tiktokIds);
  const [privacy, setPrivacy] = useState<TiktokPrivacy | "">("");
  const [consent, setConsent] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const privacyOk = options.includes(privacy as TiktokPrivacy);

  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const need = !posting
    ? null
    : picked.length === 0
      ? "ph.post.need-account"
      : !text.trim()
        ? "ph.post.need-text"
        : hasYoutube && !title.trim()
          ? "ph.post.need-title"
          : hasTiktok && !privacyOk
            ? "ph.post.need-privacy"
            : hasTiktok && !consent
              ? "ph.post.need-consent"
              : when === "pick" && !pickedTime
                ? "ph.post.need-time"
                : null;

  const action =
    when === "now"
      ? "ph.post.now"
      : posting
        ? draft
          ? "ph.post.schedule"
          : "ph.post.schedule-done"
        : draft
          ? "ph.post.save"
          : "ph.post.save-done";

  const checked = (go: () => Promise<unknown>) =>
    withQualityCheck(video.id, () => setChecking(true), go);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (posting) {
        const { caption, hashtags } = splitHashtags(text);
        const at = when === "slot" ? slot : when === "pick" ? new Date(pickedTime) : null;
        const input: CreateSocialPostInput = {
          projectId: video.id,
          accountIds: picked,
          title: title.trim(),
          caption,
          hashtags,
          scheduledFor: at?.toISOString() ?? null,
          youtubeVisibility: plan.youtubeVisibility,
          tiktok: hasTiktok ? { ...plan.tiktok, draft: false, privacyLevel: privacy, consent } : undefined,
        };
        if (draft) await checked(() => approveDraftAndPost(input));
        else await createSocialPost(input);
      } else {
        // Kênh có thể đặt sẵn "xong thì tạo bài chờ duyệt" - người dùng vừa nói là không đăng
        if (plan.enabled) await saveSocialPlan(video.id, { ...plan, enabled: false });
        if (draft) await checked(() => startEditorRender(video.id, "final"));
      }
      if (pending) await rejectSocialPost(pending.id).catch(() => {});
      showToast(
        t(
          draft
            ? posting
              ? "ph.post.done-draft"
              : "ph.post.done-save"
            : when === "now"
              ? "ph.post.done-now"
              : posting
                ? "ph.post.done-schedule"
                : "ph.post.done-none"
        )
      );
      await refresh();
      router.push("/");
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "QC_FAILED" ? t("ph.post.qc-failed") : errorText(e)
      );
      setBusy(false);
      setChecking(false);
    }
  }

  return (
    <>
      <TopBar title={t("ph.post.title")} back={back} />
      <div className="ph-scroll">
        {error && (
          <div className="flex flex-col gap-2">
            <Problem title={t("ph.post.error")} detail={error} />
            <FullVersionLink
              to={`/projects/${encodeURIComponent(video.id)}`}
              label={t("ph.post.error-full")}
            />
          </div>
        )}
        {!data.configured && (
          <div className="ph-note">
            <p>{t("ph.post.not-connected")}</p>
            <FullVersionLink to="/social" label={t("ph.post.connect")} />
          </div>
        )}

        {data.configured && (
          <section className="ph-section">
            <h2 className="ph-h2">{t("ph.post.where")}</h2>
            {accounts.length === 0 && <p className="ph-meta">{t("ph.post.no-accounts")}</p>}
            <div className="ph-chips">
              {accounts.map((a) => {
                const on = picked.includes(a.id);
                // Hai tài khoản cùng nền tảng thì phải nói rõ là cái nào
                const same = accounts.filter((x) => x.platform === a.platform).length > 1;
                return (
                  <Chip
                    key={a.id}
                    pressed={on}
                    disabled={busy}
                    onClick={() =>
                      setPicked((cur) => (on ? cur.filter((x) => x !== a.id) : [...cur, a.id]))
                    }
                  >
                    {PLATFORM_LABEL[a.platform]}
                    {same && ` ${a.username ? `@${a.username}` : a.displayName}`}
                  </Chip>
                );
              })}
            </div>
          </section>
        )}

        {posting && hasTiktok && (
          <section className="ph-section">
            <h2 className="ph-h2">{t("ph.post.tiktok")}</h2>
            <button type="button" className="ph-row" onClick={() => setPrivacyOpen(true)}>
              <span className="flex-1">{t("social.tiktok.privacy")}</span>
              <span className="ph-row-value">
                {privacyOk ? t(`social.tiktok.privacy.${privacy}`) : t("ph.post.choose")}
              </span>
            </button>
            {onlyPublic && <p className="ph-meta">{t("social.tiktok.only-public")}</p>}
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--ph-accent)]"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>{t("social.tiktok.consent")}</span>
            </label>
          </section>
        )}

        {posting && (
          <section className="ph-section">
            <label htmlFor="ph-caption" className="ph-h2">
              {t("ph.post.text")}
            </label>
            {writing && (
              <p className="ph-meta" role="status">
                {t("ph.post.writing")}
              </p>
            )}
            {writeError && <Problem title={t("ph.post.write-error")} detail={writeError} />}
            {hasYoutube && (
              <input
                className="ph-input"
                maxLength={100}
                value={title}
                aria-label={t("ph.post.youtube-title")}
                placeholder={t("ph.post.youtube-title")}
                onChange={(e) => setTyped((cur) => ({ ...cur, title: e.target.value }))}
              />
            )}
            <textarea
              id="ph-caption"
              className="ph-input"
              rows={6}
              value={text}
              placeholder={t("ph.post.text-placeholder")}
              onChange={(e) => setTyped((cur) => ({ ...cur, text: e.target.value }))}
            />
          </section>
        )}

        <section className="ph-section">
          <h2 className="ph-h2">{t("ph.post.when")}</h2>
          <div role="radiogroup" aria-label={t("ph.post.when")}>
            {data.configured && (
              <>
                <RadioRow
                  label={t("ph.post.slot")}
                  hint={whenText(slot, lang)}
                  checked={when === "slot"}
                  onClick={() => setWhen("slot")}
                />
                <RadioRow
                  label={t("ph.post.pick-time")}
                  checked={when === "pick"}
                  onClick={() => setWhen("pick")}
                />
                {when === "pick" && (
                  <input
                    type="datetime-local"
                    className="ph-input my-3"
                    aria-label={t("ph.post.pick-time")}
                    value={pickedTime}
                    min={toLocalInput(new Date())}
                    onChange={(e) => setPickedTime(e.target.value)}
                  />
                )}
                <RadioRow
                  label={t("ph.post.now")}
                  hint={draft ? t("ph.post.now-hint") : undefined}
                  checked={when === "now"}
                  onClick={() => setWhen("now")}
                />
              </>
            )}
            <RadioRow
              label={t("ph.post.none")}
              checked={when === "none"}
              onClick={() => setWhen("none")}
            />
          </div>
        </section>
      </div>
      <footer className="ph-foot">
        {checking && (
          <p className="ph-meta" role="status">
            {t("ph.post.checking")}
          </p>
        )}
        <BigButton
          tone="primary"
          busy={busy}
          disabled={need !== null}
          onClick={() => void submit()}
        >
          {t(need ?? action)}
        </BigButton>
      </footer>

      <Sheet
        title={t("social.tiktok.privacy")}
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
      >
        <div role="radiogroup" aria-label={t("social.tiktok.privacy")}>
          {options.map((p) => (
            <RadioRow
              key={p}
              label={t(`social.tiktok.privacy.${p}`)}
              checked={privacy === p}
              onClick={() => {
                setPrivacy(p);
                setPrivacyOpen(false);
              }}
            />
          ))}
        </div>
      </Sheet>
    </>
  );
}

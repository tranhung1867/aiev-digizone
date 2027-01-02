"use client";

/** Ý tưởng: nói một câu là có lời quay, hoặc chọn điều khách đang hỏi. */

import { Clapperboard, Mic } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DictateButton } from "@/components/DictateButton";
import { usePhone } from "@/components/phone/context";
import { BigButton, Problem, Row, Sheet } from "@/components/phone/parts";
import { Skeleton } from "@/components/Skeleton";
import { composeIdea, createIdea, getIdeaAuto, getIdeas, setIdeaAuto, suggestIdeas, updateIdea, type Idea, type IdeaAuto } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { isPending, looksLikePrompt } from "@/lib/ideaScript";
import { keepPrompt } from "@/lib/pastedPrompt";

const NOTE_MAX = 6000;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PhoneIdeas() {
  const { t, tf } = useT();
  const router = useRouter();
  const { channel } = usePhone();
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [auto, setAuto] = useState<IdeaAuto | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setIdeas(await getIdeas());
      setError(null);
    } catch (e) {
      setError({ title: t("ideas.load-error"), detail: errorText(e) });
    }
  }, [t]);
  useEffect(() => {
    void load();
    getIdeaAuto().then(setAuto).catch(() => {});
  }, [load]);

  async function toggleAuto() {
    if (!auto) return;
    try {
      setAuto(await setIdeaAuto(!auto.enabled));
    } catch (e) {
      setError({ title: t("ideas.auto-error"), detail: errorText(e) });
    }
  }

  async function ask() {
    setAsking(true);
    setError(null);
    try {
      await suggestIdeas({ channelId: channel?.id ?? null });
      await load();
    } catch (e) {
      setError({ title: t("ideas.suggest-error"), detail: errorText(e) });
    }
    setAsking(false);
  }

  // Ý chưa gắn kênh nào vẫn hiện, kẻo mất dấu
  const own = ideas?.filter((i) => !i.channelId || !channel || i.channelId === channel.id) ?? [];
  const open = (i: Idea) => router.push(`/ideas/${encodeURIComponent(i.id)}`);
  const list = (items: Idea[]) =>
    items.map((i) => (
      <Row
        key={i.id}
        label={<span className="font-medium">{i.title}</span>}
        hint={i.quotes[0] ? `“${i.quotes[0]}”` : i.angle || undefined}
        onClick={() => open(i)}
      />
    ));
  const mine = own.filter((i) => i.status === "saved");
  const pending = own.filter(isPending);
  const asked = own.filter((i) => i.status === "suggested" && !isPending(i));
  const made = own.filter((i) => i.status === "made");

  return (
    <>
      <header className="ph-top">
        <h1 className="ph-h1">{t("nav.ideas")}</h1>
      </header>
      <div className="ph-scroll">
        {error && <Problem {...error} />}
        <BigButton tone="primary" onClick={() => router.push("/ideas/new")}>
          <Clapperboard size={20} strokeWidth={2} aria-hidden="true" />
          {t("plan.new")}
        </BigButton>
        <BigButton onClick={() => setAdding(true)}>
          <Mic size={20} strokeWidth={2} aria-hidden="true" />
          {t("ph.ideas.speak")}
        </BigButton>
        {ideas === null ? (
          !error && <Skeleton className="h-60 w-full" />
        ) : (
          <>
            {pending.length > 0 && (
              <section className="ph-section">
                <h2 className="ph-h2">{tf("ph.ideas.pending", { n: pending.length })}</h2>
                <div>{list(pending)}</div>
              </section>
            )}
            {mine.length > 0 && (
              <section className="ph-section">
                <h2 className="ph-h2">{t("ph.ideas.mine")}</h2>
                <div>{list(mine)}</div>
              </section>
            )}
            <section className="ph-section">
              <h2 className="ph-h2">{t("ph.ideas.asked")}</h2>
              {asked.length > 0 ? (
                <div>{list(asked)}</div>
              ) : (
                <p className="ph-meta">{t("ph.ideas.asked-empty")}</p>
              )}
              <BigButton busy={asking} onClick={() => void ask()}>
                {t(asking ? "ideas.suggesting" : "ph.ideas.ask")}
              </BigButton>
              {auto && (
                <Row
                  label={t("ph.ideas.auto")}
                  hint={auto.lastError ? t("ideas.auto-failed") : t("ph.ideas.auto-hint")}
                  value={t(auto.enabled ? "ph.on" : "ph.off")}
                  onClick={() => void toggleAuto()}
                />
              )}
            </section>
            {made.length > 0 && (
              <section className="ph-section">
                <h2 className="ph-h2">{tf("ph.ideas.made", { n: made.length })}</h2>
                <div>{list(made)}</div>
              </section>
            )}
          </>
        )}
      </div>
      <AddSheet
        open={adding}
        channelId={channel?.id ?? null}
        onClose={() => {
          setAdding(false);
          void load();
        }}
      />
    </>
  );
}

function AddSheet({
  open,
  channelId,
  onClose,
}: {
  open: boolean;
  channelId: string | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  /** Lời đã lưu mà AI soạn hỏng - bấm lại thì soạn tiếp, không tạo ý thứ hai */
  const [savedId, setSavedId] = useState<string | null>(null);

  async function compose() {
    const text = note.trim();
    setBusy(true);
    setError(null);
    let id = savedId;
    try {
      // Lưu TRƯỚC khi gọi AI: AI hỏng thì lời vừa nói vẫn còn
      if (id) await updateIdea(id, { note: text });
      else id = (await createIdea({ note: text, channelId })).id;
      setSavedId(id);
      await composeIdea(id);
      router.push(`/ideas/${encodeURIComponent(id)}`);
    } catch (e) {
      setError({ title: t(id ? "ph.ideas.compose-error" : "ideas.save-error"), detail: errorText(e) });
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={t("ph.ideas.speak")}
      open={open}
      dismissible={!busy}
      onClose={() => {
        setNote("");
        setSavedId(null);
        setError(null);
        onClose();
      }}
    >
      <textarea
        className="ph-input"
        rows={5}
        maxLength={NOTE_MAX}
        value={note}
        disabled={busy}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t("ph.ideas.placeholder")}
        aria-label={t("ph.ideas.speak")}
      />
      <div className="ph-dictate">
        <DictateButton
          label={t("ph.talk")}
          disabled={busy}
          onText={(said) =>
            setNote((cur) => [cur.trim(), said].filter(Boolean).join(" ").slice(0, NOTE_MAX))
          }
        />
      </div>
      {looksLikePrompt(note) && (
        <>
          <Problem title={t("plan.is-prompt")} />
          <BigButton
            disabled={busy}
            onClick={() => {
              keepPrompt(note);
              router.push("/ideas/new");
            }}
          >
            {t("plan.make-template")}
          </BigButton>
        </>
      )}
      {error && <Problem {...error} />}
      <BigButton tone="primary" busy={busy} disabled={!note.trim()} onClick={() => void compose()}>
        {t(busy ? "ideas.composing" : "ph.ideas.compose")}
      </BigButton>
    </Sheet>
  );
}

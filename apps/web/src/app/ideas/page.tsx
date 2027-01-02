"use client";

/** Ý tưởng video: AI gợi ý từ bình luận khách, người dùng chọn cái đáng làm. */

import { Clapperboard, FolderOpen, Lightbulb, Loader2, Mic, PenLine, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  composeIdea,
  createIdea,
  getChannels,
  getIdeaAuto,
  getIdeas,
  getIdeaSources,
  setIdeaAuto,
  suggestIdeas,
  updateIdea,
  writeIdeaScript,
  type Channel,
  type Idea,
  type IdeaAuto,
} from "@/lib/api";
import { Badge } from "@/components/Badge";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { DictateButton } from "@/components/DictateButton";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field, SwitchField } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { PageHeader } from "@/components/PageHeader";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { CardGridSkeleton } from "@/components/Skeleton";
import { FilterChip } from "@/components/Toolbar";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isPending, looksLikePrompt } from "@/lib/ideaScript";
import { keepPrompt } from "@/lib/pastedPrompt";

const GRID = "grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3";
const TABS = ["pending", "suggested", "saved", "made"] as const;
type Tab = (typeof TABS)[number];

const tabOf = (i: Idea) => (isPending(i) ? "pending" : i.status);

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function IdeasPage() {
  const { t, tf } = useT();
  const router = useRouter();
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [sources, setSources] = useState<number | null>(null);
  const [topic, setTopic] = useState("");
  const [tab, setTab] = useState<Tab>("pending");
  const [auto, setAuto] = useState<IdeaAuto | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [writingId, setWritingId] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail: string } | null>(null);
  /** Ý thô đang nói / gõ - null = hộp thoại đóng */
  const [note, setNote] = useState<string | null>(null);
  const [creating, setCreating] = useState<"compose" | "raw" | null>(null);
  /** Ý đã lưu nhưng AI soạn hỏng - bấm lại thì soạn tiếp, không tạo ý thứ hai */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [createError, setCreateError] = useState<{ message: string; detail: string } | null>(
    null
  );

  const load = useCallback(async () => {
    try {
      setIdeas(await getIdeas());
    } catch (e) {
      setError({ message: t("ideas.load-error"), detail: textOf(e) });
    }
  }, [t]);

  useEffect(() => {
    load();
    getIdeaAuto().then(setAuto).catch(() => {});
    // Không có kênh nào vẫn dùng được trang này
    getChannels()
      .then((list) => {
        setChannels(list);
        if (list.length === 1) setChannelId(list[0].id);
      })
      .catch(() => {});
  }, [load]);

  useEffect(() => {
    let alive = true;
    getIdeaSources(channelId)
      .then((r) => alive && setSources(r.comments))
      .catch(() => alive && setSources(null));
    return () => {
      alive = false;
    };
  }, [channelId]);

  async function onSuggest() {
    if (suggesting) return;
    setSuggesting(true);
    setError(null);
    try {
      await suggestIdeas({ channelId, topic: topic.trim() || undefined });
      setTab("suggested");
      await load();
    } catch (e) {
      setError({ message: t("ideas.suggest-error"), detail: textOf(e) });
    } finally {
      setSuggesting(false);
    }
  }

  async function onAuto(enabled: boolean) {
    setError(null);
    try {
      setAuto(await setIdeaAuto(enabled));
    } catch (e) {
      setError({ message: t("ideas.auto-error"), detail: textOf(e) });
    }
  }

  async function onWrite(idea: Idea) {
    if (writingId) return;
    setWritingId(idea.id);
    setError(null);
    try {
      await writeIdeaScript(idea.id);
      router.push(`/ideas/${idea.id}`);
    } catch (e) {
      setError({ message: t("ideas.write-error"), detail: textOf(e) });
      setWritingId(null);
    }
  }

  async function onDismiss(idea: Idea) {
    setError(null);
    try {
      await updateIdea(idea.id, { status: "dismissed" });
      setIdeas((cur) => cur?.filter((i) => i.id !== idea.id) ?? cur);
    } catch (e) {
      setError({ message: t("ideas.save-error"), detail: textOf(e) });
    }
  }

  async function onCreate(mode: "compose" | "raw") {
    const text = note?.trim();
    if (!text || creating) return;
    setCreating(mode);
    setCreateError(null);
    let saved = false;
    try {
      // Lưu TRƯỚC khi gọi AI: AI hỏng thì lời vừa nói vẫn còn
      const idea = draftId
        ? await updateIdea(draftId, { note: text, channelId })
        : await createIdea({ note: text, channelId });
      setDraftId(idea.id);
      saved = true;
      if (mode === "compose") await composeIdea(idea.id);
      router.push(`/ideas/${idea.id}`);
    } catch (e) {
      setCreateError({
        message: t(saved ? "ideas.compose-error" : "ideas.save-error"),
        detail: textOf(e),
      });
      setCreating(null);
    }
  }

  const closeCreate = () => {
    if (creating) return;
    setNote(null);
    if (draftId) load();
  };
  const countOf = (s: Tab) => ideas?.filter((i) => tabOf(i) === s).length ?? 0;
  const shown = ideas?.filter((i) => tabOf(i) === tab) ?? [];
  const channelName = (id: string | null) => channels.find((c) => c.id === id)?.name;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("nav.ideas")}
        subtitle={t("ideas.subtitle")}
        actions={
          <>
            <Button onClick={() => router.push("/ideas/new")}>
              <Clapperboard size={16} strokeWidth={2} />
              {t("plan.new")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setCreateError(null);
                setDraftId(null);
                setNote("");
              }}
            >
              <Mic size={16} strokeWidth={2} />
              {t("ideas.add")}
            </Button>
          </>
        }
      />
      {error && <ErrorBanner message={error.message} detail={error.detail} />}

      <Card title={t("ideas.suggest-title")}>
        <div className="flex flex-col gap-4">
          {auto && (
            <SwitchField
              id="ideas-auto"
              label={t("ideas.auto")}
              hint={
                <>
                  {t("ideas.auto-hint")}
                  {auto.lastRunAt && ` ${tf("ideas.auto-last", { when: formatRelative(auto.lastRunAt) })}`}
                </>
              }
              checked={auto.enabled}
              onChange={(on) => void onAuto(on)}
            />
          )}
          {auto?.lastError && (
            <ErrorBanner message={t("ideas.auto-failed")} detail={auto.lastError} />
          )}
          {channels.length > 0 && (
            <Field label={t("quick.channel")}>
              <div className="flex flex-wrap gap-2">
                {channels.map((c) => (
                  <FilterChip
                    key={c.id}
                    active={c.id === channelId}
                    onClick={() => setChannelId(c.id)}
                  >
                    {c.name}
                  </FilterChip>
                ))}
                <FilterChip active={channelId === null} onClick={() => setChannelId(null)}>
                  {t("ideas.all-channels")}
                </FilterChip>
              </div>
            </Field>
          )}
          <Field label={t("ideas.topic")} htmlFor="ideas-topic">
            <input
              id="ideas-topic"
              className="input"
              maxLength={500}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t("ideas.topic-placeholder")}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={onSuggest} disabled={suggesting}>
              {suggesting ? (
                <Loader2 size={15} strokeWidth={2} className="animate-spin" />
              ) : (
                <Sparkles size={15} strokeWidth={2} />
              )}
              {suggesting ? t("ideas.suggesting") : t("ideas.suggest")}
            </Button>
            {sources !== null && (
              <span className="text-meta text-[var(--text-muted)]">
                {sources > 0 ? tf("ideas.sources", { n: sources }) : t("ideas.sources-none")}
              </span>
            )}
          </div>
        </div>
      </Card>

      <Card
        title={t("nav.ideas")}
        actions={
          <Segmented<Tab>
            label={t("ideas.list-label")}
            value={tab}
            onChange={setTab}
            options={TABS.map((s) => ({
              value: s,
              label: `${t(`ideas.tab.${s}`)} (${countOf(s)})`,
            }))}
          />
        }
      >
        {ideas === null ? (
          !error && (
            <div className={GRID}>
              <CardGridSkeleton />
            </div>
          )
        ) : shown.length === 0 ? (
          <EmptyState icon={Lightbulb} description={t(`ideas.empty.${tab}`)} />
        ) : (
          <div className={GRID}>
            {shown.map((idea) => {
              const name = channelName(idea.channelId);
              return (
                <Panel key={idea.id} className="h-full">
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <h3 className="text-sm font-semibold">{idea.title}</h3>
                    {idea.angle && (
                      <p className="text-sm text-[var(--text-muted)]">{idea.angle}</p>
                    )}
                    {idea.quotes[0] && (
                      <p className="line-clamp-2 border-l-2 border-[var(--border)] pl-2 text-meta text-[var(--text-muted)]">
                        “{idea.quotes[0]}”
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {idea.commentCount > 0 && (
                        <Badge
                          dot={false}
                          tone="success"
                          label={tf("ideas.asked", { n: idea.commentCount })}
                        />
                      )}
                      <Badge
                        dot={false}
                        tone="muted"
                        label={tf("ideas.seconds", { n: idea.seconds })}
                      />
                      {name && <Badge dot={false} tone="muted" label={name} />}
                      {idea.script && (
                        <Badge dot={false} tone="muted" label={t("ideas.has-script")} />
                      )}
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {idea.script || idea.status !== "suggested" ? (
                      <Link href={`/ideas/${idea.id}`}>
                        <Button small variant={idea.status === "made" ? "secondary" : "primary"}>
                          <PenLine size={13} strokeWidth={2} />
                          {t(isPending(idea) ? "ideas.review" : "ideas.open")}
                        </Button>
                      </Link>
                    ) : (
                      <Button small disabled={writingId !== null} onClick={() => onWrite(idea)}>
                        {writingId === idea.id ? (
                          <Loader2 size={13} strokeWidth={2} className="animate-spin" />
                        ) : (
                          <PenLine size={13} strokeWidth={2} />
                        )}
                        {writingId === idea.id ? t("ideas.writing") : t("ideas.write")}
                      </Button>
                    )}
                    {idea.projectId && (
                      <Link href={`/projects/${encodeURIComponent(idea.projectId)}`}>
                        <Button small variant="secondary">
                          <FolderOpen size={13} strokeWidth={2} />
                          {t("ideas.open-project")}
                        </Button>
                      </Link>
                    )}
                    {idea.status === "suggested" && (
                      <Button
                        small
                        variant="secondary"
                        disabled={writingId === idea.id}
                        onClick={() => onDismiss(idea)}
                      >
                        <X size={13} strokeWidth={2} />
                        {t("ideas.dismiss")}
                      </Button>
                    )}
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        title={t("ideas.add")}
        open={note !== null}
        onClose={closeCreate}
        footer={
          <>
            <Button variant="secondary" onClick={closeCreate} disabled={creating !== null}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => onCreate("raw")}
              disabled={creating !== null || !note?.trim()}
            >
              {creating === "raw" ? t("common.saving") : t("ideas.keep-raw")}
            </Button>
            <Button
              onClick={() => onCreate("compose")}
              disabled={creating !== null || !note?.trim()}
            >
              {creating === "compose" ? (
                <Loader2 size={15} strokeWidth={2} className="animate-spin" />
              ) : (
                <Sparkles size={15} strokeWidth={2} />
              )}
              {creating === "compose" ? t("ideas.composing") : t("ideas.compose")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {createError && <ErrorBanner {...createError} />}
          <Field
            label={t("ideas.note")}
            htmlFor="idea-new-note"
            hint={t("ideas.note-hint")}
          >
            <textarea
              id="idea-new-note"
              className="input"
              rows={7}
              maxLength={6000}
              value={note ?? ""}
              disabled={creating !== null}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("ideas.note-placeholder")}
            />
          </Field>
          {looksLikePrompt(note ?? "") && (
            <Banner
              tone="danger"
              message={t("plan.is-prompt")}
              actions={
                <Button
                  small
                  onClick={() => {
                    keepPrompt(note ?? "");
                    router.push("/ideas/new");
                  }}
                >
                  {t("plan.make-template")}
                </Button>
              }
            />
          )}
          <DictateButton
            disabled={creating !== null}
            onText={(text) =>
              // null = hộp thoại đã đóng trong lúc chép lời
              setNote((cur) => (cur === null ? cur : [cur.trim(), text].filter(Boolean).join(" ")))
            }
          />
        </div>
      </Modal>
    </div>
  );
}

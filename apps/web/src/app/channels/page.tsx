"use client";

/**
 * Hồ sơ kênh - chọn gu dựng MỘT lần cho mỗi kênh, video sau chỉ cần chọn kênh.
 * Form dùng lại nguyên <BriefFields> nên mọi tùy chọn mới của brief tự có ở đây.
 */

import {
  ArrowLeft,
  Clapperboard,
  Pencil,
  Plus,
  Save,
  Trash2,
  Tv,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  createChannel,
  deleteChannel,
  getChannels,
  updateChannel,
  type Channel,
  type ChannelInput,
  type FinishMode,
  type SocialAccount,
  type SourceKind,
} from "@/lib/api";
import { AccountPicker } from "@/components/AccountPicker";
import { Badge } from "@/components/Badge";
import { BriefFields, DEFAULT_BRIEF } from "@/components/BriefFields";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { CheckboxField, Field } from "@/components/Field";
import { ChannelAiFields } from "@/components/ModelPicker";
import { PageHeader } from "@/components/PageHeader";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { SocialPostOptions } from "@/components/SocialPostOptions";
import { CardGridSkeleton } from "@/components/Skeleton";
import { styleDisplayName, useStyles } from "@/components/StyleSelect";
import { VoicePicker } from "@/components/VoicePicker";
import { useT } from "@/lib/i18n";

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";

const SIZES = [
  { value: "1080x1920", label: "9:16" },
  { value: "1920x1080", label: "16:9" },
  { value: "1080x1080", label: "1:1" },
  { value: "1080x1350", label: "4:5" },
];

type Form = ChannelInput & { id: string | null };

const emptyForm = (): Form => ({
  id: null,
  name: "",
  description: "",
  width: 1080,
  height: 1920,
  fps: 30,
  brief: { ...DEFAULT_BRIEF, finishMode: "draft" },
  ai: null,
  accountIds: [],
  social: {
    youtubeVisibility: "public",
    tiktok: { privacyLevel: "", allowComment: true, allowDuet: false, allowStitch: false, draft: false },
  },
});

export default function ChannelsPage() {
  const { t, tf } = useT();
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Channel | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const { data: stylesData } = useStyles();

  const load = useCallback(async () => {
    try {
      setChannels(await getChannels());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));
  const patchBrief = (p: Partial<Form["brief"]>) =>
    setForm((f) => (f ? { ...f, brief: { ...f.brief, ...p } } : f));

  async function onSave() {
    if (!form || saving || !form.name.trim()) return;
    setSaving(true);
    setSaveError(null);
    const { id, ...input } = form;
    try {
      if (id) await updateChannel(id, input);
      else await createChannel(input);
      setForm(null);
      await load();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteChannel(deleteTarget.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  if (form) {
    const size = `${form.width}x${form.height}`;
    const finishMode = form.brief.finishMode ?? "draft";
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title={form.id ? t("channels.edit-title") : t("channels.create")}
          subtitle={t("channels.form-subtitle")}
          actions={
            <>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setSaveError(null);
                  setForm(null);
                }}
              >
                <ArrowLeft size={15} strokeWidth={2} />
                {t("common.back-to-list")}
              </Button>
              <Button onClick={onSave} disabled={saving || !form.name.trim()}>
                <Save size={15} strokeWidth={2} />
                {saving ? t("common.saving") : t("common.save")}
              </Button>
            </>
          }
        />
        {saveError && (
          <ErrorBanner message={t("channels.save-error")} detail={saveError} />
        )}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
          <Card title={t("channels.section-channel")}>
            <div className="flex flex-col gap-4">
              <Field label={t("channels.name")} htmlFor="channel-name">
                <input
                  id="channel-name"
                  className="input"
                  autoFocus
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder={t("channels.name-placeholder")}
                />
              </Field>
              <Field
                label={t("channels.description")}
                htmlFor="channel-description"
                hint={t("channels.description-hint")}
              >
                <textarea
                  id="channel-description"
                  className="input"
                  rows={3}
                  maxLength={1000}
                  value={form.description}
                  onChange={(e) => patch({ description: e.target.value })}
                  placeholder={t("channels.description-placeholder")}
                />
              </Field>
              <Field label={t("projects.format")}>
                <Segmented
                  label={t("projects.format")}
                  value={size}
                  onChange={(v) => {
                    const [width, height] = v.split("x").map(Number);
                    patch({ width, height });
                  }}
                  options={
                    // Kích thước lạ (hồ sơ lưu từ project tùy chỉnh) vẫn phải hiện
                    SIZES.some((s) => s.value === size)
                      ? SIZES
                      : [...SIZES, { value: size, label: `${form.width}×${form.height}` }]
                  }
                />
              </Field>
              <Field
                label={t("project.mode.label")}
                hint={t(
                  finishMode === "final"
                    ? "project.mode.final-hint"
                    : "project.mode.draft-hint"
                )}
              >
                <Segmented<FinishMode>
                  label={t("project.mode.label")}
                  value={finishMode}
                  onChange={(v) => patchBrief({ finishMode: v })}
                  options={[
                    { value: "draft", label: t("project.mode.draft") },
                    { value: "final", label: t("project.mode.final") },
                  ]}
                />
              </Field>
              <Field label={t("channels.accounts")} hint={t("channels.accounts-hint")}>
                <AccountPicker
                  value={form.accountIds}
                  onChange={(accountIds) => patch({ accountIds })}
                  onAccounts={setAccounts}
                />
              </Field>
              <SocialPostOptions
                id="channel"
                accounts={accounts.filter((a) => form.accountIds.includes(a.id))}
                value={form.social}
                onChange={(p) =>
                  setForm((f) => (f ? { ...f, social: { ...f.social, ...p } } : f))
                }
              />
            </div>
          </Card>
          <Card title={t("model.performer")}>
            <ChannelAiFields value={form.ai} onChange={(ai) => patch({ ai })} />
          </Card>
          <Card title={t("channels.section-source")}>
            <div className="flex flex-col gap-4">
              <Field label={t("source.title")} hint={t("channels.source-hint")}>
                <Segmented<SourceKind>
                  label={t("source.title")}
                  value={form.brief.sourceKind}
                  onChange={(sourceKind) => patchBrief({ sourceKind })}
                  options={(["video", "article", "request"] as const).map((v) => ({
                    value: v,
                    label: t(`source.kind.${v}`),
                  }))}
                />
              </Field>
              <CheckboxField
                id="channel-narration"
                label={t("source.narration")}
                hint={t("channels.narration-hint")}
                checked={form.brief.narrationMode === "tts"}
                onChange={(v) => patchBrief({ narrationMode: v ? "tts" : "none" })}
              />
              {form.brief.narrationMode === "tts" && (
                <VoicePicker
                  value={form.brief.narrationVoice}
                  // VoicePicker gửi từng phần nhỏ, có khi hai phần liền nhau
                  onChange={(p) =>
                    setForm((f) =>
                      f
                        ? {
                            ...f,
                            brief: {
                              ...f.brief,
                              narrationVoice: { ...f.brief.narrationVoice, ...p },
                            },
                          }
                        : f
                    )
                  }
                />
              )}
            </div>
          </Card>
          </div>
          <Card title={t("channels.section-style")}>
            <BriefFields
              value={{ ...DEFAULT_BRIEF, ...form.brief }}
              show={{ sourceDescription: false, manualKeys: false }}
              onChange={patchBrief}
            />
          </Card>
        </div>
      </div>
    );
  }

  const createButton = (
    <Button onClick={() => setForm(emptyForm())}>
      <Plus size={16} strokeWidth={2} />
      {t("channels.create")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("nav.channels")}
        subtitle={t("channels.subtitle")}
        actions={createButton}
      />
      {error && <ErrorBanner message={t("channels.load-error")} detail={error} />}
      <Card title={tf("channels.count", { n: channels?.length ?? 0 })}>
        {channels === null ? (
          !error && (
            <div className={GRID}>
              <CardGridSkeleton />
            </div>
          )
        ) : channels.length === 0 ? (
          <EmptyState
            icon={Tv}
            description={t("channels.empty")}
            action={createButton}
          />
        ) : (
          <div className={GRID}>
            {channels.map((c) => (
              <Panel key={c.id} className="h-full">
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <h3 className="truncate text-sm font-semibold">{c.name}</h3>
                  {c.description && (
                    <p className="line-clamp-2 text-sm text-[var(--text-muted)]">
                      {c.description}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1">
                    <Badge dot={false} tone="muted" label={`${c.width}×${c.height}`} />
                    <Badge
                      dot={false}
                      tone="muted"
                      label={styleDisplayName(stylesData, c.brief.styleId, t)}
                    />
                    {c.brief.skill && (
                      <Badge dot={false} tone="muted" label={c.brief.skill} />
                    )}
                    {c.brief.narrationMode === "tts" && (
                      <Badge dot={false} tone="muted" label={c.brief.narrationVoice.name} />
                    )}
                    {c.brief.autoIllustrations && (
                      <Badge dot={false} tone="muted" label={t("brief.illustrations")} />
                    )}
                    {c.ai?.model && <Badge dot={false} tone="muted" label={c.ai.model} />}
                    {c.accountIds.length > 0 && (
                      <Badge
                        dot={false}
                        tone="muted"
                        label={tf("channels.account-count", { n: c.accountIds.length })}
                      />
                    )}
                  </div>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  <Link href={`/?channel=${encodeURIComponent(c.id)}`}>
                    <Button small>
                      <Clapperboard size={13} strokeWidth={2} />
                      {t("channels.make-video")}
                    </Button>
                  </Link>
                  <Button variant="secondary" small onClick={() => setForm({ ...c })}>
                    <Pencil size={13} strokeWidth={2} />
                    {t("common.edit")}
                  </Button>
                  <Button
                    variant="destructive"
                    small
                    onClick={() => setDeleteTarget(c)}
                    aria-label={tf("channels.delete-aria", { name: c.name })}
                  >
                    <Trash2 size={13} strokeWidth={2} />
                    {t("common.delete")}
                  </Button>
                </div>
              </Panel>
            ))}
          </div>
        )}
      </Card>
      <ConfirmDeleteModal
        open={deleteTarget !== null}
        title={t("channels.delete-title")}
        description={
          deleteTarget && (
            <>
              <span className="font-medium">{deleteTarget.name}</span>:{" "}
              {t("channels.delete-desc")}
            </>
          )
        }
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={onDelete}
      />
    </div>
  );
}

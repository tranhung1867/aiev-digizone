"use client";

import { Tv } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  createChannel,
  getChannelDraft,
  getChannels,
  updateChannel,
  type AiChoice,
  type Channel,
  type ChannelDraft,
} from "@/lib/api";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { Panel } from "@/components/Panel";
import { Segmented } from "@/components/Segmented";
import { Skeleton } from "@/components/Skeleton";
import { styleDisplayName, useStyles } from "@/components/StyleSelect";
import { useT } from "@/lib/i18n";

/**
 * Lưu toàn bộ cài đặt của project đang mở vào hồ sơ kênh: tạo hồ sơ mới hoặc cập
 * nhật hồ sơ có sẵn. Server quyết định phần nào dùng lại được (channel-draft);
 * ghi chú hiện ra cho sửa vì nó hay lẫn yêu cầu riêng của đúng video này.
 */
export function SaveAsChannelButton({
  projectId,
  ai,
  beforeOpen,
}: {
  projectId: string;
  /** Model đang chọn trên trang - có thể chưa chạy lần nào nên server chưa biết */
  ai: AiChoice;
  /** Lưu nốt brief đang gõ; trả về thông báo lỗi nếu không lưu được */
  beforeOpen: () => Promise<string | null>;
}) {
  const { t, tf } = useT();
  const { data: stylesData } = useStyles();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  /** id hồ sơ sẽ cập nhật - null = tạo hồ sơ mới */
  const [targetId, setTargetId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<string | null>(null);

  const close = () => {
    if (!saving) setOpen(false);
  };

  /** Project không có ghi chú dùng lại được thì giữ ghi chú sẵn có của hồ sơ */
  function pickTarget(id: string | null, from: ChannelDraft, list: Channel[]) {
    setTargetId(id);
    setNotes(from.brief.notes || (list.find((c) => c.id === id)?.brief.notes ?? ""));
  }

  async function onOpen() {
    setDraft(null);
    setName("");
    setLoadError(null);
    setError(null);
    setSavedAs(null);
    setOpen(true);
    try {
      const unsaved = await beforeOpen();
      if (unsaved) throw new Error(unsaved);
      const [d, list] = await Promise.all([getChannelDraft(projectId), getChannels()]);
      setChannels(list);
      pickTarget(d.channelId, d, list);
      setDraft(d);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }

  const canSave = draft !== null && !saving && (targetId !== null || name.trim() !== "");

  async function onSave() {
    if (!canSave || !draft) return;
    setSaving(true);
    setError(null);
    const settings = {
      width: draft.width,
      height: draft.height,
      fps: draft.fps,
      brief: { ...draft.brief, notes: notes.trim() },
      ai,
      ...(draft.accountIds ? { accountIds: draft.accountIds } : {}),
      ...(draft.social ? { social: draft.social } : {}),
    };
    try {
      const channel = targetId
        ? await updateChannel(targetId, settings)
        : await createChannel({ name: name.trim(), ...settings });
      setSavedAs(channel.name);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const b = draft?.brief;
  const onOff = (v: boolean) => t(v ? "common.on" : "common.off");

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" small onClick={onOpen}>
        <Tv size={13} strokeWidth={2} />
        {t("channels.save-from-project")}
      </Button>
      {savedAs && (
        <span className="text-meta font-medium text-[var(--success)]">
          {tf("channels.saved-as", { name: savedAs })}
        </span>
      )}
      <Modal
        title={t("channels.save-from-project")}
        open={open}
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button onClick={onSave} disabled={!canSave}>
              {saving
                ? t("common.saving")
                : t(targetId ? "channels.update-existing" : "common.save")}
            </Button>
          </>
        }
      >
        {loadError && <ErrorBanner message={t("channels.load-error")} detail={loadError} />}
        {error && <ErrorBanner message={t("channels.save-error")} detail={error} />}
        {!draft && !loadError && <Skeleton className="h-36 w-full" />}
        {draft && b && (
          <>
            {channels.length > 0 && (
              <Segmented
                className="self-start"
                label={t("channels.save-from-project")}
                value={targetId === null ? "new" : "existing"}
                onChange={(v) =>
                  pickTarget(
                    v === "new" ? null : (draft.channelId ?? channels[0].id),
                    draft,
                    channels
                  )
                }
                options={[
                  { value: "existing", label: t("channels.target-existing") },
                  { value: "new", label: t("channels.target-new") },
                ]}
              />
            )}
            {targetId === null ? (
              <Field
                label={t("channels.name")}
                htmlFor="save-channel-name"
                hint={t("channels.save-from-project-hint")}
              >
                <input
                  id="save-channel-name"
                  className="input"
                  autoFocus
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("channels.name-placeholder")}
                />
              </Field>
            ) : (
              <Field
                label={t("quick.channel")}
                htmlFor="save-channel-target"
                hint={t("channels.update-hint")}
              >
                <select
                  id="save-channel-target"
                  className="input"
                  value={targetId}
                  onChange={(e) => pickTarget(e.target.value, draft, channels)}
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Panel title={t("channels.will-save")}>
              <div className="flex flex-col gap-1">
                <Row label={t("projects.format")}>
                  {draft.width}×{draft.height} · {draft.fps}fps
                </Row>
                <Row label={t("model.performer")}>
                  {ai.model ?? t("channels.ai-default")}
                  {ai.effort && ` · ${t(`effort.${ai.effort}`)}`}
                </Row>
                <Row label={t("source.title")}>{t(`source.kind.${b.sourceKind}`)}</Row>
                <Row label={t("source.narration.title")}>
                  {b.narrationMode === "none"
                    ? `${t("common.off")} (${b.narrationVoice.name})`
                    : b.narrationVoice.name}
                </Row>
                <Row label="Skill">{b.skill ?? t("brief.ai-pick-skill")}</Row>
                <Row label="Style Design">{styleDisplayName(stylesData, b.styleId, t)}</Row>
                <Row label={t("vstyle.label")}>
                  {b.videoStyleEnabled ? (b.videoStyleId ?? t("common.on")) : t("common.off")}
                </Row>
                <Row label={t("project.sum-autocut")}>{onOff(b.autoCut)}</Row>
                <Row label={t("brief.subtitles")}>{onOff(b.subtitles)}</Row>
                <Row label={t("brief.illustrations")}>{onOff(b.autoIllustrations)}</Row>
                <Row label={t("channels.accounts")}>
                  {draft.accountIds === null
                    ? t("channels.accounts-untouched")
                    : tf("channels.account-count", { n: draft.accountIds.length })}
                </Row>
              </div>
            </Panel>
            <Field
              label={t("channels.shared-notes")}
              htmlFor="save-channel-notes"
              hint={t("channels.shared-notes-hint")}
            >
              <textarea
                id="save-channel-notes"
                className="input"
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="w-32 shrink-0 text-meta text-[var(--text-muted)]">{label}</span>
      <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{children}</span>
    </div>
  );
}

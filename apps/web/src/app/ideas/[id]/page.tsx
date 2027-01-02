"use client";

/** Một ý tưởng: sửa hướng làm, viết kịch bản, rồi đi quay hoặc giao AI dựng. */

import {
  ArrowLeft,
  Check,
  Clapperboard,
  Loader2,
  Save,
  ScrollText,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  approveIdea,
  deleteIdea,
  getChannels,
  getIdea,
  getTunnelStatus,
  updateIdea,
  writeIdeaScript,
  type Channel,
  type Idea,
} from "@/lib/api";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { DictateButton } from "@/components/DictateButton";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { Banner } from "@/components/Banner";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { PageHeader } from "@/components/PageHeader";
import { RemoteDashboardLink } from "@/components/RemoteDashboardLink";
import { ShootPlanCard } from "@/components/ShootPlanCard";
import { Skeleton } from "@/components/Skeleton";
import { useT } from "@/lib/i18n";
import { hasBlanks, needsApproval, readingSeconds, scriptParts } from "@/lib/ideaScript";

const EMPTY_SCRIPT = { opening: "", body: "", ending: "" };

const formOf = (i: Idea) => ({
  title: i.title,
  angle: i.angle,
  seconds: String(i.seconds),
  channelId: i.channelId,
  templateId: i.templateId,
  facts: i.facts,
  /** null = chưa có bảng cảnh */
  shots: i.plan?.shots ?? null,
  script: i.script
    ? { opening: i.script.opening, body: i.script.body, ending: i.script.ending }
    : EMPTY_SCRIPT,
});
type Form = ReturnType<typeof formOf>;

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function IdeaPage() {
  const { t, tf } = useT();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState<"save" | "write" | "approve" | null>(null);
  const [error, setError] = useState<{ message: string; detail: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  /** undefined = đang hỏi server, null = tunnel chưa bật */
  const [tunnelUrl, setTunnelUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    getIdea(id)
      .then((i) => {
        setIdea(i);
        setForm(formOf(i));
      })
      .catch((e) => setError({ message: t("ideas.load-error"), detail: textOf(e) }));
    getChannels().then(setChannels).catch(() => {});
    // `t` đổi khi đổi ngôn ngữ - không được tải lại đè lên chữ đang gõ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const dirty = !!idea && !!form && JSON.stringify(form) !== JSON.stringify(formOf(idea));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const patch = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));
  const patchScript = (p: Partial<Form["script"]>) =>
    setForm((f) => (f ? { ...f, script: { ...f.script, ...p } } : f));

  /** Lưu phần đang sửa. null = lỗi, bước sau phải dừng. */
  async function save(): Promise<Idea | null> {
    if (!form || !dirty) return idea;
    try {
      const next = await updateIdea(id, {
        title: form.title,
        angle: form.angle,
        seconds: Number(form.seconds) || undefined,
        channelId: form.channelId,
        templateId: form.templateId,
        facts: form.facts,
        // Có bảng cảnh thì lời thoại nằm trong đó, server tự ghép ra script
        ...(form.shots
          ? { plan: { shots: form.shots } }
          : { script: scriptParts(form.script).length > 0 ? form.script : null }),
      });
      setIdea(next);
      setForm(formOf(next));
      return next;
    } catch (e) {
      setError({ message: t("ideas.save-error"), detail: textOf(e) });
      return null;
    }
  }

  async function onSave() {
    setBusy("save");
    setError(null);
    await save();
    setBusy(null);
  }

  async function onWrite() {
    if (busy) return;
    setBusy("write");
    setError(null);
    try {
      if (await save()) {
        const next = await writeIdeaScript(id, instruction.trim() || undefined);
        setIdea(next);
        setForm(formOf(next));
        setInstruction("");
      }
    } catch (e) {
      setError({ message: t("ideas.write-error"), detail: textOf(e) });
    } finally {
      setBusy(null);
    }
  }

  /** AI soạn xong, hoặc vừa bỏ bảng cảnh: lấy bản mới trên server */
  function onPlanChanged(next: Idea) {
    setIdea(next);
    // AI soạn mất vài phút - giữ phần ý tưởng người dùng gõ trong lúc chờ
    setForm((f) => ({
      ...formOf(next),
      ...(f && { title: f.title, angle: f.angle, seconds: f.seconds, channelId: f.channelId }),
    }));
  }

  /** Duyệt cả phần vừa sửa tay: lưu trước, rồi duyệt đúng bản vừa lưu */
  async function onApprove() {
    setBusy("approve");
    setError(null);
    try {
      const saved = await save();
      if (saved?.script) setIdea(await approveIdea(id, saved.script.updatedAt));
    } catch (e) {
      setError({ message: t("ideas.approve-error"), detail: textOf(e) });
    }
    setBusy(null);
  }

  /** Cất đi chứ không xóa hẳn: xóa hẳn là lần sau AI gợi lại đúng ý đó */
  async function onDismiss() {
    setBusy("save");
    setError(null);
    try {
      await updateIdea(id, { status: "dismissed" });
      router.push("/ideas");
    } catch (e) {
      setError({ message: t("ideas.save-error"), detail: textOf(e) });
      setBusy(null);
    }
  }

  /** Lưu trước khi rời trang - màn hình nhắc chữ và Tạo video nhanh đọc từ server */
  async function saveThen(next: () => void) {
    setBusy("save");
    setError(null);
    const ok = await save();
    setBusy(null);
    if (ok) next();
  }

  function onPhone() {
    setTunnelUrl(undefined);
    setPhoneOpen(true);
    getTunnelStatus()
      .then((s) => setTunnelUrl(s.running ? s.url : null))
      .catch(() => setTunnelUrl(null));
  }

  async function onDelete() {
    setDeleting(true);
    try {
      await deleteIdea(id);
      router.push("/ideas");
    } catch (e) {
      setError({ message: t("ideas.save-error"), detail: textOf(e) });
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const waiting = !!idea && needsApproval(idea);
  const hasScript =
    !!form &&
    (form.shots ? form.shots.some((x) => x.voice.trim()) : scriptParts(form.script).length > 0);
  const prompterPath = `/m/prompter/${encodeURIComponent(id)}`;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={idea?.title ?? t("nav.ideas")}
        actions={
          <>
            <Button
              variant="secondary"
              disabled={busy !== null}
              onClick={() => saveThen(() => router.push("/ideas"))}
            >
              <ArrowLeft size={15} strokeWidth={2} />
              {t("common.back-to-list")}
            </Button>
            <Button variant="destructive" disabled={!idea} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={15} strokeWidth={2} />
              {t("common.delete")}
            </Button>
            <Button onClick={onSave} disabled={!dirty || busy !== null || !form?.title.trim()}>
              <Save size={15} strokeWidth={2} />
              {busy === "save" ? t("common.saving") : t("common.save")}
            </Button>
          </>
        }
      />
      {error && <ErrorBanner message={error.message} detail={error.detail} />}
      {!form || !idea ? (
        !error && <Skeleton className="h-96 w-full" />
      ) : (
        <>
          {/* Ý viết theo mẫu thì bảng cảnh là phần chính - đưa lên đầu */}
          <div className={idea.templateId ? "" : "order-last"}>
            <ShootPlanCard
              idea={idea}
              templateId={form.templateId}
              facts={form.facts}
              shots={form.shots}
              seconds={Number(form.seconds) || idea.seconds}
              disabled={busy !== null}
              onEdit={patch}
              save={save}
              onChanged={onPlanChanged}
            />
          </div>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Card title={t("ideas.idea")}>
                <div className="flex flex-col gap-4">
                  <Field label={t("ideas.title-label")} htmlFor="idea-title">
                    <input
                      id="idea-title"
                      className="input"
                      maxLength={160}
                      value={form.title}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                  </Field>
                  <Field label={t("ideas.angle")} htmlFor="idea-angle">
                    <textarea
                      id="idea-angle"
                      className="input"
                      rows={3}
                      maxLength={1000}
                      value={form.angle}
                      onChange={(e) => patch({ angle: e.target.value })}
                      placeholder={t("ideas.angle-placeholder")}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label={t("ideas.length")} htmlFor="idea-seconds">
                      <input
                        id="idea-seconds"
                        type="number"
                        className="input"
                        min={10}
                        max={600}
                        value={form.seconds}
                        onChange={(e) => patch({ seconds: e.target.value })}
                      />
                    </Field>
                    <Field label={t("quick.channel")} htmlFor="idea-channel">
                      <select
                        id="idea-channel"
                        className="input"
                        value={form.channelId ?? ""}
                        onChange={(e) => patch({ channelId: e.target.value || null })}
                      >
                        <option value="">{t("ideas.all-channels")}</option>
                        {channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {idea.note && (
                    <Field label={t("ideas.note-label")}>
                      <p className="whitespace-pre-line text-sm text-[var(--text-muted)]">
                        {idea.note}
                      </p>
                    </Field>
                  )}
                  {idea.quotes.length > 0 && (
                    <Field label={`${t("ideas.quotes")} (${idea.commentCount})`}>
                      <ul className="flex flex-col gap-2">
                        {idea.quotes.map((q, i) => (
                          <li
                            key={i}
                            className="border-l-2 border-[var(--border)] pl-2 text-sm text-[var(--text-muted)]"
                          >
                            “{q}”
                          </li>
                        ))}
                      </ul>
                    </Field>
                  )}
                </div>
              </Card>
              <Card title={t("ideas.next")}>
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-[var(--text-muted)]">
                    {t(waiting ? "ideas.approve-hint" : "ideas.next-hint")}
                  </p>
                  {waiting && !form.shots && hasBlanks(form.script) && (
                    <Banner tone="muted" message={t("ideas.blanks")} />
                  )}
                  {waiting ? (
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!hasScript || busy !== null} onClick={onApprove}>
                        {busy === "approve" ? (
                          <Loader2 size={15} strokeWidth={2} className="animate-spin" />
                        ) : (
                          <Check size={15} strokeWidth={2} />
                        )}
                        {t("ideas.approve")}
                      </Button>
                      {idea.status === "suggested" && (
                        <Button variant="secondary" disabled={busy !== null} onClick={onDismiss}>
                          {t("ideas.dismiss")}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={busy !== null}
                        onClick={() =>
                          saveThen(() => router.push(`/?idea=${encodeURIComponent(id)}`))
                        }
                      >
                        <Clapperboard size={15} strokeWidth={2} />
                        {t("ideas.make-video")}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={!hasScript || busy !== null}
                        onClick={() => saveThen(() => router.push(prompterPath))}
                      >
                        <ScrollText size={15} strokeWidth={2} />
                        {t("ideas.film")}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={!hasScript || busy !== null}
                        onClick={() => saveThen(onPhone)}
                      >
                        <Smartphone size={15} strokeWidth={2} />
                        {t("ideas.film-phone")}
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            </div>

            <Card title={t("ideas.script")}>
              {idea.plan ? (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-[var(--text-muted)]">{t("plan.from-plan")}</p>
                  {form.shots
                    ?.filter((x) => x.voice.trim())
                    .map((x, i) => (
                      <p key={i} className="whitespace-pre-line text-sm">
                        {x.voice}
                      </p>
                    ))}
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {!hasScript && (
                    <p className="text-sm text-[var(--text-muted)]">{t("ideas.script-empty")}</p>
                  )}
                  <Field label={t("ideas.opening")} htmlFor="idea-opening">
                    <textarea
                      id="idea-opening"
                      className="input"
                      rows={2}
                      maxLength={400}
                      value={form.script.opening}
                      disabled={busy === "write"}
                      onChange={(e) => patchScript({ opening: e.target.value })}
                    />
                  </Field>
                  <Field label={t("ideas.body")} htmlFor="idea-body">
                    <textarea
                      id="idea-body"
                      className="input"
                      rows={10}
                      maxLength={2600}
                      value={form.script.body}
                      disabled={busy === "write"}
                      onChange={(e) => patchScript({ body: e.target.value })}
                    />
                  </Field>
                  <Field
                    label={t("ideas.ending")}
                    htmlFor="idea-ending"
                    hint={
                      hasScript
                        ? tf("ideas.estimate", { n: readingSeconds(form.script) })
                        : undefined
                    }
                  >
                    <textarea
                      id="idea-ending"
                      className="input"
                      rows={2}
                      maxLength={400}
                      value={form.script.ending}
                      disabled={busy === "write"}
                      onChange={(e) => patchScript({ ending: e.target.value })}
                    />
                  </Field>
                  {hasScript && (
                    <Field label={t("ideas.instruction")} htmlFor="idea-instruction">
                      <input
                        id="idea-instruction"
                        className="input"
                        maxLength={500}
                        value={instruction}
                        disabled={busy === "write"}
                        onChange={(e) => setInstruction(e.target.value)}
                        placeholder={t("ideas.instruction-placeholder")}
                      />
                    </Field>
                  )}
                  <div className="flex flex-wrap items-start gap-2">
                    {hasScript && (
                      <DictateButton
                        disabled={busy !== null}
                        onText={(text) =>
                          setInstruction((cur) =>
                            [cur.trim(), text].filter(Boolean).join(" ").slice(0, 500)
                          )
                        }
                      />
                    )}
                    <Button
                      variant={hasScript ? "secondary" : "primary"}
                      disabled={busy !== null || !form.title.trim()}
                      onClick={onWrite}
                    >
                      {busy === "write" ? (
                        <Loader2 size={15} strokeWidth={2} className="animate-spin" />
                      ) : (
                        <Sparkles size={15} strokeWidth={2} />
                      )}
                      {busy === "write"
                        ? t("ideas.writing")
                        : hasScript
                          ? t("ideas.rewrite")
                          : t("ideas.write")}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      <Modal
        title={t("ideas.film-phone")}
        open={phoneOpen}
        onClose={() => setPhoneOpen(false)}
        footer={
          <Button variant="secondary" onClick={() => setPhoneOpen(false)}>
            {t("prompter.close")}
          </Button>
        }
      >
        {tunnelUrl === undefined ? (
          <p className="text-sm text-[var(--text-muted)]">{t("ideas.phone-loading")}</p>
        ) : tunnelUrl ? (
          <RemoteDashboardLink baseUrl={tunnelUrl} path={prompterPath} />
        ) : (
          <p className="text-sm">
            {t("ideas.phone-off")}{" "}
            <Link
              href="/connections"
              className="font-medium text-[var(--primary)] hover:underline"
            >
              {t("ideas.phone-open")}
            </Link>
          </p>
        )}
      </Modal>
      <ConfirmDeleteModal
        open={confirmDelete}
        title={t("ideas.delete-title")}
        description={
          <>
            <span className="font-medium">{idea?.title}</span>: {t("ideas.delete-desc")}
          </>
        }
        busy={deleting}
        onClose={() => setConfirmDelete(false)}
        onConfirm={onDelete}
      />
    </div>
  );
}

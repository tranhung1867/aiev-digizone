"use client";

/**
 * Kịch bản quay dựng của một ý tưởng: chọn mẫu + điền thông tin → AI soạn → sửa bảng cảnh.
 * Phần đang sửa (mẫu, thông tin, cảnh) do trang giữ để đi chung nút Lưu.
 */

import {
  ArrowDown,
  ArrowUp,
  Check,
  Loader2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  getScriptTemplates,
  updateIdea,
  type Idea,
  type PlanOption,
  type ScriptTemplate,
  type ScriptTemplateInput,
  type Shot,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { CopyButton } from "@/components/CopyButton";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { Modal } from "@/components/Modal";
import { Panel } from "@/components/Panel";
import { ScriptTemplateModal } from "@/components/ScriptTemplateModal";
import { shotsSeconds, shotTimes, tooFast } from "@/lib/ideaScript";
import { useT } from "@/lib/i18n";
import { usePlanJob } from "@/lib/usePlanJob";

const EMPTY_TEMPLATE: ScriptTemplateInput = { name: "", guide: "", fields: [], research: false };
const EMPTY_SHOT: Shot = { label: "", seconds: 3, visual: "", voice: "", text: "", sound: "" };
const COLUMNS = ["visual", "voice", "text", "sound"] as const;
/** Khớp normShots ở shootPlan.ts phía server */
const MAX = { visual: 1000, voice: 800, text: 300, sound: 300 } as const;
const SHOTS_MAX = 40;

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ShootPlanCard({
  idea,
  templateId,
  facts,
  shots,
  seconds,
  disabled,
  onEdit,
  save,
  onChanged,
}: {
  idea: Idea;
  templateId: string | null;
  facts: Record<string, string>;
  shots: Shot[] | null;
  /** Độ dài video người dùng đặt */
  seconds: number;
  disabled: boolean;
  onEdit: (p: {
    templateId?: string | null;
    facts?: Record<string, string>;
    shots?: Shot[];
  }) => void;
  /** Lưu cả trang. null = lỗi, trang đã tự báo */
  save: () => Promise<Idea | null>;
  onChanged: (next: Idea) => void;
}) {
  const { t, tf } = useT();
  const [templates, setTemplates] = useState<ScriptTemplate[] | null>(null);
  const [error, setError] = useState<{ message: string; detail: string } | null>(null);
  /** Đã có bảng cảnh thì phần chọn mẫu gấp lại */
  const [infoOpen, setInfoOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [starting, setStarting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [editing, setEditing] = useState<{
    template: ScriptTemplate | null;
    initial: ScriptTemplateInput;
  } | null>(null);
  const job = usePlanJob(idea.id, (next) => {
    setInfoOpen(false);
    setInstruction("");
    onChanged(next);
  });

  const load = useCallback(
    () =>
      getScriptTemplates()
        .then(setTemplates)
        .catch((e) => setError({ message: t("plan.load-error"), detail: textOf(e) })),
    [t]
  );
  useEffect(() => {
    void load();
  }, [load]);

  const { plan } = idea;
  // Câu mở đầu / kêu gọi nằm ở cảnh CÓ LỜI đầu tiên và cuối cùng - cảnh không lời bỏ qua
  const firstAt = Math.max(0, shots?.findIndex((s) => s.voice) ?? 0);
  const lastAt = Math.max(0, shots?.findLastIndex((s) => s.voice) ?? 0);
  const template = templates?.find((x) => x.id === templateId) ?? null;
  const locked = disabled || job.running || starting;

  async function onWrite() {
    setStarting(true);
    setError(null);
    // Server đọc mẫu và thông tin từ bản đã lưu
    if (await save()) await job.start(instruction.trim() || undefined);
    setStarting(false);
  }

  async function onRemove() {
    setError(null);
    try {
      if (await save()) onChanged(await updateIdea(idea.id, { plan: null }));
    } catch (e) {
      setError({ message: t("ideas.save-error"), detail: textOf(e) });
    }
    setConfirmRemove(false);
  }

  const info = (
    <div className="flex flex-col gap-4">
      <Field
        label={t("plan.template")}
        htmlFor="plan-template"
        hint={template && t(template.research ? "plan.research-on" : "plan.research-off")}
      >
        <div className="flex flex-wrap gap-2">
          <select
            id="plan-template"
            className="input max-w-sm"
            value={template?.id ?? ""}
            disabled={locked || !templates}
            onChange={(e) => onEdit({ templateId: e.target.value || null })}
          >
            <option value="">{t("plan.template-pick")}</option>
            {templates?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {template && (
            <Button
              variant="secondary"
              disabled={locked}
              onClick={() =>
                setEditing(
                  template.builtin
                    ? {
                        template: null,
                        initial: { ...template, name: tf("tpl.copy-of", { name: template.name }) },
                      }
                    : { template, initial: template }
                )
              }
            >
              <Pencil size={15} strokeWidth={2} />
              {t(template.builtin ? "plan.template-clone" : "plan.template-edit")}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={locked}
            onClick={() => setEditing({ template: null, initial: EMPTY_TEMPLATE })}
          >
            <Plus size={15} strokeWidth={2} />
            {t("plan.template-new")}
          </Button>
        </div>
      </Field>
      {template && (
        <>
          {template.fields.length > 0 && (
            <>
              <p className="text-sm text-[var(--text-muted)]">{t("plan.facts-hint")}</p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {template.fields.map((f, i) => (
                  <Field key={f} label={f} htmlFor={`plan-fact-${i}`} className="justify-end">
                    <textarea
                      id={`plan-fact-${i}`}
                      className="input"
                      rows={2}
                      maxLength={2000}
                      value={facts[f] ?? ""}
                      disabled={locked}
                      onChange={(e) => onEdit({ facts: { ...facts, [f]: e.target.value } })}
                    />
                  </Field>
                ))}
              </div>
            </>
          )}
          <Field label={t("plan.instruction")} htmlFor="plan-instruction">
            <input
              id="plan-instruction"
              className="input"
              maxLength={500}
              value={instruction}
              disabled={locked}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={t("plan.instruction-placeholder")}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={locked} onClick={() => void onWrite()}>
              {job.running || starting ? (
                <Loader2 size={15} strokeWidth={2} className="animate-spin" />
              ) : (
                <Sparkles size={15} strokeWidth={2} />
              )}
              {t(job.running ? "ideas.composing" : plan ? "plan.rewrite" : "plan.write")}
            </Button>
            {(plan || idea.script) && (
              <span className="text-meta text-[var(--text-muted)]">
                {t(plan ? "plan.rewrite-hint" : "plan.replaces-script")}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
      <Card
        title={t("plan.title")}
        actions={
          plan &&
          shots && (
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={shotsText(shots, t)} label={t("plan.copy")} />
              <Button
                small
                variant="secondary"
                aria-expanded={infoOpen}
                onClick={() => setInfoOpen((v) => !v)}
              >
                <SlidersHorizontal size={13} strokeWidth={2} />
                {t("plan.info")}
              </Button>
              <Button
                small
                variant="secondary"
                disabled={locked}
                onClick={() => setConfirmRemove(true)}
              >
                <Trash2 size={13} strokeWidth={2} />
                {t("plan.remove")}
              </Button>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-4">
          {!plan && <p className="text-sm text-[var(--text-muted)]">{t("plan.intro")}</p>}
          {error && <ErrorBanner {...error} />}
          {job.error && <ErrorBanner message={t("plan.error")} detail={job.error} />}
          {job.running && <Banner message={t("plan.running")} />}
          {(!plan || infoOpen) && info}
          {plan && shots && (
            <>
              <p className="text-sm text-[var(--text-muted)]">
                {tf("plan.summary", {
                  n: shots.length,
                  s: shotsSeconds(shots),
                  name: plan.templateName,
                })}
                {plan.searches > 0 && ` ${tf("plan.searches", { n: plan.searches })}`}
              </p>
              {template?.research && plan.searches === 0 && (
                <Banner tone="danger" message={t("plan.no-search")} />
              )}
              {Math.abs(shotsSeconds(shots) - seconds) > seconds * 0.2 && (
                <Banner
                  tone="muted"
                  message={tf("plan.length-off", { s: shotsSeconds(shots), want: seconds })}
                />
              )}
              {shots.some((s) => /\[(điền|CẦN)/.test(s.voice)) && (
                <Banner tone="muted" message={t("plan.blanks")} />
              )}
              <ShotTable shots={shots} disabled={locked} onChange={(next) => onEdit({ shots: next })} />
              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <Options
                  title={t("plan.hooks")}
                  options={plan.hooks}
                  current={shots[firstAt].voice}
                  disabled={locked}
                  onUse={(text) => onEdit({ shots: withVoice(shots, firstAt, text) })}
                />
                <Options
                  title={t("plan.ctas")}
                  options={plan.ctas}
                  current={shots[lastAt].voice}
                  disabled={locked}
                  onUse={(text) => onEdit({ shots: withVoice(shots, lastAt, text) })}
                />
              </div>
              {plan.checks.length > 0 && (
                <Panel title={t("plan.checks")}>
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-sm">
                    {plan.checks.map((c, i) => (
                      <li key={i} className="break-words">
                        {c}
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
              {plan.captions.length > 0 && (
                <Group title={t("plan.captions")}>
                  {plan.captions.map((c, i) => (
                    <Panel
                      key={i}
                      title={c.platform}
                      actions={<CopyButton size="sm" value={c.text} />}
                    >
                      <p className="whitespace-pre-line break-words text-sm">{c.text}</p>
                    </Panel>
                  ))}
                </Group>
              )}
              {plan.sections.length > 0 && (
                <Group title={t("plan.sections")}>
                  {plan.sections.map((s, i) => (
                    <Panel key={i} title={s.title}>
                      <p className="whitespace-pre-line break-words text-sm">{s.body}</p>
                    </Panel>
                  ))}
                </Group>
              )}
            </>
          )}
        </div>
      </Card>
      {editing && (
        <ScriptTemplateModal
          {...editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            void load().then(() => onEdit({ templateId: saved.id }));
          }}
          onDeleted={() => {
            setEditing(null);
            onEdit({ templateId: null });
            void load();
          }}
        />
      )}
      <Modal
        title={t("plan.remove")}
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void onRemove()}>
              {t("plan.remove")}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t("plan.remove-hint")}</p>
      </Modal>
    </>
  );
}

const withVoice = (shots: Shot[], at: number, voice: string): Shot[] =>
  shots.map((s, i) => (i === at ? { ...s, voice } : s));

function shotsText(shots: Shot[], t: (key: string) => string): string {
  const times = shotTimes(shots);
  return shots
    .map((s, i) =>
      [
        `${i + 1}. ${s.label} (${times[i]})`,
        ...COLUMNS.filter((c) => s[c].trim()).map((c) => `${t(`plan.col.${c}`)}: ${s[c]}`),
      ].join("\n")
    )
    .join("\n\n");
}

function ShotTable({
  shots,
  disabled,
  onChange,
}: {
  shots: Shot[];
  disabled: boolean;
  onChange: (next: Shot[]) => void;
}) {
  const { t } = useT();
  const times = shotTimes(shots);
  const patch = (at: number, p: Partial<Shot>) =>
    onChange(shots.map((s, i) => (i === at ? { ...s, ...p } : s)));
  const swap = (a: number, b: number) =>
    onChange(shots.map((s, i) => (i === a ? shots[b] : i === b ? shots[a] : s)));

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="w-full overflow-x-auto">
        <table className="table min-w-[1000px]">
          <thead>
            <tr>
              <th className="w-44">{t("plan.col.time")}</th>
              <th className="w-[30%]">{t("plan.col.visual")}</th>
              <th className="w-[30%]">{t("plan.col.voice")}</th>
              <th>{t("plan.col.text")}</th>
              <th>{t("plan.col.sound")}</th>
              <th className="w-10" aria-label={t("common.actions")} />
            </tr>
          </thead>
          <tbody>
            {shots.map((s, i) => (
              <tr key={i} className="align-top">
                <td>
                  <div className="flex flex-col gap-2">
                    <input
                      className="input"
                      maxLength={120}
                      value={s.label}
                      disabled={disabled}
                      aria-label={`${t("plan.label")} ${i + 1}`}
                      placeholder={t("plan.label")}
                      onChange={(e) => patch(i, { label: e.target.value })}
                    />
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        className="input max-w-20"
                        min={0.5}
                        max={120}
                        step={0.5}
                        value={s.seconds}
                        disabled={disabled}
                        aria-label={`${t("plan.seconds")} ${i + 1}`}
                        onChange={(e) => patch(i, { seconds: Number(e.target.value) })}
                      />
                      <span className="whitespace-nowrap text-meta text-[var(--text-muted)]">
                        {times[i]}
                      </span>
                    </div>
                  </div>
                </td>
                {COLUMNS.map((c) => (
                  <td key={c}>
                    <textarea
                      className="input [field-sizing:content]"
                      rows={3}
                      maxLength={MAX[c]}
                      value={s[c]}
                      disabled={disabled}
                      aria-label={`${t(`plan.col.${c}`)} ${i + 1}`}
                      placeholder={c === "voice" ? t("plan.silent") : undefined}
                      onChange={(e) => patch(i, { [c]: e.target.value })}
                    />
                    {c === "voice" && tooFast(s) && (
                      <p className="text-meta text-[var(--danger)]">{t("plan.too-fast")}</p>
                    )}
                  </td>
                ))}
                <td>
                  <div className="flex flex-col">
                    <IconButton
                      size="sm"
                      label={t("plan.move-up")}
                      disabled={disabled || i === 0}
                      onClick={() => swap(i, i - 1)}
                    >
                      <ArrowUp size={13} strokeWidth={2} />
                    </IconButton>
                    <IconButton
                      size="sm"
                      label={t("plan.move-down")}
                      disabled={disabled || i === shots.length - 1}
                      onClick={() => swap(i, i + 1)}
                    >
                      <ArrowDown size={13} strokeWidth={2} />
                    </IconButton>
                    <IconButton
                      size="sm"
                      tone="danger"
                      label={t("plan.delete-shot")}
                      disabled={disabled || shots.length === 1}
                      onClick={() => onChange(shots.filter((_, at) => at !== i))}
                    >
                      <Trash2 size={13} strokeWidth={2} />
                    </IconButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button
        small
        variant="secondary"
        disabled={disabled || shots.length >= SHOTS_MAX}
        onClick={() => onChange([...shots, EMPTY_SHOT])}
      >
        <Plus size={13} strokeWidth={2} />
        {t("plan.add-shot")}
      </Button>
    </div>
  );
}

function Options({
  title,
  options,
  current,
  disabled,
  onUse,
}: {
  title: string;
  options: PlanOption[];
  current: string | undefined;
  disabled: boolean;
  onUse: (text: string) => void;
}) {
  const { t } = useT();
  if (options.length === 0) return null;
  return (
    <Panel title={title}>
      <ul className="flex flex-col gap-3">
        {options.map((o, i) => (
          <li key={i} className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm">{o.text}</p>
              {o.note && <p className="text-meta text-[var(--text-muted)]">{o.note}</p>}
            </div>
            <Button
              small
              variant="secondary"
              className="shrink-0"
              disabled={disabled || o.text === current}
              onClick={() => onUse(o.text)}
            >
              {o.text === current && <Check size={13} strokeWidth={2} />}
              {t(o.text === current ? "plan.using" : "plan.use")}
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {children}
      </div>
    </section>
  );
}

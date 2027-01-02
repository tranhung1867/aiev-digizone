"use client";

/**
 * Viết kịch bản quay dựng trên điện thoại: chọn mẫu, dán hoặc nói thông tin, bấm soạn.
 * `/ideas/new?idea=<id>` = điền tiếp cho một ý đã có.
 */

import { ChevronDown, ChevronUp } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { DictateButton } from "@/components/DictateButton";
import { usePhone } from "@/components/phone/context";
import { BigButton, Chip, Problem, RadioRow, Row, Sheet, TopBar } from "@/components/phone/parts";
import { FACT_MAX, templateFromPrompt } from "@/components/PlanInfo";
import { ScriptTemplateModal } from "@/components/ScriptTemplateModal";
import { Skeleton } from "@/components/Skeleton";
import { FREE_FACT, looksLikePrompt } from "@/lib/ideaScript";
import { useT } from "@/lib/i18n";
import { takePrompt } from "@/lib/pastedPrompt";
import { usePlanForm } from "@/lib/usePlanForm";

const LENGTHS = ["30", "45", "60", "90"];

export function PhonePlan() {
  const { t, tf } = useT();
  const router = useRouter();
  const { channel } = usePhone();
  // Không đọc window.location: lúc chuyển trang trong app, địa chỉ đổi SAU khi màn này dựng
  const ideaId = useSearchParams().get("idea");
  const form = usePlanForm(ideaId, channel?.id ?? null);
  const { template, facts } = form;
  const [picking, setPicking] = useState(false);
  const [detailed, setDetailed] = useState(false);
  /** Nội dung prompt đang lưu thành mẫu. null = hộp thoại đóng */
  const [prompt, setPrompt] = useState<string | null>(null);

  useEffect(() => {
    setPrompt((cur) => cur ?? takePrompt());
  }, []);

  const back = ideaId ? `/ideas/${encodeURIComponent(ideaId)}` : "/ideas";
  const free = facts[FREE_FACT] ?? "";
  const filled = template?.fields.filter((f) => facts[f]?.trim()).length ?? 0;
  const lengths = LENGTHS.includes(form.seconds) ? LENGTHS : [form.seconds, ...LENGTHS];

  async function write() {
    const id = await form.submit();
    if (id) router.push(`/ideas/${encodeURIComponent(id)}`);
  }

  return (
    <>
      <TopBar title={t("plan.title")} back={back} />
      <div className="ph-scroll">
        {form.error && <Problem title={t("plan.error")} detail={form.error} />}
        {!form.templates ? (
          !form.error && <Skeleton className="h-80 w-full" />
        ) : (
          <>
            <Row
              label={t("plan.template")}
              value={template?.name ?? t("plan.template-pick")}
              disabled={form.busy}
              onClick={() => setPicking(true)}
            />
            <section className="ph-section">
              <label htmlFor="ph-plan-free" className="ph-h2">
                {t("plan.free")}
              </label>
              <textarea
                id="ph-plan-free"
                className="ph-input"
                rows={6}
                maxLength={FACT_MAX}
                value={free}
                disabled={form.busy}
                onChange={(e) => form.setFact(FREE_FACT, e.target.value)}
                placeholder={t("plan.free-placeholder")}
              />
              <div className="ph-dictate">
                <DictateButton
                  label={t("ph.talk")}
                  disabled={form.busy}
                  onText={(said) =>
                    form.setFact(
                      FREE_FACT,
                      [free.trim(), said].filter(Boolean).join(" ").slice(0, FACT_MAX)
                    )
                  }
                />
              </div>
              {looksLikePrompt(free) && (
                <>
                  <Problem title={t("plan.is-prompt")} />
                  <BigButton
                    onClick={() => {
                      setPrompt(free);
                      form.setFact(FREE_FACT, "");
                    }}
                  >
                    {t("plan.make-template")}
                  </BigButton>
                </>
              )}
            </section>
            {template && template.fields.length > 0 && (
              <section className="ph-section">
                <button
                  type="button"
                  className="ph-link flex items-center gap-1 self-start"
                  aria-expanded={detailed}
                  onClick={() => setDetailed((v) => !v)}
                >
                  {tf("ph.plan.fields", { n: filled, all: template.fields.length })}
                  {detailed ? (
                    <ChevronUp size={18} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
                  )}
                </button>
                {detailed &&
                  template.fields.map((f, i) => (
                    <div key={f} className="flex flex-col gap-1">
                      <label htmlFor={`ph-plan-${i}`} className="ph-meta">
                        {f}
                      </label>
                      <textarea
                        id={`ph-plan-${i}`}
                        className="ph-input"
                        rows={2}
                        maxLength={FACT_MAX}
                        value={facts[f] ?? ""}
                        disabled={form.busy}
                        onChange={(e) => form.setFact(f, e.target.value)}
                      />
                    </div>
                  ))}
              </section>
            )}
            <section className="ph-section">
              <h2 className="ph-h2">{t("ideas.length")}</h2>
              <div className="ph-chips">
                {lengths.map((n) => (
                  <Chip
                    key={n}
                    pressed={n === form.seconds}
                    disabled={form.busy}
                    onClick={() => form.setSeconds(n)}
                  >
                    {n}
                  </Chip>
                ))}
              </div>
            </section>
            {form.rewriting && <p className="ph-note">{t("plan.rewrite-hint")}</p>}
            {template && (
              <p className="ph-meta">
                {t(template.research ? "plan.research-on" : "plan.research-off")}
              </p>
            )}
          </>
        )}
      </div>
      <footer className="ph-foot">
        <BigButton
          tone="primary"
          busy={form.busy}
          disabled={!form.ready}
          onClick={() => void write()}
        >
          {t(form.ready ? "plan.write" : "ph.plan.need")}
        </BigButton>
      </footer>
      <Sheet title={t("plan.template")} open={picking} onClose={() => setPicking(false)}>
        <div role="radiogroup" aria-label={t("plan.template")}>
          {form.templates?.map((x) => (
            <RadioRow
              key={x.id}
              label={x.name}
              checked={x.id === template?.id}
              onClick={() => {
                form.setTemplateId(x.id);
                setPicking(false);
              }}
            />
          ))}
        </div>
        <BigButton
          onClick={() => {
            setPicking(false);
            setPrompt("");
          }}
        >
          {t("plan.template-new")}
        </BigButton>
      </Sheet>
      {prompt !== null && (
        <ScriptTemplateModal
          template={null}
          initial={templateFromPrompt(prompt)}
          onClose={() => setPrompt(null)}
          onSaved={(saved) => {
            setPrompt(null);
            void form.loadTemplates().then(() => form.setTemplateId(saved.id));
          }}
          onDeleted={() => setPrompt(null)}
        />
      )}
    </>
  );
}

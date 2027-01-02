"use client";

/** Chọn mẫu + cho AI biết thông tin. Dùng ở trang /ideas/new và trong một ý tưởng. */

import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import type { ScriptTemplate, ScriptTemplateInput } from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { DictateButton } from "@/components/DictateButton";
import { Field } from "@/components/Field";
import { ScriptTemplateModal } from "@/components/ScriptTemplateModal";
import { FREE_FACT, looksLikePrompt } from "@/lib/ideaScript";
import { useT } from "@/lib/i18n";

/** Khớp FACT_MAX ở ideas.ts phía server */
export const FACT_MAX = 6000;

export const templateFromPrompt = (guide: string): ScriptTemplateInput => ({
  name: "",
  guide,
  fields: [],
  // Prompt có bước tra cứu mà tắt tra web thì AI chỉ ghi [CẦN BỔ SUNG]. Đoán sẵn, sửa được trong hộp
  research: /tra cứu|tìm trên mạng|web ?search|google|research/i.test(guide),
});

export function PlanInfo({
  templates,
  template,
  facts,
  disabled,
  initialPrompt = null,
  onTemplate,
  onFact,
  reload,
}: {
  templates: ScriptTemplate[] | null;
  template: ScriptTemplate | null;
  facts: Record<string, string>;
  disabled: boolean;
  /** Prompt mang từ nơi khác tới: mở luôn hộp tạo mẫu */
  initialPrompt?: string | null;
  onTemplate: (id: string | null) => void;
  onFact: (field: string, value: string) => void;
  /** Đọc lại danh sách mẫu sau khi lưu / xóa */
  reload: () => Promise<unknown>;
}) {
  const { t, tf } = useT();
  const [editing, setEditing] = useState<{
    template: ScriptTemplate | null;
    initial: ScriptTemplateInput;
  } | null>(
    initialPrompt ? { template: null, initial: templateFromPrompt(initialPrompt) } : null
  );
  const free = facts[FREE_FACT] ?? "";

  return (
    <>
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
            disabled={disabled || !templates}
            onChange={(e) => onTemplate(e.target.value || null)}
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
              disabled={disabled}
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
            disabled={disabled}
            onClick={() => setEditing({ template: null, initial: templateFromPrompt("") })}
          >
            <Plus size={15} strokeWidth={2} />
            {t("plan.template-new")}
          </Button>
        </div>
      </Field>
      {template && (
        <>
          <Field label={t("plan.free")} htmlFor="plan-free" hint={t("plan.free-hint")}>
            <textarea
              id="plan-free"
              className="input"
              rows={5}
              maxLength={FACT_MAX}
              value={free}
              disabled={disabled}
              onChange={(e) => onFact(FREE_FACT, e.target.value)}
              placeholder={t("plan.free-placeholder")}
            />
          </Field>
          <DictateButton
            disabled={disabled}
            onText={(said) =>
              onFact(FREE_FACT, [free.trim(), said].filter(Boolean).join(" ").slice(0, FACT_MAX))
            }
          />
          {looksLikePrompt(free) && (
            <Banner
              tone="danger"
              message={t("plan.is-prompt")}
              actions={
                <Button
                  small
                  onClick={() => {
                    setEditing({ template: null, initial: templateFromPrompt(free) });
                    onFact(FREE_FACT, "");
                  }}
                >
                  {t("plan.make-template")}
                </Button>
              }
            />
          )}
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
                      maxLength={FACT_MAX}
                      value={facts[f] ?? ""}
                      disabled={disabled}
                      onChange={(e) => onFact(f, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {editing && (
        <ScriptTemplateModal
          {...editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            void reload().then(() => onTemplate(saved.id));
          }}
          onDeleted={() => {
            setEditing(null);
            onTemplate(null);
            void reload();
          }}
        />
      )}
    </>
  );
}

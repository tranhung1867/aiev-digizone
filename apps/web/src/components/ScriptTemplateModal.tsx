"use client";

/** Tạo / sửa một mẫu kịch bản quay dựng - dán prompt vào là thành mẫu dùng lại được. */

import { Trash2 } from "lucide-react";
import { useState } from "react";
import {
  createScriptTemplate,
  deleteScriptTemplate,
  updateScriptTemplate,
  type ScriptTemplate,
  type ScriptTemplateInput,
} from "@/lib/api";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field, SwitchField } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { useT } from "@/lib/i18n";

/** Dòng kiểu "- 📌 Địa chỉ (số nhà, tên đường):" bỏ trống sau dấu hai chấm = một ô cần điền */
const fieldsIn = (prompt: string): string[] =>
  prompt
    .split("\n")
    .map((line) => line.match(/^\s*[-*•]\s*(.+?)\s*:\s*$/)?.[1] ?? "")
    .map((name) => name.replace(/^[^\p{L}\p{N}]+/u, "").trim())
    .filter(Boolean);

export function ScriptTemplateModal({
  template,
  initial,
  onClose,
  onSaved,
  onDeleted,
}: {
  /** null = tạo mới */
  template: ScriptTemplate | null;
  initial: ScriptTemplateInput;
  onClose: () => void;
  onSaved: (saved: ScriptTemplate) => void;
  onDeleted: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(initial.name);
  const [guide, setGuide] = useState(initial.guide);
  const [fields, setFields] = useState(initial.fields.join("\n"));
  const [research, setResearch] = useState(initial.research);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const onSave = () =>
    run(async () => {
      const input = { name, guide, research, fields: fields.split("\n") };
      onSaved(
        template ? await updateScriptTemplate(template.id, input) : await createScriptTemplate(input)
      );
    });

  const onDelete = () =>
    run(async () => {
      if (template) await deleteScriptTemplate(template.id);
      onDeleted();
    });

  return (
    <Modal
      title={t(template ? "tpl.edit" : "tpl.new")}
      open
      wide
      onClose={() => !busy && onClose()}
      footer={
        <>
          {template && (
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => (sure ? void onDelete() : setSure(true))}
            >
              <Trash2 size={15} strokeWidth={2} />
              {t(sure ? "tpl.delete-sure" : "common.delete")}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={busy || !name.trim() || !guide.trim()}
            onClick={() => void onSave()}
          >
            {t(busy ? "common.saving" : "common.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <ErrorBanner message={t("tpl.save-error")} detail={error} />}
        <Field label={t("tpl.name")} htmlFor="tpl-name">
          <input
            id="tpl-name"
            className="input"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("tpl.name-placeholder")}
          />
        </Field>
        <Field label={t("tpl.guide")} htmlFor="tpl-guide" hint={t("tpl.guide-hint")}>
          <textarea
            id="tpl-guide"
            className="input"
            rows={12}
            value={guide}
            onChange={(e) => {
              setGuide(e.target.value);
              // Chỉ điền giúp khi còn trống, không đè lên danh sách người dùng đã sửa
              if (!fields.trim()) setFields(fieldsIn(e.target.value).join("\n"));
            }}
          />
        </Field>
        <Field label={t("tpl.fields")} htmlFor="tpl-fields" hint={t("tpl.fields-hint")}>
          <textarea
            id="tpl-fields"
            className="input"
            rows={6}
            value={fields}
            onChange={(e) => setFields(e.target.value)}
          />
        </Field>
        <SwitchField
          id="tpl-research"
          label={t("tpl.research")}
          hint={t("tpl.research-hint")}
          checked={research}
          onChange={setResearch}
        />
      </div>
    </Modal>
  );
}

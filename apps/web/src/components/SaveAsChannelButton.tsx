"use client";

import { Tv } from "lucide-react";
import { useState } from "react";
import { createChannel, type Brief } from "@/lib/api";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { useT } from "@/lib/i18n";

/** Lấy cấu hình của project đang mở làm hồ sơ kênh cho các video sau. */
export function SaveAsChannelButton({
  brief,
  format,
}: {
  brief: Brief;
  format: { width: number; height: number; fps: number };
}) {
  const { t, tf } = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<string | null>(null);

  const close = () => {
    if (!saving) setOpen(false);
  };

  async function onSave() {
    if (saving || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const channel = await createChannel({ name: name.trim(), ...format, brief });
      setSavedAs(channel.name);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        small
        onClick={() => {
          setName("");
          setError(null);
          setSavedAs(null);
          setOpen(true);
        }}
      >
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
            <Button onClick={onSave} disabled={saving || !name.trim()}>
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error && <ErrorBanner message={t("channels.save-error")} detail={error} />}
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
        </div>
      </Modal>
    </div>
  );
}

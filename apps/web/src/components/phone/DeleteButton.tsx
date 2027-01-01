"use client";

/** Nút thùng rác + tấm hỏi lại. Xóa là mất thật nên luôn nói rõ mất gì, còn gì. */

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { BigButton, Problem, Sheet } from "@/components/phone/parts";
import { useT } from "@/lib/i18n";

export function DeleteButton({
  title,
  body,
  blocked,
  disabled,
  onDelete,
}: {
  title: string;
  body: string;
  /** Lý do chưa xóa được lúc này - có thì chỉ nói lý do, không cho bấm */
  blocked?: string;
  disabled?: boolean;
  /** Xóa và rời màn. Ném lỗi thì câu lỗi hiện ngay trong tấm hỏi */
  onDelete: () => Promise<void>;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  const close = () => {
    setOpen(false);
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        className="ph-round"
        aria-label={title}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Trash2 size={20} strokeWidth={2} aria-hidden="true" />
      </button>
      <Sheet title={title} open={open} onClose={close} dismissible={!busy}>
        <p>{blocked ?? body}</p>
        {error && <Problem title={t("ph.delete.error")} detail={error} />}
        {!blocked && (
          <BigButton tone="primary" busy={busy} onClick={() => void run()}>
            {t("common.delete")}
          </BigButton>
        )}
        <BigButton disabled={busy} onClick={close}>
          {t(blocked ? "common.close" : "ph.delete.keep")}
        </BigButton>
      </Sheet>
    </>
  );
}

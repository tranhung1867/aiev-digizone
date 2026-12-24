"use client";

/**
 * Nút đổi mã truy cập. Mã này mở toàn bộ dashboard và không tự hết hạn, nên lộ
 * link là phải có đường thu hồi mà không cần sửa .env bằng tay.
 */

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Modal } from "@/components/Modal";
import { rotateAccessCode } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function RotateAccessCode({ onRotated }: { onRotated: () => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await rotateAccessCode();
      setDone(true);
      setOpen(false);
      onRotated();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-[var(--text-muted)]">{t("tunnel.rotate-desc")}</p>
      <Button small variant="secondary" onClick={() => setOpen(true)}>
        <KeyRound size={13} strokeWidth={2} />
        {t("tunnel.rotate-title")}
      </Button>
      {done && <Banner tone="success" message={t("tunnel.rotate-done")} />}
      <Modal
        title={t("tunnel.rotate-title")}
        open={open}
        onClose={() => setOpen(false)}
        dismissible={!busy}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={busy} onClick={() => void confirm()}>
              {t("tunnel.rotate-title")}
            </Button>
          </>
        }
      >
        {error && <ErrorBanner message={t("tunnel.rotate-error")} detail={error} />}
        <p className="text-sm">{t("tunnel.rotate-confirm")}</p>
      </Modal>
    </div>
  );
}

"use client";

/**
 * Nút "Cài lên điện thoại" ở cuối menu, chỉ hiện trên màn hình điện thoại và
 * khi chưa cài. Android có hộp thoại cài của trình duyệt thì gọi thẳng; iPhone
 * không cho trang web tự mở hộp thoại đó nên phải chỉ từng bước.
 */

import { Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { CopyButton } from "@/components/CopyButton";
import { Modal } from "@/components/Modal";
import { getDashboardToken } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** Sự kiện riêng của Chromium, chưa có trong lib.dom */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

declare global {
  interface Window {
    /** Script trước-paint ở layout.tsx cất lại, vì sự kiện có thể tới trước React */
    __aievInstall?: Event;
  }
}

type Platform = "ios" | "other";

export function InstallAppButton({ onOpen }: { onOpen?: () => void }) {
  const { t } = useT();
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("other");
  const [token, setToken] = useState<string | null>(null);
  const [tempHost, setTempHost] = useState(false);

  useEffect(() => {
    const installed =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setShow(!installed);
    setPlatform(/iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : "other");
    setTempHost(window.location.hostname.endsWith(".trycloudflare.com"));
  }, []);

  if (!show) return null;

  async function start() {
    const event = window.__aievInstall as InstallPromptEvent | undefined;
    // Địa chỉ tạm thì luôn hiện hướng dẫn trước: cài xong mai là mở không được
    if (event && !tempHost) {
      window.__aievInstall = undefined; // mỗi sự kiện chỉ dùng được một lần
      await event.prompt();
      return;
    }
    setOpen(true);
    onOpen?.();
    getDashboardToken()
      .then(setToken)
      .catch(() => {});
  }

  const steps =
    platform === "ios"
      ? [t("install.ios-1"), t("install.ios-2"), t("install.ios-3")]
      : [t("install.other-1"), t("install.other-2"), t("install.other-3")];

  return (
    <div className="shell-phone-only">
      <Button variant="secondary" className="w-full" onClick={() => void start()}>
        <Smartphone size={16} strokeWidth={2} aria-hidden="true" />
        {t("install.button")}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("install.title")}
        footer={<Button onClick={() => setOpen(false)}>{t("common.close")}</Button>}
      >
        {tempHost && <Banner tone="danger" message={t("install.temp-host")} />}
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {token && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-meta text-[var(--text-muted)]">{t("install.code-hint")}</p>
            <CopyButton value={token} label={t("install.code-copy")} />
          </div>
        )}
      </Modal>
    </div>
  );
}

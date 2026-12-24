"use client";

import { Bell, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { ErrorBanner } from "@/components/ErrorBanner";
import { pushTest } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { disablePush, enablePush, pushEndpoint, pushState, type PushState } from "@/lib/push";

const WHY_NOT: Partial<Record<PushState, string>> = {
  insecure: "push.insecure",
  install: "push.install",
  blocked: "push.blocked",
  unsupported: "push.unsupported",
};

/** Bật/tắt "video xong thì báo" cho thiết bị đang mở, kèm nút gửi thử */
export function NotifyControl() {
  const { t, lang } = useT();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState(false);

  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState("off"));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setTested(false);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  if (state === null) return null;
  const why = WHY_NOT[state];

  return (
    <div className="flex flex-col gap-2">
      {why ? (
        <p className="text-sm text-[var(--text-muted)]">{t(why)}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {state === "off" ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run(async () => setState(await enablePush(lang)))}
            >
              {busy ? (
                <Loader2 size={15} strokeWidth={2} className="animate-spin" />
              ) : (
                <Bell size={15} strokeWidth={2} />
              )}
              {t("push.enable")}
            </Button>
          ) : (
            <>
              <span className="text-sm">{t("push.on")}</span>
              <Button
                variant="secondary"
                small
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const endpoint = await pushEndpoint();
                    if (endpoint) await pushTest(endpoint);
                    setTested(true);
                  })
                }
              >
                {t("push.test")}
              </Button>
              <Button
                variant="secondary"
                small
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await disablePush();
                    setState("off");
                  })
                }
              >
                {t("push.disable")}
              </Button>
            </>
          )}
        </div>
      )}
      {tested && <Banner tone="success" message={t("push.tested")} />}
      {error && <ErrorBanner message={t("push.error")} detail={error} />}
    </div>
  );
}

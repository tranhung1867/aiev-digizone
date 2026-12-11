"use client";

import { ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  deleteSocialKey,
  saveSocialKey,
  type SocialAccount,
  type SocialStatus,
} from "@/lib/api";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { LinkButton } from "@/components/LinkButton";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, errorText } from "./shared";

const ZERNIO_DASHBOARD = "https://zernio.com/dashboard";

/** Kết nối nhà cung cấp (API key) + danh sách tài khoản đã kết nối bên đó */
export function ConnectCard({
  status,
  accounts,
  accountsError,
  onChanged,
  onRefreshAccounts,
}: {
  status: SocialStatus;
  accounts: SocialAccount[] | null;
  accountsError: string | null;
  onChanged: () => void;
  onRefreshAccounts: () => void;
}) {
  const { t, tf } = useT();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSave() {
    if (!key.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveSocialKey(key.trim());
      setKey("");
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    if (busy || !window.confirm(t("social.connect.remove-confirm"))) return;
    setBusy(true);
    try {
      await deleteSocialKey();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!status.configured) {
    return (
      <Card title={t("social.connect.title")}>
        <div className="flex flex-col gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>{t("social.connect.step1")}</li>
            <li>{t("social.connect.step2")}</li>
            <li>{t("social.connect.step3")}</li>
          </ol>
          {error && <ErrorBanner message={error} />}
          <Field label={t("social.connect.key-label")} htmlFor="zernio-key" hint={t("social.connect.key-hint")}>
            <input
              id="zernio-key"
              type="password"
              autoComplete="off"
              className="input"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onSave()}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onSave} disabled={!key.trim() || busy}>
              {busy ? t("social.connect.checking") : t("social.connect.save")}
            </Button>
            <LinkButton href={ZERNIO_DASHBOARD} external>
              <ExternalLink size={16} strokeWidth={2} />
              {t("social.connect.open-zernio")}
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title={tf("social.accounts.title", { n: accounts?.length ?? 0 })}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="secondary" small onClick={onRefreshAccounts}>
            <RefreshCw size={14} strokeWidth={2} />
            {t("social.accounts.refresh")}
          </Button>
          <LinkButton href={ZERNIO_DASHBOARD} external small>
            <ExternalLink size={14} strokeWidth={2} />
            {t("social.accounts.add")}
          </LinkButton>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <ErrorBanner message={error} />}
        {accountsError && <ErrorBanner message={t("social.accounts.load-error")} detail={accountsError} />}
        {accounts && accounts.length === 0 && (
          <p className="text-sm text-[var(--text-muted)]">{t("social.accounts.empty")}</p>
        )}
        {accounts && accounts.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-3 rounded-lg border border-[var(--border)] px-3 py-2"
              >
                {a.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="h-8 w-8 shrink-0 rounded-full bg-[var(--bg-subtle)]" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{a.displayName}</p>
                  <p className="truncate text-meta text-[var(--text-muted)]">
                    {PLATFORM_LABEL[a.platform]}
                    {a.username ? ` · @${a.username}` : ""}
                  </p>
                </div>
                {(!a.active || a.needsReconnection) && (
                  <Badge tone="danger" label={t("social.accounts.reconnect")} />
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-meta text-[var(--text-muted)]">
          <span>{tf("social.connect.connected-as", { key: status.maskedKey ?? "" })}</span>
          <span>·</span>
          <span>{tf("social.connect.daily-cap", { n: status.dailyCap })}</span>
          <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-[var(--danger)]" onClick={onRemove}>
            <Trash2 size={13} strokeWidth={2} />
            {t("social.connect.remove")}
          </button>
        </div>
      </div>
    </Card>
  );
}

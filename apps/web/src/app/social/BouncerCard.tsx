"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getBouncerLog,
  getBouncerSettings,
  hideSocialComment,
  saveBouncerSettings,
  type BouncerMode,
  type BouncerSettings,
  type ModerationEntry,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { CheckboxField, Field } from "@/components/Field";
import { Segmented } from "@/components/Segmented";
import { TagInput } from "@/components/TagInput";
import { useT } from "@/lib/i18n";
import { CategoryBadge } from "./EngagementCard";
import { PLATFORM_LABEL, errorText } from "./shared";

/** Bộ lọc bình luận độc hại: chế độ, từ khóa chặn, đối thủ + nhật ký ẩn/bỏ ẩn */
export function BouncerCard() {
  const { t, lang } = useT();
  const [settings, setSettings] = useState<BouncerSettings | null>(null);
  const [log, setLog] = useState<ModerationEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const locale = lang === "en" ? "en-GB" : "vi-VN";

  const loadLog = useCallback(async () => {
    try {
      setLog((await getBouncerLog()).log);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    getBouncerSettings()
      .then((r) => setSettings(r.settings))
      .catch((e) => setError(errorText(e)));
    loadLog();
  }, [loadLog]);

  function patch(p: Partial<BouncerSettings>) {
    setSettings((s) => (s ? { ...s, ...p } : s));
    setSaved(false);
  }

  async function save() {
    if (!settings || busy) return;
    setBusy(true);
    try {
      setSettings((await saveBouncerSettings(settings)).settings);
      setSaved(true);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function unhide(key: string) {
    try {
      await hideSocialComment(key, false);
      loadLog();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card title={t("social.bouncer.title")}>
        {error && <ErrorBanner message={error} />}
        {settings && (
          <div className="flex flex-col gap-4">
            <Field label={t("social.bouncer.mode")} hint={t(`social.bouncer.mode.${settings.mode}.hint`)}>
              <Segmented
                label={t("social.bouncer.mode")}
                value={settings.mode}
                onChange={(m: BouncerMode) => patch({ mode: m })}
                options={(["off", "suggest", "auto"] as BouncerMode[]).map((m) => ({
                  value: m,
                  label: t(`social.bouncer.mode.${m}`),
                }))}
              />
            </Field>
            {settings.mode === "auto" && (
              <Field label={t("social.bouncer.confidence")} hint={t("social.bouncer.confidence-hint")}>
                <Segmented
                  label={t("social.bouncer.confidence")}
                  value={String(settings.minConfidence)}
                  onChange={(v) => patch({ minConfidence: Number(v) })}
                  options={["0.8", "0.85", "0.9", "0.95"].map((v) => ({ value: v, label: `${Math.round(Number(v) * 100)}%` }))}
                />
              </Field>
            )}
            <Banner tone="muted" message={t("social.bouncer.safety")} />
            <Field label={t("social.bouncer.block")} htmlFor="bouncer-block" hint={t("social.bouncer.block-hint")}>
              <TagInput id="bouncer-block" tags={settings.customBlock} onChange={(v) => patch({ customBlock: v })} />
            </Field>
            <Field label={t("social.bouncer.competitors")} htmlFor="bouncer-comp" hint={t("social.bouncer.competitors-hint")}>
              <TagInput id="bouncer-comp" tags={settings.competitors} onChange={(v) => patch({ competitors: v })} />
            </Field>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label={t("social.bouncer.brand")} htmlFor="bouncer-brand">
                <input id="bouncer-brand" className="input" value={settings.brand} onChange={(e) => patch({ brand: e.target.value })} />
              </Field>
              <Field label={t("social.bouncer.tone")} htmlFor="bouncer-tone">
                <input id="bouncer-tone" className="input" value={settings.tone} onChange={(e) => patch({ tone: e.target.value })} />
              </Field>
            </div>
            <CheckboxField
              id="bouncer-ai"
              label={t("social.bouncer.ai")}
              hint={t("social.bouncer.ai-hint")}
              checked={settings.aiClassify}
              onChange={(v) => patch({ aiClassify: v })}
            />
            <div className="flex items-center gap-2">
              <Button onClick={save} disabled={busy}>
                {t("social.bouncer.save")}
              </Button>
              {saved && <span className="text-meta text-[var(--text-muted)]">{t("social.bouncer.saved")}</span>}
            </div>
          </div>
        )}
      </Card>

      <Card title={t("social.bouncer.log")}>
        {log.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">{t("social.bouncer.log-empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2 text-meta">
                <span className="text-[var(--text-muted)]">
                  {new Date(e.at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
                </span>
                <CategoryBadge category={e.category} />
                <span className="font-semibold">
                  {t(`social.bouncer.action.${e.action}`)} · {t(`social.bouncer.actor.${e.actor}`)}
                  {!e.ok && ` · ${t("social.bouncer.failed")}`}
                </span>
                <span className="text-[var(--text-muted)]">{e.platform ? PLATFORM_LABEL[e.platform as keyof typeof PLATFORM_LABEL] : ""}</span>
                <span className="min-w-0 flex-1 truncate" title={e.message}>
                  {e.authorName}: {e.message}
                </span>
                {e.action === "hide" && e.ok && (
                  <Button small variant="secondary" onClick={() => unhide(e.commentKey)}>
                    {t("social.eng.unhide")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

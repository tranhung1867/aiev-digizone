"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { OptionCard, OptionCardGroup } from "@/components/OptionCard";
import {
  getSpeechSettings,
  updateSpeechSettings,
  type SpeechProvider,
  type SpeechSettings,
} from "@/lib/api";
import { useT } from "@/lib/i18n";

const PROVIDERS: SpeechProvider[] = ["local", "tinyasr", "gemini", "soniox"];

/** Chọn máy chép lời cho nút Nói - lưu trên server nên áp dụng cho mọi thiết bị */
export function SpeechProviderCard() {
  const { t } = useT();
  const [settings, setSettings] = useState<SpeechSettings | null>(null);
  const [error, setError] = useState<{ message: string; detail: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSpeechSettings()
      .then(setSettings)
      .catch((e) =>
        setError({
          message: t("config.load-error"),
          detail: e instanceof Error ? e.message : String(e),
        })
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choose(provider: SpeechProvider) {
    setSaving(true);
    setError(null);
    try {
      setSettings(await updateSpeechSettings(provider));
    } catch (e) {
      setError({
        message: t("config.save-error"),
        detail: e instanceof Error ? e.message : String(e),
      });
    }
    setSaving(false);
  }

  return (
    <Card title={t("speech.provider")}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--text-muted)]">{t("speech.provider-desc")}</p>
        {error && <ErrorBanner message={error.message} detail={error.detail} />}
        {settings && (
          <OptionCardGroup
            label={t("speech.provider")}
            className="grid-cols-1 sm:grid-cols-2"
          >
            {PROVIDERS.map((p) => {
              const ready = settings.available.includes(p);
              return (
                <OptionCard
                  key={p}
                  selected={settings.provider === p}
                  disabled={saving || !ready}
                  onSelect={() => void choose(p)}
                  title={t(`speech.provider.${p}`)}
                  description={t(`speech.provider.${p}-desc`)}
                  badge={!ready && <Badge tone="muted" label={t("speech.provider-no-key")} />}
                />
              );
            })}
          </OptionCardGroup>
        )}
      </div>
    </Card>
  );
}

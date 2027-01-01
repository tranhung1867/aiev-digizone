"use client";

/** Kênh: bảy cài đặt hay đổi, việc sau khi đăng, và lối sang bản đầy đủ. */

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { InstallAppButton } from "@/components/InstallAppButton";
import { NotifyControl } from "@/components/NotifyControl";
import { usePhone } from "@/components/phone/context";
import {
  BigButton,
  ChannelSheet,
  Problem,
  Row,
  Sheet,
  useOpenFull,
} from "@/components/phone/parts";
import {
  DEFAULT_SETTINGS,
  SettingSheet,
  useSettingValue,
  type SettingKey,
} from "@/components/phone/settings";
import { Skeleton } from "@/components/Skeleton";
import { createChannel, updateChannel } from "@/lib/api";
import { FAVICON } from "@/lib/brand";
import { useT } from "@/lib/i18n";

const KEYS: SettingKey[] = ["frame", "voice", "style", "subtitles", "images", "model", "finish"];
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PhoneChannel() {
  const { t } = useT();
  const { channels, channel, putChannel, pickChannel, showToast } = usePhone();
  const openFull = useOpenFull();
  const settingValue = useSettingValue();
  const [which, setWhich] = useState<SettingKey | null>(null);
  const [picking, setPicking] = useState(false);
  const [notify, setNotify] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      showToast(t("ph.channel.saved"));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };

  const many = (channels?.length ?? 0) > 1;
  return (
    <>
      <header className="ph-top">
        <h1 className="ph-h1">{t("ph.tab.channel")}</h1>
      </header>
      <div className="ph-scroll">
        {error && <Problem title={t("channels.save-error")} detail={error} />}
        {channels === null ? (
          <Skeleton className="h-80 w-full" />
        ) : !channel ? (
          <section className="ph-section">
            <p>{t("ph.channel.none")}</p>
            <input
              className="ph-input"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("channels.name-placeholder")}
              aria-label={t("channels.name")}
            />
            <BigButton
              tone="primary"
              busy={busy}
              disabled={!name.trim()}
              onClick={() =>
                void save(async () => {
                  const next = await createChannel({ name: name.trim() });
                  putChannel(next);
                  pickChannel(next.id);
                })
              }
            >
              {t("channels.create")}
            </BigButton>
          </section>
        ) : (
          <>
            <button
              type="button"
              className="ph-note flex items-center gap-4 text-left"
              disabled={!many}
              onClick={() => setPicking(true)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={FAVICON} alt="" className="h-12 w-12 shrink-0 object-contain" />
              <span className="ph-row-main">
                <span className="ph-h2 truncate">{channel.name}</span>
                {(many || channel.description) && (
                  <span className="ph-meta ph-clamp">
                    {many ? t("ph.channel.tap") : channel.description}
                  </span>
                )}
              </span>
              {many && <ChevronDown size={20} strokeWidth={2} className="shrink-0" aria-hidden="true" />}
            </button>

            <section className="ph-section">
              <h2 className="ph-h2">{t("ph.channel.settings")}</h2>
              <div>
                {KEYS.map((key) => (
                  <Row
                    key={key}
                    label={t(`ph.set.${key}`)}
                    value={settingValue(key, channel)}
                    disabled={busy}
                    onClick={() => setWhich(key)}
                  />
                ))}
                <Row label={t("ph.channel.more")} onClick={() => openFull()} />
              </div>
            </section>
          </>
        )}

        <section className="ph-section">
          <h2 className="ph-h2">{t("ph.channel.after")}</h2>
          <div>
            <Row label={t("ph.channel.comments")} onClick={() => openFull("/social?tab=engagement")} />
            <Row label={t("ph.channel.report")} onClick={() => openFull("/social?tab=report")} />
          </div>
        </section>

        <section className="ph-section">
          <h2 className="ph-h2">{t("ph.channel.other")}</h2>
          <div>
            <Row label={t("ph.channel.notify")} onClick={() => setNotify(true)} />
            <Row
              label={t("ph.full.open")}
              hint={t("ph.full.hint")}
              onClick={() => openFull("/")}
            />
          </div>
          <InstallAppButton />
        </section>
      </div>

      <ChannelSheet open={picking} onClose={() => setPicking(false)} />
      <SettingSheet
        which={which}
        value={channel ?? DEFAULT_SETTINGS}
        scope={t("ph.channel.scope")}
        onClose={() => setWhich(null)}
        onPick={({ brief, ...rest }) => {
          if (!channel) return;
          // Gửi nguyên brief: chỉ thay đúng ô vừa chọn, mọi cài đặt khác của kênh giữ nguyên
          void save(async () =>
            putChannel(
              await updateChannel(channel.id, {
                ...rest,
                ...(brief ? { brief: { ...channel.brief, ...brief } } : {}),
              })
            )
          );
        }}
      />
      <Sheet title={t("ph.channel.notify")} open={notify} onClose={() => setNotify(false)}>
        <p className="ph-meta">{t("ph.build.put-away-hint")}</p>
        <NotifyControl />
      </Sheet>
    </>
  );
}

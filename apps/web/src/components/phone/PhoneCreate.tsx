"use client";

/** "Video mới": đưa clip, nói một câu, bấm dựng. Còn lại kênh đã nhớ. */

import { Camera, Images, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BriefWarnings } from "@/components/BriefWarnings";
import { DEFAULT_BRIEF } from "@/components/BriefFields";
import { DictateButton } from "@/components/DictateButton";
import { usePhone } from "@/components/phone/context";
import { BigButton, ChannelSheet, Problem, TopBar } from "@/components/phone/parts";
import {
  DEFAULT_SETTINGS,
  SettingSheet,
  useSettingValue,
  type SettingKey,
  type Settings,
} from "@/components/phone/settings";
import type { Brief } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useQuickCreate } from "@/lib/useQuickCreate";

const REQUEST_MAX = 4000;
/** Model AI đi theo kênh; đổi riêng từng video thì dùng bản đầy đủ */
const KEYS: SettingKey[] = ["frame", "voice", "style", "subtitles", "images", "finish"];

interface Changes {
  width?: number;
  height?: number;
  brief?: Partial<Brief>;
}

/** Khung hình đầu của clip vừa chọn - đọc ngay trên máy, chưa tải lên */
function ClipThumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  const { type, name } = file;
  return (
    <span className="ph-thumb h-28 w-[84px]">
      {url && type.startsWith("video/") ? (
        <video src={`${url}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-label={name} />
      ) : url && type.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} />
      ) : (
        <span className="break-all p-2 text-xs">{name}</span>
      )}
    </span>
  );
}

export function PhoneCreate() {
  const { t, tf } = useT();
  const { refresh } = usePhone();
  const quick = useQuickCreate();
  const { channel, channels, files, request, busy, percent, locked, projectId } = quick;
  const [changes, setChanges] = useState<Changes>({});
  const [which, setWhich] = useState<SettingKey | null>(null);
  const [picking, setPicking] = useState(false);
  const settingValue = useSettingValue();
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const base: Settings = channel ?? DEFAULT_SETTINGS;
  const settings: Settings = {
    width: changes.width ?? base.width,
    height: changes.height ?? base.height,
    brief: { ...base.brief, ...changes.brief },
    ai: base.ai,
  };
  const changed = (key: SettingKey) => settingValue(key, settings) !== settingValue(key, base);
  const ready = files.length > 0 || request.trim() !== "";

  async function start() {
    await quick.run(true, changes);
    void refresh();
  }

  return (
    <>
      <TopBar title={t("ph.new.title")} back="/" close />
      <div className="ph-scroll">
        {quick.error && (
          <Problem
            title={t(projectId ? "ph.new.error-resume" : "ph.new.error")}
            detail={quick.error}
          />
        )}

        <section className="ph-section">
          <h2 className="ph-h2">{t("ph.new.clips")}</h2>
          {files.length === 0 ? (
            <>
              <div className="flex gap-3">
                <button type="button" className="ph-tile" onClick={() => library.current?.click()}>
                  <Images size={28} strokeWidth={1.7} aria-hidden="true" />
                  {t("ph.new.pick")}
                </button>
                <button type="button" className="ph-tile" onClick={() => camera.current?.click()}>
                  <Camera size={28} strokeWidth={1.7} aria-hidden="true" />
                  {t("ph.new.film")}
                </button>
              </div>
              <p className="ph-meta">{t("ph.new.no-clip")}</p>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {files.map((f, i) => (
                <ClipThumb key={`${f.name}-${i}`} file={f} />
              ))}
              {busy === null && (
                <>
                  <button
                    type="button"
                    className="ph-thumb h-28 w-[84px]"
                    aria-label={t("ph.new.add")}
                    onClick={() => library.current?.click()}
                  >
                    <Plus size={24} strokeWidth={2} />
                  </button>
                  {projectId === null && (
                    <button
                      type="button"
                      className="ph-link"
                      data-tone="muted"
                      onClick={() => quick.setFiles([])}
                    >
                      {t("ph.new.clear")}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          <input
            ref={library}
            type="file"
            multiple
            accept="video/*,image/*"
            className="hidden"
            onChange={(e) => {
              quick.addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={camera}
            type="file"
            accept="video/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              quick.addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </section>

        <section className="ph-section">
          <label htmlFor="ph-request" className="ph-h2">
            {t("ph.new.request")}
          </label>
          <textarea
            id="ph-request"
            className="ph-input"
            rows={quick.idea ? 7 : 3}
            maxLength={REQUEST_MAX}
            value={request}
            disabled={locked}
            onChange={(e) => quick.setRequest(e.target.value)}
            placeholder={t("ph.new.request-placeholder")}
          />
          <div className="ph-dictate">
            <DictateButton
              label={t("ph.talk")}
              disabled={locked}
              onText={(text) =>
                quick.setRequest((cur) =>
                  [cur.trim(), text].filter(Boolean).join(" ").slice(0, REQUEST_MAX)
                )
              }
            />
          </div>
          <BriefWarnings brief={{ ...DEFAULT_BRIEF, ...settings.brief }} extraText={request} />
        </section>

        <section className="ph-section">
          <div className="flex flex-col gap-1">
            <h2 className="ph-h2">
              {channel ? tf("ph.new.channel", { name: channel.name }) : t("ph.new.no-channel")}
            </h2>
            <p className="ph-meta">{t("ph.new.channel-hint")}</p>
          </div>
          <div className="ph-chips">
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className="ph-chip"
                data-changed={changed(key)}
                disabled={locked}
                aria-label={`${t(`ph.set.${key}`)}: ${settingValue(key, settings)}`}
                onClick={() => setWhich(key)}
              >
                <span className="truncate">{settingValue(key, settings)}</span>
              </button>
            ))}
          </div>
          {(channels?.length ?? 0) > 1 && !locked && (
            <button type="button" className="ph-link self-start" onClick={() => setPicking(true)}>
              {t("ph.channel.change")}
            </button>
          )}
        </section>
      </div>

      <footer className="ph-foot">
        {busy && (
          <p className="ph-meta text-center" role="status">
            {t("ph.new.keep-open")}
          </p>
        )}
        <BigButton
          tone="primary"
          disabled={!quick.canCreate}
          busy={busy !== null}
          onClick={() => void start()}
        >
          {busy
            ? percent !== null
              ? `${busy} ${percent}%`
              : busy
            : !ready
              ? t("ph.new.need")
              : t(projectId ? "ph.new.resume" : "ph.new.build")}
        </BigButton>
      </footer>

      <SettingSheet
        which={which}
        value={settings}
        scope={t("ph.new.scope")}
        onClose={() => setWhich(null)}
        onPick={({ width, height, brief }) =>
          setChanges((cur) => ({
            width: width ?? cur.width,
            height: height ?? cur.height,
            brief: { ...cur.brief, ...brief },
          }))
        }
      />
      <ChannelSheet
        open={picking}
        onClose={() => setPicking(false)}
        onPicked={(id) => {
          quick.pickChannel(id);
          // Chip vừa đổi là so với kênh cũ - sang kênh khác thì bắt đầu lại từ kênh đó
          setChanges({});
        }}
      />
    </>
  );
}

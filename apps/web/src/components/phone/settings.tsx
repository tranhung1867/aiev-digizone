"use client";

/**
 * Bảy cài đặt dựng video hay đổi nhất, mỗi cái một dòng + một tấm chọn. Dùng ở
 * hai chỗ: hồ sơ kênh (đổi cho mọi video sau) và "Video mới" (đổi riêng một
 * video). Các cài đặt còn lại của hồ sơ kênh giữ nguyên, sửa ở bản đầy đủ.
 */

import { Loader2, Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_BRIEF } from "@/components/BriefFields";
import { useClaudeModels, useProviders } from "@/components/ModelPicker";
import { Problem, RadioRow, Sheet } from "@/components/phone/parts";
import { Skeleton } from "@/components/Skeleton";
import { describeVoice } from "@/components/VoicePicker";
import {
  getTtsEngines,
  getTtsVoices,
  getVideoStyles,
  previewTtsVoice,
  type AiChoice,
  type Brief,
  type TtsVoice,
  type VideoStyle,
} from "@/lib/api";
import { useT } from "@/lib/i18n";

export interface Settings {
  width: number;
  height: number;
  brief: Pick<
    Brief,
    | "narrationMode"
    | "narrationVoice"
    | "videoStyleEnabled"
    | "videoStyleId"
    | "subtitles"
    | "autoIllustrations"
    | "finishMode"
  >;
  ai: AiChoice | null;
}

export type SettingKey = "frame" | "voice" | "style" | "subtitles" | "images" | "model" | "finish";

export const DEFAULT_SETTINGS: Settings = {
  width: 1080,
  height: 1920,
  brief: { ...DEFAULT_BRIEF, finishMode: "draft" },
  ai: null,
};

const FRAMES = [
  { width: 1080, height: 1920, label: "ph.frame.vertical" },
  { width: 1920, height: 1080, label: "ph.frame.horizontal" },
  { width: 1080, height: 1080, label: "ph.frame.square" },
  { width: 1080, height: 1350, label: "ph.frame.portrait" },
];

// Danh mục đổi rất ít: tải một lần cho cả phiên. Hỏng thì bỏ nhớ để lần sau tải lại.
let catalog: Promise<{ voices: TtsVoice[]; styles: VideoStyle[] }> | null = null;
function loadCatalog() {
  catalog ??= Promise.all([getTtsEngines(), getTtsVoices(), getVideoStyles()]).then(
    ([engines, voices, styles]) => ({
      // Giọng của engine máy này chưa chạy được thì đừng mời chọn
      voices: voices.filter((v) => engines.find((e) => e.engine === v.engine)?.available),
      styles,
    })
  );
  catalog.catch(() => {
    catalog = null;
  });
  return catalog;
}

export function useCatalog() {
  const [data, setData] = useState<{ voices: TtsVoice[]; styles: VideoStyle[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadCatalog()
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);
  return { data, error };
}

function useModels() {
  const { providers } = useProviders();
  const { models, load } = useClaudeModels();
  return { models: models ?? providers?.find((p) => p.id === "claude")?.models ?? [], load };
}

/** Giá trị đang chọn, viết ngắn để nằm trong chip / cuối dòng */
export function useSettingValue(): (key: SettingKey, s: Settings) => string {
  const { t } = useT();
  const { data } = useCatalog();
  const { models } = useModels();
  return (key, s) => {
    const { brief } = s;
    switch (key) {
      case "frame": {
        const f = FRAMES.find((x) => x.width === s.width && x.height === s.height);
        return f ? t(f.label) : `${s.width}×${s.height}`;
      }
      case "voice": {
        if (brief.narrationMode !== "tts") return t("ph.voice.none");
        const { engine, name } = brief.narrationVoice;
        return data?.voices.find((v) => v.engine === engine && v.name === name)?.title ?? name;
      }
      case "style":
        if (!brief.videoStyleEnabled || !brief.videoStyleId) return t("ph.style.none");
        return data?.styles.find((x) => x.id === brief.videoStyleId)?.name ?? brief.videoStyleId;
      case "subtitles":
        return t(brief.subtitles ? "ph.subtitles.on" : "ph.subtitles.off");
      case "images":
        return t(brief.autoIllustrations ? "ph.images.on" : "ph.images.off");
      case "model": {
        const id = s.ai?.model;
        return id ? (models.find((m) => m.id === id)?.label ?? id) : t("ph.model.auto");
      }
      case "finish":
        return t(brief.finishMode === "final" ? "ph.finish.final" : "ph.finish.draft");
    }
  };
}

export function SettingSheet({
  which,
  value,
  scope,
  onPick,
  onClose,
}: {
  /** null = đóng */
  which: SettingKey | null;
  value: Settings;
  /** Câu nói rõ đổi ở đây ảnh hưởng tới video nào */
  scope: string;
  onPick: (patch: { width?: number; height?: number; brief?: Partial<Brief>; ai?: AiChoice | null }) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const pick: typeof onPick = (patch) => {
    onPick(patch);
    onClose();
  };
  const { brief } = value;
  return (
    <Sheet title={which ? t(`ph.set.${which}`) : ""} open={which !== null} onClose={onClose}>
      <p className="ph-meta">{scope}</p>
      <div role="radiogroup" aria-label={which ? t(`ph.set.${which}`) : undefined}>
        {which === "frame" &&
          FRAMES.map((f) => (
            <RadioRow
              key={f.label}
              label={t(f.label)}
              hint={t(`${f.label}-hint`)}
              checked={f.width === value.width && f.height === value.height}
              onClick={() => pick({ width: f.width, height: f.height })}
            />
          ))}
        {which === "subtitles" &&
          [true, false].map((on) => (
            <RadioRow
              key={String(on)}
              label={t(on ? "ph.subtitles.on" : "ph.subtitles.off")}
              checked={brief.subtitles === on}
              onClick={() => pick({ brief: { subtitles: on } })}
            />
          ))}
        {which === "images" &&
          [true, false].map((on) => (
            <RadioRow
              key={String(on)}
              label={t(on ? "ph.images.on" : "ph.images.off")}
              hint={t(on ? "ph.images.on-hint" : "ph.images.off-hint")}
              checked={brief.autoIllustrations === on}
              onClick={() => pick({ brief: { autoIllustrations: on } })}
            />
          ))}
        {which === "finish" &&
          (["draft", "final"] as const).map((mode) => (
            <RadioRow
              key={mode}
              label={t(`ph.finish.${mode}`)}
              hint={t(`ph.finish.${mode}-hint`)}
              checked={(brief.finishMode ?? "draft") === mode}
              onClick={() => pick({ brief: { finishMode: mode } })}
            />
          ))}
        {which === "model" && <ModelOptions value={value.ai} onPick={(ai) => pick({ ai })} />}
        {which === "voice" && <VoiceOptions brief={brief} onPick={(b) => pick({ brief: b })} />}
        {which === "style" && <StyleOptions brief={brief} onPick={(b) => pick({ brief: b })} />}
      </div>
    </Sheet>
  );
}

function ModelOptions({
  value,
  onPick,
}: {
  value: AiChoice | null;
  onPick: (ai: AiChoice | null) => void;
}) {
  const { t } = useT();
  const { models, load } = useModels();
  useEffect(() => {
    void load();
  }, [load]);
  const effort = value?.effort ?? null;
  const set = (model: string | null) => onPick(model || effort ? { model, effort } : null);
  return (
    <>
      <RadioRow label={t("ph.model.auto")} checked={!value?.model} onClick={() => set(null)} />
      {models.map((m) => (
        <RadioRow
          key={m.id}
          label={m.label}
          checked={m.id === value?.model}
          onClick={() => set(m.id)}
        />
      ))}
    </>
  );
}

function VoiceOptions({
  brief,
  onPick,
}: {
  brief: Settings["brief"];
  onPick: (b: Partial<Brief>) => void;
}) {
  const { t, lang } = useT();
  const { data, error } = useCatalog();
  const [playing, setPlaying] = useState<{ key: string; loading: boolean } | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const turn = useRef(0);

  function stop() {
    turn.current++;
    if (audio.current) {
      audio.current.pause();
      URL.revokeObjectURL(audio.current.src);
      audio.current = null;
    }
    setPlaying(null);
  }
  // Đóng tấm chọn là im ngay
  useEffect(
    () => () => {
      turn.current++;
      audio.current?.pause();
    },
    []
  );

  async function play(v: TtsVoice, key: string) {
    stop();
    const mine = turn.current;
    setPlayError(null);
    setPlaying({ key, loading: true });
    try {
      const blob = await previewTtsVoice({ voice: v.name, engine: v.engine, uiLang: lang });
      if (turn.current !== mine) return;
      const el = new Audio(URL.createObjectURL(blob));
      audio.current = el;
      el.onended = stop;
      await el.play();
      setPlaying({ key, loading: false });
    } catch (e) {
      if (turn.current !== mine) return;
      setPlaying(null);
      setPlayError(e instanceof Error ? e.message : String(e));
    }
  }

  const voice = brief.narrationVoice;
  return (
    <>
      <RadioRow
        label={t("ph.voice.none")}
        hint={t("ph.voice.none-hint")}
        checked={brief.narrationMode !== "tts"}
        onClick={() => onPick({ narrationMode: "none" })}
      />
      {error && <Problem title={t("ph.catalog-error")} detail={error} />}
      {playError && <Problem title={t("ph.voice.play-error")} detail={playError} />}
      {!data && !error && <Skeleton className="mt-3 h-40 w-full" />}
      {data?.voices.map((v) => {
        const key = `${v.engine}/${v.name}`;
        const on = playing?.key === key;
        return (
          <div key={key} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <RadioRow
                label={v.title}
                hint={describeVoice(v, t)}
                checked={
                  brief.narrationMode === "tts" &&
                  voice.name === v.name &&
                  (voice.engine ?? "gemini") === v.engine
                }
                onClick={() =>
                  onPick({
                    narrationMode: "tts",
                    // Model chỉ đúng với engine của nó
                    narrationVoice: {
                      ...voice,
                      engine: v.engine,
                      name: v.name,
                      model: voice.engine === v.engine ? voice.model : null,
                    },
                  })
                }
              />
            </div>
            <button
              type="button"
              className="ph-round"
              aria-label={`${t(on ? "ph.voice.stop" : "ph.voice.play")} ${v.title}`}
              onClick={() => (on ? stop() : void play(v, key))}
            >
              {on && playing?.loading ? (
                <Loader2 size={18} strokeWidth={2} className="animate-spin" />
              ) : on ? (
                <Square size={16} strokeWidth={2} />
              ) : (
                <Play size={18} strokeWidth={2} />
              )}
            </button>
          </div>
        );
      })}
    </>
  );
}

function StyleOptions({
  brief,
  onPick,
}: {
  brief: Settings["brief"];
  onPick: (b: Partial<Brief>) => void;
}) {
  const { t } = useT();
  const { data, error } = useCatalog();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const on = brief.videoStyleEnabled && brief.videoStyleId;
  return (
    <>
      <input
        className="ph-input mb-2"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("ph.style.search")}
        aria-label={t("ph.style.search")}
      />
      <RadioRow
        label={t("ph.style.none")}
        hint={t("ph.style.none-hint")}
        checked={!on}
        onClick={() => onPick({ videoStyleEnabled: false })}
      />
      {error && <Problem title={t("ph.catalog-error")} detail={error} />}
      {!data && !error && <Skeleton className="mt-3 h-40 w-full" />}
      {data?.styles
        .filter((s) => !q || `${s.name} ${s.motion}`.toLowerCase().includes(q))
        .map((s) => (
          <RadioRow
            key={s.id}
            label={s.name}
            hint={s.motion}
            checked={on === s.id}
            onClick={() => onPick({ videoStyleEnabled: true, videoStyleId: s.id })}
          />
        ))}
    </>
  );
}

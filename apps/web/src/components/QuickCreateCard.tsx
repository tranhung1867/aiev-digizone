"use client";

/**
 * TẠO VIDEO NHANH: chọn kênh, thả clip, gõ một câu, bấm dựng.
 *
 * Mọi cấu hình còn lại lấy từ hồ sơ kênh. Các bước chạy nằm ở lib/useQuickCreate.ts,
 * dùng chung với màn "Video mới" trên điện thoại.
 */

import { Film, FolderUp, Loader2, Settings2, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { BriefWarnings } from "@/components/BriefWarnings";
import { DictateButton } from "@/components/DictateButton";
import { DEFAULT_BRIEF } from "@/components/BriefFields";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { FilterChip } from "@/components/Toolbar";
import { formatBytes } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useQuickCreate } from "@/lib/useQuickCreate";

export function QuickCreateCard() {
  const { t, tf } = useT();
  const {
    channels,
    channel,
    pickChannel,
    idea,
    files,
    setFiles,
    addFiles,
    isUploaded,
    request,
    setRequest,
    busy,
    percent,
    error,
    projectId,
    locked,
    canCreate,
    run,
  } = useQuickCreate();
  const channelId = channel?.id ?? null;
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Card
      title={t("quick.title")}
      actions={
        <Link href="/channels">
          <Button variant="secondary" small>
            <Settings2 size={13} strokeWidth={2} />
            {t("quick.manage-channels")}
          </Button>
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        {error && (
          <ErrorBanner
            message={projectId ? t("quick.error-resume") : t("quick.error")}
            detail={error}
          />
        )}

        {channels !== null &&
          (channels.length > 0 ? (
            <Field label={t("quick.channel")}>
              <div className="flex flex-wrap gap-2">
                {channels.map((c) => (
                  <FilterChip
                    key={c.id}
                    active={c.id === channelId}
                    onClick={() => !locked && pickChannel(c.id)}
                  >
                    {c.name}
                  </FilterChip>
                ))}
              </div>
            </Field>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              {t("quick.no-channel")}{" "}
              <Link
                href="/channels"
                className="font-medium text-[var(--primary)] hover:underline"
              >
                {t("quick.create-channel")}
              </Link>
            </p>
          ))}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (busy === null) addFiles(e.dataTransfer.files);
            }}
            className={`flex min-h-32 flex-col justify-center gap-2 rounded-[var(--radius)] border border-dashed p-3 transition-colors duration-150 ${
              dragOver
                ? "border-[var(--primary)] bg-[var(--primary-soft)]"
                : "border-[var(--border)] bg-[var(--bg-subtle)]"
            }`}
          >
            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm">
                <Film
                  size={15}
                  strokeWidth={1.75}
                  className="shrink-0 text-[var(--text-muted)]"
                />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-meta text-[var(--text-muted)]">
                  {formatBytes(f.size)}
                </span>
                <IconButton
                  label={tf("quick.remove-file", { name: f.name })}
                  size="sm"
                  disabled={busy !== null || isUploaded(f)}
                  onClick={() => setFiles((cur) => cur.filter((x) => x !== f))}
                >
                  <Trash2 size={13} strokeWidth={2} />
                </IconButton>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-sm text-[var(--text-muted)]">
                {t("assets.drag-hint")}
              </span>
              <Button
                variant="secondary"
                small
                disabled={busy !== null}
                onClick={() => inputRef.current?.click()}
              >
                <FolderUp size={14} strokeWidth={2} />
                {t("quick.choose-clip")}
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="video/*,image/*,audio/*,.insv"
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          <Field
            label={t("quick.request")}
            htmlFor="quick-request"
            hint={files.length === 0 ? t("quick.request-hint-no-clip") : undefined}
          >
            <textarea
              id="quick-request"
              className="input"
              rows={idea ? 8 : 3}
              maxLength={4000}
              value={request}
              disabled={locked}
              onChange={(e) => setRequest(e.target.value)}
              placeholder={t("quick.request-placeholder")}
            />
            <div className="mt-2">
              <DictateButton
                disabled={locked}
                onText={(text) =>
                  setRequest((cur) =>
                    [cur.trim(), text].filter(Boolean).join(" ").slice(0, 4000)
                  )
                }
              />
            </div>
          </Field>
        </div>

        <BriefWarnings
          brief={{ ...DEFAULT_BRIEF, ...(channel?.brief ?? {}) }}
          extraText={request}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!canCreate} onClick={() => run(true)}>
            {busy ? (
              <Loader2 size={15} strokeWidth={2} className="animate-spin" />
            ) : (
              <Sparkles size={15} strokeWidth={2} />
            )}
            {busy ?? (projectId ? t("quick.resume") : t("quick.build"))}
          </Button>
          <Button variant="secondary" disabled={!canCreate} onClick={() => run(false)}>
            {t("quick.only-create")}
          </Button>
          {percent !== null && (
            <span className="text-meta text-[var(--text-muted)]">
              {tf("upload.receiving", { percent })}
            </span>
          )}
          {channel && busy === null && (
            <span className="text-meta text-[var(--text-muted)]">
              {channel.width}×{channel.height} ·{" "}
              {channel.brief.finishMode === "final"
                ? t("project.mode.final")
                : t("project.mode.draft")}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

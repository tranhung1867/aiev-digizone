"use client";

/**
 * TẠO VIDEO NHANH: chọn kênh, thả clip, gõ một câu, bấm dựng.
 *
 * Mọi cấu hình còn lại lấy từ hồ sơ kênh. Card này chỉ nối các API sẵn có theo
 * thứ tự: tạo project (kèm channelId) → tải file → mở phiên AI. Hỏng giữa chừng
 * thì GIỮ project và các file đã lên, bấm lại là làm tiếp chứ không tạo project
 * thứ hai.
 */

import { Film, FolderUp, Loader2, Settings2, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  createProject,
  getChannels,
  getIdea,
  startProjectEdit,
  updateIdea,
  uploadAsset,
  type Channel,
  type Idea,
} from "@/lib/api";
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
import { requestFromIdea } from "@/lib/ideaScript";
import { useT } from "@/lib/i18n";
import { useUploadEvents } from "@/lib/useEvents";

const LAST_CHANNEL_KEY = "aiev-last-channel";
const NAME_MAX = 60;

/** Tên project: câu yêu cầu cắt ở ranh giới từ, không có câu thì tên file. */
function projectNameOf(request: string, files: File[]): string {
  const line = request.split("\n")[0].trim();
  if (line.length > 0) {
    if (line.length <= NAME_MAX) return line;
    const cut = line.slice(0, NAME_MAX);
    const space = cut.lastIndexOf(" ");
    return (space > 20 ? cut.slice(0, space) : cut).trim();
  }
  return files[0]?.name.replace(/\.[^.]+$/, "") ?? "";
}

export function QuickCreateCard() {
  const { t, tf } = useT();
  const router = useRouter();
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  /** Đến từ trang Ý tưởng (?idea=<id>): kịch bản thành câu yêu cầu */
  const [idea, setIdea] = useState<Idea | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [request, setRequest] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Project đã tạo ở lần bấm trước mà chưa đi hết các bước */
  const [projectId, setProjectId] = useState<string | null>(null);
  const uploaded = useRef(new Set<File>());
  const uploadingFor = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ideaId = params.get("idea");
    Promise.all([getChannels(), ideaId ? getIdea(ideaId) : null])
      .then(([list, fromIdea]) => {
        setChannels(list);
        if (fromIdea) {
          setIdea(fromIdea);
          setRequest(requestFromIdea(fromIdea));
        }
        // Kênh ghi trên link (hoặc của ý tưởng) thắng lựa chọn lần trước
        let wanted = params.get("channel") ?? fromIdea?.channelId ?? null;
        try {
          wanted ??= localStorage.getItem(LAST_CHANNEL_KEY);
        } catch {
          // localStorage bị chặn - lấy kênh đầu tiên
        }
        setChannelId(list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null);
      })
      .catch((e) => {
        setChannels([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  useUploadEvents((e) => {
    if (!uploadingFor.current || e.projectId !== uploadingFor.current) return;
    setPercent(
      !e.done && e.total ? Math.min(100, Math.round(((e.received ?? 0) / e.total) * 100)) : null
    );
  });

  function pickChannel(id: string) {
    setChannelId(id);
    try {
      localStorage.setItem(LAST_CHANNEL_KEY, id);
    } catch {
      // không nhớ được cũng không sao
    }
  }

  function addFiles(list: FileList | null) {
    // Chép ra mảng NGAY: FileList bị làm rỗng khi input reset value
    const picked = Array.from(list ?? []);
    if (picked.length > 0) setFiles((cur) => [...cur, ...picked]);
  }

  const channel = channels?.find((c) => c.id === channelId) ?? null;
  const canCreate = busy === null && (files.length > 0 || request.trim() !== "");
  // Project đã tạo thì kênh và câu yêu cầu đã nằm trong nó - khóa lại cho khỏi lệch
  const locked = busy !== null || projectId !== null;

  async function run(startAi: boolean) {
    if (!canCreate) return;
    setError(null);
    try {
      let id = projectId;
      if (!id) {
        setBusy(t("quick.creating"));
        const p = await createProject({
          name: idea ? projectNameOf(idea.title, files) : projectNameOf(request, files),
          ...(channel
            ? { channelId: channel.id }
            : { width: 1080, height: 1920, fps: 30 }),
          request: request.trim() || undefined,
          requestOnly: files.length === 0,
        });
        id = p.id;
        setProjectId(id);
        // Chỉ để trang Ý tưởng xếp sang "Đã làm" - hỏng thì video vẫn phải chạy tiếp
        if (idea) await updateIdea(idea.id, { projectId: id, status: "made" }).catch(() => {});
      }
      uploadingFor.current = id;
      for (const [i, file] of files.entries()) {
        if (uploaded.current.has(file)) continue;
        setPercent(null);
        setBusy(tf("quick.uploading", { i: i + 1, n: files.length }));
        await uploadAsset(file, "project", id, setPercent);
        uploaded.current.add(file);
      }
      uploadingFor.current = null;
      if (startAi) {
        setBusy(t("quick.starting"));
        await startProjectEdit(id);
      }
      router.push(`/projects/${id}${startAi ? "?sent=1" : ""}`);
    } catch (e) {
      uploadingFor.current = null;
      setPercent(null);
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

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
                  disabled={busy !== null || uploaded.current.has(f)}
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

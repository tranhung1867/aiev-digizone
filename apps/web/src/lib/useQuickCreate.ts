"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  createProject,
  getChannels,
  getIdea,
  startProjectEdit,
  updateBrief,
  updateIdea,
  uploadAsset,
  type Brief,
  type Channel,
  type Idea,
} from "@/lib/api";
import { dropFilmedClip, filmedClipOf } from "@/lib/filmedClip";
import { requestFromIdea } from "@/lib/ideaScript";
import { useT } from "@/lib/i18n";
import { useUploadEvents } from "@/lib/useEvents";

export const LAST_CHANNEL_KEY = "aiev-last-channel";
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

/** Cài đặt đổi riêng cho một video - kênh giữ nguyên */
export interface VideoOverrides {
  width?: number;
  height?: number;
  brief?: Partial<Brief>;
}

/**
 * Nối các API sẵn có theo thứ tự: tạo project (kèm channelId) → tải file → mở
 * phiên AI. Hỏng giữa chừng thì GIỮ project và các file đã lên, chạy lại là làm
 * tiếp chứ không tạo project thứ hai.
 */
export function useQuickCreate() {
  const { t, tf } = useT();
  const router = useRouter();
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  /** Đến từ trang Ý tưởng (?idea=<id>): kịch bản thành câu yêu cầu */
  const [idea, setIdea] = useState<Idea | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Project đã tạo ở lần bấm trước mà chưa đi hết các bước */
  const [projectId, setProjectId] = useState<string | null>(null);
  const uploaded = useRef(new Set<File>());
  const uploadingFor = useRef<string | null>(null);
  /** Clip nhận từ màn quay có chữ nhắc */
  const filmed = useRef<File | null>(null);
  const filmedSeen = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ideaId = params.get("idea");
    filmed.current = filmedClipOf(ideaId);
    if (filmed.current) setFiles([filmed.current]);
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

  // Người dùng bỏ clip ra khỏi danh sách thì mở lại màn này cũng không hiện nữa
  useEffect(() => {
    if (!filmed.current) return;
    if (files.includes(filmed.current)) filmedSeen.current = true;
    else if (filmedSeen.current) dropFilmedClip();
  }, [files]);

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

  async function run(startAi: boolean, overrides: VideoOverrides = {}) {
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
          ...(overrides.width && overrides.height
            ? { width: overrides.width, height: overrides.height }
            : {}),
          request: request.trim() || undefined,
          requestOnly: files.length === 0,
        });
        id = p.id;
        setProjectId(id);
        // Chỉ để trang Ý tưởng xếp sang "Đã làm" - hỏng thì video vẫn phải chạy tiếp
        if (idea) await updateIdea(idea.id, { projectId: id, status: "made" }).catch(() => {});
      }
      // Gửi lại ở mỗi lần thử: lần trước có thể hỏng đúng ở bước này
      if (overrides.brief) await updateBrief(id, overrides.brief);
      uploadingFor.current = id;
      for (const [i, file] of files.entries()) {
        if (uploaded.current.has(file)) continue;
        setPercent(null);
        setBusy(tf("quick.uploading", { i: i + 1, n: files.length }));
        await uploadAsset(file, "project", id, setPercent);
        uploaded.current.add(file);
        if (file === filmed.current) dropFilmedClip();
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

  return {
    channels,
    channel,
    pickChannel,
    idea,
    files,
    setFiles,
    addFiles,
    isUploaded: (file: File) => uploaded.current.has(file),
    request,
    setRequest,
    busy,
    percent,
    error,
    projectId,
    locked,
    canCreate,
    run,
  };
}

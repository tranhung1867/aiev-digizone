import { isVideoProjectJob, type ChatSession, type Job, type ProjectSummary } from "@/lib/api";

/**
 * Video đang ở đâu, nói theo việc NGƯỜI DÙNG phải làm chứ không theo tên job.
 * Chỉ đọc mốc do server trả về, không suy từ file.
 */
export type VideoStage =
  /** Chưa giao cho AI lần nào */
  | { kind: "idle" }
  /** step 2 nghe và chọn đoạn, 3 làm hình và chữ, 4 ráp (bước 1 là nhận clip) */
  | { kind: "building"; step: 2 | 3 | 4; percent: number | null }
  | { kind: "exporting"; percent: number | null }
  /** problem: lượt sửa / lượt xuất gần nhất hỏng, bản nháp cũ vẫn xem được */
  | { kind: "review"; problem: "ai" | "export" | null }
  | { kind: "done"; problem: "ai" | null }
  | { kind: "stuck" };

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : -Infinity);

export function videoStage(
  project: ProjectSummary,
  allJobs: Job[],
  allSessions: ChatSession[]
): VideoStage {
  const born = time(project.createdAt);
  const jobs = allJobs.filter(
    (j) => isVideoProjectJob(j, project.id) && time(j.createdAt) >= born
  );
  const sessions = allSessions
    .filter((s) => s.projectId === project.id && time(s.createdAt) >= born)
    .sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
  const active = jobs.filter((j) => j.status === "running" || j.status === "queued");
  const running = active.find((j) => j.status === "running") ?? null;
  const percent = running ? Math.max(0, Math.min(100, Math.round(running.progress))) : null;
  const session = sessions.find((s) => s.status === "running");

  if (session || active.length > 0) {
    if (active.some((j) => j.type.endsWith("-final"))) return { kind: "exporting", percent };
    if (active.some((j) => j.type === "assemble-draft")) {
      return { kind: "building", step: 4, percent };
    }
    const making = active.length > 0 || project.sceneCount > 0;
    return { kind: "building", step: making ? 3 : 2, percent };
  }

  const draft = time(project.lastDraftAt);
  const final = time(project.lastFinalAt);
  const ready = Math.max(draft, final);
  const aiFailed = sessions.some(
    (s) => (s.status === "error" || s.status === "interrupted") && time(s.runFinishedAt) > ready
  );
  const exportFailed = jobs.some(
    (j) => j.type.endsWith("-final") && j.status === "failed" && time(j.finishedAt) > ready
  );
  if (draft > final) {
    return { kind: "review", problem: exportFailed ? "export" : aiFailed ? "ai" : null };
  }
  if (project.output) return { kind: "done", problem: aiFailed ? "ai" : null };
  return sessions.length === 0 && jobs.length === 0 ? { kind: "idle" } : { kind: "stuck" };
}

/** File video nên xem ở trạng thái này - null = chưa có gì để xem */
export function videoFileOf(project: ProjectSummary, stage: VideoStage): string | null {
  if (stage.kind === "review" || (stage.kind === "exporting" && project.lastDraftAt)) {
    return `outputs/${project.id}-draft.mp4`;
  }
  return project.output;
}

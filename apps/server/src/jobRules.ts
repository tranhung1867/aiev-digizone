import path from "node:path";
import { nanoid } from "nanoid";
import { paths, repoRoot } from "./config.js";
import * as db from "./db.js";
import { broadcast } from "./events.js";
import { activeVideoStyleId, briefOf, readMeta } from "./meta.js";
import { isQcReportStale, readQcReport } from "./qc.js";
import { queue } from "./queue.js";
import { readRenderSettings } from "./renderSettings.js";
import { HttpError } from "./util.js";
import { companionSkillOf, getVideoStyle } from "./videoStyles.js";

/**
 * Luật xếp job render của VIDEO project - dùng chung cho POST /api/jobs và
 * POST /api/projects/:id/editor/render. Tách ra một chỗ vì đây là luật cứng của
 * pipeline (CLAUDE.md quy tắc 1-2): hai cửa vào mà viết hai bản là sớm muộn có
 * một cửa quên cổng QC, và trình chỉnh sửa thành lối vòng render final khi
 * chưa duyệt draft.
 *
 * Caller tự kiểm project tồn tại trước (404 PROJECT_NOT_FOUND).
 */
export function assertVideoJobAllowed(
  projectId: string,
  type: db.JobType,
  opts: { force?: boolean; styleReason?: string } = {},
): void {
  if (type === "assemble-draft" && !opts.styleReason?.trim()) assertStyleBuilt(projectId);

  // Cùng cửa khóa với POST /:id/auto-trim/apply - không thì đây là lối vòng
  // cắt footage của project đang TẮT "Tự động cắt" (CLAUDE.md 5.7)
  if (type === "auto-trim" && !briefOf(readMeta(projectId)).autoCut) {
    throw new HttpError(
      409,
      "AUTO_CUT_DISABLED",
      `Project "${projectId}" đang TẮT "Tự động cắt ngắn video" - không cắt footage của video này.`,
    );
  }

  // Quy tắc queue: từ chối job *-final nếu chưa có assemble-draft thành công cho project
  if (type.endsWith("-final") && !db.hasDoneAssembleDraft(projectId, readMeta(projectId).createdAt)) {
    throw new HttpError(
      409,
      "DRAFT_REQUIRED",
      `Project "${projectId}" chưa có assemble-draft thành công - draft luôn trước final.`,
    );
  }

  // Cổng QC tự động: chỉ chặn assemble-final (bản nộp cuối). scene-final,
  // scene-draft, assemble-draft, image-gen KHÔNG bị ảnh hưởng - QC đo trên
  // bản draft toàn bài nên chỉ có nghĩa ngay trước khi lắp final.
  if (type === "assemble-final" && opts.force !== true && readRenderSettings().qcGate) {
    const howTo =
      `Chạy POST /api/projects/${projectId}/qc để đo lại, ` +
      `hoặc gửi { "force": true } để bỏ qua, ` +
      `hoặc tắt cổng QC trong tab Tăng tốc.`;
    const report = readQcReport(projectId);
    if (!report) {
      throw new HttpError(
        409,
        "QC_REQUIRED",
        `Project "${projectId}" chưa qua QC tự động. ${howTo}`,
      );
    }
    // QC phải đo ĐÚNG bản draft chuẩn (cùng luật với cổng final của agent.ts):
    // POST /qc nhận `file` bất kỳ, report "pass" đo trên file khác không nói gì
    // về bản draft sắp được lắp thành final
    const draftAbs = path.join(paths.outputsDir, `${projectId}-draft.mp4`);
    if (path.resolve(repoRoot, report.file) !== path.resolve(draftAbs)) {
      throw new HttpError(
        409,
        "QC_REQUIRED",
        `Kết quả QC của project "${projectId}" đo trên "${report.file}", không phải bản draft ` +
          `outputs/${projectId}-draft.mp4. ${howTo}`,
      );
    }
    if (isQcReportStale(report)) {
      throw new HttpError(
        409,
        "QC_REQUIRED",
        `Kết quả QC của project "${projectId}" đã cũ - file "${report.file}" thay đổi sau lần đo. ${howTo}`,
      );
    }
    if (report.status === "fail") {
      const failed = report.checks.filter((c) => c.status === "fail").map((c) => c.id);
      throw new HttpError(
        409,
        "QC_FAILED",
        `QC tự động của project "${projectId}" FAIL ở: ${failed.join(", ") || "(không rõ check)"}. ` +
          `Sửa lỗi rồi ${howTo}`,
      );
    }
  }
}

/**
 * Phong cách dựng BẬT mà timeline chỉ có footage + key/thẻ mặc định của Remotion: chặn TRƯỚC khi tốn
 * vài phút render. Chỉ áp khi phiên edit của AI đang chạy - người dùng tự bấm render thì cứ render.
 */
function assertStyleBuilt(projectId: string): void {
  const meta = readMeta(projectId);
  const style = getVideoStyle(activeVideoStyleId(briefOf(meta)));
  if (!style) return;
  const aiEditing = db.listChatSessions(projectId).some((s) => s.status === "running" && s.goal);
  if (!aiEditing) return;
  const companion = companionSkillOf(style);
  const built = (meta.scenes ?? []).some(
    // Ảnh minh họa đã được server trộn mỹ thuật của phong cách; phong cách có skill riêng thì phải dựng bằng skill đó
    (s) => Boolean(s.src) || (!companion && typeof s.srcImage === "string" && s.srcImage.includes("illustrations/")),
  );
  if (built) return;
  throw new HttpError(
    409,
    "STYLE_NOT_BUILT",
    `Phong cách dựng "${style.name}" đang BẬT nhưng timeline chưa có scene HyperFrames nào (scenes[].src) - ` +
      "key, thẻ chữ và layers mặc định của Remotion không phải phong cách này. " +
      (companion ? `Dựng theo .claude/skills/${companion}/SKILL.md. ` : `Dựng theo: ${style.motion} `) +
      "Chỉ khi người dùng vừa nhờ một việc nhỏ không đụng tới phong cách thì gửi lại kèm `styleReason`: lý do bằng tiếng Việt, " +
      "và nói rõ trong báo cáo là phong cách chưa được áp.",
  );
}

/**
 * Tạo job trong DB + đẩy SSE + xếp vào hàng đợi - trả shape Job của API.
 * `dependsOn`: id các job (cùng project, xếp TRƯỚC) phải "done" thì job này mới
 * chạy - không thì nó failed ngay với lý do chỉ đích danh job hỏng (queue.ts).
 * Đăng ký cùng lúc với enqueue: hàng đợi có thể bốc job chạy ngay trong lệnh này.
 */
export function enqueueJob(input: {
  projectId: string;
  type: db.JobType;
  sceneId?: string | null;
  dependsOn?: string[];
}): db.JobApi {
  const job = db.createJob({
    id: `job_${nanoid()}`,
    projectId: input.projectId,
    type: input.type,
    sceneId: input.sceneId ?? null,
  });
  const api = db.jobToApi(job);
  broadcast("job", api);
  queue.enqueue(job.id, input.dependsOn);
  return api;
}

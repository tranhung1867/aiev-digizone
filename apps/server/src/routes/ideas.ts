import { Router } from "express";
import { getChannel } from "../channels.js";
import { autoState, setAutoEnabled } from "../ideaAuto.js";
import {
  approveIdea,
  composeIdea,
  createIdea,
  deleteIdea,
  getIdea,
  listIdeas,
  suggestIdeas,
  updateIdea,
  usefulComments,
  writeScript,
} from "../ideas.js";
import { planJobOf, startPlan } from "../planJob.js";
import { HttpError } from "../util.js";

/** Ý tưởng video + kịch bản - xem ideas.ts và docs/API.md mục "Ý tưởng video" */
const router = Router();

const bodyOf = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

router.get("/", (_req, res) => {
  res.json(listIdeas());
});

router.post("/", (req, res) => {
  res.status(201).json(createIdea(bodyOf(req.body)));
});

// Đứng TRƯỚC /:id để không bị nuốt thành một id
router.get("/sources", (req, res) => {
  const id = typeof req.query.channelId === "string" ? req.query.channelId : "";
  res.json({ comments: usefulComments(id ? getChannel(id) : null).length });
});

router.get("/auto", (_req, res) => {
  res.json(autoState());
});

router.put("/auto", (req, res) => {
  const { enabled } = bodyOf(req.body);
  if (typeof enabled !== "boolean") throw new HttpError(400, "INVALID_ENABLED", "enabled phải là true hoặc false");
  res.json(setAutoEnabled(enabled));
});

router.post("/suggest", async (req, res) => {
  res.status(201).json(await suggestIdeas(bodyOf(req.body)));
});

router.get("/:id", (req, res) => {
  res.json(getIdea(req.params.id));
});

router.patch("/:id", (req, res) => {
  res.json(updateIdea(req.params.id, bodyOf(req.body)));
});

router.delete("/:id", (req, res) => {
  deleteIdea(req.params.id);
  res.status(204).end();
});

router.post("/:id/approve", (req, res) => {
  res.json(approveIdea(req.params.id, bodyOf(req.body)));
});

router.post("/:id/compose", async (req, res) => {
  res.json(await composeIdea(req.params.id));
});

router.post("/:id/script", async (req, res) => {
  res.json(await writeScript(req.params.id, bodyOf(req.body)));
});

// AI tra web và soạn mất vài phút, Cloudflare cắt request quá 100 giây -> chạy nền, web hỏi lại
router.post("/:id/plan", (req, res) => {
  res.status(202).json(startPlan(req.params.id, bodyOf(req.body)));
});

router.get("/:id/plan", (req, res) => {
  res.json(planJobOf(req.params.id));
});

export default router;

import { Router } from "express";
import { getChannel } from "../channels.js";
import {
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

router.post("/:id/compose", async (req, res) => {
  res.json(await composeIdea(req.params.id));
});

router.post("/:id/script", async (req, res) => {
  res.json(await writeScript(req.params.id, bodyOf(req.body)));
});

export default router;

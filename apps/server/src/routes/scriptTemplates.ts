import { Router } from "express";
import { createTemplate, deleteTemplate, listTemplates, updateTemplate } from "../scriptTemplates.js";

/** Mẫu kịch bản quay dựng - xem scriptTemplates.ts và docs/API.md mục "Ý tưởng video" */
const router = Router();

const bodyOf = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

router.get("/", (_req, res) => {
  res.json(listTemplates());
});

router.post("/", (req, res) => {
  res.status(201).json(createTemplate(bodyOf(req.body)));
});

router.put("/:id", (req, res) => {
  res.json(updateTemplate(req.params.id, bodyOf(req.body)));
});

router.delete("/:id", (req, res) => {
  deleteTemplate(req.params.id);
  res.status(204).end();
});

export default router;

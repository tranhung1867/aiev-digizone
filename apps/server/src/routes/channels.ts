import { Router } from "express";
import {
  createChannel,
  deleteChannel,
  getChannel,
  listChannels,
  updateChannel,
} from "../channels.js";

/** Hồ sơ kênh - xem channels.ts và docs/API.md mục "Hồ sơ kênh" */
const router = Router();

const bodyOf = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

router.get("/", (_req, res) => {
  res.json(listChannels().sort((a, b) => a.name.localeCompare(b.name, "vi")));
});

router.post("/", (req, res) => {
  res.status(201).json(createChannel(bodyOf(req.body)));
});

router.get("/:id", (req, res) => {
  res.json(getChannel(req.params.id));
});

router.put("/:id", (req, res) => {
  res.json(updateChannel(req.params.id, bodyOf(req.body)));
});

router.delete("/:id", (req, res) => {
  deleteChannel(req.params.id);
  res.status(204).end();
});

export default router;

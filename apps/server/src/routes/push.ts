import { Router } from "express";
import { isSubscribed, pushPublicKey, sendTest, subscribe, unsubscribe } from "../push.js";

/** Thông báo đẩy khi video xong - xem push.ts và docs/API.md mục "Thông báo đẩy" */
const router = Router();

const bodyOf = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
const endpointOf = (raw: unknown): string => {
  const e = bodyOf(raw).endpoint;
  return typeof e === "string" ? e : "";
};

router.get("/", (_req, res) => {
  res.json({ publicKey: pushPublicKey() });
});

// POST chứ không GET: endpoint là mã riêng của từng máy, không để lọt vào URL/log
router.post("/status", (req, res) => {
  res.json({ subscribed: isSubscribed(endpointOf(req.body)) });
});

router.post("/subscribe", (req, res) => {
  subscribe(bodyOf(req.body));
  res.status(204).end();
});

router.post("/unsubscribe", (req, res) => {
  unsubscribe(endpointOf(req.body));
  res.status(204).end();
});

router.post("/test", async (req, res) => {
  await sendTest(endpointOf(req.body));
  res.status(204).end();
});

export default router;

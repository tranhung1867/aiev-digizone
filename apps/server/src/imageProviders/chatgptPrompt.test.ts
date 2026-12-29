// Chạy: npx tsx --test apps/server/src/imageProviders/chatgptPrompt.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildImagePrompt } from "../gemini.js";
import { toChatgptPrompt } from "./chatgptPrompt.js";

const design = {
  id: "sabay",
  name: "Sabay",
  tags: [],
  colors: { primary: "#0652f9", secondary: "#00adee", background: "#101113", text: "#ffffff", accent: "#37bdf8" },
  fonts: { heading: "Inter", body: "Inter" },
  fontFiles: { heading: null, body: null },
  effects: { gradient: true, liquidGlass: true },
  logoPath: "assets/styles/files/file-logo.png",
  tone: "",
  guidelines: "",
  createdAt: "",
  updatedAt: "",
} as unknown as Parameters<typeof buildImagePrompt>[0]["design"];

const base = buildImagePrompt({
  prompt: "A woman selling products online at home.",
  kind: "background" as Parameters<typeof buildImagePrompt>[0]["kind"],
  aspect: "9:16",
  design,
  layout: "video",
});

test("mở đầu bằng câu nói rõ đây là ảnh mới, không phải sửa ảnh", () => {
  const out = toChatgptPrompt(base);
  assert.match(out, /^Generate a brand-new, original image from scratch/);
  assert.match(out, /NOT an edit/);
});

test("bỏ các câu nghe như hậu kỳ / sửa ảnh có sẵn", () => {
  const out = toChatgptPrompt(base);
  for (const phrase of [
    "added later by a design tool",
    "composited afterwards",
    "leave those surfaces blank",
    "will be covered by overlay cards",
    "render that surface as CLEAN AND COMPLETELY EMPTY",
  ]) {
    assert.ok(!out.includes(phrase), `vẫn còn: ${phrase}`);
  }
});

test("giữ nguyên ràng buộc không chữ, không logo, chủ thể và màu", () => {
  const out = toChatgptPrompt(base);
  assert.match(out, /ZERO typography/);
  assert.match(out, /absolutely NO text of any kind/);
  assert.match(out, /absolutely no "Sabay" logo/);
  assert.match(out, /A woman selling products online at home\./);
  assert.match(out, /#0652f9/);
});

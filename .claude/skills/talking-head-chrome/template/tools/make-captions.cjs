// Draft caption groups from transcript.json → prints `caps:` entries for edit.js.
// It only groups words and times them; YOU still pick which line is "!" big orange,
// fix misheard words, and remove groups that a full-screen scene replaces.
// Usage: node tools/make-captions.cjs [transcript.json] [maxWords=5] > caps-draft.txt
const fs = require("fs");
const file = process.argv[2] || "transcript.json";
const MAX = +(process.argv[3] || 5);
let data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); // tolerate a BOM (PowerShell writes one)
// accept [{text,start,end}] | {words:[...]} | {segments:[{words:[...]}]}
const words = (Array.isArray(data) ? data : data.words || (data.segments || []).flatMap((s) => s.words || []))
  .map((w) => ({ w: String(w.text ?? w.word ?? "").trim(), s: +(w.start ?? w.t ?? 0), e: +(w.end ?? w.start ?? 0) }))
  .filter((w) => w.w);
const groups = [];
let cur = [];
const flush = () => { if (cur.length) groups.push(cur); cur = []; };
words.forEach((w, i) => {
  const prev = words[i - 1];
  const pause = prev ? w.s - prev.e : 0;
  if (cur.length && (cur.length >= MAX || pause > 0.35)) flush();
  cur.push(w);
  if (/[.?!,;:…]$/.test(w.w)) flush();
});
flush();
const f2 = (n) => n.toFixed(2);
console.log("  caps: [");
groups.forEach((g, gi) => {
  const next = groups[gi + 1];
  const end = next ? Math.min(next[0].s, g[g.length - 1].e + 0.6) : g[g.length - 1].e + 0.6;
  // default split: last 1–2 words become the big orange line (edit by hand!)
  const k = g.length >= 3 ? 2 : g.length === 2 ? 1 : 1;
  const sm = g.slice(0, g.length - k), big = g.slice(g.length - k);
  const tok = (w) => `${w.w.replace(/\s+/g, "_")}@${f2(w.s)}`;
  const tx = (sm.length ? sm.map(tok).join(" ") + " / " : "") + "!" + big.map((w) => tok({ ...w, w: w.w.toUpperCase().replace(/[.,;:]$/, "") })).join(" ");
  console.log(`    { t: ${f2(g[0].s)}, end: ${f2(end)}, tx: "${tx.replace(/"/g, '\\"')}" },`);
});
console.log("  ],");

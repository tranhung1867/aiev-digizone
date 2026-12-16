// Auto sound design from edit.js, using the skill's BUNDLED royalty-free library (sfx-lib/, see sfx-lib/LICENSE.md).
// Every scene / UI component / flash / camera punch gets its cue, aligned by the sound's loudest point to the visual
// hit, levelled RELATIVE TO THE MEASURED VOICE, and written into index.html between the SFX markers.
// Background music (EDIT.bgm) is cut, faded and levelled under the voice into assets/bgm.wav.
// Run:  node build-sfx.cjs      (needs ffmpeg/ffprobe on PATH)   then  node tools/apply-edit.cjs
// Optional: SFX_LIB=<folder of .wav named like sfx-lib> to use another library with the same names.
// Extra hand cues: EDIT.sfx = [[time, "file name without .wav", gainDb, "peak"|"start"], ...]
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const OUT = path.join(__dirname, "sfx");
const ctx = { window: {} };
require("vm").runInNewContext(fs.readFileSync(path.join(__dirname, "edit.js"), "utf8"), ctx);
const E = ctx.window.EDIT;
// library: SFX_LIB env → EDIT.sfxLib (a folder of .wav files named like sfx-lib/) → bundled CC0 sfx-lib
let LIB = process.env.SFX_LIB || (E.sfxLib && path.resolve(__dirname, E.sfxLib)) || path.join(__dirname, "sfx-lib");
if (!fs.existsSync(LIB)) { console.warn(`SFX library ${LIB} not found → using bundled sfx-lib`); LIB = path.join(__dirname, "sfx-lib"); }
console.log("SFX library: " + LIB);
const AROLL = path.join(__dirname, E.aroll || "a-roll.mp4");

// ---- levels (dB). SFX peak sits SFX_UNDER dB below the voice peak; music mean sits BGM_UNDER dB below the voice mean.
const SFX_UNDER = Number(process.env.SFX_UNDER || 18);
const BGM_UNDER = Number(process.env.BGM_UNDER || (E.bgm && E.bgm.under) || 20);

const vd = (f, extra = []) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", ...extra, "-i", f, "-vn", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  return { mean: +/mean_volume: (-?[\d.]+) dB/.exec(r)[1], max: +/max_volume: (-?[\d.]+) dB/.exec(r)[1] };
};
const dur = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim();
const voice = vd(AROLL);
const SFX_PEAK = voice.max - SFX_UNDER;
console.log(`voice mean ${voice.mean} dB, peak ${voice.max} dB → SFX peak ${SFX_PEAK.toFixed(1)} dB`);

// ---- sound pools (file names in sfx-lib). Rotated so neighbours never repeat.
const POOLS = {
  whoosh: ["whoosh_01", "whoosh_02", "whoosh_03"],   // scene entries
  swipe: ["whoosh_04", "whoosh_05"],                 // fast accents (camera punch, exits)
  riser: ["riser_01", "riser_02"],                   // flash build-up (placed by START)
  pop: ["pop_01", "pop_02", "pop_03", "pop_04"],     // UI appears
  tick: ["tick_01", "tick_02", "tick_03", "tick_04"],// small UI / tags / swap
  shine: ["shine_01", "shine_02", "shine_03"],       // highlight, title turns gold
  impact: ["impact_01", "impact_02"],                // tiles land, ghost glyph, flash peak
  glitch: ["glitch_01", "glitch_02"],                // colour flicker
};
const turn = {};
const pick = (k) => { turn[k] = (turn[k] ?? -1) + 1; return POOLS[k][turn[k] % POOLS[k].length]; };
const CUES = [];
const add = (t, kind, gain = 0, align = "peak") => CUES.push([t, pick(kind), gain, align]);
// visual "hit" ≈ start + 0.3 s for the slow in-out pops (UI reaches full size around mid-ease)
const HIT = 0.3;

// talking-head-chrome cue map (visual hit of the snappy ease-out pops ≈ start + 0.12 s)
const HIT2 = 0.12;
(E.fx || []).forEach((f) => {
  switch (f.type) {
    case "chrome": add(f.t + 0.08, "swipe", -8); add((f.scanAt ?? f.t + 0.12) + (f.scanDur ?? 0.75) + 0.1, "shine", -7); break;
    case "tags": (f.items || []).forEach((it, i) => add((it.at ?? f.t + i * 0.3) + HIT2, "pop", -7)); break;
    case "card": add(f.t + 0.1, "swipe", -6); if (f.badge) add((f.badge.at ?? f.t + 0.35) + HIT2, "pop", -8); if (f.status) add((f.status.at ?? f.t + 0.55) + HIT2, "tick", -6); break;
    case "counter": { const n = String(f.value).replace(/\D/g, "").length; for (let k = 0; k < Math.min(8, Math.round((f.settle ?? 0.85) / 0.11)); k++) add(f.t + 0.2 + k * 0.11, "tick", -12 - k); add(f.t + 0.15 + (f.settle ?? 0.85) + (n - 1) * (f.stagger ?? 0.09), "impact", -10); break; }
    case "stepper": add(f.t + HIT2, "swipe", -10); (f.steps || []).forEach((_, i) => add((f.at && f.at[i] != null ? f.at[i] : f.t + 0.3 + i * 0.5) + HIT2, "pop", -8)); break;
    case "scene": {
      add(f.t + 0.2, "whoosh", -3); add((f.titleAt ?? f.t + 0.25) + 0.2, "shine", -9); add(f.end - 0.15, "swipe", -9);
      const ct = f.content || {};
      if (ct.type === "flow") (ct.items || []).forEach((it, i) => add((it.at ?? f.t + 0.5 + i * 0.7) + HIT2, "pop", -7));
      if (ct.type === "search") {
        const n = String(ct.query || "").length, t0 = ct.typeAt ?? f.t + 0.55, t1 = ct.typeEnd ?? t0 + n * 0.045;
        for (let k = 0; k < n; k += 2) add(t0 + (k * (t1 - t0)) / Math.max(1, n), "tick", -14, "start");
        (ct.results || []).forEach((_, i) => add((ct.resultsAt ?? t1 + 0.15) + i * 0.12 + HIT2, "pop", -9));
        if (ct.pickAt) add(ct.pickAt + 0.1, "shine", -7);
      }
      break;
    }
    case "board": add(f.t, "riser", -8, "start"); add(f.t + 0.15, "whoosh", -4); add(f.end - 0.1, "swipe", -8); break;
    case "grid": add((f.end ?? 0.3) - 0.1, "swipe", -8); break;
    case "blur": add(f.t, "swipe", -7); break;
    case "orb": add(f.t + 0.1, "tick", -8); break;
    case "flash": add(f.t, "impact", -9); break;
  }
});
// soft tick when a serif (big italic) caption line lands
(E.caps || []).forEach((c) => {
  const m = /(?:^|\s\/\s)~\s*\S*?@(-?[\d.]+)/.exec(c.tx);
  if (m && c.serifSfx !== false) add(+m[1] + 0.1, "tick", -13);
});
// camera punches (push-in of ≥ +0.1 zoom with an eased move): soft swipe at mid-move
let prevZ = 1;
(E.cam || []).forEach(([t, z = 1, , , d = 0]) => { if (d > 0 && z - prevZ >= 0.1 && E.camSfx !== false) add(t + d * 0.5, "swipe", -14); prevZ = z; });
(E.sfx || []).forEach(([t, name, g = 0, a = "peak"]) => CUES.push([t, name, g, a]));

// ---- render cues
const peakAt = (f) => {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  let best = 0, at = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) { const v = Math.abs(pcm.readInt16LE(i)); if (v > best) { best = v; at = i / 2; } }
  return at / 8000;
};
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const cache = {};
const tags = CUES.filter(([t]) => t >= 0 && t < E.duration).sort((a, b) => a[0] - b[0]).map(([hit, name, extra, align], i) => {
  if (!cache[name]) {
    const src = path.join(LIB, name + ".wav");
    if (!fs.existsSync(src)) throw new Error("missing sound: " + src);
    fs.copyFileSync(src, path.join(OUT, name + ".wav"));
    cache[name] = { dur: dur(src), peak: vd(src).max, pk: peakAt(src) };
  }
  const { dur: d, peak, pk } = cache[name];
  const t = Math.max(0, align === "peak" ? hit - pk : hit);
  const vol = Math.min(1, Math.pow(10, (SFX_PEAK + extra - peak) / 20));
  return `      <audio id="sfx${i}" class="clip" src="sfx/${name}.wav" data-start="${t.toFixed(3)}" data-duration="${Math.min(d, E.duration - t).toFixed(3)}" data-volume="${vol.toFixed(3)}"></audio>`;
});
const htmlPath = path.join(__dirname, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
fs.writeFileSync(htmlPath, html.replace(/^[ \t]*<!--SFX-->[\s\S]*?<!--\/SFX-->/m, "      <!--SFX-->\n" + tags.join("\n") + "\n      <!--/SFX-->"), "utf8");
console.log(`${tags.length} SFX cues, ${Object.keys(cache).length} different sounds`);

// ---- background music → assets/bgm.wav (cut to length, faded, levelled under the voice)
if (E.bgm && E.bgm.src) {
  const src = path.join(__dirname, E.bgm.src), out = path.join(__dirname, "assets", "bgm.wav");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const D = E.duration, off = E.bgm.offset || 0, fin = E.bgm.fadeIn ?? 0.6, fout = E.bgm.fadeOut ?? 2.0;
  const m = vd(src, ["-ss", String(off), "-t", String(D)]);
  const gain = voice.mean - BGM_UNDER - m.mean;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(off), "-t", String(D), "-i", src,
    "-af", `volume=${gain.toFixed(2)}dB,afade=t=in:d=${fin},afade=t=out:st=${(D - fout).toFixed(2)}:d=${fout}`, "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", out]);
  console.log(`bgm: ${E.bgm.src} → assets/bgm.wav (music mean ${m.mean} dB → ${(m.mean + gain).toFixed(1)} dB, ${BGM_UNDER} dB under the voice)`);
}

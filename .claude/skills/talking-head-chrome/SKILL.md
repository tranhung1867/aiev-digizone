---
name: talking-head-chrome
description: Build a premium vertical 9:16 talking-head reel in the "Chrome Glass UI" look with HyperFrames - a giant silver CHROME word standing BEHIND the speaker (speaker matte cut from the footage), cyan scan line + 4-point sparkle, two-tier captions (small white ALL-CAPS sans + big italic chrome serif), dark ribbed-glass UI (icon tag pills, photo card with badge + status pill, slot-machine number counter, cyan stepper), full-screen ribbed-glass scenes (flow chain with a cyan orb running along the wire, typing search bar + result cards), diagonal wipe / blur dissolve transitions and auto-timed sound effects. Use when the brief picks this skill or the "Chrome Glass" video style, or the user asks for "chrome glass", "chữ chrome sau người", "chữ bạc sau lưng", a black-silver-cyan agency / real-estate / business reel from talking-head footage.
---

# Talking Head Chrome - "Chrome Glass UI"

Goal: a 1080x1920 MP4 that looks like a high-end agency reel. Every spoken sentence is a **beat**: a giant **chrome word behind the speaker's head** + **2 glass tags** at the shoulders + **two-tier captions** at the chest (+ card / counter / stepper when there is a number or a process). Roughly every 5 s a **full-screen ribbed-glass scene** of 2-3.6 s illustrates the idea (a list of options, a search). Locked palette: **black - chrome silver - white - ice cyan**.

The skill is a ready-made engine: `template/engine.js` reads `window.EDIT` from `template/edit.js` and builds the DOM + one GSAP timeline. **Per video you only write `edit.js`.** A new component goes into `template/engine.js` of this skill so the next video gets it too.

| File | Read when |
|---|---|
| `references/reference-analysis.md` | Always, once per session - the two reference reels moment by moment: pacing, type, motion, UI, transitions, sound |
| `references/style-guide.md` | Always - fonts, colours, materials, sizes, easing, the user-approved layout and safe zones |
| `references/components.md` | When writing `edit.js` - every component, its parameters and defaults |
| `references/pacing.md` | When writing the beat sheet - beat density, picking the chrome word, picking full-screen scenes |
| `template/` | The working project: `index.html`, `engine.js` (do not edit per video), `edit.js` (the only per-video file; the shipped one is a 16 s English demo), `build-sfx.cjs`, `tools/`, `sfx-lib/` (CC0 sound effects) |

## Layer order (bottom to top)
footage → halftone dots + **chrome word** → **speaker matte video** (`subject.webm`) → dark gradient grade → glass UI → captions → full-screen scenes. Footage, chrome word and matte share `#cam`, so camera zooms and jump cuts always stay aligned.

## How it fits the AIEV pipeline
This skill is the **main workflow** for the scene build only. Everything around it follows the `video-pipeline` skill: draft before final, the render queue, QC, `finishMode`, thumbnail/publish. The whole reel is ONE HyperFrames composition (`index.html`) used as one scene in `meta.json`:

```json
"scenes": [{ "id": "chrome-main", "src": "index.html", "durationInFrames": <duration x fps>, "render": "renders/chrome-main.mp4" }]
```

Read `meta.json` again right before editing it and edit only the keys you change (see `video-pipeline`). The composition already carries the voice (the a-roll audio) and the sound effects, so do NOT add the footage again as a `srcVideo` scene and do not duplicate the sfx in `meta.audio.sfx`.

Brief sections still apply on top of this skill:
- **Style Design (brand colours / fonts / logo)** always applies - map it like this, in `:root` of `index.html` (details: `style-guide.md` > Brand mapping):
  - **Material stays**: chrome silver gradient, dark ribbed glass, charcoal scene background, white text. They are the style's material (the video style decides material), not brand colours.
  - **Brand `accent` → the accent slot** (`--cy1/2/3`, `--cy*-rgb`, `--wire-rgb`, `--on-accent`): scan line, sparkle glow, orb, wires, nodes, cyan words, picked card. Accent too dark or too close to charcoal → use `primary` instead. Brand `background` is not used (the footage is the background).
  - **Brand body font → `--cap-font`** (small caption line, tags, UI labels) if it has Vietnamese diacritics. The giant chrome word and counter digits keep a tall condensed face (`--head-font` Oswald) unless the brand heading font is itself condensed - a wide font overflows and the engine's auto-fit (`EM` in `engine.js`) is tuned for Oswald. The serif line keeps Noto Serif Display.
  - **Logo**: when the edit prompt says the style has a logo file, put that exact file as an `<img>` on the last beat (small, top corner, inside the safe zone) and on full-screen scenes if it fits - never over the face, never redrawn.
- **Tự động cắt (autoCut)**: run the `auto-cut` skill FIRST, then build `a-roll.mp4` from the cut file and time everything on `assets/transcript.cut.json`.
- **Nhạc nền**: follow the `background-music` skill (`meta.audio.music`, ducked by Remotion). Keep `EDIT.bgm = null` so the music is not baked in twice.
- **Chỉnh màu**: grade the footage BEFORE making `a-roll.mp4` and the matte (see `color-grading`).
- **Ảnh minh họa AI**: only through the `ai-illustrations` skill and only when the brief allows it; they go into `card.img` or `board` tiles.

## Workflow (raw footage → MP4)
1. **Probe** the source in `assets/` (`ffprobe` size, fps, duration) and look at 2-3 frames (`ffmpeg -ss <t> -i <src> -frames:v 1`). Talking head, face roughly centred, vertical or croppable to vertical? Landscape or no face → this skill does not fit; tell the user.
2. **Project files**: copy everything from `.claude/skills/talking-head-chrome/template/` into `video-projects/<id>/` (it replaces the scaffold `index.html`; keep `meta.json`, `assets/`, `hyperframes.json`). Make `a-roll.mp4` at 1080x1920, source fps:
   `ffmpeg -i assets/<source>.mp4 -vf "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920" -c:v libx264 -crf 16 -c:a aac -b:a 192k a-roll.mp4`
   Hand-held and shaky: stabilize first with `vidstabdetect=shakiness=6:accuracy=15:result=t.trf` then `vidstabtransform=input=t.trf:smoothing=18:zoom=5:crop=black` (run in an ASCII-only folder - vid.stab cannot write a `.trf` to a path with Vietnamese characters).
3. **Speaker matte - start it in the background right away** (slowest step, CPU about 1-2x the footage length, ~1.5 GB RAM):
   `npx hyperframes remove-background a-roll.mp4 -o subject.webm --quality balanced`
   It must be cut from the exact `a-roll.mp4` (same length and frame). Fails or not wanted → `subject: null` (chrome word goes in front, above the head).
4. **Transcript** with word timestamps: reuse `assets/transcript.cut.json` / `assets/transcript.json` if present - never transcribe twice. Otherwise use the faster-whisper recipe in the `digizone-tiktok-vn` skill (`npx hyperframes transcribe` needs whisper-cpp and is English-only - not for Vietnamese). Draft caption groups: `node tools/make-captions.cjs <transcript> > caps-draft.txt`. List proper nouns and doubtful words for the user before building.
5. **Beat sheet → `edit.js`** (`pacing.md`, `components.md`): split sentences into 1.5-3 s beats; each beat gets **one chrome keyword** (short noun 3-8 letters), 2 tags (icon + 1-2 words), small line = the lead-in, serif line = the payoff. Lists / searches / processes → full-screen `scene` (flow / search) or `stepper`; money / figures → `counter`; an object or place → `card`.
6. **Measure positions** on one frame: `face`, `chromeY` (top half of the word above the hair), `tagY` (shoulders), `capY` (chest, under the chin). See the approved layout in `style-guide.md`.
7. **Sound + sync, in this order**: `node build-sfx.cjs` then `node tools/apply-edit.cjs`. SFX are levelled relative to the measured voice (peak 18 dB under the voice peak).
8. **Verify**: `node --check engine.js edit.js` → `npx hyperframes check` (needs "Check passed"; `line_unread`, `outside_safe_zone` and contrast warnings on chrome words / scene titles are expected) → `npx hyperframes snapshot --at <one time per beat> -o snaps` and **Read the contact sheet**: chrome word clipped by the edge at max zoom, a tag over the face, captions over the card, a torn matte around the hair.
9. **Render through the queue** (`video-pipeline`: `POST /api/projects/<id>/editor/render {"quality":"draft"}`), QC, then final if `finishMode` is `final`. Final fps = source fps.
10. **Report**: the beat table (time | chrome word | tags | component | SFX), what was guessed (proper nouns, illustration images), what could not be checked (listening by ear).

## Rules that are never broken
1. **The chrome word stays BEHIND the speaker** when there is a matte - that is the signature of the style. One chrome word per beat, ALL CAPS, Oswald 700, silver gradient with a dark band in the middle, at most ~880 px wide after zoom. In: blur → sharp (or letters rising); then the **cyan scan line** runs top → bottom and rests at ~58 % of the height with a **4-point sparkle**; a white glint sweeps across; out with a blur dissolve.
2. **Two-tier captions; a serif line never opens a beat alone.** Small line: Inter 700 ALL CAPS white, word by word. Big line: Noto Serif Display italic chrome, word by word blur → sharp from the left. Captions **stay for the whole beat** (no 2-word chunks); the whole beat dissolves at once.
3. **Locked palette**: black/charcoal, chrome silver, white + ONE accent - ice cyan (`#BDF0FF` / `#6FD3F5` / `#2FA9DF`) by default, the brand accent when a Style Design is set. No second saturated colour. Footage slightly desaturated.
4. **All UI is dark ribbed glass**: 1.5 px border white 17 %, radius 24-34 px, tilted ±2-3°, enters with a pop (scale .72 + blur + 45° X flip → `back.out`), floats gently while idle, exits with a blur dissolve.
5. **Never cover the face, then respect the safe zone** (`style-guide.md` > Approved layout): big chrome word (`chromeSize` ~420) set high with its top half above the hair · tags at shoulder height · captions on the chest below the chin · left/right margins ≥ 65 px.
6. **Full-screen scenes**: enter with the **diagonal wipe** (edge parallel to the background diagonal) or a blur dissolve, exit with a blur dissolve; 2-3.6 s; never two in a row; always a small kicker + chrome title on top.
7. **Pacing**: the chrome word changes every beat; never more than 3 s of face + captions only; one big event (scene, card, counter, stepper) every 4-6 s.
8. **Sound under the voice**: pop for tags, shine when the scan line stops, whoosh into scenes, tick for typing and rolling digits.
9. **Snapshot before rendering, render at the source fps.**

## Known issues (verified)
- **`check` fails with `missing_timeline_registry`** on HyperFrames 0.8.x - **Cause:** the static linter only reads inline scripts, the timeline is built in `engine.js` - **Fix:** the template `index.html` registers `window.__timelines["main"] = window.__chromeTimeline` inline after `engine.js`. Keep that block when editing `index.html`.
- **`gsap_non_transform_motion` (error)** - tweening `top/left/width` is rejected → use `x/y/yPercent/scale`. The scan line moves with `y` in px = ratio x font size.
- **`text_occluded` (error)** for the chrome word behind the speaker / under `#grade` - intentional: the engine puts `data-layout-allow-occlusion` on every `.lt` letter and on `#grade`. Any new element that overlaps text on purpose needs the same attribute. Stepper nodes covered by the wire → `z-index:2`.
- **Chrome word clipped at the edge during a camera zoom** - the engine shrinks the word to the largest zoom while it is visible; still clipped → set a smaller `maxW` or `size`.
- **Render exits after ~2 s with no file and no error** (seen when run right after `check` in the same command) → run the render on its own; always check the file exists and `ffprobe` its duration.
- **Footage with screen-recording / phone B-roll after the talking head**: no chrome word on the B-roll part (it would hide the content). Shrink the footage with a camera key `[t, 0.72, 0, 330]` and put captions / tags / counter / stepper above y 1250.
- **Element visible before its animation** - every `fromTo(..., {immediateRender:false})` needs `gsap.set(opacity:0)` at build time (the `hide` and `popIn` helpers already do it).
- **Gradient text loses Vietnamese diacritics** - `background-clip:text` goes on each letter/word, never on the parent; serif words carry padding for the diacritics (`.wd`). Check the first and last frame of every reveal.
- **A dot-below hidden by the hair changes the word** (TẶNG "give" reads as TĂNG "increase", LẠI as LAI) - a chrome word
  with Ạ Ặ Ậ Ệ Ị Ọ Ộ Ợ Ụ Ự sits HIGHER: lower `size` / `y` until the dot clears the top of the head.
- **White shirt**: silver captions vanish on it → `--cap-shade: .6` in `:root` (dark plate behind the captions).
- **Bright, airy result wanted (or footage already graded, e.g. a 360 flat file)**: the default look darkens the footage →
  set `--footage` and `--grade-op` in `:root` (bright values are in the comments there).
- **Scene title with Â Ê Ô touches the kicker** → `kickerY: 270, titleY: 385`.
- **360 footage** (`video-360`): no chrome word during a tiny planet, a barrel roll or a pan - only on locked shots, face
  centred, at least 20 % of the frame free above the hair. Time the words from the cut transcript, as usual.
- **360 tour, or any footage that mostly shows a place**: the style still applies to the whole video. Build `a-roll.mp4` from
  the flat (cut) file. On face shots: chrome word behind the speaker as usual. On place shots there is no head to stand
  behind: chrome word in the upper third over the room, one or two glass tags naming what is seen, `counter` for areas and
  prices, `stepper` / flow scene for a list of rooms. Never cover the thing being shown; full-screen glass scenes only while
  the words are abstract (price terms, offer). The matte can pick up furniture on shots without a person: check those
  frames in the snapshot sheet, and use `subject: null` if it is torn.
- **Result has rounded grey cards, default key boxes and karaoke instead of chrome**: the default Remotion overlays were
  used and this skill's template never ran. Rebuild with the template; recolouring the cards is not this style.
- **Editing `index.html` after `build-sfx` ran**: never copy the template over it again (the SFX block is lost) - edit the exact lines, or copy again and rerun `build-sfx` + `apply-edit`. The `<!--SFX-->` / `<!--BGM-->` markers must not appear anywhere else in `index.html`.
- **GSAP and the fonts load from the Internet** (jsDelivr, Google Fonts; HyperFrames caches the fonts) - an offline machine renders without animation.

## Partial requests
- Fonts / colours / motion only → `style-guide.md`. Which component for which sentence → `components.md` + `pacing.md`.
- Building it in After Effects / Premiere / CapCut → use `reference-analysis.md` + `style-guide.md` as the spec (all in px, seconds, easing, hex). In AE: chrome word = Oswald Bold + Gradient Ramp / CC Light Sweep, speaker in front = Roto Brush.
- A new reference video in the same style → extract frames (`ffmpeg -vf fps=10,tile=5x4`, full-res frames at the interesting moments, `showspectrumpic` for the sound), describe the mechanics, propose new components/rules, and update this skill once the user agrees.

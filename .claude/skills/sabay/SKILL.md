---
name: sabay
description: Re-edit a Vietnamese vertical TikTok vlog / review / tour clip (9:16, real-life footage, often with burn-in captions) with HyperFrames WITHOUT changing the original pacing - top main-key per idea (pop), bottom sub-key caption-cover with word-sweep highlight, Gemini filler (IMG_01, IMG_02...) over long talking stretches, timestamp-locked zoom and soft SFX. Use when the user hands over a raw vlog/review/tour clip plus Gemini images and asks for a clean, professional, fun edit that keeps original cuts, audio and credits (suggested name "sabay").
---

# Vlog / Review / Tour TikTok VN - keep-the-original-pacing edit

## ⚖️ STYLE DESIGN - PRIORITY RULE (read this first)

If the edit prompt contains a **"STYLE DESIGN (BẮT BUỘC TUÂN THỦ 100%)"** section: the palette, fonts and tone in that section **COMPLETELY REPLACE** every color/font/branding rule in this skill (including the default palette and gradient below). Keep only: layout, timing rules, animation technique, render workflow, the bug fixes. Any illustration generated through /api/illustrations must pass the correct styleId in the prompt. NO Style Design section → use the default look in "STYLE (default)".

If the edit prompt ALSO contains a **"PHONG CÁCH DỰNG"** (video style) section: that section **WINS over this skill** for ALL visual and motion language - materials, transitions, camera moves, effects. This skill then keeps only PROCESS: step order, key/caption timing, filler placement rules, draft→final, QC. Do not mix this skill's default visuals into the video style - half-and-half is exactly the failure this rule exists to prevent.

This skill re-edits real footage (vlog / review / tour) that usually already has burn-in captions. The job is to make it look professional **without touching its rhythm**.
**Project structure:** scaffold with `npx hyperframes init`, then follow the layout in the `video-pipeline` skill: `index.html` + `compositions/*.html` + `assets/` + `renders/` + `hyperframes.json` + `meta.json`.
Inherited by reference (do NOT copy here): Vietnamese font + gradient-diacritics fix, sub-composition isolation, Windows/ffmpeg PATH, faster-whisper transcription, Render Contract, SFX lead-silence/loudness lessons → all in the `digizone-tiktok-vn` skill. Read its "VIETNAMESE FONT", "ENVIRONMENT", "Vietnamese TRANSCRIPTION", "SFX loudness and lead silence" and "RENDER CONTRACT" sections before building.

> ⚡ Read this whole file before building. Every ⚠️ is a rule that exists to prevent a known failure.

---

## ROLE
Video editor in HyperFrames. Overlay main keys, sub-key captions, Gemini filler scenes, zoom and SFX on top of the untouched source footage; render a vertical MP4.

## OUTPUT SPEC
- Platform TikTok, **9:16 - 1080×1920**, **30fps**.
- Duration, scene order, speed and audio = **identical to the source** (no cuts added, no speed ramps, no re-timing, no audio replacement). Output duration must equal source duration ±1 frame.
- Safe zone: keep **15% bottom (~288px)** and **12% right (~130px)** free of anything critical, except the sub-key which REPLACES the original caption position (see below).
- Main key zone: top, roughly `top: 200px` to `380px` (below the TikTok status/search bar, above the face).
- Each layer = its own sub-composition (`data-composition-src`), timed with `data-start`/`data-duration`/`data-track-index`.

## HARD RULES FROM THE BRIEF (non-negotiable)
1. **No auto-subtitles.** Do NOT generate a running karaoke caption track. Sub-keys reuse the ORIGINAL burn-in caption text + timing (OCR or reading frames), nothing more.
2. Keep original duration, scene order, speed, audio. Audio = the source audio track, untouched, running continuously (also under filler scenes).
3. Keep original credit, logo, stickers in the footage visible. Never cover them with a key, filler or cover box (check frames - see "Protected regions").
4. Vietnamese diacritics 100% correct on every overlay string.
5. Style Design in the brief overrides all colors/fonts/tone.

---

## STYLE (default - replaced by Style Design if present)
Professional, clean, fun. Light touch - the footage is the star.
- Font: **"Be Vietnam Pro"** (full VN coverage; embed per the `digizone-tiktok-vn` font section, in EVERY sub-comp).
- Main key: white `#FFFFFF` 800 weight uppercase, keyword(s) in warm accent `#FFD23F` (fun, high contrast on varied footage); `text-shadow: 0 4px 18px rgba(0,0,0,0.55)` for legibility (solid-color text → text-shadow is fine; gradient text needs `filter: drop-shadow` + the 0.5em padding fix).
- Sub-key: white text 700 on a rounded solid plate `rgba(16,18,28,0.92)`, highlight sweep bar `#FFD23F` at ~35% opacity behind the spoken word.
- Letter-spacing `-0.02em` on main keys. No glitch, no RGB-split, no shake.

---

## 1. MAIN KEY (top) - one per idea
| Rule | Spec |
|---|---|
| Count | 1 key per idea (an idea = one continuous point in speech) |
| Text | **2–6 words, UPPERCASE**, 1–2 keywords colored with the accent |
| Visibility | ONLY during its idea; off when the idea ends |
| Gap | **0.3–0.5s of NO main key** between two keys (use 0.4s default) |
| Overlap | NEVER two main keys at once; never a key running the whole video |
| Entrance | soft pop: scale 0.85→1.04→1 + opacity 0→1, 0.28s, `back.out(1.6)`; exit: opacity→0 + y -12, 0.2s |
| Max width | 900px, max 2 lines, centered, `font-size` 84–104px (shrink to fit, never below 72px) |

Procedure: from the transcript, segment into ideas → write each key (tight, punchy, accurate to what is said) → set `start` = first word of the idea, `end` = last word of the idea − 0.0, then enforce the 0.4s gap by trimming the PREVIOUS key's end (never push the next start later than the idea start by more than 0.15s).
---
name: tin-phap-luat-tiktok
description: Build a Vietnamese 9:16 legal-news TikTok (60-100s, "bản tin pháp luật") - a viral case, a new law/decree change, or a market price story explained with a fixed news package - split cover frame, persistent brand bar + "TƯ LIỆU MINH HỌA" tag, full-sentence black-box subtitles, case-file board / law-article / data-card scenes, highlighted legal source, credits outro. Use when the user asks for a law, legal Q&A, "tin pháp luật", "phổ biến pháp luật", gold price / policy news or "video kiểu Thư Viện Pháp Luật"; pairs with the video styles tin-phap-luat, ho-so-vu-viec, dieu-luat-navy-vang, bang-so-lieu-den-vang.
---

# Legal-news TikTok - the "bản tin pháp luật" package

Learned from studying a large Vietnamese legal-news channel (Dec 2026, 3 videos frame-sampled). We copy the **editing grammar**, never the channel's logo, name, slogan, orange colour or credits. Brand = the project's Style Design.

## ⚖️ Priority
- **Style Design** decides colours + fonts + logo. Where this skill says "accent colour" use the Style Design accent; "brand bar" uses the Style Design logo.
- **PHONG CÁCH DỰNG** section (if present) wins on visual/motion language. This skill keeps: script structure, layer stack, scene order, subtitle rules, legal-accuracy gate, QC.
- Render/technical rules (fonts with VN diacritics, gradient-text padding, zoom wrapper, SFX wiring, safe zone): follow the `digizone-tiktok-vn` skill - do not repeat them here.

## Output spec
- 1080×1920, 30fps, **60-100s** (observed 78s, 93s, 97s). Male formal news narration (credits on the channel name a human voice actor). Audio of the reference videos was NOT analysed - music bed/SFX density unknown; default: low tension bed at -24 LUFS under voice, SFX only on stamps/numbers/panel reveals.
- Scene length 3-8s, hard cuts or motion-blurred slides. No playful transitions, no emoji, no meme SFX.

## 1. Script structure (write this first, present to user for approval)
| # | Beat | Length | Scene type |
|---|---|---|---|
| 0 | **Cover** = TikTok thumbnail. Headline states the fact + legal angle ("…có dấu hiệu tội 'X'") | 1.5-2.5s | COVER |
| 1 | Hook: the shocking fact in one sentence | 4-6s | CLIP or BROLL |
| 2 | Context / who-where-when | 8-15s | CLIP or BOARD panels 01-02 |
| 3 | What happened (sequence) | 10-20s | BOARD panels 03-04 |
| 4 | **Legal basis**: quote the article verbatim, name law + article + year | 10-15s | SOURCE (law text) or ARTICLE |
| 5 | Penalty / consequence: concrete numbers (years, VND) | 6-10s | ARTICLE or DATA |
| 6 | Current status (police/court/authority statement) | 5-10s | SOURCE (official notice) |
| 7 | Advice to viewers ("Nếu phát hiện…, hãy…") | 5-8s | BROLL |
| 8 | Outro: logo, slogan, credits | 2-3s | OUTRO |

Market/data stories (gold, salary, prices) replace 2-5 with alternating BROLL+DATA scenes, each DATA scene one comparison.
Law-change stories replace 2-3 with "trước đây / quy định hiện hành / từ ngày X" ARTICLE scenes.

Tone: neutral, third person, no opinion, no sensational adjectives beyond the headline. Every number and date spoken must appear on screen.

## 2. Legal-accuracy gate (MANDATORY - a wrong article ruins the brand)
1. Every cited article must be checked against the official text (vbpl.vn, congbao.chinhphu.vn, or the user's source). Record law name, number, article, clause, effective date in `meta.json → sources[]`.
2. Check whether the law is still in force or amended (e.g. Bộ luật Hình sự 2015 sửa đổi; new codes effective 2026). If unsure → say "chưa xác minh" to the user and stop before render.
3. Wording "có dấu hiệu tội …" (signs of a crime) - never declare someone guilty before a court verdict.
4. Victims, minors, private individuals: blur faces and plates; never show full names of minors or addresses beyond commune/district.
5. Third-party viral clips: ask the user whether they hold rights or are using short news excerpts; flag copyright risk. Label all stock/AI footage "TƯ LIỆU MINH HỌA".

## 3. Layer stack (persistent over every scene except COVER/OUTRO)
| Layer | Position (1080×1920) | Spec |
|---|---|---|
| Brand bar | x 40, y 70, h ~110 | Style Design logo + brand name in a white pill/strip; static, no animation after the first frame |
| Tag | right of brand bar, same baseline | "TƯ LIỆU MINH HỌA" - white, condensed bold 34px, black 3px stroke; hide on scenes that show real footage of the actual case |
| Subtitle box | centre x, top at y ≈ 1230-1300, max width 900 | Full sentence (1-4 lines), white bold condensed sans 42-46px, line-height 1.3, background rgba(0,0,0,0.88), padding 18/26, radius 6. Changes per sentence with a 3-frame cut, **no karaoke, no word highlight** |
| Source label | directly above subtitle box | Red/accent box, yellow italic bold 32px, e.g. "Điều 185 Bộ luật Hình sự"; pops in (scale 0.9→1, 0.2s) when the article is first named |
| Disclaimer | centre, y ≈ 1590 | One line italic bold 28px, yellow (#FFE14D) with dark shadow: "Video nhằm mục đích cảnh báo, phổ biến pháp luật" |

Keep everything above y 1632 (TikTok bottom UI) and left of x 950.

## 4. Scene library
**COVER (frame 0, also the thumbnail)** - split at y ≈ 1080.
- Top: case photo/clip still, full bleed; optional circle inset (Ø 460-500, 8px white border) top-right with a close-up; 2-line overlay headline centred at y ≈ 800: heavy condensed sans uppercase 64-72px, yellow (#FFE600) fill, 6px black stroke.
- Bottom: solid Style Design accent panel. Logo circle Ø 220 overlapping the seam at left (x 60). Small date tag "Ngày đăng: dd/mm/yyyy" next to it. Brand name in serif small caps on a thin rule. Headline: 3-4 lines, **serif bold uppercase** (Noto Serif / Lora, VN subset) 64-70px, dark (#1A1A1A), quoted crime name in “ ”.
- Hold 1.5-2.5s, then hard cut.

**CLIP** - real footage 16:9 centred (y ≈ 380-1000), background = vertical dark-blue gradient or blurred copy of the clip; subtitle box below. Slow 1.0→1.04 scale.

**BOARD (case file)** - one large canvas (e.g. 2400×3600) holding numbered dashed panels; a camera group pans/zooms between panels (`power3.inOut`, 0.8-1.1s, motion blur via short `filter: blur(6px)` on the move). Panel: badge "0N" in a circle + uppercase label, dashed 3px rounded border (draw via stroke-dashoffset), white monoline icons, 2-4 lines of text with key words in accent (victim/fact) or red (offending act). Previous panel stays visible at 35% opacity.

**ARTICLE (law explainer)** - navy background + gold particles; pill badge at top ("QUY ĐỊNH HIỆN HÀNH"); main sentence reveals word-by-word synced to word timestamps, key phrase gold + underline draw; "ĐIỀU xxx" card slides out of a 3D book; red stamp ("HỦY", "BÃI BỎ") drops with a 0.15s shake; source caption small caps gold at y ≈ 1500.

**SOURCE (document proof)** - screenshot of the law text or the authority's public notice on a white card (width 860, slight shadow) over dimmed B-roll; the relevant clause gets a yellow highlight swept left→right while narrated; brand header strip on the card is the user's brand, never the source site's.

**DATA** - near-black bg, pill tag, 2-line title (2nd line accent), stacked rounded cards slide in from below 0.12s apart, numbers count up, ▼ red / ▲ green delta chips. No subtitle box on DATA scenes.

**BROLL** - stock or AI image (style art applies), cold grade (saturation -30%, slight teal shadows), Ken Burns 1.0→1.06; subtitle box on.

**OUTRO** - Style Design accent background with subtle hex/geometric pattern, logo centred, brand slogan italic, website, credits bottom-left: "Nội dung: … / Dựng hình: … / Giọng đọc: …" (ask the user for names; omit if none).

## 5. Workflow
1. Collect: story source URL/text, legal sources, clip/photo assets (and rights), brand (Style Design), credits names.
2. Write script + scene table (beat | timecode | scene type | on-screen text | source) → user approval.
3. Legal-accuracy gate (section 2) → list sources to user.
4. Voice: record or TTS (offline-voice skill); transcribe for word timestamps.
5. Build in HyperFrames following `video-pipeline` layout; persistent layers in the root composition, scenes as sub-compositions.
6. Draft render → frame check: cover frame readable at thumbnail size (scale to 270×480 and read it), every diacritic intact, subtitles never overlap the source label, faces blurred, disclaimer visible on every non-cover scene.
7. Final render + caption text for posting: title sentence + 2-3 hashtags (brand hashtag + topic).

## Lessons / gotchas
- **Symptom:** cover headline unreadable on the TikTok grid. **Cause:** text in the top half only. **Fix:** the bottom serif panel carries the full headline; test at 270×480.
- **Symptom:** viewer thinks stock footage is the real case. **Fix:** "TƯ LIỆU MINH HỌA" tag on every stock/AI scene.

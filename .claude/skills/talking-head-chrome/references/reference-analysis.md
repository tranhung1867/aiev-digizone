# The two reference reels (1080x1920, 50 fps, 10 s each)

V1 - female real-estate agent, outside the house → kitchen. V2 - male speaker, warm-lit studio, content agency. The "FINAL · CLAUDE" label, the orange progress bar at the bottom (V1) and the orange logo top-right (V2) are **preview chrome / watermarks**, not part of the style (`progress: true` adds a progress bar if wanted). The reference frames are not distributed with this skill - this file is the spec.

## 1. Edit rhythm - one beat per sentence
| V1 | Content |
|---|---|
| 0.0-1.55 | Beat 1 (outside): chrome **CONDO** behind the head, tag "This condo" (0.1) + "Ready to list" (0.4), small line "WE WERE GETTING READY TO LIST", serif "We never had to" (0.8). |
| 1.55-1.70 | Blur dissolve of the whole overlay + horizontal footage smear → cut to the kitchen. |
| 1.75-4.95 | Beat 2 (kitchen): caption word by word "A UNIT NEARBY GOT LISTED" (1.8-2.0), photo card rises (2.4), badge "Listed" (2.75), status pill "Under contract ✓" (2.9), chrome **LISTED** rises (3.0-3.4), serif "Under contract" (4.0). Jump zoom at 3.5. |
| 4.95-5.1 | Overlay dissolves; cyan orb floats over the footage (5.0) - **leads** into the next scene. |
| 5.2-5.35 | Diagonal wipe: dark ribbed glass sweeps in from bottom-left, thin white diagonal edge. |
| 5.3-7.85 | Full-screen scene: "WITH" + chrome **MULTIPLE OFFERS**; orb at the end of row 1 → "1 Offer 1" (5.9) → cyan wire curves right → "2 Offer 2" (6.4) → wire curves → "3 Offer 3" (6.9). |
| 7.85-8.05 | Blur dissolve back to the talking head. |
| 8.05-10 | Beat 3: caption "HE HAD A BUYER WHO MISSED OUT", tag "Listing agent" (8.4), no chrome (breathing beat). |

| V2 | Content |
|---|---|
| 0.0-0.2 | Intro: dark teal perspective grid → dissolve into the speaker. |
| 0.2-1.65 | Beat 1: chrome **MULTI** → swaps to **CONTENT** (1.1) inside the beat; tags "Content company", "Seven figures"; serif "Seven-figure"; **counter $1,000,000** rolls 0.6-1.4. |
| 1.7-1.9 | Overlay dissolves → blur dissolve. |
| 1.9-4.1 | 3D B-roll: UI board (landing page, cards "ONE CLEAR STORY", "Big Numbers", "Live Charts") tilted ~50°, camera flies down, heavy motion blur. |
| 4.1-4.25 | Diagonal wipe into the glass scene. |
| 4.25-5.9 | Scene: "RIGHT NOW WE ARE LOOKING FOR" + chrome **FULL-TIME**; search bar types "Full-time editors" (4.3-4.8, with cursor); 3 cards "Editor / Full-time" pop at angles (4.9-5.1); middle card selected (cyan check, cyan bar fills) 5.4. |
| 5.9-6.1 | Reverse diagonal wipe → talking head. |
| 6.1-7.6 | Beat: chrome **EDITORS**, tags "Our clients", "To create"; serif "Quality content"; studio photo card + badge "Our clients" + pill "To create ✓". |
| 7.6-10 | Beat: chrome **BECOME** → **LEADERS** (8.8, cyan scan 9.1-9.7); tags "Leaders", "The media team"; serif "The media team"; **stepper** 1 Editor → 2 Quality content → 3 Leader (8.3-9.4). |

**Pattern:** beats of 1.5-3 s; each beat has 3-5 layers arriving 0.1-0.4 s apart (tag 1 → tag 2 → chrome word → serif → card/badge/pill). A full-screen scene of 1.6-2.6 s every ~4-5 s. Everything in a beat dissolves **together** (blur dissolve 0.15-0.25 s) on the next beat. No hard cuts of the overlay mid-beat.

## 2. Typography
- **Chrome headline**: tall bold condensed grotesk (Bebas / Druk / Oswald type), ALL CAPS, ~330 px cap height, 780-880 px wide, centred, centre at eye-to-forehead height → **the speaker covers the middle of the word** (CONDO: the "N" is hidden by the head). Silver material: white top, dark grey band in the middle, bright again at the bottom, soft drop shadow.
- **Caption tier 1**: geometric sans semi-bold (Inter / SF 700), ALL CAPS, ~44 px, white, soft shadow - at the chest.
- **Caption tier 2**: italic condensed high-contrast display serif (Instrument Serif Italic type), ~120 px, soft silver gradient, right under tier 1 (negative gap).
- **Scene kicker**: Inter 700 ALL CAPS ~44 px white above a ~150 px chrome title.
- **UI**: Inter 500, 36-52 px, white; secondary grey #AAB3BC.

## 3. Text animation
- Chrome in: (a) blur 18 px + scale 1.25 → sharp, letters 25 ms apart (MULTI, CONDO); (b) **letters rise from below** + blur (LISTED, LEADERS), 0.4-0.55 s ease-out.
- **Cyan scan line**: a cyan band tints the word + a white-cyan line ~8 % wider than the word on each side runs top → bottom in 0.6-0.8 s; then the line rests across the word (~55-60 % height) like a reflection, with a **4-point sparkle** at the left edge of letters 1-2.
- **Halftone**: 16 px white dot grid, fading in an ellipse around the chrome word (behind the speaker).
- Swapping the chrome word inside a beat: old word blurs out, new one comes in immediately (MULTI → CONTENT, BECOME → LEADERS).
- Small caption: per word opacity + blur 6 px + y 12 → 0, ~0.2 s. Serif: per word blur 14 px sliding from the left, 0.5 s.
- **Counter**: each digit in its own ribbed-glass cell, silver digits roll vertically with motion blur, settle left → right (~0.9 s + 90 ms per cell); "$" and "," stay still.
- **Typing** in the search bar: per character, blinking white cursor.

## 4. Motion graphics & UI
- **Tag pill**: 290x95 px, radius 24, dark glass + vertical ribs, 66 px icon cell radius 16 (white→grey 3D icon), 38 px text. Two tags either side of the shoulders, ~25 px height offset, tilted −2° / +2.5°, pop 0.3 s apart, gentle float.
- **Photo card**: 640-660 px, ribbed header "🏠 A UNIT NEARBY" 32 px ALL CAPS, 300 px image, radius 28, perspective tilt (rotateY −5°, rotateX 4°) turning slowly; square **badge** 124 px (icon + "Listed") over the top-right corner; **status pill** "📅 Under contract ✓ (round green check)" over the bottom-left corner.
- **Flow chain**: glass rows 520x140 radius 30, staggered left (x 135) / right (x 395), 210 px apart; 68 px cyan number cells; glowing cyan wire joins the right edges of the rows with a "}" curve bulging right; the **cyan orb** runs along the wire and draws it behind itself; each row appears when the orb arrives.
- **Search**: 810x104 bar radius 52, dark glass + magnifier; 3 result cards 236x284 (grey round avatar, "Editor" 42 px, "Full-time" grey, 3 progress bars) rotated −4° / 0 / +4°; the picked card lifts, cyan border, cyan check, cyan bar.
- **Stepper**: ribbed glass box 840x236 radius 34; glowing 76 px round cyan nodes with dark numbers; cyan wire drawn left → right between nodes; 30 px labels under the nodes.
- **3D UI board**: a plane of UI cards (image + chrome title + serif) tilted rotateX ~50°, camera slides along it with motion blur.

## 5. Transitions
1. **Blur dissolve** (most common): overlay + footage blur 12-18 px, slight brighten, 0.15-0.3 s → next shot.
2. **Diagonal wipe** into a glass scene: edge parallel to the background diagonal (bottom-left → top-right), thin white line on the edge; the footage behind darkens + blurs.
3. **Dissolve out** of a glass scene back to the speaker (0.2-0.3 s, ghosting).
4. **Jump zoom** on the talking head (1.0 → 1.1-1.2) on a new idea.
5. Teal grid intro → dissolve.

## 6. Sound (spectrum)
- V1: clear background music (tonal, steady) + dense short **clicks/ticks** at 0.1-0.8 s (every UI pop / word), a rising sweep cluster (whoosh/riser) 4.3-5.3 s leading into the full-screen scene.
- V2: voice first, thin ticks on the pops, no prominent music.
→ Skill: soft music −20 dB, pop/tick for UI, shine for the scan line, whoosh for scenes, tick for typing and rolling digits.

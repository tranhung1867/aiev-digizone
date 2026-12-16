# Style guide - Chrome Glass UI

## APPROVED LAYOUT + SAFE ZONES (user-approved - use as the default)
Priority 1: **NEVER COVER THE FACE**. Priority 2: safe zones. HyperFrames `outside_safe_zone`: Reels y 269-1248 x 65-1015 · Shorts y 288-1248 x 48-888 · TikTok y 240-1260.

Final approved layout (talking head, measured on a real source):
- `chromeY` 430 · `chromeSize` 420 · `chromeMaxW` 1000 - big chrome word set high, its top half above the hair.
- **`tagY` at SHOULDER height** (1075 on that source, either side of the beard) · `tagInset` [75, 75]. Tags must end ≥ 10 px before the small caption line.
- **`capY` on the CHEST, below the chin** (1300 on that source; block 1210-1390) · `capMaxW` 900.
- Photo card right below the captions (y 1440, w 580, imgH 170), no status pill.
- TRIED AND REJECTED: captions at y 1138 + tags at cheek height (y 940) to squeeze into the 1248 band → covered the face. On the talking head, captions may go ~150 px past the safe band; they must NEVER go on the face.
- Glass scenes: `kickerY` 300, `titleY` 362, flow `y` 680.
- **Phone / screen B-roll filling the middle**: shrink the footage with a camera key `[t, 0.72, 0, 330]` (smaller + pushed down, black covers the border) → stepper/counter top 290, captions `y` 610, tags `y` 1000 either side of the device. NO text below 1250.

Check: `npx hyperframes check --json --samples 40` → filter `outside_safe_zone` with rect.bottom > 1250 or left < 64 / right > 1016 (ignore `#behind`).

## Vertical grid (1080x1920) - defaults, re-measure per footage
| Layer | y | Notes |
|---|---|---|
| Chrome word | centre `chromeY` ≈ between top of head and eyes | ≤ 880 px wide **after zoom**, ~310 px tall. Big head (≥ 45 % of frame width, thick hair) → push it up so the **top half of the word clears the hair** (top of head 510, eyes 880 → chromeY 540). At eye height the word is almost fully hidden |
| Tag pills | top `tagY` ≈ shoulders (chromeY + 250..300) | left x 110, right 120 from the right edge |
| Captions | centre `capY` ≈ chest (1150-1200) | small line 46 px + serif 120 px |
| Card / counter / stepper | top 1300-1340 | bottom ≤ 1720 (app UI safe) |
| Glass scene: kicker / title | 268 / 330 | content from 690 |

## Fonts (Google Fonts, OFL, full Vietnamese diacritics - HyperFrames downloads and caches them on check/render)
- **Oswald** 600-700 → giant chrome word, scene titles, counter digits. (Closest to the reference's tall condensed grotesk; Bebas Neue is closer but has NO Vietnamese diacritics.)
- **Inter** 500-800 → small ALL-CAPS caption line, tag / card / result labels, kickers.
- **Noto Serif Display** Italic 400-600 → big italic serif caption line. (The reference uses a display serif like Instrument Serif - no Vietnamese diacritics, hence Noto Serif Display.)
- Changing a font: edit the `<link>` and the `--head-font / --cap-font / --serif-font` variables in `index.html`, plus the `EM` factor in `engine.js` (character width used to auto-fit words).

## Colours (`:root` in index.html)
- Chrome: vertical gradient `#fff → #f1f4f7 → #b9c0c8 → #6f7781 (dark band at 50 %) → #e9edf1 → #a7afb8 → #f7f9fb` (`--chrome`); a softer one for the serif (`--chrome-soft`).
- Ice cyan: `#BDF0FF` / `#6FD3F5` / `#2FA9DF` - scan line, orb, wires, nodes, checks, progress bars.
- Dark glass: `rgba(38,40,44,.86) → rgba(9,10,12,.92)` + 15 px vertical ribs (`--rib`), border `rgba(255,255,255,.17)`.
- Scene background: charcoal `#141618 → #2b2f33`, 44 px ribs, grey glow bottom-centre, lower-right half 7-12 % brighter, split by a 55 % white diagonal.

## Brand mapping (Style Design → `:root`)
All accent colours live in `:root` of `index.html` and the engine reads them at build time - change nothing else.
| `:root` variable | Default (ice cyan) | From the Style Design |
|---|---|---|
| `--cy2` / `--cy2-rgb` | `#6FD3F5` / `111,211,245` | `accent` (main glow: scan line, orb, nodes, cyan words) |
| `--cy3` / `--cy3-rgb` | `#2FA9DF` / `47,169,223` | `accent` ~25 % darker (outer glow) |
| `--cy1` / `--cy1-rgb` | `#BDF0FF` / `189,240,255` | `accent` ~60 % mixed with white (highlight, `*word` colour) |
| `--wire-rgb` | `142,221,247` | `accent` ~30 % mixed with white (flow wire) |
| `--on-accent` | `#062b3a` | text on accent fills: dark for light accents, `#ffffff` for dark/saturated ones (red, deep blue) |
| `--cap-font` | Inter | brand body font (must have Vietnamese diacritics) |
| `--head-font` | Oswald | keep, unless the brand heading font is tall + condensed |
Never recolour `--chrome`, `--chrome-soft`, `--glass`, `--rib` or the scene charcoal - that is the style's material. Accent too dark or too close to charcoal (contrast < 3:1 on `#141618`) → use the brand `primary`.
Verified: Digizone red `#ED3C47` (`--cy1 #FFC2C6`, `--cy3 #B8222C`, `--on-accent #fff`) recolours every glow, wire, node and highlight; chrome and glass stay silver/black.

## Materials
- **Chrome**: `background-clip:text` vertical gradient with a dark band at 50 %, set on **each letter** (`.lt`) - a gradient on the parent disappears once a child has a filter/transform. Shadow `drop-shadow(0 6px 10px rgba(0,0,0,.35))`.
- **Ribbed glass**: `--rib` (15 px ribs) over the dark glass gradient; 1.5 px border white 17 %; top inset highlight 16 %; shadow `0 16px 34px rgba(0,0,0,.55)`.
- **Cyan glow**: box-shadow `0 0 16px rgba(111,211,245,.95), 0 0 44px rgba(47,169,223,.6)`; SVG wires get a two-layer cyan `drop-shadow`.
- **Footage**: contrast 1.05, saturate .92; `#grade` darkens the top 260 px and bottom 760 px, light vignette.

## Motion (seconds · easing)
| Element | In | Out |
|---|---|---|
| Small caption word | 0.24 · power2.out (blur 6, y 12) | whole group 0.28 blur 12 · power2.in |
| Serif word | 0.5 · power3.out (blur 14, x −18) | same |
| Chrome word (blur) | 0.55 per letter, 25 ms stagger · power3.out (scale 1.25, blur 18) | 0.3 blur |
| Chrome word (rise) | 0.55 per letter, 35 ms stagger (yPercent 55, blur 12) | 0.3 blur |
| Scan line | 0.75 · power1.inOut, starts t+0.12; rests 0.35 · power2.out | with the word |
| 4-point sparkle | 0.35 · back.out(2), then slow 45° spin | with the word |
| UI pop (tag, badge, result card, counter cell) | 0.55 · back.out(1.5), scale .72, rotX 45, blur 10 | 0.28 blur |
| Photo card | 0.6 · power3.out (y 90, rotX 28, blur 16), then slow turn | 0.28 blur |
| Diagonal wipe into a scene | 0.5 · power2.inOut | dissolve 0.32 blur 12 |
| Camera | jump (d=0) on a new idea, drift +2.5 % per key | - |

Animate **only transform / opacity / filter / clip-path** (HyperFrames rejects tweens on `top/left/width`).

## Writing the words
- Chrome: 1 word, ideally 3-8 letters (CONDO, LISTED, EDITORS). Long words (MULTIPLE OFFERS) only as glass-scene titles.
- Small line: the lead-in in ALL CAPS, 2-6 words. Serif line: the 1-3 word payoff, sentence case ("Under contract", "Quality content").
- Tags: 1-2 words + a matching icon (`home, target, calendar, star, money, team, trophy, megaphone, search, user, bolt, lock, chart, clock, building, play, book, fire, heart, rocket, eye`).
- Vietnamese: keep chrome words short (VỐN, LÃI, NHÀ, ĐẤT, KHÁCH); all three fonts carry the diacritics.

## Sound levels
SFX peak = voice peak − 18 dB (`SFX_UNDER` env in `build-sfx.cjs`). Baked-in music (only if `EDIT.bgm` is set) mean = voice mean − 20 dB (`BGM_UNDER` / `EDIT.bgm.under`). Measured on the demo: mix −18.7 dB mean = original voice. Bundled SFX are CC0 (`template/sfx-lib/LICENSE.md`); `SFX_LIB=<folder>` or `EDIT.sfxLib` swaps in another library with the same file names (never commit a paid library to this repo).

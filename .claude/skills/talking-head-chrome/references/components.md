# Component catalog (`edit.js`)

## `window.EDIT` frame
```js
{ duration, fps, aroll: "a-roll.mp4", subject: "subject.webm" | null,
  face: [x, y], chromeY, tagY, capY, drift: 0.025, speed: 1, progress: false,
  chromeSize: 420, chromeMaxW: 1000,         // chrome word size / max width (engine defaults 310 / 880)
  tagInset: [75, 75], capMaxW: 900,          // tag left/right margins, caption width (keeps them in the safe zone)
  sfxLib: null,                              // folder of .wav named like sfx-lib/; empty = bundled CC0 sfx-lib
  cam: [[t, zoom, x, y, d, ease]],           // d=0 jump cut; d>0 eased move
  caps: [ { t, end, tx, y?, sm?, serif?, out?: "blur"|"cut", serifSfx? } ],
  fx: [ ... ], bgm: null | { src, offset, under?, fadeIn?, fadeOut? }, sfx: [[t, "file", gainDb, "peak"|"start"]] }
```
Caption string: `"WORD@t WORD@t / ~Serif@t words@t"` - ` / ` = new line, `~` at line start = big serif line, `*WORD` = cyan word in the small line, `_` = non-breaking space, a word without `@t` = previous word + 0.12 s.

## Overlays on the talking head
| type | Parameters | Notes |
|---|---|---|
| `chrome` | `t, end, text, y?, size?, maxW?=880, enter: "blur"\|"rise", scan?=true, scanAt?, scanDur?=.75, sparkX?=14 (%), dots?=true, dotsOpacity?=.5, push?=.045, behind?=true` | The signature. Auto-shrinks to the largest camera zoom while visible. Two words in one beat: two `chrome` entries back to back (end of the first = t of the second). |
| `tags` | `t, end, items: [{icon, text, at?, side?: "left"\|"right", x?, y?, r?, rot?, size?, end?}], y?` | By default even items go left, odd items right. |
| `card` | `t, end, img, label, icon?, w?=660, x?, y?=1330, imgH?=300, badge?: {icon, text, at}, status?: {icon, text, at, check?}` | Image: one the user supplied, an AI illustration (only when the brief allows), or a frame from the footage (`ffmpeg -ss T -frames:v 1`). |
| `counter` | `t, end, value: "$1,000,000", y?=1330, settle?=.85, stagger?=.09, scale?` | Rolling digits; non-digit characters stay still. |
| `stepper` | `t, end, steps: [..], at: [..], y?=1290` | 2-4 steps; `at` = when each step's word is spoken. |
| `orb` | `t, end, x, y` | Orb that leads into a flow scene: put it exactly at the end of row 1 (`x1 + w − 6`, `y + 70`; default 669, 760). |

## Full-screen scenes
`{ type: "scene", t, end, kicker, kickerAt?, title, titleAt?, titleSize?, enter: "diagonal"|"dissolve", content }`
- `content: { type: "flow", items: [{ text, at }], y?=690, gap?=210, w?=540, x1?=135, x2?=395 }` - 2-4 rows.
- `content: { type: "search", query, typeAt, typeEnd, results: [{ title, sub, icon }], resultsAt, pick?=1, pickAt }`.
The kicker is a word string with `@t` (word by word). The chrome title is Oswald, letters rising.

`{ type: "board", t, end, tiles: [{ img } | { sub, title, serif }], cols?=3, tilt?=50, fromY?, toY? }` - camera flies over a 3D UI board (B-roll when the speaker talks about a product / website / system). 6-12 tiles.

## Transitions / other
| type | Parameters |
|---|---|
| `grid` | `t=0, end=.3` - teal grid intro |
| `blur` | `t, d=.3` - footage blur on a shot change / cut |
| `flash` | `t` - short white flash (rare) |

## Automatic SFX (`build-sfx.cjs`)
chrome → swipe on entry + shine when the scan line stops · tags → pop per item · card → swipe + pop (badge) + tick (status) · counter → tick run + impact when it settles · stepper → pop per node · scene → whoosh + shine (title) + pop (rows/results) + typing ticks + shine (pick) + swipe out · board → riser + whoosh · blur → swipe · serif line → soft tick · camera push ≥ +0.1 → soft swipe.
Extra hand cues: `EDIT.sfx = [[time, "file name without .wav", gainDb, "peak"|"start"]]`.

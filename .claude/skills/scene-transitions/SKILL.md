---
name: scene-transitions
description: How to choose and place transitions between scenes for every kind of video in the AI Edit Video system - when a plain hard cut is right, which of the 25 built-in types fits which moment (whip, zoom-through, flash, light leak, glitch, iris, clock, cover...), how long, how many, and the exact meta.json / 360 shot fields. Read when the edit prompt has the "CHUYỂN CẢNH" section, when scenes are being joined on the timeline, or when the user asks for "chuyển cảnh", "transition", "hiệu ứng chuyển".
---

# Scene transitions

A transition tells the viewer something: "same idea, keep going", "new place", "later", "new chapter". If it
tells nothing, use a hard cut.

If the edit prompt has a PHONG CÁCH DỰNG (video style), its motion spec decides the look. Use this skill only for
placement, count and the fields, and pick the built-in type nearest to the style.

## Choose by what changes at the cut

| At the cut | Use | Seconds |
|---|---|---|
| Same speaker, same topic, tightened talk | hard cut, or a punch-in (`zoom`) after it | 0 |
| Cut lands on a strong word or action | hard cut on that frame | 0 |
| Next item of a list, next product | `slide-left` / `slide-up`, `wipe-diagonal`, `cover` | 0.3-0.5 |
| New place, "đi qua đây xem" | `whip-left/right/up/down`, `zoom-through` | 0.2-0.35 |
| Wide view into a detail / detail back to wide | `zoom-in` / `zoom-out`, `iris` | 0.3-0.5 |
| Time passes, before / after | `fade`, `blur`, `clock` | 0.5-1.0 |
| New chapter, change of mood | `dip-black`, `cover` in the brand color | 0.4-0.6 |
| Photo moment, reveal, result | `flash` | 0.2-0.3 |
| Memory, travel, warm lifestyle | `light-leak` | 0.5-0.7 |
| Tech, AI, error, warning | `glitch` | 0.2-0.35 |
| Playful, high energy | `spin` | 0.3-0.4 |

By genre: law, health, news, finance use `fade`, `wipe-*`, `slide-*`, `cover` only. Sales, tour and vlog can use the
energetic ones. A podcast or talking head is mostly hard cuts.

## Limits

- **Hard cut is the default.** Decorated transitions sit where the topic, place or time changes, not on every join.
- **One main type per video plus at most two accents.** Never the same decorated type on every join.
- `flash`, `light-leak`, `glitch`, `spin`, `clock`: each at most twice per video.
- Keep one direction: moving forward is `left` (new scene comes from the right). Use the opposite only for going back.
- Match what is on screen: subject walking or camera panning right -> `whip-right` is wrong, `whip-left` keeps the motion.
- Never let a transition cover the key word of a sentence. Place the join in the breath between two sentences.
- `dip-black` longer than about 16 frames is reported as black frames by QC. Keep it at 0.55 s or less.
- Fast types need motion around them. Two still text cards joined by `spin` look like a template.

## Fields (Remotion timeline, `meta.json`)

`transition` belongs to the OUTGOING scene and describes how the NEXT one enters. The last scene has none.

```json
{ "id": "s1", "srcVideo": "assets/a.mp4", "from": 0, "to": 4.2,
  "transition": { "type": "whip-left", "frames": 8 } },
{ "id": "s2", "srcVideo": "assets/b.mp4", "from": 0, "to": 5,
  "transition": { "type": "cover", "frames": 16, "color": "#ed3c47" } }
```

- `frames` (0-60) = seconds x fps. It plays over the first frames of the next scene while the last frame of the outgoing one
  is held. **Total length does not change**, so captions, sfx and voice stay in sync. Always use this one.
- Keep `frames` at or below a third of the shorter scene.
- `transitionOverlap` is the older way: it overlaps the two scenes and pulls everything after it EARLIER. Do not add it to
  a video that already has captions, voice or sfx. When it is above 0 it wins over `frames`.
- `color` is only for `cover`. Use the primary color of the Style Design.
- Types: `fade` `slide-left` `slide-right` `slide-up` `slide-down` `wipe-left` `wipe-right` `wipe-diagonal` `zoom-in` `zoom-out`
  `zoom-through` `blur` `whip-left` `whip-right` `whip-up` `whip-down` `spin` `iris` `clock` `flash` `dip-black` `light-leak`
  `glitch` `cover` `none`.

**One long footage scene has no joins, so nothing plays.** To put a transition inside it, split the scene at the join:
`{from: 0, to: 12.4}` and `{from: 12.4, to: 30}` of the same file, with `transition` on the first. Splitting the same take
in the middle of a sentence looks like a mistake; split only where the picture really changes.

## Inside a HyperFrames composition

Scenes that live in one composition are joined there with GSAP or shaders. Read
`.claude/skills/hyperframes/references/transitions.md`, then only the category file you need. The table and limits above still apply.
Do not stack both: a composition that already animates its exit gets a hard cut on the Remotion timeline.

## 360 footage

Joins between angles are made in the shot list, not on the timeline: `join` on the shot being ENTERED =
`"cut"` (default), `"whip-left"`, `"whip-right"`, `"zoom"`. See the `video-360` skill.

## Sound

Only when the brief allows sound effects, and only from the list it allows. Swoosh on whip / slide / zoom-through, camera flash
on `flash`, glitch on `glitch`. Start the sound 2-3 frames before the join, volume 0.2-0.35. `fade`, `blur` and
`dip-black` are silent.

## Check

Extract the frames at the start, middle and end of each decorated join. In the middle frame both pictures must belong to
the move, no uncovered strip at the edges, no caption cut in half. In the report list: time | type | why.

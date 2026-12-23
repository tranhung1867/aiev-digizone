---
name: video-360
description: Turn 360 footage (Insta360, GoPro MAX, Theta - stitched 2:1 equirectangular MP4 or raw .insv) into a normal flat video by choosing the camera angles yourself - look at the labelled overview sheets, write a shot list with yaw/pitch/fov keyframes, check it on preview stills, then render assets/<name>.flat.mp4 through the /view360 API. Read this BEFORE anything else when the edit prompt has the section "VIDEO 360", when an asset is a .insv file, or when the user asks to change the angle / follow someone / look another way in 360 footage.
---

# Video 360 - you are the camera operator

## Principles

1. **You choose the angles, the server does the geometry.** Never hand-roll `ffmpeg v360` and never put a
   360 file straight on the timeline (it shows up as a warped panorama).
2. **Angles come first, before transcribing, trimming, captions or scenes.** The flat file has EXACTLY the
   same duration and audio as the 360 source, so a transcript made from either one fits both.
3. **Never guess an angle you have not seen.** Every yaw in the plan must be read off an overview sheet, and
   every shot must be checked on a preview still before rendering.
4. The source project frame (`meta.json` width/height) decides the output shape. No reframing afterwards.

## Angle convention

| Field | Meaning |
|---|---|
| `yaw` | 0 = centre of the overview image, positive = to the right, `-180`/`180` = directly behind |
| `pitch` | 0 = horizon, positive = look up, negative = look down |
| `fov` | field of view along the LONG side of the frame, 40-120, default 90 |

Pans take the short way around: 170 -> -170 is a 20 degree move, not a 340 degree spin.

## Step 1 - Look

```
POST http://localhost:6869/api/projects/<id>/view360/analyze
body: {}      # or { "source": "assets/clip.mp4", "start": 12, "end": 20, "everySec": 0.5 }
```

Returns `sheets[]` (two moments per image, a grid line every 30 degrees, time in the corner) plus
`durationSec`, `target`, `everySec`. **Read every sheet.** At most 40 moments per call, so long clips are
sampled more sparsely: check the returned `everySec`.

Write down, per moment: who/what is there, at which yaw and pitch (eye level of the face, not the belly), and
what they do. If a transcript exists, line it up: who is speaking, what is being pointed at.

Then call it again with `start`/`end`/`everySec` 0.5-1 on every stretch where the subject MOVES. Two-second
sampling loses a walking person between keyframes.

**Tilted or sideways picture** (common with raw `.insv`): pass `level: { yaw, pitch, roll }` until the
horizon is flat, then send the SAME `level` to preview and apply. Read yaw values only from the levelled sheets.

## Step 2 - Direct

- **Follow the story, not the scenery.** The speaker holds the frame; cut away only when something is
  mentioned, pointed at, or reacts.
- **Open on the strongest view** in the first 2-3 seconds, not on the camera's default front.
- **Hard cut between directions, pan only to follow.** Going from the speaker to something behind the camera is
  two shots, not a 180 degree pan. Stay under 45 degrees/second (the API warns above it).
- **Shots of about 3-8 seconds** for short vertical video; hold longer while someone is explaining. A locked
  shot needs ONE keyframe - do not add drift for its own sake.
- **Cut at the end of a sentence**, never mid-word.
- **Framing by fov:** 90 = standing person with surroundings, 65-80 = waist up, 50-60 = face (check sharpness),
  100-115 = place/room, group. Above 110 the edges stretch: keep faces out of the edges.
- **Headroom:** in 9:16 put the face in the upper third - aim `pitch` 10-20 degrees BELOW the face - and
  leave the bottom free for captions.
- **Avoid** the selfie stick/tripod (pitch below about -50), the photographer unless they are the subject, and
  the stitch seam of raw footage (about yaw 90 and -90) running through a face.
- **Resolution is finite.** A 5.7K source has 16 pixels per degree: fov 90 is about 1440 real pixels on the long
  side, fov 50 only 800. Prefer a wider shot over a soft close-up.

## Step 3 - Preview, then fix

```
POST http://localhost:6869/api/projects/<id>/view360/preview
{
  "shots": [
    { "start": 0, "end": 4.2, "reason": "Hook: người nói nhìn thẳng máy",
      "keyframes": [{ "t": 0, "yaw": -35, "pitch": -8, "fov": 75 }] },
    { "start": 4.2, "end": 11, "reason": "Bám theo khi đi sang quầy",
      "keyframes": [{ "t": 4.2, "yaw": -35, "pitch": -8 }, { "t": 7, "yaw": 5, "pitch": -8 }, { "t": 11, "yaw": 48, "pitch": -8 }] }
  ]
}
```

Shots run in order and cover the whole clip (gaps keep the previous angle; overlaps are rejected). `reason` is
shown to the user on the dashboard: write it in Vietnamese, concretely.

Read every still. For each: is the subject inside the frame, head not cut, horizon level, nothing ugly at the
edge? Off target -> fix the yaw by what you see (half a frame width in 9:16 at fov 90 is about 29 degrees; in
16:9 about 45) and preview again. Preview is cheap, rendering is not. Do not render with a bad still left.

## Step 4 - Render

`POST .../view360/apply` with the same body -> `202 { job, output, warnings }`. Poll `GET /api/jobs/<id>`.
A moving shot renders several times slower than a locked one (the projection is recomputed every frame).

Result: `assets/<name>.flat.mp4` and `assets/<name>.view360.json` (the plan that was rendered). Grab 2-3
frames of the flat file with ffmpeg at the middle of moving shots and look at them. Then continue the
normal pipeline on the flat file; call `/auto-trim` with `"source": "assets/<name>.flat.mp4"`.

Final report must include: time | direction | reason for every shot.

## Changing an angle later

Read `assets/<name>.view360.json`, change only the shot the user named, preview, apply. The flat file is
replaced under the same name with the same duration, so the timeline stays valid - unless it was trimmed
(`.flat.cut.mp4`): then run the trim again with the same approved ranges.

## Known issues

- **Raw `.insv`:** the server merges the two fisheye lenses with plain geometry. There is NO gyro stabilisation and
  no optical-flow stitching: handheld footage shakes, and a seam is visible near yaw +-90. Say so in the report
  and recommend a stitched 360 export when the result is not usable. Doubled or missing strip at the seam ->
  try `lensFov` between 185 and 204 (default 190), same value in all three calls.
- **`INSV_LAYOUT_UNSUPPORTED`:** older cameras write one file per lens (`_00_` and `_10_`). Both must be in
  `assets/` with matching names.
- **`NOT_360`:** the file is not 2:1. It is probably already flat - use it as normal footage.

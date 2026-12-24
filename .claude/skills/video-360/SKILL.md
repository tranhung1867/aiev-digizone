---
name: video-360
description: Turn 360 footage (Insta360, GoPro MAX, Theta - stitched 2:1 equirectangular MP4 or raw .insv) into a normal flat video by choosing the camera angles yourself - look at the labelled overview sheets, write a shot list with yaw/pitch/fov keyframes, check it on preview stills, then render assets/<name>.flat.mp4 through the /view360 API. Read this BEFORE anything else when the edit prompt has the section "VIDEO 360", when an asset is a .insv file, or when the user asks to change the angle / follow someone / look another way in 360 footage.
---

# Video 360 - you are the camera operator

## Principles

1. **You choose the angles, the server does the geometry.** Never hand-roll `ffmpeg v360` and never put a
   360 file straight on the timeline (it shows up as a warped panorama).
2. **Words, then angles, then everything else.** If anyone speaks, transcribe the 360 file FIRST (Step 0): the words
   decide where to look. Trimming, captions and scenes come after the flat file, which has EXACTLY the same duration
   and audio as the source - the transcript fits both, never transcribe twice.
3. **Never guess an angle you have not seen.** Every yaw in the plan must be read off an overview sheet, and
   every shot must be checked on a preview still before rendering.
4. **The place is the star, the speaker is the guide.** 360 footage is shot to show the surroundings. The default
   picture is what the words are about; the speaker's face is the exception and needs a reason.
5. The source project frame (`meta.json` width/height) decides the output shape. No reframing afterwards.

## Angle convention

| Field | Meaning |
|---|---|
| `yaw` | 0 = centre of the overview image, positive = to the right, `-180`/`180` = directly behind |
| `pitch` | 0 = horizon, positive = look up, negative = look down |
| `fov` | field of view along the LONG side of the frame, 40-120, default 90 (`planet`: 60-320, default 270) |
| `roll` | tilts the frame around the viewing axis, default 0; 0 -> 360 is one full turn |

A shot may carry `"projection": "planet"` (stereographic, see Signature moves). The default is `"flat"`.

Pans take the short way around: 170 -> -170 is a 20 degree move, not a 340 degree spin.

## Step 0 - Listen (whenever someone speaks)

`ffmpeg -i <360 file> -vn -ac 1 -ar 16000 audio.wav` works on `.insv` too. Transcribe it with word times, save it as
`assets/transcript.raw.json`, then write the **cue list** - one line for every place, object or person that is named,
shown or pointed at ("phía bên đây", "đây là", "cái này", a number that counts visible things):

`second | words | what the viewer must see | yaw (filled in Step 1)`

An empty cue list means a pure talking head. Three cues or more means a **tour**: read "Tour" in Step 2.

## Step 1 - Look

```
POST http://localhost:6869/api/projects/<id>/view360/analyze
body: {}      # or { "source": "assets/clip.mp4", "start": 12, "end": 20, "everySec": 0.5 }
```

Returns `sheets[]` (two moments per image, a grid line every 30 degrees, time in the corner) plus
`durationSec`, `target`, `everySec`, `warnings` (source too small: tell the user).
**Read every sheet, not a sample of them.** At most 40 moments per call, so long clips are sampled more sparsely: check the returned `everySec`.

Write down, per moment: who/what is there, at which yaw and pitch (eye level of the face, not the belly), and
what they do. If a transcript exists, line it up: who is speaking, what is being pointed at.

Then call it again with `start`/`end`/`everySec` 0.5-1 on every stretch where the subject MOVES. Two-second
sampling loses a walking person between keyframes.

**Then once per cue**, `start`/`end` around it, `everySec` 0.5-1: find the yaw of the THING, not of the hand. The arm or
the eyes only give the side; follow that line past the hand to what lies beyond. A laser pointer leaves a small green or
red dot exactly on the target. People often talk about what lies BEHIND the camera, so search +-90 to 180 as well. In raw
`.insv` the whole panorama turns with the hand: a yaw read at 84 s is wrong at 92 s, so read it again for each cue.

**Tilted or sideways picture** (common with raw `.insv`): pass `level: { yaw, pitch, roll }` until the
horizon is flat, then send the SAME `level` to preview and apply. Read yaw values only from the levelled sheets.

## Step 2 - Direct

**Find the shots**

- **Sweep every direction, not just the front.** At each place check the six headings 0, +-60, +-120, 180. The
  one missed most often is directly BEHIND: people there look into the lens, wave, react. Overview sheets make
  a person at the edge (yaw +-180) look split in two - confirm with a preview still aimed there.
- **Choose where something happens:** a turn of the head, a laugh, a finished sentence, a completed action.
  Watch the whole stretch and start on the action, not on the preparation. A shot where only the camera moves
  past something still (sign, statue, building) is a 1-2 s insert between shots of people.
- **Name the subject before the angle.** Per section write one line: what must the viewer see or feel, and
  which visible thing proves it (a whole body next to a tower shows height). No line, no shot.
- **Is the camera travelling or standing?** Standing or slow: you may reframe with moves. Travelling (walking,
  bike, car): lock the direction - the displacement is already the motion, a pan on top makes people sick.
- **Shaky, dark or jerky stretch:** no moves. Hard cut between two locked angles.

**Tour: someone shows a place, a product, a room (three cues or more)**

- **Every cue gets its own shot of the thing, WITHOUT the speaker in frame.** Hard cut on the word that names it (or up to
  0.3 s before), hold 3-6 s, then straight on to the next cue. The voice keeps running.
- **Do NOT return to the face after every cue.** Between two cues stay on the surroundings: another angle of the same
  room, a detail (window light, meeting table, ceiling), the direction they walk to, or a slow pan. A new angle every 3-6 s.
- **Widening the fov or leaning 20 degrees while the speaker stays in frame does not count.** The room is then a strip
  beside a shoulder. Viewers called exactly that "not edited like a 360 video".
- **Aim at the thing itself** at fov 85-100: the far end of the room, the door, the row of tables. Two cues close together
  -> two shots, or one slow pan (Pan reveal) that starts on the first and lands on the second.
- **Face only for:** the greeting (up to 4 s), the price or the offer as it is said, the last call to action (about 5 s),
  and at most one 2-3 s look per 20-30 s in between so viewers know who is talking. A long closing speech gets the best
  views of the place too: whatever is visible at that second, never the face for 10 s on end.
- **Budget: the speaker in frame for 20-35% of the video.** Mark every shot `"show": "place"` (speaker NOT in
  frame) or `"speaker"`; `coverage.speakerShare` in the preview answer adds them up. A plan cut exactly on the cues but back to the face each time still came out at 63%
  and the user asked for less face.
- **Camera in motion or hand turning:** the thing slides out of a locked frame within seconds. Shots over 3 s need
  keyframes read off a 0.5-1 s sheet so it stays put.
- **Match the words, not the walk:** place the shot on the seconds of the transcript, then check on the preview still that
  the thing really is there at THAT second.
- Not visible anywhere (closed door, already walked past)? Show the nearest related view and say so in the report.

**Frame them**

- **Every angle has a reason from the words.** In a tour that reason is the place (see Tour). Only in a pure talking head
  (no cues) is the speaker the main angle. Swinging around without a reason exposes the 360 camera.
- **People stay whole.** Either head to feet, or a clean waist-up / face shot - never cut at the ankles, never a
  forehead at the bottom edge. The one HOLDING the camera needs only a complete head.
- **fov:** 85-105 is the natural range (standing person, place, group); 65-80 waist up; 50-60 face, the tightest
  usable. Above 105 edges stretch: never a
  long shot, and keep faces off the edges. Food or a small object being shown must be
  recognisable: if it is not at fov 50, it was filmed too far away - pick another moment.
- **pitch:** in 9:16 put the face in the upper third by aiming 10-20 degrees BELOW it, and keep the bottom free
  for captions. Handheld pole footage: a hand or stick then enters at the bottom - raise the pitch until it is gone.
- **Leave space ahead** of someone walking, riding or looking sideways: aim the yaw 5-15 degrees past them.
- **Same person, same size across a cut:** aim so they land on the same spot. To make a subject N times
  bigger: `tan(newFov/2) = tan(oldFov/2) / N`.
- **Avoid** the stick/tripod (pitch below about -50), the photographer unless they are the subject, a passing
  hand, and the stitch seam of raw footage (about yaw +-90) running through a face or a small object. The
  server lines the two lenses up, so rooms, doors and furniture at yaw +-90 are fine to show; things closer than about
  1 m can still ghost there. If a preview still shows a break (a table edge that jumps, a cut lamp), aim 35 degrees or
  more away from +-90, or show that thing at another moment.
- **Resolution is finite:** pixels on the long side = source width x fov / 360. 5.7K at fov 90 is about 1440,
  at fov 50 only 800; 8K at fov 90 about 1920. Prefer a wider shot over a soft close-up.

**Move the camera only when it pays**

| Move | Keyframes | Use |
|---|---|---|
| Locked | 1 | The default. No drift for its own sake. |
| Follow | one every 1-3 s, read off a dense sheet | Subject walks while the camera stands |
| Push in | same yaw/pitch, fov 95 -> 70 over 1-1.7 s, then hold | A line or a reaction that matters |
| Pull out | fov 65 -> 100 over 0.6-1 s, then hold | Show the place or the crowd around one person |
| Pan reveal | up to 60 degrees over about 1.8-2.5 s, then hold | From a near thing to what it faces |

- **Move, then hold.** End a move with two equal keyframes so the picture rests for about 40% of the shot (20% in
  fast vertical shorts). Show the number, title or caption after the move has landed, not during it.
- **Pan speed:** 6-30 degrees/s reads as calm; the API warns above 45. The easing peaks at 1.5x the average, so
  60 degrees needs 2 s or more. Speaker to something behind the camera is a hard cut, not a 180 degree pan.
- **Selfie footage (the speaker HOLDS the camera):** following them keeps them still in frame while the room turns
  behind, so a pan warning up to about 60 is acceptable there - they still swing through every yaw, so sample every
  0.5 s. When they spin faster than that, cut to a locked view of the room for those 1-2 seconds.
- At most 1-2 deliberate moves per minute of each kind. Most joins stay hard cuts.

**Pace them**

- First 1-2 seconds: the strongest view, action or face - never the camera's default front out of habit.
- 3-8 s per shot while someone talks; 4-6 s without speech or action; a slow look-around 8 s at most. Mix
  lengths: equal 2-3 s shots all the way is the clearest sign of a machine edit.
- Cut 0.3-0.5 s after the last syllable of a sentence, never mid-word. Never cut away from someone who is
  speaking to the camera before the sentence ends, unless showing what they talk about.
- **Join on motion, in one direction:** cut while something moves, and let the next shot keep that direction (pan
  right -> next pan or walk goes right). A zoom join works the same way: end pushing in, start still pushing in.
- **`join` = how a shot is entered:** `"cut"` (default), `"whip-left"`, `"whip-right"` or `"zoom"`. The server swings or pushes
  the virtual camera for 0.2 s on each side with motion blur; length and audio do not change. Use a whip when the words move to
  another PLACE, turning the way the person walks or points; use `zoom` to go into a detail. About one per 10 seconds, never
  two different directions back to back. A join next to a tiny planet is dropped with a warning.
- **Same brightness on both sides of a cut.** Window side to dark side reads as a mistake: put a wide shot between.
- **First and last second:** cameras get shaken or grabbed to start/stop recording. Report those seconds as trim
  candidates.

**Not available here - do not promise or fake:** automatic tracking (you track with keyframes), changing speed inside
the flat file (do it on the timeline), and any move that needs the camera to travel (orbit, crane, dolly zoom).

### Signature moves (tiny planet, barrel roll)

**Tours, vlogs, travel and event clips of 30 s or more use at least two:** an opening one (tiny planet in, while the
greeting runs) and one more - tiny planet out at the goodbye, tiny planet on the floor area, or a barrel roll when they
walk to the next place. Without any, a 360 clip looks like it came from a phone; users notice. If you leave them out, give
the reason in the report (serious topic, the hand fills the centre, the user said no).

They are seasoning all the same: at most 3-4 in a whole video, never two in a row, never across a line the viewer must follow.
Best places: the opening hook, the goodbye, one change of place. Skip them for serious topics (law, health, news).

- **Tiny planet in** (0-2.5 s): `planet` shot. pitch -89 / fov 280 held 0.3-0.5 s -> pitch -20 / fov 95 aimed at the
  speaker at about 2.2 s, held to the end. Start the yaw 50-70 degrees off so the planet turns while it opens. Then
  cut to a normal `flat` shot. At fov 95 the two projections look almost the same, so the cut is invisible.
- **Tiny planet out** (last 2-3 s): the reverse, starting right after the goodbye or the wave.
- **Tunnel / inverted planet:** pitch +89 with fov 270-290: the ceiling or sky becomes a hole. Only with an
  interesting sky or ceiling.
- **Barrel roll:** `flat` shot, same yaw/pitch/fov ~95, roll 0 -> 360 over 1.8-3 s, still for 0.4 s before and
  after. Put it where the speaker turns or walks on. Under 1.8 s the API warns.
- **Tiny planet as proof of size:** on a floor area or "the whole place", out and back within about 2.7 s, fully open on
  the number itself.
- The hand, stick or tripod is in the CENTRE of a tiny planet. Look at the preview: if it is ugly, use pitch -70.
- Fast moves need the subject centred: aim the yaw exactly at them on both ends.

## Step 3 - Preview, then fix

Tick off the cue list first: every cue has a shot at its second, or a written reason why not.

```
POST http://localhost:6869/api/projects/<id>/view360/preview
{
  "shots": [
    { "start": 0, "end": 4.2, "show": "speaker", "reason": "Hook: người nói nhìn thẳng máy",
      "keyframes": [{ "t": 0, "yaw": -35, "pitch": -8, "fov": 75 }] },
    { "start": 4.2, "end": 11, "show": "place", "reason": "Quầy lễ tân đang được giới thiệu, lia dọc quầy",
      "keyframes": [{ "t": 4.2, "yaw": 95, "pitch": -8 }, { "t": 7.5, "yaw": 130, "pitch": -8 }, { "t": 11, "yaw": 130, "pitch": -8 }] }
  ]
}
```

Shots run in order and cover the whole clip (gaps keep the previous angle; overlaps are rejected). `reason` is
shown to the user on the dashboard: write it in Vietnamese, concretely.

Read every still - start, middle and end of each shot: is the subject inside the frame, hair, feet and shoulders
not touching the edge, horizon level, no hand or stick coming in? Off target -> fix the yaw by what you see (half a frame width in 9:16 at fov 90 is about 29 degrees; in
16:9 about 45) and preview again. Preview is cheap, rendering is not. Do not render with a bad still left.

The answer carries `coverage` (`mainYaw`, `mainShare`, `awaySec`, `speakerShare`). On a clip of 30 s or more `apply` answers
`409 ONE_DIRECTION` when the speaker takes more than half of the time (a shot without `show` counts as speaker), or when
90% looks around one direction. Tag honestly: a "place" shot with a shoulder in it is a speaker shot. Go back to the cue list. Only when nothing around the
speaker is mentioned, or the user asked for one angle, send `"oneDirection": "<lý do>"` and repeat that reason in the report.

### Picture quality: `look`

By default the server beautifies the flat file: it measures the frames of your plan once, then removes noise, fixes
white balance, brightens (aiming at the FACE when there is one), smooths skin and sharpens. The preview stills already
show it, so judge them: skin natural, white shirt still has folds, night still looks like night.

- Add `"look"` next to `"shots"`, the same in preview and apply: `{ "smooth": 0.5, "sharpen": 0.5, "denoise": 0.5 }`, each 0-1.
  Plastic skin -> smooth 0.2-0.3. Grain left in a dark room -> denoise 0.8.
- **The user already approved a colour preset for this 360 file** (section "Chỉnh màu" of the prompt) -> send
  `"look": { "tone": "off" }` and apply that preset to the flat file. Two gradings on top of each other look harsh.
- `"look": "off"` keeps the camera picture untouched. HDR sources are never brightened automatically: tonemap first.
- It cannot invent detail. When the API warns that the source is too small, tell the user to export at full resolution
  and to shoot at 8K (5.7K with Active HDR when backlit), with the subject about 80 cm or more from the camera and never
  beside it on the seam.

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

- **Raw `.insv`:** the server merges the two fisheye lenses, corrects each lens with the calibration the camera wrote
  at the end of the file, and blends about 3 degrees across the seam. There is NO gyro stabilisation and no optical-flow
  stitching: handheld footage can shake and turns with the camera, and near objects can ghost at the seam near yaw
  +-90 - keep that zone out of close shots.
- **Vertical break through the middle of a room shot** (table, ceiling and lamps cut in two): flat file rendered before
  the lens correction existed, or a raw file trimmed or re-saved by another program that dropped the calibration. Same
  plan, `apply` again from the ORIGINAL `.insv`. If the result is not usable, say so and recommend a
  stitched 360 export AT FULL RESOLUTION. Checked on a real Insta360 X5 clip (two 1920x1920 streams): the default
  `lensFov` 190 gives the cleanest seam. Another camera with a doubled or missing strip -> try 185-204, same value
  in all three calls.
- **Selfie in raw `.insv`:** the panorama turns with the hand, so the speaker stays at almost the same yaw for the
  whole clip: one keyframe per FACE shot is enough. That says nothing about the rest of the video - the cues still need
  their own shots. In a stitched, stabilised export the same speaker sweeps every yaw.
- **Result looks like a phone selfie although it was shot in 360:** one locked angle, or many angles that all keep the
  speaker. Cause: angles chosen before reading the transcript. Fix: Step 0, then the Tour rules.
- **`INSV_LAYOUT_UNSUPPORTED`:** older cameras write one file per lens (`_00_` and `_10_`). Both must be in
  `assets/` with matching names.
- **`NOT_360`:** the file is not 2:1. It is probably already flat - use it as normal footage.
- **Renamed `.insv` files:** the camera's own names pair the lenses; never rename or upload only one of a pair.

## Credits

Shooting distance, resolution, barrel-roll timing and joining cuts on motion: Insta360's public tips blog (insta360.com/blog).

Several shot-choice rules in Step 2 are adapted from
[AV8D 360 Studio](https://github.com/ShaChris1010/AV8D-360-studio) (MIT, Copyright (c) 2026 ShaChris1010),
rewritten for this API; full notice in `LICENSE-AV8D-360-studio.txt` next to this file.

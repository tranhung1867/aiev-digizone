// edit.js — EVERYTHING that changes per video. engine.js turns it into DOM + GSAP.
// This file is a DEMO (16 s, English test footage) that exercises every component; replace it per project.
//
// Caption strings: "word@time" separated by spaces; " / " = new line; "~" at line start = big italic SERIF chrome line;
//   "*word" = cyan word inside the small caps line; "_" = non-breaking space; word without "@t" = previous + 0.12 s.
window.EDIT = {
  duration: 16,
  fps: 25,                    // = fps of the source footage
  aroll: "a-roll.mp4",
  subject: "subject.webm",    // speaker matte (npx hyperframes remove-background a-roll.mp4 -o subject.webm); null → chrome words go in front
  face: [560, 470],           // face centre in the 1080x1920 frame
  chromeY: 540,               // centre line of the giant chrome word (head height → the speaker covers its middle)
  tagY: 820,                  // top of the tag pills (shoulders)
  capY: 1185,                 // centre of the caption block (chest)
  drift: 0.025,
  progress: false,            // thin progress bar at the bottom (the reference preview had one) — off by default

  // camera: [t, zoom, x, y, d]  d=0 → jump cut, d>0 → eased move
  cam: [[0, 1.0], [2.85, 1.12, 0, 30], [5.35, 1.0], [7.4, 1.08, 0, 10], [9.35, 1.0], [13.0, 1.1, 0, 20], [14.24, 1.18, 0, 36, 0.5]],

  caps: [
    { t: 0.0, end: 2.82, tx: "BUT@0.0 AS@0.2 I@0.33 SAID@0.39 IN@0.65 *LIFE@0.78 / ~You@1.2 won't@1.5 go@2.22 far@2.48" },
    { t: 2.88, end: 5.35, tx: "UNLESS@2.88 YOU@3.43 HAVE@3.54 / ~Insider@3.94 knowledge@4.44" },
    { t: 7.4, end: 9.38, tx: "AND@7.4 THAT@7.58 WALL@7.82 MEANS@8.06 / ~You@8.6 either@8.78 pay@9.15" },
    { t: 12.97, end: 14.22, tx: "AND@13.01 WORK@13.18 / ~through@13.4 the@13.79 ranks@13.96" },
    { t: 14.24, end: 16.0, tx: "OVER@14.41 THE@14.63 SPACE@14.89 OF@15.08 / ~Months@15.19" },
  ],

  fx: [
    { type: "grid", t: 0, end: 0.3 },
    // beat 1
    { type: "chrome", t: 0.7, end: 2.82, text: "LIFE" },
    { type: "tags", t: 0.9, end: 2.82, items: [{ icon: "bolt", text: "In life", at: 0.9 }, { icon: "target", text: "Go far", at: 2.3 }] },
    // beat 2
    { type: "chrome", t: 3.85, end: 5.35, text: "INSIDER", enter: "rise" },
    { type: "card", t: 4.1, end: 5.35, img: "assets/photo.jpg", label: "Insider knowledge", icon: "book",
      badge: { icon: "lock", text: "Private", at: 4.45 }, status: { icon: "eye", text: "Members only", at: 4.65 } },
    // full-screen scene 1: search
    { type: "scene", t: 5.38, end: 7.38, kicker: "AND@5.44 THIS@5.62 KNOWLEDGE@5.86 IS@6.41", title: "BEHIND A WALL", titleAt: 6.5,
      content: { type: "search", query: "Insider knowledge", typeAt: 5.85, typeEnd: 6.4,
        results: [{ title: "Course", sub: "Paid", icon: "play" }, { title: "Mentor", sub: "Private", icon: "user" }, { title: "Company", sub: "Full-time", icon: "building" }],
        resultsAt: 6.55, pick: 1, pickAt: 7.0 } },
    // beat 3
    { type: "chrome", t: 7.75, end: 9.38, text: "WALL" },
    { type: "tags", t: 7.9, end: 9.38, items: [{ icon: "lock", text: "Paywall", at: 7.9 }, { icon: "money", text: "Pay to play", at: 8.5 }] },
    { type: "counter", t: 8.15, end: 9.38, value: "$1,997", y: 1330 },
    { type: "orb", t: 9.05, end: 9.6, x: 669, y: 760 },
    // full-screen scene 2: flow chain
    { type: "scene", t: 9.35, end: 12.95, kicker: "EITHER@9.4", title: "PAY TO PLAY", titleAt: 9.5,
      content: { type: "flow", items: [{ text: "Pay to play", at: 9.85 }, { text: "Pay to learn", at: 10.64 }, { text: "Join a company", at: 12.35 }] } },
    // beat 4
    { type: "chrome", t: 13.85, end: 16.0, text: "RANKS", enter: "rise" },
    { type: "stepper", t: 13.05, end: 16.0, y: 1330, steps: ["Join", "Work", "Rank up"], at: [13.1, 13.45, 14.0] },
    { type: "tags", t: 15.2, end: 16.0, items: [{ icon: "clock", text: "Months", at: 15.2, side: "right" }] },
  ],

  // Background music: null by default - AIEV adds music through meta.json audio.music (see the background-music skill).
  // Set { src: "assets/<file>.mp3", offset: 0 } only to bake music into this composition instead.
  bgm: null,
};

// talking-head-chrome engine — builds DOM + one GSAP timeline from window.EDIT (edit.js).
// Reusable as-is for every video. Per-video content lives only in edit.js.
(() => {
  const E = window.EDIT;
  const tl = gsap.timeline({ paused: true });
  const $ = (s) => document.querySelector(s);
  const FPS = E.fps || 30, F = 1 / FPS;
  const [FX, FY] = E.face || [540, 760];
  const mk = (tag, cls, parent, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; if (parent) parent.appendChild(n); return n; };
  const svgEl = (tag, attrs, parent) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v)); if (parent) parent.appendChild(n); return n; };
  // Accent colour as "r,g,b" from :root (index.html) so a brand recolour reaches the JS-built glows too
  const rootVar = (n, d) => (getComputedStyle(document.documentElement).getPropertyValue(n) || "").trim() || d;
  const CY2 = rootVar("--cy2-rgb", "111,211,245"), CY3 = rootVar("--cy3-rgb", "47,169,223");
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let uid = 0;
  const SP = E.speed || 1;
  // Motion timings (s). Entrances are fast ease-OUT (snappy, like the reference); exits are short blur dissolves.
  const M = { word: 0.24 * SP, serif: 0.5 * SP, head: 0.55 * SP, pop: 0.55 * SP, out: 0.28 * SP, lead: 0.05 };
  const OUT = (els, end, d = M.out) => tl.to(els, { opacity: 0, filter: "blur(12px)", duration: d, ease: "power2.in" }, end - d);
  const hide = (els) => gsap.set(els, { opacity: 0 }); // fromTo(immediateRender:false) does NOT hide an element before its start

  // ---------------------------------------------------------------- icons (white→grey "3D" fill, url(#icoG))
  const P = {
    home: '<path d="M3 11.2 12 3.5l9 7.7V21h-6.2v-6H9.2v6H3z"/>',
    target: '<circle cx="12" cy="12" r="9" fill="none" stroke="url(#icoG)" stroke-width="2.2"/><circle cx="12" cy="12" r="5.2" fill="none" stroke="url(#icoG)" stroke-width="2.2"/><circle cx="12" cy="12" r="1.8"/><path d="M13 11 20.5 3.5M17.5 3.2l3 .3.3 3" stroke="url(#icoG)" stroke-width="2" fill="none" stroke-linecap="round"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="url(#icoG)" stroke-width="2.2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="url(#icoG)" stroke-width="2.2" stroke-linecap="round"/>',
    star: '<path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/>',
    money: '<path d="M9 3h6l-1.6 3.2C17.8 8 20 12 20 15.5 20 19.5 16.8 21 12 21s-8-1.5-8-5.5C4 12 6.2 8 10.6 6.2z"/><path d="M13.6 11.2c-.4-.6-1-.9-1.8-.9-1 0-1.7.5-1.7 1.3 0 1.8 3.6.9 3.6 2.8 0 .8-.8 1.4-1.9 1.4-.8 0-1.5-.3-1.9-.9M12 9.4v7.6" stroke="#2a2d31" stroke-width="1.3" fill="none" stroke-linecap="round"/>',
    team: '<circle cx="12" cy="7" r="3.2"/><circle cx="5.5" cy="9" r="2.4"/><circle cx="18.5" cy="9" r="2.4"/><path d="M6.5 20c.3-4.2 2.6-6.7 5.5-6.7s5.2 2.5 5.5 6.7zM1.5 19c.2-3 1.6-5 3.9-5 1 0 1.8.3 2.4.9-1 1.1-1.6 2.5-1.9 4.1zM22.5 19c-.2-3-1.6-5-3.9-5-1 0-1.8.3-2.4.9 1 1.1 1.6 2.5 1.9 4.1z"/>',
    trophy: '<path d="M7 3h10v6.5A5 5 0 0 1 12 14.5 5 5 0 0 1 7 9.5z"/><path d="M7 5H3.5c0 3.5 1.6 5.4 4 5.6M17 5h3.5c0 3.5-1.6 5.4-4 5.6" stroke="url(#icoG)" stroke-width="1.8" fill="none"/><path d="M10.5 14h3v3.5h-3zM7.5 18h9v3h-9z"/>',
    megaphone: '<path d="M3 9.5h4l9-5v15l-9-5H3z"/><path d="M5.5 14.5 7 20h2.6l-1.2-5.5" /><path d="M18.5 9a4 4 0 0 1 0 6" stroke="url(#icoG)" stroke-width="2" fill="none" stroke-linecap="round"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="url(#icoG)" stroke-width="2.6"/><path d="M15.5 15.5 21 21" stroke="url(#icoG)" stroke-width="2.8" stroke-linecap="round"/>',
    user: '<circle cx="12" cy="7.5" r="4.6"/><path d="M2.8 22c.6-5.2 4.4-8.2 9.2-8.2s8.6 3 9.2 8.2z"/>',
    check: '<path d="M4.5 12.5l5 5L19.5 7" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    bolt: '<path d="M13.5 2 4.5 13.5h6L9.5 22l9-11.5h-6z"/>',
    lock: '<rect x="4" y="10.5" width="16" height="11" rx="2.5"/><path d="M7.5 10.5V7.5a4.5 4.5 0 0 1 9 0v3" stroke="url(#icoG)" stroke-width="2.4" fill="none"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16l4-5 3 3 5-7" stroke="url(#icoG)" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    clock: '<circle cx="12" cy="12" r="9" fill="none" stroke="url(#icoG)" stroke-width="2.4"/><path d="M12 7v5.5l3.5 2" stroke="url(#icoG)" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
    building: '<path d="M4 21V5l9-2.5V21zM13 9h7v12h-7z"/><path d="M7 7h3M7 10.5h3M7 14h3M15.5 12.5h2M15.5 16h2" stroke="#2a2d31" stroke-width="1.4"/>',
    play: '<rect x="2.5" y="5" width="19" height="14" rx="3.5"/><path d="M10 9v6l5-3z" fill="#2a2d31"/>',
    book: '<path d="M3 5c3-1.2 6-1.2 8.5.5V20c-2.5-1.6-5.5-1.6-8.5-.5zM21 5c-3-1.2-6-1.2-8.5.5V20c2.5-1.6 5.5-1.6 8.5-.5z"/>',
    fire: '<path d="M12 22c-4.4 0-7-2.9-7-6.6 0-3.6 2.6-5.6 3.6-8.4.9 1.4 1.4 2.6 1.4 3.6C11.6 8.4 13 5.2 12.6 2c3.8 2.4 6.4 6.5 6.4 10.6 0 5.4-3 9.4-7 9.4z"/>',
    heart: '<path d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.3 5 6.8 5c2 0 3.4 1.1 4.2 2.4C11.8 6.1 13.2 5 15.2 5c3.5 0 5.6 3.6 4.3 6.8C19.5 16.4 12 21 12 21z"/>',
    rocket: '<path d="M12 2c3.5 2.2 5.5 6 5.5 10.5L15 16H9l-2.5-3.5C6.5 8 8.5 4.2 12 2z"/><circle cx="12" cy="9.5" r="1.9" fill="#2a2d31"/><path d="M9 16l-3 4 1-4.5M15 16l3 4-1-4.5M10.5 17.5h3L12 22z"/>',
    eye: '<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3.4" fill="#2a2d31"/>',
  };
  const icon = (name, size = 40) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="url(#icoG)" style="filter:drop-shadow(0 2px 2px rgba(0,0,0,.45))">${P[name] || P.star}</svg>`;
  const STAR = (s = 90) => `<svg viewBox="0 0 100 100" width="${s}" height="${s}"><circle cx="50" cy="50" r="22" fill="url(#starG)" opacity=".8"/><path d="M50 0 C52 40 60 48 100 50 C60 52 52 60 50 100 C48 60 40 52 0 50 C40 48 48 40 50 0z" fill="#fff"/></svg>`;

  // ---------------------------------------------------------------- word strings
  // "WE@0.2 WERE@0.32 GETTING@0.45 / ~We@0.9 never@1.0 had_to@1.15"
  //   " / " new line · "~" at line start = big italic serif chrome line · "*word" = cyan word in a small line
  //   word without "@t" = previous word + 0.12 s · "_" = space that never breaks
  const parseLines = (str, t0 = 0) => {
    let last = t0 - 0.12;
    return String(str).split(/\s+\/\s+/).map((raw) => {
      let s = raw.trim(), serif = false;
      if (s.startsWith("~")) { serif = true; s = s.slice(1).trim(); }
      const words = s.split(/\s+/).filter(Boolean).map((tok) => {
        let acc = false;
        if (tok.startsWith("*")) { acc = true; tok = tok.slice(1); }
        const m = /^(.*)@(-?[\d.]+)$/.exec(tok);
        const w = (m ? m[1] : tok).replace(/_/g, " ");
        const t = m ? +m[2] : last + 0.12;
        last = t;
        return { w, t, acc };
      });
      return { serif, words };
    });
  };
  const plain = (s) => String(s).replace(/@-?[\d.]+/g, "").replace(/_/g, " ").replace(/[*~]/g, "");
  const lineText = (l) => l.words.map((w) => w.w).join(" ");
  const EM = { sm: 0.68, serif: 0.53, head: 0.62, ui: 0.55 }; // serif 0.44 overflowed on 20+ char lines // width per char (em) for auto-fit
  const fit = (text, base, em, maxW) => Math.round(Math.min(base, maxW / Math.max(1, String(text).length * em)));
  const fillWords = (parent, words, cls = "") => words.map((w, i) => {
    if (i) mk("span", "gap", parent);
    return { el: mk("span", "wd" + (w.acc ? " cy" : "") + (cls ? " " + cls : ""), parent, esc(w.w)), t: w.t };
  });
  const revealSmall = (el, t) => { hide(el); tl.fromTo(el, { opacity: 0, y: 12, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: M.word, ease: "power2.out", immediateRender: false }, t - M.lead); };
  const revealSerif = (el, t) => { hide(el); tl.fromTo(el, { opacity: 0, x: -18, filter: "blur(14px)" }, { opacity: 1, x: 0, filter: "blur(0px)", duration: M.serif, ease: "power3.out", immediateRender: false }, t - M.lead); };
  const popIn = (el, t, { from = 0.72, y = 22, rotX = 45, rot = 0, d = M.pop, ease = "back.out(1.5)" } = {}) => {
    hide(el);
    tl.fromTo(el, { opacity: 0, filter: "blur(10px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.25, ease: "power2.out", immediateRender: false }, t);
    tl.fromTo(el, { scale: from, y, rotationX: rotX, rotation: rot * 2.2 }, { scale: 1, y: 0, rotationX: 0, rotation: rot, duration: d, ease, immediateRender: false }, t);
  };
  const float = (el, from, to, amp = 6, i = 0) => { if (to - from > 0.5) tl.to(el, { y: (i % 2 ? 1 : -1) * amp, duration: to - from, ease: "sine.inOut" }, from); };

  // ---------------------------------------------------------------- subject matte (speaker cut-out in front of chrome words)
  const hasSubject = !!E.subject;
  if (!hasSubject && $("#subject")) $("#subject").remove();

  // ---------------------------------------------------------------- camera (jump zooms + slow drift) — a-roll, chrome words and matte move together
  const cam = (E.cam && E.cam.length ? E.cam : [[0, 1, 0, 0, 0]]).map(([t, z = 1, x = 0, y = 0, d = 0, ease = "power2.inOut"]) => ({ t, z, x, y, d, ease }));
  cam.forEach((k, i) => {
    if (k.d > 0) tl.to("#cam", { scale: k.z, x: k.x, y: k.y, duration: k.d, ease: k.ease }, k.t);
    else tl.set("#cam", { scale: k.z, x: k.x, y: k.y }, k.t);
    const next = i + 1 < cam.length ? cam[i + 1].t : E.duration;
    const from = k.t + k.d, drift = E.drift ?? 0.025;
    if (next - from > 0.3) tl.fromTo("#cam", { scale: k.z }, { scale: k.z * (1 + drift), duration: next - from - 0.01, ease: "sine.inOut", immediateRender: false }, from);
  });

  // ---------------------------------------------------------------- captions: small caps sans line + big italic serif chrome line
  const capsRoot = $("#caps");
  (E.caps || []).forEach((c) => {
    const lines = parseLines(c.tx, c.t);
    const g = mk("div", "cg", capsRoot); g.id = "cg" + uid++;
    gsap.set(g, { top: c.y ?? E.capY ?? 1190, yPercent: -50 });
    const SZ = { sm: 46, serif: 120, ...(E.sizes || {}) };
    lines.forEach((l, li) => {
      const ln = mk("div", "ln " + (l.serif ? "serif" : "sm"), g);
      const capW = c.maxW ?? E.capMaxW ?? 1000; // 900 keeps captions inside the Reels/Shorts side margins
      ln.style.fontSize = (l.serif ? fit(lineText(l), c.serif ?? SZ.serif, EM.serif, capW) : fit(lineText(l), c.sm ?? SZ.sm, EM.sm, capW)) + "px";
      if (li && !l.serif) ln.style.marginTop = "6px";
      fillWords(ln, l.words).forEach((w) => (l.serif ? revealSerif : revealSmall)(w.el, w.t));
    });
    tl.set(g, { opacity: 1 }, c.t - M.lead);
    const end = c.end ?? c.t + 1.5;
    if (c.out === "cut") tl.set(g, { opacity: 0 }, end); else OUT(g, end);
  });

  // ---------------------------------------------------------------- components
  const ui = $("#ui"), scenes = $("#scenes"), behind = $("#behind");
  const chromeY = (f) => f.y ?? E.chromeY ?? FY + 20;

  // chrome letters (one span per letter) into parent; returns the letter spans
  const chromeLetters = (parent, text) => [...String(text)].map((ch) => { const s = mk("span", "lt", parent, ch === " " ? "&nbsp;" : esc(ch)); s.setAttribute("data-layout-allow-occlusion", ""); return s; });
  const headline = (parent, text, t, { size, enter = "blur", y = 0, center = true } = {}) => {
    const box = mk("div", "chrome", parent); box.style.top = y + "px"; box.style.fontSize = size + "px";
    // intentionally huge, partly hidden behind the speaker matte / grade, may touch the frame edges
    box.setAttribute("data-layout-allow-occlusion", ""); box.setAttribute("data-layout-allow-overflow", "");
    const word = mk("span", "word", box);
    const lts = chromeLetters(word, text);
    tl.set(box, { opacity: 1 }, t - 0.01);
    lts.forEach((l, i) => {
      hide(l);
      if (enter === "rise") tl.fromTo(l, { opacity: 0, yPercent: 55, filter: "blur(12px)" }, { opacity: 1, yPercent: 0, filter: "blur(0px)", duration: M.head, ease: "power3.out", immediateRender: false }, t + i * 0.035);
      else tl.fromTo(l, { opacity: 0, scale: 1.25, filter: "blur(18px)" }, { opacity: 1, scale: 1, filter: "blur(0px)", duration: M.head, ease: "power3.out", immediateRender: false }, t + i * 0.025);
    });
    return { box, word, lts };
  };

  const FXS = {
    // GIANT CHROME WORD behind the speaker: letters blur/rise in, cyan scan band + light line pass top→bottom,
    // a star sparkle rides the line, halftone dots glow behind, slow push; blur dissolve out.
    chrome(f) {
      const text = plain(f.text);
      // fit to 880 px / zoom of the camera key at that moment (the word lives inside #cam and gets zoomed too)
      const zIn = cam.filter((k) => k.t <= f.t + 0.01).reduce((z, k) => k.z, 1);
      const zoomAt = Math.max(zIn, ...cam.filter((k) => k.t > f.t && k.t < f.end).map((k) => k.z)) * (1 + (E.drift ?? 0.025));
      const size = f.size || fit(text, f.base ?? E.chromeSize ?? 310, EM.head, (f.maxW || E.chromeMaxW || 880) / zoomAt);
      const cy = chromeY(f), top = cy - size * 0.5;
      const layer = hasSubject && f.behind !== false ? behind : ui;
      if (f.dots !== false) {
        const d = mk("div", "dots", layer); Object.assign(d.style, { top: (cy - size * 1.25) + "px", height: size * 2.5 + "px" });
        tl.fromTo(d, { opacity: 0 }, { opacity: f.dotsOpacity ?? 0.5, duration: 0.5, ease: "sine.out", immediateRender: false }, f.t);
        OUT(d, f.end);
      }
      const H = headline(layer, text, f.t, { size, enter: f.enter || "blur", y: top });
      const { box, word } = H;
      // cyan scan copy, clipped to a moving band
      if (f.scan !== false) {
        const scan = mk("span", "scan", word); chromeLetters(scan, text);
        const band = mk("div", "hband", word), line = mk("div", "hline", word);
        Object.assign(band.style, { left: "-4%", right: "-4%" }); Object.assign(line.style, { left: "-8%", right: "-8%" });
        const t0 = f.scanAt ?? f.t + 0.12, d = f.scanDur ?? 0.75;
        gsap.set(scan, { clipPath: "inset(-30% 0% 100% 0%)" });
        tl.fromTo(scan, { clipPath: "inset(-30% 0% 100% 0%)" }, { clipPath: "inset(100% 0% -30% 0%)", duration: d, ease: "power1.inOut", immediateRender: false }, t0);
        // transforms only (animating `top` snaps to whole pixels and stutters in frame-by-frame capture)
        const hgt = size * 1.0; // ≈ rendered height of the word box
        gsap.set([line, band], { top: 0, y: -0.12 * hgt }); gsap.set(band, { yPercent: -50 });
        tl.fromTo([line, band], { y: -0.12 * hgt }, { y: 1.08 * hgt, duration: d, ease: "power1.inOut", immediateRender: false }, t0);
        tl.fromTo(band, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, t0);
        tl.fromTo(line, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, t0);
        tl.to([band], { opacity: 0, duration: 0.15 }, t0 + d - 0.15);
        // the line comes to rest across the word (≈58 %) and stays as a thin reflection
        tl.to(line, { y: 0.58 * hgt, opacity: 0.85, duration: 0.35, ease: "power2.out" }, t0 + d);
        // star sparkle riding the rest line
        const sp = mk("div", "spark", word, STAR(f.sparkSize || 100));
        Object.assign(sp.style, { left: (f.sparkX ?? 14) + "%", top: "58%" });
        hide(sp);
        tl.fromTo(sp, { opacity: 0, scale: 0, rotation: -60 }, { opacity: 1, scale: 1.25, rotation: 0, duration: 0.35, ease: "back.out(2)", immediateRender: false }, t0 + d + 0.05);
        tl.to(sp, { scale: 0.75, rotation: 45, duration: Math.max(0.3, f.end - (t0 + d) - 0.5), ease: "sine.inOut" }, t0 + d + 0.4);
      }
      // white sheen glides across the chrome once
      const sh = mk("span", "sheen", word); chromeLetters(sh, text);
      sh.querySelectorAll(".lt").forEach((l) => gsap.set(l, { backgroundPosition: "130% 0%" }));
      tl.to(sh.querySelectorAll(".lt"), { backgroundPosition: "-30% 0%", duration: 1.1, ease: "sine.inOut" }, f.t + 0.6);
      tl.fromTo(box, { scale: 1 }, { scale: 1 + (f.push ?? 0.045), duration: Math.max(0.3, f.end - f.t), ease: "sine.inOut", immediateRender: false }, f.t);
      OUT(box, f.end, 0.3);
    },
    // two (or more) ribbed dark-glass pills with an icon tile, tilted, flanking the head
    tags(f) {
      const y0 = f.y ?? E.tagY ?? chromeY(f) + 290;
      const items = f.items || [];
      items.forEach((it, i) => {
        const p = mk("div", "u gl pill", ui, `<span class="itile">${icon(it.icon || "star", 40)}</span>${esc(it.text)}`);
        p.style.fontSize = (it.size || 38) + "px";
        const right = it.side ? it.side === "right" : i % 2 === 1;
        const [ix, ir] = E.tagInset || [110, 120]; // left x of left tags, right margin of right tags
        const x = it.x ?? (right ? null : ix), y = it.y ?? y0 + (right ? 26 : 0);
        Object.assign(p.style, x == null ? { right: (it.r ?? ir) + "px", top: y + "px" } : { left: x + "px", top: y + "px" });
        const at = it.at ?? f.t + i * 0.3, rot = it.rot ?? (right ? 2.5 : -2);
        popIn(p, at, { rot });
        float(p, at + M.pop, f.end - M.out, 5, i);
        OUT(p, it.end ?? f.end);
      });
    },
    // photo card: ribbed header with icon + label, image, square badge top-right, status pill bottom-left
    card(f) {
      const w = f.w || 660, x = f.x ?? 540 - w / 2, y = f.y ?? 1330;
      const c = mk("div", "u gl card", ui, `<div class="hd">${icon(f.icon || "home", 30)}${esc(f.label || "")}</div><img src="${f.img}"/>`);
      Object.assign(c.style, { left: x + "px", top: y + "px", width: w + "px", transform: "perspective(1400px)" });
      if (f.imgH) c.querySelector("img").style.height = f.imgH + "px";
      hide(c);
      tl.fromTo(c, { opacity: 0, y: 90, scale: 0.9, rotationX: 28, rotationY: -8, filter: "blur(16px)" },
        { opacity: 1, y: 0, scale: 1, rotationX: 4, rotationY: -5, filter: "blur(0px)", duration: 0.6, ease: "power3.out", immediateRender: false }, f.t);
      tl.to(c, { rotationY: 3, rotationX: 2, duration: Math.max(0.4, f.end - f.t - 0.9), ease: "sine.inOut" }, f.t + 0.6);
      OUT(c, f.end);
      if (f.badge) {
        const b = mk("div", "u gl badge", ui, `${icon(f.badge.icon || "home", 44)}<span>${esc(f.badge.text || "")}</span>`);
        Object.assign(b.style, { left: (x + w - 92) + "px", top: (y - 40) + "px" });
        popIn(b, f.badge.at ?? f.t + 0.35, { rot: 3 }); OUT(b, f.end);
      }
      if (f.status) {
        const s = mk("div", "u gl pill", ui, `${icon(f.status.icon || "calendar", 36)}${esc(f.status.text)}${f.status.check !== false ? `<span class="chk">${icon("check", 24)}</span>` : ""}`);
        Object.assign(s.style, { left: (x - 90) + "px", top: (y + 360 + (f.imgH ? f.imgH - 300 : 0)) + "px", fontSize: "34px", padding: "12px 28px", gap: "14px" });
        popIn(s, f.status.at ?? f.t + 0.55, { rot: -1.5 }); OUT(s, f.end);
      }
    },
    // slot-machine counter "$1,000,000": chrome digits roll in ribbed tiles and settle left → right
    counter(f) {
      const row = mk("div", "u counter", ui); row.style.top = (f.y ?? 1330) + "px";
      const chars = [...String(f.value)];
      const scale = f.scale ?? Math.min(1, 900 / (chars.filter((c) => /\d/.test(c)).length * 114 + 60));
      gsap.set(row, { scale, transformOrigin: "50% 50%" });
      let di = 0;
      chars.forEach((ch) => {
        if (/\d/.test(ch)) {
          const tile = mk("div", "dg gl", row), strip = mk("div", "strip", tile);
          const seq = []; const start = (di * 3 + 1) % 10;
          for (let k = 0; k < 20; k++) seq.push((start + k) % 10);
          seq.push(+ch);
          seq.forEach((n) => mk("div", "n", strip, String(n)));
          const at = f.t + 0.15, land = (f.settle ?? 0.85) + di * (f.stagger ?? 0.09);
          gsap.set(strip, { y: 0 });
          tl.fromTo(strip, { y: 0, filter: "blur(7px)" }, { y: -(seq.length - 1) * 168, filter: "blur(0px)", duration: land, ease: "power3.out", immediateRender: false }, at);
          popIn(tile, f.t + di * 0.04, { rotX: 60, y: 30 });
          di++;
        } else {
          const s = mk("div", ch === "," || ch === "." ? "csep" : "csym", row, esc(ch));
          popIn(s, f.t, { rotX: 0, y: 10 });
        }
      });
      tl.set(row, { opacity: 1 }, f.t);
      OUT(row, f.end);
    },
    // ribbed glass bar: numbered cyan nodes appear on cue, a glowing wire draws between them
    stepper(f) {
      const steps = f.steps || [], n = steps.length, W = 840, y = f.y ?? 1290;
      const bar = mk("div", "u gl stepper", ui); bar.style.top = y + "px";
      popIn(bar, f.t, { rotX: 35 });
      const xs = steps.map((_, i) => 90 + (i * (W - 180)) / Math.max(1, n - 1));
      const at = steps.map((_, i) => (f.at && f.at[i] != null ? f.at[i] : f.t + 0.3 + i * 0.5));
      xs.forEach((x, i) => {
        if (i) {
          const wr = mk("div", "wire", bar); Object.assign(wr.style, { left: xs[i - 1] + "px", top: "92px", width: (x - xs[i - 1]) + "px" });
          gsap.set(wr, { scaleX: 0 });
          tl.fromTo(wr, { scaleX: 0 }, { scaleX: 1, duration: Math.min(0.45, at[i] - at[i - 1]), ease: "power2.inOut", immediateRender: false }, at[i] - Math.min(0.45, at[i] - at[i - 1]));
        }
        const nd = mk("div", "node", bar, String(i + 1)); Object.assign(nd.style, { left: x + "px", top: "92px" });
        const lb = mk("div", "nlab", bar, esc(steps[i])); Object.assign(lb.style, { left: x + "px", top: "146px" });
        hide([nd, lb]);
        tl.fromTo(nd, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(2.2)", immediateRender: false }, at[i]);
        tl.fromTo(lb, { opacity: 0, y: 10, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.3, ease: "power2.out", immediateRender: false }, at[i] + 0.08);
      });
      OUT(bar, f.end);
    },
    // FULL-SCREEN fluted-glass scene: diagonal wipe in, kicker + chrome title, then content (flow | search), blur dissolve out
    scene(f) {
      const sc = mk("div", "scene", scenes); sc.id = "sc" + uid++;
      mk("div", "flute", sc); mk("div", "diag", sc);
      const dl = mk("div", "dline", sc); gsap.set(dl, { x: 0, y: 1920, rotation: -60.64 });
      const ky = f.kickerY ?? 268, ty = f.titleY ?? 330;
      if (f.kicker) {
        const k = mk("div", "kick", sc); k.style.top = ky + "px";
        const L = parseLines(f.kicker, f.kickerAt ?? f.t + 0.15)[0];
        k.style.fontSize = fit(lineText(L), f.kickerSize || 46, EM.sm, 960) + "px";
        fillWords(k, L.words).forEach((w) => revealSmall(w.el, w.t));
      }
      if (f.title) {
        const text = plain(f.title), size = f.titleSize || fit(text, 170, EM.head, 960);
        headline(sc, text, f.titleAt ?? f.t + 0.25, { size, enter: "rise", y: ty });
      }
      // enter
      const enter = f.enter || "diagonal";
      tl.set(sc, { opacity: 1 }, f.t);
      if (enter === "diagonal") {
        gsap.set(sc, { clipPath: "polygon(0% 0%, 0% 0%, -100% 100%, 0% 100%)" });
        tl.fromTo(sc, { clipPath: "polygon(0% 0%, 0% 0%, -100% 100%, 0% 100%)" }, { clipPath: "polygon(0% 0%, 200% 0%, 100% 100%, 0% 100%)", duration: 0.5, ease: "power2.inOut", immediateRender: false }, f.t);
        tl.to("#stage", { filter: "blur(10px) brightness(.7)", duration: 0.5, ease: "power2.in" }, f.t);
      } else {
        tl.fromTo(sc, { opacity: 0, filter: "blur(14px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "power2.out", immediateRender: false }, f.t);
      }
      const ct = f.content || {};
      if (ct.type === "flow") flow(sc, ct, f);
      if (ct.type === "search") search(sc, ct, f);
      // exit: blur dissolve back to the talking head
      tl.to(sc, { opacity: 0, filter: "blur(12px)", duration: 0.32, ease: "power2.in" }, f.end - 0.32);
      tl.set("#stage", { filter: "blur(0px) brightness(1)" }, f.end - 0.32);
      tl.set(sc, { clipPath: "none" }, f.end - 0.33);
    },
    // 3D flyover over a tilted board of UI tiles (B-roll moment), motion blur, dissolve in/out
    board(f) {
      const sc = mk("div", "scene", scenes); sc.id = "bd" + uid++;
      mk("div", "board-bg", sc);
      const pr = mk("div", "persp", sc), pl = mk("div", "plane", pr);
      const tiles = f.tiles || [], cols = f.cols || 3, TW = 440, TH = 640, G = 40;
      const rows = Math.ceil(tiles.length / cols), PH = rows * (TH + G);
      pl.style.height = PH + "px";
      tiles.forEach((t, i) => {
        const r = Math.floor(i / cols), c = i % cols;
        const tile = mk("div", "tile gl", pl);
        Object.assign(tile.style, { left: c * (TW + G) + 10 + "px", top: r * (TH + G) + "px", width: TW + "px", height: TH + "px" });
        if (t.img) tile.innerHTML = `<img src="${t.img}"/>`;
        else tile.innerHTML = `${t.sub ? `<div class="ts">${esc(t.sub)}</div>` : ""}${t.title ? `<div class="tt" style="font-size:${fit(t.title, 120, EM.head, 400)}px">${esc(t.title)}</div>` : ""}${t.serif ? `<div class="tser">${esc(t.serif)}</div>` : ""}`;
      });
      const dur = f.end - f.t;
      tl.set(sc, { opacity: 1 }, f.t);
      tl.fromTo(sc, { opacity: 0, filter: "blur(16px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.3, ease: "power2.out", immediateRender: false }, f.t);
      tl.fromTo(pl, { rotationX: f.tilt ?? 50, rotationZ: -3, y: f.fromY ?? 260, scale: 1.05 },
        { rotationX: (f.tilt ?? 50) - 8, rotationZ: 0, y: f.toY ?? -(PH - 1700), scale: 0.92, duration: dur, ease: "power2.inOut", immediateRender: false }, f.t);
      tl.fromTo(pl, { filter: "blur(0px)" }, { keyframes: [{ filter: "blur(5px)", duration: dur * 0.45 }, { filter: "blur(0px)", duration: dur * 0.55 }], ease: "sine.inOut", immediateRender: false }, f.t);
      tl.to(sc, { opacity: 0, filter: "blur(14px)", duration: 0.3, ease: "power2.in" }, f.end - 0.3);
    },
    // intro: dark teal perspective grid that dissolves into the first shot
    grid(f) {
      const sc = mk("div", "scene", scenes); mk("div", "gridbg", sc);
      tl.set(sc, { opacity: 1 }, f.t ?? 0);
      tl.to(sc, { opacity: 0, filter: "blur(10px)", duration: 0.25, ease: "power2.in" }, (f.end ?? 0.3) - 0.25);
    },
    // shot-to-shot blur dissolve (soft whip) on the footage
    blur(f) {
      const d = f.d ?? 0.3;
      tl.to("#stage", { filter: "blur(18px) brightness(1.12)", duration: d / 2, ease: "power2.in" }, f.t - d / 2);
      tl.to("#stage", { filter: "blur(0px) brightness(1)", duration: d / 2, ease: "power2.out" }, f.t);
    },
    // lone glowing cyan orb (lead-in to a flow scene, or accent)
    orb(f) {
      const o = mk("div", "orb", scenes); o.style.zIndex = 31; Object.assign(o.style, { left: f.x + "px", top: f.y + "px" });
      tl.fromTo(o, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.3, ease: "back.out(2)", immediateRender: false }, f.t);
      tl.set(o, { opacity: 0 }, f.end);
    },
    flash(f) {
      tl.fromTo("#white", { opacity: 0 }, { opacity: 0.9, duration: 0.08, immediateRender: false }, f.t - 0.08);
      tl.to("#white", { opacity: 0, duration: 0.2, ease: "power2.out" }, f.t + F);
    },
  };

  // flow chain: rows pop as a glowing orb travels a curved cyan line from row to row ("Offer 1 → 2 → 3")
  function flow(sc, ct, f) {
    const items = ct.items || [], RW = ct.w || 540, RH = 140, top0 = ct.y ?? 690, gap = ct.gap ?? 210;
    const pos = items.map((_, i) => ({ x: i % 2 ? (ct.x2 ?? 395) : (ct.x1 ?? 135), y: top0 + i * gap }));
    const ends = pos.map((p) => [p.x + RW - 6, p.y + RH / 2]);
    const svg = svgEl("svg", { viewBox: "0 0 1080 1920", width: 1080, height: 1920 }, sc);
    Object.assign(svg.style, { position: "absolute", left: 0, top: 0, filter: `drop-shadow(0 0 6px rgba(${CY2},.95)) drop-shadow(0 0 16px rgba(${CY3},.6))` });
    const bx = Math.max(...ends.map((e) => e[0])) + 70;
    const orb = mk("div", "orb", sc);
    const at = items.map((it, i) => it.at ?? f.t + 0.5 + i * 0.7);
    gsap.set(orb, { x: ends[0][0], y: ends[0][1] });
    tl.fromTo(orb, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.3, ease: "back.out(2)", immediateRender: false }, Math.max(f.t, at[0] - 0.35));
    items.forEach((it, i) => {
      const r = mk("div", "row gl", sc, `<span class="num">${i + 1}</span>${esc(it.text)}`);
      Object.assign(r.style, { position: "absolute", left: pos[i].x + "px", top: pos[i].y + "px", width: RW + "px", fontSize: fit(it.text, 52, EM.ui, RW - 160) + "px" });
      hide(r);
      tl.fromTo(r, { opacity: 0, x: -30, scale: 0.92, filter: "blur(10px)" }, { opacity: 1, x: 0, scale: 1, filter: "blur(0px)", duration: 0.42, ease: "power3.out", immediateRender: false }, at[i]);
      if (i) {
        const [x1, y1] = ends[i - 1], [x2, y2] = ends[i];
        const path = svgEl("path", { d: `M${x1} ${y1} C ${bx} ${y1}, ${bx} ${y2}, ${x2} ${y2}`, fill: "none", stroke: `rgb(${rootVar("--wire-rgb", "142,221,247")})`, "stroke-width": 4, "stroke-linecap": "round" }, svg);
        const len = path.getTotalLength();
        path.setAttribute("stroke-dasharray", len); path.setAttribute("stroke-dashoffset", len);
        const d = Math.min(0.6, Math.max(0.25, at[i] - at[i - 1] - 0.15)), t0 = at[i] - d;
        const N = 24, xs = [], ys = [];
        for (let k = 0; k <= N; k++) { const p = path.getPointAtLength((len * k) / N); xs.push(p.x); ys.push(p.y); }
        tl.fromTo(path, { attr: { "stroke-dashoffset": len } }, { attr: { "stroke-dashoffset": 0 }, duration: d, ease: "power1.inOut", immediateRender: false }, t0);
        tl.to(orb, { keyframes: { x: xs, y: ys, easeEach: "none" }, duration: d, ease: "power1.inOut" }, t0);
      }
    });
  }

  // search bar typing + result cards popping, one gets picked (check + cyan bars)
  function search(sc, ct, f) {
    const y = ct.y ?? 760;
    const bar = mk("div", "gl search", sc, `${icon("search", 46)}<span class="q"></span><span class="caret"></span>`);
    Object.assign(bar.style, { position: "absolute", top: y + "px" });
    popIn(bar, ct.barAt ?? f.t + 0.3, { rotX: 30 });
    const q = bar.querySelector(".q"), caret = bar.querySelector(".caret");
    const chars = [...String(ct.query || "")];
    const t0 = ct.typeAt ?? f.t + 0.55, t1 = ct.typeEnd ?? t0 + chars.length * 0.045;
    chars.forEach((ch, i) => { const s = mk("span", "ch", q, ch === " " ? "&nbsp;" : esc(ch)); gsap.set(s, { display: "none" }); tl.set(s, { display: "inline" }, t0 + (i * (t1 - t0)) / Math.max(1, chars.length)); });
    for (let k = t1 + 0.25; k < f.end - 0.3; k += 0.5) { tl.set(caret, { opacity: 0 }, k); tl.set(caret, { opacity: 1 }, k + 0.25); }
    const res = ct.results || [];
    const rAt = ct.resultsAt ?? t1 + 0.15, n = res.length, RW = 236, gapX = 34, W = n * RW + (n - 1) * gapX;
    res.forEach((r, i) => {
      const c = mk("div", "gl res", sc, `<div class="av">${icon(r.icon || "user", 54)}</div><div class="t1" style="white-space:nowrap;font-size:${fit(r.title, 42, EM.ui, 188)}px">${esc(r.title)}</div><div class="t2">${esc(r.sub || "")}</div>` +
        [0.8, 0.55, 0.3].map(() => `<div class="bar"><i></i></div>`).join(""));
      Object.assign(c.style, { position: "absolute", left: 540 - W / 2 + i * (RW + gapX) + "px", top: y + 150 + "px" });
      const rot = (i - (n - 1) / 2) * 4;
      popIn(c, rAt + i * 0.12, { rot, rotX: 50, y: 50 });
      const fills = c.querySelectorAll(".bar i"), pick = i === (ct.pick ?? 1);
      fills.forEach((b, k) => { gsap.set(b, { scaleX: 0, opacity: pick ? 1 : 0.45 }); tl.fromTo(b, { scaleX: 0 }, { scaleX: [0.85, 0.6, 0.35][k] * (pick ? 1 : 0.6), duration: 0.6, ease: "power2.out", immediateRender: false }, rAt + 0.35 + i * 0.12 + k * 0.06); });
      if (pick && ct.pickAt) {
        const ck = mk("span", "chk rchk", c, icon("check", 24)); ck.style.position = "absolute"; hide(ck);
        tl.fromTo(ck, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2.4)", immediateRender: false }, ct.pickAt);
        tl.to(c, { scale: 1.06, rotation: 0, y: -10, boxShadow: `0 0 0 2px rgba(${CY2},.8), 0 0 30px rgba(${CY2},.45), 0 16px 34px rgba(0,0,0,.55)`, duration: 0.35, ease: "power2.out" }, ct.pickAt);
      }
    });
  }

  (E.fx || []).forEach((f) => { if (!FXS[f.type]) throw new Error("unknown fx type: " + f.type); FXS[f.type](f); });

  if (E.progress) { tl.set("#progress", { opacity: 1 }, 0); tl.fromTo("#progress i", { scaleX: 0 }, { scaleX: 1, duration: E.duration, ease: "none", immediateRender: false }, 0); }
  else gsap.set("#progress i", { scaleX: 0 });

  tl.set({}, {}, E.duration);
  window.__chromeTimeline = tl;
  window.__timelines = window.__timelines || {};
  window.__timelines["main"] = tl;
})();

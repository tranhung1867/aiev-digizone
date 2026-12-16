// Sync index.html with edit.js: composition + a-roll + subject-matte duration/src, background music block.
// Run in the project folder:  node tools/apply-edit.cjs
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const ctx = { window: {} };
require("vm").runInNewContext(fs.readFileSync(path.join(root, "edit.js"), "utf8"), ctx);
const E = ctx.window.EDIT;
if (!E || !E.duration) throw new Error("edit.js must set window.EDIT with a duration");
const D = (+E.duration).toFixed(3).replace(/\.?0+$/, "");
const p = path.join(root, "index.html");
let h = fs.readFileSync(p, "utf8");
h = h.replace(/(<div id="root"[^>]*data-duration=")[^"]*"/, `$1${D}"`);
// match the real tags only (`class="clip"` right after the id) — never text inside comments
h = h.replace(/(<video id="a-roll" class="clip"[^>]*?src=")[^"]*"/, `$1${E.aroll || "a-roll.mp4"}"`);
h = h.replace(/(<video id="a-roll" class="clip"[^>]*?data-duration=")[^"]*"/, `$1${D}"`);
if (!new RegExp(`<video id="a-roll" class="clip"[^>]*data-duration="${D}"`).test(h)) throw new Error("a-roll data-duration not updated — check the <video id=\"a-roll\"> tag");
// subject matte (transparent WebM from `hyperframes remove-background`): keep + sync, or drop the tag
const subjTag = /[ \t]*<video id="subject" class="clip"[\s\S]*?<\/video>\n?/;
if (E.subject) {
  if (!fs.existsSync(path.join(root, E.subject))) console.warn(`EDIT.subject = ${E.subject} but the file does not exist → run: npx hyperframes remove-background ${E.aroll || "a-roll.mp4"} -o ${E.subject}`);
  if (!subjTag.test(h)) throw new Error("<video id=\"subject\"> tag missing from index.html — copy index.html from the skill template again");
  h = h.replace(/(<video id="subject" class="clip"[^>]*?src=")[^"]*"/, `$1${E.subject}"`);
  h = h.replace(/(<video id="subject" class="clip"[^>]*?data-duration=")[^"]*"/, `$1${D}"`);
} else h = h.replace(subjTag, "");
const bgmReady = fs.existsSync(path.join(root, "assets", "bgm.wav"));
if (E.bgm && E.bgm.src && !bgmReady) console.warn("EDIT.bgm is set but assets/bgm.wav does not exist yet → run `node build-sfx.cjs` first, then this script again");
const bgm = E.bgm && E.bgm.src && bgmReady
  ? `<audio id="bgm" class="clip" src="assets/bgm.wav" data-start="0" data-duration="${D}" data-volume="${E.bgm.vol ?? 1}" data-track-index="2"></audio>`
  : "";
h = h.replace(/^[ \t]*<!--BGM-->[\s\S]*?<!--\/BGM-->/m, `      <!--BGM-->${bgm ? "\n      " + bgm + "\n      " : "\n      "}<!--/BGM-->`);
fs.writeFileSync(p, h, "utf8");
console.log(`index.html: duration ${D}s, a-roll ${E.aroll || "a-roll.mp4"}, subject ${E.subject || "none (chrome words go in front)"}, bgm ${bgm ? E.bgm.src : "none"}`);

// Design edits written back into Markdown, design properties, and versions.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const T = require("../lib/textedit");
const Bk = require("../lib/blocks");
const H = require("../lib/history");

test("plain text of Markdown maps back to the Markdown", () => {
  const md = "## The *problem*\n\n- **2.6 hours a day** Spent writing [case notes](https://x.org).\n\n::: {.cta-card .small}\nSee it\n:::";
  const p = T.project(md);
  assert.equal(p.text, "The problem 2.6 hours a day Spent writing case notes. See it");
  const i = p.text.indexOf("problem");
  assert.equal(md.slice(p.map[i], p.map[i + 6] + 1), "problem");
  const j = p.text.indexOf("case notes");
  assert.equal(md.slice(p.map[j], p.map[j + 9] + 1), "case notes");
});

test("an edit typed on the board lands in the Markdown, keeping its markup", () => {
  const md = "Cedar Hollow is a *family services* agency. Home visits are the core of the work.\n";
  const was = "Cedar Hollow is a family services agency. Home visits are the core of the work.";
  const add = T.plan({ "formats/sheet.md": md }, "formats/sheet.md", was, was + " Every county has a supervisor on call.");
  assert.equal(add.reason, null);
  assert.equal(add.changes["formats/sheet.md"], "Cedar Hollow is a *family services* agency. Home visits are the core of the work. Every county has a supervisor on call.\n");
  const word = T.plan({ "formats/sheet.md": md }, "formats/sheet.md", was, was.replace("core", "heart"));
  assert.equal(word.changes["formats/sheet.md"], md.replace("core", "heart"));
  const inEm = T.plan({ "formats/sheet.md": md }, "formats/sheet.md", was, was.replace("family services", "child welfare"));
  assert.equal(inEm.changes["formats/sheet.md"], md.replace("*family services*", "*child welfare*"));
});

test("the same wording changes in the approved words and every format that carries it", () => {
  const files = {
    "formats/sheet.md": "---\ntitle: x\n---\n\nHome visits are the core of the work.\n",
    "content.md": "---\ntitle: x\nstatus: approved\n---\n\n## About\n\nHome visits are the core of the work, and most caseworkers drive.\n",
    "formats/deck.md": "## Slide\n\nNothing about visits here.\n",
  };
  const r = T.plan(files, "formats/sheet.md", "Home visits are the core of the work.", "Home visits are the heart of the work.");
  assert.deepEqual(Object.keys(r.changes).sort(), ["content.md", "formats/sheet.md"]);
  assert.match(r.changes["content.md"], /the heart of the work, and most/);
});

test("edits to numbers, and edits that can't be placed, are left for Prism", () => {
  const md = "41% less time on notes.\n";
  assert.equal(T.plan({ f: md }, "f", "41% less time on notes.", "45% less time on notes.").reason, "number");
  assert.equal(T.plan({ f: md }, "f", "41% less time on notes.", "41% less time on notes in 2026.").reason, "number");
  assert.equal(T.plan({ f: "Same. Same.\n" }, "f", "Same.", "Different.").reason, "not found");
  assert.equal(T.plan({ f: md }, "f", "x", "x").reason, "no change");
});

test("design options are written the way Prism writes them", () => {
  const cta = "::: cta-card\nSee it with your team\n:::";
  assert.deepEqual(Bk.variantsFor(cta).groups.map(g => [g.key, g.value]), [["style", ""], ["size", ""]]);
  const small = Bk.applyVariant(cta, "size", "small");
  assert.equal(small.split("\n")[0], "::: {.cta-card .small}");
  const centered = Bk.applyVariant(small, "style", "centered");
  assert.equal(centered.split("\n")[0], "::: {.cta-card .small .centered}");
  assert.equal(Bk.applyVariant(Bk.applyVariant(centered, "size", ""), "style", "").split("\n")[0], "::: cta-card");
  const feats = '::: {.features .three logo="top-right"}\n- a\n:::';
  assert.equal(Bk.variantsFor(feats).groups[0].value, "three");
  assert.equal(Bk.applyVariant(feats, "columns", "four").split("\n")[0], '::: {.features .four logo="top-right"}');
  assert.equal(Bk.variantsFor("## Heading"), null);
  assert.throws(() => Bk.applyVariant(cta, "size", "huge"));
});

test("front matter and page layouts", () => {
  const sheet = "---\ntitle: How *X* won\nhero: small\n---\n\n::: stats\n- **41%** less time on case notes\n- **88%** on time\n:::\n";
  assert.match(Bk.frontSet(sheet, "hero", "x-small"), /^hero: x-small$/m);
  assert.doesNotMatch(Bk.frontSet(sheet, "hero", null), /hero:/);
  const sf = Bk.setLayout(sheet, "stat-first");
  assert.match(sf.text, /^layout: stat-first$/m);
  assert.match(sf.text, /^stat: 41%$/m);
  assert.match(sf.text, /^stat-label: less time on case notes$/m);
  assert.equal(Bk.setLayout(sheet, "photo-led").needs, "a landscape photo");
  assert.match(Bk.setLayout(sheet, "photo-led", { images: ["images/hero.jpg"] }).text, /^image: images\/hero\.jpg$/m);
  assert.ok(Bk.setLayout(sheet, "sidebar").needs);
  assert.doesNotMatch(Bk.setLayout(sf.text, "standard").text, /layout:/);
  assert.throws(() => Bk.replaceBlock("a\na\n", "a", "b"));
});

test("versions keep the words and formats, say what changed, and restore", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prism-hist-"));
  fs.mkdirSync(path.join(dir, "formats"));
  fs.writeFileSync(path.join(dir, "content.md"), "---\ntitle: How *Cedar Hollow* got its afternoons back\n---\n\nOne.\n\nTwo.\n");
  fs.writeFileSync(path.join(dir, "formats", "sheet.md"), "sheet v1\n");
  const id = H.snapshot(dir, "Before: Make the headline shorter", "claude");
  fs.writeFileSync(path.join(dir, "content.md"), "---\ntitle: How *Cedar Hollow* won back its afternoons\n---\n\nOne.\n\nTwo, edited.\n");
  fs.writeFileSync(path.join(dir, "formats", "deck.md"), "new deck\n");
  const c = H.changes(dir, id);
  const words = c.changed.find(x => x.file === "content.md");
  assert.deepEqual(words.title, { was: "How Cedar Hollow got its afternoons back", now: "How Cedar Hollow won back its afternoons" });
  assert.equal(words.paragraphs, 1, "the headline is reported as the headline, not as a paragraph");
  assert.ok(c.changed.find(x => x.file === "formats/deck.md").added);
  assert.equal(H.list(dir)[0].label, "Before: Make the headline shorter");
  H.restore(dir, id);
  assert.match(fs.readFileSync(path.join(dir, "content.md"), "utf8"), /got its afternoons back/);
  assert.ok(!fs.existsSync(path.join(dir, "formats", "deck.md")));
  assert.equal(H.list(dir).length, 2, "the restore kept a copy of what it replaced");
});

test("a change to approved words bumps the version and is recorded as a design change", () => {
  const Bk = require("../lib/blocks");
  const src = "---\ntitle: A\nstatus: approved\nversion: 2\nchanges:\n  - \"v2 · fixed: typo\"\n---\n\nBody.\n";
  const r = Bk.recordChange(src, '"old" to "new words" (in the sheet)');
  assert.equal(r.version, 3);
  assert.match(r.text, /^version: 3$/m);
  assert.match(r.text, /changes:\n  - "v2 · fixed: typo"\n  - "v3 · design: \\"old\\" to \\"new words\\" \(in the sheet\)"\n---/);
  assert.match(r.text, /\n\nBody\.\n$/, "the body is untouched");
  const none = Bk.recordChange("---\ntitle: B\n---\nX\n", "added \"y\"");
  assert.match(none.text, /^version: 1$/m);
  assert.match(none.text, /^changes:\n  - "v1 · design: added \\"y\\""$/m);
});

test("the brand skin points brand files at the workspace and maps type roles onto the board", () => {
  const os = require("os"), fs = require("fs"), path = require("path"), url = require("url");
  const { skinCss, localize } = require("../lib/skin");
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "skin-"));
  const inside = url.pathToFileURL(path.join(ws, ".prism", "brand", "x", "font one.woff2")).href;
  const outside = url.pathToFileURL(path.join(os.tmpdir(), "elsewhere.woff2")).href;
  const css = `@font-face{src:url("${inside}")}.a{background:url("${outside}")}`;
  const out = localize(css, ws);
  assert.match(out, /url\("pfile:\/\/ws\/\.prism\/brand\/x\/font%20one\.woff2"\)/);
  assert.match(out, /background:none/, "files outside the workspace are dropped, never loaded");
  const f = path.join(ws, "prism.css");
  fs.writeFileSync(f, ".prism-type-title{font-size:40px}.prism-type-body{font-size:11px}");
  const skin = skinCss(ws, f);
  assert.match(skin, /\[data-wire-root\] \.wmeta-t\{font-size:40px\}/);
  assert.match(skin, /\[data-wire-root\] \.wx\{font-size:11px\}/);
});

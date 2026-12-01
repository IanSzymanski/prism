// The live design canvas (marks.js, prism-marks.lua, --canvas on the sheet and social builds): every block the design-mode
// board shows is tagged on the real page with the board's own id, frames' items too; a paged sheet records where each box
// landed as named destinations in its PDF; and asking for a canvas changes nothing in the delivered files.
// Usage: node tests/canvas.test.js (needs the kit's sheet setup: pandoc, Chromium, pikepdf, and pdftoppm)
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), KIT = path.join(ROOT, "plugin", "prism", "skills", "prism-produce", "kit");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "prism-canvas-"));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const run = (cmd, a, opt = {}) => spawnSync(cmd, a, { encoding: "utf8", cwd: TMP, ...opt });
const kit = (...a) => run("bash", [path.join(KIT, "run.sh"), ...a]);

fs.cpSync(path.join(ROOT, "fixtures"), TMP, { recursive: true });
const tut = path.join(KIT, "brands", "case-amplify", "tutorial");
fs.copyFileSync(path.join(tut, "draft", "formats", "sheet.md"), path.join(TMP, "ca-sheet.md"));
fs.copyFileSync(path.join(tut, "draft", "formats", "carousel.md"), path.join(TMP, "ca-carousel.md"));
fs.cpSync(path.join(tut, "images"), path.join(TMP, "images"), { recursive: true });
fs.mkdirSync(path.join(TMP, "out"), { recursive: true });

const meta = html => JSON.parse((/<meta name="prism-canvas" content="([^"]*)"/.exec(html) || [, "null"])[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
const ids = (html, a) => new Set([...html.matchAll(new RegExp(`${a}="([^"]+)"`, "g"))].flatMap(m => m[1].split(" ")));

// 1. Every block on the board is on the page, under the board's id; so is every item of a frame (slides, panels, card
//    sides, posts), except what the brand leaves off the page (Case Amplify drops the carousel's 01, 02 point numbers).
const SHEETS = ["sheet-paperwork-brief", "brochure", "5x7", "5x7-landscape", "ca-sheet"], SOCIAL = ["social", "carousel", "stories", "email", "ca-carousel"];
for (const f of [...SHEETS, ...SOCIAL]) {
  const sheet = SHEETS.includes(f), canvas = path.join(TMP, "out", `${f}.canvas.html`);
  const r = sheet ? kit("sheet", `${f}.md`, `out/${f}.pdf`, "--canvas", canvas) : kit("social", `${f}.md`, `out/${f}`, "--canvas", canvas);
  ok(r.status === 0 && fs.existsSync(canvas), `${f}: builds with a canvas: ${r.stderr.slice(-400)}`);
  if (!fs.existsSync(canvas)) continue;
  const w = kit("wire", `${f}.md`, `wire/${f}`);
  ok(w.status === 0, `${f}: board builds: ${w.stderr.slice(-300)}`);
  const board = JSON.parse(fs.readFileSync(path.join(TMP, "wire", f, "wire.json"), "utf8"));
  const boardHtml = fs.readFileSync(path.join(TMP, "wire", f, `${f}.dc.html`), "utf8");
  const html = fs.readFileSync(canvas, "utf8"), pb = ids(html, "data-pb"), pi = ids(html, "data-pi");
  const missing = board.blocks.map(b => b.id).filter(id => !pb.has(id));
  ok(missing.length === 0, `${f}: every board block is tagged on the page (missing ${missing.join(", ")})`);
  const frames = new Set([...boardHtml.matchAll(/data-block="([^"]+)" class="wf"/g)].map(m => m[1]));
  const dropped = new Set(board.blocks.flatMap(b => require(path.join(KIT, "marks.js")).chunks(path.join(TMP, `${f}.md`)).blocks.filter(c => c.id === b.id).flatMap(c => (c.items || []).filter(i => /^\[[^\]]*\]\{\.num\}$/.test(i.md)).map(i => i.id))));
  const items = [...new Set([...boardHtml.matchAll(/data-item="([^"]+)"/g)].map(m => m[1]))].filter(i => frames.has(i.split(".")[0]) && !dropped.has(i));
  const missI = items.filter(i => !pi.has(i));
  ok(missI.length === 0, `${f}: every frame item is tagged (missing ${missI.join(", ")})`);
  ok(!/<!--\/?p[bi]:/.test(html), `${f}: the marks' comments are gone from the snapshot`);
  ok(!/data-prism-anchors/.test(html), `${f}: the anchor links are not in the snapshot`);
  const m = meta(html);
  ok(m && m.format === (sheet ? (f.startsWith("5x7") ? "5x7" : f === "brochure" ? "brochure" : "sheet") : "social"), `${f}: the snapshot says what it is: ${JSON.stringify(m && m.format)}`);
  ok(m && m.media === (sheet ? "print" : "screen"), `${f}: and which media it was laid out for`);
}

// 2. A sheet's geometry: Letter at the 90% print scale in layout pixels, its margins, the footer line and the page count;
//    and one named destination in the PDF per anchored box, each on a real page.
{
  const html = fs.readFileSync(path.join(TMP, "out", "ca-sheet.canvas.html"), "utf8"), m = meta(html);
  ok(m.paged && Math.abs(m.page.width - 8.5 * 96 / 0.9) < 0.5 && Math.abs(m.page.height - 11 * 96 / 0.9) < 0.5, `sheet page is Letter at 90%: ${JSON.stringify(m.page)}`);
  ok(m.page.firstTop === 0 && m.page.top > 0 && Math.abs(m.page.bottom - 0.85 * 96 / 0.9) < 0.5, `margins: none above page 1, the brand's above the rest, 0.85 in below: ${JSON.stringify(m.page)}`);
  ok(/Case Amplify · Cedar Hollow case study/.test(m.page.footer || ""), `the footer line: ${m.page.footer}`);
  ok(m.pages === 2 && m.anchors > 30, `two pages, every box anchored: ${m.pages} pages, ${m.anchors} anchors`);
  const d = run("python3", ["-c", "import json,sys,pikepdf;p=pikepdf.open(sys.argv[1]);d=p.Root.get('/Dests');pg={x.objgen:i for i,x in enumerate(p.pages)};print(json.dumps({str(k)[1:]:pg.get(d[k][0].objgen) for k in d.keys()} if d is not None else {}))", path.join(TMP, "out", "ca-sheet.pdf")]);
  const dests = d.status === 0 ? JSON.parse(d.stdout) : {};
  ok(Object.keys(dests).length >= m.anchors && Object.values(dests).every(p => p === 0 || p === 1), `a destination per anchor, on page 1 or 2: ${Object.keys(dests).length} for ${m.anchors} (${d.stderr})`);
  ok(Object.values(dests).includes(1), "some boxes are on page 2");
  const card = meta(fs.readFileSync(path.join(TMP, "out", "5x7.canvas.html"), "utf8"));
  ok(card.paged === false && !card.anchors, "a card's pages are its sides: no anchors needed");
}

// 3. Asking for a canvas changes nothing delivered: the same PDF pages pixel for pixel, the same post images, and the
//    intermediate page without --canvas carries no marks at all.
const png = (pdf, stem) => { run("pdftoppm", ["-r", "60", "-png", pdf, path.join(TMP, "px", stem)]); return fs.readdirSync(path.join(TMP, "px")).filter(f => f.startsWith(stem + "-")).sort(); };
fs.mkdirSync(path.join(TMP, "px"), { recursive: true });
for (const f of ["ca-sheet", "sheet-paperwork-brief", "brochure", "5x7"]) {
  const r = kit("sheet", `${f}.md`, `out/${f}-plain.pdf`, "--html");
  ok(r.status === 0, `${f}: builds without a canvas: ${r.stderr.slice(-300)}`);
  const a = png(path.join(TMP, "out", `${f}-plain.pdf`), `${f}-plain`), b = png(path.join(TMP, "out", `${f}.pdf`), `${f}-canvas`);
  const same = a.length === b.length && a.every((x, i) => {
    const c = run("python3", ["-c", "import sys;from PIL import Image,ImageChops;a,b=(Image.open(p).convert('RGB') for p in sys.argv[1:]);print(a.size==b.size and ImageChops.difference(a,b).getbbox() is None)", path.join(TMP, "px", x), path.join(TMP, "px", b[i])]);
    return c.stdout.trim() === "True";
  });
  ok(same && a.length > 0, `${f}: every page is identical with and without a canvas (${a.length} and ${b.length} pages)`);
  const page = fs.readFileSync(path.join(TMP, `${f}.sheet.html`), "utf8");
  ok(!/data-p[bi]=|<!--\/?p[bi]:/.test(page), `${f}: no marks without --canvas`);
}
{
  const r = kit("social", "ca-carousel.md", "out/ca-carousel-plain");
  ok(r.status === 0, `carousel builds without a canvas: ${r.stderr.slice(-300)}`);
  const list = d => fs.readdirSync(path.join(TMP, "out", d)).filter(f => f.endsWith(".png")).sort();
  const a = list("ca-carousel-plain"), b = list("ca-carousel");
  ok(a.length === b.length && a.length > 0 && a.every((x, i) => fs.readFileSync(path.join(TMP, "out", "ca-carousel-plain", x)).equals(fs.readFileSync(path.join(TMP, "out", "ca-carousel", b[i])))), `carousel: the same panel images with and without a canvas (${a.length})`);
}

// 4. Two chunks pandoc reads as one block (a loose list) tag that block with both ids, and a footnote's definition (a block
//    the board keeps hidden) takes its number without upsetting the rest.
{
  fs.writeFileSync(path.join(TMP, "loose.md"), "---\ntitle: Loose\n---\n\n## One\n\n- first\n\n- second\n\nA line with a note.[^n]\n\n[^n]: The note.\n\n## Two\n\nEnd.\n");
  const r = kit("sheet", "loose.md", "out/loose.pdf", "--canvas", path.join(TMP, "out", "loose.canvas.html"));
  ok(r.status === 0, `loose list builds: ${r.stderr.slice(-300)}`);
  const html = fs.readFileSync(path.join(TMP, "out", "loose.canvas.html"), "utf8");
  ok(/<ul[^>]*data-pb="b01 b02"/.test(html), `one list, both chunks' ids: ${(/<ul[^>]*>/.exec(html) || [""])[0]}`);
  ok(/<h2[^>]*data-pb="b05"/.test(html) && /<p[^>]*data-pb="b06"/.test(html), "blocks after the footnote keep the board's numbers");
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`canvas: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

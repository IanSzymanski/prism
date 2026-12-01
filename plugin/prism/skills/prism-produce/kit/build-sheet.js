#!/usr/bin/env node
// Markdown -> sheet, brochure or 5x7 card PDF in the document's brand. Usage: node build-sheet.js sheet.md [out.pdf] [--html] [--print] [--canvas page.html]
// --canvas also writes the page as printed, each block tagged with its design-mode id, for Prism Studio's live canvas (marks.js).
const { execFileSync, spawnSync } = require("child_process");
const path = require("path"), fs = require("fs"), os = require("os");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const md = path.resolve(args.find(a => a.endsWith(".md")));
const pdf = path.resolve(args.find(a => a.endsWith(".pdf")) || md.replace(/\.md$/, ".pdf"));
// The number check: a format file in a piece builds only with content.md's numbers (check-numbers.js).
require("./check-numbers.js").gate(md, "sheet");
const here = __dirname, B = require("./brand.js")(md), css = B.stylesheet(path.join(here, "prism-sheet.css"));
const html = md.replace(/\.md$/, ".sheet.html");
const M = require("./marks.js"), canvasFile = M.option(args), marks = canvasFile ? M.pandocArgs(md, here) : null;
// --print: the same piece on a plain white page, so office printers don't tint the sheet; the glow and tinted blocks stay.
const printCopy = args.includes("--print"), surface = printCopy ? "#FFFFFF" : B.color("prism-color-surface");
// `format: brochure` in the front matter builds a Letter trifold, `format: 5x7` a two-sided 5 x 7 in card; both print at true size
// in panels. `layout: brochure` and `layout: 5x7` are the old spelling. Any other `layout:` is a page layout (layouts.js).
const L = require("./layouts.js"), source = fs.readFileSync(md, "utf8").replace(/\r\n/g, "\n");
const stop = m => { console.error("[sheet] " + String(m).replace(/^\[layouts\] /, "")); process.exit(1); };
let picked; try { picked = L.pick(L.front(source)); } catch (e) { stop(e.message); }
const format = picked.format || "sheet";
if (!["sheet", "brochure", "5x7"].includes(format)) stop(`format: ${format} is not built by run.sh sheet (it builds sheet, brochure and 5x7)`);
const brochure = format === "brochure", card = format === "5x7", panels = brochure || card;
// A page layout is one this brand has (a Prism default or the brand's own), with what it needs. A brand layout's `front` values
// are front matter defaults under the file's own; its base (photo-led, stat-first, sidebar or standard) gives the structure.
let lay = null;
if (picked.layout) {
  let all; try { all = L.load(B.id, format); } catch (e) { stop(e.message); }
  lay = all[picked.layout];
  if (!lay) stop(`no layout "${picked.layout}" for ${B.id}${panels ? ` in a ${format}` : ""}; layouts: ${Object.keys(all).join(", ")} (run.sh layouts --brand ${B.id})`);
}
const layFront = lay ? Object.fromEntries(Object.entries(lay.front).map(([k, v]) => [k, String(v)])) : {};
// A card's page: 5 x 7 in, or 7 x 5 with `orientation: landscape`, plus 1/8 in on every edge with `bleed: true`.
const cardFm = (/^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(md, "utf8").replace(/\r\n/g, "\n")) || [, ""])[1];
const cardBleed = /^bleed:\s*(true|yes)\s*$/m.test(cardFm) ? 0.25 : 0, cardLand = /^orientation:\s*landscape\s*$/m.test(cardFm);
const cardSize = `${(cardLand ? 7 : 5) + cardBleed}in ${(cardLand ? 5 : 7) + cardBleed}in`;
// PDF details (title, author, subject, keywords, language): the format file's front matter, then content.md's, then the brand.
const front = f => { const m = fs.existsSync(f) && /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n")), o = {};
  for (const l of (m ? m[1] : "").split("\n")) { const k = /^([\w-]+):\s*(.*?)\s*(#.*)?$/.exec(l); if (k && k[2]) o[k[1]] = k[2].replace(/^["']|["']$/g, ""); } return o; };
const fm = { ...front(path.join(path.dirname(md), "..", "content.md")), ...layFront, ...front(md) };
// Sheet modifiers from the format file's front matter (sheets only): a photo in the title area, filling the page, no footer line.
const own = { ...layFront, ...front(md) }, off = v => /^(false|no|off)$/i.test(String(v || "").trim());
const sheetVars = [], base = lay ? lay.base : "standard";
if (lay) { const miss = L.missing(lay, own, source); if (miss.length) stop(`layout ${picked.layout} needs ${miss.map(L.needText).join(" and ")}`); }
if (!panels) {
  // A named page layout: layout-<base> on the body (and layout-<id> for a brand layout), the title block wrapped so a layout can
  // place it, the cover photo of a photo-led sheet (resolved like a title-area photo) and the lead figure of a stat-first one.
  // A sheet with no layout: is built exactly as before.
  if (lay) sheetVars.push("prism-layout-class=" + [`layout-${base}`, ...(picked.layout !== base ? [`layout-${picked.layout}`] : [])].join(" "));
  if (base !== "standard") sheetVars.push("prism-mast-title=true");
  if (base !== "standard" && own["mast-image"]) stop(`mast-image goes with the standard layout; layout ${picked.layout} leads with its own ${base === "photo-led" ? "cover photo (image:)" : base === "stat-first" ? "figure" : "rail"}`);
  if (base === "photo-led") {
    let file; try { file = B.src(own.image, path.dirname(md)); } catch (e) { stop(`image: ${own.image}: ${e.message.replace(/^\[brand\] /, "")}`); }
    const focus = B.focus(file, own["image-focus"]);
    sheetVars.push("prism-cover=" + (/^[a-z]+:/i.test(file) ? file : "file://" + file));
    if (focus) sheetVars.push("prism-cover-focus=" + focus.replace(/[^\d.%\s]/g, ""));
  }
  if (base === "stat-first") sheetVars.push("prism-lead=true");
  if (own["mast-image"]) {
    const file = B.src(own["mast-image"], path.dirname(md)), split = own["mast-split"], focus = B.focus(file, own["mast-focus"]);
    sheetVars.push("prism-mast-src=" + (/^[a-z]+:/i.test(file) ? file : "file://" + file), "prism-mast-alt=" + String(own["mast-image-alt"] || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"));
    if (!off(own["mast-fade"])) sheetVars.push("prism-mast-fade=true");
    if (focus) sheetVars.push("prism-mast-focus=" + focus.replace(/[^\d.%\s]/g, ""));
    if (split) { if (/^[\w.%\s()/,+-]+$/.test(split)) sheetVars.push("prism-mast-split=" + split); else console.warn(`[sheet] mast-split "${split}" is not a column split (try 1fr 1fr); ignored`); }
  }
  if (own.fill) { if (own.fill === "page") sheetVars.push("prism-fill-page=true"); else console.warn(`[sheet] fill: ${own.fill} is not an option (fill: page); ignored`); }
  if (off(own.colophon)) sheetVars.push("prism-no-colophon=true");
  // The brand's own sheet defaults (profile options.sheet): no byline under the title, no closing line under the last page.
  if (B.option("sheet.byline", true) === false) sheetVars.push("prism-no-byline=true");
  if (B.option("sheet.colophon", true) === false && !off(own.colophon) && !/^(on|true|yes)$/i.test(own.colophon || "")) sheetVars.push("prism-no-colophon=true");
}
const plainText = s => String(s || "").replace(/[*_`]|\\(?=\s)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
const info = {
  title: plainText(fm.pagetitle || fm.title), author: plainText(fm.author || B.name), subject: plainText(fm.subtitle),
  keywords: String(fm.keywords || "").replace(/^\[|\]$/g, "").split(",").map(k => plainText(k.trim().replace(/^["']|["']$/g, ""))).filter(Boolean),
  lang: fm.lang || B.content.lang || "en-US",
};

// A brand layout's front matter defaults go in as a metadata file: the file's own front matter wins over it.
let layMeta = null;
// pandoc with its errors captured (a filter's own message is the whole story) and the safety filter's notes passed on.
function pandocSafe(args) {
  const r = spawnSync("pandoc", args, { env: { ...B.env(), ...(marks ? marks.env : {}) }, encoding: "utf8", stdio: ["ignore", "inherit", "pipe"], maxBuffer: 1 << 26 });
  for (const l of String(r.stderr || "").split("\n")) if (l.startsWith("[safe]")) console.warn(l);
  if (r.status !== 0) { const e = new Error(r.error ? r.error.message : `pandoc failed:\n${String(r.stderr || "").trim()}`); e.stderr = r.stderr; throw e; }
}
if (lay && Object.keys(lay.front).length) { layMeta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prism-layout-")), "front.json"); fs.writeFileSync(layMeta, JSON.stringify(lay.front)); }
try { pandocSafe([md, "-s", "--template", path.join(here, card ? "prism-5x7.html" : brochure ? "prism-brochure.html" : "prism-sheet.html"),
  "--css", "file://" + B.icons.css,
  "--css", "file://" + B.css, "--css", "file://" + css, ...(panels ? ["--css", "file://" + B.stylesheet(path.join(here, "prism-brochure.css"))] : []),
  // Cards reuse the brochure's narrow-panel styles, then size them.
  ...(card ? ["--css", "file://" + B.stylesheet(path.join(here, "prism-5x7.css"))] : []),
  // The brand's presentation layers come last, so they style core's structure.
  ...[B.layer("sheet"), panels ? B.layer("brochure") : null, card ? B.layer("5x7") : null].filter(Boolean).flatMap(f => ["--css", "file://" + f]),
  // A brand layout's own CSS, after the brand's layers, only in that layout.
  ...(lay && lay.cssFile ? ["--css", "file://" + B.stylesheet(lay.cssFile, `brand-layout-${format}-${picked.layout}.css`)] : []),
  ...(layMeta ? ["--metadata-file", layMeta] : []), ...(base === "sidebar" && !panels ? ["-M", "prism-layout-base=sidebar"] : []),
  ...(marks ? marks.first : []), "--lua-filter", path.join(here, "prism-safe.lua"), "--lua-filter", path.join(here, "prism-sheet.lua"), "--lua-filter", path.join(here, "prism-charts.lua"), "--lua-filter", path.join(here, "prism-unbroken.lua"), ...(marks ? marks.last : []), "--wrap=none",
  "-V", "prism-logo=file://" + B.asset("prism-asset-logo"), "-V", "brand-name=" + B.name, "-V", "brand-contact=" + (B.content.contact || ""), "-V", "lang=" + info.lang, ...(card ? ["-V", "card-size=" + cardSize] : []), ...sheetVars.flatMap(v => ["-V", v]), "--resource-path", path.dirname(md), "-o", html]); }
// A filter's own message (a 5x7 card with three sides) is the whole story; pandoc's stack trace is not.
catch (e) { const m = /\d+: ((?:5x7|chart): .*)/.exec(String(e.stderr || "")); if (!m) throw e; console.error("[sheet] " + m[1]); process.exit(1); }
finally { if (layMeta) fs.rmSync(path.dirname(layMeta), { recursive: true, force: true }); if (marks) marks.done(); }

// Runs inside the page: tags image orientation, checks print resolution, and bakes fade and shadow
// into solid pixels on the background colour (PDF viewers blend transparency inconsistently).
async function prepareImages([printScale, ground, fadeOn, scrimColor]) {
  const imgs = [...document.images].filter(i => !i.closest(".prism-mast__bar, .prism-inlogo"));
  await Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  const shape = r => r > 1.15 ? "landscape" : r < 0.87 ? "portrait" : "square";
  const orient = i => shape(i.naturalWidth / i.naturalHeight);
  // A screenshot in a device mockup takes the device's shape, not its own; the frame sizes it.
  const photos = imgs.filter(i => !i.closest(".prism-device"));
  for (const i of photos) {
    if (!i.naturalWidth) continue;
    i.classList.add("is-" + orient(i));
    const fig = i.closest("figure"); if (fig) fig.classList.add("is-" + orient(i));
  }
  document.querySelectorAll(".prism-device").forEach(d => {
    const o = shape(+d.dataset.ratio);
    for (const el of [d.closest("figure"), d.closest(".media")]) if (el) el.classList.add("is-" + o);
  });
  // Media rows keep the image's own shape unless it is extreme (wider than 2:1 or taller than 3:5).
  document.querySelectorAll(".media").forEach(m => {
    const i = m.querySelector("img"); if (!i || !i.naturalWidth || i.closest(".prism-device")) return;
    m.classList.add("is-" + orient(i));
    const r = i.naturalWidth / i.naturalHeight;
    if (r >= 0.6 && r <= 2) i.style.aspectRatio = `${i.naturalWidth} / ${i.naturalHeight}`;
  });
  // Galleries share one shape: the images' own average when they are alike, otherwise 4:5 or 3:2 by majority.
  document.querySelectorAll(".gallery").forEach(g => {
    const list = [...g.querySelectorAll("img")].filter(i => i.naturalWidth && !i.closest(".prism-device"));
    g.style.setProperty("--n", Math.min(Math.max(list.length, 1), 3));
    const ratios = list.map(i => i.naturalWidth / i.naturalHeight);
    if (!ratios.length) return;
    const alike = Math.max(...ratios) / Math.min(...ratios) <= 1.5;
    const portraits = list.filter(i => orient(i) === "portrait").length;
    g.style.setProperty("--ratio", alike ? String(ratios.reduce((a, b) => a + b) / ratios.length) : portraits > list.length / 2 ? "4 / 5" : "3 / 2");
  });
  // Crops centre on each photo's focal point, now that every frame has its size.
  window.prismFocus(imgs);
  const warnings = [];
  for (const i of imgs) {
    if (!i.naturalWidth) { warnings.push(`missing image: ${i.getAttribute("src")}`); continue; }
    const inches = i.getBoundingClientRect().width / 96 * printScale;
    const dpi = i.naturalWidth / inches;
    if (dpi < 150 && !/\.svg(\?|$)/i.test(i.getAttribute("src") || "")) warnings.push(`low resolution: ${i.getAttribute("src")} prints at ${Math.round(dpi)} dpi (aim for 200+)`);
  }
  const bg = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c; } return ground; };
  // A photo-led cover darkens toward its bottom so the title over it reads; baked like the fade.
  const scrimmed = i => i.classList.contains("prism-cover__img") && document.body.classList.contains("layout-photo-led");
  for (const i of imgs.filter(i => i.naturalWidth && ((fadeOn && i.classList.contains("fade")) || i.classList.contains("shadow") || scrimmed(i)))) {
    const box = i.getBoundingClientRect(), W = box.width, H = box.height, S = 3;
    const cs = getComputedStyle(i), radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const a = document.createElement("canvas"); a.width = Math.round(W * S); a.height = Math.round(H * S);
    const c = a.getContext("2d"); c.scale(S, S);
    c.beginPath(); c.roundRect(0, 0, W, H, radius); c.clip();
    const ir = i.naturalWidth / i.naturalHeight, br = W / H;
    let sw, sh, sx, sy;
    // The crop follows object-position (the focal point; centred when none is set).
    const [px, py] = cs.objectPosition.split(" ").map(v => v.endsWith("%") ? parseFloat(v) / 100 : 0.5);
    if (ir > br) { sh = i.naturalHeight; sw = sh * br; sx = (i.naturalWidth - sw) * px; sy = 0; }
    else { sw = i.naturalWidth; sh = sw / br; sx = 0; sy = (i.naturalHeight - sh) * py; }
    c.drawImage(i, sx, sy, sw, sh, 0, 0, W, H);
    if (fadeOn && i.classList.contains("fade")) {
      // Same smoothstep ramp as .prism-fade on the site, pointing toward the text in a media row.
      // A landscape card's cover photo sits left of the words, so it fades to the right.
      // A title-area photo sits right of the title, so it fades to the left.
      const media = i.closest(".media"), dir = i.closest(".prism-mast__media") ? "left" : media ? (media.classList.contains("flip") ? "left" : "right") : i.closest(".c57.landscape .cover") ? "right" : "bottom";
      const g = dir === "bottom" ? c.createLinearGradient(0, 0, 0, H) : dir === "right" ? c.createLinearGradient(0, 0, W, 0) : c.createLinearGradient(W, 0, 0, 0);
      const start = dir === "bottom" ? 0.58 : 0.5;
      g.addColorStop(0, "#000"); g.addColorStop(start, "#000");
      for (let k = 1; k <= 10; k++) { const t = k / 10; g.addColorStop(start + (1 - start) * t, `rgba(0,0,0,${1 - t * t * (3 - 2 * t)})`); }
      c.globalCompositeOperation = "destination-in"; c.fillStyle = g; c.fillRect(0, 0, W, H);
    }
    if (scrimmed(i)) {
      // Clear at the top, then darker toward the bottom (scrim.js): the same ramp on every cover, and more under any text a
      // light photo would leave too faint (each piece of text over the photo reaches 4.5:1).
      const [r, gg, b] = scrimColor, s = c.createLinearGradient(0, 0, 0, H);
      const texts = [...document.querySelectorAll(".prism-mast__title *")].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()))
        .map(e => ({ box: e.getBoundingClientRect(), color: getComputedStyle(e).color }));
      const p = window.prismScrim.plan(c, S, box, scrimColor, texts);
      for (const [at, al] of p.stops) s.addColorStop(at, `rgba(${r},${gg},${b},${al})`);
      c.fillStyle = s; c.fillRect(0, 0, W, H);
    }
    // Room for the shadow: it reaches 12px up, 32px sideways and 50px down, so the canvas only grows that far.
    const hasShadow = i.classList.contains("shadow"), T = hasShadow ? 14 : 0, X = hasShadow ? 32 : 0, B = hasShadow ? 52 : 0;
    const f = document.createElement("canvas"); f.width = Math.round((W + 2 * X) * S); f.height = Math.round((H + T + B) * S);
    const d = f.getContext("2d");
    // A faded title-area photo over a gradient wash stays transparent (PNG): a flat ground would show as a block on the wash.
    const mast = i.closest(".prism-mast"), onWash = fadeOn && i.classList.contains("fade") && i.closest(".prism-mast__media") && getComputedStyle(mast).backgroundImage !== "none";
    if (!onWash) { d.fillStyle = bg(i.parentElement); d.fillRect(0, 0, f.width, f.height); }
    if (hasShadow) {
      // Two stacked shadows, a tight one under a wide one: the site's .prism-shadow values.
      for (const [y, blur, alpha] of [[18, 30, 0.13], [2, 4, 0.09]]) {
        d.save(); d.shadowColor = `rgba(8,6,17,${alpha})`; d.shadowBlur = blur * S; d.shadowOffsetY = y * S;
        d.drawImage(a, X * S, T * S); d.restore();
      }
    }
    d.drawImage(a, X * S, T * S);
    // A card's faded cover goes in as PNG: JPEG leaves the fade's tail a few levels off the paper.
    i.src = onWash || (fadeOn && i.classList.contains("fade") && i.closest(".c57 .cover")) ? f.toDataURL("image/png") : f.toDataURL("image/jpeg", 0.9);
    // The cover keeps its frame (it fills the photo area edge to edge); everything else takes the baked canvas's size.
    if (scrimmed(i)) { await i.decode(); continue; }
    Object.assign(i.style, { width: `calc(100% + ${2 * X}px)`, height: "auto", maxWidth: "none", margin: `${-T}px ${-X}px ${-B}px`, borderRadius: "0", objectFit: "fill", aspectRatio: "auto" });
    await i.decode();
  }
  return warnings;
}

// Marks the PDF as built by this kit (Creator field), so verify.py can tell it from a PDF made any other way, and writes its details.
// Appends a standard incremental update: a new Info object, an xref entry and a trailer pointing back to the old one.
const pdfString = v => /^[\x20-\x7e]*$/.test(v) ? `(${v.replace(/[\\()]/g, "\\$&")})` : `<FEFF${[...Buffer.from(v, "utf16le").swap16()].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase()}>`;
function stamp(file, ver) {
  const buf = fs.readFileSync(file), s = buf.toString("latin1");
  const tr = s.slice(s.lastIndexOf("trailer"));
  const size = +/\/Size\s+(\d+)/.exec(tr)[1], root = /\/Root\s+(\d+\s+\d+\s+R)/.exec(tr)[1];
  const prev = +/startxref\s+(\d+)/.exec(s.slice(s.lastIndexOf("startxref")))[1];
  const fields = [["Title", info.title], ["Author", info.author], ["Subject", info.subject], ["Keywords", info.keywords.join(", ")], ["Creator", `Prism ${ver}`], ["PrismBrand", B.id], ["PrismContent", require("./naming.js").contentVersion(md) || ""], ["Producer", "Skia/PDF via prism-kit"]];
  const obj = `\n${size} 0 obj\n<<${fields.filter(([, v]) => v).map(([k, v]) => `/${k} ${pdfString(v)}`).join("\n")}>>\nendobj\n`;
  const at = buf.length + 1, xref = buf.length + Buffer.byteLength(obj, "latin1");
  const tail = `xref\n${size} 1\n${String(at).padStart(10, "0")} 00000 n \ntrailer\n<</Size ${size + 1}\n/Root ${root}\n/Info ${size} 0 R\n/Prev ${prev}>>\nstartxref\n${xref}\n%%EOF\n`;
  fs.appendFileSync(file, obj + tail, "latin1");
}

// The brand's deepest dark, as RGB, for the photo-led scrim (black when the brand has none).
function scrimRgb() { let h = "#000000"; try { h = B.color("prism-color-dark-deep") || h; } catch (e) { } const m = /^#?([0-9a-f]{6})/i.exec(h); return m ? [0, 2, 4].map(k => parseInt(m[1].slice(k, k + 2), 16)) : [0, 0, 0]; }

(async () => {
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files"], ...(process.env.PRISM_CHROMIUM ? { executablePath: process.env.PRISM_CHROMIUM } : {}) });
  // Viewport matches the printed layout width (Letter at 90%, or a trifold at 100%), so images are measured at their real size.
  const page = await browser.newPage({ viewport: { width: panels ? 1056 : 907, height: 1200 } });
  await page.goto("file://" + html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  if (canvasFile) await page.evaluate(M.tag);
  await page.emulateMedia({ media: "print" });
  // Light surfaces only: a dark-themed block keeps its own.
  if (printCopy) await page.addStyleTag({ content: `:root{--prism-color-surface:${surface}}` });
  const missingIcons = await require("./icons.js")(page, here, B);
  // options.sheet.cta_qr: "beside-copy" (sheets, brochures and cards) puts a closing card's code beside all of its copy (eyebrow, heading and text), not just its last line.
  if (B.option("sheet.cta_qr", "") === "beside-copy") await page.evaluate(require("./sheet-checks.js").qrBesideCopy);
  // The photo fade is a brand treatment (options.images.fade); a brand without it shows photos as they are.
  await page.evaluate(require("./focus.js").inPage);
  await page.evaluate(require("./scrim.js").inPage);
  const warnings = await page.evaluate(prepareImages, [panels ? 1 : 0.9, surface, B.option("images.fade", false), scrimRgb()]);
  for (const n of missingIcons) warnings.push(`no Phosphor icon "${n}"`);
  // Logos inside blocks: the on-dark logo on dark grounds.
  warnings.push(...await page.evaluate(require("./inlogo.js").pick));
  // QR codes: print size and contrast (qr.js check).
  warnings.push(...await page.evaluate(require("./qr.js").check, panels ? 1 : 0.9));
  // Brochure panels clip instead of flowing on, so report any panel or column whose content runs past its bottom edge.
  if (panels) warnings.push(...await page.evaluate(card => {
    const out = [];
    document.querySelectorAll(".spread").forEach((sp, si) => sp.querySelectorAll(":scope > .panel:not(:has(> .col)), .panel > .col").forEach(el => {
      const box = el.getBoundingClientRect(), limit = Math.min(box.bottom, sp.getBoundingClientRect().bottom) - parseFloat(getComputedStyle(el).paddingBottom);
      // Pinned blocks (a card's logo or postage box) sit in the margin on purpose, so they don't count.
      const end = Math.max(...[...el.children].filter(c => getComputedStyle(c).position !== "absolute").map(c => c.getBoundingClientRect().bottom));
      const panels = [...sp.querySelectorAll(":scope > .panel")], p = el.closest(".panel");
      // A card's closing band is pinned over the foot of the side: everything else, pinned blocks too, must end 12 pt above it.
      const band = card && p.querySelector(":scope > .cta-card.bleed-band");
      if (band) {
        const top = band.getBoundingClientRect().top - 16, over = Math.max(...[...el.children].filter(c => c !== band).map(c => c.getBoundingClientRect().bottom)) - top;
        if (over > 2) { out.push(`5x7 ${sp.className.match(/side-(\w+)/)[1]}${el.classList.contains("col") ? ` column ${[...p.querySelectorAll(":scope > .col")].indexOf(el) + 1}` : ""}: content runs ${(over / 96).toFixed(2)} in into the closing band; cut words or an image`); return; }
      }
      if (end > limit + 2) {
        if (card) { out.push(`5x7 ${sp.className.match(/side-(\w+)/)[1]}${el.classList.contains("col") ? ` column ${[...p.querySelectorAll(":scope > .col")].indexOf(el) + 1}` : ""}: content runs ${((end - limit) / 96).toFixed(2)} in past the bottom edge; cut words or an image`); return; }
        const where = `page ${si + 1}, panel ${panels.indexOf(p) + 1}${el.classList.contains("col") ? ` column ${[...p.querySelectorAll(":scope > .col")].indexOf(el) + 1}` : ""}`;
        out.push(`brochure ${where}: content runs ${((end - limit) / 96).toFixed(2)} in past the panel bottom; cut words or an image`);
      }
    }));
    return out;
  }, card));
  // `fill: page`: a sheet that fits one page shares its spare height evenly above each section and the closing card.
  // The printable height is Letter less the bottom margin, over the 90% print scale, less a rounding allowance.
  if (!panels) warnings.push(...await page.evaluate(() => {
    if (!document.body.classList.contains("fill-page")) return [];
    const target = (11 - 0.85 - 0.03) * 96 / 0.9, gaps = [...document.querySelectorAll("main.prism-sheet > h2, main.prism-sheet > .cta-card")];
    // The content's own height (the page's scroll height is never less than the window).
    const height = () => Math.max(...[...document.body.children].map(e => e.getBoundingClientRect().bottom + parseFloat(getComputedStyle(e).marginBottom || 0))) + window.scrollY;
    if (height() > target + 1) return ["fill: page left as it is: the sheet runs past one page"];
    if (!gaps.length) return ["fill: page has nothing to space out (no ## sections or closing card)"];
    // Two passes: a margin that collapses into the block above adds a little less than asked the first time.
    for (let k = 0; k < 2; k++) {
      const spare = target - height(); if (spare < 1) break;
      for (const g of gaps) g.style.marginTop = `${parseFloat(getComputedStyle(g).marginTop) + spare / gaps.length}px`;
    }
    return [];
  }));
  // options.sheet.checks: one-word last lines (the title first; sheets, brochures and cards), and the same format used again
  // and again (sheets and brochures: a card has room for too few blocks to vary).
  const checks = B.option("sheet.checks", []);
  if (checks.includes("orphans")) warnings.push(...await page.evaluate(require("./sheet-checks.js").orphans));
  if (!card && checks.includes("variety")) warnings.push(...await page.evaluate(require("./sheet-checks.js").variety));
  for (const w of warnings) console.warn("[sheet] " + w);
  // The live canvas: blocks tagged and, for a sheet, an anchor per box so the PDF records where each one landed.
  const canvasInfo = canvasFile ? await page.evaluate(M.anchor, { scale: panels ? 1 : 0.9, paged: !panels, media: "print" }) : null;
  // Sheets print at 90% (every size in prism-sheet.css was tuned at that scale); brochures print at true size.
  const print = () => page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true, scale: panels ? 1 : 0.9 });
  const count = buf => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  // A one-page sheet carries no page number ("1 / 1" says nothing), so it prints again without one.
  if (count(await print()) === 1 && !panels) {
    await page.addStyleTag({ content: "@page{@bottom-right{content:none}}" });
    await print();
  }
  if (canvasFile) await M.write(page, canvasFile, { ...canvasInfo, format, pages: count(fs.readFileSync(pdf)), warnings });
  await browser.close();
  if (!args.includes("--html")) fs.unlinkSync(html);
  // Whole-line text runs, so copy, search and screen readers get words rather than letters; skipped with a note if pikepdf is missing.
  // It also writes the language and the XMP copy of the details, which screen readers and search read.
  const ver = fs.readFileSync(path.join(here, "VERSION"), "utf8").trim();
  try { execFileSync("python3", [path.join(here, "tidy_pdf.py"), pdf, JSON.stringify({ ...info, creator: `Prism ${ver}` })], { stdio: ["ignore", "ignore", "pipe"] }); }
  catch (e) { console.warn("[sheet] text left letter by letter and no language set (pikepdf missing): run `run.sh setup sheet`, then rebuild"); }
  stamp(pdf, ver);
  // Page count from the PDF itself, so no PDF tools are needed to check fit.
  const pages = count(fs.readFileSync(pdf));
  console.log(`wrote ${pdf} (${pages} page${pages === 1 ? "" : "s"}${printCopy ? ", print copy on white" : ""})`);
})();

// The live design canvas (Prism Studio): the page exactly as the kit prints or captures it, with each top-level block of the
// format file tagged with the id its design-mode board gives it (b00, b01 ... by position, as build-wire.js numbers them),
// so a designer edits the real page while every change still goes back through the board's read-back (wire-diff).
//
// How a build makes one (build-sheet.js and build-social.js, `--canvas <file.html>`):
//   1. chunks(md) lists the body's blocks the way the board does, with each frame's inner blocks as items (b03.0, b03.1).
//   2. prism-marks.lua runs first and last in pandoc: first it tags each block (a fenced div gets data-pb / data-pi; any other
//      block is wrapped), last it turns each wrapper into a pair of HTML comments. Comments change nothing a stylesheet or
//      the kit's own filters can see, so the page lays out exactly as it does without them.
//   3. tag() runs in the page as soon as it loads, before the kit's own in-page steps move anything (a closing card's copy
//      beside its QR code, a brand's ornaments): comment pairs become data-pb / data-pi attributes, which travel with their
//      elements. anchor() runs last, just before printing: page geometry, and (sheets) an anchor id with a hidden link for
//      every block-level box, so Chromium writes a named destination per box into the PDF: its page and its offset on that
//      page, which is how Studio draws the page breaks where the PDF has them.
//   4. write() saves the page's DOM as it stands (baked photos, focal crops, icons, QR codes, fill-page spacing included),
//      with the page's geometry in a <meta name="prism-canvas">.
// Without --canvas nothing here runs, and every build is byte for byte what it was.
const fs = require("fs"), os = require("os"), path = require("path");

// The body's blocks as the board numbers them: front matter off, a carousel's outer fence set aside, then layouts.js's split.
// A fenced div also lists its inner blocks as items, numbered as a frame's are on the board (notes and captions skipped).
function chunks(md) {
  const src = fs.readFileSync(md, "utf8").replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  let body = fm ? src.slice(fm[0].length) : src, carousel = false;
  const m = /^(:{5,})\s*\{[^}]*\.carousel[^}]*\}\s*$/m.exec(body);
  if (m) {
    const close = new RegExp("^" + m[1] + "\\s*$", "m"), rest = body.slice(m.index + m[0].length), c = close.exec(rest);
    if (c) { carousel = true; body = body.slice(0, m.index) + rest.slice(0, c.index) + rest.slice(c.index + c[0].length); }
  }
  const split = require("./layouts.js").blocks;
  return { carousel, blocks: split(body).map((b, i) => {
    const id = `b${String(i).padStart(2, "0")}`, out = { id, md: b };
    if (/^:{3,}\s*\S/.test(b)) {
      const lines = b.split("\n"), inner = lines.slice(1, /^:{3,}\s*$/.test(lines[lines.length - 1]) ? -1 : undefined).join("\n");
      let n = 0;
      out.items = split(inner).map(p => ({ id: /^:{3,}\s*\{?\s*\.?(notes|caption)\b/.test(p) ? null : `${id}.${n++}`, md: p }));
    }
    return out;
  }) };
}

// pandoc's side: the chunk list as a file for prism-marks.lua, and the filter arguments that go first and last.
function pandocArgs(md, kitDir) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prism-marks-")), "chunks.json");
  fs.writeFileSync(file, JSON.stringify(chunks(md)));
  const filter = path.join(kitDir, "prism-marks.lua");
  return { file, env: { PRISM_MARKS: file }, first: ["--lua-filter", filter], last: ["--lua-filter", filter], done: () => fs.rmSync(path.dirname(file), { recursive: true, force: true }) };
}

// In the page, first of all: each block tagged from its comments.
function tag() {
  const set = (el, attr, id) => { const was = el.getAttribute(attr); el.setAttribute(attr, was ? `${was} ${id}` : id); };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
  const comments = [];
  for (let n; (n = walker.nextNode());) comments.push(n);
  for (const c of comments) {
    const m = /^(pb|pi):(\S+)$/.exec(c.data.trim());
    if (!m || !c.parentNode) continue;
    const attr = m[1] === "pb" ? "data-pb" : "data-pi", end = `/${m[1]}:${m[2]}`;
    for (let s = c.nextSibling; s && !(s.nodeType === 8 && s.data.trim() === end); s = s.nextSibling) if (s.nodeType === 1) set(s, attr, m[2].replace(/,/g, " "));
  }
  for (const c of comments) if (/^\/?p[bi]:/.test(c.data.trim())) c.remove();
  // A block two chunks share carries both ids (written b03,b04 by the filter).
  document.querySelectorAll("[data-pb*=','],[data-pi*=',']").forEach(el => { for (const a of ["data-pb", "data-pi"]) if (el.hasAttribute(a)) el.setAttribute(a, el.getAttribute(a).replace(/,/g, " ")); });
  return document.querySelectorAll("[data-pb]").length;
}

// In the page, last of all: the page's geometry and, for a paged format, the anchors for the PDF's named destinations.
// `opts.scale` is the print scale (a sheet prints at 90%); `opts.paged` says whether it prints as pages.
function anchor(opts) {
  const info = { scale: opts.scale || 1, width: window.innerWidth, paged: !!opts.paged, media: opts.media || "screen", anchors: 0 };
  if (!opts.paged) return info;
  // A probe resolves any length the page's styles use (var() included) to CSS pixels.
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;width:0";
  document.body.append(probe);
  const px = v => { probe.style.height = "0"; probe.style.height = String(v || "0").trim(); return probe.getBoundingClientRect().height; };
  const tokens = s => { const out = []; let depth = 0, cur = ""; for (const ch of String(s || "").trim()) { if (ch === "(") depth++; if (ch === ")") depth--; if (/\s/.test(ch) && !depth) { if (cur) out.push(cur); cur = ""; } else cur += ch; } if (cur) out.push(cur); return out; };
  const SIZES = { letter: ["8.5in", "11in"], legal: ["8.5in", "14in"], a4: ["210mm", "297mm"], a5: ["148mm", "210mm"], a3: ["297mm", "420mm"] };
  const page = { size: null, top: 0, bottom: 0, firstTop: null, footer: null };
  const visit = rules => {
    for (const r of rules) {
      if (r.cssRules && !(r instanceof CSSPageRule)) { if (!r.media || matchMedia(r.media.mediaText).matches || /print/.test(r.media.mediaText)) visit(r.cssRules); continue; }
      if (!(r instanceof CSSPageRule)) continue;
      const first = /:first/.test(r.selectorText), st = r.style;
      const size = st.getPropertyValue("size");
      if (size && !first) { const t = tokens(size.toLowerCase()), named = SIZES[t[0]]; const wh = named ? named : t.length >= 2 ? t : null; if (wh) page.size = (t.includes("landscape") ? [wh[1], wh[0]] : wh).map(px); }
      const m = st.getPropertyValue("margin");
      if (m) { const t = tokens(m), top = t[0], bottom = t.length > 2 ? t[2] : t[0]; if (first) page.firstTop = px(top); else { page.top = px(top); page.bottom = px(bottom); } }
      if (st.getPropertyValue("margin-top")) { if (first) page.firstTop = px(st.getPropertyValue("margin-top")); else page.top = px(st.getPropertyValue("margin-top")); }
      if (st.getPropertyValue("margin-bottom") && !first) page.bottom = px(st.getPropertyValue("margin-bottom"));
      for (const mr of r.cssRules || []) if (mr.name === "bottom-left") { const c = mr.style.getPropertyValue("content"); page.footer = !c || c === "none" ? null : c.replace(/^"|"$/g, "").replace(/\\"/g, '"'); }
    }
  };
  for (const sh of document.styleSheets) { try { visit(sh.cssRules); } catch (e) { /* a sheet it may not read */ } }
  // Without margin boxes in the CSSOM, the footer is read from the page's own @page rules.
  if (page.footer == null) for (const s of document.querySelectorAll("style")) { const all = [...s.textContent.matchAll(/@bottom-left\s*\{[^}]*content:\s*("(?:[^"\\]|\\.)*"|none)/g)]; if (all.length) { const v = all[all.length - 1][1]; page.footer = v === "none" ? null : v.slice(1, -1); } }
  probe.remove();
  // Paper and margins are in print points; the page lays out 1/scale wider, so they are kept here in layout pixels.
  const k = 1 / info.scale;
  info.page = { width: page.size ? page.size[0] * k : null, height: page.size ? page.size[1] * k : null, top: page.top * k, bottom: page.bottom * k, firstTop: (page.firstTop == null ? page.top : page.firstTop) * k, footer: page.footer };
  // One anchor per block-level box, so every page's first box (a block, a list item, a line of a table) has a position.
  const boxes = [...document.body.querySelectorAll("*")].filter(el => {
    if (el.closest("svg,head,script,style") || el.closest("[data-prism-anchors]")) return false;
    const d = getComputedStyle(el).display;
    return /^(block|list-item|table|table-row|flex|grid|flow-root)$/.test(d) && el.getBoundingClientRect().height > 0;
  }).slice(0, 4000);
  const links = document.createElement("div");
  links.setAttribute("data-prism-anchors", "");
  links.setAttribute("aria-hidden", "true");
  links.style.cssText = "position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
  let n = 0;
  for (const el of boxes) {
    if (!el.id) el.id = `prism-pg-${n++}`;
    const a = document.createElement("a");
    a.href = "#" + el.id;
    a.textContent = ".";
    links.append(a);
  }
  document.body.append(links);
  info.anchors = boxes.length;
  return info;
}

// The page's DOM as it stands, the anchor links taken out, with its geometry. Written next to the preview Studio shows.
async function write(page, file, info) {
  const html = await page.evaluate(meta => {
    const links = document.querySelector("[data-prism-anchors]");
    const kept = links ? links.parentNode : null, next = links ? links.nextSibling : null;
    if (links) links.remove();
    const m = document.createElement("meta");
    m.name = "prism-canvas";
    m.content = JSON.stringify(meta);
    document.head.append(m);
    const out = "<!doctype html>\n" + document.documentElement.outerHTML;
    m.remove();
    if (links) kept.insertBefore(links, next);
    return out;
  }, info);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

// `--canvas <file>` from a builder's arguments (null when it isn't asked for).
function option(args) {
  const i = args.indexOf("--canvas");
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? path.resolve(args[i + 1]) : null;
}

module.exports = { chunks, pandocArgs, tag, anchor, write, option };

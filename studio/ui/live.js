// The live design canvas: design mode on the real page. The kit writes the page exactly as it builds it (`--canvas`, its
// marks.js): the brand's own stylesheets, fonts, photos as baked, charts, icons and QR codes, with each block of the format
// file tagged with its board id (data-pb, and data-pi for a frame's items). Studio shows that page with its print rules
// on, laid out on paper pages where the PDF breaks them, and edits go to the design-mode board underneath, whose
// read-back (wire-diff) writes them to the format file. This module draws and paginates the page and maps it to the board.

// Formats with a live canvas: the page formats (sheet, brochure, 5x7 card) and posts (social, stories, carousel, headers).
export const hasLive = kind => kind === "sheet" || kind === "social";

const GAP = 56; // desk between paper pages, in the page's layout pixels

// The page as markup with nothing that could run: no script, frame or object elements, no on* handlers, no javascript: links.
export function clean(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,link,meta,base").forEach(e => e.remove());
  doc.querySelectorAll("*").forEach(e => {
    for (const a of [...e.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src|xlink:href|action|formaction)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) e.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}

const attrText = list => (list || []).filter(([n]) => /^(class|lang|dir|style|data-[\w-]+)$/i.test(n))
  .map(([n, v]) => ` ${n}="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("");

// Studio's own touches on the page: the desk, paper pages, spread and post spacing, and the selection marks. None of it
// changes how the page lays out (outlines and shadows only), so what is edited is what prints.
const LIVE_CSS = `
html{background:transparent !important;min-height:100%}
html[data-studio-live=print] body{background:transparent !important;margin:0 !important;box-shadow:none !important}
body.prism-social{background:transparent !important}
[data-studio-papers]{position:absolute;left:0;top:0;width:100%;z-index:-1;pointer-events:none}
[data-studio-paper]{position:absolute;left:0;width:100%;background:var(--prism-color-surface,#fff);box-shadow:0 1px 2px rgba(20,24,40,.10),0 14px 34px -14px rgba(20,24,40,.28)}
[data-studio-foot]{position:absolute;white-space:nowrap;font-family:var(--prism-font-mono,ui-monospace,monospace);font-weight:500;line-height:1;letter-spacing:.08em;color:var(--prism-color-text-faint,#999)}
html[data-studio-live=print] .spread{margin:0 auto 56px !important;box-shadow:0 1px 2px rgba(20,24,40,.10),0 14px 34px -14px rgba(20,24,40,.28) !important}
html[data-studio-live=print] body.brochure,html[data-studio-live=print] body:has(.spread){padding:48px 0 0 !important}
[data-studio-ov]{position:absolute;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none}
[data-studio-ov] .pin{position:absolute;min-width:22px;height:22px;padding:0 6px;box-sizing:border-box;border-radius:11px 11px 11px 3px;background:#3b6fd8;color:#fff;font:600 11px/22px system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(20,30,60,.3)}
[data-studio-ov] .lock{position:fixed;inset:0;background:rgba(240,242,247,.35);cursor:progress;pointer-events:auto}
`;

// The frame's document: the page's own styles in order, then Studio's, then the editing marks design mode passes in.
export function srcdoc(cv, editCss = "") {
  const media = (cv.meta && cv.meta.media) || "screen";
  return `<!doctype html><html${attrText(cv.htmlAttrs)} data-studio-live="${media}"><head><meta charset="utf-8"><style>${String(cv.css).replace(/<\/style/gi, "<\\/style")}</style><style>${LIVE_CSS}${editCss}</style></head><body${attrText(cv.bodyAttrs)}>${clean(cv.html)}</body></html>`;
}

// A page laid out for print: its print rules apply and its screen-only rules (a preview's desk and shadow) don't.
export function applyMedia(doc, media) {
  if (media !== "print") return;
  const visit = rules => {
    for (const r of [...rules]) {
      if (r.media && r.cssRules && r.constructor.name === "CSSMediaRule") {
        const t = r.media.mediaText.toLowerCase();
        if (/\bprint\b/.test(t) && !/\bnot\b/.test(t)) r.media.mediaText = "all";
        else if (/\bscreen\b/.test(t) && !/\bnot\b/.test(t)) r.media.mediaText = "not all";
        else visit(r.cssRules);
      } else if (r.cssRules) visit(r.cssRules);
    }
  };
  for (const sh of doc.styleSheets) { try { visit(sh.cssRules); } catch { /* a sheet it may not read */ } }
}

// Fonts and pictures in, so every measurement is of the page as it will look.
export async function settle(doc) {
  try { await doc.fonts.ready; } catch { /* no font loading */ }
  await Promise.all([...doc.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 4000); })));
}

// The title, eyebrow and subtitle come from the front matter, not a block: they are tagged as the board's meta blocks.
const META = { "meta.title": ".prism-mast h1", "meta.eyebrow": ".prism-mast .eyebrow", "meta.subtitle": ".prism-mast .prism-lede" };
export function tagMeta(doc) {
  for (const [id, sel] of Object.entries(META)) { const el = doc.querySelector(sel); if (el && !el.hasAttribute("data-pb")) el.setAttribute("data-pb", id); }
}

export const blockEls = (doc, id) => doc ? [...doc.querySelectorAll(`[data-pb~="${id}"]`)] : [];
export const idOf = el => (el.getAttribute("data-pb") || "").split(" ")[0];

// A block's items on the page, in the board's order: a frame's are tagged by the kit (data-pi); otherwise a list's items,
// or the block's own children, or its figures, when there are as many as the board has items. Else none.
export function itemEls(doc, blockId, itemIds, frame) {
  if (!itemIds.length) return [];
  if (frame) return itemIds.map(i => doc.querySelector(`[data-pi~="${i}"]`));
  const root = blockEls(doc, blockId)[0];
  if (!root) return [];
  const n = itemIds.length;
  const list = root.matches("ul,ol") ? root : root.querySelector("ul,ol");
  if (list) { const lis = [...list.children].filter(c => c.tagName === "LI"); if (lis.length === n) return lis; }
  const kids = [...root.children].filter(c => !c.matches("[data-studio-pgsp],.prism-inlogo,script,style"));
  if (kids.length === n) return kids;
  const figs = [...root.querySelectorAll("figure")];
  return figs.length === n ? figs : [];
}

// ---- pages ------------------------------------------------------------------------------------------------------------
const topOf = el => el.getBoundingClientRect().top;
const marginTop = el => parseFloat(el.ownerDocument.defaultView.getComputedStyle(el).marginTop) || 0;

// Moves a box down by its top margin; remembered so the page can be put back exactly (clearPages).
function push(el, by) {
  if (!el.hasAttribute("data-studio-pgmt")) el.setAttribute("data-studio-pgmt", el.style.getPropertyValue("margin-top") || "");
  el.style.setProperty("margin-top", `${Math.max(0, marginTop(el) + by)}px`, "important");
}
// A box in a grid or a row of flex items moves with the rest of its row; a table row gets a spacer row above it.
function shift(el, by) {
  const win = el.ownerDocument.defaultView, parent = el.parentElement;
  if (el.tagName === "TR") {
    let sp = el.previousElementSibling;
    if (!sp || !sp.hasAttribute("data-studio-pgsp")) { sp = el.ownerDocument.createElement("tr"); sp.setAttribute("data-studio-pgsp", ""); sp.innerHTML = `<td colspan="99" style="padding:0;border:0;height:0"></td>`; el.before(sp); }
    const td = sp.firstElementChild; td.style.height = `${Math.max(0, (parseFloat(td.style.height) || 0) + by)}px`;
    return;
  }
  const d = parent ? win.getComputedStyle(parent) : null;
  const row = d && (/grid/.test(d.display) || (/flex/.test(d.display) && !/column/.test(d.flexDirection)));
  if (row) { const t = topOf(el); for (const s of parent.children) if (Math.abs(topOf(s) - t) < 1.5) push(s, by); }
  else push(el, by);
}
// Moves `el` so its top sits at `y` (a few passes: margins can collapse into their neighbours).
function moveTo(el, y, sp) {
  for (let k = 0; k < 4; k++) {
    const d = y - topOf(el);
    if (Math.abs(d) < 0.5) return;
    if (sp) sp.style.height = `${Math.max(0, (parseFloat(sp.style.height) || 0) + d)}px`;
    else shift(el, d);
  }
}

// Inside a paragraph or list item that runs over a page break: a block-level gap where the next page's first line starts,
// so the lines after it move down the way the printed page carries them over. Returns the gap, or null.
function splitText(doc, y, x) {
  const r = doc.caretRangeFromPoint(x, y + 2);
  if (!r || r.startContainer.nodeType !== 3) return null;
  const block = r.startContainer.parentElement.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,td,th,dd,dt,div");
  if (!block) return null;
  const walker = doc.createTreeWalker(block, 4), rng = doc.createRange();
  for (let n; (n = walker.nextNode());) {
    for (let i = 0; i < n.data.length; i++) {
      if (/\s/.test(n.data[i])) continue;
      rng.setStart(n, i); rng.setEnd(n, i + 1);
      const b = rng.getBoundingClientRect();
      if (b.height && b.top >= y - 3) {
        const after = i ? n.splitText(i) : n;
        const sp = doc.createElement("span");
        sp.setAttribute("data-studio-pgsp", "");
        sp.style.cssText = "display:block;height:0";
        after.parentNode.insertBefore(sp, after);
        return sp;
      }
    }
  }
  return null;
}

// Takes every page-layout touch back out, leaving the page exactly as it was loaded.
export function clearPages(doc) {
  if (!doc) return;
  doc.querySelectorAll("[data-studio-pgsp]").forEach(e => { const p = e.parentNode; e.remove(); if (p) p.normalize(); });
  doc.querySelectorAll("[data-studio-pgmt]").forEach(e => { const v = e.getAttribute("data-studio-pgmt"); e.removeAttribute("data-studio-pgmt"); if (v) e.style.setProperty("margin-top", v); else e.style.removeProperty("margin-top"); if (!e.getAttribute("style")) e.removeAttribute("style"); });
  doc.querySelectorAll("[data-studio-papers]").forEach(e => e.remove());
}

// The sheets of paper behind the page, with the footer line and page numbers the PDF prints in each bottom margin.
function papers(doc, meta, n) {
  const P = meta.page, k = 96 / meta.scale, wrap = doc.createElement("div");
  wrap.setAttribute("data-studio-papers", "");
  for (let i = 0; i < n; i++) {
    const p = doc.createElement("div");
    p.setAttribute("data-studio-paper", String(i + 1));
    p.style.cssText = `top:${i * (P.height + GAP)}px;height:${P.height}px`;
    // The margin boxes: 7.5 pt mono, .3 in below the bottom margin's top edge, .75 in in from each side (prism-sheet.css).
    const foot = (text, side) => { const f = doc.createElement("div"); f.setAttribute("data-studio-foot", side); f.textContent = text; f.style.cssText = `top:${P.height - P.bottom + 0.3 * k}px;${side}:${0.75 * k}px;font-size:${7.5 / meta.scale}pt`; p.append(f); };
    if (P.footer) foot(P.footer, "left");
    if (n > 1) foot(`${i + 1} / ${n}`, "right");
    wrap.append(p);
  }
  doc.documentElement.append(wrap);
  return n * P.height + (n - 1) * GAP;
}

// The page on paper where the PDF breaks it. `dests` holds where every anchored box landed ({ id: [page, offset] }, from
// the PDF); the first box on each page (its smallest offset) says where that page starts. A box that starts a page moves
// down to the top of the next sheet; a paragraph carried over gets its gap at the line the page starts with.
// Returns { pages, height, splits: [{ block, page }] }.
export function paginate(doc, meta, dests) {
  clearPages(doc);
  const P = meta.page, n = Math.max(1, meta.pages || 1), starts = [];
  const flow = el => { const s = doc.defaultView.getComputedStyle(el); return s.position !== "absolute" && s.position !== "fixed" && el.getBoundingClientRect().height > 0; };
  for (const [id, [page, off]] of Object.entries(dests || {})) {
    if (page < 1 || page >= n) continue;
    const el = doc.getElementById(id);
    if (!el || !flow(el)) continue;
    const cur = starts[page];
    if (!cur || off < cur.off - 0.5 || (Math.abs(off - cur.off) <= 0.5 && (cur.el.compareDocumentPosition(el) & 2))) starts[page] = { el, off };
  }
  const splits = [];
  for (let k = 1; k < n; k++) {
    const s = starts[k];
    if (!s) continue;
    const y = k * (P.height + GAP) + P.top + s.off;
    if (s.off < 1) { moveTo(s.el, y); continue; }
    // The page starts inside whatever comes before this box: a paragraph or list carried over.
    const at = topOf(s.el) - s.off, sp = splitText(doc, at, s.el.getBoundingClientRect().left + 2);
    if (sp) {
      moveTo(s.el, y, sp);
      const b = sp.closest("[data-pb]");
      if (b) splits.push({ block: idOf(b), page: k });
    } else moveTo(s.el, y);
  }
  return { pages: n, height: papers(doc, meta, n), splits };
}

// Without the PDF's breaks (an edit not saved yet, or a page built before anchors): whole boxes onto the next sheet when they
// would cross its bottom margin, a heading kept with what follows it. Close to the real thing until the next build.
export function estimate(doc, meta) {
  clearPages(doc);
  const P = meta.page, main = doc.querySelector("main.prism-sheet, .prism-main") || doc.body;
  const boxes = [...doc.body.children, ...(main !== doc.body ? [...main.children] : [])].filter(el => el !== main && !el.matches("script,style,[data-studio-papers],[data-studio-ov]") && el.getBoundingClientRect().height > 0);
  boxes.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
  let page = 0;
  for (let i = 0; i < boxes.length; i++) {
    const el = boxes[i], r = el.getBoundingClientRect();
    const pageTop = page * (P.height + GAP) + (page ? P.top : P.firstTop), limit = page * (P.height + GAP) + P.height - P.bottom;
    if (r.bottom <= limit + 1 || r.top <= pageTop + 1 || r.height > P.height - P.top - P.bottom) continue;
    const prev = boxes[i - 1], start = prev && /^H[1-4]$/.test(prev.tagName) && prev.getBoundingClientRect().top > pageTop + 1 ? prev : el;
    page++;
    moveTo(start, page * (P.height + GAP) + P.top);
  }
  const h = doc.documentElement.scrollHeight;
  const n = Math.max(page + 1, Math.ceil((h + GAP) / (P.height + GAP)));
  return { pages: n, height: papers(doc, meta, n), splits: [], estimated: true };
}

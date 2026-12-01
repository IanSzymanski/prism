// Design mode in Studio: each format on a canvas, with Layers on the left (grouped into sections) and the design panel on
// the right, and the real built file beside it (Split) or alone (Preview). Sheets, brochures, cards and posts are edited
// on the real page (live.js): the page exactly as the kit builds it, on paper pages where the PDF breaks them. Other
// formats, and any format while its page is first being built, show the design-mode board in the brand's type and colour.
// Either way the board is the model: every edit on the page is made on the board too, and saves through the kit's
// read-back: moves and removals into the format file, wording into the approved words and every format that carries it,
// and the page rebuilds. Click selects, double-click retypes, drag (on the canvas or in Layers) reorders, and a heading
// carries its section with it. Undo steps back through each save, and Checks flags layout problems as a preflight does.
import { pfile } from "./util.js";
import { openPdf, closePdf, paginate, renderPages, locate, rectOf, destinations } from "./pdfview.js";
import { hasLive, clean, srcdoc, applyMedia, settle, tagMeta, blockEls, idOf, itemEls, paginate as pageUp, estimate, clearPages } from "./live.js";
import { applyToElement } from "./transfer.js";

const EDIT_CSS = `
[data-wire-root]{margin:0 auto}
.wlayout{display:none !important}
[data-block],[data-item]{cursor:pointer}
[data-block]:hover{outline:1px solid rgba(59,75,216,.45);outline-offset:4px}
[data-studio-sel]{outline:2px solid #3b4bd8 !important;outline-offset:4px}
[data-studio-sec]{outline:1px dashed #3b4bd8 !important;outline-offset:4px}
[data-studio-drop=before]{box-shadow:0 -4px 0 #3b4bd8 !important}
[data-studio-drop=after]{box-shadow:0 4px 0 #3b4bd8 !important}
[data-studio-dragging]{opacity:.35}
[contenteditable=true]{outline:2px solid #2a9d6f !important;outline-offset:2px;cursor:text;background:rgba(42,157,111,.06)}
[data-image]{cursor:pointer}
[data-image]>img[data-studio-photo]{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit}
[data-studio-has-photo]>span{display:none}
[data-studio-imgsel]{outline:2px solid #3b4bd8 !important;outline-offset:3px}
[data-studio-flag]{box-shadow:0 0 0 2px #c47512 !important}
[data-studio-break]{position:relative}
[data-studio-break]::before{content:"Page " attr(data-studio-break) " starts here";position:absolute;left:-36px;right:-36px;top:-15px;border-top:2px dashed #d08a1e;padding-top:3px;font:600 9.5px/1 system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#a0610a;text-align:right;pointer-events:none;z-index:4}
[data-studio-split]{box-shadow:inset 0 -3px 0 rgba(208,138,30,.55)}
html,body{overflow:hidden}
[data-studio-pin]{position:relative}
[data-studio-pin]::after{content:attr(data-studio-pin);position:absolute;top:-8px;right:-34px;min-width:22px;height:22px;padding:0 6px;box-sizing:border-box;border-radius:11px 11px 11px 3px;background:#3b6fd8;color:#fff;font:600 11px/22px system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(20,30,60,.3);z-index:6;pointer-events:none}
`;
// The real page's own marks: outlines and shadows only, so nothing an editor sees there moves the layout.
const LIVE_EDIT_CSS = `
:root{color-scheme:light}
html,body{overflow:hidden}
[data-pb]{cursor:default}
[data-pb]:hover{outline:1px solid rgba(59,75,216,.45);outline-offset:4px}
[data-studio-item]:hover{outline:1px dashed rgba(59,75,216,.5);outline-offset:2px}
[data-studio-sel]{outline:2px solid #3b4bd8 !important;outline-offset:4px}
[data-studio-sec]{outline:1px dashed #3b4bd8 !important;outline-offset:4px}
[data-studio-drop=before]{box-shadow:0 -4px 0 #3b4bd8 !important}
[data-studio-drop=after]{box-shadow:0 4px 0 #3b4bd8 !important}
[data-studio-dragging]{opacity:.35}
[contenteditable=true]{outline:2px solid #2a9d6f !important;outline-offset:2px;cursor:text;background:rgba(42,157,111,.06)}
[data-studio-imgsel]{outline:2px solid #3b4bd8 !important;outline-offset:3px}
[data-studio-flag]{box-shadow:0 0 0 3px #c47512 !important}
`;
const TEXT_SEL = "p,li,td,th,.wh,.wx,.wmeta-t,.wmeta-e,.wmeta-s,[data-url],.wbtn,figcaption,blockquote";
// What can be retyped on the real page: the nearest of these around a double-click.
const LIVE_TEXT = "p,li,h1,h2,h3,h4,h5,h6,td,th,figcaption,dt,dd,blockquote,.eyebrow,.cite,.note,a";
const STUDIO_ATTRS = ["data-studio-pin", "data-studio-ground", "data-studio-hero", "data-studio-sheet", "data-studio-break", "data-studio-split", "data-studio-kind", "data-studio-sel", "data-studio-sec", "data-studio-drop", "data-studio-dragging", "data-studio-has-photo", "data-studio-imgsel", "data-studio-chart", "data-studio-qr", "data-studio-flag", "contenteditable", "draggable", "spellcheck"];
const PAGE = { sheet: "Letter · 8.5 × 11 in", brochure: "Letter trifold · 11 × 8.5 in, two sides", "5x7": "Card · 5 × 7 in", deck: "Slides · 16:9", carousel: "Carousel panels", social: "Social posts", stories: "Stories · 9:16", story: "Stories · 9:16", email: "Email header images", "html-email": "Email · 600 px wide", blog: "Blog post", web: "Website page", illustration: "Website illustration" };
const LAYOUT_ART = {
  standard: '<rect x="4" y="4" width="40" height="9" rx="1.5"/><rect x="4" y="17" width="40" height="3" rx="1"/><rect x="4" y="23" width="34" height="3" rx="1"/><rect x="4" y="29" width="38" height="3" rx="1"/><rect x="4" y="35" width="28" height="3" rx="1"/>',
  "photo-led": '<rect x="4" y="4" width="40" height="17" rx="1.5" class="a"/><rect x="8" y="12" width="22" height="4" rx="1" class="w"/><rect x="4" y="25" width="40" height="3" rx="1"/><rect x="4" y="31" width="34" height="3" rx="1"/><rect x="4" y="37" width="30" height="3" rx="1"/>',
  "stat-first": '<rect x="4" y="4" width="20" height="12" rx="1.5" class="a"/><rect x="4" y="19" width="32" height="4" rx="1"/><rect x="4" y="27" width="40" height="3" rx="1"/><rect x="4" y="33" width="36" height="3" rx="1"/><rect x="4" y="39" width="26" height="2" rx="1"/>',
  sidebar: '<rect x="4" y="4" width="26" height="6" rx="1.5"/><rect x="4" y="14" width="26" height="3" rx="1"/><rect x="4" y="20" width="24" height="3" rx="1"/><rect x="4" y="26" width="26" height="3" rx="1"/><rect x="33" y="4" width="11" height="38" rx="1.5" class="a"/>',
};


const clip = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const cut = s.slice(0, n); return cut.slice(0, Math.max(cut.lastIndexOf(" "), n * 0.6)).replace(/[,.;:\s]+$/, "") + "…"; };

// What a block is, in a designer's words, and its icon.
function kindOf(el) {
  const id = el.getAttribute("data-block") || "";
  if (id.startsWith("meta.")) return { name: { title: "Title", eyebrow: "Eyebrow", subtitle: "Subtitle" }[id.slice(5)] || "Title", icon: "text-t", locked: true };
  if (el.hasAttribute("data-item")) return { name: "Item", icon: "rows" };
  const tagEl = el.querySelector(":scope > [data-wire-tag], :scope > .wfi > [data-wire-tag]");
  const t = (tagEl ? tagEl.dataset.studioOrig || tagEl.textContent : "").toLowerCase();
  if (el.classList.contains("wf")) { const k = t.split("·").pop().trim() || "frame"; return { name: k.charAt(0).toUpperCase() + k.slice(1), icon: "frame-corners", frame: true }; }
  if (/stats/.test(t)) return { name: "Stats", icon: "chart-bar" };
  if (/feature/.test(t)) return { name: "Feature cards", icon: "squares-four" };
  if (/closing|cta/.test(t)) return { name: "Closing card", icon: "megaphone" };
  if (/quote/.test(t)) return { name: "Quote", icon: "quotes" };
  if (/steps|flow/.test(t)) return { name: "Steps", icon: "list-numbers" };
  if (/list|checks/.test(t)) return { name: "List", icon: "list-bullets" };
  if (/table/.test(t)) return { name: "Table", icon: "table" };
  if (/chart/.test(t)) return { name: "Chart", icon: "chart-bar" };
  if (/qr/.test(t)) return { name: "QR code", icon: "qr-code" };
  if (/callout|band|rail/.test(t)) return { name: "Callout", icon: "note" };
  if (/media|image|gallery|photo/.test(t) || el.querySelector("[data-image]")) return { name: "Image", icon: "image" };
  if (el.querySelector(".wh")) return { name: "Section", icon: "text-h", heading: true };
  return { name: "Text", icon: "text-align-left" };
}

export async function openDesign(ctx, slug, wanted, opts = {}) {
  const { call, toast, icon, esc } = ctx;
  let piece = await call("piece:get", slug);
  const fmts = piece.formats.filter(f => f.kind && f.kind !== "motion");
  if (!fmts.length) { toast("This piece has no layouts to design yet."); return null; }
  const D = {
    name: fmts.some(f => f.name === wanted) ? wanted : (fmts.find(f => f.kind === "sheet") || fmts[0]).name,
    doc: null, root: null, original: "", undo: [], snaps: [], sel: null, imgSel: null, zoom: null, w: 816, h: 1056,
    busy: false, again: false, timer: null, label: "", dragEl: null, mode: "edit", preview: null, layouts: [], page: null,
    pending: piece.pending || [], collapsed: new Set(), qr: {}, version: piece.version, grounds: {}, focus: {}, images: null,
    comments: piece.comments || [], showResolved: false,
    view: "board", live: null, liveUndo: [], liveOrder: null, liveIds: null, liveLock: false, editing: null, art: null, stageFor: null,
  };
  const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
  const fmtOf = n => fmts.find(f => f.name === n);
  const app = document.getElementById("app");
  app.innerHTML = `<div class="design">
    <div class="dtool">
      <button class="btn ghost icon" data-d="back" title="Back to the piece">${icon("arrow-left")}</button>
      <div class="ttl"><b>${esc(piece.title)}</b><span id="d-status" class="saved">${icon("check-circle", "sm")}All changes saved</span></div>
      <div class="seg" id="d-tabs">${fmts.map(f => `<button data-d="fmt" data-v="${esc(f.name)}">${esc(f.label)}</button>`).join("")}</div>
      <div class="spacer"></div>
      <div class="seg" id="d-mode" title="Edit the layout, see the real file beside it, or only the real file"><button data-d="mode" data-v="edit">${icon("layout", "sm")}Edit</button><button data-d="mode" data-v="split">${icon("columns", "sm")}Split</button><button data-d="mode" data-v="preview">${icon("eye", "sm")}Preview</button></div>
      <button class="btn sm" data-d="zoommenu" id="d-zoom" title="Zoom (Shift+1 fits)">100%${icon("caret-down", "sm")}</button>
      <button class="btn sm" data-d="comments" id="d-comments" title="Comments on this layout">${icon("chat-circle-text", "sm")}Comments<span class="n"></span></button>
      <button class="btn sm" data-d="undo" title="Undo the last change (${mod}Z)">${icon("arrow-counter-clockwise", "sm")}Undo</button>
      <button class="btn sm primary" data-d="export" title="Export the finished files">${icon("export", "sm")}Export…</button>
    </div>
    <div class="dwork"><aside class="layers" id="d-layers"></aside><div class="dcenter" id="d-center"><div class="stage" id="d-stage"></div><div class="pvpane" id="d-preview" hidden></div></div><aside class="insp" id="d-insp"></aside></div></div>`;
  const view = app.querySelector(".design");
  const $ = s => view.querySelector(s);

  const serialize = () => {
    if (!D.root) return "";
    const c = D.root.cloneNode(true);
    c.querySelectorAll("[data-studio-photo]").forEach(e => e.remove());
    c.querySelectorAll("[data-studio-orig]").forEach(e => { e.textContent = e.dataset.studioOrig; e.removeAttribute("data-studio-orig"); });
    for (const a of STUDIO_ATTRS) { c.removeAttribute(a); c.querySelectorAll(`[${a}]`).forEach(e => e.removeAttribute(a)); }
    return c.outerHTML;
  };
  const dirty = () => D.root && serialize() !== D.original;
  const status = (state, text) => {
    const el = $("#d-status");
    el.className = state;
    el.title = text;
    el.innerHTML = `${state === "saving" ? '<span class="spin sm"></span>' : icon(state === "saved" ? "check-circle" : state === "error" ? "warning-circle" : "circle", "sm")}<span class="st">${esc(text)}</span>`;
  };

  // ---- loading a board --------------------------------------------------------------------------------------------------
  async function load(name, { keepSel, keepScroll, remap } = {}) {
    if (D.name !== name) { D.undo = []; D.liveUndo = []; D.preview = null; D.collapsed = new Set(); }
    D.name = name; D.sel = null; D.imgSel = null;
    view.querySelectorAll("#d-tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === name));
    const stage = $("#d-stage");
    const scroll = keepScroll ? [stage.scrollLeft, stage.scrollTop] : null;
    // Reloading the same format after a save keeps its stage, so the real page stays in view while it rebuilds.
    const reuse = !!(keepScroll && D.stageFor === name && D.art && D.art.outer.isConnected);
    if (!reuse) { D.live = null; D.liveUndo = []; D.view = "board"; D.stageFor = null; }
    if (!keepSel && !keepScroll) stage.innerHTML = `<div class="loading"><div style="display:grid;gap:10px;justify-items:center"><div class="spin"></div><span>Opening the ${esc(fmtOf(name).label.toLowerCase())}…</span></div></div>`;
    let board = await call("board:load", slug, name);
    if (!board.exists || board.status !== "fresh") {
      status("saving", board.exists ? "Updating the layout from the latest words" : "Preparing the layout");
      try { await call("board:build", slug, [name]); } catch (e) { stage.innerHTML = `<div class="loading"><div class="banner">${icon("warning")}${esc(e.message)}</div></div>`; return; }
      board = await call("board:load", slug, name);
    }
    D.w = board.width; D.h = board.height; D.qr = board.qr || {}; D.grounds = board.grounds || {}; D.focus = board.focus || {};
    D.page = await call("board:page", slug, name).catch(() => null);
    const frame = document.createElement("iframe");
    // Scripts are allowed only so drag-and-drop events reach Studio's own listeners: the frame inherits the window's
    // Content Security Policy (script-src 'self'), so nothing inline in a board can run, and the board is cleaned first.
    frame.setAttribute("sandbox", "allow-same-origin allow-scripts");
    frame.title = `${fmtOf(name).label} layout`;
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${board.style}</style><style>${board.skin || ""}</style><style>${EDIT_CSS}</style></head><body>${clean(board.root)}</body></html>`;
    frame.style.width = D.w + "px"; frame.style.height = D.h + "px";
    const wrap = document.createElement("div"); wrap.className = "frame board"; wrap.append(frame);
    if (!reuse) {
      const outer = document.createElement("div"); outer.className = "artboard";
      const label = document.createElement("div"); label.className = "abl";
      label.innerHTML = `<b>${esc(fmtOf(name).label)}</b><span>${esc(PAGE[name] || PAGE[fmtOf(name).kind] || fmtOf(name).describe)}</span>`;
      const boardHolder = document.createElement("div"); boardHolder.className = "abh";
      const liveHolder = document.createElement("div"); liveHolder.className = "abh live"; liveHolder.hidden = true;
      const pillEl = document.createElement("div"); pillEl.className = "livepill"; pillEl.hidden = true;
      outer.append(label, pillEl, boardHolder, liveHolder);
      stage.innerHTML = ""; stage.append(outer);
      D.art = { outer, label, boardHolder, liveHolder, pill: pillEl };
      D.stageFor = name;
    }
    D.art.boardHolder.replaceChildren(wrap);
    await new Promise(r => frame.addEventListener("load", r, { once: true }));
    D.doc = frame.contentDocument; D.root = D.doc.querySelector("[data-wire-root]");
    D.frame = frame; D.wrap = wrap; D.holder = D.art.boardHolder;
    decorate();
    D.original = serialize();
    wireUp();
    if (hasLive(fmtOf(name).kind)) await liveFor(name, { reuse, remap });
    else showView("board");
    fit();
    if (D.doc.fonts) D.doc.fonts.ready.then(() => { if (D.view === "board") fit(D.autoFit ? "fit" : D.zoom); });
    if (scroll) { stage.scrollLeft = scroll[0]; stage.scrollTop = scroll[1]; }
    if (keepSel) { const el = D.root.querySelector(`[data-block="${CSS.escape(keepSel)}"]`) || D.root.querySelector(`[data-item="${CSS.escape(keepSel)}"]`); if (el) select(el); }
    if (!D.busy) status("saved", "All changes saved");
    D.layouts = D.page && D.page.kind === "sheet" ? await call("kit:layouts", slug, name).catch(() => []) : [];
    panels();
    refreshPreview(false);
  }

  // Display-only touches: real photos and QR codes, chart placeholders, numbered frames. All stripped before saving.
  function decorate() {
    D.root.querySelectorAll("[data-image]").forEach(box => {
      const src = box.getAttribute("data-image");
      if (!/^images\//.test(src) || box.querySelector("[data-studio-photo]")) return;
      const img = D.doc.createElement("img");
      img.setAttribute("data-studio-photo", "");
      img.alt = "";
      img.onerror = () => { img.remove(); box.removeAttribute("data-studio-has-photo"); };
      img.src = pfile(slug, `formats/${src}`);
      if (D.focus[src]) img.style.objectPosition = D.focus[src];
      box.setAttribute("data-studio-has-photo", "");
      box.prepend(img);
    });
    D.root.querySelectorAll(".wimg:not([data-image])").forEach(box => {
      const t = box.textContent.trim();
      const q = /^QR: (https?:\/\/\S+)/.exec(t);
      if (q && D.qr[q[1]] && !box.querySelector("[data-studio-photo]")) {
        box.setAttribute("data-studio-qr", "");
        box.insertAdjacentHTML("beforeend", D.qr[q[1]]);
        box.lastElementChild.setAttribute("data-studio-photo", "");
      } else if (/^Chart/i.test(t)) box.setAttribute("data-studio-chart", "");
    });
    // Each panel or slide on its real ground (light, dark or vivid), as the kit decides it from the format file.
    for (const [id, g] of Object.entries(D.grounds || {})) {
      const fi = D.root.querySelector(`[data-block="${CSS.escape(id)}"] > .wfi`);
      if (fi && g !== "light") fi.setAttribute("data-studio-ground", g);
      else if (fi) fi.setAttribute("data-studio-ground", "light");
    }
    // A sheet's masthead: the logo and the document type over the brand's wash, and the title at the title band's size.
    const pg = D.page || {};
    if (pg.kind === "sheet" && !/^(brochure|5x7)/.test(D.name) && !D.root.querySelector(":scope > .shead")) {
      D.root.setAttribute("data-studio-sheet", "");
      D.root.setAttribute("data-studio-hero", pg.hero || "regular");
      const h = D.doc.createElement("div");
      h.setAttribute("data-studio-photo", "");
      h.className = "shead";
      h.innerHTML = `<i class="sts-logo"></i>${pg.doctype ? `<span>${esc(pg.doctype)}</span>` : ""}`;
      D.root.prepend(h);
    }
    pins();
    // A deck's title slide is drawn from the piece's title, eyebrow and subtitle, the way the deck builds it.
    D.root.querySelectorAll(".wfi").forEach(fi => {
      const ph = fi.querySelector(":scope > .wfz > .wfl");
      if (!ph || !/^Title slide/i.test(ph.textContent) || fi.querySelector(":scope > [data-studio-photo]")) return;
      const t = D.root.querySelector(".wmeta-t"), e = D.root.querySelector(".wmeta-e"), sub = D.root.querySelector(".wmeta-s");
      fi.setAttribute("data-studio-kind", "title-slide");
      const d = D.doc.createElement("div");
      d.setAttribute("data-studio-photo", "");
      d.className = "sts";
      d.innerHTML = `<i class="sts-logo"></i>${e ? `<span class="sts-e">${esc(e.textContent)}</span>` : ""}<div class="sts-t">${t ? t.innerHTML : ""}</div>${sub ? `<p class="sts-s">${esc(sub.textContent)}</p>` : ""}`;
      fi.prepend(d);
    });
    // What kind of block each one is (stats, steps, checks…), from its label, so the brand skin can draw it the way the
    // real file does. Studio-only: stripped before the board is saved.
    D.root.querySelectorAll("[data-block]").forEach(b => {
      const t = b.querySelector(":scope > [data-wire-tag]");
      const k = t && /^[a-z-]+/.exec(t.textContent.trim().toLowerCase());
      if (k) b.setAttribute("data-studio-kind", k[0]);
    });
    let n = 0;
    blocksOf().filter(b => b.classList.contains("wf")).forEach(b => {
      const l = b.querySelector(":scope > .wfi > .wfl[data-wire-tag]");
      if (!l) return;
      if (!l.dataset.studioOrig) l.dataset.studioOrig = l.textContent;
      const parts = l.dataset.studioOrig.split("·").map(s => s.trim());
      const noun = (parts[0].match(/^[a-z]+/i) || ["frame"])[0];
      const kind = parts.length > 1 ? parts[parts.length - 1] : "";
      l.textContent = `${noun.charAt(0).toUpperCase() + noun.slice(1)} ${++n}${kind ? " · " + kind.charAt(0).toUpperCase() + kind.slice(1) : ""}`;
    });
  }

  // The view on the stage: the real page when it's showing, else the board. `unit` is the page's own scale (a sheet lays
  // out 1/0.9 wider than its paper and prints at 90%), so 100% is the paper's real size.
  function shown() {
    if (D.view === "live" && D.live) return D.live;
    return D.frame ? { frame: D.frame, wrap: D.wrap, holder: D.holder, doc: D.doc, unit: 1, size: () => ({ w: Math.max(D.w, D.root ? D.root.scrollWidth : D.w), h: Math.max(D.h, D.doc ? D.doc.documentElement.scrollHeight : D.h) }) } : null;
  }
  function fit(z) {
    const stage = $("#d-stage");
    const V = shown();
    if (!V) return;
    const avail = stage.clientWidth - 80, { w, h } = V.size(), u = V.unit || 1, base = V === D.live ? w : D.w;
    if (z === "fit" || (D.zoom == null && z === undefined)) {
      D.zoom = Math.max(0.2, Math.min(1, avail / (base * u)));
      // A strip wider than the stage can show (a carousel's panels side by side) fits its height and scrolls sideways.
      if (V === D.live && w * u * D.zoom > avail + 1) D.zoom = Math.max(0.1, Math.min(1, (stage.clientHeight - 110) / (h * u)));
      D.autoFit = true;
    }
    else if (typeof z === "number") { D.zoom = Math.max(0.1, Math.min(3, z)); D.autoFit = false; }
    if (w > base && (z === "fit" || z === undefined)) D.zoom = Math.max(0.2, Math.min(D.zoom, avail / (w * u)));
    const s = D.zoom * u;
    V.frame.style.height = h + "px"; V.frame.style.width = w + "px";
    stage.classList.toggle("fitted", !!D.autoFit && w * s <= avail + 1);
    // Wider than the stage: the label and the notice stay at the left edge in view, not centred over the whole strip.
    if (D.art) for (const e of [D.art.label, D.art.pill]) e.classList.toggle("wide", w * s > avail + 1);
    V.wrap.style.transform = `scale(${s})`;
    V.wrap.style.width = w + "px";
    V.holder.style.width = w * s + "px"; V.holder.style.height = h * s + "px";
    $("#d-zoom").innerHTML = `${Math.round(D.zoom * 100)}%${icon("caret-down", "sm")}`;
    if (V === D.live) livePins();
  }

  // ---- the real page (live.js) ---------------------------------------------------------------------------------------
  // The page for this format: shown when its build is up to date; kept (its blocks renumbered) while a save rebuilds it;
  // else the board until the preview build brings it.
  async function liveFor(name, { reuse, remap } = {}) {
    const cv = await call("canvas:load", slug, name).catch(() => null);
    D.needCanvas = !(cv && cv.exists && cv.fresh);
    if (!D.needCanvas) { await mountLive(cv); return; }
    if (reuse && D.live) { if (remap) remapLive(); else lockLive(true); pill("Updating the real page…"); return; }
    showView("board");
    pill(cv && cv.exists ? "Showing the layout sketch while the real page updates…" : "Showing the layout sketch while the real page builds…");
  }
  function showView(v) {
    D.view = v === "live" && D.live ? "live" : "board";
    if (!D.art) return;
    D.art.boardHolder.hidden = D.view === "live";
    D.art.liveHolder.hidden = D.view !== "live";
  }
  function pill(text, warn) { if (!D.art) return; D.art.pill.hidden = !text; D.art.pill.classList.toggle("warn", !!warn); D.art.pill.innerHTML = text ? `${warn ? icon("warning-circle", "sm") : '<span class="spin sm"></span>'}${esc(text)}` : ""; }
  // While the page's blocks can't be trusted to match the board (a restore, a style change), it waits for its rebuild.
  function lockLive(on) {
    D.liveLock = !!on;
    const L = D.live;
    if (!L) return;
    const ov = overlay(L.doc);
    let lk = ov.querySelector(".lock");
    if (on && !lk) { lk = L.doc.createElement("div"); lk.className = "lock"; ov.append(lk); }
    else if (!on && lk) lk.remove();
  }
  function overlay(doc) {
    let ov = doc.querySelector("[data-studio-ov]");
    if (!ov) { ov = doc.createElement("div"); ov.setAttribute("data-studio-ov", ""); doc.documentElement.append(ov); }
    return ov;
  }
  async function mountLive(cv) {
    if (D.mounting) { D.mountNext = cv; return; }
    D.mounting = true;
    try {
      const meta = cv.meta || {}, holder = D.art.liveHolder, stage = $("#d-stage");
      const frame = document.createElement("iframe");
      // As on the board: scripts only so drag-and-drop events reach Studio's listeners; the window's CSP lets nothing in the
      // page itself run, and the page is cleaned first.
      frame.setAttribute("sandbox", "allow-same-origin allow-scripts");
      frame.title = `${fmtOf(D.name).label}, as built`;
      frame.style.width = (meta.width || 907) + "px"; frame.style.height = "1200px";
      frame.srcdoc = srcdoc(cv, LIVE_EDIT_CSS);
      const wrap = document.createElement("div"); wrap.className = "frame live"; wrap.style.visibility = "hidden"; wrap.style.position = "absolute"; wrap.append(frame);
      // Laid out out of sight: the holder shows (a frame inside a hidden one has no layout to measure) while the new page
      // stays invisible and out of the flow until it replaces what's on the stage.
      holder.hidden = false;
      holder.append(wrap);
      await new Promise(r => frame.addEventListener("load", r, { once: true }));
      const doc = frame.contentDocument;
      applyMedia(doc, meta.media);
      await settle(doc);
      tagMeta(doc);
      doc.querySelectorAll("a,img").forEach(e => e.setAttribute("draggable", "false"));
      const L = { frame, wrap, holder, doc, meta, cv, unit: meta.scale || 1, w: meta.width || 907, pages: null, dests: null };
      // A page that isn't paged (a card, a brochure, posts) is as wide as what's on it, with the desk around it.
      if (!meta.paged) {
        const kids = [...doc.body.children].filter(e => e.getBoundingClientRect().width > 0);
        const right = Math.max(0, ...kids.map(e => e.getBoundingClientRect().right)), left = Math.min(...kids.map(e => e.getBoundingClientRect().left), 48);
        if (right && right + left < L.w) { L.w = Math.ceil(right + Math.max(left, 40)); frame.style.width = L.w + "px"; }
      }
      L.size = () => ({ w: L.w, h: Math.ceil(Math.max(L.pages ? L.pages.height : 0, doc.body.getBoundingClientRect().bottom + 24)) });
      if (meta.paged && meta.page && meta.page.height) {
        const pdf = await pdfFor();
        L.dests = pdf ? await destinations(pdf) : null;
        L.pages = L.dests && Object.keys(L.dests).length ? pageUp(doc, meta, L.dests) : estimate(doc, meta);
      }
      const scroll = [stage.scrollLeft, stage.scrollTop], old = D.live;
      L.original = D.original;
      D.live = L; D.liveUndo = []; D.liveLock = false; D.itemMoved = false;
      D.liveIds = new Set(blocksOf().map(b => b.getAttribute("data-block")));
      wireLive(doc);
      showView("live");
      wrap.style.visibility = ""; wrap.style.position = "";
      if (old && old.wrap !== wrap) old.wrap.remove();
      syncTags();
      fit(D.autoFit ? "fit" : D.zoom);
      stage.scrollLeft = scroll[0]; stage.scrollTop = scroll[1];
      pill(null);
      const n = L.pages ? L.pages.pages : 0, ab = D.art.label.querySelector("span");
      if (ab && n) ab.textContent = `${PAGE[D.name] || PAGE[fmtOf(D.name).kind] || fmtOf(D.name).describe} · ${n} page${n === 1 ? "" : "s"}`;
      design();
    } catch (e) { pill(null); toast(`The real page couldn't be shown: ${e.message}`, "error"); showView("board"); }
    finally { D.mounting = false; if (D.mountNext) { const n = D.mountNext; D.mountNext = null; mountLive(n); } }
  }
  async function pdfFor() {
    if (!D.preview || !D.preview.files || !D.preview.files.length) {
      const info = await call("preview:get", slug, D.name).catch(() => null);
      if (info) D.preview = { ...(D.preview || {}), ...info };
    }
    return ensurePdf();
  }
  // The page's blocks, renumbered after a save: the board's blocks keep their order through the read-back, so the n-th
  // block before is the n-th after. Anything that doesn't line up waits for the rebuilt page.
  function remapLive() {
    const L = D.live;
    if (!L) return;
    const now = blocksOf().map(b => b.getAttribute("data-block")).filter(id => /^b\d+$/.test(id)), old = D.liveOrder || [];
    if (old.length !== now.length || D.itemMoved) { lockLive(true); return; }
    const map = new Map(old.map((o, i) => [o, now[i]]));
    L.doc.querySelectorAll("[data-pb]").forEach(e => { const ids = e.getAttribute("data-pb").split(" "); if (ids.some(i => map.has(i))) e.setAttribute("data-pb", ids.map(i => map.get(i) || i).join(" ")); });
    L.doc.querySelectorAll("[data-pi]").forEach(e => e.setAttribute("data-pi", e.getAttribute("data-pi").split(" ").map(i => { const [b, k] = i.split("."); return map.has(b) ? `${map.get(b)}.${k}` : i; }).join(" ")));
    D.liveIds = new Set(blocksOf().map(b => b.getAttribute("data-block")));
    syncTags();
  }
  // What is draggable, which page elements are which board items, the selection and the comment pins.
  function syncTags() {
    const L = D.live;
    if (!L || !D.root) return;
    const doc = L.doc;
    doc.querySelectorAll("[data-studio-item]").forEach(e => e.removeAttribute("data-studio-item"));
    doc.querySelectorAll("[data-pb][draggable]").forEach(e => e.removeAttribute("draggable"));
    for (const b of blocksOf()) {
      const id = b.getAttribute("data-block"), els = blockEls(doc, id);
      if (!els.length) continue;
      if (parentOk(b) && !locked(b)) els.forEach(e => e.setAttribute("draggable", "true"));
      const items = [...b.querySelectorAll("[data-item]")].filter(x => x.closest("[data-block]") === b).map(x => x.getAttribute("data-item"));
      if (items.length) itemEls(doc, id, items, b.classList.contains("wf")).forEach((e, i) => { if (e) e.setAttribute("data-studio-item", items[i]); });
    }
    liveSel();
    livePins();
  }
  const boardBlock = id => id ? D.root.querySelector(`[data-block="${CSS.escape(id)}"]`) : null;
  // The page elements that show a board block or item.
  function liveOf(el) {
    const L = D.live;
    if (!L || !el) return [];
    if (el.hasAttribute("data-item")) return [...L.doc.querySelectorAll(`[data-studio-item="${CSS.escape(el.getAttribute("data-item"))}"]`)];
    return blockEls(L.doc, el.getAttribute("data-block"));
  }
  function liveSel() {
    const L = D.live;
    if (!L) return;
    L.doc.querySelectorAll("[data-studio-sel],[data-studio-sec],[data-studio-imgsel]").forEach(e => { e.removeAttribute("data-studio-sel"); e.removeAttribute("data-studio-sec"); e.removeAttribute("data-studio-imgsel"); });
    if (!D.sel) return;
    liveOf(D.sel).forEach(e => e.setAttribute("data-studio-sel", ""));
    if (isHeading(D.sel)) sectionOf(D.sel).slice(1).forEach(b => liveOf(b).forEach(e => e.setAttribute("data-studio-sec", "")));
  }
  // Comment pins sit in a layer of their own over the page, so the page's layout never changes for them.
  function livePins() {
    const L = D.live;
    if (!L || !D.root) return;
    const ov = overlay(L.doc);
    ov.querySelectorAll(".pin").forEach(p => p.remove());
    D.root.querySelectorAll("[data-studio-pin]").forEach(b => {
      const el = liveOf(b)[0];
      if (!el) return;
      const r = el.getBoundingClientRect(), p = L.doc.createElement("div");
      p.className = "pin"; p.textContent = b.getAttribute("data-studio-pin");
      p.style.left = `${Math.min(r.right + 10, L.w - 30)}px`; p.style.top = `${r.top - 8}px`;
      ov.append(p);
    });
  }
  // Pages again after a change on the page: the PDF's own breaks when the page is as built, else an estimate.
  function relayout() {
    const L = D.live;
    if (!L || !L.meta.paged || !L.meta.page) { livePins(); return; }
    // The PDF's own breaks only while the board is the one this page was built from, with nothing changed since.
    L.pages = !dirty() && D.original === L.original && L.dests && Object.keys(L.dests).length ? pageUp(L.doc, L.meta, L.dests) : estimate(L.doc, L.meta);
    livePins();
  }
  // The page follows the board after a change: blocks taken off it come off, and blocks and items take the board's order
  // within their own container, until the rebuilt page arrives.
  function syncLive() {
    const L = D.live;
    if (!L || D.view !== "live") return;
    const doc = L.doc;
    clearPages(doc);
    const onBoard = new Set(blocksOf().map(b => b.getAttribute("data-block")));
    doc.querySelectorAll("[data-pb]").forEach(e => { const ids = e.getAttribute("data-pb").split(" "); if (ids.some(i => D.liveIds && D.liveIds.has(i)) && !ids.some(i => onBoard.has(i))) e.remove(); });
    const order = (els, parentOf) => {
      const by = new Map();
      for (const g of els) { if (!g.length) continue; const p = parentOf(g[0]); if (!by.has(p)) by.set(p, []); by.get(p).push(g); }
      for (const [p, groups] of by) {
        const flat = groups.flat(), now = [...p.children].filter(c => flat.includes(c));
        if (now.every((c, i) => c === flat[i])) continue;
        const mark = doc.createComment("studio");
        p.insertBefore(mark, now[0]);
        for (const e of flat) p.insertBefore(e, mark);
        mark.remove();
      }
    };
    // The format file's blocks only: the title, eyebrow and subtitle sit in the masthead in the brand's own order.
    order(blocksOf().filter(b => /^b\d+$/.test(b.getAttribute("data-block"))).map(b => blockEls(doc, b.getAttribute("data-block"))), e => e.parentNode);
    for (const b of blocksOf()) {
      const items = [...b.querySelectorAll("[data-item]")].filter(x => x.closest("[data-block]") === b);
      if (!items.length) continue;
      const live = [...doc.querySelectorAll("[data-studio-item]")].filter(e => (e.getAttribute("data-studio-item") || "").startsWith(b.getAttribute("data-block") + "."));
      live.filter(e => !items.some(x => x.getAttribute("data-item") === e.getAttribute("data-studio-item"))).forEach(e => e.remove());
      order(items.map(x => live.filter(e => e.getAttribute("data-studio-item") === x.getAttribute("data-item"))), e => e.parentNode);
    }
    syncTags();
    relayout();
  }
  const liveText = el => el.textContent.replace(/\s+/g, " ").trim();
  function editLive(t) {
    if (D.liveLock || !t) return;
    stopEditing();
    snapshot();
    // A paragraph carried over a page break is whole again while it is edited.
    if (t.querySelector("[data-studio-pgsp]")) { t.querySelectorAll("[data-studio-pgsp]").forEach(s => s.remove()); t.normalize(); }
    D.editing = { el: t, was: liveText(t), html: t.innerHTML, block: t.closest("[data-pb]") };
    t.setAttribute("contenteditable", "true"); t.setAttribute("spellcheck", "true");
    t.focus();
    const doc = D.live.doc, r = doc.createRange(); r.selectNodeContents(t); r.collapse(false);
    const s = doc.getSelection(); s.removeAllRanges(); s.addRange(r);
    status("dirty", "Editing words: Enter or click away to save");
  }
  // The words retyped on the page go onto the board's block (transfer.js), which the save reads back.
  function stopLive() {
    const E = D.editing;
    if (!E) return;
    D.editing = null;
    const t = E.el;
    t.removeAttribute("contenteditable"); t.removeAttribute("spellcheck");
    const now = liveText(t);
    if (now === E.was) { D.undo.pop(); D.liveUndo.pop(); status(dirty() ? "dirty" : "saved", dirty() ? "Saving soon…" : "All changes saved"); relayout(); return; }
    const b = E.block && boardBlock(idOf(E.block));
    if (!b || !applyToElement(b, E.was, now)) {
      t.innerHTML = E.html;
      D.undo.pop(); D.liveUndo.pop();
      status(dirty() ? "dirty" : "saved", dirty() ? "Saving soon…" : "All changes saved");
      toast("Those words couldn't be matched to the layout's source, so they weren't changed. Ask Prism to make this change, or edit it in the words.", "error");
      relayout();
      return;
    }
    D.label = `Edited "${clip(nameOf(b), 40)}"`;
    changed();
  }
  function editSel() {
    if (!D.sel) return;
    if (D.view === "live" && D.live) { const el = liveOf(D.sel)[0]; if (el) editLive(el.matches(LIVE_TEXT) ? el : el.querySelector(LIVE_TEXT)); return; }
    edit(D.sel.querySelector(TEXT_SEL) || D.sel);
  }
  // Scrolls the stage to a block, on the page or the board.
  function reveal(el, smooth = true) {
    if (!el) return;
    if (D.view === "live" && D.live) {
      const t = liveOf(el)[0];
      if (!t) return;
      const stage = $("#d-stage"), s = (D.zoom || 1) * D.live.unit, r = t.getBoundingClientRect();
      stage.scrollTo({ top: D.live.holder.offsetTop + r.top * s - stage.clientHeight / 3, left: Math.max(0, D.live.holder.offsetLeft + r.left * s - 60), behavior: smooth ? "smooth" : "auto" });
      return;
    }
    el.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  }
  // The picture a click on the page landed on, as the format file names it.
  function imagePath(img, lb) {
    if (img.closest(".prism-mast__media")) return (D.page && D.page.mastImage) || null;
    if (img.closest(".prism-cover")) return (D.page && D.page.image) || null;
    if (!lb || img.closest(".prism-inlogo,.prism-qr,.qr__code")) return null;
    const b = boardBlock(idOf(lb));
    if (!b) return null;
    const own = [...b.querySelectorAll("[data-image]")].map(x => x.getAttribute("data-image"));
    const imgs = blockEls(D.live.doc, idOf(lb)).flatMap(e => [...e.querySelectorAll("img")]).filter(i => !i.closest(".prism-inlogo,.prism-qr,.qr__code"));
    const k = imgs.indexOf(img);
    return k >= 0 && own.length === imgs.length ? own[k] : own.length === 1 ? own[0] : null;
  }
  function wireLive(doc) {
    doc.addEventListener("click", e => {
      e.preventDefault();
      if (e.target.closest("[contenteditable=true]") || D.liveLock) return;
      stopEditing();
      const lb = e.target.closest("[data-pb]"), b = lb ? boardBlock(idOf(lb)) : null;
      const li = e.target.closest("[data-studio-item]"), it = li && b ? D.root.querySelector(`[data-item="${CSS.escape(li.getAttribute("data-studio-item"))}"]`) : null;
      select(it && D.sel && (D.sel === b || D.sel.closest("[data-block]") === b) ? it : b);
      const img = e.target.closest("img"), path = img ? imagePath(img, lb) : null;
      if (path) { D.imgSel = path; img.setAttribute("data-studio-imgsel", ""); panels(); }
    });
    doc.addEventListener("dblclick", e => { if (D.liveLock) return; const t = e.target.closest(LIVE_TEXT); if (t && t.closest("[data-pb]")) { e.preventDefault(); editLive(t); } });
    doc.addEventListener("keydown", keys);
    doc.addEventListener("keyup", keyup);
    doc.addEventListener("paste", e => { if (!e.target.closest("[contenteditable=true]")) return; e.preventDefault(); doc.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s*\n\s*/g, " ")); });
    doc.addEventListener("drop", e => { if (e.target.closest("[contenteditable=true]")) e.preventDefault(); }, true);
    doc.addEventListener("focusout", e => { if (e.target.getAttribute && e.target.getAttribute("contenteditable") === "true") stopEditing(); });
    doc.addEventListener("dragstart", e => {
      const l = e.target.closest && e.target.closest("[data-pb][draggable=true]"), b = l && boardBlock(idOf(l));
      if (!b || D.liveLock) { if (l) e.preventDefault(); return; }
      D.dragEl = b; sectionOf(b).forEach(x => liveOf(x).forEach(y => y.setAttribute("data-studio-dragging", "")));
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", idOf(l));
    });
    doc.addEventListener("dragover", e => {
      if (!D.dragEl) return;
      const l = e.target.closest && e.target.closest("[data-pb]"), t = l && boardBlock(idOf(l));
      doc.querySelectorAll("[data-studio-drop]").forEach(x => x.removeAttribute("data-studio-drop"));
      if (!t || sectionOf(D.dragEl).includes(t) || !parentOk(t) || locked(t)) return;
      e.preventDefault();
      const r = l.getBoundingClientRect();
      l.setAttribute("data-studio-drop", e.clientY < r.top + r.height / 2 ? "before" : "after");
    });
    doc.addEventListener("drop", e => {
      const l = doc.querySelector("[data-studio-drop]");
      if (!D.dragEl || !l) return;
      e.preventDefault();
      const where = l.getAttribute("data-studio-drop"), t = boardBlock(idOf(l));
      l.removeAttribute("data-studio-drop");
      if (t && dropInto(D.dragEl, t, where)) { select(D.dragEl); changed(); }
    });
    doc.addEventListener("dragend", () => { doc.querySelectorAll("[data-studio-dragging],[data-studio-drop]").forEach(x => { x.removeAttribute("data-studio-dragging"); x.removeAttribute("data-studio-drop"); }); D.dragEl = null; });
  }

  // ---- blocks, sections and the board's own events ------------------------------------------------------------------------
  const blocksOf = () => [...D.root.querySelectorAll("[data-block]")].filter(b => !b.parentElement.closest("[data-block]"));
  const parentOk = el => el.parentElement === D.root || el.parentElement.hasAttribute("data-wire-group");
  const locked = el => /^meta\./.test(el.getAttribute("data-block") || "");
  const isHeading = el => el && el.hasAttribute("data-block") && kindOf(el).heading;
  const nameOf = el => { const c = el.cloneNode(true); c.querySelectorAll("[data-wire-tag],[data-url],[data-studio-photo]").forEach(x => x.remove()); c.querySelectorAll("p,div,li,td,th,br").forEach(x => x.after(" ")); return c.textContent.replace(/\s+/g, " ").trim() || kindOf(el).name; };
  // A section is a heading and the blocks under it, up to the next heading: what moves when a heading moves.
  const sibsOf = el => [...el.parentElement.children].filter(c => c.hasAttribute("data-block"));
  function sectionOf(el) {
    if (!isHeading(el)) return [el];
    const sibs = sibsOf(el), out = [el];
    for (let i = sibs.indexOf(el) + 1; i < sibs.length && !isHeading(sibs[i]) && !locked(sibs[i]); i++) out.push(sibs[i]);
    return out;
  }
  function snapshot() {
    D.undo.push(D.root.innerHTML); if (D.undo.length > 60) D.undo.shift();
    if (D.live) { D.liveUndo.push(D.live.doc.body.innerHTML); if (D.liveUndo.length > 60) D.liveUndo.shift(); }
  }
  function select(el) {
    D.doc.querySelectorAll("[data-studio-sel],[data-studio-sec],[data-studio-imgsel]").forEach(e => { e.removeAttribute("data-studio-sel"); e.removeAttribute("data-studio-sec"); e.removeAttribute("data-studio-imgsel"); });
    D.sel = el || null; D.imgSel = null;
    if (el) { el.setAttribute("data-studio-sel", ""); if (isHeading(el)) sectionOf(el).slice(1).forEach(b => b.setAttribute("data-studio-sec", "")); }
    liveSel();
    D.forceDesign = true; panels(); D.forceDesign = false;
    pointAt(el);
  }
  function stopEditing() {
    stopLive();
    const ed = D.doc && D.doc.querySelector("[contenteditable=true]");
    if (!ed) return;
    ed.removeAttribute("contenteditable"); ed.removeAttribute("spellcheck");
    if (dirty()) { D.label = `Edited "${clip(nameOf(ed.closest("[data-block]") || ed), 40)}"`; changed(); }
  }
  function edit(t) {
    if (!t || t.closest("[data-wire-tag]")) return;
    stopEditing();
    snapshot();
    t.setAttribute("contenteditable", "true"); t.setAttribute("spellcheck", "true");
    t.focus();
    const r = D.doc.createRange(); r.selectNodeContents(t); r.collapse(false);
    const s = D.doc.getSelection(); s.removeAllRanges(); s.addRange(r);
    status("dirty", "Editing words: Enter or click away to save");
  }
  // Move a block, or a heading with its whole section, one step up or down past the neighbouring block or section.
  function move(el, dir) {
    if (!el || locked(el)) return;
    if (el.hasAttribute("data-item")) {
      const sibs = [...el.parentElement.children].filter(c => c.hasAttribute("data-item")), i = sibs.indexOf(el), j = i + dir;
      if (j < 0 || j >= sibs.length) return;
      snapshot(); dir < 0 ? sibs[j].before(el) : sibs[j].after(el); D.itemMoved = true;
    } else {
      const sec = sectionOf(el), sibs = sibsOf(el);
      const first = sibs.indexOf(sec[0]), last = sibs.indexOf(sec[sec.length - 1]);
      if (dir < 0) {
        let j = first - 1;
        if (j < 0 || locked(sibs[j])) return;
        if (isHeading(el)) while (j > 0 && !isHeading(sibs[j]) && !locked(sibs[j - 1])) j--;
        snapshot(); sec.forEach(b => sibs[j].before(b));
      } else {
        let j = last + 1;
        if (j >= sibs.length) return;
        const target = isHeading(el) && isHeading(sibs[j]) ? sectionOf(sibs[j]) : [sibs[j]];
        snapshot(); let at = target[target.length - 1]; sec.forEach(b => { at.after(b); at = b; });
      }
    }
    D.label = `Moved "${clip(nameOf(el), 40)}"${isHeading(el) && sectionOf(el).length > 1 ? " and its section" : ""}`;
    select(el);
    changed();
  }
  function dropInto(el, target, where) {
    const sec = sectionOf(el);
    if (sec.includes(target)) return false;
    snapshot();
    if (where === "before") sec.forEach(b => target.before(b));
    else { const end = isHeading(el) && isHeading(target) ? sectionOf(target).slice(-1)[0] : target; let at = end; sec.forEach(b => { at.after(b); at = b; }); }
    D.label = `Moved "${clip(nameOf(el), 40)}"${sec.length > 1 ? " and its section" : ""}`;
    return true;
  }
  function remove(el) {
    if (!el || locked(el)) { toast("The title, eyebrow and subtitle stay: retype them instead."); return; }
    snapshot();
    const next = el.nextElementSibling;
    D.label = `Deleted "${clip(nameOf(el), 40)}"`;
    el.remove();
    select(next && (next.hasAttribute("data-block") || next.hasAttribute("data-item")) ? next : null);
    changed();
  }
  // Every change saves on its own, a moment after the last one.
  function changed() {
    decorate(); syncLive(); fit(D.zoom); panels();
    status("dirty", "Saving soon…");
    clearTimeout(D.timer);
    D.timer = setTimeout(save, 700);
  }

  function wireUp() {
    const doc = D.doc;
    blocksOf().forEach(b => { if (parentOk(b) && !locked(b)) b.setAttribute("draggable", "true"); });
    doc.addEventListener("click", e => {
      if (e.target.closest("[contenteditable=true]")) return;
      stopEditing();
      const img = e.target.closest("[data-image]");
      const it = e.target.closest("[data-item]"), bl = e.target.closest("[data-block]");
      select(it && D.sel && (D.sel === bl || D.sel.closest("[data-block]") === bl) ? it : bl);
      if (img) { D.imgSel = img.getAttribute("data-image"); img.setAttribute("data-studio-imgsel", ""); panels(); }
      e.preventDefault();
    });
    doc.addEventListener("dblclick", e => { const t = e.target.closest(TEXT_SEL); if (t && t.closest("[data-block]")) { e.preventDefault(); edit(t); } });
    doc.addEventListener("keydown", keys);
    doc.addEventListener("keyup", keyup);
    doc.addEventListener("paste", e => { if (!e.target.closest("[contenteditable=true]")) return; e.preventDefault(); doc.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s*\n\s*/g, " ")); });
    doc.addEventListener("drop", e => { if (e.target.closest("[contenteditable=true]")) e.preventDefault(); }, true);
    doc.addEventListener("focusout", e => { if (e.target.getAttribute && e.target.getAttribute("contenteditable") === "true") stopEditing(); });
    doc.addEventListener("dragstart", e => {
      const b = e.target.closest && e.target.closest("[data-block][draggable=true]");
      if (!b) return;
      D.dragEl = b; sectionOf(b).forEach(x => x.setAttribute("data-studio-dragging", ""));
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", b.getAttribute("data-block"));
    });
    doc.addEventListener("dragover", e => {
      if (!D.dragEl) return;
      const t = e.target.closest && e.target.closest("[data-block]");
      doc.querySelectorAll("[data-studio-drop]").forEach(x => x.removeAttribute("data-studio-drop"));
      if (!t || sectionOf(D.dragEl).includes(t) || !parentOk(t) || locked(t)) return;
      e.preventDefault();
      const r = t.getBoundingClientRect();
      t.setAttribute("data-studio-drop", e.clientY < r.top + r.height / 2 ? "before" : "after");
    });
    doc.addEventListener("drop", e => {
      const t = doc.querySelector("[data-studio-drop]");
      if (!D.dragEl || !t) return;
      e.preventDefault();
      const where = t.getAttribute("data-studio-drop");
      t.removeAttribute("data-studio-drop");
      if (dropInto(D.dragEl, t, where)) { select(D.dragEl); changed(); }
    });
    doc.addEventListener("dragend", () => { doc.querySelectorAll("[data-studio-dragging],[data-studio-drop]").forEach(x => { x.removeAttribute("data-studio-dragging"); x.removeAttribute("data-studio-drop"); }); D.dragEl = null; });
  }

  let spaceDown = false;
  function keyup(e) { if (e.key === " " && spaceDown) { spaceDown = false; panMode(false); } }
  function keys(e) {
    const editing = e.target.closest && e.target.closest("[contenteditable=true],input,textarea");
    if (editing) {
      if (e.target.closest("[contenteditable=true]") && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); stopEditing(); }
      return;
    }
    if (document.querySelector(".scrim")) return;
    const k = e.key.toLowerCase(), m = e.metaKey || e.ctrlKey;
    if (D.liveLock && D.view === "live" && !(m && k === "z")) return;
    if (e.key === " " && !spaceDown) { e.preventDefault(); spaceDown = true; panMode(true); }
    else if (m && k === "z") { e.preventDefault(); undo(); }
    else if (m && (k === "=" || k === "+")) { e.preventDefault(); fit(D.zoom * 1.25); }
    else if (m && k === "-") { e.preventDefault(); fit(D.zoom / 1.25); }
    else if (m && k === "0") { e.preventDefault(); fit(1); }
    else if (e.shiftKey && (k === "!" || e.code === "Digit1")) { e.preventDefault(); fit("fit"); }
    else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowLeft")) { e.preventDefault(); move(D.sel, -1); }
    else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowRight")) { e.preventDefault(); move(D.sel, 1); }
    else if ((e.key === "Delete" || e.key === "Backspace") && D.sel) { e.preventDefault(); remove(D.sel); }
    else if (e.key === "Enter" && D.sel) { e.preventDefault(); editSel(); }
    else if (k === "c" && !m && D.sel) { e.preventDefault(); const n = view.querySelector("#d-com [data-cm=new]"); if (n) { n.scrollIntoView({ block: "nearest" }); n.click(); } }
    else if (e.key === "?") { const d = view.querySelector(".kdet"); if (d) d.open = !d.open; }
    else if (e.key === "Escape") select(null);
  }
  // Space and drag pans the canvas, as in Figma.
  function panMode(on) {
    const stage = $("#d-stage");
    let layer = stage.querySelector(".panlayer");
    if (!on) { if (layer) layer.remove(); return; }
    if (layer) return;
    layer = document.createElement("div"); layer.className = "panlayer";
    stage.append(layer);
    let start = null;
    layer.addEventListener("mousedown", e => { start = [e.clientX, e.clientY, stage.scrollLeft, stage.scrollTop]; layer.classList.add("grabbing"); });
    layer.addEventListener("mousemove", e => { if (!start) return; stage.scrollLeft = start[2] - (e.clientX - start[0]); stage.scrollTop = start[3] - (e.clientY - start[1]); });
    layer.addEventListener("mouseup", () => { start = null; layer.classList.remove("grabbing"); });
  }

  async function undo() {
    stopEditing();
    clearTimeout(D.timer);
    const prev = D.undo.pop();
    if (prev != null && dirty()) {
      D.root.innerHTML = prev;
      D.sel = null;
      blocksOf().forEach(b => { if (parentOk(b) && !locked(b)) b.setAttribute("draggable", "true"); });
      D.doc.querySelectorAll("[data-studio-sel],[data-studio-sec],[contenteditable]").forEach(e => { e.removeAttribute("data-studio-sel"); e.removeAttribute("data-studio-sec"); e.removeAttribute("contenteditable"); });
      const lp = D.live ? D.liveUndo.pop() : null;
      if (D.live && lp != null) {
        const doc = D.live.doc;
        doc.body.innerHTML = lp;
        clearPages(doc);
        doc.querySelectorAll("[contenteditable],[data-studio-sel],[data-studio-sec],[data-studio-drop],[data-studio-dragging]").forEach(e => ["contenteditable", "spellcheck", "data-studio-sel", "data-studio-sec", "data-studio-drop", "data-studio-dragging"].forEach(a => e.removeAttribute(a)));
      }
      decorate(); syncTags(); relayout(); fit(D.zoom); panels();
      status(dirty() ? "dirty" : "saved", dirty() ? "Saving soon…" : "All changes saved");
      if (dirty()) D.timer = setTimeout(save, 700);
      return;
    }
    const id = D.snaps.pop();
    if (!id) { toast("Nothing to undo here. Earlier versions are in the piece's History."); return; }
    status("saving", "Undoing…");
    await call("history:restore", slug, id);
    D.undo = []; D.liveUndo = [];
    await load(D.name, { keepScroll: true });
    refreshPreview(true);
    status("saved", "Undone");
  }

  // ---- saving -----------------------------------------------------------------------------------------------------------
  async function save(opts = {}) {
    if (D.busy) { D.again = true; return; }
    stopEditing();
    if (!dirty() && !opts.confirmRemovals) { status("saved", "All changes saved"); return; }
    D.busy = true; status("saving", "Saving…");
    const keepSel = D.sel ? (D.sel.getAttribute("data-block") || D.sel.getAttribute("data-item")) : null;
    D.liveOrder = blocksOf().map(b => b.getAttribute("data-block")).filter(id => /^b\d+$/.test(id));
    try {
      const r = await call("board:save", slug, D.name, serialize(), { ...opts, label: D.label || `Changed the ${fmtOf(D.name).label.toLowerCase()} layout` });
      if (r.code === 0) {
        D.snaps.push(r.snapshot);
        D.undo = []; D.liveUndo = [];
        const s = r.summary || {};
        const bits = [s.moved && `moved ${s.moved === 1 ? "a block" : s.moved + " blocks"}`, s.removed && `deleted ${s.removed === 1 ? "a block" : s.removed + " blocks"}`, s.edited && `words updated everywhere`].filter(Boolean);
        D.pending = (await call("board:pending", slug)) || [];
        const p = await call("piece:get", slug).catch(() => null);
        const bumped = p && p.version !== D.version;
        if (p) D.version = p.version;
        await load(D.name, { keepSel, keepScroll: true, remap: true });
        status("saved", bits.length ? `Saved · ${bits.join(", ")}${bumped ? ` · now v${D.version}` : ""}` : "All changes saved");
        if (bumped) toast(`The approved words changed, so they're now v${D.version}. The piece shows what changed since approval.`);
        if (s.pending) toast(`${s.pending === 1 ? "An edit with a number" : s.pending + " edits with numbers"} will go through Prism's number check: see the panel on the right.`);
        if (s.added || s.links || s.styling) toast("Some changes need Prism: added blocks, link addresses and styling are done by the assistant.");
      } else {
        D.stop = r.report.find(x => x.type === "STOP");
        status("error", D.stop && /would be removed/.test(D.stop.text) ? "Not saved: that deletes most of the layout" : "Not saved: the layout changed elsewhere");
        panels();
      }
    } catch (e) { status("error", "Not saved"); toast(e.message, "error"); }
    D.busy = false; D.label = "";
    if (D.again) { D.again = false; save(); }
  }

  // ---- preview of the real file -------------------------------------------------------------------------------------------
  async function refreshPreview(build) {
    const info = await call("preview:get", slug, D.name).catch(() => null);
    D.preview = { ...(D.preview && D.preview.warnings ? { warnings: D.preview.warnings, pages: D.preview.pages } : {}), ...(info || {}) };
    if (info && !info.fresh && !info.building) build = true;
    if (info && D.needCanvas && !info.building) build = true;
    if (build && info && fmtOf(D.name).kind !== "deck") call("preview:build", slug, D.name);
    renderPreview();
    if (D.mode === "edit") ensurePdf().then(() => design());
  }
  D.onPreview = ev => {
    if (ev.slug !== slug || ev.name !== D.name) return;
    const live = hasLive(fmtOf(D.name).kind);
    if (ev.state === "building") { D.preview = { ...(D.preview || {}), building: true }; renderPreview(); if (live && D.live) pill("Updating the real page…"); return; }
    if (!ev.ok) {
      D.preview = { ...(D.preview || {}), building: false, error: ev.error || ev.reason }; renderPreview(); design();
      // A page that can't be rebuilt from this layout: the board shows it instead, until the next change builds.
      if (live && (D.liveLock || !D.live)) { showView("board"); fit(D.autoFit ? "fit" : D.zoom); pill("Showing the layout sketch: the real page couldn't be built from this layout. See Checks.", true); }
      else pill(null);
      return;
    }
    D.preview = { kind: ev.kind, files: ev.files, fresh: true, building: false, at: ev.at, warnings: ev.warnings || [], pages: ev.pages };
    renderPreview(); ensurePdf().then(() => design());
    // The rebuilt page replaces the one on the stage, unless an edit is under way (the next save brings a newer one).
    if (live && !dirty() && !D.editing && !D.busy && !D.dragEl) liveFor(D.name, { reuse: true });
  };
  // ---- the real PDF: page breaks on the layout, and the selected block found in the file --------------------------------
  async function ensurePdf() {
    const p = D.preview || {};
    const file = p.files && p.files.find(x => /\.pdf$/.test(x));
    if (!file || p.error) { D.pdf = null; applyBreaks(); return null; }
    const url = `${pfile(slug, file)}?v=${Math.round(p.at || 0)}`;
    if (!D.pdf || D.pdf.url !== url) {
      if (D.pdfLoading === url) return D.pdfWait;
      D.pdfLoading = url;
      D.pdfWait = openPdf(url).then(pdf => {
        if (D.pdfLoading !== url) { closePdf(pdf); return D.pdf; }
        const old = D.pdf; D.pdf = pdf; D.pdfLoading = null; D.pdfFrames = null;
        if (old && old !== pdf) closePdf(old);
        return pdf;
      }).catch(() => { D.pdfLoading = null; return null; });
      await D.pdfWait;
    }
    applyBreaks();
    return D.pdf;
  }
  function applyBreaks() {
    if (!D.root) return;
    D.root.querySelectorAll("[data-studio-break],[data-studio-split]").forEach(e => { e.removeAttribute("data-studio-break"); e.removeAttribute("data-studio-split"); });
    D.splits = []; D.breaks = {};
    const p = D.preview || {};
    if (!D.pdf || !p.fresh || fmtOf(D.name).kind !== "sheet") return;
    const blocks = blocksOf().filter(b => parentOk(b));
    D.breaks = paginate(D.pdf, blocks.map(b => ({ id: b.getAttribute("data-block"), text: nameOf(b) })));
    let prev = 0;
    for (const b of blocks) {
      const r = D.breaks[b.getAttribute("data-block")];
      if (!r) continue;
      if (r.page > prev) b.setAttribute("data-studio-break", String(r.page + 1));
      if (r.found && r.endPage > r.page && !isHeading(b)) { b.setAttribute("data-studio-split", ""); D.splits.push({ id: b.getAttribute("data-block"), text: `"${clip(nameOf(b), 34)}" runs over from page ${r.page + 1} onto page ${r.endPage + 1}.` }); }
      prev = Math.max(prev, r.page);
    }
    D.pageCount = D.pdf.pages.length;
    const ab = $(".abl span"); if (ab) ab.textContent = `${PAGE[D.name] || PAGE[fmtOf(D.name).kind] || fmtOf(D.name).describe}${D.pageCount ? ` · ${D.pageCount} page${D.pageCount === 1 ? "" : "s"}` : ""}`;
  }
  async function drawPdf() {
    const host = $("#d-pages");
    if (!host) return;
    const pdf = await ensurePdf();
    if (!pdf || !host.isConnected) { if (host.isConnected) host.innerHTML = `<div class="pvempty">${icon("warning-circle")}<b>The real file couldn't be shown</b></div>`; return; }
    const width = Math.max(240, Math.min(host.clientWidth - 48, 900));
    D.pdfFrames = await renderPages(pdf, host, { width });
    D.pdfWidth = width;
    pointAt(D.sel, true);
  }
  // The selected block, outlined where it is in the real file, scrolled into view.
  function pointAt(el, quiet) {
    const host = $("#d-pages");
    if (!host) return;
    host.querySelectorAll(".pdfhl").forEach(x => x.remove());
    if (!el || !D.pdf || !D.pdfFrames || D.mode === "edit") return;
    const block = el.closest("[data-block]") || el;
    const r = D.breaks && D.breaks[block.getAttribute("data-block")];
    const hit = locate(D.pdf, nameOf(el), { page: r ? r.page : 0, at: 0 });
    if (!hit) return;
    const box = rectOf(D.pdf, hit, Math.min(400, nameOf(el).replace(/[^a-z0-9]/gi, "").length));
    const f = D.pdfFrames[hit.page];
    if (!box || !f) return;
    const hl = document.createElement("div");
    hl.className = "pdfhl";
    Object.assign(hl.style, { left: `${box.x * f.scale - 6}px`, top: `${box.y * f.scale - 5}px`, width: `${box.w * f.scale + 12}px`, height: `${box.h * f.scale + 10}px` });
    f.fig.append(hl);
    const body = host.closest(".pvbody");
    if (body && !quiet) body.scrollTo({ top: f.fig.offsetTop + box.y * f.scale - body.clientHeight / 3, behavior: "smooth" });
  }

  function renderPreview() {
    const pane = $("#d-preview"), center = $("#d-center");
    pane.hidden = D.mode === "edit";
    center.className = `dcenter ${D.mode}`;
    if (D.mode === "edit") return;
    const p = D.preview || {}, f = fmtOf(D.name);
    const head = `<div class="pvh"><b>${icon("eye", "sm")}The real ${esc(f.label.toLowerCase())}</b><span>${p.building ? '<span class="spin sm"></span>Updating…' : p.fresh ? `Up to date${p.pages ? ` · ${p.pages} page${p.pages === 1 ? "" : "s"}` : ""}` : p.files && p.files.length ? "Out of date" : ""}</span><div class="spacer"></div><button class="btn sm ghost" data-d="rebuild-preview" title="Rebuild the preview">${icon("arrows-clockwise", "sm")}</button></div>`;
    let body;
    if (f.kind === "deck") body = `<div class="pvempty">${icon("presentation")}<b>Decks open in PowerPoint or Keynote</b><span>Export the deck to get the editable slides.</span><button class="btn sm" data-d="export">${icon("export", "sm")}Export the deck…</button></div>`;
    else if (p.error) body = `<div class="pvempty">${icon("warning-circle")}<b>The preview couldn't be built</b><span>${esc(/stray|not in content/i.test(p.error) ? "A number in this layout isn't in the approved words. Ask the assistant to fix it, or undo the last change." : "Something in this layout stopped the build. Undo the last change, or ask the assistant.")}</span></div>`;
    else if (!p.files || !p.files.length) body = `<div class="pvempty">${p.building ? '<div class="spin"></div><b>Building the real file…</b><span>This takes a few seconds the first time.</span>' : `${icon("eye")}<b>No preview yet</b><button class="btn sm" data-d="rebuild-preview">Build the preview</button>`}</div>`;
    else if (/\.pdf$/.test(p.files[0])) body = `<div class="pvpages" id="d-pages"><div class="pvempty"><div class="spin"></div></div></div>`;
    else if (p.files.some(x => /\.html$/.test(x))) body = `<iframe class="pvhtml" sandbox="" src="${pfile(slug, p.files.find(x => /\.html$/.test(x)))}?v=${Math.round(p.at || Date.now())}" title="Preview"></iframe>`;
    else body = `<div class="pvframes">${p.files.filter(x => /\.png$/.test(x)).map((x, i) => `<figure><img src="${pfile(slug, x)}?v=${Math.round(p.at || Date.now())}" alt=""><figcaption>${i + 1}</figcaption></figure>`).join("")}</div>`;
    pane.innerHTML = head + `<div class="pvbody${p.building && p.files && p.files.length ? " stale" : ""}">${body}</div>`;
    if ($("#d-pages")) drawPdf();
  }

  // ---- checks: what a preflight would flag ----------------------------------------------------------------------------------
  function checks() {
    const out = [];
    if (!D.root) return out;
    const blocks = blocksOf().filter(b => parentOk(b));
    blocks.forEach((b, i) => {
      if (!isHeading(b)) return;
      const next = blocks[i + 1];
      if (!next) out.push({ id: b.getAttribute("data-block"), text: `"${clip(nameOf(b), 36)}" is the last thing on the page, with nothing under it.` });
      else if (isHeading(next)) out.push({ id: b.getAttribute("data-block"), text: `"${clip(nameOf(b), 36)}" has nothing under it before the next heading.` });
    });
    const p = D.preview || {};
    const liveSplits = D.view === "live" && D.live && D.live.pages && !D.live.pages.estimated ? D.live.pages.splits.map(s => { const b = boardBlock(s.block); return b && !isHeading(b) ? { id: s.block, text: `"${clip(nameOf(b), 34)}" runs over from page ${s.page} onto page ${s.page + 1}.` } : null; }).filter(Boolean) : null;
    for (const s of liveSplits || D.splits || []) out.push(s);
    for (const w of p.warnings || []) out.push({ text: w });
    if (p.error) out.push({ text: "The real file couldn't be built from this layout." });
    return out;
  }

  // ---- comments on the layout ------------------------------------------------------------------------------------------------
  const anchorText = el => nameOf(el).replace(/\s+/g, " ").trim().slice(0, 120);
  const sameText = (a, b) => { const x = String(a || "").slice(0, 60), y = String(b || "").slice(0, 60); return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x)); };
  const mine = () => (D.comments || []).filter(c => c.target.kind === "layout" && c.target.format === D.name);
  // The block a comment was left on: found again by its words, else by where it was.
  function blockFor(c) {
    if (!c || !D.root) return null;
    const blocks = blocksOf();
    const own = blocks.find(b => b.getAttribute("data-block") === c.target.block);
    if (own && sameText(anchorText(own), c.target.anchor)) return own;
    return blocks.find(b => anchorText(b) === String(c.target.anchor || "").slice(0, 120)) || blocks.find(b => sameText(anchorText(b), c.target.anchor)) || own || null;
  }
  const openFor = b => mine().filter(c => !c.resolved && blockFor(c) === b);
  function pins() {
    if (!D.root) return;
    D.root.querySelectorAll("[data-studio-pin]").forEach(e => e.removeAttribute("data-studio-pin"));
    const open = mine().filter(c => !c.resolved);
    open.forEach(c => { const b = blockFor(c); if (b) b.setAttribute("data-studio-pin", String((+b.getAttribute("data-studio-pin") || 0) + 1)); });
    livePins();
    const btn = $("#d-comments");
    if (btn) { btn.querySelector(".n").textContent = open.length ? String(open.length) : ""; btn.classList.toggle("on", open.length > 0); }
  }
  D.onComments = list => { D.comments = list; pins(); layers(); const d = $("#d-insp .ccomp textarea"); if (d) d.value = ""; design(); };
  function commentBox(b) {
    const list = mine().filter(c => blockFor(c) === b && (!c.resolved || D.showResolved));
    const target = JSON.stringify({ kind: "layout", format: D.name, block: b.getAttribute("data-block"), anchor: anchorText(b), label: kindOf(b).name });
    return `<section id="d-com"><div class="ph2"><b>${icon("chat-circle", "sm")}Comments</b><span>${list.filter(c => !c.resolved).length || ""}</span></div>
      <div class="cslot dcom" data-ctarget="${esc(target)}">${ctx.threadsHtml(list)}<button class="btn sm" data-cm="new">${icon("plus", "sm")}Add a comment <kbd>C</kbd></button></div></section>`;
  }
  function pageComments() {
    const all = mine(), open = all.filter(c => !c.resolved), done = all.length - open.length;
    return `<section id="d-com-list"><div class="ph2"><b>${icon("chat-circle", "sm")}Comments</b><span>${open.length ? `${open.length} open` : "None open"}</span></div>
      ${open.length ? `<div class="ocom">${open.map(c => `<button data-d="goto-comment" data-v="${esc(c.id)}"><span class="av">${esc((c.author || "You").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase())}</span><span><b>${esc(c.author || "You")}</b> <em>· ${esc(c.target.label || "a block")}</em><span class="t">${esc(c.text)}</span></span></button>`).join("")}</div>` : `<p class="small muted">Select a block and press C to leave a comment for the team. Comments stay with the piece's folder.</p>`}
      ${done ? `<button class="btn sm ghost" data-d="show-resolved">${D.showResolved ? "Hide" : "Show"} ${done} resolved</button>` : ""}</section>`;
  }
  // The picture: one of the piece's own, or a new one; and where it stays in view when the brand crops it.
  function pictureBox(img, b) {
    const tag = b ? ((b.querySelector(":scope > [data-wire-tag]") || {}).textContent || "").toLowerCase() : "";
    const meta = Object.keys(D.focus || {}).includes(img) || (D.page && (D.page.image === img || D.page.mastImage === img));
    const cropped = /hero|gallery|cover|media/.test(tag) || meta || !b;
    const f = D.focus && /^\d{1,3}% \d{1,3}%$/.test(D.focus[img] || "") ? D.focus[img] : "50% 50%";
    const [fx, fy] = f.split(" ");
    const others = (D.images || []).filter(x => `images/${x.name}` !== img);
    return `<section><div class="ph2"><b>${icon("image", "sm")}Picture</b><span>${esc(img.split("/").pop())}</span></div>
      ${cropped ? `<button class="imgprev focal" data-d="focus" data-v="${esc(img)}" title="Click where the picture should stay in view when it's cropped"><img src="${pfile(slug, `formats/${img}`)}" alt="" data-fallback-icon="image"><i class="fpt" style="left:${fx};top:${fy}"></i></button>
        <div class="row"><span class="small muted" style="flex:1">Focal point ${esc(f)}. Click the picture to move it.</span>${D.focus && D.focus[img] ? `<button class="btn sm ghost" data-d="focus-reset" data-v="${esc(img)}">Reset</button>` : ""}</div>`
      : `<div class="imgprev"><img src="${pfile(slug, `formats/${img}`)}" alt="" data-fallback-icon="image"></div>`}
      ${others.length ? `<div class="field"><span class="lb">Swap for one of this piece's pictures</span><div class="imgpick">${others.slice(0, 9).map(x => `<button data-d="pick-image" data-v="${esc(x.name)}" data-old="${esc(img)}" title="${esc(x.name)}"><img src="${pfile(slug, x.rel)}" alt=""></button>`).join("")}</div></div>` : ""}
      <button class="btn sm" data-d="replace-image" data-v="${esc(img)}">${icon("upload-simple", "sm")}Choose another file…</button></section>`;
  }

  // ---- layers (left) and design (right) -------------------------------------------------------------------------------
  function panels() { layers(); design(); }
  function layers() {
    const el = $("#d-layers");
    if (!el || !D.root) return;
    const blocks = blocksOf();
    const selBlock = D.sel ? D.sel.closest("[data-block]") : null;
    let inSection = null;
    const rows = [];
    for (const b of blocks) {
      const k = kindOf(b), id = b.getAttribute("data-block");
      if (k.heading && parentOk(b)) inSection = id;
      else if (locked(b) || !parentOk(b)) inSection = null;
      const child = !k.heading && inSection && parentOk(b);
      if (child && D.collapsed.has(inSection)) continue;
      const fl = k.frame ? b.querySelector(".wfl") : null;
      const frameName = fl ? fl.textContent.split("·")[0].trim() : "";
      const inner = k.frame ? clip(nameOf(b).replace(fl.textContent, "").trim(), 44) : "";
      const nc = openFor(b).length;
      const label = k.frame ? `<b>${esc(frameName)}</b>${inner ? `<i>${esc(inner)}</i>` : ""}` : k.heading ? `<b>${esc(clip(nameOf(b), 44))}</b>` : `<b>${esc(k.name)}</b><i>${esc(clip(nameOf(b), 44))}</i>`;
      rows.push(`<div class="ol${child ? " child" : ""}${k.heading ? " sec" : ""}${b === D.sel ? " on" : ""}${k.locked ? " locked" : ""}" data-ol="${esc(id)}" data-kind="block" draggable="${k.locked ? "false" : "true"}" title="${esc(nameOf(b))}">${k.heading ? `<button class="tw" data-tw="${esc(id)}" title="${D.collapsed.has(id) ? "Show" : "Hide"} the section's blocks">${icon(D.collapsed.has(id) ? "caret-right" : "caret-down", "sm")}</button>` : `<span class="gr">${icon("dots-six-vertical", "sm")}</span>`}${icon(k.icon, "sm")}<span class="lb">${label}</span>${nc ? `<span class="lc" title="${nc} open comment${nc === 1 ? "" : "s"}">${icon("chat-circle", "sm")}${nc}</span>` : ""}${k.locked ? `<span class="lk" title="Locked: retype it instead">${icon("lock-simple", "sm")}</span>` : ""}</div>`);
      if (b === selBlock) [...b.querySelectorAll("[data-item]")].filter(x => x.closest("[data-block]") === b).forEach(it => rows.push(`<div class="ol item${it === D.sel ? " on" : ""}" data-ol="${esc(it.getAttribute("data-item"))}" data-kind="item" draggable="true" title="${esc(nameOf(it))}"><span class="gr">${icon("dots-six-vertical", "sm")}</span>${icon("rows", "sm")}<span class="lb">${esc(clip(nameOf(it), 50))}</span></div>`));
    }
    el.innerHTML = `<div class="ph2"><b>Layers</b><span>${blocks.length}</span></div><div class="outline">${rows.join("")}</div><p class="small muted lhint">Drag to reorder. A section heading brings its blocks with it.</p>`;
    layerDrag(el);
  }
  function findEl(kind, id) { return D.root.querySelector(kind === "item" ? `[data-item="${CSS.escape(id)}"]` : `[data-block="${CSS.escape(id)}"]`); }
  function layerDrag(el) {
    let dragging = null;
    el.querySelectorAll("[data-tw]").forEach(t => t.addEventListener("click", e => { e.stopPropagation(); const id = t.dataset.tw; D.collapsed.has(id) ? D.collapsed.delete(id) : D.collapsed.add(id); layers(); }));
    el.querySelectorAll(".ol").forEach(r => {
      r.addEventListener("click", () => { const b = findEl(r.dataset.kind, r.dataset.ol); if (b) { select(b); reveal(b); } });
      r.addEventListener("dragstart", e => { dragging = r; r.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.dataset.ol); });
      r.addEventListener("dragend", () => { r.classList.remove("dragging"); el.querySelectorAll(".before,.after").forEach(x => x.classList.remove("before", "after")); dragging = null; });
      r.addEventListener("dragover", e => {
        if (!dragging || dragging === r || dragging.dataset.kind !== r.dataset.kind || r.classList.contains("locked")) return;
        e.preventDefault();
        const b = r.getBoundingClientRect(), before = e.clientY < b.top + b.height / 2;
        el.querySelectorAll(".before,.after").forEach(x => x.classList.remove("before", "after"));
        r.classList.add(before ? "before" : "after");
      });
      r.addEventListener("drop", e => {
        if (!dragging) return;
        e.preventDefault();
        const from = findEl(dragging.dataset.kind, dragging.dataset.ol), to = findEl(r.dataset.kind, r.dataset.ol);
        if (!from || !to || from === to || locked(to)) return;
        if (from.hasAttribute("data-item")) {
          if (from.parentElement !== to.parentElement) { toast("Items move within their own row."); return; }
          snapshot(); r.classList.contains("before") ? to.before(from) : to.after(from); D.itemMoved = true;
          D.label = `Moved "${clip(nameOf(from), 40)}"`;
        } else if (!dropInto(from, to, r.classList.contains("before") ? "before" : "after")) return;
        select(from);
        changed();
      });
    });
  }

  async function design() {
    const el = $("#d-insp");
    if (!el || !D.root) return;
    const draft = el.querySelector(".ccomp textarea");
    if (draft && draft.value.trim() && !D.forceDesign) { D.designLater = true; return; }
    D.designLater = false;
    const f = fmtOf(D.name);
    const pending = (D.pending || []).filter(p => p.format === D.name);
    const found = checks();
    const checkBox = `<section><div class="ph2"><b>${icon(found.length ? "warning-circle" : "check-circle", "sm")}Checks</b><span>${found.length ? found.length : "All clear"}</span></div>${found.length ? `<div class="checklist">${found.map(c => `<button class="ck" ${c.id ? `data-d="goto" data-v="${esc(c.id)}"` : "disabled"}>${icon("warning-circle", "sm")}<span>${esc(c.text)}</span></button>`).join("")}</div>` : `<p class="small muted">No empty sections or stranded headings${D.preview && D.preview.fresh ? ", and the real file built cleanly" : ""}.</p>`}</section>`;
    const stopBox = D.stop ? `<section class="warnbox">${icon("warning-circle")}<div><b>${/would be removed/.test(D.stop.text) ? "That would delete most of the layout" : "This layout changed while you were editing"}</b><span>${/would be removed/.test(D.stop.text) ? "Nothing was saved. Delete them anyway, or undo." : "Someone (or the assistant) changed this format. Reload it to carry on from the latest."}</span><div class="row">${/would be removed/.test(D.stop.text) ? `<button class="btn sm dangerfill" data-d="confirm-removals">Delete them</button><button class="btn sm" data-d="undo">Undo</button>` : `<button class="btn sm" data-d="reload">Reload the layout</button>`}</div></div></section>` : "";
    const pend = pending.length ? `<section class="warnbox">${icon("info")}<div><b>${pending.length === 1 ? "An edit with a number" : pending.length + " edits with numbers"} waiting</b><span>Numbers go through Prism's number check against the approved words before they change.</span><div class="row"><button class="btn sm primary" data-d="pending-send">${icon("sparkle", "sm")}Send to Prism</button></div></div></section>` : "";
    if (!D.sel && !D.imgSel) {
      const pg = D.page || {};
      const lays = D.layouts || [];
      el.innerHTML = stopBox + pend + `<section><div class="ph2"><b>Page</b><span>${esc(PAGE[D.name] || PAGE[f.kind] || f.describe)}</span></div>
        ${lays.length ? `<div class="field"><span class="lb">Layout</span><div class="lays">${lays.map(l => `<button class="lay${(pg.layout || "standard") === l.id ? " on" : ""}" data-d="layout" data-v="${esc(l.id)}" title="${esc(l.use)}"><svg viewBox="0 0 48 46">${LAYOUT_ART[l.id] || LAYOUT_ART.standard}</svg><span>${esc(l.name)}</span></button>`).join("")}</div><p class="small muted" id="d-laynote">${esc((lays.find(l => l.id === (pg.layout || "standard")) || {}).use || "")}</p></div>` : ""}
        ${f.kind === "sheet" && !/^(brochure|5x7)/.test(D.name) ? `<div class="field"><span class="lb">Title band</span><div class="seg wide">${[["", "Regular"], ["small", "Small"], ["x-small", "Slim"]].map(([v, l]) => `<button data-d="hero" data-v="${v}" class="${(pg.hero || "") === v ? "on" : ""}">${l}</button>`).join("")}</div></div>` : ""}
        <p class="small muted">Select a block on the page or in Layers to change it. Double-click words to retype them.</p></section>
        ${checkBox}
        ${pageComments()}
        <section><details class="kdet"><summary><b>${icon("keyboard", "sm")}Keyboard shortcuts</b><span>?</span></summary><div class="keys small"><span>Select</span><kbd>Click</kbd><span>Retype</span><kbd>Double-click</kbd><span>Reorder</span><kbd>Drag</kbd><span>Move</span><kbd>Alt+↑ Alt+↓</kbd><span>Delete</span><kbd>Delete</kbd><span>Undo</span><kbd>${mod}Z</kbd><span>Zoom to fit</span><kbd>Shift+1</kbd><span>Zoom</span><kbd>${mod}+ ${mod}−</kbd><span>Pan</span><kbd>Space+drag</kbd><span>Comment</span><kbd>C</kbd></div></details></section>`;
      return;
    }
    const b = D.sel ? (D.sel.closest("[data-block]") || D.sel) : null;
    const k = D.sel ? kindOf(D.sel) : { name: "Image", icon: "image" };
    const blockId = b ? b.getAttribute("data-block") : null;
    const imgPath = D.imgSel || (b && b.querySelector("[data-image]") ? b.querySelector("[data-image]").getAttribute("data-image") : null);
    const links = b ? [...b.querySelectorAll("a.wlink")].map(a => ({ text: a.textContent.trim(), url: (a.nextElementSibling && a.nextElementSibling.hasAttribute("data-url") ? a.nextElementSibling.textContent : a.getAttribute("href")) || "" })) : [];
    const sec = D.sel && isHeading(D.sel) ? sectionOf(D.sel).length - 1 : 0;
    el.innerHTML = stopBox + pend + `<section><div class="ph2"><b>${icon(k.icon, "sm")}${esc(k.name)}</b>${k.locked ? `<span>${icon("lock-simple", "sm")}Locked</span>` : sec ? `<span>${sec} block${sec === 1 ? "" : "s"} in this section</span>` : ""}</div>${D.sel ? `<p class="small sel-text">${esc(clip(nameOf(D.sel), 160))}</p>` : ""}</section>
      <section id="d-vars"></section>
      ${imgPath ? pictureBox(imgPath, b) : ""}
      ${links.length ? `<section><div class="ph2"><b>Links</b></div>${links.map(l => `<div class="linkrow"><span>${esc(l.text)}</span><code>${esc(l.url)}</code></div>`).join("")}<p class="small muted">To change an address, double-click its link on the page and retype it.</p></section>` : ""}
      ${D.sel ? `<section><div class="ph2"><b>Arrange</b></div><div class="row"><button class="btn sm" data-d="up" ${k.locked ? "disabled" : ""}>${icon("arrow-up", "sm")}Up</button><button class="btn sm" data-d="down" ${k.locked ? "disabled" : ""}>${icon("arrow-down", "sm")}Down</button><button class="btn sm" data-d="edit">${icon("pencil-simple", "sm")}Edit words</button>${k.locked ? "" : `<button class="btn sm danger" data-d="delete">${icon("trash", "sm")}Delete</button>`}</div>${sec ? `<p class="small muted">Moving this heading moves its whole section.</p>` : ""}</section>
      <section><div class="ph2"><b>Ask Prism</b></div><div class="asks">${["Make this shorter", "Turn this into a quote", "Split into a list"].map(a => `<button data-d="ask" data-v="${esc(a)}">${icon("sparkle", "sm")}${esc(a)}</button>`).join("")}</div></section>` : ""}
      ${b ? commentBox(b) : ""}
      ${checkBox}`;
    if (imgPath && !D.images) call("board:images", slug).then(list => { D.images = list || []; if (D.sel === b || D.imgSel) design(); }).catch(() => {});
    if (blockId && !locked(b)) {
      const v = await call("board:variants", slug, D.name, blockId).catch(() => null);
      const box = el.querySelector("#d-vars");
      if (box && v) box.innerHTML = `<div class="ph2"><b>${icon("palette", "sm")}Brand options</b><span>what this brand allows</span></div>${v.groups.map(g => `<div class="field"><span class="lb">${esc(g.label)}</span><div class="seg wide">${g.options.map(([val, l]) => `<button data-d="variant" data-k="${esc(g.key)}" data-v="${esc(val)}" class="${g.value === val ? "on" : ""}">${esc(l)}</button>`).join("")}</div></div>`).join("")}`;
      else if (box) box.remove();
    } else { const box = el.querySelector("#d-vars"); if (box) box.remove(); }
  }

  async function formatChange(p, ok) {
    status("saving", "Applying…");
    const keepSel = D.sel ? (D.sel.getAttribute("data-block") || D.sel.getAttribute("data-item")) : null;
    try {
      const r = await p;
      if (r && (r.needs || r.canceled)) { status("saved", "All changes saved"); return r; }
      if (r && r.snapshot) D.snaps.push(r.snapshot);
      await load(D.name, { keepScroll: true, keepSel });
      if (D.live) pill("Updating the real page…");
      status("saved", ok);
      return r;
    } catch (e) { status("error", "Not changed"); toast(e.message, "error"); return null; }
  }

  // ---- toolbar and panel actions ------------------------------------------------------------------------------------------
  const onResize = () => { if (shown()) fit(D.autoFit ? "fit" : D.zoom); };
  const cleanup = () => { if (D.pdf) { closePdf(D.pdf); D.pdf = null; } document.removeEventListener("keydown", keys); document.removeEventListener("keyup", keyup); window.removeEventListener("resize", onResize); };
  view.addEventListener("click", async e => {
    const b = e.target.closest("[data-d]");
    if (!b) return;
    const a = b.dataset.d;
    try {
      if (a === "back") { clearTimeout(D.timer); if (dirty()) await save(); cleanup(); ctx.back(); }
      else if (a === "fmt") { if (b.dataset.v !== D.name) { clearTimeout(D.timer); if (dirty()) await save(); D.stop = null; D.zoom = null; await load(b.dataset.v); } }
      else if (a === "mode") { D.mode = b.dataset.v; $("#d-zoom").hidden = D.mode === "preview"; view.querySelectorAll("#d-mode button").forEach(x => x.classList.toggle("on", x.dataset.v === D.mode)); renderPreview(); refreshPreview(false); setTimeout(() => fit("fit"), 30); }
      else if (a === "zoommenu") zoomMenu(b);
      else if (a === "undo") undo();
      else if (a === "export") { clearTimeout(D.timer); if (dirty()) await save(); ctx.exportDialog(slug, D.name); }
      else if (a === "confirm-removals") { D.stop = null; save({ confirmRemovals: true }); }
      else if (a === "reload") { D.stop = null; D.undo = []; D.liveUndo = []; await load(D.name); }
      else if (a === "up") move(D.sel, -1);
      else if (a === "down") move(D.sel, 1);
      else if (a === "delete") remove(D.sel);
      else if (a === "edit") editSel();
      else if (a === "goto") { const el = findEl("block", b.dataset.v); if (el) { select(el); reveal(el); [el, ...liveOf(el)].forEach(x => { x.setAttribute("data-studio-flag", ""); setTimeout(() => x.removeAttribute("data-studio-flag"), 1600); }); } }
      else if (a === "variant") { const id = (D.sel.closest("[data-block]") || D.sel).getAttribute("data-block"); await formatChange(b.dataset.k === "heading" ? call("board:heading", slug, D.name, id, b.dataset.v) : call("board:variant", slug, D.name, id, b.dataset.k, b.dataset.v), "Style changed"); }
      else if (a === "pick-image") { const r = await formatChange(call("board:image", slug, D.name, b.dataset.old, b.dataset.v), "Picture changed"); if (r) { D.images = null; D.imgSel = `images/${b.dataset.v}`; design(); } }
      else if (a === "focus") {
        const r = b.getBoundingClientRect(), x = Math.round(Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100))), y = Math.round(Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100)));
        const img = b.dataset.v;
        await formatChange(call("board:focus", slug, D.name, img, `${x}% ${y}%`), "Focal point set");
        D.imgSel = img; design();
      }
      else if (a === "focus-reset") { const img = b.dataset.v; await formatChange(call("board:focus", slug, D.name, img, ""), "Focal point cleared"); D.imgSel = img; design(); }
      else if (a === "comments") { select(null); setTimeout(() => { const c = $("#d-com-list"); if (c) c.scrollIntoView({ block: "start", behavior: "smooth" }); }, 30); }
      else if (a === "goto-comment") { const el = blockFor((D.comments || []).find(c => c.id === b.dataset.v)); if (el) { select(el); reveal(el); } }
      else if (a === "show-resolved") { D.showResolved = !D.showResolved; design(); }
      else if (a === "hero") await formatChange(call("board:front", slug, D.name, "hero", b.dataset.v), "Title band changed");
      else if (a === "layout") {
        const r = await formatChange(call("board:layout", slug, D.name, b.dataset.v), "Layout changed");
        if (r && r.needs) {
          const l = (D.layouts.find(x => x.id === b.dataset.v) || {}).name || b.dataset.v;
          const note = $("#d-laynote");
          if (note) note.innerHTML = `${esc(l)} needs ${esc(r.needs)}. <a data-d="ask-layout" data-v="${esc(b.dataset.v)}">Ask Prism to rearrange the page</a>`;
        }
      }
      else if (a === "ask-layout") ctx.say(`Rearrange the ${D.name} in the ${b.dataset.v} layout.`);
      else if (a === "replace-image") { const r = await formatChange(call("board:image", slug, D.name, b.dataset.v), "Image replaced"); if (r && r.canceled) status("saved", "All changes saved"); }
      else if (a === "ask") { const what = clip(nameOf(D.sel), 80); ctx.say(`In the ${D.name} layout, the block that starts "${what}": ${b.dataset.v.toLowerCase()}.`); toast("Sent to the assistant. The layout refreshes when it's done."); }
      else if (a === "pending-send") { const list = (D.pending || []).filter(p => p.format === D.name); ctx.say(`Design-mode edits in Prism Studio that change numbers, for the number check and the approved words:\n${list.map(p => `- ${p.format} ${p.block}: "${p.was}" → "${p.now}"`).join("\n")}`); await call("board:pendingClear", slug, D.name); D.pending = await call("board:pending", slug); design(); toast("Sent to the assistant"); }
      else if (a === "rebuild-preview") { call("preview:build", slug, D.name); }
    } catch (err) { toast(err.message, "error"); }
  });
  function zoomMenu(btn) {
    document.querySelectorAll(".ctx").forEach(m => m.remove());
    const m = document.createElement("div"); m.className = "ctx";
    const items = [["fit", "Zoom to fit", "Shift+1"], [0.5, "50%", ""], [0.75, "75%", ""], [1, "100%", `${mod}0`], [1.5, "150%", ""], [2, "200%", ""]];
    m.innerHTML = items.map(([v, l, k], i) => `<button data-z="${i}"><span>${l}</span>${k ? `<kbd>${k}</kbd>` : ""}</button>`).join("");
    document.body.append(m);
    const r = btn.getBoundingClientRect();
    m.style.left = r.left + "px"; m.style.top = r.bottom + 4 + "px";
    const off = () => { m.remove(); document.removeEventListener("mousedown", out, true); };
    const out = e => { if (!m.contains(e.target)) off(); };
    setTimeout(() => document.addEventListener("mousedown", out, true));
    m.addEventListener("click", e => { const z = e.target.closest("[data-z]"); if (z) { off(); fit(items[+z.dataset.z][0]); } });
  }
  document.addEventListener("keydown", keys);
  document.addEventListener("keyup", keyup);
  window.addEventListener("resize", onResize);
  view.querySelector(`#d-mode [data-v="edit"]`).classList.add("on");
  await load(D.name);
  if (opts.comment) { const el = blockFor((D.comments || []).find(c => c.id === opts.comment)); if (el) { select(el); reveal(el, false); } }
  return D;
}

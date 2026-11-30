// Design mode in Studio: the kit's wireframe board for each format, edited in place. Click selects a block (or an item in a
// row), double-click retypes its words, drag or the outline reorders, Delete removes. Save puts the edited board through
// the kit's wire-diff, which applies moves and removals to the format file and vets it; the wording changes it reports
// go to Claude (or Cowork), as in the canvas's design session.
const EDIT_CSS = `
[data-block],[data-item]{cursor:pointer}
[data-block]:hover{outline:1px dashed #8d98ff;outline-offset:4px}
[data-studio-sel]{outline:2px solid #3b4bd8 !important;outline-offset:4px}
[data-studio-drop=before]{box-shadow:0 -4px 0 #3b4bd8 !important}
[data-studio-drop=after]{box-shadow:0 4px 0 #3b4bd8 !important}
[data-studio-dragging]{opacity:.35}
[contenteditable=true]{outline:2px solid #2a9d6f !important;outline-offset:2px;cursor:text;background:#f2fbf6}
`;
const TEXT_SEL = "p,li,td,th,.wh,.wx,.wmeta-t,.wmeta-e,.wmeta-s,[data-url],.wbtn,figcaption,blockquote";
const STUDIO_ATTRS = ["data-studio-sel", "data-studio-drop", "data-studio-dragging", "contenteditable", "draggable", "spellcheck"];

// A board as markup with nothing that could run: no script, frame or object elements, no on* handlers, no javascript: links.
function clean(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,link,meta,base").forEach(e => e.remove());
  doc.querySelectorAll("*").forEach(e => {
    for (const a of [...e.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src|xlink:href|action|formaction)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) e.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}

export async function openDesign(ctx, slug, wanted) {
  const { call, toast, icon, esc } = ctx;
  let piece = await call("piece:get", slug);
  const fmts = piece.formats.filter(f => f.kind && f.kind !== "motion");
  if (!fmts.length) { toast("This piece has no format files to design yet."); return null; }
  const D = { name: fmts.some(f => f.name === wanted) ? wanted : fmts[0].name, doc: null, root: null, original: "", undo: [], sel: null, zoom: null, w: 816, h: 1056, report: null, busy: false, dragEl: null };
  const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";

  const app = document.getElementById("app");
  app.innerHTML = `<div class="design">
    <div class="dtool">
      <button class="btn ghost" data-d="back">${icon("arrow-left")}Back</button>
      <div class="ttl"><b>${esc(piece.title)}</b><span>Design mode · <span id="d-status">loading</span></span></div>
      <div class="seg" id="d-tabs">${fmts.map(f => `<button data-d="fmt" data-v="${esc(f.name)}">${esc(f.label)}</button>`).join("")}</div>
      <div class="spacer"></div>
      <button class="btn sm icon" data-d="zoom" data-v="-1" title="Zoom out">${icon("minus", "sm")}</button><span id="d-zoom" class="small muted" style="width:42px;text-align:center"></span><button class="btn sm icon" data-d="zoom" data-v="1" title="Zoom in">${icon("plus", "sm")}</button>
      <button class="btn sm icon" data-d="undo" title="Undo (${mod}Z)">${icon("arrow-counter-clockwise", "sm")}</button>
      <button class="btn sm" data-d="discard">Discard</button>
      ${piece.canvas ? `<button class="btn sm" data-d="canvas" title="Open this piece's canvas on claude.ai">${icon("arrow-square-out", "sm")}Claude Design</button>` : ""}
      <button class="btn primary sm" data-d="save" id="d-save">${icon("floppy-disk", "sm")}Save changes</button>
    </div>
    <div class="dwork"><div class="stage" id="d-stage"></div><aside class="insp" id="d-insp"></aside></div></div>`;
  const $ = s => app.querySelector(s);

  const serialize = () => {
    if (!D.root) return "";
    const c = D.root.cloneNode(true);
    for (const a of STUDIO_ATTRS) { c.removeAttribute(a); c.querySelectorAll(`[${a}]`).forEach(e => e.removeAttribute(a)); }
    return c.outerHTML;
  };
  const dirty = () => D.root && serialize() !== D.original;
  const status = text => { $("#d-status").textContent = text; };
  const markDirty = () => { status(dirty() ? "unsaved changes" : "no changes"); $("#d-save").disabled = !dirty() || D.busy; };

  // ---- loading a board --------------------------------------------------------------------------------------------------
  async function load(name, { rebuild = false } = {}) {
    D.name = name; D.sel = null; D.undo = []; D.report = rebuild ? D.report : null;
    app.querySelectorAll("#d-tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === name));
    $("#d-stage").innerHTML = `<div class="loading"><div style="display:grid;gap:10px;justify-items:center"><div class="spin"></div><span>Opening the ${esc(name)} board…</span></div></div>`;
    status("loading");
    let board = await call("board:load", slug, name);
    if (rebuild || !board.exists || board.status !== "fresh") {
      status(board.exists ? "updating the board to match the format file" : "building the board");
      try { await call("board:build", slug, [name]); } catch (e) { $("#d-stage").innerHTML = `<div class="loading"><div class="banner">${icon("warning")}${esc(e.message)}</div></div>`; return; }
      board = await call("board:load", slug, name);
    }
    D.w = board.width; D.h = board.height;
    const frame = document.createElement("iframe");
    // Scripts are allowed only so drag-and-drop events reach Studio's own listeners: the frame inherits the window's
    // Content Security Policy (script-src 'self'), so nothing inline in a board can run, and the board is cleaned first.
    frame.setAttribute("sandbox", "allow-same-origin allow-scripts");
    frame.title = `${name} board`;
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${board.style}</style><style>${EDIT_CSS}</style></head><body>${clean(board.root)}</body></html>`;
    frame.style.width = D.w + "px"; frame.style.height = D.h + "px";
    const wrap = document.createElement("div"); wrap.className = "frame"; wrap.append(frame);
    const outer = document.createElement("div"); outer.append(wrap);
    $("#d-stage").innerHTML = ""; $("#d-stage").append(outer);
    await new Promise(r => frame.addEventListener("load", r, { once: true }));
    D.doc = frame.contentDocument;
    D.root = D.doc.querySelector("[data-wire-root]");
    D.frame = frame; D.wrap = wrap; D.outer = outer;
    D.original = serialize();
    wireUp();
    fit();
    outline();
    markDirty();
  }

  function fit(delta) {
    const avail = $("#d-stage").clientWidth - 56;
    if (delta) D.zoom = Math.max(0.25, Math.min(1.5, Math.round(((D.zoom || 1) + delta * 0.1) * 10) / 10));
    else if (D.zoom == null) D.zoom = Math.min(1, avail / D.w);
    const h = Math.max(D.h, D.doc ? D.doc.documentElement.scrollHeight : D.h);
    D.frame.style.height = h + "px";
    D.wrap.style.transform = `scale(${D.zoom})`;
    D.wrap.style.width = D.w + "px";
    D.outer.style.width = D.w * D.zoom + "px"; D.outer.style.height = h * D.zoom + "px";
    $("#d-zoom").textContent = Math.round(D.zoom * 100) + "%";
  }

  // ---- the board's own events -------------------------------------------------------------------------------------------
  const blocksOf = () => [...D.root.querySelectorAll("[data-block]")].filter(b => !b.parentElement.closest("[data-block]"));
  const parentOk = el => el.parentElement === D.root || el.parentElement.hasAttribute("data-wire-group");
  const locked = el => /^meta\./.test(el.getAttribute("data-block") || "");
  function snapshot() { D.undo.push(D.root.innerHTML); if (D.undo.length > 60) D.undo.shift(); }
  function select(el) {
    D.doc.querySelectorAll("[data-studio-sel]").forEach(e => e.removeAttribute("data-studio-sel"));
    D.sel = el || null;
    if (el) el.setAttribute("data-studio-sel", "");
    outline();
  }
  function stopEditing() {
    const ed = D.doc && D.doc.querySelector("[contenteditable=true]");
    if (ed) { ed.removeAttribute("contenteditable"); ed.removeAttribute("spellcheck"); markDirty(); outline(); }
  }
  function edit(t) {
    if (!t || t.closest("[data-wire-tag]")) return;
    stopEditing();
    snapshot();
    t.setAttribute("contenteditable", "true"); t.setAttribute("spellcheck", "true");
    t.focus();
    const r = D.doc.createRange(); r.selectNodeContents(t); r.collapse(false);
    const s = D.doc.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function move(el, dir) {
    if (!el) return;
    const sibs = [...el.parentElement.children].filter(c => c.hasAttribute(el.hasAttribute("data-item") ? "data-item" : "data-block"));
    const i = sibs.indexOf(el), j = i + dir;
    if (j < 0 || j >= sibs.length) return;
    snapshot();
    dir < 0 ? sibs[j].before(el) : sibs[j].after(el);
    afterChange();
  }
  function remove(el) {
    if (!el || locked(el)) { toast("The title, eyebrow and subtitle stay: retype them instead."); return; }
    snapshot();
    const next = el.nextElementSibling;
    el.remove();
    select(next && (next.hasAttribute("data-block") || next.hasAttribute("data-item")) ? next : null);
    afterChange();
  }
  function afterChange() { fit(); outline(); markDirty(); }

  function wireUp() {
    const doc = D.doc;
    blocksOf().forEach(b => { if (parentOk(b) && !locked(b)) b.setAttribute("draggable", "true"); });
    doc.addEventListener("click", e => {
      if (e.target.closest("[contenteditable=true]")) return;
      stopEditing();
      const it = e.target.closest("[data-item]"), bl = e.target.closest("[data-block]");
      select(it && D.sel && (D.sel === bl || D.sel.closest("[data-block]") === bl) ? it : bl);
      e.preventDefault();
    });
    doc.addEventListener("dblclick", e => { const t = e.target.closest(TEXT_SEL); if (t && t.closest("[data-block]")) { e.preventDefault(); edit(t); } });
    doc.addEventListener("keydown", keys);
    doc.addEventListener("paste", e => { if (!e.target.closest("[contenteditable=true]")) return; e.preventDefault(); doc.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s*\n\s*/g, " ")); });
    doc.addEventListener("drop", e => { if (e.target.closest("[contenteditable=true]")) e.preventDefault(); }, true);
    doc.addEventListener("input", () => markDirty());
    doc.addEventListener("focusout", e => { if (e.target.getAttribute && e.target.getAttribute("contenteditable") === "true") stopEditing(); });
    // Dragging blocks on the board.
    doc.addEventListener("dragstart", e => {
      const b = e.target.closest && e.target.closest("[data-block][draggable=true]");
      if (!b) return;
      D.dragEl = b; b.setAttribute("data-studio-dragging", "");
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", b.getAttribute("data-block"));
    });
    doc.addEventListener("dragover", e => {
      if (!D.dragEl) return;
      const t = e.target.closest && e.target.closest("[data-block]");
      doc.querySelectorAll("[data-studio-drop]").forEach(x => x.removeAttribute("data-studio-drop"));
      if (!t || t === D.dragEl || !parentOk(t)) return;
      e.preventDefault();
      const r = t.getBoundingClientRect();
      t.setAttribute("data-studio-drop", e.clientY < r.top + r.height / 2 ? "before" : "after");
    });
    doc.addEventListener("drop", e => {
      const t = doc.querySelector("[data-studio-drop]");
      if (!D.dragEl || !t) return;
      e.preventDefault();
      snapshot();
      t.getAttribute("data-studio-drop") === "before" ? t.before(D.dragEl) : t.after(D.dragEl);
      t.removeAttribute("data-studio-drop");
      select(D.dragEl);
      afterChange();
    });
    doc.addEventListener("dragend", () => { if (D.dragEl) D.dragEl.removeAttribute("data-studio-dragging"); D.dragEl = null; doc.querySelectorAll("[data-studio-drop]").forEach(x => x.removeAttribute("data-studio-drop")); });
  }

  function keys(e) {
    const editing = e.target.closest && e.target.closest("[contenteditable=true]");
    if (editing) {
      if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); stopEditing(); }
      return;
    }
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === "z") { e.preventDefault(); undo(); }
    else if ((e.metaKey || e.ctrlKey) && k === "s") { e.preventDefault(); save(); }
    else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowLeft")) { e.preventDefault(); move(D.sel, -1); }
    else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowRight")) { e.preventDefault(); move(D.sel, 1); }
    else if ((e.key === "Delete" || e.key === "Backspace") && D.sel) { e.preventDefault(); remove(D.sel); }
    else if (e.key === "Enter" && D.sel) { e.preventDefault(); edit(D.sel.querySelector(TEXT_SEL) || D.sel); }
    else if (e.key === "Escape") select(null);
  }
  function undo() {
    stopEditing();
    const prev = D.undo.pop();
    if (prev == null) return;
    D.root.innerHTML = prev;
    D.sel = null;
    blocksOf().forEach(b => { if (parentOk(b) && !locked(b)) b.setAttribute("draggable", "true"); });
    D.doc.querySelectorAll("[data-studio-sel],[contenteditable]").forEach(e => { e.removeAttribute("data-studio-sel"); e.removeAttribute("contenteditable"); });
    afterChange();
  }

  // ---- the inspector ----------------------------------------------------------------------------------------------------
  const labelOf = el => {
    const tag = el.querySelector(":scope > [data-wire-tag], :scope > .wfi > [data-wire-tag]");
    const kind = tag ? tag.textContent.trim().replace(/\s+/g, " ") : el.hasAttribute("data-item") ? "item" : /^meta\./.test(el.getAttribute("data-block")) ? el.getAttribute("data-block").slice(5) : "text";
    const clone = el.cloneNode(true);
    clone.querySelectorAll("[data-wire-tag],[data-url]").forEach(x => x.remove());
    clone.querySelectorAll("p,div,li,td,th,br,h1,h2,h3,h4").forEach(x => x.after(" "));
    return { kind, text: clone.textContent.replace(/\s+/g, " ").trim().slice(0, 90) || "(no words)" };
  };
  function outline() {
    const insp = $("#d-insp");
    if (!insp || !D.root) return;
    const blocks = blocksOf();
    const selBlock = D.sel ? D.sel.closest("[data-block]") : null;
    const row = (el, i, item) => {
      const { kind, text } = labelOf(el);
      const id = el.getAttribute(item ? "data-item" : "data-block");
      return `<div class="ol${item ? " item" : ""}${el === D.sel ? " on" : ""}${locked(el) ? " locked" : ""}" data-ol="${esc(id)}" data-kind="${item ? "item" : "block"}" draggable="${locked(el) ? "false" : "true"}"><span class="gr">${icon("dots-six-vertical", "sm")}</span><span class="lb">${esc(text)}</span><span class="ty">${esc(kind.split("·").pop().trim().slice(0, 18))}</span></div>`;
    };
    const items = selBlock ? [...selBlock.querySelectorAll("[data-item]")].filter(x => x.closest("[data-block]") === selBlock) : [];
    const sel = D.sel ? labelOf(D.sel) : null;
    const rep = D.report;
    const groups = rep ? {
      applied: rep.report.filter(r => r.applied), claude: rep.report.filter(r => ["EDITED", "LINK", "ADDED", "REORDER", "NOT CARRIED"].includes(r.type)),
      stop: rep.report.filter(r => r.type === "STOP"), notes: rep.report.filter(r => ["VET", "NOTE", "WROTE", "NONE"].includes(r.type)),
    } : null;
    insp.innerHTML = `
      ${D.sel ? `<section><h4>${icon(D.sel.hasAttribute("data-item") ? "cards" : "squares-four", "sm")}${esc(sel.kind)}</h4><p class="small">${esc(sel.text)}</p>
        <div class="row"><button class="btn sm" data-d="up">${icon("arrow-up", "sm")}Up</button><button class="btn sm" data-d="down">${icon("arrow-down", "sm")}Down</button><button class="btn sm" data-d="edit">${icon("pencil-simple", "sm")}Edit words</button>${locked(D.sel) ? "" : `<button class="btn sm danger" data-d="delete">${icon("trash", "sm")}Delete</button>`}</div>
        <p class="small muted">Alt+↑/↓ moves · Enter edits · Delete removes · ${mod}Z undoes</p></section>`
      : `<section><h4>${icon("layout", "sm")}Edit the layout</h4><p class="small muted">Click a block to select it, double-click words to retype them, drag blocks into a new order. Save sends the board through Prism's read-back: moves and removals go straight into the format file, and wording changes go to Claude.</p></section>`}
      ${rep ? `<section><h4>${icon(groups.stop.length ? "warning" : "check-circle", "sm")}Last save</h4><div class="report">
        ${groups.stop.map(r => `<div class="rep stop"><b>STOP</b><span>${esc(r.text)}</span></div>`).join("")}
        ${groups.applied.map(r => `<div class="rep applied"><b>${esc(r.type)}</b><span>${esc(r.text)}</span></div>`).join("")}
        ${groups.claude.map(r => `<div class="rep claude"><b>${esc(r.type)}</b><span>${esc(r.text)}</span></div>`).join("")}
        ${groups.notes.map(r => `<div class="rep note"><b>${esc(r.type === "WROTE" ? "FILE" : r.type)}</b><span>${esc(r.text)}</span></div>`).join("")}</div>
        ${groups.claude.length ? `<p class="small">${groups.claude.length === 1 ? "One change needs" : `${groups.claude.length} changes need`} Prism's content lane (wording goes into content.md and every format that carries it).</p><div class="row">${ctx.S.claude.available ? `<button class="btn sm primary" data-d="to-claude">${icon("sparkle", "sm")}Send to Claude</button>` : ""}<button class="btn sm" data-d="to-cowork">${icon("copy", "sm")}Copy for Cowork</button></div>` : ""}
        ${groups.stop.length && /would be removed/.test(groups.stop[0].text) ? `<div class="row"><button class="btn sm danger" data-d="confirm-removals">Yes, remove them</button></div>` : ""}
        ${groups.stop.length && /changed after its board was built/.test(groups.stop[0].text) ? `<div class="row"><button class="btn sm" data-d="rebuild">Rebuild the board (drops these edits)</button></div>` : ""}</section>` : ""}
      <section><h4>${icon("list", "sm")}Blocks<span class="spacer"></span><span class="small muted">${blocks.length}</span></h4><div class="outline">${blocks.map((b, i) => row(b, i) + (b === selBlock ? items.map((it, j) => row(it, j, true)).join("") : "")).join("")}</div></section>
      <section><h4>${icon("hammer", "sm")}Files</h4><p class="small muted">Build this format with the brand's styles once the layout is right.</p><div class="row"><button class="btn sm" data-d="build">${icon("hammer", "sm")}Build ${esc(D.name)}</button><button class="btn sm" data-d="rebuild" title="Rebuild the board from the format file">${icon("arrows-clockwise", "sm")}Refresh board</button></div></section>`;
    outlineDrag(insp);
  }
  function findEl(kind, id) { return D.root.querySelector(kind === "item" ? `[data-item="${CSS.escape(id)}"]` : `[data-block="${CSS.escape(id)}"]`); }
  function outlineDrag(insp) {
    let dragging = null;
    insp.querySelectorAll(".ol").forEach(r => {
      r.addEventListener("click", () => { const el = findEl(r.dataset.kind, r.dataset.ol); if (el) { select(el); el.scrollIntoView({ block: "center", behavior: "smooth" }); } });
      r.addEventListener("dragstart", e => { dragging = r; r.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.dataset.ol); });
      r.addEventListener("dragend", () => { r.classList.remove("dragging"); insp.querySelectorAll(".before,.after").forEach(x => x.classList.remove("before", "after")); dragging = null; });
      r.addEventListener("dragover", e => {
        if (!dragging || dragging === r || dragging.dataset.kind !== r.dataset.kind) return;
        e.preventDefault();
        const b = r.getBoundingClientRect(), before = e.clientY < b.top + b.height / 2;
        insp.querySelectorAll(".before,.after").forEach(x => x.classList.remove("before", "after"));
        r.classList.add(before ? "before" : "after");
      });
      r.addEventListener("drop", e => {
        if (!dragging) return;
        e.preventDefault();
        const from = findEl(dragging.dataset.kind, dragging.dataset.ol), to = findEl(r.dataset.kind, r.dataset.ol);
        if (!from || !to || from === to) return;
        if (from.parentElement !== to.parentElement && !(parentOk(from) && parentOk(to))) { toast("Items move within their own row."); return; }
        if (locked(to) && r.classList.contains("before")) { toast("The title area stays at the top."); return; }
        snapshot();
        r.classList.contains("before") ? to.before(from) : to.after(from);
        select(from);
        afterChange();
      });
    });
  }

  // ---- saving -----------------------------------------------------------------------------------------------------------
  async function save(opts = {}) {
    stopEditing();
    if (!dirty() && !opts.confirmRemovals) { toast("Nothing to save."); return; }
    D.busy = true; markDirty(); status("reading the board back into the format file…");
    try {
      const r = await call("board:save", slug, D.name, serialize(), opts);
      D.report = r;
      if (r.code === 0) {
        const n = r.report.filter(x => x.applied).length;
        toast(n ? `Saved: ${n} layout ${n === 1 ? "change" : "changes"} applied to formats/${D.name}.md` : "Saved: nothing to rearrange in the format file");
        await load(D.name, { rebuild: false });
        D.report = r; outline();
      } else outline();
    } catch (e) { toast(e.message, "error"); }
    D.busy = false; markDirty();
  }
  function reportMessage() {
    const lines = D.report.report.filter(r => ["EDITED", "LINK", "ADDED", "REORDER", "NOT CARRIED"].includes(r.type)).map(r => `${r.type} ${r.text}`).join("\n");
    return `Design mode report from Prism Studio for ${slug}/formats/${D.name}.md. The moves and removals are already applied and vetted. Apply the rest as the design session does, then rebuild the board:\n\n${lines}`;
  }

  // ---- toolbar and inspector actions -------------------------------------------------------------------------------------
  async function leave() {
    if (dirty() && !(await confirmLeave())) return false;
    return true;
  }
  function confirmLeave() { return Promise.resolve(window.confirm ? window.confirm("Discard the unsaved changes on this board?") : true); }
  const view = app.querySelector(".design");
  const onResize = () => { if (D.frame) { D.zoom = null; fit(); } };
  const cleanup = () => { document.removeEventListener("keydown", keys); window.removeEventListener("resize", onResize); };
  view.addEventListener("click", async e => {
    const b = e.target.closest("[data-d]");
    if (!b) return;
    const a = b.dataset.d;
    try {
      if (a === "back") { if (await leave()) { cleanup(); ctx.back(); } }
      else if (a === "fmt") { if (b.dataset.v !== D.name && await leave()) load(b.dataset.v); }
      else if (a === "zoom") fit(+b.dataset.v);
      else if (a === "undo") undo();
      else if (a === "discard") { if (dirty()) { D.undo = []; await load(D.name); } }
      else if (a === "save") save();
      else if (a === "confirm-removals") save({ confirmRemovals: true });
      else if (a === "rebuild") { D.report = null; await load(D.name, { rebuild: true }); }
      else if (a === "canvas") call("open:external", piece.canvas);
      else if (a === "up") move(D.sel, -1);
      else if (a === "down") move(D.sel, 1);
      else if (a === "delete") remove(D.sel);
      else if (a === "edit") edit(D.sel.querySelector(TEXT_SEL) || D.sel);
      else if (a === "build") { if (dirty()) await save(); await call("kit:build", slug, [D.name]); toast(`Building ${D.name}…`); }
      else if (a === "to-claude") { ctx.say(reportMessage()); toast("Sent to Claude. The board refreshes when you reopen it."); }
      else if (a === "to-cowork") ctx.cowork(reportMessage());
    } catch (err) { toast(err.message, "error"); }
  });
  document.addEventListener("keydown", keys);
  window.addEventListener("resize", onResize);
  await load(D.name);
  return D;
}

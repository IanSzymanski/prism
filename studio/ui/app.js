// Prism Studio's window: the library of pieces, a piece's words, formats, files and history, the assistant beside it,
// and the dialogs. Technical detail (paths, file names, tool calls) stays out of sight unless Settings asks for it.
import { esc, $, $$, call, on, icon, pfile, ago, size, plural, STAGES, KIND_ICON, fileIcon, isImage, toast, debounce } from "./util.js";
import { render as md, chat as chatHtml, countChecks } from "./md.js";
import { openDesign } from "./design.js";

const GLYPH = '<svg viewBox="168.23 0 66.26 57.39" aria-hidden="true"><polygon fill="#769df8" points="217.42 9.86 209.46 23.64 218 28.57 234.49 0 201.28 0 201.28 9.86 217.42 9.86"/><polygon fill="#e7707f" points="218 28.57 209.46 23.64 201.36 37.67 193.22 23.57 184.68 28.5 201.36 57.39 218 28.57"/><polygon fill="#eaa440" points="185.3 9.86 201.28 9.86 201.28 0 168.23 0 184.68 28.5 193.22 23.57 185.3 9.86"/></svg>';
const OUTPUTS = [
  { fam: "Print", items: [["sheet", "Sheet", "Letter"], ["brochure", "Brochure", "Letter trifold"], ["5x7", "Card", "5 × 7 in"]] },
  { fam: "Presentation", items: [["deck", "Deck", "16:9"]] },
  { fam: "Social and email", items: [["social", "Posts", "1080 sq"], ["stories", "Story", "1080 × 1920"], ["carousel", "Carousel", "1080 × 1350"], ["email", "Email header", "600 wide"], ["html-email", "HTML email", "600 wide"]] },
  { fam: "Web and film", items: [["blog", "Blog post", "header 16:9"], ["web", "Web page", "WordPress"], ["illustration", "Web illustration", "animated"], ["motion", "Animated film", "made in Claude Motion"]] },
];
const PIECE_TYPES = ["Case study", "One-pager", "Announcement", "Event invite", "Guide", "Newsletter", "Report"];
const STAGE = Object.fromEntries(STAGES.map(s => [s.id, s]));

const S = {
  init: null, ws: null, name: null, pieces: [], org: { collections: [], pinned: [], archived: [] },
  view: "welcome", filter: { type: "all" }, sort: { key: "updated", dir: -1 }, layout: "grid",
  slug: null, piece: null, tab: "overview", claude: { available: false }, panel: { library: false, piece: true },
  brands: [], packages: [], live: {}, running: {}, tasks: new Map(), design: null, technical: false,
};
const defaultBrand = () => (S.brands.find(b => b.default) || {}).id || null;
const brandName = id => (S.brands.find(b => b.id === id) || {}).name || id || "";
const panelOpen = () => S.view === "piece" ? S.panel.piece : S.panel.library;
const stagePill = p => `<span class="pill st-${esc(p.stage)}"><i></i>${esc(p.stageLabel)}</span>`;
const tags = (p, page) => `${p.exportedUnapproved ? `<span class="tag warn loud" title="Files were exported while the words were not approved">Exported with unapproved words</span>` : p.needsSignoff && !page ? `<span class="tag warn" title="The words changed after v${p.approvedVersion} was approved">v${p.version} not approved</span>` : ""}${p.quick ? `<span class="tag quiet" title="Quick: made in one pass, with no proof step">Quick, no proof</span>` : ""}${p.checks && p.stage === "draft" ? `<span class="tag warn" title="Sentences the reviewer flagged for you to check">${plural(p.checks, "check")} open</span>` : ""}`;
const tech = s => S.technical ? s : "";
const finder = () => S.init.platform === "darwin" ? "Finder" : "folder";

// ---- boot ---------------------------------------------------------------------------------------------------------------
async function boot() {
  S.init = await call("app:init");
  document.body.classList.toggle("mac", S.init.platform === "darwin");
  S.claude = S.init.claude;
  S.layout = S.init.settings.view || "grid";
  S.technical = !!S.init.settings.technical;
  if (S.init.workspace) await enterWorkspace(S.init.workspace, S.init.name); else welcome();
  events();
}

async function enterWorkspace(ws, name) {
  S.ws = ws; S.name = name; S.view = "library"; S.slug = null; S.piece = null; S.filter = { type: "all" };
  shell();
  await refresh();
  call("kit:brands").then(b => { S.brands = b; renderSide(); renderContent(); }).catch(e => toast(e.message, "error"));
  call("kit:packages").then(p => { S.packages = p; }).catch(() => {});
}

// ---- welcome --------------------------------------------------------------------------------------------------------------
function welcome() {
  S.view = "welcome";
  const recent = (S.init.settings.recent || []);
  $("#app").innerHTML = `<div class="welcome"><div class="wcard">
    <div class="wlogo">${GLYPH}<span>Prism Studio</span></div>
    <div style="display:grid;gap:10px"><h1>Where should your work live?</h1><p class="lede">Studio keeps every piece in a folder on this computer: the material, the approved words, each format and the finished files. Pick a folder, or look around the sample first.</p></div>
    <div class="wacts">
      <button class="wact" data-act="ws-sample">${icon("sparkle")}<b>Explore a sample</b><span>A finished case study to click through</span></button>
      <button class="wact" data-act="ws-create">${icon("plus")}<b>New workspace</b><span>An empty folder in Documents</span></button>
      <button class="wact" data-act="ws-choose">${icon("folder-open")}<b>Open a folder</b><span>One you already use with Prism</span></button>
      <button class="wact" data-act="find-folders">${icon("magnifying-glass")}<b>Find my work</b><span>Look for Prism folders on this computer</span></button>
    </div>
    ${recent.length ? `<div style="display:grid;gap:6px"><h4>Recent</h4><div class="recent">${recent.map(r => `<button data-act="ws-open" data-path="${esc(r)}">${icon("folder")}<b>${esc(r.split(/[\\/]/).pop())}</b><span>${esc(r)}</span></button>`).join("")}</div></div>` : ""}
  </div></div>`;
}

// ---- shell ----------------------------------------------------------------------------------------------------------------
function shell() {
  const mod = S.init.platform === "darwin" ? "⌘" : "Ctrl ";
  $("#app").innerHTML = `<div class="shell">
    <aside class="side" id="side"></aside>
    <main class="main">
      <div class="top">
        <div class="search" id="search">${icon("magnifying-glass")}<input id="q" placeholder="Search pieces, files and words" autocomplete="off" spellcheck="false"><kbd>${mod}K</kbd><div class="results" id="results" hidden></div></div>
        <button class="btn ghost" style="margin-left:auto" data-act="open-any" title="Open a Prism file or folder from anywhere on this computer (${mod}O)">${icon("folder-open")}Open…</button>
        <button class="btn primary" data-act="new-piece" title="New piece (${mod}N)">${icon("plus")}New piece</button>
        <button class="btn ghost" data-act="toggle-claude" title="Show or hide the assistant (${mod}J)" id="ctoggle">${icon("sparkle")}Assistant</button>
      </div>
      <div class="content dropzone" id="content"></div>
    </main>
    <aside class="claude" id="claude"></aside>
  </div>`;
  searchBox();
  dropImport($("#content"));
  renderSide(); renderContent(); renderClaude();
}

async function refresh() {
  if (!S.ws) return;
  try { const r = await call("pieces:list"); S.pieces = r.pieces; S.org = r.org; } catch (e) { toast(e.message, "error"); }
  renderSide();
  if (S.view === "library") renderContent();
  if (S.view === "piece" && S.slug) await loadPiece(S.slug, true);
}

function counts() {
  const live = S.pieces.filter(p => !p.archived);
  const c = { all: live.length, pinned: live.filter(p => p.pinned).length, archive: S.pieces.length - live.length };
  for (const st of STAGES) c[st.id] = live.filter(p => p.stage === st.id).length;
  return c;
}

function renderSide() {
  const el = $("#side");
  if (!el) return;
  const c = counts(), f = S.filter;
  const nav = (type, value, ic, label, n, extra = "") => `<button class="nav${f.type === type && (f.value || null) === (value || null) && S.view === "library" ? " on" : ""}" data-act="filter" data-type="${type}" data-value="${esc(value || "")}" ${extra}>${ic}<span>${esc(label)}</span>${n != null ? `<span class="n">${n}</span>` : ""}</button>`;
  const dot = hue => `<i class="dot" style="background:${hue}"></i>`;
  const brands = [...new Set([...S.brands.map(b => b.id), ...S.pieces.map(p => p.brand).filter(Boolean)])];
  el.innerHTML = `
    <div class="brand">${GLYPH}<b>Prism Studio</b></div>
    <div class="wslabel">Workspace</div>
    <button class="wsbtn" data-act="ws-menu" title="${esc(S.ws)}">${icon("folder")}<span class="nm">${esc(S.name)}</span>${icon("caret-down", "sm")}</button>
    ${nav("all", "", icon("squares-four"), "All pieces", c.all)}
    ${nav("pinned", "", icon("push-pin"), "Pinned", c.pinned)}
    <div class="navh">Status</div>
    ${STAGES.map(s => nav("stage", s.id, dot(s.hue), s.label, c[s.id])).join("")}
    <div class="navh">Collections <button class="btn ghost sm icon" data-act="collection-new" title="New collection">${icon("plus", "sm")}</button></div>
    ${S.org.collections.length ? S.org.collections.map(col => nav("collection", col.id, icon("stack"), col.name, col.pieces.filter(s => S.pieces.some(p => p.slug === s && !p.archived)).length, `data-drop-collection="${esc(col.id)}"`)).join("") : `<p class="small muted" style="padding:2px 10px">Drag pieces here to group them.</p>`}
    ${brands.length ? `<div class="navh">Brands</div>${brands.map(b => nav("brand", b, icon("palette"), brandName(b), S.pieces.filter(p => !p.archived && (p.brand || defaultBrand()) === b).length)).join("")}` : ""}
    <div class="sidefoot">
      ${nav("archive", "", icon("archive"), "Archive", c.archive)}
      <button class="nav" data-act="settings">${icon("gear-six")}<span>Settings</span></button>
      <div class="cstat${S.claude.available ? " ok" : ""}" title="${S.claude.available ? "Claude Code is installed and works on your pieces" : "Messages are copied for you to paste into a Claude Cowork task"}"><i></i>${S.claude.available ? "Assistant connected" : "Assistant: copy mode"}</div>
    </div>`;
  $$("[data-drop-collection]", el).forEach(n => {
    n.addEventListener("dragover", e => { if (e.dataTransfer.types.includes("text/prism-slug")) { e.preventDefault(); n.classList.add("drop"); } });
    n.addEventListener("dragleave", () => n.classList.remove("drop"));
    n.addEventListener("drop", async e => {
      e.preventDefault(); n.classList.remove("drop");
      const slug = e.dataTransfer.getData("text/prism-slug");
      if (slug) { await org({ type: "collection.add", id: n.dataset.dropCollection, slug }); toast("Added to " + S.org.collections.find(c => c.id === n.dataset.dropCollection).name); }
    });
  });
}

// ---- library --------------------------------------------------------------------------------------------------------------
function visible() {
  const f = S.filter;
  let list = S.pieces.filter(p => f.type === "archive" ? p.archived : !p.archived);
  if (f.type === "pinned") list = list.filter(p => p.pinned);
  if (f.type === "stage") list = list.filter(p => p.stage === f.value);
  if (f.type === "collection") list = list.filter(p => p.collections.includes(f.value));
  if (f.type === "brand") list = list.filter(p => (p.brand || defaultBrand()) === f.value);
  const { key, dir } = S.sort;
  const val = p => key === "title" ? p.title.toLowerCase() : key === "stage" ? STAGES.findIndex(s => s.id === p.stage) : key === "brand" ? brandName(p.brand || defaultBrand()) : key === "formats" ? p.formats.length : p.updated;
  return list.sort((a, b) => (key === "updated" && (b.pinned - a.pinned)) || (val(a) > val(b) ? dir : val(a) < val(b) ? -dir : 0));
}
function libraryTitle() {
  const f = S.filter;
  if (f.type === "pinned") return "Pinned";
  if (f.type === "archive") return "Archive";
  if (f.type === "stage") return STAGE[f.value].label;
  if (f.type === "collection") return (S.org.collections.find(c => c.id === f.value) || {}).name || "Collection";
  if (f.type === "brand") return brandName(f.value);
  return "All pieces";
}
const thumb = p => p.thumb ? `<img loading="lazy" src="${pfile(p.slug, p.thumb)}" alt=""${/-board\.png$/.test(p.thumb) ? ' class="bd"' : /-preview\.png$|thumbs\/[^/]+\.png$/.test(p.thumb) ? ' class="pv"' : ""}>` : "";
// A piece with no picture yet gets a cover: its title set in the display face on its status colour.
const cover = p => p.stage === "new" ? `<div class="cover empty">${icon("note")}<span>Material only<br>nothing drafted yet</span></div>` : `<div class="cover" style="--h:${STAGE[p.stage].hue}"><span>${esc(p.title)}</span><em>${p.stage === "new" ? "Material only, nothing drafted yet" : p.formats.length ? plural(p.formats.length, "format") : "Words only, no layouts yet"}</em></div>`;

function renderLibrary() {
  const list = visible(), f = S.filter;
  const head = `<div class="lhead"><h1>${esc(libraryTitle())}</h1><span class="count">${plural(list.length, "piece")}</span><div class="spacer"></div>
    ${f.type === "collection" ? `<button class="btn ghost sm icon" data-act="collection-menu" data-id="${esc(f.value)}" title="Collection options">${icon("dots-three")}</button>` : ""}
    <div class="seg"><button class="${S.sort.key === "updated" ? "on" : ""}" data-act="sort" data-v="updated">Recent</button><button class="${S.sort.key === "title" ? "on" : ""}" data-act="sort" data-v="title">A to Z</button></div>
    <div class="seg"><button class="${S.layout === "grid" ? "on" : ""}" data-act="layout" data-v="grid" title="Grid">${icon("squares-four", "sm")}</button><button class="${S.layout === "list" ? "on" : ""}" data-act="layout" data-v="list" title="List">${icon("list", "sm")}</button></div></div>`;
  if (!list.length) {
    const none = !S.pieces.length;
    return head + `<div class="empty">${icon(none ? "sparkle" : "stack")}<h2>${none ? "No pieces yet" : "Nothing here yet"}</h2>
      <p>${none ? "Start a piece from your notes, a transcript or a document, open a Prism file you already have, or add the sample piece to look around." : f.type === "collection" ? "Drag pieces from All pieces onto this collection in the sidebar." : "Pieces show up here as they move through Prism."}</p>
      ${none ? `<div class="row"><button class="btn primary" data-act="new-piece">${icon("plus")}New piece</button><button class="btn" data-act="open-any">${icon("folder-open")}Open a file</button><button class="btn" data-act="sample">${icon("sparkle")}Add the sample piece</button></div><p class="small">You can also drop files anywhere in this window.</p>` : ""}</div>`;
  }
  if (S.layout === "list") {
    const col = (key, label) => `<button class="th${S.sort.key === key ? " on" : ""}" data-act="sortcol" data-v="${key}">${label}${S.sort.key === key ? icon(S.sort.dir > 0 ? "caret-up" : "caret-down", "sm") : ""}</button>`;
    return head + `<div class="table"><div class="trow thead"><span></span>${col("title", "Name")}${col("stage", "Status")}${col("brand", "Brand")}${col("formats", "Formats")}${col("updated", "Modified")}</div>${list.map(p => `<div class="trow" data-act="piece" data-slug="${esc(p.slug)}" draggable="true" tabindex="0">
      <div class="mini">${thumb(p) || icon(KIND_ICON[(p.formats[0] || {}).kind] || "note")}</div>
      <div class="nm"><b>${esc(p.title)}</b>${p.pinned ? icon("push-pin", "sm") : ""}</div>
      <div class="row" style="gap:6px;flex-wrap:nowrap">${stagePill(p)}${tags(p)}</div>
      <div class="small muted">${esc(brandName(p.brand || defaultBrand()))}</div>
      <div class="small muted">${p.formats.length || "–"}</div>
      <div class="small muted">${ago(p.updated)}</div></div>`).join("")}</div>`;
  }
  return head + `<div class="grid">${list.map(p => `<div class="card" data-act="piece" data-slug="${esc(p.slug)}" draggable="true" tabindex="0" title="${esc(p.title)}">
    <div class="th">${thumb(p) || cover(p)}</div>
    ${p.pinned ? `<span class="pin" title="Pinned">${icon("push-pin", "sm")}</span>` : ""}
    <button class="cmore" data-act="card-menu" data-slug="${esc(p.slug)}" title="More">${icon("dots-three", "sm")}</button>
    <div class="bd"><div class="tt">${esc(p.title)}</div>
      <div class="mt">${stagePill(p)}${tags(p)}</div>
      <div class="mt">${esc([brandName(p.brand || defaultBrand()), p.formats.length ? plural(p.formats.length, "format") : "", ago(p.updated)].filter(Boolean).join(" · "))}</div></div></div>`).join("")}</div>`;
}

function renderContent() {
  const el = $("#content");
  if (!el) return;
  if (S.view === "library") { el.innerHTML = renderLibrary(); cardsDraggable(el); }
  else if (S.view === "piece") { el.innerHTML = S.piece ? renderPiece() : `<div class="empty"><div class="spin"></div></div>`; if (S.piece) decorateWords(); }
  const t = $("#ctoggle"); if (t) t.classList.toggle("on", panelOpen());
}
function cardsDraggable(el) {
  $$("[draggable=true][data-slug]", el).forEach(c => {
    c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/prism-slug", c.dataset.slug); e.dataTransfer.effectAllowed = "copy"; c.classList.add("drag"); });
    c.addEventListener("dragend", () => c.classList.remove("drag"));
    c.addEventListener("contextmenu", e => { e.preventDefault(); pieceMenu(c.dataset.slug, e.clientX, e.clientY); });
    c.addEventListener("keydown", e => {
      const m = e.metaKey || e.ctrlKey;
      if (e.key === "Enter") openPiece(c.dataset.slug);
      else if (e.key === "F2") { e.preventDefault(); renamePiece(c.dataset.slug); }
      else if (m && e.key.toLowerCase() === "d") { e.preventDefault(); duplicatePiece(c.dataset.slug); }
      else if (m && e.key.toLowerCase() === "e") { e.preventDefault(); e.stopPropagation(); exportDialog(c.dataset.slug); }
    });
  });
}

// ---- a piece ----------------------------------------------------------------------------------------------------------------
async function openPiece(slug, tab) {
  S.view = "piece"; S.slug = slug; S.tab = tab || "overview"; S.piece = null;
  clearToasts();
  renderSide(); renderContent(); renderClaude();
  await loadPiece(slug);
}
async function loadPiece(slug, keep) {
  try {
    const p = await call("piece:get", slug);
    if (S.slug !== slug) return;
    S.piece = p;
    S.running[slug] = await call("claude:running", slug);
  } catch (e) {
    toast(e.message, "error");
    if (S.design) return;
    S.view = "library"; S.slug = null; renderContent(); return;
  }
  const content = $("#content");
  if (S.design || !content || typing()) return;
  const scroll = content.scrollTop;
  renderContent(); renderClaude();
  if (keep) content.scrollTop = scroll;
}

// The one action that moves this piece on, and what it says about where the piece stands.
function primary(p) {
  const checks = countChecks(p.content);
  if (p.needsSignoff) return { act: "tab", v: "words", label: `Review and approve v${p.version}`, icon: "seal-check", note: `The words changed after v${p.approvedVersion} was approved (${plural(p.sinceApproval.length || 1, "change")}). Approve v${p.version} before you export, so the files carry signed-off words.` };
  switch (p.stage) {
    case "new": return { act: "claude-brief", label: "Start drafting", icon: "sparkle", note: `Nothing drafted yet. Prism reads the material (${plural(p.sources.length, "file")}) and writes the words for you to proof.` };
    case "draft": return { act: "tab", v: "words", label: "Review the words", icon: "note-pencil", note: checks ? `The words are waiting for your proof: ${plural(checks, "sentence")} flagged for you to check.` : "The words are waiting for your proof and approval." };
    case "approved": return { act: "say", v: `Produce ${p.exportsWanted.length ? "the " + p.exportsWanted.join(", ") : "the outputs I asked for"}.`, label: "Produce the outputs", icon: "sparkle", note: `Approved. Prism lays out each output from the approved words${p.exportsWanted.length ? `: ${p.exportsWanted.join(", ")}` : ""}.` };
    case "design": return { act: "design", label: "Open design mode", icon: "layout", note: "Arrange each format in design mode, then export the finished files." };
    case "exported": return { act: "export", label: "Export…", icon: "export", note: "Every format is built, checked and current with the approved words." };
    default: return { act: "tab", v: "files", label: "Files", icon: "files", note: "" };
  }
}

function renderPiece() {
  const p = S.piece;
  const at = STAGES.findIndex(s => s.id === p.stage);
  const pr = primary(p);
  const designable = p.formats.filter(f => f.kind && f.kind !== "motion");
  const secondary = [
    designable.length && pr.act !== "design" ? `<button class="btn" data-act="design">${icon("layout")}Design mode</button>` : "",
    designable.length && pr.act !== "export" ? `<button class="btn" data-act="export" title="Export (${S.init.platform === "darwin" ? "⌘" : "Ctrl+"}E)">${icon("export")}Export…</button>` : "",
  ].join("");
  const tabs = [["overview", "Overview"], ["words", "Words"], ["claims", "Claims"], ["formats", "Formats", p.formats.length || ""], ["files", "Files"], ["history", "History"]];
  return `<div class="crumbs"><a data-act="back">${esc(libraryTitle())}</a>${icon("caret-right", "sm")}<span>${esc(p.title)}</span></div>
  <div class="phead"><h1>${esc(p.title)}</h1>${p.headline && p.headline !== p.title ? `<p class="hl"><span>Headline</span>${esc(p.headline)}</p>` : ""}${p.subtitle ? `<p class="sub">${esc(p.subtitle)}</p>` : ""}
    <div class="pmeta">${stagePill(p)}${tags(p, true)}${p.brand || defaultBrand() ? `<span class="chip">${icon("palette", "sm")}&nbsp;${esc(brandName(p.brand || defaultBrand()))}</span>` : ""}${p.version ? (p.needsSignoff ? `<button class="chip warn" data-act="tab" data-v="words" title="v${p.approvedVersion} was approved; the words changed since">Words v${p.version} · not approved yet</button>` : String(p.status).toLowerCase() === "approved" ? `<span class="chip ok" title="${esc(signedBy(p))}">${icon("seal-check", "sm")}&nbsp;Words v${p.version} approved</span>` : `<span class="chip" title="Version of the words">Words v${p.version}</span>`) : ""}${p.package ? `<span class="chip">${esc(p.package)} package</span>` : ""}${p.figures === "illustrative" ? `<span class="chip">Illustrative figures</span>` : ""}${p.canvas ? `<a class="chip" data-act="external" data-href="${esc(p.canvas)}">${icon("arrow-square-out", "sm")}&nbsp;Claude Design canvas</a>` : ""}</div></div>
  <div class="pacts"><button class="btn primary" data-act="${pr.act}" ${pr.v ? `data-v="${esc(pr.v)}"` : ""}>${icon(pr.icon)}${esc(pr.label)}</button>${secondary}
    <div class="spacer"></div>
    <button class="btn icon" data-act="pin" title="${p.pinned ? "Unpin" : "Pin to the top of the library"}" style="${p.pinned ? "color:var(--accent)" : ""}">${icon("push-pin")}</button>
    <button class="btn icon" data-act="reveal" title="Show in ${finder()}">${icon("folder-open")}</button>
    <button class="btn icon" data-act="piece-menu" title="More">${icon("dots-three")}</button></div>
  <div class="track">${STAGES.map((s, i) => p.needsSignoff && s.id !== "approved" && i > STAGES.findIndex(x => x.id === "approved") ? `<div style="--h:${s.hue}">${esc(s.label)}</div>` : p.needsSignoff && s.id === "approved" ? `<div class="redo" style="--h:var(--h2)" title="v${p.version} needs approval">Approve v${p.version}</div>` : `<div class="${i < at ? "done" : i === at ? "now" : ""}" style="--h:${s.hue}">${esc(s.label)}</div>`).join("")}</div>
  ${pr.note && !p.needsSignoff ? `<p class="nextline">${icon("info", "sm")}${esc(pr.note)}</p>` : ""}
  ${p.pending && p.pending.length ? `<div class="banner">${icon("warning-circle")}<span>${plural(p.pending.length, "design edit")} with a number ${p.pending.length === 1 ? "is" : "are"} waiting for Prism's number check.</span><div class="spacer"></div><button class="btn sm" data-act="pending-send">${icon("sparkle", "sm")}Send to Prism</button></div>` : ""}
  <div class="tabs">${tabs.map(([id, l, n]) => `<button class="${S.tab === id ? "on" : ""}" data-act="tab" data-v="${id}">${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>
  <div id="tab">${renderTab(p)}</div>`;
}

function renderTab(p) {
  switch (S.tab) {
    case "words": return wordsTab(p);
    case "claims": return p.claims ? `<div class="row" style="margin-bottom:12px"><span class="small muted">Every number, quote and claim in the words, with where it came from.</span><div class="spacer"></div><button class="btn sm" data-act="open-file" data-rel="claims.md">${icon("arrow-square-out", "sm")}Open in editor</button></div><article class="doc">${md(p.claims, { slug: p.slug, front: false })}</article>` : `<div class="empty">${icon("seal-check")}<h2>No claims yet</h2><p>Prism lists every number and claim with its source when it drafts the words.</p></div>`;
    case "formats": return formatsTab(p, true);
    case "files": return filesTab(p);
    case "history": return historyTab(p);
    default: return overviewTab(p);
  }
}

// Who signed off the current approved words, and when.
const when = t => {
  const d = new Date(t);
  if (!t || isNaN(d)) return "";
  const today = new Date(), y = new Date(Date.now() - 864e5), hm = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const same = (a, b) => a.toDateString() === b.toDateString();
  return same(d, today) ? `Today, ${hm}` : same(d, y) ? `Yesterday, ${hm}` : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) })}, ${hm}`;
};
const signedBy = p => { const a = p.lastApproval; return a ? `Approved v${a.version} by ${a.by || "You"}${a.via ? ` through ${a.via}` : ""}${a.baseline ? "" : `, ${when(a.at)}`}` : `Approved v${p.version}`; };
// A change since approval, said plainly: where it was made and what the words say now.
function sinceLine(c) {
  const fmt = /\(in the ([\w-]+)\)$/.exec(c.text);
  const now = /(?:^|to |added |reads )"([^"]+)"\s*(?:\(|$)/.exec(c.text);
  const where = c.how === "design" || c.how === "canvas" ? `${fmt ? fmt[1].replace(/-/g, " ").replace(/^./, x => x.toUpperCase()) + ", " : ""}design mode` : c.how === "chat" ? "Assistant" : c.how === "edit" ? "Words tab" : c.how === "fixed" ? "Fix" : "Change";
  return { v: c.v, where, text: now ? `now reads “${now[1]}”` : c.text.replace(/\s*\(in the [\w-]+\)$/, "") };
}
function wordsTab(p) {
  if (!p.content) return `<div class="empty">${icon("note")}<h2>No words yet</h2><p>Prism writes them from the material, for you to proof here.</p></div>`;
  const checks = countChecks(p.content), approved = String(p.status).toLowerCase() === "approved";
  const since = (p.sinceApproval || []).map(sinceLine);
  let html = md(p.content, { slug: p.slug, editable: true });
  for (const c of p.sinceApproval || []) { const q = /"([^"]{8,})"\s*(?:\(|$)/.exec(c.text); if (q) { const e = esc(q[1].trim()); if (html.includes(e)) html = html.replace(e, `<mark class="changed" title="Changed after v${p.approvedVersion} was approved">${e}</mark>`); } }
  const box = p.needsSignoff ? `<div class="sincebox">${icon("warning-circle")}<div><b>v${p.version} isn't approved yet</b><span class="small muted">${esc(signedBy(p))}. Since then:</span>
      <ul class="since">${since.slice(-6).map(c => `<li><em>v${c.v} · ${esc(c.where)}</em>${esc(c.text)}</li>`).join("")}</ul>
      <div class="row"><button class="btn sm" data-act="compare-approved">${icon("git-diff", "sm")}Compare with v${p.approvedVersion}</button><button class="btn sm" data-act="say" data-v="Proofread the changes made to the approved words since v${p.approvedVersion} was approved and flag anything that needs a check.">${icon("sparkle", "sm")}Ask Prism to proof the changes</button></div></div></div>` : "";
  const bar = p.needsSignoff
    ? `${icon("warning-circle")}<span><b>v${p.version} needs approval.</b> ${esc(signedBy(p))}; exports carry v${p.version} until it's approved.</span><div class="spacer"></div><button class="btn primary" data-act="signoff" ${checks ? "disabled" : ""}>${icon("seal-check")}Approve v${p.version}</button>`
    : approved ? `${icon("seal-check")}<span><b>${esc(signedBy(p))}.</b> A later change makes a new version for you to approve.</span>`
    : `${icon(checks ? "warning-circle" : "check-circle")}<span>${checks ? `<b>${plural(checks, "check")} open.</b> Keep, cut or fix each flagged sentence, then approve.` : "<b>No checks open.</b> Approve the words to start laying them out."}</span><div class="spacer"></div><button class="btn primary" data-act="approve" ${checks ? "disabled" : ""}>${icon("seal-check")}Approve the words</button>`;
  return `${box}
    <div class="row wordsbar"><span class="small muted">Hover a paragraph to edit it or leave a comment.</span><div class="spacer"></div>${(p.comments || []).some(c => c.target.kind === "words" && c.resolved) ? `<button class="btn sm ghost" data-act="toggle-resolved">${S.showResolved ? "Hide" : "Show"} resolved</button>` : ""}${checks ? `<div class="checknav"><span class="small"><b id="ck-at">1</b> of ${checks} checks</span><button class="btn sm icon" data-act="check-prev" title="Previous check (Shift+F8)">${icon("caret-up", "sm")}</button><button class="btn sm icon" data-act="check-next" title="Next check (F8)">${icon("caret-down", "sm")}</button></div>` : ""}<button class="btn sm" data-act="say" data-v="Share the words for review in a Claude Doc so others can comment." title="Prism makes a shared doc people can comment on">${icon("chat-text", "sm")}Share for review…</button><button class="btn sm" data-act="open-file" data-rel="content.md">${icon("arrow-square-out", "sm")}Open in editor</button></div>
    <article class="doc words">${html}</article>
    <div class="approvebar${p.needsSignoff ? " warn" : ""}">${bar}</div>`;
}

// A format's picture: the real file as it was last built, or its layout while the real file rebuilds.
function fmtThumb(p, f) {
  const t = f.thumb;
  if (t) return `<img src="${pfile(p.slug, t.rel)}?v=${t.at}" alt="" class="${t.kind === "board" ? "bd" : "pv"}" data-fallback-icon="${KIND_ICON[f.kind] || "file"}">${S.live[`${p.slug}/${f.name}`] === "building" ? `<span class="upd"><span class="spin sm"></span>Updating</span>` : ""}`;
  return `<span class="fph">${icon(KIND_ICON[f.kind] || "file")}</span>`;
}
function fmtStatus(f) {
  if (f.kind === "motion") return `<span class="pill"><i></i>Made in Claude Motion</span>`;
  if (!f.exported) return `<span class="pill"><i></i>Not exported</span>`;
  return f.exported.current ? `<span class="pill st-exported"><i></i>Exported</span>` : `<span class="pill st-draft"><i></i>Changed since export</span>`;
}
const outName = (f, o) => o.folder ? `${f.label} files` : (/-print\.pdf$/.test(o.name) ? `${f.label} (print copy).pdf` : `${f.label}${(/\.[a-z]+$/i.exec(o.name) || [""])[0]}`);
function formatsTab(p, full) {
  if (!p.formats.length) return `<div class="empty">${icon("layout")}<h2>No formats yet</h2><p>${p.stage === "approved" ? "Ask Prism to produce the outputs; each one opens in design mode." : "Formats are laid out from the approved words."}</p></div>`;
  return `<div class="fgrid2${full ? "" : " compact"}"${full ? "" : ` style="grid-template-columns:repeat(${Math.min(3, p.formats.length)},minmax(0,1fr))"`}>${p.formats.map(f => `<div class="fcard${f.kind && f.kind !== "motion" ? "" : " static"}">
      <button class="fth" ${f.kind && f.kind !== "motion" ? `data-act="design" data-v="${esc(f.name)}" title="Open ${esc(f.label)} in design mode"` : "disabled"}>${fmtThumb(p, f)}</button>
      <div class="fbd"><div class="row" style="gap:6px"><b>${esc(f.label)}</b>${fmtStatus(f)}</div><span class="small muted">${esc(f.describe)}${tech(` · ${f.file}`)}</span>
      ${full ? `<div class="row" style="gap:6px;margin-top:8px">${f.kind && f.kind !== "motion" ? `<button class="btn sm" data-act="design" data-v="${esc(f.name)}">${icon("layout", "sm")}Design</button><button class="btn sm" data-act="export" data-v="${esc(f.name)}">${icon("export", "sm")}Export…</button>` : ""}</div>` : ""}
      ${full && f.outputs.filter(o => !o.preview).length ? `<div class="outs">${f.outputs.filter(o => !o.preview).map(o => `<button class="out" data-act="open-file" data-rel="${esc(o.rel)}" title="Open ${esc(S.technical ? o.rel : outName(f, o))}">${icon(o.folder ? "folder" : fileIcon(o.rel), "sm")}<span>${esc(S.technical ? o.name : outName(f, o))}</span>${o.size ? `<em>${size(o.size)}</em>` : ""}</button>`).join("")}</div>` : ""}</div></div>`).join("")}</div>`;
}

function overviewTab(p) {
  const material = p.sources.length ? p.sources.map(s => `<button class="frow" data-act="open-file" data-rel="source/${esc(s)}">${icon(fileIcon(s), "sm")}<span>${esc(s)}</span></button>`).join("") : `<p class="small muted" style="padding:10px 12px">No material yet.</p>`;
  return `<div class="ovfmt"><div class="row" style="margin-bottom:12px"><h3>Formats</h3><div class="spacer"></div>${p.formats.length ? `<button class="btn sm ghost" data-act="tab" data-v="formats">All formats</button>` : ""}</div>${formatsTab(p, false)}</div><div class="two">
    <div style="display:grid;gap:14px;align-content:start">
      ${p.content ? `<div class="box"><div class="row"><h3 style="margin:0">Words</h3><div class="spacer"></div><button class="btn sm" data-act="tab" data-v="words">Read</button></div><p class="small ${p.needsSignoff ? "warntext" : "muted"}" style="margin-top:6px">${p.needsSignoff ? `v${p.version} not approved yet (v${p.approvedVersion} was)` : String(p.status).toLowerCase() === "approved" ? `Approved · v${p.version}` : "In proof"}${countChecks(p.content) ? ` · ${plural(countChecks(p.content), "check")} open` : ""}${p.exportsWanted.length ? ` · asked for ${esc(p.exportsWanted.join(", "))}` : ""}</p></div>` : ""}
      ${openComments(p).length ? `<div class="box"><div class="row"><h3 style="margin:0">Comments</h3><span class="tag">${openComments(p).length} open</span></div><div class="ocom" style="margin-top:10px">${openComments(p).slice(0, 4).map(c => `<button data-act="goto-comment" data-v="${esc(c.id)}"><span class="av">${esc(initials(c.author))}</span><span><b>${esc(c.author || "You")}</b> <em>· ${esc(c.target.kind === "layout" ? `${fmtLabelOf(c.target.format)}, ${c.target.label || "a block"}` : "the words")} · ${esc(when(c.at))}</em><span class="t">${esc(c.text)}</span></span></button>`).join("")}</div></div>` : ""}
      <div class="box dropzone" data-drop-material="1"><div class="row"><h3 style="margin:0">Material</h3><div class="spacer"></div><button class="btn sm" data-act="add-material">${icon("upload-simple", "sm")}Add</button></div><p class="small muted" style="margin:6px 0 10px">What Prism drafts from, kept exactly as you gave it. Drop files here.</p><div class="files">${material}</div></div>
    </div><div style="display:grid;gap:14px;align-content:start">
      ${p.history && p.history.length ? `<div class="box"><div class="row"><h3 style="margin:0">Recent changes</h3><div class="spacer"></div><button class="btn sm ghost" data-act="tab" data-v="history">History</button></div><div class="hlist small">${p.history.slice(0, 3).map(h => { const l = verLabel(h); return `<div><span>${esc(l.who)}: ${esc(l.what)}</span><em>${ago(Date.parse(h.at))}</em></div>`; }).join("")}</div></div>` : ""}
    </div></div>`;
}

function filesTab(p) {
  const rows = p.files.filter(f => S.technical || !/^\.prism(\/|$)|^wire(\/|$)/.test(f.rel)).map(f => f.dir
    ? `<div class="frow dir" style="padding-left:${12 + f.depth * 18}px">${icon("folder", "sm")}<span>${esc(f.rel.split("/").pop())}</span></div>`
    : `<button class="frow" style="padding-left:${12 + f.depth * 18}px" data-act="open-file" data-rel="${esc(f.rel)}" title="Open in its own app">${icon(fileIcon(f.rel), "sm")}<span>${esc(f.rel.split("/").pop())}</span><span class="sz">${size(f.size)} · ${ago(f.mtime)}</span></button>`).join("");
  return `<div class="row" style="margin-bottom:12px"><button class="btn sm" data-act="add-material">${icon("upload-simple", "sm")}Add material</button><button class="btn sm" data-act="reveal">${icon("folder-open", "sm")}Show in ${finder()}</button><span class="small muted">Click a file to open it. Drop files here to add them to the material.</span></div><div class="files dropzone" data-drop-material="1">${rows}</div>`;
}

// A kept version said in the past tense: what happened next, who did it.
const PAST = { changing: "Changed", switching: "Switched", replacing: "Replaced", editing: "Edited", moving: "Moved", deleting: "Deleted", cutting: "Cut", keeping: "Kept", adding: "Added", removing: "Removed", setting: "Set", going: "Went", applying: "Applied", making: "Made", retyping: "Retyped" };
function verLabel(h) {
  let t = h.label.replace(/^Before:?\s*/i, "").replace(/\.$/, "");
  t = t.replace(/^(\w+ing)\b/i, w => PAST[w.toLowerCase()] || w);
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (h.kind === "claude") return { who: "Assistant", what: `Asked: “${t}”`, icon: "sparkle" };
  if (h.kind === "design") return { who: "You, in design mode", what: t, icon: "layout" };
  if (h.kind === "words") return { who: "You, in the words", what: t.replace(/^(Cut|Kept) flagged sentence \d+/, "$1 a flagged sentence"), icon: "note-pencil" };
  if (h.kind === "restore") return { who: "You", what: "Went back to an earlier version", icon: "clock-counter-clockwise" };
  if (h.kind === "named") return { who: "You", what: t, icon: "tag", named: true };
  return { who: "Studio", what: t, icon: "circle" };
}
// Prism's own notes in log.md (Studio's lines are already in the timeline).
function logEntries(log) {
  const out = [];
  let date = "";
  for (const line of String(log || "").split("\n")) {
    const d = /^##\s+(\d{4}-\d{2}-\d{2})/.exec(line) || /^-\s+(\d{4}-\d{2}-\d{2})(?:\s+\d\d:\d\d)?\s+·/.exec(line);
    if (d) date = d[1];
    const m = /^-\s+(?:\d{4}-\d{2}-\d{2}(?:\s+\d\d:\d\d)?\s+·\s+)?(.*)$/.exec(line);
    if (!m || /^#/.test(line) || /^Studio:/.test(m[1])) continue;
    let text = m[1].replace(/`/g, "").replace(/\b(source|formats|out|images)\/([\w.-]+)/g, (x, dir, f) => dir === "formats" ? f.replace(/\.md$/, "") : f).replace(/\bcontent\.md\b/g, "the words").replace(/\bclaims\.md\b/g, "the claims").replace(/\b([\w-]+)\.md\b/g, "$1");
    text = text.replace(/(?:[A-Za-z]:)?[\\/](?:[^\s"\\/]+[\\/])+([^\s"\\/]+)/g, "$1").trim();
    if (!text) continue;
    out.push({ date, text: text.charAt(0).toUpperCase() + text.slice(1) });
  }
  return out.reverse();
}
const dayOf = d => { const t = new Date(d + "T12:00:00"), today = new Date(); return t.toDateString() === today.toDateString() ? "Today" : t.toLocaleDateString(undefined, { month: "short", day: "numeric" }); };
// Everything that happened to the piece, newest first: kept versions, approvals and exports.
function timeline(p) {
  const items = [];
  // A kept version is the piece before a change; the change made the next version (or the one now).
  const hs = p.history || [];
  hs.forEach((h, i) => { const l = verLabel(h); const after = i === 0 ? p.version : hs[i - 1].version; items.push({ at: h.at, kind: l.named ? "named" : "version", icon: l.icon, what: l.what, who: l.who, v: l.named ? h.version : after || h.version, id: h.id }); });
  for (const a of p.approvals || []) if (!a.baseline) items.push({ at: a.at, kind: "approval", icon: "seal-check", what: `Approved the words, v${a.version}`, who: a.via ? `${a.by || "You"}, through ${a.via}` : a.by || "You", v: a.version });
  const ex = (p.state && p.state.exports) || {};
  const signed = v => (p.approvals || []).some(a => a.version === v) || (!(p.approvals || []).length && v <= (p.approvedVersion || 0));
  for (const [name, r] of Object.entries(ex)) if (r && r.at) items.push({ at: r.at, kind: "export", icon: "export", what: `Exported the ${fmtLabelOf(name)}${p.content && !signed(r.content_version) ? " (words not approved)" : ""}`, who: "You", v: r.content_version });
  return items.filter(i => i.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
function historyTab(p) {
  const items = timeline(p), notes = logEntries(p.log);
  return `<div class="hist"><div style="display:grid;gap:12px;align-content:start">
      <div class="row"><h3>Version history</h3><div class="spacer"></div><button class="btn sm" data-act="name-version">${icon("tag", "sm")}Name this version…</button></div>
      <p class="small muted">Studio keeps a version before every change, and records every approval and export. Restoring keeps a copy of what it replaces.</p>
      ${items.length ? `<div class="vlist">${items.map(i => `<div class="ver k-${i.kind}"><span class="vic">${icon(i.icon, "sm")}</span><div class="vt"><b title="${esc(i.what)}">${esc(i.what)}</b><span class="small muted">${esc(i.who)} · <time title="${esc(new Date(i.at).toLocaleString())}">${esc(when(i.at))}</time></span></div>${i.v ? `<span class="vno" title="Words version">v${i.v}</span>` : "<span></span>"}<div class="vacts">${i.id ? `<button class="btn sm ghost" data-act="compare" data-v="${esc(i.id)}" title="Compare the words then with now">${icon("git-diff", "sm")}Compare</button><button class="btn sm ghost" data-act="restore" data-v="${esc(i.id)}" title="Put the piece back as it was before this change">${icon("arrow-counter-clockwise", "sm")}Restore</button>` : ""}</div></div>`).join("")}</div>` : `<p class="small muted">No versions yet.</p>`}</div>
    <div style="display:grid;gap:10px;align-content:start"><h3>Notes from Prism</h3><p class="small muted">What Prism recorded as it drafted and produced the piece.</p>${notes.length ? `<div class="tline">${notes.slice(0, 40).map(e => `<div class="te"><i></i><div><span>${esc(e.text)}</span><em>${e.date ? esc(dayOf(e.date)) : ""}</em></div></div>`).join("")}</div>` : `<p class="small muted">Nothing yet.</p>`}</div></div>`;
}

// ---- comparing versions of the words -------------------------------------------------------------------------------------
const tokens = t => String(t).match(/\s+|[^\s]+/g) || [];
function lcs(a, b, eq = (x, y) => x === y) {
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) { if (eq(a[i], b[j])) { out.push(["=", a[i], b[j]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(["-", a[i++]]); else out.push(["+", b[j++]]); }
  while (i < n) out.push(["-", a[i++]]);
  while (j < m) out.push(["+", b[j++]]);
  return out;
}
function wordDiff(a, b) {
  const A = String(a).split(/\s+/).filter(Boolean), B = String(b).split(/\s+/).filter(Boolean);
  const ops = lcs(A, B), same = ops.filter(o => o[0] === "=").length;
  if (same < Math.max(A.length, B.length) * 0.4) {
    const lab = /^(Headline|Subtitle): /.exec(a), keep = lab && b.startsWith(lab[0]) ? lab[0] : "";
    return `${keep ? `<span class="dl">${esc(keep)}</span>` : ""}<del>${esc(a.slice(keep.length))}</del> <ins>${esc(b.slice(keep.length))}</ins>`;
  }
  const out = [];
  for (let i = 0; i < ops.length;) {
    if (ops[i][0] === "=") { out.push(esc(ops[i][1])); i++; continue; }
    const del = [], ins = [];
    while (i < ops.length && ops[i][0] !== "=") { (ops[i][0] === "-" ? del : ins).push(ops[i][1]); i++; }
    if (del.length) out.push(`<del>${esc(del.join(" "))}</del>`);
    if (ins.length) out.push(`<ins>${esc(ins.join(" "))}</ins>`);
  }
  return out.join(" ");
}
// The words as paragraphs a person reads: the headline and subtitle, then each block, without Markdown or comments.
function readable(md) {
  const src = String(md || "").replace(/\r\n/g, "\n"), fm = /^---\n([\s\S]*?)\n---[ \t]*\n?/.exec(src);
  const get = k => fm ? ((new RegExp(`^${k}:\\s*(.*)$`, "m").exec(fm[1]) || [])[1] || "").replace(/^["']|["']$/g, "") : "";
  const body = fm ? src.slice(fm[0].length) : src;
  const clean = t => t.replace(/<!--[\s\S]*?-->/g, "").replace(/^#{1,6}\s+/gm, "").replace(/^\s*([-*]|\d+\.)\s+/gm, "• ").replace(/^>\s?/gm, "").replace(/[*_`]/g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^:::.*$/gm, "").replace(/\{[^}]*\}/g, "").replace(/[ \t]+/g, " ").trim();
  return [get("title") && "Headline: " + clean(get("title")), get("subtitle") && "Subtitle: " + clean(get("subtitle")), ...body.split(/\n\s*\n/).map(clean)].filter(Boolean);
}
async function compareDialog(id, title) {
  const r = await call("history:read", S.slug, id, "content.md");
  if (!r || r.text == null) { toast("That version has no words to compare."); return; }
  const a = readable(r.text), b = readable(r.now);
  const ops = lcs(a, b);
  const rows = [];
  for (let i = 0; i < ops.length; i++) {
    const [k, x] = ops[i];
    if (k === "-" && ops[i + 1] && ops[i + 1][0] === "+") { rows.push(`<p class="dchg">${wordDiff(x, ops[i + 1][1])}</p>`); i++; }
    else if (k === "-") rows.push(`<p class="ddel"><del>${esc(x)}</del></p>`);
    else if (k === "+") rows.push(`<p class="dins"><ins>${esc(x)}</ins></p>`);
    else rows.push(`<p class="dsame">${esc(x)}</p>`);
  }
  const changed = ops.filter(o => o[0] !== "=").length;
  const { root } = modal(`<div class="dhead"><h2>${esc(title || "Compare versions")}</h2><button class="btn ghost icon" data-close title="Close">${icon("x")}</button></div>
    <div class="dbody"><div class="row"><span class="chip">v${r.version || "?"} · ${esc(when(r.at))}</span>${icon("arrow-right", "sm")}<span class="chip">Now · v${S.piece.version}</span><div class="spacer"></div><label class="toggle small"><input type="checkbox" id="cmp-only" checked> Only changes</label></div>
      ${changed ? `<div class="diff only">${rows.join("")}</div>` : `<p class="muted" style="margin-top:12px">The words are the same.</p>`}</div>`, { wide: true });
  const cb = $("#cmp-only", root);
  if (cb) cb.addEventListener("change", () => $(".diff", root).classList.toggle("only", cb.checked));
}

// ---- comments -----------------------------------------------------------------------------------------------------------------
const initials = n => (String(n || "You").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "Y").toUpperCase();
const anchorOf = t => String(t || "").replace(/\s+/g, " ").trim().slice(0, 120);
const sameAnchor = (a, b) => { const x = anchorOf(a).slice(0, 60), y = anchorOf(b).slice(0, 60); return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x)); };
function threadsHtml(list) {
  return list.map(c => `<div class="cthread${c.resolved ? " resolved" : ""}" data-cid="${esc(c.id)}">
    ${[c, ...(c.replies || [])].map(m => `<div class="cmsg"><span class="av">${esc(initials(m.author))}</span><div><div class="cm-h"><b>${esc(m.author || "You")}</b><em>${esc(when(m.at))}</em></div><p>${esc(m.text)}</p></div></div>`).join("")}
    ${c.resolved ? `<div class="cres">${icon("check-circle", "sm")}Resolved by ${esc(c.resolvedBy || "You")}</div>` : ""}
    <div class="cacts"><button class="btn sm ghost" data-cm="reply">${icon("arrow-bend-up-left", "sm")}Reply</button><button class="btn sm ghost" data-cm="resolve">${icon(c.resolved ? "arrow-counter-clockwise" : "check", "sm")}${c.resolved ? "Reopen" : "Resolve"}</button>${c.resolved ? "" : `<button class="btn sm ghost" data-cm="ask" title="Send this comment to the assistant to make the change">${icon("sparkle", "sm")}Ask Prism</button>`}</div></div>`).join("");
}
const composerHtml = (ph, reply) => `<div class="ccomp"${reply ? ` data-reply="${esc(reply)}"` : ""}><span class="av">${esc(initials(S.init.settings.name))}</span><div><textarea rows="2" placeholder="${esc(ph)}"></textarea><div class="row"><span class="small muted">${S.init.platform === "darwin" ? "⌘" : "Ctrl+"}Enter to post</span><div class="spacer"></div><button class="btn sm" data-cm="cancel">Cancel</button><button class="btn sm primary" data-cm="post">${reply ? "Reply" : "Comment"}</button></div></div></div>`;
const commentsOn = (p, kind, test) => (p.comments || []).filter(c => c.target.kind === kind && test(c.target));
const openComments = p => (p.comments || []).filter(c => !c.resolved);
// Threads under the paragraphs of the Words tab, found again by the text they were left on.
function decorateWords() {
  const p = S.piece;
  if (!p || S.tab !== "words") return;
  // A paragraph's anchor is its own words: not the buttons, the reviewer's check numbers or their notes.
  const paras = $$(".doc.words .para").map(el => { const c = el.cloneNode(true); c.querySelectorAll("button,.ptools,sup.fn,.flag").forEach(b => b.remove()); return { el, anchor: anchorOf(c.textContent) }; });
  const all = commentsOn(p, "words", () => true).filter(x => !x.resolved || S.showResolved);
  // Each thread goes to one paragraph: the one with exactly its words, else the first that starts the same way.
  const at = new Map();
  for (const c of all) {
    const i = paras.findIndex(x => x.anchor && x.anchor === anchorOf(c.target.anchor));
    const j = i >= 0 ? i : paras.findIndex(x => sameAnchor(c.target.anchor, x.anchor));
    if (j >= 0) at.set(c, j);
  }
  paras.forEach(({ el, anchor }, i) => {
    if (!anchor) { const b = el.querySelector(".pcom"); if (b) b.remove(); return; }
    const list = all.filter(c => at.get(c) === i);
    const slot = document.createElement("div");
    slot.className = "cslot";
    slot.dataset.ctarget = JSON.stringify({ kind: "words", anchor });
    slot.innerHTML = threadsHtml(list);
    el.after(slot);
    if (list.some(x => !x.resolved)) el.classList.add("has-com");
  });
  const lost = all.filter(c => !at.has(c));
  const doc = $(".doc.words");
  if (lost.length && doc) doc.insertAdjacentHTML("beforebegin", `<div class="lostcom"><b>${icon("chat-circle", "sm")}On words that have changed since</b>${threadsHtml(lost)}</div>`);
}
// Ctrl/Cmd+Enter posts and Esc closes the composer that has the focus, not another one on the page.
function composerKeys(comp) {
  if (!comp || !comp.classList.contains("ccomp")) return;
  const ta = $("textarea", comp);
  ta.focus();
  ta.addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("[data-cm=post]", comp).click(); }
    if (e.key === "Escape") { e.stopPropagation(); comp.remove(); }
  });
}
// Something typed and not saved yet: a paragraph being edited, or a comment or reply being written.
const typing = () => !!$(".pedit-box") || $$(".ccomp textarea").some(t => t.value.trim());
async function afterComment() {
  if (!S.slug) return;
  const list = await call("comments:list", S.slug);
  if (S.piece) S.piece.comments = list;
  if (S.design && S.design.onComments) S.design.onComments(list);
  else if (S.view === "piece" && !typing()) { const c = $("#content"), y = c ? c.scrollTop : 0; renderContent(); if (c) c.scrollTop = y; }
}
async function commentAction(b) {
  const th = b.closest("[data-cid]"), id = th && th.dataset.cid, comp = b.closest(".ccomp");
  const host = b.closest("[data-ctarget]") || (b.closest(".para") && b.closest(".para").nextElementSibling);
  switch (b.dataset.cm) {
    case "new": {
      if (!host) return;
      $$(".ccomp", host).forEach(x => x.remove());
      host.insertAdjacentHTML("beforeend", composerHtml("Add a comment for the team…"));
      composerKeys(host.lastElementChild);
      return;
    }
    case "reply": {
      $$(".ccomp", th).forEach(x => x.remove());
      th.insertAdjacentHTML("beforeend", composerHtml("Reply…", id));
      composerKeys(th.lastElementChild);
      return;
    }
    case "cancel": comp.remove(); return;
    case "post": {
      const text = $("textarea", comp).value;
      if (comp.dataset.reply) await call("comments:reply", S.slug, comp.dataset.reply, text);
      else await call("comments:add", S.slug, JSON.parse(host.dataset.ctarget), text);
      comp.remove(); // saved: the composer closes, and the thread shows the new comment
      return afterComment();
    }
    case "resolve": await call("comments:resolve", S.slug, id, !th.classList.contains("resolved")); return afterComment();
    case "ask": {
      const c = (S.piece.comments || []).find(x => x.id === id);
      if (!c) return;
      const where = c.target.kind === "layout" ? `the ${fmtLabelOf(c.target.format)} (the block “${c.target.label || c.target.anchor}”)` : `the words (the paragraph starting “${c.target.anchor.slice(0, 80)}”)`;
      await call("comments:reply", S.slug, id, "Sent to the assistant.");
      say(`${c.author || "A teammate"} left a comment on ${where}: “${c.text}”${(c.replies || []).length ? ` Replies: ${c.replies.map(r => `${r.author}: ${r.text}`).join(" / ")}` : ""}. Make the change if it's right, and say what you changed.`);
      return afterComment();
    }
  }
}

const fmtLabelOf = n => { const f = S.piece && S.piece.formats.find(x => x.name === n); return f ? f.label.toLowerCase() : n.replace(/-/g, " "); };
// ---- the assistant -----------------------------------------------------------------------------------------------------------
// Tool calls in words a designer reads: what Prism is doing, not which command it ran.
function friendly(a) {
  const d = a.detail || "";
  if (a.label === "Skill" || a.label === "Agent") return "Working with Prism";
  if (a.label === "Read") return /content\.md/.test(d) ? "Reading the words" : /claims/.test(d) ? "Checking the claims" : "Reading the piece";
  if (a.label === "Wrote" || a.label === "Edited") { const f = /formats\/([\w-]+)\.md/.exec(d); return f ? `Updating the ${f[1].replace(/-/g, " ")}` : /content\.md/.test(d) ? "Updating the words" : /claims/.test(d) ? "Updating the claims" : "Updating the piece"; }
  if (a.label === "Ran") return /run\.sh wire/.test(d) ? "Refreshing design mode" : /run\.sh (sheet|deck|social|blog|email|web|illustration)/.test(d) ? "Building the files" : /run\.sh (verify|check)/.test(d) ? "Checking the files" : /run\.sh vet/.test(d) ? "Proofreading the change" : "Working on the files";
  return "Working";
}
function changesCard(m) {
  const t = m.changed.find(c => c.title), words = m.changed.find(c => c.kind === "words"), fmts = m.changed.filter(c => c.kind === "format");
  const lines = [];
  if (t) lines.push(`<div class="cx"><span>Headline</span><s>${esc(t.title.was)}</s><b>${esc(t.title.now)}</b></div>`);
  if (words && words.paragraphs) lines.push(`<div class="cx"><span>Words</span><b>${plural(words.paragraphs, "paragraph")} changed</b></div>`);
  if (fmts.length) lines.push(`<div class="cx"><span>Formats</span><b>${esc((n => (n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0]).replace(/^./, c => c.toUpperCase()))(fmts.map(f => fmtLabelOf(f.file.replace(/^formats\/|\.md$/g, "")))))} updated</b></div>`);
  if (!lines.length) lines.push(`<div class="cx"><span>Files</span><b>${plural(m.changed.length, "file")} changed</b></div>`);
  return `<div class="changes"><div class="row"><b>${icon("check-circle", "sm")} Changes</b><div class="spacer"></div><button class="btn sm" data-act="undo-turn" data-v="${esc(m.snapshot)}" title="Put the piece back as it was before this message">${icon("arrow-counter-clockwise", "sm")}Undo</button></div>${lines.join("")}</div>`;
}
function suggestions(p) {
  if (!p) return ["What's in this workspace?"];
  const have = new Set(p.formats.map(f => f.name));
  const more = ["deck", "carousel", "html-email"].filter(f => !have.has(f)).map(f => `Also make a ${f === "html-email" ? "newsletter email" : f}`);
  return ({ new: ["Start drafting"], draft: countChecks(p.content) ? ["Explain the checks", "Fix the flagged sentences", "Make it shorter"] : ["Make it shorter", "Approve the draft"], approved: ["Produce a sheet and a deck", "Make it a case study package"], design: ["Done, build the files", ...more.slice(0, 1), "Lead with the photo"], exported: [...more.slice(0, 2), "Change the headline"] }[p.stage] || []);
}
function renderClaude() {
  const el = $("#claude");
  if (!el) return;
  el.classList.toggle("off", !panelOpen());
  const t = $("#ctoggle"); if (t) t.classList.toggle("on", panelOpen());
  if (!panelOpen()) return;
  const p = S.view === "piece" ? S.piece : null;
  const key = p ? p.slug : "";
  const hist = (p ? p.chat : []).concat(S.live[key] || []);
  const running = !!S.running[key];
  // Runs of tool calls fold into one progress step, with its details behind a disclosure.
  const items = [];
  for (const m of hist) {
    if (m.role === "activity") { const last = items[items.length - 1]; if (last && last.role === "steps") last.list.push(m); else items.push({ role: "steps", list: [m] }); }
    else items.push(m);
  }
  const html = items.map((m, i) => m.role === "user" ? `<div class="msg user">${esc(m.text)}</div>`
    : m.role === "assistant" ? `<div class="msg assistant">${chatHtml(m.text)}</div>`
    : m.role === "steps" ? `<details class="steps"${running && i === items.length - 1 ? " open" : ""}><summary>${running && i === items.length - 1 ? '<span class="spin sm"></span>' : icon("check", "sm")}<span>${esc(friendly(m.list[m.list.length - 1]))}</span>${m.list.length > 1 ? `<em>${m.list.length} steps</em>` : ""}</summary>${[...new Set(m.list.map(friendly))].map(x => `<div>${esc(x)}</div>`).join("")}${S.technical ? m.list.map(a => `<code>${esc(a.label)} ${esc(a.detail || "")}</code>`).join("") : ""}</details>`
    : m.role === "tool_error" ? (S.technical ? `<div class="act err"><b>Error</b><span>${esc(m.text)}</span></div>` : "")
    : m.role === "changes" ? changesCard(m)
    : m.role === "done" ? (m.ok ? (S.technical && m.cost ? `<div class="dn">$${Number(m.cost).toFixed(2)}</div>` : "") : `<div class="dn bad">${esc(m.text || "The assistant stopped.")}</div>`) : "").join("");
  el.innerHTML = `<div class="chead">${icon("sparkle")}<div style="display:grid;line-height:1.2"><b>Assistant</b><span>${p ? esc(p.title) : "This workspace"}</span></div><div class="spacer"></div>
      ${running ? `<button class="btn sm" data-act="claude-stop">${icon("stop", "sm")}Stop</button>` : ""}<button class="btn ghost sm icon" data-act="toggle-claude" title="Hide (${S.init.platform === "darwin" ? "⌘" : "Ctrl+"}J)">${icon("x", "sm")}</button></div>
    ${!S.claude.available ? `<div class="chint">${icon("info", "sm")}<span>Claude Code isn't installed, so messages are copied for you to paste into a Claude Cowork task with this workspace folder. <a data-act="settings">More</a></span></div>` : ""}
    <div class="msgs" id="msgs">${html || `<div class="cempty">${icon("chat-circle-text")}<b>${p ? "Ask for any change to this piece" : "Ask about your work"}</b><span class="small">${p ? "A shorter headline, a different photo, another format, approving the words: Prism works on the files and shows you what changed." : "Open a piece to work on it, or ask about the workspace."}</span></div>`}${running ? `<div class="typing"><i></i><i></i><i></i></div>` : ""}</div>
    ${!running ? `<div class="sugg">${suggestions(p).map(s => `<button data-act="suggest" data-v="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
    <div class="compose"><textarea id="say" placeholder="${p ? "Describe a change to this piece" : "Ask Prism"}" ${running ? "disabled" : ""}></textarea>
      <div class="row"><span class="small muted">${S.init.platform === "darwin" ? "⌘" : "Ctrl"}+Enter to send</span><div class="spacer"></div>
      ${S.claude.available ? `<button class="btn sm primary" data-act="send" ${running ? "disabled" : ""}>${icon("paper-plane-right", "sm")}Send</button>` : `<button class="btn sm primary" data-act="cowork" title="Copy the message to paste into a Claude Cowork task">${icon("copy", "sm")}Copy message</button>`}</div></div>`;
  const msgs = $("#msgs"); msgs.scrollTop = msgs.scrollHeight;
  $("#say").addEventListener("keydown", e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); S.claude.available ? say($("#say").value) : cowork($("#say").value); } });
}

async function say(text) {
  text = String(text || "").trim();
  if (!text) return;
  const slug = S.view === "piece" ? S.slug : null, key = slug || "";
  if (!S.claude.available) return cowork(text);
  if (S.view === "piece") S.panel.piece = true; else S.panel.library = true;
  S.live[key] = [...(S.live[key] || []), { role: "user", text }];
  S.running[key] = true;
  renderClaude();
  try { await call("claude:send", slug, text); }
  catch (e) { S.running[key] = false; S.live[key].push({ role: "done", ok: false, text: e.message }); renderClaude(); }
}
async function cowork(text) {
  text = String(text || "").trim();
  if (!text) { toast("Type the message first."); return; }
  await call("claude:handoff", S.view === "piece" ? S.slug : null, text);
  toast("Copied. Paste it into a Claude Cowork task with this workspace folder selected.");
}

// ---- dialogs ----------------------------------------------------------------------------------------------------------------
function modal(html, { wide = false, onClose } = {}) {
  const root = $("#modal");
  root.innerHTML = `<div class="scrim"><div class="dialog${wide ? " wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
  const close = () => { root.innerHTML = ""; document.removeEventListener("keydown", esc_); onClose && onClose(); };
  const esc_ = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc_);
  $(".scrim", root).addEventListener("mousedown", e => { if (e.target.classList.contains("scrim")) close(); });
  $$("[data-close]", root).forEach(b => b.addEventListener("click", close));
  return { root: $(".dialog", root), close };
}

function newPiece(prefill = {}) {
  const st = { outputs: new Set(prefill.outputs || []), files: [...(prefill.files || [])], type: "Case study", mode: "full", figures: "real" };
  const brands = S.brands.length ? S.brands : [{ id: "", name: "Default brand", default: true }];
  const { root, close } = modal(`<div class="dhead"><h2>New piece</h2><button class="btn ghost icon" data-close title="Close">${icon("x")}</button></div>
    <div class="dbody np">
      <div class="npcol">
        <div class="field"><label for="np-title">Working title</label><input id="np-title" placeholder="How Harbor Point got its afternoons back" value="${esc(prefill.title || "")}"></div>
        <div class="field"><span class="lb">What is it?</span><div class="opts" id="np-type">${PIECE_TYPES.map(t => `<span class="opt${t === st.type ? " on" : ""}" data-v="${esc(t)}">${esc(t)}</span>`).join("")}</div></div>
        <div class="field"><span class="lb">Outputs <span class="hint">pick any, or none for now</span></span>${OUTPUTS.map(g => `<div class="fam"><span>${esc(g.fam)}</span><div class="opts">${g.items.map(([id, l, sz]) => `<span class="opt${st.outputs.has(id) ? " on" : ""}" data-out="${id}" title="${esc(l)}, ${esc(sz)}">${esc(l)}<em>${esc(sz)}</em></span>`).join("")}</div></div>`).join("")}
          ${S.packages.length ? `<div class="fam"><span>Or a package</span><div class="select"><select id="np-pkg"><option value="">No package</option>${S.packages.map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}${p.outputs ? ` (${p.outputs.length} outputs)` : ""}</option>`).join("")}</select>${icon("caret-down", "sm")}</div></div>` : ""}</div>
      </div>
      <div class="npcol">
        <div class="field"><span class="lb">Material</span><div class="drop" id="np-drop">${icon("upload-simple")}<span>Drop notes, transcripts, documents or photos</span><button class="btn sm" id="np-add">Choose files</button></div><div class="flist" id="np-files"></div></div>
        <div class="field"><label for="np-notes">Or paste text</label><textarea id="np-notes" placeholder="Notes, a transcript, an email…"></textarea></div>
        <div class="field"><label for="np-aud">Audience</label><input id="np-aud" placeholder="Who reads it, like operations leads at county agencies"></div>
        <div class="fgrid">
          <div class="field"><label for="np-brand">Brand</label><div class="select"><select id="np-brand">${brands.map(b => `<option value="${esc(b.id)}"${b.default ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select>${icon("caret-down", "sm")}</div></div></div>
        <div class="fgrid"><div class="field"><span class="lb">Process</span><div class="seg wide" id="np-mode"><button class="on" data-v="full" title="Prism drafts, you proof and approve, then every output is made">With proof</button><button data-v="quick" title="One file in one pass, with no questions or proof step">Quick</button></div><span class="hint" id="np-mode-hint">Draft, your proof and approval, then the files.</span></div>
          <div class="field"><span class="lb">Figures</span><div class="seg wide" id="np-fig"><button class="on" data-v="real">Real</button><button data-v="illustrative">Illustrative</button></div><span class="hint" id="np-fig-hint">Numbers come from your material.</span></div></div>
        ${S.org.collections.length ? `<div class="field"><label for="np-col">Collection</label><div class="select"><select id="np-col"><option value="">None</option>${S.org.collections.map(c => `<option value="${esc(c.id)}"${S.filter.type === "collection" && S.filter.value === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>${icon("caret-down", "sm")}</div></div>` : ""}
        <div class="field"><label for="np-ask">Anything else for Prism</label><input id="np-ask" placeholder="End on a demo invite, keep it to two pages…"></div>
      </div>
    </div>
    <div class="dfoot">${S.claude.available ? `<label class="toggle"><input type="checkbox" id="np-go" checked> Start drafting with the assistant right away</label>` : `<span class="small muted">The first message is copied for a Claude Cowork task.</span>`}<div class="spacer"></div><button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="np-create">${icon("plus", "sm")}Create piece</button></div>`, { wide: true });
  const files = () => { $("#np-files", root).innerHTML = st.files.map((f, i) => `<span class="chip">${esc(f.split(/[\\/]/).pop())}&nbsp;<a data-rm="${i}" title="Remove">${icon("x", "sm")}</a></span>`).join(""); };
  files();
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-v],[data-out],[data-rm],#np-add,#np-create");
    if (!t) return;
    if (t.dataset.out) { st.outputs.has(t.dataset.out) ? st.outputs.delete(t.dataset.out) : st.outputs.add(t.dataset.out); t.classList.toggle("on"); return; }
    if (t.dataset.rm) { st.files.splice(+t.dataset.rm, 1); files(); return; }
    if (t.closest("#np-type")) { st.type = t.dataset.v; $$("#np-type .opt", root).forEach(o => o.classList.toggle("on", o === t)); return; }
    if (t.closest("#np-fig")) { st.figures = t.dataset.v; $$("#np-fig button", root).forEach(o => o.classList.toggle("on", o === t)); $("#np-fig-hint", root).textContent = st.figures === "real" ? "Numbers come from your material." : "A fictional example: figures are made up and labelled as such."; return; }
    if (t.closest("#np-mode")) { st.mode = t.dataset.v; $$("#np-mode button", root).forEach(o => o.classList.toggle("on", o === t)); $("#np-mode-hint", root).textContent = st.mode === "full" ? "Draft, your proof and approval, then the files." : "One file in one pass, no proof step. Check it afterwards."; return; }
    if (t.id === "np-add") { st.files.push(...await call("files:pick", { title: "Add material" })); files(); return; }
    if (t.id === "np-create") {
      const pkg = $("#np-pkg", root) ? $("#np-pkg", root).value : "";
      const outputs = pkg ? [`${pkg} package`] : [...st.outputs];
      const opts = { title: $("#np-title", root).value.trim() || (st.files[0] || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || "Untitled piece",
        pieceType: st.type.toLowerCase(), outputs, audience: $("#np-aud", root).value.trim(), brand: $("#np-brand", root).value || null,
        files: st.files, notes: $("#np-notes", root).value, mode: st.mode, figures: st.figures === "illustrative" ? "illustrative (fictional example)" : null,
        request: $("#np-ask", root).value.trim() || null, collection: $("#np-col", root) ? $("#np-col", root).value || null : null };
      if (!opts.files.length && !opts.notes.trim()) { toast("Add some material first: files, or pasted text."); return; }
      try {
        const { slug, prompt } = await call("piece:create", opts);
        const go = $("#np-go", root) ? $("#np-go", root).checked : false;
        close();
        await refresh();
        await openPiece(slug);
        if (go) say(prompt);
        else if (!S.claude.available) { await call("claude:handoff", slug, prompt); toast("Created. The first message is copied: paste it into a Claude Cowork task with this workspace folder."); }
      } catch (err) { toast(err.message, "error"); }
    }
  });
  const drop = $("#np-drop", root);
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); st.files.push(...[...e.dataTransfer.files].map(f => window.studio.pathForFile(f)).filter(Boolean)); files(); });
  setTimeout(() => $("#np-title", root).focus(), 30);
}

async function exportDialog(slug, only) {
  let p = await call("piece:get", slug);
  if (S.slug === slug && S.piece) S.piece = { ...S.piece, ...p };
  const fmts = p.formats.filter(f => f.kind && f.kind !== "motion");
  if (!fmts.length) { toast("This piece has nothing to export yet."); return; }
  const stale = fmts.filter(f => !f.exported || !f.exported.current).map(f => f.name);
  const pick = new Set(only ? [only, ...stale] : (stale.length ? stale : fmts.map(f => f.name)));
  let dest = await call("export:defaultDest", slug).catch(() => null);
  const friendly = async d => (await call("path:friendly", d).catch(() => d)) || d;
  const what = f => f.kind === "sheet" ? (/^5x7/.test(f.name) ? "PDF, 5 × 7 in card" : /^brochure/.test(f.name) ? "PDF, Letter trifold, both sides" : "PDF, Letter") : f.kind === "deck" ? "Editable PowerPoint with native charts" : f.kind === "social" ? "PNG images and captions" : f.kind === "email" ? "HTML email, images and a plain-text version" : f.kind === "blog" ? "Header image, charts and the post for WordPress" : f.kind === "web" ? "Block markup and page settings for WordPress" : f.kind === "illustration" ? "HTML block, plus still images" : f.describe;
  const PRESETS = {
    screen: { label: "Screen", hint: "PDFs and images for email, the web and sharing.", print: false, marks: false, bleed: false, scale: 1, fonts: true, handoff: false },
    office: { label: "Office print", hint: "Adds a copy on plain white paper for office printers.", print: true, marks: false, bleed: false, scale: 1, fonts: true, handoff: false },
    press: { label: "Commercial print", hint: "Adds press PDFs with crop marks and trim boxes; cards get 1/8 in bleed.", print: false, marks: true, bleed: true, scale: 2, fonts: true, handoff: false },
    handoff: { label: "Hand-off", hint: "Everything a designer or agency needs to take it further.", print: true, marks: true, bleed: true, scale: 2, fonts: true, handoff: true },
  };
  let preset = "screen";
  const { root, close } = modal(`<div class="dhead"><h2>Export</h2><button class="btn ghost icon" data-close title="Close">${icon("x")}</button></div>
    <div class="dbody">
      <div id="x-sign"></div>
      <div class="field"><span class="lb">Preset</span><div class="seg wide" id="x-preset">${Object.entries(PRESETS).map(([k, v]) => `<button data-v="${k}" class="${k === preset ? "on" : ""}">${v.label}</button>`).join("")}</div><span class="hint" id="x-phint"></span></div>
      <div class="xlist">${fmts.map(f => `<label class="xrow"><input type="checkbox" data-x="${esc(f.name)}" ${pick.has(f.name) ? "checked" : ""}><span class="xth">${fmtThumb(p, f)}</span><span class="xbd"><b>${esc(f.label)}</b><span class="small muted">${esc(what(f))}</span></span>${fmtStatus(f)}</label>`).join("")}</div>
      <div class="xopts">
        <label class="toggle" data-for="page"><input type="checkbox" id="x-print"> <span><b>Office print copy</b><em>The same pages on plain white paper, without the tinted ground, beside the screen PDF.</em></span></label>
        <label class="toggle" data-for="page"><input type="checkbox" id="x-marks"> <span><b>Press PDF with crop marks</b><em>Each page on a larger sheet with crop marks, a TrimBox and a BleedBox, saved as …-press.pdf. Sheets trim at the page edge.</em></span></label>
        <label class="toggle" data-for="card"><input type="checkbox" id="x-bleed"> <span><b>Bleed on the card</b><em>1/8 in on every edge; backgrounds and cover photos run into it.</em></span></label>
        <div class="toggle xseg" data-for="social"><span><b>Social image size</b><em>2× is for print and high-density screens.</em></span><div class="seg" id="x-scale"><button data-v="1" class="on">1× · 1080 px</button><button data-v="2">2× · 2160 px</button></div></div>
        <label class="toggle" data-for="deck"><input type="checkbox" id="x-fonts" checked> <span><b>Brand fonts for PowerPoint</b><em>A zip of the brand's fonts, so the deck can be edited and presented on any computer.</em></span></label>
        <label class="toggle" data-for="any"><input type="checkbox" id="x-handoff"> <span><b>Hand-off package</b><em>A spec sheet (trim, bleed, colours in hex and RGB, type in points), the words as plain text, full-size images and the brand fonts.</em></span></label>
        <p class="small muted xnote">${icon("info", "sm")} Files are RGB with sRGB images. For CMYK or PDF/X, convert with your printer's profile; the spec sheet lists every colour.</p>
      </div>
      <div class="field"><span class="lb">Save to</span><div class="dest"><span id="x-dest" title="${esc(dest || "")}">${esc(dest ? await friendly(dest) : "Choose a folder…")}</span><button class="btn sm" id="x-choose">${icon("folder-open", "sm")}Change…</button></div></div>
    </div>
    <div class="dfoot"><span class="small muted" id="x-count"></span><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" id="x-go">${icon("export", "sm")}Export</button></div>`);
  const signBox = () => {
    $("#x-sign", root).innerHTML = p.needsSignoff ? `<div class="warnbox xsign">${icon("warning-circle")}<div><b>Words v${p.version} aren't approved yet</b><span>${esc(signedBy(p))}. These files would carry wording no one has signed off.</span><div class="row"><button class="btn sm primary" id="x-approve" ${countChecks(p.content) ? "disabled" : ""}>${icon("seal-check", "sm")}Approve v${p.version}, then export</button><button class="btn sm" id="x-review">Review the changes</button></div></div></div>` : "";
    const a = $("#x-approve", root);
    if (a) a.addEventListener("click", async () => { try { await call("words:approve", slug, p.version); p = await call("piece:get", slug); if (S.slug === slug) S.piece = p; signBox(); sync(); toast(`Approved v${p.version}`); } catch (e) { toast(e.message, "error"); } });
    const rv = $("#x-review", root);
    if (rv) rv.addEventListener("click", () => { close(); if (S.slug !== slug) openPiece(slug, "words"); else { S.tab = "words"; renderContent(); } });
  };
  let scale = 1;
  const apply = k => {
    preset = k; const v = PRESETS[k];
    $$("#x-preset button", root).forEach(b => b.classList.toggle("on", b.dataset.v === k));
    $("#x-phint", root).textContent = v.hint;
    $("#x-print", root).checked = v.print; $("#x-marks", root).checked = v.marks; $("#x-bleed", root).checked = v.bleed; $("#x-fonts", root).checked = v.fonts; $("#x-handoff", root).checked = v.handoff;
    scale = v.scale; $$("#x-scale button", root).forEach(b => b.classList.toggle("on", +b.dataset.v === scale));
  };
  const sync = () => {
    $("#x-count", root).textContent = plural(pick.size, "format");
    $("#x-go", root).disabled = !pick.size || !dest;
    $("#x-go", root).innerHTML = `${icon("export", "sm")}${p.needsSignoff ? "Export anyway" : "Export"}`;
    $("#x-go", root).classList.toggle("primary", !p.needsSignoff);
    const sel = fmts.filter(f => pick.has(f.name));
    const show = { page: sel.some(f => f.kind === "sheet"), card: sel.some(f => /^5x7/.test(f.name)), deck: sel.some(f => /^deck/.test(f.name)), social: sel.some(f => f.kind === "social"), any: sel.length > 0 };
    $$(".xopts [data-for]", root).forEach(l => { l.hidden = !show[l.dataset.for]; });
  };
  signBox(); apply(preset); sync();
  $("#x-preset", root).addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if (b) apply(b.dataset.v); });
  $("#x-scale", root).addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if (b) { scale = +b.dataset.v; $$("#x-scale button", root).forEach(x => x.classList.toggle("on", x === b)); } });
  root.addEventListener("change", e => { const c = e.target.closest("[data-x]"); if (c) { c.checked ? pick.add(c.dataset.x) : pick.delete(c.dataset.x); sync(); } });
  $("#x-choose", root).addEventListener("click", async () => { const d = await call("export:choose", slug); if (d) { dest = d; const el = $("#x-dest", root); el.textContent = await friendly(d); el.title = d; sync(); } });
  $("#x-go", root).addEventListener("click", async () => {
    const names = fmts.filter(f => pick.has(f.name)).map(f => f.name);
    await call("export:run", slug, names, dest, { print: $("#x-print", root).checked, marks: $("#x-marks", root).checked, bleed: $("#x-bleed", root).checked, fonts: $("#x-fonts", root).checked, handoff: $("#x-handoff", root).checked, scale });
    close();
  });
}

async function settingsDialog(tab = "general") {
  const s = (await call("app:init")).settings;
  const { root, close } = modal(`<div class="dhead"><h2>Settings</h2><button class="btn ghost icon" data-close title="Close">${icon("x")}</button></div>
    <div class="stabs"><button data-st="general">General</button><button data-st="assistant">Assistant</button><button data-st="advanced">Advanced</button></div>
    <div class="dbody">
      <section data-sp="general">
        <div class="field"><label for="st-name">Your name</label><input id="st-name" value="${esc(s.name || "")}" placeholder="Shown on your comments, for the people you work with"></div>
        <div class="field"><span class="lb">Workspace</span><div class="dest"><span>${esc(S.ws || "None open")}</span><button class="btn sm" data-sact="reveal">${icon("folder-open", "sm")}Show</button><button class="btn sm" data-sact="switch">Switch…</button></div></div>
        <div class="field"><span class="lb">Appearance</span><div class="seg wide" id="st-theme">${[["system", "Match the computer"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<button data-v="${v}" class="${(s.theme || "system") === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
        <label class="toggle"><input type="checkbox" id="st-tech"${s.technical ? " checked" : ""}> Show technical details (file names, paths and the assistant's steps)</label>
      </section>
      <section data-sp="assistant">
        <div class="chk${S.claude.available ? "" : " no"}">${icon(S.claude.available ? "check-circle" : "info")}<div><b>${S.claude.available ? "Claude Code is connected" : "Claude Code isn't installed"}</b><div class="small muted">${S.claude.available ? "The assistant works on your pieces from inside Studio." : "Studio copies each message for you to paste into a Claude Cowork task with your workspace folder. Install Claude Code and sign in to work here instead."}</div></div></div>
        <div class="fgrid"><div class="field"><label for="st-perm">What the assistant may do</label><div class="select"><select id="st-perm">${[["acceptEdits", "Edit files in the workspace"], ["auto", "Decide what's safe on its own"], ["bypassPermissions", "Anything, without asking"]].map(([v, l]) => `<option value="${v}"${s.permissionMode === v ? " selected" : ""}>${l}</option>`).join("")}</select>${icon("caret-down", "sm")}</div><span class="hint">It only ever works in your workspace folder.</span></div>
          <div class="field"><label for="st-model">Model</label><div class="select"><select id="st-model">${[["", "Claude Code's default"], ["opus", "Opus: most capable"], ["sonnet", "Sonnet: balanced"], ["haiku", "Haiku: fastest"]].map(([v, l]) => `<option value="${v}"${(s.model || "") === v ? " selected" : ""}>${l}</option>`).join("")}${s.model && !["opus", "sonnet", "haiku"].includes(s.model) ? `<option value="${esc(s.model)}" selected>${esc(s.model)}</option>` : ""}</select>${icon("caret-down", "sm")}</div></div></div>
        <label class="toggle"><input type="checkbox" id="st-cmd"${s.allowCommands !== false ? " checked" : ""}> Let the assistant build and check files without asking</label>
      </section>
      <section data-sp="advanced">
        <div class="field"><span class="lb">This computer</span><div class="checks" id="st-checks"><div class="row muted"><div class="spin"></div>Checking the tools Prism uses…</div></div></div>
        <div class="fgrid"><div class="field"><label for="st-claude">Claude Code location</label><input id="st-claude" placeholder="Found automatically" value="${esc(s.claudePath)}"></div>
          <div class="field"><label for="st-bash">Bash location</label><input id="st-bash" placeholder="Found automatically" value="${esc(s.bashPath)}"><span class="hint">${S.init.platform === "win32" ? "Git Bash, from Git for Windows." : "Runs Prism's build kit."}</span></div></div>
        <div class="field"><label for="st-plugin">Prism plugin folder</label><input id="st-plugin" placeholder="The one that comes with Studio" value="${esc(s.pluginDir)}"></div>
        <label class="toggle"><input type="checkbox" id="st-bundled"${s.useBundledPlugin !== false ? " checked" : ""}> Give the assistant the Prism plugin that comes with Studio (turn off if Prism is installed in Claude Code)</label>
        <p class="small muted">Prism Studio ${esc(S.init.version)} · Prism kit ${esc(S.init.kit.version || "?")}${S.claude.version ? ` · ${esc(S.claude.version)}` : ""}</p>
      </section>
    </div>
    <div class="dfoot"><span class="small muted" id="st-saved">${icon("check-circle", "sm")} Changes apply right away</span><div class="spacer"></div><button class="btn primary" data-close>Done</button></div>`);
  let theme = s.theme || "system";
  const show = t => { $$("[data-st]", root).forEach(b => b.classList.toggle("on", b.dataset.st === t)); $$("[data-sp]", root).forEach(x => { x.hidden = x.dataset.sp !== t; }); };
  show(tab);
  root.addEventListener("click", async e => {
    const st = e.target.closest("[data-st]"); if (st) show(st.dataset.st);
    const th = e.target.closest("#st-theme [data-v]"); if (th) { theme = th.dataset.v; $$("#st-theme button", root).forEach(b => b.classList.toggle("on", b === th)); persist(); }
    const a = e.target.closest("[data-sact]");
    if (a && a.dataset.sact === "reveal") call("files:reveal", null);
    if (a && a.dataset.sact === "switch") { close(); act("ws-choose"); }
  });
  call("kit:check").then(list => {
    const el = $("#st-checks", root); if (!el) return;
    el.innerHTML = list.map(t => `<div class="chk${t.ok ? "" : " no"}${t.optional ? "" : " req"}">${icon(t.ok ? "check-circle" : "warning")}<div><b>${esc(t.label)}</b> <span class="small muted">${esc(t.why)}</span><div class="small ${t.ok ? "muted mono" : ""}">${t.ok ? esc(`${t.version || ""} · ${t.path}`) : esc(t.help)}</div></div></div>`).join("");
  }).catch(e => { const el = $("#st-checks", root); if (el) el.textContent = e.message; });
  root.addEventListener("change", () => persist());
  root.addEventListener("input", debounce(() => persist(), 600));
  async function persist() {
    await call("settings:set", { name: $("#st-name", root).value.trim(), claudePath: $("#st-claude", root).value.trim(), permissionMode: $("#st-perm", root).value, allowCommands: $("#st-cmd", root).checked,
      useBundledPlugin: $("#st-bundled", root).checked, model: $("#st-model", root).value.trim(), pluginDir: $("#st-plugin", root).value.trim(), bashPath: $("#st-bash", root).value.trim(),
      theme, technical: $("#st-tech", root).checked });
    S.init = await call("app:init"); S.claude = S.init.claude; S.technical = !!S.init.settings.technical;
    const sv = $("#st-saved", root); if (sv) { sv.innerHTML = `${icon("check-circle", "sm")} Saved`; setTimeout(() => { if (sv.isConnected) sv.innerHTML = `${icon("check-circle", "sm")} Changes apply right away`; }, 1400); }
    if (S.ws) { renderSide(); renderContent(); renderClaude(); }
  }
}

async function findFolders() {
  const { root, close } = modal(`<div class="dhead"><h2>Find my work</h2><button class="btn ghost icon" data-close title="Close">${icon("x")}</button></div>
    <div class="dbody" id="ff"><div class="row muted"><div class="spin"></div>Looking in Documents, Desktop, Downloads and your home folder…</div></div>
    <div class="dfoot"><button class="btn" data-act-ff="choose">${icon("folder-open", "sm")}Choose a folder…</button><div class="spacer"></div><button class="btn" data-close>Close</button></div>`);
  const r = await call("find:scan").catch(e => ({ error: e.message }));
  const el = $("#ff", root);
  if (!el) return;
  if (r.error) { el.textContent = r.error; return; }
  el.innerHTML = `<div class="field"><span class="lb">Workspaces</span><div class="found">${r.workspaces.length ? r.workspaces.map(w => `<div class="chk">${icon("folder")}<div><b>${esc(w.name)}</b> <span class="small muted">${plural(w.pieces, "piece")}</span><div class="small muted">${esc(w.path)}</div></div><button class="btn sm primary" data-ff-open="${esc(w.path)}">Open</button></div>`).join("") : `<p class="small muted">None found.</p>`}</div></div>
    <div class="field"><span class="lb">Pieces outside a workspace</span><div class="found">${r.pieces.length ? r.pieces.map(p => `<div class="chk">${icon("note")}<div><b>${esc(p.title)}</b><div class="small muted">${esc(p.path)}</div></div>${S.ws ? `<button class="btn sm" data-ff-import="${esc(p.path)}">Copy into ${esc(S.name)}</button>` : ""}</div>`).join("") : `<p class="small muted">None found.</p>`}</div></div>`;
  root.addEventListener("click", async e => {
    const o = e.target.closest("[data-ff-open]"), im = e.target.closest("[data-ff-import]"), ch = e.target.closest("[data-act-ff]");
    try {
      if (o) { const w = await call("ws:open", o.dataset.ffOpen); close(); await enterWorkspace(w.workspace, w.name); }
      if (im) { const [res] = await call("files:import", [im.dataset.ffImport]); close(); await refresh(); openPiece(res.slug); }
      if (ch) { const w = await call("ws:choose"); if (w) { close(); await enterWorkspace(w.workspace, w.name); } }
    } catch (err) { toast(err.message, "error"); }
  });
}

function textPrompt(title, label, value = "") {
  return new Promise(resolve => {
    const { root, close } = modal(`<div class="dhead"><h2>${esc(title)}</h2></div><div class="dbody"><div class="field"><label for="tp">${esc(label)}</label><input id="tp" value="${esc(value)}"></div></div>
      <div class="dfoot"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" id="tp-ok">OK</button></div>`, { onClose: () => resolve(null) });
    const ok = () => { const v = $("#tp", root).value.trim(); resolve(v || null); close(); };
    $("#tp-ok", root).addEventListener("click", ok);
    $("#tp", root).addEventListener("keydown", e => { if (e.key === "Enter") ok(); });
    setTimeout(() => $("#tp", root).select(), 30);
  });
}
function confirmBox(title, text, okLabel = "OK", danger = false) {
  return new Promise(resolve => {
    let done = false;
    const { root, close } = modal(`<div class="dhead"><h2>${esc(title)}</h2></div><div class="dbody"><p>${esc(text)}</p></div>
      <div class="dfoot"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn ${danger ? "dangerfill" : "primary"}" id="cf-ok">${esc(okLabel)}</button></div>`, { onClose: () => { if (!done) resolve(false); } });
    $("#cf-ok", root).addEventListener("click", () => { done = true; resolve(true); close(); });
  });
}

// ---- menus --------------------------------------------------------------------------------------------------------------
function popup(x, y, items) {
  $$(".ctx").forEach(m => m.remove());
  const m = document.createElement("div");
  m.className = "ctx";
  m.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : it.head ? `<div class="ctxh">${esc(it.head)}</div>` : `<button data-i="${i}"${it.danger ? ' class="danger"' : ""}>${icon(it.icon || "circle", "sm")}<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ""}</button>`).join("");
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
  const off = () => { m.remove(); $$(".ctxsel").forEach(c => c.classList.remove("ctxsel")); document.removeEventListener("mousedown", out, true); document.removeEventListener("keydown", key, true); };
  const out = e => { if (!m.contains(e.target)) off(); };
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); off(); } };
  setTimeout(() => { document.addEventListener("mousedown", out, true); document.addEventListener("keydown", key, true); });
  m.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) { off(); items[+b.dataset.i].run(); } });
}
async function renamePiece(slug) {
  const p = S.pieces.find(q => q.slug === slug) || S.piece;
  const n = await textPrompt("Rename piece", "Name in Studio (the headline in the words doesn't change)", p ? p.title : "");
  if (!n) return;
  await call("piece:rename", slug, n); await refresh(); toast("Renamed");
}
async function duplicatePiece(slug) { const c = await call("piece:duplicate", slug); await refresh(); toast("Duplicated"); return c; }
function pieceMenu(slug, x, y) {
  const p = S.pieces.find(q => q.slug === slug) || S.piece;
  if (!p) return;
  const cols = S.org.collections;
  const mod = S.init.platform === "darwin" ? "⌘" : "Ctrl+";
  const card = $(`.card[data-slug="${CSS.escape(slug)}"], .trow[data-slug="${CSS.escape(slug)}"]`);
  if (card) card.classList.add("ctxsel");
  popup(x, y, [
    { label: "Open", icon: "arrow-square-out", key: "Enter", run: () => openPiece(slug) },
    { label: "Rename…", icon: "pencil-simple", key: "F2", run: () => renamePiece(slug) },
    ...(p.formats.some(f => f.kind && f.kind !== "motion") ? [{ label: "Open design mode", icon: "layout", run: async () => { await openPiece(slug); act("design", {}); } }, { label: "Export…", icon: "export", key: `${mod}E`, run: () => exportDialog(slug) }] : []),
    { label: "Duplicate", icon: "copy-simple", key: `${mod}D`, run: async () => { const c = await duplicatePiece(slug); if (S.view === "piece") openPiece(c); } },
    "-",
    ...(cols.length ? [{ head: "Collections" }, ...cols.map(c => ({ label: (p.collections.includes(c.id) ? "Remove from " : "Add to ") + c.name, icon: p.collections.includes(c.id) ? "check" : "stack", run: () => org({ type: p.collections.includes(c.id) ? "collection.remove" : "collection.add", id: c.id, slug }) }))] : []),
    { label: "New collection with this piece…", icon: "plus", run: async () => { const n = await textPrompt("New collection", "Name"); if (n) org({ type: "collection.create", name: n, slug }); } },
    "-",
    { label: p.pinned ? "Unpin" : "Pin to top", icon: "push-pin", run: () => org({ type: "pin", slug, on: !p.pinned }) },
    { label: `Show in ${finder()}`, icon: "folder-open", run: () => call("files:reveal", slug, ".") },
    { label: p.archived ? "Move out of the archive" : "Archive", icon: "archive", run: () => org({ type: "archive", slug, on: !p.archived }) },
    { label: "Move to Trash…", icon: "trash", danger: true, run: async () => {
      if (!(await confirmBox("Move this piece to the Trash?", `"${p.title}" and all its files go to the ${S.init.platform === "win32" ? "Recycle Bin" : "Trash"}. You can put it back from there.`, "Move to Trash", true))) return;
      await call("piece:trash", slug); if (S.slug === slug) { S.view = "library"; S.slug = null; } await refresh(); renderContent(); toast("Moved to the Trash");
    } },
  ]);
}
async function wsMenu(e) {
  const r = e.target.closest("button").getBoundingClientRect();
  const recent = (S.init.settings.recent || []).filter(x => x !== S.ws);
  popup(r.left, r.bottom + 4, [
    ...(recent.length ? [{ head: "Recent" }] : []),
    ...recent.slice(0, 5).map(w => ({ label: w.split(/[\\/]/).pop(), icon: "folder", run: async () => { const o = await call("ws:open", w).catch(err => toast(err.message, "error")); if (o) enterWorkspace(o.workspace, o.name); } })),
    ...(recent.length ? ["-"] : []),
    { label: "Open another workspace…", icon: "folder-open", run: () => act("ws-choose") },
    { label: "New workspace…", icon: "plus", run: () => act("ws-create") },
    { label: "Find my work…", icon: "magnifying-glass", run: findFolders },
    { label: `Show in ${finder()}`, icon: "arrow-square-out", run: () => call("files:reveal", null) },
  ]);
}
async function org(op) {
  try { const r = await call("org:update", op); S.org = r.org; await refresh(); return r.result; } catch (e) { toast(e.message, "error"); }
}

// ---- search -------------------------------------------------------------------------------------------------------------
function searchBox() {
  const q = $("#q"), box = $("#results");
  let items = [], sel = -1;
  const hl = (s, needle) => { const i = s.toLowerCase().indexOf(needle.toLowerCase()); return i < 0 ? esc(s) : esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + needle.length)) + "</mark>" + esc(s.slice(i + needle.length)); };
  const where = rel => rel === "content.md" ? "The words" : rel === "claims.md" ? "Claims" : rel === "log.md" ? "Activity" : rel.startsWith("formats/") ? rel.replace(/^formats\/|\.md$/g, "").replace(/-/g, " ").replace(/^./, c => c.toUpperCase()) + " layout" : rel.startsWith("source/") ? "Material" : /-captions\.md$/.test(rel) ? "Captions" : rel.split("/").pop();
  const show = async () => {
    const v = q.value.trim();
    if (!v) { box.hidden = true; return; }
    const r = await call("search", v).catch(() => ({ pieces: [], files: [], text: [] }));
    const visibleRel = rel => S.technical || !/^(\.prism|wire)\//.test(rel);
    items = [...r.pieces.map(p => ({ kind: "piece", ...p })), ...r.files.filter(f => visibleRel(f.rel)).map(f => ({ kind: "file", ...f })), ...r.text.filter(t => visibleRel(t.rel)).map(t => ({ kind: "text", ...t }))];
    sel = items.length ? 0 : -1;
    const sec = (title, kind, fn) => { const l = items.filter(i => i.kind === kind); return l.length ? `<h5>${title}</h5>` + l.map(i => `<div class="res${items.indexOf(i) === sel ? " on" : ""}" data-i="${items.indexOf(i)}">${fn(i)}</div>`).join("") : ""; };
    const pc = slug => S.pieces.find(x => x.slug === slug);
    const th = slug => { const p = pc(slug); return p && p.thumb ? `<img src="${pfile(slug, p.thumb)}" alt="">` : icon("note", "sm"); };
    const friendlyFile = i => S.technical ? i.rel.split("/").pop() : (/-captions\.md$/.test(i.rel) ? "Captions" : where(i.rel) === i.rel.split("/").pop() ? i.rel.split("/").pop() : where(i.rel));
    box.innerHTML = ((sec("Pieces", "piece", i => `<div class="rt">${th(i.slug)}</div><div class="rb"><b>${hl(i.title, v)}</b><span>${esc(i.stage)}</span></div>`)
      + sec("Files", "file", i => `<div class="rt">${icon(fileIcon(i.rel), "sm")}</div><div class="rb"><b>${hl(friendlyFile(i), v)}</b><span>${esc(i.title)}</span></div>`)
      + sec("In the words", "text", i => `<div class="rt">${th(i.slug)}</div><div class="rb"><b>${esc(i.title)} <span class="muted">· ${esc(where(i.rel))}</span></b><span>${hl(i.snippet, v)}</span></div>`)) || `<p class="small muted" style="padding:10px">Nothing matches “${esc(v)}”.</p>`) + `<div class="rfoot"><span><kbd>${icon("arrow-up", "sm")}</kbd><kbd>${icon("arrow-down", "sm")}</kbd>to move</span><span><kbd>${icon("arrow-elbow-down-left", "sm")}</kbd>to open</span><span><kbd>Esc</kbd>to close</span></div>`;
    box.hidden = false;
  };
  const go = i => {
    const it = items[i];
    if (!it) return;
    box.hidden = true; q.value = ""; q.blur();
    if (it.kind === "piece") return openPiece(it.slug);
    const tab = it.rel === "content.md" ? "words" : it.rel === "claims.md" ? "claims" : it.rel === "log.md" ? "history" : it.rel.startsWith("formats/") || it.rel.startsWith("out/") ? "formats" : "files";
    openPiece(it.slug, tab);
    if (it.kind === "file" && !/\.md$/.test(it.rel)) call("files:open", it.slug, it.rel).catch(e => toast(e.message, "error"));
  };
  q.addEventListener("input", debounce(show, 140));
  q.addEventListener("focus", () => { if (q.value.trim()) show(); });
  q.addEventListener("keydown", e => {
    if (e.key === "Escape") { box.hidden = true; q.value = ""; q.blur(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); $$(".res", box).forEach(r => r.classList.toggle("on", +r.dataset.i === sel)); const on_ = $(".res.on", box); on_ && on_.scrollIntoView({ block: "nearest" }); }
    if (e.key === "Enter") { e.preventDefault(); go(sel); }
  });
  box.addEventListener("mousedown", e => { const r = e.target.closest(".res"); if (r) { e.preventDefault(); go(+r.dataset.i); } });
  q.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 150));
}

// ---- drops --------------------------------------------------------------------------------------------------------------
function dropImport(el) {
  el.addEventListener("dragover", e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); el.classList.add("over"); } });
  el.addEventListener("dragleave", e => { if (!el.contains(e.relatedTarget)) el.classList.remove("over"); });
  el.addEventListener("drop", async e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault(); el.classList.remove("over");
    const paths = [...e.dataTransfer.files].map(f => window.studio.pathForFile(f)).filter(Boolean);
    try {
      if (S.view === "piece" && S.slug && e.target.closest("[data-drop-material]")) {
        const added = await call("piece:addFiles", S.slug, paths, "source");
        toast(`Added ${plural(added.length, "file")} to the material`);
        return loadPiece(S.slug, true);
      }
      if (S.view === "piece" && S.slug) { newPiece({ files: paths }); return; }
      const res = await call("files:import", paths);
      await refresh();
      if (res.length === 1) openPiece(res[0].slug);
      toast(res.map(r => r.how === "opened" ? "Opened" : r.how === "material" ? "New piece from the material" : r.how === "content" ? "Imported the words" : r.how === "format" ? "Imported the layout" : "Copied the piece").join("\n"));
    } catch (err) { toast(err.message, "error"); }
  });
}

// ---- tasks and toasts ---------------------------------------------------------------------------------------------------
function clearToasts() { $$("#toasts .toast:not(.error)").forEach(t => t.remove()); }
// A finished task's card goes away on its own after a while; a failed one stays until it's dismissed.
function retireTask(t) { if (t.state === "done" && t.ok && !t.retiring) { t.retiring = setTimeout(() => { S.tasks.delete(t.id); renderTasks(); }, 9000); } }
function renderTasks() {
  for (const t of S.tasks.values()) retireTask(t);
  $("#tasks").innerHTML = [...S.tasks.values()].map(t => {
    const done = t.state === "done";
    const exp = done && t.ok && t.result && t.result.dest;
    const summary = done && t.ok ? (exp ? `Saved to ${t.result.destLabel || t.result.dest}${(t.result.results || []).some(r => r.notes && r.notes.length) ? ` · ${t.result.results.flatMap(r => r.notes || []).join(" ")}` : ""}` : (t.lines.some(l => /^(wrote|OK)\b/.test(l)) ? "Built and checked" : "Done")) : "";
    return `<div class="task${done ? (t.ok ? " ok" : " bad") : ""}"><div class="row">${done ? icon(t.ok ? "check-circle" : "warning", "sm") : '<div class="spin"></div>'}<b>${esc(t.label)}</b><div class="spacer"></div>${exp ? `<button class="btn sm" data-task-reveal="${esc(t.result.dest)}">${icon("folder-open", "sm")}Show</button>` : ""}${done ? `<button class="btn ghost sm icon" data-task-close="${t.id}" title="Dismiss">${icon("x", "sm")}</button>` : ""}</div>
    ${t.error ? `<pre>${esc(t.error)}</pre>` : summary ? `<p class="small muted" style="margin-top:4px;overflow-wrap:anywhere">${esc(summary)}</p>` : !done && S.technical && t.lines.length ? `<pre>${esc(t.lines.slice(-6).join("\n"))}</pre>` : !done ? `<p class="small muted" style="margin-top:4px">${esc(t.lines.length ? "Working…" : "Starting…")}</p>` : ""}</div>`;
  }).join("");
}
function plainError(r) {
  const fails = (r.results || []).filter(x => !x.ok);
  if (!fails.length) return null;
  return fails.map(x => {
    const log = x.log || "";
    if (/stray|not in content\.md/i.test(log)) return `${x.name}: a number in the layout isn't in the approved words. Ask the assistant to fix it.`;
    return `${x.name}: the ${x.step === "verify" ? "check" : "build"} didn't pass.${S.technical ? "\n" + log.split("\n").slice(-6).join("\n") : " Turn on technical details in Settings to see why."}`;
  }).join("\n");
}
function taskEvent(ev) {
  const t = S.tasks.get(ev.id) || { id: ev.id, label: ev.label || "Working", slug: ev.slug, lines: [], state: "running" };
  if (ev.label) t.label = ev.label;
  if (ev.line != null && ev.line.trim()) t.lines.push(ev.line);
  if (ev.state === "done") {
    t.state = "done"; t.ok = ev.ok; t.result = ev.result;
    t.error = ev.error || (!ev.ok && ev.result ? plainError(ev.result) : null);
    if (ev.ok) setTimeout(() => { S.tasks.delete(t.id); renderTasks(); }, t.result && t.result.dest ? 9000 : 3500);
    if (t.slug && t.slug === S.slug) loadPiece(S.slug, true);
    refresh();
  }
  S.tasks.set(t.id, t);
  renderTasks();
}

// ---- actions --------------------------------------------------------------------------------------------------------------
async function act(name, el = {}, e) {
  const d = el.dataset || {};
  try {
    switch (name) {
      case "ws-create": { const w = await call("ws:create"); if (w) await enterWorkspace(w.workspace, w.name); break; }
      case "ws-choose": { const w = await call("ws:choose"); if (w) await enterWorkspace(w.workspace, w.name); break; }
      case "ws-open": { const w = await call("ws:open", d.path); await enterWorkspace(w.workspace, w.name); break; }
      case "ws-sample": { const w = await call("ws:sample"); await enterWorkspace(w.workspace, w.name); toast("Setting up the sample…"); break; }
      case "ws-menu": wsMenu(e); break;
      case "find-folders": findFolders(); break;
      case "settings": settingsDialog(); break;
      case "new-piece": newPiece(); break;
      case "open-any": { const r = await call("files:openAny"); if (r) { if (r.workspace !== S.ws) await enterWorkspace(r.workspace, r.workspace.split(/[\\/]/).pop()); else await refresh(); if (r.slug) openPiece(r.slug); } break; }
      case "sample": await call("kit:sample"); toast("Adding the sample piece…"); break;
      case "filter": S.filter = { type: d.type, value: d.value || undefined }; S.view = "library"; S.slug = null; clearToasts(); renderSide(); renderContent(); renderClaude(); $("#content").scrollTop = 0; break;
      case "sort": S.sort = { key: d.v, dir: d.v === "title" ? 1 : -1 }; renderContent(); break;
      case "sortcol": S.sort = S.sort.key === d.v ? { key: d.v, dir: -S.sort.dir } : { key: d.v, dir: d.v === "updated" || d.v === "formats" ? -1 : 1 }; renderContent(); break;
      case "layout": S.layout = d.v; call("settings:set", { view: d.v }); renderContent(); break;
      case "piece": openPiece(d.slug); break;
      case "card-menu": { const r = el.getBoundingClientRect(); pieceMenu(d.slug, r.left - 180, r.bottom + 4); break; }
      case "back": S.view = "library"; S.slug = null; S.piece = null; clearToasts(); renderSide(); renderContent(); renderClaude(); break;
      case "tab": S.tab = d.v; renderContent(); break;
      case "pin": await org({ type: "pin", slug: S.slug, on: !S.piece.pinned }); break;
      case "piece-menu": { const r = el.getBoundingClientRect(); pieceMenu(S.slug, r.right - 240, r.bottom + 4); break; }
      case "collection-menu": { const r = el.getBoundingClientRect(); popup(r.right - 220, r.bottom + 4, [
        { label: "Rename collection…", icon: "pencil-simple", run: async () => { const c = S.org.collections.find(x => x.id === d.id); const n = await textPrompt("Rename collection", "Name", c.name); if (n) await org({ type: "collection.rename", id: d.id, name: n }); renderContent(); } },
        { label: "Delete collection…", icon: "trash", danger: true, run: async () => { if (await confirmBox("Delete this collection?", "The pieces stay in the workspace; only the collection goes.", "Delete collection", true)) { await org({ type: "collection.delete", id: d.id }); act("filter", { dataset: { type: "all" } }); } } },
      ]); break; }
      case "reveal": await call("files:reveal", S.slug, d.rel || "."); break;
      case "open-file": await call("files:open", S.slug, d.rel); break;
      case "copy": await call("clipboard:write", d.v); toast("Copied"); break;
      case "external": await call("open:external", d.href); break;
      case "add-material": { const f = await call("files:pick", { title: "Add material" }); if (f.length) { await call("piece:addFiles", S.slug, f, "source"); toast(`Added ${plural(f.length, "file")} to the material`); loadPiece(S.slug, true); } break; }
      case "design": clearToasts(); S.design = await openDesign(designCtx(), S.slug, d.v || null); break;
      case "export": exportDialog(S.slug, d.v || null); break;
      case "toggle-claude": if (S.view === "piece") S.panel.piece = !S.panel.piece; else S.panel.library = !S.panel.library; renderClaude(); break;
      case "send": say($("#say").value); break;
      case "cowork": cowork($("#say").value || ""); break;
      case "suggest": if (d.v === "Start drafting") { const pr = await call("piece:brief", S.slug); say(pr || "Draft this piece from the material in source/."); } else say(d.v); break;
      case "say": say(d.v); break;
      case "approve": say("Approve the draft."); break;
      case "claude-brief": { const pr = await call("piece:brief", S.slug); say(pr || "Draft this piece from its material."); break; }
      case "claude-stop": await call("claude:stop", S.view === "piece" ? S.slug : null); break;
      case "undo-turn": await call("claude:undo", S.slug, d.v); toast("Put back as it was before that message"); loadPiece(S.slug, true); break;
      case "goto-comment": {
        const c = (S.piece.comments || []).find(x => x.id === d.v); if (!c) break;
        if (c.target.kind === "layout") { clearToasts(); S.design = await openDesign(designCtx(), S.slug, c.target.format || null, { comment: c.id }); break; }
        S.tab = "words"; renderContent();
        const t = $(`[data-cid="${CSS.escape(c.id)}"]`); if (t) { t.scrollIntoView({ block: "center" }); t.classList.add("flash"); }
        break;
      }
      case "toggle-resolved": S.showResolved = !S.showResolved; renderContent(); break;
      case "signoff": { const r = await call("words:approve", S.slug, S.piece && S.piece.version); toast(`Approved v${r.version}. Exports now carry signed-off words.`); loadPiece(S.slug, true); break; }
      case "compare": { const h = (S.piece.history || []).find(x => x.id === d.v); compareDialog(d.v, h ? `Words at v${h.version || "?"} compared with now` : "Compare versions"); break; }
      case "compare-approved": { const h = (S.piece.history || []).find(x => x.version === S.piece.approvedVersion); if (h) compareDialog(h.id, `Approved v${S.piece.approvedVersion} compared with now (v${S.piece.version})`); else toast("Studio has no copy of the approved version to compare with."); break; }
      case "name-version": { const n = await textPrompt("Name this version", "A name to find it by in History, like “Sent to Dana for review”", ""); if (n) { await call("history:name", S.slug, n); toast("Version named"); loadPiece(S.slug, true); } break; }
      case "check-next": case "check-prev": {
        const flags = $$(".doc.words mark.flagged"); if (!flags.length) break;
        S.checkAt = ((S.checkAt == null ? -1 : S.checkAt) + (name === "check-next" ? 1 : -1) + flags.length) % flags.length;
        const m = flags[S.checkAt]; m.scrollIntoView({ block: "center", behavior: "smooth" }); flags.forEach(f => f.classList.toggle("cur", f === m));
        const at = $("#ck-at"); if (at) at.textContent = S.checkAt + 1; break;
      }
      case "restore": await call("history:restore", S.slug, d.v); toast("Went back to that version. The version it replaced is kept too."); loadPiece(S.slug, true); break;
      case "pending-send": { const list = S.piece.pending || []; say(`Design-mode edits in Prism Studio that change numbers, for the number check and the approved words:\n${list.map(p => `- ${p.format} ${p.block}: "${p.was}" → "${p.now}"`).join("\n")}`); await call("board:pendingClear", S.slug); break; }
      case "flag-keep": case "flag-cut": await call("words:flag", S.slug, +d.n, name === "flag-cut" ? "cut" : "keep"); toast(name === "flag-cut" ? "Cut the flagged sentence" : "Kept the sentence; the flag is cleared"); loadPiece(S.slug, true); break;
      case "flag-ask": { const note = el.closest(".flag").querySelector("div").textContent.replace(/^Check \d+\s*/, ""); say(`In the words, fix the sentence flagged in check ${d.n} as its note suggests: ${note}`); break; }
      case "para-edit": paraEdit(el.closest(".para")); break;
      case "collection-new": { const n = await textPrompt("New collection", "Name"); if (n) { const id = await org({ type: "collection.create", name: n }); if (id) act("filter", { dataset: { type: "collection", value: id } }); } break; }
      case "reveal-workspace": await call("files:reveal", null); break;
      case "search": $("#q") && $("#q").focus(); break;
    }
  } catch (err) { toast(err.message, "error"); }
}

// A paragraph of the words edited where it is: its Markdown in a box, saved straight back into the words.
function paraEdit(el) {
  const [a, b] = el.dataset.lines.split("-").map(Number);
  const src = S.piece.content.replace(/\r\n/g, "\n").split("\n").slice(a, b).join("\n");
  const box = document.createElement("div");
  box.className = "pedit-box";
  box.innerHTML = `<textarea>${esc(src)}</textarea><div class="row"><span class="small muted">*italic*, **bold**. ${S.init.platform === "darwin" ? "⌘" : "Ctrl"}+Enter saves, Esc cancels.</span><div class="spacer"></div><button class="btn sm" data-pe="cancel">Cancel</button><button class="btn sm primary" data-pe="save">Save</button></div>`;
  el.replaceWith(box);
  const ta = $("textarea", box);
  ta.style.height = Math.max(80, ta.scrollHeight + 4) + "px";
  ta.focus();
  const save = async () => { try { await call("words:edit", S.slug, a, b, ta.value); toast("Saved to the words"); } catch (err) { toast(err.message, "error"); } box.remove(); loadPiece(S.slug, true); };
  const cancel = () => { box.remove(); loadPiece(S.slug, true); };
  box.addEventListener("click", e => { const t = e.target.closest("[data-pe]"); if (t) (t.dataset.pe === "save" ? save : cancel)(); });
  ta.addEventListener("keydown", e => { if (e.key === "Escape") cancel(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
}

function designCtx() {
  return {
    S, call, toast, icon, esc, say, cowork, exportDialog, threadsHtml,
    back: async () => { S.design = null; shell(); S.view = "piece"; await refresh(); },
  };
}

// ---- events ---------------------------------------------------------------------------------------------------------------
function events() {
  document.addEventListener("click", e => {
    const cm = e.target.closest("[data-cm]");
    if (cm) { e.preventDefault(); e.stopPropagation(); commentAction(cm).catch(err => toast(err.message, "error")); return; }
    const tc = e.target.closest("[data-task-close]");
    if (tc) { S.tasks.delete(+tc.dataset.taskClose); renderTasks(); return; }
    const tr = e.target.closest("[data-task-reveal]");
    if (tr) { call("export:reveal", tr.dataset.taskReveal).catch(err => toast(err.message, "error")); return; }
    const t = e.target.closest("[data-act]");
    if (t && !t.closest(".ctx") && !t.closest(".design")) { e.preventDefault(); e.stopPropagation(); act(t.dataset.act, t, e); return; }
    const a = e.target.closest("a[data-href]");
    if (a) { e.preventDefault(); call("open:external", a.dataset.href).catch(err => toast(err.message, "error")); }
  });
  document.addEventListener("keydown", e => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "k" && !S.design) { e.preventDefault(); act("search"); }
    if (mod && e.key.toLowerCase() === "j" && !S.design && S.ws) { e.preventDefault(); act("toggle-claude"); }
    if (mod && e.key.toLowerCase() === "e" && !S.design && S.view === "piece") { e.preventDefault(); act("export"); }
    if (e.key === "F8" && !S.design && S.view === "piece" && S.tab === "words") { e.preventDefault(); act(e.shiftKey ? "check-prev" : "check-next"); }
  });
  // A picture that isn't there shows as a labelled box or the format's icon, never a broken image.
  document.addEventListener("error", e => {
    const img = e.target;
    if (img.tagName !== "IMG") return;
    if (img.dataset.fallbackIcon) { const s = document.createElement("span"); s.className = "fph"; s.innerHTML = icon(img.dataset.fallbackIcon); img.replaceWith(s); return; }
    if (!img.dataset.fallback) return;
    const box = document.createElement("span");
    box.className = "imgmissing";
    box.textContent = `${img.dataset.fallback} (picture not in this piece's folder yet)`;
    img.replaceWith(box);
  }, true);
  const refreshSoon = debounce(slugs => {
    if (S.design) return;
    if (S.view === "piece" && S.slug && (!slugs || slugs.includes(S.slug))) loadPiece(S.slug, true);
    refresh();
  }, 250);
  on("ws:changed", ({ slugs }) => refreshSoon(slugs));
  on("focus", () => refreshSoon(null));
  on("task", taskEvent);
  on("toast", t => toast(t.text, t.kind));
  on("comments", ({ slug }) => { if (slug === S.slug) afterComment().catch(() => {}); });
  on("thumbs", ({ slug }) => refreshSoon([slug]));
  on("preview", ev => {
    const key = `${ev.slug}/${ev.name}`, was = S.live[key];
    S.live[key] = ev.state === "building" ? "building" : "";
    if (!S.design && S.view === "piece" && S.slug === ev.slug && was !== S.live[key] && (S.tab === "formats" || S.tab === "overview")) { const c = $("#content"), y = c ? c.scrollTop : 0; renderContent(); if (c) c.scrollTop = y; } if (S.design && S.design.onPreview) S.design.onPreview(ev); });
  on("claude", ev => {
    const key = ev.slug || "";
    const list = S.live[key] = S.live[key] || [];
    if (ev.kind === "text") list.push({ role: "assistant", text: ev.text });
    else if (ev.kind === "tool") list.push({ role: "activity", label: ev.label, detail: ev.detail });
    else if (ev.kind === "tool_error") list.push({ role: "tool_error", text: ev.text });
    else if (ev.kind === "done") list.push({ role: "done", ok: ev.ok, text: ev.text, cost: ev.cost });
    else if (ev.kind === "changes") list.push({ role: "changes", snapshot: ev.snapshot, changed: ev.changed });
    else if (ev.kind === "closed") {
      S.running[key] = false;
      setTimeout(() => { S.live[key] = []; if (S.view === "piece" && S.slug === ev.slug) loadPiece(ev.slug, true); else renderClaude(); refresh(); }, 250);
      return;
    }
    if ((S.view === "piece" ? S.slug : "") === (ev.slug || "")) renderClaude();
  });
  on("menu", id => act(id, {}));
  on("open-path", async p => {
    try {
      const r = await call("app:open-path", p);
      if (r.workspace !== S.ws) await enterWorkspace(r.workspace, r.workspace.split(/[\\/]/).pop()); else await refresh();
      if (r.slug) openPiece(r.slug);
    } catch (err) { toast(err.message, "error"); }
  });
}

boot().catch(e => { document.body.innerHTML = `<pre style="padding:20px;white-space:pre-wrap">Prism Studio couldn't start:\n${esc(e.stack || e.message)}</pre>`; });

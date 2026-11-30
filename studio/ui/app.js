// Prism Studio's window: the library of pieces, a piece's words, formats, files and log, Claude beside it, and the dialogs.
import { esc, $, $$, call, on, icon, pfile, ago, size, plural, STAGES, stagePill, KIND_ICON, fileIcon, isImage, toast, debounce } from "./util.js";
import { render as md, chat as chatHtml } from "./md.js";
import { openDesign } from "./design.js";

const GLYPH = '<svg viewBox="168.23 0 66.26 57.39" aria-hidden="true"><polygon fill="#769df8" points="217.42 9.86 209.46 23.64 218 28.57 234.49 0 201.28 0 201.28 9.86 217.42 9.86"/><polygon fill="#e7707f" points="218 28.57 209.46 23.64 201.36 37.67 193.22 23.57 184.68 28.5 201.36 57.39 218 28.57"/><polygon fill="#eaa440" points="185.3 9.86 201.28 9.86 201.28 0 168.23 0 184.68 28.5 193.22 23.57 185.3 9.86"/></svg>';
const OUTPUTS = [
  { fam: "Print", items: [["sheet", "Sheet"], ["brochure", "Brochure"], ["5x7", "5x7 card"]] },
  { fam: "Deck", items: [["deck", "Deck"]] },
  { fam: "Social and email", items: [["social", "Social posts"], ["stories", "Story"], ["carousel", "Carousel"], ["email", "Email header"], ["html-email", "HTML email"]] },
  { fam: "Web, blog or film", items: [["blog", "Blog post"], ["web", "Website page"], ["illustration", "Website illustration"], ["motion", "Animated film"]] },
];
const PIECE_TYPES = ["Case study", "One-pager", "Announcement", "Event invite", "Guide", "Blog post", "Newsletter"];

const S = {
  init: null, ws: null, name: null, pieces: [], org: { collections: [], pinned: [], archived: [] },
  view: "welcome", filter: { type: "all" }, sort: "recent", layout: "grid",
  slug: null, piece: null, tab: "overview", claudeOpen: true, claude: { available: false },
  brands: [], packages: [], live: {}, running: {}, tasks: new Map(), design: null,
};
const defaultBrand = () => (S.brands.find(b => b.default) || {}).id || null;
const brandName = id => (S.brands.find(b => b.id === id) || {}).name || id;

// ---- boot ---------------------------------------------------------------------------------------------------------------
async function boot() {
  S.init = await call("app:init");
  document.body.classList.toggle("mac", S.init.platform === "darwin");
  S.claude = S.init.claude;
  S.layout = S.init.settings.view || "grid";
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
    <div class="row" style="gap:14px"><span style="width:46px">${GLYPH}</span><div class="band"><i style="background:var(--h1)"></i><i style="background:var(--h2)"></i><i style="background:var(--h3)"></i><i style="background:var(--h4)"></i></div></div>
    <div style="display:grid;gap:10px"><h1>Prism Studio</h1><p class="lede">Your Prism pieces live in a workspace folder on this computer: the material, the approved words, every format, its design-mode boards and the files it built. Choose where yours live.</p></div>
    <div class="wacts">
      <button class="wact" data-act="ws-create">${icon("plus")}<b>Create a workspace</b><span>A new folder, in Documents by default</span></button>
      <button class="wact" data-act="ws-choose">${icon("folder-open")}<b>Open a folder</b><span>A workspace you already use with Prism</span></button>
      <button class="wact" data-act="find-folders">${icon("magnifying-glass")}<b>Find Prism folders</b><span>Look for workspaces and pieces on this computer</span></button>
    </div>
    ${recent.length ? `<div style="display:grid;gap:6px"><h4>Recent</h4><div class="recent">${recent.map(r => `<button data-act="ws-open" data-path="${esc(r)}">${icon("folder")}<b>${esc(r.split(/[\\/]/).pop())}</b><span>${esc(r)}</span></button>`).join("")}</div></div>` : ""}
  </div></div>`;
}

// ---- shell ----------------------------------------------------------------------------------------------------------------
function shell() {
  $("#app").innerHTML = `<div class="shell">
    <aside class="side" id="side"></aside>
    <main class="main">
      <div class="top">
        <div class="search" id="search">${icon("magnifying-glass")}<input id="q" placeholder="Search pieces, files and words" autocomplete="off" spellcheck="false"><kbd>${S.init.platform === "darwin" ? "⌘K" : "Ctrl K"}</kbd><div class="results" id="results" hidden></div></div>
        <button class="btn ghost" style="margin-left:auto" data-act="open-any" title="Open a Prism file or folder">${icon("folder-open")}Open</button>
        <button class="btn primary" data-act="new-piece">${icon("plus")}New piece</button>
        <button class="btn ghost icon" data-act="toggle-claude" title="Claude panel">${icon("sparkle")}</button>
      </div>
      <div class="content dropzone" id="content"></div>
    </main>
    <aside class="claude${S.claudeOpen ? "" : " off"}" id="claude"></aside>
  </div>`;
  searchBox();
  dropImport($("#content"));
  renderSide(); renderContent(); renderClaude();
}

async function refresh() {
  if (!S.ws) return;
  try {
    const r = await call("pieces:list");
    S.pieces = r.pieces; S.org = r.org;
  } catch (e) { toast(e.message, "error"); }
  renderSide();
  if (S.view === "library") renderContent();
  if (S.view === "piece" && S.slug) await loadPiece(S.slug, true);
}

function counts() {
  const live = S.pieces.filter(p => !p.archived);
  const c = { all: live.length, pinned: live.filter(p => p.pinned).length, archive: S.pieces.length - live.length };
  for (const st of ["draft", "approved", "design", "exported"]) c[st] = live.filter(p => p.stage === st || (st === "design" && p.stage === "quick")).length;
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
    <div class="brand">${GLYPH}<div style="display:grid"><b>Prism Studio</b><span>Kit ${esc(S.init.kit.version || "?")}</span></div></div>
    <button class="wsbtn" data-act="ws-menu" title="${esc(S.ws)}">${icon("folder")}<span class="nm">${esc(S.name)}</span>${icon("caret-down", "sm")}</button>
    ${nav("all", "", icon("squares-four"), "All pieces", c.all)}
    ${nav("pinned", "", icon("push-pin"), "Pinned", c.pinned)}
    <div class="navh">Stages</div>
    ${nav("stage", "draft", dot("var(--h2)"), "In proof", c.draft)}
    ${nav("stage", "approved", dot("var(--h3)"), "Approved", c.approved)}
    ${nav("stage", "design", dot("var(--h4)"), "In design", c.design)}
    ${nav("stage", "exported", dot("var(--accent)"), "Exported", c.exported)}
    <div class="navh">Collections <button class="btn ghost sm icon" data-act="collection-new" title="New collection">${icon("plus", "sm")}</button></div>
    ${S.org.collections.length ? S.org.collections.map(col => nav("collection", col.id, icon("stack"), col.name, col.pieces.filter(s => S.pieces.some(p => p.slug === s && !p.archived)).length, `data-drop-collection="${esc(col.id)}"`)).join("") : `<p class="small muted" style="padding:2px 10px">Drag pieces onto a collection to group them.</p>`}
    ${brands.length ? `<div class="navh">Brands</div>${brands.map(b => nav("brand", b, icon("palette"), brandName(b), S.pieces.filter(p => !p.archived && (p.brand || defaultBrand()) === b).length)).join("")}` : ""}
    <div class="sidefoot">
      ${nav("archive", "", icon("archive"), "Archive", c.archive)}
      <button class="nav" data-act="settings">${icon("gear-six")}<span>Settings</span></button>
      <div class="cstat${S.claude.available ? " ok" : ""}" title="${esc(S.claude.path || "")}"><i></i>${S.claude.available ? `Claude Code ${esc((S.claude.version || "").replace(/\s*\(.*\)/, ""))}` : "Cowork handoff (no Claude Code)"}</div>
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
  if (f.type === "stage") list = list.filter(p => p.stage === f.value || (f.value === "design" && p.stage === "quick"));
  if (f.type === "collection") list = list.filter(p => p.collections.includes(f.value));
  if (f.type === "brand") list = list.filter(p => (p.brand || defaultBrand()) === f.value);
  return S.sort === "title" ? list.sort((a, b) => a.title.localeCompare(b.title)) : list.sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
}
function libraryTitle() {
  const f = S.filter;
  if (f.type === "pinned") return "Pinned";
  if (f.type === "archive") return "Archive";
  if (f.type === "stage") return STAGES.find(s => s.id === f.value).label;
  if (f.type === "collection") return (S.org.collections.find(c => c.id === f.value) || {}).name || "Collection";
  if (f.type === "brand") return brandName(f.value);
  return "All pieces";
}
const thumb = p => p.thumb ? `<img loading="lazy" src="${pfile(p.slug, p.thumb)}" alt=""${/-preview\.png$/.test(p.thumb) ? ' class="pv"' : ""}>` : "";
const placeholder = p => `<div class="ph">${icon(p.formats.length ? KIND_ICON[p.formats[0].kind] || "file-text" : p.stage === "new" ? "files" : "note")}<span class="small">${p.stage === "new" ? "Material only" : p.formats.length ? plural(p.formats.length, "format") : "Words only"}</span></div>`;

function renderLibrary() {
  const list = visible(), f = S.filter;
  const head = `<div class="lhead"><h1>${esc(libraryTitle())}</h1><span class="count">${plural(list.length, "piece")}</span><div class="spacer"></div>
    ${f.type === "collection" ? `<button class="btn ghost sm" data-act="collection-rename" data-id="${esc(f.value)}">${icon("pencil-simple", "sm")}Rename</button><button class="btn ghost sm danger" data-act="collection-delete" data-id="${esc(f.value)}">${icon("trash", "sm")}Delete collection</button>` : ""}
    <div class="seg"><button class="${S.sort === "recent" ? "on" : ""}" data-act="sort" data-v="recent">Recent</button><button class="${S.sort === "title" ? "on" : ""}" data-act="sort" data-v="title">A to Z</button></div>
    <div class="seg"><button class="${S.layout === "grid" ? "on" : ""}" data-act="layout" data-v="grid" title="Grid">${icon("squares-four", "sm")}</button><button class="${S.layout === "list" ? "on" : ""}" data-act="layout" data-v="list" title="List">${icon("list", "sm")}</button></div></div>`;
  if (!list.length) {
    const none = !S.pieces.length;
    return head + `<div class="empty">${icon(none ? "sparkle" : "stack")}<h2>${none ? "No pieces yet" : "Nothing here"}</h2>
      <p>${none ? "Start a piece from your notes, a transcript or a document, open a Prism file you already have, or add the sample piece to look around." : f.type === "collection" ? "Drag pieces from All pieces onto this collection in the sidebar." : "Pieces show up here as they move through Prism."}</p>
      ${none ? `<div class="row"><button class="btn primary" data-act="new-piece">${icon("plus")}New piece</button><button class="btn" data-act="open-any">${icon("folder-open")}Open a file</button><button class="btn" data-act="sample">${icon("sparkle")}Add the sample piece</button></div><p class="small">You can also drop files anywhere in this window.</p>` : ""}</div>`;
  }
  if (S.layout === "list") {
    return head + `<div class="list">${list.map(p => `<div class="lrow" data-act="piece" data-slug="${esc(p.slug)}" draggable="true">
      <div class="mini">${thumb(p) || icon(KIND_ICON[(p.formats[0] || {}).kind] || "note")}</div>
      <div><b>${p.pinned ? icon("push-pin", "sm") + " " : ""}${esc(p.title)}</b><span class="small muted">${esc(p.slug)}</span></div>
      <div>${stagePill(p)}</div>
      <div class="small muted">${esc([brandName(p.brand || defaultBrand()), p.formats.length ? plural(p.formats.length, "format") : "no formats"].filter(Boolean).join(" · "))}</div>
      <div class="small muted">${ago(p.updated)}</div></div>`).join("")}</div>`;
  }
  return head + `<div class="grid">${list.map(p => `<div class="card" data-act="piece" data-slug="${esc(p.slug)}" draggable="true" title="${esc(p.title)}">
    <div class="th">${thumb(p) || placeholder(p)}</div>
    ${p.pinned ? `<span class="pin">${icon("push-pin", "sm")}</span>` : ""}
    <div class="bd"><div class="tt">${esc(p.title)}</div>
      <div class="mt">${stagePill(p)}${p.checks && p.stage === "draft" ? `<span class="chip">${plural(p.checks, "flag")}</span>` : ""}</div>
      <div class="mt">${esc([brandName(p.brand || defaultBrand()), p.formats.length ? plural(p.formats.length, "format") : "", ago(p.updated)].filter(Boolean).join(" · "))}</div></div></div>`).join("")}</div>`;
}

function renderContent() {
  const el = $("#content");
  if (!el) return;
  if (S.view === "library") { el.innerHTML = renderLibrary(); cardsDraggable(el); }
  else if (S.view === "piece") el.innerHTML = S.piece ? renderPiece() : `<div class="empty"><div class="spin"></div></div>`;
}
function cardsDraggable(el) {
  $$("[draggable=true][data-slug]", el).forEach(c => {
    c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/prism-slug", c.dataset.slug); e.dataTransfer.effectAllowed = "copy"; c.classList.add("drag"); });
    c.addEventListener("dragend", () => c.classList.remove("drag"));
    c.addEventListener("contextmenu", e => { e.preventDefault(); pieceMenu(c.dataset.slug, e.clientX, e.clientY); });
  });
}

// ---- a piece ----------------------------------------------------------------------------------------------------------------
async function openPiece(slug, tab) {
  S.view = "piece"; S.slug = slug; S.tab = tab || "overview"; S.piece = null;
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
  if (S.design || !content) return;
  const scroll = content.scrollTop;
  renderContent(); renderClaude();
  if (keep) content.scrollTop = scroll;
}

function nextStep(p) {
  const prompt = p.brief ? "start" : null;
  switch (p.stage) {
    case "new": return { text: `Prism hasn't drafted this yet. Claude reads the material in source/ (${plural(p.sources.length, "file")}) and drafts the words for your proof.`, acts: [prompt && S.claude.available ? ["claude-brief", "Start drafting with Claude", "primary"] : null, prompt ? ["cowork-brief", "Copy for Cowork", ""] : null, ["add-material", "Add material", ""]].filter(Boolean) };
    case "draft": return { text: p.checks ? `The words are waiting for your proof. ${plural(p.checks, "flag")} from the reviewer to resolve or accept.` : "The words are waiting for your proof.", acts: [["tab", "Read the words", "primary", "words"], ["say", "Approve the words", "", "Approve the draft."]] };
    case "approved": return { text: `Approved at v${p.version}. Ask for the outputs and Prism lays each one out${p.exportsWanted.length ? `: ${p.exportsWanted.join(", ")}` : ""}.`, acts: [["say", `Produce ${p.exportsWanted.length ? p.exportsWanted.join(", ") : "the outputs"}`, "primary", `Produce ${p.exportsWanted.length ? "the " + p.exportsWanted.join(", ") : "the outputs I asked for"}.`]] };
    case "design": case "quick": return { text: "Design mode is ready: rearrange each format, then build the files.", acts: [["design", "Open design mode", "primary"], ["build-all", "Build the files", ""], S.claude.available ? ["say", "Ask Claude: done", "", "Done."] : null].filter(Boolean) };
    case "exported": return { text: `Every format is built and verified at v${p.version}.`, acts: [["tab", "See the files", "primary", "formats"], ["design", "Open design mode", ""]] };
    default: return null;
  }
}

function renderPiece() {
  const p = S.piece;
  const order = ["new", "draft", "approved", "design", "exported"];
  const at = order.indexOf(p.stage === "quick" ? "design" : p.stage);
  const track = STAGES.map((s, i) => `<div class="${i < at ? "done" : i === at ? "now" : ""}" style="--h:${s.hue}">${esc(s.label)}</div>`).join("");
  const nx = nextStep(p);
  const buildable = p.formats.filter(f => f.kind && f.kind !== "motion");
  const tabs = [["overview", "Overview"], ["words", "Words", p.content ? "" : "–"], ["claims", "Claims"], ["formats", "Formats", p.formats.length], ["files", "Files", p.files.filter(f => !f.dir).length], ["log", "Log"]];
  return `<div class="crumbs"><a data-act="back">${esc(libraryTitle())}</a>${icon("caret-right", "sm")}<span>${esc(p.slug)}</span></div>
  <div class="phead"><div><h1>${esc(p.title)}</h1>${p.subtitle ? `<p class="sub">${esc(p.subtitle)}</p>` : ""}
    <div class="pmeta">${stagePill(p)}${p.brand || defaultBrand() ? `<span class="chip">${icon("palette", "sm")}&nbsp;${esc(brandName(p.brand || defaultBrand()))}</span>` : ""}${p.version ? `<span class="chip">v${p.version}</span>` : ""}${p.package ? `<span class="chip">${esc(p.package)} package</span>` : ""}${p.figures === "illustrative" ? `<span class="chip">Illustrative figures</span>` : ""}${p.canvas ? `<a class="chip" data-act="external" data-href="${esc(p.canvas)}">${icon("arrow-square-out", "sm")}&nbsp;Claude Design canvas</a>` : ""}</div></div>
    <div class="row">${p.formats.length ? `<button class="btn" data-act="design">${icon("layout")}Design mode</button>` : ""}${buildable.length ? `<button class="btn" data-act="build-all">${icon("hammer")}Build all</button>` : ""}
      <button class="btn icon" data-act="reveal" title="Show in folder">${icon("folder-open")}</button>
      <button class="btn icon" data-act="pin" title="${p.pinned ? "Unpin" : "Pin"}" style="${p.pinned ? "color:var(--accent)" : ""}">${icon("push-pin")}</button>
      <button class="btn icon" data-act="piece-menu" title="More">${icon("dots-three")}</button></div></div>
  <div class="track">${track}</div>
  ${nx ? `<div class="next">${icon("flag")}<p>${esc(nx.text)}</p>${nx.acts.map(([a, l, k, v]) => `<button class="btn ${k}" data-act="${a}" ${v ? `data-v="${esc(v)}"` : ""}>${esc(l)}</button>`).join("")}</div>` : ""}
  <div class="tabs">${tabs.map(([id, l, n]) => `<button class="${S.tab === id ? "on" : ""}" data-act="tab" data-v="${id}">${l}${n !== undefined && n !== "" ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>
  <div id="tab">${renderTab(p)}</div>`;
}

function renderTab(p) {
  switch (S.tab) {
    case "words": return p.content ? `<div class="row" style="margin-bottom:12px"><button class="btn sm" data-act="open-file" data-rel="content.md">${icon("arrow-square-out", "sm")}Open content.md</button>${p.stage === "draft" ? `<button class="btn sm primary" data-act="say" data-v="Approve the draft.">${icon("seal-check", "sm")}Approve the words</button>` : ""}<span class="small muted">Edits you save in your editor show here as soon as they're saved.</span></div><article class="doc">${md(p.content, { slug: p.slug })}</article>` : `<div class="empty">${icon("note")}<h2>No words yet</h2><p>Claude writes content.md from the material in source/.</p></div>`;
    case "claims": return p.claims ? `<div class="row" style="margin-bottom:12px"><button class="btn sm" data-act="open-file" data-rel="claims.md">${icon("arrow-square-out", "sm")}Open claims.md</button><span class="small muted">Every number, quote and claim, with its source.</span></div><article class="doc">${md(p.claims, { slug: p.slug, front: false })}</article>` : `<div class="empty">${icon("seal-check")}<h2>No claims ledger yet</h2><p>It is written with the draft.</p></div>`;
    case "formats": return formatsTab(p, true);
    case "files": return filesTab(p);
    case "log": return p.log ? `<article class="doc">${md(p.log, { slug: p.slug, front: false })}</article>` : `<div class="empty"><p>No log yet.</p></div>`;
    default: return overviewTab(p);
  }
}

function outputChips(p, f) {
  return f.outputs.filter(o => !o.preview).map(o => `<div class="out" data-act="open-file" data-rel="${esc(o.rel)}" title="${esc(o.rel)}"><div class="tn">${isImage(o.rel) ? `<img src="${pfile(p.slug, o.rel)}" alt="">` : icon(o.folder ? "folder" : fileIcon(o.rel), "sm")}</div><span>${esc(o.name)}</span>${o.size ? `<span class="muted">${size(o.size)}</span>` : ""}</div>`).join("");
}
function formatsTab(p, full) {
  if (!p.formats.length) return `<div class="empty">${icon("layout")}<h2>No formats yet</h2><p>${p.stage === "approved" ? "Ask Claude to produce the outputs; each one gets a format file and a design-mode board." : "Formats are laid out from the approved words."}</p></div>`;
  return `<div class="fmts">${p.formats.map(f => {
    const prev = f.outputs.find(o => o.preview);
    const exp = f.exported ? (f.exported.current ? `<span class="pill st-exported"><i></i>Built v${f.exported.version}</span>` : `<span class="pill st-draft"><i></i>Changed since v${f.exported.version}</span>`) : `<span class="pill"><i></i>Not built</span>`;
    const board = f.kind === "motion" ? "" : f.board === "fresh" ? `<span class="chip">Board ready</span>` : f.board === "stale" ? `<span class="chip">Board out of date</span>` : "";
    return `<div class="fmt"><div class="fi">${icon(KIND_ICON[f.kind] || "file")}</div>
      <div><div class="row"><h3>${esc(f.label)}</h3>${exp}${board}</div><div class="small muted">${esc(f.file)}${f.layout ? ` · layout ${esc(f.layout)}` : ""}</div>
        ${f.outputs.length ? `<div class="outs">${outputChips(p, f)}</div>` : ""}
        ${full && prev ? `<img class="prev" src="${pfile(p.slug, prev.rel)}?v=${Math.round(prev.mtime)}" alt="Preview of ${esc(f.label)}">` : ""}</div>
      <div class="row" style="justify-content:flex-end">${f.kind === "motion" ? `<span class="small muted">Made in Claude Motion</span>` : `<button class="btn sm" data-act="design" data-v="${esc(f.name)}">${icon("layout", "sm")}Design</button>${f.kind ? `<button class="btn sm" data-act="build" data-v="${esc(f.name)}">${icon("hammer", "sm")}Build</button>` : ""}`}
        <button class="btn sm icon" data-act="open-file" data-rel="${esc(f.file)}" title="Open the format file">${icon("note", "sm")}</button></div></div>`;
  }).join("")}</div>`;
}

function overviewTab(p) {
  const material = p.sources.length ? p.sources.map(s => `<div class="frow" data-act="open-file" data-rel="source/${esc(s)}">${icon(fileIcon(s), "sm")}<span>${esc(s)}</span></div>`).join("") : `<p class="small muted" style="padding:10px 12px">No material yet.</p>`;
  return `<div class="two">
    <div style="display:grid;gap:14px;align-content:start"><h3>Formats</h3>${formatsTab(p, false)}</div>
    <div style="display:grid;gap:14px;align-content:start">
      <div class="box dropzone" data-drop-material="1"><div class="row"><h3 style="margin:0">Material</h3><div class="spacer"></div><button class="btn sm" data-act="add-material">${icon("upload-simple", "sm")}Add</button></div><p class="small muted" style="margin:6px 0 10px">What Prism drafts from, kept unchanged in source/. Drop files here.</p><div class="files">${material}</div></div>
      ${p.content ? `<div class="box"><div class="row"><h3 style="margin:0">Words</h3><div class="spacer"></div><button class="btn sm" data-act="tab" data-v="words">Read</button></div><p class="small muted" style="margin-top:6px">${esc(p.status || "draft")} · v${p.version || 1}${p.checks ? ` · ${plural(p.checks, "flag")}` : ""}${p.exportsWanted.length ? ` · asked for ${esc(p.exportsWanted.join(", "))}` : ""}</p></div>` : ""}
      <div class="box"><h3>Where it lives</h3><p class="small mono" style="overflow-wrap:anywhere">${esc(p.dir)}</p><div class="row" style="margin-top:10px"><button class="btn sm" data-act="reveal">${icon("folder-open", "sm")}Show in folder</button><button class="btn sm" data-act="copy" data-v="${esc(p.dir)}">${icon("copy", "sm")}Copy path</button></div></div>
    </div></div>`;
}

function filesTab(p) {
  const rows = p.files.map(f => f.dir
    ? `<div class="frow dir" style="padding-left:${12 + f.depth * 18}px">${icon(f.rel === ".prism" ? "gear-six" : "folder", "sm")}<span>${esc(f.rel.split("/").pop())}/</span>${f.rel === ".prism" ? `<span class="small muted">&nbsp;Prism's own records</span>` : ""}</div>`
    : `<div class="frow" style="padding-left:${12 + f.depth * 18}px" data-act="open-file" data-rel="${esc(f.rel)}">${icon(fileIcon(f.rel), "sm")}<span>${esc(f.rel.split("/").pop())}</span><span class="acts"><button class="btn ghost sm icon" data-act="reveal" data-rel="${esc(f.rel)}" title="Show in folder">${icon("folder-open", "sm")}</button></span><span class="sz">${size(f.size)} · ${ago(f.mtime)}</span></div>`).join("");
  return `<div class="row" style="margin-bottom:12px"><button class="btn sm" data-act="add-material">${icon("upload-simple", "sm")}Add material</button><button class="btn sm" data-act="reveal">${icon("folder-open", "sm")}Show in folder</button><span class="small muted">Click a file to open it in its own app. Drop files here to add them to source/.</span></div><div class="files dropzone" data-drop-material="1">${rows}</div>`;
}

// ---- Claude ----------------------------------------------------------------------------------------------------------------
function suggestions(p) {
  if (!p) return ["What's in this workspace?"];
  return { new: ["Start drafting"], draft: ["Approve the draft.", "Explain the flags", "Make it shorter"], approved: ["Produce a sheet and a deck.", "Make it a case study package"], design: ["Done.", "Also make a carousel.", "Lead with the photo"], quick: ["Done.", "Full proof"], exported: ["Also make a deck.", "Change the headline", "Close design mode"] }[p.stage] || [];
}
function renderClaude() {
  const el = $("#claude");
  if (!el) return;
  el.classList.toggle("off", !S.claudeOpen);
  if (!S.claudeOpen) return;
  const p = S.view === "piece" ? S.piece : null;
  const key = p ? p.slug : "";
  const hist = (p ? p.chat : []).concat(S.live[key] || []);
  const running = !!S.running[key];
  const items = hist.map(m => m.role === "user" ? `<div class="msg user">${esc(m.text)}</div>`
    : m.role === "assistant" ? `<div class="msg assistant">${chatHtml(m.text)}</div>`
    : m.role === "activity" ? `<div class="act"><b>${esc(m.label)}</b><span>${esc(m.detail || "")}</span></div>`
    : m.role === "tool_error" ? `<div class="act err"><b>Error</b><span>${esc(m.text)}</span></div>`
    : m.role === "done" ? (m.ok ? `<div class="dn">Done${m.cost ? ` · $${Number(m.cost).toFixed(2)}` : ""}</div>` : `<div class="dn bad">${esc(m.text || "Claude stopped.")}</div>`) : "").join("");
  el.innerHTML = `<div class="chead">${icon("sparkle")}<div style="display:grid;line-height:1.2"><b>Claude</b><span>${p ? esc(p.title) : "Workspace"}</span></div><div class="spacer"></div>
      ${running ? `<button class="btn sm" data-act="claude-stop">${icon("stop", "sm")}Stop</button>` : ""}<button class="btn ghost sm icon" data-act="toggle-claude" title="Hide">${icon("x", "sm")}</button></div>
    ${!S.claude.available ? `<div class="chint">Claude Code isn't installed here, so messages are copied for Cowork. Paste one into a Cowork task with this workspace folder selected; Studio shows what Prism writes as it happens. <a data-act="settings">Settings</a></div>` : ""}
    <div class="msgs" id="msgs">${items || `<div class="cempty">${icon("chat-circle-text")}<b>${p ? "Talk to Prism about this piece" : "Ask Prism anything"}</b><span class="small">${p ? "Ask for changes, approve the words, produce outputs or say done. Claude works on the files in this piece." : "Open a piece to work on it, or ask about the workspace."}</span></div>`}${running ? `<div class="typing"><i></i><i></i><i></i></div>` : ""}</div>
    ${!running ? `<div class="sugg">${suggestions(p).map(s => `<button data-act="suggest" data-v="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
    <div class="compose"><textarea id="say" placeholder="${p ? "Message Prism about this piece" : "Message Prism"}" ${running ? "disabled" : ""}></textarea>
      <div class="row"><span class="small muted">${S.init.platform === "darwin" ? "⌘" : "Ctrl"}+Enter to send</span><div class="spacer"></div>
      <button class="btn sm" data-act="cowork" title="Copy this message for a Cowork task">${icon("copy", "sm")}Copy for Cowork</button>
      ${S.claude.available ? `<button class="btn sm primary" data-act="send" ${running ? "disabled" : ""}>${icon("paper-plane-right", "sm")}Send</button>` : ""}</div></div>`;
  const msgs = $("#msgs"); msgs.scrollTop = msgs.scrollHeight;
  $("#say").addEventListener("keydown", e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); S.claude.available ? say($("#say").value) : cowork($("#say").value); } });
}

async function say(text) {
  text = String(text || "").trim();
  if (!text) return;
  const slug = S.view === "piece" ? S.slug : null, key = slug || "";
  if (!S.claude.available) return cowork(text);
  S.claudeOpen = true;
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
  toast("Copied. Paste it into a Cowork task with this workspace folder selected.");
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
  const { root, close } = modal(`<div class="dhead"><h2>New piece</h2><button class="btn ghost icon" data-close>${icon("x")}</button></div>
    <div class="dbody">
      <div class="field"><label for="np-title">Working title</label><input id="np-title" placeholder="How Harbor Point got its afternoons back" value="${esc(prefill.title || "")}"></div>
      <div class="field"><span class="lb">What is it?</span><div class="opts" id="np-type">${PIECE_TYPES.map(t => `<span class="opt${t === st.type ? " on" : ""}" data-v="${esc(t)}">${esc(t)}</span>`).join("")}</div></div>
      <div class="field"><span class="lb">Outputs</span><div>${OUTPUTS.map(g => `<div class="fam"><span>${esc(g.fam)}</span><div class="opts">${g.items.map(([id, l]) => `<span class="opt${st.outputs.has(id) ? " on" : ""}" data-out="${id}">${esc(l)}</span>`).join("")}</div></div>`).join("")}</div>
        ${S.packages.length ? `<div class="fam"><span>Or a package</span><select id="np-pkg"><option value="">No package</option>${S.packages.map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}${p.outputs ? ` (${p.outputs.length} outputs)` : ""}</option>`).join("")}</select></div>` : ""}
        <span class="hint">Skip any of these: Prism asks what it still needs.</span></div>
      <div class="fgrid"><div class="field"><label for="np-aud">Audience</label><input id="np-aud" placeholder="Who reads it"></div>
        <div class="field"><label for="np-brand">Brand</label><select id="np-brand">${brands.map(b => `<option value="${esc(b.id)}"${b.default ? " selected" : ""}>${esc(b.name)}${b.default ? " (default)" : ""}</option>`).join("")}</select></div></div>
      <div class="field"><span class="lb">Material</span><div class="drop" id="np-drop">${icon("upload-simple")}<span>Drop notes, transcripts, documents or photos here</span><button class="btn sm" id="np-add">Choose files</button></div><div class="flist" id="np-files"></div>
        <textarea id="np-notes" placeholder="Or paste text: notes, a transcript, an email…"></textarea></div>
      <div class="field"><span class="lb">How</span><div class="radio" id="np-mode">
        <label class="on" data-v="full"><b>Full process</b><span>Draft, your proof and approval, then every output</span></label>
        <label data-v="quick"><b>Quick</b><span>One output in one pass, no questions or proof stop</span></label></div></div>
      <div class="fgrid"><div class="field"><span class="lb">Figures</span><div class="opts" id="np-fig"><span class="opt on" data-v="real">Real, from the material</span><span class="opt" data-v="illustrative">Illustrative</span></div></div>
        ${S.org.collections.length ? `<div class="field"><label for="np-col">Collection</label><select id="np-col"><option value="">None</option>${S.org.collections.map(c => `<option value="${esc(c.id)}"${S.filter.type === "collection" && S.filter.value === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>` : ""}</div>
      <div class="field"><label for="np-ask">Anything else for Prism</label><input id="np-ask" placeholder="End on a demo invite, keep it to two pages…"></div>
    </div>
    <div class="dfoot"><span class="small muted">Saved in ${esc(S.name)}/</span><div class="spacer"></div><button class="btn" data-close>Cancel</button>
      <button class="btn" id="np-create">Create</button>
      ${S.claude.available ? `<button class="btn primary" id="np-start">${icon("sparkle", "sm")}Create and start with Claude</button>` : `<button class="btn primary" id="np-cowork">${icon("copy", "sm")}Create and copy for Cowork</button>`}</div>`, { wide: true });
  const files = () => { $("#np-files", root).innerHTML = st.files.map((f, i) => `<span class="chip">${esc(f.split(/[\\/]/).pop())}&nbsp;<a data-rm="${i}">${icon("x", "sm")}</a></span>`).join(""); };
  files();
  root.addEventListener("click", async e => {
    const t = e.target.closest("[data-v],[data-out],[data-rm],#np-add,#np-create,#np-start,#np-cowork");
    if (!t) return;
    if (t.dataset.out) { st.outputs.has(t.dataset.out) ? st.outputs.delete(t.dataset.out) : st.outputs.add(t.dataset.out); t.classList.toggle("on"); return; }
    if (t.dataset.rm) { st.files.splice(+t.dataset.rm, 1); files(); return; }
    if (t.closest("#np-type")) { st.type = t.dataset.v; $$("#np-type .opt", root).forEach(o => o.classList.toggle("on", o === t)); return; }
    if (t.closest("#np-fig")) { st.figures = t.dataset.v; $$("#np-fig .opt", root).forEach(o => o.classList.toggle("on", o === t)); return; }
    if (t.closest("#np-mode")) { st.mode = t.dataset.v; $$("#np-mode label", root).forEach(o => o.classList.toggle("on", o === t)); return; }
    if (t.id === "np-add") { st.files.push(...await call("files:pick", { title: "Add material" })); files(); return; }
    if (["np-create", "np-start", "np-cowork"].includes(t.id)) {
      const pkg = $("#np-pkg", root) ? $("#np-pkg", root).value : "";
      const outputs = pkg ? [`${pkg} package`] : [...st.outputs];
      const opts = { title: $("#np-title", root).value.trim() || (st.files[0] || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "") || "Untitled piece",
        pieceType: st.type.toLowerCase(), outputs, audience: $("#np-aud", root).value.trim(), brand: $("#np-brand", root).value || null,
        files: st.files, notes: $("#np-notes", root).value, mode: st.mode, figures: st.figures === "illustrative" ? "illustrative (fictional example)" : null,
        request: $("#np-ask", root).value.trim() || null, collection: $("#np-col", root) ? $("#np-col", root).value || null : null };
      if (!opts.files.length && !opts.notes.trim()) { toast("Add some material first: files, or pasted text."); return; }
      try {
        const { slug, prompt } = await call("piece:create", opts);
        close();
        await refresh();
        await openPiece(slug);
        if (t.id === "np-start") say(prompt);
        if (t.id === "np-cowork") { await call("claude:handoff", slug, prompt); toast("Created. The message is copied: paste it into a Cowork task with this workspace folder."); }
      } catch (err) { toast(err.message, "error"); }
    }
  });
  const drop = $("#np-drop", root);
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); st.files.push(...[...e.dataTransfer.files].map(f => window.studio.pathForFile(f)).filter(Boolean)); files(); });
  setTimeout(() => $("#np-title", root).focus(), 30);
}

async function settingsDialog() {
  const s = (await call("app:init")).settings;
  const { root, close } = modal(`<div class="dhead"><h2>Settings</h2><button class="btn ghost icon" data-close>${icon("x")}</button></div>
    <div class="dbody">
      <div class="field"><span class="lb">This computer</span><div class="checks" id="st-checks"><div class="row muted"><div class="spin"></div>Checking the tools Prism uses…</div></div></div>
      <h3>Claude</h3>
      <div class="fgrid"><div class="field"><label for="st-claude">Claude Code</label><input id="st-claude" placeholder="Found automatically" value="${esc(s.claudePath)}"><span class="hint">Leave empty to find it on the PATH.</span></div>
        <div class="field"><label for="st-perm">Permissions</label><select id="st-perm">${[["acceptEdits", "Edit files in the workspace"], ["auto", "Auto: Claude Code decides what's safe"], ["bypassPermissions", "Anything, without asking"]].map(([v, l]) => `<option value="${v}"${s.permissionMode === v ? " selected" : ""}>${l}</option>`).join("")}</select><span class="hint">Claude runs in your workspace folder only.</span></div></div>
      <label class="toggle"><input type="checkbox" id="st-cmd"${s.allowCommands !== false ? " checked" : ""}> Let Claude run Prism's build commands (the kit's run.sh) without asking</label>
      <label class="toggle"><input type="checkbox" id="st-bundled"${s.useBundledPlugin !== false ? " checked" : ""}> Use the Prism plugin that comes with Studio (turn off if Prism is already installed in Claude Code)</label>
      <div class="field"><label for="st-model">Model</label><input id="st-model" placeholder="Claude Code's default" value="${esc(s.model)}"></div>
      <h3>Prism kit</h3>
      <div class="fgrid"><div class="field"><label for="st-plugin">Plugin folder</label><input id="st-plugin" placeholder="${esc(S.init.kit.plugin || "Bundled with Studio")}" value="${esc(s.pluginDir)}"><span class="hint">Version ${esc(S.init.kit.version || "?")}. Point at a newer Prism to use it.</span></div>
        <div class="field"><label for="st-bash">Bash</label><input id="st-bash" placeholder="Found automatically" value="${esc(s.bashPath)}"><span class="hint">${S.init.platform === "win32" ? "Git Bash, from Git for Windows." : "Used to run the kit."}</span></div></div>
    </div>
    <div class="dfoot"><span class="small muted">Studio ${esc(S.init.version)}</span><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" id="st-save">Save</button></div>`);
  call("kit:check").then(list => {
    $("#st-checks", root).innerHTML = list.map(t => `<div class="chk${t.ok ? "" : " no"}${t.optional ? "" : " req"}">${icon(t.ok ? "check-circle" : "warning")}<div><b>${esc(t.label)}</b> <span class="small muted">${esc(t.why)}</span><div class="small ${t.ok ? "muted mono" : ""}">${t.ok ? esc(`${t.version || ""} · ${t.path}`) : esc(t.help)}</div></div></div>`).join("");
  }).catch(e => { $("#st-checks", root).textContent = e.message; });
  $("#st-save", root).addEventListener("click", async () => {
    await call("settings:set", { claudePath: $("#st-claude", root).value.trim(), permissionMode: $("#st-perm", root).value, allowCommands: $("#st-cmd", root).checked,
      useBundledPlugin: $("#st-bundled", root).checked, model: $("#st-model", root).value.trim(), pluginDir: $("#st-plugin", root).value.trim(), bashPath: $("#st-bash", root).value.trim() });
    S.init = await call("app:init"); S.claude = S.init.claude;
    close(); toast("Settings saved");
    if (S.ws) { renderSide(); renderClaude(); }
  });
}

async function findFolders() {
  const { root, close } = modal(`<div class="dhead"><h2>Prism folders on this computer</h2><button class="btn ghost icon" data-close>${icon("x")}</button></div>
    <div class="dbody" id="ff"><div class="row muted"><div class="spin"></div>Looking in Documents, Desktop, Downloads and your home folder…</div></div>
    <div class="dfoot"><button class="btn" data-act-ff="choose">${icon("folder-open", "sm")}Choose a folder…</button><div class="spacer"></div><button class="btn" data-close>Close</button></div>`);
  const r = await call("find:scan").catch(e => ({ error: e.message }));
  const el = $("#ff", root);
  if (!el) return;
  if (r.error) { el.textContent = r.error; return; }
  el.innerHTML = `<div class="field"><span class="lb">Workspaces</span><div class="found">${r.workspaces.length ? r.workspaces.map(w => `<div class="chk">${icon("folder")}<div><b>${esc(w.name)}</b> <span class="small muted">${plural(w.pieces, "piece")}</span><div class="small mono muted">${esc(w.path)}</div></div><button class="btn sm primary" data-ff-open="${esc(w.path)}">Open</button></div>`).join("") : `<p class="small muted">None found.</p>`}</div></div>
    <div class="field"><span class="lb">Pieces outside a workspace</span><div class="found">${r.pieces.length ? r.pieces.map(p => `<div class="chk">${icon("note")}<div><b>${esc(p.title)}</b><div class="small mono muted">${esc(p.path)}</div></div>${S.ws ? `<button class="btn sm" data-ff-import="${esc(p.path)}">Copy into ${esc(S.name)}</button>` : ""}</div>`).join("") : `<p class="small muted">None found.</p>`}</div></div>`;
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
      <div class="dfoot"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn ${danger ? "danger" : "primary"}" id="cf-ok">${esc(okLabel)}</button></div>`, { onClose: () => { if (!done) resolve(false); } });
    $("#cf-ok", root).addEventListener("click", () => { done = true; resolve(true); close(); });
  });
}

// ---- menus --------------------------------------------------------------------------------------------------------------
function popup(x, y, items) {
  $$(".ctx").forEach(m => m.remove());
  const m = document.createElement("div");
  m.className = "ctx";
  m.innerHTML = items.map(it => it === "-" ? "<hr>" : `<button data-i="${items.indexOf(it)}"${it.danger ? ' class="danger"' : ""}>${icon(it.icon || "circle", "sm")}<span>${esc(it.label)}</span></button>`).join("");
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + "px";
  m.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
  const off = () => { m.remove(); document.removeEventListener("mousedown", out, true); document.removeEventListener("keydown", key, true); };
  const out = e => { if (!m.contains(e.target)) off(); };
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); off(); } };
  setTimeout(() => { document.addEventListener("mousedown", out, true); document.addEventListener("keydown", key, true); });
  m.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) { off(); items[+b.dataset.i].run(); } });
}
function pieceMenu(slug, x, y) {
  const p = S.pieces.find(q => q.slug === slug) || S.piece;
  if (!p) return;
  const cols = S.org.collections;
  popup(x, y, [
    { label: "Open", icon: "arrow-square-out", run: () => openPiece(slug) },
    { label: p.pinned ? "Unpin" : "Pin", icon: "push-pin", run: () => org({ type: "pin", slug, on: !p.pinned }) },
    "-",
    ...cols.map(c => ({ label: (p.collections.includes(c.id) ? "Remove from " : "Add to ") + c.name, icon: "stack", run: () => org({ type: p.collections.includes(c.id) ? "collection.remove" : "collection.add", id: c.id, slug }) })),
    { label: "New collection with this piece…", icon: "plus", run: async () => { const n = await textPrompt("New collection", "Name"); if (n) org({ type: "collection.create", name: n, slug }); } },
    "-",
    { label: "Show in folder", icon: "folder-open", run: () => call("files:reveal", slug, ".") },
    { label: p.archived ? "Move out of the archive" : "Archive", icon: "archive", run: () => org({ type: "archive", slug, on: !p.archived }) },
  ]);
}
async function wsMenu(e) {
  const r = e.target.closest("button").getBoundingClientRect();
  const recent = (S.init.settings.recent || []).filter(x => x !== S.ws);
  popup(r.left, r.bottom + 4, [
    ...recent.slice(0, 5).map(w => ({ label: w.split(/[\\/]/).pop(), icon: "folder", run: async () => { const o = await call("ws:open", w).catch(err => toast(err.message, "error")); if (o) enterWorkspace(o.workspace, o.name); } })),
    ...(recent.length ? ["-"] : []),
    { label: "Open another workspace…", icon: "folder-open", run: () => act("ws-choose") },
    { label: "Create a workspace…", icon: "plus", run: () => act("ws-create") },
    { label: "Find Prism folders…", icon: "magnifying-glass", run: findFolders },
    { label: "Show this folder", icon: "arrow-square-out", run: () => call("files:reveal", null) },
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
  const show = async () => {
    const v = q.value.trim();
    if (!v) { box.hidden = true; return; }
    const r = await call("search", v).catch(() => ({ pieces: [], files: [], text: [] }));
    items = [...r.pieces.map(p => ({ kind: "piece", ...p })), ...r.files.map(f => ({ kind: "file", ...f })), ...r.text.map(t => ({ kind: "text", ...t }))];
    sel = items.length ? 0 : -1;
    const sec = (title, kind, fn) => { const l = items.filter(i => i.kind === kind); return l.length ? `<h5>${title}</h5>` + l.map(i => `<div class="res${items.indexOf(i) === sel ? " on" : ""}" data-i="${items.indexOf(i)}">${fn(i)}</div>`).join("") : ""; };
    box.innerHTML = (sec("Pieces", "piece", i => `<b>${hl(i.title, v)}</b><span>${esc(i.stage)} · ${esc(i.slug)}</span>`)
      + sec("Files", "file", i => `<b>${hl(i.rel.split("/").pop(), v)}</b><span>${esc(i.title)} · ${esc(i.rel)}</span>`)
      + sec("In the words", "text", i => `<b>${esc(i.title)} <span class="muted">${esc(i.rel)}:${i.line}</span></b><span>${hl(i.snippet, v)}</span>`)) || `<p class="small muted" style="padding:10px">Nothing matches “${esc(v)}”.</p>`;
    box.hidden = false;
  };
  const go = i => {
    const it = items[i];
    if (!it) return;
    box.hidden = true; q.value = ""; q.blur();
    if (it.kind === "piece") return openPiece(it.slug);
    const tab = it.rel === "content.md" ? "words" : it.rel === "claims.md" ? "claims" : it.rel === "log.md" ? "log" : it.rel.startsWith("formats/") || it.rel.startsWith("out/") ? "formats" : "files";
    openPiece(it.slug, tab);
    if (it.kind === "file" && !/\.md$/.test(it.rel)) call("files:open", it.slug, it.rel).catch(e => toast(e.message, "error"));
  };
  q.addEventListener("input", debounce(show, 140));
  q.addEventListener("focus", () => { if (q.value.trim()) show(); });
  q.addEventListener("keydown", e => {
    if (e.key === "Escape") { box.hidden = true; q.blur(); }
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
        toast(`Added ${plural(added.length, "file")} to source/`);
        return loadPiece(S.slug, true);
      }
      if (S.view === "piece" && S.slug) { newPiece({ files: paths }); return; }
      const res = await call("files:import", paths);
      await refresh();
      if (res.length === 1) openPiece(res[0].slug);
      toast(res.map(r => r.how === "opened" ? "Opened" : r.how === "material" ? "New piece from the material" : r.how === "content" ? "Imported the words" : r.how === "format" ? "Imported the format file" : "Copied the piece").join("\n"));
    } catch (err) { toast(err.message, "error"); }
  });
}

// ---- tasks --------------------------------------------------------------------------------------------------------------
function renderTasks() {
  $("#tasks").innerHTML = [...S.tasks.values()].map(t => {
    const done = t.state === "done", summary = done && t.ok ? (t.lines.filter(l => /^(wrote|OK)\b/.test(l)).pop() || "Done") : "";
    return `<div class="task${done ? (t.ok ? " ok" : " bad") : ""}"><div class="row">${done ? icon(t.ok ? "check-circle" : "warning", "sm") : '<div class="spin"></div>'}<b>${esc(t.label)}</b><div class="spacer"></div>${done ? `<button class="btn ghost sm icon" data-task-close="${t.id}">${icon("x", "sm")}</button>` : ""}</div>
    ${t.error ? `<pre>${esc(t.error)}</pre>` : summary ? `<p class="small muted" style="margin-top:4px;overflow-wrap:anywhere">${esc(summary.replace(/^wrote\s+(\S*[\\/])?/, "Wrote "))}</p>` : t.lines.length ? `<pre>${esc(t.lines.slice(-8).join("\n"))}</pre>` : ""}</div>`;
  }).join("");
}
function taskEvent(ev) {
  const t = S.tasks.get(ev.id) || { id: ev.id, label: ev.label || "Working", slug: ev.slug, lines: [], state: "running" };
  if (ev.label) t.label = ev.label;
  if (ev.line != null && ev.line.trim()) t.lines.push(ev.line);
  if (ev.state === "done") {
    t.state = "done"; t.ok = ev.ok; t.error = ev.error || (!ev.ok && ev.result && ev.result.results ? ev.result.results.filter(r => !r.ok).map(r => `${r.name}: failed at ${r.step}\n${(r.log || "").split("\n").slice(-6).join("\n")}`).join("\n") : null);
    if (ev.ok) setTimeout(() => { S.tasks.delete(t.id); renderTasks(); }, 3500);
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
      case "ws-menu": wsMenu(e); break;
      case "find-folders": findFolders(); break;
      case "settings": settingsDialog(); break;
      case "new-piece": newPiece(); break;
      case "open-any": { const r = await call("files:openAny"); if (r) { if (r.workspace !== S.ws) await enterWorkspace(r.workspace, r.workspace.split(/[\\/]/).pop()); else await refresh(); if (r.slug) openPiece(r.slug); } break; }
      case "sample": await call("kit:sample"); toast("Adding the sample piece…"); break;
      case "filter": S.filter = { type: d.type, value: d.value || undefined }; S.view = "library"; S.slug = null; renderSide(); renderContent(); renderClaude(); $("#content").scrollTop = 0; break;
      case "sort": S.sort = d.v; renderContent(); break;
      case "layout": S.layout = d.v; call("settings:set", { view: d.v }); renderContent(); break;
      case "piece": openPiece(d.slug); break;
      case "back": S.view = "library"; S.slug = null; S.piece = null; renderSide(); renderContent(); renderClaude(); break;
      case "tab": S.tab = d.v; renderContent(); break;
      case "pin": await org({ type: "pin", slug: S.slug, on: !S.piece.pinned }); break;
      case "piece-menu": { const r = el.getBoundingClientRect(); pieceMenu(S.slug, r.left - 150, r.bottom + 4); break; }
      case "reveal": await call("files:reveal", S.slug, d.rel || "."); break;
      case "open-file": await call("files:open", S.slug, d.rel); break;
      case "copy": await call("clipboard:write", d.v); toast("Copied"); break;
      case "external": await call("open:external", d.href); break;
      case "add-material": { const f = await call("files:pick", { title: "Add material" }); if (f.length) { await call("piece:addFiles", S.slug, f, "source"); toast(`Added ${plural(f.length, "file")} to source/`); loadPiece(S.slug, true); } break; }
      case "design": S.design = await openDesign(designCtx(), S.slug, d.v || null); break;
      case "build": await call("kit:build", S.slug, [d.v]); break;
      case "build-all": await call("kit:build", S.slug, S.piece.formats.filter(f => f.kind && f.kind !== "motion").map(f => f.name)); break;
      case "toggle-claude": S.claudeOpen = !S.claudeOpen; renderClaude(); break;
      case "send": say($("#say").value); break;
      case "cowork": cowork($("#say").value || ""); break;
      case "suggest": if (d.v === "Start drafting") { const pr = await call("piece:brief", S.slug); say(pr || "Draft this piece from the material in source/."); } else say(d.v); break;
      case "say": say(d.v); break;
      case "claude-brief": { const pr = await call("piece:brief", S.slug); say(pr); break; }
      case "cowork-brief": { const pr = await call("piece:brief", S.slug); await call("claude:handoff", S.slug, pr); toast("Copied. Paste it into a Cowork task with this workspace folder selected."); break; }
      case "claude-stop": await call("claude:stop", S.view === "piece" ? S.slug : null); break;
      case "collection-new": { const n = await textPrompt("New collection", "Name"); if (n) { const id = await org({ type: "collection.create", name: n }); if (id) act("filter", { dataset: { type: "collection", value: id } }); } break; }
      case "collection-rename": { const c = S.org.collections.find(x => x.id === d.id); const n = await textPrompt("Rename collection", "Name", c.name); if (n) await org({ type: "collection.rename", id: d.id, name: n }); renderContent(); break; }
      case "collection-delete": if (await confirmBox("Delete this collection?", "The pieces stay in the workspace; only the collection goes.", "Delete collection", true)) { await org({ type: "collection.delete", id: d.id }); act("filter", { dataset: { type: "all" } }); } break;
      case "reveal-workspace": await call("files:reveal", null); break;
      case "search": $("#q") && $("#q").focus(); break;
    }
  } catch (err) { toast(err.message, "error"); }
}
function designCtx() {
  return {
    S, call, toast, icon, esc, say, cowork,
    back: async () => { S.design = null; shell(); S.view = "piece"; await refresh(); },
  };
}

// ---- events ---------------------------------------------------------------------------------------------------------------
function events() {
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-act]");
    if (t && !t.closest(".ctx")) { e.preventDefault(); act(t.dataset.act, t, e); return; }
    const a = e.target.closest("a[data-href]");
    if (a) { e.preventDefault(); call("open:external", a.dataset.href).catch(err => toast(err.message, "error")); }
    const tc = e.target.closest("[data-task-close]");
    if (tc) { S.tasks.delete(+tc.dataset.taskClose); renderTasks(); }
  });
  document.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && S.view !== "design") { e.preventDefault(); act("search"); }
  });
  // A picture in the words that isn't in the piece's folder shows as a labelled box, never a broken image.
  document.addEventListener("error", e => {
    const img = e.target;
    if (img.tagName !== "IMG" || !img.dataset.fallback) return;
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
  on("claude", ev => {
    const key = ev.slug || "";
    const list = S.live[key] = S.live[key] || [];
    if (ev.kind === "text") list.push({ role: "assistant", text: ev.text });
    else if (ev.kind === "tool") list.push({ role: "activity", label: ev.label, detail: ev.detail });
    else if (ev.kind === "tool_error") list.push({ role: "tool_error", text: ev.text });
    else if (ev.kind === "done") list.push({ role: "done", ok: ev.ok, text: ev.text, cost: ev.cost });
    else if (ev.kind === "closed") {
      S.running[key] = false; S.live[key] = [];
      if (S.view === "piece" && S.slug === ev.slug) loadPiece(ev.slug, true); else renderClaude();
      refresh();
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

// Prism Studio's main process: the window, the workspace on disk, the kit, Claude, and the bridge the UI calls.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, clipboard, nativeTheme } = require("electron");
const fs = require("fs"), path = require("path"), os = require("os"), url = require("url");
const W = require("./lib/workspace");
const B = require("./lib/board");
const E = require("./lib/env");
const { Kit } = require("./lib/kit");
const { Claude, detect, handoff } = require("./lib/claude");
const { Settings } = require("./lib/settings");
const H = require("./lib/history");
const Cm = require("./lib/comments");
const T = require("./lib/textedit");
const Bk = require("./lib/blocks");
const { skinCss } = require("./lib/skin");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: "pfile", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const UI = path.join(__dirname, "ui");
const resources = app.isPackaged ? process.resourcesPath : null;
const isMac = process.platform === "darwin";
let win = null, settings, kit, claude, watcher = null, ws = null;
const pendingOpen = [];
const exportDests = new Set();
let taskSeq = 0;

if (process.env.PRISM_STUDIO_USER_DATA) app.setPath("userData", process.env.PRISM_STUDIO_USER_DATA);
if (!process.env.PRISM_STUDIO_TEST && !app.requestSingleInstanceLock()) app.quit();

const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const need = () => { if (!ws) throw new Error("Open a workspace first."); return ws; };
const pieceDir = slug => W.resolvePiece(need(), slug);
const readF = f => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

// ---- the brand on the board ------------------------------------------------------------------------------------------------
const skins = new Map();
async function brandOf(slug) {
  const dir = pieceDir(slug);
  const fm = W.frontMatter(readF(path.join(dir, "content.md")) || "").data;
  if (fm.brand) return fm.brand;
  for (const f of fs.existsSync(path.join(dir, "formats")) ? fs.readdirSync(path.join(dir, "formats")) : []) {
    const b = W.frontMatter(readF(path.join(dir, "formats", f)) || "").data.brand;
    if (b) return b;
  }
  return ((await kit.brands(ws).catch(() => [])).find(b => b.default) || {}).id || null;
}
async function skinFor(slug) {
  const brand = await brandOf(slug);
  if (!brand) return "";
  const key = `${ws}|${brand}`;
  if (skins.has(key)) return skins.get(key);
  const out = path.join(ws, ".prism", "brand", brand);
  if (!fs.existsSync(path.join(out, "prism.css"))) await kit.runKit(ws, ["resolve", brand, "--out", path.join(".prism", "brand", brand)]).catch(() => {});
  const css = fs.existsSync(path.join(out, "prism.css")) ? skinCss(ws, path.join(out, "prism.css")) : "";
  skins.set(key, css);
  return css;
}
// Real QR codes for the board's QR placeholders, drawn by the kit's own generator.
function qrCodes(root) {
  const out = {};
  let qr;
  try { qr = require(path.join(require("./lib/kit").kitSource(kit.plugin()), "qr.js")); } catch { return out; }
  for (const m of String(root).matchAll(/QR: (https?:\/\/[^<\s]+)/g)) { try { out[m[1]] = qr.svg(m[1]); } catch { /* not encodable */ } }
  return out;
}

// ---- boards, their thumbnails and previews --------------------------------------------------------------------------------
// A picture of a board for the library and format cards, drawn off screen with scripts off.
async function boardThumb(slug, name) {
  const b = B.load(ws, slug, name);
  if (!b.exists) return null;
  const dir = pieceDir(slug);
  const qr = qrCodes(b.root);
  let root = String(b.root).replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "");
  root = root.replace(/(<div data-image="(images\/[^"]+)"[^>]*>)/g, (m, open, src) => fs.existsSync(path.join(dir, "formats", src)) ? `${open}<img src="pfile://ws/${encodeURIComponent(slug)}/formats/${src.split("/").map(encodeURIComponent).join("/")}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">` : m);
  root = root.replace(/(<div[^>]*class="wimg"[^>]*>)<span[^>]*>QR: (https?:\/\/[^<]+)<\/span>|(<div[^>]*class="wimg"[^>]*>)QR: (https?:\/\/[^<]+)/g, (m, o1, u1, o2, u2) => { const svg = qr[u1 || u2]; return svg ? `${o1 || o2}${svg}` : m; });
  // The same block kinds design mode marks, so the thumbnail is drawn in the brand the same way.
  root = root.replace(/<div data-block="([^"]+)"([^>]*)><span data-wire-tag="[^"]*" class="wt">([a-z-]+)/g, (m, id, rest, kind) => m.replace(`data-block="${id}"`, `data-block="${id}" data-studio-kind="${kind}"`));
  root = root.replace(/(<div[^>]*class="wimg"[^>]*)(>\s*Chart)/g, "$1 data-studio-chart$2");
  { const m = k => (new RegExp(`<p class="wmeta-${k}">([\\s\\S]*?)</p>`).exec(root) || [])[1] || "";
    const sts = `<div data-studio-photo="" class="sts"><i class="sts-logo"></i>${m("e") ? `<span class="sts-e">${m("e")}</span>` : ""}<div class="sts-t">${m("t")}</div>${m("s") ? `<p class="sts-s">${m("s")}</p>` : ""}</div>`;
    root = root.replace(/<div class="wfi"([^>]*)>(<span data-wire-tag="" class="wfl">[^<]*<\/span><div class="wfz"><span data-wire-tag="" class="wfl"[^>]*>Title slide)/g, (x, a, rest) => `<div class="wfi" data-studio-kind="title-slide"${a}>${sts}${rest}`); }
  const skin = await skinFor(slug).catch(() => "");
  const h = Math.min(b.height, Math.round(b.width * 1.3));
  const tmp = path.join(dir, ".prism", "studio", "thumbs", "_board.html");
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, `<!doctype html><html><head><meta charset="utf-8"><style>${b.style}</style><style>${skin}</style><style>.wlayout{display:none}html,body{overflow:hidden}::-webkit-scrollbar{display:none}.wt,.wurl{display:none!important}.wimg svg{width:100%;height:100%}</style></head><body>${root}</body></html>`);
  const w = new BrowserWindow({ show: false, width: b.width, height: h, webPreferences: { offscreen: true, sandbox: true, javascript: false } });
  try {
    await w.loadURL(`pfile://ws/${encodeURIComponent(slug)}/.prism/studio/thumbs/_board.html`);
    await new Promise(r => setTimeout(r, 250));
    const img = (await w.webContents.capturePage()).resize({ width: 520 });
    const out = path.join(dir, ".prism", "studio", "thumbs", `${name}.png`);
    fs.writeFileSync(out, img.toPNG());
    return out;
  } finally { w.destroy(); fs.rmSync(tmp, { force: true }); }
}
async function refreshBoards(slug, names, onLine) {
  const list = await kit.boards(ws, slug, names, onLine);
  for (const n of list) await boardThumb(slug, n).catch(() => {});
  return list;
}
// Pieces with formats but no picture yet get board thumbnails in the background, one at a time.
let warming = false;
async function warmThumbs() {
  if (warming || !ws) return;
  warming = true;
  try {
    for (const p of W.listPieces(ws).pieces) {
      if (p.thumb || !p.formats.some(f => f.kind && f.kind !== "motion")) continue;
      await refreshBoards(p.slug, p.formats.filter(f => f.kind && f.kind !== "motion").map(f => f.name)).catch(() => {});
      send("ws:changed", { slugs: [p.slug] });
    }
  } finally { warming = false; }
}
const previewing = new Map();
function previewSoon(slug, name) {
  const key = `${slug}/${name}`;
  if (previewing.get(key)) { previewing.set(key, "again"); return; }
  previewing.set(key, "running");
  send("preview", { slug, name, state: "building" });
  kit.preview(ws, slug, name).then(r => send("preview", { slug, name, state: "done", ...r }), e => send("preview", { slug, name, state: "done", ok: false, error: e.message }))
    .finally(() => { const again = previewing.get(key) === "again"; previewing.delete(key); if (again) previewSoon(slug, name); });
}
function previewInfo(slug, name) {
  const dir = pieceDir(slug);
  const fmt = path.join(dir, "formats", `${name}.md`);
  const kind = W.formatKind(name, W.frontMatter(readF(fmt) || "").data);
  const base = path.join(dir, ".prism", "studio", "preview");
  const pdf = path.join(base, `${name}.pdf`), folder = path.join(base, name);
  let files = [], at = 0;
  if (fs.existsSync(pdf)) { files = [`.prism/studio/preview/${name}.pdf`]; at = fs.statSync(pdf).mtimeMs; }
  else if (fs.existsSync(folder)) { files = fs.readdirSync(folder).filter(f => /\.(png|html)$/i.test(f) && !/preview|-dark\.png$/i.test(f)).sort().map(f => `.prism/studio/preview/${name}/${f}`); at = fs.statSync(folder).mtimeMs; }
  const fresh = !!files.length && at >= fs.statSync(fmt).mtimeMs;
  return { kind, files, fresh, building: previewing.has(`${slug}/${name}`) };
}

// ---- design edits ------------------------------------------------------------------------------------------------------
const pendingFile = slug => path.join(pieceDir(slug), ".prism", "studio", "pending.json");
const readPending = slug => { try { return JSON.parse(readF(pendingFile(slug))) || []; } catch { return []; } };
const writePending = (slug, list) => { fs.mkdirSync(path.dirname(pendingFile(slug)), { recursive: true }); fs.writeFileSync(pendingFile(slug), JSON.stringify(list, null, 1)); };
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const appendLog = (slug, line) => { try { fs.appendFileSync(path.join(pieceDir(slug), "log.md"), `\n- ${stamp()} · Studio: ${line}\n`); } catch { /* no log */ } };
const contentFm = dir => W.frontMatter(readF(path.join(dir, "content.md")) || "").data;
const isApproved = fm => String(fm.status).toLowerCase() === "approved";
// A change to approved words that didn't come with a new version (a hand edit, or an assistant turn that didn't record
// one) gets one, so the sign-off state always sees it.
function reviseApproved(dir, note, how) {
  const f = path.join(dir, "content.md"), t = readF(f);
  if (!t || !isApproved(W.frontMatter(t).data)) return null;
  W.ensureBaseline(dir);
  const r = Bk.recordChange(t, note, how);
  fs.writeFileSync(f, r.text);
  return r.version;
}

// Wording typed on a board, written into the format file, content.md and every format carrying it, then vetted.
async function applyWording(slug, name, items, snapId) {
  const dir = pieceDir(slug);
  const rel = ["content.md", ...fs.readdirSync(path.join(dir, "formats")).filter(f => f.endsWith(".md")).map(f => `formats/${f}`)];
  const files = Object.fromEntries(rel.map(f => [f, readF(path.join(dir, f))]).filter(([, t]) => t != null));
  const applied = [], pending = [], touched = new Set();
  for (const it of items) {
    const m = /^(\S+)\nwas: ([\s\S]*)\nnow: ([\s\S]*)$/.exec(it.text);
    if (!m) continue;
    const [, block, was, now] = m;
    const r = T.plan(files, `formats/${name}.md`, was, now);
    if (r.reason === "no change") continue;
    if (r.reason) { pending.push({ format: name, block, was, now, reason: r.reason }); continue; }
    for (const [f, t] of Object.entries(r.changes)) { files[f] = t; touched.add(f); }
    applied.push({ block, was: r.edit.oldSpan, now: r.edit.newSpan, files: Object.keys(r.changes) });
  }
  // Approved words changed in design mode are a revision: the version goes up and the change is recorded.
  if (touched.has("content.md") && /^status:\s*approved/m.test(files["content.md"])) {
    W.ensureBaseline(dir);
    const note = applied.map(a => `${a.was.trim() ? `"${a.was.trim().slice(0, 60)}" to ` : "added "}"${a.now.trim().slice(0, 80)}"`).join("; ") + ` (in the ${name})`;
    files["content.md"] = Bk.recordChange(files["content.md"], note).text;
  }
  for (const f of touched) fs.writeFileSync(path.join(dir, f), files[f]);
  for (const f of touched) {
    const was = path.join(H.histDir(dir), snapId, f);
    if (fs.existsSync(was)) await kit.runKit(ws, ["vet", f, "--was", path.relative(dir, was), "--fix"], { cwd: dir }).catch(() => {});
  }
  if (applied.length) appendLog(slug, `Retyped words in the ${name} in design mode: now ${applied.map(a => `"${a.now.trim().slice(0, 120)}"`).join("; ")}${touched.has("content.md") ? " (the approved words too)" : ""}`);
  if (pending.length) writePending(slug, [...readPending(slug).filter(p => p.format !== name), ...pending]);
  return { applied, pending, touched: [...touched] };
}

function summarize(report, wording) {
  const n = t => report.filter(r => r.type === t).length;
  return { moved: n("MOVED") + n("REORDER"), removed: n("REMOVED"), edited: wording.applied.length, pending: wording.pending.length, added: n("ADDED"), links: n("LINK"), styling: n("NOT CARRIED") };
}
const blockMd = (slug, name, id) => {
  const j = JSON.parse(readF(path.join(pieceDir(slug), "wire", name, "wire.json")) || "{}");
  const b = (j.blocks || []).find(x => x.id === id);
  if (!b) throw new Error("That block changed since the board was built. Refresh the board and try again.");
  return b.md;
};
async function changeFormat(slug, name, label, fn) {
  const dir = pieceDir(slug), file = path.join(dir, "formats", `${name}.md`);
  const snap = H.snapshot(dir, label, "design");
  const next = fn(readF(file));
  if (next && next.needs) return { ok: false, needs: next.needs };
  fs.writeFileSync(file, typeof next === "string" ? next : next.text);
  { const l = label.replace(/^Before:?\s*/i, ""); appendLog(slug, `${l.charAt(0).toUpperCase() + l.slice(1)} in the ${name}, in design mode`); }
  await refreshBoards(slug, [name]);
  previewSoon(slug, name);
  return { ok: true, snapshot: snap };
}

function tools() {
  const s = settings.get();
  kit = new Kit({ settings: s, resourcesPath: resources });
  claude = new Claude({ settings: s, pluginDir: kit.info().plugin });
}

// ---- workspace ------------------------------------------------------------------------------------------------------------
function watch(dir) {
  if (watcher) { try { watcher.close(); } catch { /* already closed */ } watcher = null; }
  const changed = new Set();
  let timer = null;
  try {
    watcher = fs.watch(dir, { recursive: true }, (_ev, file) => {
      if (!file) return;
      const parts = String(file).split(/[\\/]/);
      if ([".prism-kit", ".git", "node_modules"].includes(parts[0]) || parts.includes("node_modules")) return;
      if (parts[1] === ".prism" && parts[2] === "studio") return;
      changed.add(parts[0].startsWith(".") ? "" : parts[0]);
      clearTimeout(timer);
      timer = setTimeout(() => { send("ws:changed", { slugs: [...changed] }); changed.clear(); }, 350);
    });
    watcher.on("error", () => {});
  } catch { /* no recursive watch here: the UI refreshes on focus instead */ }
}

function openWorkspace(dir) {
  dir = path.resolve(dir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error("That folder doesn't exist: " + dir);
  W.createWorkspace(dir);
  ws = dir;
  settings.remember(dir);
  watch(dir);
  if (win) win.setTitle(`${path.basename(dir)} · Prism Studio`);
  kit.sync(dir).then(() => warmThumbs()).catch(e => send("toast", { kind: "error", text: e.message }));
  return { workspace: dir, name: path.basename(dir) };
}

// A file or folder from the Finder, Explorer, a drop or the Open dialog: its own workspace and piece when it is in one,
// else it comes into the open workspace as a piece.
function openAny(p) {
  const where = W.locate(p);
  if (where && where.slug && (!ws || path.resolve(where.workspace) !== ws) && !where.inferred) {
    openWorkspace(where.workspace);
    return { workspace: ws, slug: where.slug, how: "opened" };
  }
  if (where && W.isWorkspace(p)) { openWorkspace(p); return { workspace: ws, slug: null, how: "workspace" }; }
  need();
  const r = W.importPath(ws, p);
  return { workspace: ws, ...r };
}

// ---- long tasks (builds, boards): an id now, their lines and result as events --------------------------------------------
function task(label, slug, fn) {
  const id = ++taskSeq;
  send("task", { id, label, slug, state: "running" });
  const onLine = l => send("task", { id, line: l.text, stream: l.stream });
  Promise.resolve().then(() => fn(onLine)).then(
    result => send("task", { id, state: "done", ok: !result || result.ok !== false, result }),
    err => send("task", { id, state: "done", ok: false, error: err.message }),
  );
  return id;
}

// ---- the bridge ----------------------------------------------------------------------------------------------------------
const handlers = {
  "app:init": async () => ({
    settings: settings.get(), workspace: ws, name: ws ? path.basename(ws) : null, platform: process.platform, version: app.getVersion(),
    kit: kit.info(), claude: await detect(settings.get()), home: os.homedir(), dark: nativeTheme.shouldUseDarkColors,
  }),
  "ws:choose": async () => {
    const r = await dialog.showOpenDialog(win, { title: "Open a Prism workspace", properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : openWorkspace(r.filePaths[0]);
  },
  "ws:create": async () => {
    const def = path.join(app.getPath("documents"), "Prism");
    const r = await dialog.showSaveDialog(win, { title: "Create a Prism workspace", defaultPath: def, buttonLabel: "Create workspace", properties: ["createDirectory"] });
    if (r.canceled || !r.filePath) return null;
    fs.mkdirSync(r.filePath, { recursive: true });
    return openWorkspace(r.filePath);
  },
  "ws:open": (_e, dir) => openWorkspace(dir),
  "ws:forget": (_e, dir) => { settings.forget(dir); return settings.get(); },
  "pieces:list": () => W.listPieces(need()),
  "piece:get": (_e, slug) => {
    W.ensureBaseline(pieceDir(slug));
    const d = W.pieceDetail(need(), slug);
    d.pending = readPending(slug);
    d.history = H.list(d.dir).slice(0, 30);
    d.comments = Cm.list(d.dir);
    const missing = d.formats.filter(f => f.board === "fresh" && !fs.existsSync(path.join(d.dir, ".prism", "studio", "thumbs", `${f.name}.png`)));
    if (missing.length) Promise.all(missing.map(f => boardThumb(slug, f.name).catch(() => {}))).then(() => send("ws:changed", { slugs: [slug] }));
    return d;
  },
  "piece:create": (_e, opts) => {
    const slug = W.createPiece(need(), opts || {});
    return { slug, prompt: W.briefPrompt(W.pieceDetail(ws, slug).brief) };
  },
  "piece:addFiles": (_e, slug, files, sub) => W.addFiles(need(), slug, files, sub),
  "piece:read": (_e, slug, rel) => {
    const abs = W.inside(W.resolvePiece(need(), slug), rel);
    if (fs.statSync(abs).size > 2_000_000) throw new Error("That file is too large to show here.");
    return fs.readFileSync(abs, "utf8");
  },
  "piece:brief": (_e, slug) => { const d = W.pieceDetail(need(), slug); return d.brief ? W.briefPrompt(d.brief) : null; },
  "org:update": (_e, op) => W.updateOrg(need(), op),
  "search": (_e, q) => W.search(need(), q),
  "files:pick": async (_e, opts = {}) => {
    const props = ["openFile", "multiSelections"];
    if (opts.folders) props.push("openDirectory");
    const r = await dialog.showOpenDialog(win, { title: opts.title || "Choose files", properties: props });
    return r.canceled ? [] : r.filePaths;
  },
  "files:open": async (_e, slug, rel) => {
    const abs = slug ? W.inside(W.resolvePiece(need(), slug), rel || ".") : need();
    // Material can be anything someone dropped in; programs and scripts are shown in their folder, never run.
    if (/\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|sh|command|app|pkg|dmg|workflow|lnk|url|webloc)$/i.test(abs)) { shell.showItemInFolder(abs); return "revealed"; }
    const err = await shell.openPath(abs);
    if (err) throw new Error(err);
    return true;
  },
  "files:reveal": (_e, slug, rel) => { shell.showItemInFolder(slug ? W.inside(W.resolvePiece(need(), slug), rel || ".") : need()); return true; },
  "files:openAny": async () => {
    const r = await dialog.showOpenDialog(win, { title: "Open a Prism file or folder", properties: ["openFile", "openDirectory"], filters: [{ name: "Prism files", extensions: ["md", "txt", "pdf", "pptx", "png", "jpg", "docx", "html"] }, { name: "All files", extensions: ["*"] }] });
    return r.canceled ? null : openAny(r.filePaths[0]);
  },
  "files:import": (_e, paths) => (paths || []).map(openAny),
  "find:scan": () => {
    const home = os.homedir();
    const roots = [app.getPath("documents"), app.getPath("desktop"), app.getPath("downloads"), path.join(home, "OneDrive"), path.join(home, "Dropbox"), home];
    return W.findPrismFolders([...new Set(roots)], { maxDepth: 4, limit: 80 });
  },
  "kit:check": () => E.check(settings.get()),
  "kit:brands": () => kit.brands(need()),
  "kit:packages": () => kit.packages(need()),
  "kit:build": (_e, slug, names) => task(`Build ${names.join(", ")}`, slug, async onLine => {
    const results = [];
    for (const n of names) results.push({ name: n, ...(await kit.build(ws, slug, n, onLine)) });
    return { ok: results.every(r => r.ok), results };
  }),
  "kit:boards": (_e, slug, names) => task("Build design-mode boards", slug, onLine => refreshBoards(slug, names, onLine).then(list => ({ ok: true, list }))),
  "kit:sample": () => task("Add the sample piece", null, async onLine => {
    const w = need();
    const r = await kit.runKit(w, ["tutorial", "--out", w], { onLine });
    if (r.code !== 0) throw new Error(r.text);
    const approved = await kit.runKit(w, ["tutorial", "--out", w, "--approve"], { onLine });
    const slug = ((/approved: (.+?)[\\/]content\.md/.exec(approved.text) || [])[1] || "").split(/[\\/]/).pop();
    for (const f of ["sheet", "deck", "carousel"]) await kit.runKit(w, ["tutorial", "--out", w, "--format", f], { onLine });
    if (slug) await kit.boards(w, slug, null, onLine);
    return { ok: true, slug };
  }),
  "board:build": (_e, slug, names) => refreshBoards(slug, names),
  "board:load": async (_e, slug, name) => {
    const b = B.load(need(), slug, name);
    if (b.exists) { b.skin = await skinFor(slug).catch(() => ""); b.qr = qrCodes(b.root); }
    return b;
  },
  "board:save": async (_e, slug, name, root, opts = {}) => {
    const dir = pieceDir(slug);
    const snap = H.snapshot(dir, opts.label || `Before design edits to ${name}`, "design");
    const file = B.saveEdited(need(), slug, name, root);
    const r = await kit.readBack(ws, slug, name, file, { confirmRemovals: !!opts.confirmRemovals });
    if (r.code !== 0) return { ...r, snapshot: snap, summary: null };
    const wording = await applyWording(slug, name, r.report.filter(x => x.type === "EDITED"), snap);
    const others = wording.touched.filter(f => f.startsWith("formats/") && f !== `formats/${name}.md`).map(f => path.basename(f, ".md"))
      .filter(n => fs.existsSync(path.join(dir, "wire", n)));
    await refreshBoards(slug, [name, ...others]);
    previewSoon(slug, name);
    return { ...r, snapshot: snap, wording, summary: summarize(r.report, wording) };
  },
  "board:variant": (_e, slug, name, blockId, key, value) => changeFormat(slug, name, `Before changing the ${key} of a block`, text => Bk.replaceBlock(text, blockMd(slug, name, blockId), Bk.applyVariant(blockMd(slug, name, blockId), key, value))),
  "board:variants": (_e, slug, name, blockId) => { try { return Bk.variantsFor(blockMd(slug, name, blockId)); } catch { return null; } },
  "board:front": (_e, slug, name, key, value) => {
    if (!["hero"].includes(key)) throw new Error("That page setting can't be changed here.");
    return changeFormat(slug, name, `Before changing the title band to ${value || "regular"}`, text => Bk.frontSet(text, key, value || null));
  },
  "board:page": (_e, slug, name) => {
    const dir = pieceDir(slug), fm = W.frontMatter(readF(path.join(dir, "formats", `${name}.md`)) || "").data;
    return { layout: fm.layout || "standard", hero: fm.hero || "", kind: W.formatKind(name, fm) };
  },
  "board:layout": (_e, slug, name, layout) => {
    const dir = pieceDir(slug);
    const imgs = fs.existsSync(path.join(dir, "formats", "images")) ? fs.readdirSync(path.join(dir, "formats", "images")).filter(f => /\.(jpe?g|png|webp)$/i.test(f) && !/logo/i.test(f)).map(f => `images/${f}`) : [];
    return changeFormat(slug, name, `Before switching the page to the ${layout} layout`, text => Bk.setLayout(text, layout, { images: imgs }));
  },
  "board:image": async (_e, slug, name, oldPath) => {
    const r = await dialog.showOpenDialog(win, { title: "Replace image", properties: ["openFile"], filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    if (r.canceled) return { ok: false, canceled: true };
    const dir = pieceDir(slug);
    const [base] = W.addFiles(ws, slug, [r.filePaths[0]], "images");
    fs.mkdirSync(path.join(dir, "formats", "images"), { recursive: true });
    fs.copyFileSync(path.join(dir, "images", base), path.join(dir, "formats", "images", base));
    const fresh = `images/${base}`;
    return changeFormat(slug, name, `Before replacing ${path.basename(oldPath)}`, text => {
      if (!text.includes(oldPath)) throw new Error("That picture isn't in this format file any more. Refresh the board.");
      return text.split(oldPath).join(fresh);
    });
  },
  "kit:layouts": async (_e, slug, name) => {
    const dir = pieceDir(slug);
    const brand = W.frontMatter(readF(path.join(dir, "content.md")) || "").data.brand || ((await kit.brands(ws).catch(() => [])).find(b => b.default) || {}).id;
    const fmt = W.formatKind(name, W.frontMatter(readF(path.join(dir, "formats", `${name}.md`)) || "").data);
    if (fmt !== "sheet" || /^(brochure|5x7)/.test(name)) return [];
    const list = await kit.json(ws, ["layouts", "--brand", brand, "--format", "sheet"]).catch(() => ({}));
    return Object.entries(list).map(([id, l]) => ({ id, name: l.name, use: l.use, when: l.when, from: l.from, needs: l.needs || [] }));
  },
  "board:pending": (_e, slug) => readPending(slug),
  "board:pendingClear": (_e, slug, format) => { writePending(slug, format ? readPending(slug).filter(p => p.format !== format) : []); return true; },
  "preview:get": (_e, slug, name) => previewInfo(slug, name),
  "preview:build": (_e, slug, name) => { previewSoon(slug, name); return true; },
  "history:list": (_e, slug) => H.list(pieceDir(slug)),
  "history:changes": (_e, slug, id) => H.changes(pieceDir(slug), id),
  "history:restore": async (_e, slug, id) => {
    const dir = pieceDir(slug);
    const r = H.restore(dir, id);
    const names = W.pieceDetail(ws, slug).formats.filter(f => f.kind && f.kind !== "motion" && fs.existsSync(path.join(dir, "wire", f.name))).map(f => f.name);
    if (names.length) await refreshBoards(slug, names).catch(() => {});
    return r;
  },
  "export:choose": async (_e, slug) => {
    const title = W.pieceDetail(need(), slug).title.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80);
    const r = await dialog.showSaveDialog(win, { title: "Export to a folder", defaultPath: path.join(app.getPath("documents"), title), buttonLabel: "Export here", properties: ["createDirectory"] });
    return r.canceled ? null : r.filePath;
  },
  "export:reveal": (_e, dest) => { if (!exportDests.has(dest)) throw new Error("Studio only opens folders it exported to."); return shell.openPath(dest); },
  "export:run": (_e, slug, names, dest, opts = {}) => task(`Export ${names.length === 1 ? names[0] : `${names.length} formats`}`, slug, async onLine => {
    exportDests.add(dest);
    const r = await kit.exportTo(need(), slug, names, dest, opts, onLine);
    if (r.ok) appendLog(slug, `Exported the ${names.join(", ")} to the folder "${path.basename(dest)}"`);
    return r;
  }),
  "piece:duplicate": (_e, slug) => W.duplicatePiece(need(), slug),
  "piece:rename": (_e, slug, name) => W.renamePiece(need(), slug, name),
  "export:defaultDest": (_e, slug) => path.join(app.getPath("documents"), "Prism exports", W.pieceDetail(need(), slug).title.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80)),
  "piece:trash": async (_e, slug) => { const dir = pieceDir(slug); await shell.trashItem(dir); W.updateOrg(ws, { type: "forget", slug }); return true; },
  "words:flag": (_e, slug, n, action) => {
    const dir = pieceDir(slug), f = path.join(dir, "content.md");
    let text = readF(f), i = 0, done = false;
    H.snapshot(dir, action === "cut" ? `Before cutting flagged sentence ${n}` : `Before keeping flagged sentence ${n}`, "words");
    text = text.replace(/([^.!?\n]*[.!?]["”’)]?)?\s*<!--\s*CHECK:[\s\S]*?-->/g, (m, sentence) => {
      if (++i !== n) return m;
      done = true;
      return action === "cut" ? "" : (sentence || "");
    });
    if (!done) throw new Error("That flag isn't in the words any more.");
    fs.writeFileSync(f, text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"));
    appendLog(slug, `${action === "cut" ? "Cut" : "Kept"} a sentence the reviewer flagged`);
    return true;
  },
  "words:edit": (_e, slug, start, end, textIn) => {
    const dir = pieceDir(slug), f = path.join(dir, "content.md");
    const lines = readF(f).split("\n");
    if (!(start >= 0 && end > start && end <= lines.length)) throw new Error("That paragraph moved; reopen the words and try again.");
    W.ensureBaseline(dir);
    H.snapshot(dir, "Before editing a paragraph of the words", "words");
    const was = lines.slice(start, end).join(" ").replace(/\s+/g, " ").trim();
    const now = String(textIn).replace(/\r\n/g, "\n").trim();
    lines.splice(start, end - start, ...now.split("\n"));
    fs.writeFileSync(f, lines.join("\n"));
    const v = reviseApproved(dir, `paragraph now reads "${now.replace(/\s+/g, " ").slice(0, 100)}"`, "edit");
    appendLog(slug, `Edited a paragraph of the words${v ? ` (now v${v}, not approved yet)` : ""}`);
    return { version: v };
  },
  // Sign off the current words. The first approval of a draft goes through Prism (it clears the reviewer's checks); this
  // approves a later version of words that were approved before.
  "words:approve": (_e, slug) => {
    const dir = pieceDir(slug), t = readF(path.join(dir, "content.md")) || "";
    const fm = W.frontMatter(t).data;
    if (!isApproved(fm)) throw new Error("Approve the first draft through Prism: it clears the reviewer's checks first.");
    if (/<!--\s*CHECK:/.test(t)) throw new Error("Resolve the open checks before approving.");
    W.ensureBaseline(dir);
    const v = W.versionOf(fm);
    W.addApproval(dir, { version: v, by: "You" });
    appendLog(slug, `Approved the words, v${v}`);
    return { version: v };
  },
  "comments:list": (_e, slug) => Cm.list(pieceDir(slug)),
  "comments:add": (_e, slug, target, text) => { const c = Cm.add(pieceDir(slug), { target, text, author: settings.get().name }); send("comments", { slug }); return c; },
  "comments:reply": (_e, slug, id, text) => { const c = Cm.reply(pieceDir(slug), id, { text, author: settings.get().name }); send("comments", { slug }); return c; },
  "comments:resolve": (_e, slug, id, resolved) => { const c = Cm.resolve(pieceDir(slug), id, resolved !== false, settings.get().name); send("comments", { slug }); return c; },
  "comments:remove": (_e, slug, id) => { Cm.remove(pieceDir(slug), id); send("comments", { slug }); return true; },
  "history:name": (_e, slug, name) => H.snapshot(pieceDir(slug), String(name || "").trim().slice(0, 80) || "Named version", "named"),
  "history:read": (_e, slug, id, file) => H.read(pieceDir(slug), id, file || "content.md"),
  "ws:sample": async () => {
    let dir = path.join(app.getPath("documents"), "Prism Sample"), n = 2;
    while (fs.existsSync(dir) && fs.readdirSync(dir).length) dir = path.join(app.getPath("documents"), `Prism Sample ${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const w = openWorkspace(dir);
    handlers["kit:sample"]();
    return w;
  },
  "claude:status": () => detect(settings.get()),
  "claude:send": (_e, slug, text) => {
    const dir = slug ? pieceDir(slug) : need();
    if (slug) W.ensureBaseline(dir);
    const before = slug ? contentFm(dir) : null;
    const snap = slug ? H.snapshot(dir, `Before: ${String(text).split("\n")[0].slice(0, 70)}`, "claude") : null;
    return claude.send({ ws, dir, text, onEvent: async ev => {
      if (ev.kind === "closed" && slug && snap) {
        const ch = H.changes(dir, snap);
        // Sign-off: a draft Prism approved in this turn is signed off at its version; approved words it changed without
        // recording a new version get one now, so the change shows as not approved yet.
        const after = contentFm(dir), words = ch && ch.changed.find(c => c.file === "content.md" && !c.added && !c.removed);
        if (!isApproved(before) && isApproved(after)) { W.addApproval(dir, { version: W.versionOf(after), by: "You", via: "Prism" }); appendLog(slug, `Approved the words, v${W.versionOf(after)}`); }
        else if (words && isApproved(before) && isApproved(after) && W.versionOf(after) === W.versionOf(before)) {
          const note = words.title ? `headline "${words.title.was}" to "${words.title.now}"` : `${words.paragraphs || 1} paragraph${words.paragraphs === 1 ? "" : "s"} changed`;
          const v = reviseApproved(dir, note, "chat");
          if (v) appendLog(slug, `The assistant changed the approved words (now v${v}, not approved yet): ${note}`);
        }
        if (ch && ch.changed.length) {
          const entry = { role: "changes", snapshot: snap, changed: ch.changed };
          try { fs.appendFileSync(require("./lib/claude").chatFile(dir), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); } catch { /* chat file gone */ }
          send("claude", { slug, kind: "changes", ...entry });
          const names = ch.changed.filter(c => c.kind === "format" && !c.removed).map(c => path.basename(c.file, ".md")).filter(n => fs.existsSync(path.join(dir, "wire", n)));
          if (names.length) refreshBoards(slug, names).then(() => send("ws:changed", { slugs: [slug] })).catch(() => {});
        }
      }
      send("claude", { slug: slug || null, ...ev });
    } });
  },
  "claude:undo": async (_e, slug, id) => handlers["history:restore"](_e, slug, id),
  "claude:stop": (_e, slug) => claude.stop(slug ? W.resolvePiece(need(), slug) : need()),
  "claude:running": (_e, slug) => claude.isRunning(slug ? W.resolvePiece(need(), slug) : need()),
  "claude:handoff": (_e, slug, text) => { const t = handoff(need(), slug, text); clipboard.writeText(t); return t; },
  "clipboard:write": (_e, text) => { clipboard.writeText(String(text)); return true; },
  "settings:set": (_e, patch) => { const s = settings.set(patch); tools(); nativeTheme.themeSource = s.theme || "system"; return s; },
  "open:external": (_e, link) => {
    if (!/^https:\/\//i.test(String(link))) throw new Error("Only https links open from Studio.");
    return shell.openExternal(link);
  },
};
for (const [channel, fn] of Object.entries(handlers)) ipcMain.handle(channel, fn);

// ---- window and menu ------------------------------------------------------------------------------------------------------
function menu() {
  const cmd = id => () => send("menu", id);
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [
      { label: "New Piece…", accelerator: "CmdOrCtrl+N", click: cmd("new-piece") },
      { label: "Open File or Folder…", accelerator: "CmdOrCtrl+O", click: cmd("open-any") },
      { label: "Open Workspace…", accelerator: "CmdOrCtrl+Shift+O", click: cmd("open-workspace") },
      { label: "Find Prism Folders…", click: cmd("find-folders") },
      { type: "separator" },
      { label: "Show Workspace Folder", click: cmd("reveal-workspace") },
      { label: "Settings…", accelerator: "CmdOrCtrl+,", click: cmd("settings") },
      ...(isMac ? [] : [{ type: "separator" }, { role: "quit" }]),
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { label: "Search", accelerator: "CmdOrCtrl+K", click: cmd("search") },
      { label: "Claude Panel", accelerator: "CmdOrCtrl+J", click: cmd("toggle-claude") },
      { type: "separator" }, { role: "reload" }, { role: "toggleDevTools" }, { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" },
    ] },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Prism on GitHub", click: () => shell.openExternal("https://github.com/IanSzymanski/prism") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 980, minHeight: 620, show: false,
    title: "Prism Studio", backgroundColor: nativeTheme.shouldUseDarkColors ? "#12141a" : "#f5f6f8",
    titleBarStyle: isMac ? "hiddenInset" : "default", trafficLightPosition: { x: 16, y: 18 },
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, plugins: true },
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.on("will-navigate", e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url: link }) => { if (/^https:\/\//i.test(link)) shell.openExternal(link); return { action: "deny" }; });
  win.on("focus", () => send("focus", {}));
  win.loadURL("app://studio/index.html");
  win.webContents.once("did-finish-load", () => { while (pendingOpen.length) send("open-path", pendingOpen.shift()); });
}

app.on("open-file", (e, p) => { e.preventDefault(); if (win) send("open-path", p); else pendingOpen.push(p); });
app.on("second-instance", (_e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  const p = argv.slice(1).find(a => !a.startsWith("-") && fs.existsSync(a) && a !== process.execPath);
  if (p) send("open-path", p);
});

app.whenReady().then(() => {
  settings = new Settings(app.getPath("userData"));
  nativeTheme.themeSource = settings.get().theme || "system";
  if (process.env.PRISM_STUDIO_WORKSPACE) settings.set({ workspace: process.env.PRISM_STUDIO_WORKSPACE });
  tools();
  protocol.handle("app", req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "") || "index.html";
    // pdf.js, which draws the real file beside the layout, served from its package: just its module and its worker.
    const pdfjs = /^vendor\/pdfjs\/(pdf\.min\.mjs|pdf\.worker\.min\.mjs)$/.exec(rel);
    if (pdfjs) {
      const f = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "build", pdfjs[1]);
      return net.fetch(url.pathToFileURL(f).toString()).then(r => new Response(r.body, { status: r.status, headers: { "content-type": "text/javascript" } }));
    }
    const abs = path.join(UI, rel);
    if (path.relative(UI, abs).startsWith("..")) return new Response("Not found", { status: 404 });
    return net.fetch(url.pathToFileURL(abs).toString());
  });
  // Files of the open workspace, for pictures and previews in the UI: pfile://ws/<path in the workspace>.
  protocol.handle("pfile", async req => {
    try {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
      const r = await net.fetch(url.pathToFileURL(W.inside(need(), rel)).toString());
      const headers = new Headers(r.headers);
      headers.set("access-control-allow-origin", "*");
      if (/\.ttf$/i.test(rel)) headers.set("content-type", "font/ttf");
      return new Response(r.body, { status: r.status, headers });
    } catch { return new Response("Not found", { status: 404 }); }
  });
  ipcMain.handle("app:open-path", (_e, p) => openAny(p));
  const saved = settings.get().workspace;
  if (saved && fs.existsSync(saved)) { try { openWorkspace(saved); } catch { /* chosen again on the welcome screen */ } }
  const arg = process.argv.slice(app.isPackaged ? 1 : 2).find(a => !a.startsWith("-") && fs.existsSync(a));
  if (arg) pendingOpen.push(arg);
  menu();
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (!isMac) app.quit(); });
app.on("before-quit", () => { if (watcher) watcher.close(); });

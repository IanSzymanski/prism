// Prism Studio's main process: the window, the workspace on disk, the kit, Claude, and the bridge the UI calls.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, clipboard, nativeTheme } = require("electron");
const fs = require("fs"), path = require("path"), os = require("os"), url = require("url");
const W = require("./lib/workspace");
const B = require("./lib/board");
const E = require("./lib/env");
const { Kit } = require("./lib/kit");
const { Claude, detect, handoff } = require("./lib/claude");
const { Settings } = require("./lib/settings");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: "pfile", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const UI = path.join(__dirname, "ui");
const resources = app.isPackaged ? process.resourcesPath : null;
const isMac = process.platform === "darwin";
let win = null, settings, kit, claude, watcher = null, ws = null;
const pendingOpen = [];
let taskSeq = 0;

if (process.env.PRISM_STUDIO_USER_DATA) app.setPath("userData", process.env.PRISM_STUDIO_USER_DATA);
if (!process.env.PRISM_STUDIO_TEST && !app.requestSingleInstanceLock()) app.quit();

const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const need = () => { if (!ws) throw new Error("Open a workspace first."); return ws; };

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
  kit.sync(dir).catch(e => send("toast", { kind: "error", text: e.message }));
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
  "piece:get": (_e, slug) => W.pieceDetail(need(), slug),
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
  "kit:boards": (_e, slug, names) => task("Build design-mode boards", slug, onLine => kit.boards(need(), slug, names, onLine).then(list => ({ ok: true, list }))),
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
  "board:build": (_e, slug, names) => kit.boards(need(), slug, names),
  "board:load": (_e, slug, name) => B.load(need(), slug, name),
  "board:save": async (_e, slug, name, root, opts = {}) => {
    const file = B.saveEdited(need(), slug, name, root);
    const r = await kit.readBack(ws, slug, name, file, { confirmRemovals: !!opts.confirmRemovals });
    if (r.code === 0) await kit.boards(ws, slug, [name]);
    return r;
  },
  "claude:status": () => detect(settings.get()),
  "claude:send": (_e, slug, text) => {
    const dir = slug ? W.resolvePiece(need(), slug) : need();
    return claude.send({ ws, dir, text, onEvent: ev => send("claude", { slug: slug || null, ...ev }) });
  },
  "claude:stop": (_e, slug) => claude.stop(slug ? W.resolvePiece(need(), slug) : need()),
  "claude:running": (_e, slug) => claude.isRunning(slug ? W.resolvePiece(need(), slug) : need()),
  "claude:handoff": (_e, slug, text) => { const t = handoff(need(), slug, text); clipboard.writeText(t); return t; },
  "clipboard:write": (_e, text) => { clipboard.writeText(String(text)); return true; },
  "settings:set": (_e, patch) => { const s = settings.set(patch); tools(); return s; },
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
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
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
  if (process.env.PRISM_STUDIO_WORKSPACE) settings.set({ workspace: process.env.PRISM_STUDIO_WORKSPACE });
  tools();
  protocol.handle("app", req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "") || "index.html";
    const abs = path.join(UI, rel);
    if (path.relative(UI, abs).startsWith("..")) return new Response("Not found", { status: 404 });
    return net.fetch(url.pathToFileURL(abs).toString());
  });
  // Files of the open workspace, for pictures and previews in the UI: pfile://ws/<path in the workspace>.
  protocol.handle("pfile", req => {
    try {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
      return net.fetch(url.pathToFileURL(W.inside(need(), rel)).toString());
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

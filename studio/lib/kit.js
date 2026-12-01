// Running the Prism kit for a workspace: Studio ships the plugin, syncs its kit into <workspace>/.prism-kit (the same copy
// Prism's skills use), and sends every build, board and check through .prism-kit/run.sh, exactly as the skills do.
const { spawn } = require("child_process");
const fs = require("fs"), path = require("path");
const E = require("./env");
const W = require("./workspace");

// The plugin Studio uses: a folder chosen in Settings, else the copy bundled with the app, else this repository's.
function pluginDir(settings = {}, resourcesPath) {
  const cands = [settings.pluginDir, resourcesPath && path.join(resourcesPath, "plugin", "prism"), path.join(__dirname, "..", "..", "plugin", "prism")];
  return cands.filter(Boolean).find(d => fs.existsSync(path.join(d, ".claude-plugin", "plugin.json"))) || null;
}
const kitSource = plugin => path.join(plugin, "skills", "prism-produce", "kit");
function pluginVersion(plugin) {
  try { return JSON.parse(fs.readFileSync(path.join(plugin, ".claude-plugin", "plugin.json"), "utf8")).version; } catch { return null; }
}

// One process, its output passed on line by line. Resolves with the exit code and every line.
function run(bin, args, { cwd, onLine, env, input, timeoutMs = 15 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(bin, args, { cwd, env: env || E.env(), windowsHide: true }); } catch (e) { return reject(e); }
    const lines = [], tails = { stdout: "", stderr: "" };
    const feed = stream => chunk => {
      const parts = (tails[stream] + chunk.toString("utf8")).split(/\r?\n/);
      tails[stream] = parts.pop();
      for (const text of parts) { lines.push({ stream, text }); onLine && onLine({ stream, text }); }
    };
    child.stdout.on("data", feed("stdout"));
    child.stderr.on("data", feed("stderr"));
    const timer = setTimeout(() => { child.kill(); lines.push({ stream: "stderr", text: "stopped: took longer than the time limit" }); }, timeoutMs);
    child.on("error", e => { clearTimeout(timer); reject(e); });
    child.on("close", code => {
      clearTimeout(timer);
      for (const s of ["stdout", "stderr"]) if (tails[s]) { lines.push({ stream: s, text: tails[s] }); onLine && onLine({ stream: s, text: tails[s] }); }
      resolve({ code, lines, text: lines.map(l => l.text).join("\n") });
    });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

const OUT = {
  sheet: (f, tag) => `out/${tag}.pdf`,
  deck: (f, tag) => `out/${tag}.pptx`,
  social: f => `out/${f}`,
  blog: f => `out/${f}`,
  email: f => `out/${f}`,
  illustration: f => `out/${f}`,
  web: f => `out/${f}`,
};

// Exported copies get tidy names: a word Prism repeats so two outputs never share a tag (maple-ridge-brochure +
// brochure) is said once (maple-ridge-brochure.pdf). The files in out/ keep the kit's own names.
const cleanName = n => String(n).replace(/(^|-)([a-z0-9]+)(?:-\2)+(?=-|\.|$)/gi, "$1$2");
function copyClean(from, to, renames = new Map(), top = true, since = 0) {
  if (fs.statSync(from).isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from)) if (!e.startsWith(".") && (!since || fs.statSync(path.join(from, e)).isDirectory() || fs.statSync(path.join(from, e)).mtimeMs >= since)) { const n = cleanName(e); if (n !== e) renames.set(e, n); copyClean(path.join(from, e), path.join(to, n), renames, false, since); }
    // Pages and captions in a folder name its other files (an email's images, a post's pictures): they follow the
    // tidy names too, so nothing in the copy points at a file that isn't there.
    if (top && renames.size) {
      const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]);
      const pairs = [...renames].sort((a, b) => b[0].length - a[0].length);
      for (const f of walk(to).filter(f => /\.(html?|md|txt|json|css|xml)$/i.test(f))) {
        const t = fs.readFileSync(f, "utf8");
        let u = t;
        for (const [a, b] of pairs) u = u.split(a).join(b);
        if (u !== t) fs.writeFileSync(f, u);
      }
    }
  } else fs.copyFileSync(from, to);
}

class Kit {
  constructor({ settings = {}, resourcesPath } = {}) {
    this.settings = settings;
    this.resourcesPath = resourcesPath;
    this.synced = new Set();
    this.queues = new Map();
  }
  // One build at a time per format of a piece: the kit writes the same intermediate files for a build, a preview and a
  // print copy of a format, so two at once would trip over each other.
  serial(dir, name, fn) {
    const key = `${dir}\u0000${name}`;
    const prev = this.queues.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    this.queues.set(key, tail);
    tail.then(() => { if (this.queues.get(key) === tail) this.queues.delete(key); });
    return run;
  }
  plugin() {
    const p = pluginDir(this.settings, this.resourcesPath);
    if (!p) throw new Error("Prism's plugin folder wasn't found. Choose it in Settings.");
    return p;
  }
  bash() {
    const b = E.which("bash", this.settings.bashPath);
    if (!b) throw new Error(E.isWin ? "Bash wasn't found. Install Git for Windows (it includes Git Bash), or set its path in Settings." : "Bash wasn't found on this computer.");
    return b;
  }
  info() {
    const plugin = pluginDir(this.settings, this.resourcesPath);
    return { plugin, version: plugin ? pluginVersion(plugin) : null, bundled: !!(plugin && this.resourcesPath && plugin.startsWith(this.resourcesPath)) };
  }
  // The workspace's kit, brought up to date once per Studio session (sync.sh replaces an older or edited copy).
  async sync(ws, onLine) {
    if (this.synced.has(ws) && fs.existsSync(path.join(ws, ".prism-kit", "run.sh"))) return { code: 0, lines: [] };
    const r = await run(this.bash(), [E.toBash(path.join(kitSource(this.plugin()), "sync.sh")), E.toBash(path.join(ws, ".prism-kit"))], { cwd: ws, onLine });
    if (r.code !== 0) throw new Error("The Prism kit couldn't be set up in this workspace:\n" + r.text);
    this.synced.add(ws);
    return r;
  }
  async runKit(ws, args, opts = {}) {
    await this.sync(ws, opts.onLine);
    return run(this.bash(), [E.toBash(path.join(ws, ".prism-kit", "run.sh")), ...args], { cwd: opts.cwd || ws, onLine: opts.onLine });
  }
  async json(ws, args) {
    const r = await this.runKit(ws, [...args, "--json"]);
    if (r.code !== 0) throw new Error(r.text);
    const text = r.lines.filter(l => l.stream === "stdout").map(l => l.text).join("\n");
    return JSON.parse(text.slice(text.search(/[[{]/)));
  }
  brands(ws) { return this.json(ws, ["brands"]); }
  packages(ws) { return this.json(ws, ["packages"]); }

  // Build one format the way the produce skill does: build (the kit's number check runs inside it), verify, record the
  // export, and a preview sheet for page formats. Films are made in Claude Motion, not here.
  build(ws, slug, name, onLine = () => {}) {
    return this.serial(W.resolvePiece(ws, slug), name, () => this.buildNow(ws, slug, name, onLine));
  }
  async buildNow(ws, slug, name, onLine = () => {}, extra = []) {
    const dir = W.resolvePiece(ws, slug);
    const file = path.join(dir, "formats", `${name}.md`);
    if (!fs.existsSync(file)) throw new Error(`formats/${name}.md doesn't exist`);
    const fm = W.frontMatter(fs.readFileSync(file, "utf8")).data;
    const kind = W.formatKind(name, fm);
    if (kind === "motion") throw new Error("Films are made in Claude Motion. Ask Claude to make the film from this format file.");
    if (!kind || !OUT[kind]) throw new Error(`Studio doesn't know how to build formats/${name}.md`);
    await this.sync(ws, onLine);
    const naming = require(path.join(kitSource(this.plugin()), "naming.js"));
    const tag = naming.tagFor(file);
    const target = OUT[kind](name, tag);
    const cmd = kind === "email" ? "email" : kind;
    onLine({ stream: "info", text: `Building ${name} → ${target}` });
    const b = await this.runKit(ws, [cmd, `formats/${name}.md`, target, ...(kind === "social" ? extra : [])], { cwd: dir, onLine });
    if (b.code !== 0) return { ok: false, step: "build", target, log: b.text };
    onLine({ stream: "info", text: "Verifying" });
    const v = await this.runKit(ws, ["verify", target], { cwd: dir, onLine });
    const verified = v.code === 0 && !/^FAIL/m.test(v.text);
    if (verified) {
      await this.runKit(ws, ["state", slug, "export", name, path.join(dir, target)], { cwd: ws, onLine });
      if (kind === "sheet") await this.runKit(ws, ["preview", `out/${tag}-preview.png`, target], { cwd: dir, onLine });
    }
    return { ok: verified, step: verified ? "done" : "verify", target, tag };
  }

  // The real file in the brand, rebuilt after each design edit for the preview beside the board. It goes to the piece's
  // .prism/studio/preview/, never to out/, and records no export: delivered files only come from an export.
  preview(ws, slug, name, onLine = () => {}) {
    return this.serial(W.resolvePiece(ws, slug), name, () => this.previewNow(ws, slug, name, onLine));
  }
  async previewNow(ws, slug, name, onLine = () => {}) {
    const dir = W.resolvePiece(ws, slug);
    const file = path.join(dir, "formats", `${name}.md`);
    if (!fs.existsSync(file)) throw new Error(`formats/${name}.md doesn't exist`);
    const kind = W.formatKind(name, W.frontMatter(fs.readFileSync(file, "utf8")).data);
    if (!kind || !OUT[kind] || kind === "deck") return { ok: false, kind, reason: kind === "deck" ? "Decks open in PowerPoint or Keynote; export the deck to see it." : "This format has no preview." };
    const rel = kind === "sheet" ? `.prism/studio/preview/${name}.pdf` : `.prism/studio/preview/${name}`;
    const abs = path.join(dir, rel);
    if (kind !== "sheet") fs.rmSync(abs, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    // Sheets, brochures, cards and posts also write the live design canvas: the page as built, each block tagged with its
    // board id (the kit's marks.js), which design mode shows and edits.
    const canvas = kind === "sheet" || kind === "social" ? `.prism/studio/preview/${name}.canvas.html` : null;
    const r = await this.runKit(ws, [kind, `formats/${name}.md`, rel, ...(canvas ? ["--canvas", canvas] : [])], { cwd: dir, onLine });
    if (r.code !== 0) return { ok: false, kind, error: r.lines.map(l => l.text).filter(t => t.trim()).slice(-6).join("\n") };
    const warnings = r.lines.map(l => l.text.trim()).filter(t => /warn|overflow|cut off|too long|orphan|widow|low resolution|missing image|doesn't fit|does not fit|empty/i.test(t) && !/^wrote /.test(t)).map(t => t.replace(/^\[\w+\]\s*/, ""));
    const pages = +((/\((\d+) pages?\)/.exec(r.text) || [])[1] || 0) || null;
    const files = kind === "sheet" ? [rel] : (fs.existsSync(abs) ? fs.readdirSync(abs).filter(f => /\.(png|html)$/i.test(f) && !/preview|-dark\.png$/i.test(f)).sort().map(f => `${rel}/${f}`) : []);
    return { ok: true, kind, files, at: Date.now(), warnings, pages, canvas: canvas && fs.existsSync(path.join(dir, canvas)) ? canvas : null };
  }

  // Export: build and verify each chosen format (which records the export, as the produce skill does), add the white
  // print copy of page formats when asked, and copy the finished files into a folder the person chose.
  async exportTo(ws, slug, names, dest, { print = false, bleed = false, fonts = false, scale = 1 } = {}, onLine = () => {}) {
    const dir = W.resolvePiece(ws, slug);
    fs.mkdirSync(dest, { recursive: true });
    const results = [];
    for (const name of names) {
      // A card going to a commercial printer gets 1/8 in of bleed: a front matter setting of its own format file.
      if (/^5x7/.test(name)) {
        const f = path.join(dir, "formats", `${name}.md`), t = fs.readFileSync(f, "utf8");
        const has = /^bleed:\s*(true|yes)\s*$/m.test(t);
        if (bleed !== has) fs.writeFileSync(f, require("./blocks").frontSet(t, "bleed", bleed ? "true" : null));
      }
      const t0 = Date.now() - 2000;
      const { r, items } = await this.serial(dir, name, async () => {
        const r = await this.buildNow(ws, slug, name, onLine, scale === 2 ? ["--2x"] : []);
        const items = r.ok ? [r.target] : [];
        if (r.ok && print && W.formatKind(name, W.frontMatter(fs.readFileSync(path.join(dir, "formats", `${name}.md`), "utf8")).data) === "sheet") {
          const p = await this.runKit(ws, ["sheet", `formats/${name}.md`, `out/${r.tag}-print.pdf`, "--print"], { cwd: dir, onLine });
          if (p.code === 0) items.push(`out/${r.tag}-print.pdf`);
        }
        return { r, items };
      });
      const copied = [];
      if (r.ok) {
        // An earlier export of this format in the same folder moves to Superseded, so the folder holds one current set.
        const names = items.map(it => cleanName(path.basename(it)));
        const stem = names[0] ? names[0].replace(/-v\d+.*$/, "").replace(/\.[^.]+$/, "") : null;
        if (stem) for (const old of fs.readdirSync(dest)) {
          if (names.includes(old) || !(old.startsWith(stem + "-v") || old.startsWith(stem + "."))) continue;
          fs.mkdirSync(path.join(dest, "Superseded"), { recursive: true });
          fs.rmSync(path.join(dest, "Superseded", old), { recursive: true, force: true });
          fs.renameSync(path.join(dest, old), path.join(dest, "Superseded", old));
        }
        for (const it of items) {
          const from = path.join(dir, it), to = path.join(dest, cleanName(path.basename(it)));
          if (fs.existsSync(to) && fs.statSync(to).isDirectory()) fs.rmSync(to, { recursive: true, force: true });
          copyClean(from, to, new Map(), true, fs.statSync(from).isDirectory() ? t0 : 0);
          copied.push(path.basename(to));
        }
      }
      results.push({ name, ok: r.ok, step: r.step, copied, log: r.log });
    }
    // The brand's fonts, so a deck can be edited and presented on another computer.
    if (fonts && results.some(r => r.ok && /^deck/.test(r.name))) {
      const brand = W.frontMatter(fs.existsSync(path.join(dir, "content.md")) ? fs.readFileSync(path.join(dir, "content.md"), "utf8") : "").data.brand;
      const zip = path.join(dest, "Brand fonts for PowerPoint.zip");
      const f = await this.runKit(ws, ["fonts", zip, ...(brand ? [brand] : [])], { cwd: dir, onLine });
      if (f.code === 0) results.push({ name: "fonts", ok: true, copied: [path.basename(zip)] });
    }
    return { ok: results.every(r => r.ok), results, dest };
  }

  // Design-mode boards for one or more formats, written to <piece>/wire/<format>/ (no canvas).
  async boards(ws, slug, names, onLine) {
    const dir = W.resolvePiece(ws, slug);
    const list = (names && names.length ? names : W.pieceDetail(ws, slug).formats.map(f => f.name)).filter(n => fs.existsSync(path.join(dir, "formats", `${n}.md`)));
    if (!list.length) throw new Error("This piece has no format files yet.");
    const r = await this.runKit(ws, ["wire", ...list.map(n => `formats/${n}.md`), "--out", "wire"], { cwd: dir, onLine });
    if (r.code !== 0) throw new Error("The boards couldn't be built:\n" + r.text);
    return list;
  }

  // Read an edited board back into its format file (moves and removals applied, vet run), and report every change.
  async readBack(ws, slug, name, editedPath, { confirmRemovals = false, onLine } = {}) {
    const dir = W.resolvePiece(ws, slug);
    const args = ["wire-diff", `wire/${name}/`, path.relative(dir, editedPath).split(path.sep).join("/"), "--apply", `formats/${name}.md`];
    if (confirmRemovals) args.push("--confirm-removals");
    const r = await this.runKit(ws, args, { cwd: dir, onLine });
    return { code: r.code, stopped: r.code === 3, report: parseReport(r.text), text: r.text };
  }

  stateShow(ws, slug) { return this.json(ws, ["state", slug, "show"]); }
}

// wire-diff's report as items: one per change, with the type that says who applies it.
const TYPES = ["NOT CARRIED", "MOVED", "REMOVED", "REORDER", "EDITED", "LINK", "ADDED", "STOP"];
function parseReport(text) {
  const items = [];
  let vet = false;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (/^-- vet --/.test(line)) { vet = true; continue; }
    const type = TYPES.find(t => line.startsWith(t + " ") || line === t);
    if (type && !vet) { items.push({ type, text: line.slice(type.length).trim(), applied: type === "MOVED" || type === "REMOVED" }); continue; }
    if (/^\s+(was|now):/.test(line) && items.length && !vet) { items[items.length - 1].text += "\n" + line.trim(); continue; }
    if (!line.trim()) continue;
    items.push({ type: vet ? "VET" : /^wrote /.test(line) ? "WROTE" : /^No changes/.test(line) ? "NONE" : "NOTE", text: line.trim(), applied: false });
  }
  return items;
}

module.exports = { cleanName, copyClean, Kit, run, pluginDir, kitSource, pluginVersion, parseReport };

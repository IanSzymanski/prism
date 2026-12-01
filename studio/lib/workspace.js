// A Prism workspace on disk: one folder per piece (content.md, claims.md, formats/, source/, images/, out/, wire/, .prism/),
// beside the kit copy (.prism-kit) and shared state (.prism/). Studio only reads what Prism writes, and keeps its own
// organization (collections, pins, archive) in <workspace>/.prism/studio.json so it travels with the folder.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const SKIP_DIRS = new Set([".prism-kit", ".prism", ".git", "node_modules", "dist", ".DS_Store"]);
const TEXT_EXT = new Set([".md", ".txt", ".json", ".csv", ".html"]);
const KIND_ORDER = ["html-email", "5x7", "sheet", "brochure", "deck", "carousel", "social", "stories", "story", "email", "blog", "illustration", "web", "motion"];
const KIND_OF = { sheet: "sheet", brochure: "sheet", "5x7": "sheet", deck: "deck", social: "social", story: "social", stories: "social", carousel: "social", email: "social", "html-email": "email", blog: "blog", illustration: "illustration", web: "web", motion: "motion" };
const DESCRIBE = { sheet: "Letter PDF", brochure: "Trifold brochure, Letter PDF", "5x7": "5 × 7 in card, PDF", deck: "16:9 PowerPoint deck", social: "Social posts, PNG", story: "Stories, 1080 × 1920 PNG", stories: "Stories, 1080 × 1920 PNG", carousel: "Carousel panels, PNG", email: "Email header images, PNG", "html-email": "HTML email", blog: "Blog post and header image", illustration: "Website illustration", web: "Website page", motion: "Animated film, made in Claude Motion" };
const LABEL = { sheet: "Sheet", brochure: "Brochure", "5x7": "5x7 card", deck: "Deck", social: "Social posts", story: "Story", stories: "Stories", carousel: "Carousel", email: "Email header", "html-email": "HTML email", blog: "Blog post", illustration: "Website illustration", web: "Website page", motion: "Animated film" };

const read = (f, fallback = null) => { try { return fs.readFileSync(f, "utf8"); } catch { return fallback; } };
const exists = f => { try { fs.accessSync(f); return true; } catch { return false; } };
const isDir = f => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const sha = (text, n) => crypto.createHash("sha256").update(text).digest("hex").slice(0, n || 64);

const kebab = s => String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
const plain = s => String(s || "").replace(/\\ /g, " ").replace(/[*_`]/g, "").trim();

// Front matter: the YAML subset Prism writes (scalars, [inline, lists], block lists of strings).
function frontMatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text || "");
  const out = {};
  if (!m) return { data: out, body: text || "" };
  let key = null;
  for (const raw of m[1].split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    const item = /^\s+-\s*(.*)$/.exec(line);
    if (item && key) { if (!Array.isArray(out[key])) out[key] = []; out[key].push(unquote(item[1])); continue; }
    const kv = /^([\w.-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    key = kv[1];
    const v = kv[2].trim();
    if (v === "") out[key] = [];
    else if (/^\[.*\]$/.test(v)) out[key] = v.slice(1, -1).split(",").map(unquote).filter(Boolean);
    else out[key] = unquote(v);
  }
  return { data: out, body: text.slice(m[0].length) };
}
function unquote(s) { s = String(s).trim(); return /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s; }

// Which builder a format file goes to: its layout first (web, brochure, 5x7), then its name.
function formatKind(name, fm = {}) {
  const layout = String(fm.layout || "").toLowerCase();
  if (layout === "web") return "web";
  if (layout === "brochure" || layout === "5x7") return "sheet";
  const key = KIND_ORDER.find(k => name === k || name.startsWith(k + "-"));
  return key ? KIND_OF[key] : null;
}
function formatDescribe(name) {
  const key = KIND_ORDER.find(k => name === k || name.startsWith(k + "-"));
  return key ? DESCRIBE[key] : "Format file";
}
function formatLabel(name) {
  const key = KIND_ORDER.find(k => name === k || name.startsWith(k + "-"));
  const base = key ? LABEL[key] : name;
  return key && name !== key ? `${base} (${name.slice(key.length + 1)})` : base;
}

const isPiece = dir => isDir(dir) && (exists(path.join(dir, "content.md")) || isDir(path.join(dir, "formats")) || exists(path.join(dir, ".prism", "studio-brief.json")));
const isWorkspace = dir => isDir(dir) && (isDir(path.join(dir, ".prism-kit")) || exists(path.join(dir, ".prism", "studio.json")));

// ---- organization -------------------------------------------------------------------------------------------------------
const orgFile = ws => path.join(ws, ".prism", "studio.json");
function readOrg(ws) {
  let o = {};
  try { o = JSON.parse(read(orgFile(ws), "{}")); } catch { o = {}; }
  return { collections: Array.isArray(o.collections) ? o.collections : [], pinned: Array.isArray(o.pinned) ? o.pinned : [], archived: Array.isArray(o.archived) ? o.archived : [] };
}
function writeOrg(ws, org) {
  fs.mkdirSync(path.dirname(orgFile(ws)), { recursive: true });
  fs.writeFileSync(orgFile(ws), JSON.stringify({ version: 1, ...org }, null, 1) + "\n");
  return org;
}
function updateOrg(ws, op) {
  const org = readOrg(ws);
  const toggle = (list, slug, on) => { const i = list.indexOf(slug); if (on && i < 0) list.push(slug); if (!on && i >= 0) list.splice(i, 1); };
  const col = id => org.collections.find(c => c.id === id);
  switch (op.type) {
    case "pin": toggle(org.pinned, op.slug, op.on !== false); break;
    case "archive": toggle(org.archived, op.slug, op.on !== false); if (op.on !== false) toggle(org.pinned, op.slug, false); break;
    case "collection.create": {
      const name = String(op.name || "").trim().slice(0, 60) || "New collection";
      let id = kebab(name) || "collection", n = 2;
      while (col(id)) id = `${kebab(name)}-${n++}`;
      org.collections.push({ id, name, pieces: op.slug ? [op.slug] : [] });
      op.result = id;
      break;
    }
    case "collection.rename": { const c = col(op.id); if (c) c.name = String(op.name || c.name).trim().slice(0, 60) || c.name; break; }
    case "collection.delete": org.collections = org.collections.filter(c => c.id !== op.id); break;
    case "collection.add": { const c = col(op.id); if (c) toggle(c.pieces, op.slug, true); break; }
    case "collection.remove": { const c = col(op.id); if (c) toggle(c.pieces, op.slug, false); break; }
    case "forget": for (const l of [org.pinned, org.archived, ...org.collections.map(c => c.pieces)]) toggle(l, op.slug, false); break;
    default: throw new Error("unknown organization change: " + op.type);
  }
  writeOrg(ws, org);
  return { org, result: op.result };
}

// ---- pieces -------------------------------------------------------------------------------------------------------------
function readState(dir) { try { return JSON.parse(read(path.join(dir, ".prism", "state.json"), "null")) || null; } catch { return null; } }

function formatsOf(dir) {
  const fdir = path.join(dir, "formats");
  if (!isDir(fdir)) return [];
  return fs.readdirSync(fdir).filter(f => f.endsWith(".md") && !f.startsWith(".")).sort((a, b) => PRIMARY(a) - PRIMARY(b) || a.localeCompare(b)).map(f => {
    const name = f.slice(0, -3), text = read(path.join(fdir, f), "");
    const fm = frontMatter(text).data;
    const thumb = path.join(dir, ".prism", "studio", "thumbs", `${name}-board.png`);
    return { name, file: `formats/${f}`, kind: formatKind(name, fm), label: formatLabel(name), describe: formatDescribe(name), layout: fm.layout || null, hash: sha(text), mtime: mtime(path.join(fdir, f)), thumbAt: exists(thumb) ? mtime(thumb) : 0 };
  });
}

function boardStatus(dir, f) {
  const json = path.join(dir, "wire", f.name, "wire.json"), html = path.join(dir, "wire", f.name, `${f.name}.dc.html`);
  if (!exists(html) || !exists(json)) return "none";
  try { return JSON.parse(read(json, "{}")).sourceHash === f.hash ? "fresh" : "stale"; } catch { return "stale"; }
}

// Built files that belong to one format: the export record first, then anything in out/ carrying the format's tag.
function outputsFor(dir, slug, f, state, version) {
  const outDir = path.join(dir, "out"), found = new Set();
  const rec = state && state.exports && state.exports[f.name];
  if (rec && Array.isArray(rec.files)) rec.files.forEach(x => found.add(x));
  const prefix = `${kebab(slug)}-${kebab(f.name)}`;
  if (isDir(outDir)) {
    for (const e of fs.readdirSync(outDir)) {
      if (e === f.name || e.startsWith(prefix + "-v") || e.startsWith(prefix + ".")) found.add(`out/${e}`);
    }
  }
  return [...found].filter(x => exists(path.join(dir, x))).map(rel => {
    const abs = path.join(dir, rel), folder = isDir(abs);
    return { rel, name: path.basename(rel), folder, size: folder ? null : fs.statSync(abs).size, mtime: mtime(abs), preview: rel.endsWith("-preview.png") };
  }).sort((a, b) => (a.preview - b.preview) || a.rel.localeCompare(b.rel));
}

// The first picture worth showing on a card: a preview sheet, else the first PNG in out/, else the piece's first photo.
// A format's picture: the newest real rendering (a preview build Studio made, or the exported file's preview), or the
// design board's picture when it is newer than both (the layout changed and the real file is still rebuilding).
function formatThumb(dir, f) {
  const thumbs = path.join(dir, ".prism", "studio", "thumbs");
  const real = path.join(thumbs, `${f.name}.png`), board = path.join(thumbs, `${f.name}-board.png`);
  const out = path.join(dir, "out");
  let exp = null;
  if (isDir(out)) {
    const files = fs.readdirSync(out);
    const sheet = files.filter(x => x.endsWith("-preview.png") && x.includes(`-${f.name}`)).sort().pop();
    if (sheet) exp = path.join(out, sheet);
    else if (isDir(path.join(out, f.name))) { const d = path.join(out, f.name), fs_ = fs.readdirSync(d).sort(); const pv = fs_.find(x => /-preview\.png$/i.test(x) && !/dark/i.test(x)) || fs_.find(x => /\.png$/i.test(x) && !/dark|preview/i.test(x)); if (pv) exp = path.join(d, pv); }
  }
  const reals = [real, exp].filter(p => p && fs.existsSync(p)).sort((a, b) => mtime(b) - mtime(a));
  const best = reals[0] || null;
  if (fs.existsSync(board) && (!best || mtime(board) > mtime(best) + 1000)) return { file: board, kind: "board" };
  return best ? { file: best, kind: "real" } : null;
}
// The format a piece is known by: its page format first, then a deck, then the rest.
const PRIMARY = n => /^(sheet|one-?pager|case-study)/.test(n) ? 0 : /^brochure/.test(n) ? 1 : /^5x7/.test(n) ? 2 : /^deck/.test(n) ? 3 : /^(social|carousel|story)/.test(n) ? 4 : /email/.test(n) ? 5 : 6;
function thumbOf(dir, formats) {
  const pick = (d, test) => { if (!isDir(d)) return null; const f = fs.readdirSync(d).filter(test).sort()[0]; return f ? path.join(d, f) : null; };
  const out = path.join(dir, "out");
  for (const f of [...(formats || formatsOf(dir))].filter(x => x.kind !== "motion").sort((a, b) => PRIMARY(a.name) - PRIMARY(b.name))) {
    const t = formatThumb(dir, f);
    if (t) return path.relative(dir, t.file).split(path.sep).join("/");
  }
  let t = pick(out, f => f.endsWith("-preview.png"));
  if (!t && isDir(out)) for (const sub of fs.readdirSync(out).sort()) {
    const d = path.join(out, sub);
    t = pick(d, f => /-preview\.png$/i.test(f) && !/dark/i.test(f)) || pick(d, f => /\.png$/i.test(f) && !/dark|preview/i.test(f));
    if (t) break;
  }
  if (!t) t = pick(out, f => /\.png$/i.test(f));
  if (!t) t = pick(path.join(dir, "images"), f => /\.(jpe?g|png|webp)$/i.test(f));
  return t ? path.relative(dir, t).split(path.sep).join("/") : null;
}

const STAGES = ["new", "draft", "approved", "design", "exported"];
const STAGE_LABEL = { new: "New", draft: "In proof", approved: "Approved", design: "In design", exported: "Exported" };

// ---- sign-off ---------------------------------------------------------------------------------------------------------------
// Prism marks content.md approved and bumps its version for every revision after that (a chat request, a design-mode
// retype, a fix), adding a line to its changes: list. Studio keeps who signed off which version, and when, in
// <piece>/.prism/studio-approvals.json, so a version newer than the last sign-off reads as not approved yet, whoever
// made the change, until someone approves it again.
const approvalsFile = dir => path.join(dir, ".prism", "studio-approvals.json");
function approvals(dir) { try { const a = JSON.parse(read(approvalsFile(dir), "[]")); return Array.isArray(a) ? a.filter(x => x && Number.isFinite(+x.version)) : []; } catch { return []; } }
function addApproval(dir, rec) {
  const list = approvals(dir);
  list.push({ at: new Date().toISOString(), ...rec, version: +rec.version });
  fs.mkdirSync(path.dirname(approvalsFile(dir)), { recursive: true });
  fs.writeFileSync(approvalsFile(dir), JSON.stringify(list, null, 1) + "\n");
  return list;
}
const versionOf = fm => +String((fm && fm.version) || "0").replace(/^v/i, "") || 0;
// A fingerprint of the words themselves: the body and the front matter, less the lines Prism and Studio change for
// bookkeeping (version, status, the changes list). Two versions with the same words have the same fingerprint, so a
// restore or an undo that brings back signed-off words reads as approved, and a reused version number with other
// words does not.
function wordsHash(content) {
  const src = String(content || "").replace(/\r\n/g, "\n");
  const m = /^\uFEFF?---\n([\s\S]*?)\n---[ \t]*\n?/.exec(src);
  let fm = m ? m[1] : "";
  fm = fm.replace(/^(changes|exports):[ \t]*\n(?:[ \t]+-.*(?:\n|$))*/gm, "").split("\n").filter(l => !/^(version|status|changes|exports):/.test(l)).join("\n");
  const body = (m ? src.slice(m[0].length) : src).replace(/[ \t]+$/gm, "").trim();
  return crypto.createHash("sha256").update(fm.trim() + "\n---\n" + body).digest("hex").slice(0, 16);
}
// Words approved before Studio kept sign-offs count as signed off at the version they had when Studio first saw them.
function ensureBaseline(dir) {
  if (fs.existsSync(approvalsFile(dir))) return false;
  const f = path.join(dir, "content.md"), c = read(f);
  if (!c) return false;
  const { data } = frontMatter(c);
  if (String(data.status).toLowerCase() !== "approved") return false;
  addApproval(dir, { version: versionOf(data), hash: wordsHash(c), by: "You", via: "Prism", at: new Date(mtime(f) || Date.now()).toISOString(), baseline: true });
  return true;
}
// The lines of content.md's changes: list, as { v, how, text }.
function changeLines(content) {
  const fm = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(String(content || ""));
  const block = fm ? (/^changes:[ \t]*\r?\n((?:[ \t]+-.*(?:\r?\n|$))*)/m.exec(fm[1] + "\n") || [, ""])[1] : "";
  return block.split(/\r?\n/).map(l => l.replace(/^\s+-\s*/, "").trim()).filter(Boolean).map(l => {
    let t = l;
    if (/^"/.test(t)) { try { t = JSON.parse(t); } catch { t = t.replace(/^"|"$/g, ""); } } else t = t.replace(/^'|'$/g, "");
    const m = /^v(\d+)\s*·\s*(?:([\w-]+)(?:\s*\(([^)]*)\))?:\s*)?(.*)$/.exec(t);
    return m ? { v: +m[1], how: (m[2] || "").toLowerCase(), who: m[3] || null, text: m[4].trim() } : { v: 0, how: "", who: null, text: t };
  });
}
function signoff(dir, content, fm) {
  const approved = String(fm.status).toLowerCase() === "approved";
  if (!approved) return { approvedVersion: null, needsSignoff: false, sinceApproval: [], lastApproval: null };
  const list = approvals(dir), last = list[list.length - 1] || null, version = versionOf(fm);
  const approvedVersion = last ? last.version : version;
  // With a fingerprint, the words decide: anything other than the signed-off words needs approval. Older records
  // without one fall back to the version number.
  const needsSignoff = last && last.hash ? wordsHash(content) !== last.hash : version > approvedVersion;
  let since = needsSignoff ? changeLines(content).filter(c => c.v > approvedVersion) : [];
  if (needsSignoff && !since.length) since = [{ v: version, how: "", who: null, text: "the words differ from the approved version" }];
  return { approvedVersion, needsSignoff, lastApproval: last, sinceApproval: since };
}

function summary(ws, slug, org) {
  const dir = path.join(ws, slug);
  const content = read(path.join(dir, "content.md"));
  const { data: fm, body } = frontMatter(content || "");
  const formats = formatsOf(dir);
  const state = readState(dir);
  const brief = (() => { try { return JSON.parse(read(path.join(dir, ".prism", "studio-brief.json"), "null")); } catch { return null; } })();
  const version = +String(fm.version || "0").replace(/^v/i, "") || 0;
  const checks = content ? (content.match(/<!--\s*CHECK:/g) || []).length : 0;
  const exports = (state && state.exports) || {};
  for (const f of formats) {
    const rec = exports[f.name];
    f.board = boardStatus(dir, f);
    { const t = formatThumb(dir, f); f.thumb = t ? { rel: path.relative(dir, t.file).split(path.sep).join("/"), kind: t.kind, at: Math.round(mtime(t.file)) } : null; }
    f.exported = rec ? { version: rec.content_version, at: rec.at, current: rec.content_version === version && rec.format_sha === f.hash.slice(0, 16) } : null;
  }
  // One status for every piece. A quick piece (formats and no proofed words) is in design until its files are built.
  const built = formats.filter(f => f.kind && f.kind !== "motion");
  const allBuilt = built.length > 0 && built.every(f => f.exported && f.exported.current);
  let stage;
  if (!content && !formats.length) stage = "new";
  else if (!content) stage = allBuilt ? "exported" : "design";
  else if (String(fm.status).toLowerCase() !== "approved") stage = "draft";
  else if (!formats.length) stage = "approved";
  else stage = allBuilt ? "exported" : "design";
  const firstHeading = (/^#{1,2}\s+(.+)$/m.exec(body) || [])[1];
  // The piece's own name stays put when its headline changes: a name given in Studio, else the working title it started
  // with, else the headline.
  const title = (brief && brief.name) || (brief && !brief.titleAuto && brief.title) || plain(fm.title) || (brief && brief.title) || plain(formats.length ? frontMatter(read(path.join(dir, formats[0].file), "")).data.title : "") || plain(firstHeading) || slug;
  const updated = Math.max(mtime(dir), mtime(path.join(dir, "content.md")), mtime(path.join(dir, "log.md")), mtime(path.join(dir, "out")), ...formats.map(f => f.mtime));
  const so = signoff(dir, content, fm);
  if (so.needsSignoff && stage === "exported") { stage = "design"; }
  return {
    slug, title, headline: plain(fm.title) || null, subtitle: plain(fm.subtitle) || null, brand: fm.brand || (brief && brief.brand) || null,
    status: fm.status || null, version, figures: fm.figures || null, package: fm.package || null,
    ...so,
    exportedUnapproved: so.needsSignoff && built.some(f => f.exported && f.exported.version >= version),
    exportsWanted: Array.isArray(fm.exports) ? fm.exports : (brief && brief.outputs) || [],
    stage, stageLabel: STAGE_LABEL[stage], checks, quick: !content && formats.length > 0,
    formats: formats.map(({ hash, ...f }) => f),
    canvas: state && state.canvas && state.canvas.url ? state.canvas.url : null,
    session: state ? state.session : "none",
    thumb: thumbOf(dir, formats), updated,
    pinned: org.pinned.includes(slug), archived: org.archived.includes(slug),
    collections: org.collections.filter(c => c.pieces.includes(slug)).map(c => c.id),
  };
}

function listPieces(ws) {
  const org = readOrg(ws);
  if (!isDir(ws)) return { pieces: [], org };
  const pieces = fs.readdirSync(ws).filter(d => !d.startsWith(".") && !SKIP_DIRS.has(d) && isPiece(path.join(ws, d))).map(slug => summary(ws, slug, org));
  pieces.sort((a, b) => b.updated - a.updated);
  return { pieces, org };
}

// Every file in a piece for the Files tab, with Prism's own bookkeeping folded away.
function walk(dir, rel = "", out = [], depth = 0) {
  if (depth > 6 || out.length > 2000) return out;
  let entries = [];
  try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name))) {
    if (e.name === ".DS_Store" || e.name === "node_modules") continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { out.push({ rel: r, dir: true, depth }); if (!(depth === 0 && e.name === ".prism")) walk(dir, r, out, depth + 1); }
    else { const st = fs.statSync(path.join(dir, r)); out.push({ rel: r, dir: false, depth, size: st.size, mtime: st.mtimeMs }); }
  }
  return out;
}

function pieceDetail(ws, slug) {
  const dir = resolvePiece(ws, slug);
  const org = readOrg(ws);
  const s = summary(ws, slug, org);
  const state = readState(dir) || {};
  const formats = formatsOf(dir).map(f => {
    const base = s.formats.find(x => x.name === f.name) || {};
    return { ...base, outputs: outputsFor(dir, slug, f, state, s.version) };
  });
  const chat = read(path.join(dir, ".prism", "studio-chat.jsonl"), "").split("\n").filter(Boolean).slice(-400).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return {
    ...s, dir, formats,
    content: read(path.join(dir, "content.md")), claims: read(path.join(dir, "claims.md")), log: read(path.join(dir, "log.md")),
    images: read(path.join(dir, "images.md")), approvals: approvals(dir),
    sources: isDir(path.join(dir, "source")) ? fs.readdirSync(path.join(dir, "source")).filter(f => !f.startsWith(".")).sort() : [],
    files: walk(dir), state, chat,
    claude: (() => { try { return JSON.parse(read(path.join(dir, ".prism", "studio-claude.json"), "null")); } catch { return null; } })(),
    brief: (() => { try { return JSON.parse(read(path.join(dir, ".prism", "studio-brief.json"), "null")); } catch { return null; } })(),
  };
}

// A slug must name a folder directly inside the workspace: never a path that climbs out of it.
function resolvePiece(ws, slug) {
  if (!slug || /[\\/]/.test(slug) || slug.startsWith(".")) throw new Error("not a piece: " + slug);
  const dir = path.join(ws, slug);
  if (!isPiece(dir)) throw new Error("no piece called " + slug + " in this workspace");
  return dir;
}
// A path inside the workspace (for opening files, images, boards), refused when it points anywhere else.
function inside(root, p) {
  const abs = path.resolve(root, p), rel = path.relative(path.resolve(root), abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("outside the workspace: " + p);
  return abs;
}

function uniqueSlug(ws, base) {
  let slug = kebab(base).slice(0, 48).replace(/-$/, "") || "piece", n = 2;
  const taken = s => exists(path.join(ws, s));
  if (!taken(slug)) return slug;
  while (taken(`${slug}-${n}`)) n++;
  return `${slug}-${n}`;
}

const today = () => new Date().toISOString().slice(0, 10);

function copyInto(destDir, files) {
  fs.mkdirSync(destDir, { recursive: true });
  const copied = [];
  for (const f of files || []) {
    if (!f || !exists(f)) continue;
    let name = path.basename(f), n = 2;
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    while (exists(path.join(destDir, name))) name = `${stem}-${n++}${ext}`;
    if (isDir(f)) fs.cpSync(f, path.join(destDir, name), { recursive: true }); else fs.copyFileSync(f, path.join(destDir, name));
    copied.push(name);
  }
  return copied;
}

// A new piece: the folder Prism expects (source/, formats/, out/), the material saved unchanged into source/, a log entry
// and Studio's brief, which becomes the first message to Claude.
function createPiece(ws, opts = {}) {
  const title = String(opts.title || "").trim() || "Untitled piece";
  const titleAuto = !String(opts.title || "").trim() || !!opts.titleAuto;
  const slug = uniqueSlug(ws, opts.slug || title);
  const dir = path.join(ws, slug);
  for (const d of ["source", "formats", "out", ".prism"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const sources = copyInto(path.join(dir, "source"), opts.files);
  if (opts.notes && String(opts.notes).trim()) {
    let n = 1;
    while (exists(path.join(dir, "source", `pasted-${n}.md`))) n++;
    fs.writeFileSync(path.join(dir, "source", `pasted-${n}.md`), String(opts.notes).trim() + "\n");
    sources.push(`pasted-${n}.md`);
  }
  const brief = {
    title, titleAuto: titleAuto || undefined, slug, created: new Date().toISOString(), mode: opts.mode === "quick" ? "quick" : "full",
    pieceType: opts.pieceType || null, outputs: Array.isArray(opts.outputs) ? opts.outputs : [], audience: opts.audience || null,
    brand: opts.brand || null, figures: opts.figures || null, notes: opts.request || null, sources,
  };
  fs.writeFileSync(path.join(dir, ".prism", "studio-brief.json"), JSON.stringify(brief, null, 1) + "\n");
  const lines = [`# ${title}`, "", `## ${today()} · started in Prism Studio`, "", `- Mode: ${brief.mode === "quick" ? "quick" : "full process (draft, proof, produce)"}`];
  if (brief.pieceType) lines.push(`- Piece: ${brief.pieceType}`);
  if (brief.outputs.length) lines.push(`- Outputs: ${brief.outputs.join(", ")}`);
  if (brief.audience) lines.push(`- Audience: ${brief.audience}`);
  if (brief.brand) lines.push(`- Brand: ${brief.brand}`);
  if (sources.length) lines.push(`- Inputs: ${sources.map(s => "source/" + s).join(", ")}`);
  if (brief.notes) lines.push(`- Request: ${brief.notes}`);
  fs.writeFileSync(path.join(dir, "log.md"), lines.join("\n") + "\n");
  if (opts.collection) updateOrg(ws, { type: "collection.add", id: opts.collection, slug });
  return slug;
}

// The first message for Claude (or the prompt copied for Cowork), written the way a person would ask Prism.
function briefPrompt(brief) {
  const outs = (brief.outputs || []).join(", ");
  const what = brief.pieceType || "a piece";
  const lead = brief.mode === "quick"
    ? `Quick ${outs || "one sheet"} from the material in ${brief.slug}/source/.`
    : `Draft this into ${/^[aeiou]/i.test(what) ? "an" : "a"} ${what}${outs ? `. I want: ${outs}` : ""}.`;
  const lines = [lead, `Use the piece folder ${brief.slug}/ in this workspace (already set up: the material is in ${brief.slug}/source/: ${(brief.sources || []).join(", ") || "nothing yet"}).`];
  if (brief.title) lines.push(`Working title: ${brief.title}.`);
  if (brief.audience) lines.push(`Audience: ${brief.audience}.`);
  if (brief.brand) lines.push(`Brand: ${brief.brand}.`);
  if (brief.figures) lines.push(`Figures: ${brief.figures}.`);
  if (brief.notes) lines.push(brief.notes);
  return lines.join("\n");
}

function addFiles(ws, slug, files, sub = "source") {
  const dir = resolvePiece(ws, slug);
  if (!["source", "images", "formats"].includes(sub)) throw new Error("files go into source/, images/ or formats/");
  return copyInto(path.join(dir, sub), files);
}

// Where a path sits: the workspace that holds it and the piece, if any.
function locate(p) {
  let d = path.resolve(p);
  if (!isDir(d)) d = path.dirname(d);
  for (let i = 0; i < 8 && d !== path.dirname(d); i++, d = path.dirname(d)) {
    if (isWorkspace(d)) {
      const rel = path.relative(d, path.resolve(p)).split(path.sep);
      const slug = rel[0] && !rel[0].startsWith(".") && rel[0] !== "" && isPiece(path.join(d, rel[0])) ? rel[0] : null;
      return { workspace: d, slug };
    }
    if (isPiece(d) && !isPiece(path.dirname(d))) {
      const parent = path.dirname(d);
      return { workspace: parent, slug: path.basename(d), inferred: true };
    }
  }
  return null;
}

// Bring a file or folder from elsewhere into the workspace as a piece: a piece folder is copied whole; content.md starts a
// piece around it; a format file (front matter with layout, doctype or a format name) becomes a quick-mode piece; anything
// else becomes the source material of a new piece.
function importPath(ws, p) {
  const src = path.resolve(p);
  const where = locate(src);
  if (where && path.resolve(where.workspace) === path.resolve(ws) && where.slug) return { slug: where.slug, how: "opened" };
  if (isDir(src)) {
    if (isPiece(src)) { const slug = uniqueSlug(ws, path.basename(src)); fs.cpSync(src, path.join(ws, slug), { recursive: true }); return { slug, how: "copied" }; }
    const slug = createPiece(ws, { title: path.basename(src), files: [src] });
    return { slug, how: "material" };
  }
  const text = TEXT_EXT.has(path.extname(src).toLowerCase()) ? read(src, "") : "";
  const fm = frontMatter(text).data, base = path.basename(src, path.extname(src));
  if (path.basename(src) === "content.md") {
    const slug = uniqueSlug(ws, plain(fm.title) || path.basename(path.dirname(src)));
    const dir = path.join(ws, slug);
    for (const d of ["source", "formats", "out"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.copyFileSync(src, path.join(dir, "content.md"));
    const claims = path.join(path.dirname(src), "claims.md");
    if (exists(claims)) fs.copyFileSync(claims, path.join(dir, "claims.md"));
    return { slug, how: "content" };
  }
  if (path.extname(src) === ".md" && (fm.layout || fm.doctype || formatKind(base, fm))) {
    const name = formatKind(base, fm) ? base : (fm.layout === "web" ? "web" : fm.layout === "brochure" ? "brochure" : fm.layout === "5x7" ? "5x7" : "sheet");
    const slug = uniqueSlug(ws, plain(fm.title) || base);
    const dir = path.join(ws, slug);
    for (const d of ["source", "formats", "out"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.copyFileSync(src, path.join(dir, "formats", name + ".md"));
    const imgs = path.join(path.dirname(src), "images");
    if (isDir(imgs)) fs.cpSync(imgs, path.join(dir, "formats", "images"), { recursive: true });
    return { slug, how: "format" };
  }
  const slug = createPiece(ws, { title: base.replace(/[-_]+/g, " "), files: [src] });
  return { slug, how: "material" };
}

// ---- search -------------------------------------------------------------------------------------------------------------
function search(ws, query, limit = 60) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return { pieces: [], files: [], text: [] };
  const loose = s => s.toLowerCase().replace(/[-_.\s]+/g, " ");
  const qn = loose(q);
  const { pieces } = listPieces(ws);
  const res = { pieces: [], files: [], text: [] };
  for (const p of pieces) {
    if ([p.title, p.slug, p.subtitle, p.brand].some(v => v && v.toLowerCase().includes(q))) res.pieces.push({ slug: p.slug, title: p.title, stage: p.stageLabel });
    const dir = path.join(ws, p.slug);
    for (const f of walk(dir)) {
      if (f.dir || f.rel.startsWith(".prism/") || f.rel.startsWith("Exports/")) continue;
      if (loose(path.basename(f.rel)).includes(qn) && res.files.length < limit) res.files.push({ slug: p.slug, title: p.title, rel: f.rel });
      if (TEXT_EXT.has(path.extname(f.rel)) && f.size < 400000 && res.text.length < limit) {
        const text = read(path.join(dir, f.rel), "");
        const i = text.toLowerCase().indexOf(q);
        if (i >= 0) {
          const line = text.slice(0, i).split("\n").length;
          const start = Math.max(0, i - 50), snippet = text.slice(start, i + q.length + 70).replace(/\s+/g, " ");
          res.text.push({ slug: p.slug, title: p.title, rel: f.rel, line, snippet: (start ? "…" : "") + snippet + "…" });
        }
      }
    }
  }
  return res;
}

// Prism folders on this computer: workspaces (a .prism-kit or Studio's file) and loose pieces (content.md with formats/ or
// claims.md), looked for a few levels under the usual places, never inside system or package folders.
function findPrismFolders(roots, { maxDepth = 4, limit = 60, deadline = Date.now() + 6000 } = {}) {
  const found = { workspaces: [], pieces: [] }, seen = new Set();
  const skip = /^(node_modules|Library|AppData|Applications|Program Files.*|Windows|\.Trash|\..+|dist|build|vendor|venv|__pycache__)$/;
  const queue = roots.filter(isDir).map(r => [path.resolve(r), 0]);
  while (queue.length && Date.now() < deadline && found.workspaces.length + found.pieces.length < limit) {
    const [d, depth] = queue.shift();
    if (seen.has(d)) continue;
    seen.add(d);
    if (isWorkspace(d)) { found.workspaces.push({ path: d, name: path.basename(d), pieces: listPieces(d).pieces.length }); continue; }
    if (exists(path.join(d, "content.md")) && (isDir(path.join(d, "formats")) || exists(path.join(d, "claims.md")))) {
      found.pieces.push({ path: d, name: path.basename(d), title: plain(frontMatter(read(path.join(d, "content.md"), "")).data.title) || path.basename(d) });
      continue;
    }
    if (depth >= maxDepth) continue;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) if (e.isDirectory() && !skip.test(e.name)) queue.push([path.join(d, e.name), depth + 1]);
  }
  return found;
}

// A copy of a piece as a new piece beside it: same words, formats and files, its own conversation and no canvas link.
function duplicatePiece(ws, slug) {
  const from = resolvePiece(ws, slug);
  const to = uniqueSlug(ws, `${slug}-copy`);
  fs.cpSync(from, path.join(ws, to), { recursive: true, filter: src => !/[\\/]\.prism[\\/](studio[\\/](history|turns)|studio-chat\.jsonl|studio-claude\.json)/.test(src) });
  const dir = path.join(ws, to);
  const c = path.join(dir, "content.md"), b = path.join(dir, ".prism", "studio-brief.json");
  if (exists(c)) fs.writeFileSync(c, read(c).replace(/^title:\s*(.*)$/m, (m, t) => `title: ${t.replace(/["']?$/, "")} (copy)${/["']$/.test(t) ? t.slice(-1) : ""}`));
  if (exists(b)) { try { const j = JSON.parse(read(b)); j.title = `${j.title} (copy)`; fs.writeFileSync(b, JSON.stringify(j, null, 1)); } catch { /* keep */ } }
  const st = path.join(dir, ".prism", "state.json");
  if (exists(st)) { try { const j = JSON.parse(read(st)); j.canvas = null; j.session = "none"; j.coop = null; fs.writeFileSync(st, JSON.stringify(j, null, 1)); } catch { /* keep */ } }
  return to;
}

// A name for the piece in Studio, kept apart from its headline (which is part of the approved words).
function renamePiece(ws, slug, name) {
  const dir = resolvePiece(ws, slug);
  const f = path.join(dir, ".prism", "studio-brief.json");
  let b = {};
  try { b = JSON.parse(read(f, "{}")) || {}; } catch { b = {}; }
  b.name = String(name || "").trim().slice(0, 120) || undefined;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(b, null, 1) + "\n");
  return b.name || null;
}

function createWorkspace(dir) {
  fs.mkdirSync(path.join(dir, ".prism"), { recursive: true });
  if (!exists(orgFile(dir))) writeOrg(dir, { collections: [], pinned: [], archived: [] });
  return dir;
}

module.exports = {
  frontMatter, formatKind, formatLabel, kebab, isPiece, isWorkspace, readOrg, updateOrg, listPieces, summary, pieceDetail,
  resolvePiece, inside, createPiece, briefPrompt, addFiles, locate, importPath, search, findPrismFolders, createWorkspace,
  uniqueSlug, boardStatus, duplicatePiece, formatDescribe, renamePiece, STAGES, STAGE_LABEL,
  approvals, addApproval, ensureBaseline, changeLines, versionOf, wordsHash,
};

// Versions of a piece's words and layouts. Before every change Studio makes (a design edit, a Claude turn, a restore) it
// keeps a copy of the piece's text files in <piece>/.prism/studio/history/<id>/, so any change can be looked at and undone.
const fs = require("fs"), path = require("path");

const MAX = 60;
const histDir = dir => path.join(dir, ".prism", "studio", "history");
const read = f => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

// The files a version holds: the words, the claims, the image notes and every format file.
function tracked(dir) {
  const files = ["content.md", "claims.md", "images.md"].filter(f => fs.existsSync(path.join(dir, f)));
  const fdir = path.join(dir, "formats");
  if (fs.existsSync(fdir)) for (const f of fs.readdirSync(fdir).sort()) if (f.endsWith(".md")) files.push(`formats/${f}`);
  return files;
}

let seq = 0;
function snapshot(dir, label, kind = "edit") {
  const at = new Date();
  const id = at.toISOString().replace(/[-:.TZ]/g, "").slice(0, 17) + String(++seq % 100).padStart(2, "0");
  const to = path.join(histDir(dir), id);
  const files = tracked(dir);
  // The version's own folder first: a piece with nothing drafted yet (only its material) still gets a version, the one
  // to go back to from its first draft, and holds no files.
  fs.mkdirSync(to, { recursive: true });
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(dir, f), path.join(to, f)); }
  const version = +(/^version:\s*v?(\d+)/m.exec(read(path.join(dir, "content.md")) || "") || [])[1] || null;
  fs.writeFileSync(path.join(to, "meta.json"), JSON.stringify({ id, label, kind, at: at.toISOString(), files, version }, null, 1));
  prune(dir);
  return id;
}

// Automatic versions beyond the newest MAX go; versions someone named are kept.
function prune(dir) {
  const auto = ids_(dir).filter(id => { const m = meta(dir, id); return !m || m.kind !== "named"; });
  for (const id of auto.slice(MAX)) fs.rmSync(path.join(histDir(dir), id), { recursive: true, force: true });
}
const ids_ = dir => { try { return fs.readdirSync(histDir(dir)).filter(d => /^\d+$/.test(d)).sort().reverse(); } catch { return []; } };

function meta(dir, id) { try { return JSON.parse(read(path.join(histDir(dir), id, "meta.json"))); } catch { return null; } }

function list(dir) { return ids_(dir).map(id => meta(dir, id)).filter(Boolean); }

// What changed between a version and the files now, in words a person reads.
function changes(dir, id) {
  const m = meta(dir, id);
  if (!m) return null;
  const now = tracked(dir);
  const out = [];
  const title = t => ((/^title:\s*(.*)$/m.exec(t || "") || [])[1] || "").replace(/[*_]/g, "").replace(/^["']|["']$/g, "").trim();
  for (const f of [...new Set([...m.files, ...now])]) {
    const before = read(path.join(histDir(dir), id, f)), after = read(path.join(dir, f));
    if (before === after) continue;
    const item = { file: f, kind: f === "content.md" ? "words" : f === "claims.md" ? "claims" : f.startsWith("formats/") ? "format" : "other" };
    if (before == null) item.added = true;
    else if (after == null) item.removed = true;
    else {
      if (title(before) !== title(after)) item.title = { was: title(before), now: title(after) };
      const para = t => t.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
      const a = new Set(para(before)), b = para(after);
      item.paragraphs = b.filter(p => !a.has(p)).length || (para(before).length !== b.length ? 1 : 0);
    }
    out.push(item);
  }
  return { id, label: m.label, at: m.at, changed: out };
}

// Put a version back. The files as they are now are kept first, so a restore can itself be undone.
function restore(dir, id, label) {
  const m = meta(dir, id);
  if (!m) throw new Error("That version is no longer kept.");
  const keep = snapshot(dir, label || `Before going back to: ${m.label}`, "restore");
  for (const f of m.files) {
    const from = path.join(histDir(dir), id, f);
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(from, path.join(dir, f));
  }
  // Format files made after this version are set aside in the safety copy, not left to disagree with the words.
  for (const f of tracked(dir)) if (f.startsWith("formats/") && !m.files.includes(f)) fs.rmSync(path.join(dir, f));
  return { restored: m.files, keep };
}

// One file as a version kept it (for comparing a version with the words now).
function readAt(dir, id, file) {
  const m = meta(dir, id);
  if (!m || !m.files.includes(file)) return null;
  return { label: m.label, at: m.at, version: m.version || null, text: read(path.join(histDir(dir), id, file)), now: read(path.join(dir, file)) };
}

module.exports = { snapshot, list, changes, restore, tracked, histDir, read: readAt };

// Comments on a piece: threads pinned to a paragraph of the words or a block of a layout, kept in the piece folder
// (<piece>/.prism/studio-comments.json) so they travel with it, to a shared or synced drive included. A thread finds its
// place again by the text it was left on (its anchor), so it survives edits that move the paragraph or block.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const file = dir => path.join(dir, ".prism", "studio-comments.json");
const clean = (t, max = 4000) => String(t == null ? "" : t).replace(/\r\n/g, "\n").trim().slice(0, max);

// The threads. A file that can't be read is set aside (studio-comments.unreadable-<time>.json) rather than written
// over, so one bad save never costs every thread.
function list(dir, { strict = false } = {}) {
  let text;
  try { text = fs.readFileSync(file(dir), "utf8"); } catch { return []; }
  try { const a = JSON.parse(text); return Array.isArray(a) ? a.filter(c => c && c.id && c.target) : []; }
  catch {
    if (!strict) return [];
    fs.renameSync(file(dir), file(dir).replace(/\.json$/, `.unreadable-${Date.now()}.json`));
    return [];
  }
}
function save(dir, items) {
  fs.mkdirSync(path.dirname(file(dir)), { recursive: true });
  const tmp = file(dir) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(items, null, 1) + "\n");
  fs.renameSync(tmp, file(dir));
  return items;
}
function target(t = {}) {
  const kind = t.kind === "layout" ? "layout" : "words";
  const out = { kind, anchor: clean(t.anchor, 160) };
  if (kind === "layout") { out.format = clean(t.format, 80); out.block = clean(t.block, 40); out.label = clean(t.label, 80); }
  if (!out.anchor && !out.block) throw new Error("A comment needs something to be pinned to.");
  return out;
}
function add(dir, { target: t, text, author }) {
  const body = clean(text);
  if (!body) throw new Error("Write a comment first.");
  const c = { id: crypto.randomUUID().slice(0, 8), target: target(t), author: clean(author, 60) || "You", at: new Date().toISOString(), text: body, replies: [], resolved: false };
  save(dir, [...list(dir, { strict: true }), c]);
  return c;
}
function update(dir, id, fn) {
  const items = list(dir, { strict: true }), c = items.find(x => x.id === id);
  if (!c) throw new Error("That comment is gone.");
  fn(c);
  save(dir, items);
  return c;
}
function reply(dir, id, { text, author }) {
  const body = clean(text);
  if (!body) throw new Error("Write a reply first.");
  return update(dir, id, c => { c.replies = [...(c.replies || []), { author: clean(author, 60) || "You", at: new Date().toISOString(), text: body }]; });
}
function resolve(dir, id, resolved = true, author) {
  return update(dir, id, c => { c.resolved = !!resolved; c.resolvedBy = resolved ? clean(author, 60) || "You" : undefined; c.resolvedAt = resolved ? new Date().toISOString() : undefined; });
}
function remove(dir, id) { save(dir, list(dir, { strict: true }).filter(c => c.id !== id)); return true; }

module.exports = { list, add, reply, resolve, remove };

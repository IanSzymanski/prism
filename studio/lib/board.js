// Design-mode boards on disk. A board is a Claude Design component (<x-dc>, a <helmet> with its style, then the
// data-wire-root element the kit's wire-diff reads). Studio shows the style and the root, lets the person edit the root,
// and splices the edited root back into the original file so the wrapper stays exactly as the kit wrote it.
const fs = require("fs"), path = require("path");
const W = require("./workspace");

const boardPath = (dir, name) => path.join(dir, "wire", name, `${name}.dc.html`);

function rootRange(html) {
  const start = html.indexOf("<div data-wire-root");
  const close = html.lastIndexOf("</x-dc>");
  const end = close > 0 ? html.lastIndexOf("</div>", close) : -1;
  return start >= 0 && end > start ? [start, end + "</div>".length] : null;
}

function load(ws, slug, name) {
  const dir = W.resolvePiece(ws, slug);
  const file = boardPath(dir, name);
  if (!fs.existsSync(file)) return { name, exists: false };
  const html = fs.readFileSync(file, "utf8");
  const range = rootRange(html);
  if (!range) throw new Error(`The board for ${name} has no wireframe root; rebuild it.`);
  const style = (/<helmet>\s*<style>([\s\S]*?)<\/style>/.exec(html) || [, ""])[1];
  const props = /data-props='([^']*)'/.exec(html);
  let width = 816, height = 1056;
  try { const p = JSON.parse(props[1]).$preview; width = p.width; height = p.height; } catch { /* default size */ }
  const text = fs.readFileSync(path.join(dir, "formats", `${name}.md`), "utf8");
  const status = W.boardStatus(dir, { name, hash: require("crypto").createHash("sha256").update(text).digest("hex") });
  return { name, exists: true, style, root: html.slice(range[0], range[1]), width, height, status };
}

// The edited root goes back into the kit's file text; the result is saved apart from the board, for wire-diff to compare.
function splice(html, newRoot) {
  const range = rootRange(html);
  if (!range) throw new Error("the original board has no wireframe root");
  const root = String(newRoot || "").trim();
  if (!/^<div\b[^>]*\bdata-wire-root\b/.test(root) || !root.endsWith("</div>")) throw new Error("the edited board lost its wireframe root");
  return html.slice(0, range[0]) + root + html.slice(range[1]);
}

function saveEdited(ws, slug, name, newRoot) {
  const dir = W.resolvePiece(ws, slug);
  const original = fs.readFileSync(boardPath(dir, name), "utf8");
  const out = path.join(dir, ".prism", "studio", `edited-${name}.dc.html`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, splice(original, newRoot));
  return out;
}

module.exports = { load, splice, saveEdited, rootRange, boardPath };

// Wording typed on a design-mode board, written back into the Markdown. The board shows plain text; the files hold
// Markdown (emphasis, links, list markers, block fences). An edit is found by the words around it, mapped onto the
// Markdown, and applied to the format file, to content.md (the approved words) and to every other format carrying the
// same words, so the piece stays one source. Edits that touch a number are left for Prism, whose number check owns them.

// Plain text of a Markdown string, with the Markdown index of every plain character.
function project(md) {
  const text = [], map = [];
  const lines = md.split("\n");
  let pos = 0;
  const push = (ch, i) => {
    if (/\s/.test(ch)) { if (text.length && text[text.length - 1] !== " ") { text.push(" "); map.push(i); } return; }
    text.push(ch); map.push(i);
  };
  for (const line of lines) {
    const start = pos;
    pos += line.length + 1;
    if (/^\s*:::/.test(line) || /^\s*<!--.*-->\s*$/.test(line) || /^\s*\|?[\s:|-]+\|\s*$/.test(line)) { push(" ", start); continue; }
    let i = 0;
    const lead = /^(\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)+)/.exec(line);
    if (lead) i = lead[0].length;
    while (i < line.length) {
      const rest = line.slice(i);
      let m;
      if ((m = /^!\[([^\]]*)\]\([^)]*\)(\{[^}]*\})?/.exec(rest))) { for (let k = 0; k < m[1].length; k++) push(m[1][k], start + i + 2 + k); i += m[0].length; continue; }
      if ((m = /^\[([^\]]*)\]\([^)]*\)/.exec(rest))) { for (let k = 0; k < m[1].length; k++) push(m[1][k], start + i + 1 + k); i += m[0].length; continue; }
      if ((m = /^\[\]\{[^}]*\}/.exec(rest))) { i += m[0].length; continue; }
      if ((m = /^\{[.#][^}]*\}/.exec(rest))) { i += m[0].length; continue; }
      if ((m = /^<!--[\s\S]*?-->/.exec(rest))) { i += m[0].length; continue; }
      if ((m = /^\\(.)/.exec(rest))) { push(m[1], start + i + 1); i += 2; continue; }
      const ch = line[i];
      if (ch === "|") { push(" ", start + i); i++; continue; }
      if (ch === "*" || ch === "`" || (ch === "_" && !/\w/.test(line[i - 1] || "") ) || (ch === "_" && !/\w/.test(line[i + 1] || ""))) { i++; continue; }
      push(ch, start + i);
      i++;
    }
    push(" ", start + line.length);
  }
  while (text[0] === " ") { text.shift(); map.shift(); }
  while (text[text.length - 1] === " ") { text.pop(); map.pop(); }
  return { text: text.join(""), map };
}

const norm = s => String(s).replace(/\s+/g, " ").trim();

// The changed span between two versions of a block's text: the longest shared start and end, and what lies between.
function span(was, now) {
  was = norm(was); now = norm(now);
  let p = 0;
  while (p < was.length && p < now.length && was[p] === now[p]) p++;
  let s = 0;
  while (s < was.length - p && s < now.length - p && was[was.length - 1 - s] === now[now.length - 1 - s]) s++;
  return { was, now, p, s, oldSpan: was.slice(p, was.length - s), newSpan: now.slice(p, now.length - s) };
}

// Apply one edit to a Markdown string. Returns the new string, or null when the place isn't found exactly once.
// The words around the edit find its place: the widest context first, then narrower or one-sided ones (the same sentence
// may end differently in another file), but always a single match, long enough not to be a coincidence.
const CONTEXTS = [[30, 30], [20, 20], [12, 12], [30, 0], [0, 30], [16, 4], [4, 16], [12, 0], [0, 12]];
function applyTo(md, edit) {
  const { was, p, s, oldSpan, newSpan } = edit;
  const proj = project(md);
  let at = -1;
  for (const [b, a] of CONTEXTS) {
    const before = was.slice(Math.max(0, p - b), p), after = was.slice(was.length - s, was.length - s + a);
    const needle = before + oldSpan + after;
    if (needle.replace(/\s/g, "").length < 10) continue;
    const hits = [];
    for (let i = proj.text.indexOf(needle); i >= 0 && hits.length < 2; i = proj.text.indexOf(needle, i + 1)) hits.push(i);
    if (hits.length === 1) { at = hits[0] + before.length; break; }
  }
  if (at < 0) return null;
  let mdStart, mdEnd;
  if (oldSpan.length) { mdStart = proj.map[at]; mdEnd = proj.map[at + oldSpan.length - 1] + 1; }
  else if (at > 0) { mdStart = mdEnd = proj.map[at - 1] + 1; }
  else { mdStart = mdEnd = proj.map[0]; }
  // A replacement that starts or ends on a space keeps the Markdown's own spacing.
  return md.slice(0, mdStart) + newSpan + md.slice(mdEnd);
}

const hasNumber = s => /\d/.test(s);

// Every file the edit belongs in: { file: newText } for those it applies to, and why it can't apply when it can't.
function plan(files, primary, was, now) {
  const edit = span(was, now);
  if (!edit.oldSpan && !edit.newSpan) return { edit, changes: {}, reason: "no change" };
  if (hasNumber(edit.oldSpan) || hasNumber(edit.newSpan)) return { edit, changes: {}, reason: "number" };
  const changes = {};
  const first = applyTo(files[primary], edit);
  if (first == null) return { edit, changes, reason: "not found" };
  changes[primary] = first;
  for (const [f, text] of Object.entries(files)) {
    if (f === primary || text == null) continue;
    const next = applyTo(text, edit);
    if (next != null) changes[f] = next;
  }
  return { edit, changes, reason: null };
}

module.exports = { project, span, applyTo, plan, hasNumber };

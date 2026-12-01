// Words retyped on the live canvas, carried over to the design-mode board, where the read-back takes them on to the format
// file and the approved words. The canvas shows the page as built (pandoc's typography: curly quotes, en and em dashes,
// ellipses, non-breaking spaces); the board keeps the Markdown's own characters. So the edit is the span that changed
// between the words before and after, found on the board by the words around it with both sides folded to plain
// characters, the way textedit.js places an edit in the Markdown. Pure string functions, with a DOM helper at the end.

const FOLD = { "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'", "“": '"', "”": '"', "„": '"', "″": '"',
  "–": "-", "—": "-", "−": "-", "‐": "-", "‑": "-", "­": "", "​": "", "⁠": "" };

// A string folded to plain characters, with where each folded character came from: start[i] and end[i] in the original.
// Runs of white space become one space; "--" and "---" become "-", as pandoc turns them into dashes; "…" becomes "...".
export function fold(s) {
  s = String(s || "");
  const text = [], start = [], end = [];
  const push = (ch, a, b) => { text.push(ch); start.push(a); end.push(b); };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (/\s| | | /.test(c)) { let j = i; while (j < s.length && /\s| | | /.test(s[j])) j++; if (text.length && text[text.length - 1] === " ") end[end.length - 1] = j; else push(" ", i, j); i = j; continue; }
    if (c === "-" && s[i + 1] === "-") { const j = s[i + 2] === "-" ? i + 3 : i + 2; push("-", i, j); i = j; continue; }
    if (c === "…") { push(".", i, i + 1); push(".", i, i + 1); push(".", i, i + 1); i++; continue; }
    const f = FOLD[c];
    if (f === "") { i++; continue; }
    push(f || c, i, i + 1);
    i++;
  }
  return { text: text.join(""), start, end };
}

const norm = s => String(s || "").replace(/[\s   ]+/g, " ").trim();

// The span that changed between two versions of some words: the longest shared start and end, and what lies between.
export function diff(was, now) {
  was = norm(was); now = norm(now);
  let p = 0;
  while (p < was.length && p < now.length && was[p] === now[p]) p++;
  let s = 0;
  while (s < was.length - p && s < now.length - p && was[was.length - 1 - s] === now[now.length - 1 - s]) s++;
  return { was, now, p, s, oldSpan: was.slice(p, was.length - s), newSpan: now.slice(p, now.length - s) };
}

const CONTEXTS = [[40, 40], [24, 24], [14, 14], [40, 0], [0, 40], [20, 6], [6, 20], [12, 0], [0, 12], [6, 6]];

// Where in `target` (the board's words) the edit from `was` to `now` (the canvas's words) goes: { start, end, text }, the
// range of `target` to replace and what replaces it; or null when the place isn't found exactly once.
export function place(target, was, now) {
  const e = diff(was, now);
  if (!e.oldSpan && !e.newSpan) return null;
  const T = fold(target);
  const at = (hay, needle) => { const a = hay.indexOf(needle); return a < 0 || hay.indexOf(needle, a + 1) >= 0 ? -1 : a; };
  for (const [b, a] of CONTEXTS) {
    const before = e.was.slice(Math.max(0, e.p - b), e.p), after = e.was.slice(e.was.length - e.s, e.was.length - e.s + a);
    const fb = fold(before).text, fbo = fold(before + e.oldSpan).text, needle = fold(before + e.oldSpan + after).text;
    if (needle.replace(/[\s'"-]/g, "").length < Math.min(6, fold(e.was).text.replace(/[\s'"-]/g, "").length)) continue;
    const m = at(T.text, needle);
    if (m < 0) continue;
    const fs = m + fb.length, fe = m + fbo.length;
    let start, end;
    if (fe > fs) { start = T.start[fs]; end = T.end[fe - 1]; }
    else { start = end = fs > 0 ? T.end[fs - 1] : (T.start[0] || 0); }
    // A replacement that starts or ends on a space keeps the board's own spacing around it.
    let text = e.newSpan;
    if (fe > fs && /^\s/.test(target.slice(start, end)) && !/^\s/.test(text)) text = " " + text;
    return { start, end, text };
  }
  return null;
}

// The DOM side: the text nodes of a board block as one string (skipping what Studio or the board draws for itself: tags,
// link chips, photos), with a space between blocks of text, and the edit applied to them. Returns true when it applied.
export function applyToElement(el, was, now, skip = "[data-wire-tag],[data-url],[data-studio-photo],.wurl,.wfl") {
  const doc = el.ownerDocument, nodes = [];
  const walker = doc.createTreeWalker(el, 4);
  let text = "", lastBlock = null;
  for (let n; (n = walker.nextNode());) {
    if (n.parentElement && n.parentElement.closest(skip)) continue;
    const block = n.parentElement && n.parentElement.closest("p,li,div,h1,h2,h3,h4,h5,h6,td,th,figcaption,blockquote");
    if (lastBlock && block !== lastBlock && text && !/\s$/.test(text)) text += " ";
    lastBlock = block;
    nodes.push({ n, at: text.length });
    text += n.data;
  }
  const hit = place(text, was, now);
  if (!hit) return false;
  // The first node the range touches takes the new words; the rest of the range is taken out of the nodes it covers.
  let put = false;
  for (const { n, at } of nodes) {
    const len = n.data.length, a = Math.max(hit.start, at), b = Math.min(hit.end, at + len);
    if (!put && hit.start >= at && hit.start <= at + len) {
      n.data = n.data.slice(0, hit.start - at) + hit.text + n.data.slice(b - at);
      put = true;
    } else if (put && b > a) n.data = n.data.slice(0, a - at) + n.data.slice(b - at);
  }
  return put;
}

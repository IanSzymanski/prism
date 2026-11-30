// A small Markdown renderer for Prism's own files (content.md, claims.md, log.md). Everything is escaped first, so a file
// can never inject markup; reviewer flags (<!-- CHECK: ... -->) show as callouts; images resolve inside the piece.
import { esc, pfile } from "./util.js";

function inline(s, slug) {
  let t = esc(s);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => /^(images|formats\/images)\//.test(src) && slug
    ? `<img alt="${alt}" src="${pfile(slug, src.replace(/&amp;/g, "&"))}" data-fallback="${alt || "Image"}">` : `<span class="chip">${alt || "image"}: ${src}</span>`);
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, txt, href) => `<a data-href="${href}">${txt}</a>`);
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  t = t.replace(/\\ /g, " ");
  t = t.replace(/&lt;!--[\s\S]*?--&gt;/g, "");
  return t;
}

// A paragraph with the reviewer's flags in it (<!-- CHECK: ... --> after the sentence it flags): the sentence is
// highlighted and numbered, and each flag follows the paragraph as a callout.
function flagged(text, slug, counter) {
  const re = /<!--\s*CHECK:\s*([\s\S]*?)-->/g;
  let html = "", last = 0, m;
  const notes = [];
  while ((m = re.exec(text))) {
    const before = text.slice(last, m.index).trimEnd();
    const sm = /^([\s\S]*[.!?]["”’)]?\s+)?([\s\S]*)$/.exec(before);
    const n = ++counter.n;
    html += inline(sm[1] || "", slug) + `<mark class="flagged">${inline(sm[2], slug)}</mark><sup class="fn">${n}</sup> `;
    notes.push(`<span class="flag"><b>Check ${n}</b> ${esc(m[1].trim())}</span>`);
    last = re.lastIndex;
  }
  html += inline(text.slice(last), slug);
  return `<p>${html.trim()}</p>${notes.join("")}`;
}

export function render(md, { slug, front = true } = {}) {
  const src = String(md || "").replace(/\r\n/g, "\n");
  let body = src, fm = "";
  const m = /^---\n([\s\S]*?)\n---[ \t]*\n?/.exec(src);
  if (m) { body = src.slice(m[0].length); fm = m[1]; }
  const out = [];
  if (fm && front) {
    const keys = fm.split("\n").map(l => /^([\w-]+):\s*(.*)$/.exec(l)).filter(Boolean);
    const get = k => (keys.find(x => x[1] === k) || [])[2];
    if (get("title")) out.push(`<h1>${inline(get("title").replace(/^["']|["']$/g, ""), slug)}</h1>`);
    if (get("subtitle")) out.push(`<p class="lede">${inline(get("subtitle").replace(/^["']|["']$/g, ""), slug)}</p>`);
    const chips = keys.filter(([, k, v]) => !["title", "subtitle", "changes"].includes(k) && v && v.length < 80).map(([, k, v]) => `<span class="chip">${esc(k)}: ${esc(v)}</span>`);
    if (chips.length) out.push(`<div class="fm">${chips.join("")}</div>`);
  }
  const lines = body.split("\n");
  const counter = { n: 0 };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const check = /^\s*<!--\s*CHECK:\s*([\s\S]*?)-->\s*$/.exec(line);
    if (check) { out.push(`<span class="flag"><b>Check ${++counter.n}</b> ${esc(check[1].trim())}</span>`); i++; continue; }
    if (/^\s*<!--/.test(line)) { while (i < lines.length && !/-->/.test(lines[i])) i++; i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { const n = Math.min(h[1].length + (front ? 1 : 0), 4); out.push(`<h${n}>${inline(h[2], slug)}</h${n}>`); i++; continue; }
    if (/^\s*$/.test(line)) { i++; continue; }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.replace(/^\||\|\s*$/g, "").split("|").map(c => c.trim());
      const head = cells(rows[0]), rest = rows.slice(/^\|[\s:|-]+\|?\s*$/.test(rows[1] || "") ? 2 : 1);
      const td = c => { const st = /^(VERIFIED|FROM SOURCE|VERIFY|ILLUSTRATIVE)$/.exec(c); return st ? `<td class="claim-${st[1].replace(/ /g, "-")}">${esc(c)}</td>` : `<td>${inline(c, slug)}</td>`; };
      out.push(`<table><thead><tr>${head.map(c => `<th>${inline(c, slug)}</th>`).join("")}</tr></thead><tbody>${rest.map(r => `<tr>${cells(r).map(td).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${q.filter(Boolean).map(x => inline(x, slug)).join("<br>")}</blockquote>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line), items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
      out.push(`<${ordered ? "ol" : "ul"}>${items.map(x => `<li>${inline(x, slug)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\||\s*([-*]|\d+\.)\s|\s*<!--)/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) { out.push(`<p>${inline(lines[i], slug)}</p>`); i++; continue; }
    const joined = para.join(" ");
    out.push(/<!--\s*CHECK:/.test(joined) ? flagged(joined, slug, counter) : `<p>${inline(joined, slug)}</p>`);
  }
  return out.join("\n");
}

// Claude's replies: paragraphs, bold, code and links only.
export function chat(text) {
  return esc(text).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

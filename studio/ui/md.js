// A small Markdown renderer for Prism's own files (content.md, claims.md, log.md). Everything is escaped first, so a file
// can never inject markup; reviewer flags (<!-- CHECK: ... -->) show as highlights and callouts; images resolve inside the
// piece. With `editable`, each paragraph knows its lines in the file (for editing in place) and each flag has actions.
import { esc, pfile, icon } from "./util.js";

function inline(s, slug) {
  let t = esc(s);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)(\{[^}]*\})?/g, (_, alt, src) => /^(images|formats\/images)\//.test(src) && slug
    ? `<img alt="${alt}" src="${pfile(slug, src.replace(/&amp;/g, "&"))}" data-fallback="${alt || "Image"}">` : `<span class="chip">${alt || "Image"}</span>`);
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, txt, href) => `<a data-href="${href}">${txt}</a>`);
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  t = t.replace(/\\ /g, " ");
  t = t.replace(/&lt;!--[\s\S]*?--&gt;/g, "");
  return t;
}

const flagActions = n => `<span class="fa"><button class="btn sm" data-act="flag-keep" data-n="${n}" title="Keep the sentence as written and clear the flag">${icon("check", "sm")}Keep</button><button class="btn sm" data-act="flag-cut" data-n="${n}" title="Remove the flagged sentence">${icon("scissors", "sm")}Cut sentence</button><button class="btn sm" data-act="flag-ask" data-n="${n}" title="Ask Prism to fix it as the note suggests">${icon("sparkle", "sm")}Ask Prism</button></span>`;

// A paragraph with the reviewer's flags in it (<!-- CHECK: ... --> after the sentence it flags): the sentence is
// highlighted and numbered, and each flag follows the paragraph as a callout.
function flagged(text, slug, counter, editable) {
  const re = /<!--\s*CHECK:\s*([\s\S]*?)-->/g;
  let html = "", last = 0, m;
  const notes = [];
  while ((m = re.exec(text))) {
    const before = text.slice(last, m.index).trimEnd();
    const sm = /^([\s\S]*[.!?]["”’)]?\s+)?([\s\S]*)$/.exec(before);
    const n = ++counter.n;
    html += inline(sm[1] || "", slug) + `<mark class="flagged" id="check-${n}">${inline(sm[2], slug)}</mark><sup class="fn">${n}</sup> `;
    notes.push(`<div class="flag" data-check="${n}"><div><b>Check ${n}</b> ${esc(m[1].trim())}</div>${editable ? flagActions(n) : ""}</div>`);
    last = re.lastIndex;
  }
  html += inline(text.slice(last), slug);
  return { p: html.trim(), notes: notes.join("") };
}

export function render(md, { slug, front = true, editable = false } = {}) {
  const src = String(md || "").replace(/\r\n/g, "\n");
  let body = src, fm = "", off = 0;
  const m = /^---\n([\s\S]*?)\n---[ \t]*\n?/.exec(src);
  if (m) { body = src.slice(m[0].length); fm = m[1]; off = m[0].split("\n").length - 1; }
  const out = [];
  if (fm && front) {
    const keys = fm.split("\n").map(l => /^([\w-]+):\s*(.*)$/.exec(l)).filter(Boolean);
    const get = k => (keys.find(x => x[1] === k) || [])[2];
    if (get("title")) out.push(`<h1>${inline(get("title").replace(/^["']|["']$/g, ""), slug)}</h1>`);
    if (get("subtitle")) out.push(`<p class="lede">${inline(get("subtitle").replace(/^["']|["']$/g, ""), slug)}</p>`);
  }
  const lines = body.split("\n");
  const counter = { n: 0 };
  const wrap = (html, a, b) => editable ? `<div class="para" data-lines="${off + a}-${off + b}">${html}<span class="ptools"><button class="btn sm icon pedit" data-act="para-edit" title="Edit this paragraph">${icon("pencil-simple", "sm")}</button><button class="btn sm icon pcom" data-cm="new" title="Comment on this paragraph">${icon("chat-circle", "sm")}</button></span></div>` : html;
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const check = /^\s*<!--\s*CHECK:\s*([\s\S]*?)-->\s*$/.exec(line);
    if (check) { const n = ++counter.n; out.push(`<div class="flag" data-check="${n}"><div><b>Check ${n}</b> ${esc(check[1].trim())}</div>${editable ? flagActions(n) : ""}</div>`); i++; continue; }
    if (/^\s*<!--/.test(line)) { while (i < lines.length && !/-->/.test(lines[i])) i++; i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { const n = Math.min(h[1].length + (front ? 1 : 0), 4); out.push(wrap(`<h${n}>${inline(h[2], slug)}</h${n}>`, i, i + 1)); i++; continue; }
    if (/^\s*$/.test(line)) { i++; continue; }
    if (/^\|/.test(line)) {
      const start = i, rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.replace(/^\||\|\s*$/g, "").split("|").map(c => c.trim());
      const head = cells(rows[0]), rest = rows.slice(/^\|[\s:|-]+\|?\s*$/.test(rows[1] || "") ? 2 : 1);
      const td = c => { const st = /^(VERIFIED|FROM SOURCE|VERIFY|ILLUSTRATIVE)$/.exec(c); return st ? `<td class="claim-${st[1].replace(/ /g, "-")}">${esc(c)}</td>` : `<td>${inline(c, slug)}</td>`; };
      out.push(wrap(`<table><thead><tr>${head.map(c => `<th>${inline(c, slug)}</th>`).join("")}</tr></thead><tbody>${rest.map(r => `<tr>${cells(r).map(td).join("")}</tr>`).join("")}</tbody></table>`, start, i));
      continue;
    }
    if (/^>\s?/.test(line)) {
      const start = i, q = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ""));
      out.push(wrap(`<blockquote>${q.filter(Boolean).map(x => inline(x, slug)).join("<br>")}</blockquote>`, start, i));
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const start = i, ordered = /^\s*\d+\./.test(line), items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
      out.push(wrap(`<${ordered ? "ol" : "ul"}>${items.map(x => `<li>${inline(x, slug)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`, start, i));
      continue;
    }
    const start = i, para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\||\s*([-*]|\d+\.)\s)/.test(lines[i]) && !/^\s*<!--/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) { out.push(`<p>${inline(lines[i], slug)}</p>`); i++; continue; }
    const joined = para.join(" ");
    if (/<!--\s*CHECK:/.test(joined)) { const f = flagged(joined, slug, counter, editable); out.push(wrap(`<p>${f.p}</p>`, start, i) + f.notes); }
    else out.push(wrap(`<p>${inline(joined, slug)}</p>`, start, i));
  }
  return out.join("\n");
}

// The flags in a draft, counted the way render numbers them.
export const countChecks = md => (String(md || "").match(/<!--\s*CHECK:/g) || []).length;

// Claude's replies: paragraphs, bold, code and links only.
export function chat(text) {
  return esc(text).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

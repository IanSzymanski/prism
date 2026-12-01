// The design properties a block or a page can take, limited to what the brand's kit offers: the closing card's style
// and size, feature columns, QR code size, the sheet's layout and title-band size, and the picture in an image block.
// Each one is written into the format file the way Prism writes it, so builds and boards read it back unchanged.
const W = require("./workspace");

const VARIANTS = {
  "cta-card": [
    { key: "style", label: "Style", options: [["", "Full width"], ["centered", "Centered"], ["plain", "Plain"]] },
    { key: "size", label: "Size", options: [["", "Regular"], ["small", "Small"], ["x-small", "Slim"]] },
  ],
  features: [{ key: "columns", label: "Columns", options: [["", "2"], ["three", "3"], ["four", "4"]] }],
  qr: [{ key: "size", label: "Size", options: [["small", "Small"], ["", "Regular"], ["large", "Large"]] }],
};
const ALL = Object.fromEntries(Object.entries(VARIANTS).map(([c, groups]) => [c, new Set(groups.flatMap(g => g.options.map(o => o[0]).filter(Boolean)))]));

// The opening fence of a ::: block: ::: name  or  ::: {.name .mod key="v"}
function fence(md) {
  const first = String(md).split("\n")[0];
  let m = /^(\s*:::+)\s*([\w-]+)\s*$/.exec(first);
  if (m) return { colons: m[1], name: m[2], classes: [], attrs: "" };
  m = /^(\s*:::+)\s*\{([^}]*)\}\s*$/.exec(first);
  if (!m) return null;
  const parts = m[2].trim().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const classes = parts.filter(p => p.startsWith(".")).map(p => p.slice(1));
  const attrs = parts.filter(p => !p.startsWith(".")).join(" ");
  return { colons: m[1], name: classes[0], classes: classes.slice(1), attrs };
}

function writeFence(f) {
  const bits = [`.${f.name}`, ...f.classes.map(c => `.${c}`), f.attrs].filter(Boolean);
  return bits.length === 1 ? `${f.colons} ${f.name}` : `${f.colons} {${bits.join(" ")}}`;
}

// The options a block offers, with the value it has now.
function variantsFor(md) {
  const f = fence(md);
  if (!f || !VARIANTS[f.name]) return null;
  return { component: f.name, groups: VARIANTS[f.name].map(g => ({ ...g, value: (g.options.find(([v]) => v && f.classes.includes(v)) || [""])[0] })) };
}

function applyVariant(md, key, value) {
  const f = fence(md);
  if (!f || !VARIANTS[f.name]) throw new Error("This block has no design options.");
  const group = VARIANTS[f.name].find(g => g.key === key);
  if (!group) throw new Error("Unknown option " + key);
  const own = new Set(group.options.map(o => o[0]).filter(Boolean));
  f.classes = f.classes.filter(c => !own.has(c));
  if (value) {
    if (!own.has(value)) throw new Error("Unknown value " + value);
    f.classes.push(value);
  }
  const lines = md.split("\n");
  lines[0] = writeFence(f);
  return lines.join("\n");
}

// A front matter key set (or removed with null), keeping every other line as it is.
function frontSet(text, key, value) {
  const m = /^(﻿?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(\r?\n|$))/.exec(text);
  const line = value == null ? null : `${key}: ${/[:#'"]|^\s|\s$/.test(String(value)) ? JSON.stringify(String(value)) : value}`;
  if (!m) return line ? `---\n${line}\n---\n\n${text}` : text;
  const lines = m[2].split(/\r?\n/);
  const i = lines.findIndex(l => new RegExp(`^${key.replace(/[-]/g, "\\-")}:`).test(l));
  if (i >= 0) { if (line) lines[i] = line; else lines.splice(i, 1); }
  else if (line) lines.push(line);
  return m[1] + lines.join("\n") + m[3] + text.slice(m[0].length);
}

// Swap one block's Markdown for another in the format file; the block must appear exactly once.
function replaceBlock(text, oldMd, newMd) {
  const i = text.indexOf(oldMd);
  if (i < 0 || text.indexOf(oldMd, i + 1) >= 0) throw new Error("That block changed since the board was built. Refresh the board and try again.");
  return text.slice(0, i) + newMd + text.slice(i + oldMd.length);
}

// A sheet's page layout. Standard, photo-led and stat-first are front matter; anything else (a rail, a brand layout with
// slots) means rearranging the body, which is Prism's job.
function setLayout(text, layout, { images = [] } = {}) {
  const { data, body } = W.frontMatter(text);
  if (!layout || layout === "standard") return { text: frontSet(text, "layout", null) };
  if (layout === "photo-led") {
    const img = data.image || data["mast-image"] || images[0];
    if (!img) return { needs: "a landscape photo", text: null };
    let t = frontSet(text, "layout", "photo-led");
    if (!data.image) t = frontSet(t, "image", img);
    return { text: t };
  }
  if (layout === "stat-first") {
    let stat = data.stat, label = data["stat-label"];
    if (!stat) {
      const m = /:::\s*\{?\.?stats[^\n]*\n\s*-\s*\*\*([^*]+)\*\*\s*([^\n]+)/.exec(body);
      if (!m) return { needs: "a figure to lead with (a stats block)", text: null };
      stat = m[1].trim(); label = m[2].trim();
    }
    let t = frontSet(text, "layout", "stat-first");
    t = frontSet(t, "stat", stat);
    t = frontSet(t, "stat-label", label);
    return { text: t };
  }
  if (layout === "sidebar" && /^:::\s*\{?\.?rail\b/m.test(body)) return { text: frontSet(text, "layout", "sidebar") };
  return { needs: layout === "sidebar" ? "a rail of figures beside the story" : "its own arrangement of the page", text: null };
}

// A revision of the approved words: the version goes up and the change is recorded in content.md's changes list, the
// way Prism records its own revisions, so every format shows it was built from older words.
function recordChange(text, note, how = "design") {
  const { data } = W.frontMatter(text);
  const v = (+String(data.version || "0").replace(/^v/i, "") || 0) + 1;
  let t = frontSet(text, "version", v);
  const line = `  - ${JSON.stringify(`v${v} · ${how}: ${note}`)}`;
  const m = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(\r?\n|$))/.exec(t);
  if (!m) return { text: t, version: v };
  const lines = m[2].split(/\r?\n/);
  const i = lines.findIndex(l => /^changes:/.test(l));
  if (i < 0) lines.push("changes:", line);
  else { let j = i + 1; while (j < lines.length && /^\s+-/.test(lines[j])) j++; lines.splice(j, 0, line); }
  t = m[1] + lines.join("\n") + m[3] + t.slice(m[0].length);
  return { text: t, version: v };
}

// A picture's focal point: where it stays in view when the brand crops it (hero bands, galleries, cover and title-area
// photos). Written the way the kit reads it: {focus="x% y%"} on the image, or image-focus / mast-focus in front matter.
function setFocus(text, img, focus) {
  const v = String(focus || "").trim();
  if (v && !/^\d{1,3}% \d{1,3}%$/.test(v)) throw new Error("A focal point is two percentages, like 30% 40%.");
  const { data } = W.frontMatter(text);
  if (data.image === img || data["mast-image"] === img) return frontSet(text, data.image === img ? "image-focus" : "mast-focus", v || null);
  const at = text.indexOf(`](${img})`);
  if (at < 0) throw new Error("That picture isn't in this format file any more. Refresh the board.");
  const end = at + img.length + 3;
  const attrs = /^\{([^}]*)\}/.exec(text.slice(end));
  if (attrs) {
    let a = attrs[1].replace(/\s*focus="[^"]*"/, "").trim();
    if (v) a = `${a} focus="${v}"`.trim();
    return text.slice(0, end) + (a ? `{${a}}` : "") + text.slice(end + attrs[0].length);
  }
  return v ? text.slice(0, end) + `{focus="${v}"}` + text.slice(end) : text;
}
// The focal points a format file sets, by picture.
function focusOf(text) {
  const out = {}, { data } = W.frontMatter(text);
  for (const m of String(text).matchAll(/\]\((images\/[^)\s]+)\)\{[^}]*focus="([^"]+)"/g)) out[m[1]] = m[2];
  if (data.image && data["image-focus"]) out[data.image] = data["image-focus"];
  if (data["mast-image"] && data["mast-focus"]) out[data["mast-image"]] = data["mast-focus"];
  return out;
}
// A heading's level on the brand's type scale: a section (##) or a subsection (###).
function setHeading(md, level) {
  const m = /^(#{2,4})(\s+)/.exec(md);
  if (!m) throw new Error("Only headings take a level.");
  if (![2, 3].includes(+level)) throw new Error("Pick a section or a subsection.");
  return "#".repeat(+level) + md.slice(m[1].length);
}

module.exports = { setFocus, focusOf, setHeading, VARIANTS, fence, variantsFor, applyVariant, frontSet, replaceBlock, setLayout, recordChange };

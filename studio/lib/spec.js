// A one-page spec sheet for a hand-off: the piece's formats with their trim, bleed, pages and colour mode, the brand's
// colours (hex and RGB) and type styles (in points, as a print designer sets them), and which words version the files
// carry. Self-contained HTML, printed to PDF by Studio.
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const COLOURS = [
  ["prism-color-accent", "Accent"], ["prism-color-accent-strong", "Accent, strong"], ["prism-color-text-strong", "Headings"],
  ["prism-color-text", "Body text"], ["prism-color-text-muted", "Muted text"], ["prism-color-surface", "Paper"],
  ["prism-color-wash", "Wash"], ["prism-color-tint", "Tint"], ["prism-color-band", "Band"], ["prism-color-dark-surface", "Dark ground"],
  ["prism-color-chart-1", "Chart 1"], ["prism-color-chart-2", "Chart 2"], ["prism-color-chart-3", "Chart 3"], ["prism-color-chart-4", "Chart 4"],
];
const TYPE = [["title", "Title"], ["heading-1", "Heading 1"], ["heading-2", "Heading 2"], ["heading-3", "Heading 3"], ["lede", "Lede"], ["body", "Body"], ["small", "Small"], ["eyebrow", "Eyebrow"], ["stat", "Stat"], ["quote", "Quote"], ["cta-heading", "Closing heading"]];

const hexOf = v => { const h = typeof v === "string" ? v : v && (v.light || v.value || v.default); return /^#[0-9a-f]{3,8}$/i.test(String(h || "")) ? String(h).toUpperCase() : null; };
const rgbOf = hex => { const h = hex.replace("#", ""), f = h.length === 3 ? h.split("").map(c => c + c).join("") : h.slice(0, 6); return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)).join(" "); };

// "600 45.3333px/1.05 Literata, Georgia, serif;letter-spacing:-0.022em" → { family, weight, size (pt), leading (pt), tracking }
function typeOf(css) {
  const m = /font:\s*(\d{3})\s+([\d.]+)px\/([\d.]+)\s+([^;]+)/.exec(css || "");
  if (!m) return null;
  const px = +m[2], ls = /letter-spacing:\s*(-?[\d.]+)em/.exec(css);
  return { weight: +m[1], size: +(px * 0.75).toFixed(1), leading: +(px * +m[3] * 0.75).toFixed(1), family: m[4].split(",")[0].replace(/["']/g, "").trim(), tracking: ls ? Math.round(+ls[1] * 1000) : 0 };
}

function specHtml({ piece, brandName, roles = {}, typeCss = "", formats = [], approval }) {
  const colours = COLOURS.map(([k, label]) => { const r = roles[k]; const hex = r && hexOf(r.value); return hex ? { label, hex, rgb: rgbOf(hex) } : null; }).filter(Boolean);
  const styles = {};
  for (const m of String(typeCss).matchAll(/\.prism-type-([\w-]+)\{([^}]*)\}/g)) styles[m[1]] = typeOf(m[2]);
  const types = TYPE.map(([k, label]) => styles[k] ? { label, ...styles[k] } : null).filter(Boolean);
  const weight = w => ({ 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold" }[w] || w);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Spec sheet</title><style>
@page{size:letter;margin:.6in}
body{font:10pt/1.45 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#1b1f2a;margin:0}
h1{font-size:20pt;margin:0 0 2pt}h2{font-size:11pt;margin:18pt 0 6pt;text-transform:uppercase;letter-spacing:.08em;color:#5d6475}
.sub{color:#5d6475;margin:0 0 6pt}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:5pt 6pt;border-bottom:.5pt solid #dfe2e9;vertical-align:top}th{font-weight:600;color:#5d6475;font-size:8.5pt;text-transform:uppercase;letter-spacing:.05em}
.sw{display:inline-block;width:14pt;height:14pt;border-radius:3pt;border:.5pt solid #ccd;vertical-align:-3pt;margin-right:6pt}
.mono{font-family:"IBM Plex Mono",Menlo,Consolas,monospace;font-size:9pt}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 24pt}
.note{color:#5d6475;font-size:8.5pt;margin-top:14pt}
</style></head><body>
<h1>${esc(piece.title)}</h1>
<p class="sub">Spec sheet · ${esc(brandName || piece.brand || "")} · words v${esc(piece.version)}${approval ? ` · ${esc(approval)}` : ""}</p>
<h2>Files</h2>
<table><tr><th>Format</th><th>Trim size</th><th>Bleed</th><th>Pages</th><th>Colour</th><th>File</th></tr>
${formats.map(f => `<tr><td>${esc(f.label)}</td><td>${esc(f.trim || "—")}</td><td>${esc(f.bleed || "None")}</td><td>${esc(f.pages || "—")}</td><td>${esc(f.colour || "RGB (sRGB)")}</td><td class="mono">${esc((f.files || []).join(", "))}</td></tr>`).join("")}
</table>
<div class="cols"><div><h2>Colours</h2><table><tr><th>Role</th><th>Hex</th><th>RGB</th></tr>
${colours.map(c => `<tr><td><span class="sw" style="background:${c.hex}"></span>${esc(c.label)}</td><td class="mono">${c.hex}</td><td class="mono">${c.rgb}</td></tr>`).join("")}
</table></div><div><h2>Type</h2><table><tr><th>Style</th><th>Font</th><th>Size / leading</th><th>Tracking</th></tr>
${types.map(t => `<tr><td>${esc(t.label)}</td><td>${esc(t.family)} ${esc(weight(t.weight))}</td><td class="mono">${t.size} / ${t.leading} pt</td><td class="mono">${t.tracking}</td></tr>`).join("")}
</table></div></div>
<p class="note">Colours are the brand's screen values; PDFs are RGB with sRGB images. For a CMYK or PDF/X job, convert with your printer's profile (for example in Acrobat's Preflight) before plating. Crop-marked press PDFs carry a TrimBox and a BleedBox. Tracking is in thousandths of an em, as InDesign and Figma set it.</p>
</body></html>`;
}

module.exports = { specHtml, typeOf };

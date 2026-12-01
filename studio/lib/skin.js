// The board in the brand: the kit's resolved brand stylesheet (colours, fonts, type styles, assets) mapped onto the
// design-mode board, so the canvas a designer edits uses the brand's own type and colour rather than a grey wireframe.
// Structure labels and link chips stay out of the way until a block is hovered or selected.
const fs = require("fs"), path = require("path"), url = require("url");

// Brand files referenced by file:// URLs become pfile:// URLs inside the workspace (anything outside is dropped).
function localize(css, ws) {
  return css.replace(/url\("(file:\/\/[^"]+)"\)/g, (m, u) => {
    let abs;
    try { abs = url.fileURLToPath(u); } catch { return "none"; }
    const rel = path.relative(ws, abs);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return "none";
    return `url("pfile://ws/${rel.split(path.sep).map(encodeURIComponent).join("/")}")`;
  });
}

// The brand's type styles (.prism-type-*), applied to the board's own classes.
const TYPE_MAP = {
  title: ".wmeta-t",
  "heading-1": ".wh.wh1",
  "heading-2": ".wh",
  "heading-3": ".wh.wh3",
  lede: ".wmeta-s",
  eyebrow: ".wmeta-e,.wh.wh4",
  body: ".wx",
  "cta-heading": ".wstrong",
  quote: ".wquote,blockquote",
  caption: "figcaption",
};

function skinCss(ws, brandCssFile) {
  const raw = localize(fs.readFileSync(brandCssFile, "utf8"), ws);
  const type = {};
  for (const m of raw.matchAll(/\.prism-type-([\w-]+)\{([^}]*)\}/g)) type[m[1]] = m[2];
  const R = sel => sel.split(",").map(s => `body [data-wire-root] ${s.trim()}`).join(",");
  const typeRules = Object.entries(TYPE_MAP).filter(([k]) => type[k]).map(([k, sel]) => `${R(sel)}{${type[k]}}`).join("\n");
  const imp = css => String(css).split(";").map(d => d.trim()).filter(Boolean).map(d => `${d}!important`).join(";");
  const stat = type.stat ? `${R("[data-studio-kind=stats] .wi .wx>strong:first-child")}{${type.stat};display:block;color:var(--prism-color-accent);margin-bottom:4px}` : "";
  const card = (type["card-title"] ? `${R("[data-studio-kind=features] .wi .wx>strong,[data-studio-kind=cards] .wi .wx>strong")}{${type["card-title"]}}\n` : "")
    + `${R("[data-studio-kind=checks] .wi .wx>strong")}{font-weight:600;color:var(--prism-color-text-strong,#111)}\n`
    + (type.quote ? `${R("[data-studio-kind=quote] p.wx:first-of-type")}{${imp(type.quote)};text-align:center;color:var(--prism-color-text-strong,#111)!important}\n` : "")
    + `${R("[data-studio-kind=quote] p.wx:last-of-type:not(:first-of-type)")}{${type.eyebrow ? imp(type.eyebrow) : "font-size:11px!important"};text-align:center;color:var(--prism-color-text-muted)!important;text-transform:uppercase}`;
  return `${raw}
/* Studio: the board in the brand */
body{background:#eceef2}
body [data-wire-root].wr{background:var(--prism-color-surface,#fff);color:var(--prism-color-text,#333);font-family:var(--prism-font-sans,system-ui)}
${typeRules}
${card}
${stat}
body [data-wire-root] .wh,body [data-wire-root] .wmeta-t,body [data-wire-root] .wstrong{color:var(--prism-color-text-strong,#111)}
body [data-wire-root] .wh em,body [data-wire-root] .wmeta-t em,body [data-wire-root] .wstrong em{color:var(--prism-color-accent);font-style:normal}
body [data-wire-root] .wmeta-e{color:var(--prism-color-text-muted);text-transform:uppercase}
body [data-wire-root] .wx{color:var(--prism-color-text)}
body [data-wire-root] .wi{background:var(--prism-color-surface);border:1px solid var(--prism-color-tint-line,#ddd);border-radius:var(--prism-radius-card,10px)}
body [data-wire-root] .wb{border:1px dashed transparent;border-radius:var(--prism-radius-card,10px);transition:border-color .12s}
body [data-wire-root] [data-block]:hover>.wb,body [data-wire-root] .wb[data-block]:hover{border-color:color-mix(in srgb,var(--prism-color-accent) 45%,transparent)}
body [data-wire-root] .wt{opacity:0;transition:opacity .12s;background:var(--prism-color-accent);color:#fff;letter-spacing:.06em}
body [data-wire-root] [data-block]:hover>.wt,body [data-wire-root] [data-studio-sel]>.wt{opacity:1}
body [data-wire-root] .wfl{opacity:0;transition:opacity .12s}
body [data-wire-root] .wf:hover .wfl,body [data-wire-root] [data-studio-sel] .wfl{opacity:1}
body [data-wire-root] .ca-dark,body [data-wire-root] .wcta.dark{background:linear-gradient(140deg,var(--prism-color-gradient-deep-2,#25104f),var(--prism-color-gradient-deep-1,#120826));color:var(--prism-color-text-dark,#eee);border:0}
body [data-wire-root] .ca-dark .wx,body [data-wire-root] .ca-dark .wstrong{color:var(--prism-color-text-strong-dark,#fff)}
body [data-wire-root] .ca-dark .wstrong em,body [data-wire-root] .ca-dark em{color:var(--prism-color-accent-dark,var(--prism-color-accent))}
body [data-wire-root] .ca-dark a.wlink{color:var(--prism-color-text-strong-dark,#fff)}
body [data-wire-root] .wcta:not(.ca-dark){background:var(--prism-color-band,#f3f3f3)}
body [data-wire-root] a.wlink{color:var(--prism-color-accent);text-decoration-color:currentColor}
body [data-wire-root] .wurl{display:none}
body [data-wire-root] [data-studio-sel] .wurl{display:none}
body [data-wire-root] .wbtn{background:var(--prism-color-accent);border-color:var(--prism-color-accent);color:#fff;border-radius:var(--prism-radius-button,8px)}
body [data-wire-root] .wimg{background:var(--prism-color-band,#eee);color:var(--prism-color-text-muted);border-radius:var(--prism-radius-figure,12px)}
body [data-wire-root] .wb:not(.wcta):not(.ca-dark):not(.wnote){padding:4px 0;border-color:transparent!important}
body [data-wire-root] .wb:not(.wcta):not(.ca-dark):not(.wnote):hover{outline:1px dashed color-mix(in srgb,var(--prism-color-accent) 45%,transparent);outline-offset:5px}
body [data-wire-root] .wb .wb{padding:0!important;margin:0;outline:0!important}
body [data-wire-root] [data-studio-kind=stats] .wi{border:0;background:none;border-radius:0;padding:4px 10px 4px 0;gap:2px}
body [data-wire-root] [data-studio-kind=steps]{counter-reset:pstep}
body [data-wire-root] [data-studio-kind=steps] .wb{gap:0}
body [data-wire-root] [data-studio-kind=steps] p.wx{counter-increment:pstep;position:relative;margin:0;padding:6px 0 6px 34px;border-top:1px solid var(--prism-color-tint-line,#ddd)}
body [data-wire-root] [data-studio-kind=steps] p.wx:last-child{border-bottom:1px solid var(--prism-color-tint-line,#ddd)}
body [data-wire-root] [data-studio-kind=steps] p.wx::first-letter{font-size:0;color:transparent}
body [data-wire-root] [data-studio-kind=steps] p.wx::before{content:counter(pstep,decimal-leading-zero);position:absolute;left:0;top:8px;font:600 11px/1 var(--prism-font-mono,ui-monospace,monospace);color:var(--prism-color-accent)}
body [data-wire-root] [data-studio-kind=checks] .wi{border:0;background:none;padding:2px 0 2px 26px;position:relative}
body [data-wire-root] [data-studio-kind=checks] .wi::before{content:"";position:absolute;left:2px;top:6px;width:12px;height:7px;border-left:2px solid var(--prism-color-accent);border-bottom:2px solid var(--prism-color-accent);transform:rotate(-45deg)}
body [data-wire-root] [data-studio-kind=checks] .wrow{gap:6px}
body [data-wire-root] .wfi[data-studio-kind=title-slide]{background:linear-gradient(120deg,var(--prism-color-gradient-light-1,#fff) 10%,var(--prism-color-gradient-light-3,var(--prism-color-wash,#eee)) 75%,var(--prism-color-gradient-light-4,var(--prism-color-wash,#eee)));overflow:hidden}
body [data-wire-root] [data-studio-kind=title-slide]>.wfz>.wfl{display:none}
body [data-wire-root] .sts{position:absolute;inset:0;padding:8% 5.6% 6%;display:flex;flex-direction:column;pointer-events:none}
body [data-wire-root] .sts-logo{display:block;width:26%;height:7%;flex:none;background:var(--prism-asset-logo) left center/contain no-repeat;margin-bottom:12%}
body [data-wire-root] .sts-e{font:12px/1.2 var(--prism-font-mono,monospace);letter-spacing:.06em;color:var(--prism-color-text-muted);margin-bottom:12px}
body [data-wire-root] .sts-t{font:700 46px/.98 var(--prism-font-serif,Georgia,serif);color:var(--prism-color-text-strong,#111);max-width:74%;letter-spacing:-.01em}
body [data-wire-root] .sts-t em{color:var(--prism-color-accent);font-style:normal}
body [data-wire-root] .sts-s{font:17px/1.3 var(--prism-font-sans,system-ui);color:var(--prism-color-text);max-width:64%;margin:18px 0 0}
body [data-wire-root] .wimg[data-studio-qr]{font-size:0!important;color:transparent!important}
body [data-wire-root][data-studio-sheet]>.shead{flex-direction:row!important;flex-wrap:nowrap!important;gap:12px;display:flex;align-items:center;justify-content:space-between;margin:-24px -48px 18px;padding:22px 48px 16px;background:linear-gradient(180deg,var(--prism-color-wash,#f3eef6),transparent)}
body [data-wire-root] .shead .sts-logo{margin:0!important;flex:none;display:block;width:150px;height:22px;background:var(--prism-asset-logo) left center/contain no-repeat}
body [data-wire-root] .shead span{margin-left:auto;white-space:nowrap;font:500 10.5px/1 var(--prism-font-mono,monospace);letter-spacing:.12em;text-transform:uppercase;color:var(--prism-color-text-muted)}
body [data-wire-root][data-studio-hero=small] .wmeta-t{zoom:.8}
body [data-wire-root][data-studio-hero=x-small] .wmeta-t{zoom:.62}
body [data-wire-root] .wfi[data-studio-ground=light]{background:radial-gradient(80% 70% at 50% 0%,var(--prism-color-wash,#f3eef6),var(--prism-color-surface,#fff))}
body [data-wire-root] .wfi[data-studio-ground=dark]{background:var(--prism-asset-dark-surface) center/100% 100% no-repeat,var(--prism-color-dark-surface,#1d0d3a);border-color:transparent}
body [data-wire-root] .wfi[data-studio-ground=vivid]{background:radial-gradient(70% 60% at 100% 100%,var(--prism-color-gradient-vivid-4,#9a3fd6),transparent),linear-gradient(135deg,var(--prism-color-gradient-vivid-1,#2e1066) 0%,var(--prism-color-gradient-vivid-2,#561a9e) 45%,var(--prism-color-gradient-vivid-3,#7a26bf) 100%);border-color:transparent}
body [data-wire-root] .wfi[data-studio-ground=dark] :is(.wx,.wh,.wstrong,.wmeta-t,.wmeta-s),body [data-wire-root] .wfi[data-studio-ground=vivid] :is(.wx,.wh,.wstrong,.wmeta-t,.wmeta-s){color:var(--prism-color-text-strong-dark,#fff)!important}
body [data-wire-root] .wfi[data-studio-ground=dark] .wh em,body [data-wire-root] .wfi[data-studio-ground=vivid] .wh em{color:var(--prism-color-eyebrow-on-dark,#d9b8f5)}
body [data-wire-root] .wfi[data-studio-ground=dark] .wfl,body [data-wire-root] .wfi[data-studio-ground=vivid] .wfl{color:rgba(255,255,255,.7)}
body [data-wire-root] .wfi[data-studio-ground=dark] .wi,body [data-wire-root] .wfi[data-studio-ground=vivid] .wi{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.18)}
body [data-wire-root] .wimg[data-studio-chart]{align-items:flex-end;justify-content:center;padding:0 16px 10px;font-size:11.5px;line-height:1.3;color:var(--prism-color-text-muted);background:linear-gradient(to top,var(--prism-color-accent) 0 64%,transparent 64%) 8% 14px/10% calc(100% - 50px) no-repeat,linear-gradient(to top,color-mix(in srgb,var(--prism-color-text-muted) 30%,var(--prism-color-band)) 0 52%,transparent 52%) 26% 14px/10% calc(100% - 50px) no-repeat,linear-gradient(to top,color-mix(in srgb,var(--prism-color-text-muted) 30%,var(--prism-color-band)) 0 42%,transparent 42%) 44% 14px/10% calc(100% - 50px) no-repeat,linear-gradient(to top,color-mix(in srgb,var(--prism-color-text-muted) 30%,var(--prism-color-band)) 0 36%,transparent 36%) 62% 14px/10% calc(100% - 50px) no-repeat,linear-gradient(to top,var(--prism-color-accent) 0 30%,transparent 30%) 80% 14px/10% calc(100% - 50px) no-repeat,linear-gradient(var(--prism-color-tint-line,#ccc),var(--prism-color-tint-line,#ccc)) 0 calc(100% - 35px)/100% 1px no-repeat,var(--prism-color-band,#eee)}
body [data-wire-root] .wimg[data-studio-chart]>span{background:var(--prism-color-surface);padding:2px 8px;border-radius:6px;font-size:12px}
body [data-wire-root] .wimg[data-studio-qr]{background:#fff;padding:6px}
body [data-wire-root] .wimg[data-studio-qr]>span{display:none}
body [data-wire-root] .wimg[data-studio-qr]>svg{width:100%;height:100%}
body [data-wire-root] .wfi{background:var(--prism-color-surface);border-color:var(--prism-color-tint-line,#ddd)}
body [data-wire-root] .wfl{color:var(--prism-color-text-muted)}
body [data-wire-root] .wnote{background:#f6f6f8}
body [data-wire-root] .wnote .wx{font:13px/1.5 system-ui,sans-serif;color:#555}
`;
}

module.exports = { skinCss, localize };

// The live design canvas: the page the kit wrote beside a preview build (`--canvas`, the kit's marks.js), made ready for the
// design view. Its stylesheets are read and inlined in order, and every file it points at (fonts, logos, photos, the icon
// font) becomes a pfile:// address inside the workspace; anything outside the workspace is dropped, never fetched.
const fs = require("fs"), path = require("path"), url = require("url");

const canvasPath = (dir, name) => path.join(dir, ".prism", "studio", "preview", `${name}.canvas.html`);

// A file:// address (or a path) as the pfile:// address Studio serves, when it is inside the workspace; else null.
function served(ws, abs) {
  const rel = path.relative(ws, abs);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return `pfile://ws/${rel.split(path.sep).map(encodeURIComponent).join("/")}`;
}
function fromFileUrl(u) { try { return url.fileURLToPath(u); } catch { return null; } }

// A stylesheet's url(...) references, resolved against the sheet's own folder and served from the workspace.
function localizeCss(css, ws, base) {
  return String(css).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, ref) => {
    if (/^(data:|#|pfile:|https?:)/i.test(ref)) return m;
    const abs = /^file:/i.test(ref) ? fromFileUrl(ref) : base ? path.resolve(base, ref.split(/[?#]/)[0]) : null;
    const to = abs && served(ws, abs);
    return to ? `url("${to}")` : "none";
  });
}

// The attributes of an opening tag, as a list of [name, value] (values unescaped from the serializer's &quot; and &amp;).
function attrsOf(tag) {
  const out = [];
  for (const m of String(tag).matchAll(/\s([^\s=/>]+)(?:="([^"]*)")?/g)) out.push([m[1], (m[2] || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")]);
  return out;
}

// The page's body markup with its file addresses served from the workspace (src, href, xlink:href, inline style urls).
function localizeBody(html, ws) {
  return String(html)
    .replace(/\s(src|href|xlink:href|poster)="(file:[^"]*)"/gi, (m, a, u) => { const to = served(ws, fromFileUrl(u.replace(/&amp;/g, "&")) || ""); return to ? ` ${a}="${to}"` : ""; })
    .replace(/url\((?:&quot;|")?(file:[^)"&]*)(?:&quot;|")?\)/gi, (m, u) => { const to = served(ws, fromFileUrl(u) || ""); return to ? `url(&quot;${to}&quot;)` : "none"; });
}

// The canvas for one format: { exists, fresh, at, meta, css, html, bodyAttrs, htmlAttrs }.
function load(ws, dir, name) {
  const file = canvasPath(dir, name);
  if (!fs.existsSync(file)) return { exists: false };
  const at = fs.statSync(file).mtimeMs;
  const fmt = path.join(dir, "formats", `${name}.md`);
  const fresh = fs.existsSync(fmt) && at >= fs.statSync(fmt).mtimeMs;
  const page = fs.readFileSync(file, "utf8");
  const head = (/<head[^>]*>([\s\S]*?)<\/head>/i.exec(page) || [, ""])[1];
  const bodyTag = /<body\b[^>]*>/i.exec(page), htmlTag = /<html\b[^>]*>/i.exec(page);
  const bodyStart = bodyTag ? bodyTag.index + bodyTag[0].length : 0, bodyEnd = page.lastIndexOf("</body>");
  let meta = null;
  const mm = /<meta name="prism-canvas" content="([^"]*)"/.exec(head);
  if (mm) { try { meta = JSON.parse(mm[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")); } catch { meta = null; } }
  // Stylesheets in the order the page has them: linked files read from disk, the page's own <style> blocks as they are.
  const css = [];
  for (const m of head.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (m[0].startsWith("<style")) { css.push(localizeCss(m[1], ws, null)); continue; }
    const href = (/href="([^"]*)"/.exec(m[0]) || [])[1];
    const abs = href && /^file:/i.test(href) ? fromFileUrl(href.replace(/&amp;/g, "&")) : null;
    if (!abs || !served(ws, abs) || !fs.existsSync(abs)) continue;
    css.push(`/* ${path.basename(abs)} */\n` + localizeCss(fs.readFileSync(abs, "utf8"), ws, path.dirname(abs)));
  }
  return {
    exists: true, fresh, at, meta, css: css.join("\n"),
    html: localizeBody(page.slice(bodyStart, bodyEnd > bodyStart ? bodyEnd : undefined), ws),
    bodyAttrs: bodyTag ? attrsOf(bodyTag[0].slice(5)) : [], htmlAttrs: htmlTag ? attrsOf(htmlTag[0].slice(5)) : [],
  };
}

module.exports = { load, canvasPath, localizeCss, localizeBody, served };

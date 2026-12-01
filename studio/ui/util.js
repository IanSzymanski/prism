import { ICONS } from "./icons.js";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const call = (ch, ...a) => window.studio.call(ch, ...a);
export const on = (ch, fn) => window.studio.on(ch, fn);

export function icon(name, cls = "") {
  const d = ICONS[name];
  return `<span class="ic ${cls}" aria-hidden="true">${d ? `<svg viewBox="0 0 1024 1024"><path d="${d}"/></svg>` : ""}</span>`;
}

// A file of the open workspace as a URL the UI can show (served by the main process, refused outside the workspace).
export const pfile = (slug, rel) => "pfile://ws/" + [slug, ...String(rel).split("/")].filter(Boolean).map(encodeURIComponent).join("/");

export function ago(ms) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
export function size(b) {
  if (b == null) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
}
export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export const STAGES = [
  { id: "new", label: "New", hue: "var(--faint)" },
  { id: "draft", label: "In proof", hue: "var(--h2)" },
  { id: "approved", label: "Approved", hue: "var(--h3)" },
  { id: "design", label: "In design", hue: "var(--h4)" },
  { id: "exported", label: "Exported", hue: "var(--accent)" },
];

export const KIND_ICON = { sheet: "file-text", deck: "presentation", social: "cards", email: "envelope", blog: "article", illustration: "paint-brush", web: "globe", motion: "film-strip" };
export const fileIcon = rel => /\.(png|jpe?g|webp|gif|svg)$/i.test(rel) ? "image" : /\.pdf$/i.test(rel) ? "file-text" : /\.pptx$/i.test(rel) ? "presentation" : /\.html?$/i.test(rel) ? "globe" : /\.md$/i.test(rel) ? "note" : "file";
export const isImage = rel => /\.(png|jpe?g|webp|gif)$/i.test(rel);

export function toast(text, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  const t = document.createElement("span");
  t.textContent = text;
  const x = document.createElement("button");
  x.className = "tx"; x.title = "Dismiss"; x.innerHTML = icon("x", "sm");
  x.addEventListener("click", () => el.remove());
  el.append(t, x);
  const box = $("#toasts");
  while (box.children.length > 2) box.firstElementChild.remove();
  box.append(el);
  setTimeout(() => el.remove(), kind === "error" ? 8000 : 2600);
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

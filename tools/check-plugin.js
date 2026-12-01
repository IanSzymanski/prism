#!/usr/bin/env node
// Checks a copy of the plugin is what ships: every text file has LF line endings, and every file a brand pins in its
// profile.json still has its pinned SHA-256 (what the kit's resolve.js checks before it builds in a brand).
// Usage: node tools/check-plugin.js [plugin folder]   (default: plugin/prism in this repository)
// CI runs it on every pull request, the Studio workflow before it builds an installer, and Studio's packaging (afterPack,
// studio/build/check-plugin.js) on the copy inside the app. Why: the 2.1.1 Studio installer, built from a Windows checkout
// with core.autocrlf=true, shipped every text file with CRLF, so the brands refused to build ("never approximate the
// brand") and design mode's Markdown reader overflowed its stack. .gitattributes now keeps checkouts LF; this catches it if
// anything turns a file back.
// Exceptions: .bat and .cmd files, and a pinned file whose pin is of its CRLF bytes (a design-system file that is CRLF
// upstream, such as a font license).
const fs = require("fs"), path = require("path"), crypto = require("crypto");

// Per-machine files the kit's setup writes and that never ship (the same list Studio's extraResources filter and
// tools/build.py leave out).
const SKIP_DIRS = new Set(["node_modules", "mods", "cache", "__pycache__", ".git"]);
const SKIP_FILE = n => n === "env.sh" || n === "setup.log" || n === ".setup.lock" || n === ".kit-stamp" || n === ".launch-error" || n.startsWith(".ready-");
const BINARY = /\.(ttf|otf|woff2?|eot|png|jpe?g|gif|webp|ico|icns|pdf|pptx|docx|xlsx|zip|gz|mp4|mov|webm|mp3|wav)$/i;
const CRLF_OK = /\.(bat|cmd)$/i;

const sha = buf => crypto.createHash("sha256").update(buf).digest("hex");
const toLF = buf => Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
const toCRLF = buf => Buffer.from(buf.toString("latin1").replace(/\r?\n/g, "\r\n"), "latin1");
const hasCRLF = buf => buf.includes("\r\n");
// Git's own test: a NUL in the first 8000 bytes means binary.
const isBinary = (name, buf) => BINARY.test(name) || buf.subarray(0, 8000).includes(0);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p, out); }
    else if (e.isFile() && !SKIP_FILE(e.name)) out.push(p);
  }
  return out;
}

// Every pin in every shipped brand's profile, as {file (absolute), sha256, brand, what}, read the way resolve.js load()
// reads them: snapshot.files under snapshot/, the digest, own files beside the profile, office fonts (a "snapshot/" path
// is in the snapshot).
function pins(plugin) {
  const brands = path.join(plugin, "skills", "prism-produce", "kit", "brands"), out = [], errors = [], ids = [];
  if (!fs.existsSync(brands)) return { pins: out, ids, errors: [`no kit brands folder at ${brands}: is ${plugin} the plugin?`] };
  for (const id of fs.readdirSync(brands).sort()) {
    const dir = path.join(brands, id), prof = path.join(dir, "profile.json");
    if (!fs.existsSync(prof)) continue;
    let p;
    try { p = JSON.parse(fs.readFileSync(prof, "utf8")); } catch (e) { errors.push(`${id}: profile.json does not parse: ${e.message}`); continue; }
    ids.push(id);
    const snap = path.join(dir, "snapshot"), add = (file, h, what) => out.push({ file, sha256: h, brand: id, what });
    for (const [f, h] of Object.entries((p.snapshot && p.snapshot.files) || {})) add(path.join(snap, f), h, `snapshot/${f}`);
    if (p.digest && p.digest.file) add(path.join(dir, p.digest.file), p.digest.sha256, p.digest.file);
    for (const [f, h] of Object.entries(p.own || {})) add(path.join(dir, f), h, f);
    for (const [f, h] of Object.entries((p.office && p.office.files) || {}))
      add(f.startsWith("snapshot/") ? path.join(snap, f.slice(9)) : path.join(dir, f), h, f);
  }
  if (!ids.length) errors.push(`no brand profiles in ${brands}`);
  return { pins: out, ids, errors };
}

function check(plugin) {
  plugin = path.resolve(plugin);
  const errors = [], crlf = [];
  if (!fs.existsSync(plugin)) return { errors: [`no plugin folder at ${plugin}`], files: 0, text: 0, pins: 0, brands: [] };
  const P = pins(plugin);
  errors.push(...P.errors);
  // A pin may require CRLF only for the exact bytes it was taken of.
  const pinnedAs = new Map();
  for (const { file, sha256 } of P.pins) pinnedAs.set(path.resolve(file), sha256);

  // 1. The brands' pinned files are present and unchanged.
  for (const { file, sha256: want, brand, what } of P.pins) {
    if (!fs.existsSync(file)) { errors.push(`${brand}: pinned file missing: ${what}`); continue; }
    const buf = fs.readFileSync(file), got = sha(buf);
    if (got === want) continue;
    let why = "";
    if (hasCRLF(buf) && sha(toLF(buf)) === want) why = " (it has CRLF line endings; the pinned bytes are LF)";
    else if (!hasCRLF(buf) && sha(toCRLF(buf)) === want) why = " (it has LF line endings; the pinned bytes are CRLF)";
    errors.push(`${brand}: ${what} does not match its pinned sha256${why}`);
  }

  // 2. No text file has CRLF, apart from the exceptions above.
  const files = walk(plugin);
  let text = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f);
    if (isBinary(f, buf)) continue;
    text++;
    if (!hasCRLF(buf) || CRLF_OK.test(f)) continue;
    if (pinnedAs.get(path.resolve(f)) === sha(buf)) continue;
    crlf.push(path.relative(plugin, f).split(path.sep).join("/"));
  }
  if (crlf.length) {
    const shown = crlf.slice(0, 25).map(f => `  ${f}`).join("\n"), more = crlf.length > 25 ? `\n  ...and ${crlf.length - 25} more` : "";
    errors.push(`${crlf.length} text file(s) with CRLF line endings (the plugin ships LF; check .gitattributes and core.autocrlf):\n${shown}${more}`);
  }
  return { errors, files: files.length, text, pins: P.pins.length, brands: P.ids };
}

module.exports = { check };

if (require.main === module) {
  const plugin = process.argv[2] || path.join(__dirname, "..", "plugin", "prism");
  const r = check(plugin);
  if (r.errors.length) {
    for (const e of r.errors) console.error(`check-plugin: ${e}`);
    console.error(`check-plugin: FAILED for ${path.resolve(plugin)}`);
    process.exit(1);
  }
  console.log(`check-plugin: OK: ${r.text} text files of ${r.files} have LF line endings; ${r.pins} pinned files match (${r.brands.join(", ")})`);
}

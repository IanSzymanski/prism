// Studio's core library, tested without Electron. The kit tests (boards, read-back, a real build) run when bash and the
// kit's tools are here; set PRISM_STUDIO_SKIP_KIT=1 to skip them.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto"), url = require("url");
const W = require("../lib/workspace");
const B = require("../lib/board");
const C = require("../lib/claude");
const K = require("../lib/kit");
const { Settings } = require("../lib/settings");

const SAMPLE = path.join(__dirname, "..", "..", "plugin", "prism", "skills", "prism-produce", "kit", "brands", "case-amplify", "tutorial");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "prism-studio-"));
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

// A workspace with one piece at each stage.
function sampleWorkspace() {
  const ws = W.createWorkspace(tmp());
  const notes = path.join(SAMPLE, "notes.md");
  const fresh = W.createPiece(ws, { title: "Open house invite", notes: "Doors at 5.", outputs: ["5x7"], audience: "Partners" });
  const draft = W.createPiece(ws, { title: "Cedar Hollow draft", files: [notes] });
  fs.copyFileSync(path.join(SAMPLE, "draft", "content.md"), path.join(ws, draft, "content.md"));
  const approved = W.createPiece(ws, { title: "Cedar Hollow approved" });
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved.md"), path.join(ws, approved, "content.md"));
  const design = W.createPiece(ws, { title: "Cedar Hollow" });
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved.md"), path.join(ws, design, "content.md"));
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved-claims.md"), path.join(ws, design, "claims.md"));
  for (const f of ["sheet", "deck", "carousel"]) fs.copyFileSync(path.join(SAMPLE, "draft", "formats", f + ".md"), path.join(ws, design, "formats", f + ".md"));
  fs.cpSync(path.join(SAMPLE, "images"), path.join(ws, design, "formats", "images"), { recursive: true });
  fs.cpSync(path.join(SAMPLE, "images"), path.join(ws, design, "images"), { recursive: true });
  const quick = "quick-flyer";
  write(path.join(ws, quick, "formats", "sheet.md"), "---\ntitle: Quick *flyer*\n---\n\nBody.\n");
  return { ws, fresh, draft, approved, design, quick };
}

test("front matter: scalars, inline lists, block lists, comments", () => {
  const { data, body } = W.frontMatter("---\ntitle: How *X* won\nexports: [sheet, deck]\nbrand: case-amplify   # the default\nchanges:\n  - v2 · canvas: moved\n  - \"v3 · chat: cut\"\nversion: 3\n---\n\n## Body\n");
  assert.equal(data.title, "How *X* won");
  assert.deepEqual(data.exports, ["sheet", "deck"]);
  assert.equal(data.brand, "case-amplify");
  assert.deepEqual(data.changes, ["v2 · canvas: moved", "v3 · chat: cut"]);
  assert.equal(data.version, "3");
  assert.match(body, /^\n## Body/);
  assert.deepEqual(W.frontMatter("no front matter").data, {});
});

test("format kinds follow the layout first, then the name", () => {
  const k = W.formatKind;
  assert.equal(k("sheet"), "sheet");
  assert.equal(k("sheet-print"), "sheet");
  assert.equal(k("brochure"), "sheet");
  assert.equal(k("5x7"), "sheet");
  assert.equal(k("one-pager", { layout: "brochure" }), "sheet");
  assert.equal(k("landing", { layout: "web" }), "web");
  assert.equal(k("deck"), "deck");
  assert.equal(k("carousel"), "social");
  assert.equal(k("email"), "social");
  assert.equal(k("html-email"), "email");
  assert.equal(k("html-email-newsletter"), "email");
  assert.equal(k("motion"), "motion");
  assert.equal(k("notes"), null);
  assert.equal(W.formatLabel("html-email"), "HTML email");
  assert.equal(W.formatLabel("sheet-print"), "Sheet (print)");
});

test("a new piece is the folder Prism expects, with its material and brief", () => {
  const ws = W.createWorkspace(tmp());
  const file = path.join(tmp(), "call notes.txt");
  fs.writeFileSync(file, "We cut notes time by 41%.");
  const slug = W.createPiece(ws, { title: "Harbor Point case study", files: [file], notes: "Use the quote from Dana.", outputs: ["sheet", "deck"], audience: "Clinic leads", pieceType: "case study" });
  assert.equal(slug, "harbor-point-case-study");
  for (const d of ["source", "formats", "out"]) assert.ok(fs.statSync(path.join(ws, slug, d)).isDirectory());
  assert.deepEqual(fs.readdirSync(path.join(ws, slug, "source")).sort(), ["call notes.txt", "pasted-1.md"]);
  const brief = JSON.parse(fs.readFileSync(path.join(ws, slug, ".prism", "studio-brief.json"), "utf8"));
  assert.deepEqual(brief.sources, ["call notes.txt", "pasted-1.md"]);
  assert.match(fs.readFileSync(path.join(ws, slug, "log.md"), "utf8"), /Outputs: sheet, deck/);
  assert.equal(W.createPiece(ws, { title: "Harbor Point case study" }), "harbor-point-case-study-2");
  const prompt = W.briefPrompt(brief);
  assert.match(prompt, /^Draft this into a case study\. I want: sheet, deck\./);
  assert.match(prompt, /harbor-point-case-study\/source\/: call notes\.txt, pasted-1\.md/);
  assert.match(W.briefPrompt({ ...brief, mode: "quick", outputs: ["sheet"] }), /^Quick sheet from the material/);
});

test("pieces are listed with their stage, checks, formats and title", () => {
  const s = sampleWorkspace();
  const { pieces } = W.listPieces(s.ws);
  const by = slug => pieces.find(p => p.slug === slug);
  assert.equal(pieces.length, 5);
  assert.equal(by(s.fresh).stage, "new");
  assert.equal(by(s.fresh).title, "Open house invite");
  assert.equal(by(s.draft).stage, "draft");
  assert.equal(by(s.draft).checks, 3);
  assert.equal(by(s.draft).title, "Cedar Hollow draft", "a piece keeps its working title");
  assert.equal(by(s.draft).headline, "How Cedar Hollow got its afternoons back", "and shows its headline beside it");
  assert.equal(by(s.approved).stage, "approved");
  assert.equal(by(s.design).stage, "design");
  assert.deepEqual(by(s.design).formats.map(f => [f.name, f.kind, f.board]), [["sheet", "sheet", "none"], ["deck", "deck", "none"], ["carousel", "social", "none"]], "the page format comes first, then the deck, then the rest");
  assert.equal(by(s.design).thumb, "images/cedar-hollow-hero.jpg");
  assert.equal(by(s.quick).stage, "design");
  assert.equal(by(s.quick).quick, true);
  assert.equal(by(s.fresh).stageLabel, "New");
  assert.equal(by(s.quick).title, "Quick flyer");
});

test("a piece whose every format is exported at the current version reads as exported", () => {
  const s = sampleWorkspace();
  const dir = path.join(s.ws, s.design);
  const exp = {};
  for (const f of ["sheet", "deck", "carousel"]) {
    const sha = crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, "formats", f + ".md"))).digest("hex").slice(0, 16);
    exp[f] = { content_version: 2, format_sha: sha, files: [`out/${s.design}-${f}-v2.pdf`], at: "2026-11-30T10:00:00Z" };
    write(path.join(dir, "out", `${s.design}-${f}-v2.pdf`), "%PDF");
  }
  write(path.join(dir, ".prism", "state.json"), JSON.stringify({ canvas: { url: "https://claude.ai/artifact/abc" }, exports: exp, session: "exported" }));
  let p = W.listPieces(s.ws).pieces.find(x => x.slug === s.design);
  assert.equal(p.stage, "exported");
  assert.equal(p.canvas, "https://claude.ai/artifact/abc");
  const detail = W.pieceDetail(s.ws, s.design);
  assert.deepEqual(detail.formats.find(f => f.name === "sheet").outputs.map(o => o.rel), [`out/${s.design}-sheet-v2.pdf`]);
  fs.appendFileSync(path.join(dir, "formats", "deck.md"), "\nOne more line.\n");
  p = W.listPieces(s.ws).pieces.find(x => x.slug === s.design);
  assert.equal(p.stage, "design");
  assert.equal(p.formats.find(f => f.name === "deck").exported.current, false);
});

test("a piece is duplicated with its files but its own conversation and no canvas", () => {
  const s = sampleWorkspace();
  const dir = path.join(s.ws, s.design);
  write(path.join(dir, ".prism", "state.json"), JSON.stringify({ canvas: { url: "https://claude.ai/artifact/abc" }, exports: {}, session: "open" }));
  write(path.join(dir, ".prism", "studio-chat.jsonl"), '{"role":"user","text":"hi"}\n');
  const copy = W.duplicatePiece(s.ws, s.design);
  assert.equal(copy, `${s.design}-copy`);
  const p = W.listPieces(s.ws).pieces.find(x => x.slug === copy);
  assert.equal(p.title, "Cedar Hollow (copy)");
  assert.equal(p.canvas, null);
  assert.ok(!fs.existsSync(path.join(s.ws, copy, ".prism", "studio-chat.jsonl")));
  assert.equal(p.formats.length, 3);
});

test("organization: pins, archive, collections", () => {
  const s = sampleWorkspace();
  W.updateOrg(s.ws, { type: "pin", slug: s.design });
  const { result: id } = W.updateOrg(s.ws, { type: "collection.create", name: "Q4 case studies", slug: s.design });
  assert.equal(id, "q4-case-studies");
  assert.equal(W.updateOrg(s.ws, { type: "collection.create", name: "Q4 case studies" }).result, "q4-case-studies-2");
  W.updateOrg(s.ws, { type: "collection.add", id, slug: s.draft });
  W.updateOrg(s.ws, { type: "collection.rename", id, name: "Fall case studies" });
  let p = W.listPieces(s.ws).pieces.find(x => x.slug === s.design);
  assert.equal(p.pinned, true);
  assert.deepEqual(p.collections, [id]);
  W.updateOrg(s.ws, { type: "archive", slug: s.design });
  p = W.listPieces(s.ws).pieces.find(x => x.slug === s.design);
  assert.equal(p.archived, true);
  assert.equal(p.pinned, false);
  const org = W.readOrg(s.ws);
  assert.equal(org.collections[0].name, "Fall case studies");
  assert.deepEqual(org.collections[0].pieces, [s.design, s.draft]);
  W.updateOrg(s.ws, { type: "forget", slug: s.draft });
  W.updateOrg(s.ws, { type: "collection.delete", id: "q4-case-studies-2" });
  assert.deepEqual(W.readOrg(s.ws).collections.map(c => [c.id, c.pieces]), [[id, [s.design]]]);
  assert.throws(() => W.updateOrg(s.ws, { type: "nope" }));
});

test("search finds pieces, file names and words in files", () => {
  const s = sampleWorkspace();
  const r = W.search(s.ws, "cedar hollow");
  assert.ok(r.pieces.some(p => p.slug === s.design));
  assert.ok(r.files.some(f => f.rel === "images/cedar-hollow-hero.jpg"));
  const t = W.search(s.ws, "41%").text;
  assert.ok(t.some(x => x.slug === s.design && x.rel === "content.md" && x.line > 1 && x.snippet.includes("41%")));
  assert.deepEqual(W.search(s.ws, "  "), { pieces: [], files: [], text: [] });
});

test("paths never leave the workspace", () => {
  const s = sampleWorkspace();
  assert.throws(() => W.resolvePiece(s.ws, "../etc"));
  assert.throws(() => W.resolvePiece(s.ws, ".prism"));
  assert.throws(() => W.resolvePiece(s.ws, "missing"));
  assert.throws(() => W.inside(s.ws, "../outside.txt"));
  assert.equal(W.inside(s.ws, `${s.design}/content.md`), path.join(s.ws, s.design, "content.md"));
});

test("files from elsewhere come in as pieces; files inside open their piece", () => {
  const s = sampleWorkspace();
  const away = tmp();
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved.md"), path.join(away, "content.md"));
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved-claims.md"), path.join(away, "claims.md"));
  let r = W.importPath(s.ws, path.join(away, "content.md"));
  assert.equal(r.how, "content");
  assert.ok(fs.existsSync(path.join(s.ws, r.slug, "claims.md")));
  assert.match(r.slug, /^how-cedar-hollow-got-its-afternoons-back/);
  fs.copyFileSync(path.join(SAMPLE, "draft", "formats", "deck.md"), path.join(away, "deck.md"));
  r = W.importPath(s.ws, path.join(away, "deck.md"));
  assert.equal(r.how, "format");
  assert.ok(fs.existsSync(path.join(s.ws, r.slug, "formats", "deck.md")));
  fs.writeFileSync(path.join(away, "interview.txt"), "Transcript");
  r = W.importPath(s.ws, path.join(away, "interview.txt"));
  assert.equal(r.how, "material");
  assert.deepEqual(fs.readdirSync(path.join(s.ws, r.slug, "source")), ["interview.txt"]);
  r = W.importPath(s.ws, path.join(s.ws, s.design, "formats", "sheet.md"));
  assert.deepEqual(r, { slug: s.design, how: "opened" });
  const loc = W.locate(path.join(s.ws, s.design, "formats", "sheet.md"));
  assert.equal(loc.workspace, s.ws);
  assert.equal(loc.slug, s.design);
});

test("Prism folders are found on disk", () => {
  const s = sampleWorkspace();
  const root = tmp();
  fs.cpSync(s.ws, path.join(root, "Documents", "Prism"), { recursive: true });
  const loose = path.join(root, "Desktop", "old-piece");
  write(path.join(loose, "content.md"), "---\ntitle: Old *piece*\n---\n");
  write(path.join(loose, "claims.md"), "| # |\n");
  write(path.join(root, "node_modules", "x", "content.md"), "---\ntitle: ignored\n---\n");
  const found = W.findPrismFolders([root]);
  assert.deepEqual(found.workspaces.map(w => [w.name, w.pieces]), [["Prism", 5]]);
  assert.deepEqual(found.pieces.map(p => p.title), ["Old piece"]);
});

test("a board's root is spliced back with its wrapper intact", () => {
  const html = "<!doctype html>\n<html><body>\n<x-dc>\n<helmet><style>.a{}</style></helmet>\n<div data-wire-root=\"\" class=\"wr\"><div data-block=\"b00\">A</div><div data-block=\"b01\">B</div></div>\n</x-dc>\n<script type=\"text/x-dc\" data-dc-script data-props='{}'>x</script>\n</body></html>\n";
  const [a, b] = B.rootRange(html);
  assert.equal(html.slice(a, b), '<div data-wire-root="" class="wr"><div data-block="b00">A</div><div data-block="b01">B</div></div>');
  const edited = '<div data-wire-root="" class="wr"><div data-block="b01">B</div><div data-block="b00">A</div></div>';
  const out = B.splice(html, edited);
  assert.ok(out.startsWith(html.slice(0, a)) && out.endsWith(html.slice(b)));
  assert.ok(out.includes(edited));
  assert.throws(() => B.splice(html, '<div class="wr">no root</div>'));
});

test("Claude's stream becomes chat events", () => {
  const ws = "/w";
  assert.deepEqual(C.mapEvent({ type: "system", subtype: "init", session_id: "s1", model: "m" }, ws), [{ kind: "init", sessionId: "s1", model: "m" }]);
  const ev = C.mapEvent({ type: "assistant", message: { content: [{ type: "text", text: "Drafting now." }, { type: "tool_use", id: "t1", name: "Write", input: { file_path: "/w/p/content.md" } }, { type: "tool_use", id: "t2", name: "Bash", input: { command: "bash .prism-kit/run.sh\n  sheet formats/sheet.md" } }] } }, ws);
  assert.deepEqual(ev.map(e => [e.kind, e.label || e.text, e.detail]), [["text", "Drafting now.", undefined], ["tool", "Wrote", "p/content.md"], ["tool", "Ran", "bash .prism-kit/run.sh sheet formats/sheet.md"]]);
  assert.deepEqual(C.mapEvent({ type: "assistant", parent_tool_use_id: "x", message: { content: [{ type: "text", text: "inner" }] } }, ws), []);
  assert.deepEqual(C.mapEvent({ type: "result", is_error: false, session_id: "s1", total_cost_usd: 0.4, duration_ms: 9 }, ws)[0].ok, true);
  assert.equal(C.mapEvent({ type: "result", is_error: true, result: "Not signed in" }, ws)[0].text, "Not signed in");
  assert.ok(!/["&|<>^%\n]/.test(C.STUDIO_CONTEXT), "the Studio context passes through a .cmd shim unchanged");
  assert.match(C.handoff("/Users/me/Prism", "cedar", "Approve the words."), /^Use Prism in my workspace folder \(\/Users\/me\/Prism\), on the piece in cedar\/\.\n\nApprove the words\.$/);
});

test("Claude turns run the CLI with the plugin, stdin and one session per piece", async () => {
  const s = sampleWorkspace();
  const bin = path.join(tmp(), "claude");
  const log = path.join(tmp(), "args.json");
  fs.writeFileSync(bin, `#!/usr/bin/env node
const fs=require("fs");let input="";process.stdin.on("data",d=>input+=d);process.stdin.on("end",()=>{
fs.writeFileSync(${JSON.stringify(log)},JSON.stringify({args:process.argv.slice(2),input,cwd:process.cwd()}));
const out=o=>process.stdout.write(JSON.stringify(o)+"\\n");
out({type:"system",subtype:"init",session_id:"s"});out({type:"assistant",message:{content:[{type:"text",text:"Here is the draft."}]}});
out({type:"result",is_error:false,session_id:"s",total_cost_usd:0.01});});`);
  fs.chmodSync(bin, 0o755);
  if (process.platform === "win32") return;
  const claude = new C.Claude({ settings: { claudePath: bin }, pluginDir: "/plugins/prism" });
  const dir = path.join(s.ws, s.design);
  const events = [];
  await new Promise(resolve => claude.send({ ws: s.ws, dir, text: "approve", onEvent: e => { events.push(e); if (e.kind === "closed") resolve(); } }));
  const first = JSON.parse(fs.readFileSync(log, "utf8"));
  assert.equal(first.input, "approve");
  assert.equal(fs.realpathSync(first.cwd), fs.realpathSync(s.ws));
  assert.ok(first.args.includes("-p") && first.args.includes("stream-json"));
  assert.equal(first.args[first.args.indexOf("--plugin-dir") + 1], "/plugins/prism");
  const sid = first.args[first.args.indexOf("--session-id") + 1];
  assert.match(sid, /^[0-9a-f-]{36}$/);
  assert.deepEqual(events.map(e => e.kind), ["init", "text", "done", "closed"]);
  await new Promise(resolve => claude.send({ ws: s.ws, dir, text: "now the deck", onEvent: e => e.kind === "closed" && resolve() }));
  const second = JSON.parse(fs.readFileSync(log, "utf8"));
  assert.equal(second.args[second.args.indexOf("--resume") + 1], sid);
  const chat = W.pieceDetail(s.ws, s.design).chat.map(c => c.role + ":" + (c.text || ""));
  assert.deepEqual(chat, ["user:approve", "assistant:Here is the draft.", "done:", "user:now the deck", "assistant:Here is the draft.", "done:"]);
});

test("wire-diff reports are parsed into changes", () => {
  const items = K.parseReport("MOVED    b03 \"The problem\" now after b05\nREMOVED  b07 \"Quote\"\nEDITED   b02\n  was: Old words\n  now: New words\nLINK     b14 \"Closing\" link 1: https://a -> https://b\nNOT CARRIED b01 \"Stats\" styling changed\nwrote formats/sheet.md: blocks in the new order\n\n-- vet --\nrenumbered 2 headings\n");
  assert.deepEqual(items.map(i => i.type), ["MOVED", "REMOVED", "EDITED", "LINK", "NOT CARRIED", "WROTE", "VET"]);
  assert.equal(items[2].text, "b02\nwas: Old words\nnow: New words");
  assert.equal(items[0].applied, true);
  assert.equal(items[2].applied, false);
});

test("settings remember workspaces", () => {
  const dir = tmp();
  const s = new Settings(dir);
  s.remember("/a"); s.remember("/b"); s.remember("/a");
  assert.deepEqual(new Settings(dir).get().recent, ["/a", "/b"]);
  s.set({ permissionMode: "auto", nonsense: 1 });
  assert.equal(new Settings(dir).get().permissionMode, "auto");
  assert.equal(new Settings(dir).get().nonsense, undefined);
  s.forget("/a");
  assert.equal(new Settings(dir).get().workspace, null);
});

// ---- with the kit -------------------------------------------------------------------------------------------------------
const kitReady = !process.env.PRISM_STUDIO_SKIP_KIT && process.platform !== "win32" && require("../lib/env").which("bash");

test("boards build, an edit is read back into the format file, and a sheet builds and verifies", { skip: !kitReady && "no kit tools here", timeout: 600000 }, async () => {
  const s = sampleWorkspace();
  const kit = new K.Kit({ settings: {} });
  const lines = [];
  const built = await kit.boards(s.ws, s.design, ["sheet"], l => lines.push(l.text));
  assert.deepEqual(built, ["sheet"]);
  let board = B.load(s.ws, s.design, "sheet");
  assert.equal(board.status, "fresh");
  assert.equal(W.listPieces(s.ws).pieces.find(p => p.slug === s.design).formats.find(f => f.name === "sheet").board, "fresh");
  // Move the first top-level section heading block to the end of the board, as a drag would.
  const root = board.root;
  const m = /<div data-block="(b0[3-9])"[^>]*>[\s\S]*?(?=<div data-block="b\d\d")/.exec(root);
  assert.ok(m, "a block to move");
  const moved = root.replace(m[0], "");
  const edited = moved.slice(0, moved.lastIndexOf("</div>")) + m[0] + "</div>";
  const file = B.saveEdited(s.ws, s.design, "sheet", edited);
  const before = fs.readFileSync(path.join(s.ws, s.design, "formats", "sheet.md"), "utf8");
  const r = await kit.readBack(s.ws, s.design, "sheet", file);
  assert.equal(r.code, 0, r.text);
  assert.ok(r.report.some(i => i.type === "MOVED" && i.text.startsWith(m[1])), r.text);
  assert.notEqual(fs.readFileSync(path.join(s.ws, s.design, "formats", "sheet.md"), "utf8"), before);
  board = B.load(s.ws, s.design, "sheet");
  assert.equal(board.status, "stale");
  const b = await kit.build(s.ws, s.design, "sheet", l => lines.push(l.text));
  assert.equal(b.ok, true, lines.slice(-20).join("\n"));
  const p = W.pieceDetail(s.ws, s.design);
  const sheet = p.formats.find(f => f.name === "sheet");
  assert.ok(sheet.exported && sheet.exported.current);
  assert.ok(sheet.outputs.some(o => o.rel === `out/${s.design}-sheet-v2.pdf`));
  assert.ok(sheet.outputs.some(o => o.preview));
  assert.equal(p.thumb, `out/${s.design}-sheet-v2-preview.png`);
  await assert.rejects(kit.build(s.ws, s.design, "missing"), /doesn't exist/);
});

test("renaming a piece changes its name in Studio, not its words or folder", () => {
  const s = sampleWorkspace();
  const before = fs.readFileSync(path.join(s.ws, s.approved, "content.md"), "utf8");
  assert.equal(W.renamePiece(s.ws, s.approved, "  Cedar Hollow, final  "), "Cedar Hollow, final");
  const p = W.listPieces(s.ws).pieces.find(x => x.slug === s.approved);
  assert.equal(p.title, "Cedar Hollow, final");
  assert.equal(fs.readFileSync(path.join(s.ws, s.approved, "content.md"), "utf8"), before);
  assert.ok(fs.existsSync(path.join(s.ws, s.approved)));
});

test("a build and a preview of the same format at once both finish (they take turns)", { skip: !kitReady && "no kit tools here", timeout: 600000 }, async () => {
  const s = sampleWorkspace();
  const kit = new K.Kit({ settings: {} });
  const order = [];
  const [b, p] = await Promise.all([
    kit.build(s.ws, s.design, "sheet").then(r => { order.push("build"); return r; }),
    kit.preview(s.ws, s.design, "sheet").then(r => { order.push("preview"); return r; }),
  ]);
  assert.equal(b.ok, true, b.log);
  assert.equal(p.ok, true, p.error);
  assert.deepEqual(order, ["build", "preview"], "the second waits for the first");
  assert.equal(kit.queues.size, 0, "nothing left queued");
});

test("a preview build writes the live canvas: the page as built, every board block tagged, served from the workspace", { skip: !kitReady && "no kit tools here", timeout: 600000 }, async () => {
  const Cv = require("../lib/canvas");
  const s = sampleWorkspace();
  const kit = new K.Kit({ settings: {} });
  const p = await kit.preview(s.ws, s.design, "sheet");
  assert.equal(p.ok, true, p.error);
  assert.equal(p.canvas, ".prism/studio/preview/sheet.canvas.html");
  await kit.boards(s.ws, s.design, ["sheet"]);
  const dir = path.join(s.ws, s.design);
  const cv = Cv.load(s.ws, dir, "sheet");
  assert.ok(cv.exists && cv.fresh, "the canvas is there and as new as the format file");
  const board = JSON.parse(fs.readFileSync(path.join(dir, "wire", "sheet", "wire.json"), "utf8"));
  const tagged = new Set([...cv.html.matchAll(/data-pb="([^"]+)"/g)].flatMap(m => m[1].split(" ")));
  assert.deepEqual(board.blocks.map(b => b.id).filter(id => !tagged.has(id)), [], "every board block is on the page under its id");
  assert.ok(cv.meta.paged && cv.meta.pages >= 1 && cv.meta.page.height > 1000, `a paged sheet with its geometry: ${JSON.stringify(cv.meta.page)}`);
  assert.doesNotMatch(cv.css + cv.html, /(^|[^p])file:\/\//, "no file:// address is left for the page to reach");
  assert.match(cv.css, /pfile:\/\/ws\/\.prism-kit\//, "the brand's fonts and assets come from the workspace's kit");
  fs.writeFileSync(path.join(dir, "formats", "sheet.md"), fs.readFileSync(path.join(dir, "formats", "sheet.md"), "utf8") + "\n");
  assert.equal(Cv.load(s.ws, dir, "sheet").fresh, false, "an edit since the build makes the canvas out of date");
});

test("the live canvas loader keeps the page inside the workspace", () => {
  const Cv = require("../lib/canvas");
  const ws = W.createWorkspace(tmp()), slug = W.createPiece(ws, { title: "Canvas" }), dir = path.join(ws, slug);
  const outside = tmp();
  fs.mkdirSync(path.join(ws, ".prism-kit", "fonts"), { recursive: true });
  fs.writeFileSync(path.join(ws, ".prism-kit", "brand.css"), `@font-face{src:url("./fonts/a.woff2")}.logo{background:url("${url.pathToFileURL(path.join(ws, ".prism-kit", "logo.png"))}")}.x{background:url("${url.pathToFileURL(path.join(outside, "x.png"))}")}.d{background:url("data:image/png;base64,AAAA")}`);
  fs.writeFileSync(path.join(outside, "evil.css"), "body{color:red}");
  fs.writeFileSync(path.join(dir, "formats", "sheet.md"), "---\ntitle: T\n---\n\nText.\n");
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${url.pathToFileURL(path.join(ws, ".prism-kit", "brand.css"))}"><link rel="stylesheet" href="${url.pathToFileURL(path.join(outside, "evil.css"))}"><style>@page{@bottom-left{content:"Brand · T"}}</style><meta name="prism-canvas" content="{&quot;paged&quot;:true,&quot;scale&quot;:0.9}"></head>`
    + `<body class="hero-small"><main><p data-pb="b00">Hi <img src="${url.pathToFileURL(path.join(dir, "formats", "images", "a b.jpg"))}"><img src="${url.pathToFileURL(path.join(outside, "y.jpg"))}"></p><div style="background-image: url(&quot;${url.pathToFileURL(path.join(dir, "bg.png"))}&quot;)"></div></main></body></html>`;
  fs.mkdirSync(path.join(dir, ".prism", "studio", "preview"), { recursive: true });
  fs.writeFileSync(Cv.canvasPath(dir, "sheet"), page);
  const cv = Cv.load(ws, dir, "sheet");
  assert.ok(cv.exists && cv.fresh);
  assert.deepEqual(cv.meta, { paged: true, scale: 0.9 });
  assert.match(cv.css, /url\("pfile:\/\/ws\/\.prism-kit\/fonts\/a\.woff2"\)/, "a stylesheet's own relative url is resolved against its folder");
  assert.match(cv.css, /url\("pfile:\/\/ws\/\.prism-kit\/logo\.png"\)/);
  assert.match(cv.css, /\.x\{background:none\}/, "a file outside the workspace is dropped");
  assert.match(cv.css, /data:image\/png;base64,AAAA/, "data addresses stay");
  assert.doesNotMatch(cv.css, /color:red/, "a stylesheet outside the workspace isn't read");
  assert.match(cv.css, /@bottom-left\{content:"Brand · T"\}/, "the page's own style blocks come along");
  assert.match(cv.html, new RegExp(`src="pfile://ws/${slug}/formats/images/a%20b\\.jpg"`));
  assert.doesNotMatch(cv.html, /y\.jpg/, "a picture outside the workspace loses its address");
  assert.match(cv.html, new RegExp(`url\\(&quot;pfile://ws/${slug}/bg\\.png&quot;\\)`));
  assert.deepEqual(cv.bodyAttrs, [["class", "hero-small"]]);
  assert.deepEqual(cv.htmlAttrs, [["lang", "en"]]);
});

test("words retyped on the page find their place on the board through the page's typography", async () => {
  const { place, fold } = await import("../ui/transfer.js");
  const apply = (t, h) => h ? t.slice(0, h.start) + h.text + t.slice(h.end) : null;
  assert.equal(apply("as soon as it's drafted.", place("as soon as it's drafted.", "as soon as it’s drafted.", "as soon as it’s ready.")), "as soon as it's ready.", "curly on the page, straight on the board: the board keeps its own");
  assert.equal(apply("A slow start -- one team...", place("A slow start -- one team...", "A slow start – one team…", "A slow start – two teams…")), "A slow start -- two teams...", "dashes and ellipses too");
  assert.equal(apply("Schedule a demo.", place("Schedule a demo.", "Schedule a demo.", "Schedule a demo today.")), "Schedule a demo today.", "added at the end");
  assert.equal(apply("Book here. Book here.", place("Book here. Book here.", "Book here.", "Book now.")), null, "words that appear twice with nothing around them to tell them apart aren't guessed at");
  assert.equal(place("Same words.", "Same words.", "Same words."), null, "no change, no edit");
  assert.equal(fold("a   b").text, "a b");
});

test("sign-off follows the words: a reused version number with other words needs approval, restored words don't", () => {
  const s = sampleWorkspace();
  const dir = path.join(s.ws, s.approved), f = path.join(dir, "content.md");
  const v2 = fs.readFileSync(f, "utf8");
  W.ensureBaseline(dir);
  const by = () => W.listPieces(s.ws).pieces.find(x => x.slug === s.approved);
  assert.equal(by().needsSignoff, false);
  // The same words with only bookkeeping changed: still approved.
  fs.writeFileSync(f, v2.replace(/^version: .*$/m, "version: 3"));
  assert.equal(by().needsSignoff, false, "a version bump alone isn't a change to the words");
  // Different words at the approved version number: needs approval.
  fs.writeFileSync(f, v2.replace("Cedar Hollow Family Services is", "Cedar Hollow Family Services, a county partner, is"));
  assert.equal(by().needsSignoff, true, "other words under the same version number need approval");
  assert.ok(by().sinceApproval.length >= 1);
  // Back to the approved words (a restore): approved again.
  fs.writeFileSync(f, v2);
  assert.equal(by().needsSignoff, false);
});

test("comments: an unreadable file is set aside, not written over", () => {
  const Cm = require("../lib/comments");
  const dir = tmp();
  Cm.add(dir, { target: { kind: "words", anchor: "First paragraph" }, text: "One", author: "A" });
  assert.equal(Cm.list(dir).length, 1);
  fs.writeFileSync(path.join(dir, ".prism", "studio-comments.json"), "{ not json");
  assert.deepEqual(Cm.list(dir), [], "reading a broken file shows nothing");
  Cm.add(dir, { target: { kind: "words", anchor: "Second" }, text: "Two", author: "B" });
  const kept = fs.readdirSync(path.join(dir, ".prism")).filter(n => /unreadable/.test(n));
  assert.equal(kept.length, 1, "the broken file is kept beside the new one");
  assert.equal(Cm.list(dir).length, 1);
  assert.throws(() => Cm.add(dir, { target: { kind: "words", anchor: "" }, text: "x" }), /pinned/);
});

test("exported folders keep their references after names are tidied", () => {
  const src = path.join(tmp(), "maple-ridge-social"), dst = path.join(tmp(), "out");
  write(path.join(src, "maple-ridge-social-social-quote.png"), "png");
  write(path.join(src, "maple-ridge-social-captions.md"), "![](maple-ridge-social-social-quote.png)\n");
  K.copyClean(src, dst);
  assert.ok(fs.existsSync(path.join(dst, "maple-ridge-social-quote.png")));
  assert.equal(fs.readFileSync(path.join(dst, "maple-ridge-social-captions.md"), "utf8"), "![](maple-ridge-social-quote.png)\n");
});

test("named versions outlive the automatic ones", () => {
  const H = require("../lib/history");
  const s = sampleWorkspace();
  const dir = path.join(s.ws, s.approved);
  const named = H.snapshot(dir, "Sent to Dana", "named");
  for (let i = 0; i < 65; i++) H.snapshot(dir, `Before edit ${i}`, "design");
  const ids = H.list(dir).map(h => h.id);
  assert.ok(ids.includes(named), "the named version is still kept");
  assert.equal(H.list(dir).filter(h => h.kind !== "named").length, 60);
});

test("a piece with nothing drafted yet still gets a version before Claude's first turn, and going back to it undoes the draft", () => {
  const H = require("../lib/history");
  const ws = W.createWorkspace(tmp());
  const slug = W.createPiece(ws, { title: "Barrier to entry", notes: "Only material so far." });
  const dir = path.join(ws, slug);
  assert.deepEqual(H.tracked(dir), [], "no words, claims or formats yet");
  const id = H.snapshot(dir, "Before: draft this", "claude");
  assert.ok(fs.existsSync(path.join(H.histDir(dir), id, "meta.json")), "the version is written even with no files to copy");
  assert.deepEqual(H.list(dir).find(h => h.id === id).files, []);
  fs.writeFileSync(path.join(dir, "content.md"), "---\ntitle: Barrier\n---\n\nDraft.\n");
  fs.writeFileSync(path.join(dir, "formats", "sheet.md"), "---\ntitle: Barrier\n---\n\nDraft.\n");
  H.restore(dir, id);
  assert.ok(!fs.existsSync(path.join(dir, "formats", "sheet.md")), "a format made after it is set aside");
  assert.ok(H.list(dir).some(h => h.kind === "restore" && h.files.includes("content.md")), "and the draft is kept in the safety copy");
});

test("a re-export moves the format's earlier files to Superseded and copies only this build's files", { skip: !kitReady && "no kit tools here", timeout: 600000 }, async () => {
  const s = sampleWorkspace();
  const kit = new K.Kit({ settings: {} });
  const dest = path.join(tmp(), "Exports");
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, `${s.design}-sheet-v1.pdf`), "old");
  const r = await kit.exportTo(s.ws, s.design, ["sheet"], dest, { print: true });
  assert.equal(r.ok, true);
  const now = fs.readdirSync(dest).sort();
  assert.ok(now.includes(`${s.design}-sheet-v2.pdf`) && now.includes(`${s.design}-sheet-v2-print.pdf`), now.join(", "));
  assert.deepEqual(fs.readdirSync(path.join(dest, "Superseded")), [`${s.design}-sheet-v1.pdf`]);
});

test("a piece whose words changed after approval is not shown as finished", () => {
  const s = sampleWorkspace();
  const dir = path.join(s.ws, s.design), f = path.join(dir, "content.md");
  W.ensureBaseline(dir);
  const fmt = W.listPieces(s.ws).pieces.find(x => x.slug === s.design).formats;
  write(path.join(dir, ".prism", "state.json"), JSON.stringify({ exports: Object.fromEntries(fmt.map(x => [x.name, { content_version: 3, at: new Date().toISOString(), format_sha: "x" }])) }));
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^version: .*$/m, "version: 3").replace("Cedar Hollow Family Services is", "Cedar Hollow, a county partner, is"));
  const p = W.listPieces(s.ws).pieces.find(x => x.slug === s.design);
  assert.equal(p.needsSignoff, true);
  assert.notEqual(p.stage, "exported");
  assert.equal(p.exportedUnapproved, true);
});

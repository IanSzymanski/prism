// A screenshot tour of Studio for reviews and docs: a workspace with pieces at every stage (real builds from the kit, so
// thumbnails and previews are the real files), then the app driven through the everyday workflows, one screenshot each,
// with a caption written for someone who has never seen Prism. A stand-in claude answers like Prism would.
// Usage: xvfb-run -a node test/tour.js <out dir>      (writes NN-name.png and captions.json)
const { _electron: electron } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const W = require("../lib/workspace");
const { Kit } = require("../lib/kit");

const ROOT = path.join(__dirname, "..", "..");
const SAMPLE = path.join(ROOT, "plugin", "prism", "skills", "prism-produce", "kit", "brands", "case-amplify", "tutorial");
const FIX = path.join(ROOT, "fixtures");
const OUT = path.resolve(process.argv[2] || "tour");
const W_ = 1440, H_ = 900;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "prism-tour-"));
const captions = [];

function quick(ws, slug, title, fixture, name, extra = {}) {
  const s = W.createPiece(ws, { title, slug, ...extra });
  fs.copyFileSync(path.join(FIX, fixture), path.join(ws, s, "formats", `${name}.md`));
  if (fs.existsSync(path.join(FIX, "images"))) fs.cpSync(path.join(FIX, "images"), path.join(ws, s, "formats", "images"), { recursive: true });
  return s;
}

async function workspace() {
  const ws = W.createWorkspace(path.join(tmp(), "Prism"));
  fs.mkdirSync(ws, { recursive: true });
  // A case study in design, built: approved words, three formats.
  const ch = W.createPiece(ws, { title: "Cedar Hollow case study", slug: "cedar-hollow", files: [path.join(SAMPLE, "notes.md")] });
  const dir = path.join(ws, ch);
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved.md"), path.join(dir, "content.md"));
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved-claims.md"), path.join(dir, "claims.md"));
  for (const f of ["sheet", "deck", "carousel"]) fs.copyFileSync(path.join(SAMPLE, "draft", "formats", f + ".md"), path.join(dir, "formats", f + ".md"));
  fs.cpSync(path.join(SAMPLE, "images"), path.join(dir, "formats", "images"), { recursive: true });
  fs.cpSync(path.join(SAMPLE, "images"), path.join(dir, "images"), { recursive: true });
  // The same client, a second piece still in proof, with the reviewer's flags.
  const sup = W.createPiece(ws, { title: "Cedar Hollow: what supervisors saw", slug: "cedar-hollow-supervisors", files: [path.join(SAMPLE, "notes.md")] });
  const draft = fs.readFileSync(path.join(SAMPLE, "draft", "content.md"), "utf8").replace(/^title: .*$/m, "title: What *supervisors* saw at Cedar Hollow");
  fs.writeFileSync(path.join(ws, sup, "content.md"), draft);
  fs.copyFileSync(path.join(SAMPLE, "draft", "claims.md"), path.join(ws, sup, "claims.md"));
  fs.cpSync(path.join(SAMPLE, "images"), path.join(ws, sup, "images"), { recursive: true });
  // Quick pieces from the kit's fixtures, in both brands, built.
  const brief = quick(ws, "paperwork-brief", "The paperwork problem", "sheet-paperwork-brief.md", "sheet");
  const broch = quick(ws, "maple-ridge-brochure", "Maple Ridge services brochure", "brochure.md", "brochure");
  const card = quick(ws, "open-house-card", "Spring open house card", "5x7.md", "5x7");
  const news = quick(ws, "partner-newsletter", "Partner newsletter, December", "html-email-newsletter.md", "html-email");
  const soc = quick(ws, "maple-ridge-social", "Maple Ridge launch posts", "social.md", "social");
  const deck = quick(ws, "maple-ridge-deck", "How Maple Ridge cut intake to 2 days", "deck.md", "deck");
  // Material only: nothing drafted yet.
  W.createPiece(ws, { title: "Riverside clinic launch", slug: "riverside-launch", notes: "Riverside opens its second clinic on March 2. New hours 7 to 7, walk-ins welcome, Spanish-speaking staff on every shift. Quote from Dr. Alvarez: we built this for the families who couldn't get here before.", outputs: ["social", "html-email"] });

  const kit = new Kit({ settings: {} });
  const builds = [[ch, "sheet"], [ch, "carousel"], [brief, "sheet"], [broch, "brochure"], [card, "5x7"], [news, "html-email"], [soc, "social"]];
  for (const [slug, name] of builds) {
    const r = await kit.build(ws, slug, name, () => {}).catch(e => ({ ok: false, error: e.message }));
    console.log("built", slug, name, r.ok ? "ok" : "FAILED " + (r.error || r.step));
  }
  await kit.boards(ws, ch, ["sheet", "deck", "carousel"]);
  // A teammate's comments, as they'd be after a review pass: one on the words, one on the sheet's closing card.
  const at = new Date(Date.now() - 3 * 3600e3).toISOString();
  fs.mkdirSync(path.join(dir, ".prism"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".prism", "studio-comments.json"), JSON.stringify([
    { id: "c1", target: { kind: "words", anchor: "Cedar Hollow Family Services is a mid-sized family services agency covering three rural counties." }, author: "Priya Shah", at, text: "Can we say how many caseworkers up front? Readers skim this part.", replies: [], resolved: false },
    { id: "c2", target: { kind: "layout", format: "sheet", block: "b14", anchor: "Case Amplify See it with your team", label: "Closing card" }, author: "Priya Shah", at, text: "Could the closing card sit centered? It feels heavy full width.", replies: [{ author: "Jordan Lee", at, text: "Agree, and keep the QR code." }], resolved: false },
  ], null, 1));
  W.updateOrg(ws, { type: "pin", slug: ch });
  const q4 = W.updateOrg(ws, { type: "collection.create", name: "Q4 case studies" }).result;
  for (const s of [ch, sup, deck]) W.updateOrg(ws, { type: "collection.add", id: q4, slug: s });
  const po = W.updateOrg(ws, { type: "collection.create", name: "Partner outreach" }).result;
  for (const s of [news, card, soc]) W.updateOrg(ws, { type: "collection.add", id: po, slug: s });
  // Touch pieces so "recent" reads naturally.
  const now = Date.now() / 1000;
  [[ch, 600], [sup, 3600], [news, 7200], [soc, 20000], [card, 90000], [broch, 200000], [brief, 400000], [deck, 600000]].forEach(([s, age]) => {
    for (const f of fs.readdirSync(path.join(ws, s))) { try { fs.utimesSync(path.join(ws, s, f), now - age, now - age); } catch { /* skip */ } }
    fs.utimesSync(path.join(ws, s), now - age, now - age);
  });
  return ws;
}

function fakeClaude() {
  const bin = path.join(tmp(), "claude");
  fs.writeFileSync(bin, `#!/usr/bin/env node
if (process.argv.includes("--version")) { console.log("2.1.333 (Claude Code)"); process.exit(0); }
let input = ""; process.stdin.on("data", d => input += d); process.stdin.on("end", () => {
  const out = o => process.stdout.write(JSON.stringify(o) + "\\n");
  const tool = (name, input) => out({ type: "assistant", message: { content: [{ type: "tool_use", id: name + Math.random(), name, input }] } });
  out({ type: "system", subtype: "init", session_id: "tour" });
  tool("Skill", { skill: "prism:prism-produce" });
  tool("Read", { file_path: process.cwd() + "/cedar-hollow/content.md" });
  tool("Edit", { file_path: process.cwd() + "/cedar-hollow/content.md" });
  tool("Edit", { file_path: process.cwd() + "/cedar-hollow/formats/sheet.md" });
  tool("Bash", { command: "bash .prism-kit/run.sh wire formats/sheet.md formats/deck.md formats/carousel.md --out wire" });
  const fs = require("fs");
  const path = require("path");
  const files = ["cedar-hollow/content.md", ...fs.readdirSync("cedar-hollow/formats").filter(f => f.endsWith(".md")).map(f => path.join("cedar-hollow/formats", f))];
  for (const f of files) { try { fs.writeFileSync(f, fs.readFileSync(f, "utf8").split("How *Cedar Hollow* got its afternoons back").join("Afternoons back at *Cedar Hollow*").split("How Cedar Hollow got its *afternoons* back").join("*Afternoons* back at Cedar Hollow")); } catch {} }
  out({ type: "assistant", message: { content: [{ type: "text", text: "Done. The headline now reads \\u201cAfternoons back at Cedar Hollow\\u201d: five words instead of seven, about a quarter shorter. It is updated on the sheet, the deck and the carousel. Check it on the Words tab and approve v3 there when it reads right; the files are rebuilt from the approved words." }] } });
  out({ type: "result", is_error: false, session_id: "tour", total_cost_usd: 0.11 });
});`);
  fs.chmodSync(bin, 0o755);
  return bin;
}

async function launch(env) {
  const app = await electron.launch({ executablePath: require("electron"), args: [path.join(__dirname, ".."), "--no-sandbox"], env: { ...process.env, PRISM_STUDIO_TEST: "1", ...env } });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(w, h); win.center(); }, [W_, H_]);
  await page.waitForTimeout(500);
  return { app, page };
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  let n = 0;
  const shot = async (page, name, title, caption) => {
    const file = `${String(++n).padStart(2, "0")}-${name}.png`;
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, file) });
    captions.push({ file, title, caption });
  };

  // First run: no workspace yet.
  {
    const ud = tmp();
    const { app, page } = await launch({ PRISM_STUDIO_USER_DATA: ud });
    await page.waitForSelector(".welcome");
    await shot(page, "first-run", "First launch", "The first thing you see after installing. Nothing is set up yet: you pick where your work lives.");
    await app.close();
  }

  const ws = await workspace();
  const ud = tmp();
  fs.writeFileSync(path.join(ud, "settings.json"), JSON.stringify({ claudePath: fakeClaude(), name: "Alex Rivera" }));
  const { app, page } = await launch({ PRISM_STUDIO_USER_DATA: ud, PRISM_STUDIO_WORKSPACE: ws });
  try {
    await page.waitForSelector(".card");
    await page.waitForFunction(() => /Case Amplify/.test(document.querySelector(".side").textContent), null, { timeout: 30000 });
    // Pieces without a picture yet get one in the background; the library is shown once they have.
    await page.waitForFunction(() => [...document.querySelectorAll(".card")].filter(c => !c.querySelector("img")).length <= 1, null, { timeout: 90000 }).catch(() => {});
    await shot(page, "library", "Library", "A workspace with nine pieces at different stages (in proof, in design, built). Thumbnails are the real built files.");
    await page.click("[data-act=layout][data-v=list]");
    await shot(page, "library-list", "Library, list view", "The same library as a list.");
    await page.click("[data-act=layout][data-v=grid]");
    await page.click("[data-act=filter][data-type=collection]");
    await shot(page, "collection", "A collection", "Clicked the collection 'Q4 case studies' in the sidebar.");
    await page.click("[data-act=filter][data-type=all]");
    await page.fill("#q", "maple");
    await page.waitForSelector("#results .res");
    await shot(page, "search", "Search", "Typed 'maple' in the search box at the top.");
    await page.keyboard.press("Escape");
    await page.fill("#q", "");
    await page.click(".card[data-slug=maple-ridge-brochure]", { button: "right" });
    await shot(page, "context-menu", "Right-click a piece", "Right-clicked a card in the library.");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".ctx", { state: "detached" });
    await page.click(".top [data-act=new-piece]");
    await page.fill("#np-title", "Riverside clinic opening");
    await page.click('#np-type .opt[data-v="Announcement"]');
    await page.click('.opt[data-out="social"]');
    await page.click('.opt[data-out="html-email"]');
    await page.fill("#np-aud", "Families in the Riverside neighborhood");
    await page.fill("#np-notes", "Riverside opens its second clinic on March 2. New hours 7 to 7, walk-ins welcome, Spanish-speaking staff on every shift.");
    await shot(page, "new-piece", "Starting a new piece", "Clicked New piece and filled in the form (not submitted yet).");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".dialog", { state: "detached" });
    await page.click(".card[data-slug=cedar-hollow]");
    await page.waitForSelector(".phead h1");
    await page.waitForSelector(".fcard");
    await shot(page, "piece", "Opening a piece", "Opened the Cedar Hollow case study from the library.");
    await page.click(".tabs button[data-v=formats]");
    await page.waitForSelector(".fcard .fth img");
    await shot(page, "piece-formats", "Its formats", "The Formats tab of the same piece.");
    await page.fill("#say", "Make the headline shorter.");
    await page.click("[data-act=send]");
    await page.waitForSelector(".changes", { timeout: 20000 });
    await page.waitForFunction(() => /not approved/.test(document.querySelector(".phead").textContent), null, { timeout: 15000 });
    // The formats' pictures rebuild from the changed files; wait as a person would for them to settle.
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => !document.querySelector(".fth .upd"), null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await shot(page, "assistant", "Asking for a change", "Typed a change request in the assistant panel on the right and sent it.");

    await page.click(".tabs button[data-v=words]");
    await page.waitForSelector(".sincebox");
    await shot(page, "words-changed", "The words after a change", "Opened the Words tab after the assistant's change.");
    await page.click("[data-act=compare-approved]");
    await page.waitForSelector(".diff");
    await shot(page, "compare", "Comparing versions", "Clicked Compare with v2 on the Words tab.");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".dialog", { state: "detached" });
    await page.evaluate(() => { const t = document.querySelector(".cthread"); if (t) t.scrollIntoView({ block: "center" }); });
    await page.waitForTimeout(300);
    await shot(page, "comments", "A comment on the words", "Scrolled to a paragraph a teammate commented on.");
    await page.click(".cthread [data-cm=reply]");
    await page.keyboard.type("Added the 38 caseworkers to the first sentence. Does that work?");
    await page.click(".cthread .ccomp [data-cm=post]");
    await page.waitForFunction(() => document.querySelectorAll(".cthread .cmsg").length >= 2, null, { timeout: 10000 });
    await page.click(".approvebar [data-act=signoff]");
    await page.waitForFunction(() => !document.querySelector(".sincebox"), null, { timeout: 10000 });
    await page.evaluate(() => { document.querySelector("#content").scrollTop = 0; });
    await shot(page, "approved", "Approving the change", "Replied to the comment, then clicked Approve v3 at the bottom of the Words tab.");

    await page.click("[data-act=back]");
    await page.click(".card[data-slug=cedar-hollow-supervisors]");
    await page.waitForSelector(".phead h1");
    await page.click(".tabs button[data-v=words]");
    await page.waitForSelector(".doc .flag");
    await page.click("[data-act=check-next]");
    await page.waitForTimeout(500);
    await shot(page, "proof", "Proofing the words", "Opened a piece that is waiting for approval, went to its Words tab and clicked the down arrow beside “1 of 3 checks”.");

    await page.click("[data-act=back]");
    await page.click(".card[data-slug=cedar-hollow]");
    await page.waitForSelector(".pacts .btn");
    await page.click(".pacts [data-act=design]");
    await page.waitForSelector(".stage .abh.live:not([hidden]) .frame.live iframe", { timeout: 180000 });
    const saved = () => page.waitForFunction(() => { const s = document.querySelector("#d-status"); return s && s.className === "saved"; }, null, { timeout: 90000 });
    await saved();
    await page.waitForSelector(".lays .lay", { timeout: 20000 });
    // Design mode shows the page as built; the board underneath takes every edit.
    const board = page.frameLocator(".stage .frame.live iframe");
    const rebuilt = () => page.waitForFunction(() => { const p = document.querySelector(".livepill"); return p && p.hidden; }, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    await shot(page, "design", "Design mode", "Clicked Open design mode on the piece. The canvas is the sheet as it builds, on its two pages.");
    await board.locator('[data-pb~="b14"]').first().click({ position: { x: 30, y: 20 } });
    await page.waitForSelector("#d-vars .seg", { timeout: 20000 });
    await page.evaluate(() => { const c = document.querySelector("#d-com"); if (c) c.scrollIntoView({ block: "nearest" }); });
    await shot(page, "design-select", "Selecting a block", "Clicked the closing card at the bottom of the page.");
    await page.click('#d-vars [data-k="style"][data-v="centered"]');
    await saved();
    await page.waitForSelector('#d-vars [data-k="style"][data-v="centered"].on', { timeout: 30000 });
    await rebuilt();
    const img = board.locator(".prism-mast__media img").first();
    if (await img.count()) {
      await img.click();
      await page.waitForSelector(".imgprev", { timeout: 15000 });
      await page.waitForTimeout(800);
      await shot(page, "design-picture", "A picture", "Clicked the photo at the top of the sheet.");
    }
    await board.locator('[data-pb~="b03"]').first().click({ position: { x: 20, y: 10 } });
    await page.click(".insp [data-d=down]");
    await saved();
    await rebuilt();
    await board.locator('[data-pb~="b02"]').first().dblclick();
    await page.keyboard.press("End");
    await page.keyboard.type(" Every county now has a supervisor on call.");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /Saved/.test(document.querySelector("#d-status").textContent), null, { timeout: 90000 });
    await rebuilt();
    await shot(page, "design-edited", "Changing the layout", "Set the closing card to Centered, moved 'The problem' heading down, then double-clicked a paragraph and added a sentence.");
    await page.click('#d-mode [data-v="split"]');
    await page.waitForSelector(".pdfpage canvas", { timeout: 90000 });
    await page.waitForFunction(() => !document.querySelector(".pvbody.stale"), null, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await board.locator('[data-pb~="b02"]').first().click({ position: { x: 20, y: 10 } });
    await page.waitForTimeout(1200);
    await shot(page, "design-split", "Seeing the real file", "Clicked Split in the toolbar, then clicked a paragraph on the left.");
    await page.click('#d-tabs button[data-v="carousel"]');
    await saved();
    await page.click('#d-mode [data-v="preview"]');
    await page.waitForSelector(".pvframes img", { timeout: 120000 });
    await page.waitForTimeout(800);
    await shot(page, "design-carousel", "A multi-panel format", "Switched to the Carousel tab and clicked Preview.");
    await page.click('#d-mode [data-v="edit"]');
    await page.waitForTimeout(800);
    await shot(page, "design-carousel-edit", "Its panels", "Clicked Edit on the carousel: its panels side by side as they build, to scroll through.");
    await page.click("[data-d=export]");
    await page.waitForSelector(".xrow");
    await page.click('#x-preset [data-v="press"]');
    await page.waitForTimeout(400);
    await shot(page, "export", "Exporting", "Clicked Export… in design mode, then the Commercial print preset.");
    await page.click('#x-preset [data-v="handoff"]');
    await page.click("#x-go");
    await page.waitForSelector(".task.ok, .task.bad", { timeout: 300000 });
    await page.waitForTimeout(600);
    await shot(page, "export-done", "After exporting", "Chose the Hand-off preset and clicked Export anyway.");
    await page.click("[data-d=back]");
    await page.waitForSelector(".phead h1");
    await page.click(".tabs button[data-v=files]");
    await page.waitForSelector(".files");
    await shot(page, "files", "The piece's files", "Opened the Files tab.");
    await page.click(".tabs button[data-v=history]");
    await page.waitForSelector(".ver");
    await shot(page, "history", "History", "Opened the History tab.");

    await page.click("[data-act=settings]");
    await page.waitForSelector(".stabs");
    await shot(page, "settings", "Settings", "Opened Settings from the sidebar.");
    await page.keyboard.press("Escape");

    await page.emulateMedia({ colorScheme: "dark" });
    await page.click("[data-act=back]");
    await page.waitForSelector(".card");
    await page.waitForTimeout(800);
    await shot(page, "dark-library", "Dark mode", "The library with the computer set to dark mode.");
    await page.click(".card[data-slug=cedar-hollow]");
    await page.waitForSelector(".pacts .btn");
    await page.click(".pacts [data-act=design]");
    await page.waitForSelector(".stage .abh.live:not([hidden]) .frame.live iframe", { timeout: 180000 });
    await saved();
    await page.click('#d-mode [data-v="split"]');
    await page.waitForSelector(".pdfpage canvas", { timeout: 90000 });
    await page.waitForTimeout(2500);
    await shot(page, "dark-design", "Design mode, dark", "Design mode in Split view with the computer set to dark mode.");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "zz-failure.png") }).catch(() => {});
    console.error("tour stopped:", e.message.split("\n")[0], "\nworkspace:", ws);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(OUT, "captions.json"), JSON.stringify(captions, null, 1));
    await app.close();
  }
  console.log(`tour: ${captions.length} screenshots in ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });

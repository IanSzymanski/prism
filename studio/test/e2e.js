// Drives the real app: a workspace with sample pieces, the library, search, a piece, design mode on the real page (move,
// retype, drag, a brand style, save through the kit's read-back), a build, a new piece, a collection, opening a file from elsewhere and a Claude turn (a
// stand-in claude that speaks stream-json). Run under a display: xvfb-run -a node test/e2e.js
// PRISM_STUDIO_SHOTS=<dir> keeps a screenshot of each screen.
const { _electron: electron } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path");
const assert = require("node:assert/strict");
const W = require("../lib/workspace");

const SAMPLE = path.join(__dirname, "..", "..", "plugin", "prism", "skills", "prism-produce", "kit", "brands", "case-amplify", "tutorial");
const SHOTS = process.env.PRISM_STUDIO_SHOTS;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "prism-e2e-"));

function workspace() {
  const ws = W.createWorkspace(tmp());
  const design = W.createPiece(ws, { title: "Cedar Hollow", slug: "cedar-hollow" });
  const dir = path.join(ws, design);
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved.md"), path.join(dir, "content.md"));
  fs.copyFileSync(path.join(SAMPLE, "draft", "approved-claims.md"), path.join(dir, "claims.md"));
  for (const f of ["sheet", "deck", "carousel"]) fs.copyFileSync(path.join(SAMPLE, "draft", "formats", f + ".md"), path.join(dir, "formats", f + ".md"));
  fs.cpSync(path.join(SAMPLE, "images"), path.join(dir, "formats", "images"), { recursive: true });
  fs.cpSync(path.join(SAMPLE, "images"), path.join(dir, "images"), { recursive: true });
  fs.copyFileSync(path.join(SAMPLE, "notes.md"), path.join(dir, "source", "notes.md"));
  const draft = W.createPiece(ws, { title: "Harbor Point draft", files: [path.join(SAMPLE, "notes.md")] });
  fs.copyFileSync(path.join(SAMPLE, "draft", "content.md"), path.join(ws, draft, "content.md"));
  fs.copyFileSync(path.join(SAMPLE, "draft", "claims.md"), path.join(ws, draft, "claims.md"));
  W.createPiece(ws, { title: "Spring open house invite", notes: "Open house on April 9, 5 to 7 pm, at the Riverside office.", outputs: ["5x7"] });
  return ws;
}

function fakeClaude() {
  const bin = path.join(tmp(), "claude");
  fs.writeFileSync(bin, `#!/usr/bin/env node
if (process.argv.includes("--version")) { console.log("9.9.9 (Claude Code)"); process.exit(0); }
let input = ""; process.stdin.on("data", d => input += d); process.stdin.on("end", () => {
  const out = o => process.stdout.write(JSON.stringify(o) + "\\n");
  out({ type: "system", subtype: "init", session_id: "e2e" });
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Skill", input: { skill: "prism:prism-produce" } }] } });
  setTimeout(() => {
    out({ type: "assistant", message: { content: [{ type: "text", text: "Got it: " + input.split("\\n")[0].slice(0, 80) }] } });
    out({ type: "result", is_error: false, session_id: "e2e", total_cost_usd: 0.02 });
  }, 300);
});`);
  fs.chmodSync(bin, 0o755);
  return bin;
}


// Playwright's drag emulation doesn't reach Electron windows, so drags send the events a real one sends, through the app's handlers.
async function drag(target, fromSel, toSel, where = "before") {
  await target.evaluate(([a, b, w]) => {
    const fromEl = document.querySelector(a), toEl = document.querySelector(b), dt = new DataTransfer();
    const r = toEl.getBoundingClientRect(), y = w === "before" ? r.top + 3 : r.bottom - 3;
    fromEl.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
    toEl.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 10, clientY: y }));
    toEl.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 10, clientY: y }));
    toEl.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 10, clientY: y }));
    fromEl.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
  }, [fromSel, toSel, where]);
}

(async () => {
  const ws = workspace();
  const userData = tmp();
  fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ claudePath: fakeClaude() }));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const app = await electron.launch({
    executablePath: require("electron"), args: [path.join(__dirname, ".."), "--no-sandbox"],
    env: { ...process.env, PRISM_STUDIO_TEST: "1", PRISM_STUDIO_USER_DATA: userData, PRISM_STUDIO_WORKSPACE: ws },
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) errors.push(m.text()); });
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };
  const step = (n) => console.log("·", n);
  try {
    step("library");
    await page.waitForSelector(".card", { timeout: 20000 });
    assert.equal(await page.locator(".card").count(), 3);
    await page.waitForFunction(() => document.querySelector(".side") && /Case Amplify/.test(document.querySelector(".side").textContent), null, { timeout: 30000 });
    await shot("01-library");

    step("search");
    await page.fill("#q", "41%");
    await page.waitForSelector("#results .res");
    assert.ok(await page.locator("#results h5", { hasText: "In the words" }).count());
    await shot("02-search");
    await page.keyboard.press("Escape");

    step("piece");
    await page.click(".card[data-slug=cedar-hollow]");
    await page.waitForSelector(".phead h1");
    assert.match(await page.textContent(".phead h1"), /Cedar Hollow/);
    await page.waitForSelector(".fcard");
    assert.equal(await page.locator(".fcard").count(), 3);
    await shot("03-piece");

    step("layout fills the window and scrolls");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 640));
    await page.waitForTimeout(400);
    const lay = await page.evaluate(() => {
      const c = document.querySelector(".content");
      c.scrollTop = 300;
      return { shell: document.querySelector(".shell").getBoundingClientRect().height, win: innerHeight, page: document.documentElement.scrollHeight, overflow: c.scrollHeight - c.clientHeight, scrolled: c.scrollTop };
    });
    assert.equal(Math.round(lay.shell), lay.win, "the app fills the window to the bottom");
    assert.ok(lay.page <= lay.win, "the page itself never scrolls; its panes do");
    assert.ok(lay.overflow > 0 && lay.scrolled > 0, "a piece taller than the window scrolls");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1380, 880));
    await page.waitForTimeout(300);
    await page.click(".tabs button[data-v=words]");
    await page.waitForSelector(".doc h1");
    await page.waitForSelector("#claude .compose textarea");
    await shot("04-words");

    step("claude");
    await page.fill("#say", "Make the headline shorter.");
    await page.click("[data-act=send]");
    await page.waitForSelector(".msg.assistant", { timeout: 15000 });
    assert.match(await page.textContent(".msg.assistant"), /Got it: Make the headline shorter\./);
    await page.waitForFunction(() => !document.querySelector(".typing"), null, { timeout: 10000 });
    assert.ok(fs.existsSync(path.join(ws, "cedar-hollow", ".prism", "studio-chat.jsonl")));

    step("design mode: the sheet opens on the real page");
    await page.click(".pacts [data-act=design]");
    await page.waitForSelector(".stage .frame.board iframe", { timeout: 60000 });
    // The board is the model underneath; the page as built is what's shown and edited.
    const board = page.frameLocator(".stage .frame.board iframe"), live = page.frameLocator(".stage .frame.live iframe");
    const saved = () => page.waitForFunction(() => { const s = document.querySelector("#d-status"); return s && s.className === "saved"; }, null, { timeout: 90000 });
    // The real page is up to date when no notice is waiting over it.
    const rebuilt = () => page.waitForFunction(() => { const p = document.querySelector(".livepill"); const h = document.querySelector(".abh.live"); return p && p.hidden && h && !h.hidden; }, null, { timeout: 120000 });
    await page.waitForSelector(".stage .abh.live:not([hidden]) .frame.live iframe", { timeout: 180000 });
    await live.locator('[data-pb~="b03"]').first().waitFor({ timeout: 60000 });
    assert.equal(await page.getAttribute("#d-tabs button.on", "data-v"), "sheet", "design mode opens on the sheet");
    await saved();
    await rebuilt();
    assert.ok(await live.locator(".prism-mast .prism-mast__logo").count(), "the brand's real masthead, as the PDF has it");
    assert.equal(await live.locator("[data-studio-paper]").count(), 2, "on two sheets of paper, where the PDF breaks it");
    assert.match(await live.locator('[data-studio-foot="right"]').first().textContent(), /^1 \/ 2$/, "with the page numbers");
    assert.match(await live.locator('[data-studio-foot="left"]').first().textContent(), /Case Amplify · Cedar Hollow case study/, "and the footer line");
    assert.match(await live.locator('[data-pb~="meta.title"]').textContent(), /Cedar Hollow/, "the title is the board's title block");
    await shot("05-design");

    step("design mode: move a block on the page (autosaves)");
    const sheetFile = path.join(ws, "cedar-hollow", "formats", "sheet.md"), contentFile = path.join(ws, "cedar-hollow", "content.md");
    const before = fs.readFileSync(sheetFile, "utf8");
    await live.locator('[data-pb~="b03"]').first().click({ position: { x: 20, y: 10 } });
    await page.waitForSelector(".insp [data-d=down]");
    assert.ok(await live.locator('[data-pb~="b03"][data-studio-sel]').count(), "the block is selected on the page");
    await page.click(".insp [data-d=down]");
    await page.waitForFunction(() => /Saved · moved/.test(document.querySelector("#d-status").textContent), null, { timeout: 90000 });
    assert.notEqual(fs.readFileSync(sheetFile, "utf8"), before, "the move is in the format file");
    await rebuilt();
    await shot("06-design-saved");

    step("design mode: retype words on the page (into the layout and the approved words)");
    await live.locator('[data-pb~="b02"]').first().dblclick();
    await page.keyboard.press("End");
    await page.keyboard.type(" Every county now has a supervisor on call.");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /words updated everywhere/.test(document.querySelector("#d-status").textContent), null, { timeout: 90000 });
    assert.match(fs.readFileSync(sheetFile, "utf8"), /between visits\. Every county now has a supervisor on call\./);
    assert.match(fs.readFileSync(contentFile, "utf8"), /Every county now has a supervisor on call\./, "the approved words carry the edit too");
    { const c = fs.readFileSync(contentFile, "utf8"); assert.match(c, /^version: 3$/m, "a change to approved words is a new version"); assert.match(c, /v3 · design: .*supervisor on call/, "and it is recorded as a design-mode change"); }
    await rebuilt();
    assert.match(await live.locator('[data-pb~="b02"]').first().textContent(), /supervisor on call/, "the rebuilt page has the edit");
    assert.match(await board.locator('[data-block="b02"]').textContent(), /supervisor on call/, "and so does the board");
    await shot("07-design-edited");

    step("design mode: retyping across the page's typography (curly quotes in the page, straight in the file)");
    const steps = live.locator('[data-pb] li', { hasText: "as soon as it’s drafted" }).first();
    await steps.dblclick();
    await page.keyboard.press("End");
    await page.keyboard.type(" Every one.");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /words updated everywhere/.test(document.querySelector("#d-status").textContent), null, { timeout: 90000 });
    assert.match(fs.readFileSync(sheetFile, "utf8"), /as soon as it's drafted\. Every one\./, "the file keeps its straight quote");
    await rebuilt();
    // Undo takes a saved edit back out of the files, and the page rebuilds without it.
    await page.click("[data-d=undo]");
    await page.waitForFunction(() => /Undone/.test(document.querySelector("#d-status").textContent), null, { timeout: 60000 });
    assert.doesNotMatch(fs.readFileSync(sheetFile, "utf8"), /Every one\./, "undo takes the edit back out of the format file");
    assert.doesNotMatch(fs.readFileSync(contentFile, "utf8"), /Every one\./, "and out of the approved words");
    await rebuilt();
    assert.equal(await live.locator('[data-pb] li', { hasText: "Every one." }).count(), 0, "and the rebuilt page is without it");

    step("design mode: a brand style, then undo it");
    await live.locator('[data-pb~="b14"]').first().click({ position: { x: 30, y: 20 } });
    await page.waitForSelector('#d-vars [data-k="size"][data-v="small"]', { timeout: 20000 });
    await page.click('#d-vars [data-k="size"][data-v="small"]');
    await page.waitForSelector('#d-vars [data-k="size"][data-v="small"].on', { timeout: 60000 });
    assert.match(fs.readFileSync(sheetFile, "utf8"), /::: \{\.cta-card \.small\}/);
    await rebuilt();
    await page.click("[data-d=undo]");
    await page.waitForFunction(() => /Undone|All changes saved/.test(document.querySelector("#d-status").textContent), null, { timeout: 60000 });
    assert.doesNotMatch(fs.readFileSync(sheetFile, "utf8"), /\.cta-card \.small/, "undo puts the style back");
    await rebuilt();

    step("design mode: drag a block on the page and in Layers");
    await page.keyboard.press("Escape");
    const blocks = async () => board.locator("[data-wire-root] > [data-block]").evaluateAll(els => els.map(e => e.getAttribute("data-block")));
    const pageOrder = async () => live.locator("main [data-pb]").evaluateAll(els => els.filter(e => !e.parentElement.closest("[data-pb]")).map(e => e.getAttribute("data-pb")));
    const order = await blocks(), shownOrder = await pageOrder();
    const from = order.find(id => /^b\d\d$/.test(id) && id !== order[order.length - 1]);
    const last = order[order.length - 1];
    const frame = await (await page.$(".stage .frame.live iframe")).contentFrame();
    await drag(frame, `[data-pb~="${from}"]`, `[data-pb~="${last}"]`, "before");
    let after = await blocks();
    // A heading carries its section, so the moved group is the block and what follows it, landing just before the target.
    const group = after.slice(after.indexOf(from), after.indexOf(last));
    assert.ok(group.length >= 1 && after.indexOf(from) > order.indexOf(from), "dragging on the page moves the block down to where it was dropped");
    assert.deepEqual(group, order.slice(order.indexOf(from), order.indexOf(from) + group.length), "a section heading brings its blocks with it, in order");
    assert.deepEqual((await pageOrder()).filter(id => /^b\d\d$/.test(id)), after.filter(id => /^b\d\d$/.test(id)), "the page follows at once, before it saves");
    await page.click("[data-d=undo]");
    assert.deepEqual(await blocks(), order, "undo puts it back before it saves");
    assert.deepEqual(await pageOrder(), shownOrder, "on the page too");
    await drag(page, `#d-layers .ol[data-ol="${from}"]`, `#d-layers .ol[data-ol="${last}"]`, "after");
    after = await blocks();
    assert.notDeepEqual(after, order, "dragging in Layers reorders blocks");
    await page.click("[data-d=undo]");
    assert.deepEqual(await blocks(), order);
    await saved();

    step("design mode: the real file beside the page");
    await page.click('#d-mode [data-v="split"]');
    await page.waitForSelector(".pdfpage canvas", { timeout: 120000 });
    await page.waitForFunction(() => document.querySelectorAll(".pdfpage canvas").length >= 2, null, { timeout: 30000 });
    await live.locator('[data-pb~="b02"]').first().click({ position: { x: 20, y: 10 } });
    await page.waitForSelector(".pdfpage .pdfhl", { timeout: 15000 });
    await shot("08-split");
    await page.click('#d-mode [data-v="edit"]');

    step("design mode: a deck stays on the board");
    await page.click('#d-tabs [data-v="deck"]');
    await board.locator('[data-block="b00"]').waitFor({ timeout: 60000 });
    assert.ok(await page.locator(".stage .abh.live[hidden]").count() || !(await page.locator(".stage .abh.live").count()), "no live page for a deck");
    assert.ok(await page.locator(".stage .frame.board").isVisible(), "the board shows it");
    await page.click('#d-tabs [data-v="sheet"]');
    await page.waitForSelector(".stage .abh.live:not([hidden]) .frame.live iframe", { timeout: 60000 });

    step("back and export");
    await page.click("[data-d=back]");
    await page.waitForSelector(".phead h1");
    const dest = path.join(tmp(), "Export");
    await page.evaluate(() => { window.__tasks = []; window.studio.on("task", t => window.__tasks.push(t)); });
    await page.evaluate(([d]) => window.studio.call("export:run", "cedar-hollow", ["sheet"], d, { print: true }), [dest]);
    await page.waitForSelector(".task.ok, .task.bad", { timeout: 300000 });
    if (await page.locator(".task.bad").count()) {
      const why = await page.evaluate(() => window.__tasks.filter(t => t.result || t.error).map(t => t.error || (t.result.results || []).map(r => `${r.name} ${r.step}\n${String(r.log || "").slice(-3000)}`).join("\n")).join("\n"));
      assert.fail("the export finishes:\n" + why);
    }
    assert.ok(fs.readdirSync(dest).some(f => /^cedar-hollow-sheet-v3\.pdf$/.test(f)), "the sheet is in the chosen folder, tagged with the words' new version: " + fs.readdirSync(dest).join(", "));
    assert.ok(fs.readdirSync(dest).some(f => /-print\.pdf$/.test(f)), "with its print copy");
    await page.click(".tabs button[data-v=formats]");
    await page.waitForSelector(".fcard .out", { timeout: 20000 });
    await shot("09-exported");

    step("export for a printer, with a hand-off package");
    const press = path.join(tmp(), "Press");
    await page.evaluate(([d]) => window.studio.call("export:run", "cedar-hollow", ["sheet"], d, { marks: true, handoff: true }), [press]);
    await page.waitForFunction(() => document.querySelectorAll(".task.ok, .task.bad").length >= 2, null, { timeout: 300000 });
    assert.equal(await page.locator(".task.bad").count(), 0, "the press export finishes: " + (await page.locator(".task").last().textContent()));
    const got = fs.readdirSync(press);
    assert.ok(got.some(f => /^cedar-hollow-sheet-v3-press\.pdf$/.test(f)), "a press PDF with crop marks: " + got.join(", "));
    assert.ok(fs.existsSync(path.join(press, "Hand-off package", "Spec sheet.pdf")), "the hand-off package has a spec sheet");
    assert.ok(fs.readdirSync(path.join(press, "Hand-off package")).some(f => /^Words v3\.txt$/.test(f)), "and the words as text");

    step("history");
    await page.click(".tabs button[data-v=history]");
    await page.waitForSelector(".ver");
    assert.ok(await page.locator(".ver").count() >= 3);

    step("comments: leave one on a paragraph, then reply");
    await page.click(".tabs button[data-v=words]");
    await page.waitForSelector(".doc.words .para .pcom", { state: "attached" });
    await page.locator(".doc.words .para .pcom").nth(2).click({ force: true });
    await page.keyboard.type("Can this be shorter?");
    await page.click(".ccomp [data-cm=post]");
    await page.waitForFunction(() => /Can this be shorter\?/.test((document.querySelector(".cthread") || {}).textContent || ""), null, { timeout: 15000 });
    assert.equal(await page.locator(".ccomp").count(), 0, "the composer closes once the comment is saved");
    await page.click(".cthread [data-cm=reply]");
    await page.keyboard.type("Trimmed it.");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    await page.waitForFunction(() => document.querySelectorAll(".cthread .cmsg").length === 2, null, { timeout: 15000 });
    await page.click(".cthread [data-cm=resolve]");
    await page.waitForFunction(() => !document.querySelector(".cthread"), null, { timeout: 15000 });
    await page.click("[data-act=toggle-resolved]");
    await page.waitForSelector(".cthread.resolved");

    step("proofing: keep a flagged sentence");
    await page.click("[data-act=back]");
    await page.click(".card[data-slug=harbor-point-draft]");
    await page.click(".tabs button[data-v=words]");
    await page.waitForSelector("[data-act=flag-keep]");
    const checksBefore = (fs.readFileSync(path.join(ws, "harbor-point-draft", "content.md"), "utf8").match(/CHECK:/g) || []).length;
    await page.click("[data-act=flag-keep]");
    await page.waitForFunction(n => document.querySelectorAll("[data-act=flag-keep]").length === n - 1, checksBefore, { timeout: 15000 });
    assert.equal((fs.readFileSync(path.join(ws, "harbor-point-draft", "content.md"), "utf8").match(/CHECK:/g) || []).length, checksBefore - 1);
    assert.match(fs.readFileSync(path.join(ws, "harbor-point-draft", "content.md"), "utf8"), /Staff call it the best tool the agency has ever bought\./, "kept sentence stays");

    step("new piece");
    await page.click(".top [data-act=new-piece]");
    await page.fill("#np-title", "Riverside partner newsletter");
    await page.click('#np-type .opt[data-v="Newsletter"]');
    await page.click('.opt[data-out="html-email"]');
    await page.fill("#np-notes", "Three updates for partners: the new office, the summit date, and the referral portal.");
    await shot("10-new-piece");
    await page.uncheck("#np-go");
    await page.click("#np-create");
    await page.waitForSelector(".phead h1:has-text('Riverside partner newsletter')");
    assert.ok(fs.existsSync(path.join(ws, "riverside-partner-newsletter", "source", "pasted-1.md")));
    assert.match(await page.textContent(".nextline"), /Nothing drafted yet/);

    step("collections");
    await page.click("[data-act=filter][data-type=all]");
    await page.click("[data-act=collection-new]");
    await page.fill("#tp", "Q4 partners");
    await page.click("#tp-ok");
    await page.waitForSelector("[data-drop-collection=q4-partners]");
    await page.click("[data-act=filter][data-type=all]");
    await drag(page, ".card[data-slug=riverside-partner-newsletter]", "[data-drop-collection=q4-partners]");
    await page.waitForFunction(() => /Q4 partners\s*1/.test(document.querySelector("[data-drop-collection=q4-partners]").textContent));
    assert.deepEqual(W.readOrg(ws).collections[0].pieces, ["riverside-partner-newsletter"]);
    await page.click(".card[data-slug=cedar-hollow]", { button: "right" });
    await page.click(".ctx button:has-text('Pin')");
    await page.waitForSelector(".card .pin");
    await shot("10-organized");

    step("open a file from elsewhere");
    const away = tmp();
    fs.copyFileSync(path.join(SAMPLE, "draft", "formats", "deck.md"), path.join(away, "deck.md"));
    await page.evaluate(p => window.studio.call("app:open-path", p), path.join(away, "deck.md"));
    await page.waitForFunction(() => document.querySelectorAll(".card").length === 5, null, { timeout: 10000 });

    step("settings");
    await page.click("[data-act=settings]");
    await page.waitForSelector(".stabs");
    await page.click('.stabs [data-st="advanced"]');
    await page.waitForSelector('[data-sp="advanced"] .chk', { timeout: 20000 });
    assert.equal(await page.locator('[data-sp="general"]').isVisible(), false, "only the open tab shows");
    await shot("11-settings");
    await page.keyboard.press("Escape");

    step("dark theme");
    // Playwright pins pages to a light color scheme, so the dark theme is asked for the same way the OS would.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.click(".card[data-slug=cedar-hollow]");
    await page.waitForSelector(".phead h1");
    await page.waitForTimeout(400);
    await shot("12-dark-piece");
    await page.click(".pacts [data-act=design]");
    await page.waitForSelector(".stage .abh.live:not([hidden]) .frame.live iframe", { timeout: 60000 });
    await page.waitForTimeout(600);
    await shot("13-dark-design");
    await page.click("[data-d=back]");

    const real = errors.filter(e => !/net::ERR_FILE_NOT_FOUND|Failed to load resource/.test(e));
    assert.deepEqual(real, [], "no errors in the window");
    console.log("e2e: all steps passed");
  } catch (e) {
    await shot("zz-failure").catch(() => {});
    console.error("e2e failed:", e.message, "\nwindow errors:", errors.join("\n"));
    process.exitCode = 1;
  } finally {
    await app.close();
  }
})();

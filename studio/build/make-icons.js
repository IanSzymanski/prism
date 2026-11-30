// Renders the app icon (build/icon.png, 1024 px): Prism's glyph on a dark rounded square, inside the macOS icon grid.
// electron-builder makes the .icns and .ico from it. Run once after changing the art: npm run icons
const { chromium } = require("playwright");
const path = require("path");

const GLYPH = '<svg viewBox="168.23 0 66.26 57.39" width="520"><polygon fill="#769df8" points="217.42 9.86 209.46 23.64 218 28.57 234.49 0 201.28 0 201.28 9.86 217.42 9.86"/><polygon fill="#e7707f" points="218 28.57 209.46 23.64 201.36 37.67 193.22 23.57 184.68 28.5 201.36 57.39 218 28.57"/><polygon fill="#eaa440" points="185.3 9.86 201.28 9.86 201.28 0 168.23 0 184.68 28.5 193.22 23.57 185.3 9.86"/></svg>';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <div style="position:absolute;left:100px;top:100px;width:824px;height:824px;border-radius:185px;background:linear-gradient(160deg,#232731,#12141a);display:grid;place-items:center;box-shadow:inset 0 0 0 2px rgba(255,255,255,.06)">
      <div style="transform:translateY(-40px)">${GLYPH}</div>
      <div style="position:absolute;left:252px;right:252px;bottom:168px;height:22px;display:flex;border-radius:11px;overflow:hidden"><i style="flex:1;background:#e7707f"></i><i style="flex:1;background:#eaa440"></i><i style="flex:1;background:#4fc495"></i><i style="flex:1;background:#769df8"></i></div>
    </div></body></html>`);
  await page.screenshot({ path: path.join(__dirname, "icon.png"), omitBackground: true });
  await browser.close();
  console.log("wrote build/icon.png");
})();

// Renders the app icon (build/icon.png, 1024 px): Prism's three-part triangle glyph on a transparent background, centered
// inside the macOS icon grid. electron-builder makes the .icns and .ico from it. Run once after changing the art: npm run icons
const { chromium } = require("playwright");
const path = require("path");

const GLYPH = '<svg viewBox="168.23 0 66.26 57.39" width="824" style="display:block"><polygon fill="#769df8" points="217.42 9.86 209.46 23.64 218 28.57 234.49 0 201.28 0 201.28 9.86 217.42 9.86"/><polygon fill="#e7707f" points="218 28.57 209.46 23.64 201.36 37.67 193.22 23.57 184.68 28.5 201.36 57.39 218 28.57"/><polygon fill="#eaa440" points="185.3 9.86 201.28 9.86 201.28 0 168.23 0 184.68 28.5 193.22 23.57 185.3 9.86"/></svg>';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent;width:1024px;height:1024px;display:grid;place-items:center">${GLYPH}</body></html>`);
  await page.screenshot({ path: path.join(__dirname, "icon.png"), omitBackground: true });
  await browser.close();
  console.log("wrote build/icon.png");
})();

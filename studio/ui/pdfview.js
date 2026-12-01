// The real file beside the layout, drawn with pdf.js: its pages as pictures in page frames, and the text of each page
// read, so design mode can tell which block lands on which page (page breaks on the layout, blocks split across pages)
// and point at the selected block in the real file. Text is matched on letters and digits only, so bullets, quotes and
// spacing that differ between the layout and the file don't matter.
let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import("./vendor/pdfjs/pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = "./vendor/pdfjs/pdf.worker.min.mjs";
  }
  return lib;
}

const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

// A PDF, its pages and each page's text as one string of letters and digits, with where each character came from.
export async function openPdf(url) {
  const L = await pdfjs();
  const data = await (await fetch(url)).arrayBuffer();
  const doc = await L.getDocument({ data, isEvalSupported: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const items = tc.items.filter(it => it.str && it.str.trim());
    let text = "";
    const owner = [];
    items.forEach((it, i) => { const t = norm(it.str); text += t; for (let k = 0; k < t.length; k++) owner.push(i); });
    pages.push({ n, page, items, text, owner, base: page.getViewport({ scale: 1 }) });
  }
  return { doc, pages, url };
}

// Let a document's worker and memory go.
export function closePdf(pdf) { try { if (pdf && pdf.doc) pdf.doc.destroy(); } catch { /* already gone */ } }

// Where each box of a live-canvas page landed (the kit's marks.js anchors every block-level box, and Chromium writes a
// named destination for each): { id: [page index, offset from the top of that page's content area, in layout pixels] }.
// A destination's y is the page height less the offset at 0.75 pt per pixel, whatever the print scale.
export async function destinations(pdf) {
  if (!pdf || !pdf.doc) return {};
  let all;
  try { all = await pdf.doc.getDestinations(); } catch { return {}; }
  const byRef = new Map(pdf.pages.map((p, i) => [p.page.ref && `${p.page.ref.num}:${p.page.ref.gen}`, i]));
  const out = {};
  for (const [name, d] of Object.entries(all || {})) {
    if (!Array.isArray(d) || !d[0] || typeof d[3] !== "number") continue;
    const i = byRef.get(`${d[0].num}:${d[0].gen}`);
    if (i == null) continue;
    out[name] = [i, Math.max(0, (pdf.pages[i].base.height - d[3]) / 0.75)];
  }
  return out;
}

// Where a piece of text is: the page it starts on and the place on that page, searching from a cursor onwards first, so
// blocks are found in reading order even when two of them start with the same words.
export function locate(pdf, text, from = { page: 0, at: 0 }) {
  const key = norm(text);
  if (key.length < 4) return null;
  for (const len of [32, 20, 12]) {
    const snip = key.slice(0, len);
    if (snip.length < Math.min(len, key.length)) continue;
    for (const pass of [0, 1]) {
      for (let p = pass ? 0 : from.page; p < pdf.pages.length; p++) {
        const pg = pdf.pages[p];
        const i = pg.text.indexOf(snip, pass || p !== from.page ? 0 : from.at);
        if (i >= 0) return { page: p, at: i, end: i + snip.length };
      }
    }
  }
  return null;
}

// The rectangle (in the page's own units, top-left origin) covering the text found at a place.
export function rectOf(pdf, hit, length = 60) {
  const pg = pdf.pages[hit.page];
  const first = pg.owner[hit.at], last = pg.owner[Math.min(pg.owner.length - 1, hit.at + Math.max(1, length) - 1)];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = first; i <= last; i++) {
    const it = pg.items[i];
    if (!it) continue;
    const [, , , , e, f] = it.transform;
    const h = it.height || Math.abs(it.transform[3]) || 10;
    const r = pg.base.convertToViewportRectangle([e, f - h * 0.25, e + it.width, f + h]);
    x0 = Math.min(x0, r[0], r[2]); x1 = Math.max(x1, r[0], r[2]); y0 = Math.min(y0, r[1], r[3]); y1 = Math.max(y1, r[1], r[3]);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0, W: pg.base.width, H: pg.base.height } : null;
}

// The page each block starts on, and blocks whose words run over onto the next page. blocks: [{ id, text }] in order.
export function paginate(pdf, blocks) {
  const out = {};
  let cur = { page: 0, at: 0 };
  for (const b of blocks) {
    const start = locate(pdf, b.text, cur);
    if (!start) { out[b.id] = { page: cur.page, found: false }; continue; }
    const tail = norm(b.text).slice(-24);
    let endPage = start.page, endAt = start.end;
    if (tail.length >= 8) for (let p = start.page; p < pdf.pages.length; p++) { const i = pdf.pages[p].text.indexOf(tail, p === start.page ? start.at : 0); if (i >= 0) { endPage = p; endAt = i + tail.length; break; } }
    out[b.id] = { page: start.page, endPage, found: true };
    // The next block is looked for after the whole of this one, so a short heading can't match inside it.
    cur = { page: endPage, at: endAt };
  }
  return out;
}

// Draw every page into a host, each in a frame with its number, at the host's width. Returns the page frames.
export async function renderPages(pdf, host, { width, gap = 18 } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  host.innerHTML = "";
  const frames = [];
  for (const pg of pdf.pages) {
    const scale = width / pg.base.width;
    const vp = pg.page.getViewport({ scale: scale * dpr });
    const fig = document.createElement("figure");
    fig.className = "pdfpage";
    fig.style.width = `${Math.round(pg.base.width * scale)}px`;
    fig.style.height = `${Math.round(pg.base.height * scale)}px`;
    fig.style.marginBottom = `${gap}px`;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    canvas.style.width = "100%"; canvas.style.height = "100%";
    const cap = document.createElement("figcaption");
    cap.textContent = `Page ${pg.n} of ${pdf.pages.length}`;
    fig.append(canvas, cap);
    host.append(fig);
    frames.push({ fig, scale });
    // A newer build replaces the document while its pages are still being drawn: the drawing is cancelled, not an error.
    try { await pg.page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise; }
    catch (e) { if (/Cancel|destroyed|Transport/i.test(`${e && e.name} ${e && e.message}`)) return frames; throw e; }
  }
  return frames;
}

#!/usr/bin/env python3
"""Crop marks for a commercial printer: every page of a PDF is set on a larger sheet with thin corner marks at the trim,
outside the bleed, and gets a TrimBox and a BleedBox so prepress tools and imposition read the finished size correctly.

Usage: printmarks.py IN.pdf OUT.pdf [--bleed INCHES]
  --bleed  how much of each page edge is bleed (0.125 for a card built with bleed, 0 for a page without)."""
import sys

PT = 72.0
SLUG = 0.5 * PT          # room around the bleed for the marks
LEN = 0.25 * PT          # length of a mark
GAP = 0.0625 * PT        # gap between the bleed edge and a mark


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    src, dst = args[0], args[1]
    bleed = float(args[args.index("--bleed") + 1]) * PT if "--bleed" in args else 0.0
    try:
        import pikepdf
    except ImportError:
        sys.exit("printmarks: pikepdf isn't installed (Prism's tool setup installs it: run.sh setup).")
    pdf = pikepdf.open(src)
    for page in pdf.pages:
        x0, y0, x1, y1 = [float(v) for v in page.mediabox]
        w, h = x1 - x0, y1 - y0
        W, H = w + 2 * SLUG, h + 2 * SLUG
        # The art moves in by the slug; links and other annotations move with it.
        page.contents_add(pdf.make_stream(f"q 1 0 0 1 {SLUG - x0:.3f} {SLUG - y0:.3f} cm\n".encode()), prepend=True)
        tl, tb, tr, tt = SLUG + bleed, SLUG + bleed, SLUG + w - bleed, SLUG + h - bleed   # the trim
        bl, bb, br, bt = SLUG, SLUG, SLUG + w, SLUG + h                               # the bleed edge
        marks = []
        for x in (tl, tr):
            marks.append((x, bb - GAP, x, bb - GAP - LEN))      # below
            marks.append((x, bt + GAP, x, bt + GAP + LEN))      # above
        for y in (tb, tt):
            marks.append((bl - GAP, y, bl - GAP - LEN, y))      # left
            marks.append((br + GAP, y, br + GAP + LEN, y))      # right
        lines = "".join(f"{a:.3f} {b:.3f} m {c:.3f} {d:.3f} l S\n" for a, b, c, d in marks)
        # Registration black (all four inks), so the marks print on every plate.
        page.contents_add(pdf.make_stream(f"Q\nq 0.3 w 1 1 1 1 K\n{lines}Q\n".encode()))
        for a in page.obj.get("/Annots", []) or []:
            if "/Rect" in a:
                r = [float(v) for v in a.Rect]
                a.Rect = [r[0] + SLUG - x0, r[1] + SLUG - y0, r[2] + SLUG - x0, r[3] + SLUG - y0]
        page.mediabox = [0, 0, W, H]
        if "/CropBox" in page.obj:
            del page.obj["/CropBox"]
        page.obj.BleedBox = [bl, bb, br, bt]
        page.obj.TrimBox = [tl, tb, tr, tt]
    pdf.save(dst)
    print(f"printmarks: {len(pdf.pages)} page(s) with crop marks, trim {(w - 2 * bleed) / PT:.3f} x {(h - 2 * bleed) / PT:.3f} in, bleed {bleed / PT:.3f} in")


if __name__ == "__main__":
    main()

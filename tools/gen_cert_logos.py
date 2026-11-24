# -*- coding: utf-8 -*-
"""Cut the audit marks out of the certifications slide.

The only artwork we have for BSCI / ISO / Sedex is one wide slide
(assets/customize/01-certifications.jpg). The homepage band needs each mark on
its own, so this trims them to their ink box and doubles them for retina.

Re-run only when that slide is replaced:  python tools/gen_cert_logos.py
"""
import pathlib

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "assets" / "customize" / "01-certifications.jpg"
OUT = ROOT / "assets" / "certs"

# Generous boxes around each mark; the trim below removes the white margin.
# Boxes must clear the ring text as well as the mark: a tight box silently
# slices "INITIATIVE" off BSCI and the "9001" line off the ISO marks.
BOXES = {
    "bsci": (240, 100, 360, 244),
    "iso-9001": (372, 98, 500, 250),
    "iso-13485": (510, 98, 640, 250),
    "sedex": (645, 125, 835, 220),
}
INK = 240  # anything darker than this counts as artwork


def trim(img):
    grey = img.convert("L")
    px = grey.load()
    xs = [x for x in range(img.width) if any(px[x, y] < INK for y in range(img.height))]
    ys = [y for y in range(img.height) if any(px[x, y] < INK for x in range(img.width))]
    if not xs or not ys:
        return None
    return img.crop((min(xs), min(ys), max(xs) + 1, max(ys) + 1))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    src = Image.open(SRC).convert("RGB")
    for name, box in BOXES.items():
        cut = trim(src.crop(box))
        if cut is None:
            print(f"{name:10s} empty box - skipped")
            continue
        big = cut.resize((cut.width * 2, cut.height * 2), Image.LANCZOS)
        path = OUT / f"{name}.png"
        big.save(path, optimize=True)
        print(f"{name:10s} {cut.width}x{cut.height} -> {big.width}x{big.height} "
              f"{path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()

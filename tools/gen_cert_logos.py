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
BOXES = {
    "bsci": (222, 105, 340, 232),
    "iso-9001": (365, 112, 505, 235),
    "iso-13485": (498, 112, 632, 235),
    "sedex": (630, 115, 830, 235),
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

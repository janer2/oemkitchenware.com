#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Curated title / description overrides for the pages that already get
impressions in Search Console but no clicks.

The generators write one formula for every catalogue page; that is fine for
pages nobody sees, but a page on position 15 with 25 impressions is worth a
title written for the query it shows up for. This pass is the last word on
those tags, so a rebuild cannot undo it. Idempotent.
"""
import re
import sys
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent

# path -> (title, description). Keep title <= 65 and description <= 160.
PAGES = {
    "/catalog/kitchen/stainless-steel-tumbler/": (
        "Stainless Steel Tumbler Manufacturer | OEM & Wholesale | Yongli",
        "Stainless steel tumblers in 304/316, single-wall or insulated, with laser logo and custom colours. 13 catalogue pages from a BSCI & ISO 9001 OEM/ODM factory.",
    ),
    "/catalog/": (
        "Kitchenware Categories | 18 OEM Catalogues | Yongli",
        "All 18 Yongli product categories: kitchen gadgets, dinnerware, baking & pastry tools, baby care, personal care and festive. Open a catalogue or a product page.",
    ),
    "/catalog/kitchen/collapsible-food-storage/": (
        "Collapsible Food Storage OEM Factory | Folding Boxes | Yongli",
        "Collapsible food storage boxes and folding containers in silicone and PP - 3 catalogue pages, custom sizes, colours and logo. BSCI & ISO 9001 OEM/ODM factory.",
    ),
    "/catalog/kitchen/silicone-coaster/": (
        "Silicone Coaster Manufacturer | OEM & Custom Logo | Yongli",
        "Silicone coasters in round, square and custom shapes: 9 catalogue pages, Pantone colour matching and debossed logos. BSCI & ISO 9001 factory, OEM/ODM.",
    ),
    "/catalog/kitchen/kitchen-gadgets/": (
        "Kitchen Gadgets OEM Manufacturer | Custom Kitchen Tools | Yongli",
        "37 catalogue pages of silicone, nylon and stainless steel kitchen gadgets - spatulas, spoons, tongs and peelers. BSCI & ISO 9001 OEM/ODM factory since 2010.",
    ),
    "/catalog/kitchen/silicone-mat/": (
        "Silicone Mat Manufacturer | Baking Mats & Placemats OEM | Yongli",
        "Silicone baking mats, pastry mats and roll-up placemats across 9 catalogue pages - custom sizes, colours and packaging. BSCI & ISO 9001 OEM/ODM factory.",
    ),
    "/catalog/kitchen/collapsible-strainer/": (
        "Collapsible Strainer & Colander Manufacturer | OEM | Yongli",
        "Collapsible silicone colanders and strainers: 5 catalogue pages of folding bowls and rinse baskets with custom colour and logo. BSCI & ISO 9001 OEM/ODM factory.",
    ),
    "/catalog/kitchen/food-storage-container/": (
        "Food Storage Container Manufacturer | OEM Lunch Boxes | Yongli",
        "Food storage containers and lunch boxes with sealed lids in PP and silicone - 2 catalogue pages, custom printing and sizes. BSCI & ISO 9001 OEM/ODM factory.",
    ),
    "/catalog/tableware/knives-and-cutting/": (
        "Knives & Cutting Boards Manufacturer | OEM Tableware | Yongli",
        "Knife sets, cutting boards and cutting tools across 3 catalogue pages - custom handle colours, logos and packaging. BSCI & ISO 9001 OEM/ODM manufacturer.",
    ),
    "/catalog/baby/spoon-fork/": (
        "Baby Spoon & Fork Manufacturer | Soft-Tip Feeding Sets | Yongli",
        "Baby spoons, forks and soft-tip feeding sets - 2 catalogue pages, custom colours and packaging. BSCI & ISO 9001 OEM/ODM manufacturer since 2010.",
    ),
    "/catalog/kitchen/silicone-gummy-mold/": (
        "Silicone Gummy Mold Manufacturer | Candy Moulds OEM | Yongli",
        "Silicone gummy molds, candy moulds and ice trays across 8 catalogue pages - custom shapes, sizes and colours. BSCI & ISO 9001 OEM/ODM factory since 2010.",
    ),
    "/catalog/kitchen/sourdough-starter-kit/": (
        "Sourdough Starter Kit Range | 12 Catalogue Pages | Yongli",
        "Jars, thermometers, cloth covers and proofing baskets in the sourdough starter kit range - 12 catalogue pages with codes. OEM briefs: see the sourdough guide.",
    ),
}


def file_for(path):
    return ROOT / path.strip("/") / "index.html" if path != "/" else ROOT / "index.html"


def apply(path, title, desc):
    f = file_for(path)
    t = open(f, encoding="utf-8", newline="").read()
    t2 = re.sub(r"<title>.*?</title>", "<title>%s</title>" % title.replace("&", "&amp;"), t, count=1, flags=re.S)
    t2 = re.sub(r'(<meta name="description" content=")[^"]*(")', lambda m: m.group(1) + desc.replace("&", "&amp;") + m.group(2), t2, count=1)
    t2 = re.sub(r'(<meta property="og:title" content=")[^"]*(")', lambda m: m.group(1) + title.replace("&", "&amp;") + m.group(2), t2, count=1)
    t2 = re.sub(r'(<meta property="og:description" content=")[^"]*(")', lambda m: m.group(1) + desc.replace("&", "&amp;") + m.group(2), t2, count=1)
    if t2 != t:
        open(f, "w", encoding="utf-8", newline="").write(t2)
    return t2 != t


def main():
    check = "--check" in sys.argv
    bad = 0
    for path, (title, desc) in PAGES.items():
        if len(title) > 65 or len(desc) > 160:
            bad += 1
            print("TOO LONG %-48s t=%d d=%d" % (path, len(title), len(desc)))
        if check:
            print("%-48s t=%2d d=%3d" % (path, len(title), len(desc)))
            continue
        if apply(path, title, desc):
            print("updated", path)
    if check:
        print("over limit:", bad)


if __name__ == "__main__":
    main()

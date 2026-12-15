"""Put the okki (Xiaoman) site-tracking snippet into every served page.

The Xiaoman CRM hands over a fixed two-script block and asks for it anywhere
inside <body>. It has to sit in every built page, not just the homepage: the
catalogue, the product pages and the buyer guides are separate static files
with no shared layout, so a snippet added to one of them tracks one of them.

The generators carry the same block, so a rebuild keeps it. This sweep exists
for the pages written before that change and as a repair pass: idempotent, it
skips any page that already mentions the site id.

    python tools/inject_okki.py --dry-run
    python tools/inject_okki.py

Pages deliberately left alone:
  - 404.html           fires on every missing URL a crawler invents, which would
                       bury real pageviews under junk paths;
  - the Google verification file and the pageflip demo, neither of which is
                       a landing page.
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE_ID = "368302-34969"

SKIP_DIRS = {"tools", "_incoming", "assets", ".git", "_retired", "node_modules",
             "worker", "_crop_boxes"}
SKIP_FILES = {"404.html", "stpageflip-demo.html"}

SNIPPET_LINES = [
    "<script>",
    '  window.okkiConfigs = window.okkiConfigs || [];',
    "  function okkiAdd() { okkiConfigs.push(arguments); };",
    '  okkiAdd("analytics", { siteId: "%s", gId: "" });' % SITE_ID,
    "</script>",
    '<script async src="//tfile.xiaoman.cn/okki/analyze.js?id=%s-"></script>' % SITE_ID,
]

CLOSE = "</body>"


def snippet_for(text):
    """The block, line endings matched to the file it goes into."""
    nl = "\r\n" if "\r\n" in text else "\n"
    return "".join(line + nl for line in SNIPPET_LINES)


def targets():
    for path in sorted(ROOT.rglob("*.html")):
        rel = path.relative_to(ROOT)
        if any(part in SKIP_DIRS for part in rel.parts):
            continue
        if path.name in SKIP_FILES or path.name.startswith("google"):
            continue
        yield path, rel


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    seen, changed, skipped, no_body = 0, 0, 0, []
    for path, rel in targets():
        seen += 1
        with open(path, encoding="utf-8", newline="") as fh:
            src = fh.read()
        if SITE_ID in src:
            skipped += 1
            continue
        at = src.rfind(CLOSE)
        if at < 0:
            no_body.append(str(rel))
            continue
        out = src[:at] + snippet_for(src) + src[at:]
        changed += 1
        if not args.dry_run:
            with open(path, "w", encoding="utf-8", newline="") as fh:
                fh.write(out)

    print("%d pages scanned, %d %s, %d already had it"
          % (seen, changed, "would change" if args.dry_run else "updated", skipped))
    if no_body:
        print("no </body> in:", ", ".join(no_body[:10]))
    return 0


if __name__ == "__main__":
    sys.exit(main())

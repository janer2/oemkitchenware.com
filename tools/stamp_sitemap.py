"""Add <lastmod> to sitemap.xml, dated from git.

A sitemap without lastmod tells Google every URL is equally stale, so a page
that changed today queues behind one that changed in March. The date has to be
the date the content changed, not the date the file was written: the generators
rewrite every page on each run, so mtime would move on a rebuild that changed
nothing, and Google learns to distrust a lastmod that always says "today".

Git already knows. The last commit that touched a page is the last time its
content really changed, so that date is what goes in. Files with no commit
history yet fall back to their mtime.

Run it after the generators, which rewrite sitemap.xml from scratch:

    python tools/gen_pages.py --force
    python tools/gen_seo_pages.py
    python tools/tag_whatsapp.py
    python tools/stamp_sitemap.py

Idempotent: existing lastmod entries are replaced, never appended.
"""

import argparse
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITEMAP = ROOT / "sitemap.xml"
SITE = "https://oemkitchenware.com"
LOC_RE = re.compile(r"<loc>(.*?)</loc>")
LASTMOD_RE = re.compile(r"\s*<lastmod>.*?</lastmod>")
TAG_RE = re.compile(r"@@@(\d{4}-\d{2}-\d{2})")


def url_to_file(url):
    """https://site/catalog/x/ -> catalog/x/index.html"""
    rel = url.replace(SITE, "").strip("/")
    if not rel:
        return "index.html"
    if url.endswith("/"):
        return rel + "/index.html"
    return rel


def commit_dates():
    """Newest commit date per tracked file, in one git call."""
    try:
        raw = subprocess.run(
            ["git", "log", "--format=@@@%cs", "--name-only"],
            cwd=ROOT, capture_output=True, text=True, check=True).stdout
    except Exception as exc:                                    # noqa: BLE001
        print("git log failed, falling back to mtime:", exc)
        return {}

    dates, day = {}, None
    for line in raw.splitlines():
        m = TAG_RE.match(line)
        if m:
            day = m.group(1)
            continue
        path = line.strip().replace("\\", "/")
        if day and path and path not in dates:
            dates[path] = day          # git log is newest first
    return dates


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    raw = SITEMAP.read_bytes().decode("utf-8")
    nl = "\r\n" if "\r\n" in raw else "\n"
    text = raw.replace("\r\n", "\n")
    text = LASTMOD_RE.sub("", text)

    dates = commit_dates()
    missing = []

    def stamp(m):
        url = m.group(1)
        rel = url_to_file(url)
        day = dates.get(rel)
        if not day:
            f = ROOT / rel
            if f.exists():
                day = datetime.fromtimestamp(
                    f.stat().st_mtime, timezone.utc).strftime("%Y-%m-%d")
            else:
                missing.append(rel)
        if not day:
            return m.group(0)
        return "<loc>%s</loc>\n    <lastmod>%s</lastmod>" % (url, day)

    text = LOC_RE.sub(stamp, text)
    urls = len(LOC_RE.findall(text))
    dated = len(re.findall(r"<lastmod>", text))

    if not args.dry_run:
        SITEMAP.write_bytes(text.replace("\n", nl).encode("utf-8"))

    newest = max(dates.values()) if dates else "-"
    oldest = min(dates.values()) if dates else "-"
    print("sitemap.xml: %d urls, %d with lastmod (dates %s .. %s)%s"
          % (urls, dated, oldest, newest, " [dry run]" if args.dry_run else ""))
    if missing:
        print("no date for:", ", ".join(missing[:10]))
    return 0


if __name__ == "__main__":
    sys.exit(main())

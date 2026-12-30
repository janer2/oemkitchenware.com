#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Put the one site footer on every page.

The generators each write their own one-line footer, and the homepage had a
second one of its own. This pass is the single source of truth: it drops
whatever <footer> a page carries and puts the same block before </body>, so a
rebuild cannot bring the old ones back. Idempotent.
"""
import re
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP_DIRS = {"tools", "_incoming", "assets", ".git", "_retired", "node_modules", "worker", "_crop_boxes"}
SKIP_FILES = {"google8b2b37bee3060fd0.html", "stpageflip-demo.html"}

BEGIN = "<!-- YFOOT:BEGIN -->"
END = "<!-- YFOOT:END -->"

FOOTER = """<!-- YFOOT:BEGIN -->
<footer class="yfoot">
<style>
.yfoot{margin-top:60px;border-top:1px solid #e9e6dd;background:#faf9f5;color:#4b4b45;font-size:.88rem;line-height:1.65}
.yfoot-in{max-width:1180px;margin:0 auto;padding:40px 20px 28px;display:grid;grid-template-columns:1.5fr 1fr 1.35fr;gap:36px}
.yfoot img{height:46px;width:auto;display:block;margin:0 0 14px}
.yfoot-in p{margin:0;max-width:47ch;color:#5c5c54}
.yfoot h3{font-size:.72rem;letter-spacing:.13em;text-transform:uppercase;color:#1c1c2e;font-weight:700;margin:4px 0 14px}
.yfoot ul{list-style:none;margin:0;padding:0}
.yfoot li{margin:0 0 9px;padding-left:14px;position:relative}
.yfoot li::before{content:"";position:absolute;left:0;top:.62em;width:5px;height:5px;border-radius:50%;background:#b8862b}
.yfoot-addr li::before{display:none}
.yfoot-addr li{padding-left:0}
.yfoot a{color:#2f2f2a;text-decoration:none}
.yfoot a:hover{color:#00607a;text-decoration:underline;text-underline-offset:2px}
.yfoot-k{color:#8b8b82}
.yfoot-base{max-width:1180px;margin:0 auto;padding:16px 20px 26px;border-top:1px solid #eceadf;color:#8b8b82;font-size:.78rem}
.yfoot-base a{color:#6a6a62}
@media (max-width:820px){.yfoot-in{grid-template-columns:1fr;gap:28px;padding-top:32px}.yfoot-base{padding-bottom:78px}}
</style>
<div class="yfoot-in">
  <div>
    <img src="/assets/logo-mark.png" alt="Yongli" width="150" height="59" loading="lazy">
    <p>Yongli has made silicone, plastic and stainless-steel kitchenware since 2010 - an OEM and ODM factory, audited to BSCI and ISO 9001, from the first drawing to a full container.</p>
  </div>
  <div>
    <h3>Quick links</h3>
    <ul>
      <li><a href="/product/">Products</a></li>
      <li><a href="/catalog/">Catalogues</a></li>
      <li><a href="/guides/">Sourcing guides</a></li>
      <li><a href="/llms.txt">llms.txt</a></li>
      <li><a href="/privacy/">Privacy</a></li>
      <li><a href="/sitemap.xml">Sitemap</a></li>
    </ul>
  </div>
  <div>
    <h3>Contact us</h3>
    <ul class="yfoot-addr">
      <li><span class="yfoot-k">Phone:</span> <a href="tel:+8613824296558">+86 138 2429 6558</a></li>
      <li><span class="yfoot-k">E-mail:</span> <a href="mailto:info@yonglicc.com">info@yonglicc.com</a></li>
      <li><span class="yfoot-k">Add:</span> No. 33 Nansan Jie, Qiuchang, Huiyang, Huizhou, Guangdong, 516221, China</li>
    </ul>
  </div>
</div>
<p class="yfoot-base">&copy; 2026 Huizhou Yongli Industrial Co., Ltd. All rights reserved.</p>
</footer>
<!-- YFOOT:END -->
"""

FOOT_RE = re.compile(r"<footer\b.*?</footer>\s*", re.I | re.S)
MARK_RE = re.compile(r"<!-- YFOOT:BEGIN -->.*?<!-- YFOOT:END -->\s*", re.S)


def swap(text, footer):
    text = MARK_RE.sub("", text)
    text = FOOT_RE.sub("", text)
    m = None
    for m in re.finditer(r"</body>", text, re.I):
        pass
    if not m:
        return text + footer
    return text[: m.start()] + footer + text[m.start():]


def main():
    changed = 0
    for f in sorted(ROOT.rglob("*.html")):
        if set(f.relative_to(ROOT).parts) & SKIP_DIRS or f.name in SKIP_FILES:
            continue
        raw = open(f, encoding="utf-8", newline="").read()
        block = FOOTER.replace("\n", "\r\n") if "\r\n" in raw else FOOTER
        out = swap(raw, block)
        if out != raw:
            open(f, "w", encoding="utf-8", newline="").write(out)
            changed += 1
    print("footer pass: %d pages updated" % changed)


if __name__ == "__main__":
    main()

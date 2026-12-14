# Enquiry backend for oemkitchenware.com

The site itself is static (GitHub Pages), so the dashboard cannot live on
oemkitchenware.com. It lives here, in one Cloudflare Worker with one D1
database, behind HTTP Basic auth.

**Live since 2026-12-14**

| | |
| --- | --- |
| Dashboard | <https://yongli-inq.yonglicc.workers.dev/admin> |
| Health | <https://yongli-inq.yonglicc.workers.dev/health> |
| Worker name | `yongli-inq` (account `55e91576b385a712051b840471b11087`) |
| Database | `yongli_inq` → `82e64338-b1b8-41ad-be1a-819b4414387a` (WNAM) |
| Login | user `yongli`, password set with `wrangler secret put ADMIN_PASS` |

The plaintext password is in `worker/.admin-pass.txt` on the machine that
deployed it. That file is git-ignored; it is not in the repo and not on
Cloudflare. To change the password: `npx wrangler secret put ADMIN_PASS`,
then delete the file.

## What the dashboard shows

| On the dashboard | Where it comes from |
| --- | --- |
| Every enquiry: name, email, company, phone, quantity, target price, needed-by, message | `inquiries` — written by the page when the form is sent |
| What that buyer read before writing (page-by-page trail) | `visits`, matched on the per-tab session id the form also sends |
| Every WhatsApp click: time, page, country, device | `wa_clicks` |
| Which pages produce WhatsApp clicks, which are read most, which countries | grouped queries over the two logs |

The email still leaves through Web3Forms from the browser. This database is the
copy that cannot be lost, and the only place the enquiry keeps the session id
that makes the trail possible.

## Reaching it from mainland China

`*.workers.dev` is answered with poisoned DNS and reset on the TLS handshake
from mainland networks, so the dashboard needs a proxy to open from Huizhou
(the buyer-facing beacons are sent by *visitors'* browsers and are unaffected).

Two ways out, in order of effort:

1. **Proxy** — open the dashboard with the same proxy you use for other blocked
   sites. Nothing to change here.
2. **Own subdomain** — delegate one subdomain of oemkitchenware.com to
   Cloudflare (`inq.oemkitchenware.com`: add the two `NS` records Cloudflare
   assigns for that zone at Aliyun), then attach it in the dashboard under
   Workers → yongli-inq → Settings → Domains & Routes → Add custom domain.
   The Worker then answers on `https://inq.oemkitchenware.com/admin`, which
   resolves normally everywhere, and the same delegation can later serve
   `cdn.oemkitchenware.com` for R2.

Do not point a plain CNAME at `<worker>.workers.dev`: Cloudflare only issues the
certificate for a custom domain on a zone it hosts.

## Deploy / redeploy

```powershell
cd C:\oemkitchenware\worker
$env:CLOUDFLARE_API_TOKEN = (Get-Content .cf-token -Raw).Trim()
npx wrangler deploy
```

`wrangler.toml` pins `account_id`, `database_id` and `preview_urls = false`
(versioned preview URLs are public and would expose `POST /inq`).

The API token needs `Workers Scripts: Edit`, `D1: Edit`, `Account Settings: Read`,
`User Details: Read` and `Memberships: Read`. It expires; regenerate it in
My Profile → API Tokens and overwrite `.cf-token`.

## Local development

```powershell
cd C:\oemkitchenware\worker
npx wrangler d1 execute yongli_inq --local --file=schema.sql
# .dev.vars (git-ignored):
#   ADMIN_USER=yongli
#   ADMIN_PASS=devpass
#   IP_SALT=local-dev-salt
npx wrangler dev --port 8787
```

Then open <http://127.0.0.1:8787/admin>. `http://127.0.0.1:8099` is in the CORS
allow-list so a local copy of the site can post to it.

## Endpoints

```
POST /v              {sid, path, ref, ts, w, lang}      -> 204
POST /wa             {sid, path, ref, ts, w, lang}      -> 204
POST /inq            {sid, email, name, company, phone, quantity,
                      target, needed, note, subject, page, source, ref}  -> {ok, id}
GET  /admin?days=7&status=new&q=…&p=0                   -> HTML
GET  /admin/inq/:id                                     -> HTML
POST /admin/status   id, status=new|quoted|won|dead     -> 303
GET  /admin.csv?days=30                                 -> CSV (Excel-safe BOM)
GET  /health                                            -> {ok} + a DB round trip
```

## Privacy notes

- No cookies. `sid` lives in `sessionStorage` for one tab and dies with it.
- IPs are never stored readable — only a salted SHA-256 prefix.
- Country and city come from Cloudflare's `request.cf`; no GeoIP vendor.
- `visits` and `wa_clicks` older than 90 days are deleted by the cron handler
  (`0 3 * * *` UTC).
- `inquiries` are **not** deleted: they are business records. Delete them by hand
  if a buyer asks.
- `/admin` is closed when `ADMIN_PASS` is unset — it returns 503 instead of
  letting anyone in. Do not remove that check.

## Cost

Free plan: 100k requests/day, D1 5 GB total and 5M rows read/day. This site's
traffic rounds down to zero against those limits.

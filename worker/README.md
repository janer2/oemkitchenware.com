# Enquiry backend for oemkitchenware.com

The site itself is static (GitHub Pages), so the dashboard cannot live on
oemkitchenware.com. It lives here, in one Cloudflare Worker with one D1
database, behind HTTP Basic auth.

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

## Deploy (once)

```powershell
cd C:\oemkitchenware\worker
npm i                        # wrangler
npx wrangler login           # opens a browser, click Allow
npx wrangler d1 create yongli_inq
```

Paste the `database_id` it prints into `wrangler.toml`, then:

```powershell
npx wrangler d1 execute yongli_inq --remote --file=schema.sql
npx wrangler secret put ADMIN_PASS     # pick a long password
npx wrangler secret put ADMIN_USER     # optional, defaults to "yongli"
npx wrangler secret put IP_SALT        # any long random string
npx wrangler deploy
```

`deploy` prints the Worker URL, e.g.
`https://yongli-inq.<your-subdomain>.workers.dev`.

Then wire the site to it — two edits, both a single string:

1. `assets/js/wa-track.js` → `var API = "https://yongli-inq.<subdomain>.workers.dev";`
2. `assets/js/inquiry.js` needs nothing: it reads that origin from `window.YL`.

Commit and push. The dashboard is then at
`https://yongli-inq.<subdomain>.workers.dev/admin`.

Without a CF account token nothing here is deployed, and the site behaves exactly
as it does today: forms deliver by email, no data is stored.

## Local development

```powershell
cd C:\oemkitchenware\worker
npx wrangler d1 execute yongli_inq --local --file=schema.sql
# .dev.vars (git-ignored):
#   ADMIN_USER=yongli
#   ADMIN_PASS=devpass
#   IP_SALT=devsalt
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
- `visits` and `wa_clicks` older than 90 days are deleted by the cron handler.
  `inquiries` are **not** deleted: they are business records. Delete them by hand
  if a buyer asks.
- `/admin` is unauthenticated when `ADMIN_PASS` is unset — it returns 503 instead
  of letting anyone in. Do not remove that check.

## Cost

Free plan: 100k requests/day, D1 5 GB total and 5M rows read/day. This site's
traffic rounds down to zero against those limits.

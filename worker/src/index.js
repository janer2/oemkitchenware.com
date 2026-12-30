/**
 * Enquiry backend for oemkitchenware.com
 *
 *   POST /v            one row per page opened          (sendBeacon from the page)
 *   POST /wa           one row per WhatsApp click       (sendBeacon from the page)
 *   POST /mail         one row per mailto click          (sendBeacon from the page)
 *   POST /e            one row per quote-form event     (sendBeacon from the page)
 *   POST /s            the term typed into the site search (sendBeacon from the page)
 *   POST /inq          one row per enquiry              (fetched by the page)
 *   GET  /admin        the dashboard, HTTP Basic auth
 *   GET  /admin/inq/:id  one enquiry with the visitor's page trail
 *   POST /admin/status   mark an enquiry new/quoted/won/dead
 *   GET  /admin.csv      the same list as CSV
 *   GET  /health       pings the database
 *
 * The email itself still leaves through Web3Forms from the browser - this Worker
 * is the record that cannot be lost, and the only place an enquiry keeps the
 * session id needed to see what the buyer read beforehand.
 *
 * Privacy choices that are deliberate, not accidental:
 *   - no cookies and no persistent id: `sid` is generated per browser tab by the
 *     page script and thrown away when the tab closes;
 *   - the IP never leaves this Worker in readable form, only a salted SHA-256;
 *   - country/city come from Cloudflare's `request.cf`, so no GeoIP database and
 *     no third party is involved;
 *   - rows older than the retention window are deleted nightly by the scheduled
 *     handler.
 */

import { dashboard, enquiry, trailPage, errorPage } from "./admin.js";

const ALLOWED = new Set([
  "https://oemkitchenware.com",
  "https://www.oemkitchenware.com",
  "http://127.0.0.1:8099",
  "http://localhost:8099",
  "http://127.0.0.1:8787",
]);

const RETENTION_DAYS = 90;
const STATUSES = ["new", "quoted", "won", "dead"];

// Crawlers that run JavaScript hit /v exactly like a browser, and Meta's indexer
// alone was three quarters of the "visitors" in December. New rows from a UA that
// says what it is get dropped; the SQL filter keeps the rows already stored out
// of the dashboard numbers.
const BOT_UA =
  /bot|crawl|spider|slurp|headless|preview|webindexer|externalagent|python|curl|wget|scrapy|intelligence|shap-user/i;
const isBot = (ua) => !ua || BOT_UA.test(ua);
const HUMAN_SQL =
  "ua IS NOT NULL AND ua NOT LIKE '%meta-%' AND ua NOT LIKE '%bot%' AND ua NOT LIKE '%crawl%' " +
  "AND ua NOT LIKE '%spider%' AND ua NOT LIKE '%Headless%' AND ua NOT LIKE '%Shap%' " +
  "AND ua NOT LIKE '%python%' AND ua NOT LIKE '%Intelligence%'";

// What the quote form reports about itself. Anything else is ignored so the
// table cannot be used as free-form storage.
const FORM_EVENTS = new Set([
  "form_open", "form_start", "form_error", "form_submit", "form_sent", "form_fail",
]);

function cors(origin) {
  const ok = ALLOWED.has(origin) ? origin : "https://oemkitchenware.com";
  return {
    "Access-Control-Allow-Origin": ok,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const clean = (v, max) =>
  typeof v === "string" ? v.replace(/\u0000/g, "").slice(0, max) : null;
const sidOk = (v) => typeof v === "string" && /^[a-z0-9]{4,24}$/i.test(v);
const num = (v) => (Number.isFinite(v) ? v : null);

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function json(data, origin, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors(origin) },
  });
}

const empty = (origin, status = 204) => new Response(null, { status, headers: cors(origin) });

async function meta(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const cf = request.cf || {};
  return {
    country: cf.country || null,
    city: cf.city || null,
    ua: clean(request.headers.get("User-Agent"), 200),
    ip_hash: ip ? await sha256hex(ip + (env.IP_SALT || "")) : null,
  };
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 8192) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ auth -- */

function passOk(request, env) {
  // Never open by default: without a configured password the dashboard is off.
  if (!env.ADMIN_PASS) return "unset";
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = atob(header.slice(6));
  } catch {
    return false;
  }
  const at = decoded.indexOf(":");
  if (at < 0) return false;
  const user = decoded.slice(0, at);
  const pass = decoded.slice(at + 1);
  return user === (env.ADMIN_USER || "yongli") && pass === env.ADMIN_PASS;
}

function unauthorised(state) {
  if (state === "unset") {
    return new Response(
      "ADMIN_PASS is not set on this Worker, so the dashboard stays closed.\n" +
        "Run: wrangler secret put ADMIN_PASS\n",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }
  return new Response("Authentication required.\n", {
    status: 401,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "WWW-Authenticate": 'Basic realm="Yongli enquiries", charset="UTF-8"',
      "cache-control": "no-store",
    },
  });
}

/* --------------------------------------------------------- search terms -- */

// The query an engine sent the visitor with. Google stopped putting q= in the
// referrer years ago, so for Google this is always empty - that term has to come
// from Search Console. Bing, DuckDuckGo, Baidu, Yandex and the others still pass it.
const ENGINE_RE = /(^|\.)(google|bing|yahoo|yandex|duckduckgo|baidu|ecosia|brave|qwant|aol|naver)\./i;

function refQuery(ref) {
  if (!ref) return "";
  try {
    const u = new URL(ref);
    if (!ENGINE_RE.test(u.hostname)) return "";
    const t =
      u.searchParams.get("q") ||
      u.searchParams.get("wd") ||
      u.searchParams.get("p") ||
      u.searchParams.get("text") ||
      "";
    return t.replace(/\s+/g, " ").trim().slice(0, 80);
  } catch {
    return "";
  }
}

// A visitor can arrive with ?utm_term=... - that is the campaign's own name for
// the keyword, not the engine's, so it is kept separately only when there is no
// engine query.
function pathTerm(path) {
  try {
    const u = new URL("https://x" + (path || ""));
    return (u.searchParams.get("utm_term") || "").trim().slice(0, 80);
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------- dashboard -- */

async function listEnquiries(env, { days, status, q, limit = 60, offset = 0 }) {
  const where = [];
  const binds = [];
  if (days > 0) {
    where.push("ts >= ?");
    binds.push(Date.now() - days * 86400000);
  }
  if (status && STATUSES.includes(status)) {
    where.push("status = ?");
    binds.push(status);
  }
  if (q) {
    where.push("(email LIKE ? OR name LIKE ? OR company LIKE ? OR note LIKE ? OR subject LIKE ? OR sid LIKE ?)");
    const like = "%" + q.replace(/[%_]/g, "") + "%";
    for (let i = 0; i < 6; i++) binds.push(like);
  }
  const sql = `SELECT * FROM inquiries ${where.length ? "WHERE " + where.join(" AND ") : ""}
               ORDER BY ts DESC LIMIT ? OFFSET ?`;
  const countSql = `SELECT COUNT(*) AS n FROM inquiries ${where.length ? "WHERE " + where.join(" AND ") : ""}`;

  const rows = await env.DB.prepare(sql).bind(...binds, limit, offset).all();
  const total = await env.DB.prepare(countSql).bind(...binds).first();
  return { rows: rows.results || [], total: total ? total.n : 0 };
}

async function kpis(env) {
  const now = Date.now();
  const day = now - 86400000;
  const week = now - 7 * 86400000;
  const inq = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d1,
            SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d7,
            COUNT(*) AS all_time,
            SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS fresh
     FROM inquiries`
  ).bind(day, week).first();
  const visits = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d1,
            SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d7,
            COUNT(DISTINCT CASE WHEN ts >= ? THEN sid END) AS sids7
     FROM visits WHERE ${HUMAN_SQL}`
  ).bind(day, week, week).first();
  const wa = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d1,
            SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d7,
            COUNT(*) AS all_time
     FROM wa_clicks`
  ).bind(day, week).first();
  const mail = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d1,
            SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS d7,
            COUNT(*) AS all_time
     FROM mail_clicks`
  ).bind(day, week).first();
  const month = now - 30 * 86400000;
  const evRows = await env.DB.prepare(
    `SELECT name, COUNT(*) AS n, COUNT(DISTINCT sid) AS s
     FROM form_events WHERE ts >= ? GROUP BY name`
  ).bind(month).all();
  const ev = {};
  for (const r of evRows.results || []) ev[r.name] = { n: r.n, s: r.s };
  return { inq, visits, wa, mail, ev };
}

async function insights(env) {
  const week = Date.now() - 30 * 86400000;
  const pages = await env.DB.prepare(
    `SELECT path, COUNT(*) AS n FROM wa_clicks WHERE ts >= ?
     GROUP BY path ORDER BY n DESC LIMIT 10`
  ).bind(week).all();
  const read = await env.DB.prepare(
    `SELECT path, COUNT(*) AS n FROM visits WHERE ts >= ? AND ${HUMAN_SQL}
     GROUP BY path ORDER BY n DESC LIMIT 10`
  ).bind(week).all();
  const countries = await env.DB.prepare(
    `SELECT COALESCE(country, '??') AS country, COUNT(*) AS n FROM visits WHERE ts >= ? AND ${HUMAN_SQL}
     GROUP BY country ORDER BY n DESC LIMIT 8`
  ).bind(week).all();
  const emails = await env.DB.prepare(
    `SELECT path, COUNT(*) AS n FROM mail_clicks WHERE ts >= ?
     GROUP BY path ORDER BY n DESC LIMIT 10`
  ).bind(week).all();
  const siteTerms = await env.DB.prepare(
    `SELECT term, COUNT(*) AS n, COUNT(DISTINCT sid) AS s FROM searches
     WHERE ts >= ? AND kind = 'site' GROUP BY term ORDER BY n DESC LIMIT 15`
  ).bind(week).all();
  const refTerms = await env.DB.prepare(
    `SELECT term, COUNT(*) AS n, COUNT(DISTINCT sid) AS s FROM searches
     WHERE ts >= ? AND kind = 'ref' GROUP BY term ORDER BY n DESC LIMIT 15`
  ).bind(week).all();
  return {
    pages: pages.results || [],
    emails: emails.results || [],
    read: read.results || [],
    countries: countries.results || [],
    siteTerms: siteTerms.results || [],
    refTerms: refTerms.results || [],
  };
}

async function trail(env, sid) {
  if (!sid) return { visits: [], clicks: [], mails: [], searches: [] };
  const visits = await env.DB.prepare(
    `SELECT path, referrer, ts, country, ua FROM visits WHERE sid = ? ORDER BY ts ASC LIMIT 200`
  ).bind(sid).all();
  const clicks = await env.DB.prepare(
    `SELECT path, ts FROM wa_clicks WHERE sid = ? ORDER BY ts ASC LIMIT 50`
  ).bind(sid).all();
  const mails = await env.DB.prepare(
    `SELECT path, href, ts FROM mail_clicks WHERE sid = ? ORDER BY ts ASC LIMIT 50`
  ).bind(sid).all();
  const searches = await env.DB.prepare(
    `SELECT kind, term, ts FROM searches WHERE sid = ? ORDER BY ts ASC LIMIT 50`
  ).bind(sid).all();
  return {
    visits: visits.results || [],
    clicks: clicks.results || [],
    mails: mails.results || [],
    searches: searches.results || [],
  };
}

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/* ---------------------------------------------------------------- router -- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") return empty(origin);

    /* --- collection ------------------------------------------------------ */

    if (request.method === "POST" && url.pathname === "/v") {
      const body = await readJson(request);
      if (!body || !sidOk(body.sid) || !body.path) return empty(origin, 400);
      const m = await meta(request, env);
      if (isBot(m.ua)) return empty(origin);
      await env.DB.prepare(
        `INSERT INTO visits (sid, path, referrer, ts, width, lang, country, city, ua, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.sid.toLowerCase(),
        clean(body.path, 220),
        clean(body.ref, 300),
        num(body.ts) || Date.now(),
        num(body.w),
        clean(body.lang, 12),
        m.country,
        m.city,
        m.ua,
        m.ip_hash
      ).run();
      // The term an engine sent them with, when the engine still passes it.
      const came = refQuery(body.ref) || pathTerm(body.path);
      if (came) {
        const sid = body.sid.toLowerCase();
        const dup = await env.DB.prepare(
          `SELECT 1 AS ok FROM searches WHERE sid = ? AND kind = 'ref' AND term = ? LIMIT 1`
        ).bind(sid, came).first();
        if (!dup) {
          await env.DB.prepare(
            `INSERT INTO searches (sid, kind, term, path, ts, country, city, ua)
             VALUES (?, 'ref', ?, ?, ?, ?, ?, ?)`
          ).bind(sid, came, clean(body.path, 220), Date.now(), m.country, m.city, m.ua).run();
        }
      }
      return empty(origin);
    }

    // What the visitor typed into the site's own search box.
    if (request.method === "POST" && url.pathname === "/s") {
      const body = await readJson(request);
      if (!body || !sidOk(body.sid)) return empty(origin, 400);
      const term = clean(body.term, 80).replace(/\s+/g, " ");
      if (term.length < 2) return empty(origin, 400);
      const m = await meta(request, env);
      if (isBot(m.ua)) return empty(origin);
      const sid = body.sid.toLowerCase();
      const recent = await env.DB.prepare(
        `SELECT 1 AS ok FROM searches WHERE sid = ? AND kind = 'site' AND term = ? AND ts > ? LIMIT 1`
      ).bind(sid, term, Date.now() - 30 * 60000).first();
      if (!recent) {
        await env.DB.prepare(
          `INSERT INTO searches (sid, kind, term, path, ts, country, city, ua)
           VALUES (?, 'site', ?, ?, ?, ?, ?, ?)`
        ).bind(sid, term, clean(body.path, 220), Date.now(), m.country, m.city, m.ua).run();
      }
      return empty(origin);
    }

    if (request.method === "POST" && url.pathname === "/wa") {
      const body = await readJson(request);
      if (!body || !sidOk(body.sid) || !body.path) return empty(origin, 400);
      const m = await meta(request, env);
      await env.DB.prepare(
        `INSERT INTO wa_clicks (sid, path, referrer, ts, width, lang, country, city, ua, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.sid.toLowerCase(),
        clean(body.path, 220),
        clean(body.ref, 300),
        num(body.ts) || Date.now(),
        num(body.w),
        clean(body.lang, 12),
        m.country,
        m.city,
        m.ua,
        m.ip_hash
      ).run();
      return empty(origin);
    }

    // Form events: whether the quote form was seen, typed into, rejected or sent.
    // The pageview table cannot answer that, and "no enquiries" is ambiguous
    // between nobody reaching the form and the form failing them.
    if (request.method === "POST" && url.pathname === "/e") {
      const body = await readJson(request);
      if (!body || !sidOk(body.sid) || !FORM_EVENTS.has(body.name)) return empty(origin, 400);
      const m = await meta(request, env);
      if (isBot(m.ua)) return empty(origin);
      await env.DB.prepare(
        `INSERT INTO form_events (sid, name, path, detail, ts, width, lang, country, city, ua, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.sid.toLowerCase(),
        body.name,
        clean(body.path, 220),
        clean(body.detail, 80),
        num(body.ts) || Date.now(),
        num(body.w),
        clean(body.lang, 12),
        m.country,
        m.city,
        m.ua,
        m.ip_hash
      ).run();
      return empty(origin);
    }

    // A click on a mailto: link. All the site can see is that the buyer opened
    // their mail client - whether the message was sent happens outside the web.
    if (request.method === "POST" && url.pathname === "/mail") {
      const body = await readJson(request);
      if (!body || !sidOk(body.sid) || !body.path) return empty(origin, 400);
      const m = await meta(request, env);
      if (isBot(m.ua)) return empty(origin);
      await env.DB.prepare(
        `INSERT INTO mail_clicks (sid, path, href, referrer, ts, width, lang, country, city, ua, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        body.sid.toLowerCase(),
        clean(body.path, 220),
        clean(body.href, 300),
        clean(body.ref, 300),
        num(body.ts) || Date.now(),
        num(body.w),
        clean(body.lang, 12),
        m.country,
        m.city,
        m.ua,
        m.ip_hash
      ).run();
      return empty(origin);
    }

    if (request.method === "POST" && url.pathname === "/inq") {
      const body = await readJson(request);
      if (!body) return empty(origin, 400);
      const email = clean(body.email, 200);
      const note = clean(body.note, 4000);
      // "qty" is the form's name, "quantity" the column's; accept either.
      const qty = clean(body.qty || body.quantity, 120);
      const subject = clean(body.subject, 200);
      if (!email || email.indexOf("@") < 1) return empty(origin, 400);
      if (!note && !qty && !subject) return empty(origin, 400);

      const sid = sidOk(body.sid) ? body.sid.toLowerCase() : null;
      // A double-clicked submit must not become two enquiries.
      const recent = await env.DB.prepare(
        `SELECT id FROM inquiries WHERE email = ? AND ts > ? LIMIT 1`
      ).bind(email, Date.now() - 60000).first();
      if (recent) return json({ ok: true, id: recent.id, dup: true }, origin);

      const m = await meta(request, env);
      const row = await env.DB.prepare(
        `INSERT INTO inquiries (sid, name, email, company, phone, quantity, target, needed,
                                note, subject, page, source, referrer, country, city, ua, ip_hash, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        sid,
        clean(body.name, 120),
        email,
        clean(body.company, 160),
        clean(body.phone, 60),
        qty,
        clean(body.target, 120),
        clean(body.needed, 120),
        note,
        subject,
        clean(body.page, 300),
        clean(body.source, 40),
        clean(body.ref, 300),
        m.country,
        m.city,
        m.ua,
        m.ip_hash,
        Date.now()
      ).run();
      return json({ ok: true, id: row.meta ? row.meta.last_row_id : null }, origin);
    }

    /* --- dashboard ------------------------------------------------------- */

    if (url.pathname === "/health") {
      try {
        await env.DB.prepare("SELECT 1").first();
        return json({ ok: true }, origin);
      } catch (e) {
        return json({ ok: false, error: String(e).slice(0, 200) }, origin, 500);
      }
    }

    if (url.pathname === "/" ) {
      return new Response("Yongli enquiry backend. Dashboard at /admin.\n", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const isAdmin =
      url.pathname === "/admin" ||
      url.pathname === "/admin/trail" ||
      url.pathname === "/admin.csv" ||
      url.pathname === "/admin/status" ||
      url.pathname.startsWith("/admin/inq/");

    if (isAdmin) {
      const state = passOk(request, env);
      if (state !== true) return unauthorised(state);

      if (request.method === "POST" && url.pathname === "/admin/status") {
        const form = await request.formData();
        const id = Number(form.get("id"));
        const status = String(form.get("status") || "");
        if (Number.isFinite(id) && STATUSES.includes(status)) {
          await env.DB.prepare(`UPDATE inquiries SET status = ? WHERE id = ?`).bind(status, id).run();
        }
        const back = String(form.get("back") || "/admin");
        return new Response(null, {
          status: 303,
          headers: { Location: back.startsWith("/admin") ? back : "/admin", "cache-control": "no-store" },
        });
      }

      if (url.pathname === "/admin.csv") {
        const days = Number(url.searchParams.get("days") || 0);
        const status = url.searchParams.get("status") || "";
        const q = (url.searchParams.get("q") || "").trim();
        const { rows } = await listEnquiries(env, { days, status, q, limit: 5000, offset: 0 });
        const head = ["received", "name", "email", "company", "phone", "quantity", "target",
                      "needed", "subject", "page", "country", "status", "sid", "note"];
        const lines = [head.join(",")].concat(
          rows.map((r) =>
            [
              new Date(r.ts).toISOString(),
              r.name, r.email, r.company, r.phone, r.quantity, r.target, r.needed,
              r.subject, r.page, r.country, r.status, r.sid, r.note,
            ].map(csvCell).join(",")
          )
        );
        return new Response("\uFEFF" + lines.join("\r\n"), {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": 'attachment; filename="yongli-enquiries.csv"',
            "cache-control": "no-store",
          },
        });
      }

      const inqMatch = url.pathname.match(/^\/admin\/inq\/(\d{1,12})$/);
      if (inqMatch) {
        const row = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ?`)
          .bind(Number(inqMatch[1]))
          .first();
        if (!row) return new Response(errorPage("No such enquiry"), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
        const t = await trail(env, row.sid);
        return new Response(enquiry(row, t), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }

      if (url.pathname === "/admin/trail") {
        const sid = (url.searchParams.get("sid") || "").trim().toLowerCase();
        if (!sidOk(sid)) {
          return new Response(errorPage("That is not a ref we issue."), {
            status: 400,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        const t = await trail(env, sid);
        return new Response(trailPage(sid, t), {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }

      if (url.pathname === "/admin") {
        const days = Number(url.searchParams.get("days") || 7);
        const status = url.searchParams.get("status") || "";
        const q = (url.searchParams.get("q") || "").trim();
        const page = Math.max(0, Number(url.searchParams.get("p") || 0));
        const limit = 40;
        const [k, ins, list] = await Promise.all([
          kpis(env),
          insights(env),
          listEnquiries(env, { days, status, q, limit, offset: page * limit }),
        ]);
        return new Response(
          dashboard({ k, insights: ins, ev: k.ev || {}, list, days, status, q, page, limit }),
          { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
        );
      }
    }

    return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain" } });
  },

  // Cloudflare Cron: drop anything past the retention window.
  async scheduled(_event, env) {
    const cutoff = Date.now() - RETENTION_DAYS * 86400000;
    await env.DB.batch([
      env.DB.prepare("DELETE FROM visits WHERE ts < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM wa_clicks WHERE ts < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM form_events WHERE ts < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM mail_clicks WHERE ts < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM searches WHERE ts < ?").bind(cutoff),
    ]);
  },
};

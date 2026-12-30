-- oemkitchenware.com enquiry backend.
--
-- Privacy shape, deliberate rather than accidental:
--   * sid is generated per browser tab by the page script and dies with the tab;
--     there is no cookie and no cross-site identifier;
--   * the IP never leaves the Worker readable - only a salted SHA-256;
--   * country/city come from Cloudflare's request.cf, so no GeoIP vendor;
--   * rows older than the retention window are deleted nightly.
--
-- Apply with:
--   wrangler d1 execute yongli_wa --remote --file=schema.sql
--   wrangler d1 execute yongli_wa --local  --file=schema.sql

-- Every page a visitor opened. This is what lets the dashboard answer "what did
-- this buyer read before writing?" instead of guessing from the enquiry text.
CREATE TABLE IF NOT EXISTS visits (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT NOT NULL,
  path      TEXT NOT NULL,
  referrer  TEXT,
  ts        INTEGER NOT NULL,
  width     INTEGER,
  lang      TEXT,
  country   TEXT,
  city      TEXT,
  ua        TEXT,
  ip_hash   TEXT
);

CREATE INDEX IF NOT EXISTS idx_visits_sid ON visits (sid);
CREATE INDEX IF NOT EXISTS idx_visits_ts  ON visits (ts);

-- One row per click on a WhatsApp link.
CREATE TABLE IF NOT EXISTS wa_clicks (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT NOT NULL,
  path      TEXT NOT NULL,
  referrer  TEXT,
  ts        INTEGER NOT NULL,
  width     INTEGER,
  lang      TEXT,
  country   TEXT,
  city      TEXT,
  ua        TEXT,
  ip_hash   TEXT
);

CREATE INDEX IF NOT EXISTS idx_wa_sid ON wa_clicks (sid);
CREATE INDEX IF NOT EXISTS idx_wa_ts  ON wa_clicks (ts);

-- One row per click on a mailto: link. The site can only see that the buyer's mail
-- client was opened; whether the message was sent is outside the browser.
CREATE TABLE IF NOT EXISTS mail_clicks (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT NOT NULL,
  path      TEXT NOT NULL,
  href      TEXT,
  referrer  TEXT,
  ts        INTEGER NOT NULL,
  width     INTEGER,
  lang      TEXT,
  country   TEXT,
  city      TEXT,
  ua        TEXT,
  ip_hash   TEXT
);

CREATE INDEX IF NOT EXISTS idx_mail_sid ON mail_clicks (sid);
CREATE INDEX IF NOT EXISTS idx_mail_ts  ON mail_clicks (ts);

-- Search terms, two kinds in one table.
--   'ref'  the term a search engine sent the visitor with (q=/wd= in the referrer,
--          or ?utm_term= on the landing URL). Google no longer passes it.
--   'site' what the visitor typed into the site's own search box.
CREATE TABLE IF NOT EXISTS searches (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT NOT NULL,
  kind      TEXT NOT NULL,
  term      TEXT NOT NULL,
  path      TEXT,
  ts        INTEGER NOT NULL,
  country   TEXT,
  city      TEXT,
  ua        TEXT
);

CREATE INDEX IF NOT EXISTS idx_searches_ts   ON searches (ts);
CREATE INDEX IF NOT EXISTS idx_searches_sid  ON searches (sid);
CREATE INDEX IF NOT EXISTS idx_searches_kind ON searches (kind, term);

-- One row per quote-form event (seen, started, rejected, submitted, sent, failed).
-- The pageview table cannot tell "nobody reached the form" from "the form failed".
CREATE TABLE IF NOT EXISTS form_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT NOT NULL,
  name      TEXT NOT NULL,
  path      TEXT,
  detail    TEXT,
  ts        INTEGER NOT NULL,
  width     INTEGER,
  lang      TEXT,
  country   TEXT,
  city      TEXT,
  ua        TEXT,
  ip_hash   TEXT
);

CREATE INDEX IF NOT EXISTS idx_form_events_ts ON form_events (ts);
CREATE INDEX IF NOT EXISTS idx_form_events_sid ON form_events (sid);

-- One row per enquiry. The email still goes out through Web3Forms; this table is
-- the copy nobody can lose, and the only place the enquiry keeps its sid.
CREATE TABLE IF NOT EXISTS inquiries (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sid       TEXT,
  name      TEXT,
  email     TEXT,
  company   TEXT,
  phone     TEXT,
  quantity  TEXT,
  target    TEXT,
  needed    TEXT,
  note      TEXT,
  subject   TEXT,
  page      TEXT,
  source    TEXT,
  referrer  TEXT,
  country   TEXT,
  city      TEXT,
  ua        TEXT,
  ip_hash   TEXT,
  ts        INTEGER NOT NULL,
  status    TEXT DEFAULT 'new',
  starred   INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_inq_ts    ON inquiries (ts);
CREATE INDEX IF NOT EXISTS idx_inq_email ON inquiries (email);
CREATE INDEX IF NOT EXISTS idx_inq_sid   ON inquiries (sid);

/**
 * Server-rendered dashboard for the enquiry backend.
 *
 * No build step and no client framework on purpose: this page is opened from a
 * phone in a factory office as often as from a desk, and a 12 kB HTML response
 * with Basic auth beats shipping a SPA to render one table.
 */

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Cloudflare Workers have no timezone database; the office runs on UTC+8.
function fmt(ms, withDate = true) {
  if (!ms) return "";
  const d = new Date(ms + 8 * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  if (!withDate) return time;
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${time}`;
}

function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const short = (path, n = 46) => {
  const p = String(path || "").replace(/^https?:\/\/[^/]+/, "");
  return p.length > n ? p.slice(0, n - 1) + "…" : p;
};

const STATUS_LABEL = { new: "new", quoted: "quoted", won: "won", dead: "dead" };

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:#f6f4ef;color:#1a1a2e;
     font-size:14px;line-height:1.5}
a{color:#006070}
header{background:#1a1a2e;color:#fff;padding:14px 22px}
header .hwrap{max-width:1280px;margin:0 auto;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
header h1{font-size:15px;font-weight:600;letter-spacing:.01em}
header .sp{flex:1}
header a{color:#fff;text-decoration:none;font-size:12.5px;opacity:.85;border:1px solid rgba(255,255,255,.28);
         padding:5px 11px;border-radius:20px}
header a:hover{opacity:1;border-color:#fff}
.wrap{max-width:1280px;margin:0 auto;padding:20px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin-bottom:18px}
.kpi{background:#fff;border:1px solid #e6e1d5;border-radius:10px;padding:12px 14px}
.kpi b{display:block;font-size:1.5rem;line-height:1.2;font-variant-numeric:tabular-nums}
.kpi span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:#9a9384;margin-top:3px}
.kpi.hot b{color:#b3541e}
.bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
.bar input[type=text]{padding:7px 11px;border:1px solid #d9d2c2;border-radius:7px;font:inherit;min-width:220px;background:#fff}
.bar select{padding:7px 9px;border:1px solid #d9d2c2;border-radius:7px;font:inherit;background:#fff}
.bar button{padding:7px 14px;border:0;border-radius:7px;background:#1a1a2e;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.bar .muted{color:#8b8577;font-size:12.5px}
.cols{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px;align-items:start}
.card{background:#fff;border:1px solid #e6e1d5;border-radius:10px;overflow:hidden}
.card h2{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#9a9384;padding:12px 14px;
         border-bottom:1px solid #f0ece2;font-weight:700}
table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:#a8a191;
   font-weight:700;padding:9px 12px;border-bottom:1px solid #eee9dd;background:#fcfbf8;white-space:nowrap}
td{padding:9px 12px;border-bottom:1px solid #f4f1e9;vertical-align:top}
tr:last-child td{border-bottom:0}
tr:hover td{background:#fcfbf6}
td.t{white-space:nowrap;color:#8b8577;font-size:12px;font-variant-numeric:tabular-nums}
td.n{font-weight:600}
td.n small{display:block;font-weight:400;color:#8b8577;font-size:11.5px}
.pill{display:inline-block;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;
      padding:2px 7px;border-radius:20px;border:1px solid}
.pill.new{background:#fff4e3;border-color:#eccfa0;color:#a06a1c}
.pill.quoted{background:#eaf4f5;border-color:#bcd9dc;color:#006070}
.pill.won{background:#eaf5ec;border-color:#bcdcc4;color:#2e7d43}
.pill.dead{background:#f2f2f0;border-color:#dcdcd6;color:#8b8577}
.empty{padding:26px 16px;color:#8b8577;text-align:center}
.side .card{margin-bottom:14px}
.side ol{list-style:none;padding:4px 0}
.side li{padding:7px 14px;display:flex;gap:8px;font-size:12.5px;border-bottom:1px solid #f7f4ee}
.side li:last-child{border-bottom:0}
.side li .p{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#3d3a33}
.side li .c{color:#b3541e;font-weight:700;font-variant-numeric:tabular-nums}
.pager{display:flex;gap:10px;align-items:center;padding:12px 14px;color:#8b8577;font-size:12.5px}
.pager a{border:1px solid #d9d2c2;padding:4px 10px;border-radius:6px;text-decoration:none;color:#1a1a2e}
/* enquiry detail */
.detail h1{font-size:1.15rem;margin-bottom:2px}
.detail .sub{color:#8b8577;font-size:12.5px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:16px;align-items:start}
.fields{padding:6px 0}
.fields div{display:grid;grid-template-columns:130px minmax(0,1fr);gap:10px;padding:8px 16px;border-bottom:1px solid #f7f4ee}
.fields div:last-child{border-bottom:0}
.fields dt{color:#9a9384;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;padding-top:1px}
.fields dd{word-break:break-word}
.note{padding:14px 16px;white-space:pre-wrap;background:#fcfbf7;border:1px solid #f0ece2;border-radius:8px;
      margin:0 16px 14px;font-size:13.5px;line-height:1.7}
.step{display:flex;gap:10px;padding:8px 16px;border-bottom:1px solid #f7f4ee;font-size:12.5px}
.step:last-child{border-bottom:0}
.step .tm{width:52px;color:#9a9384;flex:none;font-variant-numeric:tabular-nums}
.step .pt{flex:1;min-width:0;line-height:1.45;overflow-wrap:anywhere}
.step .pt small{display:block;color:#b3ab99}
.step.wa{background:#f2faf4}
.step.wa .pt b{color:#2e7d43}
.step.mail{background:#f3f7fb}
.step.mail .pt b{color:#2c5f8a}
.step.search{background:#fbf7ee}
.step.search .pt b{color:#8a6d2f}
.acts{display:flex;gap:6px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid #f0ece2;background:#fcfbf8}
.acts form{display:flex;gap:6px}
.acts button{border:1px solid #d9d2c2;background:#fff;padding:6px 12px;border-radius:20px;font:inherit;
             font-size:12px;font-weight:600;cursor:pointer;color:#3d3a33}
.acts button:hover{border-color:#1a1a2e;color:#1a1a2e}
.acts button.on{background:#1a1a2e;border-color:#1a1a2e;color:#fff}
.hint{padding:12px 16px;font-size:12.5px;color:#6f6a5e;line-height:1.65}
.hint p+p{margin-top:8px}
.hint code{background:#f2efe7;border-radius:4px;padding:1px 5px;font-size:11.5px}
.back{display:inline-block;margin-bottom:14px;font-size:12.5px;text-decoration:none;color:#6f6a5e}
@media(max-width:1000px){.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
  .cols,.grid{grid-template-columns:1fr}}
@media(max-width:560px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  table.hide-sm td.c,table.hide-sm th.c{display:none}}
`;

function head(title) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title><style>${CSS}</style></head><body>`;
}

const bar = (extra = "") => `<header><div class="hwrap">
  <h1>Yongli &middot; enquiries</h1>
  <span class="sp"></span>
  <a href="/admin?days=7">7 days</a>
  <a href="/admin?days=30">30 days</a>
  <a href="/admin.csv?days=0">CSV</a>
  ${extra}
</div></header>`;

export function dashboard({ k, insights, ev = {}, list, days, status, q, page, limit }) {
  const total = list.total;
  const pages = Math.max(1, Math.ceil(total / limit));
  const evSessions = (key) => (ev[key] && ev[key].s) || 0;
  const evRow = (key, label) =>
    `<li><span class="p">${label}</span><span class="c">${evSessions(key)}</span></li>`;
  const qs = (over = {}) => {
    const p = new URLSearchParams({ days: String(days), status, q, ...over });
    return "/admin?" + p.toString();
  };
  const rows = list.rows
    .map((r) => {
      // Quote-form enquiries carry only an email unless the buyer filled the
      // optional fields, so fall back to the local part rather than "(no name)".
      const who = r.company || r.name || (r.email ? String(r.email).split("@")[0] : "(no name)");
      return `<tr>
        <td class="t">${fmt(r.ts)}<small style="display:block;color:#b3ab99">${ago(r.ts)}</small></td>
        <td class="n"><a href="/admin/inq/${r.id}">${esc(who)}</a><small>${esc(r.email || "")}</small></td>
        <td class="c">${esc(short(r.subject || r.page, 54))}${
        r.note ? `<small style="display:block;color:#a8a191;font-size:11.5px;margin-top:2px">${esc(
          short(r.note.replace(/\s+/g, " "), 64)
        )}</small>` : ""
      }</td>
        <td class="c">${r.quantity ? esc(short(r.quantity, 18)) : "—"}</td>
        <td class="c"><span class="pill ${esc(r.status || "new")}">${esc(STATUS_LABEL[r.status] || "new")}</span></td>
        <td class="c" style="white-space:nowrap;color:#8b8577;font-size:12px">${esc(r.country || "")}</td>
      </tr>`;
    })
    .join("");

  const termList = (title, items, emptyText) =>
    `<div class="card"><h2>${esc(title)}</h2>${
      items.length
        ? "<ol>" +
          items
            .map(
              (i) =>
                `<li><span class="p">${esc(short(i.term, 42))}</span><span class="c">${i.n}</span></li>`
            )
            .join("") +
          "</ol>"
        : `<p class="empty">${esc(emptyText || "nothing yet")}</p>`
    }</div>`;

  const sideList = (title, items, unit) =>
    `<div class="card"><h2>${esc(title)}</h2>${
      items.length
        ? "<ol>" +
          items
            .map(
              (i) =>
                `<li><span class="p" title="${esc(i.path)}">${esc(short(i.path, 40))}</span>` +
                `<span class="c">${i.n}</span></li>`
            )
            .join("") +
          "</ol>"
        : '<p class="empty">nothing yet</p>'
    }</div>`;

  return (
    head("Enquiries &middot; Yongli") +
    bar() +
    `<div class="wrap">
    <div class="kpis">
      <div class="kpi hot"><b>${k.inq.fresh || 0}</b><span>unanswered</span></div>
      <div class="kpi"><b>${k.inq.d1 || 0}</b><span>enquiries 24h</span></div>
      <div class="kpi"><b>${k.inq.d7 || 0}</b><span>enquiries 7d</span></div>
      <div class="kpi"><b>${k.wa.d7 || 0}</b><span>WhatsApp 7d</span></div>
      <div class="kpi"><b>${(k.mail && k.mail.d7) || 0}</b><span>Email clicks 7d</span></div>
      <div class="kpi"><b>${k.visits.d7 || 0}</b><span>page views 7d</span></div>
      <div class="kpi"><b>${k.visits.sids7 || 0}</b><span>visitors 7d</span></div>
    </div>
    <p style="margin:-6px 0 16px;font-size:12.5px;color:#8b8577">Traffic numbers and the form funnel leave out crawler user-agents.</p>

    <form class="bar" method="get" action="/admin">
      <input type="text" name="q" value="${esc(q)}" placeholder="email, company, code, message…">
      <select name="days">
        ${[
          [0, "all time"],
          [1, "24 hours"],
          [7, "7 days"],
          [30, "30 days"],
        ]
          .map(
            ([v, l]) =>
              `<option value="${v}"${Number(days) === v ? " selected" : ""}>${l}</option>`
          )
          .join("")}
      </select>
      <select name="status">
        ${[["", "any status"], ...Object.keys(STATUS_LABEL).map((s) => [s, STATUS_LABEL[s]])]
          .map(
            ([v, l]) =>
              `<option value="${v}"${status === v ? " selected" : ""}>${l}</option>`
          )
          .join("")}
      </select>
      <button type="submit">Filter</button>
      <span class="muted">${total} enquiry${total === 1 ? "" : "s"} &middot; page ${page + 1} of ${pages}</span>
    </form>

    <form class="bar" method="get" action="/admin/trail">
      <input type="text" name="sid" placeholder="ref from an email or WhatsApp, e.g. k8f2m1">
      <button type="submit">Open trail</button>
      <span class="muted">The Ref: line a mailto link puts in the body, or the [id] in a WhatsApp message.</span>
    </form>

    <div class="cols">
      <div class="card">
        <table class="hide-sm">
          <thead><tr>
            <th>Received</th><th>Buyer</th><th class="c">Asked about</th>
            <th class="c">Quantity</th><th class="c">Status</th><th class="c">From</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="empty">No enquiries in this window.</td></tr>'}</tbody>
        </table>
        <div class="pager">
          ${page > 0 ? `<a href="${qs({ p: page - 1 })}">&larr; newer</a>` : ""}
          ${page + 1 < pages ? `<a href="${qs({ p: page + 1 })}">older &rarr;</a>` : ""}
          <span>${total} total</span>
        </div>
      </div>

      <div class="side">
        <div class="card"><h2>Quote form funnel (30d, sessions)</h2>
          <ol>
            ${evRow("form_open", "Saw the form")}
            ${evRow("form_start", "Started typing")}
            ${evRow("form_submit", "Pressed send")}
            ${evRow("form_sent", "Sent OK")}
            ${evRow("form_fail", "Send failed")}
            ${evRow("form_error", "Blocked by validation")}
          </ol>
          <p class="hint">Counted per browser tab. A blank funnel under "Saw the form" means nobody scrolled to a form at all.</p>
        </div>
        ${sideList("Pages that led to WhatsApp (30d)", insights.pages)}
        ${sideList("Pages that led to Email (30d)", insights.emails || [])}
        ${sideList("Most read pages (30d)", insights.read)}
        ${termList("Searched on the site (30d)", insights.siteTerms || [], "no site search yet")}
        ${termList("Came in searching for (30d)", insights.refTerms || [], "only Bing, DuckDuckGo, Baidu and ?utm_term= pass the query; Google hides it - see Search Console")}
        <div class="card"><h2>Where visitors are (30d)</h2>
          ${
            insights.countries.length
              ? `<ol>${insights.countries
                  .map(
                    (c) =>
                      `<li><span class="p">${esc(c.country)}</span><span class="c">${c.n}</span></li>`
                  )
                  .join("")}</ol>`
              : '<p class="empty">nothing yet</p>'
          }
        </div>
      </div>
    </div>
    </div></body></html>`
  );
}

// The ref a mailto link puts in the body, or the id a WhatsApp message carries,
// lands here: one tab's page views, WhatsApp clicks and mail clicks in order.
export function trailPage(sid, t) {
  const steps = (t.visits || [])
    .map(
      (v, i) => `<div class="step"><span class="tm">${fmt(v.ts, false)}</span>
        <span class="pt">${esc(v.path)}${
        v.referrer ? `<small>came from ${esc(short(v.referrer, 70))}</small>` : ""
      }</span>
        <span class="tm">${i === 0 ? "start" : "+" + Math.round((v.ts - t.visits[0].ts) / 60000) + "m"}</span></div>`
    )
    .join("");
  const clicks = (t.clicks || [])
    .map(
      (c) => `<div class="step wa"><span class="tm">${fmt(c.ts, false)}</span>
        <span class="pt"><b>WhatsApp opened</b><small>from ${esc(c.path)}</small></span></div>`
    )
    .join("");
  const mails = (t.mails || [])
    .map(
      (c) => `<div class="step mail"><span class="tm">${fmt(c.ts, false)}</span>
        <span class="pt"><b>Email client opened</b><small>from ${esc(c.path)}</small></span></div>`
    )
    .join("");
  const searches = (t.searches || [])
    .map(
      (s) => `<div class="step search"><span class="tm">${fmt(s.ts, false)}</span>
        <span class="pt"><b>${s.kind === "ref" ? "Came in with" : "Searched"}</b> &ldquo;${esc(s.term)}&rdquo;</span></div>`
    )
    .join("");
  const empty = !steps && !clicks && !mails && !searches;
  return (
    head("Trail " + sid) +
    bar() +
    `<div class="wrap detail">
      <a class="back" href="/admin">&larr; all enquiries</a>
      <h1>Trail ${esc(sid)}</h1>
      <p class="sub">What this tab read and clicked, oldest first. So far no enquiry carries this ref.</p>
      <div class="card" style="max-width:760px">
        <h2>Pages, WhatsApp and email</h2>
        ${empty ? '<p class="empty">Nothing recorded for this ref. It may have expired (90 days) or been mistyped.</p>' : steps + searches + clicks + mails}
      </div>
    </div></body></html>`
  );
}

export function enquiry(row, t) {
  const statusBtns = Object.keys(STATUS_LABEL)
    .map(
      (s) => `<form method="post" action="/admin/status">
        <input type="hidden" name="id" value="${row.id}">
        <input type="hidden" name="status" value="${s}">
        <input type="hidden" name="back" value="/admin/inq/${row.id}">
        <button class="${row.status === s ? "on" : ""}">${STATUS_LABEL[s]}</button>
      </form>`
    )
    .join("");

  const field = (k, v) =>
    v ? `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>` : "";

  const steps = (t.visits || [])
    .map(
      (v, i) => `<div class="step"><span class="tm">${fmt(v.ts, false)}</span>
        <span class="pt">${esc(v.path)}${
        v.referrer ? `<small>came from ${esc(short(v.referrer, 70))}</small>` : ""
      }</span>
        <span class="tm">${i === 0 ? "start" : "+" + Math.round((v.ts - t.visits[0].ts) / 60000) + "m"}</span></div>`
    )
    .join("");

  const clicks = (t.clicks || [])
    .map(
      (c) => `<div class="step wa"><span class="tm">${fmt(c.ts, false)}</span>
        <span class="pt"><b>WhatsApp opened</b><small>from ${esc(c.path)}</small></span></div>`
    )
    .join("");

  const mails = (t.mails || [])
    .map(
      (c) => `<div class="step mail"><span class="tm">${fmt(c.ts, false)}</span>
        <span class="pt"><b>Email client opened</b><small>from ${esc(c.path)}</small></span></div>`
    )
    .join("");

  const searches = (t.searches || [])
    .map(
      (s) => `<div class="step search"><span class="tm">${fmt(s.ts, false)}</span>
        <span class="pt"><b>${s.kind === "ref" ? "Came in with" : "Searched"}</b> &ldquo;${esc(s.term)}&rdquo;</span></div>`
    )
    .join("");

  const waBody = "Hi Yongli, following up on enquiry #" + row.id +
    (row.sid ? " (ref " + row.sid + ")" : "") + ".";

  return (
    head("Enquiry #" + row.id) +
    bar() +
    `<div class="wrap detail">
      <a class="back" href="/admin">&larr; all enquiries</a>
      <h1>${esc(row.company || row.name || row.email)}</h1>
      <p class="sub">#${row.id} &middot; ${fmt(row.ts)} (${ago(row.ts)}) &middot;
        ${esc(row.country || "unknown")}${row.city ? " / " + esc(row.city) : ""}</p>

      <div class="grid">
        <div>
          <div class="card">
            <h2>The enquiry</h2>
            <dl class="fields">
              ${field("Name", row.name)}
              ${field("Email", row.email)}
              ${field("Company", row.company)}
              ${field("Phone", row.phone)}
              ${field("Quantity", row.quantity)}
              ${field("Target price", row.target)}
              ${field("Needed by", row.needed)}
              ${field("Subject", row.subject)}
              ${field("Page", row.page)}
              ${field("Source", row.source)}
              ${field("Session", row.sid)}
            </dl>
            ${row.note ? `<div class="note">${esc(row.note)}</div>` : ""}
            <div class="acts">
              ${statusBtns}
              <a href="https://wa.me/8613824296558?text=${encodeURIComponent(waBody)}"
                 target="_blank" rel="noopener"
                 style="border:1px solid #25d366;color:#146c33;background:#fff;padding:6px 12px;
                        border-radius:20px;font-size:12px;font-weight:600;text-decoration:none">
                 WhatsApp them</a>
              <a href="mailto:${esc(row.email)}?subject=${encodeURIComponent("Re: " + (row.subject || "your enquiry"))}"
                 style="border:1px solid #d9d2c2;color:#3d3a33;background:#fff;padding:6px 12px;
                        border-radius:20px;font-size:12px;font-weight:600;text-decoration:none">
                 Reply by email</a>
            </div>
          </div>
        </div>

        <div class="side">
          <div class="card">
            <h2>What they read before writing</h2>
            ${steps || '<p class="empty">No page trail - the visit was logged before this dashboard existed, or the browser blocked the beacon.</p>'}
            ${searches}
            ${clicks}
            ${mails}
          </div>
          <div class="card">
            <h2>How this fits together</h2>
            <div class="hint">
              <p>Page views carry a per-tab session id (<code>${esc(row.sid || "none")}</code>) that dies with
                the tab. The form sends the same id, so the trail above is one visit.</p>
              <p>No cookie is set and no IP is stored readable. Rows older than 90 days are deleted.</p>
            </div>
          </div>
        </div>
      </div>
    </div></body></html>`
  );
}

export function errorPage(message) {
  return (
    head("Not found") +
    `<div class="wrap"><div class="card"><h2>Not found</h2>
      <p class="empty">${esc(message)}</p></div></div></body></html>`
  );
}

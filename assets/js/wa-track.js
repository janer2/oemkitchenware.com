/**
 * Visit and click logging for oemkitchenware.com.
 *
 *   POST /v    one row per page opened
 *   POST /wa   one row per click on a wa.me link
 *   POST /mail one row per click on a mailto: link
 *   POST /s    the term typed into the site's own search box
 *   POST /inq  the enquiry itself, sent by inquiry.js and by the homepage forms
 *
 * The id that ties them together is per browser TAB (sessionStorage), not a
 * cookie: it exists so the dashboard can show what a buyer read before writing,
 * and it dies when the tab closes. Nothing here identifies a person.
 *
 * While API is empty this file does nothing at all - the site works exactly as
 * before, forms still deliver through Web3Forms.
 *
 * The endpoint is a subdomain of the site itself, so it resolves the same way
 * the pages do - no separate hostname for the browser to look up. The
 * workers.dev address still exists as a fallback for debugging from abroad.
 */
(function () {
  "use strict";

  var API = "https://inq.oemkitchenware.com";
  var KEY = "yl_sid";

  function sid() {
    var v = null;
    try { v = sessionStorage.getItem(KEY); } catch (e) {}
    if (!v) {
      v = Math.random().toString(36).slice(2, 8);
      try { sessionStorage.setItem(KEY, v); } catch (e) {}
    }
    return v;
  }

  function post(path, payload) {
    if (!API) return;
    var body = JSON.stringify(payload);
    var url = API + path;
    try {
      if (navigator.sendBeacon) {
        // text/plain keeps this a "simple" request, so no preflight is needed
        if (navigator.sendBeacon(url, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return;
      }
    } catch (e) {}
    try {
      fetch(url, { method: "POST", body: body, keepalive: true, mode: "cors" });
    } catch (e) {}
  }

  var id = sid();

  // Exposed for inquiry.js and the homepage forms: same tab, same id.
  window.YL = {
    api: API,
    sid: id,
    post: post
  };

  if (!API) return;

  // 1) page view
  post("/v", {
    sid: id,
    path: location.pathname + location.search,
    ref: document.referrer || "",
    ts: Date.now(),
    w: window.innerWidth,
    lang: navigator.language
  });

  // 2) WhatsApp and mailto clicks. Every wa.me link already carries "(via ...)" in
  // its text; the id is appended too, so a message that arrives without a database
  // match still resolves by hand. A mailto click only tells us the buyer opened
  // their mail client - the send happens outside the browser - so the same id is
  // put in the body instead: a mail that does arrive can be matched to its trail.
  document.addEventListener(
    "click",
    function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      if (!a) return;
      var href = a.getAttribute("href") || "";

      if (href.indexOf("mailto:") === 0) {
        if (href.indexOf("body=") === -1 && href.indexOf("Ref%3A") === -1) {
          var sep = href.indexOf("?") === -1 ? "?" : "&";
          a.setAttribute(
            "href",
            href + sep + "body=" + encodeURIComponent("Ref: " + id + " (oemkitchenware.com)")
          );
        }
        post("/mail", {
          sid: id,
          path: location.pathname + location.search,
          href: href.slice(0, 280),
          ref: document.referrer || "",
          ts: Date.now(),
          w: window.innerWidth,
          lang: navigator.language
        });
        return;
      }

      if (!a.matches || !a.matches('a[href*="wa.me/"]')) return;
      try {
        var u = new URL(a.href);
        var text = u.searchParams.get("text") || "";
        if (text.indexOf("[" + id + "]") === -1) {
          u.searchParams.set("text", text + " [" + id + "]");
          a.href = u.toString();
        }
      } catch (e) {}
      post("/wa", {
        sid: id,
        path: location.pathname + location.search,
        ref: document.referrer || "",
        ts: Date.now(),
        w: window.innerWidth,
        lang: navigator.language
      });
    },
    true
  );

  // 3) Search terms. The search box asks the index on every pause, so the value
  // is sent once typing settles rather than per keystroke; the same term again
  // in the same tab is dropped. Only the homepage and the reader carry a box,
  // so on every other page this binds to nothing.
  ["searchInput", "readerSearchInput", "tocSearchInput"].forEach(function (boxId) {
    var el = document.getElementById(boxId);
    if (!el) return;
    var timer = null;
    var last = "";
    var send = function () {
      var v = (el.value || "").replace(/\s+/g, " ").trim();
      if (v.length < 2 || v === last) return;
      last = v;
      post("/s", {
        sid: id,
        term: v.slice(0, 80),
        path: location.pathname + location.search,
        ts: Date.now()
      });
    };
    el.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(send, 1200);
    });
    el.addEventListener("change", send);
  });
})();

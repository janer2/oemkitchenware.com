/* Quote form relay + quote list for the product and guide pages.
 *
 * Web3Forms is called from the browser on purpose: the key is bound to the
 * recipient address and their API refuses server-side calls. A failed send
 * hands the buyer a prefilled message rather than an apology, because the
 * enquiry is the whole reason the page exists.
 *
 * The quote list is plain localStorage: a buyer ticks items while browsing,
 * then sends one enquiry carrying every code. Nothing leaves the browser
 * until they submit.
 */
(function () {
  'use strict';

  var W3F_KEY = '8e1553e9-9652-49c3-aa1c-d1f8b792e687';
  var W3F_URL = 'https://api.web3forms.com/submit';
  var WA = '8613824296558';
  var THANKS = '/thank-you/';
  var STORE = 'yongli_quote_v1';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(s) {
    var d = document.createElement('div');
    d.textContent = s == null ? '' : String(s);
    return d.innerHTML;
  }

  // ---- quote list ---------------------------------------------------------

  function readList() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '[]');
      return Object.prototype.toString.call(raw) === '[object Array]' ? raw : [];
    } catch (e) { return []; }
  }

  function writeList(list) {
    try { localStorage.setItem(STORE, JSON.stringify(list.slice(0, 40))); }
    catch (e) { /* private mode - the list just does not persist */ }
  }

  function codes(list) {
    return list.map(function (it) { return it.code; }).join(', ');
  }

  function listSummary(list) {
    return list.map(function (it) {
      return it.code + (it.name ? ' - ' + it.name : '');
    }).join('\n');
  }

  // ---- chip --------------------------------------------------------------

  function renderChip() {
    var list = readList();
    var chip = document.getElementById('qchip');
    if (!list.length) {
      if (chip) chip.parentNode.removeChild(chip);
      return;
    }
    if (!chip) {
      chip = document.createElement('div');
      chip.id = 'qchip';
      chip.className = 'qchip';
      chip.innerHTML = '<button type="button" class="qchip-go"></button>' +
        '<button type="button" class="qchip-x" aria-label="Clear the quote list">&times;</button>';
      document.body.appendChild(chip);
      $('.qchip-go', chip).addEventListener('click', useList);
      $('.qchip-x', chip).addEventListener('click', function () {
        writeList([]);
        syncToggles();
        renderChip();
      });
    }
    $('.qchip-go', chip).textContent = list.length === 1
      ? '1 item in your quote list - send it'
      : list.length + ' items in your quote list - send one enquiry';
  }

  // A click on the chip drops the codes into whichever form this page has:
  // its own quote form, or the contact drawer on the homepage.
  function useList() {
    var list = readList();
    if (!list.length) return;
    var form = $('[data-qform]');
    if (form) {
      var note = $('[name="note"]', form);
      if (note) {
        var codesOnly = codes(list);
        if (note.value.indexOf(codesOnly) === -1) {
          note.value = (note.value ? note.value.replace(/\s+$/, '') + '\n' : '') +
            'Items: ' + listSummary(list);
        }
      }
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var email = $('[name="email"]', form);
      if (email) setTimeout(function () { email.focus({ preventScroll: true }); }, 400);
      return;
    }
    var drawerMessage = document.getElementById('fMessage');
    if (drawerMessage) {
      drawerMessage.value = (drawerMessage.value ? drawerMessage.value.replace(/\s+$/, '') + '\n' : '') +
        'Items: ' + listSummary(list);
    }
    var open = document.getElementById('contactFab');
    if (open) open.click();
  }

  // ---- add / remove buttons ----------------------------------------------

  function syncToggles() {
    var list = readList();
    var have = {};
    list.forEach(function (it) { have[it.code] = true; });
    $$('[data-quote]').forEach(function (btn) {
      var on = !!have[btn.getAttribute('data-quote')];
      btn.classList.toggle('on', on);
      btn.textContent = on ? 'In your quote list' : 'Add to quote list';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function bindToggles() {
    $$('[data-quote]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        var code = btn.getAttribute('data-quote');
        var list = readList();
        var at = -1;
        list.forEach(function (it, i) { if (it.code === code) at = i; });
        if (at > -1) list.splice(at, 1);
        else list.push({ code: code, name: btn.getAttribute('data-name') || '', href: location.pathname });
        writeList(list);
        syncToggles();
        renderChip();
      });
    });
  }

  // ---- form events -------------------------------------------------------

  // What the form reports about itself. One row per stage, per tab: the worker
  // already drops crawlers, and the dashboard counts distinct sids so a double
  // render cannot inflate it.
  function note(ev, detail) {
    var yl = window.YL;
    if (!yl || !yl.post) return;
    yl.post('/e', {
      sid: yl.sid,
      name: ev,
      path: location.pathname + location.search,
      detail: detail || '',
      ts: Date.now(),
      w: window.innerWidth,
      lang: navigator.language
    });
  }

  // Seen vs. actually used. The form sits below the fold on both templates, so
  // "nobody scrolled to it" and "it turned them away" are different problems and
  // only an in-view event tells them apart.
  function watchForm(form) {
    var seen = false, typing = false;
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting || seen) return;
          seen = true;
          io.disconnect();
          note('form_open');
        });
      }, { threshold: 0.4 });
      io.observe(form);
    }
    form.addEventListener('focusin', function () {
      if (typing) return;
      typing = true;
      note('form_start');
    });
  }

  // ---- the form ----------------------------------------------------------

  function collect(form) {
    var get = function (n) {
      var el = $('[name="' + n + '"]', form);
      return el ? el.value.replace(/^\s+|\s+$/g, '') : '';
    };
    var list = readList();
    var ctx = [];
    var code = form.getAttribute('data-code');
    var name = form.getAttribute('data-name');
    if (code) ctx.push('Item: ' + name + ' (' + code + ')');
    var range = form.getAttribute('data-range');
    if (range) ctx.push('Range: ' + range);
    if (list.length) ctx.push('Quote list: ' + codes(list));
    return {
      email: get('email'),
      name: get('name'),
      company: get('company'),
      phone: get('phone'),
      qty: get('qty'),
      target: get('target'),
      needed: get('needed'),
      note: get('note'),
      subject: form.getAttribute('data-subject') ||
        ('Quote request - ' + (code ? code + ' ' + name : name || 'website')),
      context: ctx.join('\n'),
      src: form.getAttribute('data-src') || 'quote'
    };
  }

  function asMessage(d) {
    // The page the enquiry was written on goes first: it is the one thing that
    // is unreadable if it sits under a long message, and it tells you whether
    // to answer "this exact product" or "our range".
    var out = ['From: ' + location.href + ' (' + d.src + ')'];
    var via = document.referrer || '';
    if (via && via.indexOf(location.host) === -1) out.push('Arrived via: ' + via);
    out.push('');
    if (d.context) out.push(d.context);
    if (d.qty) out.push('Quantity: ' + d.qty);
    if (d.target) out.push('Target price: ' + d.target);
    if (d.needed) out.push('Needed by: ' + d.needed);
    if (d.note) out.push('Notes: ' + d.note);
    // The session id also rides in the email, so an enquiry can still be traced
    // to its page trail if the database write is the part that failed.
    var yl = window.YL;
    if (yl && yl.sid) out.push('Ref: ' + yl.sid);
    return out.join('\n');
  }

  // A copy for the dashboard. Fire-and-forget: the email is what the buyer is
  // waiting for, and a logging failure must never block or delay it.
  function record(d, message) {
    var yl = window.YL;
    if (!yl || !yl.api) return;
    yl.post('/inq', {
      sid: yl.sid,
      email: d.email,
      name: d.name || '',
      company: d.company || '',
      phone: d.phone || '',
      quantity: d.qty || '',
      target: d.target || '',
      needed: d.needed || '',
      note: d.note || '',
      subject: d.subject,
      page: location.pathname + location.search,
      source: d.src,
      ref: document.referrer || '',
      ts: Date.now()
    });
  }

  function fallback(form, d) {
    var body = asMessage(d) + '\n\n' + (d.name ? 'Name: ' + d.name + '\n' : '') +
      'Reply to: ' + d.email;
    var mail = 'mailto:info@yonglicc.com?subject=' +
      encodeURIComponent(d.subject) + '&body=' + encodeURIComponent(body);
    var wa = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(body);
    var box = $('.qmsg', form) || document.createElement('p');
    box.className = 'qmsg show';
    box.innerHTML = '<strong>That did not go through.</strong> Your enquiry is already written - ' +
      'pick one: <a href="' + esc(mail) + '">send it by email</a> &middot; ' +
      '<a href="' + esc(wa) + '" target="_blank" rel="noopener">send it on WhatsApp</a>.';
    if (!box.parentNode) form.appendChild(box);
  }

  function bindForms() {
    $$('[data-qform]').forEach(function (form) {
      watchForm(form);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var d = collect(form);
        var box = $('.qmsg', form);
        var btn = $('.qbtn', form);
        if (box) box.className = 'qmsg';
        if (!d.name) {
          if (box) {
            box.className = 'qmsg show err';
            box.textContent = 'Please tell us who we are quoting for.';
          }
          note('form_error', 'name');
          return;
        }
        if (!d.email || d.email.indexOf('@') < 1 || !d.qty) {
          if (box) {
            box.className = 'qmsg show err';
            box.textContent = 'Please add your email and roughly how many pieces you need.';
          }
          note('form_error', 'contact');
          return;
        }
        note('form_submit');
        btn.disabled = true;
        var label = btn.textContent;
        btn.textContent = 'Sending...';
        var msg = asMessage(d);
        record(d, msg);
        var done = function (ok) {
          if (!ok) {
            btn.disabled = false;
            btn.textContent = label;
            note('form_fail');
            fallback(form, d);
            return;
          }
          note('form_sent');
          location.assign(THANKS + '?src=' + encodeURIComponent(d.src));
        };
        fetch(W3F_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            access_key: W3F_KEY,
            subject: d.subject,
            // The domain, not "website", so the inbox itself says where it came
            // from before the message is even opened.
            from_name: 'oemkitchenware.com',
            email: d.email,
            replyto: d.email,
            name: d.name,
            message: msg,
            botcheck: ''
          })
        }).then(function (r) { return r.json(); })
          .then(function (r) {
            done(r && r.success && String(r.success) !== 'false');
          })
          .catch(function () { done(false); });
      });
    });
  }

  // ---- boot --------------------------------------------------------------

  // A link carrying ?quote=CODE1,CODE2 seeds the list, so a buyer who clears
  // storage - or opens the link on a phone after collecting on a laptop - still
  // arrives with their codes attached.
  function seedFromUrl() {
    var m = location.search.match(/[?&]quote=([^&]+)/);
    if (!m) return;
    if (readList().length) return;
    var raw = decodeURIComponent(m[1].replace(/\+/g, ' '));
    var list = raw.split(/[,;]\s*/).filter(function (c) { return c; })
      .map(function (c) { return { code: c, name: '', href: location.pathname }; });
    if (!list.length) return;
    writeList(list);
  }

  // The homepage drawer and About form post through their own handler, so the
  // result can only be seen by wrapping that entry point.
  function watchHomeForms() {
    $$('#aboutForm, #contactForm').forEach(function (form) {
      watchForm(form);
      form.addEventListener('submit', function () { note('form_submit'); });
    });
    var send = window.postInquiry;
    if (typeof send !== 'function') return;
    window.postInquiry = function () {
      var p = send.apply(this, arguments);
      if (p && p.then) {
        p.then(function (r) {
          note(r && r.success && String(r.success) !== 'false' ? 'form_sent' : 'form_fail');
        }).catch(function () { note('form_fail'); });
      }
      return p;
    };
  }

  function boot() {
    bindForms();
    watchHomeForms();
    bindToggles();
    syncToggles();
    seedFromUrl();
    renderChip();
    if (location.search.match(/[?&]quote=/)) setTimeout(useList, 120);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

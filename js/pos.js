/* Payments (/pos/, 2026-12-04; the user approved the mockup and said
 * "go /pos"): a colleague with Finance access (Clients: Billing at Work, an
 * admin always) takes a payment by a HitPay link and QR.
 *
 * The page reads the console's own session (the same client and storage
 * as js/api.js), never a sign-in of its own (docs/rules/security.md): signed
 * out, one card opens the portal in a new tab and this page looks again
 * when it comes back. Every read and act is the database's to allow
 * (`pos_*`) and pay-create's to make; nothing here decides an amount for
 * an invoice or marks a payment paid. Paid arrives from HitPay's webhook
 * alone, read again here every few seconds while a link is shown.
 */
(function () {
  'use strict';
  /* The agency's profile: its home currency's code and sign (release 4, B2a). */
  var AGENCY = window.ADspaceAgency || {};
  var A = window.ADspaceAPI, W = window.ADspaceWords, C = window.ADspaceClock;
  var db = A && A.client;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return W.esc(s); };
  var rm = function (n) { return window.ADspaceMoney.money2(n); };
  /* The page itself (the list and its sheets), drawn only once the
     database lets this person in (js/gate.js): a refused or signed-out
     visitor's page holds none of its words. */
  var G = function (n) { return window.ADspaceIcons ? window.ADspaceIcons.glyph(n) : ''; };
  var APP = [
    '  <div id="app" hidden>',
    '    <div class="viewhead">',
    '      <span class="headmark"><h2>Payments</h2></span>',
    '      <button class="btn btn-primary" id="posNew" type="button">New payment</button>',
    '    </div>',
    '    <section class="panel pos-list">',
    '      <dl class="cx-figs pos-figs" id="posFigs">',
    '        <div><dt>Collected today</dt><dd id="figIn">–</dd></div>',
    '        <div><dt>Waiting</dt><dd id="figWait">–</dd></div>',
    '        <div><dt>Payments today</dt><dd id="figN">–</dd></div>',
    '      </dl>',
    '      <div class="pos-bar">',
    '        <select class="select" id="posRange" data-seg data-strip aria-label="Show">',
    '          <option value="today">Today</option>',
    '          <option value="week">This week</option>',
    '          <option value="all">All</option>',
    '        </select>',
    '        <input class="input pos-find" id="posFind" type="search" placeholder="Search" aria-label="Search payments" autocomplete="off">',
    '      </div>',
    '      <div id="posRows" aria-live="polite"></div>',
    '      <div class="undobar" id="posUndo" hidden></div>',
    '      <div class="msg" id="posMsg"></div>',
    '    </section>',
    '  </div>'
  ].join('\n');
  var SHEETS = [
    /* New payment */
    '<div class="sheet" id="newSheet" hidden>',
    '  <div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="newHeading">',
    '    <div class="sheet-head">',
    '      <h3 id="newHeading">New payment</h3>',
    '      <button class="iconbtn" id="newClose" type="button" aria-label="Close">' + G('x') + '</button>',
    '    </div>',
    '    <div class="sheet-body">',
    '      <div class="row">',
    '        <div><label class="field-label" for="newMode">Amount</label>',
    '          <select class="select" id="newMode" data-seg data-seg-value data-nodraft>',
    '            <option value="invoice">From an invoice</option>',
    '            <option value="custom">Custom amount</option>',
    '          </select></div>',
    '      </div>',
    '      <div id="invPart">',
    '        <div class="row">',
    '          <div><label class="field-label" for="newInvoice">Invoice</label>',
    '            <select class="select" id="newInvoice" data-nodraft><option value="">Choose an invoice</option></select></div>',
    '        </div>',
    '        <dl class="pos-facts pos-invfacts" id="invFacts" hidden></dl>',
    '      </div>',
    '      <div id="customPart" hidden>',
    '        <div class="row">',
    '          <div><label class="field-label" for="newAmount">Amount (' + esc(AGENCY.currency_sign) + ')</label>',
    '            <input class="input pos-amount" id="newAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" data-nodraft></div>',
    '        </div>',
    '        <div class="row">',
    '          <div><label class="field-label" for="newWho">Client</label>',
    '            <select class="select" id="newWho" data-seg data-seg-value data-nodraft>',
    '              <option value="walkin">Walk-in</option>',
    '              <option value="client">Existing client</option>',
    '            </select></div>',
    '        </div>',
    '        <div class="row" id="clientRow" hidden>',
    '          <div><label class="field-label" for="newClient">Client</label>',
    '            <select class="select" id="newClient" data-nodraft><option value="">Choose a client</option></select></div>',
    '        </div>',
    '        <div class="row" id="nameRow">',
    '          <div><label class="field-label" for="newName">Name (optional)</label>',
    '            <input class="input" id="newName" maxlength="80" autocomplete="off" data-nodraft></div>',
    '        </div>',
    '      </div>',
    '      <div class="row">',
    '        <div><label class="field-label" for="newEmail">Receipt email (optional)</label>',
    '          <input class="input" id="newEmail" type="email" inputmode="email" maxlength="200" autocomplete="off" data-nodraft></div>',
    '      </div>',
    '      <fieldset class="pos-methods">',
    '        <legend class="field-label">Pay by</legend>',
    '        <label class="tickline"><input type="checkbox" name="posMethod" value="fpx" checked> FPX</label>',
    '        <label class="tickline"><input type="checkbox" name="posMethod" value="duitnow" checked> DuitNow QR</label>',
    '        <label class="tickline"><input type="checkbox" name="posMethod" value="card" checked> Card and Apple Pay</label>',
    '      </fieldset>',
    '      <div class="row">',
    '        <div><label class="field-label" for="newHours">Valid for</label>',
    '          <select class="select" id="newHours" data-nodraft>',
    '            <option value="24">24 hours</option>',
    '            <option value="168">7 days</option>',
    '            <option value="720">30 days</option>',
    '          </select></div>',
    '      </div>',
    '      <div class="msg" id="newMsg"></div>',
    '    </div>',
    '    <div class="sheet-foot">',
    '      <button class="btn btn-primary" id="newGo" type="button">Create payment link</button>',
    '      <button class="btn btn-quiet" id="newCancel" type="button">Cancel</button>',
    '    </div>',
    '  </div>',
    '</div>',
    /* One payment link */
    '<div class="sheet" id="linkSheet" hidden>',
    '  <div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="linkHeading">',
    '    <div class="sheet-head">',
    '      <h3 id="linkHeading"></h3>',
    '      <button class="iconbtn" id="linkClose" type="button" aria-label="Close">' + G('x') + '</button>',
    '    </div>',
    '    <div class="sheet-body">',
    '      <div class="pos-qrbox" id="linkQr" aria-label="QR code to pay" role="img"></div>',
    '      <p class="pos-state" id="linkState"></p>',
    '      <dl class="pos-facts" id="linkFacts"></dl>',
    '      <div class="msg" id="linkMsg"></div>',
    '    </div>',
    '    <div class="sheet-foot pos-linkacts">',
    '      <button class="btn btn-primary" id="linkShow" type="button">Show to client</button>',
    '      <button class="btn" id="linkCopy" type="button">Copy link</button>',
    '      <a class="btn" id="linkWa" href="#" target="_blank" rel="noopener">WhatsApp</a>',
    '      <button class="btn" id="linkEmail" type="button">Email</button>',
    '    </div>',
    '  </div>',
    '</div>',
    /* Shown to the client: the amount and the QR, then the tick once paid. */
    '<div class="pos-show" id="posShow" hidden role="dialog" aria-modal="true" aria-labelledby="showAmount">',
    '  <button class="iconbtn pos-show-close" id="showClose" type="button" aria-label="Close">' + G('x') + '</button>',
    '  <div class="pos-show-in">',
    '    <span class="pos-show-mark" id="showMark"></span>',
    '    <p class="pos-show-client" id="showClient"></p>',
    '    <p class="pos-show-amount" id="showAmount"></p>',
    '    <div id="showWait">',
    '      <div class="pos-show-qr" id="showQr" role="img" aria-label="QR code to pay"></div>',
    '      <p class="pos-show-say">Scan to pay</p>',
    '      <p class="pos-show-meta" lang="zh">扫码付款</p>',
    '    </div>',
    '    <div id="showPaid" hidden>',
    '      <span class="pos-tick" aria-hidden="true">' + G('check') + '</span>',
    '      <p class="pos-show-paid">Payment received. Thank you.</p>',
    '      <p class="pos-show-meta" lang="zh">付款成功，谢谢。</p>',
    '      <p class="pos-show-meta" id="showMeta"></p>',
    '    </div>',
    '    <p class="pos-show-meta" id="showEnded" hidden></p>',
    '  </div>',
    '</div>'
  ].join('\n');
  var st = { range: 'today', q: '', rows: [], open: null, invoices: null, clients: null, poll: null, findT: null, started: false };

  /* The database's and pay-create's refusals in the team's words. */
  var SAID = {
    denied: 'You do not have permission to take payments. Please ask an admin.',
    'bad-amount': 'Enter an amount from ' + AGENCY.currency_sign + ' 1.00 to ' + AGENCY.currency_sign + ' 999,999.99.',
    'bad-methods': 'Choose at least one payment method.',
    'bad-expiry': 'Choose how long the link stays open.',
    'bad-email': 'Enter a valid email address.',
    'too-long': 'Enter a name of up to 80 characters.',
    'not-open': 'This invoice has no balance left to pay. Choose another.',
    currency: 'This invoice is not in ringgit. Record the payment in Bukku.',
    busy: 'This invoice already has a payment link. Open it from the list.',
    'not-found': 'This payment no longer exists.',
    state: 'This payment was changed by someone else. The latest version is now shown.',
    'not-set-up': 'Payments are not set up yet. Please contact an admin.',
    'needs-update': W.line.notYet,
    'hitpay-refused': 'HitPay did not create the link. Please try again.',
    'hitpay-unreachable': 'HitPay could not be reached. Please try again.',
    'paid-meanwhile': 'This link was paid before it could be cancelled.',
    'not-filed': 'The link was not saved. Please try again.',
    'email-off': 'Sending email is switched off. Please ask an admin.',
    'no-email': 'Enter the client\'s email address first.',
    'not-sent': W.line.notSent,
    'not-confirmed': 'The email was sent. Delivery is not confirmed. Check Messages.',
    'no-account': 'Choose the Bukku account payments go into in Settings, then try again.',
    'bukku-token': 'Bukku refused the connection. Please contact an admin.',
    'bukku-not-set-up': 'Bukku is not set up yet. Please contact an admin.',
    'bukku-unreachable': 'Bukku could not be reached. Please try again.'
  };
  var METHOD = { fpx: 'FPX', duitnow: 'DuitNow QR', card: 'Card', apple_pay: 'Apple Pay' };
  /* A way to pay HitPay refused names itself (pay-create switched it off
     in Settings). */
  var said = function (code, d) {
    if (code === 'method-off') return ((d && d.method === 'card' ? 'Card and Apple Pay' : METHOD[d && d.method]) || 'This payment method') + ' is off in HitPay. Choose another method, or ask an admin to turn it on in HitPay and Settings.';
    return SAID[code] || 'The request failed. Please try again.';
  };

  function msg(id, text, tone) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  /* The page's name on every cover, and nothing it does (js/gate.js). */
  var TITLE = 'POS';
  function cover(text) {
    $('posLoad').hidden = true; if ($('app')) $('app').hidden = true; $('stateBox').hidden = false;
    $('stateTitle').textContent = TITLE; $('stateText').textContent = text;
  }
  /* The list and its sheets join the page once, the first time the
     database lets this person in, and are wired then. */
  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    document.querySelector('main').insertAdjacentHTML('beforeend', APP);
    var sh = document.querySelector('body > script[src*="/js/form.js"]');
    if (sh) sh.insertAdjacentHTML('beforebegin', SHEETS); else document.body.insertAdjacentHTML('beforeend', SHEETS);
    wire();
  }
  function rpc(fn, args) {
    return db.rpc(fn, args || {}).then(function (r) {
      if (r.error) return { error: /function|schema cache/i.test(r.error.message || '') ? 'needs-update' : 'failed' };
      return r.data || {};
    }).catch(function () { return { error: 'failed' }; });
  }
  function act(body) {
    return A.invokeFn('pay-create', body).then(function (r) {
      var d = r.data || {};
      if (!r.error) return d;
      /* The refusal whole, with what came with it (the way to pay refused). */
      var out = {}; Object.keys(d).forEach(function (k) { out[k] = d[k]; });
      out.error = d.error || 'failed';
      return out;
    });
  }

  /* How long a waiting link has left, in words. */
  function left(at) {
    var ms = new Date(at).getTime() - Date.now();
    if (!(ms > 0)) return '';
    var min = Math.ceil(ms / 60000);
    if (min < 60) return min + ' min left';
    var h = Math.floor(min / 60);
    if (h < 48) return h + (h === 1 ? ' hour left' : ' hours left');
    return Math.floor(h / 24) + ' days left';
  }
  function when(v) {
    var d = C.date(v), t = C.today();
    return (d === C.date(t) ? 'Today' : d) + ', ' + C.clock(v);
  }
  /* A link's state: its dot and word (DESIGN.md §2). */
  function stateOf(p) {
    if (p.state === 'paid') return ['is-ok', 'Paid' + (p.method ? ' · ' + (METHOD[p.method] || p.method) : '')];
    if (p.state === 'waiting') return ['is-warn', 'Waiting' + (left(p.expires_at) ? ' · ' + left(p.expires_at) : '')];
    if (p.state === 'mismatch') return ['is-danger', 'Amount does not match'];
    if (p.state === 'cancelled') return ['is-off', 'Cancelled'];
    return ['is-off', 'Expired'];
  }
  function chip(p) { var s = stateOf(p); return '<span class="chip chip-state ' + s[0] + '">' + esc(s[1]) + '</span>'; }

  // ---- The list ---------------------------------------------------------------
  function load() {
    return rpc('pos_list', { p_range: st.range, p_q: st.q }).then(function (d) {
      if (d.error === 'denied') { window.ADspaceGate.refuse(TITLE); return; }
      if (d.error) {
        if (!st.started) cover(d.error === 'needs-update' ? W.line.notYet : 'Could not load. Refresh the page.');
        else msg('posMsg', 'Could not load. Refresh the page.');
        return;
      }
      if (!st.started) { mount(); st.started = true; $('posLoad').hidden = true; $('stateBox').hidden = true; $('app').hidden = false; }
      msg('posMsg', '');
      var f = d.figures || {};
      $('figIn').textContent = rm(f.collected || 0);
      $('figWait').textContent = rm(f.waiting || 0);
      $('figN').textContent = String(f.paid_n || 0);
      st.rows = d.rows || [];
      paint();
    });
  }
  function paint() {
    var box = $('posRows');
    if (!st.rows.length) {
      box.innerHTML = '<p class="emptyline">' + esc(st.q ? 'No payments match.' : st.range === 'today' ? 'No payments today.' : 'No payments yet.') + '</p>';
      return;
    }
    box.innerHTML = st.rows.map(function (p) {
      var sub = [p.ref, p.invoice_no, when(p.created_at), p.by].filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' · ');
      var warn = p.state === 'paid' && p.bukku === 'failed' ? '<span class="pos-warn">Not recorded in Bukku</span>' : '';
      var net = p.state === 'paid' && p.net != null ? '<span class="pos-net">Net ' + esc(rm(p.net)) + '</span>' : '';
      return '<div class="pos-row" data-id="' + esc(p.id) + '">' +
        '<button class="pos-open" type="button" data-a="open"><span class="pos-who">' + esc(p.client || 'Walk-in') + '</span>' +
          '<span class="pos-sub">' + sub + '</span>' + warn + '</button>' +
        '<span class="pos-amt">' + esc(rm(p.amount)) + net + '</span>' +
        '<span class="pos-st">' + chip(p) + '</span>' + menu(p) + '</div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.pos-row'), wireMenu);
  }
  /* The row's ⋯: open, send, then cancel last (DESIGN.md §5). */
  function menu(p) {
    var g1 = [], g2 = [], g3 = [];
    if (p.state === 'waiting') {
      g1.push(['show', 'Show to client'], ['copy', 'Copy link']);
      g2.push(['email', p.payer_email ? 'Resend link' : 'Email link']);
      g3.push(['cancel', 'Cancel link']);
    }
    /* A link that can no longer be paid leaves the list (EVERY RECORD HAS
       ITS MENU); Undo brings it back. */
    if (p.state === 'cancelled' || p.state === 'expired') g3.push(['remove', 'Remove']);
    if (p.state === 'paid') {
      if (p.payer_email) g2.push(['receipt', 'Resend receipt']);
      if (p.bukku === 'failed' || p.bukku === 'pending') g2.push(['retry', 'Record in Bukku again']);
    }
    var all = [g1, g2, g3].map(function (g, i) { return g.map(function (x) { return x.concat(i + 1); }); });
    var items = [].concat(all[0], all[1], all[2]);
    if (!items.length) return '<span class="team-act"></span>';
    return '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More" aria-expanded="false">' +
      window.ADspaceIcons.svg('more') + '</button>' +
      '<div class="kmenu" data-menu hidden role="menu">' + items.map(function (it) {
        return '<button class="kmenu-item' + (it[2] === 3 ? ' is-danger' : '') + '" data-g="' + it[2] + '" data-a="' + it[0] + '" type="button" role="menuitem">' + esc(it[1]) + '</button>';
      }).join('') + '</div></span>';
  }
  function wireMenu(row) {
    var m = row.querySelector('[data-menu]'), b = row.querySelector('[data-a="menu"]');
    if (!m || !b) return;
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var shut = m.hidden;
      Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
      m.hidden = !shut; b.setAttribute('aria-expanded', String(shut));
      if (shut) window.ADspaceMenu.place(b, m);
    });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.kmenu, .team-act')) Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
  });
  function rowOf(id) { return st.rows.filter(function (p) { return p.id === id; })[0]; }

  function wireRows() {
    $('posRows').addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]');
      if (!b || b.getAttribute('data-a') === 'menu') return;
      var row = b.closest('.pos-row'), p = row && rowOf(row.getAttribute('data-id'));
      if (!p) return;
      Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
      var a = b.getAttribute('data-a');
      if (a === 'open') linkSheet(p, row.querySelector('.pos-open'));
      else if (a === 'show') show(p);
      else if (a === 'copy') copyLink(b, p);
      else if (a === 'email') emailLink(p, 'posMsg');
      else if (a === 'cancel') cancel(p);
      else if (a === 'remove') remove(p, false);
      else if (a === 'receipt') simple({ action: 'receipt', id: p.id }, 'Receipt sent.');
      else if (a === 'retry') simple({ action: 'retry', id: p.id }, 'Recorded in Bukku.');
    });
  }
  function simple(body, done) {
    msg('posMsg', '');
    return act(body).then(function (d) {
      if (d.error) msg('posMsg', said(d.error)); else msg('posMsg', done, 'ok');
      return load();
    });
  }

  // ---- Copy, WhatsApp, email ------------------------------------------------
  function copyLink(btn, p) { if (p.url) window.ADspaceCopy.to(btn, p.url); }
  /* WhatsApp opens a chat holding the link alone: no words of the portal's
     (docs/rules/messages.md, not a send). */
  function waHref(p) { return p.url ? 'https://wa.me/?text=' + encodeURIComponent(p.url) : '#'; }
  function emailLink(p, msgId) {
    var go = function (to) {
      return act({ action: 'email', id: p.id, to: to || undefined }).then(function (d) {
        if (d.error) return said(d.error);
        msg(msgId, 'Payment link emailed.', 'ok');
        load();
        return '';
      });
    };
    /* The email as it will go, before Send (PREVIEW BEFORE SEND,
       2026-12-06): pay-create's own words and renderer, nothing sent. */
    var view = function (get, host) {
      window.ADspaceMailView.render(host, { fn: 'pay-create', body: { action: 'email', id: p.id } }, function (code) { return said(code); });
    };
    if (p.payer_email) {
      return window.ADspaceConfirm.ask({ title: 'Email the payment link?', body: 'To ' + p.payer_email + '.', go: 'Send', wait: true, mail: view }, function () { return go(); });
    }
    return window.ADspaceConfirm.ask({ title: 'Email the payment link', go: 'Send', wait: true,
      fields: [{ name: 'to', label: 'Email', value: '', required: true }], mail: view,
      check: function (v) { return W.emailOk(String(v.to || '').trim()) ? '' : 'Enter a valid email address.'; } },
      function (v) { return go(String(v.to).trim()); });
  }

  // ---- Cancel, with its Undo --------------------------------------------------
  var undoT = null;
  function cancel(p) {
    window.ADspaceConfirm.ask({ title: 'Cancel this payment link?', body: p.ref + ' for ' + rm(p.amount) + ' can no longer be paid.',
      go: 'Cancel link', tone: 'danger', wait: true }, function () {
      return act({ action: 'cancel', id: p.id }).then(function (d) {
        if (d.error) { load(); return said(d.error); }
        load();
        undoBar('Link ' + p.ref + ' cancelled.', function () {
          act({ action: 'reopen', id: p.id }).then(function (r) {
            msg('posMsg', r.error ? said(r.error, r) : 'Undone.', r.error ? 'err' : 'ok');
            load();
          });
        });
        return '';
      });
    });
  }
  function remove(p, back) {
    msg('posMsg', '');
    return rpc('pos_remove', { p_id: p.id, p_restore: back }).then(function (d) {
      if (d.error) { msg('posMsg', said(d.error, d)); return load(); }
      if (!back) undoBar('Link ' + p.ref + ' removed.', function () { remove(p, true); });
      return load();
    });
  }
  function undoBar(text, undo) {
    var bar = $('posUndo');
    bar.hidden = false;
    bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
    bar.querySelector('button').addEventListener('click', function () { bar.hidden = true; undo(); });
    clearTimeout(undoT);
    undoT = setTimeout(function () { bar.hidden = true; }, 8000);
  }

  // ---- New payment ------------------------------------------------------------
  function mode() { return $('newMode').value; }
  function paintMode() {
    $('invPart').hidden = mode() !== 'invoice';
    $('customPart').hidden = mode() !== 'custom';
    $('clientRow').hidden = $('newWho').value !== 'client';
    $('nameRow').hidden = $('newWho').value !== 'walkin';
    if (mode() === 'invoice' && !st.invoices) readInvoices();
    if (mode() === 'custom' && $('newWho').value === 'client' && !st.clients) readClients();
    paintInvoice();
  }
  function readInvoices() {
    st.invoices = [];
    return rpc('pos_invoices', { p_q: '' }).then(function (d) {
      if (d.error) { msg('newMsg', d.error === 'denied' ? said('denied') : 'Could not load the invoices. Please try again.'); st.invoices = null; return; }
      st.invoices = d.rows || [];
      $('newInvoice').innerHTML = '<option value="">' + (st.invoices.length ? 'Choose an invoice' : 'No open invoices') + '</option>' +
        st.invoices.map(function (i) {
          return '<option value="' + esc(i.id) + '">' + esc(i.number + ' · ' + i.client + ' · ' + rm(i.balance)) + '</option>';
        }).join('');
    });
  }
  function readClients() {
    st.clients = [];
    return rpc('pos_clients').then(function (d) {
      if (d.error) { msg('newMsg', 'Could not load the clients. Please try again.'); st.clients = null; return; }
      st.clients = d.rows || [];
      $('newClient').innerHTML = '<option value="">Choose a client</option>' + st.clients.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
      }).join('');
    });
  }
  /* The invoice's facts as Bukku's copy holds them, read only. */
  function paintInvoice() {
    var i = (st.invoices || []).filter(function (x) { return String(x.id) === $('newInvoice').value; })[0];
    var box = $('invFacts');
    box.hidden = !(i && mode() === 'invoice');
    if (!i) { box.innerHTML = ''; return; }
    box.innerHTML = '<dt>Client</dt><dd>' + esc(i.client) + '</dd>' +
      (i.company && i.company !== i.client ? '<dt>Company</dt><dd>' + esc(i.company) + '</dd>' : '') +
      '<dt>Invoice</dt><dd>' + esc(i.number) + '</dd>' +
      '<dt>Amount</dt><dd>' + esc(rm(i.balance)) + '</dd>';
  }
  function openNew(btn) {
    msg('newMsg', '');
    ['newAmount', 'newName', 'newEmail'].forEach(function (id) { $(id).value = ''; });
    window.ADspaceSheet.show($('newSheet'), { opener: btn });
    paintMode();
    paintMethods();
  }
  /* Only the ways to pay switched on in Settings (Accounting, Payment
     methods): one HitPay refused is never offered. A database from before
     the list offers all three, as it did. */
  function paintMethods() {
    return rpc('pos_methods').then(function (d) {
      var on = d && Array.isArray(d.methods) ? d.methods : null;
      Array.prototype.forEach.call(document.querySelectorAll('input[name="posMethod"]'), function (x) {
        var shown = !on || on.indexOf(x.value) >= 0;
        x.closest('label').hidden = !shown;
        if (!shown) x.checked = false;
      });
    });
  }
  function create() {
    var methods = Array.prototype.map.call(document.querySelectorAll('input[name="posMethod"]:checked'), function (x) { return x.value; });
    var email = $('newEmail').value.trim();
    var body = { action: 'create', mode: mode(), methods: methods, hours: Number($('newHours').value), email: email || undefined };
    if (mode() === 'invoice') {
      if (!$('newInvoice').value) { msg('newMsg', 'Choose an invoice.'); $('newInvoice').focus(); return; }
      body.invoice = $('newInvoice').value;
    } else {
      var raw = window.ADspaceMoney.unsign($('newAmount').value.replace(/[,\s]/g, ''));
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw) || Number(raw) < 1) { msg('newMsg', said('bad-amount')); $('newAmount').focus(); return; }
      body.amount = Number(raw);
      if ($('newWho').value === 'client') {
        if (!$('newClient').value) { msg('newMsg', 'Choose a client.'); $('newClient').focus(); return; }
        body.client = $('newClient').value;
      } else if ($('newName').value.trim()) body.name = $('newName').value.trim();
    }
    if (email && !W.emailOk(email)) { msg('newMsg', said('bad-email')); $('newEmail').focus(); return; }
    if (!methods.length) { msg('newMsg', said('bad-methods')); return; }
    var go = $('newGo');
    go.disabled = true; msg('newMsg', '');
    act(body).then(function (d) {
      go.disabled = false;
      if (d.error) {
        msg('newMsg', said(d.error, d));
        if (d.error === 'busy' || d.error === 'not-open') { st.invoices = null; readInvoices(); }
        if (d.error === 'method-off') paintMethods();
        return;
      }
      st.invoices = null;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      load();
      if (d.payment) linkSheet(d.payment, $('posNew'));
    });
  }

  // ---- One link ---------------------------------------------------------------
  function qr(box, url, size) {
    box.innerHTML = '';
    if (!url || !window.QRCode) return;
    new window.QRCode(box, { text: url, width: size, height: size, colorDark: '#1a1a1a', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M });
  }
  function linkSheet(p, opener) {
    st.open = p;
    $('linkHeading').textContent = p.ref;
    msg('linkMsg', '');
    paintLink(p);
    window.ADspaceSheet.show($('linkSheet'), { opener: opener });
  }
  function paintLink(p) {
    var waiting = p.state === 'waiting';
    $('linkQr').hidden = !waiting;
    if (waiting) qr($('linkQr'), p.url, 208);
    $('linkState').innerHTML = chip(p);
    $('linkFacts').innerHTML = '<dt>Amount</dt><dd>' + esc(rm(p.amount)) + '</dd>' +
      '<dt>Client</dt><dd>' + esc(p.client || 'Walk-in') + '</dd>' +
      (p.invoice_no ? '<dt>Invoice</dt><dd>' + esc(p.invoice_no) + '</dd>' : '') +
      (p.payer_email ? '<dt>Email</dt><dd>' + esc(p.payer_email) + '</dd>' : '') +
      (p.state === 'paid' ? '<dt>Paid</dt><dd>' + esc(when(p.paid_at)) + '</dd>' +
        (p.net != null ? '<dt>Net after fee</dt><dd>' + esc(rm(p.net)) + '</dd>' : '') : '') +
      '<dt>Created by</dt><dd>' + esc((p.by || '') + ', ' + when(p.created_at)) + '</dd>';
    ['linkShow', 'linkCopy', 'linkWa', 'linkEmail'].forEach(function (id) { $(id).hidden = !waiting; });
    $('linkWa').href = waHref(p);
  }
  function wireLink() {
    $('linkShow').addEventListener('click', function () { if (st.open) { window.ADspaceSheet.close(); show(st.open); } });
    $('linkCopy').addEventListener('click', function () { if (st.open) copyLink($('linkCopy'), st.open); });
    $('linkEmail').addEventListener('click', function () { if (st.open) emailLink(st.open, 'linkMsg'); });
    $('linkClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  }

  // ---- Shown to the client ----------------------------------------------------
  function show(p) {
    var box = $('posShow');
    $('showMark').innerHTML = '<img src="' + esc(window.ADSPACE_CONFIG.brandLogo) + '" alt="' + esc(window.ADSPACE_CONFIG.agencyName) + '">';
    $('showClient').textContent = p.client || '';
    $('showAmount').textContent = rm(p.amount);
    paintShow(p);
    box.hidden = false;
    document.documentElement.classList.add('pos-showing');
    $('showClose').focus();
    clearInterval(st.poll);
    /* Read again every three seconds while it is shown: paid arrives from
       HitPay's webhook, never from this page. */
    st.poll = setInterval(function () {
      if (document.hidden) return;
      rpc('pos_get', { p_id: p.id }).then(function (d) {
        if (d.payment) paintShow(d.payment);
      });
    }, 3000);
  }
  function paintShow(p) {
    var paid = p.state === 'paid', waiting = p.state === 'waiting';
    $('showWait').hidden = !waiting;
    $('showPaid').hidden = !paid;
    $('showEnded').hidden = paid || waiting;
    if (waiting && !$('showQr').hasChildNodes()) qr($('showQr'), p.url, 320);
    if (paid) {
      clearInterval(st.poll);
      $('showMeta').textContent = [METHOD[p.method] || p.method, when(p.paid_at), p.ref].filter(Boolean).join(' · ');
    }
    if (!paid && !waiting) { clearInterval(st.poll); $('showEnded').textContent = stateOf(p)[1] + ' · ' + p.ref; }
  }
  function hideShow() {
    clearInterval(st.poll);
    $('posShow').hidden = true;
    $('showQr').innerHTML = '';
    document.documentElement.classList.remove('pos-showing');
    load();
  }
  // ---- Wiring, once the page is drawn (mount) ---------------------------------
  function wire() {
    wireRows();
    wireLink();
    $('showClose').addEventListener('click', hideShow);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('posShow').hidden) hideShow(); });
    $('posNew').addEventListener('click', function () { openNew($('posNew')); });
    $('newClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('newCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('newGo').addEventListener('click', create);
    ['newMode', 'newWho'].forEach(function (id) { $(id).addEventListener('change', paintMode); });
    $('newInvoice').addEventListener('change', paintInvoice);
    $('posRange').addEventListener('change', function () { st.range = $('posRange').value; load(); });
    $('posFind').addEventListener('input', function () {
      clearTimeout(st.findT);
      st.findT = setTimeout(function () { st.q = $('posFind').value.trim(); load(); }, 250);
    });
    /* Waiting links tick down, and the list catches a payment made meanwhile. */
    setInterval(function () { if (st.started && !document.hidden && $('posShow').hidden && !window.ADspaceSheet.isOpen()) load(); }, 30000);
    if (window.ADspaceIcons) window.ADspaceIcons.fill(document);
    if (window.ADspaceForm) window.ADspaceForm.scan(document);
  }

  /* The console's own session: signed out, the gate sends the person to
     sign in there and back (js/gate.js). */
  function start() {
    if (!db) { cover(W.line.notYet); return; }
    db.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session) load();
      else window.ADspaceGate.signIn();
    }).catch(function () { cover('Could not load. Refresh the page.'); });
  }
  start();
})();

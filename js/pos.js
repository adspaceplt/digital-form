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
  var A = window.ADspaceAPI, W = window.ADspaceWords, C = window.ADspaceClock;
  var db = A && A.client;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return W.esc(s); };
  var rm = function (n) { return window.ADspaceMoney.money2(n); };
  var st = { range: 'today', q: '', rows: [], open: null, invoices: null, clients: null, poll: null, findT: null, started: false };

  /* The database's and pay-create's refusals in the team's words. */
  var SAID = {
    denied: 'You do not have permission to take payments. Please ask an admin.',
    'bad-amount': 'Enter an amount from RM 1.00 to RM 999,999.99.',
    'bad-methods': 'Choose at least one way to pay.',
    'bad-expiry': 'Choose how long the link stays open.',
    'bad-email': 'Enter a valid email address.',
    'too-long': 'Keep the name to 80 characters.',
    'not-open': 'This invoice has no balance left to pay. Choose another.',
    currency: 'This invoice is not in ringgit. Take it in Bukku.',
    busy: 'This invoice already has a payment link. Open it from the list.',
    'not-found': 'This payment no longer exists.',
    state: 'This payment has changed. The list is up to date.',
    'not-set-up': 'Payments are not set up yet. Please contact an admin.',
    'needs-update': W.line.notYet,
    'hitpay-refused': 'HitPay did not create the link. Please try again.',
    'hitpay-unreachable': 'HitPay could not be reached. Please try again.',
    'paid-meanwhile': 'This link was paid before it could be cancelled.',
    'not-filed': 'The link was not saved. Please try again.',
    'email-off': 'Sending email is switched off in Settings.',
    'no-email': 'Enter the client\'s email address first.',
    'not-sent': W.line.notSent,
    'not-confirmed': 'The email was handed over, but delivery is not confirmed yet. Check Messages.',
    'no-account': 'Choose the Bukku account payments go into in Settings, then retry.',
    'bukku-token': 'Bukku refused the connection. Please contact an admin.',
    'bukku-not-set-up': 'Bukku is not set up yet. Please contact an admin.',
    'bukku-unreachable': 'Bukku could not be reached. Please try again.'
  };
  var said = function (code) { return SAID[code] || 'Not done. Please try again.'; };
  var METHOD = { fpx: 'FPX', duitnow: 'DuitNow QR', card: 'Card', apple_pay: 'Apple Pay' };

  function msg(id, text, tone) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function cover(title, text, go) {
    $('posLoad').hidden = true; $('app').hidden = true; $('stateBox').hidden = false;
    $('stateTitle').textContent = title; $('stateText').textContent = text; $('stateActs').hidden = !go;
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
      return { error: d.error || 'failed', payment: d.payment };
    });
  }

  /* How long a waiting link has left, in words. */
  function left(at) {
    var ms = new Date(at).getTime() - Date.now();
    if (!(ms > 0)) return '';
    var min = Math.ceil(ms / 60000);
    if (min < 60) return min + ' min left';
    var h = Math.floor(min / 60);
    if (h < 48) return h + ' h left';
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
    if (p.state === 'mismatch') return ['is-danger', 'Check payment'];
    if (p.state === 'cancelled') return ['is-off', 'Cancelled'];
    return ['is-off', 'Expired'];
  }
  function chip(p) { var s = stateOf(p); return '<span class="chip chip-state ' + s[0] + '">' + esc(s[1]) + '</span>'; }

  // ---- The list ---------------------------------------------------------------
  function load() {
    return rpc('pos_list', { p_range: st.range, p_q: st.q }).then(function (d) {
      if (d.error === 'denied') { cover('Payments', 'Payments is for colleagues with Finance access. Please ask an admin.'); return; }
      if (d.error) {
        if (!st.started) cover('Payments', d.error === 'needs-update' ? W.line.notYet : 'Could not load. Refresh the page.');
        else msg('posMsg', 'Could not load. Refresh the page.');
        return;
      }
      if (!st.started) { st.started = true; $('posLoad').hidden = true; $('stateBox').hidden = true; $('app').hidden = false; }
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
      g2.push(['email', p.payer_email ? 'Email link again' : 'Email link']);
      g3.push(['cancel', 'Cancel link']);
    }
    if (p.state === 'paid') {
      if (p.payer_email) g2.push(['receipt', 'Send receipt again']);
      if (p.bukku === 'failed' || p.bukku === 'pending') g2.push(['retry', 'Record in Bukku again']);
    }
    var all = [g1, g2, g3].map(function (g, i) { return g.map(function (x) { return x.concat(i + 1); }); });
    var items = [].concat(all[0], all[1], all[2]);
    if (!items.length) return '<span class="team-act"></span>';
    return '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More" aria-expanded="false">' +
      '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/></svg></button>' +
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
    else if (a === 'receipt') simple({ action: 'receipt', id: p.id }, 'Receipt sent.');
    else if (a === 'retry') simple({ action: 'retry', id: p.id }, 'Recorded in Bukku.');
  });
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
    if (p.payer_email) {
      return window.ADspaceConfirm.ask({ title: 'Email the payment link?', body: 'To ' + p.payer_email + '.', go: 'Send', wait: true }, function () { return go(); });
    }
    return window.ADspaceConfirm.ask({ title: 'Email the payment link', go: 'Send', wait: true,
      fields: [{ name: 'to', label: 'Email', value: '', required: true }],
      check: function (v) { return W.emailOk(String(v.to || '').trim()) ? '' : 'Enter a valid email address.'; } },
      function (v) { return go(String(v.to).trim()); });
  }

  // ---- Cancel, with its Undo --------------------------------------------------
  var undoT = null;
  function cancel(p) {
    window.ADspaceConfirm.ask({ title: 'Cancel this payment link?', body: p.ref + ' for ' + rm(p.amount) + ' can no longer be paid. You can undo this.',
      go: 'Cancel link', tone: 'danger', wait: true }, function () {
      return act({ action: 'cancel', id: p.id }).then(function (d) {
        if (d.error) { load(); return said(d.error); }
        load();
        undoBar('Link ' + p.ref + ' cancelled.', function () {
          act({ action: 'reopen', id: p.id }).then(function (r) {
            msg('posMsg', r.error ? said(r.error) : 'Link opened again.', r.error ? 'err' : 'ok');
            load();
          });
        });
        return '';
      });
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
  }
  function create() {
    var methods = Array.prototype.map.call(document.querySelectorAll('input[name="posMethod"]:checked'), function (x) { return x.value; });
    var email = $('newEmail').value.trim();
    var body = { action: 'create', mode: mode(), methods: methods, hours: Number($('newHours').value), email: email || undefined };
    if (mode() === 'invoice') {
      if (!$('newInvoice').value) { msg('newMsg', 'Choose an invoice.'); $('newInvoice').focus(); return; }
      body.invoice = $('newInvoice').value;
    } else {
      var raw = $('newAmount').value.replace(/[,\s]/g, '').replace(/^RM/i, '');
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
      if (d.error) { msg('newMsg', said(d.error)); if (d.error === 'busy' || d.error === 'not-open') { st.invoices = null; readInvoices(); } return; }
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
  $('linkShow').addEventListener('click', function () { if (st.open) { window.ADspaceSheet.close(); show(st.open); } });
  $('linkCopy').addEventListener('click', function () { if (st.open) copyLink($('linkCopy'), st.open); });
  $('linkEmail').addEventListener('click', function () { if (st.open) emailLink(st.open, 'linkMsg'); });
  $('linkClose').addEventListener('click', function () { window.ADspaceSheet.close(); });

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
  $('showClose').addEventListener('click', hideShow);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('posShow').hidden) hideShow(); });

  // ---- Wiring -----------------------------------------------------------------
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

  /* The console's own session; back from signing in there, the page looks again. */
  function start() {
    if (!db) { cover('Payments', W.line.notYet); return; }
    db.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session) load();
      else cover('Payments', 'Sign in to the portal to take payments.', true);
    }).catch(function () { cover('Payments', 'Could not load. Refresh the page.'); });
  }
  if (db) {
    db.auth.onAuthStateChange(function (ev, session) { if (session && !st.started) load(); });
    window.addEventListener('focus', function () { if (!st.started) start(); });
  }
  start();
})();

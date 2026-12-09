/* Overdue invoices (2026-10-28; the user: "pull those overdues data from
 * bukku and inside Portal and selectively send by users"): Clients' second
 * view, read from Bukku through `bukku-sync` when it opens and on Read
 * again, never stored. Every unpaid invoice past its date, held by the
 * server to the clients the colleague sees, worst first, in a card for each
 * age, with each one's last reminder. Ticked invoices are reminded one
 * email a client: Review and send shows each email as it will arrive
 * (Edit changes its subject and message alone), and the server reads every
 * invoice from Bukku again before it builds the table and sends.
 *
 *   ADspaceInvoices.may()          — whether the view is offered
 *   ADspaceInvoices.on()           — whether it is on screen
 *   ADspaceInvoices.show(quiet)    — draws it (Clients' view strip)
 *   ADspaceInvoices.hide()         — gives the list back
 *   ADspaceInvoices.client(host, client, again) — a client's Unpaid
 *                                    invoices on its Billing: those past
 *                                    their date and those not yet due, with
 *                                    the reminders sent; Send reminder opens
 *                                    the same Review and send
 */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  function db() { return API && API.client; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function may(k, l) { var A = window.ADspaceAdmin; return Boolean(A && A.may && A.may(k, l)); }
  var UI = window.ADspaceState;
  var C = window.ADspaceClock;

  var SAID = {
    'send-off': window.ADspaceWords.line.emailSendOff,
    denied: 'You do not have permission to change billing details. Please ask an admin.',
    'bukku-not-set-up': window.ADspaceWords.line.bukkuNotSetUp,
    'bukku-token': window.ADspaceWords.line.bukkuDown,
    'bukku-unreachable': window.ADspaceWords.line.bukkuNoAnswer,
    'bukku-refused': window.ADspaceWords.line.bukkuRefused,
    'mail-not-set-up': window.ADspaceWords.line.mailOff,
    'needs-update': 'This feature is not available yet. Please contact an admin.',
    'no-email': 'This client has no email address. Add one to its billing contact.',
    'nothing-overdue': 'These invoices are no longer overdue.',
    'nothing-unpaid': 'This invoice is paid or voided in Bukku, so it was not sent.',
    sending: 'A reminder to this client has already been sent. Refresh the page in a minute to see its status.',
    'bad-subject': window.ADspaceWords.line.subject,
    'bad-body': window.ADspaceWords.line.message,
    'no-invoices': 'Keep {invoices} in the message, where the table of invoices goes.',
    'too-long': 'Keep the legal note and the disclaimer to 1,000 characters each.',
    'not-sent': 'Not sent. Resend refused the email.',
    'not-confirmed': 'Not confirmed. Check the Email tab before sending again.',
    'bad-request': 'The invoices changed after they were read. Refresh the page, then send.',
    failed: 'The request failed. Please try again.'
  };
  SAID['bad-invoices'] = 'An invoice number could not be read. Refresh the page, then send.';
  SAID['bad-recipient'] = 'That address is no longer listed for this client. Refresh the page, then choose another address.';
  SAID['bad-copy'] = 'Choose up to five of this client\'s contacts to copy, other than the recipient.';
  function said(d) {
    if (d && d.error === 'unknown-field') return window.ADspaceWords.line.unknownField(d.field, d.fields);
    return (d && SAID[d.error]) || SAID.failed;
  }
  /* The instalments a line covers, as the email names them. */
  function partWord(p) {
    if (!p || !p.of) return '';
    var from = Number(p.from || p.n), to = Number(p.to || p.n);
    return from === to ? 'Instalment ' + to + ' of ' + p.of : 'Instalments ' + from + ' to ' + to + ' of ' + p.of;
  }
  /* What a send left out, each for what it is (review 2026-10-29). */
  function leftOut(d) {
    var parts = [];
    if ((d.paid || []).length) parts.push('already paid: ' + d.paid.join(', '));
    if ((d.voided || []).length) parts.push('voided in Bukku: ' + d.voided.join(', '));
    if ((d.not_due || []).length) parts.push('not yet due: ' + d.not_due.join(', '));
    return parts.length ? ' Not included, as ' + parts.join('; ') + '.' : '';
  }

  function call(body) {
    return db().functions.invoke('bukku-sync', { body: body }).then(function (r) {
      /* A refusal in the answer keeps what came with it (recent, paid). */
      if (r && r.data && r.data.error) return r.data;
      return API.fnRefusal(r).then(function (code) {
        if (code) return { error: code };
        return r.data || { error: 'failed' };
      });
    }, function () { return { error: 'failed' }; });
  }
  function rpc(fn, args) {
    return db().rpc(fn, args || {}).then(function (r) {
      if (r.error) return { error: /could not find|does not exist|schema cache/i.test(r.error.message || '') ? 'needs-update' : 'failed' };
      return r.data || {};
    }, function () { return { error: 'failed' }; });
  }

  /* ---- Words ------------------------------------------------------------ */
  function money(n, cur) {
    var v = Math.round((Number(n) || 0) * 100) / 100;
    return window.ADspaceMoney.byCode(v, cur, 2);
  }
  /* Totals are kept per currency, never added across (RM, then S$). */
  function totals(rows) {
    var by = {};
    rows.forEach(function (l) { by[l.currency] = Math.round(((by[l.currency] || 0) + l.amount) * 100) / 100; });
    return Object.keys(by).sort(function (a, b) { return a === AGENCY.currency ? -1 : b === AGENCY.currency ? 1 : a < b ? -1 : 1; })
      .map(function (c) { return money(by[c], c); });
  }
  function day(d) { return d && C ? C.date(d) : ''; }
  function when(iso) { return iso && C ? C.date(iso).replace(/ \d{4}$/, '') + ', ' + C.clock(iso) : ''; }
  var STATUS = { queued: ['Queued', 'is-warn'], cancelled: ['Cancelled', 'is-off'], sending: ['Sending', 'is-warn'], sent: ['Sent', 'is-live'], delivered: ['Delivered', 'is-live'],
    opened: ['Opened', 'is-ok'], bounced: ['Bounced', 'is-danger'], complained: ['Marked as spam', 'is-danger'],
    failed: ['Not sent', 'is-danger'], unknown: ['Not confirmed', 'is-warn'] };
  function statusOf(e) { return STATUS[e.status] || [e.status, '']; }
  function nameOf(l) { return l.client_name || l.contact_name || 'Bukku contact'; }
  /* The company an invoice is billed to (2026-10-29, Bukku by entity): a
     client billed by several companies has a Bukku contact for each. */
  function companyOf(l) { return l.company || l.contact_name || ''; }
  /* The clients billed by more than one company in these rows: there the
     company is named on each row. */
  function several(rows) {
    var by = {}, out = {};
    rows.forEach(function (l) { var k = l.client || ''; (by[k] = by[k] || {})[l.contact] = true; });
    Object.keys(by).forEach(function (k) { if (k && Object.keys(by[k]).length > 1) out[k] = true; });
    return out;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* ---- State ------------------------------------------------------------ */
  var st = { on: false, rows: null, err: null, rem: [], send: false, pick: {}, q: '', loading: false, wired: false };
  var BUCKETS = [['over90', 'Over 90 days', 91, 1e9], ['61', '61 to 90 days', 61, 90], ['31', '31 to 60 days', 31, 60], ['1', '1 to 30 days', 1, 30]];
  function bucketOf(d) { for (var i = 0; i < BUCKETS.length; i++) if (d >= BUCKETS[i][2] && d <= BUCKETS[i][3]) return BUCKETS[i][0]; return '1'; }
  /* The newest reminder naming each invoice. */
  function lastOf(id) {
    for (var i = 0; i < st.rem.length; i++) {
      var e = st.rem[i];
      if ((e.invoices || []).some(function (x) { return Number(x.id) === Number(id); })) return e;
    }
    return null;
  }
  function sentTo(contact, purpose) {
    return (rv.rem || []).filter(function (e) { return Number(e.contact) === Number(contact) && (!purpose || (e.purpose || 'reminder') === purpose); });
  }
  function kindWord(e) { return (e.purpose || 'reminder') === 'invoice' ? 'Invoice' : 'Reminder'; }

  /* ---- The view --------------------------------------------------------- */
  /* Bukku switched off (MODULES AND PLAN LIMITS): no invoice is read or drawn. */
  function bukkuOn() { var A = window.ADspaceAdmin; return !A || !A.moduleOn || A.moduleOn('bukku'); }
  function mayView() { return may('clients.billing', 'view') && bukkuOn() && Boolean(window.ADspaceAPI && API.client); }
  /* `on`: true for Overdue invoices, else the view's key (`payments`, the
     third view, 2026-11-19), else the list. */
  function strip(on) {
    var box = $('crmViewsBox');
    if (!box) return;
    box.hidden = !mayView();
    /* The strip answers from the list too, before the view has been shown. */
    if (!box.hidden) wire();
    var view = on === true ? 'overdue' : on || 'list';
    Array.prototype.forEach.call(document.querySelectorAll('#crmViews .acttab'), function (b) {
      var me = b.getAttribute('data-cv') === view;
      b.classList.toggle('is-on', me);
      b.setAttribute('aria-pressed', String(me));
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('crmViews'));
  }
  function wire() {
    if (st.wired) return;
    st.wired = true;
    $('crmViews').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.acttab');
      if (!b) return;
      var v = b.getAttribute('data-cv'), P = window.ADspacePayments;
      if (v === 'overdue') { if (P && P.on()) P.hide(); if (!st.on) show(); }
      else if (v === 'payments') { if (P && !P.on()) P.show(); }
      else if (st.on || (P && P.on())) {
        hide(); if (P) P.hide();
        if (window.ADspaceCRM && window.ADspaceCRM.showList) window.ADspaceCRM.showList();
      }
    });
    $('odFind').addEventListener('input', function () { st.q = this.value.trim().toLowerCase(); paint(); });
    $('odRead').addEventListener('click', function () { load(true); });
    $('odBulkAll').addEventListener('change', function () {
      var on = this.checked;
      shown().forEach(function (l) { if (on) st.pick[l.id] = true; else delete st.pick[l.id]; });
      paint();
    });
    $('odBulkDone').addEventListener('click', function () { st.pick = {}; paint(); });
    $('odBulkSend').addEventListener('click', function () {
      review(this, (st.rows || []).filter(function (l) { return st.pick[l.id]; }), function () { st.pick = {}; load(true); }, st.rem);
    });
    $('odSheetClose').addEventListener('click', function () { $('odCancel').click(); });
    $('odCancel').addEventListener('click', shutReview);
    $('odGo').addEventListener('click', sendAll);
  }
  function show(quiet) {
    if (!mayView()) return false;
    wire();
    st.on = true;
    $('crmListView').hidden = true;
    $('odView').hidden = false;
    strip(true);
    var A = window.ADspaceAdmin;
    if (!quiet && A && A.setUrl) A.setUrl();
    load(false);
    return true;
  }
  function hide() {
    st.on = false;
    if ($('odView')) $('odView').hidden = true;
    strip(false);
  }
  function load(again) {
    if (st.loading) return;
    if (!st.rows || again) UI.skeleton($('odList'), 4);
    st.loading = true;
    $('odRead').disabled = true;
    call({ action: 'invoices' }).then(function (d) {
      st.loading = false;
      $('odRead').disabled = false;
      if (d.error) { st.err = d; st.rows = null; paint(); return; }
      st.err = null;
      st.rows = d.rows || [];
      st.auto = d.auto === true;
      st.rem = d.reminders || [];
      /* Sending also asks Send email (GROUP SWITCHES, 2026-11-17). */
      st.send = d.send === true && may('send.email', 'work');
      var have = {};
      st.rows.forEach(function (l) { have[l.id] = true; });
      Object.keys(st.pick).forEach(function (k) { if (!have[k]) delete st.pick[k]; });
      paint();
    });
  }
  function shown() {
    var q = st.q;
    return (st.rows || []).filter(function (l) {
      if (!q) return true;
      return [nameOf(l), l.client_code || '', l.number, l.ref_no || ''].join(' ').toLowerCase().indexOf(q) > -1;
    });
  }
  function paint() {
    var list = $('odList');
    if (!st.on || !list) return;
    if (st.err) {
      $('odTallies').hidden = true; $('odBulk').hidden = true; $('odCount').textContent = '';
      UI.failLine(list, 'The overdue invoices', said(st.err), function () { load(true); });
      return;
    }
    if (!st.rows) return;
    var rows = shown();
    st.many = several(st.rows || []);
    var clients = {};
    rows.forEach(function (l) { clients[l.client || ('c' + l.contact)] = true; });
    $('odCount').textContent = rows.length ? plural(rows.length, 'invoice', 'invoices') + ' · ' + plural(Object.keys(clients).length, 'client', 'clients') : '';
    paintTallies(rows);
    paintBulk(rows);
    list.innerHTML = '';
    if (!rows.length) { UI.emptyLine(list, st.q ? 'No matches.' : 'No overdue invoices.'); return; }
    BUCKETS.forEach(function (b) {
      var items = rows.filter(function (l) { return bucketOf(l.days) === b[0]; });
      if (!items.length) return;
      var G = window.ADspaceGroup;
      list.appendChild(G.section({
        route: 'overdue', key: b[0], name: b[1], count: items.length,
        marks: '<span class="inv-sum">' + esc(totals(items).join(' · ')) + '</span>',
        shut: st.q ? false : G.shut('overdue', b[0], false),
        table: function () {
          var t = document.createElement('div');
          t.className = 'crm-table softpanel inv-table' + (st.send ? ' can-pick' : '');
          t.innerHTML = '<div class="inv-row crm-head">' + (st.send ? '<span></span>' : '') +
            '<span>Client · Invoice</span><span class="inv-amt">Overdue amount</span><span>Due date</span><span>Overdue</span><span>Last reminded</span></div>';
          G.more(t, items, 30, '', rowOf);
          return t;
        }
      }));
    });
  }
  function paintTallies(rows) {
    var box = $('odTallies');
    box.hidden = !rows.length;
    if (!rows.length) return;
    var cell = function (name, items, warn) {
      var t = totals(items);
      return '<div class="tally-cell' + (warn ? " is-total" : "") + '"><span>' + esc(name) + '</span>' +
        (t.length ? t.map(function (x) { return '<b>' + esc(x) + '</b>'; }).join('') : '<b class="muted">—</b>') + '</div>';
    };
    box.innerHTML = '<div class="tally inv-tally">' + cell("Overdue", rows, true) +
      BUCKETS.slice().reverse().map(function (b) {
        return cell(b[1], rows.filter(function (l) { return bucketOf(l.days) === b[0]; }));
      }).join('') + '</div>';
  }
  function paintBulk(rows) {
    var ids = Object.keys(st.pick);
    var bar = $('odBulk');
    bar.hidden = !st.send || !ids.length;
    if (bar.hidden) return;
    var picked = (st.rows || []).filter(function (l) { return st.pick[l.id]; });
    var cl = {};
    picked.forEach(function (l) { cl[l.contact] = true; });
    $('odBulkCount').textContent = picked.length + ' selected · ' + plural(Object.keys(cl).length, 'client', 'clients');
    var all = $('odBulkAll');
    var on = rows.filter(function (l) { return st.pick[l.id]; }).length;
    all.checked = on > 0 && on === rows.length;
    all.indeterminate = on > 0 && on < rows.length;
  }
  var OUT = window.ADspaceIcons.glyph('out');
  function rowOf(l) {
    var row = document.createElement(st.send ? 'label' : 'div');
    row.className = 'inv-row' + (st.pick[l.id] ? ' is-picked' : '');
    var e = lastOf(l.id), s = e ? statusOf(e) : null;
    /* On a phone the due date joins the invoice's line and the days say
       what they count, the column heads being hidden (2026-10-31; the
       user: "this row sequence quite confusing"). */
    /* One line of parts (`ADspaceWords.parts`), the dot inside each part
       after the first, so a wrap never leaves one at a line's end; on a
       phone the due date and the days overdue join it (unslop 2). */
    var meta = window.ADspaceWords.parts([window.ADspaceWords.line.docNo(l.number, l.ref_no),
      l.part ? partWord(l.part) : '',
      { text: 'Due ' + day(l.due), cls: 'inv-due-m' },
      { text: plural(l.days, 'day', 'days') + ' overdue', cls: 'inv-due-m inv-late' },
      l.client ? (st.many && st.many[l.client] && companyOf(l) ? companyOf(l) : '') : 'Not linked to a client']);
    row.innerHTML = (st.send ? '<span class="inv-tick"><input type="checkbox"' + (st.pick[l.id] ? ' checked' : '') +
        ' aria-label="' + esc(l.number + ', ' + nameOf(l)) + '"></span>' : '') +
      '<span class="inv-who"><b>' + esc(nameOf(l)) + '</b><small>' + meta + '</small></span>' +
      '<span class="inv-amt">' + esc(money(l.amount, l.currency)) +
        (l.amount < l.balance ? '<small>of ' + esc(money(l.balance, l.currency)) + '</small>' : '') + '</span>' +
      '<span class="inv-due">' + esc(day(l.due)) + '</span>' +
      '<span class="inv-days">' + esc(plural(l.days, 'day', 'days')) + '<span class="inv-word"> overdue</span></span>' +
      '<span class="inv-last"><span class="inv-state">' + (e ? '<span class="chip-state chip ' + s[1] + '">' + esc(s[0] + ' ' + C.date(e.at).replace(/ \d{4}$/, '')) + '</span>' +
          (e.status === 'bounced' && l.client ? '<button class="linkbtn inv-fix" type="button">Open contacts</button>' : '')
        : '<span class="muted">Not reminded</span>') + (st.auto && l.stopped ? '<span class="chip">Reminders stopped</span>' : '') + '</span>' +
        (l.link ? '<a class="linkbtn inv-open" href="' + esc(l.link) + '" target="_blank" rel="noopener">Open in Bukku' + OUT + '</a>' : '') + '</span>';
    var box = row.querySelector('input');
    if (box) box.addEventListener('change', function () { if (box.checked) st.pick[l.id] = true; else delete st.pick[l.id]; row.classList.toggle('is-picked', box.checked); paintBulk(shown()); });
    var fix = row.querySelector('.inv-fix');
    if (fix) fix.addEventListener('click', function (ev) { ev.preventDefault(); openClient(l, 'account'); });
    var open = row.querySelector('.inv-open');
    if (open) open.addEventListener('click', function (ev) { ev.stopPropagation(); });
    return row;
  }
  function openClient(l, tab) {
    if (!l.client) return;
    history.pushState(null, '', '/admin/?client=' + encodeURIComponent(l.client_slug || l.client) + (tab ? '&tab=' + tab : ''));
    hide();
    var A = window.ADspaceAdmin;
    if (A && A.restore) A.restore(); else location.reload();
  }

  /* ---- Review and send -------------------------------------------------- */
  var rv = { groups: [], on: 0, tpl: null, edits: {}, opener: null, done: {}, after: null, rem: [] };
  /* The sheet the Overdue invoices bar and a client's Billing both open:
     `after` reads again what a send changed. */
  function review(btn, picked, after, rem, from, purpose) {
    if (!picked || !picked.length) return;
    /* An overdue reminder, or an unpaid invoice sent by email (2026-11-04):
       one sheet, each its own words and its own Sent recently. */
    rv.purpose = purpose === 'invoice' ? 'invoice' : 'reminder';
    $('odSheetTitle').textContent = rv.purpose === 'invoice' ? 'Send invoice' : 'Send reminders';
    rv.after = after || null;
    rv.rem = rem || [];
    var by = {}, many = several(picked);
    rv.groups = [];
    /* One email a company; one sent from a client's Billing is filed under
       that client (`from`). */
    picked.forEach(function (l) {
      if (!by[l.contact]) {
        by[l.contact] = { contact: l.contact, name: (from || many[l.client]) && companyOf(l) ? companyOf(l) : nameOf(l), lines: [],
          to: l.to || null, email: l.contact_email, client: from || l.client, cc: true };
        rv.groups.push(by[l.contact]);
      }
      by[l.contact].lines.push(l);
    });
    rv.groups.forEach(function (g) { g.lines.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; }); });
    rv.on = 0; rv.edits = {}; rv.done = {}; rv.opener = btn || null;
    /* The same reminder on WhatsApp, by hand beside the email (2026-12-08),
       where its template is on and the colleague may send it. */
    rv.wa = {}; rv.waOn = false;
    var WA = window.ADspaceWhatsApp;
    if (rv.purpose === 'reminder' && WA && WA.may('overdue')) {
      WA.on('overdue').then(function (yes) { rv.waOn = yes; if (yes) paintReview(); }).catch(function () {});
    }
    $('odMsg').textContent = ''; $('odMsg').className = 'msg';
    $('odGo').disabled = false;
    rv.tpl = null;
    rpc(rv.purpose === 'invoice' ? 'invoice_send_template_get' : 'invoice_email_template_get').then(function (t) {
      if (t.error) { $('odMsg').textContent = said(t); $('odMsg').className = 'msg err'; return; }
      rv.tpl = t;
      paintReview();
    });
    paintReview();
    if (window.ADspaceSheet) window.ADspaceSheet.show($('odSheet'), { opener: btn, onClose: afterReview }); else $('odSheet').hidden = false;
  }
  function shutReview() {
    if (window.ADspaceSheet && window.ADspaceSheet.isOpen($('odSheet'))) window.ADspaceSheet.close();
    else { $('odSheet').hidden = true; afterReview(); }
  }
  /* What was sent is read back from Bukku and the record. */
  function afterReview() {
    /* Shut while sending: the next email is not sent, and the list is read
       again once the one on its way answers (review 2026-10-29, 6). */
    if (rv.run) { rv.run = null; rv.shut = true; return; }
    if (!Object.keys(rv.done).length) return;
    rv.done = {};
    if (rv.after) rv.after();
  }
  /* The words a client's email will carry, filled as the server fills
     them: {contact name}, {client}, {invoice no}, {count}, {total} and
     {sign off}, then the agency's fields (ADspaceAPI.agencyFill, AGENCY
     WORDING); {invoices} is the table. */
  function filled(g) {
    var t = rv.tpl || {};
    var ed = rv.edits[g.contact] || {};
    var n = g.lines.length;
    var nos = g.lines.map(function (l) { return l.number; });
    var who = whoOf(g);
    var v = {
      'contact name': who || 'Sir or Madam',
      client: (g.to && g.to.company) || g.name,
      'invoice no': n === 1 ? nos[0] : nos.slice(0, -1).join(', ') + ' and ' + nos[n - 1],
      count: String(n),
      total: totals(g.lines).map(function (x) { return x.replace(' ', '\u00a0'); }).join(' and '),
      'sign off': who ? 'Yours sincerely' : 'Yours faithfully'
    };
    var fill = function (s) {
      return window.ADspaceAPI.agencyFill(String(s || '').replace(/\{\s*([a-z ]+?)\s*\}/gi, function (m, k) { var key = k.toLowerCase().replace(/\s+/g, ' '); return v[key] != null ? v[key] : m; }));
    };
    return { subject: fill(ed.subject || (n === 1 ? t.subject_one : t.subject_many)), body: fill(ed.body || t.body), raw: ed };
  }
  /* To and Copy chosen among the client's own contacts and its finance
     email (2026-11-04, INVOICE RECIPIENTS CHOSEN): read once a client as
     its email is shown, the billing contact To and the finance email
     copied, as the email goes when nothing is chosen. */
  function optOf(g, e) {
    e = String(e || '').toLowerCase();
    return (g.opts || []).filter(function (o) { return o.email.toLowerCase() === e; })[0] || null;
  }
  function toOf(g) { return g.pick ? g.pick.to : (g.to && g.to.email) || g.email || ''; }
  function ccOf(g) { return g.to && g.to.cc && g.to.cc.toLowerCase() !== toOf(g).toLowerCase() ? g.to.cc : ''; }
  function whoOf(g) { if (g.pick) { var o = optOf(g, g.pick.to); return o ? o.name : null; } return (g.to && g.to.name) || null; }
  function optWord(o) { var w = o.finance ? 'Finance email' : o.name; return w ? w + ' · ' + o.email : o.email; }
  function readOptions(g) {
    if (g.opts || g.asking || !g.client) return;
    g.asking = true;
    rpc('invoice_recipients', { p_client: g.client, p_contact: g.contact }).then(function (d) {
      g.asking = false;
      if (!d || d.error || !Array.isArray(d.options) || !d.options.length) { g.opts = []; return; }
      g.opts = d.options;
      var to = optOf(g, d.to) || g.opts.filter(function (o) { return !o.finance; })[0] || g.opts[0];
      var cc = d.cc && optOf(g, d.cc);
      g.pick = { to: to.email, ccs: cc && g.cc !== false && cc.email.toLowerCase() !== to.email.toLowerCase() ? [cc.email] : [] };
      if (rv.groups[rv.on] === g) paintReview();
    });
  }
  function paintReview() {
    var list = $('odRvList'), pv = $('odRvPane');
    list.innerHTML = rv.groups.map(function (g, i) {
      var d = rv.done[g.contact];
      return '<button class="inv-rv-row' + (i === rv.on ? ' is-on' : '') + '" type="button" data-i="' + i + '" aria-pressed="' + (i === rv.on) + '">' +
        '<b>' + esc(g.name) + '</b><small>' + esc(g.lines.length === 1 ? g.lines[0].number : plural(g.lines.length, 'invoice', 'invoices')) +
        ' · ' + esc(totals(g.lines).join(' · ')) + '</small>' +
        (d ? '<span class="chip-state chip ' + (d.ok ? 'is-live' : 'is-danger') + '">' + esc(d.ok ? 'Sent' : 'Not sent') + '</span>' : '') + '</button>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.inv-rv-row'), function (b) {
      b.addEventListener('click', function () { rv.on = Number(b.getAttribute('data-i')); paintReview(); });
    });
    var g = rv.groups[rv.on];
    if (!g) { pv.innerHTML = ''; return; }
    readOptions(g);
    var f = filled(g), to = toOf(g), cc = ccOf(g), d = rv.done[g.contact];
    /* The email as it goes, drawn by the one renderer (`mail-preview`,
       ONE EMAIL RENDERER, 2026-12-06) from these words and lines. */
    var remind = rv.purpose !== 'invoice';
    var fill = function (t) { return window.ADspaceAPI.agencyFill(t || ''); };
    var mail = '<div class="mail-view" id="odRvMail"></div>';
    var mailReq = { family: 'invoice', kind: remind ? 'reminder' : 'invoice',
      words: { subject: f.subject, body: f.body, legal: fill(rv.tpl && rv.tpl.legal), disclaimer: fill(rv.tpl && rv.tpl.disclaimer) },
      data: { lines: g.lines.map(function (l) { return { number: l.number, due: l.due, amount: l.amount, currency: l.currency, part: l.part || null, link: l.link || '' }; }) } };
    var sent = sentTo(g.contact);
    var log = sent.length ? '<div class="inv-log"><h4 class="fsec-h">Sent before</h4><div class="inv-log-t">' +
      '<div class="r hd"><span>When</span><span>Email</span><span>Sent by</span><span>Status</span></div>' +
      sent.slice(0, 8).map(function (e) {
        var s = statusOf(e);
        return '<div class="r"><span class="w">' + esc(when(e.at)) + '</span><span class="c">' + esc(kindWord(e)) + '</span><span class="b">' + esc(e.by || 'Not known') + '</span>' +
          '<span><span class="chip-state chip ' + s[1] + '">' + esc(s[0]) + '</span></span></div>';
      }).join('') + '</div></div>' : '';
    pv.innerHTML = '<div class="inv-rv-head"><dl class="ovfacts">' +
        (g.pick && !d ? toPick(g) :
        '<dt>To</dt><dd>' + (to ? esc((whoOf(g) ? whoOf(g) + ' · ' : '') + to) : '<span class="err-ink">No email address held</span>') + '</dd>' +
        (g.pick ? (g.pick.ccs.length ? '<dt>Copy</dt><dd>' + g.pick.ccs.map(esc).join('<br>') + '</dd>' : '') :
          cc ? '<dt>Copy</dt><dd><label class="tickline"><input type="checkbox" data-cc' + (g.cc ? ' checked' : '') + '> ' + esc(cc) + '</label></dd>' : '')) +
        /* Edit changes the subject and the message, so it stands on the
           subject's line, never beside To (the user, 2026-11-04). */
        '<dt>Subject</dt><dd class="inv-rv-subj"><span>' + esc(f.subject) + '</span>' +
        (d ? '' : '<button class="btn btn-sm" type="button" data-a="edit">' + window.ADspaceIcons.glyph('pen') + 'Edit</button>') + '</dd>' +
        waFact(g) + '</dl></div>' +
      (d ? '<p class="msg ' + (d.ok ? 'ok' : 'err') + '">' + esc(d.text) + '</p>' : '') +
      mail + log;
    window.ADspaceMailTpl.render($('odRvMail'), mailReq);
    var ccBox = pv.querySelector('[data-cc]');
    if (ccBox) ccBox.addEventListener('change', function () { g.cc = ccBox.checked; });
    var toSel = pv.querySelector('[data-to]');
    if (toSel) toSel.addEventListener('change', function () {
      g.pick.to = toSel.value;
      g.pick.ccs = g.pick.ccs.filter(function (e) { return e.toLowerCase() !== toSel.value.toLowerCase(); });
      paintReview();
      var back = $('odRvPane').querySelector('[data-to]');
      if (back && back.focus) back.focus();
    });
    Array.prototype.forEach.call(pv.querySelectorAll('[data-ccpick]'), function (b) {
      b.addEventListener('change', function () {
        var e = b.getAttribute('data-ccpick');
        g.pick.ccs = g.pick.ccs.filter(function (x) { return x.toLowerCase() !== e.toLowerCase(); });
        if (b.checked) g.pick.ccs.push(e);
        paintReview();
        var again = $('odRvPane').querySelector('[data-ccpick="' + e.replace(/"/g, '') + '"]');
        if (again && again.focus) again.focus();
      });
    });
    var ed = pv.querySelector('[data-a="edit"]');
    if (ed) ed.addEventListener('click', function () { editOne(g, ed); });
    var wa = pv.querySelector('[data-a="wa"]');
    if (wa) wa.addEventListener('click', function () { waSend(g, wa); });
    var left = rv.groups.filter(function (x) { return !(rv.done[x.contact] && rv.done[x.contact].ok); });
    var n = left.length;
    $('odGo').textContent = n ? 'Send ' + plural(n, 'email', 'emails') : 'Done';
    /* Done only shuts the sheet once every email has gone: an
       acknowledgement, never the view's blue action (the user, 2026-11-10:
       "this Done button has no action just acknowledge"). */
    $('odGo').classList.toggle('btn-primary', Boolean(n));
    $('odCancel').hidden = !n;
    var lines = [];
    left.forEach(function (x) { lines = lines.concat(x.lines); });
    $('odRvCount').textContent = n ? plural(lines.length, 'invoice', 'invoices') + ' · ' + plural(n, 'client', 'clients') + ' · ' + totals(lines).join(' · ') : '';
  }
  /* WhatsApp: a client's reminder sent there too, by hand, to a contact of
     the client it is filed under. The invoices and the amount go as Bukku
     holds them at Send (wa-send asks bukku-sync again). */
  function waFact(g) {
    if (!rv.waOn || rv.purpose !== 'reminder' || !g.client) return '';
    var w = rv.wa[g.contact];
    return '<dt>WhatsApp</dt><dd>' + (w ? '<span class="chip-state chip is-live">Sent</span> ' + esc(w.text)
      : '<button class="btn btn-sm" type="button" data-a="wa" data-gate="whatsapp">Send on WhatsApp</button>') + '</dd>';
  }
  function waSend(g, btn) {
    var shown = rv.on;
    window.ADspaceWhatsApp.compose({ purpose: 'overdue', clientId: g.client, opener: btn,
      overdue: { contact: g.contact, ids: g.lines.map(function (l) { return l.id; }),
        invoices: g.lines.map(function (l) { return l.number; }).join(', '), amount: totals(g.lines).join(' and ') },
      onSent: function (x) { rv.wa[g.contact] = { text: 'To ' + ((x && x.to) || 'the contact') + '.' + leftOut(x || {}) }; },
      /* The composer shut, sent or not: back to this client's review. */
      onClose: function () {
        setTimeout(function () {
          if (!rv.groups || !rv.groups.length) return;
          rv.on = shown;
          paintReview();
          window.ADspaceSheet.show($('odSheet'), { opener: rv.opener, onClose: afterReview });
        }, 0);
      } });
  }
  /* To as a select of the client's contacts, Copy a tick for each other
     address, five at most. */
  function toPick(g) {
    var opts = g.opts, full = g.pick.ccs.length >= 5;
    var sel = '<select class="select select-sm inv-rv-to" data-to aria-label="To">' + opts.map(function (o) {
      return '<option value="' + esc(o.email) + '"' + (o.email.toLowerCase() === g.pick.to.toLowerCase() ? ' selected' : '') + '>' + esc(optWord(o)) + '</option>';
    }).join('') + '</select>';
    var rest = opts.filter(function (o) { return o.email.toLowerCase() !== g.pick.to.toLowerCase(); });
    var ticks = rest.map(function (o) {
      var on = g.pick.ccs.some(function (e) { return e.toLowerCase() === o.email.toLowerCase(); });
      return '<label class="tickline"><input type="checkbox" data-ccpick="' + esc(o.email) + '"' + (on ? ' checked' : full ? ' disabled' : '') + '> ' + esc(optWord(o)) + '</label>';
    }).join('');
    return '<dt>To</dt><dd>' + sel + '</dd>' + (rest.length ? '<dt>Copy</dt><dd class="inv-rv-cc">' + ticks + '</dd>' : '');
  }
  function editOne(g, btn) {
    var t = rv.tpl || {}, ed = rv.edits[g.contact] || {}, n = g.lines.length;
    window.ADspaceConfirm.ask({
      title: 'Edit email', go: 'Done',
      body: 'Changes apply to ' + g.name + ' only. {invoices} marks where the table of invoices goes.',
      fields: [{ name: 'subject', label: 'Subject', value: ed.subject || (n === 1 ? t.subject_one : t.subject_many) || '' },
        { name: 'body', label: 'Message', rows: 12, value: ed.body || t.body || '' }],
      check: function (v) {
        if (String(v.subject || '').trim().length < 2) return SAID['bad-subject'];
        if (!/\{\s*invoices\s*\}/i.test(String(v.body || ''))) return SAID['no-invoices'];
        return '';
      }
    }, function (v) {
      rv.edits[g.contact] = { subject: String(v.subject || '').trim(), body: String(v.body || '').trim() };
      paintReview();
      if (btn && btn.focus) btn.focus();
    });
  }
  function sendAll() {
    var left = rv.groups.filter(function (x) { return !(rv.done[x.contact] && rv.done[x.contact].ok); });
    if (!left.length) { shutReview(); return; }
    var hours = Number(window.ADspaceMoney.setting('wa_repeat_hours')) || 0;
    var since = Date.now() - hours * 3600e3;
    var inv = rv.purpose === 'invoice';
    var recent = left.filter(function (g) { return hours > 0 && sentTo(g.contact, rv.purpose).some(function (e) { return e.status !== 'failed' && Date.parse(e.at) > since; }); });
    var names = left.map(function (g) { return g.name + ' (' + (toOf(g) || 'no email') + ')'; });
    var title = 'Send ' + (inv ? plural(left.length, 'invoice email', 'invoice emails') : plural(left.length, 'reminder', 'reminders'));
    /* A client emailed within the repeat hours is asked as a possible
       duplicate, each one's last email named (ADspaceConfirm.dup). */
    if (recent.length) {
      window.ADspaceConfirm.dup({ note: title + ': ' + names.join(', ') + '.',
        items: recent.map(function (g) {
          var e = sentTo(g.contact, rv.purpose).filter(function (x) { return x.status !== 'failed'; })
            .sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); })[0] || {};
          return { what: g.name, did: inv ? 'was emailed an invoice' : 'was sent a reminder', at: e.at, by: e.by, to: e.to };
        }) }, function () { run(left, recent); });
      return;
    }
    window.ADspaceConfirm.ask({ title: title + '?', body: names.join(', ') + '.', go: 'Send' }, function () { run(left, recent); });
  }
  function run(left, recent) {
    var go = $('odGo');
    go.disabled = true;
    if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(go, true);
    var i = 0, token = {};
    rv.run = token; rv.shut = false; rv.queued = [];
    var next = function () {
      if (rv.run !== token) {
        go.disabled = false;
        if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(go, false);
        if (rv.shut) { rv.shut = false; rv.done = {}; if (rv.after) rv.after(); }
        return;
      }
      if (i >= left.length) {
        rv.run = null;
        go.disabled = false;
        if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(go, false);
        var bad = left.filter(function (g) { return !(rv.done[g.contact] && rv.done[g.contact].ok); }).length;
        var qd = rv.queued || [];
        $('odMsg').textContent = bad ? plural(left.length - bad, 'email', 'emails') + (qd.length ? ' will be sent. ' : ' sent. ') + bad + ' not sent. The reason is shown against each client.' : qd.length ? '' : 'Sent.';
        $('odMsg').className = 'msg ' + (bad ? 'warn' : 'ok');
        if (qd.length && window.ADspaceAdmin && window.ADspaceAdmin.mailUndo) {
          window.ADspaceAdmin.mailUndo(qd.map(function (x) { return x.q; }), qd[0].name, $('odMsg'), function () { if (rv.after) rv.after(); });
        }
        var firstBad = rv.groups.findIndex ? rv.groups.findIndex(function (g) { return rv.done[g.contact] && !rv.done[g.contact].ok; }) : -1;
        if (firstBad > -1) rv.on = firstBad;
        paintReview();
        return;
      }
      var g = left[i++];
      var ed = rv.edits[g.contact] || {};
      call({ action: rv.purpose === 'invoice' ? 'deliver' : 'remind', contact: g.contact, client: g.client || null, invoices: g.lines.map(function (l) { return l.id; }), cc: g.cc !== false,
        to: g.pick ? g.pick.to : undefined, ccs: g.pick ? g.pick.ccs.slice() : undefined,
        subject: ed.subject || '', body: ed.body || '', again: recent.indexOf(g) > -1 }).then(function (d) {
        if (rv.run !== token) { next(); return; }
        var paid = leftOut(d);
        /* Undo send (2026-11-28): each email queued, cancelled together
           from one bar under the sheet's line once the run ends. */
        if (d.ok && d.queued) { rv.queued.push({ q: d.queued, name: g.name }); rv.done[g.contact] = { ok: true, text: window.ADspaceWords.line.mailQueued(g.name, d.queued.seconds) + paid }; }
        else if (d.ok) rv.done[g.contact] = { ok: true, text: window.ADspaceWords.line.sendTo(d.to, d.cc, null, 'Sent to') + '.' + paid };
        else if (d.error === 'recent') {
          /* Sent meanwhile by somebody else: kept here, so the next Send asks
             Send again for this client alone. */
          if (d.recent) rv.rem = [{ contact: g.contact, purpose: rv.purpose, status: d.recent.status || 'sent', at: d.recent.at, by: d.recent.by, to: d.recent.to }].concat(rv.rem || []);
          rv.done[g.contact] = { ok: false, text: (rv.purpose === 'invoice' ? 'Emailed ' : 'Reminded ') + when(d.recent && d.recent.at) + (d.recent && d.recent.by ? ' by ' + d.recent.by : '') + '. Not sent again.' };
        }
        else rv.done[g.contact] = { ok: false, text: said(d) + paid };
        paintReview();
        next();
      });
    };
    next();
  }

  /* ---- A client's Billing: its unpaid invoices ----------------------- */
  /* Read from Bukku when Billing is shown and once a visit, never stored:
     the client's Bukku contacts alone, overdue first then by due date, each
     with its last reminder; then every reminder sent, as a table. A client
     linked to no Bukku contact draws nothing. */
  var cg = { host: null, client: null, d: null, busy: false };
  function clientGroup(host, client, again) {
    if (!host || !client) return;
    if (!mayView()) { host.hidden = true; return; }
    if (cg.client === client.id && cg.host === host && !again && (cg.d || cg.busy)) return;
    cg.host = host; cg.client = client.id; cg.d = null; cg.busy = true;
    host.hidden = false;
    host.innerHTML = '<div class="readgroup-head"><h4 class="fsec-h">Unpaid invoices</h4></div>';
    var body = document.createElement('div');
    host.appendChild(body);
    UI.skeleton(body, 2);
    call({ action: 'invoices', client: client.id }).then(function (d) {
      if (cg.client !== client.id) return;
      cg.busy = false;
      if (d.error) {
        UI.failLine(body, 'The unpaid invoices', said(d), function () { clientGroup(host, client, true); });
        return;
      }
      if (d.linked === false) { host.hidden = true; host.innerHTML = ''; return; }
      cg.d = d;
      paintClient(host, client, d);
    });
  }
  function paintClient(host, client, d) {
    var rows = d.rows || [], rem = d.reminders || [];
    var late = rows.filter(function (l) { return l.days > 0; });
    var lastFor = function (id) {
      for (var i = 0; i < rem.length; i++) if ((rem[i].invoices || []).some(function (x) { return Number(x.id) === Number(id); })) return rem[i];
      return null;
    };
    /* Every company billing the client, each under its own name where
       there are several (2026-10-29; the user: "All related entities
       should be shown as well"), the most overdue first. */
    var cos = [];
    rows.forEach(function (l) { if (cos.indexOf(l.contact) < 0) cos.push(l.contact); });
    var mail = d.send && may('send.email', 'work');
    /* The automatic overdue reminder (2026-12-09): stopped or resumed for
       one invoice from its ⋯, at Billing Work while it goes by itself;
       Send invoice joins that ⋯ (never a ⋯ of one item beside an act). */
    var stops = !!(d.send && d.auto);
    var rowHtml = function (l) {
      var e = lastFor(l.id), s = e ? statusOf(e) : null, id = esc(String(l.id));
      var acts = stops ? '<span class="od-act team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="' + esc('More for ' + l.number) + '" aria-expanded="false">' +
          window.ADspaceIcons.svg('more') + '</button><div class="kmenu" data-menu hidden role="menu">' +
          window.ADspaceMenu.items([[], [], mail ? [{ a: 'send', label: 'Send invoice', attrs: 'data-gate="email" data-id="' + id + '"' }] : [], [],
            [{ a: 'stop', label: l.stopped ? 'Resume reminders' : 'Stop reminders', attrs: 'data-id="' + id + '"' }]]) + '</div></span>'
        /* Each unpaid invoice sent by email, due or not (2026-11-04). */
        : mail ? '<span class="od-act"><button class="btn btn-sm" type="button" data-a="send" data-gate="email" data-id="' + id + '" aria-label="' + esc('Send invoice ' + l.number) + '">Send invoice</button></span>' : '';
      return '<div class="od-crow"><span class="od-who"><b>' + esc(window.ADspaceWords.line.docNo(l.number, l.ref_no)) + (l.part ? ' · ' + esc(partWord(l.part)) : '') + '</b>' +
        '<small>Due ' + esc(day(l.due)) + (l.days > 0 ? ' · <span class="od-late">' + esc(plural(l.days, 'day', 'days')) + ' overdue</span>' : ' · Not due') + '</small></span>' +
        '<span class="od-amt">' + esc(money(l.amount, l.currency)) + '</span>' +
        '<span class="od-st">' + (e ? '<span class="chip-state chip ' + s[1] + '">' + esc(s[0] + ' ' + C.date(e.at).replace(/ \d{4}$/, '')) + '</span>' : '') +
          (d.auto && l.stopped ? '<span class="chip">Reminders stopped</span>' : '') + '</span>' +
        acts + '</div>';
    };
    var body = cos.length > 1 ? cos.map(function (k) {
      var mine = rows.filter(function (l) { return l.contact === k; });
      return '<p class="od-co">' + esc(companyOf(mine[0]) || 'Bukku contact') + '</p><div class="od-mini">' + mine.map(rowHtml).join('') + '</div>';
    }).join('') : '<div class="od-mini">' + rows.map(rowHtml).join('') + '</div>';
    host.classList.toggle('od-sends', !!mail || stops);
    host.innerHTML = '<div class="readgroup-head"><h4 class="fsec-h">Unpaid invoices</h4>' +
      (d.send && may('send.email', 'work') && late.length ? '<button class="btn btn-sm" type="button" data-a="remind" data-gate="email">Send reminder</button>' : '') + '</div>' +
      (rows.length ? body : '<p class="muted od-none">No unpaid invoices.</p>') +
      (rem.length ? '<h4 class="fsec-h od-sent-h">Emails sent</h4><div class="inv-log-t od-log">' +
        '<div class="r hd"><span>When</span><span>Invoices</span><span>Sent by</span><span>Status</span></div>' +
        rem.slice(0, 10).map(function (e) {
          var s = statusOf(e);
          return '<div class="r"><span class="w">' + esc(when(e.at)) + '</span><span class="c">' + esc(kindWord(e) + ' · ' + (e.invoices || []).map(function (x) { return x.number; }).join(', ')) + '</span>' +
            '<span class="b">' + esc(e.by || 'Not known') + '</span><span><span class="chip-state chip ' + s[1] + '">' + esc(s[0]) + '</span></span></div>';
        }).join('') + '</div>' : '') + '<p class="msg" data-od-msg></p>';
    var b = host.querySelector('[data-a="remind"]');
    if (b) b.addEventListener('click', function () {
      review(b, late.slice(), function () { clientGroup(host, client, true); }, rem, client.id);
    });
    Array.prototype.forEach.call(host.querySelectorAll('.od-crow [data-a="menu"]'), function (mb) {
      var m = mb.parentNode.querySelector('[data-menu]');
      mb.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var shut = m.hidden;
        Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
        m.hidden = !shut; mb.setAttribute('aria-expanded', String(shut));
        if (shut) { window.ADspaceMenu.tidy(m); window.ADspaceMenu.place(mb, m); }
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-a="stop"]'), function (sb) {
      sb.addEventListener('click', function () {
        var l = rows.filter(function (x) { return String(x.id) === sb.getAttribute('data-id'); })[0];
        if (!l) return;
        sb.closest('[data-menu]').hidden = true;
        var line = host.querySelector('[data-od-msg]');
        line.textContent = ''; line.className = 'msg';
        call({ action: 'stop', invoice: l.id, client: client.id, stop: !l.stopped }).then(function (r) {
          if (r.error || !r.ok) { line.textContent = said(r); line.className = 'msg err'; return; }
          l.stopped = r.stopped === true;
          paintClient(host, client, d);
        });
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-a="send"]'), function (sb) {
      sb.addEventListener('click', function () {
        if (sb.closest('[data-menu]')) sb.closest('[data-menu]').hidden = true;
        var l = rows.filter(function (x) { return String(x.id) === sb.getAttribute('data-id'); })[0];
        /* An invoice is sent whole: its balance, as Bukku's deliver reads it,
           never the instalment past its date a reminder names. */
        if (l) review(sb, [Object.assign({}, l, { amount: l.balance != null ? l.balance : l.amount, part: null })],
          function () { clientGroup(host, client, true); }, rem, client.id, 'invoice');
      });
    });
  }

  /* ---- The Dashboard's Needs attention ------------------------------- */
  /* Every client owing past its date, once: the worst invoice's days and
     the count, never an amount (the Dashboard's one money figure is
     Contracted, not yet invoiced). Bukku not connected owes nothing. */
  function overdue() {
    return call({ action: 'invoices' }).then(function (d) {
      if (d.error === 'bukku-not-set-up') return [];
      if (d.error) throw new Error(said(d));
      var by = {}, out = [];
      (d.rows || []).forEach(function (l) {
        var g = by[l.contact];
        if (!g) { g = by[l.contact] = { client: l.client || null, slug: l.client_slug || null, name: nameOf(l), lines: [], days: 0 }; out.push(g); }
        g.lines.push(l);
        if (l.days > g.days) g.days = l.days;
      });
      return out.map(function (g) {
        return { client: g.client, slug: g.slug, name: g.name, days: g.days,
          meta: plural(g.lines.length, 'overdue invoice', 'overdue invoices') };
      });
    });
  }

  window.ADspaceInvoices = {
    may: mayView,
    on: function () { return st.on; },
    show: show,
    hide: hide,
    strip: strip,
    client: clientGroup,
    overdue: overdue
  };
})();

/* Payments (2026-11-19; the user: "analyze the pattern of each client /
 * entity to see their payment patterns, delays, how long they usually
 * transfer payments … to estimate and predicts the payments inwards
 * outwards"): Clients' third view, beside the list and Overdue invoices, at
 * Clients: Billing Full control. Everything is the database's answer
 * (`payment_analysis`, held to the clients the colleague sees) over the
 * last 24 months of Bukku's invoices, kept by `bukku-sync` every night and
 * on Read from Bukku: four figures (days sales outstanding, days to pay,
 * days paid late, paid on time), the open receivables by age, thirteen
 * weeks of money expected in and out, and a card a client (2026-12-01):
 * its totals across every company it is billed through, its averages, a
 * 12-month timeline of invoiced and paid, and a row a company, named by the
 * company Bukku billed; overdue first. One currency at a time, never added
 * across.
 *
 *   ADspacePayments.may()   — whether the view is offered
 *   ADspacePayments.on()    — whether it is on screen
 *   ADspacePayments.show(quiet) — draws it (Clients' view strip)
 *   ADspacePayments.hide()  — gives the list back
 */
(function () {
  'use strict';
  var API = window.ADspaceAPI;
  function db() { return API && API.client; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function may(k, l) { var A = window.ADspaceAdmin; return Boolean(A && A.may && A.may(k, l)); }
  var UI = window.ADspaceState;
  var C = window.ADspaceClock;

  var SAID = {
    denied: 'You do not have permission to view Payments. Please ask an admin.',
    'needs-update': 'This feature is not available yet. Please contact an admin.',
    'bukku-not-set-up': window.ADspaceWords.line.bukkuNotSetUp,
    'bukku-token': 'Bukku is not available at the moment. Please contact an admin.',
    'bukku-unreachable': window.ADspaceWords.line.bukkuNoAnswer,
    'bukku-refused': window.ADspaceWords.line.bukkuRefused,
    failed: 'The request failed. Please try again.'
  };
  function said(d) { return (d && SAID[d.error]) || SAID.failed; }

  /* ---- Words ------------------------------------------------------------ */
  /* Money through js/money.js alone: RM and S$ by their market, any other
     currency by its code. */
  function money(n, cur, dp) {
    var M = window.ADspaceMoney;
    var s = M.money(n, cur === 'SGD' ? 'SG' : 'MY', dp == null ? 2 : dp);
    return cur && cur !== 'MYR' && cur !== 'SGD' ? s.replace(/^RM/, cur) : s;
  }
  function days(n) { return n == null ? '—' : (Math.round(Number(n) * 10) / 10) + (Number(n) === 1 ? ' day' : ' days'); }
  function pct(n) { return n == null ? '—' : Math.round(Number(n)) + '%'; }
  function day(d) { return d && C ? C.date(d) : ''; }
  function short(d) { return d && C ? C.date(d, { year: false }) : ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  /* Better, Worse or Steady against the 12 months before (Analytics' one
     rule, `ADspaceSales.judge`). */
  function judge(now, before, good) {
    var S = window.ADspaceSales;
    if (!S || !S.judge || now == null || before == null) return null;
    return S.judge(Number(now), Number(before), good, 1);
  }

  /* ---- State ------------------------------------------------------------ */
  var st = { on: false, d: null, err: null, cur: null, q: '', sort: 'overdue', open: {}, loading: false, reading: false, wired: false };
  /* Bukku switched off (MODULES AND PLAN LIMITS): no payment is read or drawn. */
  function bukkuOn() { var A = window.ADspaceAdmin; return !A || !A.moduleOn || A.moduleOn('bukku'); }
  function mayView() { return may('clients.billing', 'manage') && bukkuOn() && Boolean(API && API.client); }

  function wire() {
    if (st.wired) return;
    st.wired = true;
    $('pynFind').addEventListener('input', function () { st.q = this.value.trim().toLowerCase(); paintPayers(); });
    $('pynCur').addEventListener('change', function () {
      if (this.value === st.cur) return;
      st.cur = this.value;
      load();
    });
    $('pynSort').addEventListener('change', function () {
      if (this.value === st.sort) return;
      st.sort = this.value;
      paintPayers();
    });
    $('pynRead').addEventListener('click', readBukku);
  }
  function show(quiet) {
    if (!mayView()) return false;
    wire();
    var I = window.ADspaceInvoices;
    if (I && I.on()) I.hide();
    st.on = true;
    $('crmListView').hidden = true;
    $('pynView').hidden = false;
    if (I && I.strip) I.strip('payments');
    var A = window.ADspaceAdmin;
    if (!quiet && A && A.setUrl) A.setUrl();
    load();
    return true;
  }
  function hide() {
    st.on = false;
    if ($('pynView')) $('pynView').hidden = true;
  }

  function load() {
    if (st.loading) return;
    st.loading = true;
    if (!st.d) UI.skeleton($('pynBody'), 4);
    db().rpc('payment_analysis', { p_currency: st.cur || null }).then(function (r) {
      st.loading = false;
      if (r.error) { st.err = { error: /could not find|does not exist|schema cache/i.test(r.error.message || '') ? 'needs-update' : 'failed' }; st.d = null; paint(); return; }
      var d = r.data || {};
      if (d.error) { st.err = d; st.d = null; paint(); return; }
      st.err = null;
      st.d = d;
      st.cur = d.currency;
      paint();
    }).catch(function () { st.loading = false; st.err = { error: 'failed' }; st.d = null; paint(); });
  }
  /* Read from Bukku: the history read for a while, then the figures again. */
  function readBukku() {
    if (st.reading) return;
    st.reading = true;
    var b = $('pynRead'), msg = $('pynMsg');
    b.disabled = true;
    msg.textContent = ''; msg.className = 'msg';
    db().functions.invoke('bukku-sync', { body: { action: 'payments' } }).then(function (r) {
      if (r && r.data && r.data.error) return r.data;
      return API.fnRefusal(r).then(function (code) { return code ? { error: code } : (r.data || { error: 'failed' }); });
    }, function () { return { error: 'failed' }; }).then(function (d) {
      st.reading = false;
      b.disabled = false;
      if (d.error) { msg.textContent = said(d); msg.className = 'msg err'; return; }
      msg.textContent = d.more ? 'Read from Bukku. Earlier months were not read. Press Read from Bukku again.' : 'Read from Bukku.';
      msg.className = 'msg ok';
      load();
    });
  }

  /* ---- Drawing ---------------------------------------------------------- */
  function paint() {
    var body = $('pynBody');
    if (!st.on || !body) return;
    var cur = $('pynCur');
    if (st.err) {
      cur.hidden = true;
      $('pynCount').textContent = '';
      UI.failLine(body, 'Payments', said(st.err), function () { load(); });
      return;
    }
    var d = st.d;
    if (!d) return;
    var curs = d.currencies || [];
    cur.innerHTML = (curs.length ? curs : [d.currency]).map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === d.currency ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    cur.hidden = curs.length < 2;
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
    var s = d.summary || {};
    if (!s.invoices) {
      $('pynCount').textContent = '';
      UI.emptyLine(body, 'No invoices.');
      return;
    }
    body.innerHTML = '<div class="ovw-kpis crm-tiles" id="pynTiles"></div>' +
      '<div class="pyn-charts"><div id="pynAging"></div><div id="pynWeeks"></div></div>' +
      '<div class="pyn-late" id="pynLate"></div>' +
      '<div id="pynPayers"></div>' +
      '<p class="pyn-note">' + esc(noteOf(d)) + '</p>';
    paintTiles(d);
    paintCharts(d);
    paintLate(d);
    paintPayers();
    if (UI.fit) UI.fit('#pynBody');
  }
  function noteOf(d) {
    var parts = ['Invoices from ' + day(d.from)];
    if (d.back_to && d.back_to > d.from) parts.push('Bukku history from ' + day(d.back_to));
    if (d.read_at) parts.push('Last read ' + C.date(d.read_at) + ', ' + C.clock(d.read_at));
    return parts.join(' · ') + '.';
  }
  function paintTiles(d) {
    var s = d.summary || {};
    var tile = function (label, fig, sub, trend) {
      return '<article class="chartcard ovw-kpi crm-tile"><span class="ovw-kpi-label">' + esc(label) + '</span>' +
        '<b class="ovw-kpi-fig">' + esc(fig) + '</b>' +
        '<span class="ovw-kpi-line' + (trend ? ' is-' + trend.tone : '') + '">' +
          (trend ? '<i class="ovw-kpi-arrow" aria-hidden="true">' + trend.arrow + '</i>' : '') +
          '<span class="ovw-kpi-sub">' + esc(sub) + '</span>' +
          (trend && trend.word ? '<span class="ovw-kpi-verdict">' + esc(trend.word) + '</span>' : '') + '</span></article>';
    };
    var trendOf = function (now, before, good) {
      if (now == null || before == null) return null;
      var v = judge(now, before, good), dd = Number(now) - Number(before);
      return { arrow: !dd ? '→' : dd > 0 ? '↗' : '↘', tone: v ? v.tone : 'off', word: v && dd ? v.word : '' };
    };
    var was = function (before, f) { return before == null ? '' : 'Was ' + f(before); };
    var tiles = [
      tile('Days sales outstanding', s.dso == null ? '—' : days(s.dso), money(s.open, d.currency) + ' unpaid'),
      tile('Days to pay', days(s.days_to_pay), was(s.days_to_pay_before, days) || plural(s.paid || 0, 'invoice paid', 'invoices paid'),
        trendOf(s.days_to_pay, s.days_to_pay_before, 'down')),
      tile('Days paid late', days(s.days_late), was(s.days_late_before, days) || '',
        trendOf(s.days_late, s.days_late_before, 'down')),
      tile('Paid on time', pct(s.on_time), was(s.on_time_before, pct) || '',
        trendOf(s.on_time, s.on_time_before, 'up'))
    ];
    var box = $('pynTiles');
    box.style.setProperty('--n', tiles.length);
    box.innerHTML = tiles.join('');
  }
  function paintCharts(d) {
    var s = d.summary || {}, a = s.aging || {}, CH = window.ADspaceChart, cur = d.currency;
    var fmt = function (v) { return money(v, cur); };
    /* The weeks are an estimate: whole ringgit, so the scale reads at a glance. */
    var whole = function (v) { return money(v, cur, 0); };
    CH.draw($('pynAging'), {
      kind: 'bars', title: 'Unpaid invoices by age', fmt: fmt, valueHead: 'Unpaid',
      rows: [
        { label: 'Not due', value: Number(a.current) || 0 },
        { label: '1 to 30 days', value: Number(a.d30) || 0 },
        { label: '31 to 60 days', value: Number(a.d60) || 0 },
        { label: '61 to 90 days', value: Number(a.d90) || 0 },
        { label: 'Over 90 days', value: Number(a.over90) || 0, tone: Number(a.over90) > 0 ? 'err' : '' }
      ],
      empty: 'No unpaid invoices.'
    });
    var weeks = d.weeks || [];
    CH.draw($('pynWeeks'), {
      kind: 'columns', title: 'Next 13 weeks', fmt: whole,
      series: [{ label: 'Money in' }, { label: 'Money out', tone: 'mute' }],
      cats: weeks.map(function (w) {
        return { label: short(w.start), long: 'Week of ' + day(w.start), values: [Number(w.in) || 0, Number(w.out) || 0] };
      }),
      empty: 'Nothing expected.'
    });
    var later = d.later || {};
    var tot = weeks.reduce(function (o, w) { o.i += Number(w.in) || 0; o.o += Number(w.out) || 0; return o; }, { i: 0, o: 0 });
    var foot = document.createElement('dl');
    foot.className = 'ovfacts pyn-sum';
    var fact = function (k, v, late) { return '<div><dt>' + esc(k) + '</dt><dd' + (late ? ' class="is-late"' : '') + '>' + esc(v) + '</dd></div>'; };
    foot.innerHTML = fact('Money in', fmt(tot.i)) + fact('Money out', fmt(tot.o)) + fact('Net', fmt(tot.i - tot.o), tot.i - tot.o < 0) +
      (Number(later.in) || Number(later.out) ? fact('After 13 weeks', fmt(Number(later.in) || 0) + ' in · ' + fmt(Number(later.out) || 0) + ' out') : '');
    var card = $('pynWeeks').querySelector('.chartcard');
    if (card) card.insertBefore(foot, card.querySelector('.chart-data'));
  }
  /* Who pays latest (2026-12-01; the user: "the purpose is to see who drags
     the number out"): the ten clients paying furthest past the due date
     over the invoices paid in 12 months, each with how many it paid. */
  function paintLate(d) {
    var rows = (d.clients || []).filter(function (c) { return Number(c.paid) > 0 && Number(c.days_late) > 0; })
      .sort(function (a, b) { return Number(b.days_late) - Number(a.days_late) || byName(a, b); }).slice(0, 10);
    window.ADspaceChart.draw($('pynLate'), {
      kind: 'bars', title: 'Days paid late by client', valueHead: 'Days late', fmt: days,
      rows: rows.map(function (c) {
        return { label: c.name, value: Number(c.days_late),
          note: plural(Number(c.paid), 'invoice paid', 'invoices paid') };
      }),
      empty: 'No late payments.'
    });
  }
  /* ---- Clients (2026-12-01; the user: "Everything will be one client, big
     brand, and which entities have overdue … the numbers, the payable
     timeline, sort the analysis") -------------------------------------- */
  var SORTS = {
    overdue: function (a, b) { return Number(b.overdue) - Number(a.overdue) || Number(b.open) - Number(a.open) || byName(a, b); },
    open: function (a, b) { return Number(b.open) - Number(a.open) || byName(a, b); },
    name: byName,
    days: function (a, b) { return nullLast(b.days_to_pay, a.days_to_pay) || byName(a, b); }
  };
  function byName(a, b) { return String(a.name || '').localeCompare(String(b.name || '')); }
  function nullLast(a, b) { return (a == null) - (b == null) || (a == null ? 0 : Number(a) - Number(b)); }
  function fig(t, late) { return '<span class="pyn-fig' + (late ? ' is-late' : '') + '">' + esc(t) + '</span>'; }
  /* Paying faster, slower or steady: days to pay against the 12 months
     before (Analytics' one rule); New payer where the first invoice held is
     under 13 months old and the history reaches further back. */
  function trendOf(c) {
    var d = st.d, reach = d && d.today && C && C.addMonths ? C.addMonths(d.today, -13) + '-01' : null;
    if (c.first && reach && c.first > reach && (!d.back_to || d.back_to <= reach)) return { word: 'New payer', tone: 'off' };
    var v = judge(c.days_to_pay, c.days_to_pay_before, 'down');
    if (!v) return null;
    return { word: v.word === 'Better' ? 'Paying faster' : v.word === 'Worse' ? 'Paying slower' : 'Steady', tone: v.tone };
  }
  function trendHtml(c) {
    var t = trendOf(c);
    return t ? '<span class="anl-verdict is-' + esc(t.tone) + '">' + esc(t.word) + '</span>' : '<span class="muted">—</span>';
  }
  function hit(c) {
    var q = st.q;
    if (!q) return true;
    var words = [c.name, c.code].concat((c.entities || []).map(function (e) { return e.name; }));
    return words.join(' ').toLowerCase().indexOf(q) > -1;
  }
  function openBilling(c) {
    history.pushState(null, '', '/admin/?client=' + encodeURIComponent(c.slug || c.client) + '&tab=billing');
    hide();
    var A = window.ADspaceAdmin;
    if (A && A.restore) A.restore(); else location.reload();
  }
  /* What a company or client owes, in words: Unpaid, Overdue since, Not yet
     due, or Paid in full. */
  function oweWords(x, cur) {
    if (!(Number(x.open) > 0)) return ['<span class="pyn-paid">Paid in full</span>'];
    var out = ['Unpaid ' + fig(money(x.open, cur))];
    if (Number(x.overdue) > 0) out.push('<span class="is-late">Overdue ' + fig(money(x.overdue, cur)) + (x.oldest ? ' since ' + esc(day(x.oldest)) : '') + '</span>');
    if (Number(x.not_due) > 0) out.push('Not yet due ' + fig(money(x.not_due, cur)));
    return out;
  }
  function payWords(x) {
    var out = [plural(Number(x.invoices) || 0, 'invoice', 'invoices')];
    if (x.days_to_pay != null) out.push(fig(days(x.days_to_pay)) + ' to pay');
    if (x.on_time != null) out.push(fig(pct(x.on_time)) + ' on time');
    if (Number(x.on_issue) > 0) out.push(Number(x.on_issue) === Number(x.invoices) ? 'Due on issue' : Number(x.on_issue) + ' due on issue');
    return out;
  }
  function parts(list) { return list.map(function (m) { return '<span class="inv-part">' + m + '</span>'; }).join(' · '); }
  function paintPayers() {
    var box = $('pynPayers');
    if (!box || !st.d) return;
    var all = st.d.clients || [], rows = all.filter(hit).sort(SORTS[st.sort] || SORTS.overdue);
    var loose = (st.d.unplaced || []).filter(function (e) { return !st.q || String(e.name || '').toLowerCase().indexOf(st.q) > -1; });
    $('pynCount').textContent = all.length ? (st.q ? rows.length + ' of ' + all.length : plural(all.length, 'client', 'clients')) : '';
    box.innerHTML = '';
    var G = window.ADspaceGroup;
    if (!rows.length && !loose.length) { UI.emptyLine(box, st.q ? 'No matches.' : 'No clients.'); return; }
    if (rows.length) box.appendChild(G.section({
      route: 'payments', key: 'clients', name: 'Clients', count: rows.length, shut: false,
      table: function () {
        var t = document.createElement('div');
        t.className = 'crm-table softpanel pyn-table';
        t.innerHTML = '<div class="pyn-row crm-head prow"><span class="pr-lead" aria-hidden="true"></span><span>Client</span><span class="pyn-n">Unpaid</span>' +
          '<span class="pyn-n">Overdue</span><span class="pyn-n">Days to pay</span><span class="pyn-n">On time</span><span>Trend</span></div>';
        G.more(t, rows, 30, '', clientOf);
        return t;
      }
    }));
    if (loose.length) box.appendChild(G.section({
      route: 'payments', key: 'unplaced', name: 'Not linked', count: loose.length, shut: false,
      table: function () {
        var t = document.createElement('div');
        t.className = 'crm-table softpanel pyn-table pyn-loose';
        loose.forEach(function (e) { t.appendChild(looseOf(e)); });
        return t;
      }
    }));
  }
  var CHEV = window.ADspaceIcons ? window.ADspaceIcons.glyph('chevron', 'pyn-chev') : '';
  function clientOf(c) {
    var cur = st.d.currency, wrap = document.createElement('div');
    wrap.className = 'pyn-client';
    wrap.setAttribute('data-client', c.client);
    var open = !!st.open[c.client] || !!st.q;
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'crm-row pyn-row prow';
    row.setAttribute('aria-expanded', open ? 'true' : 'false');
    var n = (c.entities || []).length;
    var meta = [plural(n, 'company', 'companies'), plural(Number(c.invoices) || 0, 'invoice', 'invoices')];
    /* On a phone: the name, then Unpaid and Overdue as two labelled
       figures, then the meta line. */
    var owe = Number(c.open) > 0 ? ['Unpaid ' + fig(money(c.open, cur))].concat(Number(c.overdue) > 0
      ? ['<span class="is-late">Overdue ' + fig(money(c.overdue, cur)) + '</span>'] : []) : ['<span class="pyn-paid">Paid in full</span>'];
    var phone = (c.days_to_pay != null ? [fig(days(c.days_to_pay)) + ' to pay'] : [])
      .concat(c.on_time != null ? [fig(pct(c.on_time)) + ' on time'] : []);
    row.innerHTML = '<span class="pr-lead">' + CHEV + '</span>' +
      '<span class="pyn-who pr-main"><b>' + esc(c.name) + '</b><span class="pyn-owe">' + parts(owe) + '</span><small>' + parts(meta.map(esc)) +
        (phone.length ? '<span class="pyn-m"> · ' + parts(phone) + '</span>' : '') + '</small></span>' +
      '<span class="pyn-n">' + (Number(c.open) > 0 ? esc(money(c.open, cur)) : '<span class="muted">—</span>') + '</span>' +
      '<span class="pyn-n pyn-over">' + (Number(c.overdue) > 0 ? '<span class="is-late">' + esc(money(c.overdue, cur)) + '</span>' +
        (c.oldest ? '<small>Since ' + esc(short(c.oldest)) + '</small>' : '') : '<span class="muted">—</span>') + '</span>' +
      '<span class="pyn-n">' + esc(days(c.days_to_pay)) + '</span>' +
      '<span class="pyn-n">' + esc(pct(c.on_time)) + '</span>' +
      '<span class="pyn-trend pr-state">' + trendHtml(c) + '</span>';
    var fold = document.createElement('div');
    fold.className = 'pyn-fold';
    fold.hidden = !open;
    row.addEventListener('click', function () {
      var now = row.getAttribute('aria-expanded') !== 'true';
      row.setAttribute('aria-expanded', now ? 'true' : 'false');
      st.open[c.client] = now;
      fold.hidden = !now;
      if (now && !fold.firstChild) foldOf(c, fold);
    });
    wrap.appendChild(row);
    wrap.appendChild(fold);
    if (open) foldOf(c, fold);
    return wrap;
  }
  /* A client opened: its figures, its payment timeline and a row a company
     billed. */
  function foldOf(c, fold) {
    var cur = st.d.currency, M = c.months || [];
    var inv = M.reduce(function (t, m) { return t + (Number(m.invoiced) || 0); }, 0);
    var paid = M.reduce(function (t, m) { return t + (Number(m.paid) || 0); }, 0);
    var fact = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>'; };
    var t = trendOf(c);
    fold.innerHTML = '<dl class="facts pyn-facts">' +
        fact('Unpaid', Number(c.open) > 0 ? fig(money(c.open, cur)) : 'Paid in full') +
        fact('Overdue', Number(c.overdue) > 0 ? '<span class="is-late">' + fig(money(c.overdue, cur)) + '</span>' + (c.oldest ? '<small>Since ' + esc(day(c.oldest)) + '</small>' : '') : 'None') +
        fact('Not yet due', fig(money(c.not_due || 0, cur))) +
        fact('Invoiced in 12 months', fig(money(inv, cur))) +
        fact('Invoiced per month', fig(money(inv / 12, cur))) +
        fact('Paid in 12 months', fig(money(paid, cur))) +
        fact('Days to pay', c.days_to_pay == null ? '—' : fig(days(c.days_to_pay)) +
          (c.days_to_pay_before != null ? '<small>Was ' + fig(days(c.days_to_pay_before)) + '</small>' : '')) +
        fact('Paid on time', c.on_time == null ? '—' : fig(pct(c.on_time))) +
        fact('Trend', t ? '<span class="anl-verdict is-' + esc(t.tone) + '">' + esc(t.word) + '</span>' : '—') +
      '</dl><div class="pyn-time"></div><div class="pyn-ents" role="list"></div>' +
      '<div class="pyn-foot"><button class="btn btn-sm" type="button">Open billing</button></div>';
    window.ADspaceChart.draw(fold.querySelector('.pyn-time'), {
      kind: 'columns', title: 'Invoiced and paid by month', fmt: function (v) { return money(v, cur, 0); },
      series: [{ label: 'Invoiced' }, { label: 'Paid', tone: 'mute' }],
      cats: M.map(function (m) { return { label: C.MON[Number(String(m.month).slice(5, 7)) - 1], long: C.month(m.month), values: [Number(m.invoiced) || 0, Number(m.paid) || 0] }; }),
      empty: 'No invoices.'
    });
    var list = fold.querySelector('.pyn-ents');
    (c.entities || []).forEach(function (e) { list.appendChild(entityOf(e, c)); });
    fold.querySelector('.pyn-foot .btn').addEventListener('click', function () { openBilling(c); });
  }
  /* A company billed: named by the company Bukku billed, its figures in
     words at every width. */
  function entityOf(e, c) {
    var cur = st.d.currency, row = document.createElement('div');
    row.className = 'pyn-ent';
    row.setAttribute('role', 'listitem');
    var tag = '', act = '';
    if (e.placed) { tag = '<span class="chip">Not linked</span>'; act = 'Link'; }
    else if (e.linked && e.linked !== 'entity') act = 'Link';
    var t = trendOf(e);
    row.innerHTML = '<div class="pyn-ent-main"><b>' + esc(e.name) + '</b>' + tag +
        '<small>' + parts(oweWords(e, cur)) + '</small>' +
        '<small>' + parts(payWords(e).concat(t ? ['<span class="anl-verdict is-' + esc(t.tone) + '">' + esc(t.word) + '</span>'] : [])) + '</small></div>' +
      (act ? '<button class="btn btn-sm pyn-ent-act" type="button">' + esc(act) + '</button>' : '');
    var b = row.querySelector('.pyn-ent-act');
    if (b) b.addEventListener('click', function () { openBilling(c); });
    return row;
  }
  /* A company linked to no client and placed under none (a colleague who
     sees every client): Link chooses its client and opens that client's
     Billing, where Link to Bukku links the contact. */
  function looseOf(e) {
    var cur = st.d.currency, row = document.createElement('div');
    row.className = 'pyn-ent';
    row.innerHTML = '<div class="pyn-ent-main"><b>' + esc(e.name) + '</b>' +
        '<small>' + parts(oweWords(e, cur)) + '</small><small>' + parts(payWords(e)) + '</small></div>' +
      '<button class="btn btn-sm pyn-ent-act" type="button">Link</button>';
    row.querySelector('.pyn-ent-act').addEventListener('click', function () {
      var picks = (st.d.picks || []).map(function (p) { return [p.slug, p.name]; });
      window.ADspaceConfirm.ask({ title: 'Link ' + e.name, body: 'Choose the client this company belongs to.',
        go: 'Open billing', field: { label: 'Client', choices: picks, required: true } }, function (slug) {
        if (slug) openBilling({ slug: slug });
      });
    });
    return row;
  }

  window.ADspacePayments = { may: mayView, on: function () { return st.on; }, show: show, hide: hide };
})();

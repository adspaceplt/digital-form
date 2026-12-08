/*
 * Analytics (`?s=analytics`, 2026-10-25) — the past and what to expect next,
 * for decision making (the user, 2026-10-25: "like the dashboard but more
 * detailed about the past and also the future"). Admins only, as a granted
 * part (`team.analytics`); its own section, under the Dashboard.
 *
 * One tab a subject (Sales, Clients) and one period over all of it (Last
 * 12 months by default), each period read against the same span before it,
 * to the same moment. Both are drawn from what every client already carries
 * (its stage history, source, industry and market; `ADspaceSales`), read
 * once a visit. Delivery, content and reports join once they hold enough
 * history to read a trend from (2026-10-25: no tab until then).
 *
 * Months count only from the Business setting `analytics_from` (YYYYMM):
 * before it the portal held clients typed in later, never the leads that
 * came to nothing. A forecast is drawn only where twelve full months are
 * held from it and the period runs to now: the mean of the last six full
 * months, times each month's usual share of the year once twenty-four are
 * held, with one standard deviation of the last twelve as its likely range.
 *
 * Every comparison says whether it moved for the better or the worse
 * (2026-10-25, the user: "i dont see whether this analytics trend is good
 * or bad"): each figure knows the way it should move, and a move under the
 * Business setting `analytics_change_pct` reads Steady; churn a quarter
 * above `analytics_churn_pct` reads Above alert, and each trend says where
 * the last six full months are heading. A dot and its word in ink, never a
 * colour alone (`judge`, `direction`).
 *
 * Write with AI (`analytics-read`) sends the figures worked out here, never
 * a client's name, for a management analysis kept as versions
 * (`analytics_reads`); every number it quotes is checked against them.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db = API && API.client;
  var UI = window.ADspaceState;
  var CH = window.ADspaceChart;
  var CK = window.ADspaceClock;
  var bridge = window.ADspaceAdmin || {};
  if (!API || !API.configured || !db || !UI || !CH || !CK) return;
  function S() { return window.ADspaceSales; }

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function may(key, lv) { return Boolean(bridge.may && bridge.may(key, lv || 'view')); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function plain(n) { return Number(n || 0).toLocaleString('en-GB'); }
  function one(n) { return (Math.round(n * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 }); }
  function pct(n) { return Math.round(n * 100) + '%'; }
  function monthsWord(n) { return n === 1 ? '1 month' : n + ' months'; }
  function daysWord(n) { return n === 1 ? '1 day' : n + ' days'; }
  /* The figure in force, its default the one list's (js/money.js FIRST). */
  function setting(k) { return Number(window.ADspaceMoney.setting(k)) || 0; }
  /* Leads are kept in the portal from the Business setting `analytics_from`
     (Sept 2026): before it the team typed in only the clients it won, never
     the leads that came to nothing (2026-10-25). One source for both, never
     a month typed here (2026-10-27, ANL-1). */
  function leadsFrom() {
    var v = setting('analytics_from');
    return v >= 190001 ? String(Math.floor(v / 100)) + '-' + pad2(v % 100) : '';
  }
  /* A span before that month holds no lost leads, so leads and win rate
     are never judged against it. */
  function leadsComparable(pr) { var k = leadsFrom(); return !k || CK.day(pr.from).slice(0, 7) >= k; }

  // ---- Better or worse -------------------------------------------------------------
  /* A figure against the period before, `good` the way it should move ('up'
     or 'down'): Better or Worse once it moved by the Business setting
     `analytics_change_pct` (10%) and, for a count, by at least `min`; else
     Steady. Nothing to compare reads nothing. */
  function judge(now, before, good, min) { return S().judge(now, before, good, min); }
  function verdictHtml(v) {
    return v ? '<span class="anl-verdict is-' + v.tone + '">' + esc(v.word) + '</span>' : '';
  }
  /* Clients lost a quarter, as a share of those active at the period's
     start, and whether it passes the alert (`analytics_churn_pct`). */
  function churnOf(f, n) {
    if (!f.activeStart || !n || isDays()) return null;
    var q = f.churned.length / f.activeStart * 3 / n, alert = setting('analytics_churn_pct') / 100;
    return { rate: q, alert: alert, over: q > alert };
  }
  /* Where the last six full months are heading: the least squares slope
     over them, Rising or Falling once six months of it move the average by
     the change threshold and by one at least (a tenth of a client a month
     is no trend). */
  function direction(h, field, good) {
    var full = fullKeys(h).slice(-6);
    if (full.length < 6) return null;
    var ys = full.map(function (k) { return h.months[k][field] || 0; }), n = ys.length;
    var mx = (n - 1) / 2, my = mean(ys), num = 0, den = 0;
    ys.forEach(function (y, i) { num += (i - mx) * (y - my); den += (i - mx) * (i - mx); });
    var slope = den ? num / den : 0, thr = setting('analytics_change_pct') / 100;
    var moved = Math.abs(slope * (n - 1)), flat = !slope || moved < 1 || (my && moved / my < thr);
    var ok = good === 'up' ? slope > 0 : slope < 0;
    return { slope: slope, tone: flat ? 'off' : ok ? 'ok' : 'late', word: flat ? 'Steady' : slope > 0 ? 'Rising' : 'Falling',
      line: flat ? 'Steady across the last 6 full months' : (slope > 0 ? '+' : '−') + one(Math.abs(slope)) + ' per month across the last 6 full months' };
  }
  function directionHtml(list) {
    list = list.filter(function (x) { return x && x.d; });
    return list.length ? '<div class="anl-dirs">' + list.map(function (x) {
      return '<p class="anl-dir"><b>' + esc(x.label) + '</b>' + verdictHtml(x.d) + '<span>' + esc(x.d.line) + '</span></p>';
    }).join('') + '</div>' : '';
  }

  // ---- Who sees what -------------------------------------------------------------
  /* Each chart follows its own section's access (phase 3, 2026-11-13; the
     user: "Analytics follows each chart's section access"): a tab is drawn
     where any of its cards is readable, the trends at Full Access on their
     sections as before, the cards moved from the Dashboard's Team detail at
     theirs; only the AI analysis asks Analytics (`team.analytics`). */
  /* The rule is js/admin.js's one copy (`ADspaceAdmin.analyticsTab`), asked
     by the rail before this script is fetched (ON DEMAND, 2026-11-22). */
  function allowed() { return TABS.some(function (t) { return canTab(t[0]); }); }
  var TABS = [['sales', 'Sales'], ['clients', 'Clients'], ['ops', 'Operations'], ['cash', 'Cash flow']];
  function O() { return window.ADspaceOverview; }
  function trends(k) { return bridge.analyticsTab(k, 'trends'); }
  function moved(k) { return bridge.analyticsTab(k, 'moved'); }
  /* Cash flow (2026-12-01) reads Bukku's copy at Clients: Billing Full
     control, as Payments: neither a trend nor a moved card. */
  function canTab(k) { return k === 'cash' ? bridge.analyticsTab('cash') : trends(k) || moved(k); }
  function canAi() { return may('team.analytics', 'work') && trends('sales') && trends('clients'); }
  /* A group that sees its own clients alone reads its own figures: said
     once under the bar, so they are never taken for the company's. */
  function ownOnly() {
    var me = bridge.me && bridge.me();
    return Boolean(me && me.client_scope === 'own' && !me.is_admin && me.role !== 'admin');
  }

  // ---- The period ------------------------------------------------------------------
  /* The days first, as the Dashboard's (2026-11-19, the user: "can add,
     today, yesterday, last 7 days (excl today), last 14 days", for the
     Dashboard and Analytics both): their spans are the Dashboard's own
     (`ADspaceOverview.span`), one copy of each rule. */
  var PERIODS = [['today', 'Today'], ['yday', 'Yesterday'], ['d7', 'Last 7 days'], ['d14', 'Last 14 days'],
                 ['month', 'This month'], ['last', 'Last month'], ['quarter', 'This quarter'], ['lastq', 'Last quarter'],
                 ['6', 'Last 6 months'], ['12', 'Last 12 months'], ['24', 'Last 24 months'],
                 ['year', 'This year'], ['lastyear', 'Last year']];
  var DAYS = { today: 1, yday: 1, d7: 7, d14: 14 };
  /* The Dashboard's months and quarters too (2026-11-20, the user: "also
     add similar to analytics"): read from its spans, each on the one
     before it as the Dashboard reads it. */
  var SHORT = { today: 1, yday: 1, d7: 1, d14: 1, month: 1, last: 1, quarter: 1, lastq: 1 };
  function isShort(p) { return !!SHORT[p == null ? period : p]; }
  var period = '12', tab = 'sales';
  function isDays(p) { return !!DAYS[p == null ? period : p]; }
  function daySpan(p) { return window.ADspaceOverview.span(p); }
  /* A trend is read in months: under a period of days, the charts by month
     and the tiles' trends keep the last 12 months, while every figure reads
     the days. */
  function trendRange() { return rangeOf(isShort() ? '12' : period); }
  function monthStart(key) { return CK.start(key.slice(0, 7) + '-01'); }
  function rangeOf(p) {
    if (isShort(p)) { var d = daySpan(p).now; return { from: d.from, to: d.to, open: p === 'today' || p === 'month' || p === 'quarter', days: isDays(p) }; }
    var now = new Date(), t = CK.today();
    if (p === 'year') return { from: monthStart(t.slice(0, 4) + '-01'), to: now, open: true };
    if (p === 'lastyear') {
      var y = Number(t.slice(0, 4)) - 1;
      return { from: monthStart(y + '-01'), to: monthStart((y + 1) + '-01'), open: false };
    }
    var n = Number(p) || 12;
    return { from: monthStart(CK.addMonths(t, -(n - 1))), to: now, open: true };
  }
  /* The period before: the same months a span earlier (Last year the year
     before it, This year the same days of last year). */
  function prevOf(p) {
    if (isShort(p)) { var d = daySpan(p).prev; return { from: d.from, to: d.to, days: isDays(p) }; }
    var r = rangeOf(p), n = p === 'year' || p === 'lastyear' ? 12 : Number(p) || 12;
    /* The span before ends at the same moment of its own month: a period
       running to now is read against one running to now's day n months
       back, never against whole months (2026-10-25, review 2). */
    return { from: monthStart(CK.addMonths(CK.day(r.from), -n)), to: new Date(shiftMonths(r.to, -n)) };
  }
  /* A moment n months earlier or later, on the same day and time in
     Malaysia (the last day of a shorter month where the day is not held). */
  function shiftMonths(d, n) {
    var day = CK.day(d), key = CK.addMonths(day.slice(0, 7), n);
    var last = Number(CK.addDays(CK.addMonths(key, 1) + '-01', -1).slice(8, 10));
    var p = CK.parts(d);
    return CK.at(key + '-' + pad2(Math.min(p.d, last)), pad2(p.h) + ':' + pad2(p.mi)).getTime();
  }
  /* How many months a range covers, its last one counted as the share of
     it that has passed, so a month is read the same in both spans. */
  function monthsIn(r) {
    if (r.days) return (r.to.getTime() - r.from.getTime()) / (30.4375 * 864e5);
    var ks = keysOf(r), last = ks[ks.length - 1];
    var a = monthStart(last).getTime(), b = monthStart(CK.addMonths(last, 1)).getTime();
    return ks.length - 1 + Math.max(0, Math.min(1, (r.to.getTime() - a) / (b - a)));
  }
  function prevWord(p) {
    if (isShort(p)) return daySpan(p).prevName;
    if (p === 'year') return 'the same months last year';
    if (p === 'lastyear') return 'the year before';
    return 'the ' + (Number(p) || 12) + ' months before';
  }
  // The months a range covers, oldest first: 'YYYY-MM'.
  function keysOf(r) {
    var out = [], k = CK.day(r.from).slice(0, 7), end = CK.day(new Date(r.to.getTime() - 1)).slice(0, 7);
    while (k <= end) { out.push(k); k = CK.addMonths(k, 1); }
    return out;
  }
  function monWord(key) { return CK.MON[Number(key.slice(5, 7)) - 1]; }
  function monthLong(key) { return CK.MON[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4); }
  function dayWord(d) { var x = CK.parts(d); return x.d + ' ' + CK.MON[x.mo] + ' ' + x.y; }
  function spanWord(r) {
    if (r.days) {
      var a = CK.parts(r.from), b = CK.parts(r.to.getTime() - 1);
      if (a.d === b.d && a.mo === b.mo && a.y === b.y) return dayWord(r.from);
      if (a.mo === b.mo && a.y === b.y) return a.d + ' to ' + b.d + ' ' + CK.MON[a.mo] + ' ' + a.y;
      return a.d + ' ' + CK.MON[a.mo] + (a.y === b.y ? '' : ' ' + a.y) + ' to ' + dayWord(r.to.getTime() - 1);
    }
    var ks = keysOf(r), a = ks[0], b = ks[ks.length - 1];
    return a === b ? monWord(a) + ' ' + a.slice(0, 4) : monWord(a) + ' ' + a.slice(0, 4) + ' to ' + monWord(b) + ' ' + b.slice(0, 4);
  }

  // ---- Reads, once a visit -----------------------------------------------------------
  var memo = {};
  function once(k, f) { return memo[k] || (memo[k] = f().catch(function (e) { delete memo[k]; throw e; })); }
  function rows(r) {
    if (!r || r.error) throw new Error((r && r.error && r.error.message) || '');
    return r.data;
  }
  function clients() {
    return once('clients', function () {
      return API.readPages(function () {
        /* The Dashboard's own columns too, so the Operations and Sales cards
           it draws here read this list, never every client again (audit 2026-11-15). */
        return db.from('clients').select('id, name, slug, client_code, stage, stage_reason, stage_log, stage_since, created_at, source, owner, sales_by, market, industry, bill_sgd, ' +
          'restricted_platform, restricted_since, restricted_note, stage_next, stage_next_on, stage_next_reason').eq('is_test', false).order('id');
      }).then(rows).then(function (l) { return l || []; });
    });
  }

  // ---- Sums by month ---------------------------------------------------------------------
  function firstAt(c) { var m = S().movesOf(c)[0]; return m ? m.at : c.created_at; }
  /* The month the oldest client's history begins, and every month from it to
     now with what happened in it (`ADspaceSales.figures`, one read). */
  function history(cl) {
    var start = null;
    cl.forEach(function (c) { var a = firstAt(c); if (a && (!start || a < start)) start = a; });
    if (!start) return { start: null, months: {}, keys: [] };
    var key0 = CK.day(start).slice(0, 7);
    var f = S().figures(cl, null, { from: monthStart(key0), to: new Date() });
    var out = {}, keys = [], k = key0;
    f.months.forEach(function (m) {
      out[k] = { newLeads: m.newLeads, won: m.won, churned: m.churned, active: m.active };
      keys.push(k); k = CK.addMonths(k, 1);
    });
    return { start: key0, months: out, keys: keys };
  }
  /* The month the history counts from (Business setting `analytics_from`,
     YYYYMM): the later of it and the oldest client's first move. */
  function countsFrom(h) {
    var M = window.ADspaceMoney, v = M && M.setting ? Number(M.setting('analytics_from')) : 0;
    var set = v >= 190001 ? String(Math.floor(v / 100)) + '-' + pad2(v % 100) : '';
    return h.start && h.start > set ? h.start : (set || h.start);
  }
  /* Full months held: every month from the one it counts from to the last
     before this one. */
  function fullKeys(h) {
    var cur = CK.today().slice(0, 7), from = countsFrom(h) || '';
    return h.keys.filter(function (k) { return k < cur && k >= from; });
  }

  // ---- The forecast ------------------------------------------------------------------------
  function mean(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0; }
  function sd(a) { var m = mean(a); return a.length > 1 ? Math.sqrt(mean(a.map(function (x) { return (x - m) * (x - m); }))) : 0; }
  /* Each calendar month's usual share of the year: its average over the full
     months held against the average of them all; only from 24 months. */
  function seasonOf(h, field) {
    var full = fullKeys(h);
    if (full.length < 24) return null;
    var all = mean(full.map(function (k) { return h.months[k][field]; }));
    var by = [];
    for (var m = 0; m < 12; m++) {
      var v = full.filter(function (k) { return Number(k.slice(5, 7)) - 1 === m; }).map(function (k) { return h.months[k][field]; });
      by.push({ m: m, avg: mean(v), idx: all ? Math.max(.5, Math.min(2, mean(v) / all)) : 1 });
    }
    return { all: all, by: by };
  }
  function forecast(h, field, n) {
    var full = fullKeys(h);
    if (full.length < 12) return null;
    var vals = full.map(function (k) { return h.months[k][field]; });
    var base = mean(vals.slice(-6)), spread = sd(vals.slice(-12)), season = seasonOf(h, field);
    /* From this month, still running, to n months after it. */
    var out = [], k = CK.addMonths(CK.today().slice(0, 7), -1);
    for (var i = 0; i <= n; i++) {
      k = CK.addMonths(k, 1);
      var idx = season ? season.by[Number(k.slice(5, 7)) - 1].idx : 1;
      var v = base * idx;
      out.push({ key: k, value: v, low: Math.max(0, v - spread), high: v + spread });
    }
    return out;
  }

  // ---- Pieces of a page ----------------------------------------------------------------------
  function fail(host, what, e, again) {
    UI.failLine(host, what, (e && e.message) || '', again);
  }
  function tiles(box, list, more) {
    var wrap = document.createElement('div');
    wrap.className = 'ovw-groups is-one anl-tiles';
    wrap.innerHTML = '<section class="ovw-group"><div class="ovw-kpis"></div></section>';
    box.appendChild(wrap);
    var grid = wrap.querySelector('.ovw-kpis');
    list.forEach(function (t) {
      var el = document.createElement('article');
      el.className = 'chartcard ovw-kpi';
      el.setAttribute('data-tile', t.key);
      el.innerHTML = '<span class="ovw-kpi-label"></span><b class="ovw-kpi-fig"></b><span class="ovw-kpi-sub"></span><span class="ovw-kpi-trend"></span>';
      el.querySelector('.ovw-kpi-label').textContent = t.label;
      el.querySelector('.ovw-kpi-fig').textContent = t.fig;
      el.querySelector('.ovw-kpi-sub').innerHTML = verdictHtml(t.verdict) + esc(t.sub || '');
      /* A month's trend under a figure of days would read as theirs. */
      if (t.spark && t.spark.length > 1 && !isShort()) el.querySelector('.ovw-kpi-trend').innerHTML = CH.spark(t.spark);
      grid.appendChild(el);
    });
    /* The Dashboard's own tile joins the row (Contracted, not yet invoiced, Invoiced per month under it). */
    if (more) more(grid);
    var n = grid.children.length;
    if (!n) { wrap.remove(); return; }
    if (n < 4) grid.classList.add('is-n' + n);
  }
  function row(box, lead) {
    var grid = document.createElement('div');
    grid.className = lead ? 'chartgrid anl-lead' : 'chartgrid ovw-grid anl-row';
    box.appendChild(grid);
    return grid;
  }
  function cardhead(title, aside) {
    return '<div class="ovw-cardhead"><h3>' + esc(title) + '</h3>' + (aside ? '<span class="anl-aside">' + esc(aside) + '</span>' : '') + '</div>';
  }
  /* A chart drawn in a card of its own, its title and an aside at its head. */
  function chart(grid, key, title, spec, aside, after) {
    var holder = document.createElement('div');
    spec.title = title;
    CH.draw(holder, spec);
    var el = holder.firstElementChild;
    el.classList.add('ovw-card');
    el.setAttribute('data-card', key);
    var h = el.querySelector('.chart-title');
    if (h) {
      var tmp = document.createElement('div');
      tmp.innerHTML = cardhead(title, aside);
      h.replaceWith(tmp.firstChild);
    }
    if (after) {
      var note = document.createElement('p');
      note.className = 'anl-note';
      note.textContent = after;
      var data = el.querySelector('.chart-data');
      if (data) el.insertBefore(note, data); else el.appendChild(note);
    }
    grid.appendChild(el);
    return el;
  }
  function card(grid, key, title, aside, html) {
    var el = document.createElement('section');
    el.className = 'chartcard ovw-card';
    el.setAttribute('data-card', key);
    el.innerHTML = cardhead(title, aside) + '<div class="ovw-body">' + html + '</div>';
    grid.appendChild(el);
    return el;
  }
  /* Each tab by when it is acted on (2026-11-22, the user approving the
     Analytics review): Act now, then This week, then Monthly review and
     Reference as folds, shut until opened and kept so in this browser. A
     band with nothing drawn in it leaves. */
  var CHEV = window.ADspaceIcons.glyph('chevron', 'anl-fold-chev');
  function foldKey(k) { return 'adspace-anl-fold:' + tab + ':' + k; }
  function bands(page) {
    var band = function (k, title) {
      var el = document.createElement('section');
      el.className = 'anl-band';
      el.setAttribute('data-band', k);
      el.innerHTML = '<h3 class="ovw-group-h">' + esc(title) + '</h3>';
      page.appendChild(el);
      return el;
    };
    var fold = function (k, title) {
      var el = document.createElement('details');
      el.className = 'anl-fold';
      el.setAttribute('data-band', k);
      el.innerHTML = '<summary class="anl-fold-head"><span class="anl-fold-t">' + esc(title) + '</span><span class="anl-fold-sum"></span>' +
        '<span class="anl-fold-rule" aria-hidden="true"></span>' + CHEV + '</summary><div class="anl-fold-body"></div>';
      try { el.open = localStorage.getItem(foldKey(k)) === '1'; } catch (e) { /* shut */ }
      el.addEventListener('toggle', function () {
        try { if (el.open) localStorage.setItem(foldKey(k), '1'); else localStorage.removeItem(foldKey(k)); } catch (e) { /* not kept */ }
      });
      page.appendChild(el);
      return el.querySelector('.anl-fold-body');
    };
    return { now: band('now', 'Act now'), week: band('week', 'This week'), month: fold('month', 'Monthly review'), ref: fold('ref', 'Reference') };
  }
  /* A fold's line names what it holds, the AI analysis's headline first
     where one is written. */
  function foldSum(fold) {
    var sum = fold.querySelector('.anl-fold-sum');
    if (!sum) return;
    var head = fold.getAttribute('data-headline');
    var titles = Array.prototype.map.call(fold.querySelectorAll('.anl-fold-body .ovw-cardhead h3'), function (h) { return h.textContent.trim(); })
      .filter(function (t) { return t && t !== 'AI analysis'; });
    sum.textContent = head ? 'AI analysis: ' + head : titles.join(' · ');
  }
  function tidy(page) {
    Array.prototype.forEach.call(page.querySelectorAll('.anl-band'), function (b) {
      if (b.children.length < 2) b.remove();
    });
    Array.prototype.forEach.call(page.querySelectorAll('.anl-fold'), function (f) {
      if (!f.querySelector('.anl-fold-body').children.length) f.remove(); else foldSum(f);
    });
  }

  function changeWord(now, before, digits) {
    var d = now - before;
    if (!d) return 'Unchanged from ' + prevWord(period);
    var f = digits ? one(Math.abs(d)) : plain(Math.abs(d));
    return (d > 0 ? '+' : '−') + f + ' on ' + prevWord(period);
  }

  // ---- Sales ---------------------------------------------------------------------------------
  function leadsLost(f) {
    var out = {};
    f.lost.forEach(function (c) {
      /* A lead not proceeding goes to Paused or Past (2026-11-15). */
      var mv = S().movesOf(c).filter(function (m) { return m.to === 'past' || m.to === 'paused'; });
      var k = (mv.length ? mv[mv.length - 1].reason : '') || '';
      out[k] = (out[k] || 0) + 1;
    });
    return out;
  }
  function everActive(c) { return S().movesOf(c).some(function (m) { return m.to === 'active'; }); }
  function winRate(f) { var d = f.won.length + f.lost.length; return d ? { rate: f.won.length / d, won: f.won.length, decided: d } : null; }

  function sales(B, cl, K) {
    var r = rangeOf(period), pr = prevOf(period);
    var f = S().figures(cl, null, r), fp = S().figures(cl, null, pr);
    var tr = trendRange(), h = history(cl), keys = keysOf(tr), days = isDays();
    var per = function (k, fld) { return (h.months[k] || {})[fld] || 0; };
    var n = monthsIn(r), np = monthsIn(pr);
    /* Over days a figure is the count itself, never a month's rate. */
    var lead = days ? f.newLeads.length : f.newLeads.length / n, leadP = days ? fp.newLeads.length : fp.newLeads.length / np;
    var wr = winRate(f), wrP = winRate(fp);
    var ch = churnOf(f, n), cmp = leadsComparable(pr);
    if (!cmp) {
      var note = document.createElement('p');
      note.className = 'anl-own anl-from';
      note.textContent = 'Leads are counted from ' + monthLong(leadsFrom()) + '.';
      B.now.parentNode.insertBefore(note, B.now);
    }
    /* Act now: the four figures, then What changed beside Pipeline now. */
    tiles(B.now, [
      { key: 'leads', label: days ? 'New leads' : 'New leads per month', fig: days ? plain(lead) : one(lead), sub: cmp ? changeWord(lead, leadP, !days) : '',
        verdict: cmp ? judge(f.newLeads.length, fp.newLeads.length, 'up', 2) : null,
        spark: keys.map(function (k) { return per(k, 'newLeads'); }) },
      { key: 'win', label: 'Win rate', fig: wr ? pct(wr.rate) : '—',
        verdict: cmp && wr && wrP && wr.decided >= 3 && wrP.decided >= 3 ? judge(wr.rate, wrP.rate, 'up') : null,
        sub: wr ? wr.won + ' of ' + wr.decided + ' leads decided' + (cmp && wrP ? ' · ' + pct(wrP.rate) + ' before' : '') : 'No lead decided in the period' },
      lostTile(f, fp, ch, keys, per, cl)
    ], K ? function (grid) { K.tile(grid, 'value'); } : null);
    var g1 = row(B.now, true);
    insights(g1, clientChanges(f, fp, n).filter(function (x) { return x.verdict && x.verdict.tone === 'late'; }).concat(salesChanges(f, fp, h, cmp)));
    if (K) K.card(g1, 'pipeline');

    /* Monthly review: the trend with how long a sale takes, then where
       leads come from beside why they were lost. */
    var tc = trendCard(row(B.month), h, keys, tr);
    var med = { label: 'Lead to client', d: { word: f.medianToWin == null ? '—' : 'Median ' + daysWord(f.medianToWin),
      verdict: f.won.length >= 3 && fp.won.length >= 3 ? judge(f.medianToWin, fp.medianToWin, 'down') : null,
      note: fp.medianToWin == null ? '' : daysWord(fp.medianToWin) + ' before' } };
    factLine(tc, med);
    var g3 = row(B.month);
    var src = Object.keys(f.bySource).map(function (k) {
      var list = f.bySource[k], won = list.filter(everActive).length;
      return { label: srcWord(k), value: list.length, won: won };
    }).sort(function (a, b) { return b.value - a.value || a.label.localeCompare(b.label); });
    chart(g3, 'sources', 'Where leads come from', {
      kind: 'bars', inline: true, empty: 'No new leads in the period.',
      rows: src.map(function (s) { return { label: s.label, value: s.value, note: s.won + ' won · ' + pct(s.won / s.value) }; }),
      table: { heads: ['Source', 'Leads', 'Won', 'Win rate'], rows: src.map(function (s) { return [s.label, plain(s.value), plain(s.won), pct(s.won / s.value)]; }) }
    }, spanWord(r));
    var lost = leadsLost(f);
    var lr = Object.keys(lost).map(function (k) { return { label: S().reasonWord(k), value: lost[k] }; })
      .sort(function (a, b) { return b.value - a.value; });
    chart(g3, 'lost', 'Why leads were lost', { kind: 'bars', inline: true, rows: lr, empty: 'No lead was lost in the period.' }, spanWord(r));
    return h;
  }
  /* The Dashboard's Sales cards in their bands; Reference ends on the
     busiest months once 24 full months are held, never a card waiting. */
  function salesCards(B, K, h) {
    if (K) {
      /* Each a row of its own: tables of different lengths side by side
         left a gap under the shorter (2026-11-22). */
      K.row(B.week, ['moves']);
      K.row(B.week, ['owners']);
      K.row(B.week, ['moved']);
      if (!h) K.row(B.month, ['sources']);
      /* Without the lead trends no row of tiles is drawn, so the value by
         client, which states the committed total, is read first. */
      K.row(h ? B.month : B.now, ['valueby']);
    }
    if (K) K.row(B.ref, ['funnel']);
    if (h && seasonOf(h, 'newLeads')) season(row(B.ref), h);
  }
  /* A fact read beside a chart's directions (Lead to client on the trend). */
  function factLine(el, x) {
    var dirs = el.querySelector('.anl-dirs');
    if (!dirs) {
      dirs = document.createElement('div');
      dirs.className = 'anl-dirs';
      var head = el.querySelector('.ovw-cardhead');
      if (head) head.after(dirs); else el.insertBefore(dirs, el.firstChild);
    }
    var p = document.createElement('p');
    p.className = 'anl-dir is-fact';
    p.innerHTML = '<b>' + esc(x.label) + '</b>' + verdictHtml(x.d.verdict) + '<span>' + esc([x.d.word, x.d.note].filter(Boolean).join(' · ')) + '</span>';
    dirs.appendChild(p);
  }

  /* Clients lost, judged on the period before and on the churn alert: churn
     above it reads Above alert whatever the count did. */
  /* A source reads as Settings names it (Referral, Walk-in), never its key. */
  function srcWord(k) { return window.ADspaceAdmin.sourceName('clients', k); }

  /* A move set ahead (CLIENT STAGE AHEAD, 2026-11-24) counts in the month
     it takes effect, once the database has made it; until then the tile
     says how many are set, from the soonest day. */
  function aheadOf(cl) {
    var list = (cl || []).filter(function (c) { return c.stage_next && c.stage_next_on && c.stage === 'active'; })
      .map(function (c) { return String(c.stage_next_on).slice(0, 10); }).sort();
    return list.length ? plain(list.length) + (list.length === 1 ? ' client' : ' clients') + ' scheduled to leave from ' + CK.date(list[0], { year: false }) : '';
  }
  function lostTile(f, fp, ch, keys, per, cl) {
    var ahead = aheadOf(cl);
    return { key: 'lost', label: 'Clients lost', fig: plain(f.churned.length),
      verdict: ch && ch.over ? { tone: 'late', word: 'Above alert' } : judge(f.churned.length, fp.churned.length, 'down', 2),
      sub: (ch ? 'Churn ' + pct(ch.rate) + ' per quarter (alert at ' + pct(ch.alert) + ') · ' : '') + plain(fp.churned.length) + ' before' + (ahead ? ' · ' + ahead : ''),
      spark: keys.map(function (k) { return per(k, 'churned'); }) };
  }

  function trendCard(grid, h, keys, r) {
    var fl = r.open ? forecast(h, 'newLeads', 3) : null, fw = fl ? forecast(h, 'won', 3) : null;
    var cats = keys.map(function (k) {
      var m = h.months[k] || {};
      return { label: monWord(k), long: monthLong(k), values: [m.newLeads || 0, m.won || 0, null, null] };
    });
    var series = [{ label: 'New leads' }, { label: 'New clients', tone: 'mute' }];
    var band = null, note = '', aside = '';
    if (fl) {
      /* The line of what happened ends at the last full month; the month
         still running is the forecast's first point, its count so far in
         its name, so a part month never reads as a fall (review 8). */
      var r1 = function (v) { return Math.round(v * 10) / 10; };
      var lastFull = cats[cats.length - 2], now = cats[cats.length - 1];
      band = cats.map(function () { return null; });
      if (lastFull) {
        lastFull.values[2] = lastFull.values[0]; lastFull.values[3] = lastFull.values[1];
        band[band.length - 2] = [lastFull.values[0], lastFull.values[0]];
      }
      now.long = now.long + ' (forecast; ' + plain(now.values[0]) + ' so far)';
      now.values = [null, null, r1(fl[0].value), r1(fw[0].value)];
      band[band.length - 1] = [r1(fl[0].low), r1(fl[0].high)];
      fl.slice(1).forEach(function (x, i) {
        cats.push({ label: monWord(x.key), long: monthLong(x.key) + ' (forecast)', values: [null, null, r1(x.value), r1(fw[i + 1].value)] });
        band.push([r1(x.low), r1(x.high)]);
      });
      series.push({ label: 'Forecast: leads', dash: true }, { label: 'Forecast: new clients', tone: 'mute', dash: true });
      var ahead = fl.slice(1), wa = fw.slice(1), endK = ahead[ahead.length - 1].key;
      var lo = Math.round(Math.min.apply(null, ahead.map(function (x) { return x.low; })));
      var hi = Math.round(Math.max.apply(null, ahead.map(function (x) { return x.high; })));
      var wl = Math.round(Math.min.apply(null, wa.map(function (x) { return x.low; })));
      var wh = Math.round(Math.max.apply(null, wa.map(function (x) { return x.high; })));
      note = monWord(ahead[0].key) + ' to ' + monWord(endK) + ' expected: ' + lo + ' to ' + hi + ' leads a month, ' + wl + ' to ' + wh +
        ' new clients. From the average of the last 6 full months' + (seasonOf(h, 'newLeads') ? ' and each month\'s usual share of the year.' : '.');
      aside = 'Forecast to ' + monWord(endK) + ' ' + endK.slice(0, 4);
    }
    /* Until 12 full months are held no forecast is drawn and nothing is said
       of one (2026-11-22). */
    var el = chart(grid, 'trend', 'Leads and new clients by month', {
      kind: 'line', cats: cats, series: series, band: band, bandWord: band ? 'Likely range' : '', none: 'No figure'
    }, aside, note);
    el.classList.add('anl-trend');
    heading(el, [{ label: 'New leads', d: direction(h, 'newLeads', 'up') }, { label: 'New clients', d: direction(h, 'won', 'up') }]);
    return el;
  }
  /* Where a chart's figures are heading, under its title. */
  function heading(el, list) {
    var html = directionHtml(list);
    if (!html) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var head = el.querySelector('.ovw-cardhead');
    if (head) head.after(tmp.firstChild); else el.insertBefore(tmp.firstChild, el.firstChild);
  }

  /* What changed: rules over the figures, the worst and largest first, five
     at most. Each finding knows the way it should move (`good`) and says
     Better, Worse or Steady beside its figure; one that is only a fact
     (the busiest month) says neither. */
  function salesChanges(f, fp, h, cmp) {
    var out = [];
    var a = f.newLeads.length, b = fp.newLeads.length;
    if (cmp !== false && Math.max(a, b) >= 3 && b && Math.abs(a - b) / b >= .2) {
      out.push({ w: Math.abs(a - b) / b, dir: a > b ? 'up' : 'down', verdict: judge(a, b, 'up', 2), title: 'New leads',
        sub: a + ' in the period, against ' + b + ' in ' + prevWord(period), value: (a > b ? '+' : '−') + Math.round(Math.abs(a - b) / b * 100) + '%' });
    }
    var srcs = {};
    Object.keys(f.bySource).forEach(function (k) { srcs[k] = 1; });
    Object.keys(fp.bySource).forEach(function (k) { srcs[k] = 1; });
    Object.keys(srcs).forEach(function (k) {
      var x = (f.bySource[k] || []).length, y = (fp.bySource[k] || []).length;
      /* An unrecorded source, or one holding every lead, only repeats New
         leads (2026-10-27, ANL-2). */
      if (cmp === false || !k || k === 'Not recorded' || (x === a && y === b)) return;
      if (Math.max(x, y) < 3 || Math.abs(x - y) < 2) return;
      var ch = y ? (x - y) / y : 1;
      if (Math.abs(ch) < .5) return;
      out.push({ w: Math.abs(ch) * .9, dir: x > y ? 'up' : 'down', verdict: judge(x, y, 'up', 2),
        title: x || !y ? 'Leads from ' + k : 'Leads from ' + k + ' stopped',
        sub: x + ' in the period, against ' + y + ' in ' + prevWord(period), value: y ? (x > y ? '+' : '−') + Math.round(Math.abs(ch) * 100) + '%' : 'New' });
    });
    var wr = winRate(f), wp = winRate(fp);
    if (cmp !== false && wr && wp && wr.decided >= 3 && wp.decided >= 3 && Math.abs(wr.rate - wp.rate) >= .1) {
      out.push({ w: Math.abs(wr.rate - wp.rate) * 2, dir: wr.rate > wp.rate ? 'up' : 'down', verdict: judge(wr.rate, wp.rate, 'up'), title: 'Win rate',
        sub: wr.won + ' of ' + wr.decided + ' decided, against ' + wp.won + ' of ' + wp.decided, value: pct(wr.rate) });
    }
    if (f.medianToWin != null && fp.medianToWin != null && f.won.length >= 3 && fp.won.length >= 3 && fp.medianToWin &&
        Math.abs(f.medianToWin - fp.medianToWin) / fp.medianToWin >= .2) {
      out.push({ w: Math.abs(f.medianToWin - fp.medianToWin) / fp.medianToWin * .8, dir: f.medianToWin < fp.medianToWin ? 'down' : 'up',
        verdict: judge(f.medianToWin, fp.medianToWin, 'down'),
        title: 'Days from lead to client', sub: 'Median ' + daysWord(f.medianToWin) + ', against ' + daysWord(fp.medianToWin), value: daysWord(f.medianToWin) });
    }
    var lost = leadsLost(f), nl = f.lost.length;
    if (nl >= 3) {
      var top = Object.keys(lost).sort(function (x, y) { return lost[y] - lost[x]; })[0];
      if (lost[top] / nl >= .4) out.push({ w: lost[top] / nl * .7, dir: '', title: 'Leads lost on ' + S().reasonWord(top).toLowerCase(),
        sub: lost[top] + ' of ' + nl + ' lost leads', value: pct(lost[top] / nl) });
    }
    var se = seasonOf(h, 'newLeads');
    if (se && se.all) {
      var peak = se.by.slice().sort(function (x, y) { return y.avg - x.avg; })[0];
      if (peak.avg / se.all >= 1.2) out.push({ w: .3, dir: '', title: CK.LONG[peak.m] + ' is the busiest month for leads',
        sub: one(peak.avg) + ' a month on average, against ' + one(se.all) + ' across the year', value: CK.MON[peak.m] });
    }
    return out;
  }
  /* What changed among clients: churn over its alert first, more leaving
     than joining, clients joined and lost on the period before, and an
     industry most of those who left came from. */
  function clientChanges(f, fp, n) {
    var out = [], ch = churnOf(f, n), won = f.won.length, left = f.churned.length;
    if (ch && ch.over) out.push({ w: 3, dir: 'up', verdict: { tone: 'late', word: 'Above alert' }, title: 'Churn above the alert',
      sub: left + ' of ' + f.activeStart + ' active clients left; the alert is ' + pct(ch.alert) + ' a quarter', value: pct(ch.rate) + ' a quarter' });
    if (left > won && left >= 2) out.push({ w: 2.5, dir: 'down', verdict: { tone: 'late', word: 'Worse' }, title: 'More clients left than joined',
      sub: won + ' joined, ' + left + ' left', value: '−' + (left - won) + ' net' });
    var vl = judge(left, fp.churned.length, 'down', 2);
    if (vl && vl.word !== 'Steady') out.push({ w: 1.5, dir: left > fp.churned.length ? 'up' : 'down', verdict: vl, title: 'Clients lost',
      sub: left + ' in the period, against ' + fp.churned.length + ' in ' + prevWord(period), value: plain(left) });
    var vw = judge(won, fp.won.length, 'up', 2);
    if (vw && vw.word !== 'Steady') out.push({ w: 1.2, dir: won > fp.won.length ? 'up' : 'down', verdict: vw, title: 'Clients joined',
      sub: won + ' in the period, against ' + fp.won.length + ' in ' + prevWord(period), value: plain(won) });
    if (left >= 3) {
      var by = {};
      f.churned.forEach(function (c) { var k = c.industry || 'Not recorded'; by[k] = (by[k] || 0) + 1; });
      var top = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; })[0];
      if (top !== 'Not recorded' && by[top] >= 2 && by[top] / left >= .4) out.push({ w: 1.4, dir: '', verdict: { tone: 'late', word: 'Worse' },
        title: 'Clients lost in ' + top, sub: by[top] + ' of ' + left + ' clients who left', value: pct(by[top] / left) });
    }
    return out;
  }
  var ARROW = { up: '↑', down: '↓', '': '·' };
  function insights(grid, out) {
    out.sort(function (x, y) { return y.w - x.w; });
    var html = out.length ? '<div class="anl-ins">' + out.slice(0, 5).map(function (x) {
      var t = x.verdict ? x.verdict.tone : '';
      return '<div class="anl-ins-row"><span class="anl-ins-dir' + (t ? ' is-' + t : '') + '" aria-hidden="true">' + ARROW[x.dir] + '</span>' +
        '<span class="anl-ins-what"><b>' + esc(x.title) + '</b><small>' + esc(x.sub) + '</small></span>' +
        '<span class="anl-ins-val">' + esc(x.value) + verdictHtml(x.verdict) + '</span></div>';
    }).join('') + '</div>' : '<div class="softpanel"><div class="emptyline"><b>No change large enough to show.</b></div></div>';
    card(grid, 'changed', 'What changed', 'On ' + prevWord(period), html).classList.add('anl-changed');
  }

  /* Each calendar month's average new leads, from 24 full months; until
     then the card is left out (2026-11-22). */
  function season(grid, h) {
    var se = seasonOf(h, 'newLeads');
    if (!se) return;
    var sorted = se.by.map(function (x) { return x.avg; }).slice().sort(function (a, b) { return a - b; });
    var level = function (v) {
      if (v === sorted[11]) return 4;
      var q = sorted.indexOf(v) / 11;
      return q >= .75 ? 3 : q >= .5 ? 2 : q >= .25 ? 1 : 0;
    };
    var ranked = se.by.slice().sort(function (x, y) { return y.avg - x.avg; });
    var quiet = se.by.slice().sort(function (x, y) { return x.avg - y.avg; });
    var html = '<div class="anl-season">' + se.by.map(function (x) {
      return '<div class="anl-mon l' + level(x.avg) + '"><span>' + CK.MON[x.m] + '</span><b>' + one(x.avg) + '</b></div>';
    }).join('') + '</div><p class="anl-note">Busiest: ' + CK.LONG[ranked[0].m] + ', then ' + CK.LONG[ranked[1].m] + ' and ' + CK.LONG[ranked[2].m] +
      '. Quietest: ' + CK.LONG[quiet[0].m] + ' and ' + CK.LONG[quiet[1].m] + '.</p>';
    var full0 = fullKeys(h);
    card(grid, 'season', 'Busiest months for new leads', 'Average per month, ' + monthLong(full0[0]) + ' to ' + monthLong(full0[full0.length - 1]), html);
  }

  // ---- Clients ----------------------------------------------------------------------------------
  function sinceActive(c) {
    var m = S().movesOf(c).filter(function (x) { return x.to === 'active'; })[0];
    return m ? Math.max(0, CK.between(CK.day(m.at), CK.today())) : null;
  }
  function groupCount(list, f) {
    var out = {};
    list.forEach(function (c) { var k = f(c) || 'Not recorded'; out[k] = (out[k] || 0) + 1; });
    return Object.keys(out).map(function (k) { return { label: k, value: out[k] }; })
      .sort(function (a, b) { return b.value - a.value || a.label.localeCompare(b.label); });
  }
  var MARKET = { MY: 'Malaysia', SG: 'Singapore' };
  function clientsTab(B, cl) {
    var r = rangeOf(period), pr = prevOf(period);
    var f = S().figures(cl, null, r), fp = S().figures(cl, null, pr);
    var tr = trendRange(), h = history(cl), keys = keysOf(tr);
    var per = function (k, fld) { return (h.months[k] || {})[fld] || 0; };
    var ten = f.activeEndList.map(sinceActive).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    var med = ten.length ? ten[Math.floor((ten.length - 1) / 2)] : null;
    var n = monthsIn(r), ch = churnOf(f, n);
    var lt = lostTile(f, fp, ch, keys, per, cl);
    lt.key = 'left'; lt.label = 'Clients left';
    /* Act now: the four figures, then the trend beside What changed. */
    tiles(B.now, [
      { key: 'active', label: 'Active clients', fig: plain(f.activeEnd), sub: plain(f.activeStart) + ' at the start of ' + (r.days ? dayWord(r.from) : monthLong(keysOf(r)[0])),
        verdict: judge(f.activeEnd, f.activeStart, 'up', 2),
        spark: keys.map(function (k) { return per(k, 'active'); }) },
      { key: 'joined', label: 'Clients joined', fig: plain(f.won.length), sub: plain(fp.won.length) + ' in ' + prevWord(period),
        verdict: judge(f.won.length, fp.won.length, 'up', 2),
        spark: keys.map(function (k) { return per(k, 'won'); }) },
      lt,
      { key: 'tenure', label: 'Time as a client', fig: med == null ? '—' : monthsWord(Math.round(med / 30.4)), sub: 'Median of active clients' }
    ]);
    var cur = CK.today().slice(0, 7);
    var g1 = row(B.now, true);
    var ac = chart(g1, 'active', 'Active clients by month', {
      kind: 'columns', labels: true,
      cats: keys.map(function (k) { return { label: monWord(k), long: monthLong(k), values: [per(k, 'active')], tone: k === cur ? 'mute' : '' }; }),
      series: [{ label: 'Active clients' }]
    }, spanWord(tr));
    heading(ac, [{ label: 'Active clients', d: direction(h, 'active', 'up') }]);
    insights(g1, clientChanges(f, fp, n));
    /* This week: client feedback by Person in charge (2026-11-24, CLIENT
       FEEDBACK), each asked of its own clients on the period; the account
       manager's own score only where `feedback_figures` answers it (the
       colleague, the group they report to, Clients Full Access). */
    if (may('clients', 'manage')) fbCard(row(B.week), r);
    /* Monthly review: joined and left beside why clients paused or left;
       Reference: the active clients by industry, market and length of stay. */
    var g0 = row(B.month);
    var fl = chart(g0, 'flow', 'Clients joined and left', {
      kind: 'line', cats: keys.map(function (k) { return { label: monWord(k), long: monthLong(k), values: [per(k, 'won'), per(k, 'churned')] }; }),
      series: [{ label: 'Joined' }, { label: 'Left', tone: 'mute' }]
    }, spanWord(tr));
    heading(fl, [{ label: 'Joined', d: direction(h, 'won', 'up') }, { label: 'Left', d: direction(h, 'churned', 'down') }]);
    var why = Object.keys(f.reasons).map(function (k) {
      var x = f.reasons[k];
      return { label: S().reasonWord(k), value: x.paused.length + x.past.length, note: [x.past.length ? x.past.length + ' left' : '', x.paused.length ? x.paused.length + ' paused' : ''].filter(Boolean).join(' · ') };
    }).sort(function (a, b) { return b.value - a.value; });
    chart(g0, 'why', 'Reasons clients paused or left', { kind: 'bars', inline: true, rows: why, empty: 'No client paused or left in the period.' }, spanWord(r));
    var g2 = row(B.ref);
    chart(g2, 'industry', 'Active clients by industry', { kind: 'bars', inline: true, rows: groupCount(f.activeEndList, function (c) { return c.industry; }), empty: 'No active clients.' }, 'Now');
    chart(g2, 'market', 'Active clients by market', { kind: 'bars', inline: true,
      rows: groupCount(f.activeEndList, function (c) { var m = String(c.market || '').toUpperCase(); return MARKET[m] || m; }), empty: 'No active clients.' }, 'Now');
    var BANDS = [['Under 3 months', 0, 91], ['3 to 6 months', 91, 183], ['6 to 12 months', 183, 365], ['1 to 2 years', 365, 730], ['Over 2 years', 730, 1e9]];
    chart(row(B.ref), 'stay', 'Active clients by length of stay', { kind: 'bars', inline: true, empty: 'No active clients.',
      rows: BANDS.map(function (b) { return { label: b[0], value: ten.filter(function (d) { return d >= b[1] && d < b[2]; }).length }; }) }, 'Now');
  }
  function fbCard(grid, r) {
    var el = card(grid, 'feedback', 'Client feedback by person in charge', spanWord(r), '<span class="skel skel-w"></span>');
    var body = el.querySelector('.ovw-body');
    var dash = '<span class="mute">\u2014</span>';
    var num = function (v, f) { return v == null ? dash : esc(f(Number(v))); };
    var run = function () {
      db.rpc('feedback_figures', { p_from: CK.day(r.from), p_to: CK.day(new Date(r.to.getTime() - 1)) }).then(function (x) {
        if (x.error) throw new Error(x.error.message);
        var d = x.data || {};
        if (d.error) throw new Error(d.error === 'denied' ? 'You do not have permission to read client feedback. Please ask an admin.' : 'The feedback figures could not be loaded. Refresh the page.');
        var ppl = (d.people || []).filter(function (p) { return p.requested || p.answered; });
        if (!ppl.length) { UI.emptyLine(body, 'No requests.'); return; }
        body.innerHTML = '<div class="chart-tblwrap"><table class="chart-tbl ovw-tbl anl-fb"><thead><tr><th scope="col">Person in charge</th>' +
          '<th scope="col" class="is-end">Requested</th><th scope="col" class="is-end">Answered</th><th scope="col" class="is-end">Service rating</th>' +
          '<th scope="col" class="is-end">Net Promoter Score</th><th scope="col" class="is-end">Account manager score</th></tr></thead><tbody>' +
          ppl.map(function (p) {
            return '<tr><th scope="row">' + esc(p.name || 'Former colleague') + '</th><td class="is-end">' + (Number(p.requested) || 0) +
              '</td><td class="is-end">' + (Number(p.answered) || 0) + '</td><td class="is-end">' + num(p.rating, function (v) { return v.toFixed(1); }) +
              '</td><td class="is-end">' + num(p.nps, function (v) { return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v); }) +
              '</td><td class="is-end">' + num(p.manager_score, function (v) { return v.toFixed(1) + ' of ' + (Number(p.manager_max) || 5); }) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }).catch(function (e) { UI.failLine(body, 'Client feedback', (e && e.message) || '', run); });
    };
    run();
  }
  /* Operations, all of it the Dashboard's cards: Where work waits and the
     month's reports to act on now, then on time by person, then the months. */
  function opsCards(B, K) {
    K.row(B.now, ['waits']);
    K.row(B.now, ['reports', 'bookings']);
    K.row(B.week, ['ontimeby']);
    K.row(B.month, ['ontime', 'tlmonth']);
    K.row(B.month, ['tlkind']);
  }

  // ---- The AI analysis ------------------------------------------------------------------------
  /* Write with AI (2026-10-25, the user: "could u use AI to do analytics
     deep analysis and reporting"): the figures worked out here for the
     period on show, both tabs' alike, go to `analytics-read`, which answers
     a health read, the risks, what works, the forecast's credibility and
     the actions, kept as the next version. One card above each tab, the
     latest version read first; Versions, Download and Delete in its ⋯. */
  var AI = window.ADspaceConfirm && window.ADspaceConfirm.ai;
  var DOTS = window.ADspaceIcons.glyph('more');
  var HEALTH = { good: ['ok', 'Good'], mixed: ['wait', 'Mixed'], poor: ['late', 'Poor'] };
  var SEVERITY = { high: ['late', 'High risk'], medium: ['wait', 'Medium risk'], low: ['off', 'Low risk'] };
  var CREDIBLE = { credible: 'Credible', partly: 'Partly credible', not_credible: 'Not credible', not_drawn: 'Not shown' };
  var AI_SAID = {
    denied: 'You do not have access to Analytics. Please ask an admin.', 'ai-not-set-up': 'Write with AI is not set up yet. Please contact an admin.',
    'ai-key': 'Write with AI is not available at the moment. Please contact an admin.', 'ai-busy': 'The AI service is busy. Try again in a minute.',
    'ai-credit': 'Write with AI is not available at the moment. Please contact an admin.', 'ai-model': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-slow': 'The analysis took too long. Try again.', 'ai-incomplete': 'The analysis came back incomplete. Try again.',
    'ai-failed': 'The analysis could not be written. Try again.', 'needs-update': 'This feature is not available yet. Please contact an admin.',
    'bad-analysis': 'The analysis could not be saved. Try again.', 'not-found': 'This analysis no longer exists.'
  };
  function aiSaid(e, d) {
    var k = (d && d.error) || (e && e.message) || '';
    if (k === 'ai-limit') return d && d.limit === 0 ? 'Write with AI on Analytics is turned off for you. Please ask an admin to turn it on.'
      : window.ADspaceWords.line.aiLimit(d && d.limit != null ? d.limit : 0, ['analysis', 'analyses']);
    if (/function|schema cache|Failed to send/i.test(k)) return 'This feature is not available yet. Please contact an admin.';
    return AI_SAID[k] || 'The analysis could not be written. Try again.';
  }
  function reads() {
    return once('reads', function () {
      return db.rpc('analytics_reads_list').then(function (r) {
        if (r.error || (r.data && r.data.error)) throw new Error((r.error && r.error.message) || r.data.error);
        return (r.data && r.data.versions) || [];
      });
    });
  }
  var shown = null;
  /* The figures as they are sent: what the page shows for the period, the
     period before and the page's own verdicts, never a client's name. */
  function figuresOf(cl) {
    var r = rangeOf(period), pr = prevOf(period);
    var f = S().figures(cl, null, r), fp = S().figures(cl, null, pr);
    var h = history(cl), n = monthsIn(r), np = monthsIn(pr), ch = churnOf(f, n), chp = churnOf(fp, np);
    var wr = winRate(f), wp = winRate(fp);
    var w = function (v) { return v ? v.word : null; };
    var r1 = function (v) { return v == null ? null : Math.round(v * 10) / 10; };
    var pc = function (v) { return v == null ? null : Math.round(v * 1000) / 10; };
    /* The change in whole percent, so the analysis quotes it rather than
       working out its own. */
    var chg = function (a, b) { return b ? Math.round((a - b) / b * 100) : null; };
    var src = Object.keys(f.bySource).concat(Object.keys(fp.bySource)).filter(function (k, i, a) { return a.indexOf(k) === i; }).map(function (k) {
      var list = f.bySource[k] || [];
      return { source: k, leads: list.length, won: list.filter(everActive).length, leads_before: (fp.bySource[k] || []).length };
    });
    var lost = leadsLost(f);
    var why = Object.keys(f.reasons).map(function (k) { var x = f.reasons[k]; return { reason: S().reasonWord(k), left: x.past.length, paused: x.paused.length }; });
    var ten = f.activeEndList.map(sinceActive).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    var count = function (list, fn) { return groupCount(list, fn).map(function (x) { return { name: x.label, clients: x.value }; }); };
    var dir = function (field, good) { var d = direction(h, field, good); return d ? { heading: d.word, a_month: r1(d.slope) } : null; };
    var fl = trendRange().open ? forecast(h, 'newLeads', 3) : null, fw = fl ? forecast(h, 'won', 3) : null;
    var ahead = fl ? fl.slice(1) : [], wa = fw ? fw.slice(1) : [];
    var lo = function (a, k) { return Math.round(Math.min.apply(null, a.map(function (x) { return x[k]; }))); };
    var hi = function (a, k) { return Math.round(Math.max.apply(null, a.map(function (x) { return x[k]; }))); };
    return {
      period: spanWord(r), compared_with: spanWord(pr), leads_complete_from: leadsFrom() ? monthLong(leadsFrom()) : null,
      counted_from: countsFrom(h) ? monthLong(countsFrom(h)) : null, full_months_held: fullKeys(h).length,
      thresholds: { change_pct: setting('analytics_change_pct'), churn_alert_pct_a_quarter: setting('analytics_churn_pct') },
      sales: {
        new_leads: { now: f.newLeads.length, before: fp.newLeads.length, change_pct: chg(f.newLeads.length, fp.newLeads.length), a_month_now: r1(f.newLeads.length / n), a_month_before: r1(fp.newLeads.length / np),
          verdict: w(judge(f.newLeads.length, fp.newLeads.length, 'up', 2)) },
        win_rate_pct: { now: wr ? pc(wr.rate) : null, before: wp ? pc(wp.rate) : null, won: wr ? wr.won : 0, decided: wr ? wr.decided : 0,
          verdict: wr && wp && wr.decided >= 3 && wp.decided >= 3 ? w(judge(wr.rate, wp.rate, 'up')) : null },
        median_days_lead_to_client: { now: f.medianToWin, before: fp.medianToWin,
          verdict: f.won.length >= 3 && fp.won.length >= 3 ? w(judge(f.medianToWin, fp.medianToWin, 'down')) : null },
        leads_lost: { now: f.lost.length, before: fp.lost.length },
        sources: src,
        lost_reasons: Object.keys(lost).map(function (k) { return { reason: S().reasonWord(k), leads: lost[k] }; })
      },
      clients: {
        active: { at_start: f.activeStart, now: f.activeEnd, verdict: w(judge(f.activeEnd, f.activeStart, 'up', 2)) },
        joined: { now: f.won.length, before: fp.won.length, change_pct: chg(f.won.length, fp.won.length), verdict: w(judge(f.won.length, fp.won.length, 'up', 2)) },
        left: { now: f.churned.length, before: fp.churned.length, change_pct: chg(f.churned.length, fp.churned.length), verdict: w(judge(f.churned.length, fp.churned.length, 'down', 2)) },
        /* One-time projects finished as agreed: never churn (2026-11-15). */
        completed: { now: f.completed.length, before: fp.completed.length },
        churn_pct_a_quarter: { now: ch ? pc(ch.rate) : null, before: chp ? pc(chp.rate) : null, above_alert: !!(ch && ch.over) },
        why_paused_or_left: why,
        left_by_industry: count(f.churned, function (c) { return c.industry; }),
        active_by_industry: count(f.activeEndList, function (c) { return c.industry; }),
        active_by_market: count(f.activeEndList, function (c) { var m = String(c.market || '').toUpperCase(); return MARKET[m] || m; }),
        median_months_as_client: ten.length ? Math.round(ten[Math.floor((ten.length - 1) / 2)] / 30.4) : null
      },
      heading: { new_leads: dir('newLeads', 'up'), new_clients: dir('won', 'up'), active: dir('active', 'up'), left: dir('churned', 'down') },
      months: keysOf(trendRange()).map(function (k) {
        var m = h.months[k] || {};
        return { month: monthLong(k), new_leads: m.newLeads || 0, new_clients: m.won || 0, left: m.churned || 0, active: m.active || 0 };
      }),
      forecast: fl ? { months: monthLong(ahead[0].key) + ' to ' + monthLong(ahead[ahead.length - 1].key),
        new_leads_a_month_low: lo(ahead, 'low'), new_leads_a_month_high: hi(ahead, 'high'),
        new_clients_a_month_low: lo(wa, 'low'), new_clients_a_month_high: hi(wa, 'high'),
        basis: 'Average of the last 6 full months' + (seasonOf(h, 'newLeads') ? ' and each month\'s usual share of the year' : '') } : null
    };
  }
  function dot(t) { return '<span class="anl-verdict is-' + t[0] + '">' + esc(t[1]) + '</span>'; }
  function readHtml(v) {
    var a = v.analysis || {}, hl = HEALTH[a.health] || HEALTH.mixed;
    var list = function (title, rows, fn) {
      return rows && rows.length ? '<section class="anl-ai-sec"><h4 class="fsec-h">' + esc(title) + '</h4>' + rows.map(fn).join('') + '</section>' : '';
    };
    return '<p class="anl-ai-health"><b>Health</b>' + dot(hl) + '</p>' +
      '<p class="anl-ai-headline">' + esc(a.headline) + '</p><p class="anl-ai-summary">' + esc(a.summary) + '</p>' +
      '<details class="anl-ai-more"><summary><span>Risks, what is working and actions</span>' +
        window.ADspaceIcons.glyph('chevdown') + '</summary>' +
      list('Risks', a.risks, function (x) {
        return '<div class="anl-ai-row anl-ai-risk"><p><b>' + esc(x.title) + '</b></p>' + dot(SEVERITY[x.severity] || SEVERITY.medium) + '<p>' + esc(x.detail) + '</p></div>';
      }) +
      list('What is working', a.working, function (x) { return '<div class="anl-ai-row"><p><b>' + esc(x.title) + '</b></p><p>' + esc(x.detail) + '</p></div>'; }) +
      (a.forecast ? '<section class="anl-ai-sec"><h4 class="fsec-h">Forecast</h4><div class="anl-ai-row"><p><b>' + esc(CREDIBLE[a.forecast.verdict] || '') + '</b></p>' +
        (a.forecast.detail ? '<p>' + esc(a.forecast.detail) + '</p>' : '') + '</div></section>' : '') +
      (a.actions && a.actions.length ? '<section class="anl-ai-sec"><h4 class="fsec-h">Recommended actions</h4><ol class="anl-ai-acts-list">' +
        a.actions.map(function (x) { return '<li><b>' + esc(x.action) + '</b><span>' + esc(x.why) + '</span></li>'; }).join('') + '</ol></section>' : '') +
      list('Limitations', a.caveats, function (x) { return '<p class="anl-ai-cav">' + esc(x) + '</p>'; }) +
      '</details>' +
      '<p class="anl-ai-meta">Version ' + v.version + ' · ' + esc(v.period) + ' · Written by AI for ' + esc(v.by || 'a colleague') + ', ' +
        esc(CK.date(v.created_at) + ', ' + CK.clock(v.created_at, { space: true })) + '. Read before using.</p>';
  }
  function aiCard(box, cl) {
    var el = document.createElement('section');
    el.className = 'chartcard anl-ai';
    el.setAttribute('data-card', 'ai');
    el.innerHTML = '<div class="ovw-cardhead"><h3>AI analysis</h3><div class="anl-ai-acts"><span class="anl-ai-left" data-m="left"></span>' +
      '<button class="btn btn-sm" type="button" data-a="write" data-gate="ai:analytics">' + (AI ? AI.glyph : '') + '<span>Write with AI</span></button>' +
      '<span class="team-act" data-m="more" hidden><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions for the AI analysis" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" data-menu hidden role="menu">' +
        '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-a="versions">Show versions</button>' +
        '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-a="download">Download PDF</button>' +
        '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="delete" data-need="team.analytics:manage">Delete</button></div></span></div></div>' +
      '<p class="msg" data-m="msg" role="status"></p><div class="anl-ai-body" data-m="body"></div>';
    box.appendChild(el);
    var body = el.querySelector('[data-m="body"]');
    var msg = function (t, tone) { var m = el.querySelector('[data-m="msg"]'); m.textContent = t || ''; m.className = 'msg' + (t ? ' ' + (tone || 'err') : ''); };
    var paint = function (list) {
      var v = shown && list.filter(function (x) { return x.id === shown; })[0] || list[0];
      shown = v ? v.id : null;
      el.querySelector('[data-m="more"]').hidden = !v;
      body.innerHTML = v ? readHtml(v) : '<p class="chart-empty">No analysis written.</p>';
      var fold = el.closest('.anl-fold');
      if (fold) {
        if (v && v.analysis && v.analysis.headline) fold.setAttribute('data-headline', v.analysis.headline); else fold.removeAttribute('data-headline');
        foldSum(fold);
      }
    };
    var load = function () {
      UI.skeleton(body, 2);
      reads().then(paint).catch(function (e) { fail(body, 'AI analysis', e, load); });
      db.rpc('ai_analytics_left').then(function (r) {
        var d = r.data || {};
        el.querySelector('[data-m="left"]').textContent = r.error || d.error ? '' : d.left + ' left today';
      }).catch(function () {});
    };
    load();
    var menu = el.querySelector('[data-menu]'), mbtn = el.querySelector('[data-a="menu"]');
    var shut = function () { menu.hidden = true; mbtn.setAttribute('aria-expanded', 'false'); };
    el.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-a]');
      if (!b) return;
      var k = b.getAttribute('data-a');
      if (k === 'menu') {
        e.stopPropagation();
        var open = menu.hidden;
        menu.hidden = !open; mbtn.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) { if (window.ADspaceMenu.tidy) window.ADspaceMenu.tidy(menu); window.ADspaceMenu.place(mbtn, menu); }
        return;
      }
      shut(); msg('');
      if (k === 'write') write(b, cl, el, msg, load);
      else reads().then(function (list) {
        var v = list.filter(function (x) { return x.id === shown; })[0];
        if (!v) return;
        if (k === 'versions') versions(list, function (id) { shown = id; paint(list); });
        if (k === 'download') download(v, msg);
        if (k === 'delete') remove(v, msg, load);
      });
    });
  }
  function write(btn, cl, el, msg, load) {
    if (!AI) return;
    /* Kept a colleague apart, so the demo's sample director never reads a
       real colleague's notes in this browser, and Sign out clears them. */
    var me = bridge.me && bridge.me();
    var key = 'adspace-analytics-notes:' + ((me && me.id) || 'anon'), was = '';
    try { was = localStorage.getItem(key) || ''; } catch (e) {}
    db.rpc('ai_analytics_left').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { msg(aiSaid(r.error, d)); return; }
      if (!d.left) { msg(aiSaid(null, { error: 'ai-limit', limit: d.limit })); return; }
      window.ADspaceConfirm.ask({
        title: 'Write with AI',
        body: 'Write with AI will read the Sales and Clients figures for ' + spanWord(rangeOf(period)) + ' against the period before, without any client\'s name, and write an analysis for management. ' +
          d.left + (d.left === 1 ? ' analysis' : ' analyses') + ' left today.',
        go: 'Write',
        fields: [{ name: 'notes', label: 'Notes', rows: 3, required: false, placeholder: 'Optional', value: was }]
      }, function (v) {
        var notes = String(v.notes || '').trim();
        try { if (notes) localStorage.setItem(key, notes); else localStorage.removeItem(key); } catch (e) {}
        var label = btn.querySelector('span');
        btn.disabled = true; btn.setAttribute('aria-busy', 'true'); label.textContent = 'Writing';
        var period0 = PERIODS.filter(function (p) { return p[0] === period; })[0][1] + ' · ' + spanWord(rangeOf(period));
        db.functions.invoke('analytics-read', { body: { period: period0, figures: figuresOf(cl), notes: notes } }).then(function (res) {
          var out = res && res.data;
          btn.disabled = false; btn.removeAttribute('aria-busy'); label.textContent = 'Write with AI';
          if (res.error || !out || out.error || !out.read) { msg(aiSaid(res.error, out)); return; }
          delete memo.reads;
          shown = out.read.id;
          load();
          if (el.isConnected) msg('Analysis written.', 'ok');
        }).catch(function (e) {
          btn.disabled = false; btn.removeAttribute('aria-busy'); label.textContent = 'Write with AI';
          msg(aiSaid(e));
        });
      });
    }).catch(function (e) { msg(aiSaid(e)); });
  }
  function versions(list, pick) {
    window.ADspaceConfirm.ask({
      title: 'Versions', go: 'Show',
      fields: [{ name: 'v', label: 'Version', value: shown, choices: list.map(function (x) {
        return [x.id, 'Version ' + x.version + ' · ' + x.period + ' · ' + CK.date(x.created_at)];
      }) }]
    }, function (v) { pick(v.v); });
  }
  function remove(v, msg, load) {
    window.ADspaceConfirm.ask({ title: 'Delete this analysis?', body: 'Version ' + v.version + ' (' + v.period + ') will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true }, function () {
      return db.rpc('analytics_read_delete', { p_id: v.id }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return aiSaid(r.error, d);
        delete memo.reads; shown = null; load(); msg('Deleted.', 'ok');
        return '';
      }).catch(function (e) { return aiSaid(e); });
    });
  }
  /* The analysis as a PDF for management, drawn here and never stored; it
     asks the AI declaration first, as words written with AI that leave
     the portal. */
  function download(v, msg) {
    var docs = window.ADspaceDocs;
    if (!docs || !AI) return;
    AI.declare('analysis', 'Download', function () {
      var tab = docs.tabFor ? docs.tabFor() : null;
      drawPdf(v).then(function (blob) {
        return docs.save(blob, AGENCY.trading_name + ' Analytics Report v' + v.version + '.pdf', tab);
      }).catch(function (e) { docs.shut(tab); msg((e && e.message) || 'The PDF could not be generated.'); });
    });
  }
  function drawPdf(v) {
    var docs = window.ADspaceDocs, a = v.analysis || {};
    return docs.lib().then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (doc) {
        pdf = doc;
        docs.meta(pdf, AGENCY.trading_name + ' Analytics Report v' + v.version, 'Analytics Report');
        return docs.embedFonts(pdf, PDF, { cjk: false });
      }).then(function (fonts) {
        /* The internal template (ALP, ADspaceDocs.TEMPLATE): its head and
           foot, the title opening the first page. */
        var pn = docs.pen(PDF, fonts, null, { kind: 'analytics', title: 'Analytics Report' });
        var W = pn.W, H = pn.H, M = pn.M, FULL = W - 2 * M, FLOOR = pn.BOT + 4;
        var ink = pn.ink, dark = pn.strong, mute = pn.ink;
        var book = fonts.font, reg = fonts.bold, med = fonts.med || fonts.bold;
        var safe = function (s) { s = String(s == null ? '' : s).replace(/→/g, '>'); return fonts.custom ? s : s.replace(/[^\x20-\x7E\xA0-\xFF]/g, '-'); };
        var page, y, pages = [];
        var text = function (s, x, yy, size, f, color) { page.drawText(safe(s), { x: x, y: yy, size: size, font: f || book, color: color || ink }); };
        var wrap = function (s, max, size, f) {
          var out = [], cur = '';
          safe(s).split(/(\s+)/).forEach(function (w) {
            if (!w) return;
            var t = cur + w;
            if ((f || book).widthOfTextAtSize(t, size) <= max || !cur.trim()) { cur = t; return; }
            out.push(cur.replace(/\s+$/, '')); cur = /^\s+$/.test(w) ? '' : w;
          });
          if (cur.trim()) out.push(cur.replace(/\s+$/, ''));
          return out;
        };
        var newPage = function () {
          page = pdf.addPage([W, H]); pages.push(page);
          pn.page = page;
          y = pn.head() + 4;
        };
        var para = function (s, size, f, color, indent, gap) {
          var ls = wrap(s, FULL - (indent || 0), size, f), lh = size * 1.4;
          ls.forEach(function (l) { if (y - lh < FLOOR) newPage(); text(l, M + (indent || 0), y - size, size, f, color); y -= lh; });
          y -= gap == null ? 6 : gap;
        };
        var head = function (s) { if (y - 60 < FLOOR) newPage(); y -= 8; para(s, 12, med, dark, 0, 4); };
        newPage();
        para(v.period, 10, book, mute, 0, 2);
        para('Version ' + v.version + ' · Written by AI for ' + (v.by || 'a colleague') + ', ' + CK.date(v.created_at), 9, book, mute, 0, 14);
        para('Health: ' + (HEALTH[a.health] || HEALTH.mixed)[1], 11, med, dark, 0, 4);
        para(a.headline, 12, reg, dark, 0, 6);
        para(a.summary, 10.5, book, ink, 0, 8);
        if ((a.risks || []).length) { head('Risks'); a.risks.forEach(function (x, i) { para((i + 1) + '. ' + x.title + ' (' + (SEVERITY[x.severity] || SEVERITY.medium)[1] + ')', 10.5, med, dark, 0, 2); para(x.detail, 10, book, ink, 12, 6); }); }
        if ((a.working || []).length) { head('What Is Working'); a.working.forEach(function (x, i) { para((i + 1) + '. ' + x.title, 10.5, med, dark, 0, 2); para(x.detail, 10, book, ink, 12, 6); }); }
        if (a.forecast) { head('Forecast'); para(CREDIBLE[a.forecast.verdict] || '', 10.5, med, dark, 0, 2); if (a.forecast.detail) para(a.forecast.detail, 10, book, ink, 0, 6); }
        if ((a.actions || []).length) { head('Recommended Actions'); a.actions.forEach(function (x, i) { para((i + 1) + '. ' + x.action, 10.5, med, dark, 0, 2); para(x.why, 10, book, ink, 12, 6); }); }
        if ((a.caveats || []).length) { head('Limitations'); a.caveats.forEach(function (x) { para(x, 9.5, book, mute, 0, 4); }); }
        docs.letterFoot(pn, pages, 'Analytics Report, Version ' + v.version, 'PRIVATE & CONFIDENTIAL');
        return pdf.save();
      }).then(function (bytes) { return new Blob([bytes], { type: 'application/pdf' }); });
    });
  }

  // ---- Cash flow (2026-12-01; the forecast 2026-12-08) --------------------------------------
  /* A 13-week rolling forecast from this Monday (QR, 2026-12-08: "imagine a
     listed company's report"): each open invoice on its due date moved by
     its client's own average days late, the billing and the costs that
     recur every month of the last `cash_recurring_months` expected again,
     creator bookings posted with no bill yet; each week's in, out and the
     running position (no bank balance is held, so it starts at nil). Then
     receivables by age against 30 days ago, with each client's; days to
     collect against last month and the 12 months; the slowest payers and
     their risk, only the worst `cash_risk_top` in red; what was paid over
     12 months (`payments_cash_flow`, read once a visit a currency). */
  var cashCur = null;
  function cashMoney(n, cur, dp) {
    var M = window.ADspaceMoney, d = dp == null ? 2 : dp;
    return M.byCode(d === 0 ? Math.round(n || 0) : n || 0, cur, d);
  }
  function cashRead(cur) {
    var k = 'cash:' + (cur || '');
    if (!memo[k]) {
      memo[k] = db.rpc('payments_cash_flow', { p_currency: cur || null }).then(function (r) {
        var e = O().cashErr(r);
        if (e) throw new Error(e);
        return r.data;
      });
      memo[k].catch(function () { delete memo[k]; });
    }
    return memo[k];
  }
  function cashTab(page, label) {
    var run = function () {
      UI.skeleton(page, 6);
      cashRead(cashCur).then(function (d) {
        page.innerHTML = '';
        cashCur = d.currency;
        drawCash(page, d);
      }).catch(function (e) { page.innerHTML = ''; fail(page, label, e, run); });
    };
    run();
  }
  /* A client's name opens Clients › Payments searched for it. */
  function cashPayers(el) {
    el.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.cash-payer');
      if (!b) return;
      try { sessionStorage.setItem('adspace-pyn-find', b.getAttribute('data-name') || ''); } catch (x) { /* opens unsearched */ }
      window.history.replaceState(null, '', '/admin/?s=clients&view=payments');
      if (bridge.show) bridge.show('clients');
    });
  }
  function median(list) {
    var a = list.filter(function (v) { return v != null && !isNaN(v); }).slice().sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function drawCash(page, d) {
    var cur = d.currency, t = d.totals || {}, W = d.weeks || [], later = d.later || {}, M = d.months || [];
    var fmt = function (v) { return cashMoney(v, cur); }, whole = function (v) { return cashMoney(v, cur, 0); };
    var n = function (v) { return Number(v) || 0; };
    var sum = function (list, k) { return list.reduce(function (a, x) { return a + n(x[k]); }, 0); };
    var days = function (v) { return v === 1 ? '1 day' : one(v) + ' days'; };
    /* The currency in the bar, where the other tabs hold their period. */
    var when = document.querySelector('#anlBody .ovw-when'), span = $('anlSpan');
    if ((d.currencies || []).length > 1 && when && span && !$('cashCur')) {
      var sel = document.createElement('select');
      sel.className = 'select select-sm';
      sel.id = 'cashCur';
      sel.setAttribute('data-nofind', '');
      sel.setAttribute('aria-label', 'Currency');
      sel.innerHTML = d.currencies.map(function (c) { return '<option value="' + esc(c) + '"' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
      when.insertBefore(sel, span);
      sel.addEventListener('change', function () { cashCur = sel.value; build(true); });
    }
    /* Payroll stays in the HR payroll software (2026-12-01), and no bank
       balance is read: said once, so neither the net nor the closing figure
       is read as the whole. */
    var nopay = document.createElement('p');
    nopay.className = 'anl-own cash-nopay';
    nopay.textContent = d.bank ? 'Excludes payroll.' : 'Excludes payroll. Bank balance not connected: closing cash starts at nil.';
    page.appendChild(nopay);
    if (!d.all) {
      var own = document.createElement('p');
      own.className = 'anl-own';
      own.textContent = 'Your clients only.';
      page.appendChild(own);
    }
    var B = bands(page);
    var inW = sum(W, 'in'), outW = sum(W, 'out'), past = d.past || {};
    var pastNet = n(past.in) - n(past.out);
    var ages = d.ageing || [], prev = d.ageing_prev || [];
    var arNow = sum(ages, 'amount'), arPrev = prev.reduce(function (a, v) { return a + n(v); }, 0);
    var D = (d.dso || []).filter(function (x) { return x.dso != null; });
    var dsoNow = D.length ? n(D[D.length - 1].dso) : null, dsoLast = D.length > 1 ? n(D[D.length - 2].dso) : null;
    var dsoMed = median(D.slice(0, -1).map(function (x) { return n(x.dso); }));
    tiles(B.now, [
      { key: 'receivable', label: 'Receivable', fig: fmt(t.receivable), verdict: arPrev ? judge(arNow, arPrev, 'down') : null,
        sub: (n(t.receivable_overdue) > 0 ? whole(t.receivable_overdue) + ' overdue' : 'None overdue') + (arPrev ? ' · 30 days ago ' + whole(arPrev) : '') },
      { key: 'dso', label: 'Days to collect', fig: dsoNow == null ? '—' : days(dsoNow), verdict: dsoLast != null ? judge(dsoNow, dsoLast, 'down', 1) : null,
        sub: (dsoLast != null ? 'Last month ' + one(dsoLast) : '') + (dsoMed != null ? ' · 12-month median ' + one(dsoMed) : ''),
        spark: D.map(function (x) { return n(x.dso); }) },
      { key: 'net', label: 'Net, next 13 weeks', fig: fmt(inW - outW), verdict: past.in != null ? judge(inW - outW, pastNet, 'up') : null,
        sub: 'Last 13 weeks ' + whole(pastNet) },
      { key: 'payable', label: 'Payable', fig: fmt(t.payable), sub: n(t.payable_overdue) > 0 ? whole(t.payable_overdue) + ' overdue' : 'None overdue' }
    ]);
    Array.prototype.forEach.call(B.now.querySelectorAll('[data-tile="receivable"] .ovw-kpi-sub, [data-tile="payable"] .ovw-kpi-sub'), function (el) {
      if (/overdue/.test(el.textContent) && !/None overdue/.test(el.textContent)) el.classList.add('is-err');
    });
    if (inW - outW < 0) { var nf = B.now.querySelector('[data-tile="net"] .ovw-kpi-fig'); if (nf) nf.classList.add('is-err'); }

    /* This week: the forecast, beside receivables by age. */
    var rec = n(d.recurring_months) || 3;
    var g1 = row(B.week);
    chart(g1, 'weeks', 'Next 13 weeks', {
      kind: 'columns', fmt: whole,
      series: [{ label: 'Money in' }, { label: 'Money out', tone: 'mute' }],
      cats: W.map(function (w, i) {
        return { label: CK.date(w.start, { year: false }), long: (i ? 'Week of ' : 'This week, from ') + CK.date(w.start), values: [n(w.in), n(w.out)] };
      }),
      empty: 'Nothing due or expected.'
    }, 'Invoiced and expected', 'Open invoices move by each client\'s average days late. Billing and costs recurring ' +
      rec + ' months in a row are expected again.');
    var AGE = ['Not yet due', '1 to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days'];
    var by = d.ageing_by || [];
    var ageRows = ages.map(function (a, i) {
      var share = arNow ? Math.round(n(a.amount) / arNow * 100) : 0;
      return '<tr><th scope="row">' + esc(AGE[i]) + '</th><td class="is-end' + (i > 2 && n(a.amount) ? ' is-late' : '') + '">' + esc(fmt(a.amount)) +
        '<small>' + esc((a.count === 1 ? '1 invoice' : plain(a.count) + ' invoices') + ' · ' + share + '%') + '</small></td>' +
        '<td class="is-end cash-was">' + esc(fmt(prev[i])) + '</td></tr>';
    }).join('');
    var overNow = arNow - n(ages[0] && ages[0].amount), overPrev = arPrev - n(prev[0]);
    var ageSub = arNow ? one(overNow / arNow * 100) + '% overdue' + (arPrev ? ', ' + one(overPrev / arPrev * 100) + '% 30 days ago' : '') : '';
    var byRows = by.map(function (c) {
      var parts = (c.ages || []).map(function (v, i) { return n(v) ? AGE[i] + ' ' + whole(v) : ''; }).filter(Boolean).join(' · ');
      return '<tr><th scope="row"><button type="button" class="linkbtn ovw-client cash-payer" data-name="' + esc(c.name || '') + '"><span>' + esc(c.name || '') +
        '</span><small>' + esc(parts) + '</small></button></th><td class="is-end">' + esc(fmt(c.total)) + '</td></tr>';
    }).join('');
    var ac = card(g1, 'ageing', 'Receivables by age', ageSub, arNow ? '<div class="chart-tblwrap"><table class="chart-tbl ovw-tbl cash-age"><thead><tr><th scope="col">Age</th>' +
      '<th scope="col" class="is-end">Unpaid</th><th scope="col" class="is-end cash-was">30 days ago</th></tr></thead><tbody>' + ageRows + '</tbody></table></div>' +
      (by.length ? '<details class="fmore cash-by"><summary>By client (' + plain(by.length) + ')</summary><div class="chart-tblwrap"><table class="chart-tbl ovw-tbl cash-age">' +
        '<thead><tr><th scope="col">Client</th><th scope="col" class="is-end">Unpaid</th></tr></thead><tbody>' + byRows + '</tbody></table></div></details>' : '')
      : '<p class="ovw-empty">No unpaid invoices.</p>');
    cashPayers(ac);

    /* The forecast reads in whole units, as a report's table does. */
    var late = function (v) { return n(v) > 0 ? '<small class="is-late">' + esc(whole(v)) + ' overdue</small>' : ''; };
    var expd = function (v) { return n(v) > 0 ? '<small>' + esc(whole(v)) + ' expected</small>' : ''; };
    var rowsW = W.map(function (w, i) {
      var net = n(w.in) - n(w.out), close = n(w.closing);
      return '<tr><th scope="row">' + esc(i ? CK.date(w.start, { year: false }) : 'This week') + '</th>' +
        '<td class="is-end">' + esc(whole(w.in)) + late(w.in_overdue) + expd(w.in_expected) + '</td>' +
        '<td class="is-end">' + esc(whole(w.out)) + late(w.out_overdue) + expd(w.out_expected) + '</td>' +
        '<td class="is-end cash-net' + (net < 0 ? ' is-late' : '') + '">' + esc(whole(net)) + '</td>' +
        '<td class="is-end' + (close < 0 ? ' is-late' : '') + '">' + esc(whole(close)) + '</td></tr>';
    }).join('');
    var laterRow = n(later.in) || n(later.out) ? '<tr><th scope="row">Later</th><td class="is-end">' + esc(whole(later.in)) + '</td><td class="is-end">' +
      esc(whole(later.out)) + '</td><td class="is-end cash-net">' + esc(whole(n(later.in) - n(later.out))) + '</td><td class="is-end">—</td></tr>' : '';
    var gw = document.createElement('div');
    gw.className = 'chartgrid anl-wide';
    B.week.appendChild(gw);
    card(gw, 'weekly', 'Week by week', d.bank ? '' : 'Closing from nil', '<div class="chart-tblwrap"><table class="chart-tbl ovw-tbl cash-weeks"><thead><tr><th scope="col">Week</th>' +
      '<th scope="col" class="is-end">In</th><th scope="col" class="is-end">Out</th><th scope="col" class="is-end cash-net">Net</th>' +
      '<th scope="col" class="is-end">Closing</th></tr></thead><tbody>' + rowsW + laterRow + '</tbody></table></div>');

    /* Slowest payers: each against the median payer, a risk mark from the
       settings, only the worst few in red (colour marks the exception). */
    var slow = d.late || [], top = setting('cash_risk_top') || 5, red = 0;
    var gs = document.createElement('div');
    gs.className = 'chartgrid anl-wide';
    B.week.appendChild(gs);
    var med = d.late_median;
    var sc = card(gs, 'slowest', 'Slowest payers', 'Last 12 months, average' + (med != null ? ' · median client ' + days(n(med)) + ' late' : ''),
      slow.length ? '<div class="chart-tblwrap"><table class="chart-tbl ovw-tbl cash-slow"><thead><tr><th scope="col">Client</th>' +
      '<th scope="col" class="is-end">Days late</th><th scope="col" class="is-end cash-share">Paid late</th>' +
      '<th scope="col" class="is-end">Overdue</th><th scope="col" class="cash-risk">Risk</th></tr></thead><tbody>' +
      slow.map(function (c) {
        var hot = c.risk === 'high' && red < top;
        if (hot) red++;
        var risk = c.risk === 'high' ? 'High risk' : c.risk === 'watch' ? 'Watch' : '';
        return '<tr><th scope="row"><button type="button" class="linkbtn ovw-client cash-payer" data-name="' + esc(c.name || '') + '"><span>' + esc(c.name || '') + '</span>' +
          '<small>' + esc(c.paid === 1 ? '1 invoice paid' : plain(c.paid) + ' invoices paid') + '</small></button></th>' +
          '<td class="is-end">' + (c.days_late == null ? '—' : esc(one(n(c.days_late)))) + '</td>' +
          '<td class="is-end cash-share">' + (c.late_pct == null ? '—' : esc(plain(c.late_pct)) + '%') + '</td>' +
          '<td class="is-end">' + (n(c.overdue) > 0 ? esc(whole(c.overdue)) + '<small>Since ' + esc(CK.date(c.oldest, { year: false })) + '</small>' : '—') + '</td>' +
          '<td class="cash-risk">' + (hot ? '<span class="chip-state is-danger">' + esc(risk) + '</span>' : '<span class="cash-mark">' + esc(risk) + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="ovw-empty">No client paid late.</p>');
    cashPayers(sc);

    /* Monthly review: days to collect over 12 months, what was paid, and
       where it went. */
    var g3 = row(B.month);
    chart(g3, 'dso', 'Days to collect', {
      kind: 'line', fmt: function (v) { return one(n(v)); },
      series: [{ label: 'Days to collect' }],
      cats: D.map(function (x, i) {
        var k = String(x.at).slice(0, 7);
        return { label: CK.MON[Number(k.slice(5, 7)) - 1], long: i === D.length - 1 ? 'Today' : 'End of ' + monthLong(k), values: [n(x.dso)] };
      }),
      empty: 'No invoices in 12 months.'
    }, 'Each month end', 'Unpaid at the month end over the 90 days\' invoicing before it, times 90.');
    chart(g3, 'paid', 'Last 12 months', {
      kind: 'columns', fmt: whole,
      series: [{ label: 'Money in' }, { label: 'Money out', tone: 'mute' }],
      cats: M.map(function (m, i) {
        return { label: CK.MON[Number(m.month.slice(5, 7)) - 1], long: monthLong(m.month.slice(0, 7)), tone: i === M.length - 1 ? 'mute' : '',
          values: [n(m.in), n(m.suppliers) + n(m.creators) + n(m.other) + n(m.expenses)] };
      }),
      empty: 'Nothing paid in 12 months.'
    }, 'By payment date');
    var g4 = row(B.month);
    var paid = function (k) { return sum(M, k); };
    var types = [
      ['Clients', inW, paid('in'), true],
      ['Suppliers', sum(W, 'suppliers'), paid('suppliers')],
      ['Creators', sum(W, 'creators'), paid('creators')],
      ['Other bills', sum(W, 'other'), paid('other')],
      ['Expenses', sum(W, 'expenses'), paid('expenses')]
    ];
    card(g4, 'types', 'By type', '', '<div class="chart-tblwrap"><table class="chart-tbl ovw-tbl cash-types"><thead><tr><th scope="col">Type</th>' +
      '<th scope="col" class="is-end">Next 13 weeks</th><th scope="col" class="is-end">Paid, last 12 months</th></tr></thead><tbody>' +
      types.map(function (x) {
        return '<tr><th scope="row">' + esc(x[0]) + (x[3] ? ' <small>In</small>' : '') + '</th><td class="is-end">' + esc(fmt(x[1])) +
          '</td><td class="is-end">' + esc(fmt(x[2])) + '</td></tr>';
      }).join('') + '</tbody></table></div>');
    var cats = d.categories || [];
    chart(g4, 'accounts', 'Other bills and expenses by account', {
      kind: 'bars', fmt: fmt, valueHead: 'Paid',
      rows: cats.slice(0, 12).map(function (c) { return { label: c.category || 'Uncategorised', value: n(c.amount) }; }),
      empty: 'No other bills or expenses in 12 months.'
    }, 'Last 12 months');
    tidy(page);
  }

  // ---- The page --------------------------------------------------------------------------------------
  function bar(box) {
    var head = document.createElement('div');
    head.className = 'ovw-bar anl-bar';
    var tabs = TABS.filter(function (t) { return canTab(t[0]); });
    head.innerHTML = '<nav class="tabrow anl-tabs" id="anlTabs" role="tablist" aria-label="Analytics">' +
      tabs.map(function (t) {
        var on = t[0] === tab;
        return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + on + '"' +
          (on ? '' : ' tabindex="-1"') + '><span>' + esc(t[1]) + '</span></button>';
      }).join('') + '</nav>' +
      /* Cash flow keeps its own spans (13 weeks ahead, 12 months back): no period. */
      '<span class="ovw-when">' + (tab === 'cash' ? '' : '<select class="select select-sm" id="anlPeriod" data-nofind aria-label="Period">' +
      PERIODS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === period ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
      '</select>') + '<span class="ovw-span" id="anlSpan"></span></span>' +
      /* The eye that hides every figure (js/admin.js), at the bar's end. */
      (window.ADspaceAdmin && window.ADspaceAdmin.figsEye ? window.ADspaceAdmin.figsEye() : '');
    box.appendChild(head);
    var strip = head.querySelector('#anlTabs');
    var sec = $('sectionAnalytics');
    if (sec) sec.setAttribute('data-swipe', 'anlTabs');
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(strip);
    strip.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('.tab');
      if (t) go(t.getAttribute('data-tab'));
    });
    strip.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var ks = tabs.map(function (t) { return t[0]; }), i = ks.indexOf(tab);
      go(ks[(i + (e.key === 'ArrowRight' ? 1 : ks.length - 1)) % ks.length]);
      var on = $('anlTabs') && $('anlTabs').querySelector('.tab.is-on');
      if (on) on.focus();
    });
    head.querySelector('#anlSpan').textContent = (tab === 'cash' ? '' : spanWord(rangeOf(period)) + ' · ') + 'As at ' + CK.clock(Date.now(), { space: true });
    var sel = head.querySelector('select');
    if (sel) sel.addEventListener('change', function () {
      if (sel.value === period) return;
      period = sel.value;
      build(true);
      if (bridge.setUrl) bridge.setUrl();
      if ($('anlPeriod')) $('anlPeriod').focus({ preventScroll: true });
    });
  }
  function go(k) {
    if (k === tab || !canTab(k)) return;
    tab = k;
    build(false);
    if (bridge.setUrl) bridge.setUrl();
  }
  function build(keep) {
    var box = $('anlBody');
    if (!box) return;
    var y = keep ? window.ADspaceChrome.scrollY() : 0;
    box.innerHTML = '';
    bar(box);
    var page = document.createElement('div');
    page.className = 'anl-page';
    page.setAttribute('data-tab', tab);
    box.appendChild(page);
    var label = TABS.filter(function (t) { return t[0] === tab; })[0][1];
    if (tab === 'cash') { cashTab(page, label); window.ADspaceChrome.scrollTo(y); return; }
    var run = function () {
      UI.skeleton(page, 6);
      (trends(tab) ? clients() : Promise.resolve(null)).then(function (cl) {
        page.innerHTML = '';
        if (ownOnly() && trends(tab)) {
          var own = document.createElement('p');
          own.className = 'anl-own';
          own.textContent = 'Your clients only.';
          page.appendChild(own);
        }
        var B = bands(page), K = null;
        if (moved(tab)) {
          var r = rangeOf(period), word = PERIODS.filter(function (p) { return p[0] === period; })[0][1];
          K = O().forAnalytics(tab === 'sales' ? 'Sales' : 'Operations', {
            from: r.from, to: r.to, prev: prevOf(period), prevName: prevWord(period),
            name: isShort() ? daySpan(period).name : period === 'year' ? 'this year' : period === 'lastyear' ? 'last year' : 'in the ' + word.toLowerCase() }, cl);
        }
        /* The AI analysis opens Monthly review, its headline on the fold. */
        if (cl && canAi()) aiCard(B.month, cl);
        if (tab === 'sales') {
          var h = cl ? sales(B, cl, K) : null;
          if (!cl && K) K.row(B.now, ['pipeline']);
          salesCards(B, K, h);
        } else if (tab === 'clients') {
          if (cl) clientsTab(B, cl);
        } else if (K) opsCards(B, K);
        tidy(page);
        /* A Dashboard tile pressed for its clients lands on its card. */
        var want = null;
        try { want = sessionStorage.getItem('adspace-anl-card'); sessionStorage.removeItem('adspace-anl-card'); } catch (e) { /* none */ }
        if (want) requestAnimationFrame(function () {
          var c = page.querySelector('[data-card="' + want + '"]');
          if (c && O().focusCard) O().focusCard(c);
        });
      }).catch(function (e) { fail(page, label, e, run); });
    };
    run();
    window.ADspaceChrome.scrollTo(y);
  }
  function urlState() { return { tab: tab !== 'sales' ? tab : '', p: period !== '12' && tab !== 'cash' ? period : '' }; }
  function enter() {
    if (!$('anlBody')) return;
    if (!allowed()) { if (bridge.show) bridge.show('work'); return; }
    memo = {};
    var q = new URLSearchParams(location.search);
    var want = q.get('tab');
    var open = TABS.filter(function (t) { return canTab(t[0]); }).map(function (t) { return t[0]; });
    tab = open.indexOf(want) > -1 ? want : open[0];
    period = PERIODS.some(function (p) { return p[0] === q.get('p'); }) ? q.get('p') : '12';
    build(false);
    if (bridge.setUrl) bridge.setUrl();
  }

  window.ADspaceAnalytics = { enter: enter, urlState: urlState, allowed: allowed,
    _forecast: forecast, _season: seasonOf, _history: history, _range: rangeOf, _prev: prevOf, _monthsIn: monthsIn,
    _judge: judge, _churn: churnOf, _direction: direction, _pdf: drawPdf };
  if (bridge.analyticsReady) bridge.analyticsReady();
})();

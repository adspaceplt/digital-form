/*
 * Company assets, release 1 (2026-12-05; the mockups the user approved on
 * 2026-12-05, docs/rules/assets.md).
 *
 *   * Team › Assets (`tab=assets`, at `team.assets`): the register, a card a
 *     group of types (Devices, Shared gear, Access and parking, Other), its
 *     figures over the bar; an asset opens in place (`asset=`): Purchase and
 *     details, Holders, Files and History beside its Value and Next step.
 *     Add asset, Edit, Assign, Return and Delete (an asset nothing names) are
 *     questions in `ADspaceConfirm`; each act carries its Undo.
 *   * My records › Assets (`view=assets`, behind My records' proof): what
 *     the colleague holds, the asset terms and Acknowledge, what they
 *     returned (`enterMine`).
 *   * A colleague's Onboarding › Assets reads the register (`onboardPart`).
 *   * Settings › Assets: the types and their useful life (`openTypes`).
 *
 *   * Release 1b (2026-12-05): shared equipment lent by QR sheet. Team ›
 *     Assets › Loans (`aview=loans`): who holds each item since when; the
 *     record's Scan history and Mark returned; My records' On loan;
 *     Settings › Assets › Print QR sheet (`openQr`: one A4 page an area,
 *     its All gear here code over a grid of the items' codes) and Loans
 *     (overdue after N days). The scanning itself is /scan/ (js/scan.js).
 *
 *   * Release 2 (2026-12-06): damage reports (`report=`, a record of its
 *     own: HR recommends, an admin decides, the colleague accepts or
 *     disputes in My records), repairs and disposal on an asset's record,
 *     Deductions (`aview=deductions`, a month's lines for payroll) and the
 *     Yearly check (`aview=check`); Settings › Assets' figures are
 *     Business settings (js/admin.js SETTING_SHEETS).
 *
 * Status and value are the database's (`asset_json`): never worked out
 * here.
 */
(function () {
  'use strict';
  /* The agency's profile: its home currency's code and sign (release 4, B2a). */
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  var bridge = window.ADspaceAdmin || {};
  var UI = window.ADspaceState;
  var W = window.ADspaceWords;
  function esc(s) { return W.esc(s); }
  var I = window.ADspaceIcons;
  var DOTS = I.glyph('more'), CHEV = I.glyph('chevron'), BACK = I.glyph('back'), PEN = I.glyph('pen'),
      PLUS = I.glyph('plus'), FILE = I.glyph('doc'), CAM = I.glyph('camera'), RET = I.glyph('reopen');

  function may(level) { return Boolean(bridge.may && bridge.may('team.assets', level)); }
  function day(s) { return s ? (window.ADspaceClock.date(String(s).slice(0, 10)) || String(s)) : ''; }
  /* A moment: 5 Dec, 10:12am (Malaysia's clock). */
  function at(v) { var C = window.ADspaceClock; return v ? C.date(v) + ', ' + C.clock(v) : ''; }
  function today() { return window.ADspaceClock.today(); }
  function money(n, cents) { var M = window.ADspaceMoney; return n == null ? '' : cents ? M.money2(n) : M.money(n); }
  function msg(id, text, kind) { var m = typeof id === 'string' ? $(id) : id; if (!m) return; m.textContent = text || ''; m.className = 'msg' + (kind && text ? ' ' + kind : ''); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function rpc(fn, args) { return db.rpc(fn, args || {}).then(function (r) { return r; }).catch(function (e) { return { error: e }; }); }

  var SAID = {
    denied: 'You do not have permission to change assets. Please ask an admin.',
    'not-found': 'This asset no longer exists. Refresh the page.',
    stale: 'Not saved. This asset was changed by someone else. The latest version is now shown.',
    'bad-type': 'Choose a type.',
    'bad-name': 'Enter a name of up to 120 characters.',
    'bad-cost': 'Enter the cost as an amount, for example 5499.00.',
    'bad-date': 'Choose a date that is not in the future.',
    'bad-due': 'Choose a due back date on or after the handover date.',
    'bad-supplier': 'Choose a supplier from the list.',
    'bad-condition': 'Choose a condition.',
    'bad-colleague': 'Choose an active colleague.',
    'not-available': 'This asset is already assigned. Refresh the page.',
    'on-loan': 'This item is on loan. Mark it returned first.',
    'not-out': 'This item has already been returned. Refresh the page.',
    returned: 'This asset has already been returned. Refresh the page.',
    'note-needed': 'Describe the issue.',
    acknowledged: 'This assignment has been acknowledged, so it cannot be undone. Return the asset instead.',
    'moved-on': 'This asset has been assigned again since, so the return cannot be undone.',
    'not-returned': 'This asset has not been returned. Refresh the page.',
    'in-use': 'This asset has been assigned before, so it cannot be deleted. Dispose of it instead.',
    mismatch: 'That reference does not match. Enter it as shown.',
    'no-number': 'Asset numbers are not set up. Please contact an admin.',
    'no-terms': 'The asset terms are not set up yet. Please contact an admin.',
    taken: 'A type already has this name. Enter another name.',
    'bad-group': 'Choose a group.',
    'bad-life': 'Enter a useful life of 1 to 30 years, or leave it empty for no value.',
    'too-long': 'Shorten the text, then save again.',
    'rep-gone': 'This damage report no longer exists. Refresh the page.',
    'not-held': 'You can report only an asset you hold.',
    'police-needed': 'Add the police report for a theft.',
    disposed: 'This asset has been disposed of. Revert the disposal first.',
    'in-repair': 'This asset is in repair. Mark it repaired first.',
    held: 'This asset is assigned to a colleague. Return it first.',
    'bad-kind': 'Choose what happened.',
    decided: 'This report has been decided. Revert the decision first.',
    'not-decided': 'This report has no decision yet. Refresh the page.',
    'not-recommended': 'HR has not recommended yet. Ask HR to recommend first.',
    'bad-outcome': 'Choose an outcome.',
    'bad-cause': 'Choose a cause.',
    'bad-pct': 'Enter a percentage from 0 to 100.',
    'bad-amount': 'Enter an amount above zero and no more than the cost.',
    'bad-how': 'Choose how it is paid.',
    'bad-months': 'Enter the number of months.',
    'over-value': 'Enter a cost no more than the asset\'s current value.',
    'over-limit': 'This is more than the law allows per month. Spread it over more months, or choose One payment.',
    'no-salary': 'A salary deduction needs the colleague\'s salary in Personnel. Choose One payment, or ask HR to add the salary.',
    paid: 'A payment or deduction has been recorded, so the decision cannot be reverted.',
    'bad-report': 'Choose a damage report of this asset.',
    'bad-back': 'Choose a Back by date on or after the Sent on date.',
    'bad-why': 'Choose a reason.',
    done: 'This repair is already done. Refresh the page.',
    'not-disposed': 'This asset has not been disposed of. Refresh the page.',
    exists: 'This year\'s check is already open.',
    closed: 'This check has closed.',
    accepted: 'You have accepted this decision.',
    'window-closed': 'The time to dispute has passed. Accept it, or speak to HR.',
    'reason-needed': 'Enter your reason.',
    'agree-needed': 'Tick that you agree.',
    'name-needed': 'Type your full name.',
    'not-accepted': 'Record a payment once the colleague has accepted the decision.',
    'not-latest': 'Undo the latest payment first.',
    'own-report': 'This damage report is about you. Ask another colleague to act on it.',
    'own': 'This asset is assigned to you. Ask another colleague to receive it back.',
    'own-recommendation': 'You recommended this decision. Ask another admin to decide.',
    'bad-file': 'A file is no longer available. Remove it and add it again.'
  };
  /* A report about the reader is settled by someone else (`own-report`):
     its acts are not drawn for them. */
  function selfId() { var m = bridge.me && bridge.me(); return (m && m.id) || null; }
  function said(r) {
    var m = r && r.error && (r.error.message || '');
    if (m && /could not find|does not exist|schema cache/i.test(m)) return W.line.notYet;
    var d = (r && r.data) || r || {};
    if (d.error === 'too-long' && d.max) return 'Enter up to ' + d.max.toLocaleString('en') + ' characters.';
    if (d.error === 'too-many-months' && d.max) return 'Enter ' + d.max + ' months or fewer.';
    if (d.error === 'over-month-cap' && d.max != null) return 'Spread it over more months: at most ' + money(d.max, true) + ' per month.';
    if (d.error === 'over-value' && d.value != null) return 'Enter a cost no more than the current value, ' + money(d.value, true) + '.';
    if (d.error === 'bad-amount' && d.owed != null) return 'Enter an amount above zero and no more than ' + money(d.owed, true) + '.';
    return SAID[d.error] || 'Not saved. Please try again.';
  }

  var GROUPS = [['device', 'Devices'], ['gear', 'Shared equipment'], ['access', 'Access and parking'], ['other', 'Other']];
  var STATE = { available: ['Available', 'is-off'], assigned: ['Assigned', 'is-ok'], on_loan: ['On loan', 'is-ok'], overdue: ['Overdue', 'is-danger'],
    in_repair: ['In repair', 'is-warn'], lost: ['Lost', 'is-danger'], disposed: ['Disposed', 'is-off'] };
  var RSTATE = { reported: ['Waiting for HR', 'is-warn'], recommended: ['Waiting for decision', 'is-warn'], decided: ['Waiting for colleague', 'is-warn'],
    disputed: ['Disputed', 'is-danger'], settling: ['Payment in progress', 'is-warn'], closed: ['Closed', 'is-off'] };
  var KINDW = { damaged: 'Damaged', lost: 'Lost', stolen: 'Stolen', stopped: 'Stopped working' };
  var KIND_CHOICES = [['damaged', 'Damaged'], ['lost', 'Lost'], ['stolen', 'Stolen'], ['stopped', 'Stopped working']];
  var OUT = { pays: 'Colleague pays', none: 'No charge', repair: 'Company repairs', insurance: 'Insurance claim', writeoff: 'Write off' };
  var OUT_CHOICES = Object.keys(OUT).map(function (k) { return [k, OUT[k]]; });
  var CAUSE = { wear: 'Fair wear', accident: 'Accident', negligence: 'Negligence', loss: 'Loss' };
  var CAUSE_CHOICES = Object.keys(CAUSE).map(function (k) { return [k, CAUSE[k]]; });
  var WHYW = { warranty: 'Warranty', wear: 'Wear and tear', damage: 'Damage repair' };
  var DISP = { sold: 'Sold', scrapped: 'Scrapped', lost: 'Lost', donated: 'Donated' };
  var DISP_CHOICES = Object.keys(DISP).map(function (k) { return [k, DISP[k]]; });
  var COND = { 'new': 'New', good: 'Good', fair: 'Fair', damaged: 'Damaged', missing: 'Missing parts' };
  var KIND = { receipt: 'Receipt', photo: 'Photo', handover: 'Handover photo', 'return': 'Return photo' };
  function chip(a) {
    var s = STATE[a.state] || STATE.available;
    if (a.state === 'assigned' && a.holder && !a.holder.acked_at) s = ['Waiting for acknowledgement', 'is-warn'];
    return '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>';
  }

  var st = { rows: null, types: [], people: [], suppliers: [], terms: null, find: '', fstate: '', fheld: '',
             open: null, rec: null, picking: false, picked: {}, wired: false, view: 'register', reports: [], report: null, rep: null, decideTwo: true };
  var VIEWS = ['register', 'loans', 'deductions', 'check', 'bills'];
  function viewOf(v) { return VIEWS.indexOf(v) > -1 ? v : 'register'; }
  function hideViews() {
    ['astViewsBox', 'astRegView', 'astLoanView', 'astDedView', 'astChkView', 'astBillView', 'astList', 'astBar', 'astTallies', 'astBulk'].forEach(function (k) { if ($(k)) $(k).hidden = true; });
  }

  // ---- Team › Assets ------------------------------------------------------
  function wire() {
    if (st.wired) return;
    st.wired = true;
    $('astFind').addEventListener('input', function () { st.find = this.value.trim().toLowerCase(); paint(); });
    $('astState').addEventListener('change', function () { st.fstate = this.value; paint(); });
    $('astHeld').addEventListener('change', function () { st.fheld = this.value; paint(); });
    $('astAdd').addEventListener('click', function () { openEdit(null, this); });
    $('astSelect').addEventListener('click', function () { st.picking = true; st.picked = {}; paint(); });
    $('astDone').addEventListener('click', function () { st.picking = false; st.picked = {}; paint(); });
    $('astDel').addEventListener('click', delPicked);
    $('astBulkAll').addEventListener('change', function () {
      var on = this.checked;
      st.picked = {};
      if (on) (st.rows || []).filter(matches).forEach(function (a) { if (!a.used) st.picked[a.id] = a; });
      paint();
    });
    $('astViews').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.acttab');
      if (!b) return;
      st.view = viewOf(b.getAttribute('data-av'));
      setUrl(); showView();
    });
    $('astLoanFind').addEventListener('input', function () { lo.find = this.value.trim().toLowerCase(); paintLoans(); });
    $('astDedMonth').addEventListener('change', function () { de.month = this.value; loadDed(); });
    $('astDedCopy').addEventListener('click', function () { dedCopy(this); });
    $('astDedDown').addEventListener('click', dedDown);
    $('astBills').addEventListener('click', function () { st.view = 'bills'; setUrl(); showView(); });
    $('astBillBack').addEventListener('click', function () { st.view = 'register'; setUrl(); showView(); });
    $('astBillRead').addEventListener('click', function () { readBills(this); });
    $('astBillTake').addEventListener('click', takeBills);
    $('astBillAll').addEventListener('change', function () {
      var on = this.checked;
      bl.picked = {};
      if (on) ((bl.d && bl.d.rows) || []).forEach(function (r) { if (r.match) bl.picked[r.id] = r; });
      paintBills();
    });
    window.addEventListener('popstate', function () { if ($('teamAssetsPane') && !$('teamAssetsPane').hidden) enter(); });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#teamAssetsPane .team-act')) shutMenus(); });
    if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutMenus);
  }
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#teamAssetsPane .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#teamAssetsPane .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function enter() {
    wire();
    var q = new URLSearchParams(location.search);
    st.open = q.get('asset') || null;
    st.report = q.get('report') || null;
    st.view = viewOf(q.get('aview'));
    if (st.view === 'bills' && !may('manage')) st.view = 'register';
    $('astAdd').hidden = !may('work');
    if (st.view !== 'register' && !st.open && !st.report) { showView(); return; }
    load();
  }
  function urlState() {
    return { aview: st.view !== 'register' && !st.open && !st.report ? st.view : '', asset: st.report ? '' : st.open || '', report: st.report || '' };
  }
  /* The two views (Register, Loans) under their strip; an open record
     holds the pane alone. */
  function strip() {
    Array.prototype.forEach.call(document.querySelectorAll('#astViews .acttab'), function (b) {
      var me = b.getAttribute('data-av') === st.view;
      b.classList.toggle('is-on', me);
      b.setAttribute('aria-pressed', String(me));
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('astViews'));
  }
  function showView() {
    if (st.report) { openReport(st.report); return; }
    if (st.open) { openRec(st.open); return; }
    hideViews();
    $('astViewsBox').hidden = false; $('astRec').hidden = true;
    strip();
    if (st.view === 'loans') { $('astLoanView').hidden = false; loadLoans(); return; }
    if (st.view === 'deductions') { $('astDedView').hidden = false; loadDed(); return; }
    if (st.view === 'check') { $('astChkView').hidden = false; loadCheck(); return; }
    if (st.view === 'bills') { $('astViewsBox').hidden = true; $('astBillView').hidden = false; loadBills(); return; }
    paint();
  }
  function setUrl() { if (bridge.setUrl) bridge.setUrl(); }
  function pushUrl() { if (bridge.pushUrl) bridge.pushUrl(); else setUrl(); }

  function load() {
    var box = $('astList');
    if (!st.rows) UI.skeleton(box, 4);
    return rpc('assets_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { st.rows = null; $('astTallies').hidden = true; UI.failLine(box, 'The assets', said(r), load); return; }
      st.rows = d.rows || []; st.types = d.types || []; st.people = d.people || []; st.suppliers = d.suppliers || [];
      st.terms = d.terms || null; st.nextRef = d.next_ref || ''; st.reports = d.reports || []; st.decideTwo = d.decide_two !== false;
      fillHeld();
      if (st.report) return openReport(st.report);
      if (st.open) return openRec(st.open);
      paint();
    });
  }
  function fillHeld() {
    var sel = $('astHeld'), names = {};
    st.rows.forEach(function (a) { if (a.holder) names[a.holder.member_id || a.holder.name] = a.holder.name; });
    var keep = st.fheld;
    sel.innerHTML = '<option value="">All people</option>' + Object.keys(names).sort(function (x, y) { return names[x].localeCompare(names[y]); })
      .map(function (k) { return '<option value="' + esc(k) + '">' + esc(names[k]) + '</option>'; }).join('');
    sel.value = names[keep] ? keep : '';
    st.fheld = sel.value;
  }
  function matches(a) {
    if (st.fstate && a.state !== st.fstate) return false;
    if (st.fheld && !(a.holder && (a.holder.member_id || a.holder.name) === st.fheld)) return false;
    if (!st.find) return true;
    return [a.name, a.ref, a.type, a.serial, a.location, a.holder && a.holder.name].join(' ').toLowerCase().indexOf(st.find) > -1;
  }
  function paintTallies() {
    var box = $('astTallies'), all = st.rows || [];
    box.hidden = !all.length;
    if (!all.length) return;
    var n = function (s) { return all.filter(function (a) { return a.state === s; }).length; };
    var valued = all.filter(function (a) { return a.value != null; });
    var val = valued.reduce(function (t, a) { return t + Number(a.value); }, 0), cost = valued.reduce(function (t, a) { return t + Number(a.cost || 0); }, 0);
    var waiting = all.filter(function (a) { return a.holder && !a.holder.acked_at; }).length;
    var reps = st.reports || [], owed = reps.reduce(function (t, r) { return t + Number(r.owed || 0); }, 0);
    var owers = {}; reps.forEach(function (r) { if (Number(r.owed) > 0) owers[r.member_id || r.name] = 1; });
    var cell = function (label, fig, line, warn) {
      return '<div class="tally-cell' + (warn ? ' is-warn' : '') + '"><span>' + esc(label) + '</span><b>' + esc(fig) + '</b>' + (line ? '<small>' + esc(line) + '</small>' : '') + '</div>';
    };
    box.innerHTML = '<div class="tally ast-tally">' +
      cell('Assets', String(all.length), n('assigned') + ' assigned · ' + n('available') + ' available') +
      cell('Current value', money(val), valued.length ? 'of ' + money(cost) : '') +
      cell('Waiting for acknowledgement', String(waiting), '', waiting > 0) +
      cell('Damage reports open', String(reps.length), '', false) +
      cell('Owed to the company', money(owed), Object.keys(owers).length ? plural(Object.keys(owers).length, 'colleague', 'colleagues') : '', false) + '</div>';
  }
  function paint() {
    var box = $('astList');
    if (st.view !== 'register') { showView(); return; }
    $('astViewsBox').hidden = false; strip();
    $('astLoanView').hidden = true; $('astDedView').hidden = true; $('astChkView').hidden = true; $('astBillView').hidden = true; $('astRegView').hidden = false;
    $('astRec').hidden = true; box.hidden = false; $('astBar').hidden = false;
    if (!st.picking) $('astBulk').hidden = true;
    /* A write set the rows aside: read them again before drawing. */
    if (!st.rows) { load(); return; }
    paintTallies();
    var all = st.rows, rows = all.filter(matches);
    $('astCount').textContent = !all.length ? '' : rows.length === all.length ? plural(all.length, 'asset', 'assets') : rows.length + ' of ' + all.length;
    $('astSelect').hidden = st.picking || !all.length || !may('manage');
    $('astBills').hidden = !may('manage') || !all.some(function (a) { return !a.bukku_bill; });
    paintBulk(rows);
    if (!all.length) { UI.emptyLine(box, 'No assets.', may('work') ? 'Add asset' : '', function () { openEdit(null, $('astAdd')); }); return; }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        st.find = ''; st.fstate = ''; st.fheld = ''; $('astFind').value = ''; $('astState').value = ''; $('astHeld').value = ''; paint();
      });
      return;
    }
    box.innerHTML = '';
    var G = window.ADspaceGroup, filtered = rows.length !== all.length;
    /* The open damage reports first, a card of their own (release 2). */
    if (!filtered && (st.reports || []).length) {
      box.appendChild(G.section({
        route: 'assets', key: 'reports', name: 'Damage reports', count: st.reports.length, shut: G.shut('assets', 'reports', false),
        table: function () {
          var t = G.table('svc-row ast-row prow', ['Damage report', 'Colleague', 'Owed', 'Status', '']);
          G.more(t, st.reports, 30, 'assets', reportRow);
          return t;
        }
      }));
    }
    GROUPS.forEach(function (g) {
      var mine = rows.filter(function (a) { return (a.grp || 'other') === g[0]; });
      if (!mine.length) return;
      box.appendChild(G.section({
        route: 'assets', key: g[0], name: g[1], count: mine.length, shut: !filtered && G.shut('assets', g[0], false),
        table: function () {
          var t = G.table('svc-row ast-row prow', ['Asset', 'Assigned to', 'Current value', 'Status', '']);
          G.more(t, mine, 30, 'assets', row);
          return t;
        }
      }));
    });
  }
  /* Select (the bar's rare act): the shared bulk bar, Delete drawn once an
     asset is ticked; one with history is never ticked. */
  function paintBulk(rows) {
    var bar = $('astBulk');
    bar.hidden = !st.picking;
    if (!st.picking) return;
    var free = (rows || []).filter(function (a) { return !a.used; }), n = Object.keys(st.picked).length;
    $('astBulkCount').textContent = n + ' selected';
    $('astBulkAll').checked = n > 0 && n === free.length;
    $('astBulkAll').indeterminate = n > 0 && n < free.length;
    $('astBulkAll').disabled = !free.length;
    $('astDel').hidden = !n;
  }
  function row(a) {
    var picking = st.picking, el = document.createElement(picking ? 'label' : 'button');
    if (!picking) el.type = 'button';
    el.className = 'svc-row ast-row prow' + (picking ? ' is-picking' : '') + (a.state === 'disposed' ? ' is-faded' : '');
    var meta = [a.ref, a.type, a.serial ? 'SN ' + a.serial : ''].filter(Boolean);
    var held = a.holder ? esc(a.holder.name) : a.disposal ? esc(DISP[a.disposal.how] + ' ' + day(a.disposal.on)) : '<span class="muted">—</span>';
    /* On a phone (`.prow`): the name over its reference and holder, the
       state on the name's line, the value under it. */
    el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(a.name) + '</b><small>' + esc(meta.join(' · ')) + '</small>' +
      '<small class="ast-who">' + (a.holder ? esc(a.holder.name) : '—') + '</small></span>' +
      '<span class="ast-held">' + held + '</span>' +
      '<span class="ast-val svc-amt pr-end">' + (a.value == null ? '<span class="muted">—</span>' : '<b>' + esc(money(a.value)) + '</b>') + '</span>' +
      '<span class="ast-state pr-state">' + chip(a) + '</span>' +
      (picking ? '<span class="ast-go pr-lead"><input type="checkbox" value="' + esc(a.id) + '"' + (st.picked[a.id] ? ' checked' : '') +
        (a.used ? ' disabled' : '') + ' aria-label="Select ' + esc(a.name) + '"></span>' : '<span class="ast-go">' + CHEV + '</span>');
    if (picking) {
      el.querySelector('input').addEventListener('change', function () {
        if (this.checked) st.picked[a.id] = a; else delete st.picked[a.id];
        paintBulk((st.rows || []).filter(matches));
      });
    } else {
      el.addEventListener('click', function () { st.open = a.id; pushUrl(); openRec(a.id); });
    }
    return el;
  }
  /* Delete several (Select): only assets nothing names may be ticked; each
     is deleted by its reference, one call an asset. */
  function delPicked() {
    var list = Object.keys(st.picked).map(function (k) { return st.picked[k]; });
    if (!list.length) return;
    window.ADspaceConfirm.ask({
      title: 'Delete ' + plural(list.length, 'asset', 'assets') + '?', tone: 'danger', go: 'Delete', wait: true,
      body: list.map(function (a) { return a.ref; }).join(', ') + ' will be deleted. This cannot be undone.',
      field: { label: 'Type ' + list.length + ' to confirm', match: String(list.length) }
    }, function () {
      return list.reduce(function (p, a) {
        return p.then(function (why) {
          if (why) return why;
          return rpc('asset_delete', { p_id: a.id, p_ref: a.ref }).then(function (r) {
            var d = r.data || {};
            return r.error || d.error ? a.ref + ': ' + said(r) : '';
          });
        });
      }, Promise.resolve('')).then(function (why) {
        st.picking = false; st.picked = {}; st.rows = null; load();
        if (!why) msg('astMsg', plural(list.length, 'asset', 'assets') + ' deleted.', 'ok');
        return why;
      });
    });
  }


  // ---- Team › Assets › Loans ------------------------------------------------
  /* Who holds each item and since when, then what came back in the last 30
     days (`asset_loans_list`); a row opens the item's record. */
  var lo = { d: null, find: '' };
  function loadLoans() {
    var box = $('astLoanList');
    if (!lo.d) UI.skeleton(box, 3);
    return rpc('asset_loans_list').then(function (r) {
      var d = r.data || {};
      if (st.view !== 'loans' || st.open) return;
      if (r.error || d.error) { lo.d = null; $('astLoanCount').textContent = ''; UI.failLine(box, 'The loans', said(r), loadLoans); return; }
      lo.d = d;
      paintLoans();
    });
  }
  function loanMatch(l) {
    return !lo.find || [l.asset, l.ref, l.type, l.location, l.name, l.returned_by].join(' ').toLowerCase().indexOf(lo.find) > -1;
  }
  function paintLoans() {
    var box = $('astLoanList'), d = lo.d;
    if (!d) return;
    var out = (d.out || []).filter(loanMatch), back = (d.back || []).filter(loanMatch), all = (d.out || []).length;
    $('astLoanCount').textContent = !all ? '' : out.length === all ? plural(all, 'item on loan', 'items on loan') : out.length + ' of ' + all + ' on loan';
    if (!(d.out || []).length && !(d.back || []).length) {
      UI.emptyLine(box, d.shared ? 'No items on loan.' : 'No shared equipment.', '', null);
      return;
    }
    if (!out.length && !back.length) {
      UI.emptyLine(box, 'No matches.', 'Clear search', function () { lo.find = ''; $('astLoanFind').value = ''; paintLoans(); });
      return;
    }
    box.innerHTML = '';
    var G = window.ADspaceGroup;
    [['out', 'On loan', out, 'Taken out'], ['back', 'Returned in the last 30 days', back, 'Returned']].forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(G.section({
        route: 'astloans', key: g[0], name: g[1], count: g[2].length, shut: g[0] === 'back' && G.shut('astloans', 'back', true),
        table: function () {
          var t = G.table('svc-row ast-row ast-lrow prow', ['Item', 'Taken out by', g[3], 'Status', '']);
          G.more(t, g[2], 30, 'astloans', loanListRow);
          return t;
        }
      }));
    });
  }
  function loanListRow(l) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'svc-row ast-row ast-lrow prow';
    var s = l.back_at ? ['Returned', 'is-off'] : l.late ? ['Overdue', 'is-danger'] : ['On loan', 'is-ok'];
    var when = l.back_at ? at(l.back_at) : at(l.out_at);
    var by = l.back_at && l.returned_by && l.returned_by !== l.name ? 'by ' + l.returned_by : '';
    el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(l.asset) + '</b><small>' + esc([l.ref, l.location].filter(Boolean).join(' · ')) + '</small>' +
      '<small class="ast-who">' + esc(l.name) + '</small></span>' +
      '<span class="ast-held">' + esc(l.name) + '</span>' +
      '<span class="ast-val pr-end"><span class="ast-when">' + esc(when) + '</span>' + (by ? '<small>' + esc(by) + '</small>' : '') + '</span>' +
      '<span class="ast-state pr-state"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></span>' +
      '<span class="ast-go">' + CHEV + '</span>';
    el.addEventListener('click', function () { st.open = l.asset_id; pushUrl(); openRec(l.asset_id); });
    return el;
  }

  // ---- Match Bukku bills (2026-12-06) ---------------------------------------
  /* docs/rules/assets.md, Match Bukku bills. */
  var bl = { d: null, picked: {}, reading: false };
  var SURE = { high: 'High', medium: 'Medium', low: 'Low' };
  var BILL_SAID = {
    denied: 'You do not have permission to match Bukku bills. Please ask an admin.',
    'needs-update': W.line.notYet, 'module-off': W.line.notYet,
    'bukku-not-set-up': W.line.bukkuNotSetUp,
    'bukku-token': W.line.bukkuDown,
    'bukku-unreachable': W.line.bukkuNoAnswer,
    'bukku-busy': W.line.bukkuBusy,
    'bukku-refused': W.line.bukkuRefused,
    'not-found': 'No Bukku bill has this number. Check the number, then try again.',
    'no-bill': 'This bill is no longer in Bukku. Read the bills from Bukku, then try again.',
    'moved-on': 'An asset has changed since, so the update cannot be undone. Edit the asset instead.',
    nothing: 'Tick the assets to update.',
    failed: 'The request failed. Please try again.'
  };
  function billSaid(d) {
    var m = d && d.error && typeof d.error === 'object' ? d.error.message || '' : '';
    if (m && /could not find|does not exist|schema cache/i.test(m)) return W.line.notYet;
    return (d && typeof d.error === 'string' && BILL_SAID[d.error]) || BILL_SAID.failed;
  }
  /* bukku-sync as the caller: its answer, or its refusal's code. */
  function bukkuCall(body) {
    return db.functions.invoke('bukku-sync', { body: body }).then(function (r) {
      if (r && r.data && r.data.error) return r.data;
      var API = window.ADspaceAPI;
      if (r && r.error && API && API.fnRefusal) return API.fnRefusal(r).then(function (code) { return { error: code || 'failed' }; });
      return (r && r.data) || { error: 'failed' };
    }).catch(function () { return { error: 'failed' }; });
  }
  function loadBills() {
    var box = $('astBillList');
    if (!bl.d) UI.skeleton(box, 4);
    return rpc('asset_bill_matches').then(function (r) {
      var d = r.data || {};
      if (st.view !== 'bills' || st.open) return;
      if (r.error || d.error) { bl.d = null; $('astBillCount').textContent = ''; UI.failLine(box, 'The bills', r.error ? said(r) : billSaid(d), loadBills); return; }
      bl.d = d;
      Object.keys(bl.picked).forEach(function (k) { if (!(d.rows || []).some(function (x) { return x.id === k && x.match; })) delete bl.picked[k]; });
      paintBills();
    });
  }
  function paintBills() {
    var box = $('astBillList'), d = bl.d;
    if (!d) return;
    var rows = d.rows || [], found = rows.filter(function (r) { return r.match; }), none = rows.filter(function (r) { return !r.match; });
    var n = Object.keys(bl.picked).length;
    $('astBillCount').textContent = d.bills ? plural(Number(d.bills), 'bill', 'bills') + ' read' : '';
    $('astBillCount').title = d.read_at ? 'Read from Bukku ' + at(d.read_at) : '';
    $('astBillBulk').hidden = !found.length;
    $('astBillN').textContent = n + ' selected';
    $('astBillAll').checked = n > 0 && n === found.length;
    $('astBillAll').indeterminate = n > 0 && n < found.length;
    $('astBillTake').hidden = !n;
    if (!d.bills) { UI.emptyLine(box, 'No bills.', 'Read from Bukku', function () { readBills($('astBillRead')); }); return; }
    if (!rows.length) { UI.emptyLine(box, 'Every asset has its Bukku bill.', '', null); return; }
    box.innerHTML = '';
    var G = window.ADspaceGroup;
    [['found', 'Bill found', found], ['none', 'No bill found', none]].forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(G.section({
        route: 'astbills', key: g[0], name: g[1], count: g[2].length, shut: g[0] === 'none' && G.shut('astbills', 'none', true),
        table: function () {
          var t = G.table('svc-row ast-row ast-brow prow', ['Asset', 'Bill', 'Item', 'Amount', 'Match', '']);
          G.more(t, g[2], 50, 'astbills', billRow);
          return t;
        }
      }));
    });
  }
  function billRow(r) {
    var m = r.match, el = document.createElement(m ? 'label' : 'div');
    el.className = 'svc-row ast-row ast-brow prow' + (m ? ' is-picking' : '');
    var line = m ? [m.description || '', m.quantity && Number(m.quantity) !== 1 ? Number(m.quantity) + ' × ' + money(m.unit_price, true) : ''].filter(Boolean).join(' · ') : '';
    el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(r.name) + '</b><small>' + esc([r.ref, r.cost != null ? money(r.cost, true) : ''].filter(Boolean).join(' · ')) + '</small>' +
      (m ? '<small class="ast-who">' + esc([m.number, day(m.date), m.supplier].filter(Boolean).join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="ast-held">' + (m ? esc(m.number || '') + '<small>' + esc([day(m.date), m.supplier].filter(Boolean).join(' · ')) + '</small>' : '<span class="muted">—</span>') + '</span>' +
      '<span class="ast-line">' + (m ? esc(line) : '') + '</span>' +
      '<span class="ast-val svc-amt pr-end">' + (m && m.amount != null ? '<b>' + esc(money(m.amount, true)) + '</b>' : '') + '</span>' +
      '<span class="ast-state pr-state">' + (m ? '<span class="chip">' + esc(SURE[m.sure] || '') + '</span>' : '') + '</span>' +
      (m ? '<span class="ast-go pr-lead"><input type="checkbox" value="' + esc(r.id) + '"' + (bl.picked[r.id] ? ' checked' : '') +
        ' aria-label="Use ' + esc(m.number || 'the bill') + ' for ' + esc(r.name) + '"></span>' : '<span class="ast-go"></span>');
    if (m) {
      el.querySelector('input').addEventListener('change', function () {
        if (this.checked) bl.picked[r.id] = r; else delete bl.picked[r.id];
        paintBills();
      });
    }
    return el;
  }
  function readBills(btn) {
    if (bl.reading) return;
    bl.reading = true; btn.disabled = true;
    var got = 0;
    var step = function () {
      return bukkuCall({ action: 'assetbills' }).then(function (d) {
        if (d.error) { bl.reading = false; btn.disabled = false; msg('astBillMsg', billSaid(d), 'err'); return; }
        got += Number(d.kept || 0);
        if (Number(d.left) > 0 && st.view === 'bills') {
          msg('astBillMsg', 'Reading bills from Bukku. ' + plural(got, 'bill', 'bills') + ' read so far.', '');
          return step();
        }
        bl.reading = false; btn.disabled = false;
        msg('astBillMsg', got ? 'Read ' + plural(got, 'bill', 'bills') + ' from Bukku.' : 'No new bills in Bukku.', 'ok');
        return loadBills();
      });
    };
    msg('astBillMsg', 'Reading bills from Bukku.', '');
    step();
  }
  function takeBills() {
    var list = Object.keys(bl.picked).map(function (k) { return bl.picked[k]; });
    if (!list.length) return;
    var btn = $('astBillTake');
    btn.disabled = true;
    rpc('asset_bill_take', { p_rows: list.map(function (r) { return { asset: r.id, bill: r.match.bill_id, line: r.match.line }; }) }).then(function (r) {
      btn.disabled = false;
      var d = r.data || {};
      if (r.error || d.error) { msg('astBillMsg', r.error ? said(r) : billSaid(d), 'err'); return; }
      bl.picked = {}; st.rows = null;
      msg('astBillMsg', '');
      loadBills().then(function () {
        if (bridge.undoHere) bridge.undoHere(plural(list.length, 'asset', 'assets') + ' updated from Bukku bills.', function () {
          rpc('asset_bill_undo', { p_rows: d.before || [] }).then(function (u) {
            var ud = u.data || {};
            if (u.error || ud.error) { msg('astBillMsg', u.error ? said(u) : ud.error === 'moved-on' && ud.ref ? ud.ref + ' has changed since, so the update cannot be undone. Edit the asset instead.' : billSaid(ud), 'err'); return; }
            st.rows = null;
            loadBills();
          });
        }, $('astBillMsg'));
      });
    });
  }
  function readBillInto(get, say, btn) {
    var num = String(get('bukku_bill').value || '').trim();
    if (!num) { say('Enter the Bukku bill number.', 'err'); return; }
    if (btn) btn.disabled = true;
    say('Reading the bill from Bukku.', '');
    bukkuCall({ action: 'assetbill', number: num }).then(function (d) {
      if (btn) btn.disabled = false;
      if (d.error || !d.bill) { say(billSaid(d.error ? d : { error: 'failed' }), 'err'); return; }
      var b = d.bill, done = [];
      var set = function (name, v) {
        var f = get(name);
        if (!f || v == null || v === '') return false;
        f.value = v;
        f.dispatchEvent(new Event('input', { bubbles: true }));
        f.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      };
      if (b.date && b.date <= today() && set('purchased_on', b.date)) done.push('purchase date');
      if (b.supplier_id && st.suppliers.some(function (x) { return x.id === b.supplier_id; }) && set('supplier_id', b.supplier_id)) done.push('supplier');
      var cost = get('cost');
      if (cost && !String(cost.value || '').trim()) {
        var words = String(get('name').value || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; });
        var best = null, score = 0;
        (b.lines || []).forEach(function (l) {
          var lw = String(l.description || '').toLowerCase(), k = words.filter(function (w) { return lw.indexOf(w) > -1; }).length;
          if (k > score) { score = k; best = l; }
        });
        if (!best && (b.lines || []).length === 1) best = b.lines[0];
        var amt = best ? (best.quantity && Number(best.quantity) > 1 && best.unit_price != null ? best.unit_price : best.amount) : null;
        if (amt != null && set('cost', Number(amt).toFixed(2))) done.push('cost');
      }
      say(done.length ? 'Added the ' + done.join(', ').replace(/, ([^,]*)$/, ' and $1') + ' from ' + (b.number || num) + '.' : (b.number || num) + ' has no details to add.', 'ok');
    });
  }

  // ---- The record -----------------------------------------------------------
  function openRec(id) {
    var rec = $('astRec');
    hideViews(); rec.hidden = false;
    if (!st.rec || st.rec.row.id !== id) UI.skeleton(rec, 4);
    return rpc('asset_get', { p_id: id }).then(function (r) {
      if (st.open !== id) return;
      var d = r.data || {};
      if (r.error || d.error) {
        if (d.error === 'not-found') { st.open = null; st.rec = null; setUrl(); showView(); msg('astMsg', SAID['not-found'], 'err'); return; }
        UI.failLine(rec, 'The asset', said(r), function () { openRec(id); });
        return;
      }
      st.rec = d;
      paintRec();
    });
  }
  function fact(label, value) {
    return '<div><dt>' + esc(label) + '</dt><dd' + (value ? '' : ' class="is-empty"') + '>' + (value || 'Not set') + '</dd></div>';
  }
  function holderRow(h) {
    var open = !h.returned_on;
    var line = open
      ? ['Since ' + day(h.handed_on), h.acked_at ? 'Acknowledged asset terms, version ' + h.terms_version + ', on ' + day(h.acked_at) : '',
         'Handed over in ' + COND[h.condition].toLowerCase() + ' condition', h.due_back ? 'Due back ' + day(h.due_back) : '']
      : [day(h.handed_on) + ' to ' + day(h.returned_on), 'Returned in ' + COND[h.return_condition].toLowerCase() + ' condition' + (h.received_by ? ', received by ' + h.received_by : ''),
         h.return_note || ''];
    var s = open ? (h.acked_at ? ['Acknowledged', 'is-ok'] : ['Waiting for acknowledgement', 'is-warn']) : ['Returned', 'is-off'];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(h.name) + '</b><small>' + esc(line.filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  /* A loan in the record's Scan history: who, out and back, its state. */
  function loanRow(l) {
    var s = l.back_at ? ['Returned', 'is-off'] : l.late ? ['Overdue', 'is-danger'] : ['On loan', 'is-ok'];
    var line = ['Taken out ' + at(l.out_at), l.back_at ? 'Returned ' + at(l.back_at) + (l.returned_by && l.returned_by !== l.name ? ' by ' + l.returned_by : '') : ''];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(l.name) + '</b><small>' + esc(line.filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  /* Mark returned, for when the QR sheet is out of reach; Undo where it
     happened, as a scan's return. */
  function loanBack(a) {
    rpc('asset_loan_return', { p_asset: a.id }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { msg('astRecMsg', said(r), 'err'); return; }
      st.rows = null; lo.d = null;
      var who = a.loan ? a.loan.name : '';
      openRec(a.id).then(function () {
        if (bridge.undoHere) bridge.undoHere(a.name + ' returned' + (who ? ' for ' + who : '') + '.', function () {
          rpc('scan_undo', { p_kind: 'return', p_ids: [a.id] }).then(function (u) {
            var ud = u.data || {};
            if (u.error || ud.error) { msg('astRecMsg', ud.error === 'moved-on' ? 'This can no longer be undone.' : said(u), 'err'); return; }
            st.rows = null; lo.d = null; openRec(a.id);
          });
        }, $('astRecMsg'));
      });
    });
  }
  function fileTile(f) {
    return '<span class="ast-file' + (f.removed_at ? ' is-off' : '') + '"><button class="btn btn-sm btn-quiet" type="button" data-a="file" data-id="' + esc(f.id) + '">' +
      (f.kind === 'receipt' ? FILE : CAM) + '<span>' + esc(f.name) + '</span></button>' +
      (may('work') ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions for ' + esc(f.name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" hidden role="menu"><button class="kmenu-item' + (f.removed_at ? '' : ' is-danger') + '" data-g="' + (f.removed_at ? '5' : '6') +
        '" type="button" role="menuitem" data-a="' + (f.removed_at ? 'unfile' : 'unfile-go') + '" data-id="' + esc(f.id) + '">' + (f.removed_at ? 'Restore' : 'Remove') + '</button></div></span>' : '') +
      '</span>';
  }
  function history(d) {
    var a = d.row, out = [];
    d.assignments.forEach(function (h) {
      out.push({ at: h.created_at, who: h.handed_by, what: 'Assigned to ' + h.name, key: a.id });
      if (h.acked_at) out.push({ at: h.acked_at, who: h.name, what: 'Acknowledged by ' + h.name, key: a.id });
      if (h.returned_on) out.push({ at: h.returned_on + 'T12:00:00', who: h.received_by, what: 'Returned by ' + h.name, key: a.id,
        detail: COND[h.return_condition] + (h.return_note ? ' · ' + h.return_note : '') });
    });
    (d.loans || []).forEach(function (l) {
      out.push({ at: l.out_at, who: l.name, what: 'Taken out by ' + l.name, key: a.id });
      if (l.back_at) out.push({ at: l.back_at, who: l.returned_by, key: a.id,
        what: l.returned_by && l.returned_by !== l.name ? 'Returned by ' + l.returned_by + ' for ' + l.name : 'Returned by ' + (l.returned_by || l.name) });
    });
    recHistory(d, a, out);
    out.push({ at: a.created_at, who: a.made_by, what: a.cost != null ? 'Added at ' + money(a.cost) : 'Added', key: a.id });
    return out.sort(function (x, y) { return String(y.at).localeCompare(String(x.at)); });
  }
  function nextStep(a) {
    if (a.loan) return '<p class="railnote">With ' + esc(a.loan.name) + ' since ' + esc(at(a.loan.out_at)) + '.</p>' +
      (may('work') ? '<button class="btn ast-next" type="button" data-a="loanback">Mark returned</button>' : '');
    if (a.state === 'disposed') return '<p class="railnote">' + esc(DISP[a.disposal.how] + ' on ' + day(a.disposal.on)) + '.</p>' +
      (may('work') ? '<button class="btn ast-next" type="button" data-a="unbin">Revert</button>' : '');
    if (a.state === 'in_repair' && a.repair) return '<p class="railnote">' + esc('With ' + (a.repair.supplier || 'the repairer') + (a.repair.back_by ? ', due back ' + day(a.repair.back_by) : '') + '.' +
      '') + '</p>' +
      (may('work') ? '<button class="btn btn-primary ast-next" type="button" data-a="fixed">Mark repaired</button>' : '');
    if (!may('work')) return '';
    if (a.state === 'available') return '<p class="railnote">Available to assign.</p><button class="btn btn-primary ast-next" type="button" data-a="assign">' + PLUS + 'Assign</button>';
    if (a.holder && !a.holder.acked_at) return '<p class="railnote">Waiting for ' + esc(a.holder.name) + ' to acknowledge it in My records.</p>';
    if (a.holder) return '<p class="railnote">Assigned to ' + esc(a.holder.name) + (a.holder.due_back ? ' until ' + esc(day(a.holder.due_back)) : '') + '.</p>';
    return '';
  }
  function paintRec() {
    var d = st.rec, a = d.row, rec = $('astRec'), work = may('work');
    /* An asset is received back by someone other than its holder, Full
       control aside (`own`). */
    var mineHeld = Boolean(a.holder && a.holder.member_id && a.holder.member_id === selfId() && !may('manage'));
    var menu = (work ? '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-a="edit">Edit</button>' +
        (a.state === 'available' ? '<button class="kmenu-item" data-g="3" type="button" role="menuitem" data-a="assign">Assign</button>'
          : a.state === 'disposed' || (!a.holder && !a.loan) ? ''
          : a.loan ? '<button class="kmenu-item" data-g="3" type="button" role="menuitem" data-a="loanback">Mark returned</button>'
          : mineHeld ? '' : '<button class="kmenu-item" data-g="3" type="button" role="menuitem" data-a="return">Return asset</button>') : '') +
      (work && a.state !== 'disposed' ? '<button class="kmenu-item" data-g="4" type="button" role="menuitem" data-a="report">Report damage</button>' : '') +
      (work && a.state !== 'disposed' && a.state !== 'in_repair' && !a.loan ? '<button class="kmenu-item" data-g="4" type="button" role="menuitem" data-a="repair">Send for repair</button>' : '') +
      (work && a.state === 'disposed' ? '<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-a="unbin">Revert disposal</button>' : '') +
      (work && !a.holder && !a.loan && a.state !== 'disposed' && a.state !== 'in_repair' ? '<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-a="dispose">Dispose</button>' : '') +
      (!a.used && may('manage') ? '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="delete" data-need="team.assets:manage">Delete</button>' : '');
    var files = d.files.filter(function (f) { return !f.removed_at || work; });
    var open = d.assignments.filter(function (h) { return !h.returned_on; })[0];
    var details = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>Purchase and details</h2></div>' +
        (work ? '<button class="iconbtn" type="button" data-a="edit" aria-label="Edit purchase and details" title="Edit">' + PEN + '</button>' : '') + '</div>' +
        '<dl class="facts ast-facts">' + fact('Supplier', a.supplier ? esc(a.supplier) : '') + fact('Purchase date', esc(day(a.purchased_on))) +
          fact('Cost', a.cost != null ? esc(money(a.cost, true)) : '') + fact('Serial', esc(a.serial || '')) +
          fact('Warranty until', esc(day(a.warranty_until))) + fact('Condition', esc(COND[a.condition] || '')) +
          fact('Location', esc(a.location || '')) + fact('Bukku bill', esc(a.bukku_bill || '')) +
          (a.note ? fact('Note', esc(a.note)) : '') + '</dl>' +
        '<div class="ast-files">' + files.map(fileTile).join('') +
          (work ? '<button class="btn btn-sm btn-quiet" type="button" data-a="addfile">' + PLUS + 'Add receipt or photo</button>' : '') + '</div></section>';
    var holders = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>Assignments</h2>' +
        (d.assignments.length ? '<span class="tab-n">' + d.assignments.length + '</span>' : '') + '</div>' +
        (work && !a.loan ? open ? (mineHeld ? '' : '<button class="btn btn-sm btn-quiet" type="button" data-a="return">' + RET + 'Return asset</button>')
          : a.state === 'available' ? '<button class="btn btn-sm btn-quiet" type="button" data-a="assign">' + PLUS + 'Assign</button>' : '' : '') + '</div>' +
        (d.assignments.length ? '<div class="ast-holds">' + d.assignments.map(holderRow).join('') + '</div>' : '<p class="empty">Not assigned yet.</p>') + '</section>';
    var loans = d.loans || [];
    var scans = a.grp === 'gear' || loans.length ? '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>Scan history</h2>' +
        (loans.length ? '<span class="tab-n">' + loans.length + '</span>' : '') + '</div>' +
'</div>' +
        (loans.length ? '<div class="ast-holds">' + loans.map(loanRow).join('') + '</div>' : '<p class="empty">Not taken out.</p>') + '</section>' : '';
    var hist = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>History</h2></div></div><div class="ast-log" id="astLog"></div></section>';
    var value = '<div class="railblock"><h3 class="railtitle">Value</h3><dl class="railmoney">' +
        '<div><dt>Cost</dt><dd>' + (a.cost != null ? esc(money(a.cost, true)) : '—') + '</dd></div>' +
        '<div><dt>Useful life</dt><dd>' + (a.life ? esc(plural(a.life, 'year', 'years')) : 'No value') + '</dd></div>' +
        (Number(d.spent) > 0 ? '<div><dt>Spent on repairs</dt><dd>' + esc(money(d.spent, true)) + '</dd></div>' : '') +
        '<div class="is-total"><dt>Current value</dt><dd>' + (a.value != null ? esc(money(a.value, true)) : '—') + '</dd></div></dl></div>';
    var next = nextStep(a);
    rec.innerHTML = '<button class="backlink" type="button" data-a="back">' + BACK + 'Back</button>' +
      '<section class="panel rec-head ast-head"><div class="rec-id is-nomark">' +
        '<div class="rec-who"><div class="rec-name"><h2>' + esc(a.name) + '</h2></div><p class="rec-id-meta">' +
          [a.ref, a.type, a.holder ? 'Assigned to ' + a.holder.name : a.loan ? 'With ' + a.loan.name : ''].filter(Boolean).map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') + '</p></div>' +
        '<div class="rec-ctl">' + chip(a) + (menu ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions" aria-expanded="false">' + DOTS +
          '</button><div class="kmenu" hidden role="menu">' + menu + '</div></span>' : '') + '</div></div></section>' +
      '<div class="rec ast-body"><div class="rec-panes"><div class="msg" id="astRecMsg"></div><div class="rec-pane">' + details + holders + recParts(d, a, work) + scans + hist + '</div></div>' +
      '<aside class="rec-rail" aria-label="Asset value">' + value + (next ? '<div class="railblock"><h3 class="railtitle">Next step</h3>' + next + '</div>' : '') + '</aside></div>';
    if (window.ADspaceRecords) window.ADspaceRecords.paint($('astLog'), history(d), { empty: 'No entries.' });
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(rec);
    Array.prototype.forEach.call(rec.querySelectorAll('.kmenu'), function (m) { if (window.ADspaceMenu.tidy) window.ADspaceMenu.tidy(m); });
    wireRec();
  }
  function wireRec() {
    var rec = $('astRec'), a = st.rec.row;
    Array.prototype.forEach.call(rec.querySelectorAll('[data-a]'), function (b) {
      b.addEventListener('click', function (e) {
        var k = b.getAttribute('data-a');
        e.stopPropagation();
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          shutMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
          return;
        }
        shutMenus();
        if (k === 'back') { st.open = null; st.rec = null; setUrl(); showView(); window.ADspaceChrome.scrollTo(0); }
        if (k === 'edit') openEdit(a, b);
        if (k === 'assign') openAssign({ asset: a, done: function () { openRec(a.id); } });
        if (k === 'return') openReturn(st.rec.assignments.filter(function (h) { return !h.returned_on; })[0], a, b);
        if (k === 'delete') delOne(a);
        if (k === 'loanback') loanBack(a);
        if (k === 'addfile') addFile(a, b);
        if (k === 'file') openFile(b.getAttribute('data-id'), b);
        if (k === 'unfile-go' || k === 'unfile') fileRemove(b.getAttribute('data-id'), k === 'unfile-go');
        if (k === 'report') openReportSheet({ asset: a, done: function () { openRec(a.id); } });
        if (k === 'openrep') openReportAt(b.getAttribute('data-id'));
        if (k === 'repair') openRepair(a, null);
        if (k === 'repedit') openRepair(a, (st.rec.repairs || []).filter(function (x) { return x.id === b.getAttribute('data-id'); })[0]);
        if (k === 'fixed') markFixed(a, b.getAttribute('data-id'));
        if (k === 'repdel') delRepair(a, b.getAttribute('data-id'));
        if (k === 'dispose') openDispose(a);
        if (k === 'unbin') unbin(a);
      });
    });
  }
  function delOne(a) {
    window.ADspaceConfirm.ask({
      title: 'Delete asset?', tone: 'danger', go: 'Delete', wait: true,
      body: a.ref + ' · ' + a.name + ' and its files will be deleted. This cannot be undone.',
      field: { label: 'Type the reference to confirm', match: a.ref }
    }, function (v) {
      return rpc('asset_delete', { p_id: a.id, p_ref: v }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        st.open = null; st.rec = null; st.rows = null; setUrl(); load();
        msg('astMsg', a.ref + ' deleted.', 'ok');
        return '';
      });
    });
  }


  // ---- Release 2: damage reports, repairs, disposal ------------------------------
  /* A file picked in a sheet goes up at once, under the asset's own private
     folder (sign-upload asks `asset_file_may`: Edit, or the colleague holding
     it); the sheet's act joins it by its id. */
  function upload(assetId, f, kind) {
    var ext = /pdf$/i.test(f.type) ? 'pdf' : /png$/i.test(f.type) ? 'png' : 'jpg';
    if (f.size > 10 * 1024 * 1024) return Promise.reject(new Error('Choose a file of 10 MB at most.'));
    var cfg = window.ADSPACE_CONFIG || {};
    return db.functions.invoke((cfg.s3 && cfg.s3.functionName) || 'sign-upload', { body: { purpose: 'asset', assetId: assetId, ext: ext, size: f.size } }).then(function (r) {
      if (r.error || !r.data || !r.data.uploadUrl) throw new Error(SAID.denied);
      return fetch(r.data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': r.data.contentType }, body: f }).then(function (res) {
        if (!res.ok) throw new Error('The file could not be saved. Please try again.');
        return rpc('asset_file_add', { p_asset: assetId, p_kind: kind || (ext === 'pdf' ? 'receipt' : 'photo'), p_key: r.data.key, p_name: f.name, p_size: f.size });
      });
    }).then(function (x) {
      var d = (x && x.data) || {};
      if (!x || x.error || d.error) throw new Error(said(x));
      return d.id;
    });
  }
  /* A sheet's file field: its act picks files and says how many are added;
     `ids` keeps them for the sheet's answer. */
  function fileField(label, word, ids, assetOf, kind, note) {
    return { name: '__files', label: label, type: 'hidden', required: false, note: note,
      act: [word, function (get, say, btn) {
        var aid = assetOf(get);
        if (!aid) { say('Choose an asset first.', 'err'); return; }
        var pick = document.createElement('input');
        pick.type = 'file'; pick.multiple = true; pick.accept = 'image/jpeg,image/png,application/pdf';
        pick.addEventListener('change', function () {
          var list = Array.prototype.slice.call(pick.files || []);
          if (!list.length) return;
          btn.disabled = true; say('Adding…');
          list.reduce(function (p, f) { return p.then(function () { return upload(aid, f, kind).then(function (fid) { ids.push(fid); }); }); }, Promise.resolve())
            .then(function () { btn.disabled = false; say(plural(ids.length, 'file', 'files') + ' added.', 'ok'); })
            .catch(function (e) { btn.disabled = false; say((e && e.message) || 'The file could not be saved. Please try again.', 'err'); });
        });
        pick.click();
      }] };
  }
  function rchip(r) {
    var s = RSTATE[r.state] || RSTATE.reported;
    return '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>';
  }
  function decisionWords(x) {
    if (!x) return '';
    if (x.outcome !== 'pays') return OUT[x.outcome] || '';
    return 'Colleague pays ' + money(x.amount, true);
  }
  function decisionLine(x) {
    if (!x || x.outcome !== 'pays') return x && x.cause ? CAUSE[x.cause] : '';
    return [CAUSE[x.cause], Number(x.pct) + '% of ' + money(x.cost, true),
      x.how === 'salary' ? 'Salary deduction over ' + plural(x.months, 'month', 'months') : 'One payment'].filter(Boolean).join(' · ');
  }
  /* A report as a row of the register's Damage reports card and the record's
     part: the asset over its reference and kind, the colleague, what is owed. */
  function reportRow(r) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'svc-row ast-row ast-reprow prow';
    el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(r.asset) + '</b><small>' + esc([r.ref, KINDW[r.kind], day(r.happened_on)].join(' · ')) + '</small>' +
      '<small class="ast-who">' + esc(r.name) + '</small></span>' +
      '<span class="ast-held">' + esc(r.name) + '</span>' +
      '<span class="ast-val svc-amt pr-end">' + (r.owed > 0 ? '<b>' + esc(money(r.owed)) + '</b>' : '<span class="muted">—</span>') + '</span>' +
      '<span class="ast-state pr-state">' + rchip(r) + '</span><span class="ast-go">' + CHEV + '</span>';
    el.addEventListener('click', function () { openReportAt(r.id); });
    return el;
  }
  function openReportAt(id) { st.report = id; pushUrl(); openReport(id); }
  function partHead(title, n, act) {
    return '<div class="viewhead"><div class="headmark"><h2>' + esc(title) + '</h2>' + (n ? '<span class="tab-n">' + esc(n) + '</span>' : '') + '</div>' + (act || '') + '</div>';
  }
  function quiet(k, glyph, word, extra) {
    return '<button class="btn btn-sm btn-quiet" type="button" data-a="' + k + '"' + (extra || '') + '>' + (glyph || '') + esc(word) + '</button>';
  }
  /* The record's Damage reports, Repairs and servicing, and Disposal parts. */
  function recParts(d, a, work) {
    var reps = d.reports || [], fix = d.repairs || [], gone = d.disposals || [];
    var held = a.holder ? a.holder.member_id : a.loan ? a.loan.member_id : null;
    var out = '<section class="rec-part ast-part">' + partHead('Damage reports', reps.length,
        work && a.state !== 'disposed' ? quiet('report', PLUS, 'Report damage') : '') +
      (reps.length ? '<div class="ast-holds">' + reps.map(function (r) {
        return '<button class="ast-hold ast-holdbtn" type="button" data-a="openrep" data-id="' + esc(r.id) + '"><span class="ast-hold-who"><b>' + esc(KINDW[r.kind]) + ' · ' + esc(r.name) + '</b><small>' +
          esc([r.ref, day(r.happened_on), r.final ? decisionWords(r.final) : ''].filter(Boolean).join(' · ')) + '</small></span>' + rchip(r) + '</button>';
      }).join('') + '</div>' : '<p class="empty">No damage reported.</p>') + '</section>';
    out += '<section class="rec-part ast-part">' + partHead('Repairs and servicing', fix.length,
        work && a.state !== 'disposed' && a.state !== 'in_repair' && !a.loan ? quiet('repair', PLUS, 'Send for repair') : '') +
      (fix.length ? '<div class="ast-holds">' + fix.map(function (x) {
        var s = x.done_on ? ['Done', 'is-off'] : ['In repair', 'is-warn'];
        var line = [x.why === 'damage' && x.report_ref ? 'From ' + x.report_ref : WHYW[x.why], x.supplier,
          x.done_on ? day(x.sent_on) + ' to ' + day(x.done_on) : day(x.sent_on) + (x.back_by ? ', back by ' + day(x.back_by) : '')].filter(Boolean);
        var menu = work ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions for this repair" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" hidden role="menu">' + (x.done_on ? '' : '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-a="fixed" data-id="' + esc(x.id) + '">Mark repaired</button>') +
          '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-a="repedit" data-id="' + esc(x.id) + '">Edit</button>' +
          (may('manage') ? '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="repdel" data-id="' + esc(x.id) + '" data-need="team.assets:manage">Delete</button>' : '') +
          '</div></span>' : '';
        return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(WHYW[x.why]) + '</b><small>' + esc(line.join(' · ')) + '</small></span>' +
          '<span class="ast-hold-end"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span><span class="ast-sum">' + (x.cost != null ? esc(money(x.cost, true)) : '—') + '</span>' + menu + '</span></div>';
      }).join('') + '<div class="ast-hold ast-total"><span class="ast-hold-who"><b>Spent on repairs</b></span><span class="ast-sum">' + esc(money(d.spent || 0, true)) + '</span></div></div>'
        : '<p class="empty">No repairs.</p>') + '</section>';
    if (gone.length) {
      out += '<section class="rec-part ast-part">' + partHead('Disposal', '', work && a.disposal ? quiet('unbin', RET, 'Revert') : '') +
        '<div class="ast-holds">' + gone.map(function (x) {
          var gain = x.received != null && x.value_then != null ? Number(x.received) - Number(x.value_then) : null;
          var line = [day(x.on), 'Value at disposal ' + money(x.value_then || 0, true), x.received != null ? 'received ' + money(x.received, true) : '',
            gain == null ? '' : gain >= 0 ? money(gain, true) + ' gain' : money(-gain, true) + ' loss', x.note || ''].filter(Boolean);
          return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(DISP[x.how]) + '</b><small>' + esc(line.join(' · ')) + '</small></span>' +
            '<span class="chip-state ' + (x.reverted_at ? 'is-off">Reverted' : 'is-off">Disposed') + '</span></div>';
        }).join('') + '</div></section>';
    }
    void held;
    return out;
  }
  function recHistory(d, a, out) {
    (d.reports || []).forEach(function (r) { out.push({ at: r.created_at, who: r.made_by, what: KINDW[r.kind] + ' reported: ' + r.ref, key: a.id }); });
    (d.repairs || []).forEach(function (x) {
      out.push({ at: x.created_at, who: x.made_by, what: 'Sent for repair to ' + (x.supplier || 'a repairer'), key: a.id });
      if (x.done_on) out.push({ at: x.done_on + 'T12:00:00', who: '', what: 'Repaired', key: a.id });
    });
    (d.disposals || []).forEach(function (x) {
      out.push({ at: x.created_at, who: x.made_by, what: DISP[x.how], key: a.id });
      if (x.reverted_at) out.push({ at: x.reverted_at, who: x.reverted_by, what: 'Disposal reverted', key: a.id });
    });
  }

  /* Report damage or loss: from an asset's record (the asset given, its
     holder the colleague), from the register (both chosen), or a return in
     poor condition (`o.from`). */
  function openReportSheet(o) {
    var a = o.asset, ids = [];
    var held = (st.rows || []).filter(function (x) { return x.state !== 'disposed'; });
    var who = a && (a.holder || a.loan) ? (a.holder || a.loan).member_id : '';
    window.ADspaceConfirm.ask({
      title: 'Report damage or loss', go: 'Send report', wait: true,
      body: a ? a.name + ' · ' + a.ref : '',
      fields: [
        a ? null : { name: 'asset', label: 'Asset', choices: [['', 'Choose an asset']].concat(held.map(function (x) { return [x.id, x.name + ' · ' + x.ref]; })) },
        { name: 'member', label: 'Colleague', choices: [['', 'Choose a colleague']].concat(st.people.map(function (p) { return [p.id, p.name]; })), value: who },
        { name: 'kind', label: 'What happened', choices: KIND_CHOICES, seg: true, value: 'damaged' },
        { name: 'on', label: 'On', type: 'date', value: today(), max: today() },
        { name: 'what', label: 'Details', rows: 3 },
        fileField('Photos', 'Add photos', ids, function (get) { return a ? a.id : get('asset') && get('asset').value; }, 'damage', 'For a theft, add the police report.')
      ].filter(Boolean),
      check: function (x) { return x.asset === '' ? 'Choose an asset.' : !x.member ? SAID['bad-colleague'] : x.kind === 'stolen' && !ids.length ? SAID['police-needed'] : ''; }
    }, function (x) {
      return rpc('asset_report_add', { p_asset: a ? a.id : x.asset, p_member: x.member, p_kind: x.kind, p_on: x.on, p_what: x.what, p_files: ids, p_assignment: null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        st.rows = null;
        msg(o.host || 'astRecMsg', d.ref + ' sent to HR.', 'ok');
        if (o.done) o.done(d);
        return '';
      });
    });
  }

  // ---- A damage report's record -------------------------------------------------
  function openReport(id) {
    var rec = $('astRec');
    hideViews(); rec.hidden = false;
    if (!st.rep || st.rep.row.id !== id) UI.skeleton(rec, 4);
    return rpc('asset_report_get', { p_id: id }).then(function (r) {
      if (st.report !== id) return;
      var d = r.data || {};
      if (r.error || d.error) {
        if (d.error === 'not-found') { st.report = null; st.rep = null; setUrl(); showView(); msg('astMsg', SAID['rep-gone'], 'err'); return; }
        UI.failLine(rec, 'The damage report', said(r), function () { openReport(id); });
        return;
      }
      st.rep = d;
      paintReport();
    });
  }
  function box(title, x, by, tag) {
    if (!x) return '<div class="ast-box is-empty"><h4>' + esc(title) + '</h4><p class="muted">' + esc(by) + '</p></div>';
    return '<div class="ast-box"><h4>' + esc(title) + (tag ? ' <span class="chip">' + esc(tag) + '</span>' : '') + '</h4><p>' + esc(decisionWords(x)) + '</p>' +
      (decisionLine(x) ? '<p class="sub">' + esc(decisionLine(x)) + '</p>' : '') + (x.note ? '<p class="sub">' + esc(x.note) + '</p>' : '') +
      '<p class="sub">' + esc([x.by, day(x.at)].filter(Boolean).join(' · ')) + '</p></div>';
  }
  function track(r, two) {
    var steps = [['Reported', day(r.created_at)]];
    if (two) steps.push(['HR recommends', r.rec ? day(r.rec.at) : '']);
    steps.push(['Admin decides', r.final ? day(r.final.at) : '']);
    var pays = r.final && r.final.amount > 0;
    if (!r.final || pays) steps.push(['Accepted', r.accepted_at ? day(r.accepted_at) : '']);
    if (!r.final || pays) steps.push(['Payment in progress', pays && r.paid > 0 ? money(r.paid) + ' of ' + money(r.final.amount) : '']);
    steps.push(['Closed', r.state === 'closed' ? 'Nothing owed' : '']);
    var done = { Reported: true, 'HR recommends': !!r.rec || !!r.final, 'Admin decides': !!r.final, Accepted: !!r.accepted_at || (r.final && r.paid > 0),
      Settling: r.state === 'closed', Closed: r.state === 'closed' };
    var now = false;
    return '<ol class="ast-track">' + steps.map(function (s) {
      var cls = done[s[0]] ? 'is-done' : now ? 'is-todo' : 'is-now';
      if (!done[s[0]]) now = true;
      return '<li class="' + cls + '"><b>' + esc(s[0]) + '</b>' + (s[1] ? '<small>' + esc(s[1]) + '</small>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function paintReport() {
    var d = st.rep, r = d.row, a = d.asset || {}, rec = $('astRec'), self = !!r.member_id && r.member_id === selfId();
    var work = may('work'), boss = may('manage'), settle = work && !self, decide = boss && !self;
    var undecided = !r.final, two = d.decide_two;
    /* Two steps are two colleagues: who recommended does not decide. */
    if (two && r.rec && r.rec.by_id && r.rec.by_id === selfId()) decide = false;
    var paid = (r.lines || []).some(function (l) { return l.done_at; });
    var menu = (work && undecided && (!self || boss) ? '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-a="redit">Edit</button>' : '') +
      (boss && r.state === 'reported' && !(r.rounds || []).length && !(d.repairs || []).length ?
        '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="rdel" data-need="team.assets:manage">Delete</button>' : '');
    var files = (d.files || []).filter(function (f) { return !f.removed_at; });
    var what = '<section class="rec-part ast-part">' + partHead('What happened') +
      '<p class="ast-text">' + esc(r.what) + '</p>' +
      '<dl class="facts ast-facts">' + fact('Type', esc(KINDW[r.kind])) + fact('Happened on', esc(day(r.happened_on))) +
        fact('Reported by', esc(r.made_by || '')) + fact('About', esc(r.name)) + '</dl>' +
      (files.length ? '<div class="ast-files">' + files.map(function (f) {
        return '<button class="btn btn-sm btn-quiet" type="button" data-a="file" data-id="' + esc(f.id) + '">' + (f.kind === 'police' || /\.pdf$/i.test(f.name) ? FILE : CAM) + '<span>' + esc(f.name) + '</span></button>';
      }).join('') + '</div>' : '') + '</section>';
    var acts = '';
    if (undecided && settle && two) acts += quiet('recommend', '', r.rec ? 'Change recommendation' : 'Recommend');
    if (!undecided && boss && !paid) acts += quiet('revert', RET, 'Revert');
    var answer = r.accepted_at ? '<div class="ast-holds"><div class="ast-hold"><span class="ast-hold-who"><b>' + esc(r.name) + ' accepted</b><small>' +
        esc(r.consent_words + ' Signed ' + r.consent_name + ' · ' + day(r.accepted_at)) + '</small></span><span class="chip-state is-ok">Accepted</span></div></div>'
      : r.state === 'decided' ? '<p class="railnote">Waiting for ' + esc(r.name) + ' to accept or dispute by ' + esc(day(r.until)) + '.</p>' : '';
    var rounds = (r.rounds || []).map(function (x) {
      return '<div class="ast-hold"><span class="ast-hold-who"><b>Disputed by ' + esc(r.name) + '</b><small>' +
        esc([day(x.disputed_at), x.reason, x.final ? 'was: ' + decisionWords(x.final) : ''].filter(Boolean).join(' · ')) + '</small></span><span class="chip-state is-danger">Disputed</span></div>';
    }).join('');
    var decision = '<section class="rec-part ast-part">' + partHead('Decision', '', acts) +
      '<div class="ast-decide">' + (two ? box('HR recommends', r.rec, 'Not recommended') : '') +
        box('Final decision', r.final, undecided ? 'Not decided' : '', r.final ? (r.as_rec ? 'As HR recommended' : two && r.rec ? 'Changed' : '') : '') + '</div>' +
      answer + (rounds ? '<div class="ast-holds">' + rounds + '</div>' : '') + '</section>';
    var lines = r.lines || [];
    var lastPay = lines.filter(function (l) { return l.kind === 'payment'; }).pop();
    var pays = lines.length ? '<section class="rec-part ast-part">' + partHead('Payments', lines.filter(function (l) { return l.done_at; }).length + ' of ' + lines.length) +
      '<div class="ast-holds">' + lines.map(function (l) {
        var t = l.kind === 'salary' ? monthWord(l.month) + ' salary' : 'Payment on ' + day(l.paid_on);
        var sub = l.done_at ? (l.kind === 'salary' ? 'Deducted · marked by ' + (l.done_by || '') + ' · ' + day(l.done_at) : 'Recorded by ' + (l.done_by || '') + (l.note ? ' · ' + l.note : '')) : 'Due';
        return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(t) + (l.kind === 'salary' ? ' · ' + l.n + ' of ' + l.of_n : '') + '</b><small>' + esc(sub) + '</small></span>' +
          '<span class="ast-hold-end"><span class="ast-sum">' + esc(money(l.amount, true)) + '</span>' +
          (work && lastPay && l.id === lastPay.id ? '<button class="btn btn-sm btn-quiet" type="button" data-a="payundo" data-id="' + esc(l.id) + '">Undo</button>' : '') + '</span></div>';
      }).join('') + '</div></section>' : '';
    var owed = r.final && r.final.amount > 0 ? '<div class="railblock"><h3 class="railtitle">Still owed</h3><p class="ast-big">' + esc(money(r.owed, true)) + '</p>' +
        '<p class="railnote">of ' + esc(money(r.final.amount, true)) + nextDue(lines) + '</p>' +
        (settle && r.owed > 0 && r.accepted_at ? '<button class="btn btn-primary ast-next" type="button" data-a="pay">Record payment</button>' : '') + '</div>' : '';
    var next = '';
    if (undecided && two && !r.rec && settle) next = '<p class="railnote">HR will recommend what happens next.</p><button class="btn btn-primary ast-next" type="button" data-a="recommend">Recommend</button>';
    else if (undecided && (r.rec || !two) && decide) next = '<p class="railnote">' + (r.rec ? 'HR has recommended. Confirm or change it.' : 'Decide what happens next.') + '</p><button class="btn btn-primary ast-next" type="button" data-a="decide">Decide</button>';
    else if (undecided && r.rec) next = '<p class="railnote">' + (boss && !self ? 'Waiting for another admin to decide.' : 'Waiting for an admin to decide.') + '</p>';
    var side = owed + (next ? '<div class="railblock"><h3 class="railtitle">Next step</h3>' + next + '</div>' : '') +
      '<div class="railblock"><h3 class="railtitle">Asset</h3><dl class="railmoney"><div><dt>Reference</dt><dd>' + esc(a.ref || '') + '</dd></div>' +
      '<div><dt>Current value</dt><dd>' + (a.value != null ? esc(money(a.value, true)) : '—') + '</dd></div>' +
      '<div><dt>Status</dt><dd>' + esc((STATE[a.state] || STATE.available)[0]) + '</dd></div></dl>' +
      '<button class="btn btn-sm btn-quiet ast-next" type="button" data-a="toasset">Open asset</button></div>';
    rec.innerHTML = '<button class="backlink" type="button" data-a="rback">' + BACK + 'Back</button>' +
      '<section class="panel rec-head ast-head"><div class="rec-id is-nomark"><div class="rec-who"><div class="rec-name"><h2>' + esc(KINDW[r.kind] + ': ' + r.asset) + '</h2></div>' +
        '<p class="rec-id-meta">' + [r.ref, r.asset_ref, r.name].map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') + '</p></div>' +
        '<div class="rec-ctl">' + rchip(r) + (menu ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions" aria-expanded="false">' + DOTS +
          '</button><div class="kmenu" hidden role="menu">' + menu + '</div></span>' : '') + '</div></div></section>' +
      '<section class="rec-part ast-part ast-trackpart">' + track(r, two) + '</section>' +
      '<div class="rec ast-body"><div class="rec-panes"><div class="msg" id="astRecMsg"></div><div class="rec-pane">' + what + decision + pays + '</div></div>' +
      '<aside class="rec-rail" aria-label="What is owed">' + side + '</aside></div>';
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(rec);
    Array.prototype.forEach.call(rec.querySelectorAll('.kmenu'), function (m) { if (window.ADspaceMenu.tidy) window.ADspaceMenu.tidy(m); });
    Array.prototype.forEach.call(rec.querySelectorAll('[data-a]'), function (b) {
      b.addEventListener('click', function (e) {
        var k = b.getAttribute('data-a');
        e.stopPropagation();
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          shutMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
          return;
        }
        shutMenus();
        if (k === 'rback') { st.report = null; st.rep = null; setUrl(); showView(); window.ADspaceChrome.scrollTo(0); }
        if (k === 'toasset') { st.report = null; st.rep = null; st.open = r.asset_id; pushUrl(); openRec(r.asset_id); }
        if (k === 'recommend') openDecide(r, d, false);
        if (k === 'decide') openDecide(r, d, true);
        if (k === 'revert') revertDecision(r);
        if (k === 'pay') openPay(r);
        if (k === 'payundo') payUndo(r, b.getAttribute('data-id'));
        if (k === 'redit') editReport(r);
        if (k === 'rdel') delReport(r);
        if (k === 'file') openFile(b.getAttribute('data-id'), b);
      });
    });
  }
  function monthWord(m) { return m ? window.ADspaceClock.month(String(m).slice(0, 10), { long: true }) : ''; }
  function nextDue(lines) {
    var n = (lines || []).filter(function (l) { return l.kind === 'salary' && !l.done_at; })[0];
    return n ? ' · next ' + money(n.amount, true) + ' with ' + monthWord(n.month) + '’s salary' : '';
  }
  function reloadRep(r) { st.rows = null; return openReport(r.id); }
  /* HR's recommendation (Edit) and the final decision (Full control): one
     sheet, the % following the cause's setting, the amount worked out and
     changeable, the payment's way and months. */
  function openDecide(r, d, final) {
    var base = (final ? r.rec : null) || {}, pays = d.pays || {}, lim = d.limits || {};
    var val = d.asset && d.asset.value;
    var cause0 = base.cause || 'negligence';
    var on = function (get, name, show) { var f = get(name); var w = f && f.closest && f.closest('.askentry'); if (w) w.hidden = !show; };
    var amountOf = function (get) {
      var typed = String(get('amount').value || '').replace(/,/g, '').trim();
      if (typed !== '') return Number(typed);
      var c = Number(String(get('cost').value || '').replace(/,/g, '')), p = Number(get('pct').value);
      return isFinite(c) && isFinite(p) ? Math.round(c * p) / 100 : 0;
    };
    window.ADspaceConfirm.ask({
      title: final ? 'Decide' : 'Recommend', go: final ? 'Confirm decision' : 'Recommend', wait: true,
      body: r.ref + ' · ' + r.asset + ' · ' + r.name,
      fields: [
        final && r.rec ? { line: 'HR recommends: ' + decisionWords(r.rec) + (decisionLine(r.rec) ? ' · ' + decisionLine(r.rec) : '') } : null,
        { name: 'outcome', label: 'Outcome', choices: OUT_CHOICES, value: base.outcome || 'pays' },
        { name: 'cause', label: 'Cause', choices: CAUSE_CHOICES, seg: true, value: cause0, required: false },
        { name: 'cost', label: 'Cost', pre: AGENCY.currency_sign, inputMode: 'decimal', check: 'number', required: false, half: true,
          value: base.cost != null ? Number(base.cost).toFixed(2) : '', note: val != null ? 'At most the current value, ' + money(val, true) + '.' : '' },
        { name: 'pct', label: 'Colleague pays', unit: '%', inputMode: 'decimal', check: 'number', required: false, half: true,
          value: String(base.pct != null ? Number(base.pct) : pays[cause0] != null ? Number(pays[cause0]) : 100) },
        { name: 'amount', label: 'Amount', pre: AGENCY.currency_sign, inputMode: 'decimal', check: 'number', required: false,
          value: base.amount != null && base.outcome === 'pays' ? Number(base.amount).toFixed(2) : '', note: 'Leave empty to work it out from the cost and the %.' },
        { name: 'how', label: 'Paid by', choices: [['salary', 'Salary deduction'], ['once', 'One payment']], seg: true, value: base.how || 'salary', required: false, half: true },
        { name: 'months', label: 'Months', inputMode: 'numeric', check: 'whole', required: false, half: true,
          value: String(base.months || Math.min(4, Number(lim.months) || 4)), note: lim.months ? 'At most ' + plural(Number(lim.months), 'month', 'months') + ' and ' + money(lim.max, true) + ' per month.' : '' },
        { name: 'note', label: final ? 'Note to ' + r.name : 'Note', rows: 2, required: false, value: base.note || '' }
      ].filter(Boolean),
      preview: function (get) {
        if (get('outcome').value !== 'pays') return ['', '', ''];
        var amt = amountOf(get), m = Number(get('months').value) || 0;
        return ['Amount payable', money(amt, true), get('how').value === 'salary' && m > 0 ? money(Math.floor(Math.round(amt * 100) / m) / 100, true) + ' per month, with ' + r.name + '’s written consent.' : ''];
      },
      change: function (name, get) {
        var pay = get('outcome').value === 'pays';
        ['cause', 'cost', 'pct', 'amount', 'how'].forEach(function (k) { on(get, k, pay || k === 'cause' || k === 'cost'); });
        on(get, 'months', pay && get('how').value === 'salary');
        if (name === 'cause' && pays[get('cause').value] != null) get('pct').value = String(Number(pays[get('cause').value]));
      },
      check: function (x) {
        if (x.outcome !== 'pays') return '';
        if (!x.cause) return SAID['bad-cause'];
        if (!(Number(String(x.cost).replace(/,/g, '')) > 0)) return SAID['bad-cost'];
        if (x.how === 'salary' && !(Number(x.months) >= 1)) return SAID['bad-months'];
        return '';
      }
    }, function (x) {
      var num = function (v) { var t = String(v || '').replace(/,/g, '').trim(); return t === '' ? null : Number(t); };
      var vals = { outcome: x.outcome, cause: x.cause || null, cost: num(x.cost), note: x.note || '' };
      if (x.outcome === 'pays') { vals.pct = num(x.pct); vals.amount = num(x.amount); vals.how = x.how; vals.months = x.how === 'salary' ? num(x.months) : null; }
      return rpc(final ? 'asset_report_decide' : 'asset_report_recommend', { p_id: r.id, p_values: vals, p_expected: r.updated_at }).then(function (res) {
        var dd = res.data || {};
        if (dd.error === 'stale') { reloadRep(r); return said(res); }
        if (res.error || dd.error) return said(res);
        reloadRep(r);
        return '';
      });
    });
    setTimeout(function () { var g = document.querySelector('select[id^="askSheetField"] option[value="pays"]'); if (g) g.parentNode.dispatchEvent(new Event('change', { bubbles: true })); }, 0);
  }
  function revertDecision(r) {
    window.ADspaceConfirm.ask({ title: 'Revert the decision?', tone: 'warn', go: 'Revert', wait: true,
      body: r.name + '’s answer and the deductions still to come will be deleted. The report will wait for a new decision.' }, function () {
      return rpc('asset_report_revert', { p_id: r.id }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        reloadRep(r);
        return '';
      });
    });
  }
  function openPay(r) {
    window.ADspaceConfirm.ask({ title: 'Record payment', go: 'Record payment', wait: true, body: r.ref + ' · ' + money(r.owed, true) + ' still owed',
      fields: [
        { name: 'amount', label: 'Amount', pre: AGENCY.currency_sign, inputMode: 'decimal', check: 'number', value: Number(r.owed).toFixed(2), half: true },
        { name: 'on', label: 'Paid on', type: 'date', value: today(), max: today(), half: true },
        { name: 'note', label: 'Note', required: false, placeholder: 'Cash, bank transfer' }]
    }, function (x) {
      return rpc('asset_report_pay', { p_id: r.id, p_amount: Number(String(x.amount).replace(/,/g, '')), p_on: x.on, p_note: x.note || '' }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        reloadRep(r).then(function () {
          if (bridge.undoHere) bridge.undoHere('Payment recorded.', function () { payUndo(r, dd.id); }, $('astRecMsg'));
        });
        return '';
      });
    });
  }
  function payUndo(r, line) {
    rpc('asset_report_pay_undo', { p_line: line }).then(function (res) {
      var dd = res.data || {};
      if (res.error || dd.error) { msg('astRecMsg', said(res), 'err'); return; }
      reloadRep(r);
    });
  }
  function editReport(r) {
    window.ADspaceConfirm.ask({ title: 'Edit damage report', go: 'Save', wait: true, body: r.ref,
      fields: [
        { name: 'kind', label: 'What happened', choices: KIND_CHOICES, seg: true, value: r.kind },
        { name: 'on', label: 'On', type: 'date', value: r.happened_on, max: today() },
        { name: 'what', label: 'Details', rows: 3, value: r.what }]
    }, function (x) {
      return rpc('asset_report_edit', { p_id: r.id, p_kind: x.kind, p_on: x.on, p_what: x.what, p_expected: r.updated_at }).then(function (res) {
        var dd = res.data || {};
        if (dd.error === 'stale') { reloadRep(r); return said(res); }
        if (res.error || dd.error) return said(res);
        reloadRep(r);
        return '';
      });
    });
  }
  function delReport(r) {
    window.ADspaceConfirm.ask({ title: 'Delete damage report?', tone: 'danger', go: 'Delete', wait: true,
      body: r.ref + ' will be deleted. Its photos stay with the asset. This cannot be undone.',
      field: { label: 'Type the reference to confirm', match: r.ref } }, function (v) {
      return rpc('asset_report_delete', { p_id: r.id, p_ref: v }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        st.report = null; st.rep = null; st.rows = null; setUrl(); showView();
        msg('astMsg', r.ref + ' deleted.', 'ok');
        return '';
      });
    });
  }

  // ---- Repairs and disposal -----------------------------------------------------
  function openRepair(a, x) {
    var ids = [], reps = (st.rec && st.rec.reports || []).filter(function (r) { return r.state !== 'closed' || (x && x.report_id === r.id); });
    var v = x || {};
    window.ADspaceConfirm.ask({
      title: x ? 'Edit repair' : 'Send for repair', go: x ? 'Save' : 'Send for repair', wait: true, body: a.name + ' · ' + a.ref,
      fields: [
        { name: 'why', label: 'Reason', choices: [['warranty', 'Warranty'], ['wear', 'Wear and tear'], ['damage', 'Damage report']], seg: true, value: v.why || (reps.length ? 'damage' : 'wear') },
        { name: 'report', label: 'Damage report', required: false, value: v.report_id || (reps[0] && reps[0].id) || '',
          choices: [['', 'Choose a report']].concat((st.rec && st.rec.reports || []).map(function (r) { return [r.id, r.ref + ' · ' + KINDW[r.kind] + ' · ' + r.name]; })) },
        { name: 'supplier', label: 'Repairer', value: v.supplier_id || '', note: 'From Suppliers.',
          choices: [['', 'Choose a supplier']].concat(st.suppliers.map(function (s) { return [s.id, s.name]; })) },
        { name: 'sent', label: 'Sent on', type: 'date', value: v.sent_on || today(), max: today(), half: true },
        { name: 'back', label: 'Back by', type: 'date', value: v.back_by || '', required: false, half: true },
        { name: 'cost', label: 'Cost', pre: AGENCY.currency_sign, inputMode: 'decimal', check: 'number', required: false, value: v.cost != null ? Number(v.cost).toFixed(2) : '' },
        fileField('Quote or invoice', 'Add file', ids, function () { return a.id; }, 'quote'),
        { name: 'note', label: 'Note', rows: 2, required: false, value: v.note || '' }],
      change: function (name, get) { var w = get('report').closest('.askentry'); if (w) w.hidden = get('why').value !== 'damage'; },
      check: function (y) { return y.why === 'damage' && !y.report ? 'Choose a report.' : !y.supplier ? SAID['bad-supplier'] : y.back && y.back < y.sent ? SAID['bad-back'] : ''; }
    }, function (y) {
      var vals = { why: y.why, report_id: y.why === 'damage' ? y.report : null, supplier_id: y.supplier, sent_on: y.sent, back_by: y.back || null,
        cost: y.cost === '' ? null : Number(String(y.cost).replace(/,/g, '')), note: y.note || '', files: ids };
      return rpc('asset_repair_save', { p_id: x ? x.id : null, p_asset: a.id, p_values: vals, p_expected: x ? x.updated_at : null }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        st.rows = null; openRec(a.id);
        return '';
      });
    });
    setTimeout(function () { var g = document.querySelector('select[id^="askSheetField"] option[value="warranty"]'); if (g) g.parentNode.dispatchEvent(new Event('change', { bubbles: true })); }, 0);
  }
  function markFixed(a, id) {
    var x = (st.rec.repairs || []).filter(function (y) { return y.id === id; })[0] || (st.rec.repairs || []).filter(function (y) { return !y.done_on; })[0];
    if (!x) return;
    window.ADspaceConfirm.ask({ title: 'Mark repaired', go: 'Mark repaired', wait: true,
      body: a.name + (a.holder ? ' goes back to ' + a.holder.name + '.' : ' is available again.'),
      fields: [{ name: 'on', label: 'Back on', type: 'date', value: today(), max: today(), min: x.sent_on }] }, function (y) {
      return rpc('asset_repair_done', { p_id: x.id, p_on: y.on }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        st.rows = null;
        openRec(a.id).then(function () {
          if (bridge.undoHere) bridge.undoHere(a.name + ' repaired.', function () {
            rpc('asset_repair_done', { p_id: x.id, p_on: null }).then(function (u) {
              var ud = u.data || {};
              if (u.error || ud.error) { msg('astRecMsg', said(u), 'err'); return; }
              st.rows = null; openRec(a.id);
            });
          }, $('astRecMsg'));
        });
        return '';
      });
    });
  }
  function delRepair(a, id) {
    window.ADspaceConfirm.ask({ title: 'Delete repair?', tone: 'danger', go: 'Delete', wait: true,
      body: 'This repair and its cost will be deleted. Its files stay with the asset. This cannot be undone.' }, function () {
      return rpc('asset_repair_delete', { p_id: id }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        st.rows = null; openRec(a.id);
        return '';
      });
    });
  }
  function openDispose(a) {
    var ids = [];
    window.ADspaceConfirm.ask({
      title: 'Dispose', go: 'Dispose', wait: true, body: a.name + ' · ' + a.ref,
      fields: [
        { name: 'how', label: 'Reason', choices: DISP_CHOICES, seg: true, value: 'sold' },
        { name: 'on', label: 'On', type: 'date', value: today(), max: today(), half: true },
        { name: 'received', label: 'Received', pre: AGENCY.currency_sign, inputMode: 'decimal', check: 'number', required: false, half: true },
        { name: 'note', label: 'Note', rows: 2, required: false },
        fileField('Proof', 'Add receipt or letter', ids, function () { return a.id; }, 'proof'),
        { line: 'The asset\u2019s history is kept. Revert disposal brings it back.' }],
      preview: function (get) {
        var got = String(get('received').value || '').replace(/,/g, '').trim();
        if (a.value == null || got === '' || !isFinite(Number(got))) return ['', '', ''];
        var diff = Number(got) - Number(a.value);
        return [diff >= 0 ? money(diff, true) + ' gain' : money(-diff, true) + ' loss', '', 'Current value ' + money(a.value, true) + ' · received ' + money(Number(got), true)];
      }
    }, function (x) {
      return rpc('asset_dispose', { p_asset: a.id, p_values: { how: x.how, on: x.on, received: x.received === '' ? null : Number(String(x.received).replace(/,/g, '')), note: x.note || '', files: ids } }).then(function (res) {
        var dd = res.data || {};
        if (res.error || dd.error) return said(res);
        st.rows = null;
        openRec(a.id).then(function () {
          if (bridge.undoHere) bridge.undoHere(a.name + ' disposed.', function () { unbin(a); }, $('astRecMsg'));
        });
        return '';
      });
    });
  }
  function unbin(a) {
    rpc('asset_dispose_revert', { p_asset: a.id }).then(function (res) {
      var dd = res.data || {};
      if (res.error || dd.error) { msg('astRecMsg', said(res), 'err'); return; }
      st.rows = null; openRec(a.id);
    });
  }

  // ---- Team › Assets › Deductions -------------------------------------------------
  /* A month's salary deduction lines for payroll: Copy for payroll, Download,
     and a tick once deducted in AutoCount. */
  var de = { d: null, month: '' };
  function loadDed() {
    var box = $('astDedList');
    if (!de.d) UI.skeleton(box, 3);
    return rpc('asset_deductions_list', { p_month: de.month || null }).then(function (r) {
      var d = r.data || {};
      if (st.view !== 'deductions' || st.open || st.report) return;
      if (r.error || d.error) { de.d = null; $('astDedCount').textContent = ''; UI.failLine(box, 'The deductions', said(r), loadDed); return; }
      de.d = d; de.month = d.month;
      paintDed();
    });
  }
  function paintDed() {
    var d = de.d, box = $('astDedList'), rows = d.rows || [], work = may('work'), me = selfId();
    var sel = $('astDedMonth');
    sel.innerHTML = (d.months || []).map(function (m) { return '<option value="' + esc(m) + '">' + esc(monthWord(m) + ' salary') + '</option>'; }).join('');
    sel.value = d.month;
    var total = rows.reduce(function (t, x) { return t + Number(x.amount); }, 0), done = rows.filter(function (x) { return x.done_at; }).length;
    $('astDedCount').textContent = rows.length ? plural(rows.length, 'line', 'lines') + ' · ' + money(total, true) + ' · ' + done + ' done' : '';
    $('astDedCopy').hidden = !rows.length; $('astDedDown').hidden = !rows.length;
    if (!rows.length) { UI.emptyLine(box, 'No salary deductions this month.', '', null); return; }
    var t = document.createElement('div');
    t.className = 'crm-table ast-table';
    t.innerHTML = '<div class="svc-row ast-row ast-drow crm-head prow" aria-hidden="true"><span>Colleague</span><span>For</span><span>Instalment</span><span>Amount</span><span>Deducted</span></div>' +
      rows.map(function (x) {
        return '<div class="svc-row ast-row ast-drow prow"><span class="svc-name pr-main"><b>' + esc(x.name) + '</b><small>' + esc(x.code ? 'Employee ID ' + x.code : '') + '</small>' +
          '<small class="ast-who">' + esc(x.ref + ' · ' + x.asset + ' · ' + x.n + ' of ' + x.of_n) + '</small></span>' +
          '<span class="ast-held"><button class="linkbtn" type="button" data-rep="' + esc(x.report_id) + '">' + esc(x.ref) + '</button> · ' + esc(x.asset) + '</span>' +
          '<span class="ast-inst">' + esc(x.n + ' of ' + x.of_n) + '</span>' +
          '<span class="ast-val svc-amt pr-end"><b>' + esc(money(x.amount, true)) + '</b></span>' +
          '<span class="ast-done pr-state"><label class="tickline"><input type="checkbox" value="' + esc(x.id) + '"' + (x.done_at ? ' checked' : '') + (work && x.member_id !== me ? '' : ' disabled') +
            ' aria-label="Deducted for ' + esc(x.name) + '"><span>' + esc(x.done_at ? day(x.done_at) : 'To do') + '</span></label></span></div>';
      }).join('');
    box.innerHTML = '';
    var part = document.createElement('section');
    part.className = 'panel';
    part.appendChild(t);
    box.appendChild(part);
    var hint = document.createElement('p');
    hint.className = 'asknote';
    hint.textContent = 'Tick each deduction once payroll has made it.';
    box.appendChild(hint);
    Array.prototype.forEach.call(box.querySelectorAll('input[type="checkbox"]'), function (c) {
      c.addEventListener('change', function () {
        c.disabled = true;
        rpc('asset_deduction_done', { p_ids: [c.value], p_done: c.checked }).then(function (r) {
          var dd = r.data || {};
          if (r.error || dd.error) { c.checked = !c.checked; c.disabled = false; msg('astDedMsg', said(r), 'err'); return; }
          loadDed();
        });
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-rep]'), function (b) {
      b.addEventListener('click', function () { openReportAt(b.getAttribute('data-rep')); });
    });
  }
  function dedRows() {
    return (de.d && de.d.rows || []).map(function (x) { return [x.code || '', x.name, x.ref, x.n + ' of ' + x.of_n, Number(x.amount).toFixed(2)]; });
  }
  var DED_HEAD = ['Employee ID', 'Name', 'Reference', 'Instalment', 'Amount (' + AGENCY.currency_sign + ')'];
  function dedCopy(btn) {
    var payroll = [DED_HEAD].concat(dedRows()).map(function (r) { return r.map(window.ADspaceWords.cell).join('\t'); }).join('\n');
    window.ADspaceCopy.to(btn, payroll);
  }
  function dedDown() {
    var csv = [DED_HEAD].concat(dedRows()).map(window.ADspaceWords.csvRow).join('\r\n');
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'deductions-' + String(de.month).slice(0, 7) + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---- Team › Assets › Yearly check ------------------------------------------------
  var ck = { d: null };
  var CKSTATE = { waiting: ['Waiting', 'is-warn'], confirmed: ['Confirmed', 'is-ok'], difference: ['Difference', 'is-danger'] };
  function loadCheck() {
    var box = $('astChkBox');
    if (!ck.d) UI.skeleton(box, 3);
    return rpc('asset_checks_list').then(function (r) {
      var d = r.data || {};
      if (st.view !== 'check' || st.open || st.report) return;
      if (r.error || d.error) { ck.d = null; UI.failLine(box, 'The yearly check', said(r), loadCheck); return; }
      ck.d = d;
      paintCheck();
    });
  }
  function paintCheck() {
    var d = ck.d, box = $('astChkBox'), c = d.check, work = may('work'), rows = d.rows || [];
    var openNow = work && (!c || c.year < d.year);
    if (!c) {
      UI.emptyLine(box, 'No yearly check yet.', openNow ? 'Open check' : '', openCheck);
      return;
    }
    var yes = rows.filter(function (x) { return x.state === 'confirmed'; }).length;
    var pct = rows.length ? Math.round(yes * 100 / rows.length) : 0;
    var act = work ? c.closed_at ? (openNow ? quiet('copen', PLUS, 'Open ' + d.year + ' check') : quiet('creopen', RET, 'Reopen')) : quiet('cclose', '', 'Close check') : '';
    box.innerHTML = '<section class="rec-part ast-part">' + partHead(c.year + ' check', '', act) +
      '<p class="ast-text">' + esc(['Started ' + day(c.opened_on), (c.closed_at ? 'closed ' + day(c.closed_at) : 'closes ' + day(c.due_on))].join(' · ')) +
        ' · <b>' + esc(yes + ' of ' + plural(rows.length, 'colleague', 'colleagues')) + '</b> confirmed</p>' +
      '<div class="ast-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Confirmed"><i style="width:' + pct + '%"></i></div></section>' +
      '<div id="astChkList"></div>';
    var list = $('astChkList');
    if (!rows.length) UI.emptyLine(list, 'Nobody held an asset when the check opened.', '', null);
    else {
      var t = document.createElement('section');
      t.className = 'panel';
      var G = window.ADspaceGroup, tbl = G.table('svc-row ast-row prow', ['Colleague', 'Assigned', 'Answered', 'Status', '']);
      rows.forEach(function (x) {
        var el = document.createElement('button');
        el.type = 'button'; el.className = 'svc-row ast-row prow';
        var s = CKSTATE[x.state];
        el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(x.name) + '</b>' + (x.note ? '<small>' + esc(x.note) + '</small>' : '') + '</span>' +
          '<span class="ast-held">' + esc(plural(x.held.length, 'asset', 'assets')) + '</span>' +
          '<span class="ast-val pr-end">' + esc(x.answered_at ? day(x.answered_at) : '—') + '</span>' +
          '<span class="ast-state pr-state"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></span><span class="ast-go">' + CHEV + '</span>';
        el.addEventListener('click', function () { checkAnswer(x); });
        tbl.appendChild(el);
      });
      t.appendChild(tbl);
      list.appendChild(t);
    }
    Array.prototype.forEach.call(box.querySelectorAll('[data-a]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-a');
        if (k === 'copen') openCheck();
        if (k === 'cclose' || k === 'creopen') closeCheck(c, k === 'cclose');
      });
    });
  }
  function checkAnswer(x) {
    var kept = x.kept || [];
    var lines = x.held.map(function (h) { return (kept.indexOf(h.id) > -1 ? 'Still has ' : x.answered_at ? 'No longer has ' : 'Has ') + h.name + ' · ' + h.ref; });
    window.ADspaceConfirm.ask({ title: x.name, go: 'Close', cancel: false,
      body: lines.join('\n') + (x.note ? '\n\nDifferences: ' + x.note : '') + (x.answered_at ? '\n\nAnswered ' + day(x.answered_at) + '.' : '\n\nNot answered yet.') }, function () {});
  }
  function openCheck() {
    window.ADspaceConfirm.ask({ title: 'Open yearly check?', go: 'Open check', wait: true,
      body: 'Each colleague holding an asset is asked to confirm what they hold, within ' + plural(Number(ck.d && ck.d.days) || 30, 'day', 'days') + '.' }, function () {
      return rpc('asset_check_open').then(function (r) {
        var dd = r.data || {};
        if (r.error || dd.error) return said(r);
        loadCheck();
        return '';
      });
    });
  }
  function closeCheck(c, close) {
    rpc('asset_check_close', { p_id: c.id, p_close: close }).then(function (r) {
      var dd = r.data || {};
      if (r.error || dd.error) { msg('astChkMsg', said(r), 'err'); return; }
      loadCheck().then(function () {
        if (close && bridge.undoHere) bridge.undoHere('Yearly check closed.', function () { closeCheck(c, false); }, $('astChkMsg'));
      });
    });
  }

  // ---- The questions --------------------------------------------------------
  function typeChoices() { return st.types.map(function (t) { return [t.id, t.name]; }); }
  function openEdit(a, opener) {
    var v = a || {};
    window.ADspaceConfirm.ask({
      title: a ? 'Edit asset' : 'Add asset', go: a ? 'Save' : 'Add asset', wait: true,
      body: a ? a.ref : (st.nextRef ? 'Its reference will be ' + st.nextRef + '.' : ''),
      fields: [
        { name: 'type_id', label: 'Type', choices: [['', 'Choose a type']].concat(typeChoices()), value: v.type_id || '', half: true },
        { name: 'name', label: 'Name', value: v.name || '', placeholder: 'MacBook Air M3', half: true },
        { name: 'serial', label: 'Serial number', value: v.serial || '', required: false, half: true },
        { name: 'condition', label: 'Condition', choices: [['new', 'New'], ['good', 'Good'], ['fair', 'Fair'], ['damaged', 'Damaged']], seg: true, value: v.condition || 'new', half: true },
        { name: 'location', label: 'Location', value: v.location || '', required: false },
        { head: 'Purchase', name: 'supplier_id', label: 'Supplier', choices: [['', 'No supplier']].concat(st.suppliers.map(function (s) { return [s.id, s.name]; })), value: v.supplier_id || '', required: false, half: true },
        { name: 'purchased_on', label: 'Purchase date', type: 'date', value: v.purchased_on || '', required: false, half: true, max: today() },
        { name: 'cost', label: 'Cost', pre: window.ADspaceMoney.money(0).split(' ')[0], inputMode: 'decimal', check: 'number', value: v.cost != null ? Number(v.cost).toFixed(2) : '', required: false, half: true },
        { name: 'warranty_until', label: 'Warranty until', type: 'date', value: v.warranty_until || '', required: false, half: true },
        { name: 'bukku_bill', label: 'Bukku bill', value: v.bukku_bill || '', placeholder: 'PI-00231', required: false,
          act: may('work') ? ['Read bill', readBillInto] : null },
        { name: 'note', label: 'Note', rows: 2, value: v.note || '', required: false }
      ],
      check: function (x) { return !x.type_id ? SAID['bad-type'] : ''; }
    }, function (x) {
      var vals = { type_id: x.type_id, name: x.name, serial: x.serial, condition: x.condition, location: x.location,
        supplier_id: x.supplier_id, purchased_on: x.purchased_on, warranty_until: x.warranty_until, bukku_bill: x.bukku_bill, note: x.note,
        cost: x.cost === '' ? null : Number(String(x.cost).replace(/,/g, '')) };
      return rpc('asset_save', { p_id: a ? a.id : null, p_values: vals, p_expected: a ? a.updated_at : null }).then(function (r) {
        var d = r.data || {};
        if (d.error === 'stale' && a) { openRec(a.id); return said(r); }
        if (r.error || d.error) return said(r);
        st.rows = null;
        if (a) { openRec(a.id); return ''; }
        st.open = d.id; pushUrl(); load();
        return '';
      });
    });
  }
  /* Assign: the asset is chosen where it is not given (Onboarding's Assign
     asset), the colleague where they are not (an asset's record). */
  function openAssign(o) {
    var go = function () {
      var a = o.asset, free = (st.rows || []).filter(function (x) { return x.state === 'available'; });
      if (!a && !free.length) { if (o.say) o.say('No asset is available. Add one in Team › Assets.', 'warn'); return; }
      var people = st.people.slice();
      var t = st.terms && st.terms.version;
      window.ADspaceConfirm.ask({
        title: 'Assign asset', go: 'Assign', wait: true,
        body: a ? a.name + ' · ' + a.ref : '',
        fields: [
          a ? null : { name: 'asset', label: 'Asset', choices: [['', 'Choose an asset']].concat(free.map(function (x) { return [x.id, x.name + ' · ' + x.ref]; })) },
          o.member ? null : { name: 'member', label: 'Colleague', choices: [['', 'Choose a colleague']].concat(people.map(function (p) { return [p.id, p.name]; })), half: true },
          { name: 'on', label: 'Handed over on', type: 'date', value: today(), max: today(), half: !o.member },
          { name: 'condition', label: 'Condition', choices: [['new', 'New'], ['good', 'Good'], ['fair', 'Fair']], seg: true, value: 'good', half: true },
          { name: 'due', label: 'Due back', type: 'date', required: false, half: true },
          { line: t ? (o.memberName || 'The colleague') + ' will acknowledge the asset terms, version ' + t + ', in My records.' : '' }
        ].filter(function (f) { return f && (f.line == null || f.line); }),
        check: function (x) { return x.asset === '' ? 'Choose an asset.' : x.member === '' ? SAID['bad-colleague'] : x.due && x.due < x.on ? SAID['bad-due'] : ''; }
      }, function (x) {
        var asset = a ? a.id : x.asset, member = o.member || x.member;
        return rpc('asset_assign', { p_asset: asset, p_member: member, p_on: x.on, p_condition: x.condition, p_due: x.due || null, p_files: null }).then(function (r) {
          var d = r.data || {};
          if (r.error || d.error) return said(r);
          st.rows = null;
          var who = (people.filter(function (p) { return p.id === member; })[0] || {}).name || o.memberName || '';
          var host = o.host || $('astRecMsg') || $('astMsg');
          if (o.done) o.done();
          setTimeout(function () {
            bridge.undoHere && bridge.undoHere((d.row ? d.row.name : 'Asset') + ' assigned' + (who ? ' to ' + who : '') + '.', function () {
              rpc('asset_undo', { p_kind: 'assign', p_id: d.id }).then(function (u) {
                var ud = u.data || {};
                if (u.error || ud.error) { msg(o.host ? o.host : 'astMsg', said(u), 'err'); return; }
                if (o.done) o.done();
              });
            }, o.host || $('astRecMsg') || host);
          }, 400);
          return '';
        });
      });
    };
    if (st.rows) go(); else rpc('assets_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { if (o.say) o.say(said(r), 'err'); return; }
      st.rows = d.rows || []; st.types = d.types || []; st.people = d.people || []; st.suppliers = d.suppliers || []; st.terms = d.terms || null;
      go();
    });
  }
  function openReturn(h, a, opener, done, host) {
    if (!h) return;
    window.ADspaceConfirm.ask({
      title: 'Return asset', go: 'Return asset', wait: true,
      body: a.name + ' · ' + a.ref + ' · returned by ' + h.name,
      fields: [
        { name: 'on', label: 'Received on', type: 'date', value: today(), max: today(), min: h.handed_on },
        { name: 'condition', label: 'Condition', choices: [['good', 'Good'], ['fair', 'Fair'], ['damaged', 'Damaged'], ['missing', 'Missing parts']], seg: true, value: 'good' },
        { name: 'note', label: 'Issue', rows: 2, required: false },
        /* A return in poor condition can start a damage report (release 2). */
        { name: 'report', label: 'Start a damage report', sw: true, value: '0', note: h.name + ' will be told. HR will recommend what happens next.' }
      ],
      check: function (x) { return (x.condition === 'damaged' || x.condition === 'missing') && !String(x.note || '').trim() ? SAID['note-needed'] : ''; }
    }, function (x) {
      return rpc('asset_return', { p_assignment: h.id, p_on: x.on, p_condition: x.condition, p_note: x.note || '', p_files: null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        if (x.report === '1' && h.member_id) {
          rpc('asset_report_add', { p_asset: a.id, p_member: h.member_id, p_kind: 'damaged', p_on: x.on,
            p_what: String(x.note || '').trim() || 'Returned in ' + COND[x.condition].toLowerCase() + ' condition.', p_files: null, p_assignment: h.id }).then(function (rr) {
            var rd = rr.data || {};
            msg(host || 'astRecMsg', rr.error || rd.error ? said(rr) : rd.ref + ' sent to HR.', rr.error || rd.error ? 'err' : 'ok');
          });
        }
        st.rows = null;
        var after = done || function () { openRec(a.id); };
        after();
        setTimeout(function () {
          bridge.undoHere && bridge.undoHere(a.name + ' received from ' + h.name + '.', function () {
            rpc('asset_undo', { p_kind: 'return', p_id: h.id }).then(function (u) {
              var ud = u.data || {};
              if (u.error || ud.error) { msg(host || 'astRecMsg', said(u), 'err'); return; }
              after();
            });
          }, host || $('astRecMsg'));
        }, 400);
        return '';
      });
    });
  }

  // ---- Files ----------------------------------------------------------------
  function addFile(a, btn) {
    var pick = document.createElement('input');
    pick.type = 'file'; pick.accept = 'image/jpeg,image/png,application/pdf';
    pick.addEventListener('change', function () {
      var f = pick.files && pick.files[0];
      if (!f) return;
      var ext = /pdf$/i.test(f.type) ? 'pdf' : /png$/i.test(f.type) ? 'png' : 'jpg';
      if (f.size > 10 * 1024 * 1024) { msg('astRecMsg', 'Choose a file of 10 MB at most.', 'err'); return; }
      btn.disabled = true;
      var cfg = window.ADSPACE_CONFIG || {};
      db.functions.invoke((cfg.s3 && cfg.s3.functionName) || 'sign-upload', { body: { purpose: 'asset', assetId: a.id, ext: ext, size: f.size } }).then(function (r) {
        if (r.error || !r.data || !r.data.uploadUrl) throw new Error(SAID.denied);
        return fetch(r.data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': r.data.contentType }, body: f }).then(function (res) {
          if (!res.ok) throw new Error('The file could not be saved. Please try again.');
          return rpc('asset_file_add', { p_asset: a.id, p_kind: ext === 'pdf' ? 'receipt' : 'photo', p_key: r.data.key, p_name: f.name, p_size: f.size });
        });
      }).then(function (x) {
        btn.disabled = false;
        var d = (x && x.data) || {};
        if (!x || x.error || d.error) { msg('astRecMsg', said(x), 'err'); return; }
        openRec(a.id);
      }).catch(function (e) { btn.disabled = false; msg('astRecMsg', (e && e.message) || 'The file could not be saved. Please try again.', 'err'); });
    });
    pick.click();
  }
  function openFile(id, btn) {
    var Docs = window.ADspaceDocs;
    var tab = Docs && Docs.previewTab ? Docs.previewTab(false, { trace: false }) : null;
    if (btn) btn.disabled = true;
    db.functions.invoke('sign-download', { body: { asset: { file: id } } }).then(function (r) {
      if (!r || r.error) throw new Error('The file could not be opened. Please try again.');
      return window.ADspaceAPI.fileOf(r.data).then(function (f) {
        if (!f) throw new Error('The file could not be opened. Please try again.');
        var ext = /pdf/.test(f.type) ? 'pdf' : /png/.test(f.type) ? 'png' : 'jpg';
        return Docs.save(f, 'asset-file.' + ext, tab);
      });
    }).then(function () { if (btn) btn.disabled = false; })
      .catch(function (e) { if (btn) btn.disabled = false; if (tab && tab.close) tab.close(); msg('astRecMsg', e.message, 'err'); });
  }
  function fileRemove(id, remove) {
    rpc('asset_file_remove', { p_file: id, p_remove: remove }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { msg('astRecMsg', said(r), 'err'); return; }
      var a = st.rec.row;
      openRec(a.id).then(function () {
        if (remove && bridge.undoHere) bridge.undoHere('File removed.', function () { fileRemove(id, false); }, $('astRecMsg'));
      });
    });
  }

  // ---- My records › Assets ----------------------------------------------------
  var mine = { d: null };
  function mineCall(fn, args, then) {
    var P = window.ADspacePerf;
    if (P && P.mineCall) { P.mineCall(fn, args, then); return; }
    rpc(fn, args).then(function (r) { then(r.error ? { error: 'db' } : (r.data || {})); });
  }
  function enterMine() {
    var box = $('mineAstBox');
    if (!box) return;
    if (!mine.d) UI.skeleton(box, 3);
    mineCall('assets_mine', {}, function (d) {
      if (d.error) { if (d.error !== 'code-needed') UI.failLine(box, 'Your assets', said({ data: d }), enterMine); return; }
      mine.d = d;
      paintMine();
    });
  }
  function mineRow(h, act) {
    var s = act ? ['Waiting for you', 'is-warn'] : h.returned_on ? ['Returned', 'is-off'] : ['Acknowledged', 'is-ok'];
    var line = h.returned_on ? [h.ref, day(h.handed_on) + ' to ' + day(h.returned_on), COND[h.return_condition].toLowerCase() + ' condition']
      : [h.ref, 'Since ' + day(h.handed_on), h.due_back ? 'Due back ' + day(h.due_back) : ''];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(h.asset) + '</b><small>' + esc(line.filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  /* An item the colleague took out with the QR sheet: returned by scanning
     it again. */
  function mineLoan(l) {
    var s = l.late ? ['Overdue', 'is-danger'] : ['On loan', 'is-ok'];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(l.asset) + '</b><small>' +
      esc([l.ref, 'Taken out ' + at(l.out_at), l.location || ''].filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  function paintMine() {
    var box = $('mineAstBox'), d = mine.d;
    if (!box || !d) return;
    var terms = d.terms || {}, held = d.held || [], waiting = held.filter(function (h) { return !h.acked_at; });
    var termsDue = held.length && terms.version && !terms.acked_at && !waiting.length;
    var reps = d.reports || [], chk = d.check;
    var ask = function (glyph, title, line, act, word, primary) {
      return '<div class="ast-ask"><span class="ast-ask-glyph" aria-hidden="true">' + glyph + '</span><span class="ast-ask-text"><b>' + esc(title) + '</b><small>' +
        esc(line) + '</small></span><button class="btn btn-sm' + (primary ? ' btn-primary' : '') + '" type="button" data-m="' + act + '">' + esc(word) + '</button></div>';
    };
    /* Release 2: the yearly check and a decision to accept or dispute come
       first, before an asset to acknowledge. */
    var first = (chk && !chk.answered_at ? ask(I.glyph('check'), 'Yearly check: confirm the ' + plural(chk.held.length, 'asset', 'assets') + ' you hold',
        'By ' + day(chk.due_on), 'check', 'Confirm', true) : '') +
      reps.filter(function (r) { return r.state === 'decided'; }).map(function (r) {
        return ask(FILE, 'Decision: ' + r.asset, 'You pay ' + money(r.final.amount, true) + '. Accept or dispute by ' + day(r.until) + '.', 'answer" data-id="' + esc(r.id), 'Answer', true);
      }).join('');
    var asks = waiting.map(function (h) {
      return '<div class="ast-ask"><span class="ast-ask-glyph" aria-hidden="true">' + FILE + '</span><span class="ast-ask-text"><b>' + esc(h.asset) + '</b><small>' +
        esc('Handed over by ' + (h.handed_by || 'HR') + ' on ' + day(h.handed_on) + '. Read the asset terms and acknowledge.') + '</small></span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-m="ack" data-id="' + esc(h.id) + '">Acknowledge</button></div>';
    }).join('') + (termsDue ? '<div class="ast-ask"><span class="ast-ask-glyph" aria-hidden="true">' + FILE + '</span><span class="ast-ask-text"><b>Asset terms, version ' +
        esc(terms.version) + '</b><small>The asset terms have changed. Read them and acknowledge.</small></span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-m="terms">Acknowledge</button></div>' : '');
    var part = function (title, list, rowOf, empty, act) {
      return '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>' + esc(title) + '</h2>' +
        (list.length ? '<span class="tab-n">' + list.length + '</span>' : '') + '</div>' + (act || '') + '</div>' +
        (list.length ? '<div class="ast-holds">' + list.map(rowOf).join('') + '</div>' : '<p class="empty">' + esc(empty) + '</p>') + '</section>';
    };
    var canReport = held.length || (d.loans || []).length;
    box.innerHTML = '<div class="ast-mine">' + first + asks +
      part('Your assets', held, function (h) { return mineRow(h, !h.acked_at); }, 'No assets.',
        (canReport ? '<button class="btn btn-sm btn-quiet" type="button" data-m="report">' + I.glyph('alert') + 'Report damage</button>' : '') +
        (terms.version ? '<button class="btn btn-sm btn-quiet" type="button" data-m="read">' + FILE + 'Asset terms</button>' : '')) +
      (reps.length ? part('Damage and loss', reps, mineReport, '') : '') +
      ((d.loans || []).length ? part('On loan', d.loans, mineLoan, '') : '') +
      ((d.returned || []).length ? part('Returned', d.returned, function (h) { return mineRow(h, false); }, '') : '') + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-m]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-m');
        if (k === 'ack') ackOne(held.filter(function (h) { return h.id === b.getAttribute('data-id'); })[0], b);
        if (k === 'terms') ackTerms(b);
        if (k === 'read') readTerms(b);
        if (k === 'report') mineReportSheet(d);
        if (k === 'check') mineCheck(d.check);
        if (k === 'answer') mineAnswer(reps.filter(function (r) { return r.id === b.getAttribute('data-id'); })[0]);
      });
    });
  }
  /* A damage report of the colleague's own: what they pay and what is still owed. */
  function mineReport(r) {
    var line = [r.ref, r.final ? (r.final.amount > 0 ? 'You pay ' + money(r.final.amount, true) +
      (r.final.how === 'salary' ? ' over ' + plural(r.final.months, 'month', 'months') : '') : OUT[r.final.outcome]) : '',
      r.owed > 0 && r.accepted_at ? money(r.owed, true) + ' still owed' : ''].filter(Boolean);
    var s = r.state === 'decided' ? ['Waiting for you', 'is-warn'] : r.state === 'closed' ? ['Closed', 'is-off'] : r.state === 'settling' ? ['Payment in progress', 'is-warn']
      : r.state === 'disputed' ? ['Disputed', 'is-warn'] : ['Waiting for HR', 'is-warn'];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(KINDW[r.kind] + ' · ' + r.asset) + '</b><small>' + esc(line.join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  function mineReportSheet(d) {
    var ids = [], list = (d.held || []).map(function (h) { return [h.asset_id, h.asset + ' · ' + h.ref]; })
      .concat((d.loans || []).map(function (l) { return [l.asset_id, l.asset + ' · ' + l.ref]; }));
    window.ADspaceConfirm.ask({
      title: 'Report damage or loss', go: 'Send report', wait: true,
      fields: [
        { name: 'asset', label: 'Asset', choices: (list.length > 1 ? [['', 'Choose an asset']] : []).concat(list), value: list.length === 1 ? list[0][0] : '' },
        { name: 'kind', label: 'What happened', choices: KIND_CHOICES, seg: true, value: 'damaged' },
        { name: 'on', label: 'On', type: 'date', value: today(), max: today() },
        { name: 'what', label: 'Details', rows: 3 },
        fileField('Photos', 'Add photos', ids, function (get) { return get('asset').value; }, 'damage', 'For a theft, add the police report.')],
      check: function (x) { return !x.asset ? 'Choose an asset.' : x.kind === 'stolen' && !ids.length ? SAID['police-needed'] : ''; }
    }, function (x) {
      return new Promise(function (ok) {
        mineCall('asset_report_mine', { p_asset: x.asset, p_kind: x.kind, p_on: x.on, p_what: x.what, p_files: ids }, function (r) {
          if (r.error) { ok(said({ data: r })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  /* Accept with a tick and the colleague's typed name (the written consent),
     or dispute with a reason inside the window. */
  function mineAnswer(r) {
    if (!r) return;
    /* What is still owed, split as the database splits it: each month cut
       to the sen, the last taking what is left (asset_lines_make). */
    var f = r.final, sen = Math.round(f.amount * 100) - Math.round((r.paid || 0) * 100), owed = sen / 100;
    var each = f.how === 'salary' ? Math.floor(sen / Math.max(1, Math.min(f.months, sen))) / 100 : 0;
    var consent = f.how === 'salary'
      ? 'I agree to ' + money(each, true) + ' being deducted from my salary each month until ' + money(owed, true) + ' is paid.'
      : 'I agree to pay ' + money(owed, true) + ' in one payment.';
    window.ADspaceConfirm.ask({
      title: KINDW[r.kind] + ': decision', go: 'Accept', wait: true,
      body: 'You pay ' + money(f.amount, true) + ': ' + Number(f.pct) + '% of ' + money(f.cost, true) + ' for ' + r.asset + '.\n' +
        (f.how === 'salary' ? 'Salary deduction, ' + money(each, true) + ' per month over ' + plural(f.months, 'month', 'months') + '.' : 'One payment.') +
        (f.note ? '\n' + f.note : '') + '\nDecided on ' + day(f.at) + '. You have until ' + day(r.until) + ' to dispute. Disputing returns it to HR with your reason.',
      fields: [
        { name: 'agree', tick: true, label: consent },
        { name: 'name', label: 'Type your full name', required: false }],
      alt: { label: 'Dispute', run: function () { setTimeout(function () { mineDispute(r); }, 0); return ''; } }
    }, function (x) {
      if (x.agree !== 'on') return SAID['agree-needed'];
      if (String(x.name || '').trim().length < 2) return SAID['name-needed'];
      return new Promise(function (ok) {
        mineCall('asset_report_accept', { p_id: r.id, p_agree: true, p_name: String(x.name).trim() }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  function mineDispute(r) {
    window.ADspaceConfirm.ask({ title: 'Dispute the decision', go: 'Dispute', wait: true, body: r.ref + ' · ' + r.asset,
      fields: [{ name: 'why', label: 'Your reason', rows: 3 }] }, function (x) {
      return new Promise(function (ok) {
        mineCall('asset_report_dispute', { p_id: r.id, p_reason: x.why || x }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  /* The yearly check: tick each asset still held; one not ticked asks what
     is different. */
  function mineCheck(c) {
    if (!c) return;
    var kept = c.kept || c.held.map(function (h) { return h.id; });
    window.ADspaceConfirm.ask({
      title: 'Yearly check ' + c.year, go: 'Send', wait: true, body: 'Tick each asset you still have.',
      fields: c.held.map(function (h) { return { name: 'k' + h.id.replace(/-/g, ''), tick: true, label: h.name + ' · ' + h.ref, value: kept.indexOf(h.id) > -1 }; })
        .concat([{ name: 'note', label: 'Differences', rows: 2, required: false, value: c.note || '', note: 'Needed where an asset is not ticked.' }]),
      check: function (x) {
        var all = c.held.every(function (h) { return x['k' + h.id.replace(/-/g, '')] === 'on'; });
        return !all && !String(x.note || '').trim() ? 'Say what is different.' : '';
      }
    }, function (x) {
      var ticked = c.held.filter(function (h) { return x['k' + h.id.replace(/-/g, '')] === 'on'; }).map(function (h) { return h.id; });
      return new Promise(function (ok) {
        mineCall('asset_check_answer', { p_check: c.id, p_kept: ticked, p_note: x.note || '' }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  function termsBody(t) {
    var zh = window.ADspaceAdmin && window.ADspaceAdmin.lang && window.ADspaceAdmin.lang() === 'zh' && t.zh;
    return String(zh ? t.zh : t.en || '');
  }
  function readTerms(b) {
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({ title: 'Asset terms, version ' + t.version, body: termsBody(t), go: 'Close', cancel: false }, function () {});
  }
  function ackOne(h, b) {
    if (!h) return;
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({
      title: 'Acknowledge ' + h.asset + '?', go: 'Acknowledge', wait: true,
      body: termsBody(t) + '\n\n' + 'Asset terms, version ' + t.version + '.'
    }, function () {
      return new Promise(function (ok) {
        mineCall('asset_ack', { p_assignment: h.id }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  function ackTerms(b) {
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({ title: 'Asset terms, version ' + t.version, body: termsBody(t), go: 'Acknowledge', wait: true }, function () {
      return new Promise(function (ok) {
        mineCall('asset_terms_ack', { p_version: t.version }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }

  // ---- A colleague's Onboarding › Assets ----------------------------------------
  /* The register's rows for one colleague, drawn into `host`; `o` holds
     the colleague (`member`, `name`), whether Assign is drawn (`may`),
     whether anything is held (`held`) and the repaint (`refresh`). */
  function onboardPart(host, rows, o) {
    if (!host) return;
    var list = rows || [];
    var stateOf = function (x) {
      if (x.returned) return ['Returned', 'is-off'];
      return x.acked_at ? ['Acknowledged', 'is-ok'] : ['Waiting for acknowledgement', 'is-warn'];
    };
    host.innerHTML = '<div class="readgroup-head"><h4 class="fsec-h">Assets' + (list.length ? '<span class="tab-n">' + list.length + '</span>' : '') + '</h4>' +
      (o.may ? '<button class="btn btn-sm btn-quiet" type="button" data-o="assign">' + PLUS + 'Assign asset</button>' : '') + '</div>' +
      (list.length ? '<div class="ast-holds">' + list.map(function (x) {
        var s = stateOf(x);
        return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(x.asset) + '</b><small>' +
          esc([x.ref, x.returned ? day(x.issued) + ' to ' + day(x.returned) : 'Since ' + day(x.issued)].join(' · ')) + '</small></span>' +
          '<span class="ast-hold-end"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>' +
          (o.may && !x.returned ? '<button class="btn btn-sm btn-quiet" type="button" data-o="return" data-id="' + esc(x.id) + '">Return asset</button>' : '') + '</span></div>';
      }).join('') + '</div>' : '<p class="emptyline">No assets.</p>') +
'';
    var say = function (t, k) { var m = host.querySelector('.msg') || host.appendChild(document.createElement('div')); msg(m, t, k); };
    Array.prototype.forEach.call(host.querySelectorAll('[data-o]'), function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-o') === 'assign') {
          openAssign({ member: o.member, memberName: o.name, host: host, say: say, done: o.refresh });
          return;
        }
        var x = list.filter(function (y) { return y.id === b.getAttribute('data-id'); })[0];
        if (x) openReturn({ id: x.id, name: o.name, handed_on: x.issued, member_id: o.member }, { id: x.asset_id, name: x.asset, ref: x.ref }, b, o.refresh, host);
      });
    });
  }


  // ---- Settings › Assets › Print QR sheet ---------------------------------------
  /* One A4 page an equipment area (the user, 2026-12-05): its name and a
     larger All gear here code, printed once, over a plain grid of the
     items' codes, each with its name and reference alone, no cut lines.
     Chosen by location, every location, or items (grouped by their
     location). The internal template (ALP), the shared pen. */
  function scanUrl(q) { return 'https://' + (window.ADspaceAgency || {}).portal_domain + '/scan/?' + q; }
  function qrModules(text) {
    if (!window.QRCode) return null;
    try {
      var box = document.createElement('div');
      var q = new window.QRCode(box, { text: text, width: 64, height: 64, correctLevel: window.QRCode.CorrectLevel.M });
      var m = q && q._oQRCode;
      if (!m || !m.getModuleCount) return null;
      var n = m.getModuleCount(), out = [];
      for (var r = 0; r < n; r++) { out.push([]); for (var c = 0; c < n; c++) out[r].push(m.isDark(r, c)); }
      return out;
    } catch (e) { return null; }
  }
  /* The shared equipment by area: the location as the register holds it,
     its case and spaces aside, as /scan/?l= reads it. */
  function areasOf(rows) {
    var by = {}, order = [];
    rows.forEach(function (a) {
      var k = String(a.location || '').trim().toLowerCase();
      if (!by[k]) { by[k] = { name: String(a.location || '').trim(), items: [] }; order.push(k); }
      by[k].items.push(a);
    });
    return order.sort(function (x, y) { return (x === '') - (y === '') || x.localeCompare(y); }).map(function (k) {
      by[k].items.sort(function (x, y) { return x.name.localeCompare(y.name) || x.ref.localeCompare(y.ref); });
      return by[k];
    });
  }
  function openQr(btn) {
    var go = function (rows) {
      var gear = rows.filter(function (a) { return a.grp === 'gear'; });
      if (!gear.length) {
        window.ADspaceConfirm.ask({ title: 'Print QR sheet', body: 'No shared equipment. Add an asset under Shared equipment in Team › Assets.', go: 'Close', cancel: false }, function () {});
        return;
      }
      var areas = areasOf(gear), named = areas.filter(function (g) { return g.name; });
      window.ADspaceConfirm.ask({
        title: 'Print QR sheet', go: 'Download', wait: true,
        fields: [{ name: 'area', label: 'Location', value: named.length === 1 ? named[0].name.toLowerCase() : '',
          choices: [['', 'Choose a location']].concat(named.map(function (g) { return [g.name.toLowerCase(), g.name + ' · ' + plural(g.items.length, 'item', 'items')]; }))
            .concat(named.length > 1 ? [['*', 'Every location']] : []).concat([['#', 'Choose items']]) }],
        check: function (x) { return x.area ? '' : 'Choose a location.'; }
      }, function (x) {
        if (x.area === '#') { setTimeout(function () { pickQr(gear); }, 0); return ''; }
        var list = x.area === '*' ? named : areas.filter(function (g) { return g.name.toLowerCase() === x.area; });
        return printQr(list);
      });
    };
    if (st.rows) { go(st.rows); return; }
    rpc('assets_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { window.ADspaceConfirm.ask({ title: 'Print QR sheet', body: said(r), go: 'Close', cancel: false }, function () {}); return; }
      st.rows = d.rows || []; st.types = d.types || []; st.people = d.people || []; st.suppliers = d.suppliers || []; st.terms = d.terms || null;
      go(st.rows);
    });
  }
  function pickQr(gear) {
    window.ADspaceConfirm.ask({
      title: 'Choose items', go: 'Download', wait: true,
      fields: areasOf(gear).reduce(function (all, g) {
        return all.concat(g.items.map(function (a, i) {
          return { name: 'i' + a.id.replace(/-/g, ''), tick: true, label: a.name + ' · ' + a.ref, head: i === 0 ? (g.name || 'No location') : null };
        }));
      }, []),
      check: function (x) { return Object.keys(x).some(function (k) { return x[k] === 'on'; }) ? '' : 'Choose an item.'; }
    }, function (x) {
      var keep = gear.filter(function (a) { return x['i' + a.id.replace(/-/g, '')] === 'on'; });
      return printQr(areasOf(keep));
    });
  }
  function printQr(areas) {
    var D0 = window.ADspaceDocs, tab = D0 && D0.tabFor ? D0.tabFor() : null;
    return (bridge.need ? bridge.need(['documents']) : Promise.resolve()).then(function () {
      return drawQr(areas);
    }).then(function (bytes) {
      var name = areas.length === 1 && areas[0].name ? 'QR sheet ' + areas[0].name + '.pdf' : 'QR sheet.pdf';
      return window.ADspaceDocs.save(new Blob([bytes], { type: 'application/pdf' }), name, tab);
    }).then(function () { return ''; }).catch(function () {
      if (window.ADspaceDocs) window.ADspaceDocs.shut(tab);
      return W.line.pdfFail;
    });
  }
  /* The grid: four codes a row, 84pt each, the name (two lines at most) and
     the reference under it, 24pt between rows; the area's code 120pt. */
  var QRS = { area: 120, cell: 84, cols: 4, name: 9, ref: 8, gapY: 24, title: 0 };
  function drawQr(areas) {
    var D = window.ADspaceDocs;
    return D.lib().then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (p) {
        pdf = p;
        return D.embedFonts(pdf, PDF, {});
      }).then(function (fonts) {
        var pn = D.pen(PDF, fonts, null, { kind: 'asset.qr' });
        var M = pn.M, R = pn.R, Wd = pn.W, H = pn.H, FLOOR = pn.BOT + 4, med = fonts.med || fonts.bold, book = fonts.font;
        var pages = [], y;
        var text = function (s, x, yy, size, f, color) { if (s) pn.page.drawText(pn.safe(s), { x: x, y: yy, size: size, font: f || book, color: color || pn.ink }); };
        var width = function (s, size, f) { return (f || book).widthOfTextAtSize(pn.safe(s), size); };
        var code = function (url, x, top, size) {
          var m = qrModules(url);
          if (!m) throw new Error('qr');
          var n = m.length, u = size / n;
          for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
            if (m[r][c]) pn.page.drawRectangle({ x: x + c * u, y: top - (r + 1) * u, width: u + 0.05, height: u + 0.05, color: pn.strong });
          }
        };
        var title = function (name) {
          pn.page = pdf.addPage([Wd, H]); pages.push(pn.page); y = pn.head();
          var tz = D.TITLE, lines = pn.wrap(name, R - M, tz, med);
          y -= 5;
          lines.forEach(function (ln, i) { text(ln, M, y - i * (tz + 4), tz, med, pn.strong); });
          y = y - (lines.length - 1) * (tz + 4) - 12;
          pn.rule(y); y -= 24;
        };
        areas.forEach(function (g) {
          title(g.name || 'Shared equipment');
          if (g.name) {
            /* All gear here, printed once: the larger code, its two lines beside it. */
            code(scanUrl('l=' + encodeURIComponent(g.name)), M, y, QRS.area);
            text('All equipment here', M + QRS.area + 18, y - 40, 15, med, pn.strong);
            text('Scan to take out or return', M + QRS.area + 18, y - 60, 11);
            y -= QRS.area + 32;
          }
          var colW = (R - M) / QRS.cols, cellH = QRS.cell + 10 + QRS.name * 2 * 1.3 + QRS.ref + 4;
          g.items.forEach(function (a, i) {
            var col = i % QRS.cols;
            if (col === 0 && i > 0) y -= cellH + QRS.gapY;
            if (col === 0 && y - cellH < FLOOR) { title(g.name || 'Shared equipment'); }
            var x = M + col * colW, cx = x + (colW - QRS.cell) / 2;
            code(scanUrl('a=' + encodeURIComponent(a.ref)), cx, y, QRS.cell);
            var ty = y - QRS.cell - 10 - QRS.name;
            pn.wrap(a.name, colW - 8, QRS.name, med).slice(0, 2).forEach(function (ln, k) {
              text(ln, x + (colW - width(ln, QRS.name, med)) / 2, ty - k * QRS.name * 1.3, QRS.name, med, pn.strong);
            });
            var nl = Math.min(2, pn.wrap(a.name, colW - 8, QRS.name, med).length);
            text(a.ref, x + (colW - width(a.ref, QRS.ref)) / 2, ty - nl * QRS.name * 1.3 - 2, QRS.ref);
          });
        });
        D.letterFoot(pn, pages, '', '', 0);
        D.meta(pdf, 'QR sheet', 'Shared equipment');
        return pdf.save();
      });
    });
  }

  // ---- Settings › Assets: types ----------------------------------------------
  var GRP_CHOICES = GROUPS.map(function (g) { return [g[0], g[1]]; });
  function openTypes(btn) {
    var sh = $('astTypeSheet');
    if (!sh) return;
    window.ADspaceSheet.show(sh, { opener: btn });
    paintTypes();
  }
  var types = { rows: null, picking: false, picked: {} };
  function paintTypes() {
    var box = $('astTypeList');
    if (!types.rows) UI.skeleton(box, 4);
    rpc('asset_types_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { UI.failLine(box, 'The types', said(r), paintTypes); return; }
      types.rows = d.rows || [];
      drawTypes();
    });
  }
  function drawTypes() {
    var box = $('astTypeList'), biz = Boolean(bridge.may && bridge.may('team.settings', 'work')), del = Boolean(bridge.may && bridge.may('team.settings', 'manage'));
    var n = Object.keys(types.picked).length;
    $('astTypeCount').textContent = types.picking ? n + ' selected' : plural(types.rows.length, 'type', 'types');
    $('astTypeAdd').hidden = types.picking || !biz;
    $('astTypeSelect').hidden = !del || !types.rows.length;
    $('astTypeSelect').textContent = types.picking ? 'Done' : 'Select';
    $('astTypeDel').hidden = !types.picking || !n;
    var grpWord = {}; GROUPS.forEach(function (g) { grpWord[g[0]] = g[1]; });
    box.innerHTML = '<div class="ind-row ind-head ast-trow" aria-hidden="true"><span>Type</span><span>Category</span><span>Useful life</span><span></span></div>' +
      types.rows.map(function (t) {
        var cells = '<span class="ind-name">' + esc(t.name) + (t.count ? ' <small class="muted">' + esc(plural(t.count, 'asset', 'assets')) + '</small>' : '') + '</span>' +
          '<span>' + esc(grpWord[t.grp] || '') + '</span><span>' + (t.life ? esc(plural(t.life, 'year', 'years')) : 'No value') + '</span>';
        if (types.picking) {
          return '<label class="ind-row ast-trow is-picking">' + cells + '<span class="ind-acts"><input type="checkbox" value="' + esc(t.id) + '"' +
            (t.count ? ' disabled' : '') + (types.picked[t.id] ? ' checked' : '') + ' aria-label="Select ' + esc(t.name) + '"></span></label>';
        }
        return '<div class="ind-row ast-trow">' + cells + '<span class="ind-acts">' +
          (biz ? '<button class="iconbtn" type="button" data-t="edit" data-id="' + esc(t.id) + '" aria-label="Edit ' + esc(t.name) + '" title="Edit">' + PEN + '</button>' : '') +
          (del && !t.count ? '<span class="team-act"><button class="kmenu-btn" type="button" data-t="menu" aria-label="More actions for ' + esc(t.name) + '" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" hidden role="menu"><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-t="delete" data-id="' + esc(t.id) +
            '" data-need="team.settings:manage">Delete</button></div></span>' : '') + '</span></div>';
      }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('input[type="checkbox"]'), function (c) {
      c.addEventListener('change', function () { if (c.checked) types.picked[c.value] = true; else delete types.picked[c.value]; drawTypes(); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-t]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var k = b.getAttribute('data-t'), t = types.rows.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          Array.prototype.forEach.call(box.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
          m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
        }
        if (k === 'edit') editType(t, b);
        if (k === 'delete') delTypes([t]);
      });
    });
  }
  function editType(t, b) {
    window.ADspaceConfirm.ask({
      title: t ? 'Edit type' : 'Add type', go: t ? 'Save' : 'Add type', wait: true,
      fields: [
        { name: 'name', label: 'Name', value: t ? t.name : '' },
        { name: 'grp', label: 'Category', choices: GRP_CHOICES, value: t ? t.grp : 'device' },
        { name: 'life', label: 'Useful life', unit: 'years', inputMode: 'numeric', check: 'whole', value: t && t.life ? String(t.life) : '', required: false,
          note: 'Leave empty where the asset holds no value, such as a key.' }
      ]
    }, function (x) {
      return rpc('asset_type_save', { p_id: t ? t.id : null, p_name: x.name, p_grp: x.grp, p_life: x.life === '' ? null : Number(x.life) }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        paintTypes(); if (window.ADspaceSettings && window.ADspaceSettings.refresh) window.ADspaceSettings.refresh('asttypes');
        return '';
      });
    });
  }
  function delTypes(list) {
    window.ADspaceConfirm.ask({
      title: list.length === 1 ? 'Delete type?' : 'Delete ' + plural(list.length, 'type', 'types') + '?', tone: 'danger', go: 'Delete', wait: true,
      body: list.map(function (t) { return t.name; }).join(', ') + ' will be deleted. This cannot be undone.'
    }, function () {
      return list.reduce(function (p, t) {
        return p.then(function (why) {
          if (why) return why;
          return rpc('asset_type_delete', { p_id: t.id }).then(function (r) { var d = r.data || {}; return r.error || d.error ? t.name + ': ' + said(r) : ''; });
        });
      }, Promise.resolve('')).then(function (why) { types.picking = false; types.picked = {}; paintTypes(); return why; });
    });
  }
  function wireTypes() {
    if (!$('astTypeSheet')) return;
    $('astTypeAdd').addEventListener('click', function () { editType(null, this); });
    $('astTypeSelect').addEventListener('click', function () { types.picking = !types.picking; types.picked = {}; drawTypes(); });
    $('astTypeDel').addEventListener('click', function () {
      delTypes(types.rows.filter(function (t) { return types.picked[t.id]; }));
    });
    var shut = function () { window.ADspaceSheet.close(); };
    $('astTypeClose').addEventListener('click', shut);
    $('astTypeDone').addEventListener('click', shut);
  }
  wireTypes();
  /* Settings' row lines: the types, the terms. */
  function settingsLine(id) {
    if (id === 'asttypes') return rpc('asset_types_list').then(function (r) {
      var rows = ((r.data || {}).rows) || [];
      if (r.error || (r.data || {}).error) throw new Error('read');
      return rows.slice(0, 3).map(function (t) { return t.name + ' ' + (t.life ? plural(t.life, 'year', 'years') : 'no value'); }).join(' · ') +
        (rows.length > 3 ? ' · ' + plural(rows.length, 'type', 'types') : '');
    });
    if (id === 'astterms') return rpc('asset_terms_status').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw new Error('read');
      if (!d.version) return 'Not set up';
      return ['Version ' + d.version, d.zh ? 'English and 中文' : 'English', 'in force from ' + day(d.from),
        d.holders ? d.acked + ' of ' + plural(d.holders, 'colleague', 'colleagues') + ' acknowledged' : ''].filter(Boolean).join(' · ');
    });
    return Promise.resolve('');
  }

  window.ADspaceAssets = {
    enter: enter, urlState: urlState, enterMine: enterMine, openMine: function () { mine.d = null; enterMine(); },
    onboardPart: onboardPart, openAssign: openAssign, openTypes: openTypes, openQr: openQr, qrPdf: drawQr, settingsLine: settingsLine,
    close: function () { st.open = null; st.rec = null; st.view = 'register'; }
  };
  if ($('teamAssetsPane') && !$('teamAssetsPane').hidden) enter();
  if ($('mineAssets') && !$('mineAssets').hidden) enterMine();
  /* Team › Assets' ⋯ › Print QR sheet (the Settings review R3). */
  if (window.ADspaceAdmin && window.ADspaceAdmin.tool) window.ADspaceAdmin.tool('astqr', openQr);
})();

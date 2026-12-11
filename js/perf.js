/*
 * Performance reviews — the monthly score, the breach log, the dispute and
 * the signed record.
 *
 * Two readers, one sheet. Management reads everybody's month from Team >
 * Performance, behind the master code; a colleague reads their own released
 * months from My records in the account menu. What each is sent is the
 * database's decision (`perf_*` functions, no table readable directly), so
 * nothing here withholds anything: it draws what arrived.
 *
 * The rules — the six categories, the deduction and its cap, the grade caps,
 * the eligibility rule for a second Baseline month, the paths — are stated
 * once, in `perf_calc()`. This page shows the result the database worked
 * out and never works it out again, so the list, the sheet, the member's
 * view and the printed record cannot disagree.
 */
(function () {
  'use strict';
  /* The agency's profile: its home currency's code and sign (release 4, B2a). */
  var AGENCY = window.ADspaceAgency || {};
  var FILE_GLYPH = window.ADspaceIcons.glyph('file');
  var API = window.ADspaceAPI;
  var db = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  var bridge = window.ADspaceAdmin || {};
  var UI = window.ADspaceState;
  function may(k, l) { return bridge.may ? bridge.may(k, l) : false; }
  /* A module switched off (MODULES, part B): what it shows here leaves. */
  function modOn(k) { var A = window.ADspaceAdmin; return !(A && A.moduleOn) || A.moduleOn(k); }
  function me() { return bridge.me ? bridge.me() : null; }
  /* Deleting a month is an admin's alone (2026-09-27); the database asks again. */
  function esc(s) { return window.ADspaceWords.esc(s); }
  function msg(id, text, kind) {
    var el = $(id); if (!el) return;
    el.textContent = text || ''; el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  // ---- The framework's words ---------------------------------------------------
  /* A category's key, its name and its maximum. The names, the paths and
     the record's print lines are the template store's (restructure release
     16, `performance.*`), read as this script loads (`wordsRead`) and
     waited on before a view that draws them; a read refused says the view
     could not be loaded, never draws a category without its name. */
  var CATS = [
    ['output',     '', 25],
    ['accuracy',   '', 15],
    ['delivery',   '', 15],
    ['client',     '', 20],
    ['comms',      '', 15],
    ['initiative', '', 10]
  ];
  var CAT_WORD = {};
  var WORDS = null, wordsAsk = null;
  function wordsRead() {
    if (WORDS) return Promise.resolve(true);
    if (wordsAsk) return wordsAsk;
    wordsAsk = window.ADspaceTpl.set('performance').then(function (w) {
      wordsAsk = null;
      var keys = CATS.map(function (c) { return 'performance.category.' + c[0]; })
        .concat(['performance.path.development', 'performance.path.accountability',
          'performance.print.issue-once', 'performance.print.no-path', 'performance.print.path-limits']);
      if (!w || keys.some(function (k) { return !w[k]; })) return false;
      CATS.forEach(function (c) { c[1] = w['performance.category.' + c[0]].body; CAT_WORD[c[0]] = c[1]; });
      ['development', 'accountability'].forEach(function (k) {
        PATH[k] = [w['performance.path.' + k].subject, w['performance.path.' + k].body];
      });
      WORDS = w;
      return true;
    });
    return wordsAsk;
  }
  function printWord(k) { return WORDS['performance.print.' + k].body; }
  /* The letter ladder (the user, 2026-11-24): a category is scored by a
     letter, A Exceptional to E Poor, each a fifth of its maximum in steps of
     a point from the top (25: A1 25 to A5 21 … E5 1), and E0 for none. The
     points are stored as before; a stored figure off a step shows its
     nearest step, written once the form is saved. */
  var LETTERS = [['A', 'Exceptional'], ['B', 'Strong'], ['C', 'Meets'], ['D', 'Below'], ['E', 'Poor']];
  function rungs(max) {
    var n = max / 5, out = [];
    LETTERS.forEach(function (L, i) {
      for (var j = 1; j <= n; j++) out.push({ letter: L[0], code: L[0] + j, v: max - i * n - (j - 1) });
    });
    out.push({ letter: 'E', code: 'E0', v: 0 });
    return out;
  }
  function rungOf(v, max) {
    if (v == null || v === '' || isNaN(Number(v))) return null;
    var x = Math.max(0, Math.min(max, Math.round(Number(v))));
    return rungs(max).filter(function (r) { return r.v === x; })[0] || null;
  }
  /* "A2 · 24" where the figure is on a step; the figure alone where it is
     not, so a record keeps the score its grade was worked out from. */
  function rungWord(v, max) {
    var r = rungOf(v, max);
    return r && r.v === Number(v) ? r.code + ' \u00b7 ' + num(r.v) : num(v);
  }
  /* One category's control: the letter (five, so a select), then its steps
     (a segment while four or fewer, else the select), the figure kept in a
     hidden field of the id the page reads, the readout beside. */
  function ladderHtml(id, max, label, v) {
    var r = rungOf(v, max);
    return '<span class="perf-lad" data-ladder="' + id + '" data-max="' + max + '">' +
      '<input type="hidden" id="' + id + '" value="' + (r ? r.v : '') + '">' +
      '<select class="select select-sm perf-lad-letter" id="' + id + 'L" aria-label="' + esc(label) + ', letter">' +
        '<option value=""' + (r ? '' : ' selected') + '>Not set</option>' +
        LETTERS.map(function (L) {
          return '<option value="' + L[0] + '"' + (r && r.letter === L[0] ? ' selected' : '') + '>' + L[0] + ' \u00b7 ' + L[1] + '</option>';
        }).join('') +
      '</select>' +
      '<span class="perf-lad-steps"><select class="select select-sm" id="' + id + 'P" data-seg data-seg-value aria-label="' + esc(label) + ', step"></select></span>' +
    '</span>';
  }
  function ladderOut(id, max) {
    return '<span class="perf-cat-val perf-lad-val" id="' + id + 'V"></span>';
  }
  /* Wires every ladder inside `root`; `changed` runs after each choice. */
  function ladderWire(root, changed) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-ladder]'), function (box) {
      var id = box.getAttribute('data-ladder'), max = Number(box.getAttribute('data-max'));
      var val = $(id), lt = $(id + 'L'), step = $(id + 'P'), out = $(id + 'V');
      var steps = function () {
        var L = lt.value, list = rungs(max).filter(function (r) { return r.letter === L; });
        var want = list.map(function (r) { return r.v + '|' + r.code; }).join(',');
        if (step.__want !== want) {
          step.__want = want;
          step.innerHTML = '';
          list.forEach(function (r) { step.add(new Option(r.code + ' \u00b7 ' + num(r.v), String(r.v))); });
          if (window.ADspaceForm && window.ADspaceForm.segFit) window.ADspaceForm.segFit(step);
        }
        step.closest('.perf-lad-steps').hidden = !L;
        if (L) step.value = val.value;
      };
      var paint = function () {
        var r = rungOf(val.value, max);
        if (out) out.innerHTML = r ? esc(r.code + ' \u00b7 ' + num(r.v)) + '<small> / ' + max + '</small>'
          : '<span class="perf-dash">\u2014</span><small> / ' + max + '</small>';
        if (changed) changed();
      };
      lt.addEventListener('change', function () {
        var top = rungs(max).filter(function (r) { return r.letter === lt.value; })[0];
        val.value = top ? top.v : '';
        steps(); paint();
      });
      step.addEventListener('change', function () { val.value = step.value; paint(); });
      /* Set from outside (the rates' suggestion): the nearest step. */
      val.addEventListener('input', function () {
        var r = rungOf(val.value, max);
        val.value = r ? r.v : '';
        lt.value = r ? r.letter : '';
        steps(); paint();
      });
      steps(); paint();
    });
  }
  /* The total of the six as chosen, said under them. */
  function ladderTotal(prefix, el) {
    if (!el) return;
    var sum = 0, all = true;
    CATS.forEach(function (c) {
      var f = $(prefix + c[0]);
      if (!f || f.value === '') { all = false; return; }
      sum += Number(f.value);
    });
    el.textContent = 'Total ' + num(sum) + ' of 100' + (all ? '' : ' so far');
  }
  /* Each rate's target is the month's Performance setting, answered with
     the review (`result.targets`, 2026-12-07); never typed here. */
  var RATES = [
    ['posting',      'On-time posting',        'delivery'],
    ['timeline',     'Timeline adherence',     'delivery'],
    ['satisfaction', 'Client satisfaction',    'client'],
    ['pacing',       'Budget pacing variance', 'client'],
    ['sla',          'Response within SLA',    'comms']
  ];
  /* A department's name, from the one list kept in Settings, by its id (a
     quarter confirmed before 2026-12-08 by its key). */
  function deptWord(id) {
    var A = window.ADspaceAdmin;
    return id && A && A.deptName ? A.deptName(id) : '';
  }
  var BREACH_CAT = { client: 'Client and account', delivery: 'Delivery and execution',
                     compliance: 'Compliance and platform', asset: 'Assets and finance' };
  var SEV_WORD = { 1: 'Level 1 · Minor', 2: 'Level 2 · Moderate', 3: 'Level 3 · Major', 4: 'Level 4 · Critical' };
  var STATUS = { none: ['Not started', 'is-off'], draft: ['Draft', 'is-off'], released: ['Shared', 'is-warn'],
                 disputed: ['Query raised', 'is-warn'], resolved: ['Query answered', 'is-warn'],
                 acknowledged: ['Acknowledged', 'is-warn'], final: ['Final', 'is-ok'] };
  var GRADES = [['A', '', 'Distinction'], ['B', '', 'Strong'], ['C', '', 'Baseline'], ['D', '', 'Needs support'], ['E', '', 'Improvement plan']];
  /* A grade is a fact about a month, never a status colour (2026-10-07): a
     grey tag whatever it is, so a grade cannot read as an alarm. */
  var GRADE_TONE = { A: '', B: '', C: '', D: '', E: '' };
  var ACTION = {
    A: 'Maintain standard and mentor where needed.',
    B: 'Maintain consistency.',
    C: 'Written improvement report or action plan for the next review cycle.',
    D: 'Intensive training, close guidance and a formal improvement plan.',
    E: 'A formal improvement plan, agreed with management.'
  };
  /* development, accountability: [name, what it means], from the store. */
  var PATH = {};
  var DECISION = { upheld: 'Agreed', partly: 'Partly agreed', not_upheld: 'Not agreed' };

  function dateWord(s) {
    if (!s) return '';
    /* Days and times are Malaysia's (js/clock.js), whatever the device's clock. */
    return ADspaceClock.date(s) || String(s);
  }
  function timeWord(s) {
    var w = s ? ADspaceClock.date(s) : '';
    return w ? w + ', ' + ADspaceClock.clock(s) : '';
  }
  function monthWord(p) { return ADspaceClock.month(String(p).slice(0, 7), { long: true }) || String(p); }
  function num(v) {
    if (v == null || v === '') return '—';
    var n = Number(v);
    return (Math.round(n * 10) / 10).toString();
  }
  function statusChip(s) {
    var w = STATUS[s || 'none'] || STATUS.none;
    return '<span class="chip ' + w[1] + '">' + esc(w[0]) + '</span>';
  }
  function gradeChip(res) {
    if (!res || !res.complete) return '<span class="perf-dash">—</span>';
    return '<span class="chip ' + (GRADE_TONE[res.grade] || '') + '">' + esc(res.grade_word ? res.grade + ' · ' + res.grade_word : res.grade) + '</span>';
  }
  function rewardWord(res) {
    if (!res || !res.complete) return '—';
    return res.eligible ? 'Eligible' : 'Not eligible';
  }

  /* What the database said, in the team's words. */
  var SAID = {
    'bad-month': 'Choose this month or last month.',
    'final': 'That month is final.',
    'bad-move': 'This step is not available for the review as it stands. Refresh the page.',
    'no-code': 'No master code is set. Please ask an admin to set one.',
    'code-needed': 'Locked. Enter the master code again.',
    'denied': 'You do not have permission to open performance reviews. Please ask an admin.',
    'not-team': 'Only a team member can open this.',
    'own-review': 'You cannot change your own review. Please ask another manager.',
    'not-draft': 'A shared month keeps its scores. Revert it to draft to change them.',
    'incomplete': 'Score all six categories first.',
    'no-staff-code': 'Set their Employee ID on the Team page first. The reference is built from it.',
    'stale': 'Not saved. This record was changed by someone else. The latest version is now shown.',
    'bad-score': 'Enter each score within its range.',
    'bad-rate': 'Enter each rate within its range.',
    'bad-date': 'Enter a valid date.',
    'bad-eval-date': 'Choose a date of evaluation from the first day of the month reviewed up to today.',
    'bad-payload': 'Not saved. Please try again.',
    'bad-category': 'Choose a category.',
    'bad-client': 'Choose a client from the list.',
    'bad-severity': 'Choose a lower level than the issue has now.',
    'what-needed': 'Enter a description.',
    'withdrawn': 'This issue has been withdrawn. Restore it to edit it.',
    'issue-not-found': 'This issue no longer exists. Refresh the page.',
    'not-withdrawn': 'Withdraw this issue before you delete it.',
    'reason-needed': 'Enter a reason.',
    'cannot-return': 'Only a shared month with no query can go back to draft.',
    'open-dispute': 'Answer the query first.',
    'not-released': 'Share it first.',
    'already-decided': 'Already answered.',
    'bad-decision': 'Choose a decision.',
    'dispute-closed': 'This month can no longer be queried.',
    'window-closed': 'The time to raise a query has passed.',
    'nothing-disputed': 'Tick at least one item.',
    'bad-item': 'That item cannot be queried.',
    'not-final': 'Only a final record can be reopened.',
    'confirm-mismatch': 'The name and month typed do not match.',
    'admin-only': 'Only an admin can do this. Please ask an admin.',
    'shared': 'That month has been shared, so it can no longer be rated.',
    'not-reviewed': 'That month is not open to rate.',
    'not-found': 'This review no longer exists. Refresh the page.'
  };
  /* An issue's own refusal names the issue, never the review. */
  function issueErr(d) { return d && d.error === 'not-found' ? { error: 'issue-not-found' } : d; }
  function said(d) {
    if (!d || !d.error) return '';
    if (d.error === 'db') {
      return /Could not find the function|schema cache|PGRST202/i.test(d.message || '')
        ? 'This feature is not available yet. Please contact an admin.' : (d.message || 'Not saved.');
    }
    if (d.error === 'bad-month' && d.from) return RW_SAID['bad-month'];
    if (d.error === 'period-confirmed') return (d.word || 'Its period') + ' is confirmed. Reopen it under ' + (d.kind === 'quarter' ? 'Quarters' : 'Bonus and trip') + ' first.';
    if (d.error === 'window-open') return 'Queries are open until ' + timeWord(d.until) + '.';
    if (d.error === 'month-released') return (d.month || 'That month') + ' is shared. Revert it to draft to change its issues.';
    if (d.error === 'wrong-code') return 'Incorrect code. ' + d.left + (d.left === 1 ? ' attempt' : ' attempts') + ' left.';
    if (d.error === 'locked') return 'Too many incorrect attempts. Please try again after ' + timeWord(d.until) + '.';
    if (d.error === 'bad-score' && d.max) return 'Enter a score from 0 to ' + d.max + ', in steps of 0.1.';
    return SAID[d.error] || d.error;
  }

  // ---- The unlock ----------------------------------------------------------------
  /* The token the master code produced, for this tab only: the open tab
     keeps it alive for the whole session (simplicity audit #8, QR
     2026-12-09), closing the tab ends it here, and the database ends it 15
     minutes after the tab last asked (a device asleep, a tab frozen). */
  var TOKEN_KEY = 'adspace-perf-token';
  var UNLOCK_MS = 15 * 60 * 1000;
  var token = null;
  var lastUse = 0;
  function readToken() {
    try {
      var t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
      if (t && t.until > Date.now()) return t.token;
    } catch (e) {}
    return null;
  }
  function keepToken(t) {
    token = t || null;
    if (t) lastUse = Date.now();
    try {
      if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token: t, until: Date.now() + UNLOCK_MS }));
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  function call(fn, args, then) {
    var done = false;
    var back = function (d) { if (done) return; done = true; then(d || {}); };
    try {
      db.rpc(fn, args || {}).then(function (r) {
        if (r.error) { back({ error: 'db', message: r.error.message }); return; }
        var d = r.data || {};
        if (args && args.p_token) {
          if (d.error === 'code-needed' || d.error === 'no-code') { lockedOut(d); back(d); return; }
          if (!d.error) keepToken(args.p_token);
        }
        back(d);
      /* .then(ok).catch(bad): a throw inside the answer's own handling is
         caught too; `back` answers once (audit 2026-11-15). */
      }).catch(function (e) { back({ error: 'db', message: String((e && e.message) || e) }); });
    } catch (e) { back({ error: 'db', message: String((e && e.message) || e) }); }
  }

  var st = {
    tab: 'members', urlRead: false,
    period: defaultPeriod(), month: null, find: '', filter: '',
    rec: null, mode: null, mine: null, editing: null, gate: null
  };
  /* A month is reviewed after it ends, so the page opens on the month just
     gone. */
  function defaultPeriod() {
    return ADspaceClock.addMonths(ADspaceClock.today(), -1) + '-01';
  }

  // ---- Team: the two tabs -----------------------------------------------------------
  function enterTeam() {
    if (!st.urlRead) {
      st.urlRead = true;
      var q = new URLSearchParams(location.search);
      if (q.get('tab') === 'performance') st.tab = 'performance';
      /* Access moved to Settings › People › Roles and access (ROLES AND
         ACCESS, 2026-12-09): an admin's old address opens it; anyone
         else's lands on Members. */
      if (q.get('tab') === 'groups' && window.ADspaceAdmin && window.ADspaceAdmin.isAdmin && window.ADspaceAdmin.isAdmin()) {
        setTimeout(function () {
          history.replaceState(null, '', '/admin/?s=settings&tab=people&card=roles');
          window.ADspaceAdmin.show('settings');
        }, 0);
      }
      if (q.get('tab') === 'health') st.tab = 'health';
      if (q.get('tab') === 'assets') st.tab = 'assets';
      if (/^\d{4}-\d{2}$/.test(q.get('m') || '')) st.period = q.get('m') + '-01';
      /* The rewards views (2026-09-28) and the quarter or period they show. */
      var pv = q.get('view'), qq = q.get('q');
      if (pv === 'quarters' || pv === 'company' || pv === 'commission') st.pv = pv;
      if (/^\d{4}-(01|04|07|10)$/.test(qq || '') && qq + '-01' >= FIRST_QUARTER) {
        if (st.pv === 'quarters') st.q = qq + '-01';
        if (st.pv === 'company') st.pf = halfOf(qq + '-01');
      }
    }
    var canMembers = may('team', 'view'), canPerf = may('team.performance', 'view');
    /* Team: Health is an admin's alone, behind the master code
       (2026-10-18, Team audit 11). */
    var canHealth = Boolean(window.ADspaceAdmin && window.ADspaceAdmin.isAdmin && window.ADspaceAdmin.isAdmin());
    /* Assets (COMPANY ASSETS, 2026-12-05): Team › Assets at View. */
    var canAssets = may('team.assets', 'view');
    if (!canAssets && st.tab === 'assets') st.tab = 'members';
    if (!canPerf && st.tab === 'performance') st.tab = 'members';
    if (!canHealth && st.tab === 'health') st.tab = 'members';
    if (!canMembers && st.tab === 'members') st.tab = canAssets ? 'assets' : canPerf ? 'performance' : 'health';
    /* Members and Groups are one permission, Performance another and Health
       a third; the strip draws whenever there is more than one tab. */
    $('teamTabs').hidden = (canMembers ? 1 : 0) + (canAssets ? 1 : 0) + (canPerf ? 1 : 0) + (canHealth ? 1 : 0) < 2;
    $('teamTabAssets').hidden = !canAssets;
    $('teamTabMembers').hidden = !canMembers;
    $('teamTabPerf').hidden = !canPerf;
    $('teamTabHealth').hidden = !canHealth;
    Array.prototype.forEach.call(document.querySelectorAll('#teamTabs .tab'), function (b) {
      var on = b.getAttribute('data-tab') === st.tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
    });
    $('teamMembersPane').hidden = st.tab !== 'members';
    $('teamAssetsPane').hidden = st.tab !== 'assets';
    $('teamPerfPane').hidden = st.tab !== 'performance';
    $('teamHealthPane').hidden = st.tab !== 'health';
    $('perfTools').hidden = st.tab !== 'performance';
    if (st.tab === 'members') { if (window.ADspaceTeam) window.ADspaceTeam.enter(); }
    else if (st.tab === 'health') { if (window.ADspaceHealth) window.ADspaceHealth.enterTeam(); }
    else if (st.tab === 'assets') { if (window.ADspaceAssets) window.ADspaceAssets.enter(); else if (bridge.need) bridge.need('assets').then(function () { if (window.ADspaceAssets && st.tab === 'assets') window.ADspaceAssets.enter(); }); }
    else enterPerf();
  }
  Array.prototype.forEach.call(document.querySelectorAll('#teamTabs .tab'), function (b) {
    b.addEventListener('click', function () {
      st.tab = b.getAttribute('data-tab');
      enterTeam();
      if (bridge.setUrl) bridge.setUrl();
    });
  });

  /* At a desk the gear and the padlock close the Team tab row; on a phone
     they close the Performance view row, so the three Team tabs keep their
     whole words (the user, 2026-10-07). */
  var TOOLS_PHONE = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  function placeTools() {
    var tools = $('perfTools'), phone = TOOLS_PHONE && TOOLS_PHONE.matches;
    var home = phone ? document.querySelector('#perfOpen .perf-views') : document.querySelector('.tabline');
    if (home && tools.parentNode !== home) home.appendChild(tools);
    tools.classList.toggle('is-in-views', !!phone);
  }
  if (TOOLS_PHONE) {
    if (TOOLS_PHONE.addEventListener) TOOLS_PHONE.addEventListener('change', placeTools);
    else if (TOOLS_PHONE.addListener) TOOLS_PHONE.addListener(placeTools);
  }
  placeTools();

  function enterPerf() {
    token = token || readToken();
    wordsRead().then(function (ok) {
      if (ok) { enterPerfRead(); return; }
      $('perfLock').hidden = true;
      $('perfOpen').hidden = false;
      UI.failLine($('perfList'), 'Performance reviews', '', enterPerf);
    });
  }
  function enterPerfRead() {
    call('perf_gate_info', {}, function (g) {
      st.gate = g;
      if (g.error) { showLock(g); return; }
      if (!g.code_set) { showLock({ error: 'no-code' }); return; }
      if (g.locked_until) { showLock({ error: 'locked', until: g.locked_until }); return; }
      if (!token) { showLock(null); if (readDraft()) msg('perfLockMsg', LOCK_LINE, 'warn'); return; }
      if (!restoreDraft()) loadView();
    });
  }

  /* The padlock beside Performance says which state the reviews are in. */
  var PAD_SHUT = window.ADspaceIcons.glyph('lock');
  var PAD_OPEN = window.ADspaceIcons.glyph('unlock');
  /* An edit carries its pen, as every Edit in the console does. */
  var PEN_MARK = window.ADspaceIcons.glyph('pen');
  function padlock(open) {
    var b = $('perfLockBtn');
    b.innerHTML = open ? PAD_OPEN : PAD_SHUT;
    b.classList.toggle('is-open', open);
    b.setAttribute('aria-label', open ? 'Unlocked. Lock performance reviews' : 'Locked');
    b.title = open ? 'Lock' : 'Locked';
  }
  function showLock(why) {
    padlock(false);
    $('perfLock').hidden = false;
    $('perfOpen').hidden = true;
    var blocked = why && (why.error === 'no-code' || why.error === 'denied' || why.error === 'db');
    $('perfLockForm').hidden = Boolean(blocked);
    msg('perfLockMsg', why ? said(why) : '', why ? (why.error === 'code-needed' || why.error === 'expired' ? '' : 'err') : '');
  }
  /* The database said the unlock has gone. Whatever was open closes, so a
     record is never left on the screen after the database stopped serving it. */
  function lockedOut(d) {
    keepToken(null);
    var kept = false;
    if (window.ADspaceSheet && window.ADspaceSheet.isOpen($('perfSheet')) && st.mode === 'manage') {
      kept = keepDraft();
      keepOnClose = true;
      window.ADspaceSheet.close();
      keepOnClose = false;
    }
    st.month = null; st.flex = null; st.quarter = null; st.periodData = null; st.com = null;
    if (!$('teamPerfPane').hidden) {
      showLock(d);
      if (kept || readDraft()) msg('perfLockMsg', LOCK_LINE, 'warn');
    }
  }

  /* Typing in a review outlives the lock (QR, 2026-12-08; docs/rules/performance.md). */
  var DRAFT_KEY = 'adspace-perf-draft';
  var TOUCH_MS = 4 * 60 * 1000, DRAFT_MS = 60 * 60 * 1000;
  var sheetEdited = false, touching = false;
  var LOCK_LINE = 'Locked after ' + UNLOCK_MS / 60000 + ' minutes of inactivity. Enter the master code to continue with your unsaved changes.';
  var keepOnClose = false;
  function draftFields() {
    return Array.prototype.filter.call($('pvBody').querySelectorAll('input[id], textarea[id], select[id]'), function (el) {
      return !/^pvS_.*[LP]$/.test(el.id) && !el.hasAttribute('data-nodraft') && (el.type || '') !== 'file';
    });
  }
  function fieldVals() {
    var vals = {};
    draftFields().forEach(function (el) { vals[el.id] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value; });
    return vals;
  }
  function putVals(vals) {
    var back = 0;
    restoring = true;
    Object.keys(vals).forEach(function (id) {
      var el = $(id);
      if (!el || !$('pvBody').contains(el) || el.disabled || el.readOnly) return;
      back++;
      if (el.type === 'checkbox') el.checked = vals[id] === '1'; else el.value = vals[id];
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (!/^pvS_/.test(id)) el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    restoring = false;
    return back;
  }
  function keepDraft() {
    if (!st.rec || st.mode !== 'manage') return false;
    var fields = {}, any = false;
    Object.keys(fstate).forEach(function (f) {
      var el = fieldEl(f);
      if (!el) return;
      fields[f] = { v: el.value, prior: fstate[f].prior };
      any = true;
    });
    var vals = {};
    if (sheetEdited) {
      var all = fieldVals();
      Object.keys(all).forEach(function (id) { if (!fieldOfId(id)) { vals[id] = all[id]; any = true; } });
    }
    if (!any) { dropDraft(); return false; }
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ member: st.rec.team_member_id, period: st.rec.period,
        rev: st.rec.id ? st.rec.rev : 0, at: Date.now(), vals: vals, fields: fields }));
    } catch (e) { return false; }
    return true;
  }
  function readDraft() {
    try {
      var d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (d && d.member && d.period && Date.now() - d.at < DRAFT_MS) return d;
    } catch (e) {}
    dropDraft();
    return null;
  }
  function dropDraft() { try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {} }
  function restoreDraft() {
    var d = readDraft();
    if (!d) return false;
    st.period = String(d.period).slice(0, 10);
    loadView();
    openReview(d.member, null, function () {
      dropDraft();
      var back = putVals(d.vals || {});
      if (back) sheetEdited = true;
      var fields = d.fields || {};
      Object.keys(fields).forEach(function (f) {
        var el = fieldEl(f);
        if (!el || el.disabled) return;
        putVals((function () { var o = {}; o[el.id] = fields[f].v; return o; })());
        fstate[f] = { at: 'pending', prior: fields[f].prior == null ? null : fields[f].prior };
        back++;
        saveField(f);
      });
      if (back) msg('pvMsg', 'Your unsaved changes are shown again.', 'warn');
    });
    if (bridge.setUrl) bridge.setUrl();
    return true;
  }
  function inPerf(el) {
    return !!(el && el.closest && (el.closest('#perfSheet') || el.closest('#teamPerfPane')));
  }
  /* Typing in a review is kept for the tab as it is typed. */
  function onUse(e) {
    if (!e.isTrusted || !inPerf(e.target)) return;
    if ((e.type === 'input' || e.type === 'change') && e.target.closest('#perfSheet') && st.mode === 'manage') { sheetEdited = true; keepDraft(); }
    touch();
  }
  ['input', 'change', 'keydown', 'pointerdown', 'wheel'].forEach(function (k) {
    document.addEventListener(k, onUse, { capture: true, passive: true });
  });
  /* The open tab keeps the unlock for the session, used or not: asked
     again at most once in four minutes. */
  function touch() {
    if (!token || touching || Date.now() - lastUse < TOUCH_MS) return;
    touching = true;
    call('perf_settings_read', { p_token: token }, function () { touching = false; });
  }
  setInterval(touch, 20000);

  $('perfLockForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var code = $('perfCode').value;
    if (!code) { msg('perfLockMsg', 'Enter the master code.', 'err'); return; }
    $('perfUnlock').disabled = true;
    call('perf_unlock', { p_code: code }, function (d) {
      $('perfUnlock').disabled = false;
      $('perfCode').value = '';
      if (d.error) { msg('perfLockMsg', said(d), 'err'); return; }
      keepToken(d.token);
      msg('perfLockMsg', '');
      if (!restoreDraft()) loadView();
    });
  });

  $('perfLockBtn').addEventListener('click', function () {
    if (!$('perfLockBtn').classList.contains('is-open')) { if (!$('perfLockForm').hidden) $('perfCode').focus(); return; }
    dropDraft();
    lock(function () { showLock(null); msg('perfLockMsg', 'Locked.', ''); });
  });
  function lock(then) {
    var t = token || readToken();
    keepToken(null);
    st.month = null; st.flex = null; st.quarter = null; st.periodData = null; st.com = null;
    if (!t) { if (then) then(); return; }
    call('perf_lock', { p_token: t }, function () { if (then) then(); });
  }

  // ---- The month ----------------------------------------------------------------------
  var FIRST_MONTH = '2026-06-01';
  function monthOptions() {
    var sel = $('perfMonth'), out = [], now = ADspaceClock.today();
    /* Reviews begin with June 2026 (the user, 2026-09-24): no month before
       it is offered. */
    for (var i = 0; i < 13; i++) {
      var k = ADspaceClock.addMonths(now, -i) + '-01';
      if (k < FIRST_MONTH) break;
      out.push('<option value="' + k + '">' + esc(monthWord(k)) + '</option>');
    }
    sel.innerHTML = out.join('');
    if (!sel.querySelector('option[value="' + st.period + '"]')) {
      sel.insertAdjacentHTML('beforeend', '<option value="' + esc(st.period) + '">' + esc(monthWord(st.period)) + '</option>');
    }
    sel.value = st.period;
  }
  function loadMonth() {
    padlock(true);
    $('perfLock').hidden = true;
    $('perfOpen').hidden = false;
    monthOptions();
    if (!st.month) UI.skeleton($('perfList'), 4);
    call('perf_month', { p_token: token, p_period: st.period }, function (d) {
      if (d.error) {
        if (d.error === 'code-needed' || d.error === 'no-code') return;
        UI.failLine($('perfList'), 'The month', said(d), loadMonth);
        return;
      }
      st.month = d;
      paintMonth();
      loadFlex();
    });
  }
  $('perfMonth').addEventListener('change', function () {
    st.period = this.value;
    st.month = null; st.flex = null;
    loadMonth();
    if (bridge.setUrl) bridge.setUrl();
  });
  $('perfFind').addEventListener('input', function () {
    var v = this.value.trim().toLowerCase();
    if (v === st.find) return;
    st.find = v; paintMonth();
  });
  $('perfState').addEventListener('change', function () {
    if (this.value === st.filter) return;
    st.filter = this.value; paintMonth();
  });

  function stateOf(p) { return p.review ? p.review.status : 'none'; }
  function paintMonth() {
    var box = $('perfList');
    if (!st.month || st.pv !== 'months') return;
    var people = st.month.people || [];
    var shown = people.filter(function (p) {
      if (st.find && String(p.name || '').toLowerCase().indexOf(st.find) < 0) return false;
      if (st.filter && stateOf(p) !== st.filter) return false;
      return true;
    });
    /* The month is the people management put on the review list, and anybody
       whose review of this month has begun whatever the list now says. */
    var onList = function (p) { return p.reviewed || Boolean(p.review); };
    var reviewed = shown.filter(onList);
    var all = people.filter(onList).length;
    $('perfCount').textContent = (st.find || st.filter)
      ? reviewed.length + ' of ' + all : all + (all === 1 ? ' person' : ' people');
    if (!all) {
      UI.emptyLine(box, 'Nobody on the review list.', may('team.performance', 'work') ? 'Review list' : '', openRoster);
      return;
    }
    if (!shown.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        st.find = ''; st.filter = '';
        $('perfFind').value = ''; $('perfState').value = '';
        paintMonth();
      });
      return;
    }
    box.innerHTML = '';
    var G = window.ADspaceGroup;
    var disputed = reviewed.filter(function (p) { return stateOf(p) === 'disputed'; }).length;
    box.appendChild(G.section({
      route: 'team-perf', key: 'reviewed', name: monthWord(st.period), count: reviewed.length,
      marks: disputed ? '<span class="chip is-warn">' + disputed + (disputed === 1 ? ' query' : ' queries') + '</span>' : '',
      shut: false,
      table: function () { return perfTable(reviewed); }
    }));
    var fx = flexSection();
    if (fx) box.appendChild(fx);
  }
  function perfTable(list) {
    var t = window.ADspaceGroup.table('perf-row', ['Person', 'Status', 'Score', 'Grade', 'Reward', '']);
    if (!list.length) {
      var e = document.createElement('div');
      e.className = 'emptyline'; e.innerHTML = '<b>No colleagues.</b>';
      t.appendChild(e);
      return t;
    }
    window.ADspaceGroup.more(t, list, 30, '', perfRow);
    return t;
  }
  function perfRow(p) {
    var r = p.review, res = r && r.result;
    var el = document.createElement('div');
    el.className = 'crm-row perf-row';
    el.setAttribute('data-member', p.team_member_id);
    var meta = [deptWord(p.department)].filter(Boolean);
    if (p.breaches) meta.push(p.breaches + (p.breaches === 1 ? ' issue' : ' issues'));
    var sum = res && res.complete ? [num(res.final), res.grade_word, rewardWord(res)].filter(Boolean).join(' · ') : '';
    el.innerHTML =
      '<button class="perf-open" type="button"><b>' + esc(p.name) + '</b>' +
        (meta.length ? '<small>' + esc(meta.join(' · ')) + '</small>' : '') + '</button>' +
      '<span class="perf-state">' + statusChip(stateOf(p)) + '</span>' +
      '<span class="perf-score perf-fig">' + (res && res.complete ? esc(num(res.final)) : '<span class="perf-dash">—</span>') + '</span>' +
      '<span class="perf-grade perf-fig">' + gradeChip(res) + '</span>' +
      '<span class="perf-reward perf-fig">' + esc(rewardWord(res)) + '</span>' +
      '<span class="perf-sum perf-fig">' + esc(sum) + '</span>' +
      '<span class="team-act">' +
        '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' +
          window.ADspaceIcons.glyph('more') + '</button>' +
        '<div class="kmenu" data-menu hidden><button class="kmenu-item" data-g="2" data-a="profile" type="button" role="menuitem">Review profile</button>' +
          (r && r.id && may('team.perfadmin', 'work') ? '<button class="kmenu-item is-danger" data-g="6" data-a="delete" type="button" role="menuitem">Delete</button>' : '') + '</div>' +
      '</span>';
    el.querySelector('.perf-open').addEventListener('click', function () { openReview(p.team_member_id, this); });
    var btn = el.querySelector('[data-a="menu"]'), menu = el.querySelector('[data-menu]');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutRowMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(btn, menu);
    });
    el.querySelector('[data-a="profile"]').addEventListener('click', function () {
      shutRowMenus();
      openProfile(p, btn);
    });
    var delBtn = el.querySelector('[data-a="delete"]');
    if (delBtn) delBtn.addEventListener('click', function () {
      shutRowMenus();
      askDelete({ id: r.id, status: r.status, name: p.name, month: st.month && st.month.month }, btn);
    });
    return el;
  }
  /* Delete a member's month (an admin, any state). The name and the month
     are typed back and a reason given; the sheet says what the member has
     already seen, and that a downloaded copy then reads Void on the verify
     page. There is no restore. */
  var SEEN = { released: 'shared with them', disputed: 'queried by them', resolved: 'answered',
               acknowledged: 'acknowledged by them', 'final': 'final' };
  function askDelete(rec, opener) {
    if (!rec.id || !window.ADspaceConfirm) return;
    var typed = (rec.name + ' ' + (rec.month || '')).trim();
    var seen = rec.status && rec.status !== 'draft'
      ? 'This month has been ' + (SEEN[rec.status] || 'shared') + '. A downloaded copy will read Void on the verify page. '
      : '';
    /* The ⋯ has shut, so its button holds the focus the sheet hands back. */
    if (opener && opener.focus) opener.focus();
    window.ADspaceConfirm.ask({
      title: 'Delete ' + rec.name + '\u2019s ' + (rec.month || 'month'),
      body: seen + 'The review, its scores and any query will be deleted. The history keeps who deleted it and why. This cannot be undone.',
      go: 'Delete', tone: 'danger',
      fields: [
        { name: 'who', label: 'Type ' + typed + ' to confirm', match: typed, mismatch: 'Type ' + typed + ' to confirm.' },
        { name: 'why', label: 'Reason', need: 'Enter a reason.' }
      ]
    }, function (v) {
      call('perf_delete', { p_token: token, p_review: rec.id, p_confirm: v.who, p_reason: v.why }, function (d) {
        var where = rec.sheet ? 'pvMsg' : 'perfMsg';
        if (d.error) { msg(where, said(d), 'err'); return; }
        if (rec.sheet && window.ADspaceSheet) window.ADspaceSheet.close();
        msg('perfMsg', rec.name + '\u2019s ' + (d.month || rec.month || 'month') + ' deleted.', 'ok');
        loadMonth();
      });
    });
  }
  function shutRowMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#perfList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#perfList .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutRowMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#perfList .team-act')) shutRowMenus();
  });

  // ---- The review list -----------------------------------------------------------------
  /* A tick per colleague, Employee ID first and A to Z. A tick added puts
     them on from this month; one taken off takes them off from the next,
     because a review already begun this month stays where it is. */
  function openRoster() {
    if (!st.month) return;
    var F = window.ADspaceForm;
    /* A system account (2026-10-08) is never put on the review list. */
    var S = window.ADspaceAdmin;
    /* A colleague who has left is listed for a month they were reviewed in,
       never offered for the list (2026-11-15). */
    var people = (S && S.choosable ? S.choosable(st.month.people) : (st.month.people || [])).sort(F.byStaff);
    $('prList').innerHTML = people.map(function (p) {
      return '<label class="tickline"><input type="checkbox" data-id="' + esc(p.team_member_id) + '"' +
        (p.reviewed ? ' checked' : '') + '> <span>' + esc(F.named(p.staff_code, p.name)) + '</span></label>';
    }).join('');
    msg('prMsg', '');
    window.ADspaceSheet.show($('perfRosterSheet'), { opener: $('perfRosterBtn') });
  }
  $('perfRosterBtn').addEventListener('click', openRoster);
  $('prClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('prCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('prSave').addEventListener('click', function () {
    var btn = this;
    var was = {};
    (st.month.people || []).forEach(function (p) { was[p.team_member_id] = Boolean(p.reviewed); });
    var changes = Array.prototype.filter.call($('prList').querySelectorAll('input[data-id]'), function (c) {
      return c.checked !== was[c.getAttribute('data-id')];
    });
    if (!changes.length) { window.ADspaceSheet.close(); return; }
    btn.disabled = true;
    var left = changes.length, failed = null;
    changes.forEach(function (c) {
      call('perf_profile_set', { p_token: token, p_member: c.getAttribute('data-id'), p_payload: { reviewed: c.checked } }, function (d) {
        if (d.error) failed = failed || d;
        if (--left) return;
        btn.disabled = false;
        if (failed) { msg('prMsg', said(failed), 'err'); return; }
        window.ADspaceSheet.clean();
        window.ADspaceSheet.close();
        loadMonth();
      });
    });
  });

  // ---- The review profile ---------------------------------------------------------------
  var profileFor = null;
  function openProfile(p, opener) {
    profileFor = p;
    $('ppTitle').textContent = p.name;
    /* The department is set on the Members tab and only read here; Edit on
       Members opens that person's own record there. */
    $('ppFacts').innerHTML = [['Department', deptWord(p.department)]]
      .map(function (f) {
        return '<div><dt>' + f[0] + '</dt><dd' + (f[1] ? '' : ' class="is-empty"') + '>' + esc(f[1] || 'Not set') + '</dd></div>';
      }).join('');
    $('ppEditTeam').hidden = !(may('team', 'manage') && window.ADspaceTeam && window.ADspaceTeam.open);
    $('ppAds').checked = Boolean(p.runs_ads);
    $('ppReviewed').checked = Boolean(p.reviewed);
    msg('ppMsg', '');
    window.ADspaceSheet.show($('perfProfileSheet'), { opener: opener });
  }
  $('ppClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('ppCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('ppEditTeam').addEventListener('click', function () {
    if (!profileFor) return;
    var id = profileFor.team_member_id;
    window.ADspaceSheet.close();
    /* The colleague's record, where every value is changed where it is
       read (TEAM2-6, 2026-10-24). */
    st.tab = 'members';
    enterTeam();
    window.ADspaceTeam.open(id);
  });
  $('ppSave').addEventListener('click', function () {
    if (!profileFor) return;
    var btn = this; btn.disabled = true;
    call('perf_profile_set', { p_token: token, p_member: profileFor.team_member_id, p_payload: {
      runs_ads: $('ppAds').checked, reviewed: $('ppReviewed').checked } }, function (d) {
      btn.disabled = false;
      if (d.error) { msg('ppMsg', said(d), 'err'); return; }
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      msg('perfMsg', 'Saved.', 'ok');
      loadMonth();
    });
  });

  // ---- One review, in the sheet --------------------------------------------------------
  function openReview(memberId, opener, then) {
    st.mode = 'manage';
    st.editing = null;
    showSheet(opener);
    UI.skeleton($('pvBody'), 4);
    call('perf_open', { p_token: token, p_member: memberId, p_period: st.period }, function (d) {
      if (d.error) {
        if (d.error === 'code-needed' || d.error === 'no-code') return;
        $('pvBody').innerHTML = '';
        UI.failLine($('pvBody'), 'The review', said(d), function () { openReview(memberId); });
        return;
      }
      st.rec = d;
      paintSheet();
      openLive(d);
      if (then) then();
    });
  }
  function reread(then) {
    var r = st.rec;
    if (st.mode === 'mine') {
      call('perf_mine', {}, function (d) {
        if (d.error) return;
        st.mine = d.reviews || [];
        var fresh = st.mine.filter(function (x) { return x.id === r.id; })[0];
        if (fresh) { st.rec = fresh; paintSheet(); }
        paintMine();
        if (then) then();
      });
      return;
    }
    call('perf_open', { p_token: token, p_member: r.team_member_id, p_period: r.period }, function (d) {
      if (d.error) return;
      st.rec = d; paintSheet();
      if (then) then();
    });
  }

  var sheetDirty = false;
  function showSheet(opener) {
    sheetDirty = false;
    sheetEdited = false;
    painted = '';
    closeLive();
    checksFor = {};
    $('pvTitle').textContent = '';
    $('pvCtx').hidden = true;
    $('pvStatus').textContent = '';
    $('pvStatus').className = 'chip';
    $('pvRef').hidden = true;
    $('pvMenuWrap').hidden = true;
    $('pvFoot').hidden = true;
    window.ADspaceSheet.show($('perfSheet'), {
      opener: opener,
      onClose: function () {
        var dirty = sheetDirty;
        if (!keepOnClose) dropDraft();
        closeLive();
        st.rec = null; st.editing = null;
        if (dirty && st.mode === 'manage' && token) loadMonth();
      }
    });
    var body = $('pvBody'); if (body) body.scrollTop = 0;
  }
  $('pvClose').addEventListener('click', function () { window.ADspaceSheet.close(); });

  /* The ⋯ answers Escape before the sheet under it does. */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || $('pvMenu').hidden) return;
    e.preventDefault(); e.stopImmediatePropagation();
    shutPvMenu(); $('pvMenuBtn').focus();
  }, true);
  function shutPvMenu() { $('pvMenu').hidden = true; $('pvMenuBtn').setAttribute('aria-expanded', 'false'); }
  $('pvMenuBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var open = $('pvMenu').hidden;
    $('pvMenu').hidden = !open;
    this.setAttribute('aria-expanded', String(open));
    if (open) window.ADspaceMenu.place(this, $('pvMenu'));
  });
  document.addEventListener('click', function (e) {
    if (!$('pvMenu').hidden && !e.target.closest('#pvMenuWrap')) shutPvMenu();
  });
  Array.prototype.forEach.call($('pvMenu').querySelectorAll('.kmenu-item'), function (b) {
    b.addEventListener('click', function () {
      shutPvMenu();
      var a = b.getAttribute('data-a');
      if (a === 'print') { printOne(st.rec, $('pvMenuBtn')); return; }
      if (a === 'delete') {
        var rr = st.rec || {};
        askDelete({ id: rr.id, status: rr.status, name: (rr.member && rr.member.name) || '', month: rr.month, sheet: true }, $('pvMenuBtn'));
        return;
      }
      st.editing = a;
      paintSheet();
      var f = $('pvReason'); if (f) f.focus();
    });
  });

  function manage() { return st.mode === 'manage'; }
  function canWork() { return manage() && may('team.performance', 'work'); }

  /* The head's line: the month and the colleague (or who reviewed it), then
     how many times the record was checked on /verify/ (VERIFY CHECKS
     COUNTED, 2026-11-21), read once a record is opened. */
  var checksFor = {};
  function paintCtx(r) {
    var m = r.member || {};
    var said = r.id && window.ADspaceSeal ? window.ADspaceSeal.checksWord(checksFor[r.id]) : '';
    var ctx = (manage()
      ? [r.month, deptWord(m.department), said]
      : [r.reviewer ? 'Reviewed by ' + r.reviewer : '', said]).filter(Boolean).join(' · ');
    $('pvCtx').textContent = ctx;
    $('pvCtx').hidden = !ctx;
    if (r.id && r.serial && !(r.id in checksFor) && window.ADspaceSeal) {
      checksFor[r.id] = null;
      window.ADspaceSeal.checksOf('perf', r.id).then(function (n) {
        checksFor[r.id] = n;
        if (n && st.rec && st.rec.id === r.id) paintCtx(st.rec);
      });
    }
  }

  var painted = '';
  function paintMenu(r, inCard) {
    var items = {
      print: Boolean(r.id) && r.status !== 'draft' && !inCard,
      'return': canWork() && r.status === 'released' && !(r.disputes || []).length,
      reopen: manage() && may('team.performance', 'manage') && r.status === 'final',
      'delete': manage() && may('team.perfadmin', 'work') && Boolean(r.id)
    };
    var any = false;
    Array.prototype.forEach.call($('pvMenu').querySelectorAll('.kmenu-item'), function (b) {
      var on = Boolean(items[b.getAttribute('data-a')]);
      b.hidden = !on; any = any || on;
    });
    $('pvMenuWrap').hidden = !any;
  }
  function paintSheet() {
    var r = st.rec;
    if (!r) return;
    /* The same draft drawn again keeps its unsaved typing. */
    var key = [r.team_member_id, r.period, r.id ? r.rev : 0].join('|');
    var typed = manage() && sheetEdited && painted === key && r.status === 'draft' && $('pvBody') ? fieldVals() : null;
    painted = key;
    var res = r.result || {};
    var m = r.member || {};
    $('pvTitle').textContent = manage() ? (m.name || '') : r.month;
    paintCtx(r);
    var w = STATUS[r.id ? r.status : 'none'] || STATUS.none;
    $('pvStatus').textContent = w[0];
    $('pvStatus').className = 'chip ' + w[1];
    $('pvRef').hidden = !r.serial;
    $('pvRef').textContent = r.serial || '';
    $('pvRef').setAttribute('aria-label', r.serial ? 'Copy ' + r.serial : '');
    /* Download is offered once on the screen: in the next card where it
       stands there (the member's any shared month, management's final one),
       else in the ⋯. */
    var inCard = manage() ? r.status === 'final' : r.status !== 'draft';
    paintMenu(r, inCard);

    var draft = manage() && canWork() && r.status === 'draft';
    /* The rates come before the scores they suggest (the user, 2026-10-11). */
    var html = nextCard(r, res) + resultCard(r, res) +
      (manage() ? (draft ? rateForm(r, res) : rateRead(r)) : '') +
      (draft ? scoreForm(r, res) : scoreRead(r, res)) +
      breachCard(r, draft) + (manage() ? recCard(r) : '') + planCard(r) + disputeCard(r, res) +
      (manage() ? historyCard(r) : '');
    $('pvBody').innerHTML = html;
    $('pvFoot').innerHTML = st.foot || '';
    $('pvFoot').hidden = !st.foot;
    if ($('pvHist') && window.ADspaceRecords) window.ADspaceRecords.paint($('pvHist'), historyItems(r));
    wireSheet(r);
    if (manage()) { wireRecCard(); loadRecsFor(r); }
    if (typed) { putVals(typed); sheetEdited = true; keepDraft(); }
  }

  function card(title, inner, act, id) {
    return '<section class="qcard"' + (id ? ' id="' + id + '"' : '') + '>' +
      (act ? '<div class="qcard-head"><h3 class="qcard-title">' + esc(title) + '</h3>' + act + '</div>'
           : '<h3 class="qcard-title">' + esc(title) + '</h3>') + inner + '</section>';
  }

  /* One next step, derived from the record, and the action that takes it. */
  function nextCard(r, res) {
    var title = '', line = '', acts = '', tick = '';
    st.foot = '';
    var dUntil = r.dispute_until ? timeWord(r.dispute_until) : '';
    var open = r.dispute_open;
    if (st.editing === 'return' || st.editing === 'reopen') {
      var ret = st.editing === 'return';
      return '<section class="qcard qnext">' +
        '<h3 class="qnext-title">' + (ret ? 'Revert to draft' : 'Reopen') + '</h3>' +
        '<p class="qnext-line">' + esc(ret
          ? (r.member.name || 'They') + ' will no longer see this month until it is shared again.'
          : 'A new version will be opened in draft with the same reference. The final version is kept.') + '</p>' +
        '<form class="qform" id="pvReasonForm" autocomplete="off">' +
          '<label class="field-label" for="pvReason">Reason</label>' +
          '<textarea class="input" id="pvReason" rows="2" maxlength="500"></textarea>' +
          '<div class="qform-acts"><button class="btn btn-sm btn-warn" type="submit">' + (ret ? 'Revert' : 'Reopen') + '</button>' +
          '<button class="btn btn-sm btn-quiet" type="button" data-a="cancel">Cancel</button></div>' +
        '</form><div class="msg" id="pvMsg"></div></section>';
    }
    if (manage()) {
      var name = (r.member && r.member.name) || 'They';
      if (!r.id || r.status === 'draft') {
        /* A draft month draws no card of its own: the head's chip says its
           state and Notify says who is told (PERF-1, 2026-10-22). Only what
           stops it being shared is said. */
        var noId = !(r.member && r.member.staff_code);
        title = noId ? 'Employee ID needed' : '';
        line = '';
        /* Said as the month opens, not after six scores are typed: Share
           needs an Employee ID (2026-10-20, TEAM-5). */
        if (noId) {
          line = 'Set the Employee ID first.';
          if (may('team', 'view')) acts = '<button class="btn btn-sm" id="pvSetId" type="button">Open record' +
            window.ADspaceIcons.glyph('chevron', 'ovgo-chev') + '</button>';
        }
        if (canWork()) {
          /* Whether the release tells them: ticked unless management says
             otherwise, on every month (2026-09-27). */
          tick = '<label class="tickline perf-notify"><input type="checkbox" id="pvNotify" checked> <span>Notify ' + esc(name) + '</span></label>';
          /* At the sheet's foot, where the scores end (TEAM-1); the primary
             first, as every action row reads from the right. */
          /* Share is not drawn while it would be refused for the Employee
             ID (2026-10-27, TEAM-5). */
          st.foot = (noId ? '' : '<button class="btn btn-sm btn-go" id="pvRelease" type="button">Share with ' + esc(name) + '</button>') +
                    tick + '<div class="msg" id="pvMsg"></div>';
          tick = '';
        }
      } else if (r.status === 'released') {
        title = 'Shared';
        line = open ? name + ' may raise a query until ' + dUntil + '. With none raised, it becomes final then.'
                    : 'Queries have closed. It will become final within the hour.';
        if (canWork()) acts = '<button class="btn btn-sm btn-primary" id="pvFinal" type="button"' + (open ? ' disabled' : '') + '>Finalise</button>';
      } else if (r.status === 'disputed') {
        var n = (r.disputes || []).filter(function (x) { return !x.decision; }).length;
        title = 'Query raised';
        line = n + (n === 1 ? ' item is' : ' items are') + ' waiting for your answer below.';
      } else if (r.status === 'resolved') {
        title = 'Query answered';
        line = open ? 'Answered. It will become final when queries close on ' + dUntil + '.' : 'Answered. It will become final within the hour.';
        if (canWork()) acts = '<button class="btn btn-sm btn-primary" id="pvFinal" type="button"' + (open ? ' disabled' : '') + '>Finalise</button>';
      } else if (r.status === 'acknowledged') {
        title = 'Acknowledged';
        line = name + ' acknowledged it on ' + timeWord(r.acknowledged_at) + '. It becomes final within the hour.';
        if (canWork()) acts = '<button class="btn btn-sm btn-primary" id="pvFinal" type="button">Finalise</button>';
      } else if (r.status === 'final') {
        title = 'Final';
        line = 'Finalised on ' + timeWord(r.finalised_at) +
          (r.final_auto ? ', when queries closed' : r.finalised_by ? ' by ' + r.finalised_by : '') + '.';
        acts = '<button class="btn btn-sm btn-icon" id="pvPrint" type="button">' + FILE_GLYPH + 'Download</button>';
      }
    } else {
      if (r.status === 'released' && open) {
        title = 'Your review is ready';
        line = 'Acknowledge it, or raise a query on any part of it by ' + dUntil + '. With no query by then, it becomes final.';
        acts = '<button class="btn btn-sm btn-go" id="pvAck" type="button">Acknowledge</button>' +
               '<button class="btn btn-sm" id="pvDisputeGo" type="button">Raise a query</button>';
      } else if (r.status === 'released') {
        title = 'Your review is ready';
        line = 'The time to raise a query has passed.';
        acts = '<button class="btn btn-sm btn-go" id="pvAck" type="button">Acknowledge</button>';
      } else if (r.status === 'disputed') {
        title = 'Query sent';
        line = 'Waiting for an answer.';
      } else if (r.status === 'resolved') {
        title = 'Your query has been answered';
        line = 'Read the answer below, then acknowledge.';
        acts = '<button class="btn btn-sm btn-go" id="pvAck" type="button">Acknowledge</button>';
      } else if (r.status === 'acknowledged') {
        title = 'Acknowledged';
        line = 'You acknowledged it on ' + timeWord(r.acknowledged_at) + '.';
      } else if (r.status === 'final') {
        title = 'Final';
        line = 'This is the record for ' + r.month + '.';
      }
      if (r.status !== 'draft') acts += '<button class="btn btn-sm btn-icon" id="pvPrint" type="button">' + FILE_GLYPH + 'Download</button>';
    }
    if (!title) return st.foot ? '' : '<div class="msg" id="pvMsg"></div>';
    var ackNote = !manage() && acts.indexOf('pvAck') > -1
      ? '<p class="perf-note">Acknowledging records that the review was discussed and the result was shown. It is not necessarily agreement with the rating.</p>' : '';
    return '<section class="qcard qnext"><h3 class="qnext-title">' + esc(title) + '</h3>' +
      '<p class="qnext-line">' + esc(line) + '</p>' + ackNote + tick +
      (acts ? '<div class="qnext-acts">' + acts + '</div>' : '') +
      (st.foot ? '' : '<div class="msg" id="pvMsg"></div>') + '</section>';
  }

  function resultCard(r, res) {
    if (!res.complete) {
      return card('Result', '<p class="perf-quiet">Scored ' + num(res.base) + ' of 100 so far. The grade will be worked out once all six categories are scored.</p>', '', 'pvResult');
    }
    var lines = [];
    if (res.capped) lines.push('Grade capped at ' + res.capped + ' by a Level ' + (res.capped === 'D' ? '4' : '3') + ' issue.');
    if (res.review) lines.push('Management will follow up.');
    if (res.grade === 'C' && res.previous_grade === 'C') lines.push('Two Baseline months in a row are not eligible for a reward.');
    var path = res.path && PATH[res.path];
    return card('Result',
      '<div class="perf-result">' +
        '<span class="perf-grade-big ' + (GRADE_TONE[res.grade] || '') + '">' + esc(res.grade) + '</span>' +
        '<span class="perf-grade-words"><b>' + esc(res.grade_word) + '</b><small>' + esc(num(res.final)) + ' of 100 · ' + esc(rewardWord(res)) + '</small></span>' +
      '</div>' +
      '<dl class="tfacts perf-facts perf-sums">' +
        '<div><dt>Base score</dt><dd>' + esc(num(res.base)) + '</dd></div>' +
        '<div><dt>Issues</dt><dd>' + esc(res.deduction ? num(res.deduction) : '0') + (res.deduction_raw < res.deduction ? '<small>Capped at ' + esc(num(Math.abs(res.cap != null ? res.cap : res.deduction))) + ' from ' + esc(num(-res.deduction_raw)) + '</small>' : '') + '</dd></div>' +
        recSum(res) +
        '<div><dt>Final score</dt><dd>' + esc(num(res.final)) + '</dd></div>' +
        '<div><dt>Next step</dt><dd>' + esc(ACTION[res.grade] || '') + '</dd></div>' +
        (path ? '<div><dt>If repeated</dt><dd>' + esc(path[0]) + '<small>' + esc(path[1]) + '</small></dd></div>' : '') +
      '</dl>' +
      (lines.length ? '<p class="perf-note">' + esc(lines.join(' ')) + '</p>' : '') +
      '', '', 'pvResult');
  }

  /* Recognitions (2026-11-22): what the month's confirmed recognitions
     added, after the issues, and the limit where it held them. A result
     from before them, or a month with the points off and none, names none. */
  function recSum(res) {
    if (res.recognition == null || (!Number(res.rec_cap) && !Number(res.recognition))) return '';
    var raw = Number(res.recognition_raw), got = Number(res.recognition);
    return '<div><dt>Recognitions</dt><dd>' + esc(got ? '+' + num(got) : '0') +
      (raw > got ? '<small>' + esc('Capped at ' + num(got) + ' from ' + num(raw)) + '</small>' : '') + '</dd></div>';
  }
  /* The colleague's own rating of the month (2026-10-07), beside each score
     and summed once; it never enters the grade. */
  function selfLine(r, k) {
    var g = r.self && r.self.scores;
    if (!g || g[k] == null) return '';
    var max = 0; CATS.forEach(function (c) { if (c[0] === k) max = c[2]; });
    return '<small class="perf-cat-self">' + (manage() ? 'Self-rated ' : 'You gave ') + esc(rungWord(g[k], max)) + '</small>';
  }
  function selfSum(r) {
    if (!r.self) return manage() && r.status === 'draft' ? '<p class="perf-quiet perf-self-sum">No self-rating.</p>' : '';
    return '<p class="perf-quiet perf-self-sum">' + (manage() ? 'Self-rated ' : 'You rated yourself ') +
      esc(num(r.self.total)) + ' of 100 on ' + esc(dateWord(r.self.saved_at)) + '.</p>';
  }
  function scoreRead(r) {
    var rows = CATS.map(function (c) {
      var note = (r.notes || {})[c[0]];
      return '<div class="perf-cat"><span class="perf-cat-name">' + esc(c[1]) +
        selfLine(r, c[0]) +
        (note ? '<small class="perf-cat-note">' + esc(note) + '</small>' : '') + '</span>' +
        '<span class="perf-cat-val">' + esc(rungWord((r.scores || {})[c[0]], c[2])) + '<small> / ' + c[2] + '</small></span></div>';
    }).join('');
    return card('Scores', selfSum(r) + '<div class="perf-cats">' + rows + '</div>');
  }
  function scoreForm(r, res) {
    var sug = res.suggested || {};
    var rows = CATS.map(function (c) {
      var k = c[0], v = (r.scores || {})[k], s = sug[k];
      var sr = rungOf(s, c[2]);
      return '<div class="perf-cat is-edit">' +
        '<span class="perf-cat-name"><label for="pvS_' + k + 'L">' + esc(c[1]) + '</label>' +
          selfLine(r, k) +
          (sr ? '<button class="linkbtn perf-use" type="button" data-use="' + k + '" data-v="' + sr.v + '">Suggested ' + esc(sr.code + ' \u00b7 ' + num(sr.v)) + ' from the rates</button>' : '') +
        '</span>' +
        ladderOut('pvS_' + k, c[2]) +
        ladderHtml('pvS_' + k, c[2], c[1], v) + liveLine('score.' + k) +
        '<textarea class="input perf-evidence" id="pvN_' + k + '" rows="1" maxlength="2000" placeholder="Notes" aria-label="' + esc(c[1]) + ' notes">' + esc((r.notes || {})[k] || '') + '</textarea>' +
        liveLine('note.' + k) +
      '</div>';
    }).join('');
    return card('Scores', selfSum(r) + '<div class="perf-cats">' + rows + '</div>' +
      '<p class="perf-quiet perf-lad-total" id="pvTotal" role="status"></p>');
  }
  function rateLabel(x, r) {
    var t = ((r && r.result) || {}).targets || {}, v = t[x[0]];
    if (v == null) return x[1];
    return x[0] === 'pacing' ? x[1] + ', target ' + num(v) + '% or under' : x[1] + ', target ' + num(v) + '%';
  }
  /* What My Work already knows beside three rates, each counted only on the
     time the colleague held the task (HELD TIME, 2026-12-09): posts live by
     their post date, deadlines met by their day, and review and revision
     steps ended within their limit. Pressed, it becomes the rate; never a
     score. Nothing counted reads No data, never 0. */
  var HINT_MOD = { satisfaction: 'clients', posting: 'ops', timeline: 'ops', sla: 'ops' };
  var OPS_N = { posting: ['due', 'on_time'], timeline: ['reached', 'met'], sla: ['visits', 'met'] };
  var OPS_WORDS = { posting: [' post went live by its post date', ' posts went live by their post date'],
                    timeline: [' deadline met', ' deadlines met'],
                    sla: [' review or revision done within its limit', ' reviews and revisions done within their limit'] };
  function opsHint(k, ops) {
    var f = ops && ops[k], n, ok, words;
    if (HINT_MOD[k] && !modOn(HINT_MOD[k])) return '';
    /* Client satisfaction from the month's answers (FEEDBACK SATISFACTION
       RATE, 2026-11-27): the account manager question, as a percentage. */
    if (f && k === 'satisfaction') {
      n = Number(f.answers) || 0;
      if (!n || f.rate == null) return '';
      words = 'Client feedback: ' + num(f.rate) + '% from ' + n + (n === 1 ? ' answer' : ' answers');
      return '<button class="linkbtn perf-use" type="button" data-rate="satisfaction" data-v="' + esc(String(f.rate)) + '"' +
        ' aria-label="' + esc(words + '. Use as the rate.') + '">' + esc(words) + '</button>';
    }
    if (!f || !OPS_N[k]) return '';
    n = Number(f[OPS_N[k][0]]) || 0;
    ok = Number(f[OPS_N[k][1]]) || 0;
    /* Deadlines that fell before the task was entered count for nobody;
       their number is said, never hidden (QR, 2026-12-09). */
    var out = k === 'timeline' ? Number(f.left_out) || 0 : 0;
    var outLine = out ? '<p class="perf-quiet">' + out + (out === 1 ? ' deadline not counted: the task was entered after it.'
      : ' deadlines not counted: each task was entered after its deadline.') + '</p>' : '';
    if (!n) return '<p class="perf-quiet">No tasks in My Work this month.</p>' + outLine;
    /* One line in a half-width column; the whole sentence is its name. */
    words = OPS_WORDS[k][n === 1 ? 0 : 1];
    return '<button class="linkbtn perf-use" type="button" data-rate="' + k + '" data-v="' + Math.round(ok / n * 1000) / 10 + '"' +
      ' aria-label="' + esc('My Work: ' + ok + ' of ' + n + words + '. Use as the rate.') + '">My Work: ' + ok + ' of ' + n + ' on time</button>' + outLine;
  }
  function rateForm(r) {
    var ads = r.member && r.member.runs_ads;
    var rows = RATES.filter(function (x) { return x[0] !== 'pacing' || ads; }).map(function (x) {
      var v = (r.rates || {})[x[0]];
      return '<div class="perf-rate"><label class="field-label" for="pvR_' + x[0] + '">' + esc(rateLabel(x, r)) + '</label>' +
        '<span class="perf-pct"><input class="input input-sm perf-num" id="pvR_' + x[0] + '" type="number" inputmode="decimal" min="0" max="' + (x[0] === 'pacing' ? 1000 : 100) + '" step="0.1" value="' + (v == null ? '' : esc(v)) + '"><small>%</small></span>' +
        liveLine('rate.' + x[0]) + opsHint(x[0], r.ops) +
        '</div>';
    }).join('');
    return card('Rates behind the scores', '<div class="perf-rates">' + rows + '</div>');
  }
  function rateRead(r) {
    var ads = r.member && r.member.runs_ads;
    var rows = RATES.filter(function (x) { return x[0] !== 'pacing' || ads; }).map(function (x) {
      var v = (r.rates || {})[x[0]];
      return '<div><dt>' + esc(x[1]) + '</dt><dd>' + (v == null ? '—' : esc(num(v)) + '%') + '</dd></div>';
    }).join('');
    return card('Rates behind the scores', '<dl class="tfacts perf-facts">' + rows + '</dl>');
  }

  function breachCard(r, draft) {
    var list = r.breaches || [];
    /* A withdrawn issue stays on the list, faded, its points not counted
       (QR, 2026-12-11): management's copy alone carries them (`voided`). */
    var all = list.concat(manage() ? r.voided || [] : []).slice().sort(function (a, b) {
      return String(a.occurred_on).localeCompare(String(b.occurred_on)) || String(a.logged_at || '').localeCompare(String(b.logged_at || ''));
    });
    var rows = all.map(function (b) {
      var off = Boolean(b.voided_at);
      if (draft && !off && st.editing === 'bedit:' + b.id) {
        return '<div class="perf-breach" data-breach="' + esc(b.id) + '">' + breachForm(r, b) + '</div>';
      }
      var flags = [];
      if (b.repeated) flags.push('Repeated in the quarter');
      if (b.late) flags.push('Reported late');
      var voiding = st.editing === 'void:' + b.id;
      /* Edit and Withdraw, or Restore on one withdrawn, are the issue's acts:
         its ⋯ on the title line, after the points (the menu standard). */
      /* Withdraw, then Delete (QR, 2026-12-11), at Manage alone. */
      var items = off ? [['data-brestore', 'Restore', 1]].concat(may('team.performance', 'manage') ? [['data-bdelete', 'Delete', 6, ' is-danger']] : [])
        : [['data-bedit', 'Edit', 1], ['data-void', 'Withdraw', 5]];
      var act = draft && !voiding ? '<span class="team-act perf-breach-act">' +
        '<button class="kmenu-btn" data-a="bmenu" type="button" aria-label="More actions" aria-expanded="false">' +
        window.ADspaceIcons.glyph('more') + '</button>' +
        '<div class="kmenu" data-menu hidden>' + items.map(function (x) {
          return '<button class="kmenu-item' + (x[3] || '') + '" data-g="' + x[2] + '" ' + x[0] + '="' + esc(b.id) + '" type="button" role="menuitem">' + x[1] + '</button>';
        }).join('') + '</div></span>' : '';
      var mark = off ? '<span class="chip is-off">Withdrawn</span>' : '<span class="perf-breach-pts">' + esc(num(b.deduction)) + '</span>';
      return '<div class="perf-breach' + (off ? ' is-off' : '') + '" data-breach="' + esc(b.id) + '">' +
        '<div class="perf-breach-top"><span class="perf-breach-sev">' + esc(SEV_WORD[b.severity]) + '</span>' + vicMark(b) + mark + act + '</div>' +
        '<p class="perf-breach-what">' + esc(b.what) + '</p>' +
        '<small>' + esc([dateWord(b.occurred_on), BREACH_CAT[b.category], b.client_name].concat(flags).filter(Boolean).join(' · ')) + '</small>' +
        (b.evidence && manage() ? '<small class="perf-breach-ev">' + esc(b.evidence) + '</small>' : '') +
        (off && b.void_reason ? '<small>Reason: ' + esc(b.void_reason) + '</small>' : '') +
        (voiding ? '<form class="qform" id="pvVoidForm" autocomplete="off"><label class="field-label" for="pvVoidWhy">Reason</label>' +
          '<textarea class="input" id="pvVoidWhy" rows="1" data-oneline maxlength="300"></textarea><div class="qform-acts">' +
          '<button class="btn btn-sm btn-warn" type="submit">Withdraw</button><button class="btn btn-sm btn-quiet" type="button" data-a="cancel">Cancel</button></div></form>' : '') +
      '</div>';
    }).join('');
    var empty = all.length ? '' : '<p class="perf-quiet">None recorded.</p>';
    var act = draft && r.id !== undefined && st.editing !== 'breach'
      ? '<button class="btn btn-quiet btn-sm qcard-act" id="pvBreachAdd" type="button">' + window.ADspaceIcons.glyph('plus') + 'Add issue</button>' : '';
    var form = draft && st.editing === 'breach' ? breachForm(r) : '';
    return card('Issues this month', empty + rows + form, act, 'pvBreaches');
  }
  /* An issue on a VIC client's work (2026-10-15): the gold tag, VIC client
     and its multiplier, stamped when it was logged. */
  function vicWord(b) { return b && b.vic ? 'VIC client · ×' + num(b.vic_x || 2) : ''; }
  function vicMark(b) {
    return b && b.vic ? '<span class="chip-vic perf-vic">' + window.ADspaceIcons.glyph('crown') + esc(vicWord(b)) + '</span>' : '';
  }
  /* The clients an issue may name, read once a visit, code first; a read
     refused leaves None alone. */
  var issueClients = null;
  function readIssueClients(then) {
    if (issueClients || !db) { then(); return; }
    if (!modOn('clients')) { issueClients = []; then(); return; }
    db.from('clients').select('id, name, client_code').then(function (res) {
      var F = window.ADspaceForm;
      issueClients = (res && !res.error && res.data || []).slice().sort(F && F.byClient ? F.byClient : function () { return 0; });
      then();
    }).catch(function () { issueClients = []; then(); });
  }
  /* Add issue's fields; Edit opens them filled from the issue (b). */
  function breachForm(r, b) {
    var today = ADspaceClock.today(), last = ADspaceClock.addDays(ADspaceClock.addMonths(String(r.period).slice(0, 7), 1) + '-01', -1);
    var iso = today < last ? today : last;
    var sel = function (on) { return on ? ' selected' : ''; };
    var opt = function (o, v) { return Object.keys(o).map(function (k) { return '<option value="' + k + '"' + sel(b && k === v) + '>' + esc(o[k]) + '</option>'; }).join(''); };
    /* The points are the month's own settings (`points`, 2026-10-05); a
       result from before them names the level alone. */
    var pts = (r.result || {}).points || {};
    var less = function (k) { return pts[k] == null ? '' : ' (−' + num(pts[k]) + ')'; };
    return '<form class="qform" id="pvBreachForm" autocomplete="off">' +
      '<div class="row"><div><label class="field-label" for="pvBDate">Date</label><input class="input" id="pvBDate" type="date" value="' + esc(b ? b.occurred_on : iso) + '" min="' + r.period + '" max="' + iso + '"></div>' +
      '<div><label class="field-label" for="pvBSev">Level</label><select class="select" id="pvBSev">' +
        Object.keys(SEV_WORD).map(function (k) { return '<option value="' + k + '"' + sel(b && Number(k) === Number(b.severity)) + '>' + esc(SEV_WORD[k] + less(k)) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="row"><div><label class="field-label" for="pvBCat">Category</label><select class="select" id="pvBCat">' + opt(BREACH_CAT, b && b.category) + '</select></div>' +
      '<div><label class="field-label" for="pvBRep">Repeated in the quarter</label><select class="select" id="pvBRep"><option value="">Automatic</option><option value="yes"' + sel(b && b.repeated) + '>Yes' + less('repeat') + '</option><option value="no"' + sel(b && !b.repeated) + '>No</option></select></div></div>' +
      '<label class="field-label" for="pvBClient" data-module="clients">Client</label><select class="select" id="pvBClient" data-module="clients"><option value="">None</option>' +
        (issueClients || []).map(function (c) {
          var F = window.ADspaceForm, A = window.ADspaceAdmin;
          return '<option value="' + esc(c.id) + '"' + sel(b && c.id === b.client_id) + '>' + esc((F && F.named ? F.named(c.client_code, c.name) : c.name) + (A && A.vic && A.vic(c.id) ? ' · VIC' : '')) + '</option>';
        }).join('') +
        /* A client no longer listed stays the issue's until it is changed. */
        (b && b.client_id && !(issueClients || []).some(function (c) { return c.id === b.client_id; })
          ? '<option value="' + esc(b.client_id) + '" selected>' + esc(b.client_name || 'Client') + '</option>' : '') + '</select>' +
      '<label class="field-label" for="pvBWhat">Description</label><textarea class="input" id="pvBWhat" rows="2" maxlength="1000">' + esc(b ? b.what : '') + '</textarea>' +
      '<label class="field-label" for="pvBEv">Reference</label><textarea class="input" id="pvBEv" rows="1" data-oneline maxlength="500" placeholder="Optional">' + esc(b && b.evidence || '') + '</textarea>' +
      '<label class="tickline"><input type="checkbox" id="pvBLate"' + (b && b.late ? ' checked' : '') + '> <span>Reported late' + less('late') + '</span></label>' +
      '<div class="qform-acts"><button class="btn btn-sm btn-primary" type="submit">' + (b ? 'Save' : 'Add issue') + '</button>' +
      '<button class="btn btn-sm btn-quiet" type="button" data-a="cancel">Cancel</button></div></form>';
  }

  /* What the month asks of the person next: written at the 1-1, so it stays
     editable until the record is final. */
  function planCard(r) {
    var edit = canWork() && r.status !== 'final';
    if (!edit) {
      if (!r.improvement && !r.review_by && !r.reward_step && !r.evaluated_on) {
        return manage() || r.status === 'final' ? card('Evaluation and follow-up', '<p class="perf-quiet">None set.</p>') : '';
      }
      return card('Evaluation and follow-up', '<dl class="tfacts perf-facts">' +
        (r.evaluated_on ? '<div><dt>Date of evaluation</dt><dd>' + esc(dateWord(r.evaluated_on)) + '</dd></div>' : '') +
        (r.improvement ? '<div><dt>Improvement</dt><dd>' + esc(r.improvement) + '</dd></div>' : '') +
        (r.review_by ? '<div><dt>Follow-up date</dt><dd>' + esc(dateWord(r.review_by)) + '</dd></div>' : '') +
        (r.reward_step ? '<div><dt>Step or reward</dt><dd>' + esc(r.reward_step) + '</dd></div>' : '') + '</dl>');
    }
    /* The day of the 1-1: in or after the month reviewed, never ahead of
       today in Malaysia, so a month keyed in later keeps its real date. */
    var today = ADspaceClock.today();
    /* Prefilled with today while none is set (the user, 2026-10-05): the 1-1
       is usually the day the sheet is open; it stays editable. */
    var evalOn = r.evaluated_on || (String(r.period) <= today ? today : '');
    return card('Evaluation and follow-up',
      '<div class="perf-plan"><div class="row fgrid"><div><label class="field-label" for="pvEval">Date of evaluation</label><input class="input" id="pvEval" type="date" min="' + esc(r.period) + '" max="' + today + '" value="' + esc(evalOn) + '">' + liveLine('plan.evaluated_on') + '</div>' +
      '<div><label class="field-label" for="pvBy">Follow-up date</label><input class="input" id="pvBy" type="date" value="' + esc(r.review_by || '') + '">' + liveLine('plan.review_by') + '</div></div>' +
      '<div><label class="field-label" for="pvImp">Improvement</label>' +
      '<textarea class="input" id="pvImp" rows="3" maxlength="4000">' + esc(r.improvement || '') + '</textarea>' + liveLine('plan.improvement') + '</div>' +
      '<div><label class="field-label" for="pvStep">Step or reward to apply</label><textarea class="input" id="pvStep" rows="1" data-oneline maxlength="500">' + esc(r.reward_step || '') + '</textarea>' + liveLine('plan.reward_step') + '</div>' +
      '</div>');
  }

  function itemWord(d) {
    if (d.item === 'breach') return 'Issue' + (d.breach_what ? ': ' + d.breach_what : '');
    return CAT_WORD[d.item] || d.item;
  }
  function disputeCard(r, res) {
    var list = r.disputes || [];
    var mineForm = !manage() && r.dispute_open && st.editing === 'dispute';
    if (!list.length && !mineForm) return '';
    var rows = list.map(function (d) {
      var dec = d.decision;
      var decide = manage() && canWork() && r.status === 'disputed' && !dec;
      var change = '';
      if (dec && dec !== 'not_upheld') {
        change = d.item === 'breach'
          ? (dec === 'upheld' ? 'Issue removed.' : 'Lowered to ' + SEV_WORD[d.after_value] + '.')
          : 'Score ' + num(d.before_value) + ' to ' + num(d.after_value) + '.';
      }
      return '<div class="perf-dispute">' +
        '<div class="perf-breach-top"><span class="perf-breach-sev">' + esc(itemWord(d)) + '</span>' +
          (dec ? '<span class="chip ' + (dec === 'not_upheld' ? 'is-off' : 'is-ok') + '">' + esc(DECISION[dec]) + '</span>' : '<span class="chip is-warn">Waiting</span>') + '</div>' +
        '<p class="perf-breach-what">' + esc(d.reason) + '</p>' +
        (dec ? '<p class="perf-answer"><small>' + esc((d.decided_by || 'Answered') + ', ' + timeWord(d.decided_at)) + '</small>' + esc(d.response) + (change ? ' ' + esc(change) : '') + '</p>' : '') +
        (decide ? decideForm(d, r) : '') +
      '</div>';
    }).join('');
    return card('Query', rows + (mineForm ? disputeForm(r) : ''), '', 'pvDispute');
  }
  function decideForm(d, r) {
    var max = (CATS.filter(function (c) { return c[0] === d.item; })[0] || [0, 0, 0])[2];
    var cur = d.item === 'breach' ? null : (r.scores || {})[d.item];
    var sev = d.item === 'breach' ? ((r.breaches || []).filter(function (b) { return b.id === d.breach_id; })[0] || {}).severity : null;
    return '<form class="qform perf-decide" data-dispute="' + esc(d.id) + '" autocomplete="off">' +
      '<div class="row"><div><label class="field-label" for="pvDec_' + d.id + '">Decision</label>' +
        '<select class="select" id="pvDec_' + d.id + '" data-f="decision"><option value="">Choose</option>' +
        '<option value="upheld">Agreed</option><option value="partly">Partly agreed</option><option value="not_upheld">Not agreed</option></select></div>' +
      (d.item === 'breach'
        ? '<div data-show="partly" hidden><label class="field-label" for="pvVal_' + d.id + '">New level</label><select class="select" id="pvVal_' + d.id + '" data-f="value">' +
            [1, 2, 3].filter(function (k) { return !sev || k < sev; }).map(function (k) { return '<option value="' + k + '">' + esc(SEV_WORD[k]) + '</option>'; }).join('') + '</select></div>'
        : '<div data-show="change" hidden><label class="field-label" for="pvVal_' + d.id + '">New score, out of ' + max + '</label>' +
            '<input class="input perf-num" id="pvVal_' + d.id + '" data-f="value" type="number" inputmode="decimal" min="0" max="' + max + '" step="0.1" value="' + (cur == null ? '' : esc(cur)) + '"></div>') +
      '</div>' +
      '<label class="field-label" for="pvResp_' + d.id + '">Answer</label><textarea class="input" id="pvResp_' + d.id + '" data-f="response" rows="2" maxlength="1000"></textarea>' +
      '<div class="qform-acts"><button class="btn btn-sm btn-primary" type="submit">Save answer</button></div></form>';
  }
  function disputeForm(r) {
    var opts = CATS.map(function (c) { return { key: c[0], label: c[1], breach: null }; })
      .concat((r.breaches || []).map(function (b) { return { key: 'breach', label: 'Issue: ' + b.what, breach: b.id }; }));
    return '<form class="qform" id="pvDisputeForm" autocomplete="off">' +
      '<p class="perf-quiet">Tick each item to be reviewed again and give a reason. One query per month, until ' + esc(timeWord(r.dispute_until)) + '.</p>' +
      opts.map(function (o, i) {
        return '<div class="perf-dpick"><label class="tickline"><input type="checkbox" data-i="' + i + '" data-item="' + o.key + '"' +
          (o.breach ? ' data-breach="' + esc(o.breach) + '"' : '') + '> <span>' + esc(o.label) + '</span></label>' +
          '<textarea class="input" rows="2" maxlength="1000" data-why="' + i + '" aria-label="Reason, ' + esc(o.label) + '" hidden></textarea></div>';
      }).join('') +
      '<div class="qform-acts"><button class="btn btn-sm btn-go" type="submit">Send query</button>' +
      '<button class="btn btn-sm btn-quiet" type="button" data-a="cancel">Cancel</button></div></form>';
  }

  var EVENT_WORD = { started: 'Started', scored: 'Saved', released: 'Shared', returned: 'Reverted to draft',
    disputed: 'Query raised', decided: 'Query answered', acknowledged: 'Acknowledged', finalised: 'Finalised',
    reopened: 'Reopened', breach_logged: 'Issue added', breach_voided: 'Issue withdrawn',
    breach_edited: 'Issue edited', breach_restored: 'Issue restored', breach_deleted: 'Issue deleted', printed: 'Downloaded', profile: 'Profile changed',
    opened: 'Opened', 'self.saved': 'Self-rating saved' };
  /* What a save changed, named (the user, 2026-09-26: "scores saved should
     show which score"): each scorecard and rate from and to, then the notes
     or the plan. An older save named nothing and still reads Saved. */
  var RATE_WORD = {};
  RATES.forEach(function (x) { RATE_WORD[x[0]] = x[1]; });
  /* One figure in a history line (the user, 2026-10-05: "these are so
     complicated"): a first entry is the value alone, a change reads
     19 → 22, and an emptied value reads removed. */
  function moved(name, from, to, fmt) {
    if (from == null || from === '') return name + ' ' + fmt(to);
    if (to == null || to === '') return name + ' removed';
    return name + ' ' + fmt(from) + ' → ' + fmt(to);
  }
  function savedWord(d) {
    var ch = d && d.changed;
    if (!ch || !ch.length) return '';
    return ': ' + ch.map(function (c) {
      if (c.key === 'notes') return c.field && CAT_WORD[c.field] ? CAT_WORD[c.field] + ' notes' : 'Notes';
      if (c.key === 'plan') return 'Improvement and follow-up';
      if (c.key === 'evaluated_on') return moved('Date of evaluation', c.from, c.to, dateWord);
      var rate = RATE_WORD[c.key], name = CAT_WORD[c.key] || rate || c.key;
      return moved(name, c.from, c.to, function (x) { return num(x) + (rate ? '%' : ''); });
    }).join(', ');
  }
  /* What an edit to an issue changed: each field named, a level, a date, a
     category or a client from and to; the words named alone. */
  var ISSUE_FIELD = { occurred_on: 'Date', severity: 'Level', category: 'Category', client: 'Client',
                      repeated: 'Repeated in the quarter', late: 'Reported late', what: 'Description', evidence: 'Reference' };
  function editWord(d) {
    var ch = d && d.changed;
    if (!ch || !ch.length) return '';
    var yes = function (x) { return x ? 'Yes' : 'No'; };
    var fmt = { occurred_on: dateWord, severity: function (x) { return SEV_WORD[x] || x; },
                category: function (x) { return BREACH_CAT[x] || x; }, client: function (x) { return x || 'None'; },
                repeated: yes, late: yes };
    return ': ' + ch.map(function (c) {
      var name = ISSUE_FIELD[c.key] || c.key, f = fmt[c.key];
      /* A level names itself (Level 2 · Moderate). */
      if (c.key === 'severity') return f(c.from) + ' → ' + f(c.to);
      return f ? name + ' ' + f(c.from) + ' → ' + f(c.to) : name;
    }).join(', ');
  }
  /* A save that only fills empty figures is the first entry. */
  function firstSave(d) {
    var ch = (d && d.changed) || [];
    var blank = function (c) { return c.from == null || c.from === ''; };
    var words = function (c) { return c.key === 'notes' || c.key === 'plan' || c.key === 'evaluated_on'; };
    /* A save that only wrote notes, the plan or the date entered no scores. */
    return ch.some(function (c) { return !words(c) && blank(c); }) &&
      ch.every(function (c) { return words(c) || blank(c); });
  }
  /* Started is written in the same moment as the first save, so it is kept
     below it, where it happened. */
  function inOrder(ev) {
    return ev.map(function (e, i) { return [e, i]; }).sort(function (a, b) {
      var ta = String(a[0].at || ''), tb = String(b[0].at || '');
      if (ta !== tb) return a[1] - b[1];
      return (a[0].kind === 'started') - (b[0].kind === 'started') || a[1] - b[1];
    }).map(function (x) { return x[0]; });
  }
  /* Every history is drawn by js/records.js (the user, 2026-10-07: the
     Performance histories had kept the old two-line list). A performance
     entry is never folded into another. */
  function historyItems(r) {
    return inOrder(r.events || []).slice(0, 20).map(function (e) {
      var why = e.kind === 'scored' ? savedWord(e.detail) : e.kind === 'breach_edited' ? editWord(e.detail)
        : e.kind === 'breach_deleted' && e.detail ? ': ' + [e.detail.what, e.detail.withdrawn_for && 'Reason for withdrawal: ' + e.detail.withdrawn_for].filter(Boolean).join('. ')
        : e.detail && e.detail.reason ? ': ' + e.detail.reason : '';
      var word = e.kind === 'scored' && firstSave(e.detail) ? 'Scores entered' : EVENT_WORD[e.kind] || e.kind;
      /* A month settled by itself when its queries closed (2026-10-07). */
      var auto = Boolean(e.detail && e.detail.auto);
      return { at: e.at, who: e.by || (auto ? 'Automatic' : ''), what: word,
               detail: auto ? 'Queries closed' : why.replace(/^: /, ''), sticky: true };
    });
  }
  function historyCard(r) {
    if (!(r.events || []).length) return '';
    return card('History', '<div class="perf-hist" id="pvHist"></div>');
  }

  /* Reviewing together (QR, 2026-12-08; docs/rules/performance.md): a field saves itself,
     the review's channel follows the others, never under the reader's cursor. */
  var SAVE_MS = 1000, PING_MS = 250, TYPING_MS = 4000;
  var fstate = {}, restoring = false, chan = null, chanKey = '', people = {};
  var pingFields = {}, pingTimer = null, pingBy = '', pingStatus = '';
  var typingIn = null, typingTimer = null;
  var PLAN_ID = { improvement: 'pvImp', review_by: 'pvBy', reward_step: 'pvStep', evaluated_on: 'pvEval' };
  function fieldOfId(id) {
    var m = /^pvS_([a-z]+)[LP]?$/.exec(id || '');
    if (m && PERF_MAX_OF(m[1])) return 'score.' + m[1];
    m = /^pvN_([a-z]+)$/.exec(id || '');
    if (m && PERF_MAX_OF(m[1])) return 'note.' + m[1];
    m = /^pvR_([a-z]+)$/.exec(id || '');
    if (m && RATE_WORD[m[1]]) return 'rate.' + m[1];
    for (var k in PLAN_ID) if (PLAN_ID[k] === id) return 'plan.' + k;
    return null;
  }
  function PERF_MAX_OF(k) { var mx = 0; CATS.forEach(function (c) { if (c[0] === k) mx = c[2]; }); return mx; }
  function fieldEl(f) {
    var p = String(f).split('.'), k = p[1];
    return $(p[0] === 'score' ? 'pvS_' + k : p[0] === 'note' ? 'pvN_' + k : p[0] === 'rate' ? 'pvR_' + k : PLAN_ID[k] || '');
  }
  function storedOf(r, f) {
    var p = String(f).split('.'), k = p[1];
    var v = !r ? null : p[0] === 'score' ? (r.scores || {})[k] : p[0] === 'rate' ? (r.rates || {})[k] : p[0] === 'note' ? (r.notes || {})[k] : r[k];
    return v == null || v === '' ? null : v;
  }
  function typedOf(f) {
    var el = fieldEl(f);
    if (!el) return null;
    var v = el.value;
    if (/^(score|rate)\./.test(f)) return v === '' ? null : Number(v);
    return String(v).trim() === '' ? null : String(v);
  }
  function same(a, b) {
    if (a == null || b == null) return a == null && b == null;
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    return String(a).trim() === String(b).trim();
  }
  function editable(f) {
    var r = st.rec;
    if (!r || !canWork()) return false;
    return /^plan\./.test(f) ? r.status !== 'final' : r.status === 'draft';
  }
  function touched(f) {
    if (restoring || !editable(f)) return;
    var s = fstate[f] || (fstate[f] = { prior: storedOf(st.rec, f) });
    sheetEdited = true;
    if (s.at === 'conflict') { paintLive(f); keepDraft(); return; }
    if (s.at === 'saving') s.again = true; else s.at = 'pending';
    clearTimeout(s.timer);
    s.timer = setTimeout(function () { saveField(f); }, SAVE_MS);
    paintLive(f);
    keepDraft();
    typing(f);
  }
  function saveField(f) {
    var s = fstate[f], r = st.rec;
    if (!s || s.at === 'conflict' || !r) return;
    if (s.at === 'saving') { s.again = true; return; }
    clearTimeout(s.timer);
    s.at = 'saving'; s.again = false;
    paintLive(f);
    var sent = typedOf(f);
    call('perf_save_field', { p_token: token, p_member: r.team_member_id, p_period: r.period,
                              p_field: f, p_value: sent, p_prior: s.prior }, function (d) {
      var s2 = fstate[f];
      if (!s2 || !st.rec || st.rec.team_member_id !== r.team_member_id || st.rec.period !== r.period) return;
      if (d.error === 'changed') {
        s2.at = 'conflict'; s2.by = d.by || ''; s2.theirs = d.value == null ? null : d.value;
        if (d.record) adopt(d.record); else paintLive(f);
        keepDraft(); settle();
        return;
      }
      if (d.error) {
        s2.at = 'error'; s2.why = said(d);
        paintLive(f); keepDraft(); settle();
        return;
      }
      s2.prior = sent;
      if (s2.again || !same(typedOf(f), sent)) {
        s2.at = 'pending'; s2.again = false;
        s2.timer = setTimeout(function () { saveField(f); }, SAVE_MS);
      } else delete fstate[f];
      sheetDirty = true;
      refreshDerived(d);
      paintLive(f);
      keepDraft(); settle();
    });
  }
  function refreshDerived(d) {
    st.rec = d;
    painted = [d.team_member_id, d.period, d.id ? d.rev : 0].join('|');
    var res = d.result || {}, box = $('pvResult');
    if (box) box.outerHTML = resultCard(d, res);
    var sug = res.suggested || {};
    CATS.forEach(function (c) {
      var lab = document.querySelector('#pvBody label[for="pvS_' + c[0] + 'L"]'), host = lab && lab.parentNode;
      if (!host) return;
      var was = host.querySelector('.perf-use[data-use="' + c[0] + '"]'), sr = rungOf(sug[c[0]], c[2]);
      if (was && was === document.activeElement) return;
      if (was && sr && was.getAttribute('data-v') === String(sr.v)) return;
      if (was) was.parentNode.removeChild(was);
      if (!sr) return;
      var t = document.createElement('span');
      t.innerHTML = '<button class="linkbtn perf-use" type="button" data-use="' + c[0] + '" data-v="' + sr.v + '">Suggested ' + esc(sr.code + ' \u00b7 ' + num(sr.v)) + ' from the rates</button>';
      var nb = t.firstChild;
      host.appendChild(nb);
      wireUse(nb);
    });
    if ($('pvHist') && window.ADspaceRecords) window.ADspaceRecords.paint($('pvHist'), historyItems(d));
    paintMenu(d, manage() ? d.status === 'final' : d.status !== 'draft');
  }
  var held = false, heldThen = null;
  document.addEventListener('pointerdown', function (e) { held = !!(e.target.closest && e.target.closest('#perfSheet')); }, true);
  document.addEventListener('pointerup', function () {
    held = false;
    if (heldThen) { var f = heldThen; heldThen = null; setTimeout(f, 0); }
  }, true);
  function adopt(d) {
    var body = $('pvBody');
    if (!body || !d) return;
    if (held) { heldThen = function () { adopt(st.rec && st.rec.rev > d.rev ? st.rec : d); }; return; }
    var a = document.activeElement, aid = a && body.contains(a) ? a.id : null, sel = null;
    try { if (aid && typeof a.selectionStart === 'number') sel = [a.selectionStart, a.selectionEnd]; } catch (e) { sel = null; }
    var top = body.scrollTop, keep = {};
    Object.keys(fstate).forEach(function (f) { var el = fieldEl(f); if (el) keep[f] = el.value; });
    var af = fieldOfId(aid);
    if (af && !(af in keep) && fieldEl(af)) keep[af] = fieldEl(af).value;
    /* An issue being added, edited or withdrawn keeps its typing. */
    var forms = {};
    Array.prototype.forEach.call(body.querySelectorAll('#pvBreachForm [id], #pvVoidForm [id]'), function (el) {
      forms[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    st.rec = d;
    painted = '';
    paintSheet();
    Object.keys(forms).forEach(function (id) {
      var el = $(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = forms[id]; else el.value = forms[id];
    });
    restoring = true;
    Object.keys(keep).forEach(function (f) {
      var el = fieldEl(f);
      if (el && el.value !== keep[f]) { el.value = keep[f]; el.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    restoring = false;
    paintAllLive();
    if (aid && $(aid)) {
      try { $(aid).focus({ preventScroll: true }); } catch (e) { $(aid).focus(); }
      if (sel) try { $(aid).setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text box */ }
    }
    body.scrollTop = top;
  }
  var waiters = [];
  function busyFields() { return Object.keys(fstate).filter(function (f) { return fstate[f].at === 'pending' || fstate[f].at === 'saving'; }); }
  function settle() {
    if (busyFields().length) return;
    var ok = !Object.keys(fstate).length;
    var w = waiters; waiters = [];
    w.forEach(function (fn) { fn(ok); });
  }
  function whenSaved(fn) {
    busyFields().forEach(function (f) { if (fstate[f].at === 'pending') saveField(f); });
    waiters.push(fn);
    settle();
  }

  function liveLine(f) { return '<span class="perf-flive" data-flive="' + f + '" role="status" hidden></span>'; }
  function theirsWord(f, v) {
    var p = f.split('.');
    if (p[0] === 'score') return ' to ' + rungWord(v, PERF_MAX_OF(p[1]));
    if (p[0] === 'rate') return ' to ' + num(v) + '%';
    if (p[1] === 'review_by' || p[1] === 'evaluated_on') return ' to ' + dateWord(v);
    return ': “' + String(v) + '”';
  }
  function paintLive(f) {
    var el = document.querySelector('#pvBody [data-flive="' + f + '"]');
    if (!el) return;
    var s = fstate[f], html = '';
    var who = typistsOf(f);
    if (who.length) {
      html += '<span class="perf-typing">' + who.map(function (n) { return avatarOf(n); }).join('') +
        '<span class="sr">' + esc(who.join(', ') + (who.length === 1 ? ' is typing' : ' are typing')) + '</span></span>';
    }
    if (s && (s.at === 'pending' || s.at === 'saving')) html += '<span class="perf-fstate">Saving…</span>';
    else if (s && s.at === 'error') html += '<span class="perf-fstate is-err">' + esc(/^Not saved/.test(s.why || '') ? s.why : 'Not saved. ' + (s.why || '')) + '</span>';
    else if (s && s.at === 'conflict') {
      var gone = s.theirs == null || s.theirs === '';
      html += '<span class="perf-fstate is-warn">' + esc((gone ? 'Removed by ' : 'Changed by ') + (s.by || 'another reviewer') + (gone ? '.' : theirsWord(f, s.theirs))) + '</span>' +
        '<span class="perf-facts"><button class="linkbtn" type="button" data-take="' + f + '">Use latest</button>' +
        '<button class="linkbtn" type="button" data-mine="' + f + '">Keep mine</button></span>';
    }
    el.innerHTML = html;
    el.hidden = !html;
    el.classList.toggle('is-open', Boolean(s && (s.at === 'conflict' || s.at === 'error')));
  }
  function paintAllLive() {
    Array.prototype.forEach.call(document.querySelectorAll('#pvBody [data-flive]'), function (el) { paintLive(el.getAttribute('data-flive')); });
    paintPeople();
  }
  function useTheirs(f) {
    var s = fstate[f], el = fieldEl(f);
    if (!s || !el) return;
    restoring = true;
    el.value = s.theirs == null ? '' : String(s.theirs);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    restoring = false;
    delete fstate[f];
    paintLive(f); keepDraft(); settle();
    var lt = $(el.id + 'L');
    (lt || el).focus();
  }
  function keepMine(f) {
    var s = fstate[f];
    if (!s) return;
    s.prior = s.theirs == null ? null : s.theirs;
    s.at = 'pending';
    saveField(f);
  }

  function avatarOf(name) { return window.ADspaceState && window.ADspaceState.avatar ? window.ADspaceState.avatar(name) : ''; }
  function openLive(r) {
    var A = window.ADspaceAdmin, m = me();
    if (!r || st.mode !== 'manage' || !A || !A.live || !m || !m.id) return;
    var topic = 'perf:' + r.team_member_id + ':' + String(r.period).slice(0, 7);
    if (chan && chanKey === topic) return;
    closeLive();
    chanKey = topic;
    chan = A.live(topic, { key: m.id, onPing: onPing, onPresence: function (state) { people = state || {}; paintAllLive(); } });
    if (chan) chan.track({ id: m.id, name: m.name || '', field: null });
  }
  function closeLive() {
    clearTimeout(pingTimer); clearTimeout(typingTimer);
    Object.keys(fstate).forEach(function (f) { clearTimeout(fstate[f].timer); });
    fstate = {}; people = {}; pingFields = {}; typingIn = null; waiters = [];
    if (chan) chan.close();
    chan = null; chanKey = '';
    var hp = $('pvPeople');
    if (hp) { hp.innerHTML = ''; hp.hidden = true; }
  }
  function others() {
    var m = me() || {}, seen = {}, out = [];
    Object.keys(people).forEach(function (k) {
      (people[k] || []).forEach(function (p) {
        if (!p || !p.id || p.id === m.id || seen[p.id]) return;
        seen[p.id] = true;
        out.push(p);
      });
    });
    return out.sort(function (a, b) { return String(a.name) < String(b.name) ? -1 : 1; });
  }
  function typistsOf(f) {
    return others().filter(function (p) { return p.field === f; }).map(function (p) { return p.name || ''; });
  }
  function paintPeople() {
    var hp = $('pvPeople');
    if (!hp) return;
    var o = others();
    hp.innerHTML = o.map(function (p) { return avatarOf(p.name); }).join('') +
      (o.length ? '<span class="sr">' + esc('Also viewing: ' + o.map(function (p) { return p.name; }).join(', ')) + '</span>' : '');
    hp.title = o.length ? 'Also viewing: ' + o.map(function (p) { return p.name; }).join(', ') : '';
    hp.hidden = !o.length;
  }
  function typing(f) {
    var m = me() || {};
    clearTimeout(typingTimer);
    typingTimer = setTimeout(function () { typing(null); }, TYPING_MS);
    if (typingIn === f || !chan) return;
    typingIn = f;
    chan.track({ id: m.id, name: m.name || '', field: f });
  }
  function onPing(p) {
    var m = me() || {};
    if (!st.rec || st.mode !== 'manage' || (p.by_id && p.by_id === m.id)) return;
    (p.fields || []).forEach(function (f) { pingFields[f] = p.by || ''; });
    pingBy = p.by || pingBy;
    if (p.status && p.status !== st.rec.status) pingStatus = p.status;
    clearTimeout(pingTimer);
    pingTimer = setTimeout(reReadLive, PING_MS);
  }
  var STATUS_BY = { released: 'Shared by ', final: 'Finalised by ', draft: 'Reverted to draft by ', deleted: 'Deleted by ' };
  function reReadLive() {
    var r = st.rec, fields = pingFields, status = pingStatus, by = pingBy;
    pingFields = {}; pingStatus = ''; pingBy = '';
    if (!r || !token) return;
    if (status === 'deleted') {
      closeLive();
      $('pvBody').innerHTML = '';
      $('pvFoot').hidden = true;
      UI.emptyLine($('pvBody'), STATUS_BY.deleted + (by || 'another reviewer') + '.');
      return;
    }
    call('perf_open', { p_token: token, p_member: r.team_member_id, p_period: r.period }, function (d) {
      if (d.error || !st.rec || st.rec.team_member_id !== r.team_member_id || st.rec.period !== r.period) return;
      var a = document.activeElement, af = a && $('pvBody').contains(a) ? fieldOfId(a.id) : null;
      Object.keys(fields).forEach(function (f) {
        var s = fstate[f];
        if ((s && s.at !== 'saving') || (!s && f === af)) {
          if (!s) s = fstate[f] = { prior: storedOf(st.rec, f) };
          if (same(storedOf(d, f), typedOf(f)) && s.at !== 'error') { delete fstate[f]; return; }
          clearTimeout(s.timer);
          s.at = 'conflict'; s.by = fields[f]; s.theirs = storedOf(d, f);
        }
      });
      adopt(d);
      if (status && STATUS_BY[status]) msg('pvMsg', STATUS_BY[status] + (by || 'another reviewer') + '.', '');
      keepDraft(); settle();
    });
  }
  (function () {
    var body = $('pvBody');
    var hear = function (e) {
      if (restoring || st.mode !== 'manage') return;
      var f = fieldOfId(e.target && e.target.id);
      if (!f) return;
      var date = /^plan\.(review_by|evaluated_on)$/.test(f);
      if (date && e.type !== 'change') return;
      if (e.type === 'change' && !date && !/^score\./.test(f)) return;
      if (date && !e.target.value) {
        var shown = '';
        try { shown = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(e.target); } catch (x) { shown = ''; }
        if (shown) return;
      }
      touched(f);
    };
    body.addEventListener('input', hear);
    body.addEventListener('change', hear);
    body.addEventListener('focusout', function (e) {
      var f = fieldOfId(e.target && e.target.id);
      if (f && typingIn === f) typing(null);
      if (f && fstate[f] && fstate[f].at === 'pending') saveField(f);
    });
    body.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-take], [data-mine]');
      if (!t) return;
      if (t.hasAttribute('data-take')) useTheirs(t.getAttribute('data-take'));
      else keepMine(t.getAttribute('data-mine'));
    });
  })();

  // ---- Wiring the sheet ----------------------------------------------------------------
  /* A pressed button waits for its answer; a refusal gives it back, so a
     person can correct the value and press again. */
  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = on;
    if (on) btn.setAttribute('data-busy', '1'); else btn.removeAttribute('data-busy');
  }
  function freeButtons() {
    [$('pvBody'), $('pvFoot')].forEach(function (box) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-busy]'), function (b) { busy(b, false); });
    });
  }
  function after(d, okText, keep) {
    if (d.error) {
      freeButtons();
      if (d.error === 'stale' && d.record) { st.rec = d.record; paintSheet(); msg('pvMsg', said(d), 'warn'); return false; }
      msg('pvMsg', said(d), 'err');
      return false;
    }
    sheetDirty = true;
    sheetEdited = false;
    dropDraft();
    if (!keep) st.editing = null;
    st.rec = d;
    window.ADspaceSheet.clean();
    paintSheet();
    if (okText) msg('pvMsg', okText, 'ok');
    return true;
  }
  function startReview(then) {
    var r = st.rec;
    call('perf_save', { p_token: token, p_member: r.team_member_id, p_period: r.period,
                        p_payload: {}, p_rev: r.id ? r.rev : 0 }, function (d) {
      if (d.error) { after(d); return; }
      st.rec = d;
      then(d);
    });
  }

  function wireUse(b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-use'), rk = b.getAttribute('data-rate');
      var el = $(k ? 'pvS_' + k : 'pvR_' + rk);
      if (el) {
        el.value = b.getAttribute('data-v'); el.dispatchEvent(new Event('input', { bubbles: true }));
        var lt = k ? $('pvS_' + k + 'L') : null;
        (lt || el).focus();
      }
    });
  }
  function wireSheet(r) {
    var on = function (id, fn) { var el = $(id); if (el) el.addEventListener('click', function () { fn(el); }); };
    if ($('pvTotal')) ladderWire($('pvBody'), function () { ladderTotal('pvS_', $('pvTotal')); });
    /* The colleague's own record, where the Employee ID is set. */
    on('pvSetId', function () {
      var id = r.team_member_id;
      window.ADspaceSheet.close();
      history.pushState(null, '', '/admin/?s=team&member=' + encodeURIComponent(id));
      if (window.ADspaceTeam && window.ADspaceTeam.fromUrl) window.ADspaceTeam.fromUrl();
    });
    on('pvRelease', function (b) {
      var tell = !$('pvNotify') || $('pvNotify').checked;   // read before the save repaints anything
      busy(b, true);
      whenSaved(function (ok) {
        var d = st.rec;
        if (!ok) { busy(b, false); msg('pvMsg', 'Not shared. Some changes are not saved. Resolve them, then share again.', 'err'); return; }
        if (!d || !d.id || !d.result || !d.result.complete) { busy(b, false); msg('pvMsg', said({ error: 'incomplete' }), 'err'); return; }
        call('perf_release', { p_token: token, p_review: d.id, p_rev: d.rev, p_notify: tell }, function (x) {
          var who = (x.member && x.member.name) || 'The colleague';
          if (after(x, tell ? 'Shared. ' + who + ' has been notified.' : 'Shared. ' + who + ' was not notified.')) sheetDirty = true;
        });
      });
    });
    on('pvFinal', function (b) {
      busy(b, true);
      call('perf_finalise', { p_token: token, p_review: r.id }, function (d) { after(d, 'Final.'); });
    });
    on('pvPrint', function (b) { printOne(st.rec, b); });
    on('pvAck', function (b) {
      busy(b, true);
      call('perf_acknowledge', { p_review: r.id }, function (d) {
        if (d.error === 'code-needed') { busy(b, false); msg('pvMsg', 'Your email code has expired. Close this and request a new code.', 'err'); return; }
        if (d.error) { busy(b, false); msg('pvMsg', said(d), 'err'); return; }
        st.rec = d; st.editing = null; paintSheet(); msg('pvMsg', 'Acknowledged.', 'ok'); paintMineRow(d);
      });
    });
    on('pvDisputeGo', function () {
      st.editing = 'dispute'; paintSheet();
      var f = $('pvDisputeForm'); if (f) f.scrollIntoView({ block: 'nearest' });
    });
    on('pvBreachAdd', function () { readIssueClients(function () { st.editing = 'breach'; paintSheet(); }); });

    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-a="cancel"]'), function (b) {
      b.addEventListener('click', function () { st.editing = null; paintSheet(); });
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('.perf-use'), wireUse);
    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-a="bmenu"]'), function (btn) {
      var menu = btn.parentNode.querySelector('[data-menu]');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.hidden;
        shutBreachMenus();
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(btn, menu);
      });
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-void]'), function (b) {
      b.addEventListener('click', function () { shutBreachMenus(); st.editing = 'void:' + b.getAttribute('data-void'); paintSheet(); var f = $('pvVoidWhy'); if (f) f.focus(); });
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-bedit]'), function (b) {
      b.addEventListener('click', function () {
        shutBreachMenus();
        var id = b.getAttribute('data-bedit');
        readIssueClients(function () { st.editing = 'bedit:' + id; paintSheet(); var f = $('pvBWhat'); if (f) f.focus(); });
      });
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-bdelete]'), function (b) {
      b.addEventListener('click', function () {
        shutBreachMenus();
        var id = b.getAttribute('data-bdelete');
        var btn = b.closest('.perf-breach') && b.closest('.perf-breach').querySelector('[data-a="bmenu"]');
        if (btn && btn.focus) btn.focus();
        window.ADspaceConfirm.ask({
          title: 'Delete this issue?',
          body: 'The issue will be deleted. The history keeps its description and the reason it was withdrawn. This cannot be undone.',
          go: 'Delete', tone: 'danger'
        }, function () {
          call('perf_breach_delete', { p_token: token, p_breach: id }, function (d) {
            if (d.error) { msg('pvMsg', said(issueErr(d)), 'err'); return; }
            st.editing = null; sheetDirty = true;
            reread(function () { msg('pvMsg', 'Deleted.', 'ok'); });
          });
        });
      });
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('[data-brestore]'), function (b) {
      b.addEventListener('click', function () {
        shutBreachMenus();
        call('perf_breach_restore', { p_token: token, p_breach: b.getAttribute('data-brestore') }, function (d) {
          if (d.error) { msg('pvMsg', said(issueErr(d)), 'err'); return; }
          st.editing = null; sheetDirty = true;
          reread(function () { msg('pvMsg', 'Restored. ' + num(d.deduction) + ' this month.', 'ok'); });
        });
      });
    });

    var rf = $('pvReasonForm');
    if (rf) rf.addEventListener('submit', function (e) {
      e.preventDefault();
      var why = $('pvReason').value.trim();
      if (!why) { msg('pvMsg', said({ error: 'reason-needed' }), 'err'); $('pvReason').focus(); return; }
      var ret = st.editing === 'return';
      call(ret ? 'perf_unrelease' : 'perf_reopen', { p_token: token, p_review: r.id, p_reason: why },
        function (d) { after(d, ret ? 'Reverted to draft.' : 'Reopened as version ' + d.version + '.'); });
    });
    var vf = $('pvVoidForm');
    if (vf) vf.addEventListener('submit', function (e) {
      e.preventDefault();
      var id = st.editing.slice(5), why = $('pvVoidWhy').value.trim();
      if (!why) { msg('pvMsg', said({ error: 'reason-needed' }), 'err'); return; }
      call('perf_breach_void', { p_token: token, p_breach: id, p_reason: why }, function (d) {
        if (d.error) { msg('pvMsg', said(d), 'err'); return; }
        st.editing = null; sheetDirty = true; reread(function () { msg('pvMsg', 'Withdrawn.', 'ok'); });
      });
    });
    var bf = $('pvBreachForm');
    if (bf) bf.addEventListener('submit', function (e) {
      e.preventDefault();
      var what = $('pvBWhat').value.trim();
      if (!what) { msg('pvMsg', said({ error: 'what-needed' }), 'err'); $('pvBWhat').focus(); return; }
      var pay = { occurred_on: $('pvBDate').value, category: $('pvBCat').value, severity: Number($('pvBSev').value),
                  what: what, evidence: $('pvBEv').value.trim(), late: $('pvBLate').checked };
      if ($('pvBClient') && $('pvBClient').value) pay.client_id = $('pvBClient').value;
      if ($('pvBRep').value) pay.repeated = $('pvBRep').value === 'yes';
      var editing = /^bedit:/.test(st.editing || '') ? st.editing.slice(6) : null;
      if (editing) {
        var was = (r.breaches || []).filter(function (x) { return x.id === editing; })[0];
        if (!was) { st.editing = null; reread(); return; }
        if (!pay.client_id) pay.client_id = null;
        call('perf_breach_edit', { p_token: token, p_breach: editing, p_payload: pay, p_rev: Number(was.rev) || 0 }, function (d) {
          if (d.error) {
            d = issueErr(d);
            msg('pvMsg', said(d), 'err');
            if (d.error === 'stale' || d.error === 'withdrawn' || d.error === 'issue-not-found') { st.editing = null; reread(function () { msg('pvMsg', said(d), 'err'); }); }
            return;
          }
          st.editing = null; sheetDirty = !d.unchanged || sheetDirty;
          reread(function () { msg('pvMsg', d.unchanged ? 'No changes.' : 'Saved. ' + num(d.deduction) + ' this month' + (d.repeated ? ', as a repeat' : '') + (d.vic ? ', on a VIC client\'s work' : '') + '.', 'ok'); });
        });
        return;
      }
      var go = function () {
        call('perf_breach_log', { p_token: token, p_member: r.team_member_id, p_payload: pay }, function (d) {
          if (d.error) { msg('pvMsg', said(d), 'err'); return; }
          st.editing = null; sheetDirty = true;
          reread(function () { msg('pvMsg', 'Added. ' + num(d.deduction) + ' this month' + (d.repeated ? ', as a repeat' : '') + (d.vic ? ', on a VIC client\'s work' : '') + '.', 'ok'); });
        });
      };
      /* A breach against a month nobody has started starts it, so the
         breach has a record to sit in. */
      if (!r.id) startReview(go); else go();
    });
    Array.prototype.forEach.call($('pvBody').querySelectorAll('.perf-decide'), function (f) {
      var dec = f.querySelector('[data-f="decision"]');
      var show = function () {
        var v = dec.value;
        Array.prototype.forEach.call(f.querySelectorAll('[data-show]'), function (x) {
          var w = x.getAttribute('data-show');
          x.hidden = !(w === 'change' ? (v === 'upheld' || v === 'partly') : v === w);
        });
      };
      dec.addEventListener('change', show);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var v = dec.value, val = f.querySelector('[data-f="value"]'), resp = f.querySelector('[data-f="response"]').value.trim();
        if (!v) { msg('pvMsg', said({ error: 'bad-decision' }), 'err'); return; }
        if (!resp) { msg('pvMsg', said({ error: 'reason-needed' }), 'err'); return; }
        var value = val && val.value !== '' && !val.closest('[hidden]') ? Number(val.value) : null;
        call('perf_decide', { p_token: token, p_dispute: f.getAttribute('data-dispute'), p_decision: v,
                              p_response: resp, p_value: value }, function (d) { after(d, 'Answered.'); });
      });
    });
    var df = $('pvDisputeForm');
    if (df) {
      Array.prototype.forEach.call(df.querySelectorAll('input[type="checkbox"]'), function (c) {
        c.addEventListener('change', function () {
          var t = df.querySelector('[data-why="' + c.getAttribute('data-i') + '"]');
          t.hidden = !c.checked;
          if (c.checked) t.focus();
        });
      });
      df.addEventListener('submit', function (e) {
        e.preventDefault();
        var items = [], missing = null;
        Array.prototype.forEach.call(df.querySelectorAll('input[type="checkbox"]:checked'), function (c) {
          var why = df.querySelector('[data-why="' + c.getAttribute('data-i') + '"]');
          if (!why.value.trim() && !missing) missing = why;
          var it = { item: c.getAttribute('data-item'), reason: why.value.trim() };
          if (c.getAttribute('data-breach')) it.breach_id = c.getAttribute('data-breach');
          items.push(it);
        });
        if (!items.length) { msg('pvMsg', said({ error: 'nothing-disputed' }), 'err'); return; }
        if (missing) { msg('pvMsg', 'Enter a reason for each item ticked.', 'err'); missing.focus(); return; }
        call('perf_dispute', { p_review: r.id, p_items: items }, function (d) {
          if (d.error === 'code-needed') { msg('pvMsg', 'Your email code has expired. Close this and request a new code.', 'err'); return; }
          if (d.error) { msg('pvMsg', said(d), 'err'); return; }
          st.rec = d; st.editing = null; paintSheet(); msg('pvMsg', 'Sent. You will be told when it is answered.', 'ok'); paintMineRow(d);
        });
      });
    }
    /* Notes start one line tall and grow with what is written (js/grow.js). */
    if (window.ADspaceGrow) window.ADspaceGrow.fit($('pvBody'));
  }

  // ---- My records ----------------------------------------------------------------------------
  /* THE EMAIL-CODE LOCK. A member's own reviews open only for a session
     verified by a code emailed to them in the last 15 minutes; the proof is
     the signed token's own claim, so nothing here can fake it. It was a
     switch each member set (2026-09-24) and is always on since the same day:
     the user found the switch useless on a page that always asks. The page
     only needs the address the code goes to. */
  var guard = { email: '' };
  function guardInfo(then) {
    call('perf_guard_info', {}, function (d) {
      if (!d.error) guard.email = d.email || '';
      then();
    });
  }
  function showMineLock(on, why) {
    $('mineLock').hidden = !on;
    $('mineOpen').hidden = Boolean(on);
    $('sectionMine').classList.toggle('is-locked', Boolean(on));
    if (!on) return;
    $('mineList').innerHTML = '';
    $('mineRewards').innerHTML = '';
    $('mineLockTitle').textContent = 'Your records are locked';
    /* A passkey (Face ID, Touch ID, the device password) unlocks them in one
       touch where this browser can use one; the emailed code stays beside it
       for a new device (the user, 2026-09-26). The server reads either proof
       in the signed session, within 15 minutes. */
    /* Offered only to a person who holds a passkey of their own: the
       browser offers every passkey on the device, whoever it belongs to, so
       an account with none would only ever be offered somebody else's
       (2026-09-27). The emailed code is drawn at once; the passkey joins it
       once the list has answered, and only while the lock is still asking. */
    lockCopy(false, why);
    $('mineCode').hidden = true; $('mineVerify').hidden = true;
    $('mineSend').hidden = false;
    msg('mineLockMsg', '');
    var PK = window.ADspacePasskey;
    if (PK && PK.on && PK.mine) PK.mine(function (n) {
      if (n > 0 && !$('mineLock').hidden && $('mineCode').hidden) lockCopy(true, why);
    });
  }
  function lockCopy(pk, why) {
    $('minePasskey').hidden = !pk;
    /* Nothing is sent before Send code is pressed (MINE-2, 2026-10-22). */
    $('mineLockLine').textContent = why || (pk ? 'Use a passkey, or a code sent to ' + guard.email + '.'
                                              : 'A code will be sent to ' + guard.email + '.');
    $('mineSend').textContent = pk ? 'Email a code' : 'Send code';
    $('mineSend').className = 'btn btn-primary';
  }
  function sendCode() {
    var b = $('mineSend');
    b.disabled = true;
    var opts = { shouldCreateUser: false };
    var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options(b, opts) : Promise.resolve(opts);
    go.then(function (o) { return db.auth.signInWithOtp({ email: guard.email, options: o }); }).then(function (r) {
      b.disabled = false;
      if (r && r.error) { msg('mineLockMsg', 'Not sent. Please try again in a minute.', 'err'); return; }
      $('mineCode').hidden = false; $('mineVerify').hidden = false;
      b.textContent = 'Send again'; b.className = 'btn btn-quiet';
      $('minePasskey').hidden = true;
      $('mineLockTitle').textContent = 'Enter your email code';
      $('mineCode').value = '';
      $('mineCode').focus();
      $('mineLockLine').textContent = 'Code sent to ' + guard.email + '.';
      msg('mineLockMsg', '');
    }, function () { b.disabled = false; msg('mineLockMsg', 'Not sent. Please try again in a minute.', 'err'); });
  }
  function verifyCode() {
    var code = ($('mineCode').value || '').replace(/\D/g, '');
    /* The code is Supabase's Email OTP length (js/config.js signCodeDigits). */
    if ($('mineVerify').disabled) return;
    if (code.length !== ADspaceOtp.digits()) { msg('mineLockMsg', 'Enter the code from the email.', 'err'); $('mineCode').focus(); return; }
    var b = $('mineVerify');
    b.disabled = true;
    db.auth.verifyOtp({ email: guard.email, token: code, type: 'email' }).then(function (r) {
      b.disabled = false;
      if (r && r.error) { msg('mineLockMsg', 'The code is incorrect or has expired. Please request a new code.', 'err'); return; }
      showMineLock(false);
      enterMine();
    }, function () { b.disabled = false; msg('mineLockMsg', 'Not verified. Please try again.', 'err'); });
  }
  /* The proof is the passkey module's: it proves the person signed in and
     never signs anybody else in (2026-09-27). */
  function unlockPasskey() {
    var b = $('minePasskey');
    b.disabled = true;
    msg('mineLockMsg', '');
    window.ADspacePasskey.prove({
      button: b,
      done: function () { b.disabled = false; showMineLock(false); enterMine(); },
      refused: function (text) { b.disabled = false; msg('mineLockMsg', text, 'err'); },
      failed: function (err, quiet) {
        b.disabled = false;
        if (!quiet) msg('mineLockMsg', 'Not unlocked. Use an emailed code.', 'err');
      }
    });
  }
  $('minePasskey').addEventListener('click', unlockPasskey);
  $('mineSend').addEventListener('click', sendCode);
  $('mineVerify').addEventListener('click', verifyCode);
  $('mineCode').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); verifyCode(); }
  });

  function enterMine() {
    if (!st.mine) UI.skeleton($('mineList'), 3);
    wordsRead().then(function (ok) {
      if (ok) { enterMineRead(); return; }
      UI.failLine($('mineList'), 'Your reviews', '', enterMine);
    });
  }
  function enterMineRead() {
    guardInfo(function () {
      call('perf_mine', {}, function (d) {
        if (d.error === 'code-needed') { st.mine = null; showMineLock(true); return; }
        showMineLock(false);
        setMv(st.mv || mvFromUrl(), true);
        if (d.error) { UI.failLine($('mineList'), 'Your reviews', said(d), enterMine); return; }
        st.mine = d.reviews || [];
        paintMine();
        loadSelf();
        loadMineRewards();
        if (st.mv === 'recognition') loadRecs();
        if (st.mv === 'letters') loadLetters();
        if (st.mv === 'health') loadHealth();
    if (st.mv === 'personnel') loadPersonnel();
    if (st.mv === 'assets') loadAssets();
      });
    });
  }
  function paintMine() {
    var box = $('mineList');
    if (!box || !st.mine) return;
    /* While a month waits to be rated, the empty line would read as
       contradicting it (ux-audit MINE-5, 2026-10-14). */
    if (!st.mine.length) { if ((st.self || []).length) box.innerHTML = ''; else UI.emptyLine(box, 'No reviews.'); return; }
    box.innerHTML = '';
    var G = window.ADspaceGroup;
    box.appendChild(G.section({
      route: 'mine', key: 'reviews', name: 'Reviews', count: st.mine.length, shut: false,
      table: function () {
        var t = G.table('mine-row', ['Month', 'Status', 'Score', 'Grade', 'Reward', '']);
        G.more(t, st.mine, 30, '', mineRow);
        return t;
      }
    }));
  }
  function mineRow(r) {
    var res = r.result || {};
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'crm-row mine-row';
    b.setAttribute('data-review', r.id);
    b.innerHTML = '<span class="mine-month"><b>' + esc(r.month) + '</b>' +
        (r.dispute_open ? '<small>Queries until ' + esc(dateWord(r.dispute_until)) + '</small>' : '') + '</span>' +
      '<span class="perf-state">' + statusChip(r.status) + '</span>' +
      '<span class="perf-score perf-fig">' + esc(res.complete ? num(res.final) : '—') + '</span>' +
      '<span class="perf-grade perf-fig">' + gradeChip(res) + '</span>' +
      '<span class="perf-reward perf-fig">' + esc(rewardWord(res)) + '</span>' +
      '<span class="perf-sum perf-fig">' + esc(res.complete ? [num(res.final), res.grade_word, rewardWord(res)].filter(Boolean).join(' · ') : '') + '</span>' +
      '<span class="perf-chev" aria-hidden="true">' + window.ADspaceIcons.glyph('chevron') + '</span>';
    b.addEventListener('click', function () {
      st.mode = 'mine'; st.editing = null; st.rec = r;
      showSheet(b);
      paintSheet();
      /* The first open of what was shared is recorded (2026-10-07). */
      if (!r.opened_at && r.status !== 'draft') {
        mineCall('perf_seen', { p_review: r.id }, function (d) {
          if (d.error || !d.id) return;
          st.mine = (st.mine || []).map(function (x) { return x.id === d.id ? d : x; });
          if (st.rec && st.rec.id === d.id && st.mode === 'mine') st.rec.opened_at = d.opened_at;
        });
      }
    });
    return b;
  }
  function paintMineRow(d) {
    if (!st.mine) return;
    st.mine = st.mine.map(function (x) { return x.id === d.id ? d : x; });
    paintMine();
  }

  // ---- Rating yourself (2026-10-07) --------------------------------------------------
  /* The six scorecard categories, by the colleague, for a month that has
     ended and whose review is not shared yet (perf_self_open). Management
     reads it beside its own scores; it never enters the grade. */
  function loadSelf() {
    mineCall('perf_self_mine', {}, function (d) {
      if (d.error) { st.self = null; paintSelf(d); return; }
      st.self = d.months || [];
      paintSelf();
    });
  }
  function paintSelf(err) {
    var box = $('mineSelf');
    if (!box) return;
    if (err) { box.hidden = false; UI.failLine(box, 'Rate yourself', said(err), loadSelf); return; }
    var list = st.self || [];
    box.hidden = !list.length;
    /* One card, a row a month, newest first (MINE-1, 2026-10-22; four
       identical cards each over a button saying the same read as noise):
       the month, a grey Due tag on the newest still to rate, then its act
       at the right edge, the newest to rate the one blue; a month rated
       reads its total, its Edit opening the scores. */
    var due = (list.filter(function (m) { return !m.rating; })[0] || {}).period;
    box.innerHTML = '<div class="ovcard self-card"><div class="ovsec">' +
      '<div class="ovsec-head refl-head"><h3>Rate yourself</h3></div>' +
      list.map(function (m) {
        var g = m.rating, lead = m.period === due;
        return '<div class="self-row" data-period="' + esc(m.period) + '">' +
          '<span class="self-month">' + esc(m.month) + (lead ? ' <span class="chip">Due</span>' : '') + '</span>' +
          (g ? '<span class="self-total perf-fig">Total <b>' + esc(num(g.total)) + '</b><small> / 100</small></span>' : '') +
          (g ? '<button class="btn btn-sm" data-a="self" type="button" aria-label="Edit ' + esc(m.month) + '">' + PEN_MARK + 'Edit</button>'
             : '<button class="btn btn-sm' + (lead ? ' btn-primary' : '') + '" data-a="self" type="button" aria-label="Rate yourself, ' + esc(m.month) + '">Rate yourself</button>') +
        '</div>';
      }).join('') +
      '</div></div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="self"]'), function (b) {
      b.addEventListener('click', function () { openSelf(b.closest('[data-period]').getAttribute('data-period'), b); });
    });
    if (st.mine && !st.mine.length) paintMine();
  }
  function openSelf(period, opener) {
    var m = (st.self || []).filter(function (x) { return x.period === period; })[0];
    if (!m) return;
    st.selfAt = m;
    var sc = (m.rating && m.rating.scores) || {};
    $('selfSheetTitle').textContent = 'Rate yourself, ' + m.month;
    CATS.forEach(function (c) {
      var host = $('selfL_' + c[0]);
      if (host) host.innerHTML = ladderOut('selfS_' + c[0], c[2]) + ladderHtml('selfS_' + c[0], c[2], c[1], sc[c[0]]);
    });
    ladderWire($('selfSheet'), function () { ladderTotal('selfS_', $('selfTotal')); });
    msg('selfMsg', '');
    window.ADspaceSheet.show($('selfSheet'), { opener: opener });
  }
  $('selfClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('selfCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('selfSave').addEventListener('click', function () {
    var b = this, scores = {}, bad = null;
    CATS.forEach(function (c) {
      if (bad) return;
      var el = $('selfS_' + c[0]), raw = String(el.value || '').trim(), v = Number(raw);
      if (raw === '' || isNaN(v) || v < 0 || v > c[2]) { bad = [$('selfS_' + c[0] + 'L'), c]; return; }
      scores[c[0]] = v;
    });
    if (bad) {
      msg('selfMsg', 'Choose a score for ' + bad[1][1] + '.', 'err');
      bad[0].focus(); return;
    }
    var m = st.selfAt;
    b.disabled = true;
    mineCall('perf_self_save', { p_period: m.period, p_scores: scores }, function (d) {
      b.disabled = false;
      if (d.error) { msg('selfMsg', said(d), 'err'); return; }
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      st.self = d.months || [];
      paintSelf();
      /* Said on the card rated, in sight (2026-10-20, MINE-2). */
      var card = document.querySelector('#mineSelf .self-row[data-period="' + m.period + '"]');
      if (card) { var said = document.createElement('p'); said.className = 'msg ok self-said'; said.setAttribute('role', 'status'); said.textContent = 'Saved.'; card.insertAdjacentElement('afterend', said); }
      else msg('mineSelfMsg', 'Saved.', 'ok');
    });
  });

  // ---- The printed record --------------------------------------------------------------
  /* The record of the month, for keeping and for reading at the 1-1, drawn
     on the letterhead the letters use. No signature lines and no version
     (the user, 2026-09-26): a member acknowledges in the portal, never on
     paper. Redrawn from the record every time: no file is stored. */
  function printOne(r, btn) {
    if (!r || !r.id) return;
    /* The sheet is read again once the file is made, so its History shows
       the download it has just filed. */
    var D = window.ADspaceDocs;
    draw([r], fileOf(r), btn, function (ok) {
      if (ok && st.rec && st.rec.id === r.id) reread(function () { msg('pvMsg', 'Downloaded.', 'ok'); });
    }, D && D.tabFor ? D.tabFor() : null);
  }
  $('perfPrintMonth').addEventListener('click', function () {
    var btn = this;
    var people = ((st.month && st.month.people) || []).filter(function (p) {
      return p.review && p.review.status !== 'draft';
    });
    if (!people.length) { msg('perfMsg', 'Nothing shared for ' + monthWord(st.period) + '.', 'warn'); return; }
    btn.disabled = true;
    var D = window.ADspaceDocs, tab = D && D.tabFor ? D.tabFor() : null;
    msg('perfMsg', 'Generating ' + people.length + (people.length === 1 ? ' record…' : ' records…'));
    var recs = [], left = people.length;
    people.forEach(function (p, i) {
      call('perf_open', { p_token: token, p_member: p.team_member_id, p_period: st.period }, function (d) {
        if (!d.error) recs[i] = d;
        if (--left) return;
        btn.disabled = false;
        recs = recs.filter(Boolean);
        if (!recs.length) { if (D && D.shut) D.shut(tab); msg('perfMsg', 'The records could not be loaded. Please try again.', 'err'); return; }
        draw(recs, 'Performance-' + st.period.slice(0, 7) + '.pdf', null, function (ok) {
          msg('perfMsg', ok ? recs.length + (recs.length === 1 ? ' record' : ' records') + ' downloaded.' : 'The file could not be generated.', ok ? 'ok' : 'err');
        }, tab);
      });
    });
  });
  function fileOf(r) { return String(r.serial || ('Performance-' + r.period.slice(0, 7))).replace(/\//g, '-') + '.pdf'; }

  function draw(recs, name, btn, then, tab) {
    var D = window.ADspaceDocs;
    if (!D || !D.lib) { drawNow(recs, name, btn, then, tab); return; }
    D.lib().then(function () { drawNow(recs, name, btn, then, tab); }).catch(function (e) {
      if (D.shut) D.shut(tab);
      if (btn) msg('pvMsg', (e && e.message) || 'The file could not be generated. Please try again.', 'err');
      if (then) then(false);
    });
  }
  function drawNow(recs, name, btn, then, tab) {
    var PDF = window.PDFLib, D = window.ADspaceDocs;
    var fail = function (e) {
      if (D && D.shut) D.shut(tab);
      if (btn) msg('pvMsg', (e && e.message) || 'The file could not be generated. Please try again.', 'err');
      if (then) then(false);
    };
    if (!PDF || !D) { fail(new Error(window.ADspaceWords.line.pdfLib)); return; }
    if (btn) btn.disabled = true;
    /* The download is filed before anything is drawn, and the file prints
       the filing: the server's time and who took it, so a copy found later
       says whose it was. A filing refused is a file never made (the user,
       2026-09-26: a legitimate timestamp, as a legal document carries). */
    var left = recs.length, refused = null;
    recs.forEach(function (r) {
      call('perf_printed', { p_review: r.id, p_token: token }, function (d) {
        /* An older database files the download and answers ok with no
           stamp: the file is made, without the stamp it could not print. */
        if (d.error || (!d.at && !d.ok)) refused = refused || d;
        else if (d.at) r.__stamp = d;
        if (--left) return;
        if (refused) {
          if (btn) btn.disabled = false;
          fail(new Error('The file could not be generated. The download could not be recorded. Please try again.'));
          return;
        }
        make();
      });
    });
    function make() {
    var pdf;
    try {
      PDF.PDFDocument.create().then(function (doc) {
        pdf = doc;
        D.meta(pdf, recs.length === 1 && recs[0].serial ? recs[0].serial : name, 'Performance Review');
        /* Each record's Document ID (VERIFY DETAILS, 2026-11-20), printed
           on the foot's row of each of its pages (2026-11-24). */
        return Promise.all([D.embedFonts(pdf, PDF), D.embedLogo(pdf), Promise.all(recs.map(function (r) {
          return r.serial && D.codeOf ? D.codeOf('perf', r.id) : '';
        }))]);
      }).then(function (a) {
        recs.forEach(function (r, i) { r.__code = a[2][i] || ''; });
        var p = D.pen(PDF, a[0], a[1], { kind: 'perf' });
        p.pageCodes = [];
        /* A record not yet final carries the draft mark (QR, 2026-12-09). */
        var marks = [];
        recs.forEach(function (r) {
          var from = pdf.getPageCount();
          drawRecord(pdf, p, r);
          if (r.status && r.status !== 'final') marks = marks.concat(pdf.getPages().slice(from));
        });
        var pages = pdf.getPages();
        D.draftMark(marks, a[0].font);
        pages.forEach(function (pg, i) { p.page = pg; p.foot(i, pages.length, p.pageCodes[i] || ''); });
        return pdf.save();
      }).then(function (bytes) {
        D.save(new Blob([bytes], { type: 'application/pdf' }), name, tab);
        if (btn) btn.disabled = false;
        if (btn && document.getElementById('pvMsg')) msg('pvMsg', 'Downloaded.', 'ok');
        if (then) then(true);
      }).catch(function (e) { if (btn) btn.disabled = false; fail(e); });
    } catch (e) { if (btn) btn.disabled = false; fail(e); }
    }
  }
  /* A stamp's time, as a record states it: the day, the time to the second
     and the zone, in the agency's time whatever the reader's clock says. */
  function stampTime(s) {
    var d = new Date(s);
    if (isNaN(d)) return '';
    var o = { timeZone: window.ADspaceAgency.time_zone };
    var day = d.toLocaleDateString('en-GB', { timeZone: o.timeZone, day: 'numeric', month: 'short', year: 'numeric' }).replace(/\bSep\b/, 'Sept');
    var at = d.toLocaleTimeString('en-GB', { timeZone: o.timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    return day + ', ' + at + ' ' + window.ADspaceClock.ABBR;
  }

  /* The Monthly Performance Record (2026-10-05, the user: "not very golden
     ratio arranged; doesn't follow the report's beauty and design system").
     It keeps the letterhead (it is an HR letter, listed and verified as
     one), and everything under it is drawn as the Social Media Report is:
     one scale, 10pt times √φ step by step (S), so two steps apart is φ;
     headings in title case, never capitals; tables of white cells under a
     shaded title row, the title row and the grid in one grey (#f2f2f2);
     one bold figure (the final score). Page one is the result, page two
     the follow-up and the record of this copy, by design rather than by
     spill. The head and the foot are the letterhead template's (AL,
     2026-11-20); the reference and who downloaded it stand in the bottom
     margin over the foot. */
  var RPHI = 1.6180339887;
  var RS = function (k) { return 10 * Math.pow(RPHI, k / 2); };
  function drawRecord(pdf, p, r) {
    var res = r.result || {}, m = r.member || {};
    var f = p.fonts, M = p.M, R = p.R, W = R - M;
    var book = f.font, reg = f.bold, med = f.med || f.bold;
    var g = function (v) { return window.PDFLib.rgb(v, v, v); };
    var INK = p.ink, SOFT = p.mute, FILL = p.shade, MARK = g(0.851), PAPER = g(1);
    var TY = { title: RS(2), head: RS(1), body: RS(0), cell: RS(0), small: RS(-1), figure: RS(2) };
    var SP = { tight: RS(-2), line: RS(-1), under: RS(1), block: RS(4) };
    var LH = RS(1);                          // a line of body or cell text
    var PADX = RS(-2), ROW = RS(3);          // a cell's side padding, a row's least height
    var STAMP = p.G.foot + 11;               // the reference line, in the bottom margin over the foot's row
    var FLOOR = p.BOT + 4;                   // nothing draws below the bottom margin
    var y, pageNo = 0;
    var page = function (first) {
      p.page = pdf.addPage([p.W, p.H]);
      pageNo++;
      if (p.pageCodes) p.pageCodes.push(r.__code || '');
      /* The template's head (AL) on every page; its foot is drawn once the
         pages are counted. */
      y = first ? p.head() - SP.under : (p.head(), p.H - p.TOP);
      var st0 = r.__stamp;
      p.text((r.serial ? 'Ref ' + r.serial + ' · ' : '') + r.month +
        (st0 ? ' · Downloaded by ' + (st0.by || st0.email) + ', ' + stampTime(st0.at) : ''),
        M, STAMP, TY.small, book, SOFT);
    };
    var need = function (h) { if (y - h < FLOOR) page(false); };
    var rect = function (x, yy, w, h, fill) {
      p.page.drawRectangle({ x: x, y: yy, width: w, height: h, color: fill, borderColor: FILL, borderWidth: 0.75 });
    };
    /* A line break written into a cell is kept; each part wraps on its own. */
    var lines = function (s, max, size, font) {
      return String(s == null ? '' : s).split('\n').reduce(function (out, part) { return out.concat(p.wrap(part, max, size, font)); }, []);
    };
    /* A section's head keeps its first lines with it. */
    var heading = function (s, keep) {
      need(SP.block + TY.head + SP.under + (keep || ROW * 2));
      y -= SP.block;
      p.text(s, M, y, TY.head, med, INK);
      y -= SP.under;
    };
    /* A short paragraph is never split from itself across a page. */
    var para = function (s, size, font, color) {
      var ls = lines(s, W, size || TY.body, font || book);
      if (ls.length <= 4) need(ls.length * LH);
      ls.forEach(function (ln) {
        need(LH); y -= (size || TY.body); p.text(ln, M, y, size || TY.body, font || book, color || INK); y -= LH - (size || TY.body);
      });
    };
    /* One table: cols are widths in points with an alignment; the head is
       shaded, every cell framed in the same grey, text wrapped inside its
       cell, the row as tall as its tallest cell; a row that will not fit
       starts the next page under the head again. */
    var table = function (cols, head, rows) {
      var xs = []; cols.reduce(function (x, c, i) { xs[i] = x; return x + c.w; }, M);
      var cellOf = function (c, i) {
        c = typeof c === 'object' && c ? c : { t: c };
        var font = c.f || book, size = c.size || TY.cell;
        return { ls: lines(c.t, cols[i].w - PADX * 2, size, font), f: font, size: size, fill: c.fill, color: c.color, align: c.align || cols[i].align || 'left' };
      };
      var hOf = function (cells) { return Math.max(ROW, Math.max.apply(null, cells.map(function (c) { return c.ls.length * LH; })) + (ROW - LH)); };
      var draw = function (cells, h, fillAll) {
        cells.forEach(function (c, i) {
          rect(xs[i], y - h, cols[i].w, h, c.fill || fillAll || PAPER);
          c.ls.forEach(function (ln, k) {
            var by = y - (ROW - LH) / 2 - k * LH - (LH + c.size * 0.72) / 2;
            var lw = p.width(ln, c.size, c.f);
            var lx = c.align === 'right' ? xs[i] + cols[i].w - PADX - lw : c.align === 'center' ? xs[i] + (cols[i].w - lw) / 2 : xs[i] + PADX;
            p.text(ln, lx, by, c.size, c.f, c.color || INK);
          });
        });
        y -= h;
      };
      var hc = head ? head.map(function (t, i) { return cellOf({ t: t, f: reg }, i); }) : null;
      var hh = hc ? hOf(hc) : 0;
      rows.forEach(function (row, ri) {
        var cells = row.map(cellOf), h = hOf(cells);
        if (ri === 0 || y - h < FLOOR) {
          if (ri > 0 || y - hh - h < FLOOR) need(hh + h);
          if (hc) draw(hc, hh, FILL);
        }
        draw(cells, h);
      });
    };
    var none = 'Not set';
    var pnum = function (v) { return v == null || v === '' ? none : num(v); };
    var stop = function (x) { x = String(x || '').trim(); return /[.!?]$/.test(x) ? x : x + '.'; };

    /* ---- Page one: the result ---- */
    page(true);
    p.text('Monthly Performance Record', M, y, TY.title, med, INK);
    if (r.serial) p.right('Ref ' + r.serial, R, y, TY.small, book, SOFT);
    y -= SP.under;
    /* Who and which month: labels shaded, each label to its value as 1 to φ. */
    var lw = W / (2 * (1 + RPHI)), vw = W / 2 - lw;
    var lab = function (t) { return { t: t, f: reg, fill: FILL }; };
    table([{ w: lw }, { w: vw }, { w: lw }, { w: vw }], null, [
      [lab('Team member'), m.name || none, lab('Review month'), r.month],
      [lab('Employee ID'), m.staff_code || none, lab('Date of evaluation'), r.evaluated_on ? dateWord(r.evaluated_on) : none],
      [lab('Department'), deptWord(m.department) || none, lab('Queries until'), r.dispute_until ? timeWord(r.dispute_until) : none],
      [lab('Position'), m.designation || none, lab('Reviewed by'), r.reviewer || none]
    ]);

    heading('Result', ROW * 4);
    /* The grade scale as one row, the month's grade shaded; nothing black. */
    var bd = res.bands || {}, RANGE = {};
    if (bd.D != null) { 'ABCD'.split('').forEach(function (k, i) { RANGE[k] = num(bd[k]) + ' to ' + (i ? Math.ceil(bd['ABCD'[i - 1]]) - 1 : 100); }); RANGE.E = 'Under ' + num(bd.D); }
    var gw = W / GRADES.length;
    table(GRADES.map(function () { return { w: gw, align: 'center' }; }), null, [
      GRADES.map(function (gr) { var on = gr[0] === res.grade; return { t: gr[0] + (RANGE[gr[0]] ? ' · ' + RANGE[gr[0]] : ''), f: on ? med : book, fill: on ? MARK : null, color: on ? INK : SOFT }; }),
      GRADES.map(function (gr) { var on = gr[0] === res.grade; return { t: gr[2], f: on ? med : book, fill: on ? MARK : null, color: on ? INK : SOFT, size: TY.small }; })
    ]);
    y -= SP.line;
    /* Recognitions take a column only where they added marks (2026-11-22). */
    var recAdd = Number(res.recognition) > 0;
    var q = W / (recAdd ? 5 : 4);
    table((recAdd ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]).map(function () { return { w: q, align: 'center' }; }),
      ['Base score', 'Deductions'].concat(recAdd ? ['Recognitions'] : []).concat(['Final score', 'Reward eligible']),
      [[pnum(res.base) + ' / 100', res.deduction ? num(res.deduction) : '0'].concat(recAdd ? ['+' + num(res.recognition)] : []).concat([
        { t: pnum(res.final) + ' / 100', f: med, size: TY.figure },
        res.complete ? (res.eligible ? 'Yes' : 'No') : none])]);
    var notes = [];
    if (res.capped) notes.push('Grade capped at ' + res.capped + ' by a Level ' + (res.capped === 'D' ? '4' : '3') + ' issue.');
    if (res.review) notes.push('Management will follow up.');
    if (res.grade === 'C' && res.previous_grade === 'C') notes.push('Baseline after a Baseline month, so not reward eligible.');
    if (notes.length) { y -= SP.line; para(notes.join(' '), TY.small, book, SOFT); }

    heading('Scores', ROW * 3);
    /* The category and score columns as wide as their widest entry, the
       notes the rest. */
    var catW = Math.max.apply(null, CATS.map(function (c) { return p.width(c[1], TY.cell, book); })) + PADX * 2 + 2;
    var scW = Math.max(p.width('Score', TY.cell, reg), p.width('25 / 25', TY.cell, book)) + PADX * 4;
    table([{ w: catW }, { w: scW, align: 'center' }, { w: W - catW - scW }], ['Category', 'Score', 'Notes'],
      CATS.map(function (c) {
        return [c[1], pnum((r.scores || {})[c[0]]) + ' / ' + c[2], { t: (r.notes || {})[c[0]] || '', color: SOFT }];
      }));

    heading('What This Grade Means', ROW);
    para(res.grade ? ACTION[res.grade] : 'Not graded.');

    /* ---- Page two: the follow-up and the record of this copy ---- */
    if (pageNo === 1) page(false);           // the heading keeps its step under the head

    heading('Issues This Month', ROW * 2);
    var br = r.breaches || [];
    var bp = res.points || {};
    var less = function (k) { return bp[k] == null ? '' : ' (−' + num(bp[k]) + ')'; };
    if (!br.length) para('None recorded.', TY.body, book, SOFT);
    else {
      /* The date, the level over its area and the points as wide as their
         widest entry; what happened takes the rest. */
      var fit = function (ws, font) { return Math.max.apply(null, ws.map(function (s) { return p.width(s, TY.cell, font || book); })) + PADX * 2 + 2; };
      var dW = fit(['30 Sept 2026']), ptW = fit(['Points'], reg) + PADX * 2;
      var lvW = fit(Object.keys(SEV_WORD).map(function (k) { return SEV_WORD[k]; }).concat(Object.keys(BREACH_CAT).map(function (k) { return BREACH_CAT[k]; }))
        .concat(br.filter(function (b) { return b.vic; }).map(vicWord)));
      table([{ w: dW }, { w: lvW }, { w: W - dW - lvW - ptW }, { w: ptW, align: 'center' }],
        ['Date', 'Level', 'What happened', 'Points'],
        br.map(function (b) {
          var flags = [];
          if (b.repeated) flags.push('Repeated in the quarter' + less('repeat'));
          if (b.late) flags.push('Reported late' + less('late'));
          return [dateWord(b.occurred_on), SEV_WORD[b.severity] + '\n' + BREACH_CAT[b.category] + (b.vic ? '\n' + vicWord(b) : ''),
                  b.what + (b.client_name ? ' (' + b.client_name + ')' : '') + (flags.length ? ' ' + flags.join('. ') + '.' : ''), num(b.deduction)];
        }));
      y -= SP.line;
      para(printWord('issue-once'), TY.small, book, SOFT);
    }

    heading('If This Result Repeats', ROW);
    var path = res.path && PATH[res.path];
    if (path) { para(path[0], TY.body, med); para(path[1]); }
    else para(printWord('no-path'), TY.body, book, SOFT);
    y -= SP.tight;
    para(printWord('path-limits'), TY.small, book, SOFT);

    heading('Improvement and Follow-up', ROW * 3);
    var lw2 = W / (1 + RPHI) / RPHI;
    table([{ w: lw2 }, { w: W - lw2 }], null, [
      [lab('Improvement'), r.improvement || none],
      [lab('Follow-up date'), r.review_by ? dateWord(r.review_by) : none],
      [lab('Step or reward'), r.reward_step ? stop(r.reward_step).replace(/\.$/, '') : none]
    ]);

    heading('Queries', ROW);
    var ds = r.disputes || [];
    if (!ds.length) para(r.dispute_until ? 'No query was raised by ' + timeWord(r.dispute_until) + '.' : 'No query raised.', TY.body, book, SOFT);
    else {
      var decW = p.width('Partly agreed', TY.cell, book) + PADX * 2 + 2, itW = (W - decW) / RPHI / RPHI;
      table([{ w: itW }, { w: (W - decW - itW) / 2 }, { w: (W - decW - itW) / 2 }, { w: decW, align: 'center' }],
        ['Item', 'Raised', 'Answer', 'Decision'],
        ds.map(function (d) {
          var change = !d.decision || d.decision === 'not_upheld' ? '' : d.item === 'breach'
            ? (d.decision === 'upheld' ? ' Issue removed.' : ' Lowered to ' + SEV_WORD[d.after_value] + '.')
            : ' Score ' + num(d.before_value) + ' to ' + num(d.after_value) + '.';
          return [itemWord(d), d.reason,
                  d.decision ? (d.response || '') + change + ' (' + (d.decided_by || '') + ', ' + dateWord(d.decided_at) + ')' : 'Waiting',
                  d.decision ? DECISION[d.decision] : ''];
        }));
    }

    /* The record of this copy: every step the portal's server stamped, by
       name, address and time, the download included. Acknowledgement is
       given in the portal and stated here, never signed on paper. */
    var stamp = r.__stamp;
    if (!stamp) return;
    var STEP = { released: 'Shared', opened: 'Opened', acknowledged: 'Acknowledged', finalised: 'Finalised' };
    var rows = (stamp.trail || []).filter(function (t) { return STEP[t.kind]; }).map(function (t) {
      return [STEP[t.kind], t.auto ? 'Automatic, queries closed' : t.by || '', t.auto ? '' : t.email || '', stampTime(t.at)];
    });
    rows.push(['Downloaded', stamp.by || '', stamp.email || '', stampTime(stamp.at)]);
    /* The record is one block: its table and its download reference line together. */
    heading('Record of This Document', ROW * (rows.length + 1) + SP.line + LH * 2);
    var stW = p.width('Acknowledged', TY.cell, book) + PADX * 2 + 2;
    var tmW = p.width('30 Sept 2026, 23:59:59 ' + window.ADspaceClock.ABBR, TY.cell, book) + PADX * 2 + 2;
    var rest = W - stW - tmW;
    table([{ w: stW }, { w: rest / (1 + RPHI) }, { w: rest - rest / (1 + RPHI) }, { w: tmW }],
      ['Step', 'Name', 'Email', 'Date and time'], rows);
    y -= SP.line;
    para('Download reference ' + stamp.id + '. All times are in ' + window.ADspaceClock.PLACE + ' time (' + window.ADspaceClock.GMT + '). ' +
      (r.serial ? 'Verify the reference ' + r.serial + ' at ' + window.ADspaceAgency.verify_url + '.' : ''), TY.small, book, SOFT);
  }

  // ---- Performance rewards (2026-09-28) ------------------------------------------------
  /* The quarter and its two prizes, flexible hours, the bonus pool and the
     trip over two quarters, and growth commission. Every figure is worked out
     by the database from finalised months (perf_quarter_calc, perf_flex_calc,
     perf_period_calc, perf_commission_json) and drawn here as it arrived:
     nothing is worked out again, so the ranking, the member's page and a
     confirmed snapshot cannot disagree. Revenue and profit arrive only for an
     admin; the caller's own row arrives with its name alone. */
  var MONEY = window.ADspaceMoney;
  function rm(n) { return MONEY ? MONEY.money2(n) : AGENCY.currency_sign + ' ' + Number(n || 0).toFixed(2); }
  var FIRST_QUARTER = '2026-07-01';
  /* A department's five criteria, each with its maximum: the names the
     quarter carries (`names`, kept in a confirmed snapshot), else the one
     list kept in Settings. */
  var CRIT_MAX = [25, 25, 20, 15, 15];
  function critOf(dep) {
    var q = ((st && st.quarter && st.quarter.departments) || []).filter(function (x) { return x.department === dep; })[0];
    var names = q && q.names && q.names.length === 5 ? q.names : null;
    if (!names) {
      var A = window.ADspaceAdmin, d = A && A.deptOf ? A.deptOf(dep) : null;
      if (d && d.criteria && d.criteria.length === 5) names = d.criteria;
    }
    if (!names) return [];
    return names.map(function (n, i) { return [n, CRIT_MAX[i]]; });
  }
  /* Every figure a reason names is the one the rules used (`rules` on the
     quarter, the period and each deal; 2026-10-05), never one typed here. */
  var WHY = { 'no-month': 'No month shared', 'no-final-month': 'No final month', 'below-c': 'Average under {min_average}', 'e-month': 'An E month',
    'critical-breach': 'Level 4 issue', inactive: 'Inactive', 'not-reviewed': 'Not on the review list',
    'few-b-months': 'Under {months_b} months at B' };
  var NOPAY = { 'nobody-eligible': 'Nobody eligible', 'no-departments': 'No department in the prize', 'scores-needed': 'Scores needed', 'below-b': 'Under {min_total}',
    'critical-issue': 'Critical issue', 'figures-needed': 'Figures needed', 'below-gate': 'Revenue under the minimum',
    'no-pool': 'No pool set', 'no-budget': 'No budget set' };
  var COM_STATE = { payable: ['Payable', 'is-ok'], 'not-payable': ['Not payable', 'is-off'], pending: ['Pending', 'is-warn'] };
  var COM_WHY = { 'month-not-final': 'Month not final', 'below-c': 'Month under {min}', breach: 'Level 3 or 4 issue' };
  /* A quarter or half confirmed before its rules were kept says the reason
     without a figure rather than an empty one. */
  var WHY_PLAIN = { 'Average under {min_average}': 'Average under the minimum', 'Under {months_b} months at B': 'Too few months at B',
    'Under {min_total}': 'Under the minimum total', 'Month under {min}': 'Month under the minimum' };
  function ruled(word, rules) {
    var miss = false;
    var out = String(word || '').replace(/\{(\w+)\}/g, function (m, k) {
      var v = rules && rules[k];
      if (v == null) { miss = true; return ''; }
      return String(Number(v));
    });
    return miss ? (WHY_PLAIN[word] || out.trim()) : out;
  }
  var RW_SAID = {
    'before-first': 'Quarters begin with Q3 2026.',
    'quarter-open': 'The quarter has not ended.',
    'period-open': 'The period has not ended.',
    'dept-scores-needed': 'Enter every department’s scores first.',
    'confirmed': 'Confirmed. Reopen it to change it.',
    'not-confirmed': 'Not confirmed.',
    'admin-only': 'Only an admin can do this. Please ask an admin.',

    'bad-amount': 'Enter each amount in ' + AGENCY.currency_sign + ', to the cent.',
    'bad-pct': 'Enter a rate above 0 and up to 100, to two decimals.',
    'bad-month': 'Choose a month from June 2026 to this month.',
    'bad-member': 'Choose a team member.',
    'bad-client': 'Choose a client.',
    'description-needed': 'Describe the deal.',
    'bad-department': 'Choose a department.',
    'own-department': 'Your own department’s scores must be entered by someone outside it. Please ask another manager.',
    'figures-needed': 'Enter the company figures first.'
  };
  /* The quarter waits on reviews, one a person a month (6 people over July
     to September are 18): never "months", which read as calendar months. */
  function reviewsWord(n) { return n + (n === 1 ? ' review' : ' reviews'); }
  function rwSaid(d) {
    if (d && d.error === 'pool-over') return 'The pool is at most ' + rm(d.max) + ', ' + Number(d.pct) + '% of profit.';
    if (d && d.error === 'pool-closed') return 'The bonus pool opens at ' + rm(d.at) + ' revenue.';
    if (d && d.error === 'trip-closed') return 'The trip opens at ' + rm(d.at) + ' revenue.';
    if (d && d.error === 'months-open') return reviewsWord(d.count) + ' in the ' + (d.scope === 'period' ? 'period' : 'quarter') + ' ' + (d.count === 1 ? 'is' : 'are') + ' not final. Finalise ' + (d.count === 1 ? 'it' : 'them') + ' first.';
    if (d && RW_SAID[d.error]) return RW_SAID[d.error];
    return said(d);
  }
  function addMonths(p, n) {
    var y = Number(p.slice(0, 4)), mo = Number(p.slice(5, 7)) - 1 + n;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    return y + '-' + String(mo + 1).padStart(2, '0') + '-01';
  }
  function quarterOf(p) {
    var mo = Number(String(p).slice(5, 7));
    return String(p).slice(0, 4) + '-' + String(Math.floor((mo - 1) / 3) * 3 + 1).padStart(2, '0') + '-01';
  }
  function thisMonth() { return ADspaceClock.today().slice(0, 7) + '-01'; }
  function qWord(q) { return 'Q' + Math.ceil(Number(q.slice(5, 7)) / 3) + ' ' + q.slice(0, 4); }
  function pWord(f) {
    var s = addMonths(f, 3);
    return f.slice(0, 4) === s.slice(0, 4)
      ? 'Q' + Math.ceil(Number(f.slice(5, 7)) / 3) + ' and Q' + Math.ceil(Number(s.slice(5, 7)) / 3) + ' ' + f.slice(0, 4)
      : qWord(f) + ' and ' + qWord(s);
  }
  /* The quarters offered: from Q3 2026 to the one running now, newest
     first, and the page opens on the newest that has ended. The bonus pool's
     periods are halves of the year (Q1 and Q2, Q3 and Q4), so two never
     share a quarter (perf_half, 2026-10-01). */
  function quarterList() {
    var out = [], q = FIRST_QUARTER, now = quarterOf(thisMonth());
    while (q <= now) { out.unshift(q); q = addMonths(q, 3); }
    return out;
  }
  function halfOf(p) { return String(p).slice(0, 4) + (Number(String(p).slice(5, 7)) >= 7 ? '-07-01' : '-01-01'); }
  function halfList() {
    var out = [], f = FIRST_QUARTER, now = halfOf(thisMonth());
    while (f <= now) { out.unshift(f); f = addMonths(f, 6); }
    return out;
  }
  function defaultQuarter() {
    var list = quarterList(), done = list.filter(function (q) { return addMonths(q, 3) <= thisMonth(); });
    return done[0] || list[0];
  }
  function defaultPeriod2() {
    var list = halfList(), done = list.filter(function (f) { return addMonths(f, 6) <= thisMonth(); });
    return done[0] || list[0];
  }
  st.pv = 'months'; st.q = defaultQuarter(); st.pf = defaultPeriod2();
  st.quarter = null; st.periodData = null; st.com = null; st.flex = null; st.cfind = '';

  function fillSelect(sel, list, cur, word) {
    if (list.indexOf(cur) < 0) list = [cur].concat(list);
    sel.innerHTML = list.map(function (k) { return '<option value="' + k + '">' + esc(word(k)) + '</option>'; }).join('');
    sel.value = cur;
  }
  function chip(text, tone) { return '<span class="chip' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>'; }
  function gradeWord(g) { var x = GRADES.filter(function (k) { return k[0] === g; })[0]; return x ? g + ' · ' + x[2] : ''; }
  function gradeCell(g) { return g ? chip(gradeWord(g), GRADE_TONE[g] || '') : '<span class="perf-dash">—</span>'; }
  function dash() { return '<span class="perf-dash">—</span>'; }
  function whoCell(p, sub) {
    return '<span class="rw-who"><b>' + esc(p.name || '') + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>';
  }
  function youRow(cls, p, cells, lead) {
    var el = document.createElement('div');
    el.className = 'crm-row rw-row ' + cls + ' is-own';
    el.innerHTML = (lead ? Array(lead + 1).join('<span class="rw-c">' + dash() + '</span>') : '') +
      whoCell(p, 'Your own rewards are in My records.') +
      Array(cells).join('x').split('x').map(function () { return '<span class="rw-c">' + dash() + '</span>'; }).join('') +
      '<span class="rw-sum"></span>';
    var cs = el.querySelectorAll('.rw-c'), last = cs[cs.length - 1];
    last.classList.add('rw-key');
    last.innerHTML = chip('You');
    return el;
  }
  /* A row's phone line carries its figures (`perf-fig`, hidden with the
     eye, js/admin.js), unless it reads words alone (`bare`). */
  function row(cls, cells, sum, bare) {
    var el = document.createElement('div');
    el.className = 'crm-row rw-row ' + cls;
    /* A line of parts wraps between its parts, never inside one. */
    el.innerHTML = cells.join('') + '<span class="rw-sum' + (bare ? '' : ' perf-fig') + '">' + esc((sum || []).filter(Boolean).map(function (x) { return String(x).replace(/ /g, '\u00a0'); }).join(' · ')) + '</span>';
    return el;
  }
  function cell(html, key) { return '<span class="rw-c' + (key ? ' rw-key' : '') + '">' + html + '</span>'; }
  /* A cell holding a figure, a grade or a reward: hidden with the eye. */
  function figCell(html, key) { return '<span class="rw-c perf-fig' + (key ? ' rw-key' : '') + '">' + html + '</span>'; }
  function money0(n) { return Number(n) > 0 ? esc(rm(n)) : dash(); }

  /* The history of a quarter, a period or the commissions. */
  var RW_EVENT = { dept_scored: 'Department scores saved', quarter_confirmed: 'Confirmed', quarter_reopened: 'Reopened',
    company_set: 'Company figures saved', period_confirmed: 'Confirmed', period_reopened: 'Reopened',
    commission_added: 'Commission added', commission_edited: 'Commission edited', commission_removed: 'Commission removed', commission_restored: 'Commission restored' };
  function eventWord(e) {
    var d = e.detail || {}, w = RW_EVENT[e.kind] || e.kind;
    if (e.kind === 'dept_scored') {
      var crit = critOf(d.department);
      /* A critical issue is named only when it changes: ticked, or cleared
         after it was ticked. */
      var parts = (d.changed || []).filter(function (c) { return c.key !== 'critical' || !!c.to !== !!c.from; }).map(function (c) {
        if (c.key === 'critical') return c.to ? 'Critical issue ticked' : 'Critical issue unticked';
        var i = Number(String(c.key).slice(1)) - 1;
        return moved((crit[i] || [c.key])[0], c.from, c.to, num);
      });
      var first = (d.changed || []).every(function (c) { return c.key === 'critical' || c.from == null; });
      return (deptWord(d.department) || 'Department') + ' scores ' + (first ? 'entered' : 'changed') + (parts.length ? ': ' + parts.join(', ') : '');
    }
    if (e.kind === 'company_set') {
      var NAME = { revenue: 'Revenue', profit: 'Profit', pool: 'Bonus pool', trip_budget: 'Trip budget' };
      return w + ': ' + (d.changed || []).map(function (c) {
        return c.key === 'pool' || c.key === 'trip_budget' ? moved(NAME[c.key], c.from, c.to, rm) : NAME[c.key];
      }).join(', ');
    }
    return w;
  }
  function historySection(route, events) {
    if (!events || !events.length) return null;
    var G = window.ADspaceGroup;
    return G.section({
      route: route, key: 'history', name: 'History', count: events.length,
      shut: G.shut(route, 'history', true),
      table: function () {
        var t = document.createElement('div');
        t.className = 'crm-table softpanel rw-history';
        window.ADspaceRecords.paint(t, events.map(function (e) {
          var w = eventWord(e), cut = w.indexOf(': ');
          return { at: e.at, who: e.by || '', what: cut < 0 ? w : w.slice(0, cut), detail: cut < 0 ? '' : w.slice(cut + 2), sticky: true };
        }));
        return t;
      }
    });
  }

  // The views -------------------------------------------------------------------------
  var PANE = { months: 'perfMonths', quarters: 'perfQuarters', company: 'perfCompany', commission: 'perfCommission' };
  function setPv(v, quiet) {
    if (!PANE[v]) v = 'months';
    st.pv = v;
    Array.prototype.forEach.call(document.querySelectorAll('#perfViews .acttab'), function (b) {
      var on = b.getAttribute('data-pv') === v;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    Object.keys(PANE).forEach(function (k) { $(PANE[k]).hidden = k !== v; });
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
    if (!quiet && bridge.setUrl) bridge.setUrl();
  }
  $('perfViews').addEventListener('click', function (e) {
    var b = e.target.closest('.acttab');
    if (!b || b.getAttribute('data-pv') === st.pv) return;
    setPv(b.getAttribute('data-pv'));
    loadView();
  });
  function opened() {
    padlock(true);
    $('perfLock').hidden = true;
    $('perfOpen').hidden = false;
  }
  function loadView() {
    setPv(st.pv, true);
    if (st.pv === 'quarters') loadQuarter();
    else if (st.pv === 'company') loadPeriod();
    else if (st.pv === 'commission') loadCommission();
    else loadMonth();
  }

  // Flexible hours, under the month -----------------------------------------------------
  function loadFlex() {
    var asked = st.period;
    call('perf_flex', { p_token: token, p_period: st.period }, function (d) {
      if (asked !== st.period) return;
      if (d.error === 'code-needed' || d.error === 'no-code') return;
      st.flex = d;
      paintMonth();
    });
  }
  function flexSection() {
    var f = st.flex, G = window.ADspaceGroup;
    if (!f) return null;
    if (f.error) {
      var fail = document.createElement('div');
      UI.failLine(fail, 'Flexible hours', said(f), loadFlex);
      return fail;
    }
    var marks = !f.members ? '' : f.decided
      ? chip(f.unlocked ? 'Unlocked' : 'Not unlocked', f.unlocked ? 'is-ok' : 'is-off')
      : chip((f.members - f.finals) + ' not final', 'is-warn');
    return G.section({
      route: 'team-perf', key: 'flex', name: 'Flexible hours in ' + f.next_month, count: f.members, marks: marks,
      shut: G.shut('team-perf', 'flex', true),
      table: function () {
        var t = G.table('rw-row rwf-row', ['Person', 'Score', 'Grade', 'Flexible hours']);
        if (!f.people.length) { var e = document.createElement('div'); e.className = 'emptyline'; e.innerHTML = '<b>No colleagues.</b>'; t.appendChild(e); return t; }
        G.more(t, f.people, 30, '', function (p) {
          if (p.own) return youRow('rwf-row', p, 3);
          var has = p.final != null;
          var el = row('rwf-row', [
            whoCell(p, p.breach ? 'Level 3 or 4 issue' : ''),
            figCell(has ? esc(num(p.final)) : dash()),
            figCell(gradeCell(p.grade)),
            figCell(has ? chip(p.eligible ? 'Eligible' : 'Not eligible', p.eligible ? 'is-ok' : 'is-off') : dash(), true)
          ], [has ? num(p.final) : 'Not final', p.grade ? gradeWord(p.grade) : '']);
          return el;
        });
        return t;
      }
    });
  }

  // The quarter --------------------------------------------------------------------------
  function loadQuarter() {
    opened();
    fillSelect($('perfQuarter'), quarterList(), st.q, qWord);
    if (!st.quarter || st.quarter.quarter !== st.q) UI.skeleton($('rwQList'), 4);
    var asked = st.q;
    call('perf_quarter', { p_token: token, p_quarter: st.q }, function (d) {
      if (asked !== st.q) return;
      if (d.error) {
        if (d.error === 'code-needed' || d.error === 'no-code') return;
        UI.failLine($('rwQList'), 'The quarter', rwSaid(d), loadQuarter);
        return;
      }
      st.quarter = d;
      paintQuarter();
    });
  }
  $('perfQuarter').addEventListener('change', function () {
    if (this.value === st.q) return;
    st.q = this.value; st.quarter = null; msg('rwQMsg', '');
    loadQuarter();
    if (bridge.setUrl) bridge.setUrl();
  });
  function confirmedChip(d) {
    return d.confirmed ? chip('Confirmed', 'is-ok') : d.ended ? chip('Not confirmed', 'is-warn') : chip('Running', 'is-warn');
  }
  function paintQuarter() {
    var d = st.quarter, box = $('rwQList'), G = window.ADspaceGroup;
    if (!d || st.pv !== 'quarters') return;
    var ppl = d.people || [], ind = d.individual || {}, dp = d.department_prize || {};
    $('rwQCount').textContent = ppl.length + (ppl.length === 1 ? ' person' : ' people');
    /* Confirm is drawn only once it can be pressed: the quarter ended and
       every month in it final (the chip names what is still open). */
    $('rwQConfirm').hidden = !(may('team.performance', 'work') && !d.confirmed && d.ended && !(Number(d.open_months) > 0));
    $('rwQReopen').hidden = !(may('team.performance', 'manage') && d.confirmed);
    box.innerHTML = '';
    if (d.confirmed) {
      var line = document.createElement('p');
      line.className = 'routenote rw-note';
      line.textContent = 'Confirmed ' + timeWord(d.confirmed_at) + (d.confirmed_by ? ' by ' + d.confirmed_by : '') + '.';
      box.appendChild(line);
    }
    /* The quarter is ranked live from the months released (2026-10-05):
       until every month is final, whoever is ahead reads Leading. */
    var live = !d.confirmed && d.provisional;
    var won = ind.winners
      ? (live ? 'Leading · ' : '') + (ind.winners === 1 ? rm(ind.each) : ind.winners + ' ways · ' + rm(ind.each) + ' each') +
        (Number(ind.remainder) > 0 ? ' · ' + rm(ind.remainder) + ' left' : '')
      : 'No payout · ' + ruled(NOPAY[ind.reason], d.rules);
    /* What still stands between the quarter and its confirmation: months
       not final refuse it; months nobody entered are asked about. */
    var waits = d.confirmed ? '' :
      (Number(d.open_months) > 0 ? chip(reviewsWord(Number(d.open_months)) + ' not final', 'is-warn') : '') +
      (d.ended && Number(d.missing_months) > 0 ? chip(reviewsWord(Number(d.missing_months)) + ' not started', 'is-warn') : '');
    /* Best to worst by average, with the individual prize. A rank is
       shared by equal averages. The department prize is the department's,
       its team leader deciding the split (the user, 2026-10-01). */
    box.appendChild(G.section({
      route: 'team-rw', key: 'individual', name: 'Ranking and rewards', count: ppl.length,
      marks: confirmedChip(d) + waits + chip('Individual prize · ' + won, 'perf-fig'),
      shut: false,
      table: function () {
        var t = G.table('rw-row rwq-row', ['Rank', 'Person', 'Average', 'Grade', 'Eligibility', 'Prize']);
        if (!ppl.length) { UI.emptyLine(t, 'Nobody on the review list.'); return t; }
        G.more(t, ppl, 30, '', function (p) {
          if (p.own) return youRow('rwq-row', p, 4, 1);
          var elig = p.eligible ? 'Eligible' : ruled(WHY[(p.reasons || [])[0]], d.rules) || 'Not eligible';
          var months = Number(p.months || 0), open = Number(p.open || 0);
          var finals = p.finals == null ? months : Number(p.finals);
          /* The months sit under the average they make, and only when the
             quarter is not whole for them; the name keeps its department. */
          var sub = deptWord(p.department) || '';
          var short = p.average != null ? [months < 3 ? months + ' of 3' : '', finals < months ? (finals ? finals + ' final' : 'Not final') : '']
            .filter(Boolean).join(' · ') : '';
          return row('rwq-row', [
            figCell(p.rank == null ? dash() : esc(String(p.rank))),
            whoCell(p, sub),
            figCell(p.average == null ? dash() : esc(num(p.average)) + (short ? '<small class="rw-why">' + esc(short) + '</small>' : '')),
            figCell(gradeCell(p.grade)),
            figCell(esc(elig)),
            figCell(money0(p.prize) + (live && Number(p.prize) > 0 ? '<small class="rw-why">Leading</small>' : ''), true)
          ], [p.rank == null ? '' : 'Rank ' + p.rank, p.average == null ? '' : num(p.average) + (months < 3 ? ' over ' + months + ' of 3 months' : '') +
              (finals < months ? ', ' + (finals ? finals + ' final' : 'not final') : ''),
              open ? open + ' not final' : '', p.grade ? gradeWord(p.grade) : '', elig]);
        });
        return t;
      }
    }));
    var dwon = (d.departments || []).filter(function (x) { return x.won; });
    var dmark = dwon.length
      ? dwon.map(function (x) { return x.name || deptWord(x.department); }).join(' and ') + ' won · ' + rm(dwon[0].share) + (dwon.length > 1 ? ' each' : '')
      : 'No payout · ' + ruled(NOPAY[dp.reason], d.rules);
    /* Department scores are an admin's (2026-10-18, review item 6). */
    var edit = may('team.performance', 'work') && may('team.perfadmin', 'work') && !d.confirmed;
    box.appendChild(G.section({
      route: 'team-rw', key: 'department', name: 'Department prize', count: (d.departments || []).length,
      marks: chip(dmark, 'perf-fig'), shut: false,
      table: function () {
        var t = G.table('rw-row rwd-row', ['Department', 'Total', 'Grade', 'Critical issue', 'Prize']);
        (d.departments || []).forEach(function (x) {
          var sub = x.entered ? (x.won ? 'Won' : '') : 'Not entered';
          var name = edit
            ? '<button class="rw-who rw-open" type="button" data-dept="' + x.department + '"><b>' + esc(x.name || deptWord(x.department)) + '</b><small>' + esc(sub) + '</small></button>'
            : whoCell({ name: x.name || deptWord(x.department) }, sub);
          var el = row('rwd-row', [
            name,
            figCell(x.entered ? esc(num(x.total)) : dash()),
            figCell(gradeCell(x.grade)),
            cell(x.entered ? esc(x.critical ? 'Yes' : 'No') : dash()),
            figCell(money0(x.share), true)
          ], [x.entered ? num(x.total) + ' of 100' : '', x.grade ? gradeWord(x.grade) : '', x.critical ? 'Critical issue' : '']);
          var ob = el.querySelector('.rw-open');
          if (ob) ob.addEventListener('click', function () { openDept(x.department, ob); });
          t.appendChild(el);
        });
        return t;
      }
    }));
    var h = historySection('team-rw-q', d.events);
    if (h) box.appendChild(h);
  }
  $('rwQConfirm').addEventListener('click', function () {
    var b = this, d0 = st.quarter || {}, missing = Number(d0.missing_months) || 0;
    var go = function () {
      b.disabled = true;
      call('perf_quarter_confirm', { p_token: token, p_quarter: st.q }, function (d) {
        b.disabled = false;
        if (d.error) { msg('rwQMsg', rwSaid(d), 'err'); return; }
        st.quarter = d; paintQuarter(); msg('rwQMsg', 'Confirmed. The team has been told.', 'ok');
      });
    };
    /* A month nobody entered is left out of that person's average; the
       confirmation names it before the outcome is kept. */
    if (!missing) { go(); return; }
    window.ADspaceConfirm.ask({
      title: 'Confirm ' + (d0.word || qWord(st.q)),
      body: reviewsWord(missing) + ' for people on the review list ' + (missing === 1 ? 'was' : 'were') + ' never started and ' + (missing === 1 ? 'is' : 'are') + ' left out of the averages.',
      go: 'Confirm quarter'
    }, go);
  });
  /* The way back never asks. */
  $('rwQReopen').addEventListener('click', function () {
    var b = this; b.disabled = true;
    call('perf_quarter_reopen', { p_token: token, p_quarter: st.q }, function (d) {
      b.disabled = false;
      if (d.error) { msg('rwQMsg', rwSaid(d), 'err'); return; }
      st.quarter = d; paintQuarter(); msg('rwQMsg', 'Reopened.', 'ok');
    });
  });

  // The department sheet -----------------------------------------------------------------
  function deptFields(dep, vals) {
    $('rwDFields').innerHTML = '<div class="row fgrid">' + critOf(dep).map(function (c, i) {
      var v = vals ? vals[i] : null;
      return '<div' + (i === 4 ? ' class="span-all"' : '') + '><label class="field-label is-req" for="rwDC' + i + '">' + esc(c[0]) + ', out of ' + c[1] + '</label>' +
        '<input class="input rw-crit" id="rwDC' + i + '" type="number" inputmode="decimal" min="0" max="' + c[1] + '" step="0.1" aria-required="true" value="' + (v == null ? '' : esc(v)) + '"></div>';
    }).join('') + '</div>';
    deptTotal();
  }
  function deptTotal() {
    var dep = $('rwDDept').value, sum = 0, all = true;
    critOf(dep).forEach(function (c, i) { var v = $('rwDC' + i).value; if (v === '') all = false; else sum += Number(v); });
    sum = Math.round(sum * 10) / 10;
    /* Graded by the quarter's own bands (`rules.grades`, 2026-10-05). */
    var b = (st.quarter && st.quarter.rules && st.quarter.rules.grades) || null;
    var g = b ? (sum >= b.A ? 'A' : sum >= b.B ? 'B' : sum >= b.C ? 'C' : sum >= b.D ? 'D' : 'E') : '';
    $('rwDTotal').textContent = all ? 'Total ' + num(sum) + ' of 100' + (g ? ' · ' + gradeWord(g) : '') : 'Total ' + num(sum) + ' of 100 so far';
  }
  function deptOf(dep) { return ((st.quarter && st.quarter.departments) || []).filter(function (x) { return x.department === dep; })[0] || {}; }
  function openDept(dep, opener) {
    var x = deptOf(dep), sel = $('rwDDept');
    /* The departments in this quarter's prize, a segment while four or fewer. */
    var opts = ((st.quarter && st.quarter.departments) || []).map(function (k) { return [k.department, k.name || deptWord(k.department)]; });
    var want = opts.map(function (o) { return o[0] + '|' + o[1]; }).join('\n');
    if (Array.prototype.map.call(sel.options, function (o) { return o.value + '|' + o.text; }).join('\n') !== want) {
      sel.innerHTML = '';
      opts.forEach(function (o) { sel.add(new Option(o[1], o[0])); });
    }
    if (window.ADspaceForm && window.ADspaceForm.segFit) window.ADspaceForm.segFit(sel);
    sel.value = dep;
    if (window.ADspaceForm && window.ADspaceForm.thumb) $('rwDDept').dispatchEvent(new Event('change'));
    deptFields(dep, x.criteria);
    $('rwDCrit').checked = Boolean(x.critical);
    $('rwDTitle').textContent = 'Department scores · ' + qWord(st.q);
    msg('rwDMsg', '');
    window.ADspaceSheet.show($('rwDeptSheet'), { opener: opener });
  }
  $('rwDDept').addEventListener('change', function () {
    var x = deptOf(this.value);
    deptFields(this.value, x.criteria);
    $('rwDCrit').checked = Boolean(x.critical);
  });
  $('rwDFields').addEventListener('input', deptTotal);
  $('rwDClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwDCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwDSave').addEventListener('click', function () {
    var dep = $('rwDDept').value, vals = [], bad = null;
    critOf(dep).forEach(function (c, i) {
      var el = $('rwDC' + i), v = el.value;
      if (v === '' || isNaN(Number(v)) || Number(v) < 0 || Number(v) > c[1]) { bad = bad || el; return; }
      vals.push(Number(v));
    });
    if (bad) { msg('rwDMsg', 'Enter each criterion from 0 to its maximum.', 'err'); bad.focus(); return; }
    var b = this; b.disabled = true;
    call('perf_dept_save', { p_token: token, p_quarter: st.q, p_department: dep,
                             p_payload: { criteria: vals, critical: $('rwDCrit').checked } }, function (d) {
      b.disabled = false;
      if (d.error) {
        msg('rwDMsg', rwSaid(d), 'err');
        if (d.error === 'bad-score' && d.index && $('rwDC' + (d.index - 1))) $('rwDC' + (d.index - 1)).focus();
        return;
      }
      st.quarter = d;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      paintQuarter();
      msg('rwQMsg', 'Saved.', 'ok');
    });
  });

  // The bonus pool and the trip ------------------------------------------------------------
  function loadPeriod() {
    opened();
    fillSelect($('perfPeriod'), halfList(), st.pf, pWord);
    if (!st.periodData || st.periodData.period !== st.pf) UI.skeleton($('rwPList'), 4);
    var asked = st.pf;
    call('perf_period', { p_token: token, p_from: st.pf }, function (d) {
      if (asked !== st.pf) return;
      if (d.error) {
        if (d.error === 'code-needed' || d.error === 'no-code') return;
        UI.failLine($('rwPList'), 'The period', rwSaid(d), loadPeriod);
        return;
      }
      st.periodData = d;
      paintPeriod();
    });
  }
  $('perfPeriod').addEventListener('change', function () {
    if (this.value === st.pf) return;
    st.pf = this.value; st.periodData = null; msg('rwPMsg', '');
    loadPeriod();
    if (bridge.setUrl) bridge.setUrl();
  });
  function paintPeriod() {
    var d = st.periodData, box = $('rwPList'), G = window.ADspaceGroup;
    if (!d || st.pv !== 'company') return;
    var ppl = d.people || [], bo = d.bonus || {}, tr = d.trip || {}, co = d.company;
    $('rwPCount').textContent = ppl.length + (ppl.length === 1 ? ' person' : ' people');
    /* As a quarter's: drawn only once every review in the six months is
       final, the chip naming what is still open. */
    $('rwPConfirm').hidden = !(may('team.performance', 'work') && !d.confirmed && d.ended && d.figures && !(Number(d.open_months) > 0));
    $('rwPReopen').hidden = !(may('team.performance', 'manage') && d.confirmed);
    box.innerHTML = '';
    if (d.confirmed) {
      var line = document.createElement('p');
      line.className = 'routenote rw-note';
      line.textContent = 'Confirmed ' + timeWord(d.confirmed_at) + (d.confirmed_by ? ' by ' + d.confirmed_by : '') + '.';
      box.appendChild(line);
    }
    /* The figures: revenue and profit for an admin, and for everybody who
       reads the period the two amounts, what they pay out and what the
       rounding leaves. One block, never folded: it is what the table under
       it divides. */
    var fig = document.createElement('section');
    fig.className = 'crm-group rw-figs';
    /* The reviews that still hold Confirm, by name and month (a left
       colleague's draft never does, 2026-10-18); the count where the
       database answers no list. */
    var open = (d.open_reviews || []).map(function (x) { return x.name + ' ' + ADspaceClock.month(String(x.period).slice(0, 7)); });
    /* The chip counts them; the names go on a line of their own under the
       head, which wraps (a chip holding the names ran 39px past a phone). */
    var openNames = open.length ? 'Not final: ' + (open.length > 3 ? open.slice(0, 3).join(', ') + ' and ' + (open.length - 3) + ' more' : open.join(', ')) : '';
    var openNow = !d.confirmed && Number(d.open_months) > 0;
    fig.innerHTML = '<div class="crm-group-head"><h3>Company figures</h3>' + confirmedChip(d) +
      (openNow ? chip(reviewsWord(Number(d.open_months)) + ' not final', 'is-warn') : '') + '</div>' +
      (openNow && openNames ? '<p class="msg warn rw-open">' + esc(openNames) + '</p>' : '');
    var t = document.createElement('div');
    t.className = 'crm-table softpanel rw-facts';
    var outcome = function (x, amount, open) {
      if (!open) return 'Not open';
      if (x.reason) return rm(amount) + ' · No payout, ' + ruled(NOPAY[x.reason], d.rules).toLowerCase();
      return rm(amount) + (Number(x.remainder) > 0 ? ' · ' + rm(x.remainder) + ' left' : '');
    };
    if (!d.figures) {
      UI.emptyLine(t, 'No figures.', d.admin && !d.confirmed ? 'Enter figures' : '', function () { openFigures(); });
    } else {
      var facts = co ? [['Revenue', rm(co.revenue)], ['Profit', rm(co.profit)], ['Bonus pool ceiling', rm(co.max_pool)]] : [];
      facts.push(['Bonus pool', outcome(bo, bo.pool, bo.open)]);
      facts.push(['Trip budget', outcome(tr, tr.budget, tr.open)]);
      t.innerHTML = '<dl class="facts rw-dl">' + facts.map(function (f) {
        return '<div><dt>' + esc(f[0]) + '</dt><dd class="perf-fig">' + esc(f[1]) + '</dd></div>';
      }).join('') + '</dl>' +
        (d.admin && !d.confirmed ? '<div class="rw-facts-acts"><button class="btn btn-sm" id="rwFEdit" type="button">' + PEN_MARK + 'Edit</button></div>' : '');
      var eb = t.querySelector('#rwFEdit');
      if (eb) eb.addEventListener('click', function () { openFigures(eb); });
    }
    fig.appendChild(t);
    box.appendChild(fig);
    box.appendChild(G.section({
      route: 'team-rw', key: 'units', name: 'Bonus pool and trip', count: ppl.length,
      shut: false,
      table: function () {
        var t = G.table('rw-row rwp-row', ['Person', 'Months at B', 'Average', 'Grade', 'Shares', 'Bonus', 'Trip']);
        if (!ppl.length) { UI.emptyLine(t, 'Nobody on the review list.'); return t; }
        G.more(t, ppl, 30, '', function (p) {
          if (p.own) return youRow('rwp-row', p, 6);
          var elig = p.eligible ? '' : ruled(WHY[(p.reasons || [])[0]], d.rules) || 'Not eligible';
          return row('rwp-row', [
            whoCell(p, elig),
            figCell(esc(String(p.months_b || 0)) + '<small> of ' + esc(String(p.months || 0)) + '</small>'),
            figCell(p.average == null ? dash() : esc(num(p.average))),
            figCell(gradeCell(p.grade)),
            figCell(p.units ? esc(num(p.units)) : dash()),
            figCell(money0(p.bonus), true),
            figCell(money0(p.trip))
          ], [p.average == null ? '' : num(p.average), p.grade ? gradeWord(p.grade) : '', p.units ? num(p.units) + (Number(p.units) === 1 ? ' share' : ' shares') : '', Number(p.trip) > 0 ? 'Trip ' + rm(p.trip) : '']);
        });
        return t;
      }
    }));
    var h = historySection('team-rw-p', d.events);
    if (h) box.appendChild(h);
  }
  $('rwPConfirm').addEventListener('click', function () {
    var b = this; b.disabled = true;
    call('perf_period_confirm', { p_token: token, p_from: st.pf }, function (d) {
      b.disabled = false;
      if (d.error) { msg('rwPMsg', rwSaid(d), 'err'); return; }
      st.periodData = d; paintPeriod(); msg('rwPMsg', 'Confirmed. The team has been told.', 'ok');
    });
  });
  $('rwPReopen').addEventListener('click', function () {
    var b = this; b.disabled = true;
    call('perf_period_reopen', { p_token: token, p_from: st.pf }, function (d) {
      b.disabled = false;
      if (d.error) { msg('rwPMsg', rwSaid(d), 'err'); return; }
      st.periodData = d; paintPeriod(); msg('rwPMsg', 'Reopened.', 'ok');
    });
  });

  /* ---- Reward settings (2026-10-05) --------------------------------------
     Every figure the rewards are worked out with, each from a quarter on;
     a quarter or half already confirmed keeps its own. An admin changes
     them; the rest of management reads them. Only the fields changed are
     sent, so a value set for a later quarter is never put back by one left
     as it was. */
  /* One sheet for every Performance figure, opened from the gear beside the
     padlock (the user, 2026-10-07), in four parts that match the views:
     each label states the rule in the team's words, a score out of 100. A
     field is [key, label, kind, the name the change log gives it]. */
  var RW_VIEWS = [['months', 'Months'], ['quarters', 'Quarters'], ['company', 'Bonus and trip'], ['commission', 'Commission']];
  var RW_SET = [
    ['Score needed for each grade (out of 100)', [['grade_a', 'A · Distinction', 'score', 'Grade A from'],
      ['grade_b', 'B · Strong', 'score', 'Grade B from'], ['grade_c', 'C · Baseline', 'score', 'Grade C from'],
      ['grade_d', 'D · Needs support', 'score', 'Grade D from']], 'fgrid', 'months'],
    ['Points taken off for an issue', [['ded_l1', 'Level 1', 'points', 'Points off, level 1'], ['ded_l2', 'Level 2', 'points', 'Points off, level 2'],
      ['ded_l3', 'Level 3', 'points', 'Points off, level 3'], ['ded_l4', 'Level 4', 'points', 'Points off, level 4']], 'fgrid', 'months'],
    ['Extra points off, and the limit', [['ded_repeat', 'Repeated in the quarter', 'points', 'Extra points off, repeated'],
      ['ded_late', 'Reported late', 'points', 'Extra points off, reported late'],
      ['ded_cap', 'Most taken off per month', 'points', 'Most points off per month']], 'fgrid-3', 'months'],
    /* An issue on a VIC client's work (2026-10-15): its points times this. */
    ['VIC clients', [['ded_vic', 'Multiplier for an issue on a VIC client\'s work', 'times', 'VIC client multiplier']], '', 'months'],
    /* Recognitions (2026-11-22): what a confirmed one adds, the month's
       limit for each person, and whether management confirms each. */
    ['Recognition (0 turns this off)', [['rec_points', 'Points per recognition', 'points', 'Points per recognition'],
      ['rec_cap', 'Most points per person per month', 'points', 'Most recognition points per month'],
      ['rec_confirm', 'Management confirmation', 'onoff', 'Management confirmation']], 'fgrid-3', 'months'],
    ['Queries', [['dispute_days', 'Days to raise a query after the month is shared', 'days', 'Days to raise a query']], '', 'months'],
    /* The target behind each rate's suggested score (2026-12-07). */
    ['Rate targets (%)', [['target_posting', 'On-time posting', 'target', 'On-time posting target'],
      ['target_timeline', 'Timeline adherence', 'target', 'Timeline adherence target'],
      ['target_satisfaction', 'Client satisfaction', 'target', 'Client satisfaction target'],
      ['target_pacing', 'Budget pacing variance', 'target', 'Budget pacing variance target'],
      ['target_sla', 'Response within SLA', 'target', 'Response within SLA target']], 'fgrid-3', 'months'],
    /* How long a review or a revision may take before it counts as late in
       Response within SLA (2026-12-09). */
    ['Response limits (hours)', [['sla_internal_review_hours', 'Internal review', 'hours', 'Internal review limit'],
      ['sla_revision_hours', 'Revision', 'hours', 'Revision limit']], 'fgrid', 'months'],
    ['Reminders (0 turns this off)', [['remind_before_days', 'Days before a health check-in closes', 'remind', 'Health check-in reminder, days before it closes'],
      ['remind_again_days', 'Days after the 1st of the month to remind again', 'remind', 'Second self-rating reminder, days after the 1st of the month']], 'fgrid', 'months'],
    ['Quarterly prizes', [['prize_individual', 'Top scorer of the quarter (' + AGENCY.currency_sign + ')', 'money', 'Top scorer prize'],
      ['prize_department', 'Top department (' + AGENCY.currency_sign + ')', 'money', 'Top department prize'],
      ['prize_department_min_total', 'Department score needed to win (out of 100)', 'score', 'Department score needed']], 'fgrid', 'quarters'],
    ['Flexible hours next month', [['flex_member_min', 'Score each person needs (out of 100)', 'score', 'Flexible hours, score needed'],
      ['flex_team_share', 'Share of the team that must reach it (%)', 'pct', 'Flexible hours, share of the team']], 'fgrid', 'quarters'],
    ['Bonus pool and company trip, each half year', [['bonus_pool_revenue', 'Bonus opens at revenue of (' + AGENCY.currency_sign + ')', 'money', 'Bonus opens at revenue'],
      ['trip_revenue', 'Trip opens at revenue of (' + AGENCY.currency_sign + ')', 'money', 'Trip opens at revenue'],
      ['bonus_pool_profit_pct', 'Bonus pool at most (% of profit)', 'pct', 'Bonus pool at most'],
      ['bonus_months_b', 'Months at B or better to qualify (of 6)', 'count', 'Months at B or better to qualify']], 'fgrid', 'company'],
    ['Shares of the pool by average grade', [['units_a', 'A', 'units', 'Shares for an A'], ['units_b', 'B', 'units', 'Shares for a B'],
      ['units_c', 'C', 'units', 'Shares for a C']], 'fgrid-3', 'company'],
    ['Commission', [['commission_min', 'Paid when the month scores at least (out of 100)', 'score', 'Commission, month score needed']], '', 'commission']
  ];
  var RW_LABEL = {}, RW_VIEW_OF = {};
  RW_SET.forEach(function (g) { g[1].forEach(function (f) { RW_LABEL[f[0]] = f; RW_VIEW_OF[f[0]] = g[3]; }); });
  function setName(key) { var f = RW_LABEL[key]; return f ? f[3] || f[1] : key; }
  var rwSet = { data: null, from: null, view: 'months' };
  function setValue(key, kind, v) {
    if (v == null) return '—';
    if (kind === 'money') return rm(v);
    if (kind === 'pct' || kind === 'target') return Number(v) + '%';
    if (kind === 'days') return Number(v) + (Number(v) === 1 ? ' day' : ' days');
    if (kind === 'hours') return Number(v) + (Number(v) === 1 ? ' hour' : ' hours');
    if (kind === 'remind') return Number(v) === 0 ? 'None' : Number(v) + (Number(v) === 1 ? ' day' : ' days');
    if (kind === 'points') return Number(v) + (Number(v) === 1 ? ' point' : ' points');
    if (kind === 'times') return '×' + Number(v);
    if (kind === 'onoff') return Number(v) ? 'On' : 'Off';
    return String(Number(v));
  }
  /* A label read back without its unit, which the value then carries. */
  function bare(label) { return String(label).replace(new RegExp(' \\((' + MONEY.signRe() + '|%|out of 100|of 6|% of profit|hours)\\)$'), ''); }
  function setAt(key, from) {
    var rows = ((rwSet.data && rwSet.data.settings) || []).filter(function (r) { return r.key === key; });
    var on = rows.filter(function (r) { return r.from <= from; });
    var r = on.length ? on[on.length - 1] : rows[0];
    return r ? Number(r.value) : null;
  }
  function setQuarters() {
    var d = rwSet.data || {}, c = d.confirmed || {};
    var first = FIRST_QUARTER;
    if (c.quarter && addMonths(c.quarter, 3) > first) first = addMonths(c.quarter, 3);
    if (c.period && addMonths(c.period, 6) > first) first = addMonths(c.period, 6);
    var now = ADspaceClock.today(), cur = now.slice(0, 4) + '-' + String(Math.floor((Number(now.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0') + '-01';
    var last = addMonths(cur > first ? cur : first, 12), out = [];
    for (var q = first; q <= last; q = addMonths(q, 3)) out.push(q);
    return out;
  }
  function paintSettings() {
    var d = rwSet.data || {}, admin = !!d.admin, from = rwSet.from;
    var box = $('rwSFields');
    box.innerHTML = RW_SET.map(function (g) {
      return '<section class="fsec" data-view="' + g[3] + '"' + (g[3] === rwSet.view ? '' : ' hidden') + '><h4 class="fsec-h">' + esc(g[0]) + '</h4>' + (admin
        ? '<div class="row' + (g[1].length > 1 ? ' ' + (g[2] || 'fgrid') : '') + '">' + g[1].map(function (f) {
            var v = setAt(f[0], from);
            if (f[2] === 'onoff') {
              return '<div><label class="field-label" for="rwS_' + f[0] + '">' + esc(f[1]) + '</label>' +
                '<select class="select" id="rwS_' + f[0] + '" data-key="' + f[0] + '" data-was="' + (v == null ? '' : v) + '">' +
                '<option value="1"' + (Number(v) ? ' selected' : '') + '>On</option><option value="0"' + (Number(v) ? '' : ' selected') + '>Off</option></select></div>';
            }
            return '<div><label class="field-label" for="rwS_' + f[0] + '">' + esc(f[1]) + '</label>' +
              '<input class="input" id="rwS_' + f[0] + '" data-key="' + f[0] + '" data-was="' + (v == null ? '' : v) + '" type="text" inputmode="decimal" autocomplete="off" value="' +
              (v == null ? '' : f[2] === 'money' ? Number(v).toLocaleString(window.ADspaceAgency.locale, { maximumFractionDigits: 2 }) : String(v)) + '"></div>';
          }).join('') + '</div>'
        : '<dl class="ovfacts">' + g[1].map(function (f) {
            return '<dt>' + esc(bare(f[1])) + '</dt><dd>' + esc(setValue(f[0], f[2], setAt(f[0], from))) + '</dd>';
          }).join('') + '</dl>') + '</section>';
    }).join('');
    $('rwSSave').hidden = !admin;
    var ev = d.events || [];
    $('rwSLog').hidden = !ev.length;
    $('rwSLog').querySelector('summary').textContent = 'Changes (' + ev.length + ')';
    window.ADspaceRecords.paint($('rwSLogList'), ev.map(function (e) {
      var x = e.detail || {};
      return { at: e.at, who: e.by || '', what: 'From ' + (x.word || ''), sticky: true,
        detail: (x.changed || []).map(function (c) {
          var f = RW_LABEL[c.key] || [c.key, c.key, ''];
          return setName(c.key) + ': ' + setValue(c.key, f[2], c.from) + ' → ' + setValue(c.key, f[2], c.to);
        }).join('; ') };
    }));
  }
  /* The part shown follows the view the gear was pressed on. */
  function showSetView(v) {
    rwSet.view = RW_VIEWS.some(function (x) { return x[0] === v; }) ? v : 'months';
    if ($('rwSView').value !== rwSet.view) { $('rwSView').value = rwSet.view; $('rwSView').dispatchEvent(new Event('change')); }
    Array.prototype.forEach.call($('rwSFields').querySelectorAll('section[data-view]'), function (sec) {
      sec.hidden = sec.getAttribute('data-view') !== rwSet.view;
    });
  }
  /* Settings' Performance group is its one door (2026-10-29, the user:
     every setting in one place): each row opens the sheet on its part,
     behind the master code; the gear beside the padlock is gone. */
  var CODE_GONE = { 'code-needed': 1, expired: 1 };
  function askCode(then) {
    window.ADspaceConfirm.ask({ title: 'Performance settings', body: 'Unlocks performance for 15 minutes.', go: 'Unlock', wait: true,
      field: { label: 'Master code', type: 'password', need: 'Enter the master code.' } }, function (v) {
      return new Promise(function (done) {
        call('perf_unlock', { p_code: v }, function (d) {
          if (d.error) { done(said(d)); return; }
          keepToken(d.token);
          done('');
          setTimeout(then, 0);
        });
      });
    });
  }
  function settingsFrom(view, opener) {
    token = token || readToken();
    if (!token) { askCode(function () { openSettings(opener, view); }); return; }
    openSettings(opener, view);
  }
  function openSettings(opener, view) {
    rwSet.view = view || st.pv || 'months';
    if ($('rwSView').value !== rwSet.view) $('rwSView').value = rwSet.view;
    msg('rwSMsg', '');
    $('rwSFields').innerHTML = '';
    UI.skeleton($('rwSFields'), 3);
    $('rwSSave').hidden = true;
    window.ADspaceSheet.show($('rwSetSheet'), { opener: opener });
    call('perf_settings_read', { p_token: token }, function (d) {
      /* The 15 minutes ran out: the code is asked again, never a dead end. */
      if (d.error && CODE_GONE[d.error]) { keepToken(null); window.ADspaceSheet.close(); askCode(function () { openSettings(opener, rwSet.view); }); return; }
      if (d.error) { UI.failLine($('rwSFields'), 'Performance settings', rwSaid(d), function () { openSettings(opener, rwSet.view); }); return; }
      rwSet.data = d;
      var qs = setQuarters();
      var want = st.q && qs.indexOf(st.q) > -1 ? st.q : qs[0];
      $('rwSFrom').innerHTML = qs.map(function (q) { return '<option value="' + q + '">' + esc(qWord(q)) + '</option>'; }).join('');
      $('rwSFrom').value = want;
      rwSet.from = want;
      paintSettings();
    });
  }
  $('rwSView').addEventListener('change', function () { if (this.value !== rwSet.view) showSetView(this.value); });
  $('rwSFrom').addEventListener('change', function () { rwSet.from = this.value; msg('rwSMsg', ''); paintSettings(); });
  $('rwSClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwSCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwSSave').addEventListener('click', function () {
    var vals = {}, bad = null;
    Array.prototype.forEach.call($('rwSFields').querySelectorAll('[data-key]'), function (el) {
      if (bad) return;
      var k = el.getAttribute('data-key'), kind = RW_LABEL[k][2];
      var raw = MONEY.unsign(String(el.value || '').replace(/[,\s]/g, '')).replace(/%$/, '');
      var v = /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
      if (isNaN(v) || (kind === 'count' && (v > 6 || v % 1)) || ((kind === 'score' || kind === 'pct' || kind === 'points') && v > 100) ||
          (kind === 'units' && v > 10) || (kind === 'days' && (v < 1 || v > 30 || v % 1)) ||
          (kind === 'remind' && (v > 14 || v % 1)) || (kind === 'times' && (v < 1 || v > 10)) || (kind === 'onoff' && v > 1) ||
          (kind === 'target' && (v < 1 || v > 100)) || (kind === 'hours' && (v < 1 || v > 720 || v % 1))) { bad = el; return; }
      if (String(v) !== String(Number(el.getAttribute('data-was')))) vals[k] = v;
    });
    if (bad) {
      var f = RW_LABEL[bad.getAttribute('data-key')];
      showSetView(RW_VIEW_OF[f[0]]);
      msg('rwSMsg', setName(f[0]) + ': enter ' + ({ money: 'an amount in ' + AGENCY.currency_sign + ', to the cent.', score: 'a score from 0 to 100.',
        pct: 'a percentage from 0 to 100.', target: 'a percentage from 1 to 100.', count: 'a whole number from 0 to 6.', units: 'a number from 0 to 10.',
        points: 'points from 0 to 100.', days: 'a whole number of days from 1 to 30.',
        remind: 'a whole number of days from 0 to 14.', hours: 'a whole number of hours from 1 to 720.' }[f[2]]), 'err');
      bad.focus(); return;
    }
    if (!Object.keys(vals).length) { msg('rwSMsg', 'No change.', 'ok'); return; }
    var b = this; b.disabled = true;
    call('perf_settings_set', { p_token: token, p_from: rwSet.from, p_values: vals }, function (d) {
      b.disabled = false;
      if (d.error) {
        msg('rwSMsg', d.error === 'confirmed' ? 'A quarter from ' + qWord(rwSet.from) + ' on is already confirmed. Reopen it, or choose a later quarter.'
          : d.error === 'bad-value' && RW_LABEL[d.key] ? setName(d.key) + ' is out of range. Enter a value within its range.'
          : d.error === 'bad-order' ? 'Set each grade above the next: A above B, B above C, C above D, and D above 0.' : rwSaid(d), 'err');
        return;
      }
      rwSet.data = d;
      paintSettings();
      window.ADspaceSheet.clean();
      msg('rwSMsg', 'Saved. From ' + qWord(rwSet.from) + ' on.', 'ok');
      st.quarter = null; st.periodData = null;
      /* Every view reads the figures again, the month's too (2026-12-07). */
      if (st.pv === 'quarters') loadQuarter(); else if (st.pv === 'company') loadPeriod();
      else if (st.pv === 'months') loadMonth();
    });
  });

  /* Amounts are typed as RM with or without separators, and read back to
     the cent; anything else is not a number. */
  function amountIn(el) {
    var v = MONEY.unsign(String(el.value || '').replace(/[,\s]/g, ''));
    if (v === '') return null;
    return /^-?\d+(\.\d{1,2})?$/.test(v) ? Number(v) : NaN;
  }
  function figuresMax() {
    var p = amountIn($('rwFPro'));
    var pct = st.periodData && st.periodData.rules && st.periodData.rules.pool_pct;
    $('rwFMax').textContent = p != null && !isNaN(p) && pct != null ? 'At most ' + rm(Math.max(0, Math.floor(p * Number(pct) + 1e-7) / 100)) : '';
  }
  function openFigures(opener) {
    var co = (st.periodData && st.periodData.company) || {};
    var put = function (id, v) { $(id).value = v == null ? '' : Number(v).toFixed(2); };
    put('rwFRev', co.revenue); put('rwFPro', co.profit); put('rwFPool', co.pool); put('rwFTrip', co.trip_budget);
    $('rwFTitle').textContent = 'Company figures · ' + pWord(st.pf);
    figuresMax();
    msg('rwFMsg', '');
    window.ADspaceSheet.show($('rwCoSheet'), { opener: opener });
  }
  $('rwFPro').addEventListener('input', figuresMax);
  $('rwFClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwFCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwFSave').addEventListener('click', function () {
    var ids = ['rwFRev', 'rwFPro', 'rwFPool', 'rwFTrip'], v = ids.map(function (id) { return amountIn($(id)); });
    var bad = ids.filter(function (id, i) { return (i < 2 && v[i] == null) || (v[i] != null && isNaN(v[i])); })[0];
    if (bad) { msg('rwFMsg', i18nNeed(bad), 'err'); $(bad).focus(); return; }
    var b = this; b.disabled = true;
    call('perf_company_set', { p_token: token, p_from: st.pf, p_payload: {
      revenue: v[0], profit: v[1], pool: v[2] || 0, trip_budget: v[3] || 0 } }, function (d) {
      b.disabled = false;
      if (d.error) {
        msg('rwFMsg', rwSaid(d), 'err');
        var at = { 'pool-over': 'rwFPool', 'pool-closed': 'rwFPool', 'trip-closed': 'rwFTrip' }[d.error];
        if (at) $(at).focus();
        return;
      }
      st.periodData = d;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      paintPeriod();
      msg('rwPMsg', 'Saved.', 'ok');
    });
  });
  function i18nNeed(id) {
    return { rwFRev: 'Enter the revenue in ' + AGENCY.currency_sign + '.', rwFPro: 'Enter the profit in ' + AGENCY.currency_sign + '.', rwFPool: 'Enter the bonus pool in ' + AGENCY.currency_sign + '.',
             rwFTrip: 'Enter the trip budget in ' + AGENCY.currency_sign + '.', rwMNet: 'Enter the net profit in ' + AGENCY.currency_sign + '.' }[id] || RW_SAID['bad-amount'];
  }

  // Growth commission ------------------------------------------------------------------------
  function loadCommission() {
    opened();
    if (!st.com) UI.skeleton($('rwCList'), 4);
    call('perf_commissions', { p_token: token }, function (d) {
      if (d.error) {
        if (d.error === 'code-needed' || d.error === 'no-code') return;
        UI.failLine($('rwCList'), 'Commission', rwSaid(d), loadCommission);
        return;
      }
      st.com = d;
      paintCommission();
    });
  }
  $('rwCFind').addEventListener('input', function () {
    var v = this.value.trim().toLowerCase();
    if (v === st.cfind) return;
    st.cfind = v; paintCommission();
  });
  function paintCommission() {
    var d = st.com, box = $('rwCList'), G = window.ADspaceGroup;
    if (!d || st.pv !== 'commission') return;
    var all = d.rows || [];
    var shown = all.filter(function (c) {
      return !st.cfind || [c.name, c.client, c.client_code, c.description].join(' ').toLowerCase().indexOf(st.cfind) > -1;
    });
    $('rwCCount').textContent = st.cfind ? shown.length + ' of ' + all.length : all.length + (all.length === 1 ? ' entry' : ' entries');
    $('rwCAdd').hidden = !may('team.performance', 'work');
    box.innerHTML = '';
    if (!all.length) {
      UI.emptyLine(box, 'No entries.', may('team.performance', 'work') ? 'Add entry' : '', function () { openCommission($('rwCAdd')); });
    } else if (!shown.length) {
      UI.emptyLine(box, 'No matches.', 'Clear search', function () { st.cfind = ''; $('rwCFind').value = ''; paintCommission(); });
    } else {
      var payable = shown.filter(function (c) { return c.state === 'payable'; }).reduce(function (a, c) { return a + Number(c.amount); }, 0);
      box.appendChild(G.section({
        route: 'team-rw', key: 'commission', name: 'Growth commission', count: shown.length,
        marks: chip('Payable ' + rm(Math.round(payable * 100) / 100), 'perf-fig'), shut: false,
        table: function () {
          var t = G.table('rw-row rwc-row', ['Deal', 'Month', 'Net profit', 'Rate', 'Commission', 'State', '']);
          G.more(t, shown, 30, '', comRow);
          return t;
        }
      }));
    }
    var h = historySection('team-rw-c', d.events);
    if (h) box.appendChild(h);
  }
  function comRow(c) {
    var s = COM_STATE[c.state] || COM_STATE.pending;
    var sub = [c.description, c.client_code ? c.client_code + ' · ' + c.client : c.client].filter(Boolean).join(' · ');
    var el = row('rwc-row has-act', [
      whoCell(c, sub),
      cell(esc(dateWord(c.month).replace(/^\d+ /, ''))),
      figCell(esc(rm(c.net_profit))),
      figCell(esc(num(c.pct)) + '%'),
      figCell(esc(rm(c.amount))),
      cell(chip(s[0], s[1]) + (c.reason ? '<small class="rw-why">' + esc(ruled(COM_WHY[c.reason], c)) + '</small>' : ''), true)
    ], [dateWord(c.month).replace(/^\d+ /, ''), rm(c.amount)]);
    if (may('team.performance', 'work')) {
      el.insertAdjacentHTML('beforeend', '<span class="team-act">' +
        '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' +
        window.ADspaceIcons.glyph('more') + '</button>' +
        '<div class="kmenu" data-menu hidden><button class="kmenu-item" data-g="2" data-a="edit" type="button" role="menuitem">Edit</button>' +
        '<button class="kmenu-item is-danger" data-g="6" data-a="remove" type="button" role="menuitem">Remove</button></div></span>');
      var btn = el.querySelector('[data-a="menu"]'), menu = el.querySelector('[data-menu]');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.hidden;
        shutComMenus();
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(btn, menu);
      });
      el.querySelector('[data-a="edit"]').addEventListener('click', function () {
        shutComMenus();
        openCommission(btn, c);
      });
      el.querySelector('[data-a="remove"]').addEventListener('click', function () {
        shutComMenus();
        call('perf_commission_remove', { p_token: token, p_id: c.id }, function (d) {
          if (d.error) { msg('rwCMsg', rwSaid(d), 'err'); return; }
          st.com.rows = st.com.rows.filter(function (x) { return x.id !== c.id; });
          paintCommission();
          comUndo(c);
        });
      });
    } else {
      el.insertAdjacentHTML('beforeend', '<span class="team-act"></span>');
    }
    return el;
  }
  function shutBreachMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#pvBody .perf-breach-act .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#pvBody .perf-breach-act .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutBreachMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#pvBody .perf-breach-act')) shutBreachMenus();
  });
  function shutComMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#rwCList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#rwCList .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutComMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#rwCList .team-act')) shutComMenus();
  });
  /* The way back, drawn where the entry was, for 8 seconds. */
  var comUndoTimer = null;
  function comUndo(c) {
    var host = $('rwCList'), bar = host.parentNode.querySelector(':scope > .undobar-here');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'undobar undobar-here';
      host.parentNode.insertBefore(bar, host);
    }
    bar.hidden = false;
    bar.innerHTML = '<span>' + esc((c.name ? c.name + ': ' : '') + c.description + ' removed.') + '</span><button class="btn btn-sm" type="button">Undo</button>';
    var shut = function () { if (bar.parentNode) bar.parentNode.removeChild(bar); };
    bar.querySelector('button').addEventListener('click', function () {
      shut();
      call('perf_commission_restore', { p_token: token, p_id: c.id }, function (d) {
        if (d.error) { msg('rwCMsg', rwSaid(d), 'err'); return; }
        loadCommission();
      });
    });
    clearTimeout(comUndoTimer);
    comUndoTimer = setTimeout(shut, 8000);
  }
  /* Add entry, or an entry's Edit (EVERY RECORD HAS ITS MENU): one sheet,
     the entry's values in it. */
  var comEditing = null;
  function openCommission(opener, c) {
    var d = st.com || {}, F = window.ADspaceForm;
    var A = window.ADspaceAdmin, members = (A && A.choosable ? A.choosable(d.members) : (d.members || [])).slice().sort(F.byStaff);
    comEditing = c || null;
    if (c && !members.some(function (m) { return m.id === c.team_member_id; })) members.push({ id: c.team_member_id, name: c.name, staff_code: c.staff_code });
    $('rwMWho').innerHTML = '<option value="">Choose</option>' + members.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(F.named(m.staff_code, m.name)) + '</option>';
    }).join('');
    var clients = (d.clients || []).slice().sort(F.byClient);
    $('rwMClient').innerHTML = '<option value="">No client</option>' + clients.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(F.named(c.client_code, c.name)) + '</option>';
    }).join('');
    $('rwMDesc').value = c ? c.description || '' : ''; $('rwMNet').value = c ? String(c.net_profit) : ''; $('rwMPct').value = c ? String(Number(c.pct)) : '';
    $('rwMWho').value = c ? c.team_member_id : ''; $('rwMClient').value = c ? c.client_id || '' : '';
    $('rwMTitle').textContent = c ? 'Edit entry' : 'Add entry';
    /* The month invoiced, named (September 2026) from June 2026 to this
       month, newest first: Safari at a desk drew a month field as YYYY-MM
       (the user, 2026-10-09). */
    var last = addMonths(thisMonth(), -1), mo = [], at = thisMonth();
    while (at >= '2026-06-01') { mo.push(at.slice(0, 7)); at = addMonths(at, -1); }
    $('rwMMonth').innerHTML = mo.map(function (k) {
      return '<option value="' + k + '">' + esc(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4)) + '</option>';
    }).join('');
    $('rwMMonth').value = c ? String(c.month).slice(0, 7) : (last < '2026-06-01' ? thisMonth() : last).slice(0, 7);
    if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint($('rwMMonth'));
    comAmount();
    msg('rwMMsg', '');
    window.ADspaceSheet.show($('rwComSheet'), { opener: opener });
  }
  function comAmount() {
    var n = amountIn($('rwMNet')), p = Number(String($('rwMPct').value).replace(/[%\s]/g, ''));
    $('rwMAmount').textContent = n != null && !isNaN(n) && p > 0 ? 'Commission ' + rm(Math.floor(Math.round(n * 100) * Math.round(p * 100) / 10000) / 100) : '';
  }
  $('rwMNet').addEventListener('input', comAmount);
  $('rwMPct').addEventListener('input', comAmount);
  $('rwCAdd').addEventListener('click', function () {
    var b = this;
    if (st.com) { openCommission(b, null); return; }
    call('perf_commissions', { p_token: token }, function (d) { if (!d.error) { st.com = d; openCommission(b, null); } });
  });
  $('rwMClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwMCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rwMSave').addEventListener('click', function () {
    var need = function (id, text) { msg('rwMMsg', text, 'err'); $(id).focus(); };
    if (!$('rwMWho').value) { need('rwMWho', RW_SAID['bad-member']); return; }
    if (!$('rwMDesc').value.trim()) { need('rwMDesc', RW_SAID['description-needed']); return; }
    if (!/^\d{4}-\d{2}$/.test($('rwMMonth').value)) { need('rwMMonth', RW_SAID['bad-month']); return; }
    var net = amountIn($('rwMNet'));
    if (net == null || isNaN(net) || net < 0) { need('rwMNet', i18nNeed('rwMNet')); return; }
    var pct = String($('rwMPct').value).replace(/[%\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(pct) || Number(pct) <= 0 || Number(pct) > 100) { need('rwMPct', RW_SAID['bad-pct']); return; }
    var b = this; b.disabled = true;
    var payload = { team_member_id: $('rwMWho').value,
      client_id: $('rwMClient').value || null, description: $('rwMDesc').value.trim(),
      month: $('rwMMonth').value + '-01', net_profit: net, pct: Number(pct) };
    var editing = comEditing;
    call(editing ? 'perf_commission_edit' : 'perf_commission_add', editing ? { p_token: token, p_id: editing.id, p_payload: payload }
      : { p_token: token, p_payload: payload }, function (d) {
      b.disabled = false;
      if (d.error) {
        msg('rwMMsg', rwSaid(d), 'err');
        var at = { 'bad-month': 'rwMMonth', 'bad-amount': 'rwMNet', 'bad-pct': 'rwMPct', 'bad-member': 'rwMWho', 'own-review': 'rwMWho' }[d.error];
        if (at) $(at).focus();
        return;
      }
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      msg('rwCMsg', editing ? 'Saved.' : 'Added.', 'ok');
      loadCommission();
    });
  });

  // My records: the member's own rewards ---------------------------------------------------------
  function loadMineRewards() {
    call('perf_rewards_mine', {}, function (d) {
      if (d.error === 'code-needed') { $('mineRewards').innerHTML = ''; return; }
      if (d.error) { UI.failLine($('mineRewards'), 'Your rewards', rwSaid(d), loadMineRewards); return; }
      st.mineRw = d;
      paintMineRewards();
    });
  }
  function paintMineRewards() {
    var d = st.mineRw, box = $('mineRewards'), G = window.ADspaceGroup;
    if (!d || !box) return;
    box.innerHTML = '';
    var add = function (key, name, list, heads, cls, rowOf) {
      if (!list || !list.length) return;
      box.appendChild(G.section({
        route: 'mine', key: key, name: name, count: list.length, shut: false,
        table: function () { var t = G.table('rw-row ' + cls, heads); G.more(t, list, 30, '', rowOf); return t; }
      }));
    };
    add('quarters', 'Quarters', d.quarters, ['Quarter', 'Average', 'Grade', 'Individual prize', 'Department prize'], 'rwmq-row', function (x) {
      var me = x.me || {}, dp = x.department;
      var ind = Number(me.prize) > 0 ? rm(me.prize) : me.eligible ? 'Not the highest' : ruled(WHY[(me.reasons || [])[0]], x.rules) || 'Not eligible';
      /* The department prize is the department's; its team leader shares it. */
      var dshare = dp ? (dp.share != null ? dp.share : dp.each) : null;
      var dep = dp ? (dp.won ? (deptWord(dp.department) || '') + ' won' + (Number(dshare) > 0 ? ' · ' + rm(dshare) : '') : (deptWord(dp.department) || '') + ' did not win') : '—';
      return row('rwmq-row', [
        whoCell({ name: x.word }, me.months ? me.months + (me.months === 1 ? ' final month' : ' final months') : ''),
        figCell(me.average == null ? dash() : esc(num(me.average))),
        figCell(gradeCell(me.grade)),
        figCell(esc(ind), true),
        figCell(esc(dep))
      ], [me.average == null ? '' : num(me.average), me.grade ? gradeWord(me.grade) : '', dp && dp.won ? dep : '']);
    });
    add('periods', 'Bonus and trip', d.periods, ['Period', 'Months at B', 'Shares', 'Bonus', 'Trip'], 'rwmp-row', function (x) {
      var me = x.me || {};
      var elig = me.eligible ? '' : ruled(WHY[(me.reasons || [])[0]], x.rules) || 'Not eligible';
      return row('rwmp-row', [
        whoCell({ name: x.word }, elig),
        figCell(esc(String(me.months_b || 0)) + '<small> of ' + esc(String(me.months || 0)) + '</small>'),
        figCell(me.units ? esc(num(me.units)) : dash()),
        figCell(money0(me.bonus), true),
        figCell(x.trip_open ? money0(me.trip) : esc('Not open'))
      ], [me.units ? num(me.units) + (Number(me.units) === 1 ? ' share' : ' shares') : '', x.trip_open && Number(me.trip) > 0 ? 'Trip ' + rm(me.trip) : '']);
    });
    add('flex', 'Flexible hours', d.flex, ['Month', 'Team', 'You'], 'rwmf-row', function (x) {
      return row('rwmf-row', [
        whoCell({ name: x.next_month }, 'From ' + x.month),
        cell(chip(x.unlocked ? 'Unlocked' : 'Not unlocked', x.unlocked ? 'is-ok' : 'is-off')),
        figCell(x.unlocked ? chip(x.eligible ? 'Eligible' : 'Not eligible', x.eligible ? 'is-ok' : 'is-off') : dash(), true)
      ], [x.unlocked ? 'Unlocked' : 'Not unlocked'], true);
    });
    add('commission', 'Growth commission', d.commissions, ['Deal', 'Net profit', 'Rate', 'Commission', 'State'], 'rwmc-row', function (c) {
      var s = COM_STATE[c.state] || COM_STATE.pending;
      var sub = [dateWord(c.month).replace(/^\d+ /, ''), c.client].filter(Boolean).join(' · ');
      return row('rwmc-row', [
        whoCell({ name: c.description }, sub),
        figCell(esc(rm(c.net_profit))),
        figCell(esc(num(c.pct)) + '%'),
        figCell(esc(rm(c.amount))),
        cell(chip(s[0], s[1]) + (c.reason ? '<small class="rw-why">' + esc(ruled(COM_WHY[c.reason], c)) + '</small>' : ''), true)
      ], [rm(c.amount)]);
    });
  }
  // ---- End of performance rewards ------------------------------------------------------


  // ---- Recognition (2026-11-22) ------------------------------------------------------------
  /* A colleague recognises another (2026-11-22-recognition.sql): the
     receiver is told, never the points; management confirms or declines
     each beside the month's review, and a confirmed one adds the month's
     points to it, held to the month's limit. Initiatives and Reflection
     have left the pages; their records are kept. */
  var REC_CAT = { helped: 'Helped a colleague', effort: 'Extra effort', praise: 'Client praise' };
  var REC_STATE = { waiting: ['Awaiting confirmation', 'is-warn'], confirmed: ['Confirmed', 'is-ok'],
                    declined: ['Declined', 'is-off'], withdrawn: ['Withdrawn', 'is-off'] };
  function recChip(s) { var w = REC_STATE[s] || [s, '']; return chip(w[0], w[1]); }
  var REC_SAID = {
    'own': 'You cannot recognise yourself. Choose a colleague.',
    'bad-colleague': 'Choose an active colleague.',
    'bad-category': 'Choose a category.',
    'note-needed': 'Enter a note of 3 to 500 characters.',
    'too-long': 'Enter a note of 3 to 500 characters.',
    'too-many': 'You have given 10 recognitions today. Please try again tomorrow.',
    'decided': 'This recognition has already been confirmed or declined, so it can no longer be withdrawn.',
    'not-found': 'This recognition no longer exists. Refresh the page.',
    'bad-move': 'This recognition was changed by someone else. Refresh the page.'
  };
  function recSaid(d, decide) {
    if (d && d.error === 'own' && decide) return 'You cannot confirm or decline a recognition you gave or received. Please ask another manager.';
    if (d && d.error === 'month-released') return (d.month || 'That month') + ' has been shared. Revert it to draft to change its recognitions.';
    return (d && REC_SAID[d.error]) || said(d);
  }
  var MENU_DOTS = window.ADspaceIcons.glyph('more');
  function shutRecMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#mineRecList .kmenu, #pvRecs .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#mineRecList .kmenu-btn, #pvRecs .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutRecMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#mineRecList .team-act, #pvRecs .team-act')) shutRecMenus();
  });
  /* A ⋯ of the items given ([data-a, words, group]), opened from its button. */
  function recMenu(items) {
    if (!items.length) return '';
    return '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + MENU_DOTS + '</button>' +
      '<div class="kmenu" data-menu hidden>' + items.map(function (x) {
        return '<button class="kmenu-item" data-a="' + x[0] + '" data-g="' + x[2] + '" type="button" role="menuitem">' + esc(x[1]) + '</button>';
      }).join('') + '</div>';
  }
  function wireRecMenu(el) {
    var btn = el.querySelector('[data-a="menu"]'), menu = el.querySelector('[data-menu]');
    if (!btn) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutRecMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) { if (window.ADspaceMenu.tidy) window.ADspaceMenu.tidy(menu); window.ADspaceMenu.place(btn, menu); }
    });
  }

  // The colleague's own --------------------------------------------------------------------
  function mvFromUrl() {
    var v = new URLSearchParams(location.search).get('view');
    return v === 'recognition' || v === 'letters' || v === 'health' || v === 'personnel' || v === 'assets' ? v : 'reviews';
  }
  var MV = { reviews: 'mineReviews', recognition: 'mineRecog', letters: 'mineLetters',
             personnel: 'minePersonnel', assets: 'mineAssets', health: 'mineHealth' };
  /* Assets (js/assets.js, 2026-12-05), behind the same proof. */
  function loadAssets() {
    if (window.ADspaceAssets) { window.ADspaceAssets.enterMine(); return; }
    if (bridge.need) bridge.need('assets').then(function () { if (window.ADspaceAssets && st.mv === 'assets') window.ADspaceAssets.enterMine(); });
  }
  /* The employee record (js/personnel.js, 2026-11-16), behind the same proof. */
  function loadPersonnel() { if (window.ADspacePersonnel) window.ADspacePersonnel.enterMine(); }
  /* Health is its own script (js/health.js, 2026-10-07), behind the same proof. */
  function loadHealth() { if (window.ADspaceHealth) window.ADspaceHealth.enterMine(); }
  function setMv(v, quiet) {
    if (!MV[v]) v = 'reviews';
    st.mv = v;
    Array.prototype.forEach.call(document.querySelectorAll('#mineViews .acttab'), function (b) {
      var on = b.getAttribute('data-mv') === v;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    Object.keys(MV).forEach(function (k) { $(MV[k]).hidden = k !== v; });
    /* The eye stands over Reviews alone: Health's figures stay. */
    if ($('mineFigs')) $('mineFigs').hidden = v !== 'reviews';
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
    if (!quiet && bridge.setUrl) bridge.setUrl();
  }
  $('mineViews').addEventListener('click', function (e) {
    var b = e.target.closest('.acttab');
    if (!b || b.getAttribute('data-mv') === st.mv) return;
    setMv(b.getAttribute('data-mv'));
    if (st.mv === 'recognition') loadRecs();
    if (st.mv === 'letters') loadLetters();
    if (st.mv === 'health') loadHealth();
    if (st.mv === 'personnel') loadPersonnel();
    if (st.mv === 'assets') loadAssets();
  });
  /* HR letters issued to the colleague and shared with them (2026-10-06),
     behind the same proof as their reviews: their own alone, newest first,
     a voided one marked so, each PDF drawn here as Documents draws it. */
  function loadLetters() {
    if (!st.letters) UI.skeleton($('mineLetterList'), 2);
    mineCall('my_letters', {}, function (d) {
      if (d.error) { UI.failLine($('mineLetterList'), 'Your letters', said(d), loadLetters); return; }
      st.letters = d.letters || [];
      paintLetters();
    });
  }
  var OUT = window.ADspaceIcons.glyph('out');
  function paintLetters() {
    var box = $('mineLetterList'), list = st.letters || [];
    if (!list.length) { UI.emptyLine(box, 'No letters.'); return; }
    box.innerHTML = '<div class="crm-table softpanel">' +
      /* Void is the exception, a chip after its name; no column waits for
         it (2026-10-20, MINE-4). */
      '<div class="crm-head ml-row"><span>Letter</span><span></span></div>' +
      list.map(function (l, i) {
        var canDraw = l.source !== 'manual';
        var act = canDraw ? '<button class="btn btn-sm btn-icon" type="button" data-i="' + i + '" data-a="dl">' + FILE_GLYPH + 'Download</button>'
          : l.file_url ? '<button class="btn btn-sm btn-icon" type="button" data-i="' + i + '" data-a="open">Open' + OUT + '</button>' : '';
        return '<div class="crm-row ml-row' + (l.void ? ' is-off' : '') + '">' +
          '<span class="init-name"><b>' + esc(l.kind || 'HR letter') + (l.void ? ' <span class="chip is-off">Void</span>' : '') + '</b>' +
          /* A line of parts wraps between its parts (2026-10-27, MINE-9). */
          '<small>' + esc([l.serial, dateWord(l.issued_at)].filter(Boolean).map(function (x) { return String(x).replace(/ /g, '\u00a0'); }).join(' · ')) + '</small></span>' +
          '<span class="ml-act">' + act + '</span></div>';
      }).join('') + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-a]'), function (b) {
      b.addEventListener('click', function () {
        var l = list[Number(b.getAttribute('data-i'))];
        if (!l) return;
        if (b.getAttribute('data-a') === 'open') { var u = window.ADspaceWords.absUrl(l.file_url); if (u) window.open(u, '_blank', 'noopener'); return; }
        var LET = window.ADspaceLetters;
        if (!LET) { msg('mineLetterMsg', 'The letter could not be generated. Refresh the page.', 'err'); return; }
        b.disabled = true;
        LET.download(l, function (warn) { b.disabled = false; msg('mineLetterMsg', warn || '', warn ? 'err' : ''); });
      });
    });
  }
  /* The proof goes stale while the page stays open; a refused read puts the
     lock back. */
  function mineCall(fn, args, then) {
    call(fn, args, function (d) {
      if (d.error === 'code-needed') { st.mine = null; showMineLock(true); return; }
      then(d);
    });
  }
  /* The colleague's recognitions: Received over Given, each newest first;
     Recognise stands in the bar, and a waiting one given is the giver's to
     withdraw. No points are shown here. */
  function loadRecs() {
    if (!st.recs) UI.skeleton($('mineRecList'), 2);
    mineCall('perf_recognitions_mine', {}, function (d) {
      if (d.error) { UI.failLine($('mineRecList'), 'Your recognitions', recSaid(d), loadRecs); return; }
      st.recs = d;
      paintRecs();
    });
  }
  function recRow(x, given) {
    var el = document.createElement('div');
    el.className = 'crm-row recog-row prow' + (x.status === 'declined' ? ' is-off' : '');
    el.setAttribute('data-rec', x.id);
    var items = given && x.status === 'waiting' ? [['withdraw', 'Withdraw', 5]] : [];
    el.innerHTML =
      '<span class="init-name pr-main"><b>' + esc(given ? 'To ' + (x.name || '') : (x.giver || '')) + '</b>' +
        '<small>' + esc([REC_CAT[x.category], dateWord(x.given_on)].filter(Boolean).map(function (v) { return String(v).replace(/ /g, ' '); }).join(' · ')) + '</small>' +
        '<small class="init-detail">' + esc(x.note) + '</small></span>' +
      '<span class="init-state pr-state">' + recChip(x.status) + '</span>' +
      (items.length ? '<span class="team-act pr-act">' + recMenu(items) + '</span>' : '<span class="team-act" aria-hidden="true"></span>');
    wireRecMenu(el);
    var w = el.querySelector('[data-a="withdraw"]');
    if (w) w.addEventListener('click', function () { shutRecMenus(); withdrawRec(x, false); });
    return el;
  }
  function paintRecs() {
    var d = st.recs || {}, got = d.received || [], gave = d.given || [], box = $('mineRecList'), G = window.ADspaceGroup;
    var n = got.length + gave.length;
    $('mineRecCount').textContent = n ? n + (n === 1 ? ' recognition' : ' recognitions') : '';
    if (!n) { UI.emptyLine(box, 'No recognitions.'); return; }
    box.innerHTML = '';
    [['received', 'Received', got, false], ['given', 'Given', gave, true]].forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(G.section({
        route: 'mine-recs', key: g[0], name: g[1], count: g[2].length, shut: G.shut('mine-recs', g[0], false),
        table: function () {
          var t = G.table('recog-row prow', ['Recognition', 'Status', '']);
          G.more(t, g[2], 30, '', function (x) { return recRow(x, g[3]); });
          return t;
        }
      }));
    });
  }
  /* Withdraw takes back a recognition still waiting; Undo puts it back. */
  function withdrawRec(x, back) {
    mineCall('perf_recognition_withdraw', { p_id: x.id, p_back: back }, function (d) {
      if (d.error) { msg('mineRecMsg', recSaid(d), 'err'); return; }
      st.recs = null;
      loadRecs();
      msg('mineRecMsg', back ? 'Undone.' : '');
      if (!back && bridge.undoHere) bridge.undoHere('Recognition withdrawn.', function () { withdrawRec(x, true); }, $('mineRecList'));
    });
  }
  /* Recognise: a colleague (never oneself), the category and a note. The
     active colleagues are read once a visit, code first. */
  var recPeople = null;
  function readRecPeople(then) {
    if (recPeople) { then(); return; }
    if (!db) { recPeople = []; then(); return; }
    /* A read that failed opens nothing and is asked again next time: an
       empty list would read as no colleagues (audit 2026-11-24). */
    var fail = function () { msg('mineRecMsg', 'The colleagues could not be loaded. Try again.', 'err'); };
    db.from('team_members').select('id, name, staff_code, active, system').eq('active', true).then(function (res) {
      if (!res || res.error) { fail(); return; }
      msg('mineRecMsg', '');
      var F = window.ADspaceForm, mine = (me() || {}).id;
      recPeople = (window.ADspaceAdmin && window.ADspaceAdmin.choosable ? window.ADspaceAdmin.choosable(res.data) : (res.data || [])).filter(function (p) { return p.id !== mine; })
        .sort(F && F.byStaff ? F.byStaff : function () { return 0; });
      then();
    }).catch(fail);
  }
  function openRecognise(opener) {
    readRecPeople(function () {
      var F = window.ADspaceForm;
      $('rgnWho').innerHTML = '<option value="">Choose</option>' + recPeople.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(F && F.named ? F.named(p.staff_code, p.name) : p.name) + '</option>';
      }).join('');
      $('rgnCat').value = 'helped';
      $('rgnNote').value = '';
      msg('rgnMsg', '');
      if (F && F.paint) F.paint($('rgnCat'));
      window.ADspaceSheet.show($('rgnSheet'), { opener: opener || $('mineRecAdd') });
    });
  }
  $('mineRecAdd').addEventListener('click', function () { openRecognise(this); });
  $('rgnClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rgnCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('rgnSave').addEventListener('click', function () {
    var b = this, to = $('rgnWho').value, note = $('rgnNote').value.trim();
    if (!to) { msg('rgnMsg', REC_SAID['bad-colleague'], 'err'); $('rgnWho').focus(); return; }
    if (note.length < 3) { msg('rgnMsg', REC_SAID['note-needed'], 'err'); $('rgnNote').focus(); return; }
    b.disabled = true;
    mineCall('perf_recognition_give', { p_to: to, p_category: $('rgnCat').value, p_note: note }, function (d) {
      b.disabled = false;
      if (d.error) { msg('rgnMsg', recSaid(d), 'err'); return; }
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      st.recs = null;
      loadRecs();
      msg('mineRecMsg', 'Sent.', 'ok');
    });
  });

  // Management ------------------------------------------------------------------------------
  /* Beside the month's review: what was given in the month and what counts
     in it, read once a review; Confirm and Decline a waiting one, Revert to
     waiting in its ⋯; never one the reader gave (the database also refuses
     one they received, which their own review never shows). */
  function loadRecsFor(r) {
    var key = r.team_member_id + '|' + r.period;
    if (st.rvRecKey === key) return;
    st.rvRecKey = key; st.rvRecs = null;
    call('perf_review_recognitions', { p_token: token, p_member: r.team_member_id, p_period: r.period }, function (d) {
      if (st.rvRecKey !== key) return;
      st.rvRecs = d.error ? { error: d } : d;
      if (st.rec && st.rec.team_member_id + '|' + st.rec.period === key) paintSheet();
    });
  }
  function recCard(r) {
    var c = st.rvRecs;
    if (!c || st.rvRecKey !== r.team_member_id + '|' + r.period) return '';
    if (c.error) return card('Recognitions', '<p class="perf-quiet">' + esc(recSaid(c.error)) + '</p>', '', 'pvRecs');
    var list = c.rows || [], pts = Number(c.points), cap = Number(c.cap);
    var held = r.status !== 'draft';
    var rule = cap > 0 ? '<p class="perf-quiet">' + esc(num(pts) + (pts === 1 ? ' point' : ' points') + ' per recognition, up to ' + num(cap) + ' per month.') + '</p>'
      : '<p class="perf-quiet">Recognitions add no points this month.</p>';
    var rows = list.map(function (x) {
      var here = x.status === 'confirmed' && x.period === r.period;
      var meta = [REC_CAT[x.category], dateWord(x.given_on),
        x.status !== 'waiting' && x.decided_by ? (x.status === 'confirmed' ? 'Confirmed by ' : 'Declined by ') + x.decided_by : '',
        x.status === 'confirmed' && !here && x.period_month ? 'Counts in ' + x.period_month : ''].filter(Boolean);
      var can = canWork() && !x.mine;
      var acts = can && x.status === 'waiting'
        ? '<div class="qnext-acts recog-acts"><button class="btn btn-sm" type="button" data-rd="declined" data-id="' + esc(x.id) + '">Decline</button>' +
          '<button class="btn btn-sm" type="button" data-rd="confirmed" data-id="' + esc(x.id) + '">Confirm</button></div>' : '';
      var items = can && x.status !== 'waiting' && !(here && held) ? [['revert', 'Revert decision', 5]] : [];
      return '<div class="perf-breach recog-item" data-rec="' + esc(x.id) + '">' +
        '<div class="perf-breach-top"><span class="perf-breach-sev">' + esc('From ' + (x.giver || '')) + '</span>' +
          '<span class="perf-breach-pts">' + (here ? '+' + esc(num(pts)) : '') + '</span>' + recChip(x.status) +
          (items.length ? '<span class="team-act perf-breach-act">' + recMenu(items) + '</span>' : '') + '</div>' +
        '<p class="perf-breach-what">' + esc(x.note) + '</p>' +
        '<small>' + esc(meta.join(' · ')) + '</small>' + acts + '</div>';
    }).join('');
    return card('Recognitions', rule + (list.length ? rows : '<p class="perf-quiet">None this month.</p>'), '', 'pvRecs');
  }
  function wireRecCard() {
    var box = $('pvRecs');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.recog-item'), function (el) { wireRecMenu(el); });
    Array.prototype.forEach.call(box.querySelectorAll('[data-rd]'), function (b) {
      b.addEventListener('click', function () { decideRec(b.getAttribute('data-id'), b.getAttribute('data-rd'), b); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="revert"]'), function (b) {
      b.addEventListener('click', function () {
        shutRecMenus();
        decideRec(b.closest('[data-rec]').getAttribute('data-rec'), 'waiting', b.closest('.recog-item').querySelector('[data-a="menu"]'));
      });
    });
  }
  /* Confirm, Decline and Revert to waiting never ask: each has its way back. */
  function decideRec(id, to, b) {
    if (b) b.disabled = true;
    call('perf_recognition_decide', { p_token: token, p_id: id, p_status: to }, function (d) {
      if (b) b.disabled = false;
      if (d.error) { msg('pvMsg', recSaid(d, true), 'err'); return; }
      st.rvRecKey = null;
      sheetDirty = true;
      reread(function () {
        msg('pvMsg', to === 'confirmed' ? 'Confirmed.' : to === 'declined' ? 'Declined.' : 'Decision reverted.', 'ok');
      });
    });
  }

  window.ADspacePerf = {
    /* A step's word and tone, for the Overview's review card. */
    status: STATUS,
    enterTeam: enterTeam,
    enterMine: enterMine,
    lock: function (then) { lock(then); },
    /* Team: Health asks the same unlock (2026-10-18): one master code, one
       15 minutes, whichever page took it. */
    token: function () { return token || readToken(); },
    keepToken: function (t) { keepToken(t); },
    /* Settings' Performance rows (2026-10-29): the sheet on one part. */
    openSettings: settingsFrom,
    VIEWS: RW_VIEWS,
    said: said,
    urlState: function () {
      if (st.tab === 'health') return { tab: 'health' };
      if (st.tab === 'assets') {
        var as = window.ADspaceAssets ? window.ADspaceAssets.urlState() : {};
        return { tab: 'assets', aview: as.aview || '', asset: as.asset || '', report: as.report || '' };
      }
      /* Members: a colleague's record rides in the address (js/team.js). */
      if (st.tab !== 'performance') return window.ADspaceTeam && window.ADspaceTeam.urlState ? window.ADspaceTeam.urlState() : {};
      if (st.pv === 'quarters') return { tab: 'performance', view: 'quarters', q: st.q.slice(0, 7) };
      if (st.pv === 'company') return { tab: 'performance', view: 'company', q: st.pf.slice(0, 7) };
      if (st.pv === 'commission') return { tab: 'performance', view: 'commission' };
      return { tab: 'performance', m: st.period.slice(0, 7) };
    },
    /* My records: the view, Reviews left out of the address. */
    mineState: function () { var v = st.mv || mvFromUrl(); return v !== 'reviews' ? { view: v } : {}; },
    /* The bell: a dispute opens Team > Performance on its month. */
    openTeam: function () { st.tab = 'performance'; if (bridge.show) bridge.show('team'); },
    /* A colleague's record opens their reviews: Performance, its month list
       searched for their name (2026-10-18). */
    openFor: function (name) {
      st.tab = 'performance'; st.pv = 'months';
      st.find = String(name || '').trim().toLowerCase();
      if ($('perfFind')) $('perfFind').value = name || '';
      if (window.ADspaceTeam && window.ADspaceTeam.close) window.ADspaceTeam.close();
      enterTeam();
      if (bridge.setUrl) bridge.setUrl();
      window.ADspaceChrome.scrollTo(0);
    },
    /* The bell's letter opens Letters, read again. */
    openLetters: function () { st.mv = 'letters'; st.letters = null; if (bridge.show) bridge.show('mine'); },
    /* A reminder opens the view it points at (2026-10-07), read again. */
    openView: function (v) {
      st.mv = MV[v] ? v : 'reviews'; st.recs = null; st.letters = null;
      if (bridge.show) bridge.show('mine');
    },
    /* The colleague's own call, for js/health.js: a stale proof puts the
       lock back over My records. */
    mineCall: function (fn, args, then) { mineCall(fn, args, then); }
  };
  wordsRead();
  if (bridge.perfReady) bridge.perfReady();
})();

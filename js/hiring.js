/*
 * Hiring (2026-11-16, release H2 step A; the user's HR-SPEC.md decisions 1
 * and 3), Team's Hiring tab since the same day (`?s=team&tab=hiring`). Candidates for a position, the colleagues on each, and each
 * candidate's own page (`/careers/?k=`). A candidate never holds an account.
 *
 * Every candidate is read and added at the granted part `team.hiring` (an
 * admin's by itself). On a candidate the part adds colleagues as Owner
 * (decides and sends) or Interviewer (sees that candidate and scores); such a
 * colleague sees that candidate alone. Nothing about a candidate goes to the
 * Activity record or to an AI service: its history is its own
 * (`hiring_events`), drawn on its Activity pane.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db = API && API.client;
  var UI = window.ADspaceState;
  var bridge = window.ADspaceAdmin || {};
  if (!API || !API.configured || !db || !UI) return;

  function $(id) { return document.getElementById(id); }
  var esc = window.ADspaceWords.esc;
  function may(k, l) { return Boolean(bridge.may && bridge.may(k, l)); }
  function admin() { return may('team.hiring', 'work'); }
  function day(iso) { return iso ? window.ADspaceClock.date(iso) : ''; }
  function msg(id, text, kind) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (kind && text ? ' ' + kind : ''); }
  /* Undo send (2026-11-28): a step's email queued for its window says so
     in the bar under the record's line, with Undo (`ADspaceAdmin.mailUndo`);
     one sent at once says `sent`, else `plain` (the step alone). */
  /* Sent, or waiting its window to go: no Email candidate is offered. */
  function mailHeld(v) { return v === 'sent' || v === 'queued' || v === 'sending'; }
  function mailSaid(r, sent, plain, tone) {
    if (r && r.queued) {
      msg('hirRecMsg', plain || '', tone || 'ok');
      var rec = state.rec;
      if (bridge.mailUndo) bridge.mailUndo(r.queued, rec && rec.name, $('hirRecMsg'), function () { if (state.rec && rec && state.rec.id === rec.id) load(); });
      return;
    }
    if (r) msg('hirRecMsg', sent, tone || 'ok');
    else if (plain) msg('hirRecMsg', plain, tone || 'ok');
  }

  var BUCKET = 'hiring', SIGN_SECS = 60, MAX_MB = 20;
  /* A candidate's Source names its key from the list kept in Settings
     (`ADspaceAdmin.sourceName`, SOURCES 2026-12-07). */
  function srcName(k) { var A = window.ADspaceAdmin; return A && A.sourceName ? A.sourceName('hiring', k) : (k || ''); }
  /* Where a candidate stands; the steps after New arrive with the later
     releases (invitations, scorecards, offer, Make colleague). */
  var STAGE = { new: ['New', 'is-off'], invited: ['Invited', 'is-warn'], interview: ['Interview', 'is-warn'], offer: ['Offer', 'is-warn'],
    hired: ['Hired', 'is-ok'], pool: ['Talent pool', 'is-off'], closed: ['Closed', 'is-off'] };
  var ROLE = { admin: 'Hiring', owner: 'Owner', interviews: 'Interviewer' };
  var SAID = {
    'denied': 'You do not have permission to do this. Please ask an admin.', 'send-off': window.ADspaceWords.line.emailSendOff, 'not-found': 'This candidate no longer exists.',
    'bad-name': 'Enter a name of 2 to 120 characters.', 'bad-email': 'Enter a valid email address.',
    'bad-phone': 'Enter a phone number of 8 to 15 digits, for example 012-345 6789.', 'bad-position': 'Choose a position.',
    'bad-source': 'Choose a source.', 'bad-cv': 'Enter a web address that starts with https://.', 'too-long': 'Shorten the note to 2,000 characters.',
    'stale': 'Not saved. This record was changed by someone else. The latest version is now shown.',
    'bad-role': 'Choose Owner or Interviewer.', 'bad-colleague': 'Choose an active colleague.', 'not-removed': 'Remove the candidate first.',
    'has-contract': 'This candidate has a signed offer or contract and cannot be deleted. The candidate remains removed.',
    'bad-request': 'Please refresh the page and try again.',
    'bad-slots': 'Enter one to three times.', 'slot-past': 'Choose a time at least an hour from now.',
    'slot-far': 'Choose times within the next 60 days.', 'bad-minutes': 'Choose the length.', 'bad-mode': 'Choose Google Meet or At the office.',
    'closed': 'This application has been closed.', 'not-picked': 'The candidate has not chosen a time yet.',
    'not-confirmed': 'Approve the interview first.', 'no-meet': 'Create the Google Meet first.',
    'mail-not-set-up': (window.ADspaceWords.line || {}).mailOff || '', 'not-sent': 'The email was not sent. Please try again.',
    'unknown': 'The email may not have been sent. Check with the candidate before sending it again.',
    'slot-taken': 'Another online meeting is booked at this time. Send the candidate new times.',
    'meet-not-set-up': 'Google Meet is not set up yet. Please contact an admin.',
    'google-token': 'Google Meet is not available at the moment. Please contact an admin.',
    'google-refused': 'Google Meet is not available at the moment. Please try again.',
    'meet-pending': window.ADspaceWords.line.meetPending,
    'bad-recommend': 'Choose a recommendation.', 'bad-outcome': 'Please refresh the page and try again.',
    'no-email': 'This decision sends no email.', 'bad-criteria': 'Enter 3 to 8 criteria, each 2 to 60 characters, none twice.',
    'bad-position': 'Enter a position of 2 to 80 characters.', 'standard': 'The Standard scorecard cannot be deleted.',
    'not-yet': 'The interview has not started yet. Mark it once it has started.',
    'past': 'Choose a decision date and time in the future.', 'too-far': 'Choose a decision date within 30 working days from today.',
    'not-workday': 'Choose a working day.',
    'held': 'This interview has been completed. Enter the decision on the Scores tab.', 'not-held': 'Mark the interview completed first.',
    'missed': 'The candidate did not attend this interview. Send new times or close the application.',
    'bad-next': 'Choose Offer a new time or Close application.', 'too-late': 'This can no longer be undone.',
    'moved-on': 'Not undone. New times have been sent to the candidate since.', 'mail-sent': 'Not undone. The candidate has already been emailed.',
    'decided': 'Not saved. This record was changed by someone else. The latest version is now shown.',
    'not-cancelled': 'Not sent. This interview was not confirmed before it was cancelled. Send new times to arrange another interview.',
    'replaced': 'Not sent. New times have been sent to the candidate since this interview was cancelled.',
    'not-moved': 'Not sent. The time of this interview has not been changed.',
    /* VOICE SCREENING (2026-11-29). */
    'not-new': 'A voice screening can be sent at the New stage only.', 'open': 'A voice screening is already open for this candidate. Cancel it to send another.',
    'no-set': 'This set is no longer available. Choose another set.', 'not-open': 'This voice screening has already been completed or has ended. Refresh the page.',
    'bad-due': 'Choose a Complete by date from today to the day the candidate\'s link expires.',
    'not-live': 'A voice screening cannot be sent to a closed or hired candidate. Reopen the application first.',
    'pick-set': 'Choose a set of questions.', 'bad-set-name': 'Enter a name of 2 to 80 characters.',
    'set-name-taken': 'A set already has this name. Enter another name.', 'bad-suggest': 'Choose up to 20 positions.',
    'standard-set': 'The Standard set cannot be removed.',
    'bad-opening': 'Enter an opening line of 5 to 500 characters.', 'bad-rules': 'Enter interviewer instructions of 20 to 6,000 characters.',
    'bad-tone': 'Enter a tone of up to 300 characters.', 'bad-limit': 'Enter a time limit of 3 to 30 minutes.',
    'bad-steps': 'Enter interviewer instructions of 20 to 4,000 characters.', 'bad-words': 'Enter reassurance of 10 to 2,000 characters.',
    'bad-minutes': 'Enter a warm-up allowance of 0 to 10 minutes.', 'bad-warmup': 'Enter the instructions, reassurance and warm-up allowance.',
    'bad-questions': 'Enter 1 to 10 questions.', 'bad-question': 'Shorten the question: 5 to 500 characters, a follow-up 500, an expected answer 1,000.',
    'bad-weights': 'Enter the four English weights as whole numbers that add up to 100.', 'before-planned': 'Choose an Applies from date on or after the next version\'s date.'
  };
  function said(r) {
    var m = r && r.error && (r.error.message || '');
    if (m && /could not find|does not exist|schema cache/i.test(m)) return 'This feature is not available yet. Please contact an admin.';
    var k = (r && r.data && r.data.error) || m;
    if (k === 'taken') return r.data && r.data.name ? r.data.name + ' has already been added with this email address. Enter another email address.' : 'A candidate has already been added with this email address. Enter another email address.';
    if (k === 'bad-name' && state.deleting) return 'Type the candidate\'s name exactly as shown.';
    if (k === 'suggest-taken' && r.data.set) return r.data.set + ' is already suggested for ' + r.data.position + '. Remove the position from ' + r.data.set + ' first.';
    return SAID[k] || k || 'The request failed. Please try again.';
  }
  function rpc(fn, args) {
    return db.rpc(fn, args).then(function (r) { return r; }).catch(function (e) { return { error: e }; });
  }
  var DOTS = window.ADspaceIcons.glyph('more');
  var CHEV = window.ADspaceIcons.glyph('chevron');
  var BACK = window.ADspaceIcons.glyph('back');
  var COPY = window.ADspaceIcons.glyph('copy');
  var OUT = window.ADspaceIcons.glyph('out');
  var FILE = window.ADspaceIcons.glyph('doc');

  var state = { rows: null, admin: false, hr: false, find: '', open: null, rec: null, pane: 'overview', wired: false, editing: null, deleting: false, team: null };
  var PANES = [['overview', 'Overview'], ['interview', 'Interview'], ['scores', 'Scores'], ['offer', 'Offer'], ['people', 'People'], ['activity', 'Activity']];
  /* HIRING ROLES (docs/rules/hiring.md). The Offer tab is Hiring at
     Manage's alone (`hiring_get` `hr`; HIRING AT EDIT AND AT MANAGE,
     2026-12-07): at Edit the candidate reads its stage, nothing of the
     offer, contract or salary. */
  function hrFull() { return state.role === 'admin' && state.hr === true; }
  function panesFor(role) {
    /* The Offer tab is hidden until asked for (js/config.js ADspaceHidden). */
    return PANES.filter(function (x) { return (x[0] !== 'offer' || (role === 'admin' && hrFull() && !window.ADspaceHidden.hrdocs)) && (x[0] !== 'activity' || role !== 'interviews'); });
  }
  function paneOk(k) { return panesFor(state.role).some(function (x) { return x[0] === k; }); }
  /* Its own section (`s=hiring`): a candidate rides as `candidate=`, its pane as
     `ctab=` (Overview left out), as a colleague's does as `member=` and `mtab=`. */
  function urlState() { return { candidate: state.open || '', ctab: state.open && state.pane !== 'overview' ? state.pane : '' }; }
  function setUrl() { if (bridge.setUrl) bridge.setUrl(); }

  function wire() {
    if (state.wired) return;
    state.wired = true;
    $('hirFind').addEventListener('input', function () {
      var v = this.value.trim().toLowerCase();
      if (v === state.find) return;
      state.find = v; paint();
    });
    $('hirAdd').addEventListener('click', function () { openSheet(null); });
    $('hirSheetCancel').addEventListener('click', shutSheet);
    $('hirSheetClose').addEventListener('click', shutSheet);
    $('hirSheetGo').addEventListener('click', saveSheet);
    window.addEventListener('popstate', function () {
      if ($('sectionHiring') && !$('sectionHiring').hidden) enter();
    });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#hirRec .team-act')) shutMenus(); });
  }
  function enter() {
    wire();
    var q = new URLSearchParams(location.search);
    state.open = q.get('candidate') || null;
    state.pane = state.open && PANES.some(function (x) { return x[0] === q.get('ctab'); }) ? q.get('ctab') : 'overview';
    $('hirAdd').hidden = !admin();
    load();
  }

  // ---- The list -------------------------------------------------------------
  function load() {
    var box = $('hirList');
    if (!state.rows) UI.skeleton(box, 4);
    return rpc('hiring_list', {}).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { state.rows = null; UI.failLine(box, 'The candidates', said(r), load); return; }
      state.rows = d.rows || []; state.admin = Boolean(d.admin);
      if (state.admin && !state.swept) sweepFiles();
      /* The open record's repaint is waited on, so a line or an Undo drawn
         after the load stands (2026-11-20: Decided's Undo was wiped). */
      if (state.open) return openRec(state.open);
      paint();
    });
  }
  /* A candidate removed in their time (hiring_retention) leaves their CV file
     queued; SQL cannot take a file out of Storage, so the part's console
     does, once a visit, quietly. */
  function sweepFiles() {
    state.swept = true;
    rpc('hiring_files_gone_list', {}).then(function (r) {
      var paths = ((r.data || {}).paths || []);
      if (!paths.length) return;
      db.storage.from(BUCKET).remove(paths).then(function (x) {
        if (x && x.error) return;
        rpc('hiring_files_gone_done', { p_paths: paths });
      }, function () {});
    });
  }
  function matches(c) {
    if (!state.find) return true;
    return [c.name, c.position, srcName(c.source)].join(' ').toLowerCase().indexOf(state.find) > -1;
  }
  /* The candidate's latest step on their page while it waits on the team
     (`hiring_step`, 2026-11-21): the list reads it in place of the stage,
     amber, until a colleague acts; the record's head keeps the stage, its
     card saying the step. */
  var STEP = { picked: 'Time chosen', none: 'New times requested', accepted: 'Offer accepted', signed: 'Contract signed', declined: 'Offer declined' };
  function chipOf(c, step) {
    return c.removed_at ? ['Removed', 'is-off'] : step && STEP[c.step] ? [STEP[c.step], 'is-warn'] : STAGE[c.stage] || STAGE.new;
  }
  function chip(c, step) {
    var st = chipOf(c, step);
    return '<span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>';
  }
  function paint() {
    var box = $('hirList');
    $('hirRec').hidden = true; box.hidden = false; $('hirBar').hidden = false;
    $('sectionHiring').classList.remove('is-candidate');
    if (!state.rows) return;
    var all = state.rows, rows = all.filter(matches);
    $('hirCount').textContent = !all.length ? '' : rows.length === all.length
      ? all.length + (all.length === 1 ? ' candidate' : ' candidates') : rows.length + ' of ' + all.length;
    if (!all.length) { UI.emptyLine(box, 'No candidates.', admin() ? 'Add candidate' : '', function () { openSheet(null); }); return; }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () { state.find = ''; $('hirFind').value = ''; paint(); });
      return;
    }
    box.innerHTML = '';
    var GRP = window.ADspaceGroup, filtered = rows.length !== all.length;
    /* A card a stage, what needs acting on first and what is finished last;
       a removed candidate in its own card, shut. */
    [['new', 'New'], ['invited', 'Invited'], ['interview', 'Interview'], ['offer', 'Offer'], ['pool', 'Talent pool'], ['hired', 'Hired'], ['closed', 'Closed'], ['removed', 'Removed']].forEach(function (g) {
      var mine = rows.filter(function (c) { return g[0] === 'removed' ? !!c.removed_at : !c.removed_at && c.stage === g[0]; });
      if (!mine.length) return;
      /* A card whose every row reads its heading's state says when each
         last moved instead, as Creators does; a card where a candidate's
         own step waits on the team (Time chosen) keeps the state. */
      var one = mine.every(function (c) { return chipOf(c, true)[0] === g[1]; });
      box.appendChild(GRP.section({
        route: 'hiring', key: g[0], name: g[1], count: mine.length,
        shut: !filtered && GRP.shut('hiring', g[0], g[0] === 'removed' || g[0] === 'closed'),
        table: function () {
          var table = GRP.table('svc-row hir-row', ['Candidate', 'Source', 'Owner', 'Added', one ? window.ADspaceWords.line.updated : 'State', '']);
          GRP.more(table, mine, 30, 'hiring', function (c) { return row(c, one); });
          return table;
        }
      }));
    });
  }
  function row(c, one) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'svc-row hir-row' + (c.removed_at ? ' is-off' : '') + (one ? ' is-upd' : '');
    var owners = (c.owners || []).join(', ');
    b.innerHTML = '<span class="svc-name"><b>' + esc(c.name) + '</b><small>' + esc([c.position, c.request_ref].filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="hir-src">' + esc(srcName(c.source)) + '</span>' +
      '<span class="hir-own' + (owners ? '' : ' is-none') + '">' + (owners ? esc(owners) : '<span class="muted">—</span>') + '</span>' +
      '<span class="hir-day">' + esc(day(c.created_at)) + '</span>' +
      '<span class="hir-state">' + (one ? window.ADspaceGroup.upd(c.removed_at || c.last_step_at || c.created_at) : chip(c, true)) + '</span>' +
      /* A phone's second line: the position, then the source, each kept whole. */
      '<span class="hir-line">' + [c.position, srcName(c.source), c.request_ref].filter(Boolean).map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') + '</span>' +
      '<span class="hir-go">' + CHEV + '</span>';
    b.addEventListener('click', function () { state.open = c.id; state.pane = 'overview'; setUrl(); openRec(c.id); });
    return b;
  }

  // ---- The record -----------------------------------------------------------
  function openRec(id) {
    var rec = $('hirRec');
    $('hirList').hidden = true; $('hirBar').hidden = true; rec.hidden = false;
    /* Team's strip steps away while a candidate is open, as for a colleague. */
    $('sectionHiring').classList.add('is-candidate');
    if (!state.rec || state.rec.id !== id) UI.skeleton(rec, 4);
    /* The voice screening is read again with the record (its Send follows the stage). */
    state.voiceFor = null;
    if (!state.rec || state.rec.id !== id) state.voice = undefined;
    return rpc('hiring_get', { p_id: id }).then(function (r) {
      if (state.open !== id) return;
      var d = r.data || {};
      if (r.error || d.error) {
        if (d.error === 'not-found') { state.open = null; state.rec = null; setUrl(); paint(); msg('hirMsg', 'This candidate no longer exists.', 'err'); return; }
        UI.failLine(rec, 'The candidate', said(r), function () { openRec(id); });
        return;
      }
      state.rec = d.candidate; state.role = d.role; state.hr = d.hr === true; state.people = d.people || []; state.events = d.events || [];
      readGate();
      /* The candidate's interviews, read beside the record; a refused read is
         said in its pane alone. */
      return rpc('hiring_interviews_of', { p_id: id }).then(function (q) {
        if (state.open !== id) return;
        var e = q.data || {};
        state.interviews = q.error || e.error ? null : (e.rows || []);
        return Promise.all([rpc('hiring_outcome_of', { p_id: id }), rpc('hiring_sheets_of', { p_id: id }), rpc('hiring_following', {})]).then(function (pair) {
          if (state.open !== id) return;
          /* Follow (ROLES AND ACCESS, 2026-12-09): a colleague at Hiring who
             is not this candidate's Owner or panel hears of them by choice. */
          state.following = Array.isArray(pair[2].data) && pair[2].data.indexOf(id) > -1;
          var o = pair[0], od = o.data || {}, sd = pair[1].data || {};
          state.outcome = o.error || od.error ? null : od;
          /* The interview sheets; a read that fails is said in its pane and
             the sheet stays shut, since its save replaces the whole row. */
          state.sheets = pair[1].error || sd.error ? null : (sd.sheets || []);
          if (!hrFull()) { state.docs = []; state.hire = null; paintRec(); return; }
          return rpc('hiring_docs_of', { p_id: id }).then(function (x) {
            if (state.open !== id) return;
            var xd = x.data || {};
            state.docs = x.error || xd.error ? null : (xd.rows || []);
            /* Make colleague (step E1): whether both documents are confirmed,
               or the colleague the candidate became. A read that fails
               leaves the card out. */
            return rpc('hiring_hire_state', { p_id: id }).then(function (h) {
              if (state.open !== id) return;
              var hd = h.data || {};
              state.hire = h.error || hd.error ? null : hd;
              paintRec();
            });
          });
        });
      });
    });
  }
  function linkOf(key) { return location.origin + '/careers/?k=' + key; }
  function fact(label, value, cls) {
    return '<div><dt>' + esc(label) + '</dt><dd' + (value ? (cls ? ' class="' + cls + '"' : '') : ' class="is-empty"') + '>' + (value || 'Not set') + '</dd></div>';
  }
  function paintRec() {
    var c = state.rec, rec = $('hirRec'), role = state.role, keeps = role === 'admin' || role === 'owner', hr = role === 'admin';
    if (!paneOk(state.pane)) state.pane = 'overview';
    var removed = !!c.removed_at;
    var meId = window.ADspaceAdmin && window.ADspaceAdmin.me && (window.ADspaceAdmin.me() || {}).id;
    var onIt = state.people.some(function (p) { return p.team_member_id === meId || p.id === meId; });
    var follow = hr && !removed && !onIt ? '<button class="kmenu-item" data-g="4" type="button" data-h="follow" role="menuitem">' + (state.following ? 'Unfollow' : 'Follow') + '</button>' : '';
    var menu = follow + (hr && !removed ? '<button class="kmenu-item" data-g="2" type="button" data-h="edit" role="menuitem">Edit</button>' +
        '<button class="kmenu-item" data-g="5" type="button" data-h="reset" role="menuitem">Reset link</button>' +
        /* HR closes a candidate who stopped answering, by hand alone (QR,
           7 Dec 2026): never closed by itself. */
        (c.stage !== 'hired' && c.stage !== 'closed' ? '<button class="kmenu-item" data-g="5" type="button" data-h="noreply" role="menuitem">' + REC.noreply + '</button>' : '') : '') +
      (role === 'admin' ? (removed ? '<button class="kmenu-item" data-g="5" type="button" data-h="restore" role="menuitem">Restore</button>' +
          '<button class="kmenu-item is-danger" data-g="6" type="button" data-h="delete" data-need="team.hiring:manage" role="menuitem">Delete</button>'
        : '<button class="kmenu-item is-danger" data-g="6" type="button" data-h="remove" role="menuitem">Remove</button>') : '');
    var cv = c.cv_path ? '<button class="linkbtn" type="button" data-h="cvfile">' + esc(c.cv_name || 'CV') + window.ADspaceIcons.glyph('chevron', 'ovgo-chev') + '</button>'
      : c.cv_url ? '<a class="plink" href="' + esc(window.ADspaceWords.absUrl(c.cv_url) || '#') + '" target="_blank" rel="noopener">' + FILE + '<span>Open CV</span></a>' : '';
    var url = c.link_key ? linkOf(c.link_key) : '';
    var ended = c.link_ends && Date.parse(c.link_ends) <= Date.now();
    var panes = {
      overview: '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Details</h4></div><dl class="ovfacts">' +
          (keeps ? fact('Email', esc(c.email)) + fact('Phone', c.phone ? esc(window.ADspaceAPI.phoneWord(c.phone)) : '') : '') + fact('Position', esc(c.position)) +
          fact('Source', esc(srcName(c.source))) + fact('Added', esc(day(c.created_at))) +
          /* The application's reference (ONE REQUEST REFERENCE, 2026-11-26). */
          (c.request_ref ? fact('Reference', esc(c.request_ref)) : '') + fact('CV', cv) +
          (keeps ? fact('Note', c.note ? esc(c.note) : '', 'is-pre') : '') + '</dl></section>' +
        (hr && !removed ? '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Candidate page</h4></div>' +
          '<dl class="ovfacts"><div><dt>State</dt><dd>' + (ended ? 'Link expired ' + esc(day(c.link_ends)) : 'Open until ' + esc(day(c.link_ends))) + '</dd></div></dl>' +
          (url && !ended ? '<div class="rec-linktools" data-page-link="careers"><div class="linkbox">' +
            '<input class="input readfield" id="hirLink" readonly aria-label="Candidate page link" value="' + esc(url) + '">' +
            '<button class="btn btn-icon" type="button" data-h="copy">' + COPY + '<span>Copy link</span></button>' +
            '<a class="btn btn-icon" href="' + esc(url) + '" target="_blank" rel="noopener">Preview ' + OUT + '</a>' +
            '</div></div>' : '') + '</section>' : ''),
      interview: '<div id="hirVoice">' + voicePart(c) + '</div>' + interviewPane(c, keeps && !removed && c.stage !== 'hired' && c.stage !== 'closed'),
      scores: scoresPane(c, keeps && !removed, hr && !removed) + '<div id="hirVoiceRes">' + voiceResults() + '</div>',
      offer: hrFull() ? hireCard() + docsPane(c, !removed) : '',
      people: '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">People</h4>' +
          (keeps && !removed ? '<button class="btn btn-sm" type="button" data-h="addperson">' + (hr ? 'Add colleague' : 'Add interviewer') + '</button>' : '') + '</div>' +
          (state.people.length ? '<div class="hir-people">' + state.people.map(personRow).join('') + '</div>' : '<p class="emptyline">No colleagues.</p>') + '</section>',
      activity: '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Activity</h4></div><div id="hirLog"></div></section>'
    };
    rec.innerHTML =
      '<button class="backlink" type="button" data-h="back">' + BACK + 'Back</button>' +
      '<div class="panel hir-headcard">' +
        '<div class="rec-id is-nomark hir-head">' +
          '<div class="rec-who"><div class="rec-name"><h2>' + esc(c.name) + '</h2></div><p class="rec-id-meta">' +
            [c.request_ref, c.position, srcName(c.source)].filter(Boolean).map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') +
            (role !== 'admin' ? ' · <span class="nb">' + esc(ROLE[role] || '') + '</span>' : '') + '</p></div>' +
          '<div class="rec-ctl">' + chip(c) +
            (menu ? '<span class="team-act"><button class="kmenu-btn" type="button" data-h="menu" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
              '<div class="kmenu" hidden>' + menu + '</div></span>' : '') +
          '</div></div></div>' +
      '<nav class="rectabs" id="hirTabs" role="tablist" aria-label="Candidate">' + panesFor(role).map(function (x) {
        var on = x[0] === state.pane;
        return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-pane="' + x[0] + '">' + esc(x[1]) + '</button>';
      }).join('') + '</nav>' +
      '<div class="msg" id="hirRecMsg"></div>' +
      '<div class="panel hir-body" data-swipe="hirTabs">' + panesFor(role).map(function (x) {
        return '<div class="readgroups hir-pane" data-pane="' + x[0] + '"' + (x[0] === state.pane ? '' : ' hidden') + '>' + panes[x[0]] + '</div>';
      }).join('') + '</div>';
    paintLog();
    if ($('hirScFail')) UI.failLine($('hirScFail'), 'The scores', '', function () { openRec(c.id); });
    if ($('hirShFail')) UI.failLine($('hirShFail'), 'The interview sheets', '', function () { openRec(c.id); });
    if ($('hirIvFail')) UI.failLine($('hirIvFail'), 'The interviews', '', function () { openRec(c.id); });
    if ($('hirDocFail')) UI.failLine($('hirDocFail'), 'The documents', '', function () { openRec(c.id); });
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(rec);
    if (window.ADspaceMenu && window.ADspaceMenu.tidy) Array.prototype.forEach.call(rec.querySelectorAll('.kmenu'), function (m) { window.ADspaceMenu.tidy(m); });
    /* The strip slides its thumb and fades the edge that has more beyond
       it on a narrow phone, as every record's strip does. */
    if ($('hirTabs') && window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('hirTabs'));
    wireRec();
    if ($('hirVsWait')) UI.skeleton($('hirVsWait'), 2);
    if (state.voiceFor !== c.id) loadVoice(c.id);
  }
  function personRow(p) {
    var hr = state.role === 'admin', acts = !state.rec.removed_at && (hr || (state.role === 'owner' && p.role === 'interviews'));
    return '<div class="hir-person" data-id="' + esc(p.id) + '"><span class="hir-person-who"><b>' + esc(p.name) + '</b>' +
      (p.designation ? '<small>' + esc(p.designation) + '</small>' : '') + '</span>' +
      '<span class="chip">' + esc(ROLE[p.role] || '') + '</span>' +
      (acts ? '<span class="team-act"><button class="kmenu-btn" type="button" data-h="menu" aria-label="More actions for ' + esc(p.name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" hidden>' + (hr ? '<button class="kmenu-item" data-g="2" type="button" data-h="role" data-id="' + esc(p.id) + '" role="menuitem">' +
          (p.role === 'owner' ? 'Make interviewer' : 'Make owner') + '</button>' : '') +
        '<button class="kmenu-item is-danger" data-g="6" type="button" data-h="unperson" data-id="' + esc(p.id) + '" role="menuitem">Remove</button></div></span>' : '') +
      '</div>';
  }
  /* ---- Interviews ---------------------------------------------------------
     An invitation of up to three times, all within the window setting (3
     days); the candidate chooses one on their page, or asks for others; the
     part or the Owner approves, a Google Meet booked on the shared calendar
     where it is online, and the candidate is emailed each step (HR-SPEC.md
     decision 2). */
  /* ---- Scores and the decision (step C) -------------------------------------
     Everyone on a candidate scores them against the position's scorecard
     (Standard for any other), 1 to 5 a criterion, with a recommendation; HR
     decides, Reopen the way back; the Owner recommends. */
  var REC = { proceed: 'Proceed', pool: 'Talent pool', not: 'Do not proceed', noreply: 'Close: no response' };
  var OUTCOME = { proceed: ['Proceed', 'is-ok'], pool: ['Talent pool', 'is-off'], not: ['Not proceed', 'is-off'], noreply: ['Closed: no response', 'is-off'] };
  var POOL = { asked: 'Waiting for the candidate to agree', yes: 'Agreed', no: 'Declined' };
  function scoresPane(c, keeps, decides) {
    var o = state.outcome;
    if (!o) return '<section class="readgroup"><div id="hirScFail"></div></section>';
    var crit = o.scorecard.criteria || [], out = o.outcome || {}, open = c.stage !== 'hired' && c.stage !== 'closed';
    var mine = o.scores.filter(function (x) { return x.mine; })[0];
    var sheets = state.sheets || [], mySheet = sheets.filter(function (x) { return x.mine; })[0], qs = sheetQs(c);
    /* A colleague's scores and their sheet are one card. */
    var people = [];
    o.scores.forEach(function (x) { people.push({ id: x.id, name: x.name, score: x }); });
    sheets.forEach(function (x) {
      var p = people.filter(function (y) { return y.id === x.id; })[0];
      if (p) p.sheet = x; else people.push({ id: x.id, name: x.name, sheet: x });
    });
    var decide = '';
    if (out.outcome) {
      var st = OUTCOME[out.outcome];
      decide = '<dl class="ovfacts">' + fact('Decision', '<span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>') +
        fact('Decided by', esc([out.by, out.at ? when(out.at) : ''].filter(Boolean).join(' · '))) +
        (out.note ? fact('Note', esc(out.note), 'is-pre') : '') +
        (out.outcome === 'pool' ? fact('Talent pool', esc(POOL[out.pool_consent] || '') + (out.pool_until ? ' · until ' + esc(day(out.pool_until)) : '')) : '') +
        (out.mail ? fact('Email', esc(MAIL[out.mail] || out.mail) + (out.mail_at ? ' · ' + esc(when(out.mail_at)) : ''), out.mail === 'sent' || out.mail === 'queued' ? '' : 'is-warn') : '') + '</dl>' +
        (decides ? '<div class="hir-iv-acts">' + ((out.outcome === 'pool' || out.outcome === 'not') && ['sent', 'queued', 'sending'].indexOf(out.mail) < 0
            ? '<button class="btn btn-sm" type="button" data-h="outmail" data-gate="email">Email candidate</button>' : '') +
          /* While its email is queued, Reopen is the decision's Undo, and
             says so (2026-11-28). */
          (c.stage !== 'hired' ? '<button class="btn btn-sm btn-quiet" type="button" data-h="reopen">' + (out.mail === 'queued' ? 'Undo' : 'Reopen') + '</button>' : '') + '</div>' : '');
    } else if (decides && open) {
      decide = decideButtons();
    } else decide = '<p class="emptyline">Not decided.</p>';
    /* Each criterion's average over every colleague's scores. */
    var avg = crit.map(function (k) {
      var v = o.scores.map(function (x) { return Number((x.scores || {})[k]); }).filter(function (n) { return n > 0; });
      return [k, v.length ? Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length * 10) / 10 : null];
    });
    /* Every interview missed is in sight when deciding (2026-11-26). */
    var missN = (state.interviews || []).filter(function (x) { return x.state === 'missed'; }).length;
    var head = '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">' + (!out.outcome && decides && open ? 'Decide the outcome' : 'Decision') + '</h4></div>' +
      (missN ? '<dl class="ovfacts">' + fact('Interviews missed', esc(missN)) + '</dl>' : '') +
      (!out.outcome && decides && open ? '<div id="hirDecVs">' + decVs() + '</div>' : '') + decide + '</section>';
    if (!state.sheets) return head + '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Interviews</h4></div><div id="hirShFail"></div></section>';
    return head +
      '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Interviews</h4>' +
        '<span class="readgroup-acts">' +
        (people.length && isAdminMe() && window.ADspaceHrForms ? '<button class="btn btn-sm" type="button" data-h="ivpdf">Download</button>' : '') +
        (open ? '<button class="btn btn-sm' + (mine || mySheet ? ' btn-quiet' : '') + '" type="button" data-h="score">Open sheet</button>' : '') + '</span></div>' +
      '<p class="hir-card-line">' + esc(o.scorecard.standard ? 'Standard scorecard' : o.scorecard.position + ' scorecard') + ' · 1 to 5 per criterion</p>' +
      (o.locked ? '<p class="hir-card-line">' + 'Save your scorecard to see your colleagues\' scores.' + '</p>' : '') +
      (people.length ? (o.scores.length ? '<dl class="ovfacts">' + avg.map(function (a) { return fact(a[0], a[1] == null ? '' : a[1].toFixed(1)); }).join('') + '</dl>' : '') +
        '<div class="hir-scores">' + people.map(function (p) {
          var x = p.score, sh = p.sheet || {}, a = sh.answers || {};
          var read = qs.filter(function (q) { return a[q[0]]; });
          return '<div class="hir-score"><div class="hir-iv-head"><b>' + esc(p.name) + '</b><span class="hir-iv-ctl">' +
            (sh.rating ? '<span class="hir-rating">' + esc(sh.rating) + '/10</span>' : '') +
            (x ? '<span class="hir-total">' + esc(Number(x.total).toFixed(1)) + '</span><span class="chip">' + esc(REC[x.recommend] || '') + '</span>' : '') +
            /* A colleague's sheet and scores are one card, taken off as
               one (2026-11-23, the user: "interview sheet couldnt be
               deleted"): one's own Removed with Undo, another's Deleted
               by HR, asked first (2026-11-29). */
            (open && ((x && x.mine) || sh.mine || state.role === 'admin') ? '<span class="team-act"><button class="kmenu-btn" type="button" data-h="menu" aria-label="More actions for ' + esc((x && x.mine) || sh.mine ? 'your interview sheet' : p.name + '\'s interview sheet') + '" aria-expanded="false">' + DOTS + '</button>' +
              '<div class="kmenu" hidden>' + ((x && x.mine) || sh.mine
                ? '<button class="kmenu-item is-danger" data-g="6" type="button" data-h="unsheet" role="menuitem">Remove</button>'
                : '<button class="kmenu-item is-danger" data-g="6" type="button" data-h="delsheet" data-id="' + esc(p.id) + '" data-name="' + esc(p.name) + '" role="menuitem">Delete</button>') + '</div></span>' : '') +
            '</span></div>' +
            (x ? '<p class="hir-card-line">' + crit.map(function (k) { return '<span class="nb">' + esc(k) + ' ' + esc((x.scores || {})[k] || '') + '</span>'; }).join(' · ') + '</p>' : '<p class="hir-card-line">Not scored</p>') +
            (x && x.note ? '<p class="hir-note">' + esc(x.note) + '</p>' : '') +
            (a.remarks ? '<p class="hir-note">' + esc(a.remarks) + '</p>' : '') +
            (read.length ? '<details class="iv-read"><summary>Interview sheet</summary><dl class="ovfacts iv-facts">' +
              read.map(function (q) { return fact(q[1], esc(a[q[0]]), 'is-pre'); }).join('') + '</dl></details>' : '') + '</div>';
        }).join('') + '</div>'
        : '<p class="emptyline">No interview sheets.</p>') + '</section>';
  }
  /* ---- The Interviewer's Sheet (2026-11-17) ----------------------------------
     The team's paper sheet, filled during the interview in a panel beside
     the record (the user: "it shouldnt be shown like a card, it should at
     least a slide window or so so the record could stay right"): a rating
     out of 10, internal remarks, MBTI and the sheet's questions, each saved
     as it is left (`hiring_sheet_save`); the scorecard and the
     recommendation at its foot, saved by Save (`hiring_score_save`). The
     keys are the database's `hiring_sheet_keys()` (tests/hiringsql.js). */
  /* The Interview Sheet as the paper reads it (js/hrforms.js): the
     decision, the averages, then each colleague's sheet and scores. */
  function isAdminMe() { var A = window.ADspaceAdmin; return Boolean(A && A.isAdmin && A.isAdmin()); }
  function sheetForm(c) {
    var o = state.outcome, out = o.outcome || {}, crit = o.scorecard.criteria || [], qs = sheetQs(c);
    var people = [];
    o.scores.forEach(function (x) { people.push({ id: x.id, name: x.name, score: x }); });
    (state.sheets || []).forEach(function (x) {
      var p = people.filter(function (y) { return y.id === x.id; })[0];
      if (p) p.sheet = x; else people.push({ id: x.id, name: x.name, sheet: x });
    });
    var sections = [{ h: 'Candidate', rows: [['Position', c.position], ['Email', c.email],
      ['Scorecard', o.scorecard.standard ? 'Standard scorecard' : o.scorecard.position + ' scorecard']] },
      { h: 'Decision', rows: out.outcome ? [['Decision', (OUTCOME[out.outcome] || [])[0]],
        ['Decided by', [out.by, out.at ? when(out.at) : ''].filter(Boolean).join(' · ')]].concat(out.note ? [['Note', out.note]] : [])
        : [['Decision', 'Not decided']] }];
    if (o.scores.length) sections.push({ h: 'Average scores', rows: crit.map(function (k) {
      var v = o.scores.map(function (x) { return Number((x.scores || {})[k]); }).filter(function (n) { return n > 0; });
      return [k, v.length ? (Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length * 10) / 10).toFixed(1) : ''];
    }) });
    people.forEach(function (p) {
      var x = p.score, sh = p.sheet || {}, a = sh.answers || {}, rows = [];
      if (sh.rating) rows.push(['Rating', sh.rating + ' of 10']);
      if (x) {
        rows.push(['Total', Number(x.total).toFixed(1)], ['Recommendation', REC[x.recommend] || '']);
        crit.forEach(function (k) { rows.push([k, (x.scores || {})[k] || '']); });
        if (x.note) rows.push(['Note', x.note]);
      }
      if (a.remarks) rows.push(['Remarks', a.remarks]);
      qs.forEach(function (q) { if (a[q[0]]) rows.push([q[1], a[q[0]]]); });
      sections.push({ h: p.name, rows: rows.length ? rows : [['Interview sheet', 'Not filled in']] });
    });
    return { title: 'Interview Sheet', who: c.name, ref: c.position || '', sections: sections };
  }
  function sheetQs(c) {
    return [['mbti', 'MBTI'], ['why_role', 'Why do you want the ' + (c.position || 'this') + ' role?'],
      ['about', 'Personal and family background'], ['academics', 'Academics and languages'], ['experience', 'Experience'],
      ['hobbies', 'Hobbies'], ['strengths', 'Strengths and weaknesses'],
      ['future', 'Where do you see yourself in the next 5 to 10 years?'], ['ambition', 'What is your ambition?'],
      ['company', 'What kind of company are you looking for?'], ['found', 'How did you find out about ' + AGENCY.trading_name + '?'],
      ['why_us', 'Why have you applied to ' + AGENCY.trading_name + '?'], ['why_hire', 'Why should ' + AGENCY.trading_name + ' hire you?'],
      ['others', 'Others'], ['general', 'General remarks']];
  }
  var iv = { dirty: false, saving: null, wired: false };
  function ivVals() {
    var a = {}, box = $('hivBody');
    Array.prototype.forEach.call(box.querySelectorAll('[data-q]'), function (el) {
      var v = String(el.value || '').trim();
      if (v) a[el.getAttribute('data-q')] = v;
    });
    var r = $('hivRating').value;
    return { rating: r ? Number(r) : null, answers: a };
  }
  /* The notes go as they are left; one save at a time, the last words
     sent once the one on its way answers. */
  function ivSave() {
    if (!iv.dirty || !state.rec) return iv.saving || Promise.resolve(true);
    if (iv.saving) return iv.saving.then(ivSave);
    iv.dirty = false;
    var v = ivVals(), c = state.rec;
    iv.saving = rpc('hiring_sheet_save', { p_id: c.id, p_rating: v.rating, p_answers: v.answers }).then(function (r) {
      iv.saving = null;
      var d = r.data || {};
      if (r.error || d.error) {
        iv.dirty = true;
        msg('hivMsg', d.error === 'too-long' ? 'Shorten ' + ((sheetQs(c).filter(function (q) { return q[0] === d.field; })[0] || [0, 'the remarks'])[1]) + ' to ' + (d.field === 'mbti' ? '20' : '2,000') + ' characters.'
          : said(r), 'err');
        return false;
      }
      $('hivSaved').textContent = 'Saved ' + window.ADspaceClock.clock(d.updated_at || new Date().toISOString());
      return true;
    });
    return iv.saving;
  }
  /* The voice screening's ratings on the questions that inform a criterion
     (VOICE SCORECARD LINK): Voice screening: 4/5 on Q2. Advice beside the
     score, never the score. */
  function voiceSaid(o, k) {
    var v = (o.voice || {})[k];
    if (!v || !v.length) return '';
    return 'Voice screening: ' + v.map(function (x) { return 'question ' + x.q + ', ' + x.rating + ' of 5'; }).join(', ');
  }
  function score() {
    var c = state.rec, o = state.outcome, sh = $('hivSheet');
    if (!sh || !o || !state.sheets) return;
    var mine = o.scores.filter(function (x) { return x.mine; })[0] || {};
    var ms = (state.sheets || []).filter(function (x) { return x.mine; })[0] || {}, ans = ms.answers || {};
    var crit = o.scorecard.criteria || [];
    var area = function (k, label, rows, note) {
      var id = 'hivQ_' + k;
      return '<div class="field"><label class="field-label" for="' + id + '">' + esc(label) + '</label>' +
        (k === 'mbti' ? '<input class="input" id="' + id + '" data-q="mbti" maxlength="20" autocomplete="off" spellcheck="false" value="' + esc(ans.mbti || '') + '">'
          : '<textarea class="input" id="' + id + '" data-q="' + k + '" rows="' + (rows || 2) + '"' + (note ? ' aria-describedby="' + id + 'N"' : '') + '>' + esc(ans[k] || '') + '</textarea>') +
        (note ? '<p class="iv-note" id="' + id + 'N">' + esc(note) + '</p>' : '') + '</div>';
    };
    var opts = function (n, val, first) {
      var h = '<option value="">' + first + '</option>';
      for (var i = 1; i <= n; i++) h += '<option value="' + i + '"' + (String(val) === String(i) ? ' selected' : '') + '>' + i + '</option>';
      return h;
    };
    $('hivCtx').textContent = [c.name, c.position, c.request_ref].filter(Boolean).join(' · ');
    $('hivBody').innerHTML =
      '<section class="qcard"><h3 class="qcard-title">Assessment</h3><div class="iv-fields">' +
        '<div class="field"><label class="field-label" for="hivRating">Rating (out of 10)</label><select class="select" id="hivRating">' + opts(10, ms.rating, 'Choose') + '</select></div>' +
        area('remarks', 'Internal remarks', 3) + '</div></section>' +
      '<section class="qcard"><h3 class="qcard-title">Questions</h3><div class="iv-fields">' +
        sheetQs(c).map(function (q) { return area(q[0], q[1], q[0] === 'general' ? 3 : 2); }).join('') + '</div></section>' +
      (crit.length ? '<section class="qcard"><h3 class="qcard-title">Scores</h3><p class="hir-card-line">' +
        esc((o.scorecard.standard ? 'Standard scorecard' : o.scorecard.position + ' scorecard') + ' · 1 is weak and 5 is strong') + '</p><div class="iv-fields">' +
        crit.map(function (k, n) {
          var vsay = voiceSaid(o, k);
          return '<div class="field"><label class="field-label" for="hivC' + n + '">' + esc(k) + '</label><select class="select" id="hivC' + n + '" data-c="' + esc(k) + '" data-seg data-seg-value' +
            (vsay ? ' aria-describedby="hivC' + n + 'V"' : '') + '>' +
            opts(5, mine.scores ? mine.scores[k] : '', '–') + '</select>' +
            (vsay ? '<p class="iv-note" id="hivC' + n + 'V">' + esc(vsay) + '</p>' : '') + '</div>';
        }).join('') +
        '<div class="field"><label class="field-label" for="hivRec">Recommendation</label><select class="select" id="hivRec" data-seg data-seg-value>' +
          [['proceed', 'Proceed'], ['pool', 'Talent pool'], ['not', 'Do not proceed']].map(function (x) {
            return '<option value="' + x[0] + '"' + ((mine.recommend || 'proceed') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
          }).join('') + '</select></div></div></section>' : '');
    if (window.ADspaceForm && ADspaceForm.segment) Array.prototype.forEach.call($('hivBody').querySelectorAll('select[data-seg]'), function (el) { ADspaceForm.segment(el); });
    msg('hivMsg', '');
    $('hivSaved').textContent = ms.updated_at ? 'Saved ' + window.ADspaceClock.clock(ms.updated_at) : '';
    iv.dirty = false;
    if (!iv.wired) {
      iv.wired = true;
      var notes = function (e) { if (e.target.closest('[data-q]') || e.target.id === 'hivRating') iv.dirty = true; };
      $('hivBody').addEventListener('input', notes);
      $('hivBody').addEventListener('change', function (e) { notes(e); if (iv.dirty) ivSave(); });
      $('hivCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('hivClose').addEventListener('click', function () { $('hivCancel').click(); });
      $('hivSave').addEventListener('click', ivDone);
    }
    window.ADspaceSheet.show(sh, { opener: document.querySelector('#hirRec [data-h="score"]'), onClose: function () {
      /* Words still being typed are kept as the panel shuts. */
      var reread = iv.dirty || iv.saved, done = iv.saved;
      iv.saved = false;
      ivSave().then(function () {
        if (!reread || !state.rec || state.rec.id !== c.id) return;
        state.pane = 'scores';
        openRec(c.id).then(function () { if (done) msg('hirRecMsg', 'Saved.', 'ok'); });
      });
    } });
  }
  function ivDone() {
    var c = state.rec, o = state.outcome, b = $('hivSave');
    var mine = o.scores.filter(function (x) { return x.mine; })[0] || {};
    var sel = Array.prototype.slice.call($('hivBody').querySelectorAll('select[data-c]'));
    var chosen = sel.filter(function (el) { return el.value; });
    if (chosen.length && chosen.length < sel.length) {
      var gap = sel.filter(function (el) { return !el.value; })[0];
      msg('hivMsg', 'Choose a score for ' + gap.getAttribute('data-c') + '.', 'err');
      return;
    }
    b.disabled = true;
    iv.dirty = true;
    ivSave().then(function (ok) {
      if (!ok) { b.disabled = false; return; }
      if (!chosen.length) { b.disabled = false; iv.saved = true; window.ADspaceSheet.close(); return; }
      var sc = {};
      sel.forEach(function (el) { sc[el.getAttribute('data-c')] = Number(el.value); });
      rpc('hiring_score_save', { p_id: c.id, p_scores: sc, p_recommend: $('hivRec').value, p_note: mine.note || null }).then(function (r) {
        b.disabled = false;
        var d = r.data || {};
        if (d.error === 'incomplete') { msg('hivMsg', 'Choose a score for ' + d.criterion + '.', 'err'); return; }
        if (r.error || d.error) { msg('hivMsg', said(r), 'err'); return; }
        iv.saved = true;
        window.ADspaceSheet.close();
      });
    });
  }
  /* The window before a decision's email goes: Settings, Undo before
     sending (`send_undo_seconds`, 60; the user, 2026-11-28: one minute,
     its Undo in sight the whole while). */
  function undoMs() {
    /* Settings' range, 10 to 300 seconds, as the database holds it. */
    var s = Number(window.ADspaceMoney.setting('send_undo_seconds')) || 0;
    return Math.min(300, Math.max(10, s)) * 1000;
  }
  function mailCancelled(q) { return q && bridge.mailCancel ? bridge.mailCancel(q) : Promise.resolve(''); }
  function mailBar(c, secs) { return window.ADspaceWords.line.sendsIn('Outcome email to ' + c.name, secs || undoMs() / 1000); }
  var MEET_KEPT = ' The Google Meet could not be removed from the shared calendar. Remove it there.';
  /* Every candidate email hiring-mail sends from here: a refusal said where
     it happened; true once sent, its queue where it waits. */
  function hMail(body, own) {
    return fnCall('hiring-mail', body).then(function (x) {
      if (x.error) { msg('hirRecMsg', (own && own[x.error]) || SAID[x.error] || said({ data: x }), x.error === 'unknown' ? 'warn' : 'err'); return false; }
      return x.queued ? { queued: x.queued } : !x.skipped;
    });
  }
  /* An email sent by hand asks first, showing it as it will go
     (PREVIEW BEFORE SEND, 2026-12-06): hiring-mail's own prepare, template
     and renderer, nothing filed or sent until Send. A step's own email is
     automatic and goes without. */
  function mailAsk(body, send) {
    var c = state.rec || {};
    window.ADspaceConfirm.ask({ title: 'Email ' + (c.name || 'the candidate') + '?', go: 'Send', wait: true,
      mail: function (get, host) {
        window.ADspaceMailView.render(host, { fn: 'hiring-mail', body: body }, function (code) { return SAID[code] || ''; });
      } }, function () { return send().then(function () { return ''; }); });
  }
  function outcomeMail(id, hand) { return hMail({ candidateId: id || state.rec.id, kind: 'outcome', byHand: Boolean(hand) }); }
  function decide(o) {
    var c = state.rec, mails = o === 'pool' || o === 'not';
    var body = { proceed: c.name + ' moves to Offer. The offer will be prepared in the next step.',
      pool: c.name + ' will be asked on their page to agree to ' + AGENCY.trading_name + ' keeping their application. If they do not agree, their details will be deleted.',
      not: c.name + '\'s application will be closed. Their details will be deleted after the period set in Settings (Closed candidates kept).',
      noreply: c.name + '\'s application will be closed, as no response was received. ' + 'No email will be sent. Their details will be deleted after the period set in Settings (Closed candidates kept).' }[o];
    var f = [{ name: 'note', label: 'Note', rows: 2, required: false, placeholder: 'Optional', note: 'Seen by the team only.' }];
    if (mails) f = f.concat(mailFields(o, true));
    window.ADspaceConfirm.ask({ title: o === 'noreply' ? 'Close application?' : REC[o] + '?', go: o === 'noreply' ? 'Close application' : REC[o], tone: o === 'not' || o === 'noreply' ? 'warn' : '', wait: true, body: body, fields: f },
    function (v) {
      /* The decision first, then the Google Meets of the interviews it
         cancelled (the review of 2026-11-24: removed first, a refused
         decision left an interview with no meeting). The decision's email
         is queued in the database, which sends it once Undo's minute
         passes (`hiring_outcome_mail_queue`, sent by hiring-mail's drain
         every five minutes), so a tab shut meanwhile still sends it and
         Undo cancels it; the bar names the email for the whole minute and
         the decision card keeps Undo while it is queued. */
      return rpc('hiring_decide', { p_id: c.id, p_outcome: o, p_note: String(v.note || '').trim() || null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        var wait = mails && mailWanted(o, v);
        return Promise.all((d.meets || []).map(function (id) { return fnCall('meet-create', { interviewId: id, action: 'delete' }); })).then(function (offs) {
          var kept = offs.some(function (m) { return m && m.error; });
          /* Undo send (2026-11-28): the decision's email is queued by
             hiring-mail in the one queue every email a colleague sends
             waits in, going once its window passes; Undo reopens the
             decision and cancels it (a reopened decision's email is never
             sent), so a tab shut meanwhile still sends it. */
          return (wait ? fnCall('hiring-mail', { candidateId: c.id, kind: 'outcome' }) : Promise.resolve({})).then(function (qd) {
            var queued = wait && qd && !qd.error ? qd.queued || null : null, handled = Boolean(wait && qd && !qd.error);
            var winMs = queued ? (Number(queued.seconds) || 60) * 1000 : 0;
            state.pane = 'scores';
            load().then(function () {
              msg('hirRecMsg', (queued && !mailOff(o) ? 'Decided. The candidate will be emailed.' : 'Decided.') +
                (kept ? MEET_KEPT : '') + (wait && !handled ? ' The email was not sent. Use Email candidate to send it.' : ''),
                kept || (wait && !handled) ? 'warn' : 'ok');
              if (bridge.undoHere) bridge.undoHere(queued ? mailBar(c, queued.seconds) : o === 'noreply' ? OUTCOME.noreply[0] + '.' : 'Decided: ' + REC[o] + '.', function () {
                return mailCancelled(queued).then(function (why) {
                  if (why) { msg('hirRecMsg', why, 'err'); return; }
                  return rpc('hiring_decide', { p_id: c.id, p_outcome: 'reopen', p_note: null }).then(function (x) {
                    if (x.error || (x.data && x.data.error)) { msg('hirRecMsg', said(x), 'err'); return; }
                    return openRec(c.id).then(function () { msg('hirRecMsg', queued ? window.ADspaceWords.line.mailUndone : 'Undone.', 'ok'); });
                  });
                });
              }, $('hirRecMsg'), winMs);
              /* The record is read again once the email is due, and a minute
                 on (the drain is woken every minute), so an open tab shows it
                 sent; nothing is sent from here. */
              if (queued) [winMs + 3000, winMs + 65000].forEach(function (ms) {
                setTimeout(function () {
                  var r0 = state.rec;
                  if (r0 && r0.id === c.id && (((state.outcome || {}).outcome || {}).mail || 'queued') === 'queued') load();
                }, ms);
              });
            });
            return '';
          });
        });
      });
    });
  }

  var IV_STATE = { invited: ['Waiting for the candidate', 'is-warn'], picked: ['Time chosen', 'is-warn'], none: ['New times requested', 'is-warn'],
    confirmed: ['Confirmed', 'is-ok'], cancelled: ['Cancelled', 'is-off'], expired: ['Expired', 'is-off'], missed: ['Did not attend', 'is-off'] };
  var MAIL = { sent: 'Emailed', unknown: 'Not confirmed', failed: 'Not emailed', queued: 'Queued', sending: 'Sending', cancelled: 'Cancelled' };
  /* Interview completed (Interview held, 2026-11-20; renamed 2026-11-26): a
     confirmed interview once it has taken place, its decision date while no
     decision is made. Did not attend (2026-11-26) stays as it was marked. */
  var HELD = ['Interview completed', 'is-ok'];
  function undecided() { return state.rec && state.rec.stage === 'interview'; }
  function when(iso) { return window.ADspaceClock.date(iso) + ', ' + window.ADspaceClock.clock(iso); }
  /* A time the candidate or the team waits on (an interview, a reply-by, a
     decision date) carries its weekday: 21 Nov 2026 (Saturday), 10:00am
     (`ADspaceClock.due`, 2026-11-20); a history time never does. */
  function due(iso) { return window.ADspaceClock.due(iso); }
  /* ---- Voice screening (VOICE SCREENING, release 1, 2026-11-29) -----------
     HR sends it at New, by hand; read on the Scores tab. Each screening's
     state, the advisory score, the English assessment, the answers and the
     transcript; a written move by a health declaration said here alone,
     never on a list, a score or an export (docs/rules/hiring.md). */
  var VS_STATE = { sent: ['Sent', 'is-warn'], calling: ['In a call', 'is-warn'], done: ['Completed', 'is-ok'], written: ['Answered in writing', 'is-off'],
    cancelled: ['Cancelled', 'is-off'], ended: ['Application closed', 'is-off'], expired: ['Expired', 'is-off'],
    /* Release 3: the candidate declined the recording's consent; HR decides. */
    declined: ['Declined recording consent', 'is-danger'] };
  var VS_WHY = { 'no-mic': 'No microphone', dropped: 'The call ended early twice', cap: 'This month\'s voice minutes have been used',
    off: 'Voice screening was not available', timeout: 'The call result did not arrive in time' };
  /* The last technical fault, while the candidate is asked to try again (release 3). */
  var VS_TROUBLE = { 'no-mic': 'No microphone', dropped: 'The call ended early twice', cap: 'This month\'s voice minutes have been used',
    off: 'Voice screening was not available', timeout: 'The call result did not arrive in time' };
  /* The latest round declined the recording: the decision preselects Do not
     proceed, never decided by itself (release 3). */
  function vsDeclined() {
    var rows = (state.voice && state.voice.rows) || [];
    return Boolean(rows[0] && rows[0].state === 'declined');
  }
  function decVs() { return vsDeclined() ? '<dl class="ovfacts">' + fact('Voice screening', 'Declined recording consent') + '</dl>' : ''; }
  function decideButtons() {
    var no = vsDeclined();
    return '<div class="hir-decide"><button class="btn btn-sm' + (no ? ' btn-go' : '') + '" type="button" data-h="decide" data-o="not">Do not proceed</button>' +
      '<button class="btn btn-sm" type="button" data-h="decide" data-o="pool">Keep in talent pool</button>' +
      '<button class="btn btn-sm' + (no ? '' : ' btn-go') + '" type="button" data-h="decide" data-o="proceed">Proceed</button></div>';
  }
  var VS_ENG = [['fluency', 'Fluency'], ['clarity', 'Clarity'], ['grammar', 'Grammar and vocabulary'], ['comprehension', 'Comprehension']];
  function loadVoice(id) {
    state.voiceFor = id; state.voice = undefined;
    return rpc('voice_screens_of', { p_candidate: id }).then(function (r) {
      if (state.open !== id) return;
      var d = r.data || {};
      state.voice = r.error || d.error ? null : d;
      state.voiceErr = r.error || d.error ? r : null;
      paintVoice();
    });
  }
  function paintVoice() {
    var box = $('hirVoice');
    if (!state.rec) return;
    if ($('hirVoiceRes')) $('hirVoiceRes').innerHTML = voiceResults();
    /* The decision's preselection follows the latest round (release 3). */
    var no = vsDeclined();
    if ($('hirDecVs')) $('hirDecVs').innerHTML = decVs();
    Array.prototype.forEach.call(document.querySelectorAll('.hir-decide [data-o]'), function (x) {
      var o = x.getAttribute('data-o');
      if (o !== 'pool') x.classList.toggle('btn-go', o === (no ? 'not' : 'proceed'));
    });
    if (!box) return;
    box.innerHTML = voicePart(state.rec);
    if ($('hirVsWait')) UI.skeleton($('hirVsWait'), 2);
    if ($('hirVsFail')) UI.failLine($('hirVsFail'), 'The voice screening', said(state.voiceErr), function () { loadVoice(state.rec.id); });
    if (window.ADspaceMenu && window.ADspaceMenu.tidy) Array.prototype.forEach.call(box.querySelectorAll('.kmenu'), function (m) { window.ADspaceMenu.tidy(m); });
    wireVoice(box);
  }
  function mins(secs) { var m = Math.floor((secs || 0) / 60), s2 = (secs || 0) % 60; return m + ':' + (s2 < 10 ? '0' : '') + s2; }
  function englishOf(x) {
    var e = x.english || {}, w = (x.set && x.set.weights) || {}, tw = 0, sum = 0;
    VS_ENG.forEach(function (k) { if (e[k[0]] > 0 && w[k[0]] >= 0) { sum += e[k[0]] * w[k[0]]; tw += w[k[0]]; } });
    return tw ? Math.round(sum / tw * 10) / 10 : null;
  }
  function voicePart(c) {
    if (state.voice === undefined) return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Voice screening</h4></div><div id="hirVsWait"></div></section>';
    if (!state.voice) return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Voice screening</h4></div><div id="hirVsFail"></div></section>';
    var v = state.voice, rows = v.rows || [];
    return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Voice screening</h4>' +
        (v.can_send ? '<button class="btn btn-sm' + (rows.length ? ' btn-quiet' : '') + '" type="button" data-v="send">' + window.ADspaceIcons.glyph('send') + 'Send screening</button>' : '') + '</div>' +
      (rows.length ? '<div class="hir-ivs">' + rows.map(function (x, n) { return vsCard(x, rows.length - n); }).join('') + '</div>'
        : '<p class="emptyline">' + (c.stage === 'new' && v.has_set === false ? 'No question sets.' : 'No voice screening.') + '</p>') + '</section>';
  }
  function vsCard(x, round) {
    var st = VS_STATE[x.state] || VS_STATE.sent;
    var menu = (x.state === 'sent' || x.state === 'declined') && state.role !== 'interviews' ? '<span class="team-act"><button class="kmenu-btn" type="button" data-v="menu" aria-label="More actions for the voice screening" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" hidden><button class="kmenu-item" data-g="5" type="button" data-v="cancel" data-id="' + esc(x.id) + '" role="menuitem">Cancel</button></div></span>' : '';
    return '<div class="hir-iv' + (st[1] === 'is-off' && x.state !== 'written' ? ' is-off' : '') + '"><div class="hir-iv-head"><b>Screening ' + esc(round) + '</b>' +
        '<span class="hir-iv-ctl"><span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>' + menu + '</span></div>' +
      '<dl class="ovfacts">' +
        fact('Sent', esc([x.sent_by ? whoIs(x.sent_by_id, x.sent_by) : '', when(x.sent_at)].filter(Boolean).join(' · '))) +
        (x.mail || x.state === 'sent' ? fact('Email', esc(MAIL[x.mail || 'failed'] || x.mail) + (x.mail_at ? ' · ' + esc(when(x.mail_at)) : '') +
          (state.role !== 'interviews' && x.mail !== 'sent' && x.state === 'sent' ? ' <button class="btn btn-sm btn-quiet" type="button" data-v="mail" data-gate="email" data-id="' + esc(x.id) + '">' + window.ADspaceIcons.glyph('mail') + 'Email candidate</button>' : '')) : '') +
        (x.due_at && (x.state === 'sent' || x.state === 'expired' || x.state === 'declined') ? fact('Complete by', esc(due(x.due_at))) : '') +
        (x.state === 'declined' && x.declined_at ? fact('Declined', esc(when(x.declined_at))) : '') +
        (x.state === 'sent' && x.trouble && VS_TROUBLE[x.trouble] ? fact('Problem', esc(VS_TROUBLE[x.trouble]) +
          (x.troubles > 1 ? ' · ' + esc(x.troubles) + ' times' : '') + (x.trouble_at ? ' · ' + esc(when(x.trouble_at)) : '')) : '') +
        fact('Questions', esc((x.set && (x.set.name || x.set.position)) || '') + ' · version ' + esc((x.set && x.set.version) || '')) +
        (x.state === 'written' && VS_WHY[x.why] ? fact('Reason', esc(VS_WHY[x.why])) : '') +
      '</dl></div>';
  }
  /* Scores: finished rounds' results, read by everyone on the candidate
     (docs/rules/hiring.md). */
  function voiceResults() {
    var v = state.voice;
    if (!v) return '';
    var rows = v.rows || [], done = rows.map(function (x, n) { return [x, rows.length - n]; }).filter(function (p) {
      var x = p[0]; return x.score != null || x.summary || x.english || x.initiative || (x.answers || []).length || x.transcript || x.health;
    });
    if (!done.length) return '';
    return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Voice screening results</h4></div><div class="hir-ivs">' +
      done.map(function (p) { return vsResult(p[0], p[1]); }).join('') + '</div></section>';
  }
  function vsResult(x, round) {
    return '<div class="hir-iv"><div class="hir-iv-head"><b>Screening ' + esc(round) + '</b>' +
        '<span class="hir-iv-ctl"><span class="chip-state ' + (VS_STATE[x.state] || VS_STATE.done)[1] + '">' + esc((VS_STATE[x.state] || VS_STATE.done)[0]) + '</span></span></div>' +
      vsFacts(x) + '</div>';
  }
  /* A round's results as one list (its answers too, so every row keeps
     its gap), the transcript folded after it. */
  function vsFacts(x) {
    var eng = englishOf(x), e = x.english || {};
    /* Each answer under its question, the agent's rating beside it; a
       question the call never reached, Not completed (the wrap-up,
       2026-12-01). */
    var answers = (x.answers || []).map(function (a) {
      if (a.source === 'unreached') return fact(a.question, 'Not completed');
      return fact(a.question, [a.answer ? esc(a.answer) : '', a.rating ? 'Rated ' + esc(a.rating) + ' of 5' : ''].filter(Boolean).join(' · '), 'is-pre');
    }).join('');
    var transcript = x.transcript && x.transcript.length ? '<details class="fmore"><summary>Transcript</summary><dl class="ovfacts">' + x.transcript.map(function (t) {
      return fact(t.role === 'agent' ? 'Interviewer' : 'Candidate', esc(t.text), 'is-pre');
    }).join('') + '</dl></details>' : '';
    return '<dl class="ovfacts">' + (x.health ? fact('Reason', 'Health reason declared') : '') +
        (x.at_limit ? fact('Written answers', 'Submitted when the time ran out') : '') +
        (x.calls ? fact('Calls', esc(x.calls) + ' · ' + esc(mins(x.seconds)) + ' in total') : '') +
        (x.score != null ? fact('Advisory score', esc(x.score) + ' of 5') : '') +
        (eng != null ? fact('English', esc(eng) + ' of 5 · ' + VS_ENG.filter(function (k) { return e[k[0]]; }).map(function (k) {
          return '<span class="nb">' + esc(k[1]) + ' ' + esc(e[k[0]]) + '</span>'; }).join(' · ')) : '') +
        (e.comment ? fact('English note', esc(e.comment), 'is-pre') : '') +
        (x.initiative ? fact('Initiative and engagement', esc(x.initiative) + ' of 5' + (x.initiative_comment ? ' · ' + esc(x.initiative_comment) : ''), 'is-pre') : '') +
        (x.name_given ? fact('Name given', esc(x.name_given) + (x.name_match === false ? '<br><span class="msg err">Does not match the name on the application</span>' : '')) : '') +
        summaryFacts(x.summary) +
        /* The recording: HR's alone, a five-minute link at Play (release 3). */
        (x.recording ? fact('Recording', '<span id="hirVsRec' + esc(x.id) + '"><button class="btn btn-sm btn-quiet" type="button" data-v="play" data-id="' + esc(x.id) + '">' +
          window.ADspaceIcons.glyph('play') + 'Play recording</button></span>') : x.recording_gone_at ? fact('Recording', 'Deleted ' + esc(day(x.recording_gone_at))) : '') +
        (x.transcript_gone_at ? fact('Transcript', 'Deleted ' + esc(day(x.transcript_gone_at))) : '') +
      answers + '</dl>' + transcript;
  }
  /* The summary's labelled parts, a row each (docs/rules/hiring.md). */
  var SUM_LABEL = /(^|[.!?]|\n)\s*([A-Z][A-Za-z&'\-]*(?: [A-Za-z&'\-]+){0,3}):(?!\d)\s*/g;
  function summaryParts(s) {
    s = String(s || '');
    var out = [], m, label = 'Summary', from = 0;
    SUM_LABEL.lastIndex = 0;
    while ((m = SUM_LABEL.exec(s))) {
      var text = s.slice(from, m.index + m[1].length).replace(/^\s+|\s+$/g, '');
      if (text) out.push([label, text]);
      label = m[2]; from = SUM_LABEL.lastIndex;
    }
    var last = s.slice(from).replace(/^\s+|\s+$/g, '');
    if (last) out.push([label, last]);
    return out;
  }
  function summaryFacts(s) {
    return summaryParts(s).map(function (p) { return fact(p[0], esc(p[1]), 'is-pre'); }).join('');
  }
  /* Play recording (release 3), on Scores however its pane was drawn: a
     five-minute link from sign-download, played in place. */
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#hirVoiceRes [data-v="play"]') : null;
    if (!b || b.disabled) return;
    b.disabled = true;
    var sid = b.getAttribute('data-id');
    fnCall('sign-download', { voice: sid }).then(function (d) {
      var host = $('hirVsRec' + sid);
      if (!d.url || !host) { b.disabled = false; msg('hirRecMsg', 'The recording could not be opened. Try again.', 'err'); return; }
      host.innerHTML = '<audio controls autoplay preload="none" src="' + esc(d.url) + '" aria-label="Voice screening recording"></audio>';
    });
  });
  function whoIs(id, name) { return bridge.whoIs ? bridge.whoIs(id, name) : name; }
  function vsMail(id) { return hMail({ screenId: id, kind: 'screen', byHand: true }); }
  function wireVoice(box) {
    var c = state.rec;
    Array.prototype.forEach.call(box.querySelectorAll('[data-v]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var k = b.getAttribute('data-v');
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          shutMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
          return;
        }
        shutMenus();
        if (k === 'send') {
          /* HR chooses the set (the suggested one first) and Complete by:
             prefilled, never fixed, never before today. */
          var v0 = state.voice || {}, vs = v0.sets || [], sug = v0.suggested, today = window.ADspaceClock.today();
          window.ADspaceConfirm.ask({ title: 'Send screening?', go: 'Send screening', wait: true,
            body: 'The voice screening will open on ' + c.name + '\'s candidate page, and ' + c.name + ' will be emailed.',
            fields: [{ name: 'set', label: 'Questions', value: sug || (vs[0] && vs[0].id) || '', choices: vs.map(function (x) {
                return [x.id, x.name + (x.id === sug ? ' (suggested)' : '')];
              }) },
              { name: 'due', label: 'Complete by', type: 'date', value: v0.due_default || today, min: today, max: v0.due_max || '', required: true,
                note: 'Ends at 11:59pm, ' + window.ADspaceClock.PLACE + ' time.' }],
            check: function (v) { return !v.due || v.due < today || (v0.due_max && v.due > v0.due_max) ? SAID['bad-due'] : ''; } }, function (v) {
            return rpc('voice_screen_send', { p_candidate: c.id, p_set: v.set || null, p_due: v.due }).then(function (r) {
              if (r.error || (r.data || {}).error) return said(r);
              /* The ask waits for the email too, so the card reads its outcome. */
              return vsMail(r.data.id).then(function () { hLogged(c.id); return loadVoice(c.id); }).then(function () { return ''; });
            });
          });
        }
        if (k === 'mail') {
          var sid = b.getAttribute('data-id');
          mailAsk({ screenId: sid, kind: 'screen', byHand: true }, function () {
            return vsMail(sid).then(function () { hLogged(c.id); loadVoice(c.id); });
          });
        }
        if (k === 'cancel') {
          var id = b.getAttribute('data-id');
          rpc('voice_screen_cancel', { p_id: id }).then(function (r) {
            if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
            hLogged(c.id);
            loadVoice(c.id).then(function () {
              if (bridge.undoHere) bridge.undoHere('Voice screening cancelled.', function () {
                return rpc('voice_screen_cancel', { p_id: id, p_undo: true }).then(function (u) {
                  if (u.error || (u.data || {}).error) msg('hirRecMsg', said(u), 'err');
                  loadVoice(c.id);
                });
              }, $('hirRecMsg'));
            });
          });
        }
      });
    });
  }
  /* The history reads the step once the record is read again. */
  function hLogged(id) {
    return rpc('hiring_get', { p_id: id }).then(function (r) {
      var d = r.data || {};
      if (state.open !== id || r.error || d.error) return;
      state.events = d.events || []; paintLog();
    });
  }
  function interviewPane(c, can) {
    if (state.interviews == null) return '<section class="readgroup"><div id="hirIvFail"></div></section>';
    var open = state.interviews.filter(function (i) { return i.state !== 'cancelled'; })[0];
    var invite = can && (!open || open.state === 'none' || open.state === 'confirmed' || open.state === 'expired' || open.state === 'missed');
    return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Interviews</h4>' +
      (invite ? '<button class="btn btn-sm' + (open ? ' btn-quiet' : '') + '" type="button" data-h="invite">' + (!open ? 'Invite' : open.state === 'expired' ? 'Invite again' : 'Send new times') + '</button>' : '') + '</div>' +
      (state.interviews.length ? '<div class="hir-ivs">' + state.interviews.map(function (i) { return ivCard(i, can); }).join('') + '</div>'
        : '<p class="emptyline">No interviews.</p>') + '</section>';
  }
  function ivCard(i, can) {
    var st = i.held_at ? HELD : IV_STATE[i.state] || IV_STATE.invited, live = can && i.state !== 'cancelled' && i.state !== 'expired' && i.state !== 'missed';
    var times = (i.slots || []).map(function (t, n) {
      var chosen = i.picked === n + 1;
      return '<li' + (chosen ? ' class="is-on"' : '') + '><span class="nb">' + esc(due(t)) + '</span>' + (chosen ? ' <span class="chip">Chosen</span>' : '') + '</li>';
    }).join('');
    var mail = function (k, label) { var v = i[k + '_mail']; return v ? fact(label, esc(MAIL[v] || v) + ' · ' + esc(when(i[k + '_mail_at'])), v === 'sent' ? '' : 'is-warn') : ''; };
    var acts = '';
    if (live && i.state === 'picked') acts += '<button class="btn btn-sm btn-go" type="button" data-h="ivapprove" data-id="' + esc(i.id) + '">Approve</button>';
    if (live && i.state === 'confirmed' && i.mode === 'online' && !i.meeting_link) acts += '<button class="btn btn-sm btn-go" type="button" data-h="ivmeet" data-gate="meet" data-id="' + esc(i.id) + '">Create Google Meet</button>';
    /* Once its time has begun: Interview completed, or Did not attend
       (2026-11-26, the user: "interview flow ok"). */
    if (live && i.state === 'confirmed' && !i.held_at && i.picked && Date.parse(i.slots[i.picked - 1]) <= Date.now() && undecided())
      acts += '<button class="btn btn-sm btn-go" type="button" data-h="ivheld" data-id="' + esc(i.id) + '">Interview completed</button>' +
        '<button class="btn btn-sm" type="button" data-h="ivmissed" data-id="' + esc(i.id) + '">Did not attend</button>';
    if (live && i.held_at && i.decide_by && undecided()) {
      acts += '<button class="btn btn-sm" type="button" data-h="ivmove" data-id="' + esc(i.id) + '">Change decision date</button>';
      if (!mailHeld(i.held_mail)) acts += '<button class="btn btn-sm" type="button" data-h="ivmail" data-gate="email" data-kind="' + (i.decide_moved ? 'moved' : 'held') + '" data-id="' + esc(i.id) + '">Email candidate</button>';
    }
    /* A time changed whose email did not go (2026-11-22): Email candidate
       sends the time change by hand; else the confirmation, as before. */
    if (live && i.state === 'confirmed' && !i.held_at && (i.meeting_link || i.mode === 'office') && !mailHeld(i.confirm_mail))
      acts += i.moved_from && i.reschedule_mail
        ? '<button class="btn btn-sm" type="button" data-h="ivmail" data-gate="email" data-kind="rescheduled" data-id="' + esc(i.id) + '">Email candidate</button>'
        : '<button class="btn btn-sm" type="button" data-h="ivmail" data-kind="confirm" data-id="' + esc(i.id) + '">Email confirmation</button>';
    /* A confirmed interview cancelled (2026-11-20): Email candidate where
       its cancellation did not go, while no newer interview was sent. */
    if (can && i.state === 'cancelled' && i.approved_at && (i.cancel_mail === 'failed' || i.cancel_mail === 'unknown') && state.interviews[0] === i)
      acts += '<button class="btn btn-sm" type="button" data-h="ivmail" data-gate="email" data-kind="cancelled" data-id="' + esc(i.id) + '">Email candidate</button>';
    if (live && i.state === 'invited' && !mailHeld(i.invite_mail))
      acts += '<button class="btn btn-sm" type="button" data-h="ivmail" data-kind="invite" data-id="' + esc(i.id) + '">Email invitation</button>';
    var menu = live && !i.held_at ? '<span class="team-act"><button class="kmenu-btn" type="button" data-h="menu" aria-label="More actions for interview ' + i.round + '" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" hidden>' + (i.state === 'picked' || i.state === 'confirmed'
        ? '<button class="kmenu-item" data-g="2" type="button" data-h="ivtime" data-id="' + esc(i.id) + '" role="menuitem">Change interview time</button>' : '') +
      '<button class="kmenu-item" data-g="5" type="button" data-h="ivcancel" data-id="' + esc(i.id) + '" role="menuitem">Cancel</button></div></span>' : '';
    return '<div class="hir-iv' + (i.state === 'cancelled' || i.state === 'missed' ? ' is-off' : '') + '"><div class="hir-iv-head"><b>Interview ' + esc(i.round) + '</b>' +
        '<span class="hir-iv-ctl"><span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>' + menu + '</span></div>' +
      '<dl class="ovfacts">' +
        fact(i.picked ? 'Times offered' : 'Times', '<ul class="hir-times">' + times + '</ul>') +
        (i.moved_from && i.state === 'confirmed' && !i.held_at ? fact('Previous time', esc(due(i.moved_from))) : '') +
        fact('Length', esc(i.minutes) + ' minutes') +
        ((i.state === 'invited' || i.state === 'expired') && i.reply_by ? fact('Reply by', esc(due(i.reply_by))) : '') +
        fact('Where', i.mode === 'online' ? (i.meeting_link ? '<a class="plink" href="' + esc(i.meeting_link) + '" target="_blank" rel="noopener"><span>Google Meet</span></a>' : 'Google Meet') : 'At the office') +
        (i.note ? fact('Note to the candidate', esc(i.note), 'is-pre') : '') +
        (i.candidate_note ? fact('Candidate\'s note', esc(i.candidate_note), 'is-pre') : '') +
        fact('Invited by', esc([i.invited_by, when(i.invited_at)].filter(Boolean).join(' · '))) +
        (i.approved_at ? fact('Approved by', esc([i.approved_by, when(i.approved_at)].filter(Boolean).join(' · '))) : '') +
        (i.held_at ? fact('Marked completed by', esc([i.held_by, when(i.held_at)].filter(Boolean).join(' · '))) : '') +
        (i.missed_at ? fact('Marked by', esc([i.missed_by, when(i.missed_at)].filter(Boolean).join(' · '))) : '') +
        (i.held_at && i.decide_by && undecided() ? fact('Decision by', esc(due(i.decide_by))) : '') +
        (i.held_at && i.decide_note && undecided() ? fact('Decision date note', esc(i.decide_note), 'is-pre') : '') +
        mail('invite', 'Invitation') + mail('confirm', 'Confirmation') + mail('reschedule', 'Time change') + mail('cancel', 'Cancellation') + mail('held', 'Decision date') +
      '</dl>' + (acts ? '<div class="hir-iv-acts">' + acts + '</div>' : '') + '</div>';
  }

  /* ---- Offers and contracts (step D; HR-SPEC.md decisions 4, 5, 10) ------
     A document a card: its reference, where it stands and its next step.
     The salary is set, read and drawn only behind the master code and a
     caution step (`hiring_unlock`, the token kept 15 minutes in this page's
     memory alone); never shown in a fact, a line or the history. */
  var DOC_WORD = { offer: 'Employment Offer', contract: 'Employment Contract' };
  var DOC_STATE = { draft: ['Draft', 'is-off'], sent: ['Sent', 'is-warn'], withdrawn: ['Withdrawn', 'is-off'], declined: ['Declined', 'is-off'],
    signed: ['Signed', 'is-warn'], confirmed: ['Confirmed', 'is-ok'], void: ['Void', 'is-off'] };
  var DOC_SAID = {
    'not-offer': 'Choose Proceed on the Scores tab first.', 'offer-first': 'Confirm the Employment Offer first.',
    'exists': 'This candidate already has this document. Open the existing one.', 'not-draft': 'This document has been sent and can no longer be edited.',
    'no-pay': 'Set the salary first.', 'bad-type': 'Choose the employment type.', 'bad-position': 'Choose a position.', 'bad-probation': 'Enter a probation of 0 to 12 months.',
    'bad-reply': 'Enter 1 to 14 days to reply.', 'bad-start': 'Enter the commencement date.', 'bad-end': 'Enter an end date after the commencement date.',
    'bad-scope': 'Enter the scope.', 'bad-duties': 'Enter the nature of works.', 'bad-basic': 'Enter the basic salary.',
    'bad-probation-pay': 'Enter the salary during probation, or leave it empty.', 'code-needed': 'Enter the master code again.',
    'wrong-code': 'The master code is incorrect.', 'locked': 'Too many attempts. Please try again in 15 minutes.',
    'no-code': 'The master code is not set up yet. Please contact an admin.', 'not-sent': 'This document is no longer waiting on the candidate. Refresh the page.',
    'not-signed': 'This document has not been signed.', 'bad-note': 'Enter a reason.', 'bad-date': 'Choose a date from the day it was sent to today.',
    'bad-file': 'Upload the signed copy as a PDF.', 'bad-stamp': 'Enter the stamp certificate number as printed.', 'bad-state': 'This document has changed. Refresh the page.',
    'bad-serial': 'Type the reference exactly as shown.', 'expired': 'The days to reply have passed. Replace the document instead.',
    'replaced': 'The earlier document has already been replaced. Refresh the page.', 'gone': 'This document no longer exists.', 'not-confirmed': 'Confirm the document first.',
    'bad-sha': 'The sealed copy could not be saved. Please try again.'
  };
  function docSaid(r) { var k = r && r.data && r.data.error; return DOC_SAID[k] || said(r); }
  function docOf(b) { var id = b.getAttribute('data-id'); return (state.docs || []).filter(function (d) { return d.id === id; })[0] || {}; }
  /* Make colleague (step E1, the mockups approved 2026-11-17): once the
     offer and the contract are both confirmed, the part makes the candidate
     a colleague; then the card names the colleague and opens their record. */
  function hireCard() {
    var h = state.hire;
    if (!h) return '';
    if (h.made && h.member) {
      var m = h.member;
      return '<section class="readgroup hir-hire"><div class="readgroup-head"><h4 class="fsec-h">Colleague</h4>' +
        '<button class="btn btn-sm" type="button" data-h="openmember">Open record' + window.ADspaceIcons.glyph('chevron', 'ovgo-chev') + '</button></div>' +
        '<dl class="ovfacts">' + fact('Name', esc(m.name)) + fact('Employee ID', esc(m.staff_code || '')) + fact('Company email', esc(m.email || '')) +
        fact('First day', esc(day(m.first_day))) + fact('Welcome Kit', esc(m.welcomed_at ? 'Acknowledged ' + day(m.welcomed_at) : 'Not acknowledged')) + '</dl></section>';
    }
    if (!h.ready || !h.may) return '';
    return '<section class="readgroup hir-hire"><div class="readgroup-head"><h4 class="fsec-h">Next step</h4>' +
      '<button class="btn btn-sm btn-primary" type="button" data-h="makecolleague">Make colleague</button></div>' +
      '<p class="hir-hire-line">' + esc(state.rec.name) + ' will become a colleague with a sign-in, a Welcome Kit and an onboarding checklist.</p></section>';
  }
  var HIRE_SAID = {
    'bad-email': 'Enter a valid email address.', 'bad-role': 'Choose a user group.', 'bad-staff': 'Enter an Employee ID of 3 to 8 letters or digits.',
    'bad-department': 'Choose a department.', 'bad-position': 'Choose a position.', 'bad-day': 'Choose the first day.',
    'bad-dm': 'Choose a direct manager.', 'not-ready': 'Confirm the offer and the contract first.',
    'team-access': 'You do not have permission to add a colleague. Please ask an admin.', 'refused': 'The colleague could not be added. Please ask an admin.',
    taken: { email: 'This email address is used by another colleague. Enter another email address.', staff_code: 'This Employee ID is used by another colleague. Enter another Employee ID.',
      name: 'A colleague already has this name. Change the candidate\'s name on Edit first.' }
  };
  function makeColleague() {
    Promise.all([team(), db.from('team_roles').select('slug, name, is_admin, position').order('position').then(function (r) { if (r.error) throw r.error; return r.data || []; }),
      window.ADspaceAdmin.jobLists()])
      .then(function (x) { askColleague(x[0], x[1], x[2].positions); })
      .catch(function () { msg('hirRecMsg', 'The colleagues could not be loaded. Please try again.', 'err'); });
  }
  /* A Position field: Settings › People › Positions (2026-12-08), the
     active ones and the one held, preselected by its id. */
  function posChoices(list, keep) {
    return [['', 'Choose a position']].concat((list || []).filter(function (x) { return x.active || x.id === keep; })
      .map(function (x) { return [x.id, x.name]; }));
  }
  function askColleague(list, groups, positions) {
    var c = state.rec, h = state.hire || {}, t = h.terms || {};
    var A = window.ADspaceAdmin || {}, F = window.ADspaceForm;
    /* An admin group is offered to an admin alone, as Add member does. */
    var roles = groups.filter(function (r) { return !r.is_admin || (A.isAdmin && A.isAdmin()); }).map(function (r) { return [r.slug, r.name]; });
    var depts = (A.depts ? A.depts() : []).filter(function (d) { return d.active !== false; }).map(function (d) { return [d.id, d.name]; });
    var people = list.slice().sort(F && F.sequence ? F.sequence('staff_code') : undefined)
      .map(function (m) { return [m.id, F && F.named ? F.named(m.staff_code, m.name) : m.name]; });
    var invite = may('team.invite', 'work');
    var fields = [
      { name: 'email', label: 'Company email', type: 'email', placeholder: 'email@' + window.ADSPACE_CONFIG.examples.domain },
      { name: 'staff', label: 'Employee ID', placeholder: 'AD001', half: true },
      { name: 'role', label: 'Role', choices: [['', 'Choose a role']].concat(roles), value: '' },
      { name: 'dept', label: 'Department', choices: [['', 'Choose a department']].concat(depts), value: '', half: true },
      { name: 'pos', label: 'Position', choices: posChoices(positions, t.position_id || c.position_id), value: t.position_id || c.position_id || '' },
      { name: 'day', label: 'First day', type: 'date', value: t.start || '', half: true },
      { name: 'dm', label: 'Direct manager', choices: [['', 'Choose a colleague']].concat(people), value: '' }];
    if (invite) fields.push({ name: 'invite', label: 'Send invitation email', tick: true });
    window.ADspaceConfirm.ask({ title: 'Make colleague', body: c.name + ' will be added to Team.', go: 'Make colleague', wait: true, fields: fields,
      check: function (v) {
        if (!window.ADspaceWords.emailOk(String(v.email || '').trim())) return 'Enter a valid email address.';
        if (!/^[A-Za-z0-9]{3,8}$/.test(String(v.staff || '').trim())) return HIRE_SAID['bad-staff'];
        if (!v.role) return HIRE_SAID['bad-role'];
        if (!v.dept) return HIRE_SAID['bad-department'];
        if (!v.pos) return HIRE_SAID['bad-position'];
        if (!v.day) return HIRE_SAID['bad-day'];
        if (!v.dm) return HIRE_SAID['bad-dm'];
        return '';
      } },
    function (v) {
      var email = String(v.email || '').trim().toLowerCase();
      return rpc('hiring_make_colleague', { p_id: c.id, p_values: { email: email, staff_code: String(v.staff || '').trim().toUpperCase(), role: v.role,
        department: v.dept, position_id: v.pos, first_day: v.day, dm: v.dm } }).then(function (r) {
        var d = r.data || {};
        if (d.error === 'taken') return HIRE_SAID.taken[d.field] || HIRE_SAID.taken.email;
        if (d.error === 'refused') return 'You do not have permission to add a colleague to this group. Please ask an admin.';
        if (r.error || d.error) return HIRE_SAID[d.error] || said(r);
        var after = Promise.resolve('');
        if (v.invite === 'on' && invite) {
          after = API.invokeFn('invite-member', { email: email, name: c.name }).then(function (x) {
            if (x.error) return ' The invitation could not be sent. Send it from their record.';
            return (x.data || {}).sent === false ? '' : ' Invitation sent to ' + email + '.';
          }).catch(function () { return ' The invitation could not be sent. Send it from their record.'; });
        }
        after.then(function (more) {
          state.pane = 'offer';
          load().then(function () { return openRec(c.id); }).then(function () { msg('hirRecMsg', c.name + ' is now a colleague.' + more, more && /could not/.test(more) ? 'warn' : 'ok'); });
        });
        return '';
      });
    });
  }
  function openMember() {
    var h = state.hire || {}, id = h.member && h.member.id;
    if (!id) return;
    state.open = null; state.rec = null; state.pane = 'overview';
    $('hirRec').hidden = true; $('sectionHiring').classList.remove('is-candidate');
    /* The new colleague's record, in Team (HIRING SECTION, 2026-12-09). */
    history.pushState(null, '', '/admin/?s=team&member=' + encodeURIComponent(id));
    if (window.ADspaceTeam && window.ADspaceTeam.fromUrl) window.ADspaceTeam.fromUrl();
    if (bridge.show) bridge.show('team');
    window.ADspaceChrome.scrollTo(0);
  }
  function docsPane(c, can) {
    if (state.docs == null) return '<section class="readgroup"><div id="hirDocFail"></div></section>';
    var live = function (k) { return state.docs.some(function (d) { return d.kind === k && ['draft', 'sent', 'signed', 'confirmed'].indexOf(d.state) >= 0; }); };
    var newOffer = can && c.stage === 'offer' && !live('offer');
    var newContract = can && c.stage === 'offer' && !live('contract') && state.docs.some(function (d) { return d.kind === 'offer' && d.state === 'confirmed'; });
    var head = '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Offer and contract</h4>' +
      (newOffer ? '<button class="btn btn-sm" type="button" data-h="docnew" data-kind="offer">New offer</button>' : '') +
      (newContract ? '<button class="btn btn-sm" type="button" data-h="docnew" data-kind="contract">New contract</button>' : '') + '</div>';
    if (!state.docs.length) return head + '<p class="emptyline">' + (c.stage === 'offer' ? 'No documents.' : 'Choose Proceed on the Scores tab first.') + '</p></section>';
    return head + '<div class="hir-ivs">' + state.docs.map(function (d) { return docCard(d, can); }).join('') + '</div></section>';
  }
  function docCard(d, can) {
    var st = DOC_STATE[d.state] || DOC_STATE.draft, t = d.terms || {}, part = admin(), id = ' data-id="' + esc(d.id) + '"';
    var label = d.state === 'sent' && d.expired ? ['Expired', 'is-off'] : st;
    var acts = '', items = [];
    var item = function (g, h, words, red) { items.push('<button class="kmenu-item' + (red ? ' is-danger' : '') + '" data-g="' + g + '" type="button" data-h="' + h + '"' + id + ' role="menuitem">' + words + '</button>'); };
    if (can) {
      if (d.state === 'draft') {
        if (part) acts += '<button class="btn btn-sm" type="button" data-h="docpay"' + id + '>' + (d.pay_set ? 'Change salary' : 'Set salary') + '</button>';
        if (part) acts += '<button class="btn btn-sm" type="button" data-h="docpreview"' + id + '>Preview PDF</button>';
        acts += '<button class="btn btn-sm btn-go" type="button" data-h="docsend"' + id + '>Send</button>';
        item(2, 'docedit', 'Edit'); item(6, 'docdelete', 'Delete', true);
      }
      if (d.state === 'sent') {
        if (part) acts += '<button class="btn btn-sm" type="button" data-h="docpreview"' + id + '>Preview PDF</button>';
        if (!d.expired && !mailHeld(d.mail)) acts += '<button class="btn btn-sm" type="button" data-h="docmail" data-gate="email"' + id + '>Email candidate</button>';
        item(4, 'docmark', 'Mark signed'); item(2, 'docreplace', 'Replace'); if (!d.expired) item(5, 'docwithdraw', 'Withdraw');
      }
      if (d.state === 'withdrawn') {
        if (!d.expired) acts += '<button class="btn btn-sm" type="button" data-h="docrestore"' + id + '>Restore</button>';
        item(4, 'docmark', 'Mark signed'); item(2, 'docreplace', 'Replace');
      }
      if (d.state === 'declined') item(2, 'docreplace', 'Replace');
      if (d.state === 'signed') {
        acts += '<button class="btn btn-sm" type="button" data-h="docback"' + id + '>Send back</button>';
        if (part) acts += '<button class="btn btn-sm btn-go" type="button" data-h="docconfirm"' + id + '>Confirm</button>';
        item(2, 'docreplace', 'Replace');
      }
      if (d.state === 'confirmed') acts += '<button class="btn btn-sm" type="button" data-h="docseal"' + id + '>Download</button>';
      if (d.state === 'confirmed' && (d.confirm_mail === 'failed' || d.confirm_mail === 'unknown'))
        acts += '<button class="btn btn-sm" type="button" data-h="docconfirmmail" data-gate="email"' + id + '>Email candidate</button>';
      if (d.signed && d.signed.has_scan) item(1, 'docscan', 'Open signed copy');
      if (d.state !== 'draft') item(1, 'docrecord', 'Show document record');
      if (part && ['sent', 'withdrawn', 'declined', 'signed', 'confirmed'].indexOf(d.state) >= 0) item(6, 'docvoid', 'Void', true);
      if (part && d.state === 'void') item(6, 'docdelete', 'Delete', true);
    }
    var menu = items.length ? '<span class="team-act"><button class="kmenu-btn" type="button" data-h="menu" aria-label="More actions for ' + esc(DOC_WORD[d.kind]) + '" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" hidden>' + items.join('') + '</div></span>' : '';
    var signed = d.signed ? (d.signed.via === 'online' ? esc(d.signed.name || '') + ' · ' + esc(when(d.signed_at)) + ' · Code confirmed' :
      (d.signed.via === 'scan' ? 'By scan' : 'On paper') + (d.signed.on ? ' · ' + esc(day(d.signed.on)) : '')) : '';
    return '<div class="hir-iv' + (d.state === 'void' ? ' is-off' : '') + '"><div class="hir-iv-head"><b>' + esc(DOC_WORD[d.kind]) +
        (d.serial ? ' <span class="nb hir-doc-ref">' + esc(d.serial) + '</span>' : '') + '</b>' +
        '<span class="hir-iv-ctl"><span class="chip-state ' + label[1] + '">' + esc(label[0]) + '</span>' + menu + '</span></div>' +
      '<dl class="ovfacts">' +
        (state.rec && state.rec.request_ref ? fact('Application', esc(state.rec.request_ref)) : '') +
        fact('Position', esc(t.position || '')) + fact('Employment', esc(t.type_name || '')) +
        fact('Commencement', esc(day(t.start))) + (t.end ? fact('End of contract', esc(day(t.end))) : '') +
        fact('Probation', t.probation_months ? esc(t.probation_months) + ' month' + (t.probation_months === 1 ? '' : 's') : 'None') +
        fact('Salary', d.pay_set ? 'Set' : '', d.pay_set ? '' : 'is-warn') +
        (d.state === 'draft' ? fact('Days to reply', esc(t.reply_days || '')) : '') +
        (d.sent_at ? fact('Sent', esc([d.sent_by, when(d.sent_at)].filter(Boolean).join(' · '))) : '') +
        (d.state === 'sent' ? fact(d.expired ? 'Expired' : 'Reply by', esc(d.expired ? when(d.reply_by) : due(d.reply_by))) : '') +
        (d.mail ? fact('Email', esc(MAIL[d.mail] || d.mail) + ' · ' + esc(when(d.mail_at)), d.mail === 'sent' ? '' : 'is-warn') : '') +
        (d.returned_note && d.state === 'sent' ? fact('Sent back', esc(d.returned_note), 'is-pre') : '') +
        (signed ? fact(d.kind === 'offer' ? 'Accepted' : 'Signed', signed) : '') +
        (d.state === 'declined' ? fact('Declined', esc(when(d.answered_at)) + (d.decline_note ? ' · ' + esc(d.decline_note) : '')) : '') +
        (d.confirmed_at ? fact('Confirmed', esc([d.confirmed_by, when(d.confirmed_at)].filter(Boolean).join(' · '))) : '') +
        (d.confirm_mail ? fact('Confirmation email', esc(MAIL[d.confirm_mail] || d.confirm_mail) + ' · ' + esc(when(d.confirm_mail_at)), d.confirm_mail === 'sent' ? '' : 'is-warn') : '') +
        (d.stamp_no ? fact('Stamp certificate', esc(d.stamp_no)) : '') +
        (d.sealed_at ? fact('Sealed', esc(when(d.sealed_at))) : '') +
        (d.void_note ? fact('Void', esc(d.void_note)) : '') +
      '</dl>' + (acts ? '<div class="hir-iv-acts">' + acts + '</div>' : '') + '</div>';
  }
  /* The employment types offered at hiring: the one list (`ADspaceAPI.lists`). */
  function docSheet(d, kind) {
    Promise.all([API.lists(), window.ADspaceAdmin.jobLists()]).then(function (x) {
      docSheetWith(d, kind, x[0].employment_types.filter(function (e) { return e.offered; }), x[1].positions);
    }).catch(function () { msg('hirRecMsg', 'The employment types or positions could not be loaded. Please try again.', 'err'); });
  }
  function docSheetWith(d, kind, types, positions) {
    var needsEnd = function (key) { return types.some(function (e) { return e.key === key && e.needs_end; }); };
    var c = state.rec, k = d ? d.kind : kind, t = (d && d.terms) || {};
    var last = (state.docs || []).filter(function (x) { return x.kind === 'offer' && x.terms; })[0];
    if (!d && k === 'contract' && last) t = Object.assign({}, last.terms, { reply_days: 7 });
    var f = [
      { name: 'position', label: 'Position', choices: posChoices(positions, t.position_id || c.position_id), value: t.position_id || c.position_id || '' },
      { name: 'type', label: 'Employment', choices: types.map(function (e) { return [e.key, e.name]; }), value: t.type || (types[0] && types[0].key) },
      { name: 'start', label: 'Commencement', type: 'date', value: t.start || '', half: true, required: true },
      { name: 'end', label: 'End of contract', type: 'date', value: t.end || '', required: false, note: 'Contract and internship only.' },
      { name: 'probation', label: 'Probation (months)', type: 'number', value: t.probation_months == null ? 3 : t.probation_months, half: true },
      { name: 'reply', label: 'Days to reply', type: 'number', value: t.reply_days || (k === 'offer' ? 3 : 7) }
    ];
    if (k === 'offer') f.push({ name: 'scope', label: 'Job scope', value: t.scope || '', required: true });
    else {
      f.push({ name: 'duties', label: 'Nature of works', rows: 3, value: t.duties || '', required: true });
      f.push({ name: 'place', label: 'Place of employment', value: t.place || '', required: false, note: 'Leave empty for the registered office.' });
    }
    window.ADspaceConfirm.ask({ title: (d ? 'Edit ' : 'New ') + (k === 'offer' ? 'offer' : 'contract'), go: d ? 'Save' : 'Create', wait: true, fields: f,
      check: function (v) {
        if (!v.position) return 'Choose a position.';
        if (!v.start) return DOC_SAID['bad-start'];
        if (needsEnd(v.type) && (!v.end || v.end <= v.start)) return DOC_SAID['bad-end'];
        return '';
      } },
    function (v) {
      var terms = { position_id: v.position, type: v.type, start: v.start, end: v.end || null, probation_months: Number(v.probation) || 0,
        reply_days: Number(v.reply) || 0, scope: v.scope, duties: v.duties, place: v.place };
      return rpc('hiring_doc_save', { p_candidate: c.id, p_doc: d ? d.id : null, p_kind: k, p_terms: terms, p_expected: d ? d.updated_at : null }).then(function (r) {
        var x = r.data || {};
        if (r.error || x.error) return docSaid(r);
        state.pane = 'offer';
        openRec(c.id).then(function () { msg('hirRecMsg', d ? 'Saved.' : 'Draft created. Set the salary, then send it.', 'ok'); });
        return '';
      });
    });
  }
  /* The master code, then the caution step; the token held 15 minutes in
     this page alone (never stored). */
  var unlockAt = 0, unlockTok = '';
  function unlocked() {
    if (unlockTok && Date.now() - unlockAt < 14 * 60000) return Promise.resolve(unlockTok);
    return new Promise(function (resolve) {
      window.ADspaceConfirm.ask({ title: 'Enter the master code', go: 'Unlock', wait: true,
        body: 'Enter the master code to see the salary.',
        field: { name: 'code', label: 'Master code', type: 'password', required: true } },
      function (v) {
        return rpc('hiring_unlock', { p_code: v.code }).then(function (r) {
          var x = r.data || {};
          if (r.error || x.error) return x.error === 'wrong-code' ? 'The master code is incorrect. ' + x.left + ' attempts left.' : docSaid(r);
          unlockTok = x.token; unlockAt = Date.now();
          setTimeout(function () { resolve(unlockTok); }, 0);
          return '';
        });
      });
    }).then(function (tok) {
      return new Promise(function (resolve) {
        window.ADspaceConfirm.ask({ title: 'Sensitive information follows', body: 'Proceed with caution.', go: 'Continue' }, function () { resolve(tok); });
      });
    });
  }
  function payOf(d, tok) {
    return rpc('hiring_doc_pay_get', { p_doc: d.id, p_token: tok }).then(function (r) {
      var x = r.data || {};
      if (r.error || x.error) { if (x.error === 'code-needed') unlockTok = ''; throw new Error(docSaid(r)); }
      unlockAt = Date.now();
      return x;
    });
  }
  function docPay(d, b) {
    unlocked().then(function (tok) {
      return payOf(d, tok).then(function (p) {
        var prob = Number((d.terms || {}).probation_months) || 0;
        var f = [{ name: 'basic', label: 'Basic salary per month (' + AGENCY.currency_sign + ')', type: 'number', value: p.basic == null ? '' : p.basic, required: true }];
        if (prob) f.push({ name: 'probation', label: 'During probation per month (' + AGENCY.currency_sign + ')', type: 'number', value: p.probation == null ? '' : p.probation, required: false, note: 'Leave empty if it is the same as the basic salary.' });
        window.ADspaceConfirm.ask({ title: 'Salary', go: 'Save', wait: true, fields: f,
          check: function (v) { return Number(v.basic) > 0 ? '' : DOC_SAID['bad-basic']; } },
        function (v) {
          return rpc('hiring_doc_pay_set', { p_doc: d.id, p_basic: Number(v.basic), p_probation: v.probation === '' || v.probation == null ? null : Number(v.probation), p_token: tok }).then(function (r) {
            if (r.error || (r.data || {}).error) return docSaid(r);
            unlockAt = Date.now();
            openRec(state.rec.id).then(function () { msg('hirRecMsg', 'Saved.', 'ok'); });
            return '';
          });
        });
      });
    }).catch(function (e) { msg('hirRecMsg', e && e.message ? e.message : 'The request failed. Please try again.', 'err'); });
  }
  function docInfo(d) {
    var c = state.rec, me = bridge.me ? bridge.me() : {};
    return { kind: d.kind, serial: d.serial, sent_at: d.sent_at, terms: d.terms, name: c.name, signed: null,
      signatory: { name: d.sent_by || (me && me.name) || '', designation: d.sent_role || '' } };
  }
  function docPreview(d, b) {
    var tab = window.ADspaceDocs.previewTab ? window.ADspaceDocs.previewTab() : null;
    var info = docInfo(d);
    wordingOf(d).then(function (w) { info.wording = w; return unlocked(); }).then(function (tok) { return payOf(d, tok); }).then(function (p) {
      return window.ADspaceHrDocs.bytes(info, p, { draft: d.state === 'draft' });
    }).then(function (bytes) {
      return window.ADspaceDocs.save(new Blob([bytes], { type: 'application/pdf' }), window.ADspaceHrDocs.fileName(d), tab);
    }).catch(function (e) { if (tab && tab.close) try { tab.close(); } catch (x) {} msg('hirRecMsg', e && e.message ? e.message : 'The document could not be generated. Please try again.', 'err'); });
  }
  function docMail(d, hand) { return hMail({ docId: d.id, kind: 'doc', byHand: Boolean(hand) }); }
  /* The candidate told that the document was confirmed (2026-11-20): its
     name and reference, never its terms. */
  function confirmedMail(d, hand) { return hMail({ docId: d.id, kind: 'confirmed', byHand: Boolean(hand) }, { 'not-confirmed': DOC_SAID['not-confirmed'] }); }
  function docSend(d, b) {
    var c = state.rec;
    window.ADspaceConfirm.ask({ title: 'Send ' + DOC_WORD[d.kind] + '?', go: 'Send', wait: true,
      body: AGENCY.trading_name + ' will email ' + c.name + ' at ' + c.email + '. Their page asks for a code before it shows the document. The email does not include the salary.',
      fields: mailFields(d.returned_note ? 'doc_again' : 'doc', false, 'the ' + DOC_WORD[d.kind]) },
    function () {
      return rpc('hiring_doc_send', { p_doc: d.id }).then(function (r) {
        var x = r.data || {};
        if (r.error || x.error) return docSaid(r);
        docMail(d).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Sent.'); }); });
        return '';
      });
    });
  }
  function docWithdraw(d, back) {
    var c = state.rec;
    rpc('hiring_doc_withdraw', { p_doc: d.id, p_restore: back }).then(function (r) {
      if (r.error || (r.data || {}).error) { msg('hirRecMsg', docSaid(r), 'err'); return; }
      openRec(c.id).then(function () {
        if (!back && bridge.undoHere) bridge.undoHere('Withdrawn.', function () {
          return rpc('hiring_doc_withdraw', { p_doc: d.id, p_restore: true }).then(function () { openRec(c.id); });
        }, $('hirRecMsg'));
      });
    });
  }
  /* A PDF picked and stored in the candidate's private folder; answers its
     path. */
  function pickPdf(label) {
    return new Promise(function (resolve, reject) {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'application/pdf,.pdf';
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) { reject(new Error('')); return; }
        if (!/\.pdf$/i.test(f.name) || (f.type && f.type !== 'application/pdf')) { reject(new Error(DOC_SAID['bad-file'])); return; }
        if (f.size > MAX_MB * 1048576) { reject(new Error('Choose a file of ' + MAX_MB + ' MB or less.')); return; }
        var path = state.rec.id + '/' + Date.now() + '-' + label + '.pdf';
        db.storage.from(BUCKET).upload(path, f, { contentType: 'application/pdf', upsert: false }).then(function (x) {
          if (x.error) reject(new Error('The file was not uploaded. Please try again.')); else resolve(path);
        }, function () { reject(new Error('The file was not uploaded. Please try again.')); });
      });
      inp.click();
    });
  }
  function docMark(d) {
    var c = state.rec, today = window.ADspaceClock.today();
    window.ADspaceConfirm.ask({ title: 'Mark signed', go: 'Choose the signed copy', wait: true,
      body: 'Upload the signed copy as a PDF.',
      fields: [{ name: 'route', label: 'Signed', choices: [['scan', 'By scan'], ['paper', 'On paper']], seg: true, value: 'scan' },
        { name: 'on', label: 'Date signed', type: 'date', value: today, required: true }],
      check: function (v) { return !v.on || v.on > today || v.on < window.ADspaceClock.day(d.sent_at) ? DOC_SAID['bad-date'] : ''; } },
    function (v) {
      return pickPdf('signed-' + d.kind).then(function (path) {
        return rpc('hiring_doc_mark', { p_doc: d.id, p_route: v.route, p_on: v.on, p_path: path }).then(function (r) {
          if (r.error || (r.data || {}).error) { db.storage.from(BUCKET).remove([path]).then(function () {}, function () {}); return docSaid(r); }
          openRec(c.id).then(function () { msg('hirRecMsg', 'Marked signed.', 'ok'); });
          return '';
        });
      }).catch(function (e) { return (e && e.message) || ''; });
    });
  }
  function docBack(d) {
    var c = state.rec;
    window.ADspaceConfirm.ask({ title: 'Send back?', go: 'Send back', tone: 'warn', wait: true,
      body: 'The candidate will be asked to ' + (d.kind === 'offer' ? 'reply' : 'sign') + ' again. The candidate\'s earlier signature is kept.',
      field: { name: 'note', label: 'Reason', required: true } },
    function (v) {
      return rpc('hiring_doc_send_back', { p_doc: d.id, p_note: String(v.note || '').trim() }).then(function (r) {
        if (r.error || (r.data || {}).error) return docSaid(r);
        docMail(d).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, '', ''); }); });
        return '';
      });
    });
  }
  function docConfirm(d, b) {
    var c = state.rec;
    window.ADspaceConfirm.ask({ title: 'Confirm ' + DOC_WORD[d.kind] + '?', go: 'Confirm', wait: true,
      body: 'Confirming countersigns it for ' + window.ADSPACE_ORG.name + '. The confirmed copy is then sealed and cannot be changed.',
      fields: [{ name: 'stamp', label: 'Stamp certificate number', value: '', required: false, note: 'Optional' }]
        .concat(mailFields('confirmed', true)) },
    function (v) {
      return rpc('hiring_doc_confirm', { p_doc: d.id, p_stamp_no: String(v.stamp || '').trim() || null, p_stamp_path: null }).then(function (r) {
        if (r.error || (r.data || {}).error) return docSaid(r);
        (mailWanted('confirmed', v) ? confirmedMail(d) : Promise.resolve(false)).then(function (sent) { return openRec(c.id).then(function () { return sent; }); }).then(function (sent) {
          mailSaid(sent, 'Confirmed. The candidate was emailed.', 'Confirmed.');
          var now = (state.docs || []).filter(function (x) { return x.id === d.id; })[0];
          if (now) docSealed(now, null);
        });
        return '';
      });
    });
  }
  /* The sealed copy: drawn once behind the master code, with its Record of
     this Document, stored privately and never drawn again; later presses
     open the kept file. */
  function docSealed(d, b) {
    if (d.seal_path) { openPath(d.seal_path, b); return; }
    var c = state.rec, rec, info = docInfo(d);
    rpc('hiring_doc_record', { p_doc: d.id }).then(function (r) {
      if (r.error || (r.data || {}).error) throw new Error(docSaid(r));
      rec = r.data;
      return wordingOf(d);
    }).then(function (w) { info.wording = w; return unlocked(); }).then(function (tok) { return payOf(d, tok); }).then(function (p) {
      return signedOf(d).then(function (s) { info.signed = s; return window.ADspaceHrDocs.seal(info, p, rec); });
    }).then(function (blob) {
      var path = c.id + '/sealed-' + d.id + '.pdf';
      return db.storage.from(BUCKET).upload(path, blob, { contentType: 'application/pdf', upsert: false }).then(function (x) {
        if (x.error && !/exists|Duplicate/i.test(x.error.message || '')) throw new Error('The sealed copy could not be saved. Please try again.');
        return rpc('hiring_doc_seal', { p_doc: d.id, p_path: path, p_sha: blob.seal.sha, p_pages_sha: blob.seal.pagesSha });
      }).then(function (r) {
        if (r.error || (r.data || {}).error) throw new Error(docSaid(r));
        openRec(c.id).then(function () { msg('hirRecMsg', 'Sealed.', 'ok'); });
      });
    }).catch(function (e) { if (e && e.message) msg('hirRecMsg', e.message, 'err'); });
  }
  /* The document's words: the HR wording in force on the day it went out
     (today for a draft), read from the template store at the press. */
  function wordingOf(d) {
    return rpc('hiring_doc_wording', { p_doc: d.id }).then(function (r) {
      var x = r.data || {};
      if (r.error || x.error) throw new Error(docSaid(r));
      return x.wording;
    });
  }
  /* The candidate's signing as the PDF prints it (the signature drawn and
     the record), read with the salary's unlock. */
  function signedOf(d) {
    return rpc('hiring_doc_signed', { p_doc: d.id, p_token: unlockTok }).then(function (r) {
      var x = r.data || {};
      return x.ok ? x.signed : null;
    });
  }
  function openPath(path, b) {
    if (!path) return;
    API.openStored(BUCKET, path, SIGN_SECS).catch(function () {
      msg('hirRecMsg', 'The file could not be opened. Please try again.', 'err');
    });
  }
  function docRecord(d, b) {
    if (!window.ADspaceSeal) return;
    window.ADspaceSeal.open({ title: 'Record of this Document', sub: DOC_WORD[d.kind] + ' ' + (d.serial || ''), opener: b, checks: { kind: 'hiring', id: d.id },
      verifyUrl: window.ADSPACE_CONFIG.verify.page + '?s=' + encodeURIComponent(d.serial || ''),
      load: function () { return rpc('hiring_doc_record', { p_doc: d.id }).then(function (r) { if (r.error || (r.data || {}).error) throw new Error('x'); return r.data; }); },
      download: d.seal_path ? function () { openPath(d.seal_path); } : null });
  }
  function docReplace(d) {
    var c = state.rec;
    window.ADspaceConfirm.ask({ title: 'Replace ' + DOC_WORD[d.kind] + '?', go: 'Replace', wait: true,
      body: 'A new draft will be created from these terms. Once sent, it replaces ' + d.serial + ', which becomes void. Set the salary again before sending.' },
    function () {
      return rpc('hiring_doc_replace', { p_doc: d.id }).then(function (r) {
        if (r.error || (r.data || {}).error) return docSaid(r);
        openRec(c.id).then(function () { msg('hirRecMsg', 'Draft created.', 'ok'); });
        return '';
      });
    });
  }
  function docVoid(d) {
    var c = state.rec;
    window.ADspaceConfirm.ask({ title: 'Void ' + d.serial + '?', go: 'Void', tone: 'danger', wait: true,
      body: 'It will be removed from the candidate\'s page. A signed or sealed copy is kept.',
      field: { name: 'note', label: 'Reason', required: true } },
    function (v) {
      return rpc('hiring_doc_void', { p_doc: d.id, p_note: String(v.note || '').trim() }).then(function (r) {
        if (r.error || (r.data || {}).error) return docSaid(r);
        openRec(c.id);
        return '';
      });
    });
  }
  function docDelete(d) {
    var c = state.rec, draft = d.state === 'draft';
    window.ADspaceConfirm.ask({ title: 'Delete', go: 'Delete', tone: 'danger', wait: true,
      body: draft ? 'This draft will be deleted. This cannot be undone.' : d.serial + ', its record and its files will be deleted. This cannot be undone.',
      field: draft ? null : { name: 'serial', label: 'Type the reference', match: d.serial } },
    function (v) {
      return rpc('hiring_doc_delete', { p_doc: d.id, p_serial: draft ? null : v.serial }).then(function (r) {
        if (r.error || (r.data || {}).error) return docSaid(r);
        sweepFiles();
        openRec(c.id);
        return '';
      });
    });
  }
  /* The candidate emails are automatic (CANDIDATE EMAILS, 2026-11-21; the
     user: "the process should be continued, just to show an alert"): each
     step goes ahead whatever the switches, and its question says first when
     its email will not go (`hiring_mail_gate`: the portal's Email,
     Automatic emails and the email's own template). Read with the record;
     a failed read warns of nothing. */
  var GATE_KINDS = ['invite', 'confirm', 'rescheduled', 'held', 'moved', 'cancelled', 'pool', 'not', 'missed', 'doc', 'doc_again', 'confirmed'];
  var MAIL_NOUN = { invite: 'the interview invitation', confirm: 'the interview confirmation', rescheduled: 'the new interview time', cancelled: 'the cancellation',
    held: 'the decision date', moved: 'the new decision date', pool: 'the decision', not: 'the decision', missed: 'the decision',
    confirmed: 'the confirmation' };
  var MAIL_NAME = { invite: 'Interview invitation', confirm: 'Interview confirmed', rescheduled: 'Interview time changed', cancelled: 'Interview cancelled',
    held: 'Thank you for your interview', moved: 'Decision date changed', pool: 'Talent pool', not: 'Application unsuccessful', missed: 'Interview missed',
    doc: 'Employment document', doc_again: 'Employment document sent again', confirmed: 'Document confirmed' };
  function readGate() {
    state.gate = null;
    rpc('hiring_mail_gate', { p_kinds: GATE_KINDS }).then(function (r) {
      var g = r.data || {};
      state.gate = r.error || g.error ? null : g;
    }).catch(function () { state.gate = null; });
  }
  /* The warning before a step, or '' while its email will go. */
  function mailOff(tk, noun) {
    var g = state.gate, c = state.rec || {};
    if (!g || !g.tpl) return '';
    var t = g.tpl[tk], what = noun || MAIL_NOUN[tk] || 'this email';
    var portal = window.ADspaceAdmin && window.ADspaceAdmin.gateState && window.ADspaceAdmin.gateState('email').portal;
    if (!g.auto) return window.ADspaceWords.line.autoMailOff(c.name, what, portal);
    if (t && !t.on) return MAIL_NAME[tk] + ' is turned off in Email templates. ' + c.name + ' will not receive ' + what + ' by email.';
    return '';
  }
  /* A question's email part: the Email {name} tick while it will go, else
     the warning in its place (the step still files the email Not sent). */
  function mailFields(tk, tick, noun) {
    var off = mailOff(tk, noun);
    if (off) return [{ line: off, warn: true }];
    return tick ? [{ name: 'mail', label: 'Email ' + state.rec.name, tick: true, value: 'on' }] : [];
  }
  function mailWanted(tk, v) { return Boolean(mailOff(tk)) || Boolean(v && v.mail); }
  function fnCall(name, body) {
    return db.functions.invoke(name, { body: body }).then(function (r) {
      if (r.error) return { error: 'not-sent' };
      return r.data || {};
    }).catch(function () { return { error: 'not-sent' }; });
  }
  function sendMail(id, kind, hand) { return hMail({ interviewId: id, kind: kind, byHand: Boolean(hand) }); }
  /* The online meetings already on the shared calendar over the next two
     weeks (`meet-create` `busy`, their times alone), or null where the
     calendar could not be read. */
  function readBusy() {
    var from = new Date(), to = new Date(Date.now() + 14 * 86400000);
    return fnCall('meet-create', { action: 'busy', from: from.toISOString(), to: to.toISOString() }).then(function (d) {
      return d.error || !d.busy ? null : d.busy;
    });
  }
  function busyWords(busy, skip) {
    var C = window.ADspaceClock;
    if (!busy) return 'The shared calendar could not be read. Check it before choosing times.';
    busy = busy.filter(function (b) { return !skip || Date.parse(b.start) !== Date.parse(skip); });
    if (!busy.length) return 'No online meetings are booked in the next two weeks.';
    return 'Online meetings already booked: ' + busy.slice(0, 12).map(function (b) {
      return C.date(b.start) + ', ' + C.clock(b.start) + (b.end ? ' to ' + C.clock(b.end) : '');
    }).join('; ') + (busy.length > 12 ? '; and ' + (busy.length - 12) + ' more.' : '.');
  }
  /* Named first so the times keyed avoid them. */
  function busyLine() { return readBusy().then(function (b) { return busyWords(b); }); }
  function invite(btn) {
    var c = state.rec, C = window.ADspaceClock, today = C.today(), key = newKey();
    if (btn) btn.disabled = true;
    busyLine().then(function (line) {
      if (btn) btn.disabled = false;
      var f = [];
      [1, 2, 3].forEach(function (n) {
        f.push({ name: 'd' + n, label: 'Time ' + n + ' date', type: 'date', min: today, half: true, required: n === 1, hint: n === 1 ? '' : 'Optional', head: n === 1 ? 'Times' : '' });
        f.push({ name: 't' + n, label: 'Time ' + n, type: 'time', half: true, required: n === 1, hint: n === 1 ? '' : 'Optional' });
      });
      f.push({ line: line || '' });
      f.push({ name: 'minutes', label: 'Length', choices: [['30', '30 minutes'], ['45', '45 minutes'], ['60', '60 minutes'], ['90', '90 minutes']], seg: true, value: '45', head: 'Interview' });
      f.push({ name: 'mode', label: 'Location', choices: [['online', 'Google Meet'], ['office', 'At the office']], seg: true, value: 'online' });
      f.push({ name: 'note', label: 'Note to the candidate', rows: 2, required: false, placeholder: 'Optional' });
      /* Its warning first: the form is long, and the line is read before the press. */
      f = mailFields('invite', false).concat(f);
      var slots = function (v) {
        var out = [];
        [1, 2, 3].forEach(function (n) { if (v['d' + n] && v['t' + n]) out.push(C.at(v['d' + n], v['t' + n])); });
        return out;
      };
      window.ADspaceConfirm.ask({ title: 'Invite ' + c.name, go: 'Send invitation', wait: true, fields: f,
        body: 'The candidate will choose one of these times on their page.',
        check: function (v) {
          var s = slots(v);
          if (!s.length) return SAID['bad-slots'];
          if ([2, 3].some(function (n) { return Boolean(v['d' + n]) !== Boolean(v['t' + n]); })) return 'Enter a date and a time for each interview time.';
          if (s.some(function (t) { return t.getTime() < Date.now() + 3600000; })) return SAID['slot-past'];
          if (String(v.note || '').trim().length > 500) return 'Shorten the note to 500 characters.';
          return '';
        } },
      function (v) {
        return rpc('hiring_invite', { p_id: c.id, p_slots: slots(v).map(function (t) { return t.toISOString(); }), p_minutes: Number(v.minutes),
          p_mode: v.mode, p_note: String(v.note || '').trim() || null, p_idem: key }).then(function (r) {
          var d = r.data || {};
          if (d.error === 'slot-window') return 'Choose times within ' + d.days + ' days of each other.';
          if (r.error || d.error) return said(r);
          state.pane = 'interview';
          sendMail(d.id, 'invite').then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Invitation sent.'); }); });
          return '';
        });
      });
    });
  }
  function approve(id) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec;
    if (!i) return;
    var t = i.slots[i.picked - 1];
    window.ADspaceConfirm.ask({ title: 'Approve interview?', go: 'Approve', wait: true,
      body: when(t) + ', ' + i.minutes + ' minutes, ' + (i.mode === 'online' ? 'by Google Meet. A Google Meet will be created on the shared calendar' : 'at the office. ' + c.name + ' will be emailed the confirmation') +
        (i.mode === 'online' ? ', and ' + c.name + ' will be emailed the confirmation.' : '.'), fields: mailFields('confirm', false) },
    function () {
      return rpc('hiring_interview_approve', { p_interview: id }).then(function (r) {
        if (r.error || (r.data || {}).error) return said(r);
        meetThenMail(id, i.mode);
        return '';
      });
    });
  }
  function meetThenMail(id, mode) {
    var c = state.rec;
    var step = mode === 'online' ? fnCall('meet-create', { interviewId: id, action: 'create' }) : Promise.resolve({});
    step.then(function (m) {
      if (m.error) {
        openRec(c.id).then(function () {
          msg('hirRecMsg', m.error === 'slot-taken' && m.start ? 'Another online meeting is booked from ' + window.ADspaceClock.clock(m.start) +
            (m.end ? ' to ' + window.ADspaceClock.clock(m.end) : '') + '. Cancel this interview and send the candidate new times.' : (SAID[m.error] || SAID['google-refused']), 'err');
        });
        return;
      }
      sendMail(id, 'confirm').then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Confirmation sent.'); }); });
    });
  }
  /* Send new times on a confirmed interview not yet held asks first and
     cancels it, its Meet taken off and the candidate told (2026-11-20),
     then the new times are asked. */
  function reschedule(btn) {
    var open = (state.interviews || []).filter(function (i) { return i.state === 'confirmed' && !i.held_at; })[0];
    if (!open) { invite(btn); return; }
    cancelIv(open.id, function () { invite(null); }, true);
  }
  /* Change interview time (2026-11-22, the user: one clear act): a time
     chosen or confirmed, not yet held, moved to one new time and confirmed.
     A time over an online meeting already on the shared calendar is refused
     in the question (this interview's own event aside); online, the
     interview's own Google Meet event moves with it (`meet-create`, the same
     event, never a second), or is made where the time was only chosen; the
     candidate is emailed the confirmation at the new time. A move the
     calendar refuses puts the earlier time back. */
  function moveTime(id) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec, C = window.ADspaceClock;
    if (!i || !i.picked) return;
    var was = i.slots[i.picked - 1], own = i.meeting_link ? was : null, mins = Number(i.minutes) || 30;
    /* The time changed (2026-11-22, the user: a candidate "would have
       thought the date is the same"): emailed by itself as the move
       succeeds while its template is on; switched off, Email {name} sends
       the confirmation, as before. */
    var rt = state.gate && state.gate.tpl && state.gate.tpl.rescheduled, auto = !rt || rt.on;
    readBusy().then(function (busy) {
      var f = [
        { name: 'day', label: 'Date', type: 'date', min: C.today(), value: C.day(was), half: true },
        { name: 'time', label: 'Time', type: 'time', value: C.time(was), half: true },
        { line: busyWords(busy, own) }].concat(auto ? mailFields('rescheduled', false) : mailFields('confirm', true));
      window.ADspaceConfirm.ask({ title: 'Change interview time', go: 'Save', wait: true, fields: f,
        body: 'Interview ' + i.round + ' is set for ' + when(was) + '. ' + (i.state === 'picked'
          ? 'It will be confirmed at the new time' + (i.mode === 'online' ? ', with a Google Meet on the shared calendar.' : '.')
          : i.mode === 'online' && i.meeting_link ? 'Its Google Meet will move to the new time on the shared calendar.' : 'It will stay confirmed at the new time.') +
          (auto && !mailOff('rescheduled') ? ' ' + c.name + ' will be emailed the previous time and the new time.' : ''),
        check: function (v) {
          var t = C.at(v.day, v.time);
          if (!t) return 'Enter the date and time.';
          if (t.getTime() < Date.now() + 3600000) return SAID['slot-past'];
          if (t.getTime() > Date.now() + 60 * 86400000) return 'Choose a time within the next 60 days.';
          var s = t.getTime(), e = s + mins * 60000;
          var clash = (busy || []).filter(function (b) {
            var bs = Date.parse(b.start), be = b.end ? Date.parse(b.end) : bs + 1;
            return bs < e && be > s && !(own && bs === Date.parse(own));
          })[0];
          if (clash) return 'Another online meeting is booked from ' + C.clock(clash.start) + (clash.end ? ' to ' + C.clock(clash.end) : '') + '. Choose another time.';
          return '';
        } },
      function (v) {
        var at = C.at(v.day, v.time).toISOString();
        return rpc('hiring_interview_move', { p_interview: id, p_at: at }).then(function (r) {
          var d = r.data || {};
          if (r.error || d.error) return said(r);
          if (d.same) return '';
          state.pane = 'interview';
          var step = i.mode === 'online' ? fnCall('meet-create', { interviewId: id, action: i.meeting_link ? 'update' : 'create' }) : Promise.resolve({});
          step.then(function (m) {
            /* Google still making the new event's link: the time stands. */
            if (m.error === 'meet-pending') { openRec(c.id).then(function () { msg('hirRecMsg', SAID['meet-pending'], 'warn'); }); return; }
            if (m.error) {
              /* The calendar kept the earlier time: the interview takes it back. */
              rpc('hiring_interview_move', { p_interview: id, p_at: was }).then(function (b) {
                var back = !b.error && !(b.data || {}).error;
                openRec(c.id).then(function () {
                  msg('hirRecMsg', (m.error === 'slot-taken' && m.start ? 'Another online meeting is booked from ' + C.clock(m.start) + (m.end ? ' to ' + C.clock(m.end) : '') + '.'
                    : SAID[m.error] || SAID['google-refused']) + (back ? ' The interview keeps its earlier time. Choose another time.' : ' The shared calendar still shows the earlier time. Change the interview time again.'), 'err');
                });
              });
              return;
            }
            (auto ? sendMail(id, 'rescheduled') : mailWanted('confirm', v) ? sendMail(id, 'confirm') : Promise.resolve(false)).then(function (sent) {
              openRec(c.id).then(function () { mailSaid(sent, 'Saved. The candidate was emailed.', 'Saved.'); });
            });
          });
          return '';
        });
      });
    });
  }
  function cancelIv(id, then, renew) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec;
    if (!i) return;
    /* A confirmed interview's candidate is told, the tick on by default
       (2026-11-20, the user: "yes fix the 3 hiring issues too"). */
    var told = i.state === 'confirmed';
    window.ADspaceConfirm.ask({ title: renew ? 'Send new times?' : 'Cancel interview?', go: renew ? 'Continue' : 'Cancel interview', tone: 'warn', wait: true,
      body: renew ? 'Interview ' + i.round + ' on ' + due(i.slots[(i.picked || 1) - 1]) + ' will be cancelled' + (i.meeting_link ? ' and its Google Meet removed from the shared calendar' : '') + '. The new times are asked next.'
        : (i.meeting_link ? 'Its Google Meet will be removed from the shared calendar. ' : '') +
        (told ? 'Send new times afterwards to arrange another interview.' : 'The candidate will not be emailed. Send new times to arrange another interview.'),
      fields: told ? mailFields('cancelled', true) : [] },
    function (v) {
      var off = i.meeting_link ? fnCall('meet-create', { interviewId: id, action: 'delete' }) : Promise.resolve({});
      return off.then(function (m) {
        /* A Meet the calendar would not take off never holds the
           cancellation: the candidate's email says the link no longer
           applies, and the team is told to remove it (2026-11-20). */
        var kept = !!(m && m.error);
        return rpc('hiring_interview_cancel', { p_interview: id }).then(function (r) {
          if (r.error || (r.data || {}).error) return said(r);
          (told && mailWanted('cancelled', v) ? sendMail(id, 'cancelled') : Promise.resolve(false)).then(function (sent) {
            openRec(c.id).then(function () {
              if (sent || kept) mailSaid(sent, 'Cancelled. The candidate was emailed.' + (kept ? MEET_KEPT : ''), 'Cancelled.' + (kept ? MEET_KEPT : ''), kept ? 'warn' : 'ok');
              if (then) then();
            });
          });
          return '';
        });
      });
    });
  }

  /* The decision date asked as a date and a time, Malaysia's, opening on
     the setting's working days (or the date already set), held to now and
     30 working days on. */
  function decideAsk(i, title, go, at, more, done) {
    var c = state.rec, C = window.ADspaceClock;
    /* The holidays ahead, read with the suggestion, so a weekend or a public
       holiday is refused in the question before it is sent (the front
       door's working days; a failed read leaves it to the database). */
    var hol = {};
    Promise.all([rpc('hiring_decide_by_suggest', {}), rpc('public_holidays_between', { p_from: C.today(), p_to: C.addDays(C.today(), 60) })]).then(function (both) {
      var r = both[0];
      if (both[1] && !both[1].error) (both[1].data || []).forEach(function (h) { hol[h.day] = true; });
      var d = r.data || {};
      if (r.error || d.error) { msg('hirRecMsg', said(r), 'err'); return; }
      var from = at || d.at, f = [
        { name: 'day', label: 'Decision date', type: 'date', min: C.today(), value: C.day(from), half: true },
        { name: 'time', label: 'Time', type: 'time', value: C.time(from), half: true }].concat(more || []);
      f = f.concat(mailFields(at ? 'moved' : 'held', true));
      window.ADspaceConfirm.ask({ title: title, go: go, wait: true, fields: f,
        check: function (v) {
          var t = C.at(v.day, v.time);
          if (!t) return 'Enter the decision date and time.';
          if (t.getTime() <= Date.now()) return SAID.past;
          var wd = C.weekday(v.day);
          if (wd === 0 || wd === 6 || hol[v.day]) return SAID['not-workday'];
          if (t.getTime() > Date.parse(d.latest)) return SAID['too-far'];
          if (String(v.note || '').trim().length > 500) return 'Shorten the note to 500 characters.';
          return '';
        } },
      function (v) { return done(C.at(v.day, v.time).toISOString(), v); });
    });
  }
  function heldIv(id) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec;
    if (!i) return;
    decideAsk(i, 'Interview completed', 'Interview completed', null, [], function (at, v) {
      return rpc('hiring_interview_held', { p_interview: id, p_decide_by: at }).then(function (r) {
        if (r.error || (r.data || {}).error) return said(r);
        state.pane = 'interview';
        (mailWanted('held', v) ? sendMail(id, 'held') : Promise.resolve(false)).then(function (sent) {
          openRec(c.id).then(function () { mailSaid(sent, 'Saved. The candidate was emailed.', 'Saved.'); });
        });
        return '';
      });
    });
  }
  /* Did not attend (2026-11-26, the user: "interview flow ok"): one
     question, What next? Offer a new time keeps the candidate and opens the
     new times; Close application decides Do not proceed, the candidate
     emailed once its Undo's minute passes (queued, as a decision). The
     miss stays in the history; Undo where it happened, two minutes at most. */
  function missedIv(id) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec;
    if (!i) return;
    var before = state.interviews.filter(function (x) { return x.state === 'missed'; }).length;
    var hr = state.role === 'admin';
    var f = hr ? [{ name: 'next', label: 'Next step', choices: [['times', 'Offer a new time'], ['close', 'Close application']], seg: true, value: 'times' }]
      .concat(mailFields('missed', true)) : [];
    window.ADspaceConfirm.ask({ title: 'Interview missed', go: 'Continue', wait: true, fields: f,
      body: c.name + ' did not attend the interview on ' + when(i.slots[i.picked - 1]) + '.' + (before ? ' Interviews missed before: ' + before + '.' : ''),
      /* The Email tick belongs to Close application alone. */
      change: function (name) { if (name === 'next') showTick(); } },
    function (v) {
      return rpc('hiring_interview_missed', { p_interview: id, p_next: hr ? v.next : 'times' }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        state.pane = 'interview';
        var undo = function () {
          return rpc('hiring_interview_missed_undo', { p_interview: id }).then(function (x) {
            if (x.error || (x.data && x.data.error)) { msg('hirRecMsg', said(x), 'err'); return; }
            return openRec(c.id).then(function () { msg('hirRecMsg', 'Undone.', 'ok'); });
          });
        };
        if (!hr || v.next !== 'close') {
          openRec(c.id).then(function () {
            msg('hirRecMsg', 'Saved.', 'ok');
            if (bridge.undoHere) bridge.undoHere('Marked Did not attend.', undo, $('hirRecMsg'));
            invite(null);
          });
          return '';
        }
        var wait = mailWanted('missed', v);
        return Promise.all((d.meets || []).map(function (m) { return fnCall('meet-create', { interviewId: m, action: 'delete' }); })).then(function (offs) {
          var kept = offs.some(function (m) { return m && m.error; });
          return (wait ? fnCall('hiring-mail', { candidateId: c.id, kind: 'outcome' }) : Promise.resolve({})).then(function (qd) {
            var queued = wait && qd && !qd.error ? qd.queued || null : null, handled = Boolean(wait && qd && !qd.error);
            load().then(function () {
              msg('hirRecMsg', (queued && !mailOff('missed') ? 'Application closed. The candidate will be emailed.' : 'Application closed.') +
                (kept ? MEET_KEPT : '') + (wait && !handled ? ' The email was not sent. Use Email candidate to send it.' : ''),
                kept || (wait && !handled) ? 'warn' : 'ok');
              if (bridge.undoHere) bridge.undoHere(queued ? mailBar(c, queued.seconds) : 'Application closed.', function () {
                return mailCancelled(queued).then(function (why) {
                  if (why) { msg('hirRecMsg', why, 'err'); return; }
                  return undo();
                });
              }, $('hirRecMsg'), queued ? (Number(queued.seconds) || 60) * 1000 : 0);
            });
            return '';
          });
        });
      });
    });
    showTick();
  }
  /* The question's first field is What next?; its tick or warning shows
     under Close application alone. */
  function showTick() {
    var nx = $('askSheetField0'), tk = document.querySelector('#askSheet input[type=checkbox]');
    var row = tk && tk.closest('.askentry'), warn = document.querySelector('#askSheet .msg.warn.askrow');
    var close = nx && nx.value === 'close';
    if (row) row.hidden = !close;
    if (warn) warn.hidden = !close;
  }
  function moveDecision(id) {
    var i = state.interviews.filter(function (x) { return x.id === id; })[0], c = state.rec;
    if (!i) return;
    decideAsk(i, 'Change decision date', 'Save', i.decide_by,
      [{ name: 'note', label: 'Note to the candidate', rows: 2, required: false, placeholder: 'Optional', value: i.decide_note || '' }],
      function (at, v) {
        return rpc('hiring_decide_by_change', { p_interview: id, p_decide_by: at, p_note: String(v.note || '').trim() || null }).then(function (r) {
          var d = r.data || {};
          if (r.error || d.error) return said(r);
          (mailWanted('moved', v) && !d.same ? sendMail(id, 'moved') : Promise.resolve(false)).then(function (sent) {
            openRec(c.id).then(function () { mailSaid(sent, 'Saved. The candidate was emailed.', 'Saved.'); });
          });
          return '';
        });
      });
  }

  var WORD = { 'candidate.added': 'Candidate added', 'candidate.invited': 'Invitation sent', 'candidate.interview': 'Interview updated',
    'candidate.email': 'Email to the candidate',
    'candidate.scored': 'Scores changed', 'candidate.decided': 'Decision made', 'candidate.edited': 'Details edited', 'candidate.people': 'People changed',
    'candidate.link': 'Link changed', 'candidate.removed': 'Candidate removed', 'candidate.restored': 'Candidate restored',
    'candidate.hired': 'Made a colleague' };
  function paintLog() {
    var host = $('hirLog');
    if (!host || !window.ADspaceRecords) return;
    var W = window.ADspaceWords;
    window.ADspaceRecords.paint(host, state.events.map(function (e) {
      /* An email the portal sent by itself names itself (QR, 7 Dec 2026). */
      var auto = e.mail_kind ? W.autoSent(e.mail_kind) : '';
      return { at: e.created_at, who: auto ? W.autoWho() : e.actor, what: auto || WORD[e.action] || 'Changed', key: state.rec.id, detail: e.detail || '',
        tone: e.action === 'candidate.removed' ? 'is-danger' : '' };
    }), { empty: 'No entries.' });
  }
  function showPane(k, push) {
    if (!paneOk(k) || k === state.pane) return;
    state.pane = k;
    Array.prototype.forEach.call(document.querySelectorAll('#hirTabs .tab'), function (t) {
      var on = t.getAttribute('data-pane') === k;
      t.classList.toggle('is-on', on); t.setAttribute('aria-selected', String(on));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#hirRec .hir-pane'), function (p) { p.hidden = p.getAttribute('data-pane') !== k; });
    if (push && bridge.pushUrl) bridge.pushUrl(); else setUrl();
  }
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#hirRec .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#hirRec .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function wireRec() {
    var rec = $('hirRec'), c = state.rec;
    var on = function (a, fn) { Array.prototype.forEach.call(rec.querySelectorAll('[data-h="' + a + '"]'), function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); shutMenus(); fn(b); }); }); };
    Array.prototype.forEach.call(rec.querySelectorAll('#hirTabs .tab'), function (t) {
      t.addEventListener('click', function () { showPane(t.getAttribute('data-pane'), true); });
    });
    Array.prototype.forEach.call(rec.querySelectorAll('[data-h="menu"]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
        shutMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(b, m);
      });
    });
    on('back', function () { state.open = null; state.rec = null; state.pane = 'overview'; setUrl(); paint(); });
    on('edit', function () { openSheet(c); });
    on('follow', function () {
      var to = !state.following;
      rpc('hiring_follow_set', { p_candidate: c.id, p_on: to }).then(function (r) {
        if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
        state.following = to;
        paintRec();
        msg('hirRecMsg', to ? 'You will be notified of each step for ' + c.name + '.' : 'Notifications for ' + c.name + ' are off.', 'ok');
      });
    });
    on('copy', function (b) { if (window.ADspaceCopy) window.ADspaceCopy.to(b, $('hirLink').value); });
    on('cvfile', function (b) { openCv(b); });
    on('reset', function () {
      window.ADspaceConfirm.ask({ title: 'Reset link?', body: 'The link sent before will stop working. A new link will be created.', go: 'Reset link', tone: 'warn', wait: true },
        function () {
          return rpc('hiring_link', { p_id: c.id, p_reset: true }).then(function (r) {
            if (r.error || (r.data || {}).error) return said(r);
            openRec(c.id); return '';
          });
        });
    });
    on('remove', function () {
      rpc('hiring_remove', { p_id: c.id, p_restore: false }).then(function (r) {
        if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
        state.open = null; state.rec = null; setUrl();
        load().then(function () {
          if (bridge.undoHere) bridge.undoHere('Candidate removed.', function () {
            return rpc('hiring_remove', { p_id: c.id, p_restore: true }).then(function () { load(); });
          }, $('hirMsg'));
        });
      });
    });
    on('restore', function () {
      rpc('hiring_remove', { p_id: c.id, p_restore: true }).then(function (r) {
        if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
        state.rows = null; load();
      });
    });
    on('delete', function () {
      state.deleting = true;
      window.ADspaceConfirm.ask({ title: 'Delete', tone: 'danger', go: 'Delete', wait: true,
        body: c.name + ', their details, CV and history will be deleted. This cannot be undone.',
        field: { name: 'name', label: 'Type the candidate\'s name', match: c.name } },
      function (v) {
        return rpc('hiring_delete', { p_id: c.id, p_name: v.name }).then(function (r) {
          state.deleting = false;
          var d = r.data || {};
          if (r.error || d.error) return said(r);
          if (d.cv_path) db.storage.from(BUCKET).remove([d.cv_path]).then(function () {}, function () {});
          state.open = null; state.rec = null; setUrl(); load();
          return '';
        });
      });
    });
    on('addperson', addPerson);
    on('docnew', function (b) { docSheet(null, b.getAttribute('data-kind')); });
    on('makecolleague', function () { makeColleague(); });
    on('openmember', function () { openMember(); });
    on('docedit', function (b) { docSheet(docOf(b), null); });
    on('docpay', function (b) { docPay(docOf(b), b); });
    on('docpreview', function (b) { docPreview(docOf(b), b); });
    on('docsend', function (b) { docSend(docOf(b), b); });
    on('docmail', function (b) {
      var d = docOf(b);
      mailAsk({ docId: d.id, kind: 'doc', byHand: true }, function () { return docMail(d, true).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Sent.'); }); }); });
    });
    on('docwithdraw', function (b) { docWithdraw(docOf(b), false); });
    on('docrestore', function (b) { docWithdraw(docOf(b), true); });
    on('docmark', function (b) { docMark(docOf(b)); });
    on('docback', function (b) { docBack(docOf(b)); });
    on('docconfirm', function (b) { docConfirm(docOf(b), b); });
    on('docconfirmmail', function (b) {
      var d = docOf(b);
      mailAsk({ docId: d.id, kind: 'confirmed', byHand: true }, function () { return confirmedMail(d, true).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Sent.'); }); }); });
    });
    on('docseal', function (b) { docSealed(docOf(b), b); });
    on('docscan', function (b) { openPath(docOf(b).signed.path, b); });
    on('docrecord', function (b) { docRecord(docOf(b), b); });
    on('docreplace', function (b) { docReplace(docOf(b)); });
    on('docvoid', function (b) { docVoid(docOf(b)); });
    on('docdelete', function (b) { docDelete(docOf(b)); });
    on('invite', reschedule);
    on('ivapprove', function (b) { approve(b.getAttribute('data-id')); });
    on('ivmeet', function (b) { b.disabled = true; meetThenMail(b.getAttribute('data-id'), 'online'); });
    on('ivmail', function (b) {
      var id = b.getAttribute('data-id'), kind = b.getAttribute('data-kind');
      mailAsk({ interviewId: id, kind: kind, byHand: true }, function () {
        return sendMail(id, kind, true).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Sent.'); }); });
      });
    });
    on('ivcancel', function (b) { cancelIv(b.getAttribute('data-id')); });
    on('ivtime', function (b) { moveTime(b.getAttribute('data-id')); });
    on('ivheld', function (b) { heldIv(b.getAttribute('data-id')); });
    on('ivmissed', function (b) { missedIv(b.getAttribute('data-id')); });
    on('ivmove', function (b) { moveDecision(b.getAttribute('data-id')); });
    on('score', score);
    on('ivpdf', function (b) { window.ADspaceHrForms.download(b, 'sheet', c.name, function () { return Promise.resolve(sheetForm(c)); }, $('hirRecMsg')); });
    on('decide', function (b) { decide(b.getAttribute('data-o')); });
    on('noreply', function () { decide('noreply'); });
    on('outmail', function () {
      mailAsk({ candidateId: c.id, kind: 'outcome', byHand: true }, function () { return outcomeMail(null, true).then(function (ok) { openRec(c.id).then(function () { mailSaid(ok, 'Sent.'); }); }); });
    });
    on('reopen', function () {
      rpc('hiring_decide', { p_id: c.id, p_outcome: 'reopen', p_note: null }).then(function (r) {
        if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
        load();
      });
    });
    on('unsheet', function () {
      rpc('hiring_sheet_remove', { p_id: c.id, p_member: null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) { msg('hirRecMsg', said(r), 'err'); return; }
        openRec(c.id).then(function () {
          if (bridge.undoHere) bridge.undoHere('Your interview sheet was removed.', function () {
            return (d.sheet ? rpc('hiring_sheet_save', { p_id: c.id, p_rating: d.rating == null ? null : d.rating, p_answers: d.answers || {} }) : Promise.resolve())
              .then(function () { return d.scored ? rpc('hiring_score_save', { p_id: c.id, p_scores: d.scores, p_recommend: d.recommend, p_note: d.note }) : null; })
              .then(function () { openRec(c.id); });
          }, $('hirRecMsg'));
        });
      });
    });
    on('delsheet', function (b) {
      var who = b.getAttribute('data-name');
      window.ADspaceConfirm.ask({
        title: 'Delete ' + who + '\'s interview sheet?',
        body: who + '\'s answers and scores for ' + c.name + ' will be deleted. This cannot be undone.',
        go: 'Delete', tone: 'danger', wait: true, opener: b
      }, function () {
        return rpc('hiring_sheet_remove', { p_id: c.id, p_member: b.getAttribute('data-id') }).then(function (r) {
          if (r.error || (r.data || {}).error) return said(r);
          openRec(c.id).then(function () { msg('hirRecMsg', 'Deleted.', 'ok'); });
          return '';
        });
      });
    });
    on('role', function (b) {
      var p = state.people.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
      if (!p) return;
      rpc('hiring_person_set', { p_id: c.id, p_member: p.id, p_role: p.role === 'owner' ? 'interviews' : 'owner' }).then(function (r) {
        if (r.error || (r.data || {}).error) { msg('hirRecMsg', said(r), 'err'); return; }
        openRec(c.id);
      });
    });
    on('unperson', function (b) {
      var p = state.people.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
      if (!p) return;
      rpc('hiring_person_remove', { p_id: c.id, p_member: p.id }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) { msg('hirRecMsg', said(r), 'err'); return; }
        openRec(c.id).then(function () {
          if (bridge.undoHere) bridge.undoHere(p.name + ' removed.', function () {
            return rpc('hiring_person_set', { p_id: c.id, p_member: p.id, p_role: d.role }).then(function () { openRec(c.id); });
          }, $('hirRecMsg'));
        });
      });
    });
  }
  function openCv(btn) {
    btn.disabled = true;
    API.openStored(BUCKET, state.rec.cv_path, SIGN_SECS).then(function () {
      btn.disabled = false;
    }).catch(function () {
      btn.disabled = false;
      msg('hirRecMsg', 'The CV could not be opened. Please try again.', 'err');
    });
  }
  /* The colleagues offered: active, code first, never a system account, and
     never one already on the candidate. */
  function team() {
    if (state.team) return Promise.resolve(state.team);
    return db.from('team_members').select('id, name, staff_code, active').eq('active', true).then(function (r) {
      if (r.error) throw r.error;
      state.team = bridge.choosable ? bridge.choosable(r.data) : (r.data || []);
      return state.team;
    });
  }
  function addPerson() {
    var c = state.rec;
    team().then(function (list) {
      var held = state.people.map(function (p) { return p.id; });
      var free = list.filter(function (m) { return held.indexOf(m.id) < 0; });
      var F = window.ADspaceForm, named = F && F.named ? F.named : null;
      var opts = free.slice().sort(F && F.sequence ? F.sequence('staff_code') : undefined).map(function (m) {
        return [m.id, named ? named(m.staff_code, m.name) : m.name];
      });
      if (!opts.length) { msg('hirRecMsg', 'Every active colleague has already been added to this candidate.', 'warn'); return; }
      var hr = state.role === 'admin';
      window.ADspaceConfirm.ask({ title: hr ? 'Add colleague' : 'Add interviewer', go: 'Add', wait: true,
        fields: [{ name: 'member', label: 'Colleague', choices: [['', 'Choose a colleague']].concat(opts), required: true }]
          .concat(hr ? [{ name: 'role', label: 'Role', choices: [['interviews', 'Interviewer'], ['owner', 'Owner']], seg: true, value: 'interviews' }] : []) },
      function (v) {
        if (!v.member) return 'Choose a colleague.';
        return rpc('hiring_person_set', { p_id: c.id, p_member: v.member, p_role: hr ? v.role : 'interviews' }).then(function (r) {
          if (r.error || (r.data || {}).error) return said(r);
          openRec(c.id); return '';
        });
      });
    }).catch(function () { msg('hirRecMsg', 'The colleagues could not be loaded. Please try again.', 'err'); });
  }

  // ---- Add candidate and Edit -----------------------------------------------
  var FIELDS = [['name', 'hirName'], ['email', 'hirEmail'], ['phone', 'hirPhone'],
    ['source', 'hirSource'], ['cv_url', 'hirCvUrl'], ['note', 'hirNote']];
  /* The Position: Settings › People › Positions (2026-12-08), chosen by its
     id. A candidate whose words no position holds keeps them, the select's
     first option, and is asked for none until one is chosen. */
  function fillPosition(sel, c, first) {
    var held = c && !c.position_id && c.position ? c.position : '';
    sel.setAttribute('aria-required', held ? 'false' : 'true');
    sel.innerHTML = '<option value="">' + esc(held || first) + '</option>';
    return window.ADspaceAdmin.jobLists().then(function (j) {
      sel.innerHTML = window.ADspaceAdmin.positionOptions(j.positions, c && c.position_id, held, first);
    }, function () {
      msg('hirSheetMsg', 'The positions could not be loaded. Please try again.', 'err');
    });
  }
  function openSheet(c) {
    state.editing = c ? { id: c.id, updated_at: c.updated_at } : { idem: newKey() };
    /* The sources offered: the active ones, and the one the candidate holds. */
    var A = window.ADspaceAdmin, fillSrc = function () {
      var now = $('hirSource').value || (c && c.source) || '';
      $('hirSource').innerHTML = A.sourceOptions('hiring', c && c.source, 'Choose a source');
      $('hirSource').value = now;
    };
    fillSrc();
    if (!A.sources('hiring').length) A.sourcesReload().then(fillSrc);
    FIELDS.forEach(function (x) { $(x[1]).value = c && c[x[0]] != null ? c[x[0]] : ''; });
    fillPosition($('hirPosition'), c, 'Choose a position');
    $('hirCvFile').value = '';
    $('hirCvHeld').hidden = !(c && c.cv_path);
    $('hirCvHeld').textContent = c && c.cv_path ? 'Held: ' + (c.cv_name || 'CV') + '. A file chosen replaces it.' : '';
    $('hirSheetTitle').textContent = c ? 'Edit candidate' : 'Add candidate';
    $('hirSheetGo').textContent = c ? 'Save' : 'Add candidate';
    msg('hirSheetMsg', '');
    $('hirSheet').hidden = false;
    /* Owner: the colleague adding it, changeable, or none (2026-11-29). */
    $('hirOwnerRow').hidden = !!c;
    if (!c) team().then(function (list) {
      var me = bridge.me ? bridge.me() : {}, F = window.ADspaceForm, named = F && F.named ? F.named : null;
      $('hirOwner').innerHTML = '<option value="">No owner</option>' + list.slice().sort(F && F.sequence ? F.sequence('staff_code') : undefined).map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (m.id === me.id ? ' selected' : '') + '>' + esc(named ? named(m.staff_code, m.name) : m.name) + '</option>';
      }).join('');
    }).catch(function () {});
  }
  function shutSheet() { $('hirSheet').hidden = true; state.editing = null; }
  function newKey() {
    var a = new Uint8Array(12), s = '';
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2);
    return 'hir-' + s;
  }
  function saveSheet() {
    var ed = state.editing;
    if (!ed) return;
    var v = {};
    FIELDS.forEach(function (x) { v[x[0]] = $(x[1]).value.trim(); });
    if ($('hirPosition').value) v.position_id = $('hirPosition').value;
    /* A name, an email, the position and the source, each required and the
       email an address, are the one save check's (js/form.js §10), asked
       before this runs; the sheet types no second check. */
    if (v.cv_url && !window.ADspaceWords.absUrl(v.cv_url)) { msg('hirSheetMsg', 'Enter a web address that starts with https://.', 'err'); $('hirCvUrl').focus(); return; }
    var file = $('hirCvFile').files && $('hirCvFile').files[0];
    if (file && !/\.(pdf|docx?)$/i.test(file.name)) { msg('hirSheetMsg', 'Choose a PDF or Word file.', 'err'); return; }
    if (file && file.size > MAX_MB * 1024 * 1024) { msg('hirSheetMsg', 'Choose a file of ' + MAX_MB + ' MB or less.', 'err'); return; }
    var go = $('hirSheetGo');
    go.disabled = true;
    var write = ed.id ? rpc('hiring_save', { p_id: ed.id, p_values: v, p_expected: ed.updated_at || null })
      : rpc('hiring_add', { p_values: Object.assign(v, { owner: $('hirOwner').value }), p_idem: ed.idem });
    write.then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        go.disabled = false;
        /* Changed by someone else: the sheet shuts over the fresh record and
           the message is drawn where it is read, under the record's head
           (the review of 2026-11-24: it was written into the shut sheet). */
        if (d.error === 'stale' && ed.id) {
          var stale = said(r);
          shutSheet();
          openRec(ed.id).then(function () { msg('hirRecMsg', stale, 'warn'); });
          return;
        }
        msg('hirSheetMsg', said(r), 'err');
        var k = { 'bad-name': 'hirName', 'bad-email': 'hirEmail', 'taken': 'hirEmail', 'bad-phone': 'hirPhone', 'bad-position': 'hirPosition', 'bad-source': 'hirSource', 'bad-cv': 'hirCvUrl', 'too-long': 'hirNote' }[d.error];
        if (k) $(k).focus();
        return;
      }
      var id = ed.id || d.id;
      var then = function (warn) {
        go.disabled = false;
        shutSheet();
        state.open = id; setUrl();
        load().then(function () { if (warn) msg('hirRecMsg', warn, 'warn'); });
      };
      if (!file) { then(); return; }
      uploadCv(id, file).then(function () { then(); }, function () {
        then('The candidate was saved, but the CV file was not uploaded. Choose it again in Edit.');
      });
    });
  }
  /* A CV file is kept in the private bucket under the candidate's own
     folder, then named on the candidate; the file it replaces is removed. */
  function uploadCv(id, file) {
    var safe = file.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-120) || 'cv.pdf';
    var path = id + '/' + Date.now() + '-' + safe;
    var was = state.rec && state.rec.id === id ? state.rec.cv_path : null;
    return db.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false }).then(function (r) {
      if (r.error) throw r.error;
      return rpc('hiring_save', { p_id: id, p_values: { cv_path: path, cv_name: file.name.slice(0, 200) }, p_expected: null });
    }).then(function (r) {
      if (r.error || (r.data || {}).error) throw new Error('not-saved');
      if (was && was !== path) db.storage.from(BUCKET).remove([was]).then(function () {}, function () {});
    });
  }

  /* ---- Interview scorecards (Settings, Hiring; step C) -------------- */
  var PEN = window.ADspaceIcons.glyph('pen');
  var hsc = { rows: null, wired: false };
  function hscMsg(t, k) { msg('hscMsg', t, k); }
  function hscRead() {
    return rpc('hiring_scorecards_list', {}).then(function (r) {
      var d = r.data || {};
      hsc.rows = r.error || d.error ? null : (d.rows || []);
      hsc.err = r.error || d.error ? r : null;
      hscPaint();
    });
  }
  function hscPaint() {
    var box = $('hscList');
    if (!box) return;
    if (hsc.err) { UI.failLine(box, 'The scorecards', said(hsc.err), hscRead); return; }
    if (!hsc.rows) { UI.skeleton(box, 3); return; }
    $('hscCount').textContent = hsc.rows.length + (hsc.rows.length === 1 ? ' scorecard' : ' scorecards');
    box.innerHTML = '<div class="ind-row ind-head is-hsc" aria-hidden="true"><span>Position</span><span>Criteria</span><span></span></div>' +
      hsc.rows.map(function (r) {
        return '<div class="ind-row is-hsc" data-id="' + esc(r.id) + '"><span class="ind-name hsc-pos">' + esc(r.position) + '</span>' +
          '<span class="hsc-crit">' + esc((r.criteria || []).join(' · ')) + '</span>' +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-k="edit" aria-label="Edit ' + esc(r.position) + '" title="Edit">' + PEN + '</button>' +
          (r.standard ? '' : '<span class="team-act"><button class="kmenu-btn" type="button" data-k="menu" aria-label="More actions for ' + esc(r.position) + '" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" hidden role="menu"><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-k="delete" data-need="team.hiring:manage">Delete</button></div></span>') +
          '</span></div>';
      }).join('');
  }
  /* A scorecard's position is one of Settings' positions, by its id
     (POSITIONS BY ID, 2026-12-09): the active ones and the one it holds. */
  function hscAsk(r) {
    if (r && r.standard) { hscAskWith(r, []); return; }
    window.ADspaceAdmin.jobLists().then(function (L) { hscAskWith(r, L.positions || []); },
      function () { hscMsg('The positions could not be loaded. Please try again.', 'err'); });
  }
  function hscAskWith(r, positions) {
    var held = r ? r.position_id : null;
    var choices = [['', 'Choose a position']].concat(positions.filter(function (x) { return x.active || x.id === held; })
      .map(function (x) { return [x.id, x.name]; }));
    window.ADspaceConfirm.ask({ title: r ? 'Edit ' + r.position : 'Add scorecard', go: r ? 'Save' : 'Add scorecard', wait: true,
      fields: (r && r.standard ? [] : [{ name: 'pos', label: 'Position', choices: choices, value: held || '' }]).concat([
               { name: 'crit', label: 'Criteria', rows: 6, value: r ? (r.criteria || []).join('\n') : '', placeholder: 'One per line', note: '3 to 8 criteria, each scored 1 to 5.' }]) },
    function (v) {
      var crit = String(v.crit || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!(r && r.standard) && !v.pos) return 'Choose a position.';
      return rpc('hiring_scorecard_save', { p_id: r ? r.id : null, p_position_id: r && r.standard ? null : v.pos, p_criteria: crit }).then(function (x) {
        var d = x.data || {};
        if (d.error === 'taken') return 'This position already has a scorecard. Edit it instead.';
        if (d.error === 'bad-position') return 'Choose a position.';
        if (x.error || d.error) return said(x);
        hscMsg('Saved.', 'ok'); hscRead();
        return '';
      });
    });
  }
  function openScorecards(opener) {
    var sh = $('hscSheet');
    if (!sh) return;
    if (!hsc.wired) {
      hsc.wired = true;
      $('hscCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('hscClose').addEventListener('click', function () { $('hscCancel').click(); });
      $('hscAdd').addEventListener('click', function () { hscMsg(''); hscAsk(null); });
      $('hscList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-k]'), row = b && b.closest('.ind-row');
        if (!row) return;
        var r = (hsc.rows || []).filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
        if (!r) return;
        var k = b.getAttribute('data-k');
        if (k === 'menu') {
          e.stopPropagation();
          var mn = row.querySelector('.kmenu'), open = mn.hidden;
          Array.prototype.forEach.call(document.querySelectorAll('#hscList .kmenu'), function (m) { m.hidden = true; });
          mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) { window.ADspaceMenu.tidy && window.ADspaceMenu.tidy(mn); window.ADspaceMenu.place(b, mn); }
          return;
        }
        if (k === 'edit') { hscMsg(''); hscAsk(r); return; }
        if (k === 'delete') {
          window.ADspaceConfirm.ask({ title: 'Delete', tone: 'danger', go: 'Delete', wait: true,
            body: 'The ' + r.position + ' scorecard will be deleted. Candidates for this position will be scored on the Standard scorecard. Scores already given are kept. This cannot be undone.' },
          function () {
            return rpc('hiring_scorecard_delete', { p_id: r.id }).then(function (x) {
              if (x.error || (x.data || {}).error) return said(x);
              hscMsg('Deleted.', 'ok'); hscRead(); return '';
            });
          });
        }
      });
    }
    hscMsg(''); hsc.rows = null; hsc.err = null; hscPaint();
    window.ADspaceSheet.show(sh, { opener: opener });
    hscRead();
  }

  /* ---- Voice screening sets (Settings › Templates; release 2b): each its
     own record, never a scorecard's (docs/rules/hiring.md). */
  var hvs = { rows: null, err: null, wired: false, today: '', positions: [], cards: [] };
  /* VOICE SCORECARD LINK (QR, 9 Dec): a set may inform one interview
     scorecard, each question one of its criteria; the scorecard then reads
     the screening's ratings beside each criterion as advice. */
  function hvsCardName(k) { return k.standard ? 'Standard' : k.position; }
  function hvsCard(r) {
    var now = r.scorecard ? r.scorecard.id : '';
    window.ADspaceConfirm.ask({ title: 'Link scorecard', go: 'Save', wait: true,
      field: { name: 'card', label: 'Scorecard', required: false, value: now,
        choices: [['', 'None']].concat(hvs.cards.map(function (k) { return [k.id, hvsCardName(k)]; })) } }, function (v) {
      var id = (v && typeof v === 'object' ? v.card : v) || null;
      return rpc('voice_set_scorecard', { p_id: r.id, p_scorecard: id }).then(function (x) {
        if (x.error || (x.data || {}).error) return said(x);
        hvsMsg('Saved.', 'ok'); hvsRead();
        return '';
      });
    });
  }
  function hvsMsg(t, k) { msg('hvsMsg', t, k); }
  function hvsRead() {
    hvsWarmRead();
    return rpc('voice_sets_read', {}).then(function (r) {
      var d = r.data || {};
      hvs.rows = r.error || d.error ? null : (d.sets || []);
      hvs.err = r.error || d.error ? r : null;
      hvs.today = d.today || window.ADspaceClock.today();
      hvs.positions = d.positions || [];
      hvs.cards = d.scorecards || [];
      hvsPaint();
    });
  }
  function hvsPaint() {
    var box = $('hvsList');
    if (!box) return;
    if (hvs.err) { UI.failLine(box, 'The voice screening sets', said(hvs.err), hvsRead); return; }
    if (!hvs.rows) { UI.skeleton(box, 3); return; }
    $('hvsCount').textContent = hvs.rows.length + (hvs.rows.length === 1 ? ' set' : ' sets');
    box.innerHTML = '<div class="ind-row ind-head is-hsc" aria-hidden="true"><span>Set</span><span>Questions</span><span></span></div>' +
      hvs.rows.map(function (r) {
        var l = r.live, n = l ? (l.set.questions || []).length : 0;
        var meta = (l ? [n + (n === 1 ? ' question' : ' questions'), l.set.limit + ' minutes', 'Version ' + l.version + ' from ' + day(l.from)]
            : r.planned ? [] : ['Not set up']).concat(r.planned ? ['Version ' + r.planned.version + ' from ' + day(r.planned.from)] : [])
          .concat((r.suggest || []).length ? ['Suggested for ' + r.suggest.map(function (x) { return x.name; }).join(', ')] : [])
          .concat(r.scorecard ? [hvsCardName(r.scorecard) + ' scorecard'] : []);
        return '<div class="ind-row is-hsc" data-id="' + esc(r.id) + '"><span class="ind-name hsc-pos">' + esc(r.name) + '</span>' +
          '<span class="hsc-crit">' + esc(meta.join(' · ')) + '</span>' +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-k="edit" aria-label="Edit ' + esc(r.name) + '" title="Edit">' + PEN + '</button>' +
          '<span class="team-act"><button class="kmenu-btn" type="button" data-k="menu" aria-label="More actions for ' + esc(r.name) + '" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" hidden role="menu">' +
              '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-k="copy">Duplicate</button>' +
              '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-k="rename">Rename</button>' +
              '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-k="card">Link scorecard</button>' +
              (r.standard ? '' : '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-k="remove">Remove</button>') +
            '</div></span></span></div>';
      }).join('');
  }
  /* The warm-up every set opens with (2026-12-01): one template, its own
     dated versions, drawn above the sets. */
  var hvw = { d: null, err: null };
  function hvsWarmRead() {
    hvw.d = null; hvw.err = null; hvsWarmPaint();
    return rpc('voice_warmup_read', {}).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) hvw.err = r; else hvw.d = d;
      hvsWarmPaint();
    });
  }
  function hvsWarmPaint() {
    var box = $('hvsWarm');
    if (!box) return;
    if (hvw.err) { UI.failLine(box, 'The warm-up', said(hvw.err), hvsWarmRead); return; }
    if (!hvw.d) { UI.skeleton(box, 1); return; }
    var l = hvw.d.live, pl = hvw.d.planned;
    var meta = (l ? [l.set.minutes + (l.set.minutes === 1 ? ' minute' : ' minutes'), 'Version ' + l.version + ' from ' + day(l.from)]
      : pl ? [] : ['Not set up']).concat(pl ? ['Version ' + pl.version + ' from ' + day(pl.from)] : []);
    box.innerHTML = '<div class="ind-row is-hsc"><span class="ind-name hsc-pos">Warm-up for all sets</span>' +
      '<span class="hsc-crit">' + esc(meta.join(' · ')) + '</span>' +
      '<span class="ind-acts"><button class="iconbtn" type="button" data-k="warm" aria-label="Edit warm-up" title="Edit">' + PEN + '</button></span></div>';
  }
  function hvsWarmAsk() {
    var d = hvw.d || {}, base = ((d.planned || d.live) || {}).set || {}, today = d.today || hvs.today || window.ADspaceClock.today();
    window.ADspaceConfirm.ask({ title: 'Warm-up for all sets', go: 'Save', wait: true, fields: [
      { name: 'steps', label: 'Interviewer instructions', rows: 8, value: base.steps || '', note: '{agency} and {position} are filled in for each call.' },
      { name: 'words', label: 'Reassurance', rows: 4, value: base.words || '' },
      { name: 'minutes', label: 'Warm-up allowance', inputMode: 'numeric', unit: 'minutes', half: true, value: String(base.minutes == null ? 2 : base.minutes) },
      { name: 'from', label: 'Applies from', type: 'date', min: today, half: true, value: today, required: true }] }, function (v) {
      var set = { steps: String(v.steps || '').trim(), words: String(v.words || '').trim(), minutes: Number(String(v.minutes || '').trim()) };
      return rpc('voice_warmup_save', { p_set: set, p_from: v.from }).then(function (x) {
        var r = x.data || {};
        if (r.error === 'past') return 'Choose an Applies from date of today or later.';
        if (x.error || r.error) return said(x);
        hvsMsg('Saved.', 'ok'); hvsWarmRead();
        return '';
      });
    });
  }
  var HVS_MAX = 10;
  function hvsAsk(r, copy) {
    var std = (hvs.rows || []).filter(function (x) { return x.standard; })[0];
    var src = r ? (r.live || r.planned) : (std && (std.live || std.planned));
    var base = (r && r.planned && !copy ? r.planned.set : src && src.set) || {};
    var qs = (base.questions || []).slice(0, HVS_MAX), w = base.english || {}, edit = r && !copy;
    /* Suggested for: Settings' positions by id (POSITIONS BY ID,
       2026-12-09), a tick each, the active ones and those the set holds. */
    var heldIds = edit ? (r.suggest || []).map(function (x) { return x.id; }) : [];
    var offer = hvs.positions.filter(function (x) { return x.active || heldIds.indexOf(x.id) > -1; });
    var crit = r && r.scorecard ? (r.scorecard.criteria || []) : [];
    var slots = Math.min(HVS_MAX, qs.length + 1), fields = (edit ? [] : [
      { name: 'name', label: 'Name', value: copy ? r.name + ' (copy)' : '', placeholder: 'Video Editor', head: 'The set' }])
      .concat(offer.map(function (x, n) {
        return { name: 'sp' + n, label: x.name, tick: true, half: true, value: heldIds.indexOf(x.id) > -1, head: n === 0 ? 'Suggested for' : '' };
      }))
      .concat([
      { name: 'opening', label: 'Opening line', rows: 2, value: base.opening || '', head: 'The call' },
      { name: 'tone', label: 'Tone', value: base.tone || '', required: false },
      { name: 'limit', label: 'Time limit', inputMode: 'numeric', unit: 'minutes', half: true, value: String(base.limit || 10) }])
      .concat(edit ? [{ name: 'from', label: 'Applies from', type: 'date', min: hvs.today, half: true, value: hvs.today, required: true }] : [])
      .concat([{ name: 'rules', label: 'Interviewer instructions', rows: 6, value: base.rules || '' }]);
    for (var i = 0; i < slots; i++) {
      var q = qs[i] || {};
      fields.push({ name: 'q' + i, label: 'Question', rows: 2, value: q.q || '', required: i === 0, head: 'Question ' + (i + 1) });
      fields.push({ name: 'f' + i, label: 'Follow-up', value: q.follow || '', required: false });
      fields.push({ name: 'g' + i, label: 'Expected answer', rows: 2, value: q.good || '', required: false });
      if (crit.length) fields.push({ name: 'c' + i, label: 'Scorecard criterion', required: false, value: crit.indexOf(q.criterion) >= 0 ? q.criterion : '',
        choices: [['', 'None']].concat(crit.map(function (k) { return [k, k]; })) });
    }
    VS_ENG.forEach(function (k, n) {
      fields.push({ name: 'w_' + k[0], label: k[1], inputMode: 'numeric', unit: '%', half: true, value: String(w[k[0]] == null ? 25 : w[k[0]]), head: n === 0 ? 'English weights' : '' });
    });
    window.ADspaceConfirm.ask({ title: edit ? r.name : 'Add set', go: edit ? 'Save' : 'Add set', wait: true, fields: fields }, function (v) {
      var set = { opening: String(v.opening || '').trim(), tone: String(v.tone || '').trim(), rules: String(v.rules || '').trim(),
        limit: Number(String(v.limit || '').trim()), questions: [], english: {} };
      for (var j = 0; j < slots; j++) {
        var qt = String(v['q' + j] || '').trim();
        if (qt) set.questions.push({ q: qt, follow: String(v['f' + j] || '').trim(), good: String(v['g' + j] || '').trim(), criterion: String(v['c' + j] || '') });
      }
      VS_ENG.forEach(function (k) { set.english[k[0]] = Number(String(v['w_' + k[0]] || '').trim()); });
      var sug = offer.filter(function (x, n) { return v['sp' + n] === 'on'; }).map(function (x) { return x.id; });
      var call = edit ? rpc('voice_set_save', { p_id: r.id, p_set: set, p_from: v.from, p_suggest: sug })
        : rpc('voice_set_add', { p_name: String(v.name || '').trim(), p_suggest: sug, p_set: set });
      return call.then(function (x) {
        var d = x.data || {};
        if (d.error === 'past') return 'Choose an Applies from date of today or later.';
        if (x.error || d.error) return said(x);
        /* A copy informs the scorecard its original does. */
        var linked = copy && r.scorecard ? rpc('voice_set_scorecard', { p_id: d.id, p_scorecard: r.scorecard.id }) : Promise.resolve(null);
        return linked.then(function () {
          hvsMsg(edit ? 'Saved.' : 'Set added.', 'ok'); hvsRead();
          return '';
        });
      });
    });
  }
  function hvsRename(r) {
    window.ADspaceConfirm.ask({ title: 'Rename set', go: 'Save', wait: true,
      field: { label: 'Name', value: r.name, need: 'Enter a name.' } }, function (v) {
      return rpc('voice_set_rename', { p_id: r.id, p_name: String(v || '').trim() }).then(function (x) {
        if (x.error || (x.data || {}).error) return said(x);
        hvsMsg('Saved.', 'ok'); hvsRead(); return '';
      });
    });
  }
  function hvsRemove(r) {
    rpc('voice_set_remove', { p_id: r.id }).then(function (x) {
      if (x.error || (x.data || {}).error) { hvsMsg(said(x), 'err'); return; }
      hvsRead().then(function () {
        if (bridge.undoHere) bridge.undoHere(r.name + ' removed.', function () {
          return rpc('voice_set_remove', { p_id: r.id, p_undo: true }).then(function (u) {
            if (u.error || (u.data || {}).error) hvsMsg(said(u), 'err');
            hvsRead();
          });
        }, $('hvsMsg'));
      });
    });
  }
  function openVoiceSets(opener) {
    var sh = $('hvsSheet');
    if (!sh) return;
    if (!hvs.wired) {
      hvs.wired = true;
      $('hvsCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('hvsClose').addEventListener('click', function () { $('hvsCancel').click(); });
      $('hvsAdd').addEventListener('click', function () { hvsMsg(''); hvsAsk(null); });
      $('hvsWarm').addEventListener('click', function (e) {
        if (e.target.closest('[data-k="warm"]')) { hvsMsg(''); hvsWarmAsk(); }
      });
      $('hvsList').addEventListener('click', function (e) {
        var b = e.target.closest('[data-k]'), row = b && b.closest('.ind-row');
        if (!row) return;
        var r = (hvs.rows || []).filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
        if (!r) return;
        var k = b.getAttribute('data-k');
        if (k === 'menu') {
          e.stopPropagation();
          var mn = row.querySelector('.kmenu'), open = mn.hidden;
          Array.prototype.forEach.call(document.querySelectorAll('#hvsList .kmenu'), function (m) { m.hidden = true; });
          mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) { window.ADspaceMenu.tidy && window.ADspaceMenu.tidy(mn); window.ADspaceMenu.place(b, mn); }
          return;
        }
        Array.prototype.forEach.call(document.querySelectorAll('#hvsList .kmenu'), function (m) { m.hidden = true; });
        hvsMsg('');
        if (k === 'edit') hvsAsk(r);
        if (k === 'copy') hvsAsk(r, true);
        if (k === 'rename') hvsRename(r);
        if (k === 'card') hvsCard(r);
        if (k === 'remove') hvsRemove(r);
      });
    }
    hvsMsg(''); hvs.rows = null; hvs.err = null; hvsPaint();
    window.ADspaceSheet.show(sh, { opener: opener });
    hvsRead();
  }
  /* Settings' row: how many sets there are. */
  function voiceSetsLine() {
    return rpc('voice_sets_read', {}).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw r.error || new Error(d.error);
      var n = (d.sets || []).length;
      return n + (n === 1 ? ' set' : ' sets');
    });
  }

  /* Hiring's ⋯ › Interview scorecards and Voice questions (the Settings review R3). */
  if (window.ADspaceAdmin && window.ADspaceAdmin.tool) { window.ADspaceAdmin.tool('scorecards', openScorecards); window.ADspaceAdmin.tool('voicesets', openVoiceSets); }
  window.ADspaceHiring = { enter: enter, urlState: urlState, openScorecards: openScorecards, openVoiceSets: openVoiceSets, voiceSetsLine: voiceSetsLine, STEP: STEP };
  /* The section opened before this script arrived enters it now. */
  if (bridge.hiringReady) bridge.hiringReady({ enter: enter, urlState: urlState });
})();

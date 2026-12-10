/*
 * Team — people and the groups they belong to.
 *
 * A person is in one group. The group says which sections its members open,
 * whether they see billing and the activity record, and whether they may
 * remove things. The database enforces it: the switches on a group are
 * copied onto its members by trigger and read by every policy.
 */
(function () {
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  var bridge = window.ADspaceAdmin || {};
  /* What the database lets this colleague change here: a member and a group
     are written at Team Full control (`team_admin`), and a colleague's
     invitation is an admin's alone (`invite-member`). A control the database
     would refuse is not drawn (audit, 2026-10-03). */
  function may(key, level) { return Boolean(bridge.may && bridge.may(key, level)); }
  var log = bridge.log || function () {};
  var me = bridge.me || function () { return null; };
  /* The departments are the one list kept in Settings (2026-10-23), read
     once beside me(), each named by its id (2026-12-08). */
  function deptName(id) {
    var A = window.ADspaceAdmin;
    return id && A && A.deptName ? A.deptName(id) : '';
  }
  /* The departments offered: the active ones, and the one a colleague is
     in though it stopped being offered. */
  function deptChoices(current) {
    var A = window.ADspaceAdmin, list = A && A.depts ? A.depts() : [];
    return list.filter(function (d) { return d.active || d.id === current; }).map(function (d) { return [d.id, d.name]; });
  }
  /* The sheet's Department: Not set and the departments, a segment while it
     holds four choices or fewer, else the select. */
  function fillDept(current) {
    var sel = document.getElementById('tmDept');
    if (!sel) return;
    var want = [['', 'Not set']].concat(deptChoices(current));
    var have = Array.prototype.map.call(sel.options, function (o) { return o.value + '|' + o.text; }).join('\n');
    if (have !== want.map(function (o) { return o[0] + '|' + o[1]; }).join('\n')) {
      sel.innerHTML = '';
      want.forEach(function (o) { sel.add(new Option(o[1], o[0])); });
    }
    if (window.ADspaceForm && window.ADspaceForm.segFit) window.ADspaceForm.segFit(sel);
    sel.value = current || '';
  }

  function esc(s) { return window.ADspaceWords.esc(s); }
  /* A success line goes after 8 seconds, as the Undo bar does, so a later
     act never reads under an earlier one's Saved. (TEAM-11, 2026-10-14);
     a refusal or a warning stays until the next act replaces it. */
  var msgTimers = {};
  function msg(id, text, kind) {
    /* An act pressed on a colleague's record answers on the record's own
       line, never the list's out of sight (TEAM-3, 2026-10-22). */
    if (id === 'teamMsg' && rec.id && $('mrecMsg') && !$('teamRec').hidden) id = 'mrecMsg';
    /* The record repaints after the read an act starts, so what it said is
       kept for its next paint (`rec.said`). */
    if (id === 'mrecMsg') rec.said = text ? { id: rec.id, text: text, kind: kind } : null;
    var el = $(id); if (!el) return;
    el.textContent = text || ''; el.className = 'msg' + (kind ? ' ' + kind : '');
    clearTimeout(msgTimers[id]);
    if (kind === 'ok' && text) msgTimers[id] = setTimeout(function () {
      if (el.textContent === text) { el.textContent = ''; el.className = 'msg'; }
    }, 8000);
  }

  /* The way back, drawn where the act lands: one line and Undo, eight
     seconds, under `host`, as the console's own undo line. */
  var undoTimer = null;
  function undoHere(text, undo, host) {
    if (!host || !host.parentNode) return;
    var bar = host.parentNode.querySelector(':scope > .undobar-here');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'undobar undobar-here';
      host.parentNode.insertBefore(bar, host.nextSibling);
    }
    var shut = function () { if (bar.parentNode) bar.parentNode.removeChild(bar); };
    bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
    bar.querySelector('button').addEventListener('click', function () { clearTimeout(undoTimer); shut(); undo(); });
    clearTimeout(undoTimer);
    undoTimer = setTimeout(shut, 8000);
  }

  /* ACCESS IS A LEVEL PER SECTION.
     It used to be eight booleans, six of them all-or-nothing section access
     and one — `can_remove` — a single hard-delete authority shared by
     clients, contacts, letters, rate card lines, short links, creators and
     content sets. Granting it so a group could delete one of those granted
     all of them.

     Four levels, ranked, drawn on reversibility rather than on
     add/edit/delete/share: add, edit and publish can all be undone (Unpublish
     exists), a permanent deletion cannot. A matrix of sections against verbs
     would be twenty eight switches per group, about sixteen of which name
     nothing this portal does, and this page already replaced one permission
     matrix for exactly that reason. */
  /* The words the user chose (2026-10-01): No Access, View, Manage, Full
     Access. Only the words moved; the stored keys (none, view, work,
     manage) and what each opens are as they were. */
  /* Renamed with the access restructure (2026-11-17, plan version 4):
     Off, View, Edit, Full control. The stored keys never move. */
  var LEVELS = [
    ['none',   'Off'],
    ['view',   'View'],
    ['work',   'Edit'],
    ['manage', 'Full control']
  ];
  var LEVEL_WORD = window.ADspaceWords.line.accessLevel;
  /* The group's switches (GROUP SWITCHES, 2026-11-17): set once, above
     every section, each under the portal's own switch where it has one. */
  var GSW = [
    ['ai_on', 'Use AI', 'Write with AI, the Assistant and Draw with AI.'],
    ['email_on', 'Send email', 'Emails sent by hand to clients, suppliers and others.'],
    ['whatsapp_on', 'Send WhatsApp', 'WhatsApp templates sent by hand.'],
    ['sensitive_on', 'See billing and bank details', 'Client billing, invoice amounts and payments, and creator and supplier bank details, at the level each section gives.']
  ];
  var GSW_PRESET = { admin: ['ai_on', 'email_on', 'whatsapp_on', 'sensitive_on'], manager: ['ai_on', 'email_on', 'whatsapp_on', 'sensitive_on'],
    staff: ['ai_on'], viewer: [] };
  var SCOPE_WORD = { all: 'All clients', own: 'Own clients only' };
  function readScope() { var el = document.getElementById('grScope'); return el && el.value === 'own' ? 'own' : 'all'; }
  var SCOPE_CLASH = 'Own clients only cannot be given with the Activity record, which shows every client. Set the Activity record to Off, or choose All clients.';
  function scopeClash(access, scope, admin) {
    if (scope !== 'own' || admin) return false;
    return Object.keys(access || {}).some(function (k) {
      return (k === 'activity' || k.indexOf('activity.') === 0) && access[k] && access[k] !== 'none';
    });
  }

  /* Each section offers the levels that mean something in it. The activity
     record is a log, so it is read or not read; administering the team is one
     authority rather than a ladder. */
  /* The rail's order, so a person granting access reads the sections in the
     sequence they will meet them on the screen. */
  var SECTIONS = [
    /* Operations, which the console calls My Work: View works your own
       tasks, Work also creates them, Manage also assigns an owner. The four
       parts under it are the exception to the rule below. */
    ['ops',       'My Work',           ['none', 'view', 'work', 'manage']],
    ['review',    'Content Review',    ['none', 'view', 'work', 'manage']],
    /* A shoot's video scripts, approved by the client and ticked on the day
       (2026-10-09). */
    ['scripts',   'Video Scripts',     ['none', 'view', 'work', 'manage']],
    /* Client reports are prepared here and published to the client portal.
       Their own section (2026-09-25), so a colleague can prepare reports
       without reading client records; Clients View still reads a client's
       finished reports on the record. */
    ['reports',   'Reports',           ['none', 'view', 'work', 'manage']],
    /* WhatsApp (2026-10-10): View reads the messages sent, Manage sends,
       Full control chooses the templates; the last of the Work chunk, as the
       rail and the panel's chunks read (N1, 2026-10-24). */
    ['whatsapp',  'Messages',          ['none', 'view', 'work', 'manage']],
    ['clients',   'Clients',           ['none', 'view', 'work', 'manage']],
    ['campaigns', 'Creators',          ['none', 'view', 'work', 'manage']],
    ['suppliers', 'Suppliers',         ['none', 'view', 'work', 'manage']],
    /* The documents issued and the serials the verify page answers; HR
       letters are a part of it, gated apart, because a colleague's letter is
       read by fewer people than a client's. Named as the nav names it: the
       ladder's key stays `register`, which is an address and not copy, but a
       panel granting "Register" while the rail read Documents made somebody
       check twice which one they had. */
    ['register',  'Documents',         ['none', 'view', 'work', 'manage']],
    /* Services: the rate card is read at View and changed at Full Access
       alone; no function asks Manage (N3, 2026-10-24). */
    ['services',  'Services',          ['none', 'view', 'manage']],
    ['links',     'Short Links',       ['none', 'view', 'work', 'manage']],
    ['team',      'Team',              ['none', 'manage']],
    ['activity',  'Activity record',   ['none', 'view']]
  ];

  /* A PART IS AN EXCEPTION TO ITS SECTION. Each section is made of the panes
     and lists below, and a part left at Same as section stores nothing: the
     database and the page both read the part's own level where one is set
     and the section's where none is. So the ordinary group is one select per
     section, and the group that may work Clients but not read Billing sets
     that one part and nothing else. Billing was a switch beside the ladder
     until 2026-09-22; it is a part now, with the same four levels. */
  var PARTS = {
    /* Each tab of a client's record is a part (2026-10-22, the user: "AMV
       quote, AMV Service Lines, AMV Issue documents"): Quotations, Brand and
       Checklists apart from the lines, the letters and the record itself. */
    clients:   [['contacts', 'Contacts'], ['quotes', 'Quotations'], ['services', 'Service lines'],
                ['documents', 'Letters'], ['requests', 'Requests'], ['calls', 'Calls and visits'],
                ['brand', 'Brand'], ['checklists', 'Checklists'],
                /* The lead stages and Past (2026-10-03): No Access, View or
                   Manage on those records, and on everything filed under
                   them in every section (`client_row_seen`). */
                ['leads', 'Leads'], ['past', 'Past clients'],
                /* Mark a client VIC, or remove it (2026-10-15): granted, an
                   admin's by itself. */
                ['vic', 'Mark VIC clients']],
    /* Each send from a record follows WhatsApp or is shut (2026-10-10):
       they replaced the Clients, Reports and Creator Campaigns parts. */
    /* Sending is the group's Send WhatsApp and Send email (GROUP SWITCHES,
       2026-11-17); the five WhatsApp parts are no longer offered. */
    whatsapp:  [],
    review:    [['sets', 'Content sets'], ['settings', 'Client settings']],
    campaigns: [['campaigns', 'Campaigns'], ['creators', 'Creators List'], ['finance', 'Finance'],
                /* A file the client approved, hidden and then deleted for good
                   (audit S6, 2026-10-10): granted, an admin's by itself. */
                ['files_delete', 'Delete approved files']],
    register:  [['documents', 'Client documents'], ['hr', 'HR Letters'], ['types', 'Document types']],
    /* A supplier's NRIC and bank details (2026-10-18): granted, an admin's by
       itself, read at View and written at Work. */
    /* Client billing, creator payment details and supplier bank details
       are the group's Billing and bank details (GROUP SWITCHES, 2026-11-17). */
    suppliers: [],
    /* The record is already read a section at a time — the tab strip is its
       own — and its access was one switch over all of them, so opening the
       campaigns log to the team opened every client's billing change and
       every letter with it. Each tab is a part, and the database decides
       which rows arrive: `activity_section()` maps a tag to the section the
       console files it under, and the read policy asks the part. */
    activity:  [['ops', 'My Work'], ['review', 'Content Review'], ['scripts', 'Video Scripts'],
                ['reports', 'Reports'], ['whatsapp', 'Messages'],
                ['clients', 'Clients'], ['campaigns', 'Creators'], ['suppliers', 'Suppliers'],
                ['register', 'Documents'],
                /* An HR letter's history, read with HR Letters too (S5). */
                ['hr', 'HR Letters'], ['services', 'Services'], ['links', 'Short Links'],
                ['team', 'Team'], ['handbook', 'Handbook']],
    /* THESE FOUR ARE THE EXCEPTION. Every other part is a pane *inside* its
       section's job, so it falls back to the section: a group that works
       Clients works its Billing pane unless somebody says otherwise. These
       four are the other direction — seeing every colleague's queue, reading
       the reports, editing the templates and correcting somebody else's
       hours are all *more* than "work my own tasks". So they are granted and
       never inherited, in the page and in `ops_granted()` alike, and their
       unset option reads No access rather than Same as section. */
    /* The three views of a person's own work (2026-09-24, the user asked for
       each view to be granted on its own) follow the section unless set:
       they show or hide a view of the same tasks, so the database's own
       rules on which tasks arrive are unchanged. Workload reads the whole
       team's queue and Report the team's figures, so those two are granted. */
    ops:       [['list', 'List view'], ['board', 'Board view'], ['calendar', 'Calendar view'],
                ['all', 'The whole team\'s tasks'], ['reports', 'Team figures on the Dashboard'],
                ['workflows', 'Templates and repeating tasks'], ['time', 'Another person\'s time records'],
                /* What an admin alone did before (2026-10-07): an admin's by
                   itself, any other group's once set. */
                ['numbering', 'Task numbering'], ['override', 'Move anyone\'s task and due date'],
                /* OUTSTATION RECORD (2026-11-23): every trip, read only. */
                ['outstation', 'Every outstation trip']],
    /* Everybody's monthly performance review: View reads them, Work scores,
       releases and answers disputes, Manage also reopens a final record.
       Granted like the four above, because administering the team is not
       reading its scores, and the master code is asked for on top. */
    team:      [['performance', 'Performance reviews'],
                /* Named as the Settings rows they open (2026-11-26, the
                   Groups review): Settings, Page availability. */
                ['perfadmin', 'Performance admin'],
                ['settings', 'Settings'], ['upgrade', 'Page availability'],
                ['invite', 'Send invitation'], ['handbook', 'Handbook files'], ['announce', 'Announcements'],
                /* A notice to all colleagues or to those chosen (2026-10-09). */
                ['notice', 'Notices'],
                /* Trends and forecasts (2026-10-25); since phase 3
                   (2026-11-13) the charts follow their sections, and this
                   part writes the AI analysis alone. */
                ['analytics', 'AI analysis on Analytics'],
                /* A colleague's employee record, salary and the AutoCount
                   HRMS import (2026-11-16, Hiring and People H1). */
                ['personnel', 'Employee records and salary'],
                /* Hiring (2026-11-16): every candidate, adding them and the
                   colleagues on each. A colleague added to one candidate
                   sees that candidate alone without it. */
                ['hiring', 'Hiring'],
                /* A colleague's signed-in devices, each signed out on its
                   own (2026-11-20). */
                ['sessions', 'Signed-in devices'],
                /* Taking shared equipment out and back at /scan/
                   (2026-12-06, QR): granted, an admin's by itself and
                   every group's standing that day. */
                ['scan', 'Scan shared equipment'],
                /* Company assets (2026-12-05): a tab of Team, following
                   it unless set; View reads the register, Edit adds,
                   assigns and receives, Full control deletes. */
                ['assets', 'Company assets']],
    /* A report carrying a white-label client's logo, and the White label
       tick on a client's Brand (2026-10-07): granted, an admin's by itself
       and any other group's once set. */
    reports:   [['whitelabel', 'White label'], ['transfer', 'Transfer client'], ['ai', 'AI usage and limits'],
                /* Import from Meta and the audit against Meta (2026-10-10):
                   granted, an admin's by itself, and read only while the
                   Business setting Meta checks is On. */
                ['meta', 'Meta import and audit']]
  };
  /* The parts that are granted rather than inherited: the console's one
     list (ADspaceAdmin.GRANTED), which the database's access_keys holds too. */
  function granted() { return (window.ADspaceAdmin && window.ADspaceAdmin.GRANTED) || {}; }
  function isGranted(key) { return Boolean(granted()[key]); }
  /* A part that follows its section or is shut, and nothing between: the
     three My Work views, and each WhatsApp send (2026-10-10), which asks
     the section at Manage as well as itself. */
  /* The Dashboard (2026-10-11, option A the user chose): one row above the
     sections, On or Off. It is the key `overview` in the access map,
     stored only as `none`: On stores nothing, which is how every group
     stood before, so the page is offered where one of its cards is
     allowed. Off only hides the page; each card still asks Full
     Access on its own section. */
  var DASH = 'overview';
  /* Since the revamp (2026-11-13) every colleague has the Dashboard's Me
     tab; this row decides the Team tabs alone. */
  var DASH_DESC = { on: 'Shows the Team tabs with the cards of each section the group has at Full control.', none: 'The Team tabs are hidden. Me is always shown.',
    empty: 'The Team tabs are empty, as this group has no section at Full control. Give it Full control of a section.' };
  /* Analytics (2026-12-02): `analytics` in the access map, stored only as
     `none`, as the Dashboard's is. */
  var ANL = 'analytics';
  var ANL_DESC = { on: 'Shows the charts of each section the group can view.', none: 'Analytics and the Dashboard\'s Cash flow figures are hidden.' };
  var VIEW_PARTS = { 'ops.list': 1, 'ops.board': 1, 'ops.calendar': 1 };

  /* The levels a part is actually asked for, read off the database's own
     checks (2026-09-24, the user found a select offering levels that did
     nothing): the whole team's queue and the reports are only ever read, the
     templates are read and edited, another person's hours are corrected at
     Manage alone, and every Activity record tab is read or not read. A part
     not named here takes all three. The unset option is the first line, so a
     granted part reads No access once and not twice. */
  var PART_LEVELS = {
    'ops.all': ['view'], 'ops.reports': ['view'], 'ops.workflows': ['view', 'work'],
    'ops.list': ['view'], 'ops.board': ['view'], 'ops.calendar': ['view'],
    'ops.time': ['manage'], 'team.performance': ['view', 'work', 'manage'], 'reports.whitelabel': ['work'],
    'ops.numbering': ['work'], 'ops.override': ['work'], 'team.perfadmin': ['work'], 'team.settings': ['work'],
    'team.upgrade': ['work'], 'team.invite': ['work'], 'team.handbook': ['work'], 'reports.transfer': ['work'],
    'reports.ai': ['work'], 'team.announce': ['work'], 'register.types': ['work'],
    'team.notice': ['work'], 'reports.meta': ['work'], 'campaigns.files_delete': ['work'], 'clients.vic': ['work'], 'team.analytics': ['work'], 'team.personnel': ['work'], 'team.hiring': ['work', 'manage'], 'team.sessions': ['work'], 'team.scan': ['work'], 'ops.outstation': ['view'],
    /* Leads and Past clients narrow the Clients level and never widen it;
       removing a client stays with Clients Full control. */
    'clients.leads': ['view', 'work'], 'clients.past': ['view', 'work']
  };
  function partLevels(key) {
    if (PART_LEVELS[key]) return PART_LEVELS[key];
    if (key.indexOf('activity.') === 0) return ['view'];
    return ['view', 'work', 'manage'];
  }
  var RANK = { none: 0, view: 1, work: 2, manage: 3 };
  /* Whether a part's level says something its section does not. A view-only
     part that follows its section (the three My Work views) is the same as
     the section whenever the section opens at all: View on the List view of
     a group that works My Work is not an exception. */
  function adds(key, held, same) {
    if (!held || held === same) return false;
    var only = partLevels(key);
    if (VIEW_PARTS[key] && held !== 'none' && RANK[same] >= RANK[only[0]]) return false;
    return true;
  }
  /* A level stored before the select was narrowed is shown as what it
     grants: `work` on the team's queue grants reading it, which is View; `work`
     on another person's hours grants nothing, because only Manage is asked. */
  function offered(key, v) {
    if (!v || v === 'none') return v;
    var list = partLevels(key);
    if (list.indexOf(v) > -1) return v;
    var best = '';
    list.forEach(function (l) { if (RANK[l] <= RANK[v]) best = l; });
    if (best) return best;
    return isGranted(key) ? '' : 'none';
  }

  /* What a part holds that its section does not. An inherited part falls back
     to its section, so a stored level equal to it changes nothing; a granted
     part falls back to no access, so a stored `none` changes nothing either.
     Either way the answer is the empty string, which is Same as section on
     the panel and the absence of a key in the database. */
  function exceptionOf(acc, key) {
    var held = (acc && acc[key]) || '';
    if (!held) return '';
    var sec = key.split('.')[0];
    var same = isGranted(key) ? 'none' : ((acc && acc[sec]) || 'none');
    return adds(key, held, same) ? held : '';
  }

  /* A section's stored level as the levels it offers: Services stored at
     Manage reads View, which is all Manage opens there (N3). */
  function secLevel(k, v) {
    var sec = SECTIONS.filter(function (x) { return x[0] === k; })[0];
    v = v || 'none';
    if (!sec || sec[2].indexOf(v) > -1) return v;
    var best = 'none';
    sec[2].forEach(function (l) { if (RANK[l] <= RANK[v]) best = l; });
    return best;
  }
  function accessOf(r) {
    var a = r && r.access;
    if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = null; } }
    return a || {};
  }

  var state = { rows: [], roles: [], editing: null };

  var DOTS = window.ADspaceIcons.glyph('more');
  function menuItem(action, label, cls, disabled) {
    // Its group from the standard's one table (js/menu.js); never greyed.
    return window.ADspaceMenu.item(action, label, '', '', disabled ? 'disabled' : '');
  }
  function menuBtn(items) {
    return '<span class="team-act">' +
      '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" data-menu hidden>' + items + '</div></span>';
  }
  /* A row whose ⋯ would hold nothing keeps its cell and draws no ⋯. */
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#sectionTeam .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#sectionTeam .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function wireMenu(el) {
    var btn = el.querySelector('[data-a="menu"]'), menu = el.querySelector('[data-menu]');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutMenus();
      // Placed on the viewport, so the table's overflow cannot clip it.
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) {
        window.ADspaceMenu.place(btn, menu);
      }
    });
  }
  window.ADspaceMenu.onScroll(shutMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#sectionTeam .team-act')) shutMenus();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutMenus(); });

  /* A refused read says so on both lists with Try again, never a skeleton
     left standing or the database's words (TEAM2-2, 2026-10-24). */
  function loadFailed() {
    state.loading = false;
    state.failed = true;
    var again = function () { load(); };
    UI().failLine($('groupList'), 'The groups', '', again);
    UI().failLine($('teamList'), 'The team', '', again);
    var c = $('teamCount'); if (c) c.textContent = '';
    var g = $('groupCount'); if (g) g.textContent = '';
    paintRec();
  }
  /* OVERSEAS ACCESS ON THE RECORD (2026-10-24; the user: approval sits on
     each colleague's record). An admin reads `abroad_list()` with the team,
     one request: the record's Overview holds the colleague's requests of
     the last 90 days, and the list names one waiting. Nobody else reads it. */
  function readAbroad() {
    state.abroad = null;
    if (!amAdmin()) return Promise.resolve();
    return Promise.resolve(db.rpc('abroad_list')).then(function (r) {
      var d = r && r.data;
      if (!r || r.error || !d || d.error) return;
      state.abroad = d.rows || []; state.abDays = d.days; state.abToday = d.today;
    }).catch(function () {});
  }
  function abroadOf(id) { return (state.abroad || []).filter(function (x) { return x.member === id; }); }
  function abroadWaiting(id) { return abroadOf(id).some(function (x) { return x.status === 'waiting'; }); }
  function whereWord(code) {
    if (!code) return 'Unknown';
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch (e) { return code; }
  }
  var AB_WORD = { waiting: ['is-warn', 'Waiting'], approved: ['is-ok', 'Approved'], declined: ['is-off', 'Declined'],
                  ended: ['is-off', 'Ended'], expired: ['is-off', 'Ended'] };
  var AB_SAID = { denied: 'Only an admin can decide overseas access. Please ask an admin.', 'not-found': 'This request no longer exists.', 'not-waiting': 'That request has already been decided.',
                  'not-approved': 'That access has already ended.', 'too-long': 'Enter a note of 300 characters at most.' };
  function abroadGroup(m) {
    var rows = abroadOf(m.id);
    if (!rows.length) return '';
    var C = window.ADspaceClock;
    var now = rows.filter(function (x) { return x.status === 'waiting' || x.status === 'approved'; })[0];
    var earlier = rows.filter(function (x) { return x !== now; });
    var act = '';
    if (now && now.status === 'waiting') {
      act = '<span class="mrec-acts"><button class="btn btn-sm" type="button" data-ab="decline">Decline</button>' +
        '<button class="btn btn-sm btn-primary" type="button" data-ab="approve">Approve</button></span>';
    } else if (now) {
      act = menuBtn('<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-ab="end">End access</button>');
    }
    var state1 = function (x) { var w = AB_WORD[x.status] || AB_WORD.ended; return '<span class="chip-state ' + w[0] + '">' + w[1] + '</span>'; };
    var body = now ? '<dl class="ovfacts">' +
      '<div><dt>From</dt><dd>' + esc(whereWord(now.country)) + '</dd></div>' +
      '<div><dt>Reason</dt><dd>' + esc(now.reason || '') + '</dd></div>' +
      '<div><dt>Until</dt><dd>' + esc(C.date(now.until)) + '</dd></div>' +
      '<div><dt>State</dt><dd>' + state1(now) + '</dd></div>' +
      (now.decided_by ? '<div><dt>Decided by</dt><dd>' + esc(now.decided_by) + '</dd></div>' : '') +
      (now.note ? '<div><dt>Note</dt><dd>' + esc(now.note) + '</dd></div>' : '') + '</dl>' : '';
    if (earlier.length) {
      body += '<div class="mrec-abpast">' + (now ? '<h5 class="mrec-abhead">Earlier</h5>' : '') + earlier.map(function (x) {
        var bits = [whereWord(x.country), 'until ' + C.date(x.until), x.decided_by ? (AB_WORD[x.status] || AB_WORD.ended)[1] + ' by ' + x.decided_by : ''].filter(Boolean);
        return '<div class="mrec-abrow"><span class="mrec-row-who"><b>' + esc(x.reason || '') + '</b><small>' +
          bits.map(function (b) { return '<span class="team-part">' + esc(b) + '</span>'; }).join(' · ') + '</small></span>' + state1(x) + '</div>';
      }).join('') + '</div>';
    }
    return group('Overseas access', body, act);
  }
  function wireAbroad(m, host) {
    var box = host.querySelector('[data-ab]') && host.querySelector('[data-ab]').closest('.readgroup');
    if (!box) return;
    wireMenu(box);
    var x = abroadOf(m.id).filter(function (r) { return r.status === 'waiting' || r.status === 'approved'; })[0];
    if (!x) return;
    var after = function (r, text) {
      var d = r && r.data;
      if (!r || r.error || !d || d.error) {
        if (d && d.error === 'bad-until') return 'Choose a day from today to ' + window.ADspaceClock.date(d.max) + '.';
        return (d && AB_SAID[d.error]) || (r && r.error && /function|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : 'Not saved.');
      }
      state.abroad = d.rows || []; state.abDays = d.days; state.abToday = d.today;
      paintMembers();
      if (rec.id === m.id && rec.pane === 'overview' && $('mrecOv')) paneOverview(m, $('mrecOv'));
      msg('mrecMsg', text, 'ok');
      return '';
    };
    var who = m.name || 'The colleague';
    Array.prototype.forEach.call(box.querySelectorAll('[data-ab]'), function (b) {
      b.addEventListener('click', function () {
        shutMenus();
        var a = b.getAttribute('data-ab'), C = window.ADspaceClock;
        if (a === 'approve') {
          var today = state.abToday || C.today(), max = C.addDays(today, state.abDays || 14);
          window.ADspaceConfirm.ask({
            title: 'Approve overseas access?', go: 'Approve', wait: true,
            body: who + ' can use the console from ' + whereWord(x.country) + ' until the end of the day chosen, ' + (state.abDays || 14) + ' days at most.',
            fields: [{ name: 'until', label: 'Until', type: 'date', value: x.until > max ? max : x.until, min: today, max: max, required: true },
              { name: 'note', label: 'Note', placeholder: 'Optional', required: false }],
            check: function (v) { return !v.until || v.until < today || v.until > max ? 'Choose a day from today to ' + C.date(max) + '.' : ''; }
          }, function (v) {
            return db.rpc('abroad_decide', { p_id: x.id, p_approve: true, p_until: v.until, p_note: v.note || null })
              .then(function (r) { return after(r, 'Approved.'); }).catch(function () { return 'Not saved.'; });
          });
        } else if (a === 'decline') {
          window.ADspaceConfirm.ask({
            title: 'Decline overseas access?', go: 'Decline', tone: 'warn', wait: true,
            body: who + ' will be told, with the note, and may ask again.',
            fields: [{ name: 'note', label: 'Note', placeholder: 'Optional', required: false }]
          }, function (v) {
            return db.rpc('abroad_decide', { p_id: x.id, p_approve: false, p_until: null, p_note: v.note || null })
              .then(function (r) { return after(r, 'Declined.'); }).catch(function () { return 'Not saved.'; });
          });
        } else if (a === 'end') {
          window.ADspaceConfirm.ask({
            title: 'End overseas access?', go: 'End access', tone: 'warn', wait: true,
            body: who + ' will lose access to the console from abroad immediately.'
          }, function () {
            return db.rpc('abroad_end', { p_id: x.id })
              .then(function (r) { return after(r, 'Ended.'); }).catch(function () { return 'Not saved.'; });
          });
        }
      });
    });
  }
  function load(then) {
    state.loading = true;
    state.failed = false;
    $('teamList').innerHTML = '<div class="softpanel"><div class="skel">' +
      '<div class="skel-row"></div><div class="skel-row"></div><div class="skel-row"></div>' +
      '<div class="skel-row"></div></div></div>';
    db.from('team_roles').select('*').order('position').order('name').then(function (r) {
      if (r.error) { loadFailed(); return; }
      state.roles = r.data || [];
      paintGroups();
      fillRolePick();
      /* Every column of every colleague is Team's alone (2026-10-18):
         `team_rows()` answers Team at View, the table the rest. */
      /* Passkeys (2026-12-02): each colleague's count alone
         (`team_passkeys`); a refused or missing read draws no column. */
      return Promise.all([db.rpc('team_rows'), readAbroad(), readPasskeys(), readJobs()]).then(function (all) {
        var q = all[0];
        if (q.error) { loadFailed(); return; }
        state.rows = q.data || [];
        state.pk = all[2];
        state.jobs = all[3];
        state.read = true;
        state.loading = false;
        paintMembers();
        paintGroups();   // member counts and Delete depend on the rows
        paintRec();
        if (typeof then === 'function') then();
      });
    }).catch(loadFailed);
  }

  /* Positions and Levels, the console's one copy (`ADspaceAdmin.jobLists`);
     a refused read is null, never an empty list. */
  function readJobs() {
    var A = window.ADspaceAdmin;
    return A && A.jobLists ? A.jobLists(true).then(null, function () { return null; }) : Promise.resolve(null);
  }
  function readPasskeys() {
    return Promise.resolve(db.rpc('team_passkeys')).then(function (r) {
      if (!r || r.error || !Array.isArray(r.data)) return null;
      var by = {};
      r.data.forEach(function (x) { by[x.member_id] = Number(x.passkeys) || 0; });
      return by;
    }).catch(function () { return null; });
  }
  /* A colleague's passkeys as a status: none waits (amber), one or more is
     done (green), a shared account signs in by email (grey). */
  function pkOf(m) { return state.pk && !m.system ? (state.pk[m.id] || 0) : null; }
  function pkCell(m) {
    if (!state.pk) return '';
    if (m.system) return '<span class="chip-state is-off">Email sign-in</span>';
    var n = pkOf(m);
    return n ? '<span class="chip-state is-ok">' + n + '</span>' : '<span class="chip-state is-warn">None</span>';
  }
  function pkWord(m) {
    if (!state.pk) return '';
    if (m.system) return 'Email sign-in';
    var n = pkOf(m);
    return n ? n + (n === 1 ? ' passkey' : ' passkeys') : 'No passkey';
  }
  if ($('teamPk')) $('teamPk').addEventListener('change', function () { paintMembers(); });

  function roleName(slug) {
    var r = state.roles.filter(function (x) { return x.slug === slug; })[0];
    return r ? r.name : slug;
  }
  /* An admin group is offered to an admin alone (S6, 2026-10-24); the
     group a colleague is in stays listed. */
  function adminGroup(r) { return Boolean(r && (r.is_admin || r.slug === 'admin')); }
  function roleOptions(current) {
    return state.roles.filter(function (r) { return amSuper() || !adminGroup(r) || r.slug === current; }).map(function (r) {
      return '<option value="' + esc(r.slug) + '"' + (r.slug === current ? ' selected' : '') + '>' + esc(r.name) + '</option>';
    }).join('');
  }
  function fillRolePick() {
    var keep = $('tmRole').value;
    $('tmRole').innerHTML = roleOptions('');
    if (keep) $('tmRole').value = keep;
    if (!$('tmRole').value) $('tmRole').value = 'account';
    paintRoleSum();
  }
  /* Add member reads what the group chosen may do under its select, in the
     group panel's own sentence (2026-11-26, the Groups review). */
  function paintRoleSum() {
    var el = $('tmRoleSum');
    if (!el) return;
    var r = state.roles.filter(function (x) { return x.slug === $('tmRole').value; })[0];
    el.textContent = r ? roleSumText(r) : '';
  }
  if ($('tmRole')) $('tmRole').addEventListener('change', paintRoleSum);

  // ---- Members ------------------------------------------------------------
  /* People are listed under the group they belong to, the way the rate card
     lists services under a category. A column of identical Group selects said
     the same thing the groups table below already says, three times over, and
     answered "who is in Sales" only by reading every row. The heading answers
     it, and moving somebody is Edit in the ⋯, where a rare action belongs. */
  var teamFind = '';

  function teamMatch(m) {
    if ($('teamPk') && $('teamPk').value === 'none' && pkOf(m) !== 0) return false;
    if (!teamFind) return true;
    return (String(m.name || '') + ' ' + String(m.email || '') + ' ' + String(m.staff_code || '') + ' ' + whoLine(m))
      .toLowerCase().indexOf(teamFind) > -1;
  }

  function paintMembers() {
    var box = $('teamList');
    box.innerHTML = '';
    var all = state.rows;
    var rows = all.filter(teamMatch);
    if ($('teamPk')) {
      $('teamPk').hidden = !state.pk;
      if (!state.pk) $('teamPk').value = 'all';
    }
    /* One count, one rule (QR, 2026-12-06: the head read 13, the bar 14):
       the colleagues who may be chosen (`choosable`), never the system
       account, a colleague set inactive or one removed; the list still draws
       them. */
    var A = window.ADspaceAdmin, pick = function (l) { return A && A.choosable ? A.choosable(l) : l.filter(function (m) { return m.active; }); };
    var live = pick(all), shown = pick(rows);
    var nopk = live.filter(function (m) { return pkOf(m) === 0; }).length;
    if (window.ADspaceAdmin && window.ADspaceAdmin.counts) {
      window.ADspaceAdmin.counts('team', [[live.length, live.length === 1 ? 'member' : 'members'],
        state.pk && nopk ? [nopk, 'without a passkey'] : null]);
    }
    var count = $('teamCount');
    if (count) {
      count.textContent = !all.length ? ''
        : rows.length === all.length ? live.length + (live.length === 1 ? ' member' : ' members')
        : shown.length + ' of ' + live.length;
    }

    if (!all.length) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline"><b>No members.</b>' +
        '<button class="btn btn-sm" data-a="first" type="button">Add member</button></div></div>';
      box.querySelector('[data-a="first"]').addEventListener('click', function () { openMemberBox(this); });
      return;
    }
    if (!rows.length) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline"><b>No matches.</b>' +
        '<button class="btn btn-sm" data-a="clear" type="button">Clear filters</button></div></div>';
      box.querySelector('[data-a="clear"]').addEventListener('click', function () {
        teamFind = '';
        if ($('teamFind')) $('teamFind').value = '';
        if ($('teamPk')) $('teamPk').value = 'all';
        paintMembers();
      });
      return;
    }

    /* A card per user group under its own heading, the shape every directory
       in this console takes; a group nobody is in draws no card, and a person
       whose group was deleted under them still has to be reachable. */
    var GRP = window.ADspaceGroup;
    var filtered = rows.length !== all.length;
    var placed = {};
    var groups = state.roles.map(function (r) {
      var mine = rows.filter(function (m) { return m.role === r.slug; });
      mine.forEach(function (m) { placed[m.id] = true; });
      return [r.slug, r.name, mine];
    });
    groups.push(['none', 'No group', rows.filter(function (m) { return !placed[m.id]; })]);
    /* Colleagues with no access, then former colleagues, leave their
       group's card and count for a card each after the groups, shut until
       opened (TEAM-5, 2026-10-14; FORMER COLLEAGUES, 2026-12-08), as
       Clients folds Past and Short Links Paused. */
    groups.forEach(function (g) { g[2] = g[2].filter(function (m) { return m.active; }); });
    groups.push(['off', 'No access', rows.filter(function (m) { return !m.active && !isFormer(m); })]);
    groups.push(['former', window.ADspaceWords.line.former, rows.filter(isFormer)]);
    groups.forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(GRP.section({
        route: 'team', key: g[0], name: g[1], count: g[2].length,
        shut: !filtered && GRP.shut('team', g[0], g[0] === 'off' || g[0] === 'former'),
        table: function () {
          var table = GRP.table('team-row' + (state.pk ? ' has-pk' : ''), state.pk ? ['Person', 'Sign-in email', 'Passkeys', '', ''] : ['Person', 'Sign-in email', '', '']);
          /* The members table keeps its own row grid and header rule. */
          table.className = 'team-table softpanel';
          table.firstChild.className = 'team-head team-row' + (state.pk ? ' has-pk' : '');
          byName(g[2]).forEach(function (m) { table.appendChild(memberRow(m)); });
          return table;
        }
      }));
    });
  }

  if ($('teamFind')) $('teamFind').addEventListener('input', function () {
    teamFind = this.value.trim().toLowerCase(); paintMembers();
  });
  function byName(a) {
    return a.slice().sort(function (x, y) {
      if (Boolean(x.active) !== Boolean(y.active)) return x.active ? -1 : 1;
      return String(x.name || '').localeCompare(String(y.name || ''));
    });
  }
  /* A day as the portal writes it: 31 Dec 2027, 12 Sept 2027. */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function dayWord(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Number(m[3]) + ' ' + MON[Number(m[2]) - 1] + ' ' + m[1] : '';
  }
  function todayMy() { return window.ADspaceClock.today(); }
  function nowMyTime() { return window.ADspaceClock.time(Date.now()); }
  /* 18:00 reads 6pm, 18:30 6.30pm, as the campaign schedule writes it. */
  function timeWord(t) {
    var m = /^(\d{2}):(\d{2})/.exec(String(t || ''));
    if (!m) return '';
    var h = Number(m[1]);
    return ((h % 12) || 12) + (m[2] === '00' ? '' : '.' + m[2]) + (h < 12 ? 'am' : 'pm');
  }
  /* A switch as the change log hands it over: records.js reads a boolean
     as Yes or No before the label's own words. */
  function off(v) { return v === false || v === 'No'; }
  function untilWord(day, time) { return dayWord(day) + (day && time ? ', ' + timeWord(time) : ''); }
  /* A moment still ahead in Malaysia: a later day, or today at a later time
     (no time is the day's end). */
  function aheadMy(day, time) {
    var today = todayMy();
    if (!day || day > today) return true;
    if (day < today) return false;
    return !time || String(time).slice(0, 5) > nowMyTime();
  }
  /* Why a last moment of access cannot be set, in the sheet's words; '' when
     it is ahead or empty. */
  function pastSaid(day, time) {
    if (!day || aheadMy(day, time || null)) return '';
    return day < todayMy() ? 'Choose today or a later date.' : 'Choose a later time.';
  }
  function whoLine(m) {
    var post = [deptName(m.department_id), m.designation].filter(Boolean).join(', ');
    /* The day access ends, where one is set (TEAM ACCESS EXPIRY). */
    var until = m.active && m.access_until ? 'Until ' + untilWord(m.access_until, m.access_until_time) : '';
    /* The day a former colleague left (FORMER COLLEAGUES, 2026-12-08). */
    var left = isFormer(m) && m.left_on ? 'Left ' + dayWord(m.left_on) : '';
    return [post, until, left].filter(Boolean).join(' · ');
  }
  /* A colleague's status is one of three (QR, 2026-12-08), read from their
     one row on every draw: Active, No access (still employed, sign-in off;
     Access expired where their date ran out) and Former (`left_on`, a
     removal included). */
  function isFormer(m) { return Boolean(m && (m.left_on || m.removed_at)); }
  function stateWord(m) { return isFormer(m) ? window.ADspaceWords.line.former : !m.active ? (m.expired_at ? 'Access expired' : 'No access') : ''; }
  /* The database's refusals, in the team's words. */
  var ADMIN_ONLY = 'Only an admin can make a colleague admin, change an admin, or turn an admin tool on or off. Please ask an admin.';
  function teamSaid(e) {
    var t = String(e && e.message || e || '');
    if (/own-expiry/.test(t)) return 'You cannot change your own access date. Please ask another admin.';
    if (/expired-date/.test(t)) return 'Set Access until to today or a later date first.';
    if (/past-date/.test(t)) return 'Choose today or a later date.';
    if (/future-date/.test(t)) return 'Choose today or an earlier date.';
    if (/^former$|^former\b/.test(t)) return 'Reinstate this colleague first.';
    if (/system-account/.test(t)) return 'The super admin account cannot be changed or removed.';
    if (/super-only/.test(t)) return 'Only the super admin can make or remove an admin. Please ask the super admin.';
    if (/admin-only/.test(t)) return /own group/.test(String(e && e.hint || '')) ? 'Only an admin can change your own group. Please ask an admin.' : ADMIN_ONLY;
    if (/last-admin/.test(t)) return 'This is the last admin with access. Make another colleague admin first.';
    if (/reports-loop/.test(t)) return 'A group cannot report to itself or to a group that reports to it. Choose another group in Reports to.';
    return t;
  }
  /* A save refused because a value is another colleague's names the field
     (Team audit, item 10): the database's index says which. A removed
     colleague's values are free again (REMOVED COLLEAGUES FREE THEIR
     DETAILS), so a colleague who returns is added again. */
  function clashSaid(e) {
    var t = String(e && e.message || '') + ' ' + String(e && e.details || '');
    if (/slug-taken|card_slug/.test(t)) return 'That short link is already in use.';
    if (!/duplicate|unique/i.test(t)) return teamSaid(e);
    if (/staff_code/i.test(t)) return 'That Employee ID is already on the list.';
    if (/email/i.test(t)) return 'That email is already on the list.';
    if (/name/i.test(t)) return 'That name is already on the list.';
    return 'That colleague is already on the list.';
  }
  /* In the member sheet the refusal is the sheet's last line, under its
     fields: it is brought into view and the field that clashes takes the
     caret, the way a failed save focuses its first invalid field. */
  function sheetClash(e) {
    msg('tmMsg', clashSaid(e), 'err');
    var t = String(e && e.message || '') + ' ' + String(e && e.details || '');
    var id = !/duplicate|unique/i.test(t) ? null : /staff_code/i.test(t) ? 'tmStaff'
      : /email/i.test(t) ? 'tmEmail' : /name/i.test(t) ? 'tmName' : null;
    var f = id && $(id);
    if (f) { try { f.focus({ preventScroll: true }); } catch (x) { f.focus(); } }
    var m = $('tmMsg');
    if (m && m.scrollIntoView) m.scrollIntoView({ block: 'nearest' });
  }
  function memberRow(m) {
    var self = me() && me().id === m.id;
    /* The row is the colleague, as a client's row is the client (the user,
       2026-10-18: "it should be the same as client"): one button opening
       their record, the initials before the name and the chevron last. What
       is done to a colleague (Edit, Set inactive, Delete) is in the record's
       own ⋯, never on the list. */
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'crm-row team-row' + (state.pk ? ' has-pk' : '') + (m.active ? '' : ' is-off');
    el.innerHTML =
      /* Everyone on this list is active, so the row says nothing when a
         person is working and names it when they are not. You is a
         designation, the neutral chip. The name with its Employee ID beside
         it (the user, 2026-10-03), then where they sit. */
      '<span class="team-who">' +
        '<span class="cl-who"><b>' + esc(m.name) +
          (m.staff_code ? ' <span class="team-eid">' + esc(m.staff_code) + '</span>' : '') +
          (self ? ' <span class="tone">You</span>' : '') +
          (m.system ? ' <span class="tone">Super admin</span>' : '') + '</b>' +
          /* A line of parts wraps between its parts, never inside one, so
             Until and its time are read whole (the user, 2026-10-15). */
          (whoLine(m) ? '<small>' + whoLine(m).split(' · ').map(function (x) { return /^Until /.test(x) ? '<span class="team-part">' + esc(x) + '</span>' : esc(x); }).join(' · ') + '</small>' : '') +
        '</span>' +
      '</span>' +
      '<span class="team-mail">' + esc(m.email || '') + '</span>' +
      /* Passkeys (2026-12-02): a column at a desk; on a phone the word joins
         the address's line (laws.md: a column folds into the meta). */
      (state.pk ? '<span class="team-pk" data-pk="' + esc(pkWord(m)) + '">' + pkCell(m) + '</span>' : '') +
      /* The exception only: Former, No access, Access expired, or a card
         turned off for somebody still working. */
      '<span class="team-state">' + (!m.active ? '<span class="tone is-off">' + stateWord(m) + '</span>'
        /* A request to reach the console from abroad, waiting on an admin. */
        : abroadWaiting(m.id) ? '<span class="tone is-warn">Overseas request</span>'
        : m.card_on === false ? '<span class="tone is-off">Namecard hidden</span>' : '') + '</span>' +
      window.ADspaceIcons.glyph('chevron', 'crm-c-go team-go');
    el.addEventListener('click', function () { openRec(m.id); });
    return el;
  }

  /* The acts on a colleague, one list for the row's ⋯ and the record's
     (2026-10-18): the same items, drawn by the same permissions. */
  /* An admin's standing and access date are an admin's to change alone
     (`team_admin_guard`): for anyone else the acts are not drawn, so no
     work moves before the refusal (2026-10-27, TEAM-1). */
  function adminRow(m) { return Boolean(m.is_admin || adminGroup(state.roles.filter(function (r) { return r.slug === m.role; })[0])); }
  function adminLocked(m) { return !amAdmin() && adminRow(m); }
  function memberMenu(m) {
    var self = me() && me().id === m.id;
    var sysRow = Boolean(m.system) && !self;
    var manage = may('team', 'manage') && !sysRow && !adminLocked(m);
    /* An admin is stood down or removed by the super admin alone
       (`team_super_ok`, 2026-11-14). */
    var standCan = amSuper() || !adminRow(m);
    /* No Edit: every value is changed where it is read on Overview; no Hand
       over work: it is the Work pane's button (MENU-5, 2026-10-22). */
    /* View as (QR, 10 Dec 2026): an admin sees the console as this
       colleague does, read only (ADspaceAdmin.viewAs). */
    var A = window.ADspaceAdmin, viewAs = A && A.viewAsOk && !A.viewingAs() && amAdmin() && A.viewAsOk(m);
    return (m.active && m.card_key && m.card_on !== false ? menuItem('card', 'Open namecard') : '') +
              (viewAs ? menuItem('viewas', 'View as ' + m.name) : '') +
              (may('team.invite', 'work') && m.active && m.email && !sysRow ? menuItem('invite', 'Send invitation') : '') +
              /* Access that ended on its date comes back from the Access until
                 pen, so the ⋯ offers no Extend access beside it (TEAM2-8). */
              (self || !manage || !standCan || isFormer(m) || (!m.active && m.expired_at) ? '' : menuItem('state', m.active ? 'Turn off access' : 'Turn on access')) +
              /* Former and its way back, Reinstate (QR, 2026-12-08): one
                 record a person, never a second one. */
              (self || !manage || !standCan || isFormer(m) ? '' : menuItem('former', 'Set as Former')) +
              (self || !manage || !standCan || !isFormer(m) || m.erased_at ? '' : menuItem('reinstate', 'Reinstate')) +
              /* Delete (2026-10-14): their work handed over kind by kind,
                 their data kept or their personal details deleted. Once
                 removed, Delete is the permanent one, an admin's (the user,
                 2026-11-17: "entirely delete a person from Team"). */
              (m.removed_at ? (self || sysRow || !amAdmin() ? '' : menuItem('purge', 'Delete', 'is-danger'))
                : (self || !manage || !standCan || m.erased_at ? '' : menuItem('remove', 'Delete', 'is-danger')));
  }
  function wireActs(el, m) {
    wireMenu(el);
    var va = el.querySelector('[data-a="viewas"]');
    if (va) va.addEventListener('click', function () {
      shutMenus();
      window.ADspaceAdmin.viewAs(m);
    });
    var nc = el.querySelector('[data-a="card"]');
    if (nc) nc.addEventListener('click', function () {
      shutMenus();
      window.open('/card/?k=' + encodeURIComponent(m.card_key), '_blank', 'noopener');
    });
    var st = el.querySelector('[data-a="state"]');
    if (st) st.addEventListener('click', function () {
      shutMenus();
      /* Setting somebody active again asks nothing: it is the way back from
         this, and the way back never asks. */
      if (!m.active) { saveMember(m, { active: true }); return; }
      if (window.ADspaceGroup) window.ADspaceGroup.keep('team', 'off', false);   // the row moves into No access: keep it in sight
      /* Somebody who is stood down may still be the person in charge of
         clients and open campaigns, and a client whose person in charge
         cannot sign in is a client nobody is looking after. So the same sheet
         asks who takes them over, in the same breath, with Keep as the first
         answer because a stand-down can be for a week (the user,
         2026-09-26). A completed campaign keeps who ran it: that is history. */
      /* Their live work is handed over kind by kind (2026-10-14; the user:
         "A person for each kind"), each kept with them unless a colleague
         is chosen, since a stand-down can be for a week. */
      heldBy(m, function (own, held) {
        var fields = handFields(m, own, held);
        window.ADspaceConfirm.ask({
          title: 'Turn off access',
          body: m.name + ' will not be able to sign in until their access is turned on '
              + 'again. Their details, their name on past work and everything '
              + 'they signed stay as they are.'
              + (fields.length ? ' Choose who takes each kind of their work.' : ''),
          go: 'Turn off access',
          tone: 'warn',
          fields: fields.length ? fields : null
        }, function (v) {
          /* The work moves first and the colleague is stood down only once
             it has (TEAM2-4, 2026-10-24), as Delete removes nobody whose
             hand-over failed. */
          v = v && typeof v === 'object' ? v : {};
          Promise.resolve(handTo(m, own, v, true)).then(function (moved) {
            if (moved === false) return;
            /* It ends on what happened and on what stays with them, with
               the way to it (2026-10-27, TEAM-4: "Saved." alone). */
            saveMember(m, { active: false }, function () {
              var kept = keptWord(own, held, v, m.name);
              var line = m.name + '\'s access is turned off.' + (moved ? ' ' + moved : '') + (kept ? ' ' + kept : '');
              if (kept) workMsg(m, line, 'ok'); else msg('teamMsg', line, 'ok');
            });
          });
        });
      });
    });
    var fmr = el.querySelector('[data-a="former"]');
    if (fmr) fmr.addEventListener('click', function () { shutMenus(); setFormer(m); });
    var rst = el.querySelector('[data-a="reinstate"]');
    if (rst) rst.addEventListener('click', function () { shutMenus(); reinstate(m); });
    var rmv = el.querySelector('[data-a="remove"]');
    if (rmv) rmv.addEventListener('click', function () { shutMenus(); removeMember(m); });
    var prg = el.querySelector('[data-a="purge"]');
    if (prg) prg.addEventListener('click', function () { shutMenus(); purgeMember(m); });
    var inv = el.querySelector('[data-a="invite"]');
    if (inv) inv.addEventListener('click', function () { reinvite(m); });
  }

  /* Former (QR, 2026-12-08): the colleague left on the day given and keeps
     their one record; their work is handed over first, as Turn off access
     hands it, and Reinstate is the way back. */
  var FORMER_SAID = {
    own: 'You cannot set yourself as Former. Please ask another admin.',
    'not-former': 'This colleague is not Former. The latest version is now shown.',
    erased: 'Their personal details were deleted, so they cannot be reinstated.',
    'future-date': 'Choose today or an earlier date.',
    'not-found': 'This colleague is no longer on the list. The latest version is now shown.',
    denied: 'You do not have permission to change colleagues. Please ask an admin.',
    former: 'Reinstate this colleague first.',
    taken: { name: 'That name is already on the list. Rename the other colleague first.',
             email: 'That email is already on the list. Change the other colleague\'s email first.',
             staff_code: 'That Employee ID is already on the list. Change the other colleague\'s Employee ID first.' }
  };
  function formerSaid(r, where) {
    var d = (r && r.data) || {};
    var e = r && r.error;
    var t = e ? (/function|schema cache/i.test(e.message || '') ? 'This feature is not available yet. Please contact an admin.' : teamSaid(e))
      : d.error === 'taken' ? (FORMER_SAID.taken[d.field] || clashSaid({ message: 'duplicate' }))
      : FORMER_SAID[d.error] || teamSaid(d.error);
    load(function () { msg(where || 'teamMsg', t, 'err'); });
  }
  function formerCall(fn, args, then) {
    db.rpc(fn, args).then(function (r) {
      if (r.error || (r.data && r.data.error)) { formerSaid(r, rec.id ? 'mrecMsg' : 'teamMsg'); return; }
      then(r.data || {});
    }).catch(function () { msg(rec.id ? 'mrecMsg' : 'teamMsg', 'Not saved. Please try again.', 'err'); });
  }
  function setFormer(m) {
    if (window.ADspaceGroup) window.ADspaceGroup.keep('team', 'former', false);
    heldBy(m, function (own, held) {
      var fields = handFields(m, own, held);
      window.ADspaceConfirm.ask({
        title: 'Set as Former',
        body: m.name + ' will not be able to sign in, and their namecard will say they have left. '
            + 'Their details, HR letters, their name on past work and everything they signed stay as they are.'
            + (fields.length ? ' Choose who takes each kind of their work.' : ''),
        go: 'Set as Former',
        tone: 'warn',
        fields: [{ name: 'left', label: 'Leaving date', type: 'date', max: todayMy(), value: todayMy(), required: true }].concat(fields),
        check: function (v) { return v.left && v.left > todayMy() ? FORMER_SAID['future-date'] : null; }
      }, function (v) {
        v = v && typeof v === 'object' ? v : {};
        Promise.resolve(handTo(m, own, v, true)).then(function (moved) {
          if (moved === false) return;
          formerCall('team_member_set_former', { p_member: m.id, p_left: v.left || todayMy() }, function () {
            var kept = keptWord(own, held, v, m.name);
            var line = m.name + ' is now Former.' + (moved ? ' ' + moved : '') + (kept ? ' ' + kept : '');
            load(function () { if (kept) workMsg(m, line, 'ok'); else msg(rec.id ? 'mrecMsg' : 'teamMsg', line, 'ok'); });
          });
        });
      });
    });
  }
  /* The way back never asks. */
  function reinstate(m) {
    formerCall('team_member_reinstate', { p_member: m.id }, function (d) {
      load(function () {
        msg(rec.id ? 'mrecMsg' : 'teamMsg', m.name + ' is reinstated' + (d.active ? '.' : ' with no access. Turn on their access when they return to work.'), 'ok');
      });
    });
  }

  /* A colleague or a group is written only over the row as it was read
     (2026-10-18, Team audit 9): one somebody changed meanwhile answers no
     row, told apart from a refusal by reading its stamp again. */
  var STALE = 'Not saved. This record was changed by someone else. The latest version is now shown.';
  function asRead(q, row) { return row && row.updated_at ? q.eq('updated_at', row.updated_at) : q; }
  function noRow(table, key, row, then) {
    db.from(table).select(key + ', updated_at').eq(key, row[key]).maybeSingle().then(function (r) {
      var now = r && r.data && r.data.updated_at;
      then(row.updated_at && now && now !== row.updated_at ? STALE : 'Not saved. The database refused the request.');
    }).catch(function () { then('Not saved. The database refused the request.'); });
  }
  function saveMember(m, patch, then) {
    asRead(db.from('team_members').update(patch).eq('id', m.id), m).select('id').then(function (r) {
      if (r.error) { msg('teamMsg', teamSaid(r.error), 'err'); load(); return; }
      if (!(r.data || []).length) { noRow('team_members', 'id', m, function (t) { load(function () { msg('teamMsg', t, 'err'); }); }); return; }
      log('team.changed', m.name, Object.keys(patch).map(function (k) {
        if (k === 'active') return 'Active: ' + (m.active ? 'Yes' : 'No') + ' → ' + (patch.active ? 'Yes' : 'No');
        if (k === 'role') return 'Role: ' + roleName(m.role) + ' → ' + roleName(patch.role);
        if (k === 'access_until') return 'Access until: ' + (dayWord(m.access_until) || 'not set') + ' → ' + (dayWord(patch.access_until) || 'not set');
        if (k === 'access_until_time') return 'Access time: ' + (timeWord(m.access_until_time) || 'End of day') + ' → ' + (timeWord(patch.access_until_time) || 'End of day');
        return k + ': ' + (m[k] == null ? 'not set' : m[k]) + ' → ' + (patch[k] == null ? 'not set' : patch[k]);
      }).join('; '));
      msg('teamMsg', 'Saved.', 'ok');
      load();
      if (then) then();
    }).catch(function () { msg('teamMsg', 'Not saved. Please try again.', 'err'); });
  }

  /* ---- Hand-over and Delete (2026-10-14) -------------------------------------
     What a colleague holds, read before they are set inactive or removed,
     all from `team_work_held` (TEAM2-3, 2026-10-24): the clients and open
     campaigns they are person in charge of, listed, and the rest of their
     live work counted, whatever the caller's own client scope. */
  /* Each kind's module (MODULES, part B, 2026-11-30): a module switched
     off takes its kinds, its clients and its campaigns off the record, the
     hand-over and the rail, as though none were held. */
  var HELD_KINDS = [['tasks', 'Open tasks', 'ops'], ['months', 'Months they manage', 'ops'], ['meetings', 'Meetings they lead', 'ops'],
    ['repeats', 'Repeating tasks', 'ops'], ['reviews', 'Reports waiting for their review', 'reports'], ['extensions', 'Extension requests waiting on them', 'ops'],
    ['templates', 'Task templates assigned to them', 'ops']];
  function modOn(k) { var A = window.ADspaceAdmin; return !(A && A.moduleOn) || A.moduleOn(k); }
  function heldBy(m, then) {
    var none = { clients: [], campaigns: [] };
    db.rpc('team_work_held', { p_member: m.id }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { then(none, {}, true); return; }
      HELD_KINDS.forEach(function (k) { if (!modOn(k[2])) d[k[0]] = 0; });
      then({ clients: modOn('clients') && d.client_list || [], campaigns: modOn('campaigns') && d.campaign_list || [] }, d, false);
    }).catch(function () { then(none, {}, true); });
  }
  function takers(m) {
    var A = window.ADspaceAdmin;
    return (A && A.choosable ? A.choosable(state.rows) : state.rows).filter(function (x) { return x.active && x.id !== m.id && x.name && !x.system; })
      .slice().sort(window.ADspaceForm.byStaff);
  }
  /* A leaver usually hands everything to one person (TEAM-2, 2026-10-14):
     with two kinds or more, All their work to comes first and each kind
     reads Same as above until a colleague, or Keep, is chosen for it, which
     keeps the user's "a person for each kind". */
  var HAND_KEEP = '__keep';
  function handKinds() { return ['clients', 'campaigns'].concat(HELD_KINDS.map(function (k) { return k[0]; })); }
  /* The kinds that are My Work's go only to a colleague who takes tasks
     (`ADspaceAdmin.takesTasks`): a group below My Work Work is offered for
     clients, campaigns and reviews alone (2026-10-15). */
  var TASK_KINDS = ['tasks', 'months', 'meetings', 'repeats', 'extensions', 'templates'];
  /* For Delete (TEAM2-5, 2026-10-24) the work is given to somebody unless
     Keep is chosen on purpose: All their work to opens on Choose a
     colleague and is required while anything is held. */
  function handFields(m, own, held, leaving) {
    var A = window.ADspaceAdmin;
    var named = function (x) { return [x.id, window.ADspaceForm.named(x.staff_code, x.name)]; };
    var people = takers(m).map(named);
    var workers = takers(m).filter(function (x) { return !A || !A.takesTasks || A.takesTasks(x); }).map(named);
    if (!people.length) return [];
    var kinds = [];
    var add = function (name, label, n) { if (n > 0) kinds.push({ name: name, label: label + ' (' + n + ')' }); };
    add('clients', 'Clients they are person in charge of', own.clients.length);
    add('campaigns', 'Open campaigns', own.campaigns.length);
    HELD_KINDS.forEach(function (k) { add(k[0], k[1], Number(held[k[0]]) || 0); });
    var keep = leaving ? [['', 'Choose a colleague'], [HAND_KEEP, 'Keep with ' + m.name]] : [['', 'Keep with ' + m.name]];
    var whoFor = function (k) { return TASK_KINDS.indexOf(k) > -1 ? workers : people; };
    if (kinds.length < 2) return kinds.map(function (k) { return { name: k.name, label: k.label, required: Boolean(leaving), choices: keep.concat(whoFor(k.name)) }; });
    /* All their work goes to one person, so where any of it is My Work's it
       offers only those who take tasks. */
    var anyTask = kinds.some(function (k) { return TASK_KINDS.indexOf(k.name) > -1; });
    return [{ name: 'all', label: 'All their work to', required: Boolean(leaving), choices: keep.concat(anyTask ? workers : people) }].concat(kinds.map(function (k) {
      return { name: k.name, label: k.label, required: false, choices: [['', 'Same as above'], [HAND_KEEP, 'Keep with ' + m.name]].concat(whoFor(k.name)) };
    }));
  }
  /* Each kind's colleague as chosen: its own pick, else All their work to;
     Keep is empty. */
  function handChosen(v) {
    var out = {};
    handKinds().forEach(function (k) {
      var x = v[k];
      out[k] = x === HAND_KEEP ? '' : (x || (v.all === HAND_KEEP ? '' : v.all) || '');
    });
    return out;
  }
  /* What stays with them, in words: "1 client and 2 open tasks". */
  var HELD_WORD = { clients: ['client', 'clients'], campaigns: ['open campaign', 'open campaigns'], tasks: ['open task', 'open tasks'],
    months: ['month they manage', 'months they manage'], meetings: ['meeting they lead', 'meetings they lead'],
    repeats: ['repeating task', 'repeating tasks'], reviews: ['report waiting for their review', 'reports waiting for their review'],
    extensions: ['extension request', 'extension requests'], templates: ['template', 'templates'] };
  function keptWord(own, held, v, name) {
    var to = handChosen(v || {}), total = 0;
    var parts = handKinds().map(function (k) {
      var n = k === 'clients' ? own.clients.length : k === 'campaigns' ? own.campaigns.length : Number(held[k]) || 0;
      if (n > 0 && !to[k]) { total += n; return plural(n, HELD_WORD[k][0], HELD_WORD[k][1]); }
      return '';
    }).filter(Boolean);
    if (!parts.length) return '';
    var list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
    return list.charAt(0).toUpperCase() + list.slice(1) + (total === 1 ? ' stays' : ' stay') + ' with ' + name + '.';
  }
  /* Moves what was chosen through `team_hand_over`, the clients and open
     campaigns too (TEAM2-3, 2026-10-24); one line says what moved and what
     could not, and a failure names the Work pane, where it is done again
     (TEAM2-4). `quiet` leaves the line to the act that asked (Set inactive
     says Saved. once it has stood them down). */
  function handTo(m, own, v, quiet) {
    /* What they hold is read again once work moves (the rail, Work). */
    rec.work = null;
    v = handChosen(v || {});
    var to = {};
    handKinds().forEach(function (k) { if (v[k]) to[k] = v[k]; });
    if (!Object.keys(to).length) return Promise.resolve('');
    return db.rpc('team_hand_over', { p_member: m.id, p_to: to }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { workMsg(m, 'Some work could not be handed over.'); return false; }
      var skip = Number(d.skipped && d.skipped.reviews) || 0;
      var line = 'Work handed over.' + (skip ? ' ' + skip + (skip === 1 ? ' report stays' : ' reports stay') +
        ' with them: the colleague chosen submitted it or does not review reports.' : '');
      if (!quiet) msg('teamMsg', line, 'ok');
      return line;
    }).catch(function () { workMsg(m, 'The work could not be handed over. Please try again.'); return false; });
  }
  /* A line naming work still to hand over, with the button that opens the
     colleague's Work pane, where Hand over work is (TEAM2-4). */
  function workMsg(m, text, kind) {
    msg('teamMsg', text, kind || 'err');
    var id = rec.id && $('mrecMsg') && !$('teamRec').hidden ? 'mrecMsg' : 'teamMsg', el = $(id);
    if (!el || !may('team', 'manage')) return;
    if (id === 'mrecMsg' && rec.pane === 'work' && rec.id === m.id) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-sm msg-act'; b.textContent = 'Open Work';
    b.addEventListener('click', function () { openRec(m.id, 'work'); });
    el.appendChild(document.createTextNode(' '));
    el.appendChild(b);
    /* The record repaints after the read the act starts: the button is
       drawn again with the line (TEAM-4). */
    if (id === 'mrecMsg' && rec.said) rec.said.work = m.id;
  }
  var REMOVE_SAID = {
    own: 'You cannot remove your own account. Please ask another admin.', 'system-account': 'The super admin account cannot be changed or removed.', 'admin-only': ADMIN_ONLY,
    'super-only': 'Only the super admin can make or remove an admin. Please ask the super admin.',
    'bad-name': 'The name does not match.', 'last-admin': 'This is the last admin with access. Make another colleague admin first.',
    denied: 'You do not have permission to change colleagues. Please ask an admin.', 'not-found': 'This colleague is no longer on the team.'
  };
  /* Delete: who takes each kind of their work, then whether their data is
     kept, then their name typed back. Their name on past work, what they
     signed, and their own HR letters and performance records stay either
     way; Delete their data removes their personal details and sign-in. */
  /* A removed colleague deleted for good (A COLLEAGUE DELETED PERMANENTLY,
     2026-11-17): their row and sign-in, and every record keyed to them
     alone; their name on past work, documents and the Activity record kept. */
  var PURGE_SAID = {
    'admin-only': 'You do not have permission to delete colleagues. Please ask an admin.',
    'not-removed': 'Only a removed colleague can be deleted permanently. Choose Delete on their record first. They will then show as Removed.',
    own: 'You cannot delete your own account.', 'system-account': REMOVE_SAID['system-account'],
    'bad-name': REMOVE_SAID['bad-name'], 'last-admin': REMOVE_SAID['last-admin'],
    'not-found': 'This colleague no longer exists.'
  };
  function purgeMember(m) {
    window.ADspaceConfirm.ask({
      title: 'Delete', tone: 'danger', go: 'Delete', wait: true,
      body: m.name + ' will be deleted from Team with their sign-in, performance reviews, health check-ins, time records and notifications. ' +
        'Their name stays on past work, documents and the Activity record. This cannot be undone.',
      field: { label: 'Type ' + m.name + ' to confirm', match: m.name, required: true }
    }, function (v) {
      return Promise.resolve(db.rpc('team_member_purge', { p_member: m.id, p_name: typeof v === 'string' ? v : m.name })).then(function (r) {
        if (r.error) return PURGE_SAID[r.error.message] || teamSaid(r.error);
        var a = r.data || {};
        /* A trip another colleague joined, or a record not the colleague's
           own, holds the delete (review 2026-11-24). */
        if (a.error === 'in-use') {
          return (a.held || []).indexOf('trips') >= 0
            ? 'This colleague cannot be deleted while they are the driver on other colleagues\' outstation trips. Change the driver on those trips, then delete again.'
            : 'This colleague cannot be deleted because other work in the portal still names this colleague. This colleague remains removed.';
        }
        if (a.error) return PURGE_SAID[a.error] || teamSaid({ message: a.error });
        closeRec();
        msg('teamMsg', m.name + ' deleted.', 'ok');
        load();
        return '';
      }).catch(function () { return 'Not deleted. Please try again.'; });
    });
  }
  function removeMember(m) {
    heldBy(m, function (own, held) {
      var fields = handFields(m, own, held, true);
      window.ADspaceConfirm.ask({
        title: 'Delete', tone: 'danger', go: 'Delete', wait: true,
        /* Short enough to read before the fields on a phone (TEAM-10, 2026-10-14). */
        body: m.name + ' loses access permanently.' + (fields.length ? ' Choose who takes their work.' : '') +
          ' Past work, HR Letters and performance records are kept. Erase personal details also deletes their mobile, namecard, sign-in email and health check-ins. This cannot be undone.',
        fields: fields.concat([
          { name: 'data', label: 'Their data', choices: [['keep', 'Keep'], ['erase', 'Erase personal details']], seg: true, value: 'keep' },
          { name: 'name', label: 'Type ' + m.name + ' to confirm', match: m.name, required: true }])
      }, function (v) {
        /* A hand-over that failed removes nobody: the question stays open
           saying so (audit I3, 2026-10-15). */
        /* Who may be removed is asked before any work moves: a refusal
           only the removal knew (the last admin) had left the work handed
           over and the colleague in place (audit, 2026-10-15). A database
           without the check goes on as before. */
        return Promise.resolve(db.rpc('team_member_remove_check', { p_member: m.id })).then(function (c) {
          var e = c && !c.error && c.data && c.data.error;
          if (e) return { refused: e };
          return Promise.resolve(handTo(m, own, v, true)).then(function (moved) { return moved === false ? { held: true } : null; });
        }).then(function (pre) {
          if (pre) return pre;
          return db.rpc('team_member_remove', { p_member: m.id, p_erase: v.data === 'erase', p_name: v.name });
        }).then(function (r) {
          if (r && r.refused) return REMOVE_SAID[r.refused] || r.refused;
          if (r && r.held) return 'Some work could not be handed over, so ' + m.name + ' was not removed. Choose again, or keep it with them.';
          var d = (r && r.data) || {};
          /* A guard trigger's refusal ('admin-only', 'super-only') comes as
             the error's message: said in words, never the code (audit
             2026-11-15). */
          if (r.error) return /does not exist|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.'
            : REMOVE_SAID[r.error.message] || REMOVE_SAID[r.error.hint] || String(r.error.message || r.error);
          if (d.error) return REMOVE_SAID[d.error] || d.error;
          /* Work left with them is said, with the way to hand it over
             (TEAM-3, 2026-10-14): a removed colleague signs in no more. */
          var kept = keptWord(own, held, v, m.name);
          if (window.ADspaceGroup) window.ADspaceGroup.keep('team', 'former', false);   // a removal is Former: keep the row in sight
          var done = v.data === 'erase' ? 'Removed. Their personal details were deleted.' : 'Removed. Their data is kept.';
          load(function () { if (kept) workMsg(m, done + ' ' + kept, 'warn'); else msg('teamMsg', done, 'ok'); });
          return '';
        });
      });
    });
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // ---- Groups -------------------------------------------------------------
  /* A group is read far more often than it is changed: somebody deciding which
     group a new colleague goes in wants to know what each one opens. Eight
     columns of checkboxes answered that only by counting ticks across a table
     that had to scroll sideways to fit, and every switch added another column.
     So the row states the group in words and the ⋯ opens the switches, which
     is how a service and a contact are already edited. */
  function paintGroups() {
    var box = $('groupList');
    if (!box) return;
    box.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'group-head';
    head.innerHTML = '<span>Group</span><span>Access</span><span></span>';
    box.appendChild(head);
    /* ACCESS SECURITY FIXES (2026-11-17): a user group is made, changed and
       deleted by an admin alone (`roles_insert`, `team_roles_admin_guard`). */
    if ($('groupAdd')) $('groupAdd').hidden = !amAdmin();
    /* A cell's group is the grid's (ACCESS BY DEPARTMENT AND LEVEL, release
       2): the list holds Admin and the fixed sets, whenever the grid reads. */
    var listed = state.roles.filter(function (r) { return !cellGroup(r); });
    listed.forEach(function (r) { box.appendChild(groupRow(r)); });
    var n = listed.length;
    $('groupCount').textContent = n ? n + (n === 1 ? ' group' : ' groups') : '';
  }

  /* What the group opens, in its own words, grouped by level so the strongest
     reads first. An admin group opens everything, and listing every section it
     can reach is a longer way of saying so. A column per switch was tried and
     removed: it is a table that grows every time the product does. */
  /* What an access save changed, section by section and part by part:
     "Clients: View → Work; Clients · Billing: Same as section → No access".
     Keys neither side holds are left out, so a save names only its moves. */
  function accessMoves(before, after) {
    before = before || {}; after = after || {};
    var name = function (k) {
      if (k === DASH) return 'Dashboard Team tabs';
      if (k === ANL) return 'Analytics';
      var bits = k.split('.');
      var sec = SECTIONS.filter(function (x) { return x[0] === bits[0]; })[0];
      var part = bits[1] && (PARTS[bits[0]] || []).filter(function (x) { return x[0] === bits[1]; })[0];
      return (sec ? sec[1] : bits[0]) + (bits[1] ? ' · ' + (part ? part[1] : bits[1]) : '');
    };
    var word = function (k, v) {
      if (k === DASH || k === ANL) return v === 'none' ? 'Off' : 'On';
      return v ? (LEVEL_WORD[v] || 'Off') : (k.indexOf('.') > -1 ? 'Same as section' : 'Off');
    };
    var keys = Object.keys(before).concat(Object.keys(after)).filter(function (k, i, a) { return a.indexOf(k) === i; });
    /* A key whose words read the same either side (none stored against
       nothing stored) is no change. */
    return keys.filter(function (k) { return (before[k] || '') !== (after[k] || '') && word(k, before[k]) !== word(k, after[k]); }).map(function (k) {
      return name(k) + ': ' + word(k, before[k]) + ' → ' + word(k, after[k]);
    }).join('; ');
  }
  /* What the group opens, as markup: each phrase ("Full Access:", a
     section, "Billing: Off") held whole, so a phone wraps between
     them and never inside one (TEAM2-11, 2026-10-24). */
  function grantHtml(r) {
    var part = function (t) { return '<span class="team-part">' + esc(t) + '</span>'; };
    if (r.is_admin) return part('Everything');
    var acc = accessOf(r), parts = [];
    /* A section's exceptions read in brackets after its name
       (`Clients (Billing: No access)`), so the sentence still says what the
       group opens and then what it does not. */
    var word = function (s, only) {
      var ex = (PARTS[s[0]] || []).map(function (p) {
        var v = offered(s[0] + '.' + p[0], exceptionOf(acc, s[0] + '.' + p[0]));
        if (!v || (only && v === 'none')) return '';
        return part(p[1] + ': ' + (LEVEL_WORD[v] || 'Off'));
      }).filter(Boolean);
      if (only && !ex.length) return '';
      return part(s[1]) + (ex.length ? ' (' + ex.join(', ') + ')' : '');
    };
    ['manage', 'work', 'view'].forEach(function (lv) {
      var named = SECTIONS.filter(function (s) { return secLevel(s[0], acc[s[0]]) === lv; }).map(function (s) { return word(s); });
      if (named.length) parts.push(part(LEVEL_WORD[lv] + ':') + ' ' + named.join(', '));
    });
    /* A part opened above a section that is shut is an exception too. */
    var only = SECTIONS.filter(function (s) { return secLevel(s[0], acc[s[0]]) === 'none'; })
      .map(function (s) { return word(s, true); }).filter(Boolean);
    if (only.length) parts.push(part('Only:') + ' ' + only.join(', '));
    if (r.client_scope === 'own') parts.push(part('Own clients only'));
    GSW.forEach(function (g) { if (r[g[0]]) parts.push(part(g[1])); });
    if (acc[DASH] === 'none') parts.push(part('Dashboard Team tabs: Off'));
    if (acc[ANL] === 'none') parts.push(part('Analytics: Off'));
    return parts.length ? parts.join(' · ') : part('Off');
  }


  // ---- Roles and access (ROLES AND ACCESS, 2026-12-09) ---------------------
  /* QR, 2026-12-06: "User Groups is simply too complex to understand". A
     colleague's access is their Department and Level, a cell of the grid
     setting thirteen plain jobs to None, View, Edit or Manage; a fixed set
     (Part time: Reports only, Card only) and Admin keep a map of their own.
     QR, 2026-12-08: a role is a template of these modules every agency
     edits (Settings › People › Roles and access, `access_role_set`, an
     admin's), never a department's level; a colleague's role and Hand over
     duties are on their record. What each module writes is
     `access_job_keys`; `allowed()` and every policy are unchanged. */
  var JOBS = [
    ['clients', 'Clients'], ['sales', 'Sales'], ['content', 'Content and review'], ['reports', 'Reports and ads'],
    ['creators', 'Creators'], ['documents', 'Documents'], ['client_money', 'Billing and invoices'],
    ['payments', 'Supplier and creator payments'], ['people', 'People'], ['hiring', 'Hiring'], ['assets', 'Assets'],
    ['team_admin', 'Team admin'], ['settings', 'Settings']];
  /* What each job holds, under its name in the grid. */
  var JOB_DESC = {
    clients: 'The client record: contacts, brand, checklists, calls',
    sales: 'Leads, quotations, service lines, requests, Letters of Offer, past clients',
    content: 'My Work, Content Review, Video Scripts, Short Links',
    reports: 'Monthly and ads reports',
    creators: 'Creator campaigns and bookings',
    documents: 'Issued documents and their numbers',
    client_money: 'Client billing details, invoice amounts, payments and payment links',
    payments: 'Suppliers, their bank details and creator payments',
    people: 'HR letters, Performance, Personnel',
    hiring: 'Candidates and interviews; at Manage, offers, contracts, salary and onboarding',
    assets: 'Taking shared equipment out and back',
    team_admin: 'Team, the Activity record, the Dashboard\'s Team tabs',
    settings: 'Every admin tool and setting'
  };
  /* What each sensitive module opens, in plain words (QR, 8 Dec): off by
     default where duties are handed over, and named before a role or a
     hand-over opens it (Type CONFIRM). */
  var SENSITIVE = {
    client_money: 'client billing details, invoice amounts, the client\'s price on a creator booking, payments and payment links',
    payments: 'supplier and creator bank details and NRIC numbers',
    people: 'salaries, NRIC numbers and performance reviews',
    hiring: 'offers, contracts and salaries, at Manage',
    sales: 'prices and quotation amounts',
    settings: 'prices, margins and every setting'
  };
  function sensOpens(key, from, to) {
    if (!SENSITIVE[key]) return false;
    if (key === 'hiring') return to === 'manage' && from !== 'manage';
    return (RANK[from] || 0) === 0 && (RANK[to] || 0) > 0;
  }
  var JOB_LV = [['none', 'None'], ['view', 'View'], ['work', 'Edit'], ['manage', 'Manage']];
  var JOB_LV_WORD = { none: 'None', view: 'View', work: 'Edit', manage: 'Manage' };
  /* The levels a job is offered: Settings None or Manage; Hiring None,
     Edit (candidates and interviews) or Manage (offers, contracts, salary
     and onboarding too), `team.hiring` never asked at View (HIRING AT EDIT
     AND AT MANAGE, 2026-12-07). */
  function jobLevels(job) {
    return job === 'settings' ? [['none', 'None'], ['manage', 'Manage']] : job === 'hiring' ? [['none', 'None'], ['work', 'Edit'], ['manage', 'Manage']] : JOB_LV;
  }
  var CELL_TOOLS = [['ai_on', 'Use AI'], ['email_on', 'Send email'], ['whatsapp_on', 'Send WhatsApp']];
  var AG_SAID = {
    'admin-only': 'Only an admin can change a level\'s access. Please ask an admin.',
    denied: 'You do not have permission to change a colleague\'s access. Please ask an admin.',
    'scope-activity': SCOPE_CLASH,
    moved: 'Access is now set by role, in Settings › People › Roles and access. Please refresh the page.',
    fixed: 'Edit this role in Settings › People › Roles and access.',
    taken: 'A role with this name already exists.',
    'bad-name': 'Enter a name of up to 60 characters.',
    same: 'Choose another colleague to hand the duties to.',
    'no-duties': 'Tick at least one duty.',
    past: 'Choose today or a later date.',
    'bad-dates': 'The last day cannot be before the first.',
    'reports-loop': 'A colleague cannot report to themselves or to someone who reports to them.',
    'no-cell': 'Give this colleague a role first.',
    'not-found': 'This colleague or role no longer exists.',
    'bad-value': 'Choose a level this module offers.',
    'bad-key': 'Choose a module from the list.',
    'bad-level': 'Choose a level from the list.'
  };
  function agSaid(e) { return AG_SAID[e] || teamSaid({ message: e }); }
  /* A function's answer: its own refusal, else the call's, in the team's words. */
  function agFail(q) { var a = q && q.data; return q.error ? (AG_SAID[q.error.message] || teamSaid(q.error)) : agSaid(a ? a.error : ''); }
  function cellGroup(r) { return Boolean(r && r.jobs && !adminGroup(r)); }
  function roleOf(m) { return state.roles.filter(function (r) { return r.slug === m.role; })[0] || null; }
  /* A colleague's access, in plain sentences: their cell's jobs with their
     exceptions over them, what they hold on, and Reports to. */
  function jobsOf(m) {
    var r = roleOf(m);
    if (!cellGroup(r)) return null;
    return Object.assign({}, r.jobs, m.access_plus || {});
  }
  function accessSays(m) {
    var r = roleOf(m), who = m.name || 'This colleague';
    if (!r) return [];
    if (adminGroup(r)) return [who + ' can do everything, in every section.'];
    var jobs = jobsOf(m);
    if (!jobs) return [roleSumText(r).replace(/^This group/, who)];
    var plus = m.access_plus || {};
    var nm = function (j) { return j[1] + (plus[j[0]] ? ' (exception)' : ''); };
    var by = { manage: [], work: [], view: [], none: [] };
    JOBS.forEach(function (j) { (by[jobs[j[0]] || 'none'] || by.none).push(j); });
    var out = [];
    if (by.manage.length) out.push(who + ' can manage ' + listWords(by.manage.map(nm)) + '.');
    if (by.work.length) out.push(who + ' can view and edit ' + listWords(by.work.map(nm)) + '.');
    if (by.view.length) out.push(who + ' can view ' + listWords(by.view.map(nm)) + '.');
    /* "Jay can use AI. Jay cannot send email or WhatsApp." */
    var tools = function (want, sep) {
      var ai = want(r.ai_on), em = want(r.email_on), wa = want(r.whatsapp_on), xs = [];
      if (ai) xs.push('use AI');
      if (em && wa) xs.push('send email' + sep + 'WhatsApp'); else if (em) xs.push('send email'); else if (wa) xs.push('send WhatsApp');
      return xs;
    };
    var yes = tools(function (v) { return Boolean(v); }, ' and '), no = tools(function (v) { return !v; }, ' or ');
    var tl = (yes.length ? who + ' can ' + listWords(yes) + '.' : '') + (no.length ? (yes.length ? ' ' : '') + who + ' cannot ' + listWords(no, ' or ') + '.' : '');
    if (tl) out.push(tl);
    if (r.client_scope === 'own') out.push(who + ' sees only their own clients.');
    if (by.none.length) out.push('No access to ' + listWords(by.none.map(nm)) + '.');
    return out;
  }
  /* The roles a colleague may be given: every role, an admin role for the
     super admin alone, and the role they hold today. */
  function placeChoices(m) {
    return state.roles.filter(function (r) { return !adminGroup(r) || amSuper() || r.slug === m.role; })
      .map(function (r) { return [r.slug, r.name]; });
  }
  function accessGroup(m, edit) {
    var r = roleOf(m), cell = cellGroup(r), plus = m.access_plus || {};
    var says = accessSays(m);
    var placeCan = edit && !m.system && !(me() && me().id === m.id) && !adminLocked(m);
    var choices = placeChoices(m);
    var placeWord = r ? r.name : roleName(m.role);
    var mates = (window.ADspaceAdmin && window.ADspaceAdmin.choosable ? window.ADspaceAdmin.choosable(state.rows) : state.rows)
      .filter(function (x) { return x.id !== m.id && x.active && !x.system && !x.removed_at; });
    var to = state.rows.filter(function (x) { return x.id === m.reports_to_id; })[0];
    var sel = function (k, label, opts, value) {
      return '<div><dt>' + esc(label) + '</dt><dd class="mfield"><select class="select select-sm tdetail" data-ag="' + k + '" aria-label="' + esc(label) + '">' +
        opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></dd></div>';
    };
    var facts = (placeCan && choices.length ? sel('place', 'Role', choices, m.role) : fact('Role', placeWord)) +
      fact('Clients they see', SCOPE_WORD[r && r.client_scope === 'own' ? 'own' : 'all']) +
      (edit && !m.system ? sel('reports', 'Reports to', [['', 'Not set']].concat(mates.map(function (x) { return [x.id, x.name]; })), m.reports_to_id || '')
        : fact('Reports to', to ? to.name : 'Not set'));
    var exKeys = Object.keys(plus);
    var exAdd = cell && amAdmin() && !m.system;
    var exRows = exKeys.map(function (k) {
      var j = JOBS.filter(function (x) { return x[0] === k; })[0] || [k, k];
      var up = (RANK[plus[k]] || 0) > (RANK[(r.jobs || {})[k] || 'none'] || 0);
      return '<div class="agex-row"><span><b class="agex-sign">' + (up ? '+' : '−') + '</b> ' + esc(j[1] + ': ' + JOB_LV_WORD[plus[k]]) +
        '<small>' + esc(r.name + ' holds ' + JOB_LV_WORD[(r.jobs || {})[k] || 'none']) + '</small></span>' +
        (exAdd ? '<button class="btn btn-sm btn-quiet" type="button" data-agex-off="' + esc(k) + '">Remove</button>' : '') + '</div>';
    }).join('');
    var ex = cell ? '<div class="agex"><h5 class="agex-h">Changed from role' + (exKeys.length ? ' <span class="tab-n">' + exKeys.length + '</span>' : '') + '</h5>' +
      (exRows || '<p class="agex-none">None. ' + esc(m.name || 'This colleague') + ' has the role\'s access.</p>') + '</div>' : '';
    var act = exAdd ? '<button class="btn btn-sm btn-quiet" type="button" data-agex-add>' + window.ADspaceIcons.glyph('plus') + 'Add change</button>' : '';
    return group('What ' + (m.name || 'this colleague') + ' can do', '<ul class="agsays">' + says.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      '<dl class="ovfacts">' + facts + '</dl>' + ex, act);
  }
  function wireAccess(m, host, repaint) {
    var placeSel = host.querySelector('select[data-ag="place"]');
    if (placeSel) {
      var was = placeSel.value;
      placeSel.addEventListener('change', function () {
        var v = placeSel.value, from = was, word = placeSel.options[placeSel.selectedIndex].text, fromWord = roleName(m.role);
        placeSel.value = was;
        var call = function (val) {
          return Promise.resolve(db.rpc('team_member_place', { p_member: m.id, p_department: null, p_level: null, p_set: val }));
        };
        window.ADspaceConfirm.ask({
          title: 'Change role?', go: 'Change',
          body: m.name + ' moves from ' + fromWord + ' to ' + word + ' and takes its access.' +
            (Object.keys(m.access_plus || {}).length ? ' Any change the new role already includes will be removed.' : '')
        }, function () {
          call(v).then(function (q) {
            var a = q && q.data;
            if (q.error || !a || a.error) { msg('mrecMsg', agFail(q), 'err'); return; }
            was = v;
            load(function () {
              undoHere(m.name + ' moved to ' + word + '.', function () { call(from).then(function () { load(); }); }, $('mrecMsg'));
            });
          }).catch(function () { msg('mrecMsg', 'Not saved. Please try again.', 'err'); });
        });
      });
    }
    var repSel = host.querySelector('select[data-ag="reports"]');
    if (repSel) {
      var rwas = repSel.value;
      repSel.addEventListener('change', function () {
        var to = repSel.value || null, back = rwas || null;
        Promise.resolve(db.rpc('team_member_reports_set', { p_member: m.id, p_to: to })).then(function (q) {
          var a = q && q.data;
          if (q.error || !a || a.error) { repSel.value = rwas; msg('mrecMsg', agFail(q), 'err'); return; }
          rwas = repSel.value;
          load(function () {
            undoHere('Reports to changed.', function () {
              db.rpc('team_member_reports_set', { p_member: m.id, p_to: back }).then(function () { load(); });
            }, $('mrecMsg'));
          });
        }).catch(function () { repSel.value = rwas; msg('mrecMsg', 'Not saved. Please try again.', 'err'); });
      });
    }
    var setEx = function (job, level, then) {
      return Promise.resolve(db.rpc('team_member_exception_set', { p_member: m.id, p_job: job, p_level: level })).then(function (q) {
        var a = q && q.data;
        if (q.error || !a || a.error) return agFail(q);
        if (then) then();
        return '';
      }).catch(function () { return 'Not saved. Please try again.'; });
    };
    Array.prototype.forEach.call(host.querySelectorAll('[data-agex-off]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-agex-off'), back = (m.access_plus || {})[k];
        var j = JOBS.filter(function (x) { return x[0] === k; })[0] || [k, k];
        setEx(k, null).then(function (err) {
          if (err) { msg('mrecMsg', err, 'err'); return; }
          load(function () {
            undoHere('Change removed: ' + j[1] + '.', function () { setEx(k, back, function () { load(); }); }, $('mrecMsg'));
          });
        });
      });
    });
    var add = host.querySelector('[data-agex-add]');
    if (add) add.addEventListener('click', function () {
      var r = roleOf(m);
      window.ADspaceConfirm.ask({
        title: 'Add change', go: 'Add', wait: true,
        fields: [
          { name: 'job', label: 'Module', required: true, choices: [['', 'Choose a module']].concat(JOBS.map(function (j) {
            return [j[0], j[1] + ' (' + JOB_LV_WORD[(r.jobs || {})[j[0]] || 'none'] + ' in ' + r.name + ')'];
          })) },
          { name: 'level', label: 'Access', required: true, choices: JOB_LV }
        ]
      }, function (v) {
        if (!jobLevels(v.job).some(function (o) { return o[0] === v.level; })) return AG_SAID['bad-value'];
        if (((r.jobs || {})[v.job] || 'none') === v.level) return r.name + ' already gives this access.';
        return setEx(v.job, v.level, function () { load(); });
      });
    });
  }

  /* A group's refusals in the team's words (A USER GROUP DELETED, 2026-11-17). */
  var GROUP_DEL_SAID = {
    'admin-only': 'Only an admin can delete a role. Please ask an admin.',
    'super-only': 'Only the super admin can delete an admin role or move colleagues into one. Please ask the super admin.',
    fixed: 'The Director role cannot be deleted.',
    'not-found': 'This group no longer exists.',
    'no-target': 'Choose a role for its colleagues.',
    'last-admin': 'This is the last admin with access. Make another colleague admin first.'
  };

  function groupRow(r) {
    /* The Admin group is nobody's to change, and an admin group is an
       admin's alone (`team_roles_admin_guard`). */
    var locked = r.slug === 'admin' || (r.is_admin && !amSuper());
    var el = document.createElement('div');
    el.className = 'group-row';
    var members = state.rows.filter(function (m) { return m.role === r.slug; }).length;
    el.innerHTML =
      '<span class="group-name"><b>' + esc(r.name) + '</b><small>' + members + ' member' + (members === 1 ? '' : 's') + '</small></span>' +
      '<span class="group-grants">' + grantHtml(r) + '</span>' +
      (locked || !amAdmin() ? '<span class="team-act"></span>'
        /* Every group it may change holds Edit, then Delete, in its ⋯; a
           group holding colleagues moves them first (the user, 2026-11-17:
           "delete options for every create"; "menu only sit one option,
           edit stays outside?"). */
        : '<span class="team-act group-acts">' +
          '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' + menuItem('rename', 'Edit') + menuItem('del', 'Delete', 'is-danger') + '</div></span>');

    wireMenu(el);
    var ren = el.querySelector('[data-a="rename"]');
    if (ren) ren.addEventListener('click', function () { openGroupBox(r, el.querySelector('[data-a="menu"]')); });
    var del = el.querySelector('[data-a="del"]');
    if (del) del.addEventListener('click', function () {
      /* Its members go to another group in the same step, an admin group
         offered to the super admin alone, as every other group select. */
      var to = state.roles.filter(function (g) { return g.slug !== r.slug && (amSuper() || !(g.is_admin || g.slug === 'admin')); })
        .map(function (g) { return [g.slug, g.name]; });
      var fields = members ? [{ name: 'to', label: 'New group for its ' + members + (members === 1 ? ' member' : ' members'), required: true,
        choices: [['', 'Choose a group']].concat(to) }] : [];
      window.ADspaceConfirm.ask({
        title: 'Delete',
        body: 'The ' + r.name + ' group and its access will be deleted.' +
          (members ? ' Its ' + (members === 1 ? 'member' : 'members') + ' will move to the group you choose and take its access.' : '') +
          ' This cannot be undone.',
        go: 'Delete',
        tone: 'danger',
        wait: true,
        fields: fields.concat([{ name: 'name', label: 'Type the group name to confirm', placeholder: r.name, match: r.name, required: true }])
      }, function (v) {
        return Promise.resolve(db.rpc('team_role_delete', { p_slug: r.slug, p_to: (v && v.to) || null })).then(function (q) {
          if (q.error) return GROUP_DEL_SAID[q.error.message] || teamSaid(q.error);
          var a = q.data || {};
          if (a.error) return GROUP_DEL_SAID[a.error] || teamSaid({ message: a.error });
          msg('groupMsg', r.name + ' deleted.' + (a.moved ? ' ' + a.moved + (a.moved === 1 ? ' member moved.' : ' members moved.') : ''), 'ok');
          load();
          return '';
        }).catch(function () { return 'Not deleted. Please try again.'; });
      });
    });
    return el;
  }

  /* The sheet stays open until the write answers (2026-10-20, TEAM-2): a
     refusal is said in it with every change kept, and a group changed
     meanwhile is read again under it, so the next Save goes over the row
     as it stands. */
  function saveGroup(r, patch, btn) {
    var was = Object.assign({}, r, { access: Object.assign({}, r.access || {}) });
    var fail = function (t) {
      if (btn) btn.disabled = false;
      msg('grMsg', t, 'err');
      try { $('grMsg').scrollIntoView({ block: 'nearest' }); } catch (e) {}
    };
    if (btn) btn.disabled = true;
    asRead(db.from('team_roles').update(patch).eq('slug', r.slug), r).select('slug').then(function (q) {
      if (q.error) { fail(/scope-activity/.test(q.error.message || '') ? SCOPE_CLASH : teamSaid(q.error)); return; }
      if (!(q.data || []).length) {
        noRow('team_roles', 'slug', r, function (t) {
          load(function () {
            var now = state.roles.filter(function (x) { return x.slug === r.slug; })[0];
            if (now && state.editing === r) state.editing = now;
            fail(t);
          });
        });
        return;
      }
      if (btn) btn.disabled = false;
      shutGroupBox();
      Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
      log('team.group_changed', r.name, Object.keys(patch).map(function (k) {
        if (k === 'access') return accessMoves(was.access, patch.access);
        if (k === 'is_admin') return 'Admin: ' + (was.is_admin ? 'Yes' : 'No') + ' → ' + (patch.is_admin ? 'Yes' : 'No');
        if (k === 'name') return 'Name: ' + (was.name || 'not set') + ' → ' + patch.name;
        if (k === 'client_scope') return 'Clients they see: ' + SCOPE_WORD[was.client_scope || 'all'] + ' → ' + SCOPE_WORD[patch.client_scope];
        return k.replace('can_', '') + ': ' + was[k] + ' → ' + patch[k];
      }).filter(Boolean).join('; '));
      msg('groupMsg', 'Saved.', 'ok');
      // Members carry their group's switches; the console reads them at sign-in.
      load();
    });
  }

  /* What each level allows in each section, said once under its segment so a
     person granting it reads the consequence before saving (2026-09-25, the
     permissions revamp the user approved: "Build the revamp"). Each line is
     what the database's own checks open at that level, checked line by line
     against may() and the policies (2026-10-20, TEAM-1). */
  var DESC = {
    ops: { none: 'My Work is hidden.', view: 'See your own tasks.',
           work: 'Also update and create tasks, and add months.', manage: 'Also reassign, archive and delete tasks, and delete months.' },
    clients: { none: 'Clients is hidden.', view: 'Read client records.',
               work: 'Add leads, edit records, log calls and issue letters.', manage: 'Also delete clients and letters, void letters and change the person in charge.' },
    whatsapp: { none: 'Messages is hidden, and no record offers WhatsApp.', view: 'Read every WhatsApp message and email sent, with its delivery status.',
                work: 'Send WhatsApp messages and emails from Messages, and WhatsApp messages from records.', manage: 'Also choose the WhatsApp templates and turn them on or off.' },
    review: { none: 'Content Review is hidden.', view: 'Read content sets and posts.',
              work: 'Add sets and posts, import from Drive and publish.', manage: 'Also delete content sets and posts.' },
    scripts: { none: 'Video Scripts is hidden.', view: 'Read scripts and download their PDFs.',
               work: 'Write scripts, publish them to the client and record the clips on the day.', manage: 'Also delete scripts.' },
    campaigns: { none: 'Creators is hidden.', view: 'Read campaigns and the Creators List.',
                 work: 'Run campaigns, book creators and release drafts.', manage: 'Also delete campaigns and remove creators.' },
    register: { none: 'Documents is hidden.', view: 'Read and download documents.',
                work: 'Issue, reissue and add documents.', manage: 'Also void and delete documents.' },
    suppliers: { none: 'Suppliers is hidden.', view: 'Read suppliers and their letters.',
                 work: 'Add suppliers, send their details form and apply it. Approving needs Supplier bank details.', manage: 'Also delete suppliers and edit their email templates.' },
    reports: { none: 'Reports is hidden.', view: 'Read reports and preview their PDFs.',
               work: 'Start reports, enter figures and submit them for review.', manage: 'Also confirm, send back, publish, unpublish and delete reports.' },
    links: { none: 'Short Links is hidden.', view: 'Read short links.',
             work: 'Add, edit and pause short links.', manage: 'Also delete short links.' },
    services: { none: 'Services is hidden.', view: 'Read the Rate Card.', manage: 'Add, edit and delete Rate Card services, and publish the Rate Card.' },
    team: { none: 'Team is hidden.', manage: 'Add colleagues and edit user groups. Sending an invitation needs Send invitation under Advanced.' },
    activity: { none: 'The Activity record is hidden.', view: 'Read the Activity record, section by section.' }
  };

  /* A group starts from one of four shapes and is adjusted from there; a
     change that matches none of them reads as Custom. Sensitive parts (HR
     letters, performance reviews, Team) are never in a preset below Admin:
     they are opened deliberately, in Advanced. */
  var PRESETS = {
    manager: { ops: 'manage', clients: 'manage', whatsapp: 'work', review: 'manage', scripts: 'manage', campaigns: 'manage', register: 'manage', suppliers: 'manage', reports: 'manage',
               links: 'manage', services: 'manage', team: 'none', activity: 'view',
               'ops.all': 'view', 'ops.reports': 'view', 'ops.workflows': 'work', 'ops.time': 'manage',
               /* On for Managers from 2026-10-07, as the live group holds it (N5). */
               'reports.whitelabel': 'work', 'register.hr': 'none',
               /* No preset below Admin opens Team, HR letters or performance
                  reviews, their history included (S5, 2026-10-24). */
               'activity.hr': 'none', 'activity.team': 'none',
               /* Scan shared equipment, as every group held it on 2026-12-06. */
               'team.scan': 'work' },
    staff:   { ops: 'work', clients: 'work', whatsapp: 'work', review: 'work', scripts: 'work', campaigns: 'work', register: 'view', suppliers: 'view', reports: 'work',
               links: 'work', services: 'view', team: 'none', activity: 'none', 'register.hr': 'none', 'team.scan': 'work' },
    viewer:  { ops: 'view', clients: 'view', whatsapp: 'view', review: 'view', scripts: 'view', campaigns: 'view', register: 'view', suppliers: 'view', reports: 'view',
               links: 'view', services: 'view', team: 'none', activity: 'view', 'register.hr': 'none',
               'activity.hr': 'none', 'activity.team': 'none' }
  };

  /* THE PANEL, SIMPLER (2026-10-10, the proposal the user approved). It
     opens on a role and says only what differs from it; the sections are
     read in the rail's two chunks, one row each; a section's own parts open
     under its Advanced and, shut, name only the ones that differ; the acts
     an admin alone took are one Admin tools list in the Settings page's
     groups; the three My Work views are not offered, since they follow My
     Work. Only the screen changed: the stored map, `adds()`, `offered()`,
     `PART_LEVELS` and every database check are as they were. */
  var CHUNKS = [
    ['Work', ['ops', 'review', 'scripts', 'reports', 'whatsapp']],
    ['Partners', ['clients', 'campaigns', 'suppliers']],
    ['Company', ['register', 'services', 'links', 'team', 'activity']]
  ];
  /* Each is on or off, and each is an admin's alone until a group is given
     it. Portal first (what changes the portal for everybody), then each
     under its own section in the rail's order (the user, 2026-10-12: "not
     properly rearranged"). */
  var ADMIN_TOOLS = [
    ['Portal', ['team.upgrade', 'team.announce', 'team.notice', 'team.settings', 'reports.ai', 'team.analytics']],
    ['My Work', ['ops.numbering', 'ops.override', 'ops.outstation']],
    ['Reports', ['reports.meta', 'reports.whitelabel', 'reports.transfer']],
    ['Clients', ['clients.vic']],
    ['Creators', ['campaigns.files_delete']],
    ['Documents', ['register.types']],
    ['Team', ['team.invite', 'team.handbook', 'team.perfadmin', 'team.personnel', 'team.hiring', 'team.sessions', 'team.scan']]
  ];
  /* The three My Work views follow My Work and are not offered here. */
  var UNDRAWN = { 'ops.list': 1, 'ops.board': 1, 'ops.calendar': 1 };
  var TOOL = {};
  ADMIN_TOOLS.forEach(function (g) { g[1].forEach(function (k) { TOOL[k] = 1; }); });
  function secOf(key) { return SECTIONS.filter(function (s) { return s[0] === key; })[0]; }
  function partName(key) {
    var bits = key.split('.'), p = (PARTS[bits[0]] || []).filter(function (x) { return x[0] === bits[1]; })[0];
    return p ? p[1] : bits[1];
  }
  /* The parts a section's Advanced offers: its own, less the admin tools
     and the views that follow My Work. */
  function ownParts(sec) {
    return (PARTS[sec] || []).filter(function (p) { var k = sec + '.' + p[0]; return !TOOL[k] && !UNDRAWN[k]; });
  }
  /* What each part covers, one line under its name (2026-10-22): a part's
     name alone left a group unsure that Service lines held no quotations. */
  var PART_DESC = {
    'clients.contacts': 'The client\'s people and their portal access.',
    'team.hiring': 'Candidates, their CVs, interviews and interviewers; at Full control, offers, contracts, salary and onboarding.',
    'team.assets': 'The asset register: who holds each asset, and adding, assigning and returning them.',
    'clients.quotes': 'Build quote and the client\'s quotations.',
    'clients.services': 'The client\'s service lines and their rates.',
    'clients.documents': 'Letters of Offer and client letters: issue, sign and void.',
    'clients.requests': 'Changes the client asks for in the portal.',
    'clients.calls': 'Calls, visits and meetings logged.',
    'clients.brand': 'Brand profile, social accounts, Meta accounts, Brand analysis and content brief.',
    'clients.checklists': 'The Onboarding Checklist and Pre-Advertising Checklist.',
    'clients.leads': 'Leads, Contacted and Proposal sent.',
    'clients.past': 'Past clients.',
    'review.sets': 'Content sets, posts and their decisions.',
    'review.settings': 'The review link and access code.',
    'campaigns.campaigns': 'Campaigns, bookings and drafts.',
    'campaigns.creators': 'The Creators List.',
    'campaigns.finance': 'The invoice number and its PDF.',
    'register.documents': 'Client Letters and other documents.',
    'register.hr': 'HR Letters and downloaded performance records.',
    'team.personnel': 'Each colleague\'s employee record, their salary behind the master code, and the AutoCount HRMS download.',
    'team.sessions': 'Each colleague\'s signed-in devices, when each was last active, and signing one device out.',
    'team.scan': 'Take shared equipment out and return it by scanning its QR code.',
    'ops.all': 'Every colleague\'s tasks, not only their own.',
    'ops.outstation': 'Every colleague\'s outstation trips, their stops and photos, and the export.',
    'ops.time': 'Correct another colleague\'s time records.',
    'team.performance': 'Monthly performance reviews. The master code is required.',
    /* Each admin tool says what it opens, naming the Settings row where it
       opens one (2026-11-26, the Groups review). */
    'team.upgrade': 'Edit Settings › Portal › Page availability and Require latest version.',
    'team.announce': 'Write Settings › Portal › Announcements, shown to every colleague.',
    'team.notice': 'Send a notice from Settings › Portal › Notices to all colleagues or to those chosen.',
    'team.settings': 'Edit every business figure and portal switch in Settings.',
    'reports.ai': 'Edit Settings › Portal › AI usage and limits.',
    'team.analytics': 'Write the AI analysis on Analytics.',
    'ops.numbering': 'Edit Settings › Work › Task numbers.',
    'ops.override': 'Move any colleague\'s task and its due date.',
    'reports.meta': 'Import from Meta and run Meta checks, while Settings › Work › Meta checks is on.',
    'reports.whitelabel': 'Show a client\'s logo on its reports, and set White label on a client\'s Brand.',
    'reports.transfer': 'Transfer a report to the client it belongs to.',
    'clients.vic': 'Mark a client as VIC, or remove it.',
    'campaigns.files_delete': 'Hide a file the client approved, and delete it.',
    'register.types': 'Edit document types in Settings › Templates › Document templates.',
    'team.invite': 'Send a colleague the email that invites them to sign in.',
    'team.handbook': 'Add, edit and archive Handbook files.',
    'team.perfadmin': 'See revenue and profit, edit Settings › People › Performance figures and department scores, and delete reviews.'
  };
  /* Advanced is a quiet button with the shared chevron (the act table's
     `go` mark), turned down while open (2026-11-26, the Groups review). */
  var FOLD_CHEV = window.ADspaceIcons.glyph('go', 'permsec-chev');
  function partRow(sec, p) {
    var key = sec[0] + '.' + p[0], granted = isGranted(key);
    return '<label class="permpart"' + modTag(key) + '><span class="permpart-name">' + esc(p[1]) +
      (PART_DESC[key] ? '<small>' + esc(PART_DESC[key]) + '</small>' : '') + '</span>' +
      '<select class="select select-sm" data-part="' + key + '" aria-label="' + esc(sec[1] + ': ' + p[1]) + ' access">' +
      /* A granted part is not inherited, so its unset state is No Access,
         said once; an inherited part starts at Same as section and may
         still be shut on its own. */
      (granted ? '<option value="">Off</option>'
               /* An Activity record line sits in another section's Advanced,
                  so it names the level it follows (2026-11-17). */
               : '<option value="">' + (sec[0] === 'activity' ? 'Same as Activity record' : 'Same as section') + '</option><option value="none">Off</option>') +
      /* A part that follows its section or is shut has those two lines. */
      (VIEW_PARTS[key] ? '' :
        partLevels(key).map(function (l) { return '<option value="' + l + '">' + esc(LEVEL_WORD[l]) + '</option>'; }).join('')) +
      '</select></label>';
  }
  /* THE PANEL IN TWO PARTS (2026-11-17; the user: "whole sections control >
     each section deeper control > and the details together with admin
     tools … just main settings, and sections access (with advanced
     sections control)"). Each section's Advanced holds everything deeper
     about it: its own parts, the admin tools that act on it, and its line
     of the Activity record. Layout only: every stored key is as before. */
  var TOOL_HOME = { 'Portal': 'team', 'My Work': 'ops', 'Clients': 'clients', 'Creators': 'campaigns',
    'Reports': 'reports', 'Documents': 'register', 'Team': 'team' };
  var ACT_HOME = { hr: 'register', handbook: 'team' };
  /* What a section's Advanced holds, in order: parts, tools, its history. */
  function advItems(sec) {
    var out = [];
    if (sec !== 'activity') ownParts(sec).forEach(function (p) { out.push({ kind: 'part', key: sec + '.' + p[0], sec: sec, p: p }); });
    ADMIN_TOOLS.forEach(function (g) {
      if (TOOL_HOME[g[0]] === sec) g[1].forEach(function (k) { out.push({ kind: 'tool', key: k }); });
    });
    (PARTS.activity || []).forEach(function (p) {
      if ((ACT_HOME[p[0]] || p[0]) !== sec) return;
      out.push({ kind: 'part', key: 'activity.' + p[0], sec: 'activity',
        p: [p[0], p[0] === sec ? 'Activity record' : 'Activity record: ' + p[1]] });
    });
    return out;
  }
  function advName(it) { return it.kind === 'tool' ? partName(it.key) : it.p[1]; }
  /* A section's or part's place in a group's access, tagged with its
     module: one switched off is hidden, its stored level kept. */
  function modTag(key) { var A = window.ADspaceAdmin; return A && A.moduleOf ? ' data-module="' + esc(A.moduleOf(key)) + '"' : ''; }
  function toolRow(k) {
    return '<div class="permpart"' + modTag(k) + '><span class="permpart-name" id="grTool-' + k.replace('.', '-') + '">' + esc(partName(k)) +
      (PART_DESC[k] ? '<small>' + esc(PART_DESC[k]) + '</small>' : '') + '</span>' +
      '<button class="switch" type="button" role="switch" aria-checked="false" data-tool="' + k + '" aria-labelledby="grTool-' + k.replace('.', '-') + '"></button></div>';
  }
  function secBlock(key) {
    var sec = secOf(key), items = advItems(key), fold = items.length;
    return '<div class="permsec" data-sec="' + key + '"' + modTag(key) + '>' +
      '<span class="permsec-name">' + esc(sec[1]) + '</span>' +
      '<select class="select select-sm" data-seg data-seg-value data-sec="' + key + '" aria-label="' + esc(sec[1]) + ' access">' +
        LEVELS.filter(function (l) { return sec[2].indexOf(l[0]) > -1; }).map(function (l) {
          return '<option value="' + l[0] + '">' + esc(l[1]) + '</option>';
        }).join('') + '</select>' +
      '<p class="permsec-desc" id="grDesc-' + key + '"></p>' +
      (fold ? '<button class="btn btn-quiet btn-sm permsec-toggle" type="button" aria-expanded="false" aria-controls="grParts-' + key + '">' +
          '<span>Advanced</span><span class="permsec-n" data-n="' + key + '"></span>' + FOLD_CHEV + '</button>' : '') +
      '<p class="permsec-diff" id="grDiff-' + key + '" hidden></p>' +
      (fold ? '<div class="permsec-parts" id="grParts-' + key + '" hidden>' + items.map(function (it) {
          return it.kind === 'tool' ? toolRow(it.key) : partRow(secOf(it.sec), it.p);
        }).join('') + '</div>' : '') +
      '</div>';
  }
  $('grFlags').innerHTML =
    /* Main settings, after Start from: the Dashboard, the group's four
       switches, whose clients it sees and who it reports to. */
    '<div class="permchunk permmain">' +
      /* On or off, so a switch as the group's other switches are
         (2026-11-26, the Groups review); it decides the Team tabs alone. */
      '<div class="permpart" data-sec="' + DASH + '"><span class="permpart-name"><span id="grDashName">Dashboard Team tabs</span>' +
        '<small id="grDesc-' + DASH + '"></small></span>' +
        '<button class="switch" type="button" role="switch" aria-checked="true" id="grDash" aria-labelledby="grDashName" aria-describedby="grDesc-' + DASH + '"></button></div>' +
      '<div class="permpart" data-sec="' + ANL + '"><span class="permpart-name"><span id="grAnlName">Analytics</span>' +
        '<small id="grDesc-' + ANL + '"></small></span>' +
        '<button class="switch" type="button" role="switch" aria-checked="true" id="grAnl" aria-labelledby="grAnlName" aria-describedby="grDesc-' + ANL + '"></button></div>' +
      GSW.map(function (g) {
        return '<div class="permpart"><span class="permpart-name" id="grSw-' + g[0] + '">' + esc(g[1]) + '<small>' + esc(g[2]) + '</small></span>' +
          '<button class="switch" type="button" role="switch" aria-checked="false" data-gsw="' + g[0] + '" aria-labelledby="grSw-' + g[0] + '"></button></div>';
      }).join('') +
      '<div class="permpart" data-module="clients"><span class="permpart-name" id="grScopeName">Clients they see' +
        '<small>Own clients only: clients where they are Person in charge or Sales by, and leads nobody has taken.</small></span>' +
        '<select class="select select-sm" id="grScope" aria-labelledby="grScopeName">' +
        '<option value="all">All clients</option><option value="own">Own clients only</option></select></div>' +
      /* What the choice does, from the one function that reads it
         (`feedback_sees_manager`; 2026-11-26, the Groups review). */
      '<div class="permpart"><span class="permpart-name"><span id="grReportsName">Reports to</span>' +
        '<small id="grReportsDesc">Colleagues in the group chosen see the client feedback scores of this group\'s colleagues.</small></span>' +
        '<select class="select select-sm" id="grReports" aria-labelledby="grReportsName" aria-describedby="grReportsDesc"></select></div>' +
    '</div>' +
    /* Section access: one row a section in the rail's order. */
    '<div class="permchunk permsections"><h4 class="fsec-h">Section access</h4>' +
      CHUNKS.map(function (c) { return c[1].map(secBlock).join(''); }).join('') +
    '</div>' +
    /* What the group can do, read back before Save (2026-11-26, the Groups
       review): a section opened, its level's line and what its Advanced
       sets apart; the sections left off on one line. Read only. */
    '<div class="permchunk permpreview"><h4 class="fsec-h">What this group can do</h4>' +
      '<div class="permprev" id="grPreview"></div></div>' +
    /* Admin is chosen from Start from, which already names it (2026-09-26).
       The box stays, unseen, because it is what the save reads. */
    '<input type="checkbox" data-f="is_admin" hidden tabindex="-1" aria-hidden="true">';
  function flagBoxes() { return Array.prototype.slice.call($('grFlags').querySelectorAll('input')); }
  function levelPicks() { return Array.prototype.slice.call($('grFlags').querySelectorAll('select[data-sec]')); }
  function partPicks() { return Array.prototype.slice.call($('grFlags').querySelectorAll('select[data-part]')); }
  function toolSwitches() { return Array.prototype.slice.call($('grFlags').querySelectorAll('[data-tool]')); }
  function groupSwitches() { return Array.prototype.slice.call($('grFlags').querySelectorAll('[data-gsw]')); }
  function readSwitches() {
    var out = {};
    groupSwitches().forEach(function (sw) { out[sw.getAttribute('data-gsw')] = sw.getAttribute('aria-checked') === 'true'; });
    return out;
  }
  function setSwitches(on) {
    groupSwitches().forEach(function (sw) { sw.setAttribute('aria-checked', on.indexOf(sw.getAttribute('data-gsw')) > -1 ? 'true' : 'false'); });
  }
  /* Reports to: any other group, or no one. */
  function fillReports(r) {
    var sel = $('grReports'), mine = r ? r.slug : null;
    sel.innerHTML = '<option value="">None</option>' + (state.roles || []).filter(function (g) { return g.slug !== mine; })
      .map(function (g) { return '<option value="' + esc(g.slug) + '">' + esc(g.name) + '</option>'; }).join('');
    sel.value = r && r.reports_to ? r.reports_to : '';
  }
  function adminBox() { return flagBoxes().filter(function (cb) { return cb.getAttribute('data-f') === 'is_admin'; })[0]; }
  levelPicks().forEach(function (sel) {
    if (window.ADspaceForm) window.ADspaceForm.segment(sel);
    if (sel.__seg) sel.__seg.setAttribute('aria-describedby', 'grDesc-' + sel.getAttribute('data-sec'));
  });
  if (window.ADspaceForm) window.ADspaceForm.segment($('grPreset'));
  function dashOn() { return $('grDash').getAttribute('aria-checked') !== 'false'; }
  function setDash(on) { $('grDash').setAttribute('aria-checked', on ? 'true' : 'false'); }
  $('grDash').addEventListener('click', function () {
    if (this.disabled) return;
    setDash(!dashOn());
    paintPanel();
  });
  function anlOn() { return $('grAnl').getAttribute('aria-checked') !== 'false'; }
  function setAnl(on) { $('grAnl').setAttribute('aria-checked', on ? 'true' : 'false'); }
  $('grAnl').addEventListener('click', function () {
    if (this.disabled) return;
    setAnl(!anlOn());
    paintPanel();
  });
  function foldSec(sec, open) {
    var box = $('grParts-' + sec), btn = $('grFlags').querySelector('.permsec[data-sec="' + sec + '"] .permsec-toggle');
    if (!box || !btn) return;
    box.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }
  function foldAll() {
    Array.prototype.forEach.call($('grFlags').querySelectorAll('.permsec-toggle'), function (b) {
      foldSec(b.closest('.permsec').getAttribute('data-sec'), false);
    });
  }
  Array.prototype.forEach.call($('grFlags').querySelectorAll('.permsec-toggle'), function (btn) {
    btn.addEventListener('click', function () {
      var sec = btn.closest('.permsec').getAttribute('data-sec');
      foldSec(sec, $('grParts-' + sec).hidden);
      paintPanel();
    });
  });
  groupSwitches().concat(toolSwitches()).forEach(function (sw) {
    sw.addEventListener('click', function () {
      if (sw.disabled) return;
      sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      paintPanel();
    });
  });

  /* A part the panel does not draw (the three My Work views) keeps what the
     group already stores, so saving never changes it unseen; a preset clears
     it, since a preset is the whole shape. */
  var carried = {};
  /* The access the panel holds now, as it would be stored: every section,
     and a part only where it says something its section does not. */
  function readAccess() {
    var access = {};
    if (!dashOn()) access[DASH] = 'none';
    if (!anlOn()) access[ANL] = 'none';
    levelPicks().forEach(function (sel) { access[sel.getAttribute('data-sec')] = sel.value || 'none'; });
    partPicks().forEach(function (sel) {
      var k = sel.getAttribute('data-part');
      var same = isGranted(k) ? 'none' : (access[k.split('.')[0]] || 'none');
      if (sel.value && adds(k, sel.value, same)) access[k] = sel.value;
    });
    toolSwitches().forEach(function (sw) {
      if (sw.getAttribute('aria-checked') === 'true') access[sw.getAttribute('data-tool')] = partLevels(sw.getAttribute('data-tool'))[0];
    });
    Object.keys(carried).forEach(function (k) {
      var same = access[k.split('.')[0]] || 'none';
      if (adds(k, carried[k], same)) access[k] = carried[k];
    });
    /* For anyone not an admin the granted parts are kept exactly as the
       group stored them, which `team_roles_admin_guard` holds (S2). */
    if (!amAdmin()) {
      var held = state.editing ? accessOf(state.editing) : {};
      Object.keys(granted()).forEach(function (k) { if (held[k]) access[k] = held[k]; else delete access[k]; });
    }
    return access;
  }
  /* The same access in one comparable shape, whatever was stored before:
     every section, and every part that says something of its own. */
  function canonMap(acc) {
    var out = {};
    if (acc && acc[DASH] === 'none') out[DASH] = 'none';
    if (acc && acc[ANL] === 'none') out[ANL] = 'none';
    SECTIONS.forEach(function (s) { out[s[0]] = secLevel(s[0], acc && acc[s[0]]); });
    Object.keys(PARTS).forEach(function (sec) {
      PARTS[sec].forEach(function (p) {
        var k = sec + '.' + p[0], v = offered(k, exceptionOf(acc, k));
        if (v) out[k] = v;
      });
    });
    return out;
  }
  /* A key's value in the panel's words: a section's level, a part's (Same
     as section where it says nothing of its own), an admin tool On or Off. */
  function valueWord(k, v) {
    if (k === DASH || k === ANL) return v === 'none' ? 'Off' : 'On';
    if (TOOL[k]) return v ? 'On' : 'Off';
    if (k.indexOf('.') < 0) return LEVEL_WORD[v] || 'Off';
    if (!v) return isGranted(k) ? 'Off' : 'Same as section';
    return LEVEL_WORD[v] || 'Off';
  }
  function keyName(k) {
    if (k === DASH) return 'Dashboard Team tabs';
    if (k === ANL) return 'Analytics';
    if (TOOL[k]) return partName(k);
    var bits = k.split('.'), sec = secOf(bits[0]);
    return bits[1] ? partName(k) + ' (' + (sec ? sec[1] : bits[0]) + ')' : (sec ? sec[1] : bits[0]);
  }
  /* What separates two shapes, key by key, in the panel's order. */
  function changesFrom(acc, scope, base) {
    var a = canonMap(acc), b = canonMap(base), out = [];
    var keys = Object.keys(a).concat(Object.keys(b)).filter(function (k, i, x) { return x.indexOf(k) === i; });
    var order = function (k) {
      if (k === DASH) return -2;
      if (k === ANL) return -1;
      var bits = k.split('.'), i = SECTIONS.map(function (s) { return s[0]; }).indexOf(bits[0]);
      var j = bits[1] ? 1 + (PARTS[bits[0]] || []).map(function (p) { return p[0]; }).indexOf(bits[1]) : 0;
      return (TOOL[k] ? 1000 : 0) + i * 50 + j;
    };
    keys.sort(function (x, y) { return order(x) - order(y); }).forEach(function (k) {
      if ((a[k] || '') === (b[k] || '')) return;
      /* A part of a section the group does not open says nothing more. */
      var sec = k.split('.')[0];
      if (k.indexOf('.') > 0 && !TOOL[k] && a[sec] === 'none' && (!a[k] || a[k] === 'none')) return;
      out.push(keyName(k) + ': ' + valueWord(k, a[k]));
    });
    if (scope === 'own') out.splice(0, 0, 'Own clients only');
    return out;
  }
  var PRESET_WORD = { admin: 'Admin', manager: 'Manager', staff: 'Staff', viewer: 'View only' };
  /* The preset the panel matches, else the nearest one and what differs
     from it, so a group reads "Custom: 3 changes from Staff". */
  function shapeOf(acc, admin, scope) {
    if (admin) return { key: 'admin', changes: [] };
    var best = null;
    Object.keys(PRESETS).forEach(function (k) {
      var c = changesFrom(acc, scope, PRESETS[k]);
      if (!best || c.length < best.changes.length) best = { key: k, changes: c };
    });
    return best;
  }
  /* "A, B and C" inside a level; the levels themselves are joined with a
     comma before the last ("work A and B, and view C"), so the two kinds of
     "and" are never read as one list. */
  function listWords(xs, sep) {
    if (xs.length < 2) return xs.join('');
    return xs.slice(0, -1).join(', ') + (sep || ' and ') + xs[xs.length - 1];
  }
  /* The group in one sentence, read from the panel as it stands, in the
     panel's own words (Team audit, 2026-10-03). */
  var lastChanges = 0;
  function sumText(acc, admin, scope, tools, sw) {
    if (admin) return 'This group can do everything, in every section.';
    var by = { manage: [], work: [], view: [] };
    SECTIONS.forEach(function (s) { var v = acc[s[0]] || 'none'; if (by[v]) by[v].push(s[1]); });
    var said = ['manage', 'work', 'view'].filter(function (lv) { return by[lv].length; }).map(function (lv) {
      return LEVEL_WORD[lv] + ' on ' + listWords(by[lv]);
    });
    var line = said.length ? 'This group has ' + listWords(said, ', and ') + '.' : 'This group has no access.';
    if (scope === 'own') line += ' Own clients only.';
    var swOn = GSW.filter(function (g) { return sw && sw[g[0]]; }).map(function (g) { return g[1]; });
    line += swOn.length ? ' ' + listWords(swOn) + (swOn.length === 1 ? ' is' : ' are') + ' on.' : ' Every switch is off.';
    if (acc[DASH] === 'none') line += ' The Dashboard Team tabs are off.';
    if (acc[ANL] === 'none') line += ' Analytics is off.';
    /* What differs is counted once, against the preset, by the Custom note
       (2026-10-20, TEAM-8); the sentence names no count of its own. */
    if (tools) line += ' ' + tools + (tools === 1 ? ' admin tool is' : ' admin tools are') + ' on.';
    return line;
  }
  /* Everything that follows a change: each section's line, what differs
     under it, the shape the panel matches, and the sentence at the top. */
  /* A stored group in the panel's sentence, for Add member. */
  function roleSumText(r) {
    var acc = accessOf(r), sw = {};
    GSW.forEach(function (g) { sw[g[0]] = Boolean(r.is_admin || r[g[0]]); });
    var tools = Object.keys(TOOL).filter(function (k) { return Boolean(offered(k, exceptionOf(acc, k))); }).length;
    var lv = {};
    SECTIONS.forEach(function (s) { lv[s[0]] = secLevel(s[0], acc[s[0]]); });
    if (acc[DASH] === 'none') lv[DASH] = 'none';
    if (acc[ANL] === 'none') lv[ANL] = 'none';
    return sumText(lv, Boolean(r.is_admin), r.client_scope === 'own' ? 'own' : 'all', tools, sw);
  }
  function paintPreview(access, admin, diffs) {
    var box = $('grPreview');
    if (!box) return;
    if (admin) { box.innerHTML = '<p class="permprev-off">Admin: Full control of every section.</p>'; return; }
    var off = [];
    var rows = SECTIONS.filter(function (s) { return DESC[s[0]] && modOn(s[0]); }).map(function (s) {
      var lv = access[s[0]] || 'none';
      if (lv === 'none') { off.push(s[1]); return ''; }
      var d = diffs[s[0]] || [];
      return '<div class="permprev-row"><span class="permprev-sec">' + esc(s[1]) + ' · ' + esc(LEVEL_WORD[lv] || '') + '</span>' +
        '<span class="permprev-desc">' + esc(DESC[s[0]][lv] || '') + '</span>' +
        (d.length ? '<span class="permprev-diff">' + esc(d.join(' · ')) + '</span>' : '') + '</div>';
    }).join('');
    box.innerHTML = (rows || '<p class="permprev-off">No section is open to this group.</p>') +
      (off.length && rows ? '<p class="permprev-off">Off: ' + esc(listWords(off)) + '.</p>' : '');
  }
  function paintPanel() {
    var access = readAccess(), diffs = {};
    var adm = adminBox();
    var admin = Boolean(adm && adm.checked), locked = Boolean(state.editing && state.editing.slug === 'admin');
    /* On shows nothing without a section at Full Access (2026-10-20, TEAM-7). */
    $('grDesc-' + DASH).textContent = admin ? 'Every level, as an admin.' : access[DASH] === 'none' ? DASH_DESC.none
      : SECTIONS.some(function (s) { return access[s[0]] === 'manage'; }) ? DASH_DESC.on : DASH_DESC.empty;
    $('grDash').disabled = locked || admin;
    $('grDesc-' + ANL).textContent = admin ? 'Every level, as an admin.' : ANL_DESC[access[ANL] === 'none' ? 'none' : 'on'];
    $('grAnl').disabled = locked || admin;
    SECTIONS.forEach(function (s) {
      var d = $('grDesc-' + s[0]);
      if (d) d.textContent = admin ? 'Every level, as an admin.' : (DESC[s[0]][access[s[0]] || 'none'] || '');
      /* The team's figures (the Dashboard's My Work tiles and charts)
         are a grant of their own (2026-10-03). */
      if (d && !admin && s[0] === 'ops' && (access.ops || 'none') !== 'none' && !access['ops.reports']) {
        d.textContent += ' Team figures on the Dashboard are off. Turn them on under Advanced.';
      }
      /* What its Advanced holds that differs: a part set apart from its
         section, an admin tool on, its line of the Activity record. */
      var diff = advItems(s[0]).filter(function (it) { return it.key in access; })
        .map(function (it) { return advName(it) + ': ' + (it.kind === 'tool' ? 'On' : valueWord(it.key, access[it.key])); });
      diffs[s[0]] = diff;
      var n = $('grFlags').querySelector('[data-n="' + s[0] + '"]');
      if (n) n.textContent = diff.length ? '(' + diff.length + ')' : '';
      /* Shut, a section names only what differs; open, its rows say it. */
      var line = $('grDiff-' + s[0]), parts = $('grParts-' + s[0]);
      if (line) {
        line.textContent = admin ? '' : diff.join(' · ');
        line.hidden = admin || !diff.length || Boolean(parts && !parts.hidden);
      }
    });
    var on = toolSwitches().filter(function (sw) { return sw.getAttribute('aria-checked') === 'true'; });
    /* An admin opens everything, so the levels under it decide nothing and
       are not offered for change while it is chosen. */
    levelPicks().forEach(function (sel) { sel.disabled = locked || admin; });
    partPicks().forEach(function (sel) {
      var k = sel.getAttribute('data-part'), sec = k.split('.')[0], lv = access[sec] || 'none';
      /* A client part inherited from Clients says nothing while Clients is
         Off, so it is greyed there; a granted part stands alone
         (N2, 2026-10-24). */
      sel.disabled = locked || admin || (sec === 'clients' && !isGranted(k) && lv === 'none') ||
        /* A granted part is an admin's to give (S2, 2026-10-24). */
        (isGranted(k) && !amAdmin());
      /* A tab never exceeds its section (the one rule, 2026-11-17; Leads
         and Past clients since N3), so no level above it is offered. */
      if (!isGranted(k)) {
        Array.prototype.forEach.call(sel.options, function (o) {
          var over = RANK[o.value] > RANK[lv];
          o.hidden = over; o.disabled = over;
        });
        if (RANK[sel.value] > RANK[lv]) sel.value = '';
      }
    });
    toolSwitches().forEach(function (sw) {
      sw.disabled = locked || admin || !amAdmin();
    });
    /* An admin holds every switch. */
    groupSwitches().forEach(function (sw) {
      if (admin) sw.setAttribute('aria-checked', 'true');
      sw.disabled = locked || admin;
    });
    $('grScope').disabled = locked || admin;
    $('grReports').disabled = locked || admin;
    var shape = shapeOf(access, admin, readScope());
    var n2 = shape.changes.length;
    $('grPreset').value = n2 ? 'custom' : shape.key;
    $('grPreset').disabled = locked;
    /* The changes themselves fold under the note, which the sentence above
       already reads back (TEAM-4, 2026-10-14). */
    $('grPresetNote').hidden = !n2;
    $('grPresetNote').textContent = n2 ? 'Custom: ' + n2 + (n2 === 1 ? ' change' : ' changes') + ' from ' + PRESET_WORD[shape.key] : '';
    lastChanges = n2;
    $('grSum').textContent = sumText(access, admin, readScope(), on.length, readSwitches());
    paintPreview(access, admin, diffs);
    paintPresetSum();
  }
  /* Each preset carries its summary (2026-11-26, the Groups review): the
     line under Start from reads the preset under the pointer or focus,
     else the one chosen; a Custom panel's note says the rest. */
  function presetSum(k) {
    if (k === 'admin') return 'Admin: Full control of every section.';
    var acc = PRESETS[k];
    if (!acc) return '';
    var by = { manage: [], work: [], view: [] };
    SECTIONS.forEach(function (s) { var v = acc[s[0]] || 'none'; if (by[v]) by[v].push(s[1]); });
    var said = ['manage', 'work', 'view'].filter(function (lv) { return by[lv].length; }).map(function (lv) {
      return LEVEL_WORD[lv] + ' on ' + (by[lv].length > 3 ? by[lv].length + ' sections' : listWords(by[lv]));
    });
    var sw = GSW_PRESET[k] || [];
    var swWord = sw.length === GSW.length ? 'Every switch on' : !sw.length ? 'Every switch off'
      : listWords(GSW.filter(function (g) { return sw.indexOf(g[0]) > -1; }).map(function (g) { return g[1]; })) + ' on';
    return PRESET_WORD[k] + ': ' + listWords(said, ', and ') + '. ' + swWord + '.';
  }
  var presetAt = '';
  function paintPresetSum() {
    var el = $('grPresetSum');
    if (!el) return;
    var k = presetAt || $('grPreset').value;
    el.textContent = k && k !== 'custom' ? presetSum(k) : '';
    el.hidden = !el.textContent;
  }
  (function () {
    var seg = $('grPreset').__seg;
    if (!seg) return;
    var at = function (e) {
      var b = e.target.closest && e.target.closest('[data-v]');
      presetAt = b && !b.disabled ? b.getAttribute('data-v') : '';
      paintPresetSum();
    };
    seg.addEventListener('mouseover', at);
    seg.addEventListener('focusin', at);
    seg.addEventListener('mouseleave', function () { presetAt = ''; paintPresetSum(); });
    seg.addEventListener('focusout', function () { presetAt = ''; paintPresetSum(); });
  }());
  function setTools(acc) {
    toolSwitches().forEach(function (sw) {
      var k = sw.getAttribute('data-tool');
      sw.setAttribute('aria-checked', offered(k, exceptionOf(acc, k)) ? 'true' : 'false');
    });
  }
  function applyPreset(k) {
    var adm = adminBox();
    if (adm) adm.checked = k === 'admin';
    $('grScope').value = 'all';
    setDash(true);
    setAnl(true);
    setSwitches(GSW_PRESET[k] || []);
    carried = {};
    if (k !== 'admin') {
      var acc = PRESETS[k];
      levelPicks().forEach(function (sel) { sel.value = acc[sel.getAttribute('data-sec')] || 'none'; });
      partPicks().forEach(function (sel) {
        var key = sel.getAttribute('data-part');
        sel.value = offered(key, exceptionOf(acc, key));
      });
      setTools(acc);
    }
    foldAll();
    paintPanel();
  }
  /* A Custom group asks before a preset replaces its changes (S7,
     2026-10-24): the select goes back until the answer. */
  $('grPreset').addEventListener('change', function () {
    var want = this.value;
    if (!want || want === 'custom') return;
    var n = lastChanges;
    if (!n || $('grPresetNote').hidden) { applyPreset(want); return; }
    paintPanel();
    window.ADspaceConfirm.ask({
      title: 'Start from ' + PRESET_WORD[want] + '?', tone: 'warn', go: 'Replace',
      body: n + (n === 1 ? ' change' : ' changes') + ' will be replaced.'
    }, function () { applyPreset(want); });
  });
  $('grFlags').addEventListener('change', paintPanel);

  /* Compare groups: every group side by side, read only, so which group
     opens what is checked at a glance before a colleague is placed in one. */
  function cmpCell(r, sec) {
    if (r.is_admin) return { word: LEVEL_WORD[secOf(sec)[2][secOf(sec)[2].length - 1]], n: 0 };
    var acc = accessOf(r), lv = secLevel(sec, acc[sec]);
    var n = ownParts(sec).filter(function (p) { return Boolean(offered(sec + '.' + p[0], exceptionOf(acc, sec + '.' + p[0]))); }).length +
      (sec === 'clients' && r.client_scope === 'own' ? 1 : 0);
    return { word: LEVEL_WORD[lv] || 'Off', n: n, off: lv === 'none' };
  }
  function paintCompare() {
    var roles = state.roles, box = $('grCmp');
    var cols = 'style="--cols:' + roles.length + '"';
    var cell = function (g, inner, cls) {
      return '<span class="permcmp-cell' + (cls ? ' ' + cls : '') + '" data-g="' + esc(g) + '">' + inner + '</span>';
    };
    var html = '<div class="permcmp-row permcmp-head" ' + cols + '><span class="permcmp-sec">Section</span>' +
      roles.map(function (r) { return cell(r.name, esc(r.name)); }).join('') + '</div>' +
      '<div class="permcmp-row" ' + cols + '><span class="permcmp-sec">Dashboard</span>' +
      roles.map(function (r) {
        var acc = accessOf(r), off = !r.is_admin && acc[DASH] === 'none';
        var none = !off && !r.is_admin && !SECTIONS.some(function (s) { return acc[s[0]] === 'manage'; });
        return cell(r.name, '<b>' + (off ? 'Off' : 'On') + '</b>' + (none ? '<small>This group has no section at Full control.</small>' : ''), off ? 'is-off' : '');
      }).join('') + '</div>';
    html += '<div class="permcmp-row" ' + cols + '><span class="permcmp-sec">Analytics</span>' +
      roles.map(function (r) {
        var off = !r.is_admin && accessOf(r)[ANL] === 'none';
        return cell(r.name, '<b>' + (off ? 'Off' : 'On') + '</b>', off ? 'is-off' : '');
      }).join('') + '</div>';
    CHUNKS.forEach(function (c) {
      html += '<div class="permcmp-chunk">' + esc(c[0]) + '</div>';
      c[1].forEach(function (sec) {
        html += '<div class="permcmp-row" ' + cols + modTag(sec) + '><span class="permcmp-sec">' + esc(secOf(sec)[1]) + '</span>' +
          roles.map(function (r) {
            var v = cmpCell(r, sec);
            return cell(r.name, '<b>' + esc(v.word) + '</b>' + (v.n ? '<small>' + v.n + ' customised</small>' : ''), v.off ? 'is-off' : '');
          }).join('') + '</div>';
      });
    });
    html += '<div class="permcmp-chunk">For the whole group</div>' +
      '<div class="permcmp-row" ' + cols + '><span class="permcmp-sec">Reports to</span>' +
      roles.map(function (r) {
        var to = (state.roles || []).filter(function (g) { return g.slug === r.reports_to; })[0];
        return cell(r.name, '<b>' + esc(to ? to.name : 'No one') + '</b>', to ? '' : 'is-off');
      }).join('') + '</div>' +
      '<div class="permcmp-row" ' + cols + '><span class="permcmp-sec">Clients they see</span>' +
      roles.map(function (r) { return cell(r.name, '<b>' + SCOPE_WORD[r.client_scope === 'own' ? 'own' : 'all'] + '</b>'); }).join('') + '</div>' +
      GSW.map(function (g) {
        return '<div class="permcmp-row" ' + cols + '><span class="permcmp-sec">' + esc(g[1]) + '</span>' +
          roles.map(function (r) { var on = r.is_admin || r[g[0]]; return cell(r.name, '<b>' + (on ? 'On' : 'Off') + '</b>', on ? '' : 'is-off'); }).join('') + '</div>';
      }).join('');
    html += '<div class="permcmp-chunk">Admin tools</div><div class="permcmp-row" ' + cols + '><span class="permcmp-sec">On</span>' +
      roles.map(function (r) {
        var acc = accessOf(r), total = Object.keys(TOOL).length;
        var n = r.is_admin ? total : Object.keys(TOOL).filter(function (k) { return Boolean(offered(k, exceptionOf(acc, k))); }).length;
        return cell(r.name, '<b>' + n + ' of ' + total + '</b>', n ? '' : 'is-off');
      }).join('') + '</div>';
    box.innerHTML = html;
  }
  if ($('groupCompare')) $('groupCompare').addEventListener('click', function () {
    shutMenus();
    paintCompare();
    window.ADspaceSheet.show($('groupCmpBox'), { opener: this });
  });
  $('grCmpClose').addEventListener('click', function () { window.ADspaceSheet.close(); });

  /* One sheet adds a group or edits one, the same sheet a colleague and a
     creator are edited in. */
  var groupOpener = null;
  function shutGroupBox() {
    window.ADspaceSheet.close();
    state.editing = null;
    groupOpener = null;
  }
  function openGroupBox(r, opener) {
    shutMenus();   // it was chosen from a ⋯, which does not repaint behind it
    state.editing = r || null;
    groupOpener = opener || null;
    $('grTitle').textContent = r ? 'Edit group' : 'New group';
    $('grSave').textContent = r ? 'Save' : 'Create';
    $('grName').value = r ? r.name : '';
    /* Only an admin makes a group admin (`team_roles_admin_guard`), so
       Start from offers Admin to an admin alone (S6, 2026-10-24). */
    var adOpt = $('grPreset').querySelector('option[value="admin"]');
    if (adOpt) adOpt.hidden = !amSuper();
    // A new group starts able to work the section everybody needs, and to
    // read nothing else: what it may destroy is always chosen deliberately.
    var acc = r ? accessOf(r) : null;
    setDash(!(acc && acc[DASH] === 'none'));
    setAnl(!(acc && acc[ANL] === 'none'));
    levelPicks().forEach(function (sel) {
      var k = sel.getAttribute('data-sec');
      sel.value = acc ? secLevel(k, acc[k]) : (k === 'clients' ? 'work' : 'none');
      if (!sel.value) sel.value = 'none';
      sel.disabled = Boolean(r && r.slug === 'admin');
    });
    /* Every fold opens shut: a section names what differs on its own line,
       so the panel reads in one screen and Advanced opens the rest.

       A part that says what its section already says is not an exception.
       The HR move wrote `register.hr` onto every group, `none` included, so
       a stored level equal to the one it would have inherited reads as Same
       as section and is not saved again. */
    partPicks().forEach(function (sel) {
      var k = sel.getAttribute('data-part');
      sel.value = offered(k, exceptionOf(acc, k));
      sel.disabled = Boolean(r && r.slug === 'admin');
    });
    setTools(acc);
    carried = {};
    Object.keys(UNDRAWN).forEach(function (k) {
      var v = exceptionOf(acc, k);
      if (v) carried[k] = v;
    });
    $('grScope').value = r && r.client_scope === 'own' ? 'own' : 'all';
    $('grScope').disabled = Boolean(r && r.slug === 'admin');
    setSwitches(r ? GSW.map(function (g) { return g[0]; }).filter(function (k) { return r.is_admin || r[k]; }) : []);
    fillReports(r);
    foldAll();
    flagBoxes().forEach(function (cb) {
      var k = cb.getAttribute('data-f');
      cb.checked = r ? Boolean(r[k]) : false;
      cb.disabled = Boolean(r && r.slug === 'admin');
    });
    paintPanel();
    msg('grMsg', '');
    window.ADspaceSheet.show($('groupAddBox'), {
      opener: groupOpener,
      onClose: function () { state.editing = null; groupOpener = null; }
    });
  }
  if ($('groupAdd')) $('groupAdd').addEventListener('click', function () { openGroupBox(null, this); });
  $('grCancel').addEventListener('click', shutGroupBox);
  $('grClose').addEventListener('click', shutGroupBox);
  $('grSave').addEventListener('click', function () {
    var name = ($('grName').value || '').trim();
    if (!name) { msg('grMsg', 'Enter a name.', 'err'); return; }
    var flags = {};
    flagBoxes().forEach(function (cb) { flags[cb.getAttribute('data-f')] = cb.checked; });
    // Only an exception is stored; Same as section is the absence of a key,
    // and so is a part set to exactly what its section already gives.
    var access = readAccess();
    /* The Activity record is not scoped, so a group seeing only its own
       clients holds none of it (the database's `team_roles_scope_guard`). */
    var admin = 'is_admin' in flags ? flags.is_admin : Boolean(state.editing && state.editing.is_admin);
    if (scopeClash(access, readScope(), admin)) { msg('grMsg', SCOPE_CLASH, 'err'); return; }
    if (state.editing) {
      var r = state.editing;
      var patch = {};
      if (name !== r.name) patch.name = name;
      Object.keys(flags).forEach(function (k) { if (Boolean(r[k]) !== flags[k]) patch[k] = flags[k]; });
      if (JSON.stringify(accessOf(r)) !== JSON.stringify(access)) patch.access = access;
      if ((r.client_scope || 'all') !== readScope()) patch.client_scope = readScope();
      var sw = readSwitches();
      Object.keys(sw).forEach(function (k) { if (Boolean(r[k]) !== sw[k]) patch[k] = sw[k]; });
      if ((r.reports_to || '') !== $('grReports').value) patch.reports_to = $('grReports').value || null;
      if (Object.keys(patch).length) saveGroup(r, patch, $('grSave')); else shutGroupBox();
      return;
    }
    var slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) { msg('grMsg', 'Use letters or numbers in the name.', 'err'); return; }
    if (state.roles.some(function (r) { return r.slug === slug; })) { msg('grMsg', 'That group already exists.', 'err'); return; }
    var row = { slug: slug, name: name, position: state.roles.length, access: access, client_scope: readScope(),
      reports_to: $('grReports').value || null };
    var sw0 = readSwitches();
    Object.keys(sw0).forEach(function (k) { row[k] = sw0[k]; });
    Object.keys(flags).forEach(function (k) { row[k] = flags[k]; });
    db.from('team_roles').insert(row).then(function (q) {
      if (q.error) { msg('grMsg', /scope-activity/.test(q.error.message || '') ? SCOPE_CLASH : teamSaid(q.error), 'err'); return; }
      log('team.group_added', name, '');
      shutGroupBox();
      msg('groupMsg', name + ' added.', 'ok');
      load();
    }).catch(function () { msg('grMsg', 'Not saved. Please try again.', 'err'); });
  });

  // ---- Add or edit a person -----------------------------------------------
  /* The form is a sheet over the list, the shape a creator is edited in: on
     a phone it comes up from the floor over the row somebody pressed, rather
     than unfolding a screen above it where pressing Edit looked like nothing
     had happened. The scrim does not throw typed changes away; the close
     mark, Cancel and Escape are the ways out. */
  var memberOpener = null;
  function shutMemberBox() {
    window.ADspaceSheet.close();
    memberOpener = null;
  }
  function amAdmin() { return Boolean(window.ADspaceAdmin && window.ADspaceAdmin.isAdmin && window.ADspaceAdmin.isAdmin()); }
  /* The super admin (the system account, 2026-11-14) alone makes or removes
     an admin; with none active, an admin does. */
  function amSuper() { var A = window.ADspaceAdmin; return amAdmin() && Boolean(!A || !A.isSuper || A.isSuper()); }
  /* The sheet adds a colleague, nothing else: a colleague is changed on
     their record's Overview, where each value is read (TEAM2-6,
     2026-10-24). */
  function openMemberBox(opener) {
    shutMenus();
    memberOpener = opener || null;
    $('tmTitle').textContent = 'Add member';
    $('tmSave').textContent = 'Add member';
    ['tmName', 'tmEmail', 'tmStaff', 'tmUntil', 'tmUntilTime', 'tmMobile', 'tmLeft'].forEach(function (id) { $(id).value = ''; });
    $('tmDesig').innerHTML = window.ADspaceAdmin.positionOptions(state.jobs && state.jobs.positions, null, '', 'Not set');
    $('tmStatus').value = 'active';
    $('tmLeft').max = todayMy();
    $('tmEmail').readOnly = false;
    fillDept('');
    $('tmUntilRow').hidden = false;
    $('tmUntil').min = todayMy();
    $('tmUntilTimeBox').hidden = true;
    $('tmMore').open = false;
    /* Send invitation email is asked, unticked, only where the colleague
       may invite (TEAM2-10, 2026-10-24). */
    $('tmInvite').checked = false;
    $('tmInviteLine').hidden = !may('team.invite', 'work');
    fillRolePick(); $('tmRole').value = 'account'; paintRoleSum();
    paintStatus();
    msg('tmMsg', '');
    window.ADspaceSheet.show($('teamAddBox'), {
      opener: memberOpener,
      onClose: function () { memberOpener = null; }
    });
  }
  $('teamAdd').addEventListener('click', function () { openMemberBox(this); });
  /* Former: the day they left in the place of the sign-in email, and
     nothing that signs in or invites (QR, 2026-12-08). */
  function paintStatus() {
    var former = $('tmStatus').value === 'former';
    if (window.ADspaceForm && window.ADspaceForm.segFit) window.ADspaceForm.segFit($('tmStatus'));
    $('tmEmailWrap').hidden = former;
    $('tmLeftWrap').hidden = !former;
    $('tmUntilRow').hidden = former;
    $('tmInviteLine').hidden = former || !may('team.invite', 'work');
    if (former && !$('tmLeft').value) $('tmLeft').value = todayMy();
    /* A former colleague is added to be named in an HR letter, which reads
       their position: More details opens on it, and it is asked for (QR,
       2026-12-09: the role was left behind the fold). */
    if (former) $('tmMore').open = true;
    $('tmDesig').setAttribute('aria-required', String(former));
  }
  $('tmStatus').addEventListener('change', paintStatus);
  ['input', 'change'].forEach(function (ev) {
    $('tmUntil').addEventListener(ev, function () {
      $('tmUntilTimeBox').hidden = !this.value;
      if (!this.value) $('tmUntilTime').value = '';
    });
  });

  /* The bar's ⋯: one last day for everybody's access but your own (the
     user, 2026-10-01: "set all to expire 31/12/2027 unless extended"). */
  (function () {
    var wrap = $('teamMoreWrap'), btn = $('teamMoreBtn'), menu = $('teamMore');
    if (!wrap || !btn || !menu) return;
    wrap.hidden = false;

    var shut = function () { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      var ac = menu.querySelector('[data-a="autocount"]');
      if (ac) ac.hidden = !(may('team.personnel', 'work') && window.ADspacePersonnel);
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(btn, menu);
    });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#teamMoreWrap')) shut(); });
    if (window.ADspaceMenu && window.ADspaceMenu.onScroll) window.ADspaceMenu.onScroll(shut);
    menu.addEventListener('click', function (e) {
      var it = e.target.closest('.kmenu-item');
      if (!it) return;
      shut();
      if (it.getAttribute('data-a') === 'autocount') {
        if (window.ADspacePersonnel) window.ADspacePersonnel.exportAC(btn);
        return;
      }
      /* The colleagues the function changes, as it chooses them: an admin's
         date is an admin's to set. Their own dates are named in the
         question and put back by Undo (2026-10-27, TEAM-3). */
      var hit = state.rows.filter(function (x) { return x.active && !x.system && !(me() && me().id === x.id) && !adminLocked(x); });
      var others = hit.length;
      var own = hit.filter(function (x) { return x.access_until; }).length;
      var was = hit.map(function (x) { return { id: x.id, access_until: x.access_until || null, access_until_time: x.access_until_time || null }; });
      window.ADspaceConfirm.ask({
        title: 'Set access expiry',
        /* Two plain sentences (TEAM-9, 2026-10-14). */
        body: 'Applies to ' + others + (others === 1 ? ' active colleague' : ' active colleagues') + ', not including you. Leave the date empty for no end.' +
          (own ? ' ' + own + (own === 1 ? ' of them has their own end date, which this replaces.' : ' of them have their own end date, which this replaces.') : ''),
        go: 'Set for all',
        fields: [{ name: 'day', label: 'Access until', type: 'date', min: todayMy(), required: false },
                 { name: 'time', label: 'Time', type: 'time', required: false }],
        /* A moment passed is refused in the question, what was typed kept
           (TEAM2-7, 2026-10-24). */
        check: function (v) { return pastSaid(v.day, v.time); }
      }, function (v) {
        var day = v.day || null, time = day ? (v.time || null) : null;
        db.rpc('team_set_expiry_at', { p_until: day, p_time: time }).then(function (r) {
          var d = r.data || {};
          if (r.error || d.error) { msg('teamMsg', r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : teamSaid(r.error)) : teamSaid(d.error === 'denied' ? 'You do not have permission to do this. Please ask an admin.' : d.error), 'err'); return; }
          var n = d.count == null ? others : d.count;
          load(function () {
            if (!n) { msg('teamMsg', 'Saved.', 'ok'); return; }
            undoHere('Access until set for ' + n + (n === 1 ? ' colleague.' : ' colleagues.'), function () {
              /* Each row put back over the row as read again, one line filed;
                 a row the write did not reach (none answered) is refused,
                 never counted as neither (review 2026-11-24). */
              var jobs = was.map(function (w) {
                var row = (state.rows || []).filter(function (x) { return x.id === w.id; })[0];
                if (!row || (row.access_until || null) === w.access_until && (row.access_until_time || null) === w.access_until_time) return Promise.resolve(0);
                return asRead(db.from('team_members').update({ access_until: w.access_until, access_until_time: w.access_until_time }).eq('id', w.id), row)
                  .select('id').then(function (q) { return q.error || !(q.data || []).length ? -1 : 1; });
              });
              Promise.all(jobs).then(function (got) {
                var back = got.filter(function (x) { return x > 0; }).length, refused = got.filter(function (x) { return x < 0; }).length;
                if (back) log('team.changed', 'Team', 'Access until restored for ' + back + (back === 1 ? ' colleague' : ' colleagues'));
                load(function () {
                  if (refused) msg('teamMsg', refused + (refused === 1 ? ' colleague was' : ' colleagues were') + ' not restored. The database refused the request.', 'err');
                });
              }).catch(function () { msg('teamMsg', 'Not undone. Please try again.', 'err'); });
            }, $('teamMsg'));
          });
        }).catch(function () { msg('teamMsg', 'Not saved. Please try again.', 'err'); });
      });
    });
  })();
  $('tmCancel').addEventListener('click', shutMemberBox);
  $('tmClose').addEventListener('click', shutMemberBox);
  $('tmSave').addEventListener('click', function () {
    var name = ($('tmName').value || '').trim();
    var email = ($('tmEmail').value || '').trim().toLowerCase();
    var role = $('tmRole').value;
    var staff = ($('tmStaff').value || '').trim().toUpperCase();
    var posId = $('tmDesig').value || null;
    var focusIn = function (id) { if (window.ADspaceForm && window.ADspaceForm.reveal) window.ADspaceForm.reveal($(id)); $(id).focus(); };
    var former = $('tmStatus').value === 'former';
    var left = former ? ($('tmLeft').value || '') : '';
    if (!name) { msg('tmMsg', 'Enter a name.', 'err'); $('tmName').focus(); return; }
    if (former && !left) { msg('tmMsg', 'Choose the leaving date.', 'err'); $('tmLeft').focus(); return; }
    if (former && left > todayMy()) { msg('tmMsg', 'Choose today or an earlier date.', 'err'); $('tmLeft').focus(); return; }
    if (former) email = '';
    else if (!ADspaceWords.emailOk(email)) { msg('tmMsg', 'Enter a valid email address.', 'err'); $('tmEmail').focus(); return; }
    if (!role) { msg('tmMsg', 'Choose a user group.', 'err'); $('tmRole').focus(); return; }
    /* The HR serial is built from it, so it is letters and digits only. */
    if (staff && !/^[A-Z0-9]{3,8}$/.test(staff)) { msg('tmMsg', 'Enter an Employee ID of 3 to 8 letters or digits.', 'err'); $('tmStaff').focus(); return; }
    var mobile = ($('tmMobile').value || '').trim();
    var mobDigits = mobile.replace(/\D/g, '').length;
    if (mobile && (mobDigits < 8 || mobDigits > 15)) { msg('tmMsg', 'Enter a mobile number of 8 to 15 digits.', 'err'); focusIn('tmMobile'); return; }
    var fields = { name: name, email: email || null, role: role, staff_code: staff || null, position_id: posId, designation: posId ? posName(posId) : null,
                   department_id: $('tmDept').value || null, mobile: mobile || null };
    var until = former ? null : ($('tmUntil').value || null);
    var untilTime = until ? ($('tmUntilTime').value || null) : null;
    if (until && !aheadMy(until, untilTime)) {
      msg('tmMsg', until < todayMy() ? 'Choose today or a later date.' : 'Choose a later time.', 'err');
      focusIn(until < todayMy() ? 'tmUntil' : 'tmUntilTime'); return;
    }
    fields.access_until = until;
    fields.access_until_time = untilTime;
    var invite = !former && may('team.invite', 'work') && $('tmInvite').checked;
    var btn = $('tmSave'); btn.disabled = true;
    db.from('team_members').insert(Object.assign(former ? { active: false, left_on: left } : { active: true }, fields)).select('id')
      .then(function (r) {
        btn.disabled = false;
        if (r.error) {
          sheetClash(r.error);
          return;
        }
        var id = r.data && r.data[0] && r.data[0].id;
        log('team.added', name, former ? 'Former · left ' + dayWord(left) + ' · ' + roleName(role) : email + ' · ' + roleName(role));
        if (window.ADspaceSheet.clean) window.ADspaceSheet.clean();
        shutMemberBox();
        /* The new colleague's record opens, where everything else is set
           (TEAM2-10), drawn once the read below holds them. */
        load(function () { said(); });
        if (id) openRec(id);
      }).catch(function () { btn.disabled = false; msg('tmMsg', 'Not saved. Please try again.', 'err'); });
    /* Said once the record is drawn, on its own line. */
    function said() {
        /* An invitation goes only when ticked, by a colleague holding Send
           invitation (TEAM-12, TEAM2-10). */
        if (!invite) { msg('teamMsg', name + ' added.', 'ok'); return; }
        // The row is theirs; now the login. The function holds the key the
        // browser must not, and emails them the sign-in link.
        msg('teamMsg', name + ' added. Sending invitation…', 'ok');
        API.invokeFn('invite-member', { email: email, name: name })
          .then(function (r) {
            var d = r.data || {};
            if (r.error) {
              var why = (d.error === 'not_admin') ? 'You do not have permission to send invitations. Please ask an admin.'
                : /not deployed/.test(r.why)
                  ? 'Invitations are not set up yet. Please contact an admin.'
                  : 'Invitation could not be sent: ' + r.why;
              msg('teamMsg', name + ' added. ' + why, 'warn');
              return;
            }
            log('team.invited', name, email);
            msg('teamMsg', d.sent === false
              ? name + ' added. Invitation not sent: ' + name + ' can already sign in.'
              : name + ' added. Invitation sent to ' + email + '.',
              'ok');
          }).catch(function () { msg('teamMsg', name + ' added. Invitation could not be sent. Please try again.', 'warn'); });
    }
  });

  function reinvite(m) {
    // The ⋯ it was chosen from would otherwise sit open over the answer.
    shutMenus();
    if (!m.email) { msg('teamMsg', m.name + ' has no sign-in email. ' + (amAdmin() ? 'Add one on their Overview first.' : 'Ask an admin to add one.'), 'err'); return; }
    window.ADspaceConfirm.ask({
      title: 'Send invitation?',
      body: 'An email with a sign-in link will be sent to ' + m.email + '. '
          + 'Once sent, it cannot be withdrawn.',
      go: 'Send'
    }, function () {
      msg('teamMsg', 'Sending an invitation to ' + m.email + '…', 'ok');
      API.invokeFn('invite-member', { email: m.email, name: m.name })
        .then(function (r) {
          var d = r.data || {};
          if (r.error) { msg('teamMsg', 'Invitation could not be sent: ' + r.why, 'err'); return; }
          log('team.invited', m.name, m.email);
          msg('teamMsg', d.sent === false ? 'Invitation not sent: ' + m.name + ' can already sign in.'
                                   : 'Invitation sent to ' + m.email + '.', 'ok');
        }).catch(function () { msg('teamMsg', 'Invitation could not be sent. Please try again.', 'err'); });
    });
  }


  // ---- A colleague's record (2026-10-18) ------------------------------------
  /* The user, 2026-10-18: a colleague holds as many functions as a client,
     so they are a record of their own as a client is (`member=`): the head
     (the mark, the name, Employee ID and group, the state, the row's own ⋯),
     then a pane at a time (`mtab=`, Profile left out): Profile, Work,
     Documents, Health, each drawn only where its section is readable. The list stays the way in; Back returns to it. */
  var rec = { id: null, pane: 'overview', seq: 0 };
  var BACK = window.ADspaceIcons.glyph('back');  /* the one way back every record draws (`.backlink`) */
  /* One Profile (QR, 2026-12-09): docs/rules/team.md. */
  var PANES = [['overview', 'Profile'], ['work', 'Work'], ['documents', 'Documents'], ['health', 'Health']];
  var REC_PARTS = ['personnel', 'onboarding'];
  function partOk(k) {
    /* The employee record (2026-11-16): the granted part alone. */
    if (k === 'personnel') return may('team.personnel', 'work') && Boolean(window.ADspacePersonnel);
    /* Onboarding (2026-11-17, release H2 step E1): Personnel, or Hiring at
       Manage (2026-12-07). */
    if (k === 'onboarding') return (may('team.personnel', 'work') || may('team.hiring', 'manage')) && Boolean(window.ADspaceOnboard);
    return false;
  }
  /* A pane from the address: a part's old tab opens Profile at that part. */
  function paneFrom(t) {
    rec.part = REC_PARTS.indexOf(t) > -1 ? t : null;
    return PANES.some(function (x) { return x[0] === t; }) ? t : 'overview';
  }
  function paneOk(k) {
    if (k === 'work') return may('team', 'manage');
    if (k === 'documents') return may('register.hr', 'view');
    if (k === 'health') return Boolean(window.ADspaceAdmin && window.ADspaceAdmin.isAdmin && window.ADspaceAdmin.isAdmin()) && modOn('health');
    return true;
  }
  (function () {
    var q = new URLSearchParams(location.search);
    rec.id = q.get('member') || null;
    var t = q.get('mtab');
    if (t) rec.pane = paneFrom(t);
  })();
  function recUrl() {
    var o = {};
    if (rec.id) { o.member = rec.id; if (rec.pane !== 'overview') o.mtab = rec.pane; }
    return o;
  }
  function pushUrl() { if (bridge.pushUrl) bridge.pushUrl(); else if (bridge.setUrl) bridge.setUrl(); }
  function openRec(id, pane) {
    /* What the list said stays with the list (2026-10-27, TEAM-8). */
    var lm = $('teamMsg');
    if (lm && lm.className.indexOf('err') < 0) { lm.textContent = ''; lm.className = 'msg'; }
    rec.id = id; rec.pane = paneFrom(pane || 'overview'); rec.work = null;
    pushUrl();
    paintRec();
    window.ADspaceChrome.scrollTo(0);
  }
  function closeRec() {
    rec.id = null; rec.pane = 'overview'; rec.work = null;
    pushUrl();
    paintRec();
  }
  function stateChip(m) {
    if (!m.active) return '<span class="chip-state is-off">' + stateWord(m) + '</span>';
    return '<span class="chip-state is-ok">Active</span>';
  }
  function fact(label, value) {
    return '<div><dt>' + esc(label) + '</dt><dd' + (value ? '' : ' class="is-empty"') + '>' + (value ? esc(value) : 'Not set') + '</dd></div>';
  }
  function hoursWord(min) { return min == null ? '' : (Math.round(min / 6) / 10) + ' hours a week'; }
  function paintRec() {
    var box = $('teamRec'), sec = $('sectionTeam');
    if (!box) return;
    if (rec.id && state.failed) {
      if (sec) sec.classList.add('is-member');
      box.hidden = false;
      UI().failLine(box, 'This colleague', '', function () { load(); });
      return;
    }
    var m = rec.id && (state.rows || []).filter(function (x) { return x.id === rec.id; })[0];
    var showing = Boolean(rec.id) && (Boolean(m) || state.loading);
    if (sec) sec.classList.toggle('is-member', showing);
    box.hidden = !showing;
    if (!showing) {
      box.innerHTML = '';
      if (rec.id && !state.loading) { rec.id = null; if (bridge.setUrl) bridge.setUrl(); msg('teamMsg', 'That colleague is no longer on the team.', 'warn'); }
      return;
    }
    if (!m) { box.innerHTML = '<div class="softpanel"><div class="skel"><div class="skel-row"></div><div class="skel-row"></div></div></div>'; return; }
    if (!paneOk(rec.pane)) rec.pane = 'overview';
    var panes = PANES.filter(function (x) { return paneOk(x[0]); });
    var menu = memberMenu(m);
    /* The Employee ID and the post alone: the group and department are
       Overview's facts, said once (TEAM-1, 2026-10-22). */
    var meta = [m.staff_code, m.designation].filter(Boolean).join(' · ');
    var self = me() && me().id === m.id;
    box.innerHTML =
      '<button class="backlink" type="button" data-r="back">' + BACK + 'Back</button>' +
      /* No disc: a colleague holds no picture to fill one (the user,
         2026-11-04). */
      '<section class="panel rec-head mrec-head"><div class="rec-id is-nomark">' +
        '<div class="rec-who"><div class="rec-name"><h2>' + esc(m.name || '') + '</h2>' +
          (self ? ' <span class="tone">You</span>' : '') + (m.system ? ' <span class="tone">Super admin</span>' : '') + '</div>' +
          '<p class="rec-id-meta">' + esc(meta) + '</p></div>' +
        '<div class="rec-ctl">' + stateChip(m) + (menu ? menuBtn(menu) : '') + '</div>' +
      '</div></section>' +
      /* The record's grid, as a client's: the pane and its rail on 1.618 : 1,
         the rail's blocks leading the tabs below 1100 (TEAM2-9, 2026-10-24). */
      '<div class="rec mrec-body">' +
      (panes.length > 1 ? '<nav class="rectabs mrec-tabs" role="tablist" aria-label="Colleague">' + panes.map(function (x) {
        var on = x[0] === rec.pane;
        return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-pane="' + x[0] + '">' + esc(x[1]) + '</button>';
      }).join('') + '</nav>' : '') +
      '<div class="rec-panes"><div class="msg" id="mrecMsg"></div>' +
      '<div class="mrec-pane rec-pane" id="mrecPane" data-narrow="640"></div></div>' +
      '<aside class="rec-rail" id="mrecRail" aria-label="Colleague facts"></aside></div>';
    if (rec.said && rec.said.id === m.id) {
      var said = rec.said;
      msg('mrecMsg', said.text, said.kind);
      if (said.work && rec.pane !== 'work' && may('team', 'manage')) {
        var wb = document.createElement('button');
        wb.type = 'button'; wb.className = 'btn btn-sm msg-act'; wb.textContent = 'Open Work';
        wb.addEventListener('click', function () { openRec(said.work, 'work'); });
        $('mrecMsg').appendChild(document.createTextNode(' '));
        $('mrecMsg').appendChild(wb);
      }
      rec.said = null;
    }
    var head = box.querySelector('.rec-ctl');
    wireActs(head, m);
    box.querySelector('[data-r="back"]').addEventListener('click', closeRec);
    Array.prototype.forEach.call(box.querySelectorAll('.mrec-tabs .tab'), function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-pane') === rec.pane) return;
        rec.pane = b.getAttribute('data-pane');
        pushUrl();
        paintRec();
      });
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) {
      var strip = box.querySelector('.mrec-tabs');
      if (strip) window.ADspaceForm.thumb(strip);
    }
    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
    paintPane(m);
    paintRail(m);
  }
  function paintPane(m) {
    var host = $('mrecPane'), seq = ++rec.seq;
    var live = function () { return seq === rec.seq && $('mrecPane') === host; };
    if (rec.pane === 'work') return paneWork(m, host, live);
    if (rec.pane === 'documents') return paneDocs(m, host, live);
    if (rec.pane === 'health') return paneHealth(m, host, live);
    paneProfile(m, host, live);
  }
  /* Each part its own card, read and refused alone; `shown` is said once. */
  function paneProfile(m, host, live) {
    var parts = REC_PARTS.filter(partOk);
    host.innerHTML = '<div class="mrec-profile"><div id="mrecOv"></div>' +
      parts.map(function (k) { return '<div class="mrec-part" id="mrecPart-' + k + '" data-part="' + k + '"></div>'; }).join('') + '</div>';
    paneOverview(m, $('mrecOv'));
    var sub = function (k) {
      var el = $('mrecPart-' + k);
      return { el: el, live: function () { return live() && $('mrecPart-' + k) === el; } };
    };
    if (parts.indexOf('personnel') > -1) {
      var p = sub('personnel');
      window.ADspacePersonnel.paneTeam(m, p.el, p.live, state.rows || [], { email: m.email, mobile: m.mobile, reportsTo: true });
    }
    if (parts.indexOf('onboarding') > -1) {
      var o = sub('onboarding');
      window.ADspaceOnboard.paneTeam(m, o.el, o.live);
    }
    /* Opened at a part (its old tab's address, a notice): that part first. */
    var at = rec.part && $('mrecPart-' + rec.part);
    rec.part = null;
    if (at && at.scrollIntoView) setTimeout(function () { if (at.isConnected) at.scrollIntoView({ block: 'start' }); }, 0);
  }
  function group(title, inner, act) {
    return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">' + esc(title) + '</h4>' + (act || '') + '</div>' + inner + '</section>';
  }
  /* Overview is changed where it is read (the user, 2026-10-18: "why you
     wouldnt just let it edit on each fields"): a word or a date is its pen
     (ADspaceAsk.rename), a choice a select drawn as the value; each saved on
     its own through `patchMember`, filed from and to, put back on a
     refusal. Nobody changes their own access date (`own-expiry`). */
  var PEN_SVG = window.ADspaceIcons.glyph('pen');
  var MEMBER_LOG = [
    ['name', 'Name'], ['email', 'Email'], ['role', 'Role', function (v) { return roleName(v); }], ['staff_code', 'Employee ID'],
    ['designation', 'Position'], ['department_id', 'Department', deptName],
    ['capacity_minutes_week', 'Weekly capacity', function (v) { return Math.round(Number(v) / 60) + 'h'; }],
    ['access_until', 'Access until', dayWord], ['access_until_time', 'Access time', timeWord],
    ['mobile', 'Mobile'], ['card_mobile', 'Mobile on card', function (v) { return off(v) ? 'Hide' : 'Show'; }],
    ['card_on', 'Namecard', function (v) { return off(v) ? 'Off' : 'On'; }],
    ['card_slug', 'Short link']];
  function patchMember(m, fields, back, after) {
    var write = function () {
      asRead(db.from('team_members').update(fields).eq('id', m.id), m).select('id, updated_at').then(function (r) {
        if (!r.error && !(r.data || []).length) {
          noRow('team_members', 'id', m, function (t) {
            back(false);
            if (t === STALE) load(function () { msg('mrecMsg', t, 'err'); }); else msg('mrecMsg', t, 'err');
          });
          return;
        }
        if (r.error) {
          msg('mrecMsg', clashSaid(r.error), 'err');
          back(false); return;
        }
        var filed = fields.card_slug === null ? Object.assign({}, fields, { card_slug: m.card_slug }) : fields;
        var moved = window.ADspaceRecords.changes(m, filed, MEMBER_LOG);
        var name = fields.name || m.name;
        /* A rename is carried onto every client and campaign naming them by
           the database (`team_members_rename_owner`, TEAM2-3). */
        if (moved) log('team.edited', name, moved);
        back(true);
        /* Said after the repaint, which empties the line (2026-10-20, TEAM-3). */
        var done = function () {
          var fresh = (state.rows || []).filter(function (x) { return x.id === m.id; })[0] || m;
          if (after) after(fresh); else msg('mrecMsg', 'Saved.', 'ok');
        };
        /* The record repaints from the row as written; only what a trigger
           makes of it (a short link made again, a group's access, access
           brought back by its date) is read again (TEAM2-13). */
        if ('card_slug' in fields || 'role' in fields || 'access_until' in fields || 'access_until_time' in fields) { load(done); return; }
        var row = (state.rows || []).filter(function (x) { return x.id === m.id; })[0];
        if (row) Object.assign(row, fields, { updated_at: (r.data[0] && r.data[0].updated_at) || row.updated_at });
        paintMembers();
        paintRec();
        done();
      }).catch(function () { msg('mrecMsg', 'Not saved. Please try again.', 'err'); back(false); });
    };
    if (fields.email != null && fields.email !== String(m.email || '').toLowerCase()) {
      /* The value goes back until the question is answered: Cancel leaves it. */
      back(false);
      window.ADspaceConfirm.ask({
        title: 'Change sign-in email?',
        body: m.name + ' signs in with ' + fields.email + ' from now on. Until they are invited at the new address, '
            + 'their account stays on the old one.',
        go: 'Change email', tone: 'warn'
      }, function () { back = function () {}; write(); });
      return;
    }
    write();
  }
  /* A name, email or Employee ID another colleague holds is refused in the
     open field, what was typed kept, in clashSaid's words (2026-10-27,
     TEAM-2). A removed colleague's values are free. */
  function taken(k, v, m) {
    if (!v || ['name', 'email', 'staff_code'].indexOf(k) < 0) return null;
    var low = String(v).toLowerCase();
    var hit = (state.rows || []).some(function (x) {
      return x.id !== m.id && !x.removed_at && String(x[k] == null ? '' : x[k]).toLowerCase() === low;
    });
    if (!hit) return null;
    return k === 'staff_code' ? 'That Employee ID is already on the list.' : k === 'email' ? 'That email is already on the list.' : 'That name is already on the list.';
  }
  /* What a typed value must be, in the sheet's own words; null when fine. */
  function badValue(k, v) {
    if (k === 'name' && !v) return 'Enter a name.';
    if (k === 'left_on' && (!v || v > todayMy())) return !v ? 'Choose the leaving date.' : 'Choose today or an earlier date.';
    if (k === 'email' && !ADspaceWords.emailOk(v)) return 'Enter a valid email address.';
    if (k === 'staff_code' && v && !/^[A-Z0-9]{3,8}$/.test(v)) return 'Enter an Employee ID of 3 to 8 letters or digits.';
    if (k === 'capacity_minutes_week' && v !== '' && !(parseFloat(v) >= 0 && parseFloat(v) <= 80)) return 'Enter a weekly capacity from 0 to 80 hours.';
    if (k === 'mobile' && v) { var n = v.replace(/\D/g, '').length; if (n < 8 || n > 15) return 'Enter a mobile number of 8 to 15 digits.'; }
    if (k === 'card_slug' && v && !/^[a-z0-9][a-z0-9._-]{2,79}$/.test(v)) return 'Use at least three characters: lowercase letters, digits, dots, dashes or underscores.';
    if (k === 'access_until' && v && v < todayMy()) return 'Choose today or a later date.';
    return null;
  }
  /* A colleague's Position: Settings › People › Positions (2026-12-08),
     chosen by its id; words no position holds stay as they were typed, the
     select's first option, until a position is chosen. Read as words where
     the list could not be read. */
  function posName(id) {
    var p = ((state.jobs && state.jobs.positions) || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.name : '';
  }
  function positionPick(m, pick) {
    if (!state.jobs) return fact('Position', m.designation || '');
    var on = state.jobs.positions.filter(function (x) { return x.active || x.id === m.position_id; });
    var first = m.position_id ? [] : [['', m.designation || 'Not set']];
    return pick('position_id', 'Position', first.concat(on.map(function (x) { return [x.id, x.name]; })), m.position_id || '', m.designation);
  }
  function paneOverview(m, host) {
    var self = me() && me().id === m.id;
    var edit = may('team', 'manage') && !(m.system && !self) && !m.removed_at;
    var link = m.card_slug && window.ADSPACE_CONFIG && window.ADSPACE_CONFIG.linkHost ? window.ADSPACE_CONFIG.linkHost.replace(/^https?:\/\//, '') + '/' + m.card_slug : (m.card_slug || '');
    /* A word: the value, its pen at the facts' right edge. */
    var word = function (k, label, shown, can) {
      var on = edit && can !== false;
      return '<div><dt>' + esc(label) + '</dt><dd class="mfield' + (shown ? '' : ' is-empty') + '"><span class="mval" data-k="' + k + '">' +
        esc(shown || 'Not set') + '</span>' +
        (on ? '<button class="tl-pen" type="button" data-pen="' + k + '" aria-label="Edit ' + esc(label.toLowerCase()) + '">' + PEN_SVG + '</button>' : '') + '</dd></div>';
    };
    /* A choice: a select drawn as the value. */
    var pick = function (k, label, opts, value, shown) {
      if (!edit) return fact(label, shown);
      return '<div><dt>' + esc(label) + '</dt><dd class="mfield"><select class="select select-sm tdetail" data-sel="' + k + '" aria-label="' + esc(label) + '">' +
        opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(value == null ? '' : value) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
        '</select></dd></div>';
    };
    var ended = !m.active && m.expired_at && m.access_until;
    host.innerHTML = '<div class="panel mrec-card mrec-ov"><div class="readgroups">' +
      abroadGroup(m) +
      group('Sign-in and access', '<dl class="ovfacts">' +
        word('name', 'Name', m.name) + word('email', 'Sign-in email', m.email, amAdmin()) +
        /* Access that ended reads so, its pen the way to bring it back
           (TEAM2-8, 2026-10-24). */
        word('access_until', 'Access until', ended ? 'Ended ' + untilWord(m.access_until, m.access_until_time)
          : m.access_until ? untilWord(m.access_until, m.access_until_time) : 'No end', !self && !adminLocked(m)) + '</dl>') +
      accessGroup(m, edit) +
      group('Employment', '<dl class="ovfacts">' +
        word('staff_code', 'Employee ID', m.staff_code) +
        /* A former colleague's leaving day, moved through the function
           that set it (FORMER COLLEAGUES, 2026-12-08). */
        (isFormer(m) && m.left_on ? word('left_on', 'Leaving date', dayWord(m.left_on), !self && may('team', 'manage') && !m.system) : '') +
        pick('department_id', 'Department', [['', 'Not set']].concat(deptChoices(m.department_id)), m.department_id || '', deptName(m.department_id)) +
        positionPick(m, pick) +
        word('capacity_minutes_week', 'Weekly capacity', hoursWord(m.capacity_minutes_week)) + '</dl>') +
      group('Namecard', '<dl class="ovfacts">' +
        word('mobile', 'Mobile', window.ADspaceAPI.phoneWord(m.mobile)) +
        pick('card_mobile', 'Mobile on card', [['show', 'Show'], ['hide', 'Hide']], m.card_mobile === false ? 'hide' : 'show', m.card_mobile === false ? 'Hide' : 'Show') +
        word('card_slug', 'Short link', link) +
        pick('card_on', 'Card', [['on', 'On'], ['off', 'Off']], m.card_on === false ? 'off' : 'on', m.card_on === false ? 'Off' : 'On') + '</dl>') +
      /* Reviews sit behind Performance's own lock, so Overview opens them
         there, the list searched for this colleague (#1776 item 14: a tab
         of one sentence and this button until 7 Dec). */
      (may('team.performance', 'view') && !m.system ? group('Performance reviews', '',
        '<button class="btn btn-sm" type="button" data-r="perf">Open reviews</button>') : '') +
      '</div></div>';
    var perf = host.querySelector('[data-r="perf"]');
    if (perf) perf.addEventListener('click', function () {
      if (window.ADspacePerf && window.ADspacePerf.openFor) window.ADspacePerf.openFor(m.name || '');
    });
    wireAbroad(m, host);
    wireAccess(m, host);
    Array.prototype.forEach.call(host.querySelectorAll('[data-pen]'), function (pen) {
      var k = pen.getAttribute('data-pen'), val = host.querySelector('.mval[data-k="' + k + '"]');
      var norm = function (v) {
        v = String(v == null ? '' : v).trim();
        if (k === 'staff_code') v = v.toUpperCase();
        if (k === 'email' || k === 'card_slug') v = v.toLowerCase();
        if (k === 'card_slug') v = v.replace(/^https?:\/\/[^/]*\//, '').replace(/^\/+|\/+$/g, '');
        return v;
      };
      pen.addEventListener('click', function () {
        var raw = k === 'capacity_minutes_week' ? (m[k] == null ? '' : String(Math.round(m[k] / 6) / 10))
          : k === 'access_until' || k === 'left_on' ? (m[k] || '') : String(m[k] == null ? '' : m[k]);
        val.textContent = raw;
        window.ADspaceAsk.rename(val, pen, {
          value: raw, type: k === 'access_until' || k === 'left_on' ? 'date' : k === 'capacity_minutes_week' ? 'number' : 'text',
          code: k === 'staff_code', label: pen.getAttribute('aria-label').replace(/^Edit /, ''),
          allowEmpty: ['name', 'email', 'left_on'].indexOf(k) < 0,
          /* A value refused keeps its field open, the refusal under it
             (2026-10-20, TEAM-4). */
          check: function (v) { return badValue(k, norm(v)) || taken(k, norm(v), m) || ''; },
          save: function (v) {
            v = norm(v);
            if (k === 'left_on') {
              if (v === (m.left_on || '')) { paneOverview(m, host); return; }
              formerCall('team_member_set_former', { p_member: m.id, p_left: v }, function () { load(function () { msg('mrecMsg', 'Saved.', 'ok'); }); });
              return;
            }
            var f = {};
            if (k === 'capacity_minutes_week') f[k] = v === '' ? null : Math.round(parseFloat(v) * 60);
            /* A new day for access that ended runs to its end: the old
               time may already have passed today. */
            else if (k === 'access_until') { f.access_until = v || null; if (!v || ended) f.access_until_time = null; }
            else f[k] = v || null;
            if (String(f[k] == null ? '' : f[k]) === String(m[k] == null ? '' : m[k])) { paneOverview(m, host); return; }
            patchMember(m, f, function (ok) { if (!ok) paneOverview(m, host); });
          }
        });
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('select[data-sel]'), function (sel) {
      var was = sel.value;
      sel.addEventListener('change', function () {
        var k = sel.getAttribute('data-sel'), f = {};
        /* A new group carries its access, so it is asked first, the select
           back until the answer, and the way back drawn where it happened
           (TEAM2-1, 2026-10-24). */
        if (k === 'role') {
          var to = sel.value, from = was;
          sel.value = was;
          window.ADspaceConfirm.ask({
            title: 'Change user group?', go: 'Change group',
            body: m.name + ' moves from ' + roleName(from) + ' to ' + roleName(to) + ' and takes that group\'s access.'
          }, function () {
            patchMember(m, { role: to }, function (ok) { if (ok) was = to; }, function (fresh) {
              undoHere(m.name + ' moved to ' + roleName(to) + '.', function () {
                patchMember(fresh, { role: from }, function () {});
              }, $('mrecMsg'));
            });
          });
          return;
        }
        /* A position of the list, its name the words beside it. */
        if (k === 'position_id') {
          if (!sel.value) { sel.value = was; return; }
          f = { position_id: sel.value, designation: posName(sel.value) };
        } else if (k === 'card_mobile') f[k] = sel.value !== 'hide';
        else if (k === 'card_on') f[k] = sel.value !== 'off';
        else f[k] = sel.value || null;
        patchMember(m, f, function (ok) { if (!ok) sel.value = was; else was = sel.value; });
      });
    });
  }
  /* What the colleague holds now, kind by kind, with Hand over (Team Full
     Access): the same reads and the same sheet Set inactive and Delete use. */
  /* Their work as the work itself (the user, 2026-10-18: "the tasks just
     shown its total number"): each open task they own, each client they are
     person in charge of and each open campaign they run, a row a record
     opening it, the latest due first and an overdue one in red. What is not
     a record of its own here (months, meetings, repeats, reviews, extension
     requests, templates) is counted in one line under them. Hand over sits
     at the head. */
  function openTasksOf(m, then) {
    if (!may('ops', 'view')) { then(null); return; }
    db.from('ops_task_assignees').select('task_id').eq('team_member_id', m.id).eq('responsibility', 'owner').is('ended_at', null)
      .then(function (r) {
        if (r.error) { then(null, r.error); return; }
        var ids = (r.data || []).map(function (x) { return x.task_id; });
        if (!ids.length) { then([]); return; }
        return db.from('ops_tasks').select('id, task_no, code, title, content_desc, current_final_due_at, client_id, clients(name)')
          .in('id', ids).is('completed_at', null).is('cancelled_at', null).is('archived_at', null)
          .then(function (t) { if (t.error) then(null, t.error); else then(t.data || []); });
      }).catch(function (e) { then(null, e); });
  }
  var STAGE_WORD = window.ADspaceWords.en.stage, CAMP_WORD = window.ADspaceWords.en.campState;
  var CHEV = window.ADspaceIcons.glyph('chevron', 'crm-c-go');
  function workRow(i, name, meta, end, late) {
    return '<button class="mrec-row" type="button" data-w="' + i + '"><span class="mrec-row-who"><b>' + esc(name) + '</b>' +
      (meta ? '<small>' + esc(meta) + '</small>' : '') + '</span>' +
      '<span class="mrec-row-end' + (late ? ' is-late' : '') + '">' + esc(end || '') + '</span>' + CHEV + '</button>';
  }
  /* As search opens a record: the address written first, then the section. */
  function goTo(url, section) {
    history.replaceState(null, '', url);
    if (bridge.show) bridge.show(section);
  }
  /* What a colleague holds, read once a visit to their record and shared by
     the rail and the Work pane (TEAM2-9): `team_work_held` and their open
     tasks, read again after a hand-over. */
  function workOf(m, then) {
    var w = rec.work;
    if (w && w.id === m.id) { if (w.done) then(w); else w.wait.push(then); return; }
    w = rec.work = { id: m.id, done: false, wait: [then] };
    heldBy(m, function (own, held, failed) {
      var finish = function (tasks, err) {
        w.own = own; w.held = held; w.failed = failed; w.tasks = tasks; w.err = err; w.done = true;
        var q = w.wait; w.wait = [];
        q.forEach(function (f) { f(w); });
      };
      if (failed) { finish(null, null); return; }
      openTasksOf(m, finish);
    });
  }
  function paneWork(m, host, live) {
    UI().skeleton(host, 3);
    workOf(m, function (w) {
      var own = w.own, held = w.held, failed = w.failed;
      if (!live()) return;
      if (failed) {
        host.innerHTML = '<div class="panel mrec-card"><div class="readgroups"><section class="readgroup" id="mrecWorkFail"></section></div></div>';
        UI().failLine($('mrecWorkFail'), 'Their work', '', function () { rec.work = null; paneWork(m, host, live); });
        return;
      }
      (function (tasks, err) {
        var today = window.ADspaceClock.today();
        var opens = [], html = '';
        var self = me() && me().id === m.id;
        var anyHeld = own.clients.length || own.campaigns.length || HELD_KINDS.some(function (k) { return Number(held[k[0]] || 0) > 0; });
        /* Hand over work is the pane's own act, in its head over everything
           they hold (TEAM2-12, 2026-10-24). */
        var handAct = anyHeld && !self && !m.system && may('team', 'manage') ? '<button class="btn btn-sm" type="button" data-r="hand">Hand over work</button>' : '';
        var act = '';
        /* A long list shows its first rows and the rest behind Show all
           (the user, 2026-10-18: "imaging u need to fit in 100+ tasks"). */
        var FIRST = 10;
        var section = function (title, rows, act2, lead) {
          var more = rows.length > FIRST + 2;
          return group(title, (lead || '') + '<div class="mrec-rows">' + (more ? rows.slice(0, FIRST) : rows).join('') +
            (more ? '<div class="mrec-rest" hidden>' + rows.slice(FIRST).join('') + '</div>' : '') + '</div>' +
            (more ? '<button class="btn btn-sm mrec-all" type="button" data-all>Show all ' + rows.length + '</button>' : ''), act2);
        };
        if (tasks === null && err) {
          html += group('Open tasks', '<p class="msg err">Their tasks could not be loaded. Refresh the page.</p>', act); act = '';
        } else if (tasks && tasks.length) {
          var day = function (t) { return t.current_final_due_at ? window.ADspaceClock.day(t.current_final_due_at) : ''; };
          tasks.sort(function (x, y) {
            var a = day(x) || '9999', b2 = day(y) || '9999';
            return a < b2 ? -1 : a > b2 ? 1 : (x.task_no || 0) - (y.task_no || 0);
          });
          var wk = window.ADspaceClock.addDays(today, 7);
          var cnt = { late: 0, week: 0, later: 0, none: 0 };
          tasks.forEach(function (t) { var d = day(t); cnt[!d ? 'none' : d < today ? 'late' : d <= wk ? 'week' : 'later']++; });
          var lead = '<p class="mrec-sum">' + [cnt.late ? '<span class="is-late">' + cnt.late + ' overdue</span>' : '',
            cnt.week ? cnt.week + ' due within 7 days' : '', cnt.later ? cnt.later + ' later' : '', cnt.none ? cnt.none + ' with no due date' : '']
            .filter(Boolean).join(' · ') + '</p>';
          html += section('Open tasks · ' + tasks.length, tasks.map(function (t) {
            opens.push(function () { goTo('/admin/?s=work&open=' + encodeURIComponent(t.id), 'work'); });
            var d = day(t), late = d && d < today;
            var meta = [(t.clients && t.clients.name) || (t.client_id ? '' : 'Internal'), t.code || '', t.task_no ? '#WT' + String(t.task_no).padStart(5, '0') : '']
              .filter(Boolean).join(' · ');
            return workRow(opens.length - 1, t.content_desc || t.title || 'Untitled task', meta,
              d ? (late ? 'Overdue · ' : '') + window.ADspaceClock.date(d) : 'No due date', late);
          }), act, lead);
          act = '';
        }
        if (own.clients.length) {
          html += section('Clients they are person in charge of · ' + own.clients.length, own.clients.slice().sort(function (x, y) {
            return String(x.name || '').localeCompare(String(y.name || ''));
          }).map(function (c) {
            opens.push(function () { goTo('/admin/?client=' + encodeURIComponent(c.slug || c.id), 'clients'); });
            return workRow(opens.length - 1, c.name || '', c.client_code || '', STAGE_WORD[c.stage] || '', false);
          }), act);
          act = '';
        }
        if (own.campaigns.length) {
          html += section('Open campaigns they run · ' + own.campaigns.length, own.campaigns.map(function (c) {
            opens.push(function () { goTo('/admin/?s=campaigns&campaign=' + encodeURIComponent(c.id), 'campaigns'); });
            return workRow(opens.length - 1, c.title || 'Untitled campaign', '', CAMP_WORD[c.state] || '', false);
          }), act);
          act = '';
        }
        /* Tasks are listed above once they could be read; else counted here. */
        var rest = HELD_KINDS.filter(function (k) { return k[0] !== 'tasks' || tasks === null; })
          .map(function (k) { return [k[1], Number(held[k[0]] || 0)]; }).filter(function (x) { return x[1] > 0; });
        if (rest.length) {
          html += group('Other work', '<dl class="ovfacts">' + rest.map(function (x) {
            return '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(String(x[1])) + '</dd></div>';
          }).join('') + '</dl>', act);
          act = '';
        }
        var total = handKinds().map(function (k) {
          var n = k === 'clients' ? own.clients.length : k === 'campaigns' ? own.campaigns.length : Number(held[k]) || 0;
          return n ? plural(n, HELD_WORD[k][0], HELD_WORD[k][1]) : '';
        }).filter(Boolean);
        html = group('Their work', '<p class="mrec-held">' + (total.length
          ? total.map(function (x) { return '<span class="team-part">' + esc(x) + '</span>'; }).join(' · ')
          : 'Nothing is assigned to ' + esc(m.name) + '.') + '</p>', handAct) + html;
        host.innerHTML = '<div class="panel mrec-card"><div class="readgroups">' + html + '</div></div>';
        Array.prototype.forEach.call(host.querySelectorAll('[data-all]'), function (b) {
          b.addEventListener('click', function () {
            var rest = b.parentNode.querySelector('.mrec-rest');
            if (rest) rest.hidden = false;
            b.remove();
          });
        });
        Array.prototype.forEach.call(host.querySelectorAll('[data-w]'), function (b) {
          b.addEventListener('click', function () { opens[Number(b.getAttribute('data-w'))](); });
        });
        var h = host.querySelector('[data-r="hand"]');
        if (h) h.addEventListener('click', function () { handOverAsk(m, own, held); });
      })(w.tasks, w.err);
    });
  }
  /* The rail (TEAM2-9, 2026-10-24): one block a question, as a client's.
     Their work: what they hold, overdue in red, Open Work and Hand over
     work (both left to the Work pane while it is open). Access: when it
     ends, and at Team Full control when they last signed in and were last
     active (`team_member_seen`), else whether an invitation went. */
  function whenWord(iso) {
    var C = window.ADspaceClock, d = C.day(iso);
    if (!d) return '';
    var on = d === C.today() ? 'today' : C.date(d, { year: d.slice(0, 4) !== C.today().slice(0, 4) ? undefined : false });
    return on + ', ' + C.clock(iso);
  }
  function activeWord(iso) {
    var min = Math.floor((Date.now() - Date.parse(iso)) / 6e4);
    if (!(min >= 0)) return '';
    /* The console's minute stamps a colleague once in 15 minutes. */
    if (min < 15) return 'Active now';
    if (min < 60) return 'Active ' + min + ' minutes ago';
    if (min < 180) { var h = Math.floor(min / 60); return 'Active ' + h + (h === 1 ? ' hour' : ' hours') + ' ago'; }
    return 'Active ' + whenWord(iso);
  }
  function paintRail(m) {
    var rail = $('mrecRail');
    if (!rail) return;
    var self = me() && me().id === m.id;
    var onWork = rec.pane === 'work';
    /* A fact is said once on a screen: the access end is Overview's own
       row, so the rail says it on the other panes, where an end is set. */
    var end = rec.pane !== 'overview' && m.access_until ? (m.expired_at && !m.active ? 'Access ended ' : 'Access until ') +
      window.ADspaceClock.date(m.access_until) + (m.access_until_time ? ', ' + window.ADspaceClock.clock(m.access_until + 'T' + m.access_until_time) : '') : '';
    var seenToo = may('team', 'manage') && !m.erased_at;
    var access = end || seenToo ? '<div class="railblock" id="mrecAccess"' + (end ? '' : ' hidden') + '><h3 class="railtitle">Access</h3><ul class="railseen" id="mrecSeen">' +
      (end ? '<li>' + esc(end) + '</li>' : '') + '</ul></div>' : '';
    /* The rail holds the same blocks on every pane, so the strip and the
       head keep their width from tab to tab (the user, 2026-11-17: "sudden
       jumping"); Their work stays beside the Work pane as its summary. */
    var work = paneOk('work');
    /* Their signed-in devices (2026-11-20, `team.sessions`): what Supabase
       keeps of each sign-in, read when the record opens, nothing written. */
    var devs = may('team.sessions', 'work') && !m.erased_at;
    /* Hand over duties (ROLES AND ACCESS, 2026-12-09): the duties this
       colleague handed over or holds for another, at Team View. */
    var hand = may('team', 'view') && !m.system && !m.removed_at;
    rail.innerHTML = (work ? '<div class="railblock" id="mrecHeld"><h3 class="railtitle">Their work</h3><div id="mrecHeldBody"></div></div>' : '') + access +
      (hand ? '<div class="railblock" id="mrecHand"><h3 class="railtitle">Hand over duties</h3><div id="mrecHandBody"></div></div>' : '') +
      (devs ? '<div class="railblock" id="mrecDevs"><h3 class="railtitle">Devices</h3><div id="mrecDevsBody"></div></div>' : '');
    var lastOne = function () {
      var shown = rail.querySelectorAll('.railblock:not([hidden])');
      Array.prototype.forEach.call(rail.querySelectorAll('.railblock'), function (b) { b.classList.remove('is-last'); });
      if (shown.length) shown[shown.length - 1].classList.add('is-last');
      rail.hidden = !shown.length;
    };
    lastOne();
    var body = $('mrecHeldBody');
    if (body) body.innerHTML = '<div class="skel"><div class="skel-row"></div><div class="skel-row"></div></div>';
    if (body) workOf(m, function (w) {
      if ($('mrecHeldBody') !== body) return;
      if (w.failed) { UI().failLine(body, 'Their work', '', function () { rec.work = null; paintRail(m); }); return; }
      var today = window.ADspaceClock.today(), held = w.held || {};
      var late = (w.tasks || []).filter(function (t) { return t.current_final_due_at && window.ADspaceClock.day(t.current_final_due_at) < today; }).length;
      var rows = [['Open tasks', w.tasks ? w.tasks.length : Number(held.tasks || 0)]];
      if (w.tasks) rows.push(['Overdue', late, true]);
      rows.push(['Clients', (w.own.clients || []).length], ['Open campaigns', (w.own.campaigns || []).length]);
      var other = HELD_KINDS.filter(function (k) { return k[0] !== 'tasks'; }).reduce(function (n, k) { return n + (Number(held[k[0]]) || 0); }, 0);
      rows.push(['Other work', other]);
      var shown = rows.filter(function (r) { return r[1] > 0; });
      var acts = [];
      /* Beside the Work pane the rail is the counts alone: the pane holds
         Hand over work, said once. */
      if (shown.length && !onWork) {
        acts.push('<button class="btn btn-sm" type="button" data-r="work">Open Work</button>');
        if (!self && !m.system && may('team', 'manage')) acts.push('<button class="btn btn-sm" type="button" data-r="hand">Hand over work</button>');
      }
      body.innerHTML = (shown.length ? '<dl class="raildates">' + shown.map(function (r) {
        return '<div><dt>' + esc(r[0]) + '</dt><dd' + (r[2] ? ' class="is-late"' : '') + '>' + esc(String(r[1])) + '</dd></div>';
      }).join('') + '</dl>' : '<p class="muted mrec-none">Nothing is assigned.</p>') +
        (acts.length ? '<div class="mrec-railacts">' + acts.join('') + '</div>' : '');
      var go = body.querySelector('[data-r="work"]');
      if (go) go.addEventListener('click', function () { rec.pane = 'work'; pushUrl(); paintRec(); });
      var hand = body.querySelector('[data-r="hand"]');
      if (hand) hand.addEventListener('click', function () { handOverAsk(m, w.own, held); });
    });
    if (devs) paintDevices(m, $('mrecDevsBody'));
    if (hand) paintHand(m, $('mrecHandBody'));
    if (!seenToo) return;
    var list = $('mrecSeen');
    db.rpc('team_member_seen', { p_id: m.id }).then(function (r) {
      var d = r && !r.error && r.data;
      if (!d || $('mrecSeen') !== list) return;
      var lines = [];
      if (d.last_seen_at) lines.push(activeWord(d.last_seen_at));
      if (d.last_sign_in_at) lines.push('Last sign-in ' + whenWord(d.last_sign_in_at));
      else {
        lines.push('Never signed in');
        if (d.invited_at) lines.push('Invitation sent ' + window.ADspaceClock.date(d.invited_at, { year: false }));
      }
      list.insertAdjacentHTML('afterbegin', lines.filter(Boolean).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join(''));
      if (list.children.length) $('mrecAccess').hidden = false;
      lastOne();
    }).catch(function () {});
  }
  /* Devices: each live sign-in, the newest active first, five shown before
     Show all. A row names the device, when it was last active and when it
     signed in, its session's code in the token face; Sign out ends that one
     sign-in, never the reader's own. */
  var DEV_SAID = {
    denied: 'You do not have permission to sign out a device. Please ask an admin.',
    'not-found': 'This device is already signed out. Refresh the page.',
    'own-session': 'This is your own device. Use Sign out in your account menu.',
    'system-account': 'Only the super admin can sign out the super admin\'s devices. Please ask the super admin.',
    'own-account': 'These are your own devices. Use Sign out in your account menu.',
    'admin-only': 'Only an admin can sign out an admin\'s devices. Please ask an admin.',
    none: 'No device is signed in. Refresh the page.'
  };
  function paintDevices(m, body, all) {
    if (!body) return;
    body.innerHTML = '<div class="skel"><div class="skel-row"></div><div class="skel-row"></div></div>';
    db.rpc('team_member_sessions', { p_id: m.id }).then(function (r) {
      if ($('mrecDevsBody') !== body) return;
      var d = r && !r.error && r.data;
      if (!d || d.error) throw new Error((r && r.error && r.error.message) || (d && d.error) || '');
      var list = d.sessions || [];
      if (!list.length) { body.innerHTML = '<p class="muted mrec-none">Not signed in on any device.</p>'; return; }
      var shown = all ? list : list.slice(0, 5);
      /* Sign out all (2026-11-20): every sign-in the colleague holds, never
         the reader's own record nor a system account's. */
      /* An admin's devices are an admin's to sign out (2026-11-25): the
         database refuses another colleague, so no Sign out is drawn. */
      var mayEnd = !(m.is_admin && !(me() && me().is_admin));
      var allOk = !(me() && me().id === m.id) && !m.system && mayEnd;
      body.innerHTML = '<ul class="mrec-devs">' + shown.map(function (x) {
        var last = x.last_at ? activeWord(x.last_at) : '';
        return '<li class="mrec-dev">' +
          '<span class="mrec-dev-what"><b>' + esc(x.device) + '</b>' + (x.mine ? ' <span class="chip">This device</span>' : '') +
            '<small>' + [last, 'Signed in ' + whenWord(x.created_at)].filter(Boolean).map(function (w) {
              return '<span class="mrec-dev-part">' + esc(w) + '</span>'; }).join(' · ') + '</small>' +
            '<code class="mrec-dev-code">' + esc(window.ADspaceAPI.sessionShort(x.id)) + '</code></span>' +
          (x.mine || !mayEnd ? '' : '<button class="btn btn-sm" type="button" data-dev="' + esc(x.id) + '">Sign out</button>') + '</li>';
      }).join('') + '</ul>' +
        (shown.length < list.length || allOk ? '<div class="mrec-railacts">' +
          (shown.length < list.length ? '<button class="btn btn-quiet btn-sm mrec-devmore" type="button">Show all ' + list.length + '</button>' : '') +
          (allOk ? '<button class="btn btn-sm mrec-devall" type="button">Sign out all</button>' : '') + '</div>' : '') +
        '<p class="msg" id="mrecDevMsg" role="status"></p>';
      var more = body.querySelector('.mrec-devmore');
      if (more) more.addEventListener('click', function () { paintDevices(m, body, true); });
      var every = body.querySelector('.mrec-devall');
      if (every) every.addEventListener('click', function () {
        window.ADspaceConfirm.ask({
          title: 'Sign out all devices?', go: 'Sign out all',
          body: m.name + ' will be signed out on ' + (list.length === 1 ? '1 device' : 'all ' + list.length + ' devices') +
            ' within an hour and will need to sign in again by email on each. Their passkeys will be removed.'
        }, function () {
          every.disabled = true;
          db.rpc('team_sessions_end_all', { p_id: m.id }).then(function (r2) {
            var e = (r2 && r2.error && r2.error.message) || (r2 && r2.data && r2.data.error) || '';
            if (e) {
              every.disabled = false;
              msg('mrecDevMsg', DEV_SAID[e] || (/function|schema cache/i.test(e) ? window.ADspaceWords.line.notYet : 'Not signed out. Please try again.'), 'err');
              return;
            }
            paintDevices(m, body, all);
          }).catch(function () { every.disabled = false; msg('mrecDevMsg', 'Not signed out. Please try again.', 'err'); });
        });
      });
      Array.prototype.forEach.call(body.querySelectorAll('[data-dev]'), function (b) {
        var x = list.filter(function (s) { return s.id === b.getAttribute('data-dev'); })[0];
        b.addEventListener('click', function () {
          window.ADspaceConfirm.ask({
            title: 'Sign out this device?', go: 'Sign out',
            body: m.name + ' will be signed out on ' + x.device + ' within an hour. All their passkeys will be removed. Their other devices stay signed in.'
          }, function () {
            b.disabled = true;
            db.rpc('team_session_end', { p_id: m.id, p_session: x.id }).then(function (r2) {
              var e = (r2 && r2.error && r2.error.message) || (r2 && r2.data && r2.data.error) || '';
              if (e) { b.disabled = false; msg('mrecDevMsg', DEV_SAID[e] || 'Not signed out. Please try again.', 'err'); return; }
              paintDevices(m, body, all);
            }).catch(function () { b.disabled = false; msg('mrecDevMsg', 'Not signed out. Please try again.', 'err'); });
          });
        });
      });
    }).catch(function () {
      if ($('mrecDevsBody') !== body) return;
      UI().failLine(body, 'Devices', '', function () { paintDevices(m, body, all); });
    });
  }
  /* Hand over work, from the Work pane's head and the rail alike. */
  function handOverAsk(m, own, held) {
    var fields = handFields(m, own, held);
    if (!fields.length) { msg('mrecMsg', 'No other colleague can take it.', 'warn'); return; }
    window.ADspaceConfirm.ask({
      title: 'Hand over work', go: 'Hand over',
      body: 'Choose who takes each kind of ' + m.name + '\'s work.',
      fields: fields
    }, function (v) {
      v = v && typeof v === 'object' ? v : {};
      /* What stays with them is said after what moved (TEAM2-12). */
      var kept = keptWord(own, held, v, m.name);
      msg('mrecMsg', '');
      Promise.resolve(handTo(m, own, v, true)).then(function (moved) {
        if (moved === false) return;
        msg('mrecMsg', [moved || '', kept].filter(Boolean).join(' ') || 'Nothing was handed over.', kept ? 'warn' : 'ok');
        if (rec.id !== m.id) return;
        rec.work = null;
        if (rec.pane === 'work') paintPane(m);
        paintRail(m);
      });
    });
  }
  /* Their HR letters (HR Letters at View), newest first: a letter the portal
     issued opens as its PDF, one added by hand its file link; Issue document
     and Add entry open on this colleague. */
  function paneDocs(m, host, live) {
    var R = window.ADspaceRegister;
    var work = may('register.hr', 'work') && R;
    var act = work ? '<span class="mrec-acts"><button class="btn btn-sm" type="button" data-r="add">Log document</button>' +
      '<button class="btn btn-sm" type="button" data-r="issue">Create document</button></span>' : '';
    host.innerHTML = '<div class="panel mrec-card"><div class="readgroups">' + group('HR Letters', '<div id="mrecDocs"></div>', act) + '</div></div>';
    var box = host.querySelector('#mrecDocs');
    UI().skeleton(box, 2);
    var again = function () { if (rec.id === m.id && rec.pane === 'documents') paintPane(m); };
    if (R && R.paintForMember) R.paintForMember(m, box, function (rows, err) {
      if (!live()) return;
      var sk = box.querySelector('.skel'); if (sk && sk.parentNode) sk.parentNode.remove();
      if (err) { UI().failLine(box, 'Their letters', (err && err.message) || '', function () { paneDocs(m, host, live); }); return; }
      if (!rows.length) box.innerHTML = '<p class="muted">No letters.</p>';
    });
    var is = host.querySelector('[data-r="issue"]');
    if (is) is.addEventListener('click', function () {
      R.create({ member: m, families: ['hr'], msg: 'mrecMsg', opener: is, onDone: again });
    });
    var ad = host.querySelector('[data-r="add"]');
    if (ad) ad.addEventListener('click', function () {
      R.openAdd({ member: m, msg: 'mrecMsg', onDone: again });
    });
  }
  function paneHealth(m, host, live) {
    if (!window.ADspaceHealth || !window.ADspaceHealth.paintPerson) { host.innerHTML = ''; return; }
    host.innerHTML = '<div class="panel mrec-card"><div id="mrecHealth"></div></div>';
    window.ADspaceHealth.paintPerson(m.id, $('mrecHealth'), live);
  }
  function UI() { return window.ADspaceState; }
  window.addEventListener('popstate', function () {
    var sec = $('sectionTeam');
    if (!sec || sec.hidden || !state.rows) return;
    window.ADspaceTeam.fromUrl();
  });


  // ---- Hand over duties (ROLES AND ACCESS, 2026-12-09) ----------------------
  /* QR, 8 Dec: an admin hands chosen modules of one colleague to another
     for set days, or until ended; the colleague takes the giver's level for
     those modules alone, and access returns as it was at the end. One End
     ends every duty at once. A sensitive module is never ticked by default. */
  function jobsOfMember(x) {
    var r = roleOf(x);
    if (!r) return {};
    if (adminGroup(r)) { var all = {}; JOBS.forEach(function (j) { all[j[0]] = 'manage'; }); return all; }
    return cellGroup(r) ? Object.assign({}, r.jobs, x.access_plus || {}) : {};
  }
  function dutyWords(list) {
    return (list || []).map(function (k) { return (JOBS.filter(function (j) { return j[0] === k; })[0] || [k, k])[1]; }).join(', ');
  }
  function hoDays(h) {
    var C = window.ADspaceClock;
    return C.date(h.starts_on) + (h.ends_on ? ' to ' + C.date(h.ends_on) : ', no end date');
  }
  function paintHand(m, body) {
    if (!body) return;
    body.innerHTML = '<div class="skel"><div class="skel-row"></div></div>';
    Promise.resolve(db.rpc('access_handovers_read', { p_member: m.id })).then(function (q) {
      if ($('mrecHandBody') !== body) return;
      var a = q && q.data;
      if (q.error || !a || a.error) { UI().failLine(body, 'Hand over duties', '', function () { paintHand(m, body); }); return; }
      var rows = a.rows || [];
      var can = amAdmin() && m.active && !m.removed_at;
      var STATE = { running: ['is-ok', 'Active'], planned: ['is-warn', 'Starts ' ], ended: ['is-off', 'Ended'] };
      body.innerHTML = (rows.length ? '<ul class="hand-list">' + rows.map(function (h) {
        var mine = h.from_id === m.id, st = STATE[h.state] || STATE.ended;
        var word = h.state === 'planned' ? 'Starts ' + window.ADspaceClock.date(h.starts_on) : st[1];
        return '<li class="hand-row" data-h="' + esc(h.id) + '"><span class="chip-state ' + st[0] + '">' + esc(word) + '</span>' +
          '<span class="hand-who">' + esc((mine ? 'To ' + h.to : 'From ' + h.from) + ', ' + hoDays(h)) + '</span>' +
          '<span class="hand-what">' + esc(dutyWords(h.duties)) + '</span>' +
          (can && h.state !== 'ended' ? '<button class="btn btn-sm btn-quiet" type="button" data-ho-end="' + esc(h.id) + '">End handover</button>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="muted mrec-none">None.</p>') +
        (can && cellGroup(roleOf(m)) || (can && adminGroup(roleOf(m))) ? '<div class="mrec-railacts"><button class="btn btn-sm" type="button" data-ho-add>Hand over</button></div>' : '');
      var add = body.querySelector('[data-ho-add]');
      if (add) add.addEventListener('click', function () { handDutiesAsk(m, add); });
      Array.prototype.forEach.call(body.querySelectorAll('[data-ho-end]'), function (b) {
        b.addEventListener('click', function () {
          var h = rows.filter(function (x) { return x.id === b.getAttribute('data-ho-end'); })[0];
          window.ADspaceConfirm.ask({
            title: 'End handover?', go: 'End handover', wait: true,
            body: 'Every duty handed ' + (h.from_id === m.id ? 'to ' + h.to : 'from ' + h.from) + ' ends now, and ' + h.to + '\'s access returns to their role\'s.'
          }, function () {
            return Promise.resolve(db.rpc('access_handover_end', { p_id: h.id })).then(function (r) {
              var x = r && r.data;
              if (r.error || !x || x.error) return agFail(r);
              load(function () { msg('mrecMsg', 'Handover ended.', 'ok'); });
              return '';
            }).catch(function () { return 'Not saved. Please try again.'; });
          });
        });
      });
    }).catch(function () { UI().failLine(body, 'Hand over duties', '', function () { paintHand(m, body); }); });
  }
  function handDutiesAsk(m, opener) {
    var C = window.ADspaceClock, today = C.today();
    var mine = jobsOfMember(m);
    var mates = (window.ADspaceAdmin && window.ADspaceAdmin.choosable ? window.ADspaceAdmin.choosable(state.rows) : state.rows)
      .filter(function (x) { return x.id !== m.id && x.active && !x.system && !x.removed_at && cellGroup(roleOf(x)); });
    var duties = JOBS.filter(function (j) { return (RANK[mine[j[0]] || 'none'] || 0) > 0; });
    if (!mates.length || !duties.length) { msg('mrecMsg', !duties.length ? m.name + ' has no access to hand over.' : 'No colleague can take these duties.', 'err'); return; }
    var fields = [
      { name: 'to', label: 'To', required: true, choices: [['', 'Choose a colleague']].concat(mates.map(function (x) { return [x.id, x.name]; })) },
      { name: 'from', label: 'From', type: 'date', value: today, min: today, required: true, half: true },
      { name: 'until', label: 'Until', type: 'date', min: today, required: false, half: true },
      { name: 'open', tick: true, label: 'No end date' }
    ].concat(duties.map(function (j, n) {
      return { name: 'd_' + j[0], tick: true, value: !SENSITIVE[j[0]], head: n ? '' : 'Duties',
        label: j[1] + ' (' + JOB_LV_WORD[mine[j[0]]] + ')' + (SENSITIVE[j[0]] ? ': ' + SENSITIVE[j[0]] : '') };
    }));
    window.ADspaceConfirm.ask({ title: 'Hand over duties', go: 'Hand over', wait: true, fields: fields, opener: opener }, function (v) {
      var picked = duties.filter(function (j) { return v['d_' + j[0]] === 'on'; }).map(function (j) { return j[0]; });
      if (!picked.length) return AG_SAID['no-duties'];
      var open = v.open === 'on';
      if (!open && !v.until) return 'Choose the last day.';
      if (!open && v.until < v.from) return AG_SAID['bad-dates'];
      var to = state.rows.filter(function (x) { return x.id === v.to; })[0];
      var theirs = jobsOfMember(to);
      var opens = picked.filter(function (k) { return sensOpens(k, theirs[k] || 'none', mine[k]); });
      var send = function () {
        return Promise.resolve(db.rpc('access_handover_start', { p_from: m.id, p_to: v.to, p_duties: picked, p_starts: v.from, p_ends: open ? null : v.until }))
          .then(function (r) {
            var x = r && r.data;
            if (r.error || !x || x.error) return agFail(r);
            load(function () { msg('mrecMsg', 'Duties handed over to ' + to.name + '.', 'ok'); });
            return '';
          }).catch(function () { return 'Not saved. Please try again.'; });
      };
      if (!opens.length) return send();
      /* A sensitive module opens to them: named first, CONFIRM typed. */
      setTimeout(function () {
        window.ADspaceConfirm.ask({
          title: 'Hand over access to sensitive data?', go: 'Hand over', wait: true,
          body: to.name + ' will see ' + listWords(opens.map(function (k) { return SENSITIVE[k]; })) + '. This will be recorded in the Activity record.',
          fields: [{ name: 'c', label: 'Type CONFIRM to continue', match: 'CONFIRM', required: true }]
        }, function () { return send(); });
      }, 0);
      return '';
    });
  }

  // ---- Roles and access in Settings › People (ROLES AND ACCESS) -------------
  /* A role's sheet: each module's level, the tools and Clients they see,
     each saved as it is chosen (`access_role_set`, an admin's); a role
     holding colleagues asks first, a sensitive module opened asks CONFIRM. */
  var roleOpen = null;
  function readRoles() {
    if (state.read) return Promise.resolve();
    return new Promise(function (ok) { load(function () { ok(); }); });
  }
  function roleMembers(r) {
    return state.rows.filter(function (m) { return m.role === r.slug && m.active && !m.removed_at && !m.system; });
  }
  function paintRoleSheet() {
    var r = state.roles.filter(function (x) { return x.slug === roleOpen; })[0];
    var box = $('roleBody');
    if (!r || !box) return;
    $('roleTitle').textContent = r.name;
    var can = amAdmin() && cellGroup(r);
    var who = roleMembers(r);
    var lv = function (key, value, opts, label) {
      if (!can) {
        var w = (opts.filter(function (o) { return o[0] === value; })[0] || opts[0])[1];
        return '<span class="rolesh-v' + (value === 'none' || value === 'off' ? ' is-none' : '') + '">' + esc(w) + '</span>';
      }
      return '<select class="select select-sm" data-role-key="' + key + '" aria-label="' + esc(label) + '">' +
        opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    };
    var row = function (name, desc, ctl, tag) {
      return '<div class="rolesh-row"><span class="rolesh-name"><b>' + esc(name) + (tag ? ' <span class="chip">' + esc(tag) + '</span>' : '') + '</b>' +
        (desc ? '<small>' + esc(desc) + '</small>' : '') + '</span>' + ctl + '</div>';
    };
    box.innerHTML = '<p class="rolesh-who">' + esc(who.length ? listWords(who.map(function (m) { return m.name; })) : 'Nobody holds this role.') + '</p>' +
      (cellGroup(r) ? '<h4 class="fsec-h">Modules</h4>' + JOBS.map(function (j) {
        return row(j[1], JOB_DESC[j[0]], lv(j[0], (r.jobs || {})[j[0]] || 'none', jobLevels(j[0]), j[1]), SENSITIVE[j[0]] ? 'Sensitive data' : '');
      }).join('') +
      '<h4 class="fsec-h">Tools</h4>' + CELL_TOOLS.map(function (t) {
        return row(t[1], '', lv(t[0], r[t[0]] ? 'on' : 'off', [['on', 'On'], ['off', 'Off']], t[1]));
      }).join('') +
      row('Clients they see', '', lv('client_scope', r.client_scope === 'own' ? 'own' : 'all', [['all', SCOPE_WORD.all], ['own', SCOPE_WORD.own]], 'Clients they see'))
        : '<ul class="agsays"><li>' + esc(roleSumText(r).replace(/^This group/, r.name)) + '</li></ul>');
    $('roleRename').hidden = $('roleDelete').hidden = !(amAdmin() && !adminGroup(r));
    $('roleFixedEdit').hidden = !(amAdmin() && !cellGroup(r) && !adminGroup(r));
    Array.prototype.forEach.call(box.querySelectorAll('select[data-role-key]'), function (sel) {
      var was = sel.value;
      sel.addEventListener('change', function () {
        var key = sel.getAttribute('data-role-key'), to = sel.value;
        var label = (JOBS.concat(CELL_TOOLS, [['client_scope', 'Clients they see']]).filter(function (x) { return x[0] === key; })[0] || [key, key])[1];
        var word = function (v) { return (sel.querySelector('option[value="' + v + '"]') || {}).textContent || v; };
        sel.value = was;
        var go = function () {
          sel.value = to;
          sel.disabled = true;
          return Promise.resolve(db.rpc('access_role_set', { p_slug: r.slug, p_key: key, p_value: to })).then(function (q) {
            sel.disabled = false;
            var a = q && q.data;
            if (q.error || !a || a.error) { sel.value = was; msg('roleMsg', agFail(q), 'err'); return agFail(q); }
            var back = was;
            was = to;
            load(function () {
              paintRoleSheet();
              undoHere(r.name + ': ' + label + ' set to ' + word(to) + '.', function () {
                db.rpc('access_role_set', { p_slug: r.slug, p_key: key, p_value: back }).then(function () { load(paintRoleSheet); });
              }, $('roleMsg'));
            });
            return '';
          }).catch(function () { sel.disabled = false; sel.value = was; msg('roleMsg', 'Not saved. Please try again.', 'err'); return 'Not saved. Please try again.'; });
        };
        var n = who.length;
        if (sensOpens(key, was, to)) {
          window.ADspaceConfirm.ask({
            title: 'Give access to sensitive data?', go: 'Give access', wait: true,
            body: (n ? listWords(who.map(function (m) { return m.name; })) : 'Everyone in ' + r.name) + ' will see ' + SENSITIVE[key] + '. This will be recorded in the Activity record.',
            fields: [{ name: 'c', label: 'Type CONFIRM to continue', match: 'CONFIRM', required: true }]
          }, function () { return go(); });
          return;
        }
        if (!n) { go(); return; }
        window.ADspaceConfirm.ask({
          title: 'Change ' + r.name + '?', go: 'Change',
          body: label + ' moves from ' + word(was) + ' to ' + word(to) + ' for ' + plural(n, 'colleague', 'colleagues') + '.'
        }, function () { go(); });
      });
    });
  }
  function openRole(slug, opener) {
    readRoles().then(function () {
      roleOpen = slug;
      msg('roleMsg', '', '');
      paintRoleSheet();
      window.ADspaceSheet.show($('roleSheet'), { opener: opener });
    });
  }
  function addRole(opener) {
    readRoles().then(function () {
      var from = state.roles.filter(function (r) { return cellGroup(r); });
      window.ADspaceConfirm.ask({
        title: 'Add role', go: 'Add', wait: true, opener: opener,
        fields: [{ name: 'name', label: 'Name', required: true },
          { name: 'from', label: 'Start from', required: false, choices: [['', 'No access']].concat(from.map(function (r) { return [r.slug, r.name]; })) }]
      }, function (v) {
        return Promise.resolve(db.rpc('access_role_add', { p_name: v.name, p_from: v.from || null })).then(function (q) {
          var a = q && q.data;
          if (q.error || !a || a.error) return agFail(q);
          load(function () {
            if (window.ADspaceSettings && window.ADspaceSettings.rolesChanged) window.ADspaceSettings.rolesChanged();
            openRole(a.slug, opener);
          });
          return '';
        }).catch(function () { return 'Not saved. Please try again.'; });
      });
    });
  }
  if ($('roleClose')) $('roleClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  if ($('roleRename')) $('roleRename').addEventListener('click', function () {
    var r = state.roles.filter(function (x) { return x.slug === roleOpen; })[0];
    if (!r) return;
    window.ADspaceConfirm.ask({
      title: 'Rename role', go: 'Save', wait: true,
      fields: [{ name: 'name', label: 'Name', value: r.name, required: true }]
    }, function (v) {
      var name = String(v.name || '').trim();
      if (!name || name.length > 60) return AG_SAID['bad-name'];
      return Promise.resolve(db.rpc('access_role_rename', { p_slug: r.slug, p_name: name })).then(function (q) {
        var a = q && q.data;
        if (q.error || !a || a.error) return agFail(q);
        load(function () { paintRoleSheet(); if (window.ADspaceSettings && window.ADspaceSettings.rolesChanged) window.ADspaceSettings.rolesChanged(); });
        return '';
      }).catch(function () { return 'Not saved. Please try again.'; });
    });
  });
  if ($('roleFixedEdit')) $('roleFixedEdit').addEventListener('click', function () {
    var r = state.roles.filter(function (x) { return x.slug === roleOpen; })[0];
    if (!r) return;
    window.ADspaceSheet.close();
    openGroupBox(r, $('roleFixedEdit'));
  });
  if ($('roleDelete')) $('roleDelete').addEventListener('click', function () {
    var r = state.roles.filter(function (x) { return x.slug === roleOpen; })[0];
    if (!r) return;
    var members = state.rows.filter(function (m) { return m.role === r.slug; }).length;
    var to = state.roles.filter(function (g) { return g.slug !== r.slug && (amSuper() || !adminGroup(g)); }).map(function (g) { return [g.slug, g.name]; });
    window.ADspaceConfirm.ask({
      title: 'Delete', tone: 'danger', go: 'Delete', wait: true,
      body: 'The ' + r.name + ' role will be deleted.' + (members ? ' Its ' + (members === 1 ? 'colleague' : 'colleagues') + ' will move to the role you choose and take its access.' : '') + ' This cannot be undone.',
      fields: (members ? [{ name: 'to', label: 'New role for its ' + plural(members, 'colleague', 'colleagues'), required: true, choices: [['', 'Choose a role']].concat(to) }] : [])
        .concat([{ name: 'name', label: 'Type the role name to confirm', placeholder: r.name, match: r.name, required: true }])
    }, function (v) {
      return Promise.resolve(db.rpc('team_role_delete', { p_slug: r.slug, p_to: (v && v.to) || null })).then(function (q) {
        if (q.error) return GROUP_DEL_SAID[q.error.message] || teamSaid(q.error);
        var a = q.data || {};
        if (a.error) return GROUP_DEL_SAID[a.error] || teamSaid({ message: a.error });
        window.ADspaceSheet.close();
        load(function () { if (window.ADspaceSettings && window.ADspaceSettings.rolesChanged) window.ADspaceSettings.rolesChanged(); });
        return '';
      }).catch(function () { return 'Not deleted. Please try again.'; });
    });
  });
  /* Settings' card: one row a role, each with who holds it. */
  function roleRows() {
    return readRoles().then(function () {
      return state.roles.map(function (r) {
        var n = roleMembers(r).length;
        return { slug: r.slug, name: r.name, fixed: !cellGroup(r), members: n,
          meta: (n ? plural(n, 'colleague', 'colleagues') : 'Nobody') + (adminGroup(r) ? ' · Everything' : '') };
      });
    });
  }

  window.ADspaceTeam = {
    roleRows: roleRows,
    openRole: openRole,
    addRole: addRole,
    urlState: function () { return recUrl(); },
    enter: function () { load(); },
    /* Leaves a record without touching the address (Performance writes it). */
    close: function () { rec.id = null; rec.pane = 'overview'; paintRec(); },
    /* Back and Forward on a colleague's record. */
    fromUrl: function () {
      var q = new URLSearchParams(location.search), id = q.get('member') || null, t = q.get('mtab') || 'overview';
      if (id === rec.id && t === rec.pane) return;
      rec.id = id; rec.pane = paneFrom(t);
      /* Before the colleagues are read (search opening a record from
         another section) the read paints it; painting now would find no
         row and let go of it. */
      if (!state.read && !state.loading) return;
      paintRec();
    },
    /* Opens one colleague's record, for the review profile's Edit
       (TEAM2-6): the record reads it once the list has been read. */
    open: function (id) { openRec(id); }
  };
  if (bridge.teamReady) bridge.teamReady();
})();

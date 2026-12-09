/*
 * My Work — the operations queue, and one task open.
 *
 * Phase 1 put the whole model behind security-definer functions: a browser
 * cannot set a stage, move a commitment, assign a person, stamp a completion
 * or file an event, whatever it sends. This page is therefore two things and
 * nothing else — a read of tables whose policies already decide what arrives,
 * and a caller of those functions. Every refusal it can meet is named on the
 * screen in the team's own words rather than in the database's.
 *
 * The queue is banded by when the work is owed, because that is what orders a
 * day: overdue first, then today, this week, later, and the ones nobody has
 * dated. It is `ADspaceGroup`, the same card per group every other console
 * directory uses.
 *
 * Whose work arrives is not this page's decision. `ops_may_see_task` answers
 * with your own always and the team's only where `ops.all` is granted, so the
 * scope select is offered only where that part is held and hiding it would
 * change nothing the database does.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  var UI  = window.ADspaceState;
  var GRP = window.ADspaceGroup;
  var bridge = window.ADspaceAdmin || {};
  /* The chevron a way somewhere ends on (the console Overview's own mark). */
  var CHEV_S = window.ADspaceIcons.glyph('chevron', 'ovgo-chev');
  if (!API || !API.configured || !db || !UI || !GRP) return;

  function $(id) { return document.getElementById(id); }
  /* Clients and colleagues in a picker lead with their code (js/form.js). */
  var F = window.ADspaceForm;
  function person(m) { return F.named(m.staff_code, m.name); }
  /* Every colleague who may be offered work: a system account (IT's, never
     day-to-day work; 2026-10-08) is left out of every picker and the
     capacity bars, and still named where it already acted. */
  function pickable() {
    var S = window.ADspaceAdmin;
    return (state.members || []).filter(function (m) {
      return S && S.takesTasks ? S.takesTasks(m) : false;
    });
  }
  function clientName(c) { return F.named(c.client_code, c.name); }
  /* A Very Important Client's tag (2026-10-15), from the console's one read. */
  function vicTag(id, inRow) { var A = window.ADspaceAdmin; return id && A && A.vicTag ? A.vicTag(id, inRow) : ''; }
  var byClient = F.byClient;
  function esc(s) { return window.ADspaceWords.esc(s); }
  function msg(id, text, kind) {
    /* A function says it where it was asked (the Settings page's row). */
    if (typeof id === 'function') { id(text || '', kind || ''); return; }
    var el = $(id); if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind && text ? ' ' + kind : '');
  }
  function may(key, level) { return Boolean(bridge.may && bridge.may(key, level)); }
  /* A link is typed by a colleague and opened by another one, so the page
     opens only what a browser should follow. `javascript:` in an href is a
     script that runs with this console's session behind it, and the fact that
     both ends are the team is not a reason to hand one of them that. */
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }


  // ---- Dates ---------------------------------------------------------------
  /* One reading of "when", because a queue that calls the same day two
     different things in two places is a queue nobody trusts. Every day is
     Malaysia's (`js/clock.js`; the user, 2026-10-12): a device on another
     clock reads the same due date, today and overdue as one in Johor. A
     day is the moment it begins in Malaysia, so days are a whole number of
     days apart (Malaysia keeps no summer time). */
  var CK = window.ADspaceClock;
  function dayOf(v) { return v ? CK.start(v) : null; }
  function todayStart() { return CK.start(CK.today()); }
  function daysAway(v) {
    var d = dayOf(v);
    if (!d) return null;
    return Math.round((d - todayStart()) / 86400000);
  }
  /* The month's short word from one list, never the browser's: Safari on an
     iPhone prints "Sep" where the portal writes "Sept". */
  var MON_SHORT = CK.MON;
  function niceDate(v) {
    var p = v ? CK.parts(v) : null;
    if (!p) return '';
    return p.d + ' ' + MON_SHORT[p.mo] + ' ' + p.y;
  }
  function shortDate(v) {
    var p = v ? CK.parts(v) : null;
    if (!p) return '';
    return p.d + ' ' + MON_SHORT[p.mo];
  }
  function niceTime(v) {
    var p = v ? CK.parts(v) : null;
    if (!p) return '';
    /* The clock the message to a client uses (11:30am), so the card and the
       message it copies never write one time two ways. */
    return p.d + ' ' + MON_SHORT[p.mo] + ', ' + clock(v);
  }
  function dateValue(v) { return v ? CK.day(v) : ''; }
  /* The ceiling a first draft date may reach: the calendar day before the
     commitment, which is what `ops_due_order_ok` compares against. Built off
     `dayOf`, so the page and the database mean the same day. */
  function dayBefore(v) {
    var d = dateValue(v);
    return d ? CK.addDays(d, -1) : '';
  }
  /* "In 3 days" is what a person says; "2026-10-02T00:00:00Z" is what the row
     holds. Overdue carries the word as well as the colour, so the mark
     survives greyscale and a reader who cannot tell red from mute. */
  function dueWord(v) {
    var n = daysAway(v);
    if (n === null) return 'No date set';
    if (n < -1) return shortDate(v) + ' · ' + (-n) + ' days late';
    if (n === -1) return shortDate(v) + ' · 1 day late';
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n <= 7) return shortDate(v) + ' · in ' + n + ' days';
    return shortDate(v);
  }
  function minutesWord(m) {
    m = Math.max(0, Math.round(Number(m) || 0));
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    /* Two days read 2d, never 48h: a day and its hours, the minutes left
       off once a span runs past a day (the stage timeline, 2026-11-22). */
    if (h >= 24) return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
    return h + 'h' + (r ? ' ' + r + 'm' : '');
  }
  function plusDays(v, n) {
    var d = dateValue(v);
    return d ? CK.start(CK.addDays(d, n)).toISOString() : null;
  }
  /* THE NUMBER A TASK IS QUOTED BY. `#WT` and five figures, the same words
     `ops_serial` gives the database, so a number read off the screen is the
     number the activity record and a search both know. */
  function serialOf(t) {
    return t && t.task_no != null ? '#WT' + String(t.task_no).padStart(5, '0') : '';
  }

  // ---- What the database said, in the team's words -------------------------
  /* Every one of these is a refusal a person can act on, so it is said in the
     words of the thing they were trying to do. A page that prints
     `ready-needs-owner-and-due` has made the database's vocabulary the
     reader's problem. */
  var SAID = {
    'not-team': 'Your team profile could not be found. Please contact an admin.',
    'denied': 'You do not have permission to do this. Please ask an admin.',
    'no-tasks': 'That colleague cannot take tasks without My Work access. Choose another colleague.',
    'bad-line': 'Choose one of this client\'s service lines.',
    'not-found': 'This task no longer exists.',
    'bad-code': 'Enter the code as YYMMW{week}{NN}, for example 2610W101.',
    'not-live': 'Results are recorded once the post is live.',
    'bad-number': 'Enter whole numbers, 0 or more.',
    'bad-format': 'Choose a format from the list.',
    'bad-type': 'Choose a type from the list.',
    'bad-complexity': 'Choose a complexity from the list.',
    'bad-estimate': 'Enter an estimate from 0 to 10,000 minutes.',
    'no-code': 'This task has no code to change.',
    'other-client': 'That post or script belongs to another client.',
    'record-not-found': 'This record no longer exists.',
    'post-taken': 'Another task is already linked to that post.',
    'has-post': 'This task is already linked to a post. Remove that link first.',
    'script-taken': 'Another task is already linked to that script.',
    'has-script': 'This task is already linked to a script. Remove that link first.',
    'record-link': 'To change a linked post or script, remove the link and add it again.',
    'stale': 'Not saved. This record was changed by someone else. The latest version is now shown.',
    'not-yours': 'Only the colleague this request was sent to can decide it.',
    'decided': 'This request has already been decided.',
    'no-date': 'Choose a date.',
    /* The team's own milestone has to land before the commitment it feeds,
       and the latest it may fall is the day before. Named here rather than
       left as the database's own word, like every other refusal. */
    'draft-not-before-final': 'Choose a Draft due before the due date.',
    'dates-required': 'Draft due, Due date and Post date are required.',
    'bad-transition': 'The task cannot move there from its current stage.',
    'priority-not-yours': 'Only the colleague who created the task, or a manager, can change its priority.',
    'held-resume': 'The task can only go back to the stage it left. Choose that stage.',
    'no-such-stage': 'That stage is not in this workflow.',
    'ready-needs-owner-and-due': 'Assign someone and set a due date before moving to Ready.',
    'footage-not-ready': 'The footage is not ready for editing. Mark the footage ready first.',
    'needs-draft': 'Add the draft link, or enter how it was sent.',
    'needs-final-link': 'Add a final link before moving to Delivered.',
    'needs-delivery-or-reason': 'Add a delivery or a closing reason.',
    'checklist-incomplete': 'Tick the required checklist items first.',
    'reason-required': 'Enter a reason.',
    'category-required': 'Select what it is waiting on.',
    'title-required': 'Enter a description.',
    'client-required': 'Choose a client.',
    'client-not-active': 'That client is not active. Choose an active client, or Lead.',
    'not-a-lead': 'This is already a client. Choose Client.',
    'client-scope': 'You do not have access to this client. Please ask an admin.',
    'bad-scope': 'Choose Client, Lead or Internal.',
    'bad-task-type': 'Choose a task type.',
    'bad-period': 'Choose a valid content month.',
    'bad-week': 'Choose a week from 1 to 5.',
    'skip-reason-required': 'Enter a reason to skip this step.',
    'client-posts': 'The client posts this content, so it has no Live stage. Mark it as posted by ' + AGENCY.trading_name + ' first.',
    'already-live': 'Content that is already live cannot be marked as posted by the client. Move the task back from Live first.',
    'no-live-stage': 'This workflow has no Live stage, so the content cannot be marked as posted by the client. Choose a workflow with a Live stage first.',
    'back-reason-required': 'Enter a reason to go back.',
    'retired-stage': 'That stage is no longer used. Choose another stage.',
    'planning-incomplete': 'This month\u2019s checklists are not done. Tick them, or mark them Not needed, first.',
    'meeting-required': 'Set the content meeting, or mark it not applicable, first.',
    'needs-final-or-reason': 'Add a final link or a note.',
    'no-such-person': 'That person is not a colleague. Choose a colleague.',
    'bad-count': 'Add 1 to 60 posts.',
    'not-owner': 'Only the person it is assigned to, or an admin, can move it.',
    /* The day a stage move happened (2026-11-19). */
    'future-day': 'Choose today or an earlier date.',
    'not-yours': 'You do not have permission to change the date of this move. Please ask an admin.',
    'not-open': 'This task is no longer open to take.',
    'already-yours': 'This task is already assigned to you.',
    'finished': 'This task is finished. Reopen it first.',
    'no-month': 'This client has no content month for that month. Add it in My Work, Months first.',
    'month-closed': 'That content month is completed or cancelled.',
    'tasks-open': 'Tasks in this month are still open. Complete or cancel them first.',
    'derived-state': 'This stage follows the month\u2019s checklists, meeting and tasks, and cannot be set by hand.',
    'month-not-confirmed': 'Confirm the content meeting for that month first.',
    'bad-start-day': 'Choose a start day from the 1st to the 28th.',
    'bad-reports': 'Choose Accounts, Advertising, Both or None.',
    'bad-frequency': 'Choose weekly, monthly or every N days.',
    'interval-required': 'Enter the number of days.',
    'bad-state': 'Choose a valid status.',
    'no-such-check': 'This check no longer exists.',
    'meeting-in-past': 'Choose today or a later date for the meeting.',
    'meeting-before-floor': window.ADspaceWords.line.dateFloor,
    'bad-minutes': 'Choose a length from 15 minutes to 4 hours.',
    'bad-meeting-link': 'Paste a Google Meet, Zoom or Teams link.',
    'bad-channel': 'Choose where the meeting is held.',
    'checklist-open': 'Tick both checklists, or mark one not needed, first.',
    'workflow-required': 'No workflow is set up. Please contact an admin.',
    'bad-format': 'Choose each format once, from the Rate Card.',
    'name-taken': 'A template with this name already exists. Choose another name.',
    'name-required': 'Enter a name.',
    'bad-kind': 'Choose a link type.',
    'url-required': 'Enter a link.',
    'ends-before-it-starts': 'Choose an end date after the start date.',
    'not-blocked': 'This task is not blocked.',
    'confirm-required': 'Type the task number as shown.',
    'needs-aqc': 'AQC review comes before client review. Move the task to AQC review first.',
    'note-required': 'Enter a note for this step.',
    'needs-schedule': 'Set the post date first.',
    'needs-live-date': 'Confirm the date it went live.',
    'live-in-future': 'A post cannot go live after today.',
    'live-reason-required': 'Enter the reason the post went live on another date.',
    'not-finished': 'Only a finished task can be rated.',
    'bad-rating': 'Choose a rating from one to five.',
    'none-selected': 'Select at least one task.',
    'too-many': 'Select up to 500 tasks at a time.',
    'number-taken': 'That number is already used.',
    'accounts-needs-content': 'An Accounts Report needs posts planned for the month.'
  };
  /* The database refuses Ready with one key for two causes, so the words
     are built from the task it refused: naming an owner beside the owner
     the rail shows is how the page contradicted itself. */
  function said(err, t, d) {
    if (err === 'too-early') {
      var bk = d && d.days != null ? d.days : backDays();
      return bk ? 'Choose a date within the last ' + bk + (bk === 1 ? ' day.' : ' days.') : 'Choose today\'s date.';
    }
    if (err === 'before-last') return 'Choose a date on or after ' + ((d && d.day) || 'the last move') + '.';
    if (err === 'after-next') return 'Choose a date on or before ' + ((d && d.day) || 'the next move') + '.';
    if (err === 'tasks-open' && d && d.open) {
      return d.open === 1 ? '1 task in this month is still open. Complete or cancel it first.' : d.open + ' tasks in this month are still open. Complete or cancel them first.';
    }
    if (err === 'plan-full' || err === 'plan-range' || err === 'extra-range') {
      var pl = d && d.planned ? d.planned : 0, pw = pl === 1 ? ' piece' : ' pieces';
      if (err === 'plan-full') {
        return d && d.left ? 'Only ' + d.left + ' of the ' + pl + ' planned' + pw + ' left. Choose Ad hoc, Goodwill or Other for the rest.'
          : 'The month\'s ' + pl + ' planned' + pw + ' are taken. Choose Ad hoc, Goodwill or Other.';
      }
      return err === 'plan-range' ? 'A Retainer post takes a number from 01 to ' + String(pl).padStart(2, '0') + '.'
        : 'An extra task takes a number after ' + String(pl).padStart(2, '0') + ', the last planned number.';
    }
    if (err === 'exists') return (d && d.period ? monthWord(d.period) : 'That month') + ' already exists for this client. Open it with Edit.';
    if (err === 'dates-required' && d && d.piece) return 'Post ' + d.piece + ' needs its Draft due, Due date and Post date.';
    if (err === 'code-taken') return d && d.task_no ? 'That code is already used by #WT' + String(d.task_no).padStart(5, '0') + '.' : 'That code is already used.';
    if (err === 'format-taken') return (d && d.family ? 'A ticked format already belongs to ' + d.family + '.' : 'A ticked format already belongs to another template.');
    if (err === 'ready-needs-owner-and-due' && t) {
      var need = [];
      /* A queue row carries no assignees; the queue's own read of the owner
         is what it knows. */
      if (!ownerId(t) && !(state.ownerIds && state.ownerIds[t.id])) need.push('assign someone');
      if (!t.current_final_due_at) need.push('set a due date');
      if (need.length) { var w = need.join(' and '); return w.charAt(0).toUpperCase() + w.slice(1) + ' before moving to Ready.'; }
    }
    return SAID[err] || ('Refused: ' + err + '.');
  }

  // ---- State ---------------------------------------------------------------
  var state = {
    tasks: null, stages: {}, workflows: [], templates: [], members: [], clients: [],
    owners: {}, ownerIds: {},   // task id → the live owner's name, and their id
    mineRaw: {},           // the Dashboard's own tasks, by id, for its step sheet
    find: '', scope: 'mine', filter: 'day', group: 'due', period: 'month', err: null,
    view: 'list',          // list | board | calendar: three readings of one set of rows
    wf: null,              // the workflow the board lays out
    month: null,           // the first day of the month the calendar shows
    notifs: [],            // my unread notifications
    task: null,            // the open task, as ops_task_json returned it
    pane: 'work',
    detail: { checklist: [], links: [], events: [], video: null },
    moved: null,           // the last stage move, named on the row the repaint draws
    tick: null,
    selecting: false,      // the list's ticks are showing
    picked: {},            // task id -> 1, for the ticked rows
    shown: []              // the rows the list last drew, which Select all means
  };

  /* Every stage in every workflow, keyed workflow id + '|' + key, so a row
     can name its own stage without a second read per task. */
  function stageOf(t) {
    if (!t) return null;
    return state.stages[t.workflow_id + '|' + t.stage_key] || null;
  }
  function stageLabel(t) {
    var s = stageOf(t);
    return (s && s.label) || String(t.stage_key || '').replace(/_/g, ' ');
  }
  /* WHAT THE FINAL DATE ACTUALLY PROMISES.
     It is the day the work is owed *at client review*, not a square on a
     calendar: a task still short of that stage when the date passes is late
     whatever its own stage says, and that is what an admin is shown. Asked
     for by the user on 2026-09-21.

     Where client review begins is the workflow's own to say, read off
     `stage_group` and not off a stage key, because the two seeded workflows
     name that stage differently and one somebody adds next year will again.
     Derived on every read and never stored: a flag written once by the move
     that caused it is wrong the moment somebody reverts. */
  function reviewFloor(wf) {
    var at = null;
    Object.keys(state.stages).forEach(function (k) {
      var s = state.stages[k];
      if (!s || s.workflow_id !== wf || s.stage_group !== 'client_review') return;
      if (at === null || s.position < at) at = s.position;
    });
    return at;
  }
  function isLate(t) {
    var dl = t && deadlineOf(t);
    if (dl && dl.over) return true;
    return dueLate(t);
  }
  /* The due date's own lateness, without a priority's deadline: a date is
     drawn red only once it has passed (2026-10-22, WRK-7). */
  function dueLate(t) {
    if (!t || !t.current_final_due_at) return false;
    /* A task that is finished was not late for being finished: whether it
       arrived on time is the record's question, not the queue's. */
    if (t.completed_at || t.cancelled_at) return false;
    var due = dayOf(t.current_final_due_at);
    if (!due || due.getTime() >= todayStart().getTime()) return false;
    var here = stageOf(t);
    var floor = reviewFloor(t.workflow_id);
    /* A workflow with no client review stage falls back to the plain reading
       of the date, which is what it meant before this rule existed. */
    if (floor === null || !here) return true;
    return here.position < floor;
  }
  /* The colour a stage carries is the portal's one vocabulary: amber while
     something waits, green once it is a fact, neutral otherwise. Blocked is
     red, because it is a refusal and not a caution. */
  /* Four families and no more, so a column of stages can be read down without
     becoming a rainbow: not started is mute, the work in hand is the ordinary
     case and carries no paint at all, anything waiting on a person is warn,
     anything cleared is green, and blocked is red because it is a refusal.
     Terminal-or-waiting was the whole of this rule before, so Intake, Ready,
     In progress, Shooting, Editing, Revision, Approved and Delivered all drew
     the same neutral control and nothing on the row said where the task had
     got to — which is the one thing the control exists to say. It keys on
     `stage_group`, which the workflow already carries, so a stage added to a
     workflow next year is toned by its own data and not by a list kept here. */
  /* A stored key is not a word on a screen. Details printed `reel` under a
     template named Reel and `simple` under a field offering Simple, so the
     record contradicted the form that filled it one tab away. The key stays
     what it is; what a person reads is named here, and anything a workflow of
     somebody's own adds falls through to sentence case rather than to the raw
     key. */
  /* The deliverable format, in the words the rate card sells it by. The older
     keys stay named, because a task created before the list changed still
     carries one. */
  var DELIVER_WORD = {
    ad_campaign: 'Ad Campaign', static: 'Graphic: Static', gif: 'Graphic: GIF',
    carousel: 'Graphic: Carousel', reels_30: 'Reels: up to 30s',
    reels_60: 'Reels: up to 60s', reels_120: 'Reels: up to 120s', report: 'Report',
    account_mgmt: 'Account Management', koc: 'KOC', kol: 'KOL', other: 'Other',
    reel: 'Reel', video: 'Video', story: 'Story', copywriting: 'Copywriting',
    design: 'Design', adhoc: 'Ad hoc request', graphic: 'Graphic'
  };
  /* What a task is for: engagement work is what a contract pays for, ad hoc
     is asked for outside it, goodwill is given, Other (key special) is anything else the
     team names. */
  var TASK_TYPE_WORD = { engagement: 'Retainer', adhoc: 'Ad hoc', goodwill: 'Goodwill', special: 'Other' };
  /* `simple` is the stored key and Light is the word the team uses for it. */
  var COMPLEX_WORD = { simple: 'Light', standard: 'Standard', complex: 'Complex' };
  /* Priority is how soon, on four words (2026-10-11): Urgent 1, High 2,
     Medium 4 (the key Low left when it was retired) and Normal 3; the fifth
     level an old row may still carry reads as Normal. RANK is the order they
     read in, since Medium's key sorts after Normal's. */
  var PRIORITY_WORD = { '1': 'Urgent', '2': 'High', '3': 'Normal', '4': 'Medium', '5': 'Normal' };
  var PRIORITY_RANK = { 1: 1, 2: 2, 4: 3, 3: 4, 5: 4 };
  var PRIORITY_OPTS = [['1', 'Urgent'], ['2', 'High'], ['4', 'Medium'], ['3', 'Normal']];
  function prioValue(t) { var p = Number(t && t.priority_level); return PRIORITY_WORD[p] && p !== 5 ? p : 3; }
  /* The database stores `other` where no format was chosen, so it reads as
     Not set, never as a format (2026-10-27, WORK-5). */
  function formatWord(t) {
    if (!t || !t.deliverable_type || t.deliverable_type === 'other') return '';
    return DELIVER_WORD[t.deliverable_type] || sentence(t.deliverable_type);
  }
  /* The format in a calendar cell's width: the family's own word, as the
     templates name it (Static, Carousel, Reel 30s), so the code and the
     format fit one line. */
  var FORMAT_SHORT = { static: 'Static', gif: 'GIF', carousel: 'Carousel', reels_30: 'Reel 30s',
    reels_60: 'Reel 60s', reels_120: 'Reel 120s', account_mgmt: 'Account' };
  function formatShort(t) {
    return (t && FORMAT_SHORT[t.deliverable_type]) || formatWord(t);
  }
  /* The format as a line under a name says it: once. A task made in bulk is
     named for its format, so "Graphic: Static" under "2609W101 Graphic:
     Static" is the same fact twice. */
  function metaFormat(t) {
    var f = formatWord(t);
    if (!f) return '';
    return String(t.title || '').toLowerCase().indexOf(f.toLowerCase()) > -1 ? '' : f;
  }
  /* Whose it is, as the row and the head say it: the client's name, the
     lead's name marked as a lead, or Internal. */
  function whoseWord(t) {
    var name = t.clients && t.clients.name;
    if (t.scope === 'internal') return 'Internal';
    if (t.scope === 'lead') return name ? 'Lead · ' + name : 'Lead';
    return name || '';
  }
  /* PRIORITY DEADLINES (2026-10-11, the user): a priority is a deadline from
     the moment it is set (`priority_at`, stamped by the database on creation
     and on every change of level; a task made Normal on the 1st and due the
     29th, raised to High on the 12th at 9am, is owed by the 14th at 9am):
     Urgent within 24 hours, High within 48, Medium within 72 (Business
     settings, `priority_{level}_hours`, as at the day it was set); Normal has
     none. The due date is never changed: a task is owed by whichever comes
     first, and late past it (`isLate`, `ops_report` alike). The count stops
     once the task reaches client review (an everyday task's Review, the
     workflow's first review where it has no client review) or is finished.
     On hold and Blocked are side lanes: the count goes on there. Worked out
     on every paint, never stored. */
  var PRIORITY_KEY = { 1: 'urgent', 2: 'high', 4: 'medium' };
  function prioHours(key, at) {
    return Number(window.ADspaceMoney.setting('priority_' + key + '_hours', at));
  }
  function deliverFloor(wf) {
    var at = reviewFloor(wf);
    if (at !== null) return at;
    Object.keys(state.stages).forEach(function (k) {
      var s = state.stages[k];
      if (!s || s.workflow_id !== wf || s.stage_group !== 'internal_review') return;
      if (at === null || s.position < at) at = s.position;
    });
    return at;
  }
  function deadlineOf(t) {
    var key = t && PRIORITY_KEY[Number(t.priority_level)];
    var setAt = t && (t.priority_at || t.created_at);
    if (!key || !setAt || isFinished(t)) return null;
    var made = new Date(setAt);
    if (isNaN(made.getTime())) return null;
    var here = stageOf(t), floor = deliverFloor(t.workflow_id);
    if (here && floor !== null && here.position >= floor && !/^(kiv|blocked)$/.test(here.stage_group || '')) return null;
    var hours = prioHours(key, setAt);
    var by = new Date(made.getTime() + hours * 36e5), ms = by.getTime() - Date.now();
    /* Whichever comes first: the due date is owed to its day's end, as the
       late rule reads it. */
    var dueEnd = t.current_final_due_at ? CK.start(CK.addDays(dateValue(t.current_final_due_at), 1)) : null;
    var span = Math.abs(ms), n = Math.floor(span / 36e5);
    /* A deadline over by more than a day reads in days, as the Dashboard
       counts them; a countdown keeps its hours (2026-10-22, WRK-6). */
    var dd = Math.floor(n / 24);
    var amount = ms < 0 && dd >= 1 ? dd + (dd === 1 ? ' day' : ' days') : n >= 1 ? n + 'h' : Math.max(1, Math.ceil(span / 6e4)) + 'm';
    return { key: key, word: PRIORITY_WORD[Number(t.priority_level)], hours: hours, set: made, by: by, over: ms < 0,
             first: !dueEnd || by.getTime() < dueEnd.getTime(),
             words: PRIORITY_WORD[Number(t.priority_level)] + ' · ' + amount + (ms < 0 ? ' over' : ' left') };
  }
  /* The row's and the card's mark (the user's D3 + B): a strip down the
     left edge in the level's colour, red once the deadline has passed
     (`.pri-urgent`, `.pri-high`, `.pri-medium`, `.pri-over`), and the
     deadline's words as a tag filled in the same colour, standing where the
     due date stands (the row's Due cell, the card's foot) until it is met.
     Normal, or a deadline met, draws neither. */
  function prioClass(d) { return d ? ' pri-' + (d.over ? 'over' : d.key) : ''; }
  function priorityChip(t, d) {
    d = d === undefined ? deadlineOf(t) : d;
    return d ? '<span class="task-pri is-' + (d.over ? 'over' : d.key) + '">' + esc(d.words) + '</span>' : '';
  }
  function sentence(s) {
    s = String(s || '').replace(/_/g, ' ');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  /* Every stage is a status, so every stage has its dot (2026-10-07): not
     started, set aside or closed is grey; work in hand, and work waiting on a
     review or a person, is still running and amber (App Store Connect's
     yellow: a process still happening); after approval the post is a fact
     and then a live one, so Approved, Scheduled and Live are green; Blocked
     needs acting on now and is red. A post taken down is an outcome: grey. */
  var STAGE_TONE = {
    intake: 'is-off', ready: 'is-off', kiv: 'is-off', cancelled: 'is-off', taken_down: 'is-off',
    active: 'is-warn', revision: 'is-warn',
    internal_review: 'is-warn', client_review: 'is-warn', waiting: 'is-warn', performance: 'is-warn',
    approved: 'is-ok', delivered: 'is-ok', done: 'is-ok', scheduled: 'is-ok', live: 'is-ok',
    blocked: 'is-danger'
  };
  /* WHEN A TASK IS NEXT OWED. Up to client review it is the final due date,
     the commitment. After approval the date that matters is the one the post
     goes out, and once it is live, the day its performance is reviewed —
     three days on. A post live since Monday is not "overdue" because its
     client review date has passed; it is due for review on Thursday. */
  var REVIEW_AFTER_DAYS = 7;
  function dueOf(t) {
    var s = stageOf(t), g = s ? s.stage_group : '';
    if (!isFinished(t) && (g === 'approved' || g === 'scheduled') && t.publish_at) return t.publish_at;
    if (!isFinished(t) && (g === 'live' || g === 'performance') && t.live_at) return plusDays(t.live_at, REVIEW_AFTER_DAYS);
    return t.current_final_due_at;
  }
  /* The word the due column puts before a date that is not the final due. */
  function dueLead(t) {
    var s = stageOf(t), g = s ? s.stage_group : '';
    if (isFinished(t)) return '';
    if ((g === 'approved' || g === 'scheduled') && t.publish_at) return 'Post';
    if ((g === 'live' || g === 'performance') && t.live_at) return 'Review';
    return '';
  }
  function stageTone(t) {
    var s = stageOf(t);
    if (!s) return '';
    if (STAGE_TONE[s.stage_group]) return STAGE_TONE[s.stage_group];
    /* A workflow of somebody's own making need not use the seeded groups, so
       the old test is the fallback and never the rule. */
    if (s.is_terminal) return 'is-ok';
    if (s.is_waiting || s.is_review || s.is_active_work) return 'is-warn';
    return 'is-off';
  }
  function isFinished(t) { return Boolean(t.completed_at || t.cancelled_at); }

  // ---- Reading -------------------------------------------------------------
  function loadCatalogue(then) {
    Promise.all([
      db.from('ops_workflows').select('id, key, name, active').order('key'),
      db.from('ops_workflow_stages').select('*').order('position'),
      db.from('ops_task_templates').select('*').eq('active', true).order('name'),
      db.from('team_members').select('id, name, email, active, capacity_minutes_week, staff_code, is_admin, role').eq('active', true).order('name'),
      /* The stage decides which list a client is offered on: Client is the
         clients engaged now, Lead the records not yet one. */
      db.from('clients').select('id, name, stage, slug, client_code').order('name'),
      /* Who takes tasks, as the database decides it (2026-10-18): the access
         map is no longer read from the team table. */
      db.rpc('team_task_takers')
    ]).then(function (r) {
      state.workflows = (r[0] && r[0].data) || [];
      state.stages = {};
      ((r[1] && r[1].data) || []).forEach(function (s) {
        state.stages[s.workflow_id + '|' + s.key] = s;
      });
      state.templates = (r[2] && r[2].data) || [];
      var takers = (r[5] && !r[5].error && Array.isArray(r[5].data)) ? r[5].data : null;
      state.members = ((r[3] && r[3].data) || []).sort(F.byStaff);
      if (takers) state.members.forEach(function (m) { m.takes_tasks = takers.indexOf(m.id) > -1; });
      state.clients = (r[4] && r[4].data) || [];
      /* A refused read of the clients is not an empty book: the New sheet
         names it where the client is picked (audit, 2026-10-03). */
      state.clientsErr = (r[4] && r[4].error) || null;
    }).catch(function (e) {
      state.clientsErr = e || { message: 'The clients could not be loaded.' };
    }).then(function () { then(); });
  }

  function load() {
    var box = $('workQueue');
    if (!box) return;
    if (!box.querySelector('.crm-table')) UI.skeleton(box, 5);
    state.err = null;
    /* The catalogue is read once a visit and Waiting for you on entering and
       after a decision: a press or a key typed reads only what it changed
       (2026-10-22, WRK-3). */
    var cat = state.catAt ? function (then) { then(); } : loadCatalogue;
    cat(function () {
      state.catAt = Date.now();
      /* The band names who asked, so it waits for the colleagues read. */
      if (state.waitDue) { state.waitDue = false; loadWaiting(); }
      /* The client's name comes off the join the policy already allows, and
         the owner off the live assignee rows. Neither is a second store: a
         task holds an id and the name is read where it lives.

         THE READ IS BOUNDED, AND OPEN WORK IS NOT PART OF THE BOUND. At eight
         contents a week across thirty clients this table gains about three
         hundred rows a month, so a single `.limit(500)` over everything
         stopped showing older work in week seven and said nothing at all
         about it. What grows without limit is *finished* work; what a person
         has to see is open work, however old, because a task overdue since
         August is the first thing the queue exists to show. So open work is
         read in full and closed work is read from the chosen period onward.
         Three reads rather than one `.or()`, because each is a plain filter
         and a cancelled task carries `cancelled_at` where a completed one
         carries `completed_at`. */
      /* The week is always read, because Completed today, the workload's
         Done this week and the undo after a completion all need it. */
      var since = new Date(Math.min(periodStart().getTime(), weekStart().getTime())).toISOString();
      var base = function () {
        return db.from('ops_tasks').select('*, clients(name, stage, logo_url)').is('archived_at', null)
          .order('current_final_due_at', { ascending: true, nullsFirst: false });
      };
      Promise.all([
        /* Open work is read whole, a page of a thousand at a time: PostgREST
           answers at most that many rows a read, so a team queue past it
           would end without a word (audit, 2026-10-03). The pages run in the
           id's order, the one no two rows share, and the queue's own order
           (the final date, undated last) is put back here. */
        readPages(function () {
          return db.from('ops_tasks').select('*, clients(name, stage, logo_url)').is('archived_at', null)
            .is('completed_at', null).is('cancelled_at', null).order('id');
        }).then(function (x) {
          if (x.data) x.data.sort(function (a, b) {
            var p = a.current_final_due_at, q = b.current_final_due_at;
            if (!p || !q) return p ? -1 : q ? 1 : 0;
            return p < q ? -1 : p > q ? 1 : 0;
          });
          return x;
        }),
        /* Finished work from the period on, read whole a thousand at a time:
           a limit of 500 dropped the newest of This year without a word
           (2026-10-22, WRK-4). */
        readPages(function () {
          return db.from('ops_tasks').select('*, clients(name, stage, logo_url)').is('archived_at', null)
            .gte('completed_at', since).order('id');
        }),
        readPages(function () {
          return db.from('ops_tasks').select('*, clients(name, stage, logo_url)').is('archived_at', null)
            .gte('cancelled_at', since).order('id');
        }),
        /* SEARCHING COMPLETED WORK asks the database, across every month:
           history is too long to hold in the browser, and a search that
           looked only at what happened to be loaded would say "no matches"
           about a task that exists. */
        state.find ? findAny(base, state.find) : Promise.resolve({ data: [] })
      ]).then(function (r) {
        if (r[0] && r[0].error) {
          state.err = r[0].error;
          UI.failLine(box, 'Your tasks', r[0].error.message, load);
          return;
        }
        /* A failed read of finished, cancelled or searched work is no
           empty list: it fails the list as the open work's does. Past the
           cap (`too-many`) the rows read are kept (audit 2026-11-15). */
        for (var k = 1; k < 4; k++) {
          var ek = r[k] && r[k].error;
          if (ek && ek.code !== 'too-many') {
            state.err = ek;
            UI.failLine(box, 'Your tasks', ek.message, load);
            return;
          }
        }
        /* One row can only be in one of the three, but a merge that trusted
           that would be a merge nobody had checked. */
        var seen = {};
        var tasks = [].concat((r[0] && r[0].data) || [], (r[1] && r[1].data) || [],
                              (r[2] && r[2].data) || [], (r[3] && r[3].data) || [])
          .filter(function (t) {
            if (seen[t.id]) return false;
            seen[t.id] = 1;
            return true;
          });
        return Promise.all([readOwners(tasks), nameClients(tasks), readExtras(tasks)]).then(function (q) {
          /* A refused read of who owns what is not an empty owner column:
             the scope, the grouping and the capacity strip all hang off it,
             and a queue that quietly says nobody owns anything is worse than
             one that says it could not be read. */
          if (q[0].error) {
            state.err = q[0].error;
            UI.failLine(box, 'Your tasks', q[0].error.message, load);
            return;
          }
          state.tasks = tasks;
          state.extras = q[2];
          state.owners = {};
          state.ownerIds = {};
          q[0].data.forEach(function (a) {
            if (a.responsibility !== 'owner') return;
            state.owners[a.task_id] = (a.team_members && a.team_members.name) || '';
            state.ownerIds[a.task_id] = a.team_member_id;
          });
          paint();
        });
      }).catch(function (e) {
        state.err = e;
        UI.failLine(box, 'Your tasks', (e && e.message) || String(e), load);
      });
    });
  }

  // Every row of a read, a thousand at a time (`ADspaceAPI.readPages`).
  /* The cap a caller names is kept (the search asks 5000; audit 2026-11-15). */
  function readPages(make, cap) { return window.ADspaceAPI.readPages(make, cap || 20000); }

  /* After a press on one task, that task alone is read again with who holds
     it, and the list repainted from it (2026-10-22, WRK-3). A refused read
     reads the list whole, as before. */
  function refreshOne(id) {
    if (!id || !state.tasks) { load(); return; }
    db.from('ops_tasks').select('*, clients(name, stage, logo_url)').eq('id', id).maybeSingle().then(function (r) {
      if (r.error) { load(); return; }
      var t = r.data, i = -1;
      state.tasks.forEach(function (x, k) { if (x.id === id) i = k; });
      if (!t || t.archived_at) {
        if (i > -1) state.tasks.splice(i, 1);
        paint();
        return;
      }
      return Promise.all([readOwners([t]), nameClients([t]), readExtras([t])]).then(function (q) {
        if (q[0].error) { load(); return; }
        state.extras = state.extras || {};
        state.extras[id] = q[2][id];
        delete state.owners[id]; delete state.ownerIds[id];
        q[0].data.forEach(function (a) {
          if (a.responsibility !== 'owner') return;
          state.owners[id] = (a.team_members && a.team_members.name) || '';
          state.ownerIds[id] = a.team_member_id;
        });
        if (i > -1) state.tasks[i] = t; else state.tasks.push(t);
        paint();
      });
    }).catch(function () { load(); });
  }
  /* A search asks the database alone and adds what it found to the tasks
     held, with who holds them; nothing else is read again (WRK-3). */
  var findSeq = 0;
  function searchOnly() {
    var q = state.find, seq = ++findSeq;
    if (!q || !state.tasks) { if (!state.tasks) load(); return; }
    findAny(function () { return db.from('ops_tasks').select('*, clients(name, stage, logo_url)').is('archived_at', null); }, q).then(function (r) {
      if (seq !== findSeq) return;
      /* A refused search is said, never drawn as No matches (audit 2026-11-15). */
      if (r.error) { UI.failLine($('workQueue'), 'Your tasks', r.error.message, searchOnly); return; }
      var have = {};
      state.tasks.forEach(function (t) { have[t.id] = 1; });
      var fresh = (r.data || []).filter(function (t) { return !have[t.id]; });
      if (!fresh.length) { paint(); return; }
      return Promise.all([readOwners(fresh), nameClients(fresh)]).then(function (o) {
        if (seq !== findSeq || o[0].error) return;
        o[0].data.forEach(function (a) {
          if (a.responsibility !== 'owner') return;
          state.owners[a.task_id] = (a.team_members && a.team_members.name) || '';
          state.ownerIds[a.task_id] = a.team_member_id;
        });
        state.tasks = state.tasks.concat(fresh);
        paint();
      });
    }).catch(function (e) {
      if (seq === findSeq) UI.failLine($('workQueue'), 'Your tasks', (e && e.message) || String(e), searchOnly);
    });
  }

  /* Who is on the tasks read, and in what capacity: the live assignee rows of
     those tasks alone, in parts small enough for an address. Read for every
     task in the company, the rows passed PostgREST's thousand within months
     and the owners past it went blank without a word (audit, 2026-10-03).
     The foreign key is named, because `ops_task_assignees` points at
     `team_members` twice (the person assigned and the person who did the
     assigning) and PostgREST refuses an embed it cannot resolve. Left bare,
     this read failed outright: every owner in the console was blank, Mine
     matched nothing, and the record's own owner select fell back to Nobody a
     moment after a save that had worked. */
  /* What a row and a board card show beside the name (v3, 2026-11-12):
     each open task's checklist (ticked of all) and its remarks still
     standing, read for the tasks read in one request a kind a 50, never
     one a task. A refused read leaves the marks off; it never fails the
     list. Parts of 50, not 150: a read answers 1,000 rows at most, and
     150 tasks' checklists passed it, leaving the bars short without a
     word (audit 2026-11-15). */
  function readExtras(tasks) {
    var ids = tasks.filter(function (t) { return !isFinished(t); }).map(function (t) { return t.id; }), parts = [], out = {};
    for (var i = 0; i < ids.length; i += 50) parts.push(ids.slice(i, i + 50));
    function slot(id) { return out[id] || (out[id] = { done: 0, of: 0, rem: 0 }); }
    return Promise.all(parts.map(function (part) {
      return Promise.all([
        db.from('ops_task_checklist_items').select('task_id, completed_at').in('task_id', part),
        db.from('ops_task_events').select('task_id, event_type').in('task_id', part).in('event_type', ['commented', 'comment_removed'])
      ]).then(function (r) {
        if (!r[0].error) (r[0].data || []).forEach(function (c) { var x = slot(c.task_id); x.of++; if (c.completed_at) x.done++; });
        if (!r[1].error) (r[1].data || []).forEach(function (e) { var x = slot(e.task_id); x.rem += e.event_type === 'commented' ? 1 : -1; });
      }).catch(function () {});
    })).then(function () { return out; });
  }

  function readOwners(tasks) {
    var ids = tasks.map(function (t) { return t.id; }), parts = [];
    for (var i = 0; i < ids.length; i += 150) parts.push(ids.slice(i, i + 150));
    return Promise.all(parts.map(function (part) {
      return db.from('ops_task_assignees')
        .select('task_id, responsibility, team_member_id,' +
                ' team_members!ops_task_assignees_team_member_id_fkey(name)')
        .in('task_id', part).is('ended_at', null);
    })).then(function (rs) {
      var out = { error: null, data: [] };
      rs.forEach(function (x) {
        if (x && x.error) out.error = out.error || x.error;
        else out.data = out.data.concat((x && x.data) || []);
      });
      return out;
    });
  }

  /* A task the colleague may see can hang off a client they may not (their
     own task on a client somebody else is in charge of): the client's row
     never arrives, so the join is empty and the row read No client. Its name
     alone is asked of the database for those tasks (`ops_task_clients`,
     tasks the caller may see only). A refusal leaves them as they were. */
  function nameClients(tasks) {
    var bare = tasks.filter(function (t) { return t.client_id && !(t.clients && t.clients.name); });
    if (!bare.length) return Promise.resolve();
    var ids = bare.map(function (t) { return t.id; });
    var put = function (r, stageToo) {
      var by = {};
      ((r && !r.error && r.data) || []).forEach(function (x) { by[x.task_id] = x; });
      bare.forEach(function (t) {
        var x = by[t.id];
        if (x) t.clients = { name: x.client_name, stage: stageToo ? x.client_stage : null };
      });
    };
    /* The client's stage rides with its name, so a paused or past client's
       open work reads as urgent delivery even where the client itself is out
       of the colleague's reach. The name alone answers until the database
       holds the newer function. */
    return db.rpc('ops_task_client_facts', { p_tasks: ids }).then(function (r) {
      if (r && !r.error) { put(r, true); return; }
      return db.rpc('ops_task_clients', { p_tasks: ids }).then(function (q) { put(q, false); });
    }).catch(function () {});
  }



  // ---- Everyday tasks, and the plain status every task is read by -------------
  /* A task is one finishable action. Most of them are on the everyday
     workflow, whose five states are the ones a person uses to talk about
     their day; a content deliverable keeps its detailed workflow, and the
     list reads it through the same five words, with the next step it needs
     said in the drawer. */
  function wfKey(t) {
    var w = (state.workflows || []).filter(function (x) { return x.id === t.workflow_id; })[0];
    return w ? w.key : '';
  }
  function isEveryday(t) { return wfKey(t) === 'task'; }
  var PLAIN = {
    todo: { word: 'To do', tone: 'is-off' },
    doing: { word: 'In progress', tone: 'is-warn' },
    waiting: { word: 'Waiting', tone: 'is-warn' },
    review: { word: 'Review', tone: 'is-warn' },
    done: { word: 'Done', tone: 'is-ok' },
    cancelled: { word: 'Cancelled', tone: 'is-off' }
  };
  /* The everyday stage each plain status is. */
  function plainOf(t) {
    if (t.cancelled_at) return 'cancelled';
    if (t.completed_at) return 'done';
    if (t.stage_key === 'blocked') return 'waiting';
    if (isEveryday(t)) return t.stage_key === 'complete' ? 'done' : (PLAIN[t.stage_key] ? t.stage_key : 'todo');
    var s = stageOf(t);
    var g = s ? s.stage_group : '';
    /* Scheduled and live wait on a date rather than on anybody's hands, so
       they read with the waiting work; a performance review is a review. */
    if (g === 'waiting' || g === 'kiv' || g === 'scheduled' || g === 'live') return 'waiting';
    if (g === 'internal_review' || g === 'client_review' || g === 'performance') return 'review';
    if (isWork(g) || g === 'revision' || g === 'approved' || g === 'delivered') return 'doing';
    if (g === 'done' || g === 'taken_down') return 'done';
    return 'todo';
  }
  function doneToday(t) {
    var d = dayOf(t.completed_at || t.cancelled_at);
    return Boolean(d && d.getTime() === todayStart().getTime());
  }
  /* Where the msg for an act goes: the drawer's own line while it is open. */
  function msgHere() { return 'dwMsg'; }

  // ---- The queue -----------------------------------------------------------
  /* How far back finished work is read. Never applied to open work. */
  /* The periods the user named on 2026-09-27: This week, This month, Last
     month, Last 7 days, Last 3 months, Last 6 months, This year. Every one
     runs to now except Last month, which ends where this month begins. */
  function periodStart() {
    var today = CK.today();
    var month = function (n) { return CK.start(CK.addMonths(today, n) + '-01'); };
    if (state.period === 'week') return weekStart();
    if (state.period === 'lastmonth') return month(-1);
    if (state.period === 'd7') return CK.start(CK.addDays(today, -6));
    if (state.period === 'q') return month(-2);
    if (state.period === 'h') return month(-5);
    if (state.period === 'year') return CK.start(today.slice(0, 4) + '-01-01');
    return month(0);
  }
  /* Where the period ends: now, but for Last month. */
  function periodEnd() {
    return state.period === 'lastmonth' ? CK.start(CK.today().slice(0, 7) + '-01') : null;
  }
  /* A SEARCH FINDS ANY TASK (the user, 2026-10-04: a finished task from
     last month could only be found by setting three controls). Whatever is
     typed is asked of every task the colleague may see, open or finished,
     any month: by its title, code or description, and by its number typed
     as #WT00001, WT1 or 1. The page's own filters and Whose work do not
     narrow a search. */
  /* ONE TASK SEARCH, My Work's and the Assistant's (2026-11-13, the code
     review): every word typed must match somewhere (the title, code,
     description, brief or client), words such as "the" or "task" are not
     asked for, a platform matches by any of its names (a short one, ig, fb,
     tt, yt, xhs, as a whole word: never inside "design"), a number finds its
     task (#WT01008, WT1008, task 1008), and a client's name finds its work.
     The database is asked for the longest word, read whole a thousand at a
     time, then held to every word: never cut before it is matched. */
  var FIND_FILLER = { the: 1, a: 1, an: 1, task: 1, tasks: 1, for: 1, of: 1, on: 1, my: 1, to: 1, and: 1, about: 1,
    with: 1, in: 1, find: 1, show: 1, me: 1, please: 1, all: 1 };
  /* A platform's names: its key, its words and its aliases, from Settings'
     one list (PLATFORMS, 2026-12-08). */
  function findAlias() {
    return window.ADspaceAPI.platformList(null).map(function (p) {
        return [p.key, String(p.name).toLowerCase()].concat(p.name_zh ? [p.name_zh] : [])
          .concat((p.aliases || []).map(function (a) { return String(a).toLowerCase(); }))
          .filter(function (w, i, all) { return all.indexOf(w) === i; });
      });
  }
  function findWords(text) {
    var all = String(text || '').toLowerCase().replace(/["\\%*,()_]/g, ' ').split(/\s+/).filter(Boolean);
    var kept = all.filter(function (w) { return !FIND_FILLER[w] && (w.length > 1 || /\d/.test(w)); });
    return kept.length ? kept : all.filter(function (w) { return w.length > 1; });
  }
  function findNames(w) {
    var al = findAlias();
    for (var i = 0; i < al.length; i++) if (al[i].indexOf(w) >= 0) return al[i];
    return [w];
  }
  function findHas(hay, n) {
    if (n.length > 3 || !/^[a-z]+$/.test(n) || findNames(n).length < 2) return hay.indexOf(n) >= 0;
    return new RegExp('(^|[^a-z0-9])' + n + '([^a-z0-9]|$)').test(hay);
  }
  function findNumber(words) {
    var n = /^#?(?:wt)?0*(\d{1,7})$/i.exec(words.join(''));
    return n ? Number(n[1]) : null;
  }
  function findMatch(hay, words, t) {
    var num = findNumber(words);
    if (num != null && t && Number(t.task_no) === num) return true;
    return words.length > 0 && words.every(function (w) { return findNames(w).some(function (n) { return findHas(hay, n); }); });
  }
  function findHay(t) {
    return [t.title, t.code, t.content_desc, t.description, t.clients && t.clients.name].join(' ').toLowerCase();
  }
  function taskSearch(make, text) {
    var words = findWords(text);
    if (!words.length) return Promise.resolve({ data: [] });
    var num = findNumber(words);
    var lead = words.slice().sort(function (x, y) { return y.length - x.length; })[0];
    var names = findNames(lead);
    return db.from('clients').select('id').or(names.map(function (n) { return 'name.ilike."%' + n + '%"'; }).join(',')).limit(200)
      .then(function (r) { return r.error ? [] : (r.data || []).map(function (c) { return c.id; }); },
            function () { return []; })
      .then(function (ids) {
        var ors = [];
        names.forEach(function (n) {
          ['title', 'code', 'content_desc', 'description'].forEach(function (c) { ors.push(c + '.ilike."%' + n + '%"'); });
        });
        if (ids.length) ors.push('client_id.in.(' + ids.join(',') + ')');
        if (num != null) ors.push('task_no.eq.' + num);
        return readPages(function () { return make().or(ors.join(',')).order('id'); }, 5000);
      }).then(function (r) {
        if (r.error && r.error.code !== 'too-many') return r;
        return { data: (r.data || []).filter(function (t) { return findMatch(findHay(t), words, t); }) };
      });
  }
  function findAny(make, text) { return taskSearch(make, text); }

  /* THE DAY, IN THE ORDER IT IS WORKED. What is overdue, what is due today,
     what is in hand, what is ready for review, what is coming, what is waiting
     on somebody else, and what was finished today. Nobody has to sort a list
     before they can read their day. */
  var BANDS = [
    { key: 'urgent',    name: 'Urgent delivery' },
    { key: 'open',      name: 'Open to take' },
    { key: 'overdue',   name: 'Overdue' },
    { key: 'today',     name: 'Due today' },
    { key: 'doing',     name: 'In progress' },
    { key: 'review',    name: 'Ready for review' },
    { key: 'upcoming',  name: 'Upcoming' },
    { key: 'nodate',    name: 'No due date' },
    { key: 'waiting',   name: 'Waiting' },
    { key: 'donetoday', name: 'Completed today' },
    { key: 'done',      name: 'Completed' }
  ];
  function bandOf(t) {
    if (isFinished(t)) return doneToday(t) ? 'donetoday' : 'done';
    if (urgentDelivery(t)) return 'urgent';
    if (takeable(t)) return 'open';
    var dl = deadlineOf(t), p = plainOf(t);
    var n = dl && dl.first ? daysAway(dl.by) : daysAway(dueOf(t));
    /* Overdue is the late rule itself, as the row's red date and the
       Dashboard read it: a task past its date but already at client review
       is not late, and falls through to its stage (audit 2026-11-15). */
    if (isLate(t)) return 'overdue';
    if (n === 0) return 'today';
    if (p === 'waiting') return 'waiting';
    if (p === 'doing') return 'doing';
    if (p === 'review') return 'review';
    return n === null ? 'nodate' : 'upcoming';
  }
  var PLAIN_ORDER = ['todo', 'doing', 'review', 'waiting', 'done', 'cancelled'];
  /* One line that places a task: whose it is, and the month's content it
     belongs to where it belongs to one. */
  function engName(t) {
    var c = (t.clients && t.clients.name) || '';
    var m = t.engagement_id && t.code_period ? monthWord(t.code_period) + ' content' : '';
    return [c, m].filter(Boolean).join(' · ');
  }

  /* THE AXIS. The same rows asked a different question: by day is what
     orders a day, by stage is where each piece of work has got to, by status
     is the same in five words across every workflow, by task owner is who is
     carrying it, by client is how the work is sold, by engagement is the
     month it belongs to. */
  /* Completed work is read by the month it was finished in, newest first:
     a year of it under one heading is a card nobody opens. */
  function doneMonth(t) {
    var d = new Date(t.completed_at || t.cancelled_at || t.updated_at || Date.now());
    return monthKey(d);
  }
  function groupsOf(rows) {
    var mode = state.group, out = [], by = {};
    function put(key, name, sort) {
      if (!by[key]) { by[key] = { key: key, name: name, sort: sort, rows: [] }; out.push(by[key]); }
      return by[key];
    }
    /* Completed, read by day, is read by month instead: every row in it is
       finished, so the bands of a day would put them all under one. */
    var byMonth = mode === 'due' && state.filter === 'done';
    var wfPos = {};
    (state.workflows || []).forEach(function (w, i) { wfPos[w.id] = i; });
    rows.forEach(function (t) {
      if (byMonth) {
        var mk = doneMonth(t);
        put('m-' + mk, monthWord(mk), mk).rows.push(t);
      } else if (mode === 'client') {
        var c = (t.clients && t.clients.name) || (t.scope === 'internal' ? 'Internal' : 'No client');
        put('c-' + c, c, c).rows.push(t);
      } else if (mode === 'status') {
        var p = plainOf(t);
        put('s-' + p, PLAIN[p].word, String(PLAIN_ORDER.indexOf(p))).rows.push(t);
      } else if (mode === 'stage') {
        /* The stage itself, named as the workflow names it. Two workflows
           that call a stage the same thing share one card, ordered where the
           first of them puts it. */
        var s = stageOf(t);
        var lab = isFinished(t) && !s ? 'Finished' : stageLabel(t);
        var pos = s ? String(wfPos[s.workflow_id] || 0).padStart(2, '0') + String(s.position).padStart(3, '0') : '99999';
        var g = put('g-' + lab.toLowerCase(), lab, pos);
        if (pos < g.sort) g.sort = pos;
        g.rows.push(t);
      } else if (mode === 'owner') {
        var o = state.owners[t.id] || '';
        put('o-' + (o || 'none'), o || 'Unassigned', o ? '1' + o : '2').rows.push(t);
      } else if (mode === 'engagement') {
        var e = t.engagement_id ? engName(t) || 'Month' : '';
        put('e-' + (t.engagement_id || 'none'), e || 'No month', e ? '1' + e : '2').rows.push(t);
      } else {
        var b = bandOf(t);
        put(b, (BANDS.filter(function (x) { return x.key === b; })[0] || {}).name || b,
            String(BANDS.map(function (x) { return x.key; }).indexOf(b))).rows.push(t);
      }
    });
    if (byMonth) {
      out.sort(function (a, b) { return String(b.sort).localeCompare(String(a.sort)); });
    } else if (mode === 'due') {
      var order = BANDS.map(function (x) { return x.key; });
      out.sort(function (a, b) { return order.indexOf(a.key) - order.indexOf(b.key); });
      /* A VIC client's work leads each band (2026-10-15), Urgent delivery
         being a band of its own above them; the order is otherwise kept. */
      var A = window.ADspaceAdmin;
      if (A && A.vicFirst) out.forEach(function (g) { g.rows = A.vicFirst(g.rows, function (t) { return t.client_id; }); });
    } else {
      out.sort(function (a, b) { return String(a.sort).localeCompare(String(b.sort)); });
    }
    return out;
  }
  /* By day every band is worth reading except what is finished: Completed
     today and the older Completed card stay shut until they are opened, so
     finished work is one press away and never in the way. Completed, read by
     month, opens this month and shuts the rest. Off the day axis the
     headings are the page: thirty client cards with a count each are
     scanned, thirty open ones are not. */
  function shutByDefault(g) {
    if (state.group === 'due' && state.filter === 'done') return g.key !== 'm-' + monthKey(new Date());
    if (state.group !== 'due') return true;
    return g.key === 'done' || g.key === 'donetoday';
  }
  /* The Overdue band's heading says it once; a mark repeating the heading
     ("Overdue 1 Overdue") is gone (2026-10-07). */
  function marksOf(g) {
    if (state.group === 'due') return '';
    var late = g.rows.filter(function (t) {
      return !isFinished(t) && daysAway(dueOf(t)) < 0;
    }).length;
    return late ? '<span class="tone is-danger">' + late + ' overdue</span>' : '';
  }

  /* WHAT IS SHOWN: open work, finished work, or both. Open is the day's
     queue (finished today stays in its shut band). Where a task has got to
     is the grouping's question (By stage, By status), never a second filter
     saying it again (the user, 2026-10-04). */
  function inFilter(t) {
    var f = state.filter || 'day';
    var fin = isFinished(t);
    if (f === 'all') return !fin || inPeriod(t);
    if (f === 'done') return fin && inPeriod(t);
    return fin ? doneToday(t) : true;
  }
  /* Finished work is listed only inside the chosen period: the week is
     always read (Completed today), so a period it overhangs, or Last month,
     which ends where this month begins, holds rows the read brought along. */
  function inPeriod(t) {
    var at = new Date(t.completed_at || t.cancelled_at).getTime();
    var end = periodEnd();
    return at >= periodStart().getTime() && (!end || at < end.getTime());
  }
  function inScope(t) {
    if (state.scope === 'all') return true;
    var me = bridge.me && bridge.me();
    if (!me || !me.id) return true;
    /* The whole team's queue arrives where `ops.all` is granted, so every
       view here is a filter over what came back and never a second read.
       Keyed on the id and not the name: two colleagues can share a first
       name, and a rename would quietly empty somebody's queue. */
    if (state.scope === 'created') return t.created_by === me.id;
    return state.ownerIds[t.id] === me.id || takeable(t);
  }
  /* OPEN TO TAKE (2026-10-04). A Task Owner offers a task to the team, and
     any colleague at My Work Work takes it and becomes its owner: work
     pulled, never pushed, and never without an owner. An offered task is
     in everybody's own queue, in its own band at the top, until it is
     taken, withdrawn or handed on. */
  function offered(t) { return !!(t && t.open_at) && !isFinished(t); }
  /* URGENT DELIVERY (2026-10-04). A client paused or ended at its invoice
     period may still be owed revisions and reviews; every unfinished task of
     theirs reads as urgent delivery, worked out from the client's stage on
     each load and never written to the task, so the client moving back to
     Active clears it and nobody's own priority is touched. */
  function urgentDelivery(t) {
    var st = t && t.clients && t.clients.stage;
    return (st === 'paused' || st === 'past') && !isFinished(t);
  }
  /* DELAYED (2026-11-05): a post marked delayed from its month's Accounts
     Report stays marked for attention until it goes live; its dates are
     left as planned, so it still reads late. */
  function delayed(t) {
    return !!(t && t.delayed_at) && !isFinished(t) && ['live', 'performance_review'].indexOf(t.stage_key) < 0;
  }
  function takeable(t) {
    return offered(t) && may('ops', 'work') && (state.ownerIds[t.id] || ownerId(t)) !== myId();
  }
  /* `say` names a refusal where the act was pressed: under the row, or in
     the task's sheet or record. */
  function offerTask(t, on, say, done) {
    db.rpc('ops_set_open', { p_task: t.id, p_on: on }).then(function (r) {
      var d = r.data;
      if (r.error || (d && d.error)) { say(r.error ? r.error.message : said(d.error, t)); return; }
      state.rowSaid = { id: t.id, word: on ? 'Open to take.' : 'Offer withdrawn.' };
      done();
    }).catch(function (e) { say((e && e.message) || String(e)); });
  }
  /* The task's own ⋯ (its sheet and its record): the items drawn only where
     they apply, and the task read again after the act. */
  function offerItems(menu, t) {
    var fin = isFinished(t);
    menu.querySelector('[data-a="take"]').hidden = !takeable(t);
    menu.querySelector('[data-a="offer"]').hidden = fin || offered(t) || !mayMove(t);
    menu.querySelector('[data-a="unoffer"]').hidden = fin || !offered(t) || !mayMove(t);
  }
  function offerAct(a, t, msgId) {
    if (a !== 'take' && a !== 'offer' && a !== 'unoffer') return;
    var say = function (x) { msg(msgId, x, 'err'); };
    var after = function (refused) {
      if (state.drawer) state.drawerDirty = true;
      readTask(t.id, function () {
        if (!refused) msg(msgId, state.rowSaid ? state.rowSaid.word : 'Saved.', 'ok');
        state.rowSaid = null;
      });
    };
    if (a === 'take') takeTask(t, say, after);
    else offerTask(t, a === 'offer', say, after);
  }
  function takeTask(t, say, done) {
    var was = state.owners[t.id] || nameOf(ownerId(t));
    ADspaceConfirm.ask({
      title: 'Take ' + (serialOf(t) || 'this task') + '?',
      body: 'It will be assigned to you' + (was ? ', and ' + was + ' will be told.' : '.'),
      go: 'Take'
    }, function () {
      db.rpc('ops_take_task', { p_task: t.id, p_version: t.version }).then(function (r) {
        var d = r.data;
        if (r.error || (d && d.error)) { say(r.error ? r.error.message : said(d.error, t)); if (d && d.error) done(true); return; }
        state.rowSaid = { id: t.id, word: 'Assigned to you.' };
        done();
      }).catch(function (e) { say((e && e.message) || String(e)); });
    });
  }
  function matches(t) {
    if (!state.find) return true;
    var hay = [t.title, t.code, t.content_desc, t.description, t.remarks,
               formatWord(t), TASK_TYPE_WORD[t.task_type] || t.task_type,
               (t.clients && t.clients.name), state.owners[t.id],
               serialOf(t), stageLabel(t)].join(' ').toLowerCase();
    /* A number is found whether it is typed with the hash or without it;
       the words typed as the database search reads them (taskSearch). */
    return hay.indexOf(state.find) > -1 || hay.indexOf('#' + state.find) > -1 || findMatch(hay, findWords(state.find), t);
  }
  /* Inside a band the rows read by how soon, then by when: an Urgent task
     owed on Friday sits above a Normal one owed on Thursday, because the band
     has already said which week it is. */
  /* A card's rows (2026-11-03, the user: "the more user friendly sequencing
     order"): finished work newest finished first, so what was just done is
     at the top; open work a VIC client's first, then by priority and due
     date. The VIC order was once set on the band and undone by this sort. */
  function rowOrder(a, b) {
    var fa = isFinished(a), fb = isFinished(b);
    if (fa !== fb) return fa ? 1 : -1;
    if (fa) {
      var ea = a.completed_at || a.cancelled_at || '', eb = b.completed_at || b.cancelled_at || '';
      return ea > eb ? -1 : ea < eb ? 1 : 0;
    }
    var A = window.ADspaceAdmin;
    if (A && A.vic) {
      var va = A.vic(a.client_id) ? 0 : 1, vb = A.vic(b.client_id) ? 0 : 1;
      if (va !== vb) return va - vb;
    }
    return byPriority(a, b);
  }
  function byPriority(a, b) {
    var pa = PRIORITY_RANK[prioValue(a)], pb = PRIORITY_RANK[prioValue(b)];
    if (pa !== pb) return pa - pb;
    var da = a.current_final_due_at || '9999', dbb = b.current_final_due_at || '9999';
    return da < dbb ? -1 : da > dbb ? 1 : 0;
  }

  /* Which container the view draws in. The other two are hidden, and the
     capacity strip draws only with the board, where the question it answers
     (who has room this week) is the question being asked. */
  function viewBox() {
    var list = $('workQueue'), board = $('workBoard'), cal = $('workCal');
    var wc = $('workClients'), out = $('workOut');
    if (wc) wc.hidden = state.view !== 'months';
    if (out) out.hidden = state.view !== 'outstation';
    if (list) list.hidden = state.view !== 'list';
    if (board) board.hidden = state.view !== 'board';
    if (cal) cal.hidden = state.view !== 'calendar';
    return state.view === 'board' ? board
         : state.view === 'months' ? wc
         : state.view === 'outstation' ? out
         : state.view === 'calendar' ? cal : list;
  }

  /* WAITING FOR YOU (2026-10-08, the user: "All yes"). Every decision
     somebody is waiting on this colleague for, gathered from where each one
     lives, above the day's bands: an extension they decide, a report they
     review, a draft to check on a campaign they run, and a request or a
     client's changes on a client they are in charge of. Each read runs under
     the reader's own access and asks its section first; a refused read drops
     its own lines and never the band. Late first, then the longest waiting.
     An extension is decided in its row (its reason beside it, as the task's
     own sheet allows); every other line opens where the work is. The bell
     says what happened; this says what still needs you, until it is
     answered. Drawn only on the list, on your own open work, unsearched. */
  var WAIT_SEQ = 0;
  function agoWord(ts) {
    var ms = Date.now() - new Date(ts).getTime();
    if (!(ms >= 0)) return '';
    var h = Math.floor(ms / 3600000);
    if (h < 1) return 'Just now';
    if (h < 24) return h + (h === 1 ? ' hour' : ' hours');
    var d = Math.floor(h / 24);
    return d + (d === 1 ? ' day' : ' days');
  }
  /* Days late on Malaysia's calendar: the days from the due day to today.
     Given the start of the due day, the old reading (whole 24 hours plus
     one) said "2 days late" of a task due 14 Nov at 10am on the 15th; the
     report's due moment (23:59 of its day) reads the same either way
     (audit 2026-11-15). */
  function lateDaysOf(due) {
    var C = window.ADspaceClock;
    return C.dayNo(Date.now()) - C.dayNo(due.getTime());
  }
  function lateWord(due) {
    var d = Math.max(1, lateDaysOf(due));
    return d + (d === 1 ? ' day late' : ' days late');
  }
  function settled(p) {
    return p.then(function (r) { return r && !r.error ? (r.data || []) : null; }, function () { return null; });
  }
  /* Waiting for you names a report's period and a candidate's step in
     their scripts' words: fetched first where this colleague is shown
     either (ON DEMAND, 2026-11-22); a fetch that fails still draws. */
  function loadWaiting() {
    var me = bridge.me && bridge.me();
    if (!me || !me.id) { state.waiting = []; paintWaiting(); return Promise.resolve(); }
    var want = [may('reports', 'view') && 'smreport', bridge.hiringOk && bridge.hiringOk() && 'hiring'].filter(Boolean);
    if (!bridge.need || !want.length) return waitingNow(me);
    return bridge.need(want).catch(function () {}).then(function () { return waitingNow(me); });
  }
  function waitingNow(me) {
    var seq = ++WAIT_SEQ, rows = [];
    var jobs = [];
    /* A refused or failed read is said, never drawn as nothing waiting
       (2026-10-22, WRK-5). */
    var failed = [];
    var got = function (p, label) {
      return settled(p).then(function (r) { if (r === null && failed.indexOf(label) < 0) failed.push(label); return r; });
    };
    /* What has waited on a client's approval past the Business setting
       (2026-10-10) is offered Remind on WhatsApp, where the approval
       reminder's template is on and this colleague may send it. */
    var MONEY = window.ADspaceMoney, WA = window.ADspaceWhatsApp;
    var waitDays = Number(MONEY.setting('approval_reminder_days'));
    var overdue = function (at) { return at && Date.now() - Date.parse(at) >= waitDays * 86400000; };
    var remind = false;
    if (WA && WA.may && WA.may('approval')) jobs.push(WA.on('approval').then(function (yes) { remind = yes; }, function () {}));
    // An extension asked of you: you set the date it would move.
    if (may('ops', 'view')) jobs.push(got(db.from('ops_due_requests')
      .select('id, task_id, kind, wants_at, reason, asked_by, asked_at').eq('decider_id', me.id).eq('state', 'asked'), 'Extensions')
      .then(function (asks) {
        if (!asks || !asks.length) return;
        var ids = asks.map(function (q) { return q.task_id; });
        return got(db.from('ops_tasks').select('id, title, code, content_desc, client_id, clients(name)').in('id', ids), 'Extensions').then(function (tasks) {
          var byId = {};
          (tasks || []).forEach(function (t) { byId[t.id] = t; });
          asks.forEach(function (q) {
            var t = byId[q.task_id] || {};
            rows.push({ key: 'ext:' + q.id, section: 'work', at: q.asked_at, client: t.client_id,
              title: t.content_desc || t.title || t.code || 'Task', state: 'Extension requested',
              meta: ['To ' + shortDay(q.wants_at), reasonWord(q.reason)].filter(Boolean).join(' · '),
              open: function () { openDrawer(q.task_id); }, request: q.id, task: q.task_id });
          });
        });
      }));
    // A report submitted to you to confirm.
    if (may('reports', 'view')) jobs.push(got(db.from('sm_reports')
      .select('id, kind, title, period_start, period_end, submitted_at, submitted_by, brand_name, client_id, clients!sm_reports_client_id_fkey(name)')
      .eq('status', 'review').eq('reviewer_id', me.id), 'Reports').then(function (list) {
        (list || []).forEach(function (r) {
          var SM = window.ADspaceSmReport, MON = window.ADspaceMoney;
          var days = Number(MON.setting('report_due_days', r.period_end));
          var due = r.period_end ? new Date(new Date(r.period_end + 'T23:59:59' + window.ADspaceClock.SUFFIX).getTime() + days * 86400000) : null;
          var late = due && Date.now() > due.getTime();
          rows.push({ key: 'rep:' + r.id, section: 'reports', at: r.submitted_at, late: late, client: r.client_id,
            age: late ? lateWord(due) : '',
            title: r.brand_name || (r.clients && r.clients.name) || 'Client', state: 'Pending review',
            meta: [REPORT_WORD[r.kind] || REPORT_WORD.social, wholeMonth(r.period_start, r.period_end) ? CK.month(r.period_start)
              : (SM && SM.periodWord ? SM.periodWord(r.period_start, r.period_end) : '')].filter(Boolean).join(' · '),
            url: '/admin/?s=reports&report=' + encodeURIComponent(r.id) });
        });
      }));
    /* A candidate's step on their page that waits on you (2026-11-21): a
       time chosen, other times asked for or an offer declined to the
       candidate's Owners and the part; an offer accepted or a contract
       signed to the part, which confirms it. It stays until a colleague
       acts. */
    var HIR = window.ADspaceHiring;
    if (HIR && bridge.hiringOk && bridge.hiringOk()) jobs.push(got(db.rpc('hiring_waiting').then(function (r) {
      return r.error || !r.data || r.data.error ? { error: r.error || r.data } : { data: r.data.rows || [] };
    }), 'Hiring').then(function (list) {
      (list || []).forEach(function (c) {
        rows.push({ key: 'hir:' + c.id, section: 'hiring', at: c.at, title: c.name, state: HIR.STEP[c.step] || '',
          meta: c.position, url: '/admin/?s=hiring&candidate=' + encodeURIComponent(c.id) });
      });
    }));
    /* A Delete pressed at Edit waits on an admin (js/delreq.js): each
       request another colleague made is a row here, opening the requests
       (the Settings review, 2026-11-26); Settings keeps the count. */
    var DR = window.ADspaceDelReq, AD = window.ADspaceAdmin;
    if (DR && AD && AD.isAdmin && AD.isAdmin()) jobs.push(got(db.rpc('delete_requests_list').then(function (r) {
      return r.error || !r.data || !r.data.ok ? { error: r.error || r.data } : { data: r.data.rows || [] };
    }), 'Delete requests').then(function (list) {
      (list || []).forEach(function (x) {
        if (x.mine || !(x.state === 'open' || x.state === 'approving')) return;
        rows.push({ key: 'del:' + x.id, section: String(x.section || 'team').split('.')[0], at: x.at, title: x.label || x.word || 'Delete request', state: 'Requested',
          meta: [x.word ? 'Delete ' + String(x.word).toLowerCase() : 'Delete', x.by ? 'By ' + x.by : ''].filter(Boolean).join(' · '),
          open: function () { DR.open(); } });
      });
    }));
    // A draft handed in on a campaign you run, and a client of yours waiting.
    /* Whose they are is the colleague's id, never the name a record holds
       (restructure release 2, 2026-11-28). */
    if (me.id) {
      if (may('campaigns.campaigns', 'view')) jobs.push(got(db.from('campaigns').select('id, title, client_id, access_token, clients(name)').eq('owner_id', me.id), 'Creators')
        .then(function (camps) {
          if (!camps || !camps.length) return;
          var title = {}, campById = {};
          camps.forEach(function (c0) { title[c0.id] = c0.title; campById[c0.id] = c0; });
          return got(db.from('campaign_options').select('id, campaign_id, state, submitted_at, revision_round, creators(name)')
            .in('campaign_id', camps.map(function (c0) { return c0.id; })).in('state', ['submitted', 'reviewing']), 'Creators').then(function (opts) {
              var urlOf = function (o) { return '/admin/?s=campaigns&campaign=' + encodeURIComponent(o.campaign_id) + '&pane=creators'; };
              (opts || []).forEach(function (o) {
                if (o.state !== 'submitted') return;
                rows.push({ key: 'qc:' + o.id, section: 'campaigns', at: o.submitted_at, client: (campById[o.campaign_id] || {}).client_id,
                  title: (o.creators && o.creators.name) || 'Creator', state: 'Submitted',
                  meta: [title[o.campaign_id], o.revision_round > 1 ? 'Round ' + o.revision_round : ''].filter(Boolean).join(' · '),
                  url: urlOf(o) });
              });
              /* A draft released to the client waits on them from its last
                 quality check. */
              var asked = (opts || []).filter(function (o) { return o.state === 'reviewing'; });
              if (!asked.length) return;
              return got(db.from('option_qc').select('option_id, checked_at').in('option_id', asked.map(function (o) { return o.id; })), 'Creators')
                .then(function (checks) {
                  var since = {};
                  (checks || []).forEach(function (q) { if (!since[q.option_id] || q.checked_at > since[q.option_id]) since[q.option_id] = q.checked_at; });
                  asked.forEach(function (o) {
                    var at = since[o.id], cp = campById[o.campaign_id] || {}, who = (o.creators && o.creators.name) || 'Creator';
                    if (!overdue(at) || !cp.client_id) return;
                    rows.push({ key: 'ap:' + o.id, section: 'campaigns', at: at, client: cp.client_id,
                      title: (cp.clients && cp.clients.name) || 'Client', state: 'Awaiting approval',
                      meta: [who + '\'s draft', cp.title].filter(Boolean).join(' · '),
                      url: urlOf(o),
                      remind: { clientId: cp.client_id, ref: o.id, what: who + '\'s draft for ' + (String(cp.title || '').trim() || 'your campaign'),
                        link: cp.access_token ? location.origin + '/creators/?k=' + encodeURIComponent(cp.access_token) : '' } });
                  });
                });
            });
        }));
      if (may('clients', 'view')) jobs.push(got(db.from('clients').select('id, name, slug, access_token').eq('owner_id', me.id), 'Clients')
        .then(function (mine) {
          if (!mine || !mine.length) return;
          var byId = {}, ids = mine.map(function (c0) { byId[c0.id] = c0; return c0.id; });
          var keyOf = function (c0) { return encodeURIComponent((c0 && (c0.slug || c0.id)) || ''); };
          var sub = [];
          if (may('clients.requests', 'view')) sub.push(got(db.from('client_requests')
            .select('id, client_id, kind, service_label, created_at').in('client_id', ids).eq('state', 'requested').is('withdrawn_at', null), 'Client requests')
            .then(function (reqs) {
              (reqs || []).forEach(function (q) {
                var c0 = byId[q.client_id] || {};
                rows.push({ key: 'req:' + q.id, section: 'clients', at: q.created_at, client: q.client_id,
                  title: c0.name || 'Client', state: 'Requested',
                  meta: [((window.ADspaceWords || {}).en || {}).rqKind ? (window.ADspaceWords.en.rqKind[q.kind] || q.kind) : q.kind, q.service_label].filter(Boolean).join(' · '),
                  url: '/admin/?client=' + keyOf(c0) + '&tab=services' });
              });
            }));
          if (may('review.sets', 'view')) sub.push(got(db.from('batches').select('id, title, client_id, published_at')
            .in('client_id', ids).eq('published', true), 'Content Review').then(function (sets) {
              if (!sets || !sets.length) return;
              var setById = {};
              sets.forEach(function (b) { setById[b.id] = b; });
              /* Counted by the database in one request (`review_set_counts`):
                 a read of every post and decision stopped at a thousand rows. */
              /* A thousand rows at a time: one a set, so past a thousand
                 sets the rest were lost (the audit of 2026-10-26, finding 4). */
              return got(readPages(function () { return db.rpc('review_set_counts', { p_sets: sets.map(function (b) { return b.id; }) }).order('set_id'); }), 'Content Review')
                .then(function (counts) {
                  (counts || []).forEach(function (k) {
                    var b = setById[k.set_id];
                    if (!b) return;
                    var c0 = byId[b.client_id] || {};
                    if (k.n_changes) rows.push({ key: 'cr:' + b.id, section: 'review', at: k.changes_since, client: b.client_id,
                      title: c0.name || 'Client', state: 'Changes requested',
                      meta: [k.n_changes + (k.n_changes === 1 ? ' post' : ' posts'), b.title].filter(Boolean).join(' · '),
                      url: '/admin/?s=review&client=' + keyOf(c0) + '&set=' + encodeURIComponent(b.id) });
                    /* A published set with posts the client has not decided,
                       waiting from its publishing. */
                    var n = k.n_undecided;
                    if (!n || !overdue(b.published_at)) return;
                    rows.push({ key: 'ap:' + b.id, section: 'review', at: b.published_at, client: b.client_id,
                      title: c0.name || 'Client', state: 'Awaiting approval',
                      meta: [n + (n === 1 ? ' post' : ' posts'), b.title].filter(Boolean).join(' · '),
                      url: '/admin/?s=review&client=' + keyOf(c0) + '&set=' + encodeURIComponent(b.id),
                      remind: { clientId: b.client_id, ref: b.id,
                        what: n + (n === 1 ? ' post' : ' posts') + (b.title ? ' in ' + b.title : ''),
                        link: c0.access_token ? location.origin + '/review/?k=' + encodeURIComponent(c0.access_token) : '' } });
                  });
                });
            }));
          return Promise.all(sub);
        }));
    }
    return Promise.all(jobs).then(function () {
      if (seq !== WAIT_SEQ) return;
      var A = window.ADspaceAdmin, vic = function (r) { return Boolean(A && A.vic && A.vic(r.client)); };
      rows.sort(function (a, b) {
        /* A VIC client's first (2026-10-15), then what is late, then the oldest. */
        if (vic(a) !== vic(b)) return vic(a) ? -1 : 1;
        if (Boolean(a.late) !== Boolean(b.late)) return a.late ? -1 : 1;
        return String(a.at || '') < String(b.at || '') ? -1 : 1;
      });
      if (!remind) rows.forEach(function (r) { delete r.remind; });
      state.waiting = rows;
      state.waitFail = failed;
      paintWaiting();
    });
  }
  /* THE DASHBOARD'S ME TAB (2026-11-13; the user: the Dashboard for every
     colleague, its Today list their own): the colleague's open tasks as My
     Work reads them (late by its rule, the deadline's words), and what waits
     on their decision, read through the same reads as Waiting for you. A
     refused read is said, never drawn as nothing. */
  /* The working day before a day: weekends and public holidays passed over. */
  function prevWorkday(d) {
    var x = CK.addDays(d, -1);
    for (var i = 0; i < 14; i++) {
      var w = new Date(x + 'T12:00:00Z').getUTCDay();
      if (w !== 0 && w !== 6 && !(HOL && HOL[x])) return x;
      x = CK.addDays(x, -1);
    }
    return x;
  }
  /* WAS IT HANDED OVER YESTERDAY? (QR, 2026-12-09): a first draft or a
     due date whose day was the last working day, and the task not yet past
     that step, asks whether the hand-over happened then but was entered
     late; the step it takes and the day, where moves may be dated back. */
  function handedQ(t, yday) {
    if (!backDays() || CK.addDays(CK.today(), -backDays()) > yday) return null;
    var line = stagesOf(t.workflow_id), at = function (g) { return line.filter(function (s) { return s.stage_group === g; })[0]; };
    var cur = state.stages[t.workflow_id + '|' + t.stage_key], ir = at('internal_review'), cr = at('client_review');
    if (!cur || ['waiting', 'blocked', 'kiv', 'cancelled'].indexOf(cur.stage_group) > -1) return null;
    if (ir && t.current_first_draft_due_at && CK.day(t.current_first_draft_due_at) === yday && !t.first_draft_submitted_at && cur.position < ir.position)
      return { key: ir.key, day: yday };
    if (cr && t.current_final_due_at && CK.day(t.current_final_due_at) === yday && (!ir || cur.position >= ir.position) && cur.position < cr.position)
      return { key: cr.key, day: yday };
    return null;
  }
  function mine() {
    var me = bridge.me && bridge.me();
    if (!me || !me.id || !may('ops', 'view')) return Promise.resolve({ tasks: [], waiting: [], failed: [] });
    var cat = state.catAt ? Promise.resolve() : new Promise(function (ok) { loadCatalogue(function () { state.catAt = Date.now(); ok(); }); });
    var failed = [], since = {}, ticks = {};
    var tasks = cat.then(function () {
      return readPages(function () {
        return db.from('ops_task_assignees').select('task_id, assigned_at').eq('team_member_id', me.id)
          .eq('responsibility', 'owner').is('ended_at', null).order('task_id');
      });
    }).then(function (r) {
      if (r.error) { failed.push('Tasks'); return []; }
      var ids = (r.data || []).map(function (a) { return a.task_id; }), parts = [];
      (r.data || []).forEach(function (a) { since[a.task_id] = a.assigned_at; });
      for (var i = 0; i < ids.length; i += 150) parts.push(ids.slice(i, i + 150));
      return Promise.all(parts.map(function (part) {
        return db.from('ops_tasks').select('*, clients(name, stage, logo_url, slug)').in('id', part)
          .is('archived_at', null).is('completed_at', null).is('cancelled_at', null);
      })).then(function (rs) {
        var out = [];
        rs.forEach(function (x) { if (x.error) { if (failed.indexOf('Tasks') < 0) failed.push('Tasks'); } else out = out.concat(x.data || []); });
        /* The checklist ticked of all, for the ring on each row (phase 4,
           2026-11-13); a refused read leaves the ring its time alone. */
        return Promise.all([nameClients(out), readExtras(out).then(function (x) { ticks = x; })]).then(function () { return out; });
      });
    }).then(function (list) {
      return holidays().then(function () { return list; });
    }).then(function (list) {
      var yday = prevWorkday(CK.today());
      return list.map(function (t) {
        state.mineRaw[t.id] = t;
        var dl = deadlineOf(t), due = dueOf(t), n = due ? daysAway(due) : null, late = isLate(t);
        var lateBy = late ? (dl && dl.over ? dl.words : t.current_final_due_at ? lateWord(dayOf(t.current_final_due_at)) : '') : '';
        return { id: t.id, name: t.content_desc || t.title || t.code || 'Task', code: t.code || '',
          client: (t.clients && t.clients.name) || '', clientId: t.client_id || null, stage: stageLabel(t),
          due: due || null, days: n, late: late, lateWord: lateBy, urgent: urgentDelivery(t),
          lateDays: late && t.current_final_due_at ? Math.max(0, lateDaysOf(dayOf(t.current_final_due_at))) : 0,
          deadline: dl && !dl.over && dl.first ? dl.words : '', meetingAt: null,
          /* Time used from the assignment to the final date, and the
             checklist done (the Dashboard's ring, phase 4). */
          from: since[t.id] || t.created_at || null, finalAt: t.current_final_due_at || null,
          checks: ticks[t.id] && ticks[t.id].of ? { done: ticks[t.id].done, of: ticks[t.id].of } : null,
          handed: handedQ(t, yday) };
      });
    });
    var wait = loadWaiting().then(function () { return { rows: state.waiting || [], failed: state.waitFail || [] }; });
    return Promise.all([tasks, wait]).then(function (r) {
      return { tasks: r[0], waiting: r[1].rows, failed: failed.concat(r[1].failed) };
    });
  }
  /* A report on a calendar month is named by the month alone, short
     (Sept 2026), so its line fits a phone. */
  function wholeMonth(a, b) {
    if (!/^\d{4}-\d{2}-01/.test(a || '') || !b || String(a).slice(0, 7) !== String(b).slice(0, 7)) return false;
    var y = +a.slice(0, 4), m = +a.slice(5, 7);
    return +String(b).slice(8, 10) === new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function shortDay(ts) {
    return ts ? CK.date(ts, { year: false }) : '';
  }
  function paintWaiting() {
    var rows = state.waiting || [], fail = state.waitFail || [];
    /* A failed read keeps the tab bar's dot at its last count; the count
       is set from any section, the card drawn only where it stands. */
    if (!fail.length || rows.length >= (state.waitShown || 0)) state.waitShown = rows.length;
    if (bridge.waiting) bridge.waiting(state.waitShown);
    var box = $('workWaiting');
    if (!box) return;
    /* Drawn on the Dashboard's Me tab since the revamp (2026-11-13), the
       one place a colleague decides: shown while it holds anything. */
    var on = rows.length || fail.length;
    box.hidden = !on;
    if (!on) { box.innerHTML = ''; return; }
    box.innerHTML = '';
    box.appendChild(GRP.section({
      route: 'work', key: 'waiting', name: 'Waiting for you', count: rows.length, memo: 'waiting',
      shut: GRP.shut('work', 'waiting', false, true),
      table: function () {
        var t = document.createElement('div');
        t.className = 'crm-table softpanel wfy-table';
        t.innerHTML = rows.map(function (r, i) {
          var g = bridge.glyph ? bridge.glyph(r.section) : '';
          /* A VIC client's work wears the gold ring and crown on its tile,
             as its logo does on the Clients list, so the name keeps its line
             (the user, 2026-11-04). */
          var A = window.ADspaceAdmin, isVic = Boolean(r.client && A && A.vic && A.vic(r.client));
          return '<div class="wfy-row" data-i="' + i + '">' +
            '<span class="wfy-tile' + (isVic ? ' is-vic' : '') + '">' + g +
              (isVic && A.vicBadge ? A.vicBadge(r.client) : '') + '</span>' +
            '<button class="wfy-what" type="button" data-a="open"><b>' + esc(r.title) + '</b>' +
              (isVic ? '<span class="sr">VIC, Very Important Client.</span>' : '') +
              /* A line of parts wraps between its parts, never inside one. */
              (r.meta ? '<small>' + r.meta.split(' · ').map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') + '</small>' : '') + '</button>' +
            '<span class="wfy-acts">' + (r.request && mayDecide()
              ? '<button class="btn btn-sm" type="button" data-a="no">Decline</button>' +
                '<button class="btn btn-sm" type="button" data-a="yes">Approve</button>'
              : r.remind ? '<button class="btn btn-sm" type="button" data-a="remind" data-gate="whatsapp">Remind</button>' : '') + '</span>' +
            /* Where it stands over how long it has waited, two lines as the
               title and its meta (the user, 2026-11-04: the submitter's name
               under them took a third line; the record names who). */
            '<span class="wfy-end">' + (r.state ? '<span class="tone is-warn">' + esc(r.state) + '</span>' : '') +
              '<span class="wfy-age' + (r.late ? ' is-err' : '') + '">' + esc(r.age || agoWord(r.at)) + '</span></span>' +
          '</div>';
        }).join('');
        if (fail.length) {
          var fl = document.createElement('div');
          fl.className = 'wfy-fail';
          fl.innerHTML = '<div class="errline"><b>Could not load: ' + esc(fail.join(', ')) + '.</b>' +
            '<button class="btn btn-sm" type="button" data-a="retry">Try again</button></div>';
          fl.querySelector('[data-a="retry"]').addEventListener('click', function (e) { e.stopPropagation(); loadWaiting(); });
          t.insertBefore(fl, t.firstChild);
        }
        t.addEventListener('click', function (e) {
          var b = e.target.closest('[data-a]'), row = e.target.closest('.wfy-row');
          if (!b || !row) return;
          var r = rows[Number(row.getAttribute('data-i'))];
          if (!r) return;
          var a = b.getAttribute('data-a');
          if (a === 'open') {
            if (r.open) { r.open(); return; }
            history.replaceState(null, '', r.url);
            if (r.section === 'review' && bridge.restore) bridge.restore();
            else if (bridge.show) bridge.show(r.section);
            return;
          }
          if (b.disabled) return;
          /* Remind opens the composer on the client's main contact with the
             approval reminder, what waits and its link filled in. */
          if (a === 'remind') {
            window.ADspaceWhatsApp.compose({ purpose: 'approval', clientId: r.remind.clientId, ref: r.remind.ref,
              what: r.remind.what, link: r.remind.link, opener: b,
              onSent: function (d, line) { msg('ovwWaitMsg', line, 'ok'); } });
            return;
          }
          Array.prototype.forEach.call(row.querySelectorAll('.wfy-acts .btn'), function (x) { x.disabled = true; });
          call('ops_decide_due_change', { p_request: r.request, p_approve: a === 'yes', p_note: null }, 'ovwWaitMsg', function () {
            msg('ovwWaitMsg', a === 'yes' ? 'Extension approved.' : 'Extension declined.', 'ok');
            state.waiting = (state.waiting || []).filter(function (x) { return x !== r; });
            paintWaiting();
            loadWaiting();
            if (state.tasks) refreshOne(r.task);
          }, function () {
            Array.prototype.forEach.call(row.querySelectorAll('.wfy-acts .btn'), function (x) { x.disabled = false; });
          });
        });
        return t;
      }
    }));
  }
  /* Deciding a date asks nothing more than My Work at Work; the database
     asks again whether this colleague is the one asked. */
  function mayDecide() { return may('ops', 'work'); }

  /* The line under My Work's name (v3, 2026-11-12): the open work of the
     whose-work view, what is late, what is due within seven days and what
     is blocked, whatever the list's own filter shows. */
  function paintCounts() {
    var A = window.ADspaceAdmin;
    if (!A || !A.counts || !state.tasks) return;
    var open = state.tasks.filter(function (t) { return inScope(t) && !isFinished(t); });
    var late = 0, week = 0, blocked = 0;
    open.forEach(function (t) {
      if (isLate(t)) late++;
      else { var d = dueOf(t), n = d ? daysAway(d) : null; if (n !== null && n >= 0 && n <= 7) week++; }
      if (t.stage_key === 'blocked') blocked++;
    });
    A.counts('work', [[open.length, 'open'], late ? [late, 'late', 'late'] : null,
      week ? [week, 'due this week'] : null, blocked ? [blocked, 'blocked'] : null]);
  }
  /* OUTSTATION RECORD (2026-11-23): a driver's trips, drawn by its own
     script (`js/outstation.js`, fetched on first ask) into its own box. */
  function paintOutstation(box) {
    var A = window.ADspaceAdmin;
    var draw = function () { if (state.view === 'outstation' && window.ADspaceOutstation) window.ADspaceOutstation.draw(box); };
    if (window.ADspaceOutstation) { draw(); return; }
    if (window.ADspaceState) window.ADspaceState.skeleton(box, 3);
    if (A && A.need) A.need('outstation').then(draw).catch(function () {
      if (window.ADspaceState) window.ADspaceState.failLine(box, 'Outstation', 'Outstation could not be loaded.', function () { paintOutstation(box); });
    });
  }
  function paint() {
    var box = viewBox();
    paintWaiting();
    if (!box) return;
    if (state.view === 'months') { paintClients(false); return; }
    if (state.view === 'outstation') { paintOutstation(box); return; }
    if (!state.tasks) return;
    /* The count is read against the view somebody chose, not against every
       row the database sent: "Open work, mine" is where this route opens, so
       counting it as `5 of 6` would print a fraction on a screen nobody has
       filtered. The search is the narrowing, and it is what puts "of" on. */
    var all = state.tasks.filter(function (t) { return inFilter(t) && inScope(t); });
    var rows = state.find ? state.tasks.filter(matches) : all;
    /* The board's workflow select is filled from the catalogue whether or not
       there is anything to draw: with no tasks the paint stopped at the empty
       line below and the select stood where Group by had been with nothing in
       it, which the user reported as an empty record on 2026-09-22. */
    if (state.view === 'board') boardWorkflow(all);
    var count = $('workCount');
    if (count) {
      /* The board counts the workflow it lays out (2026-10-22, WRK-8). */
      var shown = state.view === 'board' && state.wf ? all.filter(function (t) { return t.workflow_id === state.wf; }) : all;
      count.textContent = state.find ? (rows.length ? rows.length + ' found' : '')
        : !shown.length ? ''
        : shown.length + (shown.length === 1 ? ' task' : ' tasks');
    }
    paintCounts();
    if (!all.length && !state.find) {
      /* An empty list says what it is holding back: finished work outside
         the view, one press away (the user, 2026-10-04). */
      var done = state.filter === 'done' || state.filter === 'all';
      UI.emptyLine(box,
        state.filter === 'all' ? 'No tasks.' : done ? 'No completed tasks.' : 'No open tasks.',
        done ? (state.period === 'year' ? '' : 'Show this year') : 'Show completed',
        function () {
          if (!done) {
            state.filter = 'done';
            if ($('workStage')) { $('workStage').value = 'done'; if (window.ADspaceForm) window.ADspaceForm.paint($('workStage')); }
          } else {
            state.period = 'year';
          }
          showPeriod();
          load();
        });
      state.shown = [];
      paintUndone();
      paintBulk();
      return;
    }
    if (!rows.length) {
      /* Back to open work, and no further: whose queue you are looking at
         and how it is grouped are views, not filters. */
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        var was = state.filter !== 'day';
        state.find = ''; state.filter = 'day';
        if ($('workFind')) $('workFind').value = '';
        if ($('workStage')) { $('workStage').value = 'day'; if (window.ADspaceForm) window.ADspaceForm.paint($('workStage')); }
        showPeriod();
        if (was) load(); else paint();
      });
      state.shown = [];
      state.picked = {};
      paintBulk();
      return;
    }
    box.innerHTML = '';
    box.classList.toggle('is-mine', state.scope === 'mine');
    if (state.view === 'board') { paintBoard(all, rows); paintMoved(); return; }
    if (state.view === 'calendar') { paintCalendar(rows); return; }
    /* The ticks are over the rows on the page, so a pick that the view no
       longer shows is let go rather than deleted out of sight. */
    if (state.selecting) {
      var shown = {};
      rows.forEach(function (t) { shown[t.id] = 1; });
      Object.keys(state.picked).forEach(function (id) { if (!shown[id]) delete state.picked[id]; });
    }
    state.shown = rows;
    /* A *search* opens every card, because somebody who typed a title wants
       the row wherever it is and a shut card would hide the one match and say
       nothing. Choosing a stage in the bar is not that: it picks which work is
       on the page, and a card of four hundred finished tasks forced open by
       it is the opposite of help. */
    var filtered = Boolean(state.find);
    groupsOf(rows).forEach(function (g) {
      box.appendChild(GRP.section({
        route: 'work', key: g.key, name: g.name, count: g.rows.length,
        /* The fold is remembered per axis, while the card keeps its own name
           on the page: a client card shut under By client has nothing to say
           about a stage card under By stage, and one key for both would carry
           the answer across. */
        memo: state.group + ':' + g.key,
        marks: marksOf(g),
        /* A card that holds everything on the page never shuts by default, or
           a person whose work is all weeks away opens My Work on a heading
           over nothing. */
        shut: !filtered && GRP.shut('work', state.group + ':' + g.key,
                                    shutByDefault(g), g.rows.length === rows.length),
        table: function () {
          var table = GRP.table('svc-row task-row', ['', 'Task', 'Assigned to', 'Due', 'Stage', '']);
          GRP.more(table, g.rows.slice().sort(rowOrder), 30, 'tasks', function (t) { return rowOf(t); });
          return table;
        }
      }));
    });
    paintMoved();
    paintRowSaid();
    paintUndone();
    paintBulk();
  }

  // ---- Several tasks at once ------------------------------------------------
  /* A year of tasks is hundreds a month, and a list that can only be cleared
     one row at a time is a list nobody clears. Select turns the first cell of
     every row into a tick; the bar under the command bar counts them and
     offers the two acts that make sense for many at once. Both are Manage,
     both are asked again by the database, and a deletion states its count and
     takes a reason, because there is no restore. */
  function setSelecting(on) {
    state.selecting = Boolean(on) && may('ops', 'manage');
    state.picked = {};
    if (state.selecting && state.view !== 'list') applyView('list');
    paint();
    var bar = $('workBulk');
    if (bar && state.selecting) { var all = $('workBulkAll'); if (all) try { all.focus(); } catch (e) {} }
  }
  function pickedIds() { return Object.keys(state.picked || {}); }
  function paintBulk() {
    var bar = $('workBulk');
    if (!bar) return;
    bar.hidden = !state.selecting || state.view !== 'list';
    if (bar.hidden) return;
    var n = pickedIds().length;
    var shown = (state.shown || []).length;
    $('workBulkCount').textContent = n + ' selected';
    var all = $('workBulkAll');
    all.checked = n > 0 && n === shown;
    all.indeterminate = n > 0 && n < shown;
    all.setAttribute('aria-label', n === shown && n ? 'Clear selection' : 'Select every task shown');
    $('workBulkOwner').hidden = !n;
    $('workBulkDelete').hidden = !n;
  }
  function pickRow(id, on) {
    if (on) state.picked[id] = 1; else delete state.picked[id];
    var row = document.querySelector('#workQueue [data-task="' + id + '"]');
    if (row) row.classList.toggle('is-picked', Boolean(on));
    paintBulk();
  }
  function bulkDelete() {
    var ids = pickedIds();
    if (!ids.length) return;
    var n = ids.length;
    ADspaceConfirm.ask({
      title: 'Delete ' + n + (n === 1 ? ' task' : ' tasks'),
      body: (n === 1 ? 'It will be deleted' : 'They will be deleted') + ' with every stage move, remark, link, checklist item and time entry. This cannot be undone.',
      go: 'Delete', tone: 'danger',
      fields: [
        { name: 'n', label: 'Type ' + n + ' to confirm', match: String(n), mismatch: 'Type ' + n + ' to confirm.' },
        { name: 'why', label: 'Reason', need: 'Enter a reason.' }
      ]
    }, function (v) {
      db.rpc('ops_delete_tasks', { p_tasks: ids, p_confirm: v.n, p_reason: v.why }).then(function (r) {
        var d = r.data;
        if (r.error || (d && d.error)) { msg('workMsg', r.error ? r.error.message : said(d.error), 'err'); return; }
        var gone = (d && d.deleted) || 0;
        state.picked = {};
        msg('workMsg', gone + (gone === 1 ? ' task deleted.' : ' tasks deleted.'), 'ok');
        load();
      }).catch(function (e) { msg('workMsg', (e && e.message) || String(e), 'err'); });
    });
  }
  function bulkOwner() {
    var ids = pickedIds();
    if (!ids.length) return;
    ADspaceConfirm.ask({
      title: 'Reassign',
      body: 'The ' + (ids.length === 1 ? 'task will go' : ids.length + ' tasks will go') + ' to one person, and each task will record the change.',
      go: 'Assign',
      field: { label: 'Assign to', choices: [['', 'Choose a person']].concat(pickable().map(function (m) { return [m.id, person(m)]; })),
               need: 'Choose a person.' }
    }, function (who) {
      var done = 0, bad = null, i = 0, moved = [];
      var next = function () {
        if (i >= ids.length) {
          if (bad) msg('workMsg', done + ' of ' + ids.length + ' assigned. ' + bad, 'err');
          else msg('workMsg', '');
          state.picked = {};
          load();
          /* The way back, where it happened: each task to whoever had it
             (2026-10-22, WRK-15). */
          if (moved.length) undoBar((moved.length === 1 ? '1 task' : moved.length + ' tasks') + ' reassigned to ' + nameOf(who) + '.', function () {
            var j = 0, fails = 0;
            var back = function () {
              if (j >= moved.length) {
                if (fails) msg('workMsg', fails + ' of ' + moved.length + ' could not be undone.', 'err');
                load();
                return;
              }
              var m = moved[j++];
              var cur = (state.tasks || []).filter(function (x) { return x.id === m.id; })[0];
              db.rpc('ops_assign_task', { p_task: m.id, p_owner: m.was, p_version: cur ? cur.version : null }).then(function (r) {
                if (r.error || (r.data && r.data.error)) fails++;
                back();
              }).catch(function () { fails++; back(); });
            };
            back();
          }, $('workMsg'));
          return;
        }
        var id = ids[i++];
        var t = (state.tasks || []).filter(function (x) { return x.id === id; })[0];
        var was = state.ownerIds[id] || null;
        db.rpc('ops_assign_task', { p_task: id, p_owner: who, p_version: t ? t.version : null }).then(function (r) {
          var d = r.data;
          if (r.error || (d && d.error)) { bad = bad || (r.error ? r.error.message : said(d.error, t)); }
          else { done++; if (was && was !== who) moved.push({ id: id, was: was }); }
          next();
        }).catch(function (e) { bad = bad || ((e && e.message) || String(e)); next(); });
      };
      next();
    });
  }

  /* THE NEXT NUMBER. What the next task will be called, and the place to set
     it, for an admin: the database refuses a number already used and files
     the change in the activity record. */
  function openNumbering(where) {
    if (!may('ops.numbering', 'work')) return;
    /* Said where it was asked: My Work's line, or the Settings page's. */
    where = where || 'workMsg';
    db.rpc('ops_next_task_no').then(function (r) {
      var d = r.data;
      if (r.error || (d && d.error)) { msg(where, r.error ? r.error.message : said(d.error), 'err'); return; }
      ADspaceConfirm.ask({
        title: 'Task numbers',
        body: d.highest_serial ? 'The highest in use is ' + d.highest_serial + '.' : 'No task has a number.',
        go: 'Save',
        field: { label: 'Next number', value: String(d.next), need: 'Enter a number.' }, wait: true,
        /* One Next: preview, as every numbering sheet's (NUMBERING,
           2026-11-26): the number the next task takes as typed. */
        preview: function (get) {
          var n = String((get() || {}).value || '').trim().replace(/^#?WT/i, '');
          var at = /^0*[1-9]\d{0,6}$/.test(n) ? String(Number(n)) : String(d.next);
          var w = String(d.serial || '').replace(/^#?WT/i, '').length || 5;
          while (at.length < w) at = '0' + at;
          return ['Next:', '#WT' + at, ''];
        },
        /* A number as typed, with or without its #WT (the overnight review,
           2026-11-10: 1008.5 was read as 10085); the sheet stays open on a
           refusal. */
        check: function (v) { return /^(#?WT)?0*[1-9]\d{0,6}$/i.test(String(v).trim()) ? '' : NO_WORD; }
      }, function (v) {
        var want = Number(String(v).trim().replace(/^#?WT/i, ''));
        return db.rpc('ops_set_next_task_no', { p_next: want }).then(function (q) {
          var e = q.data;
          if (q.error || (e && e.error)) {
            return q.error ? q.error.message : e.error === 'bad-number' ? NO_WORD : said(e.error) + (e.highest ? ' The highest in use is ' + e.highest + '.' : '');
          }
          msg(where, 'The next task is ' + e.serial + '.', 'ok');
          return '';
        }).catch(function (x) { return (x && x.message) || 'Not saved.'; });
      });
    });
  }
  var NO_WORD = 'Enter a whole number from 1 to 9,999,999.';

  // ---- The board -----------------------------------------------------------
  /* ONE WORKFLOW'S STAGES, SIDE BY SIDE. The columns and the work-in-progress
     guidance on them are the workflow's own, so the board is one workflow at
     a time and the select names which; it draws where Group by would,
     because the board has fixed the axis Group by chooses. The lanes beside
     the line (blocked, waiting, KIV) are one column at the end: a board is
     where the flow is read, and a task that has stepped out of the flow is
     in one place, not three. A terminal stage draws only while the filter
     lets finished work onto the page. */
  function boardWorkflow(all) {
    var counts = {};
    all.forEach(function (t) { counts[t.workflow_id] = (counts[t.workflow_id] || 0) + 1; });
    /* A retired workflow is still the workflow of every task already on it,
       so it is offered while any of them is in view; a workflow with nothing
       on it is offered only while it is live. */
    var wfs = state.workflows.filter(function (w) { return w.active !== false || counts[w.id]; });
    if (!state.wf || !wfs.some(function (w) { return w.id === state.wf; })) {
      var best = wfs.slice().sort(function (a, b) { return (counts[b.id] || 0) - (counts[a.id] || 0); })[0];
      state.wf = best ? best.id : null;
    }
    var sel = $('workWf');
    if (sel) {
      sel.innerHTML = wfs.map(function (w) {
        return '<option value="' + esc(w.id) + '"' + (w.id === state.wf ? ' selected' : '') + '>' +
          esc(w.name) + (counts[w.id] ? ' (' + counts[w.id] + ')' : '') + '</option>';
      }).join('');
    }
    return state.wf;
  }
  function stagesOf(wf) {
    return Object.keys(state.stages).map(function (k) { return state.stages[k]; })
      .filter(function (s) { return s.workflow_id === wf; })
      .sort(function (a, b) { return a.position - b.position; });
  }
  function paintBoard(all, rows) {
    var box = $('workBoard');
    var wf = boardWorkflow(all);
    var mine = rows.filter(function (t) { return t.workflow_id === wf; });
    var stages = stagesOf(wf);
    /* A board of nine columns is wider than any screen, and most of them are
       empty most of the time: the video workflow draws Intake, Ready,
       Shooting, Editing, Client review, Revision, Approved and Delivered
       whether or not anything is in them, so reading it means scrolling past
       columns that say None. An empty column is drawn only where it is still
       somewhere the work can go — the stage a task on this board could be
       moved into next, which is what a column is *for* — or where it is the
       workflow's own entry, because a board with nowhere to start reads as a
       board missing its first step. Everything else leaves, and comes back by
       itself the moment a task can reach it. */
    var reach = {};
    stages.forEach(function (s) {
      if (!mine.some(function (t) { return t.stage_key === s.key; })) return;
      (s.next_stage_keys || []).forEach(function (k) { reach[k] = 1; });
    });
    var entry = stages.length ? stages[0].key : null;
    var keep = function (s, n) { return n > 0 || reach[s.key] || s.key === entry; };
    var cols = stages.filter(function (s) { return !SIDE[s.stage_group] && !s.is_terminal; })
      .filter(function (s) {
        return keep(s, mine.filter(function (t) { return t.stage_key === s.key; }).length);
      })
      .map(function (s) { return { key: s.key, name: s.label, wip: s.wip_guidance, keys: [s.key], grp: s.stage_group }; });
    /* On hold gathers the lanes beside the line, and is drawn only while it
       holds something: it is where work steps *out* of the flow, so an empty
       one is a column for a thing that has not happened. It is deliberately
       not a drop target either — Blocked needs a category before it means
       anything, and that is asked for on the record. */
    var held = stages.filter(function (s) { return SIDE[s.stage_group] && !s.is_terminal; });
    var heldKeys = held.map(function (s) { return s.key; });
    if (held.length && mine.some(function (t) { return heldKeys.indexOf(t.stage_key) > -1; })) {
      cols.push({ key: 'held', name: 'On hold', wip: null, keys: heldKeys, noDrop: true });
    }
    stages.filter(function (s) { return s.is_terminal; }).forEach(function (s) {
      if (mine.some(function (t) { return t.stage_key === s.key; })) {
        cols.push({ key: s.key, name: s.label, wip: null, keys: [s.key], grp: s.stage_group });
      }
    });
    box.innerHTML = '';
    if (!mine.length) {
      UI.emptyLine(box, 'No tasks in this workflow.', '', null);
      return;
    }
    var board = document.createElement('div');
    board.className = 'board';
    /* Columns under their phase (the simpler stages, 2026-11-22): the
       phase named over its first column; an empty revision column folds to
       a narrow labelled edge, opened while a card is dragged over the
       board, so a drag still reaches every move. */
    var lastPh = null;
    cols.forEach(function (c) {
      var cards = mine.filter(function (t) { return c.keys.indexOf(t.stage_key) > -1; });
      var col = document.createElement('div');
      var ph = c.grp ? PHASE_OF[c.grp] : null;
      var phHead = ph && ph !== lastPh ? PHASE_WORD[ph] : '';
      if (ph) lastPh = ph;
      var fold = !cards.length && c.grp === 'revision';
      col.className = 'bcol' + (!cards.length ? ' is-empty' : '') + (fold ? ' is-fold' : '') +
        (c.wip && cards.length > c.wip ? ' is-over' : '');
      col.setAttribute('data-col', c.key);
      col.innerHTML = (phHead ? '<p class="bcol-phase">' + esc(phHead) + '</p>' : '<p class="bcol-phase" aria-hidden="true"></p>') +
        '<div class="bcol-head"><h3>' + esc(c.name) + '</h3>' +
        '<span class="bcol-n">' + cards.length + (c.wip ? ' / ' + c.wip : '') + '</span></div>' +
        '<div class="bcards"></div>';
      var list = col.querySelector('.bcards');
      if (!cards.length) list.innerHTML = '<p class="bcol-empty">No tasks.</p>';
      /* A column reads as the list does: open work VIC first, then by
         priority and due date; finished work newest finished first
         (2026-11-03). */
      cards.slice().sort(rowOrder).forEach(function (t) { list.appendChild(cardOf(t)); });
      if (!c.noDrop) dropInto(col, c.keys[0]);
      board.appendChild(col);
    });
    box.appendChild(board);
    /* The edge with more columns beyond it fades, as a strip's does
       (ux-audit WORK-12, 2026-10-15). */
    var edges = function () {
      var max = board.scrollWidth - board.clientWidth;
      board.classList.toggle('is-more-start', max > 1 && board.scrollLeft > 1);
      board.classList.toggle('is-more-end', max > 1 && board.scrollLeft < max - 1);
    };
    board.addEventListener('scroll', edges, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(edges).observe(board);
    edges();
  }

  /* Dragging a card is the one thing a board is expected to do, and it was the
     first thing the user reached for. It is the same move as the select on the
     card: the same function, the same gates, the same refusal named in the
     team's words on the card it was made on. What it adds is that the board
     says where a card may go *before* it is dropped, which is this portal's
     rule about constraining an invalid choice rather than reporting it: while
     a card is in hand every column the workflow allows is marked and every
     other is dimmed, so a refusal is rare and never a surprise.

     It is deliberately a pointer affordance only. Dragging cannot be done from
     a keyboard and HTML5 drag events do not fire under a finger, so the select
     on every card stays exactly where it was and is the path for both — this
     is an addition, never a replacement, and no screen loses a way to move a
     stage. */
  var drag = null;

  function dragAllowed(next) {
    if (!drag || !next) return false;
    if (drag.task.stage_key === next) return false;
    var s = stageOf(drag.task);
    return Boolean(s && nextsOf(drag.task, s).indexOf(next) > -1);
  }

  /* A column that will take a drop says so on itself, and the pointer drag
     below reads that rather than each column carrying its own listeners: one
     place decides what a drop means, whichever input made it. */
  function dropInto(col, next) {
    if (!may('ops', 'work')) return;
    col.setAttribute('data-drop', next);
  }

  function startDrag(t, el) {
    drag.task = t;
    drag.el = el;
    el.classList.add('is-dragging');
    var board = el.closest('.board');
    if (!board) return;
    drag.board = board;
    board.classList.add('is-dragging');
    /* Every column says whether this card may land in it, so the answer is on
       the screen while the hand is still moving: error prevention rather than
       an error message afterwards. */
    Array.prototype.forEach.call(board.querySelectorAll('.bcol'), function (c) {
      c.classList.toggle('is-shut-out', !dragAllowed(c.getAttribute('data-drop')));
    });
  }

  function endDrag() {
    if (drag && drag.tick) window.cancelAnimationFrame(drag.tick);
    if (drag && drag.el) drag.el.classList.remove('is-dragging');
    var g = drag && drag.ghost && drag.ghost.el;
    if (g && g.parentNode) g.parentNode.removeChild(g);
    var board = (drag && drag.board) || document.querySelector('.board');
    if (board) {
      board.classList.remove('is-dragging');
      Array.prototype.forEach.call(board.querySelectorAll('.bcol'), function (c) {
        c.classList.remove('is-shut-out', 'is-drop');
      });
    }
    drag = null;
  }

  /* **A card is dragged by a finger as well as by a pointer.**
     It was HTML5 drag and drop, set under `(pointer: fine)` alone, because
     those events do not fire under a finger - which meant the board could not
     be rearranged on the device most of this portal is read on, and the user
     asked for exactly that. Pointer events are one API for both, so this is
     one path rather than two.

     **A finger drags from a grip, a pointer from anywhere on the card.** A
     press and hold was tried first and cannot work: a phone decides whether a
     touch is a scroll at the moment it lands, before any class this page sets
     can say otherwise, so the board claimed the gesture and cancelled the drag
     the instant the finger moved. A grip declares `touch-action: none` on
     itself, so the browser never claims a gesture that starts there, the rest
     of the card still scrolls the board, and there is no hold to wait out. It
     is drawn at every width, because a handle that appears only on a phone is
     a control somebody has to discover twice; at a desk the whole card is a
     handle as well, since a mouse has no scroll to lose.

     The card that lifts is a clone under the hand, never the card itself:
     moving the real one out of its column reflows the board mid gesture. */
  var SLOP = 8;

  function ghostOf(el, x, y) {
    var r = el.getBoundingClientRect();
    var g = el.cloneNode(true);
    g.className = el.className.replace(/\bis-dragging\b/, '') + ' bcard-ghost';
    g.style.width = r.width + 'px';
    g.style.left = r.left + 'px';
    g.style.top = r.top + 'px';
    g.setAttribute('aria-hidden', 'true');
    document.body.appendChild(g);
    return { el: g, dx: x - r.left, dy: y - r.top,
             move: function (nx, ny) {
               g.style.transform = 'translate(' + (nx - x) + 'px,' + (ny - y) + 'px)';
             } };
  }

  /* The column under the pointer, found by what is actually on the screen
     there, because the clone is `pointer-events: none` and a finger has no
     hover to read. */
  function colAt(x, y) {
    var el = document.elementFromPoint(x, y);
    var col = el ? el.closest('.bcol') : null;
    if (col || !drag || !drag.board) return col;
    /* The whole column takes the drop, not the cards in it: between two
       columns, or past the foot of a short one, the column nearest the hand
       is the one it means (the user, 2026-09-28: only the first card's area
       took a drop). Well away from the board, nothing does. */
    var b = drag.board.getBoundingClientRect();
    if (x < b.left - 24 || x > b.right + 24 || y < b.top - 24 || y > b.bottom + 96) return null;
    var best = null, far = Infinity;
    Array.prototype.forEach.call(drag.board.querySelectorAll('.bcol'), function (c) {
      var r = c.getBoundingClientRect();
      if (!r.width) return;
      var dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      var dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      var d = dx * dx + dy * dy;
      if (d < far) { far = d; best = c; }
    });
    return best;
  }

  /* The columns answer where the hand is now. */
  function markDrop(x, y) {
    var col = colAt(x, y);
    Array.prototype.forEach.call(drag.board.querySelectorAll('.bcol'), function (c) {
      c.classList.toggle('is-drop', c === col && dragAllowed(c.getAttribute('data-drop')));
    });
  }

  /* A card held near either side of a board wider than the screen scrolls
     it, so a stage off to the right or left is reached without letting go.
     Faster the nearer the edge; nothing on a phone, where the columns stack. */
  var EDGE_ZONE = 56;
  function edgeScroll() {
    if (!drag || !drag.board || drag.hx == null) return;
    var b = drag.board, r = b.getBoundingClientRect(), v = 0;
    if (b.scrollWidth > b.clientWidth + 1) {
      if (drag.hx < r.left + EDGE_ZONE) v = -Math.ceil((r.left + EDGE_ZONE - drag.hx) / 4);
      else if (drag.hx > r.right - EDGE_ZONE) v = Math.ceil((drag.hx - (r.right - EDGE_ZONE)) / 4);
    }
    if (v) {
      var was = b.scrollLeft;
      b.scrollLeft = was + v;
      if (b.scrollLeft !== was) markDrop(drag.hx, drag.hy);
    }
    drag.tick = window.requestAnimationFrame(edgeScroll);
  }

  function wireDrag(el, t) {
    /* A card is moved by the pointer path below and never by the browser's
       own drag, which would cancel it. */
    el.addEventListener('dragstart', function (e) { e.preventDefault(); });
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      /* The title opens the task and the select moves the stage; neither is a
         handle, or a press on them would never reach its own control. */
      var touch = e.pointerType !== 'mouse';
      var grip = Boolean(e.target.closest('.bcard-grip'));
      /* A finger starts a drag from the grip and nowhere else, so the rest of
         the card is still the board's to scroll. */
      if (touch && !grip) return;
      if (!grip && e.target.closest('.bcard-title, .state-select, select, button, a')) return;
      /* A press on a handle selects no text: a selection left across the page
         by the last drag was dragged natively by the next press, which
         cancelled the pointer and the card never lifted. */
      if (!touch) e.preventDefault();
      var sx = e.clientX, sy = e.clientY, id = e.pointerId;
      var lifted = false;

      function lift(x, y) {
        lifted = true;
        if (window.getSelection) window.getSelection().removeAllRanges();
        drag = { task: null, el: null, ghost: null, board: null };
        drag.ghost = ghostOf(el, x, y);
        startDrag(t, el);
        try { el.setPointerCapture(id); } catch (err) {}
      }
      function move(ev) {
        if (ev.pointerId !== id) return;
        if (!lifted) {
          if (Math.abs(ev.clientX - sx) <= SLOP && Math.abs(ev.clientY - sy) <= SLOP) return;
          lift(sx, sy);
        }
        ev.preventDefault();
        drag.ghost.move(ev.clientX, ev.clientY);
        drag.hx = ev.clientX; drag.hy = ev.clientY;
        if (drag.board && !drag.tick) drag.tick = window.requestAnimationFrame(edgeScroll);
        markDrop(ev.clientX, ev.clientY);
      }
      function up(ev) {
        if (ev.pointerId !== id) return;
        if (!lifted) { done(); return; }
        var col = colAt(ev.clientX, ev.clientY);
        var next = col && col.getAttribute('data-drop');
        var ok = next && dragAllowed(next);
        var task = drag.task, card = drag.el;
        done();
        /* The same path the select on the card takes, so the gates, the
           refusal and where it is named are all one thing. */
        if (ok) stepFromRow(task, card, next);
      }
      function done() {
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', up, true);
        document.removeEventListener('pointercancel', up, true);
        try { el.releasePointerCapture(id); } catch (err) {}
        if (lifted) endDrag();
        lifted = false;
      }
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
      document.addEventListener('pointercancel', up, true);
    });
  }
  /* A card is the row, stood up, and read in the order somebody scans a board:
     what it is, whose it is, when it is owed. The title is the heaviest thing
     on it and is what opens the task; the serial is demoted into the mute line
     above it beside the client, because a number is how a card is quoted in a
     message and never why anybody is looking at it; the owner is a disc and a
     name on the foot, which is the fact a board is read for and which this
     card did not carry at all; the due date ends that same line, warn once it
     has passed. The stage select sits between them, through the same function
     and the same gates as the list, with a refusal named on the card. */
  /* v3's marks (the user, 2026-11-12, "ok yes all"): a colleague as an
     initials disc in a tint of their own, a task's checklist as a bar a
     check, its remarks as a count. */
  function avatar(name) { var A = window.ADspaceAdmin; return A && A.avatar ? A.avatar(name) : ''; }
  function extrasOf(t) { return (state.extras && state.extras[t.id]) || null; }
  function checkBar(t) {
    var x = extrasOf(t);
    if (!x || !x.of || isFinished(t)) return '';
    var segs = '', n = Math.min(x.of, 12), on = Math.round(x.done / x.of * n);
    for (var i = 0; i < n; i++) segs += '<i' + (i < on ? ' class="is-on"' : '') + '></i>';
    return '<span class="tcheckbar' + (x.done === x.of ? ' is-done' : '') + '" role="img" aria-label="Checklist ' + x.done + ' of ' + x.of + '">' +
      '<span class="tcheckbar-segs">' + segs + '</span><span class="tcheckbar-n">' + x.done + '/' + x.of + '</span></span>';
  }
  function remCount(t) {
    var x = extrasOf(t);
    if (!x || x.rem < 1) return '';
    return '<span class="trem" role="img" aria-label="' + x.rem + (x.rem === 1 ? ' remark' : ' remarks') + '">' +
      window.ADspaceIcons.glyph('chat') + x.rem + '</span>';
  }
  function fmtTag(t) { var f = formatShort(t); return f ? '<span class="chip tfmt">' + esc(f) + '</span>' : ''; }

  function cardOf(t) {
    var el = document.createElement('div');
    var dl = deadlineOf(t);
    el.className = 'bcard' + (isFinished(t) ? ' is-off' : '') + prioClass(dl);
    el.setAttribute('data-task', t.id);
    /* Late, not merely past: the same rule the queue row draws. */
    var over = isLate(t);
    var client = (t.clients && t.clients.name) || (t.scope === 'internal' ? 'Internal' : '');
    var who = state.owners[t.id] || '';
    var A = window.ADspaceAdmin;
    var brief = String(t.description || '').trim();
    var tags = (dl && dl.first ? priorityChip(t, dl) : '') + (delayed(t) ? '<span class="tone is-off task-pri">Delayed</span>' : '') + fmtTag(t);
    el.innerHTML =
      '<div class="bcard-tags">' + tags +
        /* The grip a finger drags from. It carries its own name, because an
           icon-only control that says nothing is one a screen reader cannot
           offer; and it is not a keyboard path — a keyboard moves a stage
           with the select below it, which every card carries. */
        (mayMove(t) && !isFinished(t)
          ? '<span class="bcard-grip" aria-hidden="true" title="Drag to move stage">' +
            window.ADspaceIcons.glyph('grip') + '</span>'
          : '') + '</div>' +
      '<div class="bcard-top">' + (t.client_id && A && A.clientMark ? A.clientMark(t.clients || {}, t.client_id) : '') +
        (client ? '<span class="bcard-client">' + esc(client) + '</span>' : '') +
        '<span class="bcard-no">' + esc(serialOf(t)) + '</span></div>' +
      '<button class="bcard-title" type="button">' + esc(t.title) + vicTag(t.client_id, true) + '</button>' +
      (brief ? '<p class="bcard-brief">' + esc(brief) + '</p>' : '') +
      checkBar(t) +
      '<div class="bcard-stage">' + stageCell(t) + '</div>' +
      '<div class="bcard-foot">' +
        '<span class="bcard-who">' + avatar(who) +
          (who ? '<span class="bcard-name">' + esc(who) + '</span>'
               : '<span class="bcard-name mute">Unassigned</span>') + '</span>' +
        remCount(t) +
        (dueOf(t)
          ? '<span class="bcard-due' + (over ? ' is-over' : '') + '">' +
              esc((dueLead(t) ? dueLead(t) + ' ' : '') + shortDate(dueOf(t))) + '</span>'
          : '') +
      '</div>';
    /* A card opens the task beside the board, as a row does beside the list. */
    el.querySelector('.bcard-title').addEventListener('click', function () { openDrawer(t.id); });
    wireStage(el.querySelector('.state-select'), t, el);
    /* Wherever the move is allowed at all, under a finger as under a pointer.
       A keyboard still has no drag, so the select on every card stays and is
       the path both share: this is an addition, never a replacement. */
    if (mayMove(t) && !isFinished(t)) wireDrag(el, t);
    return el;
  }

  // ---- The calendar --------------------------------------------------------

  /* Every task on the days it is owed: the due date in the stage's tone,
     and the publish date in its own colour, so one month reads as both the
     team's deadlines and the content calendar. A task whose next date is the
     publish date shows once, as a publish date. A chip is the task at the
     size a cell can hold and a press opens it. */
  /* The month on show is a Malaysian month key (2026-10) and each cell a
     Malaysian day, so a device on another clock lays out the same month. */
  var WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  /* Public holidays (2026-10-14): the days the office is closed, as the team
     lists them in Settings, read once a visit for this year and the next
     (one request, never one a month); the calendar names them and a date
     set on one is told so under its field. A read that fails marks nothing. */
  var HOL = null, holAsked = null, holDay = '', holAt = 0;
  /* Read again after a save in Settings, on a new day (a year's turn) and
     when five minutes old (2026-12-07: once a visit kept a holiday saved
     meanwhile off the calendar). */
  document.addEventListener('adspace-holidays', function () { holAsked = null; });
  function holFresh() { return Boolean(holAsked && HOL && holDay === CK.today() && Date.now() - holAt < 300000); }
  function holidays() {
    if (holAsked && holDay === CK.today() && Date.now() - holAt < 300000) return holAsked;
    holDay = CK.today(); holAt = Date.now();
    var y = Number(CK.today().slice(0, 4));
    holAsked = db.rpc('public_holidays_between', { p_from: y + '-01-01', p_to: (y + 1) + '-12-31' }).then(function (r) {
      HOL = {};
      if (!r.error) (r.data || []).forEach(function (h) { HOL[h.day] = h.name; });
      return HOL;
    }).catch(function () { HOL = {}; return HOL; });
    return holAsked;
  }
  function holDayWords(d) { return Number(d.slice(8, 10)) + ' ' + MON_SHORT[Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4); }
  /* Task reminders off (Settings, My Work: Task reminders at 0): the task
     is still added, and its sheet says first that nobody will be reminded
     (SWITCHED-OFF ACTS, 2026-11-21). One line under Assigned to's row, or
     under a content task's posts. */
  function remindNote(row) {
    if (!row || !row.parentNode) return;
    var M = window.ADspaceMoney, v = M && M.setting ? M.setting('task_remind_hours') : null;
    var off = v != null && Number(v) === 0;
    var note = row.nextElementSibling && row.nextElementSibling.classList.contains('remind-off') ? row.nextElementSibling : null;
    if (!off) { if (note) note.remove(); return; }
    if (!note) { note = document.createElement('p'); note.className = 'msg warn remind-off'; row.parentNode.insertBefore(note, row.nextSibling); }
    note.textContent = window.ADspaceWords.line.taskRemindOff;
  }
  function holNote(input) {
    if (!input || !HOL) return;
    var v = String(input.value || ''), name = /^\d{4}-\d{2}-\d{2}$/.test(v) ? HOL[v] : null;
    var host = input.closest('.field') || input.closest('label') || input.parentElement;
    if (!host) return;
    var note = host.querySelector(':scope > .hol-note');
    if (!name) { if (note) note.remove(); return; }
    if (!note) { note = document.createElement('p'); note.className = 'msg warn hol-note'; host.appendChild(note); }
    note.textContent = holDayWords(v) + ' is a public holiday: ' + name + '.';
  }
  function holWatch(e) {
    var t = e.target;
    if (!t || !t.matches || !t.matches('input[type="date"], input.dmy')) return;
    if (!t.closest('#workSheets, #taskDrawer, #sectionWork')) return;
    if (holFresh()) holNote(t); else holidays().then(function () { holNote(t); });
  }
  document.addEventListener('change', holWatch, true);
  document.addEventListener('focusin', function (e) { if (!holFresh() && e.target && e.target.closest && e.target.closest('#workSheets, #taskDrawer')) holidays(); }, true);

  /* The content months on the calendar (the user, 2026-11-17: "my work
     calendar didnt show the content month schedule"): each month's content
     meeting, the reports it owes on their due day, and where it starts and
     ends. The months around the one on show are read once, with the
     reports made for them, under their own policies; never a read a day. */
  /* The calendar's months and reports, read once a month shown; a read that
     fails is never kept as an empty month, but says so with Try again, and
     a month or a meeting saved reads them again (review 2026-11-17). */
  var calMonths = { key: null, engs: [], reps: [], asked: null, failed: null };
  function calStale() { calMonths = { key: null, engs: [], reps: [], asked: null, failed: null }; }
  function loadCalMonths(m) {
    if (calMonths.key === m) return Promise.resolve(calMonths);
    if (calMonths.asked && calMonths.askedFor === m) return calMonths.asked;
    var ps = [-2, -1, 0, 1].map(function (k) { return CK.addMonths(m, k).slice(0, 7); });
    calMonths.askedFor = m;
    calMonths.asked = db.from('ops_engagements')
      .select('id, client_id, period, status, start_day, reports, meeting_at, meeting_na, manager_id, clients(name, slug)')
      .in('period', ps).then(function (r) {
        if (r.error) throw r.error;
        var engs = r.data || [];
        engs = engs.filter(function (e) { return e.status !== 'cancelled'; });
        var ids = engs.map(function (e) { return e.client_id; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
        var reps = !ids.length || !may('reports', 'view') ? Promise.resolve([])
          : db.from('sm_reports').select('id, kind, client_id, period_end, brand_id, on_request')
              .in('client_id', ids).gte('period_end', CK.addMonths(m, -3).slice(0, 7) + '-01')
              .then(function (x) { if (x.error) throw x.error; return x.data || []; });
        return reps.then(function (rs) {
          calMonths = { key: m, engs: engs, reps: rs.filter(function (x) { return !x.brand_id && !x.on_request; }), asked: null };
          return calMonths;
        });
      }).catch(function () { calMonths = { key: null, engs: [], reps: [], asked: null, failed: m }; return calMonths; });
    return calMonths.asked;
  }
  function openClientMonths(slug) {
    if (!slug) return;
    closeDrawer(true);
    state.wcWant = slug;
    if ($('sectionWork') && !$('sectionWork').hidden) { setView('months'); return; }
    history.replaceState(null, '', '/admin/?s=work&view=months&wc=' + encodeURIComponent(slug));
    if (bridge.show) bridge.show('work');
  }

  function paintCalendar(rows) {
    if (!holFresh()) {
      var was = HOL;
      holidays().then(function (h) { if (h !== was && $('workCal') && !$('workCal').closest('[hidden]')) paintCalendar(rows); });
    }
    var box = $('workCal');
    if (!/^\d{4}-\d{2}$/.test(state.month || '')) state.month = CK.today().slice(0, 7);
    var m = state.month, today = CK.today();
    var byDay = {};
    /* Each task on the day it is next owed: the commitment until client
       review, the publish date once it is approved, and the review date once
       it is live — which makes the calendar the month's content calendar. */
    var put = function (when, t, kind) {
      var d = dateValue(when);
      if (!d) return;
      (byDay[d] = byDay[d] || []).push({ t: t, kind: kind });
    };
    rows.forEach(function (t) {
      var due = dueOf(t), pub = isEveryday(t) ? null : t.publish_at;
      if (due && (!pub || dateValue(due) !== dateValue(pub))) put(due, t, 'due');
      if (pub) put(pub, t, 'pub');
    });
    /* The content months, once read: a month the reader may see, held to
       Whose work (theirs: a month they manage or one holding a task on the
       list; the team's: every month). A report the month owes takes its
       report task's place on its due day. */
    if (calMonths.key !== m && calMonths.failed !== m) loadCalMonths(m).then(function () { if ($('workCal') && !$('workCal').closest('[hidden]') && state.view === 'calendar') paintCalendar(rows); });
    else if (calMonths.key === m) {
      var meId = (bridge.me && bridge.me() || {}).id, withTask = {}, repTask = {};
      rows.forEach(function (t) {
        if (t.engagement_id) withTask[t.engagement_id] = 1;
        var rk = REPORT_KIND[t.source_type];
        if (rk && t.engagement_id) repTask[t.engagement_id + ':' + rk] = t;
      });
      var MON = window.ADspaceMoney, KIND_WORD = { social: 'Accounts Report due', ads: 'Advertising Report due' };
      calMonths.engs.forEach(function (e) {
        if (state.scope !== 'all' && e.manager_id !== meId && !withTask[e.id]) return;
        var cl = e.clients || {}, sp = monthSpanOf(e);
        var m0 = { e: e, who: cl.name || 'Client', slug: cl.slug || e.client_id };
        (byDay[sp[0]] = byDay[sp[0]] || []).push(Object.assign({ kind: 'mstart' }, m0));
        (byDay[sp[1]] = byDay[sp[1]] || []).push(Object.assign({ kind: 'mend' }, m0));
        if (e.meeting_at && !e.meeting_na) {
          var md = CK.day(e.meeting_at);
          (byDay[md] = byDay[md] || []).push(Object.assign({ kind: 'meet', at: e.meeting_at }, m0));
        }
        var dueDays = Number(MON.setting('report_due_days', sp[1])) || 0;
        var rDay = CK.addDays(sp[1], dueDays);
        (e.reports || []).forEach(function (rk) {
          if (!KIND_WORD[rk]) return;
          var rep = calMonths.reps.filter(function (x) { return x.kind === rk && x.client_id === e.client_id && x.period_end === sp[1]; })[0];
          var task = repTask[e.id + ':' + rk];
          if (task) Object.keys(byDay).forEach(function (k) { byDay[k] = byDay[k].filter(function (x) { return x.t !== task; }); });
          (byDay[rDay] = byDay[rDay] || []).push(Object.assign({ kind: 'rep', word: KIND_WORD[rk], report: rep && rep.id, task: task }, m0));
        });
      });
    }
    var ORDER = { meet: 0, rep: 1, due: 2, pub: 3, mstart: 4, mend: 5 };
    Object.keys(byDay).forEach(function (k) {
      byDay[k].sort(function (a, b) { return ORDER[a.kind] - ORDER[b.kind]; });
    });
    var MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var title = MON_LONG[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
    /* The short month draws under 360px, where "September 2026" with its two
       arrows and Today ran past the gutter; the day labels already say Sept. */
    var short = monthWord(m);
    var html = '<div class="calbar">' +
      '<button class="btn btn-sm iconbtn" data-cal="prev" type="button" aria-label="Previous month">' + window.ADspaceIcons.glyph('chevleft') + '</button>' +
      '<h3><span class="cal-mlong">' + esc(title) + '</span><span class="cal-mshort">' + esc(short) + '</span></h3>' +
      '<button class="btn btn-sm iconbtn" data-cal="next" type="button" aria-label="Next month">' + window.ADspaceIcons.glyph('chevron') + '</button>' +
      '<span class="cal-key" aria-hidden="true"><span class="cal-key-due">Due</span><span class="cal-key-pub">Post</span>' +
        '<span class="cal-key-meet">Meeting</span><span class="cal-key-rep">Report</span><span class="cal-key-month">Month</span></span>' +
      '<button class="btn btn-sm btn-quiet" data-cal="today" type="button">Today</button>' +
      '<button class="btn btn-sm btn-quiet cal-hols" data-cal="hols" type="button" aria-label="Public holidays">' + window.ADspaceIcons.glyph('calendar') + '<span class="cal-hols-word">Public holidays</span></button>' +
      '</div>';
    var first = m + '-01';
    /* Monday first, as this team's week is. */
    var start = CK.addDays(first, -((CK.weekday(first) + 6) % 7));
    var last = CK.addDays(CK.addMonths(m, 1) + '-01', -1);
    var end = CK.addDays(last, 7 - ((CK.weekday(last) + 6) % 7) - 1);
    var cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) {
      return '<div class="cal-dow">' + d + '</div>';
    }).join('');
    var held = 0, holHeld = 0, CAL_SHOW = 5;
    for (var d = start; d <= end; d = CK.addDays(d, 1)) {
      var list = byDay[d] || [], wd = CK.weekday(d);
      var out = d.slice(0, 7) !== m;
      if (!out && list.length) held++;
      if (!out && HOL && HOL[d]) holHeld++;
      var hol = HOL && HOL[d];
      var cls = 'cal-day' + (out ? ' is-out' : '') + (d === today ? ' is-today' : '') +
        ((wd === 0 || wd === 6) ? ' is-weekend' : '') + (hol ? ' is-holiday' : '') + (!list.length && !hol ? ' is-empty' : '');
      /* A chip names whose work it is and which piece, never the whole
         description (the user, 2026-10-09: "you dont need show the full card
         name, but few details needed like client name"): the client over the
         code and format, each one line cut to the cell; a task with no code
         reads its name. The press opens the card with the rest. */
      var chips = list.slice(0, CAL_SHOW).map(function (x) {
        if (x.kind === 'mstart' || x.kind === 'mend') {
          var mw = x.kind === 'mstart' ? 'Month starts' : 'Month ends';
          return '<span class="cal-mark" title="' + esc(x.who + ' · ' + mw) + '"><span class="cal-chip-who">' + esc(x.who) + '</span>' +
            '<span class="cal-chip-what">' + esc(mw) + '</span></span>';
        }
        if (x.kind === 'meet' || x.kind === 'rep') {
          var mWhat = x.kind === 'meet' ? 'Meeting · ' + CK.clock(x.at) : x.word;
          var mLate = x.kind === 'rep' && !x.report && d < today;
          return '<button class="cal-chip btn-sm ' + (x.kind === 'meet' ? 'is-meet' : 'is-rep') + (mLate ? ' is-late' : '') + '" type="button"' +
            ' data-cal-kind="' + x.kind + '" data-slug="' + esc(x.slug) + '"' + (x.report ? ' data-report="' + esc(x.report) + '"' : '') +
            (x.task ? ' data-task="' + esc(x.task.id) + '"' : '') +
            ' aria-label="' + esc(x.who + ', ' + mWhat) + '" title="' + esc(x.who + ' · ' + mWhat) + '">' +
            '<span class="cal-chip-who">' + esc(x.who) + '</span><span class="cal-chip-what">' + esc(mWhat) + '</span></button>';
        }
        var t = x.t, pub = x.kind === 'pub';
        var late = !pub && !isFinished(t) && d < today;
        var who = whoseWord(t) || 'No client';
        var what = t.code ? [t.code, formatShort(t)].filter(Boolean).join(' · ') : (t.content_desc || t.title || '');
        return '<button class="cal-chip btn-sm ' + (pub ? 'is-pub' : stageTone(t)) + (late ? ' is-late' : '') + '" type="button" data-task="' + esc(t.id) + '"' +
          ' aria-label="' + esc((pub ? 'Post: ' : 'Due: ') + who + ', ' + (t.title || '')) + '"' +
          /* Pointed at, a chip names its task whole (the user, 2026-10-11). */
          ' title="' + esc((t.title || what) + (who ? ' · ' + who : '')) + '">' +
          '<span class="cal-chip-who">' + esc(who) + '</span><span class="cal-chip-what">' + esc(what) + '</span></button>';
      }).join('') + (list.length > CAL_SHOW ? '<span class="cal-more">+' + (list.length - CAL_SHOW) + ' more</span>' : '');
      cells += '<div class="' + cls + '" data-day="' + esc(d) + '">' +
        '<span class="cal-num"><small>' + WEEKDAY[wd] + '</small>' +
          '<b>' + Number(d.slice(8, 10)) + '</b><small>' + MON_SHORT[Number(d.slice(5, 7)) - 1] + '</small></span>' +
        (hol ? '<span class="cal-hol" title="' + esc(hol) + '">' + esc(hol) + '</span>' : '') +
        chips + '</div>';
    }
    /* On a phone the month is a list of the days that hold work, so a month
       with none said nothing at all under its bar (the user, 2026-10-04:
       "the entire calendar is missing"). It says so, with the way to the
       month that has some. */
    box.innerHTML = html + (calMonths.failed === m ? '<div class="cal-fail"></div>' : '') +
      '<div class="cal' + (held || holHeld ? '' : ' is-blank') + '">' + cells + '</div>' +
      (held ? '' : '<div class="cal-none"></div>');
    if (calMonths.failed === m) UI.failLine(box.querySelector('.cal-fail'), 'The month\'s meetings and reports', null, function () {
      calStale(); paintCalendar(rows);
    });
    if (!held) UI.emptyLine(box.querySelector('.cal-none'), 'No tasks this month.');
    box.querySelector('[data-cal="prev"]').addEventListener('click', function () {
      state.month = CK.addMonths(m, -1); paintCalendar(rows);
    });
    box.querySelector('[data-cal="next"]').addEventListener('click', function () {
      state.month = CK.addMonths(m, 1); paintCalendar(rows);
    });
    box.querySelector('[data-cal="today"]').addEventListener('click', function () {
      state.month = CK.today().slice(0, 7); paintCalendar(rows);
    });
    box.querySelector('[data-cal="hols"]').addEventListener('click', function () {
      var btn = this;
      bridge.need(['handbook']).then(function () { window.ADspaceHandbook.holidays(btn); }).catch(function () {});
    });
    Array.prototype.forEach.call(box.querySelectorAll('.cal-chip'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-cal-kind');
        if (k === 'meet') { openClientMonths(b.getAttribute('data-slug')); return; }
        if (k === 'rep' && b.getAttribute('data-report')) { openReportRoute(b.getAttribute('data-report')); return; }
        if (k === 'rep' && !b.getAttribute('data-task')) { openClientMonths(b.getAttribute('data-slug')); return; }
        openDrawer(b.getAttribute('data-task'));
      });
    });
  }

  // ---- Capacity ------------------------------------------------------------
  /* Each person's planned load this week against their weekly capacity: the
     estimate of every open task they own that is due by the week's end,
     overdue work included. Nobody logs hours (the user, 2026-10-05: the bars
     sat empty beside open tasks), and every task carries its format's
     estimate. Own week alone without `ops.all`; the team's with it. */
  function weekStart() {
    var today = CK.today();
    return CK.start(CK.addDays(today, -((CK.weekday(today) + 6) % 7)));
  }
  /* The capacity strip left the board for the Dashboard's People
     (the revamp, 2026-11-13). */

  // ---- The view ------------------------------------------------------------
  /* The segment and the bar's controls follow the view: Group by is the
     list's axis and the workflow select is the board's, so each draws only
     with its view. */
  function applyView(v) {
    /* The Report view is gone (2026-10-12, the user: the Dashboard carries
       the team's figures); an old `view=report` or `view=load` opens the
       list. */
    if (v === 'report' || v === 'load') v = '';
    /* The view was Clients until 2026-09-28; an address that still says so
       lands on Months. */
    if (v === 'clients') v = 'months';
    if ((v === 'months' || v === 'outstation') && !may('ops', 'view')) v = '';
    /* List, Board and Calendar follow My Work unless the user group shuts
       one (2026-09-24). A view the group may not open falls to the first it
       may, and the list stays when every one of them is shut, because a
       route with no view at all is a blank page. */
    if ((v === 'list' || v === 'board' || v === 'calendar') && !may('ops.' + v, 'view')) v = '';
    if (!v || ['list', 'board', 'calendar', 'months', 'outstation'].indexOf(v) < 0) {
      v = ['list', 'board', 'calendar'].filter(function (k) { return may('ops.' + k, 'view'); })[0] || 'list';
    }
    state.view = v;
    var seg = $('workViews');
    if (seg) Array.prototype.forEach.call(seg.querySelectorAll('.acttab'), function (b) {
      var on = b.getAttribute('data-view') === state.view;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if ($('workGroup')) $('workGroup').hidden = state.view !== 'list';
    /* The client's months are not a filtered list, so the list's own
       controls say nothing about them. */
    var whole = state.view === 'months' || state.view === 'outstation';
    if (state.view !== 'months') placeMore(false);
    if ($('workScope')) $('workScope').hidden = whole;
    if ($('workWf')) $('workWf').hidden = state.view !== 'board';
    var find = $('workFind'), stg = $('workStage'), cnt = $('workCount');
    if (find && find.parentElement) find.parentElement.hidden = whole;
    var findMark = find && find.parentElement && find.parentElement.previousElementSibling;
    if (findMark && findMark.classList.contains('cmdbar-search')) findMark.hidden = whole;
    if (stg) stg.hidden = whole;
    if (cnt && whole) cnt.textContent = '';
    /* Outstation keeps the bar for its strip alone: the task acts and the
       period are the list's (2026-11-23). */
    if (state.view === 'outstation' && $('workPeriod')) $('workPeriod').hidden = true;
    /* Its bar holds the views alone: the count and the acts are the list's. */
    var barEnd = cnt && cnt.closest('.cmdbar-end');
    if (barEnd) barEnd.hidden = state.view === 'outstation';
    /* The client's months carry their own New task, which knows the client;
       a second add in the bar above it would be the same act twice. */
    if ($('workNew')) $('workNew').hidden = !may('ops', 'work') || whole;
    if (state.view !== 'outstation') showPeriod();
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
  }
  /* The segment answers the press first and the view is drawn a frame
     later: drawn in the same task, a long list held the choice back until it
     was finished, so the press read as a lag, and the surface sliding under
     the new view had nothing to start from. Two presses inside that frame
     draw once, the view last chosen. */
  var viewDraw = 0;
  /* On Months the view has one bar (2026-10-22, WRK-M1): the view strip and
     the section's ⋯ move into the Months bar, and the list's own bar steps
     away, so the strip, the client and the acts read as every other view's
     bar; on a phone the ⋯ also holds New month, one ⋯ a screen. Leaving
     Months, or a repaint of the Months bar, puts both home first. */
  var moreHome = null, viewsHome = null;
  function placeMore(intoMonths) {
    var w = $('workMoreWrap'), v = $('workViews');
    var bar = intoMonths && document.querySelector('.cwbar');
    var acts = bar && bar.querySelector('.cmdbar-acts');
    if (w) {
      if (!moreHome) moreHome = { p: w.parentNode, n: w.nextSibling };
      if (acts) acts.insertBefore(w, acts.firstChild);
      else if (w.parentNode !== moreHome.p) moreHome.p.insertBefore(w, moreHome.n && moreHome.n.parentNode === moreHome.p ? moreHome.n : null);
    }
    if (v) {
      if (!viewsHome) viewsHome = { p: v.parentNode, n: v.nextSibling };
      if (bar) bar.insertBefore(v, bar.firstChild);
      else if (v.parentNode !== viewsHome.p) viewsHome.p.insertBefore(v, viewsHome.n && viewsHome.n.parentNode === viewsHome.p ? viewsHome.n : null);
      if (viewsHome.p) viewsHome.p.hidden = !!bar;
    }
    syncNewMonth();
  }
  /* New month in the section's ⋯: a phone's, where the Months bar has room
     for one ⋯ and the add alone; a desk keeps its button. */
  function syncNewMonth() {
    var it = $('workMore') && $('workMore').querySelector('[data-a="newmonth"]');
    var eb = $('cwEng'), w = $('workMoreWrap');
    var inBar = !!(w && w.closest('.cwbar'));
    if (it) it.hidden = !(inBar && eb && !eb.hidden && isPhone());
    if (w) w.hidden = state.view === 'outstation' || !(state.moreAny || (it && !it.hidden));
    if (w && window.ADspaceMenu && window.ADspaceMenu.solo) window.ADspaceMenu.solo(w);
  }
  function isPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }
  if (window.matchMedia) {
    var phoneLine = window.matchMedia('(max-width: 640px)');
    if (phoneLine.addEventListener) phoneLine.addEventListener('change', syncNewMonth);
  }
  function setView(v) {
    applyView(v);
    if (bridge.setUrl) bridge.setUrl();
    var mine = ++viewDraw;
    requestAnimationFrame(function () {
      setTimeout(function () {
        if (mine !== viewDraw) return;
        /* viewBox() is what shows the months and hides the list, so the
           client's months go through it like every other view: drawn
           straight into a hidden box, they appeared only after a reload. */
        if (state.view === 'months') { viewBox(); paintClients(true); }
        else paint();
      }, 0);
    });
  }

  /* THE ROW IS THE WORKSPACE. A routine change never needs the task opened:
     the circle completes an everyday task, the owner and the due date are
     changed where they are printed, the stage is a select, and the ⋯ holds the
     rest. What opens the task is the title, into the sheet beside the list.
     Nothing here repeats the engagement's own facts: the line under the title
     is the one piece of context that places the task. */
  /* A content task is not ticked off from the list: its workflow moves it.
     Where the checkbox stands on an everyday task, the ring says how far
     along its own line it has come, which is what a list is scanned for. */
  function wfRing(t, fin) {
    var line = lineOf(t);
    var at = line.map(function (s) { return s.key; }).indexOf(t.stage_key);
    var n = line.length;
    /* A cancelled task ended without being finished, so its ring is empty
       and never the green of work that was done. */
    var cancelled = Boolean(t.cancelled_at);
    var done = cancelled ? 0 : fin ? n : Math.max(0, at);
    var said = cancelled ? 'Cancelled' : fin ? 'Finished' : n && at > -1 ? 'Step ' + (at + 1) + ' of ' + n : stageLabel(t);
    /* Finished is the filled green tick, never a full ring. */
    if (fin && !cancelled) {
      return window.ADspaceIcons.ring(1, 1, 'tring', 'role="img" aria-label="' + esc(said) + '"');
    }
    return window.ADspaceIcons.ring(done, n, 'tring', 'role="img" aria-label="' + esc(said) + '"');
  }
  /* The due cell's words: the date and how far off it is, with what the date
     is for where it is not the final due (a publish date, a review date). */
  function dueCell(t) {
    var v = dueOf(t), kind = dueLead(t);
    if (!v) return { long: 'No date', short: 'No date', label: 'No due date' };
    var w = dueWord(v);
    if (kind) w = kind + ' ' + (w === 'Today' || w === 'Tomorrow' ? w.toLowerCase() : w);
    /* The phone's shorter words say the same thing the desk's do: a task
       due today reads Today on both, not a bare date. */
    var n = daysAway(v);
    var near = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : '';
    /* The phone keeps how late, as the desk does (2026-10-27, WORK-6). */
    var sh = near || shortDate(v) + (n < 0 ? ' · ' + (-n) + (n === -1 ? ' day late' : ' days late') : '');
    if (kind) sh = kind + ' ' + (near ? near.toLowerCase() : shortDate(v));
    return { long: w, short: sh, label: (kind ? kind + ' ' : 'Due ') + niceDate(v) };
  }
  function rowOf(t, elsewhere) {
    var owners = elsewhere ? cw.owners : state.owners;
    var ownerIds = elsewhere ? (cw.ownerIds || {}) : state.ownerIds;
    var el = document.createElement('div');
    var fin = isFinished(t);
    var picking = !elsewhere && state.selecting;
    var picked = picking && state.picked[t.id];
    var dl = deadlineOf(t);
    el.className = 'svc-row task-row prow' + (fin ? ' is-off' : '') + (picked ? ' is-picked' : '') + prioClass(dl);
    el.setAttribute('data-task', t.id);
    var over = isLate(t) || (!fin && dueLead(t) && daysAway(dueOf(t)) < 0);
    var work = may('ops', 'work');
    var every = isEveryday(t);
    var p = plainOf(t);
    /* Under one client's Months the client is the page's, so a row leaves
       it out (2026-10-22, WRK-13). */
    var ctx = elsewhere ? (t.engagement_id && t.code_period ? monthWord(t.code_period) + ' content' : '') : (engName(t) || whoseWord(t));
    var check = picking
      ? '<input type="checkbox" class="trow-pick" data-a="pick"' + (picked ? ' checked' : '') + ' aria-label="Select ' + esc(t.title || serialOf(t)) + '">'
      : every && mayMove(t) && p !== 'cancelled'
        ? '<button class="tcheck' + (p === 'done' ? ' is-done' : '') + '" type="button" data-a="check" aria-pressed="' + (p === 'done') + '" aria-label="' +
            esc((p === 'done' ? 'Reopen ' : 'Mark complete: ') + (t.title || 'task')) + '"></button>'
        : wfRing(t, fin);
    var who = owners[t.id] || '';
    var canOwn = mayReassign(t) && !fin;
    var dc = dueCell(t);
    /* The final due is the one a row edits; a publish or review date is the
       step's, and is changed where the step is. */
    var dueEdit = work && !fin && !dueLead(t);
    var dueHtml = '<span class="due-long">' + esc(dc.long) + '</span><span class="due-short">' + esc(dc.short) + '</span>';
    el.innerHTML =
      '<span class="trow-check pr-lead">' + check + '</span>' +
      /* The priority is the row's exception, so it sits on the title line
         at its right end, where every card in the portal puts its chip. */
      '<button class="task-open pr-main" type="button">' + (!elsewhere && t.client_id && window.ADspaceAdmin && window.ADspaceAdmin.clientMark
        ? '<span class="task-mark">' + window.ADspaceAdmin.clientMark(t.clients || {}, t.client_id) + '</span>' : '') +
        '<span class="task-text"><span class="task-top"><b>' + esc(t.title) + '</b>' + vicTag(t.client_id, true) +
        (urgentDelivery(t) ? '<span class="tone is-danger task-pri">Urgent delivery</span>' : '') +
        (delayed(t) ? '<span class="tone is-off task-pri">Delayed</span>' : '') +
        (offered(t) && !takeable(t) ? '<span class="tone task-pri">Open to take</span>' : '') + '</span>' +
        '<small>' +
          esc(ctx) + '</small>' +
        (fin ? '' : '<span class="task-facts">' + fmtTag(t) + checkBar(t) + remCount(t) + '</span>') + '</span></button>' +
      '<span class="trow-meta pr-end">' +
      '<span class="task-owner">' + (canOwn
        ? '<button class="tinline" type="button" data-a="owner" aria-label="Assigned to, ' + esc(t.title) + ': ' + esc(who || 'nobody') + '. Change">' +
            avatar(who) + (who ? '<span class="tname">' + esc(who) + '</span>' : '<span class="mute">Assign</span>') + '</button>'
        : (who ? avatar(who) + esc(who) : '<span class="mute">—</span>')) + '</span>' +
      /* While a priority's deadline runs it is the row's date (the user,
         2026-10-11: two deadlines on one row read wrong); the due date
         returns once it is met, and stays on the task card throughout. */
      (dl && dl.first ? '<span class="task-due is-pri" aria-label="' + esc(dl.words + '. ' + dc.label) + '">' + priorityChip(t, dl) + '</span>' :
      '<span class="task-due' + (over ? ' is-over' : '') + '">' + (dueEdit
        ? '<button class="tinline" type="button" data-a="due" aria-label="' + esc(dc.label) + '. Change">' + dueHtml + '</button>'
        : '<span aria-label="' + esc(fin ? 'Finished ' + niceDate(t.completed_at || t.cancelled_at) : dc.label) + '">' +
            (fin ? esc(niceDate(t.completed_at || t.cancelled_at)) : dueHtml) + '</span>') + '</span>') +
      '</span>' +
      /* The stage stands outside the meta group: at a desk the group lays
         its cells into the row (display: contents), so the columns are as
         before; on a phone the stage is the state on the title's line
         (2026-11-18, the phone row). */
      '<span class="task-stage pr-state">' + (!elsewhere && takeable(t)
        ? '<button class="btn btn-sm task-take" type="button" data-a="take" aria-label="Take ' + esc(t.title) + '">Take</button>'
        : rowStage(t)) + '</span>' +
      '<span class="team-act pr-act">' + (work ? rowMenu(t, !elsewhere && takeable(t)) : '') + '</span>';
    el.querySelector('.task-open').addEventListener('click', function () {
      if (elsewhere) openDrawer(t.id, { from: 'client' }); else openDrawer(t.id);
    });
    var done = function () { if (elsewhere) readClientWork(); else refreshOne(t.id); };
    var pk = el.querySelector('[data-a="pick"]');
    if (pk) pk.addEventListener('change', function () { pickRow(t.id, pk.checked); });
    var ck = el.querySelector('[data-a="check"]');
    if (ck) ck.addEventListener('click', function () { toggleDone(t, el, done); });
    var ow = el.querySelector('[data-a="owner"]');
    if (ow) ow.addEventListener('click', function () { inlineOwner(t, el, ow, ownerIds[t.id], done); });
    var du = el.querySelector('[data-a="due"]');
    /* A date already promised moves with its reason, in the same sheet the
       task's own page opens; only a first date is set in place. Moved in
       place, every reschedule was filed Rescheduled with no reason, which is
       the one thing the report's replanning reads (audit, 2026-10-03). */
    if (du) du.addEventListener('click', function () {
      if (t.current_final_due_at) { openDue('final', { t: t, done: done }); return; }
      inlineDue(t, el, du, done);
    });
    wireStage(el.querySelector('.state-select'), t, el, done);
    rowSwipe(el, t, done);
    var tk = el.querySelector('[data-a="take"]');
    if (tk) tk.addEventListener('click', function () { takeTask(t, function (x) { rowNote(el, x); }, done); });
    wireRowMenu(el, t, done);
    return el;
  }

  /* THE STAGE. Every task's stage is one select, the same on a row, a board
     card and the task's head, with the stage it is at chosen: its moves
     grouped as `stageCell` draws them, then its whole workflow under All
     stages in the order the work runs (the user, 2026-11-22, the simpler
     stages, in place of one fixed list of 2026-09-26). A stage it cannot
     move to from here is drawn and greyed. A retired stage and Blocked are
     listed only for a task standing on them. Going back, skipping ahead, cancelling and reopening
     ask why, under the control, before the move is made. */
  function stageChoices(t) {
    var here = stageOf(t);
    var nexts = nextsOf(t, here);
    return stagesOf(t.workflow_id).filter(function (s) {
      return s.key === t.stage_key || (!s.retired && s.key !== 'blocked');
    }).map(function (s) { return { s: s, how: howTo(here, s, nexts, t) }; });
  }
  /* How a stage is reached from where the task stands: `here`, a `step` the
     workflow offers, a `skip` forward along the line, a move `back` along
     it, or not at all (''). A revision is entered only from its review and
     a take-down only from Live, so neither is skipped or gone back into. */
  function howTo(here, s, nexts, t) {
    if (!here) return '';
    if (s.key === here.key) return 'here';
    /* On hold, Blocked and Cancelled go back only to the stage the task
       left, Cancelled also to the start of the line, as the database holds
       it (ops_tasks.held_from, 2026-10-18). */
    var back = t && heldBack(t, here);
    if (back && !HELD[s.key]) return back.indexOf(s.key) > -1 ? 'step' : '';
    if (nexts.indexOf(s.key) > -1) return 'step';
    if (clientPosts(t) && (s.key === 'live' || s.key === 'performance_review')) return '';
    if (SIDE[here.stage_group] || SIDE[s.stage_group] || s.stage_group === 'revision' ||
        s.stage_group === 'taken_down' || s.retired) return '';
    return s.position > here.position ? 'skip' : s.position < here.position ? 'back' : '';
  }
  function howOf(t, key) {
    var here = stageOf(t), s = state.stages[t.workflow_id + '|' + key];
    return s ? howTo(here, s, nextsOf(t, here), t) : '';
  }
  /* A stage's moves for this task. Content the client posts has no Live or
     performance review of ours, and Scheduled leads to Completed (CLIENT
     POSTS, 2026-11-22), as `ops_transition_task` holds it. */
  function nextsOf(t, s) {
    var n = (s && s.next_stage_keys) || [];
    if (!t || !t.client_posts) return n;
    n = n.filter(function (k) { return k !== 'live' && k !== 'performance_review'; });
    if (s && s.key === 'scheduled' && n.indexOf('completed') < 0) n = ['completed'].concat(n);
    return n;
  }
  function clientPosts(t) { return Boolean(t && t.client_posts); }
  var HELD = { on_hold: 1, blocked: 1, cancelled: 1 };
  /* Where a held task may go back to, or null where the database keeps the
     workflow's own steps (a task held before its stage was recorded). */
  function heldBack(t, here) {
    if (!here || !HELD[here.key] || !t.held_from) return null;
    var from = state.stages[t.workflow_id + '|' + t.held_from];
    var out = from && !from.retired ? [t.held_from] : [];
    if (here.key === 'cancelled' || !from || from.retired) {
      var first = stagesOf(t.workflow_id).filter(function (x) {
        return !x.retired && !SIDE[x.stage_group] && x.stage_group !== 'revision' && !HELD[x.key];
      })[0];
      if (first && out.indexOf(first.key) < 0) out.push(first.key);
    }
    return out;
  }
  function stageWordOf(t, s) {
    if (isEveryday(t)) return (PLAIN[plainOfKey(s.key)] || {}).word || s.label;
    return stepWord(s, t.engagement_id) || s.label;
  }
  /* A row's stage: the select, and over it on a phone its word as a status
     (the dot and its word), the select laid unseen over the word so a press
     still opens the stages (2026-11-18, the user: the stage on the title's
     line). */
  function rowStage(t) {
    var cell = stageCell(t);
    if (cell.indexOf('<select') !== 0) return cell;
    var here = stageOf(t), every = isEveryday(t);
    var tone = every ? PLAIN[plainOf(t)].tone : stageTone(t);
    return '<span class="tstage-pick"><span class="tone ' + tone + ' tstage-word" aria-hidden="true">' + esc(here ? stageWordOf(t, here) : labelOfStage(t, t.stage_key)) + '</span>' + cell + '</span>';
  }
  function stageCell(t) {
    var every = isEveryday(t);
    var here = stageOf(t);
    var tone = every ? PLAIN[plainOf(t)].tone : stageTone(t);
    var hereWord = here ? stageWordOf(t, here) : labelOfStage(t, t.stage_key);
    var chip = '<span class="tone ' + tone + '">' + esc(hereWord) + '</span>';
    if (!mayMove(t) || !here) return chip;
    var opts = stageChoices(t);
    if (!opts.some(function (o) { return o.how && o.how !== 'here'; })) return chip;
    /* Grouped (the simpler stages, 2026-11-22, superseding one fixed
       list): the stage it stands on, Next (the forward move), Send back
       (the revision of the review in hand), Other moves (On hold,
       Cancelled, Taken down), then All stages in the line's order, a stage
       it cannot reach drawn greyed. The same moves as before. */
    var opt = function (o) {
      return '<option value="' + esc(o.s.key) + '"' + (o.how === 'here' ? ' selected' : '') +
        (o.how ? '' : ' disabled') + '>' + esc(stageWordOf(t, o.s)) + '</option>';
    };
    var taken = {};
    var pick = function (test) {
      return opts.filter(function (o) {
        if (taken[o.s.key] || !test(o)) return false;
        taken[o.s.key] = 1; return true;
      });
    };
    var fwd = nextOf(t);
    var mine = pick(function (o) { return o.how === 'here'; });
    var next = pick(function (o) { return o.s.key === fwd && (o.how === 'step' || o.how === 'skip'); });
    var back = pick(function (o) { return o.how === 'step' && o.s.stage_group === 'revision'; });
    var other = pick(function (o) { return o.how === 'step' && (HELD[o.s.key] || o.s.stage_group === 'taken_down'); });
    var rest = pick(function () { return true; });
    var grp = function (label, list) {
      return list.length ? '<optgroup label="' + esc(label) + '">' + list.map(opt).join('') + '</optgroup>' : '';
    };
    return '<select class="select select-sm state-select ' + tone + '" aria-label="Stage of ' + esc(t.title) + '">' +
      mine.map(opt).join('') + grp(STAGE_GROUP_WORD.next, next) + grp(STAGE_GROUP_WORD.back, back) +
      grp(STAGE_GROUP_WORD.other, other) + grp(STAGE_GROUP_WORD.all, rest) + '</select>';
  }
  var STAGE_GROUP_WORD = { next: 'Next', back: 'Send back', other: 'Other moves', all: 'All stages' };
  /* The select puts itself back at once: the move is the database's to make,
     and the repaint draws the stage it answered with. */
  function wireStage(sel, t, el, after) {
    if (!sel) return;
    sel.addEventListener('change', function () {
      var want = sel.value;
      sel.value = t.stage_key;
      if (want && want !== t.stage_key) stepFromRow(t, el, want, after);
    });
  }
  /* A ROW SWIPED LEFT SHOWS ITS NEXT STEP (the user, 2026-10-11: quick
     actions on a phone). Under a finger, a row whose next step the reader
     may take slides left and shows that step as one button at its right
     edge, named as the task's own button names it ("Move to Shooting"); a
     press takes the same path as the row's select, so a hand-off still asks
     who and a gate still refuses under the row. The swipe only shows the
     act, never takes it, because a sideways swipe elsewhere on My Work
     changes the view (`js/swipe.js`; the row is `data-noswipe`). A swipe
     back, a press elsewhere, a scroll or another row's swipe puts it back. */
  var swiped = null;
  function unswipe(row) {
    row = row || swiped;
    if (!row) return;
    if (swiped === row) swiped = null;
    row.classList.remove('is-swiping');
    if (!row.classList.contains('is-swiped')) { row.style.removeProperty('--sx'); if (row.__unact) row.__unact(); return; }
    row.style.setProperty('--sx', '0px');
    setTimeout(function () {
      if (swiped === row) return;
      row.classList.remove('is-swiped');
      row.style.removeProperty('--sx');
      if (row.__unact) row.__unact();
    }, 220);
  }
  function rowSwipe(el, t, after) {
    if (isFinished(t) || !mayMove(t)) return;
    var next = nextOf(t);
    if (!next || howOf(t, next) !== 'step') return;
    el.setAttribute('data-noswipe', '');
    el.classList.add('has-swipe');
    /* The step is made as a swipe begins and goes as the row settles back,
       so a row at rest holds only its own cells. */
    var act = null;
    function makeAct() {
      if (act && act.parentNode === el) return;
      act = document.createElement('button');
      act.type = 'button';
      act.className = 'btn btn-primary trow-next pr-float';
      act.textContent = verbFor(next, t);
      act.tabIndex = -1;
      act.setAttribute('aria-hidden', 'true');
      el.appendChild(act);
      act.addEventListener('click', function (e) {
        e.stopPropagation();
        unswipe(el);
        stepFromRow(t, el, next, after);
      });
    }
    el.__unact = function () { if (act && act.parentNode) act.parentNode.removeChild(act); act = null; };
    var x0 = 0, y0 = 0, base = 0, dx = 0, on = false, gone = false;
    var wide = function () { return Math.min(((act && act.offsetWidth) || 150) + 16, el.offsetWidth - 48); };
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      var p = e.touches[0];
      x0 = p.clientX; y0 = p.clientY; dx = 0; on = false; gone = x0 < 24;
      base = swiped === el ? -wide() : 0;
      if (swiped && swiped !== el) unswipe();
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (gone || e.touches.length !== 1) return;
      var p = e.touches[0], mx = p.clientX - x0, my = p.clientY - y0;
      if (!on) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        if (Math.abs(my) > Math.abs(mx) || (base === 0 && mx > 0)) { gone = true; return; }
        on = true;
        makeAct();
        el.classList.add('is-swiping', 'is-swiped');
      }
      dx = Math.max(-wide() - 24, Math.min(0, base + mx));
      el.style.setProperty('--sx', dx + 'px');
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    var end = function () {
      if (!on) return;
      on = false;
      el.classList.remove('is-swiping');
      if (dx < -Math.min(56, wide() / 2)) {
        el.classList.add('is-swiped');
        el.style.setProperty('--sx', -wide() + 'px');
        swiped = el;
      } else unswipe(el);
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }
  /* A press while a row stands open puts it back and does nothing else, as
     a phone's mail does. */
  document.addEventListener('click', function (e) {
    if (!swiped || (e.target.closest && e.target.closest('.trow-next'))) return;
    var inRow = swiped.contains(e.target);
    unswipe();
    if (inRow) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.ADspaceChrome.onScroll(function () { if (swiped) unswipe(); });

  /* The meeting stage is named for the meeting, not for a claim about it:
     whether it is in the diary is the month's to say, and the head says it.
     One word for the row and the stepper; a band or a board column keeps the
     name the workflow gives the stage. */
  function stepWord(s, inMonth) {
    if (!s) return '';
    return s.key === 'meeting_scheduled' && inMonth ? 'Content meeting' : s.label;
  }

  /* The row's ⋯ holds only what the row cannot already do (the user,
     2026-10-05: "so many options"): offering the task, and Delete. The name
     opens the task (the full record, a copy and a repeat are there), the
     owner cell changes the owner, the stage select moves it. Nothing to
     hold, no ⋯. */
  function rowMenu(t, takeShown) {
    var item = function (a, word, cls) {
      return window.ADspaceMenu.item(a, word, '', 'data-m');
    };
    var items =
      (takeable(t) && !takeShown ? item('take', 'Take') : '') +
      (mayMove(t) && !isFinished(t) ? item(offered(t) ? 'unoffer' : 'offer', offered(t) ? 'Withdraw offer' : 'Offer to team') : '') +
      (may('ops', 'manage') ? item('delete', 'Delete', 'is-danger') : '');
    if (!items) return '';
    return '<span class="kmenu-wrap">' +
      '<button class="kmenu-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="More for ' + esc(t.title) + '">' +
        window.ADspaceIcons.glyph('more') + '</button>' +
      '<span class="kmenu" hidden role="menu">' + items + '</span></span>';
  }
  function wireRowMenu(el, t, done) {
    var btn = el.querySelector('.team-act .kmenu-btn'), menu = el.querySelector('.team-act .kmenu');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      Array.prototype.forEach.call(document.querySelectorAll('#workQueue .kmenu, #cwList .kmenu'), function (m) {
        if (m !== menu) m.hidden = true;
      });
      var open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(btn, menu);
    });
    menu.addEventListener('click', function (e) {
      var it = e.target.closest('[data-m]');
      if (!it) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      var a = it.getAttribute('data-m');
      var from = el.closest('#cwList') ? { from: 'client' } : {};
      var sayRow = function (x) { rowNote(el, x); };
      if (a === 'take') { takeTask(t, sayRow, done); return; }
      if (a === 'offer' || a === 'unoffer') { offerTask(t, a === 'offer', sayRow, done); return; }
      /* Delete acts on the task as the sheet does, so the sheet opens and
         the question follows once the task is read. */
      from.then = openDelete;
      openDrawer(t.id, from);
    });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.team-act .kmenu-wrap')) return;
    Array.prototype.forEach.call(document.querySelectorAll('#workQueue .team-act .kmenu, #cwList .team-act .kmenu'), function (m) { m.hidden = true; });
  });

  /* ONE PRESS COMPLETES IT, and the way back is drawn at once. Completing
     stops any timer on the task (the database does that) and moves it out of
     the open bands; it stays in Completed with everything it had. */
  function toggleDone(t, el, done) {
    var p = plainOf(t);
    var from = t.stage_key;
    var next = p === 'done' ? 'todo' : 'complete';
    var ck = el.querySelector('[data-a="check"]');
    if (ck) { ck.disabled = true; ck.classList.toggle('is-done', next === 'complete'); }
    db.rpc('ops_transition_task', { p_task: t.id, p_next: next, p_version: t.version, p_note: null })
      .then(function (r) {
        var d = r.data;
        if (r.error || (d && d.error)) {
          if (ck) { ck.disabled = false; ck.classList.toggle('is-done', p === 'done'); }
          rowNote(el, r.error ? r.error.message : said(d.error, t));
          return;
        }
        if (next === 'complete') {
          /* Done goes back only where the workflow lets it (To do or In
             progress); a task ticked from Waiting or Review comes back In
             progress (2026-10-18: the Undo failed there in silence). */
          var doneSt = state.stages[t.workflow_id + '|complete'];
          var outs = (doneSt && doneSt.next_stage_keys) || ['todo', 'doing'];
          state.undone = { id: t.id, back: outs.indexOf(from) > -1 ? from : (outs.indexOf('doing') > -1 ? 'doing' : outs[0]), title: t.title };
        } else state.undone = null;
        done();
      }).catch(function (e) { if (ck) ck.disabled = false; rowNote(el, (e && e.message) || String(e)); });
  }
  /* The way back from a completion, drawn above the list once it repaints. */
  function paintUndone() {
    var u = state.undone;
    if (!u) return;
    state.undone = null;
    undoBar('Completed ' + (u.title || 'the task') + '.', function () {
      var t = (state.tasks || []).filter(function (x) { return x.id === u.id; })[0];
      db.rpc('ops_transition_task', { p_task: u.id, p_next: u.back, p_version: t ? t.version : null, p_note: null })
        .then(function (r) {
          var d = r.data;
          if (r.error || (d && d.error)) { msg('workMsg', r.error ? r.error.message : said(d.error, t), 'err'); return; }
          refreshOne(u.id);
        }).catch(function (e) { msg('workMsg', (e && e.message) || String(e), 'err'); });
    }, $('workMsg'));
  }

  /* OWNER, IN TWO PRESSES: the name, then the person. It saves on the pick;
     a refusal puts the name back and says why under the row. */
  function inlineOwner(t, el, btn, was, done) {
    var sel = document.createElement('select');
    sel.className = 'select select-sm tinline-pick';
    sel.setAttribute('aria-label', 'Assigned to, ' + (t.title || 'task'));
    sel.innerHTML = (was ? '' : '<option value="">Choose a person</option>') + pickable().map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === was ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
    }).join('');
    /* One press opens the colleagues to choose from (the user, 2026-11-13:
       "it requires a second click"): the finder hangs under the cell from a
       select laid unseen over the name, which stays in place; where the
       finder cannot open, the select stands in the name's place as before. */
    Array.prototype.forEach.call(btn.parentNode.querySelectorAll('.tinline-pick'), function (x) { x.remove(); });
    btn.parentNode.appendChild(sel);
    var finder = window.ADspaceForm && window.ADspaceForm.find;
    if (finder) {
      sel.classList.add('is-under');
      /* The pill keeps its fill while its choices are open. */
      if (window.MutationObserver) new MutationObserver(function () {
        btn.setAttribute('aria-expanded', sel.getAttribute('aria-expanded') === 'true' && sel.parentNode ? 'true' : 'false');
      }).observe(sel, { attributes: true, attributeFilter: ['aria-expanded'] });
    }
    if (!finder || !finder(sel)) { sel.classList.remove('is-under'); btn.hidden = true; sel.focus(); }
    var put = function () { if (sel.parentNode) sel.remove(); btn.hidden = false; btn.setAttribute('aria-expanded', 'false'); };
    sel.addEventListener('blur', function () {
      var box = document.getElementById('pickerBox');
      if (!sel.disabled && !(box && !box.hidden)) setTimeout(put, 120);
    });
    sel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); put(); btn.focus(); } });
    sel.addEventListener('change', function () {
      var pick = sel.value;
      if (!pick || pick === was) { put(); return; }
      sel.disabled = true;
      db.rpc('ops_assign_task', { p_task: t.id, p_owner: pick, p_version: t.version }).then(function (r) {
        var d = r.data;
        if (r.error || (d && d.error)) { sel.disabled = false; put(); rowNote(el, said(r.error ? r.error.message : d.error, t)); return; }
        state.owners[t.id] = nameOf(pick); state.ownerIds[t.id] = pick;
        state.rowSaid = { id: t.id, word: 'Reassigned to ' + nameOf(pick) + '.' };
        done();
      }).catch(function (e) { sel.disabled = false; put(); rowNote(el, (e && e.message) || String(e)); });
    });
  }

  /* DUE DATE, WHERE IT IS PRINTED. A first date is set; a date already set
     is rescheduled, and the database still decides whether this person may
     move it or is asking whoever set it. */
  function inlineDue(t, el, btn, done) {
    var inp = document.createElement('input');
    inp.type = 'date';
    /* A date picked in place opens the browser's calendar at once and leaves
       with it, so it stays the browser's own box (form.js §7). */
    inp.setAttribute('data-native', '');
    inp.className = 'input input-sm tinline-pick';
    inp.setAttribute('aria-label', 'Due date of ' + (t.title || 'task'));
    inp.value = dateValue(t.current_final_due_at);
    if (t.current_first_draft_due_at) inp.min = dateValue(t.current_first_draft_due_at);
    btn.hidden = true;
    btn.parentNode.appendChild(inp);
    inp.focus();
    if (inp.showPicker) { try { inp.showPicker(); } catch (e) {} }
    var put = function () { if (inp.parentNode) inp.remove(); btn.hidden = false; };
    inp.addEventListener('blur', function () { if (!inp.disabled) setTimeout(put, 150); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); put(); btn.focus(); } });
    inp.addEventListener('change', function () {
      if (!inp.value || inp.value === dateValue(t.current_final_due_at)) return;
      inp.disabled = true;
      saveDue(t, inp.value, function (out) {
        state.rowSaid = { id: t.id, word: out && out.asked ? 'Asked ' + (nameOf(t.created_by) || 'the person who set it') + ' to move it.' : 'Due ' + niceDate(inp.value + 'T00:00:00Z') + '.' };
        done();
      }, function (why) { inp.disabled = false; put(); rowNote(el, why); });
    });
  }
  /* A first final date only: a date already set moves through the due sheet,
     which asks the reason (`openDue`). */
  function saveDue(t, day, ok, bad) {
    db.rpc('ops_request_due_change', {
      p_task: t.id, p_kind: 'final', p_value: day + 'T00:00:00Z',
      p_reason: 'initial', p_note: null, p_version: t.version
    }).then(function (r) {
      var d = r.data;
      if (r.error) { bad(r.error.message); return; }
      if (d && d.error) { bad(said(d.error, t)); return; }
      ok(d);
    }).catch(function (e) { bad((e && e.message) || String(e)); });
  }

  /* The note an inline change left, on the row the repaint drew. */
  function paintRowSaid() {
    var m = state.rowSaid;
    if (!m) return;
    state.rowSaid = null;
    var row = document.querySelector('[data-task="' + m.id + '"]');
    if (row) rowNote(row, m.word, 'ok');
  }
  function labelOfStage(t, k) {
    var s = state.stages[t.workflow_id + '|' + k];
    return (s && s.label) || String(k || '').replace(/_/g, ' ');
  }

  function plainOfKey(k) { return k === 'complete' ? 'done' : k; }
  /* A step from a row, a card or a drop. Where the database needs something
     said before it will allow the move — what has to change, why a post came
     down, the date it is scheduled for or went live — the step sheet asks
     for it; every other move is made on the pick. */
  function stepFromRow(t, el, next, after) {
    if (!next) return;
    var how = howOf(t, next);
    if (how === 'back' || how === 'skip' || next === 'cancelled' || (isFinished(t) && !isEveryday(t))) {
      askWhy(t, el, next, how, after);
      return;
    }
    /* A move that gives the work to a colleague asks who, wherever it is
       made: the list, a board card and the task's own button give the same
       result (the user, 2026-10-05). */
    if (needsSay(t, next)) { openStep(t, next, { el: el, after: after }); return; }
    if (handsToColleague(next, t)) { openHand(t, next, { el: el, after: after }); return; }
    moveTo(t, el, next, null, after);
  }
  /* A hand-off asks who takes it; Client review also asks, with no draft
     link on the task, how the draft was sent, in the same sheet. */
  function openHand(t, next, o) {
    if (groupOf(t, next) !== 'client_review') { openStep(t, next, o); return; }
    var go = function (has) { openStep(t, next, has ? o : Object.assign({}, o, { note: WA_NOTE })); };
    db.from('ops_task_links').select('id').eq('task_id', t.id).is('archived_at', null).in('kind', ['draft', 'review']).limit(1)
      .then(function (r) { go(!r.error && r.data && r.data.length); }).catch(function () { go(false); });
  }
  /* WHY, ASKED WHERE THE PICK WAS MADE: one line under the row, the card or
     the task's next step, sent as the move. The reason goes on the record
     with it; a skip files it against every stage passed over. */
  function askWhy(t, el, next, how, after) {
    if (!window.ADspaceAsk || !el || !el.parentNode) return;
    var old = el.parentNode.querySelector(':scope > .asknote.is-why');
    if (old) old.remove();
    var to = labelOfStage(t, next);
    var q = window.ADspaceAsk.note(el, {
      label: 'Reason',
      send: 'Move to ' + to, once: true,
      save: function (why) {
        moveTo(t, el, next, null, after, how === 'skip' ? { skip: why } : { note: why });
      }
    });
    q.box.classList.add('is-why');
    q.box.querySelector('textarea').placeholder = q.box.querySelector('textarea').getAttribute('aria-label');
    q.open();
  }
  /* THE DAY A MOVE HAPPENED (the user, 2026-11-19: a move pressed days
     later read the work late). A move asks its day, today prefilled, back as
     far as the setting allows (`stage_back_days`, 7; 0 asks nothing); a day
     before today goes to `ops_transition_task_on`, today's to the move
     itself. */
  function backDays() {
    var n = Number(window.ADspaceMoney && window.ADspaceMoney.setting('stage_back_days'));
    return isFinite(n) && n > 0 ? n : 0;
  }
  function dayBox(el) {
    if (!el) return;
    var today = CK.today();
    el.max = today;
    el.min = CK.addDays(today, -backDays());
    el.value = today;
  }
  function movedOn(el) {
    if (!el || el.closest('[hidden]')) return null;
    var v = String(el.value || '');
    return v && v !== CK.today() ? v : null;
  }
  function moveFn(fn, args, on) {
    if (!on || fn !== 'ops_transition_task') return fn;
    args.p_on = on;
    return 'ops_transition_task_on';
  }
  /* A move made on a row, a card or by a drag is today's; its note offers
     the day it happened, which dates that move again. */
  function askMoveDay(t, el) {
    if (!backDays() || !window.ADspaceConfirm) return;
    var today = CK.today();
    window.ADspaceConfirm.ask({
      title: 'Date of move', go: 'Save', wait: true,
      field: { label: 'Date', type: 'date', value: today, min: CK.addDays(today, -backDays()), max: today }
    }, function (day) {
      if (!day || day === today) return '';
      return db.from('ops_task_events').select('id').eq('task_id', t.id).eq('event_type', 'stage_changed')
        .order('created_at', { ascending: false }).limit(1)
        .then(function (r) {
          var ev = r.data && r.data[0];
          if (r.error || !ev) return said('not-found', t);
          return db.rpc('ops_task_move_redate', { p_event: ev.id, p_on: day }).then(function (x) {
            var d = x.data;
            if (x.error) return dbWord(x.error.message);
            if (d && d.error) return said(d.error, t, d);
            rowNote(el, 'Dated ' + shortDate(day) + '.', 'ok');
            return '';
          });
        });
    });
  }
  /* One path for every way a stage is moved on this page — the select on a
     list row, the select on a board card, and a card dragged into a column.
     All three go through `ops_transition_task` and therefore through the same
     gates, and all three name the refusal on the thing that was moved rather
     than in a bar a screen away. */
  function moveTo(t, el, next, back, after, why) {
    if (!next) return;
    back = back || function () {};
    why = why || {};
    rowNote(el, '');
    var args = { p_task: t.id, p_next: next, p_version: t.version, p_note: why.note || null };
    if (why.skip) args.p_skip_reason = why.skip;
    db.rpc('ops_transition_task', args)
      .then(function (r) {
        if (r.error) { back(); rowNote(el, dbWord(r.error.message)); return; }
        var d = r.data;
        /* No draft link on the task: the step asks how it was sent, with
           WhatsApp already written in, rather than refusing the move. */
        if (d && d.error === 'needs-draft') { back(); openStep(t, next, { el: el, after: after, note: WA_NOTE }); return; }
        if (d && d.error) { back(); rowNote(el, said(d.error, t)); return; }
        /* A move that repaints the list and says nothing is a move nobody can
           tell they made: the row is rebuilt somewhere else in the band order
           and the select they pressed is gone. What happened is named under
           the row it happened on, once the repaint has drawn it. */
        state.moved = { id: t.id, t: t, word: isEveryday(t) ? (PLAIN[plainOfKey(next)] || {}).word || labelOfStage(t, next) : labelOfStage(t, next),
                        /* The page stays where the reader was: the repaint
                           rebuilds every band, and a phone that had scrolled
                           to keep the focused select in view jumped with it. */
                        y: window.ADspaceChrome.scrollY() };
        /* The band a row belongs to can change with its stage, so the queue is
           repainted rather than the cell patched. */
        if (after) after(); else refreshOne(t.id);
      }).catch(function (e) { back(); rowNote(el, (e && e.message) || String(e)); });
  }
  /* The note the last move left, drawn on the row the repaint has just made. */
  function paintMoved() {
    var m = state.moved;
    if (!m) return;
    state.moved = null;
    if (typeof m.y === 'number') {
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
      window.ADspaceChrome.scrollTo(m.y);
    }
    var row = document.querySelector('[data-task="' + m.id + '"]');
    if (row) rowNote(row, 'Moved to ' + m.word + '.', 'ok', m.t && backDays()
      ? { label: 'Change date', run: function () { askMoveDay(m.t, row); } } : null);
  }
  function rowNote(el, text, tone, act) {
    if (!el || !el.parentNode) { if (text) msg('workMsg', text, tone || 'err'); return; }
    var was = el.nextSibling;
    if (was && was.classList && was.classList.contains('task-note')) was.remove();
    if (!text) return;
    var note = document.createElement('div');
    note.className = 'msg ' + (tone || 'err') + ' task-note';
    note.textContent = text;
    if (act) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm btn-quiet task-note-act';
      b.textContent = act.label;
      b.addEventListener('click', act.run);
      note.appendChild(document.createTextNode(' '));
      note.appendChild(b);
    }
    el.parentNode.insertBefore(note, el.nextSibling);
    /* A note offering an act stays while the person may still want it. */
    if (tone === 'ok') setTimeout(function () { if (note.parentNode) note.remove(); }, act ? 12000 : 6000);
  }

  // ---- The task, opened from a list -----------------------------------------
  /* A task opened from the list, the board, the calendar, the bell or a
     client's Work pane opens here, in the portal's own sheet docked beside
     the list: what it is and where it stands, the one thing to do next, who
     has it, its dates and details, the checklist and the remarks; the brief,
     the files, the time and what happened lately fold under More. It is the
     task's one card: there is no full record (the user, 2026-10-09). */
  function openDrawer(id, o) {
    var d = $('taskDrawer');
    if (!d || !id) return;
    o = o || {};
    if (!d.hidden && state.drawer === id) { if (o.then) o.then(); return; }
    state.drawer = id;
    state.drawerFrom = o.from || 'work';
    /* Each task opens with its extras folded. */
    if ($('dwMore')) $('dwMore').open = false;
    state.drawerDirty = false;
    if (d.hidden) state.drawerOpener = document.activeElement;
    var row = (state.tasks || []).concat(cw.tasks || []).filter(function (x) { return x.id === id; })[0];
    $('dwTitle').textContent = row ? row.title : '';
    $('dwNo').textContent = row ? serialOf(row) : '';
    $('dwStatus').textContent = '';
    $('dwCtx').textContent = '';
    $('dwCtx').hidden = true;
    ['taskPeople', 'taskDates', 'taskFacts', 'taskMore', 'dwSteps', 'dwVideo'].forEach(function (x) { if ($(x)) $(x).innerHTML = ''; });
    ['taskOwnerMsg', 'taskDatesMsg', 'taskFactsMsg', 'dueAskMsg', 'dwReportMsg', 'dwVideoMsg'].forEach(function (x) { msg(x, ''); });
    ['dwSteps', 'dwVideo', 'dwVideoH', 'dwDeadline', 'dwDelayed', 'dwPost'].forEach(function (x) { if ($(x)) $(x).hidden = true; });
    if ($('dueAsk')) $('dueAsk').hidden = true;
    if ($('dwReport')) $('dwReport').hidden = true;
    $('dwNextTitle').textContent = '';
    $('dwNextLine').textContent = '';
    $('dwActs').innerHTML = '';
    $('dwHand').hidden = true;
    $('dwHand').removeAttribute('data-key');
    $('dwRate').hidden = true;
    CARD_FORMS.forEach(closeCardForm);
    shutRemark();
    ['dwLogMore'].forEach(function (x) { if ($(x)) $(x).open = false; });
    UI.skeleton($('dwChecks'), 2);
    msg('dwMsg', '');
    d.hidden = false;
    var card = d.querySelector('.sheet-card');
    if (card) { try { card.focus(); } catch (e) {} }
    var body = $('dwBody');
    if (body) body.scrollTop = 0;
    if (state.drawerFrom === 'work' && bridge.setUrl) bridge.setUrl();
    readTask(id, o.then);
  }
  function closeDrawer(noReload) {
    var d = $('taskDrawer');
    if (!d || d.hidden) return;
    d.hidden = true;
    var dirty = state.drawerDirty, id = state.drawer, from = state.drawerFrom;
    state.drawer = null;
    state.drawerFrom = null;
    state.task = null;
    if (!noReload && dirty) { if (from === 'client') readClientWork(); else load(); }
    if (from === 'work' && bridge.setUrl) bridge.setUrl();
    var opener = state.drawerOpener;
    state.drawerOpener = null;
    var row = id && document.querySelector('[data-task="' + id + '"] .task-open, [data-task="' + id + '"] .bcard-title');
    var back = opener && document.body.contains(opener) && opener.offsetParent !== null ? opener : row;
    if (back) { try { back.focus(); } catch (e) {} }
  }
  /* Typed words in the card are the reader's; a stray click beside it does
     not throw them away. */
  function drawerTyped() {
    return ['dwCheckAdd', 'dwLinkUrl', 'dwLinkLabel', 'dwComment', 'dwDescText'].some(function (x) {
      return $(x) && String($(x).value || '').trim();
    });
  }

  function paintDrawer(t) {
    if (!state.drawer || !t || t.id !== state.drawer) return;
    var p = plainOf(t), every = isEveryday(t), work = may('ops', 'work');
    var fin = isFinished(t);
    var n = derive(t);
    $('dwNo').textContent = serialOf(t);
    $('dwNo').setAttribute('aria-label', 'Copy ' + serialOf(t));
    var ck = $('dwCheck');
    ck.hidden = !(every && mayMove(t));
    ck.className = 'tcheck' + (p === 'done' ? ' is-done' : '');
    ck.setAttribute('aria-pressed', String(p === 'done'));
    ck.setAttribute('aria-label', p === 'done' ? 'Reopen' : 'Mark complete');
    paintHeadStage($('dwStatus'), t, n, $('dwActs'), true);
    $('dwTitle').textContent = t.title || 'Untitled task';
    /* One line that places it, and the way to where the rest of it lives:
       the month or the client is its own record, not this sheet's. */
    /* The client, the format and the month, the month itself the way to it
       (the user, 2026-10-08: "so many info here"). */
    var fmt = metaFormat(t).replace(/^[^:]*:\s*/, '');
    var ctx = [whoseWord(t), fmt].filter(Boolean).join(' · ');
    var ml = t.engagement_id ? monthLink(t) : null;
    /* The way to the client is drawn only where Clients opens it
       (2026-10-20, OPS-1). */
    var cl = !ml && t.clients && t.clients.slug && may(t.scope === 'lead' ? 'clients.leads' : 'clients', 'view')
      ? { label: t.scope === 'lead' ? 'View lead' : 'View client', href: '/admin/?s=clients&client=' + encodeURIComponent(t.clients.slug) } : null;
    var link = ml ? { label: t.code_period ? monthWord(t.code_period) : 'View month', href: ml.href } : cl;
    $('dwCtx').innerHTML = esc(ctx) + (vicTag(t.client_id) ? ' ' + vicTag(t.client_id) : '') + (link ? (ctx ? ' · ' : '') + '<a class="linkbtn tlink" href="' + esc(link.href) + '">' + esc(link.label) + CHEV_S + '</a>' : '');
    $('dwCtx').hidden = !ctx && !link;

    paintNext(NEXT_DW(), t, n);
    /* The deadline a priority sets, under the next step while it runs. */
    var dl = deadlineOf(t), dlBox = $('dwDeadline');
    if (dlBox) {
      dl = dl && dl.first ? dl : null;
      dlBox.className = 'task-deadline' + prioClass(dl);
      dlBox.innerHTML = dl ? priorityChip(t, dl) + '<span>Set to ' + esc(dl.word) + ' ' + esc(niceTime(dl.set)) + ' · deliver within ' +
        dl.hours + ' hours, by ' + esc(niceTime(dl.by)) + '</span>' : '';
      dlBox.hidden = !dl;
    }

    var dyBox = $('dwDelayed');
    if (dyBox) {
      dyBox.hidden = !delayed(t);
      dyBox.innerHTML = delayed(t) ? '<span class="tone is-off task-pri">Delayed</span><span>Marked ' + esc(shortDate(t.delayed_at)) +
        (nameOf(t.delayed_by) ? ' by ' + esc(nameOf(t.delayed_by)) : '') + ' in its Accounts Report · ' +
        esc(reasonWord(t.delayed_reason)) + (t.delayed_note ? ' · ' + esc(t.delayed_note) : '') + '</span>' : '';
    }

    paintPostRow(t);

    $('dwTitleEdit').hidden = !work || fin;

    // The brief
    var desc = String(t.description || '').trim();
    $('dwDesc').innerHTML = desc ? '<p class="ovnote">' + esc(desc) + '</p>' : '<p class="qempty">No brief.</p>';
    $('dwDescEdit').hidden = !work || fin;
    /* The card's quiet action carries its glyph like the others do. */
    $('dwDescEdit').innerHTML = (desc
      ? window.ADspaceIcons.glyph('pen') + 'Edit'
      : window.ADspaceIcons.glyph('plus') + 'Add');
    $('dwDescSec').hidden = !desc && (!work || fin);

    // Checklist
    var items = state.detail.checklist;
    var cbox = $('dwChecks');
    cbox.innerHTML = items.map(function (c) {
      var menu = work && !fin && !c.required
        ? itemMenu(c.label, [['rename', 'Rename'], ['remove', 'Remove', true]]) : '';
      return '<div class="qitem qitem-mid" data-row="' + esc(c.id) + '"><label class="checkrow' + (c.completed_at ? ' is-done' : '') + '">' +
        '<input type="checkbox" data-item="' + esc(c.id) + '"' + (c.completed_at ? ' checked' : '') + (work ? '' : ' disabled') + '>' +
        '<span class="checkrow-label">' + esc(c.label) + (c.required ? ' <span class="tone">Required</span>' : '') + '</span></label>' +
        menu + '</div>';
    }).join('') || (work && !fin ? '<p class="qempty">No items.</p>' : '');
    var doneN = items.filter(function (c) { return c.completed_at; }).length;
    $('dwCheckCount').textContent = items.length ? doneN + ' of ' + items.length : '';
    Array.prototype.forEach.call(cbox.querySelectorAll('[data-item]'), function (cb) {
      cb.addEventListener('change', function () {
        var want = cb.checked, line = cb.closest('.checkrow');
        call('ops_set_checklist', { p_item: cb.getAttribute('data-item'), p_done: want }, 'dwMsg', function (row) {
          if (!row || !row.id) { cb.checked = !want; return; }
          state.detail.checklist = state.detail.checklist.map(function (c) { return c.id === row.id ? row : c; });
          if (line) line.classList.toggle('is-done', Boolean(row.completed_at));
          var dn = state.detail.checklist.filter(function (c) { return c.completed_at; }).length;
          $('dwCheckCount').textContent = dn + ' of ' + state.detail.checklist.length;
          state.drawerDirty = true;
          /* A performance review is completed once its checks are done, so
             the step card says so the moment the last one is ticked. */
          if (state.task && state.task.id === t.id) paintNext(NEXT_DW(), state.task, derive(state.task));
        }, function () { cb.checked = !want; });
      });
    });
    Array.prototype.forEach.call(cbox.querySelectorAll('.qitem'), function (row) {
      var c = items.filter(function (x) { return x.id === row.getAttribute('data-row'); })[0];
      wireItemMenu(row, function (a) {
        if (a === 'rename') renameItem(t, c);
        if (a === 'remove') removeItem(t, c, $('dwChecks'), 'dwMsg');
      });
    });
    $('dwCheckOpen').hidden = !work || fin;
    $('dwCheckSec').hidden = !items.length && (!work || fin);

    // Files and links
    var live = state.detail.links.filter(function (l) { return !l.archived_at; });
    $('dwLinks').innerHTML = live.length ? '<ul class="qlinks">' + live.map(function (l) {
      var href = l.ref_type || l.script_id ? refHref(l) : safeUrl(l.url);
      var menu = work && !fin ? itemMenu(l.label || l.url, linkMenu(l)) : '';
      var main = '<span class="qlink-main"><span class="tone">' + esc(linkWord(l)) + '</span>' +
        (href ? '<a href="' + esc(href) + '"' + (l.ref_type || l.script_id ? '' : ' target="_blank" rel="noopener"') + '>' + esc(l.label || l.url) + '</a>' : '<span class="qlink-name">' + esc(l.label) + '</span>') +
        '</span>';
      /* The client's changes on its post, while the task is at Revision (Client). */
      var asked = l.asked && t.stage_key === 'revision_client' ? l.asked : null;
      if (asked) {
        main = '<div>' + main + '<p class="qlink-note">' + esc(String(asked.note).trim()) + '</p>' +
          '<small class="qlink-by">' + esc([window.ADspaceWords.en.step.changes, asked.reviewer ? String(asked.reviewer).trim() : '', niceTime(asked.created_at)].filter(Boolean).join(' · ')) + '</small></div>';
      }
      return '<li class="qitem" data-link="' + esc(l.id) + '">' + main + menu + '</li>';
    }).join('') + '</ul>' : '<p class="qempty">No files or links.</p>';
    Array.prototype.forEach.call($('dwLinks').querySelectorAll('.qitem'), function (row) {
      var l = live.filter(function (x) { return x.id === row.getAttribute('data-link'); })[0];
      wireItemMenu(row, function (a) {
        if (a === 'edit') openLinkEdit(l);
        if (a === 'remove') removeLinkIn(t, l, $('dwLinks'), 'dwMsg');
      });
    });
    $('dwLinkOpen').hidden = !work || fin;
    $('dwLinkSec').hidden = !live.length && (!work || fin);

    // Remarks, oldest first, as a conversation reads, each as it now stands.
    var comments = commentsOf(state.detail.events);
    var me = myId();
    $('dwComments').innerHTML = comments.length ? '<ul class="qcomments">' + comments.map(function (c) {
      var mine = work && (c.actor_id === me || may('ops', 'manage'));
      var menu = mine ? itemMenu('remark', [['edit', 'Edit'], ['remove', 'Remove', true]]) : '';
      return '<li class="qitem" data-comment="' + esc(c.id) + '"><div><p>' + esc(c.body) + '</p>' +
        '<small>' + esc(whoName(c.e)) + ' · ' + esc(niceTime(c.at)) + (c.edited ? ' · edited' : '') + '</small></div>' + menu + '</li>';
    }).join('') + '</ul>' : (work ? '<p class="qempty">No remarks.</p>' : '');
    Array.prototype.forEach.call($('dwComments').querySelectorAll('.qitem'), function (row) {
      var c = comments.filter(function (x) { return x.id === row.getAttribute('data-comment'); })[0];
      wireItemMenu(row, function (a) {
        if (a === 'edit') editComment(t, c);
        if (a === 'remove') removeComment(t, c, $('dwComments'));
      });
    });
    $('dwCommentForm').hidden = !work;
    if (!work) shutRemark();
    $('dwCommentSec').hidden = !comments.length && !work;

    paintTimeline(t);

    // Recent activity, and the whole of it on request.
    /* The talk is the Comments card's; what happened to the task is here. */
    var rest = taskItems(state.detail.events.filter(function (e) { return !/^comment/.test(e.event_type) && !TIMELINE_EVENTS[e.event_type]; }));
    var lines = window.ADspaceRecords.fold(rest).length;
    window.ADspaceRecords.paint($('dwLog'), rest, { limit: 3, empty: false });
    $('dwLogMore').hidden = lines <= 3;
    window.ADspaceRecords.paint($('dwLogAll'), rest, { offset: 3, empty: false });
    $('dwLogSec').hidden = !rest.length;

    paintReportRow(t);

    // The ⋯: the full record, the rare acts, Delete last. Every stage move
    // is the stage select.
    var menu = $('dwMenu');
    var rep = menu.querySelector('[data-a="repeat"]');
    rep.hidden = !work;
    /* A repeat already running reads as its edit (2026-10-22, WRK-11). */
    rep.textContent = state.rule && state.rule.active !== false ? 'Edit repeat' : 'Repeat';
    menu.querySelector('[data-a="duplicate"]').hidden = !work;

    menu.querySelector('[data-a="archive"]').hidden = !t.archived_at || !may('ops', 'manage');
    /* Who posts it, until it goes live: one item naming its next state. */
    var cpi = menu.querySelector('[data-a="clientposts"]');
    if (cpi) {
      var hasLive = Boolean(state.stages[t.workflow_id + '|live']);
      cpi.hidden = !hasLive || !mayMove(t) || Boolean(t.live_at) || t.cancelled_at ||
        ['live', 'performance_review', 'taken_down', 'completed'].indexOf(t.stage_key) > -1;
      cpi.textContent = t.client_posts ? 'Mark as posted by ' + AGENCY.trading_name : 'Mark as posted by client';
    }
    offerItems(menu, t);
    /* A ⋯ whose every item is withheld is not drawn (2026-10-20, OPS-1). */
    var anyItem = Array.prototype.some.call(menu.querySelectorAll('.kmenu-item'), function (b) {
      if (b.hidden) return false;
      var need = b.getAttribute('data-need');
      if (!need) return true;
      var p = need.split(':');
      return may(p[0], p[1] || 'view');
    });
    $('dwMenuWrap').hidden = !anyItem;
  }
  /* A REPORT TASK'S OWN REPORT (the user, 2026-10-09: "linkages to the
     report section"). The month asks for the report, the task stands for
     it, and the card goes to it: once made, where it stands and Open report;
     before, Start report makes it on the month's own span (a month starting
     on the 16th runs to the 15th), as New report in Reports does. */
  var REPORT_KIND = { report_social: 'social', report_ads: 'ads' };
  var REPORT_WORD = window.ADspaceWords.en.reportShort;
  var REPORT_STATE = window.ADspaceWords.line.reportState;
  var REPORT_SAID = {
    'month-gate': 'Its month in My Work does not include this report.',
    'denied': 'You do not have permission to start this report. Please ask an admin.',
    'bad-period': 'The month\'s dates could not be loaded.'
  };
  function monthSpanOf(e) {
    var d = Math.max(1, Math.min(28, Number(e.start_day) || 1)), y = Number(e.period.slice(0, 4)), mo = Number(e.period.slice(5, 7));
    var a = new Date(Date.UTC(y, mo - 1, d)), b = new Date(Date.UTC(y, mo, d) - 864e5);
    return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)];
  }
  function spanDates(sp) {
    var a = new Date(sp[0] + 'T00:00:00Z'), b = new Date(sp[1] + 'T00:00:00Z');
    return a.getUTCDate() + ' ' + MON_SHORT[a.getUTCMonth()] + ' to ' + b.getUTCDate() + ' ' + MON_SHORT[b.getUTCMonth()];
  }
  function openReportRoute(id) {
    closeDrawer(true);
    history.replaceState(null, '', '/admin/?s=reports&report=' + encodeURIComponent(id));
    if (bridge.show) bridge.show('reports');
  }
  /* The Accounts Report post a content task is linked to (2026-11-06):
     the report's month, the day it went out, how far after its post date,
     and the report itself one press away. Read once a task opens. */
  var postSeq = 0;
  function paintPostRow(t) {
    var box = $('dwPost');
    if (!box) return;
    box.hidden = true; box.innerHTML = '';
    if (!t || /^report_/.test(t.source_type || '') || !t.client_id) return;
    var seq = ++postSeq;
    db.rpc('ops_task_report_post', { p_task: t.id }).then(function (res) {
      var d = res && res.data && !res.error && !res.data.error ? res.data : null;
      var p = d ? d.post : null;
      if (seq !== postSeq || !p) return;
      var mo = String(p.period_start || '');
      var late = p.posted_on && t.publish_at ? Math.round((Date.parse(p.posted_on + 'T00:00:00Z') - Date.parse(CK.day(t.publish_at) + 'T00:00:00Z')) / 864e5) : 0;
      /* Linked on several accounts (2026-11-06): each account and its day,
         earliest first; one post reads as before. */
      var all = (d.posts && d.posts.length) ? d.posts : [p];
      var acct = function (x) { return x.platform === 'other' ? (x.platform_name || x.account_name || 'Other account') : (x.platform ? window.ADspaceAPI.platformWord(x.platform) : x.platform_name || ''); };
      var posted = all.length > 1
        ? all.map(function (x) { return acct(x) + ' ' + niceDate(x.posted_on + 'T04:00:00Z'); }).join(' · ')
        : 'Posted ' + niceDate(p.posted_on + 'T04:00:00Z');
      box.innerHTML = '<span>In the Accounts Report · ' + esc(MON_SHORT[Number(mo.slice(5, 7)) - 1] + ' ' + mo.slice(0, 4)) +
        ' · ' + esc(posted) +
        (late > 0 ? ' · ' + late + (late === 1 ? ' day' : ' days') + ' after its post date' : '') + '</span>' +
        (p.may_open ? '<button class="btn btn-sm btn-quiet" type="button" data-a="openreport">Open report' + CHEV_S + '</button>' : '');
      box.hidden = false;
      var b = box.querySelector('[data-a="openreport"]');
      if (b) b.addEventListener('click', function () { openReportRoute(p.report_id); });
    }).catch(function () {});
  }
  var reportSeq = 0;
  function paintReportRow(t) {
    var box = $('dwReport');
    if (!box) return;
    var kind = REPORT_KIND[t.source_type];
    var e = state.eng;
    if (!kind || !t.client_id || !e || e.id !== t.engagement_id || !may('reports', 'view')) { box.hidden = true; return; }
    var sp = monthSpanOf(e), seq = ++reportSeq;
    $('dwReportTitle').textContent = REPORT_WORD[kind];
    db.from('sm_reports').select('id, status, sent_on, version_no, period_start')
      .eq('client_id', t.client_id).eq('kind', kind).is('brand_id', null).eq('on_request', false)
      .gte('period_end', sp[0]).lte('period_end', sp[1])
      .order('period_start', { ascending: false }).limit(1)
      .then(function (q) {
        if (seq !== reportSeq || !state.task || state.task.id !== t.id) return;
        var act = $('dwReportAct'), line = $('dwReportLine');
        box.hidden = false;
        msg('dwReportMsg', '');
        if (q.error) { act.innerHTML = ''; line.textContent = 'Could not load the report.'; return; }
        var r = (q.data || [])[0];
        if (r) {
          line.textContent = [REPORT_STATE[r.status] || r.status, r.version_no > 1 ? 'Version ' + r.version_no : '',
            r.status === 'published' ? (r.sent_on ? 'Sent ' + niceDate(r.sent_on) : 'Not sent') : ''].filter(Boolean).join(' · ');
          act.innerHTML = '<button class="btn btn-sm" type="button" id="dwReportOpen">Open report' + CHEV_S + '</button>';
          $('dwReportOpen').addEventListener('click', function () { openReportRoute(r.id); });
          return;
        }
        line.textContent = 'Not started · ' + spanDates(sp);
        if (!may('reports', 'work') || isFinished(t)) { act.innerHTML = ''; return; }
        act.innerHTML = '<button class="btn btn-sm" type="button" id="dwReportStart">' +
          window.ADspaceIcons.glyph('plus') + 'Start report</button>';
        var b = $('dwReportStart');
        b.addEventListener('click', function () {
          b.disabled = true;
          msg('dwReportMsg', 'Starting…', '');
          db.rpc('sm_report_create', { p_client: t.client_id, p_start: sp[0], p_end: sp[1], p_kind: kind }).then(function (res) {
            var d = res.data || {};
            if (res.error || (d.error && !(d.error === 'exists' && d.id))) {
              var m = String((res.error && res.error.message) || d.error || '');
              var key = Object.keys(REPORT_SAID).filter(function (k) { return m.indexOf(k) > -1; })[0];
              b.disabled = false;
              msg('dwReportMsg', key ? REPORT_SAID[key] : (m || 'The report could not be started.'), 'err');
              return;
            }
            state.drawerDirty = true;
            if (d.error === 'exists') { openReportRoute(d.id); return; }
            /* A new report is written in the main contact's preferred
               language, as New report in Reports does. */
            db.from('client_contacts').select('lang').eq('client_id', t.client_id).eq('is_primary', true).limit(1).then(function (x) {
              var c = x && !x.error && (x.data || [])[0];
              if (!c || c.lang !== 'zh') return null;
              return db.from('sm_reports').update({ lang: 'zh' }).eq('id', d.id).select('id');
            }).catch(function () { return null; }).then(function () { openReportRoute(d.id); });
          }).catch(function (err) {
            b.disabled = false;
            msg('dwReportMsg', (err && err.message) || 'The report could not be started.', 'err');
          });
        });
      }).catch(function () {
        if (seq === reportSeq) { box.hidden = false; $('dwReportAct').innerHTML = ''; $('dwReportLine').textContent = 'Could not load the report.'; }
      });
  }

  // ---- Changing and taking back what was added --------------------------------
  /* A row the reader may change carries a ⋯ at its end, holding the acts for
     that one thing. It is the row menu every list in this console has. */
  function itemMenu(label, items) {
    return '<span class="kmenu-wrap">' +
      '<button class="kmenu-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="More for ' + esc(label) + '">' +
        window.ADspaceIcons.glyph('more') + '</button>' +
      '<span class="kmenu" hidden role="menu">' + items.map(function (x) {
        return window.ADspaceMenu.item(x[0], x[1], '', 'data-i');
      }).join('') + '</span></span>';
  }
  function shutItemMenus(except) {
    Array.prototype.forEach.call(document.querySelectorAll('.qitem .kmenu, .tlink-row .kmenu, .eng-ctl .kmenu, .eng-meetlink .kmenu'), function (m) {
      if (m === except) return;
      m.hidden = true;
      var b = m.parentNode && m.parentNode.querySelector('.kmenu-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function wireItemMenu(row, onPick) {
    var btn = row.querySelector('.kmenu-btn'), menu = row.querySelector('.kmenu');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      shutItemMenus(menu);
      var open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(btn, menu);
    });
    menu.addEventListener('click', function (e) {
      var it = e.target.closest('[data-i]');
      if (!it) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      onPick(it.getAttribute('data-i'));
    });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.qitem .kmenu-wrap, .tlink-row .kmenu-wrap, .eng-ctl .kmenu-wrap, .eng-meetlink .kmenu-wrap')) return;
    shutItemMenus(null);
  });

  /* A checklist item is renamed in place of the words it had, and removed
     with the way back drawn under the list. A required check is the review's
     own gate, so it carries no ⋯ at all. */
  function renameItem(t, c) {
    if (!c) return;
    ADspaceConfirm.ask({
      title: 'Rename item', go: 'Save',
      field: { label: 'Item', value: c.label, need: 'Enter the item.' }
    }, function (v) {
      call('ops_edit_checklist_item', { p_item: c.id, p_label: v }, msgHere(), function () {
        readTask(t.id, function () { msg(msgHere(), 'Item renamed.', 'ok'); });
      });
    });
  }
  function removeItem(t, c, host, where) {
    if (!c) return;
    call('ops_remove_checklist_item', { p_item: c.id }, where, function (d) {
      var gone = (d && d.removed) || c;
      readTask(t.id, function () {
        undoBar('Removed ' + gone.label + '.', function () {
          call('ops_add_checklist_item', { p_task: t.id, p_label: gone.label }, where, function (row) {
            var back = function () { readTask(t.id); };
            if (gone.completed_at && row && row.id) {
              call('ops_set_checklist', { p_item: row.id, p_done: true }, where, back, back);
            } else back();
          });
        }, host);
      });
    });
  }

  /* A link is corrected in the card's own form, and removed with its Undo. */
  var linkEditing = null;
  function openLinkEdit(l) {
    if (!l) return;
    linkEditing = l.id;
    openCardForm('dwLinkForm');
    $('dwLinkUrl').value = l.url || '';
    $('dwLinkKind').value = l.kind || 'other';
    refMode(DW_REF);
    $('dwLinkLabel').value = l.label || '';
    $('dwLinkSave').textContent = 'Save';
    $('dwLinkUrl').focus();
  }
  function removeLinkIn(t, l, host, where) {
    if (!l) return;
    call('ops_set_link_archived', { p_link: l.id, p_on: true }, where, function () {
      readTask(t.id, function () {
        undoBar((l.label || 'The link') + ' removed.', function () {
          call('ops_set_link_archived', { p_link: l.id, p_on: false }, where, function () { readTask(t.id); });
        }, host);
      });
    });
  }

  /* COMMENTS, AS THEY NOW STAND. A comment is never rewritten: a correction
     and a removal are later events that name it, so the thread is read by
     folding them in, oldest first, and the history keeps every word. */
  function commentsOf(events) {
    var by = {}, out = [];
    (events || []).slice().reverse().forEach(function (e) {
      if (e.event_type === 'commented') {
        var c = { id: e.id, body: (e.detail && e.detail.note) || '', actor_id: e.actor_id, at: e.created_at, edited: null, gone: false, e: e };
        by[e.id] = c;
        out.push(c);
        return;
      }
      if (e.event_type !== 'comment_edited' && e.event_type !== 'comment_removed' && e.event_type !== 'comment_restored') return;
      var ref = (e.to_value && e.to_value.event_id) || (e.from_value && e.from_value.event_id);
      var hit = by[ref];
      if (!hit) return;
      if (e.event_type === 'comment_edited') { hit.body = (e.detail && e.detail.note) || hit.body; hit.edited = e.created_at; }
      else hit.gone = e.event_type === 'comment_removed';
    });
    return out.filter(function (c) { return !c.gone; });
  }
  function editComment(t, c) {
    if (!c) return;
    ADspaceConfirm.ask({
      title: 'Edit remark', go: 'Save',
      field: { label: 'Remark', rows: 3, value: c.body, need: 'Enter a remark.' }
    }, function (v) {
      call('ops_edit_comment', { p_event: c.id, p_body: v }, msgHere(), function () {
        readTask(t.id, function () { msg(msgHere(), 'Remark edited.', 'ok'); });
      });
    });
  }
  function removeComment(t, c, host) {
    if (!c) return;
    call('ops_remove_comment', { p_event: c.id, p_on: true }, msgHere(), function () {
      readTask(t.id, function () {
        undoBar('Remark removed.', function () {
          call('ops_remove_comment', { p_event: c.id, p_on: false }, msgHere(), function () { readTask(t.id); });
        }, host);
      });
    });
  }

  /* One small form open in the sheet at a time, so there is one filled
     action beside the step's own, never three. */
  var CARD_FORMS = ['dwDescForm', 'dwCheckForm', 'dwLinkForm'];
  /* Remarks is one row (js/form.js §11): Add remark grows into the box and
     Send comes beside it; it counts as the card's small form, so opening
     one folds the other. */
  var remarkRow = null;
  function shutRemark() {
    if (!remarkRow || !$('dwComment')) return;
    $('dwComment').value = '';
    remarkRow.shut(true);
  }
  function openCardForm(id) {
    shutRemark();
    CARD_FORMS.forEach(function (f) { if (f !== id && $(f)) closeCardForm(f); });
    var form = $(id);
    if (!form) return;
    form.hidden = false;
    var opener = { dwDescForm: 'dwDescEdit', dwCheckForm: 'dwCheckOpen', dwLinkForm: 'dwLinkOpen' }[id];
    if ($(opener)) $(opener).setAttribute('aria-expanded', 'true');
  }
  function closeCardForm(id) {
    var form = $(id);
    if (!form) return;
    form.hidden = true;
    Array.prototype.forEach.call(form.querySelectorAll('input, textarea'), function (x) { x.value = ''; });
    if (id === 'dwLinkForm') { linkEditing = null; $('dwLinkKind').value = 'other'; $('dwLinkSave').textContent = 'Add'; refMode(DW_REF); }
    var opener = { dwDescForm: 'dwDescEdit', dwCheckForm: 'dwCheckOpen', dwLinkForm: 'dwLinkOpen' }[id];
    if ($(opener)) $(opener).setAttribute('aria-expanded', 'false');
  }
  /* The title is edited where it sits, the pen becoming the tick. A task with
     a code keeps its code; what is edited is the words after it. */
  function editSheetTitle() { editName($('dwTitle'), $('dwTitleEdit'), 'dwMsg'); }
  /* One pen edits the whole name (the user, 2026-10-08: "the pen button only
     allows to edit the content name"): a task with a code opens as the code
     and its description, and each part that changed goes to its own
     function; the code keeps its shape and the description may be blank. */
  function editName(host, pen, msgId) {
    var t = state.task;
    if (!t || !window.ADspaceAsk) return;
    var was = t.code ? (t.code + ' ' + (t.content_desc || '')).trim() : (t.content_desc || t.title || '');
    window.ADspaceAsk.rename(host, pen, {
      label: 'Name', saveLabel: 'Save name', value: was, max: 180,
      save: function (v) {
        if (!t.code) {
          call('ops_set_content_desc', { p_task: t.id, p_desc: v, p_version: t.version }, msgId, function (d) {
            applyTask(d); readTask(t.id, function () { msg(msgId, 'Saved.', 'ok'); });
          });
          return;
        }
        var m = String(v).trim().match(/^(\d{4}\s*W\s*[1-5]\s*\d{2,3})(?:\s+([\s\S]*))?$/i);
        if (!m) { msg(msgId, said('bad-code'), 'err'); paintTask(); return; }
        var code = m[1].replace(/\s/g, '').toUpperCase(), desc = (m[2] || '').trim();
        var codeWas = t.code;
        var descStep = function (row) {
          if (desc === (row.content_desc || '')) {
            readTask(t.id, function () {
              msg(msgId, 'Saved.', 'ok');
              if (row.code !== codeWas) undoBar('Code changed to ' + row.code + '.', function () { setCode(state.task, codeWas, false); }, $(msgId));
            });
            return;
          }
          call('ops_set_content_desc', { p_task: t.id, p_desc: desc, p_version: row.version }, msgId, function (d) {
            applyTask(d);
            readTask(t.id, function () {
              msg(msgId, 'Saved.', 'ok');
              if (d.code !== codeWas) undoBar('Code changed to ' + d.code + '.', function () { setCode(state.task, codeWas, false); }, $(msgId));
            });
          });
        };
        if (code === t.code) { descStep(t); return; }
        call('ops_set_code', { p_task: t.id, p_code: code, p_version: t.version }, msgId, function (d) {
          applyTask(d); descStep(d);
        }, paintTask);
      }
    });
  }

  /* The words a stored link kind is read by. */
  var LINK_WORD = { draft: 'Draft', review: 'Review', final: 'Final', brief: 'Brief', asset: 'File', other: 'Link' };

  /* RECORD LINKS. A task names the Creator Campaign or content set it is
     for, and that record lists the tasks back (the user, 2026-09-27: "link
     to which creator campaigns or content reviews etc. it works like a
     backlinks kind"). The link is a row like any other, taken off with the
     same Remove and Undo; it opens the record in the console, in this tab,
     and only for somebody who may read that record's section. */
  var REF_WORD = { campaign: 'Campaign', set: 'Content set' };
  var REF_PART = { campaign: 'campaigns', set: 'review' };
  var REF_NONE = { campaign: 'Untitled campaign', set: 'Content set' };
  function linkWord(l) {
    if (l.script_id) return 'Script';
    if (l.ref_type) return l.gone ? 'Deleted' : l.post_id ? 'Post' : (REF_WORD[l.ref_type] || 'Record');
    return LINK_WORD[l.kind] || sentence(l.kind);
  }
  function refHref(l) {
    if (l.script_id) return may('scripts', 'view') && /^\/admin\/\?/.test(String(l.url || '')) ? String(l.url) : '';
    if (!l.ref_type || l.gone || !may(REF_PART[l.ref_type], 'view')) return '';
    return /^\/admin\/\?/.test(String(l.url || '')) ? String(l.url) : '';
  }
  function linkMenu(l) {
    return l.ref_type || l.script_id ? [['remove', 'Remove', true]] : [['edit', 'Edit'], ['remove', 'Remove', true]];
  }
  function mayLinkRecord(t) {
    return Boolean(t && t.client_id) && (may('campaigns', 'view') || may('review', 'view') || may('scripts', 'view'));
  }
  /* The title a record has now, read with the task: the link keeps the one
     it had when it was made. A record since deleted reads Deleted; one the
     reader may not see keeps the stored title. */
  function freshRefs(links, then) {
    var ids = { campaign: [], set: [] };
    links.forEach(function (l) {
      if (l.ref_type && ids[l.ref_type] && !l.archived_at && may(REF_PART[l.ref_type], 'view')) ids[l.ref_type].push(l.ref_id);
    });
    var reads = [];
    if (ids.campaign.length) reads.push(['campaign', db.from('campaigns').select('id, title').in('id', ids.campaign)]);
    if (ids.set.length) reads.push(['set', db.from('batches').select('id, title').in('id', ids.set)]);
    /* The client's changes on a task's post, read from the review each time,
       never copied onto the task (the linked sections, 2026-11-27): the
       newest decision standing, drawn under the post while the task is at
       Revision (Client). */
    var posts = links.filter(function (l) { return l.post_id && !l.archived_at; }).map(function (l) { return l.post_id; });
    if (posts.length && may('review.sets', 'view') && state.task && state.task.stage_key === 'revision_client') {
      reads.push(['post', db.from('reviews').select('post_id, decision, note, reviewer, created_at')
        .in('post_id', posts).is('undone_at', null).order('created_at', { ascending: false })]);
    }
    if (!reads.length) { then(); return; }
    Promise.all(reads.map(function (x) { return x[1]; })).then(function (res) {
      res.forEach(function (r, i) {
        if (!r || r.error) return;
        var type = reads[i][0], by = {};
        if (type === 'post') {
          (r.data || []).forEach(function (row) { if (!by[row.post_id]) by[row.post_id] = row; });
          links.forEach(function (l) {
            var rv = l.post_id && !l.archived_at ? by[l.post_id] : null;
            l.asked = rv && rv.decision === 'changes' && String(rv.note || '').trim() ? rv : null;
          });
          return;
        }
        (r.data || []).forEach(function (row) { by[row.id] = row; });
        links.forEach(function (l) {
          if (l.ref_type !== type || l.archived_at) return;
          var row = by[l.ref_id];
          /* A post's link keeps its own words: the set's title and its number. */
          if (l.post_id && row) return;
          if (!row) { l.gone = true; return; }
          l.label = String(row.title || '').trim() || REF_NONE[type];
        });
      });
      then();
    }).catch(function () { then(); });
  }
  /* The Kind select offers Record only on a client's task, to somebody who
     may read a campaign or a content set. Added and taken away rather than
     hidden: Safari draws a hidden option. */
  function refOption(sel, t) {
    if (!sel) return;
    var has = sel.querySelector('option[value="record"]');
    if (mayLinkRecord(t)) {
      if (!has) {
        var o = document.createElement('option');
        o.value = 'record';
        o.textContent = 'Record';
        sel.appendChild(o);
      }
    } else if (has) {
      if (sel.value === 'record') sel.value = sel.options[0].value;
      has.remove();
    }
  }
  /* The client's campaigns and content sets, newest first, less those the
     task already names. A failed read says so and is never drawn as none. */
  function loadRefs(t, sel) {
    var live = {};
    (state.detail.links || []).forEach(function (l) {
      if (l.ref_type && !l.archived_at) live[l.ref_type + ':' + l.ref_id] = true;
    });
    var reads = [];
    if (may('campaigns', 'view')) {
      reads.push(['campaign', 'Creators', db.from('campaigns').select('id, title, created_at')
        .eq('client_id', t.client_id).order('created_at', { ascending: false })]);
    }
    if (may('review', 'view')) {
      reads.push(['set', 'Content Review', db.from('batches').select('id, title, created_at')
        .eq('client_id', t.client_id).order('created_at', { ascending: false })]);
    }
    sel.innerHTML = '<option value="">Loading</option>';
    sel.disabled = true;
    /* A content task follows one post (the content loop, 2026-11-10): the
       client's posts are offered by their set while the task follows none. */
    var hasPost = (state.detail.links || []).some(function (l) { return l.post_id && !l.archived_at; });
    /* And its video script (phase 2): the client's scripts, newest month first. */
    if (may('scripts', 'view') && !(state.detail.links || []).some(function (l) { return l.script_id && !l.archived_at; })) {
      reads.push(['script', 'Video Scripts', db.from('video_scripts').select('id, code, title, period')
        .eq('client_id', t.client_id).order('period', { ascending: false }).order('seq')]);
    }
    Promise.all(reads.map(function (x) { return x[2]; })).then(function (res) {
      var setRead = reads.map(function (x) { return x[0]; }).indexOf('set');
      var sets = setRead >= 0 && res[setRead] && !res[setRead].error ? (res[setRead].data || []) : [];
      if (hasPost || !sets.length) return [res, null];
      return db.from('posts').select('id, batch_id, position, created_at')
        .in('batch_id', sets.map(function (b) { return b.id; }))
        .order('position').order('created_at').then(function (p) { return [res, p, sets]; });
    }).then(function (all) {
      var res = all[0], posts = all[1], sets = all[2];
      var html = '', n = 0, failed = false;
      res.forEach(function (r, i) {
        if (!r || r.error) { failed = true; return; }
        var type = reads[i][0];
        var rows = (r.data || []).filter(function (row) { return !live[type + ':' + row.id]; });
        if (!rows.length) return;
        html += '<optgroup label="' + esc(reads[i][1]) + '">' + rows.map(function (row) {
          n++;
          return '<option value="' + esc(type + ':' + row.id) + '">' +
            esc(type === 'script' ? [row.code, String(row.title || '').trim()].filter(Boolean).join(' \u00b7 ') || 'Video script'
              : String(row.title || '').trim() || REF_NONE[type]) + '</option>';
        }).join('') + '</optgroup>';
      });
      if (posts && posts.error) failed = true;
      else if (posts) {
        var byBatch = {};
        (posts.data || []).forEach(function (q) { (byBatch[q.batch_id] = byBatch[q.batch_id] || []).push(q); });
        var opts = '';
        sets.forEach(function (b) {
          (byBatch[b.id] || []).forEach(function (q, i) {
            n++;
            opts += '<option value="' + esc('post:' + q.id) + '">' +
              esc((String(b.title || '').trim() || REF_NONE.set) + ' \u00b7 Post ' + (i + 1)) + '</option>';
          });
        });
        if (opts) html += '<optgroup label="Content Review posts">' + opts + '</optgroup>';
      }
      sel.innerHTML = n ? '<option value="">Choose a post or script</option>' + html
        : '<option value="">' + (failed ? 'Unable to load' : 'No posts or scripts') + '</option>';
      sel.disabled = false;
    }).catch(function () {
      sel.innerHTML = '<option value="">Unable to load records</option>';
      sel.disabled = false;
    });
  }
  /* Kind Record swaps the address for the record picker, in the address's
     place, so the row keeps its shape. */
  function refMode(f) {
    var on = $(f.kind).value === 'record';
    $(f.refField).hidden = !on;
    f.hide.forEach(function (id) { if ($(id)) $(id).hidden = on; });
    if (on && state.task) loadRefs(state.task, $(f.ref));
  }
  var DW_REF = { kind: 'dwLinkKind', ref: 'dwLinkRef', refField: 'dwLinkRefField',
                 hide: ['dwLinkUrlField', 'dwLinkLabelLab', 'dwLinkLabel'] };
  function linkRecord(t, pick, where, then) {
    var m = /^(campaign|set|post|script):(.+)$/.exec(String(pick || ''));
    if (!m) { msg(where, 'Choose a post or script.', 'err'); return; }
    if (m[1] === 'post') {
      call('ops_link_post', { p_task: t.id, p_post: m[2], p_version: t.version }, where, then);
      return;
    }
    if (m[1] === 'script') {
      call('ops_link_script', { p_task: t.id, p_script: m[2], p_version: t.version }, where, then);
      return;
    }
    call('ops_link_record', { p_task: t.id, p_type: m[1], p_ref: m[2], p_version: t.version }, where, then);
  }
  /* A draft sent through Content Review is the client's review link. Where
     the task names a content set and carries no draft yet, the address is
     written in for the person to keep or change (prefilled, not fixed). */
  function prefillDraft(urlEl, labelEl) {
    var t = state.task;
    var set = (state.detail.links || []).filter(function (l) {
      return l.ref_type === 'set' && !l.archived_at && !l.gone;
    })[0];
    if (!t || !t.client_id || !set || !urlEl || String(urlEl.value || '').trim()) return;
    db.from('clients').select('access_token').eq('id', t.client_id).then(function (r) {
      var tok = r && !r.error && r.data && r.data[0] && r.data[0].access_token;
      if (!tok || String(urlEl.value || '').trim()) return;
      urlEl.value = location.origin + '/review/?k=' + encodeURIComponent(tok);
      if (labelEl && !String(labelEl.value || '').trim()) labelEl.value = set.label;
    }).catch(function () {});
  }
  /* Opening Files and links on a task still owing its draft, with a content
     set named, starts on Draft with the review link in. */
  function draftDue(t) {
    var s = stageOf(t), g = s ? s.stage_group : '';
    return !linked() && (state.detail.links || []).some(function (l) {
      return l.ref_type === 'set' && !l.archived_at && !l.gone;
    }) && (isWork(g) || g === 'internal_review' || g === 'revision');
  }

  /* THE TASKS A RECORD NAMES, for the campaign's Overview and the content
     set's panel: `ops_record_tasks` answers only the tasks the reader may
     see, and nothing to somebody who may not read the record. */
  function recordTasks(type, id, then) {
    if (!may('ops', 'view')) { then([]); return; }
    db.rpc('ops_record_tasks', { p_type: type, p_ref: id }).then(function (r) {
      then(r.error || !Array.isArray(r.data) ? null : r.data);
    }).catch(function () { then(null); });
  }
  function recordTaskRows(rows) {
    return '<div class="ovtable"><div class="ovhead ovrow-task"><span>Task</span><span>Assigned to</span>' +
      '<span>Stage</span><span class="ovamt">Due</span></div>' +
      rows.map(function (x) {
        var tone = STAGE_TONE[x.stage_group] || '';
        var done = x.completed_at || x.cancelled_at;
        return '<a class="ovrow ovrow-task' + (done ? ' is-off' : '') + '" href="/admin/?s=work&amp;open=' + encodeURIComponent(x.id) + '">' +
          '<span class="ovname">' + esc(x.title || x.serial) + '<small class="ovtok">' + esc(x.serial) +
            (x.post_no ? ' \u00b7 Post ' + esc(String(x.post_no)) : '') + '</small></span>' +
          '<span class="ovdim">' + (x.owner ? esc(x.owner) : '<span class="muted">—</span>') + '</span>' +
          '<span><span class="tone ' + esc(tone || 'tone-plain') + '">' + esc(x.cancelled_at ? 'Cancelled' : x.stage) + '</span></span>' +
          '<span class="ovamt">' + (x.final_due_at ? esc(niceDate(x.final_due_at)) : '<span class="muted">—</span>') + '</span></a>';
      }).join('') + '</div>';
  }

  /* THE NEXT STEP, IN THE SHEET AND ON THE FULL RECORD ALIKE. One derived
     state, drawn by one function into either place, so the two can never
     say different things about the same task. */
  function NEXT_DW() {
    return { box: $('dwNext'), title: $('dwNextTitle'), line: $('dwNextLine'), list: $('dwNextList'),
             late: $('dwNextLate'), hand: $('dwHand'), on: $('dwOnRow'), onDay: $('dwOn'),
             lab: $('dwHandLab'), to: $('dwHandTo'), acts: $('dwActs'), rate: $('dwRate'), msg: 'dwMsg', ids: 'dw',
             steps: $('dwSteps') };
  }
  /* The workflow as a row of steps over the next step (the user, 2026-10-09:
     the card had lost the full record's strip): done quiet, the current one
     named, the next said. Not buttons: moving a stage is the next step's
     job, and any other move asks for a reason from the row's stage select. */
  function paintSteps(t, box) {
    if (!box) return;
    var line = lineOf(t);
    var here = stageOf(t);
    var at = -1;
    if (here) {
      at = line.map(function (s) { return s.key; }).indexOf(here.key);
      if (at < 0 && here.stage_group === 'revision') {
        at = line.map(function (s) { return isWork(s.stage_group); }).indexOf(true);
      }
      if (at < 0) at = line.map(function (s) { return s.key; }).indexOf(cameFrom(t));
    }
    if (!line.length || at < 0) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    var target = nextOf(t);
    var done = isFinished(t) && !t.cancelled_at;
    var word = function (s) { return stepWord(s, state.eng); };
    /* The line read in phases (the simpler stages, 2026-11-22): a segment a
       phase, the stage named inside the one in hand, every stage kept. */
    var phases = phasesOf(line);
    /* A revision and a lane beside the line (On hold, Blocked) name
       themselves inside the phase of the stage they left. */
    var nowSt = here || line[at];
    var curPh = PHASE_OF[nowSt.stage_group] || PHASE_OF[line[at].stage_group] || phases[0].key;
    var curI = phases.map(function (p) { return p.key; }).indexOf(curPh);
    box.innerHTML =
      '<ol class="tsteps-bar tsteps-phases" aria-label="Workflow">' + phases.map(function (p, i) {
        var cls = (done || i < curI) ? 'is-done' : i === curI ? 'is-now' : '';
        var under = !done && i === curI ? word(nowSt) : (p.key === 'post' && clientPosts(t) ? PHASE_WORD.byClient : '');
        var said = p.word + (under ? ', ' + under : '') + ((done || i < curI) ? ', done' : i === curI ? ', current' : '');
        return '<li class="' + cls + '"' + (i === curI && !done ? ' aria-current="step"' : '') + '>' +
          '<span class="tph-bar" aria-hidden="true"></span>' +
          '<span class="tph-name" aria-hidden="true">' + esc(p.word) + '</span>' +
          (under ? '<span class="tph-at" aria-hidden="true">' + esc(under) + '</span>' : '') +
          '<span class="sr">' + esc(said) + '</span></li>';
      }).join('') + '</ol>' +
      (target && !done && target !== line[at].key
        ? '<p class="tsteps-word">Next: <b>' + esc(labelForKey(target)) + '</b></p>' : '');
  }
  /* The four phases a line is read in, from each stage's group; a phase
     with no stage on the line is left out (an everyday task has no Posting). */
  var PHASE_OF = {
    intake: 'make', ready: 'make', active: 'make', in_progress: 'make',
    internal_review: 'review', revision: 'review', client_review: 'review',
    approved: 'post', scheduled: 'post', live: 'post', delivered: 'post', taken_down: 'post',
    performance: 'close', done: 'close'
  };
  var PHASE_WORD = { make: 'Production', review: 'Review', post: 'Posting', close: 'Completion', byClient: 'Posted by client' };
  var PHASES = ['make', 'review', 'post', 'close'];
  function phasesOf(line) {
    var have = {};
    line.forEach(function (s) { have[PHASE_OF[s.stage_group] || 'make'] = 1; });
    return PHASES.filter(function (k) { return have[k]; }).map(function (k) { return { key: k, word: PHASE_WORD[k] }; });
  }
  function paintNext(b, t, n) {
    if (!b.box) return;
    if (b.steps) paintSteps(t, b.steps);
    b.box.classList.toggle('is-blocked', Boolean(n.blocked));
    /* A reader who cannot move work (My Work at View) reads where the task
       stands and its next stage on the strip, never an instruction they
       have no control for (2026-10-27, WORK-4). */
    var told = may('ops', 'work') || n.blocked || n.rate || !b.steps || (b.steps && b.steps.hidden);
    b.title.textContent = told ? n.title : '';
    b.title.hidden = !told;
    b.line.textContent = told ? n.line || '' : '';
    b.line.hidden = !told || !n.line;
    b.list.innerHTML = told ? (n.list || []).map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') : '';
    b.list.hidden = !told || !(n.list || []).length;
    paintMonth(b, t, n);
    /* The final date is the day the work is owed AT CLIENT REVIEW, so the
       line says which of the two has happened. */
    /* Late by a priority's deadline alone is said by its own line under the
       next step; this one is the due date's. */
    var over = daysAway(t.current_final_due_at);
    var dueOver = isLate(t) && over !== null && over < 0;
    b.late.hidden = !dueOver;
    b.late.textContent = dueOver
      ? 'Late: ' + Math.abs(over) + (Math.abs(over) === 1 ? ' day' : ' days') + ' past the due date, before client review.'
      : '';
    b.acts.innerHTML = '';
    /* Somebody who is not the Task Owner reads the step and cannot take it. */
    if ((n.go || n.alt) && !mayMove(t)) {
      if (b.hand) b.hand.hidden = true;
      var ow = nameOf((state.ownerIds && state.ownerIds[t.id]) || ownerId(t)) || 'someone else';
      b.acts.innerHTML = '<p class="qnext-owner">Assigned to ' + esc(ow) + '. Ask them or an admin to move it.</p>';
      b.acts.hidden = false;
      paintRate(b, t, n);
      return;
    }
    paintHand(b, t, n);
    if (n.go) b.acts.appendChild(actButton(n.go, true, b));
    if (n.alt) b.acts.appendChild(actButton(n.alt, false, b));
    b.acts.hidden = !n.go && !n.alt;
    paintRate(b, t, n);
  }
  /* WHO TAKES IT NEXT. A step is where work changes hands, so the step asks
     who takes it: the person is chosen by default, and a tick keeps the task
     with the owner who has it (the team, 2026-09-25: "change owner we do it as
     mandatory but the tick ... Mark as myself"). A performance review goes
     back to whoever created the task unless somebody else is named. */
  function paintHand(b, t, n) {
    if (!b.hand) return;
    var mv = n.go && n.go.move;
    var show = Boolean(mv) && may('ops', 'work');
    b.hand.hidden = !show;
    if (b.on) b.on.hidden = !show || !backDays();
    if (!show) return;
    var key = t.id + '|' + mv;
    var perf = mv === 'performance_review';
    b.hand.setAttribute('data-perf', perf ? '1' : '');
    if (b.hand.getAttribute('data-key') === key) return;
    b.hand.setAttribute('data-key', key);
    dayBox(b.onDay);
    var cur = ownerId(t);
    /* One picker, never a switch beside it (the user, 2026-10-11): the one
       who has it now is the first choice (Me where that is the reader), and
       a hand-off opens on the person it usually goes to, else asks. */
    var mine = cur && cur === myId();
    var keep = !perf && cur ? '<option value="__keep">' + esc(mine ? 'Me (' + (ownerName(t) || 'you') + ')' : 'Keep with ' + (ownerName(t) || 'the person assigned')) + '</option>' : '';
    b.to.innerHTML = keep + '<option value="">Choose a person</option>' + pickable().filter(function (m) {
      return perf || m.id !== cur;
    }).map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(person(m)) + (m.id === t.created_by ? ' (creator)' : '') + '</option>';
    }).join('');
    var def = perf ? t.created_by : handOffTo(mv, t, cur);
    b.to.value = firstOffered(b.to, [def, perf ? '' : t.created_by, perf ? '' : '__keep']);
    b.lab.textContent = perf ? 'Reviewer' : 'Assign to';
    b.lab.hidden = false;
    b.to.hidden = false;
  }
  function handOf(b) {
    if (!b || !b.hand || b.hand.hidden) return { who: null };
    if (b.to.value === '__keep') return { who: null };
    if (b.hand.getAttribute('data-perf') === '1') return { who: b.to.value || null };
    if (!b.to.value) return { missing: true };
    return { who: b.to.value };
  }
  /* A finished task is rated on the card that says it is finished: one to
     five, changeable, each rating a line in its history. */
  var STAR = window.ADspaceIcons.glyph('star');
  function paintRate(b, t, n) {
    if (!b.rate) return;
    var show = Boolean(n.rate) && Boolean(t.completed_at);
    b.rate.hidden = !show;
    if (!show) return;
    var r = Number(t.rating) || 0;
    var can = may('ops', 'work');
    b.rate.innerHTML = '<p class="qrate-lab">' + (r ? 'Rated ' + r + ' of 5' + (t.rated_by ? ' by ' + esc(nameOf(t.rated_by) || '') : '') : 'Not rated') + '</p>' +
      '<div class="qstars" role="group" aria-label="Rating">' + [1, 2, 3, 4, 5].map(function (k) {
        return '<button class="qstar' + (k <= r ? ' is-on' : '') + '" type="button" data-star="' + k + '" aria-pressed="' + (k === r) + '"' +
          (can ? '' : ' disabled') + ' aria-label="' + k + (k === 1 ? ' star' : ' stars') + '">' + STAR + '</button>';
      }).join('') + '</div>' +
      (t.rating_note ? '<p class="qrate-note">' + esc(t.rating_note) + '</p>' : '');
    Array.prototype.forEach.call(b.rate.querySelectorAll('[data-star]'), function (btn) {
      btn.addEventListener('click', function () {
        var k = Number(btn.getAttribute('data-star'));
        call('ops_rate_task', { p_task: t.id, p_rating: k, p_note: null }, b.msg, function () {
          readTask(t.id, function () { msg(b.msg, 'Rated ' + k + ' of 5.', 'ok'); });
        });
      });
    });
  }

  // ---- A step that needs something said ------------------------------------
  /* The moves the database will not make without a word or a date: a
     revision says what has to change, taking a post down says why, a
     schedule needs its date and going live is confirmed with the day it
     happened. Every other move is made on the press. */
  function needsSay(t, key) {
    var s = state.stages[t.workflow_id + '|' + key];
    if (!s) return false;
    if (s.stage_group === 'revision' && key !== 'changes_requested') return true;
    if (key === 'taken_down' || key === 'live') return true;
    if (key === 'scheduled' && !t.publish_at) return true;
    return false;
  }
  /* The moves that hand the work to somebody else carry the action colour;
     the ones that record the team's own progress are the ink primary. */
  /* A step that gives the work to a colleague: the internal review and the
     client review (QR, 2026-12-09). The performance review names its
     person; every other step stays with whoever has it. */
  function groupOf(t, key) {
    var s = state.stages[t.workflow_id + '|' + key];
    return s ? s.stage_group : '';
  }
  function handsToColleague(key, t) {
    var s = state.stages[t.workflow_id + '|' + key];
    return Boolean(s && (s.stage_group === 'internal_review' || s.stage_group === 'client_review'));
  }
  /* Who the work is in charge of: the month's manager where the task's month
     is open here, else the task's manager, else whoever made it. */
  function inCharge(t) {
    var e = state.eng && t.engagement_id && state.eng.id === t.engagement_id ? state.eng : null;
    return (e && e.manager_id) || t.manager_id || t.created_by || '';
  }
  /* Assign to's first choice (QR, 2026-12-09): a hand-off opens on the
     person in charge, else the creator where that is the holder, never
     blank; any other step keeps it. Always changeable. */
  /* The first of the choices the picker offers: the person in charge may
     take no tasks, so the creator, then keeping it, stand behind them. */
  function firstOffered(sel, ids) {
    for (var i = 0; i < ids.length; i++) {
      if (ids[i] && sel.querySelector('option[value="' + ids[i] + '"]')) return ids[i];
    }
    return '';
  }
  function handOffTo(key, t, cur) {
    if (!handsToColleague(key, t)) return cur ? '__keep' : '';
    var who = [inCharge(t), t.created_by].filter(function (x) { return x && x !== cur; })[0];
    return who || (cur ? '__keep' : '');
  }
  function handsOff(key, t) {
    var s = state.stages[t.workflow_id + '|' + key];
    var g = s && s.stage_group;
    return g === 'internal_review' || g === 'client_review' || g === 'performance';
  }
  var stepCtx = null;
  function openStep(t, key, o) {
    o = o || {};
    var s = state.stages[t.workflow_id + '|' + key];
    var g = s && s.stage_group;
    stepCtx = { t: t, key: key, o: o };
    var verb = verbFor(key, t);
    $('stepTitle').textContent = verb;
    $('stepWhat').textContent = stageLabel(t) + ' to ' + labelOfStage(t, key) + '.';
    var live = key === 'live', sched = key === 'scheduled';
    $('stepDateRow').hidden = !(live || sched);
    /* The day the move happened, but where the step asks its own date. */
    if ($('stepOnRow')) {
      $('stepOnRow').hidden = live || sched || !backDays(); dayBox($('stepOn'));
      if (o.on && o.on >= $('stepOn').min) $('stepOn').value = o.on;
    }
    $('stepDateLabel').textContent = live ? 'Date it went live' : 'Post date';
    $('stepDate').value = live ? dateValue(new Date()) : dateValue(t.publish_at);
    if (live) $('stepDate').setAttribute('max', dateValue(new Date())); else $('stepDate').removeAttribute('max');
    $('stepWhy').value = '';
    $('stepLink').value = '';
    $('stepLinkRow').hidden = !live;
    stepDateChanged();
    var toClient = key === 'client_review' && o.note != null;
    var needNote = (g === 'revision' && key !== 'changes_requested') || key === 'taken_down' || toClient;
    $('stepNoteLabel').textContent = g === 'revision' ? 'Changes' : key === 'taken_down' ? 'Reason' : 'Note';
    $('stepNote').placeholder = needNote ? 'Required' : 'Optional';
    $('stepNote').value = '';
    /* A draft sent with no link: WhatsApp is the choice already made; Others
       asks how (the user, 2026-10-11: "no need type … every single time"). */
    $('stepViaRow').hidden = !toClient;
    setVia(toClient ? 'whatsapp' : 'other');
    var perf = key === 'performance_review';
    var cur = state.ownerIds[t.id] || ownerId(t);
    /* One picker, never a switch beside it (the user, 2026-10-11): the one
       who has it now is the first choice, Me where that is the reader. */
    var keepIt = !perf && cur ? '<option value="__keep">' + esc(cur === myId() ? 'Me (' + (ownerName(t) || 'you') + ')' : 'Keep with ' + (ownerName(t) || 'the person assigned')) + '</option>' : '';
    $('stepHandLabel').textContent = perf ? 'Reviewer' : 'Assign to';
    $('stepHandTo').innerHTML = keepIt + '<option value="">Choose a person</option>' + pickable().filter(function (m) {
      return perf || m.id !== cur;
    }).map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(person(m)) + (m.id === t.created_by ? ' (creator)' : '') + '</option>';
    }).join('');
    /* The same default as the task's own step: a review goes to whoever
       created the task, where that is somebody else. */
    var def = o.assignee || (perf ? t.created_by : handOffTo(key, t, cur)) || '';
    $('stepHandTo').value = firstOffered($('stepHandTo'), [def, perf || o.assignee ? '' : t.created_by, perf || o.assignee ? '' : '__keep']);
    $('stepHand').hidden = !may('ops', 'work');
    var go = $('stepGo');
    /* The head names where it goes; the foot's act is the verb alone, so it
       keeps one line in a phone's half (the user, 2026-10-11). */
    go.textContent = 'Move';
    go.className = 'btn ' + (handsOff(key, t) ? 'btn-go' : 'btn-primary');
    go.disabled = false;
    msg('stepMsg', '');
    sheet('stepSheet', true);
  }
  /* Going live on a day other than the one it was scheduled for is allowed,
     and asks why, because a report that cannot see why a date moved cannot
     see replanning. */
  function setVia(v) {
    var sel = $('stepVia');
    if (sel.value !== v) { sel.value = v; if (window.ADspaceForm && ADspaceForm.paint) ADspaceForm.paint(sel); }
    $('stepNoteRow').hidden = !$('stepViaRow').hidden && v === 'whatsapp';
  }
  function stepDateChanged() {
    var c = stepCtx;
    var show = Boolean(c && c.key === 'live' && c.t.publish_at && $('stepDate').value &&
      $('stepDate').value !== dateValue(c.t.publish_at));
    $('stepWhyRow').hidden = !show;
    if (show) $('stepWhyLabel').textContent = 'Reason';
  }
  function doStep() {
    var c = stepCtx;
    if (!c) return;
    var t = c.t, key = c.key;
    var s = state.stages[t.workflow_id + '|' + key];
    var g = s && s.stage_group;
    var toClient = key === 'client_review' && c.o.note != null;
    var note = toClient && $('stepVia').value === 'whatsapp' ? WA_NOTE : String($('stepNote').value || '').trim();
    var needNote = (g === 'revision' && key !== 'changes_requested') || key === 'taken_down' || toClient;
    if (needNote && !note) {
      msg('stepMsg', g === 'revision' ? 'Enter the changes.' : toClient ? 'Enter a note.' : 'Enter a reason.', 'err');
      $('stepNote').focus();
      return;
    }
    var who = null;
    if ($('stepHandTo').value !== '__keep') {
      who = $('stepHandTo').value || null;
      if (!who && key !== 'performance_review') { msg('stepMsg', 'Choose who it goes to.', 'err'); $('stepHandTo').focus(); return; }
    }
    var btn = $('stepGo');
    btn.disabled = true;
    var fail = function (text) { btn.disabled = false; msg('stepMsg', text, 'err'); };
    var ok = function (d) { btn.disabled = false; sheet('stepSheet', false); stepDone(c, d, who); };
    var rpc = function (fn, args, then) {
      db.rpc(fn, args).then(function (r) {
        var d = r.data;
        if (r.error) { fail(r.error.message); return; }
        if (d && d.error) { fail(said(d.error, t)); return; }
        then(d);
      }).catch(function (e) { fail((e && e.message) || String(e)); });
    };
    if (key === 'scheduled') {
      var day = $('stepDate').value;
      if (!day) { fail('Set the post date.'); $('stepDate').focus(); return; }
      rpc('ops_set_publish_date', { p_task: t.id, p_at: day + 'T00:00:00Z', p_version: t.version }, function (d) {
        rpc('ops_transition_task', {
          p_task: t.id, p_next: key, p_version: d && d.version != null ? d.version : null,
          p_note: note || null, p_assignee: who
        }, ok);
      });
      return;
    }
    if (key === 'live') {
      var liveDay = $('stepDate').value;
      if (!liveDay) { fail('Confirm the date it went live.'); $('stepDate').focus(); return; }
      var why = String($('stepWhy').value || '').trim();
      if (t.publish_at && liveDay !== dateValue(t.publish_at) && !why) { fail(said('live-reason-required')); $('stepWhy').focus(); return; }
      var url = String($('stepLink').value || '').trim();
      if (url && !/^https?:\/\//i.test(url)) { fail('Enter a link starting with https://.'); $('stepLink').focus(); return; }
      var goLive = function (ver) {
        rpc('ops_mark_live', {
          p_task: t.id, p_live_at: liveDay + 'T00:00:00Z', p_reason: why || null,
          p_version: ver, p_assignee: who, p_note: note || null
        }, ok);
      };
      if (url) {
        rpc('ops_add_link', { p_task: t.id, p_kind: 'final', p_label: 'Live post', p_url: url, p_version: t.version }, function (d) {
          goLive(d && d.task && d.task.version != null ? d.task.version : null);
        });
      } else goLive(t.version);
      return;
    }
    var stepArgs = { p_task: t.id, p_next: key, p_version: t.version, p_note: note || null, p_assignee: who };
    rpc(moveFn('ops_transition_task', stepArgs, movedOn($('stepOn'))), stepArgs, ok);
  }
  function stepDone(c, d, who) {
    var t = c.t;
    if (who) { state.owners[t.id] = nameOf(who); state.ownerIds[t.id] = who; }
    if (state.task && state.task.id === t.id) {
      if (d && d.id) applyTask(d);
      if (state.drawer) state.drawerDirty = true;
      readTask(t.id, function () { msg('dwMsg', 'Moved to ' + labelOfStage(t, c.key) + '.', 'ok'); });
      return;
    }
    state.moved = { id: t.id, word: labelOfStage(t, c.key) };
    if (c.o.after) c.o.after(); else refreshOne(t.id);
  }

  // ---- Add task ------------------------------------------------------------
  /* WHAT, WHO AND WHEN, and it is made. Enter makes it and leaves the title
     field ready for the next, so a list of the week's tasks is typed in one
     go; the client and the month are named once, in More options, and the
     task takes them from there. */
  var qkKey = '', qkMade = 0, qkThen = null;
  function linkOptions(sel, chosen) {
    var engs = (state.engList || []).slice().sort(function (a, b) {
      return byClient(a.clients || {}, b.clients || {}) ||
        String((a.clients && a.clients.name) || '').localeCompare(String((b.clients && b.clients.name) || '')) ||
        String(b.period).localeCompare(String(a.period));
    });
    var clients = state.clients.filter(function (c) { return c.stage === 'active' || c.stage === 'paused'; }).sort(byClient);
    sel.innerHTML = '<option value="">Choose a client</option>' +
      '<option value="i:"' + (chosen === 'i:' ? ' selected' : '') + '>Internal (no client)</option>' +
      (engs.length ? '<optgroup label="Engagements">' + engs.map(function (e) {
        var v = 'e:' + e.id;
        return '<option value="' + v + '"' + (v === chosen ? ' selected' : '') + '>' +
          esc((e.clients ? clientName(e.clients) : 'Client') + ' · ' + monthWord(e.period)) + '</option>';
      }).join('') + '</optgroup>' : '') +
      (clients.length ? '<optgroup label="Clients">' + clients.map(function (c) {
        var v = 'c:' + c.id;
        return '<option value="' + v + '"' + (v === chosen ? ' selected' : '') + '>' + esc(clientName(c)) + '</option>';
      }).join('') + '</optgroup>' : '');
  }
  /* The engagements a task is most often made for: this month's, last
     month's and next month's. Read once and kept. */
  function loadEngs(then) {
    if (state.engList) { then(); return; }
    var ks = [-1, 0, 1].map(function (k) { return CK.addMonths(CK.today(), k); });
    db.from('ops_engagements').select('id, client_id, period, status, clients(name, slug, client_code)').in('period', ks)
      .then(function (r) { state.engList = (!r.error && r.data) || []; then(); }, function () { state.engList = []; then(); });
  }
  function openQuick(pre, from) {
    if (!may('ops', 'work')) return;
    /* Opened from another section before My Work was read this visit (a
       report's Next batch): the colleagues and clients are read first. */
    if (!state.catAt) { loadCatalogue(function () { state.catAt = Date.now(); openQuick(pre, from); }); return; }
    loadEngs(function () {
      var me = bridge.me && bridge.me();
      $('qkOwner').innerHTML = pickable().map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (me && me.id === m.id ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
      }).join('');
      $('qkDue').value = dateValue(new Date());
      linkOptions($('qkLink'), pre && pre.link || '');
      /* A client the list does not hold yet (My Work not read this visit)
         is offered by the name the opener gave (Next batch, 2026-11-13). */
      if (pre && pre.link && pre.linkName && $('qkLink').value !== pre.link) {
        var po = document.createElement('option');
        po.value = pre.link; po.textContent = pre.linkName;
        $('qkLink').appendChild(po); $('qkLink').value = pre.link;
      }
      $('qkTitle').value = (pre && pre.title) || ''; $('qkDesc').value = (pre && pre.desc) || ''; $('qkCheck').value = ''; $('qkPri').value = '3';
      $('qkMore').open = !!(pre && pre.desc);
      qkMade = 0; qkKey = ''; qkThen = (pre && pre.then) || null;
      msg('qkMsg', '');
      /* Switched to from the content form, which stayed on the screen while
         the months were read: the two change places in one frame, so there
         is never a moment with no sheet and the page showing through. */
      remindNote($('qkOwner').closest('.row'));
      if (from) { sheet(from, false); from = null; sheet('quickSheet', true, true); }
      else sheet('quickSheet', true);
      /* A desk types straight in; under a finger the card takes focus, as
         every sheet does, so the keyboard does not rise over it (2026-11-03). */
      if (!matchMedia('(pointer: coarse)').matches) $('qkTitle').focus();
    });
  }
  function quickAdd() {
    var title = String($('qkTitle').value || '').trim();
    if (!title) { msg('qkMsg', 'Enter the task.', 'err'); $('qkTitle').focus(); return; }
    if (!$('qkDue').value) { msg('qkMsg', 'Choose a due date.', 'err'); $('qkDue').focus(); return; }
    if (!$('qkLink').value) { msg('qkMsg', 'Choose a client, or Internal.', 'err'); $('qkLink').focus(); return; }
    if (!$('qkOwner').value) { msg('qkMsg', 'Choose who it is assigned to.', 'err'); $('qkOwner').focus(); return; }
    var link = $('qkLink').value === 'i:' ? '' : $('qkLink').value;
    var payload = {
      title: title, workflow_key: 'task',
      scope: link ? 'client' : 'internal',
      client_id: link.indexOf('c:') === 0 ? link.slice(2) : null,
      engagement_id: link.indexOf('e:') === 0 ? link.slice(2) : null,
      task_type: link.indexOf('e:') === 0 ? 'engagement' : 'adhoc',
      owner_id: $('qkOwner').value || null,
      final_due_at: $('qkDue').value + 'T00:00:00Z',
      description: String($('qkDesc').value || '').trim() || null,
      priority_level: Number($('qkPri').value) || 3,
      checklist: String($('qkCheck').value || '').split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean)
    };
    if (!qkKey) qkKey = 'qk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var btn = $('qkGo');
    btn.disabled = true;
    /* Add task is one act, like every other form: it saves, the sheet shuts,
       the list behind is read again and the new row says Added. It used to
       stay open, empty, for the next task and refresh the list only through
       Done, so the list read as if nothing had been made (the user,
       2026-09-26). */
    call('ops_create_task', { p_payload: payload, p_idem: qkKey }, 'qkMsg', function (t) {
      btn.disabled = false;
      qkKey = '';
      qkMade = 0;
      sheet('quickSheet', false);
      state.rowSaid = { id: t.id, word: 'Added.' };
      refreshOne(t.id);
      if (qkThen) { var th = qkThen; qkThen = null; th(t); }
    }, function () { btn.disabled = false; });
  }
  function closeQuick() {
    qkThen = null;
    sheet('quickSheet', false);
    if (qkMade) load();
    qkMade = 0;
  }

  // ---- Templates -------------------------------------------------------------
  /* A template is a family: one checklist, and the formats it serves, each
     with the hours that variant takes. Picking a format for a piece in New
     task, or a repeat, fills the task from its family in the database
     (`ops_create_task`), so this sheet only edits the families
     (the user, 2026-09-28). */
  var tplRows = [], tplVars = [], tplWfs = [];
  /* The rate card's formats, from the one list the New task sheet carries. */
  function fmtList() {
    return Array.prototype.filter.call(($('ntFormat') || { options: [] }).options, function (o) { return o.value; })
      .map(function (o) { return { key: o.value, word: o.text }; });
  }
  function hoursWord(min) {
    if (min == null) return '';
    var h = Math.round(Number(min) / 60 * 10) / 10;
    return h + 'h';
  }
  function openTpl() {
    if (!may('ops.workflows', 'work')) return;
    Promise.all([
      db.from('ops_task_templates').select('*').order('name'),
      db.from('ops_template_variants').select('template_id, format, estimate_minutes'),
      db.from('ops_workflows').select('id, key')
    ]).then(function (r) {
      var bad = r[0].error || r[1].error || r[2].error;
      tplRows = (!r[0].error && r[0].data) || [];
      tplVars = (!r[1].error && r[1].data) || [];
      /* Read here, not from My Work's catalogue: Settings opens the
         templates before My Work has been visited (review 2026-10-29, 2). */
      tplWfs = (!r[2].error && r[2].data) || [];
      paintTplList();
      msg('tplMsg', bad ? bad.message : '', bad ? 'err' : '');
      sheet('tplSheet', true);
    });
  }
  var TPL_DOTS = window.ADspaceIcons.glyph('more');
  function varsOf(id) { return tplVars.filter(function (v) { return v.template_id === id; }); }
  function paintTplList() {
    var words = {};
    fmtList().forEach(function (f) { words[f.key] = f.word; });
    $('tplList').innerHTML = tplRows.length ? tplRows.map(function (x) {
      var vs = varsOf(x.id).slice().sort(function (p, q) {
        return fmtList().map(function (f) { return f.key; }).indexOf(p.format) - fmtList().map(function (f) { return f.key; }).indexOf(q.format);
      });
      var items = (x.checklist || []).length;
      var bits = [
        vs.map(function (v) { return (words[v.format] || v.format) + (v.estimate_minutes ? ' ' + hoursWord(v.estimate_minutes) : ''); }).join(' · '),
        items ? items + (items === 1 ? ' item' : ' items') : '',
        x.active ? '' : 'Inactive'
      ].filter(Boolean).join(' · ');
      return '<div class="tplrow row-go">' +
        '<span class="tplrow-name"><b>' + esc(x.name) + '</b>' + (bits ? '<small>' + esc(bits) + '</small>' : '') + '</span>' +
        /* Edit and Delete in one ⋯ (2026-11-23, the user: "things have to
           be able to create, manage or modify and delete"). */
        '<span class="team-act"><button class="kmenu-btn" data-tmenu type="button" aria-label="More actions for ' + esc(x.name) + '" aria-expanded="false">' + TPL_DOTS + '</button>' +
          '<div class="kmenu" hidden>' + window.ADspaceMenu.items([[], [{ a: 'edit', label: 'Edit' }], [], [], [], [{ a: 'delete', label: 'Delete', need: 'ops.workflows:manage' }]], 'data-t') + '</div></span>' +
        '</div>';
    }).join('') : '<p class="ovnote mute">No templates.</p>';
    Array.prototype.forEach.call($('tplList').querySelectorAll('.tplrow'), function (rowEl, i) {
      var x = tplRows[i], mb = rowEl.querySelector('[data-tmenu]'), m = mb && mb.parentNode.querySelector('.kmenu');
      if (!mb) return;
      mb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = m.hidden;
        m.hidden = !open; mb.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) { window.ADspaceMenu.tidy && window.ADspaceMenu.tidy(m); window.ADspaceMenu.place(mb, m); }
      });
      var shut = function () { m.hidden = true; mb.setAttribute('aria-expanded', 'false'); };
      m.querySelector('[data-t="edit"]').addEventListener('click', function () { shut(); openTplEdit(x); });
      m.querySelector('[data-t="delete"]').addEventListener('click', function () { shut(); deleteTpl(x, mb); });
      /* The row opens its template, as Edit does (QR, 2026-12-06). */
      rowEl.addEventListener('click', function (e) { if (!e.target.closest('.team-act')) { shut(); openTplEdit(x); } });
    });
  }
  /* A template nothing was made from is deleted; one a task or a repeat
     rule names is refused, and set inactive instead. */
  function deleteTpl(x, opener) {
    ADspaceConfirm.ask({
      title: 'Delete ' + x.name + '?', body: x.name + ' will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true, opener: opener
    }, function () {
      return db.rpc('ops_template_delete', { p_id: x.id }).then(function (r) {
        var d = r.data || {};
        if (r.error) return dbWord(r.error.message);
        if (d.error === 'in-use') {
          return window.ADspaceWords.line.inUse(x.name, [[d.tasks, 'task', 'tasks'], [d.rules, 'repeat rule', 'repeat rules']]);
        }
        if (d.error) return said(d.error, null, d);
        tplRows = tplRows.filter(function (y) { return y.id !== x.id; });
        tplVars = tplVars.filter(function (v) { return v.template_id !== x.id; });
        state.catAt = 0;
        paintTplList();
        msg('tplMsg', 'Deleted.', 'ok');
        return '';
      });
    });
  }
  /* Every format with a tick and its hours; one held by another family says
     which, and cannot be ticked here. */
  function paintTplFmts(row) {
    var mine = {}, held = {};
    tplVars.forEach(function (v) {
      if (row && v.template_id === row.id) mine[v.format] = v;
      else {
        var fam = tplRows.filter(function (t) { return t.id === v.template_id; })[0];
        held[v.format] = fam ? fam.name : 'another template';
      }
    });
    $('teFmts').innerHTML = fmtList().map(function (f) {
      var v = mine[f.key], other = held[f.key];
      var id = 'teF_' + f.key;
      return '<div class="tefmt' + (other ? ' is-held' : '') + '">' +
        '<label class="tickline" for="' + id + '"><input type="checkbox" id="' + id + '" data-fmt="' + esc(f.key) + '"' +
          (v ? ' checked' : '') + (other ? ' disabled' : '') + '> <span>' + esc(f.word) +
          (other ? '<small>In ' + esc(other) + '</small>' : '') + '</span></label>' +
        '<input class="input input-sm tefmt-hours" type="number" min="0.5" max="100" step="0.5" inputmode="decimal" data-hours="' + esc(f.key) + '"' +
          ' aria-label="' + esc(f.word) + ', hours" placeholder="Hours"' +
          (v && v.estimate_minutes ? ' value="' + (Math.round(v.estimate_minutes / 60 * 10) / 10) + '"' : '') +
          (v ? '' : ' disabled') + '>' +
        '</div>';
    }).join('');
    Array.prototype.forEach.call($('teFmts').querySelectorAll('[data-fmt]'), function (c) {
      c.addEventListener('change', function () {
        var h = $('teFmts').querySelector('[data-hours="' + c.getAttribute('data-fmt') + '"]');
        h.disabled = !c.checked;
        if (c.checked && !h.value) h.focus();
      });
    });
  }
  function tplFmtsPicked() {
    return Array.prototype.filter.call($('teFmts').querySelectorAll('[data-fmt]'), function (c) { return c.checked && !c.disabled; })
      .map(function (c) {
        var k = c.getAttribute('data-fmt');
        var h = Number(($('teFmts').querySelector('[data-hours="' + k + '"]') || {}).value);
        return { format: k, estimate_minutes: h > 0 ? Math.round(h * 60) : null };
      });
  }
  var tplEditing = null;
  function openTplEdit(row) {
    tplEditing = row || null;
    var x = row || {};
    $('teHead').textContent = row ? 'Edit template' : 'Add template';
    $('teName').value = x.name || '';
    $('teCheck').value = (x.checklist || []).join('\n');
    $('teActive').setAttribute('aria-checked', row && !x.active ? 'false' : 'true');
    paintTplFmts(row);
    msg('teMsg', '');
    sheet('tplEditSheet', true);
  }
  function tplSave() {
    var name = String($('teName').value || '').trim();
    if (!name) { msg('teMsg', 'Enter a name.', 'err'); $('teName').focus(); return; }
    var x = tplEditing || {};
    var wf = tplWfs.filter(function (f) { return f.id === x.workflow_id; })[0];
    /* A template keeps its own workflow; only a new one starts on content. */
    if (tplEditing && !wf) { msg('teMsg', 'Could not load the workflows. Close and open Templates again.', 'err'); return; }
    var wfKey = wf ? wf.key : 'content';
    var btn = $('teGo');
    btn.disabled = true;
    call('ops_save_template', {
      p_id: tplEditing ? tplEditing.id : null,
      p_payload: {
        name: name,
        /* What the sheet no longer asks is sent as it stands, so a save
           never clears it: a task made from a format takes its template's
           checklist and hours alone (2026-10-12). A new template starts on
           the content workflow with none of them. */
        default_title: x.default_title || null,
        default_owner_id: x.default_owner_id || null,
        due_offset_days: x.due_offset_days == null ? null : x.due_offset_days,
        default_estimate_minutes: x.default_estimate_minutes == null ? null : x.default_estimate_minutes,
        workflow_key: wfKey,
        checklist: String($('teCheck').value || '').split(/\n/).map(function (s) { return s.trim(); }).filter(Boolean),
        active: $('teActive').getAttribute('aria-checked') === 'true',
        variants: tplFmtsPicked()
      }
    }, 'teMsg', function (row) {
      btn.disabled = false;
      sheet('tplEditSheet', false);
      tplVars = tplVars.filter(function (v) { return v.template_id !== row.id; })
        .concat((row.variants || []).map(function (v) { return { template_id: row.id, format: v.format, estimate_minutes: v.estimate_minutes }; }));
      delete row.variants;
      tplRows = tplRows.filter(function (x) { return x.id !== row.id; }).concat([row])
        .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
      state.catAt = 0;
      paintTplList();
      sheet('tplSheet', true);
      msg('tplMsg', 'Template saved.', 'ok');
    }, function () { btn.disabled = false; });
  }


  // ---- One task ------------------------------------------------------------
  function showList() {
    closeDrawer(true);
    state.task = null;
    if (bridge.setUrl) bridge.setUrl();
    load();
  }

  /* A task is one card beside the list (the user, 2026-10-09: "not much
     usage of the full record"): an older link to a task, a new task and a
     copy all open it there. */
  function openTask(id) {
    openDrawer(id, { from: 'work' });
  }

  /* One read of the task and everything hanging off it. The row itself comes
     back from `ops_task_json` after every write, so the panes are repainted
     from the answer the write gave rather than from a second request that can
     disagree with it. */
  function readTask(id, after) {
    Promise.all([
      db.from('ops_tasks').select('*, clients(name, slug)').eq('id', id).maybeSingle(),
      db.from('ops_task_checklist_items').select('*').eq('task_id', id).order('position'),
      db.from('ops_task_links').select('*').eq('task_id', id).order('created_at'),
      /* The whole history, a thousand a page: a cap of 250 cut the first
         stages from a long task's stage timeline (review 2026-11-24). */
      readPages(function () { return db.from('ops_task_events').select('*').eq('task_id', id).order('created_at', { ascending: false }).order('id'); }),
      db.from('ops_task_assignees')
        .select('*, team_members!ops_task_assignees_team_member_id_fkey(name)')
        .eq('task_id', id).is('ended_at', null),
      db.from('ops_video_details').select('*').eq('task_id', id),
      /* The extension nobody has answered yet. Read with the task, because
         it is part of where the task stands and a second round trip would
         paint the rail twice. A refused read leaves no block rather than
         failing the record: the dates themselves are still true. */
      db.from('ops_due_requests').select('*').eq('task_id', id).eq('state', 'asked'),
      /* The live repeat rule set on this task, if any: the rail says so and
         the Repeat sheet opens on it. A refused read leaves no rule. */
      db.from('ops_recurring_rules').select('*').eq('source_task_id', id).eq('active', true)
    ]).then(function (r) {
      /* Who owns it is part of the record, so a refused read of the
         assignments is named rather than drawn as an unowned task. */
      var bad = r[0].error || (r[4] && r[4].error);
      if (bad) {
        msg('dwMsg', bad.message || 'That task could not be loaded.', 'err');
        return;
      }
      /* No row: the task was deleted (here, in another tab, by somebody
         else) or is no longer the colleague's to see. Its sheet or record
         goes and the list says so, never a database message over a task
         that is not there (the user, 2026-10-04). */
      if (!r[0].data) { taskGone(id); return; }
      var t = r[0].data;
      /* The client's name where its row is outside the colleague's reach
         (`nameClients`); the record waits for it, which is one short read. */
      if (t.client_id && !(t.clients && t.clients.name)) {
        return nameClients([t]).then(function () { readDone(r, t, after); });
      }
      readDone(r, t, after);
    }).catch(function (e) {
      msg('dwMsg', (e && e.message) || String(e), 'err');
    });
  }
  function taskGone(id) {
    var from = state.drawer === id ? state.drawerFrom : null;
    if (state.drawer === id) closeDrawer(true);
    if (from === 'client') { readClientWork(); return; }
    load();
    msg('workMsg', 'This task no longer exists.', 'warn');
  }
  function readDone(r, t, after) {
    state.due = (((r[6] && r[6].data) || [])[0]) || null;
    state.rule = (((r[7] && r[7].data) || [])[0]) || null;
    t.assignees = ((r[4] && r[4].data) || []).map(function (a) {
      return { team_member_id: a.team_member_id, responsibility: a.responsibility,
               name: (a.team_members && a.team_members.name) || '' };
    });
    state.task = t;
    state.detail = {
      checklist: (r[1] && r[1].data) || [],
      links: (r[2] && r[2].data) || [],
      events: (r[3] && r[3].data) || [],
      video: (r[5] && r[5].data && r[5].data[0]) || null
    };
    /* The month's engagement, where the task has one: production waits on
       it, so the rail says where it stands. Read after the task, because the
       task is what names it; a refused read leaves no block. */
    var go = function () {
      freshRefs(state.detail.links, function () { paintTask(); if (after) after(); });
    };
    if (!t.engagement_id) { state.eng = null; state.engChecks = []; state.engCounts = null; go(); return; }
    Promise.all([
      db.from('ops_engagements').select('*').eq('id', t.engagement_id),
      db.from('ops_engagement_checks').select('*').eq('engagement_id', t.engagement_id),
      db.rpc('ops_engagement_counts', { p_engagements: [t.engagement_id] })
    ]).then(function (q) {
      state.eng = (q[0] && !q[0].error && q[0].data && q[0].data[0]) || null;
      state.engChecks = (q[1] && !q[1].error && q[1].data) || [];
      state.engCounts = countsOf(q[2]);
      go();
    }, function () { state.eng = null; state.engChecks = []; state.engCounts = null; go(); });
  }

  /* A write answers with the task, so the record repaints from that answer and
     the lists that hang off it are re-read only where the write could have
     changed them. */
  function applyTask(t) {
    if (!t) return;
    if (t.clients === undefined && state.task) t.clients = state.task.clients;
    state.task = t;
  }

  function paintTask() {
    var t = state.task;
    if (!t) return;
    paintRail(t);
    paintDrawer(t);
    if (UI.fit) UI.fit();
  }

  /* The head's stage is the same select as the row's, where the reader may
     move it; a chip where they may not. A refusal or a Why? is drawn inside
     the next step's card, under its button, which is where the move is read. */
  function paintHeadStage(box, t, n, under, drawer) {
    if (!box) return;
    var html = stageCell(t);
    if (html.indexOf('<select') === 0) {
      box.className = 'stagepick';
      box.innerHTML = html;
      wireStage(box.querySelector('select'), t, under || box, function () {
        if (drawer) state.drawerDirty = true;
        var m = state.moved;
        state.moved = null;
        readTask(t.id, function () { if (m) msg(msgHere(), 'Moved to ' + m.word + '.', 'ok'); });
      });
      return;
    }
    box.className = 'chip ' + n.tone;
    box.textContent = n.status;
  }


  // ---- One derived state ---------------------------------------------------
  /* WHERE THE TASK STANDS, SAID ONCE.
     The head's chip, the next-step panel, the stepper and the blockers are all
     drawn from this one object, built on every repaint from the task, its
     owner, its links and the month it belongs to. Nothing here is stored, so
     a revert cannot leave any of it lying.

     Two contradictions it exists to stop. A refusal to move to Ready used to
     say "needs an owner and a final due date" whichever of the two was
     missing, beside an owner the rail was naming. And the task's own stage
     "Content meeting scheduled" is a stage anybody can move to, while the
     meeting itself is the engagement's and is what production actually waits
     on, so the head could say scheduled while the month said not. The
     engagement is the truth, because it is what the database's gate reads. */
  function ownerName(t) {
    return (t.assignees || []).filter(function (a) { return a.responsibility === 'owner'; })
      .map(function (a) { return a.name; })[0] || '';
  }
  function engMeeting(e) {
    if (!e) return null;
    if (e.meeting_na) return 'na';
    if (!e.meeting_at) return 'none';
    return new Date(e.meeting_at).getTime() <= Date.now() ? 'held' : 'set';
  }
  function readyNeeds(t) {
    var out = [];
    if (!ownerId(t)) out.push('owner');
    if (!t.current_final_due_at) out.push('due');
    return out;
  }
  function productionNeeds(t) {
    var e = state.eng, out = [];
    if (!t.engagement_id || !e) return out;
    var ck = checksOf(e, state.engChecks);
    if (ck.length - checksDone(ck)) out.push('planning');
    var mt = engMeeting(e);
    if (mt === 'none') out.push('meeting');
    else if (mt === 'set') out.push('meeting-held');
    return out;
  }
  /* A move is named for where it goes: "Move to Client review". One name
     for every step, on the button, the step sheet and the Why? under the
     select (the user, 2026-09-26). */
  function verbFor(key, t) {
    var s = state.stages[t.workflow_id + '|' + key];
    if (isEveryday(t)) return 'Move to ' + ((PLAIN[plainOfKey(key)] || {}).word || (s && s.label) || sentence(key));
    return 'Move to ' + ((s && (stepWord(s, t.engagement_id) || s.label)) || sentence(key));
  }
  /* The stage the ordinary path goes to next. The workflow says which moves
     exist; this picks the one a person means. From planning that is Ready
     (the content meeting is the month's, not a stage anybody has to walk
     through); from a revision it is back to the review that sent it, never
     the nearest stage ahead; after a performance review it is Completed, and
     taking a post down is always the choice somebody makes and never the
     step a button offers first. */
  function nextOf(t) {
    var here = stageOf(t);
    var nexts = nextsOf(t, here);
    if (!here || !nexts.length) return null;
    var g = here.stage_group;
    if (g === 'intake' && nexts.indexOf('ready') > -1) return 'ready';
    if (t.stage_key === 'revision_internal' && nexts.indexOf('internal_review') > -1) return 'internal_review';
    if (t.stage_key === 'revision_client' && nexts.indexOf('client_review') > -1) return 'client_review';
    if (g === 'revision') {
      var act = nexts.filter(function (k) {
        var s = state.stages[t.workflow_id + '|' + k];
        return s && isWork(s.stage_group);
      })[0];
      if (act) return act;
    }
    if (g === 'performance' && nexts.indexOf('completed') > -1) return 'completed';
    var f = forwardOf(t, nexts);
    var fs = f && state.stages[t.workflow_id + '|' + f];
    return fs && !SIDE[fs.stage_group] ? f : null;
  }
  /* Every stage on the line, in the workflow's order. The lanes beside it
     and the two revision loops are not steps: they are where a task goes off
     the line and comes back. A post taken down is an ending somebody chose,
     and Published is the step Completed replaced, so each is on the line
     only for a task that is standing on it. */
  function lineOf(t) {
    var all = stagesOf(t.workflow_id);
    var hasCompleted = all.some(function (s) { return s.key === 'completed'; });
    return all.filter(function (s) {
      if (SIDE[s.stage_group] || s.stage_group === 'revision') return false;
      if (s.key === t.stage_key) return true;
      if (s.retired) return false;
      if (s.stage_group === 'taken_down') return false;
      if (s.key === 'published' && hasCompleted) return false;
      return true;
    });
  }
  /* Which round of a review or a revision this is, off the task's own
     history: the database writes the round on every move into one. */
  function roundOf(t) {
    var e = (state.detail.events || []).filter(function (x) {
      return x.event_type === 'stage_changed' && x.to_value && x.to_value.stage_key === t.stage_key;
    })[0];
    var r = e && e.detail && Number(e.detail.round);
    if (r) return r;
    return (state.detail.events || []).filter(function (x) {
      return x.event_type === 'stage_changed' && x.to_value && x.to_value.stage_key === t.stage_key;
    }).length || 1;
  }
  /* An action that moves the task: named for the act, toned by whether it
     hands the work to somebody else, and carrying the stage so the card can
     offer the Task Owner change on the same press. */
  function stepAct(t, key, label, tone) {
    return {
      label: label || verbFor(key, t), move: key,
      tone: tone || (handsOff(key, t) ? 'go' : ''),
      run: function (hand) { stepGo(t, key, hand); }
    };
  }
  /* The team sends drafts through each client's WhatsApp group, so a draft
     link is optional: the press that sends it records that it went there. */
  var WA_NOTE = 'Sent to the client on WhatsApp.';
  function linked() { return hasLink('draft') || hasLink('review'); }
  function waAct(t) {
    return {
      label: verbFor('client_review', t), move: 'client_review', tone: 'go',
      run: function (hand) { move('client_review', WA_NOTE, { assignee: hand && hand.who || null }); }
    };
  }
  function stepGo(t, key, hand) {
    var who = hand && hand.who || null;
    if (needsSay(t, key)) { openStep(t, key, { assignee: who }); return; }
    move(key, null, { assignee: who });
  }

  function derive(t) {
    var here = stageOf(t);
    var g = here ? here.stage_group : '';
    var work = may('ops', 'work'), manage = may('ops', 'manage');
    var n = {
      status: stageLabel(t), tone: stageTone(t),
      title: '', line: '', list: [], go: null, alt: null, blocked: false, rate: false
    };
    var mt = engMeeting(state.eng);
    /* The head says what is true of the meeting, not what the stage is
       called, where the two can differ. */
    if (t.stage_key === 'meeting_scheduled' && state.eng) {
      if (mt === 'none') { n.status = 'Meeting not scheduled'; n.tone = 'is-warn'; }
      else if (mt === 'na') n.status = 'No meeting this month';
      else if (mt === 'held') n.status = 'Meeting completed';
      else n.status = 'Meeting ' + shortDate(state.eng.meeting_at);
    }

    if (isEveryday(t)) return deriveEveryday(t, n, work);
    if (t.cancelled_at) {
      n.title = 'Cancelled';
      n.line = 'Cancelled on ' + niceDate(t.cancelled_at) + '.';
      var why0 = lastNote('stage_changed', 'cancelled');
      if (why0) n.line += ' ' + why0;
      if (work && reopenTo(t)) n.alt = { label: 'Reopen', run: function () { askReopenTo(t); } };
      return n;
    }
    if (t.completed_at) {
      var down = g === 'taken_down';
      n.title = down ? 'Taken down' : 'Complete';
      n.line = (down ? 'Taken down on ' : 'Completed on ') + niceDate(t.completed_at) + '.';
      if (down) {
        var why = lastNote('stage_changed', t.stage_key);
        if (why) n.line += ' ' + why;
      }
      n.rate = true;
      return n;
    }
    var owner = ownerId(t);
    var assign = { label: 'Assign', run: function () { editOwner(); } };
    var setDue = { label: 'Set due date', run: function () { editDate('final'); } };

    if (t.stage_key === 'blocked') {
      n.title = 'Blocked';
      n.line = 'Waiting on ' + (reasonWord(t.blocked_category) || 'a blocking issue') +
        (t.blocked_note ? ': ' + t.blocked_note : '') + '.';
      var back = resumeTo(t);
      if (work && back) n.go = { label: verbFor(back, t), run: function () { move(back); } };
      return n;
    }
    if (g === 'waiting') {
      n.title = 'On hold';
      var res = resumeTo(t);
      if (work && res) n.go = { label: 'Resume', run: function () { move(res); } };
      return n;
    }

    var target = nextOf(t);
    /* Not ready for production: an owner and a final due date, which is the
       gate the database holds on Ready, and nothing else. */
    if (g === 'intake' || g === 'ready' || target === 'ready') {
      var need = readyNeeds(t);
      if (need.length) {
        n.blocked = true;
        /* The step names what is missing; the stage stays the head's word
           (2026-11-26: Ready to start over Not ready to start). */
        n.title = need.length > 1 ? 'Unassigned, no due date' : need[0] === 'owner' ? 'Unassigned' : 'No due date';
        var words = { owner: 'Assign someone', due: 'Set a due date' };
        n.list = need.length > 1 ? need.map(function (k) { return words[k]; }) : [];
        n.line = need.length > 1 ? 'Both are required before work can begin.'
          : (need[0] === 'owner' ? 'Assign someone to continue.' : 'Set a due date to continue.');
        if (need[0] === 'owner') {
          if (manage) n.go = assign;
          else { n.line = 'Ask a manager to assign someone.'; if (need.length > 1 && work) n.go = setDue; }
        } else if (work) n.go = setDue;
        return n;
      }
    }
    if (!owner && work) {
      n.title = 'Unassigned';
      n.line = manage ? 'Assign someone to continue.' : 'Ask a manager to assign someone.';
      if (manage) n.go = assign;
      return n;
    }

    /* The step itself. */
    if (g === 'intake' && target === 'ready') {
      n.title = 'Mark ready to start';
      n.line = 'Assigned, with a due date.';
      if (work) n.go = stepAct(t, 'ready');
      if (state.eng && mt === 'none' && work) {
        n.alt = { label: 'Schedule meeting', run: function () { openMeetFor(); } };
      }
      return n;
    }
    var tstage = target && state.stages[t.workflow_id + '|' + target];
    var tg = tstage && tstage.stage_group;
    if (isWork(tg) && !isWork(g) && g !== 'revision') {
      var pn = productionNeeds(t);
      if (pn.length) {
        /* The month is run from here: its two ticks and its meeting, so
           nobody leaves the task for the client record to open the work.
           The month is ready once both are done; nobody marks it. */
        var eng = state.eng;
        var ck = checksOf(eng, state.engChecks);
        var open = ck.length - checksDone(ck);
        n.blocked = true;
        n.month = true;
        n.title = 'Waiting for the month';
        n.line = open ? 'Waiting for ' + monthWord(eng.period) + '\u2019s checklists and content meeting.'
          : mt === 'none' ? 'Schedule the content meeting.'
          : mt === 'set' ? 'The work will open once the content meeting on ' + niceDate(eng.meeting_at) + ' is held.'
          : 'The checklists are done and the meeting is held.';
        return n;
      }
      n.title = 'Start the work';
      n.line = 'The task will move to ' + tstage.label + '.';
      if (work) n.go = stepAct(t, target);
      return n;
    }
    var round = (g === 'internal_review' || g === 'client_review' || g === 'revision') ? roundOf(t) : 0;
    var roundWord = round > 1 ? ', round ' + round : '';
    /* In progress, heading for AQC review: the work is sent to whoever
       checks it, with the draft the check needs. */
    if (isWork(g) && target === 'internal_review') {
      /* Named for the stage it goes to, as the button and the strip name it
         (ux-audit WORK-11). */
      var aqc = state.stages[t.workflow_id + '|internal_review'];
      n.title = 'Send to ' + ((aqc && aqc.label) || 'AQC review');
      n.line = 'Send it for review when the draft is ready.';
      if (work) n.go = stepAct(t, 'internal_review');
      return n;
    }
    /* AQC review: pass it to the client, or send it back with what to
       change. The client sees the work only once it has passed. */
    if (g === 'internal_review') {
      n.title = 'AQC review' + roundWord;
      /* The draft goes to the client as the link on the task, or through the
         client's WhatsApp group; the press records which. */
      n.line = linked() || target !== 'client_review'
        ? 'Pass it to the client, or send it back with what to change.'
        : 'Pass it to the client on WhatsApp, or send it back with what to change.';
      if (work && target === 'client_review') n.go = linked() ? stepAct(t, target) : waAct(t);
      else if (work && target) n.go = stepAct(t, target);
      return n;
    }
    if (g === 'revision') {
      var asked = lastNote('stage_changed', t.stage_key);
      if (t.stage_key === 'revision_internal' || t.stage_key === 'revision_client') {
        n.title = stageLabel(t) + roundWord;
        n.line = asked ? 'Requested: ' + asked : 'Make the changes, then send it back.';
        if (work && target === 'client_review' && !linked()) n.go = waAct(t);
        else if (work && target) n.go = stepAct(t, target);
        return n;
      }
      n.title = 'Changes requested';
      n.line = asked ? 'Requested: ' + asked : 'Make the changes, then send it for review again.';
      if (work && target) n.go = stepAct(t, target);
      return n;
    }
    if (tg === 'client_review' || (tstage && tstage.key === 'client_review')) {
      n.title = 'Send to the client';
      n.line = linked() ? 'Send once it passes review.' : 'Send it on WhatsApp, or add the draft link.';
      if (work) n.go = linked() ? stepAct(t, target) : waAct(t);
      return n;
    }
    if (isWork(g)) {
      var toWork = isWork(tg);
      n.title = toWork ? 'Next: ' + labelForKey(target) : 'Finish the draft';
      n.line = toWork ? '' : 'Send the draft for review when it is ready.';
      if (work && target) n.go = stepAct(t, target);
      return n;
    }
    if (g === 'client_review') {
      n.title = 'Client review' + roundWord;
      n.line = 'Record the client\'s decision.';
      if (work && target) n.go = stepAct(t, target);
      return n;
    }
    /* After the client said yes: a date to go out on, then the day it went
       out, then three days on, how it performed. */
    if (g === 'approved' && hasNext(t, 'scheduled')) {
      n.title = 'Approved';
      n.line = t.publish_at ? 'Post date ' + niceDate(t.publish_at) + '.' : 'Set the post date to schedule it.';
      if (work) n.go = stepAct(t, 'scheduled');
      return n;
    }
    if (g === 'scheduled' && clientPosts(t)) {
      var cn = daysAway(t.publish_at);
      n.title = 'Scheduled';
      n.line = t.publish_at
        ? (cn < 0 ? 'The client was due to post it on ' + niceDate(t.publish_at) + '. Complete the task once it is posted.'
          : cn === 0 ? 'The client will post it today.' : 'The client will post it on ' + CK.date(t.publish_at, { named: true }) + '.')
        : 'No post date set.';
      if (work && hasNext(t, 'completed')) n.go = stepAct(t, 'completed');
      return n;
    }
    if (g === 'scheduled') {
      var dn = daysAway(t.publish_at);
      n.title = 'Scheduled';
      n.line = t.publish_at
        ? (dn < 0 ? 'Was due to go live on ' + niceDate(t.publish_at) + '. Confirm the date it went live.'
          : dn === 0 ? 'Will go live today.' : 'Will go live on ' + niceDate(t.publish_at) + '.')
        : 'No post date set.';
      if (work && hasNext(t, 'live')) n.go = stepAct(t, 'live');
      return n;
    }
    if (g === 'live') {
      var rev = t.live_at ? plusDays(t.live_at, REVIEW_AFTER_DAYS) : null;
      var rn = daysAway(rev);
      n.title = 'Live';
      n.line = t.live_at
        ? 'Live since ' + niceDate(t.live_at) + '. ' + (rn !== null && rn > 0
            ? 'Review its performance from ' + niceDate(rev) + '.'
            : 'Its performance is due for review.')
        : 'Live.';
      if (work && hasNext(t, 'performance_review')) n.go = stepAct(t, 'performance_review');
      return n;
    }
    if (g === 'performance') {
      var req = state.detail.checklist.filter(function (c) { return c.required; });
      var open = req.filter(function (c) { return !c.completed_at; }).length;
      n.title = 'Performance review';
      n.line = open ? open + ' of ' + req.length + ' checks remain. Keep it live, or take it down if it is not working.'
        : 'All checks are done. Complete it, or take it down.';
      if (work && !open && hasNext(t, 'completed')) n.go = stepAct(t, 'completed');
      return n;
    }
    if (target === 'published' || tg === 'delivered') {
      var finalKind = target === 'published' ? 'publish' : 'deliver';
      if (target === 'published' && !t.publish_at) {
        n.title = 'Schedule the post';
        n.line = 'Set the agreed post date.';
        if (work) n.go = { label: 'Schedule', run: function () { editDate('publish'); } };
        if (work && hasLink('final')) n.alt = stepAct(t, target);
        return n;
      }
      if (!hasLink('final')) {
        n.blocked = true;
        n.title = finalKind === 'publish' ? 'Not ready to post' : 'Not ready to deliver';
        n.line = 'Add the final link.';
        if (work) n.go = { label: 'Add final link', run: function () { addLinkHere('final'); } };
        return n;
      }
      n.title = finalKind === 'publish' ? 'Post' : 'Deliver';
      n.line = t.publish_at ? 'Scheduled for ' + niceDate(t.publish_at) + '.' : 'Final link attached.';
      if (work) n.go = stepAct(t, target);
      return n;
    }
    if (tg === 'done' && !t.delivered_at && target !== 'completed') {
      n.title = 'Complete the task';
      n.line = 'No delivery is recorded. Enter a reason.';
      if (work) n.go = { label: 'Complete task', run: function () { askComplete(target); } };
      return n;
    }
    if (target) {
      n.title = tstage ? tstage.label : sentence(target);
      n.line = 'The task will move to the next workflow stage.';
      if (work) n.go = stepAct(t, target);
      return n;
    }
    n.title = stageLabel(t);
    n.line = 'This task has no further workflow steps.';
    return n;
  }
  /* An everyday task's next step is one of five words, and the button is the
     act: mark it in progress, finish it, send it for review, pick it up again. */
  function deriveEveryday(t, n, work) {
    var p = plainOf(t);
    n.status = PLAIN[p].word; n.tone = PLAIN[p].tone;
    /* An everyday task changes hands from its Task Owner row, not on a
       step: its steps are one person's day. */
    var go = function (label, key, tone) {
      return { label: label, tone: tone || '', run: function () { move(key); } };
    };
    if (p === 'cancelled') { n.title = 'Cancelled'; n.line = 'Cancelled on ' + niceDate(t.cancelled_at) + '.';
      if (work && reopenTo(t)) n.alt = { label: 'Reopen', run: function () { askReopenTo(t); } }; return n; }
    if (p === 'done') { n.title = 'Done'; n.line = 'Completed on ' + niceDate(t.completed_at) + '.'; n.rate = true;
      if (work) n.alt = { label: 'Reopen', run: function () { move('todo'); } }; return n; }
    if (!ownerId(t)) {
      n.title = 'Unassigned';
      n.line = may('ops', 'manage') ? 'Assign someone to continue.' : 'Ask a manager to assign someone.';
    }
    if (!work) return n;
    if (p === 'todo') { n.title = n.title || 'To do'; n.go = go('Move to In progress', 'doing'); }
    else if (p === 'doing') { n.title = n.title || 'In progress'; n.go = go('Move to Done', 'complete'); }
    else if (p === 'waiting') { n.title = n.title || 'Waiting'; n.go = go('Resume', 'doing'); }
    else if (p === 'review') { n.title = n.title || 'Ready for review'; n.go = go('Move to Done', 'complete'); }
    return n;
  }
  /* The two seeded workflows name their working stages `in_progress`; the
     content workflow names its own `active`. Both are the work in hand. */
  function isWork(g) { return g === 'active' || g === 'in_progress'; }
  function hasNext(t, key) {
    var s = stageOf(t);
    return Boolean(s && nextsOf(t, s).indexOf(key) > -1);
  }
  /* Where a task comes back to from Blocked or On hold: the stage it left, if
     the workflow still allows the move, else the first stage on the line it
     may go to. */
  function resumeTo(t) {
    var s = stageOf(t);
    var back = heldBack(t, s);
    if (back) return back[0] || null;
    var nexts = (s && s.next_stage_keys) || [];
    var from = cameFrom(t);
    if (from && nexts.indexOf(from) > -1) return from;
    return nexts.filter(function (k) {
      var x = state.stages[t.workflow_id + '|' + k];
      return x && !SIDE[x.stage_group];
    })[0] || null;
  }
  function lastNote(type, toKey) {
    var e = (state.detail.events || []).filter(function (x) {
      return x.event_type === type && (!toKey || (x.to_value && x.to_value.stage_key === toKey));
    })[0];
    return (e && e.detail && e.detail.note) || '';
  }
  function monthLink(t) {
    var slug = t.clients && t.clients.slug;
    if (!slug) return null;
    return { label: 'Open the month', href: '/admin/?s=work&view=months&wc=' + encodeURIComponent(slug) };
  }
  /* The link a gate asks for is added where the reader is: in the sheet's
     own form, or the record's. */
  function addLinkHere(kind) {
    if ($('dwMore')) $('dwMore').open = true;
    openCardForm('dwLinkForm');
    var k = $('dwLinkKind'), u = $('dwLinkUrl');
    if (k) k.value = kind;
    if (u) { try { u.scrollIntoView({ block: 'center' }); } catch (e) {} u.focus(); }
  }

  /* One filled action and one outlined beside it. Blue only where the move
     hands the work to somebody else; everything the team records about its
     own progress is the ink primary, as Add and Save are. */
  function actButton(a, primary, b) {
    var el;
    if (a.href) {
      el = document.createElement('a');
      el.href = a.href;
    } else {
      el = document.createElement('button');
      el.type = 'button';
      el.addEventListener('click', function () {
        var hand = handOf(b);
        if (hand.missing) { msg(b ? b.msg : msgHere(), 'Choose who it goes to.', 'err'); if (b && b.to) b.to.focus(); return; }
        a.run(hand);
      });
    }
    el.className = 'btn ' + (primary ? (a.tone === 'go' ? 'btn-go' : 'btn-primary') : '');
    el.textContent = a.label;
    var pre = (b && b.ids) || 'task';
    el.id = pre + (primary ? 'Go' : 'Alt');
    return el;
  }

  function ownerId(t) {
    var a = (t.assignees || []).filter(function (x) { return x.responsibility === 'owner'; })[0];
    return (a && a.team_member_id) || null;
  }
  /* The stage is the Task Owner's to move, and an admin's; everybody else
     reads it. The database refuses the rest (`not-owner`); the page does not
     offer it. */
  /* Who may reassign (the user, 2026-10-05): the person it is assigned to,
     and any group above them (My Work at Manage or an admin). The database
     holds the same rule (`ops_assign_task`, `ops_hand_over_task`). */
  function mayReassign(t) {
    if (!t || !may('ops', 'work')) return false;
    if (may('ops', 'manage')) return true;
    var o = (state.ownerIds && state.ownerIds[t.id]) || ownerId(t);
    return Boolean(o) && o === myId();
  }
  function mayMove(t) {
    if (!t || !may('ops', 'work')) return false;
    if (may('ops.override', 'work')) return true;
    var o = (state.ownerIds && state.ownerIds[t.id]) || ownerId(t);
    return !o || o === myId();
  }
  function hasLink(kind) {
    return state.detail.links.some(function (l) { return l.kind === kind && !l.archived_at; });
  }







  // ---- Stage timeline --------------------------------------------------------
  /* HOW LONG THE WORK SAT IN EACH STAGE, ONE VISIT A LINE (the user,
     2026-11-22, in place of Time records: the timer was never used). Read
     from the task's own events alone, so nothing new is recorded for it:
     every move, skip and change of owner is already an `ops_task_events`
     row the card has read. A visit is the stage, who moved the task there,
     its dates and how long it stayed; a skipped stage reads Skipped with its
     reason and no duration; visits under PASS_MIN minutes in a row fold into
     one quiet line (a colleague catching the card up), and a stage visited
     twice says its total on the last visit. Calendar time, as due dates
     count. Each event the timeline holds leaves Recent activity
     (`TIMELINE_EVENTS`). */
  var PASS_MIN = 5;
  var TIMELINE_EVENTS = {
    task_created: 1, stage_changed: 1, stage_skipped: 1, assignment_changed: 1, handover: 1,
    move_dated: 1, completed: 1, delivered: 1, cancelled: 1, reopened: 1,
    blocked: 1, unblocked: 1, live_confirmed: 1
  };
  var TL_WORD = {
    title: 'Stage timeline', soFar: 'So far', skipped: 'Skipped', total: 'Total',
    passed: 'Moved through in under ' + PASS_MIN + ' minutes',
    createdBy: 'Created by', assignedTo: 'Assigned to', movedBy: 'Moved by',
    round: function (n) { return 'Round ' + n; },
    since: function (w) { return 'Since ' + w; },
    handed: function (w) { return 'Handed on to ' + w; },
    reassigned: function (w) { return 'Reassigned to ' + w; },
    taken: function (w) { return 'Taken by ' + w; },
    live: function (d) { return 'Went live ' + d; },
    blocked: function (r) { return r ? 'Blocked: ' + r : 'Blocked'; },
    unblocked: 'Unblocked',
    reopened: function (w) { return w ? 'Reopened by ' + w : 'Reopened'; },
    recorded: function (d) { return 'Move recorded on ' + d; },
    visits: function (n, w) { return 'In this stage ' + (n === 2 ? 'twice' : n + ' times') + ' \u00b7 ' + w + ' in total'; },
    late: function (n) { return n + (n === 1 ? ' day late' : ' days late'); },
    inTotal: function (w) { return w + ' in total'; }
  };
  function evAt(e) { return new Date(e.created_at).getTime(); }
  function stagePos(t, k) {
    var s = t && state.stages[t.workflow_id + '|' + k];
    return s ? s.position : 999;
  }
  function stageVisits() {
    var t = state.task;
    if (!t) return [];
    var ev = (state.detail.events || []).slice().sort(function (a, b) { return evAt(a) - evAt(b); });
    var made = ev.filter(function (e) { return e.event_type === 'task_created'; })[0];
    var moves = ev.filter(function (e) { return e.event_type === 'stage_changed' && e.to_value && e.to_value.stage_key; });
    var start = made ? evAt(made) : moves.length ? evAt(moves[0]) : null;
    if (start === null) return [];
    var firstKey = (moves[0] && moves[0].from_value && moves[0].from_value.stage_key) || (!moves.length && t.stage_key) || null;
    var visits = [];
    var cur = firstKey ? { key: firstKey, from: start, actor: made, first: true, notes: [] } : null;
    moves.forEach(function (m) {
      var at = evAt(m);
      if (cur) { cur.to = at; visits.push(cur); }
      ev.filter(function (e) { return e.event_type === 'stage_skipped' && evAt(e) === at && e.from_value; })
        .sort(function (a, b) { return stagePos(t, a.from_value.stage_key) - stagePos(t, b.from_value.stage_key); })
        .forEach(function (s) {
          visits.push({ key: s.from_value.stage_key, skip: true, reason: (s.detail && s.detail.reason) || '', from: at, to: at, notes: [] });
        });
      var d = m.detail || {};
      cur = { key: m.to_value.stage_key, from: at, actor: m, round: Number(d.round) || 0, notes: d.note ? [String(d.note)] : [],
              recorded: m.recorded_at && CK.day(m.recorded_at) !== CK.day(m.created_at) ? m.recorded_at : null };
    });
    if (cur) {
      var here = state.stages[t.workflow_id + '|' + cur.key];
      var grp = here && here.stage_group;
      var end = t.completed_at || t.cancelled_at;
      if (grp === 'done' || grp === 'cancelled' || (here && here.is_terminal)) {
        cur.end = true; cur.to = cur.from;
      } else {
        cur.to = end ? new Date(end).getTime() : Date.now();
        cur.running = !end;
      }
      visits.push(cur);
    }
    var real = visits.filter(function (v) { return !v.skip; });
    var holding = function (at) {
      var hit = null;
      real.forEach(function (v) { if (v.from <= at) hit = v; });
      return hit;
    };
    var opening = function (at) {
      return real.filter(function (v) { return v.from === at; })[0] || holding(at);
    };
    /* Who holds the task: the owner named at its making goes on the first
       line; a change made on a move sits under the stage it led into, one
       made between moves under the stage it was made in. */
    ev.forEach(function (e) {
      var at = evAt(e), d = e.detail || {}, to = e.to_value || {}, from = e.from_value || {};
      if (e.event_type === 'assignment_changed') {
        var who = nameOf(to.owner_id);
        if (!who) return;
        if (!from.owner_id && made && Math.abs(at - evAt(made)) <= 5000) {
          if (real[0] && real[0].first) real[0].owner = who;
          return;
        }
        var v = d.handover ? opening(at) : holding(at);
        if (v) v.notes.push(d.taken ? TL_WORD.taken(who) : d.handover ? TL_WORD.handed(who) : TL_WORD.reassigned(who));
      } else if (e.event_type === 'live_confirmed') {
        var lv = holding(at);
        if (lv && to.live_at) lv.notes.push(TL_WORD.live(shortDate(to.live_at)));
      } else if (e.event_type === 'blocked') {
        var bv = holding(at);
        if (bv) bv.notes.push(TL_WORD.blocked(d.category ? reasonWord(d.category) : ''));
      } else if (e.event_type === 'unblocked') {
        var uv = holding(at);
        if (uv) uv.notes.push(TL_WORD.unblocked);
      } else if (e.event_type === 'reopened') {
        var rv = opening(at);
        if (rv) rv.notes.push(TL_WORD.reopened(whoName(e) || ''));
      }
    });
    /* A stage visited more than once says how often and its time in total on
       its last visit; a visit passed through is neither counted nor timed. */
    var mins = function (v) { return Math.max(0, Math.round((v.to - v.from) / 60000)); };
    real.forEach(function (v) {
      v.mins = mins(v);
      v.pass = !v.running && !v.end && v.mins < PASS_MIN;
    });
    var tally = {};
    real.forEach(function (v) {
      if (v.pass || v.end) return;
      var k = tally[v.key] || (tally[v.key] = { n: 0, mins: 0, last: null });
      k.n += 1; k.mins += v.mins; k.last = v;
    });
    Object.keys(tally).forEach(function (k) {
      var x = tally[k];
      if (x.n > 1) { x.last.visits = x.n; x.last.sum = x.mins; }
    });
    /* Visits passed through one after another read as one line. */
    var out = [];
    visits.forEach(function (v) {
      var prev = out[out.length - 1];
      if (v.pass && !v.notes.length && prev && prev.pass && !prev.notes.length) {
        prev.keys.push(v.key); prev.to = v.to;
        return;
      }
      if (v.pass) v.keys = [v.key];
      out.push(v);
    });
    out.total = { from: start, to: (cur && (cur.end ? cur.from : cur.to)) || Date.now(), running: Boolean(cur && cur.running) };
    return out;
  }
  /* A span of time as the card says it: 35 min, 19h 5m, 2d 6h. */
  function spanWord(mins) { return minutesWord(mins); }
  function whenWord(ms) { return shortDate(ms) + ', ' + CK.clock(ms); }
  function visitDates(v) {
    if (CK.day(v.from) === CK.day(v.to)) return whenWord(v.from) + ' to ' + CK.clock(v.to);
    return whenWord(v.from) + ' to ' + whenWord(v.to);
  }
  function paintTimeline(t) {
    var sec = $('dwTimeSec'), box = $('dwTimeList'), sum = $('dwTimeSum');
    if (!sec || !box) return;
    var vs = stageVisits();
    sec.hidden = !vs.length;
    box.innerHTML = '';
    if (!vs.length) return;
    var who = function (e) { return e ? esc(whoName(e) || 'System') : ''; };
    var over = daysAway(t.current_final_due_at);
    var late = isLate(t) && over !== null && over < 0;
    var ol = document.createElement('ol');
    ol.className = 'stl';
    ol.setAttribute('aria-label', TL_WORD.title);
    vs.forEach(function (v) {
      var li = document.createElement('li');
      var dot = v.skip || v.pass ? 'is-hollow' : v.running ? (late ? 'is-late' : 'is-now') : 'is-done';
      li.className = 'stl-row' + (v.skip ? ' is-skip' : '') + (v.pass ? ' is-pass' : '');
      var name = v.pass ? v.keys.map(labelForKey).join(', ') : labelForKey(v.key);
      var round = !v.skip && !v.pass && v.round > 1 ? '<small> \u00b7 ' + esc(TL_WORD.round(v.round)) + '</small>' : '';
      var dur = '';
      if (!v.skip && !v.pass && !v.end) {
        dur = '<span class="stl-dur' + (v.running && late ? ' is-late' : '') + '">' + esc(spanWord(v.mins)) +
          (v.running ? '<small>' + esc(TL_WORD.soFar) + '</small>' : '') + '</span>';
      }
      var line;
      if (v.skip) line = esc(TL_WORD.skipped) + (v.reason ? ' \u00b7 ' + esc(v.reason) : '');
      else if (v.pass) line = esc(TL_WORD.passed) + ' \u00b7 ' + esc(whenWord(v.from));
      else if (v.end) line = esc(whenWord(v.from)) + (v.actor ? ' \u00b7 ' + esc(TL_WORD.movedBy) + ' <b>' + who(v.actor) + '</b>' : '');
      else {
        line = esc(v.running ? TL_WORD.since(whenWord(v.from)) : visitDates(v));
        if (v.first) {
          line += v.actor ? ' \u00b7 ' + esc(TL_WORD.createdBy) + ' <b>' + who(v.actor) + '</b>' : '';
          line += v.owner ? ' \u00b7 ' + esc(TL_WORD.assignedTo) + ' <b>' + esc(v.owner) + '</b>' : '';
        } else if (v.actor) {
          line += ' \u00b7 ' + esc(TL_WORD.movedBy) + ' <b>' + who(v.actor) + '</b>';
        }
        if (v.recorded) line += ' \u00b7 ' + esc(TL_WORD.recorded(shortDate(v.recorded)));
      }
      li.innerHTML = '<span class="stl-dot ' + dot + '" aria-hidden="true"></span>' +
        '<span class="stl-name">' + esc(name) + round + '</span>' + dur +
        '<span class="stl-line">' + line + '</span>' +
        v.notes.map(function (n) { return '<span class="stl-note">' + esc(n) + '</span>'; }).join('') +
        (v.visits ? '<span class="stl-sum">' + esc(TL_WORD.visits(v.visits, spanWord(v.sum))) + '</span>' : '');
      ol.appendChild(li);
    });
    box.appendChild(ol);
    var total = Math.max(0, Math.round((vs.total.to - vs.total.from) / 60000));
    var foot = document.createElement('div');
    foot.className = 'stl-total';
    foot.innerHTML = '<span>' + esc(TL_WORD.total) + '</span><b>' + esc(spanWord(total)) +
      (vs.total.running ? ' <small>' + esc(TL_WORD.soFar) + '</small>' : '') + '</b>';
    box.appendChild(foot);
    /* The head says where the task stands and for how long, late in red. */
    var open = vs.filter(function (v) { return v.running; })[0];
    if (sum) {
      sum.textContent = open
        ? labelForKey(open.key) + ' \u00b7 ' + spanWord(open.mins) + (late ? ' \u00b7 ' + TL_WORD.late(Math.abs(over)) : '')
        : TL_WORD.inTotal(spanWord(total));
      sum.classList.toggle('is-late', Boolean(open && late));
    }
  }


  // ---- Activity ------------------------------------------------------------
  var EVENT_WORD = {
    task_created: 'Created', stage_changed: 'Moved', due_changed: 'Date changed', move_dated: 'Move date changed',
    assignment_changed: 'Reassigned', handover: 'Handed on', offered: 'Offered to the team',
    offer_withdrawn: 'Offer withdrawn', contributor_changed: 'Contributors changed',
    reviewer_changed: 'Reviewer changed', blocked: 'Blocked', unblocked: 'Unblocked',
    revision_requested: 'Revision requested', revision_completed: 'Revision done',
    review_decision: 'Review decided', file_added: 'Link added', file_removed: 'Link removed',
    file_restored: 'Link restored', checklist_changed: 'Checklist changed',
    video_changed: 'Video details changed', delivered: 'Delivered', completed: 'Completed',
    reopened: 'Reopened', cancelled: 'Cancelled', archived: 'Archived', restored: 'Restored',
    /* An extension is asked for, answered, or taken back; the date moving
       is still `due_changed`, so a report reads replanning the same way
       whether or not an approval was needed. */
    due_requested: 'Extension requested', due_approved: 'Extension approved',
    due_declined: 'Extension declined',
    renamed: 'Description changed', code_changed: 'Code changed', stage_skipped: 'Step skipped',
    recurrence_set: 'Repeat set', recurrence_off: 'Repeat stopped',
    publish_changed: 'Post date changed', commented: 'Remark',
    live_confirmed: 'Went live', rated: 'Rated',
    details_changed: 'Details changed', file_changed: 'Link changed', results_set: 'Results recorded',
    delayed: 'Marked delayed', delay_cleared: 'No longer marked delayed',
    report_linked: 'Linked to its Accounts Report post', report_unlinked: 'Unlinked from its Accounts Report post',
    comment_edited: 'Remark edited', comment_removed: 'Remark removed', comment_restored: 'Remark restored'
  };
  /* The reason a date moved is a stored key and the sheet offers a word for
     it; the record printed the key. Named once, with sentence case as the
     fallback so a category added next year is still a word. */
  var REASON_WORD = {
    client_request: 'Client request', scope_change: 'Scope change',
    capacity: 'Internal capacity', pending_assets: 'Pending assets',
    pending_confirmation: 'Pending confirmation', correction: 'Incorrect date listed',
    initial: 'First set', rescheduled: 'Rescheduled'
  };
  function reasonWord(k) {
    if (!k) return '';
    if (REASON_WORD[k]) return REASON_WORD[k];
    var w = String(k).replace(/_/g, ' ');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  function eventDetail(e) {
    var d = e.detail || {}, to = e.to_value || {}, from = e.from_value || {};
    /* An extension asked for, answered or taken back reads like the move it
       is about, so the two sit together in the log rather than in two
       vocabularies. */
    if (e.event_type === 'due_requested' || e.event_type === 'due_approved' ||
        e.event_type === 'due_declined') {
      return (to.kind === 'final' ? 'Due date' : 'Draft due') + ' ' +
        (from.value ? niceDate(from.value) + ' to ' : '') + niceDate(to.value) +
        (d.reason ? ' · ' + reasonWord(d.reason) : '');
    }
    if (e.event_type === 'stage_changed') {
      /* A review and a revision say which round they are, because the second
         time round is the finding. */
      return (from.stage_key ? labelForKey(from.stage_key) + ' to ' : '') + labelForKey(to.stage_key) +
        (Number(d.round) > 1 ? ', round ' + d.round : '') +
        (d.skip_reason ? ' · skipped: ' + d.skip_reason : '') + (d.note ? ' · ' + d.note : '') +
        (e.recorded_at && dateValue(e.recorded_at) !== dateValue(e.created_at) ? ' · recorded ' + niceDate(e.recorded_at) : '');
    }
    if (e.event_type === 'move_dated') {
      return labelForKey(to.stage_key) + ' · ' + niceDate(from.at) + ' to ' + niceDate(to.at);
    }
    if (e.event_type === 'live_confirmed') {
      return niceDate(to.live_at) + (from.scheduled && dateValue(from.scheduled) !== dateValue(to.live_at)
        ? ', scheduled ' + niceDate(from.scheduled) : '') + (d.reason ? ' · ' + d.reason : '');
    }
    if (e.event_type === 'rated') {
      return (from.rating ? from.rating + ' to ' : '') + to.rating + ' of 5' + (d.note ? ' · ' + d.note : '');
    }
    if (e.event_type === 'publish_changed') {
      return (from.value ? niceDate(from.value) + ' to ' : '') + (to.value ? niceDate(to.value) : 'none');
    }
    /* Who skipped what and why is written against every stage passed over. */
    if (e.event_type === 'stage_skipped') {
      return labelForKey(from.stage_key) + (d.reason ? ' · ' + d.reason : '');
    }
    if (e.event_type === 'code_changed') return (from.code || '') + ' to ' + (to.code || '');
    if (e.event_type === 'renamed') {
      return (from.content_desc ? '"' + from.content_desc + '" to ' : '') + '"' + (to.content_desc || '') + '"';
    }
    /* A hand-on is an owner change made on a stage move, and reads as one:
       who to, at which step. */
    if (e.event_type === 'assignment_changed') {
      var who = nameOf(to.owner_id) || 'Nobody';
      var prev = nameOf(from.owner_id);
      if (d.taken) return 'Taken by ' + who + (prev ? ' from ' + prev : '');
      return (d.handover ? (prev ? prev + ' to ' : '') + who + ' at ' + labelForKey(d.stage_key)
                         : (prev ? prev + ' to ' : 'To ') + who) + (d.note ? ' · ' + d.note : '');
    }
    if (e.event_type === 'due_changed') {
      return (to.kind === 'final' ? 'Due date' : 'Draft due') + ' ' +
        (from.value ? niceDate(from.value) + ' to ' : '') + niceDate(to.value) +
        (d.reason ? ' · ' + reasonWord(d.reason) : '');
    }
    if (e.event_type === 'checklist_changed') {
      if (to.renamed) return (from.label ? from.label + ' to ' : '') + to.label;
      if (to.removed) return to.label + ' removed';
      if (to.added) return to.label + ' added';
      return to.label + (to.done ? ' ticked' : ' unticked');
    }
    if (e.event_type === 'details_changed') {
      var bits = [];
      if ('priority_level' in to) bits.push('Priority ' + (PRIORITY_WORD[String(from.priority_level)] || 'Normal') + ' to ' + (PRIORITY_WORD[String(to.priority_level)] || 'Normal'));
      if ('description' in to) bits.push(to.description ? 'Brief changed' : 'Brief removed');
      var fw = function (k) { return k && k !== 'other' ? (DELIVER_WORD[k] || sentence(k)) : 'not set'; };
      if ('deliverable_type' in to) bits.push('Format ' + fw(from.deliverable_type) + ' to ' + fw(to.deliverable_type));
      if ('task_type' in to) bits.push('Type ' + (TASK_TYPE_WORD[from.task_type] || 'not set') + ' to ' + (TASK_TYPE_WORD[to.task_type] || 'not set'));
      if ('complexity' in to) bits.push('Complexity ' + (COMPLEX_WORD[from.complexity] || 'not set') + ' to ' + (COMPLEX_WORD[to.complexity] || 'not set'));
      if ('client_posts' in to) bits.push((to.client_posts ? 'Marked as posted by client' : 'Marked as posted by ' + AGENCY.trading_name));
      if ('estimate_minutes' in to) bits.push('Estimate ' + (from.estimate_minutes ? minutesWord(from.estimate_minutes) : 'not set') + ' to ' + (to.estimate_minutes ? minutesWord(to.estimate_minutes) : 'not set'));
      return bits.join(' · ');
    }
    if (e.event_type === 'delayed') return reasonWord(to.reason) + (to.note ? ' · ' + to.note : '');
    if (e.event_type === 'report_linked') return 'Posted ' + niceDate(to.live_at) + (from.live_at && CK.day(from.live_at) !== CK.day(to.live_at) ? ' · Date it went live was ' + niceDate(from.live_at) : '');
    if (e.event_type === 'results_set') {
      var rw = function (x) { return x && x.views != null ? numWord(x.views) + ' views, ' + numWord(x.engagements) + ' engagements' : 'not recorded'; };
      return rw(from) + ' to ' + rw(to);
    }
    if (e.event_type === 'file_changed') return (to.label || '') + (to.kind && from.kind !== to.kind ? ' · ' + (LINK_WORD[to.kind] || to.kind) : '');
    if (e.event_type === 'blocked') return d.category ? String(d.category).replace(/_/g, ' ') : '';
    if (e.event_type === 'file_added' || e.event_type === 'file_removed' || e.event_type === 'file_restored') {
      return to.label || to.kind || '';
    }
    return d.note || reasonWord(d.reason) || '';
  }
  function labelForKey(k) {
    var t = state.task;
    var s = t && state.stages[t.workflow_id + '|' + k];
    return (s && s.label) || String(k || '').replace(/_/g, ' ');
  }

  /* A task's events as record lines (js/records.js). Created carries the
     first Task Owner, and a finish or a cancel is the one line of its move,
     not a second line a second later saying the same thing. */
  function taskItems(events) {
    var ev = events || [];
    var near = function (a, b) {
      return a.actor_id === b.actor_id && Math.abs(new Date(a.created_at) - new Date(b.created_at)) <= 5000;
    };
    var made = ev.filter(function (e) { return e.event_type === 'task_created'; })[0];
    var first = made && ev.filter(function (e) {
      return e.event_type === 'assignment_changed' && !(e.from_value && e.from_value.owner_id) && near(e, made);
    })[0];
    return ev.filter(function (e) {
      if (e === first) return false;
      if ((e.event_type === 'completed' || e.event_type === 'cancelled' || e.event_type === 'delivered') &&
          ev.some(function (x) { return x.event_type === 'stage_changed' && near(x, e); })) return false;
      return true;
    }).map(function (e) {
      var detail = eventDetail(e);
      if (e === made && first) {
        var owner = nameOf(first.to_value && first.to_value.owner_id);
        if (owner) detail = (detail ? detail + '; ' : '') + 'Assigned to ' + owner;
      }
      return { at: e.created_at, who: whoName(e) || 'System', key: 'task',
               what: EVENT_WORD[e.event_type] || sentence(e.event_type), detail: detail };
    });
  }
  function whoName(e) {
    var m = state.members.filter(function (x) { return x.id === e.actor_id; })[0];
    if (m) return m.name;
    return bridge.whoName ? bridge.whoName(e.actor_email) : (e.actor_email || '');
  }

  // ---- The rail ------------------------------------------------------------
  var PEN_SVG = window.ADspaceIcons.glyph('pen');
  function frow(label, value, extra) {
    return '<div><dt>' + esc(label) + '</dt><dd>' + value + (extra || '') + '</dd></div>';
  }
  function paintRail(t) {
    paintPeople(t);
    paintDates(t);
    paintDetails(t);
    paintVideo(t);
  }

  /* VIDEO, for a task that has video details. Editing is refused while the
     footage is marked not ready (`footage-not-ready`), so readiness is
     changed where it is read, never a fact to go and find (the user,
     2026-10-09: the card had lost the full record's Video block). A mark once
     given is Ready or Not ready; the database never clears it. */
  function paintVideo(t) {
    var v = state.detail.video, box = $('dwVideo'), head = $('dwVideoH');
    if (!box) return;
    box.hidden = head.hidden = !v;
    if (!v) { box.innerHTML = ''; return; }
    var edit = may('ops', 'work') && !isFinished(t);
    var ready = function (key, label) {
      var unset = v[key] === null || v[key] === undefined;
      if (edit) {
        return frow(label, detailSelect(key, label,
          (unset ? [['', 'Not set']] : []).concat([['true', 'Ready'], ['false', 'Not ready']]), unset ? '' : String(v[key])));
      }
      return frow(label, unset ? '<span class="mute">Not set</span>' : esc(v[key] ? 'Ready' : 'Not ready'));
    };
    var rows = [ready('script_ready', 'Script'), ready('footage_ready', 'Footage')];
    if (v.shoot_at) rows.push(frow('Shoot', esc(niceTime(v.shoot_at))));
    if (v.output_duration_seconds) rows.push(frow('Output', esc(v.output_duration_seconds + ' seconds')));
    if (v.subtitle_required) rows.push(frow('Subtitles', 'Required'));
    box.innerHTML = rows.join('');
    Array.prototype.forEach.call(box.querySelectorAll('select.tdetail'), function (sel) {
      var was = sel.value;
      sel.addEventListener('change', function () {
        if (!sel.value) { sel.value = was; return; }
        var payload = {};
        payload[sel.getAttribute('data-key')] = sel.value === 'true';
        call('ops_set_video', { p_task: t.id, p_payload: payload }, 'dwVideoMsg', function (row) {
          if (!row || !row.task_id) { sel.value = was; return; }
          state.detail.video = row;
          readTask(t.id, function () { msg('dwVideoMsg', 'Saved.', 'ok'); });
        }, function () { sel.value = was; });
      });
    });
  }

  /* PEOPLE. The Task Owner is named here and nowhere else, with the one
     control that changes it beside the name. A change saves on the pick,
     says it is saving, says Saved, and puts the old name back if the
     database says no. Beside it, who created the task, because that is who
     set its dates and who a performance review goes back to. */
  function paintPeople(t) {
    var people = t.assignees || [];
    var who = ownerName(t);
    var made = nameOf(t.created_by);
    var canOwn = mayReassign(t) && !isFinished(t);
    /* Who has it is changed where it is read, as a date is: the name and a
       pen at the row's right edge, in line with the dates' and the details'
       marks (the user, 2026-10-11), opening the Reassign sheet. */
    var nameHtml = '<span class="towner" id="taskOwnerName">' + (who ? esc(who) : '<span class="mute">Nobody</span>') + '</span>';
    var rows = frow('Assigned to',
      (canOwn && who
        ? '<button class="tdate" id="taskOwnerChange" type="button" aria-label="' + esc('Assigned to ' + who + '. Reassign') + '">' + nameHtml + PEN_SVG + '</button>'
        : nameHtml) +
      '<select class="select select-sm towner-pick" id="taskOwner" aria-label="Assigned to" hidden></select>');
    if (made) rows += frow('Created by', esc(made));
    var rev = people.filter(function (a) { return a.responsibility === 'reviewer'; }).map(function (a) { return a.name; }).join(', ');
    var con = people.filter(function (a) { return a.responsibility === 'contributor'; }).map(function (a) { return a.name; }).join(', ');
    if (rev) rows += frow('Reviewer', esc(rev));
    if (con) rows += frow('Contributors', esc(con));
    $('taskPeople').innerHTML = rows;
    /* One way to change who has the task (the user, 2026-10-09: no act
       twice on one screen): a task held by somebody is handed over from this
       row with the Reassign sheet, which says what the next person takes
       on; a task nobody holds is assigned from the next step's Assign. */
    var ch = $('taskOwnerChange');
    if (ch) ch.addEventListener('click', openGive);
  }

  function editOwner() {
    var t = state.task;
    if (!t || !mayReassign(t)) return;
    var name = $('taskOwnerName'), sel = $('taskOwner'), ch = $('taskOwnerChange');
    if (!sel) return;
    var was = ownerId(t);
    sel.innerHTML = (was ? '' : '<option value="">Choose a person</option>') + pickable().map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (was === m.id ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
    }).join('');
    name.hidden = true; if (ch) ch.hidden = true;
    sel.hidden = false;
    msg('taskOwnerMsg', '');
    sel.focus();
    var put = function () { sel.hidden = true; name.hidden = false; if (ch) ch.hidden = false; };
    sel.onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); put(); } };
    sel.onblur = function () { if (!sel.disabled) put(); };
    sel.onchange = function () {
      var pick = sel.value || null;
      if (!pick || pick === was) { put(); return; }
      sel.disabled = true;
      msg('taskOwnerMsg', 'Saving…', '');
      call('ops_assign_task', { p_task: t.id, p_owner: pick, p_version: t.version },
        'taskOwnerMsg', function (d) {
          applyTask(d);
          state.owners[t.id] = nameOf(pick);
          state.ownerIds[t.id] = pick;
          readTask(t.id, function () { msg('taskOwnerMsg', 'Saved.', 'ok'); });
        }, function () {
          /* The select showed the new name before anything was saved; a
             refusal puts back the owner the database still holds. */
          sel.disabled = false;
          sel.value = was || '';
          put();
        });
    };
  }

  /* DATES. Each date is a row that edits itself. A date that is not set yet
     is set from the picker on the row and saved on the pick. Moving a date
     that is already set is a replan, and a replan report reads its reason,
     so the row opens the sheet that asks for one; where the final date is
     somebody else's promise, that sheet asks them rather than moving it. */
  function paintDates(t) {
    var work = may('ops', 'work');
    /* Draft due and Post date belong to content alone: an everyday task (a
       month's report task included) owes one date, so it shows one, and a
       press can never set a date it does not keep (the user, 2026-10-11:
       "accidentally click on it and it prefills today's date"). */
    var rows = [
      { k: 'first_draft', label: 'Draft due', v: t.current_first_draft_due_at, from: t.original_first_draft_due_at },
      { k: 'final', label: 'Due date', v: t.current_final_due_at, from: t.original_final_due_at },
      { k: 'publish', label: 'Post date', v: t.publish_at }
    ].filter(function (r) { return !isEveryday(t) || r.k === 'final'; });
    var html = rows.map(function (r) {
      var over = r.k === 'final' && dueLate(t);
      var moved = r.from && r.v && r.from !== r.v;
      var word = r.v ? esc(niceDate(r.v)) : '<span class="mute">Not set</span>';
      var inner = work && !isFinished(t)
        ? '<button class="tdate' + (over ? ' is-over' : '') + '" data-date="' + r.k + '" type="button" aria-label="' +
            esc(r.label + (r.v ? ', ' + niceDate(r.v) + '. Change' : ', not set. Set')) + '">' + word + PEN_SVG + '</button>'
        : '<span class="tdate-read' + (over ? ' is-over' : '') + '">' + word + '</span>';
      return '<div data-row="' + r.k + '"><dt>' + esc(r.label) + '</dt><dd>' + inner +
        (moved ? '<small>moved from ' + esc(niceDate(r.from)) + '</small>' : '') + '</dd></div>';
    }).join('');
    /* The days that ended a step, read from its events. */
    /* An admin dates again the move that set one (the user, 2026-11-19:
       moves recorded late are corrected), from its pen. */
    var fix = may('ops.override', 'work');
    [['Draft in', t.first_draft_submitted_at], ['Delivered', t.delivered_at], ['Completed', t.completed_at]]
      .filter(function (p) { return p[1]; }).forEach(function (p) {
        var ev = fix ? moveAt(p[1]) : null;
        html += '<div><dt>' + esc(p[0]) + '</dt><dd>' + (ev
          ? '<button class="tdate" data-moved="' + esc(ev.id) + '" data-was="' + esc(dateValue(p[1])) + '" type="button" aria-label="' +
              esc(p[0] + ', ' + niceDate(p[1]) + '. Change') + '">' + esc(niceDate(p[1])) + PEN_SVG + '</button>'
          : '<span class="tdate-read">' + esc(niceDate(p[1])) + '</span>') + '</dd></div>';
      });
    if (state.eng && state.eng.meeting_at && !state.eng.meeting_na) {
      var ml = monthLink(t);
      html += '<div><dt>Content meeting</dt><dd>' + (ml
        ? '<a class="tdate-src" href="' + esc(ml.href) + '">' + esc(niceDate(state.eng.meeting_at)) + '</a>'
        : esc(niceDate(state.eng.meeting_at))) + '</dd></div>';
    }
    $('taskDates').innerHTML = html;
    Array.prototype.forEach.call($('taskDates').querySelectorAll('[data-date]'), function (b) {
      b.addEventListener('click', function () { editDate(b.getAttribute('data-date')); });
    });
    Array.prototype.forEach.call($('taskDates').querySelectorAll('[data-moved]'), function (b) {
      b.addEventListener('click', function () { redateMove(b.getAttribute('data-moved'), b.getAttribute('data-was')); });
    });
    paintDue(t);
  }

  /* The stage move that set a stamp: the one recorded at that moment. */
  function moveAt(stamp) {
    var at = new Date(stamp).getTime();
    return ((state.detail && state.detail.events) || []).filter(function (e) {
      return e.event_type === 'stage_changed' && new Date(e.created_at).getTime() === at;
    })[0] || null;
  }
  function redateMove(id, was) {
    var t = state.task;
    if (!t || !window.ADspaceConfirm) return;
    window.ADspaceConfirm.ask({
      title: 'Date of move', go: 'Save', wait: true,
      field: { label: 'Date', type: 'date', value: was, max: CK.today() }
    }, function (day) {
      if (!day || day === was) return '';
      return db.rpc('ops_task_move_redate', { p_event: id, p_on: day }).then(function (r) {
        var d = r.data;
        if (r.error) return dbWord(r.error.message);
        if (d && d.error) return said(d.error, t, d);
        readTask(t.id, function () { msg('taskDatesMsg', 'Saved.', 'ok'); });
        return '';
      });
    });
  }
  function editDate(kind) {
    var t = state.task;
    if (!t || !may('ops', 'work')) return;
    var cur = kind === 'final' ? t.current_final_due_at
      : kind === 'first_draft' ? t.current_first_draft_due_at : t.publish_at;
    /* A commitment already set moves through the sheet that asks why. */
    if (kind !== 'publish' && cur) { openDue(kind); return; }
    if (kind === 'final' && needsAsking(t) && cur) { openDue(kind); return; }
    var row = $('taskDates').querySelector('[data-row="' + kind + '"] dd');
    if (!row) return;
    var keep = row.innerHTML;
    row.innerHTML = '<input class="input input-sm tdate-pick" type="date" data-native aria-label="' +
      (kind === 'final' ? 'Due date' : kind === 'first_draft' ? 'Draft due' : 'Post date') + '">';
    var inp = row.querySelector('input');
    inp.value = dateValue(cur);
    if (kind === 'first_draft' && t.current_final_due_at) inp.setAttribute('max', dayBefore(t.current_final_due_at));
    msg('taskDatesMsg', '');
    var done = false;
    var back = function () { if (done) return; done = true; row.innerHTML = keep; paintDates(state.task); };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); back(); } });
    inp.addEventListener('blur', function () { setTimeout(function () { if (!inp.disabled) back(); }, 150); });
    inp.addEventListener('change', function () {
      if (!inp.value && kind !== 'publish') return;
      inp.disabled = true;
      msg('taskDatesMsg', 'Saving…', '');
      var ok = function () { done = true; readTask(t.id, function () { msg('taskDatesMsg', 'Saved.', 'ok'); }); };
      var bad = function () { inp.disabled = false; back(); };
      if (kind === 'publish') {
        call('ops_set_publish_date', { p_task: t.id, p_at: inp.value ? inp.value + 'T00:00:00Z' : null, p_version: t.version },
          'taskDatesMsg', ok, bad);
      } else {
        /* A first date is not a replan, so it is filed as one. The database
           still decides whether this is a move or an ask. */
        call('ops_request_due_change', {
          p_task: t.id, p_kind: kind, p_value: inp.value + 'T00:00:00Z',
          p_reason: 'initial', p_note: null, p_version: t.version
        }, 'taskDatesMsg', function (out) {
          if (out && out.asked) state.said = 'Requested.';
          ok();
        }, bad);
      }
    });
    inp.focus();
    if (inp.showPicker) { try { inp.showPicker(); } catch (e) {} }
  }

  /* DETAILS, and the rest behind a fold: what a reader needs to place the
     task, then everything they might look up. */
  /* A detail is changed where it is read (the user, 2026-10-08: "allow
     changes straight from these too"): a select in place of the word for
     whoever may work the task, saved on change, put back on a refusal. For
     stays fixed: the client and its scope hang from it. */
  function detailSelect(key, label, opts, value) {
    return '<select class="select select-sm tdetail" data-key="' + key + '" aria-label="' + esc(label) + '">' +
      opts.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (String(value == null ? '' : value) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select>';
  }
  function pairsOf(map) { return Object.keys(map).map(function (k) { return [k, map[k]]; }); }
  function monthsAround(period) {
    var m = /^(\d{4})-(\d{2})$/.exec(period || ''), out = [];
    if (!m) return out;
    for (var i = -3; i <= 6; i++) {
      var key = CK.addMonths(period, i);
      out.push([key, monthWord(key)]);
    }
    return out;
  }
  function numWord(n) { return Number(n || 0).toLocaleString(window.ADspaceAgency.locale); }
  function askResults(t) {
    var whole = function (x) { var v = String(x == null ? '' : x).replace(/[,\s]/g, ''); return /^\d+$/.test(v) ? Number(v) : null; };
    ADspaceConfirm.ask({
      title: 'Results', go: 'Save',
      body: 'Enter the post\'s figures one week after it went live.',
      fields: [{ name: 'views', label: 'Views', value: t.result_views != null ? String(t.result_views) : '', type: 'number', min: '0', half: true },
               { name: 'eng', label: 'Engagements', value: t.result_engagements != null ? String(t.result_engagements) : '', type: 'number', min: '0', half: true }],
      check: function (v) { return whole(v.views) == null || whole(v.eng) == null ? said('bad-number') : ''; }
    }, function (v) {
      call('ops_set_results', { p_task: t.id, p_views: whole(v.views), p_engagements: whole(v.eng) }, 'taskFactsMsg', function (d) {
        state.drawerDirty = true;
        applyTask(d); readTask(t.id, function () { msg('taskFactsMsg', 'Saved.', 'ok'); });
      });
    });
  }
  function paintDetails(t) {
    var edit = may('ops', 'work') && !isFinished(t);
    var forWord = t.scope === 'internal' ? 'Internal' : t.scope === 'lead' ? 'Lead' : 'Client';
    var rows = [frow('For', esc(forWord))];
    if (edit) {
      var fmts = [['', 'Not set']].concat(pairsOf(DELIVER_WORD).filter(function (x) { return x[0] !== 'other'; }));
      if (t.deliverable_type && t.deliverable_type !== 'other' && !DELIVER_WORD[t.deliverable_type]) fmts.push([t.deliverable_type, formatWord(t)]);
      rows.push(frow('Format', detailSelect('deliverable_type', 'Format', fmts, t.deliverable_type === 'other' ? '' : t.deliverable_type || '')));
      rows.push(frow('Type', detailSelect('task_type', 'Type', pairsOf(TASK_TYPE_WORD), t.task_type)));
      if (t.code && t.code_period && mayMove(t)) {
        rows.push(frow('Month', '<span class="tdetail-pair">' +
          detailSelect('code_period', 'Month', monthsAround(t.code_period), t.code_period) +
          detailSelect('code_week', 'Week', [['1', 'Week 1'], ['2', 'Week 2'], ['3', 'Week 3'], ['4', 'Week 4'], ['5', 'Week 5']], t.code_week) +
          '</span>'));
      } else if (t.code_period) {
        rows.push(frow('Month', esc(monthWord(t.code_period) + (t.code_week ? ' · Week ' + t.code_week : ''))));
      }
      /* A priority is a deadline from when it is set: whoever created the
         task, My Work Manage or an admin changes it, never the person it
         binds (ops_update_task, 2026-10-18). */
      rows.push(frow('Priority', mayPriority(t)
        ? detailSelect('priority_level', 'Priority', PRIORITY_OPTS, String(prioValue(t)))
        : esc(PRIORITY_WORD[String(prioValue(t))] || 'Normal')));
      rows.push(frow('Complexity', detailSelect('complexity', 'Complexity', pairsOf(COMPLEX_WORD), t.complexity || 'standard')));
    } else {
      [['Format', formatWord(t)], ['Type', TASK_TYPE_WORD[t.task_type] || ''],
       ['Month', t.code_period ? monthWord(t.code_period) + (t.code_week ? ' · Week ' + t.code_week : '') : ''],
       ['Priority', PRIORITY_WORD[String(t.priority_level)] || String(t.priority_level || '')],
       ['Complexity', COMPLEX_WORD[t.complexity] || sentence(t.complexity)]
      ].forEach(function (p) { if (p[1]) rows.push(frow(p[0], esc(p[1]))); });
    }
    /* Results (2026-10-10): a client's post records its views and
       engagements a week after it went live (Performance review), so the
       next month is planned from what worked. */
    if (t.live_at && t.scope === 'client') {
      var resWord = t.result_views != null ? numWord(t.result_views) + ' views · ' + numWord(t.result_engagements) + ' engagements' : 'Not recorded';
      rows.push(frow('Results', may('ops', 'work')
        ? '<button class="tinline" type="button" data-a="results" aria-label="Results, ' + esc(resWord) + '. Record">' + esc(resWord) + '</button>'
        : esc(resWord)));
    }
    $('taskFacts').innerHTML = rows.join('');
    var resBtn = $('taskFacts').querySelector('[data-a="results"]');
    if (resBtn) resBtn.addEventListener('click', function () { askResults(t); });
    Array.prototype.forEach.call($('taskFacts').querySelectorAll('select.tdetail'), function (sel) {
      var was = sel.value;
      sel.addEventListener('change', function () {
        var key = sel.getAttribute('data-key');
        var back = function () { sel.value = was; };
        if (key === 'code_period' || key === 'code_week') {
          var per = $('taskFacts').querySelector('[data-key="code_period"]').value;
          var wk = $('taskFacts').querySelector('[data-key="code_week"]').value;
          var code = per.slice(2, 4) + per.slice(5, 7) + 'W' + wk + String(t.code_seq || 1).padStart(2, '0');
          call('ops_set_code', { p_task: t.id, p_code: code, p_version: t.version }, 'taskFactsMsg', function (d) {
            state.drawerDirty = true;
            applyTask(d); readTask(t.id, function () { msg('taskFactsMsg', 'Saved.', 'ok'); });
          }, back);
          return;
        }
        var payload = {};
        payload[key] = key === 'priority_level' ? Number(sel.value) : (sel.value || null);
        call('ops_update_task', { p_task: t.id, p_payload: payload, p_version: t.version }, 'taskFactsMsg', function (d) {
          state.drawerDirty = true;
          applyTask(d); readTask(t.id, function () { msg('taskFactsMsg', 'Saved.', 'ok'); });
        }, back);
      });
    });
    var wf = state.workflows.filter(function (w) { return w.id === t.workflow_id; })[0];
    var e = state.eng;
    var ml = monthLink(t);
    var more = [
      ['Workflow', (wf && wf.name) || ''],
      ['Languages', (t.language_codes || []).join(', ')],
      ['Estimate', t.estimate_minutes ? minutesWord(t.estimate_minutes) : ''],
      ['Repeats', ruleWord(state.rule)],
      ['Added', niceDate(t.created_at)]
    ].filter(function (p) { return p[1]; }).map(function (p) { return frow(p[0], esc(p[1])); }).join('');
    if (e) {
      /* The month itself is named under Details; here, where it stands (a
         fact stated once, 2026-10-08). */
      more += frow('Month stage',
        esc(wordOf(ENG_STATE, engPhase(e, checksOf(e, state.engChecks), countFor(e, state.engCounts, [t])))) +
        (ml ? '<i class="tbreak"></i><a class="linkbtn tlink-own" href="' + esc(ml.href) + '">Open the month' + CHEV_S + '</a>' : ''));
      more += frow('Content meeting', esc(meetingWord(e)));
    }
    $('taskMore').innerHTML = more;
    $('dwMoreFacts').hidden = !more;
  }

  /* One forward move is the next step, and every other move the workflow
     allows is in the ⋯. Which move is forward is the workflow's own to say,
     never a list kept here: the next stage is the one nearest ahead of where
     the task stands by position. */
  /* The lanes beside the main line. A review stage is marked waiting because
     it waits on a reviewer, so "not waiting" is the wrong test for forward:
     it put Revision in front of Client review. What is beside the line is its
     own stage group, which is data the workflow already carries. */
  var SIDE = { blocked: 1, waiting: 1, kiv: 1, cancelled: 1 };
  function forwardOf(t, nexts) {
    var here = stageOf(t);
    var pos = here ? here.position : 0;
    /* A revision is where work is sent back and a take-down is an ending
       somebody chooses, so neither is ever the step forward, wherever the
       workflow puts them. */
    var ahead = nexts.map(function (k) {
      return state.stages[t.workflow_id + '|' + k];
    }).filter(function (s) {
      return s && s.position > pos && !SIDE[s.stage_group] &&
        s.stage_group !== 'revision' && s.stage_group !== 'taken_down';
    }).sort(function (a, b) { return a.position - b.position; });
    return ahead.length ? ahead[0].key : nexts[0];
  }
  /* Where the task came from: the last stage change in its own events, which
     the record has already read. Nothing is stored for this, because a stored
     "previous stage" is a fact written once by the move that caused it and is
     wrong the moment somebody moves again. */
  function cameFrom(t) {
    var ev = (state.detail.events || []).filter(function (e) {
      return e.event_type === 'stage_changed' && e.from_value && e.from_value.stage_key;
    })[0];
    var k = ev && ev.from_value.stage_key;
    return k && k !== t.stage_key ? k : null;
  }
  /* WHOSE DATE IT IS.
     A commitment is the promise the person who created the task made, so
     moving it is theirs to allow: the control is named for what pressing it
     will actually do, and while an ask is open the rail says so with the one
     action the reader has. Nobody is shown a button that is not theirs. */
  function whoDecides(t) { return (t && t.created_by) || null; }
  function mayPriority(t) { return Boolean(t) && ((t.created_by && t.created_by === myId()) || may('ops', 'manage')); }
  function myId() { var m = bridge.me && bridge.me(); return (m && m.id) || null; }
  /* An admin, or a group given My Work: Move any task, moves any date
     directly, as the database lets them (ops.override, 2026-10-07). */
  function needsAsking(t) {
    var d = whoDecides(t);
    return Boolean(d && myId() && d !== myId() && !may('ops.override', 'work'));
  }

  function paintDue(t) {
    var box = $('dueAsk');
    if (!box) return;
    msg('dueAskMsg', state.said || '', state.said ? 'ok' : '');
    state.said = '';
    var q = state.due;
    if (!q) { box.hidden = true; box.innerHTML = ''; return; }
    var mine = myId() && q.asked_by === myId();
    var yours = myId() && q.decider_id === myId();
    var who = nameOf(q.asked_by) || 'Somebody';
    var to = nameOf(q.decider_id) || 'the person who decides';
    box.hidden = false;
    box.innerHTML =
      '<p class="dueask-line">' +
        esc((q.kind === 'final' ? 'Due date' : 'Draft due') + ' to ' + niceDate(q.wants_at)) +
        '<small>' + esc(mine ? 'Waiting on ' + to : who + ' asked') +
        (q.note ? ' · ' + esc(q.note) : '') + '</small></p>' +
      '<div class="dueask-acts">' +
        (yours
          ? '<button class="btn btn-sm btn-go" data-due="yes" type="button">Approve</button>' +
            '<button class="btn btn-sm" data-due="no" type="button">Decline</button>'
          : mine
            ? '<button class="btn btn-sm" data-due="withdraw" type="button">Withdraw</button>'
            : '') +
      '</div>';
  }

  function nameOf(id) {
    if (!id) return '';
    var m = (state.members || []).filter(function (x) { return x.id === id; })[0];
    return (m && m.name) || '';
  }


  /* A move. `note` goes on the record with it; `o.assignee` hands the task
     to the next person on the same press, which is one event and one
     notification rather than a move and a reassignment a moment apart. */
  function move(next, note, o) {
    var t = state.task;
    if (!t) return;
    o = o || {};
    var fn = t.stage_key === 'blocked' ? 'ops_clear_blocked' : 'ops_transition_task';
    var args = t.stage_key === 'blocked'
      ? { p_task: t.id, p_next: next, p_version: t.version }
      : { p_task: t.id, p_next: next, p_version: t.version, p_note: note || null, p_assignee: o.assignee || null };
    var go = $(state.drawer ? 'dwGo' : 'taskGo');
    if (go) go.disabled = true;
    fn = moveFn(fn, args, movedOn($('dwOn')));
    call(fn, args, msgHere(), function (d) {
      if (o.assignee) { state.owners[t.id] = nameOf(o.assignee); state.ownerIds[t.id] = o.assignee; }
      var word = isEveryday(t) ? (PLAIN[plainOfKey(next)] || {}).word || labelOfStage(t, next) : labelOfStage(t, next);
      readTask(t.id, function () {
        msg(msgHere(), 'Moved to ' + word + (o.assignee ? ', with ' + nameOf(o.assignee) : '') + '.', 'ok');
      });
    }, function () { if (go) go.disabled = false; });
  }
  function askComplete(key) {
    ADspaceConfirm.ask({
      title: 'Complete task',
      body: 'No delivery is recorded. Enter how it was closed.',
      go: 'Complete task',
      field: { label: 'Reason', rows: 2, need: 'Enter a reason.' }
    }, function (why) { move(key, why); });
  }
  /* The month inside a task's next step: the two ticks and the meeting,
     each acting on the month and repainting the task after. */
  function paintMonth(b, t, n) {
    var box = b.box.querySelector('.tnext-month');
    if (!n.month || !state.eng) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'tnext-month';
      b.list.parentNode.insertBefore(box, b.list.nextSibling);
    }
    var e = state.eng, can = may('ops', 'work');
    box.innerHTML = checksHtml(e, checksOf(e, state.engChecks), can) + meetHtml(e, can);
    wireChecks(box, e, b.msg, function () { readTask(t.id); });
    wireMeet(box, e, b.msg, function () { openMeetFor(); }, function () { readTask(t.id); });
  }

  /* The content meeting is the month's, so it is set on the month's record;
     from the task it opens the same sheet and repaints the task after. */
  function openMeetFor() {
    if (!state.eng) return;
    openMeet(state.eng);
    meetAfter = function () { readTask(state.task.id); };
  }


  /* Where a finished task goes back to when it is reopened: the stage it
     finished from, where the workflow still allows that move, else the
     first stage the workflow allows out of where it stands. Cancelled is
     the one ending every workflow lets a task leave, so a cancelled task can
     always come back; the cancel sheet has always said it could. */
  function reopenTo(t) {
    var s = stageOf(t);
    var back = heldBack(t, s);
    if (back) return back[0] || null;
    var nexts = ((s && s.next_stage_keys) || []).filter(function (k) { return k !== 'cancelled'; });
    var from = cameFrom(t);
    if (from && nexts.indexOf(from) > -1) return from;
    return nexts[0] || null;
  }
  function askReopenTo(t) {
    var to = reopenTo(t);
    if (!to) return;
    ADspaceConfirm.ask({
      title: 'Reopen task',
      body: 'It will go back to ' + labelForKey(to) + '. The reason is kept in its Activity.',
      go: 'Reopen',
      field: { label: 'Reason', rows: 2, need: 'Enter a reason.' }
    }, function (why) { move(to, why); });
  }
  // ---- The way back, drawn where the act happened --------------------------
  function undoBar(text, undo, host) { window.ADspaceAdmin.undoHere(text, undo, host); }
  /* Who posts the content (CLIENT POSTS, 2026-11-22), from the task's ⋯,
     its way back the Undo where it happened. */
  function setClientPosts(t, on, undoing) {
    call('ops_set_client_posts', { p_task: t.id, p_on: on, p_version: t.version }, 'dwMsg', function () {
      state.drawerDirty = true;
      readTask(t.id, function () {
        if (undoing) { msg('dwMsg', 'Undone.', 'ok'); return; }
        undoBar(on ? 'Marked as posted by client.' : 'Marked as posted by ' + AGENCY.trading_name + '.', function () {
          if (state.task && state.task.id === t.id) setClientPosts(state.task, !on, true);
        }, $('dwMsg'));
      });
    });
  }

  // ---- Calling the database ------------------------------------------------
  /* Every write goes through one place, so a refusal is named the same way
     whichever control asked for it, and a stale write — the one a page cannot
     see coming — repaints from the row the database handed back rather than
     leaving the screen claiming something that is no longer true. */
  /* A function the database does not have yet is a migration nobody has
     run, and PostgREST's words for it name its schema cache. The console says
     what to do instead. */
  function dbWord(m) {
    m = String(m || '');
    /* A trigger's refusal arrives as the JSON the functions answer with. */
    if (/^\{"error"/.test(m)) { try { var dj = JSON.parse(m); return said(dj.error, null, dj); } catch (e) { /* as said */ } }
    if (/report-task: /.test(m)) return 'The month was not saved: its report task could not be created (' + said(m.replace(/^.*report-task: /, '').trim()) + ').';
    return /Could not find the function|schema cache|PGRST202/i.test(m)
      ? window.ADspaceWords.line.notYet : m;
  }
  function call(fn, args, msgId, then, onFail) {
    db.rpc(fn, args).then(function (r) {
      if (r.error) {
        msg(msgId, dbWord(r.error.message), 'err');
        if (onFail) onFail();
        return;
      }
      var d = r.data;
      if (d && d.error) {
        msg(msgId, said(d.error, state.task, d), 'err');
        if (d.error === 'stale' && d.task) { applyTask(d.task); paintTask(); }
        if (onFail) onFail();
        return;
      }
      msg(msgId, '');
      if (/^ops_engagement/.test(fn)) calStale();
      /* A write made while the drawer is open changes a row the list drew. */
      if (state.drawer) state.drawerDirty = true;
      if (then) then(d);
    }).catch(function (e) {
      msg(msgId, (e && e.message) || String(e), 'err');
      if (onFail) onFail();
    });
  }

  // ---- Sheets --------------------------------------------------------------
  /* What goes with it, counted from the record already on the screen, so the
     sheet states the consequence before it asks rather than after. */
  function openDelete() {
    var t = state.task;
    if (!t) return;
    var goes = [
      state.detail.events.length + (state.detail.events.length === 1 ? ' event' : ' events'),
      state.detail.links.length ? state.detail.links.length +
        (state.detail.links.length === 1 ? ' link' : ' links') : '',
      state.detail.checklist.length ? state.detail.checklist.length + ' checklist items' : ''
    ].filter(Boolean);
    /* The one question every Delete asks (2026-10-10): what goes, the
       number typed back, an optional reason. */
    var serial = serialOf(t);
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: serial + ' · ' + (t.title || 'Untitled task') + ' will be deleted, with its ' + goes.join(', ') + '. This cannot be undone.',
      go: 'Delete', tone: 'danger',
      fields: [
        { name: 'serial', label: 'Type the task number to confirm', placeholder: serial, match: serial,
          need: 'Type the task number to confirm.', mismatch: 'The task number does not match. Type it exactly as shown.' },
        { name: 'why', label: 'Reason', rows: 2, required: false, placeholder: 'Optional' }
      ]
    }, function (v) {
      call('ops_delete_task', { p_task: t.id, p_confirm: String(v.serial || '').trim().toUpperCase(), p_reason: v.why || null },
        'dwMsg', function () {
          closeDrawer(true);
          /* The record is gone, so there is nothing to repaint it from: back
             to the queue, which re-reads. */
          showList();
          load();
        });
    });
  }

  /* `row` is a list row's task (`{ t, done }`): the sheet moves that task and
     the row repaints, where from the task's page it moves the open record. */
  var dueKind = 'final', dueRow = null;
  function openDue(kind, row) {
    dueRow = row || null;
    var t = dueRow ? dueRow.t : state.task;
    if (!t) return;
    dueKind = kind || 'final';
    var draft = dueKind === 'first_draft';
    var was = draft ? t.current_first_draft_due_at : t.current_final_due_at;
    /* Each date says what it is and what governs it. The commitment keeps the
       original-promise line, because that is the fact a replan report reads;
       the team's own milestone says instead where its ceiling is, which is
       the only thing that can refuse it. */
    $('dueWhat').textContent = (draft ? 'Draft due' : 'Due date') +
      (was ? ', now ' + niceDate(was) + '.' : ', not set.') +
      (draft
        ? (t.current_final_due_at
            ? ' The latest it may fall is one day before the due date, ' +
              niceDate(t.current_final_due_at) + '.'
            : '')
        : '');
    /* Error prevention rather than an error message: the picker will not open
       past the day before the commitment. The database refuses it as well,
       because a ceiling only the page knows is not a rule. */
    /* The sheet is titled for the act, the way the control that opened it is
       named: setting the team's own milestone, or asking for the client's
       commitment to move. */
    $('dueTitle').textContent = draft
      ? (was ? 'Change draft date' : 'Set draft date')
      : (needsAsking(t) ? 'Request extension' : 'Change due date');
    /* An ask moves nothing until the person asked decides, so its act says
       so (ux-audit WORK-1, 2026-10-15). */
    $('dueGo').textContent = needsAsking(t) ? 'Send request' : 'Save';
    var cap = draft && t.current_final_due_at ? dayBefore(t.current_final_due_at) : '';
    if (cap) $('dueDate').setAttribute('max', cap); else $('dueDate').removeAttribute('max');
    $('dueDate').value = dateValue(was);
    $('dueNote').value = '';
    /* No reason is filed that the person did not give: the replanning
       figures group by it (ux-audit WORK-2). */
    $('dueReason').value = '';
    msg('dueMsg', '');
    sheet('dueSheet', true);
  }
  /* `swap` is the Task / Content deliverable switch: the other form takes
     the place of this one without arriving again, so the scrim does not fade
     back in and the card does not lift in from below (`.sheet.is-swap`). */
  function sheet(id, on, swap) {
    var el = $(id);
    if (!el) return;
    if (on) el.classList.toggle('is-swap', Boolean(swap));
    el.hidden = !on;
    document.body.classList.toggle('sheet-open', !!on);
    if (on) {
      /* Never the close mark: Enter there shut the sheet the person meant
         to confirm (2026-10-11). Where no field leads, the card holds the
         focus, as js/sheet.js holds every sheet's. */
      var f = el.querySelector('input, select, textarea, button');
      var card = el.querySelector('.sheet-card');
      if (f && f.tagName === 'BUTTON' && card) {
        if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
        card.focus({ preventScroll: true });
      } else if (f) f.focus();
    }
  }

  // ---- New task ------------------------------------------------------------
  /* Which clients a scope offers. Client is the working book of business
     (active and paused, and past clients on request, 2026-09-24); Lead is every record that has not yet
     become one. The database asks the same question again on save
     (`ops_scope_error`), so the list here is a courtesy and not the gate. */
  var CLIENT_STAGES = { active: 1, paused: 1 }, PAST_STAGES = { past: 1 };
  var LEAD_STAGES = { lead: 1, contacted: 1, proposal: 1 };
  function clientsFor(scope, past) {
    return state.clients.filter(function (c) {
      if (scope === 'lead') return LEAD_STAGES[c.stage];
      return CLIENT_STAGES[c.stage] || (past && pastWorkable() && PAST_STAGES[c.stage]);
    }).sort(byClient);
  }
  /* A band the colleague reads but may not work is not offered: the
     database refuses a task on it (`client-scope`), so offering it was a
     choice that failed at Save (audit, 2026-10-03). Each part falls back to
     Clients where it is not set. */
  function leadsWorkable() { return may('clients.leads', 'work'); }
  function pastWorkable() { return may('clients.past', 'work'); }
  /* The Malaysian month of a moment (a month key passes through). */
  function monthKey(d) {
    return /^\d{4}-\d{2}$/.test(String(d)) ? String(d) : CK.day(d).slice(0, 7);
  }
  function monthWord(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(key || '');
    if (!m) return key || '';
    return MON_SHORT[Number(m[2]) - 1] + ' ' + m[1];
  }
  /* The week the code names is the planned publishing week of the content
     month: days 1 to 7 are week 1 and so on, week 5 for the tail. */
  function weekOfDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return null;
    return Math.min(5, Math.floor((Number(m[3]) - 1) / 7) + 1);
  }
  /* What the user touched is kept; what they did not is refilled from the
     publish date whenever it changes. */
  var ntTouched = {};
  /* Opened from the bar with nothing, or from a client record with the
     client, and from a month's card with its month and its engagement. */
  var ntPrefill = null;
  function openNew(prefill, swap) {
    if (!may('ops', 'work')) return;
    ntTouched = {};
    ntPrefill = (prefill && prefill.client) ? prefill : null;
    /* Made from a client record the task lands on that record's list, which
       the quick form does not do, so the choice is offered from My Work. */
    var nk = $('ntKind');
    if (nk) nk.hidden = Boolean(ntPrefill);
    var ow = $('ntOwner');
    var me = bridge.me && bridge.me();
    ow.innerHTML = pickable().map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (me && me.id === m.id ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
    }).join('');
    /* The content month: this one and the six after it, and the one before
       for work being keyed in late. */
    var today = CK.today(), months = [];
    for (var i = -1; i <= 6; i++) months.push(CK.addMonths(today, i));
    $('ntPeriod').innerHTML = months.map(function (k) {
      return '<option value="' + k + '"' + (k === today.slice(0, 7) ? ' selected' : '') + '>' + esc(monthWord(k)) + '</option>';
    }).join('');
    $('ntWeek').value = String(weekOfDay(today));
    $('ntDesc').value = '';
    $('ntPublish').value = '';
    $('ntDraft').value = '';
    $('ntDue').value = '';
    $('ntScope').value = 'client';
    $('ntType').value = 'engagement';
    $('ntType').removeAttribute('data-touched');
    $('ntFormat').value = '';
    $('ntPaused').checked = false;
    var leadOpt = $('ntScope').querySelector('option[value="lead"]');
    if (leadOpt) leadOpt.hidden = !leadsWorkable();
    $('ntPriority').value = '3';
    ntResetPieces();
    msg('ntMsg', '');
    if (ntPrefill) {
      var pc = ntPrefill.client;
      $('ntScope').value = LEAD_STAGES[pc.stage] && leadsWorkable() ? 'lead' : 'client';
      if (pc.stage === 'past') $('ntPaused').checked = true;
      if (ntPrefill.period && $('ntPeriod').querySelector('option[value="' + ntPrefill.period + '"]')) {
        $('ntPeriod').value = ntPrefill.period; ntTouched.period = true;
      }
    }
    ntScopeChanged();
    if (ntPrefill) {
      $('ntClient').value = ntPrefill.client.id;
      ntLoadMonths();
    }
    remindNote(document.querySelector('#ntPostsSec .pieces-foot'));
    sheet('taskSheet', true, swap);
  }
  function ntScopeChanged() {
    var scope = $('ntScope').value;
    var was = $('ntClient').value;
    $('ntClientField').hidden = scope === 'internal';
    $('ntWhoRow').hidden = scope === 'internal';
    $('ntPausedWrap').hidden = scope !== 'client' || !pastWorkable();
    $('ntClientLabel').textContent = scope === 'lead' ? 'Lead' : 'Client';
    $('ntPeriodLabel').textContent = scope === 'client' ? 'Content month' : 'Month';
    var list = clientsFor(scope, $('ntPaused').checked);
    $('ntClient').innerHTML = '<option value="">' + (scope === 'lead' ? 'Choose a lead' : 'Choose a client') + '</option>' +
      list.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === was ? ' selected' : '') + '>' + esc(clientName(c)) +
          (c.stage === 'paused' ? ' (paused)' : c.stage === 'past' ? ' (past)' : '') + '</option>';
      }).join('');
    /* The clients could not be read: said where the client is picked, never
       an empty list that reads as no clients (audit, 2026-10-03). */
    if (state.clientsErr && scope !== 'internal') {
      msg('ntMsg', 'The clients could not be loaded. ' + (state.clientsErr.message || ''), 'err');
    }
    /* An internal task carries no code, so the month and the week that build
       one have nothing to say; and engagement work is for a client. */
    $('ntCodeRow').hidden = scope === 'internal';
    $('ntPieces').classList.toggle('no-week', scope === 'internal');
    /* Retainer is a client's month's own work: a lead's or an internal post
       starts Ad hoc, each post's type kept where somebody chose it. */
    ntRows().forEach(function (row) {
      var ty = row.querySelector('.piece-type select');
      if (ty.hasAttribute('data-touched')) return;
      if (scope !== 'client' && ty.value === 'engagement') ty.value = 'adhoc';
      if (scope === 'client') ty.value = 'engagement';
    });
    ntLoadMonths();
  }
  /* A client's deliverable goes into one of the client's months that is
     open with its meeting confirmed; the database refuses any other. A lead's work has no months, so it keeps
     the calendar's. */
  var ntEngs = null;
  function ntLoadMonths() {
    var sel = $('ntPeriod'), hint = $('ntMonthHint'), go = $('ntGo');
    var cid = $('ntClient').value, scope = $('ntScope').value;
    ntEngs = null;
    if (hint) { hint.hidden = true; hint.textContent = ''; }
    ntNoMonth(null);
    go.disabled = false;
    sel.disabled = false;
    if (scope !== 'client') {
      if (sel.getAttribute('data-src') !== 'any') {
        fillMonths(sel, ntPrefill && ntPrefill.period || null);
        sel.setAttribute('data-src', 'any');
      }
      ntCodeHint();
      return;
    }
    sel.setAttribute('data-src', 'client');
    if (!cid) {
      sel.innerHTML = '<option value="">Choose a client first</option>';
      sel.disabled = true;
      ntCodeHint();
      return;
    }
    sel.innerHTML = '<option value="">Loading</option>';
    sel.disabled = true;
    db.from('ops_engagements').select('id, period, status, planned_count, meeting_at, meeting_na')
      .eq('client_id', cid).order('period', { ascending: true }).then(function (r) {
        if ($('ntClient').value !== cid || $('ntScope').value !== 'client') return;
        if (r.error) { msg('ntMsg', dbWord(r.error.message), 'err'); sel.innerHTML = '<option value="">Not loaded</option>'; return; }
        ntEngs = (r.data || []).filter(monthOpen);
        if (!ntEngs.length) {
          sel.innerHTML = '<option value="">No confirmed month</option>';
          ntNoMonth(clientsFor('client', true).filter(function (c) { return c.id === cid; })[0] || { id: cid });
          go.disabled = true;
          ntCodeHint();
          return;
        }
        var has = function (k) { return k && ntEngs.some(function (e) { return e.period === k; }); };
        var now = monthKey(new Date());
        var pub = $('ntPublish').value ? $('ntPublish').value.slice(0, 7) : '';
        var want = ntPrefill && ntPrefill.period;
        var pick = has(want) ? want : has(pub) ? pub
          : (ntEngs.filter(function (e) { return e.period >= now; })[0] || ntEngs[ntEngs.length - 1]).period;
        sel.innerHTML = ntEngs.map(function (e) {
          return '<option value="' + esc(e.period) + '"' + (e.period === pick ? ' selected' : '') + '>' + esc(monthWord(e.period)) + '</option>';
        }).join('');
        sel.disabled = false;
        ntCodeHint();
        /* What each month already holds, over the whole month rather than
           the tasks this person can read, so a sheet tops a month up and
           does not double it. A refused count leaves the line out. */
        ntHeld = {};
        db.rpc('ops_engagement_counts', { p_engagements: ntEngs.map(function (e) { return e.id; }) }).then(function (cr) {
          if ($('ntClient').value !== cid) return;
          var held = countsOf(cr) || {};
          /* Content against the plan: the month's own report tasks are not
             pieces (2026-10-04). */
          ntEngs.forEach(function (e) { if (held[e.id]) ntHeld[e.id] = held[e.id].content != null ? held[e.id].content : held[e.id].live; });
          ntPlanLine();
        }).catch(function () {});
        ntPlanLine();
      });
  }
  /* A client with no content month confirmed takes no posts: the line says
     so where the posts would be, and Open Months goes to the client's months
     in My Work, where a month and its meeting are set (2026-10-12). */
  var ntNoMonthFor = null;
  function ntNoMonth(c) {
    ntNoMonthFor = c || null;
    $('ntNoMonth').hidden = !c;
    $('ntPostsSec').hidden = Boolean(c);
    $('ntNoMonthWords').textContent = c ? (c.name ? clientName(c) : 'This client') + ' has no confirmed content month.' : '';
  }
  function ntOpenMonths() {
    var c = ntNoMonthFor;
    if (!c) return;
    sheet('taskSheet', false);
    state.wcWant = c.slug || c.id;
    if ($('sectionWork') && !$('sectionWork').hidden) { setView('months'); return; }
    history.replaceState(null, '', '/admin/?s=work&view=months&wc=' + encodeURIComponent(c.slug || c.id));
    if (bridge.show) bridge.show('work');
  }
  /* The month's plan under the month: what it planned and what it already
     holds. Nothing is drawn for a month with neither. */
  var ntHeld = {};
  function ntPlanLine() {
    var hint = $('ntMonthHint'), e = ntEng();
    if (!hint || !e) return;
    var bits = [];
    if (e.planned_count) bits.push(e.planned_count + ' planned');
    if (ntHeld[e.id] != null) bits.push(ntHeld[e.id] + ' added');
    hint.textContent = bits.join(' \u00b7 ');
    hint.hidden = !bits.length;
    ntPlanGate();
  }
  /* Retainer pieces are the month's plan (2026-10-08): once the plan is
     taken, Retainer rests and an extra is Ad hoc, Goodwill or Other. The
     database numbers and refuses the same way (`plan-full`). */
  function ntLeft() {
    var e = $('ntScope') && $('ntScope').value === 'client' ? ntEng() : null;
    if (!e || !e.planned_count || ntHeld[e.id] == null) return null;
    return Math.max(0, e.planned_count - ntHeld[e.id]);
  }
  /* Counted across the posts (2026-10-12): Retainer rests on a post once the
     other posts already take what the plan has left, and a post holding it
     then becomes Ad hoc, from the last post up. */
  function ntPlanGate() {
    var left = ntLeft(), rows = ntRows();
    var types = rows.map(function (r) { return r.querySelector('.piece-type select'); });
    if (left != null) {
      var keep = left;
      types.forEach(function (ty) {
        if (ty.value !== 'engagement') return;
        if (keep > 0) keep--; else ty.value = 'adhoc';
      });
    }
    var taken = types.filter(function (ty) { return ty.value === 'engagement'; }).length;
    types.forEach(function (ty) {
      var opt = ty.querySelector('option[value="engagement"]');
      if (!opt) return;
      var full = left != null && ty.value !== 'engagement' && taken >= left;
      if (opt.disabled !== full) opt.disabled = full;
    });
  }
  function ntEng() {
    var per = $('ntPeriod').value;
    return (ntEngs || []).filter(function (e) { return e.period === per; })[0] || null;
  }
  /* The publish date seeds the month and the week the code is built from,
     unless the person has already chosen them. */
  function ntPublishChanged() {
    var v = $('ntPublish').value;
    if (v) {
      var k = v.slice(0, 7);
      if (!ntTouched.period && $('ntPeriod').querySelector('option[value="' + k + '"]')) $('ntPeriod').value = k;
      if (!ntTouched.week) $('ntWeek').value = String(weekOfDay(v));
    }
    ntCodeHint();
  }
  /* What the name will read as. The running number is the database's and is
     not guessed here, which is why it reads `nn`. */
  function ntCodeHint() {
    var line = $('ntCodeHint');
    if (!line) return;
    if ($('ntScope').value === 'internal' || ntRows().length > 1) { line.hidden = true; line.textContent = ''; return; }
    var k = $('ntPeriod').value || '';
    if (!k) { line.hidden = true; line.textContent = ''; return; }
    var code = k.slice(2, 4) + k.slice(5, 7) + 'W' + ($('ntWeek').value || '1') + 'nn';
    var d = String($('ntDesc').value || '').trim();
    line.textContent = 'Task number ' + code + (d ? ' ' + d : '') + ', assigned when the task is saved.';
    line.hidden = false;
  }
  // ---- Pieces --------------------------------------------------------------
  /* A line a piece (2026-09-28, Bulk add folded in): the first is the form's
     own description, format and week; Add another draws the next under it,
     the format carried and the week the one after, so eight presses spread
     two a week. Every line carries its three dates, typed and never worked
     out (the user, 2026-10-06): Draft due (ready for AQC review), Due date
     (to the client) and Post date. With more than one piece the brief
     leaves, and Create names the count. */
  var X_MARK = window.ADspaceIcons.glyph('x');
  /* An add carries its plus wherever it is drawn (the bar's New task, a
     month's Add task). */
  var PLUS_MARK = window.ADspaceIcons.glyph('plus');
  var PEN_MARK = window.ADspaceIcons.glyph('pen');
  function ntRows() { return Array.prototype.slice.call($('ntPieces').querySelectorAll('.piece')); }
  function ntRowVals(row) {
    var ty = row.querySelector('.piece-type select');
    return {
      desc: row.querySelector('.piece-desc textarea').value,
      fmt: row.querySelector('.piece-fmt select').value,
      week: row.querySelector('.piece-week select').value,
      draft: row.querySelector('.piece-draft input').value,
      due: row.querySelector('.piece-due input').value,
      post: row.querySelector('.piece-post input').value,
      owner: row.querySelector('.piece-owner select').value,
      pri: row.querySelector('.piece-pri select').value,
      type: ty.value,
      typed: ty.hasAttribute('data-touched')
    };
  }
  function ntRowSet(row, v) {
    row.querySelector('.piece-desc textarea').value = v.desc || '';
    row.querySelector('.piece-fmt select').value = v.fmt || '';
    row.querySelector('.piece-week select').value = v.week || '1';
    row.querySelector('.piece-draft input').value = v.draft || '';
    row.querySelector('.piece-due input').value = v.due || '';
    row.querySelector('.piece-post input').value = v.post || '';
    if (v.owner) row.querySelector('.piece-owner select').value = v.owner;
    row.querySelector('.piece-pri select').value = v.pri || '3';
    var ty = row.querySelector('.piece-type select');
    if (v.type) ty.value = v.type;
    if (v.typed) ty.setAttribute('data-touched', ''); else ty.removeAttribute('data-touched');
    ntPrioLine(row);
  }
  function ntAddPiece() {
    var rows = ntRows();
    if (rows.length >= 60) return null;
    var last = ntRowVals(rows[rows.length - 1]);
    var row = document.createElement('div');
    row.className = 'piece';
    /* Every line names its fields as the first does: three dates on a line
       read as one another without their labels. */
    var k = 'ntP' + (rows.length + 1) + '-';
    var fld = function (cls, key, label, control) {
      var req = / aria-required="true"/.test(control) ? ' is-req' : '';
      return '<div class="field ' + cls + '"><label class="field-label' + req + '" for="' + k + key + '">' + label + '</label>' +
        control.replace('>', ' id="' + k + key + '">') + '</div>';
    };
    var sel = function (id) { return '<select class="select">' + $(id).innerHTML + '</select>'; };
    row.innerHTML =
      '<div class="piece-head"><b class="piece-name"></b><button class="iconbtn piece-x" type="button">' + X_MARK + '</button></div>' +
      fld('piece-desc', 'desc', 'Content description', '<textarea class="input" rows="1" data-oneline placeholder="Content Post" autocomplete="off"></textarea>') +
      fld('piece-fmt', 'fmt', 'Format', sel('ntFormat')) +
      fld('piece-week', 'week', 'Week', sel('ntWeek')) +
      fld('piece-draft', 'draft', 'Draft due', '<input class="input" type="date" aria-required="true">') +
      fld('piece-due', 'due', 'Due date', '<input class="input" type="date" aria-required="true">') +
      fld('piece-post', 'post', 'Post date', '<input class="input" type="date" aria-required="true">') +
      fld('piece-owner', 'owner', 'Assigned to', sel('ntOwner')) +
      fld('piece-pri', 'pri', 'Priority', sel('ntPriority')) +
      fld('piece-type', 'type', 'Task type', sel('ntType')) +
      '<p class="hint piece-note" hidden></p>';
    $('ntPieces').appendChild(row);
    var wk = Number(last.week) || 1;
    /* The next post starts as the one above it: its format, who takes it,
       how soon and what kind; the week after, and dates of its own. */
    ntRowSet(row, { desc: '', fmt: last.fmt, week: String(wk >= 4 ? 1 : wk + 1),
                    owner: last.owner, pri: last.pri, type: last.type, typed: last.typed });
    ntPiecesChanged();
    return row;
  }
  /* Removing a line moves the ones under it up, so the first line stays the
     form's own. */
  function ntRemovePiece(row) {
    var rows = ntRows(), at = rows.indexOf(row);
    if (rows.length < 2 || at < 0) return;
    var vals = rows.map(ntRowVals);
    vals.splice(at, 1);
    rows[rows.length - 1].parentNode.removeChild(rows[rows.length - 1]);
    ntRows().forEach(function (r, i) { ntRowSet(r, vals[i]); });
    ntPiecesChanged();
  }
  function ntPiecesChanged() {
    var rows = ntRows(), n = rows.length;
    $('ntPieces').classList.toggle('is-many', n > 1);
    rows.forEach(function (r, i) {
      r.querySelector('.piece-name').textContent = 'Post ' + (i + 1);
      r.querySelector('.piece-x').setAttribute('aria-label', 'Remove post ' + (i + 1));
    });
    $('ntPostsN').textContent = String(n);
    $('ntPostsN').hidden = n < 2;
    $('ntAddPiece').hidden = n >= 60;
    ntPlanGate();
    $('ntGo').textContent = n > 1 ? 'Create ' + n + ' tasks' : 'Add task';
    ntCodeHint();
  }
  function ntResetPieces() {
    ntRows().slice(1).forEach(function (r) { r.parentNode.removeChild(r); });
    ntPrioLine(ntRows()[0]);
    ntPiecesChanged();
  }
  /* The deadline a priority sets, said under its post: Urgent, High and
     Medium each give their Business setting's hours from now, the date the
     task card will read (2026-10-12); Normal says nothing. */
  function ntPrioLine(row) {
    var box = row && row.querySelector('.piece-note');
    if (!box) return;
    var key = PRIORITY_KEY[Number(row.querySelector('.piece-pri select').value)];
    if (!key) { box.hidden = true; box.textContent = ''; return; }
    var now = new Date(), hours = prioHours(key, now.toISOString());
    box.textContent = 'Deliver within ' + hours + ' hours, by ' + niceTime(new Date(now.getTime() + hours * 36e5)) + '.';
    box.hidden = false;
  }

  /* The same press twice is one act. The key is what makes the two presses
     the same act, so it is built from what was typed and not from a counter;
     each piece is that key and its place. */
  var ntKey = '';
  function createTask() {
    var scope = $('ntScope').value;
    var rows = ntRows();
    var pieces = rows.map(function (row) {
      var v = ntRowVals(row);
      /* Each piece's dates are the ones typed on its line, and a date left
         blank stays without one (the user, 2026-10-05 and 06). */
      var at = function (d) { return d ? d + 'T00:00:00Z' : null; };
      /* Each post its own person, priority and type (2026-10-12). */
      var p = { content_desc: String(v.desc || '').trim() || null, deliverable_type: v.fmt || null,
                first_draft_due_at: at(v.draft), final_due_at: at(v.due), publish_at: at(v.post),
                owner_id: v.owner || null, priority_level: Number(v.pri) || 3, task_type: v.type || 'adhoc' };
      if (scope !== 'internal') p.code_week = Number(v.week) || 1;
      return p;
    });
    if (scope === 'internal') {
      var blank = pieces.map(function (p, i) { return p.content_desc ? -1 : i; }).filter(function (i) { return i > -1; })[0];
      if (blank != null) {
        msg('ntMsg', 'Enter a description.', 'err'); rows[blank].querySelector('.piece-desc textarea').focus(); return;
      }
    }
    if (scope !== 'internal' && !$('ntClient').value) {
      msg('ntMsg', scope === 'lead' ? 'Choose a lead.' : 'Choose a client.', 'err');
      $('ntClient').focus(); return;
    }
    if (scope === 'client' && !ntEng()) {
      msg('ntMsg', said(ntEngs ? 'month-not-confirmed' : 'no-month'), 'err'); return;
    }
    /* A date may go back as far as the setting allows (`task_past_days`,
       30; the user, 2026-11-10: last week's work is keyed in afterwards),
       and the three keep their order (draft before due, the post not before
       it); each caught on its own line. */
    var pastDays = Number(window.ADspaceMoney.setting('task_past_days'));
    if (!isFinite(pastDays) || pastDays < 0) pastDays = 0;
    var floorDay = CK.addDays(CK.today(), -pastDays);
    var DATE_WORD = { draft: 'Draft due', due: 'Due date', post: 'Post date' };
    for (var ri = 0; ri < rows.length; ri++) {
      var rv = ntRowVals(rows[ri]), bad = null, said2 = '';
      /* Every post its three dates (the user, 2026-10-09: "to curb
         delays"); the first one missing is named and focused. */
      ['draft', 'due', 'post'].some(function (k) {
        if (!rv[k]) { bad = k; said2 = said('dates-required', null, { piece: rows.length > 1 ? ri + 1 : null }); return true; }
        return false;
      });
      if (bad) { msg('ntMsg', said2, 'err'); rows[ri].querySelector('.piece-' + bad + ' input').focus(); return; }
      ['draft', 'due', 'post'].some(function (k) {
        if (rv[k] && rv[k] < floorDay) {
          bad = k;
          var whose = (rows.length > 1 ? 'Post ' + (ri + 1) + '\u2019s ' : '') + DATE_WORD[k];
          said2 = pastDays ? whose + ' is more than ' + pastDays + (pastDays === 1 ? ' day' : ' days') + ' ago. Choose a later date.'
            : whose + ' is in the past. Choose today or a later date.';
          return true;
        }
        return false;
      });
      if (!bad && rv.draft && rv.due && rv.draft >= rv.due) { bad = 'draft'; said2 = said('draft-not-before-final'); }
      if (!bad && rv.post && rv.due && rv.post < rv.due) { bad = 'post'; said2 = 'Choose a post date on or after the due date.'; }
      if (bad) { msg('ntMsg', said2, 'err'); rows[ri].querySelector('.piece-' + bad + ' input').focus(); return; }
    }
    var left = ntLeft();
    var retainers = pieces.filter(function (p) { return p.task_type === 'engagement'; }).length;
    if (left != null && retainers > left) {
      msg('ntMsg', said('plan-full', null, { planned: ntEng().planned_count, left: left }), 'err'); return;
    }
    /* The first post's person, priority and type also ride at the top, as
       a page from before sent them; each post's own stand over them. */
    var payload = {
      scope: scope,
      client_id: scope === 'internal' ? null : $('ntClient').value,
      task_type: pieces[0].task_type,
      owner_id: pieces[0].owner_id,
      priority_level: pieces[0].priority_level,
      code_period: scope === 'internal' ? null : $('ntPeriod').value || null,
      /* A client's deliverable joins the confirmed month it was made for. */
      engagement_id: scope === 'client' ? (ntEng() || {}).id || null : null,
      pieces: pieces
    };
    if (!ntKey) ntKey = 'nt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var btn = $('ntGo');
    btn.disabled = true;
    var fromClient = Boolean(ntPrefill);
    call('ops_create_pieces', { p_payload: payload, p_idem: ntKey }, 'ntMsg', function (d) {
      btn.disabled = false;
      ntKey = '';
      sheet('taskSheet', false);
      var made = (d && d.tasks) || [];
      /* Made from a client's month, the pieces take their place on that
         month rather than carrying the person off to My Work. */
      if (fromClient && cw.box && cw.client && cw.client.id === payload.client_id) { readClientWork(); return; }
      /* One task made joins the list behind its card (2026-10-27, WORK-1). */
      if (made.length === 1) { refreshOne(made[0].id); openTask(made[0].id, true); return; }
      var c = scope === 'internal' ? null : state.clients.filter(function (x) { return x.id === payload.client_id; })[0];
      msg('workMsg', made.length + ' tasks added' +
        (c ? ' for ' + clientName(c) + ', ' + monthWord(payload.code_period) : '') + '.', 'ok');
      load();
    }, function () { btn.disabled = false; });
  }

  function setCode(t, v, offerUndo) {
    var was = t.code;
    call('ops_set_code', { p_task: t.id, p_code: v, p_version: t.version }, 'dwMsg', function (d) {
      applyTask(d);
      readTask(t.id, function () {
        if (offerUndo && state.task && state.task.code !== was) {
          undoBar('Code changed to ' + state.task.code + '.', function () { setCode(state.task, was, false); }, $('dwMsg'));
        }
      });
    }, paintTask);
  }

  // ---- Duplicate, generate, repeat ---------------------------------------
  /* The content months a select offers: the one before this, this one and
     the six after, so work keyed in late and work planned ahead both fit. */
  function offeredMonths() {
    var now = CK.today(), months = [];
    for (var i = -1; i <= 6; i++) months.push(CK.addMonths(now, i));
    return months;
  }
  /* New month leaves out the months the client already holds (`taken`) and
     opens on this month where it is free, else the first free one: saved on
     a month held, it had written over that month's plan (2026-10-22, WRK-1). */
  function freeMonths(clientId) {
    var held = (cw.engs || []).filter(function (x) { return x.client_id === clientId; })
      .map(function (x) { return x.period; });
    return offeredMonths().filter(function (k) { return held.indexOf(k) < 0; });
  }
  function fillMonths(sel, chosen, taken) {
    var now = CK.today(), months = offeredMonths();
    if (taken) months = months.filter(function (k) { return taken.indexOf(k) < 0; });
    if (chosen && months.indexOf(chosen) < 0) months.unshift(chosen);
    var pick = chosen || monthKey(now.slice(0, 7));
    /* This month already held: the next month free, never the oldest
       offered (2026-10-27, WORK-2). */
    if (months.indexOf(pick) < 0) pick = months.filter(function (k) { return k > pick; })[0] || months[0];
    sel.innerHTML = months.map(function (k) {
      return '<option value="' + k + '"' + (k === pick ? ' selected' : '') + '>' + esc(monthWord(k)) + '</option>';
    }).join('');
  }

  /* DUPLICATE. A copy with a new code; the person says what else travels. */
  var dupKey = '';
  function openDup() {
    var t = state.task;
    if (!t || !may('ops', 'work')) return;
    dupKey = '';
    $('dupWhat').textContent = 'A copy of ' + (t.title || serialOf(t)) +
      ' will be created with a new code. Its history, time records and links stay with this task.';
    $('dupDesc').checked = true;
    $('dupDates').checked = false;
    $('dupPeople').checked = false;
    $('dupCodeRow').hidden = t.scope === 'internal';
    fillMonths($('dupPeriod'), t.code_period || null);
    $('dupWeek').value = String(t.code_week || weekOfDay(CK.today()));
    msg('dupMsg', '');
    sheet('dupSheet', true);
  }
  function doDup() {
    var t = state.task;
    if (!t) return;
    if (!dupKey) dupKey = 'dup-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var opts = {
      keep_desc: $('dupDesc').checked,
      copy_dates: $('dupDates').checked,
      copy_assignees: $('dupPeople').checked
    };
    if (t.scope !== 'internal') {
      opts.code_period = $('dupPeriod').value || null;
      opts.code_week = Number($('dupWeek').value) || null;
    }
    var btn = $('dupGo');
    btn.disabled = true;
    call('ops_duplicate_task', { p_task: t.id, p_opts: opts, p_idem: dupKey }, 'dupMsg', function (d) {
      btn.disabled = false;
      dupKey = '';
      sheet('dupSheet', false);
      refreshOne(d.id);
      openTask(d.id, true);
    }, function () { btn.disabled = false; });
  }

  /* A month takes tasks while it is open and its content meeting is set or
     marked not applicable: New task, repeats and the month's Add tasks ask
     the same question the database asks. */
  function monthOpen(e) {
    return Boolean(e && e.status !== 'completed' && e.status !== 'cancelled' && (e.meeting_at || e.meeting_na));
  }

  /* REPEAT. The rule that copies this task on each date. */
  function ruleWord(r) {
    if (!r) return '';
    var w = r.frequency === 'custom' ? 'Every ' + (r.interval_days || '?') + ' days'
          : r.frequency === 'weekly' ? 'Weekly'
          : 'Monthly' + (r.day_of_month ? ' on the ' + r.day_of_month + ordinal(r.day_of_month) : '');
    if (r.ends_on) w += ' until ' + niceDate(r.ends_on);
    else if (r.max_count) w += ', ' + r.max_count + ' times';
    if (r.generated_count) w += ' · ' + r.generated_count + ' made';
    /* The last time it could not make its task, as the morning notice
       names it (2026-10-18). */
    if (r.last_error) {
      var why = /\s/.test(r.last_error) ? r.last_error : said(r.last_error, state.task);
      w += ' · Could not be created: ' + String(why).replace(/^Refused:\s*/, '').replace(/\.+$/, '');
    }
    return w;
  }
  function ordinal(n) {
    n = Number(n) || 0;
    var s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
  }
  function openRec() {
    var t = state.task;
    if (!t || !may('ops', 'work')) return;
    var r = state.rule;
    $('recWhat').textContent = (r ? 'Repeating: ' + ruleWord(r).replace(/\.$/, '') + '.' : 'A copy will be made on each date with the same description, format and people.');
    $('recFreq').value = (r && r.frequency) || 'monthly';
    var day = r && r.day_of_month;
    if (!day && t.publish_at) { var m = /^\d{4}-\d{2}-(\d{2})/.exec(t.publish_at); day = m ? Math.min(28, Number(m[1])) : null; }
    $('recDay').value = day || '';
    $('recInterval').value = (r && r.interval_days) || '';
    $('recEnds').value = (r && r.ends_on) ? String(r.ends_on).slice(0, 10) : '';
    $('recMax').value = (r && r.max_count) || '';
    $('recWeek').value = (r && r.code_week) ? String(r.code_week) : '';
    $('recStop').hidden = !r;
    $('recGo').textContent = r ? 'Save' : 'Start repeating';
    recFreqChanged();
    msg('recMsg', '');
    sheet('recSheet', true);
  }
  function recFreqChanged() {
    var f = $('recFreq').value;
    $('recDayField').hidden = f !== 'monthly';
    $('recIntervalField').hidden = f !== 'custom';
  }
  function doRec() {
    var t = state.task;
    if (!t) return;
    var f = $('recFreq').value;
    if (f === 'custom' && !(Number($('recInterval').value) >= 1)) {
      msg('recMsg', said('interval-required'), 'err'); $('recInterval').focus(); return;
    }
    var payload = {
      frequency: f,
      day_of_month: f === 'monthly' ? (Number($('recDay').value) || null) : null,
      interval_days: f === 'custom' ? Number($('recInterval').value) : null,
      ends_on: $('recEnds').value || null,
      max_count: Number($('recMax').value) || null,
      code_week: Number($('recWeek').value) || null
    };
    var btn = $('recGo');
    btn.disabled = true;
    call('ops_set_recurring', { p_task: t.id, p_payload: payload }, 'recMsg', function () {
      btn.disabled = false;
      sheet('recSheet', false);
      readTask(t.id);
    }, function () { btn.disabled = false; });
  }
  function stopRec() {
    var t = state.task;
    if (!t) return;
    call('ops_set_recurring', { p_task: t.id, p_payload: { active: false } }, 'recMsg', function () {
      sheet('recSheet', false);
      readTask(t.id);
    });
  }

  // ---- The engagement: one client's work for one month -------------------
  /* The thirteen readiness questions, in the team's words, in the order the
     database seeds them. A key is stored; a word is read. */
  /* Two ticks (2026-09-24): the detailed checklists are the team's own
     forms, and the month records that each is done and who ticked it. */
  var CHECK_WORD = { onboarding: 'Onboarding Checklist', pre_ads: 'Pre-Advertising Checklist' };
  var CHECK_ORDER = ['onboarding', 'pre_ads'];
  var ENG_STATE = [
    ['planning', 'Planning', 'is-off'], ['ready', 'Ready', 'is-ok'],
    ['in_production', 'In production', 'is-warn'], ['closing', 'Ready to close', 'is-warn'],
    ['completed', 'Completed', 'is-ok'], ['cancelled', 'Cancelled', 'is-off']
  ];
  /* THE MONTH'S STAGE, worked out on every load from what is true of it,
     never set by hand (the user, 2026-09-27): Planning until its readiness
     is ticked and its meeting set (or not needed); Ready until the meeting
     has passed and the month holds a task; In production while any task is
     open; Ready to close once every task is finished and one is done.
     Completed and Cancelled are the team's decisions and are stored; a
     stored Ready or In production from before reads as open. */
  function engPhase(e, checks, n) {
    if (!e) return '';
    if (e.status === 'completed' || e.status === 'cancelled') return e.status;
    var mt = engMeeting(e);
    if (checks.length - checksDone(checks) || mt === 'none') return 'planning';
    if (mt === 'set' || !n || !n.live) return 'ready';
    return n.open ? 'in_production' : 'closing';
  }
  /* The month's tasks as the database counts them, over the whole month
     whoever is looking (`ops_engagement_counts`); a read it refuses falls
     back on the tasks this page holds. */
  function countsOf(r) {
    if (!r || r.error || !Array.isArray(r.data)) return null;
    var out = {};
    r.data.forEach(function (x) {
      out[x.engagement_id] = { live: Number(x.live) || 0, open: Number(x.open) || 0, done: Number(x.done) || 0,
        content: x.content == null ? null : Number(x.content) || 0 };
    });
    return out;
  }
  function countFor(e, counts, tasks) {
    if (counts && counts[e.id]) return counts[e.id];
    var mine = (tasks || []).filter(function (t) { return t.engagement_id === e.id && !t.cancelled_at; });
    return {
      live: mine.length,
      open: mine.filter(function (t) { return !t.completed_at; }).length,
      done: mine.filter(function (t) { return t.completed_at; }).length
    };
  }
  var CHANNEL_WORD = window.ADspaceWords.line.meetChannel;
  function wordOf(list, key) {
    var hit = list.filter(function (x) { return x[0] === key; })[0];
    return hit ? hit[1] : sentence(key);
  }
  function toneOf(list, key) {
    var hit = list.filter(function (x) { return x[0] === key; })[0];
    return hit ? hit[2] : '';
  }
  function checkWord(k) { return CHECK_WORD[k] || sentence(k); }
  function checksOf(e, all) {
    return (all || []).filter(function (x) { return x.engagement_id === e.id; })
      .sort(function (a, b) { return CHECK_ORDER.indexOf(a.key) - CHECK_ORDER.indexOf(b.key); });
  }
  function checksDone(list) {
    return list.filter(function (x) { return x.state === 'ready' || x.state === 'na'; }).length;
  }
  /* THE MONTH'S READINESS: one tick a checklist, the person who ticked it
     named under it by the database, and Not needed for a checklist this
     month does not use. Drawn on the month's card and in a task's next
     step alike, so the month is run from wherever somebody is. */
  function checksHtml(e, list, can) {
    /* Readiness is onboarding, held on a client's first month only: a later
       month carries no checks and draws nothing here. */
    if (!list || !list.length) return '';
    return '<div class="eng-checks">' +
      '<div class="eng-checkhead"><span>Checklists</span><span class="eng-checkcount">' +
        checksDone(list) + ' of ' + list.length + ' done</span></div>' +
      list.map(function (x) {
        var done = x.state === 'ready', na = x.state === 'na';
        var by = (done || na) && x.owner_id ? nameOf(x.owner_id) : '';
        var when = (done || na) && x.updated_at ? shortDate(x.updated_at) : '';
        var line = done ? 'Ticked' + (by ? ' by ' + by : '') + (when ? ' · ' + when : '')
          : na ? 'Not needed' + (by ? ' · ' + by : '') + (when ? ' · ' + when : '') : '';
        return '<div class="mcheck' + (done ? ' is-done' : na ? ' is-na' : '') + '" data-key="' + esc(x.key) + '">' +
          /* The tick is the checklist's sign-off on the client's record
             (2026-10-15): the row opens it, and Not needed stays here. */
          '<span class="tcheck' + (done ? ' is-done' : '') + '" aria-hidden="true"></span>' +
          '<span class="mcheck-lab"><span>' + esc(checkWord(x.key)) + '</span>' +
            (line ? '<small>' + esc(line.replace(/^Ticked/, 'Signed off')) + '</small>' : '') + '</span>' +
          (can && !done
            ? '<button class="btn-quiet btn-sm mcheck-na" type="button" data-a="na">' + (na ? 'Needed' : 'Not needed') + '</button>'
            : '') +
          (e.client_id && !na && may('clients.checklists', 'view')
            ? '<button class="btn btn-sm mcheck-open" type="button" data-a="open" aria-label="Open ' + esc(checkWord(x.key)) + '">Open' + CHEV_S + '</button>'
            : '') +
        '</div>';
      }).join('') +
    '</div>';
  }
  /* A tick is sent on the press and the list repainted from the answer. */
  function wireChecks(root, e, sayIn, after) {
    Array.prototype.forEach.call(root.querySelectorAll('.mcheck'), function (row) {
      var key = row.getAttribute('data-key');
      var cur = row.classList.contains('is-done') ? 'ready' : row.classList.contains('is-na') ? 'na' : 'not_started';
      var send = function (to, btn) {
        if (btn) btn.disabled = true;
        call2('ops_engagement_set_check', { p_engagement: e.id, p_key: key, p_state: to }, sayIn, function (d) {
          after((d && d.checks) || []);
        }, function () { if (btn) btn.disabled = false; });
      };
      var op = row.querySelector('[data-a="open"]');
      if (op) op.addEventListener('click', function () {
        /* The client's address is its slug, as every other link writes it. */
        var c0 = (state.clients || []).filter(function (c) { return c.id === e.client_id; })[0] ||
          (e.clients && e.clients.slug ? e.clients : null);
        history.replaceState(null, '', '/admin/?s=clients&client=' + encodeURIComponent((c0 && c0.slug) || e.client_id) +
          '&tab=checklists&list=' + encodeURIComponent(key));
        if (bridge.show) bridge.show('clients');
      });
      var na = row.querySelector('[data-a="na"]');
      if (na) na.addEventListener('click', function () { send(cur === 'na' ? 'not_started' : 'na', na); });
    });
  }
  /* What the engagement is waiting on, in one line. */
  function meetingWord(e) {
    if (!e) return '';
    if (e.meeting_na) return 'No meeting this month';
    if (!e.meeting_at) return 'Not scheduled';
    var when = niceTime(e.meeting_at);
    return when + (e.meeting_channel ? ' · ' + (CHANNEL_WORD[e.meeting_channel] || sentence(e.meeting_channel)) : '') +
      (e.meeting_owner_id ? ' · ' + nameOf(e.meeting_owner_id) : '');
  }
  /* 11:30am, the way the message to a client writes a time. */
  function clock(v) {
    var p = CK.parts(v);
    if (!p) return '';
    var h = p.h, m = p.mi;
    return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
  }
  /* THE MESSAGE TO THE CLIENT, in the team's own template, filled from the
     month: the date, the time it starts and ends, the content month it is
     about, where it is held and the link. Written here and nowhere else, so
     the card and the task step copy the same words. */
  /* The message is the team's words (Settings, Templates, Meeting message;
     2026-10-29, `meeting_message_template`), read once a visit; these, the
     migration's seed, stand in until it answers or where the database has
     none. A line whose word in braces has no value is left out, and so is
     a heading left with nothing under it. */
  var MEET_MSG = 'Meeting Schedule {meeting}\n\nDate \u65e5\u671f: {date}\nTime \u65f6\u95f4: {time}\n\n' +
    'Meeting Agenda \u8bae\u7a0b:\n\u2022  {month} Content Discussion \u5185\u5bb9\u8ba8\u8bba\n\nChannel \u4f1a\u8bae\u65b9\u5f0f:\n{channel}\nLink \u94fe\u63a5: {link}';
  var meetMsg = { body: null, asked: false, by: null, at: null };
  function readMeetMsg(then) {
    meetMsg.asked = true;
    return db.rpc('meeting_message_get').then(function (r) {
      var d = r && r.data;
      if (!r.error && d && d.ok && d.body) { meetMsg.body = d.body; meetMsg.by = d.updated_by || null; meetMsg.at = d.updated_at || null; }
      if (then) then(r.error ? { error: 'db', message: r.error.message } : d || {});
    }).catch(function (e) { if (then) then({ error: 'db', message: (e && e.message) || '' }); });
  }
  var MEET_FIELDS = ['meeting', 'date', 'time', 'month', 'channel', 'link'];
  function fillMessage(body, v) {
    var WORD = /\{\s*([a-z]+)\s*\}/gi;
    var lines = String(body).split('\n').filter(function (l) {
      var empty = false;
      l.replace(WORD, function (m, k) { k = k.toLowerCase(); if (Object.prototype.hasOwnProperty.call(v, k) && !v[k]) empty = true; return m; });
      return !empty;
    }).map(function (l) {
      return l.replace(WORD, function (m, k) { k = k.toLowerCase(); return Object.prototype.hasOwnProperty.call(v, k) ? v[k] : m; });
    });
    var kept = lines.filter(function (l, i) { return !(/:\s*$/.test(l) && (i === lines.length - 1 || !lines[i + 1].trim())); });
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function clientMessage(e) {
    if (!e || !e.meeting_at || e.meeting_na) return '';
    return meetingMessage({ at: e.meeting_at, minutes: e.meeting_minutes, online: e.meeting_channel !== 'onsite',
      month: monthWord(e.period),
      channel: e.meeting_channel ? CHANNEL_WORD[e.meeting_channel] || sentence(e.meeting_channel) : '',
      link: e.meeting_channel && e.meeting_link ? e.meeting_link : '' });
  }
  /* The one message for a meeting, the month's or one booked under a
     client's Calls and visits (2026-10-31): a field with no value leaves
     its line out, so a meeting outside a month carries no agenda. */
  function meetingMessage(o) {
    if (!o || !o.at) return '';
    if (!meetMsg.asked) readMeetMsg();
    var at = new Date(o.at);
    var end = new Date(at.getTime() + (Number(o.minutes) || 30) * 60000);
    return fillMessage(meetMsg.body || MEET_MSG, {
      meeting: o.online ? '\u7ebf\u4e0a\u4f1a\u8bae' : '\u4f1a\u8bae',
      date: CK.day(at).split('-').reverse().join('/'),
      time: clock(at) + ' \u2013 ' + clock(end),
      month: o.month || '', channel: o.channel || '', link: o.link || ''
    });
  }
  /* Settings, Templates: Meeting message (`team.settings`). */
  var MEET_SAID = { denied: 'You do not have permission to change business settings. Please ask an admin.', 'bad-body': 'Enter a message of 2 to 3,000 characters.',
    'no-date': 'Include {date} in the message.' };
  function meetMessageLine() {
    return new Promise(function (ok, no) {
      readMeetMsg(function (d) {
        if (d.error) { no(new Error(d.error)); return; }
        ok(meetMsg.by ? 'Changed ' + CK.date(meetMsg.at) + ' by ' + meetMsg.by : 'Standard wording');
      });
    });
  }
  function openMeetMessage(btn, say) {
    readMeetMsg(function (d) {
      if (d.error) { if (say) say(/function|schema cache/i.test(d.message || '') ? window.ADspaceWords.line.notYet : MEET_SAID[d.error] || d.error, 'err'); return; }
      window.ADspaceConfirm.ask({
        title: 'Meeting message', go: 'Save', wait: true,
        body: 'Fields: {meeting}, {date}, {time}, {month}, {channel}, {link}. A line whose field has no value is left out.',
        fields: [{ name: 'body', label: 'Message', rows: 12, value: meetMsg.body || MEET_MSG }],
        check: function (v) {
          var text = String(v.body || '');
          if (!/\{\s*date\s*\}/i.test(text)) return MEET_SAID['no-date'];
          /* A field the message cannot fill would reach the client as typed
             ({client}, a misspelt {chanel}; review 2026-10-29, 10). */
          var odd = (text.match(/\{\s*([^{}]*?)\s*\}/g) || []).filter(function (m) {
            return MEET_FIELDS.indexOf(m.replace(/[{}\s]/g, '').toLowerCase()) < 0;
          })[0];
          return odd ? window.ADspaceWords.line.unknownField(odd, MEET_FIELDS) : '';
        }
      }, function (v) {
        return db.rpc('meeting_message_save', { p_body: String(v.body || '').trim() }).then(function (r) {
          if (r.error) return /function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message;
          if (r.data && r.data.error === 'unknown-field') return window.ADspaceWords.line.unknownField(r.data.field, r.data.fields);
          if (r.data && r.data.error) return MEET_SAID[r.data.error] || r.data.error;
          meetMsg.body = String(v.body || '').replace(/\r/g, '').trim();
          if (say) say('Saved.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    });
  }
  /* The content meeting as it is drawn on the month's card and in a task's
     next step: when and where, the link once there is one, the button that
     books Google Meet on the shared calendar, and the message to the client
     with its Copy. */
  function meetHtml(e, can) {
    var set = e.meeting_at && !e.meeting_na;
    var bookable = can && set && e.meeting_channel === 'google_meet' && !e.meeting_link;
    /* One grid of rows, each a label, its value and the row's own controls
       at the right edge. On a narrow card the label and the controls share
       the first line and the value takes the full width under them, so no
       button is ever left alone on a line of its own. */
    return '<div class="eng-facts">' +
      /* "Meeting": the card is the content month already, and the longer
         label wrapped to two lines beside two buttons on a phone. */
      '<div class="eng-row eng-meet"><span class="eng-lab">Meeting</span>' +
        /* The meeting is changed where it is read, its pen beside it, as
           Runs and Reports are (2026-11-15, the user: the card was hard to
           read with Change at the far edge). */
        '<span class="eng-val eng-meetword">' + (can && (e.meeting_at || e.meeting_na)
          ? '<button class="tdate" type="button" data-a="meet" aria-label="' + esc('Meeting, ' + meetingWord(e) + '. Change') + '">' + esc(meetingWord(e)) + PEN_SVG + '</button>'
          : esc(meetingWord(e))) + '</span>' +
        (can && (bookable || !(e.meeting_at || e.meeting_na)) ? '<span class="eng-meetacts">' +
          (bookable ? '<button class="btn btn-sm" data-a="book" data-gate="meet" type="button">Create Google Meet</button>' : '') +
          (e.meeting_at || e.meeting_na ? '' : '<button class="btn btn-sm" data-a="meet" type="button">Set meeting</button>') +
        '</span>' : '') +
      '</div>' +
      (set && e.meeting_link
        ? '<div class="eng-row eng-meetlink"><span class="eng-lab">Link</span>' +
            '<span class="eng-val"><a class="plink" href="' + esc(e.meeting_link) + '" target="_blank" rel="noopener">' +
              '<span class="plink-text">' + esc(e.meeting_link.replace(/^https:\/\//, '')) + '</span></a></span>' +
            /* A Google Meet is deleted from its own row (2026-10-12): the
               event leaves the shared calendar and the link goes; the date
               and time stay, so Create Google Meet books a new one. A Zoom
               or Teams link is changed in the meeting's sheet. */
            (can && isMeetLink(e.meeting_link) ? '<span class="eng-meetacts">' + itemMenu('the Google Meet', [['delmeet', 'Delete', true]]) + '</span>' : '') +
          '</div>'
        : '') +
      (set
        ? '<div class="eng-meetmsg"><div class="eng-row eng-meetmsg-head"><span class="eng-lab">Message to client</span>' +
            '<span class="eng-meetacts">' +
              '<button class="btn btn-quiet btn-sm" data-a="msgshow" type="button" aria-expanded="false">Show</button>' +
              '<button class="btn btn-sm" data-a="msgcopy" type="button"><span>Copy</span></button>' +
            '</span></div>' +
            '<pre class="eng-meetmsg-text" hidden>' + esc(clientMessage(e)) + '</pre></div>'
        : '') +
      '</div>' +
      (meetWarn && meetWarn.id === e.id ? '<div class="msg warn eng-meetwarn">' + esc(meetWarn.text) + '</div>' : '');
  }
  function isMeetLink(u) { return /^https:\/\/meet\.google\.com\//i.test(String(u || '')); }
  function wireMeet(root, e, sayIn, open, after) {
    var mb = root.querySelector('[data-a="meet"]');
    if (mb) mb.addEventListener('click', open);
    var say = function (d) {
      if (typeof sayIn === 'string') { msg(sayIn, meetSaid(d), 'warn'); return; }
      var m = sayIn && sayIn.querySelector('[data-a="msg"]');
      if (m) { m.textContent = meetSaid(d); m.className = 'msg warn'; }
    };
    var lr = root.querySelector('.eng-meetlink');
    if (lr && lr.querySelector('.kmenu-btn')) wireItemMenu(lr, function (k) {
      if (k !== 'delmeet') return;
      meetWarn = null;
      window.ADspaceConfirm.ask({
        title: 'Delete Google Meet',
        body: (e.meeting_event_id
          ? 'The event will be deleted from the shared calendar and its link will stop working.'
          : 'The link will be removed from the month.') + ' The meeting will keep its date and time. This cannot be undone.',
        go: 'Delete', tone: 'danger', wait: true
      }, function () {
        return new Promise(function (res) {
          meetCall(e, 'delete', function (d) {
            if (d && !d.error) { res(''); after(); return; }
            res(meetSaid(d));
          });
        });
      });
    });
    var bk = root.querySelector('[data-a="book"]');
    if (bk) bk.addEventListener('click', function () {
      meetWarn = null;
      bk.disabled = true;
      bk.textContent = 'Booking';
      meetCall(e, 'create', function (d) {
        if (d && !d.error) { after(); return; }
        bk.disabled = false;
        bk.textContent = 'Create Google Meet';
        say(d);
      });
    });
    var sh = root.querySelector('[data-a="msgshow"]');
    var pre = root.querySelector('.eng-meetmsg-text');
    if (sh && pre) sh.addEventListener('click', function () {
      /* The team's words may have arrived after the card was drawn. */
      if (pre.hidden) pre.textContent = clientMessage(e);
      pre.hidden = !pre.hidden;
      sh.textContent = pre.hidden ? 'Show' : 'Hide';
      sh.setAttribute('aria-expanded', String(!pre.hidden));
    });
    var cp = root.querySelector('[data-a="msgcopy"]');
    if (cp) cp.addEventListener('click', function () {
      window.ADspaceAdmin.waCopy(cp, clientMessage(e), { purpose: 'meeting', client: e.client_id });
    });
  }

  /* THE CLIENT RECORD'S WORK PANE. The client's tasks by month, each month
     under its engagement record, drawn by this script because the words, the
     gates and the sheets are My Work's. Reads its own rows: a client record
     is opened for one client, and the queue's read is for a person. */
  var cw = { box: null, client: null, tasks: [], engs: [], checks: [], counts: null, owners: {}, ownerIds: {},
             find: '', status: 'open', period: '', who: '' };
  /* BY CLIENT. A client's months, their meetings and their tasks live in
     My Work, where the work is done; the client record keeps what the client
     is sold and sent (the user, 2026-09-25). One client at a time, chosen at
     the top of the view, because a month card carries its meeting, its
     readiness ticks and its tasks, and thirty of those at once is a page
     nobody reads. The choice travels in the address and is remembered in
     this browser. */
  function paintClients(force) {
    placeMore(false);
    var box = $('workClients');
    if (!box) return;
    if (!state.workflows.length && !state.clientsTried) {
      state.clientsTried = true;
      UI.skeleton(box, 4);
      loadCatalogue(function () { paintClients(true); });
      return;
    }
    var list = clientsFor('client', false);
    var kept = '';
    try { kept = localStorage.getItem('adspace-work-client') || ''; } catch (e) {}
    var want = state.wcWant || (state.wclient && state.wclient.id) || kept;
    var pick = list.filter(function (c) { return c.slug === want || c.id === want; })[0] || list[0] || null;
    state.wcWant = null;
    if (!pick) { UI.emptyLine(box, 'No active clients.'); return; }
    if (!force && box.__for === pick.id && $('workClientPane')) { placeMore(true); return; }
    state.wclient = pick;
    box.__for = pick.id;
    try { localStorage.setItem('adspace-work-client', pick.id); } catch (e) {}
    /* One bar, as every view has (2026-10-22, WRK-M1): the views, the
       client (a view of the page, so never a filter: it stays in the bar on
       a phone too), the search, Filters, the count, the section's ⋯, New
       month and Add task. No label and no heading: the tab names the view
       and the select names the client. */
    var canWork = may('ops', 'work');
    box.innerHTML =
      '<div class="cmdbar cwbar">' +
        '<span class="cw-client"><select class="select select-sm" id="workClient" aria-label="Client" data-nofilter>' +
          list.map(function (c) {
            return '<option value="' + esc(c.id) + '"' + (c.id === pick.id ? ' selected' : '') + '>' + esc(clientName(c)) +
              (c.stage === 'paused' ? ' (paused)' : '') + '</option>';
          }).join('') + '</select></span>' +
        '<span class="cmdbar-find">' + window.ADspaceIcons.glyph('search') +
          '<input class="input input-sm" id="cwFind" type="search" placeholder="Search tasks" aria-label="Search tasks" autocomplete="off"></span>' +
        '<select class="select select-sm" id="cwStatus" aria-label="Filter by status">' +
          '<option value="open">Open</option><option value="active">In progress</option>' +
          '<option value="internal_review">AQC review</option><option value="client_review">Client review</option>' +
          '<option value="late">Late</option><option value="done">Completed</option><option value="">All tasks</option>' +
        '</select>' +
        '<select class="select select-sm" id="cwPeriod" aria-label="Filter by month"><option value="">All months</option></select>' +
        '<select class="select select-sm" id="cwWho" aria-label="Filter by person"><option value="">All people</option></select>' +
        '<span class="cmdbar-end"><span class="cmdbar-quiet"><span class="cmdbar-count" id="cwCount"></span></span>' +
          '<span class="cmdbar-acts">' +
          (canWork
            ? '<span class="cw-eng"><button class="btn btn-sm" id="cwEng" type="button" hidden>New month</button></span>' +
              '<button class="btn btn-sm btn-primary" id="cwNew" type="button">' +
                window.ADspaceIcons.glyph('plus') + 'Add task</button>'
            : '') +
          '</span></span>' +
      '</div>' +
      '<div class="msg" id="cwMsg"></div>' +
      '<div id="workClientPane"></div>';
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.wire();
    placeMore(true);
    $('workClient').addEventListener('change', function () {
      state.wcWant = this.value;
      paintClients(true);
    });
    $('cwFind').addEventListener('input', function () {
      var v = String(this.value || '').trim().toLowerCase();
      if (v === cw.find) return;
      cw.find = v; paintClientList();
    });
    $('cwStatus').addEventListener('change', function () { cw.status = this.value; paintClientList(); });
    $('cwPeriod').addEventListener('change', function () { cw.period = this.value; paintClientList(); });
    $('cwWho').addEventListener('change', function () { cw.who = this.value; paintClientList(); });
    if ($('cwNew')) $('cwNew').addEventListener('click', function () { openNew({ client: cw.client }); });
    if ($('cwEng')) $('cwEng').addEventListener('click', function () { openEng(null, cw.client); });
    clientWork($('workClientPane'), pick);
    if (bridge.setUrl) bridge.setUrl();
  }
  function clientWork(box, client) {
    if (!box || !client) return;
    cw.box = box; cw.client = client;
    cw.find = ''; cw.status = 'open'; cw.period = ''; cw.who = '';
    UI.skeleton(box, 4);
    var ready = function () { readClientWork(); };
    if (!state.workflows.length) loadCatalogue(ready); else ready();
  }
  function readClientWork() {
    var box = cw.box, c = cw.client;
    Promise.all([
      db.from('ops_tasks').select('*, clients(name, slug)').eq('client_id', c.id).is('archived_at', null)
        .order('code_period', { ascending: false, nullsFirst: false })
        .order('current_final_due_at', { ascending: true, nullsFirst: false }).limit(600),
      db.from('ops_engagements').select('*, client_services!ops_engagements_service_line_id_fkey(label)').eq('client_id', c.id).order('period', { ascending: false })
    ]).then(function (r) {
      var bad = (r[0] && r[0].error) || (r[1] && r[1].error);
      if (bad) { UI.failLine(box, 'This client\'s work', bad.message, readClientWork); return; }
      var tasks = (r[0] && r[0].data) || [];
      /* Who owns this client's tasks, read for those tasks alone (see
         `readOwners`); a refusal fails the view, never draws it unowned. */
      return readOwners(tasks).then(function (o) {
        if (o.error) { UI.failLine(box, 'This client\'s work', o.error.message, readClientWork); return; }
        cw.tasks = tasks;
        cw.engs = (r[1] && r[1].data) || [];
        cw.owners = {}; cw.ownerIds = {};
        o.data.forEach(function (a) {
          if (a.responsibility !== 'owner') return;
          cw.owners[a.task_id] = (a.team_members && a.team_members.name) || '';
          cw.ownerIds[a.task_id] = a.team_member_id;
        });
        var ids = cw.engs.map(function (e) { return e.id; });
        if (!ids.length) { cw.checks = []; cw.counts = {}; cw.inv = null; paintClientWork(); return; }
        /* A month's invoice in Bukku from its 1st (the content loop, phase 3):
           read once for the client, at Clients: Billing View alone. */
        var invNow = window.ADspaceClock.today().slice(0, 7);
        var wantInv = may('clients.billing', 'view') && (!bridge.moduleOn || bridge.moduleOn('bukku')) && cw.engs.some(function (e) { return e.status !== 'cancelled' && String(e.period) <= invNow; });
        return Promise.all([
          db.from('ops_engagement_checks').select('*').in('engagement_id', ids),
          db.rpc('ops_engagement_counts', { p_engagements: ids }),
          wantInv ? db.rpc('ops_month_invoices_of', { p_client: c.id }) : Promise.resolve(null)
        ]).then(function (q) {
          cw.checks = (q[0] && !q[0].error && q[0].data) || [];
          cw.counts = countsOf(q[1]);
          cw.inv = invOf(q[2], wantInv);
          paintClientWork();
        }).catch(function () { cw.checks = []; cw.counts = null; paintClientWork(); });
      });
    }).catch(function (e) {
      UI.failLine(box, 'This client\'s work', (e && e.message) || String(e), readClientWork);
    });
  }
  function cwPeriodOf(t) {
    return t.code_period || (t.current_final_due_at ? String(t.current_final_due_at).slice(0, 7) : '') || 'none';
  }
  function cwMatches(t) {
    if (cw.period && cwPeriodOf(t) !== cw.period) return false;
    if (cw.who && cw.ownerIds[t.id] !== cw.who) return false;
    var s = stageOf(t);
    if (cw.status === 'open' && isFinished(t)) return false;
    if (cw.status === 'done' && !isFinished(t)) return false;
    if (cw.status === 'late' && !isLate(t)) return false;
    if (cw.status === 'client_review' && !(s && s.stage_group === 'client_review')) return false;
    if (cw.status === 'internal_review' && !(s && s.stage_group === 'internal_review')) return false;
    if (cw.status === 'active' && !(s && s.is_active_work)) return false;
    if (cw.find) {
      var hay = [t.title, t.code, t.content_desc, formatWord(t), cw.owners[t.id], serialOf(t), stageLabel(t)].join(' ').toLowerCase();
      if (hay.indexOf(cw.find) < 0 && hay.indexOf('#' + cw.find) < 0) return false;
    }
    return true;
  }
  function paintClientWork() {
    var box = cw.box, c = cw.client;
    if (!box) return;
    var canWork = may('ops', 'work');
    /* The periods on the page: every engagement's month and every task's,
       newest first, so the select offers only months that hold something. */
    var periods = {};
    cw.engs.forEach(function (e) { periods[e.period] = 1; });
    cw.tasks.forEach(function (t) { periods[cwPeriodOf(t)] = 1; });
    var months = Object.keys(periods).filter(function (k) { return k !== 'none'; }).sort().reverse();
    var owners = {};
    cw.tasks.forEach(function (t) { if (cw.ownerIds[t.id]) owners[cw.ownerIds[t.id]] = cw.owners[t.id]; });
    var ownerList = Object.keys(owners).map(function (id) {
      var m = state.members.filter(function (x) { return x.id === id; })[0];
      return { id: id, name: owners[id], staff_code: m && m.staff_code };
    }).sort(F.byStaff);

    /* The bar is drawn once a client (paintClients); what it offers is
       filled here from the client's months and owners. */
    var per = $('cwPeriod'), who = $('cwWho');
    if (per) per.innerHTML = '<option value="">All months</option>' +
      months.map(function (k) { return '<option value="' + k + '">' + esc(monthWord(k)) + '</option>'; }).join('');
    if (who) who.innerHTML = '<option value="">All people</option>' +
      ownerList.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(person(m)) + '</option>'; }).join('');
    if ($('cwFind')) $('cwFind').value = cw.find;
    if ($('cwStatus')) $('cwStatus').value = cw.status;
    if (per) per.value = cw.period;
    if (who) who.value = cw.who;
    var eb = $('cwEng');
    if (eb) eb.hidden = !canWork || !freeMonths(c.id).length;
    syncNewMonth();
    if (state.newMonthWant) {
      state.newMonthWant = false;
      if (canWork && freeMonths(c.id).length) setTimeout(function () { openEng(null, c); }, 0);
    }
    box.innerHTML = '<div id="cwList" data-narrow="860"></div>';
    if (UI.fit) UI.fit('#cwList');
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
    paintClientList();
  }
  function paintClientList() {
    var list = $('cwList'), c = cw.client;
    if (!list) return;
    var rows = cw.tasks.filter(cwMatches);
    var count = $('cwCount');
    if (count) {
      /* Open is the view's default, so it is counted whole: a fraction only
         once somebody filters (2026-10-22, WRK-9). */
      var base = cw.status === 'open' ? cw.tasks.filter(function (t) { return !isFinished(t); }) : cw.tasks;
      count.textContent = !cw.tasks.length ? ''
        : rows.length === base.length ? rows.length + (rows.length === 1 ? ' task' : ' tasks')
        : rows.length + ' of ' + base.length;
    }
    list.innerHTML = '';
    /* A month is a card: the engagement's own facts at its head where one
       exists, the month's tasks under it. Newest month first, this month
       open, the rest shut, because a year of months is a page nobody
       scrolls. Tasks with no month go last under their own heading. */
    var by = {};
    rows.forEach(function (t) {
      var k = cwPeriodOf(t);
      (by[k] = by[k] || []).push(t);
    });
    var keys = Object.keys(by);
    cw.engs.forEach(function (e) {
      if (!cw.period || cw.period === e.period) { if (keys.indexOf(e.period) < 0) { keys.push(e.period); by[e.period] = []; } }
    });
    keys = keys.filter(function (k) { return k !== 'none'; }).sort().reverse().concat(by.none ? ['none'] : []);
    if (!keys.length) {
      UI.emptyLine(list, cw.tasks.length ? 'No matches.' : 'No tasks.',
        cw.tasks.length ? 'Clear filters' : (may('ops', 'work') ? 'Add task' : ''),
        cw.tasks.length
          ? function () { cw.find = ''; cw.status = 'open'; cw.period = ''; cw.who = ''; paintClientWork(); }
          : function () { openNew({ client: c }); });
      return;
    }
    var thisMonth = monthKey(new Date());
    keys.forEach(function (k) {
      var eng = cw.engs.filter(function (e) { return e.period === k; })[0] || null;
      var trs = (by[k] || []).slice().sort(byPriority);
      var late = trs.filter(isLate).length;
      var open = trs.filter(function (t) { return !isFinished(t); }).length;
      var ph = eng ? engPhase(eng, checksOf(eng, cw.checks), countFor(eng, cw.counts, cw.tasks)) : '';
      var card = GRP.section({
        route: 'cwork', key: k, name: k === 'none' ? 'No month' : monthWord(k),
        count: trs.length,
        marks: (eng ? '<span class="tone eng-mark ' + toneOf(ENG_STATE, ph) + '">' + esc(wordOf(ENG_STATE, ph)) + '</span>' : '') +
               (late ? '<span class="tone is-danger">' + late + ' late</span>' : ''),
        /* Open: this month, a month still being worked, a month still being
           planned (no tasks yet is exactly when its meeting is set), a month
           asking to be closed, and a month somebody filtered to, which is the
           only card on the page. */
        shut: cw.period === k ? false
          : GRP.shut('cwork', k, k !== thisMonth && !(eng && eng.status !== 'completed' && (open || !trs.length || ph === 'closing')), false),
        table: function () {
          var wrap = document.createElement('div');
          if (eng) wrap.appendChild(engCard(eng));
          if (trs.length) {
            var table = GRP.table('svc-row task-row', ['', 'Task', 'Assigned to', 'Due', 'Stage', '']);
            GRP.more(table, trs, 30, 'tasks', function (t) { return rowOf(t, true); });
            wrap.appendChild(table);
          } else if (eng) {
            /* The filter hid them, which is not the month having none: a
               month whose tasks are all finished read "No tasks this month"
               under the Open filter. */
            var line = document.createElement('div');
            var held = cw.tasks.filter(function (t) { return cwPeriodOf(t) === k; }).length;
            if (held) {
              UI.emptyLine(line, 'No matches.', 'Show all',
                function () { cw.find = ''; cw.status = ''; cw.who = ''; paintClientWork(); });
            } else {
              UI.emptyLine(line, 'No tasks this month.', may('ops', 'work') ? 'Add task' : '',
                function () { openNew({ client: c, period: k, engagement: eng }); });
            }
            wrap.appendChild(line);
          }
          return wrap;
        }
      });
      list.appendChild(card);
    });
  }

  /* THE ENGAGEMENT CARD: the month's facts, the meeting, the readiness
     list. Everything in it is a control where the person may work the
     section and a fact where they may not. */
  function lastMonthRows(e) {
    var m = /^(\d{4})-(\d{2})/.exec(e.period || '');
    if (!m) return '';
    var prev = CK.addMonths(m[1] + '-' + m[2], -1);
    var done = cw.tasks.filter(function (t) { return cwPeriodOf(t) === prev && t.result_views != null; })
      .sort(function (a, b) { return b.result_views - a.result_views; });
    if (!done.length) return '';
    var line = function (t) {
      return '<span class="eng-post">' + esc([t.code || serialOf(t), formatWord(t)].filter(Boolean).join(' · ')) +
        ' <span class="eng-fig">' + esc(numWord(t.result_views) + ' views') + '</span></span>';
    };
    var best = done.slice(0, 3), rest = done.slice(3), weak = rest.slice(-3).reverse();
    return '<div class="eng-row eng-results"><span class="eng-lab">Best in ' + esc(monthWord(prev)) + '</span>' +
        '<span class="eng-val">' + best.map(line).join('') + '</span></div>' +
      (weak.length ? '<div class="eng-row eng-results"><span class="eng-lab">Weakest in ' + esc(monthWord(prev)) + '</span>' +
        '<span class="eng-val">' + weak.map(line).join('') + '</span></div>' : '');
  }
  function engShut(e) { return e.status === 'completed' || e.status === 'cancelled'; }
  function engReportsWord(e) {
    var reps = (e.reports || []).filter(function (k) { return REPORT_WORD[k]; });
    return reps.length ? reps.map(function (k) { return REPORT_WORD[k]; }).join(' · ') : 'None';
  }
  /* What a month owes in reports, as one of four answers (the user,
     2026-11-03: a client taking content alone is given no report). None is
     an answer, never a gap. */
  var REPORT_PICK = [['social', 'Accounts'], ['ads', 'Advertising'], ['both', 'Both'], ['none', 'None']];
  function repsPick(r) {
    r = r || [];
    var so = r.indexOf('social') > -1, ad = r.indexOf('ads') > -1;
    return so && ad ? 'both' : so ? 'social' : ad ? 'ads' : 'none';
  }
  function repsOf(v) { return v === 'both' ? ['social', 'ads'] : v === 'social' || v === 'ads' ? [v] : []; }
  /* A fact on the card, its pen beside it where it may be changed. */
  function engValue(words, edit, key, name) {
    var word = esc(words);
    return edit
      ? '<button class="tdate" type="button" data-a="eng-' + key + '" aria-label="' + esc(name + ', ' + words + '. Change') + '">' + word + PEN_SVG + '</button>'
      : word;
  }
  /* One fact of the month changed alone: the month as read, with that one
     value moved, through the same save as Edit. */
  function saveEngFact(e, el, change) {
    var payload = {
      client_id: e.client_id, period: e.period, manager_id: e.manager_id || null,
      planned_count: Number(e.planned_count) || 0, drive_url: e.drive_url || '',
      start_day: Number(e.start_day) || 1, reports: (e.reports || []).slice()
    };
    Object.keys(change).forEach(function (k) { payload[k] = change[k]; });
    var box = el.querySelector('[data-a="msg"]');
    var said = function (t, tone) { if (box) { box.textContent = t; box.className = 'msg' + (tone ? ' ' + tone : ''); } };
    db.rpc('ops_engagement_upsert', { p_payload: payload }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        said(r.error ? ((r.error && r.error.message) || 'Not saved.') : (SAID[d.error] || d.message || 'Not saved.'), 'err');
        return;
      }
      calStale();
      readClientWork();
    }).catch(function (x) { said((x && x.message) || String(x), 'err'); });
  }
  function engFactEdit(e, el, which) {
    if (which === 'runs') {
      var day = Number(e.start_day) || 1;
      ADspaceConfirm.ask({
        title: 'When ' + monthWord(e.period) + ' runs', go: 'Save',
        field: { name: 'day', label: 'Starts on', value: String(day),
          choices: Array.apply(null, Array(28)).map(function (x, i) { return [String(i + 1), (i + 1) + ordinal(i + 1) + ' of the month']; }) }
      }, function (v) {
        var n = Number(v.day) || 1;
        if (n !== day) saveEngFact(e, el, { start_day: n });
      });
      return;
    }
    var was = repsPick(e.reports);
    ADspaceConfirm.ask({
      title: 'Reports for ' + monthWord(e.period), go: 'Save',
      field: { name: 'reports', label: 'Reports', choices: REPORT_PICK, seg: true, value: was }
    }, function (v) {
      if (!v.reports || v.reports === was) return;
      saveEngFact(e, el, { reports: repsOf(v.reports) });
    });
  }
  function engCard(e) {
    var can = may('ops', 'work');
    var el = document.createElement('section');
    el.className = 'engcard';
    el.setAttribute('data-eng', e.id);
    var checks = checksOf(e, cw.checks);
    var facts = [
    /* Each fact's value is drawn as HTML: words are escaped here, and the
       folder is a link only on https (audit M3, M4, 2026-10-17). */
      ['Manager', esc(nameOf(e.manager_id))],
      ['Planned', e.planned_count ? esc(e.planned_count + (e.planned_count === 1 ? ' post' : ' posts')) : ''],
      /* When the month runs and which reports it owes, read on the card and
         changed where they are read (2026-11-02, the user: a month starting
         on the 9th went unseen until a report asked for 9 Oct to 8 Nov). */
      ['Period', engValue(spanDates(monthSpanOf(e)) + ' ' + e.period.slice(0, 4), can && !engShut(e), 'runs', 'Period')],
      ['Reports', engValue(engReportsWord(e), can && !engShut(e), 'reports', 'Reports')],
      /* The month's service line, read where Services may be read; chosen
         in Edit (2026-11-28, restructure release 5). */
      ['Service line', e.client_services && e.client_services.label ? esc(e.client_services.label) : ''],
      ['Files', /^https:\/\//i.test(e.drive_url || '') ? '<a class="plink" href="' + esc(e.drive_url) + '" target="_blank" rel="noopener">Drive folder</a>' : '']
    ].filter(function (p) { return p[1]; });
    var n = countFor(e, cw.counts, cw.tasks);
    var phase = engPhase(e, checks, n);
    var shut = e.status === 'completed' || e.status === 'cancelled';
    var items = [['edit', 'Edit']];
    /* A month with its meeting confirmed takes tasks, so it offers them:
       the New sheet, on this client and this month. */
    if (monthOpen(e)) items.push(['add', 'Add tasks']);  // after Edit: the Change group opens on Edit (2026-11-03)
    /* Completed and Cancelled are decisions: an open month can be
       cancelled, and a closed one reopened. Completing is asked for on the
       card once every task is finished. */
    items.push(shut ? ['reopen', 'Reopen'] : ['cancel', 'Cancel month']);
    if (may('ops', 'manage')) items.push(['delete', 'Delete', true]);
    el.innerHTML =
      /* The month is named once, by the card's own heading above; the head
         here is its facts and the controls that change it. */
      '<div class="eng-head">' +
        '<div class="eng-who">' +
          /* The facts are rows on the card's own grid, so their values
             stand in the Meeting row's column (ux-audit WORK-7). */
          '<div class="eng-meta">' + facts.map(function (p) { return '<div class="eng-row"><span class="eng-lab">' + esc(p[0]) + '</span><span class="eng-val">' + p[1] + '</span></div>'; }).join('') + '</div></div>' +
        '<div class="eng-ctl">' +
          '<span class="tone eng-phase ' + toneOf(ENG_STATE, phase) + '">' + esc(wordOf(ENG_STATE, phase)) + '</span>' +
          (can ? itemMenu(monthWord(e.period), items) : '') +
        '</div>' +
      '</div>' +
      '<div class="msg" data-a="msg"></div>' +
      meetHtml(e, can) +
      '<div data-a="checks">' + checksHtml(e, checks, can) + '</div>';
    ['runs', 'reports'].forEach(function (k) {
      var b = el.querySelector('[data-a="eng-' + k + '"]');
      if (b) b.addEventListener('click', function () { engFactEdit(e, el, k); });
    });
    /* Every task finished: the month asks to be closed, or for more work. */
    if (phase === 'closing' && can) {
      el.querySelector('.eng-facts').insertAdjacentHTML('afterbegin',
        '<div class="eng-row eng-close"><span class="eng-lab">Tasks</span>' +
          '<span class="eng-val">' + (n.done === 1 ? 'The task is done.' : 'All ' + n.done + ' done.') + '</span>' +
          '<span class="eng-meetacts">' +
            '<button class="btn btn-sm" data-a="addtask" type="button">' + PLUS_MARK + 'Add task</button>' +
            '<button class="btn btn-sm btn-primary" data-a="complete" type="button">Complete month</button>' +
          '</span></div>');
      el.querySelector('[data-a="addtask"]').addEventListener('click', function () {
        openNew({ client: cw.client, period: e.period, engagement: e });
      });
      var done = el.querySelector('[data-a="complete"]');
      done.addEventListener('click', function () {
        done.disabled = true;
        setStatus(e, 'completed', el, function () { done.disabled = false; });
      });
    }
    var invRow = invoiceRow(e);
    if (invRow) {
      var ib = el.querySelector('.eng-facts') || el.querySelector('.eng-meta');
      if (ib) ib.insertAdjacentHTML('afterbegin', invRow);
      var ic = el.querySelector('[data-a="invcheck"]');
      if (ic) ic.addEventListener('click', function () {
        ic.disabled = true;
        /* Bukku's refusal is said in its script's words (fetched with it). */
        Promise.all([checkInvoice(e), bridge.need ? bridge.need(['bukku']).catch(function () {}) : null]).then(function (both) {
          var d = both[0];
          ic.disabled = false;
          var m = el.querySelector('[data-a="msg"]');
          if (d && d.error) { if (m) { m.textContent = d.error === 'not-started'
            ? 'This month has not started. Check Bukku from ' + window.ADspaceClock.date(String(e.period) + '-01') + '.' : INV_SAID[d.error] || (window.ADspaceBukku && window.ADspaceBukku.said ? window.ADspaceBukku.said(d) : 'Bukku could not be read. Try again.'); m.className = 'msg err'; } return; }
          readClientWork();
        }).catch(function (x) { ic.disabled = false; var m = el.querySelector('[data-a="msg"]'); if (m) { m.textContent = (x && x.message) || 'Bukku could not be read. Try again.'; m.className = 'msg err'; } });
      });
    }
    /* While the month is planned, last month's best and weakest posts by
       views (2026-10-10; the user: "content not interesting"), from the
       results recorded a week after each went live. */
    if (phase === 'planning' || phase === 'ready') {
      var lastRows = lastMonthRows(e);
      var facts0 = el.querySelector('.eng-facts');
      if (lastRows && facts0) facts0.insertAdjacentHTML('beforeend', lastRows);
    }
    var ctl = el.querySelector('.eng-ctl');
    if (ctl && ctl.querySelector('.kmenu-btn')) wireItemMenu(ctl, function (k) {
      if (k === 'add') openNew({ client: cw.client, period: e.period, engagement: e });
      if (k === 'edit') openEng(e, cw.client);
      /* The way back never asks. */
      if (k === 'reopen') setStatus(e, 'planning', el);
      if (k === 'cancel') {
        window.ADspaceConfirm.ask({
          title: 'Cancel ' + monthWord(e.period),
          body: 'The month will take no new tasks. Its tasks will stay; a report task nobody has started will be cancelled, and will come back if the month is reopened.',
          go: 'Cancel month', tone: 'warn', cancel: 'Keep month'
        }, function () { setStatus(e, 'cancelled', el); });
      }
      if (k === 'delete') askDeleteMonth(e, cw.client, readClientWork);
    });
    wireMeet(el, e, el, function () { openMeet(e); }, readClientWork);
    /* The two ticks repaint themselves from the answer, never the list, and
       the stage they decide is said again where it shows: the card's chip,
       and the heading's for when the card is shut. */
    var box = el.querySelector('[data-a="checks"]');
    var paintPhase = function () {
      var now = engPhase(e, checksOf(e, cw.checks), countFor(e, cw.counts, cw.tasks));
      var grp = el.closest('.crm-group');
      [[el.querySelector('.eng-phase'), 'eng-phase'], [grp && grp.querySelector('.crm-group-head .eng-mark'), 'eng-mark']]
        .forEach(function (c) {
          if (!c[0]) return;
          c[0].className = 'tone ' + c[1] + ' ' + toneOf(ENG_STATE, now);
          c[0].textContent = wordOf(ENG_STATE, now);
        });
    };
    var paintChecks = function () {
      box.innerHTML = checksHtml(e, checksOf(e, cw.checks), can);
      wireChecks(box, e, el, function (fresh) {
        cw.checks = cw.checks.filter(function (x) { return x.engagement_id !== e.id; }).concat(fresh);
        paintChecks();
        paintPhase();
      });
    };
    paintChecks();
    return el;
  }
  /* Completed, Cancelled and a reopen (back to Planning) are the only
     stages a person sets; the rest follow the month's facts. */
  function setStatus(e, want, el, onFail) {
    call2('ops_engagement_set_status', { p_engagement: e.id, p_status: want, p_version: e.version }, el,
      function () { readClientWork(); }, onFail);
  }
  /* The month's invoice, as `ops_month_invoices_of` answers it: by month,
     whether the client has a Bukku contact at all, or a failed read. */
  function invOf(r, wanted) {
    if (!wanted) return null;
    if (!r || r.error || !r.data || r.data.error) return { failed: true, by: {} };
    var by = {};
    (r.data.rows || []).forEach(function (x) { by[x.engagement] = x; });
    return { linked: Boolean(r.data.linked), by: by };
  }
  var INV_SAID = {
    'not-linked': 'This client has no Bukku contact. Link one from the client\u2019s Billing.',
    cancelled: 'This month is cancelled.',
    'bukku-not-set-up': window.ADspaceWords.line.bukkuNotSetUp,
    denied: 'You do not have permission to read invoices. Please ask an admin.'
  };
  function checkInvoice(e) {
    return db.functions.invoke('bukku-sync', { body: { action: 'month', engagement: e.id } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? { error: code } : (r.data || { error: 'failed' }); });
    });
  }
  function invMoney(n, cur) {
    return window.ADspaceMoney.byCode(n, cur, 2);
  }
  /* The Invoice row of a month from its 1st (invoiced in advance; the
     user, 2026-11-10): each invoice dated in the content month (its
     number, amount and Paid or Unpaid), else Not invoiced with the day it
     was checked, else Not checked; Check Bukku reads it again. Never on a
     cancelled month or one not yet begun. */
  function invoiceRow(e) {
    var I = cw.inv;
    if (!I || e.status === 'cancelled' || String(e.period) > window.ADspaceClock.today().slice(0, 7)) return '';
    var x = I.by[e.id], val;
    if (I.failed) val = '<span class="mute">Could not load.</span>';
    else if (!I.linked) val = '<span class="mute">No Bukku contact</span>';
    else if (!x) val = '<span class="mute">Not checked</span>';
    else if (x.state === 'none') val = '<span class="chip-state is-warn">Not invoiced</span><small class="eng-inv-when">Checked ' + esc(niceDate(x.checked_at)) + '</small>';
    else val = (x.invoices || []).map(function (v) {
      return '<span class="eng-inv">' + (v.link ? '<a class="linkbtn eng-invno" href="' + esc(v.link) + '" target="_blank" rel="noopener">' + esc(v.number) + '</a>' : '<span class="eng-invno">' + esc(v.number) + '</span>') +
        '<span class="eng-inv-sep"> · </span><span class="eng-inv-part">' + esc(invMoney(v.amount, v.currency)) + ' · <span class="chip-state ' + (v.paid ? 'is-ok' : 'is-warn') + '">' + (v.paid ? 'Paid' : 'Unpaid') + '</span></span></span>';
    }).join('');
    var act = I.linked && !I.failed ? '<span class="eng-meetacts"><button class="btn btn-quiet btn-sm" data-a="invcheck" type="button">' + (x ? 'Check again' : 'Check Bukku') + '</button></span>' : '';
    return '<div class="eng-row eng-invrow"><span class="eng-lab">Invoice</span><span class="eng-val">' + val + '</span>' + act + '</div>';
  }
  /* Deleting a month: ops Manage, a reason, and the tasks it held stay. */
  function askDeleteMonth(e, client, after) {
    var n = e.task_count != null ? e.task_count
      : (cw.tasks || []).filter(function (t) { return t.engagement_id === e.id; }).length;
    window.ADspaceConfirm.ask({
      title: 'Delete ' + monthWord(e.period) + (client && client.name ? ' for ' + client.name : ''),
      body: (n ? (n === 1 ? 'Its task will be kept, outside any month.' : 'Its ' + n + ' tasks will be kept, outside any month.') + ' ' : '') +
        ((e.reports || []).length ? 'A report task nobody started will be cancelled. ' : '') +
        (!checksOf(e, cw.checks).length ? 'The meeting will be deleted with it.'
          : (cw.engs || []).some(function (x) { return x.id !== e.id; })
            ? 'Its checklist ticks will move to the next month; the meeting will be deleted with it.'
            : 'The checklist ticks and the meeting will be deleted with it.') +
        ' This cannot be undone.',
      go: 'Delete', tone: 'danger',
      field: { label: 'Reason', rows: 2, need: 'Enter a reason.' }
    }, function (why) {
      db.rpc('ops_delete_engagement', { p_engagement: e.id, p_reason: why }).then(function (r) {
        var err = r.error ? r.error.message : (r.data && r.data.error ? said(r.data.error) : '');
        if (err) { window.ADspaceConfirm.ask({ title: 'Not deleted', body: err, go: 'Close', cancel: false }, function () {}); return; }
        if (after) after();
      }, function (x) {
        window.ADspaceConfirm.ask({ title: 'Not deleted', body: (x && x.message) || String(x), go: 'Close', cancel: false }, function () {});
      });
    });
  }
  /* A refusal is named on the card it was made on. */
  function call2(fn, args, el, then, onFail) {
    var m = typeof el === 'string' ? $(el) : el.querySelector('[data-a="msg"]');
    var say = function (text, tone) { if (m) { m.textContent = text || ''; m.className = 'msg ' + (text ? (tone || 'err') : ''); } };
    say('');
    db.rpc(fn, args).then(function (r) {
      if (r.error) { say(dbWord(r.error.message)); if (onFail) onFail(); return; }
      var d = r.data;
      if (d && d.error) { say(said(d.error, null, d)); if (onFail) onFail(); return; }
      if (/^ops_engagement/.test(fn)) calStale();
      if (then) then(d);
    }).catch(function (e) { say((e && e.message) || String(e)); if (onFail) onFail(); });
  }

  /* The months a client's confirmed service lines cover (2026-11-12, the
     user: content months follow the services, without refusing a month
     they do not cover, since older clients have no lines yet): New month
     marks the rest Not in services and says under the field what covers
     the month chosen. Nothing is marked for a client with no dated line.
     The month holds its line by id (`service_line_id`, 2026-11-28,
     restructure release 5): Service line offers the client's confirmed
     lines, a new month prefilled with the one line covering it, else
     None; the person's choice stands once made. */
  var engCovered = null, engFor = null, engLineTouched = false;
  if ($('engPeriod')) $('engPeriod').addEventListener('change', function () { engCoverSay(); engLinePick(); });
  if ($('engLine')) $('engLine').addEventListener('change', function () { engLineTouched = true; });
  function engCover(client, e) {
    engCovered = null;
    engLineTouched = false;
    engFor = client ? client.id : null;
    var note = $('engCover');
    if (note) { note.hidden = true; note.textContent = ''; }
    $('engLineRow').hidden = true;
    $('engLine').innerHTML = '';
    if (!client || !db || !may('clients.services', 'view')) return;
    var id = client.id, keep = (e && e.service_line_id) || '';
    db.from('client_services').select('id, label, tenure, start_on, term_adjust, state, archived_at')
      .eq('client_id', id).order('created_at')
      .then(function (r) {
        if (r.error || engFor !== id || (engEditing || null) !== (e || null)) return;
        var lines = (r.data || []).filter(function (l) { return (l.state === 'confirmed' && !l.archived_at) || l.id === keep; });
        if (!lines.length) return;
        /* A name two lines share (a line and its renewal, 2026-12-09) says
           the month each starts. */
        var named = {};
        lines.forEach(function (l) { named[l.label] = (named[l.label] || 0) + 1; });
        $('engLine').innerHTML = '<option value="">None</option>' + lines.map(function (l) {
          var from = named[l.label] > 1 && l.start_on ? ' · from ' + monthWord(String(l.start_on).slice(0, 7)) : '';
          return '<option value="' + esc(l.id) + '">' + esc(l.label + from) + '</option>';
        }).join('');
        $('engLine').value = keep;
        $('engLineRow').hidden = false;
        if (e) return;
        var map = {};
        lines.forEach(function (l) {
          var n = Math.max(1, Number(l.tenure || 1));
          if (!l.start_on || !(l.term_adjust === true || n > 1)) return;
          var y = Number(String(l.start_on).slice(0, 4)), m = Number(String(l.start_on).slice(5, 7));
          for (var i = 0; i < n; i++) {
            var mm = m + i, yy = y + Math.floor((mm - 1) / 12);
            mm = ((mm - 1) % 12) + 1;
            var k = yy + '-' + (mm < 10 ? '0' : '') + mm;
            (map[k] = map[k] || []).push(l);
          }
        });
        if (!Object.keys(map).length) return;
        engCovered = map;
        Array.prototype.forEach.call($('engPeriod').options, function (o) {
          if (!map[o.value]) { o.textContent = monthWord(o.value) + ' · ' + window.ADspaceWords.line.noServiceLine; o.className = 'is-off'; }
        });
        engCoverSay();
        engLinePick();
      }).catch(function () {});
  }
  function engCoverSay() {
    var note = $('engCover'), k = $('engPeriod').value;
    if (!note || !engCovered) return;
    /* Service line under it names what covers the month; the note says
       only that nothing does (copy review, 2026-11-28). */
    note.textContent = 'No confirmed service line covers this month.';
    note.hidden = Boolean(engCovered[k]);
  }
  function engLinePick() {
    if (engLineTouched || engEditing || $('engLineRow').hidden) return;
    var on = engCovered && engCovered[$('engPeriod').value];
    $('engLine').value = on && on.length === 1 ? on[0].id : '';
  }
  /* The engagement's own facts: made for a month that has none, edited for
     one that has. */
  var engEditing = null;
  function openEng(e, client) {
    if (!may('ops', 'work')) return;
    engEditing = e || null;
    $('engTitle').textContent = e ? monthWord(e.period) + ' for ' + client.name : 'New month for ' + client.name;
    fillMonths($('engPeriod'), e ? e.period : null,
      e ? null : (cw.engs || []).filter(function (x) { return x.client_id === client.id; }).map(function (x) { return x.period; }));
    $('engPeriod').disabled = Boolean(e);
    engCover(client, e);
    var me = bridge.me && bridge.me();
    $('engManager').innerHTML = pickable().map(function (m) {
      /* A new month, or one nobody manages yet, starts on whoever opens it:
         never the first name in the list by accident. */
      var pick = e && e.manager_id ? m.id === e.manager_id : (me && me.id === m.id);
      return '<option value="' + esc(m.id) + '"' + (pick ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
    }).join('');
    $('engDrive').value = (e && e.drive_url) || '';
    /* A new month takes the start day, the reports and the posts planned of
       the client's month before, prefilled and the person's to change
       (posts planned since 2026-10-27, WORK-3). */
    var before = e ? e : (cw.engs || []).filter(function (x) { return x.client_id === client.id; })
      .sort(function (a, b) { return String(b.period).localeCompare(String(a.period)); })[0] || {};
    /* A figure held, 0 included, is shown; a month with none before asks
       for it (2026-11-03: an empty box had saved as 0). */
    $('engPlanned').value = before.planned_count != null ? String(before.planned_count) : '';
    var day = Number(before.start_day) || 1;
    $('engStart').innerHTML = Array.apply(null, Array(28)).map(function (x, i) {
      return '<option value="' + (i + 1) + '"' + (i + 1 === day ? ' selected' : '') + '>' + (i + 1) + ordinal(i + 1) + ' of the month</option>';
    }).join('');
    /* A month with none before it opens on Both. */
    engWant = before.reports ? repsPick(before.reports) : 'both';
    $('engReports').value = engWant;
    /* An Accounts Report needs content planned for the month (the user,
       2026-10-11), unless the client is white label: Accounts and Both rest
       while no posts are planned, as the database refuses them. */
    engWl = false; engAdsAuto = false;
    engAccounts();
    db.from('clients').select('white_label').eq('id', client.id).maybeSingle().then(function (r) {
      if (r && !r.error && r.data && r.data.white_label) { engWl = true; engAccounts(); }
    }).catch(function () {});
    msg('engMsg', '');
    sheet('engSheet', true);
  }
  var engWl = false, engWant = 'both', engAdsAuto = false;
  function engAccounts() {
    var off = !engWl && !(Number($('engPlanned').value) > 0);
    var sel = $('engReports');
    Array.prototype.forEach.call(sel.options, function (o) {
      if (o.value === 'social' || o.value === 'both') o.disabled = off;
    });
    /* With no posts planned an answer that holds the Accounts Report moves
       to Advertising (the user, 2026-11-03); posts planned again puts back
       the answer the person gave. None stays None. */
    if (off && (sel.value === 'social' || sel.value === 'both')) { sel.value = 'ads'; engAdsAuto = true; }
    else if (!off && engAdsAuto) { sel.value = engWant; engAdsAuto = false; }
    /* Resting options say why (ux-audit WORK-9). */
    if ($('engRepNote')) $('engRepNote').hidden = !off;
  }
  /* A folder address typed without its scheme is taken as https, as a
     campaign's links are; what the column's check refuses (another scheme, a
     space, a quote, <, >, a backtick, a backslash) is refused in the sheet
     (2026-10-18). */
  function driveUrl(v) {
    v = String(v || '').trim();
    if (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
    return v;
  }
  /* Posts planned is asked, never assumed: empty is refused, and only a
     whole number from 0 to 200 is taken (2026-11-03; the column holds the
     same, `ops_engagements_planned_range`). 0 stays a true answer: an
     advertising-only client plans no posts. */
  function plannedOf() {
    var v = String($('engPlanned').value || '').trim();
    if (v === '') return { err: 'Enter the posts planned, 0 if none.' };
    if (!/^\d{1,3}$/.test(v) || Number(v) > 200) return { err: 'Enter a whole number from 0 to 200.' };
    return { n: Number(v) };
  }
  function saveEng() {
    var c = cw.client;
    if (!c) return;
    var pl = plannedOf();
    if (pl.err) {
      msg('engMsg', pl.err, 'err');
      $('engPlanned').focus();
      return;
    }
    msg('engMsg', '');
    var payload = {
      client_id: c.id, period: engEditing ? engEditing.period : $('engPeriod').value,
      manager_id: $('engManager').value || null,
      planned_count: pl.n,
      drive_url: driveUrl($('engDrive').value),
      start_day: Number($('engStart').value) || 1,
      reports: repsOf($('engReports').value)
    };
    if (!$('engLineRow').hidden) payload.service_line_id = $('engLine').value || '';
    if (!engEditing) payload['new'] = true;
    if (payload.drive_url && !/^https:\/\/[^\s"'<>`\\]+$/i.test(payload.drive_url)) {
      msg('engMsg', 'Enter the folder\'s https:// address.', 'err');
      return;
    }
    var btn = $('engGo');
    btn.disabled = true;
    call('ops_engagement_upsert', { p_payload: payload }, 'engMsg', function () {
      btn.disabled = false;
      sheet('engSheet', false);
      readClientWork();
    }, function () { btn.disabled = false; });
  }
  var meetEditing = null;
  var meetAfter = null;
  var meetWarn = null;
  /* The earliest a meeting can be booked: the next half hour from now, so at
     3:00pm the first slot is 3:30pm and at 3:10pm it is 3:30pm too. */
  function nextSlot() {
    var half = 30 * 60000;
    return new Date(Math.floor(Date.now() / half) * half + half);
  }
  function dayKey(d) { return CK.day(d); }
  /* Only a meeting the shared calendar books waits for the next half hour:
     a Google Meet whose link the calendar creates, or one whose event is
     already there and moves with it. A pasted link, Zoom, Other and On site
     take any day from the portal's floor, today's earlier hours and a
     meeting held and written down after included (the user, 2026-11-06). */
  function meetBooks() {
    var e = meetEditing;
    if ($('meetChannel').value !== 'google_meet') return false;
    return Boolean(e && e.meeting_event_id) || $('meetMode').value === 'create';
  }
  /* A meeting already held keeps its own date: the sheet still opens on it
     to change the note or the link, and only a new time is held to the
     floor. */
  function meetFloor() {
    var e = meetEditing;
    var held = e && e.meeting_at && new Date(e.meeting_at).getTime() < Date.now();
    var d = $('meetDate');
    if (held || !meetBooks()) {
      d.removeAttribute('min');
      if (window.ADspaceForm) ADspaceForm.floor(d);
    } else d.setAttribute('min', dayKey(nextSlot()));
    /* A refusal said under the date while the floor stood goes with it. */
    var note = d.closest('.field') && d.closest('.field').querySelector('.date-note');
    if (note && (!d.value || d.value >= (d.getAttribute('min') || ''))) { note.remove(); d.removeAttribute('aria-invalid'); }
  }
  /* The time is a quarter hour from 8:00am to 10:00pm, written as the
     message to the client writes it (2:30pm); a time held off those steps
     stays offered as it is. */
  function meetTimes(keep) {
    var list = [];
    for (var m = 8 * 60; m <= 22 * 60; m += 15) list.push(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2));
    if (keep && list.indexOf(keep) < 0) { list.push(keep); list.sort(); }
    $('meetTime').innerHTML = list.map(function (v) {
      var h = Number(v.slice(0, 2));
      return '<option value="' + v + '">' + ((h % 12) || 12) + ':' + v.slice(3) + (h < 12 ? 'am' : 'pm') + '</option>';
    }).join('');
    $('meetTime').value = keep || '10:00';
  }
  function openMeet(e) {
    if (!may('ops', 'work')) return;
    meetEditing = e;
    meetWarn = null;
    meetAfter = null;
    /* A new meeting opens on the next free half hour. */
    var at = e.meeting_at ? new Date(e.meeting_at) : nextSlot();
    $('meetDate').value = CK.day(at);
    meetTimes(CK.time(at));
    $('meetChannel').value = e.meeting_channel || 'google_meet';
    $('meetMinutes').value = String(e.meeting_minutes || 30);
    if (!$('meetMinutes').value) $('meetMinutes').value = '30';
    $('meetLink').value = e.meeting_link || '';
    /* A Google Meet link typed in before reads as pasted; else the calendar
       creates it. */
    $('meetMode').value = e.meeting_link && !e.meeting_event_id ? 'paste' : 'create';
    var me = bridge.me && bridge.me();
    $('meetOwner').innerHTML = pickable().map(function (m) {
      var pick = e.meeting_owner_id ? m.id === e.meeting_owner_id : (me && me.id === m.id);
      return '<option value="' + esc(m.id) + '"' + (pick ? ' selected' : '') + '>' + esc(person(m)) + '</option>';
    }).join('');
    $('meetNote').value = e.meeting_note || '';
    $('meetNa').checked = Boolean(e.meeting_na);
    meetNaChanged();
    meetChannelChanged();
    msg('meetMsg', '');
    sheet('meetSheet', true);
  }
  /* No meeting this month leaves the rest out of the sheet. */
  function meetNaChanged() {
    $('meetFields').hidden = $('meetNa').checked;
  }
  /* A meeting at the client's has no link to ask for; a Google Meet asks
     whether the calendar creates it or one is pasted, until its event is on
     the calendar, which a moved meeting then moves without being asked. */
  function meetChannelChanged() {
    var e = meetEditing;
    var ch = $('meetChannel').value;
    var asks = ch === 'google_meet' && !(e && e.meeting_event_id);
    $('meetModeRow').hidden = !asks;
    $('meetLinkRow').hidden = ch === 'onsite' || (asks && $('meetMode').value === 'create');
    meetFloor();
  }
  /* What the edge function answered, in the team's words. */
  function meetSaid(d) {
    var k = d && d.error;
    if (k === 'meet-not-set-up') return 'Google Meet is not set up yet. Paste a link instead, and contact an admin.';
    /* The setup faults (Google refused the token, the API is off, the token
       lacks calendar access) are an admin's to fix; the reason stays in the
       function's log, never on the screen. */
    if (k === 'google-token' || (k === 'google-refused' && /accessNotConfigured|SERVICE_DISABLED|insufficient|PERMISSION_DENIED|forbidden/i.test(String(d.reason || '')))) {
      return 'Google Meet is not available at the moment. Paste a link instead, and contact an admin.';
    }
    if (k === 'meet-pending') return 'The calendar event is booked. ' + window.ADspaceWords.line.meetPending;
    if (k === 'unreachable') return 'Google Meet could not be reached. Try again, or paste a link.';
    if (k === 'slot-taken') {
      var span = d.start ? clock(d.start) + (d.end ? ' to ' + clock(d.end) : '') : '';
      return 'The shared calendar already has a meeting' +
        (span ? ' at ' + span : '') + '. Choose another time.';
    }
    if (k === 'google-refused') return 'Google Meet could not book the meeting. Try again, or paste a link.';
    if (k === 'not-saved' && d.deleted === false) return 'The event was deleted from the calendar, but the link is still on the month. Try again.';
    if (k === 'not-saved') return 'The event was created but its link was not saved. Try again.';
    return k ? said(k) : 'Google Meet could not be reached. Paste a link instead.';
  }
  /* Ask the shared calendar: `create` books the meeting or moves the event
     it already has, `delete` takes it off. */
  function meetCall(e, action, done) {
    if (!db.functions || !db.functions.invoke) { done({ error: 'meet-not-set-up' }); return; }
    db.functions.invoke('meet-create', { body: { engagementId: e.id, action: action } }).then(function (r) {
      if (r.error) { done({ error: 'unreachable' }); return; }
      done(r.data || {});
    }, function () { done({ error: 'unreachable' }); });
  }
  function saveMeet() {
    var e = meetEditing;
    if (!e) return;
    var na = $('meetNa').checked;
    var args = { p_engagement: e.id, p_note: String($('meetNote').value || '').trim() || null, p_na: na };
    var channel = $('meetChannel').value || null;
    /* A link the calendar is to create is never typed: what the box held
       goes only where it is shown. */
    var link = $('meetLinkRow').hidden ? '' : String($('meetLink').value || '').trim();
    if (!na) {
      if (!$('meetDate').value) { msg('meetMsg', said('no-date'), 'err'); $('meetDate').focus(); return; }
      if (link && !/^https:\/\/([a-z0-9-]+\.)*(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com)\//i.test(link)) {
        msg('meetMsg', said('bad-meeting-link'), 'err'); $('meetLink').focus(); return;
      }
      /* The date and time typed are Malaysia's, whatever the device's clock. */
      var when = CK.at($('meetDate').value, $('meetTime').value || '10:00');
      /* A time before the next free slot is refused only where the calendar
         books it, and never the one the meeting already had (a held
         meeting, opened to change its note). */
      var kept = e.meeting_at && new Date(e.meeting_at).getTime() === when.getTime();
      if (!kept && meetBooks() && when.getTime() < nextSlot().getTime()) {
        msg('meetMsg', 'Choose a time from ' + niceTime(nextSlot()) + '.', 'err');
        $($('meetDate').value < dayKey(nextSlot()) ? 'meetDate' : 'meetTime').focus();
        return;
      }
      args.p_at = when.toISOString();
      args.p_channel = channel;
      args.p_owner = $('meetOwner').value || null;
      args.p_minutes = Number($('meetMinutes').value) || 30;
      args.p_link = link;
    } else { args.p_at = null; }
    /* What the shared calendar has to do after the save: take the event off
       where the month no longer meets on Google Meet, move it where it does,
       and book it where somebody asked for a link. */
    var calendar = null;
    if (e.meeting_event_id && (na || channel !== 'google_meet')) calendar = 'delete';
    else if (!na && channel === 'google_meet' && (e.meeting_event_id || $('meetMode').value === 'create')) calendar = 'create';
    var btn = $('meetGo');
    btn.disabled = true;
    /* Opened from a task, the task repaints; from the month, the month. */
    var repaint = function () { if (meetAfter) meetAfter(); else readClientWork(); };
    var finish = function () {
      btn.disabled = false;
      sheet('meetSheet', false);
      repaint();
      meetAfter = null;
    };
    call('ops_engagement_set_meeting', args, 'meetMsg', function (fresh) {
      if (!calendar) { finish(); return; }
      if (fresh && fresh.id) meetEditing = fresh;
      msg('meetMsg', calendar === 'delete' ? 'Removing it from the shared calendar.' : 'Booking the shared calendar.');
      meetCall(e, calendar, function (d) {
        if (d && !d.error) { finish(); return; }
        /* Google not connected is not something this sheet can fix: the
           meeting is saved, the sheet closes, and the line says so under
           the meeting it is about. */
        if (!d || d.error === 'meet-not-set-up' || d.error === 'google-token' || d.error === 'meet-pending' || d.error === 'unreachable') {
          meetWarn = { id: e.id, text: 'Saved. ' + meetSaid(d) };
          finish();
          return;
        }
        /* A clash or a refusal can be put right here: the meeting is saved,
           the sheet stays open so the time can change, and the list behind
           it already shows the save. */
        btn.disabled = false;
        msg('meetMsg', 'Saved. ' + meetSaid(d), 'warn');
        repaint();
        /* The line sits under Led by, below the sheet's fold: it is brought
           into sight, or the sheet reads as stuck open for no reason. */
        var said = $('meetMsg');
        if (said && said.scrollIntoView) said.scrollIntoView({ block: 'nearest' });
        if (d && d.error === 'slot-taken') $('meetTime').focus({ preventScroll: true });
      });
    }, function () { btn.disabled = false; });
  }

  /* HAND OVER TASK. Responsibility changes and the stage stays where it is.
     The sheet shows what the next person is taking on before it is made:
     what is left on the checklist and when it is owed. */
  function openGive() {
    var t = state.task;
    if (!t || !mayReassign(t)) return;
    var owner = ownerId(t);
    $('giveTo').innerHTML = '<option value="">Choose a person</option>' + pickable().filter(function (m) {
      return m.id !== owner;
    }).map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(person(m)) + '</option>';
    }).join('');
    $('giveNote').value = '';
    var open = state.detail.checklist.filter(function (c) { return !c.completed_at; });
    $('giveFacts').innerHTML =
      frow('Assigned to', esc(ownerName(t) || 'Unassigned')) +
      frow('Stage', esc(stageLabel(t)) + ' <span class="mute">stays as it is</span>') +
      frow('Due date', t.current_final_due_at ? esc(niceDate(t.current_final_due_at)) : '<span class="mute">Not set</span>') +
      (open.length ? frow('Open items', '<ul class="givelist">' + open.map(function (c) {
        return '<li>' + esc(c.label) + '</li>'; }).join('') + '</ul>') : '');
    msg('giveMsg', '');
    sheet('giveSheet', true);
  }
  function doGive() {
    var t = state.task;
    if (!t) return;
    var to = $('giveTo').value;
    if (!to) { msg('giveMsg', 'Choose a person.', 'err'); $('giveTo').focus(); return; }
    var btn = $('giveGo');
    btn.disabled = true;
    call('ops_hand_over_task', {
      p_task: t.id, p_owner: to,
      p_note: String($('giveNote').value || '').trim() || null,
      p_version: t.version
    }, 'giveMsg', function (d) {
      btn.disabled = false;
      sheet('giveSheet', false);
      state.owners[t.id] = nameOf(to); state.ownerIds[t.id] = to;
      applyTask(d);
      readTask(t.id, function () { msg('taskOwnerMsg', 'Handed to ' + nameOf(to) + '.', 'ok'); });
    }, function () { btn.disabled = false; });
  }

  // ---- Wiring --------------------------------------------------------------
  function wire() {
    var find = $('workFind');
    if (find) {
      /* One control, one listener: `input` and `change` both fire for a
         keystroke and the second arrives on blur, which is how a Clear button
         once detached itself between mousedown and click. */
      var findWait = null;
      find.addEventListener('input', function () {
        var v = String(find.value || '').trim().toLowerCase();
        if (v === state.find) return;
        state.find = v;
        paint();
        /* Every task is searched in the database, after a pause, so a
           search across a year of history does not ask on every keystroke. */
        clearTimeout(findWait);
        findWait = setTimeout(searchOnly, 350);
      });
    }
    var st = $('workStage');
    if (st) st.addEventListener('change', function () {
      state.filter = st.value;
      /* The period governs finished work and nothing else, so it appears
         exactly when finished work is being asked for. A control that is on
         the screen while it decides nothing is a control somebody has to
         work out. Changing the filter into finished work needs the read
         again, because finished work was bounded by the period all along. */
      var was = showPeriod();
      if (was) load(); else paint();
    });
    var gp = $('workGroup');
    if (gp) gp.addEventListener('change', function () { state.group = gp.value; paint(); });
    var pd = $('workPeriod');
    if (pd) pd.addEventListener('change', function () {
      state.period = pd.value;
      load();
    });
    var sc = $('workScope');
    if (sc) sc.addEventListener('change', function () { state.scope = sc.value; paint(); });
    var vw = $('workViews');
    if (vw) vw.addEventListener('click', function (e) {
      var b = e.target.closest('.acttab');
      if (b) setView(b.getAttribute('data-view'));
    });
    var wfs = $('workWf');
    if (wfs) wfs.addEventListener('change', function () { state.wf = wfs.value; paint(); });
    wireBell();
    var nw = $('workNew');
    if (nw) nw.addEventListener('click', function () { openQuick(); });

    // The bar's ⋯: many at once, from a template, several selected, the number
    var wmb = $('workMoreBtn'), wmn = $('workMore');
    if (wmb && wmn) {
      var shutWorkMore = function () { wmn.hidden = true; wmb.setAttribute('aria-expanded', 'false'); };
      wmb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = wmn.hidden;
        wmn.hidden = !open;
        wmb.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(wmb, wmn);
      });
      document.addEventListener('click', function (e) {
        if (!e.target.closest || !e.target.closest('#workMoreWrap')) shutWorkMore();
      });
      if (window.ADspaceMenu && window.ADspaceMenu.onScroll) window.ADspaceMenu.onScroll(shutWorkMore);
      wmn.addEventListener('click', function (e) {
        var it = e.target.closest('.kmenu-item');
        if (!it) return;
        shutWorkMore();
        var a = it.getAttribute('data-a');
        if (a === 'select') setSelecting(!state.selecting);
        if (a === 'newmonth' && cw.client) openEng(null, cw.client);
      });
    }
    // Several at once
    var bAll = $('workBulkAll');
    if (bAll) bAll.addEventListener('change', function () {
      var on = bAll.checked;
      state.picked = {};
      if (on) (state.shown || []).forEach(function (t) { state.picked[t.id] = 1; });
      Array.prototype.forEach.call(document.querySelectorAll('#workQueue .task-row[data-task]'), function (row) {
        var id = row.getAttribute('data-task');
        var cb = row.querySelector('.trow-pick');
        if (cb) cb.checked = Boolean(state.picked[id]);
        row.classList.toggle('is-picked', Boolean(state.picked[id]));
      });
      paintBulk();
    });
    var bDone = $('workBulkDone');
    if (bDone) bDone.addEventListener('click', function () { setSelecting(false); });
    var bDel = $('workBulkDelete');
    if (bDel) bDel.addEventListener('click', bulkDelete);
    var bOwn = $('workBulkOwner');
    if (bOwn) bOwn.addEventListener('click', bulkOwner);

    // Add task
    var qf = $('qkForm');
    if (qf) qf.addEventListener('submit', function (e) { e.preventDefault(); quickAdd(); });
    var qg = $('qkGo');
    if (qg) qg.addEventListener('click', quickAdd);
    /* Enter in the title makes the task, as the comment above promises. The
       form has two typed lines once the due date is a DD/MM/YYYY box, and a
       form of two makes nothing of a plain Enter by itself. */
    var qt = $('qkTitle');
    if (qt) qt.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      quickAdd();
    });
    ['qkClose', 'qkDone'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', closeQuick);
    });
    var qfull = $('qkFull');
    /* The switch at the top of both forms. The form being switched to is
       drawn before this one goes, so the two change places in one frame. */
    if (qfull) qfull.addEventListener('click', function () {
      var made = qkMade;
      openNew(null, true);
      $('quickSheet').hidden = true;
      qkMade = 0;
      if (made) load();
    });
    var nq = $('ntQuick');
    if (nq) nq.addEventListener('click', function () {
      if (nq.disabled) return;
      nq.disabled = true;
      openQuick(null, 'taskSheet');
      setTimeout(function () { nq.disabled = false; }, 400);
    });

    // Templates
    ['tplClose', 'tplCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('tplSheet', false); });
    });
    var tn = $('tplNew');
    if (tn) tn.addEventListener('click', function () { openTplEdit(null); });
    ['teClose', 'teCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('tplEditSheet', false); sheet('tplSheet', true); });
    });
    var te = $('teGo');
    if (te) te.addEventListener('click', tplSave);
    var ta = $('teActive');
    if (ta) ta.addEventListener('click', function () {
      ta.setAttribute('aria-checked', ta.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    });

    // The task, opened from a list
    var dwc = $('dwClose');
    if (dwc) dwc.addEventListener('click', function () { closeDrawer(); });
    var dwBox = $('taskDrawer');
    /* The scrim beside the card closes it, unless words have been typed into
       the card: a click that misses by a few pixels is not a decision to
       throw them away. */
    if (dwBox) dwBox.addEventListener('mousedown', function (e) {
      if (e.target !== dwBox) return;
      if (drawerTyped()) return;
      closeDrawer();
    });
    var dwn = $('dwNo');
    if (dwn) dwn.addEventListener('click', function () { if (window.ADspaceCopy) window.ADspaceCopy.to(dwn, dwn.textContent); });
    var dwk = $('dwCheck');
    if (dwk) dwk.addEventListener('click', function () {
      var t = state.task;
      if (!t) return;
      var closing = plainOf(t) !== 'done';
      move(closing ? 'complete' : 'todo');
    });
    /* Each card's quiet action opens its small form; Cancel and Escape put
       the card back as it was. */
    [['dwCheckOpen', 'dwCheckForm', 'dwCheckAdd'], ['dwLinkOpen', 'dwLinkForm', 'dwLinkUrl']].forEach(function (x) {
      var b = $(x[0]);
      if (b) b.addEventListener('click', function () {
        if (!$(x[1]).hidden) { closeCardForm(x[1]); return; }
        openCardForm(x[1]);
        if (x[1] === 'dwLinkForm') {
          refOption($('dwLinkKind'), state.task);
          if (state.task && draftDue(state.task)) {
            $('dwLinkKind').value = 'draft';
            prefillDraft($('dwLinkUrl'), $('dwLinkLabel'));
          }
          refMode(DW_REF);
        }
        $(x[2]).focus();
      });
    });
    var dde = $('dwDescEdit');
    if (dde) dde.addEventListener('click', function () {
      if (!$('dwDescForm').hidden) { closeCardForm('dwDescForm'); return; }
      openCardForm('dwDescForm');
      $('dwDescText').value = (state.task && state.task.description) || '';
      $('dwDescText').focus();
    });
    CARD_FORMS.forEach(function (id) {
      var f = $(id);
      if (!f) return;
      var c = f.querySelector('[data-a="cancel"]');
      if (c) c.addEventListener('click', function () { closeCardForm(id); });
      f.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeCardForm(id); }
      });
    });
    var ddf = $('dwDescForm');
    if (ddf) ddf.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = state.task;
      if (!t) return;
      call('ops_update_task', { p_task: t.id, p_payload: { description: String($('dwDescText').value || '').trim() }, p_version: t.version },
        'dwMsg', function () {
          closeCardForm('dwDescForm');
          readTask(t.id, function () { msg('dwMsg', 'Brief saved.', 'ok'); });
        });
    });
    var dcf = $('dwCheckForm');
    if (dcf) dcf.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = state.task, inp = $('dwCheckAdd');
      var label = String(inp.value || '').trim();
      if (!t) return;
      if (!label) { msg('dwMsg', 'Enter the item.', 'err'); inp.focus(); return; }
      call('ops_add_checklist_item', { p_task: t.id, p_label: label }, 'dwMsg', function () {
        inp.value = '';
        /* The form stays open for the next item, the way a list is typed. */
        readTask(t.id, function () { $('dwCheckAdd').focus(); });
      });
    });
    var dlf = $('dwLinkForm');
    if (dlf) dlf.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = state.task, url = String($('dwLinkUrl').value || '').trim();
      if (!t) return;
      if ($('dwLinkKind').value === 'record' && !linkEditing) {
        linkRecord(t, $('dwLinkRef').value, 'dwMsg', function () {
          closeCardForm('dwLinkForm');
          readTask(t.id, function () { msg('dwMsg', 'Linked.', 'ok'); });
        });
        return;
      }
      if (!/^https?:\/\//i.test(url)) { msg('dwMsg', 'Enter a link starting with https://.', 'err'); $('dwLinkUrl').focus(); return; }
      var label = String($('dwLinkLabel').value || '').trim() || url.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0];
      var editing = linkEditing;
      var fn = editing ? 'ops_update_link' : 'ops_add_link';
      var args = editing
        ? { p_link: editing, p_label: label, p_url: url, p_kind: $('dwLinkKind').value, p_version: t.version }
        : { p_task: t.id, p_kind: $('dwLinkKind').value, p_label: label, p_url: url, p_version: t.version };
      call(fn, args, 'dwMsg', function () {
        closeCardForm('dwLinkForm');
        readTask(t.id, function () { msg('dwMsg', editing ? 'Link saved.' : 'Link added.', 'ok'); });
      });
    });
    var dcm = $('dwCommentForm');
    if (dcm && window.ADspaceForm) remarkRow = window.ADspaceForm.grow({
      host: dcm, opener: $('dwCommentOpen'), field: $('dwComment'), act: $('dwCommentSave'),
      onOpen: function () { CARD_FORMS.forEach(function (f) { if ($(f)) closeCardForm(f); }); }
    });
    if (dcm) dcm.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = state.task, body = String($('dwComment').value || '').trim();
      if (!t) return;
      if (!body) { msg('dwMsg', 'Enter a remark.', 'err'); $('dwComment').focus(); return; }
      call('ops_add_comment', { p_task: t.id, p_body: body }, 'dwMsg', function () {
        shutRemark();
        readTask(t.id);
      });
    });
    var dte = $('dwTitleEdit');
    if (dte) dte.addEventListener('click', editSheetTitle);
    var dct = $('dwCopyTitle');
    if (dct) dct.addEventListener('click', function () {
      if (state.task && window.ADspaceCopy) window.ADspaceCopy.to(dct, state.task.title || '');
    });
    var dmb = $('dwMenuBtn'), dmn = $('dwMenu');
    if (dmb && dmn) {
      dmb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = dmn.hidden;
        dmn.hidden = !open;
        dmb.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(dmb, dmn);
      });
      document.addEventListener('click', function (e) {
        if (!e.target.closest || !e.target.closest('#dwMenuWrap')) { dmn.hidden = true; dmb.setAttribute('aria-expanded', 'false'); }
      });
      dmn.addEventListener('click', function (e) {
        var it = e.target.closest('.kmenu-item');
        if (!it) return;
        dmn.hidden = true;
        dmb.setAttribute('aria-expanded', 'false');
        var a = it.getAttribute('data-a'), t = state.task;
        if (!t) return;
        if (a === 'repeat') openRec();
        if (a === 'duplicate') openDup();
        if (a === 'delete') openDelete();
        if (a === 'clientposts') setClientPosts(t, !t.client_posts);
        /* A task archived before archiving was retired keeps its way back. */
        if (a === 'archive') {
          call('ops_archive_task', { p_task: t.id, p_on: false }, 'dwMsg', function () {
            state.drawerDirty = true;
            readTask(t.id, function () { msg('dwMsg', 'Restored.', 'ok'); });
          });
        }
        offerAct(a, t, 'dwMsg');
      });
    }

    // The step that needs something said
    ['stepClose', 'stepCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('stepSheet', false); });
    });
    var stepGoBtn = $('stepGo');
    if (stepGoBtn) stepGoBtn.addEventListener('click', doStep);
    var stepDay = $('stepDate');
    if (stepDay) stepDay.addEventListener('change', stepDateChanged);
    var stepVia = $('stepVia');
    if (stepVia) stepVia.addEventListener('change', function () { setVia(stepVia.value); if (stepVia.value === 'other') $('stepNote').focus(); });

    // Links
    var dk = $('dwLinkKind');
    if (dk) dk.addEventListener('change', function () {
      refMode(DW_REF);
      if (dk.value === 'draft' || dk.value === 'review') prefillDraft($('dwLinkUrl'), $('dwLinkLabel'));
    });
    /* Approve, decline or take back an open extension, where the rail drew
       one. The buttons are painted by paintDue and wired here once. */
    var da = $('dueAsk');
    if (da) da.addEventListener('click', function (e) {
      var b = e.target.closest('[data-due]');
      if (!b || !state.task || !state.due) return;
      var act = b.getAttribute('data-due');
      var fn = act === 'withdraw' ? 'ops_withdraw_due_change' : 'ops_decide_due_change';
      var args = act === 'withdraw'
        ? { p_request: state.due.id }
        : { p_request: state.due.id, p_approve: act === 'yes', p_note: null };
      call(fn, args, 'dueAskMsg', function () { readTask(state.task.id); });
    });

    // Sheets
    ['dueClose', 'dueCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('dueSheet', false); });
    });
    var dg = $('dueGo');
    if (dg) dg.addEventListener('click', function () {
      var row = dueRow, t = row ? row.t : state.task;
      if (!t) return;
      if (!$('dueDate').value) { msg('dueMsg', 'Choose a date.', 'err'); return; }
      if (!$('dueReason').value) { msg('dueMsg', 'Choose a reason.', 'err'); $('dueReason').focus(); return; }
      /* One call, and the database decides whether this is a move or an ask:
         a person moving a date on a task they created themselves needs
         nobody, and everybody else is asking the person who set it. Deciding
         that here would put the rule in two places. */
      call('ops_request_due_change', {
        p_task: t.id, p_kind: dueKind === 'final' ? 'final' : 'first_draft',
        p_value: $('dueDate').value + 'T00:00:00Z',
        p_reason: $('dueReason').value,
        p_note: String($('dueNote').value || '').trim() || null,
        p_version: t.version
      }, 'dueMsg', function (out) {
        var day = $('dueDate').value;
        sheet('dueSheet', false);
        var word = out && out.asked
          ? (out.repeat ? 'That extension has already been requested.' : 'Extension requested.')
          : '';
        if (row) {
          dueRow = null;
          state.rowSaid = { id: t.id, word: word || 'Due ' + niceDate(day + 'T00:00:00Z') + '.' };
          row.done();
          return;
        }
        state.said = word;
        readTask(t.id);
      });
    });

    ['taskSheetClose', 'ntCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('taskSheet', false); });
    });
    var ns = $('ntScope');
    if (ns) ns.addEventListener('change', ntScopeChanged);
    var ncl = $('ntClient');
    if (ncl) ncl.addEventListener('change', ntLoadMonths);
    var np = $('ntPaused');
    if (np) np.addEventListener('change', ntScopeChanged);
    var npub = $('ntPublish');
    if (npub) npub.addEventListener('change', ntPublishChanged);
    var nper = $('ntPeriod');
    if (nper) nper.addEventListener('change', function () { ntTouched.period = true; ntCodeHint(); ntPlanLine(); });
    /* A piece more, or one fewer. The new line's description takes the
       caret at a desk; under a finger the keyboard stays down until asked. */
    var nadd = $('ntAddPiece');
    if (nadd) nadd.addEventListener('click', function () {
      var row = ntAddPiece();
      if (row && !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) {
        row.querySelector('.piece-desc textarea').focus();
      }
    });
    var npcs = $('ntPieces');
    if (npcs) npcs.addEventListener('click', function (e) {
      var x = e.target.closest('.piece-x');
      if (!x) return;
      ntRemovePiece(x.closest('.piece'));
      $('ntAddPiece').focus();
    });
    /* A post's priority says its deadline under it; a type somebody chose is
       theirs, and the plan is counted again across the posts. */
    if (npcs) npcs.addEventListener('change', function (e) {
      var row = e.target.closest('.piece');
      if (!row) return;
      if (e.target.closest('.piece-pri')) ntPrioLine(row);
      if (e.target.closest('.piece-type')) { e.target.setAttribute('data-touched', ''); ntPlanGate(); }
    });
    var nom = $('ntOpenMonths');
    if (nom) nom.addEventListener('click', ntOpenMonths);
    var nwk = $('ntWeek');
    if (nwk) nwk.addEventListener('change', function () { ntTouched.week = true; ntCodeHint(); });
    var nd = $('ntDesc');
    if (nd) nd.addEventListener('input', ntCodeHint);
    var ng = $('ntGo');
    if (ng) ng.addEventListener('click', createTask);

    // Duplicate, generate, repeat
    ['dupClose', 'dupCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('dupSheet', false); });
    });
    /* Every name here is its own: `wire()` is one function scope, and a
       handler above reads its element lazily, so a second `var gp` would
       hand Group by the Preview button. */
    var dupGoBtn = $('dupGo');
    if (dupGoBtn) dupGoBtn.addEventListener('click', doDup);
    ['recClose', 'recCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('recSheet', false); });
    });
    var recFreqSel = $('recFreq');
    if (recFreqSel) recFreqSel.addEventListener('change', recFreqChanged);
    var recGoBtn = $('recGo');
    if (recGoBtn) recGoBtn.addEventListener('click', doRec);
    var recStopBtn = $('recStop');
    if (recStopBtn) recStopBtn.addEventListener('click', stopRec);

    // The engagement, the meeting, the hand-over
    ['engClose', 'engCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('engSheet', false); });
    });
    var engGoBtn = $('engGo');
    if (engGoBtn) engGoBtn.addEventListener('click', saveEng);
    if ($('engPlanned')) $('engPlanned').addEventListener('input', engAccounts);
    if ($('engReports')) $('engReports').addEventListener('change', function () { engWant = $('engReports').value; engAdsAuto = false; });
    ['meetClose', 'meetCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('meetSheet', false); });
    });
    var meetGoBtn = $('meetGo');
    if (meetGoBtn) meetGoBtn.addEventListener('click', saveMeet);
    var meetNaTick = $('meetNa');
    if (meetNaTick) meetNaTick.addEventListener('change', meetNaChanged);
    var meetModeSeg = $('meetMode');
    if (meetModeSeg) meetModeSeg.addEventListener('change', meetChannelChanged);
    var meetChan = $('meetChannel');
    if (meetChan) meetChan.addEventListener('change', meetChannelChanged);
    var meetDay = $('meetDate');
    if (meetDay) { meetDay.addEventListener('change', meetFloor); meetDay.addEventListener('input', meetFloor); }
    ['giveClose', 'giveCancel'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', function () { sheet('giveSheet', false); });
    });
    var giveGoBtn = $('giveGo');
    if (giveGoBtn) giveGoBtn.addEventListener('click', doGive);

    /* Captured, so it reads the confirm sheet before that sheet shuts itself
       on the same key; an inline picker's own Escape puts the picker back and
       is left to it. */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (e.target && e.target.closest && e.target.closest('.tinline-pick, .tdate-pick, .towner-pick')) return;
      /* A value being edited in place answers its own Escape: the value
         comes back and the sheet stays. */
      if (e.target && e.target.classList && e.target.classList.contains('askfield')) return;
      /* So does a row grown into its field (js/form.js §11: Add remark). */
      if (e.target && e.target.closest && e.target.closest('.xrow.is-open')) return;
      /* A question asked over the task answers its own Escape first. */
      var ask = document.getElementById('askSheet');
      if (ask && !ask.hidden) return;
      /* So does an open ⋯: Escape shuts the menu and hands focus back to its
         button, and the sheet under it stays where it was. */
      var menus = Array.prototype.filter.call(document.querySelectorAll(
        '#workMore, #dwMenu, .qitem .kmenu, .tlink-row .kmenu, #workQueue .team-act .kmenu, #cwList .team-act .kmenu'),
        function (m) { return !m.hidden; });
      if (menus.length) {
        menus.forEach(function (m) {
          m.hidden = true;
          var b = m.parentNode && m.parentNode.querySelector('.kmenu-btn');
          if (b) { b.setAttribute('aria-expanded', 'false'); try { b.focus(); } catch (x) {} }
        });
        e.stopPropagation();
        return;
      }
      var open = ['dueSheet', 'taskSheet', 'dupSheet', 'recSheet',
       'engSheet', 'meetSheet', 'giveSheet', 'tplSheet', 'tplEditSheet', 'stepSheet'].filter(function (id) {
        return $(id) && !$(id).hidden;
      });
      open.forEach(function (id) { sheet(id, false); });
      if ($('quickSheet') && !$('quickSheet').hidden) { closeQuick(); return; }
      /* The task sheet shuts on Escape once nothing is open over it. */
      if (!open.length) closeDrawer();
    }, true);
    /* The task sheet keeps a keyboard inside it while it is the top layer,
       and hands focus back to the row it came from when it shuts. */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var box = $('taskDrawer');
      if (!box || box.hidden) return;
      var over = document.querySelector('.sheet:not([hidden]):not(#taskDrawer)');
      if (over) return;
      var card = box.querySelector('.sheet-card');
      var f = Array.prototype.filter.call(card.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary'),
        function (el) { return el.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (!card.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === card)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* Three panes: the work, what happened to it, and how long it took. An
     address from before, naming Overview, Checklist or Links, opens Work. */

  // ---- The address ---------------------------------------------------------
  function urlState() {
    var q = {};
    if (state.view !== 'list') q.view = state.view;
    if (state.view === 'months' && state.wclient) q.wc = state.wclient.slug || state.wclient.id;
    if (state.view === 'outstation') {
      /* Until its script arrives, the address keeps what it said. */
      var here = new URLSearchParams(location.search);
      var oq = window.ADspaceOutstation ? window.ADspaceOutstation.urlPart()
        : { ov: here.get('ov'), om: here.get('om') };
      Object.keys(oq).forEach(function (k) { if (oq[k]) q[k] = oq[k]; });
    }
    /* The task open beside the list travels too, so a reload or a copied
       link lands on the list with that task open. */
    if (state.drawer && state.drawerFrom === 'work') q.open = state.drawer;
    return q;
  }

  /* Finished work is the only thing the period bounds, so the select draws
     only while finished work can be on the page. Returns whether it is now
     showing, so a caller knows whether the read has to run again. */
  function showPeriod() {
    var pd = $('workPeriod');
    /* The period bounds the finished work, so it is drawn only while
       finished work can be on the page. */
    var on = state.filter === 'done' || state.filter === 'all';
    if (pd) {
      pd.hidden = !on;
      /* Its name says what it bounds: finished work by when it was finished. */
      pd.setAttribute('aria-label', 'Completed');
      if (pd.value !== (state.period || 'month')) { pd.value = state.period || 'month'; if (window.ADspaceForm) window.ADspaceForm.paint(pd); }
    }
    return on;
  }

  function enter() {
    state.catAt = 0;
    state.waitDue = true;
    var nw = $('workNew');
    if (nw) nw.hidden = !may('ops', 'work');
    /* The bar's ⋯ holds Select tasks (Manage); the templates, the next
       number and the due dates are Settings' alone (2026-10-29). It is
       drawn only where something in it is offered, never as an empty menu. */
    var more = $('workMoreWrap');
    state.moreAny = may('ops', 'manage');
    if (more) more.hidden = !state.moreAny || state.view === 'outstation';
    if (state.selecting && !may('ops', 'manage')) state.selecting = false;
    ['list', 'board', 'calendar'].forEach(function (k) {
      var b = document.querySelector('#workViews [data-view="' + k + '"]');
      if (b) b.hidden = !may('ops.' + k, 'view');
    });
    /* Assigned and created are everybody's views. The whole
       team's queue is offered only where it can arrive: showing it where it
       cannot would offer a view that comes back empty and say nothing. */
    var all = $('workScopeAll');
    if (all) {
      var team = may('ops.all', 'view');
      all.hidden = !team;
      all.disabled = !team;
      if (!team && state.scope === 'all') { state.scope = 'mine'; if ($('workScope')) $('workScope').value = 'mine'; }
    }
    showPeriod();

    var params = new URLSearchParams(location.search);
    /* `task=` is the address the full record had; it opens the card now. */
    var peek = params.get('open') || params.get('task');
    state.wcWant = params.get('wc') || null;
    /* New month from a client's Engagements (2026-10-31): the sheet opens
       once that client's months are read. */
    state.newMonthWant = params.get('new') === 'month';
    applyView(params.get('view') || 'list');
    load();
    $('workList').hidden = false;
    /* A task named in the address opens beside the list, as it did when
       the link was copied. */
    if (peek) loadCatalogue(function () { openDrawer(peek); });
    else if (bridge.setUrl) bridge.setUrl();
  }

  // ---- The bell --------------------------------------------------------------
  /* A change somebody else made to a task you own, written by the database
     beside the event that caused it. Drawn on every route for every
     colleague, since a row is its reader's own (an HR letter reaches somebody
     with no My Work); the count is the unread rows and nothing else. Pressing one
     opens the task and marks the row read, which is the one write a browser
     makes to this table directly. */
  function signedIn() {
    var wrap = $('notifWrap');
    if (!wrap) return;
    var me = bridge.me && bridge.me();
    wrap.hidden = !(me && me.id);
    if (wrap.hidden) return;
    loadNotifs();
    /* The count was read once, when the console opened, so a change made
       while somebody was working never lit the bell until they reloaded. It
       is read again every minute while the tab is on the screen, and the
       moment somebody comes back to it. */
    /* It rides the page's one check a minute (js/maintenance.js,
       `page_pulse`, 2026-10-09), which answers upgrade mode and the
       announcements in the same request. */
    if (!state.notifPoll) {
      var M = window.ADspaceMaintenance;
      if (M && M.often) {
        state.notifPoll = true;
        M.often('bell', takeNotifs, loadNotifs, { bell: true });
      } else {
        state.notifPoll = setInterval(function () { if (!document.hidden) loadNotifs(); }, 60000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) loadNotifs(); });
      }
    }
    /* The Dashboard's rail count and its tab bar dot say what waits on you
       from whichever section the console opens on: Waiting for you is read
       once here, then again each time the Dashboard's Me tab draws. */
    if (!state.waitRead) {
      state.waitRead = true;
      loadWaiting();
    }
  }
  function takeNotifs(b) {
    if (!b || !Array.isArray(b.unread)) return;
    state.notifs = b.unread.concat(Array.isArray(b.earlier) ? b.earlier : []);
    paintNotifs();
  }
  function loadNotifs() {
    var me = bridge.me && bridge.me();
    if (!me || !me.id) return;
    /* Unread first, then the last week's read ones under Earlier, ten at
       most, so a notice marked read is still there to find again (the user,
       2026-10-08: "once marked as read all notifications disappears"). */
    var since = new Date(Date.now() - 7 * 86400000).toISOString();
    /* The read notices are a second read; one that cannot be built or
       answered leaves the unread list as it was, never the console. */
    /* A notice withdrawn (js/notice.js, 2026-10-09) leaves every bell:
       `hidden_at` is asked for until a database without the column refuses
       it once, and then the bell reads as it did before. */
    var shown = function (q) { return state.noHidden ? q : q.is('hidden_at', null); };
    var earlier;
    try {
      earlier = shown(db.from('ops_notifications').select('*').eq('team_member_id', me.id))
        .gte('created_at', since).not('read_at', 'is', null).order('created_at', { ascending: false }).limit(10);
    } catch (e) { earlier = Promise.resolve(null); }
    Promise.all([
      shown(db.from('ops_notifications').select('*').eq('team_member_id', me.id))
        /* One past the thirty drawn, so the count can say 30+ (review
           2026-11-24: thirty read as exactly thirty). */
        .is('read_at', null).order('created_at', { ascending: false }).limit(31),
      Promise.resolve(earlier).catch(function () { return null; })
    ]).then(function (rs) {
      if (!rs[0] || rs[0].error) {
        if (!state.noHidden && rs[0] && rs[0].error && /hidden_at/.test(String(rs[0].error.message || ''))) { state.noHidden = true; loadNotifs(); }
        return;
      }
      state.notifs = (rs[0].data || []).concat((rs[1] && !rs[1].error && rs[1].data) || []);
      paintNotifs();
    }).catch(function () {});
  }
  function notifRow(x) {
    /* Each notice leads with the glyph of the section it opens, the rail's
       own drawing (2026-10-08). A notice a colleague sent (2026-10-09) says
       who sent it, its title wraps, and its message opens whole on a press. */
    var g = bridge.glyph ? bridge.glyph(notifSection(x)) : '';
    var notice = x.kind === 'notice';
    return '<button class="notif-item' + (g ? ' has-tile' : '') + (x.read_at ? ' is-read' : '') +
      (notice ? ' is-notice' + (state.noticeOpen === x.id ? ' is-open' : '') : '') + '" type="button" data-id="' + esc(x.id) + '"' +
      (notice && x.body ? ' aria-expanded="' + (state.noticeOpen === x.id) + '"' : '') + '>' +
      (g ? '<span class="notif-tile">' + g + '</span>' : '') +
      '<b>' + esc(x.title || '') + '</b>' +
      (x.body ? '<span class="notif-msg">' + esc(x.body) + '</span>' : '') +
      '<small>' + esc((notice && x.from_name ? 'From ' + x.from_name + ' · ' : '') + niceTime(x.created_at)) + '</small></button>';
  }
  function paintNotifs() {
    var unread = state.notifs.filter(function (x) { return !x.read_at; });
    var read = state.notifs.filter(function (x) { return x.read_at; });
    var n = unread.length, count = $('notifCount'), list = $('notifList');
    if (count) { count.hidden = !n; count.textContent = n > 30 ? '30+' : String(n); }
    var btn = $('notifBtn');
    if (btn) btn.setAttribute('aria-label', n ? 'Notifications, ' + n + ' unread' : 'Notifications');
    if ($('notifAll')) $('notifAll').hidden = !n;
    if (!list) return;
    list.innerHTML = (n ? unread.slice(0, 30).map(notifRow).join('') : '<p class="notif-empty">Nothing unread.</p>') +
      (read.length ? '<p class="notif-earlier">Earlier</p>' + read.map(notifRow).join('') : '');
    Array.prototype.forEach.call(list.querySelectorAll('.notif-item'), function (b) {
      b.addEventListener('click', function () { openNotif(b.getAttribute('data-id')); });
    });
  }
  /* The section a notice opens, as openNotif below decides it. */
  /* An asset notice is the reader's own unless its link opens Team. */
  function assetMine(x) { return !/[?&]s=team\b/.test(String(x.link || '')); }
  function notifSection(x) {
    if (!x.task_id && /^asset\./.test(x.kind || '')) return assetMine(x) ? 'mine' : 'team';
    if (!x.task_id && x.kind === 'notice') return 'team';
    if (!x.task_id && /^abroad\./.test(x.kind || '')) return 'team';
    if (!x.task_id && /^(perf|health)\./.test(x.kind || '')) return x.kind === 'perf.disputed' ? 'team' : 'mine';
    if (!x.task_id && x.kind === 'hr.letter') return 'mine';
    if (!x.task_id && x.kind === 'personnel.request') return 'mine';
    if (!x.task_id && x.kind === 'personnel.probation') return 'team';
    if (!x.task_id && /^hiring\./.test(x.kind || '')) return 'team';
    if (!x.task_id && /^creator\./.test(x.kind || '')) return 'campaigns';
    if (!x.task_id && x.report_id) return 'reports';
    if (!x.task_id && x.script_id) return 'scripts';
    if (!x.task_id && x.supplier_id) return 'suppliers';
    if (!x.task_id && x.client_id) return 'clients';
    return 'work';
  }
  function markRead(ids, quiet, all) {
    var now = new Date().toISOString();
    state.notifs.forEach(function (x) { if (ids.indexOf(x.id) > -1 && !x.read_at) x.read_at = now; });
    /* `quiet` keeps the list as it is (a notice read in place) and moves
       only the count; the row joins Earlier on the next read. */
    if (quiet) {
      var n = state.notifs.filter(function (x) { return !x.read_at; }).length;
      if ($('notifCount')) { $('notifCount').hidden = !n; $('notifCount').textContent = n > 30 ? '30+' : String(n); }
      if ($('notifBtn')) $('notifBtn').setAttribute('aria-label', n ? 'Notifications, ' + n + ' unread' : 'Notifications');
      if ($('notifAll')) $('notifAll').hidden = !n;
      ids.forEach(function (id) {
        var b = document.querySelector('#notifList .notif-item[data-id="' + id + '"]');
        if (b) b.classList.add('is-read');
      });
    } else paintNotifs();
    /* Mark all read is one write over every unread notice of the reader's,
       those past the thirty drawn included, never one request a notice. */
    var me = bridge.me && bridge.me();
    if (all && me && me.id) {
      db.from('ops_notifications').update({ read_at: now }).eq('team_member_id', me.id).is('read_at', null).select('id')
        .then(function () {}).catch(function () {});
      return;
    }
    ids.forEach(function (id) {
      db.from('ops_notifications').update({ read_at: now }).eq('id', id).then(function () {}).catch(function () {});
    });
  }
  function openNotif(id) {
    var x = state.notifs.filter(function (n) { return n.id === id; })[0];
    if (!x) return;
    /* What a notice opens below may be drawn by a section's own script,
       fetched first where this visit has not yet (ON DEMAND, 2026-11-22);
       one that cannot be fetched opens the section, which says so. */
    var when = function (sec, fn) {
      if (!bridge.whenSection) { fn(); return; }
      bridge.whenSection(sec, fn).catch(function () { if (bridge.show) bridge.show(sec); });
    };
    /* A notice opens nowhere: a press reads it where it is, its message
       whole, and marks it read; a second press folds it. */
    if (x.kind === 'notice' && !x.task_id) {
      /* In place, never redrawn: a press whose row left the page would read
         as a press outside the bell and shut it. */
      state.noticeOpen = state.noticeOpen === id ? null : id;
      Array.prototype.forEach.call(document.querySelectorAll('#notifList .notif-item.is-notice'), function (b) {
        var on = b.getAttribute('data-id') === state.noticeOpen;
        b.classList.toggle('is-open', on);
        if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', String(on));
      });
      if (!x.read_at) markRead([id], true);
      return;
    }
    shutBell();
    markRead([id]);
    /* An asset notice of the reader's own opens My records › Assets; one to
       HR or an admin follows its link to Team › Assets below. */
    if (!x.task_id && /^asset\./.test(x.kind || '') && assetMine(x)) {
      history.replaceState(null, '', '/admin/?s=mine&view=assets');
      when('mine', function () {
        if (window.ADspacePerf && window.ADspacePerf.openView) window.ADspacePerf.openView('assets');
        else if (bridge.show) bridge.show('mine');
      });
      return;
    }
    /* A notice with a link opens it in a tab of its own: the outstation
       record after an on-site meeting (2026-10-09). */
    if (x.link && /^https:\/\//i.test(x.link)) {
      /* A link to a console page (a creator's payment details to review, a
         payment request) opens here, never a second console in a new tab
         (2026-11-13). */
      var lu = null;
      try { lu = new URL(x.link); } catch (e) {}
      var home = String((window.ADSPACE_ORG || {}).verifyUrl || '').split('/')[0];
      if (lu && lu.pathname === '/admin/' && (lu.host === location.host || lu.host === home)) {
        var ls = new URLSearchParams(lu.search).get('s');
        history.replaceState(null, '', '/admin/' + lu.search);
        if (ls && bridge.show) bridge.show(ls);
        return;
      }
      window.open(x.link, '_blank', 'noopener');
      return;
    }
    /* A performance review is not a task: a released or answered month opens
       the person's own record, a dispute opens the team's month. */
    if (!x.task_id && /^(perf|health)\./.test(x.kind || '')) {
      if (x.kind === 'perf.disputed') {
        when('team', function () { if (window.ADspacePerf) window.ADspacePerf.openTeam(); });
        return;
      }
      /* A reminder, a recognition or a request to talk opens the My
         records view it is about (2026-10-07; Recognition 2026-11-22). */
      var mv = x.kind === 'perf.recognition' ? 'recognition'
        : /^health\./.test(x.kind) ? 'health' : 'reviews';
      history.replaceState(null, '', '/admin/?s=mine' + (mv !== 'reviews' ? '&view=' + mv : ''));
      when('mine', function () {
        if (window.ADspacePerf && window.ADspacePerf.openView) window.ADspacePerf.openView(mv);
        else if (bridge.show) bridge.show('mine');
      });
      return;
    }
    /* An overseas request opens the colleague's record, where it is
       decided (2026-10-24; the user: approval sits on each colleague's
       record): the request its key names, else the waiting request whose
       colleague the title names, else the Team list. A decision told to the colleague opens nothing. */
    /* A usage notice opens Usage and limits in Settings (2026-11-18). */
    if (!x.task_id && /^usage\./.test(x.kind || '')) {
      history.replaceState(null, '', '/admin/?s=settings');
      when('settings', function () {
        if (bridge.show) bridge.show('settings');
        setTimeout(function () { if (window.ADspaceSettings && window.ADspaceSettings.openUsage) window.ADspaceSettings.openUsage(); }, 0);
      });
      return;
    }
    /* A delete request opens the list it waits in (js/delreq.js). */
    if (!x.task_id && /^delete\./.test(x.kind || '')) {
      if (window.ADspaceDelReq) window.ADspaceDelReq.open();
      return;
    }
    if (!x.task_id && x.kind === 'abroad.request') {
      var abName = String(x.title || '').split(' · ').slice(1).join(' · ').trim();
      var abGo = function (id) { when('team', function () { abGoNow(id); }); };
      var abGoNow = function (id) {
        history.replaceState(null, '', '/admin/?s=team' + (id ? '&member=' + encodeURIComponent(id) : ''));
        if (window.ADspaceTeam && window.ADspaceTeam.fromUrl) window.ADspaceTeam.fromUrl();
        if (bridge.show) bridge.show('team');
        /* As search opens a colleague: on Members, the tab last used aside. */
        var tab = document.querySelector('#teamTabs .tab[data-tab="members"]');
        if (tab && !tab.classList.contains('is-on') && !tab.closest('[hidden]')) tab.click();
      };
      Promise.resolve(db.rpc('abroad_list')).then(function (r) {
        var rows = (r && !r.error && r.data && r.data.rows) || [];
        /* The notice's key names its request (abroad:{id}:…), so two
           colleagues of one name are never confused; the name is the fallback. */
        var abId = (String(x.dedupe_key || '').match(/^abroad:([^:]+):/) || [])[1];
        var hit = (abId && rows.filter(function (a) { return a.id === abId; })[0]) ||
          rows.filter(function (a) { return a.name === abName && a.status === 'waiting'; })[0] ||
          rows.filter(function (a) { return a.name === abName; })[0];
        abGo(hit && hit.member);
      }).catch(function () { abGo(null); });
      return;
    }
    /* A request for the employee record opens the colleague's Personnel
       (2026-11-16); a probation review due opens that colleague's
       Personnel, whose salary asks the caution and the master code first.
       The notice names nobody: its key carries the colleague's id alone. */
    if (!x.task_id && x.kind === 'personnel.request') {
      history.replaceState(null, '', '/admin/?s=mine&view=personnel');
      when('mine', function () {
        if (window.ADspacePerf && window.ADspacePerf.openView) window.ADspacePerf.openView('personnel');
        else if (bridge.show) bridge.show('mine');
      });
      return;
    }
    if (!x.task_id && x.kind === 'personnel.probation') {
      var pm = (String(x.dedupe_key || '').match(/^personnel\.probation:([^:]+):/) || [])[1];
      when('team', function () { probationNow(pm); });
      return;
    }
    function probationNow(pm) {
      if (pm && window.ADspacePersonnel) window.ADspacePersonnel.probation(pm);
      history.replaceState(null, '', '/admin/?s=team' + (pm ? '&member=' + encodeURIComponent(pm) + '&mtab=personnel' : ''));
      if (window.ADspaceTeam && window.ADspaceTeam.fromUrl) window.ADspaceTeam.fromUrl();
      if (bridge.show) bridge.show('team');
      var ptab = document.querySelector('#teamTabs .tab[data-tab="members"]');
      if (ptab && !ptab.classList.contains('is-on') && !ptab.closest('[hidden]')) ptab.click();
      return;
    }
    /* A letter shared with the colleague opens their Letters. */
    if (!x.task_id && x.kind === 'hr.letter') {
      history.replaceState(null, '', '/admin/?s=mine&view=letters');
      when('mine', function () {
        if (window.ADspacePerf && window.ADspacePerf.openLetters) window.ADspacePerf.openLetters();
        else if (bridge.show) bridge.show('mine');
      });
      return;
    }
    /* A report's review, confirmation or send back opens the report. */
    if (!x.task_id && x.report_id) {
      history.replaceState(null, '', '/admin/?s=reports&report=' + encodeURIComponent(x.report_id));
      if (bridge.show) bridge.show('reports');
      return;
    }
    /* A client's decision on a video script opens the script. */
    if (!x.task_id && x.script_id) {
      history.replaceState(null, '', '/admin/?s=scripts&script=' + encodeURIComponent(x.script_id));
      if (bridge.show) bridge.show('scripts');
      return;
    }
    /* A supplier's details sent on its form open the supplier (2026-10-18). */
    if (!x.task_id && x.supplier_id) {
      history.replaceState(null, '', '/admin/?s=suppliers&supplier=' + encodeURIComponent(x.supplier_id));
      if (bridge.show) bridge.show('suppliers');
      return;
    }
    /* A quotation made or a Letter of Offer requested on the website opens
       the lead's Services (2026-10-14). */
    if (!x.task_id && x.client_id) {
      /* Billing details sent on the details form open its Billing (2026-10-14). */
      history.replaceState(null, '', '/admin/?s=clients&client=' + encodeURIComponent(x.client_id) + '&tab=' + (x.kind === 'client.details' ? 'billing' : 'services'));
      if (bridge.show) bridge.show('clients');
      return;
    }
    /* A client paused or ended opens the list, where its open work heads
       the queue as urgent delivery; the noon reminder to add tasks and the
       count of tasks that need the reader open it too. */
    if (!x.task_id && (x.kind === 'client_left' || x.kind === 'tasks.empty' || x.kind === 'tasks.nudge')) {
      history.replaceState(null, '', '/admin/?s=work');
      if (bridge.show) bridge.show('work');
      return;
    }
    if (!x.task_id) return;
    /* On My Work the task opens beside the list; from anywhere else the
       address comes first, because My Work reads it on entry. */
    if ($('sectionWork') && !$('sectionWork').hidden && !$('workList').hidden) { openDrawer(x.task_id); return; }
    history.replaceState(null, '', '/admin/?s=work&open=' + encodeURIComponent(x.task_id));
    if (bridge.show) bridge.show('work');
  }
  function shutBell() {
    var menu = $('notifMenu'), btn = $('notifBtn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function wireBell() {
    var btn = $('notifBtn'), menu = $('notifMenu');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      if (open) loadNotifs();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) { var first = menu.querySelector('.notif-item, #notifAll'); if (first) first.focus({ preventScroll: true }); }
    });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !e.target.closest('#notifWrap')) shutBell();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) { shutBell(); btn.focus(); }
    });
    var all = $('notifAll');
    if (all) all.addEventListener('click', function () {
      markRead(state.notifs.filter(function (x) { return !x.read_at; }).map(function (x) { return x.id; }), false, true);
    });
  }

  wire();
  window.ADspaceOps = {
    taskSearch: taskSearch,
    /* The Dashboard's "Yes, yesterday": the task's step sheet, its day set
       to the day the hand-over happened (QR, 2026-12-09). */
    stepOn: function (id, key, day, after) {
      var t = state.mineRaw[id];
      if (t) openHand(t, key, { on: day, after: after });
    },
    /* A task's remarks as they now stand, for the Assistant's task_detail too. */
    commentsOf: commentsOf,
    /* A date move's reason in words, for a report's delayed post too (2026-11-05). */
    reasonWord: function (k) { return reasonWord(k); },
    /* A Meet answer in the team's words, for the client's Calls and visits too. */
    meetSaid: function (d) { return meetSaid(d); },
    /* The message to a client for a meeting outside a month (2026-10-31). */
    meetingMessage: meetingMessage,
    /* The step a task takes next, as the task's own step card names it, and
       a refusal in My Work's words: for the Assistant's Move card (release
       3, 2026-11-30). The workflows are read once where My Work has not. */
    nextStage: function (t) {
      var ready = state.workflows.length && Object.keys(state.stages).length ? Promise.resolve() : Promise.all([
        db.from('ops_workflows').select('id, key, name, active').order('key'),
        db.from('ops_workflow_stages').select('*').order('position')
      ]).then(function (r) {
        if (r[0].error || r[1].error) throw new Error('The workflow could not be read. Try again.');
        state.workflows = r[0].data || [];
        (r[1].data || []).forEach(function (s) { state.stages[s.workflow_id + '|' + s.key] = s; });
      });
      return ready.then(function () {
        var k = nextOf(t);
        if (!k) return null;
        var word = function (key) { return isEveryday(t) ? (PLAIN[plainOfKey(key)] || {}).word || labelOfStage(t, key) : labelOfStage(t, key); };
        var to = state.stages[t.workflow_id + '|' + k];
        return { key: k, word: word(k), from: t.stage_key, fromWord: word(t.stage_key),
          back: nextsOf(Object.assign({}, t, { stage_key: k }), to).indexOf(t.stage_key) > -1 };
      });
    },
    said: function (code, t, d) { return said(code, t, d); },
    enter: enter, urlState: urlState, signedIn: signedIn, openNumbering: openNumbering,
    /* Task templates, from Settings' Templates group (2026-10-29). */
    openTemplates: function () { openTpl(); },
    /* Settings, Templates: Meeting message (2026-10-29). */
    openMeetMessage: openMeetMessage,
    meetMessageLine: meetMessageLine,
    /* Add task, from anywhere: the tab bar's My Work held down. */
    /* With a prefill (a report's Next batch, 2026-11-13): the client, the
       title, the brief, and what to do once it is made. */
    add: function (pre) { if (may('ops', 'work')) openQuick(pre && pre.link ? pre : null); },
    reload: function () { if (state.task) readTask(state.task.id); },
    /* The client record's Work pane: drawn by this script into that pane. */
    clientWork: clientWork,
    /* The tasks a campaign or content set is named by, and their rows. */
    recordTasks: recordTasks,
    recordTaskRows: recordTaskRows,
    /* The Dashboard's Me tab (2026-11-13). */
    mine: mine,
    open: function (id) { openDrawer(id); }
  };
  if (bridge.opsReady) bridge.opsReady();
  if (bridge.me && bridge.me()) signedIn();
  /* My Work's ⋯ › Task templates (the Settings review R3). */
  if (window.ADspaceAdmin && window.ADspaceAdmin.tool) window.ADspaceAdmin.tool('tasktpl', function () { openTpl(); });
})();

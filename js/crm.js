/*
 * Clients — the CRM.
 *
 * The company list is the root of everything else in the portal. A lead is
 * entered here by anyone, the sales team works it through calls and visits,
 * and it becomes an active client only once every detail an e-invoice needs
 * is on file. Only an active client can be given content to review or a
 * creator campaign to choose from. Content Review and Creator Campaigns pick
 * from this list; neither creates a company.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  /* Clients and colleagues in a picker lead with their code (js/form.js). */
  var F = window.ADspaceForm;

  /* Every form on this route is the portal's one form sheet, so it opens and
     shuts through the one file that knows how (`js/sheet.js`): the scrim that
     refuses to throw typed work away, Escape, the focus trap, and focus handed
     back to the control that opened it. They were `.panel` blocks that
     unfolded at the top of the section or in place of the record's head, so on
     a phone pressing Edit put the form a screen away from the row and read as
     nothing having happened. Nothing inside is focused: a field taking focus
     on a phone raises the keyboard and zooms the page past the rest of the
     form, and the first field is rarely the one somebody came to change. */
  function openSheet(id, opener, onClose) {
    window.ADspaceSheet.show($(id), { opener: opener || null, onClose: onClose || null });
  }
  function shutSheet(id) {
    var box = $(id);
    if (window.ADspaceSheet.isOpen(box)) window.ADspaceSheet.close();
    else box.hidden = true;
  }
  /* The close mark in a sheet's head does what Cancel does, so it presses it
     rather than keeping a second copy of whatever Cancel has to put back. */
  function sheetClose(closeId, cancelId) {
    var x = $(closeId);
    if (x) x.addEventListener('click', function () { $(cancelId).click(); });
  }
  var bridge = window.ADspaceAdmin || {};
  var log = bridge.log || function () {};
  /* What a save changed, field by field (js/records.js). */
  function changed(before, after, fields, o) {
    return window.ADspaceRecords ? window.ADspaceRecords.changes(before, after, fields, o) : '';
  }
  var actor = bridge.actor || function () { return ''; };
  var actorName = bridge.actorName || actor;
  /* A logged address read as a person, through the console's one map. */
  var whoName = bridge.whoName || function (e) { return e || ''; };
  var setUrl = bridge.setUrl || function () {};
  /* A pane is a move somebody made, not a note of where the page ended up, so
     it pushes a history entry and Back and Forward walk the record. */
  var pushUrl = bridge.pushUrl || setUrl;
  var restoreScroll = bridge.restoreScroll || function () {};
  var MON = window.ADspaceMoney;

  function maySeeActivity() {
    return Boolean(bridge.may && bridge.may('activity', 'view'));
  }
  /* A part of the section: the pane's own level where the group set one, the
     section's where it did not. Billing was a switch beside the ladder until
     2026-09-22 and is `clients.billing` now. */
  function mayPart(part, level) {
    return Boolean(bridge.may && bridge.may(part, level || 'work'));
  }
  function maySeeBilling() { return mayPart('clients.billing', 'view'); }
  /* CLIENT SCOPE (2026-10-03): a lead answers to `clients.leads` and a past
     client to `clients.past` as well as to Clients, each part falling back to
     the section where it is unset, as the database's `client_row_seen` reads
     them. A stage a person may not work is offered greyed, and a record in
     one is read and not moved. */
  function bandKey(stage) {
    return ['lead', 'contacted', 'proposal'].indexOf(stage || 'lead') > -1 ? 'clients.leads'
      : stage === 'past' ? 'clients.past' : 'clients';
  }
  function bandMay(stage, level) {
    var k = bandKey(stage);
    return mayPart('clients', level) && (k === 'clients' || mayPart(k, level));
  }
  /* The tabs that carry `data-part` draw only where that part is readable. */
  function gateTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('#crmTabs [data-part]'), function (b) {
      b.hidden = !mayPart(b.getAttribute('data-part'), 'view');
    });
    /* A tab of several parts (Services with Documents, Account) is drawn
       where any one is readable. */
    Array.prototype.forEach.call(document.querySelectorAll('#crmTabs [data-parts]'), function (b) {
      b.hidden = !b.getAttribute('data-parts').split(' ').some(function (k) { return mayPart(k, k === 'reports.whitelabel' ? 'work' : 'view'); });
    });
    /* Issue document is a client letter, which either part issues as the
       database's `register_may('client', …)` allows it (2026-10-22). */
    var issue = $('crmIssueDoc');
    if (issue) issue.hidden = !(mayPart('clients.documents', 'work') || mayPart('register.documents', 'work'));
  }

  function esc(s) { return window.ADspaceWords.esc(s); }
  function msg(id, text, kind) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  /* One maker of link keys, in js/api.js (never Math.random: the key is the
     only thing between the link and the client's content). */
  function token() { return window.ADspaceAPI.accessToken(); }
  function val(id) { return ($(id).value || '').trim(); }

  /* A client's address. The record used to travel in the URL as a UUID, which
     nobody reads or recognises; the slug is the name, lowercased and hyphened.
     It is set once from the name and never follows a rename, because an
     address that moves under the people holding it is worse than one that
     reads a little out of date. */
  function slugify(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  }
  // Every row of a read, a thousand at a time (`ADspaceAPI.readPages`).
  function readPages(make) { return window.ADspaceAPI.readPages(make, 50000); }
  // A clash takes a number rather than failing; the database index is the
  // final word, so a race loses the insert and not the slug.
  function uniqueSlug(name, then) {
    var want = slugify(name) || 'client';
    readPages(function () { return db.from('clients').select('slug').ilike('slug', want + '%').order('id'); }).then(function (r) {
      var used = {};
      (r.data || []).forEach(function (x) { if (x.slug) used[String(x.slug).toLowerCase()] = true; });
      if (!used[want]) { then(want); return; }
      for (var i = 2; i < 300; i++) { if (!used[want + '-' + i]) { then(want + '-' + i); return; } }
      then(want + '-' + Date.now().toString(36));
    }, function () { then(want); });
  }
  /* The next number after a slug the index refused: `client` → `client-2`. */
  function nextSlug(slug, tries) {
    var m = /^(.*)-(\d+)$/.exec(slug), base = m ? m[1] : slug, n = m ? Number(m[2]) + 1 : 2;
    return tries > 8 ? base + '-' + Date.now().toString(36) : base + '-' + n;
  }
  /* A client's address and the client it names: js/admin.js's one copy
     (`ADspaceAdmin.clientKey`, `clientByKey`), a slug now, a UUID in
     anything shared before. */
  function clientByKey(key, then) { bridge.clientByKey(key, then); }
  // The address of a client, wherever one is built.
  function keyOf(c) { return bridge.clientKey(c); }
  /* Who logged a call or visit, by name. Entries logged before 2026-10-15
     hold the sign-in email; it is read as the colleague's name, and an
     address no active colleague holds is left unsaid. */
  function whoLogged(tc) {
    var v = String(bridge.whoIs(tc && tc.by_whom_id, tc && tc.by_whom) || '');
    return v.indexOf('@') < 0 ? v : '';
  }


  function niceDate(d) {
    if (!d) return '';
    /* Days are Malaysia's (js/clock.js), whatever the device's clock: a day
       stays itself, a moment reads as its day here. */
    return ADspaceClock.date(String(d).length > 10 ? d : String(d).slice(0, 10)) || String(d);
  }
  function today() { return ADspaceClock.today(); }

  /* Stage is the one word that tells the team how to treat someone. The list
     is grouped by it: leads being worked at the top, the clients we are
     serving below, and the ones that have ended at the bottom. */
  /* The word and the colour come from js/words.js, so a stage cannot read one
     way here and another on the client's page. What stays here is the only
     part the client page has no use for: which group of the list it falls in. */
  var W = window.ADspaceWords;
  var STAGES = [['lead', 'leads'], ['contacted', 'leads'], ['proposal', 'leads'],
                ['active', 'clients'], ['paused', 'paused'], ['past', 'past']]
    .map(function (g) { return [g[0], W.en.stage[g[0]], W.tone(g[0]), g[1]]; });
  /* Why a client was paused or ended (the user, 2026-10-04: required, so
     the Sales view says why clients leave as well as how many). Stored
     keys; the words are these. */
  var LEAVE = [['budget', 'Budget'], ['results', 'Results'], ['in_house', 'Moved in-house'],
               ['closed', 'Business closed'], ['no_reply', 'No reply'], ['completed', 'Completed'],
               ['other', 'Other']];
  /* Completed is a one-time project finished as agreed (2026-11-15):
     offered only for a move to Past of a client once Active (Active, or
     Paused after Active), never for Paused or a lead, and never counted as
     churn (js/sales.js). */
  function wasActive(log) {
    return (log || []).some(function (e) { return e && e.stage === 'active'; });
  }
  function leaveFor(stage, before, keep) {
    var ok = stage === 'past' && wasActive(before);
    return LEAVE.filter(function (o) { return o[0] !== 'completed' || ok || keep === 'completed'; });
  }
  function leaveWord(k) {
    for (var i = 0; i < LEAVE.length; i++) if (LEAVE[i][0] === k) return LEAVE[i][1];
    return '';
  }
  /* Three bands, in the order somebody works them.
     **Leads first**, because speed to first contact is the number that moves
     conversion and a lead under a hundred and eighty clients is a lead nobody
     rings. **Clients** is the working book of business — active and paused —
     and is named Clients rather than Active clients because a paused client is
     still a client and reads wrong filed under an ending. **Past clients** are
     ended engagements: still clients, still holding their number, and folded
     shut by default because nobody opens this page to read them. The fold is
     remembered, so somebody who does open it keeps it open. */
  var GROUPS = [
    ['leads',   'Leads'],
    ['clients', 'Clients'],
    /* Paused is a band of its own (the user, 2026-10-08), folded open by
       default: a paused client is still a client, but read apart. */
    ['paused',  'Paused'],
    ['past',    'Past clients']
  ];
  var SHUT_BY_DEFAULT = { past: true };
  /* The fold is remembered by ADspaceGroup under the route, so a Past
     clients card shut on Monday is shut on Tuesday. */
  var GRP = window.ADspaceGroup;
  function bandShut(key, lone) { return GRP.shut('clients', key, SHUT_BY_DEFAULT[key], lone); }
  /* The industries a client is put in, from the list kept in Settings
     (`industries_list`, 2026-11-04): A to Z with Other last, read once a
     visit as the form first opens. */
  var industries = { rows: null, asked: null };
  function readIndustries() {
    if (!industries.asked) {
      industries.asked = db.rpc('industries_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('industries');
        industries.rows = r.data;
      }).catch(function () { industries.asked = null; });
    }
    return industries.asked;
  }
  /* The list, and the one this client holds where the list no longer
     does, so a save never clears it; chosen by id. */
  function fillIndustry(keep, keepName) {
    var on = (industries.rows || []).map(function (i) { return [i.id, i.name]; });
    if (keep && !on.some(function (i) { return i[0] === keep; })) on.push([keep, keepName || keep]);
    $('crmIndustry').innerHTML = '<option value="">Not set</option>' +
      on.map(function (i) { return '<option value="' + esc(i[0]) + '">' + esc(i[1]) + '</option>'; }).join('');
    $('crmIndustry').value = keep || '';
  }
  function industryName(id, held) {
    if (!id) return '';
    var i = (industries.rows || []).filter(function (x) { return x.id === id; })[0];
    return i ? i.name : (held || '');
  }
  /* A list that could not be read is said under the field, with Try again,
     never left as a picker of Not set alone (review 3). */
  function industryFailed(on) {
    var m = $('crmIndMsg');
    if (!m) return;
    m.hidden = !on;
    if (on) m.innerHTML = 'Could not load the industries. <button class="linkbtn" type="button" id="crmIndRetry">Try again</button>';
  }
  var LANG_WORD = { en: 'English', zh: '中文' };
  var KIND_WORD = W.line.touchKind;

  /* A stage set ahead (CLIENT STAGE AHEAD, 2026-11-24; the user: "if some
     client has told us to end for the following month, so we could mark it
     first"): Paused or Past from a later day in Malaysia, with the reason
     and note the move will carry. The client stays in its stage until the
     day; the database's morning job moves it then (`clients_stage_due`). */
  var AHEAD_COLS = ['stage_next', 'stage_next_on', 'stage_next_reason', 'stage_next_note'];
  function aheadDay(c, o) {
    var CK = window.ADspaceClock;
    return c && c.stage_next_on && CK ? CK.date(String(c.stage_next_on).slice(0, 10), o || {}) : '';
  }
  /* "Past from 1 Dec 2026", the same words on the record and, without the
     year, the list's chip. */
  function aheadWord(c, o) {
    return c && c.stage_next ? window.ADspaceWords.line.stageFrom(stageWord(c.stage_next)[1], aheadDay(c, o)) : '';
  }
  function stageWord(v) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i][0] === v) return STAGES[i];
    return STAGES[0];
  }

  /* The stage clock is the database's to set, so after a move the row is read
     back rather than patched from here: a guessed timestamp is a timestamp
     that disagrees with the one every other screen will load. */
  function refreshClient(c, then) {
    db.from('clients').select('stage_since, stage_log, updated_at, ' + AHEAD_COLS.join(', ')).eq('id', c.id).single().then(function (r) {
      if (r && r.data) {
        c.updated_at = r.data.updated_at;
        c.stage_since = r.data.stage_since;
        c.stage_log = r.data.stage_log;
        var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
        if (mine) { mine.stage_since = r.data.stage_since; mine.stage_log = r.data.stage_log; }
        AHEAD_COLS.forEach(function (k) { c[k] = r.data[k] == null ? null : r.data[k]; if (mine) mine[k] = c[k]; });
      }
      then();
    }).catch(function () { then(); });
  }

  /* How long, in the units a sales cycle is actually discussed in. An hour's
     precision on a two week stall is noise, and "487 days" is a number nobody
     reads, so days give way to months once a stage has run long enough that
     the exact day has stopped mattering. */
  /* Calendar days in Malaysia, as the dates beside them read (2026-10-10:
     a stage begun at 3:59pm on 9 Oct read Today at noon on 10 Oct, because
     whole 24 hours were counted rather than days on the calendar). */
  function myDay(t) { return window.ADspaceClock.dayNo(t); }
  function daysBetween(from, to) { return Math.max(0, myDay(to) - myDay(from)); }
  function daysSince(iso) {
    if (!iso) return null;
    var t = Date.parse(iso);
    if (isNaN(t)) return null;
    return daysBetween(t, Date.now());
  }
  function spanWord(days) {
    if (days === null) return '';
    if (days === 0) return 'Today';
    if (days === 1) return '1 day';
    if (days < 60) return days + ' days';
    var m = Math.round(days / 30.44);
    return m + (m === 1 ? ' month' : ' months');
  }
  function ageWord(c) { return spanWord(daysSince(c && c.stage_since)); }

  /* When a stage has run longer than it should have.
     Calendar days, not working days: a lead that came in on Friday is just as
     cold on Monday morning, and a client waiting on a proposal does not count
     our weekends. Lead is 48 hours, the window to make first contact, so it
     is measured in hours rather than whole days or a lead keyed in this
     morning would read overdue tomorrow. Proposal sent is 21 days, the
     longest a proposal should sit unanswered; a week is normal, so nothing is
     flagged before then without a second threshold saying so.
     Contacted carries no limit until somebody sets one: a number nobody has
     chosen is not one to invent at scanning time, and a wrong one trains the
     team to ignore the mark. */
  /* The two limits are settings an admin changes (the Clients bar's ⋯,
     Follow-up limits; `app_settings`, 2026-10-05), read in hours. */
  /* A VIC lead waits less (2026-10-15): its own two limits, Business
     settings beside the standard ones, for a client that is VIC. */
  function staleH(c) {
    var S = window.ADspaceMoney.setting;
    if (c && isVic(c.id)) return { lead: S('vic_lead_followup_hours'), proposal: S('vic_proposal_followup_days') * 24 };
    return { lead: S('lead_followup_hours'), proposal: S('proposal_followup_days') * 24 };
  }
  function isStale(c) {
    var limit = staleH(c)[(c && c.stage) || 'lead'];
    if (!limit || !c || !c.stage_since) return false;
    var t = Date.parse(c.stage_since);
    return !isNaN(t) && (Date.now() - t) / 3600000 >= limit;
  }

  /* The journey as rows: when each stage began and how long it took, with the
     current one still running. Read from the stamped history the trigger
     writes, not from the activity record, because the record is a log of what
     people did and this is a fact about the client.

     Each row's duration is one of the turnarounds the team wants to average
     later: time in Lead is how long a lead waited to be contacted, time in
     Contacted is how long from first contact to a proposal, time in Proposal
     sent is how long it took to close, and time in Active is how long this
     client has been engaged. Nothing new is stored for any of it — the
     history is already there, so a report over every client needs no field
     and no backfill. */
  function journeyOf(c) {
    var log = (c && c.stage_log) || [];
    /* A record whose history predates the clock still knows when its current
       stage began, so it says that much rather than nothing. */
    if (!log.length && c && c.stage_since) log = [{ stage: c.stage || 'lead', at: c.stage_since }];
    var out = [];
    for (var i = 0; i < log.length; i++) {
      var at = Date.parse(log[i].at);
      if (isNaN(at)) continue;
      var last = i + 1 === log.length;
      var next = last ? Date.now() : Date.parse(log[i + 1].at);
      out.push({
        i: i,
        stage: log[i].stage,
        word: stageWord(log[i].stage)[1],
        at: log[i].at,
        reason: log[i].reason || '',
        days: daysBetween(at, next),
        now: last
      });
    }
    return out;
  }

  /* What an invoice needs. Field id, column, label, required. A client is
     not active until the required ones are here. The billing contact is one
     of the client's contacts, the main contact unless another is chosen. */
  var BILLING = [
    ['crmLegalName',    'legal_name',      'Registered Company Name', true],
    ['crmCompanyNo',    'company_no',      'Business Registration No.',  true],
    ['crmCompanyNoOld', 'company_no_old',  'Old Registration No.'],
    ['crmTin',          'tin',             'TIN'],
    ['crmSstNo',        'sst_no',          'SST Registration No.'],
    ['crmBillContact',  'bill_contact_id', 'Billing contact', true],
    ['crmFinanceEmail', 'finance_email',   'Finance email'],
    ['crmBillAddr',     'billing_address', 'Billing address', true]
  ];
  var BILLING_REQUIRED = BILLING.filter(function (f) { return f[3]; });
  /* The billing contact follows the main contact unless somebody else is
     chosen (2026-10-13): an empty bill_contact_id is the main contact, the
     database answers a letter's Attn the same way (`issue_letter`), and a
     contact that stops being the main contact, or is removed, lets go of
     the billing contact by trigger (`client_contacts_bill_follows`). */
  function mainContact() {
    return (state.contacts || []).filter(function (x) { return x.is_primary && !x.archived_at; })[0] || null;
  }
  function billContact(c) {
    var list = state.contacts || [];
    return list.filter(function (x) { return x.id === c.bill_contact_id && !x.archived_at; })[0] || mainContact();
  }
  /* Where Billing withholds the values, the database still names the
     required fields left blank (`billing_missing`), so the gate says what is
     missing to somebody who cannot read what is there. It names a missing
     billing contact too, which is read until the client's contacts arrive:
     worked out from contacts not yet read, every record drew the contact
     as missing for a second (the user, 2026-10-27). */
  function billingMissing(c) {
    var told = !maySeeBilling() && c.billing_missing;
    return BILLING_REQUIRED.filter(function (f) {
      if (f[1] === 'bill_contact_id') {
        if (state.contactsFor !== c.id && Array.isArray(c.billing_missing)) return c.billing_missing.indexOf(f[1]) > -1;
        return !billContact(c);
      }
      if (told) return told.indexOf(f[1]) > -1;
      return !String(c[f[1]] || '').trim();
    }).map(function (f) { return f[2]; });
  }
  /* A ring for how much of a group is filled, with the count beside it. */
  /* Complete is a filled green disc with a white tick: a full ring read as
     an empty circle, the one shape that says "not started" (the user,
     2026-09-25). */
  function ring(done, total) {
    if (done >= total) return '<span class="ringline">' + RING_DONE + 'Complete</span>';
    return '<span class="ringline">' + window.ADspaceIcons.ring(done, total) + (done >= total ? 'Complete' : done + ' of ' + total) + '</span>';
  }

  var RING_DONE = window.ADspaceIcons.ring(1, 1);

  var state = { clients: [], team: [], client: null, editing: null, contacts: [], touches: [], services: [], documents: [], docMap: {}, log: [], lastSeen: {} };

  // ---- List ---------------------------------------------------------------
  /* The people on a record come from the team list, not from typing: a name
     keyed by hand is a name spelled two ways by Friday. A value already on a
     record that is no longer on the team is kept as its own option, so opening
     an old record and saving it cannot quietly unassign the person who owns
     it. Used for the client's and the campaign's Person in charge alike;
     the option is the colleague's id. */
  function peopleSelect(el, team, current, currentName) {
    if (!el) return;
    var keep = current != null ? current : el.value;
    var list = window.ADspaceAdmin.pickFrom(team, state.offerIds, keep).slice().sort(F.byStaff);
    if (keep && !list.some(function (m) { return m.id === keep; })) list.push({ id: keep, name: currentName || 'Former colleague' });
    el.innerHTML = '<option value="">Unassigned</option>' +
      list.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(F.named(m.staff_code, m.name)) + '</option>'; }).join('');
    el.value = keep || '';
  }
  /* The Person in charge's name, read from the team by id; the record's own
     copy where the colleague has left. */
  function ownerName(id, held) {
    if (!id) return '';
    var m = (state.team || []).filter(function (x) { return x.id === id; })[0];
    return m ? m.name : (held || 'Former colleague');
  }

  /* Sales by (2026-10-23): a colleague by id, Not set first; one who has
     left stays the chosen option, named as the team list last held them. */
  function salesBySelect(el, team, current) {
    if (!el) return;
    var list = window.ADspaceAdmin.pickFrom(team, state.offerIds, current).slice().sort(F.byStaff);
    var opts = '<option value="">Not set</option>' + list.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(F.named(m.staff_code, m.name)) + '</option>';
    }).join('');
    if (current && !list.some(function (m) { return m.id === current; })) opts += '<option value="' + esc(current) + '">Former colleague</option>';
    el.innerHTML = opts;
    el.value = current || '';
  }
  function salesByName(id) {
    if (!id) return '';
    /* Nothing is named until the team is read: the list may paint first. */
    if (!state.teamRead) return '';
    var m = (state.team || []).filter(function (x) { return x.id === id; })[0];
    return m ? m.name : 'Former colleague';
  }
  function fillSelect(el, rows, all) {
    if (!el) return;
    var keep = el.value;
    el.innerHTML = (all ? '<option value="all">' + esc(all) + '</option>' : '') +
      rows.map(function (r) {
        return '<option value="' + esc(r[0]) + '">' + esc(r[1]) + '</option>';
      }).join('');
    if (keep) el.value = keep;
  }

  function loadTeam(then) {
    /* Who the pickers offer: those who may work Clients (2026-11-24). */
    window.ADspaceAdmin.pickable('clients').then(function (ids) { state.offerIds = ids; if (ids) peopleSelect($('crmOwnerPick'), state.team || []); });
    db.from('team_members').select('id, name, email, staff_code, designation, role, is_admin, system, active').eq('active', true).order('name').then(function (r) {
      /* A system account (2026-10-08) holds no clients and is never offered. */
      var S = window.ADspaceAdmin;
      state.team = S && S.choosable ? S.choosable(r.data) : (r.data || []);
      var first = !state.teamRead; state.teamRead = true;
      if (first && state.client) { paintFacts(state.client); paintIdentity(state.client); }
      else if (first && state.clients.length) paintList();
      peopleSelect($('crmOwnerPick'), state.team);
      fillSelect($('crmOwner'), state.team.slice().sort(F.byStaff).map(function (m) { return [m.id, F.named(m.staff_code, m.name)]; }), 'All people');
      /* Sales by is a colleague's id (2026-11-09, the user: the filter was missing). */
      fillSelect($('crmSales'), state.team.slice().sort(F.byStaff).map(function (m) { return [m.id, F.named(m.staff_code, m.name)]; }), 'All people');
      if (state.due) paintDue();
      if (then) then();
    }, function () { if (then) then(); });
  }

  /* Loading, empty and failed are said one way across the console. */
  var UI = window.ADspaceState;
  var skeleton = UI.skeleton, failLine = UI.failLine;

  function loadClients(then) {
    var box = $('crmList');
    if (!state.clients.length) skeleton(box, 6);
    readPages(function () { return db.from('clients').select(API.CLIENT_COLS).order('name').order('id'); }).then(function (r) {
      return r.error ? r : API.withBilling(r.data || []).then(function () { return r; });
    }).then(function (r) {
      if (r.error) {
        box.innerHTML = '<div class="softpanel"><div class="errline">' +
          '<b>Clients could not be loaded.</b><span>' + esc(r.error.message) + '</span>' +
          '<button class="btn btn-sm" data-a="retry" type="button">Try again</button></div></div>';
        box.querySelector('[data-a="retry"]').addEventListener('click', function () { loadClients(then); });
        return;
      }
      state.clients = r.data || [];
      paintList();
      loadLastSeen();
      loadLate();
      if (then) then();
    });
  }

  /* The last thing that happened with each client. It is a column on the
     register because "who has gone quiet" is the second question anybody asks
     of this list, after "who is overdue". It is the newest of three facts the
     team already records (the user chose this on 2026-09-26): a call or visit
     logged, the stage moving, and a document issued, the Letter of Offer or
     one from Documents. Each table answers under its own read policy, so
     somebody without Documents still sees their calls and stage moves. The
     word under the date says which of the three it was. */
  function loadLastSeen() {
    var seen = {};
    function take(id, at, word) {
      if (!id || !at) return;
      var t = Date.parse(at);
      /* A date ahead of now is a plan, not something that happened. */
      if (isNaN(t) || t > Date.now() + 60000) return;
      if (!seen[id] || t > seen[id].t) seen[id] = { t: t, word: word };
    }
    state.clients.forEach(function (c) {
      if (!c.stage_since) return;
      /* A record that has never moved stage started its clock when it was
         keyed in, so its first fact is that it was added. */
      var added = !c.created_at || Math.abs(Date.parse(c.stage_since) - Date.parse(c.created_at)) < 60000;
      take(c.id, c.stage_since, added ? 'Added' : 'Stage moved');
    });
    var title = (window.ADspaceForm && window.ADspaceForm.title) || function (s) { return s; };
    /* The newest of each per client in one read (`client_last_activity`,
       2026-10-19), never every row: three unpaged reads lost the newest
       past a thousand. A refused read leaves the stage moves alone. */
    /* Read a thousand at a time: up to three rows a client passed
       PostgREST's thousand at about 350 clients (the audit of 2026-10-26,
       finding 5). */
    window.ADspaceAPI.readPages(function () { return db.rpc('client_last_activity').order('client_id').order('source'); })
      .then(function (r) { return r.data || []; }).catch(function () { return []; }).then(function (all) {
      all.forEach(function (x) {
        take(x.client_id, x.at, x.source === 'touch' ? (KIND_WORD[x.kind] || 'Call')
          : x.source === 'letter' ? 'Letter of Offer' : (x.kind ? title(x.kind) : 'Document'));
      });
      state.lastSeen = seen;
      if (!$('crmListView').hidden) paintList();
    });
  }

  /* Late work on a client's row (v3, 2026-11-12): this month's content
     months and their late tasks, by My Work's own late rule
     (`ops_engagement_counts`), read once a visit where My Work is readable.
     A refused read draws no tag. */
  function loadLate() {
    state.late = {};
    if (!(bridge.may && bridge.may('ops', 'view'))) return;
    var key = window.ADspaceClock.today().slice(0, 7);
    db.from('ops_engagements').select('id, client_id, status').eq('period', key).then(function (r) {
      var eng = (r.data || []).filter(function (e) { return e.status !== 'cancelled'; });
      if (r.error || !eng.length) return null;
      return db.rpc('ops_engagement_counts', { p_engagements: eng.map(function (e) { return e.id; }) }).then(function (q) {
        if (q.error) return;
        var of = {};
        eng.forEach(function (e) { of[e.id] = e.client_id; });
        (q.data || []).forEach(function (x) { var n = Number(x.late) || 0; if (n && of[x.engagement_id]) state.late[of[x.engagement_id]] = (state.late[of[x.engagement_id]] || 0) + n; });
        if (!$('crmListView').hidden) paintList();
      });
    }).catch(function () {});
  }

  /* Four figures over the list (v3, 2026-11-12), each from the clients
     already read: leads in hand and those past their follow-up time, new
     leads this month, active clients and the paused, and late work this
     month across the clients holding it. */
  function paintTiles() {
    var box = $('crmTiles');
    if (!box) return;
    if (!state.clients.length) { box.hidden = true; return; }
    var key = window.ADspaceClock.today().slice(0, 7);
    var n = { lead: 0, proposal: 0, stale: 0, fresh: 0, active: 0, paused: 0 };
    state.clients.forEach(function (c) {
      var st = c.stage || 'lead';
      if (st === 'lead' || st === 'contacted' || st === 'proposal') { n.lead++; if (st === 'proposal') n.proposal++; if (isStale(c)) n.stale++; }
      if (st === 'active') n.active++;
      if (st === 'paused') n.paused++;
      if (c.created_at && window.ADspaceClock.day(c.created_at).slice(0, 7) === key) n.fresh++;
    });
    var late = 0, lateOn = 0;
    Object.keys(state.late || {}).forEach(function (id) { late += state.late[id]; lateOn++; });
    var plural = function (k, one, many) { return k + ' ' + (k === 1 ? one : many); };
    var tile = function (label, fig, sub, foot, tone) {
      return '<article class="chartcard ovw-kpi crm-tile"><span class="ovw-kpi-label">' + esc(label) + '</span>' +
        '<b class="ovw-kpi-fig' + (tone ? ' is-' + tone : '') + '">' + esc(String(fig)) + '</b>' +
        '<span class="ovw-kpi-sub">' + esc(sub) + '</span>' +
        (foot ? '<span class="crm-tile-foot' + (foot[1] ? ' is-late' : '') + '">' + esc(foot[0]) + '</span>' : '') + '</article>';
    };
    var tiles = [];
    if (bandMay('lead', 'view')) tiles.push(tile('Leads in hand', n.lead, plural(n.proposal, 'proposal sent', 'proposals sent'),
      n.stale ? [plural(n.stale, 'past its follow-up time', 'past their follow-up time'), true] : null));
    if (bandMay('lead', 'view')) tiles.push(tile('New leads this month', n.fresh, 'Added since the 1st'));
    tiles.push(tile('Active clients', n.active, n.paused ? n.paused + ' paused' : 'None paused'));
    if (bridge.may && bridge.may('ops', 'view')) tiles.push(tile('Late work this month', late, late ? 'Across ' + plural(lateOn, 'client', 'clients') : 'None late', null, late ? 'late' : ''));
    box.className = 'ovw-kpis crm-tiles';
    box.style.setProperty('--n', tiles.length);
    box.innerHTML = tiles.join('');
    box.hidden = false;
  }

  function visible() {
    var q = val('crmSearch').toLowerCase();
    var stage = $('crmStage').value;
    var owner = $('crmOwner').value;
    var sales = $('crmSales') ? $('crmSales').value : 'all';
    var vicOnly = $('crmVic') && $('crmVic').value === 'vic';
    return state.clients.filter(function (c) {
      if (vicOnly && !isVic(c.id)) return false;
      /* The number is what somebody holding an invoice searches by, so it is
         searched alongside the two names. */
      if (q && String(c.name || '').toLowerCase().indexOf(q) < 0 &&
               String(c.legal_name || '').toLowerCase().indexOf(q) < 0 &&
               String(c.client_code || '').toLowerCase().indexOf(q) < 0) return false;
      if (stage !== 'all' && (c.stage || 'lead') !== stage) return false;
      if (owner !== 'all' && (c.owner_id || '') !== owner) return false;
      if (sales !== 'all' && (c.sales_by || '') !== sales) return false;
      return true;
    });
  }

  /* The newest client first, by the Client ID the accounting system issues
     in sequence (AC012 above AC011): the number is how the team counts its
     clients, so the largest is the latest (the user, 2026-09-26). The digits
     are compared as numbers, so AC100 sits above AC99. A record with no ID
     yet is a lead that has not been numbered, and follows, newest first. */
  function byCode(a, b) {
    var ca = String(a.client_code || ''), cb = String(b.client_code || '');
    if (ca && !cb) return -1;
    if (!ca && cb) return 1;
    if (ca && cb) return cb.localeCompare(ca, 'en', { numeric: true, sensitivity: 'base' });
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  }

  function paintList() {
    /* The VIC view is drawn while any client is VIC. */
    if ($('crmVic')) {
      var anyVic = state.clients.some(function (c) { return isVic(c.id); });
      if (!anyVic && $('crmVic').value !== 'all') $('crmVic').value = 'all';
      $('crmVic').hidden = !anyVic;
    }
    var rows = visible().sort(byCode);
    state.shown = rows;
    paintBulk();
    /* The same count everywhere: how many there are, or how many of them a
       filter has left. It used to read "1 client" whether that was the whole
       list or one of forty. */
    $('crmCount').textContent = !state.clients.length ? ''
      : rows.length === state.clients.length
        ? state.clients.length + (state.clients.length === 1 ? ' client' : ' clients')
        : rows.length + ' of ' + state.clients.length;
    /* The line under the section's name (v3, 2026-11-12): active clients,
       leads in hand, leads past their follow-up time, paused. */
    if (window.ADspaceAdmin && window.ADspaceAdmin.counts) {
      var n = { active: 0, lead: 0, stale: 0, paused: 0 };
      state.clients.forEach(function (c) {
        if (c.stage === 'active') n.active++;
        else if (c.stage === 'paused') n.paused++;
        else if (c.stage === 'lead' || c.stage === 'contacted' || c.stage === 'proposal') { n.lead++; if (isStale(c)) n.stale++; }
      });
      window.ADspaceAdmin.counts('clients', [[n.active, 'active'], n.lead ? [n.lead, n.lead === 1 ? 'lead' : 'leads'] : null,
        n.stale ? [n.stale, 'overdue follow-up' + (n.stale === 1 ? '' : 's'), 'late'] : null, n.paused ? [n.paused, 'paused'] : null]);
    }
    paintTiles();
    var box = $('crmList');
    box.innerHTML = '';
    if (!rows.length) {
      /* Nothing there and nothing left after a filter are two different
         answers, so each carries its own way out. Said through the shared
         helper, because every other list in the console says it through that
         one and this list had its own copy of the same markup. */
      if (state.clients.length) {
        UI.emptyLine(box, 'No matches.', 'Clear filters', clearFilters);
      } else {
        if (bandMay('lead', 'work')) UI.emptyLine(box, 'No clients.', 'Add lead', function () { $('crmNew').click(); });
        else UI.emptyLine(box, 'No clients.');
      }
      return;
    }
    /* A card per stage, each under its own heading, the way the rate card
       lists Services and Add-ons. The register was one surface with the
       stages as uppercase divider rows inside it for a week; the user sent
       that back on 2026-09-22 (the eyebrow face and its spacing read as
       wrong), so the stages are the section headings they were before, with
       the count, the overdue mark and the value on the heading line, and
       each stage's table carries its own header. Past clients stay shut by
       default and open from the heading; a filter opens every card. */
    var groupLimit = 30;
    var filtered = rows.length !== state.clients.length;
    GROUPS.forEach(function (g) {
      var mine = rows.filter(function (c) { return stageWord(c.stage || 'lead')[3] === g[0]; });
      if (!mine.length) return;
      /* Leads past their follow-up time first, the order otherwise kept
         (2026-11-03): the one to ring now leads the band. */
      if (g[0] === 'leads') {
        mine = mine.map(function (c, i) { return [isStale(c) ? 0 : 1, i, c]; })
          .sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); }).map(function (x) { return x[2]; });
      }
      box.appendChild(GRP.section({
        route: 'clients', key: g[0], name: g[1], count: mine.length,
        marks: bandMarks(mine),
        shut: !filtered && bandShut(g[0], mine.length === rows.length),
        table: function () {
          var table = GRP.table('client-row' + (state.pick ? ' is-picking' : ''),
            ['Client', 'Stage', 'Industry', 'Person in charge', 'Sales by', 'Last activity', ''], 'crm-register');
          /* A card draws its first thirty and offers the rest, so a book of a
             hundred and eighty opens as a page somebody can read rather than
             as a mile of rows. A filter narrows what reaches this point, so
             searching is always faster than scrolling. */
          GRP.more(table, mine, groupLimit, g[1].toLowerCase(), listRow);
          return table;
        }
      }));
    });
  }

  /* What sits on a stage's heading after its name and count: how many have
     run over, and what the group is worth. Absent where none has gone over,
     so a healthy stage stays quiet. */
  function bandMarks(mine) {
    /* No value on the heading or the rows (the user, 2026-09-26): what a
       client is worth is read on the record's Services, against the lines
       it is made of, not as a figure on a list. */
    var late = mine.filter(isStale).length;
    return late ? '<span class="tone is-danger crm-band-late">' + late + ' overdue</span>' : '';
  }

  /* The phone's line is the Client ID and one person, so a row is two lines
     (the user, 2026-11-13): Active and Paused name the Person in charge, who
     runs it; a lead and a Past client name its Sales by, else its Person in
     charge. Industry and the rest stay at a desk and in the record. */
  function metaPeople(c) {
    var sold = c.sales_by ? salesByName(c.sales_by) : '';
    var stage = c.stage || 'lead';
    if (stage === 'active' || stage === 'paused') return [c.owner];
    return [sold || c.owner];
  }

  /* A column per fact, because that is what every CRM anyone here has used
     looks like, and because the eye scans a column far faster than it scans
     a chip stranded at the other end of a wide row. */
  function avatarOf(name) { var A = window.ADspaceAdmin; return A && A.avatar ? A.avatar(name) : ''; }
  function listRow(c) {
    var w = stageWord(c.stage || 'lead');
    /* Picking (Select clients, 2026-10-07), the row is its tick's label: a
       press anywhere on it ticks it, and nothing opens. */
    var picking = Boolean(state.pick);
    var row = document.createElement(picking ? 'label' : 'button');
    if (!picking) row.type = 'button';
    row.className = 'crm-row client-row' + (picking ? ' is-picking' + (state.pick[c.id] ? ' is-picked' : '') : '');
    row.innerHTML =
      /* The number the accounting system issued, under the name it belongs to
         rather than in a column of its own: a seventh column costs the name
         its width on every row for a value that is only read when somebody is
         holding an invoice, and the phone template has nowhere to put it. Set
         the way this portal sets every other token. */
      /* The client's own logo beside the name, the record head's mark at row
         size (the user, 2026-10-03): most clients hold one, and a logo is
         found faster than a name is read. Initials stand in only while none
         is held, or where the picture fails to load, so the names keep one
         left edge. Decorative: the name beside it says who it is. */
      '<span class="crm-c crm-c-name">' +
        (picking ? '<input class="trow-pick cl-pick" type="checkbox"' + (state.pick[c.id] ? ' checked' : '') +
          ' aria-label="Select ' + esc(c.name || '') + '">' : '') +
        /* A VIC's mark carries the crown on its ring, as Waiting for you's
           tile does; the name keeps no tag (2026-11-04). */
        '<span class="cl-markbox">' +
          '<span class="cl-mark' + (c.logo_url ? ' has-logo' : '') + (isVic(c.id) ? ' is-vic' : '') + '" aria-hidden="true">' +
            (c.logo_url ? '<img src="' + esc(c.logo_url) + '" alt="" loading="lazy" decoding="async">' : esc(initialsOf(c.name || ''))) +
          '</span>' + vicBadgeOf(c.id) +
        '</span>' +
        '<span class="cl-who"><span class="cl-name">' + esc(c.name || '') +
          (isVic(c.id) ? '<span class="sr">, VIC, Very Important Client</span>' : '') +
          (state.late && state.late[c.id] ? '<span class="tone is-danger crm-late-tag">' + state.late[c.id] + ' late</span>' : '') + '</span>' +
          /* A stage set ahead: its own line under the name, the cell too
             narrow to hold both (CLIENT STAGE AHEAD). */
          (c.stage_next ? '<span class="chip crm-ahead-tag">' + esc(aheadWord(c, { year: false })) + '</span>' : '') +
          (c.client_code ? '<small class="crm-c-code">' + esc(c.client_code) + '</small>' : '') +
        '</span>' +
      '</span>' +
      '<span class="crm-c crm-c-stage"><span class="tone ' + w[2] + '">' + esc(w[1]) + '</span>' +
        /* The word carries it, not the colour: the mark has to survive a
           greyscale print and a reader who cannot tell warn from mute. */
        (ageWord(c) ? '<small class="crm-age' + (isStale(c) ? ' is-late' : '') + '">' +
          esc(ageWord(c) + (isStale(c) ? ' · Overdue' : '')) + '</small>' : '') + '</span>' +
      '<span class="crm-c crm-c-ind">' + esc(c.industry || '—') + '</span>' +
      '<span class="crm-c crm-c-own">' + (c.owner ? avatarOf(c.owner) + esc(c.owner) : 'Unassigned') + '</span>' +
      /* Who sold it beside who runs it (the user, 2026-11-07: "at one glance
         i would be able to know all"); a mute em dash where nobody is named. */
      '<span class="crm-c crm-c-sales">' + (c.sales_by ? avatarOf(salesByName(c.sales_by)) + esc(salesByName(c.sales_by))
        : '<span class="muted">—</span>') + '</span>' +
      /* The last thing that happened, and under it what it was, the way the
         stage cell beside it carries its clock. Where nothing is recorded the
         cell takes the same mute mark the Industry cell uses for a value
         nobody has filled in, because the column heading has already said
         what the cell is. */
      '<span class="crm-c crm-c-seen">' + (lastSeenWord(c)
        ? esc(lastSeenWord(c)) + '<small class="crm-seen-kind">' + esc(state.lastSeen[c.id].word) + '</small>'
        : '<span class="muted">—</span>') + '</span>' +
      /* The one line the phone gets, so it carries the value rather than the
         currency it would be in. A bare RM with no amount is a fragment that
         reads like a broken field, and it was shown even where the client had
         a figure: the desktop column had the money and the phone line threw it
         away for its sign. What is not known is left out rather than stood in
         for, so the line is two or three facts, never a row of placeholders. */
      '<span class="crm-c crm-c-meta">' +
        /* A line of parts wraps between its parts, never inside one. */
        /* The Client ID leads it, in place of its own line under the name,
           and Last activity stays at a desk and in the record: the row is two
           lines a side (the user, 2026-11-04, choosing it over a line that
           wraps). */
        window.ADspaceWords.parts([c.client_code ? { text: c.client_code, cls: 'crm-meta-code' } : ''].concat(metaPeople(c))) +
      '</span>' +
      /* The mark that says the row goes somewhere, in the column the header
         leaves empty. The row is one button, so the whole of it opens the
         client from a pointer and from the keyboard alike, and there is no
         control nested inside another control to trip a screen reader. */
      window.ADspaceIcons.glyph('chevron', 'crm-c crm-c-go');
    /* A logo that will not load (an expired Facebook address) gives way to
       the initials, never a broken picture. */
    var logo = row.querySelector('.cl-mark img');
    if (logo) logo.addEventListener('error', function () {
      var mk = logo.parentNode;
      mk.classList.remove('has-logo');
      mk.textContent = initialsOf(c.name || '');
    });
    if (picking) {
      row.querySelector('.cl-pick').addEventListener('change', function () {
        if (this.checked) state.pick[c.id] = 1; else delete state.pick[c.id];
        row.classList.toggle('is-picked', this.checked);
        paintBulk();
      });
    } else row.addEventListener('click', function () { openClient(c); });
    return row;
  }

  /* SELECT (the user, 2026-10-06: "most of the sections are missing the
     select button"): Select clients in the bar's ⋯ (Clients Full Access)
     turns each row shown into its tick; the bar over the list counts them
     and changes Person in charge for all of them at once, each through the
     write one client takes (`.select('id')`, the owner guard re-checking),
     filed as any edit of it, with Undo putting back each client's own. */
  function setPicking(on) {
    state.pick = on ? {} : null;
    msg('crmBulkMsg', '');
    paintList();
  }
  function pickedClients() {
    return (state.shown || []).filter(function (c) { return state.pick && state.pick[c.id]; });
  }
  function paintBulk() {
    var bar = $('crmBulk');
    if (!bar) return;
    bar.hidden = !state.pick || $('crmList').hidden;
    if (bar.hidden) return;
    var ids = (state.shown || []).map(function (c) { return c.id; });
    Object.keys(state.pick).forEach(function (id) { if (ids.indexOf(id) < 0) delete state.pick[id]; });
    var n = Object.keys(state.pick).length;
    $('crmBulkCount').textContent = n + ' selected';
    var all = $('crmBulkAll');
    all.checked = n > 0 && n === ids.length;
    all.indeterminate = n > 0 && n < ids.length;
    all.setAttribute('aria-label', n && n === ids.length ? 'Clear selection' : 'Select every client shown');
    $('crmBulkOwner').hidden = !n;
  }
  /* Each client in turn, so a refusal is named against its client. */
  function setOwners(list, idOf, then) {
    var out = { ok: [], bad: [] };
    list.reduce(function (p, c) {
      return p.then(function () {
        var to = idOf(c) || null;
        return writeClient(c.id, { owner_id: to }).then(function (r) {
          if (r.error || !(r.data || []).length) { out.bad.push({ c: c, err: r.error ? r.error.message : 'refused' }); return; }
          var was = c.owner_id || '', wasName = c.owner || '', toName = to ? ownerName(to) : null;
          var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
          if (mine) { mine.owner_id = to; mine.owner = toName; }
          c.owner_id = to; c.owner = toName;
          log('client.edited', c, 'Person in charge: ' + (wasName || 'not set') + ' → ' + (toName || 'not set'));
          out.ok.push({ c: c, was: was });
        }).catch(function (e) { out.bad.push({ c: c, err: (e && e.message) || 'refused' }); });
      });
    }, Promise.resolve()).then(function () { then(out); });
  }
  function bulkOwner() {
    var list = pickedClients();
    if (!list.length) return;
    var people = (state.team || []).slice().sort(F.byStaff);
    window.ADspaceConfirm.ask({
      title: 'Reassign?', go: 'Reassign',
      field: { label: 'Person in charge', value: '', need: 'Choose a colleague.',
        choices: [['', 'Choose a colleague']].concat(people.map(function (m) { return [m.id, F.named(m.staff_code, m.name)]; })) }
    }, function (v) {
      var to = (v && typeof v === 'object' ? v[0] : v) || '';
      if (!to) return;
      var toName = ownerName(to);
      var moving = list.filter(function (c) { return (c.owner_id || '') !== to; });
      if (!moving.length) { msg('crmBulkMsg', 'No change. These clients are already assigned to ' + toName + '.', 'ok'); return; }
      setOwners(moving, function () { return to; }, function (out) {
        setPicking(false);
        var badWord = out.bad.length ? ' ' + out.bad.length + ' not: ' + out.bad.slice(0, 3).map(function (x) {
          return (x.c.name || 'a client');
        }).join(', ') + (out.bad.length > 3 ? '…' : '') + '.' : '';
        msg('crmBulkMsg', badWord.trim(), out.bad.length ? 'warn' : '');
        if (!out.ok.length) return;
        undoBar(out.ok.length + (out.ok.length === 1 ? ' client' : ' clients') + ' now with ' + toName + '.', function () {
          var back = {};
          out.ok.forEach(function (x) { back[x.c.id] = x.was; });
          setOwners(out.ok.map(function (x) { return x.c; }), function (c) { return back[c.id]; }, function (res) {
            paintList();
            msg('crmBulkMsg', res.bad.length ? res.bad.length + ' could not be undone.' : 'Undone.', res.bad.length ? 'warn' : 'ok');
          });
        }, $('crmBulk'));
      });
    });
  }
  $('crmSelect').addEventListener('click', function () { setPicking(true); });
  $('crmBulkDone').addEventListener('click', function () { setPicking(false); });
  $('crmBulkOwner').addEventListener('click', bulkOwner);
  $('crmBulkAll').addEventListener('change', function () {
    var on = this.checked;
    state.pick = {};
    if (on) (state.shown || []).forEach(function (c) { state.pick[c.id] = 1; });
    paintList();
  });

  /* "12 Sept", or "Sept 2026" once the exact day has stopped mattering — the
     same units the stage clock already talks in. */
  function lastSeenWord(c) {
    var seen = (state.lastSeen || {})[c.id];
    if (!seen) return '';
    var d = new Date(seen.t);
    if (isNaN(d.getTime())) return '';
    var days = Math.floor((Date.now() - d.getTime()) / 86400000);
    return days < 300 ? ADspaceClock.date(d, { year: false }) : ADspaceClock.month(d);
  }

  /* A filter repaints the register when the filter has actually changed, and
     not otherwise. `input` and `change` both fire for one keystroke, and the
     second of them arrives on **blur**: pressing Clear the filters on the
     empty state moved focus off the search box, the box fired `change` with
     the value it already had, the register repainted, and the button was
     detached between mousedown and click — so the one way out of a filtered
     empty list did nothing when it was clicked with a mouse. */
  var filterKey = '';
  function clearFilters() {
    $('crmSearch').value = ''; $('crmStage').value = 'all'; $('crmOwner').value = 'all';
    if ($('crmSales')) $('crmSales').value = 'all';
    if ($('crmVic')) $('crmVic').value = 'all';
    onFilter();
  }
  function onFilter() {
    var key = JSON.stringify([val('crmSearch'), $('crmStage').value, $('crmOwner').value, $('crmSales') ? $('crmSales').value : 'all', $('crmVic') ? $('crmVic').value : 'all']);
    if (key === filterKey) return;
    filterKey = key;
    paintList();
  }
  ['crmSearch', 'crmStage', 'crmOwner', 'crmSales', 'crmVic'].forEach(function (id) {
    $(id).addEventListener('input', onFilter);
    $(id).addEventListener('change', onFilter);
  });

  // ---- Create and edit ----------------------------------------------------
  /* The head of the record: who they are and where they came from. */
  var FORM = [
    ['crmName', 'name'], ['crmIndustry', 'industry_id'], ['crmOwnerPick', 'owner_id'],
    ['crmSource', 'source'], ['crmCommence', 'commence'], ['crmClientCode', 'client_code']
  ];
  /* The database's own words on the two rules it holds about a Client ID. */
  function saveWord(m) {
    m = String(m || '');
    if (/clients_client_code_uidx|duplicate key/i.test(m)) return 'That Client ID is already used by another client.';
    if (/clients_client_code_fmt/i.test(m)) return 'A Client ID is 2 to 12 letters or digits, with no spaces or slashes.';
    if (/active-needs-code/.test(m)) return 'An Active client needs a Client ID.';
    if (/active-needs-billing/.test(m)) return 'An Active client needs its Registered Company Name, BRN, billing address and billing contact.';
    return m;
  }

  /* The Client ID a letter's serial is built from. Uppercase letters and
     digits only, because it travels inside AQL/AC180/260901 and a slash or a
     space would break the format it is part of. The database holds the same
     rule as a check constraint, so a bad one cannot arrive by any other door. */
  var CODE_OK = /^[A-Z0-9]{2,12}$/;
  function codeOf(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); }
  /* The brand as a thing to open. Edited on the record, not at intake. */
  /* The brand profile and Content Review's client settings were two sets of
     fields over one client: `social_*` here and `handle_*` there, plus a logo
     only that screen could set. A handle corrected on the record therefore
     left the one printed on the client's own mockup untouched. There is one
     set now — the `handle_*` columns the review page already reads and the
     `logo_url` the mark and the mockups already draw — so the two screens
     cannot disagree, because they are the same row. `social_*` is backfilled
     into it and no longer written. */
  var BRAND = [
    ['crmWebsite', 'website'], ['crmPhone', 'phone'], ['crmLogo', 'logo_url']
  ];
  /* The four handles are changed where they are read, on Social accounts
     (2026-11-22): each a pen in its row. */
  var HANDLES = [['handle_ig', 'Instagram'], ['handle_fb', 'Facebook'], ['handle_tiktok', 'TikTok'], ['handle_xhs', 'rednote']];
  /* What the rail's Profile counts of the brand: the profile, the handles
     and the notes, as before the parts were split. */
  var BRAND_KEYS = BRAND.map(function (f) { return f[1]; }).concat(HANDLES.map(function (h) { return h[0]; }));
  /* When the client wants to start. Three bands, because a lead gives you a
     rough answer and a date nobody has agreed is a false precision. No dash in
     the words: "1 to 3 months", as the copy rules have it everywhere else. */
  var COMMENCE = [
    ['1_3', 'Within 3 months'], ['3_6', '3 to 6 months'], ['6_plus', 'More than 6 months']
  ];
  function commenceWord(v) {
    var m = COMMENCE.filter(function (x) { return x[0] === v; })[0];
    return m ? m[1] : '';
  }

  /* A lead's Source, from the list kept in Settings (SOURCES, 2026-12-07):
     its name by key, the picker the active ones and the one held. */
  function sourceWord(v) { return window.ADspaceAdmin.sourceName('clients', v); }
  function fillSource(keep) {
    var A = window.ADspaceAdmin, el = $('crmSource'), fill = function () {
      var now = el.value || keep || '';
      el.innerHTML = A.sourceOptions('clients', keep);
      if (now) el.value = now;
    };
    fill();
    if (!A.sources('clients').length) A.sourcesReload().then(fill);
  }
  /* A new lead's Source: the first offered (Settings sets the order). */
  function firstSource() {
    var on = window.ADspaceAdmin.sources('clients').filter(function (x) { return x.active; })[0];
    return on ? on.key : '';
  }
  /* To quote, not Quoted: the flag is set while choosing what goes into the
     Letter of Offer, before any letter exists. Past tense would claim the
     quotation had already gone out. Whether it has is the document's state,
     in Documents, not the line's. */
  var SV_STATE = ['enquired', 'quoted', 'confirmed'].reduce(function (m, k) {
    m[k] = [W.en.svState[k], W.tone(k)]; return m;
  }, {});
  var CATS = ['Content', 'Account management', 'Verification', 'Monthly packages',
              'KOC programmes', 'KOL programmes', 'Add-ons'];

  function openForm(c, btn) {
    state.editing = c || null;
    $('crmFormTitle').textContent = c ? 'Edit client' : 'Add lead';  // the bar's words (2026-11-03)
    $('crmSave').textContent = c ? 'Save' : 'Add lead';
    fillIndustry(c && c.industry_id, c && c.industry);
    fillSource(c && c.source);
    FORM.forEach(function (f) { $(f[0]).value = c ? (c[f[1]] || '') : ''; });
    industryFailed(false);
    if (!industries.rows) {
      var forId = c ? c.id : null;
      var askInd = function () {
        readIndustries().then(function () {
          if ((state.editing ? state.editing.id : null) !== forId) return;
          if (!industries.rows) { industryFailed(true); return; }
          industryFailed(false);
          var now = $('crmIndustry').value;
          fillIndustry(now || (c && c.industry_id), c && c.industry);
        });
      };
      askInd();
      var mInd = $('crmIndMsg');
      if (mInd) mInd.onclick = function (e) { if (e.target && e.target.id === 'crmIndRetry') { industryFailed(false); askInd(); } };
    }
    // Rebuilt against this record, so an owner who has since left the team is
    // still the option that is selected rather than silently cleared on save.
    /* A new lead starts in the hands of whoever keys it in; they change it
       where someone else takes it (the user, 2026-10-01). */
    var self = bridge.me && bridge.me();
    peopleSelect($('crmOwnerPick'), state.team, c ? (c.owner_id || '') : ((self && self.id) || ''), c && c.owner);
    /* Person in charge moves from one colleague to another at Clients Full
       Access (`clients_owner_guard`); a record nobody holds may be given. */
    $('crmOwnerPick').disabled = Boolean(c && (c.owner_id || String(c.owner || '').trim()) && !mayPart('clients', 'manage'));
    /* Own clients only: a lead handed to someone else would leave the
       colleague's sight the moment it is saved (`client_row_seen`), so the
       one who keys it in holds it, and a lead nobody holds is taken with
       Take lead. */
    if (self && self.client_scope === 'own' && !self.is_admin) {
      if (!c) $('crmOwnerPick').value = self.id || '';
      $('crmOwnerPick').disabled = true;
    }
    /* Sales by: whoever keys a lead in brought it, and only Clients Full
       Access names anyone else or changes it (`clients_sales_by_guard`). */
    salesBySelect($('crmSalesBy'), state.team, c ? (c.sales_by || '') : ((self && self.id) || ''));
    $('crmSalesBy').disabled = !mayPart('clients', 'manage');
    if (!c) $('crmSource').value = firstSource();
    $('crmMarket').value = c ? (c.market || AGENCY.country) : AGENCY.country;
    // The person who asked, and what for. Only a new lead needs this here.
    $('crmLeadOnly').hidden = Boolean(c);
    /* The salutations are the contact sheet's own list, one copy. */
    var sal = $('crmContactSal'), ctSal = $('ctSalutation');
    if (sal && ctSal && sal.options.length < ctSal.options.length) sal.innerHTML = ctSal.innerHTML;
    ['crmContactSal', 'crmContactName', 'crmContactPhone', 'crmContactWa', 'crmContactEmail'].forEach(function (id) { if ($(id)) $(id).value = ''; });
    // What they asked for is a fact about the client, so editing shows it.
    $('crmEnquiry').value = c ? (c.deal_note || '') : '';
    msg('crmMsg', '');
    codeWarn();
    /* A sheet is over the page, so the form no longer has to be carried to
       where the person is: adding from the list and editing from the record
       are the same card over the same place. It used to be moved into the
       record and to replace its head, which on a phone hid the client while
       their own details were being corrected. Nothing is focused, because a
       field taking focus on a phone raises the keyboard and zooms the page
       over the rest of the form. */
    openSheet('crmAddBox', btn);
  }
  function shutForm() {
    shutSheet('crmAddBox');
    state.editing = null;
  }
  $('crmNew').addEventListener('click', function () { openForm(null, this); });
  $('crmCancel').addEventListener('click', shutForm);

  /* Typed the way it is stored, so nobody saves `ac180` and wonders why the
     serial does not match what they wrote down. */
  $('crmClientCode').addEventListener('input', function () {
    var at = this.selectionStart, was = this.value;
    this.value = codeOf(was);
    try { this.setSelectionRange(at - (was.length - this.value.length), at - (was.length - this.value.length)); } catch (e) {}
    codeWarn();
  });

  /* Changing a code after letters exist is allowed and says what it costs:
     the serials already issued keep the code they were built with. */
  function codeWarn() {
    var el = $('crmCodeWarn');
    if (!el) return;
    var c = state.editing;
    var had = c && String(c.client_code || '');
    var now = val('crmClientCode');
    var issued = (state.documents || []).filter(function (d) { return d.client_code; }).length;
    var show = Boolean(c && had && now && now !== had && issued);
    el.textContent = show
      ? 'Changing the Client ID does not change the ' + issued +
        (issued === 1 ? ' reference already issued. The new Client ID applies to letters issued from now on.'
                      : ' references already issued. The new Client ID applies to letters issued from now on.')
      : '';
    el.hidden = !show;
  }

  $('crmSave').addEventListener('click', function () {
    var name = val('crmName');
    if (!name) { msg('crmMsg', 'A brand name is required.', 'err'); $('crmName').focus(); return; }
    var patch = { market: $('crmMarket').value };
    FORM.forEach(function (f) { patch[f[1]] = val(f[0]) || null; });
    patch.name = name;
    if (patch.client_code) {
      patch.client_code = codeOf(patch.client_code);
      if (!CODE_OK.test(patch.client_code)) {
        msg('crmMsg', 'A Client ID is 2 to 12 letters or digits, with no spaces or slashes.', 'err');
        if (window.ADspaceForm) ADspaceForm.reveal($('crmClientCode')); else $('crmClientCode').focus();
        return;
      }
    }
    // A lead is a person who asked for something. The stage lives on the
    // record's head, not here.
    var contactName = state.editing ? '' : val('crmContactName');
    if (!state.editing && !contactName) { msg('crmMsg', 'A contact person is required.', 'err'); $('crmContactName').focus(); return; }
    if (!state.editing && val('crmContactEmail') && !ADspaceWords.emailOk(val('crmContactEmail'))) {
      msg('crmMsg', 'Enter a valid email address.', 'err'); $('crmContactEmail').focus(); return;
    }
    if (!state.editing && waUser(val('crmContactWa')) && !waIsNumber(waUser(val('crmContactWa'))) && !waUserOk(waUser(val('crmContactWa')))) {
      msg('crmMsg', 'A WhatsApp username uses letters, numbers, full stops and underscores.', 'err');
      $('crmContactWa').focus(); return;
    }
    /* A Client ID left empty where none was held is not sent: the field
       never touches what it never held. */
    if (!patch.client_code && !(state.editing && state.editing.client_code)) delete patch.client_code;
    patch.deal_note = val('crmEnquiry') || null;
    /* Sent only where it moved, so a colleague below Full Access saving a
       record never touches it. */
    var sb = $('crmSalesBy') ? $('crmSalesBy').value || null : null;
    if (!state.editing || sb !== (state.editing.sales_by || null)) patch.sales_by = sb;
    if (!state.editing) patch.stage = 'lead';

    if (state.editing) {
      var id = state.editing.id;
      /* Only what moved goes, over the row as read, so a newer Reassign or
         rename by a colleague is never put back (audit 2026-11-15). */
      patch = onlyChanged(patch, state.editing);
      if (!Object.keys(patch).length) { shutForm(); return; }
      writeClient(id, patch, state.editing.updated_at).then(function (r) {
        if (r.error) { msg('crmMsg', saveWord(r.error.message), 'err'); return; }
        if (!(r.data || []).length) {
          staleClient(id, function (found) {
            var fresh = state.clients.filter(function (x) { return x.id === id; })[0];
            if (!found || !fresh) { msg('crmMsg', 'Not saved. The database refused the request.', 'err'); return; }
            openForm(fresh);
            msg('crmMsg', STALE_LINE, 'err');
          });
          return;
        }
        var moved = changed(state.editing, patch, [
          ['name', 'Brand name'], ['client_code', 'Client ID'], ['industry_id', 'Industry', function (v) { return industryName(v, state.editing && state.editing.industry); }], ['market', 'Market'],
          ['owner_id', 'Person in charge', function (v) { return ownerName(v, state.editing && state.editing.owner); }], ['sales_by', 'Sales by', salesByName], ['source', 'Source'], ['commence', 'Urgency to commence', commenceWord],
          ['deal_note', 'Enquiry']]);
        if (moved) log('client.edited', { name: name, id: id }, moved);
        shutForm();
        /* The one row read back, never the whole list with its billing
           (2026-10-22, CLI-9). */
        db.from('clients').select(API.CLIENT_COLS).eq('id', id).single().then(function (q) {
          var found = state.clients.filter(function (x) { return x.id === id; })[0];
          if (!found) return;
          Object.assign(found, (q && !q.error && q.data) || patch);
          openClient(found);
        }, function () {
          var found = state.clients.filter(function (x) { return x.id === id; })[0];
          if (found) { Object.assign(found, patch); openClient(found); }
        });
      });
      return;
    }
    // Every client carries its own review link from the moment it exists, so
    // Content Review has nothing left to create.
    patch.access_token = token();
    uniqueSlug(name, function (first) {
    var tries = 0;
    var insert = function (slug) {
    patch.slug = slug;
    db.from('clients').insert(patch).select(API.CLIENT_COLS).single().then(function (r) {
      if (r.error) {
        /* The slug was checked against the clients this colleague can see;
           one held by a client out of their scope (every Chinese name reads
           `client`) is taken by the index, and the next number is asked. */
        if (r.error.code === '23505' && /slug/.test(String(r.error.message) + String(r.error.details || '')) && tries++ < 12) {
          insert(nextSlug(slug, tries)); return;
        }
        msg('crmMsg', saveWord(r.error.message), 'err'); return;
      }
      var salW = ($('crmContactSal') && $('crmContactSal').value) || '';
      log('client.added', { name: name, id: r.data.id }, sourceWord(patch.source) + (contactName ? ' · ' + (salW ? salW + ' ' : '') + contactName : ''));
      var phone = val('crmContactPhone'), email = val('crmContactEmail');
      var ct = {
        client_id: r.data.id, salutation: salW || null, name: contactName, phone: phone || null,
        whatsapp: waStore(val('crmContactWa'), phone),
        email: email || null, lang: 'en', is_primary: true
      };
      /* The contact is a second write. A refused one is said, and what was
         typed waits in the contact sheet on the new record, never lost. */
      var open = function (failed) {
        shutForm();
        loadClients(function () {
          openClient(r.data);
          if (!failed) return;
          openContact(null);
          $('ctSalutation').value = ct.salutation || '';
          $('ctName').value = ct.name; $('ctPhone').value = ct.phone || '';
          $('ctWa').value = waHandle(ct.whatsapp) || (ct.whatsapp !== ct.phone ? ct.whatsapp || '' : '');
          $('ctEmail').value = ct.email || ''; $('ctPrimary').checked = true;
          msg('ctMsg', 'The client was added, but the contact was not saved. Save it again.', 'err');
        });
      };
      db.from('client_contacts').insert(ct).select('id').then(function (c) {
        open(Boolean(c.error || !(c.data || []).length));
      }).catch(function () { open(true); });
    }).catch(function () { msg('crmMsg', 'Not saved. Please try again.', 'err'); });
    };
    insert(first);
    });
  });

  // ---- One client ---------------------------------------------------------
  /* The record's Details: repainted alone when a service line moves the
     value (2026-10-22, SL-4). */
  function paintFacts(c) {
    var mk = MON.market(MON.curOf(c));
    /* Person in charge has moved to the identity line and Added to Key dates,
       so neither is stated twice: a rail that repeats the head is a rail
       nobody reads. */
    $('crmFacts').innerHTML = [
      /* Null is Not set; every value is typed text, so it is always escaped
         (a stored Industry reading <span… once drew as markup). */
      ['Client ID', c.client_code || null],
      ['Source',   c.source ? sourceWord(c.source) : null],
      ['Sales by', c.sales_by ? salesByName(c.sales_by) : null],
      ['Industry', c.industry || null],
      ['Market',   (c.market === 'SG' ? 'Singapore' : 'Malaysia') + ' · ' + mk.sign],
      ['Value',    c.deal_value ? MON.money(c.deal_value, MON.curOf(c)) : null],
      ['Planned commencement', c.commence ? commenceWord(c.commence) : null]
    ].filter(function (f) { return f[1] !== ''; }).map(function (f) {
      return '<div><dt>' + f[0] + '</dt><dd>' +
        (f[1] == null ? '<span class="muted">Not set</span>' : esc(f[1])) + '</dd></div>';
    }).join('');
  }
  function openClient(c, restoring) {
    if ($('crmListMsg')) $('crmListMsg').textContent = '';
    /* Re-opening the same record is a repaint, not a navigation: logging a
       call moves the stage, which reads the client back, and that used to
       throw somebody out of the pane they were working in. */
    var same = Boolean(state.client && state.client.id === c.id);
    if (!same) { state.contacts = []; state.contactsFor = null; state.emailsFor = null; state.log = []; state.logDays = 0; state.touches = []; state.touchesGone = []; state.touchesRead = null; state.ovFail = {}; state.quotes = null; state.workOrders = null; ba.id = null; if (document.querySelector('[data-a="delclient"]')) document.querySelector('[data-a="delclient"]').hidden = false; if ($('crmQuotes')) $('crmQuotes').hidden = true; if ($('crmWorkOrders')) $('crmWorkOrders').hidden = true; }
    /* A record opens at its top. Opened from a list scrolled down, it kept
       the list's scroll and drew halfway down its own page (2026-09-28). A
       refresh restores its own place (`restoring`). */
    if (!same && !restoring) window.ADspaceChrome.scrollTo(0);
    state.fbOvFor = null; state.fbOv = null;
    state.links = null;
    state.client = c;
    /* The list was read once; Content Review's settings edit the same
       handles and logo, so a record opened from the list is read again and
       repainted where the row has moved on (2026-09-26). */
    if (!same) {
      /* White label and its wide logo (2026-10-07) are read with the record
         alone, never with the list: the logo is a picture. */
      db.from('clients').select('white_label, report_logo, brief, restricted_platform, restricted_since, restricted_note, portal_kept_at').eq('id', c.id).maybeSingle().then(function (r) {
        if (!r || r.error || !r.data || state.client !== c) return;
        c.portal_kept_at = r.data.portal_kept_at || null;
        paintPortalKept(c);
        c.white_label = Boolean(r.data.white_label); c.report_logo = r.data.report_logo || null;
        c.brief = r.data.brief || null;
        c.restricted_platform = r.data.restricted_platform || null; c.restricted_since = r.data.restricted_since || null;
        c.restricted_note = r.data.restricted_note || null;
        paintRestrict(c);
        paintBrandRead(c);
      }).catch(function () {});
      db.from('clients').select(API.CLIENT_COLS).eq('id', c.id).single().then(function (r) {
        if (!r || r.error || !r.data || state.client !== c) return;
        /* `updated_at` is stamped by `clients_touch` on every write, so it
           alone says whether the row moved; comparing every column redrew
           every pane on a difference of form (CLI-9). */
        if (r.data.updated_at === c.updated_at) return;
        Object.assign(c, r.data);
        openClient(c, true);
      }, function () {});
    }
    Array.prototype.forEach.call(document.querySelectorAll('#crmTabs [data-needs-activity]'), function (b) {
      b.hidden = !maySeeActivity();
    });
    gateTabs();
    $('crmListView').hidden = true;
    /* A record stands alone: Clients' view strip and the overdue invoices
       give way to it (2026-10-28). */
    if (window.ADspaceInvoices) window.ADspaceInvoices.hide();
    if (window.ADspacePayments) window.ADspacePayments.hide();
    $('crmViewsBox').hidden = true;
    $('crmWork').hidden = false;
    $('crmClientName').textContent = c.name || '';
    var w = stageWord(c.stage || 'lead');
    // The stage is a value, so it is a select on the head; the gate to Active
    // sits on it.
    var sel = $('crmClientStage');
    sel.innerHTML = STAGES.map(function (s) {
      var here = s[0] === (c.stage || 'lead');
      return '<option value="' + s[0] + '"' + (here ? ' selected' : '') +
        (!here && !bandMay(s[0], 'work') ? ' disabled' : '') + '>' + esc(s[1]) + '</option>';
    }).join('');
    sel.disabled = !bandMay(c.stage || 'lead', 'work');
    sel.className = 'select select-sm state-select ' + (w[2] || '');
    /* A reader who cannot move the stage reads it as a status, never a
       select drawn disabled (2026-10-27, CLI-16). */
    sel.hidden = sel.disabled;
    $('crmClientStageRead').hidden = !sel.disabled;
    $('crmClientStageRead').className = 'chip-state ' + (w[2] || '');
    $('crmClientStageRead').textContent = w[1];
    /* A lead nobody holds is anybody's to take who may work leads; one the
       salesperson brought in (Sales by) is held, its Person in charge left
       for whoever runs the account (the user, 2026-11-06). */
    $('crmTake').hidden = !(bandKey(c.stage) === 'clients.leads' && !c.owner_id && !String(c.owner || '').trim() && !c.sales_by &&
                            bandMay(c.stage, 'work') && bridge.me && bridge.me() && bridge.me().name);
    /* Edit and Brand's Edit change the record, so they ask its band at Work
       as the database does; a View group was offered both, and its save was
       refused as nothing changed (audit, 2026-10-03). The ⋯ leaves when
       nothing in it can be pressed. */
    var canWork = bandMay(c.stage || 'lead', 'work');
    $('crmEdit').hidden = !canWork;
    $('crmClientMenuWrap').hidden = !canWork && !mayPart('clients', 'manage');
    /* Request feedback on WhatsApp (2026-10-09; the composer from
       2026-10-10, js/whatsapp.js): where the feedback template is on, at
       WhatsApp Manage and its Feedback request part, the client read. */
    /* Request feedback (CLIENT FEEDBACK, 2026-11-24; the user: "only
       requested feedback (via email) to main pic"): a client (Active, Paused
       or Past, 2026-11-27), never a lead,
       at Clients Work, where this colleague may send email by hand; the
       database refuses the same (`feedback_mail_begin`). */
    /* FEEDBACK COPIED FOR WHATSAPP (2026-11-27): or copied for the
       client's WhatsApp group, where this colleague may send WhatsApp by
       hand (`feedback_wa_copy`). */
    state.fbMay = bandKey(c.stage) !== 'clients.leads' && canWork && mayPart('clients', 'work') &&
      (!bridge.may || bridge.may('send.email') || bridge.may('send.whatsapp'));
    paintFbAct();
    if (state.fbMay) $('crmClientMenuWrap').hidden = false;
    /* Introduce representative (2026-11-11): a lead whose Sales by is set is
       told on WhatsApp who of the business development team took their
       enquiry, where that template is on; wa_compose_prepare refuses it
       for a client (`not-lead`) or with no Sales by. */
    $('crmIntroduce').hidden = true;
    if (bandKey(c.stage) === 'clients.leads' && c.sales_by && window.ADspaceWhatsApp && window.ADspaceWhatsApp.may('representative')) {
      var inFor = c.id;
      window.ADspaceWhatsApp.on('representative').then(function (yes) {
        if (!state.client || state.client.id !== inFor || !yes) return;
        $('crmIntroduce').hidden = false;
        $('crmClientMenuWrap').hidden = false;
      });
    }
    paintRestrict(c);
    paintVic(c);
    paintTest(c);
    paintPortalKept(c);
    /* There is no Account status block: the stage select in the head says
       where the record stands and the Timeline says for how long, with the
       overdue mark on the stage that is running. A rail block repeating the
       head's own control was the same fact twice. */

    paintIdentity(c);

    paintFacts(c);
    paintSuppliers(c, !same || restoring);

    /* The journey is the Timeline's, stated once: it was a mute line here as
       well, so a record printed "Lead 10 days · Active today" under Details
       and the same durations again in the rail. */

    paintLinks(c);

    fillBilling(c);
    paintBilling(c);
    fillBrand(c);
    paintBrandRead(c);
    msg('crmWorkMsg', ''); msg('crmBillMsg', ''); msg('crmBrandMsg', ''); msg('crmServiceMsg', '');
    afterOpen(c, same, restoring);
  }
  // Website, phone and the social pages, as things to open rather than read.
  function paintLinks(c) {
    var links = [];
    if (c.website) links.push(linkChip(c.website, 'Website', true));
    if (c.phone)   links.push(linkChip('tel:+' + window.ADspaceAPI.waNumber(c.phone), window.ADspaceAPI.phoneWord(c.phone), false));
    /* The field holds a handle now, not a link, so where to open it is
       derived per platform: `https://` + a handle gives `https://starliving`,
       which is nothing. rednote addresses a profile by id, so a display name
       stored there will not resolve — the chip still carries what we hold,
       because showing it is what tells somebody it is the wrong shape. */
    [['handle_ig', 'Instagram'], ['handle_fb', 'Facebook'],
     ['handle_tiktok', 'TikTok'], ['handle_xhs', 'rednote']].forEach(function (p) {
      if (c[p[0]]) links.push(linkChip(profileUrl(p[0], c[p[0]]), p[1], true));
    });
    $('crmLinks').innerHTML = links.join('');
  }
  function afterOpen(c, same, restoring) {
    shutContact();
    shutTouch();
    shutService();
    loadContacts();
    loadServices();
    loadDocuments();
    loadRequests();
    loadTouches();
    if (maySeeActivity()) loadClientLog();
    /* The Engagements pane is read when a record is opened or entered again,
       and drawn from that answer on a repaint (a save elsewhere on it). */
    loadEngage(!same || restoring);
    showPane(restoring ? paneFromUrl() : (same ? pane : 'overview'));
    setUrl();
    if (restoring) restoreScroll(true);
  }

  /* ---- The record's own panes ------------------------------------------
     Seven sections in one column meant Documents was a scroll away from the
     services it quotes and Billing was a scroll away from the contact it
     names. The pane is in the address, so a refresh, a pasted link, Back and
     Forward all land on the section somebody was working in. */
  /* Six tabs (2026-10-15; the user: the strip was "gradually increasing,
     and its getting longer"). Each tab shows its parts one under the other,
     each part keeping its own heading and its own address: `tab=billing`
     opens Account on Billing, so every link written before still lands.
     The Activity record has no tab: it opens from the rail's Recent
     activity (View all), and the strip then marks none. Client feedback
     made a seventh; Interactions holds Calls and visits and Feedback, so
     the strip stays at six (2026-11-24; `tab=calls` and `tab=feedback`
     open it on their part). */
  /* In the order a client is won (2026-11-25, the user): Overview,
     Interactions, Brand, Services, Account, Engagements. */
  var TABS = { overview: ['overview'], interactions: ['calls', 'feedback'], brand: ['brand'], services: ['services', 'documents', 'links'],
    account: ['contacts', 'billing'], engagements: ['engagements', 'checklists'], activity: ['activity'] };
  var GROUP_OF = {};
  Object.keys(TABS).forEach(function (g) { TABS[g].forEach(function (k) { GROUP_OF[k] = g; }); });
  /* Every part's address and every tab's own (`tab=account`, `tab=interactions`). */
  var PANES = Object.keys(GROUP_OF).concat(Object.keys(TABS).filter(function (g) { return !GROUP_OF[g]; }));
  /* The tab a pane stands in. */
  function groupOf(k) { return TABS[k] ? k : GROUP_OF[k]; }
  var PART_OF = { calls: 'clients.calls', contacts: 'clients.contacts', billing: 'clients.billing',
    checklists: 'clients.checklists' };
  /* A pane holding several parts is drawn where any of them is readable
     (2026-10-22): Services holds Quotations, Service lines and Requests,
     Documents the Letters and the client letters Documents issues, Brand
     the brand and a white-label client's reports. */
  var PARTS_OF = { services: ['clients.quotes', 'clients.services', 'clients.requests'],
    documents: ['clients.documents', 'register.documents'], brand: ['clients.brand', 'reports.whitelabel'] };
  var pane = 'overview';
  /* Engagements is drawn for a client engaged now or before, or one holding
     anything there (js/engage.js); a lead's waits for the answer. Its tab
     stays for the checklists. */
  var engShown = null;

  function paneFromUrl() {
    var t = new URLSearchParams(location.search).get('tab') || '';
    /* The record's Reports tab became Engagements (2026-10-10): an older
       link lands on the client's reports by month. */
    if (t === 'reports') t = 'engagements';
    return PANES.indexOf(t) >= 0 || t === 'work' ? t : 'overview';
  }
  /* A part is drawn where its reader may open it. */
  function partOk(k) {
    if (k === 'activity') return maySeeActivity();
    /* Feedback is asked of a client, never a lead (CLIENT FEEDBACK, 2026-11-24). */
    if (k === 'feedback') return !!state.client && bandKey(state.client.stage) !== 'clients.leads' && mayPart('clients', 'view');
    /* A client's short links (SHORT LINK CLICKS, 2026-11-27): read at Short
       Links View, drawn once the client holds one. */
    if (k === 'links') return !!state.client && mayPart('links', 'view') && !!(state.links && state.links.length);
    if (k === 'engagements') {
      var c = state.client, ENG = window.ADspaceEngage;
      return !!c && (ENGAGED.indexOf(c.stage) > -1 || !!(ENG && ENG.holds(c.id)));
    }
    if (PARTS_OF[k]) return PARTS_OF[k].some(function (p) { return mayPart(p, p === 'reports.whitelabel' ? 'work' : 'view'); });
    return !PART_OF[k] || mayPart(PART_OF[k], 'view');
  }

  /* `visit` is a move somebody made to the pane (its tab, Back, a link on
     the Overview), which reads Engagements again; a repaint does not. */
  function showPane(key, visit) {
    /* A client's months, meetings and tasks moved to My Work's Months view
       (2026-09-25), so an older link to this record's Work pane lands there. */
    if (key === 'work' && state.client && bridge.show) {
      history.replaceState(null, '', '/admin/?s=work&view=months&wc=' +
        encodeURIComponent(state.client.slug || state.client.id));
      bridge.show('work');
      return;
    }
    if (PANES.indexOf(key) < 0) key = 'overview';
    var group = groupOf(key);
    var parts = TABS[group].filter(partOk);
    /* A part not readable falls to its tab's first readable part; a tab
       with none falls to Overview. Engagements' own part waits for its
       answer, so its tab never falls while the checklists stand. */
    if (!parts.length) { key = 'overview'; group = 'overview'; parts = ['overview']; }
    else if (!TABS[key] && parts.indexOf(key) < 0) key = parts[0];
    pane = key;
    /* On its own pane the act is the pane's head's: offered once on a screen. */
    var lc = $('crmLogCall');
    if (lc) lc.classList.toggle('is-here', parts.indexOf('calls') > -1);
    Array.prototype.forEach.call(document.querySelectorAll('#crmTabs .tab'), function (b) {
      var on = b.getAttribute('data-pane') === group;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#crmWork .rec-pane'), function (el) {
      el.hidden = parts.indexOf(el.getAttribute('data-pane')) < 0;
    });
    if (parts.indexOf('activity') > -1 && !(state.log || []).length) loadClientLog();
    if (group === 'overview') paintSummary();
    if (group === 'engagements' && visit) loadEngage(true);
    /* A visit reads the calls again: a colleague may have logged one since. */
    if (parts.indexOf('calls') > -1 && visit) loadTouches();
    if (parts.indexOf('billing') > -1) loadDetForm();
    if (parts.indexOf('feedback') > -1) loadFeedback();
    if (group === 'services' && (visit || !state.links)) loadShortLinks();
    paintFbAct();
    /* The billing entities are read again on a visit: one may have been
       added from another client it bills (2026-10-29). */
    if (parts.indexOf('billing') > -1 && visit && state.client && !state.entLoading) { state.entFor = null; loadEntities(); }
    /* The client's unpaid invoices from Bukku (2026-10-28), read once a visit. */
    if (parts.indexOf('billing') > -1 && window.ADspaceInvoices && state.client) window.ADspaceInvoices.client($('odClient'), state.client, visit);
    /* The checklists are read on every visit and on a record opened on
       them (2026-10-15). */
    /* An address naming the other checklist opens it, even on a record
       already showing one (2026-10-27, OVW-12). */
    var ckWant = new URLSearchParams(location.search).get('list');
    if (parts.indexOf('checklists') > -1 && window.ADspaceChecklists && state.client &&
        (visit || ckFor !== state.client.id || (ckWant && ckWant !== window.ADspaceChecklists.kind(state.client.id)))) {
      ckFor = state.client.id;
      window.ADspaceChecklists.mount($('crmChecklists'), { db: db, client: state.client, msg: msg, undo: undoBar,
        brief: function (filled) { if (filled.length) { ba.id = null; briefAgain(state.client); } } });
    }
    /* A part named by itself, below its tab's first, is brought into view. */
    if (!TABS[key] && parts[0] !== key) {
      var el = document.querySelector('#crmWork .rec-pane[data-pane="' + key + '"]');
      if (el) requestAnimationFrame(function () { window.ADspaceChrome.underHead(el); });
    } else if (visit) {
      /* A pane opened from low on the page (the rail's View all, a part's
         View all) starts at its top, under the console's head, never above
         the screen where the press left it (2026-11-26, the user: "I have
         to scroll up to view it"). A pane already in view stays put. */
      requestAnimationFrame(function () { window.ADspaceChrome.underHead($('crmTabs'), true); });
    }
  }
  var ckFor = null;

  gateTabs();
  Array.prototype.forEach.call(document.querySelectorAll('#crmTabs .tab'), function (b) {
    b.addEventListener('click', function () {
      if (b.getAttribute('data-pane') === pane) return;
      showPane(b.getAttribute('data-pane'), true);
      pushUrl();
    });
  });
  /* The whole Activity record, from the rail's Recent activity. */
  if ($('crmLogAll')) $('crmLogAll').addEventListener('click', function () {
    if (pane === 'activity') return;
    showPane('activity', true);
    pushUrl();
  });
  /* Back and Forward move between panes, because the pane is in the address
     and the address is what the browser remembers. */
  window.addEventListener('popstate', function () {
    if ($('crmWork').hidden) return;
    showPane(paneFromUrl(), true);
  });

  /* What the portal recorded about this client, read by its id
     (`activity_log.client_id`), so a rename keeps every line. */
  function loadClientLog() {
    var box = $('crmLogList');
    var c = state.client;
    if (!box || !c) return;
    UI.skeleton(box, 3);
    /* The last days first, Show more reading older pages
       (`ADspaceRecords.pager`, 2026-11-28). */
    var R = window.ADspaceRecords;
    var pg = R.pager(function () { return db.from('activity_log').select('*').eq('client_id', c.id); }, 50);
    var rows = [];
    function draw() {
      if (state.client !== c) return;
      /* Kept so the rail can show the last three without a second read: the
         record has already paid for this one. */
      state.log = rows;
      state.logDays = pg.more && !rows.length ? pg.days : 0;
      railLog();
      /* One line an entry, the client named once by the record itself. */
      box.innerHTML = '<div class="softpanel recpanel"></div>';
      R.paint(box.firstChild, rows.map(recordOf), pg.more && !rows.length ? { empty: R.none(pg.days) } : null);
      if (pg.more) R.earlier(box.firstChild, more);
    }
    function took(r, retry) {
      if (r.error) { UI.failLine(box, 'Activity', r.error.message, retry); return; }
      rows = rows.concat(r.data || []);
      draw();
    }
    function more() { pg.next().then(function (r) { took(r, more); }).catch(function (e) { UI.failLine(box, 'Activity', e && e.message, more); }); }
    pg.first().then(function (r) { took(r, loadClientLog); })
      .catch(function (e) { UI.failLine(box, 'Activity', e && e.message, loadClientLog); });
  }
  function recordOf(x) {
    var A = window.ADspaceAdmin;
    var r = A && A.record ? A.record(x) : { at: x.created_at, who: x.actor || 'System', what: logWord(x.action), detail: x.detail || '' };
    r.on = '';
    /* Every line here is about this client; a document keeps its own
       reference as the thing it is about, so two documents never fold. */
    if (r.key == null) r.key = 'client';
    return r;
  }

  /* The console already names every action in one place; this reads it rather
     than keeping a second list that would drift from the first. */
  function logWord(action) {
    var A = window.ADspaceAdmin && window.ADspaceAdmin.actionLabel;
    var hit = A && A[action];
    return (hit && hit[0]) || String(action || '').replace(/[._]/g, ' ');
  }


  /* ---- Identity ---------------------------------------------------------
     The record opens on something that says which company this is. The mark
     is the client's own logo where we hold one (`clients.logo_url`, already
     read for the mockups) and their initials where we do not; the logo is the
     client's artwork and is never inverted, which is why the disc behind it
     stays light in both themes, exactly as the review mockups do. */
  /* The campaign record draws the same mark, so the reading lives once, in
     `ADspaceState.initials`. Two copies of it drifted the moment one screen
     learned about the ampersand in "Doe & Carter" and the other did not. */
  function initialsOf(name) { return UI.initials(name); }

  /* THIS MONTH, ONE LINE (2026-10-08, the user: "All yes"). Under the
     person in charge, how the client's month is going: its tasks done of
     those it holds, what is past its due date, and the day its report is
     owed. The month whose span holds today (`start_day`), counted by
     `ops_engagement_counts` (the whole month, whoever asks) with the open
     tasks the reader sees; pressed, it opens the month in My Work. A lead, a
     client with no month now, or a reader without My Work draws nothing.
     Read with the Engagements pane (js/engage.js, 2026-10-10), so the
     record reads the client's months once. */
  function paintMonthLine(c) {
    var meta = $('crmIdMeta'), line = $('crmMonthLine');
    if (!meta) return;
    if (!line) {
      line = document.createElement('button');
      line.type = 'button'; line.id = 'crmMonthLine'; line.className = 'linkbtn rec-month'; line.hidden = true;
      meta.parentNode.insertBefore(line, meta.nextSibling);
    }
    line.hidden = true;
    var ENG = window.ADspaceEngage;
    if (!c || !ENG || !(bridge.may && bridge.may('ops', 'view')) || ['active', 'paused'].indexOf(c.stage) < 0) return;
    var f = ENG.monthNow(c.id);
    if (!f) return;
    var parts = ['<span class="part">' + esc(f.word + ': ' + f.done + ' of ' + f.held + ' done') + '</span>'];
    if (f.late) parts.push('<span class="part"><span aria-hidden="true">· </span><span class="is-err">' + f.late + ' overdue</span></span>');
    if (f.due) {
      /* Malaysia's clock reads the day (review 2026-11-24: a second copy). */
      parts.push('<span class="part"><span aria-hidden="true">· </span>Report due ' + esc(ADspaceClock.date(f.due, { year: false })) + '</span>');
    }
    var tone = f.late ? 'is-late' : (f.held && f.done >= f.held) ? 'is-ok' : 'is-wait';
    line.innerHTML = '<span class="rec-month-dot ' + tone + '" aria-hidden="true"></span>' + parts.join('') +
      window.ADspaceIcons.glyph('chevron', 'ovgo-chev');
    line.setAttribute('aria-label', line.textContent.replace(/\s+/g, ' ').trim() + '. Open the month in My Work');
    line.onclick = function () {
      history.replaceState(null, '', '/admin/?s=work&view=months&wc=' + encodeURIComponent(c.slug || c.id));
      if (bridge.show) bridge.show('work');
    };
    line.hidden = false;
  }

  function paintIdentity(c) {
    var mark = $('crmClientMark');
    if (mark) {
      if (c.logo_url) {
        mark.className = 'rec-mark has-logo';
        mark.innerHTML = '<img src="' + esc(c.logo_url) + '" alt="">';
        var img = mark.querySelector('img');
        img.addEventListener('error', function () {
          mark.className = 'rec-mark';
          mark.textContent = initialsOf(c.name);
        });
      } else {
        mark.className = 'rec-mark';
        mark.textContent = initialsOf(c.name);
      }
      mark.classList.toggle('is-vic', isVic(c.id));
    }
    if ($('crmVicTag')) $('crmVicTag').innerHTML = vicTagOf(c.id);
    /* What identifies the client rather than what describes them: who we
       write to and in which language, and who here owns the account. Each
       part is omitted when it is not known, so the line never stands in for
       a fact nobody has recorded. */
    var main = (state.contacts || []).filter(function (x) { return x.is_primary; })[0] ||
               (state.contacts || [])[0];
    var bits = [];
    if (main && main.lang && LANG_WORD[main.lang]) bits.push('Prefers ' + LANG_WORD[main.lang]);
    if (c.owner) bits.push('Person in charge: ' + c.owner);
    else if (c.sales_by) bits.push('Sales by: ' + salesByName(c.sales_by));
    var meta = $('crmIdMeta');
    if (meta) {
      meta.textContent = bits.join('  ·  ');
      meta.hidden = !bits.length;
    }
    paintMonthLine(c);
    paintAhead(c);
  }

  /* The stage set ahead, under the meta (CLIENT STAGE AHEAD): "Past from 1
     Dec 2026 (Tuesday) · Completed", changed where it is read (Edit) and
     withdrawn there (Withdraw) at the band's Work; a stage set by hand
     meanwhile replaces it, so the select is the way in. */
  function paintAhead(c) {
    var meta = $('crmIdMeta');
    if (!meta) return;
    var line = $('crmAheadLine');
    if (!line) {
      line = document.createElement('p');
      line.id = 'crmAheadLine'; line.className = 'rec-id-meta rec-ahead'; line.hidden = true;
      var after = $('crmMonthLine') || meta;
      after.parentNode.insertBefore(line, after.nextSibling);
    }
    line.hidden = !(c && c.stage_next);
    if (line.hidden) { line.innerHTML = ''; return; }
    var may = bandMay(c.stage || 'lead', 'work') && bandMay(c.stage_next, 'work');
    line.innerHTML = '<span class="rec-ahead-word">' + esc(aheadWord(c, { named: true })) +
      (c.stage_next_reason ? '<span aria-hidden="true"> · </span>' + esc(leaveWord(c.stage_next_reason)) : '') + '</span>' +
      (may ? '<span class="rec-ahead-acts"><button class="linkbtn" id="crmAheadEdit" type="button">Edit</button>' +
             '<button class="linkbtn" id="crmAheadOff" type="button">Withdraw</button></span>' : '');
    if (!may) return;
    $('crmAheadEdit').setAttribute('aria-label', 'Edit ' + aheadWord(c));
    $('crmAheadOff').setAttribute('aria-label', 'Withdraw ' + aheadWord(c));
    $('crmAheadEdit').addEventListener('click', function () {
      askLeave(c, c.stage_next, function (why) { return setAhead(c, c.stage_next, why, true); }, true);
    });
    $('crmAheadOff').addEventListener('click', function () { withdrawAhead(c); });
  }

  /* ---- The record's Overview -------------------------------------------
     Overview used to be the Engagements list and, for a lead, nothing at all:
     the pane you land on had less on it than any other. It reads as an
     operational record now — flat titled sections divided by hairlines, the
     way the rest of this console draws a table — and every row in it comes
     from what the record has already loaded: the contacts, the service lines,
     the documents and the calls. No second read, no stored number, no
     invented metric, and a section that has nothing says so in one line
     rather than disappearing, because "no documents" is itself an answer. */
  function paintSummary() {
    var box = $('crmSummary');
    var c = state.client;
    if (!box || !c) return;

    /* In the tabs' order (2026-10-11): Calls and visits, then the contacts,
       the services and the letters; a section the reader may not open is
       not drawn, and one whose read was refused says so, never empty. */
    var secs = [ovQuotes(), ovTouches(), ovFeedback(c), ovServices(c), ovDocuments(c), ovContact(c)].join('');
    box.innerHTML = secs ? '<div class="ovcard">' + secs + '</div>' : '';

    wireGo(box);
    paintRail(c);
  }

  /* One handler for every control that opens a pane, in the Overview and in
     the rail alike, so the address follows wherever somebody entered. */
  function wireGo(box) {
    Array.prototype.forEach.call(box.querySelectorAll('[data-go]'), function (b) {
      b.addEventListener('click', function () {
        showPane(b.getAttribute('data-go'), true);
        pushUrl();
      });
    });
  }

  var CHEV = window.ADspaceIcons.glyph('chevron', 'ovgo-chev');
  /* The same pen the Overview's Contact details carries, so the one control
     that edits a value in place is one mark everywhere in the record. */
  var PEN = window.ADspaceIcons.glyph('pen');

  /* The glyphs the record's rows carry. One per kind of thing, neutral, drawn
     at 16px with the stroke every other mark in the console uses, so a list
     can be scanned by shape before it is read. */
  var RICON = { whatsapp: 'whatsapp', calendar: 'calendar', phone: 'phone', pin: 'pin', person: 'user', meeting: 'meeting', chat: 'chat', mail: 'mail', file: 'doc',
    tag: 'tag', image: 'image', speaker: 'megaphone', link: 'link', pencil: 'pen', dot: 'more' };
  function ico(name, cls) { return window.ADspaceIcons.glyph(RICON[name] || RICON.dot, cls || 'railico'); }
  /* A call's glyph is its kind. */
  var KIND_ICON = { call: 'phone', visit: 'pin', meeting: 'meeting', whatsapp: 'whatsapp', email: 'mail', note: 'chat' };

  /* A section is a heading and the one control that opens what it summarises,
     which is this portal's section head drawn flat rather than as a card. An
     Edit carries the pen and no chevron; a View all carries the chevron. */
  var OV_PART = { calls: 'clients.calls', contacts: 'clients.contacts', services: 'clients.services', documents: 'clients.documents' };
  function ovFailed(go, on) {
    state.ovFail = state.ovFail || {};
    if (Boolean(state.ovFail[go]) === on) return;
    state.ovFail[go] = on;
    paintSummary();
  }
  function ovSection(title, go, goWord, body, isEdit, part) {
    var need = part || OV_PART[go];
    if (need && !mayPart(need, 'view')) return '';
    if (state.ovFail && state.ovFail[go]) { body = ovNone('This part could not be loaded. Refresh the page.'); goWord = 'View all'; isEdit = false; }
    /* A colleague who may only read the pane is offered the way to it, never
       Edit or Manage (audit, 2026-10-03). */
    if (goWord !== 'View all' && state.client &&
        !(bandMay(state.client.stage || 'lead', 'work') && mayPart('clients.' + go, 'work'))) {
      goWord = 'View all'; isEdit = false;
    }
    return '<section class="ovsec">' +
      '<div class="ovsec-head"><h3>' + esc(title) + '</h3>' +
      '<button class="btn btn-quiet btn-sm ovgo' + (isEdit ? ' is-edit' : '') + '" type="button" data-go="' + esc(go) + '">' +
        (isEdit ? ico('pencil', 'ovgo-pen') + esc(goWord) : esc(goWord) + CHEV) + '</button></div>' + body + '</section>';
  }
  /* Nothing there is a line, not a dashed box and not a sentence explaining
     what the section would have held. */
  function ovNone(text) { return '<p class="ovnone">' + esc(text) + '</p>'; }

  /* The client's standing (the linked sections, 2026-11-27): the newest
     answer's score in the Feedback part's own words, its form and day, red
     in the low band, and when a request was last sent, {n} months ago in red
     past the Business setting. Read with the record from the Feedback
     part's own function, once a client. */
  function ovFeedback(c) {
    if (!partOk('feedback')) return '';
    if (state.fbOvFor !== c.id) {
      state.fbOvFor = c.id; state.fbOv = null;
      db.rpc('feedback_client', { p_client: c.id }).then(function (r) {
        if (!state.client || state.client.id !== c.id) return;
        if (r.error || (r.data || {}).error) throw r.error || new Error((r.data || {}).error);
        state.fbOv = r.data.requests || [];
        ovFailed('feedback', false);
        paintSummary();
      }).catch(function () { if (state.client && state.client.id === c.id) ovFailed('feedback', true); });
      return '';
    }
    var rows = state.fbOv;
    if (!rows) return '';
    if (!rows.length) return ovSection('Client feedback', 'feedback', 'View all', ovNone(window.ADspaceWords.line.noFeedback));
    var by = function (k) { return function (a, b) { return String(b[k] || '') < String(a[k] || '') ? -1 : 1; }; };
    var asked = rows.slice().sort(by('created_at'))[0];
    var answered = rows.filter(function (r) { return r.response; }).map(function (r) { return Object.assign({ kind: r.kind }, r.response); })
      .sort(by('submitted_at'))[0];
    var months = Number(window.ADspaceMoney.setting('feedback_quiet_months')) || 0;
    /* Whole months since the client was last asked, Malaysia's days. */
    var a0 = window.ADspaceClock.day(asked.created_at).split('-').map(Number);
    var t0 = String(window.ADspaceClock.today()).split('-').map(Number);
    var since = (t0[0] - a0[0]) * 12 + t0[1] - a0[1] - (t0[2] < a0[2] ? 1 : 0);
    var pairs = [];
    pairs.push(['Latest score', answered
      ? '<span' + (answered.band === 'low' ? ' class="is-late"' : '') + '>' + esc([fbScore(answered), FB_KIND[answered.kind], niceDate(answered.submitted_at)].filter(Boolean).join(' · ')) + '</span>'
      : '<span class="mute">Not answered</span>']);
    pairs.push(['Last sent', esc(niceDate(asked.created_at)) + (months && since >= months ? ' <span class="is-late">· ' + esc(since + (since === 1 ? ' month ago' : ' months ago')) + '</span>' : '')]);
    return ovSection('Client feedback', 'feedback', 'View all', ovRows(pairs));
  }

  function ovRows(pairs) {
    return '<dl class="ovfacts">' + pairs.map(function (p) {
      return '<div><dt>' + esc(p[0]) + '</dt><dd>' + p[1] + '</dd></div>';
    }).join('') + '</dl>';
  }

  function ovContact(c) {
    var list = state.contacts || [];
    if (!list.length) {
      return ovSection('Contact details', 'contacts', 'Edit', ovNone('No contacts.'), true);
    }
    var m = list.filter(function (x) { return x.is_primary; })[0] || list[0];
    var rows = [['Primary contact', '<b>' + esc(ADspaceWords.person(m.salutation, m.name)) + '</b>' +
      (m.role ? '<span class="ovmeta">' + esc(m.role) + '</span>' : '')]];
    var mUser = waHandle(m.whatsapp);
    /* A WhatsApp number of its own (no phone, or another number) is a row
       of its own: the number, then the WhatsApp chip (the user, 2026-11-10:
       "usually we communicate via WhatsApp"). One equal to the phone rides
       on the phone's row. */
    var mWa = !mUser && m.whatsapp && waNumber(m.whatsapp) &&
      waNumber(m.whatsapp) !== waNumber(m.phone || '') ? m.whatsapp : '';
    if (m.phone) {
      /* A button, not a word run against the number with nothing between them:
         it is a thing to press and it is the same `.plink` the contact row
         and the client's own page already draw. */
      rows.push(['Phone', '<span class="ovreach"><a class="plink" href="tel:+' + esc(window.ADspaceAPI.waNumber(m.phone)) + '">' + reachGlyph('phone') + esc(window.ADspaceAPI.phoneWord(m.phone)) + '</a>' +
        (mUser || mWa ? '' : waLink(m.whatsapp || m.phone, (state.client || {}).market)) + '</span>']);
    }
    if (mWa) {
      rows.push(['WhatsApp', '<span class="ovreach">' + esc(mWa) +
        waLink(mWa, (state.client || {}).market) + '</span>']);
    }
    if (mUser) {
      rows.push(['WhatsApp', '<span class="ovreach">@' + esc(mUser) +
        waLink(m.whatsapp, (state.client || {}).market) + '</span>']);
    }
    /* Every way to reach the person is the outlined contact chip, never an
       underlined word (the user, 2026-09-28). */
    if (m.email) rows.push(['Email', '<span class="ovreach"><a class="plink" href="mailto:' + esc(m.email) + '">' + reachGlyph('mail') + esc(m.email) + '</a></span>']);
    if (m.lang && LANG_WORD[m.lang]) rows.push(['Language', 'Prefers ' + esc(LANG_WORD[m.lang])]);
    /* Person in charge is on the identity line above and is not repeated
       here; a record that states a fact twice is a record nobody reads. */
    if (c.enquiry) rows.push(['Enquiry', esc(c.enquiry)]);
    if (list.length > 1) {
      rows.push(['Other contacts', (list.length - 1) + (list.length === 2 ? ' person' : ' people')]);
    }
    return ovSection('Contact details', 'contacts', 'Edit', ovRows(rows), true);
  }

  /* The lines the client is paying for, or was quoted. Enquired lines are not
     shown here for the same reason the letter leaves them out: nobody has put
     a price on them yet. */
  function ovServices(c) {
    var all = state.services || [];
    var rows = all.filter(function (l) { return l.state === 'confirmed' || l.state === 'quoted'; });
    if (!rows.length) {
      return ovSection('Services', 'services', 'Manage services',
        ovNone(all.length ? 'Enquired: ' + all.length + (all.length === 1 ? ' service line.' : ' service lines.')
                          : 'No service lines.'));
    }
    var body = '<div class="ovtable">' +
      '<div class="ovhead ovrow-svc"><span>Service</span><span>Details</span><span>Amount</span><span>State</span></div>' +
      rows.slice(0, 5).map(function (l) {
        var st = SV_STATE[l.state] || ['', ''];
        return '<div class="ovrow ovrow-svc">' +
          '<span class="ovname">' + esc(l.label || '') + '</span>' +
          '<span class="ovdim">' + esc(termWord(l) || '') + '</span>' +
          '<span class="ovamt">' + esc(MON.money2(amountOf(l), MON.curOf(c))) + '</span>' +
          '<span><span class="tone ' + esc(st[1] || '') + '">' + esc(st[0] || l.state) + '</span></span>' +
        '</div>';
      }).join('') +
      (rows.length > 5 ? '<p class="ovmore">' + (rows.length - 5) + ' more</p>' : '') +
      '</div>';
    return ovSection('Services', 'services', 'Manage services', body);
  }

  /* The quotations come first while there are any: on a lead from the
     website they are what the record is about. */
  function ovQuotes() {
    var Q = window.ADspaceQuotes;
    if (!Q || !(state.quotes || []).some(function (q) { return !q.removed_at; })) return '';
    return ovSection('Quotations', 'services', 'View all', Q.overview(state.quotes, liveMap()), false, 'clients.quotes');
  }

  function ovDocuments() {
    var rows = state.documents || [];
    if (!rows.length) return ovSection('Letters', 'documents', 'View all', ovNone('None issued.'));
    var body = '<div class="ovtable">' +
      '<div class="ovhead ovrow-doc"><span>Reference</span><span>Type</span><span>Issued</span><span>State</span></div>' +
      rows.slice(0, 4).map(function (d) {
        return '<div class="ovrow ovrow-doc">' +
          '<span class="ovname">' + esc(d.number || '') + '</span>' +
          '<span class="ovdim">' + esc(DOC_WORD[d.kind] || d.kind || '') + '</span>' +
          '<span class="ovdim">' + esc(d.issued_at ? niceDate(d.issued_at) : '') + '</span>' +
          '<span>' + (d.voided_at ? '<span class="tone is-off">Void</span>' : '<span class="tone is-ok">Issued</span>') + '</span>' +
        '</div>';
      }).join('') +
      (rows.length > 4 ? '<p class="ovmore">' + (rows.length - 4) + ' more</p>' : '') +
      '</div>';
    return ovSection('Letters', 'documents', 'View all', body);
  }

  function ovTouches() {
    var rows = callsInOrder();
    if (!rows.length) return ovSection('Calls and visits', 'calls', 'View all', ovNone('No calls or visits.'));
    var body = '<ul class="ovlog">' + rows.slice(0, 3).map(function (x) {
      if (x.e) {
        return '<li class="ovlog-row is-month">' +
          '<span class="ovlog-ico">' + ico('meeting', '') + '</span>' +
          '<span class="ovlog-main">' +
            '<span class="ovlog-kind">' + esc(KIND_WORD.meeting) + '</span>' +
            '<span class="ovlog-text">' + esc('Content meeting · ' + monthWord(x.e)) + '</span>' +
          '</span>' +
          '<span class="ovlog-when">' + esc(niceDate(x.e.meeting_at)) +
            '<span class="ovmeta">' + esc(monthMeetLine(x.e)) + '</span></span>' +
        '</li>';
      }
      var t = x.t;
      return '<li class="ovlog-row">' +
        '<span class="ovlog-ico">' + ico(KIND_ICON[t.kind] || 'chat', '') + '</span>' +
        '<span class="ovlog-main">' +
          '<span class="ovlog-kind">' + esc(KIND_WORD[t.kind] || t.kind || '') + '</span>' +
          (t.summary ? '<span class="ovlog-text">' + esc(t.summary) + '</span>' : '') +
        '</span>' +
        '<span class="ovlog-when">' + esc(niceDate(t.happened_at)) +
          (t.contact_name ? '<span class="ovmeta">with ' + esc(t.contact_name) + '</span>' : '') + '</span>' +
      '</li>';
    }).join('') + '</ul>';
    return ovSection('Calls and visits', 'calls', 'View all', body);
  }

  /* ---- The rail ---------------------------------------------------------
     What is true whichever pane is open. Every block leaves entirely when the
     data behind it is not there, so nothing on it is a placeholder. */
  /* A restricted account (2026-10-10; the user: "account restricted"): which
     platform, since when and why, red in the rail while it stands, set from
     the ⋯ and cleared in place. Filed under client.edited from and to. */
  /* VERY IMPORTANT CLIENTS (2026-10-15, the user). The tag and the ring
     come from the console's one read (`ADspaceAdmin.vic`); an admin, or a
     group given `clients.vic`, marks a client VIC from the ⋯ with an
     optional note and its since date, changes the date in place under Key
     dates, and removes it without a question, Undo where it happened. Every
     change goes through `client_vic_set`, filed from and to there. */
  function vicOf(id) { var A = window.ADspaceAdmin; return A && A.vic ? A.vic(id) : null; }
  function isVic(id) { return Boolean(vicOf(id)); }
  function vicTagOf(id, inRow) { var A = window.ADspaceAdmin; return A && A.vicTag ? A.vicTag(id, inRow) : ''; }
  function vicBadgeOf(id) { var A = window.ADspaceAdmin; return A && A.vicBadge ? A.vicBadge(id) : ''; }
  var VIC_SAID = { denied: 'You do not have permission to mark VIC clients. Please ask an admin.', 'not-found': 'Not saved. This client no longer exists.',
    'too-long': 'Keep the note to 300 characters.', 'bad-date': 'Choose a date today or earlier.' };
  function paintVic(c) {
    var on = isVic(c.id), may = mayPart('clients.vic', 'work');
    $('crmVicSet').hidden = on || !may;
    $('crmVicOff').hidden = !on || !may;
    if ($('crmVicTag')) $('crmVicTag').innerHTML = vicTagOf(c.id);
    var mark = $('crmClientMark');
    if (mark) mark.classList.toggle('is-vic', on);
  }
  function setVic(c, on, note, since, then) {
    db.rpc('client_vic_set', { p_client: c.id, p_on: on, p_note: note, p_since: since || null }).then(function (r) {
      if (r.error) { msg('crmWorkMsg', /client_vic_set/.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message, 'err'); return; }
      var d = r.data || {};
      if (d.error) { msg('crmWorkMsg', VIC_SAID[d.error] || 'Not saved. The database refused the request.', 'err'); return; }
      var A = window.ADspaceAdmin;
      (A && A.vicReload ? A.vicReload() : Promise.resolve()).then(function () {
        if (!state.client || state.client.id !== c.id) return;
        paintVic(c);
        railDates(c);
        if (!$('crmListView').hidden) paintList();
        if (then) then(d);
      });
    }).catch(function (e) { msg('crmWorkMsg', String((e && e.message) || e), 'err'); });
  }
  function askVic(c) {
    var day = today();
    window.ADspaceConfirm.ask({
      title: 'Mark as VIC', go: 'Mark as VIC',
      body: c.name + ' will carry the VIC tag across the console. Clients never see it.',
      fields: [{ name: 's', label: 'VIC since', type: 'date', value: day, max: day, required: true },
               { name: 'n', label: 'Note', placeholder: 'Optional', required: false }],
      check: function (v) { return !v.s ? 'VIC since is required.' : v.s > day ? 'Choose a date today or earlier.' : String(v.n || '').length > 300 ? 'Keep the note to 300 characters.' : ''; }
    }, function (v) {
      setVic(c, true, String(v.n || '').trim() || null, v.s, function () { msg('crmWorkMsg', 'Marked as VIC.', 'ok'); });
    });
  }
  function vicOff(c) {
    var was = vicOf(c.id);
    if (!was) return;
    setVic(c, false, null, null, function () {
      msg('crmWorkMsg', '', '');
      undoBar('VIC removed.', function () {
        setVic(c, true, was.note || null, ADspaceClock.day(was.since));
      });
    });
  }
  function wireVicSince(c) {
    var val = $('crmVicSinceVal'), pen = $('crmVicSinceEdit'), v = vicOf(c.id);
    if (!val || !pen || !v) return;
    pen.addEventListener('click', function () {
      ADspaceAsk.rename(val, pen, {
        type: 'date',
        value: ADspaceClock.day(v.since),
        label: 'VIC since',
        saveLabel: 'Save VIC since',
        save: function (day) {
          if (day > today()) { msg('crmSinceMsg', 'Choose a date today or earlier.', 'err'); railDates(c); return; }
          setVic(c, true, v.note || null, day, function () { msg('crmSinceMsg', 'Saved.', 'ok'); });
        }
      });
    });
  }
  /* TEST CLIENT (2026-12-06, QR): a client kept for trying the portal is
     marked from the ⋯ at Clients Manage, carries a grey Test client tag, and
     is left out of the Dashboard, Needs you today, Analytics and the
     reports' due lists. Every change goes through `client_test_set`, filed
     from and to there; the way back is Undo where it happened. */
  var TEST_SAID = { denied: 'You do not have permission to mark test clients. Please ask an admin.', 'not-found': 'Not saved. This client no longer exists.' };
  function paintTest(c) {
    var on = Boolean(c && c.is_test), may = mayPart('clients', 'manage');
    $('crmTestSet').hidden = on || !may;
    $('crmTestOff').hidden = !on || !may;
    if ($('crmTestTag')) $('crmTestTag').innerHTML = on ? '<span class="chip">Test client</span>' : '';
  }
  function setTest(c, on, undone) {
    db.rpc('client_test_set', { p_client: c.id, p_on: on }).then(function (r) {
      if (r.error) { msg('crmWorkMsg', /client_test_set/.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message, 'err'); return; }
      var d = r.data || {};
      if (d.error) { msg('crmWorkMsg', TEST_SAID[d.error] || 'Not saved. The database refused the request.', 'err'); return; }
      c.is_test = Boolean(d.is_test);
      state.clients.forEach(function (x) { if (x.id === c.id) x.is_test = c.is_test; });
      if (!state.client || state.client.id !== c.id) return;
      paintTest(c);
      msg('crmWorkMsg', '', '');
      if (!undone) undoBar(on ? 'Marked as a test client.' : 'No longer a test client.', function () { setTest(c, !on, true); });
    }).catch(function (e) { msg('crmWorkMsg', String((e && e.message) || e), 'err'); });
  }
  /* PAST CLIENTS LEAVE THE CLIENT PORTAL (2026-11-24; the review's finding
     3): a Past client's contacts are refused by the portal unless the team
     keeps its access on, from the ⋯ (Allow portal sign-in / Stop portal sign-in, at
     Clients: Contacts Work, the Past band at Work). Moved back to Active,
     the client is open again by itself; moved to Past again, an earlier keep
     no longer stands (`portal_kept_at` against `stage_since`, as
     `portal_client_open` reads it). Every change goes through
     `client_portal_access_set`, filed there. */
  function portalKept(c) {
    return Boolean(c && c.portal_kept_at) && (!c.stage_since || String(c.portal_kept_at) >= String(c.stage_since));
  }
  function paintPortalKept(c) {
    var on = $('crmPortalOn'), off = $('crmPortalOff');
    if (!on || !off) return;
    var may = Boolean(c) && c.stage === 'past' && mayPart('clients.contacts', 'work') && bandMay('past', 'work');
    var kept = may && portalKept(c);
    on.hidden = !may || kept;
    off.hidden = !kept;
    if (may) $('crmClientMenuWrap').hidden = false;
  }
  var KEPT_SAID = { denied: 'You do not have permission to change client portal access. Please ask an admin.',
    'not-found': 'Not saved. This client no longer exists.', 'not-past': 'This client is no longer Past. Refresh the page.' };
  function setPortalKept(c, on, then) {
    return db.rpc('client_portal_access_set', { p_client: c.id, p_on: on }).then(function (r) {
      if (r.error) return /client_portal_access_set/.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
      var d = r.data || {};
      if (d.error) return KEPT_SAID[d.error] || 'Not saved. The database refused the request.';
      c.portal_kept_at = d.on ? (d.at || new Date().toISOString()) : null;
      if (state.client && state.client.id === c.id) paintPortalKept(c);
      if (then) then(d);
      return '';
    }).catch(function () { return 'Not saved. Please try again.'; });
  }
  function askPortalKept(c) {
    window.ADspaceConfirm.ask({
      title: 'Allow portal sign-in', go: 'Allow portal sign-in', wait: true,
      body: 'The contacts of ' + c.name + ' with portal access will be able to sign in to the client portal while it is Past.'
    }, function () {
      return setPortalKept(c, true, function () { msg('crmWorkMsg', 'Portal sign-in allowed.', 'ok'); });
    });
  }
  function portalKeptOff(c) {
    setPortalKept(c, false, function () {
      msg('crmWorkMsg', '', '');
      undoBar('Portal sign-in stopped.', function () {
        setPortalKept(c, true).then(function (said) { if (said) msg('crmWorkMsg', said, 'err'); });
      });
    }).then(function (said) { if (said) msg('crmWorkMsg', said, 'err'); });
  }
  /* The platforms an account is on: Settings' one list (PLATFORMS,
     2026-12-08); Other reads Other account. */
  function restrictWord(k) {
    if (!k) return 'Account';
    return k === 'other' ? 'Other account' : window.ADspaceAPI.platformWord(k);
  }
  function restrictChoices(held) {
    return window.ADspaceAPI.platformList('social', held).map(function (p) { return [p.key, restrictWord(p.key)]; });
  }
  function paintRestrict(c) {
    var box = $('crmRestrict');
    if (!box) return;
    var on = Boolean(c && c.restricted_since);
    var canWork = bandMay((c && c.stage) || 'lead', 'work');
    box.hidden = !on;
    // A lead holds no account of ours to restrict (MENU-1).
    $('crmRestrictSet').hidden = on || !canWork || bandKey((c && c.stage) || 'lead') === 'clients.leads';
    if (!on) return;
    $('crmRestrictWord').textContent = restrictWord(c.restricted_platform) + ' restricted';
    $('crmRestrictText').textContent = ['Since ' + niceDate(c.restricted_since), c.restricted_note].filter(Boolean).join(' · ');
    $('crmRestrictClear').hidden = !canWork;
    lastRule();
  }
  function saveRestrict(c, patch, words, after) {
    var was = { p: c.restricted_platform, s: c.restricted_since, n: c.restricted_note };
    writeClient(c.id, patch).then(function (r) {
      if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
      Object.keys(patch).forEach(function (k) { c[k] = patch[k]; });
      log('client.edited', c, words(was));
      paintRestrict(c);
      if (after) after(was);
    }).catch(function (e) { msg('crmWorkMsg', String((e && e.message) || e), 'err'); });
  }
  function askRestrict(c) {
    var day = today();
    window.ADspaceConfirm.ask({
      title: 'Mark restricted', go: 'Save',
      fields: [{ name: 'p', label: 'Platform', choices: restrictChoices(), value: 'instagram', half: true },
               { name: 's', label: 'Since', type: 'date', value: day, max: day, required: true, half: true },
               { name: 'n', label: 'Note', placeholder: 'Optional', required: false }],
      check: function (v) { return !v.s ? 'The date is required.' : v.s > day ? 'Choose a date today or earlier.' : String(v.n || '').length > 500 ? 'Keep the note to 500 characters.' : ''; }
    }, function (v) {
      saveRestrict(c, { restricted_platform: v.p, restricted_since: v.s, restricted_note: String(v.n || '').trim() || null }, function () {
        return 'Account restricted: ' + restrictWord(v.p) + ' since ' + niceDate(v.s) + (String(v.n || '').trim() ? ' · ' + String(v.n).trim() : '');
      });
    });
  }
  if ($('crmRestrictClear')) $('crmRestrictClear').addEventListener('click', function () {
    var c = state.client;
    if (!c) return;
    saveRestrict(c, { restricted_platform: null, restricted_since: null, restricted_note: null }, function (was) {
      return 'Account restriction cleared: ' + restrictWord(was.p) + ' since ' + niceDate(was.s);
    }, function (was) {
      undoBar('Restriction cleared.', function () {
        saveRestrict(c, { restricted_platform: was.p, restricted_since: was.s, restricted_note: was.n }, function () {
          return 'Account restricted: ' + restrictWord(was.p) + ' since ' + niceDate(was.s);
        });
      }, $('crmRestrict'));
    });
  });
  /* The supplier this client also is (2026-10-18), a line under Details
     opening its record; read once a record is opened, at Suppliers View. */
  var sups = { id: null, rows: [] };
  function paintSuppliers(c, fresh) {
    var box = $('crmFacts');
    var draw = function () {
      if (sups.id !== c.id || !sups.rows.length || !box) return;
      var old = box.querySelector('.crm-sup');
      if (old) old.parentNode.removeChild(old);
      var row = document.createElement('div');
      row.className = 'crm-sup';
      row.innerHTML = '<dt>Supplier</dt><dd>' + sups.rows.map(function (x) {
        return '<button class="linkbtn" type="button" data-sup="' + esc(x.id) + '">' + esc(x.name ? x.code + ' · ' + x.name : x.code) + CHEV + '</button>';
      }).join(' ') + '</dd>';
      box.appendChild(row);
      Array.prototype.forEach.call(row.querySelectorAll('[data-sup]'), function (b) {
        b.addEventListener('click', function () {
          history.pushState(null, '', '?s=suppliers&supplier=' + encodeURIComponent(b.getAttribute('data-sup')));
          if (bridge.show) bridge.show('suppliers');
        });
      });
    };
    if (!mayPart('suppliers', 'view')) return;
    if (!fresh && sups.id === c.id) { draw(); return; }
    sups = { id: c.id, rows: [] };
    db.rpc('client_suppliers', { p_client: c.id }).then(function (r) {
      var d = r && r.data;
      if (sups.id !== c.id || !d || !d.ok) return;
      sups.rows = d.rows || [];
      draw();
    });
  }
  function paintRail(c) {
    railNext(c);
    railDone(c);
    railDates(c);
    railLog();
    wireGo($('crmNextBlock'));
    wireGo($('crmDoneBlock'));
    lastRule();
  }
  /* The rule under a block belongs to the last block actually drawn.
     `:last-child` counts a hidden sibling, and every block here leaves when
     the data behind it is not there. Recent activity arrives after the rest,
     so it sets the rule again when it does. */
  function lastRule() {
    var rail = document.querySelector('.rec-rail');
    if (!rail) return;
    var shown = Array.prototype.filter.call(rail.querySelectorAll('.railblock'),
      function (b) { return !b.hidden; });
    shown.forEach(function (b, i) { b.classList.toggle('is-last', i === shown.length - 1); });
  }

  /* The next action somebody actually wrote on a call, with the date they set,
     or failing that the step this record's own state implies. A written one
     wins, because a person decided it and a derivation did not. */
  function railNext(c) {
    var block = $('crmNextBlock'), box = $('crmNext');
    if (!block || !box) return;
    var open = (state.touches || []).filter(function (t) { return t.next_action && !t.done_at; })
      .sort(function (a, b) { return String(a.next_at || '9999') < String(b.next_at || '9999') ? -1 : 1; })[0];
    if (open) {
      var late = open.next_at && open.next_at < today();
      box.innerHTML = '<button class="railnext" type="button" data-go="calls">' + ico('calendar') +
        '<span class="railnext-text">' + esc(open.next_action) + '</span>' +
        (open.next_at ? '<span class="railnext-when' + (late ? ' is-late' : '') + '">' +
          esc((late ? 'Overdue · ' : 'Due ') + niceDate(open.next_at)) + '</span>' : '') +
        CHEV + '</button>';
      block.hidden = false;
      return;
    }
    var step = nextStep(c);
    if (!step) { block.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = '<button class="railnext" type="button" ' + (step.act ? 'data-act="' + esc(step.act) + '"' : 'data-go="' + esc(step.go) + '"') + '>' + ico(step.icon || 'dot') +
      '<span class="railnext-text">' + esc(step.text) + '</span>' + CHEV + '</button>';
    var b = box.querySelector('[data-act]');
    if (b) b.addEventListener('click', function () { nextAct(c, step.act, b); });
    block.hidden = false;
  }
  /* The step the stage asks for, opened by one press (2026-11-25, the
     user): the Brand part's sheet, Build quote, Billing's sheet, or the
     month in My Work. */
  function nextAct(c, act, btn) {
    if (act === 'month') {
      history.replaceState(null, '', '/admin/?s=work&view=months&wc=' + encodeURIComponent(c.slug || c.id));
      if (bridge.show) bridge.show('work');
      return;
    }
    showPane(act === 'brand' ? 'brand' : act === 'quote' ? 'services' : 'billing', true);
    pushUrl();
    if (act === 'brand') openBrandSheet('profile', btn);
    else if (act === 'billing') openBilling(btn);
    else if (act === 'quote') {
      var tries = 0, press = function () {
        var q = $('qtBuild');
        if (q && !q.closest('[hidden]')) { q.click(); return; }
        if (++tries < 20) setTimeout(press, 150);
      };
      press();
    }
  }

  /* The one thing this record needs next, read off the same gate, stage and
     lines every other part of the record reads. The line states what is true;
     the control opens the pane that changes it. */
  /* A brand is held once its profile holds a field (BRAND_KEYS, notes). */
  function brandHeld(c) { return BRAND_KEYS.some(function (k) { return c[k]; }) || Boolean(c.brand_notes); }
  function nextStep(c) {
    var stage = c.stage || 'lead';
    var missing = billingMissing(c);
    var confirmed = (state.services || []).filter(function (l) { return l.state === 'confirmed'; }).length;

    /* The sale in the order it is won (2026-11-25, the user): a brand, a
       quotation, then billing once it is signed; an Active client's month. */
    var quotes = state.quotes ? state.quotes.filter(function (q) { return !q.removed_at; }) : null;
    if (['active', 'paused', 'past'].indexOf(stage) < 0) {
      if (!brandHeld(c) && mayPart('clients.brand', 'work')) return { text: 'Add brand', act: 'brand', icon: 'tag' };
      if (quotes && !quotes.length && mayPart('clients.quotes', 'work')) return { text: 'Build quote', act: 'quote', icon: 'file' };
      if (quotes && quotes.some(function (q) { return q.signed_at; }) && missing.length && maySeeBilling()) {
        /* The sheet that writes is drawn at Work alone; at View the line
           goes to the pane (review J11). */
        if (mayPart('clients.billing', 'work')) return { text: 'Add billing details', act: 'billing', icon: 'file' };
        return { text: missing.length + (missing.length === 1 ? ' billing field is' : ' billing fields are') + ' missing.', go: 'billing', icon: 'file' };
      }
    }
    if (stage === 'active' && window.ADspaceEngage && bridge.may && bridge.may('ops', 'view')) {
      var mn = window.ADspaceEngage.monthNow(c.id);
      if (mn && mn.period) return { text: 'Open ' + window.ADspaceClock.month(mn.period + '-01'), act: 'month', icon: 'calendar' };
    }
    if (!state.contacts.length) return { text: 'No contacts.', go: 'contacts', icon: 'person' };
    if (stage === 'lead') return { text: 'No calls or visits.', go: 'calls', icon: 'phone' };
    if (!(state.services || []).length) return { text: 'No service lines.', go: 'services', icon: 'tag' };
    if (stage !== 'active' && stage !== 'paused' && stage !== 'past' && missing.length) {
      return { text: missing.length + (missing.length === 1 ? ' billing field is' : ' billing fields are') +
        ' required before Active.', go: 'billing', icon: 'file' };
    }
    if (stage === 'active' && !confirmed) return { text: 'This client is Active with no confirmed service line.', go: 'services', icon: 'tag' };
    return null;
  }

  /* How much of the record is filled in. A bar rather than a figure, because
     the question anybody actually asks is whether this is nearly done, and
     the line under it names what is still missing so the bar is never the
     only thing said. Counted over what the record genuinely tracks. */
  function railDone(c) {
    var block = $('crmDoneBlock'), box = $('crmDone');
    if (!block || !box) return;
    var parts = [
      ['Billing', BILLING_REQUIRED.length - billingMissing(c).length, BILLING_REQUIRED.length],
      ['Brand profile', BRAND_KEYS.filter(function (k) { return c[k]; }).length + (c.brand_notes ? 1 : 0), BRAND_KEYS.length + 1],
      ['Contacts', Math.min((state.contacts || []).length, 1), 1],
      ['Services', Math.min((state.services || []).length, 1), 1]
    ];
    var done = parts.reduce(function (t, p) { return t + p[1]; }, 0);
    var all = parts.reduce(function (t, p) { return t + p[2]; }, 0);
    var pct = all ? Math.round(done / all * 100) : 0;
    var short = parts.filter(function (p) { return p[1] < p[2]; });
    box.innerHTML =
      '<p class="railpct"><b>' + pct + '% complete</b><span>' + done + ' of ' + all + '</span></p>' +
      '<span class="railbar"><span class="railbar-fill' + (pct >= 100 ? ' is-done' : '') + '" style="width:' + pct + '%"></span></span>' +
      (short.length
        ? '<button class="railmiss" type="button" data-go="' +
            (short[0][0] === 'Billing' ? 'billing' : short[0][0] === 'Brand profile' ? 'brand' :
             short[0][0] === 'Contacts' ? 'contacts' : 'services') + '">' +
            '<span>' + esc('Still to fill in: ' + short.map(function (p) { return p[0].toLowerCase(); }).join(', ') + '.') + '</span>' +
            CHEV + '</button>'
        : '<p class="ovnone">Nothing outstanding.</p>');
    block.hidden = false;
  }

  /* Every date and every duration the record holds, in one block: the stage
     journey and its turnarounds above a rule, then the dates themselves. A
     dated row is left out when its date is not there, because a list of three
     dates where two say "Not set" is a list that has stopped being read. */
  function railDates(c) {
    var block = $('crmDatesBlock'), box = $('crmTimeline');
    if (!block || !box) return;
    var live = (state.touches || []).filter(function (t) { return !t.archived_at; });
    var last = live.map(function (t) { return t.happened_at; }).filter(Boolean).sort().pop();

    /* The stage it is in now is the one running, so its duration reads "so
       far" and carries the overdue mark where the stage has run past its
       limit — which is why Account status no longer states a clock of its
       own: the stage select in the head says where the record is, and this
       says for how long. */
    /* Every stage's date is filled in by the stage moves and stays the
       person's to correct (the user, 2026-09-25: a client keyed in today
       who has been a client since April read "Lead, today"). The pen sits
       beside the duration, and the duration is counted from the date as it
       now stands. */
    /* The dates are corrected at the record's own band at Work, as every
       write to it is (`client_scope_guard`); a View group reads them. */
    var pens = bandMay(c.stage || 'lead', 'work');
    /* A stage between the first and the one running now can be removed
       (the user, 2026-11-10: a client made Active for a few days to finish
       last month's reports, then Paused again, counted as a resume in the
       Dashboard and Analytics), at the band's Full Access: its row's ⋯
       holds Edit date and Remove in place of the pen. */
    var cuts = bandMay(c.stage || 'lead', 'manage');
    var stages = journeyOf(c), lastI = stages.length ? stages[stages.length - 1].i : -1;
    var trip = stages.map(function (s) {
      var cut = pens && cuts && s.i > 0 && s.i < lastI;
      var span = s.days === 0 ? (s.now ? 'Today' : 'Same day') : spanWord(s.days);
      var over = s.now && isStale(c);
      return '<div class="tl-row tl-stage' + (s.now ? ' is-now' : '') + '">' +
        '<span class="tl-lead"><span class="tl-what">' + esc(s.word) + '</span>' +
          '<span class="tl-when" data-stage-val="' + s.i + '">' + esc(niceDate(s.at)) + '</span>' +
          (s.reason && leaveWord(s.reason)
            ? (pens
              ? '<button class="tl-when tl-why tl-why-btn" type="button" data-why-pen="' + s.i + '" aria-label="Change the reason for ' + esc(s.word) + '">' + esc(leaveWord(s.reason)) + PEN + '</button>'
              : '<span class="tl-when tl-why">' + esc(leaveWord(s.reason)) + '</span>')
            : '') + '</span>' +
        '<span class="tl-end"><span class="tl-span' + (over ? ' is-late' : '') + '">' +
          esc(span + (s.now && s.days > 0 ? ' so far' : '') + (over ? ' · Overdue' : '')) + '</span>' +
          (cut ? '<span class="team-act tl-act"><button class="tl-pen kmenu-btn" type="button" data-stage-menu="' + s.i + '" aria-label="More actions for ' + esc(s.word) + '" aria-expanded="false">' + DOTS + '</button>' +
              '<div class="kmenu" hidden>' +
              '<button class="kmenu-item" type="button" role="menuitem" data-g="2" data-stage-edit="' + s.i + '">Edit date</button>' +
              '<button class="kmenu-item is-danger" type="button" role="menuitem" data-g="6" data-stage-cut="' + s.i + '">Remove</button></div></span>'
            : pens ? '<button class="tl-pen" type="button" data-stage-pen="' + s.i + '" aria-label="Edit the ' + esc(s.word) + ' date">' + PEN + '</button>' : '') +
        '</span></div>';
    }).join('');

    var vicNow = vicOf(c.id);
    var dates = [
      ['Client since', c.created_at, true],
      ['VIC since', vicNow && vicNow.since, 'vic'],
      ['Last contact', last, false]
    ].filter(function (r) { return r[1]; }).map(function (r) {
      /* The next follow up is Next action's own date, said there once. */
      /* Client since is the one date here a person may correct, so the value
         itself is what opens: a field growing out of the thing it changes,
         never a second field and a Save button below the list. */
      return '<div class="tl-row tl-date">' +
        '<span class="tl-lead"><span class="tl-what">' + esc(r[0]) + '</span>' +
          '<span class="tl-when"' +
            (r[2] === 'vic' ? ' id="crmVicSinceVal"' : r[2] ? ' id="crmSinceVal"' : '') + '>' +
            esc(niceDate(r[1])) + '</span></span>' +
        (r[2] === 'vic'
          ? (mayPart('clients.vic', 'work') ? '<button class="tl-pen" id="crmVicSinceEdit" type="button" aria-label="Edit VIC since">' + PEN + '</button>'
              : '<span class="tl-span"></span>')
          : r[2] && pens ? '<button class="tl-pen" id="crmSinceEdit" type="button" aria-label="Edit client since">' + PEN + '</button>'
              : '<span class="tl-span"></span>') +
        '</div>';
    }).join('');

    if (!trip && !dates) { block.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = trip + (trip && dates ? '<div class="tl-rule"></div>' : '') + dates;
    wireSince(c);
    wireVicSince(c);
    wireStages(c);
    wireWhy(c);
    block.hidden = false;
  }

  /* The day a stage began, as the log keeps it. A day typed is midnight UTC
     of that day, the same as Client since. */
  function logOf(c) {
    var log = (c.stage_log || []).slice();
    if (!log.length && c.stage_since) log = [{ stage: c.stage || 'lead', at: c.stage_since }];
    /* A move's reason and note ride with it through a date's correction. */
    return log.map(function (x) {
      var o = { stage: x.stage, at: x.at };
      if (x.reason) o.reason = x.reason;
      if (x.note) o.note = x.note;
      return o;
    });
  }
  function dayOf(at) { return at ? ADspaceClock.day(at) : ''; }

  /* One save for the dates the timeline holds: the stage log, the current
     stage's start (the last entry) and Client since, which is the first
     stage's start, so the two can never disagree. The order is checked
     before anything is sent: a stage cannot begin before the one before it
     or after the one after it, and no date is in the future. */
  /* The timeline is written whole from the copy on screen, so it is written
     only over the row as read (`clients_touch` stamps updated_at): a move
     made meanwhile is read again, never overwritten. A refusal at the row's
     own policy reads the same way, since nothing tells the two apart. */
  function timelineOf(c) {
    return JSON.stringify([c.stage, c.stage_since, c.stage_log || null, c.created_at, c.stage_reason || null, c.stage_note || null]);
  }
  function readAgain(c, retry) {
    db.from('clients').select(API.CLIENT_COLS).eq('id', c.id).maybeSingle().then(function (r) {
      return r.data ? API.withBilling(r.data).then(function () { return r; }) : r;
    }).then(function (r) {
      /* Only another column moved (a billing save, a rename): the timeline
         is as it was read, so the write goes again, once. */
      if (r.data && retry && timelineOf(r.data) === timelineOf(c)) {
        c.updated_at = r.data.updated_at; retry(); return;
      }
      if (r.data) {
        Object.assign(c, r.data);
        var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
        if (mine && mine !== c) Object.assign(mine, r.data);
        if (state.client && state.client.id === c.id) openClient(c);
      }
      msg('crmSinceMsg', 'Not saved. This record was changed by someone else. The latest version is now shown.', 'err');
    }).catch(function () { msg('crmSinceMsg', 'Not saved. Please try again.', 'err'); });
  }
  /* A sheet's save written only over the row as read (`clients_touch`
     stamps updated_at) found it moved: the client is read again whole and
     the record drawn from it, then `then` reopens the sheet on the latest
     version (audit 2026-11-15: a Billing or Edit save sent every field and
     put back a colleague's newer finance email or Reassign). */
  var STALE_LINE = window.ADspaceWords.line.stale;
  /* Every write to a client asks its new stamp back, and every copy the
     page holds takes it, so the next Edit is not refused as changed by
     someone else (review 2026-11-24: Mark restricted, a stage move, Take
     lead and Reassign left the old stamp behind). */
  function stampClient(id, r) {
    var u = r && !r.error && r.data && r.data[0] && r.data[0].updated_at;
    if (!u) return r;
    state.clients.forEach(function (x) { if (x.id === id) x.updated_at = u; });
    if (state.client && state.client.id === id) state.client.updated_at = u;
    if (state.editing && state.editing.id === id) state.editing.updated_at = u;
    return r;
  }
  function writeClient(id, patch, since) {
    var q = db.from('clients').update(patch).eq('id', id);
    if (since !== undefined) q = q.eq('updated_at', since);
    return q.select('id, updated_at').then(function (r) { return stampClient(id, r); });
  }
  function staleClient(id, then) {
    db.from('clients').select(API.CLIENT_COLS).eq('id', id).maybeSingle().then(function (r) {
      return r.data ? API.withBilling([r.data]).then(function () { return r; }) : r;
    }).then(function (r) {
      var mine = state.clients.filter(function (x) { return x.id === id; })[0];
      if (r.data) {
        if (mine) Object.assign(mine, r.data);
        if (state.client && state.client.id === id) {
          if (state.client !== mine) Object.assign(state.client, r.data);
          openClient(state.client);
        }
      }
      then(Boolean(r.data));
    }).catch(function () { then(false); });
  }
  /* Only the fields that moved from the row the sheet opened on are sent,
     so a save never writes back a value another colleague changed since
     (audit 2026-11-15). Empty and null read alike. */
  function onlyChanged(patch, was) {
    var out = {};
    Object.keys(patch).forEach(function (k) {
      if (String(patch[k] == null ? '' : patch[k]) !== String(was[k] == null ? '' : was[k])) out[k] = patch[k];
    });
    return out;
  }
  function saveDates(c, list, created, what, extra, then) {
    var days = list.map(function (x) { return dayOf(x.at); });
    for (var i = 1; i < days.length; i++) {
      if (days[i] < days[i - 1]) {
        return 'The ' + stageWord(list[i].stage)[1] + ' date cannot be before the ' + stageWord(list[i - 1].stage)[1] + ' date.';
      }
    }
    if (days.concat([dayOf(created)]).some(function (d) { return d > today(); })) return 'A date cannot be in the future.';
    var row = Object.assign({ stage_log: list, stage_since: list.length ? list[list.length - 1].at : c.stage_since, created_at: created }, extra || {});
    var send = function (again) {
    db.from('clients').update(row).eq('id', c.id).eq('updated_at', c.updated_at).select('id, updated_at').then(function (r) {
      if (r.error) { msg('crmSinceMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { readAgain(c, again ? null : function () { send(true); }); return; }
      c.updated_at = r.data[0].updated_at;
      c.stage_log = list; c.stage_since = row.stage_since; c.created_at = created;
      var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
      if (mine) { mine.stage_log = list; mine.stage_since = row.stage_since; mine.created_at = created; }
      if (extra) { Object.assign(c, extra); if (mine) Object.assign(mine, extra); }
      railDates(c);
      if (then) then(); else msg('crmSinceMsg', 'Saved.', 'ok');
      log('client.edited', c, what);
    });
    };
    send(false);
    return null;
  }
  /* The reason a client was paused or ended is corrected where it is read
     (the user, 2026-10-08: "the reason should be able to change after"): the
     move's own log entry, and while it is the stage the client is in, the
     client's reason and note too. No move, so the clock is not touched. */
  function wireWhy(c) {
    Array.prototype.forEach.call(document.querySelectorAll('#crmTimeline [data-why-pen]'), function (btn) {
      var i = Number(btn.getAttribute('data-why-pen'));
      btn.addEventListener('click', function () {
        var list = logOf(c), was = list[i];
        if (!was) return;
        var word = stageWord(was.stage)[1];
        window.ADspaceConfirm.ask({
          title: 'Reason for ' + word,
          go: 'Save',
          fields: [
            { name: 'reason', label: 'Reason', choices: leaveFor(was.stage, list.slice(0, i), was.reason), value: was.reason || '' },
            { name: 'note', label: 'Note', required: false, placeholder: 'Optional', value: was.note || '' }
          ]
        }, function (v) {
          var note = String(v.note || '').trim() || null;
          if (v.reason === was.reason && note === (was.note || null)) return;
          list[i] = Object.assign({}, was, { reason: v.reason });
          if (note) list[i].note = note; else delete list[i].note;
          var row = { stage_log: list };
          var current = i === list.length - 1 && was.stage === c.stage;
          if (current) { row.stage_reason = v.reason; row.stage_note = note; }
          var send = function (again) {
          db.from('clients').update(row).eq('id', c.id).eq('updated_at', c.updated_at).select('id, updated_at').then(function (r) {
            if (r.error) { msg('crmSinceMsg', r.error.message, 'err'); return; }
            if (!(r.data || []).length) { readAgain(c, again ? null : function () { send(true); }); return; }
            c.updated_at = r.data[0].updated_at;
            c.stage_log = list;
            if (current) { c.stage_reason = v.reason; c.stage_note = note; }
            var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
            if (mine) { mine.stage_log = list; if (current) { mine.stage_reason = v.reason; mine.stage_note = note; } }
            railDates(c);
            msg('crmSinceMsg', 'Saved.', 'ok');
            log('client.edited', c, window.ADspaceRecords.changes(
              { reason: leaveWord(was.reason), note: was.note || '' },
              { reason: leaveWord(v.reason), note: note || '' },
              [['reason', 'Reason for ' + word], ['note', word + ' note']]));
          }).catch(function () { msg('crmSinceMsg', 'Not saved. Please try again.', 'err'); });
          };
          send(false);
        });
      });
    });
  }
  /* A stage removed: the stages either side of it become one where they
     are the same (Paused, Active, Paused reads Paused from the first day),
     keeping the later one's reason, the latest said; the stage running now
     and the first are never removed. Undo where it happened puts the
     history back as it was. */
  function removeStage(c, i, menuBtn) {
    var list0 = logOf(c);
    if (!(i > 0 && i < list0.length - 1)) return;
    var g0 = list0[i], w0 = stageWord(g0.stage)[1];
    ADspaceConfirm.ask({
      title: 'Remove this stage?', go: 'Remove', tone: 'danger',
      body: w0 + ' from ' + niceDate(g0.at) + (g0.reason ? ' and its reason' : '') +
        ' will be removed from the Timeline. The Activity record keeps the change.'
    }, function () { cutStage(c, i, menuBtn); });
  }
  function cutStage(c, i, menuBtn) {
    var was = logOf(c), list = logOf(c);
    if (!(i > 0 && i < list.length - 1)) return;
    var gone = list[i], word = stageWord(gone.stage)[1];
    var said = gone.reason ? ' (' + ((window.ADspaceSales && ADspaceSales.reasonWord) ? ADspaceSales.reasonWord(gone.reason) : gone.reason) +
      (gone.note ? ': ' + gone.note : '') + ')' : '';
    list.splice(i, 1);
    var prev = list[i - 1], next = list[i];
    if (prev && next && prev.stage === next.stage) {
      var one = { stage: prev.stage, at: prev.at };
      var why = next.reason ? next : prev;
      if (why.reason) one.reason = why.reason;
      if (why.note) one.note = why.note;
      list.splice(i - 1, 2, one);
    }
    var tail = list[list.length - 1], extra = null;
    if (tail.stage === c.stage && (tail.reason || null) !== (c.stage_reason || null)) {
      extra = { stage_reason: tail.reason || null, stage_note: tail.note || null };
    }
    var host = $('crmTimeline');
    var bad = saveDates(c, list, c.created_at, 'Timeline: ' + word + ' from ' + niceDate(gone.at) + said + ' removed', extra, function () {
      if (!host) return;
      window.ADspaceAdmin.undoHere(word + ' from ' + niceDate(gone.at) + ' removed.', function () {
        var back = null;
        var last = was[was.length - 1];
        if (last.stage === c.stage && (last.reason || null) !== (c.stage_reason || null)) {
          back = { stage_reason: last.reason || null, stage_note: last.note || null };
        }
        var bad2 = saveDates(c, was, c.created_at, 'Timeline: ' + word + ' from ' + niceDate(gone.at) + ' restored', back);
        if (bad2) msg('crmSinceMsg', bad2, 'err');
      }, host);
    });
    if (bad) { msg('crmSinceMsg', bad, 'err'); railDates(c); }
    if (menuBtn) menuBtn.focus();
  }
  function editStage(c, i, pen, val) {
    var log = logOf(c);
    var word = stageWord(log[i].stage)[1];
    ADspaceAsk.rename(val, pen, {
      type: 'date',
      value: dayOf(log[i].at),
      label: word + ' date',
      saveLabel: 'Save the ' + word + ' date',
      save: function (day) {
        var at = day + 'T00:00:00.000Z';
        log[i].at = at;
        var created = i === 0 ? at : c.created_at;
        var bad = saveDates(c, log, created, word + ' from ' + niceDate(at));
        if (bad) { msg('crmSinceMsg', bad, 'err'); railDates(c); }
      }
    });
  }
  function wireStages(c) {
    Array.prototype.forEach.call(document.querySelectorAll('#crmTimeline [data-stage-menu]'), function (btn) {
      var i = Number(btn.getAttribute('data-stage-menu'));
      var menu = btn.parentNode.querySelector('.kmenu');
      var val = document.querySelector('#crmTimeline [data-stage-val="' + i + '"]');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        /* Editing its date, the ⋯ is the tick that saves it (js/ask.js). */
        if (btn.classList.contains('is-saving')) return;
        var open = menu.hidden;
        document.querySelectorAll('#crmTimeline .kmenu').forEach(function (x) { x.hidden = true; });
        menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(btn, menu);
      });
      menu.addEventListener('click', function (e) {
        var t = e.target.closest && e.target.closest('.kmenu-item');
        if (!t) return;
        e.stopPropagation();
        menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
        if (t.hasAttribute('data-stage-edit')) { if (val) editStage(c, i, btn, val); return; }
        if (t.hasAttribute('data-stage-cut')) removeStage(c, i, btn);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#crmTimeline [data-stage-pen]'), function (pen) {
      var i = Number(pen.getAttribute('data-stage-pen'));
      var val = document.querySelector('#crmTimeline [data-stage-val="' + i + '"]');
      if (!val) return;
      pen.addEventListener('click', function () {
        var log = logOf(c);
        var word = stageWord(log[i].stage)[1];
        ADspaceAsk.rename(val, pen, {
          type: 'date',
          value: dayOf(log[i].at),
          label: word + ' date',
          saveLabel: 'Save the ' + word + ' date',
          save: function (day) {
            var at = day + 'T00:00:00.000Z';
            log[i].at = at;
            /* The first stage began when the client did. */
            var created = i === 0 ? at : c.created_at;
            var bad = saveDates(c, log, created, word + ' from ' + niceDate(at));
            if (bad) { msg('crmSinceMsg', bad, 'err'); railDates(c); }
          }
        });
      });
    });
  }

  /* Imported records may predate this portal. Their real start date is an
     operational fact, so it can be corrected without falsifying the stage
     clock or inventing a second stored date. The value on the row becomes the
     field, and the pen beside it becomes the tick that saves it, which is the
     shape `js/ask.js` gives every value already on the screen. */
  function wireSince(c) {
    var val = $('crmSinceVal'), pen = $('crmSinceEdit');
    if (!val || !pen) return;
    pen.addEventListener('click', function () {
      ADspaceAsk.rename(val, pen, {
        type: 'date',
        value: c.created_at ? dayOf(c.created_at) : '',
        label: 'Client since',
        saveLabel: 'Save client since',
        /* Client since is the first stage's start, so moving it moves that
           stage with it and the durations are counted from the new day. */
        save: function (day) {
          var created = day + 'T00:00:00.000Z';
          var log = logOf(c);
          if (log.length) log[0].at = created;
          var bad = saveDates(c, log, created, 'Client since ' + niceDate(created));
          if (bad) { msg('crmSinceMsg', bad, 'err'); railDates(c); }
        }
      });
    });
  }

  /* The last few entries the portal wrote about this client. The whole record
     is one tab away; this is the excerpt, and it draws nothing at all until
     that read has landed. A history older than the window reads as the
     Activity pane does (`recentNone`), its View all kept: only a client
     with no history at all draws no block. */
  function railLog() {
    var block = $('crmRailLogBlock'), box = $('crmRailLog');
    if (!block || !box) return;
    var R = window.ADspaceRecords;
    if (!(state.log || []).length && !state.logDays) { block.hidden = true; box.innerHTML = ''; lastRule(); return; }
    if (!(state.log || []).length) box.innerHTML = ovNone(R.none(state.logDays));
    else R.paint(box, state.log.map(recordOf), { limit: 3 });
    block.hidden = false;
    lastRule();
  }

  /* A handle is what is stored; the address is each platform's own shape. A
     value already pasted as a full URL is left as it is. */
  var PROFILE_AT = {
    handle_ig:     'https://instagram.com/',
    handle_fb:     'https://facebook.com/',
    handle_tiktok: 'https://tiktok.com/@',
    handle_xhs:    'https://www.xiaohongshu.com/user/profile/'
  };
  function profileUrl(field, value) {
    var v = String(value || '').trim();
    if (/^https?:\/\//i.test(v)) return v;
    return (PROFILE_AT[field] || 'https://') + v.replace(/^@/, '');
  }

  function linkChip(href, label, external) {
    var url = /^https?:\/\/|^tel:|^mailto:/.test(href) ? href : 'https://' + href.replace(/^@/, '');
    return '<a class="plink" href="' + esc(url) + '"' +
      (external ? ' target="_blank" rel="noopener"' : '') + '>' + esc(label) + '</a>';
  }

  $('crmBack').addEventListener('click', function () {
    state.client = null;
    showList();          // the list and the next actions above it, together
  });
  /* The gate is a fixed block, so it is wired once; the rail's other controls
     are redrawn on every paint and wired by `wireGo` each time. */
  $('crmGate').addEventListener('click', function () {
    if (!this.getAttribute('data-go')) return;
    showPane('billing');
    pushUrl();
  });

  /* ---- Deleting a client ---------------------------------------------------
     Paused and Past are how a client leaves the working list, and that is the
     everyday act. This is the other one: a lead keyed in twice, or a record
     that should never have existed. It takes everything hanging off the
     client with it, so the sheet counts what will go from the record already
     loaded rather than describing it in the abstract, and the name is typed
     back because a client carries no reference to type. `can_remove` draws
     the menu item and `delete_client` checks the same permission again when
     the button is pressed. */
  var codeNeeded = null;                 // whether a delete code is set at all

  function delCount(n, one, many) {
    return n ? n + ' ' + (n === 1 ? one : (many || one + 's')) : '';
  }

  function openClientDelete() {
    var c = state.client;
    if (!c) return;
    var gone = [
      delCount((state.contacts || []).filter(function (x) { return !x.archived_at; }).length, 'contact'),
      delCount((state.services || []).length, 'service line'),
      delCount((state.documents || []).length, 'letter'),
      delCount((state.touches || []).length, 'call or visit', 'calls and visits')
    ];
    /* What Engagements read on opening, counted where it was (CLI-8). */
    var held = window.ADspaceEngage && window.ADspaceEngage.held ? window.ADspaceEngage.held(c.id) : {};
    gone = gone.concat([
      delCount(held.content, 'content month'),
      delCount(held.sets, 'content set'),
      delCount(held.scripts, 'video script'),
      delCount(held.camps, 'campaign'),
      delCount(held.reports != null ? held.reports : held.finished, 'report')
    ]).filter(Boolean);
    /* The one question every Delete asks (2026-10-10): what goes, the name
       typed back, and the delete code where one is set, the question kept
       open on a refusal. Whether a code is set is not a secret; it is asked
       once and remembered. */
    var ask = function () {
      var fields = [{ name: 'name', label: 'Type the client name to confirm', placeholder: c.name, match: String(c.name || '').trim(),
        need: 'Type the client name to confirm.', mismatch: 'The name does not match.' }];
      if (codeNeeded) fields.push({ name: 'code', label: 'Delete code', type: 'password', need: 'The delete code is required.' });
      window.ADspaceConfirm.ask({
        title: 'Delete',
        body: 'Deleting ' + c.name + ' deletes the client and everything filed under it' +
          (gone.length ? ': ' + gone.join(', ') + ', and everything in them' : '') +
          '. This cannot be undone.',
        go: 'Delete', tone: 'danger', fields: fields, wait: true
      }, function (v) {
        return db.rpc('delete_client', { p_client: c.id, p_code: codeNeeded ? v.code : null }).then(function (r) {
          if (r.error) return r.error.message;
          var out = r.data;
          if (out === 'wrong-code') return 'The delete code is incorrect.';
          if (out === 'locked') return 'Too many incorrect delete codes. Please try again later.';
          if (out === 'not-found') return 'This client no longer exists.';
          if (out === 'has-signed') return 'This client has a signed quotation, so it cannot be deleted. Set the client to Past instead.';
          if (out !== 'deleted') return String(out || 'Not deleted. Please try again.');
          /* `delete_client` files the deletion itself (audit R1). */
          state.client = null;
          showList();
          return '';
        });
      });
    };
    if (codeNeeded === null) {
      db.rpc('delete_code_set').then(function (r) { codeNeeded = !!(r && r.data); ask(); })
        .catch(function () { codeNeeded = false; ask(); });
    } else ask();
  }

  (function wireClientMenu() {
    var take = $('crmTake');
    if (take) take.addEventListener('click', function () { takeLead(state.client); });
    var btn = $('crmClientMenuBtn'), menu = $('crmClientMenu');
    if (btn && menu) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.hidden;
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) ADspaceMenu.place(btn, menu);
      });
      menu.addEventListener('click', function (e) {
        var it = e.target.closest && e.target.closest('[data-a]');
        if (!it) return;
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        var a = it.getAttribute('data-a');
        if (a === 'delclient') { openClientDelete(); return; }
        if (a === 'feedback') { askFeedback(state.client); return; }
        if (a === 'introduce') {
          window.ADspaceWhatsApp.compose({ purpose: 'representative', clientId: state.client.id, opener: btn,
            onSent: function (d, line) { msg('crmWorkMsg', line, 'ok'); } });
          return;
        }
        if (a === 'restrict') { askRestrict(state.client); return; }
        if (a === 'vic') { askVic(state.client); return; }
        if (a === 'vicoff') { vicOff(state.client); return; }
        if (a === 'testset') { setTest(state.client, true); return; }
        if (a === 'testoff') { setTest(state.client, false); return; }
        if (a === 'portalon') { askPortalKept(state.client); return; }
        if (a === 'portaloff') { portalKeptOff(state.client); return; }
        if (a === 'edit') {
          if (!state.clients.length) loadClients();
          openForm(state.client);
        }
      });
      document.addEventListener('click', function () {
        if (!menu.hidden) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
      });
      // onScroll takes the shut itself: a scroll that has really moved the
      // anchoring button is the one that closes an open menu.
      if (window.ADspaceMenu) ADspaceMenu.onScroll(function () {
        if (menu.hidden) return;
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      });
    }

  })();

  /* Take a lead nobody is in charge of: Person in charge becomes the person
     pressing, filed as any other edit of it. */
  /* Request feedback (CLIENT FEEDBACK, 2026-11-24): the form chosen, then
     emailed to the client's primary contact by supplier-mail; a request of
     the same form still open is closed by the new one. */
  var FB_SAID = { denied: 'You do not have permission to request feedback. Please ask an admin.',
    'send-off': 'Sending email is switched off for you. Please ask an admin.',
    'email-off': 'Send by email is switched off in Settings. Please ask an admin.',
    'not-active': 'Feedback can be requested from a client only. Set the lead to Active first.',
    'no-contact': 'The primary contact has no email address. Add one under Account first.',
    'not-found': 'This client no longer exists.', 'mail-not-set-up': ADspaceWords.line.mailOff,
    'not-sent': 'Not sent. Please try again.', 'not-confirmed': 'Sent, but delivery was not confirmed.',
    'needs-update': ADspaceWords.line.notYet, sending: ADspaceWords.line.mailSending,
    'no-primary': 'The client has no primary contact. Add one under Account first.',
    'not-copied': window.ADspaceWords.line.notCopied, 'copy-again': 'Not copied. Please try again.' };
  /* A request made within the repeat hours, either way it went, asked as
     a possible duplicate (ADspaceConfirm.dup). */
  function fbDup(rc, kind) {
    return { what: 'The ' + (FB_KIND[kind] || 'feedback request'), at: rc.at, by: rc.by, to: rc.to,
      did: rc.channel === 'whatsapp' ? 'was copied for WhatsApp' : rc.channel === 'both' ? 'was emailed and copied for WhatsApp' : 'was emailed' };
  }
  /* Sends the request; answers the refusal's words, or '' once sent or
     once a request sent within the repeat hours has asked first
     (RETENTION AND JOBS HELD, 2026-11-25: when, by whom and to whom, then
     Send again). */
  function sendFeedback(c, kind, again) {
    return db.functions.invoke('supplier-mail', { body: { feedback: true, client: c.id, kind: kind, again: again === true } }).then(function (r) {
      var d = r.data || {};
      if (r.error) return FB_SAID['not-sent'];
      if (d.error === 'recent' && !again) {
        var rc = d.recent || {};
        setTimeout(function () {
          window.ADspaceConfirm.dup(Object.assign(fbDup(rc, kind), { wait: true, gate: 'email' }),
            function () { return sendFeedback(c, kind, true); });
        }, 0);
        return '';
      }
      if (d.error) return FB_SAID[d.error] || FB_SAID['not-sent'];
      var who = d.to_name || d.to || 'the primary contact';
      msg('crmWorkMsg', d.queued ? '' : 'Sent to ' + who + '.', 'ok');
      if (d.queued) window.ADspaceAdmin.mailUndo(d.queued, who, $('crmWorkMsg'), function () { if (TABS[groupOf(pane)].indexOf('feedback') > -1) loadFeedback(); });
      if (TABS[groupOf(pane)].indexOf('feedback') > -1) loadFeedback();
      return '';
    }).catch(function () { return FB_SAID['not-sent']; });
  }
  /* Copy for WhatsApp (FEEDBACK COPIED FOR WHATSAPP, 2026-11-27): the
     request made as Send makes it, then its words and link copied for the
     client's group, pasted by hand; the copy is begun inside the press
     (`ADspaceCopy.later`). A copy that failed is asked again as Copy again,
     so the request just made is replaced, never left beside another. */
  var fbAgain = {};
  function copyFeedback(c, kind, again, btn) {
    var why = '';
    var note = { purpose: 'feedback', client: c.id };
    var words = db.rpc('feedback_wa_copy', { p_client: c.id, p_kind: kind, p_again: again === true }).then(function (r) {
      var d = r.data || {};
      if (r.error) { why = /function|schema cache/i.test(r.error.message || '') ? FB_SAID['needs-update'] : FB_SAID['not-copied']; return null; }
      if (d.error === 'recent' && !again) { why = 'recent'; fbAgain = d.recent || {}; return null; }
      if (d.error) { why = d.error === 'send-off' ? ADspaceWords.line.whatsappSendOff : (FB_SAID[d.error] || FB_SAID['not-copied']); return null; }
      note.feedback = d.id || null;
      return d.text || null;
    }).catch(function () { why = FB_SAID['not-copied']; return null; });
    return window.ADspaceAdmin.waCopy(btn, words, note).then(function (copied) {
      if (why === 'recent') {
        setTimeout(function () {
          window.ADspaceConfirm.dup(Object.assign(fbDup(fbAgain, kind), { go: 'Copy again', wait: true, gate: 'whatsapp' }),
            function (v, b) { return copyFeedback(c, kind, true, b); });
        }, 0);
        return '';
      }
      if (why) return why;
      if (TABS[groupOf(pane)].indexOf('feedback') > -1) loadFeedback();
      if (!copied) {
        setTimeout(function () {
          window.ADspaceConfirm.ask({ title: 'Request feedback', go: 'Copy again', wait: true, gate: 'whatsapp',
            body: FB_SAID['copy-again'] },
            function (v, b) { return copyFeedback(c, kind, true, b); });
        }, 0);
        return '';
      }
      msg('crmWorkMsg', 'Copied. Paste it into the client\'s WhatsApp group.', 'ok');
      return '';
    });
  }
  function askFeedback(c) {
    var primary = (state.contacts || []).filter(function (k) { return k.client_id === c.id && k.is_primary && !k.archived_at; })[0];
    var ways = fbWays(), byMail = ways.mail, byWa = ways.wa;
    var copy = { label: 'Copy for WhatsApp', gate: 'whatsapp',
      run: function (v, b) { return copyFeedback(c, (v && v.k) || 'quick', false, b); } };
    window.ADspaceConfirm.ask({
      title: 'Request feedback', go: byMail ? 'Send' : copy.label, wait: true, gate: byMail ? 'email' : 'whatsapp',
      body: byMail && primary && primary.email ? 'Email to ' + primary.name + ', ' + primary.email + '.' : '',
      alt: byMail && byWa ? copy : null,
      fields: [{ name: 'k', label: 'Form', seg: true, choices: [['quick', 'Service rating'], ['review', 'Performance review']], value: 'quick' }],
      mail: fbPreview(c, byMail, byWa)
    }, function (v, b) { return byMail ? sendFeedback(c, (v && v.k) || 'quick', false) : copy.run(v, b); });
  }
  /* What Request feedback sends, before Send or Copy (PREVIEW BEFORE SEND,
     2026-12-06): the email as supplier-mail will send it and the WhatsApp
     message as it will be copied, from the request's own words
     (`feedback_mail_words`); nothing is made or filed until the press. The
     form's link is drawn without its key, which the press makes. */
  function fbPreview(c, byMail, byWa) {
    return function (get, host) {
      var k = (get('k') && get('k').value) || 'quick';
      if (!host.firstChild) {
        host.innerHTML = (byMail ? '<p class="field-label">Email</p><div data-pv="mail"></div>' : '') +
          (byWa ? '<p class="field-label">WhatsApp message</p><div data-pv="wa"></div>' : '');
      }
      if (byMail) window.ADspaceMailView.render(host.querySelector('[data-pv="mail"]'), { fn: 'supplier-mail', body: { feedback: true, client: c.id, kind: k } },
        function (code) { return FB_SAID[code] || ''; });
      if (byWa) {
        var wa = host.querySelector('[data-pv="wa"]'), seq = wa.pvSeq = (wa.pvSeq || 0) + 1;
        db.rpc('feedback_mail_words', { p_client: c.id, p_kind: k, p_channel: 'whatsapp', p_contact: null, p_key: null }).then(function (r) {
          if (seq !== wa.pvSeq) return;
          var d = r.data || {};
          window.ADspaceMailView.words(wa, !r.error && !d.error ? d.text : null);
        }).catch(function () { if (seq === wa.pvSeq) window.ADspaceMailView.words(wa, null); });
      }
    };
  }

  /* The record's Feedback pane: every request, newest first, its answer
     read where it was given, and a low score's follow-up task. An account
     manager's own score is the database's to withhold. */
  var fbRows = null;
  var FB_KIND = { quick: 'Service rating', review: 'Performance review' };
  function fbState(r) {
    var s = r.response;
    if (s && s.band === 'low' && !s.task_done) return ['Follow-up open', 'is-danger'];
    if (s) return ['Answered', 'is-ok'];
    /* A send again that failed leaves a request emailed before as it was. */
    if (r.mail_status === 'failed' && !r.mailed_at) return ['Not sent', 'is-off'];
    if (r.closed_reason === 'withdrawn') return ['Withdrawn', 'is-off'];
    if (r.closed_reason === 'replaced') return ['Closed', 'is-off'];
    return [r.opened_at ? 'Opened' : r.channel === 'whatsapp' ? 'Copied' : 'Sent', 'is-warn'];
  }
  function fbScore(s) {
    if (!s) return '';
    return s.max === 10 && s.answers && s.answers[0] && s.answers[0].key === 'nps'
      ? (s.band === 'high' ? 'Promoter' : s.band === 'mid' ? 'Passive' : 'Detractor') + ' · ' + s.score
      : s.score + ' of ' + s.max;
  }
  /* Request feedback is the Feedback part's head act while that part is
     shown (the user approved the mockup, 2026-11-24), else the record's ⋯:
     offered once on a screen, as Log call is. */
  /* Drawn only where it can be made (2026-11-27): an email needs the
     primary contact's address, a copy for WhatsApp a primary contact; read
     once the client's contacts are in. */
  function fbWays() {
    var c = state.client;
    var p = c && state.contactsFor === c.id && (state.contacts || []).filter(function (k) {
      return k.client_id === c.id && k.is_primary && !k.archived_at;
    })[0];
    return { mail: !!p && !!String(p.email || '').trim() && (!bridge.may || bridge.may('send.email')),
      wa: !!p && (!bridge.may || bridge.may('send.whatsapp')) };
  }
  function paintFbAct() {
    var here = TABS[groupOf(pane)].indexOf('feedback') > -1, ways = fbWays(), may = state.fbMay && (ways.mail || ways.wa);
    if ($('crmFbAsk')) $('crmFbAsk').hidden = !may;
    if ($('crmFeedback')) $('crmFeedback').hidden = !may || here;
    /* Where only one way is open, the act opening the sheet is that way's
       send (`data-gate`); with both, each answer in the sheet carries its
       own, so one switched off leaves the other. */
    var byMail = ways.mail, byWa = ways.wa;
    var gate = byMail && byWa ? '' : byMail ? 'email' : 'whatsapp';
    ['crmFbAsk', 'crmFeedback'].forEach(function (id) {
      var b = $(id);
      if (!b) return;
      if (gate) b.setAttribute('data-gate', gate);
      else ['data-gate', 'data-gate-off', 'aria-disabled', 'aria-description'].forEach(function (x) { b.removeAttribute(x); });
    });
  }
  /* SHORT LINK CLICKS (2026-11-27): the client's links and its campaigns',
     each with its visits in the last 30 days (Malaysia's days, today
     included). Read on a visit to Services; the part is drawn only where
     there is one, so a client without links keeps its two parts. */
  function loadShortLinks() {
    var c = state.client;
    if (!c || !mayPart('links', 'view')) return;
    var forId = c.id;
    var from = window.ADspaceClock.addDays(window.ADspaceClock.today(), -29);
    db.from('links').select('slug, target_url, title, active, client_id, campaign_id, campaigns(title)').eq('client_id', c.id).order('slug').then(function (r) {
      if (!state.client || state.client.id !== forId) return;
      if (r.error) throw r.error;
      var rows = r.data || [];
      if (!rows.length) return [rows, []];
      return db.from('link_clicks').select('slug, n').in('slug', rows.map(function (l) { return l.slug; })).gte('day', from)
        .then(function (k) { if (k.error) throw k.error; return [rows, k.data || []]; });
    }).then(function (both) {
      if (!both || !state.client || state.client.id !== forId) return;
      var sums = {};
      both[1].forEach(function (k) { sums[k.slug] = (sums[k.slug] || 0) + Number(k.n || 0); });
      var had = !!(state.links && state.links.length);
      state.links = both[0].map(function (l) { return Object.assign({ clicks: sums[l.slug] || 0 }, l); });
      if (had !== !!state.links.length) showPane(pane, false);
      paintShortLinks();
    }).catch(function (e) {
      if (!state.client || state.client.id !== forId) return;
      state.links = state.links && state.links.length ? state.links : [{ failed: true }];
      showPane(pane, false);
      var box = $('crmShortLinks');
      if (box) ADspaceState.failLine(box, 'Short links', e && e.message, loadShortLinks);
    });
  }
  function paintShortLinks() {
    var box = $('crmShortLinks'), rows = (state.links || []).filter(function (l) { return !l.failed; });
    var n = $('crmLinkN');
    if (n) { n.textContent = rows.length; n.hidden = !rows.length; }
    if (!box || !rows.length) return;
    var host = AGENCY.link_domain;
    box.innerHTML = '<div class="crm-table lkc-table"><div class="lkc-row crm-head prow"><span class="pr-main">Short link</span>' +
      '<span class="pr-end">Visits in 30 days</span><span></span></div>' + rows.map(function (l, i) {
        return '<div class="lkc-row prow' + (l.active === false ? ' is-off' : '') + '" data-i="' + i + '">' +
          '<span class="pr-main"><b>' + esc(host + '/' + l.slug) + (l.active === false ? ' <span class="tone is-off">Paused</span>' : '') + '</b>' +
            '<small>' + esc([l.title || l.target_url || '', l.campaigns && l.campaigns.title].filter(Boolean).join(' \u00b7 ')) + '</small></span>' +
          '<span class="pr-end">' + esc(String(l.clicks)) + '</span></div>';
      }).join('') + '</div>';
    /* Each row's ⋯ is the Short Links section's own (EVERY RECORD HAS ITS
       MENU), answering here. */
    Array.prototype.forEach.call(box.querySelectorAll('.lkc-row[data-i]'), function (rw) {
      window.ADspaceAdmin.linkMenu(rw, rows[Number(rw.getAttribute('data-i'))], { msg: 'crmLinkMsg', done: loadShortLinks });
    });
  }

  function loadFeedback() {
    var c = state.client, box = $('crmFbBox');
    if (!c || !box) return;
    var forId = c.id;
    if (window.ADspaceState) ADspaceState.skeleton(box, 3);
    db.rpc('feedback_client', { p_client: c.id }).then(function (r) {
      if (!state.client || state.client.id !== forId) return;
      if (r.error || (r.data || {}).error) throw r.error || new Error((r.data || {}).error);
      fbRows = r.data.requests || [];
      paintFeedback();
    }).catch(function (e) {
      if (state.client && state.client.id === forId) ADspaceState.failLine(box, 'Feedback', e && e.message, loadFeedback);
    });
  }
  function paintFeedback() {
    var box = $('crmFbBox'), rows = fbRows || [];
    var n = $('crmFbN');
    if (n) { n.textContent = rows.length; n.hidden = !rows.length; }
    if (!rows.length) { ADspaceState.emptyLine(box, window.ADspaceWords.line.noFeedback); return; }
    box.innerHTML = '<div class="crm-table fbc-table"><div class="fbc-row crm-head prow"><span class="pr-main">Request</span><span>Sent</span><span>Answered</span>' +
      '<span class="pr-state">State</span><span class="pr-end">Score</span></div>' + rows.map(function (q) {
        var st = fbState(q), s = q.response;
        return '<details class="fbc-item" data-id="' + esc(q.id) + '"><summary class="fbc-row prow">' +
          '<span class="pr-main"><b>' + esc(FB_KIND[q.kind] || '') + '</b><small>' + esc((s && s.request_ref ? s.request_ref + ' · ' : '') + (q.channel === 'whatsapp'
            ? 'Copied for WhatsApp ' + niceDate(q.created_at) : (q.channel === 'both' ? 'Emailed and copied for WhatsApp ' : 'Sent ') + niceDate(q.created_at) + (q.to_name ? ' to ' + q.to_name : ''))) + '</small></span>' +
          '<span>' + esc(niceDate(q.created_at)) + '</span><span>' + (s ? esc(niceDate(s.submitted_at)) : '<span class="mute">\u2014</span>') + '</span>' +
          '<span class="pr-state"><span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span></span>' +
          '<span class="pr-end fbc-score' + (s && s.band === 'low' ? ' is-late' : '') + '">' + (s ? esc(fbScore(s)) : '<span class="mute">\u2014</span>') + '</span>' +
          '</summary>' + (s ? fbAnswers(q, s) : q.key ? fbOpen(q) : '') + '</details>';
      }).join('') + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-fb="task"]'), function (b) {
      b.addEventListener('click', function () { followUp(b.getAttribute('data-r'), b); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-fbl]'), function (b) {
      b.addEventListener('click', function (e) { e.preventDefault(); fbLinkAct(b.getAttribute('data-fbl'), b.closest('[data-id]').getAttribute('data-id'), b); });
    });
  }
  /* An open request keeps its link on the record until answered or closed
     (LINKS STAY ON THE RECORD, QR 2026-12-08). Withdraw is a button: a ⋯
     never holds one item. */
  function fbUrl(key) { return location.origin + '/feedback/?k=' + encodeURIComponent(key); }
  function fbOpen(q) {
    var url = fbUrl(q.key);
    return '<div class="fbc-read fbc-open"><div class="linkbox">' +
      '<input class="input readfield" readonly aria-label="Feedback link" value="' + esc(url) + '">' +
      '<button class="btn btn-icon" type="button" data-fbl="copy">' + window.ADspaceIcons.glyph('copy') + '<span>Copy link</span></button>' +
      '<button class="btn btn-icon" type="button" data-fbl="copymsg">' + window.ADspaceIcons.glyph('copy') + '<span>Copy message</span></button>' +
      '<button class="btn btn-icon" type="button" data-fbl="mail" data-gate="email">' + (q.mailed_at ? 'Send again' : 'Send email') + '</button>' +
      '<button class="btn" type="button" data-fbl="withdraw">Withdraw</button></div></div>';
  }
  function fbLinkAct(a, id, b) {
    var q = (fbRows || []).filter(function (x) { return x.id === id; })[0], c = state.client;
    if (!q || !q.key || !c) return;
    if (a === 'copy') { window.ADspaceCopy.to(b, fbUrl(q.key)); return; }
    if (a === 'copymsg') {
      var words = db.rpc('feedback_mail_words', { p_client: c.id, p_kind: q.kind, p_channel: 'whatsapp', p_contact: q.contact_id || null, p_key: q.key })
        .then(function (r) { var d = r.data || {}; if (r.error || d.error) throw new Error(d.error || 'no-words'); return d.text; });
      window.ADspaceAdmin.waCopyAsk({ words: words, note: { purpose: 'feedback', client: c.id } });
      return;
    }
    if (a === 'mail') {
      window.ADspaceConfirm.ask({ title: q.mailed_at ? 'Send again?' : 'Send email?', go: 'Send', wait: true, gate: 'email',
        body: 'This link will be emailed to ' + (q.to_name || 'the primary contact') + '.' }, function () {
        return db.functions.invoke('supplier-mail', { body: { feedback: true, request: q.id } }).then(function (r) {
          var d = r.data || {};
          if (r.error) return FB_SAID['not-sent'];
          if (d.error) return FB_SAID[d.error] || (d.error === 'closed' ? 'This request is closed. Refresh the page.' : d.error === 'needs-update' ? ADspaceWords.line.notYet : FB_SAID['not-sent']);
          var who = d.to_name || d.to || 'the primary contact';
          msg('crmFbMsg', d.queued ? '' : 'Sent to ' + who + '.', 'ok');
          if (d.queued) window.ADspaceAdmin.mailUndo(d.queued, who, $('crmFbMsg'), function () { loadFeedback(); });
          loadFeedback();
          return '';
        }).catch(function () { return FB_SAID['not-sent']; });
      });
      return;
    }
    if (a === 'withdraw') {
      window.ADspaceConfirm.ask({ title: 'Withdraw request?', go: 'Withdraw', tone: 'warn', wait: true,
        body: 'The link will stop accepting answers.' }, function () {
        return db.rpc('feedback_withdraw', { p_id: q.id }).then(function (r) {
          var d = r.data || {};
          if (r.error) return /function|schema cache/i.test(r.error.message) ? ADspaceWords.line.notYet : 'Not saved. Please try again.';
          if (d.error) return d.error === 'closed' ? 'This request is closed. Refresh the page.' : d.error === 'denied' ? FB_SAID.denied : 'Not saved. Please try again.';
          loadFeedback();
          msg('crmFbMsg', 'Request withdrawn.', 'ok');
          return '';
        }).catch(function () { return 'Not saved. Please try again.'; });
      });
    }
  }
  function fbAnswers(q, s) {
    var body = (s.answers || []).map(function (a) {
      var head = '<p class="fbread-q">' + esc(a.en) + '</p>';
      if (a.type === 'scale') return '<div>' + head + '<p class="fbread-a"><b>' + esc(a.value) + '</b><span>of ' + esc(a.max) + '</span></p></div>';
      return '<div>' + head + '<p class="fbread-t">' + esc(a.value) + '</p></div>';
    }).join('');
    var by = [s.by ? 'Submitted by ' + s.by + ' (signed in)' : q.channel === 'whatsapp' ? 'Submitted through the link shared on WhatsApp' : q.channel === 'both' ? 'Submitted through the link emailed and shared on WhatsApp' : 'Submitted through the emailed link', q.manager ? 'Person in charge when sent: ' + q.manager : ''].filter(Boolean).join(' · ');
    var act = s.band === 'low' && !s.task_id && mayPart('ops', 'work')
      ? '<div class="fbc-acts"><button class="btn btn-sm btn-primary" type="button" data-fb="task" data-r="' + esc(s.id) + '">Create follow-up task</button></div>' : '';
    return '<div class="fbread fbc-read">' + body + '<p class="fbc-by">' + esc(by) + '</p>' + act + '</div>';
  }
  function followUp(respId, btn) {
    var c = state.client, me = bridge.me && bridge.me();
    if (!c || !me) return;
    btn.disabled = true;
    var tom = ADspaceClock.addDays ? ADspaceClock.addDays(today(), 1) : today();
    var payload = { title: 'Follow up on a low feedback score · ' + c.name, workflow_key: 'task', scope: 'client', client_id: c.id,
      task_type: 'adhoc', owner_id: me.id, final_due_at: tom + 'T00:00:00Z', priority_level: 2, checklist: [] };
    db.rpc('ops_create_task', { p_payload: payload, p_idem: 'fb-' + respId }).then(function (r) {
      var t = r.data || {};
      if (r.error || t.error || !t.id) throw new Error((t && t.error) || 'not-made');
      return db.rpc('feedback_followup', { p_response: respId, p_task: t.id });
    }).then(function (r) {
      if (r.error || (r.data || {}).error) throw new Error('not-linked');
      msg('crmFbMsg', 'Task created.', 'ok');
      loadFeedback();
    }).catch(function () {
      btn.disabled = false;
      msg('crmFbMsg', 'The task could not be created. Please try again.', 'err');
    });
  }
  function takeLead(c) {
    var me = bridge.me && bridge.me();
    if (!c || !me || !me.name) return;
    /* Taking a lead is selling it (the user, 2026-11-06: "Take lead … its
       equivalent to sales by"): Sales by is theirs, Person in charge left
       for whoever runs the account. */
    writeClient(c.id, { sales_by: me.id }).then(function (r) {
      if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
      if (!r.data || !r.data.length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
      c.sales_by = me.id;
      var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
      if (mine) mine.sales_by = me.id;
      log('client.edited', c, 'Sales by: not set → ' + me.name);
      msg('crmWorkMsg', 'Taken.', 'ok');
      openClient(c);
    }).catch(function () { msg('crmWorkMsg', 'Not saved. Please try again.', 'err'); });
  }

  /* The one rule with teeth: nobody becomes active until they can be
     invoiced. The select goes back and the record opens on what is missing. */
  $('crmClientStage').addEventListener('change', function () {
    var c = state.client, to = this.value, was = c.stage || 'lead';
    if (to === was) return;
    if (to === 'active') {
      var missing = billingMissing(c);
      if (missing.length) {
        this.value = was;
        /* Active was asked for: the Billing sheet's Save carries on into
           the move once nothing is missing (2026-10-20, CLI-6). */
        gateBilling(missing, 'Active', this, function () { state.toActive = c.id; });
        return;
      }
    }
    /* Paused and Past say why, and say what work is still open for the
       client: it shows as urgent delivery in My Work from the move on. The
       select holds the stage it had until the answer comes. */
    if (to === 'paused' || to === 'past') {
      this.value = was;
      askLeave(c, to, function (why) {
        /* A later day sets the move ahead; today moves it now. */
        if (why.on && why.on > todayDay()) return setAhead(c, to, why);
        moveStage(c, to, why);
      });
      return;
    }
    /* A Client ID is given when a client turns Active (the user,
       2026-10-18: a lead may come to no deal): the move asks for it, the
       next number offered, and both go in one write. */
    if (to === 'active' && !String(c.client_code || '').trim()) {
      this.value = was;
      askCode(c, function (code) { return moveStage(c, to, null, { client_code: code, inSheet: true }); });
      return;
    }
    moveStage(c, to, null);
  });
  /* The next Client ID, counted by the database across every client. */
  function nextClientCode(then) {
    db.rpc('client_code_next').then(function (r) {
      then(r && !r.error && typeof r.data === 'string' ? r.data : '');
    }).catch(function () { then(''); });
  }
  function askCode(c, then) {
    nextClientCode(function (next) {
      window.ADspaceConfirm.ask({
        title: 'Move to Active?',
        body: 'An Active client must have a Client ID.',
        go: 'Move', wait: true,
        fields: [{ name: 'code', label: 'Client ID', value: next, required: true }],
        check: function (v) {
          var code = codeOf(v.code);
          if (!CODE_OK.test(code)) return 'A Client ID is 2 to 12 letters or digits, with no spaces or slashes.';
          var taken = (state.clients || []).filter(function (x) { return x.id !== c.id && x.client_code === code; })[0];
          return taken ? 'That Client ID is already used by another client.' : '';
        }
      }, function (v) { return then(codeOf(v.code)); });
    });
  }
  function todayDay() { return ADspaceClock.today(); }
  /* `edit`: the stage set ahead, its day, reason and note filled in, Save
     keeping the question open until the database answers. Otherwise the
     move, from today unless a later day is chosen (CLIENT STAGE AHEAD). */
  function askLeave(c, to, then, edit) {
    var word = stageWord(to)[1];
    var day = todayDay();
    var ask = function (n) {
      window.ADspaceConfirm.ask({
        title: edit ? 'Edit' : 'Move to ' + word + '?',
        body: n ? n + (n === 1 ? ' task is' : ' tasks are') + ' still open. ' + (n === 1 ? 'It will show' : 'They will show') + ' as urgent delivery in My Work from the effective date.' : '',
        go: edit ? 'Save' : 'Move', wait: true,
        fields: [
          { name: 'reason', label: 'Reason', choices: [['', 'Choose']].concat(leaveFor(to, logOf(c).concat([{ stage: c.stage }]), edit ? c.stage_next_reason : null)),
            value: edit ? c.stage_next_reason : null, need: 'Choose a reason.' },
          { name: 'note', label: 'Note', required: false, placeholder: 'Optional', value: edit ? c.stage_next_note || '' : null },
          { name: 'on', label: 'Effective date', type: 'date', required: true,
            value: edit ? String(c.stage_next_on).slice(0, 10) : day, min: day, need: 'Choose the effective date.' }
        ],
        check: function (v) {
          if (v.on && v.on < day) return 'Choose today or a later date.';
          if (edit && v.on === day) return 'Choose a later date, or Withdraw and change the stage now.';
          return '';
        }
      }, function (v) { return then({ reason: v.reason, note: v.note || null, on: v.on || day }) || ''; });
    };
    /* My Work switched off: no tasks are asked of it (MODULES AND PLAN LIMITS). */
    if (bridge.moduleOn && !bridge.moduleOn('ops')) { ask(0); return; }
    db.rpc('client_open_tasks', { p_client: c.id }).then(function (r) {
      ask(r && !r.error && typeof r.data === 'number' ? r.data : 0);
    }).catch(function () { ask(0); });
  }
  /* Set ahead, or changed (CLIENT STAGE AHEAD): one change a client, its
     day after today in Malaysia; filed under the stage. Answers words for
     the question still open on a refusal, '' once saved. */
  var AHEAD_SAID = {
    'stage-next-day': 'Choose a date after today.',
    'stage-next-reason': 'Completed applies only to a client that has been Active. Choose another reason.'
  };
  function aheadLine(c) {
    return aheadWord(c) + (c.stage_next_reason ? ' · ' + leaveWord(c.stage_next_reason) + (c.stage_next_note ? ': ' + c.stage_next_note : '') : '');
  }
  function setAhead(c, to, why, edit) {
    var was = c.stage_next ? aheadLine(c) : '';
    var row = { stage_next: to, stage_next_on: why.on, stage_next_reason: why.reason,
                stage_next_note: why.note && String(why.note).trim() ? String(why.note).trim() : null };
    return db.from('clients').update(row).eq('id', c.id).select('id').then(function (r) {
      if (r.error) {
        var em = r.error.message || '';
        if (em.indexOf('stage-next-same') > -1) return 'The client is already ' + stageWord(to)[1] + '. Choose another stage.';
        var k = Object.keys(AHEAD_SAID).filter(function (x) { return em.indexOf(x) > -1; })[0];
        return k ? AHEAD_SAID[k] : saveWord(em);
      }
      if (!(r.data || []).length) return 'Not saved. The database refused the request.';
      Object.keys(row).forEach(function (k2) { c[k2] = row[k2]; });
      var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
      if (mine && mine !== c) Object.keys(row).forEach(function (k2) { mine[k2] = row[k2]; });
      log('client.stage', c, 'Scheduled: ' + (was && was !== aheadLine(c) ? was + ' → ' : '') + aheadLine(c));
      msg('crmWorkMsg', 'Saved.', 'ok');
      openClient(c);
      return '';
    }).catch(function () { return 'Not saved. Please try again.'; });
  }
  function withdrawAhead(c) {
    var keep = {};
    AHEAD_COLS.forEach(function (k) { keep[k] = c[k]; });
    var said = aheadLine(c);
    db.from('clients').update({ stage_next: null, stage_next_on: null, stage_next_reason: null, stage_next_note: null })
      .eq('id', c.id).select('id').then(function (r) {
        if (r.error) { msg('crmWorkMsg', saveWord(r.error.message || ''), 'err'); return; }
        if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
        var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
        AHEAD_COLS.forEach(function (k) { c[k] = null; if (mine) mine[k] = null; });
        log('client.stage', c, 'Scheduled change withdrawn: ' + said);
        openClient(c);
        var host = $('crmWorkMsg');
        /* Undo where it happened, while the day is still ahead. */
        if (host && String(keep.stage_next_on).slice(0, 10) > todayDay()) window.ADspaceAdmin.undoHere('Scheduled change withdrawn.', function () {
          var bad = setAhead(c, keep.stage_next, { on: String(keep.stage_next_on).slice(0, 10), reason: keep.stage_next_reason, note: keep.stage_next_note });
          if (bad && bad.then) bad.then(function (w) { if (w) msg('crmWorkMsg', w, 'err'); });
        }, host);
      }).catch(function () { msg('crmWorkMsg', 'Not saved. Please try again.', 'err'); });
  }
  function moveStage(c, to, why, also) {
    var row = { stage: to };
    if (why) { row.stage_reason = why.reason; row.stage_note = why.note; }
    if (also && also.client_code) row.client_code = also.client_code;
    /* `also.inSheet`: the question that asked the Client ID is still open,
       so a refusal is said there, with what was typed kept, and nothing else
       moves (a Client ID another client holds, which this colleague's own
       list may not show). */
    var inSheet = also && also.inSheet;
    return writeClient(c.id, row).then(function (r) {
      if (r.error) {
        var em = r.error.message || '';
        var said = /stage-reason/.test(em) ? 'Choose a reason to move to ' + stageWord(to)[1] + '.'
          : /active-needs-code/.test(em) ? 'An Active client needs a Client ID.' : saveWord(em);
        if (inSheet) return said;
        msg('crmWorkMsg', said, 'err');
        openClient(c); return '';
      }
      if (!(r.data || []).length) {
        if (inSheet) return 'Not saved. The database refused the request.';
        msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); openClient(c); return '';
      }
      // Read before the local copy moves on: this is how long the stage being
      // left actually ran, which is the fact worth keeping.
      /* A move on the day the stage began reads "the same day", never "after
         the same day" (2026-10-15, audit CLI-8). */
      var spent = daysSince(c.stage_since) === 0 ? 'the same day' : 'after ' + (ageWord(c) || 'no time');
      c.stage = to;
      var mine = state.clients.filter(function (x) { return x.id === c.id; })[0];
      if (mine) mine.stage = to;
      if (row.client_code) {
        c.client_code = row.client_code;
        if (mine) mine.client_code = row.client_code;
        log('client.edited', c, 'Client ID: not set → ' + row.client_code);
      }
      log('client.stage', c, stageWord(to)[1] + ' ' + spent +
        (why ? ' · ' + leaveWord(why.reason) + (why.note ? ': ' + why.note : '') : ''));
      // The clock and the history are stamped by the trigger, so the row has
      // to come back from the database rather than be guessed at here.
      /* Active asks whether the main contact gets the client portal, the
         invitation ticked (2026-10-26): nothing else leads a new client
         there. Asked, never switched on by itself. */
      var invitee = to === 'active' ? mainContact() : null;
      refreshClient(c, function () {
        openClient(c);
        if (also && also.after) requestAnimationFrame(also.after);
        if (invitee && invitee.email && !invitee.portal_access && mayPart('clients.contacts', 'work')) askPortal(invitee, true);
      });
      return '';
    }).catch(function () {
      if (inSheet) return 'Not saved. Please try again.';
      msg('crmWorkMsg', 'Not saved. Please try again.', 'err'); openClient(c); return '';
    });
  }

  // ---- Billing and notes --------------------------------------------------
  /* The gate, stated once, with what is missing; the fold's ring; the
     billing contact picked from the client's contacts. Painted again when
     the contacts arrive, since the contact is one of them. */
  function paintBilling(c) {
    var missing = billingMissing(c);
    var keepPick = state.billPick0 ? $('crmBillContact').value : null;
    /* Below Work on the Billing part the fields are read and not typed in;
       the database refuses the save anyway (`clients_billing_guard`). */
    var ro = !mayPart('clients.billing', 'work');
    BILLING.forEach(function (f) { if ($(f[0])) $(f[0]).disabled = ro; });
    $('crmSstApplies').disabled = ro;
    /* Drawn only while something is missing on a record that is not yet
       Active: a gate with nothing behind it is not a gate. It opens Billing
       where the person can see that pane, and is plain text where they cannot. */
    var gate = $('crmGate');
    gate.hidden = !missing.length || c.stage === 'active' || c.stage === 'past';
    if (maySeeBilling()) gate.setAttribute('data-go', 'billing'); else gate.removeAttribute('data-go');
    $('crmGateText').textContent = 'Required before Active: ' + missing.join(', ') + '.';
    $('crmBillSummary').innerHTML = ring(BILLING_REQUIRED.length - missing.length, BILLING_REQUIRED.length);
    paintBillRead(c);
    var main = mainContact(), pick = billContact(c);
    $('crmBillContact').innerHTML = '<option value="">' + (main ? 'Primary contact · ' + esc(ADspaceWords.person(main.salutation, main.name)) : 'None') + '</option>' +
      (state.contacts || []).filter(function (ct) { return !ct.archived_at && !(main && ct.id === main.id); }).map(function (ct) {
        return '<option value="' + esc(ct.id) + '"' + (pick && pick.id === ct.id && !(main && pick.id === main.id) ? ' selected' : '') + '>' +
          esc(ADspaceWords.person(ct.salutation, ct.name)) + '</option>';
      }).join('');
    var live = (state.contacts || []).some(function (ct) { return !ct.archived_at; });
    $('crmBillAddContact').hidden = live || !mayPart('clients.contacts', 'work');
    if (state.billPick0) paintBillPick(keepPick);
  }
  /* A brand's own billing contact (2026-10-31; the user: "Could be shared
     or different contact for different brand"): where the company on the
     sheet bills other brands too, the tick says whether the contact chosen
     is the company's shared one, which every brand without its own
     follows, or this brand's own. */
  function billEnt() {
    if (!state.client || state.entFor !== state.client.id || !state.entities) return null;
    if (state.entEdit) return state.entEdit.id ? entOf(state.entEdit.id) : null;
    return state.entities.filter(function (e) { return e.main; })[0] || null;
  }
  function entMulti(e) { return !!(e && ((e.brands || []).length || e.hidden)); }
  function personOf(k) { return esc(ADspaceWords.person(k.salutation, k.name)); }
  function paintBillPick(keep) {
    var e = billEnt(), multi = entMulti(e);
    $('crmBillSharedRow').hidden = !multi;
    if (!multi) return false;
    var every = $('crmBillShared').checked, sel = $('crmBillContact'), c = state.client, main = mainContact();
    var sh = e.bill_contact;
    var opts = every
      ? '<option value="">Primary contact of each client</option>' +
        (sh && sh.client_id !== c.id ? '<option value="' + esc(e.bill_contact_id) + '">' + personOf(sh) + ' · ' + esc(sh.client || '') + '</option>' : '')
      : '<option value="">' + (sh ? 'Same as every brand · ' + personOf(sh) : main ? 'Primary contact · ' + personOf(main) : 'None') + '</option>';
    /* The empty choice already names the primary contact where it stands for it. */
    var asMain = !every && !sh && main;
    opts += (state.contacts || []).filter(function (ct) { return !ct.archived_at && !(asMain && ct.id === main.id); }).map(function (ct) {
      return '<option value="' + esc(ct.id) + '">' + personOf(ct) + (ct.is_primary ? ' · Primary contact' : '') + '</option>';
    }).join('');
    sel.innerHTML = opts;
    var v = keep != null ? keep : (every ? e.bill_contact_id : e.own_contact_id) || '';
    sel.value = v;
    if (sel.value !== v) sel.value = '';
    return true;
  }
  /* Called as the sheet opens: the tick as the company holds it, kept to
     tell what the Save changed. */
  function startBillPick() {
    var e = billEnt();
    $('crmBillShared').checked = !(e && e.own_contact_id);
    state.billPick0 = null;
    if (paintBillPick(null)) state.billPick0 = { ent: e.id, every: $('crmBillShared').checked, value: $('crmBillContact').value || null };
  }
  $('crmBillShared').addEventListener('change', function () { paintBillPick($('crmBillContact').value); });
  function billPickChange() {
    var p = state.billPick0;
    if (!p) return null;
    var every = $('crmBillShared').checked, v = $('crmBillContact').value || null;
    return every !== p.every || v !== p.value ? { ent: p.ent, every: every, value: v } : null;
  }
  function billPickSave(cid, ch) {
    if (!ch) return Promise.resolve('');
    return db.rpc('client_entity_contact', { p_client: cid, p_entity: ch.ent, p_contact: ch.value, p_every: ch.every }).then(function (r) {
      if (r.data && r.data.error === 'held') return 'This company\'s billing contact is kept in Bukku. Change it in Bukku, or untick Use for every brand to choose a billing contact for this brand.';
      return r.error || (r.data && r.data.error) ? entSaid(r) : '';
    }).catch(function (x) { return (x && x.message) || String(x); });
  }
  /* The contact a brand bills an entity to, as the database answers it:
     its own, else the company's shared one, else its primary contact. */
  function contactLine(e, fallback) {
    var k = e && e.contact, main = mainContact();
    if (!k) return fallback;
    var note = k.client_id !== state.client.id && k.client ? k.client
      : entMulti(e) && !e.own_contact_id && k.id === e.bill_contact_id ? 'All brands'
      : main && k.id === main.id ? 'Primary contact' : '';
    return personOf(k) + (note ? ' <span class="muted">· ' + esc(note) + '</span>' : '');
  }
  $('crmBillAddContact').addEventListener('click', function () {
    $('crmBillCancel').click();
    showPane('contacts'); pushUrl();
    openContact(null);
  });

  /* Read first. The pane states what is held in the three groups the sheet
     edits, in the order an invoice reads them; a required value that is
     missing says so in red, an optional one takes the mute dash every other
     empty cell in the console takes. */
  function readGroup(title, rows) {
    return '<section class="readgroup"><h4 class="fsec-h">' + esc(title) + '</h4><dl class="ovfacts">' +
      rows.map(function (r) {
        var v = r[1];
        var dd = v ? '<dd' + (r[3] ? ' class="is-pre"' : '') + '>' + v + '</dd>'
          : r[2] ? '<dd class="is-missing">Required</dd>' : '<dd class="is-empty">—</dd>';
        return '<div><dt>' + esc(r[0]) + '</dt>' + dd + '</div>';
      }).join('') + '</dl></section>';
  }
  function paintBillRead(c) {
    var box = $('crmBillRead');
    if (!box) return;
    var pick = billContact(c);
    var t = function (k) { return c[k] ? esc(c[k]) : ''; };
    /* Billing entities (2026-10-29): the main entity is the client's own
       billing; the others follow the Bukku band, each its own group. */
    var ents = state.entFor === c.id ? state.entities : null;
    var mainEnt = ents && ents.filter(function (e) { return e.main; })[0];
    var several = !!(ents && ents.length > 1);
    var company = [['Registered Company Name', t('legal_name'), true]];
    if (mainEnt && mainEnt.brands.length) company.push(['Other brands billed', entBrands(mainEnt)]);
    box.innerHTML =
      readGroup('Company', company).replace('<h4 class="fsec-h">Company</h4>',
        '<h4 class="fsec-h">' + (several ? 'Primary billing entity' : 'Company') + '</h4>') +
      readGroup('Registration and tax', [
        ['Business Registration No.', t('company_no'), true],
        ['Old Registration No.', t('company_no_old')],
        ['TIN', t('tin')],
        ['SST Registration No.', t('sst_no')],
        [window.ADspaceAgency.tax_label + ' on quotations', c.sst_applies === false ? 'Not charged' : 'Charged, ' + esc(MON.taxLabel())]
      ].concat(String(c.market || '').toUpperCase() === 'SG' ? [['Bill in', c.bill_sgd ? 'S$' : AGENCY.currency_sign]] : [])) +
      readGroup('Billing contact and address', [
        ['Billing contact', contactLine(mainEnt, pick ? esc(ADspaceWords.person(pick.salutation, pick.name)) + (pick.is_primary ? ' <span class="muted">· Primary contact</span>' : '') : ''), true],
        ['Finance email', t('finance_email')],
        ['Billing address', t('billing_address'), true, true]
      ]) +
      '<section class="readgroup bk-group" id="crmBukku" hidden></section>';
    /* Bukku (2026-10-18): the contact this client is in Bukku. Once linked
       and held (2026-10-30, BILLING FROM BUKKU) the details above are
       Bukku's, read once a visit to the record; the band leads Billing. */
    if (window.ADspaceBukku && maySeeBilling()) {
      if (state.bkFor !== c.id) { window.ADspaceBukku.fresh('client', c.id); state.bkFor = c.id; }
      window.ADspaceBukku.group($('crmBukku'), 'client', c.id, { lead: true, after: function () { invoicesAgain(); bkEdit(); }, read: bkRead, addContact: bkAddContact });
    }
    bkEdit();
    paintEntities();
    if (state.entFor !== c.id && !state.entLoading) loadEntities();
  }

  /* ---- Billing entities (2026-10-29; the user: "one client several
     entities, however allow to set the main"). A brand (the client) is
     billed by one registered company or several, one main; a company may
     bill several brands. The main entity is the client's billing columns,
     both ways, so Billing's own sheet edits it; the others are read here
     and edited through `client_entity_save`. */
  function loadEntities() {
    var c = state.client;
    if (!c || !maySeeBilling()) return;
    state.entLoading = true;
    loadEntRemoved(c);
    db.rpc('client_entities_list', { p_client: c.id }).then(function (r) {
      state.entLoading = false;
      if (!state.client || state.client.id !== c.id) return;
      var d = r.data || {};
      /* Refused, failed, or a database without the function: Billing reads
         as the one entity it holds, as before. */
      state.entFor = c.id;
      state.entities = r.error || d.error ? null : (d.entities || []);
      /* A failed read is said, never drawn as none (`state.js`). */
      state.entFail = r.error && !/function|schema cache/i.test(r.error.message || '') ? r.error.message : '';
      paintBillRead(state.client);
    }).catch(function (x) { state.entLoading = false; state.entFor = c.id; state.entities = null; state.entFail = (x && x.message) || String(x); paintBillRead(state.client); });
  }
  /* The entities removed from this client that bill no client now
     (2026-10-31): listed on asking, with Restore and, where nothing names
     one, Delete. A database without the read lists none. */
  function loadEntRemoved(c) {
    state.entGone = null;
    db.rpc('client_entities_removed', { p_client: c.id }).then(function (r) {
      if (!state.client || state.client.id !== c.id) return;
      var d = r.data || {};
      state.entGone = r.error || d.error ? [] : (d.entities || []);
      state.entGoneFor = c.id;
      paintEntities();
    }).catch(function () { state.entGone = []; state.entGoneFor = c.id; });
  }
  function entBrands(e) {
    var go = e.brands.map(function (b) {
      return '<button class="linkbtn" type="button" data-ent-brand="' + esc(b.slug || b.id) + '">' + esc(b.name) + '</button>';
    });
    if (e.hidden) go.push('<span class="muted">' + e.hidden + ' more</span>');
    return go.join(' ');
  }
  function entContact(e) {
    if (e.contact) return contactLine(e, '');
    var k = e.bill_contact;
    if (!k) {
      var main = mainContact();
      return e.brands.length || e.hidden ? 'Primary contact of each client'
        : main ? esc(ADspaceWords.person(main.salutation, main.name)) + ' <span class="muted">· Primary contact</span>' : '';
    }
    return esc(ADspaceWords.person(k.salutation, k.name)) + (k.client_id !== state.client.id && k.client ? ' <span class="muted">· ' + esc(k.client) + '</span>' : '');
  }
  function paintEntities() {
    var box = $('crmEntities');
    if (!box) return;
    var L = state.entFor === (state.client && state.client.id) ? state.entities : null;
    var work = mayPart('clients.billing', 'work');
    if (!L && state.entFail && state.entFor === (state.client && state.client.id)) {
      failLine(box, 'Other billing entities', state.entFail, function () { state.entFor = null; loadEntities(); });
      return;
    }
    if (!L) { box.innerHTML = ''; return; }
    var others = L.filter(function (e) { return !e.main; });
    if (!others.length && !work) { box.innerHTML = ''; return; }
    var t = function (v) { return v ? esc(v) : ''; };
    var GRP = window.ADspaceGroup, cid = state.client.id;
    /* Each other entity is one row (the user, 2026-10-29: Billing read too
       long with several): its registered name over its registration no.
       and billing contact, folded shut and remembered for this client;
       open, the facts it holds (an empty optional one left out). */
    box.innerHTML = '<section class="readgroup ent-head">' +
      '<div class="readgroup-head"><h4 class="fsec-h">Other billing entities' + (others.length ? ' <span class="tab-n">' + others.length + '</span>' : '') + '</h4>' +
      (work ? '<button class="btn btn-quiet btn-sm" id="crmEntAdd" type="button" data-need="clients.billing:work">Add entity</button>' : '') + '</div>' +
      (others.length ? '' : '<p class="muted ent-none">None.</p>') + '</section>' +
      others.map(function (e) {
        var rows = [['Business Registration No.', t(e.company_no), true]];
        [['Old Registration No.', t(e.company_no_old)], ['TIN', t(e.tin)], ['SST Registration No.', t(e.sst_no)],
          ['Billing contact', entContact(e)], ['Finance email', t(e.finance_email)]].forEach(function (r) { if (r[1]) rows.push(r); });
        rows.push(['Billing address', t(e.billing_address), true, true]);
        if (e.brands.length || e.hidden) rows.push(['Also bills', entBrands(e)]);
        var k = e.contact || e.bill_contact;
        var sum = [e.company_no, k ? ADspaceWords.person(k.salutation, k.name) : ''].filter(Boolean).join(' · ');
        var shut = GRP ? GRP.shut('client-entities', cid + ':' + e.id, true) : true;
        var id = 'entf-' + e.id;
        var menu = work ? '<span class="team-act"><button class="kmenu-btn" type="button" data-ent-menu aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" hidden>' +
          '<button class="kmenu-item" type="button" role="menuitem" data-g="2" data-ea="edit">Edit</button>' +
          '<button class="kmenu-item" type="button" role="menuitem" data-g="2" data-ea="main">Make primary</button>' +
          '<button class="kmenu-item" type="button" role="menuitem" data-g="6" data-ea="remove">Remove</button></div></span>' : '';
        var facts = readGroup('', rows).replace(/<h4 class="fsec-h"><\/h4>/, '');
        return '<section class="ent ent-fold' + (shut ? '' : ' is-open') + '" data-ent="' + esc(e.id) + '">' +
          '<div class="ent-fold-row"><button class="ba-fold-head ent-fold-head" type="button" data-ent-fold aria-expanded="' + String(!shut) + '" aria-controls="' + id + '">' +
            '<span class="ba-fold-t"><span class="fsec-h">' + esc(e.legal_name || 'Billing entity') + '</span>' +
            (sum ? '<span class="ba-fold-sum ent-fold-sum">' + esc(sum) + '</span>' : '') + '</span>' + BA_CHEV + '</button>' + menu + '</div>' +
          '<div class="ba-fold-body" id="' + id + '"><div class="ba-fold-in">' + facts +
            '<div class="readgroup bk-group ent-bk" data-ent-bk hidden></div></div></div></section>';
      }).join('') + entGoneHtml(work);
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(box);
    Array.prototype.forEach.call(box.querySelectorAll('.ent-fold.is-open'), entBand);
  }
  var entGoneOpen = false;
  function entGoneHtml(work) {
    var G = state.entGoneFor === (state.client && state.client.id) ? (state.entGone || []) : [];
    if (!G.length) return '';
    var full = mayPart('clients.billing', 'manage');
    var rows = !entGoneOpen ? '' : G.map(function (e) {
      var del = full && !e.bukku && !e.on_letter;
      return '<section class="ent ent-fold ent-gone" data-ent-gone="' + esc(e.id) + '"><div class="ent-fold-row">' +
        '<div class="ba-fold-t ent-gone-t"><span class="fsec-h">' + esc(e.legal_name || 'Billing entity') + '</span>' +
        '<span class="ba-fold-sum">' + esc([e.company_no, 'Removed'].filter(Boolean).join(' · ')) + '</span></div>' +
        (work ? '<button class="btn btn-sm" type="button" data-eg="restore">Restore</button>' : '') +
        (del ? '<span class="team-act"><button class="kmenu-btn" type="button" data-eg-menu aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" hidden><button class="kmenu-item" type="button" role="menuitem" data-g="6" data-eg="delete" data-need="clients.billing:manage">Delete</button></div></span>' : '') +
        '</div></section>';
    }).join('');
    return '<p class="ent-gone-line"><button type="button" class="linkbtn" data-eg="toggle" aria-expanded="' + String(entGoneOpen) + '">' +
      (entGoneOpen ? 'Hide ' : 'Show ') + G.length + ' removed entit' + (G.length === 1 ? 'y' : 'ies') + '</button></p>' + rows;
  }
  var ENT_GONE_SAID = {
    'denied': 'You do not have permission to delete billing entities. Please ask an admin.',
    'not-removed': 'This entity bills this client again. Refresh the page to see the current list.',
    'bills-others': 'This entity bills another client. Remove it there first.',
    'bukku': 'Bukku links this entity. Unlink it from Bukku first.',
    'on-letter': 'A letter names this entity, so it cannot be deleted. Remove it instead.',
    'bad-name': 'The name does not match.',
    'not-found': 'This billing entity no longer exists. Refresh the page to see the current list.'
  };
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#crmEntities [data-eg], #crmEntities [data-eg-menu]');
    if (!t || !state.client) return;
    var cid = state.client.id;
    if (t.getAttribute('data-eg') === 'toggle') { entGoneOpen = !entGoneOpen; paintEntities(); return; }
    e.stopPropagation();
    if (t.hasAttribute('data-eg-menu')) {
      var m = t.parentNode.querySelector('.kmenu'), open = m.hidden;
      document.querySelectorAll('#crmEntities .kmenu').forEach(function (x) { x.hidden = true; });
      m.hidden = !open; t.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(t, m);
      return;
    }
    var row = t.closest('[data-ent-gone]'), id = row && row.getAttribute('data-ent-gone');
    var ent = (state.entGone || []).filter(function (x) { return x.id === id; })[0];
    if (!ent) return;
    if (t.closest('.kmenu')) { t.closest('.kmenu').hidden = true; }
    if (t.getAttribute('data-eg') === 'restore') {
      t.disabled = true;
      db.rpc('client_entity_add', { p_client: cid, p_entity: ent.id, p_values: null }).then(function (u) {
        if (u.error || (u.data && u.data.error)) { t.disabled = false; msg('crmBillNote', entSaid(u), 'err'); return; }
        entReload(function () { msg('crmBillNote', 'Billing entity restored.', 'ok'); });
      }).catch(function (x) { t.disabled = false; msg('crmBillNote', (x && x.message) || String(x), 'err'); });
      return;
    }
    if (t.getAttribute('data-eg') === 'delete') {
      var nm = String(ent.legal_name || '').trim();
      window.ADspaceConfirm.ask({
        title: 'Delete ' + (nm || 'billing entity') + '?',
        body: 'The entity and its details will be deleted from the portal. Bukku will not be changed. This cannot be undone.',
        go: 'Delete', tone: 'danger', wait: true,
        field: nm ? { label: 'Type the Registered Company Name to confirm', placeholder: nm, match: nm,
          need: 'Type the Registered Company Name to confirm.', mismatch: 'The name does not match.' } : null
      }, function (v) {
        return db.rpc('client_entity_delete', { p_client: cid, p_entity: ent.id, p_name: typeof v === 'string' ? v : nm }).then(function (r) {
          var d = r.data || {};
          if (r.error) return /function|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
          if (d.error) return ENT_GONE_SAID[d.error] || d.error;
          state.entGone = (state.entGone || []).filter(function (x) { return x.id !== ent.id; });
          paintEntities();
          msg('crmBillNote', 'Billing entity deleted.', 'ok');
          return '';
        }).catch(function (x) { return (x && x.message) || String(x); });
      });
    }
  });
  /* Each entity is its own Bukku contact (2026-10-29: a brand's unpaid
     invoices read every company billing it): its band, read as it opens. */
  function invoicesAgain() { if (window.ADspaceInvoices && state.client) window.ADspaceInvoices.client($('odClient'), state.client, true); }
  /* Billing from Bukku (2026-10-30): a read that changed the details paints
     them again; Edit waits while Bukku is not answering, and saves to Bukku
     while Bukku holds them. */
  function bkState() { return window.ADspaceBukku && state.client ? window.ADspaceBukku.state('client', state.client.id) : 'none'; }
  function bkEdit() {
    var down = bkState() === 'down' || bkState() === 'reading';
    if ($('crmBillEdit')) $('crmBillEdit').hidden = down;
  }
  function bkRead(x) {
    bkEdit();
    if (!state.client || x.error) return;
    if ((x.changed || []).length) API.withBilling([state.client]).then(function () { paintBilling(state.client); });
  }
  function bkAddContact(name) {
    showPane('contacts'); pushUrl();
    openContact(null);
    var w = String(name || '').trim(), sal = '';
    Array.prototype.forEach.call($('ctSalutation').options, function (o) {
      if (o.value && !sal && (w + ' ').indexOf(o.value + ' ') === 0) sal = o.value;
    });
    $('ctSalutation').value = sal;
    $('ctName').value = sal ? w.slice(sal.length).trim() : w;
    $('ctRole').value = 'Billing';
    $('ctPrimary').checked = false;
  }
  /* The Billing sheet's Bukku fields saved to Bukku (only what changed),
     then SST on quotes and Bill in to the portal. Answers as the table's
     update does, so the Save below reads on as before. */
  var BK_FIELDS = ['legal_name', 'company_no', 'company_no_old', 'tin', 'sst_no', 'bill_contact_id', 'finance_email', 'billing_address'];
  function bkWrite(kind, rid, patch, was) {
    var vals = {}, port = {}, n = 0;
    Object.keys(patch).forEach(function (k) {
      var same = String(patch[k] == null ? '' : patch[k]) === String(was[k] == null ? '' : was[k]);
      if (BK_FIELDS.indexOf(k) > -1) { if (!same) { vals[k] = patch[k] == null ? '' : patch[k]; n++; } }
      else if (!same) port[k] = patch[k];
    });
    var first = n ? window.ADspaceBukku.save(kind, rid, vals) : Promise.resolve({ ok: true });
    return first.then(function (x) {
      if (x.error) {
        if (x.error === 'stale') API.withBilling([state.client]).then(function () { paintBilling(state.client); });
        return { error: { message: x.said || 'Not saved. Please try again.' } };
      }
      if (x.values) {
        /* Bukku's answer is what the record now holds. */
        BK_FIELDS.forEach(function (k) { if (k !== 'bill_contact_id' && k in x.values) patch[k] = x.values[k]; });
      }
      if (!Object.keys(port).length) return { data: [{ id: rid }], bukku: n };
      return writeClient(rid, port).then(function (r) { r.bukku = n; return r; });
    });
  }
  function entBand(fold) {
    var host = fold && fold.querySelector('[data-ent-bk]');
    if (!host || host.getAttribute('data-read') || !window.ADspaceBukku || !maySeeBilling()) return;
    host.setAttribute('data-read', '1');
    var eid = fold.getAttribute('data-ent');
    window.ADspaceBukku.group(host, 'entity', eid, { can: mayPart('clients.billing', 'work'), after: invoicesAgain,
      read: function (x) { if (!x.error && (x.changed || []).length) entReload(); },
      addContact: bkAddContact });
  }
  function entOf(id) { return (state.entities || []).filter(function (e) { return e.id === id; })[0]; }
  var ENT_SAID = {
    'denied': 'You do not have permission to change billing entities. Please ask an admin.', 'not-found': 'This entity no longer bills this client. Refresh the page to see the current list.',
    'taken': 'This entity already bills this client. Refresh the page to see the current list.', 'no-name': 'Enter the Registered Company Name.',
    'too-long': 'A field is too long. Shorten it and save again.', 'bad-email': 'Enter a valid email address.', 'bad-contact': 'Choose a contact of a client this entity bills.',
    'stale': 'Not saved. This record was changed by someone else. The latest version is now shown.',
    'main': 'The primary billing entity cannot be removed. Make another entity primary first.',
    'needs-update': 'This feature is not available yet. Please contact an admin.',
    'held': 'These details are now managed in Bukku, and the latest are shown. Make your changes again, then save.',
    'brn-taken': 'An entity with this Business Registration No. already exists. Choose that entity instead.',
    'name-taken': 'An entity with this Registered Company Name already exists. Choose that entity instead.'
  };
  function entSaid(r) {
    if (r.error) return /function|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
    return ENT_SAID[r.data && r.data.error] || (r.data && r.data.error) || 'Not saved.';
  }
  /* The record's billing read again, then the pane: Make main moves the
     client's own billing columns. */
  function entReload(then) {
    state.entFor = null;
    API.withBilling([state.client]).then(function () {
      paintBilling(state.client);
      if (then) then();
    });
  }
  function entUndo(text, undo) {
    var host = $('crmBillRead');
    if (host) window.ADspaceAdmin.undoHere(text, undo, host);
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-ent-menu], [data-ea], [data-ent-brand], [data-ent-fold], #crmEntAdd');
    if (!t) return;
    if (t.id === 'crmEntAdd') { openEntAdd(t); return; }
    if (t.hasAttribute('data-ent-fold')) {
      var fold = t.closest('.ent-fold'), open = !fold.classList.contains('is-open');
      fold.classList.toggle('is-open', open);
      t.setAttribute('aria-expanded', String(open));
      if (window.ADspaceGroup && state.client) window.ADspaceGroup.keep('client-entities', state.client.id + ':' + fold.getAttribute('data-ent'), !open);
      if (open) entBand(fold);
      return;
    }
    if (t.hasAttribute('data-ent-brand')) {
      /* The other brand opens on its Billing, as an address would. */
      var key = t.getAttribute('data-ent-brand');
      history.pushState(null, '', '/admin/?s=clients&client=' + encodeURIComponent(key) + '&tab=billing');
      clientByKey(key, function (c) { if (c) { window.ADspaceChrome.scrollTo(0); openClient(c, true); } });
      return;
    }
    e.stopPropagation();
    if (t.hasAttribute('data-ent-menu')) {
      var m = t.parentNode.querySelector('.kmenu'), open = m.hidden;
      document.querySelectorAll('#crmEntities .kmenu').forEach(function (x) { x.hidden = true; });
      m.hidden = !open; t.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(t, m);
      return;
    }
    var sec = t.closest('[data-ent]'), ent = sec && entOf(sec.getAttribute('data-ent'));
    var btn = sec && sec.querySelector('[data-ent-menu]');
    t.closest('.kmenu').hidden = true; if (btn) btn.setAttribute('aria-expanded', 'false');
    if (!ent) return;
    var a = t.getAttribute('data-ea'), cid = state.client.id;
    if (a === 'edit') { openEntity(ent, btn); return; }
    if (a === 'main') {
      db.rpc('client_entity_main', { p_client: cid, p_entity: ent.id }).then(function (r) {
        if (r.error || (r.data && r.data.error)) { msg('crmBillNote', entSaid(r), 'err'); return; }
        var was = r.data.was;
        entReload(function () {
          if (was) entUndo('Primary billing entity changed.', function () {
            db.rpc('client_entity_main', { p_client: cid, p_entity: was }).then(function (u) {
              if (u.error || (u.data && u.data.error)) { msg('crmBillNote', entSaid(u), 'err'); return; }
              entReload();
            });
          });
        });
      });
      return;
    }
    if (a === 'remove') {
      db.rpc('client_entity_remove', { p_client: cid, p_entity: ent.id }).then(function (r) {
        if (r.error || (r.data && r.data.error)) { msg('crmBillNote', entSaid(r), 'err'); return; }
        entReload(function () {
          entUndo('Billing entity removed.', function () {
            db.rpc('client_entity_add', { p_client: cid, p_entity: ent.id, p_values: null }).then(function (u) {
              if (u.error || (u.data && u.data.error)) { msg('crmBillNote', entSaid(u), 'err'); return; }
              entReload();
            });
          });
        });
      });
    }
  });

  /* Edit and New use Billing's own sheet, with what belongs to the client
     alone (SST on quotes, the currency, the details form) left out. */
  function openEntity(ent, opener) {
    state.detUse = null; state.toActive = null;
    state.entEdit = { id: ent ? ent.id : null, updated_at: ent ? ent.updated_at : null };
    var c = state.client;
    BILLING.forEach(function (f) { if (f[0] !== 'crmBillContact') $(f[0]).value = ent ? (ent[f[1]] || '') : ''; });
    state.billPick0 = null;
    paintBilling(c);
    if (ent && ent.bill_contact_id && ent.bill_contact && ent.bill_contact.client_id !== c.id) {
      $('crmBillContact').insertAdjacentHTML('beforeend', '<option value="' + esc(ent.bill_contact_id) + '">' +
        esc(ADspaceWords.person(ent.bill_contact.salutation, ent.bill_contact.name)) + ' · ' + esc(ent.bill_contact.client || '') + '</option>');
    }
    $('crmBillContact').value = ent && ent.bill_contact_id ? ent.bill_contact_id : '';
    startBillPick();
    $('crmBillTitle').textContent = ent ? 'Billing entity' : 'New billing entity';
    entSheetMode(true);
    /* A new one is made in Bukku too, where Bukku answered the Add entity
       sheet (2026-10-30). */
    $('crmBillSave').textContent = ent ? (window.ADspaceBukku && window.ADspaceBukku.held('entity', ent.id) ? 'Save to Bukku' : 'Save')
      : (entFound.bukkuOn ? 'Create in Bukku' : 'Save');
    msg('crmBillMsg', ''); msg('crmBillNote', '');
    openSheet('crmBillSheet', opener || $('crmEntAdd'));
  }
  function entSheetMode(on) {
    if (!on) { state.billPick0 = null; $('crmBillSharedRow').hidden = true; }
    $('crmBillAsk').hidden = true;
    $('crmSstApplies').closest('.tickline').hidden = on;
    if (on) $('crmBillInRow').hidden = true;
    if (!on) $('crmBillTitle').textContent = 'Billing details';
  }
  function brnRefused(v, held) {
    var W = ADspaceWords, sg = state.client && state.client.market === 'SG';
    if (!v || W.brnDigits(v) === W.brnDigits(held) || !W.brnCheck(v, sg ? 'SG' : 'MY')) return false;
    msg('crmBillMsg', W.en[sg ? 'uenBad' : 'brnBad'], 'err'); $('crmCompanyNo').focus();
    return true;
  }
  function entSave() {
    var ed = state.entEdit, cid = state.client.id, vals = {};
    BILLING.forEach(function (f) { vals[f[1]] = val(f[0]) || null; });
    /* Where the company bills other brands too, the billing contact is
       saved apart, shared or this brand's own (2026-10-31). */
    var pick = billPickChange();
    if (state.billPick0) vals.bill_contact_id = (entOf(ed.id) || {}).bill_contact_id || null;
    if (vals.legal_name) vals.legal_name = vals.legal_name.toUpperCase();
    if (!vals.legal_name) { msg('crmBillMsg', 'Enter the Registered Company Name.', 'err'); $('crmLegalName').focus(); return; }
    if (brnRefused(vals.company_no, ed.id ? (entOf(ed.id) || {}).company_no : '')) return;
    if (vals.finance_email && !ADspaceWords.emailOk(vals.finance_email)) {
      msg('crmBillMsg', 'Enter a valid email address.', 'err'); $('crmFinanceEmail').focus(); return;
    }
    var b = $('crmBillSave'); b.disabled = true;
    /* An entity Bukku holds saves to Bukku (2026-10-30). */
    if (ed.id && window.ADspaceBukku && window.ADspaceBukku.held('entity', ed.id)) {
      var ent0 = entOf(ed.id) || {};
      bkWrite('entity', ed.id, vals, ent0).then(function (r) {
        if (r.error) { b.disabled = false; msg('crmBillMsg', r.error.message, 'err'); return; }
        return billPickSave(cid, pick).then(function (err) {
          b.disabled = false;
          if (err) { msg('crmBillMsg', err, 'err'); return; }
          entKeepOpen(ed.id);
          entClose(); entReload(); msg('crmBillNote', r.bukku ? 'Saved to Bukku.' : 'Saved.', 'ok');
        });
      });
      return;
    }
    var done = function (r) {
      b.disabled = false;
      var d = r.data || {};
      if (d.error === 'brn-taken' && d.entity) {
        window.ADspaceConfirm.ask({
          title: 'Business Registration No. already in use', go: 'Add entity', wait: true,
          body: d.entity.legal_name + ' already uses this Business Registration No. Add that entity to ' + state.client.name + ' instead?'
        }, function () {
          return db.rpc('client_entity_add', { p_client: cid, p_entity: d.entity.id, p_values: null }).then(function (u) {
            if (u.error || (u.data && u.data.error)) return entSaid(u);
            entKeepOpen(d.entity.id);
            entClose(); entReload(); msg('crmBillNote', 'Added.', 'ok');
            return '';
          });
        });
        return;
      }
      if (d.error === 'held' && ed.id) {
        /* Bukku took the entity meanwhile: its band reads Bukku, and the
           next Edit saves there. */
        entKeepOpen(ed.id); entClose(); entReload();
        msg('crmBillNote', entSaid(r), 'warn');
        return;
      }
      if (d.error === 'stale') { state.entFor = null; loadEntities(); }
      if (r.error || d.error) { msg('crmBillMsg', entSaid(r), 'err'); return; }
      entKeepOpen(ed.id || d.id);
      if (ed.id && pick) {
        b.disabled = true;
        billPickSave(cid, pick).then(function (err) {
          b.disabled = false;
          if (err) { msg('crmBillMsg', err, 'err'); return; }
          entClose(); entReload(); msg('crmBillNote', 'Saved.', 'ok');
        });
        return;
      }
      if (ed.id || !entFound.bukkuOn) { entClose(); entReload(); msg('crmBillNote', ed.id ? 'Saved.' : 'Added.', 'ok'); return; }
      /* Made in Bukku as well, or linked to the customer Bukku holds of its
         registration no.; a refusal leaves the entity added, Link to Bukku
         on its band. */
      b.disabled = true;
      entBukku({ action: 'send', kind: 'entity', id: d.id, contact: null, guard: true }).then(function (k) {
        b.disabled = false;
        if (window.ADspaceBukku) window.ADspaceBukku.fresh('entity', d.id);
        entClose();
        entReload();
        if (k.error) { msg('crmBillNote', 'Added. Not created in Bukku: ' + (window.ADspaceBukku ? window.ADspaceBukku.said(k) : k.error), 'warn'); return; }
        msg('crmBillNote', k.existing ? 'Added and linked to ' + k.code + ', which is listed in Bukku under this Business Registration No.'
          : 'Added and created in Bukku as ' + k.code + '.', 'ok');
      });
    };
    var call = ed.id
      ? db.rpc('client_entity_save', { p_client: cid, p_entity: ed.id, p_values: vals, p_expected: ed.updated_at })
      : db.rpc('client_entity_add', { p_client: cid, p_entity: null, p_values: vals });
    call.then(done).catch(function (x) { b.disabled = false; msg('crmBillMsg', (x && x.message) || String(x), 'err'); });
  }
  /* The entity just saved or added reads open, so the change stays in sight. */
  function entKeepOpen(id) {
    if (id && window.ADspaceGroup && state.client) window.ADspaceGroup.keep('client-entities', state.client.id + ':' + id, false);
  }
  function entClose() {
    state.entEdit = null;
    if (window.ADspaceSheet) window.ADspaceSheet.clean();
    shutSheet('crmBillSheet');
    entSheetMode(false);
    fillBilling(state.client);
  }

  /* Add entity: one held already, found by its name, a brand it bills or
     its registration no.; or a customer Bukku holds, added and linked in
     one press (2026-10-30; the user: "just add and pull from Bukku"); or a
     new one through the sheet above, made in Bukku as well. Bukku's
     customers are read once as the sheet opens and found on the page. */
  var entFindSeq = 0, entFindTimer = null, entFound = { held: [], bukku: [], all: null, note: '', bukkuOn: false };
  var entDigits = function (v) { return String(v || '').replace(/\D/g, ''); };
  var entWords = function (v) {
    return String(v == null ? '' : v).toUpperCase().replace(/\b(SDN|BHD|BERHAD|PLT|PTE|LTD|ENTERPRISE|TRADING|THE)\b/g, ' ')
      .replace(/[^A-Z0-9]+/g, ' ').trim();
  };
  function openEntAdd(opener) {
    $('entAddFind').value = '';
    entFound = { held: [], bukku: [], all: null, note: '', bukkuOn: false };
    $('entAddList').innerHTML = entPickNew();
    msg('entAddMsg', '');
    openSheet('entAddSheet', opener);
    /* Not connected, or not the reader's to read, Bukku is left out. */
    if (!mayPart('clients.billing', 'work')) return;
    var seq = entFindSeq;
    entBukku({ action: 'contacts' }).then(function (d) {
      if (seq !== entFindSeq || !$('entAddSheet') || $('entAddSheet').hidden) return;
      var quiet = ['bukku-not-set-up', 'denied', 'needs-update'];
      entFound.all = d.error ? [] : (d.contacts || []);
      entFound.bukkuOn = !d.error;
      entFound.note = d.error && quiet.indexOf(d.error) < 0 ? 'Bukku could not be read. Close and open this again to retry.' : '';
      entBukkuFind();
      if (entFound.note || $('entAddFind').value.trim().length >= 2) entPaint();
    });
  }
  function entPickNew() {
    return '<label class="ent-pick"><input type="radio" name="entPick" value="new" checked>' +
      '<span><b>New entity</b><small>Registered Company Name, Business Registration No., address and billing contact</small></span></label>';
  }
  /* Bukku's customers holding every word typed, or the registration no. */
  function entBukkuFind() {
    var q = $('entAddFind').value.trim(), want = entWords(q).split(' ').filter(Boolean), reg = q.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    entFound.bukku = q.length < 2 || !entFound.all ? [] : entFound.all.filter(function (k) {
      var name = entWords(k.name) + ' ' + entWords(k.other);
      return (want.length && want.every(function (w) { return name.indexOf(w) > -1; })) ||
        (reg.length >= 4 && String(k.reg_no || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().indexOf(reg) > -1);
    }).slice(0, 8);
  }
  function entPaint() {
    /* The first found is chosen, unless the person chose one that is still listed. */
    var keep = entFound.picked || '';
    var held = entFound.held.map(function (e) {
      var bills = e.brands.map(function (b) { return b.name; });
      if (e.hidden) bills.push(e.hidden + ' more');
      return '<label class="ent-pick"><input type="radio" name="entPick" value="' + esc(e.id) + '">' +
        '<span><b>' + esc(e.legal_name || '') + '</b><small>' + esc([e.company_no].concat(bills.length ? ['Bills ' + bills.join(', ')] : []).filter(Boolean).join(' · ')) + '</small></span></label>';
    }).join('');
    /* A Bukku customer the portal already holds (the same registration
       no.) is offered once, as the portal's. */
    var known = entFound.held.concat(state.entities || []).map(function (e) { return entDigits(e.company_no); }).filter(Boolean);
    var bk = (entFound.bukku || []).filter(function (k) { return !k.reg_no || known.indexOf(entDigits(k.reg_no)) < 0; }).map(function (k) {
      return '<label class="ent-pick"><input type="radio" name="entPick" value="bk:' + esc(String(k.id)) + '">' +
        '<span><b>' + esc(k.name || '') + '</b><small>' + esc([k.reg_no, k.other, k.code, k.held ? 'Linked in the portal' : ''].filter(Boolean).join(' · ')) + '</small></span></label>';
    }).join('');
    $('entAddList').innerHTML = (held ? '<p class="ent-picks-h">In the portal</p>' + held : '') +
      (bk ? '<p class="ent-picks-h">In Bukku</p>' + bk : '') +
      (entFound.note ? '<p class="ent-picks-note">' + esc(entFound.note) + '</p>' : '') +
      ((held || bk) ? '<p class="ent-picks-h">Not listed</p>' : '') + entPickNew();
    var again = keep && $('entAddList').querySelector('input[value="' + keep.replace(/"/g, '') + '"]');
    var first = again || $('entAddList').querySelector('input');
    if (first) first.checked = true;
  }
  $('entAddList').addEventListener('change', function (e) { if (e.target.name === 'entPick') entFound.picked = e.target.value; });
  function entBukku(body) {
    return db.functions.invoke('bukku-sync', { body: body }).then(function (r) {
      return API.fnRefusal(r).then(function (code) {
        return code ? { error: code, message: r.data && r.data.message, missing: r.data && r.data.missing } : (r.data || { error: 'failed' });
      });
    }).catch(function () { return { error: 'failed' }; });
  }
  $('entAddFind').addEventListener('input', function () {
    var q = this.value.trim(), seq = ++entFindSeq;
    clearTimeout(entFindTimer);
    entFound.picked = ''; entFound.held = [];
    entBukkuFind();
    entPaint();
    if (q.length < 2) return;
    entFindTimer = setTimeout(function () {
      db.rpc('billing_entities_find', { p_q: q }).then(function (r) {
        if (seq !== entFindSeq) return;
        if (r.error || (r.data && r.data.error)) { msg('entAddMsg', entSaid(r), 'err'); return; }
        msg('entAddMsg', '');
        var mine = (state.entities || []).map(function (e) { return e.id; });
        entFound.held = ((r.data || {}).entities || []).filter(function (e) { return mine.indexOf(e.id) < 0; });
        entPaint();
      });
    }, 250);
  });
  /* Added: the way back where it happened; the primary has none, as
     Remove refuses it. */
  function entAdded(cid, id, main, said) {
    if (window.ADspaceSheet) window.ADspaceSheet.clean();
    shutSheet('entAddSheet');
    entKeepOpen(id);
    entReload(function () {
      if (main) { msg('crmBillNote', said, 'ok'); return; }
      entUndo(said, function () {
        db.rpc('client_entity_remove', { p_client: cid, p_entity: id }).then(function (u) {
          if (u.error || (u.data && u.data.error)) { msg('crmBillNote', entSaid(u), 'err'); return; }
          entReload();
        });
      });
    });
  }
  $('entAddGo').addEventListener('click', function () {
    var pick = $('entAddList').querySelector('input:checked');
    var v = pick ? pick.value : 'new', cid = state.client.id, b = this;
    if (v === 'new') { shutSheet('entAddSheet'); openEntity(null, $('crmEntAdd')); return; }
    b.disabled = true;
    if (v.indexOf('bk:') === 0) {
      entBukku({ action: 'adopt', client: cid, contact: Number(v.slice(3)) }).then(function (d) {
        b.disabled = false;
        if (d.error || !d.id) {
          msg('entAddMsg', d.error === 'bukku-gone' ? 'This company is no longer in Bukku. Choose another, or add it as a new entity.'
            : d.error === 'taken' && !d.held ? 'This Bukku company is already linked to another billing entity. Choose another.'
            : window.ADspaceBukku && ['bukku-token', 'bukku-unreachable', 'bukku-busy', 'bukku-refused', 'bukku-not-set-up'].indexOf(d.error) > -1 ? window.ADspaceBukku.said(d)
            : entSaid({ data: d }), 'err');
          return;
        }
        if (window.ADspaceBukku) window.ADspaceBukku.fresh('entity', d.id);
        entAdded(cid, d.id, d.main, d.held ? 'Billing entity added.' : 'Billing entity added from Bukku.');
      });
      return;
    }
    db.rpc('client_entity_add', { p_client: cid, p_entity: v, p_values: null }).then(function (r) {
      b.disabled = false;
      if (r.error || (r.data && r.data.error)) { msg('entAddMsg', entSaid(r), 'err'); return; }
      entAdded(cid, v, r.data && r.data.main, 'Billing entity added.');
    }).catch(function (x) { b.disabled = false; msg('entAddMsg', (x && x.message) || String(x), 'err'); });
  });
  $('entAddCancel').addEventListener('click', function () { shutSheet('entAddSheet'); });
  sheetClose('entAddClose', 'entAddCancel');
  /* The sheet's fields are the record's values whenever it opens, so a Cancel
     leaves nothing half typed behind for the next Edit. */
  function fillBilling(c) {
    BILLING.forEach(function (f) { if (f[0] !== 'crmBillContact') $(f[0]).value = c[f[1]] || ''; });
    $('crmSstApplies').checked = c.sst_applies !== false;
    /* A Singapore client is billed in RM unless set to S$ (2026-10-22). */
    var sg = String(c.market || '').toUpperCase() === 'SG';
    $('crmBillInRow').hidden = !sg;
    $('crmBillIn').value = sg && c.bill_sgd ? 'SG' : 'MY';
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('crmBillIn'));
    $('crmSstLabel').textContent = 'Charge ' + MON.taxLabel() + ' on this client\'s quotations';
  }
  /* Billing comes first, for Active and for a Letter of Offer alike
     (2026-10-26: a letter printed with no registered name was signed as
     it stood). The refusal lands where the fix is: the Billing sheet on
     its first missing field, offering the details form; `then` marks what
     its Save carries on into. */
  function gateBilling(missing, before, opener, then) {
    showPane('billing');
    setUrl();
    if (mayPart('clients.billing', 'work')) {
      openBilling(opener);
      if (then) then();
      paintBillAsk();
      msg('crmBillMsg', 'Billing details required before ' + before + ': ' + missing.join(', ') + '.', 'err');
      var first = BILLING.filter(function (f) { return missing.indexOf(f[2]) > -1; })[0];
      if (first && $(first[0])) $(first[0]).focus();
    } else {
      msg('crmBillNote', 'Billing details required before ' + before + ': ' + missing.join(', ') + '.', 'err');
    }
  }
  function openBilling(opener) {
    /* The details form's answers are taken only by the Save of the sheet
       Use details filled; a sheet left any other way forgets them. */
    state.detUse = null;
    state.toActive = null;
    state.entEdit = null;
    entSheetMode(false);
    state.billPick0 = null;
    fillBilling(state.client);
    paintBilling(state.client);
    startBillPick();
    msg('crmBillMsg', ''); msg('crmBillNote', '');
    if ($('crmBillAsk')) $('crmBillAsk').hidden = true;
    $('crmBillSave').textContent = bkHeld() ? 'Save to Bukku' : 'Save';
    openSheet('crmBillSheet', opener || $('crmBillEdit'));
  }
  function bkHeld() { return Boolean(window.ADspaceBukku && state.client && window.ADspaceBukku.held('client', state.client.id)); }
  $('crmBillEdit').addEventListener('click', function () { openBilling(this); });
  $('crmBillCancel').addEventListener('click', function () {
    if (state.entEdit) { state.entEdit = null; shutSheet('crmBillSheet'); entSheetMode(false); fillBilling(state.client); paintBilling(state.client); msg('crmBillMsg', ''); return; }
    state.detUse = null;
    state.toActive = null; state.billPick0 = null;
    shutSheet('crmBillSheet'); fillBilling(state.client); paintBilling(state.client); msg('crmBillMsg', '');
  });
  sheetClose('crmBillClose', 'crmBillCancel');

  /* The client's details form (2026-10-14; the user: "a form … for client
     to fill in (public link, no need any login …)"): a link made here,
     answered once on /details/, the answers waiting on this pane for the
     team to take into Billing with its own Save. */
  var DF_ROWS = [['legal_name', 'Registered Company Name'], ['company_no', 'Business Registration No.'],
    ['company_no_old', 'Old Registration No.'], ['tin', 'TIN'], ['sst_no', 'SST Registration No.'],
    ['billing_address', 'Billing address'], ['finance_email', 'Finance email']];
  var DF_FIELDS = { legal_name: 'crmLegalName', company_no: 'crmCompanyNo', company_no_old: 'crmCompanyNoOld',
    tin: 'crmTin', sst_no: 'crmSstNo', finance_email: 'crmFinanceEmail', billing_address: 'crmBillAddr' };
  var DF_SAID = { denied: 'You do not have permission to change billing details. Please ask an admin.', 'not-found': 'You do not have access to this client. Please ask an admin.',
    'no-link': 'No link is open. Refresh the page to see the current state.' };
  function dfUrl(key) { return location.origin + '/details/?k=' + encodeURIComponent(key); }
  function loadDetForm() {
    var box = $('crmDetForm'), c = state.client;
    if (!box) return;
    if (!c || !mayPart('clients.billing', 'view')) { box.hidden = true; return; }
    var id = c.id;
    db.rpc('client_details_state', { p_client: id }).then(function (r) {
      if (!state.client || state.client.id !== id) return;
      var d = r.data || {};
      if (r.error || d.error) {
        box.hidden = false;
        failLine(box, 'Request from client', r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message) : (DF_SAID[d.error] || d.error), loadDetForm);
        return;
      }
      state.detForm = d.form || null;
      paintDetForm();
    }).catch(function (e) {
      if (!state.client || state.client.id !== id) return;
      box.hidden = false; failLine(box, 'Request from client', (e && e.message) || String(e), loadDetForm);
    });
  }
  /* The reference the submission took (ONE REQUEST REFERENCE, 2026-11-26),
     found by search. */
  function dfRef(f) {
    return f && f.request_ref ? '<div><dt>Reference</dt><dd>' + esc(f.request_ref) + '</dd></div>' : '';
  }
  function paintDetForm() {
    var box = $('crmDetForm'), f = state.detForm, work = mayPart('clients.billing', 'work');
    if (!box) return;
    var head = function (act) { return '<div class="readgroup-head"><h4 class="fsec-h">Request from client</h4>' + (act || '') + '</div>'; };
    var day = function (iso) { return window.ADspaceClock ? window.ADspaceClock.date(iso) : String(iso).slice(0, 10); };
    var make = work ? '<button class="btn btn-sm" type="button" data-df="make">Create link</button>' : '';
    if (!f || f.state === 'used' || f.state === 'expired') {
      if (!work && !f) { box.hidden = true; return; }
      var ua = f && f.state === 'used' && f.answers, uwho = ua ? dfWho(ua) : '', uin = ua ? dfContactOf(ua) : null;
      box.innerHTML = head(make) + '<dl class="ovfacts"><div><dt>State</dt><dd>' +
        (!f ? 'Not sent' : f.state === 'used' ? 'Received ' + esc(day(f.submitted_at)) + ', added to Billing' : 'Link expired ' + esc(day(f.expires_at))) +
        '</dd></div>' + dfRef(f) + (uwho ? '<div><dt>Billing contact</dt><dd>' + esc(uwho) + (uin ? '' : '<br>Not in Contacts') + '</dd></div>' : '') + '</dl>' +
        (uwho && !uin && work && mayPart('clients.contacts', 'work') ? '<div class="dform-foot"><button class="btn btn-sm" type="button" data-df="contact">Add as contact</button></div>' : '') +
        '<div class="msg" id="crmDfMsg"></div>';
    } else if (f.state === 'open') {
      var url = f.key ? dfUrl(f.key) : '';
      box.innerHTML = head(work ? '<span class="dform-acts team-act"><button class="kmenu-btn" type="button" data-df="menu" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-df-menu hidden><button class="kmenu-item" data-g="5" type="button" data-df="reset" role="menuitem">Reset link</button>' +
          '<button class="kmenu-item" data-g="5" type="button" data-df="close" role="menuitem">Close link</button></div></span>' : '') +
        '<dl class="ovfacts"><div><dt>State</dt><dd>Sent, open until ' + esc(day(f.expires_at)) + '</dd></div></dl>' +
        (url ? '<div class="rec-linktools" data-page-link="details"><div class="linkbox">' +
          '<input class="input readfield" id="crmDfLink" readonly aria-label="Request from client link" value="' + esc(url) + '">' +
          '<button class="btn btn-icon" type="button" data-df="copy">' + window.ADspaceIcons.glyph('copy') + '<span>Copy link</span></button>' +
          /* The link in a message to paste into the client's WhatsApp group
             (2026-10-31); nothing is sent from here. */
          '<button class="btn btn-icon" type="button" data-df="copymsg">' + window.ADspaceIcons.glyph('copy') + '<span>Copy message</span></button>' +
          '<a class="btn btn-icon" href="' + esc(url) + '" target="_blank" rel="noopener">Preview ' + window.ADspaceIcons.glyph('out') + '</a>' +
          '</div></div>' : '') + '<div class="msg" id="crmDfMsg"></div>';
    } else {
      var a = f.answers || {};
      var who = dfWho(a), inC = dfContactOf(a);
      /* Answers that cannot be used are set aside by a fresh link
         (2026-10-31), asked first. */
      box.innerHTML = head(work ? '<button class="btn btn-sm btn-primary" type="button" data-df="use">Use details</button>' +
          '<span class="dform-acts team-act"><button class="kmenu-btn" type="button" data-df="menu" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-df-menu hidden><button class="kmenu-item" data-g="5" type="button" data-df="again" role="menuitem">Request again</button></div></span>' : '') +
        '<dl class="ovfacts"><div><dt>State</dt><dd>Received ' + esc(day(f.submitted_at)) + '</dd></div>' + dfRef(f) +
        /* An answer that differs from what Billing holds reads held → sent,
           as a supplier's update reads, so Use details is chosen knowing
           what it replaces (2026-10-20, DTL-1). */
        DF_ROWS.filter(function (r) { return a[r[0]]; }).map(function (r) {
          var held = String(state.client[r[0]] == null ? '' : state.client[r[0]]).trim(), sent = String(a[r[0]]).trim();
          var same = !held || held.replace(/\s+/g, ' ').toLowerCase() === sent.replace(/\s+/g, ' ').toLowerCase();
          return '<div' + (same ? '' : ' class="df-moved"') + '><dt>' + esc(r[1]) + '</dt><dd' + (r[0] === 'billing_address' ? ' class="is-pre"' : '') + '>' +
            (same ? esc(sent) : esc(held) + ' → ' + esc(sent)) + '</dd></div>';
        }).join('') +
        '<div><dt>Billing contact</dt><dd>' + esc(who) + '<br>' + esc(window.ADspaceAPI.phoneWord(a.contact_phone)) + '<br>' + esc(a.contact_email || '') + '</dd></div></dl>' +
        (work && !inC && mayPart('clients.contacts', 'work') ? '<div class="dform-foot"><button class="btn btn-sm" type="button" data-df="contact">Add as contact</button></div>' : '') +
        '<div class="msg" id="crmDfMsg"></div>';
    }
    box.hidden = false;
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(box);
    if ($('crmBillAsk') && !$('crmBillAsk').hidden) paintBillAsk();
  }
  /* The billing contact the client sent (2026-10-16; the user: the full
     name sent on the form was nowhere in the portal): found among the
     client's contacts by email, else by the number's last nine digits. */
  function dfWho(a) { return ADspaceWords.person(a.contact_salutation, a.contact_name); }
  function dfContactOf(a) {
    var em = String(a.contact_email || '').trim().toLowerCase(), ph = String(a.contact_phone || '').replace(/\D/g, '').slice(-9);
    return (state.contacts || []).filter(function (ct) {
      if (ct.archived_at) return false;
      if (em && String(ct.email || '').trim().toLowerCase() === em) return true;
      var p = String(ct.phone || '').replace(/\D/g, '').slice(-9);
      return ph.length === 9 && p === ph;
    })[0] || null;
  }
  /* The client's answers into the Billing sheet, for its own Save. */
  function useDetails(b) {
    var f = state.detForm;
    if (!f || !f.answers) return;
    if ($('crmBillSheet').hidden) openBilling(b);
    Object.keys(DF_FIELDS).forEach(function (k) {
      var el = $(DF_FIELDS[k]);
      if (el && f.answers[k]) { el.value = f.answers[k]; el.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    state.detUse = f.id;
    var ct = dfContactOf(f.answers), main = mainContact(), who = dfWho(f.answers);
    if (ct) { $('crmBillContact').value = main && ct.id === main.id ? '' : ct.id; $('crmBillContact').dispatchEvent(new Event('input', { bubbles: true })); }
    msg('crmBillMsg', ct || !who ? 'Filled from the client\'s answers. Review, then Save.'
      : 'Filled from the client\'s answers. ' + who + ' is not in Contacts: after Save, use Add as contact under Request from client.', ct || !who ? 'ok' : 'warn');
  }
  /* The Active gate's Billing sheet offers the details form (2026-10-15,
     audit CLI-6): what the team would type, the client can send. */
  function paintBillAsk() {
    var box = $('crmBillAsk'), f = state.detForm;
    if (!box) return;
    if (!mayPart('clients.billing', 'work')) { box.hidden = true; return; }
    var day = function (iso) { return window.ADspaceClock ? window.ADspaceClock.date(iso) : String(iso).slice(0, 10); };
    var words, act;
    if (f && f.answers && f.state !== 'used') { words = 'The client sent these on ' + day(f.submitted_at) + '.'; act = ['use', 'Use details']; }
    else if (f && f.state === 'open' && f.key) { words = 'The request is open until ' + day(f.expires_at) + '.'; act = ['copy', 'Copy link']; }
    else { words = 'Ask the client to fill these in.'; act = ['make', 'Create link']; }
    box.innerHTML = '<span>' + esc(words) + '</span><button class="btn btn-sm" type="button" data-ba="' + act[0] + '">' + esc(act[1]) + '</button>';
    box.hidden = false;
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(box);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#crmBillAsk [data-ba]');
    if (!b) return;
    var a = b.getAttribute('data-ba'), f = state.detForm;
    if (a === 'use') { useDetails(b); $('crmBillAsk').hidden = true; return; }
    if (a === 'copy' && f && f.key) { window.ADspaceCopy.to(b, dfUrl(f.key)); return; }
    if (a === 'make') {
      b.disabled = true;
      db.rpc('client_details_link', { p_client: state.client.id, p_reset: false }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) { b.disabled = false; msg('crmBillMsg', r.error ? r.error.message : (DF_SAID[d.error] || d.error), 'err'); return; }
        state.detForm = { id: d.id, key: d.key, state: 'open', expires_at: d.expires_at };
        paintDetForm(); paintBillAsk();
        var c = $('crmBillAsk').querySelector('[data-ba="copy"]');
        if (c) window.ADspaceCopy.to(c, dfUrl(d.key));
      }).catch(function (x) { b.disabled = false; msg('crmBillMsg', (x && x.message) || String(x), 'err'); });
    }
  });
  /* The details link in a message a colleague pastes into the client's
     WhatsApp group (2026-10-31): formal, to the billing contact, else the
     primary contact. */
  function dfMessage(url, f) {
    var c = state.client || {}, live = (state.contacts || []).filter(function (k) { return !k.archived_at; });
    var to = live.filter(function (k) { return c.bill_contact_id && k.id === c.bill_contact_id; })[0] ||
             live.filter(function (k) { return k.is_primary; })[0] || null;
    /* In Chinese where the contact prefers it (2026-11-26, review fixes S5). */
    if (to && to.lang === 'zh') {
      var dz = f && f.expires_at ? ADspaceClock.date(f.expires_at, { zh: true, named: true }) : '';
      return '尊敬的' + (to.name || '客户') + '：\n\n' +
        '请通过以下安全表格提供' + c.name + '的账单资料' + (dz ? '，表格开放至' + dz : '') + '。\n\n' +
        url + '\n\n谢谢。';
    }
    var day = f && f.expires_at ? ADspaceClock.date(f.expires_at, { named: true }) : '';
    return 'Dear ' + (to ? ADspaceWords.person(to.salutation, to.name) : 'Sir or Madam') + ',\n\n' +
      'Please provide the billing details of ' + c.name + ' through the secure form below' + (day ? ', which is open until ' + day : '') + '.\n\n' +
      url + '\n\nThank you.';
  }
  function dfLink(reset, btn) {
    if (btn) btn.disabled = true;
    db.rpc('client_details_link', { p_client: state.client.id, p_reset: Boolean(reset) }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        msg('crmDfMsg', r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message) : (DF_SAID[d.error] || d.error), 'err');
        if (btn) btn.disabled = false; return;
      }
      state.detForm = { id: d.id, key: d.key, state: 'open', expires_at: d.expires_at };
      paintDetForm();
      msg('crmDfMsg', reset ? 'Link reset. The earlier link no longer opens.' : 'Link created.', 'ok');
    }).catch(function (e) { msg('crmDfMsg', (e && e.message) || String(e), 'err'); if (btn) btn.disabled = false; });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#crmDetForm [data-df]');
    var box = $('crmDetForm');
    if (!b) { if (box && !e.target.closest('#crmDetForm .dform-acts')) Array.prototype.forEach.call(box.querySelectorAll('[data-df-menu]'), function (m) { m.hidden = true; }); return; }
    var a = b.getAttribute('data-df'), f = state.detForm;
    if (a === 'make') { dfLink(false, b); return; }
    if (a === 'menu') {
      var m = box.querySelector('[data-df-menu]'); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden));
      if (!m.hidden) window.ADspaceMenu.place(b, m);
      return;
    }
    if (a === 'reset') {
      box.querySelector('[data-df-menu]').hidden = true;
      window.ADspaceConfirm.ask({ title: 'Reset link?', body: 'The current link will stop working, and a new link will be created.', go: 'Reset link', tone: 'warn' },
        function () { dfLink(true); });
      return;
    }
    /* Close link (2026-10-31): the link sent stops opening and no new one
       is made; Create link makes one again. */
    if (a === 'close') {
      box.querySelector('[data-df-menu]').hidden = true;
      var cid = state.client.id;
      window.ADspaceConfirm.ask({ title: 'Close link?', body: 'The link sent will stop working. A new link can be created later.', go: 'Close link', tone: 'warn', wait: true },
        function () {
          return db.rpc('client_details_close', { p_client: cid }).then(function (r) {
            var d = r.data || {};
            if (r.error || d.error) {
              return r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message)
                : (DF_SAID[d.error] || d.error);
            }
            if (state.detForm && state.client && state.client.id === cid) {
              state.detForm = { id: state.detForm.id, state: 'expired', created_at: state.detForm.created_at, expires_at: new Date().toISOString() };
              paintDetForm();
              msg('crmDfMsg', 'Link closed.', 'ok');
            }
            return '';
          }).catch(function (x) { return (x && x.message) || String(x); });
        });
      return;
    }
    if (a === 'copy') { window.ADspaceCopy.to(b, $('crmDfLink').value); return; }
    if (a === 'copymsg') { window.ADspaceAdmin.waCopyAsk({ words: dfMessage($('crmDfLink').value, f), note: { purpose: 'details_form', client: state.client.id } }); return; }
    if (a === 'again') {
      box.querySelector('[data-df-menu]').hidden = true;
      window.ADspaceConfirm.ask({ title: 'Request again?',
        body: 'The answers received will be set aside, and a new link will be created for the client to answer again.', go: 'Request again', tone: 'warn' },
        function () { dfLink(false); });
      return;
    }
    if (a === 'use' && f && f.answers) { useDetails(b); return; }
    if (a === 'contact' && f && f.answers) {
      showPane('contacts'); pushUrl();
      openContact(null);
      $('ctSalutation').value = f.answers.contact_salutation || '';
      $('ctName').value = f.answers.contact_name || '';
      $('ctRole').value = 'Billing';
      $('ctPhone').value = f.answers.contact_phone || '';
      $('ctEmail').value = f.answers.contact_email || '';
      $('ctPrimary').checked = false;
      state.dfContact = f.id;
    }
  });

  /* The content brief (2026-10-10; the user, 2026-10-09: "content not
     interesting"): read first on the Brand pane, edited in the Brand
     profile, kept as one object on the client, and read by Write with AI
     for captions and scripts. */
  var BRIEF = [['crmBrAudience', 'audience', 'Audience'], ['crmBrPains', 'pains', 'Pain points'],
    ['crmBrPillars', 'pillars', 'Content pillars'], ['crmBrTone', 'tone', 'Tone of voice'],
    ['crmBrAvoid', 'avoid', 'Topics and words to avoid'], ['crmBrRivals', 'competitors', 'Competitors'],
    ['crmBrHooks', 'hooks', 'Proven hooks']];
  function briefOf(c) { return (c && c.brief && typeof c.brief === 'object') ? c.brief : {}; }
  /* THE BRAND TAB IN WORKING ORDER (2026-11-22; the user approved the
     restructure): Brand profile, Social accounts, Brand analysis, Content
     brief, then White label, each a part of its own with its own short
     Edit, the way Services runs Quotations and Service lines. Every stored
     key stays where it was; only where it is read and edited moves. */
  function brandWork(c) { return bandMay((c && c.stage) || 'lead', 'work') && mayPart('clients.brand', 'work'); }
  function bpFacts(rows) {
    return '<dl class="ovfacts">' + rows.map(function (r) {
      var dd = r[1] ? '<dd' + (r[2] ? ' class="is-pre"' : '') + '>' + r[1] + '</dd>' : '<dd class="is-empty">—</dd>';
      return '<div><dt>' + esc(r[0]) + '</dt>' + dd + '</div>';
    }).join('') + '</dl>';
  }
  function bpHead(title, acts, after) {
    return '<div class="viewhead"><span class="headmark"><h2>' + esc(title) + '</h2>' + (after || '') + '</span>' + (acts || '') + '</div>';
  }
  function bpEdit(mode, label, id) {
    return '<button class="btn btn-sm" type="button" data-bp="' + mode + '"' + (id ? ' id="' + id + '"' : '') +
      (label ? ' aria-label="' + esc(label) + '"' : '') + '>' + PEN + 'Edit</button>';
  }
  function paintBrandRead(c) {
    var box = $('crmBrandRead');
    if (!box) return;
    var work = brandWork(c);
    var site = c.website ? '<a class="plink" href="' + esc(/^https?:/i.test(c.website) ? c.website : 'https://' + c.website) +
      '" target="_blank" rel="noopener">' + esc(c.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')) + '</a>' : '';
    var logo = c.logo_url ? '<span class="readlogo"><img src="' + esc(c.logo_url) + '" alt="" onerror="this.remove()"></span>Set' : '';
    var wlShown = Boolean(c.white_label) || mayPart('reports.whitelabel', 'work');
    box.innerHTML =
      '<section class="rec-part bp-part" id="crmBrandProfile">' +
        bpHead('Brand profile', work ? bpEdit('profile', 'Edit Brand profile', 'crmBrandEdit') : '') +
        '<div class="bp-body">' + bpFacts([['Logo', logo], ['Website', site],
          ['Office phone', c.phone ? esc(window.ADspaceAPI.phoneWord(c.phone)) : '']]) + '</div></section>' +
      '<section class="rec-part bp-part meta-links" id="crmMetaRead">' +
        bpHead('Social accounts', work ? '<button class="btn btn-sm" type="button" data-a="meta">' + PEN + 'Edit Meta accounts</button>' : '') +
        '<p class="msg" id="crmSocialMsg"></p><div class="bp-body" data-m="list"></div></section>' +
      '<section class="rec-part bp-part ba" id="crmAnalysis">' +
        bpHead('Brand analysis', '<span class="ba-acts" data-m="acts"></span>') +
        '<p class="msg capmsg" id="crmAnalysisMsg"></p><div class="bp-body" data-m="body"></div></section>' +
      '<section class="rec-part bp-part" id="crmBrandBrief">' + bpHead('Content brief') +
        '<div class="bp-body" data-m="body"></div></section>' +
      (wlShown ? '<section class="rec-part bp-part wl-brands" id="crmWlBrands"></section>' : '');
    paintSocial(c);
    paintBrief(c);
    if (wlShown) paintWlPart(c);
    loadMeta(c);
    loadAnalysis(c);
    paintReady(c);
    var me0 = $('crmMetaRead').querySelector('[data-a="meta"]');
    if (me0) me0.addEventListener('click', function () { metaSheet(c, null, this); });
  }
  /* Social accounts: a row a platform, the handle the mockups and drafts
     read, and for Instagram and Facebook the account linked in Meta beside
     it; then the ad accounts. A handle is changed in place by its pen. */
  function paintSocial(c) {
    var host = $('crmMetaRead');
    if (!host || state.client !== c) return;
    var list = host.querySelector('[data-m="list"]');
    var work = brandWork(c), metaRead = metaFor === c.id;
    var own = (metaRead && metaLinks.filter(function (l) { return !l.brand_id; })[0]) || {};
    var names = function (v) { return (Array.isArray(v) ? v : v ? [v] : []).map(function (x) { return esc(x.name); }).join(', '); };
    var pen = function (k, label) {
      return work ? '<button class="tl-pen" type="button" data-bp="handle" data-k="' + k + '" aria-label="Edit ' + esc(label) + '">' + PEN + '</button>' : '';
    };
    var row = function (k, label, linked) {
      var v = c[k];
      var val = v ? (k === 'handle_xhs' ? esc(v) : '<a class="plink" href="' + esc(profileUrl(k, v)) + '" target="_blank" rel="noopener">' + esc(v) + '</a>') : '—';
      return '<div><dt>' + esc(label) + '</dt><dd class="mfield' + (v ? '' : ' is-empty') + '"><span class="mval"><span class="bs-val" data-v="' + k + '">' + val + '</span>' +
        (linked ? '<span class="bs-meta">Linked in Meta: ' + linked + '</span>' : linked === '' && metaRead ? '<span class="bs-meta">Not linked in Meta. The handle is typed by hand.</span>' : '') +
        '</span>' + pen(k, label) + '</dd></div>';
    };
    list.innerHTML = '<dl class="ovfacts bs-facts">' +
      row('handle_ig', 'Instagram', names(own.instagram)) + row('handle_fb', 'Facebook', names(own.page)) +
      row('handle_tiktok', 'TikTok') + row('handle_xhs', 'rednote') +
      '<div><dt>Ad accounts</dt>' + (names(own.ad_accounts) ? '<dd>' + names(own.ad_accounts) + '</dd>' : '<dd class="is-empty">—</dd>') + '</div></dl>';
  }
  function saveHandle(c, k, v) {
    var h = HANDLES.filter(function (x) { return x[0] === k; })[0];
    var was = {}, patch = {};
    was[k] = c[k] || null; patch[k] = v || null;
    if (was[k] === patch[k]) { paintSocial(c); return; }
    writeClient(c.id, patch).then(function (r) {
      if (r.error) { msg('crmSocialMsg', /brand-columns/.test(r.error.message || '') ? 'You do not have permission to change this client\'s Brand. Please ask an admin.' : r.error.message, 'err'); paintSocial(c); return; }
      if (!(r.data || []).length) { msg('crmSocialMsg', 'Not saved. The database refused the request.', 'err'); paintSocial(c); return; }
      c[k] = patch[k];
      log('client.brand', c, changed(was, patch, [[k, h[1]]]));
      if (state.client !== c) return;
      paintSocial(c); paintLinks(c); railDone(c);
      msg('crmSocialMsg', 'Saved.', 'ok');
    }).catch(function (e) { msg('crmSocialMsg', 'Not saved. ' + ADspaceWords.en.offline, 'err'); paintSocial(c); });
  }
  /* The content brief, read in its two parts, each with its own Edit. A
     part an analysis wrote says which version, worked out each time from
     the confirmed versions as `brand_analysis_confirm` fills it; a part
     typed by a colleague says nothing. */
  var BRIEF_PARTS = { audience: ['audience', 'pains', 'pillars'], voice: ['tone', 'avoid', 'competitors', 'hooks'] };
  function briefFromAnalysis(a, k) {
    a = a || {};
    var arr = function (x) { return Array.isArray(x) ? x : []; };
    var t = function (x) { return String(x == null ? '' : x).trim(); };
    var v = '';
    if (k === 'audience') v = t(a.brief && a.brief.audience) || arr(a.audiences).map(function (s) { return t([s && s.name, s && s.who].filter(function (x) { return x != null && x !== ''; }).join(': ')); }).join('\n');
    else if (k === 'pains') v = t(a.brief && a.brief.pains) || arr(a.audiences).filter(function (s) { return t(s && s.pains); }).map(function (s) { return t(s.pains); }).join('\n');
    else if (k === 'pillars') v = (arr(a.brief && a.brief.pillars).length ? a.brief.pillars : arr(a.content && a.content.pillars)).map(t).join('\n');
    else if (k === 'tone') v = t(a.brief && a.brief.tone);
    else if (k === 'competitors') v = arr(a.positioning && a.positioning.competitors).map(t).join(', ');
    return t(v).slice(0, 1000);
  }
  function briefSource(c, k) {
    if (ba.id !== c.id || !ba.versions) return '';
    var now = String(briefOf(c)[k] || '').trim();
    if (!now) return '';
    var v = ba.versions.filter(function (x) { return x.confirmed_at && briefFromAnalysis(x.analysis, k) === now; })[0];
    return v ? 'From Brand analysis, version ' + v.version : '';
  }
  function paintBrief(c) {
    var host = $('crmBrandBrief');
    if (!host || state.client !== c) return;
    var work = brandWork(c), b = briefOf(c);
    var rows = function (keys) {
      return keys.map(function (k) {
        var f = BRIEF.filter(function (x) { return x[1] === k; })[0], src = briefSource(c, k);
        return [f[2], b[k] ? esc(b[k]) + (src ? '<span class="bp-src">' + esc(src) + '</span>' : '') : '', true];
      });
    };
    var group = function (mode, title, list) {
      return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">' + esc(title) + '</h4>' +
        (work ? bpEdit(mode, 'Edit ' + title) : '') + '</div>' + bpFacts(list) + '</section>';
    };
    host.querySelector('[data-m="body"]').innerHTML =
      group('audience', 'Audience and pillars', rows(BRIEF_PARTS.audience)) +
      group('voice', 'Voice and references', rows(BRIEF_PARTS.voice).concat([['Other notes', c.brand_notes ? esc(c.brand_notes) : '', true]]));
  }
  /* White label (2026-10-07; a part of its own since 2026-11-22): the switch
     acts at the press with Undo; turned on with no wide logo it opens the
     sheet, since the reports need the logo. */
  function paintWlPart(c) {
    var host = $('crmWlBrands');
    if (!host || state.client !== c) return;
    var can = mayPart('reports.whitelabel', 'work') && bandMay(c.stage || 'lead', 'work');
    var on = Boolean(c.white_label);
    var sw = can ? '<button class="switch" type="button" role="switch" id="crmWlSwitch" data-bp="wl-switch" aria-checked="' + String(on) +
      '" aria-label="White label"></button>' : '';
    host.innerHTML = bpHead('White label', sw) + '<p class="msg" id="crmWlMsg"></p>' +
      '<div class="bp-body">' + (can ? '' : bpFacts([['White label', on ? 'On' : 'Off']])) +
      (on || c.report_logo ? '<dl class="ovfacts"><div><dt>Wide logo</dt><dd class="mfield"><span class="mval">' +
        (c.report_logo ? '<span class="widelogo is-read"><img src="' + esc(c.report_logo) + '" alt="Wide logo"></span>' : '<span class="is-missing">Required</span>') + '</span>' +
        (can ? '<button class="tl-pen" type="button" data-bp="wl" aria-label="Edit Wide logo">' + PEN + '</button>' : '') + '</dd></div>' +
        (on ? '<div><dt>Brands</dt><dd data-m="list"></dd></div>' : '') + '</dl>' : '') + '</div>';
    if (on) loadBrands(c);
  }
  function setWl(c, on) {
    var was = { white_label: Boolean(c.white_label) }, patch = { white_label: on };
    var sw = $('crmWlSwitch');
    if (sw) { sw.setAttribute('aria-checked', String(on)); sw.disabled = true; }
    return writeClient(c.id, patch).then(function (r) {
      if (r.error || !(r.data || []).length) {
        paintWlPart(c);
        msg('crmWlMsg', r.error ? (/denied|whitelabel|white_label/i.test(r.error.message || '') ? 'You do not have permission to change white label settings. Please ask an admin.' : r.error.message) : 'Not saved. The database refused the request.', 'err');
        return false;
      }
      c.white_label = on;
      log('client.brand', c, 'White label: ' + (was.white_label ? 'On → Off' : 'Off → On'));
      if (state.client === c) paintWlPart(c);
      return true;
    }).catch(function (e) { paintWlPart(c); msg('crmWlMsg', 'Not saved. ' + ADspaceWords.en.offline, 'err'); return false; });
  }
  function pressWl(c) {
    var on = !c.white_label;
    if (on && !c.report_logo) { openBrandSheet('wl', $('crmWlSwitch'), true); return; }
    setWl(c, on).then(function (ok) {
      if (!ok || state.client !== c) return;
      undoBar(on ? 'Turned on.' : 'Turned off.', function () { setWl(c, !on); }, $('crmWlMsg'));
    });
  }
  /* Write with AI reads the brief's Audience, Content pillars and Tone of
     voice and a confirmed Brand analysis (`ai_brand_ready`); the tab says
     once whether they are all held, from what it has already read. */
  function paintReady(c) {
    var el = $('crmBrandReady');
    if (!el || state.client !== c) return;
    var ai = !(window.ADspaceAdmin && window.ADspaceAdmin.may) || window.ADspaceAdmin.may('use.ai');
    if (!ai || ba.id !== c.id || !ba.versions) { el.hidden = true; return; }
    var b = briefOf(c), need = [];
    [['audience', 'Audience'], ['pillars', 'Content pillars'], ['tone', 'Tone of voice']].forEach(function (x) {
      if (!String(b[x[0]] || '').trim()) need.push(x[1]);
    });
    if (!ba.versions.some(function (x) { return x.confirmed_at; })) need.push('a confirmed Brand analysis');
    el.hidden = false;
    el.innerHTML = need.length
      ? '<span class="chip-state is-warn">Write with AI not ready</span><span class="brand-ready-miss">Still needed: ' +
        esc(need.length < 2 ? need[0] : need.slice(0, -1).join(', ') + ' and ' + need[need.length - 1]) + '.</span>'
      : '<span class="chip-state is-ok">Write with AI ready</span>';
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#crmBrandRead [data-bp]');
    var c = state.client;
    if (!t || !c) return;
    var a = t.getAttribute('data-bp');
    if (a === 'profile' || a === 'audience' || a === 'voice' || a === 'wl') { openBrandSheet(a, t); return; }
    if (a === 'wl-switch') { pressWl(c); return; }
    if (a === 'handle') {
      var k = t.getAttribute('data-k'), h = HANDLES.filter(function (x) { return x[0] === k; })[0];
      var host = t.parentNode.querySelector('.bs-val[data-v="' + k + '"]');
      if (host && !c[k]) host.textContent = '';
      if (!h || !host) return;
      msg('crmSocialMsg', '');
      window.ADspaceAsk.rename(host, t, { value: c[k] || '', label: h[1], saveLabel: 'Save ' + h[1], allowEmpty: true, max: 120,
        save: function (v) { saveHandle(c, k, v); } });
    }
  });
  /* The brands a white-label client is serviced for (2026-10-07): each its
     own report a month, picked on New report and in a report's White label.
     Added, renamed, stood down and removed here; deleted where no report
     names it. */
  var brandSeq = 0;
  function loadBrands(c) {
    var host = $('crmWlBrands');
    if (!host) return;
    var list = host.querySelector('[data-m="list"]'), seq = ++brandSeq;
    var can = mayPart('reports.whitelabel', 'work'), canMeta = mayPart('clients.brand', 'work');
    db.rpc('client_brands_list', { p_client: c.id }).then(function (q) {
      if (seq !== brandSeq || state.client !== c) return;
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) { list.innerHTML = '<p class="msg err">Brands could not be loaded.</p>'; return; }
      var bs = (d.brands || []).filter(function (b) { return !b.removed; });
      list.innerHTML = (bs.length ? '' : '<p class="wl-none">No brands.</p>');
      bs.forEach(function (b) {
        var row = document.createElement('div');
        row.className = 'wl-brand' + (b.active ? '' : ' is-off');
        /* The agency's own mark: any key but the partner's (the one stored
           before 2026-11-28 too). */
        var own = !!b.logo && b.logo !== 'partner';
        row.innerHTML = '<span class="wl-brand-name">' + esc(b.name) + (own ? '<span class="chip">' + AGENCY.trading_name + ' logo</span>' : '') +
          (b.active ? '' : '<span class="chip is-off">Inactive</span>') + '</span>' +
          (can || canMeta ? '<span class="team-act">' +
            '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" data-menu hidden>' +
              (can ? '<button class="kmenu-item" data-g="2" data-a="rename" type="button" role="menuitem">Rename</button>' : '') +
              (canMeta ? '<button class="kmenu-item" data-g="2" data-a="meta" data-gate="meta" type="button" role="menuitem">Edit Meta accounts</button>' : '') +
              (can ? '<button class="kmenu-item" data-g="2" data-a="logo" type="button" role="menuitem">' + (own ? 'Use ' + esc(c.name) + ' logo' : 'Use ' + AGENCY.trading_name + ' logo') + '</button>' +
              '<button class="kmenu-item" data-g="5" data-a="state" type="button" role="menuitem">' + (b.active ? 'Set inactive' : 'Set active') + '</button>' +
              /* Remove hides the brand and keeps its reports; Delete is for
                 a brand no report names (EVERY RECORD HAS ITS MENU). */
              '<button class="kmenu-item is-danger" data-g="6" data-a="remove" type="button" role="menuitem">Remove</button>' +
              '<button class="kmenu-item is-danger" data-g="6" data-a="delete" data-need="reports.whitelabel:manage" type="button" role="menuitem">Delete</button>' : '') +
            '</div></span>' : '');
        list.appendChild(row);
        if (!can && !canMeta) return;
        wireMenu(row);
        var mItem = row.querySelector('[data-a="meta"]');
        if (mItem) mItem.addEventListener('click', function () { metaSheet(c, b, row.querySelector('[data-a="menu"]')); });
        if (!can) return;
        row.querySelector('[data-a="rename"]').addEventListener('click', function () { brandAsk(c, b); });
        /* Whose mark heads the brand's reports (2026-10-07); reversible, so
           it never asks. A published version keeps the mark it went out with. */
        row.querySelector('[data-a="logo"]').addEventListener('click', function () {
          db.rpc('client_brand_logo', { p_id: b.id, p_logo: own ? 'partner' : 'agency' }).then(function (q) {
            var d = (q && q.data) || {};
            if ((q && q.error) || d.error) {
              msg('crmBrandNote', d.error === 'denied' ? 'You do not have permission to change white label settings. Please ask an admin.' : ((q && q.error && q.error.message) || 'Not saved.'), 'err');
              return;
            }
            msg('crmBrandNote', 'Saved.', 'ok');
            loadBrands(c);
          }).catch(function (e) { msg('crmBrandNote', (e && e.message) || 'Not saved.', 'err'); });
        });
        row.querySelector('[data-a="state"]').addEventListener('click', function () {
          var go = function () { saveBrand(c, b, b.name, !b.active); };
          if (!b.active) { go(); return; }
          window.ADspaceConfirm.ask({ title: 'Set ' + b.name + ' inactive?', body: 'It will no longer be offered for new reports. Its reports are kept.', go: 'Set inactive', tone: 'warn' }, go);
        });
        row.querySelector('[data-a="remove"]').addEventListener('click', function () { brandRemove(c, b, false); });
        row.querySelector('[data-a="delete"]').addEventListener('click', function () { brandDelete(c, b); });
      });
      if (can) {
        var add = document.createElement('button');
        add.type = 'button'; add.className = 'btn btn-sm wl-add'; add.id = 'crmWlAdd';
        add.innerHTML = PLUS_ICON + 'Add brand';
        add.addEventListener('click', function () { brandAsk(c, null); });
        list.appendChild(add);
      }
    }).catch(function () { if (seq === brandSeq) list.innerHTML = '<p class="msg err">Brands could not be loaded.</p>'; });
  }
  var BRAND_SAID = {
    denied: 'You do not have permission to change white label settings. Please ask an admin.',
    'not-found': 'This brand no longer exists.',
    taken: 'A brand of this name already exists.',
    mismatch: 'The name does not match.'
  };
  function brandSaid(q, d) {
    if (q && q.error) return /function|schema cache/i.test(q.error.message || '') ? window.ADspaceWords.line.notYet : (q.error.message || 'Not saved.');
    if (d.error === 'in-use') return 'This brand is used in ' + (d.reports === 1 ? '1 report' : d.reports + ' reports') + ', so it cannot be deleted. Remove it instead.';
    return BRAND_SAID[d.error] || 'Not saved. Please try again.';
  }
  /* Remove hides the brand from the record and New report; its reports keep
     it. The way back is drawn where it went. */
  function brandRemove(c, b, back) {
    db.rpc('client_brand_remove', { p_id: b.id, p_restore: back }).then(function (q) {
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) { msg('crmBrandNote', brandSaid(q, d), 'err'); return; }
      msg('crmBrandNote', '');
      loadBrands(c);
      var host = $('crmWlBrands') && $('crmWlBrands').querySelector('[data-m="list"]');
      if (!back && host) window.ADspaceAdmin.undoHere(b.name + ' removed.', function () { brandRemove(c, b, true); }, host);
    }).catch(function (e) { msg('crmBrandNote', (e && e.message) || 'Not saved.', 'err'); });
  }
  function brandDelete(c, b) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: b.name + ' and its Meta accounts will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true,
      fields: [{ name: 'name', label: 'Type the brand name to confirm', placeholder: b.name, match: String(b.name || '').trim(),
        need: 'Type the brand name to confirm.', mismatch: 'The name does not match.' }]
    }, function (v) {
      return db.rpc('client_brand_delete', { p_id: b.id, p_name: v.name }).then(function (q) {
        var d = (q && q.data) || {};
        if ((q && q.error) || d.error) return brandSaid(q, d);
        msg('crmBrandNote', 'Deleted.', 'ok');
        loadBrands(c);
        return '';
      });
    });
  }
  /* META (2026-10-08): the ad accounts, Page and Instagram account a
     client's reports are read from by Import from Meta, picked from what
     the agency's system user can see (the `meta-import` function), never typed.
     A white-label client's brands each link their own, from the brand's ⋯
     (Meta accounts), read in that sheet. */
  var metaSeq = 0, metaSheetSeq = 0, metaLinks = [], metaFor = null;
  function loadMeta(c) {
    var host = $('crmMetaRead');
    if (!host) return;
    var list = host.querySelector('[data-m="list"]'), seq = ++metaSeq;
    db.rpc('meta_links_list', { p_client: c.id }).then(function (q) {
      if (seq !== metaSeq || state.client !== c) return;
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) {
        metaLinks = []; metaFor = null;
        list.innerHTML = '<p class="msg err">' + ((q && q.error && /function|schema cache/i.test(q.error.message)) ? 'This feature is not available yet. Please contact an admin.' : 'The Meta accounts could not be loaded.') + '</p>';
        return;
      }
      metaLinks = d.links || [];
      metaFor = c.id;
      paintSocial(c);
    }).catch(function () { if (seq === metaSeq) list.innerHTML = '<p class="msg err">The Meta accounts could not be loaded.</p>'; });
  }
  /* BRAND ANALYSIS (2026-10-10; the user: "deep analysis of this clients
     … brand part, target audiences, SWOTs, advantages disadvantages, ads
     targetting"). Run by any colleague who sees the client, through
     `brand-analysis`: the record, its reports, post results, Meta where
     linked and web research on the brand and its competitors. Each run is
     the next version, read first here; it is a draft until a colleague
     declares it read and confirmed, and only a confirmed one is read by
     Write with AI. Read once a client; a repaint draws from what was read. */
  var ba = { id: null, versions: null, failed: false, show: null, seq: 0, running: null };
  var BA_SAID = {
    'needs-update': 'This feature is not available yet. Please contact an admin.',
    'ai-not-set-up': 'Write with AI is not set up yet. Please contact an admin.',
    'ai-key': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-busy': 'The AI service is busy. Try again in a minute.',
    'ai-credit': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-model': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-slow': 'The analysis took too long. Try again.',
    'ai-failed': 'No analysis came back. Try again.',
    'ai-incomplete': 'No analysis came back. Try again.',
    denied: 'You do not have access to this client\'s Brand. Please ask an admin.',
    'client-scope': 'You do not have access to this client. Please ask an admin.',
    'not-found': 'This analysis no longer exists. Refresh the page.',
    'in-use': 'Write with AI reads this confirmed version. Confirm a later version, or withdraw this confirmation, then delete it.',
    'no-source': 'Add the website, an Instagram or Facebook handle, or link Meta accounts first.',
    ambiguous: 'More than one brand matches this client. Run the analysis again and choose the brand.'
  };
  function baDay(iso) { return iso ? niceDate(ADspaceClock.day(iso)) : ''; }
  function baClock(iso) { return iso ? ADspaceClock.clock(iso) : ''; }
  function baLimit(d) {
    d = d || {};
    if (d.scope === 'stopped' || d.limit === 0) return 'Brand analyses are turned off for you. Please ask an admin to turn them on.';
    var n = d.limit || 3;
    return 'You have used your ' + n + (n === 1 ? ' analysis' : ' analyses') + ' for today.' + (d.next ? ' Resets at ' + baClock(d.next) + '.' : '');
  }
  function baSaid(e) {
    var m = String((e && e.message) || '');
    if (m === 'ai-limit') return baLimit(e.d);
    if (BA_SAID[m]) return BA_SAID[m];
    if (/function .* does not exist|schema cache|PGRST20[25]/i.test(m)) return BA_SAID['needs-update'];
    return BA_SAID['ai-failed'];
  }
  function baKeep(key, v) {
    try {
      if (v === undefined) return localStorage.getItem(key) || '';
      if (v) localStorage.setItem(key, v); else localStorage.removeItem(key);
    } catch (e) {}
    return '';
  }
  function baList(items) {
    items = (items || []).filter(Boolean);
    return items.length ? '<ul class="ba-list">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '';
  }
  function baFacts(rows) {
    return '<dl class="ovfacts">' + rows.map(function (r) {
      return '<div><dt>' + esc(r[0]) + '</dt>' + (r[1] ? '<dd>' + r[1] + '</dd>' : '<dd class="is-empty">—</dd>') + '</div>';
    }).join('') + '</dl>';
  }
  /* Each section of an analysis is a fold (2026-10-22, CLI-11; the user:
     "Fix all"): its title over the line it is read for, shut until opened,
     a section opened remembered for that client (`ADspaceGroup`, route
     `brand-analysis`). A draft opens Brand positioning by itself, so
     Confirm is read against it. The head (State, Version, Read from) stays
     open. */
  var baCtx = { client: null, draft: false };
  var BA_CHEV = window.ADspaceIcons.glyph('chevron', 'ba-fold-chev');
  function baKey(title) { return String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function baN(n, one, many) { n = n || 0; return n ? n + ' ' + (n === 1 ? one : (many || one + 's')) : ''; }
  function baFold(title, summary, inner) {
    var key = baKey(title), GRP = window.ADspaceGroup;
    var dflt = !(baCtx.draft && key === 'brand-positioning');
    var shut = GRP && baCtx.client ? GRP.shut('brand-analysis', baCtx.client + ':' + key, dflt) : dflt;
    var id = 'baf-' + key;
    return '<div class="ba-sec ba-fold' + (shut ? '' : ' is-open') + '" data-fold="' + esc(key) + '">' +
      '<button class="ba-fold-head" type="button" data-a="ba-fold" aria-expanded="' + String(!shut) + '" aria-controls="' + id + '">' +
        '<span class="ba-fold-t"><span class="fsec-h">' + esc(title) + '</span>' +
        (summary ? '<span class="ba-fold-sum">' + esc(summary) + '</span>' : '') + '</span>' + BA_CHEV + '</button>' +
      '<div class="ba-fold-body" id="' + id + '"><div class="ba-fold-in">' + inner + '</div></div></div>';
  }
  function baSec(title, rows, summary) { return baFold(title, summary, baFacts(rows)); }
  /* The client analysis playbook's sections (2026-10-15): drawn only for a
     version that holds them, so an earlier version reads as it was. */
  var BA_LABEL = { official: 'Official', listing: 'Listing', third_party: 'Third party' };
  var BA_KIND = { direct: 'Direct', indirect: 'Indirect', legacy: 'Legacy', disruptor: 'Disruptor' };
  var BA_WHEN = { first: 'First', next: 'Next', later: 'Later' };
  function baMap(map) {
    return '<ul class="ba-list">' + map.map(function (x) {
      return '<li><span class="ba-name">' + esc(x.name) + ' <span class="chip">' + esc(BA_KIND[x.kind] || x.kind) + '</span></span>' + esc(x.note || '') + '</li>';
    }).join('') + '</ul>';
  }
  function baPlaybook(a) {
    var e = a.entity || {}, f = a.fit || {}, out = '';
    var facts = a.facts || [];
    if (e.name || facts.length) {
      out += baSec('Business', [['Business name', esc(e.name || '')]]
        .concat(e.parent ? [['Parent group', esc(e.parent)]] : [])
        .concat(e.place ? [['Where', esc(e.place)]] : [])
        .concat(facts.length ? [['Facts', '<ul class="ba-list ba-facts">' + facts.map(function (x) {
          return '<li>' + esc(x.fact) + ' <span class="chip">' + esc(BA_LABEL[x.label] || 'Third party') + '</span>' +
            (x.confirm ? ' <span class="chip-state is-warn">To confirm</span>' : '') + '</li>';
        }).join('') + '</ul>']] : []), [e.name, baN(facts.length, 'fact')].filter(Boolean).join(' · '));
    }
    if ((a.works || []).length || (a.weak || []).length) {
      out += baSec('Strengths and weaknesses', [['Strengths', baList(a.works)], ['Weaknesses', baList(a.weak)]],
        [baN((a.works || []).length, 'strength'), baN((a.weak || []).length, 'weakness', 'weaknesses')].filter(Boolean).join(' · '));
    }
    if ((f.channels || []).length || f.angle) {
      out += baSec('Where ' + AGENCY.trading_name + ' fits', [['Channels', (f.channels || []).length ? '<ul class="ba-list">' + f.channels.map(function (x) {
          return '<li><span class="ba-name">' + esc(x.channel) + ' <span class="chip">' + esc(BA_WHEN[x.priority] || x.priority) + '</span></span>' + esc(x.why || '') + '</li>';
        }).join('') + '</ul>' : ''],
        ['Fixes before paid advertising', baList(f.fix_first)], ['Commercial angle', esc(f.angle || '')]],
        [baN((f.channels || []).length, 'channel'), baN((f.fix_first || []).length, 'fix', 'fixes')].filter(Boolean).join(' · '));
    }
    return out;
  }
  function baRead(b) {
    b = b || {};
    var bits = [];
    var n = function (v, one, many) { return typeof v === 'number' && v > 0 ? v + ' ' + (v === 1 ? one : many) : ''; };
    bits.push(n(b.reports, 'report', 'reports'), n(b.post_results, 'post result', 'post results'),
      typeof b.quotation === 'string' && b.quotation ? 'Quotation ' + b.quotation : '',
      n(b.review_notes, 'change request', 'change requests'), n(b.approved_captions, 'approved caption', 'approved captions'),
      n(b.calls, 'call or visit note', 'call and visit notes'));
    var m = b.meta && typeof b.meta === 'object' ? b.meta : {};
    bits.push(n(m.instagram, 'Instagram post', 'Instagram posts'), n(m.facebook, 'Facebook post', 'Facebook posts'),
      m.followers ? 'Instagram followers' : '', n(m.ads, 'ad objective', 'ad objectives'), n(b.web_searches, 'web search', 'web searches'));
    return bits.filter(Boolean).map(function (x) { return '<span class="ba-part">' + esc(x) + '</span>'; }).join(' · ');
  }
  /* What the run was told or worked out (2026-11-22): the monthly ad
     budget, the objective and the ad account, each worked-out one named so. */
  var BA_OBJ = { enquiries: 'Enquiries (lead form)', messages: 'Messages (WhatsApp)', traffic: 'Website visits or sales', awareness: 'Awareness' };
  function baPlan(b) {
    var i = b && b.inputs;
    if (!i) return '';
    var d = i.derived || [];
    var from = function (k, w) { return d.indexOf(k) > -1 ? ' (' + w + ')' : ''; };
    return [i.budget ? MON.money(Number(i.budget)) + ' per month' + from('budget', 'from the quotation') : '',
      BA_OBJ[i.objective] ? BA_OBJ[i.objective] + from('objective', 'from the ad accounts') : '',
      i.account ? (i.account === 'mature' ? 'Mature ad account' : 'New ad account') + from('account', 'from the ad accounts') : '']
      .filter(Boolean).map(function (x) { return '<span class="ba-part">' + esc(x) + '</span>'; }).join(' · ');
  }
  /* A version is deleted at Clients: Brand Full Access (2026-10-31), never
     the latest confirmed one: Write with AI reads it. */
  function baDeletable(v) {
    if (!v || ba.running || !mayPart('clients.brand', 'manage')) return false;
    var read = (ba.versions || []).filter(function (x) { return x.confirmed_at; })[0];
    return !read || read.id !== v.id;
  }
  function deleteAnalysis(c, v) {
    baMsg('');
    window.ADspaceConfirm.ask({
      title: 'Delete version ' + v.version + '?',
      body: 'Version ' + v.version + ' of the brand analysis will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true
    }, function () {
      return db.rpc('brand_analysis_delete', { p_id: v.id }).then(function (q) {
        var d = (q && q.data) || {};
        if ((q && q.error) || d.error) return baDelSaid(q && q.error ? q.error.message : d.error);
        ba.versions = (ba.versions || []).filter(function (x) { return x.id !== v.id; });
        ba.show = null;
        if (state.client === c) { paintAnalysis(c); baMsg('Version ' + v.version + ' deleted.', 'ok'); }
        return '';
      }).catch(function (e) { return baDelSaid((e && e.message) || String(e)); });
    });
  }
  function baDelSaid(m) {
    if (m === 'denied') return 'You do not have permission to delete a Brand analysis. Please ask an admin.';
    if (/function .* does not exist|schema cache|PGRST20[25]/i.test(m)) return BA_SAID['needs-update'];
    return BA_SAID[m] || 'Not deleted. ' + m;
  }
  function paintAnalysis(c) {
    var host = $('crmAnalysis');
    if (!host || state.client !== c) return;
    /* What the versions say moves the brief's sources and the ready line. */
    paintBrief(c); paintReady(c);
    var acts = host.querySelector('[data-m="acts"]'), body = host.querySelector('[data-m="body"]');
    var may = mayPart('clients.brand', 'view');
    var list = ba.versions || [];
    var v = list.filter(function (x) { return x.id === ba.show; })[0] || list[0] || null;
    var latest = v && v === list[0];
    var busy = ba.running === c.id;
    var AI = (window.ADspaceConfirm && window.ADspaceConfirm.ai && window.ADspaceConfirm.ai.glyph) || '';
    acts.innerHTML = !may ? '' :
      (v && !v.confirmed_at && !busy ? '<button class="btn btn-sm btn-primary" type="button" data-a="ba-confirm" id="crmAnalysisConfirm">Confirm</button>' : '') +
      '<button class="btn btn-sm" type="button" data-a="ba-run" data-gate="ai:analysis" id="crmAnalysisRun"' + (busy ? ' disabled aria-busy="true"' : '') + '>' + AI +
        (busy ? 'Running' : list.length ? 'Run again' : 'Run analysis') + '</button>' +
      (v && (v.confirmed_at || baDeletable(v)) ? '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' +
        (v.confirmed_at ? '<button class="kmenu-item" data-g="5" data-a="ba-withdraw" type="button" role="menuitem">Withdraw confirmation</button>' : '') +
        (baDeletable(v) ? '<button class="kmenu-item" data-g="6" data-a="ba-delete" type="button" role="menuitem" data-need="clients.brand:manage">Delete</button>' : '') +
        '</div></span>' : '');
    if (acts.querySelector('[data-a="menu"]')) wireMenu(acts);
    if (ba.failed) { body.innerHTML = '<p class="msg err">The brand analysis could not be loaded.</p>'; return; }
    if (!ba.versions) { body.innerHTML = '<p class="ba-none">Loading.</p>'; return; }
    if (!v) { body.innerHTML = '<p class="ba-none">Not run.</p>'; return; }
    var a = v.analysis || {}, p = a.positioning || {}, sw = a.swot || {}, ct = a.content || {}, ad = a.ads || {};
    var earlier = list.filter(function (x) { return x !== v; });
    baCtx = { client: c.id, draft: !v.confirmed_at };
    var len = function (x) { return (x || []).length; };
    body.innerHTML =
      baFacts([
        ['State', v.confirmed_at ? '<span class="chip-state is-ok">Confirmed</span>' : '<span class="chip-state is-warn">Draft</span>'],
        ['Version', esc('Version ' + v.version + ' · ' + baDay(v.created_at) + (v.by ? ' · ' + v.by : '')) +
          (latest ? '' : ' <button class="linkbtn" type="button" data-a="ba-latest">Show latest</button>')],
        ['Confirmed', v.confirmed_at ? esc(baDay(v.confirmed_at) + (v.confirmed_by ? ' · ' + v.confirmed_by : '')) : ''],
        ['Data used', baRead(v.basis)],
        ['Ad plan', baPlan(v.basis)]
      ].filter(function (r) { return (r[0] !== 'Confirmed' || v.confirmed_at) && (r[0] !== 'Ad plan' || r[1]); })) +
      (v.hypothesis ? '<p class="msg warn ba-hypo">This version was written without reports, post results or Meta figures.</p>' : '') +
      baPlaybook(a) +
      baSec('Brand positioning', [['Current position', esc(p.now || '')], ['Potential position', esc(p.could_own || '')],
        (p.map || []).length ? ['Competitors', baMap(p.map)] : ['Compared with', esc((p.competitors || []).join(', '))]],
        p.could_own ? 'Potential position: ' + p.could_own : (p.now || '')) +
      baFold('Target audiences', (a.audiences || []).map(function (s) { return s.name; }).filter(Boolean).join(' · '),
        baFacts((a.audiences || []).map(function (s) {
          return [s.name, [['Profile', s.who], ['Pain points', s.pains], ['Motivations', s.motivations], ['Platforms and times', s.reach]]
            .filter(function (x) { return x[1]; }).map(function (x) { return '<p class="ba-line"><span class="ba-k">' + esc(x[0]) + '</span>' + esc(x[1]) + '</p>'; }).join('')];
        }))) +
      baSec('SWOT', [['Strengths', baList(sw.strengths)], ['Weaknesses', baList(sw.weaknesses)],
        ['Opportunities', baList(sw.opportunities)], ['Threats', baList(sw.threats)]],
        [baN(len(sw.strengths), 'strength'), baN(len(sw.weaknesses), 'weakness', 'weaknesses'),
          baN(len(sw.opportunities), 'opportunity', 'opportunities'), baN(len(sw.threats), 'threat')].filter(Boolean).join(' · ')) +
      baSec('Content', [['What worked', baList(ct.worked)], ['What did not work', baList(ct.not_worked)],
        ['Pillars', baList(ct.pillars)], ['Formats', baList(ct.formats)]],
        [baN(len(ct.pillars), 'pillar'), baN(len(ct.formats), 'format')].filter(Boolean).join(' · ')) +
      baSec('Ad targeting', [['Objectives', baList(ad.objectives)], ['Age bands', esc((ad.ages || []).join(' · '))],
        ['Interests', esc((ad.interests || []).join(' · '))], ['Placements', esc((ad.placements || []).join(' · '))],
        ['Budget by objective', esc((ad.budget || []).map(function (x) { return x.objective + ' ' + x.share + '%'; }).join(' · '))],
        ['Test first', esc(ad.test || '')]].concat(ad.realism ? [['Budget realism', esc(ad.realism)]] : []),
        (ad.objectives || []).join(' · ')) +
      ((a.confirm || []).length ? baSec('To confirm with the client', [['Points', baList(a.confirm)]], baN(len(a.confirm), 'point')) : '') +
      (a.next_question ? baSec('Next question', [['Ask', esc(a.next_question)]], a.next_question) : '') +
      ((v.sources || []).length ? baFold('Sources', baN(v.sources.length, 'source'), '<div class="ba-sources">' + v.sources.map(function (x) {
        return /^https:\/\//i.test(x.url || '') ? '<a class="plink" href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title || x.url) + '</a>' : '';
      }).join('') + '</div>') : '') +
      (earlier.length ? baFold('Other versions', baN(earlier.length, 'earlier version'), '<div class="ba-versions">' + earlier.map(function (x) {
        return '<button class="linkbtn" type="button" data-a="ba-show" data-id="' + esc(x.id) + '">' +
          esc('Version ' + x.version + ' · ' + baDay(x.created_at) + (x.by ? ' · ' + x.by : '') + (x.confirmed_at ? ' · Confirmed' : ' · Draft')) + '</button>';
      }).join('') + '</div>') : '');
  }
  function loadAnalysis(c, force) {
    if (!$('crmAnalysis')) return;
    /* The Brand analysis is Clients: Brand's (2026-10-22). */
    $('crmAnalysis').hidden = !mayPart('clients.brand', 'view');
    if ($('crmAnalysis').hidden) return;
    if (ba.id === c.id && ba.versions && !force) { paintAnalysis(c); return; }
    if (ba.id !== c.id) { ba.versions = null; ba.show = null; }
    ba.id = c.id; ba.failed = false;
    var seq = ++ba.seq;
    paintAnalysis(c);
    db.rpc('brand_analyses_list', { p_client: c.id }).then(function (q) {
      if (seq !== ba.seq || state.client !== c) return;
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) { ba.failed = true; ba.versions = null; }
      else ba.versions = d.versions || [];
      paintAnalysis(c);
    }).catch(function () { if (seq === ba.seq) { ba.failed = true; paintAnalysis(c); } });
  }
  function baMsg(text, tone) {
    var el = $('crmAnalysisMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg capmsg' + (text ? ' ' + (tone || 'err') : '');
  }
  function runAnalysis(c, btn) {
    baMsg('');
    btn.disabled = true;
    /* No brief first (2026-10-15): the analysis writes it, from the
       website, the handles and Meta; confirming fills what is empty. */
    /* The question opens on what the portal holds (2026-11-22, the user's
       D4): this browser's last answers, else the last version's inputs,
       which the function keeps with it, else the latest quotation's monthly
       advertising budget. A refused read of quotations offers nothing. */
    Promise.all([db.rpc('ai_analysis_left'),
      db.from('quotations').select('ref, selection, status').eq('client_id', c.id).is('removed_at', null).is('merged_into', null)
        .order('issued_at', { ascending: false }).limit(5).then(function (r) {
          return (r && !r.error && (r.data || []).filter(function (x) { return x.status !== 'not_proceeding'; })[0]) || null;
        }, function () { return null; })
    ]).then(function (both) {
      var q = both[0], quote = both[1];
      btn.disabled = false;
      var left = (q && q.data) || {};
      if ((q && q.error) || left.error) { var x = new Error(q && q.error ? q.error.message : left.error); throw x; }
      if (!left.left) { baMsg(baLimit(left)); return; }
      var key = 'adspace-analysis-notes:' + c.id, ikey = 'adspace-analysis-inputs:' + c.id;
      /* What the team knows is asked up front (2026-10-15, the client
         analysis playbook), so the analysis never comes back with questions
         it could have been told; kept in this browser with the notes. */
      var was = {};
      try { was = JSON.parse(baKeep(ikey) || '{}') || {}; } catch (e0) { was = {}; }
      var lastV = (ba.id === c.id && ba.versions || [])[0];
      var kept = (lastV && lastV.basis && lastV.basis.inputs) || {};
      var said = {};
      if (!was.budget && kept.budget) { was.budget = String(kept.budget); said.budget = 'From Brand analysis, version ' + lastV.version; }
      var qb = quote && quote.selection && Array.isArray(quote.selection.ads) ? quote.selection.ads.filter(function (a) { return (a.freq || 'monthly') === 'monthly'; })
        .reduce(function (t, a) { return t + (Number(a.budget) || 0); }, 0) : 0;
      if (!was.budget && qb > 0) { was.budget = String(qb); said.budget = 'From quotation ' + quote.ref; }
      if (!was.objective && kept.objective) { was.objective = kept.objective; said.objective = 'From Brand analysis, version ' + lastV.version; }
      if (!was.account && kept.account) was.account = kept.account;
      var notesWas = baKeep(key) || (kept.notes ? String(kept.notes) : '');
      window.ADspaceConfirm.ask({
        title: 'Run analysis',
        body: 'The analysis reads the website, every social profile, the linked Meta accounts and competitors on the web, with the brief, published reports, post results, the latest quotation, the client\'s feedback on content and the last five notes of calls and visits. ' +
          left.left + (left.left === 1 ? ' analysis' : ' analyses') + ' left today.',
        go: 'Run',
        fields: [
          { name: 'budget', label: 'Monthly ad budget (' + AGENCY.currency_sign + ')', type: 'number', required: false, placeholder: 'Optional', value: was.budget || '', note: said.budget || '' },
          { name: 'objective', label: 'Objective', required: false, value: was.objective || '', note: said.objective || '',
            choices: [['', 'Not decided'], ['enquiries', 'Enquiries (lead form)'], ['messages', 'Messages (WhatsApp)'], ['traffic', 'Website visits or sales'], ['awareness', 'Awareness']] },
          { name: 'account', label: 'Ad account', required: false, value: was.account || '', seg: true,
            choices: [['', 'Not known'], ['new', 'New'], ['mature', 'Mature']] },
          { name: 'notes', label: 'Notes', rows: 4, required: false, placeholder: 'Optional', value: notesWas }],
        check: function (v) {
          var b = String(v.budget == null ? '' : v.budget).trim();
          return b && !(Number(b) > 0 && Number(b) <= 10000000) ? 'Enter a monthly ad budget above 0.' : '';
        }
      }, function (v) {
        var notes = String(v.notes || '').trim();
        var inputs = { objective: v.objective || '', budget: String(v.budget == null ? '' : v.budget).trim(), account: v.account || '' };
        baKeep(key, notes);
        baKeep(ikey, inputs.objective || inputs.budget || inputs.account ? JSON.stringify(inputs) : '');
        baInvoke(c, { client_id: c.id, notes: notes,
          inputs: { objective: inputs.objective || null, budget: inputs.budget ? Number(inputs.budget) : null, account: inputs.account || null } });
      });
    }).catch(function (e) { btn.disabled = false; baMsg(baSaid(e)); });
  }
  /* A run, and where the name matched more than one business (2026-11-22,
     the user: the analysis never guesses the brand), the candidates asked
     of the colleague, the run made again on the one chosen; the run that
     stopped there is not counted. */
  function baInvoke(c, body) {
    ba.running = c.id;
    paintAnalysis(c);
    db.functions.invoke('brand-analysis', { body: body }).then(function (res) {
      var d = res && res.data;
      if (res.error || !d || d.error || !d.analysis) { var e = new Error((d && d.error) || 'ai-failed'); e.d = d; throw e; }
      ba.running = null;
      if (ba.id === c.id && ba.versions) { ba.versions.unshift(d.analysis); ba.show = null; }
      paintAnalysis(c);
      if (ba.id !== c.id) return;
      baMsg('Written by AI. Read before confirming.', 'ok');
    }).catch(function (e) {
      ba.running = null;
      paintAnalysis(c);
      if (state.client !== c) return;
      var cands = e && e.message === 'ambiguous' && e.d && Array.isArray(e.d.candidates) ? e.d.candidates : null;
      if (cands && cands.length > 1 && !body.choice) { baChoose(c, body, cands); return; }
      baMsg(baSaid(e));
    });
  }
  function baChoose(c, body, cands) {
    var host = function (u) { return u ? String(u).replace(/^https:\/\/(www\.)?/i, '').replace(/\/.*$/, '') : ''; };
    window.ADspaceConfirm.ask({
      title: 'Choose the brand',
      body: 'More than one brand matches ' + c.name + '. Choose the one to analyse.',
      go: 'Run',
      fields: [{ name: 'pick', label: 'Brand', required: true, need: 'Choose a brand.', value: '',
        choices: [['', 'Choose a brand']].concat(cands.map(function (x, i) {
          return [String(i), [x.name, host(x.url), x.note].filter(Boolean).join(' · ')];
        })) }]
    }, function (v) {
      var x = cands[Number(v.pick)];
      if (!x) return;
      baInvoke(c, Object.assign({}, body, { choice: { name: x.name, url: x.url || null } }));
    });
  }
  /* The brief a confirmed analysis filled, read back onto the record. */
  /* The Brand pane drawn again with the brief the analysis filled; `then`
     runs once it is drawn (it redraws the analysis's own box). */
  function briefAgain(c, then) {
    var done = function () { if (then) then(); };
    db.from('clients').select('brief').eq('id', c.id).maybeSingle().then(function (r) {
      if (r && !r.error && r.data) {
        c.brief = r.data.brief;
        if (state.client === c) paintBrandRead(c);
      }
      done();
    }).catch(done);
  }
  function confirmAnalysis(c, v, on) {
    var go = function () {
      db.rpc('brand_analysis_confirm', { p_id: v.id, p_on: on }).then(function (q) {
        var d = (q && q.data) || {};
        if ((q && q.error) || d.error) { baMsg(q && q.error ? baSaid(q.error) : BA_SAID[d.error] || 'Not saved.'); return; }
        ba.versions = (ba.versions || []).map(function (x) { return x.id === d.id ? d : x; });
        paintAnalysis(c);
        var filled = d.filled || [];
        var said = function () {
          undoBar(on ? 'Brand analysis confirmed.' + (filled.length ? ' Content brief filled: ' + filled.join(', ') + '.' : '') : 'Confirmation withdrawn.',
            function () { confirmAnalysis(c, d, !on); }, $('crmAnalysisMsg'));
        };
        if (filled.length) briefAgain(c, said); else said();
      }).catch(function (e) { baMsg(baSaid(e)); });
    };
    baMsg('');
    if (!on) { go(); return; }
    window.ADspaceConfirm.ai.declare('analysis', 'Confirm', go);
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#crmAnalysis [data-a]');
    var c = state.client;
    if (!t || !c) return;
    var a = t.getAttribute('data-a');
    var shown = (ba.versions || []).filter(function (x) { return x.id === ba.show; })[0] || (ba.versions || [])[0];
    if (a === 'ba-run') runAnalysis(c, t);
    else if (a === 'ba-confirm' && shown) confirmAnalysis(c, shown, true);
    else if (a === 'ba-withdraw' && shown) confirmAnalysis(c, shown, false);
    else if (a === 'ba-delete' && shown) deleteAnalysis(c, shown);
    else if (a === 'ba-show') { ba.show = t.getAttribute('data-id'); paintAnalysis(c); }
    else if (a === 'ba-latest') { ba.show = null; paintAnalysis(c); }
    else if (a === 'ba-fold') {
      var fold = t.closest('.ba-fold'), open = !fold.classList.contains('is-open');
      fold.classList.toggle('is-open', open);
      t.setAttribute('aria-expanded', String(open));
      if (window.ADspaceGroup) window.ADspaceGroup.keep('brand-analysis', c.id + ':' + fold.getAttribute('data-fold'), !open);
    }
  });
  var META_SAID = {
    'not-connected': 'Meta is not set up yet. Please contact an admin.',
    'token-refused': 'Meta refused the portal\'s access. Please contact an admin.',
    'rate-limited': 'Meta is busy. Try again in a few minutes.',
    'denied': 'You do not have permission to change this client\'s Brand. Please ask an admin.'
  };
  function metaSheet(c, b, opener) {
    var id = 'crmMetaSheet', box = $(id);
    if (!box) {
      box = document.createElement('div');
      box.className = 'sheet'; box.id = id; box.hidden = true;
      box.innerHTML = '<div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="crmMetaTitle">' +
        '<div class="sheet-head"><h3 id="crmMetaTitle">Meta accounts</h3>' +
        '<button class="iconbtn" id="crmMetaClose" type="button" aria-label="Close">' + window.ADspaceIcons.glyph('x') + '</button></div>' +
        '<div class="sheet-body"><p class="meta-for" id="crmMetaFor"></p><div class="meta-body" id="crmMetaBody"></div><div class="msg" id="crmMetaMsg"></div></div>' +
        '<div class="sheet-foot"><button class="btn btn-primary" id="crmMetaSave" type="button">Save</button>' +
        '<button class="btn btn-quiet" id="crmMetaCancel" type="button">Cancel</button></div></div>';
      var after = $('crmBrandSheet');
      after.parentNode.insertBefore(box, after.nextSibling);
      $('crmMetaCancel').addEventListener('click', function () { shutSheet(id); });
      sheetClose('crmMetaClose', 'crmMetaCancel');
    }
    var mine = metaLinks.filter(function (l) { return (l.brand_id || null) === (b ? b.id : null); })[0] || {};
    var body = $('crmMetaBody'), save = $('crmMetaSave'), seq = ++metaSheetSeq;
    $('crmMetaFor').textContent = b ? b.name : '';
    $('crmMetaFor').hidden = !b;
    msg('crmMetaMsg', '');
    save.disabled = true;
    skeleton(body, 3);
    openSheet(id, opener);
    var load = function () {
      skeleton(body, 3);
      db.functions.invoke('meta-import', { body: { action: 'assets' } }).then(function (res) {
        if (seq !== metaSheetSeq) return;
        var d = (res && res.data) || {};
        if ((res && res.error) || d.error) {
          failLine(body, 'Meta accounts', META_SAID[d.error] || 'Meta did not answer. Try again in a few minutes.', load);
          return;
        }
        /* A link Meta no longer shows (an account no longer shared) stays
           offered, so a save never drops it unseen. */
        var withHeld = function (list, held) {
          list = (list || []).slice();
          [].concat(held || []).forEach(function (h) { if (h && !list.some(function (x) { return x.id === h.id; })) list.push(h); });
          return list;
        };
        var accs = withHeld(d.ad_accounts, mine.ad_accounts), pages = withHeld(d.pages, mine.page), igs = withHeld(d.instagram, mine.instagram);
        var held = {};
        (mine.ad_accounts || []).forEach(function (a) { held[a.id] = true; });
        var opt = function (list, pick) {
          return '<option value="">None</option>' + list.map(function (x) {
            return '<option value="' + esc(x.id) + '"' + (pick && pick.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>';
          }).join('');
        };
        body.innerHTML =
          '<section class="fsec"><h4 class="fsec-h">Choose ad accounts</h4>' +
            (accs.length ? '<div class="meta-accs" role="group" aria-label="Ad accounts">' + accs.map(function (a) {
              return '<label class="tickline"><input type="checkbox" value="' + esc(a.id) + '"' + (held[a.id] ? ' checked' : '') + '> <span>' + esc(a.name) + '</span></label>';
            }).join('') + '</div>' : '<p class="wl-none">No ad accounts.</p>') + '</section>' +
          '<section class="fsec"><h4 class="fsec-h">Pages</h4><div class="row fgrid">' +
            '<div><label class="field-label" for="crmMetaPage">Facebook Page</label><select class="select" id="crmMetaPage">' + opt(pages, mine.page) + '</select></div>' +
            '<div><label class="field-label" for="crmMetaIg">Instagram</label><select class="select" id="crmMetaIg">' + opt(igs, mine.instagram) + '</select></div>' +
          '</div></section>';
        save.disabled = false;
        save.onclick = function () {
          var pickOf = function (list, v) { return list.filter(function (x) { return x.id === v; })[0] || null; };
          var ticked = Array.prototype.map.call(body.querySelectorAll('.meta-accs input:checked'), function (x) { return pickOf(accs, x.value); }).filter(Boolean);
          save.disabled = true;
          db.rpc('meta_links_save', { p_client: c.id, p_brand: b ? b.id : null, p_ad_accounts: ticked,
            p_page: pickOf(pages, $('crmMetaPage').value), p_instagram: pickOf(igs, $('crmMetaIg').value) }).then(function (q) {
            save.disabled = false;
            var r = (q && q.data) || {};
            if ((q && q.error) || r.error) {
              msg('crmMetaMsg', r.error === 'denied' ? 'You do not have permission to change this client\'s Brand. Please ask an admin.' : r.error === 'bad-asset' ? 'Choose 20 ad accounts at most.' :
                (q && q.error && /function|schema cache/i.test(q.error.message)) ? 'This feature is not available yet. Please contact an admin.' : 'Not saved. The database refused the request.', 'err');
              return;
            }
            if (window.ADspaceSheet) window.ADspaceSheet.clean();
            shutSheet(id);
            msg('crmBrandNote', 'Saved.', 'ok');
            loadMeta(c);
            if (!b) handlesFromMeta(c, pickOf(igs, $('crmMetaIg').value), pickOf(pages, $('crmMetaPage').value));
          }).catch(function () { save.disabled = false; msg('crmMetaMsg', 'Not saved. Please try again.', 'err'); });
        };
      }).catch(function () { if (seq === metaSheetSeq) failLine(body, 'Meta accounts', 'Meta did not answer.', load); });
    };
    load();
  }
  /* A handle left empty is filled from the account just linked in Meta
     (2026-11-22, the user's D1): Instagram's username, the Page's name. A
     handle a colleague typed is never replaced. */
  function handlesFromMeta(c, ig, page) {
    var patch = {}, was = {};
    if (!String(c.handle_ig || '').trim() && ig && /^[A-Za-z0-9._]{1,30}$/.test(ig.name || '')) patch.handle_ig = '@' + ig.name;
    if (!String(c.handle_fb || '').trim() && page && String(page.name || '').trim()) patch.handle_fb = String(page.name).trim().slice(0, 120);
    if (!Object.keys(patch).length) return;
    Object.keys(patch).forEach(function (k) { was[k] = c[k] || null; });
    writeClient(c.id, patch).then(function (r) {
      if (r.error || !(r.data || []).length) return;
      Object.keys(patch).forEach(function (k) { c[k] = patch[k]; });
      log('client.brand', c, 'Filled from Meta: ' + changed(was, patch, HANDLES));
      if (state.client !== c) return;
      paintSocial(c); paintLinks(c); railDone(c);
    }).catch(function () {});
  }
  var PLUS_ICON = window.ADspaceIcons.glyph('plus');
  function brandAsk(c, b) {
    window.ADspaceConfirm.ask({ title: b ? 'Rename brand' : 'Add brand', go: b ? 'Save' : 'Add',
      field: { label: 'Brand name', need: 'Enter the brand name.', value: b ? b.name : '', placeholder: AGENCY.trading_name + ' Advertising' } },
      function (name) { saveBrand(c, b, name, b ? b.active : true); });
  }
  function saveBrand(c, b, name, active) {
    db.rpc('client_brand_save', { p_id: b ? b.id : null, p_client: c.id, p_name: name, p_active: active }).then(function (q) {
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) {
        msg('crmBrandNote', d.error === 'taken' ? 'That brand is already on the list.' : d.error === 'bad-name' ? 'Enter the brand name.' :
          d.error === 'denied' ? 'You do not have permission to change white label settings. Please ask an admin.' : ((q && q.error && q.error.message) || 'Not saved.'), 'err');
        return;
      }
      msg('crmBrandNote', 'Saved.', 'ok');
      loadBrands(c);
    }).catch(function (e) { msg('crmBrandNote', (e && e.message) || 'Not saved.', 'err'); });
  }
  function fillBrand(c) {
    BRAND.forEach(function (f) { $(f[0]).value = c[f[1]] || ''; });
    $('crmNotes').value = c.brand_notes || '';
    BRIEF.forEach(function (f) { $(f[0]).value = briefOf(c)[f[1]] || ''; });
    paintLogoPreview();
    $('crmWl').checked = Boolean(c.white_label);
    wlLogo = c.report_logo || null;
    $('crmWlFile').value = '';
    paintWl();
  }
  /* White label (2026-10-07): ticked, the client's wide logo heads the
     reports set to it, so the tick needs the logo, drawn down to 1200 by 400
     as a PNG so its transparency holds on the report's white page. */
  var wlLogo = null;
  function paintWl() {
    var on = $('crmWl').checked;
    $('crmWlRow').hidden = !on && !wlLogo;
    $('crmWlOff').hidden = !wlLogo;
    $('crmWlPreview').innerHTML = wlLogo ? '<img src="' + esc(wlLogo) + '" alt="Wide logo">' : '';
    $('crmWlPreview').hidden = !wlLogo;
    $('crmWlUp').lastChild.textContent = wlLogo ? 'Replace' : 'Upload';
  }
  function logoPng(file) {
    return new Promise(function (ok, bad) {
      var fr = new FileReader();
      fr.onerror = function () { bad(new Error('The file could not be read. Choose another file.')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { bad(new Error('Choose a PNG, JPEG, WebP or SVG image.')); };
        img.onload = function () {
          var w = img.naturalWidth || img.width || 1200, h = img.naturalHeight || img.height || 400;
          var k = Math.min(1, 1200 / w, 400 / h);
          var cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          var url = cv.toDataURL('image/png');
          if (url.length > 1500000) { bad(new Error('The logo is too large. Use a smaller file.')); return; }
          ok(url);
        };
        img.src = String(fr.result || '');
      };
      fr.readAsDataURL(file);
    });
  }
  $('crmWl').addEventListener('change', function () { paintWl(); msg('crmBrandMsg', ''); });
  $('crmWlUp').addEventListener('click', function () { $('crmWlFile').click(); });
  $('crmWlOff').addEventListener('click', function () { wlLogo = null; $('crmWlFile').value = ''; paintWl(); });
  $('crmWlFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    logoPng(f).then(function (url) { wlLogo = url; paintWl(); msg('crmBrandMsg', ''); })
      .catch(function (e) { msg('crmBrandMsg', e.message, 'err'); });
  });
  /* One sheet edits each part, showing that part's fields alone
     (2026-11-22): Brand profile, Audience and pillars, Voice and
     references (with Other notes), White label. */
  var BMODE = { profile: 'Brand profile', audience: 'Audience and pillars', voice: 'Voice and references', wl: 'White label' };
  function openBrandSheet(mode, opener, wlOn) {
    if (!state.client || !BMODE[mode]) return;
    state.bmode = mode;
    fillBrand(state.client);
    if (wlOn) { $('crmWl').checked = true; paintWl(); }
    var title = BMODE[mode];
    Array.prototype.forEach.call($('crmBrandBody').querySelectorAll('[data-bmode]'), function (sec) {
      sec.hidden = sec.getAttribute('data-bmode') !== mode;
      var h = sec.querySelector('.fsec-h');
      /* A part of one section needs no heading under the sheet's own. */
      if (h) h.hidden = h.textContent.trim() === title;
    });
    $('crmBrandTitle').textContent = title;
    msg('crmBrandMsg', ''); msg('crmBrandNote', '');
    openSheet('crmBrandSheet', opener);
  }
  $('crmBrandCancel').addEventListener('click', function () {
    shutSheet('crmBrandSheet'); fillBrand(state.client); msg('crmBrandMsg', '');
  });
  sheetClose('crmBrandClose', 'crmBrandCancel');

  // The registered name goes on an invoice in capitals, so it is kept that way.
  $('crmLegalName').addEventListener('input', function () {
    var pos = this.selectionStart;
    this.value = this.value.toUpperCase();
    try { this.setSelectionRange(pos, pos); } catch (e) {}
  });

  $('crmBillSave').addEventListener('click', function () {
    if (state.entEdit) { entSave(); return; }
    var was = Object.assign({}, state.client);
    /* The main contact held by id reads as following the main contact. */
    if (mainContact() && was.bill_contact_id === mainContact().id) was.bill_contact_id = null;
    /* No setting is SST applying, as `money.js` reads it. */
    was.sst_applies = state.client.sst_applies !== false;
    was.bill_sgd = !!state.client.bill_sgd;
    var patch = { sst_applies: $('crmSstApplies').checked };
    if (!$('crmBillInRow').hidden) patch.bill_sgd = $('crmBillIn').value === 'SG';
    BILLING.forEach(function (f) { patch[f[1]] = val(f[0]) || null; });
    /* Where the primary company bills other brands too, the billing
       contact is saved apart, shared or this brand's own (2026-10-31). */
    var pick = billPickChange();
    if (state.billPick0) delete patch.bill_contact_id;
    if (patch.legal_name) patch.legal_name = patch.legal_name.toUpperCase();
    if (brnRefused(patch.company_no, was.company_no)) return;
    if (patch.finance_email && !ADspaceWords.emailOk(patch.finance_email)) {
      msg('crmBillMsg', 'Enter a valid email address.', 'err'); $('crmFinanceEmail').focus(); return;
    }
    /* A Save that changes nothing writes and files nothing; while Active
       waits on billing still missing, the sheet stays
       open on the first missing field and the move stays asked for
       (2026-10-27, CLI-13). */
    var cid = state.client.id;
    var gate = state.toActive === cid ? 'Active' : '';
    var held = function (still) {
      msg('crmBillMsg', 'Billing details required before ' + gate + ': ' + still.join(', ') + '.', 'err');
      var first = BILLING.filter(function (f) { return still.indexOf(f[2]) > -1; })[0];
      if (first && $(first[0])) $(first[0]).focus();
    };
    var same = !state.detUse && Object.keys(patch).every(function (k) {
      return String(patch[k] == null ? '' : patch[k]) === String(was[k] == null ? '' : was[k]);
    });
    if (same && pick) {
      $('crmBillSave').disabled = true;
      billPickSave(cid, pick).then(function (err) {
        $('crmBillSave').disabled = false;
        if (err) { msg('crmBillMsg', err, 'err'); return; }
        if (window.ADspaceSheet) window.ADspaceSheet.clean();
        state.billPick0 = null;
        shutSheet('crmBillSheet'); entReload(); msg('crmBillNote', 'Saved.', 'ok');
      });
      return;
    }
    if (same) {
      var now = billingMissing(state.client);
      if (gate && now.length) { held(now); return; }
      if (!gate) {
        if (window.ADspaceSheet) window.ADspaceSheet.clean();
        shutSheet('crmBillSheet'); msg('crmBillMsg', '');
        return;
      }
    }
    /* Bukku holds this client's billing: the change is saved to Bukku and
       filed there (`bukku_take`); a state still being read saves nothing. */
    var bs = bkState(), toBukku = bkHeld();
    if (!toBukku && (bs === 'reading' || bs === 'down')) {
      msg('crmBillMsg', bs === 'reading' ? 'Bukku is being read. Try again in a moment.' : 'Bukku did not answer, so nothing can be saved. Try again in a few minutes.', 'err');
      return;
    }
    $('crmBillSave').disabled = true;
    /* The portal's own write sends only what moved and only over the row as
       read; Bukku's path keeps its own (audit 2026-11-15). */
    if (!toBukku) patch = onlyChanged(patch, was);
    var nothing = !toBukku && !Object.keys(patch).length;
    Promise.resolve(toBukku ? bkWrite('client', state.client.id, patch, was)
      : nothing ? { data: [{ id: cid, updated_at: state.client.updated_at }] }
      : db.from('clients').update(patch).eq('id', cid).eq('updated_at', state.client.updated_at).select('id, updated_at')).catch(function (x) {
      return { error: { message: (x && x.message) || String(x) } };
    }).then(function (r) {
      $('crmBillSave').disabled = false;
      /* A BRN another entity holds (`clients_entity_sync`, 2026-11-04). */
      if (r.error) { msg('crmBillMsg', ENT_SAID[r.error.hint] || r.error.message, 'err'); return; }
      if (!toBukku && !(r.data || []).length) {
        /* Moved since it was read (or refused, which reads alike): the
           sheet opens again on the latest version, the move still asked. */
        var keepActive = state.toActive;
        staleClient(cid, function (found) {
          if (!found || !state.client || state.client.id !== cid) { msg('crmBillMsg', 'Not saved. The database refused the request.', 'err'); return; }
          openBilling();
          state.toActive = keepActive;
          msg('crmBillMsg', STALE_LINE, 'err');
        });
        return;
      }
      if (!(r.data || []).length) { msg('crmBillMsg', 'Not saved. The database refused the request.', 'err'); return; }
      if (!toBukku && r.data[0].updated_at) state.client.updated_at = r.data[0].updated_at;
      Object.keys(patch).forEach(function (k) { state.client[k] = patch[k]; });
      var still = billingMissing(state.client);
      /* Billing is its own part, so the record names what changed and never
         the values: somebody reading Clients activity may not read Billing. */
      var what = changed(was, patch, BILLING.map(function (f) { return [f[1], f[2]]; })
        .concat([['sst_applies', AGENCY.tax_label + ' applies']]), { names: true });
      /* The currency is no secret: it is filed from and to. */
      if ('bill_sgd' in patch && patch.bill_sgd !== was.bill_sgd) {
        what = [what, 'Bill in: ' + (was.bill_sgd ? 'S$' : AGENCY.currency_sign) + ' → ' + (patch.bill_sgd ? 'S$' : AGENCY.currency_sign)].filter(Boolean).join(' · ');
      }
      /* A save to Bukku is filed by Bukku's own take; SST on quotes and Bill in by the page. */
      if (!toBukku) log('client.billing', state.client, [what, still.length ? still.length + ' fields still needed' : 'complete']
        .filter(Boolean).join(' · '));
      else if ('sst_applies' in patch && patch.sst_applies !== was.sst_applies || 'bill_sgd' in patch && patch.bill_sgd !== was.bill_sgd) {
        log('client.billing', state.client, [changed(was, patch, [['sst_applies', AGENCY.tax_label + ' applies']], { names: true }),
          'bill_sgd' in patch && patch.bill_sgd !== was.bill_sgd ? 'Bill in: ' + (was.bill_sgd ? 'S$' : AGENCY.currency_sign) + ' → ' + (patch.bill_sgd ? 'S$' : AGENCY.currency_sign) : '']
          .filter(Boolean).join(' · '));
      }
      if (gate && still.length) { paintBilling(state.client); held(still); return; }
      if (window.ADspaceSheet) window.ADspaceSheet.clean();
      state.billPick0 = null;
      shutSheet('crmBillSheet');
      if (pick) billPickSave(cid, pick).then(function (err) {
        if (err) msg('crmBillNote', 'Saved. The billing contact was not saved: ' + err, 'warn'); else entReload();
      });
      /* The details form's answers taken in by this Save (2026-10-14). */
      if (state.detUse) {
        var used = state.detUse; state.detUse = null;
        db.rpc('client_details_used', { p_id: used, p_client: state.client.id }).then(function () { loadDetForm(); }).catch(function () {});
      }
      var goActive = state.toActive === state.client.id && !still.length;
      state.toActive = null;
      openClient(state.client);
      var savedWord = toBukku && r.bukku ? 'Saved to Bukku.' : 'Saved.';
      msg('crmBillNote', still.length
        ? savedWord + ' Required before Active: ' + still.join(', ') + '.'
        : savedWord,
        still.length ? 'warn' : 'ok');
      /* The way back: the earlier details written to Bukku again. */
      if (toBukku && r.bukku && !gate) {
        var back = {}, cid2 = state.client.id;
        BK_FIELDS.forEach(function (k) { if (k in patch && String(patch[k] == null ? '' : patch[k]) !== String(was[k] == null ? '' : was[k])) back[k] = was[k]; });
        window.ADspaceAdmin.undoHere('Saved to Bukku.', function () {
          if (!state.client || state.client.id !== cid2) return;
          var now = Object.assign({}, state.client);
          bkWrite('client', cid2, Object.assign({}, back), now).then(function (u) {
            if (u.error) { msg('crmBillNote', u.error.message, 'err'); return; }
            API.withBilling([state.client]).then(function () { paintBilling(state.client); msg('crmBillNote', 'Undone.', 'ok'); });
          });
        }, $('crmBillRead'));
      }
      /* Active was asked for and billing is now complete: the move goes on
         the way the stage select takes it, the head brought back into view
         (2026-10-20, CLI-6). */
      if (goActive && (state.client.stage || 'lead') !== 'active') {
        var c = state.client;
        var toHead = function () { window.ADspaceChrome.underHead(document.querySelector('#sectionClients .rec-id')); };
        if (!String(c.client_code || '').trim()) {
          askCode(c, function (code) { return moveStage(c, 'active', null, { client_code: code, inSheet: true, after: toHead }); });
        } else moveStage(c, 'active', null, { after: toHead });
      }
    });
  });

  /* The disc is how the logo is judged, because that is the shape it is drawn
     in on every mockup and on the record's own mark. A URL that will not load
     says so by staying empty rather than by drawing the browser's broken
     image mark over a client's brand. */
  function paintLogoPreview() {
    var img = $('crmLogoPreviewImg');
    if (!img) return;
    var url = val('crmLogo');
    img.hidden = !url;
    /* The disc stands only once an address is typed (unslop 2). */
    $('crmLogoPreview').classList.toggle('is-empty', !url);
    if (url) img.src = url;
  }
  if (bridge.wireLogoUpload) bridge.wireLogoUpload('crmLogoUp', 'crmLogoFile', 'crmLogo', 'crmBrandMsg', function () { return state.client; });
  if ($('crmLogo')) {
    $('crmLogo').addEventListener('input', paintLogoPreview);
    $('crmLogoPreviewImg').addEventListener('error', function () { this.hidden = true; $('crmLogoPreview').classList.add('is-empty'); });
  }

  $('crmBrandSave').addEventListener('click', function () {
    var c = state.client, mode = state.bmode || 'profile';
    if (!c) return;
    var was = Object.assign({}, c), patch = {};
    was.white_label = Boolean(was.white_label); was.report_logo = was.report_logo || null;
    /* Only the part's own fields are sent, and only where they moved. */
    if (mode === 'profile') BRAND.forEach(function (f) { var v = val(f[0]) || null; if (v !== (was[f[1]] || null)) patch[f[1]] = v; });
    if (mode === 'voice') { var n = val('crmNotes') || null; if (n !== (was.brand_notes || null)) patch.brand_notes = n; }
    if (mode === 'wl') {
      if ($('crmWl').checked && !wlLogo) {
        msg('crmBrandMsg', 'Upload the wide logo for reports.', 'err');
        $('crmWlUp').focus();
        return;
      }
      if ($('crmWl').checked !== was.white_label) patch.white_label = $('crmWl').checked;
      if (wlLogo !== was.report_logo) patch.report_logo = wlLogo;
    }
    /* The brief is one object; only the parts that hold words are kept,
       and it is sent only where a part changed. */
    var briefMoved = [];
    if (mode === 'audience' || mode === 'voice') {
      var brief = Object.assign({}, briefOf(was)), briefWas = briefOf(was);
      BRIEF.filter(function (f) { return BRIEF_PARTS[mode].indexOf(f[1]) > -1; }).forEach(function (f) {
        var v = val(f[0]);
        if (v) brief[f[1]] = v; else delete brief[f[1]];
        if ((v || '') !== (briefWas[f[1]] || '')) briefMoved.push(f[2]);
      });
      if (briefMoved.length) patch.brief = Object.keys(brief).length ? brief : null;
    }
    /* A Save that changes nothing writes and files nothing. */
    if (!Object.keys(patch).length) {
      if (window.ADspaceSheet) window.ADspaceSheet.clean();
      shutSheet('crmBrandSheet');
      return;
    }
    $('crmBrandSave').disabled = true;
    /* The brief is one object rebuilt from the copy read at open, so the
       write holds to that copy's stamp: a colleague's newer brief is never
       put back (review 2026-11-24). */
    writeClient(c.id, patch, c.updated_at).then(function (r) {
        $('crmBrandSave').disabled = false;
        if (r.error) { msg('crmBrandMsg', /brand-columns/.test(r.error.message || '') ? 'You do not have permission to change the content brief and other notes. Please ask an admin.' : r.error.message, 'err'); return; }
        if (!(r.data || []).length) {
          staleClient(c.id, function (found) {
            if (!found) { msg('crmBrandMsg', 'Not saved. The database refused the request.', 'err'); return; }
            if (window.ADspaceSheet) window.ADspaceSheet.clean();
            shutSheet('crmBrandSheet');
            msg('crmBrandNote', STALE_LINE, 'err');
          });
          return;
        }
        Object.keys(patch).forEach(function (k) { c[k] = patch[k]; });
        log('client.brand', c, [changed(was, patch, [
          ['website', 'Website'], ['phone', 'Office phone'], ['logo_url', 'Logo'], ['brand_notes', 'Other notes']]),
          briefMoved.length ? 'Content brief: ' + briefMoved.join(', ') + ' changed' : '',
          'white_label' in patch ? 'White label: ' + (was.white_label ? 'On → Off' : 'Off → On') : '',
          'report_logo' in patch ? (patch.report_logo ? (was.report_logo ? 'Wide logo replaced' : 'Wide logo set') : 'Wide logo removed') : ''
        ].filter(Boolean).join('; '));
        if (window.ADspaceSheet) window.ADspaceSheet.clean();
        shutSheet('crmBrandSheet');
        openClient(c);
        msg('crmBrandNote', 'Saved.', 'ok');
      }).catch(function (e) { $('crmBrandSave').disabled = false; msg('crmBrandMsg', (e && e.message) || 'Not saved.', 'err'); });
  });

  // ---- Contacts -----------------------------------------------------------
  /* Nothing here is deleted by a click. A removed contact is hidden with a
     timestamp and sits under "Removed" until someone puts them back. */
  var showRemovedContacts = false;

  /* A contact added from the details form is the client's billing contact,
     as the client named them. */
  function dfBillTo(id, name) {
    var c = state.client;
    writeClient(c.id, { bill_contact_id: id }).then(function (r) {
      if (!r.error && (r.data || []).length) {
        c.bill_contact_id = id;
        log('client.billing', c, 'Billing contact · from the details form');
      } else {
        /* A refused or failed write was silent, the contact read as the
           billing contact when it was not (audit 2026-11-15). */
        msg('crmBillNote', 'Contact saved. The billing contact was not changed. Choose it in Edit on Billing.', 'warn');
      }
      loadContacts();
    }).catch(function (x) {
      msg('crmBillNote', 'Contact saved. The billing contact was not changed. Choose it in Edit on Billing.', 'warn');
      loadContacts();
    });
  }
  /* New email from a client's record: Messages at Work and the Contacts
     part read, as `email_new_begin` asks. */
  function mayMail() {
    return Boolean(window.ADspaceWhatsApp && window.ADspaceWhatsApp.newEmail &&
      ADspaceAdmin.may('whatsapp', 'work') && ADspaceAdmin.may('send.email', 'work') && mayPart('clients.contacts', 'view'));
  }
  /* The emails written to this client (`team_emails_of`): one read a visit
     to the record, and again after an email is sent from it; a contact
     saved repaints the Contacts and reads nothing again (review
     2026-11-04). A row opens the email as the log does. */
  function loadEmails(again) {
    var head = $('crmEmailsHead'), box = $('crmEmails'), id = state.client && state.client.id;
    var canLog = window.ADspaceWhatsApp && window.ADspaceWhatsApp.emailRow && mayPart('clients.contacts', 'view');
    $('crmNewEmail').hidden = !mayMail();
    if (!canLog || !id) { head.hidden = box.hidden = true; return; }
    if (!again && state.emailsFor === id) return;
    state.emailsFor = id;
    db.rpc('team_emails_of', { p_client: id }).then(function (r) {
      if (!state.client || state.client.id !== id) return;
      if (r.error || (r.data && r.data.error)) {
        /* A database before this function, or a part refused: no Emails part. */
        var m = r.error ? r.error.message : r.data.error;
        if (/denied|could not find|does not exist|PGRST202/i.test(m)) { head.hidden = box.hidden = true; return; }
        head.hidden = box.hidden = false;
        state.emailsFor = null;
        failLine(box, 'Emails', m, function () { loadEmails(true); });
        return;
      }
      var rows = (r.data && r.data.rows) || [];
      head.hidden = box.hidden = !rows.length && !mayMail();
      partN('crmEmails', rows.length);
      /* The empty part is the white card every record part's empty line is
         (`.empty`), the same edges as Contacts above it (2026-11-08). */
      if (!rows.length) { box.innerHTML = '<div class="empty">No emails.</div>'; return; }
      box.innerHTML = '';
      var table = document.createElement('div');
      table.className = 'crm-table';
      rows.forEach(function (x) {
        x.client = state.client.name;
        table.appendChild(window.ADspaceWhatsApp.emailRow(x, true));
      });
      box.appendChild(table);
    });
  }
  window.addEventListener('portal:email-sent', function (e) {
    var d = e.detail || {};
    if (state.client && ((d.audience === 'client' && d.party === state.client.id) || d.cancelled)) loadEmails(true);
    if (d.queued && state.client && d.party === state.client.id) window.ADspaceAdmin.mailUndo(d.queued, d.to, $('crmWorkMsg'), function () { loadEmails(true); });
  });
  $('crmNewEmail').addEventListener('click', function () {
    window.ADspaceWhatsApp.newEmail($('crmNewEmail'), { audience: 'client', party: state.client && state.client.id });
  });
  /* A contact the composer can message, read as its recipients list reads
     it (`wa_number`): the WhatsApp number unless it is a username, else the
     phone, of 8 to 15 digits (unslop 2: the ⋯ offered Send on WhatsApp to a
     contact the sheet then refused). */
  function waReach(ct) {
    var raw = ct.whatsapp && !/^\s*@/.test(ct.whatsapp) ? ct.whatsapp : ct.phone;
    if (!raw || /^\s*@/.test(raw)) return false;
    var d = String(raw).replace(/\D/g, '');
    return d.length >= 8 && d.length <= 15;
  }
  function loadContacts() {
    loadEmails();
    var box = $('crmContacts');
    if (!box.querySelector('.crm-table')) skeleton(box, 3);
    db.from('client_contacts').select('*').eq('client_id', state.client.id)
      .order('is_primary', { ascending: false }).order('name').then(function (r) {
        if (r.error) { failLine(box, 'Contacts', r.error.message, loadContacts); ovFailed('contacts', true); return; }
        ovFailed('contacts', false);
        var all = r.data || [];
        state.contacts = all.filter(function (c) { return !c.archived_at; });
        state.contactsFor = state.client.id;
        paintFbAct();
        partN('crmContacts', state.contacts.length);
        paintSummary();
        var gone = all.filter(function (c) { return c.archived_at; });
        paintBilling(state.client);
        if (state.detForm) paintDetForm();
        $('crmContactNames').innerHTML = state.contacts.map(function (ct) {
          return '<option value="' + esc(ct.name) + '"></option>';
        }).join('');
        box.innerHTML = '';
        var shown = state.contacts.concat(showRemovedContacts ? gone : []);
        if (!shown.length) {
          box.innerHTML = '<div class="empty">No contacts.</div>';
        } else {
          var table = document.createElement('div');
          table.className = 'crm-table';
          table.innerHTML = '<div class="crm-head svc-row ct-row"><span>Contact</span><span>Reach</span><span></span></div>';
          shown.forEach(function (ct) { table.appendChild(contactRow(ct, Boolean(ct.archived_at))); });
          box.appendChild(table);
        }
        if (gone.length) {
          var t = document.createElement('button');
          t.type = 'button'; t.className = 'btn btn-quiet btn-sm crm-removed-toggle';
          t.textContent = (showRemovedContacts ? 'Hide ' : 'Show ') + gone.length +
            ' removed contact' + (gone.length === 1 ? '' : 's');
          t.addEventListener('click', function () { showRemovedContacts = !showRemovedContacts; loadContacts(); });
          box.appendChild(t);
        }
      });
  }

  /* A contact is a row: who, how to reach them, a ⋯. The main contact
     carries the word. */
  /* wa.me wants a full international number and no punctuation. A Malaysian
     mobile is keyed as `0120000004`, and stripping the punctuation alone sent
     people to `wa.me/0120000004`, which is not a number anywhere: the country
     code is missing and the leading zero is a national prefix. Prefixing `6`
     keeps the zero and gives `60120000004`, which is the same thing as 60
     plus the number without it.

     A number already carrying its country code is left exactly as it is, and
     one with no leading zero takes its client's market, because a Singapore
     mobile has eight digits and no national prefix to replace. */
  function waNumber(raw) {
    /* As the team types numbers (the user, 2026-10-09): the one reading is
       `ADspaceAPI.waNumber`, which `wa_number` matches in SQL. */
    return window.ADspaceAPI.waNumber(raw);
  }
  /* WhatsApp lets a person hide their number behind a username, and some
     contacts now reach us that way only: `wa.me/@name` opens the chat where
     `wa.me/60…` opens it for a number. The contact's `whatsapp` column holds
     `@name` for a username and the number otherwise, so one column says how
     to reach them and every link reads it the same way. What was typed is
     taken whole or pasted as a link (`https://wa.me/@name`), with the @
     already printed in front of the field. */
  function waUser(raw) {
    var s = String(raw || '').trim()
      .replace(/^https?:\/\//i, '').replace(/^(?:www\.)?wa\.me\//i, '')
      .replace(/^@+/, '').replace(/\/+$/, '');
    return s;
  }
  function waUserOk(u) { return /^[A-Za-z0-9._]{1,35}$/.test(u); }
  function waHandle(raw) {
    var s = String(raw || '').trim();
    return s.charAt(0) === '@' ? s.slice(1) : '';
  }
  /* What the field stores. Digits typed into it are a number (WhatsApp has
     no all-digit username, and `@0123…` cannot be messaged); a name is
     `@name`; empty follows the phone. */
  function waIsNumber(u) { return /^\+?[\d\s\-()]+$/.test(u) && /\d/.test(u); }
  function waDigits(v) { return String(v || '').replace(/\D/g, ''); }
  function waStore(raw, phone) {
    var u = waUser(raw);
    if (!u) return phone || null;
    return waIsNumber(u) ? u : '@' + u;
  }
  /* A way to reach a person carries its glyph, as the client portal's
     contacts do (2026-11-08, the user: "Whatsapp is an external button why
     does it look this way"): the phone, the chat bubble, the envelope. */
  function reachGlyph(n) { return window.ADspaceIcons ? window.ADspaceIcons.svg(n) : ''; }
  function waLink(raw, market, label) {
    var u = waHandle(raw);
    var n = u ? '@' + encodeURIComponent(u) : waNumber(raw, market);
    if (!n) return '';
    return '<a class="plink" href="https://wa.me/' + esc(n) +
      '" target="_blank" rel="noopener">' + reachGlyph('whatsapp') + esc(label || 'WhatsApp') + '</a>';
  }

  function contactRow(ct, removed) {
    var waMsg = Boolean(window.ADspaceWhatsApp && window.ADspaceWhatsApp.may && window.ADspaceWhatsApp.may('message'));
    var mailMsg = mayMail();
    var row = document.createElement('div');
    row.className = 'svc-row ct-row' + (removed ? ' is-off' : '');

    /* Their preference, not a claim about them: "Writes in English" reads as
       a judgement on what the person can do, when all it records is which
       language we write to them in. */
    var sub = [ct.role, 'Prefers ' + (LANG_WORD[ct.lang] || 'English')].filter(Boolean).join(' · ');
    row.innerHTML =
      /* The name, then its chips at the right of the same line before the ⋯,
         as every card head reads. Green is the live state, and on this row
         the live thing is the sign-in: main contact is a designation, so it
         reads neutral and the accent is spent once. */
      '<span class="svc-name"><span class="ct-top"><b>' + esc(ADspaceWords.person(ct.salutation, ct.name)) + '</b>' +
        (removed ? '<span class="tone is-off">Removed</span>' : ct.is_primary ? '<span class="tone">Primary contact</span>' : '') +
        (!removed && ct.portal_access ? '<span class="tone is-ok">Portal access</span>' : '') +
        '</span><small>' + esc(sub) + '</small></span>' +
      '<span class="crm-reach">' +
        (ct.phone ? '<a class="plink" href="tel:+' + esc(window.ADspaceAPI.waNumber(ct.phone)) + '">' + reachGlyph('phone') + esc(window.ADspaceAPI.phoneWord(ct.phone)) + '</a>' : '') +
        waLink(ct.whatsapp || ct.phone, (state.client || {}).market) +
        (ct.email ? '<a class="plink" href="mailto:' + esc(ct.email) + '">' + reachGlyph('mail') + esc(ct.email) + '</a>' : '') +
      '</span>' +
      '<span class="team-act">' +
        '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' +
          (removed
            /* The hard delete, once the soft one has been made, drawn only
               where the Contacts part is managed. */
            ? ADspaceMenu.items([[], [], [], [], [{ a: 'restore', label: 'Restore' }],
                [{ a: 'del', label: 'Delete', need: 'clients.contacts:manage' }]])
            : ADspaceMenu.items([[],
                [{ a: 'edit', label: 'Edit', need: 'clients.contacts:work' },
                 !ct.is_primary && { a: 'primary', label: 'Make primary' }],
                [ct.portal_access && { a: 'invite', label: 'Send invitation' },
                 /* A template message to this contact, sent at the press
                    (2026-10-31): the composer opens on them. */
                 waMsg && waReach(ct) && { a: 'wa', label: 'Send on WhatsApp', attrs: 'data-gate="whatsapp"' },
                 /* Messages' New email, opened on this contact (2026-11-04). */
                 mailMsg && ct.email && { a: 'mail', label: 'Send email', attrs: 'data-gate="email"' }],
                [],
                [ct.portal_access ? { a: 'unportal', label: 'Revoke access' } : { a: 'portal', label: 'Enable access' }],
                [{ a: 'del', label: 'Remove', need: 'clients.contacts:work', attrs: 'data-soft' }]])) +
        '</div>' +
      '</span>';
    wireMenu(row);
    var on = function (a, fn) { var el = row.querySelector('[data-a="' + a + '"]'); if (el) el.addEventListener('click', fn); };
    on('edit',    function () { openContact(ct); });
    on('primary', function () { makePrimary(ct); });
    on('portal',   function () { askPortal(ct); });
    on('invite',   function () { sendInvite(ct); });
    on('wa',       function () {
      window.ADspaceWhatsApp.compose({ purpose: 'message', clientId: ct.client_id || (state.client && state.client.id), contactId: ct.id,
        opener: row.querySelector('.kmenu-btn'), onSent: function (d, line) { msg('crmWorkMsg', line, 'ok'); } });
    });
    on('mail',     function () {
      window.ADspaceWhatsApp.newEmail(row.querySelector('.kmenu-btn'),
        { audience: 'client', party: ct.client_id || (state.client && state.client.id), to: ct.email });
    });
    on('unportal', function () { setPortal(ct, false); });
    /* One listener for Delete: on a removed contact it was also wired to
       Remove, which removed it again, filed it and offered an Undo that
       would bring it back, whatever the question then answered. */
    on('del',     function () { if (removed) purgeContact(ct); else archiveContact(ct, true); });
    on('restore', function () { archiveContact(ct, false); });
    return row;
  }

  /* Portal access is one switch on the contact; the email is the sign-in
     address. Enabling it always asks the invite function to make the login,
     so the person can sign in whether or not sign-ups are open and never has
     to register anything. Whether the invitation goes out with it is asked,
     because the client is often told on a call and an email arriving out of
     nowhere is the account manager's conversation to time, not ours. */
  var portalFor = null;

  function askPortal(ct, invite) {
    // The ⋯ it was chosen from would otherwise sit open behind the sheet.
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    if (!ct.email) { msg('ctMsg', 'An email is required.', 'err'); openContact(ct); return; }
    portalFor = ct;
    $('portalFacts').innerHTML = [['Person', esc(ct.name)], ['Sign-in email', window.ADspaceWords.addr(ct.email)]]
      .map(function (f) { return '<div><dt>' + esc(f[0]) + '</dt><dd>' + f[1] + '</dd></div>'; }).join('');
    // Off by default: access is the decision, an email is a separate one, and
    // the client can sign in without ever receiving one.
    $('portalInvite').checked = Boolean(invite);
    /* Asked at Active, it reads as the question it is (2026-10-26). */
    $('portalHeading').textContent = invite ? 'Give client portal access?' : 'Portal access';
    msg('portalMsg', '');
    $('portalSheet').hidden = false;
  }
  function closePortal() { $('portalSheet').hidden = true; portalFor = null; }
  $('portalClose').addEventListener('click', closePortal);
  $('portalCancel').addEventListener('click', closePortal);
  $('portalGo').addEventListener('click', function () {
    if (!portalFor) return;
    var ct = portalFor, invite = $('portalInvite').checked;
    closePortal();
    setPortal(ct, true, invite);
  });

  /* The invitation on its own, for a contact who already has access: told on
     a call today, emailed when they ask for it next week. */
  function sendInvite(ct) {
    var notify = true;
    // Nothing repaints after this one, so the menu it was chosen from has to
    // be put away here or it sits open over the answer.
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    if (!ct.email) { msg('crmWorkMsg', 'Add an email address to this contact first.', 'err'); return; }
    // Mail leaves the building and cannot be recalled, and this sits one
    // place away from Edit in the same menu.
    window.ADspaceConfirm.ask({
      title: 'Send invitation?',
      body: 'An email with a sign-in link will be sent to ' + ct.email + '. '
          + 'Once sent, it cannot be withdrawn.',
      go: 'Send'
    }, function () { send(); });
    function send() {
    msg('crmWorkMsg', notify ? 'Sending…' : 'Working…');
    API.invokeFn('invite-member', { email: ct.email, name: ct.name, kind: 'client', notify: Boolean(notify) })
      .then(function (res) {
        if (res.error) { msg('crmWorkMsg', res.why, 'err'); return; }
        stampLogin(ct);
        if (notify) log('contact.portal_invite', { name: state.client.name + ' · ' + ct.name, id: state.client.id }, ct.email);
        /* An address that already has a login is sent the invitation by
           the portal itself (invite-member, 2026-11-11), so `sent` says
           what happened, never `already`. */
        msg('crmWorkMsg', !notify ? (res.data.already ? 'This contact can already sign in.' : 'This contact can now sign in.')
          : res.data.sent === false ? 'Invitation not sent. This contact can already sign in.'
          : 'Invitation sent to ' + ct.email + '.', 'ok');
      });
    }
  }

  /* The login exists from here on, whichever way it was made. Recorded on the
     contact so the row can tell the difference between a client who can sign
     in and one who only has the switch turned on. */
  function stampLogin(ct) {
    if (ct.portal_login_at) return;
    ct.portal_login_at = new Date().toISOString();
    db.from('client_contacts').update({ portal_login_at: ct.portal_login_at })
      .eq('id', ct.id).then(function () { loadContacts(); }).catch(function () {});
  }

  function setPortal(ct, on, invite) {
    db.from('client_contacts').update({ portal_access: on }).eq('id', ct.id).select('id').then(function (r) {
      if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log(on ? 'contact.portal_on' : 'contact.portal_off', state.client.name + ' · ' + ct.name, ct.email || '');
      msg('crmWorkMsg', '');
      loadContacts();
      loadRequests();
      // Putting access back does not email again: the login already exists,
      // and an undo is a correction, not a second announcement.
      if (!on) { undoBar('Access revoked.', function () { setPortal(ct, true, false); }, $('crmContacts')); return; }
      /* Access on its own is enough: the login is made when they sign in.
         An invitation only goes out when somebody asked for one. */
      if (!invite) { msg('crmWorkMsg', 'Access enabled.', 'ok'); return; }
      API.invokeFn('invite-member', { email: ct.email, name: ct.name, kind: 'client', notify: true })
        .then(function (res) {
          if (res.error) { msg('crmWorkMsg', 'Access enabled. Invitation not sent: ' + res.why, 'warn'); return; }
          stampLogin(ct);
          msg('crmWorkMsg', res.data.sent === false ? 'Access enabled. Invitation not sent: this contact can already sign in.'
            : 'Access enabled. Invitation sent to ' + ct.email + '.', 'ok');
        });
    });
  }

  /* A menu in a table row would be clipped by the table, so it is placed on
     the viewport under its button. It closes on scroll, as a card menu does
     not need to. */
  function wireMenu(row) {
    var menu = row.querySelector('[data-menu]');
    var btn = row.querySelector('[data-a="menu"]');
    btn.addEventListener('click', function () {
      var open = menu.hidden;
      Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
      menu.hidden = !open;
      this.setAttribute('aria-expanded', String(open));
      if (open && btn.closest('.team-act')) {
        window.ADspaceMenu.place(btn, menu);
      }
    });
  }
  window.ADspaceMenu.onScroll(function () {
    Array.prototype.forEach.call(document.querySelectorAll('.team-act .kmenu'), function (m) { m.hidden = true; });
  });

  var editingContact = null;
  function openContact(ct) {
    editingContact = ct || null;
    openSheet('crmContactBox');
    $('crmContactTitle').textContent = ct ? 'Edit contact' : 'Add contact';
    $('ctSave').textContent = ct ? 'Save' : 'Add contact';
    $('ctSalutation').value = ct ? (ct.salutation || '') : '';
    $('ctName').value = ct ? (ct.name || '') : '';
    $('ctRole').value = ct ? (ct.role || '') : '';
    $('ctPhone').value = ct ? (ct.phone || '') : '';
    /* A username alone: a number is the Phone's, never drawn behind the @
       (2026-12-06). A number kept as the WhatsApp is kept by the save. */
    $('ctWa').value = ct ? waHandle(ct.whatsapp) : '';
    $('ctWa').dataset.was = $('ctWa').value;
    $('ctEmail').value = ct ? (ct.email || '') : '';
    $('ctLang').value = ct && ct.lang === 'zh' ? 'zh' : 'en';
    $('ctPrimary').checked = ct ? Boolean(ct.is_primary) : !state.contacts.length;
    msg('ctMsg', '');
    /* Nothing is focused when the sheet opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the form,
       and the first field is rarely the one somebody came to change. */
  }
  function shutContact() { shutSheet('crmContactBox'); editingContact = null; state.dfContact = null; }
  $('crmAddContact').addEventListener('click', function () { openContact(null); });
  $('ctCancel').addEventListener('click', shutContact);

  $('ctSave').addEventListener('click', function () {
    var name = val('ctName');
    if (!name) { msg('ctMsg', 'A contact needs a name.', 'err'); $('ctName').focus(); return; }
    if (val('ctEmail') && !ADspaceWords.emailOk(val('ctEmail'))) { msg('ctMsg', 'Enter a valid email address.', 'err'); $('ctEmail').focus(); return; }
    var phone = val('ctPhone'), waU = waUser(val('ctWa'));
    if (waU && !waIsNumber(waU) && !waUserOk(waU)) {
      msg('ctMsg', 'A WhatsApp username uses letters, numbers, full stops and underscores.', 'err');
      $('ctWa').focus(); return;
    }
    var row = {
      salutation: $('ctSalutation').value || null,
      name: name, role: val('ctRole') || null, phone: phone || null,
      whatsapp: waStore(val('ctWa'), phone),
      email: val('ctEmail') || null, lang: $('ctLang').value,
      is_primary: $('ctPrimary').checked
    };
    /* Sent only where the field changed, so an edit to the name never
       touches how the person is reached. */
    if (editingContact && val('ctWa') === ($('ctWa').dataset.was || '').trim()) {
      /* The box left as it was: a username or a WhatsApp number of its own
         stays; a WhatsApp that was the phone (or none) follows the phone. */
      var wasWa = String(editingContact.whatsapp || '').trim();
      if (waHandle(wasWa) || (wasWa && waDigits(wasWa) !== waDigits(editingContact.phone))) delete row.whatsapp;
    }
    /* A new main contact is the contact saved, then the swap in one
       transaction (`client_contact_make_primary`): a swap that fails leaves
       the old main contact, never a client with none. */
    var swap = row.is_primary && state.contacts.some(function (c) {
      return c.is_primary && !(editingContact && c.id === editingContact.id);
    });
    var write = Object.assign({}, row);
    if (swap) write.is_primary = false;
    var after = function (r) {
      if (r.error) { msg('ctMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('ctMsg', 'Not saved. The database refused the request.', 'err'); return; }
      var newId = r.data[0].id;
      var done = function (swapped) {
        log(editingContact ? 'contact.edited' : 'contact.added', state.client.name + ' · ' + name,
          editingContact ? changed(editingContact, Object.assign({}, row, { is_primary: swapped ? true : Boolean(editingContact.is_primary) }), [['salutation', 'Salutation'], ['name', 'Name'], ['role', 'Role'], ['phone', 'Phone'],
            ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['lang', 'Language'], ['is_primary', 'Primary contact']]) : (row.role || ''));
        var fromForm = !editingContact && state.dfContact;
        shutContact();
        if (!swapped && swap) msg('crmWorkMsg', 'Saved. The primary contact was not changed: the database refused the request.', 'err');
        if (fromForm && !row.is_primary && mayPart('clients.billing', 'work')) dfBillTo(newId, name); else loadContacts();
      };
      if (!swap) { done(false); return; }
      db.rpc('client_contact_make_primary', { p_contact: newId }).then(function (q) {
        done(Boolean(!q.error && q.data && q.data.ok));
      }).catch(function () { done(false); });
    };
    if (editingContact) {
      db.from('client_contacts').update(write).eq('id', editingContact.id).select('id').then(after);
    } else {
      write.client_id = state.client.id;
      db.from('client_contacts').insert(write).select('id').then(after);
    }
  });

  function makePrimary(ct) {
    db.rpc('client_contact_make_primary', { p_contact: ct.id }).then(function (r) {
      var d = r.data || {};
      if (r.error || !d.ok) {
        msg('crmWorkMsg', r.error && /function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.'
          : 'Not saved. The database refused the request.', 'err');
        loadContacts(); return;
      }
      log('contact.primary', { name: state.client.name + ' · ' + ct.name, id: state.client.id }, '');
      loadContacts();
    }).catch(function () { msg('crmWorkMsg', 'Not saved. Please try again.', 'err'); });
  }
  function archiveContact(ct, away) {
    var patch = away ? { archived_at: new Date().toISOString(), is_primary: false }
                     : { archived_at: null };
    db.from('client_contacts').update(patch).eq('id', ct.id).select('id').then(function (r) {
      if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log(away ? 'contact.removed' : 'contact.restored', state.client.name + ' · ' + ct.name, '');
      if (away) undoBar(ct.name + ' removed.', function () { archiveContact(ct, false); }, $('crmContacts'));
      loadContacts();
    });
  }

  /* Removed is not deleted, and both are wanted for different reasons.
     A person leaves a company and the record of the calls we had with them,
     the letter addressed to them and the billing contact they were still have
     to make sense, so Remove hides the row and keeps all of that readable.
     PDPA pulls the other way: personal data we no longer need should not be
     kept for ever, and a contact keyed in by mistake should be able to go.
     So it is Void then Delete, as it is for a letter: remove first, then an
     admin can take the row out for good. Both foreign keys to a contact are
     `on delete set null`, and a request keeps the name it was raised under as
     text, so nothing that survives is left pointing at a hole. */
  function purgeContact(ct) {
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: ct.name + ' will be deleted from this client. '
          + 'Calls, letters and requests keep the name as it was written at the time. This cannot be undone.',
      go: 'Delete',
      tone: 'danger',
      field: { label: 'Type the contact name to confirm', placeholder: ct.name, match: ct.name, need: 'Type the contact name to confirm.', mismatch: 'The contact name does not match.' }
    }, function () {
      db.from('client_contacts').delete().eq('id', ct.id).select('id').then(function (r) {
        if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('crmWorkMsg', 'Not deleted. The database refused the request.', 'err'); return; }
        log('contact.deleted', { name: state.client.name + ' · ' + ct.name, id: state.client.id }, ct.email || '');
        msg('crmWorkMsg', 'Deleted.', 'ok');
        loadContacts();
        loadRequests();
      });
    });
  }

  /* One line with an Undo on it, for the few seconds after a removal when a
     person realises. Nothing is lost either way; this is only the fast path. */
  var undoTimer = null;
  function undoBar(text, undo, host) {
    /* Drawn where the act happened when it was not on a record (the list's
       Select, 2026-10-07): one line under `host`. */
    if (host && host.parentNode) { window.ADspaceAdmin.undoHere(text, undo, host); return; }
    var bar = $('crmUndo');
    bar.hidden = false;
    bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
    bar.querySelector('button').addEventListener('click', function () { bar.hidden = true; undo(); });
    clearTimeout(undoTimer);
    undoTimer = setTimeout(function () { bar.hidden = true; }, 8000);
  }

  // ---- Calls and visits ---------------------------------------------------
  var showRemovedTouches = false;

  /* A client's content meetings (2026-11-27, the user): each month's
     meeting set in My Work is listed among the hand-logged entries, taken
     from the months the record reads once for Engagements (js/engage.js
     `meetings`, under the month's own policy) and never written into
     client_touches, so a meeting moved, cleared or whose month is cancelled
     follows on the next read. A reader not given the months lists none. */
  function monthMeets() {
    var ENG = window.ADspaceEngage, m = ENG && state.client && ENG.meetings ? ENG.meetings(state.client.id) : null;
    return m || { list: [] };
  }
  /* The entries and the months' meetings in one order, the latest day
     first; on one day a month's meeting leads, the entries keep theirs. */
  function callsInOrder() {
    var day = function (d) { return String(d || '').length > 10 ? ADspaceClock.day(d) : String(d || ''); };
    var rows = monthMeets().list.map(function (e, i) { return { day: day(e.meeting_at), i: i, e: e }; })
      .concat((state.touches || []).map(function (t, i) { return { day: day(t.happened_at), i: 1000 + i, t: t }; }));
    return rows.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : a.i - b.i; });
  }

  function loadTouches() {
    var box = $('crmTouches');
    if (!box.querySelector('.touch')) skeleton(box, 3);
    var id = state.client.id;
    db.from('client_touches').select('*').eq('client_id', id)
      .order('happened_at', { ascending: false }).order('created_at', { ascending: false })
      .then(function (r) {
        if (!state.client || state.client.id !== id) return;
        if (r.error) { state.touchesRead = null; failLine(box, 'Calls and visits', r.error.message, loadTouches); ovFailed('calls', true); return; }
        ovFailed('calls', false);
        var all = r.data || [];
        state.touches = all.filter(function (t) { return !t.archived_at; });
        state.touchesGone = all.filter(function (t) { return t.archived_at; });
        state.touchesRead = id;
        drawCalls();
      });
  }
  /* The list from what is held: the entries as last read, the months'
     meetings as last read for Engagements; drawn again when either answers. */
  function drawCalls() {
    var box = $('crmTouches');
    if (!box || !state.client || state.touchesRead !== state.client.id) return;
    var mm = monthMeets();
    partN('crmTouches', state.touches.length + mm.list.length);
    paintSummary();
    var gone = state.touchesGone || [];
    box.innerHTML = '';
    var rows = callsInOrder();
    if (!rows.length && !mm.failed) {
      box.innerHTML = '<div class="empty">No entries.</div>';
    }
    if (mm.failed) {
      box.insertAdjacentHTML('beforeend', '<p class="msg">Could not load the content meetings. <button class="linkbtn" type="button" data-a="meetsretry">Try again</button></p>');
      box.querySelector('[data-a="meetsretry"]').addEventListener('click', function () { loadEngage(true); });
    }
    rows.forEach(function (x) { box.appendChild(x.e ? monthMeetRow(x.e) : touchRow(x.t, false)); });
    if (gone.length) {
      var t = document.createElement('button');
      t.type = 'button'; t.className = 'btn btn-quiet btn-sm crm-removed-toggle';
      t.textContent = (showRemovedTouches ? 'Hide ' : 'Show ') + gone.length +
        ' removed ' + (gone.length === 1 ? 'entry' : 'entries');
      t.addEventListener('click', function () { showRemovedTouches = !showRemovedTouches; drawCalls(); });
      box.appendChild(t);
      if (showRemovedTouches) gone.forEach(function (tc) { box.appendChild(touchRow(tc, true)); });
    }
  }

  /* A month's meeting as a row of the list: its day, Meeting, the month it
     is for, who leads it, its time, length and place, its link while
     ahead, and the month itself, where it is changed. */
  function monthWord(e) { return ADspaceClock.month(e.period + '-01'); }
  function monthMeetLine(e) {
    var at = new Date(e.meeting_at);
    var ch = window.ADspaceWords.line.meetChannel[e.meeting_channel] || '';
    return [clockOf(at), lengthWord(e.meeting_minutes), ch].filter(Boolean).join(' · ');
  }
  function monthMeetAhead(e) {
    return new Date(e.meeting_at).getTime() + (Number(e.meeting_minutes) || 30) * 60000 > Date.now();
  }
  function openMonth() {
    var c = state.client;
    goTo('/admin/?s=work&view=months&wc=' + encodeURIComponent(c.slug || c.id), 'work');
  }
  function monthMeetRow(e) {
    var lead = salesByName(e.meeting_owner_id);
    var link = monthMeetAhead(e) && e.meeting_channel !== 'onsite' && window.ADspaceWords.absUrl(e.meeting_link || '');
    var row = document.createElement('div');
    row.className = 'touch is-month';
    row.setAttribute('data-month', e.id);
    row.innerHTML =
      '<div class="touch-when"><b>' + esc(niceDate(e.meeting_at)) + '</b>' +
        '<span class="tone">' + esc(KIND_WORD.meeting) + '</span></div>' +
      '<div class="touch-body">' +
        '<p class="touch-summary">' + esc('Content meeting · ' + monthWord(e)) + '</p>' +
        '<p class="touch-meta">' + esc(['My Work', lead ? 'led by ' + lead : ''].filter(Boolean).join(' · ')) + '</p>' +
        '<div class="touch-meet"><span>' + esc(monthMeetLine(e)) + '</span>' +
          (link ? '<a class="plink" href="' + esc(link) + '" target="_blank" rel="noopener">' +
            '<span class="plink-text">' + esc(link.replace(/^https:\/\//, '')) + '</span></a>' : '') +
        '</div>' +
      '</div>' +
      '<div class="touch-actions">' +
        (bridge.may && bridge.may('ops', 'view') ? '<button class="btn btn-quiet btn-sm" data-a="month" type="button">Open month</button>' : '') +
      '</div>';
    var go = row.querySelector('[data-a="month"]');
    if (go) go.addEventListener('click', openMonth);
    return row;
  }

  function touchRow(tc, removed) {
    var open = tc.next_action && !tc.done_at;
    var due = open && tc.next_at && tc.next_at < today();
    var row = document.createElement('div');
    row.className = 'touch' + (due ? ' is-due' : '') + (removed ? ' is-off' : '');
    row.innerHTML =
      '<div class="touch-when"><b>' + esc(niceDate(tc.happened_at)) + '</b>' +
        '<span class="tone">' + esc(KIND_WORD[tc.kind] || tc.kind) + '</span>' +
        (removed ? '<span class="tone is-off">Removed</span>' : '') + '</div>' +
      '<div class="touch-body">' +
        '<p class="touch-summary">' + esc(tc.summary) + '</p>' +
        '<p class="touch-meta">' +
          [tc.contact_name ? 'With ' + tc.contact_name : '', whoLogged(tc) ? 'by ' + whoLogged(tc) : '',
           tc.updated_at ? 'edited' : '']
            .filter(Boolean).map(esc).join(' · ') +
        '</p>' +
        meetLine(tc, removed) +
        (tc.next_action ? '<p class="touch-next' + (due ? ' is-due' : '') + (tc.done_at ? ' is-done' : '') + '">' +
          (tc.done_at ? 'Done: ' : 'Next: ') + esc(tc.next_action) +
          (tc.next_at ? ' · by ' + esc(niceDate(tc.next_at)) : '') +
          (due ? ' · overdue' : '') + '</p>' : '') +
      '</div>' +
      '<div class="touch-actions">' +
        /* The commonest act stays on the row (Done, Reopen); Edit, Remove,
           Restore and Delete are the row's ⋯ as a contact's are, Delete
           last (2026-10-10). */
        (!removed && open ? '<button class="btn btn-sm" data-a="done" type="button">Done</button>' : '') +
        (!removed && tc.done_at ? '<button class="btn btn-quiet btn-sm" data-a="undone" type="button">Reopen</button>' : '') +
        '<span class="team-act">' +
          '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' +
            (removed
              ? ADspaceMenu.items([[], [], [], [], [{ a: 'restore', label: 'Restore' }],
                  [{ a: 'purge', label: 'Delete', need: 'clients.calls:manage' }]])
              : ADspaceMenu.items([[], [{ a: 'edit', label: 'Edit', need: 'clients.calls:work' }], [], [], [],
                  [{ a: 'del', label: 'Remove', need: 'clients.calls:work', attrs: 'data-soft' }]])) +
          '</div>' +
        '</span>' +
      '</div>';
    wireMenu(row);
    var on = function (a, fn) { var el = row.querySelector('[data-a="' + a + '"]'); if (el) el.addEventListener('click', fn); };
    on('edit',    function () { openTouch(tc); });
    on('done',    function () { markDone(tc, true); });
    on('undone',  function () { markDone(tc, false); });
    on('del',     function () { archiveTouch(tc, true); });
    on('restore', function () { archiveTouch(tc, false); });
    on('purge',   function () { purgeTouch(tc); });
    on('meet',    function (ev) { bookMeet(tc, 'create', ev.currentTarget); });
    on('msgshow', function (ev) {
      var b = ev.currentTarget, pre = row.querySelector('.touch-msgtext');
      if (!pre) return;
      if (pre.hidden) pre.textContent = touchMessage(tc);
      pre.hidden = !pre.hidden;
      b.textContent = pre.hidden ? 'Show' : 'Hide';
      b.setAttribute('aria-expanded', String(!pre.hidden));
    });
    on('msgcopy', function (ev) { window.ADspaceAdmin.waCopy(ev.currentTarget, touchMessage(tc), { purpose: 'meeting', client: tc.client_id, to_name: tc.contact_name || null }); });
    return row;
  }

  /* A removed entry goes for good (Clients: Calls at Manage, re-checked by
     the table's delete policy), asked first, with no restore. */
  function purgeTouch(tc) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: 'This ' + (KIND_WORD[tc.kind] || 'entry').toLowerCase() + ' on ' + niceDate(tc.happened_at) +
          ' will be deleted from this client. This cannot be undone.',
      go: 'Delete',
      tone: 'danger'
    }, function () {
      db.from('client_touches').delete().eq('id', tc.id).select('id').then(function (r) {
        if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('crmWorkMsg', 'Not deleted. The database refused the request.', 'err'); return; }
        log('client.touch_deleted', state.client, (KIND_WORD[tc.kind] || '') + ' · ' + niceDate(tc.happened_at));
        msg('crmWorkMsg', 'Deleted.', 'ok');
        loadTouches();
      }).catch(function (e) { msg('crmWorkMsg', (e && e.message) || 'Not deleted.', 'err'); });
    });
  }

  /* A meeting booked outside a month (2026-10-05): its time and length, the
     link to join while it is still ahead, and Create Google Meet where it has
     a time ahead and no link yet, through the same meet-create the month's
     content meeting uses. */
  var MEET_LINK = /^https:\/\/([a-z0-9-]+\.)*(meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com)\//i;
  /* Hours and minutes in Malaysia, wherever the browser is. */
  function myt(d) { var x = new Date(d.getTime() + window.ADspaceClock.OFFSET); return { h: x.getUTCHours(), m: x.getUTCMinutes() }; }
  function clockOf(d) { return window.ADspaceClock.clock(d); }
  function lengthWord(n) {
    n = Number(n) || 30;
    return n < 60 ? n + ' min' : (n % 60 ? (n / 60) + ' hours' : (n === 60 ? '1 hour' : (n / 60) + ' hours'));
  }
  function meetLine(tc, removed) {
    if (tc.kind !== 'meeting' || (!tc.meet_at && !tc.meet_link)) return '';
    var at = tc.meet_at ? new Date(tc.meet_at) : null;
    var ahead = at && at.getTime() + (Number(tc.meet_minutes) || 30) * 60000 > Date.now();
    var parts = at ? [clockOf(at), lengthWord(tc.meet_minutes)] : [];
    var acts = '';
    if (!removed && ahead && tc.meet_link) {
      acts += '<a class="plink" href="' + esc(tc.meet_link) + '" target="_blank" rel="noopener">' +
        '<span class="plink-text">' + esc(tc.meet_link.replace(/^https:\/\//, '')) + '</span></a>';
    }
    if (!removed && ahead && !tc.meet_link) {
      acts += '<button class="btn btn-sm" data-a="meet" data-gate="meet" data-need="clients.calls:work" type="button">Create Google Meet</button>';
    }
    /* The message to the client (2026-10-31): the team's Meeting message
       filled from this meeting, shown and copied to paste into the
       client's WhatsApp group; nothing is sent from here. */
    var note = !removed && ahead && at ? '<div class="touch-msgrow"><span>Message to client</span>' +
      '<button class="btn btn-sm" data-a="msgshow" type="button" aria-expanded="false">Show</button>' +
      '<button class="btn btn-sm" data-a="msgcopy" type="button"><span>Copy</span></button></div>' +
      '<pre class="eng-meetmsg-text touch-msgtext" hidden></pre>' : '';
    return '<div class="touch-meet"><span>' + esc(parts.join(' · ')) + '</span>' + acts + '</div>' + note +
      '<p class="msg touch-meetmsg" hidden></p>';
  }
  function touchMessage(tc) {
    var ops = window.ADspaceOps, link = String(tc.meet_link || '');
    if (!ops || !ops.meetingMessage) return '';
    var channel = /meet\.google\.com/i.test(link) ? 'Google Meet' : /zoom\.us/i.test(link) ? 'Zoom' : /teams\./i.test(link) ? 'Microsoft Teams' : '';
    return ops.meetingMessage({ at: tc.meet_at, minutes: tc.meet_minutes, online: Boolean(link), channel: channel, link: link });
  }
  function meetAsk(tc, action, done) {
    if (!db.functions || !db.functions.invoke) { done({ error: 'meet-not-set-up' }); return; }
    db.functions.invoke('meet-create', { body: { touchId: tc.id, action: action } })
      .then(function (r) { done(r.error ? { error: 'unreachable' } : (r.data || {})); })
      .catch(function () { done({ error: 'unreachable' }); });
  }
  function meetWords(d) {
    var ops = window.ADspaceOps;
    if (ops && ops.meetSaid) return ops.meetSaid(d);
    return 'Google Meet could not be reached. Paste a link instead.';
  }
  function bookMeet(tc, action, btn) {
    var row = btn && btn.closest('.touch');
    var line = row && row.querySelector('.touch-meetmsg');
    if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
    meetAsk(tc, action, function (d) {
      if (d.link || d.deleted) {
        log('client.touch_edited', state.client, 'Meeting · ' + (d.link ? 'Google Meet created' : 'Google Meet removed'));
        loadTouches();
        return;
      }
      if (btn) { btn.disabled = false; btn.textContent = 'Create Google Meet'; }
      if (line) { line.hidden = false; line.className = 'msg err touch-meetmsg'; line.textContent = meetWords(d); }
      else msg('crmWorkMsg', meetWords(d), 'err');
    });
  }

  function markDone(tc, done) {
    db.from('client_touches').update({ done_at: done ? new Date().toISOString() : null })
      .eq('id', tc.id).select('id').then(function (r) {
        if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
        log(done ? 'client.action_done' : 'client.action_reopened', state.client.name, tc.next_action || '');
        loadTouches();
      });
  }
  function archiveTouch(tc, away) {
    db.from('client_touches').update({ archived_at: away ? new Date().toISOString() : null })
      .eq('id', tc.id).select('id').then(function (r) {
        if (r.error) { msg('crmWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('crmWorkMsg', 'Not saved. The database refused the request.', 'err'); return; }
        log(away ? 'client.touch_removed' : 'client.touch_restored', state.client.name, KIND_WORD[tc.kind] || '');
        if (away) undoBar('Call or visit removed.', function () { archiveTouch(tc, false); }, $('crmTouches'));
        loadTouches();
      });
  }

  var editingTouch = null;
  function openTouch(tc) {
    editingTouch = tc || null;
    openSheet('crmTouchBox');
    $('crmTouchTitle').textContent = tc ? 'Edit entry' : 'Log call';
    $('tcSave').textContent = 'Save';
    $('tcKind').value = tc ? (tc.kind || 'call') : 'call';
    $('tcDate').value = tc ? (tc.happened_at || today()) : today();
    $('tcWith').value = tc ? (tc.contact_name || '') : '';
    $('tcSummary').value = tc ? (tc.summary || '') : '';
    $('tcNext').value = tc ? (tc.next_action || '') : '';
    $('tcNextAt').value = tc ? (tc.next_at || '') : '';
    var at = tc && tc.meet_at ? new Date(tc.meet_at) : null;
    var hm = at ? myt(at) : null;
    $('tcTime').value = hm ? (hm.h < 10 ? '0' : '') + hm.h + ':' + (hm.m < 10 ? '0' : '') + hm.m : '';
    $('tcMins').value = String(tc && tc.meet_minutes || 30);
    $('tcLink').value = tc ? (tc.meet_link || '') : '';
    meetFields();
    if (!tc) {
      var main = state.contacts.filter(function (c) { return c.is_primary; })[0];
      if (main) $('tcWith').value = main.name;
    }
    msg('tcMsg', '');
    /* Nothing is focused when the sheet opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the form,
       and the first field is rarely the one somebody came to change. */
  }
  /* Time, length and link belong to a meeting alone. */
  function meetFields() { $('tcMeetRow').hidden = $('tcKind').value !== 'meeting'; }
  $('tcKind').addEventListener('change', meetFields);
  function shutTouch() { shutSheet('crmTouchBox'); editingTouch = null; }
  $('crmAddTouch').addEventListener('click', function () { openTouch(null); });
  /* The head's Log call opens the same sheet, the record staying on its pane. */
  $('crmLogCall').addEventListener('click', function () { openTouch(null); });
  if ($('crmFbAsk')) $('crmFbAsk').addEventListener('click', function () { if (state.client) askFeedback(state.client); });
  $('tcCancel').addEventListener('click', shutTouch);

  $('tcSave').addEventListener('click', function () {
    var summary = val('tcSummary');
    if (!summary) { msg('tcMsg', 'A summary is required.', 'err'); $('tcSummary').focus(); return; }
    var row = {
      kind: $('tcKind').value,
      happened_at: $('tcDate').value || today(),
      contact_name: val('tcWith') || null,
      summary: summary,
      next_action: val('tcNext') || null,
      next_at: $('tcNextAt').value || null,
      meet_at: null, meet_minutes: null, meet_link: null
    };
    if (row.kind === 'meeting') {
      var link = val('tcLink');
      if (link && !MEET_LINK.test(link)) {
        msg('tcMsg', 'Enter a Google Meet, Zoom or Teams link.', 'err'); $('tcLink').focus(); return;
      }
      var time = $('tcTime').value;
      /* The time is Malaysia's, wherever the colleague is. */
      row.meet_at = time ? new Date(row.happened_at + 'T' + time + ':00' + window.ADspaceClock.SUFFIX).toISOString() : null;
      row.meet_minutes = Number($('tcMins').value) || 30;
      row.meet_link = link || null;
    }
    var was = editingTouch;
    var after = function (r) {
      if (r.error) { msg('tcMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('tcMsg', 'Not saved. The database refused the request.', 'err'); return; }
      /* A Google Meet already booked follows the entry: moved with its time,
         taken off the calendar when the entry is no longer a meeting at a
         time. */
      if (was && was.meet_event_id) {
        var gone = row.kind !== 'meeting' || !row.meet_at;
        var before = was.meet_at ? new Date(was.meet_at).getTime() : 0;
        var moved = !gone && (new Date(row.meet_at).getTime() !== before || row.meet_minutes !== was.meet_minutes);
        if (gone || moved) meetAsk({ id: was.id }, gone ? 'delete' : 'create', function () { loadTouches(); });
      }
      log(was ? 'client.touch_edited' : 'client.touch', state.client.name,
          KIND_WORD[row.kind] + (row.next_action ? ' · next: ' + row.next_action : ''));
      shutTouch();
      loadTouches();
      // The first call or visit is what makes a lead contacted. Read from
      // `was`, since shutTouch() above has already let go of editingTouch:
      // an old entry edited never moves the lead (audit 2026-11-15).
      if (!was && (state.client.stage || 'lead') === 'lead') {
        writeClient(state.client.id, { stage: 'contacted' }).then(function (q) {
          if (q.error || !(q.data || []).length) { msg('crmWorkMsg', 'Saved. The stage was not moved to Contacted: the database refused the request.', 'warn'); return; }
          var spent = daysSince(state.client.stage_since) === 0 ? 'the same day' : 'after ' + (ageWord(state.client) || 'no time');
          state.client.stage = 'contacted';
          var mine = state.clients.filter(function (x) { return x.id === state.client.id; })[0];
          if (mine) mine.stage = 'contacted';
          log('client.stage', state.client, 'Contacted ' + spent);
          refreshClient(state.client, function () { openClient(state.client); });
        });
      }
    };
    if (editingTouch) {
      row.updated_at = new Date().toISOString();
      db.from('client_touches').update(row).eq('id', editingTouch.id).select('id').then(after);
    } else {
      row.client_id = state.client.id;
      row.by_whom = (bridge.me && bridge.me() && bridge.me().name) || actor() || null;
      db.from('client_touches').insert(row).select('id').then(after);
    }
  });

  // ---- Engagements --------------------------------------------------------
  /* The record's Engagements pane (2026-10-10): the client's work by content
     month, its reports included, drawn by js/engage.js. This file keeps the
     pane's head (the ways into the work, while the client is Active), the
     tab's place on the strip, and the month line under the name, which is
     read from the same answer. */
  var ENGAGED = ['active', 'paused', 'past'];
  function loadEngage(fresh) {
    var c = state.client, ENG = window.ADspaceEngage;
    if (!c || !ENG) return;
    paintEngage();
    if (!fresh && ENG.loaded(c.id)) return;
    ENG.load(c, function (got) {
      if (!state.client || state.client.id !== got.id) return;
      paintEngage();
      paintMonthLine(state.client); railNext(state.client); wireGo($('crmNextBlock')); lastRule();
    });
  }

  function paintEngage() {
    var c = state.client, ENG = window.ADspaceEngage;
    if (!c || !ENG) return;
    /* The tab is drawn for a client engaged now or before, or one holding
       anything there; a lead's waits for the answer. */
    var show = ENGAGED.indexOf(c.stage) > -1 || ENG.holds(c.id);
    if (show !== engShown) {
      engShown = show;
      if (GROUP_OF[pane] === 'engagements' || pane === 'engagements') { showPane(pane); setUrl(); }
    }
    paintEngageActions(c);
    ENG.paint($('crmWorkList'), c, $('crmEngageMsg'));
    /* The months answered: their meetings join Calls and visits. */
    drawCalls();
  }

  function paintEngageActions(c) {
    var act = $('crmEngageActions');
    // Nothing is started for a client who is not Active, so the head waits.
    if (c.stage !== 'active') { act.innerHTML = ''; return; }
    var PLUS = window.ADspaceIcons.glyph('plus');
    /* A way to another console page carries the chevron after its words,
       never the leaving mark: it opens in this tab (2026-10-22, CLI-5). */
    var CHEVR = window.ADspaceIcons.glyph('chevron');
    /* Each way into the work is offered where it can be taken: Enable Content
       Review writes the client (Clients at Work, or Content Review settings
       at Work, as `clients_update` asks), New campaign makes one (Campaigns
       at Work). A View group was offered both (audit, 2026-10-03). */
    var canReview = c.review_hidden
      ? (bandMay(c.stage, 'work') || mayPart('review.settings', 'work')) && (!bridge.moduleOn || bridge.moduleOn('review'))
      : mayPart('review', 'view');
    var canCamp = mayPart('campaigns.campaigns', 'work');
    act.innerHTML =
      (!canReview ? ''
        : c.review_hidden
        ? '<button class="btn btn-quiet btn-sm btn-icon" id="crmReviewOn" type="button">' + PLUS + '<span>Enable Content Review</span></button>'
        : '<button class="btn btn-quiet btn-sm btn-icon" id="crmGoReview" type="button"><span>Open Content Review</span>' + CHEVR + '</button>') +
      (canCamp ? '<button class="btn btn-quiet btn-sm btn-icon" id="crmGoCampaign" type="button">' + PLUS + '<span>New campaign</span></button>' : '') +
      /* A month is made in My Work (2026-10-31): this opens its sheet there
         on the client. */
      (mayPart('ops', 'work') ? '<button class="btn btn-quiet btn-sm btn-icon" id="crmNewMonth" type="button">' + PLUS + '<span>New month</span></button>' : '');
    var nm = $('crmNewMonth');
    if (nm) nm.addEventListener('click', function () {
      goTo('/admin/?s=work&view=months&wc=' + encodeURIComponent(keyOf(c)) + '&new=month', 'work');
    });
    var on = $('crmReviewOn');
    /* The way back from Remove from Content Review: never asks, and a
       refused write is named rather than taken for done. */
    if (on) on.addEventListener('click', function () {
      on.disabled = true;
      writeClient(c.id, { review_hidden: false }).then(function (r) {
        if (r.error || !r.data || !r.data.length) {
          on.disabled = false;
          msg('crmEngageMsg', r.error ? r.error.message : 'Not saved. The database refused the request.', 'err');
          return;
        }
        c.review_hidden = false;
        log('client.review_on', c, '');
        goTo('/admin/?s=review&client=' + encodeURIComponent(keyOf(c)), 'review');
      }).catch(function (e) { on.disabled = false; msg('crmEngageMsg', (e && e.message) || String(e), 'err'); });
    });
    var go = $('crmGoReview');
    if (go) go.addEventListener('click', function () {
      goTo('/admin/?s=review&client=' + encodeURIComponent(keyOf(c)), 'review');
    });
    var nc = $('crmGoCampaign');
    if (nc) nc.addEventListener('click', function () {
      goTo('/admin/?s=campaigns&new=' + encodeURIComponent(c.id), 'campaigns');
    });
  }
  /* Into another section as an Engagements row opens one: the address,
     then the section, never a reload of the console (CLI-5). */
  function goTo(url, section) {
    if (!bridge.show) { location.href = url; return; }
    history.replaceState(null, '', url);
    if (section === 'review' && bridge.restore) bridge.restore();
    else bridge.show(section);
  }
  if (window.ADspaceEngage) {
    window.ADspaceEngage.onData(function (c) {
      if (state.client && state.client.id === c.id) { paintEngage(); paintMonthLine(state.client); railNext(state.client); wireGo($('crmNextBlock')); lastRule(); }
    });
  }

  var DOTS = window.ADspaceIcons.glyph('more');

  // ---- Services on a client -----------------------------------------------
  /* What the client asked for, was quoted, and confirmed. Each line keeps its
     own label and rate, so a later price change does not rewrite history. The
     confirmed total (else the quoted total) is written back to deal_value, so
     the list and the pipeline carry it without a join. */
  var catalog = null;
  function loadCatalog(then) {
    if (catalog) { then(catalog); return; }
    /* A category's order is position, then slug, as `rate_card_move` reads
       it (2026-11-25). */
    db.from('services').select('*').order('position').order('slug').then(function (r) {
      catalog = r.data || [];
      then(catalog);
    }, function () { catalog = []; then(catalog); });
  }
  /* qty × the billed rate × months. A one-time line has one month. The billed
     rate is the catalogue rate carrying its term adjustment, worked out once
     in money.js so this, the letter and the client's page cannot disagree. */
  function rateOf(l) { return MON.rateFor(l.rate, l.tenure, l.term_adjust, l.term_pct); }
  function amountOf(l) { return Number(l.qty || 0) * rateOf(l) * Math.max(1, Number(l.tenure || 1)); }
  /* A start kept as a month (older lines) reads as its first day. */
  function startDay(s) { s = String(s || ''); return s.length === 7 ? s + '-01' : s; }
  function termWord(l) {
    var n = Math.max(1, Number(l.tenure || 1));
    if (n === 1 && !l.start_on) return '';
    return (n > 1 ? n + ' months' : '') + (l.start_on ? (n > 1 ? ' from ' : 'From ') + niceDate(startDay(l.start_on)) : '');
  }
  // Named where the figure changes, so a rate that is not the rate card's is
  // never something the reader has to work out for themselves. It says nothing
  // where the line is billed at the rate that was typed, because then there is
  // nothing to explain.
  function adjWord(l) { return MON.termNote(l.tenure, l.term_adjust, l.term_pct); }

  /* A removed line is kept, never deleted (a letter may have quoted it), so
     its way back outlives the Undo: shown on asking, with Restore, as a
     removed contact or call is (the user's delete audit, 2026-10-07). */
  var showRemovedServices = false;

  /* `failed` hears a read that failed, so a caller waiting on the lines
     (Issue letter read again after `stale`) says so where it is. */
  /* `quotesDone`: called once the quotations read after the lines are
     painted (a quotation approved says its outcome over them). */
  function loadServices(after, failed, quotesDone) {
    var box = $('crmServices');
    if (!box.querySelector('.crm-table')) skeleton(box, 3);
    var fail = function (m) {
      failLine(box, 'Services', m, loadServices); ovFailed('services', true);
      if (failed) failed(m);
    };
    loadCatalog(function () {
      db.from('client_services').select('*').eq('client_id', state.client.id)
        .order('created_at').then(function (r) {
          if (r.error) { fail(r.error.message); return; }
          ovFailed('services', false);
          var all = r.data || [];
          state.services = all.filter(function (l) { return !l.archived_at; });
          state.servicesGone = all.filter(function (l) { return l.archived_at; });
          state.servicesQuoted = {};
          paintServices();
          paintDeal();
          paintSummary();
          quotedLines();
          loadQuotes(quotesDone);
          if (after) after();
        }).catch(function (e) { fail((e && e.message) || ADspaceWords.en.offline); });
    });
  }

  /* A client's quotations (js/quotes.js): read after the lines, since a
     quotation knows its lines by them, and painted above them. */
  function liveMap() {
    var live = {};
    (state.documents || []).forEach(function (d) {
      if (!DOCS || !DOCS.liveDoc(d)) return;
      ((state.docMap || {})[d.id] || []).forEach(function (id) { live[id] = d.number; });
    });
    return live;
  }
  /* The Letter of Offer is no longer issued (2026-11-12, the user: the
     quotation is the one contract; letters issued before stay as they
     are), so the pane's blue is the quotation's. */
  function paintDeal() {
    if (!state.client) return;
    var quotes = (state.quotes || []).filter(function (q) { return !q.removed_at; });
    var build = $('qtBuild');
    /* An awaiting website quotation's blue is Send quotation once its
       template is on, else Publish (2026-10-31). */
    var sends = Array.prototype.slice.call(document.querySelectorAll('#crmQuotes .qt-dl')).map(function (dl) {
      return dl.querySelector('[data-a="send"]:not([hidden])') || dl.querySelector('[data-a="publish"]');
    }).filter(Boolean);
    /* A signed quotation waiting on its check or its review comes first
       (QUOTATION SIGNING, 2026-10-31). */
    var signs = Array.prototype.slice.call(document.querySelectorAll('#crmQuotes .qt-dl [data-a="check"], #crmQuotes .qt-dl [data-a="review"]'));
    var blue = null;
    /* A website quotation waiting for the team comes next (2026-10-29). */
    if (signs.length) blue = signs.length === 1 ? signs[0] : null;
    else if (sends.length === 1) blue = sends[0];
    else if (sends.length) blue = null;
    else if (state.services && state.quotes && !quotes.length) blue = build;
    var gives = Array.prototype.slice.call(document.querySelectorAll('#crmQuotes .qt-dl [data-a="send"], #crmQuotes .qt-dl [data-a="publish"]'));
    [build].concat(gives, signs).forEach(function (b) { if (b) b.classList.toggle('btn-primary', b === blue); });
    /* Build quote is a quiet act in its card's head until it is the
       record's next step (2026-11-13). */
    if (build) build.classList.toggle('btn-quiet', build !== blue);
  }
  function quoteContact() {
    return (state.contacts || []).filter(function (x) { return x.is_primary && !x.archived_at; })[0] ||
      (state.contacts || []).filter(function (x) { return !x.archived_at; })[0];
  }
  function quoteCtx() {
    return { client: state.client, db: db, may: mayPart, msg: msg, services: state.services || [], live: liveMap(),
      undo: undoBar,
      attention: (function () {
        var m = quoteContact();
        return m ? ADspaceWords.person(m.salutation, m.name) : '';
      })(),
      attentionRole: (quoteContact() || {}).role || '',
      contact: quoteContact() || null,
      reload: function (done) { loadQuotes(done); },
      /* Work orders (WORK ORDERS, 2026-12-04): an approved quotation's ⋯
         offers Create work order while none stands for it. */
      workOrders: state.workOrders || null,
      workOrder: function (q, opener) { if (window.ADspaceWorkOrders) window.ADspaceWorkOrders.open(woCtx(), q, null, opener); },
      workOrderPreview: function (q) { if (window.ADspaceWorkOrders) window.ADspaceWorkOrders.preview(woCtx(), q); },
      /* A quotation approved fills Billing and confirms its lines
         (QUOTATION SIGNING, 2026-10-31): both are read again. */
      refresh: function (done) {
        API.withBilling([state.client]).then(function () { paintBilling(state.client); });
        loadServices(null, done, done);
      },
      painted: paintDeal };
  }
  /* `always`: done is called on a refused read too (the letter sheet reads
     again either way). */
  function loadQuotes(done, always) {
    var Q = window.ADspaceQuotes, host = $('crmQuotes');
    if (!Q || !host || !state.client || !mayPart('clients.quotes', 'view')) { if (host) host.hidden = true; return; }
    var id = state.client.id;
    /* The work orders are read beside the quotations, so each quotation is
       painted once knowing whether it has one (WORK ORDERS, 2026-12-04). */
    var wo = readWorkOrders();
    Q.load(quoteCtx(), function (rows, err) {
      if (!state.client || state.client.id !== id) return;
      if (err) { state.quotes = null; failLine(host, 'Quotations', err.message || String(err), function () { loadQuotes(); }); host.hidden = false; if (always && done) done(); return; }
      wo.then(function (got) {
        if (!state.client || state.client.id !== id) return;
        state.quotes = rows;
        state.workOrders = got.rows;
        /* A signed quotation is the contract: `delete_client` refuses
           `has-signed`, so Delete is not drawn (2026-11-27). */
        var del = document.querySelector('[data-a="delclient"]');
        if (del) del.hidden = rows.some(function (q) { return q.signed_at; });
        Q.paint(host, quoteCtx(), rows);
        paintWorkOrders(got);
        paintSummary();
        railNext(state.client); wireGo($('crmNextBlock')); lastRule();
        if (done) done(rows);
      });
    });
  }
  /* A client's work orders (js/workorders.js, WORK ORDERS, 2026-12-04),
     painted under the quotations they come from. */
  function woCtx() {
    return { client: state.client, db: db, may: mayPart, msg: msg, undo: undoBar, team: state.team || [], quotes: state.quotes || [],
      reload: function (done) { loadWorkOrders(done); } };
  }
  function readWorkOrders() {
    var WO = window.ADspaceWorkOrders;
    if (!WO || !state.client || !mayPart('clients.quotes', 'view')) return Promise.resolve({ rows: null, off: true });
    return new Promise(function (ok) { WO.load(woCtx(), function (rows, err) { ok({ rows: err ? null : rows, err: err }); }); });
  }
  function paintWorkOrders(got) {
    var WO = window.ADspaceWorkOrders, host = $('crmWorkOrders');
    if (!host) return;
    if (got.off) { host.hidden = true; return; }
    if (got.err) { failLine(host, WO.WORD, got.err.message || String(got.err), function () { loadWorkOrders(); }); host.hidden = false; return; }
    WO.paint(host, woCtx(), got.rows);
  }
  /* After a work order's own act: it and the quotations' offers again. */
  function loadWorkOrders(done) {
    var id = state.client && state.client.id;
    readWorkOrders().then(function (got) {
      if (!state.client || state.client.id !== id) return;
      state.workOrders = got.rows;
      paintWorkOrders(got);
      repaintQuotes();
      if (done && got.rows) done(got.rows);
    });
  }
  function repaintQuotes() {
    if (window.ADspaceQuotes && state.quotes && $('crmQuotes')) window.ADspaceQuotes.paint($('crmQuotes'), quoteCtx(), state.quotes);
  }

  /* A removed line a Letter of Offer quoted stays for the record (the
     letter's foreign key restricts it), so Delete is drawn only on the
     others; read once, for the removed lines alone, where Documents can be
     read; elsewhere the database names the refusal at the press. */
  function quotedLines() {
    var gone = (state.servicesGone || []).map(function (l) { return l.id; });
    if (!gone.length || !(bridge.may && bridge.may('clients.documents', 'view'))) return;
    db.from('client_document_services').select('service_id').in('service_id', gone).then(function (r) {
      if (r.error) return;
      (r.data || []).forEach(function (x) { state.servicesQuoted[x.service_id] = true; });
      if (showRemovedServices) paintServices();
    }).catch(function () {});
  }

  function deleteService(l) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: l.label + ' will be deleted from this client. This cannot be undone.',
      go: 'Delete',
      tone: 'danger'
    }, function () {
      db.from('client_services').delete().eq('id', l.id).select('id').then(function (r) {
        if (r.error) {
          msg('crmServiceMsg', r.error.code === '23503'
            ? 'A Letter of Offer quotes this service, so it cannot be deleted. Remove it instead.' : svSaid(r.error), 'err');
          return;
        }
        if (!(r.data || []).length) { msg('crmServiceMsg', 'Not deleted. The database refused the request.', 'err'); return; }
        log('client.service_deleted', state.client, l.label);
        msg('crmServiceMsg', 'Deleted.', 'ok');
        loadServices();
      }).catch(function (e) { msg('crmServiceMsg', (e && e.message) || 'Not deleted.', 'err'); });
    });
  }

  /* A record's part is a card, its count beside its title (the user,
     2026-11-13, A to D); none is drawn at nought. */
  function partN(id, n) {
    var el = $(id), part = el && el.closest('.rec-part');
    var hm = part && part.querySelector('.viewhead .headmark');
    if (!hm) return;
    var t = hm.querySelector('.part-n');
    if (!n) { if (t) t.remove(); return; }
    if (!t) { t = document.createElement('span'); t.className = 'tab-n part-n'; hm.appendChild(t); }
    t.textContent = String(n);
  }
  function paintServices() {
    var box = $('crmServices');
    var rows = state.services;
    partN('crmServices', rows.length);
    var gone = state.servicesGone || [];
    var c = state.client;
    box.innerHTML = '';
    if (!rows.length && !(showRemovedServices && gone.length)) {
      // The enquiry as typed at intake stands in until a line is added.
      /* Named as the list is (2026-10-22, SL-10); its way out is the head's
         Add service, offered once on the screen (the user, 2026-10-27). */
      box.innerHTML = '<div class="empty"><span>' + (c.deal_note ? esc(c.deal_note) : 'No service lines.') + '</span></div>';
    } else {
      var table = document.createElement('div');
      table.className = 'crm-table';
      table.innerHTML = '<div class="crm-head svc-row csv-row"><span>Service</span><span class="svc-rate">Qty × rate</span>' +
        '<span class="svc-rate">Amount</span><span>State</span><span></span></div>';
      /* To quote first (it needs a quotation or a letter), then Confirmed,
         then Enquired; each newest first (2026-11-03). */
      var SV_RANK = { quoted: 0, confirmed: 1, enquired: 2 };
      rows.slice().sort(function (a, b) {
        var ra = SV_RANK[a.state] == null ? 3 : SV_RANK[a.state], rb = SV_RANK[b.state] == null ? 3 : SV_RANK[b.state];
        if (ra !== rb) return ra - rb;
        return String(b.created_at || '') < String(a.created_at || '') ? -1 : String(b.created_at || '') > String(a.created_at || '') ? 1 : 0;
      }).forEach(function (l) { table.appendChild(serviceRow(l)); });
      if (showRemovedServices) gone.forEach(function (l) { table.appendChild(serviceRow(l, true)); });
      var sum = function (st) {
        return rows.filter(function (l) { return l.state === st; }).reduce(function (s, l) { return s + amountOf(l); }, 0);
      };
      var quoted = sum('quoted'), confirmed = sum('confirmed');
      var tot = document.createElement('div');
      tot.className = 'csv-total';
      tot.innerHTML =
        (quoted ? '<span>To quote<b>' + esc(MON.money2(quoted, MON.curOf(c))) + '</b></span>' : '') +
        '<span class="is-total">Confirmed<b>' + esc(MON.money2(confirmed, MON.curOf(c))) + '</b>' +
        (MON.approx(confirmed, c) ? '<small class="muted">' + esc(MON.approx(confirmed, c).trim().replace(/^\(|\)$/g, '')) + '</small>' : '') + '</span>';
      table.appendChild(tot);
      box.appendChild(table);
    }
    if (gone.length) {
      var t = document.createElement('button');
      t.type = 'button'; t.className = 'btn btn-quiet btn-sm crm-removed-toggle';
      t.textContent = (showRemovedServices ? 'Hide ' : 'Show ') + gone.length +
        ' removed service' + (gone.length === 1 ? '' : 's');
      t.addEventListener('click', function () { showRemovedServices = !showRemovedServices; paintServices(); });
      box.appendChild(t);
    }
  }

  function serviceRow(l, removed) {
    var c = state.client;
    var w = SV_STATE[l.state] || SV_STATE.enquired;
    var row = document.createElement('div');
    row.className = 'svc-row csv-row' + (removed ? ' is-off' : '');
    if (removed) {
      row.innerHTML =
        '<span class="svc-name"><b>' + esc(l.label) + '</b>' +
          (l.note || l.unit ? '<small>' + esc([l.unit, l.note].filter(Boolean).join(' · ')) + '</small>' : '') + '</span>' +
        '<span class="svc-rate svc-calc">' + esc(Number(l.qty) + ' × ' + MON.money2(rateOf(l), MON.curOf(c)) +
          (Number(l.tenure || 1) > 1 ? ' × ' + Number(l.tenure) + ' mo' : '')) + '</span>' +
        '<span class="svc-rate svc-amt"><b>' + esc(MON.money2(amountOf(l), MON.curOf(c))) + '</b></span>' +
        '<span class="svc-state"><span class="tone is-off">Removed</span></span>' +
        '<span class="team-act">' +
          '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' +
            ADspaceMenu.items([[], [], [], [], [{ a: 'restore', label: 'Restore', need: 'clients.services:work' }],
              [!(state.servicesQuoted && state.servicesQuoted[l.id]) && { a: 'purge', label: 'Delete', need: 'clients.services:manage' }]]) +
          '</div>' +
        '</span>';
      wireMenu(row);
      var back = row.querySelector('[data-a="restore"]');
      if (back) back.addEventListener('click', function () { saveService(l, { archived_at: null }, 'restored'); });
      var purge = row.querySelector('[data-a="purge"]');
      if (purge) purge.addEventListener('click', function () { deleteService(l); });
      return row;
    }
    row.innerHTML =
      '<span class="svc-name"><b>' + esc(l.label) + '</b>' +
        (l.note || l.unit || termWord(l) || adjWord(l) || l.tax_code
          ? '<small>' + esc([l.unit, adjWord(l), termWord(l), l.tax_code ? 'Tax ' + l.tax_code : '', l.note].filter(Boolean).join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="svc-rate svc-calc">' + esc(Number(l.qty) + ' × ' + MON.money2(rateOf(l), MON.curOf(c)) +
        (Number(l.tenure || 1) > 1 ? ' × ' + Number(l.tenure) + ' mo' : '')) + '</span>' +
      '<span class="svc-rate svc-amt"><b>' + esc(MON.money2(amountOf(l), MON.curOf(c))) + '</b></span>' +
      /* Confirmed is not in this list. A service becomes Confirmed when a
         signed letter is verified and at no other moment: a select on the row
         let anybody confirm a line nobody had signed for, and it was the only
         way it ever happened. A confirmed line still reads as a chip here,
         because it is a state, just not one this control may set. */
      '<span class="svc-state">' + (l.state === 'confirmed'
        ? '<span class="tone ' + w[1] + '">' + esc(w[0]) + '</span>'
        : '<select class="select select-sm state-select ' + w[1] + '" data-f="state" aria-label="State">' +
          Object.keys(SV_STATE).filter(function (k) { return k !== 'confirmed'; }).map(function (k) {
            return '<option value="' + k + '"' + (k === l.state ? ' selected' : '') + '>' + esc(SV_STATE[k][0]) + '</option>';
          }).join('') + '</select>') + '</span>' +
      '<span class="team-act">' +
        '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' +
          /* Confirm without letter overrides a client's service line, not the
             rate card, so it is Clients at manage and not Services; it is
             offered only while the line is not yet confirmed (MENU-14). */
          ADspaceMenu.items([[], [{ a: 'edit', label: 'Edit', need: 'clients.services:work' },
            bridge.may && bridge.may('clients', 'manage') && l.state !== 'confirmed' && { a: 'force', label: 'Confirm without letter' }],
            [], [], [], [{ a: 'del', label: 'Remove', need: 'clients.services:work', attrs: 'data-soft' }]]) +
        '</div>' +
      '</span>';
    wireMenu(row);
    var on = function (a, fn) { var el = row.querySelector('[data-a="' + a + '"]'); if (el) el.addEventListener('click', fn); };
    on('edit', function () { openService(l); });
    var sel = row.querySelector('[data-f="state"]');
    if (sel) sel.addEventListener('change', function () { saveService(l, { state: this.value }); });
    /* The way back for a legacy line or an exception. An admin only, a reason
       required, and it is written to the activity record with that reason, so
       it is never a silent edit. */
    on('force', function () {
      Array.prototype.forEach.call(row.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
      /* Two browser prompts: the first asked for the state as free text, so
         "Confirmed" with a capital or a trailing space was a refusal from the
         database rather than a choice from the three that exist, and the
         second arrived after the state had already been typed. One sheet, the
         state as a select over the states a line can hold, and the reason
         beside it, because the reason is what the activity record keeps. */
      window.ADspaceConfirm.ask({
        title: 'Confirm without letter',
        body: 'The state of ' + l.label + ' will be set by hand, without the checks a signed '
            + 'letter makes. The reason is kept in the Activity record.',
        go: 'Set state',
        tone: 'warn',
        fields: [
          { name: 'state', label: 'State', value: 'confirmed',
            choices: Object.keys(SV_STATE).map(function (k) { return [k, SV_STATE[k][0]]; }) },
          { name: 'why', label: 'Reason', rows: 3,
            need: 'A reason is required.' }
        ]
      }, function (a) {
        db.rpc('override_service_state', { p_service: l.id, p_state: a.state, p_reason: a.why })
          .then(function (r) {
            var out = (r && r.data) || {};
            if (r && r.error) { msg('crmServiceMsg', r.error.message, 'err'); return; }
            if (out.error) { msg('crmServiceMsg', OVERRIDE_WORD[out.error] || out.error, 'err'); return; }
            msg('crmServiceMsg', 'Set by hand.', 'ok');
            loadServices();
            /* The client's value is the confirmed total, so a state set by hand
               moves it. saveService has always called this; the override was
               added without it and left the record showing the old figure. */
            syncValue();
          }).catch(function (e) { msg('crmServiceMsg', (e && e.message) || 'Not saved. Please try again.', 'err'); });
      });
    });
    on('del', function () { saveService(l, { archived_at: new Date().toISOString() }, 'removed'); });
    return row;
  }

  var OVERRIDE_WORD = {
    'not-allowed': 'You do not have permission to confirm a service without a letter. Please ask an admin.',
    'bad-state': 'Choose Enquired, To quote or Confirmed.',
    'reason-required': 'A reason is required.',
    'not-found': 'This service line no longer exists.'
  };

  var editingService = null;
  /* What a client's line is priced from: the live version of the rate card
     (2026-10-13), never the draft somebody is still editing. A line the
     draft no longer holds is not offered (a client's line names it). With
     no version published, the card as it stands. */
  function pickList() {
    if (!live) return catalog || [];
    var have = {};
    (catalog || []).forEach(function (s) { have[s.slug] = true; });
    return (live.snapshot.services || []).filter(function (s) { return have[s.slug]; });
  }
  function pickById(slug) { return pickList().filter(function (s) { return s.slug === slug; })[0]; }
  /* A client billed in S$ is priced in S$ from the card's RM at the rate set
     in Tax and terms, to the cent; with no rate set the rate is left for the
     team to type (2026-10-22, SL-1). Null where the client is billed in RM;
     0 where it is billed in S$ and no rate is set. */
  function svFx() {
    if (MON.curOf(state.client) !== 'SG') return null;
    return Number(MON.setting('fx_sgd')) || 0;
  }
  function svRateOf(rate) {
    var fx = svFx();
    if (rate == null) return null;
    if (fx === null) return Number(rate);
    return fx ? Math.round(Number(rate) / fx * 100) / 100 : null;
  }
  function fillServicePick() {
    var groups = {};
    pickList().filter(function (s) { return s.active !== false; }).forEach(function (s) {
      (groups[s.category] = groups[s.category] || []).push(s);
    });
    var cats = CATS.concat(Object.keys(groups).filter(function (k) { return CATS.indexOf(k) < 0; }));
    $('svPick').innerHTML = cats.filter(function (k) { return groups[k]; }).map(function (k) {
      return '<optgroup label="' + esc(k) + '">' + groups[k].map(function (s) {
        var r = svRateOf(s.rate);
        return '<option value="' + esc(s.slug) + '">' + esc(s.name) +
          (r != null ? ' · ' + MON.money(r, svFx() === null ? null : 'SG') : '') + '</option>';
      }).join('') + '</optgroup>';
    }).join('') + '<option value="custom">Custom</option>';
    /* A service is chosen, never preselected (2026-10-22, SL-5). */
    $('svPick').insertAdjacentHTML('afterbegin', '<option value="">Choose a service</option>');
  }
  function syncPick(fill) {
    var slug = $('svPick').value;
    var s = pickById(slug);
    $('svLabelRow').hidden = slug !== 'custom';
    /* Prefilled, not fixed: the catalogue seeds the price, the term and what
       the package includes, and the line keeps its own copy from there. */
    if (fill && s) {
      var r = svRateOf(s.rate);
      $('svRate').value = r != null ? r : '';
      if (s.rate != null && svFx() === 0) msg('svMsg', window.ADspaceWords.line.fxUnset, 'warn');
      $('svTenure').value = Math.max(1, Number(s.min_months || 1));
      $('svDetail').value = s.detail || '';
    }
    syncAdjust();
  }
  /* The tick is offered only where the term has a factor, and it says what
     pressing it will do at the term that is typed: an unlabelled "apply the
     adjustment" leaves the reader to remember which way three months goes. */
  /* The percentage is the rate card's for the term typed until the person
     types one of their own, and from then on it is theirs: a negotiated 20%
     must not snap back to 25 because the term was corrected. Cleared, the
     line falls back to the older factor table, which is what a line from
     before the percentage existed carries. */
  var svPctCard = null;
  function svPctValue() {
    var v = String($('svPct').value || '').trim();
    return v === '' ? null : Number(v);
  }
  /* `typing` is the person editing the field itself: the word follows and
     the figure is left alone, or clearing it to type a new one would refill
     it under their cursor. */
  /* The term's percentage as the live rate card version holds it, as a
     quotation reads it (2026-10-22, SL-3): 18 months takes 12's on a version
     published before it had its own; with no version, today's setting. */
  function cardPct(months) {
    var set = live && live.snapshot && live.snapshot.settings;
    var key = MON.termKey(months);
    if (!set || !key) return MON.termPct(months);
    var v = set[key] != null ? set[key] : key === 'term_18_23' ? set.term_12_23 : null;
    return v == null ? MON.termPct(months) : Number(v);
  }
  function syncAdjust(typing) {
    var months = Number(val('svTenure') || 1);
    var card = cardPct(months);
    var cur = svPctValue();
    /* The field follows the card while it still holds the card's own figure
       for the term it was filled for; a figure of the person's own stays. */
    if (typing !== true && (cur === null || cur === svPctCard)) {
      $('svPct').value = card ? String(card) : '';
      svPctCard = card;
    }
    var adj = MON.termAdj(months, svPctValue());
    /* A term adjusts a monthly line alone: a line whose unit is not by the
       month (One-time) takes none, as a quotation keeps it at 0% (2026-10-22,
       SL-7). A custom line with no unit keeps the choice. */
    var pk = pickById($('svPick').value);
    var unit = pk ? pk.unit : ($('svPick').value === 'custom' && editingService ? editingService.unit : '');
    var monthly = !unit || /month/i.test(unit);
    $('svAdjRow').hidden = !monthly || (!adj && !card);
    /* The words name the kind alone; the figure is the field's (the user,
       2026-10-15: "just show the numbers changed"). */
    if (adj) $('svAdjustWord').textContent = 'Apply ' + adj.replace(/^[^A-Za-z]*%\s*/, '');
    else if (card) $('svAdjustWord').textContent = 'Apply term adjustment';
    else $('svAdjust').checked = false;
  }
  $('svTenure').addEventListener('input', function () { syncAdjust(false); });
  $('svPct').addEventListener('input', function () { syncAdjust(true); });
  function openService(l) {
    editingService = l || null;
    liveRead = false;
    loadCatalog(function () { loadLive(function () {
      fillServicePick();
      $('crmServiceTitle').textContent = l ? 'Edit service line' : 'New service line';
      $('svPick').value = l ? (l.service_slug && pickById(l.service_slug) ? l.service_slug : 'custom') : '';
      /* The rate in the currency the client is billed in (SL-1). */
      document.querySelector('label[for="svRate"]').textContent = 'Rate (' + (svFx() === null ? AGENCY.currency_sign : 'S$') + ')';
      $('svLabel').value = l ? (l.label || '') : '';
      $('svQty').value = l ? Number(l.qty || 1) : 1;
      $('svRate').value = l ? Number(l.rate || 0) : '';
      /* Confirmed comes from a verified signed letter alone (audit S1):
         the sheet offers Enquired and To quote, and a confirmed line reads
         its state and keeps it. */
      var fixed = Boolean(l && l.state === 'confirmed');
      $('svStateRow').hidden = fixed;
      $('svStateFixed').hidden = !fixed;
      /* A new line opens on To quote once the client is past enquiring
         (Proposal sent, Active; 2026-10-22, SL-6). */
      var c0 = state.client || {};
      $('svState').value = l && !fixed ? (l.state || 'enquired') : (c0.stage === 'proposal' || c0.stage === 'active' ? 'quoted' : 'enquired');
      $('svTenure').value = l ? Math.max(1, Number(l.tenure || 1)) : 1;
      $('svStart').value = l ? (l.start_on || '') : '';
      $('svDetail').value = l ? (l.detail || '') : '';
      $('svNote').value = l ? (l.note || '') : '';
      /* A new line is billed at the rate that was typed. An existing one is
         read as it was stored, and a line quoted before the tick existed was
         backfilled to carry it, so nobody's figure moves. */
      $('svAdjust').checked = l ? l.term_adjust !== false : false;
      /* A line already holding a percentage shows it; one from before the
         percentage existed shows the factor it was quoted at as a
         percentage, so the figure it prints is the figure on its letter. */
      svPctCard = l ? cardPct(l.tenure) : null;
      if (l && l.term_pct !== null && l.term_pct !== undefined) {
        $('svPct').value = String(l.term_pct);
      } else if (l && l.term_adjust !== false && MON.termFactor(l.tenure) !== 1) {
        $('svPct').value = String(Math.round((MON.termFactor(l.tenure) - 1) * 10000) / 100);
      } else {
        $('svPct').value = '';
      }
      syncPick(!l);
      fillTax(l);
      msg('svMsg', '');
      openSheet('crmServiceBox');
    }); });
  }
  function shutService() { shutSheet('crmServiceBox'); editingService = null; }
  /* The line's tax (2026-10-22): the client's SST, or one of the codes the
     team bills with (Settings, Accounting: Tax codes). A code no longer offered
     stays shown on the line that holds it. */
  function fillTax(l) {
    var sel = $('svTax'), c = state.client || {};
    var mine = l && l.tax_code ? l.tax_code : '', mineId = (l && l.tax_code_id) || '';
    var paint = function (list) {
      /* The client's SST as Bukku names it, never twice (2026-11-12). */
      var own = c.sst_applies === false ? null : MON.sstCode(list, MON.setting('sst_pct'));
      var shown = list.filter(function (t) { return (t.active || t.code === mine) && (!own || t.code !== own.code || t.code === mine); });
      if (mine && !shown.some(function (t) { return t.code === mine; })) shown.push({ id: mineId, code: mine, rate: '', name: '' });
      sel.innerHTML = '<option value="">' + esc(c.sst_applies === false ? 'Client default · ' + MON.SST_NONE : 'Client default · ' + (own ? own.code + ' · ' + MON.setting('sst_pct') + '%' : MON.taxLabel())) + '</option>' +
        shown.map(function (t) {
          return '<option value="' + esc(t.id || '') + '">' + esc(t.rate === '' ? t.code : MON.taxCodeWord(t)) + (t.active === false ? ' (no longer offered)' : '') + '</option>';
        }).join('');
      sel.value = mineId;
    };
    paint([]);
    MON.taxCodes().then(function (list) { if (editingService === (l || null)) paint(list); });
  }
  $('svPick').addEventListener('change', function () {
    syncPick(true);
    if ($('svPick').value === 'custom') $('svLabel').focus();
  });
  $('crmAddService').addEventListener('click', function () { openService(null); });
  $('svCancel').addEventListener('click', shutService);
  $('svSave').addEventListener('click', function () {
    var slug = $('svPick').value;
    if (!slug) { msg('svMsg', 'Choose a service.', 'err'); $('svPick').focus(); return; }
    var s = pickById(slug);
    var label = slug === 'custom' ? val('svLabel') : (s ? s.name : '');
    if (!label) { msg('svMsg', 'A name is required.', 'err'); $('svLabel').focus(); return; }
    /* Never below zero (client_services_rate_check, _qty_check): a negative
       line made every Letter of Offer holding it refused as changed. */
    var svQ = Number(val('svQty') || 1), svR = Number(val('svRate') || 0);
    var svBelow = function (id, text) {
      msg('svMsg', text, 'err');
      $(id).focus({ preventScroll: true });
      $('svMsg').scrollIntoView({ block: 'nearest' });
    };
    if (!isFinite(svQ) || svQ < 0) { svBelow('svQty', 'The quantity cannot be below zero.'); return; }
    if (!isFinite(svR) || svR < 0) { svBelow('svRate', 'The rate cannot be below zero.'); return; }
    var row = {
      service_slug: s ? s.slug : null, label: label, unit: s ? (s.unit || null) : null,
      qty: svQ, rate: svR,
      tenure: Math.max(1, Number(val('svTenure') || 1)), start_on: val('svStart') || null,
      note: val('svNote') || null,
      detail: val('svDetail') || null,
      // Stored on every save, never left to the column's default, because the
      // rule that reads it treats a missing value as "on".
      term_adjust: !$('svAdjRow').hidden && $('svAdjust').checked,
      /* The percentage the tick applies, stored with the line whether or not
         the tick is on, so the figure the letter and the client's page work
         out is the one the person saw. */
      term_pct: !$('svAdjRow').hidden ? svPctValue() : null,
      /* The line's tax code, none for the client's SST (2026-10-22). */
      tax_code_id: $('svTax').value || null
    };
    if (!(editingService && editingService.state === 'confirmed')) row.state = $('svState').value;
    if (editingService) { saveService(editingService, row); return; }
    row.client_id = state.client.id;
    /* One press, one line: Save rests while the insert is out, and an
       answer with no row is named (2026-10-22, SL-2). */
    var go = $('svSave');
    go.disabled = true;
    db.from('client_services').insert(row).select('id').then(function (r) {
      go.disabled = false;
      if (r.error) { msg('svMsg', svSaid(r.error), 'err'); return; }
      if (!(r.data || []).length) { msg('svMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log('client.service', state.client, label + ' · ' + SV_STATE[row.state][0]);
      shutService();
      syncValue();
    }).catch(function () { go.disabled = false; msg('svMsg', 'Not saved. Please try again.', 'err'); });
  });
  /* A line moved into Confirmed by hand is refused by the database
     (client_services_confirm_guard): said in the team's words. */
  function svSaid(e) {
    var m = (e && e.message) || '';
    if (/client_services_rate_check/.test(m)) return 'The rate cannot be below zero.';
    if (/client_services_qty_check/.test(m)) return 'The quantity cannot be below zero.';
    return /confirm-needs-letter/.test(m) ? 'Not saved. A service is confirmed when its signed quotation is approved, or by an admin with Confirm without letter.' : (m || 'Not saved. Please try again.');
  }
  /* `act` names a removal or a restore, so each is filed as itself (a
     restore had read Service changed). */
  function saveService(l, patch, act) {
    db.from('client_services').update(patch).eq('id', l.id).select('id').then(function (r) {
      if (r.error) { msg('crmServiceMsg', svSaid(r.error), 'err'); return; }
      if (!(r.data || []).length) { msg('crmServiceMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log(act === 'removed' ? 'client.service_removed' : act === 'restored' ? 'client.service_restored' : 'client.service_changed',
          state.client.name, l.label + (patch.state ? ' · ' + SV_STATE[patch.state][0] : ''));
      if (act === 'removed') undoBar(l.label + ' removed.', function () { saveService(l, { archived_at: null }, 'restored'); }, $('crmServices'));
      shutService();
      syncValue();
    }).catch(function (e) { msg('crmServiceMsg', (e && e.message) || 'Not saved.', 'err'); });
  }
  /* The confirmed total, else the quoted total, is the client's value. */
  function syncValue() {
    var cl = state.client;
    db.from('client_services').select('*').eq('client_id', cl.id).is('archived_at', null)
      .then(function (r) {
        if (r.error) throw r.error;
        var rows = r.data || [];
        var sum = function (st) {
          return rows.filter(function (l) { return l.state === st; }).reduce(function (s, l) { return s + amountOf(l); }, 0);
        };
        var v = sum('confirmed') || sum('quoted') || null;
        var was = state.client.deal_value == null ? null : Number(state.client.deal_value);
        /* The lines and the record's figures are read again in place, never
           the whole record (2026-10-22, SL-4). */
        var done = function () {
          if (state.client !== cl) return;
          cl.deal_value = v;
          var mine = state.clients.filter(function (x) { return x.id === cl.id; })[0];
          if (mine) mine.deal_value = v;
          paintFacts(cl);
          loadServices();
        };
        if (v === was) { done(); return; }
        /* A refused update answers 204 with no row: the figure is kept as
           read and only the lines are read again (audit 2026-11-15). */
        return writeClient(cl.id, { deal_value: v }).then(function (q) {
          if (!q.error && (q.data || []).length) { done(); return; }
          if (state.client === cl) loadServices();
        });
      }).catch(function () { if (state.client === cl) loadServices(); });
  }

  // ---- Requests from the portal ---------------------------------------------
  /* The client asks; the team answers. A request moves Requested → Reviewing
     → Approved or Declined → Applied, and the person may set a fee and a
     reply the client reads. Approval changes nothing by itself: a person
     applies it to the service line. The section shows once the client has
     portal access or a request exists. */
  var RQ_STATE = ['requested', 'reviewing', 'approved', 'declined', 'applied'].reduce(function (m, k) {
    m[k] = [W.en.rqState[k], W.tone(k)]; return m;
  }, {});
  var RQ_KIND = W.en.rqKind;

  function loadRequests() {
    var box = $('crmRequestList');
    var wrap = $('crmRequests');
    var id = state.client.id;
    if (!mayPart('clients.requests', 'view')) { wrap.hidden = true; return; }
    /* A colleague who may record a request sees the section on a client
       (2026-10-31), as well as wherever the client has portal access or a
       request stands. */
    var mayAdd = mayPart('clients.requests', 'work') && ['active', 'paused'].indexOf(state.client.stage) > -1;
    db.from('client_contacts').select('id').eq('client_id', id).eq('portal_access', true).is('archived_at', null).then(function (pr) {
      var anyPortal = Boolean((pr.data || []).length);
      return db.from('client_requests').select('*').eq('client_id', id).order('created_at', { ascending: false }).then(function (r) {
        if (r.error || state.client.id !== id) { wrap.hidden = true; return; }
        state.requests = r.data || [];
        partN('crmRequestList', state.requests.length);
        wrap.hidden = !state.requests.length && !anyPortal && !mayAdd;
        if (wrap.hidden) return;
        box.innerHTML = '';
        if (!state.requests.length) { box.innerHTML = '<div class="empty">No requests.</div>'; return; }
        var table = document.createElement('div');
        table.className = 'crm-table rq-table' + (mayPart('clients.requests', 'manage') ? ' has-menu' : '');
        table.innerHTML = '<div class="crm-head svc-row doc-row rq-row"><span>Request</span><span class="svc-rate">Fee</span><span>State</span><span></span></div>';
        /* Open requests first (Requested, Reviewing, Approved and waiting to
           be applied), then the settled ones; each newest first (2026-11-03). */
        var settled = function (q) { return Boolean(q.withdrawn_at) || q.state === 'declined' || q.state === 'applied'; };
        state.requests.map(function (q, i) { return [settled(q) ? 1 : 0, i, q]; })
          .sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); })
          .forEach(function (x) { table.appendChild(requestRow(x[2])); });
        box.appendChild(table);
      });
    }).then(null, function () { wrap.hidden = true; });
  }

  function requestRow(q) {
    var c = state.client;
    var gone = Boolean(q.withdrawn_at);
    var w = RQ_STATE[q.state] || RQ_STATE.requested;
    var row = document.createElement('div');
    row.className = 'svc-row doc-row rq-row' + (gone ? ' is-off' : '');
    /* Who asked: the client's contact, or the colleague who recorded it for
       them (2026-10-31). */
    var by = q.recorded_by ? 'Recorded by ' + bridge.whoIs(q.recorded_by_id, q.recorded_by) + (q.contact_name ? ' for ' + q.contact_name : '') : q.contact_name;
    /* Its reference first (ONE REQUEST REFERENCE, 2026-11-26). */
    var sub = [q.request_ref, by, niceDate(q.created_at), q.note].filter(Boolean).join(' · ');
    row.innerHTML =
      '<span class="svc-name"><b>' + esc((RQ_KIND[q.kind] || q.kind) + (q.service_label ? ' · ' + q.service_label : '')) + '</b>' +
        (sub ? '<small>' + esc(sub) + '</small>' : '') +
        (q.reply ? '<small>' + esc('Reply: ' + q.reply) + '</small>' : '') + '</span>' +
      '<span class="svc-rate svc-amt">' + (q.fee != null && q.fee !== '' ? '<b>' + esc(MON.money2(q.fee, MON.curOf(c))) + '</b>'
        : '<span class="muted">' + esc(MON.sign(MON.curOf(c))) + '</span>') + '</span>' +
      '<span class="svc-state">' + (gone ? '<span class="chip-state">Withdrawn</span>'
        : '<select class="select select-sm state-select ' + w[1] + '" data-f="state" aria-label="State">' +
          Object.keys(RQ_STATE).map(function (k) {
            return '<option value="' + k + '"' + (k === q.state ? ' selected' : '') + '>' + esc(RQ_STATE[k][0]) + '</option>';
          }).join('') + '</select>') + '</span>' +
      /* Reply is on the row (MENU-6, 2026-10-22); where Delete, Full
         Access's, needs a ⋯, Reply goes in it beside Delete, never a ⋯ of
         Delete alone beside Reply (the user, 2026-11-17). */
      '<span class="team-act">' +
        (mayPart('clients.requests', 'manage')
          ? '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" data-menu hidden>' +
            ADspaceMenu.items([[], [], gone ? [] : [{ a: 'reply', label: 'Reply' }], [], [], [{ a: 'del', label: 'Delete', need: 'clients.requests:manage' }]]) + '</div>'
          : (gone ? '' : '<button class="btn btn-sm" data-a="reply" type="button">Reply</button>')) +
      '</span>';
    if (row.querySelector('[data-a="menu"]')) {
      wireMenu(row);
      row.querySelector('[data-a="del"]').addEventListener('click', function () { deleteRequest(q); });
    }
    if (!gone) {
      row.querySelector('[data-a="reply"]').addEventListener('click', function () { openReply(q); });
      row.querySelector('[data-f="state"]').addEventListener('change', function () { saveRequest(q, { state: this.value }, 'request.changed'); });
    }
    return row;
  }

  /* A request recorded by a colleague (2026-10-31): the kind, the confirmed
     line where the kind needs one, who asked if a contact did, and a note;
     the database keeps it as the colleague's (`client_request_add`). */
  var RA_SAID = {
    denied: 'You do not have permission to answer requests. Please ask an admin.', 'not-found': 'You do not have access to this client. Please ask an admin.',
    'no-service': 'Choose the service line.', 'note-required': 'Enter a note.',
    'bad-contact': 'That contact is no longer on this client.', 'too-long': 'Keep the note to 2,000 characters.'
  };
  var adding = null;
  function raKindChanged() {
    var details = $('raKind').value === 'details';
    $('raServiceRow').hidden = details;
    /* A note is asked of every kind but Cancel, as the portal asks it. */
    var need = $('raKind').value !== 'cancel';
    $('raNote').setAttribute('aria-required', String(need));
    var lab = document.querySelector('label[for="raNote"]');
    if (lab) lab.classList.toggle('is-req', need);
  }
  function openAddRequest(opener) {
    var lines = (state.services || []).filter(function (l) { return l.state === 'confirmed' && !l.archived_at; });
    var people = (state.contacts || []).filter(function (c) { return !c.archived_at; });
    adding = { idem: 'rq-' + token() + token() };
    $('raKind').value = lines.length ? 'upgrade' : 'details';
    Array.prototype.forEach.call($('raKind').options, function (o) { o.disabled = o.value !== 'details' && !lines.length; });
    $('raService').innerHTML = '<option value="">Choose a service line</option>' + lines.map(function (l) {
      return '<option value="' + esc(l.id) + '">' + esc(l.label) + '</option>';
    }).join('');
    $('raContact').innerHTML = '<option value="">Not named</option>' + people.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(W.person ? W.person(c.salutation, c.name) : c.name) + '</option>';
    }).join('');
    $('raNote').value = '';
    msg('raMsg', '');
    raKindChanged();
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('raKind'));
    openSheet('crmReqAddBox', opener);
  }
  $('crmAddRequest').addEventListener('click', function () { openAddRequest(this); });
  $('raKind').addEventListener('change', raKindChanged);
  $('raCancel').addEventListener('click', function () { shutSheet('crmReqAddBox'); adding = null; });
  sheetClose('crmReqAddClose', 'raCancel');
  $('raSave').addEventListener('click', function () {
    if (!adding) return;
    var kind = $('raKind').value, svc = $('raService').value, note = $('raNote').value.trim();
    if (kind !== 'details' && !svc) { msg('raMsg', RA_SAID['no-service'], 'err'); $('raService').focus(); return; }
    if (kind !== 'cancel' && !note) { msg('raMsg', RA_SAID['note-required'], 'err'); $('raNote').focus(); return; }
    var btn = this, cid = state.client.id;
    btn.disabled = true;
    db.rpc('client_request_add', { p_client: cid, p_kind: kind, p_service: kind === 'details' ? null : svc,
      p_contact: $('raContact').value || null, p_note: note || null, p_idem: adding.idem }).then(function (r) {
      btn.disabled = false;
      var d = r.data || {};
      if (r.error) { msg('raMsg', /could not find|does not exist|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message, 'err'); return; }
      if (d.error) { msg('raMsg', RA_SAID[d.error] || d.error, 'err'); return; }
      shutSheet('crmReqAddBox');
      adding = null;
      if (state.client && state.client.id === cid) { loadRequests(); msg('crmReqMsg', 'Added.', 'ok'); }
    }).catch(function (e) { btn.disabled = false; msg('raMsg', String((e && e.message) || e), 'err'); });
  });

  /* Delete (2026-10-31): asked, gone for good, Full Access's alone. */
  function deleteRequest(q) {
    var what = (RQ_KIND[q.kind] || q.kind) + (q.service_label ? ' · ' + q.service_label : '');
    window.ADspaceConfirm.ask({ title: 'Delete', body: 'The request ' + what + ' of ' + niceDate(q.created_at) + ' will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true }, function () {
      return db.rpc('client_request_delete', { p_id: q.id }).then(function (r) {
        var d = r.data || {};
        if (r.error) return /could not find|does not exist|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
        if (d.error === 'denied') return 'You do not have permission to delete requests. Please ask an admin.';
        if (d.error === 'not-found') return 'This request no longer exists. Refresh the page.';
        if (d.error) return d.error;
        loadRequests();
        msg('crmReqMsg', 'Request deleted.', 'ok');
        return '';
      });
    });
  }

  var replying = null;
  function openReply(q) {
    replying = q;
    $('crmReplyTitle').textContent = (RQ_KIND[q.kind] || q.kind) + (q.service_label ? ' · ' + q.service_label : '');
    $('rqFee').value = q.fee != null && q.fee !== '' ? Number(q.fee) : '';
    $('rqReply').value = q.reply || '';
    msg('rqMsg', '');
    openSheet('crmReplyBox');
    /* Nothing is focused when the sheet opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the form,
       and the first field is rarely the one somebody came to change. */
  }
  function shutReply() { shutSheet('crmReplyBox'); replying = null; }
  $('rqCancel').addEventListener('click', shutReply);
  $('rqSave').addEventListener('click', function () {
    if (!replying) return;
    var fee = val('rqFee');
    saveRequest(replying, { fee: fee === '' ? null : Number(fee), reply: val('rqReply') || null }, 'request.replied');
  });
  function saveRequest(q, patch, action) {
    patch.decided_by = actorName();
    /* Written only over the request as it was read (audit C2, 2026-10-10):
       a client who withdrew it, or a colleague who answered it meanwhile,
       is not overwritten; the request is read again and that is said. */
    var w = db.from('client_requests').update(patch).eq('id', q.id);
    if (q.updated_at) w = w.eq('updated_at', q.updated_at);
    w.select('id').then(function (r) {
      var box = replying ? 'rqMsg' : 'crmReqMsg';
      if (r.error) { msg(box, r.error.message, 'err'); return; }
      if (!(r.data || []).length) {
        db.from('client_requests').select('id, updated_at').eq('id', q.id).maybeSingle().then(function (n) {
          var moved = n.data && q.updated_at && n.data.updated_at !== q.updated_at;
          msg(box, moved ? 'Not saved. This request was changed by someone else. The latest version is now shown.'
            : 'Not saved. The database refused the request.', 'err');
          if (moved) loadRequests();
        });
        return;
      }
      log(action, state.client.name, (RQ_KIND[q.kind] || q.kind) + (q.service_label ? ' · ' + q.service_label : '') +
        (patch.state ? ' · ' + RQ_STATE[patch.state][0] : '') + (patch.fee != null ? ' · ' + MON.money2(patch.fee, MON.curOf(state.client)) : ''));
      shutReply();
      loadRequests();
    });
  }

  // ---- Documents ------------------------------------------------------------
  /* The Letter of Offer: the quoted lines and fees, for the client to sign.
     Each is kept as issued. */
  var DOCS = window.ADspaceDocs;
  var DOC_WORD = { offer: 'Letter of Offer', intent: 'Letter of Offer', cover: 'Letter of Offer', quotation: 'Quotation', invoice: 'Invoice' };

  /* A letter's own lifecycle, drawn from its timestamps: Issued, Signed
     awaiting verification, Verified, Void, Replaced. Never stored as a word,
     so the record and the row cannot disagree about where one stands. */
  var LETTER_WORD = {
    issued:     ['Issued', 'is-ok'],
    signed:     ['Signed', 'is-warn'],
    verified:   ['Verified', 'is-ok'],
    void:       ['Void', 'is-off'],
    superseded: ['Replaced', 'is-off']
  };

  function loadDocuments() {
    var box = $('crmDocuments');
    var c = state.client;
    if (!DOCS) { box.innerHTML = ''; return; }
    if (!box.querySelector('.crm-table')) skeleton(box, 2);
    DOCS.list(c.id, function (rows, err) {
      if (err) { failLine(box, 'Documents', err.message || String(err), loadDocuments); ovFailed('documents', true); return; }
      ovFailed('documents', false);
      if (!state.client || state.client.id !== c.id) return;
      /* Kept so the Summary can read them without a second call: the record
         has already paid for this. */
      state.documents = rows || [];
      partN('crmDocuments', state.documents.length);
      paintSummary();
      /* Which service lines each letter captured. A letter issued before this
         change has none, which is what keeps it out of verification. */
      DOCS.mapOf(rows.map(function (d) { return d.id; }), function (by) {
        state.docMap = by || {};
        repaintQuotes();
        paintDeal();
        box.innerHTML = '';
        var empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = 'No documents.';
        if (!rows.length) box.appendChild(empty);
        else {
          var table = document.createElement('div');
          table.className = 'crm-table';
          table.innerHTML = '<div class="crm-head svc-row doc-row ltr-row"><span>Document</span><span class="svc-rate">Total</span><span>State</span><span></span></div>';
          /* A void or replaced letter follows the standing ones, each newest
             first (2026-11-03). */
          var over = function (d) { return d.voided_at || d.superseded_by ? 1 : 0; };
          rows.map(function (d, i) { return [over(d), i, d]; })
            .sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); })
            .forEach(function (x) { table.appendChild(documentRow(x[2])); });
          box.appendChild(table);
          mailLines(c.id, table);
        }
        /* The client's other documents (the quotation cover, a thank-you
           letter) come from the Register and take their own row shape under
           the letters; the empty line leaves when either list has rows. */
        if (window.ADspaceRegister) {
          window.ADspaceRegister.paintFor(c.id, box, function (regRows) {
            if (state.client && state.client.id === c.id && regRows.length && empty.parentNode) empty.remove();
            if (state.client && state.client.id === c.id && regRows.length) mailLines(c.id, box.querySelector('.reg-table'));
          });
        }
      });
    });
  }

  /* Each letter's last email, under its reference (2026-10-31): one read a
     visit to the client (ADspaceDocMail.lines), for the Letters of Offer
     and the client letters below them alike. */
  function mailLines(clientId, host) {
    if (!window.ADspaceDocMail || !host) return;
    window.ADspaceDocMail.lines(clientId).then(function (by) {
      Array.prototype.forEach.call(host.querySelectorAll('[data-doc]'), function (row) {
        var e = by[row.getAttribute('data-doc')], name = row.querySelector('.svc-name');
        if (!e || !name || name.querySelector('.dm-line')) return;
        var sm = document.createElement('small');
        sm.className = 'dm-line' + (e.bad ? ' is-bad' : '');
        sm.textContent = e.line;
        name.appendChild(sm);
      });
    });
  }

  /* The lines this letter captured, as they read on the letter. The snapshot
     is what a person recognises; the mapping is what the database confirms. */
  function docLines(d) {
    return (d.lines || []).map(function (l) { return l.label; }).filter(Boolean);
  }

  function documentRow(d) {
    var st = DOCS.letterState(d);
    var w = LETTER_WORD[st] || LETTER_WORD.issued;
    var waOffer = Boolean(window.ADspaceWhatsApp && window.ADspaceWhatsApp.may('offer'));
    var mailOffer = Boolean(window.ADspaceDocMail && window.ADspaceDocMail.may('offer'));
    var mapped = (state.docMap || {})[d.id] || [];
    /* Verification is offered only where the letter knows exactly which lines
       it carried. A legacy letter is history and is left as history. */
    var canVerify = st === 'signed' && mapped.length && mapped.length === (d.lines || []).length;
    var row = document.createElement('div');
    row.className = 'svc-row doc-row ltr-row' + (d.voided_at || d.superseded_by ? ' is-off' : '');
    row.setAttribute('data-doc', d.id);
    var sub = [DOC_WORD[d.kind] || d.kind, niceDate(d.issued_at), d.issued_by && bridge.whoIs(d.issued_by_id, d.issued_by)].filter(Boolean).join(' · ');
    var lines = docLines(d);
    row.innerHTML =
      /* The reference is the everyday act on this row: it is copied into a
         message, an invoice or the accounting portal. Same control, same
         answer, as the Documents register's own row. */
      '<span class="svc-name"><b><button class="serial-copy" type="button" data-a="copy" aria-label="Copy ' + esc(d.number) + '">' +
        esc(d.number) + '</button></b><small>' + esc(sub) + '</small>' +
        (lines.length ? '<small>' + esc(lines.join(' · ')) + '</small>' : '') +
        (d.verified_at ? '<small>' + esc('Verified ' + niceDate(d.verified_at) +
          (d.verified_by ? ' · ' + bridge.whoIs(d.verified_by_id, d.verified_by) : '')) + '</small>' : '') + '</span>' +
      '<span class="svc-rate svc-amt"><b>' + esc(MON.money2(d.total, d.market)) + '</b></span>' +
      '<span class="svc-state"><span class="tone ' + w[1] + '">' + esc(w[0]) + '</span></span>' +
      /* A signed letter's next step, Verify, stands on the row (MENU-9,
         2026-10-22); the rest is the ⋯ in the standard's order. */
      '<span class="team-act">' +
        (canVerify ? '<button class="btn btn-sm" data-a="verify" type="button" data-need="clients.documents:work">Verify</button>' : '') +
        '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' +
          ADspaceMenu.items([
            [{ a: 'download', label: 'Download PDF' }],
            /* Change: none, an issued letter stands as it was issued. */
            [],
            /* Send on WhatsApp (2026-10-14): the letter's PDF to a contact,
               drawn once the template is on; never a voided or replaced one. */
            [waOffer && !d.voided_at && !d.superseded_by && { a: 'wa', label: 'Send on WhatsApp', hidden: true, attrs: 'data-gate="whatsapp"' },
             /* Send by email beside it (2026-10-31), optional as WhatsApp. */
             mailOffer && !d.voided_at && !d.superseded_by && { a: 'mail', label: 'Send by email', attrs: 'data-gate="email"' }],
            [st === 'issued' && { a: 'sign', label: 'Mark signed', need: 'clients.documents:work' },
             st === 'signed' && { a: 'unsign', label: 'Mark not signed', need: 'clients.documents:work' }],
            [],
            /* Void reverses a confirmation, so it is offered on a verified
               letter and nowhere else. Both acts are the section's Manage
               level; the database decides again at the press. */
            [st === 'verified' && { a: 'void', label: 'Void', need: 'clients.documents:manage' },
             { a: 'del', label: 'Delete', need: 'clients.documents:manage' }]]) +
        '</div>' +
      '</span>';
    wireMenu(row);
    var on = function (a, fn) { var el = row.querySelector('[data-a="' + a + '"]'); if (el) el.addEventListener('click', fn); };
    var cp = row.querySelector('[data-a="copy"]');
    if (cp) cp.addEventListener('click', function (e) {
      e.stopPropagation();
      if (window.ADspaceCopy) window.ADspaceCopy.to(this, d.number);
    });
    var shut = function () {
      Array.prototype.forEach.call(row.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    };
    var done = function (err) {
      if (err) { msg('crmDocMsg', err, 'err'); loadDocuments(); return; }
      loadDocuments();
    };
    on('download', function () { DOCS.download(d, function (warn) { if (warn) msg('crmDocMsg', warn, 'err'); }); });
    var waIt = row.querySelector('[data-a="wa"]');
    if (waIt) {
      window.ADspaceWhatsApp.on('offer').then(function (yes) { if (yes) waIt.hidden = false; });
      waIt.addEventListener('click', function () {
        shut();
        window.ADspaceWhatsApp.compose({ purpose: 'offer', clientId: d.client_id || (state.client && state.client.id),
          opener: row.querySelector('[data-a="menu"]'),
          doc: { id: d.id, title: d.number, file: function () {
            return DOCS.render(d).then(function (bytes) {
              return { blob: new Blob([bytes], { type: 'application/pdf' }), name: DOCS.fileName(d) };
            });
          } },
          onSent: function (x, line) { msg('crmDocMsg', line, 'ok'); } });
      });
    }
    on('mail', function () {
      shut();
      window.ADspaceDocMail.compose({ kind: 'offer', ref: d.id, clientId: d.client_id || (state.client && state.client.id),
        opener: row.querySelector('[data-a="menu"]'),
        doc: { title: 'Letter of Offer ' + d.number, file: function () {
          return DOCS.render(d).then(function (bytes) {
            return { blob: new Blob([bytes], { type: 'application/pdf' }), name: DOCS.fileName(d) };
          });
        } },
        onSent: function (line, q, who) { loadDocuments(); msg('crmDocMsg', line, 'ok'); if (q) window.ADspaceAdmin.mailUndo(q, who, $('crmDocMsg'), function () { loadDocuments(); }); } });
    });
    on('sign', function () {
      shut();
      DOCS.setSigned(d, true, function (err) {
        if (!err) msg('crmDocMsg', d.number + ' is signed, awaiting verification.', 'ok');
        done(err);
      });
    });
    on('unsign', function () { shut(); DOCS.setSigned(d, false, done); });
    /* The one action in this portal that confirms a service, so it says what
       it is about to do and names the letter it is about to do it for. */
    on('verify', function () {
      shut();
      window.ADspaceConfirm.ask({
        title: 'Verify ' + d.number,
        body: 'The ' + mapped.length
            + (mapped.length === 1 ? ' service on this letter will be confirmed'
                                   : ' services on this letter will be confirmed')
            + ', and nothing else. A verified letter is voided rather than deleted.',
        go: 'Verify'
      }, function () {
        DOCS.verify(d, function (err, out) {
          if (err) { msg('crmDocMsg', err, 'err'); loadDocuments(); return; }
          var n = (out && out.confirmed) || 0;
          msg('crmDocMsg', d.number + ' verified. ' + n +
            (n === 1 ? ' service confirmed.' : ' services confirmed.'), 'ok');
          loadDocuments();
          loadServices();
          /* Verifying is what confirms a service, so it is what moves the
             client's value. Without this the record kept the quoted figure
             until something else happened to save a line. */
          syncValue();
        });
      });
    });
    /* Both of these ask in a sheet rather than a confirm(): each needs a
       reason typed, and one of them needs the reference typed back. Neither
       is a question a browser dialog can carry. */
    on('void', function () { shut(); openVoid(d, mapped.length); });
    on('del', function () { shut(); openDelete(d, mapped.length); });
    return row;
  }

  /* ---- Voiding and deleting a letter -------------------------------------
     Two different acts with two different authorities, so two sheets. A void
     reverses a confirmation and says how many service lines go back; a
     deletion ends the record and takes the reference typed back, because the
     reference is the one thing that identifies which letter stops existing.

     Neither of them trusts this page: the switch that draws the menu item is
     a convenience, and `letter_set_void` and `letter_delete` check the
     signed-in person's live permission when the button is pressed. A
     permission taken away while this sheet is open is a refusal here, not a
     deletion that already happened. */
  var voiding = null;

  function linesWord(n) {
    return n === 1 ? '1 service line' : n + ' service lines';
  }

  function openVoid(d, mapped) {
    voiding = d;
    $('voidWhat').textContent =
      /* A letter issued before the mapping table carries none, and "of 0
         service lines on it" is a clause that says nothing. */
      'Voiding ' + d.number + ' reverts to To quote the service lines this letter alone confirmed' +
      (mapped ? ', of ' + linesWord(mapped) + ' on it' : '') + '. ' +
      'A line included in another verified letter stays confirmed. ' +
      'The letter and its reference are kept, and the reference is never reused.';
    $('voidReason').value = '';
    msg('voidMsg', '', '');
    $('voidSheet').hidden = false;
    $('voidReason').focus();
  }

  /* The one question every Delete asks (2026-10-10): what goes, the
     reference typed back, a reason; kept open on a refusal. */
  function openDelete(d, mapped) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: 'Deleting ' + d.number + ' removes the letter, its link to the service lines and the ' +
        'client’s access to it, and reverts to To quote the service lines this letter alone confirmed' +
        (mapped ? ', of ' + linesWord(mapped) + ' on it' : '') + '. ' +
        'The file is not stored, so it cannot be recovered. ' +
        'The reference is never reused. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true,
      fields: [
        { name: 'ref', label: 'Type the reference to confirm', placeholder: d.number, match: d.number,
          need: 'Type ' + d.number + ' to confirm.', mismatch: 'Type ' + d.number + ' to confirm.' },
        { name: 'why', label: 'Reason', rows: 3, need: 'A reason is required.' }
      ]
    }, function (v) {
      return new Promise(function (done) {
        DOCS.remove(d, d.number, v.why, function (err, out) {
          if (err) { done(err); return; }
          var n = (out && out.reverted) || 0;
          msg('crmDocMsg', d.number + ' deleted. ' +
            (n ? linesWord(n) + ' reverted to To quote.' : 'No service line changed.'), 'ok');
          loadDocuments();
          loadServices();
          syncValue();
          done('');
        });
      });
    });
  }

  function wireLetterSheets() {
    var shutVoid = function () { voiding = null; $('voidSheet').hidden = true; };
    ['voidClose', 'voidCancel'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('click', shutVoid);
    });

    var go = $('voidGo');
    if (go) go.addEventListener('click', function () {
      if (!voiding) return;
      var why = String($('voidReason').value || '').trim();
      if (!why) { msg('voidMsg', 'A reason is required.', 'err'); $('voidReason').focus(); return; }
      var d = voiding;
      go.disabled = true;
      DOCS.setVoid(d, why, function (err, out) {
        go.disabled = false;
        if (err) { msg('voidMsg', err, 'err'); return; }
        shutVoid();
        var n = (out && out.reverted) || 0;
        msg('crmDocMsg', d.number + ' voided. ' +
          (n ? linesWord(n) + ' reverted to To quote.' : 'No service line changed.'), 'ok');
        loadDocuments();
        loadServices();
        syncValue();
      });
    });

    ['voidSheet'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('click', function (e) {
        if (e.target === this) shutVoid();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('voidSheet').hidden) shutVoid();
    });

  }

  /* Letters to a client and their Void (the Letter of Offer is no longer
     issued: its sheet left the console on 2026-11-26). */
  wireLetterSheets();

  /* A client's letters are made from their templates, picked as the
     Register picks them, with this client fixed (LETTERS ON TEMPLATES,
     2026-12-05); its main contact seeds the Attn line. */
  $('crmIssueDoc').addEventListener('click', function () {
    var R = window.ADspaceRegister, c = state.client;
    if (!R || !c) return;
    var main = (state.contacts || []).filter(function (p) { return p.is_primary && !p.archived_at; })[0] ||
               (state.contacts || []).filter(function (p) { return !p.archived_at; })[0] || null;
    R.create({ client: c, contact: main, families: ['client'], msg: 'crmDocMsg', opener: $('crmIssueDoc'),
               onDone: function () { loadDocuments(); } });
  });

  // ---- Rate card (the Services section) ------------------------------------
  var editingSvc = null;
  /* The rate card is edited by whoever manages Services. It asked for
     `admin` before the levels, which made the one person who could correct a
     price the same person who administers the team. */
  function maySvc() { return Boolean(bridge.may && bridge.may('services', 'manage')); }
  /* What is typed in the command bar. Kept out of the URL: a search is what
     somebody is doing this minute, not where they are. */
  var svcFind = '';

  function enterServices() {
    catalog = null; live = null; liveRead = false; svcText = null; svcVers = null;
    var t = new URLSearchParams(location.search).get('tab');
    svcTab = SVC_TABS.some(function (x) { return x[0] === t; }) ? t : 'card';
    $('svcAdd').hidden = !maySvc();
    shutSheet('svcBox');
    msg('svcListMsg', '');
    skeleton($('svcList'), 6);
    $('svcLive').hidden = true;
    $('svcCardPdf').hidden = true;
    loadCatalog(function () {
      loadLive(function () {
        db.rpc('rate_card_text_read').then(function (r) {
          /* A database from before the versions has no words table: the card
             is drawn as it always was, with no strip and no version line. */
          svcText = r.error ? null : (r.data || []);
          paintServicesPage();
        }).catch(function () { svcText = null; paintServicesPage(); });
      });
    });
  }

  // ---- Rate card versions (2026-10-13) --------------------------------------
  /* The card is edited as a draft and goes live as a numbered version
     (rate_card_publish); a quote, a client's line and the export read the
     version, never the draft (the user, 2026-10-13: "every version changed
     would proceed proper updates to the site and export"). */
  /* The card's words are edited from Settings' Templates (2026-10-29):
     an older `tab=words` address opens the card. */
  var SVC_TABS = [['card', 'Rate Card'], ['versions', 'Versions']];
  var svcTab = 'card', live = null, liveRead = false, svcText = null, svcVers = null, diffNow = { lines: {}, order: {}, words: {}, n: 0 };
  /* Review n changes (2026-10-22, SVC2-M1): the card shows only what the
     draft holds that the live version does not. */
  var svcReview = false;
  function loadLive(then) {
    if (liveRead) { then(live); return; }
    db.rpc('rate_card_current').then(function (r) {
      liveRead = true;
      live = !r.error && r.data && r.data.snapshot ? r.data : null;
      then(live);
    }).catch(function () { liveRead = true; live = null; then(null); });
  }
  function svcState() { return { tab: svcTab === 'card' ? '' : svcTab }; }
  /* One reading of a value for comparing the draft with the live version:
     keys in order, numbers as numbers, an empty value as nothing. */
  function canon(v) {
    if (v == null || v === '') return 'null';
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return k + ':' + canon(v[k]); }).join(',') + '}';
    if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) return String(Number(v));
    return JSON.stringify(v);
  }
  /* A block's words as printed: its fields filled from the profile and the
     settings (`shown`); a database before RATE CARD FIELDS answers the
     words alone. */
  function wordsShown(b) { return b.shown != null ? b.shown : b.value; }
  /* Each named as Settings names it (QR, 2026-12-09: a saved setting reads the same everywhere). */
  var SVC_TERMS = [['sst_pct', AGENCY.tax_label], ['term_1_3', 'Under 3 months'], ['term_4_5', '3 to 5 months'], ['term_6_11', '6 to 11 months'],
    ['term_12_23', '12 to 17 months'], ['term_18_23', '18 to 23 months'], ['term_24', '24 months']];
  function pctWord(v) { return v == null || v === '' ? 'not set' : Number(v) + '%'; }
  var SVC_CMP = ['category', 'name', 'rate', 'unit', 'active', 'note', 'detail', 'min_months', 'spec'];
  /* A line's place is its rank in its category, never the figure: a line
     added after its kind moves the figures of the lines after it, which is
     no change to their order (2026-11-25). */
  function svcRanks(list) {
    var by = {}, out = {};
    (list || []).slice().sort(function (a, b) {
      return (Number(a.position || 0) - Number(b.position || 0)) || String(a.slug).localeCompare(String(b.slug));
    }).forEach(function (x) {
      by[x.category] = (by[x.category] || 0) + 1;
      out[x.slug] = x.category + '#' + by[x.category];
    });
    return out;
  }
  /* What the draft holds that the live version does not: each line New or
     Changed, a line gone, each block of words changed. */
  function svcDiff() {
    var out = { lines: {}, was: {}, order: {}, gone: 0, goneNames: [], words: {}, terms: [], n: 0 };
    if (!live) return out;
    /* SST and the term percentages publish with the card, as
       rate_card_publish counts them (2026-11-06: a term changed in Settings
       drew no Publish). */
    var had = live.snapshot.settings || {}, today = window.ADspaceClock.today();
    SVC_TERMS.forEach(function (t) {
      var now = MON.setting(t[0], today), was = had[t[0]];
      if (canon(now) !== canon(was)) { out.terms.push(t[1] + ': ' + pctWord(was) + ' → ' + pctWord(now)); out.n++; }
    });
    var was = {};
    (live.snapshot.services || []).forEach(function (x) { was[x.slug] = x; });
    var rankWas = svcRanks(live.snapshot.services), rankNow = svcRanks(catalog);
    (catalog || []).forEach(function (s) {
      var w = was[s.slug];
      if (!w) { out.lines[s.slug] = 'New'; out.n++; return; }
      var moved = rankWas[s.slug] !== rankNow[s.slug];
      if (moved) out.order[s.slug] = true;
      if (moved || SVC_CMP.some(function (k) { return canon(s[k]) !== canon(w[k]); })) { out.lines[s.slug] = 'Changed'; out.was[s.slug] = w; out.n++; }
      delete was[s.slug];
    });
    out.gone = Object.keys(was).length; out.n += out.gone;
    out.goneNames = Object.keys(was).map(function (k) { return was[k].name || k; });
    /* The words as the card prints them, each field filled (RATE CARD
       FIELDS, 2026-12-11); a shared line counts in the blocks that include it. */
    var said = live.snapshot.text || {};
    (svcText || []).forEach(function (b) {
      if (!b.shared && canon(wordsShown(b)) !== canon(said[b.key])) { out.words[b.key] = 'Changed'; out.n++; }
    });
    return out;
  }
  function paintServicesPage() {
    var versioned = svcText !== null;
    var strip = $('svcTabs');
    strip.hidden = !versioned;
    if (!versioned) svcTab = 'card';
    if (versioned) {
      strip.innerHTML = SVC_TABS.map(function (t) {
        var on = t[0] === svcTab;
        return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-tab="' + t[0] + '" id="svcTab-' + t[0] + '"' +
          ' aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '"><span>' + esc(t[1]) + '</span></button>';
      }).join('');
      if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(strip);
    }
    $('svcList').hidden = svcTab !== 'card';
    $('svcVersions').hidden = svcTab !== 'versions';
    diffNow = svcDiff();
    if (!live || !diffNow.n) svcReview = false;
    /* While the changes are reviewed the card is not searched: what shows
       is what changed (SVC2-M1). */
    var find = $('svcFind') && $('svcFind').closest('.cmdbar-find');
    if (find) find.hidden = svcTab !== 'card' || svcReview;
    $('svcCount').hidden = svcTab !== 'card' || svcReview;
    /* A service is added on the card itself, never from its wording or versions. */
    $('svcAdd').hidden = !maySvc() || svcTab !== 'card';
    paintLiveLine();
    if (svcTab === 'card') paintCatalog();
    if (svcTab === 'versions') paintVersions();
  }
  if ($('svcTabs')) {
    $('svcTabs').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.tab');
      if (!b || b.getAttribute('data-tab') === svcTab) return;
      svcTab = b.getAttribute('data-tab');
      svcReview = false;
      msg('svcListMsg', '');
      paintServicesPage();
      setUrl();
    });
    $('svcTabs').addEventListener('keydown', function (e) {
      var tabs = Array.prototype.slice.call(this.querySelectorAll('.tab'));
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
      if (to === null || !tabs[to]) return;
      e.preventDefault();
      tabs[to].click(); tabs[to].focus();
    });
  }
  function paintLiveLine() {
    var box = $('svcLive');
    if (svcText === null) { box.hidden = true; return; }
    var d = diffNow;
    box.hidden = false;
    box.innerHTML = '<span class="svc-live-now">' + (live
        ? '<span class="chip-state is-live">Live</span> <b>v.' + esc(live.version) + '</b>' +
          (live.valid_until ? ' · valid until ' + esc(niceDate(live.valid_until)) : '')
        : '<span class="chip-state is-off">Not published</span>') + '</span>' +
      '<span class="svc-live-acts">' +
        /* Review n changes (2026-10-22, SVC2-M1): a toggle beside Publish
           showing only what changed, each line from and to. */
        (live && d.n ? '<button class="btn btn-sm svc-live-n" id="svcReview" type="button" aria-pressed="' + svcReview + '">Review ' +
          d.n + ' change' + (d.n === 1 ? '' : 's') + '</button>' : '') +
        (maySvc() && (d.n || !live)
          ? '<button class="btn btn-sm btn-primary" id="svcPublish" type="button" data-need="services:manage">' + PLANE + 'Publish</button>' : '') +
      '</span>';
    var pb = $('svcPublish');
    if (pb) pb.addEventListener('click', function () { publishCard(pb, d); });
    var rv = $('svcReview');
    if (rv) rv.addEventListener('click', function () { reviewCard(!svcReview); });
    $('svcCardPdf').hidden = !live;
  }
  /* The rate card as the team issues it, drawn from the live version and
     saved under its own name (js/ratecardpdf.js). */
  /* `card` is the live version unless a version's row names another, which
     is read whole at the press (ux-audit SVC-9: every version downloads). */
  function cardPdf(btn, read) {
    var docs = window.ADspaceDocs, tab = docs && docs.tabFor ? docs.tabFor() : null;
    var m = $('svcLiveMsg'), card = live;
    btn.disabled = true;
    if (m) { m.hidden = true; m.textContent = ''; }
    Promise.resolve(read ? read() : live).then(function (c) {
      if (!c || !c.snapshot) throw new Error('The version could not be loaded.');
      card = c;
      if (!window.ADspaceRateCardPdf) throw new Error('The PDF tools did not load. Refresh the page and try again.');
      return window.ADspaceRateCardPdf.draw(card);
    }).then(function (blob) {
      btn.disabled = false;
      docs.save(blob, AGENCY.trading_name + ' Rate Card ' + window.ADspaceRateCardPdf.tag(card) + '.pdf', tab);
    }).catch(function (e) {
      btn.disabled = false;
      if (docs && docs.shut) docs.shut(tab);
      if (m) { m.hidden = false; m.className = 'msg err'; m.textContent = 'The PDF could not be generated. ' + ((e && e.message) || 'Please try again.'); }
    });
  }
  var PLANE = window.ADspaceIcons.glyph('plane');
  function nextVersion(v) {
    var p = String(v || '').split('.').map(Number);
    if (!p.length || p.some(isNaN)) return '';
    p[p.length - 1] += 1;
    return p.join('.');
  }
  var PUB_SAID = { 'bad-version': 'Enter the version as numbers with dots, for example 2.0.7.',
    'version-taken': 'That version is already published. Enter a later version.', 'bad-date': 'Valid until cannot be in the past.',
    'no-change': 'Nothing has changed since the published version. Change a service or the wording first.', 'too-long': 'Enter a note of up to 500 characters.',
    denied: 'You do not have permission to publish the Rate Card. Please ask an admin.' };
  /* What a line's change moved, from and to, in the record's own words
     ("Rate: RM 2,830.00 → RM 2,900.00"; 2026-10-22, SVC2-M1). */
  var SVC_LIST = 5;
  function svcMoved(was, now, ordered) {
    var view = function (x) {
      return { name: x.name, category: x.category, rate: x.rate == null ? 'On quote' : MON.money2(x.rate),
        unit: x.unit, min_months: x.min_months, active: x.active === false ? 'Inactive' : 'Active', detail: x.detail, note: x.note };
    };
    var said = window.ADspaceRecords.changes(view(was), view(now), [['name', 'Name'], ['category', 'Category'], ['rate', 'Rate'],
      ['unit', 'Unit'], ['min_months', 'Minimum months'], ['active', 'State'], ['detail', 'Inclusions'], ['note', 'Note']]);
    var more = [];
    if (canon(was.spec) !== canon(now.spec)) more.push('Quotation details changed');
    if (ordered) more.push('Order changed');
    return [said].concat(more).filter(Boolean).join('; ');
  }
  function changeList(d) {
    var out = [];
    (catalog || []).forEach(function (s) {
      if (d.lines[s.slug] === 'New') out.push(s.name + ': new service');
      else if (d.lines[s.slug]) out.push(s.name + ': ' + (svcMoved(d.was[s.slug] || {}, s, d.order[s.slug]) || 'changed'));
    });
    (d.goneNames || []).forEach(function (n) { out.push(n + ': removed'); });
    (svcText || []).forEach(function (b) {
      if (d.words[b.key]) out.push(String(b.label || b.key).replace(/\s*\([^)]*\|[^)]*\)\s*$/, '') + ': wording changed');
    });
    (d.terms || []).forEach(function (t) { out.push(t); });
    return out;
  }
  function reviewCard(on) {
    svcReview = on;
    if (on && svcTab !== 'card') { svcTab = 'card'; setUrl(); }
    msg('svcListMsg', '');
    paintServicesPage();
    var rv = $('svcReview');
    if (rv) rv.focus();
  }
  function publishCard(btn, d) {
    var parts = [];
    var lines = Object.keys(d.lines).length, words = Object.keys(d.words).length;
    /* "2 lines and 1 block of wording changed." (2026-10-22, SVC2-6). */
    if (lines) parts.push(lines + ' service' + (lines === 1 ? '' : 's') + ' changed');
    if (d.gone) parts.push(d.gone + ' service' + (d.gone === 1 ? '' : 's') + ' removed');
    if (words) parts.push(words + ' wording change' + (words === 1 ? '' : 's'));
    if (d.terms.length) parts.push(d.terms.length + ' tax or term figure' + (d.terms.length === 1 ? '' : 's') + ' changed');
    var said = parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
    /* The same changes Review shows, five, then how many more (SVC2-M1). */
    var list = changeList(d), more = list.length - SVC_LIST;
    window.ADspaceConfirm.ask({
      title: 'Publish the Rate Card',
      body: (said ? said.charAt(0).toUpperCase() + said.slice(1) + '.\n' : '') +
        (list.length ? list.slice(0, SVC_LIST).join('\n') + (more > 0 ? '\nand ' + more + ' more' : '') + '\n\n' : '') +
        'Quotations, client service lines and the Rate Card download will use this version once it is published.',
      go: 'Publish', wait: true,
      fields: [
        { name: 'v', label: 'Version', value: live ? nextVersion(live.version) : '2.0.6', placeholder: '2.0.7', type: 'text',
          need: 'A version is required.' },
        { name: 'until', label: 'Valid until', type: 'date', value: live && live.valid_until ? String(live.valid_until).slice(0, 10) : '', required: false },
        { name: 'note', label: 'Note', placeholder: 'Optional', required: false }
      ]
    }, function (v) {
      return db.rpc('rate_card_publish', { p_version: v.v, p_valid_until: v.until || null, p_note: v.note || null }).then(function (r) {
        if (r.error) return /function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
        if (r.data && r.data.error) return PUB_SAID[r.data.error] || 'Not published.';
        liveRead = false; svcVers = null;
        loadLive(function () { paintServicesPage(); msg('svcListMsg', 'Published v.' + v.v + '.', 'ok'); });
        return '';
      });
    });
  }

  /* A block of the card's words as a row: its name, Changed where the draft
     moved it, the first line, its pen (none where only read: the changes
     reviewed on Services). */
  function wordRow(b, d, ro) {
    var row = document.createElement('div');
    row.className = 'svc-row cat-row rcw-row';
    /* The label's column list and the row's pipes are how the card
       stores a table; the row reads them as words (ux-audit SVC-6). */
    var first = String(wordsShown(b) || '').split('\n')[0].split(/\s*\|\s*/).join(' · ');
    var named = String(b.label || '').replace(/\s*\([^)]*\|[^)]*\)\s*$/, '');
    row.innerHTML = '<span class="svc-name"><b>' + esc(named) + (d.words[b.key] ? ' <span class="chip">' + d.words[b.key] + '</span>' : '') + '</b>' +
      '<small>' + (first ? esc(first) : '<span class="muted">Not set</span>') + '</small></span>' +
      /* Edit is the row's one act, its pen on the row, never a ⋯ of
         one item (2026-10-20, SVC-1). */
      '<span class="team-act">' + (maySvc() && !ro
        ? '<button class="kmenu-btn rcw-edit" data-a="edit" type="button" aria-label="Edit ' + esc(named) + '">' + PEN + '</button>'
        : '') + '</span>';
    if (maySvc() && !ro) row.querySelector('[data-a="edit"]').addEventListener('click', function () { editWords(b); });
    return row;
  }
  /* The card's own words, a block a key, grouped by the page they print on:
     Settings' Rate card wording sheet (2026-10-29). */
  var wording = { opener: null };
  function openWording(opener) {
    if (!maySvc() || !$('rcwListSheet')) return;
    wording.opener = opener || wording.opener || null;
    liveRead = false;
    loadLive(function () {
      db.rpc('rate_card_text_read').then(function (r) {
        if (r.error) {
          $('rcwList').innerHTML = '';
          msg('rcwListMsg', /relation|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message, 'err');
        } else {
          svcText = r.data || [];
          diffNow = svcDiff();
          msg('rcwListMsg', '');
          paintWords();
        }
        openSheet('rcwListSheet', wording.opener);
      });
    });
  }
  function paintWords() {
    var box = $('rcwList');
    box.innerHTML = '';
    var GRP = window.ADspaceGroup;
    var d = diffNow;
    var pages = [];
    (svcText || []).forEach(function (b) { if (pages.indexOf(b.page) < 0) pages.push(b.page); });
    if (!pages.length) { box.innerHTML = '<div class="softpanel"><div class="emptyline"><b>No entries.</b></div></div>'; return; }
    pages.forEach(function (pg) {
      var blocks = svcText.filter(function (b) { return b.page === pg; });
      var key = 'words-' + String(pg).toLowerCase().replace(/[^a-z0-9]+/g, '-');
      box.appendChild(GRP.section({
        route: 'services', key: key, name: pg, count: blocks.length,
        shut: GRP.shut('services', key, false),
        table: function () {
          /* Words have no price: the row is the block and its pen, the
             Changed tag after its name (2026-10-22, SVC2-8). */
          var table = GRP.table('svc-row cat-row rcw-row', null);
          blocks.forEach(function (b) { table.appendChild(wordRow(b, d)); });
          return table;
        }
      }));
    });
  }
  /* Out of the editor, back to the list it was opened from. */
  function backToWords(said) {
    shutSheet('rcwBox');
    paintWords();
    msg('rcwListMsg', said || '', said ? 'ok' : '');
    openSheet('rcwListSheet', wording.opener);
  }
  /* A block of the card's words, edited as the card prints it: a list point
     by point (numbered, each its own field, moved up or removed), a table a
     row at a time under its columns (the label names them: "Tiers (Tier |
     Followers | Indicative Talent Fee)"), a sentence as one field. Nothing is
     typed as a box of lines (the user, 2026-10-13: "so ugly and untidy
     unstructured"). Saved as the lines the PDF reads. */
  var UP = window.ADspaceIcons.glyph('arrowup');
  var CROSS = window.ADspaceIcons.glyph('x');
  var rcw = null;
  function wordsShape(b) {
    var m = /\(([^)]*\|[^)]*)\)\s*$/.exec(b.label || '');
    var lines = String(b.value || '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (m) return { kind: 'cols', cols: m[1].split('|').map(function (x) { return x.trim(); }), fixed: lines.length < 2 && !/Tiers|Formats|Timeline/.test(b.label) };
    if (lines.length > 1 || /Included|Note|Terms|Opening/.test(b.label)) return { kind: 'list' };
    return { kind: 'one' };
  }
  function editWords(b) {
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    var shape = wordsShape(b);
    rcw = { b: b, shape: shape };
    $('rcwTitle').textContent = String(b.label || '').replace(/\s*\([^)]*\|[^)]*\)\s*$/, '');
    var head = $('rcwHead');
    /* A table of one column needs no header row over it (unslop 2). */
    head.hidden = shape.kind !== 'cols' || !shape.cols || shape.cols.length < 2;
    head.classList.toggle('is-fixed', !!shape.fixed);
    head.style.setProperty('--n', shape.cols ? shape.cols.length : 1);
    head.innerHTML = shape.kind === 'cols' ? shape.cols.map(function (c) { return '<span class="field-label">' + esc(c) + '</span>'; }).join('') : '';
    $('rcwRows').innerHTML = '';
    var lines = String(b.value || '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (shape.kind === 'one') lines = [String(b.value || '').trim()];
    if (!lines.length) lines = [''];
    lines.forEach(function (l) { rcwRow(l); });
    var add = $('rcwAdd');
    add.parentNode.hidden = shape.kind === 'one' || (shape.kind === 'cols' && shape.fixed);
    add.textContent = shape.kind === 'cols' ? 'Add item' : 'Add point';
    if (window.ADspaceActs && window.ADspaceActs.mark) window.ADspaceActs.mark(add);
    msg('rcwMsg', '', '');
    rcwNumber();
    shutSheet('rcwListSheet');
    openSheet('rcwBox');
  }
  function rcwRow(line) {
    var sh = rcw.shape, box = $('rcwRows');
    var row = document.createElement('div');
    row.className = 'rcw-pt' + (sh.kind === 'cols' ? ' is-cols' : '') + (sh.kind === 'one' ? ' is-one' : '');
    var cells = sh.kind === 'cols' ? String(line).split('|').map(function (x) { return x.trim(); }) : [line];
    var fields = sh.kind === 'cols'
      ? '<span class="rcw-cols" style="--n:' + sh.cols.length + '">' + sh.cols.map(function (c, i) {
          return '<span class="rcw-cell"><span class="field-label rcw-cl">' + esc(c) + '</span>' +
            '<textarea class="input" rows="1" data-oneline aria-label="' + esc(c) + '">' + esc(cells[i] || '') + '</textarea></span>';
        }).join('') + '</span>'
      : '<textarea class="input" rows="1" data-oneline aria-label="' + (sh.kind === 'one' ? 'Wording' : 'Point') + '">' + esc(cells[0] || '') + '</textarea>';
    var fixed = sh.kind === 'one' || (sh.kind === 'cols' && sh.fixed);
    row.innerHTML = (sh.kind === 'list' ? '<span class="rcw-no"></span>' : sh.kind === 'cols' && !fixed ? '<span class="rcw-no rcw-rowno"></span>' : '') + fields +
      (fixed ? '' : '<span class="rcw-acts"><button class="iconbtn" data-a="up" type="button">' + UP + '</button>' +
        '<button class="iconbtn" data-a="x" type="button">' + CROSS + '</button></span>');
    box.appendChild(row);
    if (!fixed) {
      row.querySelector('[data-a="up"]').addEventListener('click', function () {
        var prev = row.previousElementSibling;
        if (prev) { box.insertBefore(row, prev); rcwNumber(); row.querySelector('[data-a="up"]').focus(); }
      });
      row.querySelector('[data-a="x"]').addEventListener('click', function () {
        var next = row.nextElementSibling || row.previousElementSibling;
        box.removeChild(row);
        if (!box.children.length) rcwRow('');
        rcwNumber();
        var f = (next && next.parentNode ? next : box.lastElementChild).querySelector('textarea');
        if (f) f.focus();
      });
    }
    Array.prototype.forEach.call(row.querySelectorAll('textarea'), function (t) {
      if (window.ADspaceGrow) window.ADspaceGrow.fit(t);
    });
    return row;
  }
  function rcwNumber() {
    var rows = $('rcwRows').children, word = rcw.shape.kind === 'cols' ? 'row' : 'point';
    Array.prototype.forEach.call(rows, function (r, i) {
      var no = r.querySelector('.rcw-no');
      if (no) no.textContent = rcw.shape.kind === 'cols' ? 'Item ' + (i + 1) : (i + 1) + '.';
      var up = r.querySelector('[data-a="up"]'), x = r.querySelector('[data-a="x"]');
      if (up) { up.classList.toggle('is-first', i === 0); up.disabled = i === 0; up.setAttribute('aria-label', 'Move ' + word + ' ' + (i + 1) + ' up'); }
      if (x) x.setAttribute('aria-label', 'Remove ' + word + ' ' + (i + 1));
    });
  }
  function rcwValue() {
    var sh = rcw.shape, out = [];
    Array.prototype.forEach.call($('rcwRows').children, function (r) {
      var vals = Array.prototype.map.call(r.querySelectorAll('textarea'), function (t) { return t.value.replace(/\s+/g, ' ').trim(); });
      if (sh.kind === 'cols') { if (vals.some(Boolean)) out.push(vals.join(' | ')); }
      else if (vals[0]) out.push(vals[0]);
    });
    return out.join('\n');
  }
  function rcwSave() {
    var b = rcw.b, v = rcwValue(), btn = $('rcwSave');
    if (!v) { msg('rcwMsg', 'The wording is required.', 'err'); var f = $('rcwRows').querySelector('textarea'); if (f) f.focus(); return; }
    if (v === String(b.value || '').trim()) { backToWords(); return; }
    btn.disabled = true;
    db.rpc('rate_card_text_save', { p_key: b.key, p_value: v }).then(function (r) {
      btn.disabled = false;
      var no = r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : r.error.message)
        : r.data && r.data.error ? (r.data.error === 'denied' ? 'You do not have permission to change the Rate Card wording. Please ask an admin.'
          : r.data.error === 'too-long' ? 'Shorten the wording.'
          : r.data.error === 'unknown-field' ? window.ADspaceWords.line.unknownField(r.data.field, r.data.fields) : 'Not saved.') : '';
      if (no) { msg('rcwMsg', no, 'err'); return; }
      /* Every block as it now reads: a shared line changes the blocks that
         include it (RATE CARD FIELDS, 2026-12-11). */
      if (r.data && Array.isArray(r.data.blocks)) svcText = r.data.blocks;
      else { b.value = v; b.shown = null; }
      if (window.ADspaceSheet) window.ADspaceSheet.clean();
      diffNow = svcDiff();
      backToWords('Saved.');
    }).catch(function () { btn.disabled = false; msg('rcwMsg', 'Not saved. Please try again.', 'err'); });
  }
  (function () {
    if (!$('rcwBox')) return;
    $('rcwAdd').addEventListener('click', function () {
      var row = rcwRow(''); rcwNumber();
      var f = row.querySelector('textarea'); if (f) f.focus();
    });
    $('rcwSave').addEventListener('click', rcwSave);
    $('rcwCancel').addEventListener('click', function () { backToWords(); });
    sheetClose('rcwClose', 'rcwCancel');
    $('rcwListClose').addEventListener('click', function () { shutSheet('rcwListSheet'); });
  })();

  /* Every version published, newest first; the live one marked. */
  function paintVersions() {
    var box = $('svcVersions');
    if (!svcVers) {
      skeleton(box, 3);
      db.from('rate_card_versions').select('id, version, valid_until, note, published_at, published_by, published_by_id')
        .order('published_at', { ascending: false }).then(function (r) {
          if (r.error) {
            window.ADspaceState.failLine(box, 'Versions', r.error.message, function () { svcVers = null; paintVersions(); });
            return;
          }
          svcVers = r.data || [];
          paintVersions();
        });
      return;
    }
    box.innerHTML = '';
    var GRP = window.ADspaceGroup;
    box.appendChild(GRP.section({
      route: 'services', key: 'versions', name: 'Versions', count: svcVers.length, shut: false,
      table: function () {
        var table = GRP.table('svc-row cat-row rcv-row', ['Version', { text: 'State', cls: 'svc-rate' }, { text: 'Valid until', cls: 'svc-unit' }, '']);
        if (!svcVers.length) {
          var e = document.createElement('div');
          e.className = 'emptyline';
          e.innerHTML = '<b>No entries.</b>';
          table.appendChild(e);
        }
        svcVers.forEach(function (v, i) {
          var row = document.createElement('div');
          row.className = 'svc-row cat-row rcv-row';
          row.innerHTML = '<span class="svc-name"><b>v.' + esc(v.version) + '</b><small>' +
              esc(niceDate(String(v.published_at).slice(0, 10)) + (v.published_by ? ' · ' + bridge.whoIs(v.published_by_id, v.published_by) : '') + (v.note ? ' · ' + v.note : '')) + '</small></span>' +
            '<span class="svc-rate">' + (i === 0 ? '<span class="chip-state is-live">Live</span>' : '<span class="chip-state is-off">Replaced</span>') + '</span>' +
            /* A phone hides the heading, so the date names itself there
               (ux-audit SVC-4). */
            '<span class="svc-unit">' + (v.valid_until ? '<span class="rcv-k">Valid until </span>' + esc(niceDate(v.valid_until)) : '<span class="muted">—</span>') + '</span>' +
            '<span class="team-act"><button class="btn btn-sm" type="button" data-a="dl" aria-label="Download v.' + esc(v.version) + '">Download</button></span>';
          var dl = row.querySelector('[data-a="dl"]');
          dl.addEventListener('click', function () {
            cardPdf(dl, i === 0 && live && live.version === v.version ? null : function () {
              return db.from('rate_card_versions').select('id, version, valid_until, note, snapshot, published_at, published_by')
                .eq('id', v.id).maybeSingle().then(function (r) { if (r.error) throw new Error(r.error.message); return r.data; });
            });
          });
          table.appendChild(row);
        });
        return table;
      }
    }));
  }

  /* A line's quote details read as words: in the change log and the row. */
  function specWord(sp) {
    if (!sp || !sp.role) return '';
    var r = sp.role, A = window.ADspaceAgency, amt = function (n) { return A.currency_sign + ' ' + Number(n || 0).toLocaleString(A.locale); };
    if (r === 'plan') return 'Plan ' + sp.plan + ' · ' + sp.platforms + ' platform' + (sp.platforms == 1 ? '' : 's') + ' · ' +
      sp.contents + ' content pieces · ' + (sp.ads ? 'advertising budget up to ' + amt(sp.ad_budget) : 'no advertising') +
      ' · ' + mixWord(sp.mix);
    if (r === 'platform') return 'Platform: ' + window.ADspaceAPI.platformWord(sp.platform);
    if (r === 'ads') return 'Advertising budget up to ' + amt(sp.budget);
    if (r === 'booster') return 'Boosting budget up to ' + amt(sp.budget);
    if (r === 'language') return 'Added language';
    if (r === 'content') return 'Content: ' + sp.kind;
    if (r === 'verify') return 'Verification' + (sp.fee ? ' · ' + sp.fee : '');
    if (r === 'koc') return 'KOC package' + (sp.creators ? ' · ' + sp.creators + ' creators' : '');
    if (r === 'kol') return 'KOL management fee · ' + (sp.tiers || []).length + ' tiers';
    if (r === 'addon') return 'Add-on' + (sp.group ? ' · ' + sp.group : '');
    return r;
  }
  function mixWord(mix) {
    return (mix || []).map(function (m) {
      var p = [];
      if (m.graphic) p.push(m.graphic + ' graphic' + (m.graphic == 1 ? '' : 's'));
      if (m.reel) p.push(m.reel + ' reel' + (m.reel == 1 ? '' : 's'));
      return p.join(' + ');
    }).join('\n');
  }
  function mixOf(text) {
    var out = [], bad = false;
    String(text || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = {}, any = false;
      line.split(/\+|,|\band\b/i).forEach(function (part) {
        part = part.trim();
        if (!part) return;
        var x = /^(\d+)\s*x?\s*(graphics?|reels?)\b/i.exec(part);
        if (!x || Number(x[1]) < 1) { bad = true; return; }
        m[/^g/i.test(x[2]) ? 'graphic' : 'reel'] = Number(x[1]);
        any = true;
      });
      if (any) out.push(m);
    });
    return bad ? null : out;
  }
  function tiersWord(t) {
    return (t || []).map(function (x) { return (x.upto == null ? 'Above' : x.upto) + ' | ' + x.pct + ' | ' + x.min; }).join('\n');
  }
  function tiersOf(text) {
    var out = [], bad = false;
    String(text || '').split('\n').forEach(function (line) {
      if (!line.trim()) return;
      var p = line.split('|').map(function (x) { return x.trim().replace(new RegExp(MON.signRe(), 'gi'), '').replace(/[,%\s]/g, ''); });
      var up = /^above$/i.test(p[0]) ? null : Number(p[0]);
      if (p.length !== 3 || (up !== null && !(up > 0)) || !(Number(p[1]) >= 0) || !(Number(p[2]) >= 0)) { bad = true; return; }
      out.push({ upto: up, pct: Number(p[1]), min: Number(p[2]) });
    });
    return bad ? null : out;
  }
  function syncRole() {
    var role = $('svcRole').value;
    Array.prototype.forEach.call($('svcSpecSec').querySelectorAll('[data-role]'), function (el) {
      el.hidden = !role || (' ' + el.getAttribute('data-role') + ' ').indexOf(' ' + role + ' ') < 0;
    });
    $('svcPlanBudgetWrap').hidden = $('svcAds').value !== 'yes';
  }
  $('svcRole').addEventListener('change', syncRole);
  $('svcAds').addEventListener('change', syncRole);
  function fillSpec(sp) {
    sp = sp || {};
    $('svcRole').value = sp.role || '';
    /* The platforms managed for a fee: Settings' one list, those used for
       advertising, the one a line holds kept while set inactive. */
    var held = window.ADspaceAPI.platformKey(sp.platform || 'meta');
    $('svcPlatform').innerHTML = window.ADspaceAPI.platformList('ads', [held]).map(function (p) {
      return '<option value="' + esc(p.key) + '">' + esc(p.name) + '</option>';
    }).join('');
    $('svcPlatform').value = held;
    $('svcKind').value = sp.kind || 'graphic';
    $('svcFee').value = sp.fee || '';
    $('svcCreators').value = sp.creators || '';
    $('svcGroup').value = sp.group || 'Revisions & Turnaround';
    $('svcBudget').value = sp.budget || '';
    $('svcPlan').value = sp.plan || '';
    $('svcPlatforms').value = sp.platforms || '';
    $('svcContents').value = sp.contents || '';
    $('svcAds').value = sp.ads ? 'yes' : 'no';
    $('svcPlanBudget').value = sp.ad_budget || '';
    $('svcMix').value = mixWord(sp.mix);
    $('svcBest').value = sp.best_for || '';
    $('svcTiers').value = tiersWord(sp.tiers);
    syncRole();
  }
  /* The spec the sheet states, or a refusal naming the field. */
  function readSpec() {
    var role = $('svcRole').value;
    if (!role) return { spec: null };
    var n = function (id) { var v = String(val(id) || '').trim(); return v === '' ? null : Number(v); };
    var sp = { role: role };
    if (role === 'plan') {
      sp.plan = String(val('svcPlan') || '').trim().toUpperCase();
      if (!/^[A-Z]$/.test(sp.plan)) return { err: 'Enter the plan as one letter.', at: 'svcPlan' };
      sp.ads = $('svcAds').value === 'yes';
      sp.platforms = n('svcPlatforms');
      if (!(sp.platforms >= 1 && sp.platforms <= 99 && sp.platforms % 1 === 0)) return { err: 'The number of platforms is required.', at: 'svcPlatforms' };
      sp.contents = n('svcContents');
      if (!(sp.contents >= 1 && sp.contents <= 99 && sp.contents % 1 === 0)) return { err: 'Enter the content pieces per month.', at: 'svcContents' };
      sp.mix = mixOf(val('svcMix'));
      if (!sp.mix || !sp.mix.length || sp.mix.length > 3) return { err: 'Write each content option as 1 graphic + 3 reels, one per line, three at most.', at: 'svcMix' };
      if (sp.ads) {
        sp.ad_budget = n('svcPlanBudget');
        if (!(sp.ad_budget > 0)) return { err: 'The ad budget covered is required.', at: 'svcPlanBudget' };
      }
      var best = String(val('svcBest') || '').trim();
      if (best) sp.best_for = best;
    } else if (role === 'platform') sp.platform = $('svcPlatform').value;
    else if (role === 'ads' || role === 'booster') {
      sp.budget = n('svcBudget');
      if (!(sp.budget >= 1 && sp.budget % 1 === 0)) return { err: 'The ad budget covered is required.', at: 'svcBudget' };
    } else if (role === 'content') sp.kind = $('svcKind').value;
    else if (role === 'verify') { var fee = String(val('svcFee') || '').trim(); if (fee) sp.fee = fee; }
    else if (role === 'koc') { var c = n('svcCreators'); if (c) sp.creators = c; }
    else if (role === 'kol') {
      sp.tiers = tiersOf(val('svcTiers'));
      if (!sp.tiers || !sp.tiers.length) return { err: 'Write each tier as 3000 | 18 | 500, one per line.', at: 'svcTiers' };
    } else if (role === 'addon' || role === 'language') sp.group = $('svcGroup').value;
    return { spec: sp };
  }

  /* Loading is the shape of what is coming, not the word for it: a line of
     text that is replaced by rows makes the page jump by its own height. */
  function skeleton(box, n) {
    var html = '';
    for (var i = 0; i < n; i++) html += '<div class="skel-row"></div>';
    box.innerHTML = '<div class="softpanel"><div class="skel">' + html + '</div></div>';
  }

  // The tiers the card is read in, and the categories inside each.
  function svcTiers(rows) {
    var extra = rows.map(function (s) { return s.category; })
      .filter(function (k, i, a) { return CATS.indexOf(k) < 0 && a.indexOf(k) === i; });
    return [
      ['Services', ['Content', 'Account management', 'Monthly packages',
                    'KOC programmes', 'KOL programmes'].concat(extra)],
      ['Add-ons',  ['Verification', 'Add-ons']]
    ];
  }

  /* Name, what it includes and the unit: a search on the card is somebody
     looking for a line to quote, and they rarely remember its exact title. */
  function svcMatch(s) {
    if (!svcFind) return true;
    var hay = [s.name, s.sku, s.note, s.unit, s.detail, s.category].join(' ').toLowerCase();
    return hay.indexOf(svcFind) > -1;
  }

  function paintCatalog() {
    var box = $('svcList');
    box.innerHTML = '';
    var all = catalog || [];
    if (svcReview) { paintReview(box, all); return; }
    var rows = all.filter(svcMatch);
    var count = $('svcCount');
    if (count) {
      count.textContent = !all.length ? ''
        : rows.length === all.length ? all.length + ' services'
        : rows.length + ' of ' + all.length;
    }

    if (!all.length) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline">' +
        '<b>The Rate Card is empty.</b>' +
        (maySvc() ? '<button class="btn btn-sm" data-a="first" type="button">Add service</button>' : '') +
        '</div></div>';
      var first = box.querySelector('[data-a="first"]');
      if (first) first.addEventListener('click', function () { openSvc(null); });
      return;
    }
    if (!rows.length) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline">' +
        '<b>No matches.</b><button class="btn btn-sm" data-a="clear" type="button">Clear filters</button>' +
        '</div></div>';
      box.querySelector('[data-a="clear"]').addEventListener('click', clearSvcFilters);
      return;
    }

    /* A card per category under its own heading, the shape every directory
       in this console takes, in the order the card sells them: what is sold
       first, then what is added to it. It was two cards with the categories
       as uppercase divider rows inside them; the user asked for a card per
       category on 2026-09-22, as the Register and the Clients list draw.
       A filter opens every card. */
    var GRP = window.ADspaceGroup;
    var filtered = rows.length !== all.length;
    var seen = {};
    svcTiers(all).forEach(function (t) {
      t[1].forEach(function (k) {
        if (seen[k]) return;
        seen[k] = true;
        /* An inactive line follows the lines offered, the card's order
           otherwise kept (2026-11-03). */
        var lines = rows.filter(function (s) { return s.category === k; })
          .map(function (s, i) { return [s.active === false ? 1 : 0, i, s]; })
          .sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); }).map(function (x) { return x[2]; });
        if (!lines.length) return;
        var key = String(k).toLowerCase().replace(/[^a-z0-9]+/g, '-');
        box.appendChild(GRP.section({
          route: 'services', key: key, name: k, count: lines.length,
          shut: !filtered && GRP.shut('services', key, false),
          table: function () {
            /* One heading over the amount and the unit: the unit qualifies
               the price ("RM 360.00  Per post"), so two headings over what
               reads as one value said Rate and Unit where a person reads a
               price. The cells stay two tracks so every amount keeps the
               same right edge. */
            var table = GRP.table('svc-row cat-row',
              ['Service', { text: 'Price', cls: 'svc-rate' }, { text: '', cls: 'svc-unit' }, '']);
            lines.forEach(function (s) { table.appendChild(catalogRow(s)); });
            return table;
          }
        }));
      });
    });
  }

  /* Review n changes (2026-10-22, SVC2-M1): only the lines the draft
     changed, each naming what moved from and to, then the lines removed and
     the blocks of wording changed, under one line with the way back. */
  function paintReview(box, all) {
    var d = diffNow, GRP = window.ADspaceGroup;
    var note = document.createElement('p');
    note.className = 'msg svc-review-note';
    note.innerHTML = 'Showing the ' + d.n + ' change' + (d.n === 1 ? '' : 's') + ' not published. ' +
      '<button class="linkbtn" type="button" data-a="whole">Show the whole Rate Card</button>';
    box.appendChild(note);
    note.querySelector('[data-a="whole"]').addEventListener('click', function () { reviewCard(false); });
    var seen = {};
    svcTiers(all).forEach(function (t) {
      t[1].forEach(function (k) {
        if (seen[k]) return;
        seen[k] = true;
        var lines = all.filter(function (s) { return s.category === k && d.lines[s.slug]; });
        if (!lines.length) return;
        box.appendChild(GRP.section({
          route: 'services', key: 'review-' + String(k).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: k, count: lines.length, shut: false,
          table: function () {
            var table = GRP.table('svc-row cat-row', ['Service', { text: 'Price', cls: 'svc-rate' }, { text: '', cls: 'svc-unit' }, '']);
            lines.forEach(function (s) {
              var row = catalogRow(s);
              var moved = d.lines[s.slug] === 'Changed' ? svcMoved(d.was[s.slug] || {}, s, d.order[s.slug]) : '';
              if (moved) row.querySelector('.svc-name').insertAdjacentHTML('beforeend', '<small class="svc-moved">' + esc(moved) + '</small>');
              table.appendChild(row);
            });
            return table;
          }
        }));
      });
    });
    if (d.gone) {
      var gone = document.createElement('div');
      gone.className = 'softpanel';
      gone.innerHTML = '<div class="emptyline"><b>' + d.gone + ' line' + (d.gone === 1 ? '' : 's') + ' removed</b>' +
        '<span class="muted">' + esc(d.goneNames.join(', ')) + '</span></div>';
      box.appendChild(gone);
    }
    var blocks = (svcText || []).filter(function (b) { return d.words[b.key]; });
    if (blocks.length) {
      box.appendChild(GRP.section({
        route: 'services', key: 'review-words', name: 'Wording', count: blocks.length, shut: false,
        table: function () {
          var table = GRP.table('svc-row cat-row rcw-row', null);
          blocks.forEach(function (b) { table.appendChild(wordRow(b, d, true)); });
          return table;
        }
      }));
    }
    if (d.terms.length) {
      var terms = document.createElement('div');
      terms.className = 'softpanel';
      terms.innerHTML = '<div class="emptyline"><b>Tax and terms</b><span class="muted">' + esc(d.terms.join(' · ')) + '</span></div>';
      box.appendChild(terms);
    }
  }

  function clearSvcFilters() {
    svcFind = '';
    if ($('svcFind')) $('svcFind').value = '';
    paintCatalog();
  }

  if ($('svcFind')) $('svcFind').addEventListener('input', function () {
    svcFind = this.value.trim().toLowerCase();
    paintCatalog();
  });
  function catalogRow(s) {
    var row = document.createElement('div');
    row.className = 'svc-row' + (s.active === false ? ' is-off' : '');
    var off = s.active === false;
    /* Nearly every line on the card is active, so a green Active on every row
       spent the one accent on the ordinary case and buried the price under a
       control taller than it. The row is the name and what it costs; Inactive
       is the exception, so that is what gets named. */
    row.setAttribute('data-slug', s.slug);
    /* A line of parts wraps between its parts, never inside one: a count
       keeps its word (2026-10-20, SVC-3). */
    var nameWords = esc(s.name).replace(/(\d[\d,.]*) (?=\S)/g, '$1\u00a0');
    row.innerHTML =
      '<span class="svc-name"><b>' + nameWords + (off ? ' <span class="tone is-off">Inactive</span>' : '') +
        (diffNow.lines[s.slug] ? ' <span class="chip">' + diffNow.lines[s.slug] + '</span>' : '') + '</b>' +
        /* The Bukku item code under the name, in the token face, as a
           client's ID sits under theirs (2026-10-15). */
        (s.sku ? '<small class="svc-sku">' + esc(s.sku) + '</small>' : '') +
        (s.note ? '<small>' + esc(s.note) + '</small>' : '') + '</span>' +
      /* The price is changed where it is read (ux-audit SVC-1): for whoever
         keeps the card it is the control, as My Work's due date is. */
      '<span class="svc-rate">' + (maySvc()
        ? '<button class="tinline svc-rate-edit" type="button" data-a="rate" aria-label="Change the rate of ' + esc(s.name) + '">' + rateWord(s) + '</button>'
        : rateWord(s)) + '</span>' +
      '<span class="svc-unit">' + esc(s.unit || '') + '</span>' +
      '<span class="team-act">' + (maySvc()
        ? '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' +
            '<button class="kmenu-item" data-g="2" data-a="edit" type="button" role="menuitem">Edit</button>' +
            /* A line moves one place within its category, among the lines in
               its own state, as the list draws them (2026-11-25). */
            (svcNext(s, -1) ? '<button class="kmenu-item" data-g="2" data-a="up" type="button" role="menuitem">Move up</button>' : '') +
            (svcNext(s, 1) ? '<button class="kmenu-item" data-g="2" data-a="down" type="button" role="menuitem">Move down</button>' : '') +
            // Taking a line off the card is a decision of the year, not a select.
            '<button class="kmenu-item" data-g="5" data-a="state" type="button" role="menuitem">' +
              (off ? 'Set active' : 'Set inactive') + '</button>' +
            /* Inactive first, then gone, as it is for a letter and a contact:
               a line is taken off the card before it can be taken out of it.
               Drawn only where Services is managed. */
            (off ? '<button class="kmenu-item is-danger" data-g="6" data-a="del" data-need="services:manage" type="button" role="menuitem">Delete</button>' : '') +
          '</div>'
        : '') + '</span>';
    row.classList.add('cat-row');
    if (maySvc()) {
      wireMenu(row);
      row.querySelector('[data-a="edit"]').addEventListener('click', function () { openSvc(s); });
      var rb = row.querySelector('[data-a="rate"]');
      rb.addEventListener('click', function () { rateInPlace(s, rb); });
      var del = row.querySelector('[data-a="del"]');
      if (del) del.addEventListener('click', function () { purgeSvc(s); });
      [['up', -1], ['down', 1]].forEach(function (m) {
        var b = row.querySelector('[data-a="' + m[0] + '"]');
        if (b) b.addEventListener('click', function () { moveSvc(s, m[1], true); });
      });
      row.querySelector('[data-a="state"]').addEventListener('click', function () {
        Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
        patchSvc(s, { active: off }, off ? 'service.on' : 'service.off');
      });
    }
    return row;
  }
  function rateWord(s) {
    return s.rate != null ? esc(MON.money2(s.rate)) : '<span class="muted">On quote</span>';
  }
  /* The figure becomes its field where it stands and a tick beside it saves
     it (js/ask.js); empty is On quote. The draft takes it, so the line reads
     Changed until the card is published again, as the sheet's Save does. */
  function rateInPlace(s, host) {
    var tick = document.createElement('button');
    tick.type = 'button';
    tick.className = 'tl-pen svc-rate-tick';
    host.parentNode.insertBefore(tick, host.nextSibling);
    window.ADspaceAsk.rename(host, tick, {
      type: 'number',
      value: s.rate == null ? '' : String(s.rate),
      allowEmpty: true,
      label: 'Rate of ' + s.name,
      saveLabel: 'Save the rate',
      onClose: function () { tick.remove(); },
      /* A rate refused stays open with what was typed and the reason under
         it; a database refusal is said on its row, in sight (2026-10-27,
         SVC-10). */
      check: function (v) { return v === '' || (isFinite(Number(v)) && Number(v) >= 0) ? '' : 'Enter the rate as an amount in ' + AGENCY.currency_sign + '.'; },
      save: function (v) {
        var rate = v === '' ? null : Number(v);
        if (rate === (s.rate == null ? null : Number(s.rate))) return;
        var onRow = function (text, kind) {
          var at = document.querySelector('#svcList .svc-row[data-slug="' + (window.CSS && CSS.escape ? CSS.escape(s.slug) : s.slug) + '"] .svc-name');
          if (!at) { msg('svcListMsg', text, kind); return; }
          var said = document.createElement('small'); said.className = 'msg ' + kind + ' svc-said'; said.setAttribute('role', kind === 'err' ? 'alert' : 'status');
          said.textContent = text; at.appendChild(said);
        };
        db.from('services').update({ rate: rate }).eq('slug', s.slug).select('slug').then(function (r) {
          if (r.error) { paintServicesPage(); onRow(r.error.message, 'err'); return; }
          if (!(r.data || []).length) { paintServicesPage(); onRow('Not saved. The database refused the request.', 'err'); return; }
          log('service.changed', s.name, changed({ rate: s.rate }, { rate: rate }, [['rate', 'Rate']]));
          /* Repainted from the row as written, never read again: nothing
             moves but the figure and its Changed tag. */
          s.rate = rate;
          paintServicesPage();
          /* Said on the row it changed, in sight (2026-10-20, SVC-2). */
          onRow('Saved.', 'ok');
        }).catch(function () { paintServicesPage(); onRow('Not saved. Please try again.', 'err'); });
      }
    });
  }
  /* Move up and Move down (2026-11-25): a line changes places with the next
     line of its category in its own state, through `rate_card_move`, which
     refuses an order other than the one this page holds; the list repaints
     from the order it answers, with Undo under the category. */
  function svcOrder(cat) {
    return (catalog || []).filter(function (x) { return x.category === cat; }).slice()
      .sort(function (a, b) { return (Number(a.position || 0) - Number(b.position || 0)) || String(a.slug).localeCompare(String(b.slug)); });
  }
  function svcNext(s, dir) {
    var list = svcOrder(s.category).filter(function (x) { return (x.active === false) === (s.active === false); });
    var at = list.indexOf(s);
    return at < 0 ? null : list[at + dir] || null;
  }
  var MOVE_SAID = { denied: 'You do not have permission to change the Rate Card. Please ask an admin.',
    gone: 'This service no longer exists.', stale: STALE_LINE };
  function moveSvc(s, dir, undoable) {
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    var seen = svcOrder(s.category).map(function (x) { return x.slug; });
    var cat = s.category;
    var take = function (order) {
      (order || []).forEach(function (o) {
        (catalog || []).forEach(function (x) { if (x.slug === o.slug) x.position = o.position; });
      });
      /* The list draws the card in the order it holds. */
      (catalog || []).sort(function (a, b) {
        return (Number(a.position || 0) - Number(b.position || 0)) || String(a.slug).localeCompare(String(b.slug));
      });
    };
    var group = function () {
      var key = String(cat).toLowerCase().replace(/[^a-z0-9]+/g, '-');
      var row = document.querySelector('#svcList .svc-row[data-slug="' + (window.CSS && CSS.escape ? CSS.escape(s.slug) : s.slug) + '"]');
      return (row && row.closest('.crm-group')) || document.querySelector('#svcList [data-band="' + key + '"]');
    };
    db.rpc('rate_card_move', { p_slug: s.slug, p_dir: dir, p_seen: seen }).then(function (r) {
      var d = r.data || {};
      if (r.error) {
        msg('svcListMsg', /function|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : 'Not saved. Please try again.', 'err');
        return;
      }
      if (d.error) {
        if (d.error === 'gone') catalog = (catalog || []).filter(function (x) { return x.slug !== s.slug; });
        take(d.order);
        paintServicesPage();
        msg('svcListMsg', MOVE_SAID[d.error] || 'Not saved. Please try again.', 'err');
        return;
      }
      take(d.order);
      paintServicesPage();
      msg('svcListMsg', '');
      var host = group();
      if (!host) return;
      if (undoable) {
        window.ADspaceAdmin.undoHere(dir < 0 ? 'Moved up.' : 'Moved down.', function () { moveSvc(s, -dir, false); }, host);
      }
    }).catch(function () { msg('svcListMsg', 'Not saved. Please try again.', 'err'); });
  }
  /* A rate card line a client is on stays, because the card is what a person
     picks from and a line that vanishes mid-quote is a line somebody has to
     find again. A client's own service line keeps its own label and rate, so
     removing the card row costs a confirmed engagement nothing; what it costs
     is the next quote, which is why the count is the answer rather than the
     force. */
  function purgeSvc(s) {
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });

    db.from('client_services').select('id').eq('service_slug', s.slug).is('archived_at', null).then(function (q) {
      if (q.error) { msg('svcListMsg', q.error.message, 'err'); return; }
      purgeAsk(s, q);
    }).catch(function () { msg('svcListMsg', 'Not deleted. Please try again.', 'err'); });
  }
  function purgeAsk(s, q) {
    var n = (q.data || []).length;
    if (n) {
      msg('svcListMsg', s.name + ' is on ' + n + ' client service line' + (n === 1 ? '' : 's') +
          '. Remove those lines first.', 'warn');
      return;
    }
    /* A line the live version still offers is quoted from until the next
       version goes live without it. */
    var liveRow = live && (live.snapshot.services || []).filter(function (x) { return x.slug === s.slug; })[0];
    if (liveRow && liveRow.active !== false) {
      msg('svcListMsg', s.name + ' is offered by the live version. Publish the Rate Card with it inactive first.', 'warn');
      return;
    }
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: s.name + ' leaves the Rate Card and cannot be quoted again. '
          + 'Letters already issued keep the line as it was written. This cannot be undone.',
      go: 'Delete',
      tone: 'danger',
      field: { label: 'Type the service name to confirm', placeholder: s.name, match: s.name, need: 'Type the service name to confirm.', mismatch: 'The service name does not match.' }
    }, function () {
      db.from('services').delete().eq('slug', s.slug).select('slug').then(function (r) {
        if (r.error) { msg('svcListMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('svcListMsg', 'Not deleted. The database refused the request.', 'err'); return; }
        log('service.deleted', s.name, s.category || '');
        /* Taken off the list as read, never the whole page read again
           (2026-10-22, SVC2-7). */
        catalog = (catalog || []).filter(function (x) { return x.slug !== s.slug; });
        paintServicesPage();
        msg('svcListMsg', 'Deleted.', 'ok');
      }).catch(function () { msg('svcListMsg', 'Not deleted. Please try again.', 'err'); });
    });
  }
  /* A line set inactive or active is changed where it stands, the list
     repainted from the row as written (2026-10-22, SVC2-7). */
  function patchSvc(s, patch, action) {
    db.from('services').update(patch).eq('slug', s.slug).select('slug').then(function (r) {
      if (r.error) { msg('svcListMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('svcListMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log(action, s.name, '');
      Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
      paintServicesPage();
    }).catch(function () { msg('svcListMsg', 'Not saved. Please try again.', 'err'); });
  }
  function openSvc(s) {
    /* The row's ⋯ shuts before the sheet opens over it (SVC2-2). */
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
    editingSvc = s || null;
    $('svcCat').innerHTML = CATS.map(function (k) { return '<option value="' + esc(k) + '">' + esc(k) + '</option>'; }).join('');
    $('svcTitle').textContent = s ? 'Edit service' : 'Add service';
    $('svcSave').textContent = s ? 'Save' : 'Add service';  // a new record's sheet reads as the bar (2026-11-03)
    $('svcCat').value = s ? s.category : CATS[0];
    $('svcName').value = s ? s.name : '';
    $('svcSku').value = s ? (s.sku || '') : '';
    $('svcRate').value = s && s.rate != null ? Number(s.rate) : '';
    $('svcUnit').value = s ? (s.unit || '') : '';
    $('svcMin').value = s ? Math.max(1, Number(s.min_months || 1)) : 1;
    $('svcDetail').value = s ? (s.detail || '') : '';
    fillSpec(s ? s.spec : null);
    msg('svcMsg', '');
    /* Nothing is focused when the sheet opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the
       form, and the first field is rarely the one somebody came to change. */
    openSheet('svcBox');
  }
  $('svcAdd').addEventListener('click', function () { openSvc(null); });
  $('svcCardPdf').addEventListener('click', function () { cardPdf(this); });
  $('svcCancel').addEventListener('click', function () { shutSheet('svcBox'); editingSvc = null; });
  $('svcSave').addEventListener('click', function () {
    var name = val('svcName');
    if (!name) { msg('svcMsg', 'A name is required.', 'err'); $('svcName').focus(); return; }
    /* The SKU is Bukku's item code as typed: letters, digits and . _ / -,
       one line each (services_sku_idx), optional. */
    var sku = val('svcSku');
    if (sku && !/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,39}$/.test(sku)) {
      msg('svcMsg', 'Enter the SKU as letters, digits and . _ / - only.', 'err'); $('svcSku').focus(); return;
    }
    var sp = readSpec();
    if (sp.err) { msg('svcMsg', sp.err, 'err'); if ($(sp.at)) $(sp.at).focus(); return; }
    var row = { category: $('svcCat').value, name: name, sku: sku || null,
                rate: val('svcRate') === '' ? null : Number(val('svcRate')), unit: val('svcUnit') || null,
                min_months: Math.max(1, Number(val('svcMin') || 1)), detail: val('svcDetail') || null, spec: sp.spec };
    /* One press, one write: Save rests while it is out (2026-10-22,
       SVC2-1). A duplicate is named by what clashed: the SKU's own index,
       else the name the line's key is made from. */
    var go = $('svcSave');
    go.disabled = true;
    var after = function (r) {
      go.disabled = false;
      if (r.error) {
        var m = r.error.message || '';
        if (/services_sku_idx/i.test(m)) { msg('svcMsg', 'That SKU is used by another service. Enter another SKU.', 'err'); $('svcSku').focus(); return; }
        if (/duplicate key|services_pkey|23505/i.test(m) || r.error.code === '23505') {
          msg('svcMsg', 'A service with this name is already on the Rate Card. Enter another name.', 'err'); $('svcName').focus(); return;
        }
        msg('svcMsg', m || 'Not saved.', 'err');
        return;
      }
      if (!(r.data || []).length) { msg('svcMsg', 'Not saved. The database refused the request.', 'err'); return; }
      log(editingSvc ? 'service.changed' : 'service.added', name, editingSvc
        ? changed(Object.assign({}, editingSvc, { spec: specWord(editingSvc.spec) }), Object.assign({}, row, { spec: specWord(row.spec) }),
            [['category', 'Category'], ['name', 'Name'], ['sku', 'SKU'], ['rate', 'Rate'], ['unit', 'Unit'],
            ['min_months', 'Minimum months'], ['detail', 'Inclusions'], ['spec', 'Quotation details']])
        : row.category);
      var was = editingSvc;
      shutSheet('svcBox'); editingSvc = null;
      /* An edit is repainted from the row as written; a new line reads the
         rate card again, nothing else (SVC2-7). */
      /* A line moved to another category is placed after its last line by
         `services_place`, so the card is read again (2026-11-25). */
      if (was && was.category === row.category) { Object.keys(row).forEach(function (k) { was[k] = row[k]; }); paintServicesPage(); return; }
      catalog = null;
      loadCatalog(function () { paintServicesPage(); });
    };
    var failed = function () { go.disabled = false; msg('svcMsg', 'Not saved. Please try again.', 'err'); };
    if (editingSvc) { db.from('services').update(row).eq('slug', editingSvc.slug).select('slug').then(after).catch(failed); return; }
    row.slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('svc-' + Date.now());
    /* No position: `services_place` puts a new line after the last of its
       own category (2026-11-25: one numbered after the whole card stood
       apart from its kind). */
    row.active = true;
    db.from('services').insert(row).select('slug').then(after).catch(failed);
  });

  // ---- Entry --------------------------------------------------------------
  fillSelect($('crmStage'), STAGES.map(function (s) { return [s[0], s[1]]; }), 'All stages');
  /* The lead's industry is a stored value, so its unset choice is empty and
     saves as null: the filter idiom's `all` here showed a blank select on a
     new lead and saved "all" as the industry when Not set was picked. */
  fillIndustry('');
  /* Not fillSelect's "all" option: that is the filter idiom, and here the empty
     choice is a value that gets stored, so it is an empty string and saves as
     null like every other unset field. */
  $('crmCommence').innerHTML = '<option value="">Not set</option>' +
    COMMENCE.map(function (r) {
      return '<option value="' + esc(r[0]) + '">' + esc(r[1]) + '</option>';
    }).join('');

  function movedWord(c, to) { return stageWord(to)[1] + (daysSince(c && c.stage_since) === 0 ? ' the same day' : ageWord(c) ? ' after ' + ageWord(c) : ''); }
  window.ADspaceCRM = {
    /* How a lead's first call is filed, as this pane words it: "Contacted the
       same day" or "Contacted after 3 days" (the Assistant files it alike). */
    contactedWord: function (c) { return movedWord(c, 'contacted'); },
    /* Any move the Assistant makes, worded as the stage select files it. */
    movedWord: movedWord,
    /* Settings' Industries changed the list: the next form reads it again. */
    industriesReload: function () { industries.rows = null; industries.asked = null; },
    sourceWord: sourceWord,
    /* The rate card's wording, from Settings' Templates (2026-10-29). */
    openWording: openWording,
    urlState: function () {
      var o = { client: keyOf(state.client) };
      /* Overview is the default, so it stays out of the address: a link to a
         client is the client, not the client on its first pane. */
      if (o.client && pane && pane !== 'overview') o.tab = pane;
      /* The checklist open keeps its place through a refresh (OVW-12). */
      var ck = window.ADspaceChecklists && state.client && window.ADspaceChecklists.kind(state.client.id);
      if (o.tab && ck && (TABS[pane] || TABS[GROUP_OF[pane]] || []).indexOf('checklists') > -1) o.list = ck;
      /* Clients' second view, the overdue invoices (2026-10-28). */
      if (!o.client && window.ADspaceInvoices && window.ADspaceInvoices.on()) o.view = 'overdue';
      /* The third, Payments (2026-11-19). */
      if (!o.client && window.ADspacePayments && window.ADspacePayments.on()) o.view = 'payments';
      return o;
    },
    byKey: clientByKey,
    keyOf: keyOf,
    /* The directory's own order and bands, for every other place a client
       is picked from, so a picker reads the way the Clients list does. */
    bands: GROUPS,
    bandOf: function (stage) { return stageWord(stage || 'lead')[3]; },
    enter: function () {
      var params = new URLSearchParams(location.search);
      var key = params.get('client');
      loadTeam();
      if (key && !(state.client && (state.client.slug === key || state.client.id === key))) {
        clientByKey(key, function (c) {
          /* A link to a client outside the colleague's reach (or gone) says
             so, rather than dropping to the list as if nothing was asked. */
          if (!c) {
            state.client = null; showList();
            $('crmListMsg').textContent = 'You do not have access to that client, or it no longer exists.';
            return;
          }
          openClient(c, true);
        });
        return;
      }
      if (state.client) { openClient(state.client, true); return; }
      if (params.get('view') === 'overdue' && window.ADspaceInvoices && window.ADspaceInvoices.may()) {
        $('crmWork').hidden = true;
        if (window.ADspaceInvoices.show(true)) return;
      }
      if (params.get('view') === 'payments' && window.ADspacePayments && window.ADspacePayments.may()) {
        $('crmWork').hidden = true;
        if (window.ADspacePayments.show(true)) return;
      }
      showList();
    },
    showList: function () { showList(); },
    // How long a stage may run before it reads Overdue (the Overview asks).
    staleH: staleH,
    isStale: isStale,
    // The rate card lives in this module because it is what a client's lines
    // are made of.
    enterServices: enterServices,
    svcState: svcState
  };

  function showList() {
    $('crmWork').hidden = true;
    if (window.ADspaceInvoices) window.ADspaceInvoices.hide();
    if (window.ADspacePayments) window.ADspacePayments.hide();
    $('crmListView').hidden = false;
    setUrl();
    loadClients(function () { loadDue(); restoreScroll(); });
  }

  /* Every open next action, across every client, soonest first. Overdue ones
     lead. Each line opens its client, and Done clears it from here without
     touching the log entry it came from. */
  /* Every open one is read and counted; the fifty soonest are drawn (the
     audit of 2026-10-26, finding 11: the count read 50 where more stood). */
  var DUE_SHOW = 50;
  function loadDue() {
    window.ADspaceAPI.readPages(function () {
      return db.from('client_touches').select('*').not('next_action', 'is', null)
        .is('done_at', null).is('archived_at', null)
        .order('next_at', { ascending: true, nullsFirst: false }).order('id');
    })
      .then(function (r) {
        var rows = (r.data || []).filter(function (t) { return t.next_action; });
        // Soonest first, undated last.
        rows.sort(function (a, b) {
          if (a.next_at && b.next_at) return a.next_at < b.next_at ? -1 : a.next_at > b.next_at ? 1 : 0;
          return a.next_at ? -1 : b.next_at ? 1 : 0;
        });
        state.due = rows;
        paintDue();
      }, function () { $('crmDue').hidden = true; });
  }

  /* Draws what loadDue read. The team list may answer after it, and then
     draws it again with each colleague's name; nothing is read again. */
  function paintDue() {
    var box = $('crmDueList'), rows = state.due || [];
    var byId = {};
    state.clients.forEach(function (c) { byId[c.id] = c; });
    $('crmDue').hidden = !rows.length;
    var over = rows.filter(function (t) { return t.next_at && t.next_at < today(); }).length;
    $('crmDueCount').textContent = rows.length + ' open' + (over ? ' · ' + over + ' overdue' : '');
    box.innerHTML = '';
    rows.slice(0, DUE_SHOW).forEach(function (t) {
      var c = byId[t.client_id];
      var due = t.next_at && t.next_at < today();
      var soon = !due && t.next_at && t.next_at <= ADspaceClock.addDays(today(), 6);
      var row = document.createElement('div');
      row.className = 'due-row' + (due ? ' is-due' : soon ? ' is-soon' : '');
      row.innerHTML =
        '<span class="due-when">' + esc(t.next_at ? niceDate(t.next_at) : 'No date') +
          (due ? '<em>overdue</em>' : soon ? '<em>this week</em>' : '') + '</span>' +
        '<button class="due-client" type="button">' + esc(c ? c.name : 'Client') + '</button>' +
        '<span class="due-what">' + esc(t.next_action) +
          (whoLogged(t) ? '<small>' + esc(whoLogged(t)) + '</small>' : '') + '</span>' +
        '<button class="btn btn-sm" data-a="done" type="button">Done</button>';
      row.querySelector('.due-client').addEventListener('click', function () { if (c) openClient(c); });
      row.querySelector('[data-a="done"]').addEventListener('click', function () {
        db.from('client_touches').update({ done_at: new Date().toISOString() }).eq('id', t.id).select('id')
          .then(function (r) {
            if (r.error || !(r.data || []).length) { loadDue(); return; }
            log('client.action_done', c || '', t.next_action);
            undoBar('Marked done: ' + t.next_action, function () {
              db.from('client_touches').update({ done_at: null }).eq('id', t.id).select('id').then(function (u) {
                if (u.error || !(u.data || []).length) msg('crmListMsg', 'Not restored. The database refused the request.', 'warn');
                loadDue();
              }).catch(loadDue);
            });
            loadDue();
          });
      });
      box.appendChild(row);
    });
  }

  /* The close mark in each sheet's head presses that sheet's own Cancel, so
     there is one way back per form and not two that can drift. */
  sheetClose('crmAddClose', 'crmCancel');
  sheetClose('crmContactClose', 'ctCancel');
  sheetClose('crmServiceClose', 'svCancel');
  sheetClose('crmTouchClose', 'tcCancel');
  sheetClose('crmReplyClose', 'rqCancel');
  sheetClose('svcClose', 'svcCancel');

  if (bridge.crmReady) bridge.crmReady();
})();

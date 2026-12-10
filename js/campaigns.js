/*
 * Creator Campaigns — Package II only.
 *
 * Sales agrees the package and raises the invoice. The KOC team takes it from
 * there: sources creators, offers more options than there are slots, shares one
 * link, and runs the engagement to completion.
 *
 * Package I never appears here. It is a fixed set with nothing to choose.
 */
(function () {
  /* The agency's profile: its home currency's code and sign (release 4, B2a). */
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  if (!db) return;

  var W = window.ADspaceWords;   // read by STATE_WORD below, so it is set first
  // The mark that says a link leaves the page.
  var EXT = window.ADspaceIcons.glyph('out');
  var LINK_ICON = window.ADspaceIcons.glyph('link');
  var bridge = window.ADspaceAdmin || {};
  var ICON    = bridge.ICON || {};
  var log     = bridge.log || function () {};
  var who     = bridge.actor || function () { return ''; };
  /* A logged address read as a person, through the console's one map. */
  var whoName = bridge.whoName || function (e) { return e || ''; };
  var putToS3 = bridge.putToS3;
  var cfg     = window.ADSPACE_CONFIG || {};
  var setUrl  = bridge.setUrl || function () {};
  /* A pane is a move somebody made, so it pushes a history entry and Back and
     Forward walk the campaign. */
  var pushUrl = bridge.pushUrl || setUrl;
  var restoreScroll = bridge.restoreScroll || function () {};

  function maySeeActivity() {
    return Boolean(bridge.may && bridge.may('activity', 'view'));
  }

  /* ---- A form's memory -----------------------------------------------------
     What was typed, whether the form was open, and what it was editing, kept
     until it is submitted or cancelled. A refresh in the middle of a campaign
     used to throw all of it away. `extra` is for the parts that are not plain
     fields: the profile link rows and the platform ticks. */
  /* A booking register takes its two-line row at 575px of its own width and under:
     a date and time (10 Sept 2026, 2:00pm) needs 135px beside the 120px name, the
     step and the acts (2026-11-13). */
  var REG_TIGHT = '575';
  var DRAFT = 'adspace.admin.draft.';
  function keepDraft(boxId, ids, extra) {
    var key = DRAFT + boxId;
    var meta = {};
    function save() {
      var box = $(boxId); if (!box) return;
      var v = {};
      ids.forEach(function (id) { var el = $(id); if (el) v[id] = el.value; });
      var d = { open: !box.hidden, v: v, meta: meta };
      if (extra && extra.get) d.extra = extra.get();
      try { sessionStorage.setItem(key, JSON.stringify(d)); } catch (e) {}
    }
    ids.forEach(function (id) {
      var el = $(id); if (!el) return;
      el.addEventListener('input', save);
      el.addEventListener('change', save);
    });
    return {
      save: save,
      note: function (m) { meta = m || {}; save(); },
      read: function () {
        try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (e) { return null; }
      },
      fill: function (d) {
        ids.forEach(function (id) { var el = $(id); if (el && d.v && d.v[id] != null) el.value = d.v[id]; });
        if (extra && extra.set && d.extra) extra.set(d.extra);
      },
      clear: function () { meta = {}; try { sessionStorage.removeItem(key); } catch (e) {} }
    };
  }

  var $ = function (id) { return document.getElementById(id); };
  /* Clients and colleagues in a picker lead with their code (js/form.js). */
  var F = window.ADspaceForm;
  function esc(s) { return window.ADspaceWords.esc(s); }
  function msg(id, text, kind) {
    var n = $(id); if (!n) return;
    n.textContent = text || ''; n.className = 'msg' + (kind ? ' ' + kind : '');
  }
  /* One maker of link keys, in js/api.js. */
  function token() { return window.ADspaceAPI.accessToken(); }
  /* Currency belongs to the client, not to the office. A Singapore client is
     quoted in S$ everywhere the number appears, including here. */
  var MON = window.ADspaceMoney;
  function mkt() {
    var c = state.campaign || {};
    return c.clients ? MON.curOf(c.clients) : MON.curOf(c);
  }
  function taxOn() {
    var c = state.campaign || {};
    var v = (c.clients && c.clients.sst_applies);
    return v === undefined || v === null ? true : v;
  }
  function money(n)  { return MON.money(n, mkt()); }
  function money2(n) { return MON.money2(n, mkt()); }
  /* A creator's client rate on the Creators List is in RM. A campaign for a
     client billed in S$ is typed and charged in S$, its rate turned from
     the list's RM at the rate set in Tax and terms, to the cent; with no
     rate set the field is left for the team to type (2026-10-22, CMP-1, as
     SL-1 does for service lines). */
  function campFx() {
    if (mkt() !== 'SG') return null;
    return Number(MON.setting('fx_sgd')) || 0;
  }
  function rateFromList(rm) {
    if (rm == null || rm === '') return null;
    var fx = campFx();
    if (fx === null) return Number(rm);
    return fx ? Math.round(Number(rm) / fx * 100) / 100 : null;
  }
  var FX_UNSET = window.ADspaceWords.line.fxUnset;
  /* SST at the rate in force on the client's last confirmation, the one the
     selection page reads (`get_campaign`'s `confirmed`), so a confirmed
     campaign's total never moves with a later rate (the third audit, item
     10); before a confirmation, today's. */
  function lastClientConfirm(rows) {
    return (rows || []).filter(function (k) { return k.kind === 'client' && k.created_at; })
      .map(function (k) { return k.created_at; }).sort().pop();
  }
  function confAt() { return lastClientConfirm(state.confirms); }
  function sstOf(subtotal) { return MON.taxOf(subtotal, mkt(), taxOn(), confAt()); }
  function taxWord() { return taxOn() ? MON.taxLabel(mkt(), confAt()) : 'Tax'; }

  /* ---- Platforms -------------------------------------------------------
     Each platform states the shape of a profile URL and where the identity
     sits inside it. That identity is what makes two links the same creator;
     a short link has none, so it can be stored but never matched. */
  var PLATFORMS = [
    /* rednote serves the same profile under two hostnames: xiaohongshu.com,
       and rednote.com, which is the one the app hands out now. The profile id
       in the path is identical, so both resolve to the same creator and a
       link copied from either is accepted. */
    { id: 'xhs',       re: /(?:xiaohongshu\.com|rednote\.com)\/user\/profile\/([0-9a-zA-Z]{8,40})/i },
    { id: 'xhs',       re: /xhslink\.(?:com|cn)\/\S+/i, anonymous: true },
    /* A rednote search for a creator's ID or name (2026-11-10), kept as a
       short link is: it finds them, and names nobody. */
    { id: 'xhs',       re: /(?:xiaohongshu\.com|rednote\.com)\/search_result\?(?:[^#]*&)?keyword=[A-Za-z0-9%._~+-]+/i, anonymous: true },
    { id: 'instagram', re: /instagram\.com\/([A-Za-z0-9._]{1,40})/i },
    { id: 'tiktok',    re: /tiktok\.com\/@([A-Za-z0-9._]{1,40})/i },
    { id: 'facebook',  re: /facebook\.com\/([A-Za-z0-9.]{2,60})/i }
  ];
  /* Each platform's word, the boxes and the filters: Settings' one list
     (PLATFORMS, 2026-12-08), through ADspaceAPI, read before a list is
     drawn. A booking, a post and a profile hold the key. */
  function platWord(p) { return API.platformWord(p); }
  function boxPlats(held) { return API.platformList('social', held).filter(function (p) { return p.key !== 'other'; }); }
  function plats() {
    return API.platforms().catch(function () { return []; }).then(fillPlatSelects);
  }
  function fillPlatSelects() {
    ['rosterPlatform', 'optionPlatform'].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      var was = sel.value || 'all', list = boxPlats();
      sel.innerHTML = '<option value="all">All platforms</option>' + list.map(function (p) {
        return '<option value="' + esc(p.key) + '">' + esc(p.name) + '</option>';
      }).join('');
      sel.value = list.some(function (p) { return p.key === was; }) ? was : 'all';
    });
  }
  function withPlats(fn) {
    return function () { var a = arguments, self = this; return plats().then(function () { return fn.apply(self, a); }); };
  }
  /* Every list naming a platform reads the list first. */
  loadRoster = withPlats(loadRoster);
  loadCampaigns = withPlats(loadCampaigns);
  loadOptions = withPlats(loadOptions);

  /* Where she posts for THIS campaign is proposed by us, one tick per
     platform. Her profile links only decide which boxes start ticked; a
     creator with two accounts may still be booked for one of them. */
  /* With `links`, each box carries the field the tick may make necessary,
     folded to nothing inside the box itself. A labelled field arriving after
     the Add button put what you type downstream of the button that sends it,
     and reflowed the row every time a tick moved. */
  function platformBoxes(ticked, links) {
    var keys = (ticked || []).map(API.platformKey);
    return '<span class="pboxes">' + boxPlats(keys).map(function (p) {
      var name = esc(p.name);
      return '<span class="pbox">' +
        '<label class="pbox-tick"><input type="checkbox" value="' + esc(p.key) + '"' +
        (keys.indexOf(p.key) > -1 ? ' checked' : '') + '><span>' + name + '</span></label>' +
        (links ? '<input class="input input-sm pbox-link" data-p="' + esc(p.key) + '" disabled' +
          ' aria-label="' + name + ' profile URL" placeholder="' + window.ADSPACE_CONFIG.examples.instagram + '">' : '') +
        '</span>';
    }).join('') + '</span>';
  }
  function readBoxes(container) {
    return Array.prototype.slice.call(container.querySelectorAll('.pbox input:checked'))
      .map(function (i) { return i.value; });
  }

  /* Returns what a URL is, or null when it is not a profile we recognise.
     handle null means "recognised the platform, could not read an identity",
     which is exactly the xhslink case. */
  function readProfile(url) {
    var v = String(url || '').trim();
    if (!v) return null;
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    for (var i = 0; i < PLATFORMS.length; i++) {
      var p = PLATFORMS[i];
      var m = v.match(p.re);
      if (m) return { platform: p.id, url: v, handle: p.anonymous ? null : (m[1] || null) };
    }
    return null;
  }

  var state = { tab: 'campaigns', campaign: null, creators: [], clients: [], options: [], team: [], editing: null };
  /* Loading, empty and failed are said one way across the console. */
  var UI = window.ADspaceState;

  // ---- Tabs ---------------------------------------------------------------
  function mayPart(part, level) { return Boolean(bridge.may && bridge.may(part, level || 'work')); }
  /* Every booking and every move of the campaign itself writes
     `campaigns` / `campaign_options` / `option_posts` under Creator
     Campaigns: Campaigns at Work (the tables' policies and
     `campaign_qc_pass`), so a control that writes them is drawn only then
     (2026-10-14, audit CAMP-1: at View the card drew Save, Release and
     editable fields the database refused). */
  function mayWork() { return mayPart('campaigns.campaigns', 'work'); }
  /* The client's price on a booking (`campaigns.rate`, ACCESS RELEASE C,
     2026-12-09): withheld from the table, read through
     `campaign_option_rates` and set through `campaign_option_rate_set`;
     below it a new booking takes the creator's list price in the database. */
  function mayRate(level) { return mayPart('campaigns.rate', level || 'view'); }
  var OPT_COLS = 'id, campaign_id, creator_id, position, is_replacement, state, drop_reason, goodwill, added_at, ' +
    'visit_date, visit_time, visit_location, visit_pic, visit_pic_phone, tracking_no, draft_url, revision_round, ' +
    'planned_publish, confirmed_at, confirmed_by, notes, draft_caption, submitted_at, changes_by, submission_due, ' +
    'creator_rating, qc_second_wanted, completed_at, released_round, earlier_job, posted_on, pay_by, changes_by_id, confirmed_by_id';
  /* A campaign is read by its columns: the invoice file's address is
     withheld from the table (`campaigns.invoice_url` not granted; SIGN-OUT
     2, 2026-12-10), `invoice_file` saying one is held, opened through
     sign-download at Campaigns finance. */
  var CAMP_READ = 'id, client_id, title, title_zh, invoice_no, slots, deadline, owner, push_format, deliverable, ' +
    'brief, brief_zh, state, access_token, passcode, created_by, created_at, updated_at, invoice_uploaded_at, ' +
    'purpose, purpose_zh, backups_open, state_log, selection_closed_at, moved_token, campaign_code, bukku_invoice_id, ' +
    'invoice_claimed_at, invoice_claimed_by, owner_id, created_by_id, engagement_id, invoice_file, ' +
    'clients(name, market, bill_sgd, sst_applies, logo_url)';
  /* Each booking's price by its id (one campaign's, or every campaign's);
     null where the reader may not see it, `failed` where the read failed. */
  function readRates(campaignId) {
    if (!mayRate('view')) return Promise.resolve({ rates: null });
    return db.rpc('campaign_option_rates', { p_campaign: campaignId || null }).then(function (r) {
      var d = (r && r.data) || {};
      return r.error || d.error ? { failed: true, rates: null } : { rates: d.rates || {} };
    }).catch(function () { return { failed: true, rates: null }; });
  }
  /* A booking's price in words, nothing where it is withheld. */
  function rateText(o) { return o && o.rate != null ? money(o.rate) : ''; }
  function rateSet(id, rate) {
    return db.rpc('campaign_option_rate_set', { p_option: id, p_rate: rate }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error) return r.error.message;
      return d.error ? (RATE_SAID[d.error] || W.line.notSaved) : null;
    });
  }
  var RATE_SAID = {
    denied: 'You do not have permission to change the client rate. Please ask an admin.',
    agreed: 'The client has agreed to this rate, so it cannot be changed.',
    'bad-rate': 'Enter a rate above zero.',
    'not-found': 'This booking no longer exists. Refresh the page.'
  };
  function showTab(name) {
    // The Creators List is a part of the section and may be shut to a group.
    if ((name === 'roster' || name === 'payments') && !mayPart('campaigns.creators', 'view')) name = 'campaigns';
    state.tab = name;
    $('campListView').hidden = !(name === 'campaigns' && !state.campaign);
    $('campWork').hidden     = !(name === 'campaigns' && state.campaign);
    $('rosterView').hidden   = name !== 'roster';
    $('payView').hidden      = name !== 'payments';
    campStrip();
    Array.prototype.forEach.call(document.querySelectorAll('#campSectionTabs .tab'), function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-tab') === name);
    });
    setUrl();
    if (name === 'roster') {
      if (crRec.id) paintCrRec(); else crView();
      loadRoster(function () { rosterDraft.restore(); if (!crRec.id) restoreScroll(); });
    }
    if (name === 'campaigns' && !state.campaign) { loadCampaigns(); campDraft.restore(); restoreScroll(); }
    if (name === 'payments') loadQueue();
  }
  /* A record stands alone, as a client's and a colleague's do: the section's
     Campaigns / Creators List strip gives way while a campaign is open
     (2026-11-03, the user: "check all others too"). */
  function campStrip() {
    var strip = $('campSectionTabs');
    if (strip) strip.hidden = (state.tab === 'campaigns' && !!state.campaign) || (state.tab === 'roster' && !!crRec.id);
  }
  Array.prototype.forEach.call(document.querySelectorAll('#campSectionTabs .tab'), function (b) {
    b.addEventListener('click', function () { crRec.id = null; showTab(b.getAttribute('data-tab')); });
  });

  // ---- Creators list ------------------------------------------------------
  function loadRoster(then) {
    if (!state.creators.length) UI.skeleton($('rosterList'), 4);
    /* Every creator, a thousand a page, in a stable order (review
       2026-11-24: the list stopped at the thousandth). */
    window.ADspaceAPI.readPages(function () { return db.from('creators').select('*, creator_profiles(*)').order('name').order('id'); }).then(function (r) {
      if (r.error) {
        state.creators = [];
        UI.failLine($('rosterList'), 'The Creators List', r.error.message, function () { loadRoster(then); });
        /* Add creators reads the same list, and a failed read is never drawn
           as a list with nobody on it. */
        if ($('addOptionBox') && !$('addOptionBox').hidden) {
          UI.failLine($('optionPick'), 'The Creators List', r.error.message, function () { loadRoster(then); });
        }
        return;
      }
      state.creators = r.data || [];
      /* Each creator's payment details standing (2026-11-08), one read. */
      var states = db.rpc('creator_pay_states').then(function (p) { state.payStates = (!p.error && p.data) || {}; if (!p.error && window.ADspaceAdmin.payStates) window.ADspaceAdmin.payStates(state.payStates); })
        .catch(function () { state.payStates = {}; });
      loadRecord(function () { states.then(function () { paintRoster(); if (crRec.id) paintCrRec(); if (then) then(); }); });
    });
  }

  /* What tells two creators apart is not what they are, it is what they have
     done. Five rows reading rednote · RM 360 differ in nothing but a name, and
     a monogram cannot rescue that: most of this roster is Chinese names, so a
     first character disc gave 是ab呀 and 是示例啊 the same grey circle. The
     record is the differentiator a campaign is planned on, so the row carries
     it: how many campaigns they have run for us, when they last shot, and
     whether they are on one right now. */
  /* Confirmed onwards is what counts as having worked with us: an offer
     nobody took up is not a campaign they have run. There is deliberately no
     "on a campaign" mark, because a creator is often on several at once, so
     the chip was true of nearly every row and told nobody anything. */
  /* Every step from Confirmed onward counts as a campaign the creator has
     run, whichever step it is at now. `submitted` arrived after this list
     was written and was left out of it, so a creator whose draft was waiting
     on release showed — in the Campaigns column and came back to `1` when
     the team released it: a booking that vanishes and reappears with its
     step is not a record. Only an offer never confirmed, a withdrawal and a
     replacement stay out. */
  var DONE_STATES = ['confirmed', 'pending_visit', 'pending_delivery', 'pending_draft',
                     'submitted', 'reviewing', 'changes', 'scheduled', 'posted', 'completed'];

  /* Which campaigns, not just how many. This read already asked for every
     booking of every creator and threw the campaign away, so the count was
     all the column could say — and on a roster where almost everybody has run
     one campaign it printed `1 · last Sept 2026` on row after row, a column
     saying the same thing on every line, which is the fault that already
     retired the monogram disc from this list. The campaign is a column the
     query can simply keep. No new table, no creator reference, no backfill:
     `campaign_options` has linked the two since the day it existed. */
  function loadRecord(then) {
    state.record = {};
    window.ADspaceAPI.readPages(function () {
      return db.from('campaign_options')
        .select('id, creator_id, state, visit_date, added_at, campaign_id, campaigns(title, state)').order('id');
    }).then(function (r) {
        /* A refused read leaves the record empty rather than drawing every
           creator as somebody who has never worked. */
        if (r.error) { state.recordFailed = true; then(); return; }
        state.recordFailed = false;
        (r.data || []).forEach(function (o) {
          if (DONE_STATES.indexOf(o.state) < 0) return;
          var rec = state.record[o.creator_id] ||
            (state.record[o.creator_id] = { n: 0, last: '', on: [] });
          rec.n++;
          var when = o.visit_date || (o.added_at || '').slice(0, 10);
          if (when > rec.last) rec.last = when;
          /* One entry a campaign: a creator booked twice on one campaign is
             on one campaign. Newest first, which is the order anybody asks
             the question in. */
          var camp = o.campaigns || {};
          var seen = rec.on.filter(function (x) { return x.id === o.campaign_id; })[0];
          if (seen) { if (when > seen.when) { seen.when = when; seen.st = o.state; } return; }
          rec.on.push({ id: o.campaign_id, title: campName(camp), when: when, st: o.state });
        });
        Object.keys(state.record).forEach(function (k) {
          state.record[k].on.sort(function (a, b) { return a.when < b.when ? 1 : -1; });
        });
        then();
      }).catch(function () { state.recordFailed = true; then(); });
  }

  /* How many, and when they last shot. The cell named the latest campaign
     for a week and the user sent it back on 2026-09-20: a campaign title is
     longer than the column, it is truncated by the time it fits, and it
     answers a question nobody asks of a list — the names are on the
     creator's own card, one press away, where every one of them is legible.
     What a roster is read for is whether somebody has worked for us and how
     recently, which is a number and a month. */
  function recordCell(c) {
    var rec = state.record && state.record[c.id];
    if (!rec || !rec.on.length) return '<span class="muted">—</span>';
    return '<span class="cr-record-n">' + rec.on.length + '</span>' +
      '<span class="cr-record-when">' + (rec.last ? ' · ' + esc(monthOf(rec.last)) : '') + '</span>';
  }
  function monthOf(d) {
    return ADspaceClock.month(String(d).slice(0, 7)) || d;
  }

  /* The creators list is a few hundred people, so it needs the two things a
     list that long always needs: a way to cut it down, and somewhere to be
     inside it. The cut is the platform, because that is the first thing a
     campaign fixes. The bands are the fee, because that is the second, because
     every creator is in exactly one, and because a flat four hundred rows with one
     heading at the top tells you nothing about where you are. */
  var BANDS = [
    ['Up to ' + AGENCY.currency_sign + ' 300',    function (r) { return r > 0 && r <= 300; }, 'rm300'],
    [AGENCY.currency_sign + ' 301 to 500',   function (r) { return r > 300 && r <= 500; }, 'rm500'],
    [AGENCY.currency_sign + ' 501 to 800',   function (r) { return r > 500 && r <= 800; }, 'rm800'],
    ['Above ' + AGENCY.currency_sign + ' 800',    function (r) { return r > 800; }, 'rm800plus'],
    ['On quote',        function (r) { return !r; }, 'quote']
  ];

  function paintRoster() {
    var box = $('rosterList');
    if (!box) return;
    var q = ($('rosterSearch').value || '').trim().toLowerCase();
    var plat = $('rosterPlatform') ? $('rosterPlatform').value : 'all';
    /* Where each creator's payment details stand (2026-11-10, the approved
       mockup): Not submitted, To review, Approved or Declined. */
    var payF = $('rosterPay') ? $('rosterPay').value : 'all';
    var shown = state.creators.filter(function (c) {
      if (plat !== 'all' && !(c.creator_profiles || []).some(function (p) { return p.platform === plat; })) return false;
      if (payF !== 'all' && ((state.payStates || {})[c.id] || 'none') !== payF) return false;
      if (!q) return true;
      var hay = c.name + ' ' + (c.creator_code || '') + ' ' +
        (c.creator_profiles || []).map(function (p) { return p.handle || p.url; }).join(' ');
      return hay.toLowerCase().indexOf(q) > -1;
    });
    var narrowed = q || plat !== 'all' || payF !== 'all';
    paintRosterTiles();
    $('rosterCount').textContent = !state.creators.length ? '' :
      (narrowed ? shown.length + ' of ' + state.creators.length
                : state.creators.length + (state.creators.length === 1 ? ' creator' : ' creators'));

    box.innerHTML = '';
    if (!state.creators.length) {
      UI.emptyLine(box, 'No creators.', 'Add creator', function () {
        $('showAddCreator').click();
      });
      return;
    }
    if (!shown.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        $('rosterSearch').value = '';
        if ($('rosterPlatform')) $('rosterPlatform').value = 'all';
        if ($('rosterPay')) $('rosterPay').value = 'all';
        paintRoster();
      });
      return;
    }
    /* A card per fee band under its own heading, the shape every directory
       in this console takes. A creator is a person with a fee, so the row is
       the one this console uses for every list of records: name heaviest,
       the money next, the rest mute. It used to borrow the Short Links row,
       which set the name in the slug's monospace face and pushed two icon
       buttons onto a line of their own. */
    var GRP = window.ADspaceGroup;
    var byName = function (a) {
      return a.slice().sort(function (x, y) { return String(x.name || '').localeCompare(String(y.name || '')); });
    };
    /* Stood down people are not booked, so they are not in the budget bands:
       they are one card at the foot, shut by default, where they can still be
       edited and put back without sitting between two creators who are
       available. */
    var live = shown.filter(function (c) { return c.active !== false; });
    var down = shown.filter(function (c) { return c.active === false; });
    var groups = BANDS.map(function (band) {
      return [band[2], band[0], byName(live.filter(function (c) { return band[1](Number(c.client_rate || 0)); })), false];
    });
    groups.push(['inactive', 'Inactive', byName(down), true]);
    groups.forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(GRP.section({
        route: 'creators', key: g[0], name: g[1], count: g[2].length,
        shut: !narrowed && GRP.shut('creators', g[0], g[3], g[2].length === shown.length),
        table: function () {
          var table = GRP.table('svc-row cr-row',
            ['Creator', 'Platforms', 'Campaigns', { text: 'Client rate', cls: 'svc-rate' }, '']);
          GRP.more(table, g[2], 30, 'creators', rosterRow);
          return table;
        }
      }));
    });
  }

  /* The monogram is gone. It was put here to make a row findable by eye, the
     way every contacts list does it, and on this roster it cannot: a first
     character disc is the same index that was already rejected for the bands,
     and it fails for the same reason. Five identical grey circles over five
     identical platform chips is decoration standing where information should
     be. The name starts the row now, and what follows it is what differs. */

  /* A creator is a record of their own (2026-11-10, the user: "only an open
     button then inside contains all their information (like clients /
     suppliers)"): the row is one button, its platforms words, its payment
     details' standing at the right; on a phone two lines, the name with that
     standing, then Creator ID · platforms · campaigns with the rate. */
  var CR_CHEV = window.ADspaceIcons.glyph('chevron');
  function platsOf(c) {
    var out = [];
    (c.creator_profiles || []).forEach(function (p) {
      var w = platWord(p.platform);
      if (w && out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }
  /* Where a creator's payment details stand, after the name (2026-11-12,
     the user: the column read Approved for good): approved is a green dot
     alone, named on hover and to a screen reader; To review and Declined
     keep their word; none submitted shows nothing. */
  function payChip(c) {
    var st = (state.payStates || {})[c.id], w = PAY_STATE[st];
    if (!w) return '';
    if (st === 'approved') return '<span class="cr-paydot" role="img" aria-label="Payment details approved" title="Payment details approved"></span>';
    return '<span class="chip-state cr-paystate ' + w[1] + '">' + esc(w[0]) + '</span>';
  }
  function rosterRow(c) {
    var row = document.createElement('button');
    var off = c.active === false;
    row.type = 'button';
    row.className = 'svc-row cr-row' + (off ? ' is-off' : '');
    row.setAttribute('data-id', c.id);
    var plats = platsOf(c), rec = state.record && state.record[c.id];
    var n = rec ? rec.on.length : 0;
    var line = [c.creator_code ? '<span class="nb cr-line-code">' + esc(c.creator_code) + '</span>' : '']
      .concat(plats.length ? ['<span class="nb">' + esc(plats.join(', ')) + '</span>'] : [])
      .concat(n ? ['<span class="nb">' + n + (n === 1 ? ' campaign' : ' campaigns') + '</span>'] : [])
      .filter(Boolean).join(' · ');
    row.innerHTML =
      '<span class="svc-name cr-who"><b>' + esc(c.name) +
        (off ? ' <span class="tone is-off">Inactive</span>' : '') + payChip(c) + '</b>' +
        (c.creator_code ? '<small class="svc-sku">' + esc(c.creator_code) + '</small>' : '') + '</span>' +
      '<span class="cr-plats">' + (plats.length ? esc(plats.join(', ')) : '<span class="muted">—</span>') + '</span>' +
      '<span class="cr-record">' + recordCell(c) + '</span>' +
      '<span class="svc-rate">' + (c.client_rate ? esc(money(c.client_rate)) : '<span class="muted">On quote</span>') + '</span>' +
      '<span class="cr-line">' + line + '</span>' +
      '<span class="cr-go">' + CR_CHEV + '</span>';
    row.addEventListener('click', function () { openCrRec(c.id, 'overview', row); });
    return row;
  }

  /* Four figures over the Creators List (2026-11-22, the Bukku structure,
     decision 5; as Clients has them): the creators active, the payment
     details waiting to be reviewed, and at Creator payments the bookings
     ready to bill and the bills awaiting payment, from the Payments queue's
     one read. */
  function paintRosterTiles() {
    var box = $('rosterTiles');
    if (!box) return;
    if (!state.creators.length || crRec.id) { box.hidden = true; return; }
    var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };
    var tile = function (label, fig, sub, foot, isMoney) {
      return '<article class="chartcard ovw-kpi crm-tile"><span class="ovw-kpi-label">' + esc(label) + '</span>' +
        '<b class="ovw-kpi-fig' + (isMoney ? ' is-money' : '') + '">' + esc(String(fig)) + '</b>' +
        '<span class="ovw-kpi-sub">' + esc(sub) + '</span>' +
        (foot ? '<span class="crm-tile-foot' + (foot[1] ? ' is-late' : '') + '">' + esc(foot[0]) + '</span>' : '') + '</article>';
    };
    var live = state.creators.filter(function (c) { return c.active !== false; }).length, down = state.creators.length - live;
    var tiles = [tile('Active creators', live, down ? down + ' inactive' : 'None inactive')];
    var ps = state.payStates || {}, rv = Object.keys(ps).filter(function (k) { return ps[k] === 'pending'; }).length;
    var d = cpq.data, today = ADspaceClock.today();
    if (mayPart('campaigns.creators', 'view')) {
      var oldest = d ? (d.review || []).reduce(function (m, r) { var x = r.created_at ? ADspaceClock.day(r.created_at) : ''; return x && (!m || x < m) ? x : m; }, '') : '';
      var ago = oldest ? ADspaceClock.between(oldest, today) : null;
      tiles.push(tile('Details to review', rv, !rv ? 'None waiting' : ago == null ? plural(rv, 'creator', 'creators')
        : 'Submitted ' + (ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : ago + ' days ago')));
    }
    if (d && d.pay) {
      var g = cpqGroups(d);
      var sum = function (list, fig) {
        var t = {};
        list.forEach(function (j) { var v = fig(j); if (v) t[v.cur] = (t[v.cur] || 0) + Number(v.amt || 0); });
        var k = Object.keys(t).sort(function (a, b) { return (a !== AGENCY.currency) - (b !== AGENCY.currency) || a.localeCompare(b); })[0] || AGENCY.currency;
        return { cur: k, amt: t[k] || 0 };
      };
      var fees = sum(g.ready, function (j) { return j.fee && { cur: j.fee.currency || AGENCY.currency, amt: j.fee.amount }; });
      var unset = g.ready.filter(function (j) { return !(j.fee && Number(j.fee.amount) > 0); }).length;
      tiles.push(tile('Ready to bill', g.ready.length, g.ready.length ? billMoney(fees.amt, fees.cur) + ' in fees' : 'None ready',
        unset ? [plural(unset, 'fee not set', 'fees not set'), false] : null));
      var owed = sum(g.waiting, function (j) { return j.bill && { cur: j.bill.currency || AGENCY.currency, amt: j.bill.amount }; });
      var late = g.waiting.filter(function (j) { return j._late; }).length;
      tiles.push(tile('Awaiting payment', billMoney(owed.amt, owed.cur), g.waiting.length ? plural(g.waiting.length, 'bill', 'bills') : 'No bills',
        late ? [plural(late, 'bill late', 'bills late'), true] : null, true));
    }
    box.className = 'ovw-kpis crm-tiles';
    box.style.setProperty('--n', tiles.length);
    box.innerHTML = tiles.join('');
    box.hidden = false;
  }

  /* ---- A creator's page ----------------------------------------------------
     Back, the record head (the name over Creator ID and platforms, the
     state, one ⋯ of Reset link, Set inactive or Set active, and Delete), then
     Overview (details changed where they are read, the profiles with Edit
     links and Link history, the creator's page link), Payment (the payment
     details with Approve and Decline, Bukku, the payments), Bookings and
     Activity, and a rail of what waits. `creator=` and `pane=` in the
     address. */
  var CR_PANES = [['overview', 'Overview'], ['payment', 'Payment'], ['bookings', 'Bookings'], ['activity', 'Activity']];
  var crRec = { id: null, pane: 'overview', opener: null };
  var CR_PEN = window.ADspaceIcons.glyph('pen');
  var CR_BACK = window.ADspaceIcons.glyph('back');
  var CR_DOTS = window.ADspaceIcons.glyph('more');
  function crPaneOk(k) {
    if (k === 'payment') return mayPart('campaigns.creators', 'view');
    if (k === 'activity') return Boolean(bridge.may && bridge.may('activity.campaigns', 'view'));
    return true;
  }
  function crOf(id) { return state.creators.filter(function (c) { return c.id === id; })[0] || null; }
  function crView() {
    var open = state.tab === 'roster' && Boolean(crRec.id);
    if ($('crRec')) $('crRec').hidden = !open;
    if ($('rosterBar')) $('rosterBar').hidden = open;
    if ($('rosterList')) $('rosterList').hidden = open;
    paintRosterTiles();
    campStrip();
  }
  function openCrRec(id, pane, opener) {
    if (crRec.id !== id) delete crTotals[id];
    crRec.id = id;
    crRec.pane = pane && crPaneOk(pane) ? pane : 'overview';
    crRec.opener = opener || null;
    crRec.hist = false; crRec.histSaid = '';
    payJobs = null;
    pushUrl();
    paintCrRec();
    window.ADspaceChrome.scrollTo(0);
  }
  function closeCrRec() {
    var id = crRec.id;
    crRec.id = null;
    pushUrl();
    crView();
    var back = id && document.querySelector('#rosterList .cr-row[data-id="' + id + '"]');
    if (back) back.focus({ preventScroll: false });
  }
  function crMsg(text, tone) { msg('crRecMsg', text || '', tone || ''); }
  function paintCrRec() {
    var box = $('crRec');
    if (!box) return;
    crView();
    if (!crRec.id) { box.innerHTML = ''; return; }
    var c = crOf(crRec.id);
    if (!c) {
      if (!state.creators.length) { UI.skeleton(box, 3); return; }
      crRec.id = null; setUrl(); crView();
      msg('rosterMsgLine', 'This creator no longer exists.', 'warn');
      return;
    }
    if (!crPaneOk(crRec.pane)) crRec.pane = 'overview';
    var work = mayPart('campaigns.creators', 'work'), manage = mayPart('campaigns.creators', 'manage');
    var off = c.active === false;
    var items = (work && c.access_code ? menuItem('reset', 'Reset link') : '') +
      (work ? menuItem('state', off ? 'Set active' : 'Set inactive') : '') +
      (manage ? menuItem('del', 'Delete', 'is-danger', 'campaigns.creators:manage') : '');
    var meta = [c.creator_code || ''].concat(platsOf(c).length ? [platsOf(c).join(', ')] : []).filter(Boolean)
      .map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ');
    var panes = CR_PANES.filter(function (x) { return crPaneOk(x[0]); });
    box.innerHTML =
      '<button class="backlink" type="button" data-r="back">' + CR_BACK + 'Back</button>' +
      '<section class="panel rec-head crr-head"><div class="rec-id is-nomark">' +
        '<div class="rec-who"><div class="rec-name"><h2>' + esc(c.name) + '</h2></div>' +
          '<p class="rec-id-meta">' + meta + '</p></div>' +
        '<div class="rec-ctl"><span class="chip-state ' + (off ? 'is-off' : 'is-ok') + '">' + (off ? 'Inactive' : 'Active') + '</span>' +
          (items ? '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + CR_DOTS + '</button>' +
            '<div class="kmenu" data-menu hidden>' + items + '</div></span>' : '') + '</div>' +
      '</div></section>' +
      '<div class="rec crr-body">' +
        '<nav class="rectabs crr-tabs" role="tablist" aria-label="Creator" data-swipe="crrTabs" id="crrTabs">' + panes.map(function (x) {
          var on = x[0] === crRec.pane;
          var n = x[0] === 'payment' && (state.payStates || {})[c.id] === 'pending' ? '<span class="tab-n">1</span>' : '';
          return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-pane="' + x[0] + '">' + esc(x[1]) + n + '</button>';
        }).join('') + '</nav>' +
        '<div class="rec-panes"><div class="msg" id="crRecMsg" role="status"></div>' +
          '<div class="rec-pane crr-pane" id="crRecPane" data-narrow="640" data-swipe="crrTabs"></div></div>' +
        '<aside class="rec-rail" id="crRecRail" aria-label="Creator facts"></aside>' +
      '</div>';
    box.querySelector('[data-r="back"]').addEventListener('click', closeCrRec);
    var head = box.querySelector('.rec-ctl');
    rowMenu(head);
    var it = function (a) { return head.querySelector('[data-a="' + a + '"]'); };
    if (it('reset')) it('reset').addEventListener('click', function () { shutMenus(); resetCode(c, head.querySelector('[data-a="menu"]')); });
    if (it('state')) it('state').addEventListener('click', function () { shutMenus(); setCreatorActive(c, off); });
    if (it('del')) it('del').addEventListener('click', function () { shutMenus(); removeCreator(c); });
    Array.prototype.forEach.call(box.querySelectorAll('.crr-tabs .tab'), function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-pane') === crRec.pane) return;
        crRec.pane = b.getAttribute('data-pane');
        pushUrl();
        paintCrRec();
      });
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(box.querySelector('.crr-tabs'));
    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
    paintCrPane(c);
    paintCrRail(c);
  }
  function paintCrPane(c) {
    var host = $('crRecPane');
    if (crRec.pane === 'payment') {
      host.innerHTML = '<div class="panel crr-card"><div id="cpayBody"></div></div>';
      payFor = c; payRows = null;
      UI.skeleton($('cpayBody'), 4);
      readPayDetails();
      return;
    }
    if (crRec.pane === 'bookings') return paneCrBookings(c, host);
    if (crRec.pane === 'activity') return paneCrActivity(c, host);
    paneCrOverview(c, host);
  }
  function crGroup(title, inner, act) {
    return '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">' + esc(title) + '</h4>' + (act || '') + '</div>' + inner + '</section>';
  }
  var CR_LOG = [['name', 'Name'], ['client_rate', 'Client rate', function (v) { return v == null ? '' : money(v); }],
    ['whatsapp', 'WhatsApp'], ['notes', 'Notes']];
  function paneCrOverview(c, host) {
    var work = mayPart('campaigns.creators', 'work');
    var word = function (k, label, shown) {
      return '<div><dt>' + esc(label) + '</dt><dd class="mfield' + (shown ? '' : ' is-empty') + '"><span class="mval" data-k="' + k + '">' +
        esc(shown || 'Not set') + '</span>' +
        (work ? '<button class="tl-pen" type="button" data-pen="' + k + '" aria-label="Edit ' + esc(label.toLowerCase()) + '">' + CR_PEN + '</button>' : '') + '</dd></div>';
    };
    var fact = function (label, v) { return v ? '<div><dt>' + esc(label) + '</dt><dd>' + esc(v) + '</dd></div>' : ''; };
    var profs = (c.creator_profiles || []).map(function (p) {
      var h = String(p.handle || '');
      return '<a class="plink" href="' + esc(absUrl(p.url)) + '" target="_blank" rel="noopener">' +
        esc(platWord(p.platform)) + (h && h.length <= 24 ? ' ' + esc(h) : '') + EXT + '</a>';
    }).join('');
    var link = c.access_code ? creatorLink(c.access_code) : '';
    host.innerHTML = '<div class="panel crr-card"><div class="readgroups">' +
      crGroup('Details', '<dl class="ovfacts">' +
        fact('Creator ID', c.creator_code) +
        (c.active === false ? fact('Inactive reason', c.inactive_reason) : '') +
        word('name', 'Name', c.name) +
        word('client_rate', 'Client rate', c.client_rate != null && c.client_rate !== '' ? money(c.client_rate) : '') +
        word('whatsapp', 'WhatsApp', window.ADspaceAPI.phoneWord(c.whatsapp)) +
        word('notes', 'Notes', c.notes) + '</dl>') +
      crGroup('Profiles', '<div class="crr-profs">' + (profs || '<p class="emptyline">No profile links.</p>') + '</div>' +
          '<details class="crr-hist" id="crrHist"><summary class="btn btn-quiet btn-sm">Link history</summary>' +
          '<div id="linkHistList"></div><div class="msg" id="linkHistMsg" role="status"></div></details>',
        work ? '<button class="btn btn-sm" type="button" data-a="links">' + CR_PEN + 'Edit links</button>' : '') +
      (link ? crGroup('Creator page', '<dl class="ovfacts">' +
          '<div><dt>Link</dt><dd class="crr-link">' + esc(link.replace(/^https?:\/\//, '')) + '</dd></div>' +
          fact('Access code', prettyCode(c.access_code)) + '</dl>' +
          '<div class="crr-linkacts"><button class="btn btn-sm" type="button" data-a="copy">Copy link</button>' +
          '<button class="btn btn-sm" type="button" data-a="preview">Preview</button></div>') : '') +
      '</div></div>';
    var hist = $('crrHist');
    /* The fold stays open through a repaint (a restore reads the list
       again), its answer said once it is drawn. */
    hist.addEventListener('toggle', function () {
      crRec.hist = hist.open;
      if (!hist.open) return;
      histFor = c; msg('linkHistMsg', crRec.histSaid || '', crRec.histSaid ? 'ok' : ''); crRec.histSaid = '';
      paintLinkHistory();
    });
    if (crRec.hist) hist.open = true;
    var b = function (a) { return host.querySelector('[data-a="' + a + '"]'); };
    if (b('links')) b('links').addEventListener('click', function () { creatorOpener = this; openCreator(c, false, true); });
    if (b('copy')) b('copy').addEventListener('click', function () { window.ADspaceCopy.to(this, link); });
    if (b('preview')) b('preview').addEventListener('click', function () { window.open(link, '_blank', 'noopener'); });
    Array.prototype.forEach.call(host.querySelectorAll('[data-pen]'), function (pen) {
      var k = pen.getAttribute('data-pen'), val = host.querySelector('.mval[data-k="' + k + '"]');
      pen.addEventListener('click', function () {
        var raw = c[k] == null ? '' : String(c[k]);
        var label = pen.getAttribute('aria-label').replace(/^Edit /, '');
        /* Notes keep their lines: a box of lines in a question, never the
           one-line field, which turned a break into a space (audit
           2026-11-11). */
        if (k === 'notes') {
          window.ADspaceConfirm.ask({ title: 'Notes', go: 'Save',
            field: { label: 'Notes', rows: 4, value: raw, required: false } }, function (v) {
            var f = { notes: String(v == null ? '' : v).trim() || null };
            if ((c.notes || null) === f.notes) return;
            patchCreator(c, f, function (ok) { if (!ok) paneCrOverview(c, host); });
          });
          return;
        }
        var shown = val.innerHTML;
        val.textContent = raw;
        window.ADspaceAsk.rename(val, pen, {
          value: raw, type: k === 'client_rate' ? 'number' : 'text',
          label: label, saveLabel: 'Save ' + label,
          /* Left as it was (Escape, or Enter on the same value), the value
             reads as drawn again, never the raw figure. */
          onClose: function () { if (val.isConnected && val.textContent === raw) val.innerHTML = shown; },
          allowEmpty: k !== 'name',
          check: function (v) {
            v = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
            if (k === 'name' && !v) return 'Enter a name.';
            if (k === 'name' && nameHolder(v, c)) return nameHolder(v, c).name + ' is already in the Creators List.';
            if (k === 'client_rate' && v !== '' && !(Number(v) >= 0)) return 'Enter a rate of 0 or more.';
            if (k === 'whatsapp' && v && (v.replace(/\D/g, '').length < 8 || v.replace(/\D/g, '').length > 15)) return 'Enter a number of 8 to 15 digits.';
            return '';
          },
          save: function (v) {
            v = k === 'notes' ? String(v == null ? '' : v).trim() : String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
            var f = {};
            f[k] = k === 'client_rate' ? (v === '' ? null : Number(v)) : (v || null);
            var was = k === 'client_rate' ? (c.client_rate == null ? null : Number(c.client_rate)) : (c[k] || null);
            if (was === f[k]) { paneCrOverview(c, host); return; }
            patchCreator(c, f, function (ok) { if (!ok) paneCrOverview(c, host); });
          }
        });
      });
    });
  }
  /* Every creator's payment details standing, read again after a change. */
  function reloadPayStates() {
    db.rpc('creator_pay_states').then(function (p) {
      if (p.error) return;
      state.payStates = p.data || {};
      if (window.ADspaceAdmin.payStates) window.ADspaceAdmin.payStates(state.payStates);
      paintRoster();
      var c = crRec.id && crOf(crRec.id);
      if (c) paintCrRail(c);
    });
  }
  /* One value of a creator saved alone, filed from and to, put back on a
     refusal. */
  function patchCreator(c, fields, back) {
    db.from('creators').update(fields).eq('id', c.id).select('id').then(function (r) {
      if (r.error || !(r.data || []).length) {
        crMsg(r.error ? (/duplicate|unique/i.test(r.error.message) ? 'That name is already in the Creators List.' : r.error.message)
          : 'Not saved. The database refused the request.', 'err');
        back(false); return;
      }
      var moved = window.ADspaceRecords && window.ADspaceRecords.changes ? window.ADspaceRecords.changes(c, fields, CR_LOG) : '';
      log('creator.updated', { name: fields.name || c.name, creator: c.id }, moved || '');
      Object.assign(c, fields);
      back(true);
      paintRoster();
      paintCrRec();
      crMsg('Saved.', 'ok');
    }).catch(function () { crMsg('Not saved. Please try again.', 'err'); back(false); });
  }
  /* Set inactive asks why (Blacklisted, 2026-11-10), kept beside it and
     read on Overview; Set active clears it. The way back asks nothing. */
  function setCreatorActive(c, on, reason) {
    if (!on && reason === undefined) {
      window.ADspaceConfirm.ask({ title: 'Set inactive?', body: c.name + ' will no longer be offered for campaigns.',
        go: 'Set inactive', field: { name: 'reason', label: 'Reason', value: '', maxlength: 200, required: false, placeholder: 'Optional' }
      }, function (v) { setCreatorActive(c, false, String((v && typeof v === 'object' ? v.reason : v) || '').trim()); });
      return;
    }
    var was = c.inactive_reason || '';
    var why = on ? null : (reason || null);
    db.from('creators').update({ active: on, inactive_reason: why }).eq('id', c.id).select('id').then(function (r) {
      if (r.error || !(r.data || []).length) {
        crMsg(r.error ? r.error.message : 'Not saved. The database refused the request.', 'err');
        return;
      }
      log(on ? 'creator.on' : 'creator.off', { name: c.name, creator: c.id }, why ? 'Reason: ' + why : '');
      c.active = on;
      c.inactive_reason = why;
      loadRoster(function () {
        var A = window.ADspaceAdmin;
        if (A && A.undoHere && crRec.id === c.id) A.undoHere(c.name + (on ? ' is active.' : ' is inactive.'), function () { setCreatorActive(c, !on, on ? was : null); }, $('crRecMsg'));
      });
    });
  }
  function paneCrBookings(c, host) {
    var rec = state.record && state.record[c.id];
    if (state.recordFailed) { UI.failLine(host, 'The bookings', '', function () { loadRecord(function () { paneCrBookings(c, host); }); }); return; }
    if (!rec || !rec.on.length) { host.innerHTML = '<div class="panel crr-card"><p class="emptyline">No bookings.</p></div>'; return; }
    host.innerHTML = '<div class="panel crr-card crr-bk">' + rec.on.map(function (x) {
      /* OPTION_WORD holds a step's word and its tone (2026-11-10: the pair
         was drawn as text, Completed,is-ok). */
      var sw = OPTION_WORD[x.st] || [x.st || '', W.tone ? W.tone(x.st) : ''];
      return '<button class="crr-bkrow" type="button" data-camp="' + esc(x.id) + '">' +
        '<span class="crr-bk-name"><b>' + esc(x.title) + '</b><small>' + (x.when ? esc(monthOf(x.when)) : '') + '</small></span>' +
        '<span class="crr-bk-st">' + (sw[0] ? '<span class="chip-state ' + esc(sw[1] || '') + '">' + esc(sw[0]) + '</span>' : '') + '</span>' +
        '<span class="cr-go">' + CR_CHEV + '</span></button>';
    }).join('') + '</div>';
    Array.prototype.forEach.call(host.querySelectorAll('[data-camp]'), function (b) {
      b.addEventListener('click', function () {
        crRec.id = null; crView();
        openCampaignById(b.getAttribute('data-camp'));
      });
    });
  }
  function paneCrActivity(c, host) {
    UI.skeleton(host, 3);
    /* The last days first, Show more reading older pages
       (`ADspaceRecords.pager`, 2026-11-28). */
    var R = window.ADspaceRecords, A = window.ADspaceAdmin, rows = [];
    var pg = R.pager(function () { return db.from('activity_log').select('*').eq('creator_id', c.id); }, 50);
    var fail = function (m, retry) { UI.failLine(host, 'The Activity record', m, retry); };
    function draw() {
      if ($('crRecPane') !== host) return;
      if (!rows.length && !pg.more) { host.innerHTML = '<div class="panel crr-card"><p class="emptyline">No entries.</p></div>'; return; }
      host.innerHTML = '<div class="softpanel recpanel"></div>';
      R.paint(host.firstChild, rows.map(function (x) {
        var e = A && A.record ? A.record(x) : { at: x.created_at, who: x.actor || 'System', what: x.action, detail: x.detail || '' };
        if (e.key == null) e.key = 'creator';
        return e;
      }), { empty: R.none(pg.days) });
      if (pg.more) R.earlier(host.firstChild, more);
    }
    function took(r, retry) {
      if ($('crRecPane') !== host) return;
      if (r.error) { fail(r.error.message, retry); return; }
      rows = rows.concat(r.data || []);
      draw();
    }
    function more() { pg.next().then(function (r) { took(r, more); }).catch(function (e) { fail(e && e.message, more); }); }
    var again = function () { paneCrActivity(c, host); };
    pg.first().then(function (r) { took(r, again); }).catch(function (e) { fail(e && e.message, again); });
  }
  /* Totals (the user, 2026-11-12): what clients were billed for this
     creator (each booking's client rate from Confirmed on) and what was paid
     to them (bills Bukku reads paid), two different figures, each a line a
     currency, never added across. Read once a visit to the creator's page
     (`creator_totals`); paid only at Creator payments View. A refused read
     leaves the block out. */
  var crTotals = {};
  function totalsBlock(c) {
    var t = crTotals[c.id];
    if (t === undefined) {
      crTotals[c.id] = null;
      db.rpc('creator_totals', { p_creator: c.id }).then(function (r) {
        crTotals[c.id] = (r.error || !r.data || r.data.error) ? false : r.data;
        if (crRec.id === c.id && crTotals[c.id]) paintCrRail(c);
      }).catch(function () { crTotals[c.id] = false; });
      return '';
    }
    if (!t) return '';
    function lines(list, label) {
      if (!list) return '';
      var dd = list.length ? list.map(function (x) {
        return '<span class="crtot-amt">' + esc(MON.byCode(Number(x.amount) || 0, x.currency)) + '</span>';
      }).join('') : '<span class="muted">' + esc(MON.money2(0)) + '</span>';
      return '<div><dt>' + label + '</dt><dd class="crtot">' + dd + '</dd></div>';
    }
    /* Creator fees (2026-11-13): agreed, outstanding and margin, at
       Creator payments View alone (the function leaves them out else). */
    /* Paid counts the bookings Agreed counts, so Agreed is Paid and
       Outstanding together; a paid bill no booking holds is Earlier
       payments, drawn only where there is one (2026-11-19). */
    var body = lines(t.billed, 'Billed to clients') + lines(t.agreed, 'Agreed creator fees') + lines(t.paid, 'Paid to creator') +
      lines(t.owed, 'Outstanding') + (t.earlier && t.earlier.length ? lines(t.earlier, 'Earlier payments') : '') + lines(t.margin, 'Margin');
    return body ? '<section class="railblock" id="crTotals"><h3 class="railtitle">Totals</h3><dl class="raildates">' + body + '</dl></section>' : '';
  }
  /* What waits on the team, and the record: a block with nothing leaves. */
  function paintCrRail(c) {
    var rail = $('crRecRail');
    if (!rail) return;
    var rec = state.record && state.record[c.id];
    var html = '';
    if ((state.payStates || {})[c.id] === 'pending' && crPaneOk('payment') && crRec.pane !== 'payment') {
      html += '<section class="railblock"><h3 class="railtitle">Next action</h3>' +
        '<button class="railnext" type="button" data-a="pay"><span class="railnext-text">Review payment details</span>' + OVCHEV + '</button></section>';
    }
    if (rec && rec.on.length) {
      html += '<section class="railblock"><h3 class="railtitle">Campaigns</h3><dl class="raildates">' +
        '<div><dt>Campaigns</dt><dd>' + rec.on.length + '</dd></div>' +
        (rec.last ? '<div><dt>Last shoot</dt><dd>' + esc(monthOf(rec.last)) + '</dd></div>' : '') + '</dl></section>';
    }
    html += totalsBlock(c);
    rail.innerHTML = html;
    rail.hidden = !html;
    var go = rail.querySelector('[data-a="pay"]');
    if (go) go.addEventListener('click', function () { crRec.pane = 'payment'; pushUrl(); paintCrRec(); });
  }

  /* ---- Link history ------------------------------------------------------
     A creator changes their own links from the creator portal with no
     approval round (decided with the user on 2026-09-24), so the safeguard is
     that every change is kept with the set it replaced and can be put back
     here. Read from `creator_profile_changes`; Restore is
     `creator_restore_profiles`, which files the restore as a change too. */
  var histFor = null;
  function histDiff(before, after) {
    var urls = function (l) { return (l || []).map(function (p) { return p.url; }); };
    var b = urls(before), a = urls(after), out = [];
    (after || []).forEach(function (p) { if (b.indexOf(p.url) < 0) out.push({ tone: '', word: 'Added', p: p }); });
    (before || []).forEach(function (p) { if (a.indexOf(p.url) < 0) out.push({ tone: 'is-danger', word: 'Removed', p: p }); });
    return out;
  }
  function paintLinkHistory() {
    var c = histFor, box = $('linkHistList');
    UI.skeleton(box, 3);
    db.from('creator_profile_changes').select('*').eq('creator_id', c.id)
      .order('created_at', { ascending: false }).limit(30).then(function (r) {
        if (r.error) { UI.failLine(box, 'Link history', r.error.message, paintLinkHistory); return; }
        var rows = r.data || [];
        if (!rows.length) { UI.emptyLine(box, 'No changes.'); return; }
        box.innerHTML = rows.map(function (h, i) {
          var d = histDiff(h.before, h.after);
          return '<div class="lhist-row">' +
            '<div class="lhist-head"><span class="lhist-when">' + esc(niceStamp(h.created_at)) + '</span>' +
              '<span class="lhist-who">' + esc(bridge.whoIs(h.actor_id, h.actor)) + (h.source === 'creator' ? ' <span class="tone">Creator</span>' : '') + '</span>' +
              '<button class="btn btn-sm" type="button" data-restore="' + esc(h.id) + '">Restore</button></div>' +
            '<ul class="lhist-diff">' + d.map(function (x) {
              return '<li><span class="tone ' + x.tone + '">' + x.word + '</span> ' +
                esc(platWord(x.p.platform)) + ' <a class="plink" href="' + esc(absUrl(x.p.url)) + '" target="_blank" rel="noopener">' + esc(x.p.url.replace(/^https?:\/\/(www\.)?/i, '')) + '</a></li>';
            }).join('') + '</ul>' +
          '</div>';
        }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('[data-restore]'), function (btn) {
          btn.setAttribute('aria-label', 'Restore the links from before this change');
          btn.addEventListener('click', function () {
            btn.disabled = true;
            db.rpc('creator_restore_profiles', { p_change: btn.getAttribute('data-restore') }).then(function (res) {
              var dd = (res && res.data) || {};
              if (res.error || dd.error) {
                btn.disabled = false;
                msg('linkHistMsg', res.error ? res.error.message
                  : dd.error === 'taken' ? 'Not restored. That profile now belongs to another creator.'
                  : 'Not restored. The database refused the request.', 'err');
                return;
              }
              crRec.histSaid = dd.changed === false ? 'No change.' : 'Restored.';
              loadRoster();
            });
          });
        });
      });
  }
  function niceStamp(ts) {
    var day = ts ? ADspaceClock.date(ts) : '';
    return day ? day + ', ' + ADspaceClock.clock(ts) : '';
  }
  /* ---- Payment details (2026-11-08) --------------------------------------
     The newest set a creator sent (`creator_pay_list`), the ID and account
     numbers whole only at Payment details View; Approve and Decline at its
     Work (`creator_pay_decide`), a decline asking its reason, which the
     creator reads. */
  var payFor = null, payRows = null, payOpener = null;
  var PAY_KIND = { nric: 'Individual (NRIC)', passport: 'Individual (Passport)', brn: 'Company' };
  var PAY_STATE = { pending: ['To review', 'is-warn'], approved: ['Approved', 'is-ok'], declined: ['Declined', 'is-danger'],
    replaced: ['Replaced', 'is-off'], withdrawn: ['Withdrawn', 'is-off'] };
  /* A bill made whose list Bukku did not answer (bukku-sync `list-not-read`,
     2026-11-24): the bill stands; the list is read again by hand. */
  var UNREAD = ' The bills could not be read back from Bukku. Please read them from Bukku again.';
  var PAY_MAIL = { received: 'Details received', review: 'Details to review', approved: 'Details approved', changed: 'Details changed',
    request: 'Payment request', posted: 'Post recorded', paid: 'Payment sent' };
  /* A booking's payment (2026-11-09, Creator R3): its Bukku bill read back,
     never marked by hand. */
  var JOB_STATE = { paid: ['Paid', 'is-ok'], processing: ['Processing', 'is-warn'], draft: ['Draft in Bukku', 'is-off'] };
  var JOB_SAID = { denied: 'You do not have permission to change payments. Please ask an admin.',
    'bad-ref': 'Enter the earlier job ID as it was issued, for example AKJ0117.',
    taken: 'That earlier job ID is already on another booking or creator. Check the ID on the AP01 form.', 'not-found': 'This booking no longer exists.',
    'not-linked': 'Link the creator to Bukku first.',
    'job-taken': 'That earlier job ID is already on another booking or creator. Check the ID on the AP01 form.',
    'job-bad': 'Enter the earlier job ID as it was issued, for example AKJ0117.',
    /* CREATOR FEES (2026-11-13) */
    'bad-amount': 'Enter the fee as an amount, for example 1200.', billed: 'This booking already has a bill in Bukku. Change the bill in Bukku, then Read from Bukku.',
    'not-posted': 'Move the booking to Posted first, then create its bill.', 'no-fee': 'Enter the creator fee first.',
    'currency-changed': 'The creator is now paid in another currency. Set the fee again, then create the bill.',
    'no-account': 'Choose the Bukku account for creator bills in Settings, Accounting, Bukku.',
    /* The KOC fee item (2026-11-15): Business settings, found in Bukku by SKU and code. */
    'no-item': 'Set the item SKU and classification code for creator bills in Settings, Accounting, Bukku.',
    'no-product': 'Bukku has no product with the item SKU chosen for creator bills. Check the SKU in Bukku, or in Settings, Accounting, Bukku.',
    'no-bukku-account': 'Bukku has no account with the account code chosen for creator bills. Check the account in Bukku, or in Settings, Accounting, Bukku.',
    'no-fx': FX_UNSET,
    creating: 'This bill is already being created. Read the bills from Bukku again in a minute.',
    'not-confirmed': 'Bukku did not confirm the bill. Read the bills from Bukku in a few minutes before creating it again.' };
  var payJobs = null;
  var PAY_SAID = { denied: 'You do not have permission to decide payment details. Please ask an admin.',
    'not-found': 'These details no longer exist.', decided: 'These details were approved or declined by someone else. The latest version is now shown.',
    'no-note': 'Enter a reason.', 'too-long': 'Enter a reason of up to 300 characters.' };
  /* Read on the creator's page, its Payment pane (2026-11-10). */
  function readPayDetails() {
    var c = payFor;
    Promise.all([db.rpc('creator_pay_list', { p_creator: c.id }),
      /* The payments sheet's row for each set (2026-11-09); a refusal leaves the line out. */
      db.rpc('creator_sheet_state', { p_creator: c.id }).then(function (x) { return x; }, function () { return {}; }),
      API.lists().then(function (L) { PAY_BANKS = L.payout; return true; }).catch(function () { return false; })]).then(function (both) {
      var r = both[0], sh = both[1] || {};
      var d = r.data || {};
      if (!r.error && !d.error) d.sheet = (sh.data && !sh.data.error && sh.data.rows) || [];
      if (payFor !== c || !$('cpayBody')) return;
      if (!r.error && !d.error && !both[2]) { UI.failLine($('cpayBody'), 'The payment details', '', readPayDetails); return; }
      if (r.error || d.error) {
        UI.failLine($('cpayBody'), 'The payment details', (r.error && r.error.message) || PAY_SAID[d.error] || d.error, readPayDetails);
        return;
      }
      payRows = d;
      paintPayDetails();
    }).catch(function (e) { if ($('cpayBody')) UI.failLine($('cpayBody'), 'The payment details', e.message, readPayDetails); });
  }
  /* The team adds a creator's payment details (2026-11-12, the user: "so
     our team member could add it. and straight approval"): the fields the
     creator's page asks, checked by the same function, approved as saved
     and read as Added by {name}. A number left blank keeps the one held. */
  /* The payout banks of the one list (`ADspaceAPI.lists`), read with the details. */
  var PAY_BANKS = [];
  var PAY_HOW = [['MYR|bank', 'Bank transfer (MYR)'], ['MYR|duitnow', 'DuitNow (MYR)'], ['MYR|tng', 'Touch \u2019n Go eWallet (MYR)'],
    ['SGD|bank', 'Bank transfer (SGD)'], ['SGD|paynow', 'PayNow (SGD)']];
  var PAY_FIELD = { bill_kind: 'Choose how the creator is billed.', id_no: 'Enter a valid NRIC, Passport or Business Registration No.', legal_name: 'Enter the legal name.',
    tin: 'Enter a valid TIN.', address: 'Enter the billing address.', currency: 'Choose a payment method.', method: 'Choose a payment method.',
    bank: 'Choose the bank for this currency.', account: 'Enter a valid account number.', payee: 'Enter the account holder.',
    email: 'Enter a valid email address.', whatsapp: 'Enter a valid WhatsApp number.' };
  function addPayDetails(btn, held) {
    var c = payFor;
    if (!c) return;
    var h = held || {};
    var blank = held ? 'Leave blank to keep the number ending ' : '';
    window.ADspaceConfirm.ask({ title: held ? 'Edit details' : 'Add details', go: 'Save and approve', wait: true, opener: btn,
      body: 'These details will be approved and shown as added by you. The creator will not be emailed.',
      fields: [
        { name: 'bill_kind', label: 'Billing as', choices: [['nric', 'Individual (NRIC)'], ['passport', 'Individual (Passport)'], ['brn', 'Company']], value: h.bill_kind || 'nric' },
        { name: 'id_no', label: 'NRIC, Passport or Business Registration No.', value: h.id_no || '', required: !held, note: held && !h.id_no ? blank + h.id_end + '.' : '' },
        /* The bill and the transfer go to the legal name, so it is the
           account holder too (the user, 2026-11-13); creator_pay_check sets
           it and opens every word on a capital. */
        { name: 'legal_name', label: 'Legal name', value: h.legal_name || '', required: true, note: 'The bank account is held in this name.' },
        { name: 'tin', label: 'Tax Identification Number (TIN)', value: h.tin || '', required: false, note: 'Optional' },
        { name: 'address', label: 'Billing address', value: h.address || '', rows: 2, required: !held || !h.address },
        { name: 'how', label: 'Payment method', choices: PAY_HOW, value: h.currency ? h.currency + '|' + h.method : 'MYR|bank' },
        { name: 'bank', label: 'Bank', choices: [['', 'Not a bank transfer']].concat(PAY_BANKS.map(function (b) { return [b, window.ADspaceWords.bank(b)]; })), value: h.bank || '' },
        { name: 'account', label: 'Account no., DuitNow ID or PayNow ID', value: h.account || '', required: !held, note: held && !h.account ? blank + h.account_end + '.' : '' },
        { name: 'email', label: 'Email', value: h.email || '', required: true },
        { name: 'whatsapp', label: 'WhatsApp', value: h.whatsapp || '', required: true }] }, function (v) {
      var how = String(v.how || 'MYR|bank').split('|');
      var vals = { bill_kind: v.bill_kind, id_no: v.id_no, legal_name: v.legal_name, tin: v.tin, address: v.address,
        currency: how[0], method: how[1], bank: how[1] === 'bank' ? v.bank : '', account: v.account, payee: v.legal_name, email: v.email, whatsapp: v.whatsapp };
      return db.rpc('creator_pay_add', { p_creator: c.id, p_values: vals }).then(function (r) {
        var d = r.data || {};
        if (r.error) return /could not find|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
        if (d.error === 'bad') return PAY_FIELD[d.field] || 'Check the details entered.';
        if (d.error) return d.error === 'denied' ? 'You do not have permission to add payment details. Please ask an admin.' : PAY_SAID[d.error] || d.error;
        readPayDetails();
        /* The list, its filter and the page's rail read the new standing
           (audit 2026-11-11: it called a function nobody defined). */
        reloadPayStates();
        return '';
      });
    });
  }
  /* Where the set stands on the finance team's sheet (2026-11-09). */
  function sheetFact(req) {
    var x = ((payRows && payRows.sheet) || []).filter(function (y) { return y.request === req; })[0];
    if (!x) return '';
    var w = x.status === 'added' ? 'Added ' + (x.added_at ? ADspaceClock.date(x.added_at) : '') : x.status === 'failed' ? 'Not added' : 'Waiting';
    return '<div><dt>Creator payments sheet</dt><dd>' + esc(w) + '</dd></div>';
  }
  function paintPayDetails() {
    var d = payRows, rows = (d.rows || []).filter(function (x) { return x.status !== 'withdrawn'; });
    var cur = rows[0];
    var day = function (ts) { return ts ? ADspaceClock.date(ts) : ''; };
    var chip = function (st) { var w = PAY_STATE[st] || [st, '']; return '<span class="chip-state ' + w[1] + '">' + esc(w[0]) + '</span>'; };
    var fact = function (k, v) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>' : ''; };
    var html = '';
    var open = cur && cur.status === 'pending' && d.decide;
    /* The team adds details a creator sent another way (2026-11-12), approved
       as they are saved: Add details while none stands, else Edit. */
    var addBtn = d.decide && !open ? '<button class="btn btn-sm" type="button" id="cpayAdd">' + (cur && cur.status !== 'declined' ? 'Edit' : 'Add details') + '</button>' : '';
    if (!cur) html = '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Payment details</h4>' + addBtn + '</div><p class="emptyline">Not submitted.</p></section>';
    else {
      html += '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Payment details · ' + esc(cur.ref) + '</h4>' +
        (open ? '<span class="crr-acts"><button class="btn btn-sm" type="button" id="cpayDecline">Decline</button>' +
          '<button class="btn btn-sm btn-primary" type="button" id="cpayApprove">Approve</button></span>' : addBtn) + '</div>' +
        (open && autoMailOff((payFor && payFor.name) || 'The creator', 'the approval') ? '<p class="msg warn">' + esc(autoMailOff((payFor && payFor.name) || 'The creator', 'the approval')) + '</p>' : '') +
        '<dl class="ovfacts">' +
          '<div><dt>Status</dt><dd>' + chip(cur.status) + '</dd></div>' +
          fact(cur.added_by ? 'Added' : 'Submitted', day(cur.created_at)) +
          fact('Changes', (cur.changes || []).join(' · ')) +
          (cur.decided_at ? fact(cur.status === 'declined' ? 'Declined' : 'Approved', day(cur.decided_at) + (cur.decided_by ? ' by ' + cur.decided_by : '')) : '') +
          fact('Reason', cur.status === 'declined' ? cur.note : '') +
          fact('Billing as', PAY_KIND[cur.bill_kind]) +
          fact(cur.bill_kind === 'brn' ? 'Business Registration No.' : cur.bill_kind === 'passport' ? 'Passport No.' : 'NRIC No.', (cur.bill_kind === 'brn' || cur.bill_kind === 'passport' ? cur.id_no : window.ADspaceWords.nric(cur.id_no || '')) || 'Ending ' + cur.id_end) +
          fact('Legal name', cur.legal_name) +
          fact('TIN', cur.tin) +
          (cur.address ? fact('Billing address', cur.address) :
            '<div><dt>Billing address</dt><dd>Not set. The creator will be asked for it on their creator page.</dd></div>') +
          fact('Source', cur.source === 'import' ? 'Imported from AP01 form' : cur.added_by ? 'Added by ' + cur.added_by : '') +
          fact('Currency', cur.currency) +
          fact('Method', window.ADspaceWords.bank(cur.method_word)) +
          fact(({ bank: 'Account no.', duitnow: 'DuitNow ID', paynow: 'PayNow ID', tng: 'Touch \u2019n Go eWallet number' })[cur.method] || 'Account', cur.account || 'Ending ' + cur.account_end) +
          fact('Account holder', cur.payee) +
          fact('Email', cur.email) +
          fact('WhatsApp', window.ADspaceAPI.phoneWord(cur.whatsapp)) +
          sheetFact(cur.id) +
        '</dl></section>';
      if (rows.length > 1) {
        html += '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Earlier details</h4></div><dl class="ovfacts">' +
          rows.slice(1).map(function (x) {
            return '<div><dt>' + esc(x.ref) + '</dt><dd>' + chip(x.status) + ' · ' + esc(x.method_word + ' ending ' + x.account_end) + '</dd></div>';
          }).join('') + '</dl></section>';
      }
      if ((d.emails || []).length) {
        html += '<section class="readgroup"><div class="readgroup-head"><h4 class="fsec-h">Emails</h4></div><dl class="ovfacts">' +
          d.emails.map(function (e) {
            return '<div><dt>' + esc(PAY_MAIL[e.purpose] || e.purpose) + '</dt><dd>' + esc(day(e.created_at)) + ' · ' +
              esc(window.ADspaceWords.en.mailStatus ? window.ADspaceWords.en.mailStatus(e.status) : ({ queued: 'Queued', sending: 'Sending', sent: 'Sent',
                delivered: 'Delivered', opened: 'Opened', bounced: 'Bounced', failed: 'Not sent', complained: 'Marked as spam', unknown: 'Not confirmed' })[e.status] || e.status) +
              '</dd></div>';
          }).join('') + '</dl></section>';
      }
    }
    /* Bukku and the payments (2026-11-09): the creator a supplier in Bukku,
       sent from the details approved last; each booking's bill read back.
       With no details approved the band links them, nothing sent
       (2026-11-12), so bills for their earlier job IDs are read. */
    html += '<div class="readgroup" id="cpayBukku"></div>';
    html += '<section class="readgroup" id="cpayJobsSec"><div class="readgroup-head"><h4 class="fsec-h">Payments</h4>' +
      '<span class="cpay-acts"><button class="btn btn-sm" type="button" id="cpayBills" data-gate="bukku" hidden></button>' +
      '<button class="btn btn-sm" type="button" id="cpayRead" data-gate="bukku" hidden>Read from Bukku</button></span></div><p class="msg" id="cpayJobMsg" role="status"></p><div id="cpayJobs"></div></section>';
    $('cpayBody').innerHTML = '<div class="msg" id="cpayMsg" role="status"></div><div class="readgroups">' + html + '</div>';
    if (window.ADspaceBukku) window.ADspaceBukku.group($('cpayBukku'), 'creator', payFor.id, { after: function () { readJobs(); } });
    $('cpayRead').addEventListener('click', function () { readJobs(true); });
    $('cpayBills').addEventListener('click', function () { makeBills(billable().filter(function (j) { return j.fee && Number(j.fee.amount) > 0; }), $('cpayBills')); });
    if ($('cpayAdd')) $('cpayAdd').addEventListener('click', function () { addPayDetails($('cpayAdd'), cur && cur.status !== 'declined' ? cur : null); });
    if (payJobs && payJobs.creator === payFor.id) paintJobs(); else readJobs();
    if (open) {
      $('cpayApprove').addEventListener('click', approvePay);
      $('cpayDecline').addEventListener('click', declinePay);
    }
  }
  /* The bookings and their bills: as last read, or read from Bukku at the press. */
  function readJobs(fresh) {
    var c = payFor, host = $('cpayJobs');
    if (!c || !host) return;
    if (!payJobs || payJobs.creator !== c.id) UI.skeleton(host, 2);
    var btn = $('cpayRead'); if (btn && fresh) btn.disabled = true;
    var ask = fresh ? db.functions.invoke('bukku-sync', { body: { action: 'bills', creator: c.id } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? Object.assign({}, r.data || {}, { error: code }) : (r.data || { error: 'failed' }); });
    }) : db.rpc('creator_bills_list', { p_creator: c.id }).then(function (r) { return r.error ? { error: r.error.message } : (r.data || {}); });
    ask.then(function (d) {
      if (btn) btn.disabled = false;
      if (payFor !== c) return;
      if (d.error) {
        if (fresh && payJobs) { var m = $('cpayJobMsg'); if (m) { m.textContent = JOB_SAID[d.error] || (window.ADspaceBukku && window.ADspaceBukku.said ? window.ADspaceBukku.said(d) : 'Bukku could not be read. Try again.'); m.className = 'msg err'; } return; }
        UI.failLine(host, 'The payments', JOB_SAID[d.error] || d.error, function () { readJobs(fresh); });
        return;
      }
      payJobs = Object.assign({ creator: c.id }, d);
      if (fresh) { delete crTotals[c.id]; paintCrRail(c); }
      paintJobs();
    }).catch(function (e) { if (btn) btn.disabled = false; if (payFor !== c) return; UI.failLine(host, 'The payments', e.message, function () { readJobs(fresh); }); });
  }
  /* A bill's amount in its own currency (named apart from money(n), the
     campaign's, which a second declaration of the same name replaced). */
  function billMoney(n, cur) {
    if (n == null) return '';
    return window.ADspaceMoney.byCode(n, cur, 2);
  }
  function paintJobs() {
    var host = $('cpayJobs'), d = payJobs;
    if (!host || !d) return;
    var work = mayPart('campaigns.pay', 'work');
    var btn = $('cpayRead'); if (btn) btn.hidden = !(d.linked && work);
    /* Bookings ready for a bill (CREATOR FEES, 2026-11-13): posted, no
       bill, the creator linked and the account chosen; Create bill asks the
       amount, so Create n bills takes only those whose fee is set. */
    var ready = billable();
    var many = $('cpayBills');
    var feed = ready.filter(function (j) { return j.fee && Number(j.fee.amount) > 0; });
    if (many) { many.hidden = feed.length < 2; many.textContent = 'Create ' + feed.length + ' bills'; }
    var day = function (v) { return v ? ADspaceClock.date(v) : ''; };
    var POSTED = ['posted', 'completed'];
    var jobs = d.jobs || [];
    var rowOf = function (j) {
      var b = j.bill, st;
      if (b) st = '<span class="chip-state ' + JOB_STATE[b.status][1] + '">' + esc(JOB_STATE[b.status][0]) + '</span>';
      else if (POSTED.indexOf(j.state) > -1) st = d.linked ? '<span class="chip-state is-warn">Not billed</span>' : '<span class="chip-state is-off">Not linked</span>';
      else st = '<span class="chip-state is-off">Not due</span>';
      var sub = [esc(j.campaign || '')];
      if (j.earlier_job) sub.push('<span class="cpay-part">Earlier job ID ' + esc(j.earlier_job) + '</span>');
      if (d.pay) sub.push('<span class="cpay-part">' + (j.fee ? 'Fee ' + esc(billMoney(j.fee.amount, j.fee.currency)) : 'Fee not set') + '</span>');
      var mk = ready.indexOf(j) > -1 ? '<button class="btn btn-sm cpay-mk" type="button" data-a="mkbill" data-gate="bukku">Create bill</button>' : '';
      var when = b ? billParts(b, true) : POSTED.indexOf(j.state) > -1 && j.pay_by ? '<span class="nb">Pay by ' + esc(day(j.pay_by)) + '</span>' : '';
      return jobRow(' data-opt="' + esc(j.option) + '"', j.job, sub.join(' · '), st, when, mk,
        b && b.number ? payMenu(j.job, [bkItem(b.number), work ? '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-a="earlier">Edit</button>' : ''])
          : work ? '<button class="iconbtn cpay-job-pen" type="button" data-a="earlier" aria-label="Edit ' + esc(j.job || '') + '">' +
          window.ADspaceIcons.glyph('pen') + '</button>' : '');
    };
    /* A bill's day, number and amount, each part kept whole. */
    function billParts(b, withNumber) {
      return [b.paid_on ? esc(day(b.paid_on)) : '', withNumber && b.number ? esc(window.ADspaceWords.line.docNo(b.number, b.ref_no)) : '', b.amount != null ? esc(billMoney(b.amount, b.currency)) : '']
        .filter(Boolean).map(function (x) { return '<span class="nb">' + x + '</span>'; }).join(' · ');
    }
    /* Every row of the pane is the phone row (`.prow`, 2026-11-22): the
       reference over its line, the state, the end and the ⋯ in their slots;
       the ⋯'s slot is kept where a row has none, so the states end at one
       edge. */
    function jobRow(attrs, ref, sub, st, when, more, act) {
      return '<div class="cpay-job prow"' + attrs + '>' +
        '<div class="cpay-job-l pr-main"><span class="cpay-job-ref">' + esc(ref || '') + '</span>' + (sub ? '<span class="cpay-job-sub">' + sub + '</span>' : '') + '</div>' +
        '<span class="cpay-job-st pr-state">' + st + '</span>' +
        (when || more ? '<span class="cpay-job-end pr-end">' + (when ? '<span class="cpay-job-sub">' + when + '</span>' : '') + (more || '') + '</span>' : '') +
        '<span class="pr-act">' + (act || '') + '</span></div>';
    }
    /* A bill's page in Bukku, from the row's ⋯ (2026-11-13, the user: "give a
       button link to open up the respective bukku bill page in menu"). */
    function bkItem(num) { return '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-a="bukku" data-num="' + esc(num) + '">Open in Bukku</button>'; }
    function payMenu(name, items) {
      items = items.filter(Boolean);
      if (!items.length) return '';
      return '<span class="team-act"><button class="kmenu-btn" type="button" data-a="rowmenu" aria-label="More actions for ' + esc(name || '') + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" role="menu" hidden>' + items.join('') + '</div></span>';
    }
    var html = '';
    /* Why no bill can be made. */
    if (work && d.linked && d.bill_account === false && jobs.some(function (j) { return !j.bill && POSTED.indexOf(j.state) > -1; }))
      html += '<p class="msg warn cpay-acct">' + esc(JOB_SAID['no-account']) + '</p>';
    html += jobs.length ? jobs.map(rowOf).join('') : '<p class="emptyline">No bookings.</p>';
    /* A creator's past job IDs from before the portal, each with the bill
       that paid it (2026-11-11). */
    var past = d.past || [];
    if (past.length || work) {
      html += '<div class="cpay-past-h"><h4 class="fsec-h">Earlier jobs</h4>' +
        (work ? '<button class="btn btn-sm" type="button" data-a="addpast">Add earlier job ID</button>' : '') + '</div>';
      html += past.length ? past.map(function (e) {
        var b = e.bill;
        var st = b ? '<span class="chip-state ' + JOB_STATE[b.status][1] + '">' + esc(JOB_STATE[b.status][0]) + '</span>'
          : d.linked ? '<span class="chip-state is-warn">Not billed</span>' : '<span class="chip-state is-off">Not linked</span>';
        return jobRow(' data-past="' + esc(e.id) + '" data-ref="' + esc(e.ref) + '"', e.ref, '', st, b ? billParts(b, true) : '', '',
          payMenu(e.ref, [b && b.number ? bkItem(b.number) : '', work ? '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="pastremove">Remove</button>' : '']));
      }).join('') : '<p class="emptyline">No earlier jobs.</p>';
    }
    if ((d.earlier || []).length) {
      html += '<h4 class="fsec-h cpay-earlier-h">Earlier payments</h4>' + d.earlier.map(function (b) {
        return jobRow('', b.number, esc(b.ref || ''), '<span class="chip-state ' + JOB_STATE[b.status][1] + '">' + esc(JOB_STATE[b.status][0]) + '</span>',
          billParts(b, false), '', b.number ? payMenu(b.number, [bkItem(b.number)]) : '');
      }).join('');
    }
    if (d.read_at) html += '<p class="muted cpay-read">Read from Bukku ' + esc(day(d.read_at) + ', ' + ADspaceClock.clock(d.read_at)) + '</p>';
    host.innerHTML = html;
    host.querySelectorAll('[data-a="earlier"]').forEach(function (b) {
      b.addEventListener('click', function () { earlierJob(b.closest('.cpay-job').getAttribute('data-opt'), b); });
    });
    host.querySelectorAll('[data-a="mkbill"]').forEach(function (b) {
      b.addEventListener('click', function () {
        var opt = b.closest('.cpay-job').getAttribute('data-opt');
        makeBills(jobs.filter(function (x) { return x.option === opt; }), b);
      });
    });
    var add = host.querySelector('[data-a="addpast"]');
    if (add) add.addEventListener('click', function () { addPast(add); });
    host.querySelectorAll('[data-a="rowmenu"]').forEach(function (button) {
      var m = button.parentNode.querySelector('.kmenu');
      var shut = function () { m.hidden = true; button.setAttribute('aria-expanded', 'false'); };
      button.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = m.hidden;
        shutMenus();
        m.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(button, m);
      });
      var rm = m.querySelector('[data-a="pastremove"]');
      if (rm) rm.addEventListener('click', function () {
        shut();
        var row = button.closest('[data-past]');
        removePast(row.getAttribute('data-past'), row.getAttribute('data-ref'));
      });
      var bk = m.querySelector('[data-a="bukku"]');
      if (bk) bk.addEventListener('click', function () { shut(); openBill(bk.getAttribute('data-num')); });
    });
  }
  /* The tab opens at the press (a later window is blocked), then goes to
     the bill's page once bukku-sync names it. */
  function openBill(num) {
    var c = payFor, m = $('cpayJobMsg');
    if (!c) return;
    var tab = window.open('', '_blank');
    db.functions.invoke('bukku-sync', { body: { action: 'billlink', creator: c.id, number: num } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? Object.assign({}, r.data || {}, { error: code }) : (r.data || { error: 'failed' }); });
    }).then(function (x) {
      if (x.url) { if (tab) tab.location.href = x.url; else window.open(x.url, '_blank', 'noopener'); return; }
      if (tab) tab.close();
      if (m) { m.textContent = 'Bill ' + num + ' could not be opened in Bukku. Read the bills from Bukku, then try again.'; m.className = 'msg err'; }
    }).catch(function () { if (tab) tab.close(); });
  }
  function pastSaid(d) {
    return d.error === 'taken' ? JOB_SAID['job-taken'] : d.error === 'bad-ref' ? JOB_SAID['job-bad'] : JOB_SAID[d.error] || d.error;
  }
  /* Add earlier job ID: a past job from before the portal, as issued on the AP01 form. */
  function addPast(btn) {
    var c = payFor;
    if (!c) return;
    window.ADspaceConfirm.ask({ title: 'Add earlier job ID', go: 'Add', wait: true, opener: btn,
      field: { name: 'ref', label: 'Earlier job ID', value: '', maxlength: 40 } }, function (v) {
      return db.rpc('creator_earlier_job_add', { p_creator: c.id, p_ref: String((v && v.ref) || '').trim() }).then(function (r) {
        var d = r.data || {};
        if (r.error) return r.error.message;
        if (d.error) return pastSaid(d);
        readJobs();
        return '';
      });
    });
  }
  /* Remove keeps the row; Undo where it happened brings it back. */
  function removePast(id, ref) {
    var c = payFor;
    db.rpc('creator_earlier_job_remove', { p_id: id, p_restore: false }).then(function (r) {
      var d = r.data || {}, m = $('cpayMsg');
      if (r.error || d.error) { if (m) { m.textContent = 'Not removed. ' + (r.error ? r.error.message : pastSaid(d)); m.className = 'msg err'; } return; }
      readJobs();
      var A = window.ADspaceAdmin;
      if (A && A.undoHere && m) A.undoHere(ref + ' removed.', function () {
        db.rpc('creator_earlier_job_remove', { p_id: id, p_restore: true }).then(function (u) {
          var ud = u.data || {};
          if (u.error || ud.error) { m.textContent = 'Not restored. ' + (u.error ? u.error.message : pastSaid(ud)); m.className = 'msg err'; return; }
          if (payFor === c) readJobs();
        });
      }, m);
    });
  }
  /* A booking's creator fee and its earlier job ID (CREATOR FEES,
     2026-11-13): the fee agreed with the creator, in the currency they are
     paid in, fixed once its bill is in Bukku. */
  function feeIn(v) {
    var t = String(v == null ? '' : v).replace(/[^0-9.]/g, '');
    return t === '' ? null : Number(t);
  }
  function feeOk(v) { return v == null || (isFinite(v) && v >= 0 && v <= 1000000 && Math.round(v * 100) / 100 === v); }
  function earlierJob(opt, btn) {
    var j = ((payJobs && payJobs.jobs) || []).filter(function (x) { return x.option === opt; })[0];
    if (!j) return;
    var pay = payJobs.pay, fixed = !!j.bill;
    var fields = [];
    if (pay && !fixed) fields.push({ name: 'fee', label: 'Creator fee' + (j.fee && j.fee.currency === 'SGD' ? ' (S$)' : ' (' + AGENCY.currency_sign + ')'), type: 'text',
      value: j.fee ? Number(j.fee.amount).toFixed(2) : '', required: false, note: 'The amount agreed with the creator for this booking.' });
    fields.push({ name: 'ref', label: 'Earlier job ID', value: j.earlier_job || '', required: false, maxlength: 40 });
    window.ADspaceConfirm.ask({ title: j.job || 'Booking', go: 'Save', wait: true, opener: btn, fields: fields,
      body: pay && fixed && j.fee ? 'The creator fee is ' + billMoney(j.fee.amount, j.fee.currency) + '. Change it on the bill in Bukku.' : undefined,
      check: function (v) { return pay && !fixed && !feeOk(feeIn(v.fee)) ? JOB_SAID['bad-amount'] : ''; } }, function (v) {
      var ref = String((v && v.ref) || '').trim() || null;
      var fee = pay && !fixed ? feeIn(v.fee) : undefined;
      var steps = [];
      if (fee !== undefined && fee !== (j.fee ? Number(j.fee.amount) : null))
        steps.push(function () { return db.rpc('creator_fee_set', { p_option: opt, p_amount: fee }); });
      if (ref !== (j.earlier_job || null))
        steps.push(function () { return db.rpc('creator_earlier_job_set', { p_option: opt, p_ref: ref }); });
      return steps.reduce(function (p, step) {
        return p.then(function (msg) {
          if (msg) return msg;
          return step().then(function (r) {
            var d = r.data || {};
            if (r.error) return r.error.message;
            return d.error ? (JOB_SAID[d.error] || d.error) : '';
          });
        });
      }, Promise.resolve('')).then(function (msg) {
        if (steps.length) { readJobs(); if (payFor) { delete crTotals[payFor.id]; paintCrRail(payFor); } }
        return msg;
      });
    });
  }
  /* The bookings a bill can be made for, as last read. */
  function billable() {
    var d = payJobs;
    if (!d || !d.pay || !d.linked || !d.bill_account || !mayPart('campaigns.pay', 'work')) return [];
    return (d.jobs || []).filter(function (j) {
      return !j.bill && ['posted', 'completed'].indexOf(j.state) > -1;
    });
  }
  /* Create bill: one booking, or every one ready (Create n bills), each
     made in Bukku on the creator's contact with the Job reference, one after
     another, a refusal named against its booking. */
  /* Bills made in runs of twenty, one call a run (the Bukku review,
     2026-11-25): bukku-sync reads the bill's product and account once and
     each creator's bills once a run. A bill Bukku did not confirm, or a
     call unanswered, is never said Not created: it may stand in Bukku. */
  function billRun(list, tick) {
    var out = { done: [], refused: [], unsure: [], unread: false, list: null };
    var byOption = {};
    list.forEach(function (j) { byOption[j.option] = j; });
    var runs = [];
    for (var i = 0; i < list.length; i += 20) runs.push(list.slice(i, i + 20));
    return runs.reduce(function (p, part) {
      return p.then(function () {
        return db.functions.invoke('bukku-sync', { body: { action: 'createbill', options: part.map(function (j) { return j.option; }) } }).then(function (r) {
          return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? Object.assign({}, r.data || {}, { error: code }) : (r.data || { error: 'failed' }); });
        }).then(function (d) {
          if (!d.results) { part.forEach(function (j) { out.unsure.push(j.job); }); return; }
          if (d.list) out.list = d.list;
          d.results.forEach(function (x) {
            var j = byOption[x.option] || { job: '' };
            if (x.error === 'in-bukku') out.refused.push(j.job + ': Bill ' + (x.number || '') + ' in Bukku already has this Job reference. Read the bills from Bukku.');
            else if (x.error === 'not-confirmed') out.unsure.push(j.job);
            else if (x.error) out.refused.push(j.job + ': ' + (JOB_SAID[x.error] || (window.ADspaceBukku && window.ADspaceBukku.said ? window.ADspaceBukku.said(x) : x.error)));
            else { out.done.push(x.made || j.job); if (x.note === 'list-not-read') out.unread = true; }
          });
        }).catch(function () { part.forEach(function (j) { out.unsure.push(j.job); }); }).then(function () {
          if (tick) tick(out.done.length + out.refused.length + out.unsure.length);
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  /* What a run of bills says: the bills made, those refused with why, and
     those Bukku did not confirm, each its own sentence. */
  function billRunWords(out, one) {
    var parts = [];
    if (out.done.length) parts.push(one && !out.refused.length && !out.unsure.length ? 'Draft bill ' + out.done[0] + ' created in Bukku.'
      : (out.refused.length || out.unsure.length ? 'Created ' + out.done.join(', ') + '.' : out.done.length + ' draft bills created in Bukku.'));
    if (out.refused.length) parts.push('Not created: ' + out.refused.join(' '));
    if (out.unsure.length) parts.push('Bukku did not confirm ' + out.unsure.join(', ') + '. Read the bills from Bukku, then try again.');
    return parts.join(' ') + (out.unread ? UNREAD : '');
  }
  function makeBills(list, btn) {
    var c = payFor;
    if (!c || !list.length) return;
    var one = list.length === 1, j1 = list[0];
    var body, field;
    if (one) {
      var sgd = (j1.fee && j1.fee.currency === 'SGD') || ((payJobs && payJobs.jobs) || []).some(function (x) { return x.fee && x.fee.currency === 'SGD'; });
      field = { name: 'fee', label: 'Amount' + (sgd ? ' (S$)' : ' (' + AGENCY.currency_sign + ')'), type: 'text',
        value: j1.fee ? Number(j1.fee.amount).toFixed(2) : '', required: true };
      body = 'The bill for ' + j1.job + ' will be created in Bukku as a draft on ' + c.name + '\'s supplier contact, with its Job reference. Post it in Bukku, then read it from Bukku.';
    } else {
      var sums = {};
      list.forEach(function (j) { var k = j.fee.currency || AGENCY.currency; sums[k] = (sums[k] || 0) + Number(j.fee.amount); });
      var total = Object.keys(sums).map(function (k) { return billMoney(Math.round(sums[k] * 100) / 100, k); }).join(' and ');
      body = list.length + ' bills totalling ' + total + ' will be created in Bukku as drafts on ' + c.name + '\'s supplier contact, each with its Job reference. Post them in Bukku, then read them from Bukku.';
    }
    window.ADspaceConfirm.ask({ title: one ? 'Create bill in Bukku?' : 'Create ' + list.length + ' bills in Bukku?', go: one ? 'Create bill' : 'Create ' + list.length + ' bills',
      opener: btn, body: body, field: field, wait: one,
      check: one ? function (v) { var n = feeIn(v.fee); return n != null && n > 0 && feeOk(n) ? '' : JOB_SAID['bad-amount']; } : undefined }, function (v) {
      var m = $('cpayJobMsg');
      var say = function (text, cls) { if (m) { m.textContent = text; m.className = 'msg ' + cls; } };
      /* One booking: its amount kept as the creator fee first, then billed. */
      var first = Promise.resolve('');
      if (one) {
        var amt = feeIn(v && v.fee);
        if (amt !== (j1.fee ? Number(j1.fee.amount) : null))
          first = db.rpc('creator_fee_set', { p_option: j1.option, p_amount: amt }).then(function (r) {
            var x = r.data || {};
            if (r.error) return r.error.message;
            return x.error ? (JOB_SAID[x.error] || x.error) : '';
          });
      }
      return first.then(function (msg) {
        if (msg) return msg;
        if (btn) btn.disabled = true;
        billRun(list).then(function (out) {
          if (btn) btn.disabled = false;
          if (payFor !== c) return;
          if (out.list && out.list.jobs) payJobs = Object.assign({ creator: c.id }, out.list);
          delete crTotals[c.id]; paintCrRail(c);
          if (!out.done.length && one) readJobs(); else paintJobs();
          say(billRunWords(out, one), out.refused.length || out.unsure.length ? 'err' : out.unread ? 'warn' : 'ok');
        });
        return '';
      });
    });
  }
  function decidePay(ok, note) {
    var cur = ((payRows && payRows.rows) || []).filter(function (x) { return x.status !== 'withdrawn'; })[0];
    if (!cur) return Promise.resolve('');
    return db.rpc('creator_pay_decide', { p_id: cur.id, p_ok: ok, p_note: note || null }).then(function (r) {
      var d = r.data || {};
      if (r.error) return r.error.message;
      if (d.error) {
        if (d.error === 'decided') readPayDetails();
        return PAY_SAID[d.error] || d.error;
      }
      readPayDetails();
      payJobs = null;
      reloadPayStates();
      return '';
    });
  }
  function approvePay() {
    var btn = this; btn.disabled = true;
    decidePay(true).then(function (said) {
      btn.disabled = false;
      var m = $('cpayMsg'); if (m) { m.textContent = said || 'Approved.'; m.className = 'msg ' + (said ? 'err' : 'ok'); }
    }).catch(function (e) { btn.disabled = false; var m = $('cpayMsg'); if (m) { m.textContent = e.message; m.className = 'msg err'; } });
  }
  function declinePay() {
    window.ADspaceConfirm.ask({ title: 'Decline payment details?', go: 'Decline', wait: true,
      body: 'The creator will see the reason and be asked to submit their details again.',
      field: { name: 'note', label: 'Reason', rows: 3, maxlength: 300 } }, function (v) {
      return decidePay(false, String((v && v.note) || v || '').trim());
    });
  }

  /* ---- Payments (2026-11-13) ----------------------------------------------
     Every creator's payment work in one queue (the user, 2026-11-13: one
     creator at a time "won't scale"; the approved mockup): Details to
     review first, then Ready to bill, Draft in Bukku, Awaiting payment and
     Paid within its period. One read (`creator_payments_queue`); Create bill
     and Read from Bukku go through bukku-sync as the creator's page does. */
  var cpq = { data: null, from: null, said: null, row: null };
  var CPQ_PERIODS = [['3d', 'Last 3 days'], ['7d', 'Last 7 days'], ['mm', 'This month and last month'],
    ['lm', 'Last month'], ['3m', 'Last 3 months'], ['yr', 'This year']];
  var cpqPeriod = 'mm';
  function cpqRange(k) {
    var C = ADspaceClock, today = C.today(), p = today.split('-'), y = Number(p[0]), m = Number(p[1]);
    var first = function (yy, mm) { while (mm < 1) { mm += 12; yy -= 1; } return yy + '-' + String(mm).padStart(2, '0') + '-01'; };
    if (k === '3d') return { from: C.addDays(today, -2) };
    if (k === '7d') return { from: C.addDays(today, -6) };
    if (k === 'lm') return { from: first(y, m - 1), to: C.addDays(first(y, m), -1) };
    if (k === '3m') return { from: first(y, m - 2) };
    if (k === 'yr') return { from: y + '-01-01' };
    return { from: first(y, m - 1) };
  }
  function cpqSaid(text, cls) { var m = $('cpqMsg'); if (m) { m.textContent = text || ''; m.className = 'msg' + (cls ? ' ' + cls : ''); } }
  function loadQueue(countOnly) {
    if (!mayPart('campaigns.creators', 'view')) return;
    var r = cpqRange(cpqPeriod);
    if (!countOnly && !cpq.data) UI.skeleton($('cpqList'), 4);
    db.rpc('creator_payments_queue', { p_paid_from: r.from }).then(function (x) {
      var d = x.data || {};
      if (x.error || d.error) {
        if (countOnly) return;
        UI.failLine($('cpqList'), 'The payments', (x.error && (/could not find|schema cache/i.test(x.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : x.error.message)) ||
          (d.error === 'denied' ? 'You do not have permission to view creator payments. Please ask an admin.' : d.error), function () { loadQueue(); });
        return;
      }
      cpq.data = d; cpq.from = r;
      cpqCount();
      paintRosterTiles();
      if (!countOnly || state.tab === 'payments') paintQueue();
      if (!countOnly && d.pay) cpqOwed();
    }).catch(function (e) { if (!countOnly) UI.failLine($('cpqList'), 'The payments', e.message, function () { loadQueue(); }); });
  }
  /* What we owe creators (CASH FLOW, 2026-12-01): unpaid, overdue and due
     in 7 days, from the one book Cash flow reads (`payments_owed`), at
     Creator payments View; a currency at a time, the filter's where one is
     chosen. Not drawn where the database cannot answer it. */
  function cpqOwed() {
    var box = $('cpqTallies');
    if (!box) return;
    var cur = $('cpqCur') && $('cpqCur').value !== 'all' ? $('cpqCur').value : null;
    db.rpc('payments_owed', { p_source: 'creator', p_currency: cur }).then(function (x) {
      var o = x.data || {};
      if (x.error || o.error) { box.hidden = true; return; }
      var c = o.currency, cell = function (label, v, total, late) {
        return '<div class="tally-cell' + (total ? ' is-total' : '') + '"><span>' + esc(label) + '</span><b' + (late ? ' class="is-late"' : '') + '>' + esc(billMoney(v, c)) + '</b></div>';
      };
      box.innerHTML = '<div class="tally inv-tally">' + cell('Awaiting payment', o.unpaid, true) + cell('Overdue', o.overdue, false, Number(o.overdue) > 0) +
        cell('Due in 7 days', o.due_7) + '</div>';
      box.hidden = !(Number(o.count) > 0);
    }).catch(function () { box.hidden = true; });
  }
  /* The tab's red count: what waits on the team now (details to review and
     bookings ready to bill). */
  function cpqGroups(d) {
    var today = ADspaceClock.today(), r = cpq.from || {};
    var g = { review: d.review || [], ready: [], draft: [], waiting: [], paid: [] };
    (d.jobs || []).forEach(function (j) {
      var b = j.bill;
      if (!b) g.ready.push(j);
      else if (b.status === 'draft') g.draft.push(j);
      /* Late by the one rule (`payments_due`, the bill's `overdue`), the Pay
         by read only where an older database answers none. */
      else if (b.status === 'processing') { j._late = b.overdue != null ? Number(b.overdue) > 0 : !!(j.pay_by && j.pay_by < today); g.waiting.push(j); }
      else if (b.status === 'paid') { var pd = b.paid_on || b.date || ''; if (!r.to || pd <= r.to) g.paid.push(j); }
    });
    g.waiting.sort(function (a, b) { return (b._late - a._late) || String(a.pay_by || '').localeCompare(String(b.pay_by || '')); });
    g.paid.sort(function (a, b) { return String(b.bill.paid_on || '').localeCompare(String(a.bill.paid_on || '')); });
    return g;
  }
  function cpqCount() {
    var n = $('tabPayN'), d = cpq.data;
    if (!n || !d) return;
    var g = cpqGroups(d), k = g.review.length + g.ready.length;
    n.textContent = k; n.hidden = !k;
  }
  function cpqFilters(d) {
    var fill = function (id, all, pairs) {
      var sel = $(id), was = sel.value;
      sel.innerHTML = '<option value="all">' + all + '</option>' + pairs.map(function (p) { return '<option value="' + esc(p[0]) + '">' + esc(p[1]) + '</option>'; }).join('');
      sel.value = pairs.some(function (p) { return p[0] === was; }) ? was : 'all';
    };
    var cl = {}, cm = {};
    (d.jobs || []).forEach(function (j) {
      if (j.client) cl[j.client] = (j.client_code ? j.client_code + ' · ' : '') + j.client;
      if (j.campaign_id) cm[j.campaign_id] = j.campaign || 'Untitled campaign';
    });
    fill('cpqClient', 'All clients', Object.keys(cl).sort(function (a, b) { return cl[a].localeCompare(cl[b], 'en', { numeric: true }); }).map(function (k) { return [k, cl[k]]; }));
    fill('cpqCampaign', 'All campaigns', Object.keys(cm).sort(function (a, b) { return cm[a].localeCompare(cm[b]); }).map(function (k) { return [k, cm[k]]; }));
  }
  function cpqMatch(j, isReview) {
    var q = ($('cpqFind').value || '').trim().toLowerCase(), cl = $('cpqClient').value, cm = $('cpqCampaign').value, cur = $('cpqCur').value;
    if (cur !== 'all' && j.currency !== cur) return false;
    if (!isReview) {
      if (cl !== 'all' && j.client !== cl) return false;
      if (cm !== 'all' && j.campaign_id !== cm) return false;
    } else if (cl !== 'all' || cm !== 'all') return false;
    if (!q) return true;
    var hay = [j.name, j.code, j.job, j.ref, j.campaign, j.client, j.client_code, j.bill && j.bill.number, j.bill && j.bill.ref_no].join(' ').toLowerCase();
    return q.split(/\s+/).every(function (w) { return hay.indexOf(w) > -1; });
  }
  function cpqDay(v) { return v ? ADspaceClock.date(v) : ''; }
  function cpqWhen(ts) {
    if (!ts) return '';
    var d = ADspaceClock.day(ts), t = ADspaceClock.today();
    return d === t ? 'Today' : d === ADspaceClock.addDays(t, -1) ? 'Yesterday' : cpqDay(ts);
  }
  /* Bookings a bill can be made for now: the creator linked, the account chosen. */
  function cpqBillable(j) { var d = cpq.data; return !!(d && d.pay && d.work && d.bill_account && j.linked && !j.bill); }
  function paintQueue() {
    var d = cpq.data, host = $('cpqList');
    if (!d || !host) return;
    cpqFilters(d);
    if (window.ADspaceCmdbar) window.ADspaceCmdbar.refresh();
    var g = cpqGroups(d), GRP = window.ADspaceGroup, work = !!d.work;
    var rv = g.review.filter(function (r) { return cpqMatch(r, true); });
    var pick = function (list) { return list.filter(function (j) { return cpqMatch(j); }); };
    var ready = pick(g.ready), draft = pick(g.draft), waiting = pick(g.waiting), paid = pick(g.paid);
    var shown = rv.length + ready.length + draft.length + waiting.length + paid.length;
    var all = g.review.length + g.ready.length + g.draft.length + g.waiting.length + g.paid.length;
    $('cpqCount').textContent = shown === all ? all + (all === 1 ? ' item' : ' items') : shown + ' of ' + all;
    var read = $('cpqRead'); if (read) read.hidden = !work;
    var feed = ready.filter(function (j) { return cpqBillable(j) && j.fee && Number(j.fee.amount) > 0; });
    var many = $('cpqBills');
    if (many) {
      /* The bar's primary: on a phone it draws its glyph alone (`.btn-word`
         hidden), so the count goes into its word and its name, never over
         the glyph (2026-11-15: the words stood squeezed in a 32px box). */
      var mw = 'Create ' + feed.length + ' bills', ws = many.querySelector('.btn-word');
      many.hidden = feed.length < 2;
      if (!ws) {
        Array.prototype.slice.call(many.childNodes).forEach(function (n) { if (n.nodeType === 3) many.removeChild(n); });
        ws = document.createElement('span'); ws.className = 'btn-word'; many.appendChild(ws);
      }
      ws.textContent = mw;
      many.setAttribute('aria-label', mw);
    }
    host.innerHTML = '';
    if (work && d.pay && d.bill_account === false && g.ready.length) {
      var w = document.createElement('p'); w.className = 'msg warn cpq-acct'; w.textContent = JOB_SAID['no-account']; host.appendChild(w);
    }
    var amt = function (j) {
      var b = j.bill;
      if (b && b.amount != null) return '<span class="cpq-fig">' + esc(billMoney(b.amount, b.currency)) + '</span>';
      if (!b && j.fee) return '<span class="cpq-fig">' + esc(billMoney(j.fee.amount, j.fee.currency)) + '</span>';
      return d.pay && !b ? '<span class="muted">Fee not set</span>' : '';
    };
    var sub = function (j, withBill) {
      var parts = [];
      if (withBill && j.bill && j.bill.number) parts.push('<span class="nb cpq-mono">' + esc(window.ADspaceWords.line.docNo(j.bill.number, j.bill.ref_no)) + '</span>');
      parts.push('<span class="nb">' + esc(j.campaign || '') + '</span>');
      if (j.client_code || j.client) parts.push('<span class="nb">' + esc(j.client_code || j.client) + '</span>');
      return parts.join(' · ');
    };
    var row = function (j, right, act) {
      return '<div class="cpq-row" data-opt="' + esc(j.option) + '" data-creator="' + esc(j.creator) + '">' +
        '<div class="cpq-l"><span class="cpq-name">' + esc(j.name || '') + ' <span class="cpq-mono cpq-job">' + esc(j.job || '') + '</span></span>' +
          '<span class="cpq-sub">' + right.sub + '</span></div>' +
        '<div class="cpq-r">' + right.top + '<span class="cpq-sub' + (right.late ? ' is-late' : '') + '">' + right.when + '</span></div>' +
        (act ? '<div class="cpq-act">' + act + '</div>' : '<div class="cpq-act"></div>') + '</div>';
    };
    var section = function (key, name, list, rows, marks) {
      if (!list.length) return;
      host.appendChild(GRP.section({ route: 'creator-payments', key: key, name: name, count: list.length, marks: marks || '',
        shut: key === 'paid' && GRP.shut('creator-payments', 'paid', false, false),
        table: function () { var t = document.createElement('div'); t.className = 'cpq-list crm-table softpanel'; t.innerHTML = rows; return t; } }));
    };
    section('review', 'Details to review', rv, rv.map(function (r) {
      return '<div class="cpq-row" data-req="' + esc(r.id) + '" data-creator="' + esc(r.creator) + '">' +
        '<div class="cpq-l"><span class="cpq-name">' + esc(r.name || '') + (r.code ? ' <span class="cpq-mono cpq-job">' + esc(r.code) + '</span>' : '') + '</span>' +
          '<span class="cpq-sub">' + W.parts([window.ADspaceWords.bank(r.method_word) + ' ending ' + r.account_end, r.currency,
            r.replaces ? 'Replaces approved details' : '']) + '</span></div>' +
        '<div class="cpq-r"><span class="chip-state is-warn">To review</span><span class="cpq-sub">' + esc(cpqWhen(r.created_at)) + '</span></div>' +
        '<div class="cpq-act"><button class="btn btn-sm" type="button" data-a="review">Review</button></div></div>';
    }).join(''));
    section('ready', 'Ready to bill', ready, ready.map(function (j) {
      var act = cpqBillable(j) ? '<button class="btn btn-sm" type="button" data-a="mkbill" data-gate="bukku">Create bill</button>'
        : !j.linked ? '<button class="btn btn-sm" type="button" data-a="open" data-gate="bukku">Link to Bukku</button>' : '';
      var late = j.pay_by && j.pay_by < ADspaceClock.today();
      return row(j, { top: amt(j), sub: sub(j), when: j.pay_by ? 'Pay by ' + esc(cpqDay(j.pay_by)) : '', late: late }, act);
    }).join(''));
    section('draft', 'Draft in Bukku', draft, draft.map(function (j) {
      return row(j, { top: amt(j), sub: sub(j, true), when: j.pay_by ? 'Pay by ' + esc(cpqDay(j.pay_by)) : '' },
        '<button class="btn btn-sm" type="button" data-a="bukku" data-num="' + esc(j.bill.number || '') + '">Open in Bukku</button>');
    }).join(''));
    var lateN = waiting.filter(function (j) { return j._late; }).length;
    section('waiting', 'Awaiting payment', waiting, waiting.map(function (j) {
      var days = j._late ? ADspaceClock.between(j.bill.overdue_from || j.pay_by, ADspaceClock.today()) : 0;
      return row(j, { top: amt(j), sub: sub(j, true), when: j._late ? days + (days === 1 ? ' day late' : ' days late') : j.pay_by ? 'Pay by ' + esc(cpqDay(j.pay_by)) : '', late: j._late },
        '<button class="btn btn-sm" type="button" data-a="bukku" data-num="' + esc(j.bill.number || '') + '">Open in Bukku</button>');
    }).join(''), lateN ? '<span class="tab-n is-err">' + lateN + ' late</span>' : '');
    var per = '<select class="select select-sm cpq-period" id="cpqPeriod" aria-label="Paid period">' +
      CPQ_PERIODS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === cpqPeriod ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select>';
    /* Paid stands even when the period holds none, its period beside it:
       the same card head as every group, its count 0 and No entries. in
       it (2026-11-26: a pill 0 under a head of its own read apart). */
    if (!paid.length) host.appendChild(GRP.section({ route: 'creator-payments', key: 'paid', name: 'Paid', count: 0, marks: per,
      shut: GRP.shut('creator-payments', 'paid', false, false),
      table: function () { var t = document.createElement('div'); UI.emptyLine(t, 'No entries.'); return t.firstChild; } }));
    else section('paid', 'Paid', paid, paid.map(function (j) {
      /* A paid bill opens in Bukku as an awaiting one does (2026-11-19, the
         user: the row stood short of its card's edge, its act column empty). */
      return row(j, { top: amt(j), sub: sub(j, true), when: 'Paid ' + esc(cpqDay(j.bill.paid_on)) },
        j.bill && j.bill.number ? '<button class="btn btn-sm" type="button" data-a="bukku" data-num="' + esc(j.bill.number) + '">Open in Bukku</button>' : '');
    }).join(''), per);
    if (!shown && all) { var e = document.createElement('p'); e.className = 'emptyline'; e.textContent = 'No matches.'; host.insertBefore(e, host.firstChild); }
    if (d.read_at) { var rd = document.createElement('p'); rd.className = 'muted cpay-read'; rd.textContent = 'Read from Bukku ' + cpqDay(d.read_at) + ', ' + ADspaceClock.clock(d.read_at); host.appendChild(rd); }
    var ps = $('cpqPeriod');
    if (ps) {
      ps.addEventListener('click', function (e) { e.stopPropagation(); });
      ps.addEventListener('change', function () { cpqPeriod = ps.value; try { localStorage.setItem('adspace-cpq-period', cpqPeriod); } catch (e) {} loadQueue(); });
    }
    cpqFocusRow();
  }
  /* A notice or an email links a row (`row=`, a booking or a set of details):
     it opens its card and is brought into view, ringed for a moment. */
  function cpqFocusRow() {
    var id = cpq.row; if (!id) return;
    var el = document.querySelector('#cpqList [data-opt="' + id + '"], #cpqList [data-req="' + id + '"]');
    if (!el) return;
    cpq.row = null;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('is-flash');
    setTimeout(function () { el.classList.remove('is-flash'); }, 2400);
  }
  function cpqJob(opt) { return ((cpq.data && cpq.data.jobs) || []).filter(function (j) { return j.option === opt; })[0]; }
  $('cpqList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]'); if (!b || !$('cpqList').contains(b)) return;
    var r = b.closest('.cpq-row'), a = b.getAttribute('data-a');
    if (a === 'review') return cpqReview(r.getAttribute('data-req'), b);
    if (a === 'mkbill') return cpqBills([cpqJob(r.getAttribute('data-opt'))], b);
    if (a === 'open') return cpqOpenCreator(r.getAttribute('data-creator'));
    if (a === 'bukku') return cpqOpenBill(r.getAttribute('data-creator'), b.getAttribute('data-num'));
  });
  ['cpqFind', 'cpqClient', 'cpqCampaign', 'cpqCur'].forEach(function (id) {
    var last = null;
    ['input', 'change'].forEach(function (ev) { $(id).addEventListener(ev, function () {
      var v = $(id).value; if (v === last) return; last = v; paintQueue();
      if (id === 'cpqCur' && cpq.data && cpq.data.pay) cpqOwed();
    }); });
  });
  $('cpqRead').addEventListener('click', function () { cpqReadAll($('cpqRead')); });
  $('cpqBills').addEventListener('click', function () {
    var g = cpqGroups(cpq.data || {});
    cpqBills(g.ready.filter(function (j) { return cpqMatch(j) && cpqBillable(j) && j.fee && Number(j.fee.amount) > 0; }), $('cpqBills'));
  });
  function cpqOpenCreator(id) {
    crRec.id = id; crRec.pane = 'payment';
    showTab('roster');
  }
  function cpqOpenBill(creator, num) {
    var tab = window.open('', '_blank');
    db.functions.invoke('bukku-sync', { body: { action: 'billlink', creator: creator, number: num } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? Object.assign({}, r.data || {}, { error: code }) : (r.data || { error: 'failed' }); });
    }).then(function (x) {
      if (x.url) { if (tab) tab.location.href = x.url; else window.open(x.url, '_blank', 'noopener'); return; }
      if (tab) tab.close();
      cpqSaid('Bill ' + num + ' could not be opened in Bukku. Read the bills from Bukku, then try again.', 'err');
    }).catch(function () { if (tab) tab.close(); });
  }
  /* Read from Bukku for every creator the queue holds who is linked, one
     after another, then the queue read again. */
  function cpqReadAll(btn) {
    var ids = [];
    ((cpq.data && cpq.data.jobs) || []).forEach(function (j) { if (j.linked && ids.indexOf(j.creator) < 0 && (!j.bill || j.bill.status !== 'paid')) ids.push(j.creator); });
    if (!ids.length) { loadQueue(); cpqSaid('No bills to read from Bukku.', ''); return; }
    btn.disabled = true;
    var failed = 0, n = 0;
    cpqSaid('Reading from Bukku: 0 of ' + ids.length + '.', '');
    ids.reduce(function (p, id) {
      return p.then(function () {
        return db.functions.invoke('bukku-sync', { body: { action: 'bills', creator: id } }).then(function (r) {
          return window.ADspaceAPI.fnRefusal(r).then(function (code) { if (code || !r.data || r.data.error) failed++; });
        }).catch(function () { failed++; }).then(function () { n++; cpqSaid('Reading from Bukku: ' + n + ' of ' + ids.length + '.', ''); });
      });
    }, Promise.resolve()).then(function () {
      btn.disabled = false;
      cpqSaid(failed ? 'Read ' + (ids.length - failed) + ' of ' + ids.length + ' creators. Bukku could not be read for ' + failed + (failed === 1 ? ' creator' : ' creators') + '. Please try again.' : 'Read from Bukku.', failed ? 'err' : 'ok');
      loadQueue();
    });
  }
  /* Create bill, one booking or several, as the creator's page does. */
  function cpqBills(list, btn) {
    list = list.filter(Boolean);
    if (!list.length) return;
    var one = list.length === 1, j1 = list[0], field, body;
    if (one) {
      field = { name: 'fee', label: 'Amount' + (j1.currency === 'SGD' ? ' (S$)' : ' (' + AGENCY.currency_sign + ')'), type: 'text', value: j1.fee ? Number(j1.fee.amount).toFixed(2) : '', required: true };
      body = 'The bill for ' + j1.job + ' will be created in Bukku as a draft on ' + j1.name + '\'s supplier contact, with its Job reference. Post it in Bukku, then read it from Bukku.';
    } else {
      var sums = {};
      list.forEach(function (j) { var k = j.fee.currency || AGENCY.currency; sums[k] = (sums[k] || 0) + Number(j.fee.amount); });
      body = list.length + ' bills totalling ' + Object.keys(sums).map(function (k) { return billMoney(Math.round(sums[k] * 100) / 100, k); }).join(' and ') +
        ' will be created in Bukku as drafts, each on its creator\'s supplier contact with its Job reference. Post them in Bukku, then read them from Bukku.';
    }
    window.ADspaceConfirm.ask({ title: one ? 'Create bill in Bukku?' : 'Create ' + list.length + ' bills in Bukku?', go: one ? 'Create bill' : 'Create ' + list.length + ' bills',
      opener: btn, body: body, field: field, wait: one,
      check: one ? function (v) { var n = feeIn(v.fee); return n != null && n > 0 && feeOk(n) ? '' : JOB_SAID['bad-amount']; } : undefined }, function (v) {
      var first = Promise.resolve('');
      if (one) {
        var amt = feeIn(v && v.fee);
        if (amt !== (j1.fee ? Number(j1.fee.amount) : null))
          first = db.rpc('creator_fee_set', { p_option: j1.option, p_amount: amt }).then(function (r) {
            var x = r.data || {};
            if (r.error) return r.error.message;
            return x.error ? (JOB_SAID[x.error] || x.error) : '';
          });
      }
      return first.then(function (msg) {
        if (msg) return msg;
        if (btn) btn.disabled = true;
        cpqSaid(one ? '' : 'Creating bills: 0 of ' + list.length + '.', '');
        billRun(list, function (n) { if (!one) cpqSaid('Creating bills: ' + n + ' of ' + list.length + '.', ''); }).then(function (out) {
          if (btn) btn.disabled = false;
          cpqSaid(billRunWords(out, one), out.refused.length || out.unsure.length ? 'err' : out.unread ? 'warn' : 'ok');
          loadQueue();
        });
        return '';
      });
    });
  }
  /* Review: the set waiting, read whole where the reader may, with Approve
     and Decline at Creator payments Work (`creator_pay_decide`). */
  var cpqReq = null;
  function cpqReview(reqId, btn) {
    var r = ((cpq.data && cpq.data.review) || []).filter(function (x) { return x.id === reqId; })[0];
    if (!r) return;
    cpqReq = { id: reqId, creator: r.creator, name: r.name };
    $('cpqSheetTitle').textContent = r.name || 'Payment details';
    var sw = cpqWhen(r.created_at);
    $('cpqSheetSub').textContent = r.ref + ' · Submitted ' + (/^(Today|Yesterday)$/.test(sw) ? sw.toLowerCase() : sw);
    UI.skeleton($('cpqSheetBody'), 3);
    var work = !!(cpq.data && cpq.data.work);
    $('cpqApprove').hidden = !work; $('cpqDecline').hidden = !work;
    window.ADspaceSheet.show($('cpqSheet'), { opener: btn });
    db.rpc('creator_pay_list', { p_creator: r.creator }).then(function (x) {
      /* Another request opened meanwhile: this answer is not its. */
      if (!cpqReq || cpqReq.id !== reqId) return;
      var d = x.data || {};
      if (x.error || d.error) { UI.failLine($('cpqSheetBody'), 'The payment details', (x.error && x.error.message) || PAY_SAID[d.error] || d.error, function () { cpqReview(reqId); }); return; }
      var rows = (d.rows || []).filter(function (y) { return y.status !== 'withdrawn'; });
      var cur = rows.filter(function (y) { return y.id === reqId; })[0];
      var was = rows.filter(function (y) { return y.status === 'approved'; })[0];
      if (!cur) { $('cpqSheetBody').innerHTML = '<p class="emptyline">These details no longer exist.</p>'; return; }
      var fact = function (k, v, chg) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + (chg ? ' <span class="chip">Changed</span>' : '') + '</dd></div>' : ''; };
      var how = function (y) { return window.ADspaceWords.bank(y.method_word) + ' ending ' + y.account_end; };
      var acct = ({ bank: 'Account no.', duitnow: 'DuitNow ID', paynow: 'PayNow ID', tng: 'Touch ’n Go eWallet number' })[cur.method] || 'Account';
      var jobs = ((cpq.data && cpq.data.jobs) || []).filter(function (j) { return j.creator === r.creator && !j.bill; });
      $('cpqSheetBody').innerHTML =
        ((cur.changes || []).length ? '<section class="fsec"><dl class="ovfacts"><div><dt>Changes</dt><dd>' +
          cur.changes.map(esc).join('<br>') + '</dd></div></dl></section>' : '') +
        '<section class="fsec"><h4 class="fsec-h">Billing</h4><dl class="ovfacts">' +
          fact('Billing as', PAY_KIND[cur.bill_kind]) +
          fact(cur.bill_kind === 'brn' ? 'Business Registration No.' : cur.bill_kind === 'passport' ? 'Passport No.' : 'NRIC No.', (cur.bill_kind === 'brn' || cur.bill_kind === 'passport' ? cur.id_no : window.ADspaceWords.nric(cur.id_no || '')) || 'Ending ' + cur.id_end) +
          fact('Legal name', cur.legal_name, was && was.legal_name !== cur.legal_name) +
          fact('TIN', cur.tin) + fact('Billing address', cur.address, was && was.address !== cur.address) + '</dl></section>' +
        '<section class="fsec"><h4 class="fsec-h">Payment</h4><dl class="ovfacts">' +
          fact('Currency', cur.currency, was && was.currency !== cur.currency) +
          fact('Method', window.ADspaceWords.bank(cur.method_word), was && how(was) !== how(cur)) +
          (was && how(was) !== how(cur) ? fact('Before', how(was)) : '') +
          fact(acct, cur.account || 'Ending ' + cur.account_end) +
          fact('Account holder', cur.payee) + '</dl></section>' +
        '<section class="fsec"><h4 class="fsec-h">Contact</h4><dl class="ovfacts">' + fact('Email', cur.email) + fact('WhatsApp', window.ADspaceAPI.phoneWord(cur.whatsapp)) + '</dl></section>' +
        (jobs.length ? '<section class="fsec"><h4 class="fsec-h">Bookings waiting on these details</h4><dl class="ovfacts">' +
          jobs.map(function (j) { return '<div><dt class="cpq-mono">' + esc(j.job) + '</dt><dd>' + esc(j.campaign + (j.posted_on ? ' · Posted ' + cpqDay(j.posted_on) : '')) + '</dd></div>'; }).join('') + '</dl></section>' : '') +
        (work && autoMailOff(r.name || 'The creator', 'the approval') ? '<p class="msg warn">' + esc(autoMailOff(r.name || 'The creator', 'the approval')) + '</p>' : '') +
        '<p class="msg" id="cpqSheetMsg" role="status"></p>';
    }).catch(function (e) { UI.failLine($('cpqSheetBody'), 'The payment details', e.message, function () { cpqReview(reqId); }); });
  }
  /* Approving sends the creator an automatic email (Details approved): while
     Automatic emails or the portal's Email is off, the approval still
     stands, and the sheet says first that no email will go (SEND SWITCHES,
     2026-11-21). */
  function autoMailOff(name, what) {
    var A = window.ADspaceAdmin, o = A && A.autoOff ? A.autoOff('email') : null;
    return o && o.off ? window.ADspaceWords.line.autoMailOff(name, what, o.portal) : '';
  }
  function cpqDecide(ok, note) {
    var q = cpqReq; if (!q) return Promise.resolve('');
    return db.rpc('creator_pay_decide', { p_id: q.id, p_ok: ok, p_note: note || null }).then(function (r) {
      var d = r.data || {};
      if (r.error) return r.error.message;
      if (d.error) return PAY_SAID[d.error] || d.error;
      window.ADspaceSheet.close();
      cpqSaid((q.name || 'The creator') + (ok ? '’s details are approved.' : '’s details are declined.'), 'ok');
      reloadPayStates();
      loadQueue();
      return '';
    });
  }
  $('cpqApprove').addEventListener('click', function () {
    var b = this; b.disabled = true;
    cpqDecide(true).then(function (said) {
      b.disabled = false;
      if (said) { var m = $('cpqSheetMsg'); if (m) { m.textContent = said; m.className = 'msg err'; } }
    });
  });
  $('cpqDecline').addEventListener('click', function () {
    window.ADspaceConfirm.ask({ title: 'Decline payment details?', go: 'Decline', wait: true, opener: $('cpqDecline'),
      body: 'The creator will see the reason and be asked to submit their details again.',
      field: { name: 'note', label: 'Reason', rows: 3, maxlength: 300 } }, function (v) {
      return cpqDecide(false, String((v && v.note) || v || '').trim());
    });
  });
  ['cpqCancel', 'cpqSheetClose'].forEach(function (id) { $(id).addEventListener('click', function () { window.ADspaceSheet.close(); }); });
  try { var cpqKept = localStorage.getItem('adspace-cpq-period'); if (CPQ_PERIODS.some(function (p) { return p[0] === cpqKept; })) cpqPeriod = cpqKept; } catch (e) {}

  /* A creators list ⋯ hangs off a table row, so it is placed on the viewport
     rather than inside the row that would clip it. */
  function rowMenu(row) {
    var btn = row.querySelector('[data-a="menu"]'), menu = row.querySelector('[data-menu]');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(btn, menu);
    });
  }

  // ---- Profile link rows --------------------------------------------------
  // Two forms build these: the creators list's, and the one inside a campaign. Each
  // names its own rows, name field and warning line.
  var ROSTER_CTX = { rows: 'profRows',   name: 'crName', warn: 'dupeWarn' };
  var NC_CTX     = { rows: 'ncProfRows', name: 'ncName', warn: 'ncDupe' };

  function profRow(p, ctx) {
    var row = document.createElement('div');
    row.className = 'profrow';
    row.innerHTML =
      '<input class="input prof-url" aria-label="Profile link" placeholder="https://www.xiaohongshu.com/user/profile/…">' +
      '<span class="prof-read muted"></span>' +
      '<button class="iconbtn is-danger" type="button" title="Remove" aria-label="Remove">' +
      window.ADspaceIcons.glyph('trash') + '</button>';
    var input = row.querySelector('.prof-url');
    var read = row.querySelector('.prof-read');
    if (p) input.value = p.url;
    function reflect() {
      var got = readProfile(input.value);
      if (!input.value.trim()) { read.textContent = ''; read.className = 'prof-read muted'; }
      else if (!got) { read.textContent = 'Not a recognised profile link'; read.className = 'prof-read err'; }
      else if (!got.handle) { read.textContent = platWord(got.platform) + ' · short link'; read.className = 'prof-read muted'; }
      else { read.textContent = platWord(got.platform) + ' · ' + got.handle; read.className = 'prof-read ok'; }
      warnDupes(ctx);
      if (ctx === NC_CTX) tickFromLinks();
    }
    input.addEventListener('input', reflect);
    row.querySelector('.iconbtn').addEventListener('click', function () { row.remove(); warnDupes(ctx); });
    reflect();
    return row;
  }

  function profValues(ctx) {
    return Array.prototype.slice.call(document.querySelectorAll('#' + ctx.rows + ' .prof-url'))
      .map(function (i) { return readProfile(i.value); })
      .filter(Boolean);
  }

  /* One name, whatever whitespace was typed around or inside it. A name is
     read, not parsed, so two rows a reader cannot tell apart are two rows
     nobody can work with: `SteveCN ` looks exactly like `SteveCN` on every
     screen in this portal and in every message about them. Both ends are
     trimmed, every run of whitespace inside collapses to one space, and the
     comparison ignores case — the name itself is stored as typed, because
     capitals are the creator's own. */
  function nameKey(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  /* Who already holds this name, if anybody. `skip` is the creator being
     edited, who cannot be a duplicate of themselves. */
  function nameHolder(value, skip) {
    var k = nameKey(value);
    if (!k) return null;
    return state.creators.filter(function (c) {
      return (!skip || c.id !== skip.id) && nameKey(c.name) === k;
    })[0] || null;
  }

  /* Before saving, say who else already owns one of these identities. The
     database refuses it outright; this is so the person finds out while they
     still have the form open. */
  function warnDupes(ctx) {
    var mine = profValues(ctx).filter(function (p) { return p.handle; });
    var hits = [];
    state.creators.forEach(function (c) {
      if (state.editing && c.id === state.editing.id) return;
      (c.creator_profiles || []).forEach(function (p) {
        if (!p.handle) return;
        mine.forEach(function (m) {
          if (p.platform === m.platform && String(p.handle).toLowerCase() === String(m.handle).toLowerCase()) {
            if (hits.indexOf(c.name) < 0) hits.push(c.name);
          }
        });
      });
    });
    /* The name is checked whether or not a profile link has been typed yet.
       It used to be reached only after one had, because an empty set of
       links returned early — so the commonest way to key somebody in twice
       (their name, and nothing else yet) was the one path that said nothing. */
    if (hits.length) {
      msg(ctx.warn, 'Already in the Creators List as ' + hits.join(', ') + '. Saving will be refused.', 'err');
      return;
    }
    /* The same name twice is a refusal, not a caution. `SteveCN`, `SteveCN `
       and `SteveCN  ` are one creator with three rows behind them, and the
       difference that makes them three is invisible on the screen: nobody
       can see a trailing space, so nobody can see why the list holds two of
       somebody. The key trims both ends and collapses every run of
       whitespace to one, so what is compared is what a person reads. */
    var held = nameHolder($(ctx.name).value, state.editing);
    if (held) {
      msg(ctx.warn, 'Already in the Creators List as ' + held.name + '. Saving will be refused.', 'err');
      return;
    }
    // Nothing identical. Names close enough to be worth a second look.
    var name = ($(ctx.name).value || '').trim().toLowerCase().replace(/[^a-z0-9一-鿿]/g, '');
    if (name.length > 1) {
      var near = state.creators.filter(function (c) {
        if (state.editing && c.id === state.editing.id) return false;
        var o = c.name.toLowerCase().replace(/[^a-z0-9一-鿿]/g, '');
        return o && (o.indexOf(name) > -1 || name.indexOf(o) > -1);
      }).map(function (c) { return c.name; });
      if (near.length) {
        msg(ctx.warn, 'Similar name already in the Creators List: ' + near.join(', ') + '.', 'warn');
        return;
      }
    }
    msg(ctx.warn, '');
  }

  var rosterDraft = keepDraft('addCreatorBox', ['crName', 'crRate', 'crNotes'], {
    get: function () {
      return { links: Array.prototype.slice.call(document.querySelectorAll('#profRows .prof-url'))
        .map(function (i) { return i.value; }) };
    },
    set: function (x) {
      var rows = $('profRows'); rows.innerHTML = '';
      (x.links && x.links.length ? x.links : ['']).forEach(function (u) {
        rows.appendChild(profRow(u ? { url: u } : null, ROSTER_CTX));
      });
    }
  });
  rosterDraft.restore = function () {
    var d = rosterDraft.read();
    if (!d || !d.open) return;
    var editing = d.meta && d.meta.editing
      ? state.creators.filter(function (c) { return c.id === d.meta.editing; })[0] : null;
    openCreator(editing || null, true, Boolean(d.meta && d.meta.links));
    rosterDraft.fill(d);
    warnDupes(ROSTER_CTX);
  };
  document.addEventListener('input', function (e) {
    if (e.target.closest && e.target.closest('#profRows')) rosterDraft.save();
  });

  /* New creator asks a name, a rate and the links; Edit links on a
     creator's page opens the same sheet on its links alone (2026-11-10),
     the rest held as it is. */
  function openCreator(c, restoring, linksOnly) {
    state.editing = c || null;
    var links = Boolean(c && linksOnly);
    $('addCreatorBox').classList.toggle('is-links', links);
    $('creatorFormTitle').textContent = links ? 'Edit links' : c ? 'Edit creator' : 'New creator';
    $('saveCreator').textContent = c ? 'Save' : 'Create';
    $('crName').value = c ? c.name : '';
    $('crRate').value = c && c.client_rate != null ? c.client_rate : '';
    $('crWhatsapp').value = (c && c.whatsapp) || '';
    $('crNotes').value = c ? (c.notes || '') : '';
    var rows = $('profRows');
    rows.innerHTML = '';
    var ps = (c && c.creator_profiles) || [];
    if (!ps.length) rows.appendChild(profRow(null, ROSTER_CTX));
    else ps.forEach(function (p) { rows.appendChild(profRow(p, ROSTER_CTX)); });
    msg('creatorMsg', ''); msg('dupeWarn', '');
    $('addCreatorBox').hidden = false;
    if (!restoring) rosterDraft.note({ editing: c ? c.id : null, links: links });
    /* Nothing is focused when the form opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the
       form, and the first field is rarely the one somebody came to change. */
  }

  /* The code reads in two groups of four, because it is meant to be read down
     a phone. The stored value has no dash in it, and the page strips whatever
     a creator types, so the grouping is presentation and nothing depends on
     it. */
  function prettyCode(c) {
    var v = String(c || '');
    return v.length === 8 ? v.slice(0, 4) + '-' + v.slice(4) : v;
  }
  /* Sent as the short link ({link host}/p/{code}, 2026-10-13), so a chat
     app's preview names the booking's campaign and brand. */
  function creatorLink(c) {
    var long = location.origin + '/creator/?k=' + encodeURIComponent(c || '');
    return bridge.shortLink ? bridge.shortLink('creator', c, long) : long;
  }
  /* Reset link (the creator's page ⋯) is how a code forwarded to the wrong
     person is taken back, so it asks first: the creator's old link stops
     working and they have to be sent the new one. */
  function resetCode(c, opener) {
    window.ADspaceConfirm.ask({
      title: 'Reset link?',
      body: c.name + '\'s current link will stop working immediately. Send the new link to ' + c.name + '.',
      go: 'Reset link',
      tone: 'warn',
      opener: opener || null
    }, function () {
      db.rpc('reset_creator_code', { p_creator: c.id }).then(function (r) {
        var d = r.data || {};
        if (r.error) { crMsg(r.error.message, 'err'); return; }
        if (d.error) { crMsg(d.error === 'not-allowed' ? 'You do not have permission to reset this link. Please ask an admin.' : 'Not reset. The database refused the request.', 'err'); return; }
        c.access_code = (r.data && r.data.code) || '';
        log('creator.code', { name: c.name, creator: c.id }, '');
        loadRoster(function () { crMsg('Link reset. Send the new link to ' + c.name + '.', 'ok'); });
      });
    });
  }

  /* The sheet opens over the list and hands it straight back, so comparing
     one creator against the rest never costs the page you were reading. */
  var creatorOpener = null;
  function shutCreatorSheet() {
    $('addCreatorBox').hidden = true;
    state.editing = null;
    rosterDraft.clear();
    if (creatorOpener && document.body.contains(creatorOpener)) creatorOpener.focus();
    creatorOpener = null;
  }
  $('creatorSheetClose').addEventListener('click', shutCreatorSheet);
  $('addCreatorBox').addEventListener('click', function (e) {
    if (e.target === this) shutCreatorSheet();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('addCreatorBox').hidden) shutCreatorSheet();
  });
  $('showAddCreator').addEventListener('click', function () {
    creatorOpener = this;
    openCreator(null);
  });
  $('cancelAddCreator').addEventListener('click', function () {
    shutCreatorSheet();
  });
  $('addProfRow').addEventListener('click', function () { $('profRows').appendChild(profRow(null, ROSTER_CTX)); });
  $('rosterSearch').addEventListener('input', paintRoster);
  $('rosterPlatform').addEventListener('change', paintRoster);
  $('rosterPay').addEventListener('change', paintRoster);
  $('crName').addEventListener('input', function () { warnDupes(ROSTER_CTX); });

  $('saveCreator').addEventListener('click', function () {
    /* Stored the way it is compared: the spaces at the ends and the double
       space in the middle are not part of anybody's name, and keeping them
       is what lets the same creator be keyed in twice. */
    var name = ($('crName').value || '').replace(/\s+/g, ' ').trim();
    if (!name) { msg('creatorMsg', 'Enter a name.', 'err'); return; }
    var held = nameHolder(name, state.editing);
    if (held) {
      msg('creatorMsg', held.name + ' is already in the Creators List.', 'err');
      $('crName').focus();
      return;
    }

    var raw = Array.prototype.slice.call(document.querySelectorAll('#profRows .prof-url'))
      .map(function (i) { return i.value.trim(); }).filter(Boolean);
    var bad = raw.filter(function (u) { return !readProfile(u); });
    if (bad.length) {
      msg('creatorMsg', 'Unrecognised profile links: ' + bad.join(', '), 'err');
      return;
    }

    var body = {
      name: name,
      client_rate: $('crRate').value ? Number($('crRate').value) : null,
      notes: ($('crNotes').value || '').trim() || null,
      whatsapp: ($('crWhatsapp').value || '').trim() || null,
      created_by: who() || null
    };

    /* The links go through the same function the creator's own page uses
       (`creator_save_profiles`): one reader decides what a link is, a
       profile another creator holds is refused, and every change is filed
       with the set before it, which is what Link history restores. */
    var ed = state.editing;
    var fieldsMoved = !ed || ed.name !== body.name || (ed.client_rate == null ? null : Number(ed.client_rate)) !== body.client_rate ||
      (ed.notes || null) !== body.notes || (ed.whatsapp || null) !== body.whatsapp;
    var done = function (id, created) {
      db.rpc('creator_save_profiles', { p_creator: id, p_profiles: raw }).then(function (res) {
        var d = (res && res.data) || {};
        if (res.error || d.error) {
          var why = res.error ? res.error.message
            : d.error === 'taken' ? 'This profile belongs to another creator: ' + (d.url || '')
            : d.error === 'unrecognised' ? 'Not a profile link: ' + (d.url || '')
            : d.error === 'denied' ? 'Not saved. You do not have permission to change profile links. Please ask an admin.'
            : 'Not saved. The database refused the request.';
          msg('creatorMsg', why, 'err');
          return;
        }
        if (created) log('creator.added', { name: name, creator: id }, '');
        else if (fieldsMoved) log('creator.updated', { name: name, creator: id }, '');
        shutCreatorSheet();
        /* A new creator opens on their own page (2026-11-10). */
        if (created) { crRec.id = id; crRec.pane = 'overview'; pushUrl(); }
        loadRoster();
      });
    };

    if (state.editing) {
      db.from('creators').update(body).eq('id', state.editing.id).select('id').then(function (r) {
        if (r.error) { msg('creatorMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('creatorMsg', 'Not saved. The database refused the request.', 'err'); return; }
        done(state.editing.id, false);
      });
    } else {
      db.from('creators').insert(body).select().single().then(function (r) {
        if (r.error) { msg('creatorMsg', r.error.message, 'err'); return; }
        done(r.data.id, true);
      });
    }
  });

  /* A permanent delete is named Delete and takes the name typed back; Set
     inactive is the everyday way out. A refused delete (204 with nothing
     removed) is named, never filed (audit, 2026-10-03). */
  function removeCreator(c) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: c.name + ' leaves the Creators List. Campaigns they have already run '
          + 'are kept. To stop booking them and keep their details, set them '
          + 'inactive instead. This cannot be undone.',
      go: 'Delete',
      tone: 'danger',
      field: {
        label: 'Type the creator\'s name to confirm',
        placeholder: c.name,
        match: c.name,
        need: 'Type the creator\'s name to confirm.',
        mismatch: 'That is not this creator\'s name.'
      }
    }, function () {
      db.from('creators').delete().eq('id', c.id).select('id').then(function (r) {
        if (!r.error && !(r.data || []).length) r.error = { message: 'Not deleted. The database refused the request.' };
        if (r.error) {
          /* The refusal is a line on the page, not a browser alert: it names a
             way forward (set them inactive) and that is something to read, not
             something to dismiss. */
          window.ADspaceConfirm.ask({
            title: 'Not deleted',
            body: /foreign key|violates/i.test(r.error.message)
              ? c.name + ' has been offered in a campaign and cannot be deleted. '
                + 'Set them inactive instead.'
              : r.error.message,
            go: 'Close',
            cancel: false
          });
          return;
        }
        log('creator.removed', { name: c.name, creator: c.id }, '');
        if (crRec.id === c.id) { crRec.id = null; setUrl(); crView(); msg('rosterMsgLine', c.name + ' was deleted.', 'ok'); }
        loadRoster();
      });
    });
  }

  // ---- Campaigns ----------------------------------------------------------
  /* Only an active client can be proposed to, and the list of those is the
     CRM's. A campaign never creates a company; if the client is not on this
     list, they are not active yet and the CRM says why. */
  /* The same list, the same rule, as the client record's Person in charge: the
     team is chosen from, never typed, and a name already on a campaign that has
     since left the team stays as its own option rather than being cleared by
     the next save. The option is the colleague's id, the name only what it
     reads (restructure release 2, 2026-11-28). */
  function peopleSelect(el, team, current, currentName) {
    if (!el) return;
    var keep = current != null ? current : el.value;
    var list = window.ADspaceAdmin.pickFrom(team, state.offerIds, keep).slice().sort(F.byStaff);
    if (keep && !list.some(function (m) { return m.id === keep; })) list.push({ id: keep, name: currentName || 'Former colleague' });
    el.innerHTML = '<option value="">Unassigned</option>' +
      list.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(F.named(m.staff_code, m.name)) + '</option>'; }).join('');
    el.value = keep || '';
  }

  function loadTeam(then) {
    /* Who the owner picker offers: those who may work Creators (2026-11-24). */
    window.ADspaceAdmin.pickable('campaigns').then(function (ids) { state.offerIds = ids; });
    db.from('team_members').select('id, name, staff_code').eq('active', true).order('name').then(function (r) {
      /* A system account (2026-10-08) never runs a campaign. */
      var S = window.ADspaceAdmin;
      state.team = S && S.choosable ? S.choosable(r.data) : (r.data || []);
      if (then) then();
    }, function () { if (then) then(); });
  }

  function loadClients(then) {
    // The form needs both lists, and the team is small, so they travel together
    // rather than leaving four call sites to remember the second one.
    var inner = then;
    then = function () { loadTeam(inner); };
    db.from('clients').select('id, name, market, bill_sgd, client_code').eq('stage', 'active').order('name')
      .then(function (r) {
        state.clients = ((r.data) || []).sort(F.byClient);
        var sel = $('campClient');
        var keep = sel.value;
        sel.innerHTML = '<option value="">Choose a client…</option>' +
          state.clients.map(function (c) {
            return '<option value="' + esc(c.id) + '">' + esc(F.named(c.client_code, c.name)) +
              (MON.curOf(c) === 'SG' ? ' · S$' : '') + '</option>';
          }).join('');
        if (keep) sel.value = keep;
        /* One Active client is the one chosen (2026-10-20, CMP-8). */
        else if (state.clients.length === 1) sel.value = state.clients[0].id;
        $('campClientNone').hidden = state.clients.length > 0;
        if (then) then();
      });
  }

  var campFind = '', campSums = {}, campConf = {};

  function loadCampaigns() {
    var box = $('campCards');
    if (!state.campaigns) UI.skeleton(box, 3);
    window.ADspaceAPI.readPages(function () {
      return db.from('campaigns').select(CAMP_READ).order('created_at', { ascending: false }).order('id');
    }).then(function (r) {
        if (r.error) {
          state.campaigns = null;
          UI.failLine(box, 'Campaigns', r.error.message, loadCampaigns);
          return;
        }
        state.campaigns = r.data || [];
        // The amount on a card is what the client is charged: the rates of
        // everyone selected or booked, plus tax, in the client's currency.
        /* Every booking, a thousand at a time (2026-10-22, CMP-6): past a
           thousand a single read went short without a word. A refused or
           dropped read is said, never drawn as amounts left blank. */
        Promise.all([
          window.ADspaceAPI.readPages(function () {
            return db.from('campaign_options').select('id, campaign_id, state').order('id');
          }),
          window.ADspaceAPI.readPages(function () {
            return db.from('campaign_confirmations').select('id, campaign_id, created_at, kind').eq('kind', 'client').order('id');
          }),
          readRates(null)
        ]).then(function (a) {
          var q = a[0], k = a[1], rt = a[2];
          if (q.error || k.error || rt.failed) {
            UI.failLine(box, 'Campaign amounts', q.error || k.error ? (q.error || k.error).message : '', loadCampaigns);
            return;
          }
          /* Below `campaigns.rate` the amounts are withheld: no column of
             figures, never a dash read as nothing charged. */
          campSums = { withheld: !rt.rates }; campBooked = {};
          (q.data || []).forEach(function (o) {
            if (BOOKED.indexOf(o.state) > -1) campBooked[o.campaign_id] = (campBooked[o.campaign_id] || 0) + 1;
            if (!rt.rates || CHARGED.indexOf(o.state) < 0) return;
            campSums[o.campaign_id] = (campSums[o.campaign_id] || 0) + Number(rt.rates[o.id] || 0);
          });
          var byCamp = {};
          ((k && k.data) || []).forEach(function (x) { (byCamp[x.campaign_id] = byCamp[x.campaign_id] || []).push(x); });
          campConf = {};
          Object.keys(byCamp).forEach(function (id) { campConf[id] = lastClientConfirm(byCamp[id]); });
          paintCampaigns();
        }).catch(function (e) { UI.failLine(box, 'Campaign amounts', (e && e.message) || String(e), loadCampaigns); });
      });
  }

  function campMatch(c) {
    if (!campFind) return true;
    var hay = (campName(c) + ' ' + ((c.clients || {}).name || '')).toLowerCase();
    return hay.indexOf(campFind) >= 0;
  }

  function paintCampaigns() {
    var box = $('campCards');
    var all = state.campaigns || [];
    var rows = all.filter(campMatch);
    var count = $('campCount');
    if (count) {
      count.textContent = !all.length ? ''
        : rows.length === all.length ? all.length + (all.length === 1 ? ' campaign' : ' campaigns')
        : rows.length + ' of ' + all.length;
    }
    box.innerHTML = '';
    if ($('campStages')) $('campStages').hidden = !all.length;
    if (!all.length) { box.innerHTML = '<div class="empty">No campaigns.</div>'; return; }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        campFind = '';
        if ($('campFind')) $('campFind').value = '';
        paintCampaigns();
      });
      return;
    }
    /* A tab a stage (2026-10-10, the user: the Work sections laid out
       alike), as Reports runs: Draft, Open, In production, Completed, each
       with its count, opening on the first that holds any; under it a card
       a month (the month the campaign was made, Malaysia time), newest
       first and open. A search looks through every stage. */
    var GRP = window.ADspaceGroup;
    var filtered = rows.length !== all.length;
    var byTab = {};
    CAMP_GROUPS.forEach(function (g) { byTab[g] = rows.filter(function (c) { return c.state === g; }); });
    if (!campTab || !byTab[campTab] || (filtered && !byTab[campTab].length)) {
      campTab = CAMP_GROUPS.filter(function (g) { return byTab[g].length; })[0] || CAMP_GROUPS[0];
    }
    var strip = $('campStages');
    strip.hidden = false;
    strip.innerHTML = CAMP_GROUPS.map(function (g) {
      var on = g === campTab, n = byTab[g].length;
      return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-tab="' + g + '" id="campStage-' + g + '"' +
        ' aria-selected="' + on + '" aria-controls="campCards" tabindex="' + (on ? 0 : -1) + '">' +
        '<span>' + esc(STATE_WORD[g] || g) + '</span><span class="tab-n"' + (n ? '' : ' hidden') + '>' + n + '</span></button>';
    }).join('');
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(strip);
    box.setAttribute('aria-labelledby', 'campStage-' + campTab);
    var mine = byTab[campTab];
    /* An empty list offers its way out, as Clients, Reports and Suppliers do
       (2026-11-03). */
    if (!mine.length) { UI.emptyLine(box, 'No campaigns.', mayWork() ? 'New campaign' : '', function () { $('showAddCamp').click(); }); return; }
    var monthOf = function (c) { return c.created_at ? ADspaceClock.day(c.created_at).slice(0, 7) : 'none'; };
    var MW = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
    var months = [];
    mine.forEach(function (c) { var k = monthOf(c); if (months.indexOf(k) < 0) months.push(k); });
    months.sort().reverse();
    months.forEach(function (k, i) {
      var inMonth = mine.filter(function (c) { return monthOf(c) === k; });
      box.appendChild(GRP.section({
        route: 'campaigns', key: campTab + ':' + k, name: k === 'none' ? 'No date' : MW[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4), count: inMonth.length,
        shut: !filtered && GRP.shut('campaigns', campTab + ':' + k, i > 0, months.length === 1),
        table: function () {
          /* The money column's heading is right aligned over the figures it
             names, but it is still an eyebrow: `.svc-rate` carries the row's
             own 13.5px and set the word AMOUNT three sizes above every other
             heading beside it. */
          var table = GRP.table('camp-row',
            ['Campaign', 'Client', 'Booked', { text: campSums.withheld ? '' : 'Amount', cls: 'is-end' }, { text: W.line.updated, cls: 'is-end' }, ''], 'crm-register');
          GRP.more(table, inMonth, 30, 'campaigns', function (c) { return campRow(c, campSums); });
          return table;
        }
      }));
    });
  }
  var campTab = '';
  (function () {
    var strip = $('campStages');
    if (!strip) return;
    strip.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.tab');
      if (b) { campTab = b.getAttribute('data-tab'); paintCampaigns(); }
    });
    strip.addEventListener('keydown', function (e) {
      var tabs = Array.prototype.slice.call(strip.querySelectorAll('.tab'));
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
      if (to === null || !tabs[to]) return;
      e.preventDefault();
      tabs[to].click();
      var again = strip.querySelectorAll('.tab')[to];
      if (again) again.focus();
    });
  })();

  /* Draft first, then the two live states, then what is finished: the order a
     campaign actually moves in, which is also the order somebody scans for
     what needs them. A state the vocabulary grows is added here. */
  var CAMP_GROUPS = ['draft', 'open', 'production', 'completed'];

  /* Creators booked a campaign, from the same read as the amounts: the list
     counts creators, never slots (2026-10-22, CMP-8). */
  var campBooked = {};
  function campRow(c, sums) {
    var booked = (campBooked[c.id] || 0) + ' of ' + (c.slots || 0);
    var cl = c.clients || {};
    var mk = MON.curOf(cl);
    var ap = cl.sst_applies == null ? true : cl.sst_applies;
    var sub = sums[c.id] || 0;
    var amount = sub ? MON.money2(sub + MON.taxOf(sub, mk, ap, campConf[c.id]), mk) : '';
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'crm-row camp-row';
    row.innerHTML =
      /* Led by the client's logo, as the campaign's record head is
         (2026-11-10). */
      '<span class="crm-c crm-c-name cl-lead">' + (window.ADspaceAdmin && window.ADspaceAdmin.clientMark
        ? window.ADspaceAdmin.clientMark(cl, c.client_id) : '') + '<span class="cl-who">' + esc(campName(c)) + '</span></span>' +
      '<span class="crm-c camp-c-client">' + esc(cl.name || '\u2014') + (window.ADspaceAdmin ? window.ADspaceAdmin.vicTag(c.client_id, true) : '') + '</span>' +
      '<span class="crm-c camp-c-slots">' + esc(booked) + '</span>' +
      /* A campaign nobody has been booked on yet has no amount, and the
         currency sign alone is a fragment that reads like a broken field:
         the cell's missing value is the mute dash. */
      '<span class="crm-c svc-rate">' + (amount ? esc(amount)
        : sums.withheld ? '' : '<span class="muted">\u2014</span>') + '</span>' +
      /* The tab above names the state, so the row says when the campaign
         last changed (2026-10-10), as a report row does. */
      '<span class="crm-c crm-c-stage camp-c-upd">' + esc(updWord(c.updated_at || c.created_at)) + '</span>' +
      /* The one line the phone gets under the name: the client and how many
         creators. The amount stands under the date at the right edge (the
         user, 2026-11-14). It may wrap between its parts, never inside one. */
      '<span class="crm-c crm-c-meta">' + W.parts([cl.name, booked + ' booked']) + '</span>' +
      '<span class="crm-c crm-c-go" aria-hidden="true">' + CHEV_R + '</span>';
    row.addEventListener('click', function () { openCampaign(c); });
    return row;
  }

  function updWord(ts) {
    if (!ts) return '\u2014';
    return niceDate(ADspaceClock.day(ts));
  }

  var CHEV_R = window.ADspaceIcons.glyph('chevron');

  if ($('campFind')) $('campFind').addEventListener('input', function () {
    campFind = this.value.trim().toLowerCase(); paintCampaigns();
  });
  // The states whose rate the client pays for.
  var CHARGED = ['shortlisted', 'confirmed', 'pending_visit', 'pending_draft',
                 'submitted', 'reviewing', 'changes', 'scheduled', 'posted', 'completed'];

  /* One vocabulary, from the file that holds it. This map, the one in crm.js
     and the one in words.js each said something different for `open`. */
  var STATE_WORD = W.en.campState;
  var FORMAT_WORD = {
    site_visit: 'Site visit', event: 'Event', seeding: 'Product seeding',
    tenant_trail: 'Tenant trail', teaser: 'Pre-launch teaser', always_on: 'Always-on review'
  };
  var editingCamp = null;

  /* One form for both. Editing prefills it from the campaign; the invoice
     shows without its fixed prefix because the field puts that back. */
  var campDraft = keepDraft('addCampBox',
    ['campClient', 'campTitle', 'campPurpose', 'campSlots', 'campDeadline', 'campFormat', 'campDeliverable', 'campOwner']);
  campDraft.restore = function () {
    var d = campDraft.read();
    if (!d || !d.open) return;
    var editId = d.meta && d.meta.editing;
    if (editId && !(state.campaign && state.campaign.id === editId)) return;   // belongs to another view
    loadClients(function () {
      openCampForm(editId ? state.campaign : null, true);
      campDraft.fill(d);
      campMonths(editId ? state.campaign : null);
    });
  };

  function openCampForm(c, restoring) {
    editingCamp = c || null;
    $('campFormTitle').textContent = c ? 'Edit campaign' : 'New campaign';
    $('addCamp').textContent = c ? 'Save' : 'Create';
    $('campClient').value = c ? (c.client_id || '') : ($('campClient').value || '');
    $('campTitle').value = c ? c.title : '';
    $('campPurpose').value = c ? (c.purpose || '') : '';
    $('campSlots').value = c ? c.slots : 10;
    $('campDeadline').value = c ? (c.deadline || '') : '';
    $('campFormat').value = c ? (c.push_format || 'site_visit') : 'site_visit';
    $('campDeliverable').value = c ? (c.deliverable || 'video') : 'video';
    $('campBackups').checked = c ? Boolean(c.backups_open) : false;
    /* A new campaign starts in the hands of whoever makes it (2026-10-01). */
    var self = bridge.me && bridge.me();
    peopleSelect($('campOwner'), state.team, c ? (c.owner_id || '') : ((self && self.id) || ''), c && c.owner);
    campMonths(c);
    msg('campMsg', '');
    window.ADspaceSheet.show($('addCampBox'), { opener: c ? $('campMenuBtn') : $('showAddCamp') });
    if (!restoring) campDraft.note({ editing: c ? c.id : null });
    /* Nothing is focused when the form opens: on a phone a field taking
       focus raises the keyboard and zooms the page past the rest of the
       form, and the first field is rarely the one somebody came to change. */
  }
  /* The client's content month in My Work, chosen by id (2026-11-28,
     restructure release 5): a new campaign prefilled with this month's,
     else None; drawn for a reader who may see My Work and a client with
     months. A month cancelled is offered only to the campaign holding it. */
  var campMonthFor = null;
  function campMonths(c) {
    var row = $('campMonthRow'), sel = $('campMonth'), cid = $('campClient').value;
    var keep = c && c.client_id === cid ? (c.engagement_id || '') : null;
    row.hidden = true;
    sel.innerHTML = '';
    campMonthFor = cid || null;
    if (!cid || !mayPart('ops', 'view')) return;
    db.from('ops_engagements').select('id, period, status').eq('client_id', cid).order('period', { ascending: false }).then(function (r) {
      if (r.error || campMonthFor !== cid) return;
      var list = (r.data || []).filter(function (e) { return e.status !== 'cancelled' || e.id === keep; });
      if (!list.length) return;
      var now = window.ADspaceClock.today().slice(0, 7), mine = list.filter(function (e) { return e.period === now; })[0];
      sel.innerHTML = '<option value="">Ad hoc</option>' + list.map(function (e) {
        return '<option value="' + esc(e.id) + '">' + esc(window.ADspaceClock.month(e.period + '-01')) + '</option>';
      }).join('');
      sel.value = keep != null ? keep : (mine ? mine.id : '');
      row.hidden = false;
    }).catch(function () {});
  }
  function campMonthOf(c) {
    if ($('campMonthRow').hidden) return c && c.client_id === $('campClient').value ? (c.engagement_id || null) : null;
    return $('campMonth').value || null;
  }
  $('campClient').addEventListener('change', function () { campMonths(editingCamp); });
  function parkCampForm() { if (!$('addCampBox').hidden) window.ADspaceSheet.close(); $('addCampBox').hidden = true; }
  function shutCampForm() { parkCampForm(); editingCamp = null; campDraft.clear(); }

  $('showAddCamp').addEventListener('click', function () {
    loadClients(function () { openCampForm(null); });
  });
  /* The record's ⋯, placed on the viewport like every other one: Edit, then
     Delete last; choosing either shuts the menu the item sits in. */
  (function () {
    var btn = $('campMenuBtn'), menu = $('campMenu');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(btn, menu);
    });
  })();
  $('campEdit').addEventListener('click', function () {
    shutMenus();
    loadClients(function () { openCampForm(state.campaign); });
  });
  $('cancelAddCamp').addEventListener('click', shutCampForm);
  $('campFormClose').addEventListener('click', shutCampForm);

  /* A campaign is found by its name on every screen that lists one, so a name
     that renders as nothing is a row nobody can pick out. One is live called
     `0`, which JavaScript reads as absent everywhere it is tested for, and the
     strings "null" and "undefined" arrive the same way from a form that was
     handed a value it did not have. The record is never renamed behind
     somebody's back: a row that already carries one is drawn under a stand in
     and stays editable, and a new one is refused at the door. */
  function badTitle(t) {
    var v = String(t == null ? '' : t).trim();
    return !v || v === '0' || v === 'null' || v === 'undefined';
  }
  function campName(c) {
    return badTitle(c && c.title) ? 'Untitled campaign' : String(c.title).trim();
  }

  /* What a campaign's own entry is filed under. The Activity pane reads
     `activity_log` by subject, and every per-creator event was written under
     the creator's name instead of the campaign's: a step moved, a shoot date
     changed, a fee corrected — none of it reached the pane, which showed the
     invoice and the lock and nothing else. The campaign is the subject and the
     creator is named in the detail, which is also how it reads in the global
     record. The pane reads the campaign's id (`logOf`), never this title. */
  function logSubject() {
    return (state.campaign && state.campaign.title) || '';
  }
  /* The line names its campaign by id as well (`activity_log.campaign_id`,
     2026-11-27), which is what the pane reads: a rename keeps its history. */
  function logOf() {
    var c = state.campaign;
    return c ? { name: c.title || '', campaign: c.id } : '';
  }

  $('addCamp').addEventListener('click', function () {
    var title = ($('campTitle').value || '').trim();
    var clientId = $('campClient').value;
    /* A refusal hands focus to the field it names, as js/sheet.js does
       after a failed save (2026-10-14, audit CAMP-8: focus stayed on Create). */
    function refuse(id, text) {
      msg('campMsg', text, 'err');
      var el = $(id);
      if (!el) return;
      if (window.ADspaceForm && window.ADspaceForm.reveal) window.ADspaceForm.reveal(el);
      el.setAttribute('aria-invalid', 'true');
      el.addEventListener('input', function clear() { el.removeAttribute('aria-invalid'); el.removeEventListener('input', clear); });
      el.focus();
    }
    if (!clientId) { refuse('campClient', 'Choose a client.'); return; }
    if (badTitle(title)) { refuse('campTitle', 'Enter a campaign name.'); return; }
    var slots = Number($('campSlots').value || 0);
    if (!slots || slots < 1) { refuse('campSlots', 'Enter 1 or more creators.'); return; }

    // A slot with a creator booked into it cannot be taken away by editing a
    // number. Free the booking first, then lower the count.
    if (editingCamp) {
      var booked = state.options.filter(isLive).length;
      if (slots < booked) {
        refuse('campSlots', booked + ' creators are already booked; the count cannot go below ' + booked + '.');
        return;
      }
    }

    if (editingCamp) saveCampaign(clientId, title, slots);
    else createCampaign(clientId, title, slots);
  });

  /* A write to a campaign holds to the copy it was read from and answers
     the new stamp, which the copy takes (review 2026-11-24: an Edit or a
     Publish left open put back what a colleague had changed since). */
  function writeCamp(c, patch, cols) {
    var q = db.from('campaigns').update(patch).eq('id', c.id);
    if (c.updated_at) q = q.eq('updated_at', c.updated_at);
    return q.select(cols || 'id, updated_at').then(function (r) {
      var row = r && !r.error && r.data && r.data[0];
      if (row && row.updated_at) c.updated_at = row.updated_at;
      return r;
    });
  }
  /* Refused as moved: the campaign is read again and drawn from what
     stands, said where the act was. */
  function staleCamp(c, box) {
    db.from('campaigns').select(CAMP_READ).eq('id', c.id).maybeSingle().then(function (r) {
      if (r.error || !r.data) { msg(box, 'This campaign no longer exists.', 'err'); return; }
      openCampaign(r.data);
      msg('campWorkMsg', window.ADspaceWords.line.stale, 'err');
    }).catch(function () { msg(box, 'Not saved. Please try again.', 'err'); });
  }
  function saveCampaign(clientId, title, slots) {
    var c = editingCamp;
    var all = {
      client_id: clientId, title: title,
      purpose: ($('campPurpose').value || '').trim() || null,
      slots: slots,
      deadline: $('campDeadline').value || null,
      push_format: $('campFormat').value,
      deliverable: $('campDeliverable').value,
      owner_id: $('campOwner').value || null,
      backups_open: $('campBackups').checked,
      engagement_id: campMonthOf(c)
    };
    /* Only what moved from the copy the sheet opened on is sent. */
    var patch = {};
    Object.keys(all).forEach(function (k) {
      if (String(all[k] == null ? '' : all[k]) !== String(c[k] == null ? '' : c[k])) patch[k] = all[k];
    });
    if (!Object.keys(patch).length) { shutCampForm(); return; }
    writeCamp(c, patch, CAMP_READ).then(function (r) {
      if (r.error && /slots-booked/.test((r.error.hint || '') + (r.error.message || ''))) {
        msg('campMsg', 'Not saved. The number of creators cannot be fewer than those already booked.', 'err'); return;
      }
      if (r.error) { msg('campMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { shutCampForm(); staleCamp(c, 'campWorkMsg'); return; }
      log('campaign.edited', { name: title, campaign: c.id }, slots + ' creators');
      shutCampForm();
      openCampaign(r.data[0]);
    }).catch(function () { msg('campMsg', 'Not saved. Please try again.', 'err'); });
  }

  function createCampaign(clientId, title, slots) {
    db.from('campaigns').insert({
      client_id: clientId, title: title,
      purpose: ($('campPurpose').value || '').trim() || null,
      slots: slots,
      deadline: $('campDeadline').value || null,
      push_format: $('campFormat').value,
      deliverable: $('campDeliverable').value,
      owner_id: $('campOwner').value || null,
      backups_open: $('campBackups').checked,
      engagement_id: campMonthOf(null),
      access_token: token(),
      // Stated rather than left to the column default. The object we go on to
      // work with is the one we sent, so it has to be complete on its own.
      state: 'draft',
      created_by: who() || null
    }).select(CAMP_READ).single().then(function (r) {
      if (r.error) { msg('campMsg', r.error.message, 'err'); return; }
      log('campaign.created', { name: title, campaign: r.data.id }, slots + ' creators');
      shutCampForm();
      openCampaign(r.data);
      /* A new campaign opens on Creators, where its next step (Add
         creators) is the blue one (2026-10-27, CMP-18). */
      showCampPane('creators');
      setUrl();
    });
  }

  /* Opening a campaign named somewhere other than its own list: the row is
     fetched by id with exactly the join `openCampaign` expects, and the tab
     moves with it, because the Creators List is a different tab and leaving
     it showing behind an open campaign is two routes on one screen. The
     select is the one the address handler already uses, so the record that
     arrives here and the record that arrives on a refresh are the same
     object. A campaign that has since been deleted says so rather than
     leaving a press that did nothing. */
  function openCampaignById(id, onFail) {
    if (!id) return;
    db.from('campaigns').select(CAMP_READ)
      .eq('id', id).single().then(function (r) {
        if (r.error || !r.data) {
          if (onFail) onFail(r.error && r.error.message);
          else window.ADspaceConfirm.ask({
            title: 'Not found',
            body: 'This campaign no longer exists.',
            go: 'Close', cancel: false
          });
          return;
        }
        state.tab = 'campaigns';
        Array.prototype.forEach.call(document.querySelectorAll('#campSectionTabs .tab'), function (b) {
          b.classList.toggle('is-on', b.getAttribute('data-tab') === 'campaigns');
        });
        $('rosterView').hidden = true;
        openCampaign(r.data);
      });
  }

  function campaignUrl(c) { return location.origin + '/creators/?k=' + c.access_token; }
  /* The address and Copy link give the short link ({link host}/c/{key},
     2026-10-13); Open is the page itself. */
  function campaignShare(c) { return bridge.shortLink ? bridge.shortLink('campaign', c.access_token, campaignUrl(c)) : campaignUrl(c); }

  var ncDraft = keepDraft('addOptionBox', ['ncName', 'ncRate'], {
    get: function () {
      return {
        links: Array.prototype.slice.call(document.querySelectorAll('#ncProfRows .prof-url'))
          .map(function (i) { return i.value; }),
        plats: readBoxes($('ncPlatforms'))
      };
    },
    set: function (x) {
      var rows = $('ncProfRows'); rows.innerHTML = '';
      (x.links && x.links.length ? x.links : ['']).forEach(function (u) {
        rows.appendChild(profRow(u ? { url: u } : null, NC_CTX));
      });
      $('ncPlatforms').innerHTML = platformBoxes(x.plats || []);
    }
  });
  ncDraft.restore = function () {
    var d = ncDraft.read();
    if (!d || !d.open || !(d.meta && state.campaign && d.meta.campaign === state.campaign.id)) return;
    openAddCreators(true);
    ncDraft.fill(d);
    ncDraft.save();
    /* A half typed creator comes back on the view it was typed in. */
    var typed = ($('ncName').value || '').trim() || ($('ncRate').value || '').trim() ||
      Array.prototype.some.call(document.querySelectorAll('#ncProfRows .prof-url'),
        function (i) { return (i.value || '').trim(); });
    if (typed) acTab('new');
    warnDupes(NC_CTX);
  };
  document.addEventListener('input', function (e) {
    if (e.target.closest && e.target.closest('#ncProfRows, #ncPlatforms')) ncDraft.save();
  });
  document.addEventListener('change', function (e) {
    if (e.target.closest && e.target.closest('#ncPlatforms')) ncDraft.save();
  });

  /* ---- The campaign as a command centre -------------------------------
     One campaign is a booking desk, a schedule, a set of deliverables, a
     conversation with the client and an invoice, and all five used to be one
     column: the invoice was above the creators, the results below them, and
     the dates lived inside each card. Seven panes, the pane in the address,
     and the one line that says what it is waiting on us for above them all. */
  var CPANES = ['overview', 'creators', 'schedule', 'client', 'finance', 'activity'];
  var campPane = 'overview';

  function campPaneFromUrl() {
    var t = new URLSearchParams(location.search).get('pane') || '';
    return CPANES.indexOf(t) >= 0 ? t : 'overview';
  }

  function gateCampTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('#campTabs [data-part]'), function (b) {
      b.hidden = !mayPart(b.getAttribute('data-part'), 'view');
    });
  }
  function showCampPane(key) {
    if (CPANES.indexOf(key) < 0) key = 'overview';
    if (key === 'activity' && !maySeeActivity()) key = 'overview';
    var tabOf = document.querySelector('#campTabs .tab[data-pane="' + key + '"]');
    if (tabOf && tabOf.hasAttribute('data-part') && !mayPart(tabOf.getAttribute('data-part'), 'view')) key = 'overview';
    campPane = key;
    /* Only the confirm line's way leaves on Selection, where Confirm is; a
       draft to review keeps its way there (2026-10-22, CMP-14). */
    if ($('campNextGo')) $('campNextGo').hidden = key === 'client' && $('campNextGo').hasAttribute('data-confirm');
    Array.prototype.forEach.call(document.querySelectorAll('#campTabs .tab'), function (b) {
      var on = b.getAttribute('data-pane') === key;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#campWork .rec-pane'), function (el) {
      el.hidden = el.getAttribute('data-pane') !== key;
    });
    if (key === 'finance') setOpen('invoiceToggle', 'invoiceBody', true);
    if (key === 'activity') loadCampLog();
  }

  gateCampTabs();
  Array.prototype.forEach.call(document.querySelectorAll('#campTabs .tab'), function (b) {
    if (b.hasAttribute('data-needs-activity')) b.hidden = !maySeeActivity();
    b.addEventListener('click', function () {
      if (b.getAttribute('data-pane') === campPane) return;
      showCampPane(b.getAttribute('data-pane'));
      pushUrl();
    });
  });
  window.addEventListener('popstate', function () {
    if ($('campWork').hidden) return;
    showCampPane(campPaneFromUrl());
  });

  /* One bulk-date panel, moved to whichever pane asked for it.
     It is markup inside the Creators pane, so Schedule's own Bulk dates
     forwarded the click and opened the form inside a pane nobody was looking
     at: the button appeared to do nothing, and the panel was waiting on the
     Creators tab when somebody next opened it. A second copy of the form would
     be two panels to keep in step, so the panel travels instead — the same
     move the Review Canvas makes with a card's own blocks. */
  function bulkOpen(btn) {
    var box = $('bulkBox');
    var head = btn && btn.closest ? btn.closest('.viewhead') : null;
    if (!box || !head) return;
    var moved = box.previousElementSibling !== head;
    if (moved) head.parentNode.insertBefore(box, head.nextSibling);
    // Moving it means somebody asked for it here; only a second press closes it.
    box.hidden = moved ? false : !box.hidden;
    if (!box.hidden && box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
  }
  if ($('schedBulk')) $('schedBulk').addEventListener('click', function () { bulkOpen(this); });

  function openCampaign(c, restoring) {
    // A repaint of the campaign already open keeps its panels as they are;
    // arriving at a campaign starts with them folded.
    var same = !!(state.campaign && state.campaign.id === c.id);
    state.campaign = c;
    /* A campaign opens at its top, never at the list's scroll. */
    if (!same && !restoring) window.ADspaceChrome.scrollTo(0);
    /* The tasks naming it are read again on arriving, not on every repaint. */
    if (!same) state.campTasks = null;
    Array.prototype.forEach.call(document.querySelectorAll('#campTabs [data-needs-activity]'), function (b) {
      b.hidden = !maySeeActivity();
    });
    gateCampTabs();
    parkCampForm();
    $('campListView').hidden = true;
    $('campWork').hidden = false;
    campStrip();
    $('campName').textContent = campName(c);
    // Not the form's input of the same name: this is the line under the title.
    $('campPurposeLine').textContent = c.purpose || '';
    $('campPurposeLine').hidden = !c.purpose;
    paintCampState(c);
    paintCampIdentity(c);
    /* The client and who owns the campaign are on the identity line and the
       due date is in Key dates, so none of the three is repeated here: a fact
       printed twice on one screen is the reader wondering which one is right.
       What is left is what the campaign is, which nothing else says. */
    $('campFacts').innerHTML = [
      ['Push format',       FORMAT_WORD[c.push_format] || c.push_format || ''],
      ['Deliverable',       c.deliverable === 'graphic' ? 'One graphic' : 'One video'],
      ['Creators',          c.slots ? String(c.slots) : ''],
      ['Backups',           c.backups_open ? 'Client may mark backups' : 'Not offered']
    ].filter(function (f) { return f[1] !== ''; }).map(function (f) {
      return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>';
    }).join('');
    $('campLink').value = campaignShare(c);
    $('campOpen').href = campaignUrl(c);

    if (!same) window.ADspaceAdmin.linkLock($('campLinkLock'), 'selection', c.id, Boolean(c.passcode), 'campaigns.campaigns');
    if (!same) setOpen('invoiceToggle', 'invoiceBody', false);
    /* The pane is read from the address before the address is written: a
       link to the Schedule lands on the Schedule (2026-10-27, CMP-17). */
    showCampPane(restoring ? campPaneFromUrl() : (same ? campPane : 'overview'));
    setUrl();
    // The invoice panel depends on who is confirmed, so it is painted once the
    // creators are in (paintOptions), never from the stale list.
    $('invoicePanel').hidden = true;
    msg('campWorkMsg', '');
    loadOptions();
    if (restoring) {
      campDraft.restore(); ncDraft.restore();
      /* A half typed creator lives in the Creators pane, so a restored draft
         brings its pane with it: the work was there and invisible otherwise. */
      if (!$('addOptionBox').hidden) { showCampPane('creators'); setUrl(); }
      restoreScroll();
    }
  }

  /* The state word and the one forward action are the same two things wherever
     the state moves, so they are painted in one place. Publishing is the
     forward move and carries the weight; unpublishing and reopening are
     warnings, drawn as such. */
  /* The campaign opens on who it is for. The mark is the client's own logo
     where we hold one and their initials where we do not, exactly as the
     client record draws it; `ADspaceState.initials` is the one copy of that
     reading, so "Doe & Carter" is DC on both screens or on neither. The disc
     stays light in both themes because a client's logo is their artwork. */
  function paintCampIdentity(c) {
    var mark = $('campMark');
    var cl = c.clients || {};
    if (mark) {
      if (cl.logo_url) {
        mark.className = 'rec-mark has-logo';
        mark.innerHTML = '<img src="' + esc(cl.logo_url) + '" alt="">';
      } else {
        mark.className = 'rec-mark';
        mark.textContent = UI.initials(cl.name || campName(c));
      }
    }
    var meta = $('campIdMeta');
    if (!meta) return;
    var bits = [];
    if (c.campaign_code) bits.push('<span class="crm-meta-code">' + esc(c.campaign_code) + '</span>');
    if (cl.name) bits.push(esc(cl.name));
    if (c.owner) bits.push('Person in charge: ' + esc(c.owner));
    meta.innerHTML = bits.join(' &middot; ');
    meta.hidden = !bits.length;
  }

  function paintCampState(c) {
    var linkOpen = c.state !== 'draft';
    $('campLinkState').className = 'tone ' + (linkOpen ? 'is-ok' : 'is-off');
    $('campLinkState').textContent = linkOpen ? 'Live' : 'Not published';
    /* A draft's link opens nothing, so it offers no Copy link; Preview stays
       for the team (2026-10-27, CMP-20). */
    $('campCopy').hidden = !linkOpen;
    /* A booking the client confirms on this link sends the creator's
       WhatsApp by itself: while Automatic WhatsApp is off the selection
       still works, and the link says first that none will go
       (SWITCHED-OFF ACTS, 2026-11-21). */
    var wa = window.ADspaceAdmin && window.ADspaceAdmin.autoOff ? window.ADspaceAdmin.autoOff('whatsapp') : null;
    var waOff = $('campWaOff');
    if (waOff) {
      waOff.hidden = !(wa && wa.off && c.state === 'open');
      waOff.textContent = waOff.hidden ? '' : W.line.autoWaOff('Creators', 'their booking confirmation', wa.portal);
    }
    $('campState').textContent = STATE_WORD[c.state] || c.state;
    $('campState').className = 'chip ' + W.tone(c.state);
    var move = mayWork() ? publishMove(c.state) : null;
    /* A draft with no creator has nothing to publish (2026-10-20, CMP-1):
       Publish leaves it and Add creators is its blue, tonal again once a
       creator is in. Unknown until the creators are read, so a campaign
       holding some never loses its Publish. */
    var none = state.optionsFor === c.id && !(state.options || []).length;
    if (none && c.state === 'draft') move = null;
    /* Quiet in its head until it is the record's next step (2026-11-13). */
    if ($('showAddOption')) $('showAddOption').className = 'btn' + (none ? ' btn-primary' : ' btn-quiet btn-sm');
    /* On a phone a move that is not the blue Publish (Unpublish, Reopen
       selection, Resume) is the head ⋯'s lifecycle item, not a row of its
       own above the tabs; at a desk it stays beside the link and its state
       (2026-10-22, CMP-M1). */
    var tuck = !!move && move.cls !== 'btn-go' && PHONE.matches;
    var life = $('campLifeItem');
    if (life) {
      life.hidden = !tuck;
      life.textContent = tuck ? move.label : '';
    }
    $('campPublish').hidden = !move || tuck;
    /* Its row leaves with it, so a View group's head ends on the link. */
    if ($('campPublish').parentNode) $('campPublish').parentNode.hidden = !move || tuck;
    if (!move) return;
    $('campPublish').innerHTML = move.icon + esc(move.label);
    $('campPublish').className = 'btn ' + move.cls;
  }

  /* THE CLIENT'S SELECTION, OPEN OR CLOSED. The database closes it the moment
     the bookings fill the slots (`selection_closed_at`, by trigger) and only
     the team opens it again, so a slot freed by a withdrawal waits for Reopen
     selection (the user, 2026-09-27). Read here the way the trigger decides
     it, so a lock that has just filled the slots reads closed before the
     campaign row is read again. */
  var BOOKED = ['confirmed', 'pending_visit', 'pending_draft', 'submitted',
                'reviewing', 'changes', 'scheduled', 'posted', 'completed'];
  function bookedCount() {
    return (state.options || []).filter(function (o) { return BOOKED.indexOf(o.state) > -1; }).length;
  }
  function selectionClosed(c) {
    var slots = Number((c || {}).slots || 0);
    return !!(c && c.selection_closed_at) || (slots > 0 && bookedCount() >= slots);
  }
  function freeSlots(c) {
    return Math.max(0, Number((c || {}).slots || 0) - bookedCount());
  }

  $('campBack').addEventListener('click', function () {
    state.campaign = null;
    $('campWork').hidden = true;
    $('campListView').hidden = false;
    campStrip();
    shutAddCreators();
    ncDraft.clear();
    setUrl();
    loadCampaigns();
  });

  $('campCopy').addEventListener('click', function () {
    window.ADspaceCopy.to(this, $('campLink').value);
  });

  /* The campaign moves forward and back. A locked selection the client wants to
     revisit reopens; a campaign marked finished too early comes back. Neither
     needs the campaign rebuilding. */
  /* Named apart from the bridge's `ICON`, which this file already holds at the
     top. Two `var ICON` in one scope is one variable: the second assignment
     ran at load and won everywhere, so `ICON.trash` — a bridge key, and the
     only thing the Remove button on a profile link row draws — resolved to
     undefined and that button rendered as an empty red square with no glyph
     and no name on it. The two maps are not even the same shape: the bridge
     holds path data, this one holds whole drawn glyphs. */
  var STATE_ICON = {
    send:   window.ADspaceIcons.glyph('send'),
    eyeOff: window.ADspaceIcons.glyph('eyeoff'),
    reopen: window.ADspaceIcons.glyph('rotate'),
    play:   window.ADspaceIcons.glyph('play')
  };
  function publishMove(s) {
    /* A closed selection with a slot free is reopened by the team, whatever
       the campaign's state: every booking reverted puts the campaign back to
       Open with the selection still closed, and the client's page then hid
       every creator with no way back on this screen (the user, 2026-10-10). */
    var cc = state.campaign;
    if ((s === 'open' || s === 'production') && cc && cc.selection_closed_at && freeSlots(cc)) {
      var n = freeSlots(cc);
      return { to: 'open', reopen: true, label: 'Reopen selection', cls: 'btn-warn', icon: STATE_ICON.reopen,
        ask: { title: 'Reopen selection', go: 'Reopen', tone: 'warn',
          body: 'The client can choose ' + n + (n === 1 ? ' more creator' : ' more creators') +
            '. Bookings already in production are kept.' } };
    }
    /* Publish and Unpublish take the act table's own marks (js/acts.js), so
       the plane and the struck eye are drawn one way across the console. */
    var A = window.ADspaceActs;
    if (s === 'draft')      return { to: 'open',  label: 'Publish', cls: 'btn-go', icon: A ? A.glyph('send') : STATE_ICON.send };
    if (s === 'open')        return { to: 'draft', label: 'Unpublish', cls: 'btn-warn', icon: A ? A.glyph('hide') : STATE_ICON.eyeOff,
      ask: { title: 'Unpublish', go: 'Unpublish', tone: 'warn',
        body: 'The client link will stop working until this is published again. Selections are kept.' } };
    /* In production the client keeps choosing while a slot is free; once the
       slots have filled, a slot freed later is offered again only here. */
    // In production with nothing to reopen: no move.
    if (s === 'production') return null;
    /* Completed is derived from its bookings, so Resume would be undone at
       once, and the client's link stays live to read its results (the user,
       2026-10-11: "since its alr completed resume campaign reopens what?"). */
    if (s === 'completed') return null;
    return { to: 'production', label: 'Resume campaign', cls: '', icon: STATE_ICON.play,
      ask: { title: 'Resume campaign?', go: 'Resume',
        body: 'The selection will close and the bookings will go back into production.' } };
  }

  var PHONE = window.matchMedia('(max-width: 640px)');
  var onPhoneChange = function () { if (state.campaign && !$('campWork').hidden) paintCampState(state.campaign); };
  if (PHONE.addEventListener) PHONE.addEventListener('change', onPhoneChange); else if (PHONE.addListener) PHONE.addListener(onPhoneChange);
  if ($('campLifeItem')) $('campLifeItem').addEventListener('click', function () {
    shutMenus();
    $('campPublish').click();
  });
  $('campPublish').addEventListener('click', function () {
    var c = state.campaign;
    var move = publishMove(c.state);
    if (!move) return;
    function save() {
      var patch = { state: move.to };
      if (move.reopen) patch.selection_closed_at = null;
      writeCamp(c, patch).then(function (r) {
        if (r.error) { msg('campWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { staleCamp(c, 'campWorkMsg'); return; }
        c.state = move.to;
        if (move.reopen) c.selection_closed_at = null;
        log(move.to === 'open' ? 'campaign.opened' : 'campaign.closed', { name: c.title, campaign: c.id }, move.to);
        openCampaign(c);
      });
    }
    if (!move.ask) { save(); return; }
    window.ADspaceConfirm.ask(move.ask, save);
  });

  /* Reset access link (second audit, item 5): a new key from the database
     (`campaign_reset_link`); the earlier link stops at once and the new one
     has to be sent to the client. */
  $('campResetLink').addEventListener('click', function () {
    shutMenus();
    var c = state.campaign;
    window.ADspaceConfirm.ask({
      title: 'Reset link?',
      body: 'The current link for ' + campName(c) + ' will stop working immediately. Send the new link to the client.',
      go: 'Reset link',
      tone: 'warn'
    }, function () {
      db.rpc('campaign_reset_link', { p_campaign: c.id }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) {
          msg('campWorkMsg', r.error ? r.error.message : (LOCK_SAID[d.error] ? LOCK_SAID[d.error](d).replace('Not confirmed.', 'Not reset.') : 'Not reset. The database refused the request.'), 'err');
          return;
        }
        c.access_token = d.key;
        c.moved_token = null;
        $('campLink').value = campaignShare(c);
        $('campOpen').href = campaignUrl(c);
        msg('campWorkMsg', 'New link issued. The previous link is no longer valid.', 'ok');
      }).catch(function (e) { msg('campWorkMsg', (e && e.message) || String(e), 'err'); });
    });
  });

  $('campDelete').addEventListener('click', function () {
    shutMenus();
    var c = state.campaign;
    /* A delete through a sheet takes the name typed back, and a refused one
       (204 with nothing removed) is named, never filed and left as gone
       (audit, 2026-10-03). */
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: 'Every offer, selection and booking on ' + campName(c) + ' is deleted with it. '
          + 'This cannot be undone.',
      go: 'Delete',
      tone: 'danger',
      field: {
        label: 'Type the campaign name to confirm',
        placeholder: campName(c),
        match: campName(c),
        need: 'Type the campaign name to confirm.',
        mismatch: 'That is not this campaign\'s name.'
      }
    }, function () {
      db.from('campaigns').delete().eq('id', c.id).select('id').then(function (r) {
        if (r.error) { msg('campWorkMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('campWorkMsg', 'Not deleted. The database refused the request.', 'err'); return; }
        // The database files the delete itself (`campaigns_deleted_log`, 2026-10-18).
        $('campBack').click();
      }).catch(function (e) { msg('campWorkMsg', (e && e.message) || String(e), 'err'); });
    });
  });

  // ---- Options ------------------------------------------------------------
  /* The step words and their colours come from js/words.js, so the card here
     and the chip on the client's page cannot drift. "Replaced" is the console's
     alone: a client never sees that a creator was swapped, only who is on the
     campaign now. */
  var OPTION_WORD = Object.keys(W.en.step).reduce(function (m, k) {
    m[k] = [W.en.step[k], W.tone(k)]; return m;
  }, { replaced: ['Replaced', 'is-off'] });

  /* A booking's Job reference is the Creator ID and the Campaign ID in the
     shape Settings gives it (`id_formats`), read once a visit (2026-11-08). */
  var jobPattern = null;
  function readJobPattern(done) {
    if (jobPattern !== null) { done(); return; }
    db.rpc('id_formats_list').then(function (r) {
      var job = ((r && r.data) || []).filter(function (f) { return f.kind === 'job'; })[0];
      jobPattern = job && job.pattern ? job.pattern : '';
      done();
    }).catch(function () { jobPattern = ''; done(); });
  }
  function jobRef(o) {
    var cr = o.creators || {}, cm = state.campaign || {};
    if (!jobPattern || !cr.creator_code || !cm.campaign_code) return '';
    return jobPattern.replace('{creator}', cr.creator_code).replace('{campaign}', cm.campaign_code);
  }

  function loadOptions() {
    var campId = state.campaign.id;
    Promise.all([
      db.from('campaign_options').select(OPT_COLS + ', campaign_option_platforms(platform, position), creators(name, access_code, creator_code, creator_profiles(platform, url))')
        .eq('campaign_id', campId).order('position'),
      readRates(campId)
    ]).then(function (a) {
        var r = a[0], rt = a[1];
        if (!r.error && rt.failed) r = { data: null, error: { message: '' } };
        /* Each booking's price where the reader may see it, else null. */
        if (!r.error) (r.data || []).forEach(function (o) { o.rate = rt.rates && rt.rates[o.id] != null ? Number(rt.rates[o.id]) : null; });
        return new Promise(function (res) { readJobPattern(function () { res(r); }); });
      }).then(function (r) {
        /* A failed read is never drawn as no creators (review J9). */
        if (r.error) {
          if ($('pickList')) UI.failLine($('pickList'), 'The creators offered', r.error.message, loadOptions);
          return;
        }
        state.options = (r.data) || [];
        state.optionsFor = state.campaign.id;
        syncCampState();
        if (state.campaign) paintCampState(state.campaign);
        /* What each creator uploaded on their own page, so the team reviews it
           here rather than opening a folder somebody had to find. Scoped to
           this campaign's bookings: an unfiltered read takes the first page of
           every deliverable in the database, so once the archive passes a
           thousand files the newest campaign is the one that comes back
           empty. */
        /* When the client confirmed, for the timing under Key dates. A read
           that fails costs the block one row and nothing else. */
        state.confirms = [];
        campMoneyTotal = null;
        db.from('campaign_confirmations').select('created_at, kind')
          .eq('campaign_id', state.campaign.id).order('created_at')
          .then(function (q) {
            state.confirms = (q && q.data) || [];
            if (state.campaign) paintCampTiming(state.campaign);
            paintCampMoney();
          }, function () {});
        var ids = state.options.map(function (o) { return o.id; });
        state.files = {};
        state.postsFor = []; state.posts = {}; state.postsErr = null;
        if (!ids.length) { paintOptions(); return; }
        db.from('campaign_deliverables').select('*').is('removed_at', null)
          .in('option_id', ids).order('uploaded_at')
          .then(function (d) {
            (d.data || []).forEach(function (f) {
              (state.files[f.option_id] || (state.files[f.option_id] = [])).push(f);
            });
            loadQc(ids, function () { loadReviews(ids, function () { loadPosts(function () { paintOptions(); }); }); });
          }, function () { paintOptions(); });
      });
  }

  /* Every decision on the drafts, the client's and the team's own send-back,
     so a request for changes is read on the card that answers it
     (2026-09-27). A refused read leaves the requests unshown and costs the
     card nothing else. */
  function loadReviews(ids, then) {
    state.reviews = {};
    db.from('option_reviews').select('*').in('option_id', ids).order('created_at')
      .then(function (r) {
        (r.data || []).forEach(function (x) {
          (state.reviews[x.option_id] || (state.reviews[x.option_id] = [])).push(x);
        });
      }).catch(function () {}).then(then);
  }
  /* Every posted booking's results in one request a load, never one a
     card: each card and the roll-up paint from this map, and a card's own
     Save reads it again through loadOptions (audit 2026-11-15). A refused
     read is kept as such, so a card says it and offers Try again. */
  function loadPosts(then) {
    state.posts = {}; state.postsErr = null;
    var ids = state.options.filter(function (o) {
      return PIPELINE.indexOf(o.state) >= PIPELINE.indexOf('posted');
    }).map(function (o) { return o.id; });
    state.postsFor = ids;
    if (!ids.length) { then(); return; }
    db.from('option_posts').select('*').in('option_id', ids).then(function (r) {
      if (r.error) { state.postsErr = r.error.message; return; }
      (r.data || []).forEach(function (p) {
        (state.posts[p.option_id] || (state.posts[p.option_id] = [])).push(p);
      });
    }).catch(function (e) { state.postsErr = (e && e.message) || 'The results could not be loaded.'; }).then(then);
  }
  function postsHeld(id) { return (state.postsFor || []).indexOf(id) >= 0; }

  /* The newest request for changes not taken back. */
  function lastRequest(o) {
    var rs = ((state.reviews || {})[o.id] || []).filter(function (r) {
      return r.decision === 'changes' && !r.undone_at;
    });
    return rs[rs.length - 1] || null;
  }
  /* THE REQUEST ON THE CARD: what was asked, by whom and when. Open while the
     booking is back with the creator, and kept once they hand in again, so
     the check reads the new draft against it. A team round sent back before
     the record held it is read from `drop_reason`. */
  function requestHtml(o) {
    if (o.state !== 'changes' && o.state !== 'submitted') return '';
    var r = lastRequest(o);
    var team = (o.changes_by || 'client') === 'team';
    if (o.state === 'changes' && (!r || (r.source || 'client') !== (team ? 'team' : 'client'))) {
      r = team && o.drop_reason ? { source: 'team', note: o.drop_reason } : null;
    }
    if (!r) return '';
    if (o.state === 'submitted' && !(Number(o.revision_round || 0) > Number(r.round || 0))) return '';
    var byTeam = (r.source || 'client') === 'team';
    var who = (byTeam ? 'Sent back' : 'Requested') +
      (r.reviewer ? ' by ' + r.reviewer : byTeam ? '' : ' by the client') +
      (r.created_at ? ' · ' + niceStamp(r.created_at) : '');
    return '<div class="kask' + (o.state === 'changes' ? ' is-open' : '') + '">' +
      '<div class="kask-head"><b>' + (o.state === 'changes' ? 'Changes requested' : 'Changes') + '</b>' +
        '<span>' + esc(who) + '</span></div>' +
      '<p class="kask-note">' + (r.note ? esc(r.note) : '<span class="kask-none">No note.</span>') + '</p></div>';
  }

  /* Who approved the draft and when, once it is past Client review: the
     client, or a colleague on their behalf. */
  function approvalHtml(o) {
    if (['scheduled', 'posted', 'completed'].indexOf(o.state) < 0) return '';
    var rs = ((state.reviews || {})[o.id] || []).filter(function (r) {
      return r.decision === 'approved' && !r.undone_at;
    });
    var r = rs[rs.length - 1];
    if (!r) return '';
    var team = (r.source || 'client') === 'team';
    return '<p class="kapproved">' + esc((team ? 'Confirmed internally by ' : 'Approved by ') +
      (r.reviewer || (team ? 'the team' : 'the client')) +
      (r.created_at ? ' \u00b7 ' + niceStamp(r.created_at) : '')) + '</p>';
  }

  /* Who has checked each booking, for the round it is on. The gate itself is
     the database's — a trigger refuses the move into Client review whatever
     the browser sends — so this read is only what the screen needs to say
     who checked and what is being waited for. `option_qc` carries one
     foreign key to `team_members`, so the embed is unambiguous; a refused
     read leaves the checks unknown and costs the card nothing, because the
     gate does not live here. */
  function loadQc(ids, then) {
    state.qc = {};
    db.from('option_qc').select('*, team_members(name)').in('option_id', ids)
      .order('checked_at').then(function (r) {
        (r.data || []).forEach(function (q) {
          (state.qc[q.option_id] || (state.qc[q.option_id] = [])).push(q);
        });
        then();
      }, then);
  }

  /* The checks that count are the ones made on the file as it stands: a
     booking sent back to the creator moves its round on, so last week's
     sign-off cannot release this week's cut. */
  function qcRows(o) {
    return ((state.qc || {})[o.id] || []).filter(function (q) {
      return (q.round || 0) === (o.revision_round || 0);
    });
  }
  function qcHeld(o) {
    return o.state === 'submitted' && o.qc_second_wanted && qcRows(o).length < 2;
  }
  function qcNames(o) {
    var names = qcRows(o).map(function (q) { return (q.team_members || {}).name || 'a colleague'; });
    return names.length ? names.join(' and ') : 'nobody';
  }

  /* The Draft step has two routes into it and only ever named one. A field
     labelled "Draft link" beside nothing else read as the only way, so nobody
     was reminded that the creator can send it themselves, and the Drive
     shuffle carried on. The step says which route it is waiting on, and names
     the paste field as the fallback it is. */
  function draftGuide(o) {
    var files = (state.files && state.files[o.id]) || [];
    if (files.length || o.draft_url) return '';
    return hint('draft-route',
      'Send ' + ((o.creators || {}).name || 'the creator') + ' their creator page link so they can upload here. ' +
      'If they cannot, upload for them below or paste a link.');
  }

  /* An instruction is for the first few times somebody meets a screen, and
     after that it is furniture: this portal carries no explanatory copy for
     exactly that reason. So it opens by itself while the step is still new and
     retires behind its own mark once it has been read three times, where it
     can still be opened by anybody who wants it. A button and not a `title`,
     because a hover tooltip is unreachable on the device most of this is read
     on. */
  var HINT_SHOWS = 3;
  function bumpHint(id) {
    try { localStorage.setItem('adspace-hint-' + id, String(hintSeen(id) + 1)); } catch (e) {}
  }
  function hintSeen(id) {
    try { return Number(localStorage.getItem('adspace-hint-' + id) || 0); } catch (e) { return HINT_SHOWS; }
  }
  function hint(id, text) {
    var open = hintSeen(id) < HINT_SHOWS;
    return '<div class="hintline" data-hint="' + esc(id) + '">' +
      '<button class="hintbtn" type="button" data-a="hint" aria-expanded="' + open + '" ' +
      'aria-label="What happens at this step">?</button>' +
      '<p class="hinttext"' + (open ? '' : ' hidden') + '>' + esc(text) + '</p></div>';
  }

  /* What the creator sent from their own page, and the caption they wrote with
     it. Drawn above the Draft link rather than instead of it: a link pasted by
     hand still works, and an older campaign has nothing else. */
  var MEDIA_EXT = { mp4: 'video', m4v: 'video', mov: 'video', webm: 'video', mkv: 'video',
                    jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', heic: 'image', heif: 'image' };
  function mediaKind(f) {
    if (f.kind === 'video' || f.kind === 'image') return f.kind;
    var ext = String(f.name || f.url || '').split('?')[0].split('.').pop().toLowerCase();
    return MEDIA_EXT[ext] || f.kind || 'file';
  }
  /* From the client's approval on a file is the client's record of what they
     approved: the team hides it from the client's page, never removes it, and
     a hidden file waits under Hidden from the client with Restore; only the
     granted part `campaigns.files_delete` deletes it (audit S6, 2026-10-10). */
  var APPROVED = ['scheduled', 'posted', 'completed'];
  function approvedOf(o) { return APPROVED.indexOf(o.state) >= 0; }
  function hideIcon() { return (window.ADspaceActs && window.ADspaceActs.glyph) ? window.ADspaceActs.glyph('hide') : '–'; }
  function fileX(o, cls) {
    if (!mayWork()) return '';
    return approvedOf(o)
      ? '<button class="' + cls + ' is-hide" type="button" data-a="hidefile" aria-label="Hide from the client" title="Hide from the client">' + hideIcon() + '</button>'
      : '<button class="' + cls + '" type="button" data-a="removefile" aria-label="Remove submitted file">×</button>';
  }
  function hiddenFiles(o, hid) {
    if (!hid.length) return '';
    var del = mayPart('campaigns.files_delete', 'work');
    return '<details class="fmore filehidden"><summary>Hidden from the client · ' + hid.length + '</summary>' +
      '<div class="filepins">' + hid.map(function (f) {
        return '<span class="filepin filepin-row is-hidden" data-file="' + esc(f.id) + '">' +
          '<a class="filepin-open" href="' + esc(absUrl(f.url)) + '" target="_blank" rel="noopener">' +
            '<span class="filepin-name">' + esc(f.name) + '</span></a>' +
          (mayWork() ? '<button class="btn btn-sm" type="button" data-a="showfile">Restore</button>' : '') +
          (del ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="hidmenu" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" role="menu" hidden><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="delfile" data-need="campaigns.files_delete:manage">Delete</button></div></span>' : '') +
          '</span>';
      }).join('') + '</div></details>';
  }
  function handedIn(o) {
    var all = (state.files && state.files[o.id]) || [];
    var files = all.filter(function (f) { return !f.hidden_at; });
    var hid = all.filter(function (f) { return f.hidden_at; });
    if (!all.length && !o.draft_caption) return '';
    /* Media is watched and everything else is opened, so they are two shapes,
       not one grid of squares. A 9:16 player beside a square tile left the
       third file orphaned on a row of its own with a gap beside it, which is
       the ragged grid this portal's own checklist rules out; and a PDF drawn
       at 9:16 to even it up is a tall empty box saying PDF. The creator's own
       page settled this months ago: what can be played is played, what cannot
       is an attachment line. */
    /* A file recorded as `file` because the phone sent no type is still a
       video if its name says so, and a video is watched here, not downloaded. */
    var media = files.map(function (f) { return Object.assign({}, f, { kind: mediaKind(f) }); })
      .filter(function (f) { return f.kind === 'video' || f.kind === 'image'; });
    var rest  = files.filter(function (f) { var k = mediaKind(f); return k !== 'video' && k !== 'image'; });
    return '<div class="handedin">' +
      (media.length
        ? '<div class="filegrid">' + media.map(function (f) {
            /* A thumbnail that cannot load shows what the file is rather than
               the browser's broken image mark, which tells a reviewer the
               creator's work is gone when only the preview failed. The
               creator's own page has done this since it shipped; the console
               was drawing the broken mark. */
            var ext = esc(String(f.name || '').split('.').pop().toUpperCase() || 'FILE');
            /* A video plays here. The console drew it as a square with MP4
               written on it, so the only way to watch a creator's work before
               releasing it to a client was to download every file — on the one
               screen whose whole job is to look at it before a client does.
               The client's own page has had a player since it shipped; this is
               the same treatment on our side of the glass, with the remove
               control the client's page has no business carrying.
               `preload="metadata"` so five creators' videos cost five poster
               frames rather than five downloads. */
            if (f.kind === 'video') {
              return '<div class="filecard filecard-video" data-file="' + esc(f.id) + '">' +
                ADspaceMedia.tag(f.url, 'controls playsinline preload="metadata"') +
                '<span class="filecard-name">' + esc(f.name) + '</span>' +
                fileX(o, 'filecard-x') + '</div>';
            }
            /* A thumbnail that cannot load shows what the file is rather than
               the browser's broken image mark, which tells a reviewer the
               creator's work is gone when only the preview failed. */
            return '<div class="filecard filecard-image" data-file="' + esc(f.id) + '">' +
              '<a class="filecard-open" href="' + esc(absUrl(f.url)) +
              '" target="_blank" rel="noopener" aria-label="Open submitted file">' +
              '<img src="' + esc(f.url) + '" alt="" loading="lazy" onerror="this.remove()">' +
              '<span class="filecard-kind">' + ext + '</span>' +
              '<span class="filecard-name">' + esc(f.name) + '</span></a>' +
              fileX(o, 'filecard-x') + '</div>';
          }).join('') + '</div>'
        : '') +
      (rest.length
        ? '<div class="filepins">' + rest.map(function (f) {
            return '<span class="filepin filepin-row" data-file="' + esc(f.id) + '">' +
              '<a class="filepin-open" href="' + esc(absUrl(f.url)) + '" target="_blank" rel="noopener">' +
              window.ADspaceIcons.glyph('clip') + '<span class="filepin-name">' + esc(f.name) + '</span></a>' +
              fileX(o, 'filepin-x') + '</span>';
          }).join('') + '</div>'
        : '') +
      hiddenFiles(o, hid) +
      /* The caption is part of what the client approves, so its absence is
         said rather than drawn as nothing (2026-09-27: a draft went to the
         client with no caption, past a check that asks about the caption). */
      (mayWork() ? '<label class="kfield kfield-wide"><span>Caption</span>' +
        '<textarea class="input textarea" rows="3" data-f="draft_caption">' +
        esc(o.draft_caption || '') + '</textarea></label>' : readKfield('Caption', o.draft_caption)) +
      (o.draft_caption ? '' : '<p class="msg warn kcap-none">No caption.</p>') +
      '</div>';
  }

  /* In production is not a flag somebody sets and forgets: it means at least
     one creator is in production. Reverting, withdrawing or replacing the last
     of them puts the campaign back where the client can still choose, so the
     card stops reading In production over a list with nobody in it. Derived
     here rather than in each of the three menu actions, because it is one
     fact about the campaign and not three. */
  /* In production and Completed are derived from the bookings on every load,
     never pressed (the user, 2026-10-06: a campaign whose creators were all
     Completed still read In production, with nothing to move it): every
     booked creator at Completed is a completed campaign, one taken back from
     Completed returns it to production, and none in production opens it. */
  function syncCampState() {
    var c = state.campaign;
    if (!c) return;
    var live = state.options.filter(isLive);
    /* Open with bookings is a selection the team reopened for the slots left,
       and stays Open until the client confirms. Once the bookings fill every
       slot again (a creator reinstated on a campaign every booking had left)
       there is nothing left to choose, so it is in production again. */
    var full = c.state === 'open' && live.length > 0 && Number(c.slots || 0) > 0 && freeSlots(c) === 0;
    if (c.state !== 'production' && c.state !== 'completed' && !full) return;
    var done = live.length > 0 && live.every(function (o) { return o.state === 'completed'; });
    var want = !live.length ? 'open' : done ? 'completed' : 'production';
    if (want === c.state) return;
    var was = c.state;
    writeCamp(c, { state: want }).then(function (r) {
      if (r.error || !(r.data || []).length) return;
      c.state = want;
      if (want === 'open') log('campaign.opened', { name: c.title, campaign: c.id }, 'no creators in production');
      else log('campaign.stage', { name: c.title, campaign: c.id }, STATE_WORD[was] + ' → ' + STATE_WORD[want] +
        (want === 'completed' ? ' · every creator completed' : was === 'open' ? ' · all creators booked' : ' · a booking reverted'));
      paintCampState(c);
    });
  }

  /* ---- Schedule -------------------------------------------------------
     This is the operational order: the next booking first, undated work after
     it, and elapsed bookings in their own section at the foot. The option's
     position is deliberately untouched, so the client continues to see the
     creators in the order in which they were offered and selected. */
  /* One register, as the Creators tab is (the user, 2026-10-03: "similar
     itemized card per users so its not a very long list"): a row a booking
     with its shoot and publish dates, folded; the plan's fields open under
     the row that owns them. A booking stays open across the repaint a save
     causes, and a lone booking opens by itself. */
  var schedOpen = {};
  /* What a save said, kept by the row it was about until the repaint that
     follows has drawn it again (2026-10-14, audit CAMP-5: "Saved." went with
     the repaint, and a Schedule change said nothing at all). Keyed
     `sched:{booking}` and `post:{placement}`; a line is drawn for ten
     seconds after the save. */
  var saidOn = {};
  function say(key, text, cls) { saidOn[key] = { text: text, cls: cls || 'ok', at: Date.now() }; }
  /* A step taken on a booking's card is answered on that card, not in the
     head card a screen above it (2026-10-22, CMP-7): kept for the repaint
     that usually follows, written now for the refusal that does not. A card
     no longer drawn (a booking removed) answers in the head. */
  function cardSay(o, text, kind) {
    if (text) say('card:' + o.id, text, kind || ''); else delete saidOn['card:' + o.id];
    var card = document.querySelector('.kcard[data-option="' + o.id + '"]');
    var m = card && card.querySelector('[data-msg]');
    if (!m) { msg('campWorkMsg', text, kind); return; }
    if (text && card.classList.contains('is-folded')) {
      var f = card.querySelector('[data-a="fold"]');
      if (f) f.click();
    }
    m.textContent = text || '';
    m.className = 'msg' + (kind ? ' ' + kind : '');
    if (text) m.setAttribute('role', 'status');
  }
  function saidHtml(key, cls) {
    var x = saidOn[key];
    if (!x || Date.now() - x.at > 10000) return '<div class="msg ' + (cls || '') + '" data-said></div>';
    return '<div class="msg ' + x.cls + ' ' + (cls || '') + '" data-said role="status">' + esc(x.text) + '</div>';
  }
  function paintSchedule(live) {
    var box = $('schedList');
    if (!box) return;
    var rows = live.filter(function (o) { return BOOKED.indexOf(o.state) > -1; });
    if (!rows.length) {
      box.className = '';
      UI.emptyLine(box, 'No creators booked.', 'Go to Creators', function () {
        showCampPane('creators'); pushUrl();
      });
      return;
    }
    var when = isDelivery() ? 'Delivery' : 'Shoot';
    var t = document.createElement('div');
    t.className = 'bookreg sched-reg';
    t.setAttribute('data-narrow', '640'); t.setAttribute('data-tight', REG_TIGHT);
    t.innerHTML = '<div class="bookreg-head"><span></span><span>Creator</span><span>' + when +
      '</span><span>Post date</span><span></span></div>';
    function logField(label, key, value, type) {
      return '<label class="sched-f sched-edit" data-label="' + esc(label) + '">' +
        '<input class="input" data-schedule="' + key + '" type="' + type + '" value="' +
        esc(value || '') + '" aria-label="' + esc(label) + '"' +
        (type === 'tel' ? ' inputmode="tel"' : '') + '></label>';
    }
    var now = today();
    var upcoming = rows.filter(function (o) { return !o.visit_date || o.visit_date >= now; });
    var passed = rows.filter(function (o) { return o.visit_date && o.visit_date < now; });
    function byDate(a, b) {
      var ak = (a.visit_date || '9999-12-31') + ' ' + (a.visit_time || '');
      var bk = (b.visit_date || '9999-12-31') + ' ' + (b.visit_time || '');
      return ak.localeCompare(bk) || Number(a.position || 0) - Number(b.position || 0);
    }
    upcoming.sort(byDate);
    passed.sort(function (a, b) { return -byDate(a, b); });

    function band(label, count) {
      var el = document.createElement('div');
      el.className = 'svc-cat crm-band';
      el.innerHTML = esc(label) + ' <span>' + count + '</span>';
      t.appendChild(el);
    }
    function dayOr(d, tm) {
      return d ? esc(niceDate(d) + (tm ? ', ' + clockWord(tm) : '')) : '<span class="sched-unset">Not set</span>';
    }
    var w = mayWork();
    function row(o) {
      var name = (o.creators || {}).name || '';
      var open = schedOpen[o.id] != null ? schedOpen[o.id] : rows.length === 1;
      var el = document.createElement('div');
      el.className = 'kcard sched-card';
      el.setAttribute('data-option', o.id);
      el.innerHTML =
        '<header class="kcard-head">' +
          '<span class="kcard-lead"><button class="kfold" type="button" aria-label="Plan for ' + esc(name) +
            '" aria-expanded="' + String(open) + '">' + CHEV + '</button></span>' +
          '<span class="kcard-name">' + esc(name) + '</span>' +
          /* Each date carries its head's word where the head is hidden
             (2026-10-20, CMP-3). */
          '<span class="kcard-sum sched-sum"><span class="sched-lab">' + when + ' </span>' + dayOr(o.visit_date, o.visit_time) + '</span>' +
          '<span class="kcard-tags sched-pubday"><span class="sched-lab">Post date </span>' + dayOr(o.planned_publish) + '</span>' +
          '<span class="kcard-act"></span>' +
        '</header>' +
        '<div class="kcard-body sched-body"' + (open ? '' : ' hidden') + '>' +
        /* At View the plan is read, as the booking's card reads it. */
        (!w ? planFacts(o) + '</div>' : '<div class="sched-grid">' +
          '<span class="sched-when sched-edit sched-shoot" data-label="' + when + '">' +
            '<input class="input" data-schedule="visit_date" type="date" value="' + esc(o.visit_date || '') +
            '" aria-label="' + when + ' date">' +
            '<input class="input" data-schedule="visit_time" type="time" value="' +
            esc(clockValue(o.visit_time)) + '" aria-label="Optional time"></span>' +
          '<span class="sched-when sched-edit sched-one sched-due" data-label="Draft due"><span class="sched-field">' +
            '<input class="input" data-schedule="submission_due" type="date" value="' +
            esc(o.submission_due || '') + '" aria-label="Draft due date"></span></span>' +
          '<span class="sched-when sched-edit sched-one sched-pub" data-label="Post date"><span class="sched-field">' +
            '<input class="input" data-schedule="planned_publish" type="date" value="' +
            esc(o.planned_publish || '') + '" aria-label="Post date"></span></span>' +
          /* Where, and whom to meet: the rest of the plan, so the Schedule is
             the one place a booking's plan is written (the user, 2026-09-27). */
          '<span class="sched-log' + (isDelivery() ? ' is-delivery' : '') + '">' +
            (isDelivery()
              ? logField('Tracking no.', 'tracking_no', o.tracking_no, 'text')
              : logField('Location', 'visit_location', o.visit_location, 'text') +
                logField('Contact', 'visit_pic', o.visit_pic, 'text') +
                logField('Contact phone', 'visit_pic_phone', o.visit_pic_phone, 'tel')) +
          '</span>' +
        '</div>' + saidHtml('sched:' + o.id, 'sched-said') + '</div>');
      var body = el.querySelector('.sched-body');
      var foldBtn = el.querySelector('.kfold');
      el.querySelector('.kcard-head').addEventListener('click', function () {
        var show = body.hidden;
        schedOpen[o.id] = show;
        body.hidden = !show;
        foldBtn.setAttribute('aria-expanded', String(show));
      });
      /* An empty `input[type=date]` draws nothing at all on iOS, so a date
         nobody has set reads "Not set" over its own box (`.sched-field`). */
      function markEmpty(input) {
        var cell = input.closest('.sched-one');
        if (cell) cell.classList.toggle('is-unset', !input.value);
      }
      Array.prototype.forEach.call(el.querySelectorAll('.sched-one input'), markEmpty);
      Array.prototype.forEach.call(el.querySelectorAll('[data-schedule]'), function (input) {
        input.addEventListener('change', function () {
          markEmpty(this);
          var key = this.getAttribute('data-schedule');
          var val = this.type === 'date' || this.type === 'time' ? this.value : this.value.trim();
          if ((o[key] || '') === val) return;
          var input = this;
          var patch = {}; patch[key] = val || null;
          /* A visit creates a real production deadline. No-visit campaigns
             leave the visit blank and use the Draft due field beside it.
             Draft due follows the shoot only while nobody has typed one of
             its own: empty, or still the old shoot plus a week (2026-10-14,
             audit CAMP-6: a typed date was overwritten). */
          var dueMoved = '';
          if (key === 'visit_date' && val) {
            var due = o.submission_due || '';
            if (!due || (o.visit_date && due === addDays(o.visit_date, 7))) {
              var next = addDays(val, 7);
              if (next && next !== due) { patch.submission_due = next; dueMoved = next; }
            }
          }
          var rowSaid = function (text, cls) {
            var line = el.querySelector('[data-said]');
            if (line) { line.textContent = text; line.className = 'msg ' + cls + ' sched-said'; }
          };
          var putBack = function (text) {
            input.value = key === 'visit_time' ? clockValue(o[key]) : (o[key] || '');
            markEmpty(input);
            rowSaid(text, 'err');
          };
          var was = {};
          Object.keys(patch).forEach(function (k) { was[k] = o[k] == null ? null : o[k]; });
          db.from('campaign_options').update(patch).eq('id', o.id).select('id').then(function (r) {
            if (r.error) { putBack('Not saved. ' + r.error.message); return; }
            if (!(r.data || []).length) { putBack('Not saved. The database refused the request.'); return; }
            Object.keys(patch).forEach(function (k) { o[k] = patch[k]; });
            schedOpen[o.id] = true;
            say('sched:' + o.id, dueMoved ? 'Saved. Draft due moved to ' + niceDate(dueMoved) + '.' : 'Saved.');
            var R = window.ADspaceRecords;
            var said = R && R.changes ? R.changes(was, patch, Object.keys(patch).map(function (k) {
              return [k, SCHED_WORD[k] || k, /_date$|_due$|_publish$/.test(k) ? niceDate : null];
            })) : '';
            log('campaign.dates', logOf(), ((o.creators || {}).name || 'A creator') + (said ? ' · ' + said : ''));
            paintOptions();
          }).catch(function () { putBack('Not saved. Please try again.'); });
        });
      });
      t.appendChild(el);
    }
    band('Upcoming', upcoming.length);
    upcoming.forEach(row);
    if (passed.length) { band('Past', passed.length); passed.forEach(row); }
    box.className = '';
    box.innerHTML = '';
    box.appendChild(t);
    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
  }

  /* How a schedule change is named on the record. */
  var SCHED_WORD = {
    visit_date: 'Date', visit_time: 'Time', submission_due: 'Draft due',
    planned_publish: 'Post date', visit_location: 'Location', visit_pic: 'Contact',
    visit_pic_phone: 'Contact phone', tracking_no: 'Tracking no.'
  };

  /* Older rows stored friendly strings such as "2pm". Native time inputs
     need 24-hour values; blank remains the explicit no-time option. */
  function clockValue(value) {
    var s = String(value || '').trim().toLowerCase();
    if (/^\d{2}:\d{2}$/.test(s)) return s;
    var m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
    if (!m) return '';
    var h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    return String(h).padStart(2, '0') + ':' + (m[2] || '00');
  }

  /* Malaysia's clock is js/clock.js alone (review 2026-11-24). */
  function addDays(day, n) {
    var CK = window.ADspaceClock, d = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? day : CK.day(day);
    return (d && CK.addDays(d, n)) || null;
  }

  /* ---- Deliverables ----------------------------------------------------
     What each creator has handed in, gathered. The files and the caption are
     the ones on the booking; the creator's own card carries the same rows
     with the actions beside them, so this pane reads and never writes. */
  function paintDeliverables(live) {
    var box = $('delivList');
    if (!box) return;
    var rows = live.filter(function (o) { return ((state.files || {})[o.id] || []).length || o.draft_url; });
    if (!rows.length) {
      UI.emptyLine(box, 'Nothing submitted.');
      return;
    }
    box.innerHTML = '';
    rows.forEach(function (o) {
      var files = (state.files || {})[o.id] || [];
      var w = OPTION_WORD[o.state] || [o.state, ''];
      var sec = document.createElement('section');
      sec.className = 'softpanel deliv';
      var head = '<div class="deliv-head"><b>' + esc((o.creators || {}).name || '') + '</b>' +
        '<span class="tone ' + esc(w[1] || '') + '">' + esc(w[0]) + '</span></div>';
      var body = files.map(function (f) {
        return '<a class="deliv-file" href="' + esc(absUrl(f.url)) + '" target="_blank" rel="noopener">' +
          '<span class="deliv-name">' + esc(f.name || f.url) + '</span>' +
          '<span class="deliv-kind">' + esc((f.kind || '').split('/')[0] || 'file') + '</span></a>';
      }).join('');
      var pasted = absUrl(o.draft_url)
        ? '<a class="deliv-file" href="' + esc(absUrl(o.draft_url)) + '" target="_blank" rel="noopener">' +
          '<span class="deliv-name">' + esc(o.draft_url) + '</span>' +
          '<span class="deliv-kind">link</span></a>' : '';
      var cap = o.draft_caption
        ? '<p class="deliv-caption">' + esc(o.draft_caption) + '</p>' : '';
      sec.innerHTML = head + '<div class="deliv-files">' + body + pasted + '</div>' + cap;
      box.appendChild(sec);
    });
  }

  /* ---- What the client chose ------------------------------------------
     The selection as the client made it, beside the link they made it on.
     It was only ever readable by counting chips down the creator cards. */
  function paintPicks(live) {
    var box = $('pickList');
    if (!box) return;
    var picked = live.filter(function (o) { return CHARGED.indexOf(o.state) > -1; });
    /* Backup is a state, not a flag: the flow is option → shortlisted →
       backup → confirmed, and a backup the client never called on stays a
       backup rather than becoming an offer nobody took. */
    var backups = live.filter(function (o) { return o.state === 'backup'; });
    var waiting = live.filter(function (o) {
      return o.state !== 'backup' && CHARGED.indexOf(o.state) < 0;
    });
    if (!live.length) { UI.emptyLine(box, 'No creators offered.'); return; }
    var t = document.createElement('div');
    t.className = 'crm-table softpanel';
    t.innerHTML = '<div class="crm-head svc-row pick-row"><span>Creator</span><span>Platforms</span>' +
      '<span class="svc-rate">Client rate</span><span>Status</span></div>';
    var band = function (name, n) {
      var el = document.createElement('div');
      el.className = 'svc-cat';
      el.innerHTML = esc(name) + ' <span>' + n + '</span>';
      return el;
    };
    var add = function (o) {
      var w = OPTION_WORD[o.state] || [o.state, ''];
      var el = document.createElement('div');
      el.className = 'svc-row pick-row';
      el.innerHTML =
        '<span class="pick-who"><b>' + esc((o.creators || {}).name || '') + '</b></span>' +
        '<span class="pick-plat">' + esc(platformsOf(o).map(platWord).join(' · ')) + '</span>' +
        '<span class="svc-rate">' + esc(rateText(o)) + '</span>' +
        '<span class="pick-state"><span class="tone ' + esc(w[1] || '') + '">' + esc(w[0]) + '</span></span>';
      t.appendChild(el);
    };
    if (picked.length) { t.appendChild(band('Chosen', picked.length)); picked.forEach(add); }
    if (backups.length) { t.appendChild(band('Backups', backups.length)); backups.forEach(add); }
    if (waiting.length) { t.appendChild(band('Not selected', waiting.length)); waiting.forEach(add); }
    box.innerHTML = '';
    box.appendChild(t);
  }

  /* The portal's record for this campaign, read by its id
     (`activity_log.campaign_id`), so a rename keeps every line. */
  function loadCampLog() {
    var box = $('campLogList');
    var c = state.campaign;
    if (!box || !c) return;
    UI.skeleton(box, 3);
    /* The last days first, Show more reading older pages
       (`ADspaceRecords.pager`, 2026-11-28). */
    var R = window.ADspaceRecords, A = window.ADspaceAdmin, rows = [];
    var pg = R.pager(function () { return db.from('activity_log').select('*').eq('campaign_id', c.id); }, 50);
    var fail = function (m, retry) { UI.failLine(box, 'The Activity record', m, retry); };
    function draw() {
      if (state.campaign !== c) return;
      /* One line an entry; the campaign is named by the record itself. */
      box.innerHTML = '<div class="softpanel recpanel"></div>';
      R.paint(box.firstChild, rows.map(function (x) {
        var r = A && A.record ? A.record(x) : { at: x.created_at, who: x.actor || 'System', what: x.action, detail: x.detail || '' };
        /* The campaign is this page; a booking's entry is about its
           creator, named on the first row, with what changed under it. */
        r.on = r.lead || '';
        if (r.lead) r.detail = r.rest || '';
        if (r.key == null) r.key = 'campaign';
        return r;
      }), pg.more && !rows.length ? { empty: R.none(pg.days) } : null);
      if (pg.more) R.earlier(box.firstChild, more);
    }
    function took(r, retry) {
      if (r.error) { fail(r.error.message, retry); return; }
      rows = rows.concat(r.data || []);
      draw();
    }
    function more() { pg.next().then(function (r) { took(r, more); }).catch(function (e) { fail(e && e.message, more); }); }
    pg.first().then(function (r) { took(r, loadCampLog); }).catch(function (e) { fail(e && e.message, loadCampLog); });
  }

  /* ---- What this campaign is waiting on us for --------------------------
     Derived from the bookings on every repaint, never stored: a state written
     once by the action that caused it is a state that goes stale the moment
     somebody reverts. The order is the order the work actually blocks in. */
  function nextAction(c, live) {
    var n = function (st) { return live.filter(function (o) { return o.state === st; }).length; };
    var submitted = n('submitted'), changes = n('changes');
    var drafts = n('pending_draft'), shortlisted = n('shortlisted'), posted = n('posted');
    /* Pending visit is the step, not the absence of a date: a booking sits at
       it from confirmation until the shoot has happened, dated or not. The
       line used to read every one of them as "no date yet", so a campaign
       with every shoot in the diary told the team two were unscheduled. */
    var pending = live.filter(function (o) { return o.state === 'pending_visit'; });
    var undated = pending.filter(function (o) { return !o.visit_date; }).length;
    var ahead = pending.map(function (o) { return o.visit_date; })
      .filter(function (d) { return d && d >= today(); }).sort();
    var one = isDelivery() ? 'delivery' : 'shoot', many = isDelivery() ? 'deliveries' : 'shoots';
    if (submitted) return submitted + (submitted === 1 ? ' draft' : ' drafts') + ' to release to the client.';
    if (shortlisted) return shortlisted + (shortlisted === 1 ? ' creator' : ' creators') + ' to confirm.';
    /* A draft says so in its chip and its link's dot; the line is kept for
       a step the team owes (2026-10-14, audit CAMP-9: said three times). */
    if (changes) return changes + (changes === 1 ? ' draft' : ' drafts') + ' in revision.';
    if (undated) return undated + ' ' + (undated === 1 ? one : many) + ' without a date.';
    if (ahead.length) {
      return ahead.length + ' ' + (ahead.length === 1 ? one : many) + ' scheduled. Next: ' + niceDate(ahead[0]) + '.';
    }
    if (pending.length) {
      return pending.length + ' past ' + (pending.length === 1 ? one : many) + ' still at Pending visit.';
    }
    if (drafts) return drafts + (drafts === 1 ? ' draft' : ' drafts') + ' with creators.';
    if (posted) return posted + (posted === 1 ? ' post' : ' posts') + ' live, results pending.';
    return '';
  }

  function paintOptions() {
    var c = state.campaign;
    var live = state.options.filter(function (o) { return o.state !== 'replaced' && o.state !== 'withdrawn'; });
    var chosen = state.options.filter(function (o) { return CHARGED.indexOf(o.state) > -1; });
    var goodwill = state.options.filter(function (o) { return o.goodwill; });
    var total = chosen.reduce(function (s, o) { return s + Number(o.rate || 0); }, 0);

    // Invoiced against booked. They should agree; when they do not, the reason
    // is a goodwill replacement and somebody needs to have decided that on
    // purpose rather than discover it at reconciliation.
    var booked = chosen.length + goodwill.length;
    // Counts, then what the client sees: the quoted rates and 8% SST on top.
    // Two labelled groups of cells, the same cells as the results card.
    var next = nextAction(c, live);
    $('campNext').textContent = next;
    $('campNext').hidden = !next;
    /* The client's picks wait on the team to confirm them, and that button is
       under the list on the Selection pane. The line that says so carries the
       way there, or the one step that locks a selection is a tab nobody
       thought to open (reported 2026-09-25). */
    /* A draft waiting to be released leads the line, and the line carries
       the way to it: the Creators pane, the first Submitted booking open,
       its Release to client in view and focused (2026-10-14, audit CAMP-4). */
    var firstSub = mayWork() ? live.filter(function (o) { return o.state === 'submitted'; })
      .sort(function (a, b) { return (cardRank(a) - cardRank(b)) || (Number(a.position || 0) - Number(b.position || 0)); })[0] : null;
    if (firstSub) {
      var goDraft = document.createElement('button');
      goDraft.type = 'button'; goDraft.className = 'btn btn-sm camp-next-go'; goDraft.id = 'campNextGo';
      goDraft.innerHTML = 'Review draft' + CHEV;
      goDraft.addEventListener('click', function () {
        openCards[firstSub.id] = true;
        if (campPane !== 'creators') { showCampPane('creators'); pushUrl(); }
        setTimeout(function () {
          var card = document.querySelector('#creatorList .kcard[data-option="' + firstSub.id + '"]');
          if (!card) return;
          var body = card.querySelector('[data-body]');
          if (body && body.hidden) {
            body.hidden = false;
            card.classList.remove('is-folded');
            var f = card.querySelector('[data-a="fold"]');
            if (f) f.setAttribute('aria-expanded', 'true');
          }
          var rel = card.querySelector('[data-a="advance"]') || card;
          rel.scrollIntoView({ block: 'center' });
          if (rel.focus) rel.focus({ preventScroll: true });
        }, 0);
      });
      $('campNext').appendChild(goDraft);
    } else if (mayWork() && live.some(function (o) { return o.state === 'shortlisted'; }) && campPane !== 'client') {
      var go = document.createElement('button');
      go.type = 'button'; go.className = 'btn btn-sm camp-next-go'; go.id = 'campNextGo'; go.setAttribute('data-confirm', '');
      go.innerHTML = 'Review and confirm' + CHEV;
      go.addEventListener('click', function () {
        var tab = document.querySelector('#campTabs .tab[data-pane="client"]');
        if (tab) tab.click();
        setTimeout(function () {
          var lock = $('campLock');
          if (lock && !lock.hidden) { lock.scrollIntoView({ block: 'center' }); lock.focus(); }
        }, 0);
      });
      $('campNext').appendChild(go);
    } else if (mayWork() && /still at Pending visit\.$/.test(next)) {
      /* A past shoot still at Pending visit carries the way to its booking,
         as a draft to release does (2026-10-27, CMP-19). */
      var firstPast = live.filter(function (o) { return o.state === 'pending_visit'; })
        .sort(function (a, b) { return String(a.visit_date || '').localeCompare(String(b.visit_date || '')); })[0];
      var goPast = document.createElement('button');
      goPast.type = 'button'; goPast.className = 'btn btn-sm camp-next-go'; goPast.id = 'campNextGo';
      goPast.innerHTML = 'Open booking' + CHEV;
      goPast.addEventListener('click', function () {
        openCards[firstPast.id] = true;
        if (campPane !== 'creators') { showCampPane('creators'); pushUrl(); }
        setTimeout(function () {
          var card = document.querySelector('#creatorList .kcard[data-option="' + firstPast.id + '"]');
          if (!card) return;
          var body = card.querySelector('[data-body]');
          if (body && body.hidden) {
            body.hidden = false;
            card.classList.remove('is-folded');
            var f = card.querySelector('[data-a="fold"]');
            if (f) f.setAttribute('aria-expanded', 'true');
          }
          var at = card.querySelector('[data-a="advance"]') || card;
          at.scrollIntoView({ block: 'center' });
          if (at.focus) at.focus({ preventScroll: true });
        }, 0);
      });
      $('campNext').appendChild(goPast);
    }
    paintCampState(c);
    paintSchedule(live);
    paintDeliverables(live);
    paintPicks(live);

    /* Six equal statistic cards carried three numbers and a scoreboard's worth
       of white space, and pushed the bookings — the thing anybody opens a
       campaign to see — behind a tab. The counts and the money are facts about
       the campaign, so they are in the rail with the rest of the facts; the
       pane carries the work. */
    paintCampOv(c, live, chosen);
    paintCampRail(c, live, chosen, total, booked, goodwill);

    /* One card per creator. An option and a booking were two lists showing the
       same people at different moments, which meant reading both to know where
       anyone stood. Now the card is the person and the sections inside it are
       the moments: terms first, production once accepted, results once live.
       Order runs by how live the work is. */
    var box = $('creatorList');
    box.innerHTML = '';
    box.className = '';
    if (!state.options.length) {
      /* The head's Add creators is the way out, blue while none is in
         (2026-10-20, CMP-1): the line never offers it twice. */
      UI.emptyLine(box, 'No creators.');
    } else {
      /* One surface with a header over it, not a stack of bordered cards: ten
         bookings were ten floating panels with 12px of page ground between
         rows that belong to one list, and the state was something read from
         each card rather than down a column. The card is still the record —
         the steps open inside it — it just stops being a card. */
      box.className = 'bookreg';
      box.setAttribute('data-narrow', '640'); box.setAttribute('data-tight', REG_TIGHT);
      box.innerHTML = '<div class="bookreg-head"><span></span><span>Creator</span>' +
        '<span>Booking</span><span>Step</span><span></span></div>';
      var sorted = state.options.slice().sort(function (a, b) {
        return (cardRank(a) - cardRank(b)) || (Number(a.position || 0) - Number(b.position || 0));
      });
      /* Once the slots are full the list is the booked ones: the options
         the client did not take fold under one line, which the team can
         open to look at (the user, 2026-09-27). While a slot is free, or
         after Reopen selection, every option is the list. */
      var unpicked = selectionClosed(state.campaign)
        ? sorted.filter(function (o) { return o.state === 'option' || o.state === 'backup'; }) : [];
      var no = 0;
      sorted.forEach(function (o) {
        if (unpicked.indexOf(o) < 0) box.appendChild(creatorCard(o, ++no));
      });
      if (unpicked.length) {
        var c = state.campaign || {};
        var shown = !!(unpickedOpen[c.id]);
        var fold = document.createElement('button');
        fold.type = 'button';
        fold.className = 'bookreg-fold';
        fold.id = 'campUnpicked';
        fold.setAttribute('aria-expanded', String(shown));
        fold.innerHTML = '<span class="kcard-lead"><span class="kfold" aria-hidden="true">' + CHEV + '</span></span>' +
          '<span class="bookreg-fold-name">Not selected</span>' +
          '<span class="bookreg-fold-count">' + unpicked.length + '</span>';
        box.appendChild(fold);
        var rest = unpicked.map(function (o) {
          var el = creatorCard(o, ++no);
          el.hidden = !shown;
          el.classList.add('is-unpicked');
          box.appendChild(el);
          return el;
        });
        fold.addEventListener('click', function () {
          var open = fold.getAttribute('aria-expanded') !== 'true';
          unpickedOpen[c.id] = open;
          fold.setAttribute('aria-expanded', String(open));
          rest.forEach(function (el) { el.hidden = !open; });
        });
      }
    }

    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
    // Accepting is offered exactly when the client has chosen something.
    var waiting = mayWork() ? state.options.filter(function (o) { return o.state === 'shortlisted'; }) : [];
    $('campLock').hidden = !waiting.length;
    /* The row leaves with the button, or an empty row keeps the block step
       under the list and the pane ends on a gap nobody put there. */
    if ($('campLockRow')) $('campLockRow').hidden = !waiting.length;
    $('campLock').textContent = 'Confirm ' + waiting.length +
      (waiting.length === 1 ? ' creator' : ' creators');
    if ($('campLockRow2')) {
      $('campLockRow2').hidden = !waiting.length;
      $('campLock2').textContent = $('campLock').textContent;
    }

    var working = state.options.filter(isLive);
    $('bulkToggle').hidden = !working.length || !mayWork();
    // Schedule's copy of the action answers to the same fact, or it offers a
    // form that refuses every press with "Nothing is in production yet."
    if ($('schedBulk')) $('schedBulk').hidden = !working.length || !mayWork();
    if (!working.length || !mayWork()) $('bulkBox').hidden = true;
    $('bulkTitle').textContent = (isDelivery() ? 'Delivery' : 'Shoot') + ' date for all';
    paintRollup(working);
    paintInvoice(c);
  }

  /* ---- The campaign's Overview: the record, not a scoreboard ------------
     Flat titled sections inside one bounded surface, each a heading, the one
     control that opens its own pane, and real rows under it. Built only from
     what `loadOptions` has already read, so the pane costs nothing and cannot
     hold a figure that has gone stale. A section with nothing says so in a
     line, because "None yet." is itself an answer. */
  var OVCHEV = window.ADspaceIcons.glyph('chevron', 'ovgo-chev');

  function ovSec(title, pane, word, body) {
    return '<section class="ovsec"><div class="ovsec-head"><h3>' + esc(title) + '</h3>' +
      '<button class="btn btn-quiet btn-sm ovgo" type="button" data-go="' + esc(pane) + '">' +
      esc(word) + OVCHEV + '</button></div>' + body + '</section>';
  }
  function ovNone(t) { return '<p class="ovnone">' + esc(t) + '</p>'; }

  function paintCampOv(c, live, chosen) {
    var box = $('campOv');
    if (!box) return;
    box.innerHTML = '<div class="ovcard">' +
      ovBookings(live) + ovDates(live) + ovHandins(live) + ovTasks(c) + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-go]'), function (b) {
      b.addEventListener('click', function () { showCampPane(b.getAttribute('data-go')); pushUrl(); });
    });
    loadCampTasks(c);
  }

  /* The tasks in My Work that name this campaign (the user, 2026-09-27:
     "it works like a backlinks kind"). Read once on arriving and kept, so a
     repaint draws them at once; the section is drawn only where a task names
     the campaign, and a failed read leaves it out rather than saying none. */
  function ovTasks(c) {
    var k = state.campTasks;
    if (!k || k.id !== c.id || !k.rows || !k.rows.length || !window.ADspaceOps) return '';
    return '<section class="ovsec" id="campOvTasks"><div class="ovsec-head"><h3>Tasks</h3></div>' +
      window.ADspaceOps.recordTaskRows(k.rows) + '</section>';
  }
  function loadCampTasks(c) {
    var O = window.ADspaceOps;
    if (!O || !O.recordTasks || (state.campTasks && state.campTasks.id === c.id)) return;
    state.campTasks = { id: c.id, rows: null };
    O.recordTasks('campaign', c.id, function (rows) {
      if (!state.campTasks || state.campTasks.id !== c.id) return;
      state.campTasks.rows = rows;
      if (!rows || !rows.length || !state.campaign || state.campaign.id !== c.id) return;
      var card = document.querySelector('#campOv .ovcard');
      if (card && !$('campOvTasks')) card.insertAdjacentHTML('beforeend', ovTasks(c));
    });
  }

  /* The bookings, which is the campaign. Who, where they post, where the work
     has got to, and what it costs — the four things anybody asks — on one grid
     so a column starts at the same x on every row. */
  function ovBookings(all) {
    /* Booked creators alone: one shortlisted is still the client's pick, on
       Selection (2026-10-22, CMP-13). */
    var live = all.filter(function (o) { return BOOKED.indexOf(o.state) > -1; });
    if (!live.length) return ovSec('Bookings', 'creators', 'Creators', ovNone('No creators booked.'));
    var rows = live.slice().sort(function (a, b) {
      return (cardRank(a) - cardRank(b)) || (Number(a.position || 0) - Number(b.position || 0));
    }).slice(0, 8).map(function (o) {
      var w = OPTION_WORD[o.state] || [o.state, ''];
      return '<div class="ovrow ovrow-book">' +
        '<span class="ovname">' + esc((o.creators || {}).name || '') + '</span>' +
        '<span class="ovdim">' + esc(platformsOf(o).map(platWord).join(' · ') || '—') + '</span>' +
        '<span><span class="tone ' + esc(w[1] || 'tone-plain') + '">' + esc(w[0]) + '</span></span>' +
        '<span class="ovamt">' + esc(rateText(o)) + '</span></div>';
    }).join('');
    var more = live.length > 8
      ? '<p class="ovmore">' + (live.length - 8) + ' more in Creators.</p>' : '';
    return ovSec('Bookings', 'creators', 'Creators',
      '<div class="ovtable"><div class="ovhead ovrow-book"><span>Creator</span>' +
      '<span>Platforms</span><span>Step</span><span class="ovamt">Client rate</span></div>' +
      rows + '</div>' + more);
  }

  /* When the work happens. Only bookings the client is paying for have dates,
     so this is the same set the Schedule pane reads and never a second store. */
  function ovDates(live) {
    var rows = live.filter(function (o) { return BOOKED.indexOf(o.state) > -1; });
    if (!rows.length) return ovSec('Schedule', 'schedule', 'Schedule', ovNone('No creators booked.'));
    /* The column heading leaves with the header on a phone, so each date
       carries its own caption, shown only where the header is not. Two
       unlabelled dates stacked under each other are two dates nobody reads. */
    var shootWord = isDelivery() ? 'Delivery' : 'Shoot';
    var body = rows.slice(0, 6).map(function (o) {
      return '<div class="ovrow ovrow-date">' +
        '<span class="ovname">' + esc((o.creators || {}).name || '') + '</span>' +
        '<span class="ovamt"><span class="ovcap">' + esc(shootWord) + '</span>' + (o.visit_date
          ? esc(niceDate(o.visit_date) + (o.visit_time ? ', ' + clockWord(o.visit_time) : ''))
          : '<span class="muted">Not set</span>') + '</span>' +
        '<span class="ovamt"><span class="ovcap">Post date</span>' + (o.planned_publish
          ? esc(niceDate(o.planned_publish)) : '<span class="muted">Not set</span>') + '</span></div>';
    }).join('');
    var more = rows.length > 6 ? '<p class="ovmore">' + (rows.length - 6) + ' more in Schedule.</p>' : '';
    return ovSec('Schedule', 'schedule', 'Schedule',
      '<div class="ovtable"><div class="ovhead ovrow-date"><span>Creator</span>' +
      '<span class="ovamt">' + (isDelivery() ? 'Delivery' : 'Shoot') + '</span>' +
      '<span class="ovamt">Post date</span></div>' + body + '</div>' + more);
  }

  /* What has come in. A draft waiting on us is the one thing on this page
     somebody has to act on today, so it is named here rather than counted. */
  function ovHandins(live) {
    var rows = live.filter(function (o) {
      return ((state.files || {})[o.id] || []).length || o.draft_url;
    });
    if (!rows.length) return ovSec('Deliverables', 'creators', 'Creators', ovNone('Nothing submitted.'));
    var body = rows.slice(0, 6).map(function (o) {
      var n = ((state.files || {})[o.id] || []).length;
      var w = OPTION_WORD[o.state] || [o.state, ''];
      return '<div class="ovrow ovrow-book">' +
        '<span class="ovname">' + esc((o.creators || {}).name || '') + '</span>' +
        '<span class="ovdim">' + esc(n ? n + (n === 1 ? ' file' : ' files') : 'Pasted link') + '</span>' +
        '<span><span class="tone ' + esc(w[1] || 'tone-plain') + '">' + esc(w[0]) + '</span></span>' +
        '<span class="ovamt"></span></div>';
    }).join('');
    return ovSec('Deliverables', 'creators', 'Creators',
      '<div class="ovtable"><div class="ovhead ovrow-book"><span>Creator</span>' +
      '<span>Submitted</span><span>Step</span><span class="ovamt"></span></div>' + body + '</div>');
  }

  /* ---- The rail: one block per question --------------------------------
     What it is waiting on us for, how far the selection has got, what it is
     worth, the dates it holds, whether the client can see it, and the facts
     that place it. A block leaves entirely when its data does not exist, so
     the rule under the last one is set here: `:last-child` counts a hidden
     sibling and would draw a hairline under nothing. */
  /* Drawn again once the confirmations answer, which date its SST. */
  var campMoneyTotal = null;
  function paintCampMoney() {
    var box = $('campFinanceMoney');
    if (!box || campMoneyTotal === null) return;
    var total = campMoneyTotal;
    box.innerHTML =
      railMoney('Subtotal', money2(total)) +
      railMoney(taxWord(), money2(sstOf(total))) +
      railMoney('Total', money2(total + sstOf(total)), 'is-total');
  }
  function paintCampRail(c, live, chosen, total, booked, goodwill) {
    /* What the campaign is waiting on us for is deliberately NOT a rail block:
       it is the warn line under the identity, on every pane, which is both
       more prominent and already the locked behaviour. Drawing it twice would
       be the one thing this portal's copy rules forbid outright. */
    var pb = $('campPickBlock');
    if (pb) {
      var slots = Number(c.slots || 0);
      pb.hidden = !slots;
      if (slots) {
        var pct = Math.min(100, Math.round((chosen.length / slots) * 100));
        $('campPickRail').innerHTML =
          '<p class="railpct"><b>' + chosen.length + ' of ' + slots + ' chosen</b></p>' +
          '<span class="railbar"><span class="railbar-fill' + (pct >= 100 ? ' is-done' : '') + '" style="width:' + pct + '%"></span></span>' +
          (booked > slots
            ? '<p class="railwarn">' + booked + ' booked · ' + goodwill.length + ' goodwill</p>'
            : '') +
          (live.length
            ? '<p class="railfoot">' + live.length +
              (live.length === 1 ? ' creator offered' : ' creators offered') + '</p>' : '');
      }
    }

    /* The money the client is quoted, right aligned on one grid so the total
       sits under the figures it is the sum of. */
    var finance = $('campFinanceTotal');
    if (finance) {
      /* Withheld below `campaigns.rate`: no total of prices not read. */
      var priced = chosen.length && mayRate('view');
      finance.hidden = !priced;
      campMoneyTotal = priced ? total : null;
      paintCampMoney();
    }

    var db = $('campDateBlock');
    if (db) {
      var dates = [];
      if (c.deadline) dates.push(['Due date', niceDate(c.deadline)]);
      /* "Next" has to mean next. This took the earliest date of every live
         booking and called it the next one, so the moment the first shoot
         passed the rail went on promising a date that was already behind us —
         12 Sept still reading as the next shoot in the middle of October.
         The next one is the earliest date from today onward; where every date
         is behind us there is no next one, so the row says what it is instead
         of what it hoped to be. */
      var today = ADspaceClock.today();
      function aheadOf(list) {
        var all = list.filter(Boolean).sort();
        if (!all.length) return null;
        for (var i = 0; i < all.length; i++) {
          if (String(all[i]).slice(0, 10) >= today) return { on: all[i], ahead: true };
        }
        return { on: all[all.length - 1], ahead: false };
      }
      var vis = aheadOf(live.map(function (o) { return o.visit_date; }));
      var pub = aheadOf(live.map(function (o) { return o.planned_publish; }));
      var what = isDelivery() ? 'delivery' : 'shoot';
      if (vis) dates.push([(vis.ahead ? 'Next ' : 'Last ') + what, niceDate(vis.on)]);
      if (pub) dates.push([(pub.ahead ? 'Next' : 'Last') + ' post date', niceDate(pub.on)]);
      db.hidden = !dates.length;
      $('campDateRail').innerHTML = dates.map(function (d) {
        return '<div><dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd></div>';
      }).join('');
    }

    paintCampTiming(c);

    /* The rule under the last block, set in the paint. */
    var blocks = ['campFactBlock', 'campPickBlock', 'campDateBlock', 'campTimeBlock'].map($).filter(Boolean);
    blocks.forEach(function (b) { b.classList.remove('is-last'); });
    var shown = blocks.filter(function (b) { return !b.hidden; });
    if (shown.length) shown[shown.length - 1].classList.add('is-last');
  }

  /* ---- Timing (internal) ------------------------------------------------
     How long the campaign sat in each stage, asked for by the user on
     2026-09-26: created until published, the client's selection until they
     confirmed, confirmed until production began, production until the last
     booking was completed. Read off what the database stamped (the
     campaign's state_log, the client's confirmation, each booking's
     confirmed_at and completed_at) and never stored. A stage whose start the
     record does not hold is left out rather than guessed: campaigns made
     before the clock have no log of their earlier moves. */
  function hoursWord(ms) {
    var h = ms / 3600000;
    if (h < 1) return 'Under 1 hour';
    if (h < 48) return Math.round(h) + ' h';
    var d = Math.floor(h / 24), r = Math.round(h - d * 24);
    if (r === 24) { d += 1; r = 0; }
    return d + ' days' + (r ? ' ' + r + ' h' : '');
  }
  function campMilestones(c) {
    var log = Array.isArray(c.state_log) ? c.state_log : [];
    function first(st) {
      var hit = log.filter(function (e) { return e && e.state === st && e.at; })
        .map(function (e) { return e.at; }).sort()[0];
      return hit || null;
    }
    var opts = state.options || [];
    var confirmedAts = opts.map(function (o) { return o.confirmed_at; }).filter(Boolean).sort();
    var done = opts.filter(function (o) { return CHARGED.indexOf(o.state) > -1; });
    var complete = done.length && done.every(function (o) { return o.state === 'completed' && o.completed_at; })
      ? done.map(function (o) { return o.completed_at; }).sort().pop() : null;
    var client = (state.confirms || []).map(function (k) { return k.created_at; }).filter(Boolean).sort()[0] || null;
    var prod = first('production') || confirmedAts[0] || null;
    return {
      created: c.created_at || null,
      published: first('open'),
      confirmed: client,
      production: prod,
      completed: complete
    };
  }
  function paintCampTiming(c) {
    var block = $('campTimeBlock'), box = $('campTimeRail');
    if (!block || !box) return;
    var m = campMilestones(c), now = new Date().toISOString();
    var steps = [
      ['Draft', m.created, m.published],
      ['Open for selection', m.published, m.confirmed],
      ['Confirming creators', m.confirmed, m.production],
      ['In production', m.production, m.completed]
    ];
    var rows = [];
    steps.forEach(function (s, i) {
      if (!s[1]) return;
      var later = steps.slice(i + 1).some(function (n) { return n[1]; });
      var end = s[2] || (later ? null : now);
      if (!end) return;
      var running = !s[2];
      rows.push('<div class="tl-row tl-stage' + (running ? ' is-now' : '') + '">' +
        '<span class="tl-lead"><span class="tl-what">' + esc(s[0]) + '</span>' +
          '<span class="tl-when">' + esc(niceDate(String(s[1]).slice(0, 10))) + '</span></span>' +
        '<span class="tl-span">' + esc(hoursWord(new Date(end) - new Date(s[1])) + (running ? ' so far' : '')) + '</span></div>');
    });
    if (m.created && rows.length) {
      var endAll = m.completed || now;
      rows.push('<div class="tl-rule"></div><div class="tl-row tl-date">' +
        '<span class="tl-lead"><span class="tl-what">' + (m.completed ? 'Total' : 'Total so far') + '</span></span>' +
        '<span class="tl-span">' + esc(hoursWord(new Date(endAll) - new Date(m.created))) + '</span></div>');
    }
    block.hidden = !rows.length;
    box.innerHTML = rows.join('');
  }

  function railMoney(label, value, cls) {
    return '<div' + (cls ? ' class="' + cls + '"' : '') + '><dt>' + esc(label) +
      '</dt><dd>' + esc(value) + '</dd></div>';
  }

  /* Finished bookings (Posted, Completed) follow the live work (2026-11-03):
     what still needs the team leads the list. */
  function cardRank(o) {
    if (isLive(o) && (o.state === 'posted' || o.state === 'completed')) return 1.5;
    if (isLive(o)) return 0;                                   // the live work
    if (o.state === 'shortlisted') return 1;                   // chosen, awaiting accept
    if (o.state === 'withdrawn' || o.state === 'replaced') return 3;
    return 2;                                                  // still on offer
  }

  function stat(label, value, cls) {
    return '<div class="stat' + (cls ? ' ' + cls : '') + '"><b>' + esc(String(value)) +
      '</b><span>' + esc(label) + '</span></div>';
  }

  function tallyCell(label, value) {
    return '<div class="tally-cell"><b>' + esc(String(value)) + '</b><span>' + esc(label) + '</span></div>';
  }

  /* The rate is this campaign's, so it is changed here and nowhere else. Once
     the client has accepted at a number, that number is what they agreed to,
     and the editor goes away. */
  function editRate(card, o) {
    var body = card.querySelector('.kstep-terms');
    if (body.querySelector('.rate-edit')) return;
    var ed = document.createElement('div');
    ed.className = 'rate-edit';
    ed.innerHTML =
      platformBoxes(platformsOf(o)) +
      '<span class="slugfield"><span class="slugfield-pre">' + esc(MON.sign(mkt())) + '</span>' +
      '<input class="input is-pre" type="number" inputmode="decimal" min="0" step="10" value="' + esc(o.rate) + '"></span>' +
      '<button class="btn btn-sm btn-quiet" type="button">Cancel</button>' +
      '<button class="btn btn-sm btn-primary" type="button">Save</button>';
    body.appendChild(ed);
    // The platform boxes are inputs too and come first; this is the number.
    var input = ed.querySelector('input[type="number"]');
    input.focus(); input.select();
    ed.querySelectorAll('button')[0].addEventListener('click', function () { ed.remove(); });
    ed.querySelectorAll('button')[1].addEventListener('click', function () {
      var rate = Number(input.value || 0);
      var plats = readBoxes(ed);
      if (!rate || rate <= 0) { cardSay(o, 'Enter a rate above zero.', 'err'); input.focus(); return; }
      if (!plats.length) { cardSay(o, 'Tick at least one platform.', 'err'); return; }
      /* The price is set by the database (`campaign_option_rate_set`). */
      (rate === Number(o.rate) ? Promise.resolve(null) : rateSet(o.id, rate)).then(function (said) {
          if (said) { cardSay(o, said, 'err'); return; }
          return setPlats(o.id, plats).then(function (fault) {
          if (fault) { cardSay(o, fault, 'err'); loadOptions(); return; }
          log('campaign.rate', logOf(), ((o.creators || {}).name || 'A creator') + ' · ' +
              money(o.rate) + ' → ' + money(rate) + ' · ' + plats.map(platWord).join(', '));
          cardSay(o, '');
          loadOptions();
          });
        }).catch(function (e) { cardSay(o, (e && e.message) || String(e), 'err'); });
    });
  }

  /* A client who answers on WhatsApp has still chosen. This is how that choice
     gets into the record, and the lock records that it was keyed in by us. */
  function keyIn(o, to) {
    var name = (o.creators || {}).name || '';
    var chosen = state.options.filter(function (x) { return x.state === 'shortlisted'; }).length;
    var booked = state.options.filter(isLive).length;
    if (to === 'shortlisted' && chosen + booked >= state.campaign.slots) {
      cardSay(o, 'All creators are booked.', 'err');
      return;
    }
    db.from('campaign_options').update({ state: to }).eq('id', o.id).select('id').then(function (r) {
      if (r.error) { cardSay(o, r.error.message, 'err'); return; }
      if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
      log(to === 'shortlisted' ? 'campaign.keyed' : 'campaign.unkeyed', logOf(), name);
      cardSay(o, '');
      loadOptions();
    });
  }

  /* Remove takes an offered creator off the options the client chooses
     from (a row of this campaign alone), asks nothing, and offers Undo where
     it happened, which puts the same row back (2026-10-22, CMP-4). */
  function dropOption(o) {
    var name = (o.creators && o.creators.name) || 'Creator';
    var key = 'card:' + o.id;
    db.from('campaign_options').delete().eq('id', o.id).select('id').then(function (r) {
      if (r.error || !(r.data || []).length) {
        say(key, r.error ? r.error.message : 'Not removed. The database refused the request.', 'err');
        loadOptions();
        return;
      }
      log('campaign.unoffered', logOf(), name + ' · removed');
      loadOptions();
      undoBar(name + ' removed.', function () {
        /* Below `campaigns.rate` the database puts the list price back. */
        var back = { id: o.id, campaign_id: o.campaign_id, creator_id: o.creator_id, state: o.state, position: o.position };
        if (mayRate('work') && o.rate != null) back.rate = o.rate;
        db.from('campaign_options').insert(back).select('id').then(function (u) {
          if (u.error || !(u.data || []).length) {
            cardSay(o, 'Not restored. The database refused the request.', 'err');
            return;
          }
          return setPlats(o.id, platformsOf(o));
        }).then(function (fault) {
          if (fault === undefined) return;
          if (fault) cardSay(o, fault, 'err');
          log('campaign.offered', logOf(), name + ' · restored');
          loadOptions();
        }).catch(function (e) { cardSay(o, (e && e.message) || String(e), 'err'); });
      }, $('showAddOption') ? $('showAddOption').closest('.viewhead') : null);
    }).catch(function (e) { say(key, (e && e.message) || String(e), 'err'); loadOptions(); });
  }

  /* ---- Add creators --------------------------------------------------------
     A sheet over the Creators pane (the user, 2026-10-10: the panel's list was
     "messy … no proper grouping"). The Creators List is drawn in the fee bands
     the list itself uses, those already in this campaign in a card of their
     own at the foot; a tick opens the creator's rate and platforms in place,
     prefilled from the list, and one Add offers every ticked creator at once.
     A creator withdrawn or replaced on this campaign is offered again from the
     same list: the database holds one row a creator a campaign, so the offer
     is that row moved back to the options, its reason cleared. New creator is
     the strip's second view. */
  var addPick = {};        // creator id -> { rate, plats, links } while the sheet is open
  var addTab = 'list';
  function reofferable(o) {
    return (o.state === 'withdrawn' || o.state === 'replaced') && !o.goodwill;
  }
  function platsOfCreator(c) {
    var plats = (c.creator_profiles || []).map(function (p) { return API.platformKey(p.platform); });
    return plats.filter(function (v, i) { return plats.indexOf(v) === i; });
  }
  function acTab(which) {
    addTab = which;
    var list = which === 'list';
    $('optionTabList').classList.toggle('is-on', list);
    $('optionTabList').setAttribute('aria-pressed', String(list));
    $('ncToggle').classList.toggle('is-on', !list);
    $('ncToggle').setAttribute('aria-pressed', String(!list));
    $('optionBar').hidden = !list;
    $('optionPick').hidden = !list;
    $('optionAdd').hidden = !list;
    $('optionCount').hidden = !list;
    $('ncBox').hidden = list;
    $('ncSave').hidden = list;
    msg('optionMsg', '');
  }
  function openAddCreators(restoring) {
    if (!restoring) { addPick = {}; resetNc(); $('optionSearch').value = ''; $('optionPlatform').value = 'all'; }
    acTab('list');
    msg('optionMsg', '');
    paintSum();
    if (!state.creators.length) UI.skeleton($('optionPick'), 4);
    window.ADspaceSheet.show($('addOptionBox'), {
      opener: $('showAddOption'),
      onClose: function () { addPick = {}; ncDraft.clear(); }
    });
    ncDraft.note({ campaign: state.campaign.id });
    /* Nothing is focused when the sheet opens: on a phone a field taking
       focus raises the keyboard over the list somebody came to read. */
    loadRoster(paintPicker);
  }
  function shutAddCreators() {
    if (window.ADspaceSheet.isOpen($('addOptionBox'))) window.ADspaceSheet.close();
    $('addOptionBox').hidden = true;
    addPick = {};
  }
  $('showAddOption').addEventListener('click', function () { openAddCreators(false); });
  $('optionCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('optionClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('optionTabList').addEventListener('click', function () { acTab('list'); });
  $('ncToggle').addEventListener('click', function () { acTab('new'); });
  $('optionSearch').addEventListener('input', paintPicker);
  $('optionPlatform').addEventListener('change', paintPicker);

  /* The count and the sum of the rates ticked, beside Add. */
  function paintSum() {
    var ids = Object.keys(addPick);
    var total = 0, priced = true;
    ids.forEach(function (id) {
      var r = Number(addPick[id].rate || 0);
      if (r > 0) total += r; else priced = false;
    });
    if (!mayRate('work')) priced = false;
    $('optionCount').textContent = !ids.length ? ''
      : ids.length + ' selected' + (priced ? ' · ' + money(total) : '');
    $('optionAdd').textContent = !ids.length ? 'Add creators'
      : 'Add ' + ids.length + (ids.length === 1 ? ' creator' : ' creators');
  }

  function paintPicker() {
    var box = $('optionPick');
    if (!box || !state.campaign) return;
    var inCamp = {};
    state.options.forEach(function (o) { inCamp[o.creator_id] = o; });
    var q = ($('optionSearch').value || '').trim().toLowerCase();
    var plat = $('optionPlatform').value || 'all';
    var narrowed = Boolean(q) || plat !== 'all';
    var match = function (c) {
      if (plat !== 'all' && !(c.creator_profiles || []).some(function (p) { return p.platform === plat; })) return false;
      if (!q) return true;
      var hay = c.name + ' ' + (c.creator_profiles || []).map(function (p) { return p.handle || p.url; }).join(' ');
      return hay.toLowerCase().indexOf(q) > -1;
    };
    /* A creator stood down is not booked, so is not offered; one ticked
       before the list was cut stays ticked, off screen, until Add or Cancel. */
    var addable = [], held = [];
    state.creators.forEach(function (c) {
      var o = inCamp[c.id];
      if (o && !reofferable(o)) { if (match(c)) held.push(c); return; }
      if (c.active === false || !match(c)) return;
      addable.push(c);
    });
    box.innerHTML = '';
    if (!state.creators.length) {
      UI.emptyLine(box, 'No creators.', 'Add creator', function () { acTab('new'); });
      return;
    }
    if (!addable.length && !held.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        $('optionSearch').value = ''; $('optionPlatform').value = 'all'; paintPicker();
      });
      return;
    }
    var GRP = window.ADspaceGroup;
    var byName = function (a) {
      return a.slice().sort(function (x, y) { return String(x.name || '').localeCompare(String(y.name || '')); });
    };
    var groups = BANDS.map(function (band) {
      return [band[2], band[0], byName(addable.filter(function (c) { return band[1](Number(c.client_rate || 0)); })), false];
    });
    groups.push(['held', 'Already in this campaign', byName(held), true]);
    var all = addable.length + held.length;
    groups.forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(GRP.section({
        route: 'addcreators', key: g[0], name: g[1], count: g[2].length,
        shut: !narrowed && GRP.shut('addcreators', g[0], g[3], g[2].length === all),
        table: function () {
          var t = document.createElement('div');
          t.className = 'crm-table softpanel ac-table';
          GRP.more(t, g[2], 30, 'creators', function (c) {
            return g[0] === 'held' ? heldRow(c, inCamp[c.id]) : pickRow(c, inCamp[c.id]);
          });
          return t;
        }
      }));
    });
  }

  function metaOf(c) {
    var bits = (c.creator_profiles || []).map(function (p) {
      var h = String(p.handle || '');
      var same = h.toLowerCase() === String(c.name || '').trim().toLowerCase();
      return (platWord(p.platform)) + (h && h.length <= 18 && !same ? ' ' + h : '');
    });
    var rec = state.record && state.record[c.id];
    if (rec && rec.on.length) bits.push(rec.on.length + (rec.on.length === 1 ? ' campaign' : ' campaigns'));
    return bits;
  }

  function heldRow(c, o) {
    var row = document.createElement('div');
    row.className = 'ac-row is-in';
    row.innerHTML = '<div class="ac-pick">' +
      '<span class="ac-who"><span class="ac-name">' + esc(c.name) + '</span>' +
        '<span class="ac-meta">' + esc(metaOf(c).concat(o.rate ? ['Offered at ' + money(o.rate)] : []).join(' · ')) + '</span></span>' +
      '<span class="chip ' + W.tone(o.state) + '">' + esc((OPTION_WORD[o.state] || [o.state])[0]) + '</span></div>';
    return row;
  }

  function pickRow(c, o) {
    var row = document.createElement('div');
    var p = addPick[c.id];
    row.className = 'ac-row' + (p ? ' is-on' : '');
    row.setAttribute('data-creator', c.id);
    var meta = metaOf(c);
    if (o) meta.push((o.state === 'replaced' ? 'Replaced' : 'Withdrawn') + ' from this campaign');
    row.innerHTML = '<label class="ac-pick">' +
      '<input type="checkbox" class="ac-tick" data-nodraft' + (p ? ' checked' : '') + '>' +
      '<span class="ac-who"><span class="ac-name">' + esc(c.name) + '</span>' +
        (meta.length ? '<span class="ac-meta">' + esc(meta.join(' · ')) + '</span>' : '') + '</span>' +
      '<span class="ac-rate">' + (c.client_rate ? esc(rateFromList(c.client_rate) != null ? money(rateFromList(c.client_rate))
                                                                              : MON.money(c.client_rate))
                                               : '<span class="muted">On quote</span>') + '</span>' +
      '</label>';
    if (p) row.appendChild(pickMore(c, p));
    row.querySelector('.ac-tick').addEventListener('change', function () {
      var r = rateFromList(c.client_rate);
      if (this.checked) addPick[c.id] = { rate: r != null ? String(r) : '', plats: platsOfCreator(c), links: {} };
      else delete addPick[c.id];
      msg('optionMsg', this.checked && c.client_rate && r == null ? FX_UNSET : '', this.checked && c.client_rate && r == null ? 'warn' : '');
      var fresh = pickRow(c, o);
      row.parentNode.replaceChild(fresh, row);
      fresh.querySelector('.ac-tick').focus({ preventScroll: true });
      paintSum();
    });
    return row;
  }

  /* What a tick opens: the rate for this campaign and where they post, both
     prefilled from the creator. A platform with no link opens into its field,
     and what is typed is saved to the creator so it is asked for once. */
  function pickMore(c, p) {
    var more = document.createElement('div');
    more.className = 'ac-more';
    /* Below `campaigns.rate` Edit the booking takes the list price, set by
       the database: no field for it. */
    more.innerHTML = (!mayRate('work') ? '' :
      '<div class="ac-ratefield"><span class="field-label">Client rate</span>' +
        '<span class="slugfield"><span class="slugfield-pre">' + esc(MON.sign(mkt())) + '</span>' +
        '<input class="input input-sm is-pre pickrate" type="number" inputmode="decimal" min="0" step="10" data-nodraft ' +
        'aria-label="Client rate for ' + esc(c.name) + ' on this campaign" placeholder="360" value="' + esc(p.rate) + '"></span></div>') +
      '<div class="ac-platfield"><span class="field-label">Platforms</span>' + platformBoxes(p.plats, true) + '</div>';
    var have = {};
    (c.creator_profiles || []).forEach(function (pr) { have[API.platformKey(pr.platform)] = true; });
    var askLinks = function () {
      Array.prototype.forEach.call(more.querySelectorAll('.pbox'), function (box) {
        var tick = box.querySelector('.pbox-tick input');
        var field = box.querySelector('.pbox-link');
        if (!field) return;
        var need = tick.checked && !have[tick.value];
        box.classList.toggle('needs-link', need);
        field.disabled = !need;
        field.setAttribute('data-nodraft', '');
        if (need) field.value = p.links[tick.value] || '';
        else { field.value = ''; delete p.links[tick.value]; }
      });
    };
    askLinks();
    if (more.querySelector('.pickrate')) more.querySelector('.pickrate').addEventListener('input', function () { p.rate = this.value; paintSum(); });
    Array.prototype.forEach.call(more.querySelectorAll('.pbox-tick input'), function (b) {
      b.setAttribute('data-nodraft', '');
      b.addEventListener('change', function () { p.plats = readBoxes(more); askLinks(); });
    });
    Array.prototype.forEach.call(more.querySelectorAll('.pbox-link'), function (f) {
      f.addEventListener('input', function () { p.links[f.getAttribute('data-p')] = f.value; });
    });
    return more;
  }

  /* One press offers every ticked creator: one insert for those new to the
     campaign, the row moved back for one withdrawn or replaced here, then any
     link typed saved to its creator. A refusal is named in the sheet and
     nothing is half added; what follows the offer (a link) is named under the
     pane once the sheet has shut. */
  $('optionAdd').addEventListener('click', function () {
    var btn = this;
    var inCamp = {};
    state.options.forEach(function (o) { inCamp[o.creator_id] = o; });
    var byId = {};
    state.creators.forEach(function (c) { byId[c.id] = c; });
    var list = Object.keys(addPick).filter(function (id) { return byId[id]; }).map(function (id) {
      var p = addPick[id];
      return { c: byId[id], o: inCamp[id] || null, rate: Number(p.rate || 0), plats: p.plats.slice(),
               links: Object.keys(p.links).map(function (k) { return (p.links[k] || '').trim(); })
                 .filter(function (u) { return u; }) };
    });
    if (!list.length) { msg('optionMsg', 'Tick at least one creator.', 'err'); $('optionMsg').scrollIntoView({ block: 'nearest' }); return; }
    /* A refusal is said on the creator's own row, brought into view with
       focus on what it names; the line under the sheet's list was out of
       sight and the press read as dead (2026-10-14, audit CAMP-2). */
    function rowRefuse(id, text, sel) {
      msg('optionMsg', '');
      Array.prototype.forEach.call($('optionPick').querySelectorAll('.camp-rowmsg'), function (m) { m.remove(); });
      var row = $('optionPick').querySelector('.ac-row[data-creator="' + id + '"]');
      if (!row || row.offsetParent === null) {
        msg('optionMsg', text, 'err');
        $('optionMsg').scrollIntoView({ block: 'nearest' });
        return;
      }
      var line = document.createElement('p');
      line.className = 'msg err camp-rowmsg';
      line.setAttribute('role', 'alert');
      line.textContent = text;
      (row.querySelector('.ac-more') || row).appendChild(line);
      var clear = function () { line.remove(); row.removeEventListener('change', clear); row.removeEventListener('input', clear); };
      row.addEventListener('change', clear);
      row.addEventListener('input', clear);
      row.scrollIntoView({ block: 'nearest' });
      var f = sel && row.querySelector(sel);
      if (f) f.focus({ preventScroll: true });
    }
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x.plats.length) { rowRefuse(x.c.id, 'Tick a platform for ' + x.c.name + ' to post on.', '.pbox-tick input'); return; }
      if (!x.rate || x.rate <= 0) {
        rowRefuse(x.c.id, mayRate('work') ? 'Set the client rate for ' + x.c.name + '.'
          : 'Set the client rate for ' + x.c.name + ' in the Creators List.', '.pickrate');
        return;
      }
      var bad = x.links.filter(function (u) { return !readProfile(u); });
      if (bad.length) { rowRefuse(x.c.id, 'Not a profile link for ' + x.c.name + ': ' + bad[0], '.pbox-link:not([disabled])'); return; }
      if (x.o && !reofferable(x.o)) { rowRefuse(x.c.id, x.c.name + ' is already in this campaign.', '.ac-tick'); return; }
    }
    btn.disabled = true;
    offerCreators(list, 'optionMsg', function () { btn.disabled = false; });
  });

  function offerCreators(list, msgId, done) {
    var fresh = list.filter(function (x) { return !x.o; });
    var again = list.filter(function (x) { return x.o; });
    var pos = state.options.length;
    /* Below `campaigns.rate` Edit no price is sent: the database writes the
       list price. */
    var priced = mayRate('work');
    var rows = fresh.map(function (x, i) {
      var row = { campaign_id: state.campaign.id, creator_id: x.c.id, state: 'option', position: pos + i };
      if (priced) row.rate = x.rate;
      return row;
    });
    var insert = rows.length
      ? db.from('campaign_options').insert(rows).select('id, creator_id')
      : Promise.resolve({ data: [] });
    insert.then(function (r) {
      if (r.error || (r.data || []).length !== rows.length) {
        done();
        msg(msgId, r.error && /duplicate|unique/i.test(r.error.message)
          ? 'A selected creator is already in this campaign. The latest list is now shown.'
          : (r.error ? r.error.message : 'Not added. The database refused the request.'), 'err');
        loadOptions(); loadRoster(paintPicker);
        return;
      }
      var added = r.data || [];
      /* Each new booking's platforms, written once it stands. */
      return Promise.all(added.map(function (a) {
        var x = fresh.filter(function (y) { return y.c.id === a.creator_id; })[0];
        return setPlats(a.id, x ? x.plats : []).then(function (fault) { return fault ? (x ? x.c.name + ': ' : '') + fault : null; });
      })).then(function (platFaults) {
      platFaults = platFaults.filter(Boolean);
      if (added.length) {
        log('campaign.offered', logOf(), fresh.filter(function (x) {
          return added.some(function (a) { return a.creator_id === x.c.id; });
        }).map(function (x) { return x.c.name; }).join(', '));
      }
      var was = [];
      return Promise.all(again.map(function (x) {
        return db.from('campaign_options')
          .update({ state: 'option', drop_reason: null, position: pos + rows.length + again.indexOf(x) })
          .eq('id', x.o.id).select('id').then(function (u) {
            if (u.error || !(u.data || []).length) return x.c.name;
            was.push({ id: x.o.id, state: x.o.state, drop_reason: x.o.drop_reason || null, rate: x.o.rate, platforms: platformsOf(x.o) });
            log('campaign.reinstated', logOf(), x.c.name + ' · offered again');
            /* The new price, once the booking is offered again. */
            var priceIt = priced && Number(x.rate) !== Number(x.o.rate) ? rateSet(x.o.id, x.rate) : Promise.resolve(null);
            return priceIt.then(function (said) {
              if (said) platFaults.push(x.c.name + ': ' + said);
              return setPlats(x.o.id, x.plats);
            }).then(function (fault) { if (fault) platFaults.push(x.c.name + ': ' + fault); return null; });
          });
      })).then(function (refused) {
        refused = refused.filter(Boolean);
        return Promise.all(list.filter(function (x) { return x.links.length; }).map(function (x) {
          var held = (x.c.creator_profiles || []).map(function (p) { return p.url; });
          return db.rpc('creator_save_profiles', { p_creator: x.c.id, p_profiles: held.concat(x.links) }).then(function (res) {
            var d = (res && res.data) || {};
            if (!res.error && !d.error) return null;
            return x.c.name + (d.error === 'taken' ? ': the link belongs to another creator' : ': the link was not saved');
          }, function () { return x.c.name + ': the link was not saved'; });
        })).then(function (linkFaults) {
          done();
          var n = added.length + was.length;
          unpickedOpen[state.campaign.id] = true;
          if (msgId === 'ncMsg') resetNc();
          shutAddCreators();
          ncDraft.clear();
          var faults = refused.map(function (nm) { return nm + ' was not offered again.'; })
            .concat(linkFaults.filter(Boolean).map(function (f) { return f + '.'; }))
            .concat(platFaults);
          msg('campWorkMsg', faults.join(' '), faults.length ? 'warn' : '');
          loadOptions(); loadRoster();
          if (!n) return;
          var names = list.filter(function (x) {
            return added.some(function (a) { return a.creator_id === x.c.id; }) ||
              was.some(function (w) { return x.o && w.id === x.o.id; });
          }).map(function (x) { return x.c.name; });
          undoBar((n === 1 ? names[0] + ' added.' : n + ' creators added.'), function () {
            undoOffer(added.map(function (a) { return a.id; }), was, names);
          }, $('showAddOption').closest('.viewhead'));
        });
      });
      });
    }).catch(function (e) {
      done();
      msg(msgId, (e && e.message) || String(e), 'err');
    });
  }

  /* Undo takes away the offers just made and puts a creator offered again
     back where they were. */
  function undoOffer(ids, was, names) {
    var go = ids.length
      ? db.from('campaign_options').delete().in('id', ids).select('id')
      : Promise.resolve({ data: [] });
    var refused = false;
    go.then(function (r) {
      if (r.error || (r.data || []).length !== ids.length) refused = true;
      else if (ids.length) log('campaign.unoffered', logOf(), (names || []).join(', ') + ' · undone');
      return Promise.all(was.map(function (w) {
        /* The price back first, while the booking is still offered
           (`campaign_option_rate_set` refuses one agreed). */
        var priceBack = mayRate('work') && w.rate != null ? rateSet(w.id, w.rate) : Promise.resolve(null);
        return priceBack.then(function (said) {
          if (said) return { error: { message: said } };
          return db.from('campaign_options').update({ state: w.state, drop_reason: w.drop_reason }).eq('id', w.id).select('id');
        }).then(function (q) {
            if (q.error || !(q.data || []).length) return q;
            return setPlats(w.id, w.platforms).then(function (fault) { return fault ? { error: { message: fault } } : q; });
          });
      }));
    }).then(function (back) {
      /* A creator offered again whose row the write did not reach is named
         as not undone, never passed over (review 2026-11-24). */
      if ((back || []).some(function (q) { return q.error || !(q.data || []).length; })) refused = true;
      if (refused) msg('campWorkMsg', 'Not undone. The database refused the request.', 'err');
      loadOptions();
    })
      .catch(function (e) { msg('campWorkMsg', (e && e.message) || String(e), 'err'); loadOptions(); });
  }

  // ---- A new creator, made from inside the campaign ----------------------
  function resetNc() {
    $('ncName').value = ''; $('ncRate').value = '';
    var rl = document.querySelector('label[for="ncRate"]');
    if (rl) rl.textContent = 'Client rate for this campaign (' + MON.sign(mkt()) + ')';
    $('ncProfRows').innerHTML = '';
    $('ncProfRows').appendChild(profRow(null, NC_CTX));
    $('ncPlatforms').innerHTML = platformBoxes([]);
    msg('ncDupe', ''); msg('ncMsg', '');
  }
  // A recognised link ticks its platform. It never unticks one, so a box
  // someone cleared on purpose stays cleared.
  function tickFromLinks() {
    var box = $('ncPlatforms');
    if (!box) return;
    profValues(NC_CTX).forEach(function (p) {
      var input = box.querySelector('.pbox input[value="' + CSS.escape(API.platformKey(p.platform)) + '"]');
      if (input && !input.dataset.cleared) input.checked = true;
    });
  }
  $('ncPlatforms').addEventListener('change', function (e) {
    if (e.target.type === 'checkbox' && !e.target.checked) e.target.dataset.cleared = '1';
  });
  $('ncAddProf').addEventListener('click', function () { $('ncProfRows').appendChild(profRow(null, NC_CTX)); });
  $('ncName').addEventListener('input', function () { warnDupes(NC_CTX); });

  $('ncSave').addEventListener('click', function () {
    var name = ($('ncName').value || '').trim();
    var rate = Number($('ncRate').value || 0);
    if (!name) { msg('ncMsg', 'Enter a name.', 'err'); return; }
    if (!rate || rate <= 0) { msg('ncMsg', 'Set the rate for this campaign.', 'err'); return; }
    var raw = Array.prototype.slice.call(document.querySelectorAll('#ncProfRows .prof-url'))
      .map(function (i) { return i.value.trim(); }).filter(Boolean);
    var bad = raw.filter(function (u) { return !readProfile(u); });
    if (bad.length) { msg('ncMsg', 'Unrecognised profile links: ' + bad.join(', '), 'err'); return; }
    var plats = readBoxes($('ncPlatforms'));
    if (!plats.length) { msg('ncMsg', 'Tick at least one platform.', 'err'); return; }

    // Kept in the creators list with this as her usual rate, since it is the only
    // number known for her yet. The offer carries it independently.
    var saveBtn = this;
    saveBtn.disabled = true;
    /* The Creators List keeps its rate in RM: an S$ figure is turned back
       at the rate in Tax and terms, else the list's rate is left unset. */
    var fx = campFx();
    var listRate = fx === null ? rate : fx ? Math.round(rate * fx * 100) / 100 : null;
    db.from('creators').insert({ name: name, client_rate: listRate, created_by: who() || null })
      .select().single().then(function (r) {
        if (r.error) { saveBtn.disabled = false; msg('ncMsg', r.error.message, 'err'); return; }
        var created = r.data;
        var offer = function (res) {
          var d = (res && res.data) || {};
          if (res && (res.error || d.error)) {
            saveBtn.disabled = false;
            msg('ncMsg', res.error ? res.error.message
              : d.error === 'taken' ? 'This profile belongs to another creator: ' + (d.url || '')
              : 'Not a profile link: ' + (d.url || ''), 'err');
            return;
          }
          log('creator.added', { name: name, creator: created.id }, 'from a campaign');
          created.client_rate = listRate;
          /* Offered through the one path every tick takes, so the sheet
             shuts and Undo is drawn the same way. */
          offerCreators([{ c: created, o: null, rate: rate, plats: plats, links: [] }], 'ncMsg', function () {
            $('ncSave').disabled = false;
          });
        };
        if (!raw.length) offer(null);
        else db.rpc('creator_save_profiles', { p_creator: created.id, p_profiles: raw }).then(offer);
      });
  });

  /* ---- Production --------------------------------------------------------
     The pipeline, and what each step is waiting on. Order matters: it is what
     "next" means, and what the client-facing chip is derived from. */
  /* The line forward. `changes` is deliberately not on it: it is a branch the
     client causes off `reviewing`, not a step towards being done. Putting it
     in the sequence made "next" walk reviewing → changes → reviewing forever. */
  var PIPELINE = ['confirmed', 'pending_visit', 'pending_draft', 'submitted',
                  'reviewing', 'scheduled', 'posted', 'completed'];
  var IN_PRODUCTION = PIPELINE.concat(['changes']);

  /* The step is named for where the work is; the button is named for what
     pressing it does. "Reviewing →" on a card sitting at Submitted says
     nothing about who is about to see it, and releasing a draft to a client
     is the one move on this card that cannot be taken back quietly. */
  var ADVANCE_WORD = { submitted: 'Mark submitted', reviewing: 'Release to client' };

  /* THE QUALITY CHECK BEFORE A CLIENT SEES THE WORK.
     Release is the only move on this card a client sees the moment it is
     made, and until now it was one press. These are the team's own checks,
     in the order somebody watches a video: what is written on it, then who
     it is for, then how it plays. All of them are required — a check that
     can be skipped is a check nobody makes — and the count says how far it
     has got, so a control that will not move is never a mystery.

     They are stated here and nowhere else. A list somebody can edit on a
     settings page is a later thing and would need a table; what this needed
     first was the gate. */
  /* Nine checks in three groups of three, not fourteen in three uneven ones.
     Every risk the first pass named is still here; what changed is that
     checks of the same kind are read and ticked together, because a person
     watching a video for spelling is watching it for brand names in the same
     pass and ticking them separately is two presses for one act. Fourteen
     rows also overran the sheet on a phone. Nothing that costs money or takes
     a post down was dropped: the ad label, the safe area, the duration, music
     licensing, prices and terms, and a competitor in shot are all still
     required. */
  var QC_CHECKS = [
    ['Copy and facts', [
      'Spelling, grammar and brand names correct',
      'Client name, location, contact details, campaign name and dates correct',
      'Prices, offers and terms correct'
    ]],
    ['The brief', [
      'Caption, hashtags, mentions and call to action match the brief',
      'Paid partnership label where required',
      'No competitor brands or third parties visible'
    ]],
    ['The file', [
      'Correct cut and aspect ratio, nothing important under the platform\'s overlays',
      'Duration within the platform\'s limit, audio audible throughout, music cleared',
      'Visual flow, no lag or dropped frames'
    ]]
  ];
  function qcAll() {
    return QC_CHECKS.reduce(function (a, g) { return a.concat(g[1]); }, []);
  }

  /* Whose round a `changes` is. The client's own decision is stamped by
     review_draft; a round the team sent back is stamped here. Rows that
     predate the column can only be the client's. */
  function changesBy(o) { return o.changes_by || 'client'; }

  // Product seeding has no visit. Asking for a location would mean typing N/A
  // into a box forever, so the same fields are labelled for what they are.
  function isDelivery() {
    return (state.campaign || {}).push_format === 'seeding';
  }
  /* The summary's date slot, said as what is not set yet (2026-10-15: the
     bare Visit read as an instruction). */
  function visitWord() { return isDelivery() ? 'Delivery' : 'Date'; }
  /* The client's six steps under a booked creator (2026-10-08): the same
     track, words and map the client's own page reads (ADspaceIcons), so a
     colleague on a call sees what the client sees; the Step column keeps the
     team's own word. A creator not yet booked, or withdrawn, has none. */
  function stepsLine(o, dead) {
    var I = window.ADspaceIcons, words = W && W.en && W.en.journey;
    var at = I && I.stepOf ? I.stepOf(o.state) : null;
    /* A finished booking says Completed in its Step column and nothing more:
       a full track under every one repeated it (the user, 2026-10-11). */
    if (dead || at == null || !words || o.state === 'completed') return '';
    words = words.slice();
    if (isDelivery()) words[1] = W.en.journeyDelivery || words[1];
    return '<div class="kcard-steps"><span aria-hidden="true"></span>' + I.journey(words, at) + '</div>';
  }

  function nextState(s) {
    // Re-uploaded after edits, which lands with us again and not with the client.
    if (s === 'changes') return 'submitted';
    var i = PIPELINE.indexOf(s);
    return i > -1 && i < PIPELINE.length - 1 ? PIPELINE[i + 1] : null;
  }

  /* Every step forward has a step back. Things go wrong, a status gets clicked
     twice, a client asks to undo: none of that should mean deleting the
     campaign and building it again. */
  function prevState(s, o) {
    // The branch folds back to whichever side raised it.
    if (s === 'changes') return (o && changesBy(o) === 'team') ? 'submitted' : 'reviewing';
    var i = PIPELINE.indexOf(s);
    return i > 0 ? PIPELINE[i - 1] : null;             // confirmed is the floor
  }
  function wordFor(s) { return (OPTION_WORD[s] || [s])[0]; }

  function isLive(o) { return IN_PRODUCTION.indexOf(o.state) > -1; }

  // Reads the same way it does on the client's page.
  function niceDate(d) {
    if (!d) return '';
    return ADspaceClock.date(d) || String(d);
  }

  var TICK = window.ADspaceIcons.glyph('check');
  var DOTS = window.ADspaceIcons.glyph('more');

  function field(label, id, value, type, ph, cls) {
    return '<label class="kfield ' + (cls || '') + '"><span>' + esc(label) + '</span>' +
      '<input class="input" data-f="' + id + '" type="' + (type || 'text') + '" value="' +
      esc(value == null ? '' : value) + '" placeholder="' + esc(ph || '') + '"></label>';
  }

  /* A value the reader may not change, drawn as words under its label,
     never a disabled field (2026-10-14, audit CAMP-1). Nothing when empty. */
  function readKfield(label, value, wide) {
    if (value == null || String(value).trim() === '') return '';
    return '<div class="kfield' + (wide === false ? '' : ' kfield-wide') + '"><span>' + esc(label) + '</span>' +
      '<p class="kread">' + esc(value) + '</p></div>';
  }

  /* The exceptional actions. They used to be buttons in the row, at the same
     weight as Save, which is the wrong weight for something that happens a few
     times a year. A menu says "there is more here" without shouting it. */
  /* Each item carries its group from the standard's one table
     (`ADspaceMenu.groupOf`); `tidy` orders, separates and reds them. */
  function menuItem(action, label, cls, need) {
    return window.ADspaceMenu.item(action, label, need);
  }

  /* The campaign record carries no creator payment (the user, 2026-11-25):
     it may be shown to a client, so no booking draws a bill or its state,
     no ⋯ opens a bill and the rail holds no Creator payments block. That
     work is Creators > Payments' and the creator's own page's. */

  function cardMenu(o) {
    var items = '';
    var w = mayWork();
    if (w && (o.state === 'option' || o.state === 'backup')) {
      items += menuItem('pick', 'Confirm for client');
      items += menuItem('del', 'Remove', 'is-danger');
    }
    if (w && o.state === 'shortlisted') {
      items += menuItem('unpick', 'Revert selection');
    }
    if (isLive(o)) {
      /* Send on WhatsApp (2026-10-09; the composer from 2026-10-10): the
         booking and the creator's link again; shown once the creator
         template is on, at WhatsApp Manage and its Booking message part. */
      /* The booking message goes out by itself on confirming; sent by hand
         again only before the shoot, as Resend booking (the user,
         2026-10-11: it read as a message button for every stage). */
      if ((o.state === 'confirmed' || o.state === 'pending_visit') &&
          window.ADspaceWhatsApp && window.ADspaceWhatsApp.may('creator')) items += window.ADspaceMenu.item('wasend', 'Resend booking', null, null, 'data-gate="whatsapp"');
      if (w) {
        items += menuItem('unbook', 'Revert to options');
        items += menuItem('withdraw', 'Withdraw');
        items += menuItem('replace', 'Replace');
      }
    }
    return items ? '<div class="kmenu" data-menu hidden>' + items + '</div>' : '';
  }

  var CHEV = window.ADspaceIcons.glyph('chevron');

  /* Which production cards are open. Ten creators in production is ten
     cards; folded, each is one line, and the one being worked on is open. */
  var openCards = {};
  /* Whether the options nobody took are shown, per campaign, while the page
     is open. */
  var unpickedOpen = {};

  /* The booking's plan as it stands on the Schedule: what is set, each on
     its own line; nothing set reads as one line. */
  function planFacts(o) {
    var rows = [];
    var when = o.visit_date ? niceDate(o.visit_date) + (o.visit_time ? ', ' + clockWord(o.visit_time) : '') : '';
    if (when) rows.push(['Date', when]);
    if (isDelivery()) {
      if (o.tracking_no) rows.push(['Tracking no.', o.tracking_no]);
    } else {
      if (o.visit_location) rows.push(['Location', o.visit_location]);
      var pic = [o.visit_pic, o.visit_pic_phone].filter(Boolean).join(' · ');
      if (pic) rows.push(['Contact', pic]);
    }
    if (o.submission_due) rows.push(['Draft due', niceDate(o.submission_due)]);
    if (o.planned_publish) rows.push(['Post date', niceDate(o.planned_publish)]);
    if (!rows.length) return '<p class="kplan-none">Not scheduled.</p>';
    return '<dl class="ovfacts kplan">' + rows.map(function (r) {
      return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
    }).join('') + '</dl>';
  }
  /* A stored time as the console writes one: 14:00 as 2:00pm, 09:30 as
     9:30am (2026-10-22, CMP-12); an older friendly string as it was typed. */
  function clockWord(v) {
    var c = clockValue(v);
    if (!c) return String(v || '');
    var h = Number(c.slice(0, 2)), m = c.slice(3);
    return (h % 12 || 12) + ':' + m + (h < 12 ? 'am' : 'pm');
  }

  /* One creator, one card. What is inside depends only on where they have got
     to: terms while they are an option, terms plus production once accepted,
     results once the post is live. */
  var ADD_ICON = window.ADspaceIcons.glyph('plus');
  function notesField(v) {
    return '<label class="kfield kfield-wide"><span>Notes</span>' +
      '<textarea class="input" data-f="notes" rows="2">' + esc(v || '') + '</textarea></label>';
  }
  function creatorCard(o, no) {
    var cr = o.creators || {};
    var word = OPTION_WORD[o.state] || [o.state, ''];
    var live = isLive(o);
    var dead = o.state === 'withdrawn' || o.state === 'replaced';
    var agreed = live || o.state === 'shortlisted';
    var w = mayWork();
    var canEdit = w && ['option', 'backup', 'shortlisted'].indexOf(o.state) > -1;
    var plats = platformsOf(o).map(platWord).join(' · ');
    var advance = live ? nextState(o.state) : null;
    var back = live ? prevState(o.state, o) : null;

    // The draft is a step of its own: it exists only once filming is done.
    var stage = PIPELINE.indexOf(o.state === 'changes'
      ? (changesBy(o) === 'team' ? 'submitted' : 'reviewing') : o.state);
    var drafting = live && stage >= PIPELINE.indexOf('pending_draft');
    var handedOver = ['scheduled', 'posted', 'completed'].indexOf(o.state) > -1;

    /* Submitted is the one step that is waiting on us, so the card opens by
       itself. Folded, it was a name, a chip and a summary line: the files the
       creator sent, the caption they wrote, Release to client and Request
       changes were all behind a fold nobody knew to open, which read as a
       booking with no next action at all. Deliberately folding it is still
       remembered, because openCards stores the false. */
    var waiting = o.state === 'submitted';
    var open = !live || (waiting ? openCards[o.id] !== false : !!openCards[o.id]);

    var draftRead = !!(requestHtml(o) || approvalHtml(o) || handedIn(o) || o.draft_url);
    /* A ⋯ whose every item is withheld is not drawn. */
    var menuHtml = cardMenu(o);
    var menuHas = !!menuHtml;

    var card = document.createElement('article');
    card.className = 'kcard' + (live ? ' is-live' : '') + (dead ? ' is-off' : '') +
      (waiting ? ' is-waiting' : '') + (live && !open ? ' is-folded' : '');
    card.setAttribute('data-state', o.state);
    card.setAttribute('data-option', o.id);

    /* Folded, the card is one line: the date, the platforms, the money. A card
       waiting on us leads with what arrived, because how much was sent is the
       first thing anybody wants to know before opening it. */
    /* Four facts in one cell needed 280px and the column is 178: the line was
       cut mid-figure, so the money a booking is worth read as "RM 8,0". Where
       they post and what they cost are columns on the Overview's Bookings
       table and rows in the Terms step one click below this, so the summary
       carries what only it can: how much has arrived, and when the work is. */
    var waitFiles = (state.files && state.files[o.id]) || [];
    var sum = live ? [
      waiting && waitFiles.length
        ? waitFiles.length + ' file' + (waitFiles.length === 1 ? '' : 's') : '',
      o.visit_date ? niceDate(o.visit_date) + (o.visit_time ? ', ' + clockWord(o.visit_time) : '')
                   : visitWord() + ' TBC'
    ].filter(Boolean).join(' · ') : '';

    /* The head is a register row: five stable cells on a stated grid, so the
       name, the summary, the state and the actions each start at the same x on
       every booking. `order` on a flex row put the state second from the end
       but could not make two rows agree on where that end was, and a column of
       bookings is read down for where each one has got to. */
    card.innerHTML =
      '<header class="kcard-head">' +
        '<span class="kcard-lead">' +
          (live ? '<button class="kfold" data-a="fold" type="button" aria-label="Details" ' +
            'aria-expanded="' + String(open) + '">' + CHEV + '</button>' : '') +
          (no ? '<span class="kcard-no">' + no + '</span>' : '') +
        '</span>' +
        '<span class="kcard-name">' + esc(cr.name || '') + '</span>' +
        '<span class="kcard-sum">' + (sum ? esc(sum) : '') + '</span>' +
        '<span class="kcard-tags">' +
          '<span class="tone ' + (word[1] || 'tone-plain') + '">' + esc(word[0]) + '</span>' +
          (o.is_replacement ? '<span class="tone">Replacement</span>' : '') +
          (o.goodwill ? '<span class="tone">Goodwill</span>' : '') +
        '</span>' +
        '<span class="kcard-act">' +
          /* Sending a creator their link is the everyday action on this row, so
             it is a control here and not three steps away inside their record.
             Sent again costs nothing and saves the creator digging through
             WhatsApp for a message from three weeks ago. */
          (!dead && cr.access_code
            ? '<button class="iconbtn kcard-link" data-a="copylink" type="button" ' +
              'aria-label="Copy creator page link for ' + esc(cr.name || '') + '" ' +
              'title="Copy creator page link">' + LINK_ICON + '</button>' : '') +
          (dead || !menuHas ? '' : '<button class="kmenu-btn" data-a="menu" type="button" ' +
            'aria-label="More actions" aria-expanded="false">' + DOTS + '</button>') +
        '</span>' +
      '</header>' +
      stepsLine(o, dead) +
      menuHtml +
      '<div class="kcard-body" data-body' + (open ? '' : ' hidden') + '>' +

      // Money and platforms: one line, ticked off once the client has agreed.
      '<div class="kstep kstep-terms' + (agreed ? ' is-done' : '') + '">' +
        '<span class="kstep-mark" aria-hidden="true">' + (agreed ? TICK : '') + '</span>' +
        '<span class="kstep-label">Terms</span>' +
        '<span class="kstep-sum">' + (o.rate != null ? '<b>' + esc(rateText(o)) + '</b>' : '') +
          (plats ? '<span>' + esc(plats) + '</span>' : '') +
          (jobRef(o) ? '<span>Job reference <button class="serial-copy" type="button" data-a="copyjob" aria-label="Copy ' +
            esc(jobRef(o)) + '">' + esc(jobRef(o)) + '</button></span>' : '') + '</span>' +
        /* The terms are the client's price: edited at `campaigns.rate` alone. */
        (canEdit && mayRate('work') ? '<button class="btn btn-sm btn-quiet" data-a="rate" type="button">Edit</button>'
                 : agreed ? '<span class="kstep-note">Agreed</span>' : '') +
      '</div>' +
      /* An option's own answer line; a booking's is under its actions. */
      (live ? '' : saidHtml('card:' + o.id).replace('data-said', 'data-said data-msg')) +

      (live ?
      /* The plan is read here and written on the Schedule, the one place a
         booking's dates and whereabouts are kept (the user, 2026-09-27: the
         card and the Schedule held the same fields twice, and the card's
         time was a text box). The card keeps the notes and the work. */
      '<div class="kstep kstep-work kstep-plan">' +
        '<div class="kstep-titlerow"><span class="kstep-title">' + (isDelivery() ? 'Delivery' : 'Shoot') + '</span>' +
          (w ? '<button class="btn btn-sm btn-quiet" data-a="schedule" type="button">Edit in Schedule</button>' : '') + '</div>' +
        planFacts(o) +
        /* An empty note is a quiet Add note that grows into the box, not a
           field on every booking (2026-10-22, CMP-16). */
        (w ? '<div class="kfields" data-notes>' + (o.notes ? notesField(o.notes)
            : '<button class="btn btn-sm btn-quiet knote-add" data-a="addnote" type="button">' + ADD_ICON + 'Add note</button>') +
        '</div>' : (o.notes ? '<div class="kfields">' + readKfield('Notes', o.notes) + '</div>' : '')) +
      '</div>' +
      /* At View the step is drawn only where it holds something to read;
         its guide is about handing a file in, which View cannot. */
      (drafting && (w || draftRead) ?
      '<div class="kstep kstep-work">' +
        '<div class="kstep-title">Draft submission</div>' +
        /* Once the client has the draft, nothing is handed in: no guide and
           no link to paste (2026-10-20, CMP-4). */
        (w && !handedOver ? draftGuide(o) : '') +
        requestHtml(o) +
        approvalHtml(o) +
        handedIn(o) +
        '<div class="kfields">' +
          /* The team can hand a file in for the creator, at the same steps
             the creator's own page accepts one (`creator_can_deliver`: pending
             draft, changes requested, submitted): a creator who cannot get a
             file up their line used to leave the booking stuck until somebody
             found a Drive folder, and the console had no way to help. The file
             takes the console's own signed PUT to S3 and lands in the same
             hand-in the creator's files do, so the card, the release and the
             client's page cannot tell whose hand put it there. */
          (w && teamMayDeliver(o) && putToS3
            ? '<label class="kfield kfield-wide"><span>Upload for ' +
                esc((o.creators || {}).name || 'the creator') + '</span>' +
                '<input class="input" type="file" multiple data-a="teamfiles" ' +
                'accept="' + window.ADspaceAPI.uploadAccept(['video', 'image', 'pdf', 'zip']) + '"></label>' +
              '<div class="kfield-wide teamheld" data-teamheld' +
                ((teamHeld[o.id] || []).length ? '' : ' hidden') + '>' + teamHeldHtml(o.id) + '</div>' +
              '<div class="progress kupload" data-teamup hidden>' +
                '<div class="progress-head"><span data-teamlabel></span><span data-teampct></span></div>' +
                '<div class="progress-track"><div class="progress-fill" data-teamfill></div></div>' +
              '</div>'
            : '') +
          (w && !handedOver ? '<label class="kfield kfield-wide"><span>Or paste a link</span>' +
            '<input class="input" data-f="draft_url" value="' + esc(o.draft_url || '') +
            '" placeholder="https://"></label>'
            : absUrl(o.draft_url) ? '<div class="kfield kfield-wide"><span>Draft link</span>' +
              '<a class="plink kread-link" href="' + esc(absUrl(o.draft_url)) + '" target="_blank" rel="noopener">' +
              esc(o.draft_url) + '</a></div>' : '') +
        '</div>' +
      '</div>' : '') +
      '' : '') +

      '<div data-posts></div>' +
      /* The card's actions at its foot, after the Results they save
         (2026-10-22, CMP-M2, CMP-9: Save stood above the figures). */
      (live ? (
      (w || qcHeld(o) ? '<div class="kstep kstep-work">' +
        /* A booking held for a second pair of eyes says so where the button
           that will not move it is, and names who has already checked, so
           the person who walks past the desk knows what to ask for. */
        (qcHeld(o)
          ? '<p class="msg warn qc-hold">' +
              esc('Checked by ' + qcNames(o) + '. Waiting on a second reviewer.') +
            '</p>'
          : '') +
        (w ? '<div class="kactions kcard-acts">' +
          /* Read left to right: the way back, the send-back, Save, then the
             step forward at the right edge, nearest the hand; on a phone the
             step forward takes the row under the others (2026-10-22,
             CMP-10). Revert is quiet: reversible, and not the way out. */
          (back ? '<button class="btn btn-sm btn-quiet" data-a="back" type="button">Revert</button>' : '') +
          /* Back to the creator without the client ever seeing the round. */
          (o.state === 'submitted'
            ? '<button class="btn btn-sm btn-warn" data-a="sendback" type="button">' +
              'Request changes</button>' : '') +
          /* Tonal: Release to client is the one blue on a card (2026-10-14,
             audit CAMP-3: a blue Save sat beside it). */
          '<button class="btn btn-sm" data-a="save" type="button">Save</button>' +
          /* Blue moves work to somebody else, and exactly one step on this
             card does: Release to client. The other steps are the team
             recording its own progress, tonal, told apart by their words. */
          /* At Client review the step forward is the client's. Where they
             agreed by word of mouth, the team approves on their behalf, on
             the record under the colleague's name (the user, 2026-09-27). */
          (o.state === 'reviewing'
            ? '<button class="btn btn-sm kact-go" data-a="proceed" type="button">Confirm internally</button>' : '') +
          (advance && o.state !== 'reviewing' ? '<button class="btn btn-sm kact-go' + (advance === 'reviewing' ? ' btn-go' : '') +
            '" data-a="advance" type="button">' +
            esc(ADVANCE_WORD[advance] || wordFor(advance)) + CHEV + '</button>' : '') +
        '</div>' : '') +
        saidHtml('card:' + o.id).replace('data-said', 'data-said data-msg') +
      '</div>' : '')) : '') +

      (dead ?
      '<div class="kstep kstep-ended">' +
        '<p class="hint">' + esc(o.drop_reason || 'No reason recorded.') + '</p>' +
        (w ? '<button class="btn btn-sm btn-quiet" data-a="reinstate" type="button">Reinstate</button>' : '') +
      '</div>' : '') +
      '</div>';

    if (live) paintPosts(card.querySelector('[data-posts]'), o);
    wireCard(card, o);
    return card;
  }

  /* The steps at which a file may be handed in, the creator's page's rule
     (`creator_can_deliver`) read here so the two cannot drift. */
  function teamMayDeliver(o) {
    return ['pending_draft', 'changes', 'submitted'].indexOf(o.state) > -1;
  }

  /* One file at a time: signed by the console's own path (a team member,
     the campaign's client folder), sent to S3 with the progress the creator
     sees on their page, then recorded on the booking. It is not handed in
     until the row exists, and a row the policy refused comes back empty
     rather than as an error, so the empty answer is the refusal. One bad
     file never abandons the rest, and the outcome is written after the
     repaint that follows it, or the redraw throws the line away. */
  /* Files picked for a creator stay in this browser, one list a booking,
     until Hand in sends them: a file taken off before then never reaches
     S3. They live in memory, so leaving the page lets them go. */
  var teamHeld = {};
  function teamHeldHtml(id) {
    var list = teamHeld[id] || [];
    if (!list.length) return '';
    return '<div class="filepins">' + list.map(function (f, i) {
      return '<span class="filepin filepin-row" data-held-i="' + i + '">' +
        '<span class="filepin-open">' + window.ADspaceIcons.glyph('clip') + '<span class="filepin-name">' + esc(f.name) + '</span></span>' +
        '<button class="filepin-x" type="button" data-a="teamunhold" aria-label="Remove ' + esc(f.name) + '">×</button></span>';
    }).join('') + '</div>' +
      '<div class="row acts"><button class="btn btn-primary" type="button" data-a="teamsend">Submit ' +
        list.length + (list.length === 1 ? ' file' : ' files') + '</button></div>';
  }
  window.addEventListener('beforeunload', function (e) {
    if (!Object.keys(teamHeld).some(function (k) { return teamHeld[k].length; })) return;
    e.preventDefault();
    e.returnValue = '';
  });

  function teamDeliver(card, o, files) {
    var cap = ((cfg.s3 && cfg.s3.maxUploadMB) || 1024) * 1024 * 1024;
    var mb = (cfg.s3 && cfg.s3.maxUploadMB) || 1024;
    var big = files.filter(function (f) { return f.size > cap; });
    var queue = files.filter(function (f) { return f.size <= cap; });
    var box = card.querySelector('[data-teamup]');
    var label = card.querySelector('[data-teamlabel]');
    var pct = card.querySelector('[data-teampct]');
    var fill = card.querySelector('[data-teamfill]');
    var pick = card.querySelector('[data-a="teamfiles"]');
    var tooBig = big.length === 1
      ? big[0].name + ' is larger than ' + mb + ' MB.'
      : big.length > 1 ? big.length + ' files are larger than ' + mb + ' MB.' : '';
    if (!queue.length) { if (tooBig) cardSay(o, tooBig, 'err'); return; }
    if (!state.campaign || !state.campaign.client_id) { cardSay(o, 'This campaign has no client. Edit the campaign to choose one.', 'err'); return; }

    function show(i, n, file, p, saving) {
      if (!box) return;
      box.hidden = false;
      label.textContent = (n > 1 ? i + '/' + n + ' · ' : '') + file.name;
      pct.textContent = saving ? 'Saving' : Math.round(p * 100) + '%';
      fill.style.width = Math.round(p * 100) + '%';
    }
    function sendOne(file, i, n) {
      show(i, n, file, 0, false);
      var ext = bridge.extFor ? bridge.extFor(file.type, file.name)
        : (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      return db.functions.invoke((cfg.s3 && cfg.s3.functionName) || 'sign-upload', {
        body: { ext: ext, clientId: state.campaign.client_id, size: file.size, purpose: 'campaign', optionId: o.id }
      }).then(bridge.signedUpload).then(function (r) {
        var kind = mediaKind({ name: file.name, kind: (file.type || '').split('/')[0] });
        return putToS3(r.data.uploadUrl, file, r.data.contentType || file.type || 'application/octet-stream', function (p) {
          show(i, n, file, p, p >= 1);
        }).then(function () {
          show(i, n, file, 1, true);
          return db.from('campaign_deliverables').insert({
            option_id: o.id, url: r.data.publicUrl, name: file.name,
            kind: kind === 'video' || kind === 'image' ? kind : 'file',
            bytes: file.size, round: Math.max(o.revision_round || 0, 1)
          }).select('id');
        }).then(function (w) {
          if (w.error) throw new Error(w.error.message);
          if (!(w.data || []).length) throw new Error('the database refused the request');
          log('campaign.file_added', logOf(), (o.creators || {}).name + ' · ' + file.name + ' · uploaded by ' + (who() || 'team'));
        });
      });
    }

    pick.disabled = true;
    var sendBtn = card.querySelector('[data-a="teamsend"]');
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Uploading…'; }
    var done = 0, failed = [];
    var chain = Promise.resolve();
    queue.forEach(function (file, idx) {
      chain = chain.then(function () {
        return sendOne(file, idx + 1, queue.length).then(function () {
          done++;
          // In storage and on the booking: no longer held.
          teamHeld[o.id] = (teamHeld[o.id] || []).filter(function (f) { return f !== file; });
        }, function (e) {
          failed.push(file.name + ': ' + (e && e.message ? e.message : 'failed'));
        });
      });
    });
    chain.then(function () {
      if (box) box.hidden = true;
      pick.disabled = false;
      var text = (done ? done + (done === 1 ? ' file' : ' files') + ' submitted for ' +
        ((o.creators || {}).name || 'the creator') + '.' : '') +
        (failed.length ? ' Not saved: ' + failed.join('; ') : '') +
        (tooBig ? ' ' + tooBig : '');
      loadOptions();
      /* After the repaint, or the redraw throws the line away. */
      setTimeout(function () { cardSay(o, text.trim(), failed.length || tooBig ? 'err' : 'ok'); }, 50);
    });
  }

  function wireCard(card, o) {
    var on = function (sel, fn) {
      var el = card.querySelector('[data-a="' + sel + '"]');
      if (el) el.addEventListener('click', fn);
    };
    on('addnote', function () {
      var box = card.querySelector('[data-notes]');
      box.innerHTML = notesField('');
      box.querySelector('textarea').focus();
    });

    /* Copied in place, and the button says so for a moment rather than
       opening a bar or a sheet over the card it belongs to. */
    Array.prototype.forEach.call(card.querySelectorAll('[data-a="hint"]'), function (hb) {
      var line = hb.parentNode;
      var id = line.getAttribute('data-hint');
      var body = line.querySelector('.hinttext');
      // Shown by itself counts: three readings and it steps back.
      if (!body.hidden) bumpHint(id);
      hb.addEventListener('click', function () {
        body.hidden = !body.hidden;
        hb.setAttribute('aria-expanded', String(!body.hidden));
      });
      /* Hover is a preview; click pins it. Pointer events also cover a stylus,
         while the same button remains the complete interaction on touch. */
      hb.addEventListener('pointerenter', function () { body.hidden = false; });
      hb.addEventListener('pointerleave', function () {
        if (hb.getAttribute('aria-expanded') !== 'true') body.hidden = true;
      });
    });

    on('copyjob', function () { window.ADspaceCopy.to(this, jobRef(o)); });
    on('copylink', function () {
      window.ADspaceCopy.to(this, creatorLink((o.creators || {}).access_code));
    });

    /* TAKING A CREATOR'S WORK OFF IS TWO PRESSES, AND THE SECOND ONE WARNS.
       It was one press on an × that sits in the corner of the card somebody
       is watching the video in, and the only safeguard was the eight second
       Undo — which is no safeguard at all against a press nobody noticed,
       and the user reported exactly that: an accidental click and the
       creator has to upload the file again. The × arms the file instead and
       the confirm takes its place, naming what it costs; Escape, Cancel or
       a press anywhere else puts it back, one file armed at a time. The
       soft remove and the Undo stay behind it, so there are three steps
       between a stray click and lost work. */
    var armed = null;
    function disarm() {
      if (!armed) return;
      var box = armed.querySelector('.filearm');
      if (box) box.remove();
      armed.classList.remove('is-arming');
      var x = armed.querySelector('[data-a="removefile"]');
      if (x) { x.hidden = false; x.setAttribute('aria-expanded', 'false'); }
      armed = null;
    }
    card.addEventListener('click', function (e) {
      if (armed && !e.target.closest('.filearm') && !e.target.closest('[data-a="removefile"]')) disarm();
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && armed) {
        var x = armed.querySelector('[data-a="removefile"]');
        disarm();
        if (x) x.focus();
      }
    });
    function arm(button, file, go) {
      disarm();
      armed = file;
      file.classList.add('is-arming');
      button.hidden = true;
      button.setAttribute('aria-expanded', 'true');
      var box = document.createElement('div');
      box.className = 'filearm';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Confirm removing this file');
      box.innerHTML =
        '<span class="filearm-ask">Remove? The creator would have to upload it again.</span>' +
        '<span class="filearm-acts">' +
          '<button class="btn btn-sm btn-danger" type="button" data-a="rmyes">Remove</button>' +
          '<button class="btn btn-sm btn-quiet" type="button" data-a="rmno">Cancel</button>' +
        '</span>';
      file.appendChild(box);
      box.querySelector('[data-a="rmno"]').addEventListener('click', function () {
        disarm();
        button.focus();
      });
      box.querySelector('[data-a="rmyes"]').addEventListener('click', function () {
        armed = null;               // the file is about to go with its box
        go();
      });
      box.querySelector('[data-a="rmyes"]').focus();
    }

    Array.prototype.forEach.call(card.querySelectorAll('[data-a="removefile"]'), function (button) {
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', function () {
        var file = button.closest('[data-file]');
        var id = file && file.getAttribute('data-file');
        if (!id) return;
        arm(button, file, function () { removeFile(button, file, id); });
      });
    });

    /* Hide and Restore after the client's approval (audit S6): soft, so they
       ask nothing, and the way back is drawn where it happened. */
    var FILE_SAID = {
      denied: 'You do not have permission to change this file. Please ask an admin.',
      'client-scope': 'You do not have access to this client. Please ask an admin.',
      'not-approved': 'Only a file the client has approved can be hidden from the client. Remove this file instead.',
      'not-found': 'The file is no longer on this booking.',
      'not-hidden': 'Hide the file first.'
    };
    function fileSaid(r, verb) {
      var code = r && r.data && r.data.error;
      if (r && r.error) {
        return /does not exist|PGRST202|schema cache/i.test(r.error.message || '')
          ? 'This feature is not available yet. Please contact an admin.' : verb + ' Please try again.';
      }
      return code ? verb + ' ' + (FILE_SAID[code] || 'The database refused the request.') : '';
    }
    function hideFile(id, hide, what) {
      return db.rpc('campaign_file_hide', { p_file: id, p_hide: hide }).then(function (r) {
        var bad = fileSaid(r, 'Not saved.');
        if (bad) { cardSay(o, bad, 'err'); return false; }
        /* The card is drawn again from what it holds, so the way back lands
           under the files it is about. */
        (state.files[o.id] || []).forEach(function (f) {
          if (f.id === id) { f.hidden_at = hide ? new Date().toISOString() : null; }
        });
        paintOptions();
        if (hide) {
          var host = document.querySelector('.kcard[data-option="' + o.id + '"] .handedin');
          undoBar((what ? what.trim() + ' hidden from the client.' : 'Hidden from the client.'), function () {
            hideFile(id, false, what);
          }, host);
        }
        return true;
      }).catch(function () { cardSay(o, 'Not saved. Please try again.', 'err'); });
    }
    Array.prototype.forEach.call(card.querySelectorAll('[data-a="hidefile"]'), function (button) {
      button.addEventListener('click', function () {
        var file = button.closest('[data-file]');
        var id = file && file.getAttribute('data-file');
        if (!id) return;
        var what = (file.querySelector('.filecard-name, .filepin-name') || {}).textContent || '';
        button.disabled = true;
        hideFile(id, true, what).then(function (ok) {
          if (!ok) button.disabled = false;
        });
      });
    });
    Array.prototype.forEach.call(card.querySelectorAll('[data-a="showfile"]'), function (button) {
      button.addEventListener('click', function () {
        var file = button.closest('[data-file]');
        var id = file && file.getAttribute('data-file');
        if (!id) return;
        button.disabled = true;
        hideFile(id, false, '').then(function (ok) { if (!ok) button.disabled = false; });
      });
    });
    Array.prototype.forEach.call(card.querySelectorAll('[data-a="hidmenu"]'), function (button) {
      var m = button.parentNode.querySelector('.kmenu');
      button.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = m.hidden;
        shutMenus();
        m.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(button, m);
      });
      m.querySelector('[data-a="delfile"]').addEventListener('click', function () {
        m.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        var file = button.closest('[data-file]');
        var id = file && file.getAttribute('data-file');
        var what = ((file.querySelector('.filepin-name') || {}).textContent || 'This file').trim();
        if (!mayPart('campaigns.files_delete', 'work')) { cardSay(o, 'Not deleted. ' + FILE_SAID.denied, 'err'); return; }
        window.ADspaceConfirm.ask({
          title: 'Delete this file?',
          body: what + ' leaves this booking. The client approved it. This cannot be undone.',
          go: 'Delete', tone: 'danger', wait: true
        }, function () {
          return db.rpc('campaign_file_delete', { p_file: id }).then(function (r) {
            var bad = fileSaid(r, 'Not deleted.');
            if (bad) return bad;
            loadOptions();
            return '';
          }).catch(function () { return 'Not deleted. Please try again.'; });
        });
      });
    });

    function removeFile(button, file, id) {
      {
        /* A creator's work, so the line names which file went: "Submission
           removed." over a grid of three said nothing about which one. */
        var what = (file.querySelector('.filecard-name, .filepin-name') || {}).textContent || '';
        var block = file.closest('.handedin') || file.parentNode;
        db.from('campaign_deliverables').update({ removed_at: new Date().toISOString() })
          .eq('id', id).select('id').then(function (r) {
            if (r.error) { cardSay(o, r.error.message, 'err'); return; }
            /* A refused update comes back with no error and no rows, the way a
               refused delete does, so the card would have lost a file the
               database still holds. */
            if (!(r.data || []).length) {
              cardSay(o, 'Not removed. The database refused the request.', 'err');
              return;
            }
            file.remove();
            undoBar((what ? what.trim() + ' removed.' : 'Submission removed.'), function () {
              db.from('campaign_deliverables').update({ removed_at: null }).eq('id', id).select('id')
                .then(function (u) {
                  if (u.error || !(u.data || []).length) cardSay(o, 'Not restored. The database refused the request.', 'err');
                  loadOptions();
                }).catch(function () { cardSay(o, 'Not restored. Please try again.', 'err'); });
            }, block);
          });
      }
    }

    var pick = card.querySelector('[data-a="teamfiles"]');
    var heldBox = card.querySelector('[data-teamheld]');
    function paintHeld() {
      if (!heldBox) return;
      heldBox.innerHTML = teamHeldHtml(o.id);
      heldBox.hidden = !(teamHeld[o.id] || []).length;
    }
    if (pick) pick.addEventListener('change', function () {
      var picked = Array.prototype.slice.call(this.files || []);
      this.value = '';
      if (!picked.length) return;
      var cap = ((cfg.s3 && cfg.s3.maxUploadMB) || 1024) * 1024 * 1024;
      var mb = (cfg.s3 && cfg.s3.maxUploadMB) || 1024;
      var big = picked.filter(function (f) { return f.size > cap; });
      if (big.length) {
        cardSay(o, big.length === 1 ? big[0].name + ' is larger than ' + mb + ' MB.'
          : big.length + ' files are larger than ' + mb + ' MB.', 'err');
      }
      teamHeld[o.id] = (teamHeld[o.id] || []).concat(picked.filter(function (f) { return f.size <= cap; }));
      paintHeld();
    });
    if (heldBox) heldBox.addEventListener('click', function (e) {
      var x = e.target.closest && e.target.closest('[data-a="teamunhold"]');
      if (x) {
        if (pick && pick.disabled) return;
        var i = Number(x.closest('[data-held-i]').getAttribute('data-held-i'));
        (teamHeld[o.id] || []).splice(i, 1);
        paintHeld();
        return;
      }
      if (e.target.closest && e.target.closest('[data-a="teamsend"]')) {
        var list = (teamHeld[o.id] || []).slice();
        if (list.length) teamDeliver(card, o, list);
      }
    });

    var menu = card.querySelector('[data-menu]');
    on('menu', function () {
      var open = menu && menu.hidden;
      shutMenus();
      if (menu) {
        menu.hidden = !open;
        this.setAttribute('aria-expanded', String(open));
        /* Placed on the viewport, like every other ⋯ in this portal. This card
           was the one that never called in, so a creator low on the list opened
           a menu that ran past the bottom of the window, which is nowhere a
           phone can reach. */
        if (open) window.ADspaceMenu.place(this, menu);
      }
    });

    // The header is the fold target; its buttons keep their own jobs.
    var body = card.querySelector('[data-body]');
    var foldBtn = card.querySelector('[data-a="fold"]');
    if (foldBtn) card.querySelector('.kcard-head').addEventListener('click', function (e) {
      if (e.target.closest('button') && e.target.closest('button') !== foldBtn) return;
      var show = body.hidden;
      openCards[o.id] = show;
      body.hidden = !show;
      card.classList.toggle('is-folded', !show);
      foldBtn.setAttribute('aria-expanded', String(show));
    });

    on('schedule',  function () { showCampPane('schedule'); pushUrl(); });
    on('rate',      function () { editRate(card, o); });
    on('pick',      function () { keyIn(o, 'shortlisted'); });
    on('unpick',    function () { keyIn(o, 'option'); });
    on('del',       function () { dropOption(o); });
    on('unbook',    function () { unbook(o); });
    on('wasend',    function () { sendBooking(o); });
    var waItem = card.querySelector('[data-a="wasend"]');
    if (waItem) {
      waItem.hidden = true;
      if (window.ADspaceWhatsApp) window.ADspaceWhatsApp.on('creator').then(function (yes) { waItem.hidden = !yes; });
    }
    on('withdraw',  function () { endOption(o, 'withdrawn'); });
    on('replace',   function () { endOption(o, 'replaced'); });
    on('reinstate', function () { reinstate(o); });
    // Moving forward saves what is typed and checks the step has what it
    // needs: a draft before review, a publish date before scheduling, and
    // the date reached before posted.
    on('advance', function () {
      var to = nextState(o.state);
      var patch = readCard(card);
      if (!patch) return;
      /* The gate reads what was handed in and the plan the Schedule holds. */
      var why = blockAdvance(to, Object.assign({ id: o.id, planned_publish: o.planned_publish }, patch));
      var m = card.querySelector('[data-msg]');
      if (why) { m.textContent = why; m.className = 'msg err'; return; }
      /* Every other step is the team recording its own progress and moves on
         the press. This one hands the work to the client, so it is checked
         first and the sheet is what releases it. */
      if (to === 'reviewing') { openQc(o, patch); return; }
      advanceOption(o, to, patch);
    });
    on('back',      function () { stepBack(o, prevState(o.state, o)); });
    on('proceed',   function () { proceed(o); });
    on('sendback',  function () { sendBack(o, card); });

    /* One Save for the card: its notes and link, then each placement whose
       figures moved (2026-10-20, CMP-5). */
    on('save', function () {
      var patch = readCard(card);
      if (!patch) return;
      var m = card.querySelector('[data-msg]');
      db.from('campaign_options').update(patch).eq('id', o.id).select('id').then(function (r) {
        if (r.error) { m.textContent = r.error.message; m.className = 'msg err'; return; }
        if (!(r.data || []).length) { m.textContent = 'Not saved. The database refused the request.'; m.className = 'msg err'; return; }
        var rows = Array.prototype.filter.call(card.querySelectorAll('.postrow'), function (x) { return typeof x.__save === 'function'; });
        return rows.reduce(function (chain, x) {
          return chain.then(function (ok) { return x.__save().then(function (y) { return ok && y; }); });
        }, Promise.resolve(true)).then(function (ok) {
          if (!ok) { m.textContent = 'A post was not saved. See below.'; m.className = 'msg err'; return; }
          m.textContent = 'Saved.'; m.className = 'msg ok';
          say('card:' + o.id, 'Saved.');
          loadOptions();
        });
      });
    });
  }

  /* A link typed that is not a web address is refused where it was typed,
     never saved as nothing under Saved. (2026-10-17, the review's finding
     9: `htps://…` read as no link). Null where refused. */
  function readCard(card) {
    var patch = {}, bad = null;
    Array.prototype.forEach.call(card.querySelectorAll('[data-f]'), function (i) {
      var k = i.getAttribute('data-f');
      var v = i.value.trim();
      if (k === 'draft_url') {
        var u = absUrl(v);
        if (v && !u && !bad) bad = i;
        v = u;
      }
      patch[k] = v === '' ? null : v;
    });
    if (bad) {
      var m = card.querySelector('[data-msg]');
      if (m) { m.textContent = 'Enter a web address.'; m.className = 'msg err'; }
      bad.focus();
      return null;
    }
    return patch;
  }

  function blockAdvance(to, p) {
    /* A draft is a draft whether the creator uploaded it on their own page or
       somebody pasted a link: the gate is that something arrived, not which
       route it came by. */
    var files = (state.files && state.files[p.id]) || [];
    if ((to === 'submitted' || to === 'reviewing') && !p.draft_url && !files.length) {
      return 'Add a draft link or files first.';
    }
    if (to === 'scheduled' && !p.planned_publish) return 'Set the post date on the Schedule first.';
    if (to === 'posted') {
      if (!p.planned_publish) return 'Set the post date on the Schedule first.';
      if (p.planned_publish > today()) return 'Post date is ' + niceDate(p.planned_publish) + '.';
    }
    return '';
  }

  function today() { return ADspaceClock.today(); }

  // A link typed without its scheme is still a link.
  /* A stored address drawn as a link: http or https alone (js/words.js). */
  function absUrl(u) { return window.ADspaceWords.absUrl(u); }

  /* The campaign ⋯ menus only: the head's own (the account menu, the bell)
     are shut by their own controls; a scroll used to take the bell with
     these, so it never opened on a page scrolled down (the user,
     2026-11-20). */
  /* Every ⋯ shut: js/admin.js's one copy (`ADspaceAdmin.shutMenus`), which
     also shuts them on a press elsewhere, Escape and a scroll for every
     section (ON DEMAND, 2026-11-22: this script held it, and is now fetched
     only for Creator Campaigns). */
  function shutMenus() { if (bridge.shutMenus) bridge.shutMenus(); }

  /* One step back up the line. Posts and results stay where they are, so
     stepping back out of Posted and forward again does not lose the numbers
     somebody already typed in. */
  function stepBack(o, to) {
    var name = (o.creators || {}).name || 'this creator';
    if (!to) return;
    /* Taking back a request for changes goes through the database, which
       puts the round back to the one that was checked and marks the request
       taken back. A plain move into Client review was refused by the release
       gate, because the request had moved the round on (2026-09-27). */
    var undo = o.state === 'changes';
    /* Out of Scheduled is taking an approval back, the client's or the
       team's: through the database, which keeps it on the record, undone. */
    var unapprove = o.state === 'scheduled';
    window.ADspaceConfirm.ask({
      title: 'Revert to ' + wordFor(to),
      body: undo
        ? name + ' goes back to ' + wordFor(to) + '. The request is kept in the history as taken back.'
        : unapprove
        ? name + ' goes back to ' + wordFor(to) + '. The approval is kept in the history as taken back.'
        : name + ' goes back a step. Dates, notes and files are kept.',
      go: 'Revert',
      tone: 'warn'
    }, function () {
      var done = function () {
        log('campaign.stage', logOf(), name + ' · back to ' + wordFor(to));
        cardSay(o, name + ': ' + wordFor(to) + '.', 'ok');
        loadOptions();
      };
      if (undo || unapprove) {
        db.rpc(undo ? 'campaign_revert_changes' : 'campaign_revert_approval', { p_option: o.id }).then(function (r) {
          var d = (r && r.data) || {};
          if (r.error || d.error) { cardSay(o, reviewSaid(r.error ? r.error.message : d.error), 'err'); return; }
          done();
        }).catch(function (e) { cardSay(o, reviewSaid((e && e.message) || String(e)), 'err'); });
        return;
      }
      db.from('campaign_options').update({ state: to }).eq('id', o.id).select('id').then(function (r) {
        if (r.error) { cardSay(o, reviewSaid(r.error.message), 'err'); return; }
        if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
        done();
      });
    });
  }

  /* The client said yes by word of mouth: the team approves the draft on
     their behalf. It asks first, because the client's page will name who. */
  function proceed(o) {
    var name = (o.creators || {}).name || 'this creator';
    window.ADspaceConfirm.ask({
      title: 'Confirm internally',
      body: name + '\u2019s draft will move to Scheduled. The client\u2019s page will read Confirmed by ' +
        ((bridge.actorName && bridge.actorName()) || 'you') + '.',
      go: 'Confirm'
    }, function () {
      db.rpc('campaign_proceed', { p_option: o.id }).then(function (r) {
        var d = (r && r.data) || {};
        if (r.error || d.error) { cardSay(o, reviewSaid(r.error ? r.error.message : d.error), 'err'); return; }
        log('campaign.review', logOf(), name + ' \u00b7 Confirmed internally');
        cardSay(o, name + ': ' + wordFor('scheduled') + '.', 'ok');
        loadOptions();
      }).catch(function (e) { cardSay(o, reviewSaid((e && e.message) || String(e)), 'err'); });
    });
  }

  /* A refusal about a round, in the team's words. */
  var SAID_REVIEW = {
    denied: 'You do not have permission to do this. Please ask an admin.',
    'no-booking': 'This booking no longer exists.',
    'not-submitted': 'Only a submitted draft can be sent back.',
    'not-changes': 'There is no request to withdraw.',
    'not-reviewing': 'Only a draft in Reviewing can be confirmed internally. Release it to the client first.',
    'not-scheduled': 'There is no approval to withdraw.',
    'note-required': 'Enter the changes.',
    'new-files': 'The creator has submitted new files. Check them and release them instead.',
    'qc-required': 'Complete the quality check, then release to the client.',
    'needs-approval': 'The booking moves to Scheduled only once the client approves. Use Confirm internally where the client approved by message.'
  };
  function reviewSaid(code) {
    var c = String(code || '');
    if (SAID_REVIEW[c]) return SAID_REVIEW[c];
    if (/qc-required/.test(c)) return SAID_REVIEW['qc-required'];
    if (/needs-approval/.test(c)) return SAID_REVIEW['needs-approval'];
    if (/Could not find the function|PGRST202|schema cache/i.test(c)) return 'This feature is not available yet. Please contact an admin.';
    return c;
  }

  /* The booking was made and the client has changed their mind before anything
     was spent. They go back among the options and the slot frees up. */
  /* The creator's booking sent again on WhatsApp, with their link (a
     number added later, a send that failed, a creator who lost it), in the
     composer every record shares; it asks before it sends. */
  function sendBooking(o) {
    window.ADspaceWhatsApp.compose({ purpose: 'creator', creatorId: o.creator_id, optionId: o.id,
      campaign: logSubject() || 'Your campaign',
      onSent: function (d, line) { cardSay(o, line, 'ok'); } });
  }

  function unbook(o) {
    var name = (o.creators || {}).name || 'this creator';
    window.ADspaceConfirm.ask({
      title: 'Revert to options',
      body: name + ' will go back to the options, and the place will open for another creator. '
          + 'Dates and notes are kept. The client will choose again once the selection is reopened.',
      go: 'Revert',
      tone: 'warn'
    }, function () {
      db.from('campaign_options').update({ state: 'option' }).eq('id', o.id).select('id').then(function (r) {
        if (r.error) { cardSay(o, r.error.message, 'err'); return; }
        if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
        log('campaign.unbooked', logOf(), name);
        cardSay(o, name + ' reverted to options.', 'ok');
        loadOptions();
      });
    });
  }

  // A withdrawal or replacement keyed on the wrong card, undone.
  function reinstate(o) {
    var name = (o.creators || {}).name || 'this creator';
    window.ADspaceConfirm.ask({
      title: 'Reinstate',
      body: name + ' goes back to Confirmed and the reason recorded is removed.',
      go: 'Reinstate'
    }, function () {
      db.from('campaign_options')
        .update({ state: 'confirmed', drop_reason: null, goodwill: false })
        .eq('id', o.id).select('id').then(function (r) {
          /* Every slot already booked (`campaign_options_slots_hold`, audit 2026-11-15). */
          if (r.error && r.error.hint === 'over-slots') { cardSay(o, 'All creators are booked. Increase Creators in Edit, or withdraw a creator first.', 'err'); return; }
          if (r.error) { cardSay(o, r.error.message, 'err'); return; }
          if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
          log('campaign.reinstated', logOf(), name);
          cardSay(o, name + ' reinstated.', 'ok');
          loadOptions();
        });
    });
  }

  /* Moving to posted needs somewhere for the numbers to go, and there is one
     row per platform because two placements are two posts. */
  /* A round the team turns down. It goes back to the creator with a note and
     a fresh revision number, exactly as a client's rejection does, but the
     client's page never learns the round happened: `changes_by` is what
     get_campaign reads to report it as Pending draft instead. */
  /* The note opens under the button that sends it, which is the shape the
     client's own Request changes already has on /creators/. It used to be a
     browser prompt: a window over the card, in the browser's language, asking
     for several lines in a control that is one line high. */
  function sendBack(o, card) {
    var btn = card.querySelector('[data-a="sendback"]');
    if (!btn) return;
    if (btn._ask) { btn._ask.open(); return; }
    btn._ask = window.ADspaceAsk.note(btn.closest('.kactions') || btn, {
      label: 'Changes', send: 'Send to creator',
      placeholder: 'The creator will see this.',
      save: function (why) { sendBackNow(o, card, why); }
    });
    btn._ask.open();
  }

  function sendBackNow(o, card, why) {
    var m = card.querySelector('[data-msg]');
    /* One call files the request beside the client's decisions and moves the
       round on, so the creator's page, this card and the record read the
       same words (2026-09-27). The round has moved, so the checks above it no
       longer count, and whether a second pair of eyes is wanted is asked
       again rather than carried over. */
    db.rpc('campaign_send_back', { p_option: o.id, p_note: why }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { m.textContent = reviewSaid(r.error ? r.error.message : d.error); m.className = 'msg err'; return; }
      log('campaign.stage', logOf(), ((o.creators || {}).name || 'A creator') + ' · changes requested');
      loadOptions();
    }).catch(function (e) { m.textContent = reviewSaid((e && e.message) || String(e)); m.className = 'msg err'; });
  }

  /* ---- The quality check ------------------------------------------------
     One sheet, opened by the one control it gates. It holds what it was
     opened with rather than reading the card again, because the card can
     repaint underneath an open sheet. */
  var qc = null;

  /* What has been ticked, per booking, for as long as this page is open.
     Closing the sheet used to throw the ticks away, so somebody who shut it
     to go and look at the file again came back to an empty list and started
     the whole run over: the checks had been made, and the record of them had
     not. Reported 2026-09-20. It is deliberately not stored in the database —
     a half-finished check is not a fact about the work — and it is cleared
     the moment the release goes through, so the next round is its own run. */
  var qcKept = {};

  function openQc(o, patch) {
    qcKept[o.id] = qcKept[o.id] || {};
    qc = { o: o, patch: patch, done: qcKept[o.id] };
    var files = (state.files && state.files[o.id]) || [];
    var name = (o.creators || {}).name || 'this creator';
    /* What goes to the client is the newest round handed in, hidden files
       left out: drawn here so the check is made on it. */
    var shown = files.filter(function (f) { return !f.hidden_at; });
    var top = shown.reduce(function (m, f) { return Math.max(m, Number(f.round || 1)); }, 0);
    files = shown.filter(function (f) { return Number(f.round || 1) === top; });
    $('qcWho').textContent = name + ' · ' +
      (files.length ? files.length + (files.length === 1 ? ' file' : ' files') : 'pasted link');
    var fbox = $('qcFiles');
    if (fbox) {
      var link = absUrl((patch && patch.draft_url) || o.draft_url);
      fbox.innerHTML = files.map(function (f) {
        var k = mediaKind(f);
        if (k === 'video') {
          return '<div class="qc-file is-video">' + ADspaceMedia.tag(f.url, 'controls playsinline preload="metadata"') +
            '<span class="qc-file-name">' + esc(f.name || '') + '</span></div>';
        }
        if (k === 'image') {
          return '<a class="qc-file is-image" href="' + esc(absUrl(f.url)) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(f.name || 'file') + '">' +
            '<img src="' + esc(f.url) + '" alt="" loading="lazy" onerror="this.remove()">' +
            '<span class="qc-file-name">' + esc(f.name || '') + '</span></a>';
        }
        return '<a class="filepin filepin-row qc-file-row" href="' + esc(absUrl(f.url)) + '" target="_blank" rel="noopener">' +
          '<span class="filepin-name">' + esc(f.name || f.url) + '</span></a>';
      }).join('') +
        (!files.length && link ? '<a class="plink" href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(link) + '</a>' : '');
    }
    /* What the check reads the file against: the request it answers, and the
       caption, said even when there is none (2026-09-27). */
    var ask = lastRequest(o), cap = $('qcCap');
    if (cap) {
      cap.innerHTML =
        (ask && Number(o.revision_round || 0) > Number(ask.round || 0)
          ? '<p class="qc-cap-lab">Changes</p><p class="qc-cap-text">' + esc(ask.note || 'No note.') + '</p>' : '') +
        '<p class="qc-cap-lab">Caption</p>' +
        (o.draft_caption ? '<p class="qc-cap-text">' + esc(o.draft_caption) + '</p>'
                         : '<p class="msg warn">No caption.</p>');
    }
    msg('qcMsg', '');
    var box = $('qcList');
    box.innerHTML = '';
    /* Fourteen checks read as fourteen only when they are one run. In three
       groups — what it says, what the brief asked for, how the file plays —
       it is three things to hold, which is what a person can. */
    /* One tick above the nine that ticks or clears them all, reading mixed
       while only some are ticked (the user, 2026-09-26). Each check still
       stands on its own below it, and a release still names who checked. */
    var all = document.createElement('label');
    all.className = 'qcrow qcall';
    all.innerHTML = '<input type="checkbox" id="qcAll"><span>Select all</span>';
    box.appendChild(all);
    var n = 0;
    QC_CHECKS.forEach(function (group) {
      var head = document.createElement('p');
      head.className = 'qcgroup';
      head.textContent = group[0];
      box.appendChild(head);
      group[1].forEach(function (word) {
        var row = document.createElement('label');
        row.className = 'qcrow';
        row.innerHTML = '<input type="checkbox" data-qc="' + n + '"' +
          (qc.done[n] ? ' checked' : '') + '><span>' + esc(word) + '</span>';
        box.appendChild(row);
        n++;
      });
    });
    var checks = box.querySelectorAll('input[data-qc]');
    var master = $('qcAll');
    var syncAll = function () {
      var on = Array.prototype.filter.call(checks, function (c) { return c.checked; }).length;
      master.checked = on === checks.length;
      master.indeterminate = on > 0 && on < checks.length;
    };
    Array.prototype.forEach.call(checks, function (el) {
      el.addEventListener('change', function () {
        qc.done[this.getAttribute('data-qc')] = this.checked;
        syncAll();
        qcCount();
      });
    });
    master.addEventListener('change', function () {
      var on = master.checked;
      Array.prototype.forEach.call(checks, function (c) { c.checked = on; qc.done[c.getAttribute('data-qc')] = on; });
      master.indeterminate = false;
      qcCount();
    });
    syncAll();
    /* What has already happened to this file, and what it is waiting for.
       Nothing is said on a first check, because one person checking and
       releasing is the ordinary case and a line about it is furniture. */
    var rows = qcRows(o), note = $('qcNote');
    var mine = (bridge.actorName && bridge.actorName()) || '';
    qc.already = rows.some(function (q) {
      return ((q.team_members || {}).name || '') === mine;
    });
    /* The ask is outstanding only until a second person has checked. It used
       to be read as `qc_second_wanted` alone, which made the flag permanent
       rather than a thing that gets satisfied: once two checks existed,
       everyone who had checked was still blocked, and the note told each of
       them they were the one who had asked. Reverting out of Client review is
       what put a satisfied check back in front of the sheet, so that is where
       it was seen — but the fault was in the reading, not in the revert, and
       the database had it right all along (`campaign_qc_pass` releases at two
       checks whoever calls, so the page was stricter than its own gate). */
    qc.outstanding = Boolean(o.qc_second_wanted) && rows.length < 2;
    /* Who asked is the first person who checked: the ask is made in the same
       call as their own check, so the earliest row is the asker and nothing
       has to be stored to know it. */
    var asker = rows.length ? ((rows[0].team_members || {}).name || 'a colleague') : '';
    if (!rows.length) { note.hidden = true; note.textContent = ''; }
    else {
      note.hidden = false;
      note.className = 'qc-note' + (qc.outstanding && qc.already ? ' is-blocked' : '');
      note.textContent =
        !o.qc_second_wanted
          ? 'Checked by ' + qcNames(o) + ' on ' + shortWhen(rows[0].checked_at) + '.'
        : qc.outstanding
          ? (qc.already
              ? 'You checked this on ' + shortWhen(rows[0].checked_at) +
                ' and asked for a second reviewer. Another colleague must complete the check.'
              : 'Checked by ' + asker + ' on ' + shortWhen(rows[0].checked_at) +
                '. Yours is the second review.')
          /* Both pairs of eyes have been on it. Naming both is what says the
             ask was answered, and by whom. */
          : 'Checked by ' + qcNames(o) + '. The second review is done.';
    }
    /* Asking for a second pair of eyes is a decision taken once: once
       somebody has, the booking is held and the only move left is to
       complete the check. */
    $('qcSecond').hidden = Boolean(o.qc_second_wanted);
    qcCount();
    $('qcSheet').hidden = false;
    var first = box.querySelector('input');
    if (first) first.focus();
  }

  function shortWhen(iso) {
    return (iso && ADspaceClock.date(iso, { year: false })) || 'an earlier date';
  }

  function qcCount() {
    if (!qc) return;
    var all = qcAll();
    var n = all.filter(function (_, i) { return qc.done[i]; }).length;
    var short = n < all.length;
    $('qcCount').textContent = n + ' of ' + all.length + ' checked';
    /* All of them, or the gate is decoration. The count is what says why the
       button will not move, so nothing has to be explained in a sentence.
       A booking held for a second reviewer will not move for the person who
       asked, and saying that before the press is error prevention rather
       than a refusal afterwards — but only while it is still held. Once two
       people have checked, the ask has been answered and nobody is blocked;
       reading the flag alone made it permanent and deadlocked everyone who
       had checked, which is the state a revert out of Client review leaves
       the sheet in. */
    $('qcGo').disabled = short || Boolean(qc.outstanding && qc.already);
    $('qcSecond').disabled = short;
  }

  function shutQc() {
    $('qcSheet').hidden = true; qc = null;
    /* A video left playing in a shut sheet would go on being heard. */
    Array.prototype.forEach.call(document.querySelectorAll('#qcFiles video'), function (v) { try { v.pause(); } catch (e) {} });
  }

  $('qcClose').addEventListener('click', shutQc);
  $('qcCancel').addEventListener('click', shutQc);
  $('qcSheet').addEventListener('click', function (e) { if (e.target === this) shutQc(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('qcSheet').hidden) shutQc();
  });

  $('qcGo').addEventListener('click', function () { qcPass(false); });
  $('qcSecond').addEventListener('click', function () { qcPass(true); });

  /* The one call that releases a booking, and the one that holds it for a
     second pair of eyes. The database decides which: it records this
     person's check, and releases only where the gate is satisfied — one
     checker, or two distinct ones where somebody asked for a second. The
     page never writes `reviewing` itself, and a trigger refuses that move
     whatever is sent, so the nine ticks are a gate rather than a speed bump
     on one screen.

     `want` is a decision, not a state: pressing it a second time as the same
     person is the same check, the count does not move, and the booking stays
     held. That is the no-self-approval rule, and it lives in the database. */
  function qcPass(want) {
    if (!qc) return;
    var o = qc.o, patch = qc.patch, who = (bridge.actorName && bridge.actorName()) || 'the team';
    $('qcGo').disabled = true; $('qcSecond').disabled = true;
    /* Whatever else the sheet was going to save with the move (a pasted
       draft link) is written first: the function moves the state and nothing
       else, so a field somebody typed in the card is not lost to the press. */
    var fields = Object.keys(patch || {}).filter(function (k) { return k !== 'state'; });
    var pre = fields.length
      ? db.from('campaign_options').update(patch).eq('id', o.id).select('id')
      : Promise.resolve({ data: [{}] });
    pre.then(function (u) {
      /* A refused save of the typed fields stops the release: the client
         would otherwise receive the draft without the link just typed. */
      if (u.error || !(u.data || []).length) return { notSaved: true };
      return db.rpc('campaign_qc_pass', { p_option: o.id, p_want_second: !!want });
    }).then(function (r) {
      qcCount();
      if (r.notSaved) { msg('qcMsg', 'Not released. The draft link was not saved; the database refused the request.', 'err'); return; }
      if (r.error) { msg('qcMsg', r.error.message, 'err'); return; }
      var out = r.data || {};
      if (out.error) { msg('qcMsg', SAID_QC[out.error] || out.error, 'err'); return; }
      /* Who checked and when. Every check is required, so the row is the
         evidence that all nine were made; nine booleans a person would be
         nine times the data for the same fact. */
      /* Who checked is the entry's own `actor`; the detail names only the
         creator and what is still owed. */
      log('campaign.qc', logOf(),
        ((o.creators || {}).name || 'A creator') +
        (out.state === 'waiting' ? ' · Second reviewer requested' : ''));
      /* The run is spent. A booking sent back for changes is checked again
         from the top, because it is a different file. */
      delete qcKept[o.id];
      shutQc();
      /* Said on the card it moved (2026-10-20, CMP-6). */
      if (out.state !== 'waiting') say('card:' + o.id, 'Released to the client.');
      loadOptions();
    }).catch(function (e) {
      qcCount();
      msg('qcMsg', String((e && e.message) || e), 'err');
    });
  }

  /* Every refusal in the team's own words, never the database's. */
  var SAID_QC = {
    denied: 'You do not have permission to release this draft. Please ask an admin.',
    'no-booking': 'This booking no longer exists.',
    'not-submitted': 'Nothing submitted for this booking.',
    'qc-required': 'Complete the quality check, then release to the client.'
  };

  function advanceOption(o, to, fields) {
    var patch = Object.assign({}, fields || {}, { state: to });
    // Leaving `changes` ends that round, so whose it was goes with it.
    if (o.state === 'changes') patch.changes_by = null;
    db.from('campaign_options').update(patch).eq('id', o.id).select('id').then(function (r) {
      if (r.error) { cardSay(o, reviewSaid(r.error.message), 'err'); return; }
      if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
      log('campaign.stage', logOf(), ((o.creators || {}).name || 'A creator') + ' · ' + wordFor(to));
      if (to === 'completed') { billOnDone(o); loadOptions(); return; }
      if (to !== 'posted') { loadOptions(); return; }
      seedPosts(o, function () { loadOptions(); });
    });
  }
  /* A booking marked Completed makes its creator's draft bill in Bukku
     (CREATOR BILL ON COMPLETED, 2026-11-27): the same createbill as Create
     bill, asked `auto`, so bukku-sync checks the Business setting and the
     state first, then the fee, the link and a bill already held. Said on
     the card only to a colleague who sees creator payments; nothing else
     on the campaign shows a bill. */
  function billOnDone(o) {
    var on = Number(window.ADspaceMoney && window.ADspaceMoney.setting && window.ADspaceMoney.setting('creator_bill_on_completed')) === 1;
    if (!on || !mayPart('campaigns.pay', 'view')) return;
    if (!mayPart('campaigns.pay', 'work')) { cardSay(o, BILL_DONE.notMade + ' ' + BILL_DONE.denied, 'warn'); return; }
    db.functions.invoke('bukku-sync', { body: { action: 'createbill', options: [o.id], auto: true } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? { error: code } : (r.data || { error: 'failed' }); });
    }).then(function (d) {
      var x = (d.results || [])[0] || d;
      if (x.error === 'auto-off' || x.error === 'not-completed') return;
      if (x.error === 'not-confirmed' || x.error === 'failed') { cardSay(o, BILL_DONE.unsure, 'warn'); return; }
      if (x.error === 'in-bukku') { cardSay(o, BILL_DONE.notMade + ' ' + 'Bill ' + (x.number || '') + ' in Bukku already has this Job reference. Read the bills from Bukku.', 'warn'); return; }
      if (x.error) {
        cardSay(o, BILL_DONE.notMade + ' ' + (JOB_SAID[x.error] || (window.ADspaceBukku && window.ADspaceBukku.said ? window.ADspaceBukku.said(x) : x.error)), 'warn');
        return;
      }
      cardSay(o, 'Draft bill ' + (x.made || '') + ' created in Bukku.', 'ok');
    }).catch(function () { cardSay(o, BILL_DONE.unsure, 'warn'); });
  }
  var BILL_DONE = {
    notMade: 'No bill created in Bukku.',
    denied: 'You do not have permission to create bills. Please ask an admin.',
    unsure: 'Bukku did not confirm the bill. Read the creator\u2019s bills from Bukku before you create it again.'
  };

  /* A booking's platforms: its rows (`campaign_option_platforms`), as keys
     in the order given. */
  function platformsOf(o) {
    return (o.campaign_option_platforms || []).slice().sort(function (a, b) { return a.position - b.position; })
      .map(function (r) { return r.platform; });
  }
  /* They are written by the one function, as keys in the order given;
     answers what refused it, else null. */
  var PLAT_SAID = {
    denied: 'You do not have permission to change a booking. Please ask an admin.',
    'bad-platform': 'One of the chosen platforms is no longer offered. Choose the platforms again.',
    'not-found': 'Not saved. The booking was removed.'
  };
  function setPlats(id, keys) {
    return db.rpc('campaign_option_platforms_set', { p_option: id, p_keys: keys || [] }).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error) return r.error.message;
      return d.error ? (PLAT_SAID[d.error] || 'Not saved. The database refused the request.') : null;
    });
  }

  function seedPosts(o, then) {
    /* A refused read or write is said on the card (2026-10-22, CMP-5); the
       results then read what is there. */
    db.from('option_posts').select('platform').eq('option_id', o.id).then(function (r) {
      if (r.error) { say('card:' + o.id, 'Results could not be prepared. Please try again.', 'err'); then(); return; }
      var have = {};
      (r.data || []).forEach(function (p) { have[p.platform] = true; });
      var rows = platformsOf(o).filter(function (p) { return !have[p]; })
        .map(function (p) { return { option_id: o.id, platform: p, window_days: 7 }; });
      if (!rows.length) { then(); return; }
      db.from('option_posts').insert(rows).then(function (w) {
        if (w.error) say('card:' + o.id, 'Results could not be prepared. ' + w.error.message, 'err');
        then();
      }).catch(function () { then(); });
    }).catch(function () { then(); });
  }

  function paintPosts(box, o, fresh) {
    if (PIPELINE.indexOf(o.state) < PIPELINE.indexOf('posted')) { box.innerHTML = ''; return; }
    var head = '<div class="kstep-title">Results</div>';
    box.className = 'kstep kstep-results';
    box.innerHTML = head + '<div class="empty">Loading…</div>';
    /* Painted from loadOptions' one read where it holds this booking; read
       alone only on Try again or for a booking it did not cover (audit 2026-11-15). */
    var read = !fresh && postsHeld(o.id)
      ? Promise.resolve(state.postsErr ? { error: { message: state.postsErr } } : { data: (state.posts[o.id] || []).slice() })
      : db.from('option_posts').select('*').eq('option_id', o.id);
    read.then(function (r) {
      /* A refused read is never drawn as no placements (2026-10-22, CMP-5). */
      if (r.error) {
        box.innerHTML = head + '<div></div>';
        UI.failLine(box.lastChild, 'Results', r.error.message, function () { paintPosts(box, o, true); });
        return;
      }
      var rows = r.data || [];
      if (!rows.length) {
        box.innerHTML = head + '<div class="empty">No posts.</div>';
        return;
      }
      box.innerHTML = head;
      rows.forEach(function (p) {
        var w = document.createElement('div');
        w.className = 'postrow';
        /* The step's own ground and field grid, like every other step on the
           card: the rows were a white band of inline-sized boxes across the
           recessed step (reported 2026-09-27). The platform is read, not a
           field. */
        var num = function (label, key) {
          /* A count reads with its separators, as a report's figures do
             (2026-10-22, CMP-16); figIn reads it back. */
          return '<label class="kfield"><span>' + label + '</span><input class="input" data-p="' + key +
            '" data-fig type="text" inputmode="numeric" autocomplete="off" value="' + (p[key] == null ? '' : figOut(p[key])) + '"></label>';
        };
        /* The count period is the team's alone: the creator fills in the
           link and the numbers on their own page, and cannot enter numbers
           until it is set (2026-09-27). Prefilled from the publish date, a
           week, until somebody saves it. */
        var from = p.measure_from || p.published_at || '';
        var to = p.measure_to || (p.published_at ? addDays(p.published_at, Math.max(Number(p.window_days || 7), 1) - 1) : '');
        var byWho = p.entered_by === 'creator' ? 'Entered by the creator' : p.entered_by === 'team' ? 'Entered by the team' : '';
        var stamp = p.entered_at ? niceStamp(p.entered_at) : (p.measured_at ? niceDate(p.measured_at) : '');
        /* At View the placement is read: its link, its days and its figures,
           never a field (2026-10-14, audit CAMP-1). */
        if (!mayWork()) {
          var facts = [];
          if (p.published_at) facts.push(['Posted on', niceDate(p.published_at)]);
          if (p.measure_from || p.measure_to) facts.push(['Results period', [p.measure_from, p.measure_to].filter(Boolean).map(niceDate).join(' to ')]);
          ['impressions', 'engagements', 'views'].forEach(function (k) {
            if (p[k] != null) facts.push([k.charAt(0).toUpperCase() + k.slice(1), Number(p[k]).toLocaleString()]);
          });
          w.innerHTML =
            '<div class="postrow-head"><b>' + esc(platWord(p.platform)) + '</b>' +
              ((byWho || stamp) ? '<span>' + esc([byWho, stamp].filter(Boolean).join(' · ')) + '</span>' : '') + '</div>' +
            (absUrl(p.post_url) ? '<div class="kfields"><div class="kfield kfield-wide"><span>Post link</span>' +
              '<a class="plink kread-link" href="' + esc(absUrl(p.post_url)) + '" target="_blank" rel="noopener">' + esc(p.post_url) + '</a></div></div>' : '') +
            (facts.length ? '<dl class="ovfacts kplan">' + facts.map(function (f) {
              return '<div><dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd></div>';
            }).join('') + '</dl>' : (p.post_url ? '' : '<p class="kplan-none">Not recorded.</p>'));
          box.appendChild(w);
          return;
        }
        w.innerHTML =
          '<div class="postrow-head"><b>' + esc(platWord(p.platform)) + '</b>' +
            ((byWho || stamp) ? '<span>' + esc([byWho, stamp].filter(Boolean).join(' · ')) + '</span>' : '') + '</div>' +
          '<div class="kfields">' +
            '<label class="kfield kfield-wide"><span>Post link</span>' +
              '<textarea class="input" data-p="post_url" rows="1" data-oneline inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://">' + esc(p.post_url || '') + '</textarea></label>' +
            '<label class="kfield"><span>Posted on</span>' +
              '<input class="input" data-p="published_at" type="date" value="' + esc(p.published_at || '') + '"></label>' +
            '<label class="kfield"><span>Results from</span>' +
              '<input class="input" data-p="measure_from" type="date" value="' + esc(from) + '"></label>' +
            '<label class="kfield"><span>Results to</span>' +
              '<input class="input" data-p="measure_to" type="date" value="' + esc(to) + '"></label>' +
            num('Impressions', 'impressions') + num('Engagements', 'engagements') + num('Views', 'views') +
          '</div>' +
          /* Each placement is saved by the card's one Save (2026-10-20,
             CMP-5: a Posted card drew three); its refusal is said here. */
          saidHtml('post:' + p.id).replace('data-said', 'data-said data-p-msg');
        w.__save = function () {
          var patch = {}, badLink = null, badFig = null;
          Array.prototype.forEach.call(w.querySelectorAll('[data-p]'), function (i) {
            var k = i.getAttribute('data-p');
            var v = i.value.trim();
            if (k === 'post_url') {
              var u = absUrl(v);
              if (v && !u) badLink = i;
              v = u;
            }
            if (i.hasAttribute('data-fig')) {
              var n = figIn(v);
              if (v !== '' && (n === null || n < 0) && !badFig) badFig = i;
              patch[k] = n;
              return;
            }
            patch[k] = v === '' ? null : v;
          });
          var m = w.querySelector('[data-p-msg]');
          var no = function (t) { m.textContent = t; m.className = 'msg err'; return Promise.resolve(false); };
          /* A post link that is not a web address is refused, never saved as
             none (2026-10-17). */
          if (badLink) { badLink.focus(); return no('Enter a web address.'); }
          if (badFig) { badFig.focus(); return no('Enter a whole number of 0 or more.'); }
          if (patch.measure_from && patch.measure_to && patch.measure_to < patch.measure_from) return no('Choose an end date on or after the start date.');
          var moved = function (k) { return (patch[k] == null ? '' : String(patch[k])) !== (p[k] == null ? '' : String(p[k])); };
          if (!Object.keys(patch).some(moved)) return Promise.resolve(true);
          var figures = ['impressions', 'engagements', 'views'].some(moved);
          if (figures) patch.measured_at = ADspaceClock.today();
          /* Who entered the post and its numbers; setting the period alone
             leaves the creator's entry theirs. */
          if (figures || moved('post_url') || moved('published_at')) {
            patch.entered_by = 'team';
            patch.entered_at = new Date().toISOString();
          }
          return db.from('option_posts').update(patch).eq('id', p.id).select('id').then(function (res) {
            if (res.error) return no(res.error.message);
            if (!(res.data || []).length) return no('Not saved. The database refused the request.');
            return true;
          });
        };
        Array.prototype.forEach.call(w.querySelectorAll('[data-fig]'), function (i) {
          i.addEventListener('blur', function () { var n = figIn(i.value); if (n !== null && n >= 0) i.value = figOut(n); });
        });
        box.appendChild(w);
      });
    });
  }
  function figOut(n) { return Number(n).toLocaleString('en-GB', { maximumFractionDigits: 0 }); }
  function figIn(v) {
    var x = String(v == null ? '' : v).replace(/[,\s]/g, '');
    return x === '' || !/^-?\d+$/.test(x) ? null : Number(x);
  }

  /* Withdrawn and replaced both end a booking, and they are not the same
     thing. A creator pulling out frees the slot. A client changing their mind
     after the shoot does not, because the shoot still gets paid for. */
  function endOption(o, kind) {
    var name = (o.creators || {}).name || 'this creator';
    var shot = PIPELINE.indexOf(o.state) >= PIPELINE.indexOf('pending_draft');
    var goodwill = false;

    goodwill = kind === 'replaced' && shot;

    /* This used to be two browser dialogs: a confirm stating the consequence,
       then a bare prompt for the reason, which arrived after the decision had
       already been taken and said only "Reason for withdrawal:". One sheet
       states what it costs and takes the reason in the same breath, which is
       what this portal's own rule asks of an act that has to be explained
       before it is agreed to. The reason is required, because it is the whole
       of what the record will carry afterwards. */
    window.ADspaceConfirm.ask({
      title: kind === 'withdrawn' ? 'Withdraw' : 'Replace',
      body: (goodwill
              ? name + ' has already filmed, so replacing them is goodwill: they are still paid. '
              : '')
          + 'The booking is kept for invoice reconciliation, and '
          + (kind === 'withdrawn' || !goodwill ? 'the place opens for somebody else.'
                                               : 'the place stays filled.'),
      go: kind === 'withdrawn' ? 'Withdraw' : 'Replace',
      tone: 'warn',
      field: {
        label: kind === 'withdrawn' ? 'Reason' : 'Reason',
        placeholder: 'Describe what happened. It is kept in the Activity record.',
        rows: 3,
        need: 'Enter a reason.'
      }
    }, function (why) {
      db.from('campaign_options')
        .update({ state: kind, drop_reason: why.trim() || null, goodwill: goodwill })
        .eq('id', o.id).select('id').then(function (r) {
          if (r.error) { cardSay(o, r.error.message, 'err'); return; }
          if (!(r.data || []).length) { cardSay(o, 'Not saved. The database refused the request.', 'err'); return; }
          log(kind === 'withdrawn' ? 'campaign.withdrawn' : 'campaign.replaced', name, why);
          cardSay(o, kind === 'withdrawn'
            ? name + ' withdrawn. Another creator can be booked in their place.'
            : name + ' replaced.' + (goodwill ? ' Recorded as goodwill.' : ' Another creator can be booked in their place.'), 'warn');
          loadOptions();
        });
    });
  }

  function paintRollup(live) {
    var posted = live.filter(function (o) {
      return PIPELINE.indexOf(o.state) >= PIPELINE.indexOf('posted');
    });
    if (!posted.length) { $('rollup').hidden = true; return; }
    /* From loadOptions' one read of these bookings, never every booking's
       results in the database (audit 2026-11-15). */
    var held = !state.postsErr && posted.every(function (o) { return postsHeld(o.id); });
    var read = held ? Promise.resolve({ data: posted.reduce(function (a, o) { return a.concat(state.posts[o.id] || []); }, []) })
      : db.from('option_posts').select('*').in('option_id', posted.map(function (o) { return o.id; }));
    read.then(function (r) {
      var mine = {};
      posted.forEach(function (o) { mine[o.id] = true; });
      var rows = (r.data || []).filter(function (p) { return mine[p.option_id]; });
      var sum = function (k) {
        return rows.reduce(function (s, p) { return s + Number(p[k] || 0); }, 0);
      };
      var imp = sum('impressions'), eng = sum('engagements'), vie = sum('views');
      var spend = posted.reduce(function (s, o) { return s + Number(o.rate || 0); }, 0);
      $('rollup').hidden = false;
      $('rollupTally').innerHTML =
        tallyCell('Posts', rows.length) +
        tallyCell('Impressions', imp.toLocaleString()) +
        tallyCell('Engagements', eng.toLocaleString()) +
        tallyCell('Views', vie.toLocaleString()) +
        /* Spend is the client's prices: withheld below `campaigns.rate`. */
        (mayRate('view') ? tallyCell('Spend', money(spend)) +
          (eng ? tallyCell('Cost per engagement', money2(spend / eng)) : '') : '');
    });
  }

  // ---- Closed panels: open on demand, or on their own when there is reason to
  function disclose(toggleId, bodyId) {
    var t = $(toggleId), b = $(bodyId);
    if (!t || !b) return;
    t.addEventListener('click', function () {
      var open = b.hidden;
      b.hidden = !open;
      t.setAttribute('aria-expanded', String(open));
      t.classList.toggle('is-open', open);
    });
  }
  function setOpen(toggleId, bodyId, open) {
    $(bodyId).hidden = !open;
    $(toggleId).setAttribute('aria-expanded', String(open));
    $(toggleId).classList.toggle('is-open', open);
  }
  disclose('invoiceToggle', 'invoiceBody');

  /* ---- Invoice: raised after confirmation, attached here -----------------
     An invoice follows an accepted booking, so the panel is not there to fill
     in before one exists. Accepted means at least one creator is in
     production: reverting the last of them back to options takes the panel
     away again, on this page and on the client's. */
  function accepted() {
    return (state.options || []).some(function (o) { return IN_PRODUCTION.indexOf(o.state) > -1; });
  }

  /* The campaign's invoice is made in Bukku (CAMPAIGN INVOICE FROM BUKKU,
     the user, 2026-11-25): Create invoice in Bukku makes a draft of one line
     a booked creator on the client's Bukku contact, its number Bukku's; a
     linked invoice reads its state, amount and PDF from Bukku each visit,
     nothing kept but its number and id. An invoice typed or uploaded before
     stays as it was, read only. */
  var invRead = {};
  var INV_STATE = { draft: ['is-off', 'Draft'], issued: ['is-warn', 'Issued'], paid: ['is-ok', 'Paid'],
    overdue: ['is-danger', 'Overdue'], void: ['is-off', 'Void'] };
  var INV_SAID = {
    invoiced: 'This campaign already has an invoice. Refresh the page.',
    'no-model': 'Set the sample invoice in Settings (Accounting, Bukku) first.',
    nothing: 'No confirmed creator has a client rate. Set the client rate on a confirmed booking first.',
    creating: 'An invoice for this campaign is being created. Refresh the page in a moment.',
    'not-confirmed': 'Bukku did not confirm the invoice. Refresh the page in a moment, then try again.',
    'bad-number': 'Enter the invoice number as it appears in Bukku.',
    denied: 'You do not have permission to invoice campaigns. Please ask an admin.'
  };
  function invSaid(x) {
    var W = window.ADspaceWords.line;
    if (x.error === 'not-linked') return W.bukkuLinkClient;
    if (x.error === 'no-fx') return W.fxUnset;
    if (x.error === 'no-model' && x.number) return 'Invoice ' + x.number + ', the sample invoice in Settings (Accounting, Bukku), was not found in Bukku. Check the number in Settings.';
    if (x.error === 'no-invoice') return 'Bukku has no invoice ' + x.number + ' for this client. Check the number, then try again.';
    if (x.error === 'not-filed') return W.invoiceNotFiled(x.number);
    return INV_SAID[x.error] || (window.ADspaceBukku ? window.ADspaceBukku.said(x) : W.notSent);
  }
  function invCall(body) {
    return db.functions.invoke('bukku-sync', { body: Object.assign({ action: 'campaigninvoice' }, body) }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) { return code ? Object.assign({}, r.data || {}, { error: code }) : (r.data || { error: 'failed' }); });
    }).catch(function () { return { error: 'failed' }; });
  }
  var DOTS3 = window.ADspaceIcons.glyph('more');
  function invMenu(groups) {
    return '<span class="team-act"><button class="kmenu-btn" type="button" data-a="invmenu" aria-label="More actions" aria-expanded="false">' + DOTS3 + '</button>' +
      '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items(groups) + '</div></span>';
  }
  var invWeb = null;
  function invToken(no) {
    return '<button class="serial-copy" type="button" data-a="invcopy" aria-label="Copy ' + esc(no) + '">' + esc(no) + '</button>';
  }

  function paintInvoice(c) {
    var on = accepted();
    $('invoicePanel').hidden = !on;
    if (!on) { setOpen('invoiceToggle', 'invoiceBody', false); return; }
    // The closed panel says what it holds.
    $('invoiceSummary').textContent = c.bukku_invoice_id ? (c.invoice_no || 'In Bukku')
      : c.invoice_file ? (c.invoice_no ? c.invoice_no + ' · PDF attached' : 'PDF attached')
      : c.invoice_no || 'Not issued';
    /* The invoice is Finance's at Work; at View it is read alone. */
    var mayFinance = mayPart('campaigns.finance', 'work');
    var cur = $('invCurrent');
    if (c.bukku_invoice_id) {
      var r = invRead[c.id];
      if (!r || r.bukku !== c.bukku_invoice_id) {
        cur.innerHTML = '<div class="invline">' + invToken(c.invoice_no || '') + '<span class="muted">Loading…</span></div>';
        var ask = invRead[c.id] = { bukku: c.bukku_invoice_id, reading: true };
        invCall({ op: 'status', campaign: c.id }).then(function (x) {
          if (invRead[c.id] !== ask) return;
          invRead[c.id] = Object.assign({ bukku: c.bukku_invoice_id }, x);
          if (state.campaign === c) paintInvoice(c);
        });
      } else if (!r.reading) {
        var st = r.error ? null : r.gone ? ['is-warn', 'Not found in Bukku'] : INV_STATE[r.state] || INV_STATE.issued;
        /* The state on the number's line before its ⋯ (DESIGN.md §5): Open
           in Bukku and Unlink are rare, so they wait in it. */
        var items = [[r.web ? { a: 'invweb', label: 'Open in Bukku' } : null], [], [], [],
          [mayFinance ? { a: 'invunlink', label: 'Unlink' } : null]];
        var menu = items[0][0] || items[4][0] ? invMenu(items) : '';
        cur.innerHTML = '<div class="invline">' + invToken(r.number || c.invoice_no || '') +
            (r.amount != null ? '<b class="invamt">' + esc(billMoney(r.amount, r.currency)) + '</b>' : '') +
            '<span class="invend">' + (st ? '<span class="chip-state ' + st[0] + '">' + st[1] + '</span>' : '') + menu + '</span></div>' +
          (r.error ? '<p class="msg err">' + esc(invSaid(r)) + '</p>' : '') +
          (r.error || absUrl(r.pdf) ? '<div class="row acts invacts">' +
            (absUrl(r.pdf) ? '<a class="btn btn-sm" href="' + esc(absUrl(r.pdf)) + '" target="_blank" rel="noopener">Download PDF</a>' : '') +
            (r.error ? '<button class="btn btn-sm" type="button" data-a="invagain">Try again</button>' : '') +
          '</div>' : '');
        if (r.web) invWeb = r.web;
      }
    } else if (c.invoice_no || c.invoice_file) {
      /* Typed or uploaded before the invoice came from Bukku: read only.
         The file's address is Campaigns finance's (SIGN-OUT 2): View
         invoice asks sign-download, which answers a five-minute link to a
         private file, or an older public address as it is. */
      var leave = 'View invoice' +
        window.ADspaceIcons.glyph('out');
      cur.innerHTML = '<div class="invline">' + (c.invoice_no ? invToken(c.invoice_no) : '') +
        (c.invoice_uploaded_at ? '<span class="muted">Uploaded ' + niceDate(String(c.invoice_uploaded_at).slice(0, 10)) + '</span>' : '') + '</div>' +
        (c.invoice_file && mayPart('campaigns.finance', 'view') ? '<div class="row acts invacts">' +
          '<button class="btn btn-sm btn-icon" id="invView" type="button">' + leave + '</button></div>' : '');
    } else if (mayFinance) {
      cur.innerHTML = '<div class="row acts invacts">' +
        '<button class="btn btn-primary" type="button" data-a="invcreate" data-gate="bukku">Create invoice in Bukku</button>' +
        '<button class="btn" type="button" data-a="invlink" data-gate="bukku">Link existing invoice</button></div>';
    } else {
      cur.innerHTML = '';
    }
    wireInvoice(c, cur);
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(cur);
    if (!invKeep) msg('invMsg', '');
    invKeep = false;
  }
  var invKeep = false;
  function invSay(text, tone) { invKeep = true; msg('invMsg', text, tone); }

  function wireInvoice(c, cur) {
    var on = function (a, fn) { var b = cur.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener('click', fn); };
    on('invcopy', function () { window.ADspaceCopy.to(this, this.textContent); });
    on('invagain', function () { delete invRead[c.id]; paintInvoice(c); });
    var v = cur.querySelector('#invView');
    if (v) v.addEventListener('click', function () { openPrivateInvoice(c); });
    var mb = cur.querySelector('[data-a="invmenu"]');
    if (mb) mb.addEventListener('click', function (e) {
      e.stopPropagation();
      var m = mb.parentNode.querySelector('.kmenu'), open = m.hidden;
      shutMenus();
      m.hidden = !open; mb.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(mb, m);
    });
    var shut = function () { var m = mb && mb.parentNode.querySelector('.kmenu'); if (m) m.hidden = true; if (mb) mb.setAttribute('aria-expanded', 'false'); };
    on('invcreate', function () { createInvoice(c, this); });
    on('invlink', function () { linkInvoice(c, this); });
    on('invweb', function () { shut(); if (invWeb) window.open(absUrl(invWeb), '_blank', 'noopener'); });
    on('invunlink', function () { shut(); unlinkInvoice(c, mb); });
  }
  function charged() {
    return (state.options || []).filter(function (o) { return IN_PRODUCTION.indexOf(o.state) > -1 && !o.goodwill && Number(o.rate) > 0; });
  }
  function tookInvoice(c, x) {
    c.bukku_invoice_id = x.bukku; c.invoice_no = x.number;
    invRead[c.id] = Object.assign({ bukku: x.bukku }, x);
    paintInvoice(c);
  }
  function createInvoice(c, btn) {
    var n = charged().length;
    window.ADspaceConfirm.ask({ title: 'Create invoice in Bukku?', go: 'Create invoice', wait: true, opener: btn,
      body: 'A draft invoice of ' + n + (n === 1 ? ' line' : ' lines') + ', one for each confirmed creator at the client rate, will be created in Bukku for this client. Issue it in Bukku when it is ready.'
    }, function () {
      return invCall({ op: 'create', campaign: c.id }).then(function (x) {
        if (x.error && !x.ok) return invSaid(x);
        if (x.error === 'in-bukku') {
          return readCampaign(c).then(function () { invSay('Invoice ' + x.number + ' was already in Bukku and is now linked.', 'ok'); return ''; });
        }
        tookInvoice(c, x);
        invSay('Draft invoice ' + x.number + ' created in Bukku.', 'ok');
        return '';
      });
    });
  }
  function readCampaign(c) {
    return db.from('campaigns').select('bukku_invoice_id, invoice_no').eq('id', c.id).maybeSingle().then(function (r) {
      if (r.data) { c.bukku_invoice_id = r.data.bukku_invoice_id; c.invoice_no = r.data.invoice_no; }
      delete invRead[c.id];
      paintInvoice(c);
    });
  }
  function linkInvoice(c, opener, number, then) {
    var go = function (num) {
      return invCall({ op: 'link', campaign: c.id, number: num }).then(function (x) {
        if (x.error) return invSaid(x);
        tookInvoice(c, x);
        if (then) then(); else invSay('Linked to invoice ' + x.number + '.', 'ok');
        return '';
      });
    };
    if (number) return go(number);
    window.ADspaceConfirm.ask({ title: 'Link existing invoice', go: 'Link', wait: true, opener: opener,
      field: { name: 'number', label: 'Invoice number', value: '', maxlength: 40, placeholder: 'AINV000123' } }, function (v) {
      var num = String((v && v.number) || '').trim().toUpperCase();
      if (!num) return 'Enter the invoice number.';
      return go(num);
    });
  }
  function unlinkInvoice(c, opener) {
    var no = c.invoice_no || '';
    window.ADspaceConfirm.ask({ title: 'Unlink invoice?', go: 'Unlink', tone: 'warn', wait: true, opener: opener,
      body: 'This campaign will no longer be linked to invoice ' + no + '. Nothing changes in Bukku.'
    }, function () {
      return db.rpc('campaign_invoice_unlink', { p_campaign: c.id }).then(function (r) {
        var d = r.data || {};
        if (r.error) return r.error.message;
        if (d.error) return d.error === 'not-linked' ? 'This campaign is no longer linked to an invoice. Refresh the page.' : invSaid(d);
        c.bukku_invoice_id = null; c.invoice_no = null; delete invRead[c.id];
        paintInvoice(c);
        undoBar('Invoice unlinked.', function () {
          linkInvoice(c, null, no, function () { invSay('Linked to invoice ' + no + ' again.', 'ok'); }).then(function (m) { if (m) invSay(m, 'err'); });
        }, $('invMsg'));
        return '';
      });
    });
  }

  /* The tab opens on the press, before the link returns, so a browser that
     blocks pop-ups after an await still lets it through. */
  function openPrivateInvoice(c) {
    var tab = window.open('', '_blank');
    msg('invMsg', 'Opening…');
    db.functions.invoke('sign-download', { body: { campaignId: c.id } }).then(function (r) {
      var u = r && r.data && r.data.url;
      if (r.error || !u) throw new Error('The invoice could not be opened. Please try again.');
      if (tab) tab.location.href = u; else location.href = u;
      msg('invMsg', '');
    }).catch(function (e) { if (tab) tab.close(); msg('invMsg', e.message.trim(), 'err'); });
  }

  var undoTimer = null;
  /* The way back is drawn where the act happened.

     `#campUndo` is one bar at the top of the campaign record, above the pane
     strip. Taking a handed-in file off happens inside a creator's card, which
     on a campaign of five creators is most of a screen further down: the file
     vanished from under the pointer and the bar offering it back rendered
     223px above the top of the window, measured. A safeguard nobody can see is
     not one, and this is the fault behind "there is no way back" on a control
     that has had a way back since it shipped.

     `host` is the element the act belongs to; the bar is put directly after it
     and taken away again. Without one it falls back to the record's own bar,
     which is right for something at the top of the record. */
  function undoBar(text, undo, host) {
    var bar = host && host.parentNode && window.ADspaceAdmin.undoHere(text, undo, host);
    if (!bar) {
      bar = $('campUndo');
      bar.hidden = false;
      bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
      bar.querySelector('button').addEventListener('click', function () { shutUndo(bar); undo(); });
      clearTimeout(undoTimer);
      undoTimer = setTimeout(function () { shutUndo(bar); }, 8000);
    }
    /* It is put where the act was, so it is already on screen in the ordinary
       case; this is for the one where the card sits at the very foot of the
       pane and the bar lands under the fold it opened in. */
    if (bar.scrollIntoViewIfNeeded) bar.scrollIntoViewIfNeeded();
    else if (bar.getBoundingClientRect().bottom > window.innerHeight) {
      bar.scrollIntoView({ block: 'nearest' });
    }
  }
  function shutUndo(bar) {
    bar.hidden = true;
    if (bar.classList.contains('undobar-here') && bar.parentNode) bar.parentNode.removeChild(bar);
  }
  // ---- Locking the selection ---------------------------------------------
  if ($('campLock2')) $('campLock2').addEventListener('click', function () { $('campLock').click(); });
  $('campLock').addEventListener('click', function () {
    var picked = state.options.filter(function (o) { return o.state === 'shortlisted'; });
    if (!picked.length) {
      msg('campWorkMsg', 'No creators selected.', 'err');
      return;
    }
    $('lockHeading').textContent = 'Confirm ' + picked.length +
      (picked.length === 1 ? ' creator' : ' creators');
    $('lockList').innerHTML = picked.map(function (o) {
      return '<div class="act"><span class="act-subject">' + esc((o.creators || {}).name || '') +
        '</span><span class="muted act-when">' + esc(rateText(o)) + '</span></div>';
    }).join('');
    $('lockPerson').value = '';
    lockKey = null;
    /* The colleague's name, never their sign-in email (audit CAMP-11). */
    $('lockBy').textContent = (bridge.actorName && bridge.actorName()) || (bridge.actor && bridge.actor()) || '';
    msg('lockMsg', '');
    $('lockSheet').hidden = false;
  });

  function shutLock() { $('lockSheet').hidden = true; }
  $('lockClose').addEventListener('click', shutLock);
  $('lockCancel').addEventListener('click', shutLock);
  $('lockSheet').addEventListener('click', function (e) {
    if (e.target === $('lockSheet')) shutLock();
  });

  $('lockGo').addEventListener('click', function () {
    // Who did this is whoever is signed in; the client's own name is worth
    // keeping when we have it but is not a gate.
    var who = (bridge.actor && bridge.actor()) || '';
    var person = ($('lockPerson').value || '').trim() || who;
    var source = $('lockSource').value;
    var picked = state.options.filter(function (o) { return o.state === 'shortlisted'; });
    var ids = picked.map(function (o) { return o.id; });
    var btn = this;
    if (btn.disabled) return;

    /* One act (audit S3, 2026-10-10): the confirmation, the bookings and the
       campaign move together in `campaign_confirm_creators`, which refuses a
       booking no longer shortlisted and answers the same key again without
       filing twice. The confirmation is written by it alone (2026-10-18). */
    if (!lockKey) lockKey = (window.ADspaceAPI && ADspaceAPI.accessToken ? ADspaceAPI.accessToken() : '') + Date.now().toString(36);
    btn.disabled = true;
    db.rpc('campaign_confirm_creators', {
      p_campaign: state.campaign.id, p_options: ids, p_person: person, p_source: source, p_idem: lockKey
    }).then(function (r) {
      btn.disabled = false;
      var missing = r.error && (r.error.code === 'PGRST202' || /campaign_confirm_creators/.test(r.error.message || ''));
      if (missing) { msg('lockMsg', 'This feature is not available yet. Please contact an admin.', 'err'); return; }
      var d = r.data || {};
      if (r.error || d.error) {
        msg('lockMsg', r.error ? r.error.message : (LOCK_SAID[d.error] ? LOCK_SAID[d.error](d) : 'Not confirmed. The database refused the request.'), 'err');
        if (d.error === 'stale') loadOptions();
        return;
      }
      lockKey = null;
      state.campaign.state = 'production';
      shutLock();
      openCampaign(state.campaign);
    }).catch(function (e) { btn.disabled = false; msg('lockMsg', (e && e.message) || String(e), 'err'); });
  });
  var lockKey = null;
  var LOCK_SAID = {
    stale: function (d) { return (d.count === 1 ? '1 creator is' : d.count + ' creators are') + ' no longer shortlisted. The latest list is now shown.'; },
    empty: function () { return 'No creators selected.'; },
    'over-slots': function (d) { return 'Not confirmed. ' + d.booked + ' of ' + d.slots + ' creators are already booked; confirm ' + Math.max(0, d.slots - d.booked) + ' at most.'; },
    denied: function () { return 'Not confirmed. You do not have permission to confirm creators. Please ask an admin.'; },
    'client-scope': function () { return 'Not confirmed. You do not have access to this client. Please ask an admin.'; },
    'not-found': function () { return 'This campaign no longer exists.'; }
  };

  // ---- Bulk logistics -----------------------------------------------------
  $('bulkToggle').addEventListener('click', function () { bulkOpen(this); });
  $('bulkCancel').addEventListener('click', function () { $('bulkBox').hidden = true; });

  function bulkValues() {
    var day = $('bulkDate').value || null;
    return {
      visit_date: day,
      visit_time: ($('bulkTime').value || '').trim() || null,
      submission_due: day ? addDays(day, 7) : null
    };
  }

  function applyBulk(overwrite) {
    var vals = bulkValues();
    var keys = Object.keys(vals).filter(function (k) { return vals[k] !== null; });
    if (!keys.length) { msg('bulkMsg', 'Enter a date or a note.', 'err'); return; }

    var targets = state.options.filter(isLive);
    if (!targets.length) { msg('bulkMsg', 'Nothing in production.', 'err'); return; }

    var left = targets.length, touched = 0, refused = 0;
    targets.forEach(function (o) {
      var patch = {};
      keys.forEach(function (k) {
        // "Apply to blanks" is the safe one: a row somebody set by hand keeps
        // what they set. Apply all is the deliberate, separate button.
        if (overwrite || o[k] == null || o[k] === '') patch[k] = vals[k];
      });
      if (!Object.keys(patch).length) { if (!--left) done(); return; }
      touched++;
      db.from('campaign_options').update(patch).eq('id', o.id).select('id').then(function (r) {
        if (r.error || !(r.data || []).length) { touched--; refused++; }
        if (!--left) done();
      }).catch(function () { touched--; refused++; if (!--left) done(); });
    });

    function done() {
      /* A row the database refused is counted, never applied (audit, 2026-10-03). */
      if (refused) {
        msg('bulkMsg', refused + (refused === 1 ? ' booking' : ' bookings') + ' not saved. The database refused the request.', 'err');
        if (touched) log('campaign.bulk', { name: state.campaign.title, campaign: state.campaign.id }, touched + ' rows');
        loadOptions();
        return;
      }
      msg('bulkMsg', touched
        ? 'Applied to ' + touched + (touched === 1 ? ' creator.' : ' creators.')
        : 'All bookings already have these values. Use Apply all to replace them.',
        touched ? 'ok' : 'warn');
      log('campaign.bulk', { name: state.campaign.title, campaign: state.campaign.id }, touched + ' rows');
      loadOptions();
    }
  }

  $('bulkApply').addEventListener('click', function () { applyBulk(false); });
  $('bulkApplyAll').addEventListener('click', function () {
    window.ADspaceConfirm.ask({
      title: 'Apply to all creators?',
      body: 'Dates set by hand on a booking will be replaced. Apply keeps them.',
      go: 'Apply all',
      tone: 'warn'
    }, function () { applyBulk(true); });
  });

  // ---- Entry --------------------------------------------------------------
  window.ADspaceCampaigns = {
    // What the address bar should carry for this section.
    urlState: function () {
      return {
        campaign: state.campaign ? state.campaign.id : '',
        tab: (!state.campaign && (state.tab === 'roster' || state.tab === 'payments')) ? state.tab : '',
        /* A creator's page (2026-11-10), its pane after it. */
        creator: (!state.campaign && state.tab === 'roster' && crRec.id) ? crRec.id : '',
        /* Overview is the default, so a link to a campaign is the campaign
           and not the campaign on its first pane. */
        pane: (state.campaign && campPane !== 'overview') ? campPane
          : (!state.campaign && state.tab === 'roster' && crRec.id && crRec.pane !== 'overview') ? crRec.pane : ''
      };
    },
    /* On entry, read the address rather than starting from the list. An open
       campaign is fetched by id so a refresh lands inside it, not in front of it. */
    enter: function () {
      var params = new URLSearchParams(location.search);
      var id = params.get('campaign');
      /* An address that names the Creators List and no campaign (a search
         result) opens the list, even with a campaign open before. */
      if (!id && (params.get('tab') === 'roster' || params.get('tab') === 'payments') && state.campaign) { state.campaign = null; $('campWork').hidden = true; }
      if (id && !(state.campaign && state.campaign.id === id)) {
        db.from('campaigns').select(CAMP_READ).eq('id', id).single().then(function (r) {
          if (r.error || !r.data) { state.campaign = null; showTab('campaigns'); return; }
          state.tab = 'campaigns';
          Array.prototype.forEach.call(document.querySelectorAll('#campSectionTabs .tab'), function (b) {
            b.classList.toggle('is-on', b.getAttribute('data-tab') === 'campaigns');
          });
          $('rosterView').hidden = true;
          $('payView').hidden = true;
          openCampaign(r.data, true);
        });
        return;
      }
      if (state.campaign) { showTab('campaigns'); return; }
      /* A creator's page (`creator=`, its pane); the finance email's link
         to payment details to review (`pay=`) opens its Payment pane. */
      var roster = params.get('tab') === 'roster';
      crRec.id = roster ? (params.get('creator') || params.get('pay') || null) : null;
      crRec.pane = params.get('pay') && !params.get('creator') ? 'payment' : (params.get('pane') || 'overview');
      /* Payments (2026-11-13): a notice or an email names a row (`row=`). */
      if (params.get('tab') === 'payments') { cpq.row = params.get('row') || null; showTab('payments'); }
      else { showTab(roster ? 'roster' : 'campaigns'); loadQueue(true); }
      var forClient = params.get('new');
      if (forClient) {
        loadClients(function () {
          openCampForm(null);
          $('campClient').value = forClient;
          campMonths(null);
          $('campTitle').focus();
        });
      }
    }
  };
  if (bridge.campaignsReady) bridge.campaignsReady();
})();

/* ADspaceSettings — the console's Settings page (`?s=settings`, 2026-10-10).
   The user, 2026-10-09: the account menu grew long with the portal's
   switches, and AI usage hid under Reports while it covers every section.
   One page at the rail's foot, above the Activity record, holds what changes
   the portal for everybody: upgrade mode, announcements and notices; the
   business figures; Meta checks; AI usage and limits; task numbering; and,
   since 2026-10-29, the wording of documents and tasks in one Templates
   group, and every message's (emails, WhatsApp, the meeting message) in
   Messages (the user, 2026-11-25: "Sorry inside Messages"). Each row is drawn only for a colleague holding its granted
   part, and each opens the one sheet that already edits it (one copy of
   every mechanism). The account menu keeps what is the person's own.
   Since 2026-10-11: eight groups, each a card under its heading on one
   page; at a desk a list of them beside it scrolls to one. */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  var bridge = window.ADspaceAdmin;
  if (!bridge) return;
  var db = window.ADspaceAPI.client;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  var PEN = window.ADspaceIcons.glyph('pen');
  /* A table's add row: its Add carries the plus, as Reports' does (gate 2026-11-05). */
  var PLUS = window.ADspaceIcons.glyph('plus');
  var CHEV = window.ADspaceIcons.glyph('chevron');
  var LOCK = window.ADspaceIcons.glyph('lock');
  var BACK = window.ADspaceIcons.glyph('back');
  /* Who the route is offered to is js/admin.js's one list
     (`ADspaceAdmin.settingsAllowed`), asked before this script is fetched. */
  function may(k) { return Boolean(bridge.may && bridge.may(k, 'work')); }
  function full(k) { return Boolean(bridge.may && bridge.may(k, 'manage')); }
  /* Performance (2026-10-29): management at View reads the figures, behind
     the master code; only its admins change them (the sheet says so). */
  function perfMay() { return Boolean(bridge.may && bridge.may('team.performance', 'view')) && Boolean(window.ADspacePerf && window.ADspacePerf.openSettings); }
  function allowed() { return Boolean(bridge.settingsAllowed && bridge.settingsAllowed()); }
  function say(text, tone) {
    var m = $('settingsMsg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'msg' + (tone ? ' ' + tone : '');
  }
  function num(k) { var M = window.ADspaceMoney; return M && M.setting ? M.setting(k) : null; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  /* A reminder default as Settings stores it (2 nopush, 1 on, 0 off), in the words the account menu says. */
  function remindWord(v) {
    var key = Number(v) === 1 ? 'on' : Number(v) === 0 ? 'off' : 'nopush';
    return (window.ADspaceWords.line.mailRemind.filter(function (c) { return c[0] === key; })[0] || [])[1] || '';
  }
  /* A whole number of years reads in years: 36 months is 3 years. */
  function span(months) { var m = Number(months); return m >= 12 && m % 12 === 0 ? plural(m / 12, 'year', 'years') : plural(m, 'month', 'months'); }
  /* A line of parts wraps between its parts, never inside one. */
  function parts(list) { return list.map(function (x) { return String(x).replace(/ /g, '\u00a0'); }).join(' · '); }
  /* A moment in Malaysia's day and time, from its clock (js/clock.js). */
  function when(iso) {
    if (!iso) return '';
    var C = window.ADspaceClock;
    return C.date(iso) + ', ' + C.clock(iso, { space: true });
  }

  /* The figures each Edit row's sheet asks: js/admin.js's one list, which
     My Work's ⋯, the Services bar and AI usage open alike (2026-10-22). */
  var SPECS = bridge.SETTING_SHEETS || {};
  /* The earliest change set from a later day, in the row's words: "From
     14 Nov 2026: SST 6%". Meta checks is its one switch with a figure. */
  function nextLine(id) {
    var M = window.ADspaceMoney;
    if (!M || !M.next) return '';
    var keys = id === 'meta' ? [['meta_checks', '', '', '', 'Meta checks', function (v) { return v ? 'on' : 'off'; }]] : (SPECS[id] || {}).keys;
    if (!keys) return '';
    var first = '', bits = [];
    keys.forEach(function (k) { var x = M.next(k[0]); if (x && (!first || x.from < first)) first = x.from; });
    if (!first) return '';
    keys.forEach(function (k) { var x = M.next(k[0]); if (x && x.from === first) bits.push(k[4] + ' ' + k[5](x.value)); });
    return 'From ' + (window.ADspaceClock ? window.ADspaceClock.date(first) : first) + ': ' + parts(bits);
  }

  /* What an Open row holds, read once a visit and filled in place
     (2026-10-14, ux-audit SET-7): each from its section's own read, its
     line's room kept while the read is out, Could not load. on a refusal. */
  var lines = {};
  function line(id) { var x = lines[id]; return x == null ? '\u00a0' : x; }
  /* Two parts' lines as one value, a part with nothing to say left out. */
  function both(a, b) { return Promise.all([a, b]).then(function (x) { return parts(x.filter(Boolean)); }); }
  function fillLine(id, text) {
    lines[id] = text;
    var row = document.querySelector('.stg-row[data-row="' + id + '"]');
    if (!row) return;
    var m = row.querySelector('.stg-meta');
    if (!text) { if (m) m.remove(); return; }
    if (!m) {
      var name = row.querySelector('.stg-name');
      if (!name) return;
      m = document.createElement('p'); m.className = 'stg-meta';
      name.parentNode.insertBefore(m, name.nextSibling);
    }
    m.textContent = text;
    /* Delete requests waiting read in red (2026-11-17). */
    m.classList.toggle('is-err', id === 'delreq' && /^\d+ waiting$/.test(text));
  }
  var READ = {
    /* Delete requests (2026-11-17): how many wait for an admin. */
    delreq: function () { return window.ADspaceDelReq ? window.ADspaceDelReq.waiting() : Promise.resolve(''); },
    /* Usage and limits (2026-11-18): the database against its plan and
       this month's AI cost, from one read. */
    usage: function () {
      return db.rpc('usage_report').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error || !d.db) throw r.error || new Error(d.error || 'usage');
        return mb(d.db.bytes) + ' of ' + d.db.limit_mb + ' MB';
      });
    },
    /* The latest build required (2026-11-17): the build in force, else
       Not set. */
    build: function () {
      return db.rpc('build_state').then(function (r) {
        if (r.error || !r.data || r.data.error) throw r.error || new Error('build');
        return buildLine(r.data.min);
      });
    },
    /* Page availability (2026-10-29): which pages show their notice page
       now, and which are set for later (2026-10-31: "2 covered" read as
       nothing to the user). */
    pages: function () {
      return readPg().then(function (rows) {
        var set = rows.filter(function (p) { return p.set; });
        if (!set.length) return 'All pages available';
        return parts(pgCounts(rows).concat(set.length <= 3 ? [set.map(function (p) { return p.name; }).join(', ')] : []));
      });
    },
    /* The Welcome Kit (2026-11-17, release H2 step E1): how many sections. */
    /* The scorecards (2026-11-17): the Standard's criteria, then how many
       positions hold their own. */
    scorecards: function () {
      return db.rpc('hiring_scorecards_list').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw r.error || new Error('scorecards');
        var rows = d.rows || [], std = rows.filter(function (x) { return x.standard; })[0], own = rows.length - (std ? 1 : 0);
        return parts([std ? 'Standard: ' + plural((std.criteria || []).length, 'criterion', 'criteria') : '',
          own ? plural(own, 'position', 'positions') + ' with ' + (own === 1 ? 'its' : 'their') + ' own' : ''].filter(Boolean));
      });
    },
    welcomekit: function () {
      return db.rpc('welcome_kit_get').then(function (r) {
        if (r.error || !r.data || r.data.error) throw r.error || new Error('kit');
        return plural((r.data.sections || []).length, 'section', 'sections');
      });
    },
    /* What the AutoCount HRMS row holds (2026-11-16). */
    autocount: function () { return window.ADspacePersonnel ? window.ADspacePersonnel.settingsLine() : Promise.resolve(''); },
    /* What the Departments row holds, from the list (2026-10-23). */
    depts: function () {
      return db.rpc('departments_list').then(function (r) {
        if (r.error || (r.data && r.data.error)) throw r.error || new Error(r.data.error);
        var on = (r.data || []).filter(function (d) { return d.active; });
        var inp = on.filter(function (d) { return d.in_prize; }).length;
        return parts([on.length <= 3 ? on.map(function (d) { return d.name; }).join(', ') : plural(on.length, 'department', 'departments'),
          inp + ' in the performance prize']);
      });
    },
    /* What the Industries row holds (2026-11-04). */
    /* Creator and campaign IDs (2026-11-08): the next of each. */
    ids: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('ids');
        return parts(r.data.filter(function (f) { return f.kind === 'creator' || f.kind === 'campaign'; }).map(function (f) {
          return (f.kind === 'creator' ? 'Next creator ' : 'Next campaign ') + idNext(f);
        }));
      });
    },
    /* Outstation trip numbers (2026-11-24): the next one this month, from
       the month's count (`next`, 2026-11-26). */
    tripno: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('tripno');
        var f = r.data.filter(function (x) { return x.kind === 'trip'; })[0];
        return f ? 'Next ' + tripWord(f, f.next) : '';
      });
    },
    /* Reference prefixes: each head as Settings holds it. */
    prefixes: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('prefixes');
        var h = seeHeads(r.data);
        return h.portal ? parts(['Portal ' + h.portal, 'HR ' + h.hr, 'Quotation ' + h.quote, 'Client ' + h.client, 'Supplier ' + h.supplier,
          'Letters and agreements ' + [h.client_letter, h.supplier_letter, h.service_agreement].filter(Boolean).join(', '),
          'HR documents ' + [h.hr_offer, h.hr_contract, h.perf_review].filter(Boolean).join(', ')]) : '';
      });
    },
    /* Request and quotation numbers: the next request's shape, as the
       database gives it; a quotation keeps one number for life, so no
       revision suffix (QR, 2026-12-08). */
    quoteno: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('quoteno');
        seeHeads(r.data);
        var by = {};
        r.data.forEach(function (f) { by[f.kind] = f; });
        return by.request ? parts(['Next request ' + reqWord(by.request)]) : '';
      });
    },
    /* What each Sources row holds (2026-12-07): how many are offered, and
       how many are set inactive. */
    hirsources: function () { return srcLine('hiring'); },
    /* A merged row's line joins each part's (the Settings review R1). */
    positions: function () { return both(srcLine('positions'), srcLine('levels')); },
    /* What the Platforms row holds (2026-12-08). */
    platforms: function () {
      return db.rpc('platforms_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('platforms');
        var on = r.data.filter(function (x) { return x.active; }).length, off = r.data.length - on;
        return parts([plural(on, 'platform', 'platforms')].concat(off ? [off + ' inactive'] : []));
      });
    },
    industries: function () {
      return db.rpc('industries_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('industries');
        return plural(r.data.length, 'industry', 'industries');
      }).then(function (t) { return both(Promise.resolve(t), srcLine('clients')); });
    },
    bukku: function () {
      var B = window.ADspaceBukku;
      return B && both(B.configLine(), full('team.settings') ? B.leftOutLine() : Promise.resolve(''));
    },
    /* Overdue reminder (2026-10-28): who last changed the words. */
    /* Voice screening (2026-11-29): the month's minutes against the cap. */
    voice: function () {
      return db.rpc('voice_usage').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw r.error || new Error(d.error);
        return parts([Math.ceil((d.used_s || 0) / 60) + ' of ' + d.cap_min + ' minutes this month'].concat(d.plan_min != null ? ['Plan limit ' + d.plan_min + ' minutes'] : []).concat(d.written_min != null ? ['Written answers limit ' + d.written_min + ' minutes'] : [])
          .concat(num('voice_complete_days') != null ? ['Complete within ' + plural(num('voice_complete_days'), 'day', 'days')] : []).concat(d.on ? [] : ['Off']).concat(d.agent ? [] : ['Agent ID not set']));
      });
    },
    voicesets: function () { return window.ADspaceHiring && window.ADspaceHiring.voiceSetsLine ? window.ADspaceHiring.voiceSetsLine() : Promise.resolve(''); },
    /* Demo access (2026-10-27): on or off, and whether a PIN is held. */
    demo: function () {
      return db.rpc('demo_state').then(function (r) {
        if (r.error || (r.data && r.data.error)) throw r.error || new Error(r.data.error);
        var d = r.data || {};
        return d.on ? 'On · PIN set' : d.pin_set ? 'Off · PIN set' : 'Off';
      });
    },
    taxcodes: function () {
      var M = window.ADspaceMoney;
      return biz() && M && M.taxCodes && M.taxCodes(true).then(function (list) {
        var on = list.filter(function (t) { return t.active; });
        return on.length ? parts(on.map(function (t) { return t.code + ' ' + (Math.round(Number(t.rate) * 100) / 100) + '%'; })) : 'None set';
      });
    },
    announce: function () {
      return window.ADspaceAnnounce && window.ADspaceAnnounce.live && window.ADspaceAnnounce.live().then(function (n) {
        return n.team || n.clients ? parts(['Team ' + n.team + ' live', 'Clients ' + n.clients + ' live']) : 'None live';
      });
    },
    notice: function () {
      return window.ADspaceNotice && window.ADspaceNotice.last && window.ADspaceNotice.last().then(function (n) {
        return n ? 'Last sent ' + when(n.created_at).split(', ')[0] : 'None sent';
      });
    },
    numbering: function () {
      return db.rpc('ops_next_task_no').then(function (r) {
        if (r.error || (r.data && r.data.error)) throw r.error || new Error(r.data.error);
        return r.data && r.data.serial ? 'Next ' + r.data.serial : '';
      });
    },
    aiuse: function () {
      return window.ADspaceReports && window.ADspaceReports.aiToday && window.ADspaceReports.aiToday().then(function (t) {
        return 'Used today ' + t.used + ' of ' + t.cap;
      });
    },
    whatsapp: function () {
      return window.ADspaceWhatsApp && window.ADspaceWhatsApp.templates && window.ADspaceWhatsApp.templates().then(function (t) {
        return t.on + ' of ' + t.all + ' on';
      });
    },
    /* Creator payments: its days, then the payments sheet (2026-11-09):
       on or off, and rows added. */
    creatorpay: function () {
      return db.rpc('creator_sheet_get').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw new Error('unread');
        var figs = num('creator_pay_days_myr') == null ? [] : [AGENCY.currency + ' ' + plural(num('creator_pay_days_myr'), 'working day', 'working days'),
          'Other currencies ' + plural(num('creator_pay_days_other'), 'working day', 'working days')];
        if (!d.on) return parts(figs.concat(['Payments sheet off']));
        return parts(figs.concat(['Payments sheet on', plural(Number(d.added || 0), 'payment added', 'payments added')],
          Number(d.failed || 0) ? [plural(Number(d.failed), 'payment not added', 'payments not added')] : []));
      });
    },
    /* The meeting message (2026-10-29): who last changed its words. */
    meetmsg: function () { return window.ADspaceOps && window.ADspaceOps.meetMessageLine && window.ADspaceOps.meetMessageLine(); },
    /* Task templates (2026-10-29): the families, and how many fill a task. */
    tasktpl: function () {
      return db.from('ops_task_templates').select('id, active').then(function (r) {
        if (r.error) throw r.error;
        var all = r.data || [], on = all.filter(function (t) { return t.active !== false; }).length;
        return on + ' of ' + all.length + ' on';
      });
    },
    /* Rate card wording (2026-10-29): its blocks, published with the card. */
    wording: function () {
      return db.from('rate_card_text').select('key').then(function (r) {
        if (r.error) throw r.error;
        return parts([plural((r.data || []).length, 'block', 'blocks'), 'published with the Rate Card']);
      });
    },
    /* The wording kept in Settings (release 15). */
    healthwd: function () {
      return db.rpc('health_wording_read').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw r.error || new Error(d.error);
        return parts(['Version ' + d.version, d.agreed ? plural(d.agreed, 'colleague has agreed', 'colleagues have agreed') : 'No colleague has agreed']);
      });
    },
    fbq: function () {
      return db.rpc('feedback_questions_read').then(function (r) {
        var d = r.data || {}, rows = d.rows || [];
        if (r.error || d.error) throw r.error || new Error(d.error);
        var n = function (k) { return rows.filter(function (q) { return q.kind === k && !q.band; }).length; };
        return parts(['Service rating ' + n('quick'), 'Performance review ' + n('review')]);
      });
    },
    cklist: function () {
      return db.rpc('checklist_wording_read').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw r.error || new Error(d.error);
        var rows = d.rows || [];
        return parts([plural(rows.length, 'checklist', 'checklists'),
          /* A revision code never breaks at its hyphen (U+2011). */
          'Revisions ' + rows.map(function (x) { return String((x.template || {}).version || '').replace(/-/g, '\u2011'); }).join(' and ')]);
      });
    },
    /* Document templates (2026-12-02): how many stand. */
    doctpl: function () {
      return db.rpc('doc_templates_list').then(function (r) {
        if (r.error || !r.data || r.data.error) throw r.error || new Error('doctpl');
        var n = (r.data.rows || []).length, b = (r.data.builtins || []).length;
        return parts([n ? plural(n, 'template', 'templates') : 'No templates', plural(b, 'standard document', 'standard documents')]);
      });
    },
    /* Payment numbers (PAYMENTS AT /POS, 2026-12-04): the next reference. */
    payno: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('payno');
        seeHeads(r.data);
        var f = r.data.filter(function (x) { return x.kind === 'payment'; })[0];
        return f ? 'Next ' + payWord(f) : '';
      });
    },
    /* Asset numbers (COMPANY ASSETS, 2026-12-05): the next reference. */
    astno: function () { return astLine('asset'); },
    dmgno: function () { return astLine('damage'); },
    /* Settings › Assets: the types and the terms (js/assets.js). */
    asttypes: function () { return window.ADspaceAssets ? window.ADspaceAssets.settingsLine('asttypes') : Promise.resolve(''); },
    astterms: function () { return window.ADspaceAssets ? window.ADspaceAssets.settingsLine('astterms') : Promise.resolve(''); },
    /* The Bukku account a payment taken at /pos/ is recorded into. */
    /* The ways to pay /pos/ offers beside it (POS PAYMENT METHODS,
       2026-12-06; one row, the Settings review R1). */
    posacct: function () {
      return both(db.rpc('pos_account').then(function (r) {
        if (r.error) throw r.error;
        return (r.data && r.data.name) || 'Not set';
      }), db.rpc('pos_methods').then(function (r) {
        if (r.error) throw r.error;
        var on = (r.data && r.data.methods) || [];
        return POSMETH.filter(function (m) { return on.indexOf(m[0]) >= 0; }).map(function (m) { return m[1]; }).join(', ') || 'No payment method';
      }));
    },
    /* Document numbers (2026-12-02): each series' next reference. */
    docno: function () {
      return db.rpc('id_formats_list').then(function (r) {
        if (r.error || !Array.isArray(r.data)) throw r.error || new Error('docno');
        seeHeads(r.data);
        return parts(r.data.filter(function (f) { return window.ADspaceWords.line.docSeries[f.kind]; }).map(function (f) { return docWord(f); }));
      });
    },
    types: function () {
      return Promise.all([db.from('doc_types').select('id, active'),
        db.rpc('doc_types_on_template').then(function (x) { return x && !x.error && Array.isArray(x.data) ? x.data : []; }).catch(function () { return []; })
      ]).then(function (g) {
        var r = g[0];
        if (r.error) throw r.error;
        /* A type a template issues is counted with the templates (2026-12-06). */
        var all = (r.data || []).filter(function (t) { return g[1].indexOf(t.id) < 0; });
        return all.filter(function (t) { return t.active !== false; }).length + ' of ' + all.length + ' on';
      });
    }
  };
  /* The email families (js/mailtpl.js): how many templates each holds. */
  /* The email families this reader may open, a family's module on. */
  function mailRecs() {
    var MT = window.ADspaceMailTpl;
    return MT ? MT.RECS.filter(function (rec) { return MT.may(rec) && rowOn({ id: 'mail-' + rec }); }) : [];
  }
  function readLine(id) {
    if (!document.querySelector('.stg-row[data-row="' + id + '"]')) return;
    var asked = READ[id] && READ[id]();
    if (!asked || !asked.then) { fillLine(id, ''); return; }
    asked.then(function (t) { fillLine(id, t || ''); }).catch(function () { fillLine(id, 'Could not load. Refresh the page.'); });
  }

  /* The rows, group by group (regrouped 2026-10-11, the queue's task 46:
     "Vertical list at a desk, drill-down on a phone (iPhone/Mac Settings
     style)"). A group is named for what its rows change; `kind` is the
     control at the row's right edge: a switch (saved at the press), Edit (a
     sheet of figures) or Open (a list in a sheet). `meta` says the value as
     it stands, where there is one. A group with no row drawn is left out. */
  /* The groups, each a few short sections of at most five rows (the
     overnight review, 2026-11-10: Apple's System Settings, inset cards under
     short headings). A row carries its own control and what a press opens
     (`open`); a row whose figures one sheet edits is a SETTING_SHEETS key
     and needs neither. `meta` says the value as it stands. */
  /* Every row this colleague may meet, in the groups they were written in;
     `groups()` lays them out as Settings shows them (LAYOUT). */
  function pool() {
    var biz = may('team.settings');
    var out = [];
    function add(key, name, glyph, secs) {
      secs = secs.map(function (x) { return { name: x[0], rows: x[1].filter(Boolean) }; }).filter(function (x) { return x.rows.length; });
      if (!secs.length) return;
      /* Each row knows its part, so search finds it by its part's name too. */
      secs.forEach(function (x) { x.rows.forEach(function (r) { r.part = x.name; }); });
      out.push({ key: key, name: name, glyph: glyph, secs: secs,
        rows: secs.reduce(function (all, x) { return all.concat(x.rows); }, []) });
    }
    function opens(fn) { return function (btn) { if (fn) fn(btn); }; }
    var W = window;
    add('portal', 'Portal', 'settings', [
      ['Portal switches', [
        /* Portal switches (2026-11-17, the access restructure): AI, email
           and WhatsApp for every colleague at once, above each group's own
           switches (`portal_switch_set`, Business settings). */
        biz && { id: 'portalai', name: 'AI', kind: 'switch', on: autoOn('ai_on'),
          meta: autoOn('ai_on') ? 'On · Write with AI and the Assistant' : 'Off',
          open: function (sw) { flipPortal(sw, 'portalai', 'ai_on', 'AI'); } },
        biz && { id: 'portalemail', name: 'Email', kind: 'switch', on: autoOn('email_on'),
          meta: autoOn('email_on') ? 'On · Every email sent from the portal' : 'Off',
          open: function (sw) { flipPortal(sw, 'portalemail', 'email_on', 'Email'); } },
        biz && { id: 'portalwa', name: 'WhatsApp', kind: 'switch', on: autoOn('whatsapp_on'),
          meta: autoOn('whatsapp_on') ? 'On · Every WhatsApp message sent from the portal' : 'Off',
          open: function (sw) { flipPortal(sw, 'portalwa', 'whatsapp_on', 'WhatsApp'); } },
        /* Morning watch (2026-12-01): the Dashboard's Needs you today. */
        biz && { id: 'watch', name: 'Morning watch', kind: 'edit',
          meta: num('watch_on') == null ? '' : num('watch_on') !== 1 ? 'Off'
            : parts(['On', 'Working days at ' + (bridge.clockWord ? bridge.clockWord(num('watch_at')) : num('watch_at')),
              'No contact after ' + plural(num('watch_quiet_days'), 'day', 'days'), 'Content set waiting after ' + plural(num('watch_wait_days'), 'day', 'days')]) },
        /* User groups became Roles and access, Settings › People (#1843). */
        false]],
      ['Pages and notices', [
        /* Page availability (2026-10-29): Upgrade mode a page at a time. */
        may('team.upgrade') && { id: 'pages', name: 'Page availability', kind: 'open', meta: line('pages'), open: openPages },
        /* Require latest build (2026-11-17): every open console below the
           live build refreshes once nothing is open in it (js/admin.js). */
        /* Edit with the pen, as every row that opens a question (the
           Settings review, 2026-11-26); Off while no version is required. */
        may('team.upgrade') && { id: 'build', name: 'Require latest version', kind: 'edit', meta: line('build'),
          open: function (btn) { requireBuild(btn); } },
        may('team.announce') && { id: 'announce', name: 'Announcements', kind: 'open', meta: line('announce'),
          open: opens(W.ADspaceAnnounce && W.ADspaceAnnounce.manage) },
        may('team.notice') && { id: 'notice', name: 'Notices', kind: 'open', meta: line('notice'),
          open: opens(W.ADspaceNotice && W.ADspaceNotice.manage) },
        /* Demo access (2026-10-27): the PIN typed in the sign-in's email box
           that opens the console on sample data (js/demo.js). */
        biz && { id: 'demo', name: 'Demo access', kind: 'edit', meta: line('demo'), open: function () { openDemo(); } }]],
      /* Storage and plan (2026-11-18, the user: "the usage, the limits,
         the charges"; renamed 2026-11-26, the Settings review): the
         database and files against the plan, and what was sent; the AI's
         cost is AI usage and limits'. */
      /* NUMBERING (2026-11-26, the Settings review): every number the
         portal gives, one part, each sheet Prefix · Digits · Next number
         under one Next: preview (`id_formats`; the task number its own). */
      ['Numbering', [
        /* The heads every reference starts with (D1, QR 2026-12-07):
           ADP/, ADHR/ and a quotation's QT, the agency's own marks, so
           Agency › Identity holds the row (Numbering's card holds eight). */
        biz && { id: 'prefixes', name: 'Reference prefixes', kind: 'edit', meta: line('prefixes'), open: function () { openPrefixes(); } },
        may('ops.numbering') && { id: 'numbering', name: 'Task numbers', kind: 'edit', meta: line('numbering'),
          open: function () { if (W.ADspaceOps && W.ADspaceOps.openNumbering) W.ADspaceOps.openNumbering(rowSay('numbering')); } },
        biz && { id: 'tripno', name: 'Outstation trip numbers', kind: 'edit', meta: line('tripno'), open: function () { openTripNo(); } },
        /* Creator and campaign numbers and the Job reference (2026-11-08). */
        biz && { id: 'ids', name: 'Creator and campaign numbers', kind: 'edit', meta: line('ids'), open: function () { openIds(); } },
        /* A request's number, every public submission's (ONE REQUEST
           REFERENCE, 2026-11-26), and a revision's suffix (#1504). */
        biz && { id: 'quoteno', name: 'Request and quotation numbers', kind: 'edit', meta: line('quoteno'), open: function () { openQuoteNo(); } },
        /* A document template's series (DOCUMENT TEMPLATES, 2026-12-02). */
        biz && { id: 'docno', name: 'Document numbers', kind: 'edit', meta: line('docno'), open: function () { openDocNo(); } },
        /* A payment's reference (PAYMENTS AT /POS, 2026-12-04). */
        biz && { id: 'payno', name: 'Payment numbers', kind: 'edit', meta: line('payno'), open: function () { openPayNo(); } },
        /* An asset's reference (COMPANY ASSETS, 2026-12-05). */
        biz && { id: 'astno', name: 'Asset numbers', kind: 'edit', meta: line('astno'), open: function () { openAstNo('asset'); } },
        /* A damage report's reference (COMPANY ASSETS 2, 2026-12-06). */
        biz && { id: 'dmgno', name: 'Damage report numbers', kind: 'edit', meta: line('dmgno'), open: function () { openAstNo('damage'); } }]],
      ['Plan', [biz && { id: 'usage', name: 'Storage and plan', kind: 'open', meta: line('usage'), open: openUsage },
        /* Voice screening (VOICE SCREENING, 2026-11-29): the month's
           minutes against the cap, the switch, the wait, the months a
           transcript is kept and the agent. */
        /* Its minutes, switch and agent with its timings, one sheet (the
           Settings review R1). */
        biz && { id: 'voice', name: 'Voice screening', kind: 'edit', meta: line('voice'), open: function (btn) { openVoice(btn); } }]]]);
    /* Company (the Settings review, 2026-11-26): the office, its security
       and health, out of Portal, which keeps what changes the portal
       itself; no card holds more than five rows. Its mark is the building
       (Suppliers' glyph): Hiring holds Team's. */
    add('company', 'Company', 'suppliers', [
      ['Office', [
        biz && { id: 'holidays', name: 'Public holidays', kind: 'open', meta: holMeta(), open: openHol },
        /* Leave notice (2026-12-01): named under the public holidays PDF. */
        biz && { id: 'leavenotice', name: 'Leave notice', kind: 'edit',
          meta: num('leave_notice_days') == null ? '' : 'Apply ' + plural(num('leave_notice_days'), 'day', 'days') + ' ahead' },
        biz && { id: 'depts', name: 'Departments', kind: 'open', meta: line('depts'), open: openDepts },
        /* Working hours (2026-11-20): the team's week, weekend and lunch,
           read by the Welcome Kit; never the front door's Service hours. */
        biz && { id: 'hours', name: 'Working hours', kind: 'edit',
          meta: (bridge.workHours && bridge.workHours() || {}).row || '' },
        /* The AutoCount HRMS company defaults (2026-11-16): what every
           colleague's row of the import takes. */
        biz && W.ADspacePersonnel && { id: 'autocount', name: 'AutoCount HRMS', kind: 'open', meta: line('autocount'),
          open: function (btn) { W.ADspacePersonnel.openSettings(btn); } }]],
      ['Security', [
        /* Sign-in and devices (the Settings review R1, QR 2026-12-09): a
           colleague's sign-in unused this long is signed out each night
           (2026-11-20), and how long an overseas approval runs at most and
           how often a waiting request reminds (2026-10-24), one sheet. */
        biz && { id: 'idle', name: 'Sign-in and devices', kind: 'edit',
          meta: num('session_idle_days') == null ? '' : parts([num('session_idle_days') === 0 ? 'Signed in until signed out'
            : 'Signed out after ' + plural(num('session_idle_days'), 'day', 'days') + ' unused']
            .concat(num('abroad_days') == null ? [] : ['Overseas approval up to ' + plural(num('abroad_days'), 'day', 'days')])
            .concat(num('key_tries_max') == null ? [] : ['Locked after ' + plural(num('key_tries_max'), 'invalid link or code', 'invalid links or codes')])) },
        /* Hidden personal details (2026-11-25): a value shown on an
           employee record is hidden again after this long. */
        biz && { id: 'reveal', name: 'Hidden personal details', kind: 'edit',
          meta: num('reveal_seconds') == null ? '' : 'Hidden again after ' + plural(num('reveal_seconds'), 'second', 'seconds') },
        /* Activity history (ACTIVITY KEPT BY KIND, 2026-11-28): what the
           Activity lists show first, how long routine and important
           entries are kept, and the automatic runs' history. */
        /* Data kept (the Settings review R2, QR 2026-12-09): every
           retention period, one sheet. */
        biz && { id: 'actkeep', name: 'Data retention', kind: 'edit',
          meta: num('activity_window_days') == null ? '' : parts(['Activity ' + span(num('activity_routine_months')) + ' and ' + span(num('activity_keep_months'))]
            .concat(num('health_keep_months') == null ? [] : ['Health check-ins ' + span(num('health_keep_months')), 'Leavers\' health data ' + span(num('health_leaver_months'))])
            .concat(num('hiring_keep_months') == null ? [] : ['Candidates ' + span(num('hiring_keep_months'))])
            .concat(num('outstation_keep_months') == null ? [] : ['Trips ' + span(num('outstation_keep_months'))])) },
        /* Delete requests (2026-11-17): a Delete pressed at Edit waits
           here for an admin (js/delreq.js). */
        W.ADspaceAdmin && W.ADspaceAdmin.isAdmin && W.ADspaceAdmin.isAdmin() && W.ADspaceDelReq &&
          { id: 'delreq', name: 'Delete requests', kind: 'open', meta: line('delreq'), open: function () { W.ADspaceDelReq.open(); } }]],
      ['Health', [
        /* Health check-ins (2026-11-22): weekly near capacity, else monthly. */
        biz && { id: 'healthcheck', name: 'Health check-ins', kind: 'edit',
          meta: num('health_near_pct') == null ? '' : 'Weekly from ' + num('health_near_pct') + '% of capacity · Monthly below it' },
        /* The agreement a colleague signs before a check-in (release 15). */
        biz && { id: 'healthwd', name: 'Health agreement', kind: 'open', meta: line('healthwd'), open: function (btn) { openWd('health', btn); } }]]]);
    var rep = num('report_due_days'), rev = num('revision_due_days');
    /* Two parts and the task numbers (the Settings review, 2026-11-26):
       a card held eight rows. */
    add('work', 'My Work', 'ops', [['Deadlines', [
      /* Deadlines (the Settings review R1): the due dates and the priority
         deadlines, one sheet. */
      biz && { id: 'due', name: 'Deadlines', kind: 'edit',
        meta: rep == null ? '' : parts(['Report ' + plural(rep, 'day', 'days') + ' after the month', 'Revision ' + plural(rev, 'working day', 'working days')]
          .concat(num('priority_high_hours') == null ? [] : ['Urgent ' + plural(num('priority_urgent_hours'), 'hour', 'hours'),
            'High ' + plural(num('priority_high_hours'), 'hour', 'hours'), 'Medium ' + plural(num('priority_medium_hours'), 'hour', 'hours')])
          .concat(num('approval_reminder_days') == null ? [] : ['Approval reminder ' + plural(num('approval_reminder_days'), 'day', 'days')])
          .concat(num('task_past_days') == null ? [] : [(num('task_past_days') === 0 ? 'No past dates' : 'Past dates ' + plural(num('task_past_days'), 'day', 'days'))])
          .concat(num('stage_back_days') == null ? [] : [(num('stage_back_days') === 0 ? 'Stage moves today only' : 'Stage moves up to ' + plural(num('stage_back_days'), 'day', 'days') + ' back')])) },
      /* Reminders (the Settings review R2): the task reminders and the
         team's email of them (2026-12-05), one sheet. */
      biz && { id: 'nudge', name: 'Reminders', kind: 'edit',
        meta: num('task_remind_hours') == null ? '' : parts([num('task_remind_hours') === 0 ? 'Tasks off' : 'Tasks every ' + plural(num('task_remind_hours'), 'hour', 'hours') + ' on weekdays']
          .concat(num('team_mail_on') == null ? [] : num('team_mail_on') !== 1 ? ['Team email off']
            : ['Team email at ' + (bridge.clockWord ? bridge.clockWord(num('team_mail_at')) : num('team_mail_at')),
              'Urgent email after ' + plural(num('team_mail_urgent_hours'), 'hour', 'hours'), 'Default: ' + remindWord(num('team_mail_default'))])) },
      biz && { id: 'timely', name: 'Delivery targets', kind: 'edit',
        meta: num('timely_pct') == null ? '' : parts(['On time or early ' + num('timely_pct') + '%',
          'Average lateness at most ' + plural(num('timely_late_days'), 'day', 'days')]) }]],
      ['Outstation', [
      /* OUTSTATION RECORD (2026-11-23). */
      biz && { id: 'outstation', name: 'Outstation', kind: 'edit',
        meta: num('outstation_accuracy_m') == null ? '' : parts(['Location within ' + num('outstation_accuracy_m') + ' m',
          'Office radius ' + num('outstation_office_radius_m') + ' m',
          'Reminder for open trips every ' + plural(num('outstation_remind_hours'), 'hour', 'hours')]) }]]]);
    var meta = num('meta_checks') === 1;
    add('reports', 'Reports', 'reports', [['', [
      /* PLATFORMS (2026-12-08): the one list every section names a
         platform from. */
      biz && { id: 'platforms', name: 'Platforms', kind: 'open', meta: line('platforms'), open: openPlat },
      biz && { id: 'meta', name: 'Meta checks', kind: 'switch', on: meta,
        meta: meta ? 'On · Import from Meta, Report audit' : 'Off', open: flipMeta },
      /* Report posts linked to their My Work tasks (2026-11-06). */
      biz && { id: 'postlinks', name: 'Posts linked to tasks', kind: 'switch', on: num('report_post_links') === 1,
        meta: num('report_post_links') === 1 ? 'On · Accounts Reports' : 'Off',
        open: function (btn) { flipOwn(btn, 'postlinks', 'report_links_set', 'Posts linked to tasks'); } },
      biz && { id: 'bench', name: 'Ad benchmarks', kind: 'edit',
        meta: num('bench_msg_target') == null ? '' : parts(['Messaging ' + AGENCY.currency_sign + ' ' + num('bench_msg_target'), 'Lead form ' + AGENCY.currency_sign + ' ' + num('bench_form_target')]
          .concat(num('reach_allowance_pct') == null ? [] : ['Reach within ' + num('reach_allowance_pct') + '% of Meta'])) }]]]);
    var pin = num('ai_price_in'), pout = num('ai_price_out');
    add('accounting', 'Accounting', 'services', [['', [
      biz && { id: 'tax', name: 'Tax and terms', kind: 'edit',
        meta: num('sst_pct') == null ? '' : parts(['SST ' + num('sst_pct') + '%'].concat(num('quote_valid_days') == null ? [] : ['Quotation ' + plural(num('quote_valid_days'), 'day', 'days')])) },
      biz && { id: 'taxcodes', name: 'Tax codes', kind: 'open', meta: line('taxcodes'), open: openTax },
      /* Named by its word, as every row is (the Settings review, 2026-11-26). */
      /* The accounts never read from Bukku (2026-12-01, payroll stays in
         the HR payroll software) are a part of its sheet, at Settings
         Manage alone (the Settings review R1). */
      biz && W.ADspaceBukku && { id: 'bukku', name: 'Bukku', kind: 'edit', meta: line('bukku'),
        open: function (btn) { W.ADspaceBukku.openConfig(btn, rowSay('bukku'), { leftOut: full('team.settings') }); } },
      /* Payments at /pos/ (2026-12-04): where Bukku records a paid invoice
         and the ways to pay New payment offers, one sheet (the Settings
         review R1). */
      biz && { id: 'posacct', name: 'Payments', kind: 'edit', meta: line('posacct'), open: function () { openPos(); } },
      /* A creator's draft bill made when a booking is marked Completed (2026-11-27). */
      biz && { id: 'billdone', name: 'Bill creators on Completed', kind: 'switch', on: num('creator_bill_on_completed') === 1,
        meta: num('creator_bill_on_completed') === 1 ? 'On' : 'Off',
        open: function (btn) { flipOwn(btn, 'billdone', 'creator_bill_auto_set', 'Bill creators on Completed'); } }]]]);
    add('ai', 'AI', 'ai', [['', [
      may('reports.ai') && { id: 'aiuse', name: 'AI usage and limits', kind: 'open', meta: line('aiuse'),
        open: function (btn) { if (W.ADspaceReports && W.ADspaceReports.aiUsage) W.ADspaceReports.aiUsage(btn); } },
      biz && { id: 'prices', name: 'AI prices', kind: 'edit',
        meta: pin == null ? '' : parts(['US$ ' + pin + ' per million input tokens', 'US$ ' + pout + ' per million output tokens',
          'US$ ' + num('ai_price_image') + ' per picture']) }]]]);
    /* Messages (the overnight review, 2026-11-10): what the portal sends
       and how, by channel, as the Messages section is (Email, WhatsApp). */
    var rep2 = num('wa_repeat_hours'), qwa = num('quote_wa_day');
    /* The portal's own switches over the Messages ones (SEND SWITCHES). */
    var mailOn = autoOn('email_on'), waOn = autoOn('whatsapp_on'), L = window.ADspaceWords.line;
    var MT = W.ADspaceMailTpl;
    add('messages', 'Messages', 'whatsapp', [
      /* What governs the whole group heads it, above its parts (the user,
         2026-11-22: "if a button is applied throughout all parts then be
         at the top of the tab"); Portal's switches stay Portal's. */
      ['', [
        /* Automatic emails (2026-11-10, the user: "automatic only"): Off,
           nothing the portal emails by itself goes; a colleague's send does. */
        biz && { id: 'automail', name: 'Automatic emails', kind: 'switch', on: autoOn('auto_email_on'), off: !mailOn,
          meta: !mailOn ? L.portalOffRow : autoOn('auto_email_on') ? 'On · Creator and candidate emails' : 'Off · Not sent', open: function (sw) { flipAuto(sw, 'automail', 'email', 'Automatic emails'); } },
        biz && { id: 'autowa', name: 'Automatic WhatsApp', kind: 'switch', on: autoOn('auto_whatsapp_on'), off: !waOn,
          meta: !waOn ? L.portalOffRow : autoOn('auto_whatsapp_on') ? 'On · Booking confirmed and reminders' : 'Off', open: function (sw) { flipAuto(sw, 'autowa', 'whatsapp', 'Automatic WhatsApp'); } },
        /* Sent again (2026-10-14): the same message sent within the window
           asks again before it goes, WhatsApp and emails alike (SET2-1). */
        biz && { id: 'resend', name: 'Repeat messages', kind: 'edit',
          meta: rep2 == null ? '' : rep2 === 0 ? 'Off' : parts(['WhatsApp and emails', 'Within ' + plural(rep2, 'hour', 'hours')]) },
        /* Undo before sending (2026-11-28): an email a colleague's act
           queued waits this long for Undo. */
        biz && { id: 'sendundo', name: 'Undo before sending', kind: 'edit',
          meta: num('send_undo_seconds') == null ? '' : 'Emails sent after ' + plural(num('send_undo_seconds'), 'second', 'seconds') }]],
      ['Email', [
        /* Send by email (2026-10-31; widened 2026-11-21, SEND SWITCHES):
           every email a colleague sends by hand. Off, each send act stays
           drawn, disabled with its reason. */
        biz && { id: 'clientmailon', name: 'Send by email', kind: 'switch', on: autoOn('client_email_on'), off: !mailOn,
          meta: !mailOn ? L.portalOffRow : autoOn('client_email_on') ? 'On · Emails sent by colleagues' : 'Off', open: flipMail },
        /* Reply-to mailboxes (EVERY EMAIL IN MESSAGES, 2026-11-17): the
           company mailbox each section's emails reply to, never a
           colleague's own address. */
        biz && { id: 'mailboxes', name: 'Reply-to mailboxes', kind: 'edit', meta: 'General, HR, Accounts payable, Finance, e-Invoice, Legal and compliance',
          open: function () { openMailboxes(); } }]],
      /* Every email's wording, one place (the user, 2026-11-25: "Sorry
         inside Messages"): a row a family, drawn where its reader may open
         it (js/mailtpl.js), opening that family alone. No section's bar or
         ⋯ offers them. */
      /* One row (the Settings review R1): the sheet opens on the first
         family its reader may open, a view strip naming the others. */
      ['Email templates', [MT && mailRecs().length && { id: 'mail', name: 'Email templates', kind: 'open',
        meta: parts(mailRecs().map(function (rec) { return MT.FAMILY[rec]; })),
        open: function (btn) { MT.open(btn, rowSay('mail'), mailRecs()[0], mailRecs()); } }]],
      ['WhatsApp', [
        /* Send on WhatsApp (SEND SWITCHES, 2026-11-21): every WhatsApp a
           colleague sends by hand. */
        biz && { id: 'clientwaon', name: 'Send on WhatsApp', kind: 'switch', on: autoOn('client_wa_on'), off: !waOn,
          meta: !waOn ? L.portalOffRow : autoOn('client_wa_on') ? 'On · WhatsApp sent by colleagues' : 'Off',
          open: function (sw) { flipOwn(sw, 'clientwaon', 'manual_send_set', 'Send on WhatsApp', { p_channel: 'whatsapp' }); } },
        W.ADspaceWhatsApp && full('whatsapp') && { id: 'whatsapp', name: 'WhatsApp templates', kind: 'open', meta: line('whatsapp'),
          open: function (btn) { W.ADspaceWhatsApp.manage(btn); } },
        /* The content meeting's message to the client, copied from a month's
           card (2026-10-29). */
        biz && W.ADspaceOps && { id: 'meetmsg', name: 'Meeting message', kind: 'edit', meta: line('meetmsg'),
          open: function (btn) { if (W.ADspaceOps.openMeetMessage) W.ADspaceOps.openMeetMessage(btn, rowSay('meetmsg')); } },
        /* Website quotations (2026-10-29): how many a day are sent on
           WhatsApp, each a message the agency pays for. */
        biz && { id: 'quotewa', name: 'Quotation portal on WhatsApp', kind: 'edit',
          meta: qwa == null ? '' : qwa === 0 ? 'Not sent on WhatsApp' : 'Up to ' + plural(qwa, 'quotation', 'quotations') + ' per day on WhatsApp' }]]]);
    var lead = num('lead_followup_hours'), prop = num('proposal_followup_days');
    add('partners', 'Partners', 'clients', [
      /* Details forms opens a client's and a supplier's link alike: the
         group's own, above its parts (2026-11-22). */
      ['', [
        /* Its days open a supplier's link too (2026-10-22, SET2-2): one
           figure for both, kept with the client's link, where it began. */
        biz && { id: 'details', name: 'Details forms', kind: 'edit',
          meta: num('details_form_days') == null ? '' : 'Client and supplier links open for ' + plural(num('details_form_days'), 'day', 'days').replace(' ', ' ') }]],
      ['Clients', [
        /* Two short lists of a client's record, one row (the Settings
           review R1), a view strip in their sheet moving between them. */
        biz && { id: 'industries', name: 'Industries and lead sources', kind: 'open', meta: line('industries'), open: openInd },
        /* Client feedback (2026-11-24): the Dashboard counts active clients not asked within it. */
        biz && { id: 'feedback', name: 'Client feedback', kind: 'edit',
          meta: num('feedback_quiet_months') == null ? '' : parts(['Not asked within ' + plural(num('feedback_quiet_months'), 'month', 'months')]
            .concat(num('feedback_reuse_minutes') ? ['Same feedback request by email within ' + plural(num('feedback_reuse_minutes'), 'minute', 'minutes')] : [])) },
        biz && { id: 'followup', name: 'Follow-up limits', kind: 'edit',
          meta: lead == null ? '' : parts(['Lead ' + plural(lead, 'hour', 'hours'), 'Proposal ' + plural(prop, 'day', 'days'),
            num('vic_lead_followup_hours') == null ? '' : 'VIC ' + plural(num('vic_lead_followup_hours'), 'hour', 'hours') + ' and ' + plural(num('vic_proposal_followup_days'), 'day', 'days')].filter(Boolean)) },
        /* The month Analytics counts leads and clients from (2026-10-25). */
        biz && { id: 'analytics', name: 'Analytics', kind: 'edit',
          meta: num('analytics_from') == null ? '' : parts(['Counts from ' + bridge.monthOfSetting(num('analytics_from'))]
            .concat(num('analytics_churn_pct') == null ? [] : ['Churn alert ' + num('analytics_churn_pct') + '% per quarter'])) }]],
      ['Creators', [
        /* When a creator is paid after their post (2026-11-09). */
        /* Its days and the spreadsheet it is paid from, one sheet (the
           Settings review R1). */
        biz && { id: 'creatorpay', name: 'Creator payments', kind: 'edit', meta: line('creatorpay'), open: function (btn) { openCreatorPay(btn); } }]]]);
    /* Performance (the user, 2026-10-29: "approve all"): one row a view,
       each opening the one sheet on its part behind the master code. */
    /* One row (the Settings review R1): the sheet behind the master code,
       its own strip picking the part. */
    add('performance', 'Performance', 'mine', [['', [perfMay() && { id: 'perf-months', name: 'Performance rules', kind: 'open',
      meta: parts(W.ADspacePerf.VIEWS.map(function (v) { return v[1]; })),
      open: function (btn) { W.ADspacePerf.openSettings('months', btn); } }]]]);
    /* Hiring (2026-11-17, the user: its own group): the candidates'
       figures and the scorecards, then what a new colleague reads. */
    /* Roles and access: an admin's alone. */
    add('roles', 'Roles and access', 'team', [['Roles and access', (admin() && roleList ? roleList.map(function (r) {
      return { id: 'role-' + r.slug, name: r.name, kind: 'open', meta: r.meta,
        open: function (btn) { if (W.ADspaceTeam) W.ADspaceTeam.openRole(r.slug, btn); } };
    }) : []).concat([admin() && W.ADspaceTeam && { id: 'roleadd', name: 'Add role', kind: 'act', act: 'Add role', meta: '',
      open: function (btn) { W.ADspaceTeam.addRole(btn); } }])]]);
    add('hiring', 'Hiring', 'team', [
      ['Candidates', [
        biz && { id: 'hiring', name: 'Time limits', kind: 'edit',
          meta: num('hiring_invite_days') == null ? '' : parts(['Interview times within ' + plural(num('hiring_invite_days'), 'day', 'days'),
            'Interview reply time ' + plural(num('hiring_reply_days'), 'day', 'days'),
            'Decision time ' + plural(num('hiring_decision_days'), 'working day', 'working days'),
            'Candidate link open ' + plural(num('hiring_link_days'), 'day', 'days')].filter(Boolean)) },
        biz && { id: 'hirsources', name: 'Candidate sources', kind: 'open', meta: line('hirsources'), open: function (btn) { openSrc('hiring', btn); } },
        may('team.hiring') && { id: 'scorecards', name: 'Interview scorecards', kind: 'open', meta: line('scorecards'),
          open: function (btn) { if (W.ADspaceHiring && W.ADspaceHiring.openScorecards) W.ADspaceHiring.openScorecards(btn); } }]],
      /* The Welcome Kit (step E1): the words a new colleague reads at first
         sign-in, before the Handbook's files. */
      /* Positions and Levels (audit release 3, 2026-12-08): one list each,
         an admin's alone, every record naming one by its id. */
      ['Positions and levels', [
        admin() && { id: 'positions', name: 'Positions and levels', kind: 'open', meta: line('positions'), open: function (btn) { openSrc('positions', btn); } }]],
      ['New colleagues', [
        biz && W.ADspaceOnboard && { id: 'welcomekit', name: 'Welcome Kit', kind: 'open', meta: line('welcomekit'),
          open: function (btn) { W.ADspaceOnboard.openKit(btn); } }]]]);
    /* Assets (COMPANY ASSETS, 2026-12-05): the types and their useful
       life, and the asset terms a colleague acknowledges (a template,
       English and 中文, versioned). */
    add('assets', 'Assets', 'team', [
      ['', [biz && W.ADspaceAssets && { id: 'asttypes', name: 'Types', kind: 'open', meta: line('asttypes'),
        open: function (btn) { W.ADspaceAssets.openTypes(btn); } },
        biz && { id: 'astterms', name: 'Asset terms', kind: 'open', meta: line('astterms'),
          open: function (btn) { openStore('asset-terms', 'Asset terms', btn, 'astterms'); } }]],
      /* Shared equipment (release 1b): when a loan is overdue, and the A4
         QR sheet an equipment area. */
      /* Loans and yearly check (the Settings review R2): the shared
         equipment's two timings, one sheet. */
      ['Shared equipment', [biz && { id: 'astloans', name: 'Loans and yearly check', kind: 'edit',
          meta: num('asset_loan_days') == null ? '' : parts([Number(num('asset_loan_days')) ? 'Overdue after ' + plural(num('asset_loan_days'), 'day', 'days') : 'No overdue notices']
            .concat(num('asset_check_month') == null ? [] : [Number(num('asset_check_month')) ? 'Yearly check: ' + window.ADspaceClock.LONG[Number(num('asset_check_month')) - 1] +
              ', ' + plural(Number(num('asset_check_days')), 'day', 'days') + ' to answer' : 'No yearly check'])) },
        may('team.assets') && W.ADspaceAssets && { id: 'astqr', name: 'Print QR sheet', kind: 'open', meta: '',
          open: function (btn) { W.ADspaceAssets.openQr(btn); } }]],
      /* Damage and loss, and the yearly check (release 2, 2026-12-06). */
      /* What the colleague pays by cause, the dispute window and the
         salary deduction's limits, one sheet (the Settings review R1). */
      ['Damage and loss', [biz && { id: 'astpay', name: 'Damage and loss', kind: 'edit',
          meta: num('asset_pay_wear') == null ? '' : parts(['Fair wear ' + num('asset_pay_wear') + '%', 'Accident ' + num('asset_pay_accident') + '%',
            'Negligence ' + num('asset_pay_negligence') + '%', 'Loss ' + num('asset_pay_loss') + '%']
            .concat(num('asset_dispute_days') == null ? [] : ['Dispute window ' + plural(Number(num('asset_dispute_days')), 'day', 'days')])
            .concat(num('asset_deduct_max') == null ? [] : ['Salary deduction up to ' + AGENCY.currency_sign + ' ' + Number(num('asset_deduct_max')).toFixed(2) + ' per month'])) },
        /* One switch, acting at the press (the Settings train, 2026-12-06,
           item 15: a sheet holding one switch was a press too many). */
        biz && num('asset_decide_two') != null && { id: 'astdecide', name: 'HR recommendation first', kind: 'switch', on: Number(num('asset_decide_two')) === 1,
          meta: Number(num('asset_decide_two')) ? 'HR recommends, then an admin decides' : 'An admin decides',
          open: function (sw) { flipFigure(sw, 'astdecide', 'asset_decide_two'); } }]]]);
    /* Templates: the wording that is no message (the overnight review,
       2026-11-10: the emails and WhatsApp went to Messages). */
    add('templates', 'Templates', 'register', [['Documents and tasks', [
      may('register.types') && { id: 'types', name: 'Document types', kind: 'open', meta: line('types'),
        open: function (btn) { if (W.ADspaceRegister && W.ADspaceRegister.openTypes) W.ADspaceRegister.openTypes(btn); } },
      /* Document templates (DOCUMENT TEMPLATES, 2026-12-02): the company's
         own documents on the three preset formats (js/doctpl.js). */
      /* An admin's (2026-12-02): who can use each template is set here. */
      W.ADspaceAdmin && W.ADspaceAdmin.may && W.ADspaceAdmin.may('team.settings', 'manage') &&
        { id: 'doctpl', name: 'Document templates', kind: 'open', meta: line('doctpl'), open: openDocTpl },
      W.ADspaceOps && may('ops.workflows') && { id: 'tasktpl', name: 'Task templates', kind: 'open', meta: line('tasktpl'),
        open: function (btn) { if (W.ADspaceOps.openTemplates) W.ADspaceOps.openTemplates(btn); } },
      W.ADspaceCRM && W.ADspaceCRM.openWording && full('services') && { id: 'wording', name: 'Rate Card wording', kind: 'open', meta: line('wording'),
        open: function (btn) { W.ADspaceCRM.openWording(btn); } }]],
      /* A client's forms (release 15): the feedback questions and the two
         checklists, their words alone. */
      ['Client forms', [
        biz && { id: 'fbq', name: 'Client feedback questions', kind: 'open', meta: line('fbq'), open: function (btn) { openWd('feedback', btn); } },
        biz && { id: 'cklist', name: 'Client checklists', kind: 'open', meta: line('cklist'), open: function (btn) { openWd('checklist', btn); } }]]]);
    /* The agency's own values (AGENCY PROFILE EDITOR, 2026-11-29): read
       at Business settings Work, each part one sheet saved at Manage; the
       web addresses and the deploy key's day the System account's
       (Settings › System, 2026-11-30), the web addresses behind Unlock. */
    var AP = agencyRows(biz);
    add('agencypool', 'Agency profile', '', [['', AP]]);
    /* The template store's wording with no editor of its own (2026-11-29):
       one row a kind, each opening the store's editor on that kind. */
    add('storepool', 'Templates', '', [['', STORE_KINDS.map(function (k) {
      return biz && { id: 'tpl-' + k[0], name: k[1], kind: 'open', meta: line('tpl-' + k[0]),
        open: function (btn) { openStore(k[0], k[1], btn); } };
    })]]);
    /* The voice screening's questions (2026-11-29): the part's, as the
       scorecards. */
    /* Modules and plan limits (MODULES AND PLAN LIMITS, 2026-11-30): the
       System account's alone, re-checked by the database. */
    add('systempool', 'System', '', [['', sysRows()]]);
    add('voicepool', 'Templates', '', [['', [may('team.hiring') &&
      { id: 'voicesets', name: 'Voice questions', kind: 'open', meta: line('voicesets'),
        open: function (btn) { if (W.ADspaceHiring && W.ADspaceHiring.openVoiceSets) W.ADspaceHiring.openVoiceSets(btn); } }]]]);
    /* Numbers and references (the Settings review R2, QR 2026-12-09):
       the prefixes and every number format, each set once, one row whose
       sheet lists them, each opening the sheet it opened before. */
    var nums = numRows(out);
    if (nums.length) add('numpool', 'Agency', '', [['', [{ id: 'numbers', name: 'Numbers and references', kind: 'open',
      meta: parts(nums.map(function (r) { return NUM_WORD[r.id]; })), find: nums.map(function (r) { return r.name; }).join(' '),
      open: function (btn) { openNumbers(btn); } }]]]);
    return out;
  }
  /* The rows Numbers and references lists, as this colleague may meet
     them, a module switched off taking its own. */
  var NUM_IDS = ['prefixes', 'numbering', 'tripno', 'ids', 'quoteno', 'docno', 'payno', 'astno', 'dmgno'];
  var NUM_WORD = { prefixes: 'Prefixes', numbering: 'Task', tripno: 'Trip', ids: 'Creator and campaign', quoteno: 'Quotation',
    docno: 'Document', payno: 'Payment', astno: 'Asset', dmgno: 'Damage report' };
  function numRows(list) {
    var by = {};
    list.forEach(function (g) { g.rows.forEach(function (r) { by[r.id] = r; }); });
    return NUM_IDS.map(function (id) { return by[id]; }).filter(function (r) { return r && rowOn(r); });
  }
  function numOpen() { var x = $('numSheet'); return x && !x.hidden; }
  function openNumbers(opener) {
    var box = $('numList');
    if (!box) return;
    numMsg('');
    var rows = numRows(pool());
    box.innerHTML = '<div class="stg-card">' + rows.map(rowHtml).join('') + '</div>';
    if (!box.__wired) {
      box.__wired = true;
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-a]');
        if (b && !b.disabled) { numMsg(''); press(b.getAttribute('data-a'), b); }
      });
      $('numClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('numDone').addEventListener('click', function () { window.ADspaceSheet.close(); });
    }
    window.ADspaceSheet.show($('numSheet'), { opener: opener });
    rows.forEach(function (r) { if (READ[r.id]) readLine(r.id); });
  }
  function numMsg(text, tone) {
    var m = $('numMsg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'msg' + (tone ? ' ' + tone : '');
  }

  /* Settings' arrangement (the Settings train, QR, 2026-12-06): seven
     pages, each a few titled cards, so every setting is Settings › Page ›
     Row. Each card is a page of the arrangement of 2026-11-29, its rows
     listed directly. A row keeps the sheet it opened before; only its
     place is here. A card's fourth part names the rows set once and
     rarely changed, folded under its Advanced line (the Settings review
     R1, QR 2026-12-09), still found by search and by an address. */
  /* The role rows' ids, filled as the roles are read (`rolesChanged`). */
  var ROLE_IDS = ['roleadd'];
  var roleList = null;
  function rolesChanged() {
    var T = window.ADspaceTeam;
    if (!admin() || !T || !T.roleRows) return;
    T.roleRows().then(function (rows) {
      roleList = rows;
      ROLE_IDS.length = 0;
      rows.forEach(function (r) { ROLE_IDS.push('role-' + r.slug); });
      ROLE_IDS.push('roleadd');
      paint();
    }).catch(function () {});
  }
  var LAYOUT = [
    /* The Settings review R2 (QR, 2026-12-09): each page's cards as the
       review laid them out, every card five rows or fewer once R3 sends
       the working tools back to their sections. */
    ['agency', 'Agency', [['identity', 'Identity', ['ag-names', 'ag-address', 'ag-phone', 'ag-country', 'numbers']],
      ['brand', 'Brand', ['ag-wordmark', 'ag-web', 'ag-chop'], ['ag-fonts']],
      ['office', 'Office', ['hours', 'holidays']],
      ['accounting', 'Accounting', ['tax', 'taxcodes', 'bukku', 'posacct']]]],
    ['portal', 'Portal', [['general', 'Switches', ['portalai', 'portalemail', 'portalwa']],
      ['access', 'Security and privacy', ['idle', 'actkeep', 'demo'], ['reveal']],
      ['pages', 'Pages and notices', ['pages', 'build', 'announce', 'notice']],
      ['usage', 'Usage', ['usage', 'aiuse'], ['prices']]]],
    /* Messages: what is sent, then every email's and WhatsApp's wording
       with the mailboxes replies go to. */
    ['messages', 'Messages', [['auto', 'Sending', ['automail', 'autowa', 'clientmailon', 'clientwaon', 'quotewa'], ['resend', 'sendundo']],
      ['wording', 'Wording', ['mailboxes', 'mail', 'whatsapp', 'meetmsg']]]],
    ['work', 'Work', [['mywork', 'My Work', ['due', 'nudge', 'timely', 'outstation']],
      ['reports', 'Reports', ['platforms', 'meta', 'postlinks', 'bench']],
      /* Morning watch watches clients (no contact, content waiting). */
      ['clients', 'Clients', ['followup', 'feedback', 'industries', 'watch', 'analytics'], ['details']],
      ['creators', 'Creators', ['creatorpay', 'billdone']]]],
    /* Roles and access (ROLES AND ACCESS, 2026-12-09): one row a role,
       read from Team's script, then Add role; first on the page. */
    ['people', 'People', [['roles', 'Roles and access', ROLE_IDS],
      ['organisation', 'Organisation', ['depts', 'positions']],
      ['hiring', 'Hiring', ['hiring', 'hirsources', 'voice', 'welcomekit']],
      ['hr', 'HR', ['perf-months', 'leavenotice', 'healthcheck', 'autocount']],
      ['assets', 'Assets', ['asttypes', 'astloans', 'astpay', 'astdecide']]]],
    /* Documents keeps no letter, HR document or type of its own: each is
       a standard document under Document templates (item 10, 2026-12-05). */
    ['templates', 'Templates', [['documents', 'Documents', ['doctpl', 'tpl-quotation-terms', 'wording', 'astterms']],
      ['forms', 'Forms and consent', ['fbq', 'cklist', 'healthwd', 'tpl-consent']],
      ['guides', 'Guides and AI', ['tpl-guide', 'tpl-performance', 'tpl-ad-report', 'tpl-ai-prompt']]]],
    /* What the System account alone sees and changes (multi-company
       releases 1 and 2): drawn for nobody else, admins included. Always
       on folds into the features as a locked row. */
    ['system', 'System', [['system', 'Web addresses and deploy key', ['ag-unlock', 'ag-portal', 'ag-links', 'ag-sending', 'ag-files', 'ag-deploykey'], ['ag-verifyfrom']],
      ['modules', 'Features', ['mod-ops', 'mod-review', 'mod-scripts', 'mod-reports', 'mod-whatsapp', 'mod-clients', 'mod-campaigns', 'mod-suppliers', 'mod-bukku',
        'mod-core', 'mod-register', 'mod-services', 'mod-links', 'mod-handbook', 'mod-outstation', 'mod-hiring', 'mod-health', 'mod-personnel', 'mod-performance']],
      ['plan', 'Plan limits', ['lim-voice_minutes_month', 'lim-agent_questions_month', 'lim-active_colleagues']]]]
  ];
  /* What each page holds, under its name in a phone's list of pages. */
  var PAGE_SUM = { agency: 'Identity, brand, office, accounting', portal: 'Switches, security and privacy, pages and notices, usage',
    messages: 'Sending and wording', work: 'My Work, reports, clients, creators',
    people: 'Roles and access, organisation, hiring, HR, assets', templates: 'Documents, forms and consent, guides and AI',
    system: 'Web addresses, features, plan limits' };
  /* An address from before lands on the page that holds what it did, the
     card scrolled into view: every page of 2026-11-29 (now a card) and
     every group before it (2026-12-06). */
  var OLD_TAB = { office: ['agency', 'office'], accounting: ['agency', 'accounting'], money: ['agency', 'accounting'], company: ['agency', 'office'],
    general: ['portal', 'general'], access: ['portal', 'access'], usage: ['portal', 'usage'], ai: ['portal', 'usage'],
    emails: ['messages', 'wording'], whatsapp: ['messages', 'wording'],
    reports: ['work', 'reports'], clients: ['work', 'clients'], partners: ['work', 'clients'], creators: ['work', 'creators'], numbering: ['agency', 'identity'],
    hiring: ['people', 'hiring'], performance: ['people', 'hr'], hr: ['people', 'hr'], assets: ['people', 'assets'],
    documents: ['templates', 'documents'], forms: ['templates', 'forms'], guides: ['templates', 'guides'],
    modules: ['system', 'modules'], plan: ['system', 'plan'] };
  /* A row merged into another (the Settings review R1, 2026-12-09): an
     address naming it (`open=`) lands on the row that holds it now. */
  /* A card of before the Settings review R2 (QR, 2026-12-09) a `card=`
     names: the card that holds its rows now. */
  var OLD_CARD = { country: 'identity', numbering: 'identity', colleagues: 'auto', emails: 'wording', whatsapp: 'wording', platforms: 'reports',
    jobs: 'organisation', voice: 'hiring', performance: 'hr', damage: 'assets' };
  /* A working tool that left Settings for its section (the Settings
     review R3, QR 2026-12-09): an address naming its row (`open=`) goes
     to that section and opens it there; Delete requests opens its queue,
     the rail's own mark. */
  var TOOL_HOME = { tasktpl: 'work', scorecards: 'hiring', voicesets: 'hiring', astqr: 'team&tab=assets', delreq: '' };
  function toolHome(id) {
    var A = window.ADspaceAdmin;
    if (id === 'delreq') { if (window.ADspaceDelReq) window.ADspaceDelReq.open(); return; }
    var home = TOOL_HOME[id], sec = home.split('&')[0];
    history.replaceState(null, '', '/admin/?s=' + home);
    if (A && A.show) A.show(sec === 'work' ? 'work' : sec);
    var tries = 0;
    (function again() {
      if (bridge.openTool && bridge.openTool(id, null)) return;
      if (++tries < 40) setTimeout(again, 250);
    })();
  }
  var OLD_ROW = { prefixes: 'numbers', numbering: 'numbers', tripno: 'numbers', ids: 'numbers', quoteno: 'numbers', docno: 'numbers', payno: 'numbers',
    astno: 'numbers', dmgno: 'numbers', teammail: 'nudge', healthkeep: 'actkeep', astcheck: 'astloans', 'ag-reg': 'ag-names', 'ag-map': 'ag-address', 'ag-icons': 'ag-wordmark', 'ag-mail': 'ag-wordmark',
    'ag-money': 'ag-country', 'ag-tax': 'ag-country', posmeth: 'posacct', leftout: 'bukku', abroadays: 'idle', dbplan: 'usage',
    'mail-clients': 'mail', 'mail-suppliers': 'mail', 'mail-creators': 'mail', 'mail-candidates': 'mail', 'mail-codes': 'mail', 'mail-team': 'mail',
    priority: 'due', reach: 'bench', clisources: 'industries', crsheet: 'creatorpay', levels: 'positions', voicetime: 'voice',
    'perf-quarters': 'perf-months', 'perf-company': 'perf-months', 'perf-commission': 'perf-months', astdispute: 'astpay', astdeduct: 'astpay' };
  /* The store's kinds that have no editor of their own (2026-11-29). */
  var STORE_KINDS = [['letter', 'Letter of Offer'], ['quotation-terms', 'Quotation terms'], ['hr-document', 'HR documents'],
    ['consent', 'Consent lines'], ['guide', 'First-visit guides'], ['performance', 'Performance wording'],
    ['ad-report', 'Ad report wording'], ['ai-prompt', 'AI prompts']];
  /* Each kind's row reads how many wordings it holds and the next change
     planned, from one read of the store a visit. */
  var storeRead = null;
  function storeList() {
    if (!storeRead) storeRead = db.rpc('templates_list', {}).then(function (r) {
      if (r.error || !r.data || r.data.error) throw r.error || new Error('templates');
      return r.data.rows || [];
    });
    return storeRead;
  }
  STORE_KINDS.forEach(function (k) {
    READ['tpl-' + k[0]] = function () {
      if (!biz()) return Promise.resolve('');
      return storeList().then(function (rows) {
        var mine = rows.filter(function (x) { return x.kind === k[0]; }), keys = {}, zh = false, next = '';
        var today = window.ADspaceClock.today();
        mine.forEach(function (x) {
          keys[x.key] = true;
          if (x.lang === 'zh') zh = true;
          if (x.status === 'live' && x.effective_from > today && (!next || x.effective_from < next)) next = x.effective_from;
        });
        var n = Object.keys(keys).length;
        if (!n) return 'No wording.';
        return parts([plural(n, 'wording', 'wordings')].concat(zh ? ['English and 中文'] : [])
          .concat(next ? ['Next change ' + window.ADspaceClock.date(next)] : []));
      });
    };
  });

  /* Each row of a module that may be switched off (MODULES, part B,
     2026-11-30): a module off takes its rows, and a page left empty, out of
     Settings, its figures kept. A row named nowhere here belongs to no
     module and stays. */
  var ROW_MOD = {
    due: 'ops', priority: 'ops', nudge: 'ops', timely: 'ops', tasktpl: 'ops', numbering: 'ops', meetmsg: 'ops',
    outstation: 'outstation', tripno: 'outstation',
    meta: 'reports', postlinks: 'reports', bench: 'reports', 'tpl-ad-report': 'reports',
    details: 'clients', industries: 'clients', followup: 'clients', feedback: 'clients', fbq: 'clients', cklist: 'clients',
    'mail-clients': 'clients', 'tpl-letter': 'clients',
    creatorpay: 'campaigns', billdone: 'campaigns', ids: 'campaigns', 'mail-creators': 'campaigns',
    quoteno: 'services', quotewa: 'services', 'tpl-quotation-terms': 'services',
    'mail-suppliers': 'suppliers', bukku: 'bukku', posacct: 'bukku', payno: 'clients', autowa: 'whatsapp', portalwa: 'whatsapp', whatsapp: 'whatsapp',
    types: 'register', wording: 'register', doctpl: 'register', docno: 'register',
    hiring: 'hiring', hirsources: 'hiring', scorecards: 'hiring', 'mail-candidates': 'hiring', voicesets: 'hiring', voice: 'hiring',
    'perf-months': 'performance', 'tpl-performance': 'performance',
    autocount: 'personnel', healthcheck: 'health', healthwd: 'health'
  };
  function rowOn(r) { var A = window.ADspaceAdmin, m = ROW_MOD[r.id]; return !m || !(A && A.moduleOn) || A.moduleOn(m); }
  function groups() {
    var by = {};
    pool().forEach(function (g) { g.rows.forEach(function (r) { if (rowOn(r)) by[r.id] = r; }); });
    var out = [];
    LAYOUT.forEach(function (p) {
      var secs = p[2].map(function (x) {
        var adv = (x[3] || []).map(function (id) { return by[id]; }).filter(Boolean);
        adv.forEach(function (r) { r.adv = true; });
        return { key: x[0], name: x[1], main: x[2].map(function (id) { return by[id]; }).filter(Boolean), adv: adv };
      }).filter(function (x) { x.rows = x.main.concat(x.adv); return x.rows.length; });
      if (!secs.length) return;
      secs.forEach(function (x) { x.rows.forEach(function (r) { r.part = x.name; r.card = x.key; }); });
      /* A page a module took rows from is summed up by its cards left, so
         its line names nothing switched off. */
      var lost = p[2].some(function (x) { return x[2].concat(x[3] || []).some(function (id) { return !rowOn({ id: id }); }); });
      out.push({ key: p[0], name: p[1], secs: secs, lost: lost,
        rows: secs.reduce(function (all, x) { return all.concat(x.rows); }, []) });
    });
    return out;
  }
  var reread = '';
  /* What a press said, kept on its row through a repaint (audit SET-2). */
  var said = null;
  function rowSay(id) {
    return function (text, tone) {
      if (NUM_IDS.indexOf(id) >= 0 && numOpen()) { numMsg(text, tone); return; }
      said = text ? { row: id, text: text, tone: tone || '' } : null; paint();
    };
  }
  /* A switch acts at the press and offers its way back where it happened
     (the overnight review, 2026-11-10): under its own row, never after the
     card's last, which a long card put out of sight (the user, 2026-11-13). */
  function undoSwitch(id, text, on) {
    var row = document.querySelector('#setList .stg-row[data-row="' + id + '"]');
    if (!row || !bridge.undoHere) return;
    bridge.undoHere(text, function () {
      var sw = document.querySelector('#setList .stg-row[data-row="' + id + '"] [role="switch"]');
      if (sw && (sw.getAttribute('aria-checked') === 'true') === on) sw.click();
    }, row);
  }
  function narrowRows() { return Boolean(window.matchMedia && window.ADSPACE_TABBAR && window.matchMedia(window.ADSPACE_TABBAR).matches); }
  function rowHtml(r) {
    var next = nextLine(r.id);
    var ctl = r.kind === 'switch'
      ? '<button class="switch" type="button" role="switch" aria-checked="' + (r.on ? 'true' : 'false') + '" aria-label="' + esc(r.name) + '" data-a="' + r.id + '"' +
          /* A switch under a portal switch that is off stands still, its
             own value kept (SEND SWITCHES, 2026-11-21). */
          (r.off ? ' data-off disabled' : '') + '></button>'
      : r.kind === 'act'
        ? '<button class="btn btn-sm" type="button" data-a="' + r.id + '">' + esc(r.act) + '</button>'
      : r.kind === 'lock'
        ? '<span class="stg-lock" role="img" aria-label="' + esc(r.name) + ': locked">' + LOCK + '</span>'
      /* On a phone a row's Edit is its pen alone, as every list's is, so
         the row's name and line keep the width (QR, 2026-12-09). */
      : r.kind === 'edit' && narrowRows()
        ? '<button class="iconbtn" type="button" data-a="' + r.id + '" aria-label="Edit ' + esc(r.name) + '" title="Edit">' + PEN + '</button>'
      : r.kind === 'edit'
        ? '<button class="btn btn-sm" type="button" data-a="' + r.id + '" aria-label="Edit ' + esc(r.name) + '">' + PEN + 'Edit</button>'
        : '<button class="btn btn-sm" type="button" data-a="' + r.id + '" aria-label="Open ' + esc(r.name) + '">Open' + CHEV + '</button>';
    return '<div class="stg-row" data-row="' + r.id + '">' +
      '<div class="stg-what"><p class="stg-name">' + (r.mark || esc(r.name)) + '</p>' +
        /* Delete requests waiting read in red on every paint (fillLine's rule). */
        (r.meta ? '<p class="stg-meta' + (r.id === 'delreq' && /^\d+ waiting$/.test(r.meta) ? ' is-err' : '') + '">' + esc(r.meta) + '</p>' : '') +
        (next ? '<p class="stg-meta stg-next">' + esc(next) + '</p>' : '') +
        (said && said.row === r.id ? '<p class="msg stg-said' + (said.tone ? ' ' + said.tone : '') + '" role="status">' + esc(said.text) + '</p>' : '') + '</div>' +
      '<div class="stg-ctl">' + ctl + '</div></div>';
  }

  /* One group at a time (the user, 2026-10-24: "the business settings are
     getting longer … categorize or structure it into a proper settings
     page", one group at a time chosen over folds): at a desk the groups run
     down the left and a press shows that group's card alone; on a phone
     the strip does the same, a sideways swipe moving along it. Still one
     press from Settings to a row and one to its sheet, never a drill-down
     (refused 2026-10-11: "It now takes five layers"). The group shown is
     in the address (`tab=`, the first left out), so a refresh lands on
     it. */
  var phoneMedia = window.matchMedia && window.ADSPACE_TABBAR ? window.matchMedia(window.ADSPACE_TABBAR) : null;
  function phone() { return Boolean(phoneMedia && phoneMedia.matches); }
  var chosen = '';
  /* The card an address names (`card=`, a section's ⋯ › Settings; or an
     old `tab=`) is scrolled into view once its page is drawn. */
  var wantCard = '';
  function fromUrl() {
    var q = new URLSearchParams(location.search);
    chosen = q.get('tab') || '';
    wantCard = q.get('card') || '';
    if (OLD_TAB[chosen]) { wantCard = wantCard || OLD_TAB[chosen][1]; chosen = OLD_TAB[chosen][0]; }
    wantCard = OLD_CARD[wantCard] || wantCard;
  }
  function showCard(key) {
    var c = key && document.getElementById('stgC-' + key);
    if (c && c.offsetParent) c.scrollIntoView({ block: 'start' });
  }

  /* The page shown: the one chosen, else the first at a desk; on a phone
     none, the list of pages standing in its place (2026-11-29). */
  function current(list) {
    return list.some(function (x) { return x.key === chosen; }) ? chosen : (list[0] && !phone() ? list[0].key : '');
  }
  var secBack = false;
  function sec(g, on) {
    return '<section class="stg-sec" id="stg-' + g.key + '" data-sec="' + g.key + '" aria-labelledby="stgT-' + g.key + '"' + (on ? '' : ' hidden') + '>' +
      (secBack ? '<button class="btn btn-sm btn-quiet stg-back" type="button" data-back>' + BACK + 'Settings</button>' : '') +
      '<h3 class="stg-title" id="stgT-' + g.key + '">' + esc(g.name) + '</h3>' +
      g.secs.map(function (x) {
        return '<div class="stg-part" id="stgC-' + x.key + '">' + (x.name ? '<h4 class="stg-part-h">' + esc(x.name) + '</h4>' : '') +
          '<div class="stg-card">' + x.main.map(rowHtml).join('') + advHtml(x) + '</div></div>';
      }).join('') + '</section>';
  }
  /* Advanced (the Settings review R1, QR 2026-12-09): the rows a card holds
     that are set once and rarely changed, folded under a line at its foot
     naming them; open for the visit once pressed, and opened by itself for
     a row a search or an address goes to. */
  var advOpen = {};
  function advHtml(x) {
    if (!x.adv || !x.adv.length) return '';
    var on = Boolean(advOpen[x.key]);
    return '<div class="stg-adv' + (on ? ' is-open' : '') + '" data-adv="' + x.key + '">' +
      '<button class="stg-advbtn" type="button" aria-expanded="' + on + '" aria-controls="stgA-' + x.key + '">' +
        '<span class="stg-what"><span class="stg-name">Advanced</span><span class="stg-meta">' + esc(x.adv.map(function (r) { return r.name; }).join(', ')) + '</span></span>' +
        CHEV + '</button>' +
      '<div class="stg-advbody" id="stgA-' + x.key + '"><div class="stg-advin">' + x.adv.map(rowHtml).join('') + '</div></div></div>';
  }
  function advShow(key, on) {
    advOpen[key] = on;
    var f = document.querySelector('#setList .stg-adv[data-adv="' + key + '"]');
    if (!f) return;
    f.classList.toggle('is-open', on);
    f.querySelector('.stg-advbtn').setAttribute('aria-expanded', String(on));
    drawn = '';
  }
  /* What a search finds (the overnight review, 2026-11-10): a row by its
     name, its group's or its value, across every group; the group list
     steps aside while it holds words. */
  var query = '';
  function norm(t) { return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function hits(list) {
    var q = norm(query).split(' ').filter(Boolean), out = [];
    list.forEach(function (g) {
      g.rows.forEach(function (r) {
        var hay = norm([r.name, g.name, r.part || '', r.meta === ' ' ? '' : r.meta, lines[r.id] || '', r.find || ''].join(' '));
        if (q.every(function (w) { return hay.indexOf(w) >= 0; })) out.push({ g: g, r: r });
      });
    });
    return out;
  }
  function found(list) {
    var h = hits(list);
    if (!h.length) return '<p class="emptyline stg-none">No matching settings.</p>';
    return '<div class="stg-card stg-found">' + h.map(function (x) {
      return '<button class="stg-hit" type="button" data-hit="' + x.r.id + '" data-hg="' + x.g.key + '">' +
        '<span class="stg-what"><span class="stg-name">' + esc(x.r.name) + '</span><span class="stg-meta">' +
          esc([x.g.name].concat(x.r.part && x.r.part !== x.g.name ? [x.r.part] : []).join(' · ')) + '</span></span>' +
        CHEV + '</button>';
    }).join('') + '</div>';
  }

  /* A repaint that would draw the same page leaves it alone, so what is
     ringed or focused on it (a first-visit guide's step) stays. */
  var drawn = '';
  function paint() {
    var box = $('setList');
    if (!box) return;
    var list = groups();
    if (!list.length) { drawn = ''; box.className = ''; box.innerHTML = ''; window.ADspaceState.emptyLine(box, 'No settings.'); return; }
    /* Five headings and their pages (2026-11-29): at a desk the pages run
       down the left under their headings, a press showing that page alone;
       on a phone the pages are a list under their headings, a press opening
       one page with Back to the list (the user, 2026-11-29, replacing the
       view strip of 2026-10-22). */
    /* With fewer than three pages there is nothing to move between, and
       every page shows, with no list beside them (2026-10-14, SET-5). */
    var single = list.length < 3;
    var desk = !phone() && !single;
    var cls = 'stg ' + (single ? 'is-single' : desk ? 'is-desk' : 'is-phone');
    var key = single ? '' : current(list);
    secBack = phone() && !single;
    var find = '<div class="stg-find"><label class="sr" for="stgFind">Search settings</label>' +
      '<input class="input" type="search" id="stgFind" placeholder="Search" autocomplete="off" value="' + esc(query) + '"></div>';
    /* Seven pages (the Settings train, 2026-12-06): no headings over
       them, each page its cards. */
    var html = (desk ? '<nav class="stg-nav" aria-label="Settings">' + find + list.map(function (x) {
      return '<button class="stg-go" type="button" data-g="' + x.key + '" aria-controls="stg-' + x.key + '">' + esc(x.name) + '</button>';
    }).join('') + '</nav>' : '') +
      (!desk && (!key || query || single) ? find : '') +
      (query ? '<div class="stg-groups">' + found(list) + '</div>' :
      single ? '<div class="stg-groups">' + list.map(function (g) { return sec(g, true); }).join('') + '</div>' :
      !desk && !key ? '<div class="stg-groups stg-index"><div class="stg-part"><div class="stg-card">' + list.map(function (x) {
        return '<button class="stg-hit" type="button" data-g="' + x.key + '"><span class="stg-what"><span class="stg-name">' + esc(x.name) +
          '</span><span class="stg-meta">' + esc(x.lost ? x.secs.slice(0, 5).map(function (c) { return c.name; }).join(', ') : PAGE_SUM[x.key] || '') + '</span></span>' + CHEV + '</button>';
      }).join('') + '</div></div></div><div class="stg-groups" hidden>' + list.map(function (g) { return sec(g, false); }).join('') + '</div>' :
      '<div class="stg-groups">' + list.map(function (g) { return sec(g, g.key === key); }).join('') + '</div>');
    if (html !== drawn || box.className !== cls || !box.firstChild) {
      var had = document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-a') : '';
      drawn = html;
      box.className = cls;
      box.innerHTML = html;
      var back = had && box.querySelector('[data-a="' + had + '"]');
      if (back) back.focus({ preventScroll: true });
      if (window.ADspaceGuide && window.ADspaceGuide.relay) window.ADspaceGuide.relay();
    }
    mark();
    /* A row's line is read once a visit, as its page is first drawn (a
       phone draws one page at a time). */
    Object.keys(READ).forEach(function (id) {
      if (lines[id] == null && !pend[id] && box.querySelector('.stg-row[data-row="' + id + '"]')) { pend[id] = true; readLine(id); }
    });
  }
  var pend = {};

  /* The group shown wears the list's fill; never more than one. */
  function mark() {
    var box = $('setList');
    if (!box) return;
    var key = current(groups());
    Array.prototype.forEach.call(box.querySelectorAll('.stg-go'), function (b) {
      if (b.getAttribute('data-g') === key) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function shown() { var s = $('sectionSettings'); return s && !s.hidden; }

  function urlState() {
    var list = groups();
    if (!chosen || !list.some(function (x) { return x.key === chosen; }) || (list[0].key === chosen && !phone())) return {};
    return { tab: chosen };
  }

  /* A group pressed is shown alone, the page at its top. */
  function go(key) {
    chosen = key;
    say('');
    var box = $('setList');
    if (phone() || query) { query = ''; paint(); }
    else if (box) Array.prototype.forEach.call(box.querySelectorAll('.stg-sec'), function (x) {
      x.hidden = x.getAttribute('data-sec') !== key;
    });
    mark();
    window.ADspaceChrome.scrollTo(0);
    if (bridge.setUrl) bridge.setUrl();
  }
  function follow() { if (shown()) paint(); }
  if (phoneMedia) {
    if (phoneMedia.addEventListener) phoneMedia.addEventListener('change', follow);
    else if (phoneMedia.addListener) phoneMedia.addListener(follow);
  }

  /* Meta checks (2026-10-10): one figure, 0 or 1, from today. Saved at the
     press and put back on a refusal; the page's figures are read again so
     Reports follows at once. */
  function flipMeta(sw) { flipFigure(sw, 'meta', 'meta_checks'); }
  /* A figure that is 0 or 1, from today, saved at the press (Meta checks;
     Who decides, the Settings train, 2026-12-06). */
  function flipFigure(sw, id, key) {
    var to = sw.getAttribute('aria-checked') !== 'true';
    var day = window.ADspaceClock.today(), vals = {};
    vals[key] = to ? 1 : 0;
    sw.setAttribute('aria-checked', to ? 'true' : 'false');
    sw.disabled = true;
    db.rpc('app_settings_set', { p_from: day, p_values: vals }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        throw new Error(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
          : d.error === 'denied' ? window.ADspaceWords.line.noSettings : d.error === 'bad-value' ? window.ADspaceWords.line.notYet : d.error);
      }
      /* Saved: a failed read of the figures afterwards keeps the switch as
         pressed (the overnight review, 2026-11-10). */
      return window.ADspaceMoney.load(true).catch(function () {});
    }).then(function () {
      said = null; paint();
      undoSwitch(id, to ? 'Turned on.' : 'Turned off.', to);
    }).catch(function (e) {
      sw.setAttribute('aria-checked', to ? 'false' : 'true');
      sw.disabled = false;
      rowSay(id)(String((e && e.message) || e), 'err');
    });
  }

  /* Send by email (2026-10-31): on or off from today through its own
     function, saved at the press and put back on a refusal. */
  function flipMail(sw) { flipOwn(sw, 'clientmailon', 'manual_send_set', 'Send by email', { p_channel: 'email' }); }
  /* A switch unset reads On, as the database seeds it. */
  function autoOn(key) { var v = num(key); return v == null || v === 1; }
  function flipAuto(sw, id, kind, word) { flipOwn(sw, id, 'auto_send_set', word, { p_kind: kind }); }
  /* ---- Require latest build (2026-11-17) ---------------------------------
     The build Pages serves now (/version.json, read at the press) becomes
     the build every console must run (`build_require`, team.upgrade);
     Undo puts back the one before. */
  function buildWord(m) {
    if (!m || !m.commit || !m.built) return '';
    var t = Date.parse(m.built);
    return isNaN(t) ? '' : new Date(t + window.ADspaceClock.OFFSET).toISOString().slice(2, 10).replace(/-/g, '') + '.' + String(m.commit).slice(0, 7);
  }
  function buildLine(m) { return buildWord(m) || 'Off'; }
  function requireBuild(btn) {
    var tell = rowSay('build');
    fetch('/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (v) {
      var ok = v && !/[{}%]/.test(String(v.commit) + String(v.built)) && /^[0-9a-f]{7,40}$/i.test(String(v.commit)) && !isNaN(Date.parse(v.built));
      if (!ok) { tell('The live version could not be read. Refresh the page and try again.', 'err'); return; }
      var live = { commit: String(v.commit).toLowerCase(), built: v.built };
      window.ADspaceConfirm.ask({ title: 'Require the latest version?', go: 'Require',
        body: 'Every console open on a version older than ' + buildWord(live) + ' will refresh within a minute, once no form is open.' }, function () {
        btn.disabled = true;
        send(live.commit, live.built).then(function (d) {
          tell('');
          var was = d.was || null;
          bridge.undoHere('Latest version required.', function () { send(was && was.commit, was && was.built).catch(function (e) { tell(String((e && e.message) || e), 'err'); }); },
            document.querySelector('#setList .stg-row[data-row="build"]'));
        }).catch(function (e) { btn.disabled = false; tell(String((e && e.message) || e), 'err'); });
      });
    });
    function send(commit, built) {
      return db.rpc('build_require', { p_commit: commit || null, p_built: commit ? built : null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) {
          throw new Error(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
            : d.error === 'denied' ? 'You do not have permission to require a version. Please ask an admin.'
            : d.error === 'bad-build' ? 'The live version could not be read. Refresh the page and try again.' : 'Not saved. Please try again, or contact an admin.');
        }
        fillLine('build', buildLine(d.min));
        if (bridge.buildMin) bridge.buildMin(d.min || null);
        return d;
      });
    }
  }

  /* ---- Modules and plan limits (2026-11-30, multi-company release 2) ----
     Read beside me() (`modules_read`): every module a switch acting at the
     press, a module others need asking first and naming them; each limit
     a figure, blank for no limit, recorded and shown only. */
  var MOD_SAID = { denied: 'You do not have permission to change features or plan limits. Please ask an admin.',
    'bad-key': 'This feature is not available yet. Please contact an admin.',
    'bad-value': 'Enter a whole number from 0 to 10,000,000, or leave it blank for no limit.' };
  var LIM_UNIT = { voice_minutes_month: ['minute', 'minutes'], agent_questions_month: ['question', 'questions'], active_colleagues: ['colleague', 'colleagues'] };
  function modSaid(r) {
    var d = (r && r.data) || {};
    return r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
      : d.error ? MOD_SAID[d.error] || 'Not saved.' : '';
  }
  function andList(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function sysRows() {
    var d = isSys() && bridge.modules ? bridge.modules() : null;
    if (!d) return [];
    var name = {};
    d.modules.forEach(function (m) { name[m.key] = m.label; });
    return d.modules.map(function (m) {
      return { id: 'mod-' + m.key, name: m.label, kind: 'switch', on: m.on !== false,
        meta: m.needs && m.needs.length ? 'Needs ' + andList(m.needs.map(function (k) { return name[k] || k; })) : '',
        open: function (sw) { flipModule(sw, m, name); } };
    }).concat([{ id: 'mod-core', name: 'Dashboard, Analytics, Activity record and Team', kind: 'lock' }])
      .concat(d.limits.map(function (l) {
        var u = LIM_UNIT[l.key] || ['', ''];
        return { id: 'lim-' + l.key, name: l.label, kind: 'edit',
          meta: l.value == null ? 'No limit' : plural(Number(l.value).toLocaleString(AGENCY.locale), u[0], u[1]).replace(/^1 (\S+)s$/, '1 $1'),
          open: function () { editLimit(l); } };
      }));
  }
  function moduleSend(key, on, confirm) {
    return db.rpc('module_set', { p_key: key, p_on: on, p_confirm: Boolean(confirm) });
  }
  /* Undo puts back every module the press moved, those it brought or took
     with it included. */
  function modulesDone(id, changed, to) {
    return bridge.reloadModules().then(function () {
      said = null; paint();
      var row = document.querySelector('#setList .stg-row[data-row="' + id + '"]');
      if (!row || !bridge.undoHere || !(changed || []).length) return;
      bridge.undoHere(to ? 'Turned on.' : 'Turned off.', function () {
        changed.reduce(function (p, k) { return p.then(function () { return moduleSend(k, !to, true); }); }, Promise.resolve())
          .then(function () { return bridge.reloadModules(); }).then(function () { paint(); })
          .catch(function (e) { rowSay(id)(String((e && e.message) || e), 'err'); });
      }, row);
    });
  }
  function flipModule(sw, m, name) {
    var id = 'mod-' + m.key, to = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', to ? 'true' : 'false');
    sw.disabled = true;
    var back = function (e) {
      sw.setAttribute('aria-checked', to ? 'false' : 'true');
      sw.disabled = false;
      if (e) rowSay(id)(e, 'err');
    };
    moduleSend(m.key, to, false).then(function (r) {
      var d = (r && r.data) || {};
      if (!r.error && d.error === 'needed') {
        back('');
        var with_ = (d.by || []).map(function (k) { return name[k] || k; });
        window.ADspaceConfirm.ask({ title: 'Turn off ' + m.label + '?', go: 'Turn off', tone: 'warn', wait: true,
          body: andList(with_) + (with_.length > 1 ? ' need ' : ' needs ') + m.label + ' and will be turned off too.' }, function () {
          return moduleSend(m.key, false, true).then(function (r2) {
            var e2 = modSaid(r2);
            if (e2) return e2;
            return modulesDone(id, r2.data.changed, false).then(function () { return ''; });
          }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
        });
        return;
      }
      var e = modSaid(r);
      if (e) { back(e); return; }
      return modulesDone(id, d.changed, to);
    }).catch(function (e) { back(String((e && e.message) || e)); });
  }
  function editLimit(l) {
    var id = 'lim-' + l.key, u = LIM_UNIT[l.key] || ['', ''];
    window.ADspaceConfirm.ask({ title: 'Edit', go: 'Save', wait: true,
      fields: [{ name: 'v', label: l.label, type: 'text', inputMode: 'numeric', unit: u[1], required: false, placeholder: 'No limit',
        value: l.value == null ? '' : String(l.value) }] }, function (v) {
      var t = String(v.v || '').replace(/,/g, '').trim();
      if (t && !/^\d+$/.test(t)) return MOD_SAID['bad-value'];
      var val = t ? Number(t) : null;
      if (val != null && val > 10000000) return MOD_SAID['bad-value'];
      return db.rpc('plan_limit_set', { p_key: l.key, p_value: val }).then(function (r) {
        var e = modSaid(r);
        if (e) return e;
        return bridge.reloadModules().then(function () { paint(); rowSay(id)('Saved.', 'ok'); return ''; });
      }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
    });
  }

  function flipPortal(sw, id, key, word) { flipOwn(sw, id, 'portal_switch_set', word, { p_key: key }); }
  function flipOwn(sw, id, fn, word, extra) {
    var to = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', to ? 'true' : 'false');
    sw.disabled = true;
    db.rpc(fn, Object.assign({ p_on: to }, extra || {})).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        throw new Error(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
          : d.error === 'denied' ? window.ADspaceWords.line.noSettings : d.error);
      }
      /* Saved: a failed read of the figures afterwards keeps the switch as
         pressed (the overnight review, 2026-11-10). */
      return window.ADspaceMoney.load(true).catch(function () {});
    }).then(function () {
      said = null; paint();
      undoSwitch(id, to ? 'Turned on.' : 'Turned off.', to);
    }).catch(function (e) {
      sw.setAttribute('aria-checked', to ? 'false' : 'true');
      sw.disabled = false;
      rowSay(id)(String((e && e.message) || e), 'err');
    });
  }

  function press(a, btn) {
    say('');
    /* The last answer leaves its row, without a repaint under the press. */
    if (said) {
      said = null;
      Array.prototype.forEach.call(document.querySelectorAll('#setList .stg-said'), function (m) { m.remove(); });
    }
    /* A row whose sheet changes what its line says reads it again when the
       sheet hands focus back to it. */
    if (READ[a]) reread = a;
    var row = rowOf(a);
    /* A row whose sheet adds a part of its own to its figures opens it
       itself (Creator payments, Voice screening; the Settings review R1). */
    if (SPECS[a] && !(row && row.open)) { figures(a, btn); return; }
    if (row && row.open) row.open(btn);
  }
  /* A row's figures in their sheet, with the part a row adds (`more`). */
  function figures(a, btn, more, row, done) {
    var sp = SPECS[a];
    row = row || a;
    bridge.editSettings({ title: sp.title, keys: sp.keys.map(function (k) { return [k[0], k[1], k[2], k[3], k[4], k[5]]; }), notes: sp.notes, acts: sp.acts,
      check: sp.check, more: more || null, msg: rowSay(row), done: function () { if (READ[row]) readLine(row); paint(); if (done) done(); } }, btn);
  }
  function rowOf(id) {
    var hit = null;
    groups().forEach(function (g) { g.rows.forEach(function (r) { if (r.id === id) hit = r; }); });
    if (!hit) pool().forEach(function (g) { g.rows.forEach(function (r) { if (r.id === id && rowOn(r)) hit = r; }); });
    return hit;
  }

  /* ---- Reply-to mailboxes (2026-11-17) ---------------------------------
     The six company mailboxes; each section's sender replies to one of
     them (Clients and invitations General; Careers HR, 2026-11-20;
     Suppliers and Creators Accounts payable; invoices and reminders
     Finance); Legal and compliance is the address /verify/ names where a
     copy does not match (VERIFY DETAILS, 2026-11-20). */
  var BOX_NOTE = { general: 'Replies to client emails, invitations and all other emails.', hr: 'Replies to emails sent to candidates.',
    payables: 'Replies to supplier and creator payment emails.', finance: 'Replies to invoices and overdue reminders.',
    einvoice: 'Receives e-Invoice submissions only.', legal: 'Named on the Verify document page when a document does not match.' };
  /* ---- Agency profile (AGENCY PROFILE EDITOR, 2026-11-29) ---------------
     The agency's own values, read once a visit (`agency_profile_read`) and
     drawn from the install's copy (`ADspaceAgency`) until then. Each row
     opens one sheet of its values, saved through `agency_profile_set` at
     Business settings Manage with the values read as `p_expected`, filed
     in the Activity record, the row offering Undo. The web addresses and the
     deploy key's day are the System account's alone (Settings › System,
     2026-11-30), the web addresses behind Unlock and a question naming what
     changes outside the portal; locked, each row reads its value with the
     lock. */
  var prof = null, unlocked = false, wantRow = '';
  function pv(k) { var A = prof || window.ADspaceAgency || {}; return A[k] == null ? '' : String(A[k]); }
  function isSys() { return Boolean(window.ADspaceAdmin && window.ADspaceAdmin.isSystemMe && window.ADspaceAdmin.isSystemMe()); }
  function fileOf(u) { var x = String(u || '').split('?')[0].split('/'); return x[x.length - 1] || ''; }
  function countryWord(c) {
    try { return c && window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }).of(c) : c; } catch (e) { return c; }
  }
  function phoneOf(d) { return window.ADspaceAPI.phoneWord ? window.ADspaceAPI.phoneWord(d) : d; }
  var AG = {
    /* One sheet a subject (the Settings review R1, QR 2026-12-09): the
       names with the registration, the address with its map link, every
       picture file in one, the country with its currency and tax. */
    'ag-names': { name: 'Company and registration', keys: [['trading_name', 'Trading name', 0, 'Names'], ['legal_name', 'Legal name'],
      ['reg_no', 'Business Registration Number (BRN)', 0, 'Registration'], ['tax_no', 'Tax Registration Number']],
      meta: function () { return parts([pv('trading_name'), pv('legal_name'), pv('reg_no'), pv('tax_no') ? pv('tax_label') + ' ' + pv('tax_no') : ''].filter(Boolean)); } },
    'ag-address': { name: 'Address and map', keys: [['address', 'Address', 3], ['map_url', 'Map link']],
      meta: function () { return pv('address').split('\n').join(', '); } },
    'ag-phone': { name: 'Phone', keys: [['phone', 'Phone']], meta: function () { return phoneOf(pv('phone')); } },
    'ag-wordmark': { name: 'Logos and icons', keys: [['wordmark_url', 'Wordmark', 0, 'Wordmark'],
      ['monogram_url', 'Monogram', 0, 'Icons'], ['favicon_url', 'Browser tab icon'], ['touch_icon_url', 'Home screen icon'], ['icon_url', 'Install icon'],
      /* An email's own pictures (EMAIL REDESIGN, 2026-11-29): the small
         wordmark and each social page's mark, each with its light copy for
         a mail app's dark mode. */
      ['mail_wordmark_url', 'Wordmark', 0, 'Email images'], ['mail_wordmark_light_url', 'Wordmark, dark mode'],
      ['facebook_icon_url', 'Facebook icon'], ['facebook_icon_light_url', 'Facebook icon, dark mode'],
      ['instagram_icon_url', 'Instagram icon'], ['instagram_icon_light_url', 'Instagram icon, dark mode'],
      ['linkedin_icon_url', 'LinkedIn icon'], ['linkedin_icon_light_url', 'LinkedIn icon, dark mode']],
      meta: function () { return parts([fileOf(pv('wordmark_url')), '4 icons', 'Email images'].filter(Boolean)); } },
    'ag-fonts': { name: 'Fonts', keys: [['font_text', 'Text font'], ['font_bold', 'Heading font'], ['font_medium', 'Medium font'], ['font_mark', 'Agency name font']],
      meta: function () { return parts([fileOf(pv('font_text')), fileOf(pv('font_bold')), fileOf(pv('font_medium')), fileOf(pv('font_mark'))].filter(Boolean)); } },
    'ag-web': { name: 'Website and social', keys: [['website', 'Website'], ['facebook_url', 'Facebook'], ['instagram_url', 'Instagram'], ['linkedin_url', 'LinkedIn']],
      meta: function () { return parts([pv('website'), pv('facebook_url') ? 'Facebook' : '', pv('instagram_url') ? 'Instagram' : '', pv('linkedin_url') ? 'LinkedIn' : ''].filter(Boolean)); } },
    /* The company chop a document template prints (DOCUMENT TEMPLATE
       SIGNING, 2026-12-05): a picture's address, or one uploaded here. */
    'ag-chop': { name: 'Company chop', keys: [['chop_url', 'Company chop']], meta: function () { return fileOf(pv('chop_url')) || 'Not set'; } },
    'ag-country': { name: 'Country, currency and tax', keys: [['country', 'Country', 0, 'Country'], ['time_zone', 'Time zone'],
      ['currency', 'Currency', 0, 'Currency'], ['currency_name', 'Currency name'], ['currency_sign', 'Currency sign'], ['locale', 'Number format'], ['tax_label', 'Tax name', 0, 'Tax']],
      meta: function () { return parts([countryWord(pv('country')), pv('currency'), pv('tax_label')].filter(Boolean)); } },
    'ag-portal': { name: 'Portal address', system: true, locked: true, keys: [['portal_domain', 'Portal address'], ['verify_url', 'Verify address']],
      meta: function () { return pv('portal_domain'); } },
    'ag-links': { name: 'Short links', system: true, locked: true, keys: [['link_domain', 'Short links'], ['link_hosts_more', 'Previous short link domains'], ['short_domain', 'File access domain'], ['service_terms_url', 'Service Terms address'], ['privacy_url', 'Privacy Policy address']],
      meta: function () { return pv('link_domain'); } },
    'ag-sending': { name: 'Sending domain', system: true, locked: true, keys: [['sender_domain', 'Sending domain']], meta: function () { return pv('sender_domain'); } },
    'ag-files': { name: 'Files', system: true, locked: true, keys: [['cdn_base', 'Files']], meta: function () { return pv('cdn_base').replace(/^https:\/\//, ''); } },
    /* The day the pages' deploy key ends (DEPLOY KEY EXPIRY, 2026-11-29):
       the System account's, never behind Unlock; the key itself stays a Supabase
       function setting, never stored or shown. The Dashboard warns from
       it, and from GitHub's last refusal. */
    'ag-deploykey': { name: 'Deploy key expires on', system: true, type: 'date', keys: [['deploy_key_expires', 'Deploy key expires on']],
      meta: function () {
        var d = pv('deploy_key_expires'), no = pv('deploy_refused_at');
        return parts([d ? window.ADspaceClock.date(d) : 'Not set', no ? 'Refused on ' + window.ADspaceClock.date(no) : ''].filter(Boolean));
      } }
  };
  /* What a value needs before it is sent: the database checks the same. */
  var AG_OPTIONAL = /^(reg_no|tax_no|deploy_key_expires|chop_url)$/;
  var AG_NOTE = { phone: 'With the country code.', website: 'Without https://', privacy_url: 'Without https://', country: 'Two letters, for example MY.',
    currency: 'Three letters, for example MYR.', currency_name: 'For example Ringgit Malaysia.', locale: 'For example en-MY.', time_zone: 'For example Asia/Kuala_Lumpur.',
    link_hosts_more: 'QR codes and links printed with these domains keep working. Separate each domain with a comma.',
    sender_domain: 'Every section sends from this domain.', short_domain: 'Shared by the portal and short links.' };
  var AG_SAID = { denied: window.ADspaceWords.line.noSettings, 'system-only': 'You do not have permission to change this. Please ask the System account.',
    stale: 'Not saved. This record was changed by someone else. The latest version is now shown.' };
  function agencyRows(biz) {
    if (!biz) return [];
    var sys = isSys();
    var out = Object.keys(AG).filter(function (id) { return !AG[id].system || sys; }).map(function (id) {
      var a = AG[id];
      var kind = a.locked && !unlocked ? 'lock' : 'edit';
      return { id: id, name: a.name, kind: kind, meta: a.meta() || 'Not set', open: function (btn) { openAgency(id, btn); } };
    });
    /* The day /verify/ prints document IDs from, fixed by migration and shown
       here (Saved settings = every display, 2026-12-07). */
    var vf = String(num('verify_code_from') || '');
    if (sys && /^\d{8}$/.test(vf)) out.push({ id: 'ag-verifyfrom', name: 'Document IDs printed from', kind: 'lock',
      meta: window.ADspaceClock.date(vf.slice(0, 4) + '-' + vf.slice(4, 6) + '-' + vf.slice(6)) });
    if (sys) out.push({ id: 'ag-unlock', name: 'Web address editing', kind: 'act', act: unlocked ? 'Lock' : 'Unlock',
      meta: unlocked ? 'Unlocked' : 'Locked', open: function () { toggleUnlock(); } });
    return out;
  }
  function readProfile() {
    return db.rpc('agency_profile_read').then(function (r) {
      if (r.error || !r.data || r.data.error) return;
      prof = r.data;
      paint();
      if (wantRow) focusRow(wantRow);
    }).catch(function () {});
  }
  function toggleUnlock() {
    if (unlocked) { unlocked = false; paint(); return; }
    window.ADspaceConfirm.ask({
      title: 'Unlock web addresses?', go: 'Unlock', tone: 'warn',
      body: 'A new address changes every link and email. Set up its DNS and email domain check first.'
    }, function () { unlocked = true; paint(); });
  }
  /* A registration number is named by its country's official term, as the
     details form names a client's (SG a UEN, else a BRN). */
  function agFieldLabel(k, label) {
    if (k === 'tax_no') return pv('tax_label') + ' Registration Number';
    if (k === 'reg_no') return pv('country').toUpperCase() === 'SG' ? 'Unique Entity Number (UEN)' : 'Business Registration Number (BRN)';
    return label;
  }
  function openAgency(id, btn) {
    var a = AG[id];
    if (!a || (a.system && !isSys()) || (a.locked && !unlocked)) return;
    var seen = {};
    a.keys.forEach(function (k) { seen[k[0]] = pv(k[0]); });
    window.ADspaceConfirm.ask({
      title: a.name, go: 'Save', wait: true,
      alt: id === 'ag-chop' ? { label: 'Upload picture', run: function () { return chopUpload(id, seen); } } : null,
      fields: a.keys.map(function (k) {
        var f = { name: k[0], label: agFieldLabel(k[0], k[1]), value: seen[k[0]], required: !AG_OPTIONAL.test(k[0]), note: AG_NOTE[k[0]] || '' };
        if (k[2]) f.rows = k[2];
        if (k[3]) f.head = k[3];
        if (a.type) f.type = a.type;
        return f;
      }),
      check: function (v) {
        for (var i = 0; i < a.keys.length; i++) {
          var k = a.keys[i][0], x = String(v[k] == null ? '' : v[k]).trim();
          if (!x && !AG_OPTIONAL.test(k)) return 'Enter ' + agFieldLabel(k, a.keys[i][1]) + '.';
          if (/_url$/.test(k) && k !== 'verify_url' && k !== 'service_terms_url' && x && !/^(https:\/\/|\/)\S+$/.test(x)) return agFieldLabel(k, a.keys[i][1]) + ': Enter a web address.';
        }
        return '';
      }
    }, function (v) {
      var vals = {}, was = {}, any = false;
      a.keys.forEach(function (k) {
        var x = String(v[k[0]] == null ? '' : v[k[0]]).trim();
        if (x !== seen[k[0]]) { vals[k[0]] = x; was[k[0]] = seen[k[0]]; any = true; }
      });
      if (!any) return Promise.resolve('');
      return agSave(id, vals, was);
    });
    void btn;
  }
  /* The company chop uploaded (a PNG or JPG of 2 MB at most), kept in the
     bucket's agency folder and saved as the profile's address at once. */
  function chopUpload(id, seen) {
    return new Promise(function (done) {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/png,image/jpeg'; inp.hidden = true;
      document.body.appendChild(inp);
      var end = function (why) { inp.remove(); done(why || ''); };
      inp.addEventListener('cancel', function () { end(''); });
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) { end(''); return; }
        var ext = /png$/i.test(f.type) ? 'png' : /jpe?g$/i.test(f.type) ? 'jpg' : '';
        if (!ext) { end('Choose a PNG or JPG picture.'); return; }
        if (f.size > 2 * 1024 * 1024) { end('Choose a picture of up to 2 MB.'); return; }
        var cfg = window.ADSPACE_CONFIG || {};
        db.functions.invoke((cfg.s3 || {}).functionName || 'sign-upload', { body: { purpose: 'chop', ext: ext, size: f.size } }).then(function (u) {
          var x = u.data || {};
          if (u.error || !x.uploadUrl || !x.publicUrl) throw new Error('up');
          return window.ADspaceAdmin.putToS3(x.uploadUrl, f, x.contentType || f.type, null).then(function () {
            return agSave(id, { chop_url: x.publicUrl }, { chop_url: seen.chop_url || '' });
          });
        }).then(function (why) { end(why); }).catch(function () { end('The picture could not be uploaded. Please try again.'); });
      });
      inp.click();
    });
  }
  /* One save: the values read are the expected ones, the answer the profile
     read back; Undo puts back what was there, expecting what was saved. */
  function agSave(id, vals, was, undo) {
    var expected = {};
    Object.keys(vals).forEach(function (k) { expected[k] = undo ? vals[k] === undefined ? '' : pv(k) : was[k]; });
    return db.rpc('agency_profile_set', { p_values: vals, p_expected: expected }).then(function (r) {
      var d = r.data || {};
      if (r.error) return /function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Try again.';
      if (d.error) {
        if (d.error === 'stale' && d.profile) { prof = d.profile; paint(); }
        if (d.error === 'bad-value' || d.error === 'bad-key') {
          var k = (AG[id].keys.filter(function (x) { return x[0] === d.key; })[0] || [d.key, 'A value']);
          return agFieldLabel(k[0], k[1]) + ': Enter a valid value.' + (AG_NOTE[k[0]] ? ' ' + AG_NOTE[k[0]] : '');
        }
        return AG_SAID[d.error] || 'Not saved. Try again.';
      }
      if (d.profile) prof = d.profile;
      paint();
      /* The pages read the profile at their next build: the save starts
         one (`agency-deploy`), and says when the pages follow. */
      agDeploy().then(function (word) {
        if (undo) { rowSay(id)('Undone. ' + word, 'ok'); return; }
        var row = document.querySelector('#setList .stg-row[data-row="' + id + '"]');
        if (bridge.undoHere && row) bridge.undoHere('Saved. ' + word, function () { agSave(id, was, vals, true).then(function (e) { if (e) rowSay(id)(e, 'err'); }); }, row);
        else rowSay(id)('Saved. ' + word, 'ok');
      });
      return '';
    }).catch(function () { return 'Not saved. Try again.'; });
  }

  var AG_SOON = 'Pages update in about 2 minutes.', AG_LATER = window.ADspaceWords.line.deployLater;
  function agDeploy() {
    return db.functions.invoke('agency-deploy', { body: {} }).then(function (r) {
      return r && !r.error && r.data && r.data.dispatched ? AG_SOON : AG_LATER;
    }).catch(function () { return AG_LATER; });
  }

  /* ---- The template store's editors (2026-11-29) -------------------------
     One row a kind with no editor of its own; the editor is js/tplstore.js,
     fetched on the first press. */
  function openStore(kind, name, btn, row) {
    var id = row || 'tpl-' + kind;
    var go = function () { window.ADspaceTplStore.open({ kind: kind, title: name, opener: btn, done: function () { readLine(id); } }); };
    if (window.ADspaceTplStore) { go(); return; }
    if (window.ADspaceChrome && window.ADspaceChrome.need) window.ADspaceChrome.need(['tplstore']).then(go).catch(function () { rowSay(id)('Could not load. Refresh the page.', 'err'); });
  }

  function openMailboxes() {
    db.rpc('mail_senders_read').then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { rowSay('mailboxes')(r.error && /function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : 'The mailboxes could not be loaded. Refresh the page.', 'err'); return; }
      var boxes = d.boxes || [];
      window.ADspaceConfirm.ask({
        title: 'Reply-to mailboxes', go: 'Save', wait: true,
        fields: boxes.map(function (b) { return { name: b.key, label: b.label, type: 'email', required: true, value: b.address, note: BOX_NOTE[b.key] || '' }; }),
        check: function (v) {
          for (var i = 0; i < boxes.length; i++) {
            if (!window.ADspaceWords.emailOk(String(v[boxes[i].key] || '').trim())) return boxes[i].label + ': Enter a valid email address.';
          }
          return '';
        }
      }, function (v) {
        var vals = {};
        boxes.forEach(function (b) { vals[b.key] = String(v[b.key] || '').trim().toLowerCase(); });
        return db.rpc('mail_boxes_set', { p_values: vals }).then(function (r2) {
          var e = r2.error ? (/function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message)
            : r2.data && r2.data.error ? (r2.data.error === 'denied' ? window.ADspaceWords.line.noSettings
              : r2.data.error === 'bad-email' ? (boxes.filter(function (b) { return b.key === r2.data.field; })[0] || { label: 'A mailbox' }).label + ': Enter a valid email address.'
              : 'Not saved. Try again.') : '';
          if (e) return e;
          /* The General mailbox is printed on the built pages (the client
             portal, the front door, the 404 cover): a save rebuilds them,
             as the profile's does (2026-12-07). */
          rowSay('mailboxes')('Saved.', 'ok');
          agDeploy().then(function (word) { rowSay('mailboxes')('Saved. ' + word, 'ok'); });
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('mailboxes')('Could not load. Try again.', 'err'); });
  }

  /* ---- Demo access (2026-10-27) ----------------------------------------
     One sheet: On or Off, and a new PIN (6 to 8 digits, 2026-11-15; one of 4 or 5 set before still opens; empty keeps the
     one held). The PIN is never read back: the database keeps its hash. */
  var DEMO_SAID = { denied: window.ADspaceWords.line.noSettings, 'bad-pin': 'Enter a PIN of 6 to 8 digits.',
    'no-pin': 'Set a PIN before turning demo access on.' };
  /* ---- Voice screening (VOICE SCREENING, 2026-11-29) ----------------------
     The switch, the month's minutes (no overage), the wait before a call
     with no result moves to written answers, the months a transcript is
     kept, the written answers' time limit (release 2) and the agent's ID;
     saved from today. */
  var VOICE_SAID = { denied: window.ADspaceWords.line.noSettings, 'bad-agent': 'Enter the Agent ID exactly as the voice agent\'s settings show it.',
    voice_month_minutes: 'Enter minutes per month from 0 to 600.', voice_wait_minutes: 'Enter a wait of 15 to 240 minutes.',
    voice_keep_months: 'Enter 1 to 12 months.', voice_written_minutes: 'Enter a time limit of 5 to 120 minutes.' };
  /* Voice screening (the Settings review R1, 2026-12-09): its minutes,
     switch, limits and agent, saved by `voice_settings_set`, over its
     timings, dated figures saved by `app_settings_set`, in one sheet. */
  function openVoice(btn) {
    db.rpc('voice_usage').then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { rowSay('voice')(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message) : VOICE_SAID[d.error] || d.error, 'err'); return; }
      var used = Math.ceil((d.used_s || 0) / 60), held = Math.ceil((d.reserved_s || 0) / 60);
      var fields = [{ line: used + ' of ' + d.cap_min + ' minutes used this month' + (held ? ', ' + held + ' reserved for calls in progress.' : '.') },
        { name: 'on', label: 'Voice screening', seg: true, value: d.on ? 'on' : 'off', choices: [['on', 'On'], ['off', 'Off']] },
        { name: 'cap', label: 'Minutes per month', inputMode: 'numeric', unit: 'minutes', half: true, value: String(d.cap_min),
          /* The plan's limit is its ceiling, shown, never enforced yet (item 12). */
          note: d.plan_min != null ? 'Plan limit: ' + d.plan_min + ' minutes.' : '' },
        { name: 'wait', label: 'Wait for the call result', inputMode: 'numeric', unit: 'minutes', half: true, value: String(d.wait_min) },
        { name: 'keep', label: 'Transcripts kept for', inputMode: 'numeric', unit: 'months', half: true, value: String(d.keep_months) },
        d.written_min != null && { name: 'written', label: 'Written answers time limit', inputMode: 'numeric', unit: 'minutes', half: true, value: String(d.written_min) },
        { name: 'agent', label: 'Agent ID', value: d.agent || '', required: false, placeholder: 'agent_…' }].filter(Boolean);
      var save = function (v) {
        var num = function (x) { return Number(String(x || '').trim()); };
        var vals = {}, now = { voice_on: d.on ? 1 : 0, voice_month_minutes: d.cap_min, voice_wait_minutes: d.wait_min, voice_keep_months: d.keep_months, voice_written_minutes: d.written_min },
          next = { voice_on: v.on === 'on' ? 1 : 0, voice_month_minutes: num(v.cap), voice_wait_minutes: num(v.wait), voice_keep_months: num(v.keep) };
        /* Read from the database once its figure exists. */
        if (d.written_min != null) next.voice_written_minutes = num(v.written);
        Object.keys(next).forEach(function (k) { if (next[k] !== now[k]) vals[k] = next[k]; });
        var agent = String(v.agent || '').trim();
        if (!Object.keys(vals).length && agent === (d.agent || '')) return Promise.resolve(null);
        return db.rpc('voice_settings_set', { p_values: vals, p_agent: agent === (d.agent || '') ? null : agent }).then(function (r2) {
          var e = r2.error ? (/function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message)
            : r2.data && r2.data.error ? VOICE_SAID[r2.data.key] || VOICE_SAID[r2.data.error] || r2.data.error : '';
          if (e) return e;
          readLine('voice');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      };
      /* Its timings once their figures exist (the Settings train, item 12). */
      if (SPECS.voicetime && num('voice_complete_days') != null) {
        var sp = SPECS.voicetime;
        bridge.editSettings({ title: 'Voice screening', keys: sp.keys.map(function (k) { return [k[0], k[1], k[2], k[3], k[4], k[5]]; }), notes: sp.notes, check: sp.check,
          more: { at: 'start', head: 'Timings', fields: fields, save: save }, msg: rowSay('voice'), done: function () { readLine('voice'); paint(); } }, btn);
        return;
      }
      window.ADspaceConfirm.ask({ title: 'Voice screening', go: 'Save', wait: true, fields: fields }, function (v) {
        return save(v).then(function (e) { if (!e) rowSay('voice')(e == null ? 'No change.' : 'Saved.', e == null ? 'mute' : 'ok'); return e || ''; });
      });
    }).catch(function () { rowSay('voice')('Could not load. Refresh the page.', 'err'); });
  }

  function openDemo() {
    db.rpc('demo_state').then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error) { rowSay('demo')(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message) : DEMO_SAID[d.error] || d.error, 'err'); return; }
      window.ADspaceConfirm.ask({
        title: 'Demo access', go: 'Save', wait: true,
        fields: [{ name: 'on', label: 'Demo access', seg: true, value: d.on ? 'on' : 'off', choices: [['on', 'On'], ['off', 'Off']] },
          { name: 'pin', label: d.pin_set ? 'New PIN' : 'PIN', type: 'tel', required: !d.pin_set, placeholder: '6 to 8 digits', value: '',
            note: d.pin_set ? 'Leave blank to keep the current PIN. Enter it in the sign-in email field to open the console with sample data.'
              : 'Enter it in the sign-in email field to open the console with sample data.' }],
        check: function (v) {
          var pin = String(v.pin || '').trim();
          if (pin && !/^[0-9]{6,8}$/.test(pin)) return DEMO_SAID['bad-pin'];
          if (v.on === 'on' && !pin && !d.pin_set) return DEMO_SAID['no-pin'];
          return '';
        }
      }, function (v) {
        return db.rpc('demo_set', { p_on: v.on === 'on', p_pin: String(v.pin || '').trim() || null }).then(function (r2) {
          var e = r2.error ? (/function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message)
            : r2.data && r2.data.error ? DEMO_SAID[r2.data.error] || r2.data.error : '';
          if (e) return e;
          var n = r2.data || {};
          fillLine('demo', n.on ? 'On · PIN set' : n.pin_set ? 'Off · PIN set' : 'Off');
          rowSay('demo')('Saved.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('demo')('Could not load. Refresh the page.', 'err'); });
  }

  /* ---- Creator and campaign IDs (2026-11-08) ---------------------------
     Each kind's prefix, digits and next number, and the Job reference's
     shape; a change applies to the next one made. */
  function idNext(f) {
    var n = String(f.next || 1);
    while (n.length < Number(f.width || 0)) n = '0' + n;
    return f.prefix + n;
  }
  var IDS_SAID = { denied: window.ADspaceWords.line.noSettings, 'bad-separator': 'Choose a separator.',
    'bad-prefix': 'Enter a prefix of 1 to 6 capital letters.', 'bad-letter-prefix': 'Enter a prefix of 1 to 6 capital letters, with one optional slash.', 'prefix-taken': 'This prefix is already in use. Choose another prefix.', 'bad-width': 'Choose 2 to 6 digits.',
    'bad-next': 'Enter a next number of 1 or more.', 'bad-pattern': 'Enter a job reference of up to 40 characters that includes {creator} and {campaign}.',
    'bad-request-pattern': 'Enter a payment details reference of up to 40 characters that includes {creator} and {nnn}.' };
  /* ---- Creator payments sheet (2026-11-09) ----------------------------------
     Whether approved payment details are added as a row, the spreadsheet's
     link and its tab; after a save the sheet's headers are read and the
     row says how many take a value. */
  var CS_SAID = { denied: window.ADspaceWords.line.noSettings,
    'bad-sheet': 'Enter the Google Sheets link or ID.', 'bad-tab': 'Enter a tab name of up to 100 characters.',
    'no-sheet': 'Enter the Google Sheets link or ID.',
    'google-not-set-up': 'Google Sheets is not connected yet. Please contact an admin.',
    'google-refused': 'Google could not open the sheet. Share it with the ' + AGENCY.trading_name + ' Google account, then try again.',
    'needs-update': window.ADspaceWords.line.notYet };
  function checkCrSheet() {
    return db.functions.invoke('creator-mail', { body: { action: 'check' } }).then(function (r) {
      return window.ADspaceAPI.fnRefusal(r).then(function (code) {
        var d = code ? { error: code } : (r.data || {});
        if (d.error) { rowSay('creatorpay')(CS_SAID[d.error] || 'The sheet could not be read. Check the link and that the sheet is shared with the ' + AGENCY.trading_name + ' Google account.', 'err'); return; }
        var cols = d.columns || [], used = cols.filter(function (c) { return c.value; }).length;
        rowSay('creatorpay')(used ? 'Saved. ' + used + ' of ' + plural(cols.length, 'column', 'columns') + ' in ' + d.tab + ' will be filled.'
          : 'Saved. No column in ' + d.tab + ' matches a payment detail. Rename the headers to match, then save again.', used ? 'ok' : 'err');
      });
    }).catch(function () { rowSay('creatorpay')('Saved. The sheet could not be read. Check the link and the tab name.', 'err'); });
  }
  /* Creator payments (the Settings review R1, 2026-12-09): the days a
     creator is paid in, dated figures, over the payments sheet the
     approved details are added to (`creator_sheet_set`), one sheet. */
  function openCreatorPay(btn) {
    db.rpc('creator_sheet_get').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        rowSay('creatorpay')(r.error && /function|schema cache/i.test(r.error.message) ? CS_SAID['needs-update'] : (CS_SAID[d.error] || 'Could not load. Refresh the page.'), 'err');
        return;
      }
      var link = d.spreadsheet_id ? 'https://docs.google.com/spreadsheets/d/' + d.spreadsheet_id : '';
      figures('creatorpay', btn, { at: 'end', fields: [
        { name: 'cs_on', head: 'Payments sheet', label: 'Add a row when payment details are approved', tick: true, value: d.on ? 'on' : '' },
        { name: 'cs_sheet', label: 'Google Sheets link', value: link, required: false },
        { name: 'cs_tab', label: 'Tab', value: d.tab || '', required: false, note: 'Leave blank to use the first tab.' }],
        save: function (v) {
          var on = v.cs_on === 'on', sheet = String(v.cs_sheet || '').trim(), tab = String(v.cs_tab || '').trim();
          if (on === Boolean(d.on) && sheet === link && tab === (d.tab || '')) return Promise.resolve(null);
          return db.rpc('creator_sheet_set', { p_on: on, p_sheet: sheet || null, p_tab: tab || null }).then(function (r2) {
            if (r2.error) return /function|schema cache/i.test(r2.error.message) ? CS_SAID['needs-update'] : r2.error.message;
            var e = (r2.data || {}).error;
            if (e) return CS_SAID[e] || 'Not saved.';
            readLine('creatorpay');
            if (on) setTimeout(checkCrSheet, 0);
            return '';
          }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
        } });
    }).catch(function () { rowSay('creatorpay')('Could not load. Refresh the page.', 'err'); });
  }

  /* A payment details reference as the database writes it (creator_pay_ref). */
  function payRefOf(pat, codeWord, n) {
    var run = (String(pat).match(/\{(n+)\}/) || [])[1], out = String(pat).replace('{creator}', codeWord);
    if (!run) return out + n;
    var num = String(n);
    while (num.length < run.length) num = '0' + num;
    return out.replace('{' + run + '}', num);
  }
  var IDS_WORD = { creator: 'Creator ID', campaign: 'Campaign ID', job: 'Job reference' };
  /* A trip's number as the database writes it: '#', the prefix, the month
     (YYMM, Malaysia's) and the month's count to the digits set. */
  function tripWord(f, n) {
    var num = String(Number(n) >= 1 ? Math.floor(Number(n)) : 1);
    while (num.length < (Number(f.width) || 2)) num = '0' + num;
    var t = window.ADspaceClock.today();
    return '#' + (f.prefix || '') + String(t).slice(2, 4) + String(t).slice(5, 7) + num;
  }
  /* The heads every reference starts with, as the last read of
     `id_formats_list` gave them (ADspaceAdmin.refHeads). */
  var HEADS = { portal: '', hr: '', quote: '' };
  function seeHeads(rows) { HEADS = window.ADspaceAdmin.refHeads(rows); return HEADS; }
  /* A request's number, every public submission's ({portal}/{prefix}{YYMM}-{letters}, the letters
     random, never a count); it holds no next number of its own. */
  var REQ_EG = 'BCDFGH';
  function reqWord(f) {
    var t = window.ADspaceClock.today(), w = Math.max(3, Math.min(6, Number(f.width) || 3));
    return HEADS.portal + '/' + (f.prefix || '') + String(t).slice(2, 4) + String(t).slice(5, 7) + '-' + REQ_EG.slice(0, w);
  }
  var QNO_SAID = { 'bad-width-request': 'Enter a number of letters from 3 to 6.' };
  function openQuoteNo() {
    db.rpc('id_formats_list').then(function (r) {
      var by = {};
      seeHeads((r && r.data) || []);
      ((r && r.data) || []).forEach(function (f) { by[f.kind] = f; });
      if (r.error || !by.request) {
        rowSay('quoteno')(r.error && /function|schema cache/i.test(r.error.message) || !by.request ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      var typed = function (get, k) {
        var f = by[k], p = String(get(k + '_prefix').value || '').trim().toUpperCase(), w = String(get(k + '_width').value || '').trim();
        return { prefix: /^[A-Z]{1,6}$/.test(p) ? p : f.prefix, width: /^\d$/.test(w) ? w : f.width };
      };
      window.ADspaceConfirm.ask({
        title: 'Request and quotation numbers', go: 'Save', wait: true,
        fields: [
          { name: 'request_prefix', label: 'Prefix', head: 'Request', half: true, value: by.request.prefix || '', required: true },
          { name: 'request_width', label: 'Letters', half: true, value: String(by.request.width || ''), required: true }],
        /* One Next: preview, as every numbering sheet's. */
        preview: function (get) {
          return ['Next:', reqWord(typed(get, 'request'))];
        },
        check: function (v) {
          if (!/^[A-Za-z]{1,6}$/.test(String(v.request_prefix || '').trim())) return IDS_SAID['bad-prefix'];
          if (!/^[3-6]$/.test(String(v.request_width || '').trim())) return QNO_SAID['bad-width-request'];
          return '';
        }
      }, function (v) {
        var steps = ['request'].filter(function (k) {
          return String(v[k + '_prefix']).trim().toUpperCase() !== by[k].prefix || Number(v[k + '_width']) !== Number(by[k].width);
        });
        function one(i) {
          if (i >= steps.length) return Promise.resolve('');
          var k = steps[i];
          return db.rpc('id_format_set', { p_kind: k, p_prefix: String(v[k + '_prefix']).trim().toUpperCase(), p_width: Number(v[k + '_width']),
            p_next: Number(by[k].next) || 1, p_pattern: null }).then(function (r2) {
            if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message;
            var d = r2.data || {};
            if (d.error) return d.error === 'bad-width' ? QNO_SAID['bad-width-' + k] : (IDS_SAID[d.error] || 'Not saved. Please try again.');
            return one(i + 1);
          });
        }
        return one(0).then(function (err) {
          if (!err) { readLine('quoteno'); rowSay('quoteno')(steps.length ? 'Saved.' : '', 'ok'); }
          return err;
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('quoteno')('Could not load. Refresh the page.', 'err'); });
  }
  /* Reference prefixes: each an `id_formats` row; one issued keeps its own. */
  var HEAD_KINDS = ['portal', 'hr', 'quote', 'client', 'supplier', 'client_letter', 'supplier_letter', 'service_agreement', 'hr_offer', 'hr_contract', 'perf_review'];
  var HEAD_LABEL = { portal: 'Portal references', hr: 'HR references', quote: 'Quotation references', client: 'Client IDs', supplier: 'Supplier IDs',
    client_letter: 'Client Letters', supplier_letter: 'Supplier Letters', service_agreement: 'Service Agreements',
    hr_offer: 'Employment Offers', hr_contract: 'Employment Contracts', perf_review: 'Performance reviews' };
  /* The group a prefix is drawn under in the sheet; a letter's may hold one
     slash (AD/SCA), every other is capitals alone. */
  var HEAD_GROUP = { client_letter: 'Letters and agreements', hr_offer: 'HR documents' };
  var HEAD_HALF = { hr_offer: 1, hr_contract: 1 }, HEAD_FULL = { perf_review: 1 };
  var SLASH_KINDS = { client_letter: 1, supplier_letter: 1, service_agreement: 1 };
  function prefixOk(k, p) { return (SLASH_KINDS[k] ? /^[A-Z]{1,6}(\/[A-Z]{1,6})?$/ : /^[A-Z]{1,6}$/).test(p); }
  function headsWord(h) {
    var t = window.ADspaceClock.today(), ym = String(t).slice(2, 4) + String(t).slice(5, 7), ymd = ym + String(t).slice(8, 10);
    return [h.portal + '/' + h.quote + ym + '-A01 · ' + h.portal + '/REQ' + ym + '-BCD · ' + h.client + '001 · ' + h.supplier + '001',
      h.client_letter + '/' + h.client + '001/' + ymd + '01 · ' + h.supplier_letter + '/' + h.supplier + '001/' + ymd + '01 · ' +
        h.service_agreement + '/' + h.supplier + '001/' + ym + '01',
      h.hr + '/' + h.hr_offer + ym + '001 · ' + h.hr + '/' + h.hr_contract + ym + '001 · ' + h.hr + '/{Staff ID}/' + h.perf_review + ym];
  }
  function openPrefixes() {
    db.rpc('id_formats_list').then(function (r) {
      var by = {};
      ((r && r.data) || []).forEach(function (f) { by[f.kind] = f; });
      if (r.error || HEAD_KINDS.some(function (k) { return !by[k]; })) {
        rowSay('prefixes')(r.error && /function|schema cache/i.test(r.error.message) || !by.portal ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      seeHeads(r.data);
      window.ADspaceConfirm.ask({
        title: 'Reference prefixes', go: 'Save', wait: true,
        fields: HEAD_KINDS.map(function (k) {
          return { name: k, label: HEAD_LABEL[k], head: HEAD_GROUP[k], third: !HEAD_HALF[k] && !HEAD_FULL[k], half: Boolean(HEAD_HALF[k]), value: by[k].prefix || '', required: true };
        }),
        /* One Next: preview, as every numbering sheet's. */
        preview: function (get) {
          var h = {};
          HEAD_KINDS.forEach(function (k) {
            var p = String(get(k).value || '').trim().toUpperCase();
            h[k] = prefixOk(k, p) ? p : by[k].prefix;
          });
          var lines = headsWord(h);
          return ['Next:', lines[0], lines.slice(1).join(' · ')];
        },
        check: function (v) {
          var bad = HEAD_KINDS.filter(function (k) { return !prefixOk(k, String(v[k] || '').trim().toUpperCase()); })[0];
          return bad ? (SLASH_KINDS[bad] ? IDS_SAID['bad-letter-prefix'] : IDS_SAID['bad-prefix']) : '';
        }
      }, function (v) {
        var steps = HEAD_KINDS.filter(function (k) { return String(v[k]).trim().toUpperCase() !== by[k].prefix; });
        function one(i) {
          if (i >= steps.length) return Promise.resolve('');
          var k = steps[i];
          return db.rpc('id_format_set', { p_kind: k, p_prefix: String(v[k]).trim().toUpperCase(), p_width: Number(by[k].width) || 2,
            p_next: Number(by[k].next) || 1, p_pattern: null }).then(function (r2) {
            if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.';
            var d = r2.data || {};
            if (d.error) return IDS_SAID[d.error === 'bad-prefix' && SLASH_KINDS[k] ? 'bad-letter-prefix' : d.error] || 'Not saved. Please try again.';
            return one(i + 1);
          });
        }
        return one(0).then(function (err) {
          if (!err) { ['prefixes', 'quoteno', 'docno', 'payno'].forEach(readLine); rowSay('prefixes')(steps.length ? 'Saved.' : 'No change.', 'ok'); }
          return err;
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('prefixes')('Could not load. Refresh the page.', 'err'); });
  }
  /* A document series' next reference as the database writes it
     (`doc_series_ref`): {portal}/{prefix}{YYMM}-{n}, counted a month. */
  function docWord(f, prefix, width) {
    var t = window.ADspaceClock.today(), n = String(Math.max(1, Number(f.next) || 1)), w = Number(width || f.width) || 4;
    while (n.length < w) n = '0' + n;
    return window.ADspaceWords.line.docSeries[f.kind] + ' ' + HEADS.portal + '/' + (prefix || f.prefix) + String(t).slice(2, 4) + String(t).slice(5, 7) + '-' + n;
  }
  var DOC_KINDS = ['doc_letter', 'doc_internal', 'doc_standard'];
  function openDocNo() {
    db.rpc('id_formats_list').then(function (r) {
      var by = {};
      seeHeads((r && r.data) || []);
      ((r && r.data) || []).forEach(function (f) { by[f.kind] = f; });
      if (r.error || !by.doc_letter) {
        rowSay('docno')(r.error && /function|schema cache/i.test(r.error.message) || !by.doc_letter ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      var fields = [];
      DOC_KINDS.forEach(function (k) {
        fields.push({ name: k + '_prefix', label: 'Prefix', head: window.ADspaceWords.line.docSeries[k], half: true, value: by[k].prefix || '', required: true });
        fields.push({ name: k + '_width', label: 'Digits', half: true, value: String(by[k].width || ''), required: true });
      });
      window.ADspaceConfirm.ask({
        title: 'Document numbers', go: 'Save', wait: true, fields: fields,
        /* One Next: preview, as every numbering sheet's: the first series'
           reference, the other two on the line under it. */
        preview: function (get) {
          var next = DOC_KINDS.map(function (k) {
            var p = String(get(k + '_prefix').value || '').trim().toUpperCase(), w = String(get(k + '_width').value || '').trim();
            return docWord(by[k], /^[A-Z]{1,6}$/.test(p) ? p : '', /^[3-6]$/.test(w) ? w : '');
          });
          return ['Next:', next[0], next.slice(1).join(' · ') + '. The count starts again each month.'];
        },
        check: function (v) {
          var bad = '';
          DOC_KINDS.some(function (k) {
            if (!/^[A-Za-z]{1,6}$/.test(String(v[k + '_prefix'] || '').trim())) { bad = IDS_SAID['bad-prefix']; return true; }
            if (!/^[3-6]$/.test(String(v[k + '_width'] || '').trim())) { bad = DOCNO_WIDTH; return true; }
            return false;
          });
          return bad;
        }
      }, function (v) {
        var steps = DOC_KINDS.filter(function (k) {
          return String(v[k + '_prefix']).trim().toUpperCase() !== by[k].prefix || Number(v[k + '_width']) !== Number(by[k].width);
        });
        function one(i) {
          if (i >= steps.length) return Promise.resolve('');
          var k = steps[i];
          return db.rpc('id_format_set', { p_kind: k, p_prefix: String(v[k + '_prefix']).trim().toUpperCase(), p_width: Number(v[k + '_width']),
            p_next: Number(by[k].next) || 1, p_pattern: null }).then(function (r2) {
            if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.';
            var d = r2.data || {};
            if (d.error) return d.error === 'bad-width' ? DOCNO_WIDTH : (IDS_SAID[d.error] || 'Not saved. Please try again.');
            return one(i + 1);
          });
        }
        return one(0).then(function (err) {
          if (!err) { readLine('docno'); rowSay('docno')(steps.length ? 'Saved.' : 'No change.', 'ok'); }
          return err;
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('docno')('Could not load. Refresh the page.', 'err'); });
  }
  var DOCNO_WIDTH = 'Enter a number of digits from 3 to 6.';
  /* A payment's next reference as the database writes it (`pos_ref_take`):
     {portal}/{prefix}{YYMM}-{n}, counted a month. */
  function payWord(f, prefix, width) {
    var t = window.ADspaceClock.today(), n = String(Math.max(1, Number(f.next) || 1)), w = Number(width || f.width) || 4;
    while (n.length < w) n = '0' + n;
    return HEADS.portal + '/' + (prefix || f.prefix) + String(t).slice(2, 4) + String(t).slice(5, 7) + '-' + n;
  }
  function openPayNo() {
    db.rpc('id_formats_list').then(function (r) {
      seeHeads((r && r.data) || []);
      var f = ((r && r.data) || []).filter(function (x) { return x.kind === 'payment'; })[0];
      if (r.error || !f) {
        rowSay('payno')(r.error && /function|schema cache/i.test(r.error.message) || !f ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      window.ADspaceConfirm.ask({
        title: 'Payment numbers', go: 'Save', wait: true,
        fields: [
          { name: 'prefix', label: 'Prefix', half: true, value: f.prefix || '', required: true },
          { name: 'width', label: 'Digits', half: true, value: String(f.width || ''), required: true }],
        preview: function (get) {
          var p = String(get('prefix').value || '').trim().toUpperCase(), w = String(get('width').value || '').trim();
          return ['Next:', payWord(f, /^[A-Z]{1,6}$/.test(p) ? p : '', /^[3-6]$/.test(w) ? w : ''), 'The count starts again each month.'];
        },
        check: function (v) {
          if (!/^[A-Za-z]{1,6}$/.test(String(v.prefix || '').trim())) return IDS_SAID['bad-prefix'];
          if (!/^[3-6]$/.test(String(v.width || '').trim())) return DOCNO_WIDTH;
          return '';
        }
      }, function (v) {
        var p = String(v.prefix).trim().toUpperCase(), w = Number(v.width);
        if (p === f.prefix && w === Number(f.width)) { rowSay('payno')('No change.', 'ok'); return Promise.resolve(''); }
        return db.rpc('id_format_set', { p_kind: 'payment', p_prefix: p, p_width: w, p_next: Number(f.next) || 1, p_pattern: null }).then(function (r2) {
          if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.';
          var d = r2.data || {};
          if (d.error) return d.error === 'bad-width' ? DOCNO_WIDTH : (IDS_SAID[d.error] || 'Not saved. Please try again.');
          readLine('payno');
          rowSay('payno')('Saved.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('payno')('Could not load. Refresh the page.', 'err'); });
  }
  /* Asset numbers: docs/rules/numbering.md. */
  function astSep(f) { return f.pattern === '' ? 'none' : 'hyphen'; }
  function astWord(f, prefix, width, next, sep) {
    var n = String(Math.max(1, Number(next || f.next) || 1)), w = Number(width || f.width) || 4;
    while (n.length < w) n = '0' + n;
    return (prefix || f.prefix) + ((sep || astSep(f)) === 'none' ? '' : '-') + n;
  }
  /* One sheet for both running counts: Asset numbers and Damage report
     numbers (release 2), each its own row. */
  function astLine(kind) {
    return db.rpc('id_formats_list').then(function (r) {
      if (r.error || !Array.isArray(r.data)) throw r.error || new Error(kind);
      var f = r.data.filter(function (x) { return x.kind === kind; })[0];
      return f ? 'Next ' + astWord(f) : '';
    });
  }
  function openAstNo(kind) {
    var row = kind === 'damage' ? 'dmgno' : 'astno', title = kind === 'damage' ? 'Damage report numbers' : 'Asset numbers';
    db.rpc('id_formats_list').then(function (r) {
      var f = ((r && r.data) || []).filter(function (x) { return x.kind === kind; })[0];
      if (r.error || !f) {
        rowSay(row)(r.error && /function|schema cache/i.test(r.error.message) || !f ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      window.ADspaceConfirm.ask({
        title: title, go: 'Save', wait: true,
        fields: [
          { name: 'prefix', label: 'Prefix', third: true, value: f.prefix || '', required: true },
          { name: 'width', label: 'Digits', third: true, value: String(f.width || ''), required: true },
          { name: 'next', label: 'Next number', third: true, value: String(f.next || 1), required: true },
          { name: 'sep', label: 'Separator', choices: [['hyphen', 'Hyphen'], ['none', 'None']], seg: true, value: astSep(f) }],
        preview: function (get) {
          var p = String(get('prefix').value || '').trim().toUpperCase(), w = String(get('width').value || '').trim(), n = String(get('next').value || '').trim();
          return ['Next:', astWord(f, /^[A-Z]{1,6}$/.test(p) ? p : '', /^[2-6]$/.test(w) ? w : '', /^[1-9]\d{0,8}$/.test(n) ? n : '', get('sep').value), ''];
        },
        check: function (v) {
          if (!/^[A-Za-z]{1,6}$/.test(String(v.prefix || '').trim())) return IDS_SAID['bad-prefix'];
          if (!/^[2-6]$/.test(String(v.width || '').trim())) return 'Enter 2 to 6 digits.';
          if (!/^[1-9]\d{0,8}$/.test(String(v.next || '').trim())) return IDS_SAID['bad-next'];
          return '';
        }
      }, function (v) {
        var p = String(v.prefix).trim().toUpperCase(), w = Number(v.width), n = Number(v.next), sep = v.sep === 'none' ? 'none' : 'hyphen';
        if (p === f.prefix && w === Number(f.width) && n === Number(f.next) && sep === astSep(f)) { rowSay(row)('No change.', 'ok'); return Promise.resolve(''); }
        return db.rpc('id_format_set', { p_kind: kind, p_prefix: p, p_width: w, p_next: n, p_pattern: sep }).then(function (r2) {
          if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.';
          var d = r2.data || {};
          if (d.error === 'bad-next' && d.top != null) return 'Enter a next number above ' + d.top + ', the highest in use.';
          if (d.error) return d.error === 'bad-width' ? 'Enter 2 to 6 digits.' : (IDS_SAID[d.error] || 'Not saved. Please try again.');
          readLine(row);
          rowSay(row)('Saved.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay(row)('Could not load. Refresh the page.', 'err'); });
  }
  /* The Bukku account payments at /pos/ go into: Bukku's bank and cash
     accounts, read through pay-create as the colleague. */
  var POSACCT_SAID = { denied: 'You do not have permission to change this. Please ask an admin.',
    'bukku-not-set-up': 'Bukku is not set up yet. Please contact an admin.', 'bukku-token': 'Bukku refused the connection. Please contact an admin.' };
  /* The ways to pay /pos/ offers: ticked as HitPay has them switched on. */
  var POSMETH = [['fpx', 'FPX'], ['duitnow', 'DuitNow QR'], ['card', 'Card and Apple Pay']];
  /* Payments (the Settings review R1, 2026-12-09): the account and the
     ways to pay, one sheet, each part saved by its own function as it
     changed. */
  function openPos() {
    var say = rowSay('posacct');
    Promise.all([window.ADspaceAPI.invokeFn('pay-create', { action: 'accounts' }), db.rpc('pos_account'), db.rpc('pos_methods')]).then(function (a) {
      var r = a[0], d = r.data || {}, cur = (a[1] && a[1].data) || {}, m = a[2] || {};
      if (r.error || d.error) { say(POSACCT_SAID[d.error] || r.why || 'Could not load. Refresh the page.', 'err'); return; }
      if (m.error) { say(/function|schema cache/i.test(m.error.message) ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err'); return; }
      var list = d.accounts || [], on = (m.data && m.data.methods) || [];
      /* No account chosen yet: the ways to pay save on their own, as their
         row did before it joined this one. */
      var methodsOnly = !cur.id;
      if (!list.length) { say('No bank or cash account is listed in Bukku.', 'err'); return; }
      var fail = function (r2) {
        return r2.error ? (/function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.')
          : (r2.data || {}).error ? (POSACCT_SAID[r2.data.error] || 'Not saved. Please try again.') : '';
      };
      window.ADspaceConfirm.ask({
        title: 'Payments', go: 'Save', wait: true,
        fields: [{ name: 'acct', head: 'Deposited to', label: 'Bukku account', value: String(cur.id || ''), required: !methodsOnly,
          choices: [['', 'Choose an account']].concat(list.map(function (x) { return [String(x.id), (x.code ? x.code + ' · ' : '') + x.name]; })) }]
          .concat(POSMETH.map(function (pm, i) { return { name: pm[0], head: i ? undefined : 'Payment methods', label: pm[1], tick: true, value: on.indexOf(pm[0]) >= 0 ? 'on' : '' }; })),
        check: function (v) {
          if (!v.acct && !methodsOnly) return 'Choose an account.';
          return POSMETH.some(function (pm) { return v[pm[0]]; }) ? '' : 'Choose at least one payment method.';
        }
      }, function (v) {
        var pick = list.filter(function (x) { return String(x.id) === String(v.acct); })[0] || { id: cur.id || '' };
        var meth = POSMETH.filter(function (pm) { return v[pm[0]]; }).map(function (pm) { return pm[0]; });
        var acctNew = Boolean(v.acct) && String(pick.id) !== String(cur.id || ''), methNew = meth.join() !== POSMETH.filter(function (pm) { return on.indexOf(pm[0]) >= 0; }).map(function (pm) { return pm[0]; }).join();
        if (!acctNew && !methNew) { say('No change.', 'mute'); return Promise.resolve(''); }
        return (acctNew ? db.rpc('pos_account_set', { p_id: pick.id, p_name: (pick.code ? pick.code + ' · ' : '') + pick.name }).then(fail) : Promise.resolve('')).then(function (e) {
          if (e || !methNew) return e;
          return db.rpc('pos_methods_set', { p_methods: meth }).then(fail);
        }).then(function (e) {
          if (!e) { readLine('posacct'); say('Saved.', 'ok'); }
          return e;
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    });
  }
  /* Document templates: js/doctpl.js, fetched on the first press. */
  function openDocTpl(btn) {
    var go = function () { window.ADspaceDocTpl.manage({ opener: btn, done: function () { readLine('doctpl'); } }); };
    if (window.ADspaceDocTpl) { go(); return; }
    if (window.ADspaceChrome && window.ADspaceChrome.need) window.ADspaceChrome.need(['doctpl']).then(go).catch(function () { rowSay('doctpl')('Could not load. Refresh the page.', 'err'); });
  }
  function openTripNo() {
    db.rpc('id_formats_list').then(function (r) {
      var f = ((r && r.data) || []).filter(function (x) { return x.kind === 'trip'; })[0];
      if (r.error || !f) {
        rowSay('tripno')(r.error && /function|schema cache/i.test(r.error.message) || !f ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      window.ADspaceConfirm.ask({
        title: 'Trip numbering', go: 'Save', wait: true,
        fields: [
          { name: 'prefix', label: 'Prefix', half: true, value: f.prefix || '', required: true },
          { name: 'width', label: 'Digits', half: true, value: String(f.width || ''), required: true }],
        /* The next trip's number (this month's count and one; F2,
           2026-11-26), read again as Prefix or Digits is typed, the whole
           row's width under both (2026-11-25). */
        preview: function (get) {
          var p = String(get('prefix').value || '').trim().toUpperCase(), w = String(get('width').value || '').trim();
          return ['Next:', tripWord({ prefix: /^[A-Z]{1,6}$/.test(p) ? p : f.prefix, width: /^[2-6]$/.test(w) ? w : f.width }, f.next),
            'The count starts again each month.'];
        },
        check: function (v) {
          if (!/^[A-Za-z]{1,6}$/.test(String(v.prefix || '').trim())) return IDS_SAID['bad-prefix'];
          if (!/^[2-6]$/.test(String(v.width || '').trim())) return IDS_SAID['bad-width'];
          return '';
        }
      }, function (v) {
        var p = String(v.prefix).trim().toUpperCase(), w = Number(v.width);
        if (p === f.prefix && w === Number(f.width)) { rowSay('tripno')('No change.', 'ok'); return Promise.resolve(''); }
        return db.rpc('id_format_set', { p_kind: 'trip', p_prefix: p, p_width: w, p_next: Number(f.next) || 1, p_pattern: null }).then(function (r2) {
          if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message;
          var d = r2.data || {};
          if (d.error) return IDS_SAID[d.error] || 'Not saved. Please try again.';
          readLine('tripno');
          rowSay('tripno')('Saved.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('tripno')('Could not load. Refresh the page.', 'err'); });
  }
  function openIds() {
    db.rpc('id_formats_list').then(function (r) {
      var list = (r && r.data) || [];
      if (r.error || !Array.isArray(list) || !list.length) {
        rowSay('ids')(r.error && /function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : 'Could not load. Refresh the page.', 'err');
        return;
      }
      var by = {};
      list.forEach(function (f) { by[f.kind] = f; });
      var fields = [];
      [['creator', 'Creator ID'], ['campaign', 'Campaign ID']].forEach(function (k) {
        var f = by[k[0]] || {};
        fields.push({ name: k[0] + '_prefix', label: 'Prefix', head: k[1], third: true, value: f.prefix || '', required: true });
        fields.push({ name: k[0] + '_width', label: 'Digits', third: true, value: String(f.width || ''), required: true });
        /* Each part's example beside it (the Settings review, 2026-11-26):
           the ID its next record takes, as stored. */
        fields.push({ name: k[0] + '_next', label: 'Next number', third: true, value: String(f.next || ''), required: true });
        fields[fields.length - 3].head = k[1] + ' · Next ' + (f.prefix ? idNext(f) : '');
      });
      fields.push({ name: 'job', label: 'Format', head: 'Job reference', value: (by.job || {}).pattern || '', required: true });
      /* A creator's payment details reference (2026-11-08): its Creator ID
         and a run of n for the number, held on the creator's row. */
      var payPat = (by.creator || {}).pattern || '{creator}/R{nnn}';
      fields.push({ name: 'payref', label: 'Format', head: 'Payment details reference', value: payPat, required: true });
      /* The IDs typed, as a booking's reference and a creator's first
         payment details read them, the whole row's width under the
         figures, read again at every key (2026-11-25). */
      var typed = function (get, k) {
        var f = by[k] || {}, p = String(get(k + '_prefix').value || '').trim().toUpperCase(), w = String(get(k + '_width').value || '').trim(),
          n = String(get(k + '_next').value || '').trim();
        return idNext({ prefix: /^[A-Z]{1,6}$/.test(p) ? p : f.prefix, width: /^[2-6]$/.test(w) ? w : f.width, next: /^[1-9]\d{0,8}$/.test(n) ? n : f.next });
      };
      window.ADspaceConfirm.ask({
        title: 'Creator and campaign numbers', go: 'Save', wait: true, fields: fields,
        preview: function (get) {
          var cr = typed(get, 'creator'), job = String(get('job').value || '').trim() || (by.job || {}).pattern || '';
          /* One preview shape, as the trip numbers' (Next: and the token). */
          return ['Next:', job.replace('{creator}', cr).replace('{campaign}', typed(get, 'campaign')),
            'Creator ' + cr + ', campaign ' + typed(get, 'campaign') + ', first payment details ' + payRefOf(String(get('payref').value || '').trim() || payPat, cr, 1) + '.'];
        },
        check: function (v) {
          var bad = '';
          ['creator', 'campaign'].forEach(function (k) {
            if (bad) return;
            if (!/^[A-Za-z]{1,6}$/.test(String(v[k + '_prefix'] || '').trim())) bad = IDS_SAID['bad-prefix'];
            else if (!/^[2-6]$/.test(String(v[k + '_width'] || '').trim())) bad = IDS_SAID['bad-width'];
            else if (!/^[1-9]\d{0,8}$/.test(String(v[k + '_next'] || '').trim())) bad = IDS_SAID['bad-next'];
          });
          var j = String(v.job || '').trim();
          if (!bad && (j.length > 40 || j.indexOf('{creator}') < 0 || j.indexOf('{campaign}') < 0)) bad = IDS_SAID['bad-pattern'];
          var pr = String(v.payref || '').trim();
          if (!bad && (pr.length > 40 || pr.indexOf('{creator}') < 0 || !/\{n{1,6}\}/.test(pr))) bad = IDS_SAID['bad-request-pattern'];
          return bad;
        }
      }, function (v) {
        var steps = ['creator', 'campaign', 'job'].filter(function (k) {
          var f = by[k] || {};
          if (k === 'job') return String(v.job || '').trim() !== (f.pattern || '');
          return String(v[k + '_prefix']).trim().toUpperCase() !== f.prefix || Number(v[k + '_width']) !== Number(f.width) || Number(v[k + '_next']) !== Number(f.next) ||
            (k === 'creator' && String(v.payref || '').trim() !== (f.pattern || '{creator}/R{nnn}'));
        });
        function one(i) {
          if (i >= steps.length) return Promise.resolve('');
          var k = steps[i];
          return db.rpc('id_format_set', k === 'job'
            ? { p_kind: 'job', p_prefix: null, p_width: null, p_next: null, p_pattern: String(v.job || '').trim() }
            : { p_kind: k, p_prefix: String(v[k + '_prefix']).trim().toUpperCase(), p_width: Number(v[k + '_width']),
                p_next: Number(v[k + '_next']), p_pattern: k === 'creator' ? String(v.payref || '').trim() : null }).then(function (r2) {
            if (r2.error) return /function|schema cache/i.test(r2.error.message) ? window.ADspaceWords.line.notYet : r2.error.message;
            var d = r2.data || {};
            if (d.error === 'bad-next' && d.top != null) {
              return idNext({ prefix: String(v[k + '_prefix']).trim().toUpperCase(), width: Number(v[k + '_width']), next: d.top }) +
                ' is already used. Enter a next number above ' + d.top + '.';
            }
            if (d.error) {
              /* What saved before the refusal is said, and its line read again
                 (the overnight review, 2026-11-10). */
              var done = steps.slice(0, i).map(function (x) { return IDS_WORD[x]; });
              if (done.length) readLine('ids');
              return (IDS_SAID[d.error] || IDS_WORD[k] + ' not saved. Please try again.') + (done.length ? ' ' + done.join(' and ') + ' saved.' : '');
            }
            return one(i + 1);
          });
        }
        return one(0).then(function (e) {
          if (e) return e;
          readLine('ids');
          rowSay('ids')(steps.length ? 'Saved.' : 'No change.', 'ok');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
      });
    }).catch(function () { rowSay('ids')('Could not load. Refresh the page.', 'err'); });
  }

  /* ---- Public holidays (2026-10-14) ------------------------------------
     The days the office is closed: the front door draws them Closed and My
     Work marks them. Read for this year and the next in one request; the
     row says the next one, the sheet lists a year at a time. */
  var hol = { rows: null, err: null, year: null };
  var HOL_SAID = {
    taken: 'A holiday is already set on this date.', 'bad-name': 'Enter a name of 2 to 80 characters.',
    'bad-day': 'Choose a date from 14 Aug 2023 to 31 Dec 2099.', 'not-found': 'This holiday no longer exists.',
    denied: window.ADspaceWords.line.noSettings
  };
  function holSaid(r) {
    var e = r && (r.error || (r.data && r.data.error));
    if (!e) return '';
    if (e.message) return /function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message;
    return e === 'taken' && r.data.name ? r.data.name + ' is already set on this date.' : HOL_SAID[e] || 'Not saved.';
  }
  function holToday() { return window.ADspaceClock.today(); }
  function holDay(d, withDow) { return window.ADspaceClock.date(d, { weekday: Boolean(withDow) }); }
  function holMeta() {
    /* Its line's room is kept while the read is out, so nothing below moves
       when it arrives. */
    if (!hol.rows) return hol.err ? 'Could not load. Refresh the page.' : '\u00a0';
    var t = holToday(), next = hol.rows.filter(function (h) { return h.day >= t; })[0];
    return next ? 'Next ' + next.name + ', ' + holDay(next.day) : 'None ahead';
  }
  function holLine() { var meta = holMeta(); if (meta) fillLine('holidays', meta); }
  /* A holiday saved or deleted reaches My Work's calendar at once (2026-12-07). */
  function holChanged() { document.dispatchEvent(new CustomEvent('adspace-holidays')); }
  function readHol(done) {
    var y = Number(holToday().slice(0, 4));
    db.rpc('public_holidays_between', { p_from: y + '-01-01', p_to: (y + 1) + '-12-31' }).then(function (r) {
      if (r.error) throw r.error;
      hol.rows = r.data || []; hol.err = null;
    }).catch(function (e) { hol.rows = null; hol.err = e; }).then(function () { if (done) done(); });
  }
  function holSpan() {
    var y = Number(holToday().slice(0, 4));
    return ' min="' + y + '-01-01" max="' + (y + 1) + '-12-31"';
  }
  function holYears() {
    var y = Number(holToday().slice(0, 4)), out = [y, y + 1];
    (hol.rows || []).forEach(function (h) { var hy = Number(h.day.slice(0, 4)); if (out.indexOf(hy) < 0) out.push(hy); });
    return out.sort();
  }
  function paintHol() {
    var box = $('holList');
    if (!box) return;
    if (hol.err) {
      window.ADspaceState.failLine(box, 'Public holidays', (hol.err && hol.err.message) || '', function () { readHol(paintHol); });
      $('holYearRow').hidden = true;
      return;
    }
    if (!hol.rows) { window.ADspaceState.skeleton(box, 4); return; }
    var years = holYears();
    if (!hol.year || years.indexOf(hol.year) < 0) hol.year = years[0];
    var sel = $('holYear'), opts = years.map(function (y) { return '<option value="' + y + '"' + (y === hol.year ? ' selected' : '') + '>' + y + '</option>'; }).join('');
    if (sel.innerHTML !== opts) { sel.innerHTML = opts; if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan($('holYearRow')); }
    sel.value = String(hol.year);
    $('holYearRow').hidden = false;
    var t = holToday();
    var rows = hol.rows.filter(function (h) { return Number(h.day.slice(0, 4)) === hol.year; });
    /* One table, as Industries (revamp A, 2026-11-04): Date · Holiday · the
       pen; the pen opens its row in place, Delete among Cancel and Save;
       the last row adds one. */
    var body = rows.map(function (h) {
      if (h.day === hol.editing) {
        return '<div class="ind-row is-hol is-edit" data-day="' + esc(h.day) + '">' +
          '<input class="input input-sm" type="date" id="holEdDay" aria-label="Date"' + holSpan() + ' value="' + esc(h.day) + '">' +
          '<input class="input input-sm" id="holEdName" maxlength="80" aria-label="Holiday" value="' + esc(h.name) + '">' +
          '<span class="ind-acts"><button class="btn btn-danger btn-sm" type="button" data-h="delete" data-g="6" data-need="team.settings:manage">Delete</button>' +
            '<button class="btn btn-quiet btn-sm" type="button" data-h="cancel">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="button" data-h="save">Save</button></span></div>';
      }
      return '<div class="ind-row is-hol' + (h.day < t ? ' is-past' : '') + '" data-day="' + esc(h.day) + '">' +
        '<span class="ind-zh hol-date">' + esc(holDay(h.day, true)) + '</span>' +
        '<span class="ind-name">' + esc(h.name) + '</span>' +
        '<span class="ind-acts"><button class="iconbtn" type="button" data-h="edit" aria-label="Edit ' + esc(h.name) + '" title="Edit">' + PEN + '</button></span></div>';
    }).join('');
    var firstDay = String(hol.year) === t.slice(0, 4) ? t : hol.year + '-01-01';
    box.innerHTML = (rows.length ? '<div class="ind-row ind-head is-hol" aria-hidden="true"><span>Date</span><span>Holiday</span><span></span></div>' + body
        : '<div class="hol-none"></div>') +
      '<div class="ind-row is-hol ind-add">' +
        '<input class="input input-sm" type="date" id="holNewDay" aria-label="New holiday\'s date"' + holSpan() + ' value="' + esc(firstDay) + '">' +
        '<input class="input input-sm" id="holNewName" maxlength="80" placeholder="Deepavali" aria-label="New holiday">' +
        '<span class="ind-acts"><button class="btn btn-sm" type="button" data-h="add">' + PLUS + 'Add</button></span></div>';
    if (window.ADspaceDelReq) window.ADspaceDelReq.adapt(box);
    if (!rows.length) window.ADspaceState.emptyLine(box.querySelector('.hol-none'), 'No holidays.');
    if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan(box);
    if (hol.editing) { var f = $('holEdName'); if (f) f.focus(); }
  }
  /* A holiday saved from its row or the add row. */
  function holSave(was) {
    var dayF = $(was ? 'holEdDay' : 'holNewDay'), nameF = $(was ? 'holEdName' : 'holNewName');
    var day = String(dayF.value || ''), name = String(nameF.value || '').replace(/\s+/g, ' ').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) { holMsg('Choose a date.'); dayF.focus(); return; }
    /* The list reads this year and next: a day outside them would save and
       then be out of reach (the overnight review, 2026-11-10). */
    var y = Number(holToday().slice(0, 4));
    if (day < y + '-01-01' || day > (y + 1) + '-12-31') { holMsg('Choose a date in ' + y + ' or ' + (y + 1) + '.'); dayF.focus(); return; }
    if (!name) { holMsg('Enter the holiday\'s name.'); nameF.focus(); return; }
    var btn = $('holList').querySelector(was ? '.is-edit [data-h="save"]' : '[data-h="add"]');
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true;
    db.rpc('public_holiday_save', { p_day: day, p_name: name, p_was: was || null }).then(function (r) {
      var said = holSaid(r);
      if (said) { holMsg(said); if (btn) btn.disabled = false; nameF.focus(); return; }
      hol.year = Number(day.slice(0, 4)); hol.editing = null;
      readHol(function () {
        paintHol(); paint(); say(''); holMsg(was ? 'Saved.' : 'Added.', 'ok'); holChanged();
        if (!was) { var n = $('holNewName'); if (n) n.focus(); }
      });
    }).catch(function (e) { holMsg((e && e.message) || 'Not saved. Please try again.'); if (btn) btn.disabled = false; });
  }
  /* Shuts a list's ⋯ menus (`#depList`, `#taxList`). */
  function shutMenus(list, k) {
    Array.prototype.forEach.call(document.querySelectorAll(list + ' .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll(list + ' [data-' + k + '="menu"]'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function holMsg(text, tone) { var m = $('holMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function holDelete(h) {
    window.ADspaceConfirm.ask({ title: 'Delete this holiday?', body: h.name + ', ' + holDay(h.day) + ', will be deleted. This cannot be undone.', go: 'Delete', tone: 'danger', wait: true },
      function () {
        return db.rpc('public_holiday_delete', { p_day: h.day }).then(function (r) {
          var said = holSaid(r);
          if (said) return said;
          hol.editing = null;
          return new Promise(function (ok) { readHol(function () { paintHol(); paint(); holMsg('Deleted.', 'ok'); holChanged(); ok(''); }); });
        }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
      });
  }
  /* ---- Departments (2026-10-23) ------------------------------------------
     The team's departments (the user: "can add more departments?"): a
     colleague's department on Team, and the departments the quarter's
     department prize is worked out across. A department in the prize names
     its five criteria; one nobody is in can be deleted, one somebody is in
     set inactive (offered to nobody, out of the prize). */
  var dep = { rows: null, err: null };
  var DEP_SAID = {
    denied: window.ADspaceWords.line.noSettings, 'bad-name': 'Enter a name of 2 to 40 characters.',
    taken: 'A department with this name already exists.', 'criteria-needed': 'Enter all five criteria to include this department in the prize.',
    'bad-criteria': 'Enter all five criteria, each of 2 to 60 characters.', 'not-found': 'This department no longer exists.',
    'in-use': 'This department is still in use, so it cannot be deleted. Set it inactive instead.',
    'admin-only': 'This department has levels in Team › Access. Please ask an admin to delete it.'
  };
  function depSaid(r) {
    var d = r && r.data, e = r && (r.error || (d && d.error));
    if (!e) return '';
    if (e.message) return /function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message;
    if (e === 'in-use') return d.members ? plural(d.members, 'colleague is', 'colleagues are') + ' in this department. Move them first, or set it inactive.'
      : 'Performance records name this department. Set it inactive instead.';
    return DEP_SAID[e] || 'Not saved.';
  }
  function depMsg(text, tone) { var m = $('depMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function readDeps(done) {
    db.rpc('departments_list').then(function (r) {
      if (r.error || (r.data && r.data.error)) throw r.error || new Error(r.data.error);
      dep.rows = r.data || []; dep.err = null;
    }).catch(function (e) { dep.rows = null; dep.err = e; }).then(function () { if (done) done(); });
  }
  /* After a change the list is read again here, by the console's own copy
     (Team, Performance) and on the Settings row. */
  function depChanged(text) {
    return new Promise(function (ok) {
      readDeps(function () {
        paintDeps(); readLine('depts'); depMsg(text, 'ok');
        var A = window.ADspaceAdmin;
        if (A && A.deptsReload) A.deptsReload();
        ok('');
      });
    });
  }
  function paintDeps() {
    var box = $('depList');
    if (!box) return;
    if (dep.err) {
      window.ADspaceState.failLine(box, 'Departments', (dep.err && dep.err.message) || '', function () { readDeps(paintDeps); });
      return;
    }
    if (!dep.rows) { window.ADspaceState.skeleton(box, 3); return; }
    $('depCount').textContent = plural(dep.rows.length, 'department', 'departments');
    if (!dep.rows.length) { box.innerHTML = ''; window.ADspaceState.emptyLine(box, 'No departments.'); return; }
    /* One table, as Industries, Public holidays and Tax codes (the user,
       2026-11-10: "yes"): Department · Colleagues · Prize · Status, then the
       pen and a ⋯; the pen asks in a question, a department's five criteria
       being too many for its row. */
    box.innerHTML = '<div class="ind-row ind-head is-dep" aria-hidden="true"><span>Department</span><span>Colleagues</span><span>Prize</span><span>Status</span><span></span></div>' +
      dep.rows.map(function (d) {
        var n = d.members || 0;
        return '<div class="ind-row is-dep dep-row' + (d.active ? '' : ' is-past') + '" data-id="' + esc(d.id) + '">' +
          '<span class="ind-name dep-name">' + esc(d.name) + (d.ac_code ? '<span class="dep-code">' + esc(d.ac_code) + '</span>' : '') + '</span>' +
          '<span class="ind-n dep-n">' + n + '<span class="ind-unit"> ' + (n === 1 ? 'colleague' : 'colleagues') + (d.in_prize ? ' · In the department prize' : '') + '</span></span>' +
          '<span class="dep-prize">' + (d.in_prize ? 'Included' : '<span class="ind-none">—</span>') + '</span>' +
          /* The exception alone (the Settings review, 2026-11-26): an
             active department says nothing, an inactive one says so. */
          '<span class="dep-on">' + (d.active ? '' : '<span class="chip-state is-off">Inactive</span>') + '</span>' +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-d="edit" aria-label="Edit ' + esc(d.name) + '" title="Edit">' + PEN + '</button>' +
          '<span class="team-act"><button class="kmenu-btn" type="button" data-d="menu" aria-label="More actions for ' + esc(d.name) + '" aria-expanded="false">' +
            window.ADspaceIcons.glyph('more') + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu">' +
            '<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-d="active">' + (d.active ? 'Set inactive' : 'Set active') + '</button>' +
            /* Offered only where it would go through: nobody in it and no
               record naming it (`in_records`, TEAM2-15). */
            (n || d.in_records ? '' : '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-d="delete" data-need="team.settings:manage">Delete</button>') +
          '</div></span></span></div>';
      }).join('');
  }
  function depShut() { shutMenus('#depList', 'd'); }
  var CRIT_MAX = [25, 25, 20, 15, 15];
  function depAsk(d) {
    var crit = (d && d.criteria) || [];
    var fields = [{ name: 'name', label: 'Name', value: d ? d.name : '', placeholder: 'Sales', required: true },
      /* AutoCount HRMS's Department Code (2026-11-16): CRE, MKT, MGT. */
      { name: 'ac', label: 'AutoCount code', value: d ? d.ac_code || '' : '', placeholder: 'CRE', required: false },
      { name: 'prize', label: 'In the department prize', tick: true, value: d && d.in_prize ? 'on' : '' }];
    CRIT_MAX.forEach(function (mx, i) {
      fields.push({ name: 'c' + i, label: 'Criterion ' + (i + 1) + ', out of ' + mx, value: crit[i] || '', required: false,
        head: i === 0 ? 'Department prize criteria' : undefined,
        note: i === 0 ? 'Required to include the department in the prize.' : undefined });
    });
    window.ADspaceConfirm.ask({
      title: d ? 'Edit department' : 'Add department', go: 'Save', wait: true, fields: fields,
      check: function (v) {
        var named = CRIT_MAX.filter(function (x, i) { return String(v['c' + i] || '').trim(); }).length;
        if (v.prize === 'on' && named < 5) return DEP_SAID['criteria-needed'];
        if (named && named < 5) return 'Name all five criteria, or leave them all empty.';
        if (v.ac && !/^[A-Za-z0-9]{2,10}$/.test(String(v.ac).trim())) return 'Enter an AutoCount code of 2 to 10 letters or digits.';
        return '';
      }
    }, function (v) {
      var cr = CRIT_MAX.map(function (x, i) { return String(v['c' + i] || '').trim(); });
      return db.rpc('department_save', { p_id: d ? d.id : null, p_name: v.name, p_in_prize: v.prize === 'on',
        p_criteria: cr.every(function (c) { return !c; }) ? null : cr }).then(function (r) {
        var bad = depSaid(r);
        if (bad) return bad;
        var id = (r.data && r.data.id) || (d && d.id), code = String(v.ac || '').trim().toUpperCase();
        if (!id || code === String((d && d.ac_code) || '')) return depChanged('Saved.');
        return db.rpc('department_ac_code_set', { p_id: id, p_code: code || null }).then(function (x) {
          var e = x.error || (x.data && x.data.error);
          if (e) return e === 'taken' ? 'This AutoCount code is already used by another department.' : e === 'bad-code' ? 'Enter an AutoCount code of 2 to 10 letters or digits.'
            : (e.message && /function|schema cache/i.test(e.message)) ? window.ADspaceWords.line.notYet : 'Not saved.';
          return depChanged('Saved.');
        });
      }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
    });
  }
  function depActive(d) {
    db.rpc('department_set_active', { p_id: d.id, p_on: !d.active }).then(function (r) {
      var said = depSaid(r);
      if (said) { depMsg(said); return; }
      depChanged(d.active ? 'Department set inactive.' : 'Department set active.');
    }).catch(function (e) { depMsg((e && e.message) || 'Not saved.'); });
  }
  function depDelete(d) {
    window.ADspaceConfirm.ask({ title: 'Delete', body: d.name + ' will be deleted. This cannot be undone.', go: 'Delete', tone: 'danger', wait: true },
      function () {
        return db.rpc('department_delete', { p_id: d.id }).then(function (r) {
          return depSaid(r) || depChanged('Deleted.');
        }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
      });
  }
  function openDepts(opener) {
    if (!biz()) return;
    depMsg('');
    paintDeps();
    window.ADspaceSheet.show($('depSheet'), { opener: opener });
    readDeps(paintDeps);
  }
  var depWired = false;
  function wireDeps() {
    if (depWired || !$('depSheet')) return;
    depWired = true;
    $('depCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('depClose').addEventListener('click', function () { $('depCancel').click(); });
    $('depAdd').addEventListener('click', function () { depMsg(''); depAsk(null); });
    $('depList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-d]');
      if (!b) return;
      var row = b.closest('.dep-row'), id = row && row.getAttribute('data-id');
      var d = (dep.rows || []).filter(function (x) { return x.id === id; })[0];
      if (!d) return;
      var k = b.getAttribute('data-d');
      if (k === 'menu') {
        e.stopPropagation();
        var mn = row.querySelector('[data-menu]'), open = mn.hidden;
        depShut();
        mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(b, mn);
        return;
      }
      depShut(); depMsg('');
      if (k === 'edit') depAsk(d);
      if (k === 'active') depActive(d);
      if (k === 'delete') depDelete(d);
    });
  }

  /* ---- Sources (2026-12-07), Positions and Levels (2026-12-08) ---------
     Where a candidate or a lead came from (QR: "build sources"), and the
     positions and levels of the team (audit release 3): each a list of
     names, added, renamed, moved up or down, set inactive (offered to
     nobody, still naming its old records) and, once nothing holds it,
     deleted. One sheet serves every list. A source is its area's key; a
     position and a level are their id (`p_id`). */
  var SRC_AREA = {
    hiring: { title: 'Candidate sources', noun: 'source', unit: ['candidate', 'candidates'], col: 'Candidates', hint: 'Facebook', name: 40,
      fn: { list: 'sources_list', save: 'source_save', active: 'source_set_active', move: 'source_move', del: 'source_delete' } },
    clients: { title: 'Lead sources', noun: 'source', unit: ['client', 'clients'], col: 'Clients', hint: 'Google', name: 40,
      fn: { list: 'sources_list', save: 'source_save', active: 'source_set_active', move: 'source_move', del: 'source_delete' } },
    positions: { title: 'Positions', noun: 'position', unit: ['colleague', 'colleagues'], col: 'Colleagues', hint: 'Graphic Designer', name: 80, byId: true,
      fn: { list: 'positions_list', save: 'position_save', active: 'position_set_active', move: 'position_move', del: 'position_delete' } },
    levels: { title: 'Levels', noun: 'level', unit: ['colleague', 'colleagues'], col: 'Colleagues', hint: 'Senior', name: 40, byId: true,
      fn: { list: 'levels_list', save: 'level_save', active: 'level_set_active', move: 'level_move', del: 'level_delete' } }
  };
  var src = { area: 'hiring', rows: null, err: null };
  /* What a list's read and each act send: a source names its area. */
  function srcArgs(area, more) { return Object.assign(SRC_AREA[area].byId ? {} : { p_area: area }, more || {}); }
  function srcRowKey(x) { return SRC_AREA[src.area].byId ? x.id : x.key; }
  function srcWho(x) { return SRC_AREA[src.area].byId ? { p_id: x.id } : { p_key: x.key }; }
  /* How many a row holds, as its column counts them, and whether anything
     holds it at all (a removed colleague, a letter or a group of the
     access grid included), so Delete is offered only where it would go. */
  function srcUsed(x) { return SRC_AREA[src.area].byId ? (x.colleagues || 0) : (x.used || 0); }
  function srcHeld(x) { return src.area === 'positions' ? (x.held || 0) : src.area === 'levels' ? (x.groups || 0) : (x.used || 0); }
  function srcLine(area) {
    var ar = SRC_AREA[area];
    return db.rpc(ar.fn.list, srcArgs(area)).then(function (r) {
      if (r.error || !Array.isArray(r.data)) throw r.error || new Error(area);
      var on = r.data.filter(function (x) { return x.active; }).length, off = r.data.length - on;
      return parts([plural(on, ar.noun, ar.noun + 's')].concat(off ? [off + ' inactive'] : []));
    });
  }
  function srcSaid(r) {
    var d = r && r.data, e = r && (r.error || (d && d.error)), ar = SRC_AREA[src.area];
    if (!e) return '';
    if (e.message) return /function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message;
    if (e === 'in-use') {
      if (src.area === 'positions') return 'This position is used by a colleague, candidate or letter, so it cannot be deleted. Set it inactive instead.';
      if (src.area === 'levels') {
        return d.colleagues && !r.deleting ? plural(d.colleagues, 'colleague is', 'colleagues are') + ' at this level. Place them at another level in Team › Access first.'
          : 'Team › Access uses this level, so it cannot be deleted. Set it inactive instead.';
      }
      return plural(d.used || 0, ar.unit[0], ar.unit[1]) + ' came from this source, so it cannot be deleted. Set it inactive instead.';
    }
    if (e === 'denied' || e === 'admin-only') return ar.byId ? 'You do not have permission to change ' + ar.noun + 's. Please ask an admin.' : window.ADspaceWords.line.noSettings;
    if (e === 'bad-name') return 'Enter a name of 2 to ' + ar.name + ' characters.';
    if (e === 'taken') return 'A ' + ar.noun + ' with this name already exists.';
    if (e === 'not-found') return 'This ' + ar.noun + ' no longer exists. The latest list is now shown.';
    return 'Not saved.';
  }
  function srcMsg(text, tone) { var m = $('srcMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function readSrc(done) {
    db.rpc(SRC_AREA[src.area].fn.list, srcArgs(src.area)).then(function (r) {
      if (r.error || (r.data && r.data.error)) throw r.error || new Error(r.data.error);
      src.rows = r.data || []; src.err = null;
    }).catch(function (e) { src.rows = null; src.err = e; }).then(function () { if (done) done(); });
  }
  /* After a change: the sheet, its Settings row and the console's own copy
     (every picker and every name) read it again. */
  function srcChanged(text) {
    return new Promise(function (ok) {
      readSrc(function () {
        paintSrc(); readLine({ hiring: 'hirsources', clients: 'industries', levels: 'positions' }[src.area] || src.area); srcMsg(text, 'ok');
        var A = window.ADspaceAdmin;
        if (!SRC_AREA[src.area].byId && A && A.sourcesReload) A.sourcesReload();
        if (SRC_AREA[src.area].byId && A && A.jobListsReload) A.jobListsReload();
        ok('');
      });
    });
  }
  function paintSrc() {
    var box = $('srcList');
    if (!box) return;
    var ar = SRC_AREA[src.area];
    if (src.err) {
      window.ADspaceState.failLine(box, ar.title, (src.err && src.err.message) || '', function () { readSrc(paintSrc); });
      return;
    }
    if (!src.rows) { window.ADspaceState.skeleton(box, 4); return; }
    $('srcCount').textContent = plural(src.rows.length, ar.noun, ar.noun + 's');
    if (!src.rows.length) { box.innerHTML = ''; window.ADspaceState.emptyLine(box, 'No ' + ar.noun + 's.'); return; }
    var last = src.rows.length - 1;
    box.innerHTML = '<div class="ind-row ind-head is-src" aria-hidden="true"><span>' + esc(ar.noun.charAt(0).toUpperCase() + ar.noun.slice(1)) + '</span><span>' + esc(ar.col) + '</span><span>Status</span><span></span></div>' +
      src.rows.map(function (x, i) {
        var n = srcUsed(x);
        return '<div class="ind-row is-src src-row' + (x.active ? '' : ' is-past') + '" data-key="' + esc(srcRowKey(x)) + '">' +
          '<span class="ind-name src-name">' + esc(x.name) + '</span>' +
          '<span class="ind-n src-n">' + n + '<span class="ind-unit"> ' + (n === 1 ? ar.unit[0] : ar.unit[1]) + '</span></span>' +
          /* The exception alone, as Departments: an active row says nothing. */
          '<span class="src-on">' + (x.active ? '' : '<span class="chip-state is-off">Inactive</span>') + '</span>' +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-r="edit" aria-label="Edit ' + esc(x.name) + '" title="Edit">' + PEN + '</button>' +
          '<span class="team-act"><button class="kmenu-btn" type="button" data-r="menu" aria-label="More actions for ' + esc(x.name) + '" aria-expanded="false">' +
            window.ADspaceIcons.glyph('more') + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu">' +
            (i > 0 ? '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-r="up">Move up</button>' : '') +
            (i < last ? '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-r="down">Move down</button>' : '') +
            '<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-r="active">' + (x.active ? 'Set inactive' : 'Set active') + '</button>' +
            /* Offered only where it would go through: nothing holds it. */
            (srcHeld(x) ? '' : '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-r="delete"' + (ar.byId ? '' : ' data-need="team.settings:manage"') + '>Delete</button>') +
          '</div></span></span></div>';
      }).join('');
  }
  function srcShut() { shutMenus('#srcList', 'r'); }
  function srcAsk(x) {
    var ar = SRC_AREA[src.area];
    window.ADspaceConfirm.ask({
      title: (x ? 'Edit ' : 'Add ') + ar.noun, go: 'Save', wait: true,
      fields: [{ name: 'name', label: 'Name', value: x ? x.name : '', placeholder: ar.hint, required: true }]
    }, function (v) {
      var who = x ? srcWho(x) : (ar.byId ? { p_id: null } : { p_key: null });
      return db.rpc(ar.fn.save, srcArgs(src.area, Object.assign(who, { p_name: v.name }))).then(function (r) {
        return srcSaid(r) || srcChanged(x ? 'Saved.' : 'Added.');
      }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
    });
  }
  function srcDo(fn, args, said) {
    db.rpc(fn, srcArgs(src.area, args)).then(function (r) {
      var bad = srcSaid(r);
      if (bad) { srcMsg(bad); if (r.data && r.data.error === 'not-found') readSrc(paintSrc); return; }
      srcChanged(said);
    }).catch(function (e) { srcMsg((e && e.message) || 'Not saved.'); });
  }
  function srcDelete(x) {
    window.ADspaceConfirm.ask({ title: 'Delete', body: x.name + ' will be deleted. This cannot be undone.', go: 'Delete', tone: 'danger', wait: true },
      function () {
        return db.rpc(SRC_AREA[src.area].fn.del, srcArgs(src.area, srcWho(x))).then(function (r) {
          r.deleting = true;
          return srcSaid(r) || srcChanged('Deleted.');
        }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
      });
  }
  /* Two lists one row opens (the Settings review R1, 2026-12-09): a view
     strip heads the sheet, each tab one list; the row's name heads it. */
  var PAIRS = { clients: ['Industries and lead sources', [['industries', 'Industries'], ['clients', 'Lead sources']]],
    positions: ['Positions and levels', [['positions', 'Positions'], ['levels', 'Levels']]] };
  PAIRS.industries = PAIRS.clients; PAIRS.levels = PAIRS.positions;
  var pairBy = null;
  function pairStrip(host, area) {
    var p = PAIRS[area], box = $(host);
    if (!box) return;
    box.hidden = !p;
    box.innerHTML = p ? '<select class="select" id="' + host + 'Sel" data-seg data-strip aria-label="' + esc(p[0]) + '">' + p[1].map(function (x) {
      return '<option value="' + x[0] + '"' + (x[0] === area ? ' selected' : '') + '>' + esc(x[1]) + '</option>';
    }).join('') + '</select>' : '';
    var sel = $(host + 'Sel');
    if (!sel) return;
    if (window.ADspaceForm && window.ADspaceForm.segment) window.ADspaceForm.segment(sel);
    sel.addEventListener('change', function () {
      if (sel.value === 'industries') openInd(pairBy); else openSrc(sel.value, pairBy, host === 'srcPair');
    });
  }
  function openSrc(area, opener, same) {
    var ar = SRC_AREA[area];
    if (!ar || !(ar.byId ? admin() : biz())) return;
    if (src.area !== area) { src.area = area; src.rows = null; src.err = null; }
    $('srcHead').textContent = PAIRS[area] ? PAIRS[area][0] : ar.title;
    $('srcAdd').textContent = 'Add ' + ar.noun;
    srcMsg('');
    paintSrc();
    if (!same) { pairBy = opener; pairStrip('srcPair', area); window.ADspaceSheet.show($('srcSheet'), { opener: opener }); }
    readSrc(paintSrc);
  }
  var srcWired = false;
  function wireSrc() {
    if (srcWired || !$('srcSheet')) return;
    srcWired = true;
    $('srcCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('srcClose').addEventListener('click', function () { $('srcCancel').click(); });
    $('srcAdd').addEventListener('click', function () { srcMsg(''); srcAsk(null); });
    $('srcList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-r]');
      if (!b) return;
      var row = b.closest('.src-row'), key = row && row.getAttribute('data-key');
      var x = (src.rows || []).filter(function (y) { return srcRowKey(y) === key; })[0];
      if (!x) return;
      var k = b.getAttribute('data-r'), ar = SRC_AREA[src.area];
      if (k === 'menu') {
        e.stopPropagation();
        var mn = row.querySelector('[data-menu]'), open = mn.hidden;
        srcShut();
        mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(b, mn);
        return;
      }
      srcShut(); srcMsg('');
      if (k === 'edit') srcAsk(x);
      if (k === 'up' || k === 'down') srcDo(ar.fn.move, Object.assign(srcWho(x), { p_step: k === 'up' ? -1 : 1 }), 'Moved.');
      if (k === 'active') {
        var noun = ar.noun.charAt(0).toUpperCase() + ar.noun.slice(1);
        srcDo(ar.fn.active, Object.assign(srcWho(x), { p_on: !x.active }), noun + (x.active ? ' set inactive.' : ' set active.'));
      }
      if (k === 'delete') srcDelete(x);
    });
  }

  /* ---- Platforms (2026-12-08) -------------------------------------------
     The one list of platforms (audit release 5): an account, a post, a
     creator's booking and an advertising budget name a platform from it.
     Each a key the records hold, a name (中文 where it differs) and what
     it is used for; added, renamed, moved up or down, set inactive
     (offered to nobody, still naming its old records) and, once no record
     holds it, deleted. As Sources. */
  var plat = { rows: null, err: null };
  var PLAT_KIND = [['social', 'Social media'], ['ads', 'Advertising'], ['both', 'Both']];
  var PLAT_SAID = {
    denied: window.ADspaceWords.line.noSettings, 'bad-name': 'Enter a name of 40 characters at most.',
    'bad-name-zh': 'Enter a Chinese name of 40 characters at most.', 'bad-kind': 'Choose what the platform is used for.',
    taken: 'A platform with this name already exists.', 'not-found': 'This platform no longer exists. The latest list is now shown.',
    fixed: 'Other cannot be renamed or deleted. Only its Chinese name can be changed.'
  };
  function platSaid(r) {
    var d = r && r.data, e = r && (r.error || (d && d.error));
    if (!e) return '';
    if (e.message) return /function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message;
    if (e === 'in-use') return 'Used in ' + plural(d.used || 0, 'place', 'places') + ', so it cannot be deleted. Set it inactive instead.';
    return PLAT_SAID[e] || 'Not saved.';
  }
  function platMsg(text, tone) { var m = $('platMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function readPlat(done) {
    db.rpc('platforms_list').then(function (r) {
      if (r.error || !Array.isArray(r.data)) throw r.error || new Error((r.data && r.data.error) || 'platforms');
      plat.rows = r.data; plat.err = null;
    }).catch(function (e) { plat.rows = null; plat.err = e; }).then(function () { if (done) done(); });
  }
  /* After a change: the sheet, its Settings row and the page's one copy. */
  function platChanged(text) {
    return new Promise(function (ok) {
      readPlat(function () {
        paintPlat(); readLine('platforms'); platMsg(text, 'ok');
        window.ADspaceAPI.platforms(true).catch(function () {});
        ok('');
      });
    });
  }
  function platKindWord(x) { return x.social && x.ads ? 'Both' : x.ads ? 'Advertising' : 'Social media'; }
  function paintPlat() {
    var box = $('platList');
    if (!box) return;
    if (plat.err) {
      window.ADspaceState.failLine(box, 'Platforms', (plat.err && plat.err.message) || '', function () { readPlat(paintPlat); });
      return;
    }
    if (!plat.rows) { window.ADspaceState.skeleton(box, 4); return; }
    $('platCount').textContent = plural(plat.rows.length, 'platform', 'platforms');
    if (!plat.rows.length) { box.innerHTML = ''; window.ADspaceState.emptyLine(box, 'No platforms.'); return; }
    var last = plat.rows.length - 1;
    box.innerHTML = '<div class="ind-row ind-head is-plat" aria-hidden="true"><span>Platform</span><span>中文</span><span>Used for</span><span>Status</span><span></span></div>' +
      plat.rows.map(function (x, i) {
        return '<div class="ind-row is-plat plat-row' + (x.active ? '' : ' is-past') + '" data-key="' + esc(x.key) + '">' +
          '<span class="ind-name">' + esc(x.name) + '</span>' +
          '<span class="ind-zh">' + (x.name_zh ? esc(x.name_zh) : '<span class="ind-none">—</span>') + '</span>' +
          '<span class="plat-kind">' + esc(platKindWord(x)) + '</span>' +
          '<span class="src-on">' + (x.active ? '' : '<span class="chip-state is-off">Inactive</span>') + '</span>' +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-r="edit" aria-label="Edit ' + esc(x.name) + '" title="Edit">' + PEN + '</button>' +
          '<span class="team-act"><button class="kmenu-btn" type="button" data-r="menu" aria-label="More actions for ' + esc(x.name) + '" aria-expanded="false">' +
            window.ADspaceIcons.glyph('more') + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu">' +
            (i > 0 ? '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-r="up">Move up</button>' : '') +
            (i < last ? '<button class="kmenu-item" data-g="1" type="button" role="menuitem" data-r="down">Move down</button>' : '') +
            (x.key === 'other' ? '' : '<button class="kmenu-item" data-g="5" type="button" role="menuitem" data-r="active">' + (x.active ? 'Set inactive' : 'Set active') + '</button>') +
            /* Offered only where it would go through: no record holds it. */
            (x.used || x.key === 'other' ? '' : '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-r="delete" data-need="team.settings:manage">Delete</button>') +
          '</div></span></span></div>';
      }).join('');
  }
  function platShut() { shutMenus('#platList', 'r'); }
  function platAsk(x) {
    var kind = x ? (x.social && x.ads ? 'both' : x.ads ? 'ads' : 'social') : 'social';
    window.ADspaceConfirm.ask({
      title: x ? 'Edit platform' : 'Add platform', go: 'Save', wait: true,
      fields: [{ name: 'name', label: 'Name', value: x ? x.name : '', placeholder: 'Pinterest', required: true, half: true },
               { name: 'zh', label: 'Chinese name', value: x ? x.name_zh || '' : '', placeholder: 'Optional', required: false, half: true },
               { name: 'kind', label: 'Used for', choices: PLAT_KIND, value: kind }]
    }, function (v) {
      return db.rpc('platform_save', { p_key: x ? x.key : null, p_name: v.name, p_name_zh: v.zh || null, p_kind: v.kind }).then(function (r) {
        return platSaid(r) || platChanged(x ? 'Saved.' : 'Added.');
      }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
    });
  }
  function platDo(fn, args, said) {
    db.rpc(fn, args).then(function (r) {
      var bad = platSaid(r);
      if (bad) { platMsg(bad); if (r.data && r.data.error === 'not-found') readPlat(paintPlat); return; }
      platChanged(said);
    }).catch(function (e) { platMsg((e && e.message) || 'Not saved.'); });
  }
  function platDelete(x) {
    window.ADspaceConfirm.ask({ title: 'Delete', body: x.name + ' will be deleted. This cannot be undone.', go: 'Delete', tone: 'danger', wait: true },
      function () {
        return db.rpc('platform_delete', { p_key: x.key }).then(function (r) {
          return platSaid(r) || platChanged('Deleted.');
        }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
      });
  }
  function openPlat(opener) {
    if (!biz()) return;
    platMsg('');
    paintPlat();
    window.ADspaceSheet.show($('platSheet'), { opener: opener });
    readPlat(paintPlat);
  }
  var platWired = false;
  function wirePlat() {
    if (platWired || !$('platSheet')) return;
    platWired = true;
    $('platCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('platClose').addEventListener('click', function () { $('platCancel').click(); });
    $('platAdd').addEventListener('click', function () { platMsg(''); platAsk(null); });
    $('platList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-r]');
      if (!b) return;
      var row = b.closest('.plat-row'), key = row && row.getAttribute('data-key');
      var x = (plat.rows || []).filter(function (y) { return y.key === key; })[0];
      if (!x) return;
      var k = b.getAttribute('data-r');
      if (k === 'menu') {
        e.stopPropagation();
        var mn = row.querySelector('[data-menu]'), open = mn.hidden;
        platShut();
        mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(b, mn);
        return;
      }
      platShut(); platMsg('');
      if (k === 'edit') platAsk(x);
      if (k === 'up' || k === 'down') platDo('platform_move', { p_key: x.key, p_step: k === 'up' ? -1 : 1 }, 'Moved.');
      if (k === 'active') platDo('platform_set_active', { p_key: x.key, p_on: !x.active }, x.active ? 'Platform set inactive.' : 'Platform set active.');
      if (k === 'delete') platDelete(x);
    });
  }

  /* ---- Industries (2026-11-04) ------------------------------------------
     The industries a client is put in (the user, 2026-11-04: "can do a
     setting for industry?"): the console's pickers and the quotation
     website read this list. One table, A to Z with Other last (the user:
     "option 1 ... 3 or 4 columns": English, 中文, Clients, the pen): the
     pen turns its row into the two fields, a rename carrying onto every
     client holding the old name ("A"); Delete stands in that row only for
     an industry no client holds; the last row adds one. */
  var ind = { rows: null, err: null, editing: null };
  var IND_SAID = {
    denied: window.ADspaceWords.line.noSettings, 'bad-name': 'Enter a name of 2 to 40 characters.',
    'bad-name-zh': 'Enter a Chinese name of 40 characters at most.', taken: 'An industry with this name already exists.',
    'not-found': 'This industry no longer exists. The latest list is now shown.',
    fixed: 'Other cannot be renamed or deleted. Only its Chinese name can be changed.'
  };
  function indSaid(r) {
    var d = r && r.data, e = r && (r.error || (d && d.error));
    if (!e) return '';
    if (e.message) return /function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message;
    if (e === 'in-use') return (d.clients === 1 ? '1 client is in this industry. Move it' : plural(d.clients || 0, 'client', 'clients') + ' are in this industry. Move them') + ' to another industry first.';
    return IND_SAID[e] || (r && r.deleting ? 'Not deleted. Please try again.' : 'Not saved. Please try again.');
  }
  function indMsg(text, tone) { var m = $('indMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function readInd(done) {
    db.rpc('industries_list').then(function (r) {
      if (r.error || !Array.isArray(r.data)) throw r.error || new Error((r.data && r.data.error) || 'industries');
      ind.rows = r.data; ind.err = null;
    }).catch(function (e) { ind.rows = null; ind.err = e; }).then(function () { if (done) done(); });
  }
  function indChanged(text, focus) {
    ind.editing = null;
    readInd(function () {
      paintInd(); readLine('industries'); indMsg(text, 'ok');
      if (window.ADspaceCRM && window.ADspaceCRM.industriesReload) window.ADspaceCRM.industriesReload();
      var f = focus && $(focus); if (f) f.focus();
    });
  }
  function indOne(name) { return (ind.rows || []).filter(function (x) { return x.name === name; })[0]; }
  /* The figure alone under its Clients head; the word too where the heads
     leave (a phone). */
  function indCount(n) { return '<span class="ind-n">' + (n || 0) + '<span class="ind-unit"> ' + (n === 1 ? 'client' : 'clients') + '</span></span>'; }
  function paintInd() {
    var box = $('indList');
    if (!box) return;
    if (ind.err) {
      window.ADspaceState.failLine(box, 'Industries', (ind.err && ind.err.message) || '', function () { readInd(paintInd); });
      return;
    }
    if (!ind.rows) { window.ADspaceState.skeleton(box, 3); return; }
    $('indCount').textContent = plural(ind.rows.length, 'industry', 'industries');
    var rows = ind.rows.map(function (i) {
      if (i.name === ind.editing) {
        return '<div class="ind-row is-edit" data-name="' + esc(i.name) + '">' +
          /* Other keeps its name, the last choice everywhere (review 6). */
          (i.name === 'Other' ? '<span class="ind-name" id="indEdFixed">Other</span>'
            : '<input class="input input-sm" id="indEdName" maxlength="40" aria-label="Industry in English" value="' + esc(i.name) + '">') +
          '<input class="input input-sm" id="indEdZh" maxlength="40" aria-label="Industry in Chinese" value="' + esc(i.name_zh || '') + '">' +
          indCount(i.clients) +
          (i.clients ? '<p class="ind-note">Saving a new name will also change the industry of ' + esc(plural(i.clients, 'client', 'clients')) + '.</p>' : '') +
          '<span class="ind-acts">' +
            (i.clients || i.name === 'Other' ? '' : '<button class="btn btn-danger btn-sm" type="button" data-i="delete" data-g="6" data-need="team.settings:manage">Delete</button>') +
            '<button class="btn btn-quiet btn-sm" type="button" data-i="cancel">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="button" data-i="save">Save</button></span>' +
          '</div>';
      }
      return '<div class="ind-row" data-name="' + esc(i.name) + '">' +
        '<span class="ind-name">' + esc(i.name) + '</span>' +
        '<span class="ind-zh">' + (i.name_zh ? esc(i.name_zh) : '<span class="ind-none">—</span>') + '</span>' +
        indCount(i.clients) +
        '<span class="ind-acts"><button class="iconbtn" type="button" data-i="edit" aria-label="Edit ' + esc(i.name) + '" title="Edit">' + PEN + '</button></span></div>';
    }).join('');
    box.innerHTML = '<div class="ind-row ind-head" aria-hidden="true"><span>English</span><span>中文</span><span>Clients</span><span></span></div>' + rows +
      '<div class="ind-row ind-add">' +
        '<input class="input input-sm" id="indNewName" maxlength="40" placeholder="Hospitality" aria-label="New industry in English">' +
        '<input class="input input-sm" id="indNewZh" maxlength="40" placeholder="酒店业" aria-label="New industry in Chinese">' +
        '<span class="ind-acts"><button class="btn btn-sm" type="button" data-i="add">' + PLUS + 'Add</button></span></div>';
    if (window.ADspaceDelReq) window.ADspaceDelReq.adapt(box);
    if (ind.editing) { var f = $('indEdName') || $('indEdZh'); if (f) f.focus(); }
  }
  function indSave(was) {
    var nm = $(was ? 'indEdName' : 'indNewName'), zh = $(was ? 'indEdZh' : 'indNewZh');
    if (!nm) nm = zh;  // Other: its name stays, its Chinese name is changed
    var name = was === 'Other' ? 'Other' : (nm.value || '').replace(/\s+/g, ' ').trim();
    if (!name) { indMsg('Enter the industry\'s name.'); nm.focus(); return; }
    var btn = $('indList').querySelector(was ? '.is-edit [data-i="save"]' : '[data-i="add"]');
    // A second Enter while the first is saving is the same press (audit 2026-11-04, 6).
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true;
    var held = was ? indOne(was) : null;
    db.rpc('industry_save', { p_id: (held && held.id) || null, p_name: name, p_name_zh: (zh.value || '').trim() || null }).then(function (r) {
      var said = indSaid(r);
      if (said) { indMsg(said); if (btn) btn.disabled = false; nm.focus(); return; }
      var moved = r.data && r.data.clients;
      indChanged(!was ? 'Added.' : moved ? 'Saved. ' + plural(moved, 'client', 'clients') + ' updated.' : 'Saved.', was ? null : 'indNewName');
    }).catch(function (e) { indMsg((e && e.message) || 'Not saved. Please try again.'); if (btn) btn.disabled = false; });
  }
  function indDelete(i) {
    window.ADspaceConfirm.ask({ title: 'Delete', body: i.name + ' will be deleted from the list. This cannot be undone.', go: 'Delete', tone: 'danger', wait: true },
      function () {
        return db.rpc('industry_delete', { p_id: i.id }).then(function (r) {
          if (r) r.deleting = true;
          var said = indSaid(r);
          if (said) return said;
          indChanged('Deleted.');
          return '';
        }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
      });
  }
  function openInd(opener) {
    if (!biz()) return;
    indMsg(''); ind.editing = null;
    paintInd();
    pairBy = opener; pairStrip('indPair', 'industries');
    if ($('indHead')) $('indHead').textContent = PAIRS.industries[0];
    window.ADspaceSheet.show($('indSheet'), { opener: opener });
    readInd(paintInd);
  }
  var indWired = false;
  function wireInd() {
    if (indWired || !$('indSheet')) return;
    indWired = true;
    $('indCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('indClose').addEventListener('click', function () { $('indCancel').click(); });
    var list = $('indList');
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-i]');
      if (!b) return;
      var k = b.getAttribute('data-i'), row = b.closest('.ind-row'), name = row && row.getAttribute('data-name');
      if (k === 'add') { indMsg(''); indSave(null); return; }
      var i = indOne(name);
      if (!i) return;
      if (k === 'edit') { indMsg(''); ind.editing = i.name; paintInd(); }
      else if (k === 'cancel') { ind.editing = null; paintInd(); var p = list.querySelector('.ind-row[data-name="' + CSS.escape(i.name) + '"] [data-i="edit"]'); if (p) p.focus(); }
      else if (k === 'save') indSave(i.name);
      else if (k === 'delete') indDelete(i);
    });
    rowKeys(list, 'i', function (row) { indSave(row.classList.contains('ind-add') ? null : row.getAttribute('data-name')); });
  }

  /* A short table's keys (Industries, Public holidays): Enter saves the row
     it is typed in, Escape leaves an edit, both heard before the sheet's
     own capture. One copy (audit 2026-11-04, 9). */
  function rowKeys(list, attr, save) {
    window.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      var row = e.target.closest && list.contains(e.target) && e.target.closest('.ind-row');
      if (!row || e.target.tagName !== 'INPUT') return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save(row); }
      else if (e.key === 'Escape' && row.classList.contains('is-edit')) { e.preventDefault(); e.stopPropagation(); row.querySelector('[data-' + attr + '="cancel"]').click(); }
    }, true);
  }

  /* ---- Page availability (2026-10-29) ------------------------------------
     Upgrade mode a page at a time (the user, 2026-10-29: "Upgrade for
     /client page, Temporarily Unavailable for /admin, or selectively"):
     each page Available, Upgrade in progress or Temporarily unavailable,
     with its window and note; several set at once through Select. Every
     page is listed (EVERY PAGE AVAILABLE, 2026-11-21, the user: "makes all
     pages up, including the main page"): the system pages (the front door,
     the 404, namecards) under their own heading, which Select all never
     reaches; their own tick under it chooses them ("split under another
     select all"). */
  var pg = { rows: null, err: null, picking: false, picked: {} };
  var PG_GROUPS = [['Team', ['admin', 'pos', 'scan']], ['Clients', ['client', 'review', 'script', 'details', 'feedback', 'sign']],
    ['Creators', ['creators', 'creator']], ['Public', ['quote', 'supplier', 'verify', 'careers']], ['Other pages', ['home', 'notfound', 'card']]];
  var PG_SYS = { home: '/', notfound: 'Page not found', card: '/card/' };
  /* A page of a module switched off is not listed (MODULES, part B). */
  var PG_MOD = { client: 'clients', details: 'clients', feedback: 'clients', review: 'review', script: 'scripts', creators: 'campaigns',
    creator: 'campaigns', quote: 'services', supplier: 'suppliers', verify: 'register', careers: 'hiring', pos: 'clients', sign: 'register' };
  function pgMain() { return (pg.rows || []).filter(function (p) { return !PG_SYS[p.key]; }); }
  function pgSys() { return (pg.rows || []).filter(function (p) { return PG_SYS[p.key]; }); }
  var PG_WORD = { upgrade: 'Upgrade in progress', paused: 'Temporarily unavailable' };
  var PG_SAID = { denied: 'You do not have permission to change page availability. Please ask an admin.', 'bad-window': window.ADspaceWords.line.badWindow,
    'bad-page': 'Choose a page.', 'bad-kind': 'Choose the availability.' };
  function pgMsg(text, tone) { var m = $('pgMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function readPg() {
    return db.rpc('page_states_all').then(function (r) {
      if (r.error || (r.data && r.data.error)) throw r.error || new Error(PG_SAID[r.data.error] || r.data.error);
      var A = window.ADspaceAdmin;
      pg.rows = (r.data || []).filter(function (p) { return !PG_MOD[p.key] || !(A && A.moduleOn) || A.moduleOn(PG_MOD[p.key]); }); pg.err = null;
      return pg.rows;
    });
  }
  function pgOf(k) { return (pg.rows || []).filter(function (p) { return p.key === k; })[0]; }
  function pgName(k) { var p = pgOf(k); return p ? p.name : k; }
  function pgState(p) {
    if (!p.set) return ['is-ok', 'Available', ''];
    /* A date and a time each hold together, the line breaking only between
       them (the user's phone, 2026-11-21: "22 / Nov 2026", "6:00 / am"). */
    var due = function (v, o) {
      return String(window.ADspaceClock.due(v, o)).split(', ').map(function (x) { return x.replace(/ /g, '\u00a0'); }).join(', ');
    };
    var w = p.on ? (p.ends_at ? 'Until ' + due(p.ends_at, { space: true }) : 'No end set')
      : 'From ' + due(p.starts_at, { space: true }) + (p.ends_at ? ' to ' + due(p.ends_at, { space: true }) : '');
    return [p.kind === 'paused' ? 'is-off' : 'is-warn', PG_WORD[p.kind] || PG_WORD.upgrade, w];
  }
  /* How many pages are unavailable now and how many are set for later. */
  /* With the noun (the Settings row: 2 pages unavailable) or after a count
     that already names it (the sheet's foot: 10 pages · 2 unavailable). */
  function pgCounts(rows, bare) {
    var now = rows.filter(function (p) { return p.set && p.on; }).length,
        later = rows.filter(function (p) { return p.set && !p.on; }).length;
    return [now ? (bare ? now : plural(now, 'page', 'pages')) + ' unavailable' : '', later ? later + ' scheduled' : ''].filter(Boolean);
  }
  function pgFoot() {
    var n = Object.keys(pg.picked).length, counts = pgCounts(pg.rows || [], true);
    /* While several are chosen the count is the tick for all ten (DESIGN.md
       §4 Several records at once; 2026-10-29, audit SET-1). */
    var all = (pg.rows || []).length, main = pgMain(), sys = pgSys();
    var nMain = main.filter(function (p) { return pg.picked[p.key]; }).length, nSys = sys.filter(function (p) { return pg.picked[p.key]; }).length;
    $('pgCount').hidden = !!pg.picking;
    $('pgCount').textContent = pg.picking ? '' : pg.rows ? [plural(all, 'page', 'pages')].concat(counts).join(' · ') : '';
    $('pgAllLine').hidden = !pg.picking;
    $('pgAllCount').textContent = n + ' selected';
    /* Select all ticks the pages; the system pages have their own. */
    $('pgAll').checked = !!main.length && nMain === main.length;
    $('pgAll').indeterminate = nMain > 0 && nMain < main.length;
    var st2 = $('pgSysAll');
    if (st2) { st2.checked = !!sys.length && nSys === sys.length; st2.indeterminate = nSys > 0 && nSys < sys.length; }
    $('pgSelect').textContent = pg.picking ? 'Done' : 'Select';
    $('pgSelect').hidden = !pg.rows;
    // Set availability is drawn once a page is ticked, never greyed (MENU-12).
    $('pgSetMany').hidden = !pg.picking || !n;
  }
  function paintPg() {
    var box = $('pgList');
    if (!box) return;
    if (pg.err) { window.ADspaceState.failLine(box, 'Page availability', (pg.err && pg.err.message) || '', function () { readPg().then(paintPg, function (e) { pg.err = e; paintPg(); }); }); return; }
    if (!pg.rows) { window.ADspaceState.skeleton(box, 4); return; }
    pgFoot();
    box.innerHTML = PG_GROUPS.map(function (g) {
      var sys = g[1][0] === 'home';
      return (sys && pg.picking ? '<h4 class="fsec-h pg-grp"><label class="pg-sysall"><input type="checkbox" id="pgSysAll"> ' + esc(g[0]) + '</label></h4>'
        : '<h4 class="fsec-h pg-grp">' + esc(g[0]) + '</h4>') + g[1].map(function (k) {
        var p = pgOf(k);
        if (!p) return '';
        var st = pgState(p);
        /* While several are chosen the whole row is the tick's label, so a
           press anywhere on it ticks it (2026-10-29). */
        var tag = pg.picking ? 'label' : 'div';
        return '<' + tag + ' class="dtrow pg-row' + (pg.picking ? ' is-picking' : '') + '" data-key="' + esc(k) + '">' +
          '<span class="dtrow-name">' + (pg.picking ? '<input type="checkbox" class="pg-tick" aria-label="' + esc(p.name) + '"' + (pg.picked[k] ? ' checked' : '') + '>' : '') +
            '<b>' + esc(p.name) + '</b><small' + (k === 'notfound' ? '' : ' class="mono"') + '>' + esc(PG_SYS[k] || '/' + k + '/') + '</small></span>' +
          '<span class="pg-state"><span class="chip-state ' + st[0] + '">' + esc(st[1]) + '</span>' + (st[2] ? '<small>' + esc(st[2]) + '</small>' : '') + '</span>' +
          /* The pen alone, as every short table in Settings (revamp D). */
          (pg.picking ? '' : '<span class="hol-acts"><button class="iconbtn" type="button" data-p="edit" aria-label="Edit ' + esc(p.name) + '" title="Edit">' + PEN + '</button></span>') +
          '</' + tag + '>';
      }).join('');
    }).join('');
    /* The system pages' own tick is drawn with the list: its state after. */
    if (pg.picking) pgFoot();
  }
  function openPages(opener) {
    pgMsg(''); pg.picking = false; pg.picked = {};
    paintPg();
    window.ADspaceSheet.show($('pgSheet'), { opener: opener });
    readPg().then(paintPg, function (e) { pg.err = e; paintPg(); });
  }
  /* What setting the page does, said under the choice. */
  function pgNote(keys) {
    if (keys.indexOf('quote') >= 0) return 'No new quotations can be requested during this period. Quotation links already sent remain open while the Quotation portal is unavailable.';
    if (keys.indexOf('admin') >= 0) return 'Admins continue to work under a notice bar; every other colleague sees the notice page.';
    return 'Visitors see the notice page in its place. Nothing on the page is changed.';
  }
  function pgDay(iso) { return iso ? window.ADspaceClock.day(iso) : ''; }
  function pgTime(iso) {
    if (!iso) return '';
    var p = window.ADspaceClock.parts(iso);
    return (p.h < 10 ? '0' : '') + p.h + ':' + (p.mi < 10 ? '0' : '') + p.mi;
  }
  function pgArgs(p) {
    return { p_pages: [p.key], p_kind: p.set ? p.kind : 'none', p_note: p.note || null, p_note_zh: p.note_zh || null,
      p_starts: p.set && !p.on ? p.starts_at : null, p_ends: p.set ? p.ends_at : null, p_whatsapp: !!p.whatsapp };
  }
  function pgSave(args, then) {
    return db.rpc('page_set', args).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw new Error(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message) : PG_SAID[d.error] || d.error);
      pg.rows = d.pages || pg.rows;
      if (bridge.upgradeRead) bridge.upgradeRead();
      return then ? then() : null;
    });
  }
  function pgAsk(keys, opener) {
    var one = keys.length === 1 ? pgOf(keys[0]) : null;
    var today = pgDay(new Date().toISOString());
    /* The question opens on Upgrading, never Available: a window typed
       under Available saved nothing (the user, 2026-11-20). Pages that
       already share a set state open on it, their window kept where it is
       one window. */
    var rows = keys.map(pgOf).filter(Boolean);
    var same = rows.length && rows.every(function (p) {
      var a = rows[0];
      return p.set && p.kind === a.kind && p.starts_at === a.starts_at && p.ends_at === a.ends_at &&
        (p.note || '') === (a.note || '') && (p.note_zh || '') === (a.note_zh || '') && !!p.whatsapp === !!a.whatsapp;
    });
    var shared = rows.length && rows[0].set && rows.every(function (p) { return p.set && p.kind === rows[0].kind; }) ? rows[0].kind : '';
    var cur = same ? rows[0] : null;
    /* Several pages, set, with times or notes of their own (2026-11-20): a
       date or note left empty keeps each page's own; only what is typed is
       laid over every page, so a note added never takes an end away. */
    var mixed = rows.length > 1 && !same && rows.some(function (p) { return p.set; });
    var allWa = rows.length && rows.every(function (p) { return p.whatsapp; }) ? 'on' : '';
    var WINDOW = ['sday', 'stime', 'eday', 'etime', 'note', 'note_zh'], held = null;
    window.ADspaceConfirm.ask({
      title: one ? one.name : 'Set availability · ' + plural(keys.length, 'page', 'pages'), go: 'Save', wait: true,
      fields: [{ name: 'kind', label: 'Availability', seg: true, value: shared || 'upgrade', note: pgNote(keys),
                 choices: [['none', 'Available'], ['upgrade', 'Upgrading'], ['paused', 'Unavailable']] },
               { name: 'sday', label: 'Starts', type: 'date', min: today, required: false, half: true, value: cur && !cur.on ? pgDay(cur.starts_at) : '' },
               { name: 'stime', label: 'Start time', type: 'time', required: false, half: true, hint: 'Optional', value: cur && !cur.on ? pgTime(cur.starts_at) : '' },
               { name: 'eday', label: 'Ends', type: 'date', min: today, required: false, half: true, value: cur ? pgDay(cur.ends_at) : '' },
               { name: 'etime', label: 'End time', type: 'time', required: false, half: true, hint: 'Optional', value: cur ? pgTime(cur.ends_at) : '' },
               { name: 'note', label: 'Note to visitors', placeholder: 'Optional', required: false, value: cur ? cur.note || '' : '' },
               { name: 'note_zh', label: '中文 note', placeholder: 'Optional', required: false, value: cur ? cur.note_zh || '' : '' },
               { line: mixed ? 'These pages have different times or notes. Leave a field empty to keep each page\'s current value.' : '' }]
        .concat(keys.length === 1 && keys[0] === 'admin' ? [] : [{ name: 'whatsapp', label: 'Show Chat on WhatsApp', tick: true, value: cur ? (cur.whatsapp ? 'on' : '') : mixed ? allWa : '' }]),
      /* Available holds no window: choosing it lays the window and notes
         aside, and choosing a state again brings them back. */
      change: function (name, fieldOf) {
        if (name !== 'kind') return;
        var none = fieldOf('kind').value === 'none';
        if (none === !!held) return;
        if (none) held = {};
        WINDOW.forEach(function (k) {
          var f = fieldOf(k); if (!f) return;
          if (none) { held[k] = f.value; f.value = ''; } else f.value = held[k] || '';
          f.dispatchEvent(new Event('change', { bubbles: true }));
        });
        if (!none) held = null;
      },
      check: function (v) {
        if (v.kind === 'none') return WINDOW.some(function (k) { return v[k]; }) ? 'Choose Upgrading or Unavailable to set a start, an end or a note.' : '';
        return bridge.upgradeWindow(v).bad;
      }
    }, function (v) {
      var w = bridge.upgradeWindow(v), was = keys.map(pgOf).filter(Boolean).map(pgArgs);
      var args = { p_pages: keys, p_kind: v.kind, p_note: v.kind === 'none' ? null : v.note || null, p_note_zh: v.kind === 'none' ? null : v.note_zh || null,
        p_starts: v.kind === 'none' ? null : w.starts, p_ends: v.kind === 'none' ? null : w.ends, p_whatsapp: v.kind !== 'none' && v.whatsapp === 'on' };
      /* Each page keeps what was left empty: its own start, end, notes and
         WhatsApp line (the tick untouched); pages left alike save together. */
      var calls = [args];
      if (mixed && v.kind !== 'none') {
        var byArgs = {};
        calls = [];
        rows.forEach(function (p) {
          var own = pgArgs(p), a = {
            p_kind: v.kind,
            p_starts: v.sday || v.stime ? w.starts : own.p_starts,
            p_ends: v.eday || v.etime ? w.ends : own.p_ends,
            p_note: v.note || own.p_note, p_note_zh: v.note_zh || own.p_note_zh,
            p_whatsapp: (v.whatsapp || '') === allWa ? own.p_whatsapp : v.whatsapp === 'on'
          };
          var k = JSON.stringify(a);
          if (!byArgs[k]) { byArgs[k] = a; a.p_pages = []; calls.push(a); }
          byArgs[k].p_pages.push(p.key);
        });
      }
      /* Every page's own window is checked before any is saved: a mixed
         change saves a group at a time, and a later group refused would
         leave the earlier ones changed unsaid (audit 2026-11-24). */
      var late = [];
      calls.forEach(function (a) {
        if (a.p_kind === 'none' || !a.p_ends) return;
        var from = Math.max(a.p_starts ? new Date(a.p_starts).getTime() : 0, Date.now());
        if (new Date(a.p_ends).getTime() <= from) late = late.concat(a.p_pages.map(pgName));
      });
      if (late.length) return Promise.resolve(window.ADspaceWords.line.badWindow.replace(/\.$/, ' for ' + late.join(', ') + '.'));
      var saved = [];
      return calls.reduce(function (pr, a) { return pr.then(function () { return pgSave(a).then(function () { saved = saved.concat(a.p_pages); }); }); }, Promise.resolve()).then(function () {
        pg.picking = false; pg.picked = {};
        paintPg();
        /* The Undo bar says Saved. where it happened; the message line
           would say it twice (the user's phone, 2026-11-21). */
        pgMsg('');
        fillLine('pages', null); if (READ.pages) READ.pages().then(function (t) { fillLine('pages', t); });
        bridge.undoHere('Saved.', function () {
          /* Every page is put back that can be, and those that cannot are
             named (the overnight review, 2026-11-10). */
          var left = [];
          was.reduce(function (pr, a) { return pr.then(function () { return pgSave(a).catch(function () { left = left.concat(a.p_pages.map(pgName)); }); }); }, Promise.resolve())
            .then(function () {
              paintPg();
              pgMsg(left.length ? 'The change to ' + left.join(', ') + ' could not be undone. Set ' + (left.length > 1 ? 'their' : 'its') + ' availability again.' : 'Undone.', left.length ? 'err' : 'ok');
              READ.pages().then(function (t) { fillLine('pages', t); });
            });
        }, $('pgMsg'));
        return '';
      }).catch(function (e) {
        var why = e.message || String(e);
        if (!saved.length) return why;
        /* Some groups saved before one was refused: the list shows them, and
           the line names which pages took the change and which did not. */
        paintPg();
        var left = keys.filter(function (k) { return saved.indexOf(k) < 0; });
        return saved.map(pgName).join(', ') + ' saved. ' + left.map(pgName).join(', ') + ' not saved. ' + why;
      });
    });
  }
  var pgWired = false;
  function wirePg() {
    if (pgWired || !$('pgSheet')) return;
    pgWired = true;
    $('pgCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('pgClose').addEventListener('click', function () { $('pgCancel').click(); });
    $('pgSelect').addEventListener('click', function () { pg.picking = !pg.picking; pg.picked = {}; pgMsg(''); paintPg(); });
    $('pgSetMany').addEventListener('click', function () { pgAsk(Object.keys(pg.picked), this); });
    $('pgAll').addEventListener('change', function () {
      var on = this.checked, was = pg.picked;
      pg.picked = {};
      pgSys().forEach(function (p) { if (was[p.key]) pg.picked[p.key] = true; });
      if (on) pgMain().forEach(function (p) { pg.picked[p.key] = true; });
      paintPg();
    });
    $('pgList').addEventListener('change', function (e) {
      if (e.target.id === 'pgSysAll') {
        var on = e.target.checked;
        pgSys().forEach(function (p) { if (on) pg.picked[p.key] = true; else delete pg.picked[p.key]; });
        paintPg();
        return;
      }
      var t = e.target.closest('.pg-tick'); if (!t) return;
      var k = t.closest('.pg-row').getAttribute('data-key');
      if (t.checked) pg.picked[k] = true; else delete pg.picked[k];
      pgFoot();
    });
    $('pgList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-p="edit"]'); if (!b) return;
      pgMsg(''); pgAsk([b.closest('.pg-row').getAttribute('data-key')], b);
    });
  }

  /* ---- Tax codes (2026-10-22) --------------------------------------------
     The codes a service line or a quotation line may carry: read from
     Bukku, so the letter and the Bukku invoice name the same code, or added
     by hand. Read from Bukku lists Bukku's codes to tick and keeps only the
     ticked ones offered; a code no line, quotation or letter names may be
     deleted, one that is named is set not offered. */
  var tax = { rows: null, err: null, mode: 'list', bukku: null, picked: {} };
  function taxMsg(text, tone) { var m = $('taxMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  var TAX_SAID = {
    denied: 'You do not have permission to change tax codes. Please ask an admin.',
    'bad-row': 'Enter a code of up to 30 letters, digits, spaces, dots or dashes, and a rate from 0 to 100.'
  };
  function taxRefusal(d) {
    if (d.error === 'in-use') {
      var c = d.codes || [];
      return c.join(', ') + (c.length === 1 ? ' is' : ' are') + ' used on a service line, a quotation or a letter, so ' +
        (c.length === 1 ? 'it cannot be deleted. Untick Offered on new service lines to stop offering it.' : 'they cannot be deleted. Untick Offered on new service lines to stop offering them.');
    }
    return TAX_SAID[d.error] || d.error;
  }
  function taxPct(r) { return String(Math.round(Number(r) * 100) / 100) + '%'; }
  function readTax(then) {
    window.ADspaceMoney.taxCodes(true).then(function (list) { tax.rows = list; tax.err = null; then(); })
      .catch(function (e) { tax.err = e; then(); });
  }
  function taxFoot() {
    var m = tax.mode, n = Object.keys(tax.picked).length;
    $('taxBukku').hidden = m !== 'list' || !window.ADspaceBukku;
    $('taxAdd').hidden = m !== 'list';
    $('taxCancel').textContent = m === 'pick' ? 'Cancel' : 'Close';
    $('taxKeep').hidden = m !== 'pick';
    $('taxKeep').textContent = 'Keep ' + n + (n === 1 ? ' code' : ' codes');
    $('taxKeep').disabled = m === 'pick' && !n;
    // Delete is drawn once a code is ticked, never greyed (MENU-12, MENU-13).
    $('taxDel').hidden = m !== 'select' || !n;
    $('taxHead').textContent = m === 'pick' ? 'Choose from Bukku' : 'Tax codes';
    var bar = $('taxBar');
    if (bar) {
      $('taxSelect').hidden = !(tax.rows && tax.rows.length);
      bar.hidden = m === 'pick';
      $('taxCount').textContent = m === 'select' ? n + ' selected'
        : (tax.rows ? tax.rows.length + (tax.rows.length === 1 ? ' code' : ' codes') + ' · ' + tax.rows.filter(function (t) { return t.active; }).length + ' offered' : '');
      $('taxSelect').textContent = m === 'select' ? 'Done' : 'Select';
    }
  }
  function paintTax() {
    var box = $('taxList');
    if (!box) return;
    taxFoot();
    if (tax.mode === 'pick') {
      var held = {};
      (tax.rows || []).forEach(function (t) { held[t.code] = t; });
      box.innerHTML = '<div class="tax-pick" role="group" aria-label="Bukku tax codes">' + tax.bukku.map(function (t) {
        var h = held[t.code];
        return '<label class="tickline"><input type="checkbox" value="' + esc(t.code) + '"' + (tax.picked[t.code] ? ' checked' : '') + '> <span><b>' +
          esc(t.code) + ' · ' + esc(taxPct(t.rate)) + '</b>' + (t.name || h ? '<small>' + esc([t.name, h ? (h.active ? 'Offered' : 'Not offered') : ''].filter(Boolean).join(' · ')) + '</small>' : '') + '</span></label>';
      }).join('') + '</div>';
      return;
    }
    if (!tax.rows) { window.ADspaceState.skeleton(box, 3); return; }
    if (!tax.rows.length) { box.innerHTML = ''; window.ADspaceState.emptyLine(box, 'No tax codes.'); return; }
    var picking = tax.mode === 'select';
    /* One table, as Industries (revamp B, 2026-11-04): Code · Rate · Name ·
       Offered, then the pen and a ⋯ holding Delete; Select puts a tick at
       the row's end in their place. */
    box.innerHTML = '<div class="ind-row ind-head is-tax" aria-hidden="true"><span>Code</span><span>Rate</span><span>Name</span><span>Offered</span><span></span></div>' +
      tax.rows.map(function (t) {
        var cells = '<span class="ind-name tax-code">' + esc(t.code) + '</span><span class="tax-rate">' + esc(taxPct(t.rate)) + '</span>' +
          '<span class="ind-zh tax-name">' + (t.name ? esc(t.name) : '<span class="ind-none">—</span>') + '</span>' +
          '<span class="tax-on"><span class="chip-state ' + (t.active ? 'is-ok' : 'is-off') + '">' + (t.active ? 'Offered' : 'Not offered') + '</span></span>';
        if (picking) {
          return '<label class="ind-row is-tax tax-row is-picking' + (t.active ? '' : ' is-past') + '" data-code="' + esc(t.code) + '">' + cells +
            '<span class="ind-acts"><input type="checkbox" value="' + esc(t.code) + '"' + (tax.picked[t.code] ? ' checked' : '') + ' aria-label="Select ' + esc(t.code) + '"></span></label>';
        }
        return '<div class="ind-row is-tax tax-row' + (t.active ? '' : ' is-past') + '" data-code="' + esc(t.code) + '">' + cells +
          '<span class="ind-acts"><button class="iconbtn" type="button" data-t="edit" aria-label="Edit ' + esc(t.code) + '" title="Edit">' + PEN + '</button>' +
          '<span class="team-act"><button class="kmenu-btn" type="button" data-t="menu" aria-label="More actions for ' + esc(t.code) + '" aria-expanded="false">' +
            window.ADspaceIcons.glyph('more') + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu"><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-t="delete" data-need="team.settings:manage">Delete</button></div></span></span></div>';
      }).join('');
  }
  function taxShut() { shutMenus('#taxList', 't'); }
  function taxSet(mode) { tax.mode = mode; tax.picked = {}; paintTax(); }
  function taxSave(rows, replace, done) {
    return db.rpc('tax_codes_save', { p_rows: rows, p_replace: Boolean(replace) }).then(function (r) {
      var d = r.data || {};
      if (r.error) return /could not find|does not exist|schema cache/i.test(r.error.message || '') ? window.ADspaceWords.line.notYet : (r.error.message || 'Not saved.');
      if (d.error) return taxRefusal(d);
      tax.rows = d.codes || [];
      paintTax(); readLine('taxcodes');
      if (done) done();
      return '';
    }).catch(function (e) { return (e && e.message) || 'Not saved.'; });
  }
  function taxDelete(codes) {
    var one = codes.length === 1;
    window.ADspaceConfirm.ask({
      title: one ? 'Delete ' + codes[0] + '?' : 'Delete ' + codes.length + ' tax codes?',
      body: (one ? codes[0] : codes.join(', ')) + ' will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true,
      field: one ? null : { name: 'n', label: 'Type ' + codes.length + ' to confirm', match: String(codes.length),
        need: 'Type ' + codes.length + ' to confirm.', mismatch: 'Type ' + codes.length + ' to confirm.' }
    }, function () {
      return db.rpc('tax_codes_delete', { p_codes: codes }).then(function (r) {
        var d = r.data || {};
        if (r.error) return /could not find|does not exist|schema cache/i.test(r.error.message || '') ? window.ADspaceWords.line.notYet : (r.error.message || 'Not deleted. Please try again.');
        if (d.error) return taxRefusal(d);
        tax.rows = d.codes || [];
        tax.mode = 'list'; tax.picked = {};
        paintTax(); readLine('taxcodes');
        taxMsg('Deleted.', 'ok');
        return '';
      }).catch(function (e) { return (e && e.message) || 'Not deleted. Please try again.'; });
    });
  }
  function taxAsk(t) {
    window.ADspaceConfirm.ask({
      title: t ? 'Edit ' + t.code : 'Add tax code', go: 'Save', wait: true,
      fields: [t ? null : { name: 'code', label: 'Code', placeholder: 'SV8', required: true },
        { name: 'rate', label: 'Rate (%)', value: t ? String(t.rate) : '', placeholder: '8', required: true },
        { name: 'name', label: 'Name', value: t ? t.name : '', placeholder: 'Service tax 8%' },
        { name: 'active', label: 'Offered on new service lines', tick: true, value: !t || t.active ? 'on' : '' }].filter(Boolean),
      check: function (v) {
        if (!t && !/^[A-Za-z0-9._ -]{1,30}$/.test(String(v.code || '').trim())) return TAX_SAID['bad-row'];
        if (String(v.name || '').trim().length > 80) return 'Enter a name of up to 80 characters.';
        return /^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(String(v.rate || '').trim()) && Number(v.rate) <= 100 ? '' : 'A rate is 0 to 100, to two decimals.';
      }
    }, function (v) {
      return taxSave([{ code: t ? t.code : String(v.code || '').trim(), name: String(v.name || '').trim(), rate: String(v.rate).trim(), active: v.active === 'on' }], false,
        function () { taxMsg('Saved.', 'ok'); });
    });
  }
  function taxBukku(btn) {
    if (!window.ADspaceBukku || !window.ADspaceBukku.taxes) return;
    taxMsg('');
    btn.disabled = true;
    window.ADspaceBukku.taxes().then(function (d) {
      btn.disabled = false;
      if (d.error) { taxMsg(d.error); return; }
      if (!(d.codes || []).length) { taxMsg('Bukku has no tax codes the portal can read.'); return; }
      tax.bukku = d.codes.slice().sort(function (a, b) { return (b.rate - a.rate) || (a.code < b.code ? -1 : 1); });
      tax.mode = 'pick'; tax.picked = {};
      (tax.rows || []).forEach(function (t) { if (t.active && tax.bukku.some(function (b) { return b.code === t.code; })) tax.picked[t.code] = true; });
      paintTax();
      $('taxSheet').querySelector('.sheet-body').scrollTop = 0;
    });
  }
  /* Only the codes ticked are kept as offered: a code ticked is added or
     updated from Bukku, one held and not ticked is set not offered, and
     one not held and not ticked is left out. */
  function taxKeep() {
    var held = {}, rows = [];
    (tax.rows || []).forEach(function (t) { held[t.code] = t; });
    tax.bukku.forEach(function (b) {
      if (tax.picked[b.code]) rows.push({ code: b.code, name: b.name || '', rate: String(b.rate), active: true, bukku_id: b.bukku_id });
      else if (held[b.code] && held[b.code].active) rows.push({ code: b.code, name: held[b.code].name || '', rate: String(held[b.code].rate), active: false });
    });
    var n = Object.keys(tax.picked).length;
    $('taxKeep').disabled = true;
    taxSave(rows, false).then(function (err) {
      $('taxKeep').disabled = false;
      if (err) { taxMsg(err); return; }
      tax.mode = 'list'; tax.picked = {};
      paintTax();
      taxMsg(n + (n === 1 ? ' code' : ' codes') + ' offered from Bukku.', 'ok');
    });
  }
  /* USAGE AND LIMITS (2026-11-18): the database against the plan, this
     month's use against last month's, and the files the last S3 report
     counted; read only. The admins are told on the 1st and when the
     database nears its plan (`usage_watch`). */
  function mb(b) { return (Math.round(Number(b || 0) / 1048576 * 10) / 10).toLocaleString('en-GB') + ' MB'; }
  function usd(n) { return Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function count(n) { return Number(n || 0).toLocaleString('en-GB'); }
  function openUsage(opener) {
    var host = $('useBody');
    $('useCancel').onclick = function () { window.ADspaceSheet.close(); };
    $('useClose').onclick = function () { $('useCancel').click(); };
    window.ADspaceSheet.show($('useSheet'), { opener: opener });
    var paint = function () {
      window.ADspaceState.skeleton(host, 3);
      db.rpc('usage_report').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error || !d.db) {
          window.ADspaceState.failLine(host, 'Usage', r.error && /function|schema cache/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.'
            : d.error === 'denied' ? 'You do not have permission to see usage. Please ask an admin.' : 'Usage could not be loaded.', paint);
          return;
        }
        var t = d['this'] || {}, l = d.last || {}, db1 = d.db, s3 = d.s3;
        var month = window.ADspaceClock ? window.ADspaceClock.month(d.month) : d.month;
        var fact = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>'; };
        var pair = function (a, b) { return a + ' · last month ' + b; };
        host.innerHTML =
          '<section class="fsec"><h4 class="fsec-h">Database</h4><dl class="ovfacts">' +
            fact('Size', mb(db1.bytes) + ' of ' + db1.limit_mb + ' MB (' + db1.pct + '%)') +
            fact('Alert at', db1.alert_pct + '%') + '</dl>' +
            /* The plan it is measured against, edited here (the Settings
               review R1: its own row merged into this one). */
            (biz() && SPECS.dbplan && num('plan_db_mb') != null ? '<button class="btn btn-sm use-plan" type="button" aria-label="Edit database plan">' + PEN + 'Edit</button>' : '') + '</section>' +
          '<section class="fsec"><h4 class="fsec-h">' + esc(month) + ' to date</h4><dl class="ovfacts">' +
            fact('Emails sent', pair(count(t.emails), count(l.emails))) +
            fact('WhatsApp sent', pair(count(t.whatsapp), count(l.whatsapp))) + '</dl></section>' +
          (s3 ? '<section class="fsec"><h4 class="fsec-h">Files</h4><dl class="ovfacts">' +
            fact('Stored', count(s3.files) + ' files · ' + (Math.round(Number(s3.bytes || 0) / 1073741824 * 100) / 100) + ' GB') +
            fact('Last counted', window.ADspaceClock ? window.ADspaceClock.date(s3.ran_at) : String(s3.ran_at).slice(0, 10)) + '</dl></section>' : '');
        fillLine('usage', mb(db1.bytes) + ' of ' + db1.limit_mb + ' MB');
        var ed = host.querySelector('.use-plan');
        if (ed) ed.addEventListener('click', function () { figures('dbplan', ed, null, 'usage', paint); });
      }).catch(function () { window.ADspaceState.failLine(host, 'Usage', 'Usage could not be loaded.', paint); });
    };
    paint();
  }
  function openTax(opener) {
    if (!biz() || !$('taxSheet')) return;
    taxMsg('');
    tax.rows = null; tax.mode = 'list'; tax.picked = {};
    paintTax();
    window.ADspaceSheet.show($('taxSheet'), { opener: opener });
    readTax(paintTax);
  }
  var taxWired = false;
  function wireTax() {
    if (taxWired || !$('taxSheet')) return;
    taxWired = true;
    $('taxCancel').addEventListener('click', function () {
      // Cancel ends choosing from Bukku; Close shuts the sheet, ticks and all.
      if (tax.mode === 'pick') { taxMsg(''); taxSet('list'); return; }
      tax.mode = 'list'; window.ADspaceSheet.close();
    });
    $('taxClose').addEventListener('click', function () { tax.mode = 'list'; window.ADspaceSheet.close(); });
    $('taxAdd').addEventListener('click', function () { taxMsg(''); taxAsk(null); });
    $('taxBukku').addEventListener('click', function () { taxBukku(this); });
    $('taxKeep').addEventListener('click', taxKeep);
    $('taxDel').addEventListener('click', function () { var c = Object.keys(tax.picked).sort(); if (c.length) taxDelete(c); });
    $('taxSelect').addEventListener('click', function () { taxMsg(''); taxSet(tax.mode === 'select' ? 'list' : 'select'); });
    $('taxList').addEventListener('change', function (e) {
      var c = e.target.closest('input[type="checkbox"]');
      if (!c) return;
      if (c.checked) tax.picked[c.value] = true; else delete tax.picked[c.value];
      taxFoot();
    });
    $('taxList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-t]');
      if (!b) return;
      var row = b.closest('.tax-row'), code = row && row.getAttribute('data-code');
      var t = (tax.rows || []).filter(function (x) { return x.code === code; })[0];
      if (!t) return;
      var k = b.getAttribute('data-t');
      if (k === 'menu') {
        e.stopPropagation();
        var mn = row.querySelector('[data-menu]'), open = mn.hidden;
        taxShut();
        mn.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(b, mn);
        return;
      }
      taxShut(); taxMsg('');
      if (k === 'edit') taxAsk(t);
      if (k === 'delete') taxDelete([t.code]);
    });
  }
  wireTax();

  function openHol(opener) {
    if (!biz()) return;
    holMsg(''); hol.editing = null;
    paintHol();
    window.ADspaceSheet.show($('holSheet'), { opener: opener });
    readHol(paintHol);
  }
  function biz() { return may('team.settings'); }
  function admin() { var A = window.ADspaceAdmin; return Boolean(A && A.isAdmin && A.isAdmin()); }
  var holWired = false;
  function wireHol() {
    if (holWired || !$('holSheet')) return;
    holWired = true;
    $('holCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('holClose').addEventListener('click', function () { $('holCancel').click(); });
    $('holYear').addEventListener('change', function () { hol.year = Number(this.value); hol.editing = null; holMsg(''); paintHol(); });
    var list = $('holList');
    list.addEventListener('click', function (e) {
      var b = e.target.closest('[data-h]');
      if (!b) return;
      var k = b.getAttribute('data-h'), row = b.closest('.ind-row'), day = row && row.getAttribute('data-day');
      if (k === 'add') { holMsg(''); holSave(null); return; }
      var h = (hol.rows || []).filter(function (x) { return x.day === day; })[0];
      if (!h) return;
      if (k === 'edit') { holMsg(''); hol.editing = h.day; paintHol(); }
      else if (k === 'cancel') { hol.editing = null; paintHol(); var p = list.querySelector('.ind-row[data-day="' + h.day + '"] [data-h="edit"]'); if (p) p.focus(); }
      else if (k === 'save') holSave(h.day);
      else if (k === 'delete') holDelete(h);
    });
    rowKeys(list, 'h', function (row) { holSave(row.classList.contains('ind-add') ? null : row.getAttribute('data-day')); });
  }
  /* ---- Wording kept in Settings (2026-11-28, restructure release 15) ----
     Three wordings the database held that only a migration could change:
     the Health agreement (`health_wording_save`: a change is a new version,
     every colleague asked to agree again), the client feedback questions
     (`feedback_questions_save`, English and 中文, a scale's two ends) and
     the two client checklists (`checklist_wording_save`: the words over the
     form's shape, which a save never changes). One sheet (`#wdSheet`), each
     at Business settings: Work reads, Manage changes. */
  var wd = { kind: '', data: null, err: '', list: 'onboarding', busy: false };
  var WD_HEAD = { health: 'Health agreement', feedback: 'Client feedback questions', checklist: 'Client checklists' };
  var WD_READ = { health: 'health_wording_read', feedback: 'feedback_questions_read', checklist: 'checklist_wording_read' };
  var FB_FORM = { quick: 'Service rating', review: 'Performance review' };
  var FB_BAND = { high: 'After a high score', mid: 'After a middle score', low: 'After a low score' };
  var CK_NAME = { onboarding: 'New Client Onboarding Checklist', pre_ads: 'Pre-Advertising Checklist' };
  var WD_SAID = {
    denied: 'You do not have permission to change this wording. Please ask an admin.',
    stale: window.ADspaceWords.line.stale,
    'bad-care': 'Enter the introduction.', 'bad-terms': 'Enter at least one term.',
    'too-long': 'Shorten the text. It is longer than this field allows.',
    empty: 'Fill in every field.', 'no-name': 'Keep {name} in the account manager\'s question, in English and 中文.',
    'not-found': 'This wording no longer exists. Refresh the page.'
  };
  function wdMsg(text, tone) { var m = $('wdMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function wdManage() { return full('team.settings'); }
  /* A box of words, or the same words read only where the reader cannot
     change them (`.readfield`). */
  function wdBox(id, label, value, rows, hint) {
    var v = value == null ? '' : String(value);
    return '<div class="field"><label class="field-label" for="' + id + '">' + esc(label) + '</label>' +
      (wdManage() ? '<textarea class="' + (rows === 1 ? 'input' : 'textarea') + '" id="' + id + '" rows="' + (rows || 2) + '"' + (rows === 1 ? ' data-oneline' : '') + '>' + esc(v) + '</textarea>'
        : '<p class="readfield" id="' + id + '">' + esc(v).replace(/\n/g, '<br>') + '</p>') +
      (hint && wdManage() ? '<p class="hint">' + esc(hint) + '</p>' : '') + '</div>';
  }
  function wdVal(id) { var el = $(id); return el ? (el.value != null ? el.value : el.textContent) : ''; }
  /* One box with no label of its own, named to a screen reader: the grid
     it stands in heads its columns once (unslop, 2026-11-29). */
  function wdCell(id, name, value) {
    var v = value == null ? '' : String(value);
    return wdManage()
      ? '<textarea class="input" id="' + id + '" rows="1" data-oneline aria-label="' + esc(name) + '">' + esc(v) + '</textarea>'
      : '<p class="readfield" id="' + id + '" aria-label="' + esc(name) + '">' + esc(v) + '</p>';
  }
  /* A term a box, numbered by its place; Add term under them, each
     removable by its ×. */
  function wdTermRow(v, i) {
    return '<div class="wd-term">' + wdCell('wdTerm-' + i, 'Term ' + (i + 1), v) +
      (wdManage() ? '<button class="iconbtn" type="button" data-a="termx" aria-label="Remove term ' + (i + 1) + '">' + window.ADspaceIcons.glyph('x') + '</button>' : '') + '</div>';
  }
  function wdTerms() {
    var box = $('wdTerms');
    return box ? [].map.call(box.querySelectorAll('.wd-term > .input, .wd-term > .readfield'), function (el) {
      return (el.value != null ? el.value : el.textContent).replace(/\s+/g, ' ').trim();
    }).filter(Boolean) : [];
  }
  var WD_PAINT = {
    health: function (d) {
      var terms = (d.terms || []).length ? d.terms : (wdManage() ? [''] : []);
      return '<div class="row">' + wdBox('wdCare', 'Introduction', (d.care || []).join('\n\n'), 6) + '</div>' +
        '<div class="row"><div class="field"><span class="field-label" id="wdTermsH">Terms</span>' +
        '<div class="wd-terms" id="wdTerms" role="group" aria-labelledby="wdTermsH">' + terms.map(wdTermRow).join('') + '</div>' +
        (wdManage() ? '<button class="btn btn-sm btn-quiet wd-add" type="button" id="wdTermAdd">' + PLUS + 'Add term</button>' : '') + '</div></div>';
    },
    feedback: function (d) {
      return ['quick', 'review'].map(function (k) {
        var rows = (d.rows || []).filter(function (q) { return q.kind === k; });
        /* A section a question, headed by its form and place: English and
           中文 head the two columns once, each row names its part. */
        return rows.map(function (q) {
          var id = 'wdq-' + q.kind + '-' + q.key, head = FB_FORM[k] + ' · ' + (q.band ? FB_BAND[q.band] : 'Question ' + q.n);
          var line = function (suffix, name) {
            return '<span class="wd-grid-l">' + esc(name) + '</span>' + wdCell(id + '-' + suffix + 'en', name + ', English', q[suffix ? suffix + 'en' : 'text_en']) +
              wdCell(id + '-' + suffix + 'zh', name + ', 中文', q[suffix ? suffix + 'zh' : 'text_zh']);
          };
          return '<section class="fsec" data-kind="' + esc(q.kind) + '" data-key="' + esc(q.key) + '"><h4 class="fsec-h">' + esc(head) + '</h4>' +
            '<div class="wd-grid has-lead"><span class="wd-grid-h" aria-hidden="true"></span><span class="wd-grid-h">English</span><span class="wd-grid-h">中文</span>' +
            line('', 'Question') + (q.type === 'scale' ? line('low_', 'Lowest score') + line('high_', 'Highest score') : '') + '</div>' +
            (q.manager && wdManage() ? '<p class="hint">{name} is the account manager\'s name.</p>' : '') +
            '</section>';
        }).join('');
      }).join('');
    },
    checklist: function (d) {
      var row = (d.rows || []).filter(function (x) { return x.kind === wd.list; })[0];
      if (!row) return '';
      var t = row.template || {};
      /* The view strip names itself: no label over it. */
      return '<select class="select" id="wdList" data-seg data-strip aria-label="Checklist">' + (d.rows || []).map(function (x) {
          return '<option value="' + esc(x.kind) + '"' + (x.kind === wd.list ? ' selected' : '') + '>' + esc(CK_NAME[x.kind] || x.kind) + '</option>';
        }).join('') + '</select>' +
        '<div class="row">' + wdBox('wdc-title', 'Title', t.title, 1) + wdBox('wdc-version', 'Revision', t.version, 1) + '</div>' +
        '<div class="row">' + wdBox('wdc-lead', 'Introduction', t.lead, 1) + '</div>' +
        (t.sections || []).map(function (s) {
          var sid = 'wdc-s-' + s.key, note = s.note || '';
          /* The section's title box heads it (no heading saying it again);
             Item and Detail head the rows once; a note only where held. */
          return '<section class="fsec" data-sec="' + esc(s.key) + '">' +
            '<div class="row">' + wdBox(sid + '-title', 'Section title', s.title, 1) + '</div>' +
            '<div class="wd-grid"><span class="wd-grid-h">Item</span><span class="wd-grid-h">Detail</span>' +
            (s.items || []).map(function (i, n) {
              var iid = sid + '-i-' + i.key;
              return wdCell(iid + '-label', 'Item ' + (n + 1), i.label) +
                (i.kind === 'tick' ? wdCell(iid + '-detail', 'Detail ' + (n + 1), i.detail) : '<span aria-hidden="true"></span>');
            }).join('') + '</div>' +
            (note ? '<div class="row">' + wdBox(sid + '-note', 'Note', note, 1) + '</div>'
              : wdManage() ? '<button class="btn btn-sm btn-quiet wd-add" type="button" data-a="note" data-sid="' + esc(sid) + '">' + PLUS + 'Add note</button>' : '') +
            '</section>';
        }).join('');
    }
  };
  function paintWd() {
    var body = $('wdBody');
    if (!body) return;
    $('wdHead').textContent = WD_HEAD[wd.kind] || '';
    $('wdSave').hidden = !wdManage() || !wd.data;
    $('wdCancel').textContent = wdManage() ? 'Cancel' : 'Close';
    if (wd.err) { window.ADspaceState.failLine(body, WD_HEAD[wd.kind], wd.err, function () { openWd(wd.kind); }); return; }
    if (!wd.data) { window.ADspaceState.skeleton(body, 4); return; }
    body.innerHTML = WD_PAINT[wd.kind](wd.data);
    var sel = $('wdList');
    if (sel) {
      if (window.ADspaceForm && window.ADspaceForm.segment) window.ADspaceForm.segment(sel);
      sel.addEventListener('change', function () { wd.list = sel.value; wdMsg(''); paintWd(); });
    }
    wireWdLists(body);
    if (window.ADspaceGrow) window.ADspaceGrow.fit(body);
  }
  /* Add term, a term's ×, and Add note: each in place, nothing saved
     until Save. */
  function wireWdLists(body) {
    var add = $('wdTermAdd'), box = $('wdTerms');
    var renumber = function () {
      [].forEach.call(box.querySelectorAll('.wd-term'), function (r, i) {
        var f = r.querySelector('.input'), x = r.querySelector('[data-a="termx"]');
        if (f) { f.id = 'wdTerm-' + i; f.setAttribute('aria-label', 'Term ' + (i + 1)); }
        if (x) x.setAttribute('aria-label', 'Remove term ' + (i + 1));
      });
    };
    if (add && box) add.addEventListener('click', function () {
      box.insertAdjacentHTML('beforeend', wdTermRow('', box.children.length));
      var f = box.lastElementChild.querySelector('.input');
      if (window.ADspaceGrow) window.ADspaceGrow.fit(box);
      if (f) f.focus();
    });
    if (box) box.addEventListener('click', function (e) {
      var x = e.target.closest('[data-a="termx"]');
      if (!x) return;
      var r = x.closest('.wd-term'), next = r.nextElementSibling || r.previousElementSibling;
      r.parentNode.removeChild(r);
      renumber();
      var to = next && next.querySelector('.input');
      (to || add).focus();
    });
    [].forEach.call(body.querySelectorAll('[data-a="note"]'), function (b) {
      b.addEventListener('click', function () {
        var sid = b.getAttribute('data-sid'), wrap = document.createElement('div');
        wrap.className = 'row';
        wrap.innerHTML = wdBox(sid + '-note', 'Note', '', 1);
        b.parentNode.replaceChild(wrap, b);
        if (window.ADspaceGrow) window.ADspaceGrow.fit(wrap);
        var f = $(sid + '-note');
        if (f) f.focus();
      });
    });
  }
  function readWd() {
    return db.rpc(WD_READ[wd.kind]).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw r.error || new Error(WD_SAID[d.error] || d.error);
      return d;
    });
  }
  function openWd(kind, opener) {
    if (!biz()) return;
    wd.kind = kind; wd.data = null; wd.err = '';
    wdMsg('');
    paintWd();
    if (opener !== undefined) window.ADspaceSheet.show($('wdSheet'), { opener: opener });
    readWd().then(function (d) { if (wd.kind === kind) { wd.data = d; paintWd(); } })
      .catch(function (e) { if (wd.kind === kind) { wd.err = (e && e.message) || ''; paintWd(); } });
  }
  /* What each sheet sends, read from its fields. */
  function wdLines(text, sep) { return String(text || '').split(sep).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(Boolean); }
  var WD_SEND = {
    health: function () {
      return ['health_wording_save', { p_version: wd.data.version, p_care: wdLines(wdVal('wdCare'), /\n\s*\n/), p_terms: wdTerms() }];
    },
    feedback: function () {
      return ['feedback_questions_save', { p_rows: (wd.data.rows || []).map(function (q) {
        var id = 'wdq-' + q.kind + '-' + q.key, o = { kind: q.kind, key: q.key, text_en: wdVal(id + '-en'), text_zh: wdVal(id + '-zh') };
        if (q.type === 'scale') ['low_en', 'low_zh', 'high_en', 'high_zh'].forEach(function (f) { o[f] = wdVal(id + '-' + f); });
        return o;
      }) }];
    },
    checklist: function () {
      var row = (wd.data.rows || []).filter(function (x) { return x.kind === wd.list; })[0], t = row.template || {}, w = { sections: {} };
      ['title', 'version', 'lead'].forEach(function (f) { w[f] = wdVal('wdc-' + f); });
      (t.sections || []).forEach(function (s) {
        var sid = 'wdc-s-' + s.key, ws = { title: wdVal(sid + '-title'), note: wdVal(sid + '-note'), items: {} };
        (s.items || []).forEach(function (i) {
          var iid = sid + '-i-' + i.key;
          ws.items[i.key] = i.kind === 'tick' ? { label: wdVal(iid + '-label'), detail: wdVal(iid + '-detail') } : { label: wdVal(iid + '-label') };
        });
        w.sections[s.key] = ws;
      });
      return ['checklist_wording_save', { p_kind: wd.list, p_words: w, p_expected: row.updated_at }];
    }
  };
  function wdSaved(d) {
    if (wd.kind === 'checklist' && d.template) {
      wd.data.rows.forEach(function (x) { if (x.kind === wd.list) { x.template = d.template; x.updated_at = d.updated_at; } });
    }
    window.ADspaceSheet.close();
    reread = wd.kind === 'health' ? 'healthwd' : wd.kind === 'feedback' ? 'fbq' : 'cklist';
    rowSay(reread)(d.unchanged ? 'Nothing changed.' : 'Saved.', d.unchanged ? '' : 'ok');
  }
  function wdSave() {
    if (wd.busy || !wd.data || !wdManage()) return Promise.resolve();
    var s = WD_SEND[wd.kind](), btn = $('wdSave');
    wd.busy = true; btn.disabled = true; wdMsg('');
    return db.rpc(s[0], s[1]).then(function (r) {
      var d = r.data || {};
      if (r.error) throw r.error;
      if (d.error === 'stale') {
        if (wd.kind === 'health') { wd.data.version = d.version; wd.data.care = d.care; wd.data.terms = d.terms; }
        else if (d.template) wd.data.rows.forEach(function (x) { if (x.kind === wd.list) { x.template = d.template; x.updated_at = d.updated_at; } });
        paintWd(); wdMsg(WD_SAID.stale); return;
      }
      if (d.error) { wdMsg(WD_SAID[d.error] || window.ADspaceWords.en.notSaved); return; }
      wdSaved(d);
    }).catch(function () { wdMsg(window.ADspaceWords.en.notSaved); })
      .then(function () { wd.busy = false; btn.disabled = false; });
  }
  var wdWired = false;
  function wireWd() {
    if (wdWired || !$('wdSheet')) return;
    wdWired = true;
    $('wdCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('wdClose').addEventListener('click', function () { $('wdCancel').click(); });
    $('wdSave').addEventListener('click', function () {
      /* A changed agreement asks everyone again: said before it is saved. */
      if (wd.kind !== 'health' || !wd.data) { wdSave(); return; }
      var care = wdLines(wdVal('wdCare'), /\n\s*\n/), terms = wdTerms();
      if (JSON.stringify(care) === JSON.stringify(wd.data.care || []) && JSON.stringify(terms) === JSON.stringify(wd.data.terms || [])) { wdSave(); return; }
      window.ADspaceConfirm.ask({ title: 'Ask everyone to agree again?', opener: $('wdSave'),
        body: 'The changed terms become version ' + (wd.data.version + 1) + '. ' +
          (wd.data.agreed ? plural(wd.data.agreed, 'colleague has', 'colleagues have') + ' agreed to version ' + wd.data.version + ' and will be asked to agree again.'
            : 'Every colleague will be asked to agree to them.'),
        go: 'Save' }, function () { return wdSave(); });
    });
  }
  wireHol();
  wireDeps();
  wireSrc();
  wirePlat();
  wireInd();
  wireWd();
  wirePg();
  /* A press outside a list's ⋯ shuts it: one listener for every list. */
  document.addEventListener('click', function (e) {
    if (!e.target.closest('#depList .team-act')) depShut();
    if (!e.target.closest('#taxList .team-act')) taxShut();
  });

  function enter() {
    say('');
    query = '';
    said = null;
    lines = {};
    storeRead = null;
    pend = {};
    unlocked = false;
    fromUrl();
    /* A row named by the address (`open=`, the Dashboard's Deploy key
       row) takes the focus once its page is drawn. */
    wantRow = new URLSearchParams(location.search).get('open') || '';
    if (Object.prototype.hasOwnProperty.call(TOOL_HOME, wantRow)) { var tool = wantRow; wantRow = ''; toolHome(tool); return; }
    var M = window.ADspaceMoney;
    paint();
    if (wantRow) focusRow(wantRow);
    /* The figures are read once a page; a colleague who changed one in
       another tab sees it here on the way in. */
    if (M && M.load) M.load(true).then(paint).catch(function () {});
    /* The holidays' line is filled in place: a repaint of the whole page
       after it arrived lost the place a refresh or an address had scrolled
       to, and the guide's ring. */
    if (biz()) { readHol(holLine); readProfile(); }
    rolesChanged();
    /* The page's own scroll, within the group shown. */
    if (bridge.restoreScroll) bridge.restoreScroll();
    if (wantCard && !wantRow) showCard(wantCard);
  }

  var wired = false;
  function wire() {
    if (wired || !$('setList')) return;
    wired = true;
    $('setList').addEventListener('focusin', function (e) {
      var b = e.target.closest && e.target.closest('[data-a]');
      if (!reread || !b || b.getAttribute('data-a') !== reread) return;
      var id = reread; reread = '';
      /* Focus comes back while the sheet is still shutting: the row is read
         once it has shut, never skipped (2026-10-20, SET-2). */
      var open = function () { return document.querySelector('.sheet:not([hidden])'); };
      /* Asked a tick later: a sheet that swaps for another (Notices' list
         for New) hands focus back between the two, and the row was read
         before the send (2026-10-27, SET-2). */
      setTimeout(function () {
        if (!open()) { readLine(id); return; }
        var mo = new MutationObserver(function () {
          if (open()) return;
          mo.disconnect(); readLine(id);
        });
        mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
      }, 0);
    });
    $('setList').addEventListener('input', function (e) {
      if (e.target.id !== 'stgFind') return;
      query = e.target.value;
      var at = e.target.selectionStart;
      paint();
      var f = $('stgFind');
      if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(at, at); } catch (x) { /* a search box keeps no caret in some browsers */ } }
    });
    $('setList').addEventListener('keydown', function (e) {
      if (e.target.id !== 'stgFind') return;
      if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); query = ''; paint(); var f = $('stgFind'); if (f) f.focus(); }
      if (e.key === 'Enter') { var first = document.querySelector('#setList .stg-hit'); if (first) { e.preventDefault(); first.click(); } }
    });
    $('setList').addEventListener('click', function (e) {
      var hit = e.target.closest('[data-hit]');
      if (hit) { query = ''; chosen = hit.getAttribute('data-hg'); paint(); if (bridge.setUrl) bridge.setUrl(); focusRow(hit.getAttribute('data-hit')); return; }
      if (e.target.closest('[data-back]')) { go(''); return; }
      var ab = e.target.closest('.stg-advbtn');
      if (ab) { var fd = ab.closest('.stg-adv'); advShow(fd.getAttribute('data-adv'), !fd.classList.contains('is-open')); return; }
      var gb = e.target.closest('.stg-go, .stg-index [data-g]');
      if (gb && $('setList').contains(gb)) { go(gb.getAttribute('data-g')); return; }
      var b = e.target.closest('[data-a]');
      if (!b || b.disabled || !$('setList').contains(b)) return;
      press(b.getAttribute('data-a'), b);
    });
  }
  wire();

  /* Every row this colleague is drawn, with its group, for console search
     (2026-10-27, SET-9: 26 rows in eight groups, one shown at a time). */
  function rows() {
    var out = [];
    groups().forEach(function (g) { g.rows.forEach(function (r) { out.push({ id: r.id, name: r.name, group: g.key, groupName: g.name + ' · ' + r.part }); }); });
    return out;
  }
  /* A row found by search: its group shown and its control focused. */
  function focusRow(id) {
    id = OLD_ROW[id] || id;
    var f = document.querySelector('#setList .stg-row[data-row="' + id + '"]');
    var fold = f && f.closest('.stg-adv');
    if (fold && !fold.classList.contains('is-open')) advShow(fold.getAttribute('data-adv'), true);
    var b = f && f.querySelector('[data-a]');
    if (b) b.focus();
  }
  window.ADspaceSettings = { enter: function () { wire(); enter(); }, paint: paint,
    buildChanged: function (m) { fillLine('build', buildLine(m)); },
    openUsage: openUsage,
    pagesChanged: function (rows) { if (rows) pg.rows = rows; paintPg(); if (READ.pages) READ.pages().then(function (t) { fillLine('pages', t); }).catch(function () {}); }, urlState: urlState, allowed: allowed, say: say, rows: rows, focusRow: focusRow,
    /* A row's line read again after its sheet saved (AutoCount HRMS, 2026-11-16). */
    refresh: function (id) { readLine(id); }, rolesChanged: rolesChanged };
  if (bridge.settingsReady) bridge.settingsReady();
})();

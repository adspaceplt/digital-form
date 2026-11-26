/*
 * Reports — the console's Reports section, and the client record's tab.
 *
 * A client's monthly report is started, entered, checked and published here,
 * in its own section (`?s=reports`), so a colleague can prepare reports
 * without reading client records. The client record lists a client's reports
 * by content month on its Engagements pane (js/engage.js), and downloads a
 * finished one through `clientFile` here.
 *
 * A report is entered in four steps: its figures, its rows (accounts and
 * posts, or ads), the commentary, then Check and submit. The steps and who
 * may take each are the database's (`sm_report_*` in supabase/schema.sql);
 * this page draws the one next step the reader may take and names a refusal
 * in the team's words. A report is edited only while it is a draft.
 *
 *   Draft      Submit for review            reports Work
 *   In review  Confirm / Send back          the named reviewer, or an admin
 *   Confirmed  Publish / Send back Manage
 *   Published  Revise, Unpublish            Work / Manage
 *
 * The PDF is drawn in the browser by js/smreport.js from the database's own
 * snapshot, so the file downloaded here is the file the client reads.
 */
(function () {
  'use strict';
  /* An edit carries its pen, as every Edit in the console does. */
  var PEN_MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  var API = window.ADspaceAPI;
  var db = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  /* Clients and colleagues in a picker lead with their code (js/form.js). */
  var F = window.ADspaceForm;
  var bridge = window.ADspaceAdmin || {};
  var UI = window.ADspaceState;
  var SM = function () { return window.ADspaceSmReport; };
  function may(level) { return bridge.may ? bridge.may('reports', level) : false; }
  /* The AI mark and its declaration (js/confirm.js, 2026-10-10). */
  var AIQ = (window.ADspaceConfirm && window.ADspaceConfirm.ai) || null;
  var AI_GLYPH = AIQ ? AIQ.glyph : '';
  function me() { return bridge.me ? bridge.me() : null; }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function say(el, text, kind) {
    if (!el) return;
    el.textContent = text || ''; el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  // ---- Words ----------------------------------------------------------------
  var STATUS = {
    draft: ['Draft', 'is-off'], review: ['In review', 'is-warn'],
    confirmed: ['Confirmed', 'is-warn'], published: ['Published', 'is-ok']
  };
  /* The kinds of report the builder makes. Each is one engine of steps —
     draft, review, confirmed, published — with its own entry and its own
     PDF; the type is chosen when a report is started. */
  /* `seg` is the segment's word: the whole name did not fit a phone's
     segment ("just cut short", the user, 2026-09-28). */
  var TYPES = [{ key: 'social', name: 'Social Media Accounts Report', seg: 'Accounts Report' },
               { key: 'ads', name: 'Social Media Advertising Report', seg: 'Advertising Report' }];
  var TYPE_WORD = {};
  TYPES.forEach(function (t) { TYPE_WORD[t.key] = t.name; });
  var PLATFORMS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['rednote', 'rednote'],
                   ['youtube', 'YouTube'], ['linkedin', 'LinkedIn'], ['x', 'X'], ['threads', 'Threads'],
                   ['douyin', '抖音'], ['pinterest', 'Pinterest'], ['dianping', '大众点评'], ['other', 'Other']];
  var PLATFORM_WORD = {};
  PLATFORMS.forEach(function (p) { PLATFORM_WORD[p[0]] = p[1]; });
  /* A platform the database's list does not hold (2026-10-06): kept as
     `other` with its name in `platform_name`; the list offers the ones the
     team uses by name, and Other asks for the name. */
  var NAMED = { douyin: '抖音', pinterest: 'Pinterest', dianping: '大众点评' };
  /* A name kept before it was renamed (2026-10-07: Douyin reads 抖音); a
     report past draft cannot be edited, so the old word is read as the new. */
  var RENAMED = { 'Douyin': '抖音' };
  function platName(a) { var n = String((a && a.platform_name) || '').trim(); return RENAMED[n] || n; }
  function platWord(a) { return platName(a) || PLATFORM_WORD[a && a.platform] || (a && a.platform) || ''; }
  var METRICS = [['views', 'Views'], ['reach', 'Reach'], ['impressions', 'Impressions'], ['interactions', 'Interactions'],
                 ['engagements', 'Engagements'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['saves', 'Saves']];
  var METRIC_WORD = {};
  METRICS.forEach(function (m) { METRIC_WORD[m[0]] = m[1]; });
  var FORMATS = [['', 'Not set'], ['reel', 'Reel'], ['video', 'Video'], ['post', 'Post'], ['photo', 'Photo'],
                 ['carousel', 'Carousel'], ['story', 'Story'], ['live', 'Live'], ['short', 'Short'], ['article', 'Article']];
  var FORMAT_WORD = {};
  FORMATS.forEach(function (f) { FORMAT_WORD[f[0]] = f[1]; });
  var BASIS = [['', 'Not calculated'], ['views', 'Views'], ['reach', 'Reach'], ['impressions', 'Impressions'], ['followers', 'Followers at period end']];
  /* The commentary a report carries: what the month was, what stood out,
     what to improve and what comes next. Every page already has its own
     heading, so nothing here asks for a title or a headline. The three
     further sections are folded, because most months do not need them. */
  var TEXT = {
    social: [['intro', 'Summary', 'Two or three sentences', 4], ['performed_well', 'Key findings', 'One point per line', 4],
             ['underperformed', 'Areas to improve', 'One point per line', 3], ['next_actions', 'Next steps', 'One point per line', 4]],
    ads:    [['intro', 'Summary', 'Two or three sentences', 4], ['worked', 'What worked', 'One point per line', 4],
             ['fix', 'Areas to improve', 'One point per line', 3], ['focus', 'Focus for next month', 'One point per line', 3]]
  };
  var TEXT_MORE = [['why_well', 'Performance drivers'], ['opportunities', 'Opportunities'], ['improvements', 'Improvements']];
  var SAID = {
    'denied': 'You do not have permission to do this in Reports. Please ask an admin.',
    'not-found': 'This report no longer exists.',
    'exists': 'A report for this period already exists.',
    'no-content': 'This content month has no posts planned, so it does not include an Accounts Report.',
    'bad-period': 'The period must end on or after the day it starts.',
    'not-draft': 'Only a draft can be submitted.',
    'no-platforms': 'Add an account before submitting.',
    'no-posts': 'Add the month\'s posts before submitting.',
    'no-ads': 'Add the period\'s ads before submitting.',
    'bad-kind': 'This feature is not available yet. Please contact an admin.',
    'note-required': 'Enter the changes.',
    'not-returnable': 'Only a report in review or confirmed can be sent back.',
    'not-in-review': 'Only a report in review can be confirmed.',
    'self-confirm': 'A report you submitted must be confirmed by another colleague.',
    'no-reviewer': 'Choose who reviews it.',
    'self-review': 'A report you submitted must be reviewed by another colleague.',
    'bad-reviewer': 'Choose a colleague with Reports at Full control.',
    'not-reviewer': 'Only the report\'s reviewer or an admin can do this.',
    'same-reviewer': 'This colleague is already the reviewer.',
    'month-gate': 'Its month in My Work is not in order. Complete the checks above first.',
    'late-reason': 'Enter the reason the report is late.',
    'not-confirmed': 'Confirm the report before publishing it.',
    'meta-audit': 'The figures must match Meta first: see the Report audit.',
    'period-running': 'The period has not ended. Publish once the Report audit reads Meta after its last day.',
    'not-linked': 'This client has no linked Meta accounts.',
    'not-unavailable': 'Meta is available, so the figures must match it. Run the audit again.',
    'not-published': 'This report is not published.',
    'in-review': 'Send the report back to draft before restoring a version.',
    'on-portal': 'This version is on the client portal. Publish a newer one or unpublish it first.',
    'not-finished': 'This report is not finished.',
    'reason-required': 'Enter a reason.',
    'confirm-mismatch': 'That does not match the period. Type the period as shown.',
    'sm-not-draft': 'This report is no longer a draft, so it cannot be changed. Refresh the page to see its current status.',
    'sm-status-by-function': 'The status can be changed only through its step on the report.',
    'sm-wrong-platform': 'Choose one of this report\'s accounts.'
  };
  function said(e) {
    var m = String((e && (e.error || e.message)) || e || '');
    var key = Object.keys(SAID).filter(function (k) { return m.indexOf(k) > -1; })[0];
    if (key) return SAID[key];
    if (/function .* does not exist|schema cache/i.test(m)) return 'This feature is not available yet. Please contact an admin.';
    return m || 'Not saved.';
  }

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function periodWord(a, b) { return SM() ? SM().periodWord(a, b) : String(a) + ' to ' + String(b); }
  /* Every save and every Draft with AI is filed under Reports (the user,
     2026-10-01), as the report's own steps are: the client, then the
     period and version, then what was saved. Fire and forget, as every
     page-side entry is: a filing that fails never stops the save. */
  function fileReport(action, what, r0, c0) {
    var r = r0 || st.open, c = c0 || st.client || {};
    if (!r || !window.ADspaceAdmin || !window.ADspaceAdmin.log) return;
    window.ADspaceAdmin.log(action, c.name || '',
      periodWord(r.period_start, r.period_end) + ' · v' + r.version_no + (what ? ' · ' + what : ''), r.id);
  }
  /* Days and times are Malaysia's (js/clock.js), whatever the device's
     clock: a day stays itself, a moment reads as its day here. */
  function dayWord(s) {
    if (!s) return '';
    return ADspaceClock.date(String(s).slice(0, 10)) || String(s);
  }
  function stampWord(s) { return s ? ADspaceClock.date(s) : ''; }
  function fmt(v) { return v == null || v === '' ? '—' : Number(v).toLocaleString('en-GB'); }
  function chip(status) {
    var w = STATUS[status] || STATUS.draft;
    return '<span class="chip ' + w[1] + '">' + esc(w[0]) + '</span>';
  }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  var ICON = {
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m11 6-6 6 6 6"/></svg>',  // every record's one Back (2026-11-03)
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 12v6M9 15l3 3 3-3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
  };

  // ---- State ----------------------------------------------------------------
  /* `host` is the editor's box in the Reports section; `client` is the open
     report's client, read with the report. */
  var st = { host: null, client: null, open: null, platforms: [], posts: [], ads: [], busy: false, step: '' };

  // ---- A finished report's file, for the client record --------------------------
  /* The client record's Engagements pane (2026-10-10) lists a client's
     reports by content month; a colleague at Clients View without Reports
     reads the finished ones there (`sm_client_reports`) and downloads each
     through this: the version the client reads, kept as it went out, else
     the confirmed report drawn from its snapshot. Called at the press, so
     the tab an iPhone saves into opens with it. Resolves with any warning
     the engine raised; rejects with the refusal in the team's words. */
  function clientFile(id, clientId) {
    var tab = window.ADspaceDocs.tabFor();
    return db.rpc('sm_report_file', { p_id: id }).then(function (x) {
      var got = x.data || {};
      if (x.error || got.error || !got.snapshot) throw new Error(x.error ? x.error.message : (got.error || 'not-found'));
      if (got.snapshot.error) throw new Error(got.snapshot.error);
      /* A published version: the file kept as it went out. */
      if (!got.version_id) return saveFile(got.snapshot, tab);
      return versionFile({ id: got.version_id, kept: got.kept === true }, clientId,
        function () { return Promise.resolve(got.snapshot); }, SM() ? SM().fileName(got.snapshot) : 'Report.pdf')
        .then(function (f) { return handOver(f, tab); });
    }).catch(function (e) { window.ADspaceDocs.shut(tab); throw new Error(said(e)); });
  }

  /* Draw a snapshot and hand the browser the file. Resolves with any warning
     the engine raised (a logo it could not load), else nothing. */
  /* A tab opened at the press (2026-10-05: the user previews before saving)
     shows the file in the browser's own viewer; without one (a blocked
     pop-up) the file downloads. */
  function saveFile(snap, tab) {
    if (!SM()) return Promise.reject(new Error('The report engine did not load. Refresh the page.'));
    return SM().render(snap).then(function (out) {
      return handOver({ blob: new Blob([out.bytes], { type: 'application/pdf' }), name: SM().fileName(snap),
        warn: out.warnings && out.warnings.length ? out.warnings.join(' ') : '' }, tab);
    });
  }
  /* The file to the tab opened at the press, else saved under its name. */
  function handOver(file, tab) {
    window.ADspaceDocs.save(file.blob, file.name, tab);
    return file.warn || '';
  }

  /* KEPT AS SENT (the user, 2026-10-06: "if our client received version at
     (2026/10/06) but in the future ... there is a new version, i no longer
     can fetch back the 2026/10/06 version"). Once a version is published,
     its PDF is drawn from the version's frozen snapshot and stored once, in
     the bucket's private folder for its client (`sm_report_keep_file`). From
     then on that file is what the team and the client download, whatever
     changes later in how reports are drawn; it comes back through
     sign-download as the reader, never as a link. A version with no file
     yet (published before this, or its first keep failed) is drawn from its
     own snapshot and kept then. */
  var keeping = {};
  function keptOf(v) {
    if (!v) return false;
    if (v.kept === true) return true;
    return Boolean(v.file_key && v.file_at && v.published_at && new Date(v.file_at) >= new Date(v.published_at));
  }
  function keepFile(v, clientId, bytes) {
    var s3 = (window.ADSPACE_CONFIG || {}).s3;
    if (!v || !v.id || keptOf(v) || !s3 || !s3.privateInvoices || !bridge.putToS3 || !may('work')) return Promise.resolve(null);
    if (keeping[v.id]) return keeping[v.id];
    var job = db.functions.invoke(s3.functionName || 'sign-upload', {
      body: { ext: 'pdf', clientId: clientId, size: bytes.length, private: true, purpose: 'report', versionId: v.id }
    }).then(function (r) {
      var d = r.data || {};
      if (r.error || !d.uploadUrl || !d.key) throw new Error(d.error || (r.error && r.error.message) || 'refused');
      return bridge.putToS3(d.uploadUrl, new Blob([bytes], { type: 'application/pdf' }), d.contentType || 'application/pdf').then(function () {
        return db.rpc('sm_report_keep_file', { p_version: v.id, p_key: d.key });
      });
    }).then(function (res) {
      var d = res.data || {};
      if (res.error || d.error) throw new Error(said(res.error || d));
      v.kept = true;
      (st.openVersions || []).forEach(function (x) { if (x.id === v.id) x.kept = true; });
      return d;
    });
    keeping[v.id] = job;
    job.catch(function () { return null; }).then(function () { delete keeping[v.id]; });
    return job;
  }
  /* The kept file's bytes, through sign-download as the reader. */
  function readKept(vid) {
    return db.functions.invoke('sign-download', { body: { reportVersion: vid } }).then(function (r) {
      var b = r && r.data;
      if (r.error || !b || typeof b.size !== 'number' || !b.size) throw new Error('kept-unread');
      return b.type === 'application/pdf' ? b : new Blob([b], { type: 'application/pdf' });
    });
  }
  /* One published version's file: the kept file where it stands, else drawn
     from the version's snapshot and kept without holding the save. Resolves
     with { blob, name, warn }; `name` names a kept file, whose snapshot is
     not read. */
  function versionFile(v, clientId, snapOf, name) {
    var draw = function (first) {
      return snapOf().then(function (snap) {
        if (!SM()) throw new Error('The report engine did not load. Refresh the page.');
        return SM().render(snap).then(function (out) {
          keepFile(v, clientId, out.bytes).catch(function () { return null; });
          return { blob: new Blob([out.bytes], { type: 'application/pdf' }), name: SM().fileName(snap),
            warn: [first].concat(out.warnings || []).filter(Boolean).join(' ') };
        });
      });
    };
    if (!keptOf(v)) return draw('');
    return readKept(v.id).then(function (b) { return { blob: b, name: name, warn: '' }; })
      .catch(function () { return draw('The saved PDF could not be opened, so it was generated again.'); });
  }
  function versionSnap(vid) {
    return db.from('sm_report_versions').select('snapshot').eq('id', vid).maybeSingle().then(function (x) {
      if (x.error || !x.data) throw new Error(x.error ? x.error.message : 'not-found');
      return x.data.snapshot;
    });
  }
  /* A report's file name from its row, as the PDF names itself. */
  function fileNameOf(r, clientName) {
    return SM() ? SM().fileName({ report: { client_name: r.brand_id && r.brand_name ? r.brand_name : clientName,
      kind: r.kind, title: r.title, period_start: r.period_start, period_end: r.period_end } }) : 'Report.pdf';
  }
  /* Right after Publish: the version drawn from its frozen snapshot and kept. */
  function keepPublished(vid, clientId) {
    if (!vid) return Promise.resolve(null);
    return db.from('sm_report_versions').select('id, published_at, file_key, file_at, snapshot').eq('id', vid).maybeSingle().then(function (x) {
      if (x.error || !x.data) throw new Error(x.error ? x.error.message : 'not-found');
      var v = x.data;
      if (keptOf(v)) return null;
      if (!SM()) throw new Error('The report engine did not load.');
      return SM().render(v.snapshot).then(function (out) { return keepFile(v, clientId, out.bytes); });
    });
  }
  function openTab() { return window.ADspaceDocs.previewTab(); }

  /* Open a report in the Reports section from anywhere: the address first,
     then the section, the way the bell opens a task. A blank id opens the
     list. */
  function goReport(id) {
    history.pushState(null, '', '/admin/?s=reports' + (id ? '&report=' + encodeURIComponent(id) : ''));
    if (bridge.show) bridge.show('reports');
  }

  // ---- A new report -------------------------------------------------------------
  var sheets = {};
  function sheetShell(id, title, body, foot) {
    if (sheets[id]) return sheets[id];
    var box = document.createElement('div');
    box.className = 'sheet'; box.id = id; box.hidden = true;
    box.innerHTML = '<div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="' + id + 'Title">' +
      '<div class="sheet-head"><h3 id="' + id + 'Title">' + esc(title) + '</h3>' +
      '<button class="iconbtn" type="button" data-a="x" aria-label="Close">' + ICON.close + '</button></div>' +
      '<div class="sheet-body">' + body + '<div class="msg" data-m="sheet"></div></div>' +
      '<div class="sheet-foot">' + foot + '</div></div>';
    document.body.appendChild(box);
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="x"], [data-a="cancel"]'), function (b) {
      b.addEventListener('click', function () { window.ADspaceSheet.close(); });
    });
    if (window.ADspaceForm) window.ADspaceForm.scan(box);
    sheets[id] = box;
    return box;
  }
  var FOOT = function (go) {
    return '<button class="btn btn-primary" type="button" data-a="go">' + esc(go) + '</button>' +
      '<button class="btn btn-quiet" type="button" data-a="cancel">Cancel</button>';
  };

  /* Start a report: the type first, as a segment, then the client, then
     Monthly or Ad hoc (the user, 2026-10-11). Monthly offers the client's
     content months in My Work alone, each on its own span (a month may start
     on any day from the 1st to the 28th), one report of a type a month: a
     month already made reads its stage, one whose Reports ticks do not ask
     for the type is greyed (an admin or Reports Full Access may still start
     it), and a client's own Accounts Report needs the month's planned
     content. A white-label client is held to neither of the last two, for
     its own reports and its brands' alike, and a brand takes the partner's
     months. Ad hoc is any period, made on request. */
  function newSheet(opener) {
    var box = sheetShell('rpNewSheet', 'New report',
      '<section class="fsec">' +
        '<div class="row"><div><label class="field-label" for="rpNewKind">Report type</label>' +
          '<select class="select" id="rpNewKind" data-seg data-seg-value>' + TYPES.map(function (t) {
            return '<option value="' + t.key + '">' + esc(t.seg) + '</option>';
          }).join('') + '</select></div></div>' +
        /* A white-label client's report is for the client itself or one of
           its brands (2026-10-07), each its own report a month; the brands
           are listed under their client in the one list (the user,
           2026-10-15: one pick, never a second field). */
        '<div class="row"><div><label class="field-label" for="rpNewClient">Client</label><select class="select" id="rpNewClient" aria-required="true"></select></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpNewMode">Period</label>' +
          '<select class="select" id="rpNewMode" data-seg data-seg-value><option value="month">Monthly</option><option value="adhoc">Ad hoc</option></select></div></div>' +
        '<div class="row" id="rpNewMonthRow"><div><label class="field-label" for="rpNewMonth">Content month</label><select class="select" id="rpNewMonth" aria-required="true"></select></div></div>' +
        '<div class="row fgrid" id="rpNewDates" hidden><div><label class="field-label" for="rpNewStart">Start</label><input class="input" id="rpNewStart" aria-required="true" type="date" data-hint="Select date"></div>' +
        '<div><label class="field-label" for="rpNewEnd">End</label><input class="input" id="rpNewEnd" aria-required="true" type="date" data-hint="Select date"></div></div>' +
      '</section>', FOOT('Create'));
    /* The pick: a client's own value is its id; a brand's is `b:{id}`,
       carrying its client. */
    var brandsOf = {};
    var paintClients = function () {
      var sel = $('rpNewClient'), keep = sel.value;
      sel.innerHTML = '<option value="">Choose a client</option>' + hub.clients.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(F.named(c.client_code, c.name)) + '</option>' +
          (brandsOf[c.id] || []).map(function (b) {
            return '<option value="b:' + esc(b.id) + '" data-client="' + esc(c.id) + '">' +
              /* Named code first, as its client is, so the client's code
                 finds it (2026-10-20, RPT-5). */
              esc(F.named(c.client_code, c.name) + ' \u203a ' + b.name + ' · White label') + '</option>';
          }).join('');
      }).join('');
      if (keep && sel.querySelector('option[value="' + keep.replace(/"/g, '') + '"]')) sel.value = keep;
      if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint(sel);
    };
    var picked = function () {
      var v = $('rpNewClient').value || '';
      if (v.indexOf('b:') !== 0) return { client: v, brand: '' };
      var o = $('rpNewClient').selectedOptions && $('rpNewClient').selectedOptions[0];
      return { client: (o && o.getAttribute('data-client')) || '', brand: v.slice(2) };
    };
    paintClients();
    /* Each white-label client's active brands, read once a sheet: a handful
       of partners, each its own read (`client_brands_list` takes one). */
    if (bridge.may && bridge.may('reports.whitelabel', 'work')) {
      hub.clients.filter(function (c) { return c.white_label; }).forEach(function (c) {
        db.rpc('client_brands_list', { p_client: c.id }).then(function (q) {
          var bs = ((q && q.data && q.data.brands) || []).filter(function (b) { return b.active; });
          if (!bs.length) return;
          brandsOf[c.id] = bs;
          paintClients();
        }).catch(function () {});
      });
    }
    var monSeq = 0, months = [];
    var monthWord = function (p) { return MON[Number(p.slice(5, 7)) - 1] + ' ' + p.slice(0, 4); };
    /* Where the months cannot be read (an older database), the last twelve
       calendar months, and the database decides. */
    var calendar = function () {
      var out = [], now = ADspaceClock.today();
      for (var i = 0; i < 12; i++) {
        var k = ADspaceClock.addMonths(now, -i);
        out.push({ period: k, starts: k + '-01', ends: ADspaceClock.addDays(ADspaceClock.addMonths(k, 1) + '-01', -1), asks: true, planned: 1 });
      }
      return out;
    };
    var paintMonths = function () {
      var who = picked(), sel = $('rpNewMonth'), cid = who.client, kind = $('rpNewKind').value || 'social', seq = ++monSeq;
      var brand = who.brand;
      var draw = function (list, override, wl) {
        months = list;
        var today = ADspaceClock.today(), pick = '', keep = sel.value;
        /* A month that already holds this client's report of the kind (for
           the same brand) reads where it stands and is not offered again
           (the user, 2026-10-11: a published report was taken for gone and
           its month made twice). The database holds one a period. */
        var made = function (m) {
          return cid && (hub.rows || []).filter(function (r) {
            return r.client_id === cid && r.kind === kind && (r.brand_id || '') === (brand || '') &&
              r.period_start === m.starts && r.period_end === m.ends;
          })[0];
        };
        var free = wl || brand;
        var empty = function (m) { return kind === 'social' && !free && !m.planned; };
        var ok = function (m) { return !made(m) && !empty(m) && (free || override || m.asks); };
        if (!list.length) {
          sel.innerHTML = '<option value="" disabled>No content months in My Work</option>';
        } else {
          sel.innerHTML = list.map(function (m) {
            if (!pick && ok(m) && m.ends < today) pick = m.period;
            var has = made(m);
            var note = has ? ' · ' + (STATUS[has.status] || [has.status])[0] : empty(m) ? ' · No content'
              : free || m.asks ? '' : ' · Not planned';
            /* Named as the report will be: September 2026, or the month's
               own span where it starts on another day (10 September to 9
               October 2026). */
            var name = SM() ? periodWord(m.starts, m.ends) : monthWord(m.period);
            return '<option value="' + esc(m.period) + '"' + (ok(m) ? '' : ' disabled') + '>' + esc(name + note) + '</option>';
          }).join('');
        }
        if (keep && list.some(function (m) { return m.period === keep && ok(m); })) pick = keep;
        if (!pick) pick = (list.filter(ok)[0] || {}).period || '';
        sel.value = pick;
        if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint(sel);
      };
      if (!cid) { sel.innerHTML = '<option value="" disabled>Choose a client first</option>'; sel.value = ''; months = []; return; }
      db.rpc('sm_report_months', { p_client: cid, p_kind: kind }).then(function (q) {
        if (seq !== monSeq) return;
        var d = q && q.data;
        if (q.error || !d || d.error) { draw(calendar(), true, true); return; }
        draw(d.months || [], d.may_override, d.white_label);
      }).catch(function () { if (seq === monSeq) draw(calendar(), true, true); });
    };
    $('rpNewClient').onchange = paintMonths;
    $('rpNewKind').onchange = paintMonths;
    $('rpNewKind').value = ($('rhKind') && $('rhKind').value) || 'social';
    $('rpNewMode').value = 'month';
    if (window.ADspaceForm) { window.ADspaceForm.paint($('rpNewKind')); window.ADspaceForm.paint($('rpNewMode')); }
    paintMonths();
    /* Monthly or Ad hoc, never both: Ad hoc shows the two dates in place of
       the month, and Monthly clears them, so what is created is always what
       is on the screen. The end can never fall before the start. */
    var adhoc = function () { return $('rpNewMode').value === 'adhoc'; };
    var period = function () {
      $('rpNewMonthRow').hidden = adhoc();
      $('rpNewDates').hidden = !adhoc();
      if (!adhoc()) { $('rpNewStart').value = ''; $('rpNewEnd').value = ''; }
      $('rpNewEnd').min = $('rpNewStart').value || ''; if (window.ADspaceForm) ADspaceForm.floor($('rpNewEnd'));
      if (window.ADspaceForm) { window.ADspaceForm.hint($('rpNewStart')); window.ADspaceForm.hint($('rpNewEnd')); }
    };
    $('rpNewMode').onchange = period;
    $('rpNewStart').onchange = function () {
      var a = $('rpNewStart').value;
      $('rpNewEnd').min = a || ''; if (window.ADspaceForm) ADspaceForm.floor($('rpNewEnd'));
      if (a && $('rpNewEnd').value && $('rpNewEnd').value < a) {
        $('rpNewEnd').value = '';
        if (window.ADspaceForm) window.ADspaceForm.hint($('rpNewEnd'));
      }
    };
    period();
    var sm = box.querySelector('[data-m="sheet"]');
    say(sm, '');
    var go = box.querySelector('[data-a="go"]');
    go.onclick = function () {
      var m = $('rpNewMonth').value, a = $('rpNewStart').value, b = $('rpNewEnd').value;
      var client = picked().client;
      if (!client) { say(sm, 'Choose a client.', 'err'); $('rpNewClient').focus(); return; }
      if (adhoc()) {
        if (!a) { say(sm, 'Choose a start date.', 'err'); $('rpNewStart').focus(); return; }
        if (!b) { say(sm, 'Choose an end date.', 'err'); $('rpNewEnd').focus(); return; }
        if (b < a) { say(sm, 'The end date is before the start date.', 'err'); $('rpNewEnd').focus(); return; }
      } else {
        var mon = months.filter(function (x) { return x.period === m; })[0];
        if (!mon) { say(sm, months.length ? 'Choose a content month.' : 'This client has no content months in My Work. Choose Ad hoc.', 'err'); $('rpNewMonth').focus(); return; }
        a = mon.starts; b = mon.ends;
      }
      go.disabled = true;
      var brand = picked().brand;
      var asked = adhoc(), kind = $('rpNewKind').value || 'social';
      (asked ? db.rpc('sm_report_create_for', { p_client: client, p_start: a, p_end: b, p_kind: kind, p_brand: brand || null, p_on_request: true })
        : brand ? db.rpc('sm_report_create_for', { p_client: client, p_start: a, p_end: b, p_kind: kind, p_brand: brand })
        : db.rpc('sm_report_create', { p_client: client, p_start: a, p_end: b, p_kind: kind })).then(function (r) {
        go.disabled = false;
        var d = r.data || {};
        var id = d.id;
        if (r.error || (d.error && !(d.error === 'exists' && id))) {
          say(sm, d.error === 'index-pending' ? 'This feature is not available yet. Please contact an admin.' : d.error === 'bad-brand' ? 'That brand is no longer offered.' : said(r.error || d), 'err');
          return;
        }
        window.ADspaceSheet.clean(); window.ADspaceSheet.close();
        if (d.error === 'exists') { openReport(id); return; }
        /* The month is taken from now on: the list read already holds the
           new report, so the next New report greys it. */
        (hub.rows = hub.rows || []).unshift({ id: id, kind: kind, client_id: client, period_start: a, period_end: b,
          status: 'draft', version_no: 1, brand_id: brand || null, on_request: asked });
        /* The main contact's language is set by the database
           (sm_reports_lang_default), whichever way a report is made. */
        openReport(id);
      }).catch(function (e) { go.disabled = false; say(sm, said(e), 'err'); });
    };
    window.ADspaceSheet.show(box, { opener: opener });
  }

  // ---- One report -----------------------------------------------------------------
  /* The steps a report is entered in. The last is where it is checked and
     handed on; a report that has left draft opens there, because that is
     where its next step is. */
  var STEPS = {
    social: [['accounts', 'Accounts'], ['posts', 'Posts'], ['text', 'Commentary'], ['check', 'Check and submit']],
    ads:    [['figures', 'Figures'], ['ads', 'Ads'], ['text', 'Commentary'], ['next', 'Next batch'], ['check', 'Check and submit']]
  };
  /* Past draft nothing is submitted from the last step, so it is Check
     (ux-audit RPT-5). */
  /* An account is its handle and platform, or its platform alone where it
     holds no handle (ux-audit RPT-6): never "· Instagram". */
  function accLabel(a) { return a.account_name ? a.account_name + ' · ' + platWord(a) : platWord(a); }
  function stepsOf(r) {
    var s = STEPS[r && r.kind === 'ads' ? 'ads' : 'social'];
    return r && r.status && r.status !== 'draft' ? s.map(function (x) { return x[0] === 'check' ? ['check', 'Check'] : x; }) : s;
  }
  function firstStep() {
    var r = st.open;
    if (!r || r.status !== 'draft') return 'check';
    var s = stepsOf(r);
    /* Next batch is optional: a report opens on it only by a press. */
    for (var i = 0; i < s.length - 1; i++) if (s[i][0] !== 'next' && !stepDone(s[i][0])) return s[i][0];
    return 'check';
  }

  function openReport(id, fromAddress) {
    var same = st.open && st.open.id === id && st.open.client_id;
    if (!same) st.adPick = null;
    st.open = st.open && st.open.id === id ? st.open : { id: id };
    var want = new URLSearchParams(location.search).get('step');
    showEditor();
    if (!fromAddress) { st.step = ''; if (bridge.pushUrl) bridge.pushUrl(); if (!same) window.scrollTo(0, 0); }
    else if (want) st.step = want;
    if (same && fromAddress) { paintEditor(); return; }
    var host = st.host;
    host.innerHTML = '<button class="backlink" type="button" data-a="back">' + ICON.back + 'Back</button><div class="rp-editbox"></div>';
    host.querySelector('[data-a="back"]').addEventListener('click', function () { st.open = null; goReport(''); });
    UI.skeleton(host.querySelector('.rp-editbox'), 4);
    Promise.all([
      db.from('sm_reports').select('*').eq('id', id).maybeSingle(),
      db.from('sm_report_platforms').select('*').eq('report_id', id).order('position', { ascending: true }),
      db.from('sm_report_posts').select('*').eq('report_id', id).order('posted_on', { ascending: true }).order('position', { ascending: true }),
      db.from('sm_report_versions').select('id, version_no, published_at, published_by, withdrawn_at, withdrawn_by, withdraw_reason, file_key, file_at').eq('report_id', id).order('version_no', { ascending: false })
    ]).then(function (got) {
      var box = host.querySelector('.rp-editbox');
      var bad = got.filter(function (r) { return r.error; })[0];
      if (bad) { UI.failLine(box, 'the report', said(bad.error), function () { openReport(id, true); }); return; }
      if (!got[0].data) { UI.emptyLine(box, 'This report no longer exists.', 'Back to Reports', function () { goReport(''); }); return; }
      st.open = got[0].data;
      st.platforms = got[1].data || [];
      st.posts = got[2].data || [];
      sortPosts();
      st.openVersions = got[3].data || [];
      st.ads = [];
      var more = [db.from('clients').select('id, name, market, bill_sgd, slug, handle_ig, handle_fb, handle_tiktok, handle_xhs, white_label, logo_url').eq('id', st.open.client_id).maybeSingle()];
      if (st.open.kind === 'ads') more.push(db.from('sm_report_ads').select('*').eq('report_id', id).order('position', { ascending: true }));
      return Promise.all(more.concat([loadPostLinks(st.open), loadNames(), metaOf(st.open.client_id, st.open.brand_id), labelOf(st.open.label_client, st.open.brand_id)])).then(function (x) {
        st.partner = x[x.length - 1] || null;
        st.metaLinks = x[x.length - 2] || null;
        st.meta = metaOn() ? st.metaLinks : null;
        if (x[1] && x[1].error) { UI.failLine(box, 'the ads', said(x[1].error), function () { openReport(id, true); }); return; }
        st.client = (x[0] && x[0].data) || { id: st.open.client_id, name: '' };
        if (x[1]) { st.ads = x[1].data || []; sortAds(); }
        /* White label is offered only where it can be chosen: a white-label
           client holding a brand (2026-10-22, RPT-2). */
        st.wlBrands = 0;
        if (!(st.client.white_label && st.open.status !== 'published' && bridge.may && bridge.may('reports.whitelabel', 'work'))) { paintEditor(); return; }
        return db.rpc('client_brands_list', { p_client: st.open.client_id }).then(function (b) {
          st.wlBrands = ((b && b.data && b.data.brands) || []).filter(function (q) { return q.active || q.id === st.open.brand_id; }).length;
        }).catch(function () { st.wlBrands = 0; }).then(function () { paintEditor(); });
      });
    }).catch(function (e) {
      /* A dropped connection is said, never an endless skeleton
         (2026-10-22, RPT-3). */
      UI.failLine(host.querySelector('.rp-editbox'), 'the report', said(e), function () { openReport(id, true); });
    });
  }

  /* The white-label client whose wide logo the report carries (2026-10-07),
     while it is still ticked and the report's brand takes it, or null (a
     brand set to ADspace's logo). A refused read leaves the head as it was:
     the PDF reads its own. */
  function labelOf(cid, brand) {
    if (!cid) return Promise.resolve(null);
    return Promise.all([
      db.from('clients').select('id, name, white_label').eq('id', cid).maybeSingle(),
      brand ? db.rpc('client_brands_list', { p_client: cid }) : Promise.resolve(null)
    ]).then(function (x) {
      var c = x[0] && !x[0].error && x[0].data;
      var bs = (x[1] && x[1].data && x[1].data.brands) || [];
      var b = bs.filter(function (y) { return y.id === brand; })[0];
      return c && c.white_label && !(b && b.logo === 'adspace') ? c : null;
    }).catch(function () { return null; });
  }
  /* Meta checks (2026-10-10; the user: Meta's figures "not really tally",
     so Import from Meta and the audit against Meta are hidden until fixed,
     and typing the figures by hand works as before): on only while the
     Business setting Meta checks is On (`meta_checks`, from a day) and the
     person holds Reports: Meta import and audit (a granted part). The
     database answers the same (`meta_checks_on()`): off, no report waits on
     Meta. */
  function metaOn() {
    var M = window.ADspaceMoney;
    var on = M && M.setting ? Number(M.setting('meta_checks')) === 1 : false;
    return on && !!(bridge.may && bridge.may('reports.meta', 'work'));
  }
  /* The Meta assets the report's client (or its brand) is linked to
     (2026-10-08), read once a report opens: Import from Meta and the audit
     are drawn only where there is one, and only while Meta checks are on
     (`st.meta`); Pictures from Meta wherever there is one, whatever the
     switch (`st.metaLinks`; 2026-10-13, the user: the audit "inaccurate",
     the pictures needed without it). A refused read draws no button. */
  function metaOf(cid, brand) {
    if (!cid) return Promise.resolve(null);
    return db.rpc('meta_links_list', { p_client: cid }).then(function (q) {
      var d = (q && q.data) || {};
      if ((q && q.error) || d.error) return null;
      return (d.links || []).filter(function (l) { return (l.brand_id || null) === (brand || null); })[0] || null;
    }).catch(function () { return null; });
  }
  function editable() { return st.open && st.open.status === 'draft' && may('work'); }
  /* Colleagues' names, read once, for the reviewer a report names. */
  var namesReady = null;
  function loadNames() {
    if (!namesReady) namesReady = db.from('team_members').select('id, name').then(function (r) {
      st.names = {};
      ((r && r.data) || []).forEach(function (m) { st.names[m.id] = m.name; });
    }).catch(function () { st.names = st.names || {}; namesReady = null; });
    return namesReady;
  }
  function nameOf(id) { return (st.names || {})[id] || ''; }
  function myId() { var m = me(); return m && m.id; }
  function isAdmin() { var m = me(); return Boolean(m && (m.is_admin || m.role === 'admin')); }
  /* A step read, not edited (a report in review and after): the record's
     own facts card, one section a group, each label beside its value
     (the user, 2026-10-02: the labels stood over their values at the card's
     edge). Text a person wrote keeps its lines. */
  /* A commentary part the PDF numbers reads numbered here too (the user,
     2026-11-03): a point a line, 1, 2, 3, and a line indented or opening
     with a dash its sub-point, a, b, c, read by the PDF's own pointTree. */
  var NUMBERED = { worked: 1, fix: 1, focus: 1, improve: 1, actions: 1, performed_well: 1, why_well: 1,
    underperformed: 1, opportunities: 1, improvements: 1, next_actions: 1 };
  function pointsHtml(v) {
    var M = window.ADspaceSmReport, pts = M && M.pointTree ? M.pointTree(v) : null;
    if (!pts || !pts.length) return null;
    return '<ol class="rp-pts">' + pts.map(function (pt) {
      return '<li>' + esc(pt.t) + (pt.sub.length ? '<ol class="rp-pts-sub">' + pt.sub.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  /* A box of points shown as its numbered reading until its pen is pressed.
     Every value set from outside (Write with AI, Undo, an audit's Apply)
     draws the reading again through the box's own value. */
  function readFirst(el) {
    var host = el.parentNode, label = host.querySelector('label[for="' + el.id + '"]');
    var read = document.createElement('div');
    read.className = 'rp-ptread';
    read.innerHTML = '<div class="rp-ptbox"></div><button class="iconbtn rp-ptpen" type="button" aria-label="' +
      esc('Edit ' + (label ? label.textContent : 'points')) + '">' + PEN_MARK + '</button>';
    host.insertBefore(read, el);
    var editing = false;
    var paint = function () {
      var html = editing ? null : pointsHtml(el.value);
      read.hidden = !html; el.hidden = !!html;
      if (html) read.querySelector('.rp-ptbox').innerHTML = html;
    };
    var open = function () {
      editing = true; paint();
      el.focus();
      if (window.ADspaceGrow) window.ADspaceGrow.fit(el);
    };
    var proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    Object.defineProperty(el, 'value', { configurable: true,
      get: function () { return proto.get.call(el); },
      set: function (v) { proto.set.call(el, v); paint(); } });
    /* Opened as the press goes down, before the box left closes and the
       page moves under the finger; a key on the pen opens it as a click. */
    read.addEventListener('pointerdown', function (e) { if (e.button === 0 && !e.target.closest('a')) { e.preventDefault(); open(); } });
    read.addEventListener('click', function (e) { if (!editing && !e.target.closest('a')) open(); });
    if (label) label.addEventListener('click', function (e) { if (el.hidden) { e.preventDefault(); open(); } });
    /* A box left by a press elsewhere closes once the press is done, so
       the page never moves under it (Save below it moved up and the press
       landed on nothing). */
    el.addEventListener('blur', function () {
      editing = false;
      if (!pressing) { paint(); return; }
      document.addEventListener('pointerup', function () { setTimeout(paint, 0); }, { once: true });
      setTimeout(paint, 1500);
    });
    paint();
  }
  var pressing = false;
  document.addEventListener('pointerdown', function () { pressing = true; }, true);
  document.addEventListener('pointerup', function () { setTimeout(function () { pressing = false; }, 0); }, true);
  document.addEventListener('pointercancel', function () { pressing = false; }, true);
  function factsCard(sections) {
    return '<div class="ovcard rp-read">' + sections.filter(function (x) { return x.rows.length; }).map(function (x) {
      return '<div class="ovsec">' + (x.title ? '<div class="ovsec-head"><h3>' + esc(x.title) + '</h3></div>' : '') +
        '<dl class="ovfacts rp-facts">' + x.rows.map(function (r) {
          var pts = r[2] ? pointsHtml(r[1]) : null;
          return '<div><dt>' + esc(r[0]) + '</dt>' + (pts ? '<dd>' + pts + '</dd>' : '<dd class="is-pre">' + esc(r[1]) + '</dd>') + '</div>';
        }).join('') + '</dl></div>';
    }).join('') + '</div>';
  }

  /* What each step holds, in the words its button says under its name. */
  /* What the commentary holds, against what it can hold. An accounts report
     counts its summary and one block a platform (the user, 2026-10-01:
     findings are read platform by platform); an ads report its four fields. */
  function socialGroups() {
    var M = window.ADspaceSmReport;
    if (!M || !M.model) return [];
    /* The model marks each post with its group, so it is given copies: the
       rows the page holds stay plain data. */
    var copy = function (x) { return Object.assign({}, x); };
    var mdl = M.model({ report: st.open || {}, platforms: st.platforms.map(copy), posts: st.posts.map(copy) });
    return mdl.groups.map(function (g) { return { label: g.label, lead: g.accounts[0], top: M.topOf(g, 3) }; });
  }
  var PLAT_FIELDS = [['summary', 'Summary line'], ['worked', 'What worked'], ['improve', 'Areas to improve'], ['actions', 'Focus for next month']];
  function commentaryState() {
    var r = st.open || {}, ins = r.insights || {};
    var has = function (v) { return String(v || '').trim() !== ''; };
    if (r.kind === 'ads') {
      return { n: TEXT.ads.filter(function (x) { return has(x[0] === 'intro' ? (r.intro || ins.executive_summary) : ins[x[0]]); }).length, of: 4 };
    }
    var groups = socialGroups();
    var n = has(r.intro || ins.executive_summary) ? 1 : 0;
    groups.forEach(function (g) { if (PLAT_FIELDS.some(function (f) { return has(g.lead[f[0]]); })) n++; });
    return { n: n, of: 1 + groups.length };
  }
  /* Every amount the Advertising Report's commentary states is one the
     report itself holds (2026-11-13: Example Stone's October summary read
     S$11.62 a lead where its own tables read S$12.19). The figures it may
     say: each ad's spend, cost per result and purchase value; each
     objective's spend and cost per result, every ad counted (and with a
     marked ad left out, as the comparison reads it); the account's spend;
     the period before's; and the change between the two. An amount with no
     cents is a budget or a benchmark the notes gave, and is left alone. */
  function figureSlips() {
    var r = st.open || {};
    if (r.kind !== 'ads') return [];
    var t = r.ads_totals || {}, ok = [];
    var c = function (n) { return Math.round(n * 100) / 100; };
    var add = function (n) { if (isFinite(n) && n !== null && n !== '') ok.push(c(Number(n))); };
    var groups = {};
    var labelOf = function (a) {
      if (a.result_label) return a.result_label;
      var ls = [];
      st.ads.forEach(function (b) { if (b.result_label && (b.platform || 'meta') === (a.platform || 'meta') && b.objective === a.objective && ls.indexOf(b.result_label) < 0) ls.push(b.result_label); });
      return ls.length === 1 ? ls[0] : '';
    };
    st.ads.forEach(function (a) {
      var sp = Number(a.spend) || 0, res = Number(a.results) || 0;
      add(sp); if (a.purchase_value != null) add(a.purchase_value);
      if (a.cpr != null) add(a.cpr);
      if (res) add(sp / res);
      if (Number(a.reach)) add(sp / Number(a.reach) * 1000);
      [[a.platform || 'meta', a.objective, labelOf(a)].join('|'), [a.platform || 'meta', a.objective].join('|')].forEach(function (k, i) {
        [k, k + (adErr(a) ? '|x' : '|ok')].forEach(function (kk, j) {
          if (j && adErr(a)) return;
          var g = groups[kk + '#' + i] || (groups[kk + '#' + i] = { sp: 0, res: 0, obj: a.objective });
          g.sp += sp; g.res += res;
        });
      });
    });
    var prevG = t.prev_groups || {};
    Object.keys(groups).forEach(function (k) {
      var g = groups[k], p = prevG[g.obj];
      add(g.sp); if (g.res) add(g.sp / g.res);
      if (p && p.spend != null) {
        add(Math.abs(g.sp - p.spend));
        if (g.res && p.results) add(Math.abs(g.sp / g.res - p.spend / p.results));
      }
    });
    Object.keys(prevG).forEach(function (k) { var p = prevG[k] || {}; add(p.spend); if (p.results) add(p.spend / p.results); });
    [t, t.tiktok || {}].forEach(function (x) {
      add(x.spend); add(x.prev_spend);
      if (x.spend != null && x.prev_spend != null) add(Math.abs(x.spend - x.prev_spend));
    });
    /* What a reach objective cost a thousand, and what a Sales objective
       returned for each ringgit (ROAS said as money), each objective's. */
    var gr = {};
    st.ads.forEach(function (a) {
      var k = (a.platform || 'meta') + '|' + a.objective, g = gr[k] || (gr[k] = { sp: 0, reach: 0, pv: 0, pvsp: 0 });
      g.sp += Number(a.spend) || 0; g.reach += Number(a.reach) || 0;
      if (a.purchase_value != null) { g.pv += Number(a.purchase_value) || 0; g.pvsp += Number(a.spend) || 0; if (Number(a.spend)) add(Number(a.purchase_value) / Number(a.spend)); }
    });
    Object.keys(gr).forEach(function (k) { var g = gr[k]; if (g.reach) add(g.sp / g.reach * 1000); if (g.pvsp) add(g.pv / g.pvsp); });
    Object.keys(prevG).forEach(function (k) { var p = prevG[k] || {}; if (p.results) add(p.spend / p.results * 1000); });
    /* What the ads that brought nothing spent between them, in all and by
       objective. */
    var none = {};
    st.ads.forEach(function (a) { if (!Number(a.results)) { var k = a.objective || ''; none[k] = (none[k] || 0) + (Number(a.spend) || 0); none[''] = (none[''] || 0) + (k ? Number(a.spend) || 0 : 0); } });
    Object.keys(none).forEach(function (k) { add(none[k]); });
    /* A few ads named together: what they spent between them. */
    var sp = st.ads.map(function (a) { return Number(a.spend) || 0; }), n = sp.length;
    if (n <= 40) {
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
        add(sp[i] + sp[j]);
        for (var k3 = j + 1; k3 < n; k3++) {
          add(sp[i] + sp[j] + sp[k3]);
          for (var k4 = k3 + 1; k4 < n; k4++) add(sp[i] + sp[j] + sp[k3] + sp[k4]);
        }
      }
    }
    /* The period before, as its own report said it. */
    if (!(st.prevText && st.prevText.id === r.id)) return null;
    var prev = st.prevText.text;
    String(prev).replace(/(?:S\$|RM)\s?(\d[\d,]*\.\d{2})(?!\d)/g, function (all, n2) { add(Number(n2.replace(/,/g, ''))); return all; });
    var ins = r.insights || {}, slips = [];
    var fields = [['intro', 'Summary', r.intro || ins.executive_summary]].concat(TEXT.ads.slice(1).concat(TEXT_MORE).map(function (f) { return [f[0], f[1], ins[f[0]]]; }));
    /* The Next Batch page prints what each suggestion added will do and
       why (2026-11-13): its amounts are held to the same figures. */
    var nb = nbOf(r);
    if (nb && r.next_batch_print !== false) nb.items.filter(function (i) { return i.added; }).forEach(function (i) {
      fields.push(['next', 'Next Batch', [i.plan, i.why].concat(i.points || []).join('\n')]);
    });
    fields.forEach(function (f) {
      String(f[2] || '').replace(/(S\$|RM)\s?(\d[\d,]*\.\d{2})(?!\d)/g, function (all, cur, n) {
        var v = Number(n.replace(/,/g, ''));
        /* Meta rounds each ad to the sen, so a sum may sit a few sen off. */
        var known = ok.some(function (k) { return Math.abs(k - v) <= Math.max(0.011, v * 0.0005); });
        if (!known && !slips.some(function (s) { return s.amount === all && s.where === f[1]; })) slips.push({ amount: all.replace(/\s/, ' '), where: f[1] });
        return all;
      });
    });
    return slips;
  }
  /* The period before's report, read once a report is open, for the
     figures its commentary gave. */
  function loadPrevText(r, done) {
    if (r.kind !== 'ads' || (st.prevText && st.prevText.id === r.id) || st.prevAsk === r.id) return;
    st.prevAsk = r.id;
    /* The report the previous period names, else the latest before it. */
    var pf = (r.ads_totals || {}).prev_from;
    var q = db.from('sm_reports').select('intro, insights').eq('client_id', r.client_id).eq('kind', 'ads');
    q = pf ? q.eq('id', pf) : q.lt('period_end', r.period_start).order('period_end', { ascending: false }).limit(1);
    if (!pf) q = r.brand_id ? q.eq('brand_id', r.brand_id) : q.is('brand_id', null);
    q.then(function (res) {
      var p = (res.data || [])[0];
      st.prevText = { id: r.id, text: p ? [p.intro].concat(Object.values(p.insights || {})).join('\n') : '' };
      if (st.open && st.open.id === r.id && done) done();
    }).catch(function () { st.prevText = { id: r.id, text: '' }; if (done) done(); });
  }
  /* Figures add up (2026-11-17, Example Employment: Step 1 read RM 1,542.54 spent while
     its objectives added up to RM 1,988.48, and nothing said so; the user:
     "whats the purpose of the audit seriously??"). Needs no Meta: Step 1
     never below what its ads add up to, each ad account's figures held and
     added up, the previous period's objectives within its amount spent, and
     the previous period as the published report it came from gave it.
     Step 1 above its ads is not held: an ad with no results is left out of
     an import. Each holds Submit and Publish, with a one-press fix where
     the report holds the answer. */
  function sumIssues() {
    var r = st.open || {}, out = [];
    if (r.kind !== 'ads') return { issues: out, pending: false };
    var t = r.ads_totals || {}, ids = acctIdsOf(), ok = function (v) { return v != null && v !== '' && !isNaN(Number(v)); };
    /* A total held against the sum of its parts: each part is rounded to
       the sen on its own (an ad's, an objective's spend), so the sum may
       stand up to half a sen a part above the account's own total, which
       Meta rounds once (2026-11-18: Example Heights's previous period read
       RM 3,401.38 against three objectives adding up to RM 3,401.40, and
       the report could not be submitted). `parts` is how many were added;
       the total is rounded once too, so the two stand at most half a sen
       for each part and half for the total apart. */
    var under = function (held, sum, parts) { return ok(held) && Number(held) < sum - 0.005 * ((parts || 0) + 1) - 1e-9; };
    var differs = function (a, b, money) { return ok(a) !== ok(b) || (ok(a) && Math.abs(Number(a) - Number(b)) > (money ? 0.005 : 0.5)); };
    var put = function (words, label, nt) { out.push({ words: words, fix: nt ? { label: label, totals: nt } : null }); };
    var su = acctSums(null);
    var step = (stepsOf(r).filter(function (x) { return x[0] === 'figures'; })[0] || [0, 'Step 1'])[1];
    var fill = function (accts) {
      var a = Object.assign({}, accts);
      ids.forEach(function (id) { if (!a[id]) { var s0 = acctSums(id); a[id] = { name: acctName(id), reach: null, impressions: s0.impressions, spend: s0.spend }; } });
      return withAccounts(t, a);
    };
    if (ids.length > 1) {
      var accts = t.accounts || {};
      if (!Object.keys(accts).length) {
        if (under(t.spend, su.spend, su.n) || under(t.impressions, su.impressions)) {
          put('Amount spent reads ' + money2(t.spend) + ' and impressions ' + fmt(t.impressions) + '; the ads from ' + ids.length +
            ' ad accounts add up to ' + money2(su.spend) + ' and ' + fmt(su.impressions) + ' impressions.', 'Combine ad accounts', fill(legacyAccounts(t, ids)));
        }
      } else {
        ids.forEach(function (id) {
          var a = accts[id], s0 = acctSums(id);
          if (!a) { put(acctName(id) + ' has no figures in ' + step + '.', 'Fill from its ads', fill(accts)); return; }
          if (under(a.spend, s0.spend, s0.n) || under(a.impressions, s0.impressions)) {
            var a2 = Object.assign({}, accts); a2[id] = Object.assign({}, a, { spend: Math.max(Number(a.spend) || 0, s0.spend), impressions: Math.max(Number(a.impressions) || 0, s0.impressions) });
            put(acctName(id) + ' reads ' + money2(a.spend) + ' spent and ' + fmt(a.impressions) + ' impressions; its ads add up to ' + money2(s0.spend) + ' and ' + fmt(s0.impressions) + ' impressions.', 'Use its ads\' totals', withAccounts(t, a2));
          }
        });
        var nt = withAccounts(t, accts);
        if (Object.keys(accts).length === ids.length && (differs(t.spend, nt.spend, true) || differs(t.impressions, nt.impressions))) {
          put('Amount spent reads ' + money2(t.spend) + '; its ad accounts add up to ' + money2(nt.spend) + '.', 'Combine ad accounts', nt);
        }
      }
    } else if (under(t.spend, su.spend, su.n) || under(t.impressions, su.impressions)) {
      put('Amount spent reads ' + money2(t.spend) + ' and impressions ' + fmt(t.impressions) + '; the ads add up to ' + money2(su.spend) + ' and ' + fmt(su.impressions) + ' impressions.',
        'Use the ads\' totals', Object.assign({}, t, { spend: Math.max(Number(t.spend) || 0, su.spend), impressions: Math.max(Number(t.impressions) || 0, su.impressions) }));
    }
    var tk = t.tiktok || {}, tkAds = st.ads.filter(function (a) { return adPlat(a) === 'tiktok'; });
    if (tkAds.length) {
      var ts = { spend: 0, impressions: 0 };
      tkAds.forEach(function (a) { ts.spend += Number(a.spend) || 0; ts.impressions += Number(a.impressions) || 0; });
      ts.spend = Math.round(ts.spend * 100) / 100;
      if (under(tk.spend, ts.spend, tkAds.length) || under(tk.impressions, ts.impressions)) {
        put('TikTok\'s amount spent reads ' + money2(tk.spend) + '; its ads add up to ' + money2(ts.spend) + '.', 'Use the ads\' totals',
          Object.assign({}, t, { tiktok: Object.assign({}, tk, { spend: Math.max(Number(tk.spend) || 0, ts.spend), impressions: Math.max(Number(tk.impressions) || 0, ts.impressions) }) }));
      }
    }
    if (r.first_month) return { issues: out, pending: false };
    var src = st.prevSrc && st.prevSrc.id === r.id && st.prevSrc.key === prevKey(r) ? st.prevSrc : null;
    if (src && src.failed) {
      put('The published report for the previous period could not be read, so its figures were not compared. Refresh the page to check again.');
      return { issues: out, pending: false };
    }
    var take = src && src.pv ? Object.assign({}, t, src.pv, { prev_from: src.from, tiktok: src.pv.tiktok || t.tiktok ? Object.assign({}, t.tiktok || {}, src.pv.tiktok || {}) : undefined }) : null;
    if (take && !take.tiktok) delete take.tiktok;
    var gs = 0, gn = 0;
    Object.keys(t.prev_groups || {}).forEach(function (k) { var g = t.prev_groups[k] || {}; if (ok(g.spend)) { gs += Number(g.spend); gn++; } });
    if (gn && under(t.prev_spend, gs, gn)) {
      put('The previous period\'s objectives add up to ' + money2(gs) + '; its amount spent is ' + money2(t.prev_spend) + '.', 'Use that report\'s figures', take);
    }
    if (src && src.pv) {
      var pv = src.pv, what = [];
      if (pv.prev_start !== String(t.prev_start || '').slice(0, 10) || pv.prev_end !== String(t.prev_end || '').slice(0, 10)) what.push('the dates differ');
      if (differs(t.prev_reach, pv.prev_reach)) what.push('reach reads ' + fmt(t.prev_reach) + ' here and ' + fmt(pv.prev_reach) + ' in the report');
      if (differs(t.prev_impressions, pv.prev_impressions)) what.push('impressions read ' + fmt(t.prev_impressions) + ' here and ' + fmt(pv.prev_impressions) + ' in the report');
      if (differs(t.prev_spend, pv.prev_spend, true)) what.push('amount spent reads ' + money2(t.prev_spend) + ' here and ' + money2(pv.prev_spend) + ' in the report');
      var pg = t.prev_groups || {}, rg = pv.prev_groups || {};
      Object.keys(rg).concat(Object.keys(pg)).filter(function (k, i, a) { return a.indexOf(k) === i; }).forEach(function (k) {
        var x = pg[k] || {}, y = rg[k] || {};
        if (differs(x.spend, y.spend, true) || differs(x.results, y.results)) what.push((OBJ_WORD[k] || k) + ' reads ' + money2(x.spend) + ' here and ' + money2(y.spend) + ' in the report');
      });
      if (what.length) put('The previous period differs from the published ' + src.word + ' report: ' + what.join('; ') + '.', 'Use that report\'s figures', take);
    }
    return { issues: out, pending: !src };
  }
  function sumFix(box, b, x) {
    var r = st.open, before = r.ads_totals || {}, m = box.querySelector('[data-m="check"]');
    if (!x || !x.fix) return;
    b.disabled = true;
    var put = function (val) {
      return db.from('sm_reports').update({ ads_totals: val }).eq('id', r.id).select('*').then(function (res) {
        if (res.error || !(res.data || []).length) throw res.error || new Error('Not saved. The database refused the request.');
        st.open = res.data[0];
      });
    };
    put(x.fix.totals).then(function () {
      fileReport('report.saved', 'Figures · ' + x.fix.label);
      paintSteps(); paintCheck(box);
      undoBar('Figures corrected.', box.querySelector('.rp-checks'), function () {
        return put(before).then(function () { fileReport('report.saved', 'Figures · ' + x.fix.label + ' undone'); paintSteps(); paintCheck(box); });
      });
    }).catch(function (e) { b.disabled = false; say(m, said(e), 'err'); });
  }
  function prevKey(r) {
    var t = r.ads_totals || {};
    return [t.prev_from || '', t.prev_start || '', t.prev_end || '', r.first_month ? 1 : 0].join('|');
  }
  /* The report the previous period came from: the one it names, else the
     published one of the same client, brand and period. */
  function loadPrevSrc(r, done) {
    var key = prevKey(r), t = r.ads_totals || {};
    if (st.prevSrc && st.prevSrc.id === r.id && st.prevSrc.key === key) return;
    if (st.prevSrcAsk === r.id + key) return;
    st.prevSrcAsk = r.id + key;
    var fin = function (from, pv) {
      st.prevSrcAsk = null;
      st.prevSrc = { id: r.id, key: key, from: from, pv: pv, word: t.prev_start ? periodWord(t.prev_start, t.prev_end) : '' };
      if (pv && pv.prev_start) st.prevSrc.word = periodWord(pv.prev_start, pv.prev_end);
      if (st.open && st.open.id === r.id && done) done();
    };
    if (r.first_month || (!t.prev_from && !(t.prev_start && t.prev_end))) { fin(null, null); return; }
    if (!t.prev_from && t.prev_typed) { fin(null, null); return; }
    var found = t.prev_from ? Promise.resolve(t.prev_from) : (function () {
      var q = db.from('sm_reports').select('id').eq('client_id', r.client_id).eq('kind', 'ads')
        .eq('period_start', String(t.prev_start).slice(0, 10)).eq('period_end', String(t.prev_end).slice(0, 10)).limit(1);
      q = r.brand_id ? q.eq('brand_id', r.brand_id) : q.is('brand_id', null);
      return q.then(function (res) { if (res.error) throw res.error; return ((res.data || [])[0] || {}).id || null; });
    }());
    /* A read that failed is never taken for no report: the check says so
       and Submit stays held (audit 2026-11-24). */
    found.then(function (id) {
      if (!id) { fin(null, null); return; }
      return prevOfReport(id, true).then(function (pv) { fin(id, pv); });
    }).catch(function () {
      st.prevSrcAsk = null;
      st.prevSrc = { id: r.id, key: key, failed: true };
      if (st.open && st.open.id === r.id && done) done();
    });
  }
  function slipWords(slips) {
    var by = {};
    slips.forEach(function (s) { (by[s.where] = by[s.where] || []).push(s.amount); });
    return Object.keys(by).map(function (w) { return by[w].join(', ') + ' in ' + w; }).join('; ');
  }
  /* Reach is entered once Step 1 holds it, or each ad account its own. */
  function reachHeld() {
    var t = (st.open || {}).ads_totals || {}, ids = acctIdsOf();
    if (ids.length > 1) return ids.every(function (id) { var a = (t.accounts || {})[id]; return a && a.reach != null && a.reach !== ''; });
    return t.reach != null;
  }
  function stepDone(k) {
    var r = st.open || {}, t = r.ads_totals || {};
    if (k === 'accounts') return st.platforms.length > 0;
    if (k === 'posts') return st.posts.length > 0;
    if (k === 'ads') return st.ads.length > 0;
    if (k === 'figures') return reachHeld();
    /* Done once every block is written; part written reads n of N with
       the empty mark, never the done tick (2026-10-22, RPT-8). */
    if (k === 'text') { var cs = commentaryState(); return cs.n > 0 && cs.n >= cs.of; }
    if (k === 'next') { var nb = nbOf(r); return !!(nb && nb.items.length); }
    return r.status && r.status !== 'draft';
  }
  function stepNote(k) {
    var r = st.open || {};
    if (k === 'accounts') return st.platforms.length ? plural(st.platforms.length, 'account') : 'None';
    if (k === 'posts') return st.posts.length ? plural(st.posts.length, 'post') : 'None';
    if (k === 'ads') {
      var nErr = st.ads.filter(adErr).length;
      return st.ads.length ? plural(st.ads.length, 'ad') + (nErr ? ' · ' + nErr + ' marked as ad error' : '') : 'None';
    }
    if (k === 'figures') return reachHeld() ? 'Reach entered' : 'Reach not entered';
    if (k === 'text') { var cs = commentaryState(); return cs.n ? cs.n + ' of ' + cs.of + ' written' : 'Not written'; }
    if (k === 'next') return nbNote();
    return (STATUS[r.status] || STATUS.draft)[0];
  }

  /* The head says what the report is in one line, then each fact under its
     own label (the user, 2026-10-07: "So many info here yet only in two
     sentences"). A fact with nothing to say is left out. */
  function headFacts(r, live) {
    var f = [['Version', String(r.version_no)]];
    if (live) f.push(['Client portal', live.version_no === r.version_no ? 'This version' : 'Version ' + live.version_no]);
    /* Sent is set where it is read (the user, 2026-10-07: "the mark as sent
       card is missing?"): Mark as sent, else the day with its pen. */
    if (r.status === 'published') f.push(['Sent', r.sent_on ? dayWord(r.sent_on) : 'Not sent',
      !may('work') ? '' : r.sent_on
        ? '<button class="linkbtn rp-sentfact" type="button" data-a="sentfact" aria-label="Change sent date">' + esc(dayWord(r.sent_on)) + ' ' + PEN_MARK + '</button>'
        : '<span class="rp-sendacts"><button class="btn btn-sm rp-sentnow" type="button" data-a="sentfact">Mark as sent</button>' +
          '<button class="btn btn-sm rp-wasend" type="button" data-a="wasend" data-gate="whatsapp" hidden>Send on WhatsApp</button></span>']);
    if (r.brand_name) f.push(['For', r.brand_name]);
    if (r.on_request) f.push(['Requested', 'By the client']);
    if (st.partner) f.push(['Logo', st.partner.name]);
    return '<dl class="facts rp-facts">' + f.map(function (x) {
      return '<div><dt>' + esc(x[0]) + '</dt><dd>' + (x[2] || esc(x[1])) + '</dd></div>';
    }).join('') + '</dl>';
  }

  function paintEditor() {
    var r = st.open;
    var box = st.host && st.host.querySelector('.rp-editbox');
    if (!box || !r || !r.client_id) { openReport(r ? r.id : '', true); return; }
    if (!st.step || !stepsOf(r).some(function (s) { return s[0] === st.step; })) st.step = firstStep();
    var live = (st.openVersions || []).filter(function (v) { return !v.withdrawn_at; })[0];
    box.innerHTML = '<section class="panel rp-head">' +
      '<div class="rp-head-top">' +
      /* The client's disc, as every record heads itself (2026-11-03). */
      '<span class="rec-mark' + (st.client.logo_url ? ' has-logo' : '') + '" aria-hidden="true">' +
        (st.client.logo_url ? '<img src="' + esc(st.client.logo_url) + '" alt="">' : esc(window.ADspaceState.initials(st.client.name || ''))) + '</span>' +
      '<div class="rp-who"><div class="rec-name"><h2>' + esc(st.client.name || 'Report') + '</h2></div>' +
      '<p class="rp-meta">' + esc(TYPE_WORD[r.kind] || '') + ' · ' + esc(periodWord(r.period_start, r.period_end)) + '</p></div>' +
      '<div class="rp-ctl">' + chip(r.status) +
        /* On a narrow pane the verb gives way and the button reads PDF, so
           the state, the file and the ⋯ sit beside the name on one line. */
        '<button class="btn btn-sm btn-icon rp-pdf" type="button" data-a="pdf" aria-label="Preview PDF">' +
          '<span class="rp-pdf-long">Preview PDF</span><span class="rp-pdf-short">PDF</span> ' + ICON.out + '</button>' +
        moreMenu(r, live) + '</div></div>' +
      headFacts(r, live) +
      (r.status === 'draft' && r.return_note ? '<p class="rp-note is-warn"><b>Sent back:</b> ' + esc(r.return_note) + '</p>' : '') +
      '<div class="msg" data-m="head"></div></section>' +
      '<nav class="rp-steps" aria-label="Steps"></nav>' +
      '<div class="rp-stepbox"></div>';
    wireHead(box);
    if (st.askSent === r.id) askSent();
    paintSteps();
    paintStep();
  }

  function paintSteps() {
    var nav = st.host && st.host.querySelector('.rp-steps');
    if (!nav || !st.open) return;
    nav.innerHTML = stepsOf(st.open).map(function (s, i) {
      var on = s[0] === st.step, done = s[0] !== 'check' && stepDone(s[0]);
      return '<button class="rp-step' + (on ? ' is-on' : '') + (done ? ' is-done' : '') + '" type="button" data-step="' + s[0] + '"' +
        (on ? ' aria-current="step"' : '') + '>' +
        '<span class="rp-step-n" aria-hidden="true">' + (done ? ICON.tick : String(i + 1)) + '</span>' +
        '<span class="rp-step-t"><b>' + esc(s[1]) + '</b><small>' + esc(stepNote(s[0])) + '</small></span></button>';
    }).join('');
    Array.prototype.forEach.call(nav.querySelectorAll('.rp-step'), function (b) {
      b.addEventListener('click', function () { goStep(b.getAttribute('data-step')); });
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(nav);
  }
  function goStep(k) {
    st.step = k;
    if (bridge.setUrl) bridge.setUrl();
    paintSteps();
    paintStep();
    var nav = st.host.querySelector('.rp-steps');
    if (nav && nav.getBoundingClientRect().top < 0) nav.scrollIntoView({ block: 'start' });
  }
  function nextOf(k) {
    var s = stepsOf(st.open);
    for (var i = 0; i < s.length - 1; i++) if (s[i][0] === k) return s[i + 1];
    return null;
  }

  /* A step head keeps its import and Add on show; Select and the reads from
     Meta go behind one ⋯ at its end, each item drawn only where its button
     was (2026-10-20, RPT-2: five acts took three rows on a phone). */
  function secMore(items) {
    items = items.filter(Boolean);
    if (!items.length) return '';
    return '<span class="kmenu-wrap rp-sec-more"><button class="kmenu-btn" type="button" aria-label="More" aria-haspopup="true" aria-expanded="false">' + ICON.more + '</button>' +
      '<div class="kmenu" hidden>' + items.map(function (it) {
        return window.ADspaceMenu.item(it[0], it[1], null, null, it[2]);
      }).join('') + '</div></span>';
  }
  /* What a press on a ⋯ item shows while it reads: the ⋯ rests and the
     section's line says so; a button on show says it on itself. */
  function busy(btn, line, words) {
    var wrap = btn.classList.contains('kmenu-item') && btn.closest('.kmenu-wrap');
    if (wrap) {
      var mb = wrap.querySelector('.kmenu-btn');
      shutMenus();
      if (mb) mb.disabled = true;
      say(line, words);
      return function () { if (mb) mb.disabled = false; if (line && line.textContent === words) say(line, ''); };
    }
    var was = btn.innerHTML;
    btn.disabled = true; btn.textContent = words;
    return function () { btn.disabled = false; btn.innerHTML = was; };
  }
  /* The ⋯ leaves once nothing in it can be pressed. */
  function moreLeaves(item) {
    var wrap = item && item.closest('.rp-sec-more');
    if (!wrap) return;
    wrap.hidden = !Array.prototype.some.call(wrap.querySelectorAll('.kmenu-item'), function (x) { return !x.hidden; });
  }
  /* The control a sheet hands focus back to: the ⋯ for one of its items. */
  function openerOf(btn) {
    var wrap = btn.classList.contains('kmenu-item') && btn.closest('.kmenu-wrap');
    return (wrap && wrap.querySelector('.kmenu-btn')) || btn;
  }

  /* A figure's word, drawn only in a narrow pane where its column's head is
     hidden, so a bare figure keeps its meaning (2026-10-20, RPT-3). */
  function unit(w) { return w ? '<span class="rp-unit"> ' + esc(w) + '</span>' : ''; }

  /* The step forward's words, as every step's foot reads them: Next: and
     the step it saves into (2026-10-22, RPT-7). */
  function nextWord() { var n = nextOf(st.step); return n ? 'Next: ' + n[1] : 'Save and continue'; }
  /* One step at a time. Each ends on the move to the next, named for it. */
  function paintStep() {
    var box = st.host.querySelector('.rp-stepbox');
    if (!box) return;
    var r = st.open, ed = editable(), k = st.step;
    /* The strip names the step; a head is drawn only where it holds the
       step's own acts (ux-audit RPT-9). */
    var head = function (title, acts) {
      return acts ? '<div class="rp-sec-head"><h3 class="ovsec-title">' + esc(title) + '</h3><span class="rp-sec-acts">' + acts + '</span></div>' : '';
    };
    var next = nextOf(k);
    var foot = next && (!ed || (k !== 'text' && k !== 'figures'))
      ? '<div class="rp-stepfoot"><button class="btn' + (ed && k !== 'next' ? ' btn-primary' : '') + '" type="button" data-a="next">Next: ' + esc(next[1]) + '</button></div>' : '';
    if (k === 'accounts') {
      box.innerHTML = '<div class="rp-sec">' + head('Accounts', ed ? '<button class="btn btn-sm" type="button" data-a="addacc">' + ICON.plus + 'Add account</button>' : '') +
        '<div class="rp-accs"></div></div>' + foot;
      paintAccounts();
    } else if (k === 'posts') {
      box.innerHTML = '<div class="rp-sec">' + head('Posts', ed && st.platforms.length ? '<button class="btn btn-sm" type="button" data-a="paste">Import from spreadsheet</button>' +
          '<button class="btn btn-sm" type="button" data-a="addpost">' + ICON.plus + 'Add post</button>' +
          secMore([['pickposts', 'Select'], st.meta && (st.meta.page || st.meta.instagram) ? ['metaposts', 'Import from Meta'] : null]) : '') +
        (ed && st.platforms.length ? '<div class="rp-rank"><label class="field-label" for="rpRank">Rank by</label><select class="select select-sm" id="rpRank">' +
          ['views', 'reach', 'impressions', 'engagements', 'interactions'].map(function (m0) { return '<option value="' + m0 + '">' + esc(METRIC_WORD[m0]) + '</option>'; }).join('') +
          '</select><span class="msg" data-m="rank"></span></div>' : '') +
        '<div class="rp-posts"></div></div>' + foot;
      if ($('rpRank')) {
        $('rpRank').value = r.rank_metric || 'views';
        $('rpRank').addEventListener('change', function () {
          var sel = this, m = box.querySelector('[data-m="rank"]');
          db.from('sm_reports').update({ rank_metric: sel.value }).eq('id', r.id).select('*').then(function (res) {
            if (res.error || !(res.data || []).length) { say(m, said(res.error || 'The database refused the change.'), 'err'); return; }
            st.open = res.data[0]; say(m, 'Saved.', 'ok');
          });
        });
      }
      paintPosts();
    } else if (k === 'figures') {
      box.innerHTML = '<div class="rp-sec">' + head('Account figures') + '<div class="rp-totals"></div></div>' + foot;
      paintTotals();
    } else if (k === 'ads') {
      box.innerHTML = '<div class="rp-sec">' + head('Ads', ed ? '<button class="btn btn-sm" type="button" data-a="pasteads">Import from Ads Manager</button>' +
          '<button class="btn btn-sm" type="button" data-a="addad">' + ICON.plus + 'Add ad</button>' +
          secMore([['pickads', 'Select'],
            st.meta && (st.meta.ad_accounts || []).length ? ['metaads', 'Import from Meta', 'data-gate="meta:checks"'] : null,
            st.metaLinks && (st.metaLinks.ad_accounts || []).length ? ['metapics', 'Add pictures from Meta', 'data-gate="meta"'] : null]) : '') +
        '<div class="rp-ads"></div></div>' + foot;
      paintAds();
    } else if (k === 'text') {
      box.innerHTML = '<div class="rp-sec">' + head('Commentary') + '<div class="rp-text"></div></div>' + foot;
      paintText();
    } else if (k === 'next') {
      box.innerHTML = '<div class="rp-sec"><div class="rp-next"></div></div>' + foot;
      paintNext();
    } else {
      paintCheck(box);
    }
    var b;
    if ((b = box.querySelector('[data-a="next"]'))) b.addEventListener('click', function () { goStep(next[0]); });
    if ((b = box.querySelector('[data-a="addacc"]'))) { var ac = b; ac.addEventListener('click', function () { accountSheet(null, ac); }); }
    if ((b = box.querySelector('[data-a="addpost"]'))) { var ab = b; ab.addEventListener('click', function () { postSheet(null, ab); }); }
    if ((b = box.querySelector('[data-a="paste"]'))) { var pb = b; pb.addEventListener('click', function () { pasteSheet(pb); }); }
    if ((b = box.querySelector('[data-a="addad"]'))) { var ad = b; ad.addEventListener('click', function () { adSheet(null, ad); }); }
    if ((b = box.querySelector('[data-a="pasteads"]'))) { var pa = b; pa.addEventListener('click', function () { pasteAdsSheet(pa); }); }
    if ((b = box.querySelector('[data-a="metaads"]'))) { var ma = b; ma.addEventListener('click', function () { metaImport('ads', ma); }); }
    if ((b = box.querySelector('[data-a="metapics"]'))) { var mc = b; mc.addEventListener('click', function () { metaCreatives(mc); }); }
    if ((b = box.querySelector('[data-a="metaposts"]'))) { var mp = b; mp.addEventListener('click', function () { metaImport('posts', mp); }); }
    if ((b = box.querySelector('[data-a="pickads"]'))) b.addEventListener('click', function () { st.adPick = {}; paintAds(); });
    if ((b = box.querySelector('[data-a="pickposts"]'))) b.addEventListener('click', function () { st.postPick = {}; paintPosts(); });
    if ((b = box.querySelector('.rp-sec-more > .kmenu-btn'))) {
      var mb = b;
      mb.addEventListener('click', function (e) {
        e.stopPropagation();
        var menu = mb.parentNode.querySelector('.kmenu'), open = menu.hidden;
        shutMenus();
        menu.hidden = !open; mb.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(mb, menu);
      });
    }
  }

  /* The last step: what the report holds, what is still missing, and the one
     step the reader may take next. Blue only where it hands the report to
     somebody else: to a reviewer, or to the client. */
  function paintCheck(box) {
    var r = st.open;
    var rows = stepsOf(r).slice(0, 3).map(function (s) {
      var need = s[0] !== 'text' && s[0] !== 'figures';
      var done = stepDone(s[0]);
      return '<div class="rp-check' + (done ? ' is-done' : need ? ' is-missing' : '') + '">' +
        '<span class="rp-check-mark" aria-hidden="true">' + (done ? ICON.tick : '') + '</span>' +
        '<span class="rp-check-t"><b>' + esc(s[1]) + '</b><small>' + esc(stepNote(s[0]) + (!done ? (need ? ' · Required' : ' · Optional') : '')) + '</small></span>' +
        '<button class="btn btn-sm btn-quiet" type="button" data-to="' + s[0] + '">' + (editable() ? PEN_MARK + 'Edit' : 'View' + ICON.go) + '</button></div>';
    }).join('');
    var missing = stepsOf(r).slice(0, 3).filter(function (s) { return s[0] !== 'text' && s[0] !== 'figures' && !stepDone(s[0]); });
    /* An amount the commentary states that the report does not hold holds
       Submit and Publish until it is corrected (2026-11-13). */
    var slips = figureSlips(), pending = slips === null;
    if (pending) { slips = []; loadPrevText(r, function () { if (st.step === 'check' && box.isConnected) paintCheck(box); }); }
    if (slips.length) {
      rows += '<div class="rp-check is-missing" data-check="figures">' +
        '<span class="rp-check-mark" aria-hidden="true"></span>' +
        '<span class="rp-check-t"><b>Figures in the commentary</b><small>' + esc(slipWords(slips) + ' ' + (slips.length > 1 ? 'do' : 'does') + ' not match the report.') + '</small></span>' +
        '<button class="btn btn-sm btn-quiet" type="button" data-to="text">' + (editable() ? PEN_MARK + 'Edit' : 'View' + ICON.go) + '</button></div>';
    }
    /* What Step 1 and the previous period hold adds up (2026-11-17). */
    var sm = sumIssues(), sums = sm.issues;
    if (sm.pending) loadPrevSrc(r, function () { if (st.step === 'check' && box.isConnected) paintCheck(box); });
    var fixable = r.status === 'draft' && may('work');
    sums.forEach(function (x, i) {
      rows += '<div class="rp-check is-missing' + (fixable && x.fix ? ' has-fix' : '') + '" data-check="sums">' +
        '<span class="rp-check-mark" aria-hidden="true"></span>' +
        '<span class="rp-check-t"><b>Figures add up</b><small>' + esc(x.words) + '</small></span>' +
        (fixable && x.fix ? '<button class="btn btn-sm" type="button" data-sumfix="' + i + '">' + esc(x.fix.label) + '</button>'
          : '<button class="btn btn-sm btn-quiet" type="button" data-to="figures">' + (editable() ? PEN_MARK + 'Edit' : 'View' + ICON.go) + '</button>') + '</div>';
    });
    var held = slips.length || pending || sums.length || sm.pending;
    var mine = r.submitted_by && r.submitted_by === myId();
    /* A named reviewer confirms, or an admin in their place; a report
       submitted before reviewers keeps the earlier rule. */
    var named = r.status === 'review' && r.reviewer_id;
    var reviewing = named && r.reviewer_id === myId();
    var acts = [], wait = '';
    /* While the client links Meta, Submit rests until the Report audit's
       reading matches (2026-10-09); `holdSubmit` lets it go. */
    var metaHold = r.status === 'draft' && !missing.length && metaSources(r).length > 0;
    if (r.status === 'draft' && may('work')) acts.push('<button class="btn btn-go" type="button" data-a="submit"' + (missing.length || held ? ' disabled' : metaHold ? ' disabled data-meta="1"' : '') + '>Submit</button>');
    if (r.status === 'review' && may('manage') && (named ? (reviewing || isAdmin()) : (!mine || isAdmin()))) acts.push('<button class="btn btn-primary" type="button" data-a="confirm">Confirm</button>');
    if (r.status === 'confirmed' && may('manage')) acts.push('<button class="btn btn-go" type="button" data-a="publish"' + (held ? ' disabled' : '') + '>Publish</button>');
    if (r.status === 'published' && may('work')) acts.push('<button class="btn" type="button" data-a="revise">Revise</button>');
    /* Sending back is a write at Reports Work, as sm_report_return checks:
       a submitter whose group is now at View is not offered Take back
       (ux-audit RPT-2). */
    var mayReturn = may('work') && (named ? (reviewing || mine || (isAdmin() && may('manage'))) : (may('manage') || mine));
    if ((r.status === 'review' && mayReturn) || (r.status === 'confirmed' && may('manage'))) {
      acts.push('<button class="btn" type="button" data-a="return">' + (r.status === 'review' && mine && !reviewing && !(named ? isAdmin() : may('manage')) ? 'Withdraw' : 'Send back') + '</button>');
    }
    if (r.status === 'draft' && missing.length) wait = 'Add ' + missing.map(function (s) { return s[1].toLowerCase(); }).join(' and ') + ' to submit.';
    else if (slips.length && (r.status === 'draft' || r.status === 'confirmed')) wait = r.status === 'draft' ? 'Correct the figures in the commentary to submit.' : 'Send it back to correct the figures in the commentary.';
    else if (sums.length && (r.status === 'draft' || r.status === 'confirmed')) wait = r.status === 'draft' ? 'Correct the account figures to submit.' : 'Send it back to correct the account figures.';
    else if (metaHold && may('work')) wait = 'Match the figures to Meta to submit.';
    else if (named && !reviewing) wait = 'Waiting for ' + (nameOf(r.reviewer_id) || 'the reviewer') + ' to confirm.';
    else if (r.status === 'review' && mine && may('manage') && !isAdmin()) wait = 'Waiting for another manager to confirm.';
    else if (r.status === 'review' && !may('manage')) wait = 'Waiting for a manager to confirm.';
    else if (r.status === 'confirmed' && !may('manage')) wait = 'Waiting for a manager to publish.';
    var gated = r.status === 'draft' && String(r.period_start || '') >= '2026-10-01';
    box.innerHTML = '<div class="rp-sec">' +
      '<div class="ovcard rp-checks">' + rows + '</div>' +
      '<div class="ovcard rp-aicheck" data-m="aicheck" hidden></div>' +
      (acts.length || wait ? '<div class="rp-actions">' + acts.join('') + (wait ? '<span class="rp-wait"' + (metaHold && !missing.length && !held && may('work') ? ' data-meta="1"' : '') + '>' + esc(wait) + '</span>' : '') + '</div>' : '') +
      '<div class="msg" data-m="check"></div>' + keyDates(r) + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-to]'), function (b) {
      b.addEventListener('click', function () { goStep(b.getAttribute('data-to')); });
    });
    wireSteps(box);
    Array.prototype.forEach.call(box.querySelectorAll('[data-sumfix]'), function (b) {
      b.addEventListener('click', function () { sumFix(box, b, sums[Number(b.getAttribute('data-sumfix'))]); });
    });
    if (gated) loadGate(box, r);
    loadCheck(box, r);
    loadRecord(box, r);
  }

  /* The Report audit's Commentary part (the user, 2026-10-04, then
     2026-10-09): on the last step, the commentary as it stands, drafted or
     written by hand, is read against the report's own figures, and what
     does not hold is listed: where it is, the words, what the figures show,
     and the words to use. Kept with the report, so the reviewer reads the
     same check; a commentary changed since says so. A report in draft or in
     review may be checked; it uses one of the colleague's AI uses a day. */
  function commentaryNow(r) {
    var out = {}, add = function (k, v) { v = String(v == null ? '' : v).replace(/\r/g, '').trim(); if (v) out[k] = v; };
    var ins = r.insights || {};
    add('intro', r.intro);
    ((r.kind || 'social') === 'ads' ? ['worked', 'fix', 'focus'] : ['performed_well', 'underperformed', 'next_actions']).forEach(function (k) { add(k, ins[k]); });
    if ((r.kind || 'social') !== 'ads') {
      (st.platforms || []).forEach(function (p) { PLAT_FIELDS.forEach(function (f) { add('p:' + p.id + ':' + f[0], p[f[0]]); }); });
      (st.posts || []).forEach(function (p) { add('n:' + p.id, p.notable); });
    }
    return out;
  }
  function sameText(a, b) {
    var ka = Object.keys(a || {}).sort(), kb = Object.keys(b || {}).sort();
    return ka.join('|') === kb.join('|') && ka.every(function (k) { return String(a[k]).slice(0, 4000) === String(b[k]).slice(0, 4000); });
  }
  var checkRun = {};
  /* The Report audit (the user, 2026-10-09: "there shouldnt be any
     mismatches"): one card on Check and submit, in two parts. Against Meta
     reads Meta's figures for the period and compares every figure the
     report takes from Meta, exactly; while the client links Meta, Submit
     and Publish wait on it (the database holds them too, `meta-audit`).
     The Commentary is the AI's reading of the words against the figures.
     Both run only when Run audit is pressed (the user, 2026-10-09: it ran
     by itself on every page that opened the step, each filing a reading);
     an Advertising Report is also read at Publish. */
  function loadCheck(box, r) {
    var host = box.querySelector('[data-m="aicheck"]');
    if (!host) return;
    var can = (r.status === 'draft' || r.status === 'review') && may('work');
    var lastCheck = db.rpc('ai_check_last', { p_report: r.id }).then(function (res) {
      var d = res && res.data;
      return res.error || !d || d.error || d.none ? null : d;
    }).catch(function () { return null; });
    var lastMeta = db.rpc('sm_report_audit_last', { p_id: r.id }).then(function (res) {
      var d = res && res.data;
      return res.error || !d || d.error ? null : d;
    }).catch(function () { return null; });
    Promise.all([lastCheck, lastMeta]).then(function (got) {
      if (st.open !== r || !host.isConnected) return;
      st.checkLast = got[0];
      st.audit = metaState(r, got[1]);
      paintAudit(host, r, can);
      holdSubmit(box, r);
    });
  }

  // ---- Against Meta ---------------------------------------------------------
  /* What the audit knows of the report open: the last reading filed
     (`sm_report_audit_last`), and, after a reading on this page, the rows
     that differ with what puts each right. Kept across a repaint of the
     same version. */
  function metaState(r, last) {
    var keep = st.audit && st.audit.id === r.id && st.audit.version === r.version_no ? st.audit : null;
    if (keep) { keep.last = last; return keep; }
    return { id: r.id, version: r.version_no, last: last, rows: null, fixes: null, reads: null, busy: false, all: false };
  }
  /* What is read from Meta: every ad account the client (or its brand)
     links, for an Advertising Report; the linked Page and Instagram
     account the report holds an account for, for an Accounts Report. */
  function metaSources(r) {
    var m0 = st.meta || {};
    if (r.kind === 'ads') return (m0.ad_accounts || []).map(function (a) { return { action: 'ads', account: a.id }; });
    return [['facebook', 'page'], ['instagram', 'instagram']].filter(function (s) {
      return m0[s[1]] && st.platforms.some(function (p) { return p.platform === s[0]; });
    }).map(function (s) { return { action: 'posts', source: s[0] }; });
  }
  /* An Advertising Report is read again in review and before Publish; an
     Accounts Report in draft alone (a post's figures are lifetime totals
     that grow by the hour, so the reading it was submitted on stands). */
  /* The period has not ended: today in Malaysia is on or before its last
     day, so Meta's figures still move (the database's sm_report_running). */
  function periodRuns(r) { return !!r && String(r.period_end || '').slice(0, 10) >= ADspaceClock.today(); }
  function countsFrom(r) { return ADspaceClock.addDays(String(r.period_end).slice(0, 10), 1); }
  function metaOpen(r) { return r.status === 'draft' || (r.kind === 'ads' && (r.status === 'review' || r.status === 'confirmed')); }
  function metaCan(r) { return metaSources(r).length > 0 && metaOpen(r) && may('work'); }
  /* The figures as they stand, read again before Meta is compared with
     them: a page opened before a colleague took Meta's figures held the old
     ones, and compared and filed them as differences (2026-10-09). Answers
     whether anything the page held had moved. */
  function freshFigures(r) {
    var id = r.id;
    var asks = [
      db.from('sm_reports').select('*').eq('id', id).maybeSingle(),
      db.from('sm_report_platforms').select('*').eq('report_id', id).order('position', { ascending: true }),
      db.from('sm_report_posts').select('*').eq('report_id', id).order('posted_on', { ascending: true }).order('position', { ascending: true })
    ];
    if (r.kind === 'ads') asks.push(db.from('sm_report_ads').select('*').eq('report_id', id).order('position', { ascending: true }));
    return Promise.all(asks).then(function (got) {
      var bad = got.filter(function (x) { return x.error; })[0];
      if (bad) throw bad.error;
      if (!got[0].data) throw 'not-found';
      var was = JSON.stringify([st.open, st.platforms, st.posts, st.ads]);
      Object.assign(st.open, got[0].data);
      st.platforms = got[1].data || [];
      st.posts = got[2].data || []; sortPosts();
      if (got[3]) { st.ads = got[3].data || []; sortAds(); }
      return was !== JSON.stringify([st.open, st.platforms, st.posts, st.ads]);
    });
  }
  var META_DOWN = ['not-connected', 'token-refused', 'not-assigned', 'rate-limited', 'meta-failed'];
  function readMeta(r) {
    var src = metaSources(r), reads = [];
    var one = function (i) {
      if (i >= src.length) return Promise.resolve({ reads: reads });
      var s = src[i];
      var body = s.action === 'ads' ? { action: 'ads', report_id: r.id, account: s.account, audit: true }
        : { action: 'posts', report_id: r.id, source: s.source, audit: true };
      return db.functions.invoke('meta-import', { body: body }).then(function (res) {
        var d = (res && res.data) || {};
        if ((res && res.error) || d.error) {
          var e = d.error || 'meta-failed';
          return META_DOWN.indexOf(e) > -1 ? { down: e } : { refused: e };
        }
        reads.push({ action: s.action, account: s.account, source: s.source, text: d.text || '', age: d.age || '', tz: d.tz || null });
        return one(i + 1);
      }).catch(function () { return { down: 'meta-failed' }; });
    };
    return one(0);
  }

  /* A figure in the words the report prints it in; a value not held reads
     Not set. */
  var FIG_WORD = { result_label: 'Result type', results: 'Results', reach: 'Reach', impressions: 'Impressions', spend: 'Amount spent',
    ctr: 'CTR', cpr: 'Cost per result', hook_rate: 'Hook rate', hold_rate: 'Hold rate', avg_play: 'Average play time',
    retention: 'Retention', age: 'Age split', purchase_value: 'Purchase value' };
  function figText(k, v) {
    if (v == null || v === '') return 'Not set';
    if (k === 'retention' || k === 'age') {
      /* Bands in their own order, youngest first (2026-10-12: the report's
         read 65+ first, Meta's last). */
      var ks = Object.keys(v || {}).filter(function (x) { return v[x] != null && v[x] !== ''; })
        .sort(function (x, y) { return (parseInt(x.replace(/^p/, ''), 10) || 0) - (parseInt(y.replace(/^p/, ''), 10) || 0); });
      return ks.length ? ks.map(function (x) { return (k === 'retention' ? x.replace(/^p/, '') + '% watched' : x) + ' ' + Number(v[x]) + '%'; }).join(', ') : 'Not set';
    }
    if (k === 'result_label') return resultWord(v) || 'Not set';
    if (k === 'spend' || k === 'cpr' || k === 'purchase_value') return money2(v);
    if (k === 'ctr' || k === 'hook_rate' || k === 'hold_rate') return Number(v).toFixed(2) + '%';
    if (k === 'avg_play') return Number(v) + ' s';
    return fmt(v);
  }
  /* Exact, at the precision the report holds: a figure equals Meta's or it
     differs; a split equals band by band, to a tenth. */
  function sameFig(k, a, b) {
    if (k === 'retention' || k === 'age') {
      var A = a || {}, B = b || {};
      var v = function (o, x) { return o[x] == null || o[x] === '' ? null : Math.round(Number(o[x]) * 10) / 10; };
      return Object.keys(A).concat(Object.keys(B)).every(function (x) { return v(A, x) === v(B, x); });
    }
    if (k === 'result_label') return resultKey(a) === resultKey(b);
    var na = a == null || a === '', nb = b == null || b === '';
    /* A count left empty in the report and Meta's 0 say the same thing. */
    if (k === 'results' && (na && Number(b) === 0 || nb && Number(a) === 0)) return true;
    if (na || nb) return na && nb;
    /* Meta answers a play time in whole seconds; Ads Manager's export to a
       tenth. */
    if (k === 'avg_play' && Number(b) % 1 === 0) return Math.round(Number(a)) === Number(b);
    return Number(a) === Number(b);
  }
  /* One result type however it is named (2026-10-12): Ads Manager's export
     reads Leads (form) and Estimated ad recall lift (people), Meta's answer
     Leads and Ad recall lift, and `reach` in lower case. */
  function resultKey(x) {
    return resultWord(x || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/^estimated\s+/, '').replace(/\s+/g, ' ').trim();
  }
  /* Reach is Meta's estimate of the people reached, which Meta revises while
     a period runs (the user, 2026-10-10: two ads' Reach moved by 12 and 9
     in the 27 seconds after an import, every other figure held): within the
     allowance of Meta's (Business settings, `reach_allowance_pct`) it is a
     match. Every other figure is exact. */
  function nearReach(a, b) {
    var M = window.ADspaceMoney, pct = M && M.setting ? Number(M.setting('reach_allowance_pct')) : 0;
    if (!(pct > 0) || a == null || a === '' || b == null || b === '') return false;
    var x = Number(a), y = Number(b);
    return y > 0 && Math.abs(x - y) <= y * pct / 100;
  }
  /* The report against Meta's reading, through the importer's own plan, so
     what the audit calls a difference is exactly what an import would
     change. Each row: where it is, the figure, the report's and Meta's;
     beside it, what puts it right (a figure taken, an ad or post added, or
     one Meta does not hold removed), or nothing where no one ad answers. */
  /* A figure an export may not carry (the result type, a video's rates and
     play time, the retention and age splits) that the report does not hold
     is listed apart, Not in the report, and never counted as a difference
     (the user, 2026-10-12). */
  var EXTRA_FIGS = ['result_label', 'purchase_value', 'hook_rate', 'hold_rate', 'avg_play', 'retention', 'age'];
  function heldNot(k, v) {
    if (v == null || v === '') return true;
    return (k === 'retention' || k === 'age') && typeof v === 'object' && !Object.keys(v).some(function (x) { return v[x] != null && v[x] !== ''; });
  }
  function metaCompare(reads) {
    var r = st.open, rows = [], fixes = [], within = 0, absent = [], absentFixes = [];
    var put = function (row, fix, k, held) {
      if (k && EXTRA_FIGS.indexOf(k) > -1 && heldNot(k, held)) { absent.push(row); absentFixes.push(fix || null); return; }
      rows.push(row); fixes.push(fix || null);
    };
    if (r.kind === 'ads') {
      var seen = {}, sum = { impressions: 0, spend: 0 }, had = 0, reach = [];
      reads.forEach(function (rd) {
        var out = rd.text ? adsPlan(rd.text, { platform: 'meta', withResults: true, fromMeta: true, account: rd.account }) : null;
        if (!out || out.error) return;
        out.updates.forEach(function (u) {
          var a = u.ad, where = adName(a.name) + ' · ' + (OBJ_WORD[a.objective] || a.objective);
          seen[a.id] = true;
          var ids = u.patch.ad_ids ? { ad_ids: u.patch.ad_ids } : {};
          AD_FIGS.forEach(function (k) {
            if (!(k in u.patch) || sameFig(k, a[k], u.patch[k])) return;
            /* A cost per result the report does not hold is worked out from
               its spend and results (the row and the PDF alike): it differs
               only where that figure does, to the cent. */
            if (k === 'cpr' && (a.cpr == null || a.cpr === '') && adCpr(a) != null &&
                Math.round(adCpr(a) * 100) === Math.round(Number(u.patch.cpr) * 100)) return;
            if (k === 'reach' && nearReach(a[k], u.patch[k])) { within++; return; }
            var set = Object.assign({}, ids); set[k] = u.patch[k];
            put({ where: where, field: FIG_WORD[k], report: figText(k, a[k]), meta: figText(k, u.patch[k]) }, { t: 'ad', id: a.id, set: set }, k, a[k]);
          });
        });
        out.fresh.forEach(function (r0) {
          var where = r0.name + ' · ' + (OBJ_WORD[r0.objective] || r0.objective);
          var row = Object.assign({}, r0); delete row._daily; delete row._many;
          put({ where: where, field: 'Ad', report: r0._many ? 'More than one ad here matches it' : 'Not in the report',
                meta: money2(r0.spend) + ' spent' }, r0._many ? null : { t: 'ad-add', row: row });
        });
        if (rd.age) {
          var ag = adsPlan(rd.age, { platform: 'meta', ageOnly: true, fromMeta: true });
          if (!ag.error) ag.updates.forEach(function (u) {
            if (!u.patch || !u.patch.age || sameFig('age', u.ad.age, u.patch.age)) return;
            put({ where: adName(u.ad.name) + ' · ' + (OBJ_WORD[u.ad.objective] || u.ad.objective), field: FIG_WORD.age,
                  report: figText('age', u.ad.age), meta: figText('age', u.patch.age) }, { t: 'ad', id: u.ad.id, set: { age: u.patch.age } }, 'age', u.ad.age);
          });
        }
        if (out.summary) {
          had++;
          if (out.summary.impressions != null) sum.impressions += out.summary.impressions;
          if (out.summary.spend != null) sum.spend = Math.round((sum.spend + out.summary.spend) * 100) / 100;
          if (out.summary.reach != null) reach.push(out.summary.reach);
          /* With two ad accounts or more, each account's own figures in
             Step 1 are read against that account's (2026-11-17). */
          var ac = out.account, held = ((r.ads_totals || {}).accounts || {})[ac];
          if (ac && acctIdsOf().length > 1) ['reach', 'impressions', 'spend'].forEach(function (k) {
            if (out.summary[k] == null || sameFig(k, (held || {})[k], out.summary[k])) return;
            if (k === 'reach' && nearReach((held || {})[k], out.summary[k])) { within++; return; }
            var set = {}; set[k] = out.summary[k];
            put({ where: acctName(ac), field: FIG_WORD[k], report: figText(k, (held || {})[k]), meta: figText(k, out.summary[k]) }, { t: 'acct', id: ac, set: set });
          });
        }
      });
      /* Step 1's figures: reach only where one ad account answers for the
         period, since Meta never adds a person across two accounts. */
      var t0 = r.ads_totals || {}, step = (stepsOf(r).filter(function (s) { return s[0] === 'figures'; })[0] || [0, 'Account figures'])[1];
      var tot = {};
      if (had) { tot.impressions = sum.impressions; tot.spend = sum.spend; }
      if (had === 1 && reach.length === 1) tot.reach = reach[0];
      ['reach', 'impressions', 'spend'].forEach(function (k) {
        if (!(k in tot) || sameFig(k, t0[k], tot[k])) return;
        if (k === 'reach' && nearReach(t0[k], tot[k])) { within++; return; }
        var set = {}; set[k] = tot[k];
        put({ where: step, field: FIG_WORD[k], report: figText(k, t0[k]), meta: figText(k, tot[k]) }, { t: 'totals', set: set });
      });
      st.ads.forEach(function (a) {
        if (adPlat(a) !== 'meta' || seen[a.id]) return;
        if (!['results', 'reach', 'impressions', 'spend'].some(function (k) { return Number(a[k]) > 0; })) return;
        put({ where: adName(a.name) + ' · ' + (OBJ_WORD[a.objective] || a.objective), field: 'Ad',
              report: Number(a.spend) > 0 ? money2(a.spend) + ' spent' : fmt(a.impressions) + ' impressions',
              meta: 'No delivery in this period' }, { t: 'ad-remove', id: a.id });
      });
      return { rows: rows, fixes: fixes, within: within, absent: absent, absentFixes: absentFixes };
    }
    var year = Number(String(r.period_start).slice(0, 4)), period = [String(r.period_start).slice(0, 10), String(r.period_end).slice(0, 10)];
    reads.forEach(function (rd) {
      var acc = st.platforms.filter(function (p) { return p.platform === rd.source; })[0];
      if (!acc) return;
      var out = rd.text ? parseRows(rd.text, year, period) : { rows: [], columns: [] };
      if (out.error) return;
      var cols = out.columns.filter(function (c) { return METRIC_WORD[c]; }), keys = {};
      out.rows.forEach(function (x) {
        var k = linkKey(x.url);
        if (k) keys[k] = true;
        var p = k ? postByLink(acc.id, x.url) : null;
        var where = platWord(acc) + ' · ' + postName(p || x);
        if (!p) {
          put({ where: where, field: 'Post', report: 'Not in the report', meta: x.views != null ? fmt(x.views) + ' views' : 'In Meta' },
            { t: 'post-add', row: Object.assign({ platform_id: acc.id }, x) });
          return;
        }
        cols.forEach(function (c) {
          if (x[c] == null || sameFig(c, p[c], x[c])) return;
          if (c === 'reach' && nearReach(p[c], x[c])) { within++; return; }
          var set = {}; set[c] = x[c];
          put({ where: where, field: METRIC_WORD[c], report: figText(c, p[c]), meta: figText(c, x[c]) }, { t: 'post', id: p.id, set: set });
        });
      });
      st.posts.forEach(function (p) {
        if (p.platform_id !== acc.id || (linkKey(p.url) && keys[linkKey(p.url)])) return;
        put({ where: platWord(acc) + ' · ' + postName(p), field: 'Post', report: p.url ? 'In the report' : 'In the report, with no link',
              meta: 'Not in Meta for this period' }, { t: 'post-remove', id: p.id });
      });
    });
    return { rows: rows, fixes: fixes, within: within, absent: absent, absentFixes: absentFixes };
  }

  /* How far Meta's figure is from the report's, in the figure's own terms
     (a count, money, a percentage); nothing where either is not a figure. */
  function gapOf(a, b) {
    var num = function (t) { var m = String(t || '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m && !/[A-Za-z]{3,}/.test(String(t).replace(/^(RM|S\$)\s*/, '').replace(/%$/, '')) ? Number(m[0]) : null; };
    var x = num(a), y = num(b);
    if (x === null || y === null || x === y) return '';
    var d = y - x, sign = d > 0 ? '+' : '\u2212', abs = Math.abs(d);
    var cur = (String(b).match(/^(RM|S\$)\s*/) || [])[1];
    if (cur) return sign + cur + ' ' + abs.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (/%$/.test(String(b))) return sign + (Math.round(abs * 100) / 100) + ' pts';
    /* A play time keeps its unit (2026-10-12: "+0.2" read as a count). */
    var unit = / s$/.test(String(b)) ? ' s' : '';
    var out = sign + (abs % 1 ? Math.round(abs * 100) / 100 : abs).toLocaleString('en') + unit;
    /* The share only where it says something: a base of a hundred or
       more, and a gap under the base itself; under a tenth it keeps two
       places, never reading 0%. */
    var pc = Math.abs(x) >= 100 && abs < Math.abs(x) ? abs / Math.abs(x) * 100 : null;
    var share = pc === null ? null : pc >= 0.1 ? Math.round(pc * 10) / 10 : pc >= 0.01 ? Math.round(pc * 100) / 100 : '<0.01';
    return share !== null ? out + ' (' + share + '%)' : out;
  }
  /* What the allowance let through, said once on the card. */
  function withinWord(n) {
    var M = window.ADspaceMoney, pct = M && M.setting ? Number(M.setting('reach_allowance_pct')) : 0;
    return 'Reach within ' + pct + '% of Meta on ' + n + (n === 1 ? ' figure' : ' figures');
  }
  /* One reading: Meta read, compared, and filed, so the reviewer and the
     database read the same. Meta not answering is filed too (Submit then
     waits, unless an admin continues without it, with a reason). */
  function runMeta(r) {
    if (!st.audit || st.audit.id !== r.id || st.audit.version !== r.version_no) st.audit = metaState(r, null);
    var a = st.audit;
    if (a.busy) return a.p || Promise.resolve({});
    a.busy = true;
    repaintAudit('');
    var moved = false;
    a.p = freshFigures(r).then(function (m0) {
      moved = m0;
      /* Moved on since the page drew it (another version, or past what
         Meta is read for): nothing is read, and the page is drawn again. */
      if (st.open.version_no !== a.version || !metaOpen(st.open)) return { stale: true };
      return readMeta(r);
    }).then(function (got) {
      if (got.stale) return { said: '' };
      if (got.refused) return { said: META_SAID[got.refused] || said(got.refused) };
      if (got.down) return fileMeta(r, 'unavailable', [], got.down).then(function () { return { outcome: 'unavailable' }; });
      a.reads = got.reads; a.at = new Date().toISOString();
      var cmp = metaCompare(got.reads);
      a.rows = cmp.rows; a.fixes = cmp.fixes; a.all = false; a.within = cmp.within;
      a.absent = cmp.absent; a.absentFixes = cmp.absentFixes;
      /* An ad account whose own time zone is not GMT+8 counts the period's
         days in it (2026-10-12), so the card names it. */
      a.tzOff = got.reads.filter(function (x) { return x.tz && x.tz.name && Number(x.tz.offset) !== 8; })
        .map(function (x) { return x.tz.name; }).filter(function (v, i, l) { return l.indexOf(v) === i; });
      /* While the period runs Meta's figures still move: the reading is
         shown for reference and nothing is filed or counted (2026-10-12). */
      if (periodRuns(st.open)) return { outcome: 'running' };
      var outcome = cmp.rows.length ? 'mismatch' : 'match';
      return fileMeta(r, outcome, cmp.rows).then(function () { return { outcome: outcome }; });
    }).catch(function (e) { return { said: said(e) }; }).then(function (res) {
      a.busy = false; a.p = null;
      /* Figures a colleague changed are drawn as they now stand. */
      if (moved && st.open && st.open.id === r.id) {
        return reloadAudit(r, res.said || '').then(function () { paintEditor(); return res; });
      }
      return reloadAudit(r, res.said || '').then(function () { return res; });
    });
    return a.p;
  }
  function fileMeta(r, outcome, rows, note) {
    return db.rpc('sm_report_audit_save', { p_id: r.id, p_outcome: outcome, p_rows: rows || [], p_note: note || null }).then(function (res) {
      var d = (res && res.data) || {};
      if (res.error || d.error) throw (res.error || d);
      return d;
    });
  }
  function reloadAudit(r, said0) {
    return db.rpc('sm_report_audit_last', { p_id: r.id }).then(function (res) {
      var d = res && res.data;
      if (st.audit && st.audit.id === r.id && !res.error && d && !d.error) st.audit.last = d;
    }).catch(function () { /* the card keeps what it had */ }).then(function () { repaintAudit(said0); });
  }
  function repaintAudit(said0) {
    var host = st.host && st.host.querySelector('[data-m="aicheck"]');
    if (!host || !st.open || !st.audit || st.audit.id !== st.open.id) return;
    paintAudit(host, st.open, (st.open.status === 'draft' || st.open.status === 'review') && may('work'), said0);
    holdSubmit(st.host, st.open);
  }
  /* Submit waits while Against Meta holds the report: drawn resting from
     the first paint where the client links Meta, and let go once the
     reading matches (a rest for another reason stays). */
  function holdSubmit(box, r) {
    var sub = box && box.querySelector('[data-a="submit"]');
    if (!sub || r.status !== 'draft') return;
    var al = st.audit && st.audit.id === r.id ? st.audit.last : null;
    var held = al ? !!al.blocks : false;
    var acts = box.querySelector('.rp-actions'), w = acts && acts.querySelector('.rp-wait');
    if (held) {
      if (!sub.disabled) sub.setAttribute('data-meta', '1');
      sub.disabled = true;
      if (acts && !w) { w = document.createElement('span'); w.className = 'rp-wait'; acts.appendChild(w); }
      if (w && (!w.textContent || w.getAttribute('data-meta') === '1')) { w.textContent = 'Match the figures to Meta to submit.'; w.setAttribute('data-meta', '1'); }
    } else {
      if (sub.getAttribute('data-meta') === '1') { sub.disabled = false; sub.removeAttribute('data-meta'); }
      if (w && w.getAttribute('data-meta') === '1') w.parentNode.removeChild(w);
    }
  }
  /* Meta's figures taken where they differ: "Use Meta's figure" on a row,
     "Update all from Meta" for every row a figure or a missing ad or post
     answers, through the rows' own writes, with one Undo. A row Meta does
     not hold leaves only on its own Remove. Then the comparison is read
     again from the same reading, filed, and the commentary is checked
     again, since a changed figure can make its words wrong. */
  function useMeta(list, btn) {
    var r = st.open, a = st.audit, host = st.host && st.host.querySelector('[data-m="aicheck"]');
    var m = host && host.querySelector('[data-m="cmsg"]');
    list = list.filter(Boolean);
    if (!list.length || !a || !a.reads) return;
    if (btn) btn.disabled = true;
    say(m, 'Saving…');
    var undo = [];
    applyFixes(r, list, undo).then(function () {
      return afterFix(r, list.length, undo, false);
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      afterFix(r, 0, undo, true).then(function () {
        var m2 = st.host && st.host.querySelector('[data-m="aicheck"] [data-m="cmsg"]');
        say(m2, said(e), 'err');
      });
    });
  }
  function applyFixes(r, list, undo) {
    var ads = {}, posts = {}, tot = null, addAds = [], addPosts = [], gone = [];
    list.forEach(function (f) {
      if (f.t === 'ad') ads[f.id] = Object.assign(ads[f.id] || {}, f.set);
      else if (f.t === 'post') posts[f.id] = Object.assign(posts[f.id] || {}, f.set);
      else if (f.t === 'totals') tot = Object.assign(tot || {}, f.set);
      else if (f.t === 'acct') {
        tot = tot || {};
        tot.accounts = Object.assign({}, tot.accounts || (r.ads_totals || {}).accounts || {});
        tot.accounts[f.id] = Object.assign({ name: acctName(f.id) }, tot.accounts[f.id] || {}, f.set);
      }
      else if (f.t === 'ad-add') addAds.push(f.row);
      else if (f.t === 'post-add') addPosts.push(f.row);
      else if (f.t === 'ad-remove' || f.t === 'post-remove') gone.push(f);
    });
    var refused = function (res) {
      if (res.error) throw res.error;
      if (!(res.data || []).length) throw new Error('Not saved. The database refused the request.');
      return res.data;
    };
    var patch = function (table, key, set) {
      return Object.keys(set).map(function (id) {
        var was = st[key].filter(function (x) { return x.id === id; })[0];
        if (!was) return Promise.resolve();
        var before = {};
        Object.keys(set[id]).forEach(function (k) { before[k] = was[k] === undefined ? null : was[k]; });
        return db.from(table).update(set[id]).eq('id', id).select('*').then(function (res) {
          var row = refused(res)[0];
          st[key] = st[key].map(function (x) { return x.id === id ? row : x; });
          undo.push(function () {
            return db.from(table).update(before).eq('id', id).select('*').then(function (res2) {
              var back = refused(res2)[0];
              st[key] = st[key].map(function (x) { return x.id === id ? back : x; });
            });
          });
        });
      });
    };
    var insert = function (table, key, rows) {
      if (!rows.length) return Promise.resolve();
      var n = st[key].length;
      var body = rows.map(function (x, i) { return Object.assign({}, x, { report_id: r.id, position: n + i + 1 }); });
      return db.from(table).insert(body).select('*').then(function (res) {
        var made = refused(res), ids = made.map(function (x) { return x.id; });
        st[key] = st[key].concat(made);
        undo.push(function () {
          return db.from(table).delete().in('id', ids).select('id').then(function (res2) {
            refused(res2);
            st[key] = st[key].filter(function (x) { return ids.indexOf(x.id) < 0; });
          });
        });
      });
    };
    var jobs = patch('sm_report_ads', 'ads', ads).concat(patch('sm_report_posts', 'posts', posts));
    jobs.push(insert('sm_report_ads', 'ads', addAds), insert('sm_report_posts', 'posts', addPosts));
    gone.forEach(function (f) {
      var table = f.t === 'ad-remove' ? 'sm_report_ads' : 'sm_report_posts', key = f.t === 'ad-remove' ? 'ads' : 'posts';
      var row = st[key].filter(function (x) { return x.id === f.id; })[0];
      if (!row) return;
      jobs.push(db.from(table).delete().eq('id', f.id).select('id').then(function (res) {
        if (res.error) throw res.error;
        if (!(res.data || []).length) throw new Error('Not deleted. The database refused the request.');
        st[key] = st[key].filter(function (x) { return x.id !== f.id; });
        undo.push(function () {
          return db.from(table).insert(row).select('*').then(function (res2) { st[key] = st[key].concat(refused(res2)); });
        });
      }));
    });
    if (tot) {
      var before = Object.assign({}, r.ads_totals || {});
      var tNew = Object.assign({}, r.ads_totals || {}, tot);
      if (tot.accounts) tNew = withAccounts(tNew, tot.accounts);
      jobs.push(db.from('sm_reports').update({ ads_totals: tNew }).eq('id', r.id).select('*').then(function (res) {
        var row = refused(res)[0];
        Object.assign(st.open, row);
        undo.push(function () {
          return db.from('sm_reports').update({ ads_totals: before }).eq('id', r.id).select('*').then(function (res2) { Object.assign(st.open, refused(res2)[0]); });
        });
      }));
    }
    return Promise.all(jobs);
  }
  /* After a fix (or its Undo): the rows read again from the same reading
     of Meta, the reading filed, the editor repainted, the Undo drawn where
     it happened, and the commentary checked again where it had been. */
  function afterFix(r, n, undo, failed) {
    var a = st.audit;
    sortAds(); sortPosts();
    var cmp = metaCompare(a.reads || []);
    a.rows = cmp.rows; a.fixes = cmp.fixes; a.absent = cmp.absent; a.absentFixes = cmp.absentFixes;
    var filed = periodRuns(r) ? Promise.resolve(null) : fileMeta(r, cmp.rows.length ? 'mismatch' : 'match', cmp.rows).catch(function () { return null; });
    if (n) fileReport('report.saved', 'Report audit · ' + (n === 1 ? 'one figure taken from Meta' : n + ' figures taken from Meta'), r, st.client);
    return filed.then(function () {
      paintEditor();
      var card = st.host && st.host.querySelector('[data-m="aicheck"]');
      if (undo.length && card) {
        undoBar(failed ? 'Some figures were not saved.' : n === 1 ? 'Meta\'s figure taken.' : n + ' figures taken from Meta.', card, function () {
          var steps = undo.slice().reverse();
          steps.reduce(function (p, f) { return p.then(f); }, Promise.resolve()).catch(function () { /* named after the repaint */ }).then(function () {
            fileReport('report.saved', 'Report audit · ' + (n === 1 ? 'Meta\'s figure undone' : n + ' figures from Meta undone'), r, st.client);
            afterFix(r, 0, [], false);
          });
        });
      }
      if (!failed && n && st.checkLast) recheckText(r);
    });
  }
  /* The commentary checked again after the figures moved (the user's
     "Then the commentary part runs again"), where a check is left today;
     else its line says the figures changed since it. */
  function recheckText(r) {
    db.rpc('ai_check_left', { p_report: r.id }).then(function (res) {
      var d = res && res.data;
      if (res.error || !d || d.error || !d.left || st.open !== r) return;
      var host = st.host && st.host.querySelector('[data-m="aicheck"]');
      if (host && !checkRun[r.id] && Object.keys(commentaryNow(r)).length) runCheck(host, r);
    }).catch(function () { /* the line says it */ });
  }
  /* Meta moved after the report left draft: it goes back with the rows
     that changed as its note, and its submitter takes Meta's figures and
     submits it to the reviewer again. */
  function metaBack(r, btn) {
    var rows = (st.audit && st.audit.rows) || (st.audit && st.audit.last && st.audit.last.last && st.audit.last.last.rows) || [];
    var lines = rows.slice(0, 8).map(function (x) { return x.where + ', ' + x.field + ': ' + x.report + ' in the report, ' + x.meta + ' in Meta'; });
    var note = 'Meta\'s figures changed since it was submitted. ' + lines.join('; ') +
      (rows.length > 8 ? '; and ' + (rows.length - 8) + ' more' : '') + '. Take Meta\'s figures in the Report audit and submit it again.';
    var m = st.host && st.host.querySelector('[data-m="check"]');
    window.ADspaceConfirm.ask({ title: 'Send back?', body: 'It will return to draft with the figures that changed as its note. The submitter will then take Meta\'s figures and submit it to the reviewer again.', go: 'Send back' },
      function () { stepCall('sm_report_return', { p_id: r.id, p_note: note.slice(0, 1800) }, 'Sent back to draft.', btn, m); });
  }
  function whenWord(iso) {
    var w = iso ? ADspaceClock.date(iso) : '';
    return w ? w + ', ' + ADspaceClock.clock(iso, { space: true }) : '';
  }

  // ---- The card ---------------------------------------------------------------
  function paintAudit(host, r, can, said0) {
    var last = st.checkLast, a = st.audit || {}, al = a.last;
    /* Against Meta is drawn wherever its reading answers: Not linked is a
       line of its own, with the way to link the client's accounts. */
    var srcs = metaSources(r), hasMeta = metaOn() && (!!al || (srcs.length > 0 && metaOpen(r)));
    if (!last && !can && !hasMeta && !metaCan(r)) { host.hidden = true; return; }
    /* A published report never audited has nothing left to audit
       (ux-audit RPT-5). */
    if (r.status === 'published' && !last && !(al && al.last)) { host.hidden = true; return; }
    host.hidden = false;
    var canMeta = metaCan(r), busy = a.busy || checkRun[r.id], draft = r.status === 'draft' && may('work');
    var head = '<div class="rp-audit-head"><h4 class="rp-audit-title">Report audit</h4>' +
      (can || canMeta ? '<span class="rp-aicheck-acts"><span class="rp-aileft" data-m="cleft" hidden></span>' +
        '<button class="btn btn-sm" type="button" data-a="audit"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Running' : 'Run audit') + '</button></span>' : '') +
      '</div>';

    /* Against Meta. Its state is one short line beside its name; what the
       reader must know or do is a note under it, led by the amber dot
       (2026-10-12, the user: the card's words "blend together and don't
       look like warning or instructions"). */
    var meta = '';
    if (hasMeta || canMeta) {
      var lst = al && al.last, mark = '', note = '', acts = '', list = '', notes = [];
      var runs = periodRuns(r);
      /* While the period runs, an earlier reading is not counted either. */
      if (runs) lst = null;
      var rows = a.rows || (lst && lst.outcome === 'mismatch' ? lst.rows || [] : []);
      var fixes = a.rows ? a.fixes : [];
      var absent = a.rows ? a.absent || [] : [], absentFixes = a.rows ? a.absentFixes || [] : [];
      if (al && !al.needed && !lst && !a.rows) {
        note = 'Not linked';
        if (bridge.may && bridge.may('clients', 'work') && st.client && st.client.slug && !r.brand_id) acts = '<button class="btn btn-sm" type="button" data-a="metalink">Link accounts' + ICON.go + '</button>';
      } else if (a.busy) {
        note = 'Reading Meta…';
      } else if (runs) {
        note = a.rows ? 'Period running · Read ' + whenWord(a.at) + ' for reference' : 'Period running';
        notes.push('The period runs until ' + ADspaceClock.date(r.period_end) + ', and Meta\'s figures change until it ends, so no difference is counted yet. ' +
          'Run the audit again from ' + ADspaceClock.date(countsFrom(r)) + (r.kind === 'ads' ? '; Publish waits for that reading.' : '.'));
      } else if (!lst) {
        mark = ' is-missing'; note = 'Not run';
      } else if (lst.outcome === 'match' || lst.outcome === 'override') {
        /* Continued without Meta clears the gate but is no match: a neutral
           mark led by the amber dot, never the green tick (2026-10-20, RPT-4). */
        mark = !lst.current ? ' is-missing' : lst.outcome === 'override' ? ' is-override' : ' is-done';
        note = !lst.current ? 'Figures changed since ' + whenWord(lst.at)
          : lst.outcome === 'match' ? 'Matches Meta as of ' + whenWord(lst.at) + (a.within ? ' · ' + withinWord(a.within) : '')
          : 'Continued without Meta · ' + (lst.by || 'An admin') + ', ' + whenWord(lst.at);
        if (!lst.current) notes.push('A figure changed after Meta was read on ' + whenWord(lst.at) + '. Run the audit again.');
        else if (lst.outcome === 'override') notes.push('Meta did not answer, so the figures were not read. Reason given: ' + (lst.note || 'none') + '.');
      } else if (lst.outcome === 'mismatch') {
        mark = ' is-missing'; note = (rows.length || (lst.rows || []).length) + ' to fix · Read ' + whenWord(lst.at);
      } else {
        mark = ' is-missing'; note = 'Not checked: Meta unavailable';
        notes.push('Meta did not answer' + (META_SAID[lst.note] ? ': ' + META_SAID[lst.note].split('. ')[0].replace(/\.$/, '') : '') + '. Run the audit again later' +
          (al.may_override && metaOpen(r) && may('work') ? ', or continue without Meta with a reason.' : '.'));
        if (al.may_override && metaOpen(r) && may('work')) acts = '<button class="btn btn-sm" type="button" data-a="metaskip">Continue without Meta</button>';
      }
      if (a.tzOff && a.tzOff.length && !a.busy) notes.push('This ad account counts its days in ' + a.tzOff.join(', ') + ' time, not Malaysia time (GMT+8).');
      var showRows = !a.busy && (runs ? !!a.rows : lst && lst.outcome === 'mismatch');
      if (!a.busy && a.rows && (showRows || absent.length)) {
        var fixable = fixes.concat(absentFixes).filter(function (f) { return f && f.t !== 'ad-remove' && f.t !== 'post-remove'; }).length;
        if (draft && fixable > 1) acts = '<button class="btn btn-sm" type="button" data-a="metaall">Update all from Meta</button>';
      }
      if (showRows && rows.length) {
        if (!runs) {
          var mine = r.submitted_by && r.submitted_by === myId(), reviewing = r.reviewer_id && r.reviewer_id === myId();
          var mayBack = r.status === 'confirmed' ? may('manage') : r.status === 'review' && (reviewing || mine || (isAdmin() && may('manage')));
          if (mayBack) acts = '<button class="btn btn-sm" type="button" data-a="metaback">Send back</button>';
        }
        var show = a.all ? rows : rows.slice(0, 10);
        /* One line a difference, read across as a table (the user,
           2026-10-10: "not showing very clearly … not reader friendly"):
           where, the figure, the report's, Meta's, how far apart, and what
           puts it right at the row's end. In a narrow pane the three
           figures sit side by side under their labels. A figure keeps the
           figures' right edge even where one side is Not set; only words
           and splits read from the left. */
        list = '<div class="rp-metatable" role="table" aria-label="' + (runs ? 'Differences from Meta, for reference' : 'Differences from Meta') + '">' +
          '<div class="rp-metahead" role="row"><span role="columnheader">Where</span><span role="columnheader">Figure</span>' +
          '<span role="columnheader" class="num">Report</span><span role="columnheader" class="num">Meta</span>' +
          '<span role="columnheader" class="num">Difference</span><span role="columnheader"><span class="sr">Action</span></span></div>' +
          show.map(function (x, i) {
          var f = draft ? fixes[i] : null;
          var word = !f ? '' : f.t === 'ad-add' || f.t === 'post-add' ? 'Add' : f.t === 'ad-remove' || f.t === 'post-remove' ? 'Remove' : 'Use Meta\'s figure';
          var gap = gapOf(x.report, x.meta);
          var wordy = /^(Age split|Retention|Result type|Ad|Post)$/.test(x.field);
          return '<div class="rp-metarow' + (wordy ? ' is-words' : '') + '" role="row"><span class="rp-m-where" role="cell">' + esc(x.where) + '</span>' +
            '<span class="rp-m-field" role="cell">' + esc(x.field) + '</span>' +
            '<span class="rp-m-num" role="cell" data-l="Report">' + esc(x.report) + '</span>' +
            '<span class="rp-m-num rp-m-meta" role="cell" data-l="Meta">' + esc(x.meta) + '</span>' +
            '<span class="rp-m-num rp-m-gap" role="cell" data-l="Difference">' + esc(gap || '—') + '</span>' +
            '<span class="rp-m-act" role="cell">' + (word ? '<button class="btn btn-sm" type="button" data-a="usemeta" data-i="' + i + '">' + (word === 'Add' ? ICON.plus : '') + esc(word) + '</button>' : '') + '</span></div>';
        }).join('') + '</div>' + (rows.length > show.length ? '<div class="rp-f-more"><button class="btn btn-sm btn-quiet" type="button" data-a="metamore">Show ' + (rows.length - show.length) + ' more</button></div>' : '');
      }
      /* Figures the report does not hold, apart and not counted (2026-10-12):
         the export carried no column for them; Meta's figure fills one. */
      if (!a.busy && absent.length) {
        var showA = a.all ? absent : absent.slice(0, 10);
        list += '<div class="rp-metatable is-absent" role="table" aria-label="Not in the report">' +
          '<div class="rp-metacap">Not in the report · ' + absent.length + '</div>' +
          '<div class="rp-metahead" role="row"><span role="columnheader">Where</span><span role="columnheader">Figure</span>' +
          '<span role="columnheader" class="num"></span><span role="columnheader" class="num">Meta</span><span role="columnheader" class="num"></span>' +
          '<span role="columnheader"><span class="sr">Action</span></span></div>' +
          showA.map(function (x, i) {
            var f = draft ? absentFixes[i] : null;
            var wordy = /^(Age split|Retention|Result type)$/.test(x.field);
            return '<div class="rp-metarow' + (wordy ? ' is-words' : '') + '" role="row"><span class="rp-m-where" role="cell">' + esc(x.where) + '</span>' +
              '<span class="rp-m-field" role="cell">' + esc(x.field) + '</span>' +
              '<span class="rp-m-num rp-m-none" role="cell"></span>' +
              '<span class="rp-m-num rp-m-meta" role="cell" data-l="Meta">' + esc(x.meta) + '</span>' +
              '<span class="rp-m-num rp-m-none" role="cell"></span>' +
              '<span class="rp-m-act" role="cell">' + (f ? '<button class="btn btn-sm" type="button" data-a="usemetagap" data-i="' + i + '">Use Meta\'s figure</button>' : '') + '</span></div>';
          }).join('') + '</div>' + (absent.length > showA.length ? '<div class="rp-f-more"><button class="btn btn-sm btn-quiet" type="button" data-a="metamore">Show ' + (absent.length - showA.length) + ' more</button></div>' : '');
      }
      meta = '<div class="rp-check rp-part' + mark + '" data-part="meta">' +
          '<span class="rp-check-mark" aria-hidden="true">' + (mark === ' is-done' ? ICON.tick : '') + '</span>' +
          '<span class="rp-check-t"><b>Against Meta</b><small>' + esc(note) + '</small></span>' +
          (acts ? '<span class="rp-aicheck-acts">' + acts + '</span>' : '') + '</div>' +
          notes.map(function (t) { return '<p class="rp-anote">' + esc(t) + '</p>'; }).join('') + list;
    }

    /* The commentary, read against the figures by the AI. A finding is put
       right where it is found (the user, 2026-10-09: "it flags issues but
       doesn't help to rectify it"): Apply puts its words in place of the
       quoted ones in a draft, Apply all does every one still standing, each
       saved with Undo. A finding whose words are gone and whose fix stands
       reads Applied. */
    var found = last && last.result && last.result.findings || [];
    var now = commentaryNow(r);
    var stale = last && !sameText(last.basis, now);
    var moved = last && al && al.print_moved && al.print_since && new Date(last.at) < new Date(al.print_since);
    var fixable2 = draft;
    var standing = function (f) {
      var t = now[f.ref] || '';
      if (f.quote && t.indexOf(f.quote) > -1) return fixable2 && (f.fix || f.quote) ? 'open' : 'stands';
      return f.fix && t.indexOf(f.fix) > -1 ? 'applied' : 'gone';
    };
    var openOnes = found.filter(function (f) { return standing(f) === 'open'; });
    /* Once confirmed or published the check is history: what it found is
       said as found, never as still to fix (2026-10-20, RPT-7). */
    var past = r.status === 'confirmed' || r.status === 'published';
    var tmark = !last ? ' is-missing' : past ? (found.length ? '' : ' is-done') : stale || moved || found.length ? ' is-missing' : ' is-done';
    var tnote = checkRun[r.id] ? 'Checking…' : !last ? 'Not run' :
      (found.length ? found.length + (past ? ' found' : ' to fix') : 'No issues') + ' · Checked ' + stampWord(last.at) + (last.by ? ' by ' + last.by : '');
    var text = '<div class="rp-check rp-part' + tmark + '" data-part="text">' +
        '<span class="rp-check-mark" aria-hidden="true">' + (tmark === ' is-done' ? ICON.tick : '') + '</span>' +
        '<span class="rp-check-t"><b>Commentary</b><small>' + esc(tnote) + '</small></span>' +
        (openOnes.length > 1 ? '<span class="rp-aicheck-acts"><button class="btn btn-sm" type="button" data-a="applyall">Apply all</button></span>' : '') +
      '</div>' +
      (past ? '' : stale ? '<p class="rp-anote">The commentary has changed since this check. Run the audit again to check it as it stands.</p>'
        : moved ? '<p class="rp-anote">The figures have changed since this check. Run the audit again to check the commentary against them.</p>' : '') +
      /* Out of a draft nothing in the findings is left to do, so they fold
         and the review's own acts come up the screen (2026-10-20, RPT-6). */
      (!draft && found.length ? '<details class="rp-afold"><summary>Findings · ' + found.length + '</summary>' : '') +
      found.map(function (f, i) {
        var sx = standing(f);
        return '<div class="rp-finding' + (sx === 'applied' ? ' is-applied' : '') + '"><span class="rp-f-where">' + esc(f.where || '') + '</span>' +
          (f.quote ? '<span class="rp-f-quote">“' + esc(f.quote) + '”</span>' : '') +
          '<span class="rp-f-issue">' + esc(f.issue || '') + '</span>' +
          (f.fix ? '<span class="rp-f-fix"><span class="rp-f-label">Use</span>' + esc(f.fix) + '</span>' : '') +
          (sx === 'open' ? '<span class="rp-f-acts"><button class="btn btn-sm" type="button" data-a="apply" data-i="' + i + '">' + (f.fix ? 'Apply' : 'Remove words') + '</button></span>'
            : sx === 'applied' ? '<span class="rp-f-acts"><span class="chip-state is-ok">Applied</span></span>' : '') + '</div>';
      }).join('') + (!draft && found.length ? '</details>' : '');

    host.innerHTML = head + meta + text + '<div class="msg" data-m="cmsg"></div>';
    var m = host.querySelector('[data-m="cmsg"]');
    if (said0) say(m, said0, 'err');
    var on = function (k, fn) { Array.prototype.forEach.call(host.querySelectorAll('[data-a="' + k + '"]'), function (x) { x.addEventListener('click', function () { fn(x); }); }); };
    on('apply', function (x) { applyFindings(host, r, [found[Number(x.getAttribute('data-i'))]], x); });
    on('applyall', function (x) { applyFindings(host, r, openOnes, x); });
    on('usemeta', function (x) { useMeta([(a.fixes || [])[Number(x.getAttribute('data-i'))]], x); });
    on('usemetagap', function (x) { useMeta([(a.absentFixes || [])[Number(x.getAttribute('data-i'))]], x); });
    on('metaall', function (x) {
      useMeta((a.fixes || []).concat(a.absentFixes || []).filter(function (f) { return f && f.t !== 'ad-remove' && f.t !== 'post-remove'; }), x);
    });
    on('metamore', function () { a.all = true; repaintAudit(''); });
    on('metaback', function (x) { metaBack(r, x); });
    on('metalink', function () {
      history.replaceState(null, '', '/admin/?s=clients&client=' + encodeURIComponent(st.client.slug) + '&tab=brand');
      if (bridge.show) bridge.show('clients');
    });
    on('metaskip', function (x) {
      window.ADspaceConfirm.ask({ title: 'Continue without Meta?', body: 'Meta did not answer, so the figures were not read. The reason is saved with the report.', go: 'Continue',
        field: { label: 'Reason', rows: 2, need: 'Enter a reason.' } }, function (why) {
        x.disabled = true;
        fileMeta(r, 'override', [], why).then(function () { return reloadAudit(r, ''); }).catch(function (e) { x.disabled = false; say(m, said(e), 'err'); });
      });
    });
    var b = host.querySelector('[data-a="audit"]');
    if (!b) return;
    /* With no commentary and no Meta to read, the audit has nothing to run:
       it rests and says why (ux-audit RPT-4). */
    if (!canMeta && !checkRun[r.id] && !Object.keys(commentaryNow(r)).length) {
      b.disabled = true;
      if (!said0) say(m, CHECK_SAID['no-text']);
    }
    /* One commentary check a colleague a report a day (an admin's five),
       within the colleague's AI uses for the day (2026-10-05). */
    var line = host.querySelector('[data-m="cleft"]');
    st.checkRoom = null;
    if (can) db.rpc('ai_check_left', { p_report: r.id }).then(function (res) {
      var d = res && res.data;
      if (res.error || !d || d.error || d.left == null || !host.isConnected) return;
      st.checkRoom = d;
      line.hidden = false; line.textContent = d.left + ' left';
      line.classList.toggle('is-out', !d.left);
      if (!d.left && !checkRun[r.id] && !canMeta) { b.disabled = true; say(m, aiLimit(d), 'warn'); }
    }).catch(function () { /* an older database: no line */ });
    b.addEventListener('click', function () { runAudit(host, r, can); });
  }
  /* Run audit: Against Meta (no AI use) and the commentary (asked first,
     as every AI use is). */
  function runAudit(host, r, can) {
    var m = host.querySelector('[data-m="cmsg"]');
    var doMeta = metaCan(r), room = st.checkRoom;
    var hasText = Object.keys(commentaryNow(r)).length > 0;
    var doText = can && hasText && !(room && !room.left);
    if (!doText) {
      if (doMeta) runMeta(r);
      if (can && !hasText) say(m, CHECK_SAID['no-text'], 'warn');
      else if (can && room && !room.left) say(m, aiLimit(room), 'warn');
      return;
    }
    var body = (doMeta ? 'Against Meta reads Meta\'s figures for the period, with no AI use. ' : '') +
      'The commentary check uses one of your commentary checks today' + (room ? ' (' + room.person + ' left).' : '.');
    window.ADspaceConfirm.ask({ title: 'Run the report audit?', body: body, go: 'Run audit' }, function () {
      if (doMeta) runMeta(r);
      runCheck(host, r);
    });
  }
  /* The findings' words put in place, field by field, through the draft's
     own save (`storeDraft`), so Undo puts back exactly what was there. */
  function applyFindings(host, r, list, btn) {
    var now = commentaryNow(r), next = {}, n = 0;
    list.forEach(function (f) {
      var cur = next[f.ref] != null ? next[f.ref] : now[f.ref];
      if (cur == null || !f.quote || cur.indexOf(f.quote) < 0) return;
      var t = cur.replace(f.quote, f.fix || '');
      if (!f.fix) t = t.replace(/[ \t]{2,}/g, ' ').replace(/ ([,.;:\uff0c\u3002\uff1b\uff1a])/g, '$1');
      next[f.ref] = t; n++;
    });
    var m = host.querySelector('[data-m="cmsg"]');
    if (!n) { say(m, 'The commentary has changed since this check. Run the audit again.', 'warn'); return; }
    var dr = { platforms: [], posts: [] }, plats = {};
    Object.keys(next).forEach(function (ref) {
      var x;
      if ((x = /^p:(.+):(summary|worked|improve|actions)$/.exec(ref))) { (plats[x[1]] = plats[x[1]] || { ref: x[1] })[x[2]] = next[ref]; }
      else if ((x = /^n:(.+)$/.exec(ref))) dr.posts.push({ ref: x[1], remark: next[ref] });
      else dr[ref] = next[ref];
    });
    dr.platforms = Object.keys(plats).map(function (k) { return plats[k]; });
    if (btn) btn.disabled = true;
    say(m, 'Saving…');
    var rid = r.id;
    var local = function (vals) { localDraft(rid, vals); };
    storeDraft(rid, dr).then(function (before) {
      local(draftAfter(before.insights, dr));
      fileReport('report.saved', 'Report audit · Commentary · ' + (n === 1 ? 'one correction applied' : n + ' corrections applied'), r, st.client);
      paintEditor();
      var card = st.host && st.host.querySelector('[data-m="aicheck"]');
      undoBar(n === 1 ? 'Correction applied.' : n + ' corrections applied.', card, function () {
        restoreDraft(rid, before).then(function () {
          local(before);
          fileReport('report.saved', 'Report audit · Commentary · ' + (n === 1 ? 'correction undone' : n + ' corrections undone'), r, st.client);
          paintEditor();
        }).catch(function (e) {
          var c2 = st.host && st.host.querySelector('[data-m="cmsg"]');
          if (c2) say(c2, said(e), 'err');
        });
      });
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      say(m, said(e), 'err');
    });
  }
  function runCheck(host, r) {
    var rid = r.id;
    checkRun[rid] = true;
    var b = host.querySelector('[data-a="audit"]');
    if (b) { b.disabled = true; b.textContent = 'Running'; }
    var tl = host.querySelector('[data-part="text"] small');
    if (tl) tl.textContent = 'Checking…';
    say(host.querySelector('[data-m="cmsg"]'), '');
    var asked = { r: st.open, c: st.client };
    db.functions.invoke('report-draft', { body: { report_id: rid, mode: 'check' } }).then(function (res) {
      var d = res && res.data;
      if (res.error || !d || d.error || !d.check) { var x = new Error((d && d.error) || 'ai-failed'); x.d = d; throw x; }
      return { last: { result: d.check } };
    }).catch(function (e) {
      return { said: e && e.message === 'ai-limit' ? aiLimit(e.d) : (CHECK_SAID[e && e.message] || AI_SAID[e && e.message] || said(e)) };
    }).then(function (out) {
      delete checkRun[rid];
      var n = out.last ? (out.last.result.findings || []).length : 0;
      fileReport(out.last ? 'report.ai_drafted' : 'report.ai_failed',
        'Report audit · Commentary · ' + (out.last ? (n ? n + ' to fix' : 'no issues') : out.said), asked.r, asked.c);
      var box = st.open && st.open.id === rid && st.host && st.host.querySelector('[data-m="aicheck"]');
      if (!box) return;
      if (out.last) { loadCheck(st.host, st.open); return; }
      loadCheckWith(box, out.said);
    });
  }
  function loadCheckWith(host, said0) {
    var r = st.open;
    db.rpc('ai_check_last', { p_report: r.id }).then(function (res) {
      var d = res && res.data;
      st.checkLast = d && !d.error && !d.none ? d : null;
    }).catch(function () { st.checkLast = null; }).then(function () {
      paintAudit(host, r, true, said0);
    });
  }
  var CHECK_SAID = {
    'no-text': 'Write the commentary before checking it.',
    'not-open': 'Only a report in draft or in review can be checked.',
    'ai-failed': 'The check did not complete. Try again.',
    'ai-incomplete': 'The check did not complete. Try again.'
  };

  /* The month's gate (2026-10-04): a report from October 2026 on is
     submitted once its month in My Work asks for it, holds its report task
     and its planned content; late, it asks why. Read as rows under the
     report's own checks; Submit rests where the reader may not go past. */
  function dueWord(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var my = new Date(d.getTime() + 8 * 3600000);
    return my.getUTCDate() + ' ' + MON[my.getUTCMonth()] + ' ' + my.getUTCFullYear();
  }
  function spanOf(m) {
    return ADspaceClock.date(m.starts, { year: false }) + ' to ' + ADspaceClock.date(m.ends, { year: false });
  }
  function gateWords(g) {
    var out = [];
    (g.missing || []).forEach(function (k) {
      if (k === 'no-month') out.push('No month in My Work covers this period.');
      else if (k === 'not-ticked') out.push('Its month in My Work does not include this report.');
      else if (k === 'no-task') out.push('Its month in My Work has no report task.');
      else if (k === 'content') out.push(g.made + ' of ' + g.planned + ' planned content tasks are in the month.');
      else if (k === 'posted') out.push((g.posted || 0) + ' of ' + g.planned + (g.links ? ' planned posts are linked to a report post with every date set.' : ' planned posts are live with every date set.'));
    });
    return out;
  }
  /* An Accounts Report waits on every planned post being live with its
     dates in (2026-11-05): each task not yet counted, and what it lacks. */
  var LACK = { draft: 'Draft due', due: 'Due date', post: 'Post date', live: 'Date it went live' };
  /* A post that dragged past its month is marked delayed from a draft
     (Reports Work), so the count passes; the task carries it until it goes
     live (2026-11-05). The reasons are a date move's. */
  var DELAY_KEYS = ['client_request', 'scope_change', 'capacity', 'pending_assets', 'pending_confirmation'];
  /* The words are My Work's own (reasonWord), read when asked: ops.js loads after this file. */
  function delayWord(k) { return k && window.ADspaceOps && ADspaceOps.reasonWord ? ADspaceOps.reasonWord(k) : ''; }
  function delayWhy() { return DELAY_KEYS.map(function (k) { return [k, delayWord(k)]; }); }
  var STAGE_WORD = { ready: 'Ready to start', in_progress: 'In progress', aqc_review: 'AQC review', revision_internal: 'Revision (Internal)',
    client_review: 'Client review', revision_client: 'Revision (Client)', approved: 'Approved', scheduled: 'Scheduled', live: 'Live',
    performance_review: 'Performance review', completed: 'Completed', on_hold: 'On hold', blocked: 'Blocked' };
  function stageWord(k) { return STAGE_WORD[k] || (k ? String(k).replace(/_/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }) : ''); }
  function lackHtml(list, r, g) {
    var open = bridge.may && bridge.may('ops', 'view');
    /* A planned post with no task has nothing to mark: the month is short
       until the task is added in My Work (2026-11-05). */
    var short = g && g.planned > g.made ? g.planned - g.made : 0;
    if ((!list || !list.length) && !short) return '';
    var mark = r && r.status === 'draft' && may('work');
    return '<div class="rp-lacks">' + (short ? '<div class="rp-lack is-short"><span class="rp-lack-t"><b>' + short + (short === 1 ? ' planned post has' : ' planned posts have') + ' no task</b>' +
      '<small>' + (short === 1 ? 'Add its task in My Work.' : 'Add their tasks in My Work.') + '</small></span><span class="rp-lack-acts">' +
      (open && st.client && st.client.slug ? '<button class="btn btn-sm btn-quiet" type="button" data-a="openmonth">Open' + ICON.go + '</button>' : '') + '</span></div>' : '') +
      (list || []).map(function (t) {
      var dates = (t.needs || []).filter(function (k) { return LACK[k]; }).map(function (k) { return LACK[k]; });
      var unlinked = (t.needs || []).indexOf('link') > -1;
      var said = t.delayed ? ['Delayed', delayWord(t.delayed_reason), t.delayed_note || ''].filter(Boolean).join(' · ')
        : [unlinked ? stageWord(t.stage_key) : '', unlinked ? 'Not linked to a post' : '', (t.needs || []).indexOf('stage') > -1 ? 'Not live' : '',
           dates.length ? dates.join(', ') + ' not set' : ''].filter(Boolean).join(' · ');
      return '<div class="rp-lack"><span class="rp-lack-t"><b>' + esc(t.code || ('#WT' + String(t.task_no).padStart(5, '0'))) + '</b>' +
        '<small>' + esc(said) + '</small></span><span class="rp-lack-acts">' +
        (mark && unlinked && linkable() && st.posts.some(function (p) { return p.posted_on && !linkOf(p.id); }) ?
          '<button class="btn btn-sm" type="button" data-a="linkfrom" data-id="' + esc(t.id) + '">Link post</button>' : '') +
        (mark ? '<button class="btn btn-sm" type="button" data-a="' + (t.delayed ? 'undelay' : 'delay') + '" data-id="' + esc(t.id) + '">' +
          (t.delayed ? 'Clear' : 'Mark delayed') + '</button>' : '') +
        (open ? '<button class="btn btn-sm btn-quiet" type="button" data-a="openpost" data-id="' + esc(t.id) + '">Open' + ICON.go + '</button>' : '') + '</span></div>';
    }).join('') + '</div>';
  }
  function markDelay(box, r, id, on, btn) {
    var m = box.querySelector('[data-m="check"]');
    var send = function (onNow, why, note) {
      if (btn) btn.disabled = true;
      return db.rpc('sm_report_post_delay', { p_report: r.id, p_task: id, p_reason: why || null, p_note: note || null, p_on: onNow }).then(function (res) {
        var d = res.data || {};
        if (res.error || d.error) {
          if (btn) btn.disabled = false;
          var e = d.error || '';
          say(m, e === 'not-draft' ? 'This report is no longer a draft. Refresh the page.' :
            e === 'posted' ? 'This post is already live with every date set. Refresh the page.' :
            e === 'not-in-month' ? 'This post is no longer in the report\'s month. Refresh the page.' :
            e === 'too-long' ? 'Enter a note of 300 characters at most.' :
            e === 'denied' ? 'You do not have permission to mark a post delayed. Please ask an admin.' : said(res.error || e), 'err');
          return false;
        }
        paintCheck(box);
        return true;
      });
    };
    if (!on) {
      var was = prevDelay;
      send(false).then(function (ok) {
        if (ok) undoBar('No longer marked delayed.', box.querySelector('.rp-checks'), function () { send(true, was.why, was.note); });
      }).catch(function (e) { say(m, said(e), 'err'); });
      return;
    }
    window.ADspaceConfirm.ask({ title: 'Mark delayed?', go: 'Mark delayed',
      body: 'The post counts towards this report and stays marked Delayed in My Work until it goes live. Its dates stay as planned.',
      fields: [
        { name: 'why', label: 'Reason', choices: [['', 'Choose a reason']].concat(delayWhy()), required: true },
        { name: 'note', label: 'Note', rows: 2, required: false }
      ] },
      function (v) {
        send(true, v.why, v.note).then(function (ok) {
          if (ok) undoBar('Marked delayed.', box.querySelector('.rp-checks'), function () { send(false); });
        }).catch(function (e) { say(m, said(e), 'err'); });
      });
  }
  var prevDelay = {};
  function loadGate(box, r) {
    db.rpc('sm_report_gate', { p_id: r.id }).then(function (res) {
      var g = res && res.data;
      if (!g || res.error || g.error || !g.applies || st.open !== r || !box.isConnected) return;
      st.gate = { id: r.id, g: g };
      var miss = g.missing || [];
      var has = function (k) { return miss.indexOf(k) > -1; };
      var row = function (ok, title, note, act, late) {
        return '<div class="rp-check rp-gate' + (ok ? ' is-done' : ' is-missing') + (late ? ' is-late' : '') + '">' +
          '<span class="rp-check-mark" aria-hidden="true">' + (ok ? ICON.tick : '') + '</span>' +
          '<span class="rp-check-t"><b>' + esc(title) + '</b><small>' + esc(note) + '</small></span>' + (act || '') + '</div>';
      };
      var mo = g.month;
      var html =
        row(!has('no-month') && !has('not-ticked'), 'Month in My Work',
          !mo ? 'No month covers this period' : (MON[Number(mo.period.slice(5, 7)) - 1] + ' ' + mo.period.slice(0, 4) + ' · ' + spanOf(mo) + (has('not-ticked') ? ' · Not planned' : ''))) +
        (mo && !has('not-ticked') ? row(!has('no-task'), 'Report task',
          g.task ? '#WT' + String(g.task.task_no).padStart(5, '0') : 'Missing',
          g.task && bridge.may && bridge.may('ops', 'view') ? '<button class="btn btn-sm btn-quiet" type="button" data-a="opentask">Open' + ICON.go + '</button>' : '') : '') +
        /* Planned content holds an Accounts Report alone: an Advertising
           Report reports the ads (2026-11-02). */
        (mo && r.kind !== 'ads' ? row(!has('content') && !has('posted'), 'Posts live',
          !g.planned ? 'None planned' : (g.posted == null ? g.made : g.posted) + ' of ' + g.planned + ' planned' +
            (g.delayed ? ' · ' + g.delayed + ' delayed' : '') +
            '') + lackHtml(g.lacking, r, g) : '') +
        row(!g.late, 'Due', dueWord(g.due) + (g.late ? ' · Late · Reason required' : ''), '', g.late);
      var card = box.querySelector('.rp-checks');
      if (card) card.insertAdjacentHTML('beforeend', html);
      var openTask = function (id) {
        history.replaceState(null, '', '/admin/?s=work&open=' + encodeURIComponent(id));
        if (bridge.show) bridge.show('work');
      };
      var open = box.querySelector('[data-a="opentask"]');
      if (open) open.addEventListener('click', function () { openTask(g.task.id); });
      box.querySelectorAll('[data-a="openpost"]').forEach(function (b) {
        b.addEventListener('click', function () { openTask(b.getAttribute('data-id')); });
      });
      var om = box.querySelector('[data-a="openmonth"]');
      if (om) om.addEventListener('click', function () {
        history.replaceState(null, '', '/admin/?s=work&view=months&wc=' + encodeURIComponent(st.client.slug));
        if (bridge.show) bridge.show('work');
      });
      box.querySelectorAll('[data-a="linkfrom"]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-id'), row = (g.lacking || []).filter(function (x) { return x.id === id; })[0] || {};
          var posts = st.posts.filter(function (p) { return p.posted_on && !linkOf(p.id); });
          window.ADspaceConfirm.ask({ title: 'Link post', go: 'Link',
            body: taskCode(row) + '. The task will take the post\'s date as the date it went live and move to Performance review.',
            fields: [{ name: 'post', label: 'Post', required: true, choices: [['', 'Choose a post']].concat(posts.map(function (p) {
              return [p.id, postName(p) + ' · ' + dayWord(p.posted_on)];
            })) }] }, function (v) {
            var p = st.posts.filter(function (x) { return x.id === v.post; })[0];
            if (p) linkPost(p, id, b, function () { paintCheck(box); });
          });
        });
      });
      box.querySelectorAll('[data-a="delay"], [data-a="undelay"]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-id'), on = b.getAttribute('data-a') === 'delay';
          var row = (g.lacking || []).filter(function (x) { return x.id === id; })[0] || {};
          prevDelay = { why: row.delayed_reason, note: row.delayed_note };
          markDelay(box, r, id, on, b);
        });
      });
      if (!g.ok && !g.may_override) {
        var sub = box.querySelector('[data-a="submit"]');
        if (sub) { sub.disabled = true; sub.removeAttribute('data-meta'); }
        var acts = box.querySelector('.rp-actions'), w = acts && acts.querySelector('.rp-wait');
        if (acts && !w) { w = document.createElement('span'); w.className = 'rp-wait'; acts.appendChild(w); }
        if (w) { w.textContent = 'Complete the month\'s checks above to submit.'; w.removeAttribute('data-meta'); }
      }
    }).catch(function () { /* an older database: no gate */ });
  }

  /* The report's record (the user, 2026-11-03: "who did it, what they did,
     when and optional why … full set"): every line filed against the
     report, its steps, saves, imports, audits and AI uses alike, drawn as
     every history is (`ADspaceRecords.paint`), newest first, a run of one
     act folded, the why in its detail. Lines filed before 2026-11-03 that
     could not be tied to one report are stood in for by the report's own
     dated steps, so Started, Submitted, Confirmed and Published are always
     there. Then the time from start to now (or to publishing). */
  function spanWord(ms) {
    var h = ms / 3600000;
    if (h < 1) return 'Under 1 h';
    if (h < 48) return Math.round(h) + ' h';
    var d = Math.floor(h / 24), rest = Math.round(h - d * 24);
    if (rest === 24) { d += 1; rest = 0; }
    return d + ' days' + (rest ? ' ' + rest + ' h' : '');
  }
  function stepMarks(r) {
    var live = (st.openVersions || []).filter(function (v) { return !v.withdrawn_at; })[0];
    return [
      ['report.created', r.created_at, nameOf(r.created_by), ''],
      ['report.submitted', r.status !== 'draft' && r.submitted_at, nameOf(r.submitted_by), r.reviewer_id && nameOf(r.reviewer_id) ? 'Reviewer: ' + nameOf(r.reviewer_id) : ''],
      ['report.confirmed', r.confirmed_at, nameOf(r.confirmed_by), ''],
      /* A version keeps who published it by name. */
      ['report.published', live && r.status === 'published' && live.published_at, (live && live.published_by) || '', '']
    ].filter(function (x) { return x[1]; });
  }
  function keyDates(r) {
    var marks = stepMarks(r);
    if (!marks.length) return '';
    var end = r.status === 'published' && marks[marks.length - 1][0] === 'report.published' ? new Date(marks[marks.length - 1][1]) : new Date();
    return '<div class="rp-sec rp-keydates"><div class="rp-sec-head"><h3 class="ovsec-title">Record of changes</h3></div>' +
      '<div class="ovcard rp-record"><div class="ovsec tline"><div class="rp-recbox" data-rec="' + esc(r.id) + '"></div>' +
      '<div class="tl-rule"></div><div class="tl-row tl-date"><span class="tl-lead"><span class="tl-what">' +
        (r.status === 'published' ? 'Total' : 'Total so far') + '</span></span><span class="tl-span">' +
        esc(spanWord(end - new Date(marks[0][1]))) + '</span></div></div></div></div>';
  }
  function loadRecord(box, r) {
    var host = box.querySelector('.rp-recbox');
    if (!host || !window.ADspaceRecords) return;
    var A = window.ADspaceAdmin || {};
    var draw = function (rows) {
      /* A step the record does not hold is drawn from the report's own date. */
      stepMarks(r).forEach(function (m) {
        if (rows.some(function (x) { return x.action === m[0]; })) return;
        rows.push({ _col: true, actor: m[2] || '', action: m[0], subject: (st.client || {}).name || '',
          detail: periodWord(r.period_start, r.period_end) + (m[3] ? ' · ' + m[3] : ''), created_at: m[1] });
      });
      rows.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      if (host.isConnected === false) return;
      window.ADspaceRecords.paint(host, rows.map(function (x) {
        var it = A.record ? A.record(x) : { at: x.created_at, who: x.actor, what: x.action, detail: x.detail };
        /* The report is the page: its client and period are not said again
           on each line; the version stays. */
        it.on = '';
        var pw = periodWord(r.period_start, r.period_end) + ' \u00b7 ';
        ['detail', 'rest'].forEach(function (k) {
          if (typeof it[k] === 'string' && it[k].indexOf(pw) === 0) it[k] = it[k].slice(pw.length);
        });
        /* A step drawn from the report's date names who took it, else nobody. */
        if (x._col) it.who = x.actor || '';
        return it;
      }));
    };
    if (UI && UI.skeleton) UI.skeleton(host, 3);
    db.rpc('sm_report_history', { p_id: r.id }).then(function (res) {
      var d = res.data || {};
      if (res.error || d.error) { draw([]); return; }
      draw((d.rows || []).slice());
    }).catch(function () { draw([]); });
  }

  function moreMenu(r, live) {
    /* Download (2026-10-07): the file itself under its own name, to send;
       Preview PDF's tab holds a passing address and the browser's own name. */
    var M = window.ADspaceMenu;
    var items = [M.item('download', 'Download PDF')];
    /* Every version the client was given, each its own file (2026-10-07). */
    if ((st.openVersions || []).length) items.push(M.item('versions', 'Show versions'));
    /* A report in review from before reviewers is given one the same way. */
    if (r.status === 'review' && may('work') &&
        (r.submitted_by === myId() || (r.reviewer_id && r.reviewer_id === myId()) || isAdmin())) {
      items.push(M.item('reassign', r.reviewer_id ? 'Change reviewer' : 'Assign reviewer'));
    }
    /* A draft started under a temporary client moves to its own (an
       admin's, 2026-10-06). */
    if (r.status === 'draft' && bridge.may && bridge.may('reports.transfer', 'work')) items.push(M.item('move', 'Transfer client'));
    /* White-label work for a partner (2026-10-07): a client ticked White
       label lends its wide logo, and the report names the brand it covers,
       while it stays under the client who pays. */
    if (r.status !== 'published' && bridge.may && bridge.may('reports.whitelabel', 'work') && st.client && st.client.white_label && st.wlBrands > 0) items.push(M.item('whitelabel', 'White label'));
    /* The sent day is set from the head's Sent fact (Mark as sent, else the
       day and its pen); the ⋯ holds only its way back (the user, 2026-10-09:
       the menu repeated the pen). */
    if (r.status === 'published' && may('work') && r.sent_on) {
      items.push(M.item('unsent', 'Mark as not sent'));
    }
    if (live && may('manage')) items.push(M.item('unpublish', 'Unpublish', '', '', 'data-soft'));
    if (may('manage')) items.push(M.item('delete', 'Delete'));
    if (!items.length) return '';
    return '<span class="team-act kmenu-wrap"><button class="kmenu-btn" type="button" aria-label="More" aria-haspopup="true" aria-expanded="false" data-a="more">' + ICON.more + '</button>' +
      '<div class="kmenu" hidden>' + items.join('') + '</div></span>';
  }

  /* A step that moves the report repaints it from the database and says what
     happened under the head, where the status chip has just changed. */
  function stepCall(fn, args, done, btn, m, after) {
    if (btn) btn.disabled = true;
    db.rpc(fn, args).then(function (res) {
      if (btn) btn.disabled = false;
      var d = res.data || {};
      if (res.error || d.error) { say(m, said(res.error || d), 'err'); return; }
      if (after) after();
      reopen(done);
    }).catch(function (e) { if (btn) btn.disabled = false; say(m, said(e), 'err'); });
  }
  function reopen(done, after) {
    var id = st.open.id;
    st.open = { id: id }; st.step = '';
    if (bridge.setUrl) bridge.setUrl();
    openReport(id, true);
    var tries = 0;
    (function tell() {
      var el = st.host && st.host.querySelector('.rp-head [data-m="head"]');
      if (el && st.open && st.open.client_id) { if (done) say(el, done, 'ok'); if (after) after(); return; }
      if (++tries < 40) setTimeout(tell, 50);
    })();
  }

  /* Who reviews: the colleagues the database offers (Reports Full Access or
     an admin, never the submitter unless an admin), the client's last reviewer first
     chosen. One question with the reviewer as its field. */
  function pickReviewer(r, btn, m, ask, then) {
    if (btn) btn.disabled = true;
    Promise.all([db.rpc('sm_report_reviewers', { p_id: r.id }), loadNames()]).then(function (got) {
      if (btn) btn.disabled = false;
      var res = got[0], d = (res && res.data) || {};
      if (res.error || d.error) { say(m, said(res.error || d), 'err'); return; }
      var pool = (d.reviewers || []).filter(function (x) { return !ask.skip || x.id !== ask.skip; });
      if (!pool.length) { say(m, 'No colleague can review this report. Please ask an admin to give a colleague Reports at Full control.', 'err'); return; }
      /* Changing the reviewer opens on another colleague, never on Me. */
      var pick = (pool.filter(function (x) { return x.last; })[0] ||
        (ask.skip && pool.filter(function (x) { return !x.self; })[0]) || pool[0]).id;
      /* An admin may review their own (2026-10-16): offered as Me, chosen. */
      var who = { name: 'who', label: 'Reviewer', choices: pool.map(function (x) { return [x.id, x.self ? 'Me (' + x.name + ')' : (x.code ? x.code + ' · ' : '') + x.name]; }), value: pick };
      /* A late report, or one past its month's gate, says why in the same
         question (2026-10-04). */
      if (ask.reason || ask.ai) {
        var fs = [who];
        if (ask.reason) fs.push({ name: 'why', label: ask.reason, rows: 2, need: 'Enter a reason.' });
        if (ask.ai) fs.push(AIQ.field('commentary'));
        window.ADspaceConfirm.ask({ title: ask.title, body: ask.body, go: ask.go, fields: fs,
          check: ask.ai ? AIQ.refused : null },
          function (v) { then(v.who, v.why); });
        return;
      }
      window.ADspaceConfirm.ask({ title: ask.title, body: ask.body, go: ask.go,
        field: { label: who.label, choices: who.choices, value: who.value } },
        function (w) { then(w); });
    }).catch(function () { if (btn) btn.disabled = false; say(m, said({ message: 'The reviewers could not be loaded. Try again.' }), 'err'); });
  }

  function wireSteps(box) {
    var r = st.open, m = box.querySelector('[data-m="check"]');
    var on = function (a, fn) { var b = box.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener('click', function () { fn(b); }); };
    on('submit', function (b) {
      var slips = figureSlips() || [];
      if (slips.length) { say(m, slipWords(slips) + ' ' + (slips.length > 1 ? 'do' : 'does') + ' not match the report. Correct the commentary to submit.', 'err'); return; }
      if (sumIssues().issues.length) { say(m, 'The account figures do not add up. Correct them to submit.', 'err'); return; }
      var g = st.gate && st.gate.id === r.id ? st.gate.g : null;
      var past = g && g.applies && !g.ok, late = g && g.applies && g.late;
      var ask = { title: 'Submit?', body: 'The reviewer will be notified and will check it before it is published. It cannot be edited while in review.', go: 'Submit' };
      if (past || late) {
        ask.title = past ? 'Submit anyway?' : 'Submit late?';
        ask.body = (past ? gateWords(g).join(' ') + ' ' : '') + (late ? 'It was due ' + dueWord(g.due) + '. ' : '') +
          'The reason is saved with the report.';
        ask.reason = 'Reason';
      }
      /* Commentary written with AI is declared read in the same question
         (2026-10-10): the database says whether Write with AI drafted it. */
      b.disabled = true;
      db.rpc('ai_written', { p_report: r.id }).then(function (res) { return !res.error && res.data === true; })
        .catch(function () { return false; }).then(function (ai) {
          b.disabled = false;
          if (ai && AIQ) ask.ai = true;
          pickReviewer(r, b, m, ask, function (who, why) {
            var args = { p_id: r.id, p_reviewer: who };
            if (why) args.p_reason = why;
            stepCall('sm_report_submit', args, who === myId() ? 'Submitted. You are its reviewer.' : 'Submitted to ' + nameOf(who) + '.', b, m, ai ? function () {
              fileReport('report.saved', 'Commentary written with AI, read and confirmed', r);
            } : null);
          });
        });
    });
    on('confirm', function (b) {
      /* An admin confirming for the named reviewer says so first; the
         record files it "in place of" them (2026-10-04). */
      if (r.reviewer_id && r.reviewer_id !== myId() && r.submitted_by !== myId()) {
        window.ADspaceConfirm.ask({ title: 'Confirm in place of ' + (nameOf(r.reviewer_id) || 'the reviewer') + '?', body: 'The Record of changes will note that you confirmed it in their place.', go: 'Confirm' }, function () {
          stepCall('sm_report_confirm', { p_id: r.id }, 'Confirmed.', b, m);
        });
        return;
      }
      /* An admin may confirm a report they submitted (the user, 2026-10-02:
         the hierarchy ends with them), after a question saying so. */
      if (r.submitted_by && r.submitted_by === myId()) {
        window.ADspaceConfirm.ask({ title: 'Confirm your own report?', body: 'You submitted it, so no second person will have checked it.', go: 'Confirm' }, function () {
          stepCall('sm_report_confirm', { p_id: r.id }, 'Confirmed.', b, m);
        });
        return;
      }
      stepCall('sm_report_confirm', { p_id: r.id }, 'Confirmed.', b, m);
    });
    on('publish', function (b) {
      var slips = figureSlips() || [];
      if (slips.length) { say(m, slipWords(slips) + ' ' + (slips.length > 1 ? 'do' : 'does') + ' not match the report. Send it back to correct the commentary.', 'err'); return; }
      if (sumIssues().issues.length) { say(m, 'The account figures do not add up. Send it back to correct them.', 'err'); return; }
      /* Meta's figures still move while the period runs, so an Advertising
         Report it is read for publishes from the day after (2026-10-12). */
      if (r.kind === 'ads' && metaCan(r) && periodRuns(r)) {
        say(m, 'The period runs until ' + ADspaceClock.date(r.period_end) + '. Publish from ' + ADspaceClock.date(countsFrom(r)) + ', once the Report audit reads Meta.', 'warn');
        return;
      }
      window.ADspaceConfirm.ask({ title: 'Publish to ' + st.client.name + '?', body: 'The client can read and download it in their portal.', go: 'Publish' },
        function () {
          /* An Advertising Report is read against Meta again at the press
             (2026-10-09); it publishes only on a match, or on an admin's
             reason to continue without Meta given since it was confirmed.
             An Accounts Report publishes on the reading it was submitted on. */
          var al = st.audit && st.audit.id === r.id ? st.audit.last : null, lst = al && al.last;
          var passed = lst && lst.outcome === 'override' && lst.current && new Date(lst.at) >= new Date(r.confirmed_at || 0);
          if (r.kind !== 'ads' || !metaCan(r) || passed) { publishNow(b); return; }
          b.disabled = true;
          var was = b.innerHTML;
          b.textContent = 'Reading Meta…';
          runMeta(r).then(function (res) {
            b.disabled = false; b.innerHTML = was;
            if (res.outcome === 'match') { publishNow(b); return; }
            say(m, res.outcome === 'mismatch' ? 'Meta\'s figures changed since the report was submitted. See the Report audit.'
              : res.outcome === 'unavailable' ? (isAdmin() ? 'Meta did not answer. Continue without Meta in the Report audit, then publish.' : 'Meta did not answer. Try again later, or ask an admin to continue without Meta.')
              : res.said || 'Meta did not answer. Try again.', 'err');
          });
        });
    });
    function publishNow(b) {
      b.disabled = true;
      db.rpc('sm_report_publish', { p_id: r.id }).then(function (res) {
        b.disabled = false;
        var d = res.data || {};
        if (res.error || d.error) { say(m, said(res.error || d), 'err'); return; }
        /* The version's PDF is kept as it goes out (2026-10-07). */
        reopen('Published to the client portal.', function () {
          keepPublished(d.version_id, r.client_id).catch(function (e) {
            say(st.host && st.host.querySelector('.rp-head [data-m="head"]'), 'Published to the client portal. The PDF was not kept: ' + said(e), 'warn');
          });
        });
      }).catch(function (e) { b.disabled = false; say(m, said(e), 'err'); });
    }
    on('revise', function (b) {
      window.ADspaceConfirm.ask({ title: 'Revise this report?', body: 'Version ' + (r.version_no + 1) + ' starts as a draft. The client keeps version ' + r.version_no + ' until it is published.', go: 'Revise' },
        function () { stepCall('sm_report_revise', { p_id: r.id }, 'Version ' + (r.version_no + 1) + ' is a draft.', b, m); });
    });
    on('return', function (b) {
      window.ADspaceConfirm.ask({ title: 'Send back to draft?', go: 'Send back', field: { label: 'Changes', rows: 3, need: 'Enter the changes.' } },
        function (note) { stepCall('sm_report_return', { p_id: r.id, p_note: note }, 'Sent back to draft.', b, m); });
    });
  }

  function wireHead(box) {
    var r = st.open, m = box.querySelector('[data-m="head"]');
    var on = function (a, fn) { var b = box.querySelector('.rp-head [data-a="' + a + '"]'); if (b) b.addEventListener('click', function () { fn(b); }); };
    on('pdf', function (b) { downloadPdf(b, m); });
    on('download', function (b) {
      b.closest('.kmenu').hidden = true;
      downloadPdf(box.querySelector('.rp-head [data-a="pdf"]') || b, m, true);
    });
    on('versions', function (b) {
      b.closest('.kmenu').hidden = true;
      versionsSheet(box.querySelector('.rp-head [data-a="more"]'));
    });
    on('more', function (b) {
      var menu = b.parentNode.querySelector('.kmenu');
      var open = menu.hidden;
      menu.hidden = !open; b.setAttribute('aria-expanded', String(open));
      if (open && window.ADspaceMenu) window.ADspaceMenu.place(b, menu);
    });
    on('reassign', function (b) {
      b.closest('.kmenu').hidden = true;
      var first = !r.reviewer_id;
      pickReviewer(r, null, m, { title: first ? 'Assign reviewer?' : 'Change reviewer?', body: 'The reviewer will be notified.', go: first ? 'Assign' : 'Change', skip: r.reviewer_id },
        function (who) { stepCall('sm_report_assign', { p_id: r.id, p_reviewer: who }, (first ? 'Assigned to ' : 'Reviewer changed to ') + nameOf(who) + '.', null, m); });
    });
    on('move', function (b) {
      b.closest('.kmenu').hidden = true;
      clientsReady.then(function () {
        var pool = hub.clients.filter(function (c) { return c.id !== r.client_id; });
        if (!pool.length) { say(m, 'There is no other active client to transfer to.', 'err'); return; }
        window.ADspaceConfirm.ask({ title: 'Transfer to another client?', body: 'The accounts, posts, ads and commentary will move with the report.', go: 'Transfer',
          field: { label: 'Client', choices: [['', 'Choose a client']].concat(pool.map(function (c) { return [c.id, F.named(c.client_code, c.name)]; })),
            value: '', need: 'Choose a client.' } },
          function (to) {
            var name = (hub.byClient[to] || {}).name || 'the client';
            db.rpc('sm_report_move', { p_id: r.id, p_client: to }).then(function (res) {
              var d = res.data || {};
              if (res.error || d.error) {
                var e = (d && d.error) || '';
                say(m, e === 'not-draft' ? 'Only a draft can be transferred.' : e === 'white-label' ? 'Set White label back to the client first.' : e === 'not-active' ? 'Choose an Active client.' :
                  e === 'exists' ? name + ' already has a report for this period.' : said(res.error || d), 'err');
                return;
              }
              reopen('Transferred to ' + name + '.');
            });
          });
      });
    });
    on('whitelabel', function (b) {
      b.closest('.kmenu').hidden = true;
      /* The report's own client's brands (2026-10-07): a white-label client
         is serviced for its brands, each its own report a period. */
      Promise.all([
        db.from('clients').select('id, name, white_label').eq('id', r.client_id).maybeSingle(),
        db.rpc('client_brands_list', { p_client: r.client_id })
      ]).then(function (x) {
        var c = (x[0] && x[0].data) || {};
        if (x[0] && x[0].error) { say(m, said(x[0].error), 'err'); return; }
        if (x[1] && x[1].error) { say(m, said(x[1].error), 'err'); return; }
        var bs = ((x[1] && x[1].data && x[1].data.brands) || []).filter(function (q) { return q.active || q.id === r.brand_id; });
        if (!c.white_label || !bs.length) {
          say(m, !c.white_label ? 'Tick White label on ' + (c.name || 'the client') + '\'s Brand first.' : 'Add a brand on ' + (c.name || 'the client') + '\'s Brand first.', 'warn');
          return;
        }
        window.ADspaceConfirm.ask({ title: 'White label', go: 'Save',
          fields: [
            { name: 'brand', label: 'For', required: false, value: r.brand_id || '',
              choices: [['', (c.name || 'Client') + ' (no white label)']].concat(bs.map(function (q) { return [q.id, q.name]; })) }
          ] },
          function (v) {
            db.rpc('sm_report_brand', { p_id: r.id, p_brand: (v && v.brand) || null }).then(function (res) {
              var d = res.data || {};
              if (res.error || d.error) {
                var e = (d && d.error) || '';
                say(m, e === 'published' ? 'A published report keeps its brand. Revise it first.' :
                  e === 'exists' ? 'That brand already has a report for this period.' :
                  e === 'bad-brand' ? 'That brand is no longer offered.' :
                  e === 'index-pending' ? 'This feature is not available yet. Please contact an admin.' : said(res.error || d), 'err');
                return;
              }
              reopen('Saved.');
            }).catch(function (e) { say(m, said(e), 'err'); });
          });
      }).catch(function (e) { say(m, said(e), 'err'); });
    });
    var sentCall = function (day) {
      db.rpc('sm_report_sent', { p_id: r.id, p_on: day || null }).then(function (res) {
        var d = res.data || {};
        if (res.error || d.error) {
          var e = (d && d.error) || '';
          say(m, e === 'bad-date' ? 'Choose a day from the period\'s start up to today.' : e === 'not-published' ? 'Only a published report can be marked as sent.' : said(res.error || d), 'err');
          return;
        }
        reopen(day ? 'Marked as sent.' : 'Marked as not sent.');
      }).catch(function (e) { say(m, said(e), 'err'); });
    };
    var askDay = function () {
      var today = ADspaceClock.today();
      window.ADspaceConfirm.ask({ title: r.sent_on ? 'Change sent date' : 'Mark as sent', go: 'Save',
        fields: [{ name: 'day', label: 'Sent on', type: 'date', value: r.sent_on || today, min: r.period_start, max: today, required: true }] },
        function (v) { sentCall(v && v.day); });
    };
    on('sent', function (b) { b.closest('.kmenu').hidden = true; askDay(); });
    on('sentfact', function () { askDay(); });
    /* Send on WhatsApp (2026-10-09; the composer from 2026-10-10,
       js/whatsapp.js): drawn where the report template is on and the group
       may send a report on WhatsApp; it opens the composer on the client's
       main contact with this report attached, and a report sent is marked
       as sent today. */
    var waBtn = box.querySelector('.rp-head [data-a="wasend"]');
    if (waBtn && window.ADspaceWhatsApp && window.ADspaceWhatsApp.may('report')) {
      window.ADspaceWhatsApp.on('report').then(function (yes) { waBtn.hidden = !yes; });
    }
    on('wasend', function (b) {
      window.ADspaceWhatsApp.compose({ purpose: 'report', clientId: r.client_id, reportId: r.id, opener: b,
        onSent: function (d, line) {
          if (d.reportId !== r.id || r.sent_on) { say(m, line, 'ok'); return; }
          var today = ADspaceClock.today();
          /* A report sent and not marked as sent says so, never Sent alone. */
          db.rpc('sm_report_sent', { p_id: r.id, p_on: today }).then(function (res) {
            var no = res.error || (res.data && res.data.error ? res.data : null);
            if (no) { say(m, line + ' It was not marked as sent: ' + said(no), 'warn'); return; }
            reopen(line);
          }).catch(function (e) { say(m, line + ' It was not marked as sent: ' + said(e), 'warn'); });
        } });
    });
    on('unsent', function (b) { b.closest('.kmenu').hidden = true; sentCall(null); });
    on('unpublish', function (b) {
      b.closest('.kmenu').hidden = true;
      window.ADspaceConfirm.ask({ title: 'Unpublish this report?', body: 'The client will no longer be able to read it. It can be published again.', go: 'Unpublish', tone: 'warn',
        field: { label: 'Reason', need: 'Enter a reason.' } },
        function (why) { stepCall('sm_report_unpublish', { p_id: r.id, p_reason: why }, 'Unpublished.', null, m); });
    });
    on('delete', function (b) {
      b.closest('.kmenu').hidden = true;
      var word = periodWord(r.period_start, r.period_end);
      var seen = (st.openVersions || []).length;
      window.ADspaceConfirm.ask({ title: 'Delete this report?', body: (r.kind === 'ads' ? 'Its ads and commentary will be deleted with it.' : 'Its accounts, posts and commentary will be deleted with it.') +
        (seen ? ' It has been published, and ' + (seen === 1 ? 'its version' : 'its ' + seen + ' versions') + ' will be removed from the client portal.' : '') + ' This cannot be undone.', go: 'Delete', tone: 'danger',
        field: { label: 'Type ' + word + ' to confirm', match: word, mismatch: 'That does not match the period. Type the period as shown.' } },
        function (typed) {
          db.rpc('sm_report_delete', { p_id: r.id, p_confirm: typed }).then(function (res) {
            var d = res.data || {};
            if (res.error || d.error) { say(m, said(res.error || d), 'err'); return; }
            st.open = null; goReport('');
          }).catch(function (e) { say(m, said(e), 'err'); });
        });
    });
  }

  /* SENT TO THE CLIENT? (the user, 2026-10-06: Mark as sent sat out of
     sight in the head's ⋯). Once a published report not yet marked sent
     has its PDF drawn (Preview PDF or Download), a line under the head asks,
     and stays through a repaint until it is answered or closed: one press
     marks it sent today, with Undo where it happened. The ⋯ keeps Mark as
     sent for any other day. */
  function askSent() {
    var r = st.open, head = st.host && st.host.querySelector('.rp-head');
    if (!r || !head || r.status !== 'published' || r.sent_on || !may('work')) return;
    st.askSent = r.id;
    if (head.querySelector('.rp-sentask')) return;
    var line = document.createElement('div');
    line.className = 'rp-sentask';
    line.setAttribute('role', 'status');
    line.innerHTML = '<span class="rp-sentask-q">Sent to the client?</span>' +
      '<button class="btn btn-sm" type="button" data-a="sentnow">Mark as sent</button>' +
      '<button class="iconbtn rp-sentask-x" type="button" data-a="sentno" aria-label="Close">' + ICON.close + '</button>';
    head.insertBefore(line, head.querySelector('[data-m="head"]'));
    var m = head.querySelector('[data-m="head"]');
    line.querySelector('[data-a="sentno"]').addEventListener('click', function () { st.askSent = null; line.remove(); });
    line.querySelector('[data-a="sentnow"]').addEventListener('click', function (e) {
      var b = e.currentTarget;
      var today = ADspaceClock.today();
      b.disabled = true;
      db.rpc('sm_report_sent', { p_id: r.id, p_on: today }).then(function (res) {
        var d = res.data || {};
        if (res.error || d.error) { b.disabled = false; say(m, said(res.error || d), 'err'); return; }
        st.askSent = null;
        reopen('', function () {
          undoBar('Marked as sent.', st.host.querySelector('.rp-head'), function () {
            db.rpc('sm_report_sent', { p_id: r.id, p_on: null }).then(function (back) {
              var bd = back.data || {};
              if (back.error || bd.error) { say(st.host.querySelector('.rp-head [data-m="head"]'), said(back.error || bd), 'err'); return; }
              reopen('Marked as not sent.');
            });
          });
        });
      }).catch(function (x) { b.disabled = false; say(m, said(x), 'err'); });
    });
  }

  /* The file the client reads: a published report downloads its published
     version; anything else is a preview drawn from the rows as they stand,
     marked Draft on every page. */
  function downloadPdf(btn, m, save) {
    var r = st.open;
    var live = (st.openVersions || []).filter(function (v) { return !v.withdrawn_at; })[0];
    var tab = save ? window.ADspaceDocs.tabFor() : openTab();
    btn.disabled = true;
    say(m, 'Drawing the PDF…');
    /* A published report hands over the file kept as it went out. */
    var job = r.status === 'published' && live
      ? versionFile(live, r.client_id, function () { return versionSnap(live.id); }, fileNameOf(r, st.client && st.client.name))
          .then(function (f) { return handOver(f, tab); })
      : db.rpc('sm_report_snapshot', { p_id: r.id, p_final: false }).then(function (x) {
          if (x.error || (x.data && x.data.error)) throw new Error(x.error ? x.error.message : x.data.error);
          return x.data;
        }).then(function (snap) { return saveFile(snap, tab); });
    job.then(function (warn) {
      btn.disabled = false;
      say(m, warn ? (tab && !tab.closed ? 'Opened. ' : 'Downloaded. ') + warn : (tab && !tab.closed ? '' : 'Downloaded.'), warn ? 'warn' : 'ok');
      askSent();
    }).catch(function (e) {
      btn.disabled = false;
      if (tab && !tab.closed) tab.close();
      say(m, said(e), 'err');
    });
  }

  /* VERSIONS (2026-10-07): every version the client was given, newest
     first, each with when and by whom it went out, whether the portal shows
     it or it was taken off and why, and its own file as it went out. */
  function versionsSheet(opener) {
    var r = st.open;
    var box = sheetShell('rpVerSheet', 'Versions', '<div data-m="vers"></div>',
      '<button class="btn btn-quiet" type="button" data-a="cancel">Close</button>');
    var host = box.querySelector('[data-m="vers"]'), m = box.querySelector('[data-m="sheet"]');
    var vers = (st.openVersions || []).slice().sort(function (a, b) { return b.version_no - a.version_no; });
    var live = vers.filter(function (v) { return !v.withdrawn_at; })[0];
    say(m, '');
    /* A line of parts wraps between its parts; the reason, being typed,
       breaks where it must. */
    var nb = function (t) { return '<span class="nb">' + esc(t) + '</span>'; };
    /* Restore puts a version back as the draft (Reports at Work, a draft or
       a published report); Delete takes one the portal no longer shows
       (Full Access) (2026-10-25). */
    var canRestore = may('work') && (r.status === 'draft' || r.status === 'published');
    var canDelete = function (v) { return may('manage') && !(live && v.id === live.id); };
    host.innerHTML = '<div class="rp-vlist">' + vers.map(function (v) {
      var meta = [nb('Published ' + stampWord(v.published_at)) + (v.published_by ? ' ' + nb('by ' + v.published_by) : '')];
      if (v.withdrawn_at) meta.push(nb('Unpublished ' + stampWord(v.withdrawn_at)) + (v.withdraw_reason ? ': ' + esc(v.withdraw_reason) : ''));
      else if (live && v.id === live.id) meta.push(nb('On the client portal'));
      var acts = [canRestore ? 'Restore' : '', canDelete(v) ? 'Delete' : ''].filter(Boolean);
      return '<div class="rp-vrow" data-v="' + esc(v.id) + '">' +
        '<span class="rp-name"><b>Version ' + v.version_no + '</b><small>' + meta.join(' · ') + '</small></span>' +
        '<span class="rp-vact"><button class="btn btn-sm" type="button" data-a="vdl">' + ICON.file + 'Download</button>' +
        (acts.length ? rowMenu(acts) : '') + '</span></div>';
    }).join('') + '</div>';
    var shut = function () {
      Array.prototype.forEach.call(host.querySelectorAll('.kmenu'), function (k) {
        k.hidden = true;
        var kb = k.parentNode.querySelector('.kmenu-btn'); if (kb) kb.setAttribute('aria-expanded', 'false');
      });
    };
    if (!box._vshut) { box._vshut = 1; box.addEventListener('click', function (e) { if (!e.target.closest('.kmenu-wrap')) Array.prototype.forEach.call(box.querySelectorAll('.rp-vlist .kmenu'), function (k) { k.hidden = true; }); }); }
    Array.prototype.forEach.call(host.querySelectorAll('.kmenu-btn'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var menu = b.parentNode.querySelector('.kmenu'), open = menu.hidden;
        shut();
        menu.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(b, menu);
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('.kmenu-item[data-act]'), function (it) {
      it.addEventListener('click', function () {
        var v = vers.filter(function (x) { return x.id === it.closest('[data-v]').getAttribute('data-v'); })[0];
        var b = it.closest('.kmenu-wrap').querySelector('.kmenu-btn');
        shut();
        if (!v) return;
        if (it.getAttribute('data-act') === 'Restore') {
          var next = r.status === 'published' ? r.version_no + 1 : r.version_no;
          window.ADspaceConfirm.ask({
            title: 'Restore version ' + v.version_no + '?',
            body: (r.status === 'published'
              ? 'Version ' + next + ' starts as a draft holding version ' + v.version_no + '\'s figures and commentary.'
              : 'The draft\'s figures and commentary will be replaced by version ' + v.version_no + '\'s. Changes made to this draft will be lost. This cannot be undone.') +
              (live ? ' The client keeps version ' + live.version_no + ' until a version is published.' : ''),
            /* Over a draft the edits are lost, so the question says so and
               asks in warn (2026-10-27, RPT-13). */
            go: 'Restore', tone: r.status === 'published' ? undefined : 'warn'
          }, function () {
            b.disabled = true; say(m, '');
            db.rpc('sm_report_version_restore', { p_version: v.id }).then(function (res) {
              b.disabled = false;
              var d = res.data || {};
              if (res.error || d.error) { say(m, said(res.error || d), 'err'); return; }
              window.ADspaceSheet.close();
              reopen('Version ' + v.version_no + ' restored as the draft of version ' + d.version_no + '.');
            }).catch(function (e) { b.disabled = false; say(m, said(e), 'err'); });
          });
          return;
        }
        window.ADspaceConfirm.ask({
          title: 'Delete version ' + v.version_no + '?',
          body: 'Version ' + v.version_no + ' and its saved PDF will be deleted. This cannot be undone.',
          go: 'Delete', tone: 'danger', wait: true
        }, function () {
          return db.rpc('sm_report_version_delete', { p_version: v.id }).then(function (res) {
            var d = res.data || {};
            if (res.error || d.error) return said(res.error || d);
            st.openVersions = (st.openVersions || []).filter(function (x) { return x.id !== v.id; });
            versionsSheet(opener);
            say(box.querySelector('[data-m="sheet"]'), 'Version ' + v.version_no + ' deleted.', 'ok');
            return '';
          }).catch(function (e) { return said(e); });
        });
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-a="vdl"]'), function (b) {
      b.addEventListener('click', function () {
        var v = vers.filter(function (x) { return x.id === b.closest('[data-v]').getAttribute('data-v'); })[0];
        if (!v) return;
        var tab = window.ADspaceDocs.tabFor();
        b.disabled = true; say(m, 'Drawing the PDF…');
        versionFile(v, r.client_id, function () { return versionSnap(v.id); }, fileNameOf(r, st.client && st.client.name))
          .then(function (f) { return handOver(f, tab); })
          .then(function (warn) { b.disabled = false; say(m, warn ? 'Downloaded. ' + warn : 'Downloaded.', warn ? 'warn' : 'ok'); })
          .catch(function (e) { window.ADspaceDocs.shut(tab); b.disabled = false; say(m, said(e), 'err'); });
      });
    });
    window.ADspaceSheet.show(box, { opener: opener });
  }

  // ---- Accounts ----------------------------------------------------------------------
  function growthOf(a) {
    if (a.growth_override != null) return Number(a.growth_override);
    if (a.followers_start != null && a.followers_end != null) return Number(a.followers_end) - Number(a.followers_start);
    return null;
  }
  function signed(n) { return n == null ? '—' : (n > 0 ? '+' : '') + Number(n).toLocaleString('en-GB'); }

  function paintAccounts() {
    paintSteps();
    var box = st.host.querySelector('.rp-accs');
    if (!box) return;
    var ed = editable();
    if (!st.platforms.length) {
      /* The section head carries Add account; the empty line does not say it twice. */
      UI.emptyLine(box, 'No accounts.');
      return;
    }
    box.innerHTML = '<div class="crm-table softpanel rp-acc-table">' +
      '<div class="crm-head rp-acc-row"><span>Account</span><span>Followers</span><span>Growth</span><span>Figures</span><span></span></div>' +
      st.platforms.map(function (a) {
        return '<div class="crm-row rp-acc-row" data-id="' + esc(a.id) + '">' +
          '<span class="rp-name"><b>' + esc(a.account_name || platWord(a)) + '</b><small>' +
            esc([a.account_name ? platWord(a) : '', a.group_label || ''].filter(Boolean).join(' · ')) + '</small></span>' +
          '<span class="rp-num">' + (a.followers_start != null || a.followers_end != null ? fmt(a.followers_start) + ' to ' + fmt(a.followers_end) : '<span class="mute">—</span>') + '</span>' +
          '<span class="rp-num">' + esc(signed(growthOf(a))) + '</span>' +
          '<span class="rp-figs">' + esc((a.metrics || []).map(function (k) { return METRIC_WORD[k] || k; }).join(', ')) + '</span>' +
          (ed ? rowMenu(['Edit', 'Remove']) : '<span></span>') + '</div>';
      }).join('') + '</div>';
    if (ed) wireRows(box, function (id, act, btn) {
      var a = st.platforms.filter(function (x) { return x.id === id; })[0];
      if (act === 'Edit') accountSheet(a, btn);
      if (act === 'Remove') removeAccount(a, box);
    });
  }

  function rowMenu(items) {
    return '<span class="team-act kmenu-wrap"><button class="kmenu-btn" type="button" aria-label="More" aria-haspopup="true" aria-expanded="false">' + ICON.more + '</button>' +
      '<div class="kmenu" hidden>' + items.map(function (x) {
        /* An item may name its menu group ([words, group]), else its group
           is the standard's word table's (js/menu.js), so the menu's order,
           separators and red follow the standard (tidy). */
        var w = Array.isArray(x) ? x[0] : x, g = (Array.isArray(x) ? x[1] : 0) || window.ADspaceMenu.groupOf(w) || 2;
        return '<button class="kmenu-item" data-soft type="button" role="menuitem" data-act="' + esc(w) + '" data-g="' + g + '">' + esc(w) + '</button>';
      }).join('') + '</div></span>';
  }
  function wireRows(box, fn) {
    Array.prototype.forEach.call(box.querySelectorAll('.kmenu-btn'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var menu = b.parentNode.querySelector('.kmenu');
        var open = menu.hidden;
        shutMenus();
        menu.hidden = !open; b.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(b, menu);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('.kmenu-item[data-act]'), function (it) {
      it.addEventListener('click', function () {
        var row = it.closest('[data-id]');
        shutMenus();
        fn(row.getAttribute('data-id'), it.getAttribute('data-act'), row.querySelector('.kmenu-btn'));
      });
    });
  }
  function shutMenus() {
    if (!st.host) return;
    Array.prototype.forEach.call(st.host.querySelectorAll('.kmenu'), function (m) {
      m.hidden = true;
      var b = m.parentNode.querySelector('.kmenu-btn'); if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  document.addEventListener('click', function (e) {
    if (st.host && !e.target.closest('.kmenu-wrap')) shutMenus();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutMenus(); });
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutMenus);

  function accountSheet(a, opener) {
    /* A platform's remarks are written on the Commentary step, on its lead
       account, where Draft with AI fills them. An account's own remarks
       show here only where it is not its group's lead and already holds
       some (older reports), so they can still be edited or cleared. */
    var leads = socialGroups().map(function (g) { return g.lead && g.lead.id; });
    var remarksHere = !!a && leads.indexOf(a.id) < 0 &&
      ['summary', 'worked', 'improve', 'actions'].some(function (k) { return String(a[k] || '').trim(); });
    var box = sheetShell('rpAccSheet', 'Account',
      '<section class="fsec"><h4 class="fsec-h">Account</h4>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpAccPlatform">Platform</label><select class="select" id="rpAccPlatform">' +
          PLATFORMS.map(function (p) { return '<option value="' + p[0] + '">' + esc(p[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="field-label" for="rpAccName">Handle</label><input class="input" id="rpAccName" type="text" autocapitalize="off" spellcheck="false" placeholder="@adspace.advertising"></div></div>' +
        '<div class="row" id="rpAccPlatNameRow" hidden><div><label class="field-label" for="rpAccPlatName">Platform name</label>' +
          '<input class="input" id="rpAccPlatName" type="text" maxlength="40" aria-required="true" autocomplete="off"></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAccGroup">Group</label><input class="input" id="rpAccGroup" type="text" placeholder="Facebook and Instagram"></div></div></section>' +
      '<section class="fsec"><h4 class="fsec-h">Followers</h4>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpAccStart">At start of period</label><input class="input" id="rpAccStart" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpAccEnd">At end of period</label><input class="input" id="rpAccEnd" data-num="int" type="text" inputmode="numeric"></div></div>' +
        '<details class="fmore" data-none="Worked out from start and end"><summary>Recorded growth</summary>' +
          '<div class="row fgrid"><div><label class="field-label" for="rpAccGrowth">Growth as reported</label><input class="input" id="rpAccGrowth" data-num="int" type="text" inputmode="numeric"></div>' +
          '<div><label class="field-label" for="rpAccWhy">Reason</label><textarea class="input" id="rpAccWhy" rows="1" data-oneline placeholder="Optional"></textarea></div></div></details></section>' +
      '<section class="fsec"><h4 class="fsec-h">Choose the figures to report</h4>' +
        '<div class="rp-ticks">' + METRICS.map(function (mm) {
          return '<label class="tickline"><input type="checkbox" data-metric="' + mm[0] + '"> <span>' + esc(mm[1]) + '</span></label>';
        }).join('') + '</div>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpAccBasis">Engagement rate based on</label><select class="select" id="rpAccBasis">' +
          BASIS.map(function (x) { return '<option value="' + x[0] + '">' + esc(x[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="field-label" for="rpAccNote">Metric note</label><textarea class="input" id="rpAccNote" rows="1" data-oneline placeholder="Optional"></textarea></div></div></section>' +
      (remarksHere ? '<details class="fmore" data-none="Optional"><summary>Remarks for this account</summary>' +
        '<div class="row"><div><label class="field-label" for="rpAccSummary">Summary line</label><textarea class="input" id="rpAccSummary" rows="1" data-oneline></textarea></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAccWorked">What worked</label><textarea class="input" id="rpAccWorked" rows="3" placeholder="One point per line"></textarea></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAccImprove">Areas to improve</label><textarea class="input" id="rpAccImprove" rows="3" placeholder="One point per line"></textarea></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAccActions">Focus for next month</label><textarea class="input" id="rpAccActions" rows="3" placeholder="One point per line"></textarea></div></div></details>' : ''),
      FOOT('Save'));
    box.querySelector('h3').textContent = a ? 'Edit account' : 'Add account';
    var v = function (id, x) { $(id).value = x == null ? '' : x; };
    /* The handle is the account's own name on the platform, so two accounts
       on one platform read apart (the user, 2026-10-01); a new account
       takes the client's handle for the platform from Brand, and follows
       the platform picked while it still holds that. */
    var HANDLE_COL = { instagram: 'handle_ig', facebook: 'handle_fb', tiktok: 'handle_tiktok', rednote: 'handle_xhs' };
    var handleFor = function (pl) {
      var h = String((st.client || {})[HANDLE_COL[pl]] || '').trim();
      return h && pl !== 'facebook' && h.charAt(0) !== '@' ? '@' + h : h;
    };
    /* A named platform kept as `other` shows as itself in the list; any
       other name shows Other with the name under it. */
    var named = '';
    if (a && a.platform === 'other' && a.platform_name) {
      Object.keys(NAMED).forEach(function (k) { if (NAMED[k] === platName(a)) named = k; });
    }
    v('rpAccPlatform', a ? (named || a.platform) : 'instagram'); v('rpAccName', a ? a.account_name : handleFor('instagram'));
    v('rpAccPlatName', a && a.platform === 'other' && !named ? a.platform_name : '');
    var nameRow = function () { $('rpAccPlatNameRow').hidden = $('rpAccPlatform').value !== 'other'; };
    nameRow();
    var lastHandle = $('rpAccName').value;
    $('rpAccPlatform').onchange = function () {
      nameRow();
      if (!a && $('rpAccName').value.trim() === lastHandle.trim()) { lastHandle = handleFor($('rpAccPlatform').value); $('rpAccName').value = lastHandle; }
    };
    v('rpAccGroup', a ? a.group_label : ''); v('rpAccStart', a && a.followers_start); v('rpAccEnd', a && a.followers_end);
    v('rpAccGrowth', a && a.growth_override); v('rpAccWhy', a && a.growth_reason);
    numFields(box);
    v('rpAccBasis', a ? a.er_basis : 'views'); v('rpAccNote', a && a.metric_notes);
    if (remarksHere) { v('rpAccSummary', a.summary); v('rpAccWorked', a.worked); v('rpAccImprove', a.improve); v('rpAccActions', a.actions); }
    var mets = a ? (a.metrics || []) : ['views', 'engagements'];
    Array.prototype.forEach.call(box.querySelectorAll('[data-metric]'), function (c) { c.checked = mets.indexOf(c.getAttribute('data-metric')) > -1; });
    var folds = box.querySelectorAll('details.fmore');
    if (folds[0]) folds[0].open = Boolean(a && a.growth_override != null);
    if (folds[1]) folds[1].open = Boolean(a && (a.summary || a.worked || a.improve || a.actions));
    if (window.ADspaceForm) box.querySelectorAll('details.fmore').forEach(function (d) { window.ADspaceForm.refresh(d); });
    var sm = box.querySelector('[data-m="sheet"]'); say(sm, '');
    var go = box.querySelector('[data-a="go"]');
    go.onclick = function () {
      var numOf = function (id) { var x = $(id).value.replace(/[, ]/g, ''); return x === '' ? null : Math.round(Number(x)); };
      var metrics = Array.prototype.filter.call(box.querySelectorAll('[data-metric]'), function (c) { return c.checked; })
        .map(function (c) { return c.getAttribute('data-metric'); });
      if (!metrics.length) { say(sm, 'Tick at least one figure.', 'err'); return; }
      var label = $('rpAccGroup').value.trim();
      var pick = $('rpAccPlatform').value, pName = NAMED[pick] || (pick === 'other' ? $('rpAccPlatName').value.trim() : '');
      if (pick === 'other' && !pName) { say(sm, 'Enter the platform name.', 'err'); $('rpAccPlatName').focus(); return; }
      var row = {
        platform: NAMED[pick] ? 'other' : pick, platform_name: pName || null, account_name: $('rpAccName').value.trim() || null,
        group_label: label || null, group_key: label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : null,
        followers_start: numOf('rpAccStart'), followers_end: numOf('rpAccEnd'),
        growth_override: numOf('rpAccGrowth'), growth_reason: $('rpAccWhy').value.trim() || null,
        metrics: metrics, er_basis: $('rpAccBasis').value || null, metric_notes: $('rpAccNote').value.trim() || null
      };
      if (remarksHere) {
        row.summary = $('rpAccSummary').value.trim() || null; row.worked = $('rpAccWorked').value.trim() || null;
        row.improve = $('rpAccImprove').value.trim() || null; row.actions = $('rpAccActions').value.trim() || null;
      }
      go.disabled = true;
      var q = a ? db.from('sm_report_platforms').update(row).eq('id', a.id).select('*')
                : db.from('sm_report_platforms').insert(Object.assign({ report_id: st.open.id, position: st.platforms.length + 1 }, row)).select('*');
      q.then(function (res) {
        go.disabled = false;
        if (res.error || !(res.data || []).length) { say(sm, said(res.error || 'The database refused the change.'), 'err'); return; }
        var saved = res.data[0];
        if (a) st.platforms = st.platforms.map(function (x) { return x.id === a.id ? saved : x; });
        else st.platforms.push(saved);
        fileReport('report.saved', (a ? 'Account edited: ' : 'Account added: ') + (saved.account_name || saved.platform || ''));
        window.ADspaceSheet.clean(); window.ADspaceSheet.close();
        paintEditor();
      });
    };
    window.ADspaceSheet.show(box, { opener: opener });
  }

  function removeAccount(a, box) {
    var n = st.posts.filter(function (p) { return p.platform_id === a.id; }).length;
    var go = function () {
      var posts = st.posts.filter(function (p) { return p.platform_id === a.id; });
      db.from('sm_report_platforms').delete().eq('id', a.id).select('id').then(function (res) {
        if (res.error || !(res.data || []).length) { say(st.host.querySelector('[data-m="head"]'), said(res.error || 'Not removed. The database refused the request.'), 'err'); return; }
        st.platforms = st.platforms.filter(function (x) { return x.id !== a.id; });
        st.posts = st.posts.filter(function (p) { return p.platform_id !== a.id; });
        paintEditor();
        undoBar((a.account_name || platWord(a)) + ' removed.', st.host.querySelector('.rp-accs'), function () {
          db.from('sm_report_platforms').insert(a).select('*').then(function (x) {
            if (x.error) return;
            st.platforms.push(x.data[0]);
            st.platforms.sort(function (p, q) { return p.position - q.position; });
            if (!posts.length) { paintEditor(); return; }
            db.from('sm_report_posts').insert(posts).select('*').then(function (y) {
              if (!y.error) st.posts = st.posts.concat(y.data || []);
              paintEditor();
            });
          });
        });
      });
    };
    if (!n) { go(); return; }
    window.ADspaceConfirm.ask({ title: 'Remove this account?', body: 'Its ' + n + ' post' + (n === 1 ? '' : 's') + ' will be removed with it.', go: 'Remove', tone: 'danger' }, go);
  }

  function undoBar(text, host, undo) { window.ADspaceAdmin.undoHere(text, undo, host); }

  // ---- Posts ------------------------------------------------------------------------------
  function postName(p) {
    if (p.title && String(p.title).trim()) return String(p.title).trim();
    var d = p.posted_on ? ADspaceClock.date(p.posted_on, { year: false }) : '';
    return (FORMAT_WORD[p.content_type] || 'Post') + (d ? ', ' + d : '');
  }
  /* Select (the user, 2026-10-02, as on the Ads step): a tick on every row
     and a bar over the list, which moves the ticked posts to another account
     or removes them, each with its Undo. */
  /* REPORT POSTS LINKED TO THEIR TASKS (2026-11-06; the user: "link it
     with 2610W4_ABContent … close the loop"): a post of a monthly Accounts
     Report takes its My Work task, whose name it then reads; the task takes
     the post's day as its live date and moves to Performance review, then
     Completed once the report is published. A Business setting turns it off;
     white label is left out. */
  function loadPostLinks(r) {
    st.postLinks = null;
    if (!r || (r.kind || 'social') !== 'social') return Promise.resolve();
    return db.rpc('sm_report_post_tasks', { p_report: r.id }).then(function (res) {
      var d = res && res.data;
      st.postLinks = d && !res.error && !d.error ? d : null;
    }).catch(function () { st.postLinks = null; });
  }
  function linkOf(postId) { return st.postLinks && (st.postLinks.links || []).filter(function (l) { return l.post_id === postId; })[0] || null; }
  function linkable() { return !!(st.postLinks && st.postLinks.on && st.postLinks.applies && editable() && may('work')); }
  function taskCode(t) { return t.code || ('#WT' + String(t.task_no).padStart(5, '0')); }
  var LINK_SAID = {
    'not-draft': 'This report is no longer a draft. Refresh the page.',
    'links-off': 'Posts linked to tasks is off in Settings. Please ask an admin to turn it on.',
    'not-linkable': 'Only a monthly Accounts Report links its posts to tasks. Ad hoc and white-label reports do not.',
    'no-date': 'Set the post\'s date first.',
    'not-in-month': 'This task is not in the report\'s month. Refresh the page.',
    denied: 'You do not have permission to link a post. Please ask an admin.'
  };
  function linkSaid(d, e) {
    if (d && d.error === 'linked') return 'This task is already linked to a post in the report for ' + (d.period || 'another period') + '. Unlink it there first.';
    if (d && d.error === 'same-account') return 'This task is already linked to another post on ' + (d.account || 'this account') + '. Unlink that post first.';
    return LINK_SAID[(d && d.error) || ''] || said(e || (d && d.error));
  }
  function sendLink(p, taskId) {
    return db.rpc('sm_report_post_link', { p_post: p.id, p_task: taskId || null }).then(function (res) {
      var d = res.data || {};
      if (res.error || d.error) throw { said: linkSaid(d, res.error) };
      return Promise.all([
        db.from('sm_report_posts').select('*').eq('id', p.id).maybeSingle(),
        loadPostLinks(st.open)
      ]).then(function (x) {
        var row = x[0] && x[0].data;
        if (row) st.posts = st.posts.map(function (q) { return q.id === row.id ? row : q; });
        if (st.gate && st.open && st.gate.id === st.open.id) st.gate = null;
        paintPosts();
        return d;
      });
    });
  }
  /* A task is linked once an account (2026-11-06): one piece of content
     posted on Instagram and Facebook is linked to each post. */
  function accOf(id) { return st.platforms.filter(function (a) { return a.id === id; })[0] || null; }
  function onWord(t) {
    return (t.on || []).map(function (id) { var a = accOf(id); return a ? accLabel(a) : ''; }).filter(Boolean).join(', ');
  }
  /* The other accounts' posts of the same day no task holds, for the task
     just linked: offered to link in one step, never linked by themselves. */
  function sameDayPosts(p, taskId) {
    var t = ((st.postLinks && st.postLinks.tasks) || []).filter(function (x) { return x.id === taskId; })[0];
    var on = (t && t.on) || [p.platform_id];
    return st.posts.filter(function (q) {
      return q.id !== p.id && q.posted_on && q.posted_on === p.posted_on && on.indexOf(q.platform_id) < 0 && !linkOf(q.id);
    });
  }
  function linkPost(p, taskId, btn, then) {
    var host = st.host.querySelector('.rp-posts') || st.host;
    var go = function (id, quiet) {
      return sendLink(p, id).then(function (d) {
        undoBar(d.moved ? 'Linked. The task moved to Performance review.' : 'Linked.', host, function () { unlinkPost(p, true); });
        if (then) then();
        if (!quiet) offerOthers(p, id, host);
      }).catch(function (e) { alertLine(host, e.said || said(e)); });
    };
    if (taskId) return go(taskId, true);
    var free = ((st.postLinks && st.postLinks.tasks) || []).filter(function (t) {
      return !t.linked && (t.on || []).indexOf(p.platform_id) < 0;
    });
    if (!free.length) { alertLine(host, 'No task of this month is left to link. Add the task in My Work.'); return; }
    window.ADspaceConfirm.ask({ title: 'Link task', go: 'Link',
      body: postName(p) + ' · ' + dayWord(p.posted_on) + '. The task will take the earliest date of its linked posts as the date it went live, add up their views and engagements, and move to Performance review.',
      fields: [{ name: 'task', label: 'Task', required: true, choices: [['', 'Choose a task']].concat(free.map(function (t) {
        var on = onWord(t);
        return [t.id, [taskCode(t), t.title || '', on ? 'Linked: ' + on : '', t.delayed ? 'Delayed' : '', t.month ? '' : 'Earlier month'].filter(Boolean).join(' · ')];
      })) }] }, function (v) { go(v.task); });
  }
  function offerOthers(p, taskId, host) {
    var more = sameDayPosts(p, taskId);
    if (!more.length) return;
    var t = ((st.postLinks && st.postLinks.tasks) || []).filter(function (x) { return x.id === taskId; })[0] || {};
    window.ADspaceConfirm.ask({ title: 'Link on other accounts', go: 'Link', cancel: 'Not now',
      body: 'Choose the posts of ' + dayWord(p.posted_on) + ' on the report\'s other accounts to link to ' + (t.task_no ? taskCode(t) : 'this task') + '.',
      fields: more.map(function (q) {
        var a = accOf(q.platform_id);
        return { name: q.id, label: (a ? accLabel(a) + ' · ' : '') + postName(q), tick: true, value: 'on' };
      }) }, function (v) {
      var picked = more.filter(function (q) { return v[q.id]; });
      var step = function (i) {
        if (i >= picked.length) return Promise.resolve();
        return sendLink(picked[i], taskId).then(function () { return step(i + 1); });
      };
      step(0).then(function () {
        if (picked.length) undoBar('Linked on ' + picked.length + (picked.length === 1 ? ' more account.' : ' more accounts.'), host, function () {
          picked.reduce(function (pr, q) { return pr.then(function () { return sendLink(q, null); }); }, Promise.resolve()).catch(function (e) { alertLine(host, e.said || said(e)); });
        });
      }).catch(function (e) { alertLine(host, e.said || said(e)); });
    });
  }
  function unlinkPost(p, quiet) {
    var host = st.host.querySelector('.rp-posts') || st.host;
    var was = linkOf(p.id);
    sendLink(p, null).then(function () {
      if (!quiet && was) undoBar('Unlinked.', host, function () { linkPost(p, was.task_id); });
    }).catch(function (e) { alertLine(host, e.said || said(e)); });
  }
  function alertLine(host, text) {
    var m = host.querySelector('.msg[data-m="link"]');
    if (!m) { m = document.createElement('div'); m.className = 'msg'; m.setAttribute('data-m', 'link'); host.insertBefore(m, host.firstChild); }
    say(m, text, 'err');
  }
  function paintPosts() {
    paintSteps();
    var box = st.host.querySelector('.rp-posts');
    if (!box) return;
    var ed = editable();
    if (!ed || st.posts.length < 2) st.postPick = null;
    var pick = st.postPick;
    var pickBtn = st.host.querySelector('[data-a="pickposts"]');
    if (pickBtn) pickBtn.hidden = !ed || st.posts.length < 2 || !!pick;
    moreLeaves(pickBtn);
    if (!st.platforms.length) { UI.emptyLine(box, 'Add an account first.'); return; }
    if (!st.posts.length) {
      UI.emptyLine(box, 'No posts.');
      return;
    }
    if (pick) Object.keys(pick).forEach(function (id) { if (!st.posts.some(function (p) { return p.id === id; })) delete pick[id]; });
    var tick = function (id, label, on) {
      return '<span class="rp-pick"><input class="trow-pick" type="checkbox"' + (id ? ' data-pick="' + esc(id) + '"' : ' data-pickall') +
        (on ? ' checked' : '') + ' aria-label="' + esc(label) + '"></span>';
    };
    var accWord = accLabel;
    var bar = pick ? '<div class="bulkbar rp-adbar">' +
      '<label class="tickline bulkbar-all"><input type="checkbox" id="rpPostAll"> <span id="rpPostCount"></span></label>' +
      '<span class="bulkbar-acts">' + (st.platforms.length > 1 ? '<select class="select select-sm" id="rpPostMove" aria-label="Move to account"><option value="">Move to account</option>' +
        st.platforms.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(accWord(a)) + '</option>'; }).join('') + '</select>' : '') +
      '<button class="btn btn-sm btn-danger" id="rpPostRemove" type="button">Remove</button></span>' +
      '<button class="btn btn-sm btn-quiet bulkbar-done" id="rpPostDone" type="button">Done</button></div>' : '';
    box.innerHTML = bar + st.platforms.map(function (a) {
      var posts = st.posts.filter(function (p) { return p.platform_id === a.id; });
      if (!posts.length) return '';
      var m = (a.metrics || []).slice(0, 2);
      while (m.length < 2) m.push(null);
      return '<div class="rp-postgroup"><p class="rp-group">' + esc(accWord(a)) +
        ' <span class="mute">' + posts.length + ' post' + (posts.length === 1 ? '' : 's') + '</span></p>' +
        '<div class="crm-table softpanel rp-post-table' + (pick ? ' is-picking' : '') + '" data-acc="' + esc(a.id) + '">' +
        '<div class="crm-head rp-post-row">' + (pick ? tick(null, 'Select every ' + accWord(a) + ' post', posts.every(function (p) { return pick[p.id]; })) : '') +
          '<span></span><span>Post</span><span>Date</span><span class="rp-n1">' + esc(m[0] ? METRIC_WORD[m[0]] : '') + '</span><span class="rp-n2">' + esc(m[1] ? METRIC_WORD[m[1]] : '') + '</span><span></span></div>' +
        posts.map(function (p) {
          /* A post with no title of its own (an export's rows carry the
             caption alone) reads its caption's first line under the name. */
          var titled = p.title && String(p.title).trim();
          var line = titled ? (FORMAT_WORD[p.content_type] && p.content_type ? FORMAT_WORD[p.content_type] : '') : firstLine(p.caption);
          return '<div class="crm-row rp-post-row' + (pick && pick[p.id] ? ' is-picked' : '') + '" data-id="' + esc(p.id) + '">' +
            (pick ? tick(p.id, 'Select ' + postName(p), !!pick[p.id]) : '') +
            '<span class="rp-thumb' + (p.thumb_data ? '' : ' is-empty') + '">' + thumbImg(p.thumb_data) + '</span>' +
            '<span class="rp-name"><b>' + esc(postName(p)) + '</b><small>' + esc([linkOf(p.id) ? taskCode(linkOf(p.id)) : '', line, p.notable ? 'Remarked' : ''].filter(Boolean).join(' · ')) + '</small></span>' +
            '<span class="rp-date">' + esc(dayWord(p.posted_on)) + '</span>' +
            '<span class="rp-num rp-n1">' + (m[0] ? fmt(p[m[0]]) + unit(String(METRIC_WORD[m[0]] || '').toLowerCase()) : '') + '</span>' +
            '<span class="rp-num rp-n2">' + (m[1] ? fmt(p[m[1]]) + unit(String(METRIC_WORD[m[1]] || '').toLowerCase()) : '') + '</span>' +
            (ed && !pick ? rowMenu(['Edit', linkable() ? (linkOf(p.id) ? 'Unlink task' : 'Link task') : null, 'Remove'].filter(Boolean)) : '<span></span>') + '</div>';
        }).join('') + '</div></div>';
    }).join('');
    if (pick) { wirePostPick(box); return; }
    if (ed) wireRows(box, function (id, act, btn) {
      var p = st.posts.filter(function (x) { return x.id === id; })[0];
      if (act === 'Edit') postSheet(p, btn);
      if (act === 'Link task') linkPost(p, null, btn);
      if (act === 'Unlink task') unlinkPost(p);
      if (act === 'Remove') removePost(p);
    });
  }
  function firstLine(t) {
    return String(t || '').split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean)[0] || '';
  }
  function wirePostPick(box) {
    var pick = st.postPick, head = function () { return st.host.querySelector('[data-m="head"]'); };
    var ids = function () { return Object.keys(pick).filter(function (k) { return pick[k]; }); };
    var count = function () {
      var n = ids().length, all = $('rpPostAll');
      $('rpPostCount').textContent = n + ' selected';
      all.checked = n === st.posts.length; all.indeterminate = n > 0 && n < st.posts.length;
      if ($('rpPostMove')) $('rpPostMove').disabled = !n;
      $('rpPostRemove').disabled = !n;
      Array.prototype.forEach.call(box.querySelectorAll('.rp-post-table'), function (t) {
        var rows = t.querySelectorAll('[data-pick]'), on = t.querySelectorAll('[data-pick]:checked').length, g = t.querySelector('[data-pickall]');
        if (g) { g.checked = on === rows.length; g.indeterminate = on > 0 && on < rows.length; }
      });
    };
    Array.prototype.forEach.call(box.querySelectorAll('[data-pick]'), function (i) {
      i.addEventListener('change', function () {
        var id = i.getAttribute('data-pick');
        if (i.checked) pick[id] = true; else delete pick[id];
        i.closest('.rp-post-row').classList.toggle('is-picked', i.checked);
        count();
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-pickall]'), function (g) {
      g.addEventListener('change', function () {
        /* Read once: each row's change repaints this tick as it goes. */
        var on = g.checked;
        Array.prototype.forEach.call(g.closest('.rp-post-table').querySelectorAll('[data-pick]'), function (i) {
          if (i.checked !== on) { i.checked = on; i.dispatchEvent(new Event('change')); }
        });
      });
    });
    $('rpPostAll').addEventListener('change', function () {
      var on = $('rpPostAll').checked;
      st.posts.forEach(function (p) { if (on) pick[p.id] = true; else delete pick[p.id]; });
      paintPosts();
    });
    $('rpPostDone').addEventListener('click', function () { st.postPick = null; paintPosts(); });
    var setAccount = function (list, to) {
      return db.from('sm_report_posts').update({ platform_id: to }).in('id', list).select('id, platform_id').then(function (res) {
        if (res.error) throw res.error;
        var done = (res.data || []).map(function (x) { return x.id; });
        if (!done.length) throw new Error('Not moved. The database refused the request.');
        st.posts.forEach(function (p) { if (done.indexOf(p.id) > -1) p.platform_id = to; });
        return done;
      });
    };
    if ($('rpPostMove')) $('rpPostMove').addEventListener('change', function () {
      var to = $('rpPostMove').value;
      if (!to) return;
      var was = {};
      st.posts.forEach(function (p) { if (pick[p.id] && p.platform_id !== to) (was[p.platform_id] = was[p.platform_id] || []).push(p.id); });
      var moving = [].concat.apply([], Object.keys(was).map(function (k) { return was[k]; }));
      if (!moving.length) { $('rpPostMove').value = ''; return; }
      $('rpPostMove').disabled = true;
      var acc = st.platforms.filter(function (a) { return a.id === to; })[0];
      setAccount(moving, to).then(function () {
        st.postPick = {};
        sortPosts(); paintPosts();
        var word = moving.length + ' post' + (moving.length === 1 ? '' : 's') + ' moved to ' + (acc ? (acc.account_name || platWord(acc)) : 'another account');
        fileReport('report.saved', word);
        undoBar(word + '.', st.host.querySelector('.rp-posts'), function () {
          Object.keys(was).reduce(function (p0, k) { return p0.then(function () { return setAccount(was[k], k); }); }, Promise.resolve())
            .then(function () { sortPosts(); paintPosts(); }).catch(function (e) { say(head(), said(e), 'err'); });
        });
      }).catch(function (e) { $('rpPostMove').disabled = false; say(head(), said(e), 'err'); });
    });
    $('rpPostRemove').addEventListener('click', function () {
      var chosen = st.posts.filter(function (p) { return pick[p.id]; });
      if (!chosen.length) return;
      var n = chosen.length;
      window.ADspaceConfirm.ask({ title: 'Remove ' + n + ' post' + (n === 1 ? '' : 's') + '?', body: 'They will be removed from this report.', go: 'Remove', tone: 'danger' }, function () {
        db.from('sm_report_posts').delete().in('id', chosen.map(function (p) { return p.id; })).select('id').then(function (res) {
          var gone = (res.data || []).map(function (x) { return x.id; });
          if (res.error || !gone.length) { say(head(), said(res.error || 'Not removed. The database refused the request.'), 'err'); return; }
          var left = chosen.filter(function (p) { return gone.indexOf(p.id) > -1; });
          st.posts = st.posts.filter(function (p) { return gone.indexOf(p.id) < 0; });
          st.postPick = st.posts.length > 1 ? {} : null;
          paintPosts();
          var word = left.length + ' post' + (left.length === 1 ? '' : 's') + ' removed';
          fileReport('report.saved', word);
          undoBar(word + '.', st.host.querySelector('.rp-posts'), function () {
            db.from('sm_report_posts').insert(left).select('*').then(function (x) {
              if (x.error) { say(head(), said(x.error), 'err'); return; }
              st.posts = st.posts.concat(x.data || []); sortPosts(); paintPosts();
            });
          });
        });
      });
    });
    count();
  }

  function removePost(p) {
    db.from('sm_report_posts').delete().eq('id', p.id).select('id').then(function (res) {
      if (res.error || !(res.data || []).length) { say(st.host.querySelector('[data-m="head"]'), said(res.error || 'Not removed. The database refused the request.'), 'err'); return; }
      st.posts = st.posts.filter(function (x) { return x.id !== p.id; });
      paintPosts();
      undoBar(postName(p) + ' removed.', st.host.querySelector('.rp-posts'), function () {
        db.from('sm_report_posts').insert(p).select('*').then(function (x) {
          if (!x.error && (x.data || []).length) { st.posts.push(x.data[0]); sortPosts(); paintPosts(); return; }
          /* A refused Undo is said, never silent (2026-10-22, RPT-6). */
          say(st.host.querySelector('[data-m="head"]'), 'Not restored. The database refused the request.', 'err');
        }).catch(function () {
          say(st.host.querySelector('[data-m="head"]'), 'Not restored. The connection was lost.', 'err');
        });
      });
    });
  }
  function sortPosts() {
    st.posts.sort(function (a, b) {
      return String(a.posted_on || '9999').localeCompare(String(b.posted_on || '9999')) || (a.position - b.position);
    });
  }

  /* A thumbnail is a small JPEG, 320px on its longer side, kept on S3
     under the report's client's `private/…/thumbs/` (2026-11-20; a data URL
     in the row before) and read back through an hour's signed S3 link, which
     the PDF drawn in the browser can fetch across origins. */
  function shrink(file) {
    return new Promise(function (ok, bad) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s));
        c.height = Math.max(1, Math.round(img.naturalHeight * s));
        var x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad(new Error('That file is not an image this browser can read.')); };
      img.src = url;
    });
  }

  /* A picture shrunk to its data URL goes to S3 before the row is written,
     and the row keeps its key; the picture is held here so it draws at once.
     A key, or nothing, passes as it is. A refused upload writes nothing. */
  function keepThumb(data) {
    if (!data || !/^data:image\//.test(data)) return Promise.resolve(data || null);
    var r = st.open, s3 = (window.ADSPACE_CONFIG || {}).s3;
    if (!r || !bridge.putToS3) return Promise.reject(new Error(THUMB_NOT_SAVED));
    var bin = atob(data.split(',')[1] || ''), buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    var blob = new Blob([buf], { type: 'image/jpeg' });
    return db.functions.invoke((s3 && s3.functionName) || 'sign-upload', {
      body: { ext: 'jpg', clientId: r.client_id, size: blob.size, private: true, purpose: 'thumb', reportId: r.id }
    }).then(function (res) {
      var d = res.data || {};
      if (res.error || !d.uploadUrl || !d.key) throw new Error(THUMB_NOT_SAVED);
      return bridge.putToS3(d.uploadUrl, blob, d.contentType || 'image/jpeg').then(function () {
        if (SM() && SM().thumbSeed) SM().thumbSeed(d.key, data);
        return d.key;
      });
    }).catch(function () { throw new Error(THUMB_NOT_SAVED); });
  }
  var THUMB_NOT_SAVED = 'The picture could not be saved. Try again.';
  /* A picture drawn: a data URL as it is; a key from its signed link, the
     links of every key drawn in one paint asked in one call. */
  var thumbWait = null;
  function thumbImg(v) {
    var M = SM();
    if (!v) return '';
    if (!(M && M.isThumbKey && M.isThumbKey(v))) return '<img src="' + esc(v) + '" alt="">';
    if (!thumbWait) thumbWait = setTimeout(fillThumbs, 0);
    return '<img data-thumb-key="' + esc(v) + '" alt="">';
  }
  function fillThumbs() {
    thumbWait = null;
    var imgs = Array.prototype.slice.call(document.querySelectorAll('img[data-thumb-key]:not([src])'));
    var r = st.open, M = SM();
    if (!imgs.length || !r || !M || !M.thumbsFor) return;
    M.thumbsFor(r.id, imgs.map(function (i) { return i.getAttribute('data-thumb-key'); })).then(function (m) {
      imgs.forEach(function (i) { var u = m[i.getAttribute('data-thumb-key')]; if (u) i.src = u; });
    });
  }

  function postSheet(p, opener) {
    var box = sheetShell('rpPostSheet', 'Post',
      '<section class="fsec"><h4 class="fsec-h">Post</h4>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpPostAcc">Account</label><select class="select" id="rpPostAcc"></select></div>' +
        '<div><label class="field-label" for="rpPostDate">Date</label><input class="input" id="rpPostDate" aria-required="true" type="date"></div></div>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpPostTitle">Title</label><textarea class="input" id="rpPostTitle" rows="1" data-oneline placeholder="Optional"></textarea></div>' +
        '<div><label class="field-label" for="rpPostFormat">Format</label><select class="select" id="rpPostFormat">' +
          FORMATS.map(function (f) { return '<option value="' + f[0] + '">' + esc(f[1]) + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpPostThumb">Thumbnail</label>' +
          '<div class="rp-thumbfield"><span class="rp-thumb rp-thumb-lg" id="rpPostThumbShow"></span>' +
          '<input class="input" id="rpPostThumb" type="file" accept="image/*"><button class="btn btn-sm btn-quiet" type="button" id="rpPostThumbX">Remove</button></div></div></div></section>' +
      '<section class="fsec"><h4 class="fsec-h">Figures</h4><div class="row fgrid-3 fgrid" id="rpPostFigs"></div></section>' +
      '<section class="fsec"><h4 class="fsec-h">Remarks</h4>' +
        '<div class="row"><div><label class="field-label" for="rpPostNotable">Why it stood out</label><textarea class="input" id="rpPostNotable" rows="2"></textarea></div></div>' +
        '<details class="fmore" data-none="Caption, link, remarks"><summary>More details</summary>' +
          '<div class="row"><div><label class="field-label" for="rpPostCaption">Caption</label><textarea class="input" id="rpPostCaption" rows="3"></textarea></div></div>' +
          '<div class="row"><div><label class="field-label" for="rpPostUrl">Link</label><textarea class="input" id="rpPostUrl" rows="1" data-oneline inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://"></textarea></div></div>' +
          '<div class="row"><div><label class="field-label" for="rpPostObs">Remarks in the appendix</label><textarea class="input" id="rpPostObs" rows="2"></textarea></div></div>' +
        '</details></section>',
      FOOT('Save'));
    box.querySelector('h3').textContent = p ? 'Edit post' : 'Add post';
    var acc = $('rpPostAcc');
    acc.innerHTML = st.platforms.map(function (a) {
      return '<option value="' + esc(a.id) + '">' + esc(accLabel(a)) + '</option>';
    }).join('');
    acc.value = p ? p.platform_id : (st.lastAcc && st.platforms.some(function (a) { return a.id === st.lastAcc; }) ? st.lastAcc : st.platforms[0].id);
    var thumb = p ? p.thumb_data : null;
    var showThumb = function () {
      $('rpPostThumbShow').innerHTML = thumbImg(thumb);
      $('rpPostThumbX').hidden = !thumb;
    };
    var figs = function () {
      var a = st.platforms.filter(function (x) { return x.id === acc.value; })[0] || {};
      var keep = {};
      Array.prototype.forEach.call(box.querySelectorAll('[data-fig]'), function (i) { keep[i.getAttribute('data-fig')] = i.value; });
      $('rpPostFigs').innerHTML = (a.metrics || []).map(function (k) {
        return '<div><label class="field-label" for="rpFig_' + k + '">' + esc(METRIC_WORD[k] || k) + '</label>' +
          '<input class="input" id="rpFig_' + k + '" data-fig="' + k + '" data-num="int" type="text" inputmode="numeric"></div>';
      }).join('');
      (a.metrics || []).forEach(function (k) {
        $('rpFig_' + k).value = keep[k] != null ? keep[k] : (p && p[k] != null ? p[k] : '');
      });
      numFields($('rpPostFigs'));
    };
    acc.onchange = figs;
    $('rpPostFigs').innerHTML = '';
    figs();
    var v = function (id, x) { $(id).value = x == null ? '' : x; };
    v('rpPostDate', p ? p.posted_on : (st.lastDate || st.open.period_start));
    v('rpPostTitle', p && p.title); v('rpPostFormat', p ? (p.content_type || '') : (st.lastFormat || ''));
    v('rpPostNotable', p && p.notable); v('rpPostCaption', p && p.caption); v('rpPostUrl', p && p.url); v('rpPostObs', p && p.observation);
    $('rpPostThumb').value = '';
    showThumb();
    var sm = box.querySelector('[data-m="sheet"]'); say(sm, '');
    $('rpPostThumb').onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      shrink(f).then(function (d) { thumb = d; showThumb(); say(sm, ''); }, function (e) { say(sm, e.message, 'err'); });
    };
    $('rpPostThumbX').onclick = function () { thumb = null; $('rpPostThumb').value = ''; showThumb(); };
    var go = box.querySelector('[data-a="go"]');
    go.onclick = function () {
      var row = {
        platform_id: acc.value, posted_on: $('rpPostDate').value || null,
        title: $('rpPostTitle').value.trim() || null, content_type: $('rpPostFormat').value || null,
        thumb_data: thumb || null, notable: $('rpPostNotable').value.trim() || null,
        caption: $('rpPostCaption').value.trim() || null, url: $('rpPostUrl').value.trim() || null,
        observation: $('rpPostObs').value.trim() || null
      };
      var badFig = null;
      Array.prototype.forEach.call(box.querySelectorAll('[data-fig]'), function (i) {
        var raw = i.value.replace(/[, ]/g, '');
        if (raw !== '' && !/^\d+$/.test(raw)) badFig = badFig || i;
        row[i.getAttribute('data-fig')] = raw === '' ? null : Number(raw);
      });
      if (badFig) { say(sm, 'Enter whole numbers for the figures.', 'err'); badFig.focus(); return; }
      if (!row.posted_on) { say(sm, 'Enter a date.', 'err'); $('rpPostDate').focus(); return; }
      go.disabled = true;
      keepThumb(row.thumb_data).then(function (key) {
        row.thumb_data = key;
        return p ? db.from('sm_report_posts').update(row).eq('id', p.id).select('*')
                 : db.from('sm_report_posts').insert(Object.assign({ report_id: st.open.id, position: st.posts.length + 1 }, row)).select('*');
      }).catch(function (e) { go.disabled = false; say(sm, e.message, 'err'); return null; }).then(function (res) {
        if (!res) return;
        go.disabled = false;
        if (res.error || !(res.data || []).length) { say(sm, said(res.error || 'The database refused the change.'), 'err'); return; }
        var saved = res.data[0];
        if (p) st.posts = st.posts.map(function (x) { return x.id === p.id ? saved : x; });
        else st.posts.push(saved);
        fileReport('report.saved', (p ? 'Post edited: ' : 'Post added: ') + (saved.title || saved.posted_on || ''));
        st.lastAcc = row.platform_id; st.lastDate = row.posted_on; st.lastFormat = row.content_type || '';
        sortPosts();
        window.ADspaceSheet.clean(); window.ADspaceSheet.close();
        paintPosts();
      });
    };
    window.ADspaceSheet.show(box, { opener: opener });
  }

  /* Rows pasted from a spreadsheet: a header row naming the columns, then a
     post a row. The platforms' own export names are read as they come. */
  var HEAD = [
    [/^(date|posting date|posted|publish(ed)? (date|time)|date posted)$/, 'posted_on'],
    [/^(post|title|name|post title)$/, 'title'],
    [/^(format|type|content type|post type|media type|media product type)$/, 'content_type'],
    [/^(link|url|permalink|post link)$/, 'url'],
    [/^(caption|description|text)$/, 'caption'],
    [/^(views?|impressions ?\/ ?views|views ?\/ ?impressions|video views|plays)$/, 'views'],
    [/^reach$/, 'reach'], [/^impressions$/, 'impressions'],
    [/^(interactions|post interactions|reactions, comments and shares)$/, 'interactions'], [/^(engagements?|engagement)$/, 'engagements'],
    [/^(likes|reactions)$/, 'likes'], [/^comments$/, 'comments'], [/^shares$/, 'shares'], [/^(saves|saved|favourites|favorites)$/, 'saves'],
    [/^(post id|media id)$/, 'post_id']
  ];
  /* Figures a day adds to a day. Reach is people, counted once each: a
     day's reach cannot be added to the next day's. */
  var ADDS = ['views', 'impressions', 'interactions', 'engagements', 'likes', 'comments', 'shares', 'saves'];
  /* An export's own word for its kind of post (Meta: Videos, Photos, IG
     reel, IG carousel…) read as the report's format. */
  function formatOf(v, url) {
    var f = String(v || '').trim().toLowerCase();
    if (FORMAT_WORD[f] && f) return f;
    if (/\/reels?\//.test(String(url || ''))) return 'reel';
    if (/reel/.test(f)) return 'reel';
    if (/carousel|album/.test(f)) return 'carousel';
    if (/stor(y|ies)/.test(f)) return 'story';
    if (/live/.test(f)) return 'live';
    if (/short/.test(f)) return 'short';
    if (/video/.test(f)) return 'video';
    if (/photo|image/.test(f)) return 'photo';
    if (/article/.test(f)) return 'article';
    if (/status|text|link|post/.test(f)) return 'post';
    return null;
  }
  var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  /* A date written with slashes is read day first (12/09 is 12 Sept), as
     Malaysia writes it, unless the paste says otherwise: `mdy` reads it
     month first (Meta's exports: 09/01/2026 is 1 Sept). */
  function readDate(s, year, mdy) {
    s = String(s || '').trim();
    var m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return ymd(new Date(+m[1], +m[2] - 1, +m[3]));
    if ((m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/.exec(s))) {
      var y = +m[3]; if (y < 100) y += 2000;
      var d = mdy ? +m[2] : +m[1], mo = mdy ? +m[1] : +m[2];
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      return ymd(new Date(y, mo - 1, d));
    }
    if ((m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]*(\d{4})?/.exec(s)) && MONTHS[m[2].toLowerCase().slice(0, m[2].toLowerCase().indexOf('sept') === 0 ? 4 : 3)] != null) {
      return ymd(new Date(m[3] ? +m[3] : year, MONTHS[m[2].toLowerCase().slice(0, m[2].toLowerCase().indexOf('sept') === 0 ? 4 : 3)], +m[1]));
    }
    if ((m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s*(\d{4})?/.exec(s)) && MONTHS[m[1].toLowerCase().slice(0, 3)] != null) {
      return ymd(new Date(m[3] ? +m[3] : year, MONTHS[m[1].toLowerCase().slice(0, 3)], +m[2]));
    }
    return null;
  }
  /* Meta writes Publish time in US Pacific time, whatever the page's own
     (2026-10-06: a post at 12:03 pm on 15 Sept in Malaysia read 14 Sept
     21:03), so its date is the Malaysian day of that moment. */
  function metaDay(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(String(s || '').trim());
    if (!m || !window.Intl || !Intl.DateTimeFormat) return null;
    var wall = Date.UTC(+m[3], +m[1] - 1, +m[2], +m[4], +m[5]);
    var fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    var offOf = function (t) {
      var q = {};
      fmt.formatToParts(new Date(t)).forEach(function (x) { q[x.type] = x.value; });
      return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute) - t;
    };
    var utc = wall - offOf(wall);
    utc = wall - offOf(utc);
    var my = new Date(utc + 8 * 3600000);
    return my.getUTCFullYear() + '-' + String(my.getUTCMonth() + 1).padStart(2, '0') + '-' + String(my.getUTCDate()).padStart(2, '0');
  }
  /* Rows and cells as a spreadsheet copies them: a cell holding line
     breaks (a caption) arrives quoted, with "" for a quote inside it, and
     its breaks belong to the cell, not the table (the user, 2026-10-01). */
  function tableOf(text, sep) {
    var src = String(text || '').replace(/\r\n?/g, '\n'), rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < src.length; i++) {
      var ch = src[i];
      if (q) {
        if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    row.push(cell); rows.push(row);
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
  }
  /* Which way round the slashed dates in a paste run: a first part over
     12 can only be a day, a second part over 12 only a day too; a Meta
     export (Post ID and Publish time) is month first; else day first. */
  function dateOrder(dates, meta) {
    var dmy = false, mdy = false;
    dates.forEach(function (s) {
      var m = /^(\d{1,2})[\/.](\d{1,2})[\/.]\d{2,4}/.exec(String(s || '').trim());
      if (!m) return;
      if (+m[1] > 12) dmy = true;
      if (+m[2] > 12) mdy = true;
    });
    if (mdy && !dmy) return true;
    if (dmy) return false;
    return !!meta;
  }
  /* A paste, read into posts. A Meta Business Suite export is read as it
     comes (the user, 2026-10-02): its Title repeats the caption, so the
     caption is Description and the post is named by its format and date;
     the date is Publish time, month first; and each Post ID is one post.
     Its Date column says what a row holds: Lifetime (the post's figures to
     the day of the export, taken as they are) or one day (the days inside
     the report's period added up, reach left out). */
  function parseRows(text, year, period) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var first = String(text || '').split(/\r?\n/)[0] || '';
    var sep = first.indexOf('\t') > -1 ? '\t' : ',';
    var table = tableOf(text, sep);
    if (table.length < 2) return { error: 'Paste a header row and at least one post.' };
    var names = table[0].map(function (h) { return h.replace(/^﻿/, '').trim().toLowerCase().replace(/\s+/g, ' '); });
    var head = names.map(function (k) {
      var hit = HEAD.filter(function (x) { return x[0].test(k); })[0];
      return hit ? hit[1] : null;
    });
    var meta = head.indexOf('post_id') > -1 && names.indexOf('publish time') > -1;
    /* Where a sheet names both a publish date and a plain Date, the plain
       one is the day a row's figures are for. */
    if (names.some(function (k) { return /^publish(ed)? (date|time)$/.test(k); })) {
      names.forEach(function (k, i) { if (head[i] === 'posted_on' && !/^publish(ed)? (date|time)$/.test(k)) head[i] = 'day'; });
    }
    /* Meta's Title repeats the caption, or holds it where Description is
       empty (a Facebook photo, 2026-10-06): it is read as the caption's
       stand-in, never as a title. */
    if (meta) names.forEach(function (k, i) { if (k === 'title') head[i] = 'alt_caption'; });
    var seen = {};
    head = head.map(function (k) { if (!k || seen[k]) return null; seen[k] = true; return k; });
    if (head.indexOf('posted_on') < 0) return { error: 'The header row needs a Date column.' };
    var col = function (k) { return head.indexOf(k); };
    var body = table.slice(1);
    var mdy = dateOrder(body.map(function (c) { return c[col('posted_on')]; })
      .concat(col('day') > -1 ? body.map(function (c) { return c[col('day')]; }) : []), meta);
    var rows = [], skipped = 0;
    body.forEach(function (cells) {
      var row = {}, ok = true;
      head.forEach(function (k, i) {
        if (!k) return;
        var v = (cells[i] || '').trim();
        if (k === 'posted_on') { row.posted_on = (meta && mdy && metaDay(v)) || readDate(v, year, mdy); if (!row.posted_on) ok = false; return; }
        if (k === 'day') { row.day = /^lifetime$/i.test(v) ? 'lifetime' : (readDate(v, year, mdy) || (v ? 'other' : null)); return; }
        if (k === 'post_id') { row.post_id = v || null; return; }
        if (k === 'caption') { var cv = String(cells[i] || '').replace(/^\s+|\s+$/g, ''); row.caption = cv || null; return; }
        if (k === 'alt_caption') { var av = String(cells[i] || '').replace(/^\s+|\s+$/g, ''); row.alt_caption = av || null; return; }
        if (['title', 'url'].indexOf(k) > -1) { row[k] = v || null; return; }
        if (k === 'content_type') { row.content_type = v; return; }
        var n = v.replace(/[, ]/g, '');
        row[k] = n === '' || n === '-' ? null : (/^\d+$/.test(n) ? Number(n) : (/^\d+(\.\d+)?k$/i.test(n) ? Math.round(parseFloat(n) * 1000) : null));
      });
      if ('alt_caption' in row) { if (!row.caption && row.alt_caption) row.caption = row.alt_caption; delete row.alt_caption; }
      var fm = formatOf(row.content_type, row.url);
      if (col('content_type') > -1 || fm) row.content_type = fm;
      if (ok) rows.push(row); else skipped++;
    });
    /* One post a Post ID (else a link). Lifetime rows stand; day rows are
       added up within the period, and a post with both keeps its lifetime. */
    var mode = null, days = 0, outside = 0, byKey = {}, out = [];
    rows.forEach(function (r) {
      var key = r.post_id || (r.day && r.url) || null;
      var daily = r.day && r.day !== 'lifetime';
      if (r.day === 'lifetime') mode = mode === 'daily' ? 'mixed' : (mode || 'lifetime');
      if (daily) mode = mode === 'lifetime' ? 'mixed' : (mode || 'daily');
      if (!key) { out.push(r); return; }
      var g = byKey[key];
      if (!g) { g = byKey[key] = { first: r, life: null, sum: null, n: 0 }; out.push(g); }
      if (r.day === 'lifetime') { g.life = r; return; }
      if (!daily) { g.life = g.life || r; return; }
      days++;
      if (period && (r.day < period[0] || r.day > period[1])) { outside++; return; }
      if (!g.sum) g.sum = {};
      ADDS.forEach(function (k) { if (r[k] != null) g.sum[k] = (g.sum[k] || 0) + r[k]; });
      g.n++;
    });
    out = out.map(function (g) {
      if (!g.first) return g;
      var base = g.life || g.first, row = {};
      Object.keys(base).forEach(function (k) { row[k] = base[k]; });
      if (!g.life) {
        ADDS.forEach(function (k) { if (k in row) row[k] = g.sum && g.sum[k] != null ? g.sum[k] : (g.sum ? 0 : null); });
        if ('reach' in row) row.reach = null;
      }
      return row;
    });
    out.forEach(function (r) { delete r.day; delete r.post_id; });
    /* Meta names no interactions or engagements column for Instagram (Likes,
       Comments, Shares, Saves) and gives Facebook's as Reactions, comments
       and shares (the user, 2026-10-02: the report read them unavailable).
       Where the paste has no interactions, they are the sum of the parts it
       has; where it has no engagements, they are the interactions, Meta's
       own measure of a post's engagement. */
    var PARTS = ['likes', 'comments', 'shares', 'saves'];
    var hasParts = PARTS.some(function (k) { return head.indexOf(k) > -1; });
    var addInter = head.indexOf('interactions') < 0 && hasParts;
    var addEng = head.indexOf('engagements') < 0 && (addInter || head.indexOf('interactions') > -1);
    out.forEach(function (r) {
      if (addInter && PARTS.some(function (k) { return r[k] != null; })) {
        r.interactions = PARTS.reduce(function (t, k) { return t + (r[k] || 0); }, 0);
      }
      if (addEng && r.interactions != null) r.engagements = r.interactions;
    });
    var columns = head.filter(function (k) { return k && k !== 'day' && k !== 'post_id' && k !== 'alt_caption' && !(mode && mode !== 'lifetime' && k === 'reach'); });
    if (addInter) columns.push('interactions');
    if (addEng) columns.push('engagements');
    return { rows: out, skipped: skipped, columns: columns, mode: mode, days: days, outside: outside, mdy: mdy };
  }

  /* A post's link as one key (2026-10-09), so the same post is one post
     however its link was copied: Instagram by its shortcode (a reel and a
     post read alike), any other by its host and path, without the www., a
     trailing slash or a tracking query; Facebook's own ids in a query are
     kept. */
  function linkKey(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    var ig = /instagram\.com\/(?:[^\/?#]+\/)?(?:p|reels?|tv)\/([A-Za-z0-9_-]+)/i.exec(s);
    if (ig) return 'ig:' + ig[1];
    s = s.replace(/^[a-z]+:\/\//i, '').replace(/#.*$/, '');
    var q = s.indexOf('?'), path = q < 0 ? s : s.slice(0, q), query = q < 0 ? '' : s.slice(q + 1);
    var cut = path.indexOf('/');
    var host = (cut < 0 ? path : path.slice(0, cut)).toLowerCase().replace(/^(www|m|web|mbasic)\./, '');
    var keep = query.split('&').filter(function (kv) { return /^(fbid|story_fbid|id|v)=/i.test(kv); }).sort().join('&');
    return host + (cut < 0 ? '' : path.slice(cut).replace(/\/+$/, '')) + (keep ? '?' + keep : '');
  }
  function postByLink(account, url) {
    var k = linkKey(url);
    if (!k) return null;
    return st.posts.filter(function (p) { return p.platform_id === account && linkKey(p.url) === k; })[0] || null;
  }

  function pasteSheet(opener, pre) {
    var box = sheetShell('rpPasteSheet', 'Import from spreadsheet',
      '<section class="fsec"><div class="row"><div><label class="field-label" for="rpPasteAcc">Account</label><select class="select" id="rpPasteAcc"></select></div></div>' +
      '<div class="row"><div><label class="field-label" for="rpPasteText">Copy the rows from your spreadsheet, with the header row, and paste them here</label>' +
        '<textarea class="input rp-paste" id="rpPasteText" rows="8" placeholder="Date&#9;Title&#9;Views&#9;Interactions"></textarea></div></div>' +
      '<div class="row"><div><label class="field-label" for="rpPasteFile">CSV file</label>' +
        '<input class="input" type="file" id="rpPasteFile" accept=".csv,.tsv,.txt,text/csv,text/plain"></div></div>' +
      '<p class="rp-paste-sum" id="rpPasteSum"></p></section>', FOOT('Import'));
    var acc = $('rpPasteAcc');
    acc.innerHTML = st.platforms.map(function (a) {
      return '<option value="' + esc(a.id) + '">' + esc(accLabel(a)) + '</option>';
    }).join('');
    $('rpPasteSheetTitle').textContent = pre ? 'Import from Meta' : 'Import from spreadsheet';
    ['rpPasteText', 'rpPasteFile'].forEach(function (k) { $(k).closest('.row').hidden = !!pre; });
    box.classList.toggle('is-meta', !!pre);
    $('rpPasteText').value = pre ? pre.text : '';
    $('rpPasteFile').value = '';
    /* Meta's posts go to the report's account on their platform. */
    var accOf = pre && st.platforms.filter(function (a) { return a.platform === pre.platform; })[0];
    if (accOf) acc.value = accOf.id;
    var sum = $('rpPasteSum'), sm = box.querySelector('[data-m="sheet"]');
    sum.textContent = ''; say(sm, '');
    var r0 = st.open, year = Number(String(r0.period_start).slice(0, 4));
    var period = r0.period_start && r0.period_end ? [String(r0.period_start).slice(0, 10), String(r0.period_end).slice(0, 10)] : null;
    var go = box.querySelector('[data-a="go"]');
    var plural = function (n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); };
    /* A post already in this account is matched by its link and refreshed,
       never added twice. */
    var known = function (r) { return postByLink(acc.value, r.url); };
    var read = function () {
      var out = parseRows($('rpPasteText').value, year, period);
      if (out.error) { sum.textContent = $('rpPasteText').value.trim() ? out.error : ''; go.disabled = true; return out; }
      var upd = out.rows.filter(known).length, add = out.rows.length - upd;
      var bits = [(add ? plural(add, 'post') + ' to add' : '') + (add && upd ? ', ' : '') + (upd ? plural(upd, 'post') + ' to update' : '') +
        (out.skipped ? ', ' + out.skipped + ' without a date skipped' : '') + '.'];
      if (out.mode === 'lifetime') bits.push('Lifetime figures, to the day of the export.');
      if (out.mode === 'daily' || out.mode === 'mixed') {
        bits.push(plural(out.days - out.outside, 'daily row') + ' added up' + (period ? ', ' + dayWord(period[0]) + ' to ' + dayWord(period[1]) : '') +
          (out.outside ? ' (' + out.outside + ' outside the period left out)' : '') + '. Reach is not added across days and is left blank.');
      }
      /* A file without Views or Reach (Meta's daily breakdown carries
         neither) is named before it is imported, never found empty after
         (the user, 2026-10-06). */
      var miss = ['views', 'reach'].filter(function (k) { return out.columns.indexOf(k) < 0 && !(k === 'reach' && out.mode && out.mode !== 'lifetime'); });
      if (miss.length) {
        bits.push('No ' + miss.map(function (k) { return METRIC_WORD[k]; }).join(' or ') + ' column in this file: ' +
          (miss.length > 1 ? 'those figures stay' : 'that figure stays') + ' empty. Meta\'s Lifetime export carries them.');
      }
      sum.classList.toggle('is-warn', miss.length > 0);
      bits.push('Columns: ' + out.columns.map(function (c) { return c === 'posted_on' ? 'Date' : c === 'content_type' ? 'Format' : (METRIC_WORD[c] || c.charAt(0).toUpperCase() + c.slice(1)); }).join(', ') + '.');
      sum.textContent = bits.join(' ');
      go.disabled = !out.rows.length;
      return out;
    };
    $('rpPasteText').oninput = read;
    acc.onchange = read;
    $('rpPasteFile').onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { $('rpPasteText').value = String(fr.result || '').replace(/^﻿/, ''); read(); };
      fr.readAsText(f);
    };
    go.disabled = true;
    if (pre) read();
    go.onclick = function () {
      var out = read();
      if (!out.rows || !out.rows.length) return;
      var n = st.posts.length, adds = [], ups = [];
      out.rows.forEach(function (r) {
        var p = known(r);
        if (p) ups.push([p, r]); else adds.push(Object.assign({ report_id: st.open.id, platform_id: acc.value, position: n + adds.length + 1 }, r));
      });
      go.disabled = true;
      var fail = function (e) { go.disabled = false; say(sm, said(e), 'err'); };
      var add = adds.length ? db.from('sm_report_posts').insert(adds).select('*') : Promise.resolve({ data: [] });
      add.then(function (res) {
        if (res.error) return fail(res.error);
        st.posts = st.posts.concat(res.data || []);
        return Promise.all(ups.map(function (u) {
          var patch = {};
          Object.keys(u[1]).forEach(function (k) { if (u[1][k] != null) patch[k] = u[1][k]; });
          return db.from('sm_report_posts').update(patch).eq('id', u[0].id).select('*');
        })).then(function (all) {
          var bad = all.filter(function (x) { return x.error || !(x.data || []).length; })[0];
          all.forEach(function (x) {
            var row = (x.data || [])[0];
            if (row) st.posts = st.posts.map(function (p) { return p.id === row.id ? row : p; });
          });
          var na = (res.data || []).length, nu = all.length - all.filter(function (x) { return x.error || !(x.data || []).length; }).length;
          if (na || nu) fileReport('report.saved', (pre ? 'From Meta: ' : '') + [na ? plural(na, 'post') + ' imported' : '', nu ? plural(nu, 'post') + ' updated' : ''].filter(Boolean).join(', ') +
            (out.mode === 'lifetime' ? ' (lifetime)' : out.mode ? ' (daily, added up)' : ''));
          sortPosts();
          paintPosts();
          if (bad) return fail(bad.error || { message: 'Not saved. The database refused the request.' });
          go.disabled = false;
          window.ADspaceSheet.clean(); window.ADspaceSheet.close();
          if (pre && pre.pics) metaPictures('posts', pre.pics);
        });
      }).catch(fail);
    };
    window.ADspaceSheet.show(box, { opener: opener });
  }

  // ---- The report's commentary ---------------------------------------------------------------
  /* An ads report: four fields, a summary, what worked, what to fix and the
     focus. An accounts report: the summary for the whole report, then one
     block a platform (the user, 2026-10-01: each platform's algorithm works
     differently, so it is read on its own): its line, highlights, what to
     improve and what we recommend, written to the account's own row, with
     the remarks on that platform's top three posts (each post's Why it
     stood out). What older reports wrote across all platforms is kept in a
     fold. A summary written as an executive summary before this form
     existed is read into the one field. */
  /* The commentary as it was shown or last saved (review 2026-11-17: a
     refresh made by itself lost what was typed): a step left on screen with
     its words changed asks before the tab closes or reloads, as a draft
     being written does. */
  var textSnap = null;
  function textNow(b) {
    return Array.prototype.map.call(b.querySelectorAll('[id^="rpT_"], [id^="rpP_"], [id^="rpN_"]'), function (el) {
      return el.id + '=' + el.value; }).join('\n');
  }
  function textUnsaved() { return !!(textSnap && textSnap.box.isConnected && textNow(textSnap.box) !== textSnap.at); }
  function paintText() {
    var box = st.host.querySelector('.rp-text');
    if (!box) return;
    var r = st.open, ins = r.insights || {}, ads = r.kind === 'ads';
    var fields = ads ? TEXT.ads : [TEXT.social[0]];
    var more = ads ? [] : TEXT.social.slice(1).concat(TEXT_MORE);
    var groups = ads ? [] : socialGroups();
    var valOf = function (k) {
      if (k !== 'intro') return ins[k];
      return [r.intro, ins.executive_summary].filter(function (x) { return String(x || '').trim(); }).join('\n\n');
    };
    var has = function (v) { return String(v || '').trim() !== ''; };
    if (!editable()) {
      var keep = function (rows) { return rows.filter(function (x) { return has(x[1]); }); };
      var secs = [{ title: '', rows: keep(fields.map(function (x) { return [x[1], valOf(x[0]), NUMBERED[x[0]]]; })) }];
      groups.forEach(function (g) {
        secs.push({ title: g.label, rows: keep(PLAT_FIELDS.map(function (f) { return [f[1], g.lead[f[0]], NUMBERED[f[0]]]; })
          .concat(g.top.map(function (p) { return [postName(p), p.notable]; }))) });
      });
      secs.push({ title: 'Across all platforms', rows: keep(more.map(function (x) { return [x[1], valOf(x[0]), NUMBERED[x[0]]]; })) });
      if (!secs.some(function (x) { return x.rows.length; })) { UI.emptyLine(box, 'No commentary.'); return; }
      box.innerHTML = factsCard(secs);
      return;
    }
    var area = function (id, label, ph, rowsN) {
      return '<div class="row"><div><label class="field-label" for="' + id + '">' + esc(label) + '</label>' +
        '<textarea class="input" id="' + id + '" rows="' + (rowsN || 3) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></textarea></div></div>';
    };
    var platHtml = groups.map(function (g) {
      var id = g.lead.id;
      return '<section class="fsec rp-plat" data-acc="' + esc(id) + '"><h4 class="fsec-h">' + esc(g.label) + '</h4>' +
        '<div class="row"><div><label class="field-label" for="rpP_' + id + '_summary">Summary line</label><textarea class="input" id="rpP_' + id + '_summary" rows="1" data-oneline></textarea></div></div>' +
        area('rpP_' + id + '_worked', 'What worked', 'One point per line') +
        area('rpP_' + id + '_improve', 'Areas to improve', 'One point per line') +
        area('rpP_' + id + '_actions', 'Focus for next month', 'One point per line') +
        /* The posts' remarks are one a post, under a head of their own, so
           the platform's fields above read as the platform's (the user,
           2026-10-01). */
        (g.top.length ? '<h5 class="rp-tophead">Top posts</h5>' + g.top.map(function (p, i) {
          return area('rpN_' + p.id, (i + 1) + '. ' + postName(p), 'Why it stood out', 2);
        }).join('') : '') + '</section>';
    }).join('');
    /* What the AI is told (the language, the notes) sits with Write draft in
       one shaded block, apart from the report's own words below it (the
       user, 2026-10-05). */
    box.innerHTML = '<section class="panel rp-form">' +
      '<div class="rp-aidraft">' +
        '<div class="rp-airow"><div class="rp-ailang"><span class="rp-ailang-label" aria-hidden="true">Draft language</span>' +
          '<select class="select-sm" id="rpAiLang" data-seg data-seg-value aria-label="Draft language"><option value="en">English</option><option value="zh">中文</option></select></div>' +
        '<div class="rp-aiacts"><span class="rp-aileft" data-m="aileft" hidden></span>' +
        '<button class="btn btn-sm btn-icon" type="button" data-a="aidraft" data-gate="ai:draft">' + AI_GLYPH + 'Write with AI</button></div></div>' +
        /* Required (the user, 2026-11-03: "everyone needs to input
           something for the AI to read and draft better reports"). */
        '<div class="row rp-ainotes"><div><label class="field-label" for="rpAiNotes">Notes for the draft</label>' +
          '<textarea class="input" id="rpAiNotes" rows="3" aria-required="true" placeholder="Reasons, goal, budget"></textarea></div></div></div>' +
      '<div class="msg" data-m="ai"></div>' +
      /* The line belongs to the fields of points: an ads report's four, an
         accounts report's platform blocks, never its Summary of sentences
         (ux-audit RPT-7). */
      (ads ? '<p class="rp-hint">One point per line. Start a line with a dash for a sub-point.</p>' : '') +
      fields.map(function (x) { return area('rpT_' + x[0], x[1], x[2], x[3]); }).join('') +
      (!ads && platHtml ? '<p class="rp-hint">One point per line.</p>' : '') +
      platHtml +
      /* What older reports wrote across all platforms stays editable there;
         a report with none of it shows no fold. */
      (more.some(function (x) { return has(valOf(x[0])); }) ? '<details class="fmore rp-across"><summary>Across all platforms <span class="fmore-sum"></span></summary>' +
        more.map(function (x) { return area('rpT_' + x[0], x[1], 'One point per line', 3).replace('<textarea ', '<textarea data-none="Optional" data-some="Written" '); }).join('') + '</details>' : '') +
      '<div class="rp-stepfoot"><button class="btn btn-primary" type="button" data-a="savenext">' + esc(nextWord()) + '</button>' +
        '<button class="btn" type="button" data-a="savetext">Save</button><div class="msg" data-m="text"></div></div></section>';
    fields.concat(more).forEach(function (x) { var el = $('rpT_' + x[0]); if (el) el.value = valOf(x[0]) || ''; });
    groups.forEach(function (g) {
      PLAT_FIELDS.forEach(function (f) { $('rpP_' + g.lead.id + '_' + f[0]).value = g.lead[f[0]] || ''; });
      g.top.forEach(function (p) { $('rpN_' + p.id).value = p.notable || ''; });
    });
    var fold = box.querySelector('details.rp-across');
    if (fold) fold.open = more.some(function (x) { return has(ins[x[0]]); });
    if (window.ADspaceForm) window.ADspaceForm.scan(box);
    /* A part of points reads first as the PDF numbers it (the user,
       2026-11-03: "Read first, pen to edit"); its pen opens the box, and
       leaving the box reads it again. An empty part stays a box. */
    var numIds = fields.concat(more).filter(function (x) { return NUMBERED[x[0]]; }).map(function (x) { return 'rpT_' + x[0]; });
    groups.forEach(function (g) { ['worked', 'improve', 'actions'].forEach(function (k) { numIds.push('rpP_' + g.lead.id + '_' + k); }); });
    numIds.forEach(function (id) { var el = $(id); if (el) readFirst(el); });
    textSnap = { box: box, at: textNow(box) };
    var m = box.querySelector('[data-m="text"]');
    /* Every field the step shows, for Draft with AI's question before it
       replaces what is written. */
    var allIds = function () {
      var ids = fields.map(function (x) { return 'rpT_' + x[0]; });
      groups.forEach(function (g) {
        PLAT_FIELDS.forEach(function (f) { ids.push('rpP_' + g.lead.id + '_' + f[0]); });
        g.top.forEach(function (p) { ids.push('rpN_' + p.id); });
      });
      return ids;
    };
    var save = function (btn, then) {
      var insights = {};
      Object.keys(ins).forEach(function (k) { insights[k] = ins[k]; });
      delete insights.executive_summary;
      fields.concat(more).forEach(function (x) {
        if (x[0] === 'intro') return;
        var el = $('rpT_' + x[0]);
        if (!el) return;
        var v = el.value.trim();
        if (v) insights[x[0]] = v; else delete insights[x[0]];
      });
      var row = { intro: $('rpT_intro').value.trim() || null, headline: null, insights: insights };
      /* A platform's row and a post's remark are written only where they
         changed; each answer is read back, so a refusal is named. */
      var jobs = [];
      groups.forEach(function (g) {
        var patch = {}, changed = false;
        PLAT_FIELDS.forEach(function (f) {
          var v = $('rpP_' + g.lead.id + '_' + f[0]).value.trim() || null;
          patch[f[0]] = v;
          if ((g.lead[f[0]] || null) !== v) changed = true;
        });
        if (changed) jobs.push(db.from('sm_report_platforms').update(patch).eq('id', g.lead.id).select('*').then(function (res) {
          if (res.error || !(res.data || []).length) throw res.error || new Error('The database refused the change.');
          st.platforms = st.platforms.map(function (x) { return x.id === res.data[0].id ? res.data[0] : x; });
        }));
        g.top.forEach(function (p) {
          var v = $('rpN_' + p.id).value.trim() || null;
          if ((p.notable || null) === v) return;
          jobs.push(db.from('sm_report_posts').update({ notable: v }).eq('id', p.id).select('*').then(function (res) {
            if (res.error || !(res.data || []).length) throw res.error || new Error('The database refused the change.');
            st.posts = st.posts.map(function (x) { return x.id === res.data[0].id ? res.data[0] : x; });
          }));
        });
      });
      btn.disabled = true;
      jobs.unshift(db.from('sm_reports').update(row).eq('id', r.id).select('*').then(function (res) {
        if (res.error || !(res.data || []).length) throw res.error || new Error('The database refused the change.');
        st.open = res.data[0];
      }));
      Promise.all(jobs).then(function () {
        btn.disabled = false;
        if (textSnap && textSnap.box === box) textSnap.at = textNow(box);
        fileReport('report.saved', 'Commentary');
        paintSteps();
        if (then) { then(); return; }
        say(m, 'Saved.', 'ok');
      }).catch(function (e) {
        btn.disabled = false;
        say(m, said(e), 'err');
      });
    };
    var sb = box.querySelector('[data-a="savetext"]'), sn = box.querySelector('[data-a="savenext"]');
    sb.addEventListener('click', function () { save(sb); });
    sn.addEventListener('click', function () { save(sn, function () { goStep((nextOf('text') || ['check'])[0]); }); });
    /* Draft with AI (the user, 2026-10-01): the report's own figures are sent
       to the report-draft function, and its draft fills the fields for the
       team to read and edit. Nothing is saved until Save; what is already
       written is replaced only once the person says so. An accounts report
       names the platforms and posts this step shows, so the draft answers
       for exactly these. */
    var ab = box.querySelector('[data-a="aidraft"]'), am = box.querySelector('[data-m="ai"]');
    /* What the figures cannot show (why spend moved, a form changed, an ad
       paused, the goal, next month's budget) is typed here and sent with the
       draft. It is never saved with the report, so it never reaches the
       client; this browser keeps it for the report until it is cleared. */
    var notes = $('rpAiNotes'), noteKey = 'adspace-draft-notes:' + r.id;
    try { notes.value = localStorage.getItem(noteKey) || ''; } catch (e) { /* storage refused */ }
    notes.addEventListener('input', function () {
      if (notes.value.trim()) notes.removeAttribute('aria-invalid');
      try { if (notes.value.trim()) localStorage.setItem(noteKey, notes.value); else localStorage.removeItem(noteKey); } catch (e) { /* storage refused */ }
    });
    /* The report's language (`sm_reports.lang`, the user, 2026-10-01): the
       draft is written in it and the PDF prints in it, the cover and the
       file name staying English. Set beside Draft with AI and saved at once;
       a new report takes the main contact's preferred language. */
    var lang = $('rpAiLang'), langReady = false;
    lang.addEventListener('change', function () {
      if (!langReady) return;
      var v = lang.value === 'zh' ? 'zh' : 'en', was = r.lang === 'zh' ? 'zh' : 'en';
      if (v === was) return;
      db.from('sm_reports').update({ lang: v }).eq('id', r.id).select('id').then(function (x) {
        if (x.error || !(x.data || []).length) throw x.error || new Error('The database refused the change.');
        r.lang = v; if (st.open && st.open.id === r.id) st.open.lang = v;
      }).catch(function (err) {
        lang.value = was; lang.dispatchEvent(new Event('change'));
        say(am, said(err), 'err');
      });
    });
    lang.value = r.lang === 'zh' ? 'zh' : 'en';
    lang.dispatchEvent(new Event('change'));
    langReady = true;
    var fill = function (id, v) { var el = $(id); if (el && typeof v === 'string') el.value = v; };
    var put = function (dr) {
      fields.forEach(function (x) { fill('rpT_' + x[0], dr[x[0]]); });
      (dr.platforms || []).forEach(function (pl) {
        PLAT_FIELDS.forEach(function (f) { fill('rpP_' + pl.ref + '_' + f[0], pl[f[0]]); });
      });
      (dr.posts || []).forEach(function (pp) { fill('rpN_' + pp.ref, pp.remark); });
    };
    /* The step on screen for this report, or nothing once the person has
       moved on: a draft answers wherever they are now, not where they
       pressed. */
    var rid = r.id;
    var here = function () {
      var b = st.open && st.open.id === rid && st.host && st.host.querySelector('.rp-text [data-a="aidraft"]');
      return b ? { b: b, m: st.host.querySelector('.rp-text [data-m="ai"]') } : null;
    };
    var draft = function () {
      ab.disabled = true; ab.innerHTML = AI_GLYPH + 'Writing';
      say(am, '');
      aiRun[rid] = true;
      var body = { report_id: rid, notes: notes.value.trim(), lang: lang.value };
      var asked = { r: st.open, c: st.client, lang: lang.value === 'zh' ? 'Chinese' : 'English' };
      if (!ads) {
        body.platforms = groups.map(function (g) { return g.lead.id; });
        body.posts = [].concat.apply([], groups.map(function (g) { return g.top.map(function (p) { return p.id; }); }));
      }
      db.functions.invoke('report-draft', { body: body }).then(function (res) {
        var d = res && res.data;
        if (res.error || !d || d.error || !d.draft) { var x = new Error((d && d.error) || 'ai-failed'); x.d = d; throw x; }
        return storeDraft(rid, d.draft).then(function (before) { return { draft: d.draft, before: before }; },
          function (err) { return { draft: d.draft, unsaved: said(err) }; });
      }).catch(function (e) {
        return { said: e && e.message === 'ai-limit' ? aiLimit(e.d) : (AI_SAID[e && e.message] || said(e)) };
      }).then(function (out) {
        delete aiRun[rid];
        if (out.draft) fileReport('report.ai_drafted', 'Draft · ' + asked.lang, asked.r, asked.c);
        else fileReport('report.ai_failed', 'Draft · ' + out.said, asked.r, asked.c);
        var h = here();
        /* Away from the step: the answer waits for this report and is put
           in the fields when the step is painted again, so a paid draft is
           never lost to a change of screen. */
        if (!h) { aiKept[rid] = out; return; }
        h.b.disabled = false; h.b.innerHTML = AI_GLYPH + 'Write with AI';
        if (out.draft) told(out, h.m); else say(h.m, out.said, 'err');
        paintLeft();
      });
    };
    /* Drafted and saved, with Undo; or drafted and refused, kept in the
       fields to save by hand. */
    var told = function (out, m) {
      put(out.draft);
      if (out.unsaved) { say(m, 'Drafted, but not saved: ' + out.unsaved + ' Save before leaving.', 'err'); return; }
      /* Every field the draft wrote reaches the page's copy, so the strip
         reads Commentary written at once (2026-10-27, RPT-10). */
      localDraft(rid, draftAfter(st.open && st.open.insights, out.draft));
      paintSteps();
      say(m, '');
      undoBar('Written by AI. Read before submitting.', m, function () {
        /* Read the report again: the page's copy still holds the draft. */
        restoreDraft(rid, out.before).then(function () {
          if (st.open && st.open.id === rid) st.open = { id: rid };
          openReport(rid, true);
        }).catch(function (e) { say(m, said(e), 'err'); });
      });
    };
    /* What is left, beside the button, as `1 left` (the user, 2026-10-01):
       read from the database as it counts a press, so the figure is the one
       a press would meet. At 0 the button rests and the line under it says
       why and when the next is free. */
    var lastLeft = null;
    var paintLeft = function () {
      db.rpc('ai_draft_left', { p_report: rid }).then(function (res) {
        var d = res && res.data, h = here();
        if (!h) return;
        var line = st.host.querySelector('.rp-text [data-m="aileft"]');
        if (!line) return;
        if (res.error || !d || d.error || d.left == null) { line.hidden = true; return; }
        line.hidden = false;
        lastLeft = d.left;
        line.textContent = d.left + ' left';
        line.classList.toggle('is-out', !d.left);
        if (aiRun[rid]) return;
        h.b.disabled = !d.left;
        if (!d.left && !h.m.textContent) say(h.m, aiLimit(d), 'warn');
      }).catch(function () { /* an older database: no line */ });
    };
    if (aiRun[rid]) { ab.disabled = true; ab.innerHTML = AI_GLYPH + 'Writing'; }
    if (aiKept[rid]) {
      var kept = aiKept[rid]; delete aiKept[rid];
      if (kept.draft) told(kept, am); else say(am, kept.said, 'err');
    }
    paintLeft();
    /* Every press asks first (the user, 2026-10-01: a draft is counted, so
       a stray click must not spend one). */
    ab.addEventListener('click', function () {
      if (!notes.value.trim()) {
        say(am, 'Enter the notes for the draft: what changed and why, the goal and next month\'s budget.', 'err');
        notes.setAttribute('aria-invalid', 'true'); notes.focus();
        return;
      }
      var written = allIds().some(function (id) { return $(id) && $(id).value.trim(); });
      var uses = 'This uses one draft' + (lastLeft != null ? ' (' + lastLeft + ' left).' : '.');
      window.ADspaceConfirm.ask(written
        ? { title: 'Replace the commentary?', body: uses + ' The draft replaces what is written and is saved as it arrives; Undo puts the earlier text back.', go: 'Replace' }
        : { title: 'Write a draft?', body: uses + ' The draft is saved to the report as it arrives.', go: 'Draft' }, draft);
    });
  }
  /* A draft is saved to the report the moment it arrives (the user,
     2026-10-04: a draft left unsaved was lost on Back, and paid for all the
     same). What it replaces is kept, so Undo puts it back. Written from the
     report's own rows, not the screen, so it holds wherever the person is. */
  /* The words a draft wrote, as the page holds them: the commentary step
     and its strip read the page's copy, so a save reaches it too. */
  function draftAfter(insights, dr) {
    var ins = Object.assign({}, insights || {}), after = { insights: ins, platforms: {}, posts: {} };
    Object.keys(dr).forEach(function (k) {
      if (typeof dr[k] !== 'string') return;
      if (k === 'intro') after.intro = dr[k]; else ins[k] = dr[k];
    });
    (dr.platforms || []).forEach(function (pl) { var c = Object.assign({}, pl); delete c.ref; after.platforms[pl.ref] = c; });
    (dr.posts || []).forEach(function (pp) { after.posts[pp.ref] = pp.remark; });
    return after;
  }
  function localDraft(rid, vals) {
    if (!st.open || st.open.id !== rid) return;
    if (typeof vals.intro !== 'undefined') st.open.intro = vals.intro;
    if (vals.insights) st.open.insights = vals.insights;
    Object.keys(vals.platforms || {}).forEach(function (id) {
      (st.platforms || []).forEach(function (p) { if (p.id === id) Object.assign(p, vals.platforms[id]); });
    });
    Object.keys(vals.posts || {}).forEach(function (id) {
      (st.posts || []).forEach(function (p) { if (p.id === id) p.notable = vals.posts[id]; });
    });
  }
  function storeDraft(rid, dr) {
    return Promise.all([
      db.from('sm_reports').select('id, intro, insights').eq('id', rid).maybeSingle(),
      db.from('sm_report_platforms').select('id, summary, worked, improve, actions').eq('report_id', rid),
      db.from('sm_report_posts').select('id, notable').eq('report_id', rid)
    ]).then(function (got) {
      var bad = got.filter(function (x) { return x.error; })[0];
      if (bad) throw bad.error;
      var rep = got[0].data;
      if (!rep) throw new Error('not-found');
      var before = { intro: rep.intro, insights: rep.insights || {}, platforms: {}, posts: {} };
      var ins = Object.assign({}, rep.insights || {}), row = { insights: ins };
      Object.keys(dr).forEach(function (k) {
        if (typeof dr[k] !== 'string') return;
        if (k === 'intro') row.intro = dr[k]; else ins[k] = dr[k];
      });
      var ok = function (res) { if (res.error || !(res.data || []).length) throw res.error || new Error('The database refused the change.'); };
      var jobs = [db.from('sm_reports').update(row).eq('id', rid).select('id').then(ok)];
      var plats = got[1].data || [], posts = got[2].data || [];
      (dr.platforms || []).forEach(function (pl) {
        var was = plats.filter(function (x) { return x.id === pl.ref; })[0];
        if (!was) return;
        var patch = {};
        PLAT_FIELDS.forEach(function (f) { if (typeof pl[f[0]] === 'string') patch[f[0]] = pl[f[0]]; });
        before.platforms[was.id] = { summary: was.summary, worked: was.worked, improve: was.improve, actions: was.actions };
        jobs.push(db.from('sm_report_platforms').update(patch).eq('id', was.id).select('id').then(ok));
      });
      (dr.posts || []).forEach(function (pp) {
        var was = posts.filter(function (x) { return x.id === pp.ref; })[0];
        if (!was || typeof pp.remark !== 'string') return;
        before.posts[was.id] = was.notable;
        jobs.push(db.from('sm_report_posts').update({ notable: pp.remark }).eq('id', was.id).select('id').then(ok));
      });
      return Promise.all(jobs).then(function () { return before; });
    });
  }
  function restoreDraft(rid, before) {
    var ok = function (res) { if (res.error || !(res.data || []).length) throw res.error || new Error('The database refused the change.'); };
    var jobs = [db.from('sm_reports').update({ intro: before.intro, insights: before.insights }).eq('id', rid).select('id').then(ok)];
    Object.keys(before.platforms).forEach(function (id) { jobs.push(db.from('sm_report_platforms').update(before.platforms[id]).eq('id', id).select('id').then(ok)); });
    Object.keys(before.posts).forEach(function (id) { jobs.push(db.from('sm_report_posts').update({ notable: before.posts[id] }).eq('id', id).select('id').then(ok)); });
    return Promise.all(jobs);
  }
  /* A draft is paid for once Claude is asked, whatever happens to the page.
     While one is being written, closing or reloading the tab asks first
     (the browser's own question), and an answer that arrives after the
     person has moved to another screen is kept for its report
     (`aiKept`) and filled in when its Commentary step is next shown. */
  var aiRun = {}, aiKept = {};
  window.addEventListener('beforeunload', function (e) {
    if (!Object.keys(aiRun).length && !textUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
  });
  /* The database counts every press (2026-10-05): a colleague has one draft
     and one commentary check on a report a day, an admin five of each, all
     within ten AI uses a day (an admin's twenty), reset at 12:00 am. A
     refusal says which and when the next is free. */
  function aiLimit(d) {
    d = d || {};
    var when = d.next && ADspaceClock.parts(d.next) ? aiClock(d.next) : '';
    if (d.scope === 'stopped') return 'AI is turned off for you. Please ask an admin to turn it on.';
    var n = d.limit == null ? 1 : d.limit;
    var who = d.scope === 'report' ? (n === 0 ? 'Drafts are turned off. Please ask an admin to turn them on.' : 'You have used ' + (n === 1 ? 'today\'s draft' : 'your ' + n + ' drafts') + ' on this report.')
      : d.scope === 'report_check' ? (n === 0 ? 'Commentary checks are turned off. Please ask an admin to turn them on.' : 'You have used ' + (n === 1 ? 'today\'s commentary check' : 'your ' + n + ' commentary checks') + ' on this report.')
      : d.scope === 'drafts' ? 'You have used your ' + (d.limit || 10) + ' report drafts for today.'
      : d.scope === 'checks' ? 'You have used your ' + (d.limit || 10) + ' commentary checks for today.'
      : d.scope === 'next' ? 'You have used ' + ((d.limit || 3) === 1 ? 'today\'s Next batch run.' : 'your ' + (d.limit || 3) + ' Next batch runs for today.')
      : 'You have used your ' + (d.limit || 10) + ' AI uses for today.';
    return who + (when ? ' Resets at ' + when + '.' : '');
  }
  var AI_SAID = {
    'needs-update': 'This feature is not available yet. Please contact an admin.',
    'ai-not-set-up': 'Write with AI is not set up yet. Please contact an admin.',
    'ai-key': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-busy': 'The AI service is busy. Try again in a minute.',
    'ai-credit': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-model': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-failed': 'The draft did not complete. Try again.',
    'ai-incomplete': 'The draft did not complete. Try again.',
    'ai-slow': 'The draft took too long. Try again.',
    'no-ads': 'Add the period\'s ads before drafting.',
    'no-posts': 'Add the month\'s posts before drafting.',
    'not-draft': 'Write with AI works only on a draft.',
    'denied': 'You do not have permission to do this in Reports. Please ask an admin.',
    'not-found': 'This report no longer exists.',
    'wrong-kind': 'Next batch is available on an Advertising Report only.'
  };

  // ---- Next batch ------------------------------------------------------------------------
  /* An Advertising Report's Next batch (the user, 2026-11-13: "approve
     build both", the mockup "Ads report · Next batch"): Write with AI reads
     the report's ads and, where Meta checks are on and the client links an
     ad account, each ad's frequency and CTR by day over the period's last
     14 days, and suggests up to six things to make next. They are kept on
     the report as a draft field (`next_batch`); each may be added to Focus
     for next month, or made a task in My Work. Those added print on a Next
     Batch page while its switch is on (`next_batch_print`). */
  var NB_KIND = { winning: ['Winning', 'is-ok'], tiring: ['Tiring', 'is-warn'], no_results: ['', 'is-danger'],
    idea: ['New idea', 'is-off'], evergreen: ['Evergreen', 'is-off'] };
  var nbRun = {}, nbKept = {};
  /* The page's one line under its title, as the PDF prints it. */
  var NB_LEAD = window.ADspaceWords.line.nextBatchLead;
  function nbOf(r) { var n = r && r.next_batch; return n && Array.isArray(n.items) ? n : null; }
  function nbAd(it) { return it && it.row ? st.ads.filter(function (a) { return a.id === it.row; })[0] || null : null; }
  /* Clicks without the objective's own result: Clicks without leads. */
  function nbKindWord(it) {
    var k = NB_KIND[it.kind] || NB_KIND.idea;
    if (it.kind !== 'no_results') return k[0];
    var a = nbAd(it), o = a && OBJECTIVES.filter(function (x) { return x[0] === a.objective; })[0];
    var w = (a && a.result_label && resultWord(a.result_label)) || (o && o[2]) || 'results';
    return 'Clicks without ' + w.toLowerCase();
  }
  function nbAddedCount(n) { return n ? n.items.filter(function (i) { return i.added; }).length : 0; }
  function nbNote() {
    var n = nbOf(st.open);
    if (!n || !n.items.length) return 'Optional';
    var a = nbAddedCount(n);
    return a ? a + ' of ' + n.items.length + ' added' : plural(n.items.length, 'suggestion');
  }
  /* What the suggestions read: Meta's days where they may be read, else
     the report's own figures, said in one line. */
  function nbSource(n) {
    var ads = st.ads.length, linked = st.metaLinks && (st.metaLinks.ad_accounts || []).length;
    var s = n && n.source;
    if (s && s.meta) return ['Read from Meta', plural(s.ads || 0, 'ad') + ' · Frequency and CTR by day' + (s.read_at ? ' · Read ' + aiWhen(s.read_at) : '')];
    if (s) return ['Report figures only', plural(ads, 'ad') + ' · ' + (s.why === 'meta-off' ? 'Meta checks are off.' : s.why === 'no-mapping' ? 'No ad account is linked.' : 'Meta did not answer. Press Write with AI to try again.')];
    if (st.meta && linked) return ['Will read from Meta', plural(ads, 'ad') + ' · Frequency and CTR by day, the last 14 days of the period'];
    return ['Report figures only', plural(ads, 'ad') + ' · ' + (!metaOn() ? 'Meta checks are off.' : 'No ad account is linked.')];
  }
  /* 13 Nov, 9:42am, in Malaysia. */
  function aiWhen(iso) {
    var d = ADspaceClock.day(iso), t = aiClock(iso).replace(' ', '');
    return d ? dayWord(d).replace(/ \d{4}$/, '') + ', ' + t : t;
  }
  function nbSave(rid, patch) {
    return db.from('sm_reports').update(patch).eq('id', rid).select('*').then(function (res) {
      if (res.error || !(res.data || []).length) throw res.error || new Error('Not saved. The database refused the request.');
      if (st.open && st.open.id === rid) st.open = res.data[0];
      return res.data[0];
    });
  }
  /* The client's tasks named by the suggestions, read once a visit to the
     step (one request), so a task made before shows as made. */
  function nbKey(t) { return String(t || '').trim().toLowerCase(); }
  /* A suggestion's task is the one made from it, kept on the suggestion by
     its id (review 2026-11-17: a task of the same title, made for another
     month, read as this one's). One made before the id was kept, or on a
     report past its draft, is found by its title among the tasks made
     after the report's period ended, never an earlier month's. */
  function nbTaskOf(it) {
    /* Only the open report's tasks: a title met on another report is
       never this one's (audit 2026-11-24). */
    var m = st.nbTasksOf === (st.open && st.open.id) ? st.nbTasks || {} : {};
    return it && it.task_id ? m['id:' + it.task_id] || null : m[nbKey(it && it.title)] || null;
  }
  function nbReadTasks(items) {
    var ids = items.map(function (it) { return it.task_id; }).filter(Boolean);
    var titles = items.filter(function (it) { return !it.task_id; }).map(function (it) { return it.title; }).filter(Boolean);
    var key = (st.open && st.open.id) + '|' + ids.join('|') + '|' + titles.join('|');
    if ((!titles.length && !ids.length) || st.nbTasksFor === key || !(bridge.may && bridge.may('ops', 'view'))) return;
    st.nbTasksFor = key;
    if (st.nbTasksOf !== (st.open && st.open.id)) { st.nbTasks = {}; st.nbTasksOf = st.open && st.open.id; }
    var after = String((st.open && st.open.period_end) || '');
    var base = function () { return db.from('ops_tasks').select('id, task_no, title, created_at').eq('client_id', st.client.id).is('cancelled_at', null); };
    var none = Promise.resolve({ data: [] });
    Promise.all([ids.length ? base().in('id', ids) : none, titles.length ? base().in('title', titles) : none]).then(function (rs) {
        if (rs[0].error || rs[1].error) return;
        st.nbTasks = st.nbTasks || {};
        var was = Object.keys(st.nbTasks).length;
        (rs[0].data || []).forEach(function (t) { st.nbTasks['id:' + t.id] = t; });
        (rs[1].data || []).forEach(function (t) {
          if (!st.nbTasks[nbKey(t.title)] && String(t.created_at || '').slice(0, 10) > after) st.nbTasks[nbKey(t.title)] = t;
        });
        if (Object.keys(st.nbTasks).length !== was && st.host.querySelector('.rp-next')) paintNext();
      }).catch(function () { /* the button stays; the read is a convenience */ });
  }
  function paintNext() {
    var box = st.host.querySelector('.rp-next');
    if (!box) return;
    var r = st.open, ed = editable(), rid = r.id, n = nbOf(r), items = n ? n.items : [];
    var src = nbSource(n);
    var opsOk = !!(window.ADspaceOps && window.ADspaceOps.add && bridge.may && bridge.may('ops', 'work'));
    var added = nbAddedCount(n);
    var rows = items.map(function (it, i) {
      var a = nbAd(it), k = NB_KIND[it.kind] || NB_KIND.idea;
      return '<div class="nb-row" data-i="' + i + '">' +
        '<span class="rp-thumb nb-thumb' + (a && a.thumb_data ? '' : ' is-empty') + '">' + (a ? thumbImg(a.thumb_data) : '') + '</span>' +
        '<div class="nb-body"><span class="chip-state ' + k[1] + '">' + esc(nbKindWord(it)) + '</span>' +
          '<h4 class="nb-title">' + esc(it.title) + '</h4>' +
          (it.evidence ? '<p class="nb-ev">' + esc(it.evidence) + '</p>' : '') +
          '<ul class="nb-pts">' + (it.points || []).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
          '<div class="msg" data-m="nb' + i + '"></div></div>' +
        '<div class="nb-acts">' +
          (it.added ? '<span class="chip-state is-ok">Added to commentary</span>'
            : ed ? '<button class="btn btn-sm" type="button" data-a="nbadd">' + ICON.plus + 'Add to commentary</button>' : '') +
          (opsOk ? (nbTaskOf(it) ? '<button class="btn btn-sm" type="button" data-a="nbopen">Open task #WT' + esc(String(nbTaskOf(it).task_no || '').padStart(5, '0')) + ICON.next + '</button>'
            : '<button class="btn btn-sm" type="button" data-a="nbtask">' + ICON.plus + 'Create task</button>') : '') +
        '</div></div>';
    }).join('');
    var shown = items.filter(function (it) { return it.added; });
    var paper = items.length && r.next_batch_print !== false ? '<aside class="nb-side" aria-label="Client PDF page"><p class="nb-paper-h">Client PDF page</p>' +
      '<div class="nb-paper"><span class="nb-paper-mark">ADspace</span><span class="nb-paper-t">Next Batch</span>' +
      '<p class="nb-paper-l">' + esc(NB_LEAD) + '</p>' +
      (shown.length ? '<table><thead><tr><th>Creative</th><th>Plan</th><th>Reason</th></tr></thead><tbody>' + shown.map(function (it) {
        return '<tr><td>' + esc(it.ad || it.title) + '</td><td>' + esc(it.plan || it.title) + '</td><td>' + esc(it.why || '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="nb-paper-none">None added to the commentary.</p>') +
      '<span class="nb-paper-f"><span>PRIVATE &amp; CONFIDENTIAL</span></span></div></aside>' : '';
    box.innerHTML = '<div class="nb-grid"><div class="nb-main">' + (ed ? '<div class="rp-aidraft nb-src">' +
        '<div class="rp-airow"><div class="nb-srcw"><b>' + esc(src[0]) + '</b><span>' + esc(src[1]) + '</span></div>' +
        '<div class="rp-aiacts"><span class="rp-aileft" data-m="nbleft" hidden></span>' +
        '<button class="btn btn-sm btn-primary btn-icon" type="button" data-a="nbwrite" data-gate="ai:next">' + AI_GLYPH + 'Write with AI</button></div></div>' +
        '<div class="row rp-ainotes"><div><label class="field-label" for="rpNbNotes">Notes for the suggestions</label>' +
          '<textarea class="input" id="rpNbNotes" rows="2" placeholder="Offers, launches, new material"></textarea></div></div></div>' +
        '<div class="msg" data-m="nb"></div>' : '') +
      (items.length ? '<div class="nb-head"><h3 class="ovsec-title">Suggestions</h3><span class="tab-n">' + items.length + '</span>' +
          (n.by_name ? '<span class="nb-by">Written by AI for ' + esc(n.by_name) + (n.at ? ', ' + esc(aiWhen(n.at)) : '') + '</span>' : '') + '</div>' +
        '<div class="nb-rows">' + rows + '</div>' +
        '<div class="nb-print"><div><b>Next Batch page in the PDF</b><span>' +
          esc(added ? added + ' of ' + items.length + ' suggestions added.' : 'No suggestions added.') + '</span></div>' +
          (ed ? '<button class="switch" type="button" role="switch" data-a="nbprint" aria-checked="' + (r.next_batch_print !== false) + '" aria-label="Next Batch page in the PDF"><span class="switch-knob"></span></button>'
            : '<span class="nb-printv">' + (r.next_batch_print !== false ? 'On' : 'Off') + '</span>') + '</div>'
        : '<div class="nb-empty"></div>') + '</div>' + paper + '</div>';
    if (!items.length) UI.emptyLine(box.querySelector('.nb-empty'), 'No suggestions.');
    var m = box.querySelector('[data-m="nb"]');
    var rowMsg = function (i) { return box.querySelector('[data-m="nb' + i + '"]'); };
    /* Add to commentary: the points go to the end of Focus for next month
       in one write with the mark, filed as a save; Undo puts both back. */
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="nbadd"]'), function (b) {
      b.addEventListener('click', function () {
        var i = Number(b.closest('.nb-row').getAttribute('data-i')), it = items[i];
        var ins = Object.assign({}, st.open.insights || {}), was = ins.focus || '';
        ins.focus = (String(was).trim() ? String(was).replace(/\s+$/, '') + '\n' : '') + (it.points || []).join('\n');
        var nb = JSON.parse(JSON.stringify(nbOf(st.open)));
        nb.items[i].added = true;
        b.disabled = true;
        nbSave(rid, { insights: ins, next_batch: nb }).then(function () {
          fileReport('report.saved', 'Next batch · Added to Focus for next month: ' + it.title);
          paintSteps(); paintNext();
          var h = st.host.querySelector('.rp-next [data-m="nb' + i + '"]');
          undoBar('Added to commentary.', h, function () {
            var ins2 = Object.assign({}, st.open.insights || {});
            if (String(was).trim()) ins2.focus = was; else delete ins2.focus;
            var nb2 = JSON.parse(JSON.stringify(nbOf(st.open)));
            if (nb2.items[i]) nb2.items[i].added = false;
            nbSave(rid, { insights: ins2, next_batch: nb2 }).then(function () {
              fileReport('report.saved', 'Next batch · Removed from Focus for next month: ' + it.title);
              paintSteps(); paintNext();
            }).catch(function (e) { say(st.host.querySelector('.rp-next [data-m="nb' + i + '"]'), said(e), 'err'); });
          });
        }).catch(function (e) { b.disabled = false; say(rowMsg(i), said(e), 'err'); });
      });
    });
    /* One task a suggestion (the user, 2026-11-17: the button stayed and
       made a second task): a suggestion whose task stands (the client's
       task of its title, not cancelled) opens it; one made here is shown
       at once, then read on every visit. */
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="nbtask"]'), function (b) {
      b.addEventListener('click', function () {
        var i = Number(b.closest('.nb-row').getAttribute('data-i')), it = items[i];
        b.disabled = true;
        window.ADspaceOps.add({ link: 'c:' + st.client.id, linkName: st.client.name || 'Client', title: it.title,
          desc: (it.points || []).join('\n'),
          then: function (t) {
            st.nbTasks = st.nbTasks || {};
            if (!t || !t.id) return;
            st.nbTasks['id:' + t.id] = { id: t.id, task_no: t.task_no };
            st.nbTasks[nbKey(it.title)] = { id: t.id, task_no: t.task_no };
            var h = function () { return st.host.querySelector('.rp-next [data-m="nb' + i + '"]'); };
            /* The task's id kept on its suggestion while the report is a
               draft, so it is found by it; a report past its draft keeps
               finding it by its title. */
            if (!editable()) { if (box.isConnected) paintNext(); if (h()) say(h(), 'Task added.', 'ok'); return; }
            var nb3 = JSON.parse(JSON.stringify(nbOf(st.open) || { items: [] }));
            if (nb3.items[i]) nb3.items[i].task_id = t.id;
            nbSave(rid, { next_batch: nb3 }).then(function () {
              if (box.isConnected) paintNext();
              if (h()) say(h(), 'Task added.', 'ok');
            }).catch(function (e) {
              if (box.isConnected) paintNext();
              if (h()) say(h(), said(e), 'err');
            });
          } });
        /* Shut without a task: the button is pressed again. */
        setTimeout(function () { if (b.isConnected) b.disabled = false; }, 1500);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="nbopen"]'), function (b) {
      b.addEventListener('click', function () {
        var t = nbTaskOf(items[Number(b.closest('.nb-row').getAttribute('data-i'))]);
        if (t && window.ADspaceOps && window.ADspaceOps.open) window.ADspaceOps.open(t.id);
      });
    });
    nbReadTasks(items);
    var pr = box.querySelector('[data-a="nbprint"]');
    if (pr) pr.addEventListener('click', function () {
      var on = pr.getAttribute('aria-checked') !== 'true';
      pr.setAttribute('aria-checked', String(on)); pr.disabled = true;
      nbSave(rid, { next_batch_print: on }).then(function () {
        pr.disabled = false;
        fileReport('report.saved', 'Next Batch page in the PDF: ' + (on ? 'Off → On' : 'On → Off'));
      }).catch(function (e) { pr.disabled = false; pr.setAttribute('aria-checked', String(!on)); say(m, said(e), 'err'); });
    });
    if (!ed) return;
    var notes = $('rpNbNotes'), noteKey = 'adspace-next-notes:' + rid;
    try { notes.value = localStorage.getItem(noteKey) || ''; } catch (e) { /* storage refused */ }
    notes.addEventListener('input', function () {
      try { if (notes.value.trim()) localStorage.setItem(noteKey, notes.value); else localStorage.removeItem(noteKey); } catch (e) { /* storage refused */ }
    });
    var wb = box.querySelector('[data-a="nbwrite"]'), lastLeft = null;
    var here = function () {
      var b0 = st.open && st.open.id === rid && st.host && st.host.querySelector('.rp-next [data-a="nbwrite"]');
      return b0 ? { b: b0, m: st.host.querySelector('.rp-next [data-m="nb"]') } : null;
    };
    var paintLeft = function () {
      db.rpc('ai_next_left', { p_report: rid }).then(function (res) {
        var d = res && res.data, h = here(), line = h && st.host.querySelector('.rp-next [data-m="nbleft"]');
        if (!line) return;
        if (res.error || !d || d.error || d.left == null) { line.hidden = true; return; }
        line.hidden = false; lastLeft = d.left;
        line.textContent = d.left + ' left today';
        line.classList.toggle('is-out', !d.left);
        if (nbRun[rid]) return;
        h.b.disabled = !d.left;
        if (!d.left && !h.m.textContent) say(h.m, aiLimit(d), 'warn');
      }).catch(function () { /* an older database: no line */ });
    };
    /* The suggestions are kept on the report as they arrive, with Undo
       putting the earlier list back. */
    var write = function () {
      wb.disabled = true; wb.innerHTML = AI_GLYPH + 'Writing';
      say(m, '');
      nbRun[rid] = true;
      var before = nbOf(st.open) ? JSON.parse(JSON.stringify(st.open.next_batch)) : null;
      var asked = { r: st.open, c: st.client };
      db.functions.invoke('report-draft', { body: { report_id: rid, mode: 'next', notes: notes.value.trim(), lang: r.lang === 'zh' ? 'zh' : 'en' } }).then(function (res) {
        var d = res && res.data;
        if (res.error || !d || d.error || !d.next) { var x = new Error((d && d.error) || 'ai-failed'); x.d = d; throw x; }
        var mine = me() || {};
        var nb = { at: new Date().toISOString(), by: mine.id || null, by_name: mine.name || '', source: d.next.source || null,
          items: (d.next.items || []).map(function (it, i) {
            var a = it.row ? st.ads.filter(function (x) { return x.id === it.row; })[0] : null;
            return { id: 'n' + Date.now().toString(36) + i, kind: it.kind, row: a ? a.id : null, ad: a ? adName(a.name) : '',
              ad_ids: a ? (a.ad_ids || []) : [], title: it.title, evidence: it.evidence, plan: it.plan, why: it.why, points: it.points || [], added: false };
          }) };
        return nbSave(rid, { next_batch: nb }).then(function () { return { ok: nb.items.length }; },
          function (err) { return { said: 'The suggestions were not saved. ' + said(err) + ' Write with AI again.' }; });
      }).catch(function (e) {
        return { said: e && e.message === 'ai-limit' ? aiLimit(e.d) : (AI_SAID[e && e.message] || said(e)) };
      }).then(function (out) {
        delete nbRun[rid];
        fileReport(out.ok ? 'report.ai_drafted' : 'report.ai_failed', 'Next batch · ' + (out.ok ? plural(out.ok, 'suggestion') : out.said), asked.r, asked.c);
        if (!here()) { nbKept[rid] = { out: out, before: before }; return; }
        nbTold(rid, out, before);
      });
    };
    if (nbRun[rid]) { wb.disabled = true; wb.innerHTML = AI_GLYPH + 'Writing'; }
    if (nbKept[rid]) { var kept = nbKept[rid]; delete nbKept[rid]; setTimeout(function () { nbTold(rid, kept.out, kept.before); }, 0); }
    paintLeft();
    wb.addEventListener('click', function () {
      var uses = 'This uses one of today\'s Next batch runs' + (lastLeft != null ? ' (' + lastLeft + ' left).' : '.');
      window.ADspaceConfirm.ask(items.length
        ? { title: 'Replace the suggestions?', body: uses + ' The new suggestions will replace those listed. Undo restores them.', go: 'Replace' }
        : { title: 'Write suggestions?', body: uses + ' The suggestions will be saved to the report.', go: 'Write' }, write);
    });
  }
  function nbTold(rid, out, before) {
    paintSteps(); paintNext();
    var m = st.host && st.host.querySelector('.rp-next [data-m="nb"]');
    if (!m) return;
    if (!out.ok) { say(m, out.said, 'err'); return; }
    undoBar('Written by AI. Read before adding.', m, function () {
      nbSave(rid, { next_batch: before }).then(function () { paintSteps(); paintNext(); })
        .catch(function (e) { say(m, said(e), 'err'); });
    });
  }

  // ---- The advertising report ------------------------------------------------------------
  /* An advertising report is the account's figures for the period, one row
     an ad and objective, and the team's words. The account's reach is typed,
     because it cannot be added up from the ads; impressions and spend are
     summed from the ads where nobody typed them. */
  var OBJECTIVES = [['leads', 'Leads', 'Leads'], ['messaging', 'Messaging', 'Messaging conversations'], ['sales', 'Sales', 'Purchases'],
                    ['traffic', 'Traffic', 'Link clicks'], ['engagement', 'Engagement', 'Engagements'],
                    ['awareness', 'Awareness', 'Reach'], ['app', 'App promotion', 'App installs']];
  var OBJ_WORD = {};
  OBJECTIVES.forEach(function (o) { OBJ_WORD[o[0]] = o[1]; });
  /* Platforms (2026-10-05): one Advertising Report holds Meta's ads and
     TikTok's. A row names its platform; a row that names none is Meta's. */
  var AD_PLATS = [['meta', 'Meta'], ['tiktok', 'TikTok']];
  function adPlat(a) { return a && a.platform === 'tiktok' ? 'tiktok' : 'meta'; }
  function adPlatWord(k) { return k === 'tiktok' ? 'TikTok' : 'Meta'; }
  /* Ad accounts (2026-11-17, Example Employment: two ad accounts, Step 1 holding the
     first one's figures alone). Each ad account's own reach, impressions
     and amount spent sit in `ads_totals.accounts`, by its Account ID with
     its name; with two accounts or more Step 1's impressions and amount
     spent are their sum, and its reach is each account's own, never added
     across accounts, since Meta counts a person once in each. */
  function acctIdsOf() {
    var t = (st.open || {}).ads_totals || {}, seen = {}, out = [];
    Object.keys(t.accounts || {}).concat(st.ads.filter(function (a) { return adPlat(a) === 'meta' && a.ad_account; })
      .map(function (a) { return String(a.ad_account); })).forEach(function (k) { if (!seen[k]) { seen[k] = true; out.push(k); } });
    return out;
  }
  function acctName(id) {
    var held = (((st.open || {}).ads_totals || {}).accounts || {})[id] || {};
    var linked = ((st.metaLinks || {}).ad_accounts || []).filter(function (a) { return String(a.id).replace(/^act_/, '') === String(id); })[0];
    return (linked && linked.name) || held.name || 'Ad account ending\u00a0' + String(id).slice(-4);
  }
  function acctSums(id) {
    var out = { spend: 0, impressions: 0, n: 0 };
    st.ads.forEach(function (a) {
      if (adPlat(a) !== 'meta' || (id != null && String(a.ad_account || '') !== String(id))) return;
      out.spend += Number(a.spend) || 0; out.impressions += Number(a.impressions) || 0; out.n++;
    });
    out.spend = Math.round(out.spend * 100) / 100;
    return out;
  }
  /* Step 1's top level from the accounts: impressions and spend added up,
     reach left to each account. */
  function withAccounts(t, accts) {
    var ids = Object.keys(accts || {});
    var out = Object.assign({}, t, { accounts: accts });
    if (ids.length < 2 && acctIdsOf().length < 2) return out;
    var im = null, sp = null;
    ids.forEach(function (k) {
      var a = accts[k] || {};
      if (a.impressions != null && a.impressions !== '') im = (im || 0) + Number(a.impressions);
      if (a.spend != null && a.spend !== '') sp = Math.round(((sp || 0) + Number(a.spend)) * 100) / 100;
    });
    out.impressions = im; out.spend = sp; out.reach = null;
    return out;
  }
  /* A report from before ad accounts were kept apart: Step 1's figures are
     the one account whose ads they cover, to the sen. */
  function legacyAccounts(t, ids, except) {
    var accts = Object.assign({}, t.accounts || {});
    if (Object.keys(accts).length || t.spend == null || t.spend === '' || ids.length < 2) return accts;
    var cand = ids.filter(function (k) { return k !== except; });
    var hit = cand.filter(function (k) { return Math.abs(acctSums(k).spend - Number(t.spend)) < 0.005; })[0] || (except && cand.length === 1 ? cand[0] : null);
    if (hit) accts[hit] = { name: acctName(hit), reach: t.reach == null || t.reach === '' ? null : Number(t.reach), impressions: t.impressions == null || t.impressions === '' ? null : Number(t.impressions), spend: Number(t.spend) };
    return accts;
  }
  /* The previous period as a published report gave it (2026-11-17): the
     version its client was shown, its account figures and each objective's
     spend and results, as sm_report_create_for reads them. */
  function prevOfSnap(snap) {
    var rep0 = snap.report || {}, pt = rep0.ads_totals || {}, ads = snap.ads || [];
    var nOf = function (v) { return v == null || v === '' || isNaN(Number(v)) ? null : Number(v); };
    var sum = function (list, k) { var n = null; list.forEach(function (a) { if (nOf(a[k]) !== null) n = (n || 0) + Number(a[k]); }); return n; };
    var cent = function (n) { return n === null ? null : Math.round(n * 100) / 100; };
    var meta = ads.filter(function (a) { return (a.platform || 'meta') === 'meta'; }), tk = ads.filter(function (a) { return a.platform === 'tiktok'; });
    var groups = {};
    meta.forEach(function (a) {
      var g = groups[a.objective] || (groups[a.objective] = { list: [] });
      g.list.push(a);
    });
    Object.keys(groups).forEach(function (k) {
      var typed = nOf(((pt.groups || {})[k] || {}).results);
      groups[k] = { results: typed !== null ? typed : sum(groups[k].list, 'results'), spend: cent(sum(groups[k].list, 'spend')) };
    });
    var out = { prev_start: String(rep0.period_start || '').slice(0, 10) || null, prev_end: String(rep0.period_end || '').slice(0, 10) || null,
      prev_reach: nOf(pt.reach),
      prev_impressions: nOf(pt.impressions) !== null ? nOf(pt.impressions) : sum(meta, 'impressions'),
      prev_spend: nOf(pt.spend) !== null ? nOf(pt.spend) : cent(sum(meta, 'spend')), prev_groups: groups };
    var pk = pt.tiktok || {};
    if (tk.length || [pk.reach, pk.impressions, pk.spend].some(function (x) { return nOf(x) !== null; })) {
      out.tiktok = { prev_reach: nOf(pk.reach), prev_impressions: nOf(pk.impressions) !== null ? nOf(pk.impressions) : sum(tk, 'impressions'),
        prev_spend: nOf(pk.spend) !== null ? nOf(pk.spend) : cent(sum(tk, 'spend')) };
    }
    return out;
  }
  /* `strict`: a read that failed rejects rather than answering none. */
  function prevOfReport(id, strict) {
    st.prevSnaps = st.prevSnaps || {};
    if (st.prevSnaps[id]) return Promise.resolve(st.prevSnaps[id]);
    return db.from('sm_report_versions').select('snapshot').eq('report_id', id).is('withdrawn_at', null)
      .order('version_no', { ascending: false }).limit(1).then(function (res) {
        if (res.error && strict) throw res.error;
        var row = (res.data || [])[0];
        if (res.error || !row || !row.snapshot) return null;
        return (st.prevSnaps[id] = prevOfSnap(row.snapshot));
      }).catch(function (e) { if (strict) throw e; return null; });
  }
  /* The published Advertising Reports of the client (and brand) that end
     before this one starts, newest first. */
  function loadPrevChoices(r, done) {
    if (st.prevChoices && st.prevChoices.id === r.id) { done(st.prevChoices.list); return; }
    var q = db.from('sm_reports').select('id, period_start, period_end, on_request').eq('client_id', r.client_id).eq('kind', 'ads')
      .lt('period_end', r.period_start).order('period_end', { ascending: false }).limit(60);
    q = r.brand_id ? q.eq('brand_id', r.brand_id) : q.is('brand_id', null);
    /* A read that failed is not kept, and never offers Typed figures alone
       as if nothing were published (audit 2026-11-24). */
    q.then(function (res) {
      if (res.error) throw res.error;
      var reps = res.data || [];
      if (!reps.length) return { reps: [], live: [] };
      return db.from('sm_report_versions').select('report_id').in('report_id', reps.map(function (x) { return x.id; })).is('withdrawn_at', null)
        .then(function (v) { if (v.error) throw v.error; return { reps: reps, live: (v.data || []).map(function (x) { return x.report_id; }) }; });
    }).then(function (got) {
      var list = got.reps.filter(function (x) { return got.live.indexOf(x.id) > -1; });
      st.prevChoices = { id: r.id, list: list, all: got.reps };
      if (st.open && st.open.id === r.id) done(list);
    }).catch(function () { if (st.open && st.open.id === r.id) done(null); });
  }
  function prevWordOf(id) {
    var x = ((st.prevChoices || {}).all || []).filter(function (y) { return y.id === id; })[0];
    return x ? periodWord(x.period_start, x.period_end) + (x.on_request ? ' · On request' : '') : '';
  }
  function adPlatsHeld() { return AD_PLATS.filter(function (p) { return st.ads.some(function (a) { return adPlat(a) === p[0]; }); }).map(function (p) { return p[0]; }); }
  function hasTikTok() { return st.ads.some(function (a) { return adPlat(a) === 'tiktok'; }) || !!((st.open || {}).ads_totals || {}).tiktok; }
  var RESULT_TYPES = ['Leads', 'Messaging conversations', 'Purchases', 'Link clicks', 'Landing page views', 'Engagements',
                      'Engagement', 'ThruPlays', 'Ad recall lift', 'Reach', 'Impressions', 'App installs'];
  var AGE_BANDS = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
  var RET = [['p25', '25%'], ['p50', '50%'], ['p75', '75%'], ['p95', '95%'], ['p100', '100%']];
  function money2(v) { return v == null || v === '' || isNaN(Number(v)) ? '—' : (window.ADspaceMoney.curOf(st.client) === 'SG' ? 'S$ ' : 'RM ') + Number(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function numIn(v) {
    var x = String(v == null ? '' : v).replace(/RM|MYR|SGD|S\$|%|,|\s/gi, '');
    return x === '' || x === '-' || isNaN(Number(x)) ? null : Number(x);
  }
  function playIn(v) {
    var x = String(v == null ? '' : v).trim();
    var m = /^(\d+):(\d{1,2})$/.exec(x);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    return numIn(x);
  }
  /* A figure is shown as it is read: a count with thousands separators, a
     percentage to one decimal, money in the client's currency (the user,
     2026-09-25). Each field is tidied when it is left and when it is filled;
     numIn reads all three shapes back, so nothing typed is lost. */
  function numOut(kind, x) {
    if (x === null) return '';
    if (kind === 'money') return money2(x);
    if (kind === 'pct') return (Math.round(x * 10) / 10).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
    return x.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  }
  function numFields(root) {
    Array.prototype.forEach.call(root.querySelectorAll('input[data-num]'), function (i) {
      var kind = i.getAttribute('data-num');
      var tidy = function () { var x = numIn(i.value); if (x !== null) i.value = numOut(kind, x); };
      tidy();
      if (!i.getAttribute('data-numw')) { i.setAttribute('data-numw', '1'); i.addEventListener('blur', tidy); }
    });
  }
  function playOut(v) { if (v == null || v === '') return ''; var s = Math.round(Number(v)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  /* Ads Manager's own key for a result reads as its word (js/smreport.js). */
  function adName(x) { var AN = window.ADspaceSmReport && window.ADspaceSmReport.adName; return AN ? AN(x) : (x || ''); }
  function resultWord(x) { var RW = window.ADspaceSmReport && window.ADspaceSmReport.resultWord; return RW ? RW(x) : (x || ''); }
  /* The row reads the short word the PDF prints: Leads, never Leads (form). */
  /* The PDF's own rule (ADspaceSmReport.cprOf), so the two never differ. */
  function adCpr(a) { return window.ADspaceSmReport.cprOf(a); }
  function adPer1000(a) { return window.ADspaceSmReport.perThousand(a); }
  function roasOf(a) { return window.ADspaceSmReport.roasOf(a); }
  function roasWord(r) { return window.ADspaceSmReport.roasWord(r); }
  /* Each objective's ads in the order the PDF ranks them (the user,
     2026-10-01): cheapest cost per result first, then those with no result
     by what they spent, most first; the paste order only breaks a tie. */
  function sortAds() {
    var ord = {}; OBJECTIVES.forEach(function (o, i) { ord[o[0]] = i; });
    var roasSales = {};
    st.ads.forEach(function (a) { if (a.objective === 'sales' && a.purchase_value != null && a.purchase_value !== '') roasSales[adPlat(a)] = true; });
    st.ads.sort(function (a, b) {
      var d = (adPlat(a) === 'tiktok') - (adPlat(b) === 'tiktok') || ord[a.objective] - ord[b.objective] || adErr(a) - adErr(b);
      if (d) return d;
      /* A Sales objective holding purchase values ranks by ROAS, highest
         first, as the PDF does (2026-10-25). */
      if (a.objective === 'sales' && roasSales[adPlat(a)]) {
        var ra = roasOf(a), rb = roasOf(b);
        if (ra === null && rb !== null) return 1;
        if (rb === null && ra !== null) return -1;
        if (ra !== null && rb !== null && ra !== rb) return rb - ra;
      }
      var ca = adCpr(a), cb = adCpr(b);
      if (ca === null && cb !== null) return 1;
      if (cb === null && ca !== null) return -1;
      if (ca !== null && cb !== null && ca !== cb) return ca - cb;
      if (ca === null && cb === null && Number(b.spend || 0) !== Number(a.spend || 0)) return Number(b.spend || 0) - Number(a.spend || 0);
      return a.position - b.position;
    });
  }

  /* The account's figures: typed where they cannot be added up, the rest
     summed from the ads; the previous period where this is not the first
     month, carried forward from the last advertising report. */
  function paintTotals() {
    var box = st.host.querySelector('.rp-totals');
    if (!box) return;
    var r = st.open, t = r.ads_totals || {};
    /* TikTok's figures are its own (`ads_totals.tiktok`): reach is never
       added across platforms, so Step 1 asks each platform for its own. The
       figures at the top level, the objectives' and the previous period's
       are Meta's, as every report before TikTok holds them. */
    var tk = hasTikTok(), tt = t.tiktok || {};
    var metaAds = st.ads.filter(function (a) { return adPlat(a) === 'meta'; });
    var tkAds = st.ads.filter(function (a) { return adPlat(a) === 'tiktok'; });
    var sumOf = function (list, f) { return list.reduce(function (s0, a) { return s0 + (Number(a[f]) || 0); }, 0); };
    var sumSpend = sumOf(metaAds, 'spend'), sumImpr = sumOf(metaAds, 'impressions');
    var objs = OBJECTIVES.filter(function (o) { return metaAds.some(function (a) { return a.objective === o[0]; }); });
    var on = function (w) { return tk ? w + ' · Meta' : w; };
    /* An objective's results as the PDF adds them from its ads, shown in its
       fields until a figure is typed (the user, 2026-10-02: Step 1 filled
       reach, impressions and spend and left these blank). Read live, so an
       edited or re-imported ad is in step; a mix of result types is named
       part by part, since the PDF adds them as one. */
    var SR = window.ADspaceSmReport;
    var objSum = function (k) {
      var by = {}, order = [], spent = 0;
      metaAds.forEach(function (a) {
        if (a.objective !== k) return;
        spent += Number(a.spend) || 0;
        var w = a.result_label && SR && SR.shortResult ? SR.shortResult(a.result_label) : 'Results';
        if (!(w in by)) { by[w] = 0; order.push(w); }
        by[w] += Number(a.results) || 0;
      });
      var parts = order.map(function (w) { return [w, by[w]]; });
      /* A part that counts nothing is left out of a mix (2026-11-18, the
         user: "What does it mean by 0 results"): an ad that spent and had no
         result reads no 0 Results; its spend stays in the amount. */
      var some = parts.filter(function (x) { return x[1]; });
      if (some.length && some.length < parts.length) parts = some;
      return {
        total: parts.reduce(function (n, x) { return n + x[1]; }, 0), spent: spent,
        type: parts.length === 1 ? parts[0][0] : 'Results',
        line: parts.length === 1 ? fmt(parts[0][1]) + ' from the ads' : parts.map(function (x) { return fmt(x[1]) + ' ' + x[0]; }).join(' + ')
      };
    };
    var ids = acctIdsOf(), multiAcct = ids.length > 1, accts = multiAcct ? legacyAccounts(t, ids) : {};
    var acctLine = function (a) {
      a = a || {};
      return fmt(a.reach) + ' reach · ' + fmt(a.impressions) + ' impressions · ' + money2(a.spend);
    };
    var fromWord = t.prev_from ? prevWordOf(t.prev_from) : '';
    if (t.prev_from && !(st.prevChoices && st.prevChoices.id === r.id) && !editable()) loadPrevChoices(r, function (list) { if (list) paintTotals(); });
    if (!editable()) {
      var now = multiAcct ? [['Total impressions', t.impressions != null ? fmt(t.impressions) : fmt(sumImpr) + ' (from the ads)'],
        ['Amount spent', t.spend != null ? money2(t.spend) : money2(sumSpend) + ' (from the ads)']] : [['Total reach', fmt(t.reach)], ['Total impressions', t.impressions != null ? fmt(t.impressions) : fmt(sumImpr) + ' (from the ads)'],
        ['Amount spent', t.spend != null ? money2(t.spend) : money2(sumSpend) + ' (from the ads)']];
      var byObj = objs.map(function (o) {
        var gg = (t.groups || {})[o[0]] || {}, sm = objSum(o[0]);
        /* A count alone, as the PDF prints it; only a mix names its parts. */
        var res = gg.results != null ? fmt(gg.results) : (sm.line.indexOf(' from the ads') > -1 ? fmt(sm.total) : sm.line);
        return [o[1], res + ' · ' + money2(sm.spent).replace(/ /g, '\u00a0')];
      });
      var before = r.first_month ? [['Comparison', 'First month of ads']] :
        [['Compared with', t.prev_from ? fromWord || 'Published report' : 'Typed figures'],
          ['Period', t.prev_start ? periodWord(t.prev_start, t.prev_end) : '—'], ['Reach', fmt(t.prev_reach)],
          ['Impressions', fmt(t.prev_impressions)], ['Amount spent', money2(t.prev_spend)]];
      var cards = [{ title: on('This period'), rows: now }];
      if (multiAcct) cards.push({ title: on('By ad account'), rows: ids.map(function (id) { return [acctName(id), accts[id] ? acctLine(accts[id]) : 'Not entered']; }) });
      cards.push({ title: on('Results by objective'), rows: byObj }, { title: on('Previous period'), rows: before });
      if (tk) {
        cards.push({ title: 'This period · TikTok', rows: [['Total reach', fmt(tt.reach)],
          ['Total impressions', tt.impressions != null ? fmt(tt.impressions) : fmt(sumOf(tkAds, 'impressions')) + ' (from the ads)'],
          ['Amount spent', tt.spend != null ? money2(tt.spend) : money2(sumOf(tkAds, 'spend')) + ' (from the ads)']] });
        if (!r.first_month) cards.push({ title: 'Previous period · TikTok', rows: [['Reach', fmt(tt.prev_reach)], ['Impressions', fmt(tt.prev_impressions)], ['Amount spent', money2(tt.prev_spend)]] });
      }
      box.innerHTML = factsCard(cards);
      return;
    }
    box.innerHTML = '<section class="panel rp-form">' +
      '<label class="tickline"><input type="checkbox" id="rpFirst"> First month of ads, with no comparison</label>' +
      (multiAcct ? ids.map(function (id, i) {
        var su = acctSums(id);
        return '<section class="fsec rp-acct" data-acct="' + esc(id) + '"><h4 class="fsec-h">' + esc(on('This period') + ' · ' + acctName(id)) + '</h4>' +
          '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpAR' + i + '">Reach</label><input class="input" id="rpAR' + i + '" data-ak="reach" data-num="int" type="text" inputmode="numeric"></div>' +
          '<div><label class="field-label" for="rpAI' + i + '">Impressions</label><input class="input" id="rpAI' + i + '" data-ak="impressions" data-num="int" type="text" inputmode="numeric" placeholder="' + esc(fmt(su.impressions)) + ' from the ads"></div>' +
          '<div><label class="field-label" for="rpAS' + i + '">Amount spent</label><input class="input" id="rpAS' + i + '" data-ak="spend" data-num="money" type="text" inputmode="decimal" placeholder="' + esc(money2(su.spend)) + ' from the ads"></div></div></section>';
      }).join('') +
      '<section class="fsec"><h4 class="fsec-h">' + on('This period') + ' · All ad accounts</h4>' +
        '<div class="row fgrid"><div><span class="field-label" id="rpTSumImprL">Total impressions</span><div class="readfield" id="rpTSumImpr" aria-labelledby="rpTSumImprL"></div></div>' +
        '<div><span class="field-label" id="rpTSumSpendL">Amount spent</span><div class="readfield" id="rpTSumSpend" aria-labelledby="rpTSumSpendL"></div></div></div></section>' : '') +
      '<section class="fsec"' + (multiAcct ? ' hidden' : '') + '><h4 class="fsec-h">' + on('This period') + '</h4>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpTReach">Total reach</label><input class="input" id="rpTReach" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpTImpr">Total impressions</label><input class="input" id="rpTImpr" data-num="int" type="text" inputmode="numeric" placeholder="' + esc(fmt(sumImpr)) + ' from the ads"></div>' +
        '<div><label class="field-label" for="rpTSpend">Amount spent</label><input class="input" id="rpTSpend" data-num="money" type="text" inputmode="decimal" placeholder="' + esc(money2(sumSpend)) + ' from the ads"></div></div></section>' +
      (tk ? '<section class="fsec" id="rpTkSec"><h4 class="fsec-h">This period · TikTok</h4>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpKReach">Total reach</label><input class="input" id="rpKReach" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpKImpr">Total impressions</label><input class="input" id="rpKImpr" data-num="int" type="text" inputmode="numeric" placeholder="' + esc(fmt(sumOf(tkAds, 'impressions'))) + ' from the ads"></div>' +
        '<div><label class="field-label" for="rpKSpend">Amount spent</label><input class="input" id="rpKSpend" data-num="money" type="text" inputmode="decimal" placeholder="' + esc(money2(sumOf(tkAds, 'spend'))) + ' from the ads"></div></div></section>' : '') +
      '<section class="fsec" id="rpPrevSec"><h4 class="fsec-h">Previous period</h4>' +
        '<div class="row"><div><label class="field-label" for="rpPFrom">Compare with</label><select class="select" id="rpPFrom" data-nofind>' +
          '<option value="">Typed figures</option>' + (t.prev_from ? '<option value="' + esc(t.prev_from) + '">' + esc(fromWord || 'Published report') + '</option>' : '') +
        '</select></div></div>' +
        /* A published report's figures are read, never typed (2026-11-18,
           the user: what the client was sent is not touched; a correction
           is a new version of that report, published and sent). */
        '<div id="rpPFacts" hidden></div><div id="rpPFields">' +
        '<div class="row fgrid"><div><label class="field-label" for="rpPStart">Start</label><input class="input" id="rpPStart" type="date"></div>' +
        '<div><label class="field-label" for="rpPEnd">End</label><input class="input" id="rpPEnd" type="date"></div></div>' +
        /* With TikTok held each field names its platform, so the rows keep
           the form's own rhythm. */
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpPReach">' + (tk ? 'Meta reach' : 'Reach') + '</label><input class="input" id="rpPReach" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpPImpr">' + (tk ? 'Meta impressions' : 'Impressions') + '</label><input class="input" id="rpPImpr" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpPSpend">' + (tk ? 'Meta amount spent' : 'Amount spent') + '</label><input class="input" id="rpPSpend" data-num="money" type="text" inputmode="decimal"></div></div>' +
        (tk ? '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpKPReach">TikTok reach</label><input class="input" id="rpKPReach" data-num="int" type="text" inputmode="numeric"></div>' +
          '<div><label class="field-label" for="rpKPImpr">TikTok impressions</label><input class="input" id="rpKPImpr" data-num="int" type="text" inputmode="numeric"></div>' +
          '<div><label class="field-label" for="rpKPSpend">TikTok amount spent</label><input class="input" id="rpKPSpend" data-num="money" type="text" inputmode="decimal"></div></div>' : '') +
        '</div>' +
      '</section>' +
      (objs.length ? '<details class="fmore" data-none="Added up from the ads" data-some="Typed for some objectives"><summary>' + on('Results by objective') + '</summary>' +
        objs.map(function (o) {
          var sm = objSum(o[0]);
          return '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpGR_' + o[0] + '">' + esc(o[1]) + ' results</label>' +
            '<input class="input" id="rpGR_' + o[0] + '" data-gres="' + o[0] + '" data-num="int" type="text" inputmode="numeric" placeholder="' + esc(sm.line) + '"></div>' +
            '<div><label class="field-label" for="rpGL_' + o[0] + '">Result type</label><input class="input" id="rpGL_' + o[0] + '" data-glab="' + o[0] + '" type="text" list="rpResultTypes" placeholder="' + esc(sm.type) + '"></div>' +
            /* What the objective spent, added up from its ads, as the PDF's
               table prints it beside the results (the user, 2026-10-02). */
            '<div><span class="field-label" id="rpGS_' + o[0] + 'L">Amount spent</span><div class="readfield" id="rpGS_' + o[0] + '" aria-labelledby="rpGS_' + o[0] + 'L">' + esc(money2(sm.spent)) + '</div></div></div>';
        }).join('') + '</details>' : '') +
      '<datalist id="rpResultTypes">' + RESULT_TYPES.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' +
      '<div class="rp-stepfoot"><button class="btn btn-primary" type="button" data-a="savenext">' + esc(nextWord()) + '</button>' +
        '<button class="btn" type="button" data-a="savetotals">Save</button><div class="msg" data-m="totals"></div></div></section>';
    var v = function (id, x) { $(id).value = x == null ? '' : x; };
    $('rpFirst').checked = !!r.first_month;
    v('rpTReach', t.reach); v('rpTImpr', t.impressions); v('rpTSpend', t.spend);
    v('rpPStart', t.prev_start); v('rpPEnd', t.prev_end); v('rpPReach', t.prev_reach); v('rpPImpr', t.prev_impressions); v('rpPSpend', t.prev_spend);
    if (tk) { v('rpKReach', tt.reach); v('rpKImpr', tt.impressions); v('rpKSpend', tt.spend); v('rpKPReach', tt.prev_reach); v('rpKPImpr', tt.prev_impressions); v('rpKPSpend', tt.prev_spend); }
    objs.forEach(function (o) {
      var gg = (t.groups || {})[o[0]] || {};
      v('rpGR_' + o[0], gg.results); v('rpGL_' + o[0], gg.label);
    });
    var acctBoxes = Array.prototype.slice.call(box.querySelectorAll('.rp-acct'));
    acctBoxes.forEach(function (sec) {
      var a = accts[sec.getAttribute('data-acct')] || {};
      Array.prototype.forEach.call(sec.querySelectorAll('[data-ak]'), function (i) { var k = i.getAttribute('data-ak'); i.value = a[k] == null ? '' : a[k]; });
    });
    numFields(box);
    /* With several ad accounts Step 1's impressions and amount spent are
       theirs added up, read as they are typed. */
    var readAccts = function () {
      var out = {}, bad = null;
      acctBoxes.forEach(function (sec) {
        var id = sec.getAttribute('data-acct'), a = { name: acctName(id) }, any = false;
        Array.prototype.forEach.call(sec.querySelectorAll('[data-ak]'), function (i) {
          var raw = i.value.trim();
          if (!raw) { a[i.getAttribute('data-ak')] = null; return; }
          var n = numIn(raw);
          if (n === null || n < 0) { bad = bad || i; return; }
          a[i.getAttribute('data-ak')] = n; any = true;
        });
        if (any) out[id] = a;
      });
      return { accts: out, bad: bad };
    };
    var paintSums = function () {
      if (!multiAcct) return;
      var nt = withAccounts({}, readAccts().accts);
      $('rpTSumImpr').textContent = fmt(nt.impressions); $('rpTSumSpend').textContent = money2(nt.spend);
    };
    acctBoxes.forEach(function (sec) { sec.addEventListener('input', paintSums); });
    paintSums();
    /* The previous period from a published report (2026-11-17, Example Employment): the
       figures it was shown with, filled in; typing over one makes them
       typed figures. */
    var from = t.prev_from || null, fromGroups = t.prev_groups || null, filling = false, typed = !!t.prev_typed;
    var pick = $('rpPFrom'), m = st.host && st.host.querySelector('[data-m="totals"]');
    pick.value = from || '';
    /* Chosen from a published report, its figures stand as read; typed
       figures are the fields. */
    var held = function (pv) {
      var on = !!from;
      $('rpPFields').hidden = on; $('rpPFacts').hidden = !on;
      if (!on) return;
      var f = pv || { prev_start: $('rpPStart').value, prev_end: $('rpPEnd').value, prev_reach: numIn($('rpPReach').value),
                      prev_impressions: numIn($('rpPImpr').value), prev_spend: numIn($('rpPSpend').value), tiktok: null };
      /* Laid as the fields they stand in for, each a value read at the
         field's height (as This period · All ad accounts reads). */
      var cell = function (k, val) { return '<div><span class="field-label">' + esc(k) + '</span><div class="readfield">' + esc(val) + '</div></div>'; };
      var pk = f.tiktok || (tk ? { prev_reach: numIn($('rpKPReach').value), prev_impressions: numIn($('rpKPImpr').value), prev_spend: numIn($('rpKPSpend').value) } : null);
      $('rpPFacts').innerHTML = '<div class="row">' + cell('Period', f.prev_start ? periodWord(f.prev_start, f.prev_end) : '\u2014') + '</div>' +
        '<div class="row fgrid-3 fgrid">' + cell(tk ? 'Meta reach' : 'Reach', fmt(f.prev_reach)) + cell(tk ? 'Meta impressions' : 'Impressions', fmt(f.prev_impressions)) +
          cell(tk ? 'Meta amount spent' : 'Amount spent', money2(f.prev_spend)) + '</div>' +
        (tk && pk ? '<div class="row fgrid-3 fgrid">' + cell('TikTok reach', fmt(pk.prev_reach)) + cell('TikTok impressions', fmt(pk.prev_impressions)) +
          cell('TikTok amount spent', money2(pk.prev_spend)) + '</div>' : '');
    };
    loadPrevChoices(r, function (list) {
      if (!pick.isConnected) return;
      if (!list) { say(m, 'The published reports could not be read. Refresh the page to choose one.', 'err'); return; }
      /* Typed figures only where no published report ends before this one
         (or the report already holds typed ones, kept until changed). */
      pick.innerHTML = (list.length && !typed ? '' : '<option value="">Typed figures</option>') + list.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(prevWordOf(x.id)) + '</option>';
      }).join('') + (from && !list.some(function (x) { return x.id === from; }) ? '<option value="' + esc(from) + '">' + esc(fromWord || 'Published report') + '</option>' : '');
      pick.value = from || '';
      if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint(pick);
    });
    pick.addEventListener('change', function () {
      var id = pick.value;
      if (!id) { from = null; typed = true; held(); return; }
      pick.disabled = true;
      prevOfReport(id).then(function (pv) {
        pick.disabled = false;
        if (!pv) { pick.value = from || ''; say(m, 'That report could not be read. Try again.', 'err'); return; }
        filling = true;
        v('rpPStart', pv.prev_start); v('rpPEnd', pv.prev_end); v('rpPReach', pv.prev_reach); v('rpPImpr', pv.prev_impressions); v('rpPSpend', pv.prev_spend);
        if (tk) { var pk = pv.tiktok || {}; v('rpKPReach', pk.prev_reach); v('rpKPImpr', pk.prev_impressions); v('rpKPSpend', pk.prev_spend); }
        numFields(box);
        filling = false;
        from = id; fromGroups = pv.prev_groups; typed = false;
        held(pv);
        say(m, '');
      });
    });
    held();
    var showPrev = function () { $('rpPrevSec').hidden = $('rpFirst').checked; };
    $('rpFirst').onchange = showPrev; showPrev();
    if (window.ADspaceForm) window.ADspaceForm.scan(box);
    var m = box.querySelector('[data-m="totals"]');
    var saveTotals = function (btn, then) {
      var out = {}, bad = null;
      (multiAcct ? [] : [['reach', 'rpTReach'], ['impressions', 'rpTImpr'], ['spend', 'rpTSpend']]).concat([['prev_reach', 'rpPReach'], ['prev_impressions', 'rpPImpr'], ['prev_spend', 'rpPSpend']]).forEach(function (f) {
        var raw = $(f[1]).value.trim();
        if (!raw) return;
        var n = numIn(raw);
        if (n === null || n < 0) { bad = bad || $(f[1]); return; }
        out[f[0]] = n;
      });
      var kt = {};
      if (tk) [['reach', 'rpKReach'], ['impressions', 'rpKImpr'], ['spend', 'rpKSpend'], ['prev_reach', 'rpKPReach'], ['prev_impressions', 'rpKPImpr'], ['prev_spend', 'rpKPSpend']].forEach(function (f) {
        var raw = $(f[1]).value.trim();
        if (!raw) return;
        var n = numIn(raw);
        if (n === null || n < 0) { bad = bad || $(f[1]); return; }
        kt[f[0]] = n;
      });
      var ra = multiAcct ? readAccts() : null;
      bad = bad || (ra && ra.bad);
      if (bad) { say(m, 'Enter numbers for the figures.', 'err'); bad.focus(); return; }
      if (Object.keys(kt).length) out.tiktok = kt;
      if (ra) out = withAccounts(out, ra.accts);
      else if (t.accounts) out.accounts = t.accounts;
      if ($('rpPStart').value) out.prev_start = $('rpPStart').value;
      if ($('rpPEnd').value) out.prev_end = $('rpPEnd').value;
      if (out.prev_start && out.prev_end && out.prev_end < out.prev_start) { say(m, 'The previous period must end on or after the day it starts.', 'err'); return; }
      if (from) out.prev_from = from;
      else if (typed) out.prev_typed = true;
      if (from ? fromGroups : t.prev_groups) out.prev_groups = from ? fromGroups : t.prev_groups;
      var groups = {};
      Array.prototype.forEach.call(box.querySelectorAll('[data-gres]'), function (i) {
        var k = i.getAttribute('data-gres'), n = numIn(i.value), lab = $('rpGL_' + k).value.trim();
        if (n !== null || lab) groups[k] = { results: n, label: lab || null };
      });
      if (Object.keys(groups).length) out.groups = groups;
      btn.disabled = true;
      db.from('sm_reports').update({ ads_totals: out, first_month: $('rpFirst').checked }).eq('id', r.id).select('*').then(function (res) {
        btn.disabled = false;
        if (res.error || !(res.data || []).length) { say(m, said(res.error || 'The database refused the change.'), 'err'); return; }
        st.open = res.data[0];
        st.prevText = null; st.prevAsk = null;
        fileReport('report.saved', 'Figures');
        paintSteps();
        if (then) { then(); return; }
        say(m, 'Saved.', 'ok');
      });
    };
    var sb = box.querySelector('[data-a="savetotals"]'), sn = box.querySelector('[data-a="savenext"]');
    sb.addEventListener('click', function () { saveTotals(sb); });
    sn.addEventListener('click', function () { saveTotals(sn, function () { goStep('ads'); }); });
  }

  /* Several ads at once (the user, 2026-10-01): Select puts a tick on every
     row and a bar over the list, which moves the ticked ads to another
     objective or removes them, each with its Undo. */
  function paintAds() {
    paintSteps();
    var box = st.host.querySelector('.rp-ads');
    if (!box) return;
    var ed = editable();
    /* A report run from more than one ad account names each ad's account
       under it, so a creative of one name in two accounts reads apart (the
       user, 2026-10-30). The PDF names none. */
    var accts = {};
    st.ads.forEach(function (a) { if (a.ad_account) accts[a.ad_account] = true; });
    var accWord = Object.keys(accts).length > 1 ? function (a) { return a.ad_account ? 'Ad account ending\u00a0' + String(a.ad_account).slice(-4) : ''; } : function () { return ''; };
    var picsBtn = st.host.querySelector('[data-a="metapics"]');
    if (picsBtn) picsBtn.hidden = !st.ads.some(function (a) { return (a.ad_ids || []).length; });
    var pickBtn = st.host.querySelector('[data-a="pickads"]');
    if (!ed || st.ads.length < 2) st.adPick = null;
    if (pickBtn) pickBtn.hidden = !ed || st.ads.length < 2 || !!st.adPick;
    moreLeaves(pickBtn);
    if (!st.ads.length) {
      UI.emptyLine(box, 'No ads.');
      return;
    }
    var pick = st.adPick;
    if (pick) Object.keys(pick).forEach(function (id) { if (!st.ads.some(function (a) { return a.id === id; })) delete pick[id]; });
    var tick = function (id, label, on) {
      return '<span class="rp-pick"><input class="trow-pick" type="checkbox"' + (id ? ' data-pick="' + esc(id) + '"' : ' data-pickall') +
        (on ? ' checked' : '') + ' aria-label="' + esc(label) + '"></span>';
    };
    var bar = pick ? '<div class="bulkbar rp-adbar">' +
      '<label class="tickline bulkbar-all"><input type="checkbox" id="rpAdAll"> <span id="rpAdCount"></span></label>' +
      '<span class="bulkbar-acts"><select class="select select-sm" id="rpAdMove" aria-label="Move to objective"><option value="">Move to objective</option>' +
        OBJECTIVES.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
      '<button class="btn btn-sm btn-danger" id="rpAdRemove" type="button">Remove</button></span>' +
      '<button class="btn btn-sm btn-quiet bulkbar-done" id="rpAdDone" type="button">Done</button></div>' : '';
    /* A table an objective; with both platforms, an objective a platform
       (Traffic · TikTok), as the PDF heads them. */
    var held = adPlatsHeld(), multi = held.length > 1;
    box.innerHTML = bar + (held.length ? held : ['meta']).map(function (pk) { return OBJECTIVES.map(function (o) {
      var ads = st.ads.filter(function (a) { return a.objective === o[0] && adPlat(a) === pk; });
      if (!ads.length) return '';
      var spend = ads.reduce(function (s0, a) { return s0 + (Number(a.spend) || 0); }, 0);
      /* A Sales objective's ROAS over the ads holding a purchase value. */
      var pvAds = o[0] === 'sales' ? ads.filter(function (a) { return a.purchase_value != null && a.purchase_value !== ''; }) : [];
      var gRoas = pvAds.length ? roasOf({ spend: pvAds.reduce(function (s0, a) { return s0 + (Number(a.spend) || 0); }, 0),
        purchase_value: pvAds.reduce(function (s0, a) { return s0 + (Number(a.purchase_value) || 0); }, 0) }) : null;
      return '<div class="rp-postgroup"><p class="rp-group">' + esc(o[1] + (multi ? ' · ' + adPlatWord(pk) : '')) +
        ' <span class="mute">' + ads.length + ' ad' + (ads.length === 1 ? '' : 's') + ' · ' + esc(money2(spend)) +
        (gRoas !== null ? ' · ROAS ' + esc(roasWord(gRoas)) : '') + '</span></p>' +
        '<div class="crm-table softpanel rp-ad-table' + (pick ? ' is-picking' : '') + '" data-obj="' + o[0] + '">' +
        '<div class="crm-head rp-ad-row">' + (pick ? tick(null, 'Select every ' + o[1] + ' ad', ads.every(function (a) { return pick[a.id]; })) : '') +
          '<span></span><span>Ad</span><span>Amount spent</span><span>Results</span><span>Cost per result</span><span></span></div>' +
        ads.map(function (a) {
          /* No result word on the row (the user, 2026-10-02): the objective
             heads the table, as in the PDF. */
          /* Each date holds its own spaces, so a narrow row wraps between
             the parts, never inside a date (2026-10-22, RPT-5). */
          var nb = function (d) { return dayWord(d).replace(/ /g, '\u00a0'); };
          var ar = a.objective === 'sales' ? roasOf(a) : null;
          var sub = [accWord(a), a.audience ? a.audience + ' audience' : '', a.starts_on ? nb(a.starts_on) + (a.ends_on ? ' to ' + nb(a.ends_on) : '') : '',
            ar !== null ? 'ROAS\u00a0' + roasWord(ar) : ''].filter(Boolean).join(' · ');
          var c = adCpr(a);
          return '<div class="crm-row rp-ad-row' + (pick && pick[a.id] ? ' is-picked' : '') + '" data-id="' + esc(a.id) + '">' +
            (pick ? tick(a.id, 'Select ' + a.name, !!pick[a.id]) : '') +
            '<span class="rp-thumb' + (a.thumb_data ? '' : ' is-empty') + '">' + thumbImg(a.thumb_data) + '</span>' +
            '<span class="rp-name"><span class="rp-line">' + (ed && !pick
              ? '<button class="rp-adname" type="button" data-a="editad" data-id="' + esc(a.id) + '">' + esc(adName(a.name)) + '</button>'
              : '<b>' + esc(adName(a.name)) + '</b>') + (adErr(a) ? '<span class="chip rp-aderr">Ad error</span>' : '') + '</span><small>' + esc(sub) + '</small>' + adIdsHtml(a) + '</span>' +
            '<span class="rp-num rp-spend">' + esc(money2(a.spend)) + '</span>' +
            '<span class="rp-num rp-res">' + esc(fmt(a.results)) + unit(Number(a.results) === 1 ? 'result' : 'results') + '</span>' +
            '<span class="rp-num rp-cpr">' + esc(c == null ? '—' : money2(c)) + (c == null ? '' : adPer1000(a) ? ' / 1,000' : unit('/ result')) + '</span>' +
            (!pick && (ed || (a.ad_ids || []).length) ? rowMenu(((a.ad_ids || []).length && adPlat(a) === 'meta' ? [['Open in Ads Manager', 1]] : [])
              .concat(ed ? [['Edit', 2], ['Duplicate', 2], [adErr(a) ? 'Clear ad error' : 'Mark ad error', 4], ['Remove', 6]] : [])) : '<span></span>') + '</div>';
        }).join('') + '</div></div>';
    }).join(''); }).join('');
    if (pick) { wirePick(box); return; }
    /* A row names how many Ad IDs it holds; the IDs open over it. */
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="adids"]'), function (c) {
      c.addEventListener('click', function (e) {
        e.stopPropagation();
        idsOpen(c, st.ads.filter(function (x) { return x.id === c.getAttribute('data-id'); })[0]);
      });
    });
    /* The commonest act on a row is on the row: its name opens Edit
       (2026-10-22, RPT-4). */
    Array.prototype.forEach.call(box.querySelectorAll('[data-a="editad"]'), function (n) {
      n.addEventListener('click', function () {
        var a = st.ads.filter(function (x) { return x.id === n.getAttribute('data-id'); })[0];
        if (a) adSheet(a, n);
      });
    });
    wireRows(box, function (id, act, btn) {
      var a = st.ads.filter(function (x) { return x.id === id; })[0];
      if (act === 'Open in Ads Manager') { window.open(adsManagerUrl(a), '_blank', 'noopener'); return; }
      if (!ed) return;
      if (act === 'Edit') adSheet(a, btn);
      if (act === 'Duplicate') adSheet(Object.assign({}, a, { id: null, objective: a.objective }), btn, true);
      if (act === 'Remove') removeAd(a);
      if (act === 'Mark ad error') markAdError(a);
      if (act === 'Clear ad error') setAdError(a, null);
    });
  }

  /* An ad error (2026-10-16; the user: a row such as RM 0.01 spent for 40
     results is a fault, not the cheapest ad): the team marks it with a
     reason. The ad stays on the report and in every total; the PDF leaves
     it out of the ranking, never marks it cheapest, and notes it under its
     table in neutral words. The reason is the team's alone. */
  function adErr(a) { return !!(a && String(a.ad_error || '').trim()); }
  function markAdError(a) {
    window.ADspaceConfirm.ask({ title: 'Mark ad error?', body: 'The ad will stay on the report and in every total. The PDF will leave it out of the ranking and note it under its table.', go: 'Mark ad error',
      field: { label: 'Reason', rows: 2, need: 'Enter a reason.', placeholder: 'Meta delivery error' } }, function (why) {
      setAdError(a, String(why || '').trim().slice(0, 200));
    });
  }
  function setAdError(a, why) {
    var was = a.ad_error || null;
    var m = st.host.querySelector('[data-m="head"]');
    db.from('sm_report_ads').update({ ad_error: why }).eq('id', a.id).select('id').then(function (res) {
      if (res.error || !(res.data || []).length) { say(m, said(res.error || 'Not saved. The database refused the request.'), 'err'); return; }
      a.ad_error = why;
      fileReport('report.saved', 'Ad · ' + adName(a.name) + ' · ' + (why ? 'Marked as ad error: ' + why : 'Ad error cleared'));
      sortAds(); paintAds();
      if (why) undoBar(adName(a.name) + ' marked as ad error.', st.host.querySelector('.rp-ads'), function () { setAdError(a, was); });
    }).catch(function (e) { say(m, said(e), 'err'); });
  }

  /* The team's reference to the ads a row was built from (the console's
     only; the PDF never prints it): a quiet control naming how many, which
     opens the IDs over the row (the user, 2026-10-01: eighteen-digit IDs in
     a line under every ad read as a mess). */
  function idsWord(ids) { return ids.length === 1 ? '1 Ad ID' : ids.length + ' Ad IDs'; }
  function adIdsHtml(a) {
    var ids = a.ad_ids || [];
    if (!ids.length) return '';
    return '<small class="rp-adref"><button class="linkbtn" type="button" data-a="adids" data-id="' + esc(a.id) +
      '" aria-haspopup="dialog" aria-expanded="false">' + esc(idsWord(ids)) + '</button></small>';
  }
  /* One card for every row and the Edit sheet, laid by the one copy of where
     a popover opens: each ID a copy control, Copy all where there are
     several (Ads Manager's search takes them comma separated), and Open in
     Ads Manager. */
  var idsPop = null, idsBtn = null;
  function idsShut(back) {
    if (!idsPop || idsPop.hidden) return;
    idsPop.hidden = true;
    if (idsBtn) { idsBtn.setAttribute('aria-expanded', 'false'); if (back) idsBtn.focus(); }
  }
  function idsOpen(btn, a) {
    var ids = (a && a.ad_ids) || [];
    if (!ids.length) return;
    if (idsPop && !idsPop.hidden && idsBtn === btn) { idsShut(); return; }
    if (!idsPop) {
      idsPop = document.createElement('div');
      idsPop.className = 'kmenu rp-idspop'; idsPop.id = 'rpIdsPop'; idsPop.hidden = true; idsPop.tabIndex = -1;
      idsPop.setAttribute('role', 'dialog'); idsPop.setAttribute('aria-labelledby', 'rpIdsTitle');
      document.body.appendChild(idsPop);
      idsPop.addEventListener('click', function (e) { e.stopPropagation(); });
      document.addEventListener('click', function () { idsShut(); });
      // It answers Escape before the sheet under it does.
      window.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && idsPop && !idsPop.hidden) { e.stopImmediatePropagation(); e.preventDefault(); idsShut(true); }
      }, true);
      if (window.ADspaceMenu) window.ADspaceMenu.onScroll(function () { idsShut(); });
    }
    if (idsBtn && idsBtn !== btn) idsBtn.setAttribute('aria-expanded', 'false');
    idsBtn = btn;
    idsPop.innerHTML = '<div class="popcard-head"><p class="rp-idspop-title" id="rpIdsTitle">' + esc(idsWord(ids)) + '</p>' +
      '<button class="iconbtn popcard-x" type="button" data-a="x" aria-label="Close">' + ICON.close + '</button></div>' +
      '<ul class="rp-idslist">' + ids.map(function (x) {
        return '<li><button class="serial-copy" type="button" data-id="' + esc(x) + '" aria-label="Copy Ad ID ' + esc(x) + '">' + esc(x) + '</button></li>';
      }).join('') + '</ul>' +
      '<div class="rp-idspop-acts">' +
        (ids.length > 1 ? '<button class="btn btn-sm" type="button" data-a="all">Copy all</button>' : '') +
        (adPlat(a) === 'meta' ? '<button class="btn btn-sm btn-icon" type="button" data-a="open">Open in Ads Manager ' + ICON.out + '</button>' : '') + '</div>';
    var copy = function (el, text) { if (window.ADspaceCopy) window.ADspaceCopy.to(el, text); };
    Array.prototype.forEach.call(idsPop.querySelectorAll('.serial-copy'), function (c) {
      c.onclick = function () { copy(c, c.getAttribute('data-id')); };
    });
    var all = idsPop.querySelector('[data-a="all"]');
    if (all) all.onclick = function () { copy(all, ids.join(',')); };
    var openBtn = idsPop.querySelector('[data-a="open"]');
    if (openBtn) openBtn.onclick = function () { window.open(adsManagerUrl(a), '_blank', 'noopener'); idsShut(); };
    idsPop.querySelector('[data-a="x"]').onclick = function () { idsShut(true); };
    idsPop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (window.ADspaceMenu) window.ADspaceMenu.pop(btn, idsPop, 'left');
    try { idsPop.focus({ preventScroll: true }); } catch (e) { idsPop.focus(); }
  }
  /* Ads Manager on these ads: the account where it is known, the ads chosen. */
  function adsManagerUrl(a) {
    var q = [];
    if (a.ad_account) q.push('act=' + encodeURIComponent(a.ad_account));
    q.push('selected_ad_ids=' + encodeURIComponent((a.ad_ids || []).join(',')));
    return 'https://adsmanager.facebook.com/adsmanager/manage/ads?' + q.join('&');
  }

  function wirePick(box) {
    var pick = st.adPick;
    var ids = function () { return Object.keys(pick).filter(function (k) { return pick[k]; }); };
    var count = function () {
      var n = ids().length, all = $('rpAdAll');
      $('rpAdCount').textContent = n + ' selected';
      all.checked = n === st.ads.length; all.indeterminate = n > 0 && n < st.ads.length;
      $('rpAdMove').disabled = !n; $('rpAdRemove').disabled = !n;
      Array.prototype.forEach.call(box.querySelectorAll('.rp-ad-table'), function (t) {
        var rows = t.querySelectorAll('[data-pick]'), on = t.querySelectorAll('[data-pick]:checked').length, g = t.querySelector('[data-pickall]');
        if (g) { g.checked = on === rows.length; g.indeterminate = on > 0 && on < rows.length; }
      });
    };
    Array.prototype.forEach.call(box.querySelectorAll('[data-pick]'), function (i) {
      i.addEventListener('change', function () {
        var id = i.getAttribute('data-pick');
        if (i.checked) pick[id] = true; else delete pick[id];
        i.closest('.rp-ad-row').classList.toggle('is-picked', i.checked);
        count();
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-pickall]'), function (g) {
      g.addEventListener('change', function () {
        /* The state is taken once: each row's change recounts the head tick,
           which read part-ticked after the first row and stopped the rest
           (2026-11-16, the user: the head ticked one ad). */
        var on = g.checked;
        Array.prototype.forEach.call(g.closest('.rp-ad-table').querySelectorAll('[data-pick]'), function (i) {
          if (i.checked !== on) { i.checked = on; i.dispatchEvent(new Event('change')); }
        });
      });
    });
    $('rpAdAll').addEventListener('change', function () {
      var on = $('rpAdAll').checked;
      st.ads.forEach(function (a) { if (on) pick[a.id] = true; else delete pick[a.id]; });
      paintAds();
    });
    $('rpAdDone').addEventListener('click', function () { st.adPick = null; paintAds(); });
    $('rpAdMove').addEventListener('change', function () {
      var to = $('rpAdMove').value, chosen = ids();
      if (!to || !chosen.length) return;
      var was = {};
      st.ads.forEach(function (a) { if (pick[a.id] && a.objective !== to) (was[a.objective] = was[a.objective] || []).push(a.id); });
      var moving = [].concat.apply([], Object.keys(was).map(function (k) { return was[k]; }));
      if (!moving.length) { $('rpAdMove').value = ''; return; }
      $('rpAdMove').disabled = true;
      setObjective(moving, to).then(function () {
        var word = OBJ_WORD[to] || to;
        st.adPick = {};
        paintAds(); paintTotals();
        undoBar(moving.length + ' ad' + (moving.length === 1 ? '' : 's') + ' moved to ' + word + '.', st.host.querySelector('.rp-ads'), function () {
          Object.keys(was).reduce(function (p0, k) { return p0.then(function () { return setObjective(was[k], k); }); }, Promise.resolve())
            .then(function () { paintAds(); paintTotals(); }).catch(function (e) { say(st.host.querySelector('[data-m="head"]'), said(e), 'err'); });
        });
      }).catch(function (e) { $('rpAdMove').disabled = false; say(st.host.querySelector('[data-m="head"]'), said(e), 'err'); });
    });
    $('rpAdRemove').addEventListener('click', function () {
      var chosen = st.ads.filter(function (a) { return pick[a.id]; });
      if (!chosen.length) return;
      var n = chosen.length;
      window.ADspaceConfirm.ask({ title: 'Remove ' + n + ' ad' + (n === 1 ? '' : 's') + '?', body: 'They will be removed from this report.', go: 'Remove', tone: 'danger' }, function () {
        db.from('sm_report_ads').delete().in('id', chosen.map(function (a) { return a.id; })).select('id').then(function (res) {
          var gone = (res.data || []).map(function (x) { return x.id; });
          if (res.error || !gone.length) { say(st.host.querySelector('[data-m="head"]'), said(res.error || 'Not removed. The database refused the request.'), 'err'); return; }
          var left = chosen.filter(function (a) { return gone.indexOf(a.id) > -1; });
          st.ads = st.ads.filter(function (a) { return gone.indexOf(a.id) < 0; });
          st.adPick = st.ads.length > 1 ? {} : null;
          paintAds(); paintTotals();
          undoBar(left.length + ' ad' + (left.length === 1 ? '' : 's') + ' removed.', st.host.querySelector('.rp-ads'), function () {
            db.from('sm_report_ads').insert(left).select('*').then(function (x) {
              if (x.error) { say(st.host.querySelector('[data-m="head"]'), said(x.error), 'err'); return; }
              st.ads = st.ads.concat(x.data || []); sortAds(); paintAds(); paintTotals();
            });
          });
        });
      });
    });
    count();
  }
  /* One objective for several ads; the answer names every ad it moved. */
  function setObjective(ids, to) {
    return db.from('sm_report_ads').update({ objective: to }).in('id', ids).select('id, objective').then(function (res) {
      if (res.error) throw res.error;
      var done = (res.data || []).map(function (x) { return x.id; });
      if (!done.length) throw new Error('Not moved. The database refused the request.');
      st.ads.forEach(function (a) { if (done.indexOf(a.id) > -1) a.objective = to; });
      sortAds();
    });
  }

  function removeAd(a) {
    db.from('sm_report_ads').delete().eq('id', a.id).select('id').then(function (res) {
      if (res.error || !(res.data || []).length) { say(st.host.querySelector('[data-m="head"]'), said(res.error || 'Not removed. The database refused the request.'), 'err'); return; }
      st.ads = st.ads.filter(function (x) { return x.id !== a.id; });
      paintAds(); paintTotals();
      undoBar(a.name + ' removed.', st.host.querySelector('.rp-ads'), function () {
        db.from('sm_report_ads').insert(a).select('*').then(function (x) {
          if (!x.error) { st.ads.push(x.data[0]); sortAds(); paintAds(); paintTotals(); }
        });
      });
    });
  }

  function adSheet(a, opener, copy) {
    var box = sheetShell('rpAdSheet', 'Ad',
      '<section class="fsec"><h4 class="fsec-h">Ad</h4>' +
        '<div class="row"><div><label class="field-label" for="rpAdPlat">Platform</label><select class="select" id="rpAdPlat" data-seg data-seg-value>' +
          AD_PLATS.map(function (p) { return '<option value="' + p[0] + '">' + esc(p[1]) + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAdName">Ad name</label><textarea class="input" id="rpAdName" aria-required="true" rows="1" data-oneline placeholder="As in Ads Manager"></textarea></div></div>' +
        '<div class="row fgrid"><div><label class="field-label" for="rpAdObj">Objective</label><select class="select" id="rpAdObj">' +
          OBJECTIVES.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="field-label" for="rpAdResult">Result type</label><input class="input" id="rpAdResult" type="text" list="rpAdResultTypes"></div></div>' +
        '<datalist id="rpAdResultTypes">' + RESULT_TYPES.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpAdAud">Audience</label><textarea class="input" id="rpAdAud" rows="1" data-oneline placeholder="Broad, Interest"></textarea></div>' +
        '<div><label class="field-label" for="rpAdStart">Starts</label><input class="input" id="rpAdStart" type="date"></div>' +
        '<div><label class="field-label" for="rpAdEnd">Ends</label><input class="input" id="rpAdEnd" type="date"></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAdThumb">Image</label>' +
          '<div class="rp-thumbfield"><span class="rp-thumb rp-thumb-lg" id="rpAdThumbShow"></span>' +
          '<input class="input" id="rpAdThumb" type="file" accept="image/*"><button class="btn btn-sm btn-quiet" type="button" id="rpAdThumbX">Remove</button></div></div></div></section>' +
      '<section class="fsec"><h4 class="fsec-h">Figures</h4>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpAdSpend">Amount spent</label><input class="input" id="rpAdSpend" data-num="money" type="text" inputmode="decimal"></div>' +
        '<div><label class="field-label" for="rpAdResults">Results</label><input class="input" id="rpAdResults" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpAdCtr">CTR (%)</label><input class="input" id="rpAdCtr" data-num="pct" type="text" inputmode="decimal"></div></div>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpAdReach">Reach</label><input class="input" id="rpAdReach" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpAdImpr">Impressions</label><input class="input" id="rpAdImpr" data-num="int" type="text" inputmode="numeric"></div>' +
        '<div><label class="field-label" for="rpAdCpr">Cost per result</label><input class="input" id="rpAdCpr" data-num="money" type="text" inputmode="decimal" placeholder="Worked out"></div></div>' +
        '<div class="row"><div><label class="field-label" for="rpAdBasis">Cost basis</label><select class="select" id="rpAdBasis" data-seg data-seg-value>' +
          '<option value="">Automatic</option><option value="result">Per result</option><option value="thousand">Per 1,000 reach</option></select></div></div>' +
        /* A Sales ad's purchase value, as Meta reports it (2026-10-25): its
           ROAS is worked out from it, never typed. */
        '<div class="row fgrid" id="rpAdPvRow" hidden><div><label class="field-label" for="rpAdPv">Purchase value</label><input class="input" id="rpAdPv" data-num="money" type="text" inputmode="decimal"></div>' +
        '<div><span class="field-label">ROAS</span><p class="readfield" id="rpAdRoas">Not set</p></div></div></section>' +
      '<section class="fsec"><h4 class="fsec-h">Results by age (%)</h4><div class="row fgrid-3 fgrid">' +
        AGE_BANDS.map(function (b) { return '<div><label class="field-label" for="rpAge_' + b.replace('+', 'p') + '">' + esc(b) + '</label><input class="input" id="rpAge_' + b.replace('+', 'p') + '" data-age="' + esc(b) + '" data-num="pct" type="text" inputmode="decimal"></div>'; }).join('') +
      '</div><p class="rp-agesum" id="rpAgeSum"></p></section>' +
      '<section class="fsec"><h4 class="fsec-h">Video</h4>' +
        '<div class="row fgrid-3 fgrid"><div><label class="field-label" for="rpAdHook">Hook rate (%)</label><input class="input" id="rpAdHook" data-num="pct" type="text" inputmode="decimal"></div>' +
        '<div><label class="field-label" for="rpAdHold">Hold rate (%)</label><input class="input" id="rpAdHold" data-num="pct" type="text" inputmode="decimal"></div>' +
        '<div><label class="field-label" for="rpAdPlay">Average play time</label><input class="input" id="rpAdPlay" type="text" placeholder="0:03"></div></div>' +
        '<details class="fmore" data-none="Plays at 25%, 50%, 75%, 95% and 100%"><summary>Audience retention</summary><div class="row fgrid-3 fgrid">' +
          RET.map(function (r0) { return '<div><label class="field-label" for="rpRet_' + r0[0] + '">Still watching at ' + r0[1] + ' (%)</label><input class="input" id="rpRet_' + r0[0] + '" data-ret="' + r0[0] + '" data-num="pct" type="text" inputmode="decimal"></div>'; }).join('') +
        '</div></details></section>' +
      '<section class="fsec"><h4 class="fsec-h">Remarks</h4><div class="row"><div><label class="field-label" for="rpAdRemark">Remarks on this ad</label><textarea class="input" id="rpAdRemark" rows="2"></textarea></div></div></section>',
      FOOT('Save') + '<span class="rp-adfoot" id="rpAdRef" hidden></span>');
    box.querySelector('h3').textContent = a && !copy ? 'Edit ad' : 'Add ad';
    var v = function (id, x) { $(id).value = x == null ? '' : x; };
    a = a || {};
    v('rpAdName', a.name); $('rpAdObj').value = a.objective || st.lastObj || 'leads';
    $('rpAdPlat').value = a.platform || st.lastPlat || 'meta';
    v('rpAdResult', resultWord(a.result_label)); v('rpAdAud', a.audience);
    v('rpAdStart', a.starts_on || (a.id || copy ? null : st.open.period_start)); v('rpAdEnd', a.ends_on || (a.id || copy ? null : st.open.period_end));
    v('rpAdSpend', a.spend); v('rpAdResults', a.results); v('rpAdCtr', a.ctr); v('rpAdReach', a.reach); v('rpAdImpr', a.impressions);
    v('rpAdCpr', a.cpr); $('rpAdBasis').value = a.cpr_basis || '';
    v('rpAdPv', a.purchase_value);
    AGE_BANDS.forEach(function (b) { v('rpAge_' + b.replace('+', 'p'), (a.age || {})[b]); });
    v('rpAdHook', a.hook_rate); v('rpAdHold', a.hold_rate); $('rpAdPlay').value = playOut(a.avg_play);
    RET.forEach(function (r0) { v('rpRet_' + r0[0], (a.retention || {})[r0[0]]); });
    v('rpAdRemark', a.remark);
    /* The Ad IDs sit in the foot, left of Cancel and Save, the same control
       as the row's; a copy is a new ad and carries none. */
    var ref = $('rpAdRef'), held = a.id && !copy ? a : null;
    ref.innerHTML = held ? adIdsHtml(held) : '';
    ref.hidden = !ref.innerHTML;
    var refBtn = ref.querySelector('[data-a="adids"]');
    if (refBtn) refBtn.onclick = function (e) { e.stopPropagation(); idsOpen(refBtn, held); };
    numFields(box);
    /* The age split is a share of the results, so it adds up to 100%. The
       running total says so while it is typed. */
    var ageTotal = function () {
      var any = false, sum = 0;
      Array.prototype.forEach.call(box.querySelectorAll('[data-age]'), function (i) {
        var x = numIn(i.value); if (x !== null) { any = true; sum += x; }
      });
      return any ? Math.round(sum * 10) / 10 : null;
    };
    var paintAge = function () {
      var t = ageTotal(), el = $('rpAgeSum');
      el.textContent = t === null ? 'Adds up to 100%.' : 'Total ' + numOut('pct', t) + (Math.abs(t - 100) <= 0.5 ? '' : ', should be 100%');
      el.classList.toggle('is-warn', t !== null && Math.abs(t - 100) > 0.5);
    };
    Array.prototype.forEach.call(box.querySelectorAll('[data-age]'), function (i) { i.oninput = paintAge; });
    paintAge();
    var fillResult = function () {
      if ($('rpAdResult').value.trim()) return;
      var o = OBJECTIVES.filter(function (x) { return x[0] === $('rpAdObj').value; })[0];
      $('rpAdResult').placeholder = o ? o[2] : '';
    };
    var paintRoas = function () {
      var sales = $('rpAdObj').value === 'sales';
      $('rpAdPvRow').hidden = !sales;
      var r = roasOf({ spend: numIn($('rpAdSpend').value), purchase_value: numIn($('rpAdPv').value) });
      $('rpAdRoas').textContent = r === null ? 'Not set' : roasWord(r);
    };
    $('rpAdObj').onchange = function () { fillResult(); paintRoas(); }; fillResult(); paintRoas();
    $('rpAdPv').addEventListener('input', paintRoas); $('rpAdSpend').addEventListener('input', paintRoas);
    var thumb = a.thumb_data || null;
    var showThumb = function () { $('rpAdThumbShow').innerHTML = thumbImg(thumb); $('rpAdThumbX').hidden = !thumb; };
    $('rpAdThumb').value = ''; showThumb();
    var sm = box.querySelector('[data-m="sheet"]'); say(sm, '');
    $('rpAdThumb').onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      shrink(f).then(function (d) { thumb = d; showThumb(); say(sm, ''); }, function (e) { say(sm, e.message, 'err'); });
    };
    $('rpAdThumbX').onclick = function () { thumb = null; $('rpAdThumb').value = ''; showThumb(); };
    if (window.ADspaceForm) {
      box.querySelectorAll('details.fmore').forEach(function (d) { window.ADspaceForm.refresh(d); });
      window.ADspaceForm.paint($('rpAdBasis'));
      window.ADspaceForm.paint($('rpAdPlat'));
    }
    var go = box.querySelector('[data-a="go"]');
    go.onclick = function () {
      var name = $('rpAdName').value.trim();
      if (!name) { say(sm, 'Enter the ad name.', 'err'); $('rpAdName').focus(); return; }
      var bad = null;
      var n = function (id, whole) {
        var raw = $(id).value.trim(); if (!raw) return null;
        var x = numIn(raw);
        if (x === null || x < 0 || (whole && x !== Math.round(x))) { bad = bad || $(id); return null; }
        return x;
      };
      var row = {
        name: name, platform: $('rpAdPlat').value === 'tiktok' ? 'tiktok' : 'meta', objective: $('rpAdObj').value, result_label: $('rpAdResult').value.trim() || null,
        audience: $('rpAdAud').value.trim() || null, starts_on: $('rpAdStart').value || null, ends_on: $('rpAdEnd').value || null,
        spend: n('rpAdSpend'), results: n('rpAdResults', true), ctr: n('rpAdCtr'), reach: n('rpAdReach', true), impressions: n('rpAdImpr', true),
        cpr: n('rpAdCpr'), cpr_basis: $('rpAdBasis').value || null,
        purchase_value: $('rpAdObj').value === 'sales' ? n('rpAdPv') : null,
        hook_rate: n('rpAdHook'), hold_rate: n('rpAdHold'), thumb_data: thumb || null, remark: $('rpAdRemark').value.trim() || null,
        age: {}, retention: {}
      };
      var play = $('rpAdPlay').value.trim();
      row.avg_play = play ? playIn(play) : null;
      if (play && row.avg_play === null) bad = bad || $('rpAdPlay');
      Array.prototype.forEach.call(box.querySelectorAll('[data-age]'), function (i) { var x = n(i.id); if (x !== null) row.age[i.getAttribute('data-age')] = x; });
      Array.prototype.forEach.call(box.querySelectorAll('[data-ret]'), function (i) { var x = n(i.id); if (x !== null) row.retention[i.getAttribute('data-ret')] = x; });
      if (bad) { say(sm, 'Enter numbers for the figures, and whole numbers for results, reach and impressions.', 'err'); if (window.ADspaceForm && window.ADspaceForm.reveal) window.ADspaceForm.reveal(bad); bad.focus(); return; }
      var ageT = ageTotal();
      if (ageT !== null && Math.abs(ageT - 100) > 0.5) {
        say(sm, 'The age split must add up to 100%. It comes to ' + numOut('pct', ageT) + '.', 'err');
        box.querySelector('[data-age]').focus(); return;
      }
      if (row.starts_on && row.ends_on && row.ends_on < row.starts_on) { say(sm, 'The ad must end on or after the day it starts.', 'err'); return; }
      go.disabled = true;
      var editing = a.id && !copy;
      keepThumb(row.thumb_data).then(function (key) {
        row.thumb_data = key;
        return editing ? db.from('sm_report_ads').update(row).eq('id', a.id).select('*')
                       : db.from('sm_report_ads').insert(Object.assign({ report_id: st.open.id, position: st.ads.length + 1 }, row)).select('*');
      }).catch(function (e) { go.disabled = false; say(sm, e.message, 'err'); return null; }).then(function (res) {
        if (!res) return;
        go.disabled = false;
        if (res.error || !(res.data || []).length) { say(sm, said(res.error || 'The database refused the change.'), 'err'); return; }
        var saved = res.data[0];
        if (editing) st.ads = st.ads.map(function (x) { return x.id === a.id ? saved : x; });
        else st.ads.push(saved);
        fileReport('report.saved', (editing ? 'Ad edited: ' : 'Ad added: ') + (SM() && SM().adName ? SM().adName(saved.name || '') : (saved.name || '')));
        st.lastObj = row.objective; st.lastPlat = row.platform;
        sortAds();
        window.ADspaceSheet.clean(); window.ADspaceSheet.close();
        paintAds(); paintTotals();
        /* One image a creative (the user, 2026-10-01): an image added or
           changed here goes on the creative's other rows too, the other
           objectives it ran under. */
        if ((saved.thumb_data || null) !== (a.thumb_data || null) && saved.thumb_data) {
          var sibs = st.ads.filter(function (x) { return x.id !== saved.id && adName(x.name) === adName(saved.name) && x.thumb_data !== saved.thumb_data; });
          if (!sibs.length) return;
          db.from('sm_report_ads').update({ thumb_data: saved.thumb_data }).in('id', sibs.map(function (x) { return x.id; })).select('id').then(function (r2) {
            var done = (r2.data || []).map(function (x) { return x.id; });
            st.ads.forEach(function (x) { if (done.indexOf(x.id) > -1) x.thumb_data = saved.thumb_data; });
            paintAds();
          });
        }
      });
    };
    window.ADspaceSheet.show(box, { opener: opener });
  }

  /* Rows from an Ads Manager export, with its own header row. A breakdown
     by age comes in as one row an ad and band; those rows are gathered into
     one ad, its age split taken from its results (or its impressions where
     it has none), and its figures added up. Video plays are turned into the
     hook rate, the hold rate and the retention curve; a rate Ads Manager
     sends itself (a custom Hook rate column) is kept, weighted by
     impressions across the rows, so it reads as it does there.
     The dates an ad ran (the user, 2026-10-01): an export by day (or week)
     gives the first and last day the ad delivered, and its reach is left to
     be typed, since a daily reach counts a person again each day. Otherwise
     the ad's own Starts and Ends, held inside the report's period; an ad
     still running reads to the period's last day. Reporting starts and ends
     only repeat the range that was exported, so they are the last resort. */
  /* TikTok Ads Manager's own words sit beside Meta's (2026-10-05, provisional
     until the team's first TikTok export is read): an ad group is the ad set,
     Cost the amount spent, 2-second views the opening that stopped a viewer
     (the hook, over impressions) and 6-second views the ones that stayed
     (the hold, over 2-second views). */
  var AD_HEAD = [
    [/^(ad name|ad|name)$/, 'name'], [/^(ad set name|ad set|ad group name|ad group|audience)$/, 'audience'], [/^(objective|campaign objective|advertising objective)$/, 'objective'],
    [/^(account name|ad account name|ad account|advertiser name)$/, 'account'], [/^ad id$/, 'ad_id'], [/^(account id|ad account id|advertiser id)$/, 'account_id'],
    [/^(result type|result indicator|results? type|optimi[sz]ation event)$/, 'result_label'], [/^results?$/, 'results'], [/^conversions$/, 'conversions'],
    [/^reach$/, 'reach'], [/^impressions$/, 'impressions'], [/^(amount spent|cost$|total cost$|spend$)/, 'spend'],
    [/^ctr/, 'ctr'], [/^cost per results?/, 'cpr'], [/^cost per conversion$/, 'cpc_conv'],
    [/^(clicks \((destination|all)\)|clicks|link clicks)$/, 'clicks'], [/^campaign name$/, 'campaign'],
    [/^reporting starts$/, 'rep_start'], [/^reporting ends$/, 'rep_end'], [/^(day|week|month|date|by day)$/, 'day'],
    [/^(starts?|start date|start time)$/, 'starts_on'], [/^(ends?|end date|end time|stop time)$/, 'ends_on'],
    [/^age$/, 'age'],
    [/^(3-second video plays|video plays at 3 ?s(econds)?|3-second plays|2-second video views)$/, 'plays3'], [/^(thruplays|6-second video views)$/, 'thruplays'], [/^video (plays|views)$/, 'plays'],
    [/^video (plays|views) at 25%/, 'v25'], [/^video (plays|views) at 50%/, 'v50'], [/^video (plays|views) at 75%/, 'v75'], [/^video plays at 95%/, 'v95'], [/^video (plays|views) at 100%/, 'v100'],
    [/^(video average play time|average play time per video view)/, 'avg_play'], [/^(hook rate|thumb ?stop)/, 'hook_rate'], [/^hold rate/, 'hold_rate'],
    /* A Sales ad's purchase value (2026-10-25): Ads Manager's conversion
       value of its purchases, added up across copies and days. */
    [/^(website |meta |on-facebook |in-app )?purchases? (conversion )?value$/, 'purchase_value']
  ];
  /* Headers only TikTok's export carries, so a paste names its platform. */
  var TIKTOK_HEAD = /^(ad group name|ad group|advertiser id|advertiser name|cost|2-second video views|6-second video views|average play time per video view|video views at \d+%|primary status|secondary status|campaign budget|cpc \(destination\)|clicks \(destination\)|ctr \(destination\)|goal-based budget increase|qualified conversion)$/;
  function objectiveOf(v) {
    var x = String(v || '').toLowerCase().replace(/^outcome_/, '').replace(/_/g, ' ').trim();
    if (!x) return null;
    if (/lead/.test(x)) return 'leads';
    if (/messag|conversation/.test(x)) return 'messaging';
    if (/sale|conversion|purchase|catalog/.test(x)) return 'sales';
    if (/traffic|link click/.test(x)) return 'traffic';
    if (/app/.test(x)) return 'app';
    if (/engage|video view|page like|communit|follow|profile visit/.test(x)) return 'engagement';
    if (/aware|reach|brand/.test(x)) return 'awareness';
    return null;
  }
  /* With no Objective column (an export without it), the result type names
     it: Reach and ad recall are awareness, a lead form leads, a link click
     traffic (2026-11-16, the user: Example Heights's reach ads were filed as
     Leads, the sheet's default). */
  function objectiveOfResult(v) {
    var x = String(v || '').toLowerCase().trim();
    if (!x || x === 'mixed') return null;
    if (/lead/.test(x)) return 'leads';
    if (/purchase|website|add to cart|checkout|conversion/.test(x)) return 'sales';
    if (/messag|conversation/.test(x)) return 'engagement';
    if (/reach|recall|impression|thruplay|video (play|view)/.test(x)) return 'awareness';
    if (/link click|landing page|profile|page visit/.test(x)) return 'traffic';
    if (/engag|interaction|like|follow/.test(x)) return 'engagement';
    return null;
  }
  /* A date in the period's terms: before it starts reads as its first day,
     after it ends (or not ended) as its last. */
  function clip(d, lo, hi) { return !d ? d : (lo && d < lo ? lo : hi && d > hi ? hi : d); }
  function parseAdRows(text, period, fallbackObj) {
    period = period || {};
    var year = period.year || Number(ADspaceClock.today().slice(0, 4)), lo = period.start || null, hi = period.end || null;
    var lines = String(text || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    if (lines.length < 2) return { error: 'Paste a header row and at least one ad.' };
    var sep = lines[0].indexOf('\t') > -1 ? '\t' : ',';
    var head = lines[0].split(sep).map(function (h) {
      var k = h.trim().toLowerCase().replace(/^"|"$/g, '').replace(/\s+/g, ' ');
      var hit = AD_HEAD.filter(function (x) { return x[0].test(k); })[0];
      return hit ? hit[1] : null;
    });
    /* TikTok's campaign report (the user's export, 2026-10-10) names each
       row by its campaign alone: the campaign is the row's name where no ad
       is named; Results is TikTok's optimisation result, Conversions only
       where it has none; and its last row, Total of N results, is the
       account's own figures. */
    if (head.indexOf('name') < 0 && head.indexOf('campaign') > -1) head = head.map(function (k) { return k === 'campaign' ? 'name' : k; });
    if (head.indexOf('results') < 0) head = head.map(function (k) { return k === 'conversions' ? 'results' : k; });
    if (head.indexOf('cpr') < 0) head = head.map(function (k) { return k === 'cpc_conv' ? 'cpr' : k; });
    if (head.indexOf('name') < 0) return { error: 'The header row needs an Ad name column.' };
    var TOTAL_ROW = /^total of \d+ results?$/i;
    var byKey = {}, order = [], skipped = 0, daily = 0, accounts = {}, acctIds = {};
    var RW = window.ADspaceSmReport && window.ADspaceSmReport.resultWord, AN = window.ADspaceSmReport && window.ADspaceSmReport.adName;
    var hasAge = head.indexOf('age') > -1;
    var NUMS = ['results', 'reach', 'impressions', 'spend', 'purchase_value', 'plays3', 'thruplays', 'plays', 'v25', 'v50', 'v75', 'v95', 'v100'];
    var acc0 = function () { return { n: {}, w: {}, rows: [], count: 0, ctrw: 0 }; };
    /* One row's figures into an ad's tally. */
    var tally = function (a, raw) {
      a.count++;
      var im = numIn(raw.impressions), row = { hook_rate: numIn(raw.hook_rate), hold_rate: numIn(raw.hold_rate) };
      NUMS.forEach(function (k) { var x = numIn(raw[k]); row[k] = x; if (x !== null) a.n[k] = (a.n[k] || 0) + x; });
      a.rows.push(row);
      var c = numIn(raw.cpr); if (c !== null) a.n.cpr = c;
      var pl = playIn(raw.avg_play), pw = numIn(raw.plays) || numIn(raw.plays3) || im || 1;
      if (pl !== null) { a.n.avg_play = (a.n.avg_play || 0) + pl * pw; a.w.avg_play = (a.w.avg_play || 0) + pw; }
      var ctr = numIn(raw.ctr), clk = numIn(raw.clicks);
      /* A CTR given as a fraction (TikTok's 0.0056 for 0.56%) is read as a
         percentage where the clicks over impressions say so. */
      if (ctr !== null && clk !== null && im) {
        var pc = clk / im * 100;
        if (Math.abs(ctr * 100 - pc) < Math.abs(ctr - pc)) ctr = Math.round(ctr * 10000) / 100;
      }
      if (ctr !== null) { a.n.ctrSum = (a.n.ctrSum || 0) + ctr * (im || 1); a.ctrw += (im || 1); }
    };
    var cellsOf = function (l) {
      var cells = l.split(sep).map(function (c) { return c.trim().replace(/^"|"$/g, ''); }), raw = {};
      head.forEach(function (k, i) { if (k && raw[k] == null) raw[k] = cells[i] || ''; });
      return raw;
    };
    var named = function (v) { return v && !/^mixed$/i.test(String(v).trim()) ? String(v).trim() : ''; };
    /* Which ads are one row on the report (the user, 2026-10-01). An ad's
       result type is read from its rows that name one (a row with no results
       names none). Ads are combined only where they are the same creative
       (the name without the creator code), objective, ad set and result
       type: two ads of one creative with different results (Post
       engagements, Interactions) are never added together. With Ad ID each
       row is known to its ad; without it, rows of one name and objective
       that name two result types cannot be told apart, and are refused. */
    var groupOf = {}, idLabel = {}, idBase = {}, idAd = {}, noIdLabels = {};
    var CN = function (x) { return AN ? AN(x) : x; };
    /* The objective an ad's result type names, from any of its rows (a day
       with no results names none), by its Ad ID, else its name and ad set. */
    var resObj = {};
    var resKey = function (raw) { return raw.ad_id ? 'id:' + String(raw.ad_id).trim() : 'n:' + CN(raw.name) + '|' + (raw.audience || ''); };
    lines.slice(1).forEach(function (l) {
      var raw = cellsOf(l);
      if (!raw.name || TOTAL_ROW.test(raw.name)) return;
      var o0 = objectiveOfResult(raw.result_label), k0 = resKey(raw);
      if (o0 && !resObj[k0]) resObj[k0] = o0;
    });
    var objOf = function (raw) { return objectiveOf(raw.objective) || resObj[resKey(raw)] || fallbackObj; };
    lines.slice(1).forEach(function (l) {
      var raw = cellsOf(l);
      if (!raw.name || TOTAL_ROW.test(raw.name)) return;
      var obj = objOf(raw), base = [CN(raw.name), obj, raw.audience || ''].join('|');
      if (raw.ad_id) {
        var id = raw.ad_id + '|' + raw.name;
        idBase[id] = base;
        idAd[id] = String(raw.ad_id).trim();
        if (!idLabel[id] && named(raw.result_label)) idLabel[id] = named(raw.result_label);
      } else if (named(raw.result_label)) {
        (noIdLabels[base] = noIdLabels[base] || {})[named(raw.result_label)] = true;
      }
    });
    var clash = Object.keys(noIdLabels).filter(function (b) { return Object.keys(noIdLabels[b]).length > 1; })[0];
    if (clash) return { error: clash.split('|')[0] + ' has more than one kind of result (' + Object.keys(noIdLabels[clash]).join(', ') + '). Add the Ad ID column so each ad stays its own.' };
    var labelsAt = {};
    Object.keys(idBase).forEach(function (id) { if (idLabel[id]) (labelsAt[idBase[id]] = labelsAt[idBase[id]] || {})[idLabel[id]] = true; });
    Object.keys(idBase).forEach(function (id) {
      var b = idBase[id], lab = idLabel[id], kinds = Object.keys(labelsAt[b] || {});
      /* An ad with no results joins its creative's one kind of result (or
         the creative's other ads with none), and stands alone where the
         creative has more than one kind. */
      groupOf[id] = lab ? b + '|' + lab : kinds.length === 1 ? b + '|' + kinds[0] : kinds.length ? 'id:' + id : b + '|';
      /* An ad the report already holds gathers every row carrying one of its
         Ad IDs (2026-10-12): a spreadsheet with no ad set column made one
         row of a creative's copies in two ad sets, and Meta, which names
         the ad set, read each copy against the whole row. */
      var held = period && period.idTo && period.idTo[idAd[id]];
      if (held) groupOf[id] = held;
    });
    /* Ads Manager's first row under the header has no ad name: it is the
       account's own figures for the period, reach counted once across every
       ad (and every day), which no adding up of the ads can give. It fills
       Step 1 (the user, 2026-10-01). */
    var summary = null;
    lines.slice(1).forEach(function (l, li) {
      var raw = cellsOf(l);
      if ((!raw.name && li === 0 || TOTAL_ROW.test(raw.name || '')) && !String(raw.age || '').trim()) {
        var sr = numIn(raw.reach), si = numIn(raw.impressions), ss = numIn(raw.spend);
        if (sr !== null || si !== null || ss !== null) {
          summary = {};
          if (sr !== null) summary.reach = Math.round(sr);
          if (si !== null) summary.impressions = Math.round(si);
          if (ss !== null) summary.spend = Math.round(ss * 100) / 100;
          return;
        }
      }
      if (TOTAL_ROW.test(raw.name || '')) return;
      if (!raw.name) { skipped++; return; }
      if (raw.account) accounts[raw.account] = true;
      var obj = objOf(raw);
      /* An age band or a day of an ad is gathered into its row (Ad ID with
         the name, as a spreadsheet can round a long ID). */
      var key = raw.ad_id ? groupOf[raw.ad_id + '|' + raw.name] : [CN(raw.name), obj, raw.audience || ''].join('|');
      var ad = byKey[key];
      if (!ad) {
        ad = byKey[key] = { name: AN ? AN(raw.name) : raw.name, objective: obj, audience: raw.audience || null,
          result_label: null,
          own_start: null, own_end: null, rep_start: null, rep_end: null, days: {}, ran_from: null, ran_to: null,
          band: acc0(), total: acc0(), _age: {}, ids: [], account: null };
        order.push(key);
      }
      /* The Ad IDs and the account's ID, as the team's references (the
         user, 2026-10-01): kept only where whole, since a spreadsheet can
         round a long ID into 1.20E+17. */
      var aid = String(raw.ad_id || '').trim();
      if (/^\d{5,25}$/.test(aid) && ad.ids.indexOf(aid) < 0) ad.ids.push(aid);
      var acct = String(raw.account_id || '').trim().replace(/^act_/, '');
      if (/^\d{5,25}$/.test(acct)) { ad.account = acct; acctIds[acct] = true; }
      /* The result type from the first row that names one: a row with no
         results names none, and Meta's `mixed` names nothing. */
      if (!ad.result_label && raw.result_label && !/^mixed$/i.test(raw.result_label.trim())) ad.result_label = RW ? RW(raw.result_label) : raw.result_label;
      var im = numIn(raw.impressions);
      /* A report laid out as a table by age carries a row for the ad with no
         age (its total) above its bands: the total is the ad's figures, the
         bands only its split. Raw rows have no such row. */
      tally(hasAge && !String(raw.age || '').trim() ? ad.total : ad.band, raw);
      var os = raw.starts_on ? readDate(raw.starts_on, year) : null, oe = raw.ends_on ? readDate(raw.ends_on, year) : null;
      if (os && (!ad.own_start || os < ad.own_start)) ad.own_start = os;
      if (oe && (!ad.own_end || oe > ad.own_end)) ad.own_end = oe;
      var rs = raw.day ? readDate(raw.day, year) : raw.rep_start ? readDate(raw.rep_start, year) : null;
      var re = raw.rep_end ? readDate(raw.rep_end, year) : rs;
      if (rs) {
        ad.days[rs] = true;
        if (!ad.rep_start || rs < ad.rep_start) ad.rep_start = rs;
        if (re && (!ad.rep_end || re > ad.rep_end)) ad.rep_end = re;
        if (im === null || im > 0) {
          if (!ad.ran_from || rs < ad.ran_from) ad.ran_from = rs;
          if (re && (!ad.ran_to || re > ad.ran_to)) ad.ran_to = re;
        }
      }
      if (raw.age) {
        var band = String(raw.age).replace(/\s/g, '').replace(/–/g, '-');
        if (AGE_BANDS.indexOf(band) > -1) {
          var ab = ad._age[band] || (ad._age[band] = { results: 0, impressions: 0 });
          ab.results += numIn(raw.results) || 0; ab.impressions += im || 0;
        }
      }
    });
    if (Object.keys(accounts).length > 1) return { error: 'These rows come from ' + Object.keys(accounts).length + ' ad accounts. Export one client\'s account.' };
    /* A rate Ads Manager sends (a custom Hook rate or Hold rate column) is a
       formula over the ad's figures. Its formula is found from the rows
       themselves, then worked out on the ad's whole figures, so the rate
       reads as Ads Manager shows it for the ad, whatever the formula. */
    var FORM_N = ['plays3', 'thruplays', 'plays', 'v25', 'v50', 'v75', 'v95', 'v100'], FORM_D = ['impressions', 'reach', 'plays3', 'plays'];
    var rateOf = function (a, k) {
      var got = a.rows.filter(function (r) { return r[k] !== null; });
      if (!got.length) return null;
      if (a.rows.length === 1) return got[0][k];
      for (var i = 0; i < FORM_N.length; i++) for (var j = 0; j < FORM_D.length; j++) {
        var nk = FORM_N[i], dk = FORM_D[j];
        if (nk === dk || !a.n[dk]) continue;
        var fits = got.every(function (r) {
          if (r[nk] === null || !r[dk]) return r[k] === 0 || r[dk] === 0;
          var v = r[nk] / r[dk];
          return Math.abs(v * 100 - r[k]) <= Math.max(0.06, Math.abs(r[k]) * 0.003) || Math.abs(v - r[k]) <= 0.0006;
        });
        if (fits) return Math.round((a.n[nk] || 0) / a.n[dk] * 10000) / 100;
      }
      var sw = 0, sx = 0;
      got.forEach(function (r) { var w0 = r.impressions || 1; sw += w0; sx += r[k] * w0; });
      return Math.round(sx / sw * 100) / 100;
    };
    var rows = order.map(function (k) {
      var ad = byKey[k];
      var a = ad.total.count ? ad.total : ad.band, n = a.n, w = a.w;
      var byDay = Object.keys(ad.days).length > 1;
      if (byDay) daily++;
      var from, to;
      if (byDay) { from = ad.ran_from || ad.rep_start; to = ad.ran_to || ad.rep_end; }
      else if (ad.own_start || ad.own_end) { from = clip(ad.own_start || lo, lo, hi); to = clip(ad.own_end || hi, lo, hi); }
      else { from = ad.rep_start; to = ad.rep_end; }
      var out = { name: ad.name, objective: ad.objective, audience: ad.audience, result_label: ad.result_label,
        ad_ids: ad.ids.length ? ad.ids : null, ad_account: ad.account,
        starts_on: from || null, ends_on: to || null,
        results: n.results != null ? Math.round(n.results) : null,
        reach: n.reach != null && !byDay ? Math.round(n.reach) : null,
        impressions: n.impressions != null ? Math.round(n.impressions) : null,
        spend: n.spend != null ? Math.round(n.spend * 100) / 100 : null,
        purchase_value: ad.objective === 'sales' && n.purchase_value != null ? Math.round(n.purchase_value * 100) / 100 : null,
        ctr: a.ctrw ? Math.round(n.ctrSum / a.ctrw * 100) / 100 : null,
        cpr: a.count === 1 && n.cpr != null ? n.cpr : null,
        avg_play: w.avg_play ? Math.round(n.avg_play / w.avg_play * 10) / 10 : null, age: {}, retention: {} };
      if (byDay) out._daily = true;
      /* Without a rate of Ads Manager's own: the hook is 3-second plays over
         impressions, the hold ThruPlays over 3-second plays (of those the
         opening stopped, how many stayed; the user, 2026-10-01). */
      var hk = rateOf(a, 'hook_rate'), hd = rateOf(a, 'hold_rate');
      if (hk !== null) out.hook_rate = hk;
      else if (n.plays3 != null && n.impressions) out.hook_rate = Math.round(n.plays3 / n.impressions * 10000) / 100;
      if (hd !== null) out.hold_rate = hd;
      else if (n.thruplays != null && n.plays3) out.hold_rate = Math.round(n.thruplays / n.plays3 * 10000) / 100;
      var base = n.plays || n.plays3;
      if (base) [['p25', 'v25'], ['p50', 'v50'], ['p75', 'v75'], ['p95', 'v95'], ['p100', 'v100']].forEach(function (r0) {
        if (n[r0[1]] != null) out.retention[r0[0]] = Math.round(n[r0[1]] / base * 1000) / 10;
      });
      var bands = Object.keys(ad._age);
      if (bands.length) {
        var byRes = bands.reduce(function (t0, b) { return t0 + ad._age[b].results; }, 0);
        var f = byRes ? 'results' : 'impressions';
        var tot = bands.reduce(function (t0, b) { return t0 + ad._age[b][f]; }, 0);
        if (tot) AGE_BANDS.forEach(function (b) { out.age[b] = ad._age[b] ? Math.round(ad._age[b][f] / tot * 1000) / 10 : 0; });
      }
      return out;
    });
    var tiktok = lines[0].split(sep).some(function (h) { return TIKTOK_HEAD.test(h.trim().toLowerCase().replace(/^"|"$/g, '').replace(/\s+/g, ' ')); });
    return { rows: rows, skipped: skipped, daily: daily, columns: head.filter(Boolean), byAge: head.indexOf('age') > -1, summary: summary, tiktok: tiktok,
      account: Object.keys(acctIds).length === 1 ? Object.keys(acctIds)[0] : null };
  }

  /* Import from Meta (2026-10-08): the period's figures read from Meta by
     the `meta-import` function and handed to the importer a paste goes
     through, as the export it would have been: the sheet opens with them
     in it, its line says what it will do, and its own button imports. With
     more than one ad account (or a Page and an Instagram account) it asks
     which first; the other is imported after. Every figure is Meta's. */
  var META_SAID = {
    'meta-off': 'Meta checks are off in Settings. Please ask an admin to turn them on.',
    'not-connected': 'Meta is not connected. Please contact an admin.',
    'token-refused': 'Meta refused the portal\'s access. Please contact an admin.',
    'not-assigned': 'Meta has not shared this account with the portal. Please contact an admin.',
    'rate-limited': 'Meta is busy. Try again in a few minutes.',
    'no-mapping': 'This account is no longer linked on the client\'s Brand.',
    'denied': 'You do not have permission to import into this report. Please ask an admin.',
    'not-draft': 'Only a draft report can be imported into. Revise the report first.',
    'needs-update': 'This feature is not available yet. Please contact an admin.'
  };
  /* The pictures (2026-10-10, the user: "build post thumbnails"): after an
     import from Meta, each post or ad the report holds with no picture of
     its own takes Meta's (a post's image or cover frame, an ad's creative),
     read through `meta-import` (Meta's addresses expire within days and a
     browser cannot read them across origins), drawn down to the 320px JPEG
     every thumbnail is, and kept on the row. A picture the team chose is
     never replaced; a creative's other rows take the same picture. */
  function metaPictures(kind, pics) {
    var r = st.open;
    var want = [];
    if (kind === 'ads') {
      st.ads.forEach(function (a) {
        if (a.thumb_data) return;
        var u = (a.ad_ids || []).map(function (x) { return pics[x]; }).filter(Boolean)[0];
        if (u) want.push({ id: a.id, url: u });
      });
    } else {
      var byKey = {};
      Object.keys(pics).forEach(function (k) { var lk = linkKey(k); if (lk) byKey[lk] = pics[k]; });
      st.posts.forEach(function (p) {
        var u = !p.thumb_data && p.url ? byKey[linkKey(p.url)] : null;
        if (u) want.push({ id: p.id, url: u });
      });
    }
    if (!want.length) return Promise.resolve(0);
    var table = kind === 'ads' ? 'sm_report_ads' : 'sm_report_posts';
    var urls = want.map(function (w) { return w.url; }).filter(function (u, i, all) { return all.indexOf(u) === i; });
    var got = {}, kept = 0;
    var batch = function (i) {
      if (i >= urls.length) return Promise.resolve();
      return db.functions.invoke('meta-import', { body: { action: 'pictures', report_id: r.id, urls: urls.slice(i, i + 6) } }).then(function (res) {
        var d = (res && res.data) || {};
        return Promise.all((d.pictures || []).map(function (x) {
          if (!x || !x.b64 || !/^image\//.test(x.type || '')) return null;
          var bin = atob(x.b64), buf = new Uint8Array(bin.length);
          for (var j = 0; j < bin.length; j++) buf[j] = bin.charCodeAt(j);
          return shrink(new Blob([buf], { type: x.type })).then(function (data) { got[x.url] = data; }).catch(function () { /* left without */ });
        }));
      }).catch(function () { /* this batch is left without */ }).then(function () { return batch(i + 6); });
    };
    return batch(0).then(function () {
      /* Each picture goes to S3 once, however many rows take it. */
      return Promise.all(Object.keys(got).map(function (u) {
        return keepThumb(got[u]).then(function (k) { got[u] = k; }).catch(function () { delete got[u]; });
      }));
    }).then(function () {
      return Promise.all(want.filter(function (w) { return got[w.url]; }).map(function (w) {
        return db.from(table).update({ thumb_data: got[w.url] }).eq('id', w.id).is('thumb_data', null).select('*').then(function (res) {
          var row = (res && res.data || [])[0];
          if (!row) return;
          kept++;
          if (kind === 'ads') st.ads = st.ads.map(function (x) { return x.id === row.id ? row : x; });
          else st.posts = st.posts.map(function (x) { return x.id === row.id ? row : x; });
        });
      }));
    }).then(function () {
      if (!st.open || st.open.id !== r.id) return kept;
      if (kept) fileReport('report.saved', 'From Meta: ' + plural(kept, 'picture') + ' added');
      if (kind === 'ads') paintAds(); else paintPosts();
      return kept;
    });
  }
  function metaImport(kind, btn) {
    var m0 = st.meta || {}, sec = btn.closest('.rp-sec'), head = sec && sec.querySelector('.rp-sec-head');
    var line = sec && sec.querySelector('[data-m="meta"]');
    if (!line && head) { line = document.createElement('p'); line.setAttribute('data-m', 'meta'); head.insertAdjacentElement('afterend', line); }
    say(line, '');
    var choices = kind === 'ads' ? (m0.ad_accounts || []).map(function (a) { return [a.id, a.name]; })
      : [m0.page ? ['facebook', 'Facebook Page · ' + m0.page.name] : null, m0.instagram ? ['instagram', 'Instagram · ' + m0.instagram.name] : null].filter(Boolean);
    if (!choices.length) return;
    var fetchIt = function (pick) {
      var done = busy(btn, line, 'Reading Meta…');
      var body = kind === 'ads' ? { action: 'ads', report_id: st.open.id, account: pick } : { action: 'posts', report_id: st.open.id, source: pick };
      db.functions.invoke('meta-import', { body: body }).then(function (res) {
        done();
        var d = (res && res.data) || {};
        if ((res && res.error) || d.error) { say(line, META_SAID[d.error] || 'Meta did not answer. Try again.', 'err'); return; }
        if (!d.text) { say(line, kind === 'ads' ? 'Meta has no ads in this period.' : 'Meta has no posts in this period.', 'warn'); return; }
        if (line && line.parentNode) line.parentNode.removeChild(line);
        if (kind === 'ads') pasteAdsSheet(openerOf(btn), { text: d.text, age: d.age || '', pics: d.pics || null, account: pick });
        else pasteSheet(openerOf(btn), { text: d.text, platform: d.source, pics: d.pics || null });
      }).catch(function () { done(); say(line, 'Meta did not answer. Try again.', 'err'); });
    };
    if (choices.length === 1) { fetchIt(choices[0][0]); return; }
    window.ADspaceConfirm.ask({ title: 'Import from Meta', go: 'Import',
      field: { label: kind === 'ads' ? 'Ad account' : 'Account', choices: choices } }, fetchIt);
  }

  /* Pictures from Meta (2026-10-13, the user: "can the import from meta take
     the creative image only"): each ad's creative picture alone, read by
     the Ad IDs the row holds through `meta-import` `creatives`, three rows a
     call, drawn down to the 320px JPEG as every thumbnail is. No figure is
     read or written. It asks first; where pictures are already held, a tick
     replaces them too (a screenshot of Meta's preview cut at its edges).
     Undo puts each row's earlier picture back. */
  function metaCreatives(btn) {
    var sec = btn.closest('.rp-sec'), head = sec && sec.querySelector('.rp-sec-head');
    var line = sec && sec.querySelector('[data-m="meta"]');
    if (!line && head) { line = document.createElement('p'); line.setAttribute('data-m', 'meta'); head.insertAdjacentElement('afterend', line); }
    say(line, '');
    var r = st.open;
    var rows = st.ads.filter(function (a) { return (a.ad_ids || []).length; });
    if (!rows.length) { say(line, 'No ad in this report has an Ad ID from Meta.', 'warn'); return; }
    var held = rows.filter(function (a) { return a.thumb_data; }).length;
    var q = { title: 'Pictures from Meta', go: 'Add pictures', body: 'Each ad takes its creative\'s own picture from Meta. No figure changes.' };
    if (held) q.field = { label: 'Replace the ' + plural(held, 'picture') + ' already added', tick: true, value: false };
    window.ADspaceConfirm.ask(q, function (v) {
      var replace = !!held && v === 'on';
      var want = rows.filter(function (a) { return replace || !a.thumb_data; });
      if (!want.length) { say(line, 'Every ad already has a picture.', 'warn'); return; }
      var done = busy(btn, line, 'Reading Meta…');
      var got = {}, refused = '';
      var batch = function (i) {
        if (i >= want.length || refused) return Promise.resolve();
        var part = want.slice(i, i + 3).map(function (a) { return a.id; });
        return db.functions.invoke('meta-import', { body: { action: 'creatives', report_id: r.id, rows: part } }).then(function (res) {
          var d = (res && res.data) || {};
          if ((res && res.error) || d.error) { refused = d.error || 'meta-failed'; return; }
          return Promise.all((d.pictures || []).map(function (x) {
            if (!x) return null;
            if (x.error === 'token-refused' || x.error === 'rate-limited') { refused = x.error; return null; }
            if (!x.b64 || !/^image\//.test(x.type || '') || part.indexOf(x.id) < 0) return null;
            var bin = atob(x.b64), buf = new Uint8Array(bin.length);
            for (var j = 0; j < bin.length; j++) buf[j] = bin.charCodeAt(j);
            return shrink(new Blob([buf], { type: x.type })).then(function (data) { got[x.id] = data; }).catch(function () { /* left without */ });
          }));
        }).catch(function () { refused = 'meta-failed'; }).then(function () { return batch(i + 3); });
      };
      batch(0).then(function () {
        return Promise.all(Object.keys(got).map(function (id) {
          return keepThumb(got[id]).then(function (k) { got[id] = k; }).catch(function () { delete got[id]; refused = refused || 'not-saved'; });
        }));
      }).then(function () {
        var before = {};
        return Promise.all(want.filter(function (a) { return got[a.id]; }).map(function (a) {
          var q0 = db.from('sm_report_ads').update({ thumb_data: got[a.id] }).eq('id', a.id);
          if (!replace) q0 = q0.is('thumb_data', null);
          return q0.select('*').then(function (res) {
            var row = (res && res.data || [])[0];
            /* A refused write (the report left draft meanwhile) is named,
               never read as Meta holding nothing (audit I8, 2026-10-15). */
            if (res && res.error) { refused = refused || 'not-saved'; return; }
            if (!row) return;
            before[row.id] = a.thumb_data || null;
            st.ads = st.ads.map(function (x) { return x.id === row.id ? row : x; });
          });
        })).then(function () { return before; });
      }).then(function (before) {
        done();
        if (!st.open || st.open.id !== r.id) return;
        var ids = Object.keys(before), n = ids.length, missed = want.length - n;
        paintAds();
        if (!n) {
          say(line, refused === 'not-saved' ? 'Not saved. The database refused the request.'
            : refused ? (META_SAID[refused] || 'Meta did not answer. Try again.') : 'Meta has no picture for these ads.', refused ? 'err' : 'warn');
          return;
        }
        var swapped = ids.filter(function (id) { return before[id]; }).length;
        fileReport('report.saved', 'From Meta: ' + [n - swapped ? plural(n - swapped, 'picture') + ' added' : '',
          swapped ? plural(swapped, 'picture') + ' replaced' : ''].filter(Boolean).join(', '));
        if (missed) say(line, plural(missed, 'ad') + ' took no picture. ' +
          (refused === 'not-saved' ? 'The database refused the request.'
            : refused ? (META_SAID[refused] || 'Meta did not answer.') : 'Meta has none for ' + (missed === 1 ? 'it.' : 'them.')), 'warn');
        undoBar(plural(n, 'picture') + ' taken from Meta.', st.host.querySelector('.rp-ads'), function () {
          Promise.all(ids.map(function (id) {
            return db.from('sm_report_ads').update({ thumb_data: before[id] }).eq('id', id).select('*').then(function (res) {
              var row = (res && res.data || [])[0];
              if (!row) return 0;
              st.ads = st.ads.map(function (x) { return x.id === row.id ? row : x; });
              return 1;
            }).catch(function () { return 0; });
          })).then(function (done) {
            /* Only what came back is filed (audit I8). */
            var back = done.reduce(function (t, x) { return t + x; }, 0);
            if (back) fileReport('report.saved', 'From Meta: ' + plural(back, 'picture') + ' restored');
            if (back < n) say(line, 'Not saved. The database refused the request.', 'err');
            paintAds();
          });
        });
      }).catch(function () { done(); say(line, 'Meta did not answer. Try again.', 'err'); });
    });
  }

  /* The importer's plan, one copy for a paste, Import from Meta and the
     Report audit (2026-10-09). A paste naming ads already in this report
     updates them with what it holds, and adds the rest (the user,
     2026-10-01): an export by day sets the days each ran; an export by age
     the age split; an export with neither the figures, reach included,
     exactly as Ads Manager counts them per ad (reach added up from age rows
     counts a person once per age group, not once per ad). A paste matches
     only ads of its own platform. `o`: the platform (else the export's
     own), the objective for rows that name none, and ageOnly (an age export
     that follows the figures adds no ad). */
  var AD_FIGS = ['result_label', 'results', 'reach', 'impressions', 'spend', 'purchase_value', 'ctr', 'cpr', 'hook_rate', 'hold_rate', 'avg_play', 'retention'];
  /* An ad from another ad account is never the same ad, whatever its name
     (the user, 2026-10-30: a report run from two ad accounts while one was
     under Meta's review; a copy with the same name in the second account
     wrote its figures over the first's). Where either side names no
     account, the name is read as before. */
  function sameAccount(a, r0) {
    return !r0.ad_account || !a.ad_account || String(a.ad_account) === String(r0.ad_account);
  }
  function adMatch(list, r0) {
    list = list.filter(function (a) { return sameAccount(a, r0); });
    /* An ad named by its Ad ID is that row, whatever its name reads. */
    if (r0.ad_ids) {
      var byId = list.filter(function (a) { return (a.ad_ids || []).some(function (x) { return r0.ad_ids.indexOf(x) > -1; }); });
      if (byId.length === 1) return { ad: byId[0] };
    }
    var same = list.filter(function (a) { return adName(a.name) === r0.name; });
    if (same.length > 1 && r0.audience) same = same.filter(function (a) { return (a.audience || '') === r0.audience; });
    if (same.length > 1) same = same.filter(function (a) { return a.objective === r0.objective; });
    if (same.length > 1 && r0.result_label) same = same.filter(function (a) { return resultWord(a.result_label) === r0.result_label; });
    return same.length === 1 ? { ad: same[0] } : { many: same.length > 1 };
  }
  function adsPlan(text, o) {
    o = o || {};
    var r = st.open;
    /* From Meta alone (Import from Meta and the Report audit): every Ad ID a
       row of the report holds, to that row, so Meta's rows carrying them
       are gathered as that row was made. A spreadsheet or CSV file is read
       as it always was. */
    var idTo = null;
    if (o.fromMeta) {
      idTo = {};
      st.ads.forEach(function (a) { (a.ad_ids || []).forEach(function (x) { idTo[String(x)] = 'held:' + a.id; }); });
    }
    var out = parseAdRows(text, { year: Number(String(r.period_start).slice(0, 4)), start: r.period_start, end: r.period_end, idTo: idTo },
      o.objective || OBJECTIVES[0][0]);
    if (out.error) return out;
    out.platform = o.platform || (out.tiktok ? 'tiktok' : 'meta');
    out.rows.forEach(function (r0) { r0.platform = out.platform; });
    var list = st.ads.filter(function (a) { return adPlat(a) === out.platform; });
    var patchOf = function (r0) {
      if (r0._daily) return { starts_on: r0.starts_on, ends_on: r0.ends_on };
      if (out.byAge) return Object.keys(r0.age || {}).length ? { age: r0.age } : null;
      var p0 = {};
      AD_FIGS.forEach(function (k) { if (r0[k] != null && !(k === 'retention' && !Object.keys(r0[k]).length)) p0[k] = r0[k]; });
      return p0;
    };
    out.updates = []; out.unclear = []; out.fresh = []; out.idle = 0;
    /* From Meta, the copies that delivered are read first, and a copy of the
       same creative that never ran (no spend or no results, Meta's result
       type then its default, reach) never writes over the ad they fed (the
       user, 2026-10-09: an idle copy read the ad as reach with every figure
       0). */
    var idleRow = function (r0) { return !(Number(r0.spend) > 0 && Number(r0.results) > 0); };
    var rowsIn = o.withResults ? out.rows.filter(function (r0) { return !idleRow(r0); }).concat(out.rows.filter(idleRow)) : out.rows;
    var fed = {};
    rowsIn.forEach(function (r0) {
      var hit = adMatch(list, r0), a = hit.ad;
      if (a && o.withResults && idleRow(r0) && fed[a.id]) { if (!o.ageOnly) out.idle++; return; }
      if (a) {
        fed[a.id] = true;
        var p0 = patchOf(r0);
        /* A paste carrying Ad IDs a row does not hold yet adds them. */
        var more = (r0.ad_ids || []).filter(function (x) { return (a.ad_ids || []).indexOf(x) < 0; });
        if (more.length) { p0 = p0 || {}; p0.ad_ids = (a.ad_ids || []).concat(more); }
        if (r0.ad_account && !a.ad_account) { p0 = p0 || {}; p0.ad_account = r0.ad_account; }
        if (p0) out.updates.push({ ad: a, patch: p0 });
        return;
      }
      /* A day's or an age group's rows for a name several ads here share
         cannot say which ad they belong to, so they add nothing. */
      if ((r0._daily || out.byAge) && list.some(function (x) { return sameAccount(x, r0) && adName(x.name) === r0.name; })) { out.unclear.push(r0); return; }
      if (hit.many) r0._many = true;
      /* From Meta, an ad with no spend or no results is left out, by the
         import and the Report audit alike (the user, 2026-10-09: "it
         automatically imports those with 0 spend or 0 results"). One the
         report already holds is still read against Meta. */
      if (o.withResults && !(Number(r0.spend) > 0 && Number(r0.results) > 0)) { if (!o.ageOnly) out.idle++; return; }
      if (!o.ageOnly) out.fresh.push(r0);
    });
    /* The account's figures fill Step 1 where it is empty; a figure the
       team typed is kept. */
    var t0 = out.platform === 'tiktok' ? (r.ads_totals || {}).tiktok || {} : r.ads_totals || {};
    out.fill = {}; out.kept = []; out.accounts = null;
    out.account = out.account ? String(out.account) : o.account ? String(o.account).replace(/^act_/, '') : null;
    /* One ad account's own row is that account's figures (2026-11-17):
       kept under it, and with two accounts or more Step 1 is their sum, so
       a second account's import adds to the first rather than leaving
       Step 1 with the first alone. */
    if (out.summary && out.platform === 'meta' && out.account && !o.ageOnly) {
      var ids = acctIdsOf();
      if (ids.indexOf(out.account) < 0) ids.push(out.account);
      var accts = legacyAccounts(t0, ids, out.account);
      accts[out.account] = Object.assign({}, accts[out.account] || {}, out.summary, { name: acctName(out.account) });
      out.accounts = accts;
      if (Object.keys(accts).length > 1) {
        var nt = withAccounts(t0, accts);
        ['reach', 'impressions', 'spend'].forEach(function (k) {
          if (String(nt[k] == null ? '' : nt[k]) !== String(t0[k] == null ? '' : t0[k])) out.fill[k] = nt[k];
        });
        return out;
      }
    }
    if (out.summary) Object.keys(out.summary).forEach(function (k) {
      if (t0[k] == null || t0[k] === '') out.fill[k] = out.summary[k];
      else if (Number(t0[k]) !== out.summary[k]) out.kept.push(k);
    });
    return out;
  }

  function pasteAdsSheet(opener, pre) {
    var box = sheetShell('rpPasteAdsSheet', 'Import from Ads Manager',
      '<section class="fsec"><div class="row"><div><label class="field-label" for="rpPAPlat">Platform</label><select class="select" id="rpPAPlat" data-seg data-seg-value>' +
        AD_PLATS.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="row"><div><label class="field-label" for="rpPAObj">Default objective</label><select class="select" id="rpPAObj">' +
        OBJECTIVES.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="row"><div><label class="field-label" for="rpPAText">Export from Ads Manager, copy the rows with the header row, and paste them here</label>' +
        '<textarea class="input rp-paste" id="rpPAText" rows="8" placeholder="Ad name&#9;Results&#9;Amount spent"></textarea></div></div>' +
      '<p class="rp-paste-sum" id="rpPASum"></p></section>', FOOT('Add ads'));
    $('rpPasteAdsSheetTitle').textContent = pre ? 'Import from Meta' : 'Import from Ads Manager';
    /* From Meta the export is the function's, not typed: the sheet shows
       what it will do, never the text. */
    ['rpPAPlat', 'rpPAObj', 'rpPAText'].forEach(function (k) { $(k).closest('.row').hidden = !!pre; });
    box.classList.toggle('is-meta', !!pre);
    $('rpPAText').value = pre ? pre.text : '';
    /* Meta's age split follows the figures, matched by Ad ID, in the same
       press. */
    var ageNext = pre && pre.age ? pre.age : '';
    var pics = pre && pre.pics ? pre.pics : null;
    var ageOnly = false;
    var from = pre ? 'Imported from Meta: ' : 'Imported from Ads Manager: ';
    /* The platform follows the paste (TikTok's own headers) until the
       person picks one. */
    var platTouched = false;
    $('rpPAPlat').value = 'meta';
    if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint($('rpPAPlat'));
    var plat = function () { return $('rpPAPlat').value === 'tiktok' ? 'tiktok' : 'meta'; };
    var sum = $('rpPASum'), sm = box.querySelector('[data-m="sheet"]');
    sum.textContent = ''; say(sm, '');
    var go = box.querySelector('[data-a="go"]');
    var read = function () {
      var out = adsPlan($('rpPAText').value, { platform: platTouched ? plat() : null, objective: $('rpPAObj').value, ageOnly: ageOnly, withResults: !!pre, fromMeta: !!pre, account: pre && pre.account });
      if (out.error) { sum.textContent = $('rpPAText').value.trim() ? out.error : ''; go.disabled = true; return out; }
      /* A row more than one ad here matches (one name in two ad accounts,
         the paste naming neither) is left out, never added as a third
         (audit 2026-10-30). */
      out.unclear = out.unclear.concat(out.fresh.filter(function (r0) { return r0._many; }));
      out.fresh = out.fresh.filter(function (r0) { return !r0._many; });
      if (!platTouched && out.platform !== plat()) {
        $('rpPAPlat').value = out.platform;
        if (window.ADspaceForm && window.ADspaceForm.paint) window.ADspaceForm.paint($('rpPAPlat'));
      }
      var what = out.rows.some(function (r0) { return r0._daily; }) ? 'take the days they ran'
        : out.byAge ? 'take their age split' : 'take Ads Manager\'s figures';
      var parts = [];
      if (out.fresh.length) parts.push(out.fresh.length + ' ad' + (out.fresh.length === 1 ? '' : 's') + ' ready');
      if (out.updates.length) parts.push(out.updates.length + ' ad' + (out.updates.length === 1 ? '' : 's') + ' already here ' + what);
      if (out.fresh.length && out.byAge) parts.push('the age split gathered from the rows');
      if (out.fresh.some(function (r0) { return r0._daily; })) parts.push('dates from the days each ad delivered');
      if (out.unclear.length) parts.push(out.unclear.length + ' left out: more than one ad here has that name');
      if (out.idle) parts.push(out.idle + (out.idle === 1 ? ' ad' : ' ads') + ' with no spend or no results left out');
      if (out.skipped) parts.push(out.skipped + ' without a name skipped');
      var TW ={ reach: 'reach', impressions: 'impressions', spend: 'amount spent' };
      var fk = Object.keys(out.fill);
      var nAcc = out.accounts ? Object.keys(out.accounts).length : 0;
      if (nAcc > 1) { parts.push(acctName(out.account) + '\'s figures to Step 1, added up with ' + plural(nAcc - 1, 'other ad account')); fk = []; }
      if (fk.length) parts.push('the account\'s ' + fk.map(function (k) { return TW[k]; }).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' to Step 1');
      if (out.kept.length) parts.push('Step 1 keeps its typed ' + out.kept.map(function (k) { return TW[k]; }).join(', ').replace(/, ([^,]*)$/, ' and $1'));
      sum.textContent = parts.join(', ').replace(/^./, function (c) { return c.toUpperCase(); }) + '.' +
        (out.fresh.some(function (r0) { return r0._daily; }) ? ' Enter reach by hand: a daily export counts a person again on each day.' : '') +
        (ageNext ? ' The age split follows.' : '');
      go.disabled = !(out.fresh.length + out.updates.length + Object.keys(out.fill).length + (out.accounts ? 1 : 0));
      return out;
    };
    $('rpPAText').oninput = read; $('rpPAObj').onchange = read;
    $('rpPAPlat').onchange = function () { platTouched = true; read(); };
    go.disabled = true;
    go.onclick = function () {
      var out = read();
      var fill = out.fill || {};
      if (!out.rows || !(out.fresh.length + out.updates.length + Object.keys(fill).length + (out.accounts ? 1 : 0))) return;
      var n = st.ads.length;
      var rows = out.fresh.map(function (r0, i) { var x = Object.assign({ report_id: st.open.id, position: n + i + 1 }, r0); delete x._daily; delete x._many; return x; });
      go.disabled = true;
      var ups = out.updates.map(function (u) {
        return db.from('sm_report_ads').update(u.patch).eq('id', u.ad.id).select('*').then(function (res) {
          if (res.error) throw res.error;
          if (!(res.data || []).length) throw new Error('Not saved. The database refused the request.');
          st.ads = st.ads.map(function (x) { return x.id === u.ad.id ? res.data[0] : x; });
        });
      });
      var add = rows.length ? db.from('sm_report_ads').insert(rows).select('*').then(function (res) {
        if (res.error) throw res.error;
        st.ads = st.ads.concat(res.data || []);
      }) : Promise.resolve();
      var t1 = Object.assign({}, st.open.ads_totals || {});
      if (out.platform === 'tiktok') t1.tiktok = Object.assign({}, t1.tiktok || {}, fill); else Object.assign(t1, fill);
      if (out.accounts) t1.accounts = out.accounts;
      var tot = Object.keys(fill).length || out.accounts ? db.from('sm_reports').update({ ads_totals: t1 })
        .eq('id', st.open.id).select('*').then(function (res) {
          if (res.error) throw res.error;
          if (!(res.data || []).length) throw new Error('Not saved. The database refused the request.');
          st.open = res.data[0];
        }) : Promise.resolve();
      Promise.all(ups.concat([add, tot])).then(function () {
        go.disabled = false;
        var parts = [];
        if (rows.length) parts.push(rows.length + (rows.length === 1 ? ' ad added' : ' ads added'));
        if (out.updates.length) parts.push(out.updates.length + (out.updates.length === 1 ? ' ad updated' : ' ads updated'));
        if (Object.keys(fill).length || out.accounts) parts.push('account figures filled');
        fileReport('report.saved', from + parts.join(', '));
        sortAds();
        if (ageNext) {
          var o2 = (function () { $('rpPAText').value = ageNext; ageNext = ''; ageOnly = true; return read(); }());
          if (o2.updates && o2.updates.length) { go.onclick(); return; }
        }
        window.ADspaceSheet.clean(); window.ADspaceSheet.close();
        paintAds(); paintTotals(); paintSteps();
        if (pics) metaPictures('ads', pics);
      }).catch(function (e) { go.disabled = false; sortAds(); paintAds(); paintTotals(); paintSteps(); say(sm, said(e), 'err'); });
    };
    window.ADspaceSheet.show(box, { opener: opener });
    if (pre) read();
  }

  // ---- AI usage and limits: each person's use today, the standards, the cost --------
  /* As approved (the user, 2026-11-03: "AI usage settings ok approve
     build"): today a person a row, each use's count over the limit that
     applies (red when full); the standard for each use, the same for an
     admin; a person pressed sets their own figure for any use; then what
     this calendar month cost. Read again on every open. */
  var AI_USES = [['drafts', 'Report drafts', 'draft'], ['checks', 'Commentary checks', 'check'], ['caption', 'Captions', 'caption'],
    ['script', 'Scripts', 'script'], ['picture', 'Scene pictures', 'picture'], ['analysis', 'Brand analyses', 'analysis'], ['checklist', 'Checklists', 'checklist'],
    ['analytics', 'Analytics analyses', 'analytics'], ['agent', 'Assistant', 'agent'], ['next', 'Next batch runs', 'next']];
  var AI_STD = { drafts: 10, checks: 10, caption: 20, script: 10, picture: 30, analysis: 3, checklist: 10, analytics: 3, agent: 30, next: 3, per_report: 1 };
  function aiTokens(n) {
    n = Number(n) || 0;
    return n >= 1e6 ? (Math.round(n / 1e5) / 10) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
  }
  function aiUsd(n) { return 'US$' + (Number(n) || 0).toFixed(2); }
  function aiClock(iso) {
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    try {
      return at.toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', minute: '2-digit', hour12: true })
        .replace(/\s?([ap])\.?m\.?$/i, function (x, c) { return ' ' + c.toLowerCase() + 'm'; });
    } catch (e) { return ''; }
  }
  /* One cell of the day's table: used over the limit, Off where it is 0. */
  function aiCell(label, used, cap) {
    var full = cap > 0 && used >= cap;
    return '<span class="aiu-c' + (full ? ' is-full' : '') + '"><i class="aiu-l">' + esc(label) + '</i>' +
      (cap === 0 ? 'Off' : fmt(used) + '/' + fmt(cap)) + (full ? '<i class="sr"> (limit reached)</i>' : '') + '</span>';
  }
  function aiUseSheet(opener) {
    var box = sheetShell('rpAiUseSheet', 'AI usage and limits',
      '<div data-m="aiuse"></div>',
      '<button class="btn btn-primary" type="button" data-a="save" hidden>Save</button>' +
      '<button class="btn btn-quiet" type="button" data-a="unedit" hidden>Cancel</button>' +
      '<button class="btn btn-quiet" type="button" data-a="cancel">Close</button>');
    box.querySelector('.sheet-card').classList.add('aiu-card');
    box.querySelector('.sheet-card').setAttribute('data-narrow', '640');
    var host = box.querySelector('[data-m="aiuse"]'), m = box.querySelector('[data-m="sheet"]');
    m.id = 'rpAiUseMsg';
    var saveBtn = box.querySelector('[data-a="save"]'), unedit = box.querySelector('[data-a="unedit"]'), closeBtn = box.querySelector('[data-a="cancel"]');
    var d = null, editing = false;
    var lim = function (k) { return d && d.limits && d.limits[k] != null ? d.limits[k] : AI_STD[k]; };
    /* A limit reads per day (the Settings review, 2026-11-26: 10 per day). */
    var dayWord = function (v) { return v === 0 ? 'Off' : v + ' per day'; };
    var stdHtml = function () {
      return '<section class="fsec aiu-std' + (editing ? ' is-editing' : '') + '"><div class="aiu-head"><h4 class="fsec-h">Standard limits</h4>' +
        (editing ? '' : '<button class="btn btn-sm" type="button" data-a="limits">' + PEN_MARK + 'Edit</button>') + '</div>' +
        '<div class="aiu-lims">' + AI_USES.map(function (u) {
          var v = lim(u[0]);
          return '<div class="aiu-lim"><span class="aiu-lim-n">' + esc(u[1]) + '</span>' + (editing ?
            '<span class="aiu-field"><input class="input input-sm aiu-num" type="number" inputmode="numeric" min="0" max="500" step="1" data-k="' + u[0] +
              '" value="' + v + '" aria-label="' + esc(u[1] + ', per day') + '"><span class="aiu-unit">per day</span></span>' :
            '<span class="aiu-lim-v">' + esc(dayWord(v)) + '</span>') + '</div>';
        }).join('') +
        '<div class="aiu-lim aiu-per"><span class="aiu-lim-n">One draft and one check per report per day</span>' + (editing ?
          '<button class="switch" type="button" role="switch" data-k="per_report" aria-checked="' + (lim('per_report') > 0) + '" aria-label="One draft and one check per report per day"><span class="switch-knob"></span></button>' :
          '<span class="aiu-lim-v">' + (lim('per_report') > 0 ? 'On' : 'Off') + '</span>') + '</div>' +
        '</div></section>';
    };
    var paint = function () {
      UI.skeleton(host, 3);
      db.rpc('ai_draft_usage').then(function (r) {
        d = r.data || {};
        if (r.error || d.error || !d.limits) {
          UI.failLine(host, 'AI usage', r.error ? (/function|schema cache/i.test(r.error.message) ? 'This feature is not available yet. Please contact an admin.' : said(r.error))
            : d.error === 'denied' ? 'You do not have permission to see AI usage. Please ask an admin.' : !d.limits ? 'This feature is not available yet. Please contact an admin.' : said(d.error), paint);
          return;
        }
        var people = d.people || [];
        var sum = function (k) { return people.reduce(function (t, p) { return t + ((p.used || {})[k] || 0); }, 0); };
        var cost = d.cost || null, by = (cost && cost.by) || {};
        var spent = AI_USES.filter(function (u) { return by[u[2]] && by[u[2]].uses; });
        host.innerHTML =
          (d.resets_at ? '<p class="aiu-reset">Resets at ' + esc(aiClock(d.resets_at)) + '</p>' : '') +
          '<section class="fsec aiu-today"><h4 class="fsec-h">Today</h4><div class="aiu-tbl">' +
            '<div class="aiu-tr aiu-th" aria-hidden="true"><span>Person</span>' + AI_USES.map(function (u) { return '<span>' + esc(u[1]) + '</span>'; }).join('') + '<span></span></div>' +
            '<div class="aiu-tr is-sum"><span class="aiu-who"><b>Whole team</b></span>' +
              AI_USES.map(function (u) { return '<span class="aiu-c"><i class="aiu-l">' + esc(u[1]) + '</i>' + fmt(sum(u[0])) + '</span>'; }).join('') + '<span></span></div>' +
            people.map(function (p) {
              var own = Object.keys(p.own || {}).length;
              return '<button class="aiu-tr" type="button" data-person="' + esc(p.id) + '" aria-label="' + esc(p.name + ', set limits') + '">' +
                '<span class="aiu-who"><b>' + esc(p.name) + '</b>' + (own ? '<span class="chip">Own limits</span>' : '') + '</span>' +
                AI_USES.map(function (u) { return aiCell(u[1], (p.used || {})[u[0]] || 0, (p.cap || {})[u[0]] != null ? p.cap[u[0]] : lim(u[0])); }).join('') +
                '<span class="aiu-chev" aria-hidden="true">' + ICON.next + '</span></button>';
            }).join('') +
          '</div></section>' +
          stdHtml() +
          (cost ? '<section class="fsec aiu-cost"><div class="aiu-head"><h4 class="fsec-h">This month</h4><span class="aiu-note">Estimated, US$</span></div>' +
            (spent.length ? '<div class="aiu-costs">' + spent.map(function (u) {
              var b = by[u[2]];
              /* A scene picture is priced a picture, never by tokens (2026-11-05). */
              if (u[0] === 'picture') return '<div class="aiu-crow"><span>' + esc(u[1]) + '</span><span class="aiu-tok">' + fmt(b.uses) + (b.uses === 1 ? ' picture' : ' pictures') +
                '</span><span class="aiu-usd">' + aiUsd(b.usd) + '</span></div>';
              return '<div class="aiu-crow"><span>' + esc(u[1]) + '</span><span class="aiu-tok">' + aiTokens((b.input || 0) + (b.output || 0)) + ' tokens' +
                (b.searches ? ' · ' + fmt(b.searches) + (b.searches === 1 ? ' search' : ' searches') : '') + '</span><span class="aiu-usd">' + aiUsd(b.usd) + '</span></div>';
            }).join('') +
            '<div class="aiu-crow is-total"><span>Total</span><span></span><span class="aiu-usd">' + aiUsd(cost.usd) + '</span></div></div>' :
              '<p class="aiu-reset">No AI used this month.</p>') +
            (cost.untracked ? '<p class="aiu-reset">' + fmt(cost.untracked) + (cost.untracked === 1 ? ' use' : ' uses') + ' from before tokens were kept are not priced.</p>' : '') +
            '</section>' : '');
        if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
      }).catch(function (e) { UI.failLine(host, 'AI usage', said(e), paint); });
    };
    var setEditing = function (on) {
      editing = on;
      saveBtn.hidden = !on; unedit.hidden = !on; closeBtn.hidden = on;
      say(m, '', '');
      var sec = host.querySelector('.aiu-std');
      if (!sec) return;
      sec.outerHTML = stdHtml();
      sec = host.querySelector('.aiu-std');
      if (on) {
        var sw = sec.querySelector('.switch');
        sw.addEventListener('click', function () { sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true')); });
        var f = sec.querySelector('.aiu-num');
        if (f && !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) f.focus();
        if (sec.scrollIntoView) sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    var setLimit = function (jobs) {
      var fails = [];
      return jobs.reduce(function (chain, j) {
        return chain.then(function () {
          return db.rpc('ai_draft_set_limit', { p_scope: j.scope, p_daily: j.daily }).then(function (res) {
            var out = res.data || {};
            if (res.error || out.error) fails.push(res.error ? said(res.error) : out.error === 'denied' ? 'You do not have permission to set AI limits. Please ask an admin.'
              : out.error === 'bad-limit' ? 'Enter a whole number from 0 to 500.' : said(out.error));
          });
        });
      }, Promise.resolve()).then(function () {
        /* A refusal keeps the figures in their fields and says every one
           refused (the overnight review, 2026-11-10). */
        saveBtn.disabled = false;
        if (fails.length) { say(m, fails.filter(function (x, i) { return fails.indexOf(x) === i; }).join(' '), 'err'); return; }
        setEditing(false);
        say(m, 'Saved.', 'ok');
        paint();
      }).catch(function (e) { saveBtn.disabled = false; say(m, said(e), 'err'); });
    };
    var whole = function (x) { return /^\d{1,3}$/.test(x) && Number(x) <= 500; };
    unedit.onclick = function () { setEditing(false); };
    saveBtn.onclick = function () {
      var bad = null, jobs = [];
      Array.prototype.forEach.call(host.querySelectorAll('.aiu-std .aiu-num'), function (f) {
        var k = f.getAttribute('data-k'), x = String(f.value).trim();
        if (!whole(x)) { bad = bad || f; return; }
        if (Number(x) !== lim(k)) jobs.push({ scope: k, daily: Number(x) });
      });
      if (bad) { say(m, 'Enter a whole number from 0 to 500.', 'err'); bad.focus(); return; }
      var sw = host.querySelector('.aiu-std .switch'), per = sw.getAttribute('aria-checked') === 'true' ? 1 : 0;
      if (per !== (lim('per_report') > 0 ? 1 : 0)) jobs.push({ scope: 'per_report', daily: per });
      if (!jobs.length) { setEditing(false); say(m, 'No change.', 'mute'); return; }
      saveBtn.disabled = true;
      setLimit(jobs);
    };
    host.addEventListener('click', function (e) {
      if (e.target.closest('[data-a="limits"]')) { if (d) setEditing(true); return; }
      var row = e.target.closest('.aiu-tr[data-person]');
      if (!row || !d) return;
      var p = (d.people || []).filter(function (x) { return x.id === row.getAttribute('data-person'); })[0];
      if (!p) return;
      /* A person's own figure for each use; empty is the standard. */
      window.ADspaceConfirm.ask({
        title: 'Limits for ' + p.name, go: 'Save',
        check: function (v) { return Object.keys(v).some(function (k) { var x = String(v[k] == null ? '' : v[k]).trim(); return x !== '' && !whole(x); }) ? 'Enter a whole number from 0 to 500.' : ''; },
        fields: AI_USES.map(function (u, i) {
          var own = (p.own || {})[u[0]];
          return { name: u[0], label: u[1], type: 'number', min: '0', required: false, half: i < 6,
            value: own != null ? String(own) : '', placeholder: 'Standard, ' + lim(u[0]),
            note: fmt((p.used || {})[u[0]] || 0) + ' used today' };
        })
      }, function (v) {
        var jobs = [];
        AI_USES.forEach(function (u) {
          var x = String(v[u[0]] == null ? '' : v[u[0]]).trim(), want = x === '' ? null : Number(x);
          var was = (p.own || {})[u[0]];
          if (want !== (was == null ? null : was)) jobs.push({ scope: p.id + ':' + u[0], daily: want });
        });
        if (!jobs.length) { say(m, 'No change.', 'mute'); return; }
        setLimit(jobs);
      });
    });
    say(m, '', '');
    saveBtn.hidden = true; unedit.hidden = true; closeBtn.hidden = false; editing = false;
    paint();
    window.ADspaceSheet.show(box, { opener: opener });
  }

  // ---- The Reports route: every client's reports, by where each stands ------
  var hub = { rows: [], clients: [], byClient: {}, wired: false };
  var HUB_BANDS = [
    ['draft', 'Drafts'], ['review', 'In review'], ['confirmed', 'Confirmed'], ['published', 'Published']
  ];
  function showEditor() {
    st.host = $('rhEdit');
    if ($('rhHub')) $('rhHub').hidden = true;
    if (st.host) st.host.hidden = false;
  }
  function showList() {
    if ($('rhHub')) $('rhHub').hidden = false;
    if ($('rhEdit')) { $('rhEdit').hidden = true; $('rhEdit').innerHTML = ''; }
    st.open = null; st.step = '';
  }
  /* The route: the list, or one report where the address names one. */
  function enterHub() {
    var list = $('rhList');
    if (!list) return;
    var want = new URLSearchParams(location.search).get('report');
    if (!hub.wired) {
      hub.wired = true;
      $('rhFind').addEventListener('input', paintHub);
      $('rhKind').addEventListener('change', paintHub);
      $('rhPeriod').addEventListener('change', paintHub);
      var strip = $('rhTabs');
      strip.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.tab');
        if (b) { hub.tab = b.getAttribute('data-tab'); if (hub.pick) hub.pick = {}; paintHub(); if (bridge.setUrl) bridge.setUrl(); }
      });
      strip.addEventListener('keydown', function (e) {
        var tabs = Array.prototype.slice.call(strip.querySelectorAll('.tab:not([hidden])'));
        var i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
        if (to === null || !tabs[to]) return;
        e.preventDefault();
        tabs[to].click(); tabs[to].focus();
      });
      $('rhNew').addEventListener('click', function () { newSheet($('rhNew')); });
      /* The bar's ⋯, an admin's: Draft with AI usage. */
      var mw = $('rhMoreWrap'), mb = $('rhMoreBtn'), mm = $('rhMore');
      if (mw && mb && mm) {
        var shutM = function () { mm.hidden = true; mb.setAttribute('aria-expanded', 'false'); };
        mb.addEventListener('click', function (e) {
          e.stopPropagation();
          var open = mm.hidden;
          mm.hidden = !open;
          mb.setAttribute('aria-expanded', String(open));
          if (open && window.ADspaceMenu) window.ADspaceMenu.place(mb, mm);
        });
        document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#rhMoreWrap')) shutM(); });
        if (window.ADspaceMenu && window.ADspaceMenu.onScroll) window.ADspaceMenu.onScroll(shutM);
        mm.addEventListener('click', function (e) {
          var it = e.target.closest('.kmenu-item');
          if (!it) return;
          shutM();
          if (it.getAttribute('data-a') === 'aiuse') aiUseSheet(mb);
          if (it.getAttribute('data-a') === 'select') setPicking(true);
        });
      }
      $('rhBulkAll').addEventListener('change', function () {
        var on = this.checked;
        hub.pick = {};
        if (on) (hub.mine || []).forEach(function (r) { hub.pick[r.id] = 1; });
        paintHub();
      });
      $('rhBulkDone').addEventListener('click', function () { setPicking(false); });
      $('rhBulkPdf').addEventListener('click', bulkPdf);
      $('rhBulkSent').addEventListener('click', bulkSent);
      $('rhBulkPublish').addEventListener('click', bulkPublish);
    }
    /* The bar's ⋯: AI usage, Reports: AI usage and limits (an admin's by
       default, 2026-10-07). */
    var aiMay = Boolean(bridge.may && bridge.may('reports.ai', 'work'));
    /* Select is everybody's who reads reports: Download asks no more. */
    if ($('rhMoreWrap')) $('rhMoreWrap').hidden = false;
    if ($('rhMore')) {
      var aiIt = $('rhMore').querySelector('[data-a="aiuse"]');
      if (aiIt) aiIt.hidden = !aiMay;
    }
    // One item alone stands as its own button (the user, 2026-11-17).
    if ($('rhMoreWrap') && window.ADspaceMenu && window.ADspaceMenu.solo) window.ADspaceMenu.solo($('rhMoreWrap'));
    $('rhKind').innerHTML = '<option value="">All types</option>' + TYPES.map(function (t) { return '<option value="' + t.key + '">' + esc(t.name) + '</option>'; }).join('');
    $('rhNew').hidden = !may('work');
    loadClients();
    var wantTab = new URLSearchParams(location.search).get('tab');
    if (HUB_BANDS.some(function (bd) { return bd[0] === wantTab; })) hub.tab = wantTab;
    if (want) { openReport(want, true); return; }
    showList();
    UI.skeleton(list, 4);
    hubRead().then(function (r) {
      if (r.error) { UI.failLine(list, 'reports', said(r.error), enterHub); return; }
      hub.rows = r.data || [];
      Promise.all([clientsReady, loadNames()]).then(paintHub);
    });
  }
  var clientsReady = Promise.resolve();
  function loadClients() {
    clientsReady = db.from('clients').select('id, name, slug, stage, client_code, white_label, logo_url').order('name', { ascending: true }).then(function (c) {
      var all = c.data || [];
      hub.byClient = {};
      all.forEach(function (x) { hub.byClient[x.id] = x; });
      /* A report is started for a client engaged now: Active only. */
      hub.clients = all.filter(function (x) { return x.stage === 'active'; }).sort(F.byClient);
    });
  }
  /* The list (the user, 2026-10-05: "still missing the sliding tab", and
     after 35 months of 10 clients a run of 350 reports): one tab a stage,
     each with its count, the list under it in cards by the month a report
     covers, newest first. Published is held to a period (the last three
     months unless chosen), so it never grows into one long list; a search
     looks through every report, whatever the tab and the period. */
  var PERIOD_MONTHS = { '3m': 3, '12m': 12, year: 0, all: -1 };
  function monthKey(r) { return String(r.period_start || '').slice(0, 7); }
  function monthName(k) {
    if (!k) return 'No period';
    return ADspaceClock.month(k, { long: true }) || k;
  }
  function inPeriod(r, p) {
    var n = PERIOD_MONTHS[p];
    if (n === -1 || n == null) return true;
    var now = ADspaceClock.today();
    var from = n === 0 ? now.slice(0, 4) + '-01' : ADspaceClock.addMonths(now, -n);
    return monthKey(r) >= from;
  }
  function paintHub() {
    var list = $('rhList'), strip = $('rhTabs');
    if (!list || !strip) return;
    var q = ($('rhFind').value || '').trim().toLowerCase();
    var kind = $('rhKind').value;
    var period = $('rhPeriod').value || '3m';
    var rows = hub.rows.filter(function (r) {
      if (kind && r.kind !== kind) return false;
      if (!q) return true;
      var c = hub.byClient[r.client_id] || {};
      return (String(c.name || '') + ' ' + String(r.brand_name || '') + ' ' + String(c.client_code || '') + ' ' + periodWord(r.period_start, r.period_end) + ' ' + (TYPE_WORD[r.kind] || '')).toLowerCase().indexOf(q) > -1;
    });
    var byTab = {};
    HUB_BANDS.forEach(function (bd) {
      byTab[bd[0]] = rows.filter(function (r) {
        return r.status === bd[0] && (bd[0] !== 'published' || q || inPeriod(r, period));
      });
    });
    /* The tab chosen stays; opened first on the stage with the most to do
       next (Drafts, then In review, Confirmed, Published), and a search
       that finds nothing here moves to the first stage where it does. */
    if (!hub.tab || (q && !byTab[hub.tab].length)) {
      hub.tab = (HUB_BANDS.filter(function (bd) { return byTab[bd[0]].length; })[0] || HUB_BANDS[0])[0];
    }
    strip.hidden = !hub.rows.length;
    strip.innerHTML = HUB_BANDS.map(function (bd) {
      var on = bd[0] === hub.tab, n = byTab[bd[0]].length;
      return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-tab="' + bd[0] + '" id="rhTab-' + bd[0] + '"' +
        ' aria-selected="' + on + '" aria-controls="rhList" tabindex="' + (on ? 0 : -1) + '">' +
        '<span>' + esc(bd[1]) + '</span><span class="tab-n"' + (n ? '' : ' hidden') + '>' + n + '</span></button>';
    }).join('');
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(strip);
    /* The period is a question only Published asks, and a search sets it aside. */
    $('rhPeriod').hidden = hub.tab !== 'published' || Boolean(q);
    list.setAttribute('aria-labelledby', 'rhTab-' + hub.tab);
    var mine = byTab[hub.tab];
    hub.mine = mine;
    paintBulk();
    /* The count is the tab's: the reports on show of those the tab holds
       (2026-10-27, RPT-12: "4 of 5" stood on every tab). */
    var tabAll = hub.rows.filter(function (r) { return r.status === hub.tab && (hub.tab !== 'published' || q || inPeriod(r, period)); }).length;
    $('rhCount').textContent = !mine.length ? '' : mine.length === tabAll ? plural(mine.length, 'report') : mine.length + ' of ' + tabAll;
    list.innerHTML = '';
    if (!hub.rows.length) {
      UI.emptyLine(list, 'No reports.', may('work') ? 'New report' : null, may('work') ? function () { newSheet($('rhNew')); } : null);
      return;
    }
    if (!rows.length) { UI.emptyLine(list, 'No matches.', 'Clear search', function () { $('rhFind').value = ''; $('rhKind').value = ''; paintHub(); }); return; }
    if (!mine.length) {
      if (hub.tab === 'published' && period !== 'all') {
        UI.emptyLine(list, 'None published in this period.', 'Show all', function () { $('rhPeriod').value = 'all'; paintHub(); });
      } else UI.emptyLine(list, 'No reports.');
      return;
    }
    var GRP = window.ADspaceGroup;
    var months = [];
    mine.forEach(function (r) { var k = monthKey(r); if (months.indexOf(k) < 0) months.push(k); });
    months.sort().reverse();
    months.forEach(function (k, i) {
      /* Within a month: on Published, those not yet sent first; then by
         the name each row reads, A to Z (2026-11-03: rows of one period had
         no order of their own). */
      var nameOf = function (r) { return String((r.brand_id && r.brand_name) || (hub.byClient[r.client_id] || {}).name || ''); };
      var inMonth = mine.filter(function (r) { return monthKey(r) === k; }).sort(function (a, b) {
        var sa = hub.tab === 'published' && !a.sent_on ? 0 : 1, sb = hub.tab === 'published' && !b.sent_on ? 0 : 1;
        return (sa - sb) || nameOf(a).localeCompare(nameOf(b), 'en', { sensitivity: 'base' });
      });
      var wholeMonth = function (r) {
        var a0 = String(r.period_start || '').slice(0, 10), b0 = String(r.period_end || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-01$/.test(a0) || a0.slice(0, 7) !== b0.slice(0, 7)) return false;
        var y = Number(a0.slice(0, 4)), m = Number(a0.slice(5, 7));
        return Number(b0.slice(8, 10)) === new Date(Date.UTC(y, m, 0)).getUTCDate();
      };
      list.appendChild(GRP.section({
        route: 'reports', key: hub.tab + ':' + k, name: monthName(k), count: inMonth.length,
        /* Published keeps its newest month open and the rest shut; the
           working stages are short and open. A search opens every card. */
        shut: q ? false : GRP.shut('reports', hub.tab + ':' + k, hub.tab === 'published' && i > 0, months.length === 1),
        table: function () {
          var picking = Boolean(hub.pick);
          /* The card names the month; a row names its span only where it is
             not that whole month (2026-10-20, RPT-9). */
          var t = GRP.table('rh-row' + (picking ? ' is-picking' : ''), (picking ? [''] : []).concat(['Client', 'Version', 'Updated', '']));
          GRP.more(t, inMonth, 30, 'reports', function (r) {
            var c = hub.byClient[r.client_id] || {};
            /* Picking, the row is its tick: a press anywhere on it ticks it. */
            var b2 = document.createElement(picking ? 'label' : 'button');
            if (!picking) b2.type = 'button';
            b2.className = 'crm-row rh-row' + (picking ? ' is-picking' + (hub.pick[r.id] ? ' is-picked' : '') : '');
            /* A white-label report is named by its brand and marked so,
               the client it is billed to under it (2026-10-07). */
            var wl = r.brand_id && r.brand_name;
            b2.innerHTML = (picking ? '<span class="rh-pick"><input class="trow-pick" type="checkbox"' + (hub.pick[r.id] ? ' checked' : '') +
                ' aria-label="Select ' + esc((wl ? r.brand_name : (c.name || '')) + ' ' + periodWord(r.period_start, r.period_end)) + '"></span>' : '') +
              /* Led by the client's logo (a white-label brand's initials), as
                 every list a client heads (2026-11-10). */
              '<span class="rp-name cl-lead">' + (window.ADspaceAdmin && window.ADspaceAdmin.clientMark
                ? window.ADspaceAdmin.clientMark(wl ? { name: r.brand_name } : c, wl ? null : r.client_id) : '') +
              '<span class="cl-who"><span class="rp-line"><b>' + esc(wl ? r.brand_name : (c.name || '')) +
                (!wl && window.ADspaceAdmin && window.ADspaceAdmin.vic(r.client_id) ? '<span class="sr">, VIC, Very Important Client</span>' : '') + '</b>' +
                (wl && window.ADspaceAdmin ? window.ADspaceAdmin.vicTag(r.client_id, true) : '') + (wl ? '<span class="chip rp-wl">White label</span>' : '') +
                (r.on_request ? '<span class="chip rp-wl">On request</span>' : '') +
                '</span><small>' + esc((wl ? (c.name || '') + ' · ' : '') + (TYPE_WORD[r.kind] || '') +
                (r.status === 'review' && r.reviewer_id && nameOf(r.reviewer_id) ? ' · With ' + nameOf(r.reviewer_id) : '') +
                (wholeMonth(r) ? '' : ' · ' + periodWord(r.period_start, r.period_end)) +
                '') + (r.status === 'published' ? '<span class="rh-sentin">' + esc(r.sent_on ? ' · Sent ' + dayWord(r.sent_on) : ' · Not sent') + '</span>' : '') + '</small></span></span>' +
              /* On a narrow pane Sent or Not sent takes the right column, never
                 cut off the end of the name's line (2026-10-27, RPT-11). */
              (r.status === 'published' ? '<span class="rp-ver rh-sent">' + esc(r.sent_on ? 'Sent ' + dayWord(r.sent_on) : 'Not sent') + '</span>' : '') +
              '<span class="rp-ver rh-vno">v' + r.version_no + '</span>' +
              '<span class="rp-ver rh-upd">' + esc(stampWord(r.updated_at)) + '</span>' +
              '<span class="rp-go" aria-hidden="true">' + ICON.go + '</span>';
            if (picking) {
              b2.querySelector('input').addEventListener('change', function () {
                if (this.checked) hub.pick[r.id] = 1; else delete hub.pick[r.id];
                b2.classList.toggle('is-picked', this.checked);
                paintBulk();
              });
            } else b2.addEventListener('click', function () { openReport(r.id); });
            return b2;
          });
          return t;
        }
      }));
    });
  }

  /* SELECT (the user, 2026-10-06: "most of the sections are missing the
     select button ... esp Report"): Select reports in the bar's ⋯ turns each
     row into its tick; the bar under the tabs counts them and offers what
     the tab's reports can take together, each through the function one
     report uses and re-checked there: Download on every tab, Mark as sent on
     Published (Reports at Work, one day for all, with Undo), Publish to
     client on Confirmed (Full Access). What is refused is counted and said. */
  function setPicking(on) {
    hub.pick = on ? {} : null;
    say($('rhBulkMsg'), '');
    paintHub();
  }
  function picked() { return (hub.mine || []).filter(function (r) { return hub.pick && hub.pick[r.id]; }); }
  function paintBulk() {
    var bar = $('rhBulk');
    if (!bar) return;
    bar.hidden = !hub.pick || !(hub.rows || []).length;
    if (bar.hidden) return;
    var ids = (hub.mine || []).map(function (r) { return r.id; });
    Object.keys(hub.pick).forEach(function (id) { if (ids.indexOf(id) < 0) delete hub.pick[id]; });
    var n = Object.keys(hub.pick).length;
    $('rhBulkCount').textContent = n + ' selected';
    var all = $('rhBulkAll');
    all.checked = n > 0 && n === ids.length;
    all.indeterminate = n > 0 && n < ids.length;
    all.setAttribute('aria-label', n && n === ids.length ? 'Clear selection' : 'Select every report in this tab');
    /* The acts a ticked report can take are drawn only once one is ticked,
       never greyed (DESIGN.md §4, several records at once; ux-audit RPT-1). */
    $('rhBulkPdf').hidden = !n;
    $('rhBulkSent').hidden = !n || hub.tab !== 'published' || !may('work');
    $('rhBulkPublish').hidden = !n || hub.tab !== 'confirmed' || !may('manage');
  }
  /* The list read whole, a thousand at a time: a read answers 1,000 rows
     at most, and the reports past it were left out without a word. Ordered
     to the id too, so a page boundary never repeats or drops a row (audit
     2026-11-15; as js/scripts.js reads). */
  function hubRead() {
    return window.ADspaceAPI.readPages(function () {
      return db.from('sm_reports').select('id, kind, title, client_id, period_start, period_end, status, version_no, updated_at, reviewer_id, brand_id, brand_name, sent_on, on_request')
        .order('period_start', { ascending: false }).order('id');
    });
  }
  /* Read the list again after an act, keeping the ticks that still stand. */
  function rereadHub() {
    return hubRead().then(function (r) {
        if (!r.error) hub.rows = r.data || [];
        paintHub();
      });
  }
  /* One report after another, so a refusal is named against its report. */
  function eachOf(rows, act) {
    var out = { ok: [], bad: [] };
    return rows.reduce(function (p, r) {
      return p.then(function () {
        return Promise.resolve(act(r)).then(function (err) { (err ? out.bad : out.ok).push({ r: r, err: err }); })
          .catch(function (e) { out.bad.push({ r: r, err: said(e) }); });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function nameOfRow(r) {
    var c = hub.byClient[r.client_id] || {};
    return (r.brand_id && r.brand_name ? r.brand_name : (c.name || 'A report')) + ' ' + periodWord(r.period_start, r.period_end);
  }
  function badWord(out) {
    return out.bad.length ? ' ' + out.bad.length + ' not: ' + out.bad.slice(0, 3).map(function (x) { return nameOfRow(x.r) + ' (' + x.err + ')'; }).join(', ') + (out.bad.length > 3 ? '…' : '') + '.' : '';
  }
  function bulkSent() {
    var rows = picked().filter(function (r) { return r.status === 'published'; });
    if (!rows.length) return;
    var today = ADspaceClock.today();
    var from = rows.reduce(function (a, r) { return r.period_start > a ? r.period_start : a; }, '');
    window.ADspaceConfirm.ask({ title: 'Mark ' + plural(rows.length, 'report') + ' as sent?', go: 'Save',
      fields: [{ name: 'day', label: 'Sent on', type: 'date', value: today, min: from, max: today, required: true }] },
      function (v) {
        var day = v && v.day;
        var before = {};
        rows.forEach(function (r) { before[r.id] = r.sent_on || null; });
        eachOf(rows, function (r) {
          return db.rpc('sm_report_sent', { p_id: r.id, p_on: day }).then(function (res) {
            var d = res.data || {};
            return res.error || d.error ? (d.error === 'bad-date' ? 'the day is before its period' : said(res.error || d)) : null;
          });
        }).then(function (out) {
          setPicking(false);
          rereadHub().then(function () {
            say($('rhBulkMsg'), badWord(out).trim(), out.bad.length ? 'warn' : '');
            if (!out.ok.length) return;
            undoBar(plural(out.ok.length, 'report') + ' marked as sent.', $('rhBulk'), function () {
              eachOf(out.ok.map(function (x) { return x.r; }), function (r) {
                return db.rpc('sm_report_sent', { p_id: r.id, p_on: before[r.id] }).then(function (res) { var d = res.data || {}; return res.error || d.error ? said(res.error || d) : null; });
              }).then(function (back) { rereadHub().then(function () { say($('rhBulkMsg'), back.bad.length ? badWord(back).trim() : 'Undone.', back.bad.length ? 'warn' : 'ok'); }); });
            });
          });
        });
      });
  }
  function bulkPublish() {
    var rows = picked().filter(function (r) { return r.status === 'confirmed'; });
    if (!rows.length) return;
    window.ADspaceConfirm.ask({ title: 'Publish ' + plural(rows.length, 'report') + ' to the client portal?',
      body: 'Each client will be able to read and download theirs in their portal.', go: 'Publish' },
      function () {
        var unkept = 0;
        eachOf(rows, function (r) {
          return db.rpc('sm_report_publish', { p_id: r.id }).then(function (res) {
            var d = res.data || {};
            if (res.error || d.error) return said(res.error || d);
            /* Each version's PDF is kept as it goes out (2026-10-07). */
            return keepPublished(d.version_id, r.client_id).catch(function () { unkept++; }).then(function () { return null; });
          });
        }).then(function (out) {
          setPicking(false);
          rereadHub().then(function () {
            say($('rhBulkMsg'), (out.ok.length ? plural(out.ok.length, 'report') + ' published.' : '') + badWord(out) +
              (unkept ? ' PDF not kept for ' + plural(unkept, 'report') + '.' : ''), out.bad.length || unkept ? 'warn' : 'ok');
          });
        });
      });
  }
  /* Each file under its own name, one after another: a browser may ask once
     whether the page may save several. */
  function bulkPdf() {
    var rows = picked();
    if (!rows.length) return;
    var btn = $('rhBulkPdf'), i = 0;
    btn.disabled = true;
    eachOf(rows, function (r) {
      i++;
      say($('rhBulkMsg'), 'Downloading ' + i + ' of ' + rows.length + '…');
      /* A published report: the file kept as it went out. */
      var get = r.status === 'published'
        ? db.from('sm_report_versions').select('id, version_no, published_at, withdrawn_at, file_key, file_at').eq('report_id', r.id).order('version_no', { ascending: false }).then(function (x) {
            if (x.error) throw new Error(x.error.message);
            var live = (x.data || []).filter(function (v) { return !v.withdrawn_at; })[0];
            if (!live) throw new Error('no published version');
            return versionFile(live, r.client_id, function () { return versionSnap(live.id); }, fileNameOf(r, (hub.byClient[r.client_id] || {}).name))
              .then(function (f) { return handOver(f, null); });
          })
        : db.rpc('sm_report_snapshot', { p_id: r.id, p_final: false }).then(function (x) {
            if (x.error || (x.data && x.data.error)) throw new Error(x.error ? x.error.message : x.data.error);
            return saveFile(x.data, null);
          });
      return get.then(function () {
        return new Promise(function (ok) { setTimeout(function () { ok(null); }, 350); });
      });
    }).then(function (out) {
      btn.disabled = false;
      say($('rhBulkMsg'), (out.ok.length ? plural(out.ok.length, 'file') + ' downloaded.' : '') + badWord(out), out.bad.length ? 'warn' : 'ok');
    });
  }

  /* A published report's file as the client portal hands it over: its
     newest version not withdrawn, the kept file where it stands, else drawn
     from that version's snapshot (WhatsApp's composer attaches it). */
  function keptPdf(reportId) {
    return Promise.all([
      db.from('sm_reports').select('id, client_id, kind, title, period_start, period_end, brand_id, brand_name, status').eq('id', reportId).maybeSingle(),
      db.from('sm_report_versions').select('id, version_no, published_at, withdrawn_at, file_key, file_at').eq('report_id', reportId).order('version_no', { ascending: false })
    ]).then(function (got) {
      if (got[0].error || got[1].error || !got[0].data) throw new Error('not-found');
      var r = got[0].data;
      var live = (got[1].data || []).filter(function (v) { return v.published_at && !v.withdrawn_at; })[0];
      if (r.status !== 'published' || !live) throw new Error('not-published');
      return db.from('clients').select('id, name').eq('id', r.client_id).maybeSingle().then(function (c) {
        var name = fileNameOf(r, c.data && c.data.name);
        return versionFile(live, r.client_id, function () { return versionSnap(live.id); }, name);
      });
    });
  }

  window.ADspaceReports = {
    clientFile: clientFile, parseRows: parseRows, readDate: readDate, parseAdRows: parseAdRows, keptPdf: keptPdf,
    /* The address while the section is open: the report, and the step where
       it is not the one the report would open on anyway. */
    urlState: function () {
      if (!st.open || !st.open.id) return { tab: hub.tab && hub.tab !== 'draft' ? hub.tab : '' };
      return { report: st.open.id, step: st.open.client_id ? st.step : '' };
    },
    enterHub: enterHub,
    /* AI usage and limits, opened from the Settings page (2026-10-10). */
    /* Today's AI uses over the team's limit, the Settings row's line
       (2026-10-14, ux-audit SET-7): the usage page's own figures. */
    aiToday: function () {
      return db.rpc('ai_draft_usage').then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) throw (r.error || new Error(d.error));
        return (d.people || []).reduce(function (t, p) {
          AI_USES.forEach(function (u) { t.used += (p.used || {})[u[0]] || 0; t.cap += (p.cap || {})[u[0]] || 0; });
          return t;
        }, { used: 0, cap: 0 });
      });
    },
    aiUsage: function (opener) { if (bridge.may && bridge.may('reports.ai', 'work')) aiUseSheet(opener); }
  };
  if (bridge.reportsReady) bridge.reportsReady();
})();

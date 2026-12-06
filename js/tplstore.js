/*
 * The template store's editor (Settings › Templates, 2026-11-29; the
 * Settings review approved by the user: "Settings as recommended").
 *
 * One sheet (`#tsSheet`) a kind of wording the store holds and no other
 * screen edits (the Letter of Offer, quotation terms, HR documents, consent
 * lines, first-visit guides, performance and ad report wording, AI prompts):
 * the kind's wordings as a list, each opening its words. At Business
 * settings Work the words are read only (`.readfield`); at Manage a save is
 * a new version from a day, today or later (`template_draft_save`, then
 * `template_publish`): a live version is never edited, and the one before
 * stays for the days before. A planned version reads its day on the list.
 */
(function () {
  'use strict';
  var db = window.ADspaceAPI.client;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function may(level) { return Boolean(window.ADspaceAdmin && window.ADspaceAdmin.may && window.ADspaceAdmin.may('team.settings', level)); }
  var PEN = window.ADspaceIcons.glyph('pen');
  var BACK = window.ADspaceIcons.glyph('back');
  var LANG = { en: 'English', zh: '中文' };

  /* A refusal in the team's words (CLAUDE.md §2). */
  var SAID = {
    denied: window.ADspaceWords.line.noSettings,
    'bad-body': 'Enter the wording, up to 20,000 characters.',
    'bad-subject': 'Enter a title of up to 200 characters.',
    past: 'Choose today or a later date.',
    'bad-date': 'Choose the date it applies from.',
    live: 'This version is already in use. Refresh the page.'
  };
  function said(d) {
    if (d.error === 'unknown-field') return window.ADspaceWords.line.unknownField(d.field, d.fields);
    if (d.error === 'before-current') return 'Choose ' + window.ADspaceClock.date(d.from) + ' or a later date, when the next version starts.';
    return SAID[d.error] || 'Not saved. Please try again.';
  }

  var ts = { kind: '', title: '', rows: null, err: '', key: '', lang: 'en', find: '', done: null };

  /* A wording's name from its key: the kind's own prefix left off, each
     part in words (hr.contract.annual-leave → Contract · Annual leave). */
  var PREFIX = { letter: ['letter.'], 'quotation-terms': ['quotation.', 'quote.'], 'hr-document': ['hr.'], consent: ['consent.'], guide: ['guide.'],
    performance: ['performance.'], 'ad-report': ['ad-report.'], 'ai-prompt': ['ai.'], 'asset-terms': ['asset.'] };
  /* The quotation page's own words (quote.*) read as its page's. */
  var LEAD = { 'quote.': 'Quotation portal · ' };
  /* Each wording's name (#1776 item 13): what it is, in a colleague's
     words, never its key. A key added to the store with no name here
     reads from its key until it is named. */
  var LABEL = {
    'ai.portal-agent.system': 'Assistant',
    'ai.morning-watch.system': 'Morning suggestions',
    'ai.analytics-read.system': 'Analytics summary',
    'ai.brand-analysis.system': 'Brand analysis',
    'ai.caption-draft.system': 'Caption draft',
    'ai.caption-draft.safe': 'Caption draft for rednote',
    'ai.checklist-draft.system': 'Client checklist draft',
    'ai.report-draft.system': 'Ad report commentary',
    'ai.report-draft.social-system': 'Social media report commentary',
    'ai.report-draft.check': 'Report commentary check',
    'ai.report-draft.next': 'Next Batch suggestions',
    'ai.report-draft.shared': 'Report commentary tone',
    'ai.report-draft.avoid': 'Words never used about our work',
    'ai.report-draft.zh': 'Report commentary in Chinese',
    'ai.report-draft.zh-ask': 'Report commentary in Chinese, reminder at the start',
    'ai.script-draft.system': 'Video script draft',
    'ai.script-draft.review': 'Video script review',
    'ai.script-draft.safe': 'Video script for rednote',
    'ai.script-pictures.system': 'Storyboard pictures',
    'ad-report.glossary': 'Ad terms link',
    'ad-report.not-ranked': 'Ad not ranked',
    'ad-report.performance.lead': 'How ads are ranked',
    'ad-report.read': 'How to read this report',
    'ad-report.roas': 'Purchase value and ROAS',
    'ad-report.tax.both': 'Amount spent, Malaysian and Singapore accounts',
    'ad-report.tax.my': 'Amount spent, Malaysian account',
    'ad-report.tax.sg': 'Amount spent, Singapore account',
    'ad-report.variations': 'Creative variations',
    'ad-report.video': 'How to read the video figures',
    'asset.terms': 'Asset terms',
    'consent.careers-health': 'Written answers for a health reason',
    'consent.careers-health-note': 'Support for a health reason',
    'consent.careers-kept': 'Application kept until a date',
    'consent.careers-pool': 'No suitable opening, request to keep application',
    'consent.careers-privacy': 'Emailed code before a document is shown',
    'consent.careers-voice': 'Voice screening recording',
    'consent.details': 'Billing details confirmation',
    'consent.personnel': 'Employee record declaration',
    'consent.supplier': 'Supplier payment authorisation',
    'guide.analytics': 'Analytics',
    'guide.analytics.tab': 'Analytics charts',
    'guide.arrange': 'Arrange sections',
    'guide.campaigns': 'Creators',
    'guide.campaigns.payments': 'Creator payments',
    'guide.campaigns.record': 'A campaign',
    'guide.campaigns.roster': 'Creators List',
    'guide.clients': 'Clients',
    'guide.handbook': 'Handbook',
    'guide.links': 'Short Links',
    'guide.mine': 'My records',
    'guide.mine.checkin': 'Health check-in',
    'guide.mine.health': 'My health',
    'guide.overview': 'Dashboard',
    'guide.overview.team': 'Dashboard team view',
    'guide.phone': 'Sections on a phone',
    'guide.register': 'Documents',
    'guide.reports': 'Reports',
    'guide.reports.check': 'Report check and submit',
    'guide.reports.entry': 'A report',
    'guide.reports.review': 'Report review and publish',
    'guide.reports.text': 'Report commentary',
    'guide.review': 'Content Review',
    'guide.scripts': 'Video Scripts',
    'guide.services': 'Services',
    'guide.settings': 'Settings',
    'guide.suppliers': 'Suppliers',
    'guide.team': 'Team',
    'guide.team.health': 'Team health',
    'guide.team.hiring': 'Hiring',
    'guide.whatsapp': 'Messages',
    'guide.whatsapp.compose': 'New message',
    'guide.whatsapp.email': 'Email',
    'guide.whatsapp.templates': 'WhatsApp templates',
    'guide.work': 'My Work',
    'hr.contract.lead': 'Contract opening',
    'hr.contract.nature': 'Nature of work',
    'hr.contract.commencement': 'Start date',
    'hr.contract.place': 'Place of employment',
    'hr.contract.place-named': 'Place of employment, a named place',
    'hr.contract.place-office': 'Place of employment, our office',
    'hr.contract.probation': 'Probation',
    'hr.contract.probation-intern': 'Probation for an intern',
    'hr.contract.hours': 'Working hours',
    'hr.contract.rest-days': 'Rest days and public holidays',
    'hr.contract.salary': 'Salary, bonus and advance wages',
    'hr.contract.salary-basic': 'Basic salary',
    'hr.contract.salary-probation': 'Salary during probation',
    'hr.contract.salary-unset': 'Salary not yet set',
    'hr.contract.compensation': 'Compensation',
    'hr.contract.deductions': 'Deductions',
    'hr.contract.deductions-no-statutory': 'Deductions, no statutory contributions',
    'hr.contract.annual-leave': 'Annual leave',
    'hr.contract.sick-leave': 'Sick leave',
    'hr.contract.parental-leave': 'Paternity and maternity leave',
    'hr.contract.absence': 'Notice of sickness or absence',
    'hr.contract.confidentiality': 'Confidentiality',
    'hr.contract.conflict': 'Conflict of interest',
    'hr.contract.non-compete': 'Non-compete',
    'hr.contract.policies': 'Company policies',
    'hr.contract.changes': 'Changes to the terms',
    'hr.contract.breach': 'Breach and termination',
    'hr.contract.notice': 'Notice of termination',
    'hr.contract.ends': 'Contract end date',
    'hr.contract.close': 'Contract closing',
    'hr.declare': 'Candidate declaration',
    'hr.holidays.note': 'Applying for leave in advance',
    'hr.offer.lead': 'Offer opening',
    'hr.offer.reply': 'Offer reply by',
    'hr.offer.pending': 'Offer awaiting acceptance',
    'hr.offer.accepted': 'Offer accepted',
    'letter.offer.dear': 'Greeting',
    'letter.offer.dear-none': 'Greeting, no name',
    'letter.offer.intro': 'Opening',
    'letter.offer.term': 'Fees over the term',
    'letter.offer.term-once': 'Fees over the term, with one-time items',
    'letter.offer.plan': 'Fees over each service\'s period',
    'letter.offer.plan-once': 'Fees over each service\'s period, with one-time items',
    'letter.offer.valid': 'Valid until',
    'letter.offer.ask': 'Request to sign',
    'letter.offer.closing': 'Closing',
    'letter.offer.accept-title': 'Acceptance title',
    'letter.offer.accept': 'Acceptance',
    'letter.offer.accept-for': 'Accepted on behalf of',
    'letter.offer.sign-label': 'Signatory line',
    'letter.offer.your-company': 'Client named without a company',
    'performance.category.output': 'Role output quality',
    'performance.category.delivery': 'Delivery and reliability',
    'performance.category.accuracy': 'Accuracy and compliance',
    'performance.category.client': 'Client ownership',
    'performance.category.comms': 'Communication and collaboration',
    'performance.category.initiative': 'Initiative and improvement',
    'performance.path.development': 'Development path',
    'performance.path.accountability': 'Recovery path',
    'performance.print.issue-once': 'Each issue counted once',
    'performance.print.no-path': 'No path this month',
    'performance.print.path-limits': 'Recovery path reset and limits',
    'quotation.cover': 'Cover title',
    'quotation.lead': 'Opening',
    'quotation.acceptance': 'Acceptance',
    'quotation.notes.basis': 'Notes · Rate Card basis',
    'quotation.notes.validity': 'Notes · Validity',
    'quotation.notes.binding': 'Notes · When it becomes binding',
    'quotation.notes.binding-terms': 'Notes · When it becomes binding, with Service Terms',
    'quotation.notes.commitment': 'Notes · Total commitment',
    'quotation.notes.commitment-once': 'Notes · Total commitment, with one-time items',
    'quotation.notes.commitment-own': 'Notes · Total commitment by service',
    'quotation.notes.commitment-own-once': 'Notes · Total commitment by service, with one-time items',
    'quotation.notes.includes': 'Notes · What the monthly amount includes',
    'quotation.notes.includes-own': 'Notes · What the first month includes',
    'quotation.notes.once-items': 'Notes · One-time items',
    'quotation.notes.on-request': 'Notes · Quoted on request',
    'quotation.notes.ad-ways': 'Notes · How the ad budget is paid',
    'quotation.notes.budget-above': 'Notes · Ad budget above the Rate Card',
    'quotation.terms.basis': 'Terms · Rate Card basis',
    'quotation.terms.validity': 'Terms · Validity',
    'quotation.terms.agreement': 'Terms · Agreement',
    'quotation.terms.agreement-terms': 'Terms · Agreement, with Service Terms',
    'quotation.terms.fees': 'Terms · Total fees',
    'quotation.terms.fees-sst': 'Terms · Total fees with ' + window.ADspaceAgency.tax_label,
    'quotation.terms.fees-own': 'Terms · Total fees, each service\'s period',
    'quotation.terms.fees-own-sst': 'Terms · Total fees with ' + window.ADspaceAgency.tax_label + ', each service\'s period',
    'quotation.terms.ads': 'Terms · Ad budget paid first',
    'quotation.terms.ads-excluded': 'Terms · Ad budget not included',
    'quotation.terms.ad-ways': 'Terms · How the ad budget is paid',
    'quotation.terms.budget-above': 'Terms · Ad budget above the Rate Card',
    'quotation.terms.exclusions': 'Terms · Not included',
    'quotation.terms.on-request': 'Terms · Quoted on request',
    'quote.notes.basis': 'Quotation portal · Rate Card basis',
    'quote.notes.managed': 'Quotation portal · Ad budget managed',
    'quote.notes.ads': 'Quotation portal · Ad budget paid first',
    'quote.notes.pay': 'Quotation portal · Payment due',
    'quote.notes.pay-approve': 'Quotation portal · Payment due, subject to approval',
    'quote.ads.own.1': 'Quotation portal · Own ad account: billing',
    'quote.ads.own.2': 'Quotation portal · Own ad account: management',
    'quote.ads.pre.1': 'Quotation portal · Prepaid ad budget: first month',
    'quote.ads.pre.2': 'Quotation portal · Prepaid ad budget: following months',
    'quote.ads.pre.3': 'Quotation portal · Prepaid ad budget: unpaid',
    'quote.ads.term': 'Quotation portal · Ad budget on the invoice',
    'quote.ads.example': 'Quotation portal · Card fee example',
    'quote.sign.agree': 'Quotation portal · Signing agreement'
  };
  function nameOf(key) {
    if (LABEL[key]) return LABEL[key];
    var k = key, lead = '';
    (PREFIX[ts.kind] || []).some(function (p) { if (k.indexOf(p) === 0) { k = k.slice(p.length); lead = LEAD[p] || ''; return true; } return false; });
    return k.split('.').map(function (x) {
      x = x.replace(/[-_]/g, ' ');
      return x.charAt(0).toUpperCase() + x.slice(1);
    }).reduce(function (a, x) { return a ? a + ' · ' + x : lead + x; }, '');
  }
  function today() { return window.ADspaceClock.today(); }
  /* The version in force today for a key and a language, and one planned. */
  function inForce(key, lang) {
    var t = today(), best = null;
    (ts.rows || []).forEach(function (x) {
      if (x.key !== key || x.lang !== lang || x.status !== 'live' || x.effective_from > t) return;
      if (!best || x.effective_from > best.effective_from || (x.effective_from === best.effective_from && x.version > best.version)) best = x;
    });
    return best;
  }
  function planned(key, lang) {
    var t = today(), p = null;
    (ts.rows || []).forEach(function (x) {
      if (x.key === key && x.lang === lang && x.status === 'live' && x.effective_from > t && (!p || x.effective_from > p.effective_from)) p = x;
    });
    return p;
  }
  function keys() {
    var seen = {}, out = [];
    (ts.rows || []).forEach(function (x) { if (!seen[x.key]) { seen[x.key] = true; out.push(x.key); } });
    return out;
  }
  function langs(key) {
    return ['en', 'zh'].filter(function (l) { return (ts.rows || []).some(function (x) { return x.key === key && x.lang === l; }); });
  }

  function msg(text, tone) { var m = $('tsMsg'); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }

  function read() {
    return db.rpc('templates_list', {}).then(function (r) {
      var d = r.data || {};
      if (r.error) throw new Error(/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : 'The wording could not be loaded.');
      if (d.error) throw new Error(d.error === 'denied' ? window.ADspaceWords.line.noSettings : 'The wording could not be loaded.');
      return (d.rows || []).filter(function (x) { return x.kind === ts.kind; });
    });
  }

  function paintList(body) {
    var q = ts.find.toLowerCase().trim();
    var list = keys().filter(function (k) {
      if (!q) return true;
      var f = inForce(k, 'en') || inForce(k, 'zh') || {};
      return (nameOf(k) + ' ' + (f.subject || '') + ' ' + (f.body || '')).toLowerCase().indexOf(q) >= 0;
    });
    var find = keys().length > 6 ? '<div class="ts-find"><label class="sr" for="tsFind">Search wording</label>' +
      '<input class="input" type="search" id="tsFind" placeholder="Search" autocomplete="off" value="' + esc(ts.find) + '"></div>' : '';
    body.innerHTML = find + (list.length ? '<div class="stg-card ts-list">' + list.map(function (k) {
      var f = inForce(k, 'en') || inForce(k, 'zh') || {}, p = planned(k, 'en') || planned(k, 'zh');
      var first = String(f.subject || f.body || '').split('\n')[0];
      var meta = [first.length > 90 ? first.slice(0, 88).replace(/\s+\S*$/, '') + ' …' : first];
      if (p) meta.push('From ' + window.ADspaceClock.date(p.effective_from) + ': version ' + p.version);
      return '<div class="stg-row" data-ts="' + esc(k) + '"><div class="stg-what"><p class="stg-name">' + esc(nameOf(k)) + '</p>' +
        '<p class="stg-meta">' + esc(meta.join(' · ')) + '</p></div><div class="stg-ctl">' +
        '<button class="btn btn-sm" type="button" data-tk="' + esc(k) + '" aria-label="' + (may('manage') ? 'Edit ' : 'Open ') + esc(nameOf(k)) + '">' +
          (may('manage') ? PEN + 'Edit' : 'Open') + '</button></div></div>';
    }).join('') + '</div>' : '<p class="emptyline">' + (q ? 'No matching wording.' : 'No wording.') + '</p>');
  }

  function paintEdit(body) {
    var k = ts.key, l = ts.lang, f = inForce(k, l) || {}, p = planned(k, l), ls = langs(k), edit = may('manage');
    var strip = ls.length > 1 ? '<select class="select" id="tsLang" data-seg data-strip aria-label="Language">' + ls.map(function (x) {
      return '<option value="' + x + '"' + (x === l ? ' selected' : '') + '>' + LANG[x] + '</option>';
    }).join('') + '</select>' : '';
    var fields = (f.placeholders || []).length ? '<p class="hint">' + esc('Fields: ' + f.placeholders.map(function (x) { return '{' + x + '}'; }).join(', ')) + '</p>' : '';
    var ver = 'Version ' + (f.version || 1) + (f.effective_from ? ' · from ' + window.ADspaceClock.date(f.effective_from) : '') +
      (p ? ' · Version ' + p.version + ' from ' + window.ADspaceClock.date(p.effective_from) : '');
    var subj = f.subject ? (edit ? '<div class="field"><label class="field-label" for="tsSubject">Title</label>' +
        '<textarea class="input" id="tsSubject" rows="1" data-oneline>' + esc(f.subject) + '</textarea></div>'
      : '<div class="field"><p class="field-label">Title</p><p class="readfield">' + esc(f.subject) + '</p></div>') : '';
    var words = edit ? '<div class="field"><label class="field-label" for="tsBody">Wording</label>' +
        '<textarea class="textarea" id="tsBody" rows="6">' + esc(p ? p.body : f.body || '') + '</textarea>' + fields + '</div>'
      : '<div class="field"><p class="field-label">Words</p><p class="readfield">' + esc(f.body || '').replace(/\n/g, '<br>') + '</p>' + fields + '</div>';
    var from = edit ? '<div class="field"><label class="field-label" for="tsFrom">Applies from</label>' +
      '<input class="input" type="date" id="tsFrom" min="' + (p ? p.effective_from : today()) + '" value="' + (p ? p.effective_from : today()) + '"></div>' : '';
    body.innerHTML = '<button class="btn btn-sm btn-quiet ts-back" type="button" data-tsback>' + BACK + esc(ts.title) + '</button>' +
      strip + '<p class="stg-meta ts-ver">' + esc(ver) + '</p>' + subj + words + from;
    var sel = $('tsLang');
    if (sel) {
      if (window.ADspaceForm && window.ADspaceForm.segment) window.ADspaceForm.segment(sel);
      sel.addEventListener('change', function () { ts.lang = sel.value; msg(''); paint(); });
    }
    if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan(body);
    if (window.ADspaceGrow) window.ADspaceGrow.fit(body);
  }

  function paint() {
    var body = $('tsBody0');
    if (!body) return;
    var editing = Boolean(ts.key);
    $('tsHead').textContent = editing ? nameOf(ts.key) : ts.title;
    $('tsSave').hidden = !editing || !may('manage') || !ts.rows;
    $('tsCancel').textContent = editing && may('manage') ? 'Cancel' : 'Close';
    if (ts.err) { window.ADspaceState.failLine(body, ts.title, ts.err, function () { load(); }); return; }
    if (!ts.rows) { window.ADspaceState.skeleton(body, 4); return; }
    if (editing) paintEdit(body); else paintList(body);
  }

  function load() {
    ts.err = ''; ts.rows = null; paint();
    var kind = ts.kind;
    read().then(function (rows) { if (ts.kind === kind) { ts.rows = rows; paint(); } })
      .catch(function (e) { if (ts.kind === kind) { ts.err = (e && e.message) || ''; paint(); } });
  }

  /* A save is a new version from its day: drafted, then put live. A day
     the database refuses leaves no draft behind. */
  function save() {
    var b = $('tsSave'), k = ts.key, l = ts.lang, f = inForce(k, l) || {}, p = planned(k, l);
    var body = String(($('tsBody') || {}).value || '').trim(), subj = $('tsSubject') ? String($('tsSubject').value || '').trim() : (f.subject || '');
    var from = String(($('tsFrom') || {}).value || '');
    var base = p || f;
    if (body === String(base.body || '').trim() && subj === String(base.subject || '') && (!p || from === p.effective_from)) {
      window.ADspaceSheet.close(); return;
    }
    if (!body) { msg(SAID['bad-body']); return; }
    if (!from) { msg(SAID['bad-date']); return; }
    b.disabled = true;
    var draftId = null;
    db.rpc('template_draft_save', { p_id: null, p_key: k, p_kind: ts.kind, p_lang: l, p_subject: subj, p_body: body }).then(function (r) {
      var d = r.data || {};
      if (r.error) throw new Error(/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : 'Not saved. Try again.');
      if (d.error) throw new Error(said(d));
      draftId = d.id;
      return db.rpc('template_publish', { p_id: d.id, p_from: from });
    }).then(function (r) {
      var d = r.data || {};
      if (r.error) throw new Error('Not saved. Try again.');
      if (d.error) throw new Error(said(d));
      draftId = null;
      b.disabled = false;
      var when = from === today() ? 'from today' : 'from ' + window.ADspaceClock.date(from);
      ts.key = '';
      load();
      msg('Saved. Version ' + d.version + ' applies ' + when + '.', 'ok');
      if (ts.done) ts.done();
    }).catch(function (e) {
      b.disabled = false;
      msg((e && e.message) || 'Not saved. Try again.');
      if (draftId) db.rpc('template_draft_delete', { p_id: draftId }).catch(function () {});
    });
  }

  var wired = false;
  function wire() {
    if (wired) return;
    wired = true;
    $('tsCancel').addEventListener('click', function () {
      if (ts.key) { ts.key = ''; msg(''); paint(); return; }
      window.ADspaceSheet.close();
    });
    $('tsClose').addEventListener('click', function () { ts.key = ''; window.ADspaceSheet.close(); });
    $('tsSave').addEventListener('click', save);
    $('tsBody0').addEventListener('click', function (e) {
      if (e.target.closest('[data-tsback]')) { ts.key = ''; msg(''); paint(); return; }
      var b = e.target.closest('[data-tk]');
      if (b) { ts.key = b.getAttribute('data-tk'); ts.lang = langs(ts.key)[0] || 'en'; msg(''); paint(); var t = $('tsBody'); if (t) t.focus(); }
    });
    $('tsBody0').addEventListener('input', function (e) {
      if (e.target.id !== 'tsFind') return;
      ts.find = e.target.value;
      var at = e.target.selectionStart;
      paint();
      var f = $('tsFind');
      if (f) { f.focus(); try { f.setSelectionRange(at, at); } catch (x) { /* a search box keeps no caret in some browsers */ } }
    });
  }

  window.ADspaceTplStore = {
    open: function (o) {
      if (!may('work') || !$('tsSheet')) return;
      wire();
      ts.kind = o.kind; ts.title = o.title; ts.done = o.done || null; ts.key = ''; ts.find = ''; ts.lang = 'en';
      msg('');
      load();
      window.ADspaceSheet.show($('tsSheet'), { opener: o.opener });
    }
  };
})();

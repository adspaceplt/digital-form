/*
 * Document templates (DOCUMENT TEMPLATES, 2026-12-02; the user approved the
 * mockup on 2 Dec): each company builds its own documents on three preset
 * formats, Official letter, Standard and Standard for internal use.
 *
 *   manage(o)  Settings › Templates › Documents: the list (`#dtplSheet`:
 *              name, format, series, last used) and one template in its
 *              own sheet (`#dtplEdit`): name and language, format and
 *              signature block, number series, the recipient lines (an
 *              Official letter's alone), subject and body with the fields
 *              a press puts at the caret, and a preview drawn by the PDF's
 *              own pen (js/letters.js). Edit, Duplicate, Remove with Undo,
 *              at Documents: Document types (`register.types`).
 *   create(o)  Documents › New document (`#ndSheet`): a template and a
 *              client, the recipient from the client record and changeable,
 *              the subject, the reference (the next in the template's
 *              series, taken only at Issue), the date and Signed by;
 *              Preview, then Issue (`doc_template_issue`), filed in the
 *              Documents register.
 *
 * The words are the template store's (kind `document`): a change is a new
 * version from its day, and a document is filled from the version in force
 * on its own date.
 *
 * DOCUMENT TEMPLATE SIGNING (2026-12-05; the user approved mockup v2 on
 * 5 Dec): the template sheet runs in four steps (Format and language,
 * Content with the fields filled at issue, Signing and chops, Numbering),
 * each switch hidden where it cannot apply and the preview following it;
 * New document asks the fields the template names and the recipient's
 * email; once issued, a document opens its record (`record(o)`, `#drSheet`):
 * its facts, its next step and its status track (Draft, Issued, Awaiting
 * signature, Signed, Sealed). Mark as signed on paper takes the scan
 * (`#dpSheet`, `doc_sign_paper`, Undo where it happened); the sealed copy
 * is the pages as issued with the shared Record of this Document
 * (`ADspaceLetters.seal`, js/seal.js), kept once (`doc_seal`).
 */
(function () {
  'use strict';
  var API = window.ADspaceAPI, db = API && API.client;
  if (!db || !window.ADspaceWords) return;
  var W = window.ADspaceWords;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return W.esc(s); }
  function admin() { return window.ADspaceAdmin || {}; }
  function may(s, l) { var a = admin(); return Boolean(a.may && a.may(s, l)); }
  function today() { return window.ADspaceClock.today(); }
  function day(d) { return d ? window.ADspaceClock.date(String(d).slice(0, 10)) : ''; }
  var DOTS = window.ADspaceIcons.glyph('more');
  var LANG = { en: 'English', zh: '中文' };
  /* A template's format, who can use it, and the standard documents'
     names: this screen's words alone. */
  function docFormat(format, internal, signed) {
    return format === 'letter' ? 'Official letter' + (signed ? ' · signed' : '') : 'Standard' + (internal ? ' · internal' : '');
  }
  var DOC_USE = { 'register.documents': 'Documents', 'clients.documents': 'Clients', 'register.hr': 'HR', suppliers: 'Suppliers' };
  function docUseWord(section, level) { return (DOC_USE[section] || DOC_USE['register.documents']) + ' · ' + (W.line.accessLevel[level] || W.line.accessLevel.work); }
  var DOC_BUILTIN = { offer: 'Letter of Offer', 'hr.offer': 'Employment Offer', 'hr.contract': 'Employment Contract' };

  /* A refusal in the team's words (CLAUDE.md §2). */
  var SAID = {
    denied: 'You do not have permission to change document templates. Please ask an admin.',
    'use-denied': 'You do not have permission to use this template. Please ask an admin.',
    'bad-use': 'Choose a section.',
    'not-allowed': 'You do not have permission to issue documents. Please ask an admin.',
    'bad-name': 'Enter a template name of 2 to 80 characters.',
    taken: 'A document template with this name already exists.',
    'bad-series': 'Choose the number series.',
    'bad-subject': 'Enter a subject of up to 200 characters.',
    'bad-body': 'Enter the body.',
    'too-long': 'Shorten To, Attention, Address or Date line, then save again.',
    stale: 'This template was changed by someone else. It now shows their version.',
    'not-found': 'This template no longer exists. Refresh the page.',
    'no-template': 'This template is no longer offered. Choose another.',
    'no-client': 'This client no longer exists. Choose another.',
    'bad-date': W.line.dateFloor,
    'no-signatory': 'Choose who signs the document.',
    'serial-taken': 'This reference was just used. Issue it again to use the next reference.',
    'no-serial': 'This number series is not set up yet. Please contact an admin.',
    'no-chop': 'Add the company chop in Settings › Agency › Brand first.',
    'bad-signer': 'Choose who signs the document.',
    'bad-field-name': 'Enter a field name of 2 to 40 letters or numbers.',
    'field-taken': 'This name is already used by a standard field. Choose another name.',
    'field-twice': 'A field with this name already exists.',
    'too-many-fields': 'Add up to 10 fields.',
    'bad-fields': 'Fill in every field.',
    'bad-email': 'Enter a valid email address.',
    'bad-how': 'Choose how the client signs.',
    /* A template that upgrades a document type (LETTERS ON TEMPLATES, 2026-12-05). */
    'bad-format': 'This template replaces a letter type, so it stays an Official letter. Choose Official letter.',
    'no-member': 'Choose the colleague.',
    'no-nric': 'Enter the colleague\'s NRIC.',
    'bad-nric': 'Enter the NRIC as 12 digits, or the Passport No.',
    'no-staff-code': 'Add this colleague\'s Employee ID in Team first.',
    'no-client-code': 'Add this client\'s Client ID in Clients first.',
    'no-type': 'This template is no longer offered. Choose another.'
  };
  function said(d, fallback) {
    if (!d) return fallback;
    if (d.error === 'unknown-field') return W.line.unknownField(d.field, d.fields);
    if (d.error === 'missing-field') return missingWord(d.field);
    if (d.error === 'issuer-name') return SAID['no-signatory'];
    return SAID[d.error] || fallback;
  }
  /* A field the words hold and nothing filled, named by the box it is
     typed in. */
  var MISSING = { 'recipient name': 'Enter the recipient\'s name.', attention: 'Enter the name under Attention.',
    company: 'Choose a client, or enter the recipient\'s name.', address: 'Enter the address.', subject: 'Enter the subject.',
    date: 'Choose the date.', 'signer name': 'Choose who signs the document.',
    name: 'Choose the colleague.', 'first name': 'Choose the colleague.', role: 'Choose the colleague. Add their position in Team first.',
    'signer title': 'Choose who signs the document. Add their position in Team first.' };
  function missingWord(f) { return MISSING[f] || 'Fill in every field the template holds.'; }
  function rpcFail(r, fallback) {
    return r && r.error && /function|schema cache/i.test(r.error.message || '') ? W.line.notYet : fallback;
  }
  function msg(id, text, tone) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }

  // ---- What both sheets read -------------------------------------------------
  var st = { rows: null, builtins: [], fields: [], manage: false, series: {}, err: '', chop: false, chopUrl: '', members: null };
  /* The agency's name as a party (`{agency} signs`), and its company
     chop's address, read from the profile for the preview alone. */
  function agencyName() { return (window.ADspaceAgency || {}).trading_name || 'We'; }
  function chopRead() {
    if (st.chopUrl || !st.chop) return Promise.resolve(st.chopUrl);
    return Promise.resolve(db.rpc('agency_profile_read')).then(function (r) {
      st.chopUrl = r && !r.error && r.data && !r.data.error ? String(r.data.chop_url || '') : '';
      return st.chopUrl;
    }).catch(function () { return ''; });
  }
  function membersRead() {
    if (st.members) return Promise.resolve(st.members);
    return Promise.resolve(db.from('team_members').select('id, name, designation, staff_code, active').eq('active', true).order('name')).then(function (r) {
      st.members = admin().choosable ? admin().choosable((r && !r.error && r.data) || []) : ((r && !r.error && r.data) || []);
      return st.members;
    }).catch(function () { st.members = []; return st.members; });
  }
  /* The colleagues an HR letter may name (QR, 2026-12-08): a former one
     included, never a system account (`letterable`); the signers stay
     `choosable`. */
  function peopleRead() {
    return Promise.resolve(db.from('team_members').select('id, name, designation, staff_code, active, left_on').order('name')).then(function (r) {
      var all = (r && !r.error && r.data) || [];
      return admin().letterable ? admin().letterable(all) : all;
    }).catch(function () { return []; });
  }
  function read() {
    return Promise.all([db.rpc('doc_templates_list'), db.rpc('id_formats_list')]).then(function (r) {
      var d = r[0].data || {};
      if (r[0].error) throw new Error(rpcFail(r[0], 'The templates could not be loaded.'));
      if (d.error) throw new Error(d.error === 'denied' ? SAID.denied : 'The templates could not be loaded.');
      st.rows = d.rows || [];
      st.builtins = d.builtins || [];
      st.manage = Boolean(d.manage);
      st.chop = Boolean(d.chop);
      st.fields = (d.fields || []).filter(function (f) { return !/^agency\b/.test(f); });
      st.series = {};
      st.heads = window.ADspaceAdmin.refHeads((r[1] && r[1].data) || []);
      ((r[1] && r[1].data) || []).forEach(function (f) { if (W.line.docSeries[f.kind]) st.series[f.kind] = f; });
      return st.rows;
    });
  }
  /* A series' next reference as the database writes it: {portal head}/{prefix}{YYMM}-{n}. */
  function nextRef(kind) {
    var f = st.series[kind];
    if (!f) return '';
    var t = today(), n = String(Math.max(1, Number(f.next) || 1));
    while (n.length < (Number(f.width) || 4)) n = '0' + n;
    return (st.heads || {}).portal + '/' + f.prefix + String(t).slice(2, 4) + String(t).slice(5, 7) + '-' + n;
  }
  function formatWord(t) { return docFormat(t.format, t.internal, t.signed); }
  /* How a template is signed, as its row says it: who signs, the chops,
     how the client signs and whether a sealed copy is kept. */
  function signingWord(t) {
    var both = t.client_signs && t.signed, chop = t.company_chop || t.client_chop;
    var who = both ? 'Both sign' : t.client_signs ? 'Client signs' : t.signed ? agencyName() + ' signs' : chop ? 'Company chop' : 'None';
    if (chop && (both || t.client_signs || t.signed)) who += ' and chop';
    return [who, t.client_signs ? (t.sign_how === 'paper' ? 'on paper' : 'online') : '', t.sealed ? 'sealed' : ''].filter(Boolean).join(' · ');
  }
  /* A built-in document: its name, and its format as the template it uses. */
  var BUILTIN_SIGNED = { offer: true, 'hr.offer': false, 'hr.contract': true };
  function builtinName(b) { return b.kind === 'type' ? b.name : DOC_BUILTIN[b.key] || b.key; }
  function builtinFormat(b) { return docFormat('letter', false, b.kind === 'type' ? b.signed : BUILTIN_SIGNED[b.key]); }
  function useWord(x) { return docUseWord(x.use_section, x.use_level); }
  function byId(id) { return (st.rows || []).filter(function (t) { return t.id === id; })[0]; }

  /* The agency's own fields as the profile holds them, so a preview reads
     as the PDF will (js/api.js, the one copy of the list). */
  function agency(s) { return API.agencyFill ? API.agencyFill(String(s == null ? '' : s)) : String(s == null ? '' : s); }

  /* A date picked at issue as the database writes it: 1 December 2026
     (中文 2026年12月1日). */
  function longDate(iso, zh) {
    var C = window.ADspaceClock, p = iso && C && C.parts ? C.parts(String(iso).slice(0, 10)) : null;
    if (!p) return '';
    return zh ? p.y + '年' + (p.mo + 1) + '月' + p.d + '日' : p.d + ' ' + C.LONG[p.mo] + ' ' + p.y;
  }
  /* An HR letter: a template HR uses, or one upgrading an HR letter type. */
  function isHr(t) { return Boolean(t) && (t.family === 'hr' || t.use_section === 'register.hr'); }
  /* A template upgrading a document type keeps the type's reference
     (LETTERS ON TEMPLATES, 2026-12-05), spelled with what is known: a
     client letter {client letter prefix}/{Client ID}/{YYMMDD}{NN}, an HR
     letter {HR head}/{Employee ID}/{code}{YYMM}; each prefix as Settings
     holds it (Reference prefixes). */
  function typeRef(t, code, iso) {
    var d = String(iso || '').replace(/-/g, '').slice(2);
    var ymd = d.length === 6 ? d : '{YYMMDD}', ym = d.length === 6 ? d.slice(0, 4) : '{YYMM}';
    if (t.family === 'hr') return (st.heads || {}).hr + '/' + (code || '{Employee ID}') + '/' + (t.type_code || 'GL') + ym;
    return (st.heads || {}).client_letter + '/' + (code || '{Client ID}') + '/' + ymd + '{NN}';
  }
  /* A template's PDF from words and values: the same snapshot a document
     holds, drawn by js/letters.js. */
  function draft(t, words, values, serial) {
    var f = function (s) { var o = window.ADspaceTpl.fill(agency(s), values || {}); return o.text; };
    var body = {}, lang = t.language || 'en';
    body[lang] = f(words.body);
    body.template = { format: t.format, internal: Boolean(t.internal), recipient: t.recipient !== false,
      client_signs: Boolean(t.client_signs), sign_how: t.sign_how, client_chop: Boolean(t.client_chop),
      company_chop: Boolean(t.company_chop), chop_url: t.company_chop ? st.chopUrl || t.chop_url || '' : '', sealed: Boolean(t.sealed),
      company: (values && (values.company || values['recipient name'])) || '{company}' };
    var sig = values && values['signer name'] ? { name: values['signer name'], designation: values['signer title'] || '' }
      : { name: '{signer name}', designation: '{signer title}' };
    /* An HR letter to a colleague is addressed as every HR letter is: the
       name, the role and the Employee ID. */
    var mb = values && values.member, hr = Boolean(mb) || t.family === 'hr';
    return {
      serial: serial || 'PREVIEW', draft: true, family: hr ? 'hr' : 'other', kind: t.name || 'Document', signed: Boolean(t.signed),
      issued_at: (values && values.iso) || today(), title: f(words.subject), salutation: '', closing: f(t.closing_line || ''),
      recipient: hr ? { name: mb ? mb.name : '{name}', role: mb ? mb.designation || '' : '{role}', staff_code: mb ? mb.staff_code || '' : '',
          ic: (values && values.nric) || '', date: f(t.date_line) }
        : t.format === 'letter' && t.recipient !== false ? { name: f(t.to_line), attn: f(t.attention_line), address: f(t.address_line), date: f(t.date_line) }
        : { date: f(t.date_line) },
      body: body, languages: [lang], signatory: sig
    };
  }

  /* A drawing paints into a box of its own: one still painting when a
     newer one replaces it lands in a box no longer shown, never beside the
     newer pages (2026-12-06: two drawings stacked in one preview). */
  function paintInto(host, bytes) {
    var blob = new Blob([bytes], { type: 'application/pdf' }), box = document.createElement('div');
    host.innerHTML = '';
    host.appendChild(box);
    box.setAttribute('aria-busy', 'true');
    window.ADspaceDocs.paintPages(box, blob, URL.createObjectURL(blob), 'Preview');
  }

  // ---- Settings › Templates › Documents ---------------------------------------
  var mg = { opener: null, done: null, editing: null, preview: 0, painted: 0, own: [] };
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#dtplList .kmenu, #dtplOwn .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#dtplList .kmenu-btn, #dtplOwn .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function paintList() {
    var box = $('dtplList');
    if (!box) return;
    $('dtplNew').hidden = !st.manage || !st.rows;
    if (st.err) { window.ADspaceState.failLine(box, 'The templates', st.err, loadList); return; }
    if (!st.rows) { window.ADspaceState.skeleton(box, 4); return; }
    /* One table, one head: the company's templates, then the standard
       documents, each group named by a row of the table so its name stands
       on the first column's edge (QR, 2026-12-06: a head over no rows, cut
       off by the foot). A row opens its template; Edit is the ⋯'s first
       item. Every fact reads in one ink; a template never used says
       nothing, the exception being a date. A phone reads the facts under
       the name, on one line. */
    var row = function (attr, name, chip, format, signing, use, used, items, off) {
      used = used ? day(used) : '';
      return '<tr class="dtpl-row' + (st.manage ? ' row-go' : '') + (off ? ' is-off' : '') + '" ' + attr + '><td class="dtpl-name">' + esc(name) + chip +
        '<span class="dtpl-sub">' + [format, signing === 'None' ? '' : signing, use, used].filter(Boolean).map(function (x) {
          return '<span class="dtpl-part">' + esc(x) + '</span>'; }).join(' · ') + '</span></td>' +
        '<td>' + esc(format) + '</td><td>' + esc(signing) + '</td><td>' + esc(use) + '</td><td>' + esc(used) + '</td>' +
        (st.manage ? '<td class="dtpl-act"><span class="dtpl-acts">' + menu(name, items) + '</span></td>' : '') + '</tr>';
    };
    var menu = function (name, items) {
      return '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions for ' + esc(name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items(items) + '</div>';
    };
    var cols = st.manage ? 6 : 5;
    var group = function (name) { return '<tr class="dtpl-group"><th colspan="' + cols + '" scope="colgroup">' + esc(name) + '</th></tr>'; };
    var head = '<thead><tr><th scope="col">Name</th><th scope="col">Format</th><th scope="col">Signing</th><th scope="col">Who can use it</th><th scope="col">Last used</th>' +
      (st.manage ? '<th class="dtpl-act"><span class="sr">Actions</span></th>' : '') + '</tr></thead>';
    var own = st.rows.map(function (t) {
      return row('data-id="' + esc(t.id) + '"', t.name, t.language === 'zh' ? ' <span class="chip">中文</span>' : '', docFormat(t.format, t.internal, false), signingWord(t), useWord(t), t.last_used_at,
        [[], [{ a: 'edit', label: 'Edit' }, { a: 'dup', label: 'Duplicate' }], [], [], [], [{ a: 'remove', label: 'Remove' }]]);
    }).join('');
    /* A document type set inactive stays here, faded with its Inactive
       mark, and its ⋯ turns it back on (#1809: unticked, it once left
       every page). */
    var built = st.builtins.map(function (x) {
      var type = x.kind === 'type', off = type && x.active === false;
      return row('data-builtin="' + esc(x.kind + ':' + x.key) + '"', builtinName(x), off ? ' <span class="tone is-off">Inactive</span>' : '', docFormat('letter', false, false),
        (type ? x.signed : BUILTIN_SIGNED[x.key]) ? agencyName() + ' signs' : 'None', useWord(x), x.last_used_at,
        [[], [{ a: 'edit', label: 'Edit' }, { a: 'use', label: 'Change who can use it' }], [], [],
          type ? [{ a: 'active', label: off ? 'Set active' : 'Set inactive' }] : []], off);
    }).join('');
    box.innerHTML = '<table class="dtpl-list">' + head + '<tbody>' + group('Your templates') +
      (own || '<tr class="dtpl-none"><td colspan="' + cols + '"><p class="emptyline">No templates.</p></td></tr>') +
      (built ? group('Standard documents') + built : '') + '</tbody></table>';
  }
  function builtinOf(attr) {
    return (st.builtins || []).filter(function (x) { return x.kind + ':' + x.key === attr; })[0];
  }
  /* A built-in's own form or editor, as Settings opens it today: a
     document type's sheet, the Letter of Offer's and the employment
     letters' wording in the template store. */
  function openBuiltin(x, btn) {
    if (x.kind === 'type') {
      var R = window.ADspaceRegister;
      var go = function () {
        window.ADspaceRegister.openType(x.key, btn, function (said) { openList(); if (said) msg('dtplMsg', said, 'ok'); });
      };
      if (R && R.openType) go(); else window.ADspaceChrome.need(['register']).then(go).catch(function () { msg('dtplMsg', 'The template could not be opened. Refresh the page.'); });
      return;
    }
    var kind = x.key === 'offer' ? 'letter' : 'hr-document';
    var title = x.key === 'offer' ? 'Letter of Offer' : 'HR documents';
    var open = function () { window.ADspaceTplStore.open({ kind: kind, title: title, opener: btn }); };
    if (window.ADspaceTplStore) open(); else window.ADspaceChrome.need(['tplstore']).then(open).catch(function () { msg('dtplMsg', 'The template could not be opened. Refresh the page.'); });
  }
  /* Who can use a built-in: a section at a level, asked in place. */
  var USE_LEVELS = [['work', W.line.accessLevel.work], ['manage', W.line.accessLevel.manage]];
  function useChoices(withSuppliers) {
    return Object.keys(DOC_USE).filter(function (k) { return withSuppliers || k !== 'suppliers'; }).map(function (k) { return [k, DOC_USE[k]]; });
  }
  function askUse(x) {
    window.ADspaceConfirm.ask({
      title: 'Who can use it', body: builtinName(x), go: 'Save', wait: true,
      fields: [
        { name: 'section', label: 'Section', half: true, choices: useChoices(true), value: x.use_section },
        { name: 'level', label: 'Access', half: true, choices: USE_LEVELS, value: x.use_level || 'work' }]
    }, function (v) {
      return db.rpc('doc_access_set', { p_kind: x.kind, p_key: x.key, p_section: v.section, p_level: v.level }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(d, rpcFail(r, 'Not saved. Please try again.'));
        loadList();
        msg('dtplMsg', builtinName(x) + ' saved.', 'ok');
        return '';
      }).catch(function () { return 'Not saved. Please try again.'; });
    });
  }
  /* A document type turned off or back on from its ⋯ (js/register.js
     asks it, in the type sheet's words): issued documents keep their type
     either way. */
  function setActive(x) {
    var on = x.active === false;
    var go = function () {
      window.ADspaceRegister.setTypeActive(x.key, on).then(function (bad) {
        if (bad) { msg('dtplMsg', bad); return; }
        loadList();
        msg('dtplMsg', builtinName(x) + (on ? ' set active.' : ' set inactive.'), 'ok');
      });
    };
    if (window.ADspaceRegister && window.ADspaceRegister.setTypeActive) go();
    else window.ADspaceChrome.need(['register']).then(go).catch(function () { msg('dtplMsg', 'Not saved. Please try again.'); });
  }
  function loadList() {
    st.err = ''; st.rows = null; paintList();
    read().then(paintList).catch(function (e) { st.err = (e && e.message) || ''; paintList(); });
  }
  function openList(o) {
    o = o || {};
    if (o.opener) mg.opener = o.opener;
    if (o.done) mg.done = o.done;
    msg('dtplMsg', '');
    loadList();
    window.ADspaceSheet.show($('dtplSheet'), { opener: mg.opener });
  }
  function removeOne(t) {
    db.rpc('doc_template_remove', { p_id: t.id, p_removed: true }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { msg('dtplMsg', said(d, rpcFail(r, 'Not removed. The database refused the request.'))); return; }
      st.rows = st.rows.filter(function (x) { return x.id !== t.id; });
      paintList();
      if (mg.done) mg.done();
      admin().undoHere && admin().undoHere(t.name + ' removed.', function () {
        db.rpc('doc_template_remove', { p_id: t.id, p_removed: false }).then(function (r2) {
          var d2 = r2.data || {};
          if (r2.error || d2.error) { msg('dtplMsg', said(d2, 'Not restored. The database refused the request.')); return; }
          loadList();
          if (mg.done) mg.done();
        }).catch(function () { msg('dtplMsg', 'Not restored. The database refused the request.'); });
      }, $('dtplList'));
    }).catch(function () { msg('dtplMsg', 'Not removed. The database refused the request.'); });
  }

  /* One template in four steps: the fields at the left, the paper at the
     right. A switch is the form's own, saved by Save. */
  function isOn(id) { var b = $(id); return Boolean(b) && b.getAttribute('aria-checked') === 'true'; }
  function setOn(id, v) { var b = $(id); if (b) b.setAttribute('aria-checked', String(Boolean(v))); }
  function fillSeries(sel, cur) {
    sel.innerHTML = Object.keys(W.line.docSeries).map(function (k) {
      return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(W.line.docSeries[k]) + '</option>';
    }).join('');
  }
  function fillSigner(cur) {
    var sel = $('dtplSigner');
    sel.innerHTML = '<option value="">Chosen when issued</option>' + (st.members || []).map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(m.name + (m.designation ? ' · ' + m.designation : '')) + '</option>';
    }).join('');
    sel.value = cur && (st.members || []).some(function (m) { return m.id === cur; }) ? cur : '';
  }
  /* Each option shown where it can apply: the recipient block on an
     Official letter, Internal use only on a Standard document; nothing
     signs an internal form; How and the client's chop follow Client signs;
     Signed by follows our signature; the chop's picture follows the chop. */
  function shape() {
    var letter = $('dtplFormat').value === 'letter';
    if (letter) setOn('dtplInternal', false);
    var internal = !letter && isOn('dtplInternal');
    $('dtplRcptRow').hidden = !letter;
    $('dtplInternalRow').hidden = letter;
    $('dtplRcpt').hidden = !letter || !isOn('dtplRcptOn');
    /* An HR letter is addressed to its colleague by name, role and
       Employee ID: To, Attention and Address would print nothing. */
    var hr = isHr({ family: mg.editing && mg.editing.family, use_section: $('dtplUse').value });
    ['dtplToWrap', 'dtplAttnWrap', 'dtplAddrWrap'].forEach(function (id) { $(id).hidden = hr; });
    paintFieldButtons();
    $('dtplClientPart').hidden = internal;
    $('dtplSealRow').hidden = internal;
    if (internal) { setOn('dtplClientSigns', false); setOn('dtplSealed', false); }
    var cs = isOn('dtplClientSigns');
    $('dtplClientDep').hidden = !cs;
    /* A client's chop comes only on paper, on the scan: online signing is
       the signature alone (the user, 5 Dec). */
    var paper = cs && $('dtplHow').value === 'paper';
    $('dtplClientChopRow').hidden = !paper;
    if (!paper) setOn('dtplClientChop', false);
    $('dtplSignerDep').hidden = !isOn('dtplSigned');
    $('dtplChopDep').hidden = !isOn('dtplChop') || !st.chopUrl;
    $('dtplChopNote').hidden = st.chop;
    var img = $('dtplChopImg'), u = W.absUrl(st.chopUrl);
    if (u && img.getAttribute('src') !== u) img.setAttribute('src', u);
    /* A template upgrading a document type keeps its type's reference and
       stays an Official letter (LETTERS ON TEMPLATES, 2026-12-05). */
    var ty = mg.editing && mg.editing.type_id ? mg.editing : null;
    $('dtplSeriesWrap').hidden = Boolean(ty); $('dtplNextWrap').hidden = Boolean(ty); $('dtplSeriesFixed').hidden = !ty;
    if (ty) $('dtplSeriesWord').textContent = typeRef(ty, '', '');
    $('dtplClosingRow').hidden = !letter;
    $('dtplNext').textContent = nextRef($('dtplSeries').value) || '—';
    $('dtplPrevNote').hidden = !isOn('dtplSealed') || internal;
  }
  function typed() {
    var letter = $('dtplFormat').value === 'letter';
    return {
      name: $('dtplName').value.trim(), language: $('dtplLang').value, format: $('dtplFormat').value,
      internal: !letter && isOn('dtplInternal'), signed: isOn('dtplSigned'),
      series: mg.editing && mg.editing.type_id ? 'type' : $('dtplSeries').value, to_line: $('dtplTo').value.trim(), attention_line: $('dtplAttn').value.trim(),
      address_line: $('dtplAddr').value.trim(), date_line: $('dtplDate').value.trim(),
      subject: $('dtplSubject').value.trim(), body: $('dtplBody').value.replace(/\r/g, '').trim(),
      closing_line: letter ? $('dtplClosing').value.trim() : '',
      use_section: $('dtplUse').value, use_level: $('dtplUseLevel').value,
      type_id: mg.editing ? mg.editing.type_id || null : null, family: (mg.editing && mg.editing.family) || ($('dtplUse').value === 'register.hr' ? 'hr' : null),
      type_code: mg.editing ? mg.editing.type_code || null : null,
      recipient: !letter || isOn('dtplRcptOn'), client_signs: isOn('dtplClientSigns'), sign_how: $('dtplHow').value,
      client_chop: isOn('dtplClientChop'), company_chop: isOn('dtplChop'), sealed: isOn('dtplSealed'),
      signer_id: $('dtplSigner').value || null, issue_fields: mg.own.slice(), chop_url: st.chopUrl
    };
  }
  /* The preview, drawn a moment after the typing stops; a later drawing
     replaces an earlier one still running. */
  function preview() {
    clearTimeout(mg.preview);
    mg.preview = setTimeout(function () {
      var host = $('dtplPreview'), L = window.ADspaceLetters, D = window.ADspaceDocs;
      if (!host || !L || !D || !D.paintPages) return;
      var t = typed(), seq = ++mg.painted;
      /* The template as it reads, no draft mark over the words. */
      var doc = draft(t, { subject: t.subject, body: t.body || ' ' }, null);
      doc.draft = false;
      L.render(doc).then(function (bytes) {
        if (seq !== mg.painted) return;
        paintInto(host, bytes);
      }).catch(function () { if (seq === mg.painted) host.textContent = W.line.pdfFail; });
    }, 500);
  }
  /* The buttons that put a field at the caret: the document's own, then
     the template's fields filled at issue. */
  /* Only a field the document fills is offered (QR, 2026-12-09): the
     colleague's name, role and NRIC on an HR document alone; the client's
     company on any other; To, Attention and Address on a letter to a
     recipient alone, as doc_template_issue fills them. */
  var HR_ONLY = ['name', 'first name', 'role', 'nric'], RCPT_ONLY = ['recipient name', 'attention', 'address'];
  function fillsField(f) {
    var hr = isHr({ family: mg.editing && mg.editing.family, use_section: $('dtplUse').value });
    var rcpt = !hr && $('dtplFormat').value === 'letter' && isOn('dtplRcptOn');
    if (HR_ONLY.indexOf(f) > -1) return hr;
    if (f === 'company') return !hr;
    if (RCPT_ONLY.indexOf(f) > -1) return rcpt;
    return true;
  }
  function paintFieldButtons() {
    $('dtplFields').innerHTML = st.fields.filter(fillsField).concat(mg.own.map(function (f) { return f.name; })).map(function (f) {
      return '<button class="btn btn-sm" type="button" data-field="' + esc(f) + '">{' + esc(f) + '}</button>';
    }).join('');
  }
  var TYPE_WORD = { list: 'List', text: 'Text', date: 'Date', paragraph: 'Paragraph' };
  function paintOwn() {
    var box = $('dtplOwn');
    box.innerHTML = mg.own.map(function (f, i) {
      return '<li data-i="' + i + '"><span class="dtpl-own-name">' + esc(f.name.charAt(0).toUpperCase() + f.name.slice(1)) +
        '<small>' + esc([TYPE_WORD[f.type] || 'Text', f.hint].filter(Boolean).join(' · ')) + '</small></span>' +
        '<span class="dtpl-acts"><button class="kmenu-btn" data-a="ownmenu" type="button" aria-label="More actions for ' + esc(f.name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items([[{ a: 'ownedit', label: 'Edit' }], [{ a: 'owndel', label: 'Remove' }]]) + '</div></span></li>';
    }).join('');
    box.hidden = !mg.own.length;
    $('dtplOwnAdd').hidden = mg.own.length >= 10;
    paintFieldButtons();
  }
  /* A field filled at issue: its name (the words write it in braces), a
     list or a line of text, and the example a box shows. */
  function askOwn(i) {
    var f = i == null ? null : mg.own[i];
    window.ADspaceConfirm.ask({
      title: f ? 'Edit field' : 'Add field', go: f ? 'Save' : 'Add',
      fields: [
        { name: 'name', label: 'Field name', value: f ? f.name : '', required: true, note: 'Written in the body as {field name}.' },
        { name: 'type', label: 'Type', choices: [['text', 'Text'], ['list', 'List'], ['date', 'Date'], ['paragraph', 'Paragraph']], seg: true, value: f ? f.type : 'text' },
        { name: 'hint', label: 'Example', value: f ? f.hint || '' : '', required: false }],
      check: function (v) {
        var n = String(v.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!/^[a-z][a-z0-9 ]{1,39}$/.test(n)) return SAID['bad-field-name'];
        if (st.fields.indexOf(n) > -1) return SAID['field-taken'];
        if (mg.own.some(function (x, j) { return x.name === n && j !== i; })) return SAID['field-twice'];
        if (String(v.hint || '').trim().length > 80) return 'Enter an example of up to 80 characters.';
        return '';
      }
    }, function (v) {
      var n = String(v.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      var next = { name: n, type: TYPE_WORD[v.type] ? v.type : 'text', hint: String(v.hint || '').trim() };
      if (f) {
        /* A renamed field is renamed in the words that hold it. */
        if (f.name !== n) ['dtplBody', 'dtplSubject', 'dtplTo', 'dtplAttn', 'dtplAddr', 'dtplDate', 'dtplClosing'].forEach(function (id) {
          $(id).value = $(id).value.replace(new RegExp('\\{\\s*' + f.name.replace(/ /g, '\\s+') + '\\s*\\}', 'gi'), '{' + n + '}');
        });
        mg.own[i] = next;
      } else mg.own.push(next);
      paintOwn();
      preview();
    });
  }
  function openEdit(t, copy) {
    mg.editing = copy ? null : t;
    /* A copy is a template of its own: it takes a series, not the type's
       reference. */
    if (copy && t && t.type_id) t = Object.assign({}, t, { type_id: null, family: null, type_code: null, series: 'doc_letter' });
    var v = t || { language: 'en', format: 'letter', signed: true, series: 'doc_letter', to_line: '{recipient name}',
      attention_line: '{attention}', address_line: '{company}\n{address}', date_line: '{date}', subject: '', body: '',
      recipient: true, client_signs: false, sign_how: 'online', client_chop: false, company_chop: false, sealed: false, issue_fields: [] };
    $('dtplEditHead').textContent = t && !copy ? 'Edit document template' : 'New document template';
    $('dtplName').value = copy ? 'Copy of ' + v.name : v.name || '';
    $('dtplLang').value = v.language || 'en';
    $('dtplFormat').value = v.format || 'letter';
    $('dtplHow').value = v.sign_how === 'paper' ? 'paper' : 'online';
    setOn('dtplInternal', v.internal);
    setOn('dtplRcptOn', v.recipient !== false);
    setOn('dtplSigned', v.signed !== false);
    setOn('dtplClientSigns', v.client_signs);
    setOn('dtplClientChop', v.client_chop);
    setOn('dtplChop', v.company_chop);
    setOn('dtplSealed', v.sealed);
    $('dtplWeSignName').textContent = agencyName() + ' signs';
    fillSeries($('dtplSeries'), v.series || 'doc_letter');
    fillSigner(v.signer_id || '');
    $('dtplUse').innerHTML = useChoices(false).map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + '</option>'; }).join('');
    $('dtplUse').value = v.use_section || 'register.documents';
    $('dtplUseLevel').value = v.use_level || 'work';
    $('dtplTo').value = v.to_line || ''; $('dtplAttn').value = v.attention_line || '';
    $('dtplAddr').value = v.address_line || ''; $('dtplDate').value = v.date_line || '';
    if (window.ADspaceRich) window.ADspaceRich.attach($('dtplBody'));
    $('dtplSubject').value = v.subject || ''; $('dtplBody').value = v.body || '';
    $('dtplClosing').value = v.closing_line || '';
    /* An HR letter type stays HR's; a client letter type is never HR's. */
    Array.prototype.forEach.call($('dtplUse').options, function (o) {
      o.hidden = Boolean(v.type_id) && (v.family === 'hr') !== (o.value === 'register.hr');
    });
    /* A template upgrading a document type keeps its format: read as
       words, never a segment drawn disabled (QR, 2026-12-06). */
    $('dtplFormat').disabled = false;
    $('dtplFormatWrap').hidden = Boolean(v.type_id);
    $('dtplFormatWord').hidden = !v.type_id;
    $('dtplFormatWord').textContent = docFormat(v.format || 'letter', false, false);
    mg.own = (v.issue_fields || []).map(function (f) { return { name: f.name, type: f.type, hint: f.hint || '' }; });
    paintOwn();
    ['dtplLang', 'dtplFormat', 'dtplHow'].forEach(function (id) { if (window.ADspaceForm && window.ADspaceForm.segment) window.ADspaceForm.segment($(id)); });
    shape();
    msg('dtplEditMsg', '');
    $('dtplPreview').innerHTML = '';
    window.ADspaceSheet.show($('dtplEdit'), { opener: mg.opener, onClose: function () { clearTimeout(mg.preview); mg.painted++; } });
    if (window.ADspaceGrow) window.ADspaceGrow.fit($('dtplEdit'));
    preview();
  }
  /* The sheet waits for the signers and the chop's picture it offers. */
  function openEditReady(t, copy) {
    Promise.all([membersRead(), chopRead()]).then(function () { openEdit(t, copy); }).catch(function () { openEdit(t, copy); });
  }
  var lastField = null;
  function insertField(name) {
    var el = lastField && document.body.contains(lastField) ? lastField : $('dtplBody');
    if (window.ADspaceRich && window.ADspaceRich.insert(el, '{' + name + '}')) return;
    var word = '{' + name + '}', at = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
    var end = typeof el.selectionEnd === 'number' ? el.selectionEnd : at;
    el.value = el.value.slice(0, at) + word + el.value.slice(end);
    el.focus();
    try { el.setSelectionRange(at + word.length, at + word.length); } catch (e) { /* a box with no caret */ }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function save() {
    var b = $('dtplSave'), v = typed(), t = mg.editing;
    if (!v.name) { msg('dtplEditMsg', SAID['bad-name']); $('dtplName').focus(); return; }
    if (!v.body) { msg('dtplEditMsg', SAID['bad-body']); $('dtplBody').focus(); return; }
    if (v.company_chop && !st.chop) { msg('dtplEditMsg', SAID['no-chop']); return; }
    b.disabled = true;
    db.rpc('doc_template_save', {
      p_id: t ? t.id : null, p_name: v.name, p_language: v.language, p_format: v.format, p_internal: v.internal,
      p_signed: v.signed, p_series: v.series, p_to: v.to_line, p_attention: v.attention_line, p_address: v.address_line,
      p_date_line: v.date_line, p_subject: v.subject, p_body: v.body, p_use_section: v.use_section, p_use_level: v.use_level,
      p_expected: t ? t.updated_at : null,
      p_signing: { recipient: v.recipient, client_signs: v.client_signs, sign_how: v.sign_how, client_chop: v.client_chop,
        company_chop: v.company_chop, sealed: v.sealed, signer_id: v.signer_id, fields: v.issue_fields },
      p_closing: v.closing_line
    }).then(function (r) {
      b.disabled = false;
      var d = r.data || {};
      if (r.error || d.error) {
        msg('dtplEditMsg', said(d, rpcFail(r, 'Not saved. Please try again.')));
        if (d.error === 'stale') read().then(function () { var n = byId(t.id); if (n) openEdit(n); msg('dtplEditMsg', SAID.stale, 'warn'); });
        return;
      }
      if (mg.done) mg.done();
      openList({});
      msg('dtplMsg', v.name + (t ? ' saved.' : ' created.'), 'ok');
    }).catch(function () { b.disabled = false; msg('dtplEditMsg', 'Not saved. Please try again.'); });
  }

  // ---- Documents › New document -----------------------------------------------
  var nd = { clients: null, members: [], contact: null, idem: '', done: null, seq: 0, opened: null, lists: {}, nric: {} };
  function ndTpl() { return byId($('ndTpl').value); }
  function words(t) { return [t.format === 'letter' && t.recipient === false ? '' : [t.to_line, t.attention_line, t.address_line].join('\n'), t.date_line, t.subject, t.body, t.closing_line || ''].join('\n'); }
  function holds(t, f) { return new RegExp('\\{\\s*[?!/]?\\s*' + f.replace(/ /g, '\\s+') + '\\s*\\}', 'i').test(words(t)); }
  /* A field that opens an optional part ({?f}…{/f} or {!f}…{/f}) may be
     left empty: the part is left out (QR, 2026-12-09). */
  function optional(t, f) { return new RegExp('\\{\\s*[?!]\\s*' + f.replace(/ /g, '\\s+') + '\\s*\\}', 'i').test(words(t)); }
  /* An optional passage asked at issue sits behind its switch, off. */
  function switched(t, f) { return f.type === 'paragraph' && optional(t, f.name); }
  /* A field filled at issue: a line of text, or a list typed an item at a
     time (Enter or a comma adds it, × takes it off). */
  function ownId(i) { return 'ndOwn' + i; }
  /* The fields filled at issue are drawn once a template: a change of
     date, client or colleague never redraws them, and a change of
     template carries every value typed into a field of the same name and
     kind (QR, 2026-12-06: a date changed wiped the letter typed). */
  function paintOwnFields(t) {
    var own = (t.issue_fields || []).filter(function (f) { return holds(t, f.name); });
    $('ndOwnPart').hidden = !own.length;
    var key = JSON.stringify(own.map(function (f) { return [f.name, f.type, f.hint || '']; }));
    if (nd.ownKey === key) return;
    var kept = {}, lists = nd.lists || {};
    $('ndOwn').querySelectorAll('[data-own]').forEach(function (el) { kept[el.getAttribute('data-own') + '|' + (el.type === 'date' ? 'date' : el.tagName)] = el.value; });
    $('ndOwn').querySelectorAll('[data-list]').forEach(function (box) { kept[box.getAttribute('data-list') + '|list'] = box.querySelector('.dtpl-listin').value; });
    nd.ownKey = key;
    nd.lists = {};
    $('ndOwn').innerHTML = own.map(function (f, i) {
      var label = f.name.charAt(0).toUpperCase() + f.name.slice(1);
      var req = optional(t, f.name) ? '' : ' aria-required="true"';
      if (switched(t, f)) {
        return '<div class="row"><label class="tickline"><input type="checkbox" data-opt="' + esc(f.name) + '" data-nodraft> Include ' + esc(f.name) + '</label></div>' +
          '<div class="row" data-optbox="' + esc(f.name) + '" hidden><div><label class="field-label" for="' + ownId(i) + '">' + esc(label) + '</label>' +
          '<textarea class="textarea" id="' + ownId(i) + '" data-own="' + esc(f.name) + '" rows="5" maxlength="6000" placeholder="' + esc(f.hint || '') + '"></textarea></div></div>';
      }
      if (f.type === 'list') {
        nd.lists[f.name] = [];
        return '<div class="row"><div><label class="field-label" for="' + ownId(i) + '"' + req + '>' + esc(label) + '</label>' +
          '<div class="dtpl-listbox" data-list="' + esc(f.name) + '"><span class="dtpl-items"></span>' +
          '<input class="dtpl-listin" id="' + ownId(i) + '" maxlength="80" placeholder="' + esc(f.hint || 'Add') + '"></div></div></div>';
      }
      if (f.type === 'date') {
        return '<div class="row"><div><label class="field-label" for="' + ownId(i) + '"' + req + '>' + esc(label) + '</label>' +
          '<input class="input" id="' + ownId(i) + '" data-own="' + esc(f.name) + '" type="date">' +
          /* The join date saved to the employee record on Profile: its tick under its field. */
          (f.name === 'join date' ? '<label class="tickline" id="ndKeepJoinRow" hidden><input type="checkbox" id="ndKeepJoin" checked> <span>' + esc(W.line.saveToProfile) + '</span></label>' : '') +
          '</div></div>';
      }
      if (f.type === 'paragraph') {
        return '<div class="row"><div><label class="field-label" for="' + ownId(i) + '"' + req + '>' + esc(label) + '</label>' +
          '<textarea class="textarea" id="' + ownId(i) + '" data-own="' + esc(f.name) + '" rows="5" maxlength="6000" placeholder="' + esc(f.hint || '') + '"></textarea></div></div>';
      }
      return '<div class="row"><div><label class="field-label" for="' + ownId(i) + '"' + req + '>' + esc(label) + '</label>' +
        '<input class="input" id="' + ownId(i) + '" data-own="' + esc(f.name) + '" maxlength="400" placeholder="' + esc(f.hint || '') + '"></div></div>';
    }).join('');
    /* A paragraph asked at issue is a body box: the rich text toolbar (item m). */
    if (window.ADspaceRich) Array.prototype.forEach.call($('ndOwn').querySelectorAll('textarea[data-own]'), window.ADspaceRich.attach);
    own.forEach(function (f) {
      if (f.type === 'list') {
        nd.lists[f.name] = (lists[f.name] || []).slice();
        var box = $('ndOwn').querySelector('[data-list="' + f.name.replace(/"/g, '') + '"]');
        if (!box) return;
        box.querySelector('.dtpl-listin').value = kept[f.name + '|list'] || '';
        paintItems(box);
        return;
      }
      var el = $('ndOwn').querySelector('[data-own="' + f.name.replace(/"/g, '') + '"]');
      var v = el && kept[f.name + '|' + (f.type === 'date' ? 'date' : el.tagName)];
      if (v != null) el.value = v;
    });
  }
  function paintItems(box) {
    var name = box.getAttribute('data-list'), items = nd.lists[name] || [];
    box.querySelector('.dtpl-items').innerHTML = items.map(function (x, i) {
      return '<span class="chip dtpl-item">' + esc(x) + '<button class="dtpl-itemx" type="button" data-i="' + i + '" aria-label="Remove ' + esc(x) + '">' +
        window.ADspaceIcons.glyph('x') + '</button></span>';
    }).join('');
  }
  function listAdd(input) {
    var box = input.closest('[data-list]'), name = box.getAttribute('data-list');
    var v = input.value.replace(/,+$/, '').trim();
    if (!v || !nd.lists[name]) return;
    if ((nd.lists[name] || []).length >= 20) { msg('ndMsg', 'Add up to 20 items.'); return; }
    nd.lists[name].push(v.slice(0, 80));
    input.value = '';
    paintItems(box);
  }
  function ndOwnValues(t) {
    var out = {};
    (t.issue_fields || []).forEach(function (f) {
      if (!holds(t, f.name)) return;
      if (f.type === 'list') {
        var box = document.querySelector('#ndOwn [data-list="' + f.name.replace(/"/g, '') + '"]');
        var left = box ? box.querySelector('.dtpl-listin').value.trim() : '';
        out[f.name] = (nd.lists[f.name] || []).concat(left ? [left] : []);
      } else {
        var el = document.querySelector('#ndOwn [data-own="' + f.name.replace(/"/g, '') + '"]');
        var sw = switched(t, f) && document.querySelector('#ndOwn [data-opt="' + f.name.replace(/"/g, '') + '"]');
        out[f.name] = !el || (sw && !sw.checked) ? '' : f.type === 'paragraph' ? el.value.replace(/\r/g, '').trim() : el.value.trim();
        /* An optional passage is a list: a line a point (QR, 2026-12-09). */
        if (sw && out[f.name]) out[f.name] = items(out[f.name]);
      }
    });
    return out;
  }
  /* Lines as a letter's list: each line a point (`•`), a line already a
     point kept, blank lines dropped. */
  function items(text) {
    return String(text || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean)
      .map(function (l) { return /^(\d{1,3}[.)]|[-•])\s+/.test(l) ? l : '• ' + l; }).join('\n');
  }
  /* A list read as words, as the database writes it: a, b and c. */
  function listWords(items, zh) {
    items = (items || []).filter(Boolean);
    if (items.length < 2) return items.join('');
    return items.slice(0, -1).join(zh ? '、' : ', ') + (zh ? '和' : ' and ') + items[items.length - 1];
  }
  function memberOf(id) { return nd.members.filter(function (m) { return m.id === id; })[0]; }
  function personOf(id) { return (nd.people || []).filter(function (m) { return m.id === id; })[0]; }
  function ndMember() { return isHr(ndTpl()) ? personOf($('ndMember').value) : null; }
  function ndShape() {
    var t = ndTpl();
    if (!t) return;
    /* An HR letter names its colleague and is shared with them by default,
       as every HR letter is; it is addressed by the colleague's record, so
       it asks no recipient and no client (LETTERS ON TEMPLATES, 2026-12-05). */
    var hr = isHr(t), mb = ndMember();
    $('ndMemberWrap').hidden = !hr; $('ndClientWrap').hidden = hr; $('ndShareRow').hidden = !hr;
    /* An HR document naming its colleague carries their NRIC after the
       Employee ID: Personnel's where it holds one, else typed here. */
    $('ndNricWrap').hidden = !hr;
    ndNric(mb);
    $('ndShareWord').textContent = 'Share with ' + (mb && mb.name ? mb.name.split(' ')[0] : 'the colleague');
    var letter = t.format === 'letter', rcpt = letter && t.recipient !== false && t.family !== 'hr' && !mb;
    $('ndRcpt').hidden = !rcpt && !t.client_signs;
    ['ndToWrap', 'ndAttnWrap', 'ndAddrWrap'].forEach(function (id) { $(id).hidden = !rcpt; });
    $('ndEmailWrap').hidden = !t.client_signs;
    $('ndRcptNote').hidden = !$('ndClient').value;
    $('ndSubjectWrap').hidden = !holds(t, 'subject');
    var fixed = t.signed && t.signer_id ? memberOf(t.signer_id) : null;
    $('ndSignerWrap').hidden = Boolean(fixed) || (!t.signed && !holds(t, 'signer name') && !holds(t, 'signer title'));
    $('ndSignerFixed').hidden = !fixed;
    $('ndSignerName').textContent = fixed ? fixed.name + (fixed.designation ? ' · ' + fixed.designation : '') : '';
    $('ndClientSigns').hidden = !t.client_signs;
    $('ndClientHow').textContent = t.sign_how === 'paper' ? 'On paper, scan' : 'Online, email code';
    var nx = nextRef(t.series), cl = clientOf($('ndClient').value);
    $('ndRef').textContent = t.series === 'type' ? typeRef(t, t.family === 'hr' ? mb && mb.staff_code : cl && cl.client_code, $('ndDate').value || today())
      : nx ? nx + ' (next in ' + W.line.docSeries[t.series] + ')' : W.line.docSeries[t.series] || '';
    paintOwnFields(t);
    ndPrefill(t, mb);
    $('ndContent').hidden = $('ndSubjectWrap').hidden && $('ndOwnPart').hidden;
    $('ndSigning').hidden = $('ndSignerWrap').hidden && $('ndSignerFixed').hidden && $('ndClientSigns').hidden;
    ndPaint();
  }
  function ndNric(mb) {
    var box = $('ndNric'), put = function (h) { box.placeholder = h && h.held ? 'On file, ends ' + h.ends : ''; };
    if (!mb) { put(null); return; }
    if (nd.nric[mb.id]) { put(nd.nric[mb.id]); return; }
    put(null);
    Promise.resolve(db.rpc('doc_member_nric', { p_member: mb.id })).then(function (r) {
      var d = r && r.data || {};
      if (r.error || d.error) return;
      nd.nric[mb.id] = { held: Boolean(d.held), ends: d.ends || '', join: d.join_date || '' };
      if (ndMember() === mb) { put(nd.nric[mb.id]); ndPrefill(ndTpl(), mb); }
    }).catch(function () {});
  }
  /* The dates the colleague's record holds, put in the letter's own date
     fields of the same name and changeable: Join date from Personnel, Last
     day from the day they left (QR, 2026-12-09). A date typed over is
     kept; another colleague's is replaced. */
  function ndPrefill(t, mb) {
    if (!t) return;
    var held = mb && nd.nric[mb.id];
    var from = { 'join date': held ? held.join || '' : '', 'last day': mb ? mb.left_on || '' : '' };
    nd.seeded = nd.seeded || {};
    Object.keys(from).forEach(function (k) {
      var f = (t.issue_fields || []).filter(function (x) { return x.name === k && x.type === 'date'; })[0];
      var el = f && $('ndOwn').querySelector('input[data-own="' + k + '"]');
      if (!el || (el.value && el.value !== nd.seeded[k])) return;
      if (el.value === from[k]) return;
      el.value = from[k]; nd.seeded[k] = from[k];
      ndPaint();
    });
  }
  /* What the sheet typed that the colleague's record lacks (the NRIC, the
     join date), saved to the record at Issue while Save to Profile is
     ticked, so it is typed once (QR, 2026-12-09). Drawn only where the
     viewer may write Personnel; the save is Personnel's own. */
  function ndKeeps(t, v) {
    var mb = v && v.member, held = mb && nd.nric[mb.id];
    if (!mb || !held || !may('team.personnel', 'work')) return null;
    var nric = held.held ? '' : v.nric || '';
    var join = !held.join && t && holds(t, 'join date') && v.own ? v.own['join date'] || '' : '';
    return nric || join ? { nric: nric, join: join } : null;
  }
  /* Each tick sits under the field it saves (QR, 2026-12-09). */
  function ndKeepRow() {
    var t = ndTpl(), mb = ndMember(), k = t && mb ? ndKeeps(t, ndValues()) : null, j = $('ndKeepJoinRow');
    $('ndKeepRow').hidden = !(k && k.nric);
    $('ndKeepRow').querySelector('[data-line]').textContent = W.line.saveToProfile;
    if (j) j.hidden = !(k && k.join);
  }
  function ndKept(keep) {
    var j = $('ndKeepJoinRow');
    if (!keep) return null;
    keep = { nric: !$('ndKeepRow').hidden && $('ndKeep').checked ? keep.nric : '',
      join: j && !j.hidden && $('ndKeepJoin').checked ? keep.join : '' };
    return keep.nric || keep.join ? keep : null;
  }
  function ndKeep(mb, keep) {
    if (!keep) return Promise.resolve(true);
    var fail = function (r) { return !r || r.error || (r.data && r.data.error); };
    return Promise.resolve(db.rpc('personnel_get', { p_member: mb.id })).then(function (r) {
      if (fail(r)) return false;
      var d = r.data, data = {}, k;
      for (k in d.data || {}) data[k] = d.data[k];
      var steps = Promise.resolve(true);
      if (keep.nric) steps = steps.then(function (ok) {
        if (!ok) return false;
        data.nric = keep.nric;
        return Promise.resolve(db.rpc('personnel_save', { p_member: mb.id, p_data: data, p_expected: d.updated_at || null })).then(function (s) { return !fail(s); });
      });
      if (keep.join) steps = steps.then(function (ok) {
        if (!ok) return false;
        return Promise.resolve(db.rpc('personnel_terms_set', { p_member: mb.id, p_join: keep.join, p_status: d.employee_status || null,
          p_type: d.employee_type || null, p_probation: d.probation_months == null ? null : d.probation_months,
          p_contract_end: d.contract_end || null, p_superior: d.superior_id || null })).then(function (s) { return !fail(s); });
      });
      return steps.then(function (ok) {
        var h = nd.nric[mb.id] || {};
        if (ok) nd.nric[mb.id] = { held: Boolean(h.held || keep.nric), ends: keep.nric ? keep.nric.slice(-4) : h.ends || '', join: keep.join || h.join || '' };
        return ok;
      });
    }).catch(function () { return false; });
  }
  function clientOf(id) { return (nd.clients || []).filter(function (c) { return c.id === id; })[0]; }
  /* The recipient from the client record: its registered name, billing
     address and main contact with their email, each changeable; a line
     typed over is kept. */
  var seeded = { to: '', addr: '', attn: '', email: '' };
  function ndSeed() {
    var c = clientOf($('ndClient').value), seq = ++nd.seq;
    var put = function (id, key, v) { var el = $(id); if (!el.value.trim() || el.value === seeded[key]) { el.value = v || ''; seeded[key] = el.value; } };
    put('ndTo', 'to', c ? c.legal_name || c.name : '');
    put('ndAddr', 'addr', c ? c.billing_address || '' : '');
    put('ndAttn', 'attn', '');
    put('ndEmail', 'email', '');
    $('ndRcptNote').hidden = !c;
    if (!c) return;
    db.from('client_contacts').select('name, salutation, email, is_primary').eq('client_id', c.id).is('archived_at', null).then(function (r) {
      if (seq !== nd.seq || r.error || !(r.data || []).length) return;
      var p = r.data.filter(function (x) { return x.is_primary; })[0] || r.data[0];
      put('ndAttn', 'attn', [p.salutation, p.name].filter(Boolean).join(' '));
      put('ndEmail', 'email', p.email || '');
    }).catch(function () {});
  }
  function ndValues() {
    var t = ndTpl(), c = clientOf($('ndClient').value);
    var fixed = t && t.signed && t.signer_id ? memberOf(t.signer_id) : null;
    var sg = fixed || memberOf($('ndSigner').value);
    var iso = $('ndDate').value || today();
    var v = {
      iso: iso, date: window.ADspaceDocs.refDate(iso), 'recipient name': $('ndTo').value.trim(), attention: $('ndAttn').value.trim(),
      company: c ? c.legal_name || c.name : $('ndTo').value.trim(), address: $('ndAddr').value.trim(),
      subject: $('ndSubject').value.trim(), 'signer name': sg ? sg.name : '', 'signer title': sg ? sg.designation || '' : '',
      email: $('ndEmail').value.trim(), own: t ? ndOwnValues(t) : {}
    };
    var mb = ndMember(), zh = t && t.language === 'zh';
    if (mb) { v.member = mb; v.name = mb.name; v['first name'] = String(mb.name || '').trim().split(' ')[0]; v.role = mb.designation || ''; }
    if (mb) v.nric = window.ADspaceWords.nric($('ndNric').value.replace(/\s/g, '').toUpperCase());
    /* As the database writes it: Dear Ms Aina Rahman, else Dear Sir/Madam, */
    v.greeting = zh ? (v.attention ? '尊敬的' + v.attention + '：' : '尊敬的先生/女士：') : 'Dear ' + (v.attention || 'Sir/Madam') + ',';
    if (t) Object.keys(v.own).forEach(function (k) {
      var f = (t.issue_fields || []).filter(function (x) { return x.name === k; })[0] || {};
      v[k] = Array.isArray(v.own[k]) ? listWords(v.own[k], t.language === 'zh') : f.type === 'date' ? longDate(v.own[k], t.language === 'zh') : v.own[k];
    });
    return v;
  }
  /* A field the words hold and nothing fills is named before anything is
     drawn or spent; the reference is the database's at Issue. */
  function ndMissing(t, v) {
    var miss = '';
    ['recipient name', 'attention', 'company', 'address', 'subject', 'signer name', 'signer title', 'name', 'first name', 'role']
      .concat((t.issue_fields || []).map(function (f) { return f.name; })).some(function (f) {
        if (f === 'attention' && attnAlone(t)) return false;
        if (holds(t, f) && !optional(t, f) && !String(v[f] || '').trim()) { miss = f; return true; }
        return false;
      });
    return miss;
  }
  /* A letter to no one by name leaves its Attn line out, as the database
     does: {attention} held by that line alone is never asked. */
  function attnAlone(t) {
    return String(t.attention_line || '').trim() === '{attention}' &&
      !/\{\s*attention\s*\}/i.test([t.to_line, t.address_line, t.date_line, t.subject, t.body, t.closing_line].join('\n'));
  }
  function ownWord(f) { return 'Fill in ' + f.charAt(0).toUpperCase() + f.slice(1) + '.'; }
  function ndGather(forIssue) {
    var t = ndTpl();
    if (!t) { msg('ndMsg', 'Choose a template.'); return null; }
    var v = ndValues();
    if (forIssue) {
      if (t.family === 'hr' && !v.member) { msg('ndMsg', SAID['no-member']); $('ndMember').focus(); return null; }
      var miss = ndMissing(t, v);
      if (miss) { msg('ndMsg', MISSING[miss] ? missingWord(miss) : ownWord(miss)); return null; }
      if (t.signed && !v['signer name']) { msg('ndMsg', SAID['no-signatory']); $('ndSigner').focus(); return null; }
      if (v.email && !W.emailOk(v.email)) { msg('ndMsg', SAID['bad-email']); $('ndEmail').focus(); return null; }
    }
    return { t: t, v: v };
  }
  /* The document as it will issue, drawn beside its fields at a desk a
     moment after the typing stops (a later drawing replaces one still
     running), PREVIEW in place of its reference; on a phone it is drawn
     when Preview opens its step (QR, 2026-12-06). */
  var ND_STEP = window.matchMedia ? window.matchMedia('(max-width: 760px)') : { matches: false };
  function ndPaint(now) {
    clearTimeout(nd.paintT);
    var host = $('ndPaper');
    if (!host || $('ndSheet').hidden) return;
    ndKeepRow();
    if (ND_STEP.matches && !$('ndBody').classList.contains('nd-previewing')) return;
    nd.paintT = setTimeout(function () {
      var g = ndGather(false), L = window.ADspaceLetters, D = window.ADspaceDocs;
      if (!g || !L || !D || !D.paintPages) return;
      var vals = {}, k, seq = nd.painted = (nd.painted || 0) + 1;
      for (k in g.v) if (g.v[k] && k !== 'own') vals[k] = g.v[k];
      vals.reference = 'PREVIEW';
      var held = g.v.member && nd.nric[g.v.member.id];
      if (g.v.member && !vals.nric && held && held.held) vals.nric = '••••' + held.ends;
      chopRead().then(function () {
        return L.render(draft(g.t, { subject: g.t.subject, body: g.t.body }, vals, 'PREVIEW'));
      }).then(function (bytes) {
        if (seq !== nd.painted) return;
        paintInto(host, bytes);
      }).catch(function () { if (seq === nd.painted) host.textContent = W.line.pdfFail; });
    }, now ? 0 : 500);
  }
  function ndPreview() {
    $('ndBody').classList.add('nd-previewing');
    $('ndBody').scrollTop = 0;
    ndPaint(true);
    $('ndPrevBack').focus();
  }
  function ndPreviewBack() {
    $('ndBody').classList.remove('nd-previewing');
    $('ndPreview').focus();
  }
  function ndIssue() {
    var g = ndGather(true);
    if (!g) return;
    var go = $('ndGo'), v = g.v, keep = ndKept(ndKeeps(g.t, v));
    nd.idem = nd.idem || window.ADspaceDocs.idemKey();
    go.disabled = true; go.textContent = 'Issuing…';
    db.rpc('doc_template_issue', {
      p_template: g.t.id, p_client: $('ndClient').value || null,
      p_values: { date: v.date, 'recipient name': v['recipient name'], attention: v.attention, company: v.company, address: v.address,
        nric: v.nric || '' },
      p_subject: v.subject, p_issued_at: v.iso,
      p_signatory: v['signer name'] ? { name: v['signer name'], designation: v['signer title'] } : null, p_idem: nd.idem,
      p_fields: v.own, p_email: g.t.client_signs ? v.email || null : null, p_drafted_at: nd.opened,
      p_member: v.member ? v.member.id : null,
      /* Shared with the colleague it names in the issue itself, as every
         HR letter is: a repeat says whether it was. */
      p_share: Boolean(v.member && $('ndShare').checked)
    }).then(function (r) {
      go.disabled = false; go.textContent = 'Issue';
      var d = r.data || {};
      if (r.error || d.error) {
        msg('ndMsg', d.error === 'denied' ? SAID['use-denied'] : d.error === 'missing-field' && !MISSING[d.field] ? ownWord(d.field) : said(d, rpcFail(r, 'Not issued. Please try again.')));
        if (d.error === 'no-nric' || d.error === 'bad-nric') $('ndNric').focus();
        return;
      }
      if (v.member && $('ndShare').checked && !d.shared) d.shareFail = true;
      nd.idem = '';
      var done = nd.done;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      ndKeep(v.member, keep).then(function (kept) {
        var warn = d.shareFail || !kept;
        if (done) done(d.serial + (d.repeat ? ' was already issued.' : ' issued.') + (d.shareFail ? ' Not shared. Share it from its ⋯.' : '') +
          (kept ? '' : ' ' + W.line.notSavedToProfile), warn ? 'warn' : 'ok');
        /* Once issued, the document's record: its next step and its track. */
        record({ id: d.id, done: done });
      });
    }).catch(function () { go.disabled = false; go.textContent = 'Issue'; msg('ndMsg', 'Not issued. Please try again.'); });
  }
  function ndPeople() {
    if (nd.clients) return Promise.resolve();
    var mod = !(admin().moduleOn) || admin().moduleOn('clients');
    return Promise.all([
      mod ? API.readPages(function () { return db.from('clients').select('id, name, client_code, stage').order('name').order('id'); })
        .then(function (r) { return r.error ? [] : API.withBilling(r.data || []).then(function () { return r.data || []; }); }) : Promise.resolve([]),
      membersRead(),
      peopleRead()
    ]).then(function (r) {
      nd.clients = r[0] || [];
      nd.members = r[1] || [];
      nd.people = r[2] || [];
    });
  }
  /* A select settled by the opener reads as its chosen option's words. */
  function ndFix(id, on) {
    var sel = $(id), p = $(id + 'Fixed');
    if (!p) {
      var lab = sel.parentNode.querySelector('label');
      lab.id = id + 'Label';
      p = document.createElement('p');
      p.className = 'readfield'; p.id = id + 'Fixed';
      p.setAttribute('aria-labelledby', lab.id);
      sel.parentNode.insertBefore(p, sel.nextSibling);
    }
    var opt = sel.options[sel.selectedIndex];
    p.textContent = on && opt ? opt.textContent : '';
    p.hidden = !on; sel.hidden = !!on;
  }
  function ndOpen(o) {
    o = o || {};
    nd.done = o.done || null;
    nd.idem = '';
    nd.opened = new Date().toISOString();
    msg('ndMsg', '');
    Promise.all([read(), ndPeople()]).then(function () {
      if (!st.rows.some(function (t) { return t.may_use; })) {
        if (nd.done) nd.done(st.manage ? 'No document templates. Add one in Settings › Templates › Documents.' : 'No document templates. Please ask an admin to add one.', 'warn');
        return;
      }
      $('ndTpl').innerHTML = st.rows.filter(function (t) { return t.may_use; }).map(function (t) {
        return '<option value="' + esc(t.id) + '">' + esc(t.name + ' · ' + docFormat(t.format, t.internal, false)) + '</option>';
      }).join('');
      var F = window.ADspaceForm;
      var cl = nd.clients.slice().sort(function (a, b) { return String(a.client_code || '').localeCompare(String(b.client_code || '')); });
      $('ndClient').innerHTML = '<option value="">No client</option>' + cl.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(F && F.named ? F.named(c.client_code, c.name) : c.name) + '</option>';
      }).join('');
      var people = (nd.people || []).slice()
        .sort(function (a, b) { return String(a.staff_code || '~').localeCompare(String(b.staff_code || '~')); });
      $('ndMember').innerHTML = '<option value="">Choose a colleague</option>' + people.map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc((F && F.named ? F.named(m.staff_code, m.name) : m.name) + (m.left_on ? ' · ' + W.line.former : '')) + '</option>';
      }).join('');
      $('ndMember').value = o.member || '';
      $('ndShare').checked = true; $('ndKeep').checked = true;
      if (o.client) $('ndClient').value = o.client;
      if (o.tpl) $('ndTpl').value = o.tpl;
      /* What the opener handed in (a template picked, a client's or a
         colleague's record) is settled, never asked again (#1776 item 8):
         a template names the sheet, a client or colleague reads as words.
         The select keeps the value for the sheet to read. */
      $('ndTplWrap').hidden = !!(o.tpl && $('ndTpl').value === o.tpl);
      ndFix('ndClient', o.client && $('ndClient').value === o.client);
      ndFix('ndMember', o.member && $('ndMember').value === o.member);
      $('ndHead').textContent = $('ndTplWrap').hidden ? byId(o.tpl).name : 'Create document';
      var me = admin().me ? admin().me() : null;
      $('ndSigner').innerHTML = '<option value="">Choose</option>' + nd.members.map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(m.name + (m.designation ? ' · ' + m.designation : '')) + '</option>';
      }).join('');
      if (me && me.id) $('ndSigner').value = me.id;
      ['ndTo', 'ndAttn', 'ndAddr', 'ndSubject', 'ndEmail', 'ndNric'].forEach(function (id) { $(id).value = ''; });
      seeded = { to: '', addr: '', attn: '', email: '' };
      nd.ownKey = null; nd.lists = {}; $('ndOwn').innerHTML = '';
      $('ndBody').classList.remove('nd-previewing'); $('ndPaper').innerHTML = '';
      $('ndDate').value = today(); $('ndDate').max = today();
      ndShape(); ndSeed();
      window.ADspaceSheet.show($('ndSheet'), { opener: o.opener || null });
      ndPaint(true);
      if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan($('ndSheet'));
    }).catch(function (e) { if (nd.done) nd.done((e && e.message) || 'The templates could not be loaded.', 'err'); });
  }

  // ---- A document's record ------------------------------------------------------
  /* The record of a document from a template (`#drSheet`): its facts, its
     next step and its status track. Draft and Issued are done once issued;
     Awaiting signature and Signed where the client signs; Sealed where the
     template keeps a sealed copy. */
  var dr = { id: null, rec: null, doc: null, done: null, opener: null };
  var REC_SAID = {
    'not-found': 'This document no longer exists. Refresh the page.',
    'not-template': 'This document has no record. Download it from Documents.',
    denied: 'You do not have permission to change documents. Please ask an admin.',
    voided: 'This document is void.',
    'not-signed-kind': 'The client does not sign this document.',
    signed: 'This document is already signed.',
    'no-scan': 'Choose the scanned copy.',
    'bad-name': 'Enter the signer\'s name.',
    'too-long': 'Enter a designation of up to 80 characters.',
    'bad-date': 'Choose a date from the day the document was issued to today.',
    'not-signed': 'This document is not signed.',
    sealed: 'This document is sealed. The signature cannot be changed.',
    online: 'A signature made online cannot be changed.',
    'not-ready': 'Mark the document signed before sealing it.',
    'bad-key': 'The sealed copy could not be saved. Please try again.',
    'bad-sha': 'The sealed copy could not be saved. Please try again.'
  };
  function recSaid(d, fallback) { return (d && REC_SAID[d.error]) || fallback; }
  function when(iso) { var C = window.ADspaceClock; return iso && C ? C.date(iso) + ', ' + C.clock(iso) : ''; }
  function stateOf(r) {
    if (r.voided) return ['Void', 'is-danger'];
    if (r.sealed) return ['Sealed', 'is-ok'];
    if (r.client_signs && r.signed_at) return ['Signed', 'is-ok'];
    if (r.client_signs) return ['Awaiting signature', 'is-warn'];
    return ['Issued', 'is-off'];
  }
  function track(r) {
    var I = window.ADspaceIcons, sub = function (iso) { return iso ? esc(when(iso)) : ''; };
    var signedNow = r.client_signs && !r.signed_at && !r.voided, sealNow = r.sealed_copy && !r.sealed && !signedNow && !r.voided;
    return I.stepList([
      { state: 'done', glyph: 'pen', title: 'Draft', sub: sub(r.drafted_at) },
      { state: 'done', glyph: 'plane', title: 'Issued', sub: sub(r.issued_at) },
      r.client_signs && { state: r.signed_at ? 'done' : signedNow ? 'now' : '', glyph: 'mail', title: 'Awaiting signature',
        sub: r.signed_at ? '' : '', now: signedNow ? (r.sign_how === 'paper' ? 'On paper' : 'Online') : '' },
      r.client_signs && { state: r.signed_at ? 'done' : '', glyph: 'pen', title: 'Signed', sub: sub(r.signed_at) },
      r.sealed_copy && { state: r.sealed ? 'done' : sealNow ? 'now' : '', glyph: 'lock', title: 'Sealed', sub: sub(r.sealed_at),
        now: sealNow ? 'Ready to seal' : '' }
    ]);
  }
  function drPaint() {
    var r = dr.rec, body = $('drBody');
    if (!r) return;
    var st0 = stateOf(r), sg = r.signatory || {}, sd = r.signed || {}, who = sd.signer || {};
    var fact = function (k, v) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>' : ''; };
    var signedWord = r.signed_at ? esc([who.name, who.designation].filter(Boolean).join(', ')) +
      ' · ' + esc(sd.via === 'paper' ? 'on paper' + (sd.on ? ', ' + day(sd.on) : '') : when(r.signed_at)) : '';
    var mayWork = r.may_work && !r.voided;
    var canPaper = mayWork && r.client_signs && !r.signed_at;
    var canSeal = mayWork && r.sealed_copy && !r.sealed && (!r.client_signs || r.signed_at);
    var acts = [];
    /* The next step is the one blue act: signing on paper while it is
       awaited (online signing follows in its own release), then the seal. */
    /* Send for signature is blue where the template signs online, Mark as
       signed on paper where it signs on paper; both stay offered. */
    var online = r.sign_how !== 'paper';
    if (canPaper) {
      var sendB = '<button class="btn' + (online ? ' btn-primary' : '') + '" type="button" data-a="send">' + window.ADspaceIcons.glyph('mail') + '' +
        (r.sent_at ? 'Send again' : 'Send for signature') + '</button>';
      var paperB = '<button class="btn' + (online ? '' : ' btn-primary') + '" type="button" data-a="paper">' + window.ADspaceIcons.glyph('upload') + 'Mark as signed on paper</button>';
      acts.push(online ? sendB + paperB : paperB + sendB);
    }
    if (canSeal) acts.push('<button class="btn btn-primary" type="button" data-a="seal">' + window.ADspaceIcons.glyph('lock') + 'Seal</button>');
    acts.push('<button class="btn" type="button" data-a="dl">' + (r.sealed ? 'Download sealed copy' : 'Download') + '</button>');
    if (r.scan) acts.push('<button class="btn" type="button" data-a="scan">Open scanned copy</button>');
    if (mayWork && r.sealed && r.sent_to && sd.via === 'online') acts.push('<button class="btn" type="button" data-a="copy">' + window.ADspaceIcons.glyph('mail') + 'Email signed copy</button>');
    if (mayWork && r.signed_at && sd.via === 'paper' && !r.sealed) acts.push('<button class="btn btn-quiet" type="button" data-a="unsign">Mark not signed</button>');
    $('drHead').textContent = r.kind || 'Document';
    body.innerHTML =
      '<div class="dr-head"><p class="dr-sub">' + window.ADspaceCopy.ref(r.serial) + (r.company || r.client ? ' · ' + esc(r.company || r.client) : '') + '</p>' +
        '<span class="chip-state ' + st0[1] + '">' + esc(st0[0]) + '</span></div>' +
      '<dl class="ovfacts dr-facts">' +
        fact('Issued', esc(when(r.issued_at)) + (r.issued_by ? ' · ' + esc(r.issued_by) : '')) +
        fact('Signed by', esc([sg.name, sg.designation].filter(Boolean).join(', '))) +
        fact('Client signs', r.client_signs ? esc([(r.recipient || {}).attn, (r.recipient || {}).email].filter(Boolean).join(' · ') || (r.sign_how === 'paper' ? 'On paper' : 'Online')) : '') +
        fact('Sent', r.sent_at && !r.signed_at ? esc(when(r.sent_at) + (r.sent_to ? ' · ' + r.sent_to : '')) : '') +
        fact('Signed', signedWord + (sd.via === 'paper' && r.client_chop ? esc(sd.chop ? ' · client\'s chop on the scan' : ' · without the client\'s chop') : '')) +
        fact('Sealed', r.sealed ? esc(when(r.sealed_at) + (r.sealed_by ? ' · ' + r.sealed_by : '')) : '') +
        fact('Document ID', r.code ? '<span class="seal-mono">' + esc(DOCS().codeWord ? DOCS().codeWord(r.code) : r.code) + '</span>' : '') +
        (r.checks ? fact('Verify', esc(W.line.checked(r.checks))) : '') +
      '</dl>' +
      '<div class="dr-acts">' + acts.join('') + '</div>' +
      '<section class="dr-track" aria-labelledby="drTrackH"><h4 class="fsec-h" id="drTrackH">Status</h4>' + track(r) + '</section>';
    if (window.ADspaceIcons.fill) window.ADspaceIcons.fill(body);
  }
  function DOCS() { return window.ADspaceDocs || {}; }
  function drLoad() {
    var id = dr.id;
    window.ADspaceState.skeleton($('drBody'), 4);
    return Promise.all([db.rpc('doc_record', { p_doc: id }), db.from('documents').select('*').eq('id', id).maybeSingle()]).then(function (r) {
      if (id !== dr.id) return;
      var d = r[0].data || {};
      if (r[0].error || d.error) throw new Error(recSaid(d, rpcFail(r[0], 'The record could not be loaded.')));
      dr.rec = d; dr.doc = r[1] && !r[1].error ? r[1].data : null;
      drPaint();
    }).catch(function (e) {
      if (id !== dr.id) return;
      window.ADspaceState.failLine($('drBody'), 'The record', (e && e.message) || '', drLoad);
    });
  }
  function record(o) {
    if (!$('drSheet')) return;
    wire();
    dr.id = o.id; dr.rec = null; dr.doc = null; dr.done = o.done || dr.done; dr.opener = o.opener || null;
    msg('drMsg', '');
    window.ADspaceSheet.show($('drSheet'), { opener: dr.opener });
    drLoad();
  }
  /* What the PDF draws: the document as issued, the paper signer's name for
     the client's cell where it was entered online (release B). */
  function drDoc() {
    var d = dr.doc;
    if (!d) return null;
    var c = {}; Object.keys(d).forEach(function (k) { c[k] = d[k]; });
    var sd = (dr.rec && dr.rec.signed) || null;
    if (sd && sd.via === 'online') c.signedBy = { name: (sd.signer || {}).name, designation: (sd.signer || {}).designation, on: dr.rec.signed_at, signature: sd.signature };
    return c;
  }
  function drDownload(btn) {
    var r = dr.rec, d = drDoc();
    if (!r || !d) { msg('drMsg', 'The document could not be loaded. Refresh the page.', 'err'); return; }
    if (r.sealed) { fileRead('seal', btn, window.ADspaceLetters.fileName(d)); return; }
    btn.disabled = true;
    window.ADspaceLetters.download(d, function (warn) { btn.disabled = false; if (warn) msg('drMsg', warn, 'err'); });
  }
  /* A kept file (the sealed copy, the scan), read through sign-download. */
  function fileRead(kind, btn, name) {
    var tab = DOCS().tabFor ? DOCS().tabFor() : null;
    btn.disabled = true;
    db.functions.invoke('sign-download', { body: { document: { id: dr.id, kind: kind } } }).then(function (r) {
      return r.error ? null : API.fileOf(r.data);
    }).then(function (b) {
      btn.disabled = false;
      if (!b) throw new Error('unread');
      var ext = b.type === 'application/pdf' ? '.pdf' : b.type === 'image/png' ? '.png' : '.jpg';
      DOCS().save(b, kind === 'seal' ? name : String(dr.rec.serial).replace(/\//g, '-') + ' signed' + ext, tab);
    }).catch(function () {
      btn.disabled = false;
      if (DOCS().shut) DOCS().shut(tab);
      msg('drMsg', 'The file could not be opened. Please try again.', 'err');
    });
  }
  /* The sealed copy: the pages as issued with the Record of this Document
     after them, uploaded with its hash signed into the PUT, then kept. */
  function recordSteps(r) {
    var sd = r.signed || {}, who = sd.signer || {}, me = admin().me ? admin().me() : null;
    var steps = [{ step: 'issued', at: r.issued_at, by: r.issued_by, team: true }];
    (r.steps || []).forEach(function (x) {
      if (x.step === 'sent') steps.push({ step: 'sent', at: x.at, via: 'email', to: x.email, by: r.sent_by, team: true });
      if (x.step === 'opened' || x.step === 'code') steps.push({ step: x.step, at: x.at, email: x.email, country: x.country, device: x.device, party: 'Client' });
    });
    if (r.signed_at) steps.push({ step: 'signed', at: sd.via === 'paper' && sd.on ? sd.on + 'T04:00:00Z' : r.signed_at, by: who.name, role: who.designation,
      via: sd.via, email: sd.via === 'online' ? (sd.record || {}).email : '', device: sd.via === 'online' ? (sd.record || {}).device : '',
      entered_by: sd.via === 'paper' ? sd.by : '', entered_at: sd.via === 'paper' ? r.signed_at : null, scan: Boolean(r.scan), company: r.company || '' });
    /* The colleague who seals confirms it for the agency. */
    steps.push({ step: 'confirmed', at: new Date().toISOString(), by: me && me.name ? me.name : '', role: me && me.designation ? me.designation : '', team: true });
    return steps;
  }
  function drSeal(btn) {
    var r = dr.rec, d = drDoc(), S = window.ADspaceSeal, s3 = (window.ADSPACE_CONFIG || {}).s3 || {};
    if (!r || !d || !S || !admin().putToS3) { msg('drMsg', W.line.pdfLib, 'err'); return; }
    var company = r.company || r.client || '';
    var info = { ref: r.serial, docId: DOCS().codeWord ? DOCS().codeWord(r.code) : r.code, kind: 'document',
      verifyUrl: window.ADSPACE_CONFIG.verify.page + '?s=' + encodeURIComponent(r.serial),
      record: { steps: recordSteps(r) }, company: company, scan: Boolean(r.scan), signature: (r.signed || {}).via === 'online' ? (r.signed || {}).signature : null,
      sub: (r.kind || 'Document') + ' ' + r.serial + (r.signed_at ? ', signed' + ((r.signed || {}).via === 'paper' ? ' on paper' : '') + ' by ' +
        (((r.signed || {}).signer || {}).name || '') + (company ? ' for ' + company : '') : ', issued' + (company ? ' to ' + company : '')) +
        ' and sealed by ' + (ORG().name || agencyName()) + '.' };
    var blob;
    btn.disabled = true; btn.textContent = 'Sealing…';
    var fail = function (e) {
      btn.disabled = false; btn.innerHTML = window.ADspaceIcons.glyph('lock') + 'Seal';
      msg('drMsg', (e && e.message) || 'The sealed copy could not be saved. Please try again.', 'err');
    };
    window.ADspaceChrome.need(['sealpdf']).then(function () { return window.ADspaceLetters.seal(d, info); }).then(function (b) {
      blob = b;
      return db.functions.invoke(s3.functionName || 'sign-upload', {
        body: { ext: 'pdf', size: b.size, private: true, purpose: 'docseal', documentId: dr.id, sha256: b.seal.sha } });
    }).then(function (u) {
      var x = u.data || {};
      if (u.error || !x.uploadUrl || !x.key) throw new Error('The sealed copy could not be saved. Please try again.');
      return admin().putToS3(x.uploadUrl, blob, x.contentType || 'application/pdf', null,
        x.checksum ? { 'x-amz-checksum-sha256': x.checksum } : null).then(function () {
        return db.rpc('doc_seal', { p_doc: dr.id, p_key: x.key, p_sha: blob.seal.pagesSha });
      });
    }).then(function (res) {
      var x = res.data || {};
      if (res.error || x.error) throw new Error(recSaid(x, rpcFail(res, 'The sealed copy could not be saved. Please try again.')));
      if (x.ok && x.id) { dr.rec = x; drPaint(); } else drLoad();
      msg('drMsg', r.serial + ' sealed.', 'ok');
      if (dr.done) dr.done(r.serial + ' sealed.', 'ok');
    }).catch(fail);
  }
  function ORG() { return window.ADSPACE_ORG || {}; }
  /* Send for signature: the address prefilled from the document, changeable;
     the doc-sign function sends the request in the template's words. */
  var SEND_SAID = { 'bad-email': 'Enter a valid email address.', signed: 'This document is already signed.', voided: 'This document is void.',
    'not-signed-kind': 'The client does not sign this document.', denied: REC_SAID.denied, 'not-sent': 'Not sent. Please try again.',
    'not-sealed': 'Seal the document first.', 'module-off': W.line.notYet };
  function drSend() {
    var r = dr.rec;
    window.ADspaceConfirm.ask({ title: r.sent_at ? 'Send again?' : 'Send for signature', go: 'Send', wait: true,
      fields: [{ name: 'email', label: 'Email', value: r.sent_to || (r.recipient || {}).email || '', check: 'email' }],
      mail: function (get, host) {
        var em = String((get('email') && get('email').value) || '').trim();
        if (!W.emailOk(em)) { host.innerHTML = ''; host.classList.remove('mail-view'); return; }
        window.ADspaceMailView.soon(host, function () { return { fn: 'doc-sign', body: { action: 'send', document: dr.id, email: em } }; },
          function (code) { return SEND_SAID[code] || ''; });
      } }, function (v) {
      var em = String((v && v.email) || v || '').trim();
      if (!W.emailOk(em)) return Promise.resolve(SEND_SAID['bad-email']);
      return db.functions.invoke('doc-sign', { body: { action: 'send', document: dr.id, email: em } }).then(function (res) {
        var x = res.data || {};
        if (res.error || x.error) return SEND_SAID[x.error] || 'Not sent. Please try again.';
        msg('drMsg', 'Sent to ' + x.email + '.', 'ok');
        drLoad();
        return '';
      }).catch(function () { return 'Not sent. Please try again.'; });
    });
  }
  /* Email signed copy asks first, showing the email as it will go
     (PREVIEW BEFORE SEND, 2026-12-06). */
  function drCopy(btn) {
    var r = dr.rec;
    window.ADspaceConfirm.ask({ title: 'Email signed copy?', go: 'Send', wait: true,
      body: r.sent_to ? 'To ' + r.sent_to + '.' : '',
      mail: function (get, host) {
        window.ADspaceMailView.render(host, { fn: 'doc-sign', body: { action: 'copy', document: dr.id } }, function (code) { return SEND_SAID[code] || ''; });
      } }, function () {
      return db.functions.invoke('doc-sign', { body: { action: 'copy', document: dr.id } }).then(function (res) {
        var x = res.data || {};
        if (res.error || x.error) return SEND_SAID[x.error] || 'Not sent. Please try again.';
        msg('drMsg', 'Signed copy sent to ' + x.email + '.', 'ok');
        return '';
      }).catch(function () { return 'Not sent. Please try again.'; });
    });
  }
  function drUnsign() {
    var r = dr.rec;
    window.ADspaceConfirm.ask({ title: 'Mark not signed?', body: 'The scanned copy is kept. The document goes back to Awaiting signature.',
      go: 'Mark not signed', tone: 'warn' }, function () {
      db.rpc('doc_sign_revert', { p_doc: dr.id }).then(function (res) {
        var x = res.data || {};
        if (res.error || x.error) { msg('drMsg', recSaid(x, rpcFail(res, 'Not changed. The database refused the request.')), 'err'); return; }
        dr.rec = x; drPaint();
        msg('drMsg', r.serial + ': marked not signed.', 'ok');
      }).catch(function () { msg('drMsg', 'Not changed. The database refused the request.', 'err'); });
    });
  }

  // ---- Mark as signed on paper ---------------------------------------------------
  var dp = { file: null };
  function dpPaintFile() {
    var f = dp.file, box = $('dpFileBox');
    box.innerHTML = f
      ? '<div class="dm-attach"><span class="dm-attach-word"><span class="dm-attach-name">' + esc(f.name) + '</span><small class="muted">' +
          esc(f.size >= 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB') + '</small></span>' +
          '<button class="btn btn-sm" type="button" data-a="dpdrop">Remove</button></div>'
      : '<button class="btn btn-sm" type="button" data-a="dppick">' + window.ADspaceIcons.glyph('upload') + 'Choose file</button>';
    if (window.ADspaceIcons.fill) window.ADspaceIcons.fill(box);
  }
  function dpOpen(opener) {
    var r = dr.rec;
    if (!r) return;
    dp.file = null;
    $('dpFile').value = '';
    dpPaintFile();
    $('dpName').value = (r.recipient || {}).attn ? String(r.recipient.attn).replace(/^(Mr|Ms|Mrs|Mdm|Dr|Dato|Datin|Tan Sri|Puan|Encik|Cik)\.?\s+/i, '') : '';
    $('dpRole').value = '';
    $('dpDate').value = today(); $('dpDate').max = today(); $('dpDate').min = String(dr.doc && dr.doc.issued_at || '').slice(0, 10);
    $('dpChopRow').hidden = !r.client_chop;
    setOn('dpChop', true);
    msg('dpMsg', '');
    window.ADspaceSheet.show($('dpSheet'), { opener: opener || null });
  }
  function dpGo() {
    var b = $('dpGo'), s3 = (window.ADSPACE_CONFIG || {}).s3 || {}, f = dp.file;
    var name = $('dpName').value.trim(), on = $('dpDate').value;
    if (!f) { msg('dpMsg', REC_SAID['no-scan']); return; }
    if (name.length < 2) { msg('dpMsg', REC_SAID['bad-name']); $('dpName').focus(); return; }
    if (!on) { msg('dpMsg', REC_SAID['bad-date']); $('dpDate').focus(); return; }
    var ext = /pdf$/i.test(f.type) ? 'pdf' : /png$/i.test(f.type) ? 'png' : /jpe?g$/i.test(f.type) ? 'jpg' : '';
    if (!ext) { msg('dpMsg', 'Choose a PDF, JPG or PNG file.'); return; }
    if (f.size > 20 * 1024 * 1024) { msg('dpMsg', 'Choose a file of up to 20 MB.'); return; }
    b.disabled = true; b.textContent = 'Uploading…';
    var stop = function (line) { b.disabled = false; b.textContent = 'Mark as signed'; msg('dpMsg', line); };
    db.functions.invoke(s3.functionName || 'sign-upload', { body: { ext: ext, size: f.size, private: true, purpose: 'docscan', documentId: dr.id } }).then(function (u) {
      var x = u.data || {};
      if (u.error || !x.uploadUrl || !x.key) throw new Error('The file could not be uploaded. Please try again.');
      return admin().putToS3(x.uploadUrl, f, x.contentType || f.type, null).then(function () {
        return db.rpc('doc_sign_paper', { p_doc: dr.id, p_payload: { scan_key: x.key, name: name, designation: $('dpRole').value.trim(),
          signed_on: on, chop: dr.rec.client_chop ? isOn('dpChop') : false } });
      });
    }).then(function (res) {
      var x = res.data || {};
      if (res.error || x.error) { stop(recSaid(x, rpcFail(res, 'Not saved. Please try again.'))); return; }
      b.disabled = false; b.textContent = 'Mark as signed';
      window.ADspaceSheet.clean();
      dr.rec = x;
      record({ id: dr.id });
      var serial = x.serial;
      /* The way back, where it happened. */
      setTimeout(function () {
        if (admin().undoHere) admin().undoHere(serial + ' marked as signed.', function () {
          db.rpc('doc_sign_revert', { p_doc: dr.id }).then(function (r2) {
            var y = r2.data || {};
            if (r2.error || y.error) { msg('drMsg', recSaid(y, 'Not undone. The database refused the request.'), 'err'); return; }
            dr.rec = y; drPaint();
          }).catch(function () { msg('drMsg', 'Not undone. The database refused the request.', 'err'); });
        }, $('drBody'));
      }, 300);
    }).catch(function (e) { stop((e && e.message) || 'Not saved. Please try again.'); });
  }

  // ---- Documents › Create document ------------------------------------------
  /* One picker of every template the colleague may use: the company's own
     (New document's sheet) and the standard documents (their Issue sheet
     as today), each group drawn where it holds any. */
  var cd = { o: null };
  function pickRow(attr, name, meta) {
    return '<button class="cd-pick" type="button" ' + attr + '><span class="cd-name">' + esc(name) + '</span>' +
      '<span class="cd-meta">' + esc(meta) + '</span></button>';
  }
  function paintPick() {
    var box = $('cdList');
    /* From a client's record the templates for a client, from a colleague's
       HR's; from Documents every one the colleague may use. */
    var fam = cd.o.families || null;
    var fits = function (hr) { return !fam || (fam.indexOf('hr') > -1 ? hr : fam.indexOf('client') > -1 ? !hr : true); };
    var own = (st.rows || []).filter(function (t) { return t.may_use && fits(isHr(t)) && (!fam || fam.indexOf('client') < 0 || t.family !== 'hr'); });
    var built = (st.builtins || []).filter(function (x) {
      return x.kind === 'type' && x.may_use && x.active !== false && (!cd.o.mayType || cd.o.mayType(x)) && (!fam || fam.indexOf(x.family) > -1);
    });
    if (!own.length && !built.length) { box.innerHTML = '<p class="emptyline">No templates you can use. Please ask an admin.</p>'; return; }
    box.innerHTML = (own.length ? '<h4 class="fsec-h">Your templates</h4><div class="cd-group">' + own.map(function (t) {
      return pickRow('data-tpl="' + esc(t.id) + '"', t.name, formatWord(t));
    }).join('') + '</div>' : '') + (built.length ? '<h4 class="fsec-h">Standard documents</h4><div class="cd-group">' + built.map(function (x) {
      return pickRow('data-type="' + esc(x.key) + '"', x.name, builtinFormat(x));
    }).join('') + '</div>' : '');
  }
  function pickOpen(o) {
    cd.o = o || {};
    var box = $('cdList');
    window.ADspaceState.skeleton(box, 4);
    window.ADspaceSheet.show($('cdSheet'), { opener: cd.o.opener || null });
    read().then(paintPick).catch(function (e) { window.ADspaceState.failLine(box, 'The templates', (e && e.message) || '', function () { pickOpen(cd.o); }); });
  }

  var wired = false;
  function wire() {
    if (wired) return;
    wired = true;
    var on = function (id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); };
    on('dtplClose', 'click', function () { window.ADspaceSheet.close(); });
    on('dtplCancel', 'click', function () { window.ADspaceSheet.close(); });
    on('dtplNew', 'click', function () { openEditReady(null); });
    on('dtplEditClose', 'click', function () { openList({}); });
    on('dtplEditCancel', 'click', function () { openList({}); });
    on('dtplSave', 'click', save);
    on('dtplFormat', 'change', function () { shape(); preview(); });
    on('dtplUse', 'change', shape);
    on('dtplList', 'click', function (e) {
      /* A press anywhere on a row but its ⋯ opens it (QR, 2026-12-06). */
      var row = e.target.closest('tr[data-id], tr[data-builtin]'), a = e.target.closest('[data-a]');
      if (!row || (!a && (!st.manage || e.target.closest('.dtpl-acts')))) return;
      var act = a ? a.getAttribute('data-a') : 'edit', x = row.hasAttribute('data-builtin') ? builtinOf(row.getAttribute('data-builtin')) : null;
      var t = x ? null : byId(row.getAttribute('data-id'));
      if (!t && !x) return;
      if (act === 'menu') {
        e.stopPropagation();
        var m = row.querySelector('[data-menu]'), was = m.hidden;
        shutMenus();
        m.hidden = !was; a.setAttribute('aria-expanded', String(was));
        if (was) window.ADspaceMenu.place(a, m);
        return;
      }
      shutMenus();
      if (x) { if (act === 'edit') openBuiltin(x, row.querySelector('[data-a="menu"]') || row); else if (act === 'use') askUse(x); else if (act === 'active') setActive(x); return; }
      if (act === 'edit') openEditReady(t);
      else if (act === 'dup') openEditReady(t, true);
      else if (act === 'remove') removeOne(t);
    });
    on('dtplFields', 'mousedown', function (e) { if (e.target.closest('[data-field]')) e.preventDefault(); });
    on('dtplFields', 'click', function (e) { var b = e.target.closest('[data-field]'); if (b) insertField(b.getAttribute('data-field')); });
    on('dtplEdit', 'focusin', function (e) { if (e.target.hasAttribute && e.target.hasAttribute('data-tplfield')) lastField = e.target; });
    on('dtplEdit', 'input', preview);
    on('dtplEdit', 'change', preview);
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#dtplList .dtpl-acts, #dtplOwn .dtpl-acts')) shutMenus(); });
    window.ADspaceMenu.onScroll(shutMenus);
    on('cdClose', 'click', function () { window.ADspaceSheet.close(); });
    on('cdCancel', 'click', function () { window.ADspaceSheet.close(); });
    on('cdList', 'click', function (e) {
      var b = e.target.closest('.cd-pick');
      if (!b) return;
      var o = cd.o || {};
      window.ADspaceSheet.close();
      if (b.hasAttribute('data-tpl')) ndOpen({ tpl: b.getAttribute('data-tpl'), opener: o.opener, done: o.done, client: o.client || null, member: o.member || null });
      else if (o.issue) o.issue(b.getAttribute('data-type'));
    });
    on('ndClose', 'click', function () { window.ADspaceSheet.close(); });
    on('ndCancel', 'click', function () { window.ADspaceSheet.close(); });
    on('ndTpl', 'change', function () { ndShape(); msg('ndMsg', ''); });
    on('ndClient', 'change', ndSeed);
    on('ndPreview', 'click', ndPreview);
    on('ndPrevBack', 'click', ndPreviewBack);
    on('ndSheet', 'input', function () { ndPaint(); });
    on('ndGo', 'click', ndIssue);
    on('ndClient', 'change', ndShape);
    on('ndMember', 'change', ndShape);
    on('ndDate', 'change', ndShape);
    on('ndOwn', 'keydown', function (e) {
      var inp = e.target.closest && e.target.closest('.dtpl-listin');
      if (!inp) return;
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); listAdd(inp); }
      else if (e.key === 'Backspace' && !inp.value) {
        var box = inp.closest('[data-list]'), name = box.getAttribute('data-list');
        if ((nd.lists[name] || []).length) { nd.lists[name].pop(); paintItems(box); }
      }
    });
    /* An optional passage's switch shows its box and draws the letter with
       or without it. */
    on('ndOwn', 'change', function (e) {
      var sw = e.target.closest && e.target.closest('[data-opt]');
      if (!sw) return;
      var box = $('ndOwn').querySelector('[data-optbox="' + sw.getAttribute('data-opt').replace(/"/g, '') + '"]');
      if (box) box.hidden = !sw.checked;
      if (sw.checked && box) { var ta = box.querySelector('textarea'); if (ta) ta.focus(); }
      ndPaint();
    });
    on('ndOwn', 'focusout', function (e) { var inp = e.target.closest && e.target.closest('.dtpl-listin'); if (inp) listAdd(inp); });
    on('ndOwn', 'click', function (e) {
      var x = e.target.closest('.dtpl-itemx');
      if (x) {
        var box = x.closest('[data-list]'), name = box.getAttribute('data-list');
        nd.lists[name].splice(Number(x.getAttribute('data-i')), 1);
        paintItems(box);
        box.querySelector('.dtpl-listin').focus();
        return;
      }
      var lb = e.target.closest('.dtpl-listbox');
      if (lb && e.target === lb) lb.querySelector('.dtpl-listin').focus();
    });
    /* The template's switches and its fields filled at issue. */
    ['dtplRcptOn', 'dtplInternal', 'dtplClientSigns', 'dtplClientChop', 'dtplSigned', 'dtplChop', 'dtplSealed'].forEach(function (id) {
      on(id, 'click', function () {
        if (id === 'dtplChop' && !isOn(id) && !st.chop) { msg('dtplEditMsg', SAID['no-chop']); return; }
        setOn(id, !isOn(id));
        /* A sealed copy follows the client's signature, still changeable. */
        if (id === 'dtplClientSigns') setOn('dtplSealed', isOn(id));
        shape(); preview();
      });
    });
    on('dtplHow', 'change', function () { shape(); preview(); });
    on('dtplSeries', 'change', shape);
    on('dtplOwnAdd', 'click', function () { askOwn(null); });
    on('dtplOwn', 'click', function (e) {
      var a = e.target.closest('[data-a]'), li = e.target.closest('li[data-i]');
      if (!a || !li) return;
      var i = Number(li.getAttribute('data-i')), act = a.getAttribute('data-a');
      if (act === 'ownmenu') {
        e.stopPropagation();
        var m = li.querySelector('[data-menu]'), was = m.hidden;
        shutMenus();
        m.hidden = !was; a.setAttribute('aria-expanded', String(was));
        if (was) window.ADspaceMenu.place(a, m);
        return;
      }
      shutMenus();
      if (act === 'ownedit') askOwn(i);
      else if (act === 'owndel') { mg.own.splice(i, 1); paintOwn(); preview(); }
    });
    /* The record and Mark as signed on paper. */
    on('drClose', 'click', function () { window.ADspaceSheet.close(); });
    on('drBody', 'click', function (e) {
      var a = e.target.closest('[data-a]');
      if (!a) return;
      var act = a.getAttribute('data-a');
      if (act === 'paper') dpOpen(a);
      else if (act === 'send') drSend();
      else if (act === 'copy') drCopy(a);
      else if (act === 'seal') drSeal(a);
      else if (act === 'dl') drDownload(a);
      else if (act === 'scan') fileRead('scan', a, '');
      else if (act === 'unsign') drUnsign();
    });
    on('dpClose', 'click', function () { record({ id: dr.id }); });
    on('dpCancel', 'click', function () { record({ id: dr.id }); });
    on('dpGo', 'click', dpGo);
    on('dpChop', 'click', function () { setOn('dpChop', !isOn('dpChop')); });
    on('dpFileBox', 'click', function (e) {
      var a = e.target.closest('[data-a]');
      if (!a) return;
      if (a.getAttribute('data-a') === 'dppick') $('dpFile').click();
      else { dp.file = null; $('dpFile').value = ''; dpPaintFile(); }
    });
    on('dpFile', 'change', function () { dp.file = $('dpFile').files[0] || null; dpPaintFile(); msg('dpMsg', ''); });
  }

  window.ADspaceDocTpl = {
    /* Settings › Templates › Documents. */
    manage: function (o) {
      if (!$('dtplSheet')) return;
      wire();
      mg.opener = (o && o.opener) || null; mg.done = (o && o.done) || null;
      openList(o);
    },
    /* Documents › New document; `o.done(line, tone)` says how it went. */
    create: function (o) { if (!$('ndSheet')) return; wire(); ndOpen(o); },
    /* Documents › Create document: the picker. `o.issue(typeId)` opens a
       standard document's own Issue sheet; `o.mayType(x)` keeps one the
       page would refuse off the list. */
    pick: function (o) { if (!$('cdSheet')) return; wire(); pickOpen(o); },
    /* A document from a template: its record (`o.id`, `o.opener`,
       `o.done(line, tone)`). */
    record: function (o) { record(o || {}); },
    /* The Settings row's line: how many templates stand. */
    count: function () { return read().then(function (rows) { return rows.length; }); }
  };
})();

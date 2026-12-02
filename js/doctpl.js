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
  var PEN = window.ADspaceIcons.glyph('pen');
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
    'serial-taken': 'This reference was just used. Press Issue again for the next one.',
    'no-serial': 'This number series is not set up yet. Please contact an admin.'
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
    'signer title': 'Choose who signs the document. Their designation is set in Team.' };
  function missingWord(f) { return MISSING[f] || 'Fill in every field the template holds.'; }
  function rpcFail(r, fallback) {
    return r && r.error && /function|schema cache/i.test(r.error.message || '') ? W.line.notYet : fallback;
  }
  function msg(id, text, tone) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }

  // ---- What both sheets read -------------------------------------------------
  var st = { rows: null, builtins: [], fields: [], manage: false, series: {}, err: '' };
  function read() {
    return Promise.all([db.rpc('doc_templates_list'), db.rpc('id_formats_list')]).then(function (r) {
      var d = r[0].data || {};
      if (r[0].error) throw new Error(rpcFail(r[0], 'The templates could not be loaded.'));
      if (d.error) throw new Error(d.error === 'denied' ? SAID.denied : 'The templates could not be loaded.');
      st.rows = d.rows || [];
      st.builtins = d.builtins || [];
      st.manage = Boolean(d.manage);
      st.fields = (d.fields || []).filter(function (f) { return !/^agency\b/.test(f); });
      st.series = {};
      ((r[1] && r[1].data) || []).forEach(function (f) { if (W.line.docSeries[f.kind]) st.series[f.kind] = f; });
      return st.rows;
    });
  }
  /* A series' next reference as the database writes it: ADP/{prefix}{YYMM}-{n}. */
  function nextRef(kind) {
    var f = st.series[kind];
    if (!f) return '';
    var t = today(), n = String(Math.max(1, Number(f.next) || 1));
    while (n.length < (Number(f.width) || 4)) n = '0' + n;
    return 'ADP/' + f.prefix + String(t).slice(2, 4) + String(t).slice(5, 7) + '-' + n;
  }
  function formatWord(t) { return docFormat(t.format, t.internal, t.signed); }
  /* A built-in document: its name, and its format as the template it uses. */
  var BUILTIN_SIGNED = { offer: true, 'hr.offer': false, 'hr.contract': true };
  function builtinName(b) { return b.kind === 'type' ? b.name : DOC_BUILTIN[b.key] || b.key; }
  function builtinFormat(b) { return docFormat('letter', false, b.kind === 'type' ? b.signed : BUILTIN_SIGNED[b.key]); }
  function useWord(x) { return docUseWord(x.use_section, x.use_level); }
  function byId(id) { return (st.rows || []).filter(function (t) { return t.id === id; })[0]; }

  /* The agency's own fields as the profile holds them, so a preview reads
     as the PDF will (js/api.js, the one copy of the list). */
  function agency(s) { return API.agencyFill ? API.agencyFill(String(s == null ? '' : s)) : String(s == null ? '' : s); }

  /* A template's PDF from words and values: the same snapshot a document
     holds, drawn by js/letters.js. */
  function draft(t, words, values, serial) {
    var f = function (s) { var o = window.ADspaceTpl.fill(agency(s), values || {}); return o.text; };
    var body = {}, lang = t.language || 'en';
    body[lang] = f(words.body);
    body.template = { format: t.format, internal: Boolean(t.internal) };
    var sig = values && values['signer name'] ? { name: values['signer name'], designation: values['signer title'] || '' }
      : { name: '{signer name}', designation: '{signer title}' };
    return {
      serial: serial || 'PREVIEW', draft: true, family: 'other', kind: t.name || 'Document', signed: Boolean(t.signed),
      issued_at: (values && values.iso) || today(), title: f(words.subject), salutation: '', closing: '',
      recipient: t.format === 'letter' ? { name: f(t.to_line), attn: f(t.attention_line), address: f(t.address_line), date: f(t.date_line) }
        : { date: f(t.date_line) },
      body: body, languages: [lang], signatory: sig
    };
  }

  // ---- Settings › Templates › Documents ---------------------------------------
  var mg = { opener: null, done: null, editing: null, preview: 0, painted: 0 };
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#dtplList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#dtplList .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function paintList() {
    var box = $('dtplList');
    if (!box) return;
    $('dtplNew').hidden = !st.manage || !st.rows;
    if (st.err) { window.ADspaceState.failLine(box, 'The templates', st.err, loadList); return; }
    if (!st.rows) { window.ADspaceState.skeleton(box, 4); return; }
    /* A row: the name, the format, who can use it and when it was last
       used; a phone reads the three facts under the name, on one line. */
    var row = function (attr, name, chip, format, use, used, acts) {
      used = used ? day(used) : 'Not used';
      return '<tr ' + attr + '><td>' + esc(name) + chip + '<span class="dtpl-sub">' + esc([format, use, used].join(' · ')) + '</span></td>' +
        '<td>' + esc(format) + '</td><td class="dtpl-mute">' + esc(use) + '</td><td class="dtpl-mute">' + esc(used) + '</td>' +
        (st.manage ? '<td class="dtpl-act"><span class="dtpl-acts">' + acts + '</span></td>' : '') + '</tr>';
    };
    var menu = function (name, items) {
      return '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions for ' + esc(name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items(items) + '</div>';
    };
    var pen = function (name) { return '<button class="iconbtn" type="button" data-a="edit" aria-label="Edit ' + esc(name) + '">' + PEN + '</button>'; };
    var head = '<thead><tr><th>Name</th><th>Format</th><th>Who can use it</th><th>Last used</th>' +
      (st.manage ? '<th><span class="sr">Actions</span></th>' : '') + '</tr></thead>';
    var own = st.rows.map(function (t) {
      return row('data-id="' + esc(t.id) + '"', t.name, t.language === 'zh' ? ' <span class="chip">中文</span>' : '', formatWord(t), useWord(t), t.last_used_at,
        pen(t.name) + menu(t.name, [[{ a: 'dup', label: 'Duplicate' }], [{ a: 'remove', label: 'Remove' }]]));
    }).join('');
    var built = st.builtins.map(function (x) {
      return row('data-builtin="' + esc(x.kind + ':' + x.key) + '"', builtinName(x), '', builtinFormat(x), useWord(x), x.last_used_at,
        pen(builtinName(x)) + menu(builtinName(x), [[{ a: 'use', label: 'Change who can use it' }]]));
    }).join('');
    box.innerHTML = '<h4 class="fsec-h">Your templates</h4>' +
      (own ? '<table class="dtpl-list">' + head + '<tbody>' + own + '</tbody></table>' : '<p class="emptyline">No templates.</p>') +
      (built ? '<h4 class="fsec-h dtpl-head">Standard documents</h4><table class="dtpl-list">' + head + '<tbody>' + built + '</tbody></table>' : '');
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
      var go = function () { window.ADspaceRegister.openType(x.key, btn); };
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
        { name: 'level', label: 'Level', half: true, choices: USE_LEVELS, value: x.use_level || 'work' }]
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

  /* One template: the fields at the left, the paper at the right. */
  function fillSeries(sel, cur) {
    sel.innerHTML = Object.keys(W.line.docSeries).map(function (k) {
      var nx = nextRef(k);
      return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(W.line.docSeries[k] + (nx ? ' · ' + nx : '')) + '</option>';
    }).join('');
  }
  function shape() {
    var letter = $('dtplFormat').value === 'letter';
    $('dtplRcpt').hidden = !letter;
    $('dtplInternalRow').hidden = letter;
    if (letter) $('dtplInternal').checked = false;
  }
  function typed() {
    return {
      name: $('dtplName').value.trim(), language: $('dtplLang').value, format: $('dtplFormat').value,
      internal: $('dtplFormat').value === 'standard' && $('dtplInternal').checked, signed: $('dtplSigned').checked,
      series: $('dtplSeries').value, to_line: $('dtplTo').value.trim(), attention_line: $('dtplAttn').value.trim(),
      address_line: $('dtplAddr').value.trim(), date_line: $('dtplDate').value.trim(),
      subject: $('dtplSubject').value.trim(), body: $('dtplBody').value.replace(/\r/g, '').trim(),
      use_section: $('dtplUse').value, use_level: $('dtplUseLevel').value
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
        var blob = new Blob([bytes], { type: 'application/pdf' });
        host.innerHTML = '';
        host.setAttribute('aria-busy', 'true');
        D.paintPages(host, blob, URL.createObjectURL(blob), 'Preview');
      }).catch(function () { if (seq === mg.painted) host.textContent = W.line.pdfFail; });
    }, 500);
  }
  function openEdit(t, copy) {
    mg.editing = copy ? null : t;
    var v = t || { language: 'en', format: 'letter', signed: true, series: 'doc_letter', to_line: '{recipient name}',
      attention_line: '{attention}', address_line: '{company}\n{address}', date_line: '{date}', subject: '', body: '' };
    $('dtplEditHead').textContent = t && !copy ? 'Edit document template' : 'New document template';
    $('dtplName').value = copy ? 'Copy of ' + v.name : v.name || '';
    $('dtplLang').value = v.language || 'en';
    $('dtplFormat').value = v.format || 'letter';
    $('dtplInternal').checked = Boolean(v.internal);
    $('dtplSigned').checked = v.signed !== false;
    fillSeries($('dtplSeries'), v.series || 'doc_letter');
    $('dtplUse').innerHTML = useChoices(false).map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + '</option>'; }).join('');
    $('dtplUse').value = v.use_section || 'register.documents';
    $('dtplUseLevel').value = v.use_level || 'work';
    $('dtplTo').value = v.to_line || ''; $('dtplAttn').value = v.attention_line || '';
    $('dtplAddr').value = v.address_line || ''; $('dtplDate').value = v.date_line || '';
    $('dtplSubject').value = v.subject || ''; $('dtplBody').value = v.body || '';
    $('dtplFields').innerHTML = st.fields.map(function (f) {
      return '<button class="btn btn-sm" type="button" data-field="' + esc(f) + '">{' + esc(f) + '}</button>';
    }).join('');
    ['dtplLang', 'dtplFormat'].forEach(function (id) { if (window.ADspaceForm && window.ADspaceForm.segment) window.ADspaceForm.segment($(id)); });
    shape();
    msg('dtplEditMsg', '');
    $('dtplPreview').innerHTML = '';
    window.ADspaceSheet.show($('dtplEdit'), { opener: mg.opener, onClose: function () { clearTimeout(mg.preview); mg.painted++; } });
    if (window.ADspaceGrow) window.ADspaceGrow.fit($('dtplEdit'));
    preview();
  }
  var lastField = null;
  function insertField(name) {
    var el = lastField && document.body.contains(lastField) ? lastField : $('dtplBody');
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
    b.disabled = true;
    db.rpc('doc_template_save', {
      p_id: t ? t.id : null, p_name: v.name, p_language: v.language, p_format: v.format, p_internal: v.internal,
      p_signed: v.signed, p_series: v.series, p_to: v.to_line, p_attention: v.attention_line, p_address: v.address_line,
      p_date_line: v.date_line, p_subject: v.subject, p_body: v.body, p_use_section: v.use_section, p_use_level: v.use_level,
      p_expected: t ? t.updated_at : null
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
  var nd = { clients: null, members: [], contact: null, idem: '', done: null, seq: 0 };
  function ndTpl() { return byId($('ndTpl').value); }
  function words(t) { return [t.to_line, t.attention_line, t.address_line, t.date_line, t.subject, t.body].join('\n'); }
  function holds(t, f) { return new RegExp('\\{\\s*' + f.replace(/ /g, '\\s+') + '\\s*\\}', 'i').test(words(t)); }
  function ndShape() {
    var t = ndTpl();
    if (!t) return;
    $('ndRcpt').hidden = t.format !== 'letter';
    $('ndSubjectWrap').hidden = !holds(t, 'subject');
    $('ndSignerWrap').hidden = !t.signed && !holds(t, 'signer name') && !holds(t, 'signer title');
    var nx = nextRef(t.series);
    $('ndRef').textContent = nx ? nx + ' (next in ' + W.line.docSeries[t.series] + ')' : W.line.docSeries[t.series] || '';
  }
  function clientOf(id) { return (nd.clients || []).filter(function (c) { return c.id === id; })[0]; }
  /* The recipient from the client record: its registered name, billing
     address and main contact, each changeable; a line typed over is kept. */
  var seeded = { to: '', addr: '', attn: '' };
  function ndSeed() {
    var c = clientOf($('ndClient').value), seq = ++nd.seq;
    var put = function (id, key, v) { var el = $(id); if (!el.value.trim() || el.value === seeded[key]) { el.value = v || ''; seeded[key] = el.value; } };
    put('ndTo', 'to', c ? c.legal_name || c.name : '');
    put('ndAddr', 'addr', c ? c.billing_address || '' : '');
    put('ndAttn', 'attn', '');
    if (!c) return;
    db.from('client_contacts').select('name, salutation, is_primary').eq('client_id', c.id).is('archived_at', null).then(function (r) {
      if (seq !== nd.seq || r.error || !(r.data || []).length) return;
      var p = r.data.filter(function (x) { return x.is_primary; })[0] || r.data[0];
      put('ndAttn', 'attn', [p.salutation, p.name].filter(Boolean).join(' '));
    }).catch(function () {});
  }
  function ndValues() {
    var c = clientOf($('ndClient').value), sg = nd.members.filter(function (m) { return m.id === $('ndSigner').value; })[0];
    var iso = $('ndDate').value || today();
    return {
      iso: iso, date: window.ADspaceDocs.refDate(iso), 'recipient name': $('ndTo').value.trim(), attention: $('ndAttn').value.trim(),
      company: c ? c.legal_name || c.name : $('ndTo').value.trim(), address: $('ndAddr').value.trim(),
      subject: $('ndSubject').value.trim(), 'signer name': sg ? sg.name : '', 'signer title': sg ? sg.designation || '' : ''
    };
  }
  /* A field the words hold and nothing fills is named before anything is
     drawn or spent; the reference is the database's at Issue. */
  function ndMissing(t, v) {
    var miss = '';
    ['recipient name', 'attention', 'company', 'address', 'subject', 'signer name', 'signer title'].some(function (f) {
      if (holds(t, f) && !String(v[f] || '').trim()) { miss = f; return true; }
      return false;
    });
    return miss;
  }
  function ndGather(forIssue) {
    var t = ndTpl();
    if (!t) { msg('ndMsg', 'Choose a template.'); return null; }
    var v = ndValues();
    if (forIssue) {
      var miss = ndMissing(t, v);
      if (miss) { msg('ndMsg', missingWord(miss)); return null; }
      if (t.signed && !v['signer name']) { msg('ndMsg', SAID['no-signatory']); $('ndSigner').focus(); return null; }
    }
    return { t: t, v: v };
  }
  function ndPreview() {
    var g = ndGather(false);
    if (!g) return;
    msg('ndMsg', '');
    var vals = {}, k;
    for (k in g.v) if (g.v[k]) vals[k] = g.v[k];
    vals.reference = nextRef(g.t.series) || 'PREVIEW';
    var doc = draft(g.t, { subject: g.t.subject, body: g.t.body }, vals, vals.reference);
    var btn = $('ndPreview'), tab = window.ADspaceDocs.previewTab();
    btn.disabled = true;
    window.ADspaceLetters.render(doc).then(function (bytes) {
      btn.disabled = false;
      window.ADspaceDocs.save(new Blob([bytes], { type: 'application/pdf' }), 'Preview ' + window.ADspaceLetters.fileName(doc), tab);
    }).catch(function (e) {
      btn.disabled = false;
      window.ADspaceDocs.shut && window.ADspaceDocs.shut(tab);
      msg('ndMsg', (e && e.message) || W.line.pdfFail);
    });
  }
  function ndIssue() {
    var g = ndGather(true);
    if (!g) return;
    var go = $('ndGo'), v = g.v;
    nd.idem = nd.idem || window.ADspaceDocs.idemKey();
    go.disabled = true; go.textContent = 'Issuing…';
    db.rpc('doc_template_issue', {
      p_template: g.t.id, p_client: $('ndClient').value || null,
      p_values: { date: v.date, 'recipient name': v['recipient name'], attention: v.attention, company: v.company, address: v.address },
      p_subject: v.subject, p_issued_at: v.iso,
      p_signatory: v['signer name'] ? { name: v['signer name'], designation: v['signer title'] } : null, p_idem: nd.idem
    }).then(function (r) {
      go.disabled = false; go.textContent = 'Issue';
      var d = r.data || {};
      if (r.error || d.error) { msg('ndMsg', d.error === 'denied' ? SAID['use-denied'] : said(d, rpcFail(r, 'Not issued. Please try again.'))); return; }
      nd.idem = '';
      var done = nd.done;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      db.from('documents').select('*').eq('id', d.id).single().then(function (r2) {
        var line = d.serial + (d.repeat ? ' was already issued.' : ' issued.');
        if (r2.error || !r2.data) { if (done) done(line + ' ' + W.line.issuedNoPdf, 'warn'); return; }
        window.ADspaceLetters.download(r2.data, function (warn) { if (done) done(line + (warn ? ' ' + warn : ''), warn ? 'warn' : 'ok'); });
      }).catch(function () { if (done) done(d.serial + ' issued. ' + W.line.issuedNoPdf, 'warn'); });
    }).catch(function () { go.disabled = false; go.textContent = 'Issue'; msg('ndMsg', 'Not issued. Please try again.'); });
  }
  function ndPeople() {
    if (nd.clients) return Promise.resolve();
    var mod = !(admin().moduleOn) || admin().moduleOn('clients');
    return Promise.all([
      mod ? API.readPages(function () { return db.from('clients').select('id, name, client_code, stage').order('name').order('id'); })
        .then(function (r) { return r.error ? [] : API.withBilling(r.data || []).then(function () { return r.data || []; }); }) : Promise.resolve([]),
      db.from('team_members').select('id, name, designation, active').eq('active', true).order('name')
    ]).then(function (r) {
      nd.clients = r[0] || [];
      nd.members = (r[1] && !r[1].error && r[1].data) || [];
    });
  }
  function ndOpen(o) {
    o = o || {};
    nd.done = o.done || null;
    nd.idem = '';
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
      if (o.client) $('ndClient').value = o.client;
      if (o.tpl) $('ndTpl').value = o.tpl;
      var me = admin().me ? admin().me() : null;
      $('ndSigner').innerHTML = '<option value="">Choose</option>' + nd.members.map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(m.name + (m.designation ? ' · ' + m.designation : '')) + '</option>';
      }).join('');
      if (me && me.id) $('ndSigner').value = me.id;
      ['ndTo', 'ndAttn', 'ndAddr', 'ndSubject'].forEach(function (id) { $(id).value = ''; });
      seeded = { to: '', addr: '', attn: '' };
      $('ndDate').value = today(); $('ndDate').max = today();
      ndShape(); ndSeed();
      window.ADspaceSheet.show($('ndSheet'), { opener: o.opener || null });
      if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan($('ndSheet'));
    }).catch(function (e) { if (nd.done) nd.done((e && e.message) || 'The templates could not be loaded.', 'err'); });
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
    var own = (st.rows || []).filter(function (t) { return t.may_use; });
    var built = (st.builtins || []).filter(function (x) { return x.kind === 'type' && x.may_use && (!cd.o.mayType || cd.o.mayType(x)); });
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
    on('dtplNew', 'click', function () { openEdit(null); });
    on('dtplEditClose', 'click', function () { openList({}); });
    on('dtplEditCancel', 'click', function () { openList({}); });
    on('dtplSave', 'click', save);
    on('dtplFormat', 'change', function () { shape(); preview(); });
    on('dtplList', 'click', function (e) {
      var row = e.target.closest('tr[data-id], tr[data-builtin]'), a = e.target.closest('[data-a]');
      if (!row || !a) return;
      var act = a.getAttribute('data-a'), x = row.hasAttribute('data-builtin') ? builtinOf(row.getAttribute('data-builtin')) : null;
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
      if (x) { if (act === 'edit') openBuiltin(x, a); else if (act === 'use') askUse(x); return; }
      if (act === 'edit') openEdit(t);
      else if (act === 'dup') openEdit(t, true);
      else if (act === 'remove') removeOne(t);
    });
    on('dtplFields', 'mousedown', function (e) { if (e.target.closest('[data-field]')) e.preventDefault(); });
    on('dtplFields', 'click', function (e) { var b = e.target.closest('[data-field]'); if (b) insertField(b.getAttribute('data-field')); });
    on('dtplEdit', 'focusin', function (e) { if (e.target.hasAttribute && e.target.hasAttribute('data-tplfield')) lastField = e.target; });
    on('dtplEdit', 'input', preview);
    on('dtplEdit', 'change', preview);
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#dtplList .dtpl-acts')) shutMenus(); });
    window.ADspaceMenu.onScroll(shutMenus);
    on('cdClose', 'click', function () { window.ADspaceSheet.close(); });
    on('cdCancel', 'click', function () { window.ADspaceSheet.close(); });
    on('cdList', 'click', function (e) {
      var b = e.target.closest('.cd-pick');
      if (!b) return;
      var o = cd.o || {};
      window.ADspaceSheet.close();
      if (b.hasAttribute('data-tpl')) ndOpen({ tpl: b.getAttribute('data-tpl'), opener: o.opener, done: o.done });
      else if (o.issue) o.issue(b.getAttribute('data-type'));
    });
    on('ndClose', 'click', function () { window.ADspaceSheet.close(); });
    on('ndCancel', 'click', function () { window.ADspaceSheet.close(); });
    on('ndTpl', 'change', function () { ndShape(); msg('ndMsg', ''); });
    on('ndClient', 'change', ndSeed);
    on('ndPreview', 'click', ndPreview);
    on('ndGo', 'click', ndIssue);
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
    /* The Settings row's line: how many templates stand. */
    count: function () { return read().then(function (rows) { return rows.length; }); }
  };
})();

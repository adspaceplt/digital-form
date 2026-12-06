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
  var LEAD = { 'quote.': 'Quotation page · ' };
  function nameOf(key) {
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

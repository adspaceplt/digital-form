/* Email templates (2026-11-10; the overnight Settings review): every email
 * wording the portal sends, one editor for all of them, opened from one
 * place: Settings, Messages, Email templates, a row a family (Client,
 * Supplier, Creator and Candidate email templates, Sign-in email templates; the
 * user, 2026-11-25: "Sorry inside Messages"), each opening that family's
 * templates alone. #1419 had put them in each section's ⋯, a misread of
 * the ask.
 *
 *   ADspaceMailTpl.open(btn, say, rec)   one recipient's templates
 *   ADspaceMailTpl.may(rec)              whether the reader may open them
 *   ADspaceMailTpl.count(rec)            the line under its Settings row
 *
 * The words stay where each sender reads them (supplier_email_templates,
 * client_email_templates, email_templates, the two invoice tables,
 * creator_email_templates, code_email_template): each template saves
 * through its own function,
 * which refuses a field its sender cannot fill (template_check). The fields
 * a template may hold are the database's (template_fields_all), shown as
 * chips that insert at the caret; one typed that is not among them is
 * marked as it is typed, in the field and in the preview beside it. */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  function cli() { return window.ADspaceAPI && window.ADspaceAPI.client; }
  function $(id) { return document.getElementById(id); }
  var esc = function (s) { return window.ADspaceWords.esc(s); };
  var L = function () { return window.ADspaceWords.line; };

  var NOT_YET = window.ADspaceWords.line.notYet;
  var SAID = {
    denied: 'You do not have permission to change these templates. Please ask an admin.',
    'bad-subject': window.ADspaceWords.line.subject,
    'bad-body': window.ADspaceWords.line.message,
    'bad-name': 'Enter a template name of 2 to 80 characters.',
    taken: 'A template of this name already exists. Choose another name.',
    'bad-email': 'Enter a valid email address for the finance team.',
    'no-invoices': 'Keep {invoices} in the message, where the table of invoices goes.',
    'too-long': 'Keep the legal note and the disclaimer to 1,000 characters each.',
    'not-found': 'This template no longer exists.',
    'foot-long': 'Keep the fine print to 1,000 characters.',
    'no-code': 'Keep {code} in the message, where the code goes.',
    'code-in-subject': 'Remove {code} from the subject. The subject is shown on a phone\'s lock screen.',
    'bad-button': 'Enter a button label of 2 to 40 characters.',
    'no-list': 'Keep {list} in the message, where the items go.'
  };
  /* The candidate emails (CANDIDATE EMAILS, 2026-11-21): each an automatic
     email with its own switch, hiring-mail's words before they were
     editable. */
  var HM_WORD = { invite: 'Interview invitation', confirm: 'Interview confirmed', rescheduled: 'Interview time changed', cancelled: 'Interview cancelled',
    held: 'Thank you for your interview', moved: 'Decision date changed', pool: 'Talent pool', not: 'Application unsuccessful', missed: 'Interview missed',
    doc: 'Employment document', doc_again: 'Employment document sent again', confirmed: 'Document confirmed', expired: 'Document expired',
    screen: 'Voice screening invitation', screen_reminder: 'Voice screening reminder', screen_expired: 'Voice screening expired' };
  /* The two Supabase sends: their words are set in Supabase's dashboard
     (docs/SIGN-IN-EMAILS.md), so they are listed and never edited here. */
  var SUPABASE = [['Sign-in code', 'Your ' + AGENCY.trading_name + ' sign-in code'],
    ['Invitation', 'Welcome to your ' + AGENCY.trading_name + ' Client Portal · Your access to the ' + AGENCY.trading_name + ' Digital Portal']];
  var CM_WORD = { received: 'Details received', review: 'Details to review', approved: 'Details approved', changed: 'Details changed',
    request: 'Payment request', posted: 'Post recorded', paid: 'Payment sent' };

  function may(key) { var A = window.ADspaceAdmin; return Boolean(A && A.may && A.may(key, 'work')); }
  function full(sec) { var A = window.ADspaceAdmin; return Boolean(A && A.may && A.may(sec, 'manage')); }
  function biz() { return may('team.settings'); }
  /* A supplier's emails answer one rule (2026-11-10): Suppliers Full Access
     or Business settings, as email_template_may holds it. */
  function sup() { return full('suppliers') || biz(); }
  function canAdd(rec) { return rec === 'suppliers' ? sup() : rec === 'clients' ? biz() : false; }
  /* Who opens a recipient's templates: a supplier's at Suppliers Full
     Access or Business settings, every other at Business settings. */
  function mayRec(rec) { return rec === 'suppliers' ? sup() : biz(); }
  /* A client's feedback request (2026-11-24): its subject, message and
     button (feedback_email_templates). Every email is in English alone
     (the user, 2026-11-28: "email we only do one, all in international
     English. No Chinese email."): the 中文 rows stay stored, never sent and
     never offered here. */
  var FB_WORD = { quick: 'Service rating', review: 'Performance review' };
  var LANG_WORD = { en: 'English', zh: '中文' };
  var LANGS = ['en'];
  var L_NOT = { en: 'English not written', zh: '中文 not written' };
  /* Each family's name: its Settings row and the sheet's title, one copy. */
  var REC_WORD = { clients: 'Client email templates', suppliers: 'Supplier email templates', creators: 'Creator email templates',
    candidates: 'Candidate email templates', codes: 'Sign-in email templates', team: 'Team email templates' };
  var RECS = ['clients', 'suppliers', 'creators', 'candidates', 'codes', 'team'];
  /* A colleague's reminders (TEAM EMAIL REMINDERS, 2026-12-05). */
  var TM_WORD = { digest: 'Daily reminder', urgent: 'Urgent reminder' };

  /* One read of a list; a refusal or a missing function is null, so a
     recipient whose part the reader may not open is left out. */
  function rpc(fn, args) {
    return cli().rpc(fn, args || {}).then(function (r) {
      if (r.error) throw new Error(/function|schema cache|does not exist/i.test(String(r.error.message || '')) ? NOT_YET : r.error.message);
      return r.data || {};
    });
  }
  function soft(p) { return p.then(function (d) { return d && !d.error ? d : null; }).catch(function () { return null; }); }

  /* What a save answered, in the team's words. */
  function said(d) {
    if (!d || !d.error) return '';
    if (d.error === 'unknown-field') return L().unknownField(d.field, d.fields);
    return SAID[d.error] || 'Not saved.';
  }
  function saveWith(fn, args) {
    return rpc(fn, args).then(said).catch(function (e) { return (e && e.message) || 'Not saved.'; });
  }

  var st = { rec: 'clients', items: [], fields: {}, say: null, opener: null, wired: false, ed: null };

  /* Every template of the recipient open, each with how it is edited and
     saved: only that recipient's lists are read. */
  var STALE = {};
  function load(seq) {
    var rec = st.rec;
    return read(rec).then(function (d) {
      /* An answer for a recipient no longer open is dropped (review J19). */
      if (seq != null && seq !== st.seq) throw STALE;
      st.fields = d.fields; st.free = d.free; st.items = d.items;
      return d.items;
    });
  }
  /* What a recipient holds, read without touching the open sheet: the
     sheet's list and the count under its Settings row alike. */
  function read(r, bare) {
    var on = function (want, ok, fn) { return r === want && ok ? soft(rpc(fn)) : null; };
    var calls = [
      bare ? null : soft(rpc('template_fields_all')),
      on('clients', biz(), 'client_email_templates_list'),
      on('clients', biz(), 'invoice_email_template_get'),
      on('clients', biz(), 'invoice_send_template_get'),
      (r === 'clients' || r === 'suppliers') && canAdd(r) ? soft(rpc('email_templates_list')) : null,
      on('suppliers', sup(), 'supplier_email_templates_list'),
      on('creators', biz(), 'creator_email_templates_get'),
      on('codes', biz(), 'code_email_template_get'),
      on('candidates', biz(), 'hiring_email_templates_get'),
      on('clients', biz(), 'feedback_email_templates_get'),
      on('clients', biz(), 'quote_email_templates_get'),
      on('clients', biz(), 'pos_email_templates_get'),
      on('clients', biz(), 'docsign_email_templates_get'),
      on('team', biz(), 'team_email_templates_get')
    ];
    var asked = calls.filter(Boolean).length;
    return Promise.all(calls).then(function (a) {
      /* Every list asked for failed: a failed read, never 0 of 0 and No
         templates (review J10). */
      if (asked && !a.filter(Boolean).length) throw new Error('');
      var out = [];
      var CK = { quotation: 'Quotation', offer: 'Letter of Offer', letter: 'Client letter' };
      ((a[1] && a[1].rows) || []).forEach(function (t) {
        out.push({ id: 'client:' + t.kind, rec: 'clients', sec: 'Client documents', name: CK[t.kind] || t.kind, kind: 'client',
          subject: t.subject, body: t.body,
          save: function (v) { return saveWith('client_email_template_save', { p_kind: t.kind, p_subject: v.subject, p_body: v.body }); } });
      });
      [[a[2], 'overdue', 'Overdue reminder', 'invoice_email_template_save'], [a[3], 'invoice', 'Invoice email', 'invoice_send_template_save']].forEach(function (x) {
        var t = x[0];
        if (!t) return;
        out.push({ id: 'invoice:' + x[1], rec: 'clients', sec: 'Invoices', name: x[2], kind: 'invoice', two: true,
          subject: t.subject_one, subject2: t.subject_many, body: t.body, legal: t.legal || '', disclaimer: t.disclaimer || '',
          save: function (v) {
            return saveWith(x[3], { p_subject_one: v.subject, p_subject_many: v.subject2, p_body: v.body, p_legal: v.legal, p_disclaimer: v.disclaimer });
          } });
      });
      /* A client's feedback request and a website request's Ask for details
         (QUOTE DETAILS ASKED, 2026-11-27): one row each, its English row
         saved with its p_lang (English alone since 2026-11-28). */
      langRows(out, a[9], 'feedback', 'Feedback', function (k) { return FB_WORD[k] || k; }, 'feedback_email_template_save');
      langRows(out, a[10], 'quote', 'Quotation requests', function () { return 'Ask for details'; }, 'quote_email_template_save');
      /* A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04): the
         link's button its own, the receipt none. */
      ((a[11] && a[11].rows) || []).forEach(function (t) {
        out.push({ id: 'pos:' + t.kind, rec: 'clients', sec: 'Payments', name: t.kind === 'link' ? 'Payment link' : 'Payment receipt', kind: 'pos',
          btn: t.kind === 'link', subject: t.subject, body: t.body, button: t.button || '',
          save: function (v) { return saveWith('pos_email_template_save', { p_kind: t.kind, p_subject: v.subject, p_body: v.body, p_button: t.kind === 'link' ? v.button : null }); } });
      });
      /* A document's request to sign and its signed copy (DOCUMENT TEMPLATE
         SIGNING, 2026-12-05): each with its button. */
      ((a[12] && a[12].rows) || []).forEach(function (t) {
        out.push({ id: 'docsign:' + t.kind, rec: 'clients', sec: 'Signing', name: t.kind === 'request' ? 'Request to sign' : 'Signed copy', kind: 'docsign',
          btn: true, subject: t.subject, body: t.body, button: t.button || '',
          save: function (v) { return saveWith('docsign_email_template_save', { p_kind: t.kind, p_subject: v.subject, p_body: v.body, p_button: v.button }); } });
      });
      ((a[13] && a[13].rows) || []).forEach(function (t) {
        out.push({ id: 'team:' + t.kind, rec: 'team', sec: 'Reminders', name: TM_WORD[t.kind] || t.kind, kind: 'team',
          btn: true, subject: t.subject, body: t.body, button: t.button || '',
          save: function (v) { return saveWith('team_email_template_save', { p_kind: t.kind, p_subject: v.subject, p_body: v.body, p_button: v.button }); } });
      });
      ((a[4] && a[4].rows) || []).forEach(function (t) {
        var to = t.audience === 'supplier' ? 'suppliers' : 'clients';
        if (to === r) out.push(free(t));
      });
      var SK = { approved: 'Supplier approved', request: 'Details request', document: 'Document' };
      ((a[5] && a[5].rows) || []).forEach(function (t) {
        out.push({ id: 'supplier:' + t.purpose, rec: 'suppliers', sec: 'Supplier emails', name: SK[t.purpose] || t.purpose, kind: 'supplier',
          subject: t.subject, body: t.body,
          save: function (v) { return saveWith('supplier_email_template_save', { p_purpose: t.purpose, p_subject: v.subject, p_body: v.body }); } });
      });
      ((a[6] && a[6].rows) || []).forEach(function (t) {
        var booking = /^(request|posted|paid)$/.test(t.purpose);
        out.push({ id: 'creator:' + t.purpose, rec: 'creators', sec: booking ? 'Payments' : 'Payment details', name: CM_WORD[t.purpose] || t.purpose,
          kind: booking ? 'creator-booking' : 'creator-details', sw: true, on: Boolean(t.on), to: t.purpose === 'review', toEmail: t.to_email || '',
          subject: t.subject, body: t.body,
          save: function (v) {
            return saveWith('creator_email_templates_save', { p_rows: [{ purpose: t.purpose, on: v.on, subject: v.subject, body: v.body,
              to_email: t.purpose === 'review' ? v.to : null }] });
          } });
      });
      ((a[8] && a[8].rows) || []).forEach(function (t) {
        out.push({ id: 'candidate:' + t.kind, rec: 'candidates', sec: /^(doc|doc_again|confirmed|expired)$/.test(t.kind) ? 'Offers and contracts'
            : /^screen/.test(t.kind) ? 'Voice screening' : 'Interviews and outcomes',
          /* The screening's invitation: by hand, no switch. */
          name: HM_WORD[t.kind] || t.kind, kind: 'candidate', sw: t.kind !== 'screen', on: t.kind === 'screen' || Boolean(t.on), subject: t.subject, body: t.body,
          save: function (v) { return saveWith('hiring_email_templates_save', { p_rows: [{ kind: t.kind, on: t.kind === 'screen' ? true : v.on, subject: v.subject, body: v.body }] }); } });
      });
      if (a[7]) {
        var c = a[7];
        out.push({ id: 'code:verify', rec: 'codes', sec: 'Codes', name: 'Verification code', kind: 'code', fine: true,
          subject: c.subject, body: c.body, foot: c.foot || '',
          save: function (v) { return saveWith('code_email_template_save', { p_subject: v.subject, p_body: v.body, p_foot: v.foot }); } });
        SUPABASE.forEach(function (x, n) {
          out.push({ id: 'supabase:' + n, rec: 'codes', sec: 'Standard emails', name: x[0], subject: x[1], fixed: true });
        });
      }
      return { fields: a[0] || {}, free: Boolean(a[4]), items: out };
    });
  }
  /* One row an email, its languages inside it: English first, then 中文. */
  function langRows(out, d, kind, sec, word, fn) {
    var by = {}, order = [];
    ((d && d.rows) || []).forEach(function (t) {
      if (!by[t.kind]) { by[t.kind] = {}; order.push(t.kind); }
      by[t.kind][t.lang] = t;
    });
    order.forEach(function (k) {
      var L2 = by[k], langs = LANGS.filter(function (l) { return L2[l]; });
      var first = L2[langs[0]];
      out.push({ id: kind + ':' + k, rec: 'clients', sec: sec, name: word(k), kind: kind, btn: true, langs: langs,
        text: langs.reduce(function (m, l) { m[l] = { subject: L2[l].subject || '', body: L2[l].body || '', button: L2[l].button || '' }; return m; }, {}),
        subject: first.subject, body: first.body, button: first.button,
        save: function (v, lang) {
          return saveWith(fn, { p_kind: k, p_lang: lang, p_subject: v.subject, p_body: v.body, p_button: v.button });
        } });
    });
  }
  /* A language counts as written once it has a subject and a message. */
  function written(t) { return Boolean(t && String(t.subject || '').trim() && String(t.body || '').trim()); }
  function langLine(i) {
    return LANGS.map(function (l) { return written(i.text[l]) ? LANG_WORD[l] : L_NOT[l]; }).join(' · ');
  }

  /* The Settings row's line: how many templates, and how many are on
     where each has its own switch. */
  function count(rec) {
    if (!mayRec(rec)) return Promise.resolve('');
    return read(rec, true).then(function (d) {
      var all = d.items.filter(function (i) { return i.rec === rec; });
      /* Every templates row reads n of N on (the Settings review,
         2026-11-26): a template with no switch always goes. */
      var on = all.filter(function (i) { return !i.sw || i.on; }).length;
      return on + ' of ' + all.length + ' on';
    });
  }
  function free(t) {
    return { id: 'free:' + t.id, rec: t.audience === 'supplier' ? 'suppliers' : 'clients', sec: 'New email', name: t.name, kind: 'free', named: true,
      tid: t.id, subject: t.subject, body: t.body,
      save: function (v) { return saveWith('email_template_save', { p_id: t.id, p_audience: t.audience, p_name: v.name, p_subject: v.subject, p_body: v.body }); } };
  }

  /* ---- The list ---------------------------------------------------------- */
  function msg(text, tone) { var m = $('mtMsg'); if (m) { m.textContent = text || ''; m.className = 'msg' + (tone ? ' ' + tone : ''); } }
  var PEN = window.ADspaceIcons.glyph('pen');
  var PLUS = window.ADspaceIcons.glyph('plus');
  var DOTS = window.ADspaceIcons.glyph('more');

  function paint() {
    var box = $('mtList');
    var mine = st.items.filter(function (i) { return i.rec === st.rec; });
    var secs = [];
    mine.forEach(function (i) { if (secs.indexOf(i.sec) < 0) secs.push(i.sec); });
    if (st.free && canAdd(st.rec) && secs.indexOf('New email') < 0) secs.push('New email');
    if (!secs.length) { box.innerHTML = '<p class="emptyline">No templates.</p>'; return; }
    box.innerHTML = secs.map(function (s) {
      var rows = mine.filter(function (i) { return i.sec === s; });
      var add = s === 'New email' && st.free && canAdd(st.rec);
      return '<section class="mt-sec"><div class="mt-sec-head"><h4 class="fsec-h">' + esc(s) + '</h4>' +
        (add ? '<button class="btn btn-sm" type="button" data-a="add">' + PLUS + 'Add template</button>' : '') + '</div>' +
        (rows.length ? '<div class="stg-card mt-card">' + rows.map(rowHtml).join('') + '</div>'
          : '<p class="emptyline">No templates.</p>') + '</section>';
    }).join('');
  }
  function rowHtml(i) {
    var meta = i.sw && !i.on ? 'Off' : i.langs && i.langs.length > 1 ? langLine(i) : i.langs ? ((i.text || {}).en || {}).subject : i.subject;
    return '<div class="stg-row mt-row" data-id="' + esc(i.id) + '">' +
      '<div class="stg-what"><p class="stg-name">' + esc(i.name) + '</p><p class="stg-meta mt-subj">' + esc(meta) + '</p></div>' +
      '<div class="stg-ctl">' +
        (i.kind === 'free' ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions for ' + esc(i.name) + '" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu"><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="delete">Delete</button></div></span>' : '') +
        (i.fixed ? '' : '<button class="btn btn-sm" type="button" data-a="edit" aria-label="Edit ' + esc(i.name) + '">' + PEN + 'Edit</button>') + '</div></div>';
  }
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#mtList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#mtList [data-a="menu"]'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  function showList(focusId) {
    window.ADspaceSheet.show($('mtSheet'), { opener: st.opener });
    paint();
    var b = focusId && document.querySelector('#mtList .mt-row[data-id="' + focusId + '"] [data-a="edit"]');
    if (b) b.focus({ preventScroll: true });
  }
  /* `rec` is the section's recipient: its templates alone. */
  function open(btn, say, rec) {
    wire();
    st.opener = btn || null; st.say = say || null;
    st.rec = rec || st.rec;
    if ($('mtTitle')) $('mtTitle').textContent = REC_WORD[st.rec] || 'Email templates';
    st.items = [];
    msg('');
    window.ADspaceSheet.show($('mtSheet'), { opener: st.opener });
    var box = $('mtList');
    if (window.ADspaceState && window.ADspaceState.skeleton) window.ADspaceState.skeleton(box, 3);
    var seq = st.seq = (st.seq || 0) + 1;
    load(seq).then(paint).catch(function (e) {
      if (e === STALE) return;
      if (window.ADspaceState && window.ADspaceState.failLine) window.ADspaceState.failLine(box, 'Email templates', (e && e.message) || '', function () { open(btn, say, rec); });
    });
  }

  /* ---- The editor -------------------------------------------------------- */
  var KIND_FIELDS = { quote: 'quote', feedback: 'feedback', client: 'client', invoice: 'invoice', free: 'free', supplier: 'supplier', 'creator-details': 'creator-details', 'creator-booking': 'creator-booking', code: 'code', candidate: 'candidate' };
  function fieldsOf(kind) { return st.fields[KIND_FIELDS[kind]] || []; }
  var last = null;

  function edit(item, btn) {
    var it = item || { id: '', rec: st.rec, kind: 'free', named: true, isNew: true, name: '', subject: '', body: '' };
    st.ed = it;
    var f = fieldsOf(it.kind);
    $('mtEdTitle').textContent = it.isNew ? 'Add template' : it.name;
    var h = '';
    /* An email in two languages: the strip swaps its subject, message and
       button; what is typed in one is kept while the other is shown. */
    if (it.langs) {
      it.lang = it.langs[0];
      var two = it.langs.length > 1;
      it.draft = JSON.parse(JSON.stringify(it.text));
      if (two) h += '<div class="row mt-lang"><select class="select" id="mt-lang" data-seg data-strip aria-label="Language">' +
        it.langs.map(function (l) { return '<option value="' + l + '">' + LANG_WORD[l] + '</option>'; }).join('') + '</select></div>';
      it.subject = it.draft[it.lang].subject; it.body = it.draft[it.lang].body; it.button = it.draft[it.lang].button;
    }
    if (it.named) h += box('name', 'Template name', it.name, 'input');
    if (it.sw) h += '<div class="mt-on"><span class="field-label" id="mtOnL">Send this email</span>' +
      '<button class="switch" type="button" role="switch" id="mtOn" aria-labelledby="mtOnL" aria-checked="' + (it.on ? 'true' : 'false') + '"></button></div>';
    if (it.to) h += box('to', 'Finance email', it.toEmail, 'email', 'Receives Details to review and Payment request.');
    h += box('subject', it.two ? 'Subject for one invoice' : 'Subject', it.subject, 'input');
    if (it.two) h += box('subject2', 'Subject for several invoices', it.subject2, 'input');
    h += box('body', 'Message', it.body, 'area');
    h += '<div class="mt-chips" role="group" aria-label="Insert a field">' + f.map(function (x) {
      return '<button class="btn btn-sm mt-chip" type="button" data-f="' + esc(x) + '">{' + esc(x) + '}</button>';
    }).join('') + '</div><p class="msg warn mt-odd" id="mtOdd" role="status" hidden></p>';
    if (it.btn) h += box('button', 'Button', it.button, 'input');
    if (it.kind === 'invoice') h += box('legal', 'Legal note', it.legal, 'area3') + box('disclaimer', 'Disclaimer', it.disclaimer, 'area3');
    if (it.fine) h += box('foot', 'Fine print', it.foot, 'area3');
    $('mtEdForm').innerHTML = h;
    if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan($('mtEdForm'));
    $('mtEdMsg').textContent = ''; $('mtEdMsg').className = 'msg';
    last = $('mt-body');
    preview();
    window.ADspaceSheet.show($('mtEdSheet'), { opener: btn || null });
  }
  function box(name, label, value, type, note) {
    var id = 'mt-' + name;
    var ctl = type === 'area' || type === 'area3'
      ? '<textarea class="textarea" id="' + id + '" rows="' + (type === 'area3' ? 3 : 10) + '"' + (type === 'area3' ? '' : ' aria-required="true"') + '>' + esc(value || '') + '</textarea>'
      : type === 'email'
        ? '<input class="input" type="email" id="' + id + '" value="' + esc(value || '') + '" aria-required="true"' + (note ? ' aria-describedby="' + id + 'N"' : '') + '>'
        : '<textarea class="input" data-oneline id="' + id + '" rows="1" aria-required="true">' + esc(value || '') + '</textarea>';
    return '<div class="row"><label class="field-label" for="' + id + '">' + label + '</label>' + ctl +
      (note ? '<p class="asknote" id="' + id + 'N">' + note + '</p>' : '') + '</div>';
  }
  /* The language shown is kept, the chosen one drawn in its place. */
  function keepLang() {
    var it = st.ed;
    if (it && it.langs) it.draft[it.lang] = { subject: val('subject'), body: val('body'), button: val('button') };
  }
  function showLang(l) {
    var it = st.ed;
    if (!it || !it.langs || l === it.lang || !it.draft[l]) return;
    keepLang();
    it.lang = l;
    ['subject', 'body', 'button'].forEach(function (n) {
      var el = $('mt-' + n);
      if (el) { el.value = it.draft[l][n]; el.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    var sel = $('mt-lang');
    if (sel && sel.value !== l) sel.value = l;
    edMsg('');
    preview();
  }
  function val(name) { var el = $('mt-' + name); return el ? String(el.value || '').trim() : ''; }

  /* The fields typed that the sender cannot fill, as the database reads
     them: braces, the name lower case with its spaces run together. */
  function odd(text, list) {
    var out = [], re = /\{\s*([^{}]*?)\s*\}/g, m;
    while ((m = re.exec(text || ''))) {
      var k = m[1].toLowerCase().replace(/\s+/g, ' ');
      if (list.indexOf(k) < 0 && out.indexOf('{' + m[1] + '}') < 0) out.push('{' + m[1] + '}');
    }
    return out;
  }
  var TEXTS = ['subject', 'subject2', 'body', 'button', 'legal', 'disclaimer', 'foot'];
  function texts() { return TEXTS.map(val).join('\n'); }
  function preview() {
    var it = st.ed, list = fieldsOf(it.kind);
    var bad = odd(texts(), list);
    var o = $('mtOdd');
    o.hidden = !bad.length;
    o.textContent = bad.length ? L().unknownField(bad[0], list) : '';
    TEXTS.forEach(function (n) {
      var el = $('mt-' + n);
      if (el) el.setAttribute('aria-invalid', String(odd(el.value, list).length > 0));
    });
    /* The email as it is sent, filled with sample values, from the one
       renderer (`mail-preview`), a moment after the typing stops. */
    clearTimeout(st.pvT);
    st.pvT = setTimeout(function () {
      if (st.ed !== it) return;
      var id = String(it.id), cut = id.indexOf(':');
      var family = id.slice(0, cut), kind = id.slice(cut + 1);
      if (family === 'invoice') kind = kind === 'overdue' ? 'reminder' : 'invoice';
      if (family === 'free') kind = '';
      render($('mtPreview'), { family: family, kind: kind, sample: true, fields: list,
        words: { subject: it.two ? val('subject2') || val('subject') : val('subject'), body: val('body'), button: val('button') || it.button || '',
          legal: val('legal'), disclaimer: val('disclaimer'), foot: val('foot') } });
    }, 250);
  }
  /* An email drawn by `mail-preview` through the senders' own renderer
     (ONE EMAIL RENDERER, 2026-12-06), on its own white page in a frame
     sized to it: Settings' preview and every send sheet's alike. A later
     ask for the same host replaces an earlier one still out. The frame
     is a picture of the email, sized to it, so it is no keyboard stop:
     focus moved into it and showed no ring (matrix, 2026-12-06). */
  var PV_FAIL = 'The preview could not be generated. Please try again.', PV_SEEN = {};
  function render(host, req) {
    if (!host) return Promise.resolve();
    var seq = host.mvSeq = (host.mvSeq || 0) + 1;
    var fr = host.querySelector('iframe.mail-frame');
    if (!fr) {
      host.innerHTML = '<iframe class="mail-frame" sandbox="allow-same-origin" tabindex="-1" title="Email preview"></iframe><p class="msg mail-frame-msg" role="status"></p>';
      fr = host.querySelector('iframe.mail-frame');
      fr.addEventListener('load', function () {
        var d = fr.contentDocument;
        if (d && d.documentElement) fr.style.height = d.documentElement.scrollHeight + 'px';
      });
    }
    var key = JSON.stringify(req);
    if (PV_SEEN[key]) { fr.hidden = false; fr.srcdoc = PV_SEEN[key]; return Promise.resolve(); }
    host.setAttribute('aria-busy', 'true');
    return window.ADspaceAPI.invokeFn('mail-preview', req).then(function (r) {
      if (r && !r.error && r.data && r.data.html) PV_SEEN[key] = r.data.html;
      if (seq !== host.mvSeq) return;
      host.removeAttribute('aria-busy');
      var m = host.querySelector('.mail-frame-msg');
      var ok = !r.error && r.data && r.data.html;
      m.className = 'msg mail-frame-msg' + (ok ? '' : ' err');
      m.textContent = ok ? '' : r.why && r.why !== 'bad-request' ? r.why : PV_FAIL;
      fr.hidden = !ok;
      if (ok) fr.srcdoc = r.data.html;
    });
  }
  function insert(field) {
    var el = last && document.body.contains(last) ? last : $('mt-body');
    var s = el.selectionStart == null ? el.value.length : el.selectionStart, e = el.selectionEnd == null ? s : el.selectionEnd;
    var w = '{' + field + '}';
    el.value = el.value.slice(0, s) + w + el.value.slice(e);
    el.focus();
    el.setSelectionRange(s + w.length, s + w.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function edMsg(t, tone) { $('mtEdMsg').textContent = t || ''; $('mtEdMsg').className = 'msg' + (tone ? ' ' + tone : ''); }

  /* What the sender would refuse in what was typed, as [field, words]. */
  function refusal(it, v) {
    var list = fieldsOf(it.kind);
    var bad = odd([v.subject, v.subject2, v.body, v.button, v.legal, v.disclaimer, v.foot].join('\n'), list);
    return it.named && (v.name.length < 2 || v.name.length > 80) ? ['name', SAID['bad-name']]
      : it.to && !window.ADspaceWords.emailOk(v.to) ? ['to', SAID['bad-email']]
      : v.subject.length < 2 ? ['subject', SAID['bad-subject']]
      : it.two && v.subject2.length < 2 ? ['subject2', SAID['bad-subject']]
      : v.body.length < 2 ? ['body', SAID['bad-body']]
      : it.btn && (v.button.length < 2 || v.button.length > 40) ? ['button', SAID['bad-button']]
      : it.kind === 'invoice' && !/\{\s*invoices\s*\}/i.test(v.body) ? ['body', SAID['no-invoices']]
      : it.id === 'team:digest' && !/\{\s*list\s*\}/i.test(v.body) ? ['body', SAID['no-list']]
      : it.kind === 'code' && /\{\s*code\s*\}/i.test(v.subject) ? ['subject', SAID['code-in-subject']]
      : it.kind === 'code' && !/\{\s*code\s*\}/i.test(v.body) ? ['body', SAID['no-code']]
      : bad.length ? ['body', L().unknownField(bad[0], list)] : null;
  }
  function refuseAt(r) { edMsg(r[1], 'err'); var f = $('mt-' + r[0]); if (f) f.focus(); }

  function save() {
    var it = st.ed, go = $('mtEdSave');
    var v = { name: val('name'), subject: val('subject'), subject2: val('subject2'), body: val('body'), button: val('button'), legal: val('legal'),
      disclaimer: val('disclaimer'), foot: val('foot'), to: val('to'), on: $('mtOn') ? $('mtOn').getAttribute('aria-checked') === 'true' : true };
    var p;
    if (it.langs) {
      /* Each language changed is saved with its own p_lang; one left
         unwritten stays so, and that email goes out in English. */
      keepLang();
      var same = function (a, b) { return a.subject === b.subject && a.body === b.body && a.button === b.button; };
      var todo = it.langs.filter(function (l) { return !same(it.draft[l], it.text[l]) && !(l !== 'en' && !written(it.text[l]) && !written(it.draft[l]) && !it.draft[l].button); });
      if (!todo.length) todo = [it.lang];
      for (var n = 0; n < todo.length; n++) {
        var d = it.draft[todo[n]];
        var r = refusal(it, { name: '', subject: d.subject, subject2: '', body: d.body, button: d.button, legal: '', disclaimer: '', foot: '', to: '' });
        if (r) { showLang(todo[n]); refuseAt(r); return; }
      }
      p = todo.reduce(function (q, l) {
        return q.then(function (err) {
          if (err) return err;
          return it.save(it.draft[l], l).then(function (e) { if (e) showLang(l); else it.text[l] = JSON.parse(JSON.stringify(it.draft[l])); return e; });
        });
      }, Promise.resolve(''));
    } else {
      var refuse = refusal(it, v);
      if (refuse) { refuseAt(refuse); return; }
      p = it.isNew
        ? saveWith('email_template_save', { p_id: null, p_audience: it.rec === 'suppliers' ? 'supplier' : 'client', p_name: v.name, p_subject: v.subject, p_body: v.body })
        : it.save(v);
    }
    go.disabled = true;
    p.then(function (err) {
      go.disabled = false;
      if (err) { edMsg(err, 'err'); return; }
      window.ADspaceSheet.clean();
      var keep = it.isNew ? '' : it.id;
      load().then(function () {
        showList(keep);
        msg('Saved.', 'ok');
        if (st.say) st.say('Saved.', 'ok');
      }).catch(function () { showList(keep); msg('Saved.', 'ok'); });
    });
  }

  function del(it) {
    shutMenus();
    window.ADspaceConfirm.ask({ title: 'Delete this template?', body: '“' + it.name + '” will no longer be offered. Emails already sent are not changed. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true }, function () {
      return rpc('email_template_delete', { p_id: it.tid }).then(function (d) {
        if (d && d.error) return said(d);
        return load().then(function () { paint(); msg('Deleted.', 'ok'); return ''; });
      }).catch(function (e) { return (e && e.message) || 'Not deleted. The database refused the request.'; });
    });
  }

  function wire() {
    if (st.wired || !$('mtSheet')) return;
    st.wired = true;
    $('mtClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('mtDone').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('mtList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]');
      if (!b) return;
      var a = b.getAttribute('data-a'), row = b.closest('.mt-row');
      var it = row && st.items.filter(function (i) { return i.id === row.getAttribute('data-id'); })[0];
      if (a === 'add') { msg(''); edit(null, b); return; }
      if (!it) return;
      if (a === 'edit') { msg(''); edit(it, b); }
      else if (a === 'menu') {
        e.stopPropagation();
        var mn = b.parentNode.querySelector('[data-menu]'), was = mn.hidden;
        shutMenus();
        mn.hidden = !was; b.setAttribute('aria-expanded', String(was));
        if (was) window.ADspaceMenu.place(b, mn);
      } else if (a === 'delete') del(it);
    });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#mtList .team-act')) shutMenus(); });
    var form = $('mtEdForm');
    form.addEventListener('focusin', function (e) { if (/^(TEXTAREA|INPUT)$/.test(e.target.tagName) && e.target.id !== 'mt-to' && e.target.id !== 'mt-name') last = e.target; });
    form.addEventListener('input', function () { if (st.ed) preview(); });
    form.addEventListener('change', function (e) { if (e.target.id === 'mt-lang') showLang(e.target.value); });
    form.addEventListener('mousedown', function (e) { if (e.target.closest('.mt-chip')) e.preventDefault(); });
    form.addEventListener('click', function (e) {
      var c = e.target.closest('.mt-chip');
      if (c) { insert(c.getAttribute('data-f')); return; }
      var sw = e.target.closest('#mtOn');
      if (sw) sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    });
    $('mtEdSave').addEventListener('click', save);
    function back() { var id = st.ed && !st.ed.isNew ? st.ed.id : ''; st.ed = null; showList(id); }
    $('mtEdCancel').addEventListener('click', back);
    $('mtEdClose').addEventListener('click', back);
  }

  window.ADspaceMailTpl = { open: open, may: mayRec, count: count, render: render, RECS: RECS, NAME: REC_WORD, _odd: odd };
})();

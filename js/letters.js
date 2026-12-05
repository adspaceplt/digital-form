/*
 * Letters — the quotation cover, the letters to clients and the HR letters,
 * drawn on the same letterhead as the Letter of Offer.
 *
 * One engine, four kinds. js/documents.js owns the pen (the primitives and the
 * letterhead); this file owns what a letter says and where. A row in
 * `documents` is the whole snapshot the PDF is drawn from, so a letter is
 * redrawn exactly as issued whatever the record does afterwards; the file
 * itself is never stored.
 *
 * The page is the Word template made exact: PRIVATE & CONFIDENTIAL, Our Ref
 * and Date, the recipient, the title, the salutation, the body, the closing
 * and, where the kind is signed, a signing space over the signatory's name
 * and designation. Every page carries the reference, the page count and the
 * line naming the public page a reader verifies it on. A kind that is not
 * signed says so in that line, as the template does.
 */
(function () {
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  var DOCS = window.ADspaceDocs;
  if (!API || !API.configured || !db || !DOCS) return;

  var ORG = window.ADSPACE_ORG || {};

  var FAMILY_WORD = {
    quote_cover: 'Quotation Cover', client: 'Client Letter', hr: 'HR Letter', other: 'Other'
  };
  var LANG_WORD = { en: 'English', zh: 'Chinese', ms: 'Bahasa Melayu' };

  /* The database answers in one word; the console says what it means. */
  var WORD = {
    'no-type':        'Choose a document type.',
    'not-allowed':    'You do not have permission to issue documents. Please ask an admin.',
    /* Who can use the type is an admin's choice (2026-12-02). */
    'denied':         'You do not have permission to use this document. Please ask an admin.',
    'no-client':      'Choose a client.',
    'no-member':      'Choose a colleague.',
    'no-supplier':    'Choose a supplier.',
    'agreement-incomplete': 'Complete the schedules: the supplier\'s legal name, the start date, the fee and at least one account.',
    'no-staff-code':  'Add an Employee ID to that colleague on the Team page first.',
    'no-signatory':   'Enter the signatory.',
    'issuer-name':    window.ADspaceWords.line.issuerName,
    'serial-required':'Enter the reference.',
    'not-issuable':   'A Quotation Cover is the first page of every quotation and cannot be issued on its own. Refresh the page.',
    'no-client-code': 'Add a Client ID to this client before issuing a letter.',
    'serial-shape':   window.ADspaceWords.line.serialShape,
    'serial-taken':   'This reference is already used by another document. Enter another reference.',
    'bad-date':       window.ADspaceWords.line.docDate,
    'bad-family':     'Choose a document type.',
    'kind-required':  'Choose a document type.',
    'reason-required':'Enter a reason.',
    'confirm-mismatch':'The reference does not match. Enter this document\'s reference exactly as shown.',
    'not-found':      'This document no longer exists.',
    'not-manual':     'A document issued by the portal cannot be edited. Reissue it instead.',
    'not-portal':     'Only a document issued by the portal can be reissued. Edit this document instead.',
    'not-current':    'A later version of this document already exists. Reissue that version.'
  };

  function missingWord(m) {
    m = String(m || '');
    if (/could not find|does not exist|schema cache|function public\.(issue_document|register_add|document_set_void|document_delete|serial_taken)/i.test(m)) {
      return 'This feature is not available yet. Please contact an admin.';
    }
    return m || 'This could not be completed. Please try again.';
  }

  function call(fn, args, then) {
    db.rpc(fn, args).then(function (r) {
      if (r.error) { then(missingWord(r.error.message)); return; }
      var out = r.data || {};
      if (out.error) { then(WORD[out.error] || out.error, out); return; }
      then(null, out);
    }).catch(function (e) { then(missingWord(e && e.message)); });
  }

  // ---- Reading ---------------------------------------------------------------
  function types(then) {
    db.from('doc_types').select('*').eq('active', true).order('position').order('name')
      .then(function (r) { then(r.data || [], r.error); }).catch(function (e) { then([], e); });
  }
  function list(clientId, then) {
    db.from('documents').select('*').eq('client_id', clientId).order('created_at', { ascending: false })
      .then(function (r) { then(r.data || [], r.error); }).catch(function (e) { then([], e); });
  }
  /* The Letter of Offer lives in its own table, because it is not a letter of
     words but a priced snapshot: the lines, the totals and the bill-to are
     redrawn from it on Download and none of that fits `documents`. What that
     cost was a register with no record of it — the verify page answered the
     reference and the Documents section had never heard of it, so the team
     had two lists to keep in their heads. It is read here and mapped into the
     register's own row shape, so Documents is the one place every reference
     this portal has issued can be found. The table is the store; the register
     is the view over both. */
  function asOffer(d) {
    var to = d.bill_to || {};
    return {
      id: d.id,
      family: 'offer',
      kind: 'Letter of Offer',
      serial: d.number,
      client_id: d.client_id,
      issued_at: d.issued_at,
      created_at: d.created_at,
      recipient: { name: to.legal_name || to.name || '' },
      issued_by: d.issued_by,
      source: 'portal',
      voided_at: d.voided_at,
      /* A letter that was replaced reads Replaced on this list for the same
         reason a reissued register document reads Reissued: the team can see
         both versions and the word says which is which. */
      void_reason: d.voided_at ? 'Void' : (d.superseded_by ? 'Replaced' : ''),
      superseded_by: d.superseded_by,
      offer: d
    };
  }
  function listAll(then) {
    /* Two reads, and a refusal on either one is the register's refusal: a
       person who may read Letters of Offer and cannot is shown why, never a
       register quietly missing a family. Where the permission is simply not
       held the caller does not ask, so nothing is refused and no band draws. */
    var jobs = [db.from('documents').select('*').order('created_at', { ascending: false }).limit(2000)];
    if (listAll.offers !== false) {
      jobs.push(db.from('client_documents').select('*').order('created_at', { ascending: false }).limit(2000));
    }
    Promise.all(jobs).then(function (r) {
      var err = (r[0] && r[0].error) || (r[1] && r[1].error);
      if (err) { then([], err); return; }
      var rows = (r[0] && r[0].data) || [];
      var offers = ((r[1] && r[1].data) || []).map(asOffer);
      then(rows.concat(offers), null);
    }).catch(function (e) { then([], e); });
  }
  listAll.offers = true;
  function readBack(id, then) {
    db.from('documents').select('*').eq('id', id).single()
      .then(function (r) { then(r.data, r.error); }).catch(function (e) { then(null, e); });
  }

  // ---- Writing ---------------------------------------------------------------
  /* a: { type, client, member, serial, issued_at, title, recipient, body,
          signatory, languages, idem }. The database builds the serial where
     none is typed, refuses one already spent, and answers the same document
     twice for the same idem key. */
  function issue(a, then) {
    var args = {
      p_type: a.type, p_client: a.client || null, p_member: a.member || null,
      p_serial: a.serial || null, p_issued_at: a.issued_at || null, p_title: a.title || null,
      p_recipient: a.recipient || {}, p_body: a.body || {}, p_signatory: a.signatory || null,
      p_languages: a.languages && a.languages.length ? a.languages : ['en'],
      p_idem: a.idem || DOCS.idemKey(),
      p_salutation: a.salutation || null,
      p_signed: typeof a.signed === 'boolean' ? a.signed : null
    };
    /* Named only for a supplier's letter (2026-10-18), so a client's or an HR
       letter is the call it always was. */
    if (a.supplier) args.p_supplier = a.supplier;
    call('issue_document', args, function (err, out) {
      if (err) { then({ error: err }); return; }
      readBack(out.id, function (doc, e2) {
        if (e2 || !doc) { then({ ok: true, id: out.id, repeat: out.repeat, serial: out.serial, warn: window.ADspaceWords.line.issuedNoPdf }); return; }
        download(doc, function (warn) { then({ ok: true, id: out.id, repeat: out.repeat, serial: out.serial, doc: doc, warn: warn }); });
      });
    });
  }
  /* A corrected version of a document that went out: the same serial, kind
     and addressee; the earlier version voided as Reissued and kept. */
  function reissue(doc, a, then) {
    call('document_reissue', {
      p_doc: doc.id, p_issued_at: a.issued_at || null, p_title: a.title || null,
      p_recipient: a.recipient || null, p_body: a.body || null, p_signatory: a.signatory || null,
      p_languages: a.languages && a.languages.length ? a.languages : null,
      p_salutation: a.salutation || null, p_idem: a.idem || DOCS.idemKey()
    }, function (err, out) {
      if (err) { then({ error: err }); return; }
      readBack(out.id, function (d2, e2) {
        if (e2 || !d2) { then({ ok: true, id: out.id, repeat: out.repeat, serial: out.serial, warn: window.ADspaceWords.line.reissuedNoPdf }); return; }
        download(d2, function (warn) { then({ ok: true, id: out.id, repeat: out.repeat, serial: out.serial, doc: d2, warn: warn }); });
      });
    });
  }
  /* A serial made elsewhere, so the verify page can answer it. */
  function addManual(a, then) {
    call('register_add', {
      p_serial: a.serial, p_family: a.family || 'other', p_kind: a.kind,
      p_issued_at: a.issued_at || null, p_recipient: a.recipient || '',
      p_client: a.client || null, p_note: a.note || null, p_file_url: a.file_url || null,
      p_member: a.member || null, p_supplier: a.supplier || null
    }, then);
  }
  /* A hand-added row is corrected in place; the serial never changes. */
  function updateManual(doc, a, then) {
    call('register_update', {
      p_doc: doc.id, p_kind: a.kind, p_family: a.family || 'other',
      p_issued_at: a.issued_at || null, p_recipient: a.recipient || '',
      p_client: a.client || null, p_note: a.note || null, p_file_url: a.file_url || null,
      p_member: a.member || null, p_supplier: a.supplier || null
    }, then);
  }
  function setVoid(doc, reason, then) { call('document_set_void', { p_doc: doc.id, p_reason: reason }, then); }
  function remove(doc, confirmNo, reason, then) {
    call('document_delete', { p_doc: doc.id, p_confirm: confirmNo, p_reason: reason }, then);
  }

  function stateOf(d) { return d && d.voided_at ? 'void' : 'valid'; }
  function fileName(doc) { return String(doc.serial).replace(/\//g, '-') + '.pdf'; }

  /* `{first name}`, `{role}` and the rest, from what the sheet knows; a
     placeholder nothing answers stays in the text, where the person sees it. */
  function fill(text, vars) {
    return String(text || '').replace(/\{([^{}]+)\}/g, function (m, k) {
      var key = k.trim().toLowerCase().replace(/\s+/g, ' ');
      var v = vars && vars[key];
      return v == null || v === '' ? m : String(v);
    });
  }

  // ---- Drawing ---------------------------------------------------------------
  /* The template's body: 11pt on single lines (12.5pt); nothing drawn
     under the bottom margin (72pt). */
  var LH = 12.5, PARA = 12.5, BODY = 11, FLOOR = 76;

  function render(doc) {
    var D = window.ADspaceDocs;
    if (!D || !D.lib) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    return D.lib().then(function () {
      if (doc.body && doc.body.agreement) return drawAgreement(doc);
      return build(doc, {}).then(function (b) { return b.pdf.save(); });
    });
  }
  /* A document from a template, drawn and kept open (DOCUMENT TEMPLATE
     SIGNING, 2026-12-05): `opts.seal` (the Record page's info) counts the
     Record page in every foot; `seal()` appends it. */
  function build(doc, opts) {
    return doc.body && doc.body.template && doc.body.template.format === 'standard' ? drawStandard(doc, opts) : drawLetter(doc, opts);
  }
  /* The execution block a template asks for: the agency's side (its
     signature space and company chop) and the client's (its signature,
     with its chop), side by side; none where the template asks neither,
     the letter's own closing standing. */
  function partiesOf(doc) {
    var t = (doc.body || {}).template || {};
    return Boolean(t.client_signs || t.company_chop);
  }
  /* The company chop, fetched as the PDF draws (its address kept with the
     document as issued); a picture that cannot be read leaves the cell. */
  function chopOf(pdf, doc) {
    var t = (doc.body || {}).template || {};
    return t.company_chop && t.chop_url && DOCS.chopImage ? DOCS.chopImage(pdf, t.chop_url) : Promise.resolve(null);
  }
  /* The parties, reserved whole under the body: each a lead line, the
     party's name, a cell to sign in (the chop drawn inside it), the cell's
     label, then Name, Designation and Date. */
  function drawParties(pdf, pn, fonts, doc, chop, y, newPage) {
    var t = (doc.body || {}).template || {};
    var font = fonts.font, med = fonts.med || fonts.bold, M = pn.M, R = pn.R;
    var sig = doc.signatory || {}, signed = doc.signedBy || null;
    var ours = Boolean(doc.signed || t.company_chop), theirs = Boolean(t.client_signs);
    var cols = [];
    if (ours) cols.push({ lead: 'For and on behalf of', name: ORG.name, chop: t.company_chop ? chop : null,
      label: [doc.signed ? 'Signature' : '', t.company_chop ? (doc.signed ? 'company chop' : 'Company chop') : ''].filter(Boolean).join(' and '),
      rows: [['Name', doc.signed ? sig.name || '' : ''], ['Designation', doc.signed ? sig.designation || '' : ''], ['Date', '']] });
    if (theirs) cols.push({ lead: 'Acknowledged and agreed by', name: String(t.company || (doc.recipient || {}).name || '').toUpperCase(), sig: signed && signed.signature,
      label: 'Signature' + (t.client_chop ? ' and company chop' : ''),
      rows: [['Name', signed ? signed.name || '' : ''], ['Designation', signed ? signed.designation || '' : ''],
        ['Date', signed && signed.on ? DOCS.refDate(signed.on) : '']] });
    if (!cols.length) return y;
    var gap = 24, colW = cols.length > 1 ? (R - M - gap) / 2 : Math.min(240, R - M), cellH = 64, rowH = 13;
    var blockH = 12 + LH * 2 + cellH + 14 + rowH * 3;
    if (y - blockH < FLOOR) y = newPage();
    else y -= LH;
    var top = y;
    cols.forEach(function (c, i) {
      var x = M + i * (colW + gap), yy = top;
      pn.text(c.lead, x, yy, BODY, font); yy -= LH;
      pn.wrap(c.name, colW, BODY, med).slice(0, 2).forEach(function (ln) { pn.text(ln, x, yy, BODY, med, pn.strong); yy -= LH; });
      yy -= 4;
      pn.page.drawRectangle({ x: x, y: yy - cellH, width: colW, height: cellH, borderColor: pn.line, borderWidth: 0.6 });
      /* A signature made online: the path drawn on the pad, or the name typed. */
      if (c.sig && c.sig.type === 'drawn' && /^[MLQCZmlqcz0-9 .,-]+$/.test(String(c.sig.path || ''))) {
        var ss = Math.min((colW - 16) / 300, (cellH - 8) / 100);
        try { pn.page.drawSvgPath(String(c.sig.path), { x: x + 8, y: yy - 4, scale: ss, borderColor: pn.strong, borderWidth: 1.6 / ss }); } catch (e) { /* the cell stays as signed below */ }
      } else if (c.sig && c.sig.type === 'typed' && c.sig.text) {
        pn.text(String(c.sig.text).slice(0, 60), x + 10, yy - cellH / 2 - 4, 13, med, pn.strong);
      }
      if (c.chop) {
        var d = cellH - 8, sc = Math.min(d / c.chop.width, d / c.chop.height);
        pn.page.drawImage(c.chop, { x: x + colW - c.chop.width * sc - 6, y: yy - cellH + (cellH - c.chop.height * sc) / 2,
          width: c.chop.width * sc, height: c.chop.height * sc });
      }
      yy -= cellH + 10;
      if (c.label) pn.text(c.label, x, yy, 8, font, pn.mute);
      yy -= 14;
      c.rows.forEach(function (r) {
        pn.text(r[0], x, yy, 8.5, font, pn.mute);
        if (r[1]) pn.wrap(String(r[1]), colW - 64, 8.5, font).slice(0, 1).forEach(function (ln) { pn.text(ln, x + 64, yy, 8.5, font); });
        yy -= rowH;
      });
    });
    return top - blockH;
  }
  /* The sealed copy (DOCUMENT TEMPLATE SIGNING, 2026-12-05): the pages
     as issued, hashed, then the shared Record of this Document after them
     (js/sealpdf.js, version B), the agency's company chop in its issuer
     card where one is kept, made print only. `info`: ref, docId, kind,
     verifyUrl, record (the steps), company, signature, scan. Answers a Blob
     carrying `seal`: the whole file's SHA-256 and the signed pages'. */
  function seal(doc, info) {
    var S = window.ADspaceSeal, P = window.ADspaceSealPdf, D = window.ADspaceDocs;
    if (!S || !P || !D || !D.lib) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var made = P.record(info.record || { steps: [] }, { issuer: ORG.name, company: info.company || '', signature: info.signature || null, scan: Boolean(info.scan) });
    info.rows = made.rows; info.parties = made.parties; info.completed = made.completed;
    var b;
    return D.lib().then(function () { return build(doc, { seal: info }); }).then(function (x) {
      b = x;
      return D.chopImage ? D.chopImage(b.pdf) : null;
    }).then(function (chop) {
      if (chop) info.parties.forEach(function (p) { if (p.role === 'Issuer') p.chop = chop; });
      return b.pdf.save();
    }).then(S.sha256).then(function (pagesSha) {
      var n = b.pdf.getPageCount();
      info.pagesSha = pagesSha; info.signedPages = n; info.total = n + P.pagesFor(b.PDF, b.fonts, info);
      P.addRecord(b.pdf, b.PDF, b.fonts, b.logo, info);
      return b.pdf.save().then(S.finish).then(function (f) {
        var blob = new Blob([f.bytes], { type: 'application/pdf' });
        blob.seal = { sha: f.sha, pagesSha: pagesSha };
        return blob;
      });
    });
  }
  function drawLetter(doc, opts) {
    var PDF = window.PDFLib;
    if (!PDF) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var langs = DOCS.letterLangs(doc);
    var wantsCjk = langs.indexOf('zh') > -1;
    var pdf, fonts, logo;
    return PDF.PDFDocument.create().then(function (p) {
      pdf = p;
      /* Its Document ID (VERIFY DETAILS, 2026-11-20), never a preview's. */
      return Promise.all([DOCS.embedFonts(pdf, PDF, { cjk: wantsCjk }), DOCS.embedLogo(pdf), DOCS.codeOf ? DOCS.codeOf('document', doc.draft ? null : doc.id) : '',
        partiesOf(doc) ? chopOf(pdf, doc) : null]);
    }).then(function (got) {
      fonts = got[0]; logo = got[1];
      if (wantsCjk && !fonts.cjk) {
        throw new Error(window.ADspaceWords.line.pdfCjk);
      }
      /* The template (ACL_SIGN or ACL_NOSIGN, by the To be signed tick)
         draws the head and the foot, its verify line and Document ID
         included; a template's parties take the closing's place. */
      var d = DOCS.withCode ? DOCS.withCode(doc, got[2] || (DOCS.codeWord ? DOCS.codeWord(doc.doc_code) : '')) : doc, parties = partiesOf(doc);
      if (parties) { var c = {}; Object.keys(d).forEach(function (k) { c[k] = d[k]; }); c.parties = true; d = c; }
      var drawn = DOCS.letterPages(pdf, PDF, fonts, logo, d);
      if (parties) {
        var pn = drawn.pn;
        drawParties(pdf, pn, fonts, doc, got[3], drawn.y, function () { pn.page = pdf.addPage([pn.W, pn.H]); drawn.pages.push(pn.page); return pn.head(); });
      }
      var extra = opts && opts.seal && window.ADspaceSealPdf ? window.ADspaceSealPdf.pagesFor(PDF, fonts, opts.seal) : 0;
      DOCS.letterFoot(drawn.pn, drawn.pages, doc.serial, '', extra ? drawn.pages.length + extra : 0);
      /* A Preview is a draft, and says so over every page (the user,
         2026-10-06), as a report not yet confirmed does. */
      if (doc.draft) drawn.pages.forEach(function (pg) { DOCS.watermark(pg, 'DRAFT (INTERNAL USE ONLY)', fonts.font); });
      /* The reference in the file's title: an email of the letter is
         checked against it (supplier-mail, as wa-send checks a quotation). */
      DOCS.meta(pdf, String(doc.serial || ''), String(doc.kind || 'Letter'));
      return { pdf: pdf, PDF: PDF, fonts: fonts, logo: logo, pages: drawn.pages };
    });
  }

  /* A Standard document from a template (DOCUMENT TEMPLATES, 2026-12-02):
     AL, the wordmark and the page count with its Document ID row; for
     internal use ALP, FOR INTERNAL USE in the head, the subject the form's
     title over its hairline and PRIVATE & CONFIDENTIAL in the foot. Under
     the title the reference and the date, then the body, and where the
     template carries the signature block a space to sign over the signer. */
  function drawStandard(doc, opts) {
    var PDF = window.PDFLib;
    if (!PDF) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var langs = DOCS.letterLangs(doc), zh = langs.indexOf('zh') > -1;
    var internal = Boolean(doc.body.template.internal);
    var pdf, fonts, logo;
    return PDF.PDFDocument.create().then(function (p) {
      pdf = p;
      return Promise.all([DOCS.embedFonts(pdf, PDF, { cjk: zh }), DOCS.embedLogo(pdf), DOCS.codeOf ? DOCS.codeOf('document', doc.draft ? null : doc.id) : '',
        partiesOf(doc) ? chopOf(pdf, doc) : null]);
    }).then(function (got) {
      fonts = got[0]; logo = got[1];
      if (zh && !fonts.cjk) throw new Error(window.ADspaceWords.line.pdfCjk);
      var font = fonts.font, med = fonts.med || fonts.bold, cjk = fonts.cjk;
      var title = String(doc.title || '').trim(), cjTitle = DOCS.CJK.test(title) && cjk;
      var pn = DOCS.pen(PDF, fonts, logo, { kind: internal ? 'doc.internal' : 'doc.standard', title: internal && !cjTitle ? title : '',
        code: internal ? '' : (got[2] || (DOCS.codeWord ? DOCS.codeWord(doc.doc_code) : '')), ref: doc.serial });
      var W = pn.W, H = pn.H, M = pn.M, R = pn.R;
      var pages = [], y;
      var newPage = function () { pn.page = pdf.addPage([W, H]); pages.push(pn.page); y = pn.head(); };
      var need = function (h) { if (y - h < FLOOR) newPage(); };
      var runs = function (s, size, f, color) {
        return cjk && DOCS.CJK.test(s) ? pn.wrapCjk(s, R - M, size, cjk).map(function (l) { return [l, cjk]; })
          : pn.wrap(s, R - M, size, f).map(function (l) { return [l, f]; });
      };
      var put = function (l, size, color) {
        if (l[1] === cjk) pn.page.drawText(l[0], { x: M, y: y, size: size, font: cjk, color: color || pn.ink });
        else pn.text(l[0], M, y, size, l[1], color);
      };
      newPage();
      /* A Standard document's title: the body times φ (DESIGN.md, Print). */
      if (title && (!internal || cjTitle)) {
        /* Its capitals stand under the top margin, as a form's title does. */
        y -= 5;
        runs(title, DOCS.TITLE, med).forEach(function (l) { put(l, DOCS.TITLE, pn.strong); y -= DOCS.TITLE + 4; });
        y -= 10;
      }
      y = pn.ref(y, 'Reference', doc.serial);
      y = pn.ref(y, 'Date', String((doc.recipient || {}).date || '').trim() || DOCS.refDate(doc.issued_at));
      y -= PARA;
      langs.forEach(function (l) {
        String((doc.body || {})[l] || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(function (para) {
          para = para.replace(/\s*\n\s*/g, ' ').trim();
          if (!para) return;
          var lines = runs(para, BODY, font);
          if (lines.length <= 3) need(lines.length * LH);
          lines.forEach(function (ln) { need(LH); put(ln, BODY); y -= LH; });
          y -= PARA;
        });
      });
      /* The signature block, reserved whole: a space to sign over a
         hairline, the signer's name and title under it. */
      var sig = doc.signatory || {};
      if (partiesOf(doc)) {
        y = drawParties(pdf, pn, fonts, doc, got[3], y, function () { newPage(); return y; });
      } else if (doc.signed) {
        need(60 + LH * 3);
        y -= 44;
        pn.page.drawLine({ start: { x: M, y: y }, end: { x: M + 180, y: y }, thickness: 0.6, color: pn.ink });
        y -= LH + 2;
        if (sig.name) { pn.text(String(sig.name), M, y, BODY, med, pn.strong); y -= LH; }
        if (sig.designation) { pn.text(String(sig.designation), M, y, BODY, font); y -= LH; }
      }
      var extra = opts && opts.seal && window.ADspaceSealPdf ? window.ADspaceSealPdf.pagesFor(PDF, fonts, opts.seal) : 0;
      DOCS.letterFoot(pn, pages, doc.serial, '', extra ? pages.length + extra : 0);
      if (doc.draft) pages.forEach(function (pg) { DOCS.watermark(pg, 'DRAFT (INTERNAL USE ONLY)', font); });
      DOCS.meta(pdf, String(doc.serial || ''), String(doc.kind || 'Document'));
      return { pdf: pdf, PDF: PDF, fonts: fonts, logo: logo, pages: pages };
    });
  }

  /* The Supplier Service Agreement (2026-10-18), drawn on the letterhead as
     the Word template the team signed with: Our Ref and Date, the title,
     the clauses numbered from the type's wording (`# Heading` a clause,
     `1.` a numbered point under it, `a.` a lettered item, anything else a
     paragraph of the clause), the confirmation with a signing block for
     each party, then Schedule A (the supplier and key dates; the services
     and fees) and Schedule B (the accounts, as at the document's date) as
     tables. A point is one unit: a page breaks between points, never in
     one that fits a page. */
  function clausesOf(text) {
    var out = [], n = 0, k = 0, l = 0;
    String(text || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(function (raw) {
      var p = raw.replace(/\s*\n\s*/g, ' ').trim();
      if (!p) return;
      var m;
      if ((m = /^#\s*(.+)$/.exec(p))) { n++; k = 0; l = 0; out.push({ kind: 'head', label: n + '.', text: m[1] }); }
      else if ((m = /^\d+[.)]\s+(.+)$/.exec(p))) { k++; l = 0; out.push({ kind: 'point', label: n + '.' + k, text: m[1] }); }
      else if ((m = /^[a-z][.)]\s+(.+)$/.exec(p))) { out.push({ kind: 'item', label: '(' + String.fromCharCode(97 + l++) + ')', text: m[1] }); }
      else out.push({ kind: 'para', text: p });
    });
    return out;
  }
  function drawAgreement(doc) {
    var PDF = window.PDFLib;
    if (!PDF) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var a = (doc.body && doc.body.agreement) || {}, p1 = a.part1 || {}, p2 = a.part2 || {};
    var MON = window.ADspaceMoney;
    var pdf, fonts, logo;
    return PDF.PDFDocument.create().then(function (p) {
      pdf = p;
      return Promise.all([DOCS.embedFonts(pdf, PDF, {}), DOCS.embedLogo(pdf), DOCS.codeOf ? DOCS.codeOf('document', doc.draft ? null : doc.id) : '']);
    }).then(function (got) {
      fonts = got[0]; logo = got[1];
      var font = fonts.font, bold = fonts.bold, med = fonts.med || bold;
      /* Signed by both parties: ACL_SIGN, its Document ID in the foot. */
      var pn = DOCS.pen(PDF, fonts, logo, { kind: 'letter.supplier', signed: true, code: got[2] || '' });
      var W = pn.W, H = pn.H, M = pn.M, R = pn.R, mute = pn.mute;
      var text = pn.text, wrap = pn.wrap;
      var FILL = pn.shade, EDGE = pn.line;
      var pages = [], y;
      var newPage = function () { pn.page = pdf.addPage([W, H]); pages.push(pn.page); y = pn.head(); };
      var need = function (h) { if (y - h < FLOOR) newPage(); };
      newPage();

      y = pn.pc(y);
      y = pn.ref(y, 'Our Ref', doc.serial);
      y = pn.ref(y, 'Date', DOCS.refDate(doc.issued_at));
      y -= pn.G.afterPc - pn.G.refLine;
      wrap(String(doc.title || 'Supplier Service Agreement').toUpperCase(), R - M, 13, med).forEach(function (ln) {
        need(18); pn.centre(ln, y, 13, med, pn.strong); y -= 18;
      });
      y -= 8;

      /* The clauses: a heading with its number, points hung from their
         number, items from their letter one step further in. */
      var IN1 = 30, IN2 = 58;
      var block = function (label, s, x, xText, f) {
        var lines = wrap(s, R - xText, BODY, f || font);
        if (lines.length * LH < FLOOR + 200) need(lines.length * LH);
        if (label) text(label, x, y, BODY, f || font);
        lines.forEach(function (ln, i) { if (i) need(LH); text(ln, xText, y, BODY, f || font); y -= LH; });
        y -= 5;
      };
      clausesOf((doc.body || {}).en).forEach(function (c) {
        if (c.kind === 'head') { y -= 6; need(LH * 3); block(c.label, c.text, M, M + IN1, med); }
        else if (c.kind === 'point') block(c.label, c.text, M, M + IN1);
        else if (c.kind === 'item') block(c.label, c.text, M + IN1, M + IN2);
        else block('', c.text, M, M + IN1);
      });

      /* The confirmation: one block a party, side by side, reserved
         together. */
      var sig = doc.signatory || {};
      var SIGH = 16 + LH + 56 + 4 + LH * 5;
      need(SIGH + 30);
      y -= 14;
      text('CONFIRMATION & ACCEPTANCE', M, y, BODY, bold); y -= LH + 2;
      var colW = (R - M - 30) / 2;
      var party = function (x, who, name, desig) {
        var yy = y;
        wrap(who, colW, BODY, bold).forEach(function (ln) { text(ln, x, yy, BODY, bold); yy -= LH; });
        yy -= 52;
        pn.page.drawLine({ start: { x: x, y: yy }, end: { x: x + colW, y: yy }, thickness: 0.6, color: pn.ink });
        yy -= LH;
        text('Company Stamp & Authorised Signature', x, yy, 9, font, mute); yy -= LH;
        [['Name', name], ['NRIC No.', ''], ['Designation', desig], ['Date', '']].forEach(function (r) {
          text(r[0] + ':', x, yy, BODY); if (r[1]) text(r[1], x + 72, yy, BODY); yy -= LH;
        });
        return yy;
      };
      var y1 = party(M, 'For and on behalf of ' + ORG.name, String(sig.name || ''), sig.designation || '');
      var y2 = party(M + colW + 30, 'For and on behalf of ' + (p1.legal_name || 'the Supplier'), '', '');
      y = Math.min(y1, y2);

      /* A table of white cells under a shaded title row, on one grid. */
      var CELL = 10, PADX = 6, PADY = 5;
      var table = function (cols, head, rows) {
        var widths = cols.map(function (c) { return (R - M) * c; });
        var draw = function (cells, f, shade) {
          var lines = cells.map(function (c, i) {
            var out = [];
            String(c == null ? '' : c).split(/\r?\n/).forEach(function (part) { out = out.concat(wrap(part, widths[i] - PADX * 2, CELL, f)); });
            return out.length ? out : [''];
          });
          var h = Math.max.apply(null, lines.map(function (l) { return l.length; })) * (CELL + 3) + PADY * 2;
          need(h);
          var x = M;
          lines.forEach(function (l, i) {
            pn.page.drawRectangle({ x: x, y: y - h, width: widths[i], height: h, color: shade ? FILL : undefined, borderColor: EDGE, borderWidth: 0.6 });
            l.forEach(function (ln, j) { text(ln, x + PADX, y - PADY - CELL + 1 - j * (CELL + 3), CELL, f); });
            x += widths[i];
          });
          y -= h;
        };
        if (head) draw(head, bold, true);
        rows.forEach(function (r) { draw(r, font, false); });
      };
      var heading = function (s, size) { need(LH * 4); text(s, M, y, size || BODY, med, pn.strong); y -= (size || BODY) + 10; };

      newPage();
      heading('SCHEDULE A', 13);
      heading('Part 1: Supplier Details and Key Dates');
      table([0.36, 0.64], ['Item', 'Details'], [
        ['Agreement Date', DOCS.letterDate(doc.issued_at)],
        ['Supplier Legal Name', p1.legal_name || ''],
        ['BRN / NRIC / Passport', p1.id_no || ''],
        ['Registered Address', p1.address || ''],
        ['Contact Person (if a company)', p1.contact || ''],
        ['Start Date', p1.start ? DOCS.letterDate(p1.start) : '']
      ]);
      y -= 18;
      heading('Part 2: Services and Fees');
      table([0.36, 0.64], ['Item', 'Details'], [
        ['Platforms', p2.platforms || ''], ['Tasks', p2.tasks || ''], ['Reporting', p2.reporting || ''],
        ['Response Time', p2.response || ''], ['Spend Approval Limit', p2.spend_limit || ''],
        ['Approved Budget per Account', 'As per Schedule B'], ['Budget Tolerance', p2.tolerance || ''],
        ['Fee', p2.fee || ''], ['Assigned Clients', 'As per Schedule B']
      ]);

      newPage();
      heading('SCHEDULE B', 13);
      text('As at ' + DOCS.letterDate(a.as_at || doc.issued_at), M, y, BODY, bold); y -= LH + 4;
      String(a.notes || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(function (para) {
        para = para.replace(/\s*\n\s*/g, ' ').trim();
        if (para) block('', para, M, M);
      });
      y -= 6;
      table([0.07, 0.25, 0.22, 0.18, 0.14, 0.14], ['No.', 'Client', 'Ad Account', 'Ad Spend per Month', 'Start Date', 'End Date'],
        (a.accounts || []).map(function (r, i) {
          var spend = r.spend == null || r.spend === '' ? '' : MON ? MON.money2(r.spend, r.currency === 'SGD' ? 'SG' : 'MY') : String(r.spend);
          return [String(i + 1), r.client || '', r.account || '', spend, r.start ? DOCS.letterDate(r.start) : '', r.end ? DOCS.letterDate(r.end) : ''];
        }));

      DOCS.letterFoot(pn, pages, doc.serial);
      if (doc.draft) pages.forEach(function (pg) { DOCS.watermark(pg, 'DRAFT (INTERNAL USE ONLY)', font); });
      /* The reference in the file's title, which supplier-mail checks. */
      DOCS.meta(pdf, String(doc.serial || ''), String(doc.kind || 'Supplier Service Agreement'));
      return pdf.save();
    });
  }

  function download(doc, then) {
    var said = false, tab = DOCS.tabFor();
    var say = function (w) { if (said) return; said = true; if (then) then(w); };
    try {
      render(doc).then(function (bytes) {
        DOCS.save(new Blob([bytes], { type: 'application/pdf' }), fileName(doc), tab);
        say(DOCS.logoWarn());
      }).catch(function (e) {
        DOCS.shut(tab);
        say(e && e.message === window.ADspaceWords.line.pdfLib ? e.message : window.ADspaceWords.line.pdfFail);
      });
    } catch (e) {
      DOCS.shut(tab);
      say(e && e.message === window.ADspaceWords.line.pdfLib ? e.message : window.ADspaceWords.line.pdfFail);
    }
  }

  window.ADspaceLetters = {
    types: types, list: list, listAll: listAll, issue: issue, reissue: reissue, addManual: addManual, updateManual: updateManual,
    setVoid: setVoid, remove: remove, render: render, download: download, seal: seal,
    fileName: fileName, fill: fill, stateOf: stateOf, clausesOf: clausesOf,
    FAMILY_WORD: FAMILY_WORD, LANG_WORD: LANG_WORD, WORD: WORD
  };
})();

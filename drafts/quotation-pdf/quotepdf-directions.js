/* The quotation PDF, drawn in the browser from a quotation as it was kept
 * (`quotations`: its lines, totals, reference, validity and the rate card
 * version it was priced from), never stored and never priced here: every
 * figure is the database's.
 *
 * Three pages, as approved (the user, 2026-10-31: one document, the
 * quotation acting as the Letter of Offer):
 *   1. the Quotation Cover, the team's letter on the letterhead, drawn by
 *      the letter engine itself (`ADspaceDocs.letterPages`), so it is the
 *      template exactly;
 *   2. the quotation on a continuation page (no second letterhead): a lead
 *      sentence, Description, Qty, Rate, Amount between hairlines, the
 *      totals at the right ending at the one bold figure, then TERMS;
 *   3. Acceptance of quotation: the figures agreed, Issued for and on behalf
 *      of the agency's legal name (Prepared by, Reviewed by), and the client's block to
 *      sign and stamp (Name, Designation, Date), left empty until signed.
 * Every page's foot is the reference, PRIVATE & CONFIDENTIAL and the page
 * count. A preview carries DRAFT over every page.
 *
 * Its wording (the cover's fallback, the lead, TERMS in both layouts and
 * the acceptance line) is the template store's (`quotation.*`, kind
 * `quotation-terms`; restructure release 13, 2026-11-28), read through
 * ADspaceTpl.texts in force on the quotation's day of issue, so a copy
 * redrawn later reads as issued. A store that does not answer every key
 * refuses the PDF; it is never drawn with a term left out.
 */
(function () {
  'use strict';
  var D = function () { return window.ADspaceDocs; };
  /* The issuer and the agency, read from the shared config at the draw, as
     every PDF reads them (the demo's sample agency on sample data). */
  function CFG() { return window.ADSPACE_CONFIG || {}; }
  var KEPT = null;
  function agency() { return (KEPT && KEPT.a) || CFG().agencyName; }
  function issuer() { return window.ADSPACE_ORG.name; }
  /* The tax as the agency profile names it, read at the draw (2026-12-07, B1). */
  function TX() { return (window.ADspaceAgency || {}).tax_label; }
  /* The Service Terms' address, none where none is set. */
  function termsUrl() { return KEPT ? KEPT.t : CFG().serviceTermsUrl; }
  /* The template store's wording for this draw (ADspaceTpl.texts). */
  var BOOK = null;
  var KEYS = ['quotation.cover', 'quotation.lead', 'quotation.acceptance',
    'quotation.terms.validity', 'quotation.terms.fees', 'quotation.terms.fees-sst', 'quotation.terms.fees-own',
    'quotation.terms.fees-own-sst', 'quotation.terms.ads', 'quotation.terms.ads-excluded', 'quotation.terms.ad-ways',
    'quotation.terms.exclusions', 'quotation.terms.on-request', 'quotation.terms.budget-above', 'quotation.terms.agreement',
    'quotation.terms.agreement-terms', 'quotation.terms.basis',
    'quotation.notes.validity', 'quotation.notes.includes', 'quotation.notes.includes-own', 'quotation.notes.once-items',
    'quotation.notes.ad-ways', 'quotation.notes.on-request', 'quotation.notes.budget-above', 'quotation.notes.commitment',
    'quotation.notes.commitment-once', 'quotation.notes.commitment-own', 'quotation.notes.commitment-own-once',
    'quotation.notes.binding', 'quotation.notes.binding-terms', 'quotation.notes.basis'];
  /* A value not to hand (a draft's date) prints blank, as the PDF always
     printed it, never the store's {field}. */
  function say(k, values) {
    var v = Object.assign({ agency: agency() }, values || {});
    Object.keys(v).forEach(function (x) { if (v[x] == null || String(v[x]).trim() === '') v[x] = '\u0000'; });
    return BOOK.say(k, v).replace(/\u0000/g, '');
  }
  var FLOOR = 76;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  /* The days a quotation stands (QUOTATION VALID FOR ITS OWN DAYS,
     2026-11-27): its own Valid for, else the days from the day it went out
     (a website request's send, a team's date) to its valid_until. */
  function validDays(q) {
    var v = Number(q && q.selection && q.selection.valid);
    if ([14, 30, 45, 60, 90].indexOf(v) > -1) return v;
    return Math.round((Date.parse(q.valid_until + 'T00:00:00Z') - Date.parse(dayOf(q.released_at || q.issued_at) + 'T00:00:00Z')) / 864e5);
  }
  var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  /* The cover's words where the team's own Quotation Cover type is not to
     hand (a client page reads no document types): its title and message
     the store's `quotation.cover`, the salutation and closing the
     letter's own. */
  var COVER = { salutation: 'Dear Sir/Madam,', closing: 'Yours sincerely,' };
  function inWords(n) {
    n = Math.floor(Number(n) || 0);
    if (n < 20) return WORDS[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + WORDS[n % 10] : '');
    return String(n);
  }
  /* HOW AD SPEND WORKS (2026-11-27, the user): where the advertising
     budget is not in the quotation, the PDF says so and names the two ways
     it is paid, with Settings' figures as they stood on the quotation's day
     (`ad_prepay_pct`, `ad_credit_fee_pct`; js/money.js), so a copy redrawn
     later reads as issued. `formal`: TERMS in a contract's register. */
  function pctOf(v) { return String(Math.round(Number(v) * 100) / 100); }
  function adWays(q, formal) {
    var M = window.ADspaceMoney, at = q.issued_at || undefined;
    var pct = pctOf(M.setting('ad_prepay_pct', at)), fee = pctOf(M.setting('ad_credit_fee_pct', at));
    return say(formal ? 'quotation.terms.ad-ways' : 'quotation.notes.ad-ways', { 'prepay percent': pct, 'credit fee percent': fee });
  }
  function longDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : '';
  }
  function dayOf(ts) { return window.ADspaceClock ? window.ADspaceClock.day(ts) : String(ts).slice(0, 10); }
  function clockOf(ts) { return window.ADspaceClock ? window.ADspaceClock.clock(ts) : String(ts).slice(11, 16); }
  function cur(q) { return (q.totals || {}).currency === 'SGD' ? 'S$ ' : 'RM '; }
  function amt(n, q) {
    var v = Number(n || 0), s = window.ADspaceMoney.money2(Math.abs(v), 'MY').replace(/^RM /, cur(q));
    return v < 0 ? '(' + s + ')' : s;
  }
  /* A period's last day: ADspaceClock's, one copy (2026-11-12). */
  function endOf(day, n) { return window.ADspaceClock.periodEnd(day, n); }
  function fileName(q) { return agency() + ' Quotation ' + String(q.ref || '').replace(/\//g, '-') + '.pdf'; }

  /* opts: attention (the contact named), attentionRole, to { name, address }
     (the registered company where known, else the brand), cover (the team's
     Quotation Cover type), preparedBy and reviewedBy ({ name, designation,
     day }), signed ({ name, designation, day, signature, record, via }:
     the client's signature on the acceptance page and how it was made),
     client (for the S$ line), draft. */
  function draw(q, opts) {
    var docs = D();
    opts = opts || {};
    if (!docs) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    var to = opts.to || {};
    var cjk = /[　-鿿＀-￯]/.test(String(q.brand || '') + String(opts.attention || '') + String(to.name || '') + String(to.address || ''));
    /* The sealed copy (SIGNED DOCUMENT SEAL, 2026-11-17): opts.seal holds
       the record (`quotation_record`) and the verify address. The signed
       pages are drawn and hashed first; the Record of this Document is then
       appended, printing that hash, and the whole file is hashed too. The
       blob carries both (`seal.sha`, `seal.pagesSha`). */
    var seal = opts.seal || null, S = window.ADspaceSeal, P = window.ADspaceSealPdf, got, info, signedN;
    if (seal && !(S && P)) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    /* Settings' figures read before the draw (the ad spend line's). */
    var M = window.ADspaceMoney, figures = M && M.load ? M.load() : null;
    /* The terms in force on its day of issue (today for a draft). */
    var TPL = window.ADspaceTpl, book;
    if (!TPL) return Promise.reject(new Error(window.ADspaceWords.line.pdfLib));
    return Promise.resolve(figures).catch(function () {}).then(function () {
      return TPL.texts(KEYS, 'en', q.issued_at ? dayOf(q.issued_at) : null);
    }).then(function (b) { book = b; return docs.lib(); }).then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (doc) {
        pdf = doc;
        /* Its Document ID (VERIFY DETAILS, 2026-11-20), never a draft's. */
        /* The agency's company chop for the Record page's issuer card, where one is kept. */
        return Promise.all([docs.embedFonts(pdf, PDF, { cjk: cjk }), docs.embedLogo(pdf), docs.codeOf ? docs.codeOf('quotation', opts.draft ? null : q.id, opts.key) : '',
          seal && docs.chopImage ? docs.chopImage(pdf) : null]);
      }).then(function (g) {
        got = g;
        opts.code = g[2] || '';
        if (seal) {
          var co = seal.record.company || (opts.to && opts.to.name) || q.brand;
          /* A copy sealed from this release prints the Document ID the foot
             of every page prints; one sealed before printed its uuid, which
             /verify/ still takes for a sealed copy. */
          /* A signing on paper stands at its entry, with or without its scan. */
          var sg = opts.signed || {}, rec = seal.record;
          if (sg.via === 'paper') rec = { steps: (rec.steps || []).map(function (st) {
            if (st.step !== 'signed') return st;
            var x = {}; Object.keys(st).forEach(function (k) { x[k] = st[k]; });
            x.entered_at = (sg.record || {}).entered_at || null; x.scan = Boolean(sg.scan);
            return x;
          }) };
          info = { ref: q.ref, docId: opts.code || seal.record.id, kind: 'quotation', verifyUrl: seal.verifyUrl };
          var made = P.record(rec, { issuer: issuer(), company: co, signature: sg.signature || null, scan: Boolean(sg.scan), issuerChop: g[3] || null });
          info.rows = made.rows; info.parties = made.parties; info.completed = made.completed;
          opts.extraPages = P.pagesFor(PDF, got[0], info);
        }
        KEPT = opts.agency ? { a: opts.agency, t: opts.termsUrl || '' } : null;
        BOOK = book;
        var form = layout(pdf, PDF, got[0], got[1], q, opts);
        signedN = pdf.getPageCount();
        return docs.formFields(pdf, PDF, form.page, form.boxes);
      }).then(function () {
        /* The reference in the file's title: a send by WhatsApp or email is
           checked against it (`_shared/pdfref.ts`). */
        docs.meta(pdf, agency() + ' Quotation ' + q.ref, 'Quotation');
        KEPT = null; BOOK = null;
        if (!seal) return pdf.save();
        return pdf.save().then(S.sha256).then(function (pagesSha) {
          info.pagesSha = pagesSha; info.signedPages = signedN; info.total = signedN + opts.extraPages;
          P.addRecord(pdf, PDF, got[0], got[1], info);
          return pdf.save().then(S.finish).then(function (f) { return { bytes: f.bytes, sha: f.sha, pagesSha: pagesSha }; });
        });
      }).then(function (out) {
        if (!seal) return new Blob([out], { type: 'application/pdf' });
        var blob = new Blob([out.bytes], { type: 'application/pdf' });
        blob.seal = { sha: out.sha, pagesSha: out.pagesSha };
        return blob;
      });
    });
  }

  /* MOCKUP DIRECTIONS (2026-12-07): A Editorial, B Swiss grid, C Shaded.
     STYLE read from window.__QSTYLE. Layout 2 only. */
  function layout(pdf, PDF, fonts, logo, q, opts) {
    var docs = D(), S = window.__QSTYLE || 'A';
    var to = opts.to || {}, cover = opts.cover || COVER, prep = opts.preparedBy || {};
    var bt = (q.totals || {}).bill_to;
    if (bt && bt.legal_name) to = { name: bt.legal_name, address: bt.billing_address || '' };
    var person = String(opts.attention || '').trim();
    var first = docs.letterPages(pdf, PDF, fonts, logo, {
      family: 'quote_cover', pdfKind: 'quotation', serial: q.ref, issued_at: q.issued_at, languages: ['en'], signed: false, code: opts.code || '',
      recipient: { name: to.name || q.brand, address: to.address || '', attn: person, attn_role: opts.attentionRole || '' },
      title: cover.title || BOOK.subject('quotation.cover'),
      salutation: person ? 'Dear ' + person + ',' : (cover.salutation || COVER.salutation),
      closing: cover.closing || COVER.closing,
      body: { en: cover.body_en || say('quotation.cover') },
      signatory: { name: prep.name || '', designation: prep.designation || '' }
    });
    var pn = first.pn, pages = first.pages.slice();
    var W = pn.W, H = pn.H, M = pn.M, R = pn.R, FULL = R - M;
    var ink = pn.ink, strong = pn.strong, hair = pn.line, shade = pn.shade;
    var BOOK_ = fonts.font, REG = fonts.bold, MED = fonts.med || fonts.bold, OPT = fonts.mark || fonts.bold;
    var hasCjk = function (s) { return /[　-鿿＀-￯]/.test(String(s)); };
    var face = function (s, f) { return fonts.cjk && hasCjk(s) ? fonts.cjk : f; };
    var safe = function (s) { s = String(s == null ? '' : s); return fonts.custom ? s : s.replace(/[^\x20-\x7E\xA0-\xFF]/g, '-'); };
    var width = function (s, size, f) { f = face(s, f || BOOK_); return f.widthOfTextAtSize(safe(s), size); };
    var text = function (s, x, yy, size, f, color) {
      if (s == null || s === '') return;
      f = face(s, f || BOOK_);
      pn.page.drawText(safe(s), { x: x, y: yy, size: size, font: f, color: color || ink });
    };
    var right = function (s, xr, yy, size, f, color) { text(s, xr - width(s, size, f), yy, size, f, color); };
    var wrap = function (s, max, size, f) {
      var out = [], line = '';
      String(s == null ? '' : s).split(/(\s+)/).forEach(function (w) {
        if (!w) return;
        var t = line + w;
        if (width(t, size, f) <= max || !line.trim()) { line = t; return; }
        out.push(line.replace(/\s+$/, ''));
        line = /^\s+$/.test(w) ? '' : w;
      });
      if (line.trim()) out.push(line.replace(/\s+$/, ''));
      return out.length ? out : [''];
    };
    var rule = function (yy, x1, x2, th, color) {
      pn.page.drawLine({ start: { x: x1 == null ? M : x1, y: yy }, end: { x: x2 == null ? R : x2, y: yy }, thickness: th || 0.5, color: color || hair });
    };
    var card = function (x, yy, w, h, r) {
      r = r || 8;
      var k = 0.5523 * r, path = 'M ' + r + ' 0 H ' + (w - r) + ' C ' + (w - r + k) + ' 0 ' + w + ' ' + (r - k) + ' ' + w + ' ' + r +
        ' V ' + (h - r) + ' C ' + w + ' ' + (h - r + k) + ' ' + (w - r + k) + ' ' + h + ' ' + (w - r) + ' ' + h + ' H ' + r +
        ' C ' + (r - k) + ' ' + h + ' 0 ' + (h - r + k) + ' 0 ' + (h - r) + ' V ' + r + ' C 0 ' + (r - k) + ' ' + (r - k) + ' 0 ' + r + ' 0 Z';
      pn.page.drawSvgPath(path, { x: x, y: yy + h, color: shade });
    };
    var y;
    var FLOOR = 80;
    var newPage = function () { pn.page = pdf.addPage([W, H]); pages.push(pn.page); pn.head(); y = H - pn.TOP - 18; };
    var room = function (h) { if (y - h < FLOOR) { newPage(); return true; } return false; };

    var t = q.totals || {};
    var buyer = String(to.name || q.brand || '');
    var BUYER = buyer.toUpperCase();
    var MONY = window.ADspaceMoney, WD = window.ADspaceWords.line;

    /* ---- The title page, before the letter. */
    var tp = pdf.insertPage(0, [W, H]);
    pages.unshift(tp); pn.page = tp; pn.head();
    var facts = [['Prepared for', buyer], ['Reference', q.ref], ['Date', longDay(dayOf(q.issued_at))], ['Valid until', longDay(q.valid_until)]];
    var title = t.title ? String(t.title) : '';
    if (S === 'A') {
      var yT = H * 0.60;
      text('Quotation', M - 2, yT, 54, OPT, strong);
      if (title) wrap(title, FULL * 0.8, 17, BOOK_).forEach(function (ln, i) { text(ln, M, yT - 40 - i * 23, 17, BOOK_, ink); });
      var yF = H * 0.25;
      rule(yF + 26, M, R, 0.5, strong);
      var cw4 = FULL / 4;
      facts.forEach(function (f, i) {
        var x = M + i * cw4;
        text(f[0], x, yF, 8, BOOK_, ink);
        wrap(f[1], cw4 - 14, 10, REG).forEach(function (ln, j) { text(ln, x, yF - 16 - j * 13, 10, REG, strong); });
      });
      if (prep.name) {
        text('Prepared by', M, yF - 66, 8, BOOK_, ink);
        text(prep.name + (prep.designation ? ', ' + prep.designation : ''), M, yF - 82, 10, REG, strong);
      }
    } else if (S === 'B') {
      var y0 = H - pn.TOP - 70, col = M + 150;
      text('Quotation', M - 1.5, y0, 40, MED, strong);
      if (title) wrap(title, FULL - 30, 16, BOOK_).forEach(function (ln, i) { text(ln, M, y0 - 34 - i * 21, 16, BOOK_, ink); });
      var yB = H * 0.34;
      var rowsB = facts.concat(prep.name ? [['Prepared by', prep.name + (prep.designation ? ', ' + prep.designation : '')]] : []);
      rowsB.forEach(function (f, i) {
        var yy = yB - i * 26;
        rule(yy + 16, M, R, 0.5, i ? hair : strong);
        text(f[0], M, yy, 9, BOOK_, ink);
        text(f[1], col, yy, 10, REG, strong);
      });
      rule(yB - rowsB.length * 26 + 16, M, R, 0.5, hair);
    } else {
      var yC = H * 0.66;
      text('Quotation', M - 2, yC, 48, OPT, strong);
      if (title) wrap(title, FULL * 0.8, 16, BOOK_).forEach(function (ln, i) { text(ln, M, yC - 36 - i * 21, 16, BOOK_, ink); });
      var ch = 150, cy = FLOOR + 30;
      card(M, cy, FULL, ch, 10);
      var pad = 20, cw3 = (FULL - pad * 2) / 3;
      var cf = facts.concat(prep.name ? [['Prepared by', prep.name], [prep.designation ? 'Designation' : '', prep.designation || '']] : []);
      cf.forEach(function (f, i) {
        var x = M + pad + (i % 3) * cw3, yy = cy + ch - pad - 8 - Math.floor(i / 3) * 56;
        text(f[0], x, yy, 8, BOOK_, ink);
        wrap(f[1], cw3 - 14, 10, REG).forEach(function (ln, j) { text(ln, x, yy - 16 - j * 13, 10, REG, strong); });
      });
    }

    /* ---- The fees. */
    newPage();
    var CX = S === 'B' ? M + 150 : M;            // content's left edge
    var CW = R - CX;
    var xA = R, xR = R - 104;                     // amount, rate right edges
    var wD = xR - 84 - CX;
    var pageTitle = function (s) {
      y -= 30;
      if (S === 'B') { text(s, M - 1, y, 26, MED, strong); y -= 30; }
      else { text(s, M - 1, y, 30, OPT, strong); y -= 30; }
    };
    pageTitle('Proposed Fees');
    var meta = [['Payment term', 'NET ' + (Number(t.pay_days) || 7)]];
    if (t.month) meta.push(['Minimum term', t.term + (Number(t.term) === 1 ? ' month' : ' months')]);
    if (Array.isArray(t.brands) && t.brands.length) meta.push([t.brands.length > 1 ? 'Brands' : 'Brand', t.brands.map(function (b) { return String((b && b.name) || '').trim(); }).join(', ')]);
    var mx = M;
    meta.forEach(function (f) { var s = f[0] + '  ' + f[1]; text(f[0], mx, y, 9, BOOK_, ink); text(f[1], mx + width(f[0] + '  ', 9), y, 9, REG, strong); mx += width(s, 9) + 28; });
    y -= 30;

    var taxed = MONY.sstOf(q.lines, t.sst_pct), sstOn = taxed.on, incl = sstOn ? ' incl. ' + TX() : '';
    var own = (q.lines || []).some(function (l) { return l.basis === 'month' && l.months && Number(l.months) !== Number(t.term); });
    var agreed = [];
    var section = function (name, billed) {
      room(110);
      if (S === 'B') {
        rule(y + 14, M, R, 0.75, strong);
        text(name, M, y, 10.5, MED, strong);
        if (billed) text(billed, M, y - 14, 8.5, BOOK_, ink);
        text('Rate', xR - width('Rate', 8.5), y, 8.5, BOOK_, ink); text('Amount', xA - width('Amount', 8.5), y, 8.5, BOOK_, ink);
        text('Description', CX, y, 8.5, BOOK_, ink);
        y -= 8;
      } else {
        text(name, M, y, 13, MED, strong);
        if (billed) right(billed, R, y, 8.5, BOOK_, ink);
        y -= 9; rule(y, M, R, 0.75, strong); y -= 16;
        text('Description', M, y, 8, BOOK_, ink);
        right('Rate', xR, y, 8, BOOK_, ink); right('Amount', xA, y, 8, BOOK_, ink);
        y -= 2;
      }
    };
    var drawLines = function (list) {
      list.forEach(function (l, li) {
        var name = wrap(l.label, wD, 10, REG);
        var sub = [];
        if (l.start) wrap(l.basis === 'month' && Number(l.months) > 1 ? longDay(l.start) + ' to ' + longDay(endOf(l.start, Number(l.months))) : 'From ' + longDay(l.start), wD, 8.5, BOOK_).forEach(function (s) { sub.push({ s: s }); });
        (l.detail || []).forEach(function (d) {
          d = String(d == null ? '' : d).replace(/^\s*[-•·]\s*/, '').trim(); if (!d) return;
          wrap(d, wD - 10, 8.5, BOOK_).forEach(function (s, k) { sub.push({ s: s, dot: !k }); });
        });
        var under = [];
        if (l.basis === 'month' && l.months && Number(l.months) !== Number(t.term)) under.push(l.months + ' months');
        var tag = taxed.tag(l); if (tag) under.push(tag);
        var h = 14 + name.length * 13 + sub.length * 12 + 4;
        room(h + 10);
        var top = y - 14;
        if (S === 'B' && li) rule(y - 2, CX, R, 0.5, hair);
        name.forEach(function (s, k) { text(s, CX, top - k * 13 - 2, 10, REG, strong); });
        sub.forEach(function (s, k) {
          var yy = top - name.length * 13 - k * 12 - 3;
          if (s.dot) text('•', CX + 1, yy, 8.5, BOOK_, ink);
          text(s.s, CX + 10, yy, 8.5, BOOK_, ink);
        });
        var rate = Number(l.qty) > 1 ? l.qty + ' × ' + amt(l.rate, q) : amt(l.rate, q);
        right(rate, xR, top - 2, 10, BOOK_, ink);
        right(amt(l.amount, q), xA, top - 2, 10, REG, strong);
        under.forEach(function (s, k) { right(s, xA, top - 15 - k * 11, 8, BOOK_, ink); });
        y -= h;
      });
    };
    /* A section's sums; the last row the ceremonial total. */
    var sums = function (rows) {
      var TW = S === 'B' ? CW : 250, tx = R - TW;
      room(rows.length * 18 + 50);
      y -= 6;
      rule(y, S === 'B' ? CX : M, R, 0.5, hair);
      y -= 4;
      rows.forEach(function (r, i) {
        var last = i === rows.length - 1;
        if (!last) { y -= 16; text(r[0], tx, y, 9.5, BOOK_, ink); right(r[1], R, y, 9.5, BOOK_, ink); return; }
        if (S === 'C') {
          y -= 14;
          var bh = 38;
          card(S === 'C' ? M : tx, y - bh + 10, FULL, bh, 7);
          text(r[0], M + 16, y - 11, 10.5, MED, strong);
          right(r[1], R - 16, y - 13, 17, MED, strong);
          y -= bh - 6;
        } else {
          y -= 12; rule(y, tx, R, 0.75, strong); y -= 24;
          text(r[0], tx, y + 2, 10.5, MED, strong);
          right(r[1], R, y, 17, MED, strong);
          y -= 4;
        }
      });
      y -= 30;
    };
    var folded = MONY.planFold(q.lines, t.currency);
    var monthly = folded.filter(function (l) { return l.basis !== 'once'; });
    var onceL = folded.filter(function (l) { return l.basis === 'once'; });
    var pt = MONY.periodTotals(t, q.selection);
    var mWord = own ? 'First month' + incl : sstOn ? 'Monthly incl. ' + TX() : 'Monthly total';
    if (t.month && monthly.length) {
      section('Monthly Service Fee', 'Billed monthly');
      drawLines(monthly);
      var cap = function (x) { return x.replace(/^./, function (c) { return c.toUpperCase(); }); };
      var mr = [[sstOn ? 'Subtotal excl. ' + TX() : 'Subtotal', amt(t.month.subtotal, q)]];
      if (Array.isArray(t.term_rows)) t.term_rows.forEach(function (x) { if (Number(x.amount)) mr.push([cap(MONY.termLine(x.months, x.pct)), amt(x.amount, q)]); });
      else if (Number(t.term_pct)) mr.push([cap(MONY.termLine(t.term, t.term_pct)), amt(t.month.term, q)]);
      mr.push([taxed.word, amt(t.month.sst, q)], [mWord, amt(t.month.incl, q)]);
      sums(mr);
      agreed.push([mWord, amt(t.month.incl, q)], ['Minimum term', t.term + ' months']);
      if (pt) agreed.push([WD.periodTotal(pt.months, sstOn), amt(pt.period, q)]);
    }
    if (t.once && onceL.length) {
      section('One-time Items', 'Billed once');
      drawLines(onceL);
      var oWord = sstOn ? 'One-time incl. ' + TX() : 'One-time total';
      sums([[sstOn ? 'One-time excl. ' + TX() : 'Subtotal', amt(t.once.subtotal, q)], [taxed.word, amt(t.once.sst, q)], [oWord, amt(t.once.incl, q)]]);
      agreed.push([oWord, amt(t.once.incl, q)]);
    }
    var ads = Array.isArray(t.ads) ? t.ads : [];
    /* Add-on Rates: two columns, dotted leaders, under its own head. */
    var addons = Array.isArray(t.addons) ? t.addons.filter(function (r) { return r && r.name; }) : [];
    if (addons.length) {
      var AS = 8.5, gap = 24, colW = S === 'B' ? CW : (FULL - gap) / 2, half = S === 'B' ? addons.length : Math.ceil(addons.length / 2);
      var lead = wrap(WD.addonLead, S === 'B' ? CW : FULL, AS, BOOK_);
      room(40 + lead.length * 12 + half * 15);
      if (S === 'B') { rule(y + 14, M, R, 0.75, strong); text(WD.addonRates, M, y, 10.5, MED, strong); }
      else { text(WD.addonRates, M, y, 13, MED, strong); y -= 9; rule(y, M, R, 0.75, strong); y -= 16; }
      lead.forEach(function (ln) { text(ln, CX, y, AS, BOOK_, ink); y -= 12; });
      y -= 6;
      var top0 = y;
      addons.forEach(function (r, i) {
        var c = i < half ? 0 : 1, x0 = CX + c * (colW + gap), x1 = x0 + colW, yy = top0 - (i % half) * 15;
        var p = MONY.addonParts(r, t.currency), fig = (p.from ? 'from ' : '') + p.fig + (p.unit ? ' ' + p.unit.charAt(0).toLowerCase() + p.unit.slice(1) : '');
        text(r.name, x0, yy, AS, BOOK_, strong);
        right(fig, x1, yy, AS, BOOK_, ink);
        var from = x0 + width(r.name, AS) + 6, xr = x1 - width(fig, AS) - 6, dots = '';
        while (from + width(dots + ' .', AS) < xr) dots += ' .';
        text(dots, xr - width(dots, AS), yy, AS, BOOK_, hair);
      });
      y = top0 - half * 15 - 24;
    }
    /* TERMS, as today (the store's words), drawn in this direction's register. */
    var groups = [];
    var grp = function (h, list) { list = list.filter(Boolean); if (list.length) groups.push({ h: h, list: list }); };
    var fee = t.month ? Math.round((Number(t.commitment || 0) - Number((t.once || {}).incl || 0)) * 100) / 100 : 0;
    var days2 = validDays(q);
    grp('Validity', [say('quotation.terms.validity', { 'days in words': inWords(days2), days: days2, 'valid until': longDay(q.valid_until) })]);
    grp('Fees and payment', [t.month ? say('quotation.terms.fees' + (own ? '-own' : '') + (sstOn ? '-sst' : ''), { amount: amt(fee, q) }) : '']);
    grp('Advertising budget', ads.length ? [say('quotation.terms.ads')]
      : (Number(t.budget) > 0 || (q.lines || []).some(function (l) { return l.kind === 'ads' || l.kind === 'plan'; })) ? [say('quotation.terms.ads-excluded'), adWays(q, true)] : []);
    grp('Exclusions', [addons.length ? WD.addonTerm : say('quotation.terms.exclusions')]);
    grp('Special terms', (Array.isArray(t.terms) ? t.terms : []).map(function (x) { return String(x).trim(); }));
    grp('Agreement', [termsUrl() ? say('quotation.terms.agreement-terms', { 'service terms link': termsUrl() }) : say('quotation.terms.agreement'),
      say('quotation.terms.basis', { 'Rate Card version': q.version })]);
    var all = []; groups.forEach(function (g) { all = all.concat(g.list); });
    var TS = 8.5, TL = 12.5, tw = (S === 'B' ? CW : FULL) - 20;
    var termsL = all.map(function (n) { return wrap(n, tw, TS, BOOK_); });
    var termsH = 40 + termsL.reduce(function (n, ls) { return n + ls.length * TL + 5; }, 0);
    var drawTerms = function () {
    if (S === 'B') { rule(y + 14, M, R, 0.75, strong); text('Terms', M, y, 10.5, MED, strong); }
    else { text('Terms', M, y, 13, MED, strong); y -= 9; rule(y, M, R, 0.75, strong); y -= 18; }
    termsL.forEach(function (ls, i) {
      text(String(i + 1), CX, y, TS, MED, strong);
      ls.forEach(function (s, k) { text(s, CX + 20, y - k * TL, TS, BOOK_, ink); });
      y -= ls.length * TL + 5;
    });
    };
    var termsLater = y - termsH < FLOOR;
    if (!termsLater) drawTerms();

    /* ---- Acceptance. */
    newPage();
    if (termsLater) { drawTerms(); var accH = 30 + 30 + 60 + 40 + agreed.length * 20 + 30 + (S === 'C' ? 232 : 200); if (y - accH < FLOOR) newPage(); else y -= 4; }
    pageTitle('Acceptance');
    var acc = wrap(say('quotation.acceptance', { 'document reference': q.ref, 'document date': longDay(dayOf(q.issued_at)) }), S === 'B' ? CW : FULL * 0.86, 11, BOOK_);
    acc.forEach(function (ln, i) { text(ln, CX, y - i * 16, 11, BOOK_, ink); });
    y -= acc.length * 16 + 20;
    if (S === 'B') { rule(y + 14, M, R, 0.75, strong); text('Agreed figures', M, y, 10.5, MED, strong); }
    else { text('Agreed figures', M, y, 8.5, BOOK_, ink); y -= 8; rule(y, M, R, 0.75, strong); y -= 4; }
    agreed.forEach(function (r, i) {
      y -= 20;
      text(r[0], CX, y + 6, 10, BOOK_, ink); right(r[1], R, y + 4, 12, MED, strong);
      if (i < agreed.length - 1) rule(y - 2, CX, R, 0.5, hair);
    });
    y -= 10; rule(y, S === 'B' ? CX : M, R, 0.5, hair);
    y -= 30;
    var signer = opts.signed || null, rev = opts.reviewedBy || {}, boxes = [];
    var colGap = 28, half2 = (FULL - colGap) / 2, xL = M, xRc = M + half2 + colGap;
    var blockTop = y;
    var lineField = function (x, w, yy, label, value) {
      rule(yy, x, x + w, 0.5, hair);
      text(label, x, yy - 11, 7.5, BOOK_, ink);
      if (value) text(value, x, yy + 5, 10, REG, strong);
    };
    if (S === 'C') {
      var chh = 250;
      card(xL, y - chh, half2, chh, 10); card(xRc, y - chh, half2, chh, 10);
      xL += 18; xRc += 18; half2 -= 36; y -= 22;
    }
    /* Ours. */
    var yy = y;
    var who = function (x, s) { wrap(s, half2, 10.5, MED).forEach(function (ln, i) { text(ln, x, yy - i * 14, 10.5, MED, strong); }); return wrap(s, half2, 10.5, MED).length; };
    var n1 = who(xL, 'For and on behalf of ' + issuer()), n2 = who(xRc, 'For and on behalf of ' + buyer);
    yy -= Math.max(n1, n2) * 14 + 22;
    var yL = yy;
    text('Prepared by', xL, yL, 7.5, BOOK_, ink);
    if (prep.name) { text(prep.name, xL, yL - 16, 10, REG, strong); text([prep.designation, longDay(prep.day || dayOf(q.issued_at))].filter(Boolean).join(' · '), xL, yL - 29, 8.5, BOOK_, ink); }
    yL -= 56;
    text('Reviewed by', xL, yL, 7.5, BOOK_, ink);
    if (rev.name) { text(rev.name, xL, yL - 16, 10, REG, strong); text([rev.designation, longDay(rev.day)].filter(Boolean).join(' · '), xL, yL - 29, 8.5, BOOK_, ink); }
    else rule(yL - 30, xL, xL + half2, 0.5, hair);
    /* Theirs: the signature and stamp, then Name, Designation, Date. */
    var sigH = 58, ySig = yy - sigH;
    if (S === 'C') pn.page.drawRectangle({ x: xRc, y: ySig, width: half2, height: sigH, color: PDF.rgb(1, 1, 1) });
    rule(ySig, xRc, xRc + half2, 0.75, S === 'C' ? hair : strong);
    text(signer ? 'Authorised signatory' : 'Authorised signatory and company stamp', xRc, ySig - 11, 7.5, BOOK_, ink);
    var sig = signer && signer.signature;
    if (sig && sig.type === 'typed' && sig.text) text(sig.text, xRc + 8, ySig + 20, 18, REG, strong);
    if (!signer && !opts.draft) boxes.push(['acceptance_authorised_signatory', xRc, ySig, half2, sigH, 'sig']);
    var fy = ySig - 38;
    [['Name', signer && signer.name, 'acceptance_name'], ['Designation', signer && signer.designation, 'acceptance_designation'], ['Date', signer && longDay(signer.day), 'acceptance_date']].forEach(function (r) {
      lineField(xRc, half2, fy, r[0], r[1]);
      if (!signer && !opts.draft) boxes.push([r[2], xRc, fy + 1, half2, 18, false]);
      fy -= 32;
    });
    var formPage = pn.page;
    if (signer && signer.via === 'paper') {
      var ln2 = 'Signed on paper on ' + longDay(signer.day) + '; the signed copy is kept by ' + agency() + '.';
      text(ln2, M, (S === 'C' ? blockTop - 250 : fy) - 14, 8, BOOK_, ink);
    }
    docs.letterFoot(pn, pages, q.ref, '', opts.extraPages ? pages.length + opts.extraPages : 0);
    if (opts.draft) pages.forEach(function (pg) { docs.watermark(pg, 'DRAFT (INTERNAL USE ONLY)', fonts.font); });
    return { page: formPage, boxes: boxes };
  }

  window.ADspaceQuotePdf = { draw: draw, fileName: fileName, COVER: COVER };
})();

/* The Record of this Document, a sealed copy's last page (version B, the
 * user, 2026-12-05, draft PR #1746), and the words it prints. One copy for
 * every signed document, `window.ADspaceSealPdf` (js/seal.js loads first,
 * its words read here): `record(rec, o)` answers the rows, the parties and
 * Completed from a record's own steps; `pagesFor` counts the page before
 * the signed pages are drawn, so their foot counts it; `addRecord` draws
 * it. The console's alone (the PDF scripts, on demand): a client page that
 * reads `device()` or `sha256()` carries none of it (tests/weight.js).
 * A file cannot print its own hash: the signed pages are drawn and hashed
 * first, that hash is printed on the Record page appended after them, and
 * the whole file's hash is stored beside it for /verify/'s file check.
 */
(function () {
  'use strict';
  var S = window.ADspaceSeal;
  if (!S) return;
  var C = function () { return window.ADspaceClock; };
  var when = S.when, country = S.country, printable = S.printable, STEP = S.STEP, VIA = S.VIA;

  /* A device's time zone: the day heading names GMT+8, so the line drops it. */
  var ZONE = /^(UTC|GMT([+-]\d+)?|[A-Z][A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/;
  /* The Record page's words for a step (version B, 2026-12-05): a signing
     says how it was made, a signing on paper is the colleague's entry of
     it, and a print is a step only where the portal recorded one. */
  var WORD = { issued: 'Issued', sent: 'Sent', opened: 'Opened', code: 'Code sent', signed: 'Signed online', paper: 'Marked as signed on paper',
    printed: 'Printed for signing', submitted: 'Submitted', returned: 'Sent back', confirmed: 'Confirmed', stamped: 'Stamped', sealed: 'Sealed',
    withdrawn: 'Withdrawn', declined: 'Declined', voided: 'Void' };
  /* Each step's glyph, js/icons.js's: the signing, the paper entry, the
     confirmation and the seal drawn filled. */
  var GLYPH = { issued: 'doc', sent: 'mail', opened: 'eye', code: 'key', signed: 'pen', paper: 'upload', printed: 'file', submitted: 'plane',
    returned: 'rotate', confirmed: 'doccheck', stamped: 'doccheck', sealed: 'lock', withdrawn: 'block', declined: 'block', voided: 'block' };
  /* Where a step was done, its small line: the address, the country, then
     the device as reported (browser · system · screen · language). */
  function place(st) {
    var d = String(st.device || '').split(' · ').filter(function (x) { return x && !ZONE.test(x); });
    if (d.length) d[0] = d[0].replace(' on ', ' · ');
    return [st.ip ? 'IP ' + st.ip : '', country(st.country)].concat(d).filter(Boolean).join(' · ');
  }
  /* One step as the Record page's timeline says it: its Malaysian day and
     time to the second, its word, the person alone (never a role or a
     company: the cards carry those), and the small line of where it was
     done, the email the code confirmed first on a signing. A signing on
     paper stands at its entry, the day the colleague gave in its line. */
  function row(st) {
    var paper = st.step === 'signed' && st.via === 'paper', k = paper ? 'paper' : st.step;
    var at = paper && st.entered_at ? st.entered_at : st.at;
    var party = 'by the ' + String(st.party || 'Client').toLowerCase(), by = st.by ? 'by ' + st.by : '';
    var rest = by, dev = place(st);
    if (st.step === 'code') rest = st.email ? 'to ' + st.email : '';
    else if (st.step === 'sent') { rest = [VIA[st.via] || '', st.to ? 'to ' + st.to : '', by].filter(Boolean).join(' '); dev = ''; }
    else if (st.step === 'issued' && !st.team && !st.by) rest = 'on the quotation portal';
    else if (st.step === 'opened' || st.step === 'declined') rest = party;
    else if (paper) {
      rest = (st.entered_by ? 'by ' + st.entered_by : '') + (st.scan ? (st.entered_by ? ', ' : '') + 'with the scan' : '');
      dev = 'Signed' + (st.by ? ' by ' + st.by : '') + (st.at && C() ? ' on ' + C().date(st.at) : '') + ', as given';
    } else if (st.step === 'signed') { rest = by || party; dev = [st.email ? st.email + ' confirmed' : '', dev].filter(Boolean).join(' · '); }
    return { step: st.step, word: WORD[k] || STEP[st.step] || st.step, glyph: GLYPH[k] || 'doc', at: at,
      day: at && C() ? C().date(at) : '', time: at && C() ? C().clock(at, { sec: true }) : '', rest: rest, dev: dev,
      key: k === 'signed' || k === 'paper' || k === 'confirmed' || k === 'sealed' };
  }
  function rows(rec) {
    return printable(rec.steps || []).map(row).map(function (r, i) { return [r, i]; })
      .sort(function (a, b) { return a[0].at === b[0].at ? a[1] - b[1] : String(a[0].at) < String(b[0].at) ? -1 : 1; })
      .map(function (x) { return x[0]; });
  }
  /* The device on a card: the browser and the system without versions, and
     the address (Chrome on macOS · IP 203.0.113.24). */
  function deviceShort(st) {
    var d = String(st.device || '').split(' · ')[0] || '';
    d = d.split(' on ').map(function (x) { return /^Windows/.test(x) ? 'Windows' : x.replace(/ \d+(\.\d+)*$/, ''); }).join(' on ');
    return [d, st.ip ? 'IP ' + st.ip : ''].filter(Boolean).join(' · ');
  }
  function initials(name) {
    var w = String(name || '').trim().split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0].charAt(0) + w[w.length - 1].charAt(0) : (w[0] || '').slice(0, 2)).toUpperCase();
  }
  /* The parties' cards, from the record's own steps (one copy for every
     signed document): who confirmed for the issuer, then each who signed.
     o: issuer (the agency's company), company (the signer's, where the
     step holds none), party (Client, Candidate), signature ({ type, path }
     or { type, text }), issuerChop (the agency's chop, an embedded image,
     where one is kept), scan (a signing on paper came with its scan). A
     client signing online gives no chop, and no line names a chop (the
     user, 2026-12-05). A fact is printed only where recorded. */
  /* Prepared by is printed only where another colleague prepared it than the
     one who confirmed (the user, 2026-12-05). */
  function samePerson(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  }
  function parties(rec, o) {
    o = o || {};
    var steps = rec.steps || [], out = [];
    var conf = steps.filter(function (x) { return x.step === 'confirmed'; }).pop();
    var issued = steps.filter(function (x) { return x.step === 'issued'; })[0];
    if (conf) {
      out.push({ role: 'Issuer', company: o.issuer || window.ADSPACE_CONFIG.agencyName, name: conf.by || '', initials: initials(conf.by),
        designation: conf.role || '', state: 'Confirmed', chop: o.issuerChop || null,
        facts: [['Confirmed', when(conf.at)]].concat(issued && issued.team && issued.by && !samePerson(issued.by, conf.by) ? [['Prepared by', issued.by]] : []) });
    }
    steps.filter(function (x) { return x.step === 'signed'; }).forEach(function (st) {
      var paper = st.via === 'paper', scan = Boolean(st.scan || o.scan), facts;
      if (paper) {
        var on = st.entered_at && C() ? C().date(st.entered_at) : '';
        facts = [['Signed', st.at && C() ? C().date(st.at) : ''], ['Method', 'Signed on paper']];
        if (st.entered_by) facts.push(scan ? ['Scan', 'Uploaded by ' + st.entered_by + (on ? ' on ' + on : '')] : ['Recorded by', st.entered_by + (on ? ' on ' + on : '')]);
      } else {
        facts = [['Signed', when(st.at)], ['Method', st.email ? 'Online, email code' : 'Online']];
        if (st.email) facts.push(['Email', st.email + ' confirmed']);
        if (deviceShort(st)) facts.push(['Device', deviceShort(st)]);
      }
      out.push({ role: st.party || o.party || 'Client', company: st.company || o.company || '', name: st.by || '', initials: initials(st.by),
        designation: st.role || '', state: 'Signed', paper: paper, scan: paper && scan, signature: paper ? null : o.signature || null,
        chop: null, facts: facts.filter(function (r) { return r[1]; }) });
    });
    return out;
  }
  /* When the document was complete: its confirmation, else its last signing. */
  function completedAt(rec) {
    var steps = rec.steps || [];
    var last = function (k) { return (steps.filter(function (x) { return x.step === k; }).pop() || {}).at || ''; };
    return last('confirmed') || last('signed');
  }
  /* Everything the Record page draws from a record. */
  function record(rec, o) { return { rows: rows(rec), parties: parties(rec, o), completed: completedAt(rec) }; }

  // ---- The Record of this Document, the PDF's last page ---------------------
  /* Version B (the user, 2026-12-05, draft PR #1746): the parties lead.
     At the top the padlock and "Record of this Document" over the reference
     and the Document ID, and at the right Completed over its day and time;
     a shaded card a party (who signed, who confirmed): the name once, the
     designation and company, the signature as drawn or typed with its chop
     where one is kept, or the scan's signature block for a signing on
     paper, then the facts recorded; under them the timeline at the left
     (each step to the second under its Malaysian day, the person alone in
     its sentence, the device and the address in its small line) and the
     verification card at the right (the QR code, the Document ID large,
     the signed pages' SHA-256 shortened over its whole in fine print). No
     document title and no sentence. The template's inks alone: words
     #515151, titles and values #1a1a1a, hairlines #cfd0d4, shade #f5f5f5
     (#a1a1a1 stays the head's and the foot's); nothing under 6pt. */
  var T = { kick: 8, kickLead: 10, lockG: 10, meta: 8, metaLead: 10, metaGap: 6, pill: 7.5, pillH: 15, when: 7.5, whenLead: 9,
    cardTop: 12, cardGap: 10, cardR: 8, padT: 10, padX: 12, padB: 11, role: 6.5, roleLead: 10, state: 8, ini: 24, iniText: 8.5,
    name: 11, nameLead: 13, des: 8, desLead: 10, marksH: 46, part: 8, fact: 7.3, factLead: 9, factGap: 2.5, factW: 38,
    bodyTop: 14, head: 9, headLead: 11, headGap: 8, day: 7, dayLead: 9, dayTop: 8, dayGap: 5, dot: 16, glyph: 9, timeW: 40, col: 8,
    step: 8, lead: 10, dev: 6.3, devLead: 8, rowGap: 7, sideW: 144, colGap: 18, vPad: 12, qrPad: 5,
    scan: 8, scanLead2: 10.5, url: 6.5, urlLead: 8, lbl: 6.5, lblLead: 8, big: 13, bigLead: 16, fp: 8.5, fpLead: 11, hash: 6, hashLead: 7.5 };
  /* The QR code is 84pt square with a white margin of 5pt (version B): a
     verify address up to 62 characters is 33 modules at level M, 2.2pt
     each. A module is never under 0.34mm (0.964pt): an address too long
     for the square grows it rather than shrinking what a phone reads. */
  var QR = 84;
  var QR_MODULE = 0.34 / 25.4 * 72;
  /* What the QR code holds (the user, 2026-11-21: a scan passes straight
     to the details, a shared link never does): the verify address, then
     the Document ID in the fragment (`#d=`), which a browser never sends to
     a server, a log or a referrer; /verify/ takes it out of the address at
     once (js/verify.js). A copy with no Document ID holds the address
     alone. The printed caption never carries it. */
  function scanUrl(verifyUrl, docId) {
    var url = String(verifyUrl || ''), code = String(docId || '');
    if (!url || !/^[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(code)) return url;
    return url.replace(/#.*$/, '') + '#d=' + code.replace('-', '');
  }
  /* A baseline in a line box of `lead` from its top. */
  function base(top, size, lead) { return top - (lead - size) / 2 - size * 0.8; }
  /* Words over lines of `max` (the first may be shorter): between words,
     else inside a word, never past their column. */
  function flow(pn, s, first, max, size, f) {
    var out = [], cur = '', room = first;
    var push = function () { out.push(cur); cur = ''; room = max; };
    String(s == null ? '' : s).split(/\s+/).filter(Boolean).forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (pn.width(t, size, f) <= room) { cur = t; return; }
      if (cur) push();
      while (pn.width(w, size, f) > room) {
        var k = w.length;
        while (k > 1 && pn.width(w.slice(0, k), size, f) > room) k--;
        cur = w.slice(0, k); push(); w = w.slice(k);
      }
      cur = w;
    });
    if (cur || !out.length) out.push(cur);
    return out;
  }
  /* The Record page continues the document it seals: that document's
     template (an Employment Contract's ACL_SIGN, a quotation's AL), its
     continuation head and its foot, the verify line included, and its
     Document ID where the document holds one (VERIFY DETAILS, 2026-11-20;
     a copy sealed before printed its uuid). */
  function recordPen(PDF, fonts, logo, info) {
    var code = /^[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(String(info.docId || '')) ? info.docId : '';
    var pn = window.ADspaceDocs.pen(PDF, fonts, logo, { kind: info.kind || 'seal', signed: true, cont: true, code: code });
    pn.white = PDF.rgb(1, 1, 1);
    pn.PDF = PDF;
    return pn;
  }
  /* The QR code's modules, from the console's own QR library (qrcodejs):
     drawn as squares, so it is sharp at any size. */
  function qrModules(text) {
    if (!window.QRCode) return null;
    try {
      var box = document.createElement('div');
      var q = new window.QRCode(box, { text: text, width: 64, height: 64, correctLevel: window.QRCode.CorrectLevel.M });
      var m = q && q._oQRCode;
      if (!m || !m.getModuleCount) return null;
      var n = m.getModuleCount(), out = [];
      for (var r = 0; r < n; r++) { out.push([]); for (var c = 0; c < n; c++) out[r].push(m.isDark(r, c)); }
      return out;
    } catch (e) { return null; }
  }
  /* A glyph of js/icons.js as one path the PDF draws (its rects and circles
     turned into arcs), so the page and the screen share one icon set. */
  var paths = {};
  /* Every command written out: the PDF tools read "m14 8 3 3" as two
     moves, where SVG draws a move and a line. */
  var ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  function explicit(d) {
    var tok = String(d).match(/[A-Za-z]|-?(?:\d*\.\d+|\d+\.?\d*)(?:e-?\d+)?/g) || [], out = [], cmd = '', i = 0;
    while (i < tok.length) {
      if (/^[A-Za-z]$/.test(tok[i])) { cmd = tok[i++]; if (/z/i.test(cmd)) { out.push(cmd); continue; } }
      else if (!cmd) { i++; continue; }
      var n = ARGS[cmd.toLowerCase()];
      if (n == null || i + n > tok.length) break;
      out.push(cmd + tok.slice(i, i + n).join(' '));
      i += n;
      if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    }
    /* Each element starts afresh: its first move is absolute once joined. */
    if (out[0] && out[0].charAt(0) === 'm') out[0] = 'M' + out[0].slice(1);
    return out.join(' ');
  }
  function glyphPath(name) {
    if (paths[name] != null) return paths[name];
    var svg = window.ADspaceIcons && window.ADspaceIcons.glyph ? String(window.ADspaceIcons.glyph(name, '', '')) : '', out = [];
    var num = function (el, k) { var m = new RegExp('\\s' + k + '="([-0-9.]+)"').exec(el); return m ? Number(m[1]) : 0; };
    (svg.match(/<(path|rect|circle)\b[^>]*>/g) || []).forEach(function (el) {
      if (/^<path/.test(el)) { var d = /\sd="([^"]+)"/.exec(el); if (d) out.push(explicit(d[1])); return; }
      if (/^<circle/.test(el)) {
        var cx = num(el, 'cx'), cy = num(el, 'cy'), r = num(el, 'r');
        out.push('M' + (cx - r) + ' ' + cy + 'a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 0 ' + -2 * r + ' 0z');
        return;
      }
      var x = num(el, 'x'), y = num(el, 'y'), w = num(el, 'width'), h = num(el, 'height'), q = Math.min(num(el, 'rx'), w / 2, h / 2);
      out.push('M' + (x + q) + ' ' + y + 'h' + (w - 2 * q) + (q ? 'a' + q + ' ' + q + ' 0 0 1 ' + q + ' ' + q : '') + 'v' + (h - 2 * q) +
        (q ? 'a' + q + ' ' + q + ' 0 0 1 ' + -q + ' ' + q : '') + 'h' + -(w - 2 * q) + (q ? 'a' + q + ' ' + q + ' 0 0 1 ' + -q + ' ' + -q : '') +
        'v' + -(h - 2 * q) + (q ? 'a' + q + ' ' + q + ' 0 0 1 ' + q + ' ' + -q : '') + 'z');
    });
    return (paths[name] = out.join(' '));
  }
  /* A rounded box by its top-left corner, in points. */
  function boxPath(w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    return 'M' + r + ' 0h' + (w - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'v' + (h - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + -r + ' ' + r +
      'h' + -(w - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + -r + ' ' + -r + 'v' + -(h - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + -r + 'z';
  }
  /* A scan's signature block, small (92 by 38): its rows, the hand and the
     chop as an uploaded copy shows them, in the page's inks. */
  var SCAN_THUMB = [
    ['M1,3a2,2,0,0,1,2-2h86a2,2,0,0,1,2,2v32a2,2,0,0,1-2,2H3a2,2,0,0,1-2-2z', 'shade', 'line', 0.6],
    ['M6,9h48M6,18h48M6,27h48M6,33h48', null, 'line', 0.6],
    ['M9,15c4-6,6,3,9-1s3-5,6,0,4,3,7-2,3,4,6,2', null, 'ink', 0.9],
    ['M8,24h20M8,30h14', null, 'ink', 0.6],
    ['M60,19a13,13,0,1,0,26,0a13,13,0,1,0,-26,0z', null, 'ink', 0.8],
    ['M65.5,19a7.5,7.5,0,1,0,15,0a7.5,7.5,0,1,0,-15,0z', null, 'ink', 0.5]
  ];
  var CJK = /[　-鿿＀-￯]/;
  /* The page laid out once, drawn or only counted: `draw` false answers how
     many pages it takes, asked before the signed pages are drawn so their
     foot counts it. */
  function lay(pn, fonts, info, draw, newPage) {
    var f = fonts.font, fm = fonts.med || f, M = pn.M, R = pn.R, FULL = R - M, PDF = pn.PDF;
    var top0 = pn.H - pn.TOP - 24, y = top0, pages = 1;
    var face = function (s, ff) { return fonts.cjk && CJK.test(String(s)) ? fonts.cjk : ff; };
    var wd = function (s, size, font) { return pn.width(s, size, face(s, font)); };
    var txt = function (s, x, yy, size, font, color) { if (draw && s) pn.text(s, x, yy, size, face(s, font), color); };
    var right = function (s, xr, yy, size, font, color) { txt(s, xr - wd(s, size, font), yy, size, font, color); };
    var mid = function (s, xc, yy, size, font, color) { txt(s, xc - wd(s, size, font) / 2, yy, size, font, color); };
    var fl = function (s, first, max, size, font) { return flow(pn, s, first, max, size, face(s, font)); };
    var cap = PDF && PDF.LineCapStyle ? PDF.LineCapStyle.Round : undefined;
    var svg = function (d, x, yTop, scale, fill, stroke, width) {
      if (!draw || !d) return;
      var o = { x: x, y: yTop, scale: scale };
      if (fill) o.color = fill;
      if (stroke) { o.borderColor = stroke; o.borderWidth = width; if (cap !== undefined) o.borderLineCap = cap; }
      try { pn.page.drawSvgPath(d, o); } catch (e) { /* the words stand alone */ }
    };
    var glyph = function (name, x, yTop, size, color, stroke) { svg(glyphPath(name), x, yTop, size / 24, null, color, stroke); };
    var rbox = function (x, yTop, w, h, r, fill) { svg(boxPath(w, h, r), x, yTop, 1, fill); };
    var disc = function (cx, cy, r, fill) { if (draw) pn.page.drawCircle({ x: cx, y: cy, size: r, color: fill }); };
    var tick = function (cx, cy, r, ground, mark) { disc(cx, cy, r, ground); glyph('check', cx - r * 0.78, cy + r * 0.78, r * 1.56, mark, 3); };

    // The top: the padlock and the kicker over the reference and the Document ID; Completed at the right.
    glyph('lock', M, y, T.lockG, pn.strong, 2);
    txt('Record of this Document', M + T.lockG + 5, base(y, T.kick, T.kickLead), T.kick, fm, pn.strong);
    var my = y - T.kickLead - T.metaGap, mx = M;
    var metaPart = function (label, value) {
      if (!value) return;
      txt(label, mx, base(my, T.meta, T.metaLead), T.meta, f, pn.ink); mx += wd(label, T.meta, f) + 3;
      txt(value, mx, base(my, T.meta, T.metaLead), T.meta, fm, pn.strong); mx += wd(value, T.meta, fm) + 14;
    };
    metaPart('Reference', info.ref || '');
    metaPart('Document ID', String(info.docId || ''));
    var leftH = T.kickLead + T.metaGap + T.metaLead, rightH = 0;
    if (info.completed) {
      var pw = 4 + 9 + 4 + wd('Completed', T.pill, fm) + 8, px = R - pw;
      rbox(px, y, pw, T.pillH, T.pillH / 2, pn.strong);
      tick(px + 4 + 4.5, y - T.pillH / 2, 4.5, pn.white, pn.strong);
      txt('Completed', px + 17, base(y, T.pill, T.pillH), T.pill, fm, pn.white);
      right(when(info.completed), R, base(y - T.pillH - 3, T.when, T.whenLead), T.when, f, pn.ink);
      rightH = T.pillH + 3 + T.whenLead;
    }
    y -= Math.max(leftH, rightH);

    // The parties: a shaded card each, two to a row, one height a row.
    var cw = (FULL - T.cardGap) / 2, inner = cw - 2 * T.padX;
    var card = function (p, x, top, H) {
      var roleW = wd(p.state, T.state, fm) + 13;
      var roleLines = fl([p.role, p.company].filter(Boolean).join(' · '), inner - roleW - 8, inner - roleW - 8, T.role, fm);
      var nameLines = fl(p.name || '', inner - T.ini - 8, inner - T.ini - 8, T.name, fm);
      /* The title alone: the company is on the card's first line. */
      var desLines = fl(p.designation || '', inner - T.ini - 8, inner - T.ini - 8, T.des, f);
      if (!desLines[0]) desLines = [];
      var roleH = Math.max(T.roleLead, roleLines.length * T.roleLead), textH = nameLines.length * T.nameLead + desLines.length * T.desLead;
      var whoH = Math.max(T.ini, textH);
      var marks = p.paper ? Boolean(p.scan) : Boolean(p.signature || p.chop);
      var facts = (p.facts || []).map(function (r) { return [r[0], fl(r[1], inner - T.factW - 6, inner - T.factW - 6, T.fact, f)]; });
      var factsH = facts.reduce(function (h, r, i) { return h + r[1].length * T.factLead + (i ? T.factGap : 0); }, 0);
      var h = T.padT + roleH + 7 + whoH + (marks ? T.part + T.marksH : 0) + (facts.length ? T.part + factsH : 0) + T.padB;
      if (H == null) return h;
      var xi = x + T.padX, yy = top - T.padT;
      rbox(x, top, cw, H, T.cardR, pn.shade);
      roleLines.forEach(function (ln, i) { txt(ln, xi, base(yy - i * T.roleLead, T.role, T.roleLead), T.role, fm, pn.ink); });
      right(p.state, x + cw - T.padX, base(yy, T.state, T.roleLead), T.state, fm, pn.strong);
      tick(x + cw - T.padX - wd(p.state, T.state, fm) - 4 - 4.5, yy - T.roleLead / 2, 4.5, pn.strong, pn.white);
      yy -= roleH + 7;
      var cx = xi + T.ini / 2, cy = yy - whoH / 2;
      disc(cx, cy, T.ini / 2, pn.white);
      mid(p.initials || '', cx, cy - T.iniText * 0.35, T.iniText, fm, pn.strong);
      var ty = yy - (whoH - textH) / 2;
      nameLines.forEach(function (ln) { txt(ln, xi + T.ini + 8, base(ty, T.name, T.nameLead), T.name, fm, pn.strong); ty -= T.nameLead; });
      desLines.forEach(function (ln) { txt(ln, xi + T.ini + 8, base(ty, T.des, T.desLead), T.des, f, pn.ink); ty -= T.desLead; });
      yy -= whoH;
      if (marks) {
        yy -= T.part;
        rbox(xi, yy, inner, T.marksH, 5, pn.white);
        if (p.paper) {
          /* The block alone: Method and Scan say how it was signed. */
          var tx = xi + 10, tTop = yy - (T.marksH - 38) / 2;
          SCAN_THUMB.forEach(function (s) { svg(s[0], tx, tTop, 1, s[1] ? pn[s[1]] : null, pn[s[2]], s[3]); });
        } else {
          var chopW = p.chop ? 38 + 10 : 0, sw = inner - 20 - chopW, sig = p.signature;
          if (sig && sig.type === 'drawn' && window.ADspaceSeal.sigPath(sig.path)) {
            var sc = Math.min(sw / 300, (T.marksH - 8) / 100);
            if (draw) {
              var so = { x: xi + 10, y: yy - (T.marksH - 100 * sc) / 2, scale: sc, borderColor: pn.strong, borderWidth: 1.4 / sc };
              if (cap !== undefined) so.borderLineCap = cap;
              window.ADspaceSeal.drawSig(PDF, pn.page, sig.path, so, { x: xi + 10, y: yy - T.marksH, w: sw, h: T.marksH });
            }
          } else if (sig && sig.type === 'typed' && sig.text) {
            var tz = 16;
            while (tz > 9 && wd(sig.text, tz, fm) > sw) tz--;
            txt(sig.text, xi + 10, yy - T.marksH / 2 - tz * 0.35, tz, fm, pn.strong);
          }
          if (p.chop && draw) {
            try { pn.page.drawImage(p.chop, { x: xi + inner - 10 - 38, y: yy - T.marksH / 2 - 19, width: 38, height: 38 }); } catch (e) { /* the fact stays */ }
          }
        }
        yy -= T.marksH;
      }
      if (facts.length) {
        yy -= T.part;
        facts.forEach(function (r, i) {
          if (i) yy -= T.factGap;
          txt(r[0], xi, base(yy, T.fact, T.factLead), T.fact, fm, pn.ink);
          r[1].forEach(function (ln, k) { txt(ln, xi + T.factW + 6, base(yy - k * T.factLead, T.fact, T.factLead), T.fact, f, pn.strong); });
          yy -= r[1].length * T.factLead;
        });
      }
      return h;
    };
    var parts = info.parties || [];
    if (parts.length) y -= T.cardTop;
    for (var pi = 0; pi < parts.length; pi += 2) {
      var pair = parts.slice(pi, pi + 2), H = Math.max.apply(null, pair.map(function (p) { return card(p); }));
      pair.forEach(function (p, i) { card(p, M + i * (cw + T.cardGap), y, H); });
      y -= H + (pi + 2 < parts.length ? T.cardGap : 0);
    }
    y -= T.bodyTop;

    // The verification card at the right: the QR code, the Document ID, the signed pages' fingerprint.
    var code = /^[2-9A-Z]{4}-[2-9A-Z]{4}$/.test(String(info.docId || '')) ? String(info.docId) : String(info.docId || '');
    var hash = String(info.pagesSha || '');
    var qr = info.verifyUrl ? qrModules(scanUrl(info.verifyUrl, info.docId)) : null;
    var qin = qr ? Math.max(QR - 2 * T.qrPad, qr.length * QR_MODULE) : 0, qside = qr ? qin + 2 * T.qrPad : 0;
    var addr = String(info.verifyUrl || '').replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/$/, '');
    var vx = R - T.sideW, vin = T.sideW - 2 * T.vPad, vc = vx + T.sideW / 2, vy = y - T.vPad;
    var vparts = [];
    if (qr) vparts.push(function (go) {
      if (go) {
        var x0 = vc - qside / 2;
        rbox(x0, vy, qside, qside, 4, pn.white);
        var n = qr.length, u = qin / n;
        if (draw) for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
          if (qr[r][c]) pn.page.drawRectangle({ x: x0 + T.qrPad + c * u, y: vy - T.qrPad - (r + 1) * u, width: u + 0.05, height: u + 0.05, color: pn.strong });
        }
      }
      vy -= qside + 8;
    });
    vparts.push(function (go) {
      fl('Scan to verify this document', vin, vin, T.scan, fm).forEach(function (ln) { if (go) mid(ln, vc, base(vy, T.scan, T.scanLead2), T.scan, fm, pn.strong); vy -= T.scanLead2; });
      if (addr) { if (go) mid(addr, vc, base(vy, T.url, T.urlLead), T.url, f, pn.ink); vy -= T.urlLead; }
    });
    if (code || hash) vparts.push(function (go) {
      vy -= 9;
      if (go && draw) pn.page.drawLine({ start: { x: vx + T.vPad, y: vy }, end: { x: R - T.vPad, y: vy }, thickness: 0.6, color: pn.line });
      vy -= 7;
    });
    if (code) vparts.push(function (go) {
      if (go) txt('Document ID', vx + T.vPad, base(vy, T.lbl, T.lblLead), T.lbl, fm, pn.ink);
      vy -= T.lblLead + 1;
      if (go) txt(code, vx + T.vPad, base(vy, T.big, T.bigLead), T.big, fm, pn.strong);
      vy -= T.bigLead + 7;
    });
    if (hash) vparts.push(function (go) {
      var n = Number(info.signedPages) || 0;
      if (go) txt('Fingerprint (SHA-256), ' + (n > 1 ? 'pages 1 to ' + n : 'page 1'), vx + T.vPad, base(vy, T.lbl, T.lblLead), T.lbl, fm, pn.ink);
      vy -= T.lblLead + 1;
      var short = hash.length === 64 ? hash.slice(0, 4) + ' ' + hash.slice(4, 8) + ' … ' + hash.slice(56, 60) + ' ' + hash.slice(60) : hash;
      if (go) txt(short, vx + T.vPad, base(vy, T.fp, T.fpLead), T.fp, fm, pn.strong);
      vy -= T.fpLead + 4;
      for (var k = 0; k < hash.length; k += 22) {
        if (go) txt(hash.slice(k, k + 22), vx + T.vPad, base(vy, T.hash, T.hashLead), T.hash, f, pn.ink);
        vy -= T.hashLead;
      }
    });
    vparts.forEach(function (fn) { fn(false); });
    var vH = y - vy + T.vPad;
    rbox(vx, y, T.sideW, vH, T.cardR, pn.shade);
    vy = y - T.vPad;
    vparts.forEach(function (fn) { fn(true); });
    var sy = y - vH;

    // The timeline at the left: a glyph in a disc on a hairline, the time, the step, its small line.
    txt('Timeline', M, base(y, T.head, T.headLead), T.head, fm, pn.strong);
    y -= T.headLead + T.headGap;
    var times = (info.rows || []).reduce(function (w, st) { return Math.max(w, wd(st.time, T.step, f)); }, T.timeW);
    var xTime = M + T.dot + T.col, xText = xTime + times + T.col;
    var colW = vx - T.colGap - xText, fullW = R - xText;
    var day = '', first = true, rail = null;
    var turn = function () {
      pages++;
      if (draw) newPage();
      y = top0; sy = Infinity; first = true; rail = null;
    };
    (info.rows || []).forEach(function (st) {
      var wide = function (yy) { return yy < sy - 2 ? fullW : colW; };
      var newDay = st.day !== day;
      var dayH = newDay ? (first ? 0 : T.dayTop) + T.dayLead + T.dayGap : 0;
      var w0 = wide(y - dayH);
      var lines = fl(st.rest, w0 - wd(st.word + ' ', T.step, fm), w0, T.step, f);
      var devs = st.dev ? fl(st.dev, w0, w0, T.dev, f) : [];
      var rowH = Math.max(T.dot, 3 + lines.length * T.lead + (devs.length ? 1 + devs.length * T.devLead : 0));
      if (y - dayH - rowH < pn.BOT + 4 && !first) {
        turn(); newDay = true; dayH = T.dayLead + T.dayGap; w0 = wide(y - dayH);
        lines = fl(st.rest, w0 - wd(st.word + ' ', T.step, fm), w0, T.step, f);
        devs = st.dev ? fl(st.dev, w0, w0, T.dev, f) : [];
        rowH = Math.max(T.dot, 3 + lines.length * T.lead + (devs.length ? 1 + devs.length * T.devLead : 0));
      }
      // The hairline from the step before runs to the foot of its row.
      if (rail && draw) pn.page.drawLine({ start: { x: M + T.dot / 2, y: rail[0] }, end: { x: M + T.dot / 2, y: rail[1] }, thickness: 0.6, color: pn.line });
      if (newDay) {
        if (!first) y -= T.dayTop;
        day = st.day;
        txt(day + ' · ' + window.ADspaceClock.GMT, xTime, base(y, T.day, T.dayLead), T.day, fm, pn.strong);
        y -= T.dayLead + T.dayGap;
      }
      disc(M + T.dot / 2, y - T.dot / 2, T.dot / 2, st.key ? pn.strong : pn.shade);
      glyph(st.glyph, M + (T.dot - T.glyph) / 2, y - (T.dot - T.glyph) / 2, T.glyph, st.key ? pn.white : pn.ink, 1.6);
      var ty = y - 3;
      txt(st.time, xTime, base(ty, T.step, T.lead), T.step, f, pn.ink);
      txt(st.word, xText, base(ty, T.step, T.lead), T.step, fm, pn.strong);
      lines.forEach(function (ln, i) {
        if (ln) txt(ln, i ? xText : xText + wd(st.word + ' ', T.step, fm), base(ty, T.step, T.lead), T.step, f, pn.ink);
        ty -= T.lead;
      });
      if (devs.length) ty -= 1;
      devs.forEach(function (ln) { txt(ln, xText, base(ty, T.dev, T.devLead), T.dev, f, pn.ink); ty -= T.devLead; });
      rail = [y - T.dot, y - rowH - T.rowGap];
      y -= rowH + T.rowGap;
      first = false;
    });
    return pages;
  }
  function pagesFor(PDF, fonts, info) {
    return lay(recordPen(PDF, fonts, null, info), fonts, info, false);
  }
  /* info: ref, docId, pagesSha, signedPages (n), verifyUrl, total (the
     file's page count), and what `record(rec, o)` answers: rows, parties,
     completed. */
  function addRecord(pdf, PDF, fonts, logo, info) {
    var docs = window.ADspaceDocs, pn = recordPen(PDF, fonts, logo, info), pages = [];
    var page = function () { pn.page = pdf.addPage([pn.W, pn.H]); pages.push(pn.page); pn.head(); };
    page();
    lay(pn, fonts, info, true, page);
    docs.letterFoot(pn, pages, info.ref, '', info.total, info.total - pages.length);
    return pages.length;
  }


  window.ADspaceSealPdf = { rows: rows, parties: parties, record: record, pagesFor: pagesFor, addRecord: addRecord, scanUrl: scanUrl };
})();

/* A signed document's seal and record (SIGNED DOCUMENT SEAL, 2026-11-17;
 * digital-form-tests specs/SEAL-SPEC.md, decisions 1 to 5).
 *
 * One mechanism for every document a client or candidate signs: quotations
 * first, the Employment Offer and Contract after. It holds
 *   - `device()`: the device as the browser reports it (browser, system,
 *     screen, time zone, language); a browser never gives a MAC address;
 *   - `sha256(bytes)`: a file's hash, in the browser;
 *   - the Record of this Document, the sealed file's last page, is
 *     js/sealpdf.js's (the console's alone, fetched with the PDF scripts),
 *     so a client page that reads only `device()` or `sha256()` carries
 *     none of its drawing;
 *   - `panel(rec)`: the console's reading of the record.
 * A file cannot print its own hash: the signed pages are drawn and hashed
 * first, that hash is printed on the Record page appended after them, and
 * the whole file's hash is stored beside it for /verify/'s file check.
 */
(function () {
  'use strict';
  var esc = function (s) { return window.ADspaceWords && window.ADspaceWords.esc ? window.ADspaceWords.esc(s) : String(s == null ? '' : s); };
  var C = function () { return window.ADspaceClock; };

  // ---- The device, as the browser reports it -------------------------------
  function browserOf(ua) {
    var m;
    if ((m = /Edg(?:e|A|iOS)?\/(\d+)/.exec(ua))) return 'Edge ' + m[1];
    if ((m = /OPR\/(\d+)/.exec(ua))) return 'Opera ' + m[1];
    if ((m = /SamsungBrowser\/(\d+)/.exec(ua))) return 'Samsung Internet ' + m[1];
    if ((m = /(?:Firefox|FxiOS)\/(\d+)/.exec(ua))) return 'Firefox ' + m[1];
    if ((m = /(?:Chrome|CriOS)\/(\d+)/.exec(ua))) return 'Chrome ' + m[1];
    if ((m = /Version\/(\d+)(?:\.\d+)?.*Safari/.exec(ua))) return 'Safari ' + m[1];
    return '';
  }
  function systemOf(ua) {
    var m;
    if ((m = /(?:iPhone|iPad|iPod).*? OS (\d+)/.exec(ua))) return (/iPad/.test(ua) ? 'iPadOS ' : 'iOS ') + m[1];
    if ((m = /Android (\d+)/.exec(ua))) return 'Android ' + m[1];
    if ((m = /Mac OS X (\d+)[._](\d+)/.exec(ua))) return 'macOS ' + (m[1] === '10' && Number(m[2]) >= 15 ? '10.' + m[2] : m[1] === '10' ? '10.' + m[2] : m[1]);
    if (/Windows NT 10/.test(ua)) return 'Windows 10 or 11';
    if ((m = /Windows NT (\d+\.\d+)/.exec(ua))) return 'Windows NT ' + m[1];
    if (/CrOS/.test(ua)) return 'ChromeOS';
    if (/Linux/.test(ua)) return 'Linux';
    return '';
  }
  function device() {
    var ua = String((navigator && navigator.userAgent) || '');
    var b = browserOf(ua), s = systemOf(ua);
    var parts = [b && s ? b + ' on ' + s : b || s || 'Browser not identified'];
    try { if (screen && screen.width) parts.push(screen.width + '×' + screen.height); } catch (e) {}
    try { var tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) parts.push(tz); } catch (e) {}
    if (navigator && navigator.language) parts.push(navigator.language);
    return parts.join(' · ').slice(0, 200);
  }

  // ---- A file's hash --------------------------------------------------------
  function sha256(bytes) {
    var buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes;
    return crypto.subtle.digest('SHA-256', buf).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    });
  }

  // ---- The record's words ---------------------------------------------------
  var STEP = { issued: 'Issued', sent: 'Sent', opened: 'Opened', code: 'Code sent', signed: 'Signed', submitted: 'Submitted',
    returned: 'Sent back', confirmed: 'Confirmed', stamped: 'Stamped', sealed: 'Sealed', withdrawn: 'Withdrawn', declined: 'Declined',
    voided: 'Void' };
  var VIA = { link: 'on the quotation portal', page: 'on the candidate page', whatsapp: 'on WhatsApp', email: 'by email' };
  /* Time to the second, Malaysia's (GMT+8): 17 Nov 2026, 10:42:15am. */
  function when(iso) {
    if (!iso || !C()) return '';
    return C().date(iso) + ', ' + C().clock(iso, { sec: true });
  }
  function country(code) {
    var c = String(code || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) return '';
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch (e) { return c; }
  }
  function where(st) {
    return [st.ip ? 'IP ' + st.ip : '', country(st.country), st.device || ''].filter(Boolean).join(' · ');
  }
  /* The steps the PDF prints: the first opening and the last before the
     signature stand for the rest, so the page stays short. */
  function printable(steps) {
    var signedAt = (steps.filter(function (x) { return x.step === 'signed'; })[0] || {}).at;
    var opened = steps.filter(function (x) { return x.step === 'opened'; });
    var before = opened.filter(function (x) { return !signedAt || x.at <= signedAt; });
    var keep = [opened[0], before[before.length - 1]].filter(Boolean);
    return steps.filter(function (x) { return x.step !== 'opened' || keep.indexOf(x) >= 0; });
  }
  // ---- The console's reading of the record -----------------------------------
  var LOCK = window.ADspaceIcons.glyph('lock', '', 'width="15" height="15"');
  function stateOf(rec) {
    if (rec.stateWord) return rec.stateWord;
    if (rec.withdrawn) return ['Withdrawn', 'is-off'];
    if (rec.seal) return ['Confirmed · sealed', 'is-ok', true];
    if (rec.confirmed) return ['Confirmed', 'is-ok'];
    if (rec.signed) return ['Signed', 'is-warn'];
    return ['Not signed', 'is-off'];
  }
  function line(st) {
    var head = STEP[st.step] || st.step, who = '', meta = [];
    if (st.step === 'issued') who = st.by ? 'by ' + st.by : 'on the quotation portal';
    else if (st.step === 'sent') { who = (VIA[st.via] || '') + (st.by ? ' by ' + st.by : ''); if (st.to) meta.push('To ' + st.to); if (st.state && st.via !== 'link') meta.push(String(st.state).replace(/^./, function (c) { return c.toUpperCase(); })); }
    else if (st.step === 'opened') { who = 'by the ' + String(st.party || 'Client').toLowerCase(); meta.push(where(st)); }
    else if (st.step === 'stamped') { who = st.by ? 'by ' + st.by : ''; if (st.note) meta.push('Stamp certificate ' + st.note); }
    else if (st.step === 'code') { meta.push('To ' + (st.email || '') + (st.in_contacts === true ? ' (in Contacts)' : st.in_contacts === false ? ' (not in Contacts)' : '')); if (where(st)) meta.push(where(st)); }
    else if (st.step === 'signed') {
      who = 'by ' + (st.by || '') + (st.role ? ', ' + st.role : '');
      if (st.via === 'paper') meta.push('On paper' + (st.entered_by ? ' · entered by ' + st.entered_by : ''));
      else { meta.push('Code confirmed' + (st.email ? ' · ' + st.email : '')); if (where(st)) meta.push(where(st)); }
    }
    else if (st.step === 'submitted') who = 'by ' + (st.by || '') + (st.to ? ' to ' + st.to : '');
    else if (st.step === 'returned') { who = 'by ' + (st.by || ''); if (st.note) meta.push(st.note); }
    else if (st.step === 'confirmed') who = 'by ' + (st.by || '') + (st.role ? ', ' + st.role : '');
    else if (st.step === 'sealed') { who = st.by ? 'by ' + st.by : ''; if (st.note) meta.push('SHA-256 ' + st.note.slice(0, 4) + '…' + st.note.slice(-4)); }
    else if (st.step === 'declined') { who = 'by the ' + String(st.party || 'Client').toLowerCase(); if (where(st)) meta.push(where(st)); }
    else if (st.by) who = 'by ' + st.by;
    if (st.note && ['issued', 'withdrawn', 'declined', 'voided'].indexOf(st.step) >= 0) meta.push(st.note);
    if (st.step === 'signed' && st.via === 'paper' && st.party) meta[0] = 'On paper or by scan' + (st.entered_by ? ' · entered by ' + st.entered_by : '');
    return '<li class="seal-step"><span class="seal-when">' + esc(when(st.at)) + '</span><span class="seal-what"><b>' + esc(head) + '</b>' +
      (who ? ' ' + esc(who) : '') + (meta.length ? '<span class="seal-meta">' + esc(meta.join(' · ')) + '</span>' : '') + '</span></li>';
  }
  /* How many times a document has been checked on /verify/ (VERIFY CHECKS
     COUNTED, 2026-11-21): a lookup that found it, once an address a day.
     Never 0 on a screen: a document nobody checked leaves the line out. */
  function checksWord(n) {
    n = Math.floor(Number(n));
    return n >= 1 ? window.ADspaceWords.line.checked(n) : '';
  }
  /* The Verify fact: the page and the reference where the copy is sealed,
     and the count under it where there is one. */
  function verifyFact(where, n, fact) {
    var said = checksWord(n);
    if (!where && !said) return '';
    return fact('Verify', (where ? esc(where) : '') + (where && said ? '<br>' : '') + (said ? '<span class="seal-checks">' + esc(said) + '</span>' : ''));
  }
  /* A document's count for its record, the team's alone (verify_checks_of):
     one read a record opened; a refusal or a missing function answers null,
     and the fact is left out. */
  function checksOf(kind, id) {
    var api = window.ADspaceAPI, db = api && api.client;
    if (!kind || !id || !db) return Promise.resolve(null);
    return Promise.resolve(db.rpc('verify_checks_of', { p_kind: kind, p_id: id })).then(function (r) {
      return r && !r.error && typeof r.data === 'number' ? r.data : null;
    }).catch(function () { return null; });
  }
  function panel(rec, verifyUrl) {
    var st = stateOf(rec), s = rec.seal;
    var fact = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>'; };
    return '<dl class="ovfacts seal-facts">' +
      fact('State', '<span class="chip-state ' + st[1] + '">' + (st[2] ? '<span class="seal-lock">' + LOCK + '</span>' : '') + esc(st[0]) + '</span>') +
      fact('Document ID', '<span class="seal-mono">' + esc(rec.id) + '</span>') +
      (s ? fact('SHA-256', '<span class="seal-mono">' + esc(s.sha) + '</span>') : '') +
      verifyFact(s && verifyUrl ? verifyUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, '').replace(/\/$/, '') + ' · ' + rec.ref : '', rec.checks, fact) +
      '</dl><ol class="seal-steps" aria-label="Steps">' + (rec.steps || []).map(line).join('') + '</ol>';
  }
  /* The record as a sheet over the page (#sealSheet): o.title, o.sub,
     o.load() answering the record, o.download(btn) for the sealed copy,
     o.verifyUrl, o.opener. One sheet for every signed document. */
  var openNow = null;
  function open(o) {
    var sh = document.getElementById('sealSheet');
    if (!sh) return;
    var body = document.getElementById('sealBody'), msg = document.getElementById('sealMsg');
    document.getElementById('sealTitle').textContent = o.title || 'Record of this Document';
    document.getElementById('sealFor').textContent = o.sub || '';
    msg.textContent = ''; msg.className = 'msg';
    var x = document.getElementById('sealClose');
    if (!x.getAttribute('data-wired')) {
      x.setAttribute('data-wired', '1');
      x.addEventListener('click', function () { window.ADspaceSheet.close(); });
    }
    if (window.ADspaceState && window.ADspaceState.skeleton) window.ADspaceState.skeleton(body, 4); else body.innerHTML = '';
    var mine = openNow = {};
    window.ADspaceSheet.show(sh, { opener: o.opener || null, onClose: function () { openNow = null; } });
    var paint = function () {
      /* The count rides beside the record, never holding it up or failing it. */
      Promise.all([o.load(), o.checks ? checksOf(o.checks.kind, o.checks.id) : null]).then(function (both) {
        var rec = both[0];
        if (openNow !== mine) return;
        if (rec && both[1] != null) rec.checks = both[1];
        if (!rec || rec.error) throw new Error((rec && rec.error) || 'not-found');
        body.innerHTML = panel(rec, o.verifyUrl) + (rec.seal && o.download
          ? '<div class="seal-acts"><button class="btn btn-sm" id="sealDl" type="button">Download</button></div>' : '');
        var dl = document.getElementById('sealDl');
        if (dl) {
          if (window.ADspaceActs && window.ADspaceActs.mark) window.ADspaceActs.mark(dl);
          dl.addEventListener('click', function () { o.download(dl); });
        }
      }).catch(function () {
        if (openNow !== mine) return;
        if (window.ADspaceState && window.ADspaceState.failLine) window.ADspaceState.failLine(body, 'Record of this Document', '', paint);
        else body.textContent = 'Unable to load. Refresh the page.';
      });
    };
    paint();
  }

  // ---- The signature pad ----------------------------------------------------
  /* A finger or a mouse draws one path in a 300 by 100 box (`el` holding a
     `path` and a `.qs-pad-hint`); `st.path` keeps it, and `done(st)` is
     told after each stroke. The one pad for every document a client signs:
     the quotation link (js/quote.js) and the signing page (js/sign.js). */
  function pad(el, st, done) {
    if (!el || el.getAttribute('data-wired')) return;
    el.setAttribute('data-wired', '1');
    var path = el.querySelector('path'), on = false, lx = 0, ly = 0;
    var pt = function (e) {
      var r = el.getBoundingClientRect();
      return [Math.max(0, Math.min(300, (e.clientX - r.left) / r.width * 300)), Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100))];
    };
    var fx = function (n) { return (Math.round(n * 10) / 10).toString(); };
    el.addEventListener('pointerdown', function (e) {
      if (st.path.length > 28000) return;
      e.preventDefault(); on = true;
      try { el.setPointerCapture(e.pointerId); } catch (x) {}
      var p = pt(e); lx = p[0]; ly = p[1];
      st.path += (st.path ? ' ' : '') + 'M' + fx(lx) + ' ' + fx(ly);
      path.setAttribute('d', st.path);
      var hint = el.querySelector('.qs-pad-hint'); if (hint) hint.hidden = true;
      el.removeAttribute('aria-invalid');
    });
    el.addEventListener('pointermove', function (e) {
      if (!on || st.path.length > 28000) return;
      var p = pt(e);
      if (Math.abs(p[0] - lx) + Math.abs(p[1] - ly) < 1.2) return;
      lx = p[0]; ly = p[1];
      st.path += ' L' + fx(lx) + ' ' + fx(ly);
      path.setAttribute('d', st.path);
    });
    var end = function () {
      if (!on) return; on = false;
      // A dot alone is a stroke too: a point beside itself.
      if (/M[\d.]+ [\d.]+$/.test(st.path)) { st.path += ' L' + fx(lx + 0.5) + ' ' + fx(ly + 0.5); path.setAttribute('d', st.path); }
      if (done) done(st);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  }

  // ---- Print only: the sealed file's protection ---------------------------
  /* js/sealprotect.js, at the seal alone, under its own stamp. */
  var protWait = null;
  function finish(bytes) {
    protWait = protWait || new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = '/js/sealprotect.js?v=dev';
      s.onload = ok;
      s.onerror = function () { s.remove(); protWait = null; bad(new Error(window.ADspaceWords.line.pdfLib)); };
      document.head.appendChild(s);
    });
    return protWait.then(function () { return window.ADspaceSealProtect(bytes, sha256); });
  }

  /* A signature drawn on the pad, as the pad writes it (strokes of absolute
     points, M then L, in its 300 by 100 box), each point held inside the
     box; anything else answers ''. */
  function sigPath(path) {
    var s = String(path || '');
    if (s.length < 8 || s.length > 30000 || !/^M[\d.]+ [\d.]+( [ML][\d.]+ [\d.]+)*$/.test(s)) return '';
    var clamp = function (v, max) { var n = Number(v); return isFinite(n) ? String(Math.max(0, Math.min(max, n))) : '0'; };
    return s.replace(/([ML])([\d.]+) ([\d.]+)/g, function (_, c, x, y) { return c + clamp(x, 300) + ' ' + clamp(y, 100); });
  }
  /* The one pen of a drawn signature on a PDF page (every letter, quotation,
     HR document and sealed copy): the path held to the pad, drawn at x, top
     and scale, clipped to its cell (cell: x, y, w, h; y the cell's foot). */
  function drawSig(PDF, page, path, at, cell) {
    var d = sigPath(path);
    if (!d || !page) return false;
    var clipOn = PDF && PDF.pushGraphicsState && PDF.rectangle && PDF.clip && PDF.endPath && PDF.popGraphicsState && cell;
    try {
      if (clipOn) page.pushOperators(PDF.pushGraphicsState(), PDF.rectangle(cell.x, cell.y, cell.w, cell.h), PDF.clip(), PDF.endPath());
      page.drawSvgPath(d, at);
    } catch (e) { /* the cell stays as signed below */ }
    if (clipOn) { try { page.pushOperators(PDF.popGraphicsState()); } catch (e) { /* nothing open */ } }
    return true;
  }

  window.ADspaceSeal = {
    sigPath: sigPath, drawSig: drawSig,
    device: device, sha256: sha256, when: when, panel: panel, stateOf: stateOf, open: open, checksOf: checksOf, checksWord: checksWord,
    finish: finish, LOCK: LOCK, country: country, printable: printable, STEP: STEP, VIA: VIA, pad: pad
  };
})();

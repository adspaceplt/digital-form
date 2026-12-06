/* Shared equipment by QR sheet (/scan/, 2026-12-05; COMPANY ASSETS release
 * 1b, the user approved it that day, docs/rules/assets.md):
 *
 *   /scan/?a={code}      one item, read by the phone's own camera app: its
 *                        card and one press, Take out where it is in, Return
 *                        where it is out (anyone may return; the record names
 *                        who did), then Undo
 *   /scan/?l={location}  All gear here: the area's items as a tick list,
 *                        Take out and Return for the ticked
 *   /scan/               Scan mode: the camera in the page reads each code
 *                        into a list (a tick and a buzz, never twice, × for
 *                        a wrong read), then Take out all or Return all, each
 *                        item stamped with the colleague and the time, then
 *                        Undo; any other portal or short-link code opens its
 *                        page here (asking first over a list in progress),
 *                        and a code of anyone else's is said, never opened
 *
 * Behind the sign-in gate (js/gate.js): the page reads the console's own
 * session and asks `scan_read`, which answers any active colleague; the
 * link grants nothing. Nothing is drawn of the page's work before the
 * database lets the person in. Every act is the database's (`scan_take`,
 * `scan_return`, `scan_undo`); the page never decides an item's state.
 */
(function () {
  'use strict';
  var A = window.ADspaceAPI, W = window.ADspaceWords, C = window.ADspaceClock;
  var db = A && A.client;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return W.esc(s); };
  var G = function (n) { return window.ADspaceIcons ? window.ADspaceIcons.glyph(n) : ''; };
  /* The page's name on every cover, and nothing it does (js/gate.js). */
  var TITLE = 'Scan';
  /* The QR reader where the browser has none of its own (Safari): fetched
     only when Scan mode starts, pinned by its hash (tests/sql.js). */
  var JSQR = ['jsQR', 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js', 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx'];

  var q = new URLSearchParams(location.search);
  var st = {
    code: (q.get('a') || '').trim(), area: (q.get('l') || '').trim(),
    mode: null, rows: [], picked: {}, me: '', started: false, busy: false, asking: false
  };
  st.mode = st.code ? 'one' : st.area ? 'area' : 'scan';

  var SAID = {
    'not-found': 'This code is not recognised.',
    nothing: 'Choose an item.',
    'too-many': 'Choose up to 100 items at a time.',
    'moved-on': 'This can no longer be undone.',
    failed: 'Not saved. Please try again.'
  };
  var WHY = {
    'not-shared': 'is not shared equipment.', assigned: 'is assigned to a colleague.',
    out: 'is already out.', yours: 'is already out to you.', 'in': 'is not out.', away: 'is in repair or no longer in use.'
  };

  var APP = [
    '<div id="app" hidden>',
    '  <div class="viewhead scan-head">',
    '    <span class="headmark"><h2 id="scanTitle"></h2></span>',
    '    <a class="btn btn-sm" id="scanMore" href="/scan/" hidden>' + G('camera') + 'Scan codes</a>',
    '  </div>',
    '  <p class="scan-sub" id="scanSub"></p>',
    '  <section class="panel scan-cam" id="scanCam" hidden>',
    '    <div class="scan-view"><video id="scanVideo" playsinline muted autoplay></video><span class="scan-aim" aria-hidden="true"></span></div>',
    '    <div class="scan-camfoot"><div class="msg" id="camMsg" role="status"></div>',
    '      <button class="btn btn-sm" id="camStart" type="button" hidden>' + G('camera') + 'Turn on camera</button></div>',
    '  </section>',
    '  <div id="scanBody" aria-live="polite"></div>',
    '  <div class="scan-acts" id="scanActs" hidden></div>',
    '  <div class="undobar" id="scanUndo" hidden></div>',
    '  <div class="msg" id="scanMsg" role="status"></div>',
    '</div>'
  ].join('\n');

  function msg(id, text, tone) { var m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function cover(text) {
    $('scanLoad').hidden = true; if ($('app')) $('app').hidden = true; $('stateBox').hidden = false;
    $('stateTitle').textContent = TITLE; $('stateText').textContent = text;
  }
  function rpc(fn, args) {
    if (!db) return Promise.resolve({ error: 'needs-update' });
    return db.rpc(fn, args || {}).then(function (r) {
      if (r.error) return { error: /function|schema cache/i.test(r.error.message || '') ? 'needs-update' : 'failed' };
      return r.data || {};
    }).catch(function () { return { error: 'failed' }; });
  }
  function said(code) { return code === 'needs-update' ? W.line.notYet : SAID[code] || SAID.failed; }
  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    document.querySelector('main').insertAdjacentHTML('beforeend', APP);
    $('camStart').addEventListener('click', function () { camOn(); });
  }
  function show() {
    mount();
    if (!st.started) { st.started = true; $('scanLoad').hidden = true; $('stateBox').hidden = true; $('app').hidden = false; }
  }

  /* When an item went out, in words: Today, 10:12am or 4 Dec, 10:12am. */
  function when(v) {
    var d = C.date(v), t = C.date(C.today());
    return (d === t ? 'Today' : d) + ', ' + C.clock(v);
  }
  /* An item's state: its dot and its words (DESIGN.md §2). */
  function stateOf(r) {
    if (r.state === 'out' && r.loan) {
      var who = r.loan.mine ? 'you' : r.loan.name;
      return [r.loan.late ? 'is-danger' : 'is-ok', (r.loan.late ? 'Overdue · with ' : 'With ') + who];
    }
    if (r.state === 'in') return ['is-off', 'Available'];
    if (r.state === 'assigned') return ['is-off', 'Assigned'];
    if (r.state === 'away') return ['is-off', 'Not available'];
    return ['is-off', 'Not shared equipment'];
  }
  function chip(r) { var s = stateOf(r); return '<span class="chip-state ' + s[0] + '">' + esc(s[1]) + '</span>'; }
  function meta(r) { return [r.ref, r.type, r.location].filter(Boolean).join(' · '); }
  function merge(list) {
    (list || []).forEach(function (n) {
      st.rows = st.rows.map(function (r) { return r.id === n.id ? n : r; });
    });
  }

  // ---- One code -----------------------------------------------------------------
  function paintOne() {
    var r = st.rows[0];
    $('scanTitle').textContent = r.name;
    $('scanSub').textContent = meta(r);
    $('scanMore').hidden = false;
    var act = r.state === 'in' ? ['take', 'Take out'] : r.state === 'out' ? ['return', 'Return item'] : null;
    var since = r.state === 'out' && r.loan ? 'Taken out ' + when(r.loan.out_at) : '';
    $('scanBody').innerHTML = '<section class="panel scan-one">' +
      '<div class="scan-onestate">' + chip(r) + (since ? '<small>' + esc(since) + '</small>' : '') + '</div>' +
      (act ? '<button class="btn btn-primary scan-go" id="scanGo" type="button" data-go="' + act[0] + '">' + esc(act[1]) + '</button>' : '') +
      '</section>';
    if (act) $('scanGo').addEventListener('click', function () { goOne(act[0], this); });
  }
  function goOne(kind, btn) {
    if (st.busy) return;
    var r = st.rows[0];
    st.busy = true; btn.disabled = true; msg('scanMsg', '');
    rpc(kind === 'take' ? 'scan_take' : 'scan_return', { p_ids: [r.id] }).then(function (d) {
      st.busy = false; btn.disabled = false;
      if (d.error) { msg('scanMsg', said(d.error)); return; }
      var done = (kind === 'take' ? d.taken : d.returned) || [];
      merge(done); merge(d.skipped);
      paintOne();
      if (!done.length) { skippedSay(d.skipped); return; }
      undoBar(kind === 'take' ? 'Taken out.' : 'Returned.', kind, [r.id]);
      buzz();
    });
  }

  // ---- A list: Scan mode, or an area's items ---------------------------------------
  function eligible(kind, list) {
    return list.filter(function (r) { return kind === 'take' ? r.state === 'in' : r.state === 'out'; });
  }
  function chosen() {
    return st.mode === 'area' ? st.rows.filter(function (r) { return st.picked[r.id]; }) : st.rows;
  }
  function paintList() {
    var area = st.mode === 'area';
    if (area) {
      $('scanTitle').textContent = st.areaName || st.area;
      $('scanSub').textContent = st.rows.length + (st.rows.length === 1 ? ' item' : ' items');
    } else {
      $('scanTitle').textContent = 'Scan codes';
      $('scanSub').textContent = st.rows.length ? st.rows.length + (st.rows.length === 1 ? ' item scanned' : ' items scanned') : '';
    }
    var body = $('scanBody');
    if (!st.rows.length) {
      body.innerHTML = area ? '' : '<section class="panel scan-list"><p class="emptyline">No codes scanned.</p></section>';
    } else {
      var n = chosen().length, all = area && n === st.rows.length;
      body.innerHTML = '<section class="panel scan-list">' +
        (area ? '<label class="scan-row scan-allrow"><input type="checkbox" id="scanAll"' + (all ? ' checked' : '') + '>' +
          '<span class="scan-name"><b>' + esc(n ? n + ' selected' : 'Select all') + '</b></span></label>' : '') +
        st.rows.map(function (r) {
          var cells = '<span class="scan-name"><b>' + esc(r.name) + '</b><small>' + esc(r.ref) +
            (r.state === 'out' && r.loan ? ' · ' + esc(when(r.loan.out_at)) : '') + '</small></span>' + chip(r);
          if (area) {
            return '<label class="scan-row"><input type="checkbox" value="' + esc(r.id) + '"' + (st.picked[r.id] ? ' checked' : '') +
              ' aria-label="Select ' + esc(r.name) + '">' + cells + '</label>';
          }
          return '<div class="scan-row">' + cells + '<button class="iconbtn" type="button" data-x="' + esc(r.id) +
            '" aria-label="Remove ' + esc(r.name) + '" title="Remove">' + G('x') + '</button></div>';
        }).join('') + '</section>';
    }
    Array.prototype.forEach.call(body.querySelectorAll('input[value]'), function (c) {
      c.addEventListener('change', function () { if (c.checked) st.picked[c.value] = true; else delete st.picked[c.value]; paintList(); });
    });
    if ($('scanAll')) $('scanAll').addEventListener('change', function () {
      var on = this.checked; st.picked = {};
      if (on) st.rows.forEach(function (r) { st.picked[r.id] = true; });
      paintList();
    });
    Array.prototype.forEach.call(body.querySelectorAll('[data-x]'), function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-x');
        st.rows = st.rows.filter(function (r) { return r.id !== id; });
        Object.keys(recent).forEach(function (k) { if (recent[k].id === id) delete recent[k]; });
        paintList();
      });
    });
    paintActs();
  }
  function paintActs() {
    var box = $('scanActs'), list = chosen(), area = st.mode === 'area';
    var take = eligible('take', list).length, back = eligible('return', list).length;
    box.hidden = !take && !back;
    /* A list mixing items in and out says how many each act moves: each
       acts only on the items it applies to (release 2's check of 1b). */
    var whole = function (n) { return n === list.length; }, count = function (words, n) { return words.replace('{n}', n).replace('items', n === 1 ? 'item' : 'items'); };
    box.innerHTML = (take ? '<button class="btn btn-primary" type="button" data-all="take">' + esc(whole(take) ? (area ? 'Take out' : 'Take out all') : count('Take out {n} items', take)) + '</button>' : '') +
      (back ? '<button class="btn" type="button" data-all="return">' + esc(whole(back) ? (area ? 'Return items' : 'Return all') : count('Return {n} items', back)) + '</button>' : '');
    Array.prototype.forEach.call(box.querySelectorAll('[data-all]'), function (b) {
      b.addEventListener('click', function () { goAll(b.getAttribute('data-all'), b); });
    });
  }
  function goAll(kind, btn) {
    if (st.busy) return;
    var ids = eligible(kind, chosen()).map(function (r) { return r.id; });
    if (!ids.length) return;
    st.busy = true; btn.disabled = true; msg('scanMsg', '');
    rpc(kind === 'take' ? 'scan_take' : 'scan_return', { p_ids: ids }).then(function (d) {
      st.busy = false; btn.disabled = false;
      if (d.error) { msg('scanMsg', said(d.error)); return; }
      var done = (kind === 'take' ? d.taken : d.returned) || [];
      merge(done); merge(d.skipped);
      if (st.mode === 'area') st.picked = {};
      paintList();
      skippedSay(d.skipped);
      if (!done.length) return;
      var n = done.length;
      undoBar((n === 1 ? '1 item' : n + ' items') + (kind === 'take' ? ' taken out.' : ' returned.'), kind,
        done.map(function (r) { return r.id; }));
      buzz();
    });
  }
  function skippedSay(list) {
    if (!list || !list.length) return;
    msg('scanMsg', list.map(function (r) { return r.ref + ' ' + (WHY[r.why] || WHY[r.state] || 'was not changed.'); }).join(' '), 'warn');
  }

  // ---- Undo -------------------------------------------------------------------------
  var undoT;
  function undoBar(text, kind, ids) {
    var bar = $('scanUndo');
    bar.hidden = false;
    bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
    bar.querySelector('button').addEventListener('click', function () {
      bar.hidden = true;
      rpc('scan_undo', { p_kind: kind, p_ids: ids }).then(function (d) {
        if (d.error) { msg('scanMsg', said(d.error)); return; }
        msg('scanMsg', '');
        refresh();
      });
    });
    clearTimeout(undoT);
    undoT = setTimeout(function () { bar.hidden = true; }, 8000);
  }
  /* The rows read again (after Undo): one by one in Scan mode. */
  function refresh() {
    if (st.mode === 'one') return rpc('scan_read', { p_code: st.code, p_area: null }).then(function (d) { if (d.rows) { st.rows = d.rows; paintOne(); } });
    if (st.mode === 'area') return rpc('scan_read', { p_code: null, p_area: st.area }).then(function (d) { if (d.rows) { st.rows = d.rows; paintList(); } });
    return Promise.all(st.rows.map(function (r) { return rpc('scan_read', { p_code: r.ref, p_area: null }); })).then(function (all) {
      all.forEach(function (d) { if (d.rows) merge(d.rows); });
      paintList();
    });
  }

  // ---- Scan mode: the camera ----------------------------------------------------------
  /* The portal's own hosts and its short-link hosts (today's and the older
     ones codes were printed on, `link_hosts_more`), from the agency profile
     (js/config.js), never typed, so a new company's copy reads its own; the
     page's own host stands beside the portal's. */
  function hosts() {
    var A = window.ADspaceAgency || {}, low = function (h) { return String(h || '').trim().toLowerCase(); };
    return { portal: [A.portal_domain, location.host].map(low).filter(Boolean),
      link: [A.link_domain].concat(String(A.link_hosts_more || '').split(',')).map(low).filter(Boolean) };
  }
  /* An address, whole: https (or this page's own origin), no space, quote,
     angle bracket, backtick or backslash, no name or password before the
     host. A text that starts with one of our hosts takes https://. */
  function addressOf(t, h) {
    var text = t;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      var bare = h.portal.concat(h.link).some(function (x) { return text.toLowerCase().indexOf(x) === 0 && /^($|[/?#])/.test(text.slice(x.length)); });
      if (!bare) return null;
      text = 'https://' + text;
    }
    if (/[\s"'<>`\\]/.test(text)) return null;
    try {
      var u = new URL(text);
      if (u.username || u.password) return null;
      if (u.protocol !== 'https:' && u.origin !== location.origin) return null;
      return u;
    } catch (e) { return null; }
  }
  /* What a code holds (the user, 2026-12-06: one scanner for every code the
     portal issues):
       { code } / { area }  this page's own ?a= or ?l=, or a bare reference:
                            joins the list
       { open }             any other address on the portal's host or the
                            short-link host (a sealed copy's /verify/ with its
                            Document ID after #d=, a namecard, a quotation, a
                            short link the Worker sends on): opened in this
                            tab, the page there keeping its own sign-in
       { foreign }          anything else: said, never opened. */
  function parse(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    if (/^[A-Za-z]{1,10}-?[0-9]{1,8}$/.test(t)) return { code: t };
    var h = hosts(), u = addressOf(t, h);
    var host = u ? u.host.toLowerCase() : '';
    if (u && h.portal.indexOf(host) >= 0) {
      if (/^\/scan\/?$/.test(u.pathname)) {
        if ((u.searchParams.get('a') || '').trim()) return { code: u.searchParams.get('a').trim() };
        if ((u.searchParams.get('l') || '').trim()) return { area: u.searchParams.get('l').trim() };
      }
      return { open: u.href };
    }
    if (u && h.link.indexOf(host) >= 0) return { open: u.href };
    return { foreign: t };
  }
  var recent = {}, passed = {};
  /* A code held still in view is read again every moment: once a while. */
  function again(key) {
    var now = Date.now();
    if (recent[key] && now - recent[key].at < 2500) return true;
    recent[key] = { at: now, id: null };
    return false;
  }
  /* A code not ours: what it says, and that it is no portal code; no link. */
  function foreign(text) {
    var m = $('camMsg');
    if (!m) return;
    m.className = 'msg warn';
    m.innerHTML = '<span>Not a portal code.</span><small class="scan-odd">' + esc(text.length > 300 ? text.slice(0, 300) + '…' : text) + '</small>';
  }
  /* Another portal page: opened here. A list in progress is asked about
     first, so it is never lost unasked; declined, that code is passed over
     while the list stands. The question's script is fetched only then
     (`#lazyScripts`, js/chrome.js): most visits never ask. */
  function leave(href) {
    var go = function () { camOff(); location.assign(href); };
    var n = st.rows.length;
    if (!n) { go(); return; }
    st.asking = true;
    window.ADspaceChrome.need('confirm').then(function () {
      window.ADspaceConfirm.ask({
        title: 'Open this page?',
        body: (n === 1 ? 'The scanned item' : 'The ' + n + ' scanned items') + ' will be removed.',
        go: 'Open page',
        no: function () { st.asking = false; passed[href] = true; }
      }, function () { st.asking = false; go(); });
    }).catch(function () { st.asking = false; msg('camMsg', 'The page could not be opened. Refresh the page.', 'warn'); });
  }
  /* One read: the item joins the list once; a code read again within a
     moment is the same code still in view. */
  function read(text) {
    if (st.asking) return Promise.resolve();
    var p = parse(text);
    if (!p) return Promise.resolve();
    if (p.foreign) { if (!again('x:' + p.foreign)) foreign(p.foreign); return Promise.resolve(); }
    if (p.open) { if (!passed[p.open] && !again('o:' + p.open)) leave(p.open); return Promise.resolve(); }
    var key = p.code ? 'a:' + p.code.toUpperCase() : 'l:' + p.area.toLowerCase();
    if (again(key)) return Promise.resolve();
    return rpc('scan_read', { p_code: p.code || null, p_area: p.area || null }).then(function (d) {
      if (d.error === 'denied') { camOff(); window.ADspaceGate.refuse(TITLE); return; }
      if (d.error) { msg('camMsg', said(d.error), 'warn'); return; }
      var fresh = (d.rows || []).filter(function (r) {
        return r.shared && !st.rows.some(function (x) { return x.id === r.id; });
      });
      var odd = (d.rows || []).filter(function (r) { return !r.shared; });
      if (p.code && d.rows && d.rows[0]) recent[key].id = d.rows[0].id;
      if (odd.length) msg('camMsg', odd[0].ref + ' ' + WHY['not-shared'], 'warn');
      if (!fresh.length) return;
      if (!odd.length) msg('camMsg', '');
      st.rows = fresh.concat(st.rows);
      paintList();
      buzz();
    });
  }
  /* A short tick and a buzz for each new read (no sound where the browser
     holds it back). */
  var audio = null;
  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate(35); } catch (e) { /* no motor */ }
    try {
      if (!audio) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; audio = new AC(); }
      if (audio.state === 'suspended' && audio.resume) audio.resume();
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.frequency.value = 1320; g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.1);
    } catch (e) { /* no sound */ }
  }
  var cam = { stream: null, timer: 0, detector: null, canvas: null, busy: false };
  function jsqr() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.integrity = JSQR[2]; s.crossOrigin = 'anonymous';
      s.src = JSQR[1];
      s.onload = function () { if (window.jsQR) ok(window.jsQR); else bad(new Error('reader')); };
      s.onerror = function () { s.remove(); bad(new Error('reader')); };
      document.head.appendChild(s);
    });
  }
  function reader() {
    if ('BarcodeDetector' in window) {
      try {
        var d = new window.BarcodeDetector({ formats: ['qr_code'] });
        return Promise.resolve(function (v) { return d.detect(v).then(function (got) { return got && got[0] ? got[0].rawValue : ''; }); });
      } catch (e) { /* this browser's detector reads no QR codes */ }
    }
    return jsqr().then(function (fn) {
      cam.canvas = cam.canvas || document.createElement('canvas');
      return function (v) {
        var w = v.videoWidth, h = v.videoHeight;
        if (!w || !h) return Promise.resolve('');
        var k = Math.min(1, 720 / Math.max(w, h)), cw = Math.round(w * k), ch = Math.round(h * k);
        cam.canvas.width = cw; cam.canvas.height = ch;
        var ctx = cam.canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(v, 0, 0, cw, ch);
        var got = fn(ctx.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: 'dontInvert' });
        return Promise.resolve(got ? got.data : '');
      };
    });
  }
  function camOn() {
    var v = $('scanVideo');
    msg('camMsg', '');
    $('camStart').hidden = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camFail('This browser cannot use the camera here. Scan the code with the phone\'s camera app instead.'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (s) {
      cam.stream = s; v.srcObject = s;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      return reader().then(function (fn) { cam.detect = fn; loop(); });
    }).catch(function (e) {
      camOff();
      camFail(e && /NotAllowed|Permission/i.test(e.name || '') ? 'Camera access is off. Allow it in the browser\'s settings, then try again.'
        : e && e.message === 'reader' ? 'The code reader could not be loaded. Refresh the page.' : 'The camera could not be started. Try again.');
    });
  }
  function camFail(text) { msg('camMsg', text, 'warn'); $('camStart').hidden = false; }
  function loop() {
    clearTimeout(cam.timer);
    if (!cam.stream || document.hidden) return;
    cam.timer = setTimeout(function () {
      var v = $('scanVideo');
      if (cam.busy || !cam.detect || v.readyState < 2) { loop(); return; }
      cam.busy = true;
      cam.detect(v).then(function (text) {
        cam.busy = false;
        if (text) read(text);
        loop();
      }).catch(function () { cam.busy = false; loop(); });
    }, 180);
  }
  function camOff() {
    clearTimeout(cam.timer);
    if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); });
    cam.stream = null;
  }
  document.addEventListener('visibilitychange', function () {
    if (st.mode !== 'scan' || !st.started) return;
    if (document.hidden) camOff(); else if (!cam.stream && $('camStart').hidden) camOn();
  });
  window.addEventListener('pagehide', camOff);

  // ---- Start --------------------------------------------------------------------------
  function load() {
    var args = st.mode === 'one' ? { p_code: st.code, p_area: null } : st.mode === 'area' ? { p_code: null, p_area: st.area } : { p_code: null, p_area: null };
    return rpc('scan_read', args).then(function (d) {
      if (d.error === 'denied') { window.ADspaceGate.refuse(TITLE); return; }
      if (d.error) { cover(d.error === 'needs-update' ? W.line.notYet : d.error === 'not-found' ? SAID['not-found'] : 'The items did not load. Refresh the page.'); return; }
      show();
      st.me = d.me || '';
      st.rows = d.rows || [];
      if (st.mode === 'one') { paintOne(); return; }
      if (st.mode === 'area') { st.areaName = d.area || st.area; paintList(); return; }
      $('scanCam').hidden = false;
      paintList();
      camOn();
    });
  }
  /* The console's own session: signed out, the gate sends the person to
     sign in there and back (js/gate.js). */
  function start() {
    if (!db) { cover(W.line.notYet); return; }
    db.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session) load();
      else window.ADspaceGate.signIn();
    }).catch(function () { cover('The items did not load. Refresh the page.'); });
  }
  /* What the camera does, for a test or a reader of another kind. */
  window.ADspaceScan = { read: read, parse: parse };
  start();
})();

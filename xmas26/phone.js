/* The phone (XMAS2026): a name and an email, then an ornament drawn in a
   round canvas and hung on the tree. The name and email stay in this
   browser, so a reload carries on. Before the party it waits for the tree
   to open; after the tree closes it says so. One send every wait (the
   host's, 10 seconds or more), counted down on the button. Each drawing
   goes up twice as a PNG cut to the ornament's circle on a transparent
   ground: 512 px for downloads, 256 px for the TV. */
(function () {
  var X = window.Xmas;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'xmas2026-';
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(KEY + k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* this visit alone */ } }
  };
  var COLOURS = [['White', '#ffffff'], ['Black', '#111111'], ['Red', '#e8112d'], ['Orange', '#ff7a00'], ['Yellow', '#ffd000'], ['Gold', '#ffc107'], ['Lime', '#7ed321'],
    ['Green', '#0fa958'], ['Teal', '#00b3a6'], ['Sky', '#1ea0ff'], ['Blue', '#2f4bff'], ['Purple', '#8b3dff'], ['Pink', '#ff3fa4'], ['Coral', '#ff6b4a']];
  var GROUNDS = [['White ornament', '#ffffff'], ['Red ornament', '#e8112d'], ['Green ornament', '#0fa958'], ['Blue ornament', '#2f4bff'], ['Gold ornament', '#ffc107']];
  var waitSecs = 10;

  function device() {
    var d = store.get('device');
    if (typeof d === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(d)) return d;
    var b = new Uint8Array(18);
    window.crypto.getRandomValues(b);
    d = btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    store.set('device', d);
    return d;
  }

  /* The garland's lights, the snow drift and the marks. */
  (function () {
    var h = '';
    for (var i = 0; i < 13; i++) {
      var t = i / 12;
      h += '<span class="light" style="left:' + (t * 100).toFixed(2) + '%;top:' + Math.round(4 + 13 * (1 - Math.pow(2 * t - 1, 2))) + 'px;animation-delay:' + (-((i * 0.37) % 2.4)).toFixed(2) + 's"></span>';
    }
    $('phLights').innerHTML = h;
    $('drift').innerHTML = X.DRIFT('driftph');
    Array.prototype.forEach.call(document.querySelectorAll('[data-mark]'), function (el) { el.innerHTML = X.wordmarkImg('ph-logo'); });
  })();

  function show(id) {
    ['scStart', 'scDraw', 'scSent', 'scWait'].forEach(function (s) { $(s).hidden = s !== id; });
    window.scrollTo(0, 0);
    if (id === 'scSent' || id === 'scWait') printLook();
  }

  /* Print my receipt (2026-12-03): printed at the host's desk, never on
     this phone; offered once this phone has a drawing on show and a
     printer is ready. Looked at again every 10 seconds while it waits. */
  var printT = null;
  var PRINT_SAID = {
    'no-printer': 'The printer is not ready. Please try again in a moment.',
    limit: 'You have printed 3 receipts tonight.',
    'no-drawings': 'Hang an ornament first, then print your receipt.'
  };
  function printShow(st, err) {
    var p = st && st.print, can = !!(st && st.printer && st.drawn);
    var line = err ? (PRINT_SAID[err] || 'Not sent. Please try again.')
      : !p ? '' : p.state === 'queued' ? (p.place > 1 ? 'You are number ' + p.place + ' in line. ' : 'Up next. ') + 'Collect it at the host desk.'
      : p.state === 'printing' ? 'Printing now. Collect it at the host desk.'
      : p.state === 'printed' ? 'Printed. Collect it at the host desk.' : '';
    var waits = p && (p.state === 'queued' || p.state === 'printing');
    Array.prototype.forEach.call(document.querySelectorAll('.ph-print'), function (b) {
      b.hidden = err ? err === 'limit' || err === 'no-drawings' : !can || waits;
      b.textContent = p && p.state === 'printed' ? 'Print again' : 'Print my receipt';
      b.disabled = false;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.ph-printmsg'), function (m) { m.textContent = line; });
    clearTimeout(printT);
    if (waits) printT = setTimeout(printLook, 10000);
  }
  function printLook() {
    X.rpc('print_state', { p_device: device() }).then(function (st) { printShow(st); }).catch(function () { /* the button stays as it was */ });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.ph-print'); if (!b) return;
    b.disabled = true;
    X.rpc('print_ask', { p_device: device() }).then(function (r) {
      if (r && r.error) { printShow(null, r.error); return; }
      printShow(r);
    }).catch(function () { printShow(null, 'failed'); });
  });
  /* Before the party, or closed. */
  function waiting(st) {
    var why = st && st.why;
    closing(null);
    if (why === 'revealed') { won(st); show('scWait'); return; }
    $('waitLine').textContent = why === 'not-yet' ? 'The tree opens at ' + X.time(st.party_at) + '.'
      : why === 'paused' ? 'The tree is taking a short break. Please try again in a moment.'
      : why === 'full' ? 'The tree is full. Thank you for drawing with us.'
      : 'The tree is closed. Thank you for drawing with us.';
    show('scWait');
    listen();
    /* The moment it opens, a look of its own. */
    clearTimeout(openT);
    if (why === 'not-yet' && st.party_at) {
      var ms = Date.parse(st.party_at) - (Date.now() + (st.now ? Date.parse(st.now) - Date.now() : 0));
      if (ms > 0 && ms < 864e5) openT = setTimeout(look, ms + Math.random() * 3000);
    }
  }
  var openT = null;

  /* The reveal: the tree stays open through the TV's ten seconds and closes
     at zero (`zero_at`, the server's clock). A phone drawing looks every 20
     seconds for a reveal; from a minute before zero a line counts down, and
     at zero the phone shows the winner with the TV. */
  var zeroAt = null, skew = 0, zeroT = null, starT = null;
  function heardZero(st) {
    if (!st) return;
    if (st.now) skew = Date.parse(st.now) - Date.now();
    /* The moment the tree stops taking drawings: the reveal's zero, or the
       host's Tree closes time, whichever comes first (2026-12-04). */
    var z = st.zero_at ? Date.parse(st.zero_at) : null, c = st.close_at ? Date.parse(st.close_at) : null;
    zeroAt = z && c ? Math.min(z, c) : z || c;
  }
  function closing(text) {
    var el = $('closing');
    el.hidden = !text;
    if (text) el.textContent = text;
  }
  setInterval(function () {
    var drawing = !$('scDraw').hidden || !$('scSent').hidden;
    if (!zeroAt || !drawing) { if (drawing) closing(null); return; }
    var s = Math.ceil((zeroAt - (Date.now() + skew)) / 1000);
    if (s > 60) { closing(null); return; }
    if (s > 0) { closing(s <= 10 ? 'Last chance: ' + s : 'The tree closes in ' + s + ' seconds'); return; }
    closing('The tree is closed');
    if (zeroT) return;
    /* Phones ask a moment apart, so the database is not met all at once. */
    zeroT = setTimeout(function again() {
      X.rpc('state', { p_device: device() }).then(function (st) {
        heardZero(st);
        if (st && (st.winner || (st.why && st.why !== 'revealed'))) { zeroT = null; waiting(st); } else zeroT = setTimeout(again, 1500);
      }).catch(function () { zeroT = setTimeout(again, 2000); });
    }, 300 + Math.random() * 1500);
  }, 1000);
  /* The guest's own news (2026-12-03): their drawing takes the top, or
     loses it. Read with every look; after a send, three quick looks (5, 10
     and 16 seconds), when it most likely comes on. */
  var wasTop = false, newsT = null;
  function news(text, buzz) {
    var el = $('news');
    el.textContent = text; el.hidden = false;
    if (buzz && navigator.vibrate) { try { navigator.vibrate([80, 60, 160]); } catch (e) { /* no buzz */ } }
    clearTimeout(newsT);
    newsT = setTimeout(function () { el.hidden = true; }, 6000);
  }
  function heard(st) {
    heardZero(st);
    if (!st || typeof st.mine_top !== 'boolean') return;
    if (st.mine_top && !wasTop) news('You\u2019re on top of the tree!', true);
    else if (!st.mine_top && wasTop) news('Someone took the top. Draw again to win it back.', false);
    wasTop = st.mine_top;
  }
  function quickLooks() {
    [5000, 10000, 16000].forEach(function (ms) {
      setTimeout(function () { if (!zeroT) X.rpc('state', { p_device: device() }).then(heard).catch(function () { /* the next look */ }); }, ms);
    });
  }
  setInterval(function () {
    if (document.hidden || ($('scDraw').hidden && $('scSent').hidden) || zeroT) return;
    X.rpc('state', { p_device: device() }).then(heard).catch(function () { /* the next look */ });
  }, 20000 + Math.floor(Math.random() * 5000));
  /* The winner, on the closed screen. */
  function won(st) {
    var w = st.winner;
    if (!w) {
      $('waitLine').textContent = 'The tree is closed. The winner is coming up.';
      clearTimeout(starT);
      starT = setTimeout(function () { look(); }, 1500);
      return;
    }
    if (st.mine_won) {
      $('waitTitle').textContent = 'You won!';
      $('waitLine').textContent = 'Your ornament' + (w.no ? ' ' + X.no(w.no) : '') + ' is on top of the tree. Merry Christmas!';
      if (navigator.vibrate) { try { navigator.vibrate([120, 80, 120, 80, 300]); } catch (e) { /* no buzz */ } }
    } else {
      $('waitTitle').textContent = w.name;
      $('waitLine').textContent = 'is on top of the tree' + (w.no ? ' with ornament ' + X.no(w.no) : '') + '. Merry Christmas!';
    }
    $('waitDisc').innerHTML = '<img alt="' + X.esc('The winning drawing by ' + w.name) + '" src="' + X.esc(X.pic(w.thumb)) + '">';
  }

  /* The page's drawings (the garland, the star, Undo and Clear), drawn
     here so the page keeps no copy of a glyph. */
  var DRAW = {
    garland: '<path d="M-4 4 Q195 30 394 4" fill="none" stroke="#d9b76a" stroke-width="1.2" opacity=".7"></path>',
    star: '<path d="M50 12 L59 39 H87 L64 55 L73 84 L50 66 L27 84 L36 55 L13 39 H41 Z" fill="none" stroke="#c9962b" stroke-width="5" stroke-linejoin="round"></path>',
    undo: '<path d="M9 14 4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"></path>',
    clear: '<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M6 6l1 14h10l1-14"></path>'
  };
  Array.prototype.forEach.call(document.querySelectorAll('svg[data-draw]'), function (el) { el.innerHTML = DRAW[el.getAttribute('data-draw')] || ''; });

  /* 1. Name and email. */
  var EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[A-Za-z]{2,}$/;
  $('startForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('nm').value.replace(/\s+/g, ' ').trim(), email = $('em').value.trim();
    $('nm').removeAttribute('aria-invalid'); $('em').removeAttribute('aria-invalid');
    if (!name) { $('nm').setAttribute('aria-invalid', 'true'); $('startErr').textContent = 'Enter your name.'; $('nm').focus(); return; }
    if (!EMAIL.test(email) || email.length > 254) { $('em').setAttribute('aria-invalid', 'true'); $('startErr').textContent = 'Enter a valid email address.'; $('em').focus(); return; }
    $('startErr').textContent = '';
    store.set('me', { name: name, email: email });
    boot();
  });

  /* 2. Draw. Strokes are kept in the pad's own units (0 to 1), so Undo
     draws them again and each picture is made at its own size. */
  var pad = $('pad'), ctx = pad.getContext('2d');
  var strokes = [], cur = null, colour = COLOURS[1][1], size = 12, ground = GROUNDS[0][1];
  var sw = $('swatches');
  sw.innerHTML = COLOURS.map(function (c, i) {
    return '<button type="button" class="x-sw' + (c[1] === '#ffffff' ? ' is-white' : '') + '" data-c="' + c[1] + '" aria-label="' + c[0] + '" aria-pressed="' + (i === 1 ? 'true' : 'false') + '" style="background:' + c[1] + '"></button>';
  }).join('');
  /* The ornament's colour: the circle's ground, saved in both pictures. */
  var gr = $('grounds');
  gr.innerHTML = GROUNDS.map(function (c, i) {
    return '<button type="button" class="x-sw x-ground' + (c[1] === '#ffffff' ? ' is-white' : '') + '" data-g="' + c[1] + '" aria-label="' + c[0] + '" aria-pressed="' + (i ? 'false' : 'true') + '" style="background:' + c[1] + '"></button>';
  }).join('');
  gr.addEventListener('click', function (e) {
    var b = e.target.closest('.x-sw'); if (!b) return;
    ground = b.getAttribute('data-g');
    Array.prototype.forEach.call(gr.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    redraw();
  });
  sw.addEventListener('click', function (e) {
    var b = e.target.closest('.x-sw'); if (!b) return;
    colour = b.getAttribute('data-c');
    Array.prototype.forEach.call(sw.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
  });
  $('sizes').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    size = +b.getAttribute('data-size');
    Array.prototype.forEach.call(this.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
  });
  function paint(c, px, list) {
    c.save();
    c.beginPath(); c.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2); c.closePath();
    c.fillStyle = ground; c.fill(); c.clip();
    c.lineCap = 'round'; c.lineJoin = 'round';
    list.forEach(function (s) {
      c.strokeStyle = s.c; c.fillStyle = s.c; c.lineWidth = s.w * px;
      if (s.p.length === 1) { c.beginPath(); c.arc(s.p[0][0] * px, s.p[0][1] * px, s.w * px / 2, 0, Math.PI * 2); c.fill(); return; }
      c.beginPath(); c.moveTo(s.p[0][0] * px, s.p[0][1] * px);
      for (var i = 1; i < s.p.length; i++) c.lineTo(s.p[i][0] * px, s.p[i][1] * px);
      c.stroke();
    });
    c.restore();
  }
  function redraw() { ctx.clearRect(0, 0, pad.width, pad.height); paint(ctx, pad.width, strokes); }
  function at(e) { var r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
  pad.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    cur = { c: colour, w: size / pad.getBoundingClientRect().width, p: [at(e)] };
    strokes.push(cur); redraw();
  });
  pad.addEventListener('pointermove', function (e) {
    if (!cur) return;
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    evs.forEach(function (x) { cur.p.push(at(x)); });
    redraw();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) { pad.addEventListener(t, function () { cur = null; }); });
  $('undo').addEventListener('click', function () { strokes.pop(); redraw(); });
  $('clear').addEventListener('click', function () { strokes = []; redraw(); });

  function who() { $('who').textContent = 'Drawing as ' + ((store.get('me') || {}).name || ''); }
  function toDraw() { who(); $('drawErr').textContent = ''; redraw(); show('scDraw'); }

  /* The drawing as a PNG at a size: the ornament's circle, clear around it.
     Every pixel is written as the nearest of clear, the five grounds and
     the fourteen pens, an 8-bit indexed PNG (a dense drawing a fraction of
     the browser's own); a browser without CompressionStream sends its own. */
  var PALETTE = [[0, 0, 0]].concat(GROUNDS.concat(COLOURS).map(function (c) { return c[1]; })
    .filter(function (h, i, a) { return a.indexOf(h) === i; })
    .map(function (c) { var h = parseInt(c.slice(1), 16); return [h >> 16, (h >> 8) & 255, h & 255]; }));
  var CRC = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function chunk(type, data) {
    var out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer), c = 0xffffffff, i;
    dv.setUint32(0, data.length);
    for (i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    for (i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
    dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
    return out;
  }
  function indexedPng(c, px) {
    var rgba = c.getContext('2d').getImageData(0, 0, px, px).data, memo = {}, row = px;
    var raw = new Uint8Array((row + 1) * px), prev = new Uint8Array(row), cur = new Uint8Array(row);
    var nearest = function (r, g, b) {
      var key = (r << 16) | (g << 8) | b, hit = memo[key];
      if (hit !== undefined) return hit;
      var best = 1, bd = 1e9;
      for (var i = 1; i < PALETTE.length; i++) {
        var p = PALETTE[i], d = (p[0] - r) * (p[0] - r) + (p[1] - g) * (p[1] - g) + (p[2] - b) * (p[2] - b);
        if (d < bd) { bd = d; best = i; }
      }
      return (memo[key] = best);
    };
    for (var y = 0; y < px; y++) {
      cur.fill(0);
      for (var x = 0; x < px; x++) {
        var o = (y * px + x) * 4, v = rgba[o + 3] < 128 ? 0 : nearest(rgba[o], rgba[o + 1], rgba[o + 2]);
        cur[x] = v;
      }
      /* Each row's filter: none, sub or up, whichever leaves smaller bytes. */
      var none = 0, sub = 0, up = 0, j, k;
      for (j = 0; j < row; j++) {
        none += cur[j] < 128 ? cur[j] : 256 - cur[j];
        k = (cur[j] - (j ? cur[j - 1] : 0)) & 255; sub += k < 128 ? k : 256 - k;
        k = (cur[j] - prev[j]) & 255; up += k < 128 ? k : 256 - k;
      }
      var at = y * (row + 1);
      if (sub <= up && sub < none) { raw[at] = 1; for (j = 0; j < row; j++) raw[at + 1 + j] = (cur[j] - (j ? cur[j - 1] : 0)) & 255; }
      else if (up < none) { raw[at] = 2; for (j = 0; j < row; j++) raw[at + 1 + j] = (cur[j] - prev[j]) & 255; }
      else { raw[at] = 0; raw.set(cur, at + 1); }
      prev.set(cur);
    }
    var head = new Uint8Array(13), hv = new DataView(head.buffer);
    hv.setUint32(0, px); hv.setUint32(4, px); head[8] = 8; head[9] = 3;
    var plte = new Uint8Array(PALETTE.length * 3);
    PALETTE.forEach(function (p, i) { plte.set(p, i * 3); });
    return new Response(new Blob([raw]).stream().pipeThrough(new window.CompressionStream('deflate'))).arrayBuffer().then(function (z) {
      return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', plte),
        chunk('tRNS', new Uint8Array([0])), chunk('IDAT', new Uint8Array(z)), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
    });
  }
  function picture(px) {
    var c = document.createElement('canvas'); c.width = c.height = px;
    paint(c.getContext('2d'), px, strokes);
    var own = function () { return new Promise(function (ok) { c.toBlob(function (b) { ok(b); }, 'image/png'); }); };
    if (!window.CompressionStream) return own();
    try { return indexedPng(c, px).catch(own); } catch (e) { return own(); }
  }
  function upload(path, b) {
    return fetch(X.url + '/storage/v1/object/' + X.bucket + '/' + path, {
      method: 'POST',
      headers: { apikey: X.key, Authorization: 'Bearer ' + X.key, 'Content-Type': b.type, 'x-upsert': 'false', 'cache-control': '31536000' },
      body: b
    }).then(function (u) { if (!u.ok) throw new Error('upload ' + u.status); });
  }
  var wait = null;
  function label(left) { return left > 0 ? 'Ready in ' + left + ' s' : 'Hang it on the tree'; }
  function holdFor(sec) {
    var b = $('hang'), until = Date.now() + sec * 1000;
    clearInterval(wait);
    b.disabled = true;
    var tick = function () {
      var left = Math.ceil((until - Date.now()) / 1000);
      b.style.setProperty('--ready', Math.max(0, Math.min(1, 1 - left / sec)));
      if (left <= 0) { clearInterval(wait); b.disabled = false; b.classList.remove('is-waiting'); b.textContent = label(0); return; }
      b.classList.add('is-waiting');
      b.textContent = label(left);
    };
    tick();
    wait = setInterval(tick, 250);
  }
  $('hang').addEventListener('click', function () {
    var b = this;
    if (b.disabled) return;
    if (!strokes.length) { $('drawErr').textContent = 'Draw something first.'; return; }
    var since = Date.now() - +(store.get('last') || 0);
    if (since < waitSecs * 1000) { holdFor(Math.ceil((waitSecs * 1000 - since) / 1000)); return; }
    var me = store.get('me') || {};
    if (!me.name || !me.email) { show('scStart'); return; }
    $('drawErr').textContent = '';
    b.disabled = true; b.textContent = 'Hanging…';
    var id, full, thumb;
    Promise.all([picture(512), picture(256)]).then(function (p) {
      full = p[0]; thumb = p[1];
      return X.rpc('hang', { p_device: device(), p_name: me.name, p_email: me.email });
    }).then(function (r) {
      if (r && r.error) throw r;
      id = r.id;
      if (r.wait) waitSecs = r.wait;
      return Promise.all([upload('d/' + id + '.png', full), upload('t/' + id + '.png', thumb)]);
    }).then(function () {
      return X.rpc('done', { p_device: device(), p_id: id });
    }).then(function (r) {
      if (r && r.error) throw r;
      store.set('last', Date.now());
      b.textContent = label(0);
      b.disabled = false;
      $('sentImg').src = URL.createObjectURL(full);
      $('sentTitle').textContent = r.held ? 'Sent' : 'On the tree';
      $('sentLine').textContent = r.held ? 'Waiting for the host to approve it.' : 'Your ' + X.ordinal(r.mine) + ' ornament tonight';
      if (!r.held) quickLooks();
      $('sentNo').textContent = r.no ? 'Ornament ' + X.no(r.no) : '';
      strokes = [];
      show('scSent');
    }).catch(function (e) {
      b.textContent = label(0); b.disabled = false;
      var code = e && e.error;
      if (code === 'closed') return waiting(e);
      if (code === 'too-soon' || code === 'too-many') { holdFor(e.wait || waitSecs); return; }
      if (code === 'bad-email' || code === 'no-name' || code === 'too-long') { show('scStart'); $('startErr').textContent = code === 'bad-email' ? 'Enter a valid email address.' : 'Enter your name.'; return; }
      $('drawErr').textContent = 'Not sent. Please try again.';
    });
  });
  $('again').addEventListener('click', function () {
    toDraw();
    var since = Date.now() - +(store.get('last') || 0);
    if (since < waitSecs * 1000) holdFor(Math.ceil((waitSecs * 1000 - since) / 1000));
  });

  /* Where this phone left off: the name and email first, then the tree if
     it is open, else when it opens. */
  var lastState = null;
  function boot() {
    var me = store.get('me');
    if (!(me && me.name && me.email)) { show('scStart'); return Promise.resolve(); }
    $('nm').value = me.name; $('em').value = me.email;
    return X.rpc('state', { p_device: device() }).then(function (st) {
      lastState = st;
      heardZero(st);
      if (st && st.wait) waitSecs = st.wait;
      if (!st || !st.open) waiting(st); else toDraw();
    }).catch(function () {
      show('scStart');
      $('startErr').textContent = 'Unable to load. Please try again.';
    });
  }
  boot();
  /* While the tree is closed, the phone listens on Realtime for the host
     opening it (a bare socket: no library to load), looks again every 5
     seconds while the socket is down and every 30 while it is up; a phone
     drawing asks nothing until it sends (its send says if the tree has
     closed). The socket closes once the tree is open. */
  function look() {
    if (document.hidden || $('scWait').hidden) return;
    X.rpc('state', { p_device: device() }).then(function (st) {
      if (!st) return;
      if (st.wait) waitSecs = st.wait;
      heardState(st);
    }).catch(function () { /* the next look */ });
  }
  function heardState(st) {
    lastState = st;
    heardZero(st);
    if ($('scWait').hidden) return;
    if (st.open) { hush(); toDraw(); } else waiting(st);
  }
  var sock = null, joined = false, beatT = null, ref = 0;
  function listen() {
    if (sock || !window.WebSocket || !X.url) return;
    try {
      sock = new WebSocket(X.url.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(X.key) + '&vsn=1.0.0');
    } catch (e) { sock = null; return; }
    var send = function (topic, event, payload) { try { sock.send(JSON.stringify({ topic: topic, event: event, payload: payload, ref: String(++ref) })); } catch (e) { /* closed */ } };
    sock.onopen = function () {
      send('realtime:xmas2026-intake', 'phx_join', { config: { broadcast: { self: false }, presence: { key: '' }, postgres_changes: [] } });
      beatT = setInterval(function () { send('phoenix', 'heartbeat', {}); }, 25000);
    };
    sock.onmessage = function (m) {
      var d; try { d = JSON.parse(m.data); } catch (e) { return; }
      if (d.event === 'phx_reply' && d.payload && d.payload.status === 'ok' && d.topic === 'realtime:xmas2026-intake') joined = true;
      if (d.event === 'broadcast' && d.payload && d.payload.event === 'intake' && d.payload.payload) heardState(d.payload.payload);
    };
    sock.onclose = sock.onerror = function () { joined = false; clearInterval(beatT); sock = null; };
  }
  function hush() { clearTimeout(openT); if (sock) { try { sock.close(); } catch (e) { /* gone */ } } sock = null; joined = false; clearInterval(beatT); }
  var lastLook = 0;
  setInterval(function () {
    if ($('scWait').hidden) return;
    if (Date.now() - lastLook >= (joined ? 30000 : 5000)) { lastLook = Date.now(); look(); }
  }, 1000);
})();

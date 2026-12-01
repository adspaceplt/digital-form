/* The phone (CHRISTMAS 2026): a name and an email, then an ornament drawn
   in a round canvas and hung on the tree. The name and email stay in this
   browser, so a reload carries on. One send every five seconds. */
(function () {
  var X = window.Xmas;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'xmas2026-';
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(KEY + k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* this visit alone */ } }
  };
  var COLOURS = [['Black', '#1a1a1a'], ['Red', '#b3261e'], ['Green', '#2f7d4f'], ['Gold', '#c9962b'], ['Blue', '#2a5793'], ['Orange', '#e0662a'], ['Brown', '#6b4a2b']];
  var GAP_MS = 5000;
  var MAX_BYTES = 61440;

  function device() {
    var d = store.get('device');
    if (typeof d === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(d)) return d;
    var b = new Uint8Array(18);
    (window.crypto || window.msCrypto).getRandomValues(b);
    d = btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    store.set('device', d);
    return d;
  }

  /* The lights on the garland across the top. */
  (function () {
    var h = '';
    for (var i = 0; i < 13; i++) {
      var t = i / 12;
      h += '<span class="light" style="left:' + (t * 100).toFixed(2) + '%;top:' + Math.round(4 + 13 * (1 - Math.pow(2 * t - 1, 2))) + 'px;animation-delay:' + (-((i * 0.37) % 2.4)).toFixed(2) + 's"></span>';
    }
    $('phLights').innerHTML = h;
    Array.prototype.forEach.call(document.querySelectorAll('[data-mark]'), function (el) { el.innerHTML = X.wordmarkImg('ph-logo'); });
  })();

  function show(id) {
    ['scStart', 'scDraw', 'scSent', 'scClosed'].forEach(function (s) { $(s).hidden = s !== id; });
    window.scrollTo(0, 0);
  }
  function closed(st) {
    $('closedLine').textContent = st && st.revealed ? 'The tree is closed. Thank you for drawing.' : 'The tree is closed for now.';
    show('scClosed');
  }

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
    toDraw();
  });

  /* 2. Draw. Strokes are kept in the pad's own units (0 to 1), so Undo
     draws them again and the picture is made at any size. */
  var pad = $('pad'), ctx = pad.getContext('2d');
  var strokes = [], cur = null, colour = COLOURS[0][1], size = 7;
  var sw = $('swatches');
  sw.innerHTML = COLOURS.map(function (c, i) {
    return '<button type="button" class="x-sw" data-c="' + c[1] + '" aria-label="' + c[0] + '" aria-pressed="' + (i ? 'false' : 'true') + '" style="background:' + c[1] + '"></button>';
  }).join('');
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
    c.fillStyle = '#fbf6ec'; c.fill(); c.clip();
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
    var w = size / pad.getBoundingClientRect().width;
    cur = { c: colour, w: w, p: [at(e)] };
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

  function who() {
    var me = store.get('me') || {}, n = +(store.get('mine') || 0);
    $('who').textContent = 'Drawing as ' + me.name + (n ? ' · ' + n + ' on the tree' : '');
  }
  function toDraw() { who(); $('drawErr').textContent = ''; redraw(); show('scDraw'); }

  /* The picture: round, cream, at most about 60 KB. */
  function picture() {
    var sizes = [400, 320, 256];
    return new Promise(function (ok, bad) {
      (function next(i) {
        var c = document.createElement('canvas'); c.width = c.height = sizes[i];
        paint(c.getContext('2d'), sizes[i], strokes);
        c.toBlob(function (b) {
          if (!b) return bad(new Error('no picture'));
          if (b.size <= MAX_BYTES || i === sizes.length - 1) ok(b); else next(i + 1);
        }, 'image/png');
      })(0);
    });
  }
  var wait = null;
  function holdFor(sec) {
    var b = $('hang'), left = sec;
    clearInterval(wait);
    b.disabled = true;
    (function tickDown() {
      if (left <= 0) { clearInterval(wait); b.disabled = false; b.textContent = 'Hang on the tree'; return; }
      b.textContent = 'Hang on the tree (' + left + ')';
      left--;
    })();
    wait = setInterval(function () { if (left <= 0) { clearInterval(wait); b.disabled = false; b.textContent = 'Hang on the tree'; } else { b.textContent = 'Hang on the tree (' + left + ')'; left--; } }, 1000);
  }
  $('hang').addEventListener('click', function () {
    var b = this;
    if (b.disabled) return;
    if (!strokes.length) { $('drawErr').textContent = 'Draw something first.'; return; }
    var last = +(store.get('last') || 0), since = Date.now() - last;
    if (since < GAP_MS) { holdFor(Math.ceil((GAP_MS - since) / 1000)); return; }
    var me = store.get('me') || {};
    if (!me.name || !me.email) { show('scStart'); return; }
    $('drawErr').textContent = '';
    b.disabled = true; b.textContent = 'Hanging…';
    var id, blob;
    picture().then(function (p) {
      blob = p;
      return X.rpc('xmas_hang', { p_device: device(), p_name: me.name, p_email: me.email });
    }).then(function (r) {
      if (r && r.error) throw r;
      id = r.id;
      return fetch(X.url + '/storage/v1/object/xmas/' + r.path, {
        method: 'POST',
        headers: { apikey: X.key, Authorization: 'Bearer ' + X.key, 'Content-Type': 'image/png', 'x-upsert': 'false', 'cache-control': '31536000' },
        body: blob
      }).then(function (u) { if (!u.ok) throw new Error('upload ' + u.status); });
    }).then(function () {
      return X.rpc('xmas_done', { p_device: device(), p_id: id });
    }).then(function (r) {
      if (r && r.error) throw r;
      store.set('last', Date.now());
      store.set('mine', r.mine);
      b.textContent = 'Hang on the tree';
      b.disabled = false;
      $('sentImg').src = URL.createObjectURL(blob);
      $('sentLine').textContent = 'Ornament ' + r.mine + ' of yours tonight';
      strokes = [];
      show('scSent');
    }).catch(function (e) {
      b.textContent = 'Hang on the tree'; b.disabled = false;
      var code = e && e.error;
      if (code === 'closed') return boot();
      if (code === 'too-soon' || code === 'too-many') { store.set('last', Date.now()); holdFor(e.wait || 5); return; }
      if (code === 'bad-email' || code === 'no-name' || code === 'too-long') { show('scStart'); $('startErr').textContent = code === 'bad-email' ? 'Enter a valid email address.' : 'Enter your name.'; return; }
      $('drawErr').textContent = 'Not sent. Please try again.';
    });
  });
  $('again').addEventListener('click', toDraw);

  /* A thank-you note's zip link: sent on to its file. */
  var zipAsked = new URLSearchParams(location.search).get('zip');
  if (zipAsked && /^z\/[0-9a-f-]{36}\.zip$/.test(zipAsked)) { location.replace(X.url + '/storage/v1/object/public/xmas-zips/' + zipAsked); return; }

  /* Open or closed, then where this phone left off. */
  function boot() {
    X.rpc('xmas_state').then(function (st) {
      if (!st || !st.open) return closed(st);
      var me = store.get('me');
      if (me && me.name && me.email) { $('nm').value = me.name; $('em').value = me.email; toDraw(); }
      else show('scStart');
    }).catch(function () {
      show('scStart');
      $('startErr').textContent = 'Unable to load. Please try again.';
    });
  }
  boot();
  /* The host may close or open the tree while this page stays open. */
  setInterval(function () {
    if (document.hidden) return;
    X.rpc('xmas_state').then(function (st) {
      if (!st) return;
      if (!st.open && $('scClosed').hidden) closed(st);
      else if (st.open && !$('scClosed').hidden) boot();
    }).catch(function () { /* the next look */ });
  }, 20000);
})();

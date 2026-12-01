/* The phone (XMAS2026): a name and an email, then an ornament drawn in a
   round canvas and hung on the tree. The name and email stay in this
   browser, so a reload carries on. Before the party it waits for the tree
   to open; after the tree closes it says so. One send every five seconds.
   Each drawing goes up twice: 512 px (WebP where the browser makes one,
   else PNG; under 40 KB) and a 160 px thumbnail (under 8 KB). */
(function () {
  var X = window.Xmas;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'xmas2026-';
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(KEY + k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* this visit alone */ } }
  };
  var COLOURS = [['Black', '#1a1a1a'], ['Red', '#b3261e'], ['Green', '#2f7d4f'], ['Gold', '#c9962b'], ['Blue', '#2a5793'], ['Orange', '#e0662a'], ['Brown', '#6b4a2b']];
  var GAP_MS = 5000, FULL_MAX = 40960, THUMB_MAX = 8192;

  /* A thank-you receipt's zip link: sent on to its file. */
  var zipAsked = new URLSearchParams(location.search).get('zip');
  if (zipAsked && /^z\/[0-9a-f-]{36}\.zip$/.test(zipAsked)) { location.replace(X.pic(zipAsked)); return; }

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
  }
  /* Before the party, or closed. */
  function waiting(st) {
    var why = st && st.why;
    $('waitLine').textContent = why === 'not-yet' ? 'The tree opens at ' + X.time(st.party_at) + '.'
      : why === 'paused' ? 'The tree is paused. Please try again in a few minutes.'
      : 'The tree is closed. Thank you for drawing with us.';
    show('scWait');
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
    boot();
  });

  /* 2. Draw. Strokes are kept in the pad's own units (0 to 1), so Undo
     draws them again and each picture is made at its own size. */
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

  /* A picture of the drawing at a size, under a weight: WebP where the
     browser makes it, else PNG, smaller until it fits. */
  function blob(px, type, q) {
    return new Promise(function (ok) {
      var c = document.createElement('canvas'); c.width = c.height = px;
      paint(c.getContext('2d'), px, strokes);
      c.toBlob(function (b) { ok(b); }, type, q);
    });
  }
  function picture(sizes, max, only) {
    var tries = [];
    if (only !== 'image/png') sizes.forEach(function (px) { [0.85, 0.7, 0.55].forEach(function (q) { tries.push(['image/webp', px, q]); }); });
    if (only !== 'image/webp') sizes.forEach(function (px) { tries.push(['image/png', px]); });
    return (function next(i) {
      var t = tries[i];
      return blob(t[1], t[0], t[2]).then(function (b) {
        var webp = b && b.type === 'image/webp';
        if (t[0] === 'image/webp' && !webp && !only) return next(sizes.length * 3);
        if (b && (b.size <= max || i === tries.length - 1)) return { b: b, ext: webp ? 'webp' : 'png' };
        return next(i + 1);
      });
    })(0);
  }
  function upload(path, b) {
    return fetch(X.url + '/storage/v1/object/' + X.bucket + '/' + path, {
      method: 'POST',
      headers: { apikey: X.key, Authorization: 'Bearer ' + X.key, 'Content-Type': b.type, 'x-upsert': 'false', 'cache-control': '31536000' },
      body: b
    }).then(function (u) { if (!u.ok) throw new Error('upload ' + u.status); });
  }
  var wait = null;
  function holdFor(sec) {
    var b = $('hang'), left = sec;
    clearInterval(wait);
    b.disabled = true;
    var tick = function () {
      if (left <= 0) { clearInterval(wait); b.disabled = false; b.textContent = 'Hang it on the tree'; return; }
      b.textContent = 'Hang it on the tree (' + left + ')';
      left--;
    };
    tick();
    wait = setInterval(tick, 1000);
  }
  $('hang').addEventListener('click', function () {
    var b = this;
    if (b.disabled) return;
    if (!strokes.length) { $('drawErr').textContent = 'Draw something first.'; return; }
    var since = Date.now() - +(store.get('last') || 0);
    if (since < GAP_MS) { holdFor(Math.ceil((GAP_MS - since) / 1000)); return; }
    var me = store.get('me') || {};
    if (!me.name || !me.email) { show('scStart'); return; }
    $('drawErr').textContent = '';
    b.disabled = true; b.textContent = 'Hanging…';
    var id, full, thumb;
    picture([512, 448, 384], FULL_MAX).then(function (p) {
      full = p;
      return picture([160, 128], THUMB_MAX, 'image/' + full.ext);
    }).then(function (p) {
      thumb = p;
      return X.rpc('hang', { p_device: device(), p_name: me.name, p_email: me.email });
    }).then(function (r) {
      if (r && r.error) throw r;
      id = r.id;
      return Promise.all([upload('d/' + id + '.' + full.ext, full.b), upload('t/' + id + '.' + full.ext, thumb.b)]);
    }).then(function () {
      return X.rpc('done', { p_device: device(), p_id: id, p_ext: full.ext });
    }).then(function (r) {
      if (r && r.error) throw r;
      store.set('last', Date.now());
      b.textContent = 'Hang it on the tree';
      b.disabled = false;
      $('sentImg').src = URL.createObjectURL(full.b);
      $('sentLine').textContent = 'Your ' + X.ordinal(r.mine) + ' ornament tonight';
      strokes = [];
      show('scSent');
    }).catch(function (e) {
      b.textContent = 'Hang it on the tree'; b.disabled = false;
      var code = e && e.error;
      if (code === 'closed') return waiting(e);
      if (code === 'too-soon' || code === 'too-many') { store.set('last', Date.now()); holdFor(e.wait || 5); return; }
      if (code === 'bad-email' || code === 'no-name' || code === 'too-long') { show('scStart'); $('startErr').textContent = code === 'bad-email' ? 'Enter a valid email address.' : 'Enter your name.'; return; }
      $('drawErr').textContent = 'Not sent. Please try again.';
    });
  });
  $('again').addEventListener('click', toDraw);

  /* Where this phone left off: the name and email first, then the tree if
     it is open, else when it opens. */
  var lastState = null;
  function boot() {
    var me = store.get('me');
    if (!(me && me.name && me.email)) { show('scStart'); return Promise.resolve(); }
    $('nm').value = me.name; $('em').value = me.email;
    return X.rpc('state').then(function (st) {
      lastState = st;
      if (!st || !st.open) waiting(st); else toDraw();
    }).catch(function () {
      show('scStart');
      $('startErr').textContent = 'Unable to load. Please try again.';
    });
  }
  boot();
  /* The host may open or close the tree while this page stays open. */
  setInterval(function () {
    if (document.hidden || !$('scStart').hidden) return;
    X.rpc('state').then(function (st) {
      if (!st) return;
      var shut = !$('scWait').hidden;
      if (!st.open && !shut && $('scSent').hidden) waiting(st);
      else if (!st.open && shut) waiting(st);
      else if (st.open && shut) toDraw();
      lastState = st;
    }).catch(function () { /* the next look */ });
  }, 15000);
})();

/* The Christmas 2026 board's shared half (XMAS2026, 2026-12-01): one event
   folder outside the portal's page machinery (docs/rules/chrome.md). Reads
   the install's own config (js/config.js) for its addresses and the
   agency's name, never a typed copy, and xmas26/config.js for its
   own words. Each page draws its own screen. */
(function () {
  var C = window.ADSPACE_CONFIG || {}, A = window.ADspaceAgency || {}, K = window.XMAS_CONFIG || {};
  var X = {};
  X.url = C.supabaseUrl || '';
  X.key = C.supabaseAnonKey || '';
  X.schema = K.schema || 'xmas2026';
  X.bucket = K.bucket || 'xmas2026';
  X.musicBucket = K.musicBucket || 'xmas2026-music';
  X.titles = K.titles || { countdown: [], live: [] };
  X.agency = A.trading_name || '';
  X.wordmark = A.wordmark_url || '';
  X.zone = A.time_zone || 'Asia/Kuala_Lumpur';
  X.page = (A.portal_domain || location.host) + '/xmas26';
  X.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  X.pic = function (path) { return X.url + '/storage/v1/object/public/' + X.bucket + '/' + path; };
  X.song = function (path) { return X.url + '/storage/v1/object/public/' + X.musicBucket + '/' + path; };
  /* A function of the event's schema, as anon or as a signed-in token. */
  X.rpc = function (fn, args, token) {
    return fetch(X.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: X.key, Authorization: 'Bearer ' + (token || X.key), 'Content-Type': 'application/json',
        'Content-Profile': X.schema, 'Accept-Profile': X.schema },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) throw new Error((d && d.message) || ('HTTP ' + r.status));
        return d;
      });
    });
  };
  X.wordmarkImg = function (cls) {
    return X.wordmark ? '<img class="' + cls + '" src="' + X.esc(X.wordmark) + '" alt="' + X.esc(X.agency) + '">' : '';
  };
  /* A time in Malaysia's clock: 7:00 pm. */
  X.time = function (iso) {
    return new Intl.DateTimeFormat('en-US', { timeZone: X.zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
      .replace(/\s?([AP])M$/i, function (m, a) { return ' ' + a.toLowerCase() + 'm'; });
  };
  X.day = function (iso) { return new Intl.DateTimeFormat('en-GB', { timeZone: X.zone, day: 'numeric', month: 'long' }).format(new Date(iso)); };
  X.ordinal = function (n) {
    var s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  /* A drawing's file name: {agency}-Xmas-2026-{name}-{nn}.png. */
  /* The night's running number, as everyone reads it: #0042. */
  X.no = function (no) { return no ? '#' + String(no).padStart(4, '0') : ''; };
  /* ADspace-Xmas-2026-{name}-{0042}.png: the drawing's number where it has
     one (a test drawing has none: its place in the list, two digits). */
  X.fileName = function (name, n, no) {
    var safe = function (t) { return String(t || '').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-'); };
    return (safe(X.agency) ? safe(X.agency) + '-' : '') + 'Xmas-2026-' + (safe(name) || 'drawing') + '-' + (no ? String(no).padStart(4, '0') : String(n).padStart(2, '0')) + '.png';
  };
  /* A stored (uncompressed) zip of { name, data: Uint8Array }: PNGs are
     compressed already. */
  var CRC = null;
  X.zip = function (files) {
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), sz = f.data.length, x = 0xffffffff;
      for (var i = 0; i < sz; i++) x = CRC[(x ^ f.data[i]) & 0xff] ^ (x >>> 8);
      var crc = (x ^ 0xffffffff) >>> 0;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
      var c2 = new DataView(new ArrayBuffer(46));
      c2.setUint32(0, 0x02014b50, true); c2.setUint16(4, 20, true); c2.setUint16(6, 20, true); c2.setUint16(8, 0x0800, true);
      c2.setUint32(16, crc, true); c2.setUint32(20, sz, true); c2.setUint32(24, sz, true); c2.setUint16(28, nm.length, true); c2.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data); central.push(new Uint8Array(c2.buffer), nm);
      off += 30 + nm.length + sz;
    });
    var cd = central.reduce(function (s2, p) { return s2 + p.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cd, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  };
  X.save = function (blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  };
  /* The snow drift along the foot: two waves, cool white, never translucent. */
  X.DRIFT = function (id) {
    return '<svg class="x-drift" aria-hidden="true" viewBox="0 0 1600 150" preserveAspectRatio="none"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#ffffff"></stop><stop offset="1" stop-color="#f4f7fb"></stop></linearGradient></defs>' +
      '<path d="M0 78 C180 50 360 96 560 72 C780 46 960 98 1180 70 C1360 48 1480 80 1600 64 V150 H0 Z" fill="#e9eef5"></path>' +
      '<path d="M0 104 C220 80 420 120 660 100 C900 80 1080 124 1320 102 C1460 90 1540 104 1600 98 V150 H0 Z" fill="url(#' + id + ')"></path></svg>';
  };
  /* Two-line titles that take turns, about six seconds each. */
  /* Each title about 6 s, however many: its own keyframes, a title's share
     of the loop (in over its first 15 %, out over its last). */
  function rotKeys(n) {
    var name = 'rot' + n;
    if (document.getElementById('kf-' + name)) return name;
    var w = 100 / n, f = function (x) { return Math.round(x * 100) / 100 + '%'; };
    var st = document.createElement('style'); st.id = 'kf-' + name;
    st.textContent = '@keyframes ' + name + ' { 0% { opacity: 0; transform: translateY(10px); } ' + f(w * .15) + ', ' + f(w * .85) + ' { opacity: 1; transform: translateY(0); } ' +
      f(w) + ', 100% { opacity: 0; transform: translateY(-10px); } }';
    document.head.appendChild(st);
    return name;
  }
  X.rotating = function (list) {
    var n = list.length || 1, period = n * 6, name = rotKeys(n);
    return list.map(function (t, i) {
      return '<span class="x-rot" style="animation-name:' + name + ';animation-duration:' + period + 's;animation-delay:' + (i * 6) + 's">' + X.esc(t[0]) + '<br>' + X.esc(t[1]) + '</span>';
    }).join('');
  };

  /* The tree (the design's 1600 by 900 board): the top place under the
     star, then rows of 2, 3, 3, 4 and 5, each on its garland. */
  X.CX = 494;
  X.ROWS = [{ y: 232, n: 2, s: 60 }, { y: 344, n: 3, s: 68 }, { y: 456, n: 3, s: 74 }, { y: 572, n: 4, s: 80 }, { y: 692, n: 5, s: 84 }];
  function pt(x1, y, cx, cy, x2, t) { var u = 1 - t; return { x: u * u * x1 + 2 * u * t * cx + t * t * x2, y: u * u * y + 2 * u * t * cy + t * t * y }; }
  X.tree = function () {
    var slots = [{ left: X.CX - 39, top: 84, size: 78, hook: 6, cap: 14 }], tiers = [], lights = [];
    var warm = ['#ffd98a', '#fff1c9', '#ffc26b'];
    X.ROWS.forEach(function (r, ri) {
      var hw = 110 + (r.y - 232) * 0.62, x1 = X.CX - hw, x2 = X.CX + hw, cy = r.y + 2 * hw * 0.16;
      tiers.push('M' + x1 + ' ' + r.y + ' Q' + X.CX + ' ' + cy + ' ' + x2 + ' ' + r.y);
      var nl = Math.round(hw / 16);
      for (var i = 0; i <= nl; i++) {
        var q = pt(x1, r.y, X.CX, cy, x2, i / nl);
        lights.push({ x: q.x, y: q.y, c: warm[(i + ri) % 3], d: 2.2 + ((i * 7 + ri) % 5) * 0.5, delay: ((i * 13 + ri * 5) % 20) / 10 });
      }
      for (var j = 0; j < r.n; j++) {
        var b = pt(x1, r.y, X.CX, cy, x2, (j + 1) / (r.n + 1));
        slots.push({ left: Math.round(b.x - r.s / 2), top: Math.round(b.y), size: r.s, hook: 10 + (j % 2) * 8, cap: Math.round(r.s * 0.18) });
      }
    });
    return { slots: slots, tiers: tiers, lights: lights };
  };
  X.STAR = '<path d="M50 6 L61 38 H95 L68 58 L78 92 L50 72 L22 92 L32 58 L5 38 H39 Z" fill="url(#gstar)" stroke="#fff3d1" stroke-width="2" stroke-linejoin="round"></path>';
  X.STARDEF = '<defs><linearGradient id="gstar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"></stop><stop offset=".45" stop-color="#e6c46e"></stop><stop offset="1" stop-color="#a8792a"></stop></linearGradient></defs>';
  X.SPARK = '<path d="M10 0 C11 7 13 9 20 10 C13 11 11 13 10 20 C9 13 7 11 0 10 C7 9 9 7 10 0 Z" fill="#fff3c4"></path>';

  /* Snow and twinkling lights on one canvas over the whole screen, drawn in
     the board's own units (`map` gives the board's place on the screen).
     Three depths of flakes that sway as they fall; a frame slower than
     20 ms drops the rate to 30 a second, and a slower one still takes
     flakes away, never fewer than 60. Over the words' column (`side`, a
     board x) only the small flakes fall, at half strength; none over what
     `hush` returns (board rects: the QR code, which a phone must read). */
  X.sky = function (canvas, opts) {
    var ctx = canvas.getContext('2d'), lights = opts.lights || [], map = opts.map, n = opts.flakes || 130;
    var dpr = Math.min(window.devicePixelRatio || 1, 2), W = 0, H = 0;
    var LAYERS = [{ s: [3, 5], o: 0.45, d: 22, blur: 0 }, { s: [5, 7], o: 0.7, d: 15, blur: 0 }, { s: [9, 11], o: 0.92, d: 9, blur: 1.6 }];
    function sprite(size, blur) {
      var c = document.createElement('canvas'), p = Math.ceil(size + blur * 4);
      c.width = c.height = p * 2;
      var g = c.getContext('2d'), r = g.createRadialGradient(p, p, 0, p, p, size / 2 + blur * 2);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(blur ? 0.45 : 0.8, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.beginPath(); g.arc(p, p, p, 0, Math.PI * 2); g.fill();
      return c;
    }
    function glow(col) {
      var c = document.createElement('canvas'); c.width = c.height = 32;
      var g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      r.addColorStop(0, col); r.addColorStop(0.2, col); r.addColorStop(0.35, col.replace(')', ',.55)').replace('rgb', 'rgba')); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, 32, 32);
      return c;
    }
    var hex = function (h) { return 'rgb(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ')'; };
    var glows = {};
    lights.forEach(function (l) { if (!glows[l.c]) glows[l.c] = glow(hex(l.c)); });
    var flakes = [];
    for (var i = 0; i < 130; i++) {
      var L = LAYERS[i % 3], s = L.s[0] + (i % 3) * (L.s[1] - L.s[0]) / 2;
      flakes.push({ x: (i * 137 + (i * i) % 97) % 1600, s: s, o: L.o, d: L.d + (i % 5), ph: (i * 1.37) % 22, sway: 12 + (i % 9), img: sprite(s, L.blur) });
    }
    function size() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    }
    window.addEventListener('resize', size); size();
    var last = 0, slow = 0, frames = 0, fpsAt = performance.now(), cap = false;
    X.fps = 0;
    var wasOff = false;
    function frame(t) {
      requestAnimationFrame(frame);
      /* Switched off (the host's low-power look): one clear, then nothing. */
      if (opts.off && opts.off()) {
        if (!wasOff) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); wasOff = true; }
        return;
      }
      wasOff = false;
      if (cap && t - last < 31) return;
      var dt = t - last; last = t;
      frames++;
      if (t - fpsAt >= 1000) { X.fps = Math.round(frames * 1000 / (t - fpsAt)); frames = 0; fpsAt = t; }
      if (dt > 20 && dt < 200) slow++; else if (slow > 0) slow -= 0.5;
      if (slow > 30 && !cap) { cap = true; slow = 0; }
      else if (slow > 30 && cap && n > 60) { n = Math.max(60, n - 20); slow = 0; }
      var m = map(), k = m.s * dpr, sec = t / 1000;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(k, 0, 0, k, m.x * dpr, m.y * dpr);
      if (opts.showLights()) {
        for (var j = 0; j < lights.length; j++) {
          var l = lights[j], ph = ((sec + l.delay) % l.d) / l.d, a = 0.25 + 0.75 * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
          var r = 10 * (0.7 + 0.45 * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2)));
          ctx.globalAlpha = a; ctx.drawImage(glows[l.c], l.x - r, l.y - r, r * 2, r * 2);
        }
      }
      var side = opts.side || 1e9;
      for (var f = 0; f < n; f++) {
        var o = flakes[f], p = ((sec + o.ph) % o.d) / o.d, y = -20 + p * 960;
        var x = o.x + Math.sin(p * Math.PI * 4) * o.sway * (f % 2 ? 1 : -1);
        if (x > side && f % 3 === 2) continue;
        ctx.globalAlpha = x > side ? o.o * 0.5 : o.o;
        ctx.drawImage(o.img, x - o.img.width / 2, y - o.img.height / 2);
      }
      ctx.globalAlpha = 1;
      var calm = opts.hush ? opts.hush() : [];
      if (calm.length) {
        ctx.globalCompositeOperation = 'destination-out';
        calm.forEach(function (q) { ctx.fillRect(q.x, q.y, q.w, q.h); });
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) requestAnimationFrame(frame);
  };
  window.Xmas = X;
})();

/* The Christmas 2026 board's shared half (CHRISTMAS 2026, 2026-12-01): one
   event folder outside the portal's page machinery (docs/rules/chrome.md).
   Reads the install's own config (js/config.js) for its addresses and the
   agency's name, never a typed copy. Each page draws its own screen. */
(function () {
  var C = window.ADSPACE_CONFIG || {}, A = window.ADspaceAgency || {};
  var X = {};
  X.url = C.supabaseUrl || '';
  X.key = C.supabaseAnonKey || '';
  X.agency = A.trading_name || '';
  X.wordmark = A.wordmark_url || '';
  X.page = (A.portal_domain || location.host) + '/christmas2026';
  X.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  X.pic = function (path) { return X.url + '/storage/v1/object/public/xmas/' + path; };
  X.song = function (name) { return X.url + '/storage/v1/object/public/xmas-music/' + encodeURIComponent(name).replace(/%2F/g, '/'); };
  /* A function of the database, as anon or as the signed-in token. */
  X.rpc = function (fn, args, token) {
    return fetch(X.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: X.key, Authorization: 'Bearer ' + (token || X.key), 'Content-Type': 'application/json' },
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

  /* The tree (the design's 1600 by 900 board): the top place under the
     star, then rows of 2, 3, 3, 4 and 5, each on its garland. */
  X.CX = 494;
  X.ROWS = [{ y: 232, n: 2, s: 60 }, { y: 344, n: 3, s: 68 }, { y: 456, n: 3, s: 74 }, { y: 572, n: 4, s: 80 }, { y: 692, n: 5, s: 84 }];
  function pt(x1, y, cx, cy, x2, t) { var u = 1 - t; return { x: u * u * x1 + 2 * u * t * cx + t * t * x2, y: u * u * y + 2 * u * t * cy + t * t * y }; }
  X.tree = function () {
    var slots = [{ left: X.CX - 39, top: 84, size: 78, hook: 6, cap: 14, top1: true }], tiers = [], lights = [];
    var warm = ['#ffd98a', '#fff1c9', '#ffc26b'];
    X.ROWS.forEach(function (r, ri) {
      var hw = 110 + (r.y - 232) * 0.62, x1 = X.CX - hw, x2 = X.CX + hw, cy = r.y + 2 * hw * 0.16;
      tiers.push('M' + x1 + ' ' + r.y + ' Q' + X.CX + ' ' + cy + ' ' + x2 + ' ' + r.y);
      var nl = Math.round(hw / 16);
      for (var i = 0; i <= nl; i++) {
        var q = pt(x1, r.y, X.CX, cy, x2, i / nl);
        lights.push({ x: Math.round(q.x), y: Math.round(q.y), c: warm[(i + ri) % 3], d: 2.2 + ((i * 7 + ri) % 5) * 0.5, delay: -(((i * 13 + ri * 5) % 20) / 10) });
      }
      for (var j = 0; j < r.n; j++) {
        var b = pt(x1, r.y, X.CX, cy, x2, (j + 1) / (r.n + 1));
        slots.push({ left: Math.round(b.x - r.s / 2), top: Math.round(b.y), size: r.s, hook: 10 + (j % 2) * 8, cap: Math.round(r.s * 0.18) });
      }
    });
    return { slots: slots, tiers: tiers, lights: lights };
  };
  X.flakes = function (n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      out += '<div class="flake" aria-hidden="true" style="left:' + ((i * 173) % 1600) + 'px;width:' + (2 + (i % 4)) + 'px;height:' + (2 + (i % 4)) +
        'px;opacity:' + (0.25 + (i % 4) * 0.12).toFixed(2) + ';animation-duration:' + (12 + (i % 6) * 3) + 's;animation-delay:' + (-((i * 2.1) % 24)).toFixed(1) + 's"></div>';
    }
    return out;
  };
  X.STAR = '<path d="M50 6 L61 38 H95 L68 58 L78 92 L50 72 L22 92 L32 58 L5 38 H39 Z" fill="url(#gstar)" stroke="#fff3d1" stroke-width="2" stroke-linejoin="round"></path>';
  X.STARDEF = '<defs><linearGradient id="gstar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"></stop><stop offset=".45" stop-color="#e6c46e"></stop><stop offset="1" stop-color="#a8792a"></stop></linearGradient></defs>';
  X.SPARK = '<path d="M10 0 C11 7 13 9 20 10 C13 11 11 13 10 20 C9 13 7 11 0 10 C7 9 9 7 10 0 Z" fill="#fff3c4"></path>';

  /* A stored (uncompressed) zip of { name, data: Uint8Array }: PNGs are
     compressed already. */
  var CRC = null;
  function crc32(b) {
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var x = 0xffffffff;
    for (var i = 0; i < b.length; i++) x = CRC[(x ^ b[i]) & 0xff] ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  }
  X.zip = function (files) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true);
      c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      central.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + sz;
    });
    var cd = central.reduce(function (s, p) { return s + p.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cd, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  };
  X.save = function (blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  };
  window.Xmas = X;
})();

/* The big screen (XMAS2026), run in the TV's own browser: it runs as it
   loads; the remote's first press turns the sound on and goes full screen; before the party a
   countdown, then the tree of drawings and the winner's reveal. The
   database keeps the beat and draws the top and the winner; each change
   reaches the TV on Realtime, so the TV asks nothing a beat (a look every
   20 seconds only while nothing is heard). Every control is the host console's, reaching the
   TV through the database (`cmd`); M, the arrow keys, N and F work too
   where a keyboard is plugged in. */
(function () {
  var X = window.Xmas;
  var $ = function (id) { return document.getElementById(id); };
  var T = X.tree();
  var board = $('board');
  var data = null, offset = 0, scale = 1;

  /* The board scaled to the screen, centred, letterboxed on the red. */
  function fit() {
    scale = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
    board.style.transform = 'scale(' + scale + ')';
  }
  window.addEventListener('resize', fit);
  fit();
  var mapBoard = function () { return { s: scale, x: (window.innerWidth - 1600 * scale) / 2, y: (window.innerHeight - 900 * scale) / 2 }; };

  /* The tree itself (2026-12-03, the user: a realistic 2D tree): five
     tiers of pine, each a dark body under fronds of needles (deep at the
     back, lit at the front, pale tips), shading from the star's side, a
     shadow on the tier below; a trunk; wrapped gifts with a lid, a lit top
     and a shaded side, a satin bow and a soft shadow on the snow; a halo
     behind the star, a warm glow round each light and soft lights far
     behind (2026-12-03, the user: premium). Drawn once, as one still picture, so the TV's work
     each frame stays the snow and the swinging ornaments. */
  /* Soft out-of-focus lights in the tree's column, behind the tree:
     never behind the words or the QR code. */
  function bokeh() {
    var cols = ['#ffc878', '#ff8a7a', '#ffe6b4'], out = '';
    for (var i = 0; i < 22; i++) {
      var r = 10 + (i * 37) % 26, x = 30 + (i * 173) % 930, y = 30 + (i * 97) % 700;
      out += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + cols[i % 3] + '" opacity="' + (0.14 + (i % 4) * 0.05).toFixed(2) + '" filter="url(#soft)"></circle>';
    }
    return out;
  }
  function pine() {
    var cx = X.CX, seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var f = function (n) { return Math.round(n * 10) / 10; };
    var TIERS = [{ top: 58, bot: 300, hw: 150 }, { top: 196, bot: 418, hw: 230 }, { top: 306, bot: 538, hw: 308 }, { top: 420, bot: 662, hw: 388 }, { top: 540, bot: 792, hw: 456 }];
    function body(t, dy, k) {
      var h = t.bot - t.top, w = t.hw * k;
      return 'M' + cx + ' ' + f(t.top + dy) + ' C' + f(cx - w * 0.22) + ' ' + f(t.top + h * 0.38 + dy) + ' ' + f(cx - w * 0.7) + ' ' + f(t.bot - h * 0.2 + dy) + ' ' + f(cx - w) + ' ' + f(t.bot - 8 + dy) +
        ' Q' + cx + ' ' + f(t.bot + 26 + dy) + ' ' + f(cx + w) + ' ' + f(t.bot - 8 + dy) +
        ' C' + f(cx + w * 0.7) + ' ' + f(t.bot - h * 0.2 + dy) + ' ' + f(cx + w * 0.22) + ' ' + f(t.top + h * 0.38 + dy) + ' ' + cx + ' ' + f(t.top + dy) + ' Z';
    }
    /* A frond: a drooping stem from inside the tier out to a tip, needles
       both sides, shorter towards the tip. */
    function frond(x0, y0, x1, y1, len, out) {
      var mx = (x0 + x1) / 2, my = Math.min(y0, y1) - 6, steps = 14;
      out.stem += 'M' + f(x0) + ' ' + f(y0) + 'Q' + f(mx) + ' ' + f(my) + ' ' + f(x1) + ' ' + f(y1);
      for (var i = 1; i <= steps; i++) {
        var u = i / steps, a = 1 - u;
        var px = a * a * x0 + 2 * a * u * mx + u * u * x1, py = a * a * y0 + 2 * a * u * my + u * u * y1;
        var tx = 2 * a * (mx - x0) + 2 * u * (x1 - mx), ty = 2 * a * (my - y0) + 2 * u * (y1 - my), tl = Math.sqrt(tx * tx + ty * ty) || 1;
        tx /= tl; ty /= tl;
        var L = len * (1 - u * 0.5);
        for (var sgn = -1; sgn <= 1; sgn += 2) {
          var nx = tx * 0.72 - sgn * ty * 0.62, ny = ty * 0.72 + sgn * tx * 0.62 + 0.5;
          var seg = 'M' + f(px) + ' ' + f(py) + 'l' + f(nx * L) + ' ' + f(ny * L);
          if (u > 0.6 && sgn > 0) out.tip += seg; else if (sgn < 0) out.lit += seg; else out.mid += seg;
        }
      }
    }
    var svg = '<defs>' +
      '<linearGradient id="pineG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e5a37"></stop><stop offset="1" stop-color="#0a2a1a"></stop></linearGradient>' +
      '<linearGradient id="pineS" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff2c8" stop-opacity=".12"></stop><stop offset=".4" stop-color="#fff2c8" stop-opacity="0"></stop>' +
      '<stop offset=".62" stop-color="#000" stop-opacity="0"></stop><stop offset="1" stop-color="#000" stop-opacity=".34"></stop></linearGradient>' +
      '<radialGradient id="halo"><stop offset="0" stop-color="#ffe3a0" stop-opacity=".55"></stop><stop offset="1" stop-color="#ffe3a0" stop-opacity="0"></stop></radialGradient>' +
      '<radialGradient id="lglow"><stop offset="0" stop-color="#ffe2a0" stop-opacity=".5"></stop><stop offset=".35" stop-color="#ffc878" stop-opacity=".18"></stop><stop offset="1" stop-color="#ffc878" stop-opacity="0"></stop></radialGradient>' +
      '<filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"></feGaussianBlur></filter>' +
      '<radialGradient id="gshadow"><stop offset="0" stop-color="#2a3442" stop-opacity=".45"></stop><stop offset="1" stop-color="#2a3442" stop-opacity="0"></stop></radialGradient>' +
      '<linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"></stop><stop offset=".5" stop-color="#fff" stop-opacity="0"></stop><stop offset="1" stop-color="#000" stop-opacity=".12"></stop></linearGradient>' +
      '</defs>' +
      '<circle cx="' + cx + '" cy="58" r="120" fill="url(#halo)"></circle>' +
      '<rect x="' + (cx - 20) + '" y="770" width="40" height="56" fill="#3d2414"></rect><rect x="' + (cx + 4) + '" y="770" width="16" height="56" fill="#000" opacity=".25"></rect>' +
      '<ellipse cx="' + cx + '" cy="830" rx="360" ry="22" fill="url(#gshadow)"></ellipse>' +
      bokeh();
    for (var i = TIERS.length - 1; i >= 0; i--) {
      var t = TIERS[i], h = t.bot - t.top, out = { stem: '', mid: '', lit: '', tip: '' };
      /* Five rows of fronds a tier, the lowest in front and longest. */
      [0.34, 0.52, 0.7, 0.86, 1].forEach(function (fr, ri) {
        var y = t.top + h * fr, w = t.hw * (0.2 + 0.8 * fr), n = Math.max(5, Math.round(w / 11));
        for (var j = 0; j < n; j++) {
          var side = j % 2 ? 1 : -1, reach = (0.45 + 0.6 * ((j + 1) / n)) * w;
          var x0 = cx + side * rnd() * w * 0.25, y0 = y - 26 - rnd() * 10;
          var x1 = cx + side * Math.min(w * 1.04, reach + rnd() * 18), y1 = y - 4 + rnd() * 14 + (ri === 4 ? 6 : 0);
          frond(x0, y0, x1, y1, 12 + ri * 1.5 + rnd() * 4, out);
        }
      });
      svg += '<path d="' + body(t, 14, 1) + '" fill="#000" opacity=".3"></path>' +
        '<path d="' + body(t, 0, 0.97) + '" fill="url(#pineG)"></path>' +
        '<path d="' + out.mid + '" stroke="#1b5534" stroke-width="2.6" opacity=".9" stroke-linecap="round" fill="none"></path>' +
        '<path d="' + out.lit + '" stroke="#2c7448" stroke-width="2.2" opacity=".9" stroke-linecap="round" fill="none"></path>' +
        '<path d="' + out.stem + '" stroke="#12361f" stroke-width="1.8" fill="none" opacity=".7"></path>' +
        '<path d="' + out.tip + '" stroke="#5ea676" stroke-width="1.6" stroke-linecap="round" fill="none" opacity=".75"></path>' +
        '<path d="' + body(t, 0, 1.02) + '" fill="url(#pineS)"></path>';
    }
    /* Each garland light warms the branches round it. */
    svg += T.lights.map(function (l) { return '<circle cx="' + f(l.x) + '" cy="' + f(l.y) + '" r="26" fill="url(#lglow)"></circle>'; }).join('');
    /* Gifts on the snow, between the lowest ornaments and at the tree's two
       ends, so none hides a name: [x, width, height, paper, ribbon]. */
    var gifts = [[92, 62, 46, '#a3262d', '#e6c46e'], [160, 42, 32, '#1f6b45', '#e6c46e'], [280, 40, 30, '#2a4a8a', '#e6c46e'],
      [412, 40, 26, '#f3e9d8', '#a3262d'], [543, 40, 36, '#c9962b', '#a3262d'], [812, 56, 40, '#f3e9d8', '#1f6b45'], [872, 44, 54, '#a3262d', '#e6c46e']];
    gifts.forEach(function (g) {
      var x = g[0], w = g[1], h = g[2], paper = g[3], rib = g[4], base = 848, y = base - h, d = Math.round(w * 0.26), e = Math.round(d * 0.55), mid = x + w / 2;
      /* The box: shadow, front, side, lid top, lid rim. */
      svg += '<ellipse cx="' + f(x + w / 2 + d / 2) + '" cy="' + (base + 2) + '" rx="' + f(w * 0.75) + '" ry="7" fill="url(#gshadow)"></ellipse>' +
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + paper + '"></rect>' +
        '<path d="M' + (x + w) + ' ' + y + 'l' + d + ' ' + -e + 'v' + h + 'l' + -d + ' ' + e + 'Z" fill="' + paper + '"></path>' +
        '<path d="M' + (x + w) + ' ' + y + 'l' + d + ' ' + -e + 'v' + h + 'l' + -d + ' ' + e + 'Z" fill="#000" opacity=".32"></path>' +
        '<path d="M' + (x - 2) + ' ' + y + 'l' + d + ' ' + -e + 'h' + (w + 4) + 'l' + -d + ' ' + e + 'Z" fill="' + paper + '"></path>' +
        '<path d="M' + (x - 2) + ' ' + y + 'l' + d + ' ' + -e + 'h' + (w + 4) + 'l' + -d + ' ' + e + 'Z" fill="#fff" opacity=".22"></path>' +
        '<rect x="' + (x - 2) + '" y="' + y + '" width="' + (w + 4) + '" height="' + Math.round(h * 0.2) + '" fill="#000" opacity=".1"></rect>' +
        '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="url(#sheen)"></rect>' +
        /* The ribbon round the box and across the lid. */
        '<rect x="' + f(mid - 4) + '" y="' + y + '" width="8" height="' + h + '" fill="' + rib + '"></rect>' +
        '<path d="M' + f(x + w) + ' ' + f(y + h * 0.45) + 'l' + d + ' ' + -e + 'v8l' + -d + ' ' + e + 'Z" fill="' + rib + '" opacity=".75"></path>' +
        '<rect x="' + x + '" y="' + f(y + h * 0.45) + '" width="' + w + '" height="8" fill="' + rib + '"></rect>' +
        '<path d="M' + f(mid - 4) + ' ' + y + 'l' + d + ' ' + -e + 'h8l' + -d + ' ' + e + 'Z" fill="' + rib + '"></path>' +
        /* The bow: two loops, two tails, a knot, lit from the left. */
        '<path d="M' + f(mid + d / 2) + ' ' + f(y - e / 2) + 'c-6 -14 -22 -14 -18 -2c3 7 12 4 18 2Z" fill="' + rib + '"></path>' +
        '<path d="M' + f(mid + d / 2) + ' ' + f(y - e / 2) + 'c6 -14 22 -14 18 -2c-3 7 -12 4 -18 2Z" fill="' + rib + '"></path>' +
        '<path d="M' + f(mid + d / 2) + ' ' + f(y - e / 2) + 'c6 -14 22 -14 18 -2c-3 7 -12 4 -18 2Z" fill="#000" opacity=".2"></path>' +
        '<path d="M' + f(mid + d / 2) + ' ' + f(y - e / 2) + 'l-9 9M' + f(mid + d / 2) + ' ' + f(y - e / 2) + 'l8 10" stroke="' + rib + '" stroke-width="3" stroke-linecap="round"></path>' +
        '<ellipse cx="' + f(mid + d / 2) + '" cy="' + f(y - e / 2) + '" rx="4" ry="3.2" fill="' + rib + '"></ellipse>' +
        '<ellipse cx="' + f(mid + d / 2 - 1) + '" cy="' + f(y - e / 2 - 1) + '" rx="2" ry="1.4" fill="#fff" opacity=".5"></ellipse>';
    });
    return svg;
  }

  /* What never moves: the garlands, the star, the drift, the marks. */
  /* The tree's picture: built as text and handed to the TV as one image
     (never parsed as 300 KB of live drawing), a moment after start so the
     first read of the tree goes out first (2026-12-04: on the LG TV the
     drawing held the read past the 10-second check). */
  setTimeout(function () {
    var svg = $('lines');
    try {
      var src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 989 900" width="989" height="900">' + pine() +
        T.tiers.map(function (d) { return '<path d="' + d + '" fill="none" stroke="#d9b76a" stroke-width="1.4" opacity=".75"></path>'; }).join('') + '</svg>';
      var img = document.createElement('img');
      img.className = svg.getAttribute('class'); img.alt = ''; img.setAttribute('aria-hidden', 'true');
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
      svg.parentNode.replaceChild(img, svg);
    } catch (e) { /* the garlands alone */ }
  }, 300);
  $('star').innerHTML = X.STARDEF + X.STAR;
  $('holdStar').innerHTML = X.STAR.replace('url(#gstar)', '#c9962b');
  $('drift').innerHTML = X.DRIFT('drift1600');
  $('rdrift').innerHTML = X.DRIFT('rdrift1600');
  $('sparks').innerHTML = [[440, 40, 14], [540, 30, 12], [452, 96, 10], [530, 104, 14], [410, 150, 10], [572, 160, 12], [200, 420, 10], [780, 380, 12], [150, 640, 10], [840, 600, 12]]
    .map(function (v, i) { return '<svg class="spark" viewBox="0 0 20 20" style="left:' + v[0] + 'px;top:' + v[1] + 'px;width:' + v[2] + 'px;height:' + v[2] + 'px;animation-delay:' + (-((i * 0.53) % 2.6)).toFixed(2) + 's">' + X.SPARK + '</svg>'; }).join('');
  $('rsparks').innerHTML = [[560, 170, 26], [1010, 150, 22], [520, 420, 18], [1060, 440, 24], [640, 90, 16], [930, 80, 18], [470, 300, 14], [1110, 300, 16], [700, 560, 14], [880, 560, 18]]
    .map(function (v, i) { return '<svg class="spark" viewBox="0 0 20 20" style="left:' + v[0] + 'px;top:' + v[1] + 'px;width:' + v[2] + 'px;height:' + v[2] + 'px;animation-delay:' + ((i % 5) * 0.12) + 's">' + X.SPARK + '</svg>'; }).join('');
  $('slots').innerHTML = T.slots.map(function (s, i) {
    return '<div class="slot" style="left:' + s.left + 'px;top:' + s.top + 'px;width:' + s.size + 'px;animation-delay:' + (-((i * 0.7) % 4)).toFixed(1) + 's"><i style="height:' + s.hook + 'px"></i><b style="width:' + s.size + 'px;height:' + s.size + 'px"></b></div>';
  }).join('');
  $('mark').innerHTML = X.wordmarkImg('sc-logo');
  $('rmark').innerHTML = X.wordmarkImg('sc-logo');
  $('url').textContent = X.page;
  try {
    /* eslint-disable-next-line no-new */
    /* One picture with its own light ground: a TV's forced dark mode
       recolours a page's boxes and grounds, never an image. */
    var q = new window.QRCode(document.createElement('div'), { text: 'https://' + X.page + '/', width: 272, height: 272, correctLevel: window.QRCode.CorrectLevel.M })._oQRCode,
      n = q.getModuleCount(), cells = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) cells += 'M' + c + ' ' + r + 'h1v1h-1z';
    /* The card's margin and corners are the picture's own: 12 and 20 of its 160. */
    var u = n / 136, q = (12 * u).toFixed(3), w = (160 * u).toFixed(3);
    $('qr').innerHTML = '<img alt="" src="data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-' + q + ' -' + q + ' ' + w + ' ' + w + '"><rect x="-' + q + '" y="-' + q + '" width="' + w + '" height="' + w + '" rx="' + (20 * u).toFixed(3) + '" fill="#fbf6ec"/><path shape-rendering="crispEdges" fill="#1a1a1a" d="' + cells + '"/></svg>') + '">';
  } catch (e) { /* the address under it still reads */ }

  var now = function () { return Date.now() + offset; };
  var p2 = function (n) { return n < 10 ? '0' + n : '' + n; };
  function before() { return !!data && Date.parse(data.party_at) > now(); }
  /* The QR code's place on the board, read once a second: no snow falls on it. */
  var qrCalm = [];
  function readQr() {
    var el = $('qrBox'), m = mapBoard();
    if (el.hidden || (data && data.reveal_at)) { qrCalm = []; return; }
    var r = el.getBoundingClientRect();
    qrCalm = [{ x: (r.left - m.x) / m.s - 4, y: (r.top - m.y) / m.s - 4, w: r.width / m.s + 8, h: r.height / m.s + 8 }];
  }
  setInterval(readQr, 1000);
  window.addEventListener('resize', readQr);
  X.sky($('sky'), { lights: T.lights, map: mapBoard, side: 989, hush: function () { return qrCalm; }, showLights: function () { return !(data && data.reveal_at); },
    off: function () { return !!(data && data.lite); } });

  /* The countdown before the party, under the title. */
  function drawTimer() {
    if (!data) return;
    var ms = Math.max(0, Date.parse(data.party_at) - now());
    var d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
    var units = [[String(d), d === 1 ? 'Day' : 'Days'], [p2(h), h === 1 ? 'Hour' : 'Hours'], [p2(m), m === 1 ? 'Minute' : 'Minutes'], [p2(s), s === 1 ? 'Second' : 'Seconds']];
    $('timer').innerHTML = units.map(function (u) { return '<div><b class="goldtext">' + u[0] + '</b><span>' + u[1] + '</span></div>'; }).join('');
  }

  /* The ornaments by place (an empty place is null): each keeps its element
     while it stays, so the one drawn for the top swings up from its place. */
  var els = {}, wasEmpty = true, lastTop = null;
  function place(el, i) {
    var s = T.slots[i];
    el.style.setProperty('--x', s.left + 'px'); el.style.setProperty('--y', s.top + 'px'); el.style.width = s.size + 'px';
    el.querySelector('.bb-hook').style.height = s.hook + 'px';
    el.querySelector('.bb-cap').style.width = s.cap + 'px';
    var disc = el.querySelector('.bb-disc'); disc.style.width = disc.style.height = s.size + 'px';
    el.classList.toggle('is-top', i === 0);
    el.classList.toggle('is-low', i >= 13);
  }
  function make(o, k) {
    var el = document.createElement('figure');
    el.className = 'bb';
    el.innerHTML = '<div class="bb-in" style="animation-duration:' + (4 + (k % 4) * 0.7).toFixed(1) + 's;animation-delay:' + (-((k * 0.83) % 5)).toFixed(2) + 's">' +
      '<div class="bb-hook gold" aria-hidden="true"></div><div class="bb-cap gold" aria-hidden="true"></div>' +
      '<div class="bb-disc"><img alt="' + X.esc('A drawing by ' + o.name) + '" src="' + X.esc(X.pic(o.thumb)) + '" decoding="async"><i class="bb-gloss" aria-hidden="true"></i></div>' +
      '<figcaption>' + X.esc(o.name) + '</figcaption></div>';
    return el;
  }
  /* Two lines under the title: who is on top, and who just hung one. Each
     name keeps its sentence (picked by its id), so a repaint never reshuffles
     the words; a new name brings the line in again. */
  var TOP_SAY = ['{n} is on top of the tree', '{n} takes the top spot', '{n} shines at the very top',
    '{n} crowns the tree', 'All eyes on {n} at the top'];
  var NEW_SAY = ['{n} just hung an ornament', 'Fresh on the tree, from {n}', '{n} added some sparkle',
    'A new ornament from {n}', '{n} just joined the tree'];
  function pick(list, o) {
    var h = 0, id = String(o.id);
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 1000003;
    return list[h % list.length].replace('{n}', o.name);
  }
  function say(box, textEl, words) {
    if (textEl.textContent === words && !box.hidden) return;
    textEl.textContent = words;
    box.hidden = false;
    box.classList.remove('is-in'); void box.offsetWidth; box.classList.add('is-in');
  }
  var firstTree = true, newest = null;
  function drawTree() {
    var list = (data && data.tree) || [], host = $('baubles'), seen = {}, fresh = [];
    list.forEach(function (o, i) {
      if (!o) return;
      seen[o.id] = 1;
      var el = els[o.id];
      if (el) { place(el, i); return; }
      el = els[o.id] = make(o, i);
      fresh.push(o);
      place(el, i);
      var dropping = i === 0 && (wasEmpty || o.id !== lastTop);
      el.classList.add(dropping ? 'is-dropping' : 'is-new');
      host.appendChild(el);
      if (!dropping) {
        var go = function () { el.classList.add('is-entering'); requestAnimationFrame(function () { el.classList.remove('is-new'); }); };
        var img = el.querySelector('img');
        if (img.complete) setTimeout(go, 30); else { img.onload = img.onerror = go; setTimeout(go, 2500); }
      }
    });
    /* An ornament off the tree leaves, and its picture with it. */
    Object.keys(els).forEach(function (id) {
      if (seen[id]) return;
      var el = els[id]; delete els[id];
      el.classList.add(el.classList.contains('is-top') ? 'is-falling' : 'is-leaving');
      setTimeout(function () { el.remove(); }, 1500);
    });
    wasEmpty = !list.some(Boolean);
    lastTop = list[0] ? list[0].id : null;
    if (list[0]) say($('latest'), $('latestText'), pick(TOP_SAY, list[0])); else $('latest').hidden = true;
    /* On a load every ornament is new to the screen: the one with the latest
       number stands for the newest. */
    var pool = firstTree ? list.filter(Boolean) : fresh, best = null;
    pool.forEach(function (o) { if (!best || (o.no || 0) >= (best.no || 0)) best = o; });
    if (best) newest = best;
    firstTree = false;
    if (newest && seen[newest.id]) say($('fresh'), $('freshText'), pick(NEW_SAY, newest));
    else $('fresh').hidden = true;
    $('count').textContent = (data && data.count) || 0;
    $('people').textContent = (data && data.people) || 0;
  }

  /* The reveal: ten seconds counted from its moment, the last three large;
     at zero the database draws the winner, who swings to the centre with
     their name. Should no word come within 3 seconds, the TV asks once. */
  var revealShown = null, countTimer = null, counted = false, askedWin = null;
  function drawWinner() {
    var w = data && data.winner;
    if (!w || !counted) return;
    var wn = w.name + (w.no ? ' · ' + X.no(w.no) : '');
    if ($('winName').textContent !== wn || $('winImg').getAttribute('src') !== X.pic(w.full)) {
      $('winImg').src = X.pic(w.full); $('winImg').alt = 'A drawing by ' + w.name; $('winName').textContent = wn;
    }
    $('reveal').classList.add('is-won');
    celebrate();
  }
  function drawReveal() {
    var r = data && data.reveal_at;
    $('reveal').hidden = !r;
    if (!r) { revealShown = null; counted = false; clearInterval(countTimer); $('reveal').classList.remove('is-won'); $('countdown').innerHTML = ''; return; }
    if (revealShown === r) { drawWinner(); return; }
    revealShown = r; counted = false;
    $('reveal').classList.remove('is-won');
    var start = Date.parse(r), last = null;
    clearInterval(countTimer);
    var step = function () {
      var left = Math.min(10, 10 - Math.floor((now() - start) / 1000));
      if (left <= 0) {
        clearInterval(countTimer); $('countdown').innerHTML = ''; counted = true; drawWinner();
        if (!data.winner && askedWin !== r) { askedWin = r; setTimeout(function () { if (data && !data.winner) look(); }, 3000); }
        return;
      }
      if (left === last) return;
      last = left;
      $('countdown').innerHTML = '<span class="' + (left <= 3 ? 'is-big' : 'is-small') + '">' + left + '</span>';
    };
    step();
    countTimer = setInterval(step, 100);
  }

  /* Three stages: before the party (the countdown); the party with Intake
     Paused (the tree, the host's own words, the QR code's card without its
     code: dinner and the briefing come first); and open (the code, the
     figures, the drawings coming in). A pause mid-party keeps the
     ornaments and hides the code. */
  /* The winner's moment (2026-12-03): confetti over the reveal and a
     chime, once a reveal. */
  var celebrated = null, actx = null;
  function chime() {
    if (!actx) return;
    try {
      if (actx.state === 'suspended') actx.resume();
      [784, 988, 1175, 1568].forEach(function (hz, i) {
        var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.16;
        o.type = 'sine'; o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 1.5);
      });
    } catch (e) { /* no sound */ }
  }
  function celebrate() {
    if (celebrated === revealShown) return;
    celebrated = revealShown;
    var cols = ['#e6c46e', '#fff3c4', '#e8112d', '#0fa958', '#ffffff', '#c9962b'], h = '';
    for (var i = 0; i < 90; i++) {
      h += '<i class="cf" style="left:' + ((i * 37) % 100) + '%;background:' + cols[i % cols.length] + ';--dx:' + (((i * 53) % 120) - 60) + 'px;animation-duration:' +
        (3.2 + (i % 7) * 0.35).toFixed(2) + 's;animation-delay:' + ((i % 15) * 0.12).toFixed(2) + 's"></i>';
    }
    var box = document.createElement('div'); box.className = 'sc-cfbox'; box.setAttribute('aria-hidden', 'true'); box.innerHTML = h;
    $('reveal').appendChild(box);
    setTimeout(function () { box.remove(); }, 14000);
    chime();
  }

  /* The final minute before a planned reveal, counted over the tree. */
  function drawFinal() {
    var el = $('final'), d = data;
    var r = d && d.reveal_auto && d.reveal_plan && !d.reveal_at ? Date.parse(d.reveal_plan) - now() : -1;
    var c = d && d.close_at && !d.reveal_at ? Date.parse(d.close_at) - now() : -1;
    var ms = r > 0 && c > 0 ? Math.min(r, c) : Math.max(r, c);
    if (ms <= 0 || ms > 60000 || before() || d.intake === 'paused') { el.hidden = true; return; }
    var s = Math.ceil(ms / 1000);
    el.hidden = false;
    el.textContent = 'Final minute · 0:' + String(s).padStart(2, '0');
    el.classList.toggle('is-last', s <= 10);
  }
  /* The host's Tree closes time: the tree stops taking drawings then, so
     the code goes and the card says so (2026-12-04). */
  var wasShut = false;
  function closedNow() { return !!(data && data.close_at && !data.reveal_at && !before() && now() >= Date.parse(data.close_at)); }
  setInterval(function () { if (!data) return; drawFinal(); if (closedNow() !== wasShut) draw(); }, 250);

  /* The moment the host opens the tree: seen live, never on a load. */
  var wasHeld = null;
  function opened(held) {
    if (wasHeld === true && !held && !before()) {
      var o = $('opening');
      o.hidden = false; o.style.animation = 'none'; void o.offsetWidth; o.style.animation = '';
      setTimeout(function () { o.hidden = true; }, 6000);
      $('qrBox').classList.add('is-new');
      setTimeout(function () { $('qrBox').classList.remove('is-new'); }, 7000);
    }
    wasHeld = held;
  }

  /* Every title on two lines at most, each line within the column: a
     longer one is set smaller, never wrapped over the date and the
     countdown (2026-12-04, Bring your / Christmas spirit). */
  function fitTitle() {
    var box = $('title'), w = box.clientWidth;
    var spans = box.querySelectorAll('.x-rot');
    (spans.length ? Array.prototype.slice.call(spans) : [box]).forEach(function (el) {
      el.style.whiteSpace = 'nowrap'; el.style.fontSize = '';
      var need = el.scrollWidth;
      if (need > w) el.style.fontSize = Math.floor(98 * w / need) + 'px';
    });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitTitle(); });
  var titleFor = null;
  function draw() {
    var pre = before(), shut = closedNow(), held = !pre && (data.intake === 'paused' || shut), words = data.pre || {};
    wasShut = shut;
    document.body.classList.toggle('is-lite', !!data.lite || document.body.classList.contains('is-lite-auto'));
    document.body.classList.toggle('is-lite-host', !!data.lite);
    opened(held);
    var empty = !((data.tree || []).some(Boolean));
    var want = pre ? 'countdown' : held && !shut ? 'held:' + words.title1 + '|' + words.title2 : 'live';
    if (titleFor !== want) {
      titleFor = want;
      $('title').innerHTML = held && !shut ? X.esc(words.title1 || '') + '<br>' + X.esc(words.title2 || '') : X.rotating(X.titles[want] || []);
      fitTitle();
    }
    $('slots').hidden = !(pre || (held && empty));
    $('baubles').hidden = pre;
    $('timer').hidden = !pre;
    $('when').hidden = !pre && !(held && !shut && words.line);
    $('when').className = held ? 'sc-pre' : 'sc-date';
    $('qrBox').hidden = pre;
    $('qr').hidden = held; $('qrHold').hidden = !held;
    $('qrHoldText').textContent = shut ? 'Tree closed' : 'Opening soon';
    $('figs').hidden = pre || (held && empty);
    $('url').hidden = pre || held;
    if (pre) { $('latest').hidden = true; $('fresh').hidden = true; $('when').textContent = X.day(data.party_at) + ' · ' + X.time(data.party_at); drawTimer(); }
    else {
      if (held && !shut) $('when').textContent = words.line || '';
      drawTree();
      if (held) { $('fresh').hidden = true; if (!shut) $('latest').hidden = true; }
    }
    drawReveal();
    music(data.music);
    remote(data.cmd);
  }

  var loading = null, heardAt = 0;
  function take(d) {
    if (!d) return;
    offset = Date.parse(d.now) - Date.now();
    data = d;
    window.XmasTV.data = true;
    /* The check's own line goes once the tree is read. */
    var dg = document.getElementById('diag');
    if (dg && /No answer from the database$/.test(dg.textContent) && dg.textContent.split('\n').length === 2) dg.remove();
    draw();
  }
  function load() {
    if (loading) return loading;
    loading = X.rpc('tree').then(take).catch(function () { /* the next look */ }).then(function () { loading = null; });
    return loading;
  }
  /* The look while nothing is heard: the database runs a beat only where its
     clock has stopped, and answers the board. */
  function look() {
    if (loading) return loading;
    loading = X.rpc('tick').then(take).catch(function () { /* the next look */ }).then(function () { loading = null; });
    return loading;
  }
  setInterval(function () { if (before()) drawTimer(); else if (data && !$('timer').hidden) draw(); }, 1000);
  /* A beat carries the tree, the figures, the reveal and the winner: drawn
     at once, without a read. Any other word (a setting, the remote, the
     reveal starting) is read whole. */
  function heard(p) {
    heardAt = Date.now();
    if (p && Array.isArray(p.tree) && data) {
      ['tree', 'count', 'people', 'top_since', 'reveal_at', 'winner'].forEach(function (k) { if (k in p) data[k] = p[k]; });
      if (p.now) offset = Date.parse(p.now) - Date.now();
      if (!before()) drawTree();
      drawReveal();
    } else load();
  }
  setInterval(function () { if (Date.now() - heardAt >= 20000) look(); }, 20000);
  try {
    var sb = window.supabase.createClient(X.url, X.key, { auth: { persistSession: false, autoRefreshToken: false } });
    chan = sb.channel('xmas2026').on('broadcast', { event: 'tree' }, function (m) { heard(m && m.payload); })
      .on('broadcast', { event: 'music-ask' }, function () { if (data) report(); }).subscribe();
  } catch (e) { /* the twenty-second look stands in */ }

  /* ---- Music: the host's YouTube link first, else the MP3s, shuffled
     without a repeat until all have played. The player is built muted as
     the page loads; Start unmutes and plays it inside the press itself, the
     one moment a browser lets sound begin. A new link is loaded into the
     same player. The TV tells the host what it plays on Realtime. */
  var started = false, volume = 60, muted = false, current = '', yt = null, ytReady = false, ytWant = null;
  var audio = $('music'), queue = [], said = '';
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function useYt(m) { return m && m.yt && (m.yt.list || m.yt.v); }
  var chan;
  function tell(text) {
    said = text;
    try { if (chan && chan.state === 'joined') chan.send({ type: 'broadcast', event: 'music', payload: { text: text } }); } catch (e) { /* the next word */ }
  }
  function report() {
    var m = (data && data.music) || {};
    if (!useYt(m) && !(m.tracks || []).length) return tell('No music link');
    if (!started) return tell('Blocked: press OK on the TV remote');
    if (useYt(m) && yt && ytReady) {
      var st = -2; try { st = yt.getPlayerState(); } catch (e) { /* not ready */ }
      var title = ''; try { title = (yt.getVideoData() || {}).title || ''; } catch (e) { /* none */ }
      if (st === 1) return tell(yt.isMuted() || muted ? 'Muted' + (title ? ': ' + title : '') : 'Playing ' + (title || 'music'));
      if (st === 2) return tell('Paused');
      return tell(said.indexOf('Video unavailable') === 0 ? said : 'Loading music');
    }
    if (!useYt(m)) return tell(!audio.paused ? 'Playing ' + decodeURIComponent((audio.src.split('/').pop() || '').replace(/\.mp3$/i, '')) : audio.src ? 'Paused' : 'Loading music');
    tell('Loading music');
  }
  setInterval(function () { if (data) report(); }, 30000);
  function applyVolume() {
    audio.volume = volume / 100; audio.muted = muted;
    if (yt && ytReady && started) { yt.setVolume(volume); if (muted) yt.mute(); else yt.unMute(); }
  }
  function nextMp3() {
    var m = (data && data.music) || {}, tracks = (m.tracks || []).map(function (t) { return t.path; });
    if (!tracks.length) return;
    if (!queue.length) queue = m.shuffle === false ? tracks.slice() : shuffle(tracks);
    audio.src = X.song(queue.shift());
    audio.play().then(report).catch(function () { tell('Blocked: press OK on the TV remote'); });
  }
  audio.addEventListener('ended', nextMp3);
  audio.addEventListener('error', function () { if (started && audio.src) setTimeout(nextMp3, 1000); });
  function loadYtApi(done) {
    if (window.YT && window.YT.Player) return done();
    var before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { if (before) before(); done(); };
    if (document.getElementById('ytApi')) return;
    var s = document.createElement('script'); s.id = 'ytApi'; s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  }
  /* A Mix (a list named RD and a video's id) plays only from its first
     video: that id is the list's own name less its RD. */
  function seed(m) { return m.yt.v || (/^RD[\w-]{11}$/.test(m.yt.list || '') ? m.yt.list.slice(2) : undefined); }
  function cue(m) {
    if (m.yt.list && !/^RD/.test(m.yt.list)) yt.loadPlaylist({ listType: 'playlist', list: m.yt.list, index: 0 });
    else yt.loadVideoById(seed(m));
    if (!started) { try { yt.mute(); } catch (e) { /* not ready */ } }
  }
  function buildYt(m) {
    ytWant = m;
    loadYtApi(function () {
      if (yt) { if (ytReady) cue(ytWant); return; }
      var vars = { autoplay: 0, mute: 1, controls: 0, disablekb: 1, playsinline: 1 };
      if (m.yt.list) { vars.listType = 'playlist'; vars.list = m.yt.list; }
      yt = new window.YT.Player('yt', {
        width: 200, height: 200, videoId: seed(m), playerVars: vars,
        events: {
          onReady: function () {
            ytReady = true;
            try { yt.getIframe().setAttribute('allow', 'autoplay; encrypted-media'); } catch (e) { /* kept */ }
            if (ytWant !== m) cue(ytWant);
            if (ytWant.yt.list) { try { yt.setShuffle(ytWant.shuffle !== false); yt.setLoop(true); } catch (e) { /* a mix */ } }
            if (started) { yt.unMute(); yt.setVolume(volume); yt.playVideo(); } else yt.mute();
            report();
          },
          /* One video plays again from its start when it ends. */
          onStateChange: function (e) { if (e.data === 0 && ytWant && !ytWant.yt.list) { yt.seekTo(0); yt.playVideo(); } report(); },
          /* Embedding refused (101, 150) or removed (100): the next one. */
          onError: function (e) {
            if ([100, 101, 150].indexOf(e.data) >= 0) {
              tell('Video unavailable: skipped');
              if (ytWant && ytWant.yt.list) { try { yt.nextVideo(); } catch (x) { /* end */ } }
            }
          }
        }
      });
    });
  }
  /* Ready the music the host chose (muted until Start); after Start, a new
     choice plays at once. */
  function music(m) {
    var key = JSON.stringify(useYt(m) ? m.yt : ((m && m.tracks) || []).map(function (t) { return t.path; }));
    if (key === current) return;
    current = key;
    if (useYt(m)) { audio.pause(); audio.removeAttribute('src'); buildYt(m); }
    else {
      if (yt && ytReady) { try { yt.stopVideo(); } catch (e) { /* gone */ } }
      queue = [];
      if (started) nextMp3();
    }
    report();
  }
  function play() { if (yt && ytReady && useYt(data.music)) yt.playVideo(); else if (audio.src) audio.play().catch(function () {}); else nextMp3(); }
  function pause() { if (yt && ytReady) yt.pauseVideo(); audio.pause(); }
  function next() { if (yt && ytReady && useYt(data.music)) { try { yt.nextVideo(); } catch (e) { /* one video */ } } else nextMp3(); }
  function louder(d) { volume = Math.max(0, Math.min(100, volume + d)); applyVolume(); }
  /* Inside the Start press: sound may begin only here. */
  function unlock() {
    var m = (data && data.music) || {};
    if (useYt(m) && yt && ytReady) { yt.unMute(); yt.setVolume(volume); yt.playVideo(); }
    else if (!useYt(m) && (m.tracks || []).length) nextMp3();
    else {
      /* Not ready yet: a silent play now keeps the page allowed to sound. */
      try { audio.muted = true; audio.play().catch(function () {}); audio.pause(); audio.muted = muted; } catch (e) { /* none */ }
    }
  }

  /* ---- The remote: a command from the host, acted on once. ------------- */
  var cmdSeen = null;
  function remote(cmd) {
    var n = cmd && cmd.n;
    if (cmdSeen === null) { cmdSeen = n || 0; return; }
    if (!n || n === cmdSeen) return;
    cmdSeen = n;
    var d = cmd.do;
    if (d === 'reload') { location.reload(); return; }
    if (!started) return;
    if (d === 'play') play(); else if (d === 'pause') pause(); else if (d === 'next') next();
    else if (d === 'mute') { muted = true; applyVolume(); } else if (d === 'unmute') { muted = false; applyVolume(); }
    else if (d === 'louder') louder(10); else if (d === 'quieter') louder(-10);
  }

  /* ---- The remote: full screen and the first press. ------------------- */
  function fullscreen() {
    var el = document.documentElement;
    if (document.fullscreenElement) return document.exitFullscreen();
    var go = el.requestFullscreen || el.webkitRequestFullscreen;
    if (go) { try { var p = go.call(el); if (p && p.catch) p.catch(function () { /* refused */ }); } catch (e) { /* refused */ } }
  }
  /* No Start: the show runs as the page loads and the music plays where
     the TV allows sound on its own. The first press of any remote button
     (or a click) turns the sound on and goes full screen, once. */
  started = true;
  var pressed = false;
  function firstPress() {
    if (pressed) return;
    pressed = true;
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no chime */ }
    try { if (audio.paused || (yt && ytReady)) unlock(); } catch (e) { /* the music waits for the host's Play */ }
    try { fullscreen(); } catch (e) { /* refused */ }
    try { report(); } catch (e) { /* the next word */ }
  }
  document.addEventListener('click', firstPress);
  document.addEventListener('pointerdown', firstPress);
  document.addEventListener('keydown', function (e) {
    if (!pressed) { firstPress(); e.preventDefault(); return; }
    var k = String(e.key || '').toLowerCase();
    if (k === 'm') { muted = !muted; applyVolume(); }
    else if (k === 'arrowup' || k === 'arrowright') louder(10);
    else if (k === 'arrowdown' || k === 'arrowleft') louder(-10);
    else if (k === 'n') next();
    else if (k === 'f') fullscreen();
    else return;
    e.preventDefault();
  });

  /* The cursor hides 2 seconds after it last moved. */
  var idleT = null;
  function idle() {
    document.body.classList.remove('is-idle');
    clearTimeout(idleT);
    idleT = setTimeout(function () { document.body.classList.add('is-idle'); }, 2000);
  }
  document.addEventListener('mousemove', idle);

  /* A slow TV stands its sheen and sparks still. */
  setInterval(function () { if (X.fps && X.fps < 28) { document.body.classList.add('is-lite-auto'); document.body.classList.add('is-lite'); } }, 5000);
  window.XmasTV = { data: false };
  load();
})();

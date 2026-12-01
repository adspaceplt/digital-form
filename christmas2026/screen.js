/* The big screen (CHRISTMAS 2026): before the party a countdown, then the
   tree of drawings, live through Supabase Realtime, and the winner's
   reveal. Click once to start the music (the browser's rule). Host keys:
   M mute, arrow keys volume, N next track, F fullscreen. */
(function () {
  var X = window.Xmas, A = window.ADspaceAgency || {};
  var $ = function (id) { return document.getElementById(id); };
  var T = X.tree();
  var board = $('board');
  var data = null, offset = 0;

  /* The board scaled to the screen. */
  function fit() {
    var s = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
    board.style.transform = 'scale(' + s + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  /* What never moves: snow, the garlands, the lights, the star, the marks. */
  $('flakes').innerHTML = X.flakes(36);
  $('lines').innerHTML = '<path d="M494 70 L86 724 M494 70 L902 724" fill="none" stroke="#d9b76a" stroke-width="1" opacity=".22"></path>' +
    T.tiers.map(function (d) { return '<path d="' + d + '" fill="none" stroke="#d9b76a" stroke-width="1.4" opacity=".75"></path>'; }).join('') +
    '<path d="M470 744 H518 M478 744 V784 H510 V744" fill="none" stroke="#d9b76a" stroke-width="1.4" opacity=".6"></path>';
  $('lights').innerHTML = T.lights.map(function (l) {
    return '<div class="light" style="left:' + l.x + 'px;top:' + l.y + 'px;background:' + l.c + ';box-shadow:0 0 10px ' + l.c + ';animation-duration:' + l.d + 's;animation-delay:' + l.delay + 's"></div>';
  }).join('');
  $('star').innerHTML = X.STARDEF + X.STAR;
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
    new window.QRCode($('qr'), { text: 'https://' + X.page + '/', width: 272, height: 272, colorDark: '#1a1a1a', colorLight: '#fbf6ec', correctLevel: window.QRCode.CorrectLevel.M });
  } catch (e) { /* the address under it still reads */ }

  var now = function () { return Date.now() + offset; };
  var zone = A.time_zone || 'Asia/Kuala_Lumpur';
  function whenLine(iso) {
    var d = new Date(iso);
    var day = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'long' }).format(d);
    var time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(d).replace(/\s?([AP])M$/i, function (m, a) { return ' ' + a.toLowerCase() + 'm'; });
    return day + ' · ' + time;
  }
  var p2 = function (n) { return n < 10 ? '0' + n : '' + n; };

  /* The countdown before the party. */
  function drawTimer() {
    if (!data) return;
    var ms = Math.max(0, Date.parse(data.party_at) - now());
    var d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
    var units = [[p2(d), d === 1 ? 'Day' : 'Days'], [p2(h), 'Hours'], [p2(m), 'Minutes'], [p2(s), 'Seconds']];
    $('timer').innerHTML = units.map(function (u) { return '<div><b class="goldtext">' + u[0] + '</b><span>' + u[1] + '</span></div>'; }).join('');
  }
  function before() { return data && Date.parse(data.party_at) > now(); }

  /* The ornaments: each keeps its element while it climbs, so it moves. */
  var els = {}, wasEmpty = true, lastTop = null;
  function place(el, i) {
    var s = T.slots[i];
    el.style.left = s.left + 'px'; el.style.top = s.top + 'px'; el.style.width = s.size + 'px';
    el.querySelector('.bb-hook').style.height = s.hook + 'px';
    el.querySelector('.bb-cap').style.width = s.cap + 'px';
    var disc = el.querySelector('.bb-disc'); disc.style.width = disc.style.height = s.size + 'px';
    el.classList.toggle('is-top', i === 0);
  }
  function make(o, k) {
    var el = document.createElement('figure');
    el.className = 'bb';
    el.innerHTML = '<div class="bb-in" style="animation-duration:' + (4 + (k % 4) * 0.7).toFixed(1) + 's;animation-delay:' + (-((k * 0.83) % 5)).toFixed(2) + 's">' +
      '<div class="bb-hook gold" aria-hidden="true"></div><div class="bb-cap gold" aria-hidden="true"></div>' +
      '<div class="bb-disc"><img alt="' + X.esc('A drawing by ' + o.name) + '" src="' + X.esc(X.pic(o.path)) + '"></div>' +
      '<figcaption>' + X.esc(o.name) + '</figcaption></div>';
    return el;
  }
  function drawTree() {
    var list = (data && data.tree) || [], host = $('baubles'), seen = {};
    list.forEach(function (o, i) {
      seen[o.id] = 1;
      var el = els[o.id];
      if (el) { place(el, i); return; }
      el = els[o.id] = make(o, i);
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
    Object.keys(els).forEach(function (id) {
      if (seen[id]) return;
      var el = els[id]; delete els[id];
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 1500);
    });
    wasEmpty = !list.length;
    lastTop = list.length ? list[0].id : null;
    var top = list[0];
    $('latest').hidden = !top;
    if (top) $('latestText').textContent = top.name + ' is on top of the tree';
    $('count').textContent = (data && data.count) || 0;
    $('people').textContent = (data && data.people) || 0;
  }

  /* The reveal: ten seconds counted from the host's press, the last three
     large, then the top ornament swings to the centre with its name. */
  var revealShown = null, countTimer = null;
  function drawReveal() {
    var r = data && data.reveal_at, w = data && data.winner;
    $('reveal').hidden = !r;
    if (!r) { revealShown = null; clearInterval(countTimer); $('reveal').classList.remove('is-won'); $('countdown').innerHTML = ''; return; }
    if (revealShown === r) return;
    revealShown = r;
    $('reveal').classList.remove('is-won');
    if (w) { $('winImg').src = X.pic(w.path); $('winImg').alt = 'A drawing by ' + w.name; $('winName').textContent = w.name; }
    var start = Date.parse(r), last = null;
    clearInterval(countTimer);
    var step = function () {
      var left = 10 - Math.floor((now() - start) / 1000);
      if (left <= 0) {
        clearInterval(countTimer); $('countdown').innerHTML = '';
        $('reveal').classList.add('is-won');
        return;
      }
      if (left === last) return;
      last = left;
      $('countdown').innerHTML = '<span class="' + (left <= 3 ? 'is-big' : 'is-small') + '">' + left + '</span>';
    };
    step();
    countTimer = setInterval(step, 100);
  }

  function draw() {
    var pre = before();
    $('slots').hidden = !pre;
    $('baubles').hidden = pre;
    $('timer').hidden = !pre;
    $('when').hidden = !pre;
    $('foot').hidden = pre;
    $('url').hidden = pre;
    if (pre) { $('latest').hidden = true; $('when').textContent = whenLine(data.party_at); drawTimer(); }
    else drawTree();
    drawReveal();
  }

  var loading = null;
  function load() {
    if (loading) return loading;
    loading = X.rpc('xmas_tree').then(function (d) {
      if (!d) return;
      offset = Date.parse(d.now) - Date.now();
      data = d;
      draw();
    }).catch(function () { /* the next look */ }).then(function () { loading = null; });
    return loading;
  }
  load();
  setInterval(function () { if (before()) drawTimer(); else if (data && $('timer').hidden === false) draw(); }, 1000);
  /* The tree moves one step at a time; the database decides when. */
  setInterval(function () {
    if (!data || before() || data.reveal_at) return;
    X.rpc('xmas_tick').then(function (r) { if (r && r.moved) load(); }).catch(function () { /* the next step */ });
  }, 3000);
  setInterval(load, 20000);
  try {
    var sb = window.supabase.createClient(X.url, X.key, { auth: { persistSession: false, autoRefreshToken: false } });
    sb.channel('xmas2026').on('broadcast', { event: 'tree' }, function () { load(); }).subscribe();
  } catch (e) { /* the twenty-second look stands in */ }

  /* Music: a shuffled, endless loop of what the host uploaded. */
  var audio = $('music'), queue = [], tracks = [], started = false;
  audio.volume = 0.6;
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function readTracks() { return X.rpc('xmas_tracks').then(function (t) { tracks = Array.isArray(t) ? t : []; }).catch(function () { /* keep what was read */ }); }
  function next() {
    if (!tracks.length) return;
    if (!queue.length) queue = shuffle(tracks);
    audio.src = X.song(queue.shift());
    audio.play().catch(function () { /* waits for the next press */ });
  }
  audio.addEventListener('ended', next);
  audio.addEventListener('error', function () { setTimeout(next, 1000); });
  function start() {
    if (started) return;
    started = true;
    readTracks().then(next);
  }
  setInterval(function () { readTracks().then(function () { if (started && audio.paused && !audio.src) next(); }); }, 300000);
  document.addEventListener('click', start);
  document.addEventListener('keydown', function (e) {
    start();
    var k = e.key.toLowerCase();
    if (k === 'm') audio.muted = !audio.muted;
    else if (k === 'arrowup' || k === 'arrowright') audio.volume = Math.min(1, audio.volume + 0.1);
    else if (k === 'arrowdown' || k === 'arrowleft') audio.volume = Math.max(0, audio.volume - 0.1);
    else if (k === 'n') next();
    else if (k === 'f') {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () { /* refused */ });
    } else return;
    e.preventDefault();
  });

  /* The cursor hides while nobody moves it. */
  var idle = null;
  document.addEventListener('mousemove', function () {
    document.body.classList.remove('is-idle');
    clearTimeout(idle);
    idle = setTimeout(function () { document.body.classList.add('is-idle'); }, 2500);
  });
})();

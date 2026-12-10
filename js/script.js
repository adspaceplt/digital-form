/* The client link for Video Scripts (/script/?k=, 2026-10-09).
 *
 * Every script the team has published, a content month at a time (the newest
 * first). A month is a list, a row a script (the user, 2026-10-09: "if i
 * have 30 videos = one whole long page"); a script opens on its own, with
 * Previous and Next and the way back to the list, its facts in one card and
 * its script in the next, as it will be shot. The address keeps the script
 * open (#id), so Back returns to the list and a refresh lands on it. Nobody decides on it here (the
 * user, 2026-10-09: "no need show the approve or changes at client side, the
 * public link … is for us and or client to view how the video script is
 * like digitally"). The crew's clip numbers (VC#) and Shot ticks are the
 * team's, recorded in the console (the user, 2026-10-09: "remove from all
 * client-facing site"), and `get_scripts` sends none. It reads only through
 * `get_scripts`; a client page never shows a database message.
 */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var W = window.ADspaceWords.en;
  var $ = function (id) { return document.getElementById(id); };
  var token = new URLSearchParams(location.search).get('k') || '';
  var feed = null, month = null, open = null, pushed = false;

  var KIND_WORD = { scenes: 'Detailed scenes', products: 'Products and scenes', story: 'Story and voice-over' };
  var CONTEXT_WORD = { products: 'Products and context', story: 'Hook and story' };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  var GUIDE = { name: 'Video Scripts', steps: [
    { at: '#vsStages', text: 'Each content month has its own tab.' },
    { at: '.vs-pick', text: 'Open a script to read it, with its scenes as they will be shot.' }] };
  var CHEV = window.ADspaceIcons.glyph('chevron');
  /* The leaving mark from the client pages' one icon set (2026-10-31, VS-3). */
  var OUT = window.ADspaceIcons ? window.ADspaceIcons.svg('out') : '';
  var BACK = window.ADspaceIcons.glyph('back');

  function esc(s) { return window.ADspaceWords.esc(s); }
  /* `named`: a day the reader waits on carries its weekday (js/clock.js). */
  function day(iso, named) {
    if (!iso) return '';
    return window.ADspaceClock.date(iso, { named: named });
  }
  function time(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(t || '');
    if (!m) return '';
    var h = Number(m[1]);
    /* 2:00pm, as every client page writes a time (2026-10-27, VSP-2). */
    return ((h % 12) || 12) + ':' + m[2] + (h >= 12 ? 'pm' : 'am');
  }
  function dur(n) {
    n = Number(n) || 0;
    if (!n) return '';
    var h = Math.floor(n / 60), m = n % 60;
    return (h ? h + (h === 1 ? ' hour' : ' hours') : '') + (h && m ? ' ' : '') + (m ? m + (m === 1 ? ' minute' : ' minutes') : '');
  }
  function monthWord(p) {
    var m = /^(\d{4})-(\d{2})$/.exec(p || '');
    return m ? MON[Number(m[2]) - 1] + ' ' + m[1] : '';
  }
  function label(s) { return (s.code || '') + (s.title ? ' · ' + s.title : ''); }

  function cover(title, body) {
    $('vsHead').hidden = true;
    $('vsStages').hidden = true;
    $('vsContent').innerHTML = '';
    $('cover').hidden = false;
    document.body.classList.add('is-plain');
    $('coverTitle').textContent = title;
    $('coverBody').textContent = body;
    var f = document.querySelector('.brand-for');
    if (f) f.hidden = true;
  }

  function paintHead() {
    var c = feed.client || {};
    var mark = $('vsMark');
    if (c.logo_url) {
      mark.className = 'rec-mark has-logo';
      mark.innerHTML = '<img src="' + esc(c.logo_url) + '" alt="">';
      mark.querySelector('img').addEventListener('error', function () {
        mark.className = 'rec-mark'; mark.textContent = window.ADspaceState ? window.ADspaceState.initials(c.name) : '';
      });
    } else {
      mark.className = 'rec-mark';
      mark.textContent = window.ADspaceState ? window.ADspaceState.initials(c.name) : '';
    }
    $('vsName').textContent = c.name || '';
    var n = feed.scripts.length;
    $('vsMeta').textContent = n + (n === 1 ? ' video script' : ' video scripts');
    $('vsHead').hidden = false;
  }

  /* The months the scripts belong to, newest first; a tab each, drawn only
     where there are two. */
  function months() {
    var out = [];
    feed.scripts.forEach(function (s) { if (out.indexOf(s.period) < 0) out.push(s.period); });
    return out.sort().reverse();
  }
  function paintMonths() {
    var list = months(), strip = $('vsStages');
    if (!month || list.indexOf(month) < 0) month = list[0];
    strip.hidden = list.length < 2;
    strip.innerHTML = list.map(function (p) {
      var on = p === month;
      var n = feed.scripts.filter(function (s) { return s.period === p; }).length;
      return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-month="' + esc(p) + '" aria-selected="' + on +
        '" tabindex="' + (on ? 0 : -1) + '">' + esc(monthWord(p)) + ' <span class="tab-n">' + n + '</span></button>';
    }).join('');
  }
  function pickMonth(to) {
    month = to;
    if (open) { open = null; pushed = false; history.replaceState(null, '', location.pathname + location.search); }
    Array.prototype.forEach.call(document.querySelectorAll('#vsStages .tab'), function (b) {
      var on = b.getAttribute('data-month') === to;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    paintList();
  }
  $('vsStages').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.tab');
    if (b) pickMonth(b.getAttribute('data-month'));
  });
  /* A tab list: the arrows move along it, Home and End to its ends. */
  $('vsStages').addEventListener('keydown', function (e) {
    var tabs = Array.prototype.slice.call(this.querySelectorAll('.tab'));
    var i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    to = (to + tabs.length) % tabs.length;
    tabs[to].focus();
    pickMonth(tabs[to].getAttribute('data-month'));
  });

  function inMonth() { return feed.scripts.filter(function (s) { return s.period === month; }); }
  /* The month: its scripts as a list; one opens on its own. A month of one
     script opens it straight away. */
  function paintList() {
    var box = $('vsContent');
    var list = inMonth();
    box.innerHTML = '';
    var cur = open && list.filter(function (s) { return s.id === open; })[0];
    if (list.length === 1) cur = list[0];
    if (cur) box.appendChild(openView(cur, list));
    else box.appendChild(index(list));
    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
    if (window.ADspaceGuide) window.ADspaceGuide.offer('script', GUIDE);
  }
  function index(list) {
    var el = document.createElement('section');
    el.className = 'panel vs-index';
    el.innerHTML = list.map(function (s) {
      var when = [day(s.shoot_on, 'ahead'), time(s.shoot_time)].filter(Boolean).join(', ');
      return '<button class="vs-pick" type="button" data-id="' + esc(s.id) + '">' +
        '<span class="vs-pick-name"><b>' + esc(label(s)) + '</b><small>' + esc(KIND_WORD[s.kind] || '') + '</small></span>' +
        '<span class="vs-pick-state">' + (when ? esc(when) : '<span class="mute">Not set</span>') + '</span>' + CHEV + '</button>';
    }).join('');
    Array.prototype.forEach.call(el.querySelectorAll('.vs-pick'), function (b) {
      b.addEventListener('click', function () { show(b.getAttribute('data-id'), true); });
    });
    return el;
  }
  /* One script on its own: the way back to the list, where it stands in the
     month, Previous and Next (a sideways swipe on a phone), then the script. */
  function openView(s, list) {
    var wrap = document.createElement('div');
    wrap.className = 'vs-open';
    var i = list.indexOf(s);
    if (list.length > 1) {
      wrap.setAttribute('data-swipe-prev', 'vsPrev');
      wrap.setAttribute('data-swipe-next', 'vsNext');
      var bar = document.createElement('div');
      bar.className = 'vs-openbar';
      bar.innerHTML = '<button class="backlink vs-back" type="button" id="vsAll">' + BACK + 'All scripts</button>' +
        /* Previous, where it stands, Next: the order the review page's
           canvas reads (SCRIPTPAGE-4). */
        '<span class="vs-steps">' +
        '<button class="btn btn-sm" type="button" id="vsPrev"' + (i > 0 ? '' : ' disabled') + '>Previous</button>' +
        '<span class="vs-pos">' + (i + 1) + ' of ' + list.length + '</span>' +
        '<button class="btn btn-sm" type="button" id="vsNext"' + (i < list.length - 1 ? '' : ' disabled') + '>Next</button></span>';
      wrap.appendChild(bar);
      bar.querySelector('#vsAll').addEventListener('click', function () {
        if (pushed) { history.back(); return; }
        open = null;
        history.replaceState(null, '', location.pathname + location.search);
        paintList();
      });
      bar.querySelector('#vsPrev').addEventListener('click', function () { if (i > 0) show(list[i - 1].id, false); });
      bar.querySelector('#vsNext').addEventListener('click', function () { if (i < list.length - 1) show(list[i + 1].id, false); });
    }
    wrap.appendChild(video(s));
    return wrap;
  }
  /* Open a script: from the list it is a step Back can undo; Previous and
     Next replace it. Each opens at its top. */
  function show(id, fromList) {
    open = id;
    if (fromList) { history.pushState({ vs: id }, '', '#' + id); pushed = true; }
    else history.replaceState({ vs: id }, '', '#' + id);
    paintList();
    window.ADspaceChrome.underHead($('vsContent'), true);
  }
  window.addEventListener('popstate', function () {
    if (!feed) return;
    var id = location.hash.replace(/^#/, '');
    var s = id && feed.scripts.filter(function (x) { return x.id === id; })[0];
    open = s ? s.id : null;
    if (!s) pushed = false;
    if (s && s.period !== month) { month = s.period; paintMonths(); }
    paintList();
  });

  function factsOf(s) {
    var f = [['Platform', s.platform ? API.platformWord(s.platform) : ''], ['Language', s.language === 'Malay' ? 'Bahasa Melayu' : s.language],
             ['Aspect ratio', s.aspect], ['Video length', s.length_seconds ? s.length_seconds + ' seconds' : ''],
             ['Shooting date', [day(s.shoot_on, 'ahead'), time(s.shoot_time)].filter(Boolean).join(', ')],
             ['Venue', s.venue], ['Estimated duration', dur(s.duration_minutes)], ['Cast', s.cast_names]];
    var ref = s.reference_url
      ? '<div class="vs-ref"><dt>Reference video</dt><dd><a class="plink" href="' + esc(s.reference_url) +
        '" target="_blank" rel="noopener">' + '<span class="vs-ref-url">' + esc(s.reference_url.replace(/^https:\/\//, '')) + '</span>' + OUT + '</a></dd></div>'
      : '';
    return '<dl class="facts vs-facts">' + f.map(function (x) {
      return '<div><dt>' + esc(x[0]) + '</dt><dd>' + (x[1] ? esc(x[1]) : '<span class="mute">Not set</span>') + '</dd></div>';
    }).join('') + ref + '</dl>';
  }
  /* A scene's timing and camera on one line over what is seen, the
     on-screen text and the sound under it (2026-11-05). */
  function clockOf(n) { n = Number(n); return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2); }
  function shotCell(sc) {
    var t = sc.t_from == null && sc.t_to == null ? ''
      : (sc.t_from == null ? '' : clockOf(sc.t_from)) + (sc.t_to == null ? '' : '\u2013' + clockOf(sc.t_to));
    var cam = [t, sc.shot_size, sc.angle, sc.camera_move].filter(Boolean).join(' \u00b7 ');
    return (cam ? '<span class="vs-cam">' + esc(cam) + '</span>' : '') + esc(sc.visual || '') +
      (sc.on_screen ? '<span class="vs-extra"><b>On-screen text</b> ' + esc(sc.on_screen) + '</span>' : '') +
      (sc.sound ? '<span class="vs-extra"><b>Sound</b> ' + esc(sc.sound) + '</span>' : '');
  }
  var PLAN = [['core_message', 'Core message'], ['hook', 'Hook (0 to 3 seconds)'], ['concept', 'Concept'], ['cta', 'Call to action in the video'],
              ['cast', 'Cast roles'], ['locations', 'Locations'], ['props', 'Props'], ['music', 'Music mood']];
  function planOf(s) {
    var p = s.plan || {};
    var rows = PLAN.filter(function (x) { return p[x[0]]; });
    if (!rows.length) return '';
    return '<section class="vs-block"><h4 class="fsec-h">Plan</h4><dl class="vs-plan">' + rows.map(function (x) {
      return '<div><dt>' + esc(x[1]) + '</dt><dd>' + esc(p[x[0]]) + '</dd></div>';
    }).join('') + '</dl></section>';
  }
  /* A scene's picture (2026-11-18; the user: "it should show the
     drawings"): the console's best picture, the photo's small copy, else
     the frame drawn with AI, else a picture drawn before, else the sketch
     from its shot (js/frames.js); white in both themes. */
  var FR = window.ADspaceFrames;
  function picOf(sc, aspect) {
    var img = function (src) { return '<span class="vs-pic-box"><img src="' + esc(src) + '" alt="" loading="lazy" decoding="async"></span>'; };
    if (/^data:image\//.test(sc.photo_thumb || '')) return img(sc.photo_thumb);
    var drawn = sc.ai_frame && FR ? FR.draw(sc.ai_frame, aspect) : '';
    if (drawn) return '<span class="vs-pic-box">' + drawn + '</span>';
    if (/^data:image\//.test(sc.ai_thumb || '')) return img(sc.ai_thumb);
    var f = FR ? FR.svg(sc, aspect) : '';
    return f ? '<span class="vs-pic-box">' + f + '</span>' : '';
  }
  function scenesOf(s) {
    var two = s.kind === 'scenes';
    var pics = s.scenes.map(function (sc) { return picOf(sc, s.aspect); });
    var any = pics.some(Boolean);
    var head = '<div class="crm-head vs-scene"><span>#</span>' + (any ? '<span>Picture</span>' : '') + '<span>' + (two ? 'Visual' : 'Scene') + '</span>' +
      (two ? '<span>Script</span>' : '') + '</div>';
    return '<section class="vs-block"><h4 class="fsec-h">Scenes</h4>' +
      '<div class="crm-table vs-scenes is-read' + (two ? ' is-two' : '') + (any ? ' has-pics' : '') + '">' + head +
      (s.scenes.length ? s.scenes.map(function (sc, i) {
        return '<div class="vs-scene"><span class="vs-n">' + (i + 1) + '</span>' +
          (any ? '<span class="vs-pic">' + pics[i] + '</span>' : '') +
          '<span class="vs-text vs-vis">' + shotCell(sc) + '</span>' +
          (two ? '<span class="vs-text vs-line">' + esc(sc.line || '') + '</span>' : '') + '</div>';
      }).join('') : '<p class="vs-empty">No scenes.</p>') + '</div></section>';
  }

  /* One video: its facts card headed by its code and title over its type,
     as the console's record heads it (2026-10-31, VS-2: the head stood bare
     on the ground between the strip and the card), then its script card. */
  function video(s) {
    var el = document.createElement('section');
    el.className = 'vs-video';
    el.setAttribute('data-id', s.id);
    var html = '<div class="panel vs-card"><div class="vs-cardhead"><div class="vs-cardwho"><h3>' + esc(label(s)) + '</h3><p>' +
      esc(KIND_WORD[s.kind] || '') + '</p></div></div>' + factsOf(s) + '</div>';
    var body = planOf(s);
    if (CONTEXT_WORD[s.kind]) {
      body += '<section class="vs-block"><h4 class="fsec-h">' + esc(CONTEXT_WORD[s.kind]) + '</h4><p class="vs-prose">' +
        (s.context ? esc(s.context) : '<span class="mute">Not written</span>') + '</p></section>';
    }
    body += scenesOf(s);
    if (s.kind === 'story') {
      body += '<section class="vs-block"><h4 class="fsec-h">Voice-over</h4><p class="vs-prose">' +
        (s.vo ? esc(s.vo) : '<span class="mute">Not written</span>') + '</p></section>';
    }
    if (s.remarks) body += '<section class="vs-block"><h4 class="fsec-h">Notes</h4><p class="vs-prose">' + esc(s.remarks) + '</p></section>';
    html += '<div class="panel vs-card">' + body + '</div>';
    el.innerHTML = html;
    return el;
  }

  function load() {
    if (!token || !API || !API.configured) { cover(W.notFound, W.notFoundText); return; }
    /* A script's platform is a key, read as its word from Settings' one
       list (`ADspaceAPI.platforms`), read beside it; a refused read leaves
       it as held. */
    var plats = API.platforms().catch(function () { return []; });
    API.client.rpc('get_scripts', { p_token: token }).then(function (r) { return plats.then(function () { return r; }); }).then(function (r) {
      if (r.error) throw r.error;
      var data = r.data || {};
      /* Too many keys tried from this address (KEY TRIES, 2026-12-10). */
      if (data.error === 'locked') { cover(W.lockedTitle, window.ADspaceWords.lockedLine(W, data.minutes, W.keyLockedText)); return; }
      if (data.error) { cover(W.notFound, W.notFoundText); return; }
      feed = data;
      feed.scripts = feed.scripts || [];
      document.title = (feed.client && feed.client.name ? feed.client.name + ' ' : '') + 'Video Scripts by ' + AGENCY.trading_name;
      if ($('clientName') && feed.client) $('clientName').textContent = feed.client.name;
      if (!feed.scripts.length) { cover(W.noScripts, W.noScriptsText); return; }
      $('cover').hidden = true;
      var id = location.hash.replace(/^#/, '');
      var at = id && feed.scripts.filter(function (x) { return x.id === id; })[0];
      if (at) { month = at.period; open = at.id; }
      paintHead();
      paintMonths();
      paintList();
    }).catch(function () { cover(W.failTitle, W.failText); });
  }

  load();
})();

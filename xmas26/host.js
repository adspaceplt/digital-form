/* The host console (XMAS2026): the portal's own session (the same
   origin's sign-in, read, never a second one), the event admin's alone.
   A strip at the top (the top of the tree, the live figures, Intake, the
   TV's music keys, Reveal winner, Settings); Settings opens the schedule,
   the tree's pace, the load, the music, the guests and the event's data;
   below, every drawing, newest first, 60 more as the reader nears the end,
   each with its ⋯. */
(function () {
  var X = window.Xmas, C = window.ADSPACE_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var sb = window.supabase.createClient(X.url, X.key, { db: { schema: X.schema } });
  var data = null, filter = 'all', busy = false, tracks = [];
  /* The grid: every drawing loaded, newest first; new ones held while the reader is scrolled down. */
  var items = [], held = [], pages = 1, done = false, more = false, gen = 0;

  Array.prototype.forEach.call(document.querySelectorAll('[data-mark]'), function (el) { el.innerHTML = X.wordmarkImg('hs-logo'); });
  function view(id) { ['sign', 'denied', 'host'].forEach(function (v) { $(v).hidden = v !== id; }); }
  function bar(text, err, undo) {
    var b = $('bar');
    b.hidden = !text;
    b.className = 'hs-bar' + (err ? ' is-err' : '');
    b.textContent = text || '';
    if (undo) {
      var u = document.createElement('button');
      u.type = 'button'; u.className = 'hs-btn'; u.textContent = 'Undo'; u.style.marginLeft = '12px'; u.style.height = '28px';
      u.addEventListener('click', function () { bar(''); undo(); });
      b.appendChild(u);
    }
  }
  var SAID = { denied: 'You do not have permission to do this. Please ask an admin.', 'not-found': 'This ornament no longer exists.',
    hidden: 'Restore the ornament first.', revealed: 'Reopen the tree first.', empty: 'The tree has no ornaments to reveal.',
    bad: 'Enter a valid date and time.', 'bad-email': 'Enter a valid email address.',
    'mail-not-set-up': 'Email is not set up yet. Please contact an admin.', 'no-code': 'The master code is not set. Please contact an admin.',
    'code-needed': 'Enter the master code.', locked: 'Too many attempts. Try again in 15 minutes.', 'no-template': 'The email template is not available at the moment. Please contact an admin.' };
  var said = function (code) { return SAID[code] || 'Not saved. Please try again.'; };
  /* A refusal of the master code, with the tries left. */
  function codeSaid(e) { return e && e.error === 'wrong-code' ? 'The master code is incorrect. ' + e.left + (e.left === 1 ? ' attempt' : ' attempts') + ' left.' : e && SAID[e.error] || 'Not deleted. Please try again.'; }

  /* The agency's clock for every time typed and drawn. */
  function parts(iso) {
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: X.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
    return { day: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
  }
  function zoneOffset(day) {
    var probe = new Date(day + 'T12:00:00Z'), p = parts(probe.toISOString());
    var m = Math.round((Date.parse(p.day + 'T' + p.time + ':00Z') - probe.getTime()) / 60000), s = m < 0 ? '-' : '+'; m = Math.abs(m);
    return s + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }
  function at(day, time) { return day + 'T' + time + ':00' + zoneOffset(day); }
  /* A time on the party's evening: the next morning where it is before the party's start. */
  function onEvening(time, partyIso) {
    if (!time) return null;
    var p = parts(partyIso), iso = at(p.day, time);
    if (Date.parse(iso) < Date.parse(partyIso)) {
      var d = new Date(Date.parse(p.day + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
      iso = at(d, time);
    }
    return iso;
  }

  var EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[A-Za-z]{2,}$/;

  /* ---- The console ------------------------------------------------------ */
  function rpc(fn, args) {
    return sb.rpc(fn, args || {}).then(function (r) {
      if (r.error) throw { error: /permission|jwt/i.test(r.error.message) ? 'denied' : 'failed' };
      if (r.data && r.data.error) throw r.data;
      return r.data;
    });
  }
  /* One read at a time: a read asked for while one runs waits for it and
     runs once after, however many were asked for. */
  var reading = null, again = false;
  function load() {
    if (reading) { again = true; return reading.then(function () { return reading || Promise.resolve(); }); }
    var g = gen;
    reading = rpc('host', { p_filter: filter, p_page: 0 }).then(function (d) { if (g !== gen) { again = true; return; } data = d; merge(d.drawings || []); render(); }).catch(function (e) {
      if (e && e.error === 'denied') view('denied'); else bar('Unable to load. Please try again.', true);
    }).then(function () {
      reading = null;
      if (again) { again = false; return load(); }
    });
    return reading;
  }
  var formTouched = false, musicTouched = false, preTouched = false;
  function render() {
    var d = data, list = d.drawings || [], top = (d.tree || [])[0];
    view('host');
    var before = Date.parse(d.party_at) > Date.parse(d.now), closed = d.close_at && Date.parse(d.close_at) <= Date.parse(d.now);
    var st = $('liveState');
    st.className = 'hs-state' + (d.reveal_at || closed ? ' is-off' : d.paused || before ? ' is-wait' : '');
    st.querySelector('span').textContent = d.reveal_at ? 'Revealed' : closed ? 'Closed' : d.paused ? 'Paused' : before ? 'Counting down' : 'Live';
    if (document.activeElement !== $('wait')) $('wait').value = d.wait_secs;
    $('waitVal').textContent = $('wait').value + ' s';
    Array.prototype.forEach.call($('intake').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-in') === d.intake ? 'true' : 'false'); });
    var L = d.load || {};
    var dot = function (v, ok, near) { return v == null ? 'is-off' : v <= ok ? 'is-ok' : v <= near ? 'is-wait' : 'is-late'; };
    var rows = [['Tree changes every', d.beat_secs + ' s', 'is-ok'], ['Active phones (last 5 minutes)', L.active, 'is-ok'],
      ['Current wait', (L.wait == null ? d.wait_secs : L.wait) + ' s', dot(L.wait, 30, 60)],
      ['Drawings in the last minute', L.last_minute, 'is-ok'], ['Drawings in queue', L.queue, dot(L.queue, 5, 20)],
      ['Time to appear (median)', L.median_secs == null ? '—' : L.median_secs + ' s', dot(L.median_secs, 30, 60)],
      ['Refused, last 5 minutes', L.refused, dot(L.refused, 20, 60)], ['Failed uploads, last 5 minutes', L.failed, dot(L.failed, 0, 3)]];
    var figs = [['Last minute', L.last_minute, 'is-ok'], ['In queue', L.queue, dot(L.queue, 5, 20)],
      ['Time to appear', L.median_secs == null ? '—' : L.median_secs + ' s', dot(L.median_secs, 30, 60)]];
    $('figs').innerHTML = figs.map(function (r) { return '<div><dd><i class="hs-dot ' + r[2] + '" aria-hidden="true"></i>' + X.esc(r[1] == null ? 0 : r[1]) + '</dd><dt>' + r[0] + '</dt></div>'; }).join('');
    $('loadFacts').innerHTML = rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd><i class="hs-dot ' + r[2] + '" aria-hidden="true"></i>' + X.esc(r[1] == null ? 0 : r[1]) + '</dd>'; }).join('');
    $('testMode').checked = !!d.test_mode;
    $('approveMode').checked = !!d.approve; $('liteMode').checked = !!d.lite;
    heldOn = !!d.approve; if (!heldOn && !heldN) $('heldCard').hidden = true;
    $('purgeTest').hidden = !d.tests;
    $('purgeTest').textContent = 'Delete test data (' + d.tests + ')';
    var gs = d.guests || [];
    $('guests').innerHTML = gs.length ? gs.map(function (g) {
      return '<li><span>' + X.esc(g.name) + '</span><span class="hs-mute">' + g.count + '</span><span class="hs-mute">' + (g.downloads ? 'Downloaded' : g.mailed ? 'Sent' : '') + '</span></li>';
    }).join('') : '<li class="hs-mute">No guests.</li>';
    $('revealBtn').textContent = d.reveal_at ? 'Reopen the tree' : 'Reveal winner';
    $('revealBtn').classList.toggle('hs-primary', !d.reveal_at);
    $('mailBtn').hidden = !d.to_mail;
    $('topDisc').hidden = !top;
    $('topDisc').innerHTML = top ? '<img alt="' + X.esc('A drawing by ' + top.name) + '" src="' + X.esc(X.pic(top.thumb)) + '">' : '';
    $('topName').textContent = top ? top.name : 'No ornaments';
    skew = Date.parse(d.now) - Date.now();
    pinLine();
    $('releaseBtn').hidden = !d.pinned;
    $('fCount').textContent = d.count; $('fPeople').textContent = d.people; $('fHidden').textContent = d.hidden;
    if (document.activeElement !== $('beat')) $('beat').value = d.beat_secs;
    beatText();
    var ds = d.draws || [];
    $('draws').innerHTML = ds.length ? ds.map(function (x) {
      return '<li><span class="hs-drawdisc"><img alt="" src="' + X.esc(X.pic(x.thumb)) + '"></span><span>' + X.esc(x.name) + '</span>' +
        '<span class="hs-mute">' + X.esc(x.kind === 'win' ? 'Winner' : x.kind === 'pin' ? 'Pinned' + (x.by ? ' by ' + x.by : '') + ', ' + (x.secs ? lasting(x.secs) : 'until released') : x.kind === 'release' ? 'Released' : X.time(x.at)) + '</span></li>';
    }).join('') : '<li class="hs-mute">No top ornaments yet.</li>';
    if (!formTouched) {
      var p = parts(d.party_at); $('partyDay').value = p.day; $('partyTime').value = p.time;
      $('closeTime').value = d.close_at ? parts(d.close_at).time : '';
      $('revealTime').value = d.reveal_plan ? parts(d.reveal_plan).time : '';
      $('revealAuto').value = d.reveal_auto ? '1' : '0';
    }
    if (!preTouched) {
      var pw = d.pre || {};
      $('preT1').value = pw.title1 || ''; $('preT2').value = pw.title2 || ''; $('preLine').value = pw.line || '';
    }
    if (!musicTouched) {
      var m = d.music || {};
      $('ytLink').value = (m.yt && m.yt.url) || '';
      $('shuffle').checked = m.shuffle !== false;
      tracks = (m.tracks || []).slice();
      drawTracks(); ytFound();
    }
    var counts = { all: d.all, tree: d.on_tree, hidden: d.hidden };
    var names = { all: 'All', tree: 'On the tree', hidden: 'Hidden' };
    Array.prototype.forEach.call($('filter').children, function (b) {
      var f = b.getAttribute('data-f');
      b.textContent = names[f] + ' ' + counts[f];
      b.setAttribute('aria-selected', f === filter ? 'true' : 'false');
    });
    drawItems();
  }
  $('filter').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.getAttribute('data-f') === filter) return;
    filter = b.getAttribute('data-f'); gen++; items = []; held = []; pages = 1; done = false; $('items').innerHTML = ''; load();
  });

  /* ---- The grid: keyed, so a read moves no figure the reader is looking at */
  function byId(list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; }
  function stripBottom() { var r = $('strip').getBoundingClientRect(); return getComputedStyle($('strip')).position === 'sticky' ? Math.max(0, r.bottom) : 0; }
  function atTop() { return !items.length || $('items').getBoundingClientRect().top >= stripBottom() - 4; }
  /* Page one, read again: at the top it replaces the head of the list; scrolled
     down, a drawing already shown is updated in place and a new one is held. */
  function merge(list) {
    var fresh = byId(list);
    if (atTop()) {
      var last = list.length ? list[list.length - 1].at : null;
      items = list.concat(items.filter(function (x) { return !fresh[x.id] && last && x.at < last; }));
      held = [];
      if (list.length < 60 && items.length === list.length) done = true;
      return;
    }
    var have = byId(items), wait = byId(held), add = [];
    list.forEach(function (x) {
      if (have[x.id]) { for (var k in x) have[x.id][k] = x[k]; }
      else if (wait[x.id]) { for (var j in x) wait[x.id][j] = x[j]; }
      else add.push(x);
    });
    held = add.concat(held);
  }
  function fig(x, topId) {
    var meta = x.state === 'hidden' ? 'Hidden' : x.id === topId ? 'On top' : X.time(x.at);
    return '<figure class="hs-item' + (x.state === 'hidden' ? ' is-hidden' : '') + (x.id === topId ? ' is-top' : '') + '" data-id="' + x.id + '">' +
      '<div class="hs-discwrap"><div class="hs-disc"><img loading="lazy" decoding="async" width="96" height="96" alt="' + X.esc('A drawing by ' + x.name) + '" src="' + X.esc(X.pic(x.thumb)) + '"></div>' +
      '<button type="button" class="hs-more" aria-label="' + X.esc('More for ' + x.name) + '" aria-haspopup="menu">' +
      '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="19" cy="12" r="1.8"></circle></svg></button></div>' +
      '<figcaption>' + X.esc(x.name) + (x.no ? ' <span class="hs-mute">' + X.no(x.no) + '</span>' : '') + '</figcaption><span class="hs-mute">' + meta + '</span></figure>';
  }
  function drawItems() {
    var box = $('items'), topId = data && (data.tree || [])[0] && data.tree[0].id, el = {}, prev = null;
    Array.prototype.forEach.call(box.children, function (f) { el[f.getAttribute('data-id')] = f; });
    items.forEach(function (x) {
      var sig = x.state + '|' + (x.id === topId) + '|' + x.at + '|' + x.thumb + '|' + x.name + '|' + x.no, f = el[x.id];
      if (!f || f.getAttribute('data-sig') !== sig) {
        var t = document.createElement('div'); t.innerHTML = fig(x, topId);
        var n = t.firstChild; n.setAttribute('data-sig', sig);
        if (f) { if (f.contains(document.activeElement)) { f.className = n.className; f.setAttribute('data-sig', sig); f.lastChild.textContent = n.lastChild.textContent; n = f; } else box.replaceChild(n, f); }
        f = n;
      }
      delete el[x.id];
      var want = prev ? prev.nextSibling : box.firstChild;
      if (want !== f) box.insertBefore(f, want);
      prev = f;
    });
    for (var k in el) el[k].remove();
    var counts = { all: data.all, tree: data.on_tree, hidden: data.hidden };
    if (items.length >= (counts[filter] || 0)) done = true;
    $('empty').hidden = items.length > 0;
    $('empty').textContent = filter === 'hidden' ? 'No hidden ornaments.' : 'No ornaments.';
    $('newPill').hidden = !held.length;
    $('newPill').textContent = 'Show ' + held.length + ' new';
    placePill();
    $('moreText').textContent = more ? 'Loading…' : $('moreRetry').hidden ? '' : 'Not loaded.';
    if (!more) nearEnd();
  }
  function flush() {
    if (!held.length) return;
    var have = byId(items);
    items = held.filter(function (x) { return !have[x.id]; }).concat(items); held = [];
    drawItems();
  }
  $('newPill').addEventListener('click', function () {
    flush();
    var y = $('items').closest('.hs-all').getBoundingClientRect().top + window.pageYOffset - stripBottom() - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  });
  function placePill() { if (!$('newPill').hidden) $('newPill').style.top = (stripBottom() + 12) + 'px'; }
  /* The next 60, read as the reader nears the end: one read at a time. */
  function nearEnd() {
    if (done || more || reading || !items.length || !$('moreRetry').hidden) return;
    if ($('moreRow').getBoundingClientRect().top > window.innerHeight + 800) return;
    more = true; $('moreText').textContent = 'Loading…';
    var g = gen;
    rpc('host', { p_filter: filter, p_page: pages }).then(function (d) {
      if (g !== gen) return;
      var list = d.drawings || [], have = byId(items.concat(held));
      items = items.concat(list.filter(function (x) { return !have[x.id]; }));
      pages++;
      if (list.length < 60) done = true;
    }).catch(function () { if (g === gen) $('moreRetry').hidden = false; }).then(function () {
      more = false; if (data) drawItems();
    });
  }
  /* Find by number: in All, reading 60 more at a time until it is loaded. */
  function readMore() {
    if (done) return Promise.resolve(false);
    var g = gen;
    return rpc('host', { p_filter: filter, p_page: pages }).then(function (d) {
      if (g !== gen) return false;
      var list = d.drawings || [], have = byId(items.concat(held));
      items = items.concat(list.filter(function (x) { return !have[x.id]; }));
      pages++; if (list.length < 60) done = true;
      return true;
    });
  }
  $('findForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = parseInt(String($('findNo').value).replace(/\D/g, ''), 10);
    if (!n) { bar('Enter an ornament number.', true); return; }
    var start = filter === 'all' ? Promise.resolve() : (function () {
      filter = 'all'; gen++; items = []; held = []; pages = 1; done = false; $('items').innerHTML = ''; return load();
    })();
    function look() {
      var hit = items.filter(function (x) { return x.no === n; })[0];
      if (hit) {
        drawItems();
        var f = $('items').querySelector('[data-id="' + hit.id + '"]');
        Array.prototype.forEach.call($('items').querySelectorAll('.is-found'), function (o) { o.classList.remove('is-found'); });
        f.classList.add('is-found'); f.scrollIntoView({ block: 'center' }); f.querySelector('.hs-more').focus({ preventScroll: true });
        bar('');
        return Promise.resolve();
      }
      if (done) { drawItems(); bar('No ornament ' + X.no(n) + '.', true); return Promise.resolve(); }
      bar('Finding ' + X.no(n) + '…');
      return readMore().then(look);
    }
    start.then(function () { flush(); return look(); }).catch(function () { bar('Unable to load. Please try again.', true); });
  });
  $('moreRetry').addEventListener('click', function () { this.hidden = true; $('moreText').textContent = ''; nearEnd(); });
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () { ticking = false; if (!data) return; placePill(); if (held.length && atTop()) flush(); else nearEnd(); });
  }, { passive: true });
  window.addEventListener('resize', function () { if (data) nearEnd(); });

  /* ---- Settings: shut by default; the choice kept on this device ---------- */
  var SET = 'xmas26-host-settings';
  function setOpen(on) {
    $('panel').hidden = !on; $('setBtn').setAttribute('aria-expanded', on ? 'true' : 'false');
    try { localStorage.setItem(SET, on ? '1' : '0'); } catch (e) { /* kept for this visit */ }
  }
  (function () { var on = false; try { on = localStorage.getItem(SET) === '1'; } catch (e) { /* shut */ } setOpen(on); })();
  $('setBtn').addEventListener('click', function () { setOpen($('panel').hidden); });

  function act(p, okText) {
    if (busy) return Promise.resolve(false);
    busy = true;
    return p.then(function () { if (okText) bar(okText); return load(); }).then(function () { return true; })
      .catch(function (e) { bar(said(e && e.error), true); return false; })
      .then(function (r) { busy = false; return r; });
  }
  $('wait').addEventListener('input', function () { $('waitVal').textContent = this.value + ' s'; });
  $('wait').addEventListener('change', function () { act(rpc('save', { p: { wait_secs: +this.value } }), 'Wait set to ' + this.value + ' s.'); });
  $('intake').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) act(rpc('save', { p: { intake: b.getAttribute('data-in') } })); });
  $('approveMode').addEventListener('change', function () {
    act(rpc('look_set', { p: { approve: this.checked } }), this.checked ? 'New drawings now wait for your approval.' : 'New drawings go straight to the tree.').then(heldLook);
  });
  $('liteMode').addEventListener('change', function () {
    act(rpc('look_set', { p: { lite: this.checked } }), this.checked ? 'The TV is in low-power mode.' : 'The TV is back to the full look.');
  });
  $('testMode').addEventListener('change', function () { act(rpc('save', { p: { test_mode: this.checked } }), this.checked ? 'Test mode is on. New drawings stay off the tree.' : 'Test mode is off.'); });
  $('purgeTest').addEventListener('click', function () {
    ask('Delete test data?', 'Every drawing made in test mode will be deleted. This cannot be undone.', 'Delete', true).then(function (yes) {
      if (!yes) return;
      rpc('purge_test').then(function (r) {
        var paths = [];
        (r.ids || []).forEach(function (id) { paths.push('d/' + id + '.png', 't/' + id + '.png'); });
        var go = Promise.resolve();
        for (var i = 0; i < paths.length; i += 100) (function (c) { go = go.then(function () { return sb.storage.from(X.bucket).remove(c); }); })(paths.slice(i, i + 100));
        return go;
      }).then(function () { bar('Deleted.'); load(); }).catch(function () { bar('Not deleted. Please try again.', true); });
    });
  });
  /* The pin's line: Pinned, with the time left on a timed pin. */
  var skew = 0;
  function lasting(secs) { return secs % 60 ? secs + ' s' : secs / 60 + ' min'; }
  function pinLine() {
    var d = data, top = d && (d.tree || [])[0];
    if (!d) return;
    if (!d.pinned) { $('topSince').textContent = top && d.top_since ? 'On top since ' + X.time(d.top_since) : ''; return; }
    if (!d.pinned.until) { $('topSince').textContent = 'Pinned'; return; }
    var left = Math.max(0, Math.ceil((Date.parse(d.pinned.until) - Date.now() - skew) / 1000));
    $('topSince').textContent = 'Pinned · ' + Math.floor(left / 60) + ':' + ('0' + left % 60).slice(-2) + ' left';
  }
  setInterval(pinLine, 1000);
  function beatText() {
    var v = +$('beat').value;
    $('beatVal').textContent = v + ' s';
    $('beatHint').textContent = 'Each ornament shows for about ' + v * 17 + ' s';
  }
  $('beat').addEventListener('input', beatText);
  $('releaseBtn').addEventListener('click', function () { if (data.pinned) act(rpc('act', { p_id: data.pinned.id, p_act: 'release' }), 'The next new drawing will take the top.'); });
  $('beat').addEventListener('change', function () { act(rpc('save', { p: { beat_secs: +this.value } }), 'Tree changes every ' + this.value + ' s.'); });
  ['partyDay', 'partyTime', 'closeTime', 'revealTime', 'revealAuto'].forEach(function (id) { $(id).addEventListener('input', function () { formTouched = true; }); });
  /* The TV's words before the tree opens (2026-12-03). */
  ['preT1', 'preT2', 'preLine'].forEach(function (id) { $(id).addEventListener('input', function () { preTouched = true; }); });
  $('preSave').addEventListener('click', function () {
    if (!$('preT1').value.trim()) { bar('Enter a title.', true); return; }
    act(rpc('pre_set', { p: { title1: $('preT1').value, title2: $('preT2').value, line: $('preLine').value } }))
      .then(function (ok) { if (ok) { preTouched = false; savedHere('preSaved'); } });
  });
  $('schedSave').addEventListener('click', function () {
    var day = $('partyDay').value, t = $('partyTime').value;
    if (!day || !t) { bar('Enter the date and time the party starts.', true); return; }
    var party = at(day, t);
    var p = { party_at: party, close_at: onEvening($('closeTime').value, party), reveal_plan: onEvening($('revealTime').value, party),
      reveal_auto: $('revealAuto').value === '1' && !!$('revealTime').value };
    act(rpc('save', { p: p })).then(function (ok) { if (ok) { formTouched = false; savedHere('schedSaved'); } });
  });
  $('revealBtn').addEventListener('click', function () {
    if (data.reveal_at) { act(rpc('reveal', { p_on: false })); return; }
    ask('Reveal the winner?', data.pinned ? 'A drawing is pinned to the top. The reveal will show it.'
      : 'The big screen counts down from ten. Guests can keep drawing until zero, then the tree closes and the ornament on top wins.', data.pinned ? 'Reveal' : 'Reveal winner', false)
      .then(function (yes) { if (yes) act(rpc('reveal', { p_on: true })); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-remote]'), function (r) {
    r.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var c = b.getAttribute('data-cmd'), name = b.getAttribute('aria-label') || b.textContent;
      rpc('command', { p_cmd: c }).then(function () { bar('Sent to the screen: ' + name + '.'); }).catch(function (x) { bar(said(x && x.error), true); });
    });
  });
  /* The strip's one play key: Pause while the TV says it plays, else Play. */
  var PLAY = '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M7 5v14l11-7z"></path></svg>',
    PAUSE = '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><rect x="6.5" y="5" width="3.6" height="14" rx="1"></rect><rect x="13.9" y="5" width="3.6" height="14" rx="1"></rect></svg>';
  function playKey(playing) {
    var k = $('playBtn');
    k.setAttribute('data-cmd', playing ? 'pause' : 'play');
    k.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
    k.innerHTML = playing ? PAUSE : PLAY;
  }
  /* What the TV last said, and when: no word for 60 seconds is no screen. */
  var tvAt = 0;
  function tvSaid(text) {
    tvAt = Date.now();
    $('musicState').textContent = 'On the TV: ' + text;
    playKey(/^(Playing|Muted)/.test(text));
  }
  function tvCheck() {
    if (tvAt && Date.now() - tvAt < 60000) return;
    $('musicState').textContent = 'On the TV: No screen connected';
    playKey(false);
  }
  /* "Saved." beside the Save that made it, gone after 3 seconds. */
  function savedHere(id) {
    var el = $(id);
    el.textContent = 'Saved.'; el.classList.add('is-on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('is-on'); }, 3000);
  }

  /* ---- Music: a YouTube link first, else the MP3s ----------------------- */
  function parseYt(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return false; }
    var host = u.hostname.replace(/^www\.|^m\./, '');
    var list = u.searchParams.get('list') || '', v = u.searchParams.get('v') || '';
    if (host === 'youtu.be') v = u.pathname.slice(1).split('/')[0];
    else if (host !== 'youtube.com' && host !== 'music.youtube.com') return false;
    if (!v && /^\/(embed|shorts|live)\//.test(u.pathname)) v = u.pathname.split('/')[2] || '';
    if (!/^[A-Za-z0-9_-]{0,64}$/.test(list) || !/^[A-Za-z0-9_-]{0,20}$/.test(v) || (!list && !v)) return false;
    return { url: s, list: list || null, v: v || null };
  }
  function ytFound() {
    var y = parseYt($('ytLink').value);
    $('ytFound').textContent = y === null ? '' : y === false ? 'Enter a YouTube link.' : y.list ? 'Playlist found' : 'Video found';
  }
  $('ytLink').addEventListener('input', function () { musicTouched = true; ytFound(); });
  $('shuffle').addEventListener('change', function () { musicTouched = true; });
  function mins(s) { var m = Math.floor(s / 60), x = Math.round(s % 60); return m + ':' + String(x).padStart(2, '0'); }
  function drawTracks() {
    var total = tracks.reduce(function (a, t) { return a + (t.secs || 0); }, 0), n = tracks.length;
    var h = Math.floor(total / 3600), m = Math.round((total % 3600) / 60);
    $('musicCount').textContent = n ? n + (n === 1 ? ' track' : ' tracks') + ' · ' + (h ? h + ' h ' : '') + String(m).padStart(h ? 2 : 1, '0') + ' min' : 'No tracks';
    $('tracks').innerHTML = tracks.map(function (t, i) {
      return '<li draggable="true" data-i="' + i + '"><span>' + X.esc(t.name) + '</span><span class="hs-mute">' + mins(t.secs || 0) + '</span>' +
        '<button type="button" class="hs-icon" data-rm="' + i + '" aria-label="' + X.esc('Remove ' + t.name) + '">' +
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></li>';
    }).join('');
  }
  var dragFrom = null;
  $('tracks').addEventListener('dragstart', function (e) { var li = e.target.closest('li'); if (!li) return; dragFrom = +li.getAttribute('data-i'); li.classList.add('is-dragging'); });
  $('tracks').addEventListener('dragover', function (e) { e.preventDefault(); });
  $('tracks').addEventListener('drop', function (e) {
    e.preventDefault();
    var li = e.target.closest('li'); if (!li || dragFrom === null) return;
    var to = +li.getAttribute('data-i'), t = tracks.splice(dragFrom, 1)[0];
    tracks.splice(to, 0, t); dragFrom = null; musicTouched = true; drawTracks();
  });
  $('tracks').addEventListener('click', function (e) {
    var b = e.target.closest('[data-rm]'); if (!b) return;
    var t = tracks.splice(+b.getAttribute('data-rm'), 1)[0];
    drawTracks();
    sb.storage.from(X.musicBucket).remove([t.path]).then(function () { saveMusic('Removed ' + t.name + '.'); });
  });
  function saveMusic(okText) {
    var y = parseYt($('ytLink').value);
    if (y === false) { bar('Enter a YouTube link.', true); return Promise.resolve(false); }
    return act(rpc('save', { p: { music: { yt: y, tracks: tracks, shuffle: $('shuffle').checked } } }), okText).then(function (ok) { if (ok) { musicTouched = false; if (!okText) savedHere('musicSaved'); } return ok; });
  }
  $('musicSave').addEventListener('click', function () { saveMusic(); });
  function duration(file) {
    return new Promise(function (ok) {
      var a = new Audio(), u = URL.createObjectURL(file);
      a.preload = 'metadata'; a.src = u;
      a.onloadedmetadata = function () { URL.revokeObjectURL(u); ok(isFinite(a.duration) ? Math.round(a.duration) : 0); };
      a.onerror = function () { URL.revokeObjectURL(u); ok(0); };
    });
  }
  $('musicFile').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []), input = this, done = 0, bad = 0;
    if (!files.length) return;
    musicTouched = true;
    (function next() {
      var f = files.shift();
      if (!f) { input.value = ''; drawTracks(); saveMusic('Added ' + done + (done === 1 ? ' track.' : ' tracks.') + (bad ? ' ' + bad + (bad === 1 ? ' file was' : ' files were') + ' not added. Choose an MP3 file.' : '')); return; }
      if (!/\.mp3$/i.test(f.name)) { bad++; return next(); }
      bar('Adding ' + f.name + '…');
      var path = 'm/' + Date.now().toString(36) + '-' + f.name.replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, '-');
      duration(f).then(function (secs) {
        return sb.storage.from(X.musicBucket).upload(path, f, { contentType: 'audio/mpeg', upsert: false }).then(function (r) {
          if (r.error) { bad++; return; }
          done++; tracks.push({ path: path, name: f.name.replace(/\.mp3$/i, ''), secs: secs });
        });
      }, function () { bad++; }).then(next);
    })();
  });

  /* ---- A drawing's ⋯ and the head's ⋯ ----------------------------------- */
  var menu = $('menu'), menuFor = null;
  function closeMenu() { menu.hidden = true; if (menuFor) menuFor.setAttribute('aria-expanded', 'false'); menuFor = null; }
  function openMenu(btn, items) {
    if (menuFor === btn) { closeMenu(); return; }
    closeMenu();
    menu.innerHTML = items.map(function (it) {
      return it === '-' ? '<hr>' : '<button type="button" role="menuitem" data-k="' + it[0] + '"' + (it[2] ? ' class="hs-danger"' : '') + '>' + it[1] + '</button>';
    }).join('');
    menu.hidden = false;
    var r = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w)), topY = r.bottom + 6;
    if (topY + h > window.innerHeight - 8) topY = Math.max(8, r.top - h - 6);
    menu.style.left = left + 'px'; menu.style.top = topY + 'px';
    menuFor = btn; btn.setAttribute('aria-expanded', 'true');
    menu.querySelector('button').focus();
  }
  document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target) && !(menuFor && menuFor.contains(e.target))) closeMenu(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { var f = menuFor; closeMenu(); if (f) f.focus(); } });
  function fileName(x, n) { return X.fileName(x.name, n, x.no); }
  function save(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  $('items').addEventListener('click', function (e) {
    var b = e.target.closest('.hs-more'); if (!b) return;
    var id = b.closest('.hs-item').getAttribute('data-id');
    var x = items.filter(function (y) { return y.id === id; })[0]; if (!x) return;
    var acts = x.state === 'hidden' ? [['download', 'Download'], '-', ['restore', 'Restore']]
      : (data.pinned && data.pinned.id === x.id ? [['release', 'Release']]
        : [['pin:30', 'On top for 30 seconds'], ['pin:60', 'On top for 1 minute'], ['pin:', 'On top until released']])
        .concat([['next', 'Show on the tree next'], ['download', 'Download'], '-', ['hide', 'Hide', true]]);
    openMenu(b, acts);
    menu.onclick = function (ev) {
      var k = ev.target.closest('button'); if (!k) return;
      k = k.getAttribute('data-k'); closeMenu();
      if (k === 'download') { fetch(X.pic(x.full)).then(function (r) { return r.blob(); }).then(function (bl) { save(bl, fileName(x, 1)); }).catch(function () { bar('Not downloaded. Please try again.', true); }); return; }
      var text = k === 'hide' ? x.name + '’s ornament is hidden.' : k === 'top' ? x.name + '’s ornament is pinned to the top.' : k === 'release' ? 'The next new drawing will take the top.' : k === 'next' ? x.name + '’s ornament will appear on the tree next.' : x.name + '’s ornament is back.';
      if (k.indexOf('pin:') === 0) {
        var secs = k.slice(4) ? +k.slice(4) : null;
        act(rpc('pin', { p_id: x.id, p_secs: secs }), x.name + '’s ornament is on top ' + (secs ? 'for ' + lasting(secs) : 'until released') + '.');
        return;
      }
      act(rpc('act', { p_id: x.id, p_act: k })).then(function (ok) {
        if (!ok) return;
        patch(x, k);
        if (k === 'hide') bar(text, false, function () { act(rpc('act', { p_id: x.id, p_act: 'restore' })).then(function (y) { if (y) patch(x, 'restore'); }); });
        else bar(text);
      });
    };
  });
  /* A drawing past page one is not read again: a hide or restore is drawn where it happened. */
  function patch(x, k) {
    if (k !== 'hide' && k !== 'restore') return;
    x.state = k === 'hide' ? 'hidden' : 'live';
    if ((filter === 'hidden' && k === 'restore') || (filter === 'tree' && k === 'hide')) items = items.filter(function (y) { return y.id !== x.id; });
    drawItems();
  }
  $('testBtn').addEventListener('click', function () { testReceipt(); });
  $('purgeBtn').addEventListener('click', function () { purge(); });

  /* ---- The question with a consequence ---------------------------------- */
  function ask(title, text, yes, danger, field, type) {
    return new Promise(function (ok) {
      $('askTitle').textContent = title; $('askText').textContent = text;
      var y = $('askYes'); y.textContent = yes; y.className = 'hs-btn hs-primary' + (danger ? ' hs-danger' : '');
      var input = null;
      if (field) {
        input = document.createElement('input');
        input.className = 'hs-input'; input.type = type || 'email'; input.id = 'askField'; input.setAttribute('aria-label', field);
        if (type === 'password') { input.autocomplete = 'off'; input.inputMode = 'numeric'; }
        $('askText').appendChild(document.createElement('br'));
        $('askText').appendChild(input);
      }
      $('ask').hidden = false; (input || $('askNo')).focus();
      var done = function (v) { $('ask').hidden = true; y.onclick = $('askNo').onclick = null; ok(v && input ? input.value.trim() : v); };
      y.onclick = function () { done(true); };
      $('askNo').onclick = function () { done(false); };
      $('ask').onkeydown = function (e) { if (e.key === 'Escape') done(false); };
    });
  }

  /* ---- Download all: guest by guest, one picture at a time; streamed to
     the file where the browser can, else gathered then saved. ------------ */
  function allDrawings() {
    var out = [];
    return (function next(p) {
      return rpc('host', { p_filter: 'all', p_page: p }).then(function (d) {
        out = out.concat(d.drawings || []);
        return (d.drawings || []).length === 60 ? next(p + 1) : out;
      });
    })(0);
  }
  $('zipBtn').addEventListener('click', function () {
    var b = this;
    b.disabled = true;
    bar('Preparing…');
    allDrawings().then(function (list) {
      if (!list.length) { bar('No drawings to download.', true); b.disabled = false; return; }
      list.sort(function (a, c) { return a.name === c.name ? (a.at < c.at ? -1 : 1) : (a.name < c.name ? -1 : 1); });
      var sink = window.showSaveFilePicker ? window.showSaveFilePicker({ suggestedName: 'christmas2026-drawings.zip' }).then(function (h) { return h.createWritable(); }).catch(function () { return null; }) : Promise.resolve(null);
      return sink.then(function (w) { return zipAll(list, w); }).then(function (n) {
        bar(n === list.length ? 'Downloaded ' + n + (n === 1 ? ' drawing.' : ' drawings.') : 'Downloaded ' + n + ' of ' + list.length + ' drawings. Please try again for the rest.', n !== list.length);
      });
    }).catch(function () { bar('Not downloaded. Please try again.', true); }).then(function () { b.disabled = false; });
  });
  var CRC = null;
  function crc32(u) {
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var x = 0xffffffff;
    for (var i = 0; i < u.length; i++) x = CRC[(x ^ u[i]) & 0xff] ^ (x >>> 8);
    return (x ^ 0xffffffff) >>> 0;
  }
  function zipAll(list, writable) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0, n = 0, per = {};
    var put = function (u) { if (writable) return writable.write(u); parts.push(u); return Promise.resolve(); };
    var i = 0;
    return (function next() {
      if (i >= list.length) {
        var cd = central.reduce(function (s, p) { return s + p.length; }, 0);
        var e = new DataView(new ArrayBuffer(22));
        e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, cd, true); e.setUint32(16, off, true);
        var tail = central.concat([new Uint8Array(e.buffer)]);
        return tail.reduce(function (p, u) { return p.then(function () { return put(u); }); }, Promise.resolve()).then(function () {
          if (writable) return writable.close();
          save(new Blob(parts, { type: 'application/zip' }), 'christmas2026-drawings.zip');
        }).then(function () { return n; });
      }
      var x = list[i++];
      bar('Preparing ' + i + ' of ' + list.length + '…');
      return fetch(X.pic(x.full)).then(function (r) { if (!r.ok) throw new Error(); return r.arrayBuffer(); }).then(function (buf) {
        var data8 = new Uint8Array(buf), key = x.name;
        per[key] = (per[key] || 0) + 1;
        var nm = enc.encode(fileName(x, per[key])), crc = crc32(data8), sz = data8.length;
        var h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
        h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
        var c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
        c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
        central.push(new Uint8Array(c.buffer), nm);
        off += 30 + nm.length + sz; n++;
        return put(new Uint8Array(h.buffer)).then(function () { return put(nm); }).then(function () { return put(data8); });
      }).catch(function () { /* counted as missing */ }).then(next);
    })();
  }

  /* ---- Thank-you notes and an admin's test receipt ---------------------- */
  $('mailBtn').addEventListener('click', function () {
    var n = data.to_mail;
    ask('Email thank-you notes?', n + (n === 1 ? ' person will receive their drawings.' : ' people will receive their drawings.') + ' Each email address will be deleted once its note is sent.', 'Send', false)
      .then(function (yes) {
        if (!yes) return;
        var b = $('mailBtn'), sent = 0, failed = 0;
        b.disabled = true;
        (function round() {
          bar('Sending ' + (sent + failed + 1) + ' of ' + n + '…');
          sb.functions.invoke('xmas2026', { body: { action: 'mail' } }).then(function (r) {
            var d = r.data || {};
            if (r.error || d.error) { b.disabled = false; bar(SAID[d.error] || 'Not sent. Please try again.', true); return load(); }
            sent += d.sent || 0; failed += d.failed || 0;
            if (d.more) return round();
            b.disabled = false;
            bar('Sent ' + sent + (sent === 1 ? ' thank-you note.' : ' thank-you notes.') + (failed ? ' Not sent ' + failed + '. Please try again in two minutes.' : ''), !!failed);
            load();
          });
        })();
      });
  });
  function testReceipt() {
    ask('Send a test receipt?', 'Three sample receipts will be sent to this address: a winner, a guest with 7 drawings and a guest with 1.', 'Send', false, 'Email address')
      .then(function (to) {
        if (!to) return;
        if (!EMAIL.test(to)) { bar('Enter a valid email address.', true); return; }
        bar('Sending…');
        sb.functions.invoke('xmas2026', { body: { action: 'preview', to: to, guests: [{ name: 'Farah', count: 25, winner: true }, { name: 'Daniel Lee', count: 7 }, { name: 'Siti Aminah', count: 1 }] } })
          .then(function (r) {
            var d = r.data || {};
            if (r.error || d.error) { bar(SAID[d.error] || 'Not sent. Please try again.', true); return; }
            bar('Sent ' + d.sent + ' test receipts to ' + to + '.' + (d.failed ? ' Not sent ' + d.failed + '.' : ''), !!d.failed);
          });
      });
  }

  /* ---- Approve before showing (2026-12-03) --------------------------------
     While it is on, each finished drawing waits here, oldest first; looked
     at every 4 seconds, with those still waiting from before it was off. */
  var heldOn = false, heldN = 0, heldBusy = false;
  function heldLook() {
    if (heldBusy || (!heldOn && !heldN)) return;
    heldBusy = true;
    rpc('held_list').then(function (d) {
      var hs = d.held || [];
      heldN = hs.length;
      $('heldCard').hidden = !heldOn && !heldN;
      $('heldN').textContent = heldN ? String(heldN) : '';
      $('heldItems').innerHTML = hs.length ? hs.map(function (x) {
        return '<figure class="hs-item" data-hid="' + X.esc(x.id) + '"><div class="hs-disc"><img decoding="async" width="96" height="96" alt="' + X.esc('A drawing by ' + x.name) + '" src="' + X.esc(X.pic(x.thumb)) + '"></div>' +
          '<figcaption>' + X.esc(x.name) + (x.no ? ' <span class="hs-mute">' + X.no(x.no) + '</span>' : '') + '</figcaption>' +
          '<div class="hs-heldacts"><button type="button" class="hs-btn hs-btn-sm hs-primary" data-ok="1">Approve</button><button type="button" class="hs-btn hs-btn-sm" data-ok="0">Hide</button></div></figure>';
      }).join('') : '<p class="hs-mute">No drawings waiting.</p>';
    }).catch(function () { /* the next look */ }).then(function () { heldBusy = false; });
  }
  $('heldItems').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ok]'); if (!b) return;
    var f = b.closest('[data-hid]'), ok = b.getAttribute('data-ok') === '1';
    b.disabled = true;
    rpc('approve', { p_id: f.getAttribute('data-hid'), p_ok: ok }).then(function () {
      f.remove(); heldN = Math.max(0, heldN - 1); $('heldN').textContent = heldN ? String(heldN) : '';
      bar(ok ? 'Approved. It goes on the tree next.' : 'Hidden. It stays off the tree.');
      heldLook();
    }).catch(function (x) { b.disabled = false; bar(said(x && x.error), true); });
  });
  setInterval(function () { if (!document.hidden) heldLook(); }, 4000);

  /* ---- The receipt printer (2026-12-03) ---------------------------------
     A guest asks on their phone; the device with Print on this device
     switched on (the laptop the printer is plugged into, kept in this
     browser) takes the queue every 4 seconds and prints each in turn. */
  var PRN = 'xmas2026-printer', printing = false;
  var printOn = function () { try { return localStorage.getItem(PRN) === '1'; } catch (e) { return false; } };
  $('printOn').checked = printOn();
  $('printOn').addEventListener('change', function () {
    try { localStorage.setItem(PRN, this.checked ? '1' : '0'); } catch (e) { /* this visit alone */ }
    bar(this.checked ? 'Receipts will print on this device.' : 'Receipts will no longer print on this device.');
    printLook();
  });
  var PSTATE = { queued: ['Waiting', 'is-wait'], printing: ['Printing', 'is-wait'], printed: ['Printed', 'is-ok'], skipped: ['Skipped', ''] };
  function printList(d) {
    var on = printOn();
    $('printLine').textContent = on ? 'This device prints each receipt as guests ask.' + (d.waiting ? ' ' + d.waiting + ' waiting.' : '')
      : d.printer ? 'Another device is printing.' + (d.waiting ? ' ' + d.waiting + ' waiting.' : '')
      : 'No device is printing. Guests cannot ask for a receipt until one is.';
    var ls = d.list || [];
    $('prints').innerHTML = ls.length ? ls.map(function (r) {
      var st = PSTATE[r.state] || ['', ''];
      return '<li><span>' + X.esc(r.name || '') + '</span><span class="hs-mute">' + X.esc(r.receipt ? 'XMAS26-' + String(r.receipt).padStart(4, '0') : '') + '</span>' +
        '<span><i class="hs-dot ' + st[1] + '" aria-hidden="true"></i> ' + st[0] + '</span>' +
        '<span>' + (r.state === 'queued' ? '<button type="button" class="hs-link" data-pid="' + r.id + '" data-to="skipped">Skip</button>'
          : r.state === 'printing' ? '' : '<button type="button" class="hs-link" data-pid="' + r.id + '" data-to="queued">Print again</button>') + '</span></li>';
    }).join('') : '<li class="hs-mute">No receipts yet.</li>';
  }
  function printLook() {
    if (printing || document.hidden && !printOn()) return;
    var claim = printOn();
    rpc('print_next', { p_claim: claim }).then(function (d) {
      printList(d);
      if (!d.job) return;
      printing = true;
      $('printLine').textContent = 'Printing ' + d.job.name + '’s receipt…';
      return XmasReceipt.print(d.job).then(function () { return rpc('print_done', { p_id: d.job.id, p_state: 'printed' }); })
        .catch(function () { /* taken again after a minute */ })
        .then(function () { printing = false; printLook(); });
    }).catch(function () { printing = false; });
  }
  $('prints').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pid]'); if (!b) return;
    var to = b.getAttribute('data-to');
    rpc('print_done', { p_id: +b.getAttribute('data-pid'), p_state: to }).then(function () {
      bar(to === 'queued' ? 'The receipt will print again.' : 'The receipt is skipped.');
      printLook();
    }).catch(function (x) { bar(said(x && x.error), true); });
  });
  $('printTest').addEventListener('click', function () {
    var ds = [];
    for (var i = 0; i < 7; i++) ds.push({ src: '/xmas26/img/sample-' + (i % 6 + 1) + '.png', no: 40 + i, win: i === 0 });
    XmasReceipt.print({ name: 'Farah', receipt: 9001, count: 7, winner: true, drawings: ds });
  });
  var printT = null;
  function printStart() { if (printT) return; printLook(); printT = setInterval(printLook, 4000); }

  /* ---- Delete event data (an admin's) ----------------------------------- */
  function purge() {
    ask('Delete event data?', 'Every drawing, name, email address, zip and music file will be deleted. Download all first. This cannot be undone. Enter the master code to delete.', 'Delete', true, 'Master code', 'password').then(function (code) {
      if (code === false) return;
      if (!code) { bar(SAID['code-needed'], true); return; }
      var pass = null;
      bar('Deleting…');
      /* The code first: a wrong one deletes no file. */
      rpc('purge_unlock', { p_code: code }).then(function (r) { pass = r.token; }).then(function () { return [[X.bucket, 'd'], [X.bucket, 't'], [X.bucket, 'z'], [X.bucket, 'b'], [X.bucket, 's'], [X.musicBucket, 'm']]
        .reduce(function (p, b) { return p.then(function () { return emptyPrefix(b[1], b[0]); }); }, Promise.resolve()); })
        .then(function () { return rpc('purge', { p_token: pass }); })
        .then(function () { formTouched = musicTouched = false; gen++; items = []; held = []; pages = 1; done = false; bar('Deleted.'); return load(); })
        .catch(function (e) { bar(codeSaid(e), true); });
    });
  }
  function emptyPrefix(prefix, bucket) {
    return sb.storage.from(bucket).list(prefix, { limit: 1000 }).then(function (r) {
      if (r.error) throw r.error;
      var names = (r.data || []).filter(function (o) { return o.id; }).map(function (o) { return prefix + '/' + o.name; });
      if (!names.length) return;
      var go = Promise.resolve();
      for (var i = 0; i < names.length; i += 100) (function (chunk) {
        go = go.then(function () { return sb.storage.from(bucket).remove(chunk).then(function (x) { if (x.error || !(x.data || []).length) throw x.error || new Error('refused'); }); });
      })(names.slice(i, i + 100));
      return go.then(function () { return emptyPrefix(prefix, bucket); });
    });
  }

  /* ---- Start ------------------------------------------------------------ */
  var live = null;
  function start() {
    load().then(function () {
      if (!data || live) return;
      /* One read every 10 seconds while the page is in view; the beat's
         news is the TV's, not the host's. The TV says what it plays; asked
         once on joining. */
      setInterval(function () { if (!busy && !document.hidden) load(); }, 10000);
      live = sb.channel('xmas2026')
        .on('broadcast', { event: 'music' }, function (m) { var t = m && m.payload && m.payload.text; if (t) tvSaid(t); })
        .subscribe(function (st) { if (st === 'SUBSCRIBED') live.send({ type: 'broadcast', event: 'music-ask', payload: {} }); });
      /* The TV reports every 30 seconds; asked again each 30, judged each 10. */
      setInterval(function () { try { if (live.state === 'joined') live.send({ type: 'broadcast', event: 'music-ask', payload: {} }); } catch (e) { /* the next ask */ } }, 30000);
      setInterval(tvCheck, 10000);
      printStart();
    });
  }
  /* The portal's own session; back from signing in there, the page looks again. */
  function check() {
    return sb.auth.getSession().then(function (r) {
      if (r && r.data && r.data.session) { if ($('host').hidden) start(); } else view('sign');
    });
  }
  /* Signed in at /admin/ in this tab or another: the console opens by itself. */
  sb.auth.onAuthStateChange(function (ev, session) { if (session && $('host').hidden) start(); });
  window.addEventListener('storage', function (e) { if (/^sb-.*-auth-token$/.test(e.key || '') && !$('sign').hidden) check(); });
  window.addEventListener('focus', function () { if (!$('sign').hidden) check(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !$('sign').hidden) check(); });
  check();
})();

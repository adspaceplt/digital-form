/* The host console (CHRISTMAS 2026): signed in with the team's own login,
   any active colleague. The top of the tree, every drawing with its ⋯,
   Pause, the party's date and time, the music, Reveal winner, Download all,
   the thank-you notes and Remove event data (an admin's). */
(function () {
  var X = window.Xmas, A = window.ADspaceAgency || {};
  var $ = function (id) { return document.getElementById(id); };
  var zone = A.time_zone || 'Asia/Kuala_Lumpur';
  var sb = window.supabase.createClient(X.url, X.key);
  var data = null, filter = 'all', busy = false;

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
  var SAID = { denied: 'You do not have permission to do this. Please ask an admin.', 'not-found': 'That ornament is no longer there.',
    hidden: 'Restore the ornament first.', revealed: 'Reopen the tree first.', empty: 'The tree has no ornaments yet.', bad: 'Please check the value and try again.',
    'mail-not-set-up': 'Email is not set up yet. Please contact an admin.', 'no-template': 'The email template is not available at the moment. Please contact an admin.' };
  var said = function (code) { return SAID[code] || 'Not saved. Please try again.'; };

  /* Malaysia's clock for every time drawn. */
  function time(iso) {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
      .replace(/\s?([AP])M$/i, function (m, a) { return ' ' + a.toLowerCase() + 'm'; });
  }
  function parts(iso) {
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
    return { day: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
  }
  function zoneOffset() {
    /* The zone's offset from UTC now, as +08:00. */
    var d = new Date(), u = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
    var p = parts(d.toISOString()), l = Date.parse(p.day + 'T' + p.time + ':00Z');
    var m = Math.round((l - u) / 60000), s = m < 0 ? '-' : '+'; m = Math.abs(m);
    return s + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  /* ---- Sign in ---------------------------------------------------------- */
  var sentTo = '';
  var EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[A-Za-z]{2,}$/;
  $('signSend').addEventListener('click', function () {
    var b = this, email = $('signEmail').value.trim().toLowerCase();
    if (!EMAIL.test(email)) { $('signMsg').textContent = 'Enter a valid email address.'; return; }
    $('signMsg').textContent = ''; b.disabled = true;
    var opts = { shouldCreateUser: false, emailRedirectTo: location.origin + '/christmas2026/host/' };
    var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options(b, opts) : Promise.resolve(opts);
    go.then(function (o) {
      return sb.functions.invoke('portal-login', { body: { email: email } }).then(function () { return o; }, function () { return o; });
    }).then(function (o) { return sb.auth.signInWithOtp({ email: email, options: o }); }).then(function (r) {
      b.disabled = false;
      var m = String((r.error && r.error.message) || '');
      if (r.error && /seconds|rate limit|too many/i.test(m)) { $('signMsg').textContent = 'Please wait a minute before asking for another code.'; return; }
      if (r.error && !/signup|sign up|not allowed|not found|no user|invalid/i.test(m)) { $('signMsg').textContent = 'Not sent. Please try again.'; return; }
      sentTo = email;
      $('signSent').textContent = 'If ' + email + ' is registered, a code is on its way.';
      $('signEmailStep').hidden = true; $('signCodeStep').hidden = false; $('signCode').focus();
    }, function () { b.disabled = false; $('signMsg').textContent = 'Not sent. Please try again.'; });
  });
  $('signEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('signSend').click(); });
  $('signCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('signGo').click(); });
  $('signBack').addEventListener('click', function () { $('signEmailStep').hidden = false; $('signCodeStep').hidden = true; $('signMsg').textContent = ''; });
  $('signGo').addEventListener('click', function () {
    var b = this, code = $('signCode').value.replace(/\D/g, '');
    if (code.length < 6) { $('signMsg').textContent = 'Enter the code from the email.'; return; }
    b.disabled = true;
    sb.auth.verifyOtp({ email: sentTo, token: code, type: 'email' }).then(function (r) {
      b.disabled = false;
      if (r.error) { $('signMsg').textContent = /rate limit|too many/i.test(r.error.message) ? 'Too many attempts. Please wait a few minutes, then request a new code.' : 'The code is incorrect or has expired. Please request a new code.'; return; }
      $('signMsg').textContent = '';
      start();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-signout]'), function (b) {
    b.addEventListener('click', function () { sb.auth.signOut({ scope: 'local' }).then(function () { view('sign'); }); });
  });

  /* ---- The console ------------------------------------------------------ */
  function rpc(fn, args) {
    return sb.rpc(fn, args || {}).then(function (r) {
      if (r.error) throw { error: /permission|jwt/i.test(r.error.message) ? 'denied' : 'failed' };
      if (r.data && r.data.error) throw r.data;
      return r.data;
    });
  }
  function load() {
    return rpc('xmas_host').then(function (d) { data = d; render(); }).catch(function (e) {
      if (e && e.error === 'denied') view('denied'); else bar('Unable to load. Please try again.', true);
    });
  }
  function render() {
    var d = data, list = d.drawings || [], top = (d.tree || [])[0];
    view('host');
    var before = Date.parse(d.party_at) > Date.parse(d.now);
    var st = $('liveState');
    st.className = 'hs-state' + (d.reveal_at ? ' is-off' : d.paused || before ? ' is-wait' : '');
    st.querySelector('span').textContent = d.reveal_at ? 'Revealed' : d.paused ? 'Paused' : before ? 'Counting down' : 'Live';
    $('pauseBtn').textContent = d.paused ? 'Resume' : 'Pause';
    $('pauseBtn').hidden = !!d.reveal_at;
    $('revealBtn').textContent = d.reveal_at ? 'Reopen the tree' : 'Reveal winner';
    $('revealBtn').classList.toggle('hs-primary', !d.reveal_at);
    $('mailBtn').hidden = !d.to_mail;
    $('topDisc').className = 'hs-topdisc' + (top ? '' : ' is-empty');
    $('topDisc').innerHTML = top ? '<img alt="' + X.esc('A drawing by ' + top.name) + '" src="' + X.esc(X.pic(top.path)) + '">' : '';
    $('topName').textContent = top ? top.name : 'No ornament yet';
    $('topSince').textContent = top && d.top_since ? 'On top since ' + time(d.top_since) : '';
    $('fCount').textContent = d.count; $('fPeople').textContent = d.people; $('fHidden').textContent = d.hidden;
    Array.prototype.forEach.call($('topMode').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mode') === d.top_mode ? 'true' : 'false'); });
    if (document.activeElement !== $('partyDay') && document.activeElement !== $('partyTime')) {
      var p = parts(d.party_at); $('partyDay').value = p.day; $('partyTime').value = p.time;
    }
    var onTree = list.filter(function (x) { return x.on_tree; }).length;
    var counts = { all: list.length, tree: onTree, hidden: d.hidden };
    var names = { all: 'All', tree: 'On the tree', hidden: 'Hidden' };
    Array.prototype.forEach.call($('filter').children, function (b) {
      var f = b.getAttribute('data-f');
      b.textContent = names[f] + ' ' + counts[f];
      b.setAttribute('aria-selected', f === filter ? 'true' : 'false');
    });
    var shown = list.filter(function (x) { return filter === 'all' || (filter === 'tree' ? x.on_tree : x.state === 'hidden'); });
    var topId = top && top.id;
    $('items').innerHTML = shown.map(function (x) {
      var meta = x.state === 'hidden' ? 'Hidden' : x.id === topId ? 'On top' : time(x.at);
      return '<figure class="hs-item' + (x.state === 'hidden' ? ' is-hidden' : '') + (x.id === topId ? ' is-top' : '') + '" data-id="' + x.id + '">' +
        '<div class="hs-discwrap"><div class="hs-disc"><img loading="lazy" alt="' + X.esc('A drawing by ' + x.name) + '" src="' + X.esc(X.pic(x.path)) + '"></div>' +
        '<button type="button" class="hs-more" aria-label="' + X.esc('More for ' + x.name) + '" aria-haspopup="menu">' +
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="19" cy="12" r="1.8"></circle></svg></button></div>' +
        '<figcaption>' + X.esc(x.name) + '</figcaption><span class="hs-mute">' + meta + '</span></figure>';
    }).join('');
    $('empty').hidden = shown.length > 0;
    $('empty').textContent = filter === 'hidden' ? 'No hidden ornaments.' : 'No ornaments yet.';
  }
  $('filter').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; filter = b.getAttribute('data-f'); render(); });

  function act(p) {
    if (busy) return Promise.resolve();
    busy = true;
    return p.then(function (d) { if (d) { data = d; render(); } }).catch(function (e) { bar(said(e && e.error), true); })
      .then(function () { busy = false; });
  }
  $('pauseBtn').addEventListener('click', function () { act(rpc('xmas_set', { p: { paused: !data.paused } })); });
  $('topMode').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) act(rpc('xmas_set', { p: { top_mode: b.getAttribute('data-mode') } })); });
  $('partySave').addEventListener('click', function () {
    var day = $('partyDay').value, t = $('partyTime').value;
    if (!day || !t) { bar('Enter the date and time.', true); return; }
    act(rpc('xmas_set', { p: { party_at: day + 'T' + t + ':00' + zoneOffset() } }).then(function (d) { bar('Saved.'); return d; }));
  });
  $('revealBtn').addEventListener('click', function () {
    if (data.reveal_at) { act(rpc('xmas_reveal', { p_on: false })); return; }
    ask('Reveal the winner?', 'The tree closes and the big screen counts down from ten. Reopen the tree undoes it.', 'Reveal winner', false)
      .then(function (yes) { if (yes) act(rpc('xmas_reveal', { p_on: true })); });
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
  $('items').addEventListener('click', function (e) {
    var b = e.target.closest('.hs-more'); if (!b) return;
    var id = b.closest('.hs-item').getAttribute('data-id');
    var x = (data.drawings || []).filter(function (y) { return y.id === id; })[0]; if (!x) return;
    var items = x.state === 'hidden' ? [['download', 'Download'], '-', ['restore', 'Restore']]
      : [['top', 'Put on top'], ['next', 'Show on the tree now'], ['download', 'Download'], '-', ['hide', 'Hide', true]];
    openMenu(b, items);
    menu.onclick = function (ev) {
      var k = ev.target.closest('button'); if (!k) return;
      k = k.getAttribute('data-k'); closeMenu();
      if (k === 'download') { fetch(X.pic(x.path)).then(function (r) { return r.blob(); }).then(function (bl) { X.save(bl, fileName(x, 1)); }).catch(function () { bar('Not downloaded. Please try again.', true); }); return; }
      act(rpc('xmas_act', { p_id: x.id, p_act: k })).then(function () {
        if (k === 'hide') bar(x.name + '’s ornament hidden.', false, function () { act(rpc('xmas_act', { p_id: x.id, p_act: 'restore' })); });
        else if (k === 'top') bar(x.name + '’s ornament is on top.');
        else if (k === 'next') bar(x.name + '’s ornament comes onto the tree next.');
      });
    };
  });
  $('moreBtn').addEventListener('click', function () {
    var items = [['signout', 'Sign out']];
    if (data && data.can_purge) items.push('-', ['purge', 'Remove event data', true]);
    openMenu(this, items);
    menu.onclick = function (ev) {
      var k = ev.target.closest('button'); if (!k) return;
      k = k.getAttribute('data-k'); closeMenu();
      if (k === 'signout') sb.auth.signOut({ scope: 'local' }).then(function () { view('sign'); });
      if (k === 'purge') purge();
    };
  });

  /* ---- The question with a consequence ---------------------------------- */
  function ask(title, text, yes, danger) {
    return new Promise(function (ok) {
      $('askTitle').textContent = title; $('askText').textContent = text;
      var y = $('askYes'); y.textContent = yes; y.className = 'hs-btn hs-primary' + (danger ? ' hs-danger' : '');
      $('ask').hidden = false; $('askNo').focus();
      var done = function (v) { $('ask').hidden = true; y.onclick = $('askNo').onclick = null; ok(v); };
      y.onclick = function () { done(true); };
      $('askNo').onclick = function () { done(false); };
      $('ask').onkeydown = function (e) { if (e.key === 'Escape') done(false); };
    });
  }

  /* ---- Download all ----------------------------------------------------- */
  function fileName(x, n) { return (String(x.name).replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'drawing') + '-' + String(n).padStart(2, '0') + '.png'; }
  $('zipBtn').addEventListener('click', function () {
    var b = this, list = (data.drawings || []).slice().reverse(), files = [], per = {};
    if (!list.length) { bar('The tree has no ornaments yet.', true); return; }
    b.disabled = true;
    var i = 0;
    (function next() {
      if (i >= list.length) {
        X.save(X.zip(files), 'christmas2026-drawings.zip');
        bar(files.length === list.length ? 'Downloaded ' + files.length + ' drawings.' : 'Downloaded ' + files.length + ' of ' + list.length + ' drawings. Please try again for the rest.', files.length !== list.length);
        b.disabled = false; return;
      }
      var x = list[i++];
      bar('Preparing ' + i + ' of ' + list.length + '…');
      fetch(X.pic(x.path)).then(function (r) { if (!r.ok) throw new Error(); return r.arrayBuffer(); }).then(function (buf) {
        per[x.name] = (per[x.name] || 0) + 1;
        files.push({ name: fileName(x, per[x.name]), data: new Uint8Array(buf) });
      }).catch(function () { /* counted as missing */ }).then(next);
    })();
  });

  /* ---- Thank-you notes -------------------------------------------------- */
  $('mailBtn').addEventListener('click', function () {
    var n = data.to_mail;
    ask('Email thank-you notes?', n + (n === 1 ? ' person is' : ' people are') + ' emailed their drawings. Each email address is deleted once its note is sent.', 'Send', false)
      .then(function (yes) {
        if (!yes) return;
        var b = $('mailBtn'), sent = 0, failed = 0;
        b.disabled = true;
        (function round() {
          bar('Sending… ' + sent + ' sent.');
          sb.functions.invoke('xmas-mail', { body: {} }).then(function (r) {
            var d = r.data || {};
            if (r.error || d.error) { b.disabled = false; bar(SAID[d.error] || 'Not sent. Please try again.', true); return load(); }
            sent += d.sent || 0; failed += d.failed || 0;
            if (d.more) return round();
            b.disabled = false;
            bar('Sent ' + sent + '.' + (failed ? ' Not sent ' + failed + '. Press Email thank-you notes again in two minutes to retry.' : ''), !!failed);
            load();
          });
        })();
      });
  });

  /* ---- Music ------------------------------------------------------------ */
  function tracks() {
    return rpc('xmas_tracks').then(function (t) { var n = (t || []).length; $('musicCount').textContent = n ? n + (n === 1 ? ' track' : ' tracks') : 'No tracks yet'; }).catch(function () { /* the count stays */ });
  }
  $('musicFile').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []), input = this, done = 0, bad = 0;
    if (!files.length) return;
    (function next() {
      var f = files.shift();
      if (!f) { input.value = ''; bar(bad ? 'Uploaded ' + done + '. Not uploaded ' + bad + '.' : 'Uploaded ' + done + (done === 1 ? ' track.' : ' tracks.'), !!bad); tracks(); return; }
      if (!/\.mp3$/i.test(f.name)) { bad++; return next(); }
      bar('Uploading ' + f.name + '…');
      var name = Date.now().toString(36) + '-' + f.name.replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, '-');
      sb.storage.from('xmas-music').upload(name, f, { contentType: 'audio/mpeg', upsert: false })
        .then(function (r) { if (r.error) bad++; else done++; }, function () { bad++; }).then(next);
    })();
  });

  /* ---- Remove event data (an admin's) ----------------------------------- */
  function purge() {
    ask('Remove event data?', 'Every drawing, name, email address, zip and music file is deleted. There is no restore. Download all first.', 'Remove', true).then(function (yes) {
      if (!yes) return;
      bar('Removing…');
      var buckets = [['xmas', 'd'], ['xmas-zips', 'z'], ['xmas-music', '']];
      var chain = Promise.resolve();
      buckets.forEach(function (b) {
        chain = chain.then(function () { return emptyBucket(b[0], b[1]); });
      });
      chain.then(function () { return act(rpc('xmas_purge')); })
        .then(function () { bar('Event data removed.'); tracks(); })
        .catch(function () { bar('Not removed. Please try again.', true); });
    });
  }
  function emptyBucket(bucket, prefix) {
    return sb.storage.from(bucket).list(prefix, { limit: 1000 }).then(function (r) {
      if (r.error) throw r.error;
      var names = (r.data || []).filter(function (o) { return o.id; }).map(function (o) { return prefix ? prefix + '/' + o.name : o.name; });
      if (!names.length) return;
      var go = Promise.resolve();
      for (var i = 0; i < names.length; i += 100) (function (chunk) {
        go = go.then(function () { return sb.storage.from(bucket).remove(chunk).then(function (x) { if (x.error) throw x.error; }); });
      })(names.slice(i, i + 100));
      return go.then(function () { if (names.length === 1000) return emptyBucket(bucket, prefix); });
    });
  }

  /* ---- Start ------------------------------------------------------------ */
  var live = null;
  function start() {
    load().then(function () {
      if (!data) return;
      tracks();
      if (!live) {
        live = sb.channel('xmas2026').on('broadcast', { event: 'tree' }, function () { if (!busy) load(); }).subscribe();
        setInterval(function () { if (!busy && !document.hidden) load(); }, 15000);
      }
    });
  }
  var q = new URLSearchParams(location.search), hash = q.get('token_hash'), type = q.get('type');
  var proof = Promise.resolve();
  if (hash) {
    q.delete('token_hash'); q.delete('type');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    proof = sb.auth.verifyOtp({ token_hash: hash, type: type === 'magiclink' ? 'email' : (type || 'email') }).catch(function () { /* the code still works */ });
  }
  proof.then(function () { return sb.auth.getSession(); }).then(function (r) {
    if (r && r.data && r.data.session) start(); else view('sign');
  });
})();

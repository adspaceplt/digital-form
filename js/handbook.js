/* The Handbook: the company's internal files in one section.
 *
 * The Employee Handbook, SOPs, policies, templates and forms, a card per
 * category (`js/group.js`). Every colleague reads them; only an admin adds a
 * file, edits its details, uploads a new version, archives or deletes it (the
 * user, 2026-10-01: "Admins only"). A file an admin marks required is
 * opened and acknowledged by every colleague but an admin before the
 * console opens (2026-11-11; the user: "only able to see the handbook and
 * agrees … then they would have the next step"); a new version asks again.
 *
 * The files are private. They sit in the Supabase Storage bucket `handbook`,
 * which is never public and never behind the CDN, and they are opened only
 * through a signed link that lasts 60 seconds, made at the press: a link
 * copied out of the address bar stops working a minute later, and nobody who
 * is not a signed-in colleague can make one (the bucket's read policy asks
 * `is_team()`). A document can be an outside link instead (a Google Doc kept
 * as the working copy), opened as it is.
 *
 * A file is never overwritten. New version uploads a new object and a new
 * row, and every earlier version stays readable under Versions. Archive hides
 * a file from everybody but an admin and Restore brings it back; Delete takes
 * the title typed back, removes the rows and then the files.
 */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db = API && API.client;
  if (!API || !API.configured || !db) return;
  var bridge = window.ADspaceAdmin || {};
  var $ = function (id) { return document.getElementById(id); };

  var BUCKET = 'handbook';
  var SIGN_SECS = 60;
  var MAX_BYTES = 50 * 1024 * 1024;
  var CATS = ['handbook', 'sop', 'policy', 'template', 'other']
    .map(function (k) { return [k, window.ADspaceWords.line.hbCat[k]]; });
  var CAT_WORD = {};
  CATS.forEach(function (c) { CAT_WORD[c[0]] = c[1]; });
  var DOTS = window.ADspaceIcons.glyph('more');
  var OUT = window.ADspaceIcons.glyph('out');

  var st = { docs: [], vers: {}, loaded: false, editing: null, verFor: null };

  function esc(s) { return window.ADspaceWords.esc(s); }
  function day(iso) {
    if (!iso) return '';
    return window.ADspaceClock.date(iso);
  }
  function size(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n ? n + ' bytes' : '';
  }
  /* Who adds, edits, versions, archives and removes files: an admin, or a
     group given Team: Handbook files (2026-10-07). */
  function isAdmin() { return Boolean(bridge.may && bridge.may('team.handbook', 'work')); }
  function say(el, text, tone) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (text ? ' ' + (tone || 'err') : '');
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function whoName(email) { return bridge.whoName ? bridge.whoName(email) : (email || ''); }

  /* A refusal in the team's words. */
  var SAID = {
    denied: 'You do not have permission to change the Handbook. Please ask an admin.',
    'no-title': 'Enter a title.',
    'bad-category': 'Choose a category.',
    'bad-link': 'Enter a web address starting with https://.',
    'bad-path': 'The file was not saved in the Handbook. Please upload it again.',
    'no-file': 'Choose a file.',
    'not-found': 'This file is no longer in the Handbook.',
    'not-opened': 'Open the file before acknowledging it.',
    mismatch: 'That does not match. Type the title exactly as shown.',
    'bad-department': 'Choose a department.'
  };
  /* A file's department (DEPARTMENTS BY ID, 2026-12-08): all, or one
     department from the one list kept in Settings, by its id. A required
     file for one department asks its colleagues alone. */
  function deptName(id) { var A = window.ADspaceAdmin; return id && A && A.deptName ? A.deptName(id) : ''; }
  function audWord(id) { var n = deptName(id); return n ? 'For ' + n : ''; }
  function fillAud(current) {
    var sel = $('hbAudPick'), A = window.ADspaceAdmin;
    if (!sel) return;
    var list = (A && A.depts ? A.depts() : []).filter(function (x) { return x.active || x.id === current; });
    sel.innerHTML = '';
    sel.add(new Option('All departments', ''));
    list.forEach(function (x) { sel.add(new Option(x.name, x.id)); });
    sel.value = current || '';
  }
  function said(e) {
    var m = String((e && (e.message || e.error)) || e || '');
    if (SAID[m]) return SAID[m];
    if (/function .* does not exist|schema cache|relation .*handbook/i.test(m)) return 'This feature is not available yet. Please contact an admin.';
    if (/bucket not found/i.test(m)) return 'This feature is not available yet. Please contact an admin.';
    if (/payload too large|exceeded the maximum allowed size|413/i.test(m)) return 'Choose a file of up to 50 MB.';
    if (/row-level security|new row violates/i.test(m)) return SAID.denied;
    return m || 'Not saved. Try again.';
  }
  /* A file that will not open, in the team's words: never the storage's
     own ("Object not found"), and never a write's rule for a read
     (2026-10-27, HBK-4). */
  function openSaid(e) {
    var m = String((e && (e.message || e.error)) || e || '');
    if (/not found|does not exist|404/i.test(m)) return 'Not opened. The file no longer exists. Please ask an admin to add it again as a new version.';
    if (/row-level security|unauthori[sz]ed|permission|denied|403/i.test(m)) return 'Not opened. You do not have permission to open this file. Please ask an admin.';
    if (/fetch|network|load failed|timed? ?out/i.test(m)) return 'Not opened. The connection was lost. Please try again.';
    return 'Not opened. Try again.';
  }
  function rpc(name, args) {
    return db.rpc(name, args).then(function (r) {
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d.error) throw new Error(d.error);
      return d;
    });
  }

  /* ---- Reading ------------------------------------------------------------ */
  function load() {
    var box = $('hbList');
    if (!st.loaded && window.ADspaceState) window.ADspaceState.skeleton(box, 4);
    return Promise.all([
      db.from('handbook_docs').select('id, title, category, summary, link_url, current_version, archived_at, created_at, updated_at, required, department_id').order('title'),
      db.from('handbook_versions').select('id, doc_id, version_no, file_path, file_name, file_size, mime, note, created_at, created_by, created_by_id').order('version_no', { ascending: false })
    ]).then(function (res) {
      if (res[0].error) throw res[0].error;
      if (res[1].error) throw res[1].error;
      st.docs = res[0].data || [];
      st.vers = {};
      (res[1].data || []).forEach(function (v) { (st.vers[v.doc_id] = st.vers[v.doc_id] || []).push(v); });
      st.loaded = true;
      paint();
      fillTexts();
    }).catch(function (e) {
      if (window.ADspaceState) window.ADspaceState.failLine(box, 'The Handbook', said(e), load);
    });
  }
  /* The words of each current file, kept for the Assistant to answer from
     (`handbook_texts`; QR, 2026-12-08): read in an admin's browser, one
     file at a time and out of the way, for every current PDF or text file
     whose words are not yet kept, a new version as it is added and every
     file added before on the first visit. Tried once a visit; a file that
     cannot be read is left to its title and summary, and nothing is said. */
  var TEXT_MIME = /^(application\/pdf|text\/plain|text\/markdown)$/;
  function fillTexts() {
    if (!isAdmin() || st.filling) return;
    st.tried = st.tried || {};
    var cur = st.docs.filter(function (d) { return !d.archived_at && !d.link_url; }).map(function (d) {
      return (st.vers[d.id] || []).filter(function (v) { return v.version_no === d.current_version; })[0];
    }).filter(function (v) { return v && TEXT_MIME.test(v.mime || '') && !st.tried[v.id]; });
    if (!cur.length) return;
    st.filling = true;
    db.from('handbook_texts').select('version_id').in('version_id', cur.map(function (v) { return v.id; })).then(function (r) {
      if (r.error) throw r.error;
      var have = {};
      (r.data || []).forEach(function (t) { have[t.version_id] = true; });
      var todo = cur.filter(function (v) { st.tried[v.id] = true; return !have[v.id]; });
      var next = function () {
        var v = todo.shift();
        if (!v) return null;
        return db.storage.from(BUCKET).download(v.file_path).then(function (f) {
          if (f.error) throw f.error;
          return f.data.arrayBuffer().then(function (buf) {
            if (!/pdf/.test(v.mime)) return { text: new TextDecoder().decode(buf), pages: null };
            return (bridge.need ? bridge.need(['documents']) : Promise.resolve()).then(function () { return window.ADspaceDocs.pdfText(buf); });
          });
        }).then(function (t) {
          if (!t || !String(t.text || '').trim()) return null;
          return rpc('handbook_text_set', { p_version: v.id, p_body: t.text, p_pages: t.pages || null });
        }).catch(function () { return null; }).then(next);
      };
      return next();
    }).catch(function () {}).then(function () { st.filling = false; });
  }

  function shown() {
    var q = ($('hbFind').value || '').trim().toLowerCase();
    return st.docs.filter(function (d) {
      if (!q) return true;
      var v = (st.vers[d.id] || [])[0];
      return (d.title + ' ' + (d.summary || '') + ' ' + (v ? v.file_name : '')).toLowerCase().indexOf(q) > -1;
    });
  }

  /* ---- Drawing ------------------------------------------------------------ */
  function paint() {
    paintGate();
    var box = $('hbList');
    var admin = isAdmin();
    $('hbAdd').hidden = !admin;
    var live = st.docs.filter(function (d) { return admin || !d.archived_at; });
    var list = shown().filter(function (d) { return admin || !d.archived_at; });
    var filtered = list.length !== live.length;
    var nLive = live.filter(function (d) { return !d.archived_at; }).length;
    $('hbCount').textContent = !live.length ? '' :
      filtered ? list.length + ' of ' + live.length : nLive + (nLive === 1 ? ' file' : ' files');
    box.innerHTML = '';
    if (!live.length) {
      window.ADspaceState.emptyLine(box, 'No files.', admin ? 'Add file' : '', function () { openSheet(null, $('hbAdd')); });
      return;
    }
    if (!list.length) {
      window.ADspaceState.emptyLine(box, 'No matches.', 'Clear filters', function () {
        $('hbFind').value = '';
        paint();
      });
      return;
    }
    var GRP = window.ADspaceGroup;
    var groups = CATS.map(function (c) {
      return [c[0], c[1], list.filter(function (d) { return !d.archived_at && d.category === c[0]; }), false];
    });
    groups.push(['archived', 'Archived', list.filter(function (d) { return d.archived_at; }), true]);
    groups.forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(GRP.section({
        route: 'handbook', key: g[0], name: g[1], count: g[2].length,
        shut: !filtered && GRP.shut('handbook', g[0], g[3], g[2].length === list.length),
        table: function () {
          var table = GRP.table('hb-row', ['File', 'Version', 'Updated', '']);
          GRP.more(table, g[2], 30, 'files', rowOf);
          return table;
        }
      }));
    });
  }

  function rowOf(d) {
    var admin = isAdmin();
    var vers = st.vers[d.id] || [];
    var v = vers[0];
    var row = document.createElement('div');
    row.className = 'hb-row' + (d.archived_at ? ' is-off' : '');
    row.setAttribute('data-doc', d.id);
    /* A link says Link once, in its version cell (2026-10-20, HBK-1). */
    var meta = d.link_url ? '' : v ? v.file_name + (v.file_size ? ' · ' + size(v.file_size) : '') : 'No file';
    var items = '';
    if (vers.length) items += '<button class="kmenu-item" data-g="1" data-a="vers" type="button" role="menuitem">Show versions</button>';
    if (admin && d.required && !d.archived_at) items += '<button class="kmenu-item" data-g="1" data-a="acks" type="button" role="menuitem">Show who acknowledged</button>';
    if (admin) {
      items += '<button class="kmenu-item" data-g="2" data-a="edit" type="button" role="menuitem">Edit</button>';
      /* Mark required is hidden until asked for (js/config.js ADspaceHidden). */
      if (!d.archived_at && (d.required || !window.ADspaceHidden.readreceipts)) items += '<button class="kmenu-item" data-g="4" data-a="req" type="button" role="menuitem">' + (d.required ? 'Mark optional' : 'Mark required') + '</button>';
      if (!d.link_url) items += '<button class="kmenu-item" data-g="2" data-a="newver" type="button" role="menuitem">New version</button>';
      items += d.archived_at
        ? '<button class="kmenu-item" data-g="5" data-a="restore" type="button" role="menuitem">Restore</button>'
        : '<button class="kmenu-item" data-g="5" data-a="archive" type="button" role="menuitem">Archive</button>';
      items += '<button class="kmenu-item is-danger" data-g="6" data-a="del" data-need="team.handbook:manage" type="button" role="menuitem">Delete</button>';
    }
    var canOpen = Boolean(d.link_url || v);
    row.innerHTML =
      '<span class="hb-name"><b>' + esc(d.title) + '</b>' +
        ((d.summary || meta || d.required || d.department_id) ? '<small>' + esc([d.required && !d.archived_at ? 'Required reading' : '', audWord(d.department_id), d.summary ? d.summary : meta].filter(Boolean).join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="hb-ver">' + (d.link_url ? 'Link' : v ? 'v' + v.version_no : '<span class="mute">—</span>') + '</span>' +
      '<span class="hb-when">' + esc(day(d.updated_at)) + '</span>' +
      '<span class="hb-act">' +
        (canOpen ? '<button class="btn btn-sm btn-icon" data-a="open" type="button" aria-label="Open ' + esc(d.title) + '">Open ' + OUT + '</button>' : '') +
        (items ? '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' + items + '</div>' : '') +
      '</span>';
    var on = function (a, fn) { var b = row.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener('click', fn); };
    on('open', function (e) { openDoc(d, e.currentTarget); });
    on('vers', function () { shutMenus(); openVersions(d); });
    on('acks', function () { shutMenus(); openAcks(d); });
    on('req', function () { shutMenus(); setRequired(d, !d.required); });
    on('edit', function () { shutMenus(); openSheet(d, row.querySelector('[data-a="menu"]')); });
    on('newver', function () { shutMenus(); openVersion(d, row.querySelector('[data-a="menu"]')); });
    on('archive', function () { shutMenus(); archive(d, true); });
    on('restore', function () { shutMenus(); archive(d, false); });
    on('del', function () { shutMenus(); remove(d); });
    var mb = row.querySelector('[data-a="menu"]');
    if (mb) {
      var menu = row.querySelector('[data-menu]');
      mb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.hidden;
        shutMenus();
        menu.hidden = !open;
        mb.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(mb, menu);
      });
    }
    return row;
  }
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#hbList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#hbList .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#hbList .kmenu, #hbList .kmenu-btn')) shutMenus();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutMenus(); });
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutMenus);

  /* ---- Opening: a signed link of a minute, made at the press -------------- */
  function openDoc(d, btn, m) {
    m = m || $('hbListMsg');
    if (d.link_url) { window.open(d.link_url, '_blank', 'noopener'); opened(d); return; }
    var v = (st.vers[d.id] || [])[0];
    if (v) openFile(v, btn, m, function () { opened(d); });
  }
  /* A required file opened is kept as opened for its version, which lets
     its acknowledgement through. */
  function opened(d) {
    if (!d.required) return;
    rpc('handbook_opened', { p_doc: d.id }).then(function () {
      var due = dueList().filter(function (x) { return x.id === d.id; })[0];
      if (due) { due.opened = true; paintGate(); }
    }).catch(function () {});
  }
  function openFile(v, btn, m, done) {
    if (btn) btn.disabled = true;
    say(m, '');
    API.openStored(BUCKET, v.file_path, SIGN_SECS).then(function () {
      if (btn) btn.disabled = false;
      if (done) done();
    }).catch(function (e) {
      if (btn) btn.disabled = false;
      say(m, openSaid(e), 'err');
    });
  }

  /* ---- Before you start: the required files a colleague acknowledges ------ */
  function dueList() { return bridge.handbookDue ? bridge.handbookDue() : []; }
  /* The onboarding (2026-11-11; the user: "more modern and elegant"): while
     a file is due the Handbook is a page of its own, one centred column: a
     welcome, how far along, then a step a file, each opened, then
     acknowledged; the list returns once Continue lifts the gate. */
  var gateIds = null;
  var TICK = window.ADspaceIcons.glyph('check');
  var BOOK = window.ADspaceIcons.glyph('book');
  function firstName() {
    var m = bridge.me ? bridge.me() : null;
    return m && m.name ? String(m.name).trim().split(/\s+/)[0] : '';
  }
  function paintGate() {
    var box = $('hbGate');
    if (!box) return;
    if (bridge.handbookFailed && bridge.handbookFailed()) {
      var sec0 = $('sectionHandbook');
      if (sec0) sec0.classList.add('is-onboard');
      box.hidden = false;
      box.innerHTML = '<div class="hbo-hero"><span class="hbo-mark">' + BOOK + '</span>' +
        '<h2 class="hbo-title">Unable to load</h2>' +
        '<p class="hbo-line">The required Handbook files could not be loaded.</p>' +
        '<button class="btn btn-primary" id="hbGateRetry" type="button">Try again</button></div>';
      $('hbGateRetry').addEventListener('click', function (e) {
        var b = e.currentTarget; b.disabled = true;
        bridge.handbookRetry(function () { b.disabled = false; paintGate(); });
      });
      return;
    }
    /* The Welcome Kit comes first for a colleague made from a candidate
       (2026-11-17, release H2 step E1; js/onboard.js), then the files. */
    var kit = bridge.welcomeDue ? bridge.welcomeDue() : null;
    if (kit && window.ADspaceOnboard) {
      var secK = $('sectionHandbook');
      if (secK) secK.classList.add('is-onboard');
      var files = dueList().length;
      window.ADspaceOnboard.kit(box, kit, { step: 1, total: 1 + files, done: function () {
        if (bridge.welcomeDone) bridge.welcomeDone();
        if (dueList().length) { paintGate(); window.ADspaceChrome.scrollTo(0); }
        else if (bridge.handbookCleared) { box.hidden = true; box.innerHTML = ''; if (secK) secK.classList.remove('is-onboard'); bridge.handbookCleared(); }
      } });
      return;
    }
    var due = dueList();
    if (due.length && !gateIds) gateIds = due.map(function (x) { return x.id; });
    var sec = $('sectionHandbook');
    if (!gateIds || !st.loaded) {
      box.hidden = true; box.innerHTML = '';
      if (sec) sec.classList.remove('is-onboard');
      return;
    }
    if (sec) sec.classList.add('is-onboard');
    var byId = {}, open = {};
    st.docs.forEach(function (d) { byId[d.id] = d; });
    due.forEach(function (x) { open[x.id] = x; });
    var total = gateIds.length, done = gateIds.filter(function (id) { return !open[id]; }).length;
    var steps = gateIds.map(function (id, i) {
      var d = byId[id];
      if (!d) return '';
      var x = open[id], v = (st.vers[d.id] || [])[0];
      var meta = [d.link_url ? 'Link' : v ? 'Version ' + v.version_no : '', d.summary || ''].filter(Boolean).join(' · ');
      var state = !x ? 'is-done' : x.opened ? 'is-opened' : '';
      return '<li class="hb-gaterow ' + state + '" data-doc="' + esc(d.id) + '">' +
        '<span class="hbo-num" aria-hidden="true">' + (!x ? TICK : (i + 1)) + '</span>' +
        '<span class="hb-name"><b>' + esc(d.title) + '</b>' + (meta ? '<small>' + esc(meta) + '</small>' : '') + '</span>' +
        '<span class="hb-gatestate">' + (!x ? '<span class="chip-state is-ok">Acknowledged</span>'
          : x.opened ? '<span class="chip-state is-warn">Opened</span>' : '<span class="chip-state is-off">Not opened</span>') + '</span>' +
        '<span class="hb-gateacts">' +
          '<button class="btn btn-sm btn-icon" data-a="open" type="button" aria-label="Open ' + esc(d.title) + '">Open ' + OUT + '</button>' +
          (x && x.opened ? '<button class="btn btn-sm btn-primary" data-a="ack" type="button">Acknowledge</button>' : '') +
        '</span></li>';
    }).join('');
    var name = firstName();
    box.hidden = false;
    box.innerHTML = due.length
      ? '<div class="hbo-hero"><span class="hbo-mark">' + BOOK + '</span>' +
          '<h2 class="hbo-title">' + esc(name ? 'Welcome to ' + AGENCY.trading_name + ', ' + name : 'Welcome to ' + AGENCY.trading_name) + '</h2>' +
          '<p class="hbo-line">Before you start, please read the files below and acknowledge each one. The portal will open once each file is acknowledged.</p></div>' +
        '<div class="hbo-progress"><span class="hbo-count">' + done + ' of ' + total + ' acknowledged</span>' +
          '<span class="hbo-track" aria-hidden="true"><span style="width:' + Math.round(done / total * 100) + '%"></span></span></div>' +
        '<ol class="hb-gatelist">' + steps + '</ol><div class="msg" id="hbGateMsg"></div>'
      : '<div class="hbo-hero is-done"><span class="hbo-mark is-done">' + TICK + '</span>' +
          '<h2 class="hbo-title">Every file is acknowledged</h2>' +
          '<p class="hbo-line">Thank you.</p>' +
          '<button class="btn btn-primary" id="hbGateGo" type="button">Continue</button></div>';
    Array.prototype.forEach.call(box.querySelectorAll('.hb-gaterow'), function (row) {
      var d = byId[row.getAttribute('data-doc')];
      row.querySelector('[data-a="open"]').addEventListener('click', function (e) { openDoc(d, e.currentTarget, $('hbGateMsg')); });
      var ack = row.querySelector('[data-a="ack"]');
      if (ack) ack.addEventListener('click', function () { acknowledge(d, ack); });
    });
    var go = $('hbGateGo');
    if (go) go.addEventListener('click', function () {
      gateIds = null;
      paintGate();
      if (bridge.handbookCleared) bridge.handbookCleared();
    });
  }
  function acknowledge(d, btn) {
    btn.disabled = true;
    say($('hbGateMsg'), '');
    rpc('handbook_ack', { p_doc: d.id }).then(function () {
      var due = dueList();
      for (var i = due.length - 1; i >= 0; i--) if (due[i].id === d.id) due.splice(i, 1);
      paintGate();
    }).catch(function (e) {
      btn.disabled = false;
      say($('hbGateMsg'), said(e));
    });
  }

  /* ---- Required reading: an admin's mark, and who has acknowledged ------ */
  function setRequired(d, on) {
    rpc('handbook_required_set', { p_id: d.id, p_on: on }).then(function () {
      say($('hbListMsg'), on ? 'Marked required.' : 'Marked optional.', 'ok');
      return load();
    }).catch(function (e) { say($('hbListMsg'), said(e)); });
  }
  function openAcks(d) {
    $('hbHistTitle').textContent = 'Who acknowledged · ' + d.title;
    var box = $('hbHistList');
    box.innerHTML = '<div class="msg" id="hbHistMsg"></div>';
    window.ADspaceSheet.show($('hbHistSheet'), {});
    if (window.ADspaceState) window.ADspaceState.skeleton(box, 3);
    rpc('handbook_acks', { p_doc: d.id }).then(function (r) {
      var people = r.people || [];
      var done = people.filter(function (p) { return p.acked_at; }).length;
      box.innerHTML = '<p class="hb-ackcount">' + done + ' of ' + people.length + ' acknowledged</p>' + people.map(function (p) {
        var state = p.acked_at ? 'Acknowledged ' + day(p.acked_at) : p.opened_at ? 'Opened ' + day(p.opened_at) : 'Not opened';
        var tone = p.acked_at ? 'is-ok' : p.opened_at ? 'is-warn' : 'is-off';
        return '<div class="hb-verrow"><span class="hb-name"><b>' + esc(p.name) + '</b></span>' +
          '<span class="chip-state ' + tone + '">' + esc(state) + '</span></div>';
      }).join('');
    }).catch(function (e) {
      if (window.ADspaceState) window.ADspaceState.failLine(box, 'Who acknowledged', said(e), function () { openAcks(d); });
    });
  }

  /* ---- Versions ------------------------------------------------------------ */
  function openVersions(d) {
    var vers = st.vers[d.id] || [];
    $('hbHistTitle').textContent = d.title;
    var box = $('hbHistList');
    box.innerHTML = '<div class="msg" id="hbHistMsg"></div>' + vers.map(function (v, i) {
      return '<div class="hb-verrow">' +
        '<span class="hb-name"><b>Version ' + v.version_no + (i === 0 ? ' <span class="tone">Current</span>' : '') + '</b>' +
          '<small>' + esc([day(v.created_at), bridge.whoIs(v.created_by_id, v.created_by), v.file_name, size(v.file_size)].filter(Boolean).join(' · ')) + '</small>' +
          (v.note ? '<small class="hb-note">' + esc(v.note) + '</small>' : '') + '</span>' +
        '<button class="btn btn-sm btn-icon" data-v="' + esc(v.id) + '" type="button" aria-label="Open version ' + v.version_no + '">Open ' + OUT + '</button>' +
      '</div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-v]'), function (b) {
      b.addEventListener('click', function () {
        var v = vers.filter(function (x) { return x.id === b.getAttribute('data-v'); })[0];
        if (v) openFile(v, b, $('hbHistMsg'));
      });
    });
    window.ADspaceSheet.show($('hbHistSheet'), {});
  }
  $('hbHistClose').addEventListener('click', function () { window.ADspaceSheet.close(); });

  /* ---- Storing a file ------------------------------------------------------ */
  function fileOk(f, m) {
    if (!f) { say(m, SAID['no-file']); return false; }
    if (f.size > MAX_BYTES) { say(m, 'Choose a file of up to 50 MB.'); return false; }
    return true;
  }
  function upload(docId, f) {
    var safe = String(f.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-120);
    var path = docId + '/' + Date.now() + '-' + safe;
    return db.storage.from(BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false })
      .then(function (r) { if (r.error) throw r.error; return path; });
  }

  /* ---- Add and edit -------------------------------------------------------- */
  function kindPaint() {
    var link = $('hbKind').value === 'link';
    $('hbFileRow').hidden = link;
    $('hbLinkRow').hidden = !link;
  }
  $('hbKind').addEventListener('change', kindPaint);

  function openSheet(d, opener) {
    st.editing = d || null;
    /* A new file's id is made once, for the sheet, not a press: Add pressed
       again after a failure is the same file (handbook_save takes the same
       id again), never a second one (HBK-1, 2026-10-22). Kept until the
       file is added. */
    if (!d && !st.newId) st.newId = uuid();
    say($('hbMsg'), '');
    $('hbSheetTitle').textContent = d ? 'Edit file' : 'Add file';
    $('hbSave').textContent = d ? 'Save' : 'Add';
    $('hbTitle').value = d ? d.title : '';
    $('hbCatPick').value = d ? d.category : 'handbook';
    $('hbSummary').value = d ? (d.summary || '') : '';
    fillAud(d ? d.department_id : null);
    $('hbFile').value = '';
    $('hbLink').value = d ? (d.link_url || '') : '';
    /* An added file chooses File or Link; an edit changes the details, and
       a file's contents change only through New version. */
    $('hbKind').value = d && d.link_url ? 'link' : 'file';
    $('hbKind').dispatchEvent(new Event('change', { bubbles: true }));
    $('hbKindRow').hidden = Boolean(d);
    $('hbSourceSec').hidden = Boolean(d && !d.link_url);
    window.ADspaceSheet.show($('hbSheet'), { opener: opener || null });
  }
  function shutSheet() { window.ADspaceSheet.close(); st.editing = null; }
  $('hbAdd').addEventListener('click', function () { openSheet(null, $('hbAdd')); });
  $('hbCancel').addEventListener('click', shutSheet);
  $('hbClose').addEventListener('click', function () { $('hbCancel').click(); });

  $('hbSave').addEventListener('click', function () {
    var m = $('hbMsg'), btn = $('hbSave'), d = st.editing;
    var title = $('hbTitle').value.trim();
    if (!title) { say(m, SAID['no-title']); $('hbTitle').focus(); return; }
    var cat = $('hbCatPick').value;
    var summary = $('hbSummary').value.trim();
    var aud = $('hbAudPick').value || null;
    var isLink = $('hbKind').value === 'link';
    /* The database holds the scheme in lower case (`handbook_docs_link`). */
    var link = isLink ? $('hbLink').value.trim().replace(/^https:\/\//i, 'https://') : '';
    if (isLink && !/^https:\/\//i.test(link)) { say(m, SAID['bad-link']); $('hbLink').focus(); return; }
    var f = (!d && !isLink) ? $('hbFile').files[0] : null;
    if (!d && !isLink && !fileOk(f, m)) { $('hbFile').focus(); return; }
    var id = d ? d.id : (st.newId || (st.newId = uuid()));
    /* The button keeps its word and turns its ring while the file goes
       (ADspaceActs; HBK-2). */
    btn.disabled = true;
    say(m, '');
    var stored = f ? upload(id, f) : Promise.resolve(null), kept = null;
    stored.then(function (path) {
      kept = path;
      return rpc('handbook_save', { p_id: id, p_title: title, p_category: cat, p_summary: summary || null,
                                    p_link: isLink ? link : (d ? d.link_url : null) })
        .then(function () {
          if (aud === ((d && d.department_id) || null)) return null;
          return rpc('handbook_audience_set', { p_id: id, p_department: aud });
        })
        .then(function () {
          if (!path) return null;
          return rpc('handbook_add_version', { p_doc: id, p_path: path, p_name: f.name, p_size: f.size,
                                               p_mime: f.type || null, p_note: null });
        });
    }).then(function () {
      kept = null;
      btn.disabled = false;
      if (!d) st.newId = null;
      window.ADspaceSheet.clean();
      shutSheet();
      say($('hbListMsg'), d ? 'Saved.' : 'Added.', 'ok');
      return load();
    }).catch(function (e) {
      btn.disabled = false;
      /* A file stored for a version that was never written is taken away,
         so a try leaves no object behind. */
      if (kept) db.storage.from(BUCKET).remove([kept]).catch(function () {});
      say(m, said(e));
    });
  });

  /* ---- New version --------------------------------------------------------- */
  function openVersion(d, opener) {
    st.verFor = d;
    say($('hbVerMsg'), '');
    /* The sheet names the file it adds to (2026-10-27, HBK-3). */
    $('hbVerTitle').textContent = 'New version of ' + (d.title || 'this file');
    $('hbVerFile').value = '';
    $('hbVerNote').value = '';
    window.ADspaceSheet.show($('hbVerSheet'), { opener: opener || null });
  }
  $('hbVerCancel').addEventListener('click', function () { window.ADspaceSheet.close(); st.verFor = null; });
  $('hbVerClose').addEventListener('click', function () { $('hbVerCancel').click(); });
  $('hbVerSave').addEventListener('click', function () {
    var m = $('hbVerMsg'), btn = $('hbVerSave'), d = st.verFor;
    if (!d) return;
    var f = $('hbVerFile').files[0];
    if (!fileOk(f, m)) { $('hbVerFile').focus(); return; }
    btn.disabled = true;
    say(m, '');
    var kept = null;
    upload(d.id, f).then(function (path) {
      kept = path;
      return rpc('handbook_add_version', { p_doc: d.id, p_path: path, p_name: f.name, p_size: f.size,
                                           p_mime: f.type || null, p_note: $('hbVerNote').value.trim() || null });
    }).then(function (r) {
      kept = null;
      btn.disabled = false;
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      st.verFor = null;
      say($('hbListMsg'), 'Version ' + r.version + ' saved.', 'ok');
      return load();
    }).catch(function (e) {
      btn.disabled = false;
      if (kept) db.storage.from(BUCKET).remove([kept]).catch(function () {});
      say(m, said(e));
    });
  });

  /* ---- Archive, restore, delete ------------------------------------------- */
  function archive(d, on) {
    var go = function () {
      rpc('handbook_archive', { p_id: d.id, p_on: on }).then(function () {
        say($('hbListMsg'), on ? 'Archived.' : 'Restored.', 'ok');
        return load();
      }).catch(function (e) { say($('hbListMsg'), said(e)); });
    };
    /* The way back never asks. */
    if (!on) { go(); return; }
    window.ADspaceConfirm.ask({ title: 'Archive?', body: 'Colleagues will no longer see it. An admin can restore it.',
                                go: 'Archive', tone: 'warn' }, go);
  }
  function remove(d) {
    var n = (st.vers[d.id] || []).length;
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: '"' + d.title + '"' + (n ? ' and its ' + n + (n === 1 ? ' version' : ' versions') : '') + ' will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger',
      field: { label: 'Type the title to confirm', match: d.title, mismatch: 'That does not match. Type the title exactly as shown.' }
    }, function (typed) {
      rpc('handbook_delete', { p_id: d.id, p_title: typed }).then(function (r) {
        var paths = r.paths || [];
        /* The rows are gone; the files follow. A file that will not go is
           left behind unreachable, which costs storage and nothing else. */
        var gone = paths.length ? db.storage.from(BUCKET).remove(paths).catch(function () {}) : Promise.resolve();
        return gone.then(function () {
          say($('hbListMsg'), 'Deleted.', 'ok');
          return load();
        });
      }).catch(function (e) { say($('hbListMsg'), said(e)); });
    });
  }

  /* ---- Filters ------------------------------------------------------------- */
  var lastFind = '';
  function filtered() {
    var f = $('hbFind').value;
    if (f === lastFind) return;
    lastFind = f;
    if (st.loaded) paint();
  }
  ['input', 'change'].forEach(function (ev) {
    $('hbFind').addEventListener(ev, filtered);
  });

  /* ---- Public holidays, read only (2026-12-01) ----------------------------
     The days the office is closed, for every colleague whatever their
     access: this year and the next, a year at a time (Year as a segment, as
     Settings' #holSheet), Date · Day · Holiday, the next one marked and a
     day gone by in the mute ink. Read through `public_holidays_between`
     alone; editing stays in Settings › Public holidays, named by one quiet
     Edit in Settings for a colleague who holds it. My Work's calendar opens
     the same sheet (`ADspaceHandbook.holidays`). */
  var hol = { rows: null, err: null, year: 0, toNext: false };
  function holToday() { return window.ADspaceClock.today(); }
  function readHol() {
    var y = Number(holToday().slice(0, 4));
    return db.rpc('public_holidays_between', { p_from: y + '-01-01', p_to: (y + 1) + '-12-31' }).then(function (r) {
      if (r.error) throw r.error;
      hol.rows = r.data || []; hol.err = null;
    }).catch(function (e) { hol.rows = null; hol.err = e; }).then(paintHol);
  }
  function paintHol() {
    var box = $('hbHolList');
    if (!box) return;
    var yearRow = $('hbHolYearRow');
    $('hbHolPdf').hidden = $('hbHolLang').hidden = true;
    if (hol.err) {
      yearRow.hidden = true;
      window.ADspaceState.failLine(box, 'Public holidays', (hol.err && hol.err.message) || '', function () { hol.err = null; paintHol(); readHol(); });
      return;
    }
    if (!hol.rows) { yearRow.hidden = true; window.ADspaceState.skeleton(box, 4); return; }
    var t = holToday(), y = Number(t.slice(0, 4)), years = [y, y + 1];
    if (years.indexOf(hol.year) < 0) hol.year = y;
    var sel = $('hbHolYear'), opts = years.map(function (n) { return '<option value="' + n + '"' + (n === hol.year ? ' selected' : '') + '>' + n + '</option>'; }).join('');
    if (sel.innerHTML !== opts) { sel.innerHTML = opts; if (window.ADspaceForm && window.ADspaceForm.scan) window.ADspaceForm.scan(yearRow); }
    sel.value = String(hol.year);
    yearRow.hidden = false;
    var next = hol.rows.filter(function (h) { return h.day >= t; })[0];
    var rows = hol.rows.filter(function (h) { return Number(h.day.slice(0, 4)) === hol.year; });
    if (!rows.length) { window.ADspaceState.emptyLine(box, 'No holidays.'); return; }
    $('hbHolPdf').hidden = $('hbHolLang').hidden = false;
    box.innerHTML = '<div class="ind-row ind-head is-hol is-holread" aria-hidden="true"><span>Date</span><span>Day</span><span>Holiday</span></div>' +
      rows.map(function (h) {
        var wd = window.ADspaceClock.weekday(h.day), isNext = next && h.day === next.day;
        return '<div class="ind-row is-hol is-holread' + (h.day < t ? ' is-past' : '') + (isNext ? ' is-next' : '') + '">' +
          '<span class="ind-zh hol-date">' + esc(window.ADspaceClock.date(h.day, { year: false })) + '</span>' +
          '<span class="hol-dow">' + esc(window.ADspaceClock.WDAY[wd]) + '</span>' +
          '<span class="ind-name">' + esc(h.name) + (isNext ? ' <span class="chip">Next</span>' : '') + '</span></div>';
      }).join('');
    /* Opened, the next one is in view, never a list of days gone by. */
    if (hol.toNext) {
      hol.toNext = false;
      var nx = box.querySelector('.is-next');
      if (nx) nx.scrollIntoView({ block: 'nearest' });
    }
  }
  function openHolidays(opener) {
    hol.rows = null; hol.err = null; hol.year = 0; hol.toNext = true;
    $('hbHolEdit').hidden = !(bridge.may && bridge.may('team.settings', 'work'));
    say($('hbHolMsg'), '');
    /* The PDF's library is fetched as the sheet opens, so Download can open
       its tab at the press (an iPhone's Save to Files). */
    if (bridge.need) bridge.need(['documents']).catch(function () {});
    paintHol();
    window.ADspaceSheet.show($('hbHolSheet'), { opener: opener });
    readHol();
  }
  /* ---- The year's public holidays as a PDF (2026-12-01) --------------------
     It replaces the old "List of public holidays" document: the internal
     template (ALP: FOR INTERNAL USE at the head, PRIVATE & CONFIDENTIAL and
     the page count at the foot, `ADspaceDocs.templateOf('holidays')`), the
     title over a hairline, then the year's holidays numbered, consecutive
     days of one holiday a row (Chinese New Year · Mon – Fri · 16 – 20 Feb),
     the days observed counted, and the note under them: its words the
     template store's `hr.holidays.note` (Settings › Templates), its days
     the Business setting `leave_notice_days`. English and 中文 draw alike
     but for their words; a holiday's name prints as the team typed it. */
  var HOL_WORD = {
    en: { title: function (y) { return 'List of public holidays ' + y; }, no: 'No.', name: 'Holiday', day: 'Day', date: 'Date',
          total: function (n) { return 'Public holidays observed: ' + n + (n === 1 ? ' day' : ' days'); },
          days: function (n) { return n + (n === 1 ? ' day' : ' days'); } },
    zh: { title: function (y) { return y + '年公众假期列表'; }, no: '序号', name: '假期', day: '星期', date: '日期',
          total: function (n) { return '公众假期共 ' + n + ' 天'; },
          days: function (n) { return n + '天'; } }
  };
  var WD_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  /* Consecutive days of one holiday (its name without the bracket: Chinese
     New Year and Chinese New Year (second day)) are one row under that name;
     a day standing alone keeps its whole stored name (Wesak Day (replacement
     holiday)). */
  function holGroups(rows) {
    var base = function (n) { return String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim(); }, out = [];
    rows.forEach(function (h) {
      var last = out[out.length - 1];
      if (last && base(h.name) === last.base && window.ADspaceClock.addDays(last.to, 1) === h.day) { last.to = h.day; last.n++; last.name = last.base; return; }
      out.push({ name: h.name, base: base(h.name) || h.name, from: h.day, to: h.day, n: 1 });
    });
    return out;
  }
  function holDayWord(g, zh) {
    var C = window.ADspaceClock, a = C.weekday(g.from), b = C.weekday(g.to);
    if (g.n === 1) return zh ? WD_ZH[a] : C.WDAY[a];
    return zh ? WD_ZH[a] + ' – ' + WD_ZH[b] : C.WDAY[a].slice(0, 3) + ' – ' + C.WDAY[b].slice(0, 3);
  }
  function holDateWord(g, zh) {
    var C = window.ADspaceClock, pa = C.parts(g.from), pb = C.parts(g.to);
    if (zh) return (pa.mo + 1) + '月' + pa.d + '日' + (g.n === 1 ? '' : ' – ' + (pa.mo === pb.mo ? '' : (pb.mo + 1) + '月') + pb.d + '日');
    if (g.n === 1) return pa.d + ' ' + C.MON[pa.mo];
    return pa.mo === pb.mo ? pa.d + ' – ' + pb.d + ' ' + C.MON[pa.mo] : pa.d + ' ' + C.MON[pa.mo] + ' – ' + pb.d + ' ' + C.MON[pb.mo];
  }
  /* The note, filled: '' where the template or the setting is missing, so
     the list still prints. */
  function holNote(lang) {
    var M = window.ADspaceMoney, n = M && M.setting ? M.setting('leave_notice_days') : null;
    if (n == null) return Promise.resolve('');
    return db.rpc('template_render', { p_key: 'hr.holidays.note', p_lang: lang, p_values: { 'leave notice days': HOL_WORD[lang].days(Number(n)) } })
      .then(function (r) { return r.error || !r.data || r.data.error || (r.data.missing || []).length ? '' : String(r.data.text || ''); })
      .catch(function () { return ''; });
  }
  function holDraw(year, rows, lang, note) {
    var D = window.ADspaceDocs, w = HOL_WORD[lang], zh = lang === 'zh';
    return D.lib().then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (p) {
        pdf = p;
        return D.embedFonts(pdf, PDF, { cjk: zh });
      }).then(function (fonts) {
        var pn = D.pen(PDF, fonts, null, { kind: 'holidays' });
        var M = pn.M, R = pn.R, W = pn.W, H = pn.H, FLOOR = pn.BOT + 4, med = fonts.med || fonts.bold, book = fonts.font;
        var cjkIn = function (x) { return /[　-鿿＀-￯]/.test(String(x)); };
        var face = function (x, f) { return fonts.cjk && cjkIn(x) ? fonts.cjk : f || book; };
        var text = function (x, xx, yy, size, f, color) { if (x) pn.page.drawText(pn.safe(x), { x: xx, y: yy, size: size, font: face(x, f), color: color || pn.ink }); };
        var wrap = function (x, max, size, f) { return cjkIn(x) && fonts.cjk ? pn.wrapCjk(x, max, size, fonts.cjk) : pn.wrap(x, max, size, f || book); };
        var SZ = 10, LH = 14, PAD = 7;
        /* No. · Holiday · Day · Date, the name taking what is left. */
        var cw = [30, 0, 118, 122]; cw[1] = R - M - cw[0] - cw[2] - cw[3];
        var cx = [M, M + cw[0], M + cw[0] + cw[1], M + cw[0] + cw[1] + cw[2]];
        var pages = [], y;
        var heads = function () {
          [w.no, w.name, w.day, w.date].forEach(function (t, i) { text(t, cx[i], y, 9, med, pn.strong); });
          y -= PAD; pn.rule(y); y -= LH;
        };
        var newPage = function (first) {
          pn.page = pdf.addPage([W, H]); pages.push(pn.page); y = pn.head();
          if (first) {
            /* The form's title, as the template's opens its first page: the
               body times φ over a hairline (drawn here so 中文 takes its face). */
            var tz = D.TITLE, lines = wrap(w.title(year), R - M, tz, med);
            y -= 5;
            lines.forEach(function (ln, i) { text(ln, M, y - i * (tz + 4), tz, med, pn.strong); });
            y = y - (lines.length - 1) * (tz + 4) - 12;
            pn.rule(y); y -= 30;
          }
          heads();
        };
        newPage(true);
        var groups = holGroups(rows);
        groups.forEach(function (g, i) {
          var cells = [String(i + 1), g.name, holDayWord(g, zh), holDateWord(g, zh)].map(function (v, k) { return wrap(v, cw[k] - 8, SZ); });
          var h = Math.max.apply(null, cells.map(function (c) { return c.length; })) * LH;
          /* The last row carries the total and the note, never left alone. */
          if (y - h - (i === groups.length - 1 ? LH * 5 : 0) < FLOOR) newPage(false);
          cells.forEach(function (c, k) { c.forEach(function (ln, j) { text(ln, cx[k], y - j * LH, SZ); }); });
          y -= h - LH + PAD; pn.rule(y); y -= LH;
        });
        y -= 4;
        text(w.total(rows.length), M, y, SZ, med, pn.strong); y -= LH * 1.6;
        if (note) wrap(note, R - M, SZ).forEach(function (ln) { if (y < FLOOR) newPage(false); text(ln, M, y, SZ); y -= LH; });
        D.letterFoot(pn, pages, '', '', 0);
        D.meta(pdf, w.title(year), w.title(year));
        return pdf.save();
      });
    });
  }
  function holPdf(btn) {
    if (btn.disabled || !hol.rows) return;
    var lang = $('hbHolLang').value === 'zh' ? 'zh' : 'en', year = hol.year;
    var rows = hol.rows.filter(function (h) { return Number(h.day.slice(0, 4)) === year; });
    var D = window.ADspaceDocs, tab = D && D.tabFor ? D.tabFor() : null;
    btn.disabled = true; say($('hbHolMsg'), '');
    var done = function () { btn.disabled = false; };
    (bridge.need ? bridge.need(['documents']) : Promise.resolve()).then(function () {
      return holNote(lang);
    }).then(function (note) {
      return holDraw(year, rows, lang, note);
    }).then(function (bytes) {
      return window.ADspaceDocs.save(new Blob([bytes], { type: 'application/pdf' }), HOL_WORD[lang].title(year) + '.pdf', tab, lang === 'zh');
    }).then(done).catch(function () {
      if (window.ADspaceDocs) window.ADspaceDocs.shut(tab);
      done();
      say($('hbHolMsg'), window.ADspaceWords.line.pdfFail);
    });
  }
  $('hbHolPdf').addEventListener('click', function () { holPdf(this); });
  $('hbHolOpen').addEventListener('click', function () { openHolidays(this); });
  $('hbHolClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('hbHolYear').addEventListener('change', function () { hol.year = Number(this.value); paintHol(); });
  /* Settings, Office, with Public holidays' row in focus. */
  $('hbHolEdit').addEventListener('click', function () {
    window.ADspaceSheet.close();
    history.replaceState(null, '', '/admin/?s=settings&tab=agency&open=holidays');
    if (bridge.show) bridge.show('settings');
  });

  function enter() {
    say($('hbListMsg'), '');
    load();
  }

  window.ADspaceHandbook = { enter: enter, reload: load, holidays: openHolidays, holidayPdf: function (year, rows, lang, note) { return holDraw(year, rows, lang, note); }, holidayGroups: holGroups };
  if (bridge.handbookReady) bridge.handbookReady();
})();

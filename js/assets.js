/*
 * Company assets, release 1 (2026-12-05; the mockups the user approved on
 * 2026-12-05, docs/rules/assets.md).
 *
 *   * Team › Assets (`tab=assets`, at `team.assets`): the register, a card a
 *     group of types (Devices, Shared gear, Access and parking, Other), its
 *     figures over the bar; an asset opens in place (`asset=`): Purchase and
 *     details, Holders, Files and History beside its Value and Next step.
 *     Add asset, Edit, Assign, Return and Delete (an asset nothing names) are
 *     questions in `ADspaceConfirm`; each act carries its Undo.
 *   * My records › Assets (`view=assets`, behind My records' proof): what
 *     the colleague holds, the asset terms and Acknowledge, what they
 *     returned (`enterMine`).
 *   * A colleague's Onboarding › Assets reads the register (`onboardPart`).
 *   * Settings › Assets: the types and their useful life (`openTypes`).
 *
 * Status and value are the database's (`asset_json`): never worked out
 * here. Shared-gear loans by QR sheet are the next release.
 */
(function () {
  'use strict';
  var API = window.ADspaceAPI;
  var db = API && API.client;
  if (!API || !API.configured || !db) return;

  var $ = function (id) { return document.getElementById(id); };
  var bridge = window.ADspaceAdmin || {};
  var UI = window.ADspaceState;
  var W = window.ADspaceWords;
  function esc(s) { return W.esc(s); }
  var I = window.ADspaceIcons;
  var DOTS = I.glyph('more'), CHEV = I.glyph('chevron'), BACK = I.glyph('back'), PEN = I.glyph('pen'),
      PLUS = I.glyph('plus'), FILE = I.glyph('doc'), CAM = I.glyph('camera'), RET = I.glyph('reopen');

  function may(level) { return Boolean(bridge.may && bridge.may('team.assets', level)); }
  function day(s) { return s ? (window.ADspaceClock.date(String(s).slice(0, 10)) || String(s)) : ''; }
  function today() { return window.ADspaceClock.today(); }
  function money(n, cents) { var M = window.ADspaceMoney; return n == null ? '' : cents ? M.money2(n) : M.money(n); }
  function msg(id, text, kind) { var m = typeof id === 'string' ? $(id) : id; if (!m) return; m.textContent = text || ''; m.className = 'msg' + (kind && text ? ' ' + kind : ''); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function rpc(fn, args) { return db.rpc(fn, args || {}).then(function (r) { return r; }).catch(function (e) { return { error: e }; }); }

  var SAID = {
    denied: 'You do not have permission to change assets. Please ask an admin.',
    'not-found': 'This asset no longer exists. Refresh the page.',
    stale: 'Not saved. This asset was changed by someone else. The latest version is now shown.',
    'bad-type': 'Choose a type.',
    'bad-name': 'Enter a name of up to 120 characters.',
    'bad-cost': 'Enter the cost as an amount, for example 5499.00.',
    'bad-date': 'Choose a date that is not in the future.',
    'bad-due': 'Choose a due back date on or after the handover date.',
    'bad-supplier': 'Choose a supplier from the list.',
    'bad-condition': 'Choose a condition.',
    'bad-colleague': 'Choose an active colleague.',
    'not-available': 'This asset is already held. Refresh the page.',
    returned: 'This asset has already been returned. Refresh the page.',
    'note-needed': 'Describe what is wrong.',
    acknowledged: 'This assignment has been acknowledged, so it cannot be undone. Return the asset instead.',
    'moved-on': 'This asset has been assigned again since, so the return cannot be undone.',
    'not-returned': 'This asset has not been returned. Refresh the page.',
    'in-use': 'This asset has been assigned before, so it is kept with its history.',
    mismatch: 'That reference does not match. Enter it as shown.',
    'no-number': 'Asset numbers are not set up. Please contact an admin.',
    'no-terms': 'The asset terms are not set up yet. Please contact an admin.',
    taken: 'A type already has this name. Enter another name.',
    'bad-group': 'Choose a group.',
    'bad-life': 'Enter a useful life of 1 to 30 years, or leave it empty for no value.',
    'too-long': 'Shorten the text.'
  };
  function said(r) {
    var m = r && r.error && (r.error.message || '');
    if (m && /could not find|does not exist|schema cache/i.test(m)) return W.line.notYet;
    var d = (r && r.data) || r || {};
    if (d.error === 'too-long' && d.max) return 'Keep it to ' + d.max.toLocaleString('en') + ' characters.';
    return SAID[d.error] || 'Not saved. Please try again.';
  }

  var GROUPS = [['device', 'Devices'], ['gear', 'Shared gear'], ['access', 'Access and parking'], ['other', 'Other']];
  var STATE = { available: ['Available', 'is-off'], assigned: ['Assigned', 'is-ok'] };
  var COND = { 'new': 'New', good: 'Good', fair: 'Fair', damaged: 'Damaged', missing: 'Missing parts' };
  var KIND = { receipt: 'Receipt', photo: 'Photo', handover: 'Handover photo', 'return': 'Return photo' };
  function chip(a) {
    var s = STATE[a.state] || STATE.available;
    if (a.state === 'assigned' && a.holder && !a.holder.acked_at) s = ['Waiting for acknowledgement', 'is-warn'];
    return '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>';
  }

  var st = { rows: null, types: [], people: [], suppliers: [], terms: null, find: '', fstate: '', fheld: '',
             open: null, rec: null, picking: false, picked: {}, wired: false };

  // ---- Team › Assets ------------------------------------------------------
  function wire() {
    if (st.wired) return;
    st.wired = true;
    $('astFind').addEventListener('input', function () { st.find = this.value.trim().toLowerCase(); paint(); });
    $('astState').addEventListener('change', function () { st.fstate = this.value; paint(); });
    $('astHeld').addEventListener('change', function () { st.fheld = this.value; paint(); });
    $('astAdd').addEventListener('click', function () { openEdit(null, this); });
    $('astSelect').addEventListener('click', function () { st.picking = true; st.picked = {}; paint(); });
    $('astDone').addEventListener('click', function () { st.picking = false; st.picked = {}; paint(); });
    $('astDel').addEventListener('click', delPicked);
    $('astBulkAll').addEventListener('change', function () {
      var on = this.checked;
      st.picked = {};
      if (on) (st.rows || []).filter(matches).forEach(function (a) { if (!a.used) st.picked[a.id] = a; });
      paint();
    });
    window.addEventListener('popstate', function () { if ($('teamAssetsPane') && !$('teamAssetsPane').hidden) enter(); });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#teamAssetsPane .team-act')) shutMenus(); });
    if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutMenus);
  }
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#teamAssetsPane .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#teamAssetsPane .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function enter() {
    wire();
    st.open = new URLSearchParams(location.search).get('asset') || null;
    $('astAdd').hidden = !may('work');
    load();
  }
  function urlState() { return { asset: st.open || '' }; }
  function setUrl() { if (bridge.setUrl) bridge.setUrl(); }
  function pushUrl() { if (bridge.pushUrl) bridge.pushUrl(); else setUrl(); }

  function load() {
    var box = $('astList');
    if (!st.rows) UI.skeleton(box, 4);
    return rpc('assets_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { st.rows = null; $('astTallies').hidden = true; UI.failLine(box, 'The assets', said(r), load); return; }
      st.rows = d.rows || []; st.types = d.types || []; st.people = d.people || []; st.suppliers = d.suppliers || [];
      st.terms = d.terms || null; st.nextRef = d.next_ref || '';
      fillHeld();
      if (st.open) return openRec(st.open);
      paint();
    });
  }
  function fillHeld() {
    var sel = $('astHeld'), names = {};
    st.rows.forEach(function (a) { if (a.holder) names[a.holder.member_id || a.holder.name] = a.holder.name; });
    var keep = st.fheld;
    sel.innerHTML = '<option value="">All people</option>' + Object.keys(names).sort(function (x, y) { return names[x].localeCompare(names[y]); })
      .map(function (k) { return '<option value="' + esc(k) + '">' + esc(names[k]) + '</option>'; }).join('');
    sel.value = names[keep] ? keep : '';
    st.fheld = sel.value;
  }
  function matches(a) {
    if (st.fstate && a.state !== st.fstate) return false;
    if (st.fheld && !(a.holder && (a.holder.member_id || a.holder.name) === st.fheld)) return false;
    if (!st.find) return true;
    return [a.name, a.ref, a.type, a.serial, a.location, a.holder && a.holder.name].join(' ').toLowerCase().indexOf(st.find) > -1;
  }
  function paintTallies() {
    var box = $('astTallies'), all = st.rows || [];
    box.hidden = !all.length;
    if (!all.length) return;
    var n = function (s) { return all.filter(function (a) { return a.state === s; }).length; };
    var valued = all.filter(function (a) { return a.value != null; });
    var val = valued.reduce(function (t, a) { return t + Number(a.value); }, 0), cost = valued.reduce(function (t, a) { return t + Number(a.cost || 0); }, 0);
    var waiting = all.filter(function (a) { return a.holder && !a.holder.acked_at; }).length;
    var cell = function (label, fig, line, warn) {
      return '<div class="tally-cell' + (warn ? ' is-warn' : '') + '"><span>' + esc(label) + '</span><b>' + esc(fig) + '</b>' + (line ? '<small>' + esc(line) + '</small>' : '') + '</div>';
    };
    box.innerHTML = '<div class="tally ast-tally">' +
      cell('Assets', String(all.length), n('assigned') + ' assigned · ' + n('available') + ' available') +
      cell('Current value', money(val), valued.length ? 'of ' + money(cost) : '') +
      cell('Waiting for acknowledgement', String(waiting), '', waiting > 0) + '</div>';
  }
  function paint() {
    var box = $('astList');
    $('astRec').hidden = true; box.hidden = false; $('astBar').hidden = false;
    if (!st.picking) $('astBulk').hidden = true;
    /* A write set the rows aside: read them again before drawing. */
    if (!st.rows) { load(); return; }
    paintTallies();
    var all = st.rows, rows = all.filter(matches);
    $('astCount').textContent = !all.length ? '' : rows.length === all.length ? plural(all.length, 'asset', 'assets') : rows.length + ' of ' + all.length;
    $('astSelect').hidden = st.picking || !all.length || !may('manage');
    paintBulk(rows);
    if (!all.length) { UI.emptyLine(box, 'No assets.', may('work') ? 'Add asset' : '', function () { openEdit(null, $('astAdd')); }); return; }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        st.find = ''; st.fstate = ''; st.fheld = ''; $('astFind').value = ''; $('astState').value = ''; $('astHeld').value = ''; paint();
      });
      return;
    }
    box.innerHTML = '';
    var G = window.ADspaceGroup, filtered = rows.length !== all.length;
    GROUPS.forEach(function (g) {
      var mine = rows.filter(function (a) { return (a.grp || 'other') === g[0]; });
      if (!mine.length) return;
      box.appendChild(G.section({
        route: 'assets', key: g[0], name: g[1], count: mine.length, shut: !filtered && G.shut('assets', g[0], false),
        table: function () {
          var t = G.table('svc-row ast-row prow', ['Asset', 'Held by', 'Current value', 'Status', '']);
          G.more(t, mine, 30, 'assets', row);
          return t;
        }
      }));
    });
  }
  /* Select (the bar's rare act): the shared bulk bar, Delete drawn once an
     asset is ticked; one with history is never ticked. */
  function paintBulk(rows) {
    var bar = $('astBulk');
    bar.hidden = !st.picking;
    if (!st.picking) return;
    var free = (rows || []).filter(function (a) { return !a.used; }), n = Object.keys(st.picked).length;
    $('astBulkCount').textContent = n + ' selected';
    $('astBulkAll').checked = n > 0 && n === free.length;
    $('astBulkAll').indeterminate = n > 0 && n < free.length;
    $('astBulkAll').disabled = !free.length;
    $('astDel').hidden = !n;
  }
  function row(a) {
    var picking = st.picking, el = document.createElement(picking ? 'label' : 'button');
    if (!picking) el.type = 'button';
    el.className = 'svc-row ast-row prow' + (picking ? ' is-picking' : '');
    var meta = [a.ref, a.type, a.serial ? 'SN ' + a.serial : ''].filter(Boolean);
    var held = a.holder ? esc(a.holder.name) : '<span class="muted">—</span>';
    /* On a phone (`.prow`): the name over its reference and holder, the
       state on the name's line, the value under it. */
    el.innerHTML = '<span class="svc-name pr-main"><b>' + esc(a.name) + '</b><small>' + esc(meta.join(' · ')) + '</small>' +
      '<small class="ast-who">' + (a.holder ? esc(a.holder.name) : '—') + '</small></span>' +
      '<span class="ast-held">' + held + '</span>' +
      '<span class="ast-val svc-amt pr-end">' + (a.value == null ? '<span class="muted">—</span>' : '<b>' + esc(money(a.value)) + '</b>') + '</span>' +
      '<span class="ast-state pr-state">' + chip(a) + '</span>' +
      (picking ? '<span class="ast-go pr-lead"><input type="checkbox" value="' + esc(a.id) + '"' + (st.picked[a.id] ? ' checked' : '') +
        (a.used ? ' disabled' : '') + ' aria-label="Select ' + esc(a.name) + '"></span>' : '<span class="ast-go">' + CHEV + '</span>');
    if (picking) {
      el.querySelector('input').addEventListener('change', function () {
        if (this.checked) st.picked[a.id] = a; else delete st.picked[a.id];
        paintBulk((st.rows || []).filter(matches));
      });
    } else {
      el.addEventListener('click', function () { st.open = a.id; pushUrl(); openRec(a.id); });
    }
    return el;
  }
  /* Delete several (Select): only assets nothing names may be ticked; each
     is deleted by its reference, one call an asset. */
  function delPicked() {
    var list = Object.keys(st.picked).map(function (k) { return st.picked[k]; });
    if (!list.length) return;
    window.ADspaceConfirm.ask({
      title: 'Delete ' + plural(list.length, 'asset', 'assets') + '?', tone: 'danger', go: 'Delete', wait: true,
      body: list.map(function (a) { return a.ref; }).join(', ') + ' will be deleted. There is no restore.',
      field: { label: 'Type ' + list.length + ' to confirm', match: String(list.length) }
    }, function () {
      return list.reduce(function (p, a) {
        return p.then(function (why) {
          if (why) return why;
          return rpc('asset_delete', { p_id: a.id, p_ref: a.ref }).then(function (r) {
            var d = r.data || {};
            return r.error || d.error ? a.ref + ': ' + said(r) : '';
          });
        });
      }, Promise.resolve('')).then(function (why) {
        st.picking = false; st.picked = {}; st.rows = null; load();
        if (!why) msg('astMsg', plural(list.length, 'asset', 'assets') + ' deleted.', 'ok');
        return why;
      });
    });
  }

  // ---- The record -----------------------------------------------------------
  function openRec(id) {
    var rec = $('astRec');
    $('astList').hidden = true; $('astBar').hidden = true; $('astTallies').hidden = true; $('astBulk').hidden = true; rec.hidden = false;
    if (!st.rec || st.rec.row.id !== id) UI.skeleton(rec, 4);
    return rpc('asset_get', { p_id: id }).then(function (r) {
      if (st.open !== id) return;
      var d = r.data || {};
      if (r.error || d.error) {
        if (d.error === 'not-found') { st.open = null; st.rec = null; setUrl(); paint(); msg('astMsg', SAID['not-found'], 'err'); return; }
        UI.failLine(rec, 'The asset', said(r), function () { openRec(id); });
        return;
      }
      st.rec = d;
      paintRec();
    });
  }
  function fact(label, value) {
    return '<div><dt>' + esc(label) + '</dt><dd' + (value ? '' : ' class="is-empty"') + '>' + (value || 'Not set') + '</dd></div>';
  }
  function holderRow(h) {
    var open = !h.returned_on;
    var line = open
      ? ['Since ' + day(h.handed_on), h.acked_at ? 'Acknowledged terms v' + h.terms_version + ' on ' + day(h.acked_at) : '',
         'Handed over in ' + COND[h.condition] + ' condition', h.due_back ? 'Due back ' + day(h.due_back) : '']
      : [day(h.handed_on) + ' to ' + day(h.returned_on), 'Returned in ' + COND[h.return_condition] + ' condition' + (h.received_by ? ', received by ' + h.received_by : ''),
         h.return_note || ''];
    var s = open ? (h.acked_at ? ['Holding', 'is-ok'] : ['Waiting for acknowledgement', 'is-warn']) : ['Returned', 'is-off'];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(h.name) + '</b><small>' + esc(line.filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  function fileTile(f) {
    return '<span class="ast-file' + (f.removed_at ? ' is-off' : '') + '"><button class="btn btn-sm btn-quiet" type="button" data-a="file" data-id="' + esc(f.id) + '">' +
      (f.kind === 'receipt' ? FILE : CAM) + '<span>' + esc(f.name) + '</span></button>' +
      (may('work') ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions for ' + esc(f.name) + '" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" hidden role="menu"><button class="kmenu-item' + (f.removed_at ? '' : ' is-danger') + '" data-g="' + (f.removed_at ? '5' : '6') +
        '" type="button" role="menuitem" data-a="' + (f.removed_at ? 'unfile' : 'unfile-go') + '" data-id="' + esc(f.id) + '">' + (f.removed_at ? 'Restore' : 'Remove') + '</button></div></span>' : '') +
      '</span>';
  }
  function history(d) {
    var a = d.row, out = [];
    d.assignments.forEach(function (h) {
      out.push({ at: h.created_at, who: h.handed_by, what: 'Assigned to ' + h.name, key: a.id });
      if (h.acked_at) out.push({ at: h.acked_at, who: h.name, what: 'Acknowledged by ' + h.name, key: a.id });
      if (h.returned_on) out.push({ at: h.returned_on + 'T12:00:00', who: h.received_by, what: 'Returned by ' + h.name, key: a.id,
        detail: COND[h.return_condition] + (h.return_note ? ' · ' + h.return_note : '') });
    });
    out.push({ at: a.created_at, who: a.made_by, what: a.cost != null ? 'Added at ' + money(a.cost) : 'Added', key: a.id });
    return out.sort(function (x, y) { return String(y.at).localeCompare(String(x.at)); });
  }
  function nextStep(a) {
    if (!may('work')) return '';
    if (a.state === 'available') return '<p class="railnote">Available to assign.</p><button class="btn btn-primary ast-next" type="button" data-a="assign">Assign</button>';
    if (a.holder && !a.holder.acked_at) return '<p class="railnote">Waiting for ' + esc(a.holder.name) + ' to acknowledge it in My records.</p>';
    if (a.holder) return '<p class="railnote">Held by ' + esc(a.holder.name) + (a.holder.due_back ? ' until ' + esc(day(a.holder.due_back)) : '') + '.</p>';
    return '';
  }
  function paintRec() {
    var d = st.rec, a = d.row, rec = $('astRec'), work = may('work');
    var menu = (work ? '<button class="kmenu-item" data-g="2" type="button" role="menuitem" data-a="edit">Edit</button>' +
        (a.state === 'available' ? '<button class="kmenu-item" data-g="3" type="button" role="menuitem" data-a="assign">Assign</button>'
          : '<button class="kmenu-item" data-g="3" type="button" role="menuitem" data-a="return">Return</button>') : '') +
      (!a.used && may('manage') ? '<button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-a="delete" data-need="team.assets:manage">Delete</button>' : '');
    var files = d.files.filter(function (f) { return !f.removed_at || work; });
    var open = d.assignments.filter(function (h) { return !h.returned_on; })[0];
    var details = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>Purchase and details</h2></div>' +
        (work ? '<button class="iconbtn" type="button" data-a="edit" aria-label="Edit purchase and details" title="Edit">' + PEN + '</button>' : '') + '</div>' +
        '<dl class="facts ast-facts">' + fact('Supplier', a.supplier ? esc(a.supplier) : '') + fact('Purchased', esc(day(a.purchased_on))) +
          fact('Cost', a.cost != null ? esc(money(a.cost, true)) : '') + fact('Serial', esc(a.serial || '')) +
          fact('Warranty until', esc(day(a.warranty_until))) + fact('Condition', esc(COND[a.condition] || '')) +
          fact('Location', esc(a.location || '')) + fact('Bukku bill', esc(a.bukku_bill || '')) +
          (a.note ? fact('Note', esc(a.note)) : '') + '</dl>' +
        '<div class="ast-files">' + files.map(fileTile).join('') +
          (work ? '<button class="btn btn-sm btn-quiet" type="button" data-a="addfile">' + PLUS + 'Add receipt or photo</button>' : '') + '</div></section>';
    var holders = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>Holders</h2>' +
        (d.assignments.length ? '<span class="tab-n">' + d.assignments.length + '</span>' : '') + '</div>' +
        (work ? open ? '<button class="btn btn-sm btn-quiet" type="button" data-a="return">' + RET + 'Return</button>'
          : '<button class="btn btn-sm btn-quiet" type="button" data-a="assign">' + PLUS + 'Assign</button>' : '') + '</div>' +
        (d.assignments.length ? '<div class="ast-holds">' + d.assignments.map(holderRow).join('') + '</div>' : '<p class="empty">Not assigned yet.</p>') + '</section>';
    var hist = '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>History</h2></div></div><div class="ast-log" id="astLog"></div></section>';
    var value = '<div class="railblock"><h3 class="railtitle">Value</h3><dl class="railmoney">' +
        '<div><dt>Bought for</dt><dd>' + (a.cost != null ? esc(money(a.cost, true)) : '—') + '</dd></div>' +
        '<div><dt>Useful life</dt><dd>' + (a.life ? esc(plural(a.life, 'year', 'years')) : 'No value') + '</dd></div>' +
        '<div class="is-total"><dt>Current value</dt><dd>' + (a.value != null ? esc(money(a.value, true)) : '—') + '</dd></div></dl></div>';
    var next = nextStep(a);
    rec.innerHTML = '<button class="backlink" type="button" data-a="back">' + BACK + 'Back</button>' +
      '<section class="panel rec-head ast-head"><div class="rec-id is-nomark">' +
        '<div class="rec-who"><div class="rec-name"><h2>' + esc(a.name) + '</h2></div><p class="rec-id-meta">' +
          [a.ref, a.type, a.holder ? 'Held by ' + a.holder.name : ''].filter(Boolean).map(function (x) { return '<span class="nb">' + esc(x) + '</span>'; }).join(' · ') + '</p></div>' +
        '<div class="rec-ctl">' + chip(a) + (menu ? '<span class="team-act"><button class="kmenu-btn" type="button" data-a="menu" aria-label="More actions" aria-expanded="false">' + DOTS +
          '</button><div class="kmenu" hidden role="menu">' + menu + '</div></span>' : '') + '</div></div></section>' +
      '<div class="rec ast-body"><div class="rec-panes"><div class="msg" id="astRecMsg"></div><div class="rec-pane">' + details + holders + hist + '</div></div>' +
      '<aside class="rec-rail" aria-label="Asset value">' + value + (next ? '<div class="railblock"><h3 class="railtitle">Next step</h3>' + next + '</div>' : '') + '</aside></div>';
    if (window.ADspaceRecords) window.ADspaceRecords.paint($('astLog'), history(d), { empty: 'No entries.' });
    if (window.ADspaceActs && window.ADspaceActs.scan) window.ADspaceActs.scan(rec);
    Array.prototype.forEach.call(rec.querySelectorAll('.kmenu'), function (m) { if (window.ADspaceMenu.tidy) window.ADspaceMenu.tidy(m); });
    wireRec();
  }
  function wireRec() {
    var rec = $('astRec'), a = st.rec.row;
    Array.prototype.forEach.call(rec.querySelectorAll('[data-a]'), function (b) {
      b.addEventListener('click', function (e) {
        var k = b.getAttribute('data-a');
        e.stopPropagation();
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          shutMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
          return;
        }
        shutMenus();
        if (k === 'back') { st.open = null; st.rec = null; setUrl(); paint(); window.ADspaceChrome.scrollTo(0); }
        if (k === 'edit') openEdit(a, b);
        if (k === 'assign') openAssign({ asset: a, done: function () { openRec(a.id); } });
        if (k === 'return') openReturn(st.rec.assignments.filter(function (h) { return !h.returned_on; })[0], a, b);
        if (k === 'delete') delOne(a);
        if (k === 'addfile') addFile(a, b);
        if (k === 'file') openFile(b.getAttribute('data-id'), b);
        if (k === 'unfile-go' || k === 'unfile') fileRemove(b.getAttribute('data-id'), k === 'unfile-go');
      });
    });
  }
  function delOne(a) {
    window.ADspaceConfirm.ask({
      title: 'Delete asset?', tone: 'danger', go: 'Delete', wait: true,
      body: a.ref + ' · ' + a.name + ' and its files will be deleted. There is no restore.',
      field: { label: 'Type the reference to confirm', match: a.ref }
    }, function (v) {
      return rpc('asset_delete', { p_id: a.id, p_ref: v }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        st.open = null; st.rec = null; st.rows = null; setUrl(); load();
        msg('astMsg', a.ref + ' deleted.', 'ok');
        return '';
      });
    });
  }

  // ---- The questions --------------------------------------------------------
  function typeChoices() { return st.types.map(function (t) { return [t.id, t.name]; }); }
  function openEdit(a, opener) {
    var v = a || {};
    window.ADspaceConfirm.ask({
      title: a ? 'Edit asset' : 'Add asset', go: a ? 'Save' : 'Add asset', wait: true,
      body: a ? a.ref : (st.nextRef ? 'Its reference will be ' + st.nextRef + '.' : ''),
      fields: [
        { name: 'type_id', label: 'Type', choices: [['', 'Choose a type']].concat(typeChoices()), value: v.type_id || '', half: true },
        { name: 'name', label: 'Name', value: v.name || '', placeholder: 'MacBook Air M3', half: true },
        { name: 'serial', label: 'Serial number', value: v.serial || '', required: false, half: true },
        { name: 'condition', label: 'Condition', choices: [['new', 'New'], ['good', 'Good'], ['fair', 'Fair'], ['damaged', 'Damaged']], seg: true, value: v.condition || 'new', half: true },
        { name: 'location', label: 'Location', value: v.location || '', required: false },
        { head: 'Purchase', name: 'supplier_id', label: 'Supplier', choices: [['', 'No supplier']].concat(st.suppliers.map(function (s) { return [s.id, s.name]; })), value: v.supplier_id || '', required: false, half: true },
        { name: 'purchased_on', label: 'Purchased', type: 'date', value: v.purchased_on || '', required: false, half: true, max: today() },
        { name: 'cost', label: 'Cost', pre: window.ADspaceMoney.money(0).split(' ')[0], inputMode: 'decimal', check: 'number', value: v.cost != null ? Number(v.cost).toFixed(2) : '', required: false, half: true },
        { name: 'warranty_until', label: 'Warranty until', type: 'date', value: v.warranty_until || '', required: false, half: true },
        { name: 'bukku_bill', label: 'Bukku bill', value: v.bukku_bill || '', placeholder: 'PI-00231', required: false },
        { name: 'note', label: 'Note', rows: 2, value: v.note || '', required: false }
      ],
      check: function (x) { return !x.type_id ? SAID['bad-type'] : ''; }
    }, function (x) {
      var vals = { type_id: x.type_id, name: x.name, serial: x.serial, condition: x.condition, location: x.location,
        supplier_id: x.supplier_id, purchased_on: x.purchased_on, warranty_until: x.warranty_until, bukku_bill: x.bukku_bill, note: x.note,
        cost: x.cost === '' ? null : Number(String(x.cost).replace(/,/g, '')) };
      return rpc('asset_save', { p_id: a ? a.id : null, p_values: vals, p_expected: a ? a.updated_at : null }).then(function (r) {
        var d = r.data || {};
        if (d.error === 'stale' && a) { openRec(a.id); return said(r); }
        if (r.error || d.error) return said(r);
        st.rows = null;
        if (a) { openRec(a.id); return ''; }
        st.open = d.id; pushUrl(); load();
        return '';
      });
    });
  }
  /* Assign: the asset is chosen where it is not given (Onboarding's Assign
     asset), the colleague where they are not (an asset's record). */
  function openAssign(o) {
    var go = function () {
      var a = o.asset, free = (st.rows || []).filter(function (x) { return x.state === 'available'; });
      if (!a && !free.length) { if (o.say) o.say('No asset is available. Add one in Team › Assets.', 'warn'); return; }
      var people = st.people.slice();
      var t = st.terms && st.terms.version;
      window.ADspaceConfirm.ask({
        title: 'Assign asset', go: 'Assign', wait: true,
        body: a ? a.name + ' · ' + a.ref : '',
        fields: [
          a ? null : { name: 'asset', label: 'Asset', choices: [['', 'Choose an asset']].concat(free.map(function (x) { return [x.id, x.name + ' · ' + x.ref]; })) },
          o.member ? null : { name: 'member', label: 'Colleague', choices: [['', 'Choose a colleague']].concat(people.map(function (p) { return [p.id, p.name]; })), half: true },
          { name: 'on', label: 'Handed over on', type: 'date', value: today(), max: today(), half: !o.member },
          { name: 'condition', label: 'Condition', choices: [['new', 'New'], ['good', 'Good'], ['fair', 'Fair']], seg: true, value: 'good', half: true },
          { name: 'due', label: 'Due back', type: 'date', required: false, half: true, note: 'For a set period. Leave empty while they work here.' },
          { line: t ? 'Asset terms, version ' + t + '. ' + (o.memberName ? o.memberName : 'They') + ' acknowledge' + (o.memberName ? 's' : '') +
            ' them in My records. Until then, it shows as Waiting for acknowledgement.' : '' }
        ].filter(function (f) { return f && (f.line == null || f.line); }),
        check: function (x) { return x.asset === '' ? 'Choose an asset.' : x.member === '' ? SAID['bad-colleague'] : x.due && x.due < x.on ? SAID['bad-due'] : ''; }
      }, function (x) {
        var asset = a ? a.id : x.asset, member = o.member || x.member;
        return rpc('asset_assign', { p_asset: asset, p_member: member, p_on: x.on, p_condition: x.condition, p_due: x.due || null, p_files: null }).then(function (r) {
          var d = r.data || {};
          if (r.error || d.error) return said(r);
          st.rows = null;
          var who = (people.filter(function (p) { return p.id === member; })[0] || {}).name || o.memberName || '';
          var host = o.host || $('astRecMsg') || $('astMsg');
          if (o.done) o.done();
          setTimeout(function () {
            bridge.undoHere && bridge.undoHere((d.row ? d.row.name : 'Asset') + ' assigned' + (who ? ' to ' + who : '') + '.', function () {
              rpc('asset_undo', { p_kind: 'assign', p_id: d.id }).then(function (u) {
                var ud = u.data || {};
                if (u.error || ud.error) { msg(o.host ? o.host : 'astMsg', said(u), 'err'); return; }
                if (o.done) o.done();
              });
            }, o.host || $('astRecMsg') || host);
          }, 400);
          return '';
        });
      });
    };
    if (st.rows) go(); else rpc('assets_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { if (o.say) o.say(said(r), 'err'); return; }
      st.rows = d.rows || []; st.types = d.types || []; st.people = d.people || []; st.suppliers = d.suppliers || []; st.terms = d.terms || null;
      go();
    });
  }
  function openReturn(h, a, opener, done, host) {
    if (!h) return;
    window.ADspaceConfirm.ask({
      title: 'Return asset', go: 'Receive', wait: true,
      body: a.name + ' · ' + a.ref + ' · returned by ' + h.name,
      fields: [
        { name: 'on', label: 'Received on', type: 'date', value: today(), max: today(), min: h.handed_on },
        { name: 'condition', label: 'Condition', choices: [['good', 'Good'], ['fair', 'Fair'], ['damaged', 'Damaged'], ['missing', 'Missing parts']], seg: true, value: 'good' },
        { name: 'note', label: 'What is wrong', rows: 2, required: false }
      ],
      check: function (x) { return (x.condition === 'damaged' || x.condition === 'missing') && !String(x.note || '').trim() ? SAID['note-needed'] : ''; }
    }, function (x) {
      return rpc('asset_return', { p_assignment: h.id, p_on: x.on, p_condition: x.condition, p_note: x.note || '', p_files: null }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        st.rows = null;
        var after = done || function () { openRec(a.id); };
        after();
        setTimeout(function () {
          bridge.undoHere && bridge.undoHere(a.name + ' received from ' + h.name + '.', function () {
            rpc('asset_undo', { p_kind: 'return', p_id: h.id }).then(function (u) {
              var ud = u.data || {};
              if (u.error || ud.error) { msg(host || 'astRecMsg', said(u), 'err'); return; }
              after();
            });
          }, host || $('astRecMsg'));
        }, 400);
        return '';
      });
    });
  }

  // ---- Files ----------------------------------------------------------------
  function addFile(a, btn) {
    var pick = document.createElement('input');
    pick.type = 'file'; pick.accept = 'image/jpeg,image/png,application/pdf';
    pick.addEventListener('change', function () {
      var f = pick.files && pick.files[0];
      if (!f) return;
      var ext = /pdf$/i.test(f.type) ? 'pdf' : /png$/i.test(f.type) ? 'png' : 'jpg';
      if (f.size > 10 * 1024 * 1024) { msg('astRecMsg', 'Choose a file of 10 MB at most.', 'err'); return; }
      btn.disabled = true;
      var cfg = window.ADSPACE_CONFIG || {};
      db.functions.invoke((cfg.s3 && cfg.s3.functionName) || 'sign-upload', { body: { purpose: 'asset', assetId: a.id, ext: ext, size: f.size } }).then(function (r) {
        if (r.error || !r.data || !r.data.uploadUrl) throw new Error(SAID.denied);
        return fetch(r.data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': r.data.contentType }, body: f }).then(function (res) {
          if (!res.ok) throw new Error('The file could not be saved. Try again.');
          return rpc('asset_file_add', { p_asset: a.id, p_kind: ext === 'pdf' ? 'receipt' : 'photo', p_key: r.data.key, p_name: f.name, p_size: f.size });
        });
      }).then(function (x) {
        btn.disabled = false;
        var d = (x && x.data) || {};
        if (!x || x.error || d.error) { msg('astRecMsg', said(x), 'err'); return; }
        openRec(a.id);
      }).catch(function (e) { btn.disabled = false; msg('astRecMsg', (e && e.message) || 'The file could not be saved. Try again.', 'err'); });
    });
    pick.click();
  }
  function openFile(id, btn) {
    var Docs = window.ADspaceDocs;
    var tab = Docs && Docs.previewTab ? Docs.previewTab(false, { trace: false }) : null;
    if (btn) btn.disabled = true;
    db.functions.invoke('sign-download', { body: { asset: { file: id } } }).then(function (r) {
      if (!r || r.error) throw new Error('The file could not be opened. Try again.');
      return window.ADspaceAPI.fileOf(r.data).then(function (f) {
        if (!f) throw new Error('The file could not be opened. Try again.');
        var ext = /pdf/.test(f.type) ? 'pdf' : /png/.test(f.type) ? 'png' : 'jpg';
        return Docs.save(f, 'asset-file.' + ext, tab);
      });
    }).then(function () { if (btn) btn.disabled = false; })
      .catch(function (e) { if (btn) btn.disabled = false; if (tab && tab.close) tab.close(); msg('astRecMsg', e.message, 'err'); });
  }
  function fileRemove(id, remove) {
    rpc('asset_file_remove', { p_file: id, p_remove: remove }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { msg('astRecMsg', said(r), 'err'); return; }
      var a = st.rec.row;
      openRec(a.id).then(function () {
        if (remove && bridge.undoHere) bridge.undoHere('File removed.', function () { fileRemove(id, false); }, $('astRecMsg'));
      });
    });
  }

  // ---- My records › Assets ----------------------------------------------------
  var mine = { d: null };
  function mineCall(fn, args, then) {
    var P = window.ADspacePerf;
    if (P && P.mineCall) { P.mineCall(fn, args, then); return; }
    rpc(fn, args).then(function (r) { then(r.error ? { error: 'db' } : (r.data || {})); });
  }
  function enterMine() {
    var box = $('mineAstBox');
    if (!box) return;
    if (!mine.d) UI.skeleton(box, 3);
    mineCall('assets_mine', {}, function (d) {
      if (d.error) { if (d.error !== 'code-needed') UI.failLine(box, 'Your assets', said({ data: d }), enterMine); return; }
      mine.d = d;
      paintMine();
    });
  }
  function mineRow(h, act) {
    var s = act ? ['Waiting for you', 'is-warn'] : h.returned_on ? ['Returned', 'is-off'] : ['Acknowledged', 'is-ok'];
    var line = h.returned_on ? [h.ref, day(h.handed_on) + ' to ' + day(h.returned_on), COND[h.return_condition] + ' condition']
      : [h.ref, 'Since ' + day(h.handed_on), h.due_back ? 'Due back ' + day(h.due_back) : ''];
    return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(h.asset) + '</b><small>' + esc(line.filter(Boolean).join(' · ')) + '</small></span>' +
      '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></div>';
  }
  function paintMine() {
    var box = $('mineAstBox'), d = mine.d;
    if (!box || !d) return;
    var terms = d.terms || {}, held = d.held || [], waiting = held.filter(function (h) { return !h.acked_at; });
    var termsDue = held.length && terms.version && !terms.acked_at && !waiting.length;
    var asks = waiting.map(function (h) {
      return '<div class="ast-ask"><span class="ast-ask-glyph" aria-hidden="true">' + FILE + '</span><span class="ast-ask-text"><b>' + esc(h.asset) + '</b><small>' +
        esc('Handed over by ' + (h.handed_by || 'HR') + ' on ' + day(h.handed_on) + '. Read the asset terms and acknowledge.') + '</small></span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-m="ack" data-id="' + esc(h.id) + '">Acknowledge</button></div>';
    }).join('') + (termsDue ? '<div class="ast-ask"><span class="ast-ask-glyph" aria-hidden="true">' + FILE + '</span><span class="ast-ask-text"><b>Asset terms, version ' +
        esc(terms.version) + '</b><small>The asset terms have changed. Read them and acknowledge.</small></span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-m="terms">Acknowledge</button></div>' : '');
    var part = function (title, list, rowOf, empty, act) {
      return '<section class="rec-part ast-part"><div class="viewhead"><div class="headmark"><h2>' + esc(title) + '</h2>' +
        (list.length ? '<span class="tab-n">' + list.length + '</span>' : '') + '</div>' + (act || '') + '</div>' +
        (list.length ? '<div class="ast-holds">' + list.map(rowOf).join('') + '</div>' : '<p class="empty">' + esc(empty) + '</p>') + '</section>';
    };
    box.innerHTML = '<div class="ast-mine">' + asks +
      part('Your assets', held, function (h) { return mineRow(h, !h.acked_at); }, 'You hold no assets.',
        terms.version ? '<button class="btn btn-sm btn-quiet" type="button" data-m="read">' + FILE + 'Asset terms</button>' : '') +
      ((d.returned || []).length ? part('Returned', d.returned, function (h) { return mineRow(h, false); }, '') : '') + '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('[data-m]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-m');
        if (k === 'ack') ackOne(held.filter(function (h) { return h.id === b.getAttribute('data-id'); })[0], b);
        if (k === 'terms') ackTerms(b);
        if (k === 'read') readTerms(b);
      });
    });
  }
  function termsBody(t) {
    var zh = window.ADspaceAdmin && window.ADspaceAdmin.lang && window.ADspaceAdmin.lang() === 'zh' && t.zh;
    return String(zh ? t.zh : t.en || '');
  }
  function readTerms(b) {
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({ title: 'Asset terms, version ' + t.version, body: termsBody(t), go: 'Close', cancel: false }, function () {});
  }
  function ackOne(h, b) {
    if (!h) return;
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({
      title: 'Acknowledge ' + h.asset + '?', go: 'Acknowledge', wait: true,
      body: termsBody(t) + '\n\n' + 'Asset terms, version ' + t.version + '.'
    }, function () {
      return new Promise(function (ok) {
        mineCall('asset_ack', { p_assignment: h.id }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }
  function ackTerms(b) {
    var t = mine.d.terms || {};
    window.ADspaceConfirm.ask({ title: 'Asset terms, version ' + t.version, body: termsBody(t), go: 'Acknowledge', wait: true }, function () {
      return new Promise(function (ok) {
        mineCall('asset_terms_ack', { p_version: t.version }, function (d) {
          if (d.error) { ok(said({ data: d })); return; }
          ok(''); mine.d = null; enterMine();
        });
      });
    });
  }

  // ---- A colleague's Onboarding › Assets ----------------------------------------
  /* The register's rows for one colleague, drawn into `host`; `o` holds
     the colleague (`member`, `name`), whether Assign is drawn (`may`),
     whether anything is held (`held`) and the repaint (`refresh`). */
  function onboardPart(host, rows, o) {
    if (!host) return;
    var list = rows || [];
    var stateOf = function (x) {
      if (x.returned) return ['Returned', 'is-off'];
      return x.acked_at ? ['Acknowledged', 'is-ok'] : ['Waiting for acknowledgement', 'is-warn'];
    };
    host.innerHTML = '<div class="readgroup-head"><h4 class="fsec-h">Assets' + (list.length ? '<span class="tab-n">' + list.length + '</span>' : '') + '</h4>' +
      (o.may ? '<button class="btn btn-sm btn-quiet" type="button" data-o="assign">' + PLUS + 'Assign asset</button>' : '') + '</div>' +
      (list.length ? '<div class="ast-holds">' + list.map(function (x) {
        var s = stateOf(x);
        return '<div class="ast-hold"><span class="ast-hold-who"><b>' + esc(x.asset) + '</b><small>' +
          esc([x.ref, x.returned ? day(x.issued) + ' to ' + day(x.returned) : 'Since ' + day(x.issued)].join(' · ')) + '</small></span>' +
          '<span class="ast-hold-end"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>' +
          (o.may && !x.returned ? '<button class="btn btn-sm btn-quiet" type="button" data-o="return" data-id="' + esc(x.id) + '">Return</button>' : '') + '</span></div>';
      }).join('') + '</div>' : '<p class="emptyline">No assets.</p>') +
      (o.held ? '<p class="asknote ast-exit">Exit can be ticked once every asset is returned.</p>' : '');
    var say = function (t, k) { var m = host.querySelector('.msg') || host.appendChild(document.createElement('div')); msg(m, t, k); };
    Array.prototype.forEach.call(host.querySelectorAll('[data-o]'), function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-o') === 'assign') {
          openAssign({ member: o.member, memberName: o.name, host: host, say: say, done: o.refresh });
          return;
        }
        var x = list.filter(function (y) { return y.id === b.getAttribute('data-id'); })[0];
        if (x) openReturn({ id: x.id, name: o.name, handed_on: x.issued }, { id: x.asset_id, name: x.asset, ref: x.ref }, b, o.refresh, host);
      });
    });
  }

  // ---- Settings › Assets: types ----------------------------------------------
  var GRP_CHOICES = GROUPS.map(function (g) { return [g[0], g[1]]; });
  function openTypes(btn) {
    var sh = $('astTypeSheet');
    if (!sh) return;
    window.ADspaceSheet.show(sh, { opener: btn });
    paintTypes();
  }
  var types = { rows: null, picking: false, picked: {} };
  function paintTypes() {
    var box = $('astTypeList');
    if (!types.rows) UI.skeleton(box, 4);
    rpc('asset_types_list').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { UI.failLine(box, 'The types', said(r), paintTypes); return; }
      types.rows = d.rows || [];
      drawTypes();
    });
  }
  function drawTypes() {
    var box = $('astTypeList'), biz = Boolean(bridge.may && bridge.may('team.settings', 'work')), del = Boolean(bridge.may && bridge.may('team.settings', 'manage'));
    var n = Object.keys(types.picked).length;
    $('astTypeCount').textContent = types.picking ? n + ' selected' : plural(types.rows.length, 'type', 'types');
    $('astTypeAdd').hidden = types.picking || !biz;
    $('astTypeSelect').hidden = !del || !types.rows.length;
    $('astTypeSelect').textContent = types.picking ? 'Done' : 'Select';
    $('astTypeDel').hidden = !types.picking || !n;
    var grpWord = {}; GROUPS.forEach(function (g) { grpWord[g[0]] = g[1]; });
    box.innerHTML = '<div class="ind-row ind-head ast-trow" aria-hidden="true"><span>Type</span><span>Group</span><span>Useful life</span><span></span></div>' +
      types.rows.map(function (t) {
        var cells = '<span class="ind-name">' + esc(t.name) + (t.count ? ' <small class="muted">' + esc(plural(t.count, 'asset', 'assets')) + '</small>' : '') + '</span>' +
          '<span>' + esc(grpWord[t.grp] || '') + '</span><span>' + (t.life ? esc(plural(t.life, 'year', 'years')) : 'No value') + '</span>';
        if (types.picking) {
          return '<label class="ind-row ast-trow is-picking">' + cells + '<span class="ind-acts"><input type="checkbox" value="' + esc(t.id) + '"' +
            (t.count ? ' disabled' : '') + (types.picked[t.id] ? ' checked' : '') + ' aria-label="Select ' + esc(t.name) + '"></span></label>';
        }
        return '<div class="ind-row ast-trow">' + cells + '<span class="ind-acts">' +
          (biz ? '<button class="iconbtn" type="button" data-t="edit" data-id="' + esc(t.id) + '" aria-label="Edit ' + esc(t.name) + '" title="Edit">' + PEN + '</button>' : '') +
          (del && !t.count ? '<span class="team-act"><button class="kmenu-btn" type="button" data-t="menu" aria-label="More actions for ' + esc(t.name) + '" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" hidden role="menu"><button class="kmenu-item is-danger" data-g="6" type="button" role="menuitem" data-t="delete" data-id="' + esc(t.id) +
            '" data-need="team.settings:manage">Delete</button></div></span>' : '') + '</span></div>';
      }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('input[type="checkbox"]'), function (c) {
      c.addEventListener('change', function () { if (c.checked) types.picked[c.value] = true; else delete types.picked[c.value]; drawTypes(); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-t]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var k = b.getAttribute('data-t'), t = types.rows.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
        if (k === 'menu') {
          var m = b.parentNode.querySelector('.kmenu'), open = m.hidden;
          Array.prototype.forEach.call(box.querySelectorAll('.kmenu'), function (x) { x.hidden = true; });
          m.hidden = !open; b.setAttribute('aria-expanded', String(open));
          if (open) window.ADspaceMenu.place(b, m);
        }
        if (k === 'edit') editType(t, b);
        if (k === 'delete') delTypes([t]);
      });
    });
  }
  function editType(t, b) {
    window.ADspaceConfirm.ask({
      title: t ? 'Edit type' : 'Add type', go: t ? 'Save' : 'Add type', wait: true,
      fields: [
        { name: 'name', label: 'Name', value: t ? t.name : '' },
        { name: 'grp', label: 'Group', choices: GRP_CHOICES, value: t ? t.grp : 'device' },
        { name: 'life', label: 'Useful life', unit: 'years', inputMode: 'numeric', check: 'whole', value: t && t.life ? String(t.life) : '', required: false,
          note: 'Leave empty where the asset holds no value, such as a key.' }
      ]
    }, function (x) {
      return rpc('asset_type_save', { p_id: t ? t.id : null, p_name: x.name, p_grp: x.grp, p_life: x.life === '' ? null : Number(x.life) }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) return said(r);
        paintTypes(); if (window.ADspaceSettings && window.ADspaceSettings.refresh) window.ADspaceSettings.refresh('asttypes');
        return '';
      });
    });
  }
  function delTypes(list) {
    window.ADspaceConfirm.ask({
      title: list.length === 1 ? 'Delete type?' : 'Delete ' + plural(list.length, 'type', 'types') + '?', tone: 'danger', go: 'Delete', wait: true,
      body: list.map(function (t) { return t.name; }).join(', ') + ' will be deleted. There is no restore.'
    }, function () {
      return list.reduce(function (p, t) {
        return p.then(function (why) {
          if (why) return why;
          return rpc('asset_type_delete', { p_id: t.id }).then(function (r) { var d = r.data || {}; return r.error || d.error ? t.name + ': ' + said(r) : ''; });
        });
      }, Promise.resolve('')).then(function (why) { types.picking = false; types.picked = {}; paintTypes(); return why; });
    });
  }
  function wireTypes() {
    if (!$('astTypeSheet')) return;
    $('astTypeAdd').addEventListener('click', function () { editType(null, this); });
    $('astTypeSelect').addEventListener('click', function () { types.picking = !types.picking; types.picked = {}; drawTypes(); });
    $('astTypeDel').addEventListener('click', function () {
      delTypes(types.rows.filter(function (t) { return types.picked[t.id]; }));
    });
    var shut = function () { window.ADspaceSheet.close(); };
    $('astTypeClose').addEventListener('click', shut);
    $('astTypeDone').addEventListener('click', shut);
  }
  wireTypes();
  /* Settings' row lines: the types, the terms. */
  function settingsLine(id) {
    if (id === 'asttypes') return rpc('asset_types_list').then(function (r) {
      var rows = ((r.data || {}).rows) || [];
      if (r.error || (r.data || {}).error) throw new Error('read');
      return rows.slice(0, 3).map(function (t) { return t.name + ' ' + (t.life ? plural(t.life, 'year', 'years') : 'no value'); }).join(' · ') +
        (rows.length > 3 ? ' · ' + plural(rows.length, 'type', 'types') : '');
    });
    if (id === 'astterms') return rpc('asset_terms_status').then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw new Error('read');
      if (!d.version) return 'Not set up';
      return ['Version ' + d.version, d.zh ? 'English and 中文' : 'English', 'in force from ' + day(d.from),
        d.holders ? d.acked + ' of ' + plural(d.holders, 'colleague', 'colleagues') + ' acknowledged' : ''].filter(Boolean).join(' · ');
    });
    return Promise.resolve('');
  }

  window.ADspaceAssets = {
    enter: enter, urlState: urlState, enterMine: enterMine, openMine: function () { mine.d = null; enterMine(); },
    onboardPart: onboardPart, openAssign: openAssign, openTypes: openTypes, settingsLine: settingsLine,
    close: function () { st.open = null; st.rec = null; }
  };
  if ($('teamAssetsPane') && !$('teamAssetsPane').hidden) enter();
  if ($('mineAssets') && !$('mineAssets').hidden) enterMine();
})();

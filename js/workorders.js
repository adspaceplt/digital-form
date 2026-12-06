/* ADspaceWorkOrders — a client's work orders (WORK ORDERS, 2026-12-04).
 *
 * A work order is the team's own: what the agency will do for a confirmed
 * quotation (the scope of works), when (the period) and how (the
 * arrangements), printed on the internal letterhead (ALP). It is never sent
 * to the client and holds no amount of any kind: the database copies the
 * quotation's lines without their rates, totals, discount or tax, and
 * refuses words typed with an amount (`has-amount`).
 *
 * Made from an approved quotation's ⋯ (Create work order, js/quotes.js),
 * one live a quotation; listed in the client's Services pane under
 * Quotations. crm.js hands each call its context: { client, db, may,
 * msg(id, text, kind), undo(text, fn, host), team, quotes, reload(done) }.
 */
(function () {
  'use strict';
  var esc = window.ADspaceWords.esc;
  var DOTS = window.ADspaceIcons.glyph('more');
  var $ = function (id) { return document.getElementById(id); };
  var COLS = 'id, client_id, quotation_id, ref, status, scope, period_start, period_end, schedule, lead_id, lead_name, contact_id, contact, ' +
    'delivery, notes, made_by, made_by_id, issued_at, issued_by, issued_by_id, completed_at, completed_by, completed_by_id, ' +
    'removed_at, removed_by, removed_by_id, created_at, updated_at';
  var WORD = 'Work orders';
  var STATE = { draft: ['Draft', 'is-off'], issued: ['Issued', 'is-warn'], completed: ['Completed', 'is-ok'] };
  var SAID = {
    denied: 'You do not have permission to change work orders. Please ask an admin.',
    'not-found': 'This work order no longer exists. Refresh the page.',
    'not-confirmed': 'Approve the signed quotation first.',
    'not-proceeding': 'This quotation has been cancelled or withdrawn. Create the work order from a current quotation.',
    revised: 'This quotation was revised. Use its latest revision.',
    exists: 'This quotation already has a work order.',
    'removed-exists': 'This quotation\'s work order was removed. Restore it from the removed work orders.',
    'has-amount': 'Remove the amounts. A work order does not show prices.',
    'bad-period': 'Choose an end date on or after the start date.',
    'no-lines': 'Keep at least one service.',
    'bad-lead': 'Choose an active colleague.',
    'bad-contact': 'Choose a current contact.',
    stale: 'Not saved. This work order was changed by someone else. The latest version is now shown.',
    removed: 'This work order was removed. Restore it first.',
    completed: 'This work order is completed. Reopen it to edit.',
    'not-draft': 'This work order is already issued.',
    'not-issued': 'Issue this work order first.',
    'not-completed': 'This work order is not completed.',
    'not-removed': 'Remove this work order first.',
    issued: 'An issued work order is kept and cannot be deleted.',
    mismatch: 'The reference does not match.'
  };
  var FIELD = { schedule: 'a schedule', delivery: 'delivery and materials details', notes: 'notes' };
  /* A refusal of words too long names its field and its limit. */
  function tooLong(d) { return 'Enter ' + (FIELD[d.field] || 'a note') + ' of up to ' + Number(d.max || 0).toLocaleString('en') + ' characters.'; }
  function said(e) {
    if (!e) return '';
    var m = String(e.message || e);
    if (/could not find|does not exist|schema cache/i.test(m)) return window.ADspaceWords.line.notYet;
    return SAID[m] || m;
  }
  function day(d) { return d ? window.ADspaceClock.date(String(d).slice(0, 10)) : ''; }
  function period(w) { return day(w.period_start) + (w.period_end && w.period_end !== w.period_start ? ' to ' + day(w.period_end) : ''); }
  function quoteOf(ctx, w) { return (ctx.quotes || []).filter(function (q) { return q.id === w.quotation_id; })[0] || null; }
  /* A line as the sheet and the PDF name it: its quantity and basis after it. */
  function lineMeta(l) {
    var bits = [];
    if (l.qty && Number(l.qty) !== 1) bits.push(l.qty + (l.basis === 'month' ? ' a month' : ''));
    if (l.basis === 'month') bits.push(l.months ? l.months + (Number(l.months) === 1 ? ' month' : ' months') : 'Monthly');
    else bits.push('One-time');
    return bits.join(' · ');
  }
  function contactLine(k) {
    if (!k) return '';
    return [window.ADspaceWords.person ? window.ADspaceWords.person(k.salutation, k.name) : k.name, k.role,
      k.phone ? window.ADspaceAPI.phoneWord(k.phone) : '', k.email].filter(Boolean).join(' · ');
  }
  function fileName(w, ctx) {
    if (w.preview) return 'Work Order preview ' + ((ctx.client && ctx.client.name) || '') + '.pdf';
    return String(w.ref).replace(/\//g, '-') + ' Work Order ' + ((ctx.client && ctx.client.name) || '') + '.pdf';
  }

  function load(ctx, done) {
    ctx.db.from('work_orders').select(COLS).eq('client_id', ctx.client.id).order('created_at', { ascending: false })
      .then(function (r) { if (r.error) done(null, r.error); else done(r.data || []); })
      .catch(function (e) { done(null, e); });
  }

  var showRemoved = false;
  /* The Services pane's part under Quotations: a row a work order (its
     reference over the quotation it came from, its period, its state, a
     Preview PDF and a ⋯), the removed ones on asking. */
  function paint(host, ctx, rows) {
    var shown = rows.filter(function (w) { return !w.removed_at; });
    var gone = rows.filter(function (w) { return w.removed_at; });
    var maySet = ctx.may('clients.quotes', 'work');
    var approved = (ctx.quotes || []).some(function (q) { return q.reviewed_at && !q.removed_at; });
    if (!rows.length && !approved) { host.hidden = true; host.innerHTML = ''; return; }
    var html = '<div class="viewhead qt-head"><span class="headmark"><h2>' + esc(WORD) + '</h2>' +
      (shown.length ? '<span class="tab-n part-n">' + shown.length + '</span>' : '') + '</span></div>' +
      '<div class="msg" id="woMsg"></div>';
    if (!shown.length) html += '<div class="empty">No work orders.</div>';
    else {
      html += '<div class="crm-table qt-table wo-table"><div class="crm-head svc-row qt-row"><span>Work order</span>' +
        '<span class="svc-rate">Period</span><span>Status</span><span></span><span></span></div>' +
        shown.map(function (w) {
          var st = STATE[w.status] || STATE.draft, q = quoteOf(ctx, w), items = [], acts = [];
          items.push('<button class="kmenu-item" data-g="1" data-a="pdf" type="button" role="menuitem">Download PDF</button>');
          if (maySet && w.status !== 'completed') items.push('<button class="kmenu-item" data-g="2" data-a="edit" type="button" role="menuitem">Edit</button>');
          if (maySet && w.status === 'draft') acts.push('<button class="btn btn-sm" data-a="issue" type="button">Issue</button>');
          if (maySet && w.status === 'issued') items.push('<button class="kmenu-item" data-g="3" data-a="complete" type="button" role="menuitem">Mark completed</button>');
          if (maySet && w.status === 'completed') items.push('<button class="kmenu-item" data-g="3" data-a="reopen" type="button" role="menuitem">Reopen</button>');
          if (maySet) items.push('<button class="kmenu-item is-danger" data-g="6" data-a="remove" data-soft type="button" role="menuitem">Remove</button>');
          var by = w.status === 'completed' && w.completed_at ? 'Completed ' + day(w.completed_at)
            : w.status === 'issued' && w.issued_at ? 'Issued ' + day(w.issued_at) : '';
          return '<div class="svc-row qt-row has-acts" data-id="' + esc(w.id) + '">' +
            '<span class="svc-name qt-name"><b class="qt-ref">' + window.ADspaceCopy.ref(w.ref) + '</b>' +
              (q ? '<small>' + esc('From ' + q.ref) + '</small>' : '') + '</span>' +
            '<span class="svc-rate svc-amt qt-amt wo-period"><b>' + esc(day(w.period_start)) + '</b>' +
              (w.period_end && w.period_end !== w.period_start ? '<small>' + esc('to ' + day(w.period_end)) + '</small>' : '') + '</span>' +
            '<span class="qt-state"><span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>' + (by ? '<small>' + esc(by) + '</small>' : '') + '</span>' +
            '<span class="qt-dl"><button class="btn btn-sm" data-a="view" type="button">Preview PDF</button>' + acts.join('') + '</span>' +
            '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' +
              DOTS + '</button><div class="kmenu" data-menu hidden>' + items.join('') + '</div></span></div>';
        }).join('') + '</div>';
    }
    if (gone.length) {
      html += '<button type="button" class="btn btn-quiet btn-sm crm-removed-toggle" id="woGone" aria-expanded="' + showRemoved + '">' +
        (showRemoved ? 'Hide ' : 'Show ') + gone.length + ' removed work order' + (gone.length === 1 ? '' : 's') + '</button>';
      if (showRemoved) html += '<div class="qt-gone" id="woGoneList">' + gone.map(function (w) {
        var items = ['<button class="kmenu-item" data-g="1" data-a="pdf" type="button" role="menuitem">Download PDF</button>'];
        if (maySet && !w.issued_at && ctx.may('clients.quotes', 'manage')) items.push('<button class="kmenu-item is-danger" data-g="6" data-a="delete" data-need="clients.quotes:manage" type="button" role="menuitem">Delete</button>');
        return '<div class="qt-gonerow" data-id="' + esc(w.id) + '"><span class="qt-gonename"><b class="qt-ref">' + window.ADspaceCopy.ref(w.ref) + '</b>' +
          '<small>' + esc(period(w) + ' · Removed ' + day(w.removed_at)) + (w.removed_by ? ' by ' + window.ADspaceAdmin.whoIs(w.removed_by_id, w.removed_by) : '') + '</small></span>' +
          '<span class="qt-goneacts">' + (maySet ? '<button class="btn btn-sm" data-a="restore" type="button">Restore</button>' : '') +
          '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS +
          '</button><div class="kmenu" data-menu hidden>' + items.join('') + '</div></span></span></div>';
      }).join('') + '</div>';
    }
    host.innerHTML = html;
    host.hidden = false;
    var g = $('woGone');
    if (g) g.addEventListener('click', function () { showRemoved = !showRemoved; paint(host, ctx, rows); });
    Array.prototype.forEach.call(host.querySelectorAll('.qt-row[data-id], .qt-gonerow[data-id]'), function (row) {
      var w = rows.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
      var menu = row.querySelector('[data-menu]'), btn = row.querySelector('[data-a="menu"]');
      Array.prototype.forEach.call(row.querySelectorAll('.qt-dl [data-a], .qt-goneacts > [data-a="restore"]'), function (b2) {
        b2.addEventListener('click', function () { act(b2.getAttribute('data-a'), w, ctx, b2); });
      });
      if (!btn) return;
      btn.addEventListener('click', function () {
        var open = menu.hidden;
        Array.prototype.forEach.call(document.querySelectorAll('.kmenu'), function (m) { m.hidden = true; });
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open) window.ADspaceMenu.place(btn, menu);
      });
      Array.prototype.forEach.call(menu.querySelectorAll('[data-a]'), function (it) {
        it.addEventListener('click', function () { menu.hidden = true; act(it.getAttribute('data-a'), w, ctx, btn); });
      });
    });
  }

  /* One state move through `work_order_set`; a stale one repaints. */
  function set(w, a, ctx) {
    return ctx.db.rpc('work_order_set', { p_id: w.id, p_act: a, p_expected: w.updated_at }).then(function (r) {
      if (r.error) return said(r.error);
      var d = r.data || {};
      if (d.error) { if (d.error === 'stale') ctx.reload(); return SAID[d.error] || said(d.error); }
      return '';
    });
  }
  function act(a, w, ctx, btn) {
    var say = function (t, kind) { ctx.msg('woMsg', t, kind); };
    if (a === 'view' || a === 'pdf') {
      var D = window.ADspaceDocs, tab = a === 'view' ? D.previewTab() : D.tabFor ? D.tabFor() : null;
      draw(w, ctx).then(function (blob) { D.save(blob, fileName(w, ctx), tab); })
        .catch(function (e) { D.shut(tab); say(said(e) || 'The PDF could not be generated.', 'err'); });
      return;
    }
    if (a === 'edit') { open(ctx, quoteOf(ctx, w), w, btn); return; }
    if (a === 'issue' || a === 'complete' || a === 'reopen' || a === 'restore' || a === 'remove') {
      var back = { issue: 'draft', complete: 'reopen', remove: 'restore' }[a];
      set(w, a, ctx).then(function (err) {
        if (err) { say(err, 'err'); return; }
        ctx.reload(function () {
          var line = w.ref + ({ issue: ' issued.', complete: ' marked completed.', reopen: ' reopened.', restore: ' restored.', remove: ' removed.' })[a];
          if (!back) { say(line, 'ok'); return; }
          ctx.undo(line, function () {
            ctx.db.rpc('work_order_set', { p_id: w.id, p_act: back, p_expected: null }).then(function () { ctx.reload(); }).catch(function () { ctx.reload(); });
          }, $('woMsg'));
        });
      }).catch(function (e) { say(said(e), 'err'); });
      return;
    }
    if (a === 'delete') {
      window.ADspaceConfirm.ask({
        title: 'Delete',
        body: w.ref + ' will be deleted. This cannot be undone.',
        go: 'Delete', tone: 'danger', wait: true,
        field: { label: 'Type the reference to confirm', placeholder: w.ref, match: w.ref,
                 need: 'Type the reference to confirm.', mismatch: 'The reference does not match.' }
      }, function () {
        return ctx.db.rpc('work_order_delete', { p_id: w.id, p_ref: w.ref }).then(function (r) {
          if (r.error) return said(r.error);
          var d = r.data || {};
          if (d.error) return SAID[d.error] || said(d.error);
          ctx.reload(function () { say(w.ref + ' deleted.', 'ok'); });
          return '';
        });
      });
    }
  }

  /* The client's current contacts, for the sheet's Client contact. */
  function contactsOf(ctx) {
    return ctx.db.from('client_contacts').select('id, salutation, name, role').eq('client_id', ctx.client.id).is('archived_at', null).order('name')
      .then(function (r) { return r.error ? [] : r.data || []; }).catch(function () { return []; });
  }
  /* Create work order (from an approved quotation's ⋯) and Edit: the
     quotation's lines read only, each kept or left out with a note; the
     period; the arrangements. */
  function open(ctx, q, w, opener) {
    var say = function (t, kind) { ctx.msg(w ? 'woMsg' : 'qtMsg', t, kind); };
    var first = w ? Promise.resolve({ ok: true, scope: w.scope, period_start: w.period_start, period_end: w.period_end, lead_id: w.lead_id, contact_id: w.contact_id })
      : ctx.db.rpc('work_order_prefill', { p_quotation: q.id }).then(function (r) { return r.error ? { error: said(r.error) } : r.data || {}; });
    Promise.all([first, contactsOf(ctx)]).then(function (got) {
      var p = got[0], contacts = got[1];
      if (p.error) { say(SAID[p.error] || p.error, 'err'); return; }
      var lines = p.scope || [];
      var fields = [{ head: 'Scope of works', line: '' }];
      lines.forEach(function (l) {
        fields.push({ name: 'l' + l.i, tick: true, label: l.label + ' · ' + lineMeta(l), value: l.included === false ? '' : 'on' });
        fields.push({ name: 'n' + l.i, label: 'Note', value: l.note || '', required: false });
      });
      var team = (ctx.team || []).map(function (m) { return [m.id, m.name]; });
      if (p.lead_id && !team.some(function (m) { return m[0] === p.lead_id; })) team.unshift([p.lead_id, (w && w.lead_name) || 'Former colleague']);
      var people = contacts.map(function (k) { return [k.id, window.ADspaceWords.person(k.salutation, k.name) + (k.role ? ' · ' + k.role : '')]; });
      if (p.contact_id && !people.some(function (k) { return k[0] === p.contact_id; })) people.unshift([p.contact_id, (w && w.contact && w.contact.name) || 'Former contact']);
      fields.push({ head: 'Period', name: 'start', label: 'Starts', type: 'date', half: true, required: true, value: p.period_start || '' });
      fields.push({ name: 'end', label: 'Ends', type: 'date', half: true, required: true, value: p.period_end || '' });
      fields.push({ head: 'Arrangements', name: 'lead', label: 'Person in charge', choices: [['', 'Not set']].concat(team), value: p.lead_id || '', required: false });
      fields.push({ name: 'contact', label: 'Client contact', choices: [['', 'Not set']].concat(people), value: p.contact_id || '', required: false });
      fields.push({ name: 'schedule', label: 'Schedule', rows: 3, value: (w && w.schedule) || '', required: false });
      fields.push({ name: 'delivery', label: 'Delivery and materials', rows: 2, value: (w && w.delivery) || '', required: false });
      fields.push({ name: 'notes', label: 'Notes', rows: 3, value: (w && w.notes) || '', required: false });
      window.ADspaceConfirm.ask({
        title: w ? 'Edit ' + w.ref : 'Create work order',
        body: q ? 'From ' + q.ref + '.' : '',
        fields: fields, go: w ? 'Save' : 'Create', wait: true, opener: opener,
        check: function (v) {
          if (v.start && v.end && v.end < v.start) return SAID['bad-period'];
          if (!lines.some(function (l) { return v['l' + l.i] === 'on'; })) return SAID['no-lines'];
          return '';
        }
      }, function (v) {
        var pl = {
          period_start: v.start, period_end: v.end, lead_id: v.lead || null, contact_id: v.contact || null,
          schedule: v.schedule || '', delivery: v.delivery || '', notes: v.notes || '',
          lines: lines.map(function (l) { return { i: l.i, included: v['l' + l.i] === 'on', note: v['n' + l.i] || '' }; })
        };
        return ctx.db.rpc('work_order_save', { p_id: w ? w.id : null, p_quotation: w ? null : q.id, p_payload: pl, p_expected: w ? w.updated_at : null })
          .then(function (r) {
            if (r.error) return said(r.error);
            var d = r.data || {};
            if (d.error) { if (d.error === 'stale') ctx.reload(); return d.error === 'too-long' ? tooLong(d) : SAID[d.error] || said(d.error); }
            ctx.reload(function () { ctx.msg('woMsg', d.ref + (w ? ' saved.' : ' created.'), 'ok'); });
            return '';
          }).catch(function (e) { return said(e); });
      });
    }).catch(function (e) { say(said(e), 'err'); });
  }

  /* The PDF: the internal letterhead (ALP: FOR INTERNAL USE in the head,
     PRIVATE & CONFIDENTIAL in the foot), the title opening the first page,
     the facts, the scope of works and the arrangements; DRAFT over every
     page of a draft. No amount is drawn: the record holds none. */
  function draw(w, ctx) {
    var D = window.ADspaceDocs;
    return D.lib().then(function (PDF) {
      var pdf;
      return PDF.PDFDocument.create().then(function (doc) {
        pdf = doc;
        D.meta(pdf, fileName(w, ctx), 'Work Order');
        return D.embedFonts(pdf, PDF, {});
      }).then(function (fonts) {
        layout(pdf, PDF, fonts, w, ctx);
        return pdf.save();
      }).then(function (bytes) { return new Blob([bytes], { type: 'application/pdf' }); });
    });
  }
  function layout(pdf, PDF, fonts, w, ctx) {
    var D = window.ADspaceDocs;
    var pn = D.pen(PDF, fonts, null, { kind: 'workorder', title: 'Work Order', ref: w.preview ? '' : w.ref });
    var W = pn.W, H = pn.H, M = pn.M, R = pn.R, FULL = R - M, FLOOR = pn.BOT + 4;
    var ink = pn.ink, dark = pn.strong, fill = pn.shade, edge = pn.line;
    var book = fonts.font, med = fonts.med || fonts.bold;
    var page, y, pages = [];
    var text = function (s, x, yy, size, f, color) { if (s != null && s !== '') page.drawText(pn.safe(s), { x: x, y: yy, size: size, font: f || book, color: color || ink }); };
    var wrap = function (s, max, size, f) {
      var out = [];
      String(s == null ? '' : s).split('\n').forEach(function (para) {
        var got = pn.wrap(para, max, size, f || book);
        out = out.concat(got.length ? got : ['']);
      });
      return out.length ? out : [''];
    };
    var rect = function (x, yy, ww, hh, bg) { page.drawRectangle({ x: x, y: yy, width: ww, height: hh, color: bg || undefined, borderColor: edge, borderWidth: 0.8 }); };
    var newPage = function () { page = pdf.addPage([W, H]); pages.push(page); pn.page = page; y = pn.head() + 8; };
    var room = function (hh) { if (y - hh < FLOOR) { newPage(); return true; } return false; };
    var SZ = 9, LH = 12.5, LW = FULL * 0.3;
    var factRow = function (label, value) {
      var lines = wrap(value || '', FULL - LW - 12, SZ);
      var hh = Math.max(1, lines.length) * LH + 9;
      room(hh);
      rect(M, y - hh, LW, hh, fill); rect(M + LW, y - hh, FULL - LW, hh);
      text(label, M + 6, y - 13, SZ, book, dark);
      lines.forEach(function (l, k) { text(l, M + LW + 6, y - 13 - k * LH, SZ); });
      y -= hh;
    };
    var heading = function (s) { room(48); y -= 14; text(s, M, y - 10, 10.5, med, dark); y -= 18; };
    var q = quoteOf(ctx, w), st = w.preview ? ['Preview'] : STATE[w.status] || STATE.draft;
    var qref = w.preview ? w.quote_ref : q ? q.ref : '';

    newPage();
    if (!w.preview) factRow('Reference', w.ref);
    factRow('Client', (ctx.client && ctx.client.name) || '');
    if (qref) factRow('Quotation', qref);
    factRow('Period', period(w));
    factRow('Status', st[0] + (w.status === 'issued' && w.issued_at ? ', ' + day(w.issued_at) : w.status === 'completed' && w.completed_at ? ', ' + day(w.completed_at) : ''));

    heading('Scope of works');
    var cols = [FULL * 0.06, FULL * 0.44, FULL * 0.5], cx = [M, M + cols[0], M + cols[0] + cols[1]];
    var tableHead = function () {
      ['No.', 'Service', 'Details'].forEach(function (t, i) { rect(cx[i], y - 20, cols[i], 20, fill); text(t, cx[i] + 6, y - 13.5, SZ, book, dark); });
      y -= 20;
    };
    room(60); tableHead();
    (w.scope || []).filter(function (l) { return l.included !== false; }).forEach(function (l, n) {
      var l1 = wrap(l.label, cols[1] - 12, SZ, med);
      var det = [lineMeta(l)].concat(l.detail || []).concat(l.note ? ['Note: ' + l.note] : []);
      var l2 = [];
      det.forEach(function (d) { l2 = l2.concat(wrap(d, cols[2] - 12, SZ)); });
      var hh = Math.max(l1.length, l2.length, 1) * LH + 9;
      if (room(hh)) tableHead();
      for (var k = 0; k < 3; k++) rect(cx[k], y - hh, cols[k], hh);
      text(String(n + 1), cx[0] + 6, y - 13, SZ);
      l1.forEach(function (s, j) { text(s, cx[1] + 6, y - 13 - j * LH, SZ, med, dark); });
      l2.forEach(function (s, j) { text(s, cx[2] + 6, y - 13 - j * LH, SZ); });
      y -= hh;
    });

    heading('Arrangements');
    factRow('Person in charge', w.lead_name || 'Not set');
    factRow('Client contact', contactLine(w.contact) || 'Not set');
    factRow('Schedule', w.schedule || 'Not set');
    factRow('Delivery and materials', w.delivery || 'Not set');
    if (w.notes) factRow('Notes', w.notes);

    if (w.preview || w.status === 'draft') pages.forEach(function (pg) { D.watermark(pg, w.preview ? 'PREVIEW' : 'DRAFT', book); });
    D.letterFoot(pn, pages, w.preview ? '' : w.ref);
  }

  /* Preview work order (the user, 2026-12-04: "before quotation
     confirmation / sealed, then work order only in preview"): what the
     quotation would give, drawn under PREVIEW from the database's reading
     (no amount), nothing saved and no reference given. */
  function preview(ctx, q) {
    var D = window.ADspaceDocs, tab = D.previewTab();
    ctx.db.rpc('work_order_preview', { p_quotation: q.id }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) throw new Error(r.error ? said(r.error) : SAID[d.error] || said(d.error));
      var w = { preview: true, quote_ref: d.quotation || '', scope: d.scope || [], period_start: d.period_start, period_end: d.period_end,
        lead_name: d.lead_name || '', contact: d.contact || null };
      return draw(w, ctx).then(function (blob) { D.save(blob, fileName(w, ctx), tab); });
    }).catch(function (e) { D.shut(tab); ctx.msg('qtMsg', (e && e.message) || 'The PDF could not be generated.', 'err'); });
  }

  window.ADspaceWorkOrders = { WORD: WORD, load: load, paint: paint, open: open, preview: preview, draw: draw, fileName: fileName };
})();

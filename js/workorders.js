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
          /* One act on the row, the step the work order waits on (Issue on
             a draft, else Preview PDF), the rest in its ⋯ (the quotation
             rows' `ADspaceQuotes.oneAct`, 2026-12-07). */
          if (maySet && w.status === 'draft') acts.push('<button class="btn btn-sm" data-a="issue" data-pri="0" data-g="2" type="button">Issue</button>');
          if (maySet && w.status === 'issued') items.push('<button class="kmenu-item" data-g="4" data-a="complete" type="button" role="menuitem">Mark completed</button>');
          if (maySet && w.status === 'completed') items.push('<button class="kmenu-item" data-g="5" data-a="reopen" type="button" role="menuitem">Reopen</button>');
          if (maySet) items.push('<button class="kmenu-item is-danger" data-g="6" data-a="remove" data-soft type="button" role="menuitem">Remove</button>');
          var by = w.status === 'completed' && w.completed_at ? 'Completed ' + day(w.completed_at)
            : w.status === 'issued' && w.issued_at ? 'Issued ' + day(w.issued_at) : '';
          return '<div class="svc-row qt-row has-acts" data-id="' + esc(w.id) + '">' +
            '<span class="svc-name qt-name"><b class="qt-ref">' + window.ADspaceCopy.ref(w.ref) + '</b>' +
              (q ? '<small>' + esc('From ' + q.ref) + '</small>' : '') + '</span>' +
            '<span class="svc-rate svc-amt qt-amt wo-period"><b>' + esc(day(w.period_start)) + '</b>' +
              (w.period_end && w.period_end !== w.period_start ? '<small>' + esc('to ' + day(w.period_end)) + '</small>' : '') + '</span>' +
            '<span class="qt-state"><span class="chip-state ' + st[1] + '">' + esc(st[0]) + '</span>' + (by ? '<small>' + esc(by) + '</small>' : '') + '</span>' +
            '<span class="qt-dl" data-acts><button class="btn btn-sm" data-a="view" data-pri="9" data-g="1" data-lead type="button">Preview PDF</button>' + acts.join('') + '</span>' +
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
      if (row.classList.contains('qt-row')) window.ADspaceQuotes.oneAct(row, 10);
      window.ADspaceQuotes.wireRow(row, function (a, it, anchor) { act(a, w, ctx, anchor); });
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
     then drawn as the Social Media Report and the performance record are
     (the user, 2026-12-08: the upgrade of the work order): one scale, 10pt
     times √φ step by step (S), white cells under a #f2f2f2 title row, the
     grid in the same grey. The facts two pairs a row; the scope of works
     No. · Service · Quantity · Term, a line's inclusions as points under
     its name, lines named for an account (@handle · …) grouped under it;
     the arrangements a label beside its words. DRAFT over every page of a
     draft. No amount is drawn: the record holds none. */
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
  /* A line's term as the PDF names it: Monthly, its months; else One-time. */
  function termOf(l) {
    if (l.basis !== 'month') return 'One-time';
    return l.months ? 'Monthly, ' + l.months + (Number(l.months) === 1 ? ' month' : ' months') : 'Monthly';
  }
  /* A line named for an account (`@handle · …`): the handle and the rest. */
  function accountOf(l) {
    var m = /^(@\S+) · (.*)$/.exec(l.label || '');
    return m ? [m[1], m[2]] : ['', l.label || ''];
  }
  function layout(pdf, PDF, fonts, w, ctx) {
    var D = window.ADspaceDocs;
    var pn = D.pen(PDF, fonts, null, { kind: 'workorder', title: 'Work Order', ref: w.preview ? '' : w.ref });
    var M = pn.M, CW = pn.R - pn.M, FLOOR = pn.BOT + 4;
    var PHI = 1.6180339887, S = function (k) { return 10 * Math.pow(PHI, k / 2); };
    var g = function (v) { return PDF.rgb(v, v, v); };
    var INK = pn.ink, DARK = pn.strong, HEAD = g(0.949), PAPER = g(1);
    var book = fonts.font, med = fonts.med || fonts.bold;
    var SZ = S(0), LH = S(1), PADX = S(-2), ROW = S(3), BLOCK = S(4), UNDER = S(1), GAP = S(-3), HANG = S(1);
    var y, pages = [];
    var newPage = function () { pn.page = pdf.addPage([pn.W, pn.H]); pages.push(pn.page); y = pn.head(); };
    var need = function (h) { if (y - h < FLOOR) { newPage(); return true; } return false; };
    var rect = function (x, yy, ww, hh, fill) { pn.page.drawRectangle({ x: x, y: yy, width: ww, height: hh, color: fill, borderColor: HEAD, borderWidth: 0.75 }); };
    var wrap = function (s, max, f) {
      return String(s == null ? '' : s).split('\n').reduce(function (o, part) { var got = pn.wrap(part, max, SZ, f); return o.concat(got.length ? got : ['']); }, []);
    };
    /* A cell: words, or { t, f, color, fill, align, span, items, note }; its
       lines, each a point's first line marked to carry its bullet. */
    var cellOf = function (c, cw) {
      c = c && typeof c === 'object' ? c : { t: c == null ? '' : String(c) };
      var out = [], inner = cw - PADX * 2, f = c.f || book;
      if (c.t != null && c.t !== '') wrap(c.t, inner, f).forEach(function (s) { out.push({ s: s, f: f, color: c.color || INK }); });
      (c.items || []).forEach(function (it, i) {
        if (!i && out.length) out.push({ gap: GAP });
        wrap(it, inner - HANG, book).forEach(function (s, k) { out.push({ s: s, f: book, color: INK, x: HANG, point: !k }); });
      });
      if (c.note) { out.push({ gap: GAP }); wrap('Note: ' + c.note, inner, book).forEach(function (s) { out.push({ s: s, f: book, color: INK }); }); }
      return { ls: out, fill: c.fill, align: c.align, span: c.span || 1 };
    };
    var linesH = function (ls) { return ls.reduce(function (t, l) { return t + (l.gap || LH); }, 0); };
    /* One table: cols [{ w, align }]; head labels or null; rows arrays of
       cells, or { band } across every column. A row is as tall as its
       tallest cell; one that will not fit starts the next page under the
       head again. */
    var table = function (cols, head, rows) {
      var xs = []; cols.reduce(function (x, c, i) { xs[i] = x; return x + c.w; }, M);
      var spanW = function (ci, n) { var t = 0; for (var k = 0; k < n; k++) t += cols[ci + k].w; return t; };
      var cellsOf = function (row) { var ci = 0; return row.map(function (c) { var n = (c && c.span) || 1, cell = cellOf(c, spanW(ci, n)); ci += n; return cell; }); };
      var hOf = function (cells) { return Math.max(ROW, Math.max.apply(null, cells.map(function (c) { return linesH(c.ls); })) + ROW - LH); };
      var drawRow = function (cells, h, fillAll) {
        var ci = 0;
        cells.forEach(function (c) {
          var x = xs[ci], cw = spanW(ci, c.span), align = c.align || cols[ci].align || 'left';
          ci += c.span;
          rect(x, y - h, cw, h, c.fill || fillAll || PAPER);
          var by = y - (ROW - LH) / 2 - (LH + SZ * 0.72) / 2;
          c.ls.forEach(function (l) {
            if (l.gap) { by -= l.gap; return; }
            var lw = pn.width(l.s, SZ, l.f), lx = x + PADX + (l.x || 0);
            if (align === 'right') lx = x + cw - PADX - lw; else if (align === 'center') lx = x + (cw - lw) / 2;
            if (l.point) pn.text('•', x + PADX + 1, by, SZ, book, INK);
            pn.text(l.s, lx, by, SZ, l.f, l.color);
            by -= LH;
          });
        });
        y -= h;
      };
      var hc = head ? cellsOf(head.map(function (t) { return { t: t, f: med, color: DARK }; })) : null;
      var hh = hc ? hOf(hc) : 0;
      rows.forEach(function (row, ri) {
        if (row.band) row = [{ t: row.band, f: med, color: DARK, span: cols.length, align: 'left' }];
        var cells = cellsOf(row), h = hOf(cells);
        if (ri === 0) { need(hh + h); if (hc) drawRow(hc, hh, HEAD); }
        else if (need(h) && hc) drawRow(hc, hh, HEAD);
        drawRow(cells, h);
      });
    };
    /* A section's head keeps its first rows with it. */
    var heading = function (s) { need(BLOCK + UNDER + ROW * 3); y -= BLOCK; pn.text(s, M, y, S(1), med, DARK); y -= UNDER; };
    var label = function (s) { return { t: s, fill: HEAD, color: DARK }; };
    var q = quoteOf(ctx, w), st = w.preview ? ['Preview'] : STATE[w.status] || STATE.draft;
    var qref = w.preview ? w.quote_ref : q ? q.ref : '';
    var state = st[0] + (w.status === 'issued' && w.issued_at ? ', ' + day(w.issued_at) : w.status === 'completed' && w.completed_at ? ', ' + day(w.completed_at) : '');
    var contact = function (k) {
      if (!k) return 'Not set';
      var nm = window.ADspaceWords.person ? window.ADspaceWords.person(k.salutation, k.name) : k.name;
      return [k.role ? nm + ', ' + k.role : nm, k.phone ? window.ADspaceAPI.phoneWord(k.phone) : '', k.email].filter(Boolean).join('\n');
    };

    newPage();
    /* The facts, two pairs a row, the label cells shaded (the performance
       record's proportion: a label over φ of its value). */
    var lw = CW / (2 * (1 + PHI)), vw = CW / 2 - lw;
    var facts = w.preview ? [['Status', state]] : [['Reference', w.ref], ['Status', state]];
    facts.push(['Client', (ctx.client && ctx.client.name) || '']);
    if (qref) facts.push(['Quotation', qref]);
    facts.push(['Period', period(w)], ['Person in charge', w.lead_name || 'Not set']);
    var frows = [];
    for (var i = 0; i < facts.length; i += 2) {
      var a = facts[i], b = facts[i + 1];
      frows.push(b ? [label(a[0]), a[1], label(b[0]), b[1]] : [label(a[0]), { t: a[1], span: 3 }]);
    }
    table([{ w: lw }, { w: vw }, { w: lw }, { w: vw }], null, frows);

    heading('Scope of works');
    var lines = (w.scope || []).filter(function (l) { return l.included !== false; });
    var grouped = lines.some(function (l) { return accountOf(l)[0]; }), last = null, rows = [];
    lines.forEach(function (l, n) {
      var ac = accountOf(l);
      if (grouped && ac[0] !== last) { rows.push({ band: ac[0] || 'Other services' }); last = ac[0]; }
      rows.push([String(n + 1), { t: ac[1], f: med, color: DARK, items: l.detail || [], note: l.note }, String(l.qty || 1), termOf(l)]);
    });
    var nw = S(5), qw = S(6), tw = S(8) + S(3);
    table([{ w: nw, align: 'center' }, { w: CW - nw - qw - tw }, { w: qw, align: 'center' }, { w: tw }], ['No.', 'Service', 'Quantity', 'Term'], rows);

    heading('Arrangements');
    var aw = CW / (1 + PHI) / PHI;
    var arr = [['Client contact', contact(w.contact)], ['Schedule', w.schedule || 'Not set'], ['Delivery and materials', w.delivery || 'Not set']];
    if (w.notes) arr.push(['Notes', w.notes]);
    table([{ w: aw }, { w: CW - aw }], null, arr.map(function (r) { return [label(r[0]), r[1]]; }));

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

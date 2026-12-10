/*
 * Register — every document the portal has issued or been told about, and
 * the sheet that issues one.
 *
 * The list is every reference this portal has issued: the documents table,
 * and the Letters of Offer, which live in a table of their own because a
 * letter of words and a priced snapshot are not one shape. Leaving them out
 * meant the verify page answered a reference the Documents section had never
 * heard of, and the team kept two lists in their heads. Rows are banded by
 * family (quotation covers, Letters of Offer, client letters, HR letters,
 * other), and an HR row reaches this page only where the database's own
 * policy lets it: HR is its own section in the access ladder, so nothing
 * here decides who may read a colleague's letter.
 *
 * The issue sheet is one sheet for every kind. The client record opens it
 * with the client fixed (`openIssue({ client })`); the Register opens it with
 * the client or the colleague to choose. A quotation cover takes the
 * reference typed from the accounting portal; every other kind takes the one
 * the database builds unless one is typed over it.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var db  = API && API.client;
  var LET = window.ADspaceLetters;
  /* The Letter of Offer's own engine: it is redrawn from a priced snapshot,
     which js/letters.js knows nothing about. */
  var DOCS = window.ADspaceDocs;
  var UI  = window.ADspaceState;
  var bridge = window.ADspaceAdmin || {};
  if (!API || !API.configured || !db || !LET || !UI) return;

  function $(id) { return document.getElementById(id); }
  var esc = window.ADspaceWords.esc;
  /* A document's kind is its formal name, so it reads in title case however
     it was typed (js/form.js). */
  function nameOf(k) { return window.ADspaceForm && window.ADspaceForm.title ? window.ADspaceForm.title(k) : String(k || ''); }
  /* Clients and colleagues in a picker lead with their code (js/form.js). */
  var F = window.ADspaceForm;
  function msg(id, text, kind) {
    var el = $(id); if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind && text ? ' ' + kind : '');
  }
  function niceDate(d) {
    if (!d) return '';
    /* A day is Malaysia's (js/clock.js): a timestamp reads as its day here. */
    return window.ADspaceClock.date(d) || String(d);
  }
  function today() { return window.ADspaceClock.today(); }
  function may(section, level) { return Boolean(bridge.may && bridge.may(section, level)); }
  /* Client letters answer to the Register's Documents part or to the client
     record's, as the database's register_may() does; HR letters answer to
     the Register's HR part alone. */
  function mayFamily(family, level) {
    if (family === 'hr') return may('register.hr', level);
    if (family === 'other') return may('register.documents', level);
    /* A supplier's letters answer to Suppliers (2026-10-18). */
    if (family === 'supplier') return may('suppliers', level);
    /* A Letter of Offer is a client's document and answers to the client
       record's part alone, which is the policy on its own table. It is not
       the Register's to issue or to correct: it is issued from the record
       that holds the service lines it prices. */
    if (family === 'offer') return may('clients.documents', level);
    /* A quotation is read from `quotations` itself, at Clients: Quotations
       (QUOTATION WAYS OUT, 2026-11-17), and acted on from the client's
       record. */
    if (family === 'quotation') return modOn('services') && may('clients.quotes', level);
    return modOn('clients') && (may('register.documents', level) || may('clients.documents', level));
  }
  /* A family or a source of another module leaves the Register with it
     (MODULES, part B, 2026-11-30): its rows, its card, its issue. */
  function modOn(k) { var A = window.ADspaceAdmin; return !(A && A.moduleOn) || A.moduleOn(k); }
  var FAMILY_MOD = { quotation: 'services', quote_cover: 'services', offer: 'clients', client: 'clients', supplier: 'suppliers' };
  var SOURCE_MOD = { hiring: 'hiring', perf: 'performance' };
  function docOn(d) {
    return modOn(FAMILY_MOD[d.family] || 'register') && (!SOURCE_MOD[d.source] || modOn(SOURCE_MOD[d.source]));
  }
  /* The part a row's acts name in `data-need`, on the Register. */
  function needOf(family) {
    if (family === 'hr') return 'register.hr';
    if (family === 'offer') return 'clients.documents';
    if (family === 'quotation') return 'clients.quotes';
    if (family === 'supplier') return 'suppliers';
    /* A client letter answers to either part (register_may): name the one
       granting more, so a row offers what the database would allow. */
    if (family === 'client') {
      var top = function (k) { return may(k, 'manage') ? 3 : may(k, 'work') ? 2 : may(k, 'view') ? 1 : 0; };
      return top('clients.documents') > top('register.documents') ? 'clients.documents' : 'register.documents';
    }
    return 'register.documents';
  }

  var DOTS = window.ADspaceIcons.glyph('more');
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('.reg-row .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('.reg-row .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function wireMenu(el) {
    var btn = el.querySelector('[data-a="menu"]'), menu = el.querySelector('[data-menu]');
    if (!btn || !menu) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(btn, menu);
    });
  }
  window.ADspaceMenu.onScroll(shutMenus);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.reg-row .team-act')) shutMenus();
  });

  // ---- The list ------------------------------------------------------------
  var state = { docs: null, clients: [], members: [], suppliers: [], types: [], me: null, find: '', sort: 'newest', err: null };
  var FAMILIES = ['quotation', 'quote_cover', 'offer', 'client', 'supplier', 'hr', 'other'];
  var BAND = {
    quotation: 'Quotations', quote_cover: 'Quotation Covers', offer: 'Letters of Offer',
    client: 'Client Letters', supplier: 'Supplier Letters', hr: 'HR Letters', other: 'Other documents'
  };

  function clientOf(id) { return state.clients.filter(function (c) { return c.id === id; })[0]; }
  function memberOf(id) { return state.members.filter(function (m) { return m.id === id; })[0]; }
  function supplierOf(id) { return state.suppliers.filter(function (x) { return x.id === id; })[0]; }
  /* A row names the brand the team knows the client by and the entity the
     letter was addressed to, because the two differ (a trading name and a legal
     name) and a register read by one alone is a register somebody has to
     open to search (the user, 2026-09-26). An HR letter has no brand: its
     second column is the colleague as the Team directory names them, and
     the recipient is the name the letter was addressed to. */
  function brandOf(d) {
    if (d.family === 'hr') { var m = teamOf(d); return (m && m.name) || ''; }
    if (d.family === 'supplier') { var sp = supplierOf(d.supplier_id); return (sp && sp.name) || ''; }
    var c = clientOf(d.client_id);
    return (c && c.name) || '';
  }
  /* The colleague a letter concerns: the one it was issued to, else the one
     whose Employee ID the reference carries (ADHR/AD014/E2601,
     AD004-P2405001), which is how the letters imported from the old list
     find their person. A candidate's offer (ADHR/EMP…) carries no ID and
     names nobody. */
  function teamOf(d) {
    var m = d.member_id && memberOf(d.member_id);
    if (m) return m;
    var parts = String(d.serial || '').toUpperCase().split(/[\/\-]/);
    return state.members.filter(function (x) {
      return x.staff_code && parts.indexOf(String(x.staff_code).toUpperCase()) > -1;
    })[0] || null;
  }
  function recipientOf(d) {
    var rc = d.recipient || {};
    if (d.family === 'hr') { var m = teamOf(d); return rc.name || (m && m.name) || ''; }
    var c = clientOf(d.client_id);
    return rc.name || (c && (c.legal_name || c.name)) || '';
  }

  /* Every client is read a thousand at a time (ADspaceAPI.readPages); a
     read refused or failed is kept (`peopleErr`), so Issue document and Add
     existing document say so with Try again in place of an empty picker
     (DOC-1, 2026-10-22). */
  function loadPeople(then) {
    var MEM = 'id, name, email, staff_code, designation, active, left_on';
    Promise.all([
      /* The registered name and the billing address are Billing's columns,
         answered to Documents at Work by `client_billing()`. */
      !modOn('clients') ? Promise.resolve({ data: [] }) : API.readPages(function () { return db.from('clients').select('id, name, client_code, market, bill_sgd, stage, created_at').order('name').order('id'); })
        .then(function (r) { return r.error ? r : API.withBilling(r.data || []).then(function () { return r; }); }),
      db.from('team_members').select(MEM).order('name'),
      LET.types ? new Promise(function (res) { LET.types(function (rows) { res(rows); }); }) : Promise.resolve([]),
      /* Suppliers (2026-10-18), read only where Suppliers is held. */
      may('suppliers', 'view') ? db.rpc('suppliers_list').then(function (r) { return (r.data && r.data.rows) || []; }).catch(function () { return []; }) : Promise.resolve([])
    ]).then(function (r) {
      var bad = (r[0] && r[0].error) || (r[1] && r[1].error);
      state.peopleErr = bad ? (bad.message || 'Colleagues could not be loaded. Refresh the page.') : null;
      state.clients = (r[0] && !r[0].error && r[0].data) || [];
      state.members = (r[1] && !r[1].error && r[1].data) || [];
      /* Every type: Issue offers the active ones; Log document and a
         reissue also know a type its template now issues (LETTERS ON
         TEMPLATES, 2026-12-05). */
      state.allTypes = r[2] || [];
      state.types = state.allTypes.filter(function (t) { return t.active !== false; });
      state.suppliers = r[3] || [];
      var meMail = String(bridge.actor ? bridge.actor() : '').toLowerCase();
      state.me = state.members.filter(function (m) { return String(m.email || '').toLowerCase() === meMail; })[0] || null;
      then();
    }).catch(function (e) {
      state.peopleErr = (e && e.message) || 'The request failed.';
      then();
    });
  }
  /* A colleague's own letters need the colleagues alone (teamOf), never
     every client and its billing (DOC-5, 2026-10-22). */
  function loadMembers(then) {
    if (state.members.length) { then(); return; }
    db.from('team_members').select('id, name, email, staff_code, designation, active, left_on').order('name').then(function (r) {
      if (!r.error) state.members = r.data || [];
      then();
    }).catch(function () { then(); });
  }
  /* In place of a picker whose list could not be read: what failed and Try
     again, which reads it again and opens the sheet anew. */
  function peopleFail(wrapId, selId, again) {
    var wrap = $(wrapId), sel = $(selId);
    if (!wrap || !sel) return;
    var box = wrap.querySelector('.people-fail');
    if (!state.peopleErr) { if (box) box.remove(); sel.hidden = false; return; }
    if (!box) { box = document.createElement('div'); box.className = 'people-fail'; wrap.appendChild(box); }
    sel.hidden = true;
    UI.failLine(box, 'The clients', state.peopleErr, function () { loadPeople(again); });
  }

  function enter() {
    var bar = $('regCreate'), add = $('regAdd');
    var vl = $('regVerifyLink');
    if (vl) vl.textContent = location.host + '/verify';
    /* Create document (2026-12-02): every template the colleague may use,
       the company's own and the standard documents (js/doctpl.js). */
    if (bar) bar.hidden = !(mayFamily('client', 'work') || mayFamily('hr', 'work') || mayFamily('other', 'work'));
    if (add) add.hidden = !(may('register.documents', 'work') || mayFamily('client', 'work'));
    load();
  }

  function load() {
    var box = $('regList');
    if (!box) return;
    if (!box.querySelector('.crm-table')) UI.skeleton(box, 5);
    state.err = null;
    /* Only ask for what this person may read. A permission not held is not a
       refusal to report: the band simply is not theirs, and asking anyway
       would fail the whole register over a family they cannot see. */
    LET.listAll.offers = mayFamily('offer', 'view');
    loadPeople(function () {
      LET.listAll(function (rows, err) {
        if (err) { state.err = err; UI.failLine(box, 'Documents', err.message || String(err), load); return; }
        perfRows(function (pr) {
          quoteRows(function (qr) {
            hiringRows(function (hr) {
              state.docs = (rows || []).concat(pr, qr, hr).filter(docOn);
              paint();
            });
          });
        });
      });
    });
  }

  /* A monthly performance record, once downloaded, is a document the agency has
     issued, so it is listed under HR Letters with its reference, colleague
     and month and nothing of its content (the user, 2026-09-26). It is read
     only where both HR Letters and Performance are held, and made and opened
     in Performance, behind its own code. A refused read lists none. */
  function perfRows(then) {
    if (!(may('register.hr', 'view') && may('team.performance', 'view'))) { then([]); return; }
    db.rpc('perf_register').then(function (r) {
      var rows = (!r.error && r.data && r.data.rows) || [];
      then(rows.map(function (x) {
        return { id: 'perf-' + x.id, serial: x.serial, family: 'hr', kind: 'Monthly Performance Record',
                 source: 'perf', member_id: x.member_id, issued_at: x.released_at || x.downloaded_at,
                 recipient: { name: x.name }, period: x.period, created_at: x.downloaded_at };
      }));
    }).catch(function () { then([]); });
  }

  /* An Employment Offer or Contract the agency confirmed (HR-SPEC decision 4):
     listed under HR Letters with its reference, the person and the day it
     was confirmed, and its sealed copy to download; never a term or a
     figure. A refused read lists none. */
  var SIGNED_FAIL = 'The signed copy could not be opened. Please try again.';
  var HIRING_KIND = { offer: 'Employment Offer', contract: 'Employment Contract' };
  function hiringRows(then) {
    if (!mayFamily('hr', 'view') || !modOn('hiring')) { then([]); return; }
    db.rpc('hiring_register').then(function (r) {
      var rows = (!r.error && r.data && r.data.rows) || [];
      then(rows.map(function (x) {
        return { id: 'hd-' + x.id, serial: x.serial, family: 'hr', kind: HIRING_KIND[x.kind] || 'HR Letter', source: 'hiring',
                 member_id: x.member_id, issued_at: x.confirmed_at, created_at: x.sent_at, voided_at: x.voided_at,
                 seal_path: x.seal_path, recipient: { name: x.name } };
      }));
    }).catch(function () { then([]); });
  }

  /* Every quotation, issued as it is created (QUOTATIONS ISSUED WHEN
     CREATED, 2026-11-26; the user: "issued means created"), read from the
     quotations themselves, never a copy (SEAL-SPEC decision 7): its state
     as the client's record says it, a removed one Void, the company that
     signed it, and its sealed copy to download. A refused read lists none. */
  function quoteRows(then) {
    if (!mayFamily('quotation', 'view') || !window.ADspaceAPI || !window.ADspaceAPI.readPages) { then([]); return; }
    var COLS = 'id, ref, client_id, brand, status, source, issued_at, valid_until, contact, signed_at, signed, reviewed_at, reviewed_by, ' +
      'submitted_at, reviewer_name, returned_at, returned_by, reviewed_by_id, returned_by_id, removed_at, sent_out_at, released_at, replaces, sealed_at, declined_at, withdrawn_at, withdrawn_on, confirmed_at';
    window.ADspaceAPI.readPages(function () {
      return db.from('quotations').select(COLS).is('merged_into', null).order('issued_at', { ascending: false });
    }).then(function (r) {
      var all = (!r.error && r.data) || [];
      var revised = {};
      all.forEach(function (q) { if (q.replaces && !q.removed_at) revised[q.replaces] = q.ref; });
      /* Issued once confirmed, as `quotation_issued` says (QUOTATIONS
         CONFIRMED, 2026-11-26): a draft and a request not yet sent are
         not on the Register. */
      then(all.filter(function (q) { return !!q.confirmed_at; }).map(function (q) {
        q._revised = revised[q.id] || null;
        /* Removed: Void once it was sent or signed (kept for good), else
           Removed, as the client's quotations say it (it can be restored). */
        var st = q.removed_at ? [q.sent_out_at || q.signed_at ? 'Void' : 'Removed', 'is-off'] :
          window.ADspaceQuotes && window.ADspaceQuotes.stateOf ? window.ADspaceQuotes.stateOf(q) : ['', ''];
        var co = (q.signed && q.signed.company && q.signed.company.legal_name) || '';
        return { id: 'qt-' + q.id, quote: q, serial: q.ref, family: 'quotation', kind: 'Quotation', source: 'quote',
                 client_id: q.client_id, issued_at: q.issued_at, created_at: q.issued_at, state: st,
                 recipient: { name: co || (q.contact && q.contact.name) || '' } };
      }));
    }).catch(function () { then([]); });
  }

  function matches(d) {
    if (!state.find) return true;
    /* A saved file names its reference with dashes for slashes, as /verify
       reads it (ux-audit DOC-2): the two are one reference here too. */
    var fold = function (v) { return v.replace(/-/g, '/'); };
    var hay = [d.serial, d.kind, brandOf(d), recipientOf(d), (d.recipient || {}).name, d.issued_by].join(' ').toLowerCase();
    return hay.indexOf(state.find) > -1 || fold(hay).indexOf(fold(state.find)) > -1;
  }

  function paint() {
    var box = $('regList');
    if (!box || !state.docs) return;
    var all = state.docs, rows = all.filter(matches);
    var count = $('regCount');
    if (count) {
      count.textContent = !all.length ? ''
        : rows.length === all.length ? all.length + (all.length === 1 ? ' document' : ' documents')
        : rows.length + ' of ' + all.length;
    }
    if (!all.length) {
      UI.emptyLine(box, 'No documents.', $('regAdd') && !$('regAdd').hidden ? 'Log document' : '', openAdd);
      return;
    }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear filters', function () {
        state.find = '';
        if ($('regFind')) $('regFind').value = '';
        paint();
      });
      return;
    }
    box.innerHTML = '';
    /* A card per family under its own heading, the way the rate card lists
       Services and Add-ons, and newest at the top of each: the last thing
       issued is the one somebody came back for. The sort is the person's to
       change from the bar. */
    var GRP = window.ADspaceGroup;
    var filtered = rows.length !== all.length;
    FAMILIES.forEach(function (f, i) {
      var mine = rows.filter(function (d) { return d.family === f; }).sort(sorter());
      if (!mine.length) return;
      box.appendChild(GRP.section({
        route: 'register', key: f, name: BAND[f], count: mine.length,
        /* Every family opens: a document just issued lands in its family's
           card, and a card shut by default would hide the row the person
           came back for. A long card draws thirty and offers the rest; the
           fold is remembered for anybody who shuts one. */
        shut: !filtered && GRP.shut('register', f, false),
        table: function () {
          var table = GRP.table('svc-row reg-row', ['Document', f === 'hr' ? 'Team' : f === 'supplier' ? 'Supplier' : 'Brand', 'Recipient', 'Issued', '']);
          GRP.more(table, mine, 30, 'documents', function (d) { return row(d, needOf(f)); });
          return table;
        }
      }));
    });
  }
  /* A quotation's row (SEAL-SPEC decision 7): the reference to copy, its
     state as a status, the brand, the company, the day; its ⋯ opens the
     client's record, and once sealed downloads the stored copy. */
  function quoteRow(d, own) {
    var q = d.quote, st = d.state || ['', ''];
    var el = document.createElement('div');
    el.className = 'svc-row reg-row' + (own ? ' is-own' : '') + (st[1] === 'is-off' ? ' is-off' : '');
    el.setAttribute('data-doc', d.id);
    el.innerHTML =
      '<span class="svc-name"><b>' + window.ADspaceCopy.ref(d.serial) + '</b>' +
        '<small>' + (st[0] ? '<span class="chip-state ' + esc(st[1]) + '">' + esc(st[0]) + '</span>' : esc(d.kind)) + '</small></span>' +
      (own ? '' : '<span class="reg-brand">' + (brandOf(d) || q.brand ? esc(brandOf(d) || q.brand) : '<span class="muted">—</span>') + '</span>') +
      '<span class="reg-who">' + (recipientOf(d) ? esc(recipientOf(d)) : '<span class="muted">—</span>') + '</span>' +
      '<span class="reg-date">' + (niceDate(d.issued_at) ? esc(niceDate(d.issued_at)) : '<span class="muted">—</span>') + '</span>' +
      '<span class="team-act"><button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
        '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items([
          [q.sealed_at && { a: 'sealed', label: 'Download PDF' }, { a: 'record', label: 'Open client' }]]) + '</div></span>';
    wireMenu(el);
    var on = function (a, fn) { var b = el.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener('click', function () { shutMenus(); fn(b); }); };
    on('record', function () {
      var c = clientOf(d.client_id);
      var key = (window.ADspaceCRM && c && window.ADspaceCRM.keyOf(c)) || d.client_id;
      history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(key) + '&tab=services');
      if (bridge.show) bridge.show('clients');
    });
    /* The sealed copy, as stored: never drawn again (SIGNED DOCUMENT SEAL). */
    on('sealed', function () {
      var tab = window.ADspaceDocs && window.ADspaceDocs.tabFor ? window.ADspaceDocs.tabFor() : null;
      db.functions.invoke('sign-download', { body: { quotation: q.id } }).then(function (r) {
        var b = r && r.data;
        if (r.error || !b || typeof b.size !== 'number' || !b.size) throw new Error('unread');
        window.ADspaceDocs.save(new Blob([b], { type: 'application/pdf' }), AGENCY.trading_name + ' Quotation ' + String(q.ref).replace(/\//g, '-') + '.pdf', tab);
      }).catch(function () {
        if (tab) try { tab.close(); } catch (x) {}
        say(SIGNED_FAIL, 'err');
      });
    });
    return el;
  }
  /* An offer or contract's row: its reference, its kind, the person, the
     day it was confirmed, and the sealed copy, never drawn again. */
  function hiringRow(d, own) {
    var el = document.createElement('div');
    el.className = 'svc-row reg-row' + (own ? ' is-own' : '') + (d.voided_at ? ' is-off' : '');
    el.setAttribute('data-doc', d.id);
    el.innerHTML =
      '<span class="svc-name"><b>' + window.ADspaceCopy.ref(d.serial) +
        (d.voided_at ? ' <span class="tone">Void</span>' : '') + '</b>' +
        '<small>' + esc(d.kind) + '</small></span>' +
      (own ? '' : '<span class="reg-brand">' + (brandOf(d) ? esc(brandOf(d)) : '<span class="muted">—</span>') + '</span>') +
      '<span class="reg-who">' + (recipientOf(d) ? esc(recipientOf(d)) : '<span class="muted">—</span>') + '</span>' +
      '<span class="reg-date">' + (niceDate(d.issued_at) ? esc(niceDate(d.issued_at)) : '<span class="muted">—</span>') + '</span>' +
      '<span class="team-act">' + (d.seal_path
        ? '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' + window.ADspaceMenu.items([[{ a: 'sealed', label: 'Download PDF' }]]) + '</div>'
        : '') + '</span>';
    wireMenu(el);
    var b = el.querySelector('[data-a="sealed"]');
    if (b) b.addEventListener('click', function () {
      shutMenus();
      /* As the candidate's record opens it: a link of 60 seconds. */
      API.openStored('hiring', d.seal_path, 60).catch(function () { say(SIGNED_FAIL, 'err'); });
    });
    return el;
  }

  /* Newest first is issued date, then when the row was added, so a row with
     no date sits under the dated ones rather than among them. */
  function sorter() {
    var s = state.sort;
    var when = function (d) { return String(d.issued_at || '') + '|' + String(d.created_at || ''); };
    if (s === 'reference') return function (a, b) { return String(a.serial).localeCompare(String(b.serial)); };
    if (s === 'oldest') return function (a, b) { return when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0; };
    return function (a, b) { return when(a) > when(b) ? -1 : when(a) < when(b) ? 1 : 0; };
  }

  /* One row shape on the Register and on the client record: the reference
     and what it is, who it went to, when. Valid is the ordinary case, so the
     row says nothing while it holds and names Void beside the reference. */
  function row(d, need, onChange, own) {
    /* `need` is the part the row answers to (`register.documents`,
       `register.hr`, or `clients.documents` on the record); the level is
       the act's own: reissue is work, void and delete are manage. */
    /* A Letter of Offer is read here and lives on the client record: it is a
       priced snapshot, and every act on it (Mark signed, Verify, Void,
       Delete) turns on which service lines it holds, which is a fact the
       register has not loaded and must not guess at. So the row offers what
       it can answer for — the file and the record — and the rest is one press
       away, where the consequence can be counted. */
    var offer = d.family === 'offer';
    var perf = d.source === 'perf';
    if (d.family === 'quotation') return quoteRow(d, own);
    if (d.source === 'hiring') return hiringRow(d, own);
    var el = document.createElement('div');
    /* `own` is the client record's pane, where every row is that client's,
       so the brand would say the same thing on every line. */
    el.className = 'svc-row reg-row' + (own ? ' is-own' : '') + (d.voided_at || d.superseded_by ? ' is-off' : '');
    el.setAttribute('data-doc', d.id);
    /* The kind, and who issued it where the portal did. A row added by hand
       says nothing about how it arrived and names nobody: an import is not a
       person, and the fact is in the ⋯ (Edit is offered on it). */
    var sub = [nameOf(d.kind), d.source === 'portal' ? bridge.whoIs(d.issued_by_id, d.issued_by) : ''].filter(Boolean).join(' · ');
    el.innerHTML =
      /* The reference is what somebody came to copy, so the reference is
         the control: one press, and it says Copied the way every other copy
         in this portal does. */
      '<span class="svc-name"><b>' + window.ADspaceCopy.ref(d.serial) +
        /* The version a reissue replaced says so, because on this list the
           team can see both versions and the word tells them which is which;
           the verify page never says it. */
        (d.voided_at || d.superseded_by
          ? ' <span class="tone">' + esc(d.voided_at ? (d.void_reason === 'Reissued' ? 'Reissued' : 'Void') : 'Replaced') + '</span>'
          : '') + '</b>' +
        '<small>' + esc(sub) + '</small></span>' +
      (own ? '' : '<span class="reg-brand">' + (brandOf(d) ? esc(brandOf(d)) : '<span class="muted">—</span>') + '</span>') +
      '<span class="reg-who">' + esc(recipientOf(d)) + '</span>' +
      /* No date reads the mute em dash, as Brand does (DOC-4). */
      '<span class="reg-date">' + (niceDate(d.issued_at) ? esc(niceDate(d.issued_at)) : '<span class="muted">—</span>') + '</span>' +
      /* A Letter of Offer and a performance record open where they are
         acted on, on a press of the row, so the row carries the way there
         and no ⋯ (MENU-7, 2026-10-22). */
      '<span class="team-act">' + (offer || perf
        ? '<button class="kmenu-btn reg-go" data-a="' + (offer ? 'record' : 'review') + '" type="button" aria-label="' +
            (offer ? 'Open client' : 'Open review') + '">' + window.ADspaceIcons.glyph('chevron') + '</button>'
        : '<button class="kmenu-btn" data-a="menu" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden>' +
            window.ADspaceMenu.items([
              [d.source === 'portal' && { a: 'download', label: 'Download PDF' },
               d.file_url && { a: 'open', label: 'Open file' },
               /* Its record: the Document ID, the steps and how many times it
                  was checked on /verify/ (VERIFY CHECKS COUNTED, 2026-11-21). */
               /* A document from a template opens its own record: its
                  status track, its next step and its sealed copy
                  (DOCUMENT TEMPLATE SIGNING, 2026-12-05). */
               d.template_id && { a: 'tplrec', label: 'Open document' },
               d.source === 'portal' && !d.template_id && window.ADspaceSeal && { a: 'record', label: 'Show document record' }],
              [d.source === 'manual' && { a: 'edit', label: 'Edit', need: need + ':work' },
               /* A portal document is corrected by reissuing it: the same
                  serial, the earlier version kept and voided as Reissued. */
               d.source === 'portal' && !d.template_id && d.family !== 'quote_cover' && !(d.voided_at && d.void_reason === 'Reissued') && { a: 'reissue', label: 'Reissue', need: need + ':work' }],
              /* An HR letter is the colleague's to read once shared (My
                 records, Letters); shared later, or taken back. */
              [d.family === 'hr' && d.member_id && !d.voided_at &&
                { a: 'share', label: d.shared_at ? 'Stop sharing' : 'Share with ' + shareName(d), need: 'register.hr:work' },
               /* A client letter is emailed to the client's contact
                  (2026-10-31), by hand. */
               d.family === 'client' && d.client_id && d.source === 'portal' && !d.voided_at &&
                 window.ADspaceDocMail && window.ADspaceDocMail.may('letter') && { a: 'mail', label: 'Send by email', attrs: 'data-gate="email"' }],
              [], [],
              [!d.voided_at && { a: 'void', label: 'Void', need: need + ':manage' },
               { a: 'del', label: 'Delete', need: need + ':manage' }]]) +
          '</div>') +
      '</span>';
    if (offer || perf) {
      el.classList.add('is-go');
      el.addEventListener('click', function (e) {
        if (e.target.closest('[data-a="copy"], .reg-go')) return;
        el.querySelector('.reg-go').click();
      });
    }
    /* A ⋯ whose every item is withheld is not drawn (ux-audit DOC-1): an
       entry added by hand with no file, or a voided one, read at View. */
    var acts = el.querySelectorAll('.team-act .kmenu-item');
    var any = Array.prototype.some.call(acts, function (b) {
      var need = b.getAttribute('data-need');
      if (!need) return true;
      var at = need.lastIndexOf(':');
      return may(need.slice(0, at), need.slice(at + 1));
    });
    if (!any && !offer && !perf) el.querySelector('.team-act').innerHTML = '';
    wireMenu(el);
    var on = function (a, fn) { var b = el.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener('click', function () { shutMenus(); fn(); }); };
    on('download', function () {
      /* Two engines, because they are two documents: a Letter of Offer is
         redrawn from its priced snapshot by js/documents.js, every other
         document from its words by js/letters.js. */
      if (offer) { DOCS.download(d.offer, function (warn) { if (warn) say(warn, 'err'); }); return; }
      LET.download(d, function (warn) { if (warn) say(warn, 'err'); });
    });
    on('open', function () { var u = window.ADspaceWords.absUrl(d.file_url); if (u) window.open(u, '_blank', 'noopener'); });
    /* A portal letter's Record of this Document, the sheet a quotation's
       and an offer's open: its state, its Document ID, how many times it
       was checked on /verify/ (one read as it opens) and its steps. */
    if (!offer && !perf) on('record', function () {
      window.ADspaceSeal.open({ title: 'Record of this Document', sub: nameOf(d.kind) + ' ' + d.serial,
        opener: el.querySelector('[data-a="menu"]'), checks: { kind: 'document', id: d.id },
        load: function () {
          return (DOCS && DOCS.codeOf ? DOCS.codeOf('document', d.id) : Promise.resolve('')).then(function (code) {
            return { id: code || '—', ref: d.serial, stateWord: d.voided_at ? ['Void', 'is-danger'] : ['Valid', 'is-ok'],
              steps: [{ step: 'issued', at: d.created_at, by: bridge.whoIs(d.issued_by_id, d.issued_by) }].concat(d.voided_at
                ? [{ step: 'voided', at: d.voided_at, by: bridge.whoIs(d.voided_by_id, d.voided_by), note: d.void_reason }] : []) };
          });
        } });
    });
    /* The letter's own acts live on the record that priced it, so the row
       carries the way there rather than a copy of them. The address is
       written first, the way the bell opens a task, because the Clients
       section reads it on entry. */
    on('record', function () {
      var c = clientOf(d.client_id);
      var key = (window.ADspaceCRM && c && window.ADspaceCRM.keyOf(c)) || d.client_id;
      if (!key) return;
      history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(key) + '&tab=documents');
      if (bridge.show) bridge.show('clients');
    });
    /* The record is made, corrected and downloaded in Performance, which
       asks for its own code; the row carries the way there. */
    on('review', function () {
      history.replaceState(null, '', '/admin/?s=team&tab=performance&m=' + String(d.period || '').slice(0, 7));
      if (bridge.show) bridge.show('team');
    });
    on('tplrec', function () {
      var btn = el.querySelector('[data-a="menu"]');
      var go = function () { window.ADspaceDocTpl.record({ id: d.id, opener: btn, done: function () { if (onChange) onChange(); else load(); } }); };
      if (window.ADspaceDocTpl) { go(); return; }
      if (window.ADspaceChrome && window.ADspaceChrome.need) window.ADspaceChrome.need(['doctpl']).then(go).catch(function () { say('The document could not be opened. Refresh the page.', 'err'); });
    });
    on('edit', function () { openAdd(d, onChange); });
    on('reissue', function () { openIssue({ reissue: d, onDone: onChange, msg: sayTo }); });
    on('void', function () { openVoid(d, onChange); });
    on('share', function () {
      var on2 = !d.shared_at;
      db.rpc('document_share', { p_id: d.id, p_on: on2 }).then(function (r) {
        var x = r.data || {};
        if (r.error || x.error) { say('Not changed. The database refused the request.', 'err'); return; }
        say(on2 ? 'Shared with ' + shareName(d) + '.' : 'No longer shared.', 'ok');
        if (onChange) onChange(); else load();
      }).catch(function () { say('Not changed. The database refused the request.', 'err'); });
    });
    on('mail', function () {
      window.ADspaceDocMail.compose({ kind: 'letter', ref: d.id, clientId: d.client_id,
        opener: el.querySelector('[data-a="menu"]'),
        doc: { title: nameOf(d.kind) + ' ' + d.serial, file: function () {
          return LET.render(d).then(function (bytes) {
            return { blob: new Blob([bytes], { type: 'application/pdf' }), name: LET.fileName(d) };
          });
        } },
        onSent: function (line, q, who) { var id = el.closest('#crmPanes') ? 'crmDocMsg' : sayTo; msg(id, line, 'ok'); if (onChange) onChange(); if (q) window.ADspaceAdmin.mailUndo(q, who, document.getElementById(id), function () { if (onChange) onChange(); }); } });
    });
    on('del', function () { openDelete(d, onChange); });
    return el;
  }
  function shareName(d) { var m = memberOf(d.member_id) || teamOf(d); return m && m.name ? m.name.split(' ')[0] : 'the colleague'; }
  var sayTo = 'regMsg';
  function say(text, kind) { msg(sayTo, text, kind); }

  /* The client record's Documents pane draws the register rows for that
     client under its Letters of Offer, through this, so the row is the same
     shape on both pages and the client's own permission gates the acts. */
  function paintFor(clientId, box, then) {
    if (!box) return;
    loadPeople(function () {
      LET.list(clientId, function (rows, err) {
        if (err || !rows.length) { if (then) then(rows || [], err); return; }
        var table = document.createElement('div');
        table.className = 'crm-table reg-table';
        table.innerHTML = '<div class="crm-head svc-row reg-row is-own"><span>Document</span><span>Recipient</span><span>Issued</span><span></span></div>';
        /* A void letter follows the standing ones (2026-11-03). */
        rows.map(function (d, i) { return [d.voided_at ? 1 : 0, i, d]; })
          .sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); }).map(function (x) { return x[2]; }).forEach(function (d) {
          table.appendChild(row(d, 'clients.documents', function () { paintFor(clientId, box, then); }, true));
        });
        var old = box.querySelector('.reg-table');
        if (old) old.remove();
        box.appendChild(table);
        if (then) then(rows, null);
      });
    });
  }

  /* A colleague's record lists every HR letter that is theirs (the user,
     2026-10-18: "when its linked to a team member, shouldnt all letters or
     documents go into their respective accounts"): the ones naming them,
     the ones whose reference carries their Employee ID (as the register's
     Team column finds them, `teamOf`), and their downloaded performance
     records, in the register's own rows, newest first. */
  function paintForMember(m, box, then) {
    if (!box) return;
    loadMembers(function () {
      var code = String(m.staff_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      var q = db.from('documents').select('*').eq('family', 'hr');
      q = code ? q.or('member_id.eq.' + m.id + ',serial.ilike."%' + code + '%"') : q.eq('member_id', m.id);
      Promise.all([
        q.then(function (r) { return r; }).catch(function (e) { return { error: e }; }),
        new Promise(function (res) { perfRows(res); }),
        new Promise(function (res) { hiringRows(res); })
      ]).then(function (got) {
        var r = got[0];
        if (r.error) { if (then) then(null, r.error); return; }
        var rows = (r.data || []).filter(function (d) { var t = teamOf(d); return t && t.id === m.id; })
          .concat((got[1] || []).concat(got[2] || []).filter(function (d) { return d.member_id === m.id; }))
          .sort(sorter());
        var old = box.querySelector('.reg-table');
        if (old) old.remove();
        if (rows.length) {
          var table = document.createElement('div');
          table.className = 'crm-table reg-table';
          table.innerHTML = '<div class="crm-head svc-row reg-row is-own"><span>Document</span><span>Recipient</span><span>Issued</span><span></span></div>';
          rows.forEach(function (d) {
            table.appendChild(row(d, 'register.hr', function () { paintForMember(m, box, then); }, true));
          });
          box.appendChild(table);
        }
        if (then) then(rows, null);
      });
    });
  }

  if ($('regFind')) $('regFind').addEventListener('input', function () {
    var v = this.value.trim().toLowerCase();
    if (v === state.find) return;
    state.find = v; paint();
  });
  if ($('regSort')) $('regSort').addEventListener('change', function () {
    if (this.value === state.sort) return;
    state.sort = this.value; paint();
  });

  // ---- Issuing ----------------------------------------------------------------
  var issuing = null;   // { client, member, families, idem, onDone, reissue }

  function typeById(id) { return (state.allTypes || state.types).filter(function (t) { return t.id === id; })[0]; }
  /* FIELDS PER TYPE (the user, 2026-10-06: "go on the Document types page
     with fields per type"). A type's fields are the words its wording holds
     in braces ({intern name}, {from}); each is asked for on Issue as its
     type says (text, a date, a paragraph; a name with "date" in it is a date
     until somebody says otherwise) and filled in where it stands. {first
     name}, {role} and {client} fill themselves and are never asked, and on
     an HR letter {name}, the colleague's full name (2026-10-07). */
  var GROUPS = ['quote_cover', 'client', 'supplier', 'hr'];
  var GROUP_WORD = { quote_cover: 'Quotation', client: 'Client Letters', supplier: 'Supplier Letters', hr: 'HR Letters' };
  var SELF = { hr: ['first name', 'name', 'role'], client: ['first name', 'client'], quote_cover: ['first name', 'client'], supplier: ['first name', 'supplier'] };
  var KINDS = [['text', 'Text'], ['date', 'Date'], ['long', 'Paragraph']];
  function fieldKey(k) { return String(k || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function fieldWord(k) { return k.charAt(0).toUpperCase() + k.slice(1); }
  function fieldsIn(family, texts) {
    var self = SELF[family] || ['first name'], out = [];
    texts.forEach(function (x) {
      String(x || '').replace(/\{([^{}\n]+)\}/g, function (m, k) {
        k = fieldKey(k);
        if (k && k.length <= 40 && self.indexOf(k) < 0 && out.indexOf(k) < 0) out.push(k);
        return m;
      });
    });
    return out;
  }
  function typeFields(t) { return t ? fieldsIn(t.family, [t.title, t.salutation, t.closing, t.body_en, t.body_zh, t.body_ms]) : []; }
  function kindOf(t, k) { var f = (t && t.fields) || {}; return f[k] || (/\bdate\b/.test(k) ? 'date' : 'text'); }
  /* A date in a letter's prose reads as the agreement does: 16 September 2026. */
  function proseDate(v) {
    return (v && window.ADspaceClock.date(String(v).slice(0, 10), { long: true })) || String(v || '');
  }
  function fillKinds() {
    var sel = $('docKind');
    var allowed = state.types.filter(function (t) {
      /* A Quotation Cover opens every quotation's PDF and is never issued
         on its own (2026-11-25); its type still writes that cover. */
      if (t.family === 'quote_cover') return false;
      if (issuing.families && issuing.families.indexOf(t.family) < 0) return false;
      return mayFamily(t.family, 'work');
    });
    /* Grouped as the register is (Quotation, Client letters, HR letters)
       where more than one group is offered. */
    var opt = function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; };
    var fams = GROUPS.filter(function (f) { return allowed.some(function (t) { return t.family === f; }); });
    sel.innerHTML = fams.length > 1 ? fams.map(function (f) {
      return '<optgroup label="' + esc(GROUP_WORD[f]) + '">' + allowed.filter(function (t) { return t.family === f; }).map(opt).join('') + '</optgroup>';
    }).join('') : allowed.map(opt).join('');
    /* A reissue keeps its kind whatever the kind list says now: the type may
       since have been retired, and the document is still what it was. */
    var re = issuing.reissue;
    if (re && mayFamily(re.family, 'work') && !allowed.some(function (t) { return t.id === re.type_id; })) {
      sel.innerHTML += '<option value="' + esc(re.type_id || '') + '">' + esc(re.kind) + '</option>';
      allowed = allowed.concat([{ id: re.type_id, name: re.kind, family: re.family }]);
    }
    return allowed;
  }
  /* Every record in Clients, in the directory's own bands (Leads, Clients,
     Past clients), each in code order A to Z with the ID leading the line,
     so the numbers stand in one column and are found where expected (the
     user, 2026-09-26). */
  function fillClients() {
    var sel = $('docClient');
    var CRM = window.ADspaceCRM || {};
    var order = F.byClient;
    var bands = CRM.bands || [['all', 'Clients']];
    var bandOf = CRM.bandOf || function () { return 'all'; };
    sel.innerHTML = '<option value="">Choose a client</option>' + bands.map(function (b) {
      var mine = state.clients.filter(function (c) { return bandOf(c.stage) === b[0]; }).sort(order);
      if (!mine.length) return '';
      return '<optgroup label="' + esc(b[1]) + '">' + mine.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(F.named(c.client_code, c.name)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  /* Only an Active supplier is issued a document (2026-10-20, DOC-3); a
     reissue keeps the supplier its document names (`keep`). */
  function fillSuppliers(keep) {
    var sel = $('docSupplier');
    if (!sel) return;
    sel.innerHTML = '<option value="">Choose a supplier</option>' + state.suppliers.filter(function (x) { return x.status === 'active' || (keep && x.id === keep); })
      .map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name ? F.named(x.code, x.name) : x.code) + '</option>'; }).join('');
  }
  function fillMembers() {
    var sel = $('docMember');
    /* An HR letter may name a former colleague (QR, 2026-12-08), never a
       system account (`letterable`). */
    sel.innerHTML = '<option value="">Choose a colleague</option>' + (window.ADspaceAdmin && window.ADspaceAdmin.letterable ? window.ADspaceAdmin.letterable(state.members) : state.members).sort(F.byStaff).map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(F.named(m.staff_code, m.name) + (m.left_on ? ' · ' + window.ADspaceWords.line.former : '')) + '</option>';
    }).join('');
  }

  /* A form sheet opens on its card, never on a field: a field taking focus
     raises the iPhone keyboard and zooms the page past what the sheet was
     opened to read (DESIGN.md, 2026-09-20). */
  function cardFocus(id) {
    var card = $(id) && $(id).querySelector('.sheet-card');
    if (!card) return;
    if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
    card.focus({ preventScroll: true });
  }
  function firstName(s) { return String(s || '').trim().split(/\s+/)[0] || ''; }

  /* What the kind decides: which fields draw, what they start with. A person
     may overwrite anything; the type only seeds. Changing the client or the
     colleague afterwards reseeds the recipient and, where the words have not
     been touched since they were seeded, the salutation and the body: a body
     somebody has already edited is never overwritten by a select. */
  var seeded = { title: null, sal: null, body: null, zh: null, ms: null, to: null, addr: null };
  /* The Details section: one field a name the type's wording holds. */
  function paintDocFields(t) {
    var keys = typeFields(t), box = $('docFields');
    if (!box) return;
    $('docFieldsSec').hidden = !keys.length || Boolean(issuing && issuing.reissue);
    box.innerHTML = keys.map(function (k, i) {
      var kind = kindOf(t, k), id = 'docF' + i;
      var ctl = kind === 'long'
        ? '<textarea class="input" id="' + id + '" data-key="' + esc(k) + '" rows="3" aria-required="true"></textarea>'
        : kind === 'date'
          ? '<input class="input" id="' + id + '" data-key="' + esc(k) + '" type="date" aria-required="true">'
          : '<textarea class="input" id="' + id + '" data-key="' + esc(k) + '" rows="1" data-oneline aria-required="true"></textarea>';
      return '<div' + (kind === 'long' ? ' class="span-all"' : '') + '><label class="field-label" for="' + id + '">' + esc(fieldWord(k)) + '</label>' + ctl + '</div>';
    }).join('');
    if (F && F.scan) F.scan(box);
    Array.prototype.forEach.call(box.querySelectorAll('[data-key]'), function (el) {
      el.addEventListener('input', refill);
      el.addEventListener('change', refill);
    });
  }
  function fieldInput(k) {
    return Array.prototype.filter.call(($('docFields') || document).querySelectorAll('[data-key]'), function (el) { return el.getAttribute('data-key') === k; })[0];
  }
  function fieldValues() {
    var out = {};
    Array.prototype.forEach.call(($('docFields') || document).querySelectorAll('[data-key]'), function (el) {
      var v = String(el.value || '').trim();
      if (v) out[el.getAttribute('data-key')] = v;
    });
    return out;
  }
  function addFieldVars(vars, t) {
    var vals = fieldValues();
    Object.keys(vals).forEach(function (k) { vars[k] = kindOf(t, k) === 'date' ? proseDate(vals[k]) : vals[k]; });
    return vars;
  }
  /* What fills itself, as seed() fills it, with the fields typed so far. */
  function selfVars(t) {
    var vars = {};
    if (!t) return vars;
    if (t.family === 'hr') {
      var m = memberOf($('docMember').value);
      if (m) { vars['first name'] = firstName(m.name); vars['name'] = m.name || ''; vars['role'] = $('docRole').value.trim() || m.designation || ''; }
    } else if (t.family === 'supplier') {
      var sp = (issuing && issuing.supplier) || supplierOf($('docSupplier').value);
      if (sp) { vars['supplier'] = sp.name; vars['first name'] = firstName(sp.contact_name); }
    } else {
      var c = (issuing && issuing.client) || clientOf($('docClient').value);
      /* The billing entity chosen fills both, as the Attn line reads it
         (audit 2026-10-30). */
      var be = c && billEnt(c);
      if (c) { vars['client'] = (be && be.legal_name) || c.legal_name || c.name; vars['first name'] = firstName((((be && be.bill_contact) || (issuing && issuing.contact)) || {}).name); }
    }
    return addFieldVars(vars, t);
  }
  /* A field typed fills the words still as they were seeded; words somebody
     has typed over are left, and filled on Issue. */
  function refill() {
    var t = typeById($('docKind').value);
    if (!t || !issuing || issuing.reissue) return;
    var vars = selfVars(t);
    [['docTitleIn', 'title', t.title], ['docSal', 'sal', t.salutation], ['docBodyEn', 'body', t.body_en],
     ['docBodyZh', 'zh', t.body_zh], ['docBodyMs', 'ms', t.body_ms]].forEach(function (x) {
      var el = $(x[0]);
      if (!el || el.value !== seeded[x[1]]) return;
      el.value = LET.fill(x[2], vars); seeded[x[1]] = el.value;
    });
  }
  /* A client picked in the sheet brings its main contact (else its first),
     so Attn and {first name} fill as from the record (2026-10-27, DOC-7).
     A refused read leaves them empty; Issue then names what is unfilled. */
  var contactSeq = 0;
  function readContact() {
    if (!issuing || issuing.client) return;
    var id = $('docClient').value, seq = ++contactSeq;
    issuing.contact = null;
    if (!id) return;
    db.from('client_contacts').select('name, salutation, role, is_primary').eq('client_id', id).is('archived_at', null)
      .then(function (r) {
        if (seq !== contactSeq || !issuing || r.error || !(r.data || []).length) return;
        issuing.contact = r.data.filter(function (x) { return x.is_primary; })[0] || r.data[0];
        seed({ target: { id: 'docContact' } });
      }).catch(function () {});
  }
  /* Bill to (2026-10-29): the client's billing entities, read once a
     client is chosen; drawn where it holds more than one, the main first. */
  function billTo(c) {
    var wrap = $('docBillWrap');
    if (!wrap) return;
    if (!c) { wrap.hidden = true; return; }
    if (issuing.entFor !== c.id) {
      issuing.entFor = c.id; issuing.entities = null; wrap.hidden = true;
      db.rpc('client_entities_list', { p_client: c.id }).then(function (r) {
        if (!issuing || issuing.entFor !== c.id) return;
        var d = r.data || {};
        issuing.entities = r.error || d.error ? [] : (d.entities || []);
        billTo(c);
      }).catch(function () {});
      return;
    }
    var L = issuing.entities || [];
    if (L.length < 2) { wrap.hidden = true; return; }
    var was = $('docBillTo').value;
    $('docBillTo').innerHTML = L.map(function (x) {
      return '<option value="' + esc(x.id) + '">' + esc((x.legal_name || 'Billing entity') + (x.main ? ' · Primary' : '')) + '</option>';
    }).join('');
    if (was && L.some(function (x) { return x.id === was; })) $('docBillTo').value = was;
    wrap.hidden = false;
  }
  function billEnt(c) {
    if (!c || !issuing || issuing.entFor !== c.id || $('docBillWrap').hidden) return null;
    var be = (issuing.entities || []).filter(function (x) { return x.id === $('docBillTo').value; })[0];
    return be && !be.main ? be : null;
  }

  function seed(e) {
    var t = typeById($('docKind').value);
    if (!t) return;
    var reseed = !(e && e.target && e.target.id !== 'docKind');
    if (reseed) paintDocFields(t);
    var keepTitle = !reseed && $('docTitleIn').value !== seeded.title;
    var keepSal = !reseed && $('docSal').value !== seeded.sal;
    var keepBody = !reseed && $('docBodyEn').value !== seeded.body;
    /* The registered name and address follow the client chosen, and are the
       person's to change for a letter to another entity: a new client puts
       them back, a new kind keeps what was typed over them. */
    var moved = !e || (e.target && (e.target.id === 'docClient' || e.target.id === 'docSupplier' || e.target.id === 'docBillTo'));
    var hr = t.family === 'hr', quote = t.family === 'quote_cover', sup = t.family === 'supplier';
    $('docClientWrap').hidden = hr || sup || Boolean(issuing.client);
    $('docMemberWrap').hidden = !hr;
    $('docSupplierWrap').hidden = !sup || Boolean(issuing.supplier);
    shareRow(hr, null);
    $('docToRow').hidden = hr;
    $('docAttnRow').hidden = hr;
    $('docHrRow').hidden = !hr;
    $('docLangRow').hidden = !quote;
    $('docSignRow').hidden = false;
    if (reseed) $('docSigned').checked = Boolean(t.signed);
    $('docSerial').placeholder = quote ? 'From Bukku' : 'Assigned on issue';
    if (reseed) $('docSerial').value = '';
    var c = sup ? null : issuing.client || clientOf($('docClient').value);
    var m = memberOf($('docMember').value);
    var vars = {};
    /* A supplier's letter goes to the supplier's own name and address, for
       the attention of its person in charge. */
    var sp = sup ? (issuing.supplier || supplierOf($('docSupplier').value)) : null;
    scaMode(isSca(t));
    if (isSca(t) && (reseed || moved)) scaSeed(t, sp);
    if (sp) {
      if (moved || !$('docTo').value.trim() || $('docTo').value === seeded.to) { $('docTo').value = sp.name || ''; seeded.to = $('docTo').value; }
      if (moved || !$('docAddr').value.trim() || $('docAddr').value === seeded.addr) { $('docAddr').value = sp.address || ''; seeded.addr = $('docAddr').value; }
      $('docAttn').value = sp.contact_name || '';
      $('docAttnRole').value = sp.designation || '';
      vars['supplier'] = sp.name;
      vars['first name'] = firstName(sp.contact_name);
    }
    billTo(hr || sup || quote ? null : c);
    if (!hr && c) {
      /* The billing entity chosen (2026-10-29) is the letter's addressee,
         else the client's own billing. */
      var be = billEnt(c);
      var bill = be ? { legal_name: be.legal_name, billing_address: be.billing_address } : c;
      if (moved || !$('docTo').value.trim() || $('docTo').value === seeded.to) {
        $('docTo').value = bill.legal_name || c.name || ''; seeded.to = $('docTo').value;
      }
      if (moved || !$('docAddr').value.trim() || $('docAddr').value === seeded.addr) {
        $('docAddr').value = bill.billing_address || ''; seeded.addr = $('docAddr').value;
      }
      var main = (be && be.bill_contact) || issuing.contact || {};
      $('docAttn').value = ADspaceWords.person(main.salutation, main.name);
      $('docAttnRole').value = main.role || '';
      vars['client'] = bill.legal_name || c.legal_name || c.name;
      vars['first name'] = firstName(main.name);
    }
    if (hr && m) {
      $('docRole').value = m.designation || '';
      vars['first name'] = firstName(m.name);
      vars['name'] = m.name || '';
      vars['role'] = m.designation || '';
    }
    addFieldVars(vars, t);
    if (!keepTitle) { $('docTitleIn').value = LET.fill(t.title, vars); seeded.title = $('docTitleIn').value; }
    if (!keepSal) { $('docSal').value = LET.fill(t.salutation, vars); seeded.sal = $('docSal').value; }
    if (!keepBody) { $('docBodyEn').value = LET.fill(t.body_en, vars); seeded.body = $('docBodyEn').value; }
    if (reseed) {
      $('docBodyZh').value = LET.fill(t.body_zh, vars); seeded.zh = $('docBodyZh').value;
      $('docBodyMs').value = LET.fill(t.body_ms, vars); seeded.ms = $('docBodyMs').value;
      $('docLangEn').checked = true;
      $('docLangZh').checked = quote && Boolean(t.body_zh);
      $('docLangMs').checked = quote && Boolean(t.body_ms);
      langBodies();
    }
    /* Who issues it is named on every letter; the tick only decides whether
       the letter leaves space to sign over the name (the user, 2026-10-01). */
    if (reseed) {
      $('docSigName').value = (state.me && state.me.name) || (bridge.actorName ? bridge.actorName() : '') || '';
      $('docSigRole').value = (state.me && state.me.designation) || '';
    }
  }
  function langBodies() {
    $('docBodyZhWrap').hidden = !$('docLangZh').checked || $('docLangRow').hidden;
    $('docBodyMsWrap').hidden = !$('docLangMs').checked || $('docLangRow').hidden;
  }

  // ---- The Supplier Service Agreement (2026-10-18) ---------------------------
  /* The supplier's one document: the clauses are the type's wording, and
     the sheet adds its schedules. Schedule A names the supplier (from its
     record), the services and the fee (prefilled from the type's schedule,
     the person's to change); Schedule B is the client accounts it runs, a
     row an account, the client picked from Clients and its ad account
     offered from the accounts the client links to Meta. A new copy of
     Schedule B is a Reissue: the same reference, as at its new date. */
  var SCA = 'supplier_sca';
  function isSca(t) { return Boolean(t && t.id === SCA); }
  var sca = { rows: [], accts: {} };
  var SCA_FIELDS = [['docScaPlat', 'platforms'], ['docScaTasks', 'tasks'], ['docScaReport', 'reporting'],
    ['docScaResp', 'response'], ['docScaLimit', 'spend_limit'], ['docScaTol', 'tolerance'], ['docScaFee', 'fee']];
  function scaMode(on) {
    $('docScaSec').hidden = !on;
    $('docRecipSec').hidden = on;
    $('docSalRow').hidden = on;
    $('docLetterH').textContent = on ? 'Clauses' : 'Letter';
    $('docBodyLabel').textContent = on ? 'Clauses' : 'Body';
    $('docClauseFold').open = !on;
    $('docClauseSum').hidden = !on;
    /* An agreement is signed by both parties, always. */
    if (on) $('docSigned').checked = true;
    $('docSigned').disabled = on || Boolean(issuing && issuing.reissue);
  }
  function scaSeed(t, sp) {
    var d = (t && t.schedule) || {};
    $('docScaName').value = sp ? String(sp.name || '').toUpperCase() : '';
    $('docScaId').value = sp ? (sp.brn || window.ADspaceWords.nric(sp.nric || '')) : '';
    $('docScaAddr').value = sp ? (sp.address || '') : '';
    $('docScaContact').value = sp ? (sp.contact_name || '') : '';
    /* The agreement starts on its date until another is chosen (2026-10-20, DOC-2). */
    $('docScaStart').value = $('docDate').value || today();
    SCA_FIELDS.forEach(function (f) { $(f[0]).value = d[f[1]] || ''; });
    $('docScaNotes').value = d.notes || '';
    sca.rows = [{}];
    scaPaint();
  }
  function scaFill(a) {
    var p1 = a.part1 || {}, p2 = a.part2 || {};
    $('docScaName').value = p1.legal_name || ''; $('docScaId').value = p1.id_no || '';
    $('docScaAddr').value = p1.address || ''; $('docScaContact').value = p1.contact || '';
    $('docScaStart').value = p1.start || '';
    SCA_FIELDS.forEach(function (f) { $(f[0]).value = p2[f[1]] || ''; });
    $('docScaNotes').value = a.notes || '';
    sca.rows = (a.accounts || []).map(function (r) { return Object.assign({}, r); });
    if (!sca.rows.length) sca.rows = [{}];
    scaPaint();
  }
  function scaClients() {
    return state.clients.slice().sort(F.byClient || function () { return 0; });
  }
  function marketOf(id) { return window.ADspaceMoney.curOf(clientOf(id)); }
  /* A row a card: Client and Ad account, then the spend a month, Start and
     End (empty is ongoing), the × at the head once there are two. */
  function scaPaint() {
    var box = $('docScaRows');
    var opts = '<option value="">Choose a client</option>' + scaClients().map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(F.named(c.client_code, c.name)) + '</option>';
    }).join('');
    box.innerHTML = sca.rows.map(function (r, i) {
      var k = 'docSca' + i;
      return '<div class="sca-row" data-check-group data-i="' + i + '">' +
        '<div class="sca-row-head"><span class="fsec-h">Account ' + (i + 1) + '</span>' +
          (sca.rows.length > 1 ? '<button class="iconbtn" type="button" data-x="' + i + '" aria-label="Remove account ' + (i + 1) + '">' +
            window.ADspaceIcons.glyph('x') + '</button>' : '') + '</div>' +
        '<div class="row fgrid">' +
          '<div><label class="field-label" for="' + k + 'c">Client</label><select class="select" id="' + k + 'c" data-f="client_id" aria-required="true">' + opts + '</select></div>' +
          '<div><label class="field-label" for="' + k + 'a">Ad account</label><input class="input" id="' + k + 'a" data-f="account" list="docScaAccts" aria-required="true" placeholder="Account name or ID"></div>' +
        '</div>' +
        '<div class="row fgrid-3">' +
          '<div><label class="field-label" for="' + k + 's">Ad spend per month (' + (marketOf(r.client_id) === 'SG' ? 'S$' : AGENCY.currency_sign) + ')</label><input class="input" id="' + k + 's" data-f="spend" inputmode="decimal" data-check="amount" aria-required="true" placeholder="2,500.00"></div>' +
          '<div><label class="field-label" for="' + k + 'b">Start date</label><input class="input" id="' + k + 'b" data-f="start" type="date"></div>' +
          '<div><label class="field-label" for="' + k + 'e">End date</label><input class="input" id="' + k + 'e" data-f="end" type="date"></div>' +
        '</div></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.sca-row'), function (el) {
      var r = sca.rows[Number(el.getAttribute('data-i'))];
      Array.prototype.forEach.call(el.querySelectorAll('[data-f]'), function (f) {
        var k = f.getAttribute('data-f');
        f.value = r[k] == null ? '' : (k === 'spend' && r[k] !== '' ? Number(r[k]).toFixed(2) : r[k]);
        f.addEventListener('input', function () { scaRead(); });
        f.addEventListener('change', function () {
          scaRead();
          if (k === 'client_id') { scaPaint(); scaAccounts(r.client_id); }
        });
        if (k === 'account') f.addEventListener('focus', function () { scaAccounts(r.client_id); });
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-x]'), function (b) {
      b.addEventListener('click', function () { scaRead(); sca.rows.splice(Number(b.getAttribute('data-x')), 1); scaPaint(); });
    });
    if (window.ADspaceState && window.ADspaceState.fit) window.ADspaceState.fit();
  }
  function scaRead() {
    Array.prototype.forEach.call($('docScaRows').querySelectorAll('.sca-row'), function (el) {
      var r = sca.rows[Number(el.getAttribute('data-i'))];
      Array.prototype.forEach.call(el.querySelectorAll('[data-f]'), function (f) { r[f.getAttribute('data-f')] = f.value.trim(); });
    });
  }
  /* The ad accounts a client links to Meta, offered under the field; one
     read a client a sheet. Typed freely where none is linked. */
  function scaAccounts(id) {
    var list = $('docScaAccts');
    var fill = function (names) { list.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join(''); };
    if (!id) { fill([]); return; }
    if (sca.accts[id]) { fill(sca.accts[id]); return; }
    db.rpc('meta_links_list', { p_client: id }).then(function (q) {
      var d = (q && q.data) || {}, names = [];
      (d.links || []).forEach(function (l) {
        (l.ad_accounts || []).forEach(function (a) { var n = a.name || a.id; if (n && names.indexOf(n) < 0) names.push(n); });
      });
      sca.accts[id] = names; fill(names);
    }).catch(function () { fill([]); });
  }
  if ($('docScaAdd')) $('docScaAdd').addEventListener('click', function () {
    scaRead();
    var last = sca.rows[sca.rows.length - 1] || {};
    sca.rows.push({ start: last.start || $('docScaStart').value || '' });
    scaPaint();
    var sel = $('docSca' + (sca.rows.length - 1) + 'c'); if (sel) sel.focus();
  });
  /* The Date moved carries the start with it while the start is still the
     Date it was seeded from. */
  var docDay = '';
  if ($('docDate')) {
    $('docDate').addEventListener('focus', function () { docDay = $('docDate').value; });
    $('docDate').addEventListener('change', function () {
      var st = $('docScaStart'), v = $('docDate').value;
      if (st && v && (!st.value || st.value === docDay)) { st.value = v; st.dispatchEvent(new Event('change')); }
      docDay = v;
    });
  }
  if ($('docScaStart')) $('docScaStart').addEventListener('change', function () {
    /* An account with no start yet takes the agreement's. */
    scaRead();
    msg('docMsg', '');
    var v = $('docScaStart').value, moved = false;
    sca.rows.forEach(function (r) { if (!r.start) { r.start = v; moved = true; } });
    if (moved) scaPaint();
  });
  /* The schedules read back, or null after naming the first gap. */
  function scaGather(forIssue, asAt) {
    scaRead();
    var need = function (id, word) { msg('docMsg', word, 'err'); var el = $(id); if (el) { if (window.ADspaceForm && window.ADspaceForm.reveal) window.ADspaceForm.reveal(el); el.focus(); } return null; };
    var p1 = { legal_name: $('docScaName').value.trim(), id_no: $('docScaId').value.trim(), address: $('docScaAddr').value.trim(),
      contact: $('docScaContact').value.trim(), start: $('docScaStart').value };
    var p2 = {};
    SCA_FIELDS.forEach(function (f) { p2[f[1]] = $(f[0]).value.trim(); });
    var rows = sca.rows.filter(function (r) { return r.client_id || r.account || r.spend; });
    if (forIssue) {
      if (!p1.legal_name) return need('docScaName', 'Enter the supplier\'s legal name.');
      if (!p1.start) return need('docScaStart', 'Choose the start date.');
      if (!p2.fee) return need('docScaFee', 'Enter the fee.');
      if (!rows.length) return need('docSca0c', 'Add at least one account.');
    }
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], k = 'docSca' + sca.rows.indexOf(r);
      var spend = Number(String(r.spend || '').replace(/[^0-9.]/g, ''));
      if (forIssue && !r.client_id) return need(k + 'c', 'Choose the client for account ' + (i + 1) + '.');
      if (forIssue && !r.account) return need(k + 'a', 'Enter the ad account for account ' + (i + 1) + '.');
      if (forIssue && !(spend > 0)) return need(k + 's', 'Enter the ad spend per month for account ' + (i + 1) + '.');
      if (r.start && r.end && r.end < r.start) return need(k + 'e', 'Choose an end date after the start date.');
      var c = clientOf(r.client_id);
      out.push({ client_id: r.client_id || null, client: c ? c.name : '', account: r.account || '',
        spend: spend > 0 ? Math.round(spend * 100) / 100 : null, currency: marketOf(r.client_id) === 'SG' ? 'SGD' : AGENCY.currency,
        start: r.start || '', end: r.end || '' });
    }
    return { part1: p1, part2: p2, as_at: asAt, notes: $('docScaNotes').value.trim(), accounts: out };
  }

  /* Every body box the pen draws takes the rich text toolbar (item m). */
  function richBodies(ids) {
    if (window.ADspaceRich) ids.forEach(function (id) { if ($(id)) window.ADspaceRich.attach($(id)); });
  }
  function openIssue(opts) {
    richBodies(['docBodyEn', 'docBodyZh', 'docBodyMs']);
    opts = opts || {};
    var re = opts.reissue && opts.reissue.id ? opts.reissue : null;
    issuing = { client: opts.client || null, contact: opts.contact || null, supplier: opts.supplier || null, member: opts.member || null,
                families: re ? [re.family] : (opts.families || null),
                idem: null, onDone: opts.onDone || null, reissue: re };
    sayTo = opts.msg || 'regMsg';
    msg('docMsg', '');
    var go = function () {
      var allowed = fillKinds();
      if (!allowed.length) { say('You do not have permission to issue documents. Please ask an admin.', 'err'); return; }
      fillClients(); fillMembers(); fillSuppliers(re && re.supplier_id);
      if (issuing.client) $('docClient').value = issuing.client.id;
      if (issuing.supplier) $('docSupplier').value = issuing.supplier.id;
      if (issuing.member) $('docMember').value = issuing.member.id;
      /* A standard document picked in Create document opens on its type. */
      if (opts.type && !re && $('docKind').querySelector('option[value="' + opts.type + '"]')) $('docKind').value = opts.type;
      $('docSerial').value = '';
      $('docDate').value = today(); $('docDate').max = today();
      /* Titled by the document where it is settled (a standard document
         picked, or the one kind this record takes), as New document is by its
         template (#1776 item 9). */
      var only = (opts.type || allowed.length === 1) && $('docKind').selectedIndex > -1 ? $('docKind').options[$('docKind').selectedIndex] : null;
      $('docTitle').textContent = re ? 'Reissue ' + (only ? only.textContent : 'document') : only ? only.textContent : 'Create document';
      $('docGo').textContent = re ? 'Reissue' : 'Issue';
      /* What a reissue fixes is what the document says; what it is, whose
         it is and its reference are not up for change. */
      $('docKind').disabled = Boolean(re); $('docClient').disabled = Boolean(re); $('docMember').disabled = Boolean(re); $('docSupplier').disabled = Boolean(re);
      $('docSerial').readOnly = Boolean(re);
      /* A new document starts empty: the last sheet's recipient is not this
         one's. */
      if (!re) ['docTo', 'docAddr', 'docAttn', 'docAttnRole', 'docRole', 'docIc'].forEach(function (id) { if ($(id)) $(id).value = ''; });
      if (re) prefill(re); else seed();
      peopleFail('docClientWrap', 'docClient', go);
      $('docSheet').hidden = false;
      cardFocus('docSheet');
    };
    if (state.types.length && state.clients.length && !state.peopleErr) go(); else loadPeople(go);
  }
  /* Create document from a client's or a colleague's record (LETTERS ON
     TEMPLATES, 2026-12-05): the one picker, with that record fixed, listing
     the templates for it (a client's letters, HR's letters) and the
     standard documents of its family; a standard document opens its own
     Issue sheet on the same record. */
  function create(opts) {
    opts = opts || {};
    var go = function () {
      window.ADspaceDocTpl.pick({
        opener: opts.opener || null, families: opts.families || null,
        client: opts.client ? opts.client.id : null, member: opts.member ? opts.member.id : null,
        done: function (line, tone) { msg(opts.msg || 'regMsg', line, tone); if (opts.onDone) opts.onDone(); },
        issue: function (type) { openIssue({ type: type, client: opts.client, contact: opts.contact, member: opts.member, families: opts.families, msg: opts.msg, onDone: opts.onDone }); },
        mayType: function (x) { return mayFamily(x.family, 'work'); }
      });
    };
    if (window.ADspaceDocTpl) { go(); return; }
    if (window.ADspaceChrome && window.ADspaceChrome.need) {
      window.ADspaceChrome.need(['doctpl']).then(go).catch(function () { msg(opts.msg || 'regMsg', 'Templates could not be loaded. Refresh the page.', 'err'); });
    }
  }
  /* The sheet filled from the version being replaced, field for field. */
  function prefill(d) {
    var t = typeById(d.type_id) || { family: d.family, signed: Boolean(d.signed) };
    var hr = d.family === 'hr', quote = d.family === 'quote_cover';
    var rc = d.recipient || {}, body = d.body || {}, langs = d.languages || ['en'], sg = d.signatory || {};
    $('docKind').value = d.type_id || '';
    $('docClient').value = d.client_id || '';
    $('docMember').value = d.member_id || '';
    $('docSupplier').value = d.supplier_id || '';
    $('docClientWrap').hidden = hr || d.family === 'supplier'; $('docMemberWrap').hidden = !hr;
    $('docSupplierWrap').hidden = d.family !== 'supplier';
    shareRow(hr, d);
    $('docToRow').hidden = hr; $('docAttnRow').hidden = hr; $('docHrRow').hidden = !hr;
    $('docLangRow').hidden = !quote; $('docSignRow').hidden = false;
    $('docSigned').checked = Boolean(d.signed); $('docSigned').disabled = true;
    $('docSerial').value = d.serial || '';
    $('docDate').value = String(d.issued_at || today()).slice(0, 10); $('docDate').max = today();
    $('docTitle').textContent = 'Reissue ' + d.serial;
    $('docTitleIn').value = d.title || '';
    $('docTo').value = rc.name || ''; $('docAddr').value = rc.address || '';
    $('docAttn').value = rc.attn || ''; $('docAttnRole').value = rc.attn_role || '';
    $('docRole').value = rc.role || ''; $('docIc').value = rc.ic || '';
    $('docSal').value = d.salutation || '';
    $('docBodyEn').value = body.en || ''; $('docBodyZh').value = body.zh || ''; $('docBodyMs').value = body.ms || '';
    $('docLangEn').checked = true;
    $('docLangZh').checked = langs.indexOf('zh') > -1; $('docLangMs').checked = langs.indexOf('ms') > -1;
    langBodies();
    $('docSigName').value = sg.name || ''; $('docSigRole').value = sg.designation || '';
    /* A reissue's words already hold what its fields said. */
    $('docFieldsSec').hidden = true; $('docFields').innerHTML = '';
    seeded.title = null; seeded.sal = null; seeded.body = null; seeded.zh = null; seeded.ms = null; seeded.to = null; seeded.addr = null;
    /* An agreement's schedules come back as issued; Reissue is a new copy
       of Schedule B, as at the new date. */
    scaMode(Boolean(body.agreement));
    if (body.agreement) scaFill(body.agreement);
  }
  /* An HR letter is shared with the colleague it names by default (the user,
     2026-10-06), the tick turned off for one not yet theirs; a reissue keeps
     the earlier version's choice. The tick names who is told. */
  function shareRow(hr, d) {
    if (!$('docShareRow')) return;
    $('docShareRow').hidden = !hr;
    if (d) $('docShare').checked = Boolean(d.shared_at);
    else if (!issuing || !issuing.shareSet) $('docShare').checked = true;
    var m = memberOf($('docMember').value);
    $('docShareWord').textContent = 'Share with ' + (m && m.name ? m.name.split(' ')[0] : 'the colleague');
  }
  if ($('docShare')) $('docShare').addEventListener('change', function () { if (issuing) issuing.shareSet = true; });
  if ($('docMember')) $('docMember').addEventListener('change', function () {
    if (!$('docShareRow') || $('docShareRow').hidden) return;
    var m = memberOf($('docMember').value);
    $('docShareWord').textContent = 'Share with ' + (m && m.name ? m.name.split(' ')[0] : 'the colleague');
  });
  function shutIssue() {
    $('docSheet').hidden = true; issuing = null;
    $('docKind').disabled = false; $('docClient').disabled = false; $('docMember').disabled = false; $('docSupplier').disabled = false;
    $('docSerial').readOnly = false; $('docGo').textContent = 'Issue'; $('docSigned').disabled = false;
  }

  function ticked(id) { return $(id).checked; }
  /* The sheet read and checked once, for Issue and for Preview alike:
     null after naming the first thing missing. */
  function gather(forIssue) {
    if (!issuing) return null;
    var re = issuing.reissue;
    var t = typeById($('docKind').value) || (re ? { id: re.type_id, family: re.family, signed: Boolean(re.signed) } : null);
    if (!t) { msg('docMsg', 'Choose a document type.', 'err'); return; }
    var hr = t.family === 'hr', quote = t.family === 'quote_cover';
    var serial = $('docSerial').value.trim();
    if (quote && !serial) { msg('docMsg', 'Enter the reference from Bukku.', 'err'); $('docSerial').focus(); return; }
    var sup = t.family === 'supplier';
    var client = issuing.client ? issuing.client.id : $('docClient').value;
    var supplier = issuing.supplier ? issuing.supplier.id : $('docSupplier').value;
    if (sup && !supplier) { msg('docMsg', 'Choose a supplier.', 'err'); $('docSupplier').focus(); return; }
    if (!hr && !sup && !client) { msg('docMsg', 'Choose a client.', 'err'); $('docClient').focus(); return; }
    if (hr && !$('docMember').value) { msg('docMsg', 'Choose a colleague.', 'err'); $('docMember').focus(); return; }
    var languages = ['en'];
    if (quote) { if (ticked('docLangZh')) languages.push('zh'); if (ticked('docLangMs')) languages.push('ms'); }
    var body = { en: $('docBodyEn').value.trim() };
    if (languages.indexOf('zh') > -1) body.zh = $('docBodyZh').value.trim();
    if (languages.indexOf('ms') > -1) body.ms = $('docBodyMs').value.trim();
    var title = $('docTitleIn').value.trim(), salutation = $('docSal').value.trim();
    if (!re) {
      /* Whatever still stands in braces is filled from the fields, and on
         Issue a field the words still ask for is required. */
      var vars = selfVars(t), keys = typeFields(t);
      title = LET.fill(title, vars); salutation = LET.fill(salutation, vars);
      Object.keys(body).forEach(function (l) { body[l] = LET.fill(body[l], vars); });
      var left = null;
      if (forIssue) {
        [title, salutation, body.en, body.zh || '', body.ms || ''].join('\n').replace(/\{([^{}\n]+)\}/g, function (m, k) {
          k = fieldKey(k);
          if (!left && keys.indexOf(k) > -1) left = k;
          return m;
        });
      }
      if (left) { msg('docMsg', 'Fill in ' + fieldWord(left) + '.', 'err'); var fe = fieldInput(left); if (fe) fe.focus(); return; }
      /* Nothing is issued with words still in braces: the reference would be
         spent on a letter reading Dear {first name} (DOC-7). Preview draws
         it as it stands. */
      if (forIssue) {
        var still = [['docTitleIn', title, 'title'], ['docSal', salutation, 'salutation'], ['docBodyEn', body.en, 'letter']]
          .filter(function (x) { return /\{[^{}\n]+\}/.test(x[1]); })[0];
        if (still) {
          msg('docMsg', 'Replace ' + still[1].match(/\{[^{}\n]+\}/)[0] + ' in the ' + still[2] + '.', 'err');
          $(still[0]).focus(); return;
        }
      }
      if (keys.length) body.fields = fieldValues();
    }
    if (!body.en) { msg('docMsg', 'Enter the body of the letter.', 'err'); $('docBodyEn').focus(); return; }
    var agreeing = isSca(t) || Boolean(re && re.body && re.body.agreement);
    if (agreeing) {
      var ag = scaGather(forIssue, $('docDate').value || today());
      if (!ag) return;
      body.agreement = ag;
    }
    var recipient = agreeing
      ? { name: body.agreement.part1.legal_name, address: body.agreement.part1.address, attn: body.agreement.part1.contact }
      : hr
      ? { name: (memberOf($('docMember').value) || {}).name || '', role: $('docRole').value.trim(),
          staff_code: (memberOf($('docMember').value) || {}).staff_code || '', ic: $('docIc').value.trim() }
      : { name: $('docTo').value.trim(), address: $('docAddr').value.trim(),
          attn: $('docAttn').value.trim(), attn_role: $('docAttnRole').value.trim() };
    if (!hr && !agreeing && !recipient.name) { msg('docMsg', 'Enter the recipient.', 'err'); $('docTo').focus(); return; }
    var signed = $('docSigned').checked;
    var signatory = $('docSigName').value.trim() ? { name: $('docSigName').value.trim(), designation: $('docSigRole').value.trim() } : null;
    if (signed && !signatory) { msg('docMsg', 'Enter the signatory.', 'err'); $('docSigName').focus(); return; }
    return { re: re, t: t, args: {
      type: t.id, client: hr || sup ? null : client, member: hr ? $('docMember').value : null, supplier: sup ? supplier : null,
      serial: serial || null, issued_at: $('docDate').value || null, title: title,
      salutation: salutation, recipient: recipient, body: body, signatory: signatory, languages: languages,
      signed: signed
    } };
  }
  /* Preview draws the letter from the sheet as it stands, on the same pen
     and letterhead, without issuing it: nothing is written and no number
     is spent, and the reference reads PREVIEW until Issue gives it one
     (the user, 2026-10-01). Every page carries DRAFT (INTERNAL USE ONLY)
     on the diagonal, as a report not yet confirmed does (2026-10-06). It
     opens in a new tab, else downloads. */
  function previewIssue() {
    var g = gather(false);
    if (!g) return;
    msg('docMsg', '');
    var a = g.args, t = g.t;
    var doc = {
      serial: g.re ? g.re.serial : (a.serial || 'PREVIEW'), family: t.family, signed: a.signed, draft: true, kind: t.name || (g.re && g.re.kind) || '',
      closing: t.closing != null ? t.closing : (g.re ? g.re.closing : 'Yours sincerely,'),
      issued_at: a.issued_at || today(), title: a.title, salutation: a.salutation,
      recipient: a.recipient, body: a.body, signatory: a.signatory, languages: a.languages
    };
    var btn = $('docPreview'), tab = window.ADspaceDocs.previewTab();
    btn.disabled = true;
    LET.render(doc).then(function (bytes) {
      btn.disabled = false;
      window.ADspaceDocs.save(new Blob([bytes], { type: 'application/pdf' }), 'Preview ' + LET.fileName(doc), tab);
    }).catch(function (e) {
      btn.disabled = false;
      if (tab && !tab.closed) tab.close();
      msg('docMsg', 'The preview could not be generated: ' + ((e && e.message) || e), 'err');
    });
  }
  function sendIssue() {
    var g = gather(true);
    if (!g) return;
    var re = g.re, args = g.args;
    issuing.idem = issuing.idem || (window.ADspaceDocs && window.ADspaceDocs.idemKey());
    args.idem = issuing.idem;
    var go = $('docGo');
    go.disabled = true; go.textContent = re ? 'Reissuing…' : 'Issuing…';
    var done = issuing.onDone;
    var share = args.member && !$('docShareRow').hidden && $('docShare').checked;
    var shareTo = share ? ((memberOf(args.member) || {}).name || 'the colleague') : '';
    var back = function (r) {
      go.disabled = false; go.textContent = re ? 'Reissue' : 'Issue';
      if (r.error) { msg('docMsg', r.error, 'err'); return; }
      shutIssue();
      var line = r.serial + (re ? ' reissued.' : r.repeat ? ' was already issued.' : ' issued.') + (r.warn ? ' ' + r.warn : '');
      var finish = function (extra, tone) {
        say(line + (extra ? ' ' + extra : ''), tone || (r.warn ? 'warn' : 'ok'));
        if (done) done(r); else load();
      };
      if (!share || !r.id) { finish(); return; }
      db.rpc('document_share', { p_id: r.id, p_on: true }).then(function (s2) {
        var d2 = s2.data || {};
        if (s2.error || d2.error) finish('Not shared. The database refused the request.', 'warn');
        else finish('Shared with ' + shareTo + '.');
      }).catch(function () { finish('Not shared. The database refused the request.', 'warn'); });
    };
    if (re) LET.reissue(re, args, back); else LET.issue(args, back);
  }

  // ---- Document types ----------------------------------------------------------
  /* The kinds of letter Issue offers, added and edited by the team (the user,
     2026-10-06: "go on the Document types page with fields per type"), as My
     Work's templates are: a list in a sheet, and one type in a sheet of its
     own. Documents: Document types, a granted part (an admin's by itself).
     A type is never removed, only no longer offered, because every document
     issued names its type. */
  var PEN = window.ADspaceIcons.glyph('pen');
  var dt = { all: [], editing: null, kinds: {} };
  var DT_SAID = {
    'denied':       'You do not have permission to change document types. Please ask an admin.',
    'bad-name':     'Enter a name of 2 to 80 characters.',
    'taken':        'A document type with this name already exists.',
    'bad-family':   'Choose a group.',
    'family-fixed': 'The group cannot be changed once the type is created.',
    'bad-code':     'Enter a reference code of 1 to 4 capital letters or digits, such as IC.',
    'code-taken':   'Another HR Letter already uses this reference code. Choose another code.',
    'bad-fields':   'Enter field names of up to 40 characters.',
    'too-long':     'The wording is too long. Shorten it, then save again.',
    'not-found':    'This document type no longer exists. Refresh the page.'
  };
  function dtSaid(r) {
    var m = r && r.error && (r.error.message || '');
    if (m && /could not find|does not exist|schema cache/i.test(m)) return 'This feature is not available yet. Please contact an admin.';
    var k = (r && r.data && r.data.error) || m;
    return DT_SAID[k] || k || 'The request failed.';
  }
  /* Every type, offered or not; Issue keeps the offered ones. */
  function readTypes(then) {
    Promise.all([
      /* Every type with its words from the template store (DOCUMENT TYPE
         WORDING ON TEMPLATES, 2026-12-11), as the table's rows read. */
      db.rpc('doc_types_read'),
      /* A type a template now issues (LETTERS ON TEMPLATES, 2026-12-05) is
         that template's, listed in Document templates alone; its row stays
         for the documents issued under it (QR, 2026-12-06). */
      db.rpc('doc_types_on_template').then(function (x) { return x && !x.error && Array.isArray(x.data) ? x.data : []; }).catch(function () { return []; }),
      /* The HR head a type's reference starts with (Settings, Reference prefixes). */
      db.rpc('id_formats_list').then(function (x) { return x && !x.error ? x.data : []; }).catch(function () { return []; })
    ]).then(function (g) {
      var r = g[0];
      state.hrHead = window.ADspaceAdmin.refHeads(g[2]).hr;
      if (r.error) { then(r.error); return; }
      state.allTypes = r.data || [];
      dt.all = state.allTypes.filter(function (t) { return g[1].indexOf(t.id) < 0; });
      state.types = state.allTypes.filter(function (t) { return t.active !== false; });
      then(null);
    }).catch(function (e) { then(e || new Error('read')); });
  }
  /* The whole reference a type's code makes, never the code alone (the
     user, 2026-10-08: "give the full syntax not shortcuts"). */
  function hrRef(code) { return (state.hrHead || '') + '/{Employee ID}/' + code + '{YYMM}'; }
  function showRef() {
    var out = $('dtCodeRef'), v = ($('dtCode').value || '').trim().toUpperCase();
    if (out) out.textContent = 'Reference: ' + hrRef(v || '{code}');
  }
  function typeMeta(t) {
    /* The cover's words are read by every quotation's PDF, never issued. */
    if (t.family === 'quote_cover') return 'First page of every quotation';
    var n = typeFields(t).length;
    return [t.family === 'hr' && t.code ? hrRef(t.code) : '', t.signed === false ? 'Not signed' : 'To be signed',
      n ? n + (n === 1 ? ' field' : ' fields') : ''].filter(Boolean).join(' · ');
  }
  function paintTypes() {
    var box = $('dtList');
    if (!box) return;
    var html = GROUPS.map(function (f) {
      var rows = dt.all.filter(function (t) { return t.family === f; });
      if (!rows.length) return '';
      return '<section class="fsec"><h4 class="fsec-h">' + esc(GROUP_WORD[f]) + '</h4>' + rows.map(function (t) {
        var off = t.active === false;
        return '<div class="dtrow' + (off ? ' is-off' : '') + '">' +
          '<span class="dtrow-name"><span class="dtrow-title"><b>' + esc(t.name) + '</b>' + (off ? '<span class="tone is-off">Inactive</span>' : '') + '</span>' +
          '<small>' + esc(typeMeta(t)) + '</small></span>' +
          /* Edit and Delete in one ⋯ (2026-11-23); the types the portal
             reads by name offer no Delete, so their Edit is the pen alone,
             never a ⋯ of one item (§5 Menus, 8). */
          (BUILT_IN.indexOf(t.id) > -1 ? '<span class="team-act"><button class="iconbtn" data-dtedit="' + esc(t.id) + '" type="button" aria-label="Edit ' + esc(t.name) + '">' + PEN + '</button></span></div>' :
          '<span class="team-act"><button class="kmenu-btn" data-dtmenu="' + esc(t.id) + '" type="button" aria-label="More actions for ' + esc(t.name) + '" aria-expanded="false">' + DOTS + '</button>' +
            '<div class="kmenu" hidden>' + window.ADspaceMenu.items([[], [{ a: 'edit', label: 'Edit' }], [], [], [],
              [{ a: 'delete', label: 'Delete', need: 'register.types:manage' }]], 'data-t') + '</div></span></div>');
      }).join('') + '</section>';
    }).join('');
    if (html) box.innerHTML = html; else UI.emptyLine(box, 'No document types.');
    Array.prototype.forEach.call(box.querySelectorAll('[data-dtedit]'), function (eb) {
      var t = dt.all.filter(function (x) { return x.id === eb.getAttribute('data-dtedit'); })[0];
      if (t) eb.addEventListener('click', function () { openTypeEdit(t, eb); });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-dtmenu]'), function (mb) {
      var t = dt.all.filter(function (x) { return x.id === mb.getAttribute('data-dtmenu'); })[0], m = mb.parentNode.querySelector('.kmenu');
      if (!t) return;
      var shut = function () { m.hidden = true; mb.setAttribute('aria-expanded', 'false'); };
      mb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = m.hidden;
        m.hidden = !open; mb.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(mb, m);
      });
      m.querySelector('[data-t="edit"]').addEventListener('click', function () { shut(); openTypeEdit(t, mb); });
      var del = m.querySelector('[data-t="delete"]');
      if (del) del.addEventListener('click', function () { shut(); deleteType(t, mb); });
    });
  }
  var BUILT_IN = ['quote_cover', 'supplier_letter', 'supplier_sca'];
  /* A type no document was issued under is deleted; one in use is refused,
     and set inactive instead. */
  function deleteType(t, opener) {
    window.ADspaceConfirm.ask({
      title: 'Delete ' + t.name + '?', body: t.name + ' will be deleted. This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true, opener: opener
    }, function () {
      return db.rpc('doc_type_delete', { p_id: t.id }).then(function (r) {
        var d = r.data || {};
        if (r.error) return /function .* does not exist|PGRST202/i.test(r.error.message || '') ? 'This feature is not available yet. Please contact an admin.' : r.error.message;
        if (d.error === 'in-use') return window.ADspaceWords.line.inUse(t.name, [[d.documents, 'document', 'documents']]);
        if (d.error === 'denied') return 'You do not have permission to delete document types. Please ask an admin.';
        if (d.error === 'built-in') return t.name + ' is part of the portal and cannot be deleted. Set it inactive instead.';
        if (d.error === 'not-found') return 'This document type no longer exists.';
        if (d.error) return 'Not deleted. Please try again.';
        dt.all = dt.all.filter(function (x) { return x.id !== t.id; });
        paintTypes();
        msg('dtMsg', 'Deleted.', 'ok');
        return '';
      });
    });
  }
  function openTypes(opener, said) {
    if (!may('register.types', 'work')) return;
    var box = $('dtList');
    msg('dtMsg', said || '', said ? 'ok' : '');
    UI.skeleton(box, 4);
    /* Opened from Settings, Templates alone (2026-10-29, the user: every
       template in one place); the type's own sheet hands back to it. */
    if (opener) dt.opener = opener;
    window.ADspaceSheet.show($('dtSheet'), { opener: dt.opener || null });
    readTypes(function (err) {
      if (err) { UI.failLine(box, 'Document types', (err && err.message) || '', function () { openTypes(opener); }); return; }
      paintTypes();
    });
  }
  /* The wording as it stands in the sheet, every language. */
  function dtTexts() {
    return ['dtTitle', 'dtSal', 'dtClosing', 'dtBodyEn', 'dtBodyZh', 'dtBodyMs'].map(function (id) { return $(id).value; });
  }
  function dtFamily() { return dt.editing ? dt.editing.family : $('dtFamily').value; }
  /* The Fields section follows the wording: a line a field, its kind a
     segment, a choice kept while the sheet is open. */
  function paintTypeFields() {
    var fam = dtFamily(), keys = fieldsIn(fam, dtTexts()), box = $('dtFields');
    $('dtFieldsSec').hidden = !keys.length;
    box.innerHTML = keys.map(function (k, i) {
      var kind = dt.kinds[k] || kindOf(dt.editing, k);
      return '<div class="dtfield"><span class="dtfield-name" id="dtFieldName' + i + '">' + esc(fieldWord(k)) +
        '<code class="dtfield-key">{' + esc(k) + '}</code></span>' +
        '<select class="select select-sm" data-seg data-seg-value data-key="' + esc(k) + '" aria-labelledby="dtFieldName' + i + '">' +
        KINDS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === kind ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select></div>';
    }).join('');
    if (F && F.scan) F.scan(box);
    Array.prototype.forEach.call(box.querySelectorAll('select[data-key]'), function (sel) {
      sel.addEventListener('change', function () { dt.kinds[sel.getAttribute('data-key')] = sel.value; });
    });
  }
  var dtFieldsLater = null;
  function dtWordingTyped() {
    clearTimeout(dtFieldsLater);
    dtFieldsLater = setTimeout(paintTypeFields, 250);
  }
  /* A new type's salutation and closing start as its group writes them, and
     follow the group while nobody has typed over them. */
  var DT_OPEN = { hr: ['Dear {first name},', 'Warm regards,'], client: ['Dear Sir/Madam,', 'Yours sincerely,'], quote_cover: ['Dear Sir/Madam,', 'Yours sincerely,'] };
  function dtGroupShown() {
    var fam = dtFamily();
    $('dtCodeWrap').hidden = fam !== 'hr';
    /* Chinese and Malay are a quotation's, or a type that already holds them. */
    $('dtBodyZhWrap').hidden = fam !== 'quote_cover' && !$('dtBodyZh').value.trim();
    $('dtBodyMsWrap').hidden = fam !== 'quote_cover' && !$('dtBodyMs').value.trim();
  }
  function dtGroupMoved() {
    if (dt.editing) return;
    var fam = $('dtFamily').value;
    var was = Object.keys(DT_OPEN).map(function (k) { return DT_OPEN[k]; });
    if (was.some(function (w) { return w[0] === $('dtSal').value; }) || !$('dtSal').value.trim()) $('dtSal').value = DT_OPEN[fam][0];
    if (was.some(function (w) { return w[1] === $('dtClosing').value; }) || !$('dtClosing').value.trim()) $('dtClosing').value = DT_OPEN[fam][1];
    dtGroupShown();
    paintTypeFields();
  }
  /* The instruction beside Body opens by itself three times, then waits
     behind its mark (DESIGN.md: an instruction). */
  function dtHint(open) {
    var seen = 0;
    try { seen = Number(localStorage.getItem('adspace-hint-doctype-fields') || 0); } catch (e) { seen = 3; }
    var show = open == null ? seen < 3 : open;
    $('dtHintText').hidden = !show;
    $('dtHintBtn').setAttribute('aria-expanded', String(show));
    if (open == null && show) { try { localStorage.setItem('adspace-hint-doctype-fields', String(seen + 1)); } catch (e) {} }
  }
  function openTypeEdit(t, opener) {
    richBodies(['dtBodyEn', 'dtBodyZh', 'dtBodyMs']);
    if (!may('register.types', 'work')) return;
    dt.editing = t || null;
    dt.kinds = {};
    var fam = t ? t.family : 'client';
    $('dtEditHead').textContent = t ? t.name : 'New document type';
    $('dtFamily').value = fam;
    $('dtFamily').disabled = Boolean(t);
    $('dtName').value = t ? t.name : '';
    $('dtCode').value = t ? (t.code || '') : '';
    showRef();
    $('dtSigned').checked = t ? t.signed !== false : true;
    $('dtActive').checked = t ? t.active !== false : true;
    $('dtTitle').value = t ? (t.title || '') : '';
    $('dtSal').value = t ? (t.salutation || '') : DT_OPEN[fam][0];
    $('dtClosing').value = t ? (t.closing || '') : DT_OPEN[fam][1];
    $('dtBodyEn').value = t ? (t.body_en || '') : '';
    $('dtBodyZh').value = t ? (t.body_zh || '') : '';
    $('dtBodyMs').value = t ? (t.body_ms || '') : '';
    $('dtSave').disabled = false; $('dtSave').textContent = 'Save';
    msg('dtEditMsg', '');
    dtGroupShown();
    paintTypeFields();
    dtHint();
    window.ADspaceSheet.show($('dtEditSheet'), { opener: opener || null });
  }
  /* A type opened on its own (a standard document in Settings › Templates
     › Documents) goes back to where it was opened, never to the list of
     types, which nothing else opens since Settings in seven pages (#1770). */
  function shutTypeEdit(said) {
    dt.editing = null;
    var back = dt.back;
    dt.back = null;
    if (back) { window.ADspaceSheet.close(); back(said); return; }
    openTypes(dt.opener, said);
  }
  function saveType() {
    var t = dt.editing, fam = dtFamily(), btn = $('dtSave');
    var name = $('dtName').value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { msg('dtEditMsg', 'Enter a name of 2 to 80 characters.', 'err'); $('dtName').focus(); return; }
    var code = $('dtCode').value.trim().toUpperCase();
    if (fam === 'hr' && !/^[A-Z0-9]{1,4}$/.test(code)) { msg('dtEditMsg', DT_SAID['bad-code'], 'err'); $('dtCode').focus(); return; }
    var fields = {};
    fieldsIn(fam, dtTexts()).forEach(function (k) { fields[k] = dt.kinds[k] || kindOf(t, k); });
    var wantOn = $('dtActive').checked, wasOn = t ? t.active !== false : true;
    btn.disabled = true; btn.textContent = 'Saving…';
    var fail = function (r) { btn.disabled = false; btn.textContent = 'Save'; msg('dtEditMsg', dtSaid(r), 'err'); };
    db.rpc('doc_type_save', {
      p_id: t ? t.id : null, p_family: t ? null : fam, p_name: name, p_code: fam === 'hr' ? code : null,
      p_title: $('dtTitle').value.trim(), p_salutation: $('dtSal').value.trim(), p_closing: $('dtClosing').value.trim(),
      p_body_en: $('dtBodyEn').value.trim(), p_body_zh: $('dtBodyZh').value.trim(), p_body_ms: $('dtBodyMs').value.trim(),
      p_signed: $('dtSigned').checked, p_fields: fields
    }).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) { fail(r); return; }
      var moved = wantOn !== wasOn;
      var next = moved ? db.rpc('doc_type_set_active', { p_id: d.id, p_on: wantOn }) : Promise.resolve({ data: { ok: true } });
      return next.then(function (r2) {
        if (r2.error || (r2.data && r2.data.error)) { fail(r2); return; }
        btn.disabled = false; btn.textContent = 'Save';
        shutTypeEdit(d.unchanged && !moved ? 'No changes.' : 'Saved.');
      });
    }).catch(function (e) { fail({ error: e }); });
  }

  // ---- A serial added by hand ------------------------------------------------
  /* The same sheet adds a row and edits a hand-added one: with a row the
     serial is read only, because a wrong serial is deleted and added again
     so the deletions remember it. */
  var editing = null;   // { d, then }
  /* The recipient a client pick last wrote, so a name somebody typed over
     it is never replaced by the next pick. */
  var addSeed = null;
  function openAdd(d, onChange, opts) {
    opts = opts || {};
    var forSup = opts.supplier || null, forMem = opts.member || null;
    if (!(may('register.documents', 'work') || mayFamily('client', 'work') || mayFamily('supplier', 'work') || mayFamily('hr', 'work'))) return;
    if (!(d && d.id)) d = null;
    editing = d ? { d: d, then: onChange } : (forSup || forMem ? { then: opts.onDone } : null);
    if (!d) sayTo = opts.msg || 'regMsg';
    msg('regAddMsg', '');
    var go = function () {
      fillClients(); fillMembers();
      var sel = $('regAddClient');
      sel.innerHTML = $('docClient').innerHTML;
      /* The colleague an HR row concerns, read the way the register's Team
         column reads it, kept on the list even once they have left. */
      var ms = $('regAddMember'), tm = d && d.family === 'hr' ? teamOf(d) : (forMem ? memberOf(forMem.id) || forMem : null);
      ms.innerHTML = $('docMember').innerHTML;
      if (tm && !ms.querySelector('option[value="' + tm.id + '"]')) {
        ms.add(new Option(F.named(tm.staff_code, tm.name), tm.id));
      }
      ms.value = tm ? tm.id : '';
      /* A supplier's entry names its supplier (2026-10-18), kept on the list
         once inactive. */
      var ss = $('regAddSupplier'), spId = (d && d.supplier_id) || (forSup && forSup.id) || '';
      ss.innerHTML = '<option value="">Choose a supplier</option>' + state.suppliers.filter(function (x) {
        return x.status !== 'inactive' || x.id === spId;
      }).map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(F.named(x.code, x.name || x.code)) + '</option>';
      }).join('');
      if (forSup && !ss.querySelector('option[value="' + forSup.id + '"]')) ss.add(new Option(F.named(forSup.code, forSup.name || forSup.code), forSup.id));
      ss.value = spId;
      Array.prototype.forEach.call($('regAddFam').options, function (o) {
        /* A Quotation Cover is never added (2026-11-26, the user: "remove
           it"): offered only to keep one already filed as a cover. */
        o.hidden = o.value === 'quote_cover' ? !(d && d.family === 'quote_cover') :
          forMem ? o.value !== 'hr' : o.value === 'supplier' ? !mayFamily('supplier', 'work') : Boolean(forSup);
      });
      var rc = (d && d.recipient) || {};
      $('regAddTitle').textContent = d ? 'Edit ' + d.serial : 'Log document';
      $('regAddGo').textContent = d ? 'Save' : 'Add';
      $('regAddSerial').value = d ? d.serial : '';
      $('regAddSerial').readOnly = Boolean(d);
      $('regAddWho').value = d ? (rc.name || '') : '';
      $('regAddNote').value = d ? (d.note || '') : '';
      $('regAddUrl').value = d ? (d.file_url || '') : '';
      $('regAddDate').value = d ? String(d.issued_at || '').slice(0, 10) : today();
      $('regAddFam').value = d ? d.family : forSup ? 'supplier' : forMem ? 'hr' : (may('register.documents', 'work') ? 'other' : 'client');
      sel.value = d ? (d.client_id || '') : '';
      var was = d && clientOf(d.client_id);
      var wsp = supplierOf(spId) || forSup;
      addSeed = was && rc.name === (was.legal_name || was.name) ? rc.name
        : (tm && rc.name === tm.name ? rc.name : (wsp && rc.name === wsp.name ? rc.name : null));
      if (!d && wsp && wsp.name) { $('regAddWho').value = wsp.name; addSeed = wsp.name; }
      if (!d && forMem && tm && tm.name) { $('regAddWho').value = tm.name; addSeed = tm.name; }
      fillKindPick(d ? d.kind : '');
      regAddFit();
      peopleFail('regAddClientWrap', 'regAddClient', go);
      $('regAddSheet').hidden = false;
      cardFocus('regAddSheet');
    };
    if (state.clients.length && !state.peopleErr) go(); else loadPeople(go);
  }
  /* The document types a kind already carries: the seeded types and every
     name its documents were saved under, title-cased and said once, so a
     type is chosen and only a new one is typed (the user, 2026-09-26). */
  function kindsFor(fam) {
    var seen = {}, out = [];
    var add = function (k) {
      k = nameOf(String(k || '').trim());
      if (!k || seen[k.toLowerCase()]) return;
      seen[k.toLowerCase()] = true; out.push(k);
    };
    (state.allTypes || state.types).forEach(function (t) { if (t.family === fam) add(t.name); });
    (state.docs || []).forEach(function (x) { if (x.family === fam) add(x.kind); });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  function kindNow() {
    var v = $('regAddKindPick').value;
    return v === '__new' ? $('regAddKind').value.trim() : v;
  }
  function fillKindPick(keep) {
    var sel = $('regAddKindPick'), list = kindsFor($('regAddFam').value);
    sel.innerHTML = '<option value="">Choose a type</option>' + list.map(function (k) {
      return '<option value="' + esc(k) + '">' + esc(k) + '</option>';
    }).join('') + '<option value="__new">Other (new type)</option>';
    keep = String(keep || '').trim();
    var hit = keep && list.filter(function (k) { return k.toLowerCase() === keep.toLowerCase(); })[0];
    if (hit) { sel.value = hit; $('regAddKind').value = ''; }
    else if (keep) { sel.value = '__new'; $('regAddKind').value = keep; }
    else { sel.value = ''; $('regAddKind').value = ''; }
    $('regAddKindNewRow').hidden = sel.value !== '__new';
  }
  /* An HR letter is addressed to a colleague, never to a client (the user,
     2026-09-26): the kind decides which picker the sheet draws. */
  function regAddFit() {
    var hr = $('regAddFam').value === 'hr', sup = $('regAddFam').value === 'supplier';
    $('regAddClientWrap').hidden = hr || sup;
    $('regAddMemberWrap').hidden = !hr;
    $('regAddSupplierWrap').hidden = !sup;
    $('regAddWho').placeholder = hr ? 'John Doe' : 'COMPANY NAME SDN BHD';
  }
  function shutAdd() { $('regAddSheet').hidden = true; editing = null; }
  function sendAdd() {
    var serial = $('regAddSerial').value.trim(), typed = $('regAddKindPick').value === '__new';
    var kind = nameOf(kindNow());
    if (typed) $('regAddKind').value = kind;
    if (!serial) { msg('regAddMsg', 'Enter the reference.', 'err'); $('regAddSerial').focus(); return; }
    if (!kind) {
      msg('regAddMsg', typed ? 'Enter the new document type.' : 'Choose a document type.', 'err');
      $(typed ? 'regAddKind' : 'regAddKindPick').focus(); return;
    }
    var sup = $('regAddFam').value === 'supplier';
    if (sup && !$('regAddSupplier').value) { msg('regAddMsg', 'Choose a supplier.', 'err'); $('regAddSupplier').focus(); return; }
    var go = $('regAddGo');
    go.disabled = true;
    var hr = $('regAddFam').value === 'hr';
    var fields = {
      serial: serial, family: $('regAddFam').value, kind: kind, issued_at: $('regAddDate').value || null,
      recipient: $('regAddWho').value.trim(),
      client: hr || sup ? null : ($('regAddClient').value || null),
      member: hr ? ($('regAddMember').value || null) : null,
      supplier: sup ? $('regAddSupplier').value : null,
      note: $('regAddNote').value.trim(), file_url: $('regAddUrl').value.trim()
    };
    var was = editing;
    var done = function (err, out) {
      go.disabled = false;
      if (err) { msg('regAddMsg', err, 'err'); return; }
      shutAdd();
      say(out.serial + (was && was.d ? ' saved.' : ' added.'), 'ok');
      if (was && was.then) was.then(); else load();
    };
    if (was && was.d) LET.updateManual(was.d, fields, done); else LET.addManual(fields, done);
  }

  // ---- Void and delete -------------------------------------------------------
  var voiding = null;
  function openVoid(d, onChange) {
    voiding = { d: d, then: onChange };
    $('rvoidWhat').textContent = 'Voiding ' + d.serial + ' marks it as void. ' +
      'The document and its reference are kept, the verify page will show it as Void, and the reference will not be used again.';
    $('rvoidReason').value = '';
    msg('rvoidMsg', '');
    $('rvoidSheet').hidden = false;
    $('rvoidReason').focus();
  }
  /* The one question every Delete asks (2026-10-10): what goes, the
     reference typed back, a reason. */
  function openDelete(d, onChange) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: d.serial + ' will be deleted. ' +
        (d.source === 'portal' ? 'The PDF is generated on Download and is not stored. ' : '') +
        'This cannot be undone.',
      go: 'Delete', tone: 'danger', wait: true,
      fields: [
        { name: 'serial', label: 'Type the reference to confirm', placeholder: d.serial, match: d.serial,
          need: 'Type ' + d.serial + ' to confirm.', mismatch: 'Type ' + d.serial + ' to confirm.' },
        { name: 'why', label: 'Reason', rows: 3, need: 'Enter a reason.' }
      ]
    }, function (v) {
      return new Promise(function (done) {
        LET.remove(d, v.serial, v.why, function (err) {
          if (err) { done(err); return; }
          say(d.serial + ' deleted.', 'ok');
          after({ d: d, then: onChange });
          done('');
        });
      });
    });
  }
  function shutVoid() { voiding = null; $('rvoidSheet').hidden = true; }
  function after(v) { if (v && v.then) v.then(); else load(); }

  function wire() {
    var on = function (id, fn) { var el = $(id); if (el) el.addEventListener('click', fn); };
    on('regCreate', function () {
      var btn = $('regCreate');
      var go = function () {
        window.ADspaceDocTpl.pick({ opener: btn, done: function (line, tone) { say(line, tone); load(); },
          issue: function (type) { openIssue({ type: type }); },
          mayType: function (x) { return mayFamily(x.family, 'work'); } });
      };
      if (window.ADspaceDocTpl) { go(); return; }
      if (window.ADspaceChrome && window.ADspaceChrome.need) window.ADspaceChrome.need(['doctpl']).then(go).catch(function () { say('Templates could not be loaded. Refresh the page.', 'err'); });
    });
    on('regAdd', function () { openAdd(null); });
    on('docClose', shutIssue); on('docCancel', shutIssue); on('docGo', sendIssue); on('docPreview', previewIssue);
    on('regAddClose', shutAdd); on('regAddCancel', shutAdd); on('regAddGo', sendAdd);
    on('rvoidClose', shutVoid); on('rvoidCancel', shutVoid);
    if ($('docKind')) $('docKind').addEventListener('change', seed);
    if ($('docClient')) $('docClient').addEventListener('change', function (e) {
      if (issuing && !issuing.client) issuing.contact = null;
      seed(e); readContact();
    });
    if ($('docMember')) $('docMember').addEventListener('change', seed);
    if ($('docBillTo')) $('docBillTo').addEventListener('change', seed);
    if ($('docSupplier')) $('docSupplier').addEventListener('change', seed);
    if ($('regAddKind')) $('regAddKind').addEventListener('change', function () { this.value = nameOf(this.value); });
    if ($('regAddClient')) $('regAddClient').addEventListener('change', function () {
      var c = clientOf(this.value), who = $('regAddWho');
      if (!c) return;
      if (!who.value.trim() || who.value === addSeed) { who.value = c.legal_name || c.name || ''; addSeed = who.value; }
    });
    /* A colleague's name fills the recipient the way a client's does, and
       never replaces a name somebody typed. */
    if ($('regAddSupplier')) $('regAddSupplier').addEventListener('change', function () {
      var sp = supplierOf(this.value), who = $('regAddWho');
      if (!sp || !sp.name) return;
      if (!who.value.trim() || who.value === addSeed) { who.value = sp.name; addSeed = who.value; }
    });
    if ($('regAddMember')) $('regAddMember').addEventListener('change', function () {
      var m = memberOf(this.value), who = $('regAddWho');
      if (!m) return;
      if (!who.value.trim() || who.value === addSeed) { who.value = m.name || ''; addSeed = who.value; }
    });
    if ($('regAddFam')) $('regAddFam').addEventListener('change', function () {
      fillKindPick(kindNow());
      regAddFit();
    });
    if ($('regAddKindPick')) $('regAddKindPick').addEventListener('change', function () {
      var n = this.value === '__new';
      $('regAddKindNewRow').hidden = !n;
      if (n) $('regAddKind').focus();
    });
    ['docLangZh', 'docLangMs'].forEach(function (id) { if ($(id)) $(id).addEventListener('change', langBodies); });
    /* Document types: the list, one type, the way back to the list. */
    on('dtNew', function () { openTypeEdit(null, this); });
    on('dtCancel', function () { window.ADspaceSheet.close(); });
    on('dtClose', function () { $('dtCancel').click(); });
    on('dtEditCancel', function () { shutTypeEdit(''); });
    on('dtEditClose', function () { $('dtEditCancel').click(); });
    on('dtSave', saveType);
    if ($('dtCode')) $('dtCode').addEventListener('input', showRef);
    on('dtHintBtn', function () { dtHint($('dtHintText').hidden); });
    if ($('dtFamily')) $('dtFamily').addEventListener('change', dtGroupMoved);
    ['dtTitle', 'dtSal', 'dtClosing', 'dtBodyEn', 'dtBodyZh', 'dtBodyMs'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('input', dtWordingTyped);
    });
    on('rvoidGo', function () {
      if (!voiding) return;
      var why = $('rvoidReason').value.trim();
      if (!why) { msg('rvoidMsg', 'Enter a reason.', 'err'); $('rvoidReason').focus(); return; }
      var v = voiding, go = $('rvoidGo');
      go.disabled = true;
      LET.setVoid(v.d, why, function (err) {
        go.disabled = false;
        if (err) { msg('rvoidMsg', err, 'err'); return; }
        shutVoid();
        say(v.d.serial + ' voided.', 'ok');
        after(v);
      });
    });
    /* A click outside the card closes a sheet only while nothing has been
       typed, ticked or picked in it, as js/sheet.js holds for every other
       sheet: a stray click never costs somebody their letter (the user,
       2026-10-01). The close mark, Cancel and Escape still close it. */
    ['docSheet', 'regAddSheet', 'rvoidSheet'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      var touch = function (e) { if (e.isTrusted) el.__touched = true; };
      el.addEventListener('input', touch);
      el.addEventListener('change', touch);
      new MutationObserver(function () { if (el.hidden) el.__touched = false; }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
      el.addEventListener('click', function (e) {
        if (e.target !== this) return;
        if (el.__touched) return;
        if (id === 'docSheet') shutIssue(); else if (id === 'regAddSheet') shutAdd();
        else if (id === 'rvoidSheet') shutVoid();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('docSheet') && !$('docSheet').hidden) shutIssue();
      else if ($('regAddSheet') && !$('regAddSheet').hidden) shutAdd();
      else if ($('rvoidSheet') && !$('rvoidSheet').hidden) shutVoid();
    });
  }
  wire();

  window.ADspaceRegister = { enter: enter, load: load, openIssue: openIssue, create: create,
    openAdd: function (opts) { openAdd(null, null, opts); }, paintFor: paintFor, paintForMember: paintForMember, openTypes: function (opener) { openTypes(opener); },
    /* One document type's own sheet (Settings › Templates › Documents). */
    /* A type turned off or back on from Settings' list, said in the type
       sheet's own words: resolves to a refusal's words, or '' once done. */
    setTypeActive: function (id, on) {
      return Promise.resolve(db.rpc('doc_type_set_active', { p_id: id, p_on: on })).then(function (r) {
        return r.error || (r.data && r.data.error) ? dtSaid(r) : '';
      }).catch(function () { return 'Not saved. Please try again.'; });
    },
    openType: function (id, opener, back) { readTypes(function () { var t = typeById(id) || dt.all.filter(function (x) { return x.id === id; })[0]; if (t) { dt.back = back || null; openTypeEdit(t, opener); } }); } };
})();

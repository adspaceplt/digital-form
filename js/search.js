/* One search across the console (the user, 2026-09-27).
 *
 * A control in the console head opens a panel; ⌘ K opens it from
 * anywhere, and so does "/" when no field has the caret. At a desk the panel
 * drops from the head; on a phone it is the sheet every other form is, from
 * the floor, full height. It opens and shuts through js/sheet.js, so Escape,
 * the focus trap and the hand-back are the ones every sheet has.
 *
 * It asks only the sections the person may read (the page's `may()`), and the
 * database asks again (row level security): a read the policy refuses is a
 * section that drops out of the answer, never one that fails the others, and
 * only when every read fails does the panel say so. A failed read is never
 * drawn as "No matches.".
 *
 * Every read is the table the section already reads, through the one client,
 * with `ilike` over the columns a person would type and at most five rows a
 * section. The newest query wins: an answer to an older one that arrives late
 * is thrown away. A result opens the record's own address, written first, the
 * way the bell opens a task.
 */
(function () {
  var API = window.ADspaceAPI;
  var db = API && API.client;
  var UI = window.ADspaceState;
  var SHEET = window.ADspaceSheet;
  var W = (window.ADspaceWords && window.ADspaceWords.en) || {};
  var bridge = window.ADspaceAdmin || {};
  function $(id) { return document.getElementById(id); }
  var btn = $('searchOpen'), box = $('searchSheet'), field = $('searchQ');
  var list = $('searchList'), say = $('searchSay');
  if (!btn || !box || !field || !list || !say || !db || !SHEET) return;

  var LIMIT = 5, WAIT = 200, MIN = 2;
  var esc = window.ADspaceWords.esc;
  function may(key, level) { return Boolean(bridge.may && bridge.may(key, level || 'view')); }

  /* ---- The query ---------------------------------------------------------
     What PostgREST is sent. A value inside `or()` is double quoted, because a
     comma, a full stop or a bracket (an email, "Doe & Carter (SG)") would
     otherwise be read as the filter's own grammar; the quote and the
     backslash cannot be escaped reliably, and `%` and `*` are wildcards, so
     all four are dropped from what is typed. */
  function clean(q) { return String(q || '').replace(/["\\%*]/g, ' ').replace(/\s+/g, ' ').trim(); }
  /* `_` is ilike's one-character wildcard, so "a_b" found "axb": it is
     escaped as `\_`, and inside `or()`'s double quotes the backslash itself
     is escaped for PostgREST (SHELL-3, 2026-10-22). */
  function like(q) { return '%' + String(q).replace(/_/g, '\\_') + '%'; }
  function any(cols, q) {
    var v = String(q).replace(/_/g, '\\\\_');
    return cols.map(function (c) { return c + '.ilike."%' + v + '%"'; }).join(',');
  }
  /* `#WT01008`, `WT1008` or `1008` is a task's number. */
  function taskNo(q) {
    var m = /^#?(?:wt)?0*(\d{1,9})$/i.exec(q.replace(/\s+/g, ''));
    return m ? Number(m[1]) : null;
  }
  function clientKey(c) { return (c && (c.slug || c.id)) || ''; }
  /* The words around a match in a longer text (a brief, a remark, a call's
     notes), so a row says why it was found. */
  function around(text, q) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), i = t.toLowerCase().indexOf(String(q).toLowerCase());
    if (i < 0) return t.length > 60 ? t.slice(0, 59) + '…' : t;
    var from = Math.max(0, i - 24), to = Math.min(t.length, i + q.length + 36);
    return (from ? '…' : '') + t.slice(from, to) + (to < t.length ? '…' : '');
  }
  function has(text, q) { return String(text || '').toLowerCase().indexOf(String(q).toLowerCase()) > -1; }
  var SUP_STATE = { pending: 'Pending', active: 'Active', inactive: 'Inactive' };
  var HB_CAT = { handbook: 'Employee Handbook', sop: 'SOPs', policy: 'Policies', template: 'Templates and forms', other: 'Other' };
  var REPORT_STATE = { draft: 'Draft', review: 'In review', confirmed: 'Confirmed', published: 'Published' };
  var TOUCH_WORD = { call: 'Call', visit: 'Visit', meeting: 'Meeting', whatsapp: 'WhatsApp', email: 'Email', note: 'Note' };
  /* A section's records are found by their client too (2026-10-14; the
     user: "searching AC182 … only shows me client directory"): the clients
     whose name or code match, read once a query and shared by every
     section (the Clients group's own rows among them, so the table is read
     once a query), join each section's own filter as `client_id.eq` terms.
     A reader the clients table refuses finds by the record's own words. */
  var CL = { q: null, p: null };
  function clientRows(q) {
    if (CL.q !== q) {
      CL = { q: q, p: read(db.from('clients').select('id, slug, name, client_code, stage')
        .or(any(['name', 'client_code'], q)).order('name').limit(10)) };
    }
    return CL.p;
  }
  /* A request's reference (ONE REQUEST REFERENCE, 2026-11-26): typed
     whole (ADP/REQ2611-KMT), without its head (REQ2611-KMT) or by its
     letters (KMT), it finds the client (a details form, a request, a
     feedback answer) or supplier it came from, read once a query and
     shared by both groups; a database without the function finds none. */
  var RQ = { q: null, p: null };
  function refRows(q, kind) {
    if (RQ.q !== q) {
      RQ = { q: q, p: db.rpc('request_ref_find', { p_q: q }).then(function (r) {
        var d = (r && r.data) || {};
        return (r && r.error) || d.error ? [] : (d.rows || []);
      }).catch(function () { return []; }) };
    }
    return RQ.p.then(function (rows) { return { rows: rows.filter(function (x) { return kind.indexOf(x.kind) > -1; }) }; });
  }
  function clientsFor(q) {
    return clientRows(q).then(function (r) { return (r.rows || []).map(function (c) { return c.id; }); });
  }
  function orClient(f, ids) {
    return f + ids.map(function (id) { return ',client_id.eq.' + id; }).join('');
  }
  function dayOf(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? Number(m[3]) + ' ' + MON[Number(m[2]) - 1] + ' ' + m[1] : '';
  }
  /* A task's remarks (2026-10-11): the comment events whose words match,
     read back with every later edit and removal of them, so a remark is
     found by what it says now and a removed one is never found. */
  var REMARK = ['commented', 'comment_edited', 'comment_removed', 'comment_restored'];
  function remarks(q) {
    return read(db.from('ops_task_events').select('id, task_id')
      .in('event_type', ['commented', 'comment_edited']).or(any(['detail->>note'], q))
      .order('created_at', { ascending: false }).limit(20)).then(function (r) {
      if (r.error || !r.rows.length) return r;
      var ids = [];
      r.rows.forEach(function (e) { if (ids.indexOf(e.task_id) < 0) ids.push(e.task_id); });
      return read(db.from('ops_task_events').select('id, task_id, event_type, from_value, detail')
        .in('task_id', ids).in('event_type', REMARK).order('created_at', { ascending: true }).limit(1000)).then(function (h) {
        if (h.error) return h;
        var now = {}, order = [];
        h.rows.forEach(function (e) {
          if (e.event_type === 'commented') { now[e.id] = { task: e.task_id, note: (e.detail || {}).note || '', gone: false }; order.push(e.id); return; }
          var c = now[e.from_value && e.from_value.event_id];
          if (!c) return;
          if (e.event_type === 'comment_edited') c.note = (e.detail || {}).note || c.note;
          else c.gone = e.event_type === 'comment_removed';
        });
        var found = {}, tasks = [];
        order.reverse().forEach(function (k) {
          var c = now[k];
          if (c.gone || !has(c.note, q) || found[c.task]) return;
          found[c.task] = c.note; tasks.push(c.task);
        });
        if (!tasks.length) return { rows: [] };
        return read(db.from('ops_tasks').select('id, task_no, code, title, content_desc, description, scope, client_id, clients(name)')
          .is('archived_at', null).in('id', tasks.slice(0, LIMIT))).then(function (t) {
          if (t.error) return t;
          return { rows: t.rows.map(function (x) { return Object.assign({}, x, { remark: found[x.id] }); }) };
        });
      });
    });
  }
  function stageOf(v) { return (W.stage && W.stage[v]) || ''; }
  var PLATFORM = { xhs: 'rednote', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function hostOf(url) { return String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, ''); }

  /* ---- Opening a result --------------------------------------------------
     The address first, then the section, because every section reads the
     address on entry. A list with no record of its own (the Creators List,
     Documents, Short Links, Services, Team) opens filtered to the row. */
  function go(url, section, filter) {
    history.replaceState(null, '', url);
    /* Filled before the section draws, so the list never paints unfiltered,
       and again after, because entering a section puts its bar back. */
    if (filter) fill(filter[0], filter[1]);
    if (section === 'review' && bridge.restore) bridge.restore();
    else if (bridge.show) bridge.show(section);
    if (filter) fill(filter[0], filter[1]);
  }
  /* The list's own search, so the filter is on the screen and Clear the
     filters takes it off. */
  function fill(id, value) {
    var el = $(id);
    if (!el) return;
    if (el.value !== value) {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var bar = el.closest('.cmdbar');
    if (bar) {
      bar.classList.add('is-searching');
      var mark = bar.querySelector('.cmdbar-search');
      if (mark) mark.setAttribute('aria-expanded', 'true');
    }
  }

  /* ---- The sections ------------------------------------------------------
     In the rail's order (DESIGN.md §7). Each asks whether it may, reads, and
     turns a row into { id, name, code, meta, open }. A read answers
     { rows } or { error }; a section with two reads fails only when both do. */
  function read(builder) {
    return Promise.resolve(builder).then(function (r) {
      return r && r.error ? { error: r.error } : { rows: (r && r.data) || [] };
    }).catch(function (e) { return { error: e || { message: 'Failed' } }; });
  }
  function both(a, b) {
    return Promise.all([a, b]).then(function (r) {
      if (r[0].error && r[1].error) return { error: r[0].error };
      return { rows: (r[0].rows || []).concat(r[1].rows || []) };
    });
  }

  var SOURCES = [
    { key: 'ops', head: 'My Work', can: function () { return may('ops'); },
      /* By number, code, name or brief, then by what a remark says
         (2026-10-11); a task found by its name leads. */
      read: function (q) {
        var n = taskNo(q), f = any(['code', 'title', 'content_desc', 'description'], q);
        if (n != null) f += ',task_no.eq.' + n;
        var direct = read(db.from('ops_tasks').select('id, task_no, code, title, content_desc, description, scope, client_id, clients(name)')
          .is('archived_at', null).or(f).order('task_no', { ascending: false }).limit(LIMIT));
        if (n != null) return direct;
        return Promise.all([direct, remarks(q)]).then(function (r) {
          /* The tasks are the section; a remark only adds to them. */
          if (r[0].error) return { error: r[0].error };
          var seen = {}, out = [];
          (r[0].rows || []).concat(r[1].rows || []).forEach(function (t) {
            if (seen[t.id]) return;
            seen[t.id] = 1; out.push(t);
          });
          return { rows: out.slice(0, LIMIT) };
        });
      },
      row: function (t, q) {
        var named = has(t.title, q) || has(t.content_desc, q) || has(t.code, q) || taskNo(q) != null;
        var why = named ? '' : has(t.description, q) ? 'Brief: ' + around(t.description, q) : t.remark ? 'Remark: ' + around(t.remark, q) : '';
        return {
          id: 'task-' + t.id, name: t.content_desc || t.title,
          code: t.task_no != null ? '#WT' + String(t.task_no).padStart(5, '0') : '',
          meta: why ? [why] : [t.code, (t.clients && t.clients.name) || (t.scope === 'internal' ? 'Internal' : '')],
          open: function () { go('/admin/?s=work&open=' + encodeURIComponent(t.id), 'work'); }
        };
      } },
    { key: 'review', head: 'Content Review', can: function () { return may('review.sets'); },
      read: function (q) {
        return clientsFor(q).then(function (ids) {
          return read(db.from('batches').select('id, title, published, client_id, clients(id, slug, name)')
            .or(orClient(any(['title'], q), ids)).order('created_at', { ascending: false }).limit(LIMIT));
        });
      },
      row: function (s) {
        var c = s.clients || {};
        return {
          id: 'set-' + s.id, name: s.title, code: '',
          meta: [c.name, s.published ? 'Published' : 'Not published'],
          open: function () {
            go('/admin/?s=review&client=' + encodeURIComponent(clientKey(c) || s.client_id) + '&set=' + encodeURIComponent(s.id), 'review');
          }
        };
      } },
    { key: 'scripts', head: 'Video Scripts', can: function () { return may('scripts'); },
      read: function (q) {
        return clientsFor(q).then(function (ids) {
          return read(db.from('video_scripts').select('id, code, title, period, status, client_id, clients(name)')
            .or(orClient(any(['code', 'title'], q), ids)).order('created_at', { ascending: false }).limit(LIMIT));
        });
      },
      row: function (v) {
        var m = /^(\d{4})-(\d{2})/.exec(v.period || '');
        return {
          id: 'script-' + v.id, name: v.title || v.code, code: v.title ? v.code : '',
          meta: [(v.clients && v.clients.name), m ? MON[Number(m[2]) - 1] + ' ' + m[1] : '', v.status === 'shared' ? 'Published' : 'Draft'],
          open: function () { go('/admin/?s=scripts&script=' + encodeURIComponent(v.id), 'scripts'); }
        };
      } },
    /* Reports (2026-10-14): by the client's name or code, a white-label
       brand's name, or the report's title; newest period first. */
    { key: 'reports', head: 'Reports', can: function () { return may('reports'); },
      read: function (q) {
        return clientsFor(q).then(function (ids) {
          return read(db.from('sm_reports').select('id, kind, title, period_start, period_end, status, brand_name, client_id, clients!sm_reports_client_id_fkey(name, client_code)')
            .or(orClient(any(['title', 'brand_name'], q), ids)).order('period_start', { ascending: false }).limit(LIMIT));
        });
      },
      row: function (r) {
        var c = r.clients || {};
        return {
          id: 'report-' + r.id, name: r.brand_name || c.name || '', code: r.brand_name ? '' : c.client_code,
          meta: [(r.kind === 'ads' ? 'Advertising Report' : 'Accounts Report') + ' · ' + dayOf(r.period_start) + ' to ' + dayOf(r.period_end),
            REPORT_STATE[r.status] || ''],
          open: function () { go('/admin/?s=reports&report=' + encodeURIComponent(r.id), 'reports'); }
        };
      } },
    { key: 'clients', head: 'Clients', can: function () { return may('clients'); },
      read: function (q) {
        /* The registered name is a Billing column the table withholds
           (2026-09-28), so a client is found by its name and its code. */
        var direct = clientRows(q).then(function (r) { return r.error ? r : { rows: (r.rows || []).slice(0, LIMIT) }; });
        var none = Promise.resolve({ rows: [] });
        var people = !may('clients.contacts') ? none : read(db.from('client_contacts')
          .select('name, email, phone, client_id, clients!client_contacts_client_id_fkey(id, slug, name, client_code, stage)')
          .is('archived_at', null).or(any(['name', 'email', 'phone'], q)).order('name').limit(LIMIT));
        /* A billing entity by its registered name or registration no.
           (2026-10-29), each client it bills, opening its Billing. A
           database without the function finds none. */
        var ents = !may('clients.billing') ? none : db.rpc('billing_entities_find', { p_q: q }).then(function (r) {
          var rows = [];
          ((r.data && r.data.entities) || []).forEach(function (e) {
            e.brands.forEach(function (b) { rows.push({ id: b.id, slug: b.slug, name: b.name, client_code: b.code, bill: e }); });
          });
          return { rows: rows };
        }).catch(function () { return { rows: [] }; });
        /* Each opens the tab its request is on. */
        var REQ_TAB = { client: 'billing', request: 'services', feedback: 'feedback' };
        var refs = refRows(q, ['client', 'request', 'feedback']).then(function (r) {
          return { rows: r.rows.map(function (x) { return { id: x.id, slug: x.slug, name: x.name, client_code: x.code, req: x.ref, reqTab: REQ_TAB[x.kind] }; }) };
        });
        /* A client found by its name leads; one found through a contact, a
           billing entity or a request's reference follows, once, saying
           which. */
        return Promise.all([direct, people, ents, refs]).then(function (r) {
          /* The clients read failing is said with Try again, never as no
             matches, unless another read found someone (audit 2026-10-30). */
          if (r[0].error && !(r[1].rows || []).length && !(r[2].rows || []).length) return { error: r[0].error };
          var seen = {}, out = [];
          (r[0].rows || []).forEach(function (c) { seen[c.id] = 1; out.push(c); });
          (r[1].rows || []).forEach(function (p) {
            var c = p.clients;
            if (!c || seen[c.id]) return;
            seen[c.id] = 1;
            out.push(Object.assign({}, c, { via: p }));
          });
          (r[2].rows || []).concat(r[3].rows || []).forEach(function (c) {
            if (seen[c.id]) return;
            seen[c.id] = 1;
            out.push(c);
          });
          return { rows: out.slice(0, LIMIT) };
        });
      },
      row: function (c) {
        var via = c.via, bill = c.bill;
        return {
          id: 'client-' + c.id, name: c.name, code: c.client_code, vic: c.id,
          meta: via ? [via.name, via.email || window.ADspaceAPI.phoneWord(via.phone)] : bill ? [bill.legal_name ? 'Billed by ' + bill.legal_name : '', bill.company_no] : c.req ? [c.req] : [stageOf(c.stage)],
          open: function () {
            go('/admin/?client=' + encodeURIComponent(clientKey(c)) + (via ? '&tab=contacts' : bill ? '&tab=billing' : c.req ? '&tab=' + c.reqTab : ''), 'clients');
          }
        };
      } },
    /* What was said on a call or a visit (2026-10-11), under its client:
       its notes, its next action or who it was with. */
    { key: 'calls', glyph: 'clients', head: 'Calls and visits', can: function () { return may('clients.calls'); },
      read: function (q) {
        return read(db.from('client_touches').select('id, kind, happened_at, summary, next_action, contact_name, client_id, clients(id, slug, name, client_code)')
          .is('archived_at', null).or(any(['summary', 'next_action', 'contact_name'], q))
          .order('happened_at', { ascending: false }).limit(LIMIT));
      },
      row: function (tc, q) {
        var c = tc.clients || {};
        var said = has(tc.summary, q) ? tc.summary : has(tc.next_action, q) ? tc.next_action : tc.contact_name;
        return {
          id: 'touch-' + tc.id, name: c.name || '', code: c.client_code,
          meta: [(TOUCH_WORD[tc.kind] || 'Note') + ' · ' + dayOf(tc.happened_at), around(said, q)],
          open: function () { go('/admin/?client=' + encodeURIComponent(clientKey(c)) + '&tab=calls', 'clients'); }
        };
      } },
    { key: 'campaigns', head: 'Creators', can: function () { return may('campaigns.campaigns'); },
      read: function (q) {
        return clientsFor(q).then(function (ids) {
          return read(db.from('campaigns').select('id, title, state, client_id, clients(name)')
            .or(orClient(any(['title'], q), ids)).order('created_at', { ascending: false }).limit(LIMIT));
        });
      },
      row: function (c) {
        return {
          id: 'campaign-' + c.id, name: String(c.title || '').trim() || W.untitled, code: '',
          meta: [(c.clients && c.clients.name), (W.campState && W.campState[c.state])],
          open: function () { go('/admin/?s=campaigns&campaign=' + encodeURIComponent(c.id), 'campaigns'); }
        };
      } },
    { key: 'creators', head: 'Creators List', can: function () { return may('campaigns.creators'); },
      read: function (q) {
        return read(db.from('creators').select('id, name, creator_code, active, creator_profiles(platform)')
          .or(any(['name', 'creator_code'], q)).order('name').limit(LIMIT));
      },
      row: function (k) {
        var plats = [];
        (k.creator_profiles || []).forEach(function (p) {
          var w = PLATFORM[p.platform];
          if (w && plats.indexOf(w) < 0) plats.push(w);
        });
        return {
          id: 'creator-' + k.id, name: k.name, code: k.creator_code || '',
          meta: [k.active === false ? 'Inactive' : '', plats.join(', ')],
          /* The creator's own page (2026-11-10). */
          open: function () { go('/admin/?s=campaigns&tab=roster&creator=' + encodeURIComponent(k.id), 'campaigns'); }
        };
      } },
    /* Suppliers (SHELL-1, 2026-10-22): the table answers no browser, so the
       list is its function's, read once a query and matched on the page by
       name or Supplier ID. */
    { key: 'suppliers', head: 'Suppliers', can: function () { return may('suppliers'); },
      read: function (q) {
        var list = db.rpc('suppliers_list', {}).then(function (r) {
          var d = (r && r.data) || {};
          if ((r && r.error) || d.error) return { error: (r && r.error) || { message: d.error } };
          return { rows: (d.rows || []).filter(function (x) { return has(x.name, q) || has(x.code, q); }) };
        }).catch(function (e) { return { error: e || { message: 'Failed' } }; });
        /* One found by a request's reference follows, once, saying which. */
        return Promise.all([list, refRows(q, ['supplier'])]).then(function (r) {
          if (r[0].error && !r[1].rows.length) return { error: r[0].error };
          var seen = {}, out = [];
          (r[0].rows || []).forEach(function (x) { seen[x.id] = 1; out.push(x); });
          r[1].rows.forEach(function (x) {
            if (seen[x.id]) return;
            seen[x.id] = 1;
            out.push({ id: x.id, name: x.name, code: x.code, req: x.ref });
          });
          return { rows: out.slice(0, LIMIT) };
        });
      },
      row: function (x) {
        return {
          id: 'supplier-' + x.id, name: x.name || x.code, code: x.name ? x.code : '',
          meta: x.req ? [x.req] : [SUP_STATE[x.status] || ''],
          open: function () { go('/admin/?s=suppliers&supplier=' + encodeURIComponent(x.id), 'suppliers'); }
        };
      } },
    { key: 'register', head: 'Documents',
      can: function () { return may('register.documents') || may('register.hr') || may('clients.documents'); },
      read: function (q) {
        var none = Promise.resolve({ error: { message: 'Not read' } });
        var docs = (may('register.documents') || may('register.hr'))
          ? read(db.from('documents').select('id, serial, kind, family, recipient, client_id, created_at, clients(name)')
            .or(any(['serial', 'recipient->>name'], q)).order('created_at', { ascending: false }).limit(LIMIT))
          : none;
        var offers = may('clients.documents')
          ? read(db.from('client_documents').select('id, number, bill_to, client_id, created_at, clients(id, slug, name)')
            .or(any(['number', 'bill_to->>legal_name', 'bill_to->>name'], q)).order('created_at', { ascending: false }).limit(LIMIT))
            .then(function (r) {
              return r.error ? r : { rows: r.rows.map(function (d) { return Object.assign({ offer: true }, d); }) };
            })
          : none;
        return both(docs, offers).then(function (r) {
          if (r.rows) r.rows = r.rows.sort(function (a, b) { return String(b.created_at || '') < String(a.created_at || '') ? -1 : 1; }).slice(0, LIMIT);
          return r;
        });
      },
      row: function (d) {
        if (d.offer) {
          var c = d.clients || {}, to = d.bill_to || {};
          return {
            id: 'offer-' + d.id, name: to.legal_name || to.name || c.name || 'Letter of Offer', code: d.number,
            meta: ['Letter of Offer', c.name],
            open: function () {
              go('/admin/?client=' + encodeURIComponent(clientKey(c) || d.client_id) + '&tab=documents', 'clients');
            }
          };
        }
        var rc = d.recipient || {};
        return {
          id: 'doc-' + d.id, name: rc.name || (d.clients && d.clients.name) || d.kind, code: d.serial,
          meta: [d.family === 'hr' ? 'HR Letter' : d.kind, d.family === 'hr' ? '' : (d.clients && d.clients.name)],
          open: function () { go('/admin/?s=register', 'register', ['regFind', d.serial]); }
        };
      } },
    { key: 'services', head: 'Services', can: function () { return may('services'); },
      read: function (q) {
        return read(db.from('services').select('slug, name, sku, category, active')
          .or(any(['name', 'sku'], q)).order('position').limit(LIMIT));
      },
      row: function (s) {
        return {
          id: 'service-' + s.slug, name: s.name, code: s.sku || '',
          meta: [s.category, s.active === false ? 'Inactive' : ''],
          open: function () { go('/admin/?s=services', 'services', ['svcFind', s.name]); }
        };
      } },
    { key: 'links', head: 'Short Links', can: function () { return may('links'); },
      read: function (q) {
        return read(db.from('links').select('slug, title, target_url, active')
          .ilike('slug', like(q)).order('slug').limit(LIMIT));
      },
      row: function (l) {
        return {
          id: 'link-' + l.slug, name: l.title || l.slug, code: l.title ? l.slug : '',
          meta: [l.active === false ? 'Paused' : '', hostOf(l.target_url)],
          open: function () { go('/admin/?s=links', 'links', ['linkSearch', l.slug]); }
        };
      } },
    { key: 'team', head: 'Team', can: function () { return may('team'); },
      read: function (q) {
        /* A system account is never found as a colleague (2026-12-06). */
        return read(db.from('team_members').select('id, name, staff_code, designation, email, active').not('system', 'is', true)
          .or(any(['name', 'staff_code'], q)).order('name').limit(LIMIT));
      },
      row: function (m) {
        return {
          id: 'member-' + m.id, name: m.name, code: m.staff_code,
          meta: [m.active === false ? 'Inactive' : '', m.designation],
          /* A colleague is a record of their own (SHELL-2, 2026-10-22). */
          open: function () {
            history.replaceState(null, '', '/admin/?s=team&member=' + encodeURIComponent(m.id));
            if (window.ADspaceTeam && window.ADspaceTeam.fromUrl) window.ADspaceTeam.fromUrl();
            go('/admin/?s=team&member=' + encodeURIComponent(m.id), 'team');
            /* Team opens on the tab last used; a colleague is on Members. */
            var tab = document.querySelector('#teamTabs .tab[data-tab="members"]');
            if (tab && !tab.classList.contains('is-on') && !tab.closest('[hidden]')) tab.click();
          }
        };
      } },
    /* Candidates (2026-11-16), Team's Hiring tab: the list is its
       function's (the tables answer no browser), read once a query and
       matched on the page by name or position; a colleague on a candidate
       finds that one alone. */
    { key: 'hiring', glyph: 'team', head: 'Candidates', can: function () { return Boolean(bridge.hiringOk && bridge.hiringOk()); },
      read: function (q) {
        return db.rpc('hiring_list', {}).then(function (r) {
          var d = (r && r.data) || {};
          if ((r && r.error) || d.error) return { error: (r && r.error) || { message: d.error } };
          /* By name, position or the application's reference (ONE REQUEST
             REFERENCE, 2026-11-26). */
          return { rows: (d.rows || []).filter(function (x) { return !x.removed_at && (has(x.name, q) || has(x.position, q) || has(x.request_ref, q)); }).slice(0, LIMIT) };
        }).catch(function (e) { return { error: e || { message: 'Failed' } }; });
      },
      row: function (c) {
        return {
          id: 'candidate-' + c.id, name: c.name, code: '',
          meta: [c.position, c.request_ref],
          open: function () {
            var url = '/admin/?s=team&tab=hiring&candidate=' + encodeURIComponent(c.id);
            history.replaceState(null, '', url);
            go(url, 'team');
            /* Team opens on the tab last used; a candidate is on Hiring. */
            var tab = document.querySelector('#teamTabs .tab[data-tab="hiring"]');
            if (tab && !tab.classList.contains('is-on') && !tab.closest('[hidden]')) tab.click();
            else if (window.ADspaceHiring) window.ADspaceHiring.enter();
          }
        };
      } },
    /* The Handbook (SHELL-1): a file by its title, every colleague reads
       it; an archived one is an admin's and stays out of search. */
    { key: 'handbook', head: 'Handbook', can: function () { return true; },
      read: function (q) {
        return read(db.from('handbook_docs').select('id, title, category')
          .is('archived_at', null).ilike('title', like(q)).order('title').limit(LIMIT));
      },
      row: function (h) {
        return {
          id: 'handbook-' + h.id, name: h.title, code: '',
          meta: [HB_CAT[h.category] || ''],
          open: function () { go('/admin/?s=handbook', 'handbook', ['hbFind', h.title]); }
        };
      } },
    /* Settings (2026-10-27, SET-9): a row by its name or its group's,
       read from the page's own list, so nothing is asked of the database;
       it opens the row's group with its control focused. */
    { key: 'settings', head: 'Settings', local: true, can: function () { return Boolean(bridge.settingsAllowed && bridge.settingsAllowed()); },
      /* The rows are the page's own list, so its script is fetched first
         where this visit has not yet (ON DEMAND, 2026-11-22). */
      read: function (q) {
        return (bridge.needSection ? bridge.needSection('settings') : Promise.resolve()).then(function () {
          var S = window.ADspaceSettings;
          return { rows: (S && S.rows ? S.rows() : []).filter(function (r) { return has(r.name, q) || has(r.groupName, q); }).slice(0, LIMIT) };
        });
      },
      row: function (r) {
        return {
          id: 'setting-' + r.id, name: r.name, code: '',
          meta: [r.groupName],
          open: function () {
            go('/admin/?s=settings&tab=' + encodeURIComponent(r.group), 'settings');
            setTimeout(function () { if (window.ADspaceSettings.focusRow) window.ADspaceSettings.focusRow(r.id); }, 0);
          }
        };
      } }
  ];
  function allowed() { return SOURCES.filter(function (s) { return s.can(); }); }
  /* A row, opened once the section it opens has its scripts: they are
     fetched first where this visit has not yet (ON DEMAND, 2026-11-22), so
     the record, its tab and the list's filter are drawn as before, from
     this sheet and from the Assistant alike; one that cannot be fetched
     opens the section, which says so. */
  var OPENS = { ops: 'work', calls: 'clients', creators: 'campaigns', hiring: 'team' };
  function rowOf(src, x, q) {
    var r = src.row(x, q), open = r.open, sec = OPENS[src.key] || src.key;
    r.open = function () {
      if (!bridge.whenSection) { open(); return; }
      bridge.whenSection(sec, open).catch(function () { open(); });
    };
    return r;
  }
  /* The same search answered as data (the Assistant, 2026-11-19): every
     section the person may read, the reads and rows above, a section that
     fails leaving the rest; each row keeps its `open`. */
  function find(raw) {
    var q = clean(raw);
    if (q.length < MIN) return Promise.resolve({ groups: [], failed: [] });
    return Promise.all(allowed().map(function (s) {
      var p;
      try { p = s.read(q); } catch (e) { p = Promise.resolve({ error: e }); }
      return p.then(function (r) { return { src: s, r: r }; }, function (e) { return { src: s, r: { error: e } }; });
    })).then(function (answers) {
      return {
        failed: answers.filter(function (a) { return a.r.error; }).map(function (a) { return a.src.head; }),
        groups: answers.filter(function (a) { return !a.r.error && (a.r.rows || []).length; }).map(function (a) {
          return { head: a.src.head, rows: (a.r.rows || []).slice(0, LIMIT).map(function (x) { return rowOf(a.src, x, q); }) };
        })
      };
    });
  }

  /* ---- Drawing -----------------------------------------------------------
     The match is marked with weight, never colour. */
  function mark(text, q) {
    var s = String(text == null ? '' : text);
    if (!q) return esc(s);
    var i = s.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(s);
    return esc(s.slice(0, i)) + '<b>' + esc(s.slice(i, i + q.length)) + '</b>' + esc(s.slice(i + q.length));
  }
  var shown = [], active = -1, drawn = '';
  function setActive(i) {
    var rows = list.querySelectorAll('.srow');
    if (!rows.length) { active = -1; field.removeAttribute('aria-activedescendant'); return; }
    active = Math.max(0, Math.min(rows.length - 1, i));
    Array.prototype.forEach.call(rows, function (r, n) {
      r.classList.toggle('is-active', n === active);
      r.setAttribute('aria-selected', String(n === active));
    });
    field.setAttribute('aria-activedescendant', rows[active].id);
    rows[active].scrollIntoView({ block: 'nearest' });
  }
  function status(fn) {
    list.hidden = true; list.innerHTML = '';
    shown = []; active = -1; drawn = '';
    field.removeAttribute('aria-activedescendant');
    field.setAttribute('aria-expanded', 'false');
    say.hidden = false;
    fn(say);
  }
  function quiet() {
    list.hidden = true; list.innerHTML = '';
    say.hidden = true; say.innerHTML = '';
    shown = []; active = -1; drawn = '';
    field.removeAttribute('aria-activedescendant');
    field.setAttribute('aria-expanded', 'false');
  }
  function paint(groups, q) {
    shown = []; drawn = q;
    var html = '';
    groups.forEach(function (g) {
      if (!g.rows.length) return;
      html += '<div class="sgroup" role="group" aria-labelledby="sg-' + g.key + '">' +
        '<h4 class="sgroup-h" id="sg-' + g.key + '">' + (bridge.glyph ? bridge.glyph(g.glyph || g.key) : '') + esc(g.head) + '</h4>';
      g.rows.forEach(function (r) {
        var n = shown.length;
        shown.push(r);
        var meta = (r.meta || []).filter(function (x) { return x != null && String(x).trim(); });
        html += '<button class="srow" type="button" role="option" aria-selected="false" tabindex="-1" id="sr-' + n + '" data-n="' + n + '">' +
          '<span class="srow-name">' + mark(r.name, q) + (r.vic && window.ADspaceAdmin ? window.ADspaceAdmin.vicTag(r.vic, true) : '') + '</span>' +
          (r.code ? '<span class="srow-code">' + mark(r.code, q) + '</span>' : '') +
          (meta.length ? '<span class="srow-meta">' + meta.map(function (m) { return mark(m, q); }).join(' · ') + '</span>' : '') +
          '</button>';
      });
      html += '</div>';
    });
    say.hidden = true; say.innerHTML = '';
    list.innerHTML = html;
    list.hidden = false;
    field.setAttribute('aria-expanded', 'true');
    setActive(0);
  }

  /* ---- Asking ------------------------------------------------------------ */
  var seq = 0, timer = null, last = '';
  function run(raw) {
    var q = clean(raw);
    last = q;
    var my = ++seq;
    if (q.length < MIN) { quiet(); return; }
    var srcs = allowed();
    if (!srcs.length) { status(function (el) { UI.emptyLine(el, 'No matches.'); }); return; }
    /* The answers already drawn stay while the next is read; a first read
       draws the skeleton. */
    if (!shown.length && say.hidden) { UI.skeleton(say, 3); say.hidden = false; }
    box.setAttribute('aria-busy', 'true');
    Promise.all(srcs.map(function (s) {
      var p;
      try { p = s.read(q); } catch (e) { p = Promise.resolve({ error: e }); }
      return p.then(function (r) { return { src: s, r: r }; }, function (e) { return { src: s, r: { error: e } }; });
    })).then(function (answers) {
      /* An answer to an older query is thrown away: the newest one wins. */
      if (my !== seq) return;
      box.removeAttribute('aria-busy');
      var failed = answers.filter(function (a) { return a.r.error; });
      /* Settings is read from the page, never the database: it never hides
         that every read failed, unless it found a row itself. */
      var reads = answers.filter(function (a) { return !a.src.local; });
      var localRows = answers.some(function (a) { return a.src.local && (a.r.rows || []).length; });
      if (reads.length && failed.length === reads.length && !localRows) {
        var why = (failed[0].r.error && failed[0].r.error.message) || '';
        status(function (el) { UI.failLine(el, 'Search', why, function () { run(field.value); }); });
        return;
      }
      var groups = answers.filter(function (a) { return !a.r.error; }).map(function (a) {
        return { key: a.src.key, glyph: a.src.glyph, head: a.src.head,
          rows: (a.r.rows || []).slice(0, LIMIT).map(function (x) { return rowOf(a.src, x, q); }) };
      });
      if (!groups.some(function (g) { return g.rows.length; })) {
        status(function (el) { UI.emptyLine(el, 'No matches.'); });
        return;
      }
      paint(groups, q);
    });
  }
  function later() {
    clearTimeout(timer);
    timer = setTimeout(function () { run(field.value); }, WAIT);
  }

  /* ---- The panel ---------------------------------------------------------- */
  function isOpen() { return SHEET.isOpen(box); }
  function open(from) {
    if (btn.hidden) return;
    if (isOpen()) { field.focus(); field.select(); return; }
    SHEET.show(box, { opener: from || btn, focus: '#searchQ', onClose: function () { btn.setAttribute('aria-expanded', 'false'); } });
    btn.setAttribute('aria-expanded', 'true');
    field.select();
    if (clean(field.value).length >= MIN && clean(field.value) !== last) run(field.value);
  }
  function choose(n) {
    var r = shown[n];
    if (!r) return;
    SHEET.close();
    r.open();
  }

  btn.addEventListener('click', function () { open(btn); });
  $('searchClose').addEventListener('click', function () { SHEET.close(); });
  field.addEventListener('input', function () {
    /* Typing a search is not work to protect: the scrim still closes it. */
    SHEET.clean();
    later();
  });
  field.addEventListener('keydown', function (e) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Home' && shown.length && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && shown.length && e.ctrlKey) { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      /* Enter before the pause is up asks now; while an answer is on its
         way it waits for it. It opens only a row drawn for what is typed. */
      var q = clean(field.value);
      if (q !== last) { clearTimeout(timer); run(field.value); return; }
      if (q === drawn && active > -1) choose(active);
    }
  });
  list.addEventListener('click', function (e) {
    var row = e.target.closest('.srow');
    if (row) choose(Number(row.getAttribute('data-n')));
  });
  list.addEventListener('mousemove', function (e) {
    var row = e.target.closest('.srow');
    if (row && Number(row.getAttribute('data-n')) !== active) setActive(Number(row.getAttribute('data-n')));
  });

  /* ⌘ K (Ctrl + K off a Mac) from anywhere; "/" when the caret is in no field. Neither
     takes over another sheet that is open, which may hold typing. */
  function typing(el) {
    return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }
  document.addEventListener('keydown', function (e) {
    if (e.isComposing || e.defaultPrevented || btn.hidden || document.body.classList.contains('hb-gate')) return;
    var k = String(e.key || '').toLowerCase();
    var chord = k === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
    var slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(document.activeElement);
    if (!chord && !slash) return;
    if (SHEET.isOpen() && !isOpen()) return;
    if (document.querySelector('#askSheet:not([hidden])')) return;
    e.preventDefault();
    var from = document.activeElement;
    open(from && from !== document.body && from !== box && !box.contains(from) ? from : btn);
  });

  /* Drawn once the team row has said who this is, and only where one section
     can be searched. */
  function access() { btn.hidden = !(bridge.me && bridge.me()) || !allowed().length; }
  access();
  window.ADspaceSearch = { access: access, open: function () { open(btn); }, find: find };
})();

/* Supabase access layer. Falls back to demo data when no project is configured. */
(function () {
  const cfg = window.ADSPACE_CONFIG || {};
  const configured = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);

  /* A read whose connection drops before the answer arrives ("Load failed"
     in Safari, "Failed to fetch" elsewhere) is tried once more before it is
     called a failure: a phone resuming the installed app or losing signal
     for a moment drew "Clients could not be loaded" over a list the server
     had already answered (2026-09-28). Only a GET is retried; a write is
     never sent twice. */
  /* ---- Loading, said on the page (the user, 2026-11-10: "it does stay
     there, gray out … we're not sure how long it take to complete, or is it
     really loading?") ----
     Every request the page sends counts here. Once one has been out for
     `showAfter`, a thin line slides under the page's top bar until the last
     answers, so a press that is working says so; the minute's own check
     (`page_pulse`) never shows it. A read (GET) that has not answered in
     `giveUpAfter` is given up, never tried again, so the page says it could
     not load with Try again rather than waiting for ever; a write is never
     cut off (it may have reached the database). */
  /* Read at each use, so a page (or a suite) may set its own. */
  const LOAD_FIRST = { showAfter: 300, slowAfter: 8000, giveUpAfter: 20000 };
  function LOADING() { return Object.assign({}, LOAD_FIRST, (window.ADSPACE_CONFIG || {}).loading || {}); }
  const QUIET = /\/rpc\/(page_pulse|guide_seen_mark)\b/;
  let busyN = 0, barTimer = null, bar = null;
  function barEl() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.className = 'loadbar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Loading');
    bar.innerHTML = '<span></span>';
    return bar;
  }
  /* The line lives inside what it sits under, so anything laid over that
     (a menu, a popover, the finder, a sheet) draws over the line too: under
     the page's own bar across its width (the console's head beside the
     rail, a client page's bar edge to edge); while a sheet is open (the
     Assistant, a form, a question), under that sheet's own head across its
     card, never across the page behind it (the user, 2026-11-13), else along
     the card's top edge inside its corners; a page with neither, at the top
     of the screen. The top sheet is the one drawn last at the highest layer. */
  function seen(el) { return el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'; }
  function barHost() {
    const open = Array.prototype.filter.call(document.querySelectorAll('.sheet:not([hidden])'), seen);
    if (open.length) {
      let top = open[0], z = -1;
      open.forEach(function (s) { const n = parseInt(getComputedStyle(s).zIndex, 10) || 0; if (n >= z) { z = n; top = s; } });
      const card = top.querySelector('.sheet-card') || top;
      const c = card.getBoundingClientRect();
      if (c.width && c.height) {
        const head = card.firstElementChild;
        const h = head && head.getBoundingClientRect();
        const isHead = head && /head|ask-?top|sheet-top/i.test(head.className || '') && h.height && h.height < c.height / 2;
        return { el: isHead ? head : card, edge: !isHead };
      }
    }
    const heads = document.querySelectorAll('.console-head, .topbar');
    for (let i = 0; i < heads.length; i++) {
      const b = heads[i].getBoundingClientRect();
      if (b.width && b.height && b.bottom > 0) return { el: heads[i], edge: false };
    }
    return { el: document.body, edge: false, top: true };
  }
  function placeBar(el) {
    const h = barHost();
    if (el.parentNode !== h.el) {
      if (el.parentNode && el.parentNode.classList) el.parentNode.classList.remove('is-barhost');
      h.el.appendChild(el);
    }
    if (h.el !== document.body && getComputedStyle(h.el).position === 'static') h.el.classList.add('is-barhost');
    el.classList.toggle('is-edge', !!h.edge);
    el.classList.toggle('is-top', !!h.top);
  }
  function loadBegin() {
    busyN++;
    if (bar && bar.classList.contains('is-on')) placeBar(bar);
    if (busyN === 1 && !barTimer) {
      barTimer = setTimeout(function () {
        barTimer = null;
        if (busyN <= 0 || !document.body) return;
        const el = barEl();
        placeBar(el);
        el.classList.add('is-on');
      }, LOADING().showAfter);
    }
  }
  function loadEnd() {
    busyN = Math.max(0, busyN - 1);
    if (busyN) return;
    if (barTimer) { clearTimeout(barTimer); barTimer = null; }
    if (bar) bar.classList.remove('is-on');
  }
  function urlOf(input) { return String((input && input.url) || input || ''); }

  /* The agency's fields in stored words (AGENCY WORDING, 2026-11-30): the
     database keeps {agency}, {agency legal name} and the rest, never the
     values; every read a page makes is filled here from the profile
     (window.ADspaceAgency), the one copy of the list on a page, as
     `agency_field_keys()` holds it in the database. A template's editor
     reads the fields as they stand (RAW_READ). */
  const AGENCY_KEYS = { 'agency': 'trading_name', 'agency legal name': 'legal_name', 'agency registration no': 'reg_no',
    'agency tax no': 'tax_no', 'agency address': 'address', 'agency phone': 'phone', 'agency email': 'email',
    'agency website': 'website', 'agency portal': 'portal_domain', 'agency link domain': 'link_domain',
    'agency short domain': 'short_domain' };
  const AGENCY_FIELD = /\{\s*(agency(?:\s+[a-z]+)*)\s*\}/gi;
  function agencyValue(k) {
    const A = window.ADspaceAgency || {}, key = AGENCY_KEYS[String(k).toLowerCase().replace(/\s+/g, ' ')];
    const v = key ? A[key] : null;
    return v == null || String(v).trim() === '' ? null : String(v);
  }
  function agencyFill(text, json) {
    if (typeof text !== 'string' || text.indexOf('{') < 0) return text;
    return text.replace(AGENCY_FIELD, (all, k) => {
      const v = agencyValue(k);
      return v == null ? all : json ? JSON.stringify(v).slice(1, -1) : v;
    });
  }
  function agencyFillAll(v) {
    if (typeof v === 'string') return agencyFill(v);
    if (Array.isArray(v)) return v.map(agencyFillAll);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = agencyFillAll(v[k]); }); return o; }
    return v;
  }
  /* Raw: the template store, and the email families whose editors showed
     the fields before (release 12); every other editor reads the words as
     it always did, a save keeping their fields (the database's trigger). */
  const RAW_READ = /\/rest\/v1\/(templates\?|rpc\/(templates?_[a-z_]*|doc_templates_list|client_email_templates_list|supplier_email_templates_list|email_templates_list|invoice_email_template_get|invoice_send_template_get|creator_email_templates_get)(\?|$))/;
  function agencyRead(input, r) {
    const url = urlOf(input);
    if (!r || !r.ok || url.indexOf('/rest/v1/') < 0 || RAW_READ.test(url) || [204, 205, 304].indexOf(r.status) >= 0) return r;
    if (!/json/i.test(r.headers.get('content-type') || '')) return r;
    return r.text().then((t) => new Response(t.indexOf('{') < 0 ? t : agencyFill(t, true),
      { status: r.status, statusText: r.statusText, headers: r.headers }));
  }

  /* ---- Read only (VIEW AS, 2026-12-10) ----
     While an admin views the console as a colleague, every request to the
     database carries `x-adspace-read-only`, and the database runs it in a
     read-only transaction (`request_read_only`, PostgREST's pre-request), so
     no table and no function can write, whatever the screen asks. A table
     write, a file write and an edge function that is not a read are
     refused here before they leave, with the same answer. */
  let readOnly = false;
  const READ_FNS = /\/functions\/v1\/(sign-download|media-pass|analytics-read)(\?|$)/;
  function readOnlyRefusal() {
    return Promise.resolve(new Response(JSON.stringify({ code: 'read-only', message: 'read-only', error: 'read-only' }),
      { status: 403, headers: { 'content-type': 'application/json' } }));
  }
  function readOnlyHold(input, init, method) {
    const url = urlOf(input), read = method === 'GET' || method === 'HEAD';
    if (url.indexOf('/rest/v1/') >= 0) {
      if (!read && url.indexOf('/rest/v1/rpc/') < 0) return { refuse: true };
      const h = new Headers((init && init.headers) || (input && input.headers) || undefined);
      h.set('x-adspace-read-only', '1');
      return { init: Object.assign({}, init || {}, { headers: h }) };
    }
    if (url.indexOf('/functions/v1/') >= 0 && !READ_FNS.test(url)) return { refuse: true };
    if (url.indexOf('/storage/v1/') >= 0 && !read && url.indexOf('/storage/v1/object/sign/') < 0) return { refuse: true };
    return { init: init };
  }

  function steadyFetch(input, init) {
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (readOnly) {
      const held = readOnlyHold(input, init, method);
      if (held.refuse) return readOnlyRefusal();
      init = held.init;
    }
    const quiet = QUIET.test(urlOf(input));
    let opts = init;
    let timer = null, gaveUp = false;
    const giveUp = LOADING().giveUpAfter;
    if (method === 'GET' && giveUp > 0 && typeof AbortController === 'function') {
      const ctl = new AbortController();
      const theirs = init && init.signal;
      if (theirs) {
        if (theirs.aborted) ctl.abort();
        else theirs.addEventListener('abort', function () { ctl.abort(); });
      }
      timer = setTimeout(function () { gaveUp = true; ctl.abort(); }, giveUp);
      opts = Object.assign({}, init || {}, { signal: ctl.signal });
    }
    const go = () => fetch(input, opts);
    const run = method !== 'GET' ? go() : go().catch((e) => {
      if (gaveUp) {
        const t = new Error('The connection was lost or is too slow.');
        t.name = 'TimeoutError';
        throw t;
      }
      if (opts && opts.signal && opts.signal.aborted) throw e;
      return new Promise((res) => setTimeout(res, 600)).then(go);
    }).catch((e) => {
      if (gaveUp && e && e.name !== 'TimeoutError') {
        const t = new Error('The connection was lost or is too slow.');
        t.name = 'TimeoutError';
        throw t;
      }
      throw e;
    });
    if (!quiet) loadBegin();
    const done = () => { if (timer) clearTimeout(timer); if (!quiet) loadEnd(); };
    return run.then((r) => agencyRead(input, r)).then((r) => { done(); return r; }, (e) => { done(); throw e; });
  }

  let client = null;
  if (configured && window.supabase) {
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { global: { fetch: steadyFetch } });
    signInFromLink(client);
  }

  /* A sign-in link at the portal's own address (2026-11-18, Resend's check:
     a button pointing at supabase.co reads to an inbox as a link that does
     not match its sender). The emails carry `?token_hash=…&type=email` (or
     `invite`) on the page they open; the page proves it here, takes the
     words out of the address at once, and any read of the session waits
     for the proof, so the page draws signed in from its first gate. A
     link already used or expired, or a session already open, is left as is. */
  function signInFromLink(c) {
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    const hash = q.get('token_hash'), type = q.get('type');
    if (!hash || !/^(email|magiclink|invite|signup)$/.test(type || '')) return;
    q.delete('token_hash'); q.delete('type');
    const rest = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch (e) { /* the proof runs either way */ }
    const getSession = c.auth.getSession.bind(c.auth);
    const proof = getSession().then(function (r) {
      if (!(r.data || {}).session) return c.auth.verifyOtp({ token_hash: hash, type: type === 'magiclink' ? 'email' : type });
    }).then(function () {}, function () {});
    c.auth.getSession = function () { return proof.then(getSession); };
  }

  /* Demo content is for a copy with no database configured, never a
     configured page whose database library failed to load: that page says
     it could not load, and records nothing (audit F5, 2026-10-10). */
  async function getReviewFeed(token, passcode) {
    if (!client && configured) throw new Error('unavailable');
    if (!client) {
      const res = await fetch('/demo/sample.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('Demo content unavailable.');
      return res.json();
    }
    const { data, error } = await client.rpc('get_review_feed', {
      p_token: token,
      p_passcode: passcode || null
    });
    if (error) throw error;
    return data;
  }

  async function submitReview(payload) {
    if (!client && configured) throw new Error('unavailable');
    if (!client) {
      return { ok: true, demo: true };
    }
    const args = {
      p_token: payload.token,
      p_post_id: payload.postId,
      p_decision: payload.decision,
      p_note: payload.note || null,
      p_reviewer: payload.reviewer || null,
      p_passcode: payload.passcode || null
    };
    /* A copy edit rides the request only where the client made one, so an
       ordinary decision is the call it always was. */
    if (payload.caption != null) args.p_caption = payload.caption;
    if (payload.captionZh != null) args.p_caption_zh = payload.captionZh;
    /* The decision is on the version on show (audit F2, 2026-10-10): a post
       changed after the page opened is refused `changed`, and what was
       decided on is kept with the decision. Any refusal is the refusal: it
       is never sent again without the version (2026-10-22, BE-13). */
    /* submit_review is internal since the audit of 2026-11-15: a decision
       with no version is refused `changed`, asking for a refresh. */
    const seen = await client.rpc('submit_review_seen', Object.assign({ p_version: payload.version == null ? null : payload.version }, args));
    if (seen.error) throw seen.error;
    return seen.data;
  }

  /* An edge function call with the reason for a failure read out. On a
     non-2xx reply supabase-js hands back only "Edge Function returned a
     non-2xx status code"; the function's own answer ({ error, detail }) sits
     in the response, so it is read here and put into words once. */
  const FN_WORD = {
    not_signed_in: 'Sign in again.',
    not_admin: 'You do not have permission to do this. Please ask an admin.',
    not_team: 'This email is not on the team list. Sign in with your team email.',
    bad_email: 'Enter a valid email address.',
    not_portal_contact: 'This contact does not have portal access. Enable access first.',
    not_team_member: 'Only a colleague on the team list can be invited.',
    too_many: 'Twenty invitations a day is the limit. Try again tomorrow.'
  };
  function invokeFn(name, body) {
    if (!client) return Promise.resolve({ data: {}, error: { message: 'Not configured' }, why: window.ADspaceWords.line.notYet });
    const words = (b, err) => {
      if (b && (b.detail || b.error)) return b.detail || FN_WORD[b.error] || b.error;
      const m = String((err && err.message) || err || '');
      if (/not found|404|Failed to send|Failed to fetch/i.test(m)) return window.ADspaceWords.line.notYet;
      return m || 'The request failed. Please try again.';
    };
    return client.functions.invoke(name, { body }).then(r => {
      const d = r.data || {};
      if (!r.error && !d.error) return { data: d, error: null, why: '' };
      const out = { data: d, error: r.error || { message: d.error }, why: words(d, r.error) };
      const ctx = r.error && r.error.context;
      if (ctx && typeof ctx.json === 'function') {
        return ctx.json().then(b => { out.data = b || {}; out.why = words(b, r.error); return out; }, () => out);
      }
      return out;
    }, e => ({ data: {}, error: e, why: words(null, e) }));
  }

  /* The columns of `clients` the table answers to the team. The billing
     columns (registered name, registration and tax numbers, billing
     contact, finance email, billing address) are withheld by the database,
     so `select('*')` on clients is refused; they are read through
     `client_billing()`, which answers only the people Clients: Billing
     admits (2026-09-28). */
  const CLIENT_COLS = 'id, name, logo_url, access_token, passcode, active, created_at, drive_folder, ' +
    'handle_ig, handle_fb, handle_tiktok, handle_xhs, stage, industry, industry_id, owner, owner_id, market, sst_applies, ' +
    'website, source, brand_notes, updated_at, phone, social_ig, social_fb, social_tiktok, social_xhs, ' +
    'review_hidden, deal_value, deal_note, commence, slug, stage_since, stage_log, client_code, bill_sgd, sales_by, ' +
    'stage_next, stage_next_on, stage_next_reason, stage_next_note, is_test';
  const BILL_COLS = ['legal_name', 'company_no', 'company_no_old', 'tin', 'sst_no', 'bill_contact_id',
    'bill_contact', 'bill_contact_email', 'bill_contact_phone', 'finance_email', 'billing_address'];
  /* Billing by client id: { id: row }. A row carries `missing`, the
     required fields left blank, even where the values are withheld, so the
     Active gate still names them. A refusal answers {}, never a second
     read of the withheld columns (2026-10-22, BE-13). Never throws. */
  function clientBilling(ids) {
    if (!client) return Promise.resolve({});
    const keyed = (rows) => {
      const out = {};
      (rows || []).forEach((r) => { out[r.id] = r; });
      return out;
    };
    /* Every client is read a thousand at a time in id order, and named ids
       five hundred a request: one unpaged answer stopped at PostgREST's
       1,000 rows and left the rest without billing (audit 2026-11-15). */
    const read = (r) => (r.error && !(r.error.code === 'too-many' && r.data) ? {} : keyed(r.data));
    if (!ids) {
      return readPages(() => client.rpc('client_billing', { p_ids: null }).order('id'))
        .then(read).catch(() => ({}));
    }
    const parts = [];
    for (let i = 0; i < ids.length; i += 500) parts.push(ids.slice(i, i + 500));
    return Promise.all(parts.map((part) => client.rpc('client_billing', { p_ids: part })
      .then(read).catch(() => ({}))))
      .then((all) => Object.assign.apply(null, [{}].concat(all)));
  }
  /* Lays billing onto client rows in place. Only the keys the answer holds
     are written, so a person Billing refuses keeps none. */
  function withBilling(rows) {
    const list = [].concat(rows || []).filter(Boolean);
    if (!list.length) return Promise.resolve(rows);
    const ids = list.length === 1 ? [list[0].id] : null;
    return clientBilling(ids).then((by) => {
      list.forEach((c) => {
        const b = by[c.id];
        if (!b) return;
        Object.keys(b).forEach((k) => { if (k !== 'id') c[k] = b[k]; });
      });
      return rows;
    });
  }

  /* A link from before the short keys (2026-10-01): the long key it carries
     is answered with the key that replaced it, or null. */
  async function movedKey(kind, token) {
    if (!client || !token) return null;
    try {
      const { data, error } = await client.rpc('link_moved', { p_kind: kind, p_token: token });
      return error ? null : (data || null);
    } catch (e) { return null; }
  }

  /* A review or selection link opened by a signed-in contact of its client
     (2026-11-08): the contact's name and the link's access code, so the
     page opens with no code typed and decides under that name. Null with
     no sign-in, for anyone else, or where the function is not there. */
  async function portalPass(kind, token) {
    if (!client || !token) return null;
    try {
      const { data: s } = await client.auth.getSession();
      if (!s || !s.session) return null;
      const { data, error } = await client.rpc('portal_link_pass', { p_kind: kind, p_token: token });
      return error || !data || !data.name ? null : data;
    } catch (e) { return null; }
  }

  /* A sign-in's reference (2026-11-20): the session id's first six, as a
     colleague's Devices block shows it, so a report from a cover can be
     matched to its device. `sessionCode()` reads the session id from the
     access token held in this browser (its `session_id` claim), asking
     nothing of the network; '' signed out. Never the whole token. */
  function sessionShort(id) { return id ? String(id).slice(0, 6) : ''; }
  /* The whole session id, for a page that keeps something for one sign-in
     (the passkey reminder's Not now, 2026-12-02). */
  async function sessionId() {
    if (!client) return '';
    try {
      const { data } = await client.auth.getSession();
      const t = data && data.session && data.session.access_token;
      const part = String(t || '').split('.')[1];
      if (!part) return '';
      const json = atob(part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4));
      return String(JSON.parse(json).session_id || '');
    } catch (e) { return ''; }
  }
  async function sessionCode() { return sessionShort(await sessionId()); }

  /* The key in a client's review link and a campaign's selection link: eight
     characters from the creator code's alphabet in lower case (no 0, 1, i,
     l, o), about 850 billion links, short enough to read aloud (the user,
     2026-10-01). Rejection sampling keeps every character equally likely. */
  const TOKEN_ABC = '23456789abcdefghjkmnpqrstuvwxyz';
  function accessToken() {
    let out = '';
    while (out.length < 8) {
      const a = new Uint8Array(16);
      window.crypto.getRandomValues(a);
      for (let i = 0; i < a.length && out.length < 8; i++) {
        if (a[i] < 248) out += TOKEN_ABC[a[i] % 31];
      }
    }
    return out;
  }

  /* The one reading of a number for a wa.me link (2026-10-09), as the team
     types numbers and as `wa_number` reads them in SQL: a leading 0 is
     Malaysia (6 in front, keeping the 0 as 60), eight digits Singapore (65),
     nine or ten starting 1 a Malaysian mobile without its 0 (60); anything
     else already carries its country code. Digits alone; '' for nothing. */
  function waNumber(raw) {
    const d = String(raw || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.charAt(0) === '0') return '6' + d;
    if (d.length === 8) return '65' + d;
    if ((d.length === 9 || d.length === 10) && d.charAt(0) === '1') return '60' + d;
    return d;
  }
  /* A number as Malaysia and Singapore write it with the country code:
     012-345 6789 → +60 12-345 6789; 0112345 6789 → +60 11-2345 6789;
     60123456789 → +60 12-345 6789; 07-123 4567 → +60 7-123 4567;
     a Singapore eight → +65 8123 4567. Anything else keeps its digits.
     The namecard's, here so the client portal needs no namecard script. */
  function phoneWord(raw) {
    const d = waNumber(raw);
    if (!d) return String(raw == null ? '' : raw).trim();
    let m;
    if ((m = /^60(1[0-9])(\d{3,4})(\d{4})$/.exec(d))) return '+60 ' + m[1] + '-' + m[2] + ' ' + m[3];
    if ((m = /^60([3-9])(\d{3,4})(\d{4})$/.exec(d))) return '+60 ' + m[1] + '-' + m[2] + ' ' + m[3];
    if ((m = /^65(\d{4})(\d{4})$/.exec(d))) return '+65 ' + m[1] + ' ' + m[2];
    return '+' + d;
  }

  /* What an edge function refused, by its own code (2026-10-17): supabase-js
     puts a non-2xx answer in `r.error`, its body unread on
     `r.error.context` (the Response), so a page that looked at `r.data`
     alone showed "Edge Function returned a non-2xx status code". A 200
     answer carries it in `r.data`. '' where none is named. */
  function fnRefusal(r) {
    if (r && r.data && r.data.error) return Promise.resolve(String(r.data.error));
    const ctx = r && r.error && r.error.context;
    if (!ctx || typeof ctx.json !== 'function') return Promise.resolve('');
    return Promise.resolve()
      .then(() => (typeof ctx.clone === 'function' ? ctx.clone() : ctx).json())
      .then((b) => (b && b.error ? String(b.error) : ''))
      .catch(() => '');
  }

  /* The files sign-upload signs (its EXT_TYPE), as a picker's accept: each
     extension and its type, so a phone's library offers them and nothing it
     would refuse (2026-10-17). */
  const UPLOAD_TYPES = {
    video: { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm',
             mkv: 'video/x-matroska', mpg: 'video/mpeg', mpeg: 'video/mpeg' },
    image: { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
             heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' },
    pdf: { pdf: 'application/pdf' },
    zip: { zip: 'application/zip' }
  };
  function uploadAccept(kinds) {
    const out = [];
    kinds.forEach((k) => Object.keys(UPLOAD_TYPES[k] || {}).forEach((e) => {
      [ '.' + e, UPLOAD_TYPES[k][e] ].forEach((x) => { if (out.indexOf(x) < 0) out.push(x); });
    }));
    return out.join(',');
  }

  /* Every row of a read, a thousand at a time: PostgREST answers a thousand
     and no more, and past that rows left the list without a word. `make`
     builds the same query each time (a query is spent once sent), ordered
     to the row so no page repeats or skips one; `cap` stops a runaway read. */
  function readPages(make, cap) {
    let out = [];
    const last = (cap || 50000) - 1000;
    function page(from) {
      return make().range(from, from + 999).then((r) => {
        if (r.error) return r;
        const got = r.data || [];
        out = out.concat(got);
        if (got.length < 1000) return { data: out };
        /* Past the cap the list is cut, and said so: never rows dropped
           without a word (2026-10-22, BE-14). */
        if (from >= last) return { data: out, error: { message: 'too-many', code: 'too-many' } };
        return page(from + 1000);
      });
    }
    return page(0);
  }

  /* A file kept in Supabase Storage, opened in a new tab on a link signed
     for `secs` seconds: the one copy (the Handbook's files, a candidate's CV
     and documents, an HR document's sealed copy). The tab is opened at the
     press, while it still counts as the person's, or a browser blocks a
     window opened after the link comes back; it is sent to the file's own
     origin, never kept as this page's opener, and shut again on a refusal.
     Answers a promise: kept once the tab is on its way, refused otherwise. */
  function openStored(bucket, path, secs) {
    const tab = window.open('', '_blank');
    return Promise.resolve().then(() => {
      if (!client || !path) throw new Error('unread');
      return client.storage.from(bucket).createSignedUrl(path, secs || 60);
    }).then((r) => {
      const url = r && r.data && (r.data.signedUrl || r.data.signedURL);
      if (!r || r.error || !url) throw (r && r.error) || new Error('unread');
      if (tab) { try { tab.opener = null; } catch (e) { /* cross-origin */ } tab.location.href = url; }
      else location.href = url;
    }).catch((e) => {
      if (tab) try { tab.close(); } catch (x) { /* already shut */ }
      throw e;
    });
  }

  /* A file a function answered as bytes (sign-download's trip photos and
     employee record files), named by its own first bytes: supabase-js
     hands over a file only for application/octet-stream or
     application/pdf and turns an image/jpeg answer into text, so the
     function answers octet-stream and the page reads the type here, the
     one copy (2026-11-24: every trip photo read Not available). Answers a
     promise of a Blob typed image/jpeg, image/png or application/pdf, or
     null for anything else. */
  function fileOf(data) {
    if (!data || typeof data.size !== 'number' || !data.size || typeof data.slice !== 'function') return Promise.resolve(null);
    const head = data.slice(0, 8);
    const read = typeof head.arrayBuffer === 'function' ? head.arrayBuffer()
      : new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsArrayBuffer(head); });
    return read.then((buf) => {
      const b = new Uint8Array(buf);
      const type = b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg'
        : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 ? 'image/png'
        : b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 ? 'application/pdf' : '';
      return type ? new Blob([data], { type }) : null;
    }).catch(() => null);
  }

  /* The platforms (PLATFORMS, 2026-12-08; by key, 2026-12-09): Settings'
     one list, read once a visit with the reference lists (`reference_lists`,
     open to a page signed out too), the one copy every page reads.
     `platforms()` answers a promise of the rows (`true` reads again, after
     Settings changed it); `platformKey`, `platformWord`, `platformList` and
     `platformGlyph` read what was last fetched. A value the list does not
     hold (an older row, a typed name) reads as it was written. */
  let platRows = null;
  function platforms(again) {
    if (platRows && !again) return Promise.resolve(platRows);
    if (again) listsRead = null;
    return lists().then((d) => {
      if (!Array.isArray(d.platforms)) throw new Error('platforms');
      platRows = d.platforms;
      return platRows;
    });
  }
  function platformRow(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s || !platRows) return null;
    return platRows.filter((p) => p.key === s)[0] ||
      platRows.filter((p) => String(p.name).toLowerCase() === s ||
        (p.aliases || []).some((a) => String(a).toLowerCase() === s))[0] || null;
  }
  function platformKey(v) { const p = platformRow(v); return p ? p.key : String(v == null ? '' : v).trim(); }
  function platformWord(v, lang) {
    const p = platformRow(v);
    if (!p) return String(v == null ? '' : v);
    return (lang === 'zh' && p.name_zh) || p.name;
  }
  /* The platforms offered: active, of a kind (`social`, `ads`) where one
     is named, in Settings' order; `held` keys stay offered on the record
     that holds them while set inactive. */
  /* The glyph a platform is drawn with (`ADspaceIcons`), by key, name or alias. */
  function platformGlyph(v) { const p = platformRow(v); return p ? (p.glyph || '') : ''; }
  function platformList(kind, held) {
    const keep = [].concat(held || []);
    return (platRows || []).filter((p) => (!kind || p[kind]) && (p.active || keep.indexOf(p.key) > -1));
  }

  /* The reference lists, read once a page (docs/rules/mechanisms.md). */
  let listsRead = null;
  function lists() {
    if (!listsRead) {
      listsRead = Promise.resolve().then(() => {
        if (!client) throw new Error('unread');
        return client.rpc('reference_lists');
      }).then((r) => {
        if (!r || r.error || !r.data || !Array.isArray(r.data.banks)) throw (r && r.error) || new Error('unread');
        const d = r.data;
        d.payout = d.banks.filter((b) => b.word).map((b) => b.word);
        return d;
      }).catch((e) => { listsRead = null; throw e; });
    }
    return listsRead;
  }

  window.ADspaceAPI = {
    lists,
    platforms,
    platformKey,
    platformWord,
    platformList,
    platformGlyph,
    readPages,
    openStored,
    fileOf,
    steadyFetch,
    readOnly: (on) => { if (on !== undefined) readOnly = Boolean(on); return readOnly; },
    agencyFill,
    agencyFillAll,
    agencyRaw: (url) => RAW_READ.test(String(url || '')),
    loading: { begin: loadBegin, end: loadEnd, get slowAfter() { return LOADING().slowAfter; }, get busy() { return busyN; } },
    accessToken,
    fnRefusal,
    uploadAccept,
    waNumber,
    phoneWord,
    movedKey,
    portalPass,
    sessionShort,
    sessionCode,
    sessionId,
    configured,
    client,
    CLIENT_COLS,
    BILL_COLS,
    clientBilling,
    withBilling,
    getReviewFeed,
    submitReview,
    invokeFn
  };
})();

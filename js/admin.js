/*
 * Team admin. Built for people who are not technical:
 * drop files, we work out the placement, you write the caption, you send the link.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var cfg = window.ADSPACE_CONFIG;
  var API = window.ADspaceAPI;
  var MK  = window.ADspaceMockups;
  var db  = API.client;
  var $   = function (id) { return document.getElementById(id); };

  /* The signed out bar is the shared chrome's, which handles its own mark.
     The console rail is this page's, so it asks the chrome to wire that one
     the same way rather than repeating the fallback here. */
  if (window.ADspaceChrome) window.ADspaceChrome.mark('sideLogo', 'sideWordmark');
  /* Installable, and a lost connection answered with a page that says so.
     The worker keeps the stamped files and never the page (see
     /admin/sw.js), so a release still reaches everybody on their next load. */
  try {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(function () {});
      });
    }
  } catch (e) {}
  if (!API.configured || !db) {
    /* A demo whose sample data did not arrive: Unable to load, with the
       way out on the page itself, never the setup note (review 2026-10-29,
       8: a colleague was left with neither sign-in nor Exit demo). */
    if (window.ADspaceDemo && window.ADspaceDemo.failed) {
      var nc = $('notConfigured');
      nc.innerHTML = '<h3>Unable to load</h3><p class="hint">The sample data did not load. Refresh the page, or exit the demo.</p>' +
        '<div class="row acts"><button class="btn btn-sm" type="button" id="demoFailExit">Exit demo</button></div>';
      $('demoFailExit').addEventListener('click', function () { window.ADspaceDemo.leave(); });
    }
    $('notConfigured').hidden = false;
    return;
  }

  /* One dropdown in plain language beats two dropdowns of jargon. */
  var PLACEMENTS = [
    ['instagram:feed',     'Instagram feed post'],
    ['instagram:carousel', 'Instagram carousel'],
    ['instagram:reel',     'Instagram Reels'],
    ['instagram:story',    'Instagram Story'],
    ['facebook:feed',      'Facebook post'],
    ['facebook:multi',     'Facebook multi-photo post'],
    ['facebook:carousel',  'Facebook carousel ad'],
    ['facebook:reel',      'Facebook Reels'],
    ['facebook:story',     'Facebook Story'],
    ['tiktok:reel',        'TikTok video'],
    ['xhs:note',           'rednote post'],
    ['cover:image',        'Cover image']
  ];

  var state = { client: null, batch: null, drafts: [], lastDropCount: 0, uploading: false,
               storageCheck: null, pendingBy: {}, xhrs: [], cancelled: false };

  /* A picked file stays in the browser until Add to set, so closing the tab
     with one waiting, or mid upload, is warned about; switching tabs is not. */
  window.addEventListener('beforeunload', function (e) {
    if (!state.uploading && !hasLocal()) return;
    e.preventDefault();
    e.returnValue = '';
  });

  /* `id` may be a function: the Settings page says an outcome on the row
     that was pressed (2026-10-14), not on a line out of view. */
  function msg(id, text, kind) {
    if (typeof id === 'function') { id(text || '', kind || ''); return; }
    var n = $(id); n.textContent = text || ''; n.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function reviewUrl(c) { return location.origin + '/review/?k=' + c.access_token; }
  /* The review link as it is sent (2026-10-12): a short link on the links
     host, the client's key, and with a set the first eight characters of its
     id, so a chat app's preview names the set and the brand
     (workers/links, review_link_preview). Nothing is stored for it. */
  /* Written as the full link since 2026-10-15 (the user: "full links
     everywhere except namecards"; `shareLinks` off); a set's link opens on
     that set (#s-{first eight of its id}), as the short link did. */
  function shareUrl(c, b) {
    var host = cfg && cfg.linkHost;
    var set = b ? String(b.id).slice(0, 8) : '';
    if (!host || !cfg.shareLinks || !c || !/^[A-Za-z0-9_-]{6,64}$/.test(c.access_token || '')) return reviewUrl(c) + (set ? '#s-' + set : '');
    return 'https://' + host + '/r/' + c.access_token + (set ? '/' + set : '');
  }
  /* The other links a client or a creator is sent, as short links the same
     way (2026-10-13): `s` a client's Video Scripts, `c` a campaign's
     selection, `p` a creator's own page, each the key the long link carries
     (workers/links, share_link_preview); the long link where none can be. */
  /* A record's short link by its kind: `campaign` (creator selection),
     `script` (Video Scripts), `creator` (a creator's page). The letters
     moved on 2026-10-15 (selection /s/, scripts /v/) once the Worker that
     answers them is live (`shareLetters`). */
  function letterOf(kind) {
    var L = cfg && cfg.shareLetters ? { campaign: 's', script: 'v', creator: 'p' } : { campaign: 'c', script: 's', creator: 'p' };
    return L[kind] || '';
  }
  function shortLink(kind, key, long) {
    var host = cfg && cfg.linkHost, letter = letterOf(kind);
    if (!host || !cfg.shareLinks || !letter || !/^[A-Za-z0-9_-]{6,64}$/.test(key || '')) return long;
    return 'https://' + host + '/' + letter + '/' + key;
  }

  /* Records the handful of actions that destroy data or change what a client
     can see. Deliberately fire and forget: a failure to log must never stop
     the action itself, and this is not a click tracker. */
  var actor = '';
  function logAction(action, subject, detail, ref) {
    /* A line about a client names it by its record ({ name, id }): the
       client's id is kept with the line, so its history follows the record
       through a rename (`activity_log.client_id`, 2026-11-27). */
    /* A campaign's or a creator's line names it the same way, by
       { name, campaign } or { name, creator } (`activity_log.campaign_id`,
       `creator_id`). */
    var cid = null, camp = null, cr = null;
    if (subject && typeof subject === 'object') {
      cid = subject.id || null; camp = subject.campaign || null; cr = subject.creator || null;
      subject = subject.name;
    }
    var row = {
      actor: actor || 'unknown',
      action: action,
      subject: subject || null,
      detail: detail || null
    };
    if (cid) row.client_id = cid;
    if (camp) row.campaign_id = camp;
    if (cr) row.creator_id = cr;
    /* The record the line is about, where one is named (a report's id,
       2026-11-03), so that record reads its own lines. */
    if (ref) row.ref = ref;
    db.from('activity_log').insert(row).then(function () {}, function () {});
  }

  /* The activity record stores who by the address they signed in with, which
     is the stable identity: two colleagues can share a display name, nobody
     shares a login, and the nine security definer functions that write the log
     have `auth.jwt() ->> 'email'` and nothing else to hand.

     A person reading the record wants the person, so the address is resolved
     to a name here rather than stored as one. That way every entry ever
     written reads as a name from the moment this ships, with no migration and
     no audit row rewritten, and somebody who changes their name is recognised
     in their old entries too.

     Stood down colleagues are included deliberately: they still wrote what
     they wrote. An address with no team row at all — a legacy entry, a
     colleague whose row was deleted, `unknown` — keeps the address, because
     the point is to say who and not to hide that we cannot. */
  var whoBy = null, whoById = {};
  function loadWho(then) {
    db.from('team_members').select('id, email, name').then(function (r) {
      var by = {}, ids = {};
      (r.data || []).forEach(function (t) {
        var e = String(t.email || '').trim().toLowerCase();
        if (e && t.name) by[e] = t.name;
        if (t.id && t.name) ids[t.id] = t.name;
      });
      whoBy = by; whoById = ids;
      if (then) then();
    }, function () { whoBy = whoBy || {}; if (then) then(); });
  }
  /* Never throws and never blanks a row: a failed read leaves every entry
     reading exactly as it does today. */
  function whoName(email) {
    var e = String(email == null ? '' : email).trim();
    if (!e || !whoBy) return e;
    return whoBy[e.toLowerCase()] || e;
  }
  function whoIs(id, held) { return (id && whoById[id]) || whoName(held); }

  function thisMonth() {
    return ADspaceClock.month(ADspaceClock.today(), { long: true }) + ' Content';
  }

  // ---- Auth ---------------------------------------------------------------
  /* The email carries a link and a code. The link signs in where it is
     opened; the code signs in here, which is what the installed app needs,
     since it cannot take a link from the mail app into its own window. */
  var authEmailSent = '';
  /* The cover's statement (`#authSent`) asks for the email, then says where
     the code went; going back puts the ask back, from the markup. */
  var authAsk = $('authSent').textContent;
  function authStep(code) {
    /* The code step is its own notice: Check your email, the envelope. */
    $('authTitle').textContent = code ? 'Check your email' : 'Sign in';
    $('authCover').setAttribute('data-glyph', code ? 'mail' : 'user');
    $('authEmailStep').hidden = code;
    $('authCodeStep').hidden = !code;
    $('authBack').hidden = !code;
    /* The passkey-first row (js/passkey.js) gives way to the code, and the
       way back from the code is the email step. */
    if ($('authPkStep')) $('authPkStep').hidden = true;
    if (!code) $('authSent').textContent = authAsk;
    if (code) { $('authCode').value = ''; $('authCode').focus(); }
    else $('authEmail').focus();
  }
  $('authSend').addEventListener('click', function () {
    var email = $('authEmail').value.trim();
    if (!email) return;
    var b = $('authSend');
    /* The box takes an email address or the demo's PIN, nothing else
       (2026-10-27, js/demo.js): four to eight digits are asked of the
       database; a right PIN opens the console on sample data, and a wrong one
       is refused in the same words as any other value that is no address,
       so the box never says a PIN exists. */
    var bad = function () { msg('authMsg', 'Enter a valid email address.', 'err'); $('authEmail').focus(); };
    if (/^[0-9]{4,8}$/.test(email) && window.ADspaceDemo && !window.ADspaceDemo.on) {
      b.disabled = true;
      db.rpc('demo_pin_ok', { p_pin: email }).then(function (r) {
        if (r && r.data === true && window.ADspaceDemo.enter()) { location.replace('/admin/'); return; }
        b.disabled = false; bad();
      }).catch(function () { b.disabled = false; msg('authMsg', 'Not signed in. Please try again.', 'err'); });
      return;
    }
    if (!ADspaceWords.emailOk(email)) { bad(); return; }
    b.disabled = true;
    sendCode(email, b);
  });
  function sendCode(email, b) {
    // A fixed URL, not location.href, so it matches the Supabase allow list exactly.
    // Supabase silently falls back to its Site URL for anything not on that list.
    /* The console never makes an account (a colleague is added on the Team
       page), and it never says whether an address has one (the brief of
       2026-09-26): an unknown address moves to the code step like any other,
       so the page cannot be used to learn who is on the team. Only a fault
       worth trying again says so, in our words. */
    var opts = { shouldCreateUser: false, emailRedirectTo: location.origin + '/admin/' };
    var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options(b, opts) : Promise.resolve(opts);
    /* An active colleague added and never invited has no login yet: the
       same function the client portal asks makes it on the way in, for an
       active colleague's address alone (2026-11-11). Whatever it answers, the
       code is asked for, so the page still never says who is on the team. */
    var made = function (o) {
      return ADspaceAPI.invokeFn('portal-login', { email: email }).then(function () { return o; }, function () { return o; });
    };
    go = go.then(made);
    go.then(function (o) { return db.auth.signInWithOtp({ email: email, options: o }); }).then(function (r) {
      b.disabled = false;
      var m = String((r.error && r.error.message) || '');
      if (r.error && /seconds|rate limit|too many/i.test(m)) { msg('authMsg', 'Please wait a minute before asking for another code.', 'err'); return; }
      if (r.error && !/signup|sign up|not allowed|not found|no user|invalid/i.test(m)) { msg('authMsg', 'Not sent. Please try again.', 'err'); return; }
      authEmailSent = email;
      $('authSent').textContent = ADspaceWords.line.codeSent.replace('{email}', email);
      msg('authMsg', '');
      authStep(true);
    }, function () { b.disabled = false; msg('authMsg', 'Not sent. Please try again.', 'err'); });
  }
  $('authEmail').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('authSend').click();
  });
  function authVerify() {
    var code = String($('authCode').value || '').replace(/\D/g, '');
    if ($('authVerify').disabled) return;
    if (code.length < ADspaceOtp.digits()) { msg('authMsg', 'Enter the code from the email.', 'err'); $('authCode').focus(); return; }
    var b = $('authVerify');
    b.disabled = true;
    db.auth.verifyOtp({ email: authEmailSent, token: code, type: 'email' }).then(function (r) {
      b.disabled = false;
      var m = String((r && r.error && r.error.message) || '');
      if (r && r.error && /rate limit|too many/i.test(m)) { msg('authMsg', 'Too many attempts. Please wait a few minutes, then request a new code.', 'err'); return; }
      if (r && r.error) { msg('authMsg', 'The code is incorrect or has expired. Please request a new code.', 'err'); return; }
      ADspaceSignin.signedIn('code');
      msg('authMsg', '');
    }, function () { b.disabled = false; msg('authMsg', 'Not signed in. Please try again.', 'err'); });
  }
  $('authVerify').addEventListener('click', authVerify);
  $('authCode').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); authVerify(); }
  });
  $('authBack').addEventListener('click', function () { msg('authMsg', ''); authStep(false); });

  /* Dark is the console's and this browser's. It starts from the device,
     because a tool the team sits in all day should arrive in the register
     their machine is already in, and a choice made here wins over it for
     ever. The client pages are untouched: they carry no dark at all, which is
     the half of that rule that was ever about a client deciding something in
     a register nobody chose. The head script has already applied the answer
     before first paint; this flips it and writes the choice down. */
  var sysDark = window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function stored() {
    try { return localStorage.getItem('adspace-theme'); } catch (e) { return null; }
  }
  /* The theme is the account menu's Theme (2026-10-10, the user: "enhance
     the light or dark mode"): Auto follows the device, Light and Dark are
     kept in this browser. It was a two-way switch in the bar, where Auto was
     reached only by pressing back to what the device already showed. */
  function themeChoice() {
    var t = stored();
    return t === 'dark' || t === 'light' ? t : 'auto';
  }
  function paintTheme() {
    var pick = $('themePick');
    if (pick && pick.value !== themeChoice()) pick.value = themeChoice();
  }
  function wearTheme(dark) {
    if (dark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    wearToolbar();
    paintTheme();
  }
  /* The browser's toolbar takes the colour of the ground under it: signed
     in, the frame the confidentiality line and the rail sit on (--frame) in
     light, the console's --chrome-solid in dark (2026-11-27, the user); the
     page's own --card on a plain page (the sign-in, a cover, the
     whole-screen Upgrade), read from the tokens so the theme decides the
     value (2026-11-25). The head script in admin/index.html says the same. */
  function wearToolbar() {
    var b = document.body, root = document.documentElement;
    var plain = b ? b.classList.contains('is-plain') || b.classList.contains('is-maint') : root.getAttribute('data-boot') === 'out';
    var tint = getComputedStyle(root).getPropertyValue(plain ? '--card' : root.getAttribute('data-theme') === 'dark' ? '--chrome-solid' : '--frame').trim();
    if (!tint) return;
    Array.prototype.forEach.call(document.querySelectorAll('meta[name="theme-color"]'), function (m) {
      m.removeAttribute('media');
      if (m.getAttribute('content') !== tint) m.setAttribute('content', tint);
    });
  }
  /* Whatever makes the page plain or the console (gate(), Access denied,
     the Upgrade cover), the toolbar follows it, both ways. */
  if (window.MutationObserver && document.body) {
    new MutationObserver(wearToolbar).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    wearToolbar();
  }
  if ($('themePick')) $('themePick').addEventListener('change', function () {
    var v = this.value;
    try {
      if (v === 'auto') localStorage.removeItem('adspace-theme');
      else localStorage.setItem('adspace-theme', v);
    } catch (e) {}
    wearTheme(v === 'dark' || (v === 'auto' && Boolean(sysDark && sysDark.matches)));
  });
  /* The device changing carries the console with it, but only while nobody
     has chosen: a stored answer is a decision and is not overruled by dusk. */
  if (sysDark) {
    var follow = function (e) { if (!stored()) wearTheme(e.matches); };
    if (sysDark.addEventListener) sysDark.addEventListener('change', follow);
    else if (sysDark.addListener) sysDark.addListener(follow);
  }
  paintTheme();

  /* The account control. Who you are, the register you read in and the way
     out are three things touched a few times a year, so they sit behind one
     control at the end of the bar rather than in a block at the foot of the
     sidebar that every screen had to carry. */
  /* The name where we hold one, the address until we do, and the initial for
     the phone, which has the section's name to protect and no room for both. */
  function paintAcct(who) {
    var name = (me && me.name) || '';
    var word = name || String(who || '').split('@')[0] || '';
    var nm = $('acctName'), mk = $('acctMark');
    if (nm) nm.textContent = word;
    if (mk) mk.textContent = (word || '?').charAt(0).toUpperCase();
    var btn = $('acctBtn');
    if (btn) btn.setAttribute('aria-label', word ? 'Account, ' + word : 'Account');
    // The menu's head names you over the address you sign in with.
    var hn = $('acctWhoName');
    if (hn) { hn.textContent = name; hn.hidden = !name; }
  }

  /* At a desk the menu hangs from the control; on a phone it docks at the
     foot of the screen, where the thumb is, as every card a bar control opens
     does (ADspaceMenu.pop). Docked, it is laid from the page itself, so it is
     put back under its control when it shuts. */
  var acctPhone = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  function shutAcct() {
    var menu = $('acctMenu');
    menu.hidden = true;
    $('acctBtn').setAttribute('aria-expanded', 'false');
    if (menu.parentNode !== $('acctWrap')) {
      menu.classList.remove('popcard', 'is-dock', 'is-up');
      $('acctWrap').appendChild(menu);
    }
  }
  $('acctBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var menu = $('acctMenu'), open = menu.hidden;
    if (!open) { shutAcct(); return; }
    menu.hidden = false;
    this.setAttribute('aria-expanded', 'true');
    lastSignIn();
    remindRead();
    if (acctPhone && acctPhone.matches && window.ADspaceMenu) window.ADspaceMenu.pop(this, menu, 'right');
    /* The theme's segment was laid while the menu was hidden. */
    var seg = $('themePick') && $('themePick').__seg;
    if (seg && window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb(seg);
    menu.querySelector('button.kmenu-item:not([hidden])').focus();
  });
  /* The account's sign-in before this one (2026-11-29), read once a
     sign-in, when the menu first opens: a line under the address, none
     where there is none or the read fails. */
  var lastFor = null;
  function lastSignIn() {
    var who = $('whoami').textContent, el = $('acctLast');
    if (!el || lastFor === who) return;
    lastFor = who;
    ADspaceSignin.before().then(function (o) {
      if (lastFor !== who) return;
      var line = o ? ADspaceSignin.line(o) : '';
      el.textContent = line; el.hidden = !line;
    });
  }
  if ($('acctClose')) $('acctClose').addEventListener('click', function () { shutAcct(); $('acctBtn').focus(); });
  // Crossing the phone line with the menu open shuts it rather than leave it laid for the other.
  if (acctPhone && acctPhone.addEventListener) acctPhone.addEventListener('change', function () {
    if (!$('acctMenu').hidden) shutAcct();
  });
  document.addEventListener('click', function (e) {
    if (!$('acctMenu').hidden && !e.target.closest('#acctWrap') && !e.target.closest('#acctMenu')) shutAcct();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('acctMenu').hidden) { shutAcct(); $('acctBtn').focus(); }
  });

  /* My records is the person's own record, so it opens from who they are rather
     than from the rail everybody shares. */
  $('myPerf').addEventListener('click', function () {
    shutAcct();
    showSection('mine');
  });
  /* The person's digital namecard (js/namecard.js). */
  $('myCard').addEventListener('click', function () {
    shutAcct();
    needThen(['namecard'], false, function () { if (window.ADspaceCard) window.ADspaceCard.openMine($('acctBtn')); }).catch(function () {});
  });
  /* Passkeys are the person's own way in, drawn only where this browser can
     use one (js/passkey.js decides). */
  if (window.ADspacePasskey && window.ADspacePasskey.on && $('acctPasskeys')) {
    $('acctPasskeys').hidden = false;
    $('acctPasskeys').addEventListener('click', function () {
      shutAcct();
      window.ADspacePasskey.open($('acctBtn'));
    });
  }
  /* Notifications on this device, for the signed-in colleague's bell. The
     item is a switch with its state at the right edge, and the menu stays
     open while it works, so the new state is the answer. Where the device
     cannot, it says why. */
  var PUSH_WHY = {
    install: 'On iPhone, add the console to the Home Screen, then turn notifications on from there.',
    blocked: 'Notifications are blocked for this site in the browser settings.',
    failed: 'Notifications could not be turned on. Please try again.'
  };
  var pushOn = false;
  function paintPush(s) {
    var P = window.ADspacePush;
    if (!P || !$('acctPush')) return;
    pushOn = !!(s && s.on);
    $('acctPush').hidden = !s || s.why === 'none' || s.why === 'nokey';
    $('acctPushWord').textContent = pushOn ? 'On' : 'Off';
    $('acctPush').setAttribute('aria-checked', String(pushOn));
  }
  function pushSay(text) {
    $('acctPushMsg').textContent = text || '';
    $('acctPushMsg').className = 'msg acct-msg' + (text ? ' warn' : '');
    $('acctPushMsg').hidden = !text;
  }
  function followBell() {
    var P = window.ADspacePush;
    if (!P || !me) return;
    P.setup({ audience: 'team', sw: '/admin/sw.js', scope: '/admin/' }).then(function () {
      return P.state();
    }).then(paintPush).catch(function () {});
  }
  if ($('acctPush')) $('acctPush').addEventListener('click', function (e) {
    e.stopPropagation();
    var P = window.ADspacePush;
    if (!P) return;
    var why = P.why();
    if (why === 'install' || why === 'blocked') { pushSay(PUSH_WHY[why]); return; }
    var btn = $('acctPush');
    btn.disabled = true;
    pushSay('');
    (pushOn ? P.off(false) : P.on(false)).then(function (r) {
      btn.disabled = false;
      if (r && r.ok) { paintPush({ on: !pushOn, why: '' }); btn.focus(); return; }
      var err = r && r.error;
      if (err === 'dismissed') return;
      pushSay(PUSH_WHY[err] || PUSH_WHY.failed);
    });
  });

  /* Email reminders (TEAM EMAIL REMINDERS, 2026-12-05): the colleague's
     own choice, read each time the menu opens and kept at its change; the
     row stays hidden where the database cannot answer. */
  function remindSay(text) {
    var m = $('acctRemindMsg');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'msg acct-msg' + (text ? ' err' : '');
    m.hidden = !text;
  }
  function remindPaint(d) {
    var row = $('acctRemind'), pick = $('acctRemindPick');
    if (!row || !pick) return;
    if (!d || d.error || !d.mode) { row.hidden = true; return; }
    if (!pick.options.length) {
      pick.innerHTML = window.ADspaceWords.line.mailRemind.map(function (c) {
        return '<option value="' + c[0] + '">' + esc(c[1]) + '</option>';
      }).join('');
    }
    pick.value = d.mode;
    row.hidden = false;
  }
  function remindRead() {
    if (!$('acctRemind') || !me) return;
    Promise.resolve().then(function () { return db.rpc('team_mail_pref'); })
      .then(function (r) { remindPaint(r.error ? null : r.data); })
      .catch(function () { remindPaint(null); });
  }
  if ($('acctRemindPick')) $('acctRemindPick').addEventListener('change', function () {
    var pick = this, was = pick.getAttribute('data-was') || '';
    pick.disabled = true;
    remindSay('');
    Promise.resolve().then(function () { return db.rpc('team_mail_pref_set', { p_mode: pick.value }); }).then(function (r) {
      pick.disabled = false;
      if (r.error || !r.data || r.data.error) {
        if (was) pick.value = was;
        remindSay(window.ADspaceWords.en.notSaved);
        return;
      }
      remindPaint(r.data);
      pick.setAttribute('data-was', r.data.mode);
    }).catch(function () {
      pick.disabled = false;
      if (was) pick.value = was;
      remindSay(window.ADspaceWords.en.notSaved);
    });
  });

  /* ===== Upgrade mode (js/maintenance.js, 2026-10-03). An admin switches
     every portal page to one cover, Upgrade in progress, now or from a set
     moment in Malaysia time, until switched off or an end set with it
     passes. The admin keeps working under a banner; anybody else signed in
     here meets the cover, with a way to sign out. Turning it off never
     asks: it is the way back. */
  var upgrade = { on: false, set: false };
  var upgradeTimer = null;
  function isAdminMe() { return Boolean(me && (me.is_admin || me.role === 'admin')); }
  /* A refusal is said where it can be read: under the switch while the
     account menu is open, else on the banner's line. */
  function upgradeSay(text) {
    /* Said on the Settings page, where the switch is (2026-10-10), and on
       the upgrade bar anywhere else. */
    if (window.ADspaceSettings) window.ADspaceSettings.say(text || '', text ? 'err' : '');
    var bar = $('upgradeBar');
    if (!text) { bar.classList.remove('is-err'); return; }
    if (section === 'settings') return;
    bar.hidden = false;
    bar.classList.add('is-err');
    $('upgradeWord').textContent = text;
    $('upgradeOff').hidden = true;
  }
  function paintUpgrade(d) {
    var M = window.ADspaceMaintenance;
    upgrade = d || { on: false, set: false };
    var admin = may('team.upgrade', 'work');
    /* Upgrade mode, Announcements, Notices and WhatsApp's templates are on
       the Settings page (2026-10-10), which repaints its switch from here. */
    if (section === 'settings' && window.ADspaceSettings) window.ADspaceSettings.paint();
    var bar = $('upgradeBar');
    if (bar) {
      bar.classList.remove('is-err');
      $('upgradeOff').hidden = false;
      bar.hidden = !(admin && upgrade.set);
      /* The console's own row of Page availability (2026-10-29). */
      var word = upgrade.kind === 'paused' ? 'Temporarily unavailable' : 'Upgrade in progress';
      var w = !M ? '' : upgrade.on
        ? 'Console: ' + word + (upgrade.ends_at ? ' until ' + M.due(upgrade.ends_at) : '') + '. Everyone but admins sees the notice page.'
        : 'Console: ' + word + ' from ' + M.due(upgrade.starts_at) + (upgrade.ends_at ? ' to ' + M.due(upgrade.ends_at) : '') + '.';
      $('upgradeWord').textContent = w;
    }
    if (M && upgrade.on && !admin && me) {
      M.cover({ kind: upgrade.kind, note: upgrade.note, note_zh: upgrade.note_zh, ends_at: upgrade.ends_at, out: function () { $('signOut').click(); } });
    } else if (document.getElementById('maintCover') && !upgrade.on) {
      location.reload();
      return;
    }
    if (upgradeTimer) { clearTimeout(upgradeTimer); upgradeTimer = null; }
    if (M) upgradeTimer = M.watch(upgrade, readUpgrade);
  }
  /* Asked again every minute while on screen and on every return
     (2026-10-04); a read that fails changes nothing. */
  function readUpgrade() {
    var M = window.ADspaceMaintenance;
    if (!M || !me) return;
    M.ask(true).then(function (d) { if (d) paintUpgrade(d); });
  }
  if (window.ADspaceMaintenance && window.ADspaceMaintenance.often) {
    window.ADspaceMaintenance.often('maintenance',
      function (d) { if (meLoaded && me && d) paintUpgrade(d); },
      function () { if (meLoaded) readUpgrade(); });
  }
  /* Turn off on the bar ends the console's cover alone (Page availability,
     2026-10-29); the other pages are Settings' Page availability. */
  function setUpgrade(args, done) {
    db.rpc('page_set', args).then(function (r) {
      var d = r.data || {};
      if (r.error || d.error) {
        done(r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
                     : d.error === 'bad-window' ? window.ADspaceWords.line.badWindow
                     : d.error === 'denied' ? 'You do not have permission to change page availability. Please ask an admin.' : 'Not saved. The database refused the request.');
        return;
      }
      done('');
      readUpgrade();
      if (window.ADspaceSettings && window.ADspaceSettings.pagesChanged) window.ADspaceSettings.pagesChanged(d.pages);
    }).catch(function () { done('Not saved. The connection was lost. Please try again.'); });
  }
  function upgradeOff(btn) {
    if (btn) btn.disabled = true;
    setUpgrade({ p_pages: ['admin'], p_kind: 'none' }, function (err) {
      if (btn) btn.disabled = false;
      upgradeSay(err);
    });
  }
  function myDay(d) { return ADspaceClock.day(d); }
  function myMoment(day, time, fallback) { return day ? day + 'T' + (time || fallback) + ':00' + window.ADspaceClock.SUFFIX : null; }
  /* The window as typed: a time with no date is today's (it was dropped, so
     "10:00 pm" alone put the cover up at once), an empty start is now, and
     an empty end waits to be turned off. */
  function upgradeWindow(v) {
    var today = myDay(new Date());
    var starts = myMoment(v.sday || (v.stime ? today : ''), v.stime, '00:00');
    var ends = myMoment(v.eday || (v.etime ? today : ''), v.etime, '23:59');
    var bad = ends && (new Date(ends) <= new Date(starts || Date.now()) || new Date(ends) <= new Date());
    return { starts: starts, ends: ends, bad: bad ? window.ADspaceWords.line.badWindow : '' };
  }
  if ($('upgradeOff')) $('upgradeOff').addEventListener('click', function () { upgradeOff(this); });
  /* The media pass and what this browser kept of the colleague's work
     (the notes for Write with AI, the inputs asked up front and the
     uploaded drafts) go with the session (second audit, item 7), whichever
     way it ends: the account menu's Sign out, the Access denied cover's,
     or a session lost while the console was open (security audit
     2026-11-09). */
  function forgetLocal() {
    if (window.ADspaceMedia && window.ADspaceMedia.forget) window.ADspaceMedia.forget();
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (/^adspace-[a-z]+-(notes|inputs):|^adspace_drafts_/.test(k)) localStorage.removeItem(k);
      });
    } catch (e) { /* private mode */ }
    /* What this tab kept for the colleague signing out: the Assistant's
       conversation and a phone sheet's unsent typing, never handed to
       whoever signs in next in the same tab. */
    try {
      Object.keys(sessionStorage).forEach(function (k) {
        if (/^adspace-(agent|draft):/.test(k)) sessionStorage.removeItem(k);
      });
    } catch (e) { /* private mode */ }
    /* A PDF kept by an earlier visit is let go even where this visit never
       fetched js/documents.js. */
    return need(['documents']).then(function () {
      var D = window.ADspaceDocs; return D && D.forgetFiles ? D.forgetFiles() : null;
    }).catch(function () {});
  }
  /* Signing out ends a performance unlock at once rather than leaving it to
     run out on a machine somebody else may sit at next. */
  /* Sign out ends this device's session alone (the user, 2026-12-01: a
     colleague's other phones and computers stay signed in); signing a
     colleague out everywhere is Team's Signed-in devices. */
  $('signOut').addEventListener('click', function () {
    /* This device stops hearing about this colleague's work before the
       session goes: whoever signs in next is not told about it. Waited on
       for at most a second and a half, so a slow network never holds the
       way out. */
    var quiet = function (then) {
      var P = window.ADspacePush;
      if (!P || !pushOn) { then(); return; }
      var done = false, once = function () { if (!done) { done = true; then(); } };
      P.off(true).then(once, once);
      setTimeout(once, 1500);
    };
    var out = function () { quiet(function () { forgetLocal().then(function () { return db.auth.signOut({ scope: 'local' }); }).then(function () { location.reload(); }); }); };
    if (window.ADspacePerf && window.ADspacePerf.lock) window.ADspacePerf.lock(out); else out();
  });
  $('noTeamRetry').addEventListener('click', function () { location.reload(); });
  $('noTeamOut').addEventListener('click', function () {
    var go = function () { location.reload(); };
    forgetLocal().then(function () { return db.auth.signOut({ scope: 'local' }); }).then(go, go);
  });
  db.auth.getSession().then(function (r) { gate(r.data.session); });
  /* A proof of who you are (a passkey on My records) runs a sign-in, and
     the library announces the session it makes before the page can check
     whose it is. While one runs the console holds its auth events, and it
     reads the session again once the proof has finished (`hold`). */
  var held = false;
  db.auth.onAuthStateChange(function (_e, session) { if (!held) gate(session); });
  function hold(on) {
    held = Boolean(on);
    if (!held) db.auth.getSession().then(function (r) { gate(r.data.session); });
  }

  /* Supabase refreshes the token when you come back to the tab, which fires an
     auth event. Only the first one should decide what is on screen, otherwise
     switching tabs throws away whatever you were in the middle of. */
  var entered = false;

  function whoOf(session) {
    var u = session && session.user;
    return u ? String(u.id || u.email || '').toLowerCase() : '';
  }
  /* ONE PERSON PER CONSOLE. The access map, the lists and every section's
     cache were read for the person who entered; a session that turns into
     somebody else's (a sign-in in another tab, or any sign-in over this one)
     must never keep them. The console starts again from the top as that
     person, after a moment in which a proof that is putting the right
     session back can finish (2026-09-27: a passkey unlock left the menus of
     one account over the data of another). */
  var enteredAs = '';
  function gate(session) {
    var inApp = Boolean(session);
    if (inApp && enteredAs && whoOf(session) !== enteredAs) {
      setTimeout(function () {
        db.auth.getSession().then(function (r) {
          if (whoOf(r.data.session) !== enteredAs) location.reload();
        });
      }, 1500);
      return;
    }
    // Signed out is a plain page, white to the edges. Signed in is the console,
    // which brings its own chrome and does not want the page header as well.
    /* SIGNED IN IS NOT THE SAME AS ALLOWED IN, and the in-between is still
       the console's own shell. Nothing about what this person may open is
       drawn before the database has said it — the nav's names and the bar's
       controls are blank and the body is a skeleton — but the shell, the rail
       and the bar are the console's, because what used to stand here was the
       shared page bar over an empty page, which is the composition the
       client-facing pages use, and a refresh read for a second or two as
       somebody else's portal. */
    document.body.classList.toggle('is-plain', !inApp);
    document.documentElement.removeAttribute('data-boot');
    $('topbar').hidden = inApp;
    $('publicShell').hidden = inApp;
    $('console').classList.toggle('is-booting', inApp && !meLoaded);
    if (inApp && !meLoaded && window.ADspaceState && ADspaceState.stillLoading) ADspaceState.stillLoading(document.querySelector('#consoleBoot .skel'));
    $('console').hidden = !inApp;
    $('authPanel').hidden = inApp;
    $('acctWrap').hidden = !inApp;
    if (!inApp) shutAcct();
    $('whoami').textContent = inApp ? session.user.email : '';
    if (!inApp) {
      lastFor = null; $('acctLast').hidden = true;
      ADspaceSignin.lastUsed({ email: $('authSend'), passkey: $('authPasskey') });
      if (window.ADspacePasskey && window.ADspacePasskey.first) window.ADspacePasskey.first();
    }
    /* Who you are, in words. There is no profile picture by decision, so the
       control names the person: a screenshot of any screen then says whose
       account it was taken from, which a monogram of an email address did
       not. The team row arrives after this, so the address stands in until
       it does (see nameAcct below) and the name replaces it. */
    paintAcct(inApp ? (session.user.email || '') : '');
    actor = inApp ? session.user.email : '';

    if (!inApp) {
      if (entered) forgetLocal();
      entered = false;
      enteredAs = '';
      meLoaded = false;
      $('noTeamShell').hidden = true;
      $('clientsView').hidden = true;
      $('workspace').hidden = true;
      return;
    }
    /* Sent here by a gated page (js/gate.js, /admin/?next=): once signed in,
       the person goes back to it, once, after this sign-in's note. */
    var back = window.ADspaceGate && !entered ? window.ADspaceGate.take() : null;
    if (back) {
      entered = true;
      setTimeout(function () {
        var n = window.ADspaceSignin && ADspaceSignin.noting && ADspaceSignin.noting();
        var go = function () { location.replace(back); };
        Promise.race([n || Promise.resolve(), new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go);
      }, 0);
      return;
    }
    // Already decided: a token refresh must not blank the console.
    if (meLoaded) { $('console').hidden = Boolean(!me); return; }
    if (entered) return;
    entered = true;
    enteredAs = whoOf(session);
    /* Who this person is on the team decides what the console draws. The
       database enforces the same row on every query; this only keeps the
       screen honest about it. Fetched once, before anything is shown. */
    loadMe(function () {
      applyAccess();
      readUpgrade();
      /* The team's announcement, once the person is known (js/announce.js). */
      if (me && window.ADspaceAnnounce) window.ADspaceAnnounce.refresh();
      /* The media pass for a colleague (js/media.js). Not waited on: a file
         drawn before it lands asks again and loads. */
      if (me && window.ADspaceMedia && window.ADspaceMedia.pass) window.ADspaceMedia.pass({});
      /* The bell in the bar is My Work's, drawn on every route for anybody who
         can read the section, so it is told the moment the person is known. */
      if (window.ADspaceOps && window.ADspaceOps.signedIn) window.ADspaceOps.signedIn();
      gateActivity();
      // Who wrote what, by address. Fire and forget: the record reads as
      // addresses until it lands, which is what it read as before.
      if (me) loadWho(function () { if (!$('activitySheet').hidden) paintActivity(); });
      if (!me) {
        // A plain page like sign-in: the page header, white to the edges.
        $('console').classList.remove('is-booting');
        $('console').hidden = true;
        $('topbar').hidden = false;
        document.body.classList.add('is-plain');
        $('noTeamShell').hidden = false;
        $('noTeamWho').textContent = actor;
        if (meFailed) {
          var fail = $('noTeamShell').querySelector('.cover-panel');
          fail.setAttribute('data-glyph', 'alert');
          fail.querySelector('h2').textContent = 'Unable to load';
          fail.querySelector('p').textContent = 'Please refresh the page.';
          $('noTeamRetry').hidden = false;
          return;
        }
        /* A colleague outside Malaysia and Singapore asks an admin for
           access (OVERSEAS ACCESS, 2026-10-24); else access that ended on
           its date says so (TEAM ACCESS EXPIRY). */
        db.rpc('abroad_state').then(function (r) {
          if (!r.error && r.data && r.data.team && r.data.held) { paintAbroad(r.data); return; }
          expiredLine();
        }).catch(expiredLine);
        return;
      }
      function expiredLine() {
        db.rpc('my_access_expired').then(function (r) {
          if (r.error || r.data !== true) return;
          var panel = $('noTeamShell').querySelector('.cover-panel');
          panel.setAttribute('data-glyph', 'clock');
          panel.querySelector('h2').textContent = 'Access expired';
          panel.querySelector('p').innerHTML = 'Access for <b>' + String(actor).replace(/[&<>"]/g, '') + '</b> has ended. Please contact an administrator to extend it.';
        }).catch(function () {});
      }
      $('console').classList.remove('is-booting');
      $('console').hidden = false;
      $('topbar').hidden = true;
      document.body.classList.remove('is-plain');
      // A session kept in local storage answers before the scripts below this
      // one have run. Restoring then would write the address with nothing
      // open and lose the tab or campaign it named, so wait for the page.
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', restoreView, { once: true });
      } else {
        restoreView();
      }
      followBell();
      /* After a sign-in, a colleague with no passkey is reminded to add one
         (js/passkey.js, `passkey_reminder`). */
      if (window.ADspacePasskey) setTimeout(window.ADspacePasskey.offer, 1200);
    });
  }

  /* OVERSEAS ACCESS (2026-10-24; the user: a colleague abroad asks, an
     admin approves, for 14 days at most; admins are never held). The
     database refuses the colleague everywhere (`team_place_ok`); this cover
     says why and takes the request (`abroad_request`). */
  function countryName(code) {
    if (!code) return '';
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch (e) { return code; }
  }
  var ABROAD_SAID = { 'bad-reason': 'Enter a reason of 3 to 300 characters.', admin: 'An admin needs no approval. Refresh the page.',
    denied: 'This account is not a team member. Please ask an admin.' };
  function paintAbroad(st) {
    var panel = $('noTeamShell').querySelector('.cover-panel');
    var where = countryName(st.country);
    var req = st.request || null, waiting = req && req.status === 'waiting';
    panel.setAttribute('data-glyph', 'globe');
    panel.querySelector('h2').textContent = waiting ? 'Request sent' : 'Access from ' + (where || 'outside Malaysia and Singapore') + ' needs approval';
    var C = window.ADspaceClock;
    var line = waiting
      ? 'An admin has been asked to approve access until ' + C.date(req.until) + '.'
      : 'Outside Malaysia and Singapore, the console will open once an admin approves access, for up to ' + st.days + ' days.';
    panel.querySelector('p').textContent = line;
    var past = $('abroadPast');
    var said = req && req.status === 'declined' ? 'Declined on ' + C.date(req.decided_at) + (req.note ? ': ' + req.note : '.')
      : req && req.status === 'ended' ? 'Access ended on ' + C.date(req.decided_at) + '.'
      : req && req.status === 'expired' ? 'Access ended on ' + C.date(req.until) + '.' : '';
    past.textContent = said;
    past.hidden = !said;
    var max = C.addDays(st.today, st.days);
    var until = $('abroadUntil');
    until.setAttribute('min', st.today);
    until.setAttribute('max', max);
    if (!until.value) until.value = waiting ? req.until : C.addDays(st.today, Math.min(7, st.days));
    if (waiting && !abroadFilled) { abroadFilled = true; abroadReason(req.reason || ''); }
    $('abroadAsk').hidden = Boolean(waiting) && !abroadEditing;
    $('abroadGo').textContent = waiting ? 'Update request' : 'Request access';
    $('abroadGo').hidden = $('abroadAsk').hidden;
    $('abroadEdit').hidden = !waiting || abroadEditing;
    $('abroadCheck').hidden = !waiting;
    if (!abroadWired) wireAbroad();
  }
  var abroadEditing = false, abroadWired = false, abroadFilled = false;
  /* The reason is a choice of three; Other opens the reason typed. Read
     and set as one value, the word chosen or the words typed. */
  var ABROAD_KINDS = ['Vacation', 'Work from home'];
  function abroadReason(v) {
    var kind = $('abroadKind'), why = $('abroadWhy');
    if (arguments.length) {
      var known = ABROAD_KINDS.indexOf(v) >= 0;
      kind.value = known ? v : 'other';
      why.value = known ? '' : v;
      kind.dispatchEvent(new Event('change'));
      return v;
    }
    return kind.value === 'other' ? why.value.replace(/\s+/g, ' ').trim() : kind.value;
  }
  function abroadKindShown() { $('abroadWhyRow').hidden = $('abroadKind').value !== 'other'; }
  function abroadMsg(text, tone) { var m = $('abroadMsg'); m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); }
  function wireAbroad() {
    abroadWired = true;
    $('abroadKind').addEventListener('change', abroadKindShown);
    abroadKindShown();
    $('abroadEdit').addEventListener('click', function () {
      abroadEditing = true;
      db.rpc('abroad_state').then(function (r) { if (r.data) paintAbroad(r.data); $('abroadWhy').focus(); });
    });
    $('abroadCheck').addEventListener('click', function () { location.reload(); });
    $('abroadGo').addEventListener('click', function () {
      var btn = this, why = abroadReason(), until = $('abroadUntil').value;
      abroadMsg('');
      if (why.length < 3) { abroadMsg('Enter a reason of 3 to 300 characters.'); $('abroadWhy').focus(); return; }
      if (!until) { abroadMsg('Choose the last day you need access.'); $('abroadUntil').focus(); return; }
      btn.disabled = true;
      db.rpc('abroad_request', { p_reason: why, p_until: until }).then(function (r) {
        var d = r.data, e = r.error || (d && d.error);
        if (e) {
          abroadMsg(e.message ? (/function|schema cache/i.test(e.message) ? window.ADspaceWords.line.notYet : e.message)
            : e === 'bad-until' ? 'Choose a day from today to ' + window.ADspaceClock.date(d.max) + '.' : ABROAD_SAID[e] || 'Not sent.');
          return;
        }
        abroadEditing = false;
        paintAbroad(d);
        abroadMsg('Sent.', 'ok');
      }).catch(function () { abroadMsg('Not sent. Please try again.'); })
        .then(function () { btn.disabled = false; });
    });
  }

  /* The signed-in person's team row, or null if they have a login but no row.
     A sign-in that lapsed while the tab slept answers 401: it is refreshed
     and asked once more. A read that still fails is said as Unable to load
     (`meFailed`), never drawn as the whole console nor as Access denied
     (2026-10-07: the older answer, "everyone may do everything", was for a
     database without me()). */
  var me = null;
  var SYSTEM = { ids: {}, names: {} };
  /* A colleague is a system account by its row's own mark, else by its id
     or name in the console's one read. */
  /* The super admin (2026-11-14): the active system account alone makes or
     removes an admin; with none active, every admin does. */
  function isSuperMe() {
    if (!isAdminMe()) return false;
    return SYSTEM.live ? Boolean(me && SYSTEM.ids[me.id]) : true;
  }
  /* The System account signed in (multi-company release 1, 2026-11-30):
     the one who sees and changes Settings › System. */
  /* A reference's house heads as Settings › Agency › Identity holds them
     (Reference prefixes, `id_formats`), from `id_formats_list`'s rows;
     a head not read is ''. */
  function refHeads(rows) {
    var o = { portal: '', hr: '', quote: '', client: '', supplier: '' };
    (Array.isArray(rows) ? rows : []).forEach(function (f) { if (f && o[f.kind] === '' && f.prefix) o[f.kind] = String(f.prefix); });
    return o;
  }
  function isSystemMe() {
    return Boolean(me && SYSTEM.ids[me.id]);
  }
  /* View as (QR, 10 Dec 2026; #1768): an admin sees the console as one
     colleague sees it. The colleague's team row stands in for `me`, so the
     rail, the tabs, every control and every switch are drawn from their
     access, and every request is read only (`ADspaceAPI.readOnly`, the
     database's `request_read_only`). Held for the tab
     (`sessionStorage` `adspace-view-as`), never in the address, so a link
     copied never carries it; Exit returns to the colleague's record. */
  var VIEW_AS = 'adspace-view-as', realMe = null, viewAsRole = '';
  function viewAsId() { try { return sessionStorage.getItem(VIEW_AS) || ''; } catch (e) { return ''; } }
  function viewAsDrop() { try { sessionStorage.removeItem(VIEW_AS); } catch (e) { /* nothing held */ } }
  /* Who an admin may view as: an active colleague who is not an admin, a
     system account or themselves. */
  function viewAsOk(m) {
    var who = realMe || me;
    return Boolean(m && who && m.id !== who.id && m.active && !m.removed_at && !m.left_on &&
      !m.is_admin && m.role !== 'admin' && !m.system && !SYSTEM.ids[m.id]);
  }
  /* Every database request marked read only, run so by the database
     (`request_read_only`); a table write, a file write and a function that
     is not a read never leave (`ADspaceAPI.readOnly`). */
  function readOnlyHold(url, init, method) {
    var read = /^(GET|HEAD)$/.test(method);
    if (url.indexOf('/rest/v1/') >= 0) {
      if (!read && url.indexOf('/rest/v1/rpc/') < 0) return null;
      var h = new Headers((init && init.headers) || undefined);
      h.set('x-adspace-read-only', '1');
      return Object.assign({}, init, { headers: h });
    }
    if (url.indexOf('/functions/v1/') >= 0 ? !/\/functions\/v1\/(sign-download|media-pass|analytics-read)(\?|$)/.test(url)
      : url.indexOf('/storage/v1/') >= 0 && !read && url.indexOf('/object/sign/') < 0) return null;
    return init;
  }
  function viewAsTake() {
    var id = viewAsId();
    if (!id) return null;
    if (!me || !isAdminMe()) { viewAsDrop(); return null; }
    var API = window.ADspaceAPI;
    return db.rpc('team_rows').then(function (r) {
      var row = !r.error && Array.isArray(r.data) ? r.data.filter(function (x) { return x && x.id === id; })[0] : null;
      if (!viewAsOk(row) || !API || !API.readOnly) { viewAsDrop(); return; }
      return db.from('team_roles').select('slug, name').then(function (g) {
        var hit = (!g.error && g.data || []).filter(function (x) { return x.slug === row.role; })[0];
        viewAsRole = (hit && hit.name) || '';
        return row;
      }, function () { return row; });
    }).then(function (row) {
      if (!row) return;
      realMe = me;
      me = row;
      API.readOnly(readOnlyHold);
      document.documentElement.classList.add('is-viewas');
    }).catch(function () { viewAsDrop(); });
  }
  function viewAsStart(m) {
    if (realMe || !isAdminMe() || !viewAsOk(m)) return;
    try { sessionStorage.setItem(VIEW_AS, m.id); } catch (e) { return; }
    location.assign(location.pathname);
  }
  function viewAsExit() {
    var id = me && me.id;
    viewAsDrop();
    location.replace(location.pathname + (id ? '?s=team&member=' + encodeURIComponent(id) : ''));
  }
  function viewAsBar() {
    if (!realMe || $('viewAsBar')) return;
    var up = $('upgradeBar');
    if (!up) return;
    var b = document.createElement('div');
    b.id = 'viewAsBar'; b.className = 'upgradebar demobar viewasbar'; b.setAttribute('role', 'status');
    var role = String(viewAsRole || '').trim();
    b.innerHTML = '<span class="upgradebar-text"><b>Viewing as ' + esc(me.name || '') + '</b>' +
      (role ? ' · ' + esc(role) : '') + ' · Read only</span>' +
      '<button class="btn btn-sm" type="button" id="viewAsExit">Exit</button>';
    up.parentNode.insertBefore(b, up);
    $('viewAsExit').addEventListener('click', viewAsExit);
  }
  function isSystem(m) {
    if (!m) return false;
    if (typeof m === 'string') return Boolean(SYSTEM.ids[m] || SYSTEM.names[m]);
    return Boolean(m.system || SYSTEM.ids[m.id] || SYSTEM.ids[m.team_member_id] || SYSTEM.ids[m.member] ||
      (m.name && SYSTEM.names[m.name] && !m.id && !m.team_member_id));
  }
  /* Who a person may choose (2026-12-06, QR): every list of colleagues a
     person picks from or reads as the team (a signer, an owner, an
     assignee, a holder, a recipient, a month's people) passes through this
     one filter, which leaves out system accounts and anyone inactive or
     removed. No script filters system accounts by itself (`pickguard`). */
  function choosable(list) {
    return (list || []).filter(function (m) { return m && !isSystem(m) && m.active !== false && !m.removed_at; });
  }
  /* Who an HR letter may name (QR, 2026-12-08): every colleague, a former
     one included (a service or release letter names somebody who left),
     never a system account. No work picker reads it. */
  function letterable(list) {
    return (list || []).filter(function (m) { return m && !isSystem(m); });
  }
  /* Who is offered for My Work (2026-10-15, the user: contract staff on
     sales take no tasks; 2026-10-18: a colleague at View can do nothing
     with a task). Only a colleague whose group holds My Work at Work or
     above is offered for a task, a month, a meeting or a hand-off of work;
     an admin always is. The database holds the same rule
     (`ops_takes_tasks`). A colleague with no access map holds no access. */
  function takesTasks(m) {
    if (!m || isSystem(m)) return false;
    if (m.is_admin || m.role === 'admin') return true;
    /* My Work's list carries the database's answer (`team_task_takers`). */
    if (typeof m.takes_tasks === 'boolean') return m.takes_tasks;
    var lv = (m.access || {}).ops;
    return lv === 'work' || lv === 'manage';
  }
  /* VERY IMPORTANT CLIENTS (2026-10-15, the user). Which clients are VIC is
     read once beside me() (`vic_clients()`: the client, since when, who set
     it and the note), so every screen tags a client from this one read and
     no list reads it again. A database without the function, or a read that
     fails, leaves the map empty: no tag, never a broken screen. */
  var VIC = {};
  function loadVic() {
    return db.rpc('vic_clients').then(function (r) {
      var next = {};
      (r && !r.error && r.data || []).forEach(function (v) { if (v && v.client_id) next[v.client_id] = v; });
      VIC = next;
    }).catch(function () {});
  }
  function vicOf(id) { return (id && VIC[id]) || null; }
  /* DEPARTMENTS (2026-10-23, the user: "can add more departments?"): the one
     list kept in Settings, read once beside me() (`departments_list()`), so
     the Team sheet, a colleague's record, the Handbook and Performance name a
     department from this one read, by its id (DEPARTMENTS BY ID, 2026-12-08).
     A quarter confirmed before then keeps the key it was made with, so a
     name is found by either. */
  var DEPTS = null;
  function loadDepts() {
    return db.rpc('departments_list').then(function (r) {
      if (r && !r.error && Array.isArray(r.data)) DEPTS = r.data;
    }).catch(function () {});
  }
  function depts() { return DEPTS || []; }
  function deptOf(id) {
    if (!id) return null;
    return depts().filter(function (x) { return x.id === id || x.key === id; })[0] || null;
  }
  function deptName(id) { var d = deptOf(id); return d ? d.name : ''; }
  /* SOURCES (2026-12-07): the list each area keeps in Settings, read once
     beside me() (`docs/rules/settings.md`). */
  var SOURCES = null;
  function loadSources() {
    return db.rpc('sources_list', { p_area: null }).then(function (r) {
      if (r && !r.error && Array.isArray(r.data)) SOURCES = r.data;
    }, function () {});
  }
  /* PLATFORMS (2026-12-08): Settings' one list, read beside me() so every
     section names a platform from it (ADspaceAPI.platformWord). */
  function loadPlats() { return window.ADspaceAPI.platforms(true).then(function () {}, function () {}); }
  function sources(area) {
    return (SOURCES || []).filter(function (x) { return x.area === area; });
  }
  function sourceName(area, key) {
    if (!key) return '';
    var s = sources(area).filter(function (x) { return x.key === key; })[0];
    if (s) return s.name;
    var w = String(key).replace(/_/g, ' ');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  function sourceOptions(area, keep, first) {
    var on = sources(area).filter(function (x) { return x.active || x.key === keep; });
    if (keep && !on.some(function (x) { return x.key === keep; })) on.push({ key: keep, name: sourceName(area, keep) });
    return (first ? '<option value="">' + esc(first) + '</option>' : '') + on.map(function (x) {
      return '<option value="' + esc(x.key) + '">' + esc(x.name) + '</option>';
    }).join('');
  }
  /* POSITIONS AND LEVELS (audit release 3, 2026-12-08): the two lists of
     Settings › People, read on first need (`jobLists()`, never at boot) and
     again after a change. A position is chosen by its id; a record whose
     words no position holds keeps them, shown as typed. */
  var JOBS = null;
  function jobLists(again) {
    if (!JOBS || again) {
      JOBS = Promise.all([db.rpc('positions_list'), db.rpc('levels_list')]).then(function (r) {
        var bad = r.filter(function (x) { return x.error || !Array.isArray(x.data); })[0];
        if (bad) throw bad.error || new Error('lists');
        return { positions: r[0].data, levels: r[1].data };
      });
      JOBS.catch(function () { JOBS = null; });
    }
    return JOBS;
  }
  function jobListsReload() { return jobLists(true).then(null, function () {}); }
  /* A select's options: every active position, the one a record holds even
     when inactive, and words held with no position as they were typed. */
  function positionOptions(list, keepId, keepText, first) {
    var on = (list || []).filter(function (x) { return x.active || x.id === keepId; });
    var typed = !keepId && keepText ? '<option value="" selected>' + esc(keepText) + '</option>' : '';
    return (first && !typed ? '<option value="">' + esc(first) + '</option>' : '') + typed + on.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === keepId ? ' selected' : '') + '>' + esc(x.name) + '</option>';
    }).join('');
  }
  /* A client named alone (My Work's late list names its client), by name. */
  function vicByName(name) {
    var n = String(name || '').trim().toLowerCase();
    if (!n) return '';
    for (var k in VIC) if (String(VIC[k].name || '').trim().toLowerCase() === n) return k;
    return '';
  }
  var CROWN = window.ADspaceIcons.glyph('crown');
  /* The tag. A button wherever it stands alone; `inRow` where the row is one
     button already (a control is never nested), a part of that row that
     shows its card on a desk's hover and names itself to a screen reader. */
  function vicTag(id, inRow) {
    if (!vicOf(id)) return '';
    return inRow
      ? '<span class="chip-vic" data-vic="' + esc(id) + '">' + CROWN + 'VIC<span class="sr">, Very Important Client</span></span>'
      : '<button class="chip-vic" type="button" data-vic="' + esc(id) + '" aria-haspopup="dialog" aria-expanded="false" ' +
          'aria-label="VIC, Very Important Client">' + CROWN + 'VIC</button>';
  }
  /* The crown on a client's mark or a row's tile, where the tag would crowd
     the name (the Clients list, Waiting for you): decorative, the row names
     VIC to a screen reader; a desk's hover shows the card as the tag's does. */
  function vicBadge(id) {
    return vicOf(id) ? '<span class="vic-crown" data-vic="' + esc(id) + '" aria-hidden="true">' + CROWN + '</span>' : '';
  }
  /* A client's mark at row size, the Clients list's own (2026-11-10, the
     user: every list led by a client shows its logo): the logo on a white
     disc, else its initials, a VIC's ring with the crown on it. A logo that
     will not load gives way to the initials (the one listener below). */
  /* A colleague as an initials disc (`ADspaceState.avatar`, the one copy). */
  function avatar(name) { return window.ADspaceState ? window.ADspaceState.avatar(name) : ''; }
  function clientMark(c, id) {
    c = c || {};
    var ini = window.ADspaceState ? window.ADspaceState.initials(c.name || '') : '';
    var logo = window.ADspaceWords && window.ADspaceWords.absUrl ? window.ADspaceWords.absUrl(c.logo_url || '') : (c.logo_url || '');
    var vic = !!vicOf(id);
    return '<span class="cl-markbox"><span class="cl-mark' + (logo ? ' has-logo' : '') + (vic ? ' is-vic' : '') +
      '" aria-hidden="true" data-initials="' + esc(ini) + '">' +
      (logo ? '<img src="' + esc(logo) + '" alt="" loading="lazy" decoding="async">' : esc(ini)) +
      '</span>' + vicBadge(id) + '</span>';
  }
  document.addEventListener('error', function (e) {
    var t = e.target, mk = t && t.tagName === 'IMG' ? t.parentNode : null;
    if (!mk || !mk.classList || !mk.classList.contains('cl-mark') || !mk.hasAttribute('data-initials')) return;
    mk.classList.remove('has-logo');
    mk.textContent = mk.getAttribute('data-initials');
  }, true);
  /* VIC clients first, keeping the order otherwise (Array.sort is stable). */
  function vicFirst(list, idOf) {
    return list.map(function (x, i) { return [vicOf(idOf(x)) ? 0 : 1, i, x]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
  }
  var vicHeld = { tag: null, timer: 0 };
  function vicShut(back) {
    var pop = $('vicPop');
    clearTimeout(vicHeld.timer);
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    var t = vicHeld.tag;
    vicHeld.tag = null;
    if (t && t.tagName === 'BUTTON') { t.setAttribute('aria-expanded', 'false'); if (back) t.focus(); }
  }
  function vicOpen(tag) {
    var pop = $('vicPop'), v = vicOf(tag && tag.getAttribute('data-vic'));
    if (!pop || !v) return;
    clearTimeout(vicHeld.timer);
    if (vicHeld.tag && vicHeld.tag !== tag && vicHeld.tag.tagName === 'BUTTON') vicHeld.tag.setAttribute('aria-expanded', 'false');
    vicHeld.tag = tag;
    $('vicPopNote').textContent = v.note || '';
    $('vicPopNote').hidden = !v.note;
    $('vicPopFoot').textContent = ['VIC since ' + ADspaceClock.date(v.since), v.by_name ? 'set by ' + v.by_name : ''].filter(Boolean).join(' \u00b7 ');
    pop.hidden = false;
    if (tag.tagName === 'BUTTON') tag.setAttribute('aria-expanded', 'true');
    ADspaceMenu.pop(tag, pop, 'left');
  }
  var fineHover = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
  document.addEventListener('click', function (e) {
    var tag = e.target.closest && e.target.closest('button.chip-vic');
    if (tag) {
      e.preventDefault(); e.stopPropagation();
      if (vicHeld.tag === tag && !$('vicPop').hidden) vicShut(false); else vicOpen(tag);
      return;
    }
    if (!(e.target.closest && e.target.closest('#vicPop'))) vicShut(false);
  }, true);
  document.addEventListener('focusin', function (e) {
    var tag = e.target.closest && e.target.closest('button.chip-vic');
    if (tag && e.target.matches(':focus-visible')) vicOpen(tag);
    else if (!(e.target.closest && e.target.closest('#vicPop'))) vicShut(false);
  });
  document.addEventListener('mouseover', function (e) {
    if (!fineHover || !fineHover.matches) return;
    var tag = e.target.closest && e.target.closest('.chip-vic, .vic-crown');
    if (tag) { if (vicHeld.tag !== tag || $('vicPop').hidden) vicHeld.timer = setTimeout(function () { vicOpen(tag); }, 150); else clearTimeout(vicHeld.timer); return; }
    if (e.target.closest && e.target.closest('#vicPop')) { clearTimeout(vicHeld.timer); return; }
    if (vicHeld.tag) { clearTimeout(vicHeld.timer); vicHeld.timer = setTimeout(function () { vicShut(false); }, 200); }
  });
  /* Heard first, on the window, so the card shuts before a sheet under it. */
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && $('vicPop') && !$('vicPop').hidden) { e.stopImmediatePropagation(); e.stopPropagation(); vicShut(true); }
  }, true);
  if ($('vicPopHide')) $('vicPopHide').addEventListener('click', function () { vicShut(true); });
  ADspaceMenu.onScroll(function () { vicShut(false); });

  /* ---- An act switched off (SEND SWITCHES, SWITCHED-OFF ACTS, 2026-11-21)
     Every act Settings or a daily limit can stop carries `data-gate`: a
     send by hand (`email`, `whatsapp`), an AI act (`ai`, or `ai:{use}` for
     its daily limit; a button holding the AI mark is `ai` by itself) and a
     Bukku act (`bukku`). While it is stopped it stays drawn,
     `aria-disabled`, and never acts: a press, a hover or the keyboard's
     focus opens `#gateWhy` from it, naming what stopped it and who can
     change it (the user, 2026-11-21: "why not just make it disabled"). An
     act the colleague's group is not permitted is hidden, never drawn here.
     One painter for every screen: a node drawn later is painted as it
     arrives, and every act again when the figures are read afresh. */
  var gatePaintQueued = false;
  var AI_SEL = 'svg.ai-mark';
  function paintGates() {
    gatePaintQueued = false;
    /* A button carrying the AI mark is an AI act wherever it is drawn. */
    Array.prototype.forEach.call(document.querySelectorAll(AI_SEL), function (svg) {
      var b = svg.closest('button, .btn');
      if (b && !b.hasAttribute('data-gate')) b.setAttribute('data-gate', 'ai');
    });
    var ai = false, bk = false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-gate]'), function (el) {
      var key = el.getAttribute('data-gate');
      if (key.indexOf('ai') === 0) ai = true;
      if (/(^|\s)bukku(\s|$)/.test(key)) bk = true;
      var st = gateState(key);
      if (st.on) {
        if (!el.hasAttribute('data-gate-off')) return;
        el.removeAttribute('data-gate-off'); el.removeAttribute('aria-disabled'); el.removeAttribute('aria-description');
        return;
      }
      if (el.getAttribute('data-gate-off') === st.reason) return;
      el.setAttribute('data-gate-off', st.reason);
      el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-description', st.reason);
    });
    /* A link handed out for a page set unavailable or upgrading. */
    Array.prototype.forEach.call(document.querySelectorAll('[data-page-link]'), pageLine);
    /* What a gate reads is asked only once an act that needs it is drawn. */
    if (ai) readAiUses(false);
    if (bk) readBukku(false);
  }
  function queueGates() { if (!gatePaintQueued) { gatePaintQueued = true; (window.requestAnimationFrame || setTimeout)(paintGates); } }
  if (window.MutationObserver) {
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'attributes' || Array.prototype.some.call(m.addedNodes, function (n) {
          if (n.nodeType !== 1) return false;
          /* An AI act redrawn (Writing, then Write with AI) asks its day's
             figures again, at most once a half minute. */
          if (n.matches(AI_SEL) || (n.querySelector && n.querySelector(AI_SEL))) return true;
          return n.hasAttribute('data-gate') || n.hasAttribute('data-page-link') ||
            Boolean(n.querySelector && n.querySelector('[data-gate], [data-page-link]'));
        })) { queueGates(); return; }
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-gate', 'data-page-link'] });
  }
  document.addEventListener('adspace-settings', function () { gatePaintQueued = false; paintGates(); });
  document.addEventListener('adspace-pages', function () { gatePaintQueued = false; paintGates(); });
  /* A link the team hands out (`data-page-link` on its tools: `review`,
     `creators`, `script`, `details`, `supplier`, `quote`, `careers`) says,
     under it, while its page is set Upgrade in progress or Temporarily
     unavailable, now or from a time ahead, that whoever opens it meets the
     notice page; the link still copies and sends (SWITCHED-OFF ACTS,
     release B). A quotation link already sent keeps opening while the
     website is only paused, so it says nothing then. */
  var PAGE_NAME = { review: 'Content Review', creators: 'Creator selection', script: 'Video Scripts', details: 'Details form',
    supplier: 'Supplier form', quote: 'Quotation portal', careers: 'Candidate page', client: 'Client portal' };
  function pageWarn(key) {
    var M = window.ADspaceMaintenance, all = M && M.pages ? M.pages() : null, d = all ? all[key] : null;
    if (!d || !(d.on || d.set) || !PAGE_NAME[key]) return '';
    if (key === 'quote' && d.kind === 'paused') return '';
    var L = window.ADspaceWords.line, kind = d.kind === 'paused' ? 'Temporarily unavailable' : 'Upgrade in progress';
    if (!d.on && d.starts_at) return L.pageAhead(PAGE_NAME[key], kind, M.due(d.starts_at));
    return L.pageOff(PAGE_NAME[key], kind, d.ends_at ? M.due(d.ends_at) : '');
  }
  function pageLine(host) {
    var text = pageWarn(host.getAttribute('data-page-link'));
    var line = null;
    for (var c = host.firstElementChild; c; c = c.nextElementSibling) if (c.classList.contains('page-off')) line = c;
    if (!text) { if (line) line.remove(); return; }
    if (!line) { line = document.createElement('p'); line.className = 'msg warn page-off'; host.appendChild(line); }
    if (line.textContent !== text) line.textContent = text;
  }
  /* The colleague's AI uses today (`ai_uses_left`): read once an AI act is
     drawn, again as one is redrawn after a half minute, and on return to
     the tab. A read that fails leaves every act on: the press is refused
     as before. */
  var aiUses = null, aiUsesAt = 0, aiUsesOut = false;
  function readAiUses(force) {
    if (aiUsesOut || !me || !may('use.ai', 'work')) return;
    if (!force && aiUsesAt && Date.now() - aiUsesAt < 30000) return;
    aiUsesOut = true; aiUsesAt = Date.now();
    db.rpc('ai_uses_left').then(function (r) {
      aiUsesOut = false;
      aiUses = r && !r.error && r.data && r.data.ok ? r.data : null;
      paintGatesNow();
    }, function () { aiUsesOut = false; });
  }
  /* Whether Bukku is connected (`bukku_ready`): read once a visit as the
     first Bukku act is drawn, again on return after ten minutes. */
  var bukku = { connected: null, at: 0, out: false };
  function readBukku(force) {
    if (bukku.out || !me || !moduleOn('bukku')) return;
    if (bukku.at && (!force || Date.now() - bukku.at < 600000)) return;
    bukku.out = true; bukku.at = Date.now();
    db.rpc('bukku_ready').then(function (r) {
      bukku.out = false;
      bukku.connected = r && !r.error && r.data && r.data.ok ? r.data.connected !== false : null;
      paintGatesNow();
    }, function () { bukku.out = false; });
  }
  function paintGatesNow() { gatePaintQueued = false; paintGates(); }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !me) return;
    if (document.querySelector('[data-gate^="ai"]')) readAiUses(true);
    if (document.querySelector('[data-gate~="bukku"]')) readBukku(true);
  });
  var whyHeld = { el: null, timer: 0 };
  function whyShut(back) {
    var pop = $('gateWhy');
    clearTimeout(whyHeld.timer);
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    var el = whyHeld.el;
    whyHeld.el = null;
    if (back && el && el.isConnected) el.focus();
  }
  function whyOpen(el) {
    var pop = $('gateWhy');
    if (!pop || !el) return;
    clearTimeout(whyHeld.timer);
    $('gateWhyName').textContent = gateState(el.getAttribute('data-gate')).title || '';
    $('gateWhyLine').textContent = el.getAttribute('data-gate-off') || '';
    whyHeld.el = el;
    pop.hidden = false;
    /* A ⋯ item hangs the card from its menu's own button when the menu has
       shut under it. */
    var at = el;
    if (!el.getClientRects().length) {
      var menu = el.closest && el.closest('.kmenu');
      at = (menu && menu.__btn) || (menu && menu.previousElementSibling) || document.activeElement || el;
    }
    ADspaceMenu.pop(at, pop, 'left');
  }
  /* Heard on the window, before any page's own press. */
  window.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-gate-off]');
    if (el) {
      e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
      if (whyHeld.el === el && !$('gateWhy').hidden) whyShut(false); else whyOpen(el);
      return;
    }
    if (!(e.target.closest && e.target.closest('#gateWhy'))) whyShut(false);
  }, true);
  document.addEventListener('focusin', function (e) {
    var el = e.target.closest && e.target.closest('[data-gate-off]');
    if (el && e.target.matches(':focus-visible')) whyOpen(el);
    else if (!(e.target.closest && e.target.closest('#gateWhy'))) whyShut(false);
  });
  document.addEventListener('mouseover', function (e) {
    if (!fineHover || !fineHover.matches) return;
    var el = e.target.closest && e.target.closest('[data-gate-off]');
    if (el) { if (whyHeld.el !== el || $('gateWhy').hidden) whyHeld.timer = setTimeout(function () { whyOpen(el); }, 150); else clearTimeout(whyHeld.timer); return; }
    if (e.target.closest && e.target.closest('#gateWhy')) { clearTimeout(whyHeld.timer); return; }
    if (whyHeld.el) { clearTimeout(whyHeld.timer); whyHeld.timer = setTimeout(function () { whyShut(false); }, 200); }
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && $('gateWhy') && !$('gateWhy').hidden) { e.stopImmediatePropagation(); e.stopPropagation(); whyShut(true); }
  }, true);
  if ($('gateWhyHide')) $('gateWhyHide').addEventListener('click', function () { whyShut(true); });
  ADspaceMenu.onScroll(function () { whyShut(false); });

  /* Hiring (2026-11-16): the live candidates this colleague holds a place
     on, so the rail draws Hiring for an Owner or an interviewer without the
     part. A read that fails, or a database without it, draws nothing. */
  var hiringHeld = 0;
  function hiringOk() { return moduleOn('hiring') && (may('team.hiring', 'work') || hiringHeld > 0); }
  function loadHiring() {
    return db.rpc('hiring_mine').then(function (r) {
      hiringHeld = r && !r.error && r.data && r.data.ok ? Number(r.data.count) || 0 : 0;
    }, function () { hiringHeld = 0; });
  }
  /* MODULES AND PLAN LIMITS (2026-11-30, multi-company release 2): a copy
     of the portal may run without some sections. Which are on is read
     beside me(); a module off answers no level on any key of it, so the
     rail, the tab bar, search, Arrange sections, the Dashboard and every
     `data-need` lose it at once, and its routes land on the first section
     allowed (the Dashboard). The database refuses the same keys
     (`module_of`, `module_on` in `allowed()` and `ops_granted()`); this is
     its one copy on the page. A read that fails keeps every module on: the
     database still refuses. The System account also reads the modules,
     their needs and the plan's limits (Settings › System). */
  var MODS = { on: {}, detail: null };
  function loadModules() {
    return db.rpc('modules_read').then(function (r) {
      var d = r && !r.error && r.data && r.data.ok ? r.data : null;
      MODS = { on: d && d.on || {}, detail: d && d.system ? { modules: d.modules || [], limits: d.limits || [] } : null };
    }, function () { MODS = { on: {}, detail: null }; });
  }
  var MODULE_PART = { 'team.hiring': 'hiring', 'team.personnel': 'personnel', 'team.performance': 'performance',
    'team.perfadmin': 'performance', 'team.handbook': 'handbook', 'ops.outstation': 'outstation', 'activity.hr': 'register' };
  function moduleOf(key) {
    var k = String(key || '').toLowerCase();
    if (MODULE_PART[k]) return MODULE_PART[k];
    var p = k.split('.');
    return p[0] === 'activity' && p[1] ? p[1] : p[0];
  }
  function moduleOn(m) { return MODS.on[m] !== false; }
  var meLoaded = false;
  var meFailed = false;
  function loadMe(then) {
    /* The business figures the team may change (SST, terms, follow-up
       limits; js/money.js) are read beside me(), so no screen draws first. */
    var MON = window.ADspaceMoney, rates = MON && MON.load ? MON.load() : Promise.resolve();
    /* System accounts (2026-10-08): kept for IT, never offered for work, so
       every picker asks `isSystem` from this one read. A read that fails
       leaves the set empty, never the console. */
    var sys = db.from('team_members').select('id, name, active').eq('system', true).then(function (r) {
      SYSTEM = { ids: {}, names: {}, live: 0 };
      (r && !r.error && r.data || []).forEach(function (m) { SYSTEM.ids[m.id] = true; if (m.name) SYSTEM.names[m.name] = true; if (m.active !== false) SYSTEM.live++; });
    }, function () {});
    /* Asked beside me(), never after it (2026-10-26): neither needs its
       answer, and waiting for it cost the phone one more round trip. */
    var vic = loadVic(), dep = loadDepts(), src = loadSources(), plt = loadPlats(), due = loadDue(), hir = loadHiring(), mods = loadModules(), again = false;
    var go = function () {
      /* me() needed a fresh session: these are asked again under it. */
      if (again) { vic = loadVic(); dep = loadDepts(); src = loadSources(); plt = loadPlats(); due = loadDue(); hir = loadHiring(); mods = loadModules();
        if (MON && MON.load) rates = MON.load(true); }
      Promise.all([rates.then(null, function () {}), sys, vic, dep, src, plt, due, hir, mods]).then(then, then);
    };
    var ask = function () { return db.rpc('me'); };
    ask().then(function (r) {
      if (!r.error) return r;
      again = true;
      return db.auth.refreshSession().then(ask, ask);
    }).then(function (r) {
      meFailed = Boolean(r.error);
      me = !r.error && r.data && r.data.id ? r.data : null;
      return viewAsTake();
    }).then(function () {
      /* First-visit guides (js/guide.js): which this colleague has met,
         on any device. */
      if (me && window.ADspaceGuide) window.ADspaceGuide.useServer(function () {
        return db.rpc('guides_seen').then(function (g) { if (g.error) throw g.error; return g.data || []; });
      }, function (key) { db.rpc('guide_seen_mark', { p_guide: key }).then(function () {}, function () {}); });
      /* The rail and the tab bar as this colleague arranged them. */
      if (me) loadRail();
      meLoaded = true;
      go();
      if (me) loadGuides();
      if (me) readPayWaiting();
    }).catch(function () { me = null; meFailed = true; meLoaded = true; go(); });
  }

  /* Access is a level per section, the same four the database ranks.
     `view` reads, `work` adds, edits and publishes, `manage` also destroys.
     The line is reversibility: Unpublish exists, so publishing is `work`;
     a permanent deletion has no way back, so it is `manage`. */
  /* The rail's order, which is also the Activity record's and the Team
     panel's: one sequence across the console rather than three. */
  var SECTIONS = ['ops', 'review', 'scripts', 'reports', 'whatsapp', 'clients', 'campaigns', 'suppliers', 'register', 'services', 'links', 'team', 'activity'];
  /* A part is a pane or a list inside a section, keyed `section.part`. It
     takes its own level where the group set one and its section's where it
     did not, in the page exactly as in `allowed()`, so a group that never
     opened the Parts fold is where it always was. HR letters were a section
     and are `register.hr` now. */
  var PARTS = {
    /* `leads` and `past` are the lead stages and Past (2026-10-03): they
       narrow what the Clients level opens on those records, in the database
       (`client_row_seen`) as here. */
    clients:   ['contacts', 'billing', 'quotes', 'services', 'documents', 'requests', 'calls', 'brand', 'checklists', 'leads', 'past', 'vic'],
    /* WhatsApp (2026-10-10): a send for a report, a feedback request or a
       creator's booking follows the section unless a group shuts it. */
    whatsapp:  ['report', 'feedback', 'booking', 'approval', 'documents'],
    review:    ['sets', 'settings'],
    campaigns: ['campaigns', 'creators', 'finance', 'files_delete'],
    /* Document types (2026-10-07) is granted: an admin's by itself, any
       other group's once set. */
    register:  ['documents', 'hr', 'types'],
    /* A supplier's NRIC and bank details (2026-10-18) are granted (`pay`),
       an admin's by itself. */
    suppliers: ['pay'],
    /* The record is read a tab at a time, so its access is a part per tab.
       `activity_section()` in the database maps a tag to the section the
       console files it under and the read policy asks the part, so the tabs
       here draw exactly what the database will send. */
    activity:  ['ops', 'review', 'scripts', 'reports', 'whatsapp', 'clients', 'campaigns', 'suppliers', 'register', 'hr', 'services', 'links', 'team', 'handbook'],
    /* Operations is the one section whose parts *widen* it rather than
       narrowing it: the team's whole queue, the reports, the templates and
       another person's hours are all more than "work my own tasks". So they
       are granted and never inherited, which `level()` below honours by not
       falling back for them, exactly as `ops_granted()` does in the
       database. A group given `{"ops":"work"}` reads its own work and
       nothing else, today and after somebody adds a group next year. */
    ops:       ['all', 'reports', 'workflows', 'time', 'numbering', 'override', 'outstation'],
    /* Everybody's monthly performance review. Granted and never inherited
       like the four above, and for the same reason: administering the team
       is not reading everybody's scores. The database asks for the master
       code on top of this, every time. */
    team:      ['performance', 'perfadmin', 'settings', 'upgrade', 'invite', 'handbook', 'announce', 'notice', 'analytics', 'personnel', 'hiring', 'sessions', 'scan'],
    /* White label (2026-10-07): granted like the ones above, so an admin
       holds it and any other group only once it is set. So is every act an
       admin alone could take before (2026-10-07, ADMIN PARTS): task
       numbering, moving anybody's task, Performance's company figures,
       settings and removals, business settings, upgrade mode, invitations,
       Handbook files, Transfer client and AI usage. */
    reports:   ['whitelabel', 'transfer', 'ai', 'meta']
  };
  /* The parts that are granted rather than inherited: each opens more than
     its section does, so silence means no. The page's one copy, held equal
     to the database's (access_keys, tier granted) by tests/access.js; the
     Team panel reads it from here (ADspaceAdmin.GRANTED). */
  var OPS_GRANTED = { 'ops.all': 1, 'ops.reports': 1, 'ops.workflows': 1, 'ops.time': 1, 'team.performance': 1,
    'reports.whitelabel': 1, 'ops.numbering': 1, 'ops.override': 1, 'team.perfadmin': 1, 'team.settings': 1,
    'team.upgrade': 1, 'team.invite': 1, 'team.handbook': 1, 'reports.transfer': 1, 'reports.ai': 1,
    'team.announce': 1, 'register.types': 1, 'team.notice': 1, 'reports.meta': 1,
    'campaigns.files_delete': 1, 'clients.vic': 1, 'team.analytics': 1, 'team.personnel': 1, 'team.hiring': 1, 'team.sessions': 1, 'ops.outstation': 1, 'team.scan': 1 };
  var RANK = { none: 0, view: 1, work: 2, manage: 3 };
  function level(key) {
    /* No key is no access, never an exception. A permission check that throws
       takes the whole console down with it, which is what an unnamed key did
       here once; and where it cannot answer it refuses, which is the posture
       the rest of the ladder already states. The admin answer deliberately
       stays *below* this, or a bug reaches only the people without the
       permission to survive it — which is exactly how this one hid. */
    if (!key) return 0;
    if (!me) return 0;
    if (!moduleOn(moduleOf(key))) return 0;
    /* The switches (GROUP SWITCHES, 2026-11-17): `use.ai`, `send.email`
       and `send.whatsapp` answer Full Access where the group's is on, else
       nothing; an admin holds the group's. The portal's switch draws the
       act disabled instead (`gateState`). */
    var sw = SWITCH_KEY[key];
    /* A send by hand and AI answer the group's switch alone (SEND
       SWITCHES, SWITCHED-OFF ACTS, 2026-11-21): a colleague whose group may
       not meets no such act, and one Settings has switched off meets it
       drawn disabled with its reason (`gateState`, `data-gate`). */
    if (sw) return me.is_admin || me.role === 'admin' || Boolean(me[sw]) ? 3 : 0;
    if (me.is_admin || me.role === 'admin') return 3;
    if (key === 'team.analytics' && !analyticsOn()) return 0;
    var acc = me.access || {};
    /* Client billing, creator payments and supplier bank details answer
       only where Billing and bank details is on; the two payment parts follow
       their section. */
    if (SENSITIVE[key] && !me.sensitive_on) return 0;
    var lv = acc[key];
    if (key.indexOf('.') > 0 && !OPS_GRANTED[key]) {
      var sec = acc[key.split('.')[0]];
      /* A tab never exceeds its section (the one rule, 2026-11-17). */
      if (lv == null || SENSITIVE[key] === 2 || (RANK[lv] || 0) > (RANK[sec] || 0)) lv = sec;
    }
    return RANK[lv] || 0;
  }
  var SWITCH_KEY = { 'use.ai': 'ai_on', 'send.email': 'email_on', 'send.whatsapp': 'whatsapp_on' };
  var SENSITIVE = { 'clients.billing': 1, 'campaigns.pay': 2, 'suppliers.pay': 2 };
  /* The portal's switch (Business settings), on unless set off. */
  function portalOn(key) {
    var M = window.ADspaceMoney;
    var v = M && M.setting ? M.setting(key, window.ADspaceClock ? window.ADspaceClock.today() : undefined) : null;
    return v == null || Number(v) === 1;
  }
  /* A Business setting read as on (any figure above 0), its default where
     none is set. */
  function setOn(key) {
    var M = window.ADspaceMoney;
    return Boolean(M && M.setting && Number(M.setting(key, window.ADspaceClock ? window.ADspaceClock.today() : undefined)) > 0);
  }
  /* Whether a stopped act may go now, and why not (SEND SWITCHES,
     SWITCHED-OFF ACTS, 2026-11-21). A send by hand: the portal's switch
     (Settings, Portal: Email, WhatsApp), then the one for sends by hand
     under it (Settings, Messages: Send by email, Send on WhatsApp). AI: the
     portal's switch (Settings, Portal: AI), then the use's daily limit
     (Settings, AI). Bukku: connected. The group's own switch is
     `may('send.email')`, `may('use.ai')`, which hides the act instead. */
  var HAND_KEY = { email: 'client_email_on', whatsapp: 'client_wa_on' };
  var GATE_ON = { on: true, reason: '', title: '' };
  /* A device that travels: a phone or a tablet (no hover, a coarse
     pointer); a laptop's touch screen has hover. The one device test
     (2026-11-25: a trip is recorded from a phone, a desk computer's
     location being wrong). Page-side only: the database cannot tell the
     device, and the accuracy limit refuses most desk readings. */
  var travelMq = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : null;
  function onTravelDevice() { return Boolean(travelMq && travelMq.matches); }
  if (travelMq && travelMq.addEventListener) travelMq.addEventListener('change', function () { gatePaintQueued = false; paintGates(); });
  /* Each AI use as its daily limit names it, one and several. */
  var AI_USE = { caption: ['caption written with AI', 'captions written with AI'],
    draft: ['report draft written with AI', 'report drafts written with AI'],
    check: ['commentary check with AI', 'commentary checks with AI'], next: ['Next batch run', 'Next batch runs'],
    script: ['script written with AI', 'scripts written with AI'], picture: ['scene picture drawn with AI', 'scene pictures drawn with AI'],
    analysis: ['brand analysis with AI', 'brand analyses with AI'], checklist: ['checklist written with AI', 'checklists written with AI'],
    analytics: ['Analytics analysis with AI', 'Analytics analyses with AI'], agent: ['question to the Assistant', 'questions to the Assistant'] };
  /* What the portal learned from a service's own answer (Google Meet,
     Meta, Bukku answering that they are not set up): kept an hour in this
     browser, then asked again by the next press (SWITCHED-OFF ACTS,
     release B). Any answer that is not that refusal lets it go. */
  var LEARN_MS = 3600000;
  function learned(key) {
    try {
      var v = JSON.parse(localStorage.getItem('adspace-gate-off:' + key) || 'null');
      return Boolean(v && Date.now() - v.at < LEARN_MS);
    } catch (e) { return false; }
  }
  function gateLearn(key, off) {
    var was = learned(key);
    try {
      if (off) localStorage.setItem('adspace-gate-off:' + key, JSON.stringify({ at: Date.now() }));
      else localStorage.removeItem('adspace-gate-off:' + key);
    } catch (e) { /* storage refused: the press says it each time */ }
    if (was !== Boolean(off)) paintGatesNow();
  }
  var FN_LEARN = { 'meet-create': ['meet', 'meet-not-set-up'], 'meta-import': ['meta', 'not-connected'], 'bukku-sync': ['bukku', 'bukku-not-set-up'] };
  function learnFrom(name, r) {
    var f = FN_LEARN[name];
    if (!f || !r) return;
    var e = r.data && r.data.error;
    if (e === f[1]) gateLearn(f[0], true);
    else if (!r.error && r.data && !e) gateLearn(f[0], false);
  }
  /* Every call to an edge function is heard here, once, whichever screen
     makes it: `functions` is a getter handing out a new client each time,
     so the getter is wrapped. */
  (function () {
    if (!db) return;
    var d = null, o = db;
    while (o && !d) { d = Object.getOwnPropertyDescriptor(o, 'functions'); o = Object.getPrototypeOf(o); }
    if (!d) return;
    var get = d.get ? function () { return d.get.call(db); } : function () { return d.value; };
    try {
      Object.defineProperty(db, 'functions', { configurable: true, get: function () {
        var f = get();
        if (!f || typeof f.invoke !== 'function' || f.__heard) return f;
        var inv = f.invoke;
        f.invoke = function (name, opts) {
          return Promise.resolve(inv.call(f, name, opts)).then(function (r) { try { learnFrom(name, r); } catch (e) { /* never the call's */ } return r; });
        };
        f.__heard = true;
        return f;
      } });
    } catch (e) { /* a client that cannot be wrapped: the press says it */ }
  })();
  function gateState(key) {
    var L = window.ADspaceWords.line;
    var k = String(key || '');
    /* Several reasons on one act (`whatsapp quotewa`): the first that
       stops it. */
    if (k.indexOf(' ') > 0) {
      var keys = k.split(/\s+/), first = null;
      for (var i = 0; i < keys.length; i++) { var st = gateState(keys[i]); if (!st.on) return st; if (!first) first = st; }
      return first || GATE_ON;
    }
    var base = k.split(':')[0], use = k.split(':')[1];
    if (base === 'phone') return onTravelDevice() ? GATE_ON : { on: false, title: 'Outstation', reason: L.phoneOnly };
    if (base === 'meet') return learned('meet') ? { on: false, title: 'Google Meet', reason: L.meetOff } : GATE_ON;
    if (base === 'meta') {
      if (learned('meta')) return { on: false, title: 'Meta', reason: L.metaOff };
      if (use === 'checks' && !setOn('meta_checks')) return { on: false, title: 'Meta', reason: L.metaChecksOff };
      return GATE_ON;
    }
    if (base === 'quotewa') return setOn('quote_wa_day') ? GATE_ON : { on: false, title: 'WhatsApp', reason: L.quoteWaOff };
    if (base === 'ai') {
      if (!portalOn('ai_on')) return { on: false, title: 'AI', reason: L.aiPortalOff, portal: true };
      var u = use && AI_USE[use] && aiUses && aiUses.uses ? aiUses.uses[use] : null;
      if (u && Number(u.limit) === 0) return { on: false, title: 'AI', reason: L.aiUseOff(AI_USE[use][1]) };
      if (u && Number(u.left) <= 0) return { on: false, title: 'AI', reason: L.aiLimit(Number(u.limit), AI_USE[use]) };
      return GATE_ON;
    }
    if (base === 'bukku') return bukku.connected === false || learned('bukku') ? { on: false, title: 'Bukku', reason: L.bukkuOff } : GATE_ON;
    if (!HAND_KEY[base]) return GATE_ON;
    var title = base === 'email' ? 'Email' : 'WhatsApp';
    if (!portalOn(base + '_on')) return { on: false, title: title, reason: base === 'email' ? L.emailPortalOff : L.whatsappPortalOff, portal: true };
    if (!portalOn(HAND_KEY[base])) return { on: false, title: title, reason: base === 'email' ? L.emailHandOff : L.whatsappHandOff };
    return { on: true, reason: '', title: title };
  }
  /* What the portal sends by itself (Settings, Messages: Automatic emails,
     Automatic WhatsApp), under the portal's switch: never a disabled act,
     since the step still stands; the screen that relies on it warns
     (SWITCHED-OFF ACTS, 2026-11-21). */
  function autoOff(channel) {
    if (!portalOn(channel + '_on')) return { off: true, portal: true };
    return { off: !portalOn(channel === 'email' ? 'auto_email_on' : 'auto_whatsapp_on'), portal: false };
  }
  /* `may('clients')` still reads as it always did and still means the
     everyday level, so nothing that asked the old question has changed its
     meaning; a second argument asks for one of the other three. */
  function may(section, want) {
    return level(section) >= (RANK[want || 'work'] || 2);
  }
  /* A `data-need` ("review.sets:manage") read as `may()` reads it, and a ⋯
     whose every item is withheld or hidden, which is then not drawn. */
  function needOk(need) {
    if (!need) return true;
    var p = String(need).split(':');
    return may(p[0], p[1] || 'work');
  }
  function menuLive(menu) {
    return Boolean(menu) && Array.prototype.some.call(menu.querySelectorAll('.kmenu-item'), function (it) {
      return !it.hidden && (needOk(it.getAttribute('data-need')) ||
        Boolean(window.ADspaceDelReq && window.ADspaceDelReq.liveItem(it)));
    });
  }
  /* Two routes whose name on the screen is not the key in the ladder. The
     Register is one page over two parts of the ladder, the documents and the
     HR letters, which are gated apart: either opens it, and the database's own
     policy decides which rows arrive. My Work is the section the database
     calls `ops`: the route is named for what a person does on it and the
     permission for what it governs, and the mapping lives here rather than
     being spelled out in both vocabularies everywhere. */
  /* Every part a row of Settings answers to (`ADspaceSettings.allowed`,
     kept here since 2026-11-22 so the rail's mark and search ask it before
     js/settings.js is fetched): a colleague holding any of them, or
     WhatsApp or Services at Full Access (WhatsApp templates, Rate card
     wording), Suppliers at Full Access (Supplier emails in Templates;
     2026-11-25), or Performance at View. */
  var SETTINGS_KEYS = ['team.upgrade', 'team.announce', 'team.notice', 'team.settings', 'reports.ai', 'register.types', 'ops.numbering', 'ops.workflows'];
  var SETTINGS_FULL = ['whatsapp', 'services', 'suppliers'];
  function settingsAllowed() {
    return isSystemMe() || SETTINGS_KEYS.some(function (k) { return may(k, 'work'); }) ||
      SETTINGS_FULL.some(function (k) { return may(k, 'manage'); }) || may('team.performance', 'view');
  }
  /* The group's Analytics switch (2026-12-02): `analytics` None in the
     access map shuts Analytics, as `analytics_on()` does; an admin always
     holds it. */
  function analyticsOn() {
    return Boolean(me) && (me.is_admin || me.role === 'admin' || (me.access || {}).analytics !== 'none');
  }
  /* Analytics' tabs (js/analytics.js asks this one copy, ON DEMAND,
     2026-11-22): the trends at Full Access on their sections, the cards
     moved from the Dashboard's Team detail at theirs (`groupCan`). `part`
     asks one of the two alone. */
  function analyticsTab(k, part) {
    if (!analyticsOn()) return false;
    /* Cash flow (2026-12-01): Bukku's copy at Clients: Billing Full control,
       as Payments; neither a trend nor a card moved from the Dashboard. */
    if (k === 'cash') return !part && may('clients.billing', 'manage') && moduleOn('bukku');
    var trends = k === 'sales' ? may('clients', 'manage') && may('clients.leads', 'manage') : k === 'clients' ? may('clients', 'manage') : false;
    var name = k === 'sales' ? 'Sales' : k === 'ops' ? 'Operations' : '', O = window.ADspaceOverview;
    var moved = Boolean(name && O && O.groupCan && O.groupCan(name));
    return part === 'trends' ? Boolean(trends) : part === 'moved' ? moved : Boolean(trends) || moved;
  }
  function sectionAllowed(name) {
    if (name === 'register') return may('register.documents', 'view') || may('register.hr', 'view');
    if (name === 'activity') {
      return may('activity', 'view') || PARTS.activity.some(function (k) {
        return may('activity.' + k, 'view');
      });
    }
    if (name === 'work') return may('ops', 'view');
    /* Team is two jobs gated apart: members and groups, and the monthly
       reviews. Either opens the route; the tab strip shows what is held. */
    /* Hiring is Team's tab (2026-11-16, the user): the granted part, or a
       place on a candidate (Owner, Interviewer), read once beside me(). */
    if (name === 'team') return may('team', 'view') || may('team.performance', 'view') || may('team.assets', 'view');
    /* Hiring is its own section again (HIRING SECTION, 2026-12-09; QR): the
       granted part, or a place on a live candidate. */
    if (name === 'hiring') return hiringOk();
    /* Everybody on the team has a record of their own to read. */
    if (name === 'mine') return Boolean(me && me.id);
    /* Settings (2026-10-10): any colleague holding one of its granted parts. */
    if (name === 'settings') return settingsAllowed();
    /* The Handbook is every colleague's to read (only an admin changes it),
       so it has no level of its own on the ladder. */
    if (name === 'handbook') return Boolean(me && (me.id || me.is_admin)) && moduleOn('handbook');
    /* No access (2026-11-11) is every colleague's last stop. */
    if (name === 'noaccess') return Boolean(me);
    /* The Overview is the start page of a group that oversees something: an
       admin, or a group one of whose cards is allowed (2026-09-28). It has no
       key of its own; each card asks its own, and the Overview asks them all
       (`ADspaceOverview.any`), so Full Access on a section with no card
       (Short Links, Services, Team) never lands on an empty page (audit,
       2026-10-03). Named the Dashboard on the screen (2026-10-11); a group
       may hide it (`overview` No Access in its access map), which only hides
       the page and never opens a card. */
    /* Analytics (2026-10-25): each chart follows its section's access since
       phase 3 (2026-11-13); only its AI analysis is the granted part. */
    if (name === 'analytics') return ['sales', 'clients', 'ops', 'cash'].some(function (k) { return analyticsTab(k); });
    /* The Dashboard is every colleague's (the revamp, 2026-11-13): its Me
       tab is their own work; the group's switch (`overview` No Access) now
       hides only its Team tabs (js/overview.js `teamOk`). A colleague who
       holds no section meets No access, which tells them to ask an admin. */
    if (name === 'overview') return Boolean(me) && SECTIONS.some(function (k) { return may(k, 'view'); });
    return may(name, 'view');
  }

  /* Hide what the person may not use. Nothing here is the control; the
     policies are. This keeps the screen from offering what will be refused.
     Each control names its section or part and level
     (`data-need="clients.billing:work"`), and a control the person may not
     use is hidden by one generated rule (`#accessHide`). */
  function applyAccess() {
    /* The team row has arrived by now, so the account control can stop
       standing in with an address and name the person. */
    paintAcct(actor);
    viewAsBar();
    /* What a Delete at Edit may request (js/delreq.js), read once. */
    if (window.ADspaceDelReq) window.ADspaceDelReq.load();
    /* A View group reads Content Review's access code and sets nothing: the
       item names what it does for the reader (the menu wording sweep,
       2026-11-21). */
    if ($('advancedToggle')) $('advancedToggle').textContent = may('review.settings', 'work') ? 'Set access code' : 'Show access code';
    navItems().forEach(function (b) {
      b.hidden = !sectionAllowed(b.getAttribute('data-section'));
    });
    /* A group whose every route is withheld takes its heading with it: a
       label over nothing is the same fault as a table header over no rows. */
    Array.prototype.forEach.call(document.querySelectorAll('.navgroup'), function (g) {
      g.hidden = !g.querySelector('.navitem:not([hidden])');
    });
    var keys = SECTIONS.slice();
    Object.keys(PARTS).forEach(function (s) {
      PARTS[s].forEach(function (p) { keys.push(s + '.' + p); });
    });
    /* One rule a control the person may not use, written from may() over
       every section and part at every level (the access clean-up,
       2026-11-17: in place of 95 rules typed into css/portal.css). A
       control naming a key no section or part defines is never hidden, so
       it is seen. */
    var rules = [];
    keys.forEach(function (k) {
      ['view', 'work', 'manage'].forEach(function (lv) {
        if (!may(k, lv)) rules.push('[data-need="' + k + ':' + lv + '"]');
      });
    });
    /* A module with no key of its own on the ladder (Bukku, Health) takes
       its marked places with it. */
    if (!moduleOn('bukku')) rules.push('[data-gate~="bukku"]');
    Object.keys(MODS.on).forEach(function (m) { if (!moduleOn(m)) rules.push('[data-module="' + m + '"]'); });
    var sheet = document.getElementById('accessHide');
    if (!sheet) { sheet = document.createElement('style'); sheet.id = 'accessHide'; document.head.appendChild(sheet); }
    sheet.textContent = rules.length ? rules.join(',\n') + ' { display: none !important; }' : '';
    /* No AI for this colleague's group: every Write with AI, the Assistant
       and Draw with AI step away (GROUP SWITCHES, 2026-11-17); the portal's
       switch draws them disabled instead (SWITCHED-OFF ACTS). */
    document.documentElement.classList.toggle('no-ai', !may('use.ai', 'work'));
    paintGatesNow();
    paintScan();
    /* ===== Console search (js/search.js): drawn once the ladder is known. */
    if (window.ADspaceSearch) window.ADspaceSearch.access();
  }
  /* Scan (2026-12-06, QR): the head's way to /scan/ in Scan mode, under a
     finger alone (a phone or a tablet; never a desk, which holds no camera
     to point), for a colleague holding Scan shared equipment. */
  var scanTouch = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : null;
  function paintScan() {
    var b = $('scanOpen');
    if (b) b.hidden = !(me && scanTouch && scanTouch.matches && may('team.scan', 'work'));
  }
  if (scanTouch) {
    if (scanTouch.addEventListener) scanTouch.addEventListener('change', paintScan);
    else if (scanTouch.addListener) scanTouch.addListener(paintScan);
  }

  /* On a narrow desk window the rail is a drawer; under the tab bar it is
     the panel More opens, holding the sections the bar does not. Either
     closes on a pick, on the scrim, and on escape, so it can never be left
     covering the work. */
  var rail = (function () {
    var bar = $('sidebar');
    var scrim = null;

    function shut() {
      bar.classList.remove('is-open');
      if (scrim) { scrim.remove(); scrim = null; }
      var more = $('tabMore');
      if (more) more.setAttribute('aria-expanded', 'false');
      paintTabOn();
    }
    function open() {
      bar.classList.add('is-open');
      scrim = document.createElement('button');
      scrim.className = 'scrim';
      scrim.type = 'button';
      scrim.setAttribute('aria-label', 'Close sections');
      scrim.addEventListener('click', shut);
      document.body.appendChild(scrim);
      var more = $('tabMore');
      if (more && document.documentElement.classList.contains('has-tabbar')) more.setAttribute('aria-expanded', 'true');
      paintTabOn();
    }

    $('navToggle').addEventListener('click', function () {
      bar.classList.contains('is-open') ? shut() : open();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && bar.classList.contains('is-open')) shut();
    });
    bar.addEventListener('click', function (e) {
      if (e.target.closest('.navitem, .railrow')) shut();
    });
    return { open: open, shut: shut, isOpen: function () { return bar.classList.contains('is-open'); } };
  })();

  /* ===== The phone tab bar (the user, 2026-10-09: "a tab bar below on
     mobile / pwa"). On a touch screen narrower than a desk, the foldable
     open as much as shut, and on any window at 640 and under, the rail
     gives way to a bar at the foot: the Dashboard and the sections chosen in
     Arrange sections, else the first four sections this person may
     open, in the rail's order, each one press from the thumb, and More,
     which opens the rest above the bar. Five or fewer with no Activity
     record take the bar whole, with no More. Each section is offered once:
     More lists only what the bar does not. A card that pops up (a ⋯ menu,
     the bell, the account menu, a guide) rises above the bar; a sheet
     covers it, as an iPhone app's sheet does, so no form is left with the
     bar under a thumb. The bar steps away while a field takes the keyboard,
     so it never sits on what is typed. */
  var TAB_WORD = {
    overview: 'Dashboard', analytics: 'Analytics', work: 'My Work', clients: 'Clients', whatsapp: 'Messages', review: 'Review',
    scripts: 'Scripts', campaigns: 'Creators', register: 'Documents', suppliers: 'Suppliers', reports: 'Reports', links: 'Links',
    services: 'Services', team: 'Team', handbook: 'Handbook'
  };
  var TAB_MORE = window.ADspaceIcons.glyph('more');
  var tabMedia = window.matchMedia && window.ADSPACE_TABBAR ? window.matchMedia(window.ADSPACE_TABBAR) : null;
  var tabbed = [];
  /* The person's own order (the user, 2026-10-10: "Add in the phone tab
     bar rearrange"; "mobile tab and web … both sync edits"): one list a
     colleague, kept by `rail_order_set` with a copy in this browser so the
     first paint is theirs. It orders each of the rail's groups (Work,
     Partners, Company; the Overview stays first), a section it does not name after
     in the standard order, and the tab bar takes the rail as it then reads,
     so the web and the phone follow the one arrangement. */
  var railPick = [];
  /* The tab bar's own sections (the user, 2026-11-22: "I want clients to be
     accessible straight from mobile bottom tab"): up to TAB_PICKS the
     colleague turned on in Arrange sections, read in the rail's order after
     the Dashboard; none chosen, the bar takes the first sections the person
     may open. One function (`tabPick`) decides the bar and the sheet's
     switches alike, so the two never disagree (2026-11-22: the sheet marked
     My Work, Content Review and Video Scripts while the bar held Reports). */
  /* The bar keeps its own order (the user, 2026-11-22: "If I want clients
     to be at the middle, it's not possible now"): `railTabs` is the bar's
     tabs as the person arranged them, the Dashboard (`overview`) among
     them in any place, up to TAB_PICKS sections beside it; More is always
     last. A choice kept before the order (the sections alone) reads as the
     Dashboard first, then its sections in the rail's order. */
  var railTabs = [];
  var TAB_PICKS = 3;
  var railStd = null;
  var tabRoom = 4;
  /* `keys`: the sections the person may open, in the rail's order; `ov`:
     the Dashboard is drawn. Answers the bar's keys in the bar's order. */
  function tabPick(keys, room, chosen, ov) {
    var on = [], n = 0;
    (chosen || []).forEach(function (k) {
      if (k === 'overview') { if (ov) on.push(k); }
      else if (keys.indexOf(k) > -1 && n < TAB_PICKS) { on.push(k); n++; }
    });
    if (n) return on;
    return (ov ? ['overview'] : []).concat(keys.slice(0, Math.max(0, room)));
  }
  function tabsOf(list, order) {
    var l = strs(list).filter(function (k, i, a) { return a.indexOf(k) === i; });
    if (!l.length || l.indexOf('overview') > -1) return l.slice(0, TAB_PICKS + 1);
    var o = order || [];
    l.sort(function (x, y) { var ix = o.indexOf(x), iy = o.indexOf(y); return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy); });
    return ['overview'].concat(l.slice(0, TAB_PICKS));
  }
  function railFlat() {
    return [].concat.apply([], railGroups().map(function (g) {
      return Array.prototype.map.call(g.querySelectorAll('.navitem[data-section]'), function (b) { return b.getAttribute('data-section'); });
    }));
  }
  function railKey() { return me && me.id ? 'adspace-rail:' + me.id : ''; }
  function railGroups() {
    return Array.prototype.filter.call(document.querySelectorAll('#sidebar .navgroup'), function (g) {
      return g.querySelector('.sidebar-label');
    });
  }
  function applyRail(list) {
    var groups = railGroups();
    if (!railStd) railStd = groups.map(function (g) {
      return Array.prototype.map.call(g.querySelectorAll('.navitem[data-section]'), function (b) { return b.getAttribute('data-section'); });
    });
    groups.forEach(function (g, n) {
      var std = railStd[n] || [];
      var want = (list || []).filter(function (k) { return std.indexOf(k) > -1; });
      std.forEach(function (k) { if (want.indexOf(k) < 0) want.push(k); });
      want.forEach(function (k) {
        var b = g.querySelector('.navitem[data-section="' + k + '"]');
        if (b) g.appendChild(b);
      });
    });
  }
  function strs(list) { return (Array.isArray(list) ? list : []).filter(function (k) { return typeof k === 'string'; }); }
  /* The browser's copy (`adspace-rail:{id}`) is `{sections, tabs}`; a
     copy kept before the tab bar was chosen is the order alone. */
  function keepRail(list, tabs) {
    railPick = strs(list);
    applyRail(railPick);
    railTabs = tabsOf(tabs, railFlat());
    var k = railKey();
    if (!k) return;
    try {
      if (railPick.length || railTabs.length) localStorage.setItem(k, JSON.stringify({ sections: railPick, tabs: railTabs }));
      else localStorage.removeItem(k);
    } catch (e) {}
  }
  function loadRail() {
    var k = railKey();
    var kept = [], keptTabs = [];
    if (k) {
      try {
        var v = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(v)) kept = v;
        else if (v && typeof v === 'object') { kept = v.sections; keptTabs = v.tabs; }
      } catch (e) {}
    }
    keepRail(kept, keptTabs);
    db.rpc('rail_order_mine').then(function (r) {
      if (r.error || !r.data || r.data.error || !Array.isArray(r.data.sections)) return;
      var was = railPick.join(',') + '|' + railTabs.join(',');
      keepRail(r.data.sections, Array.isArray(r.data.tabs) ? r.data.tabs : railTabs);
      if (meLoaded && was !== railPick.join(',') + '|' + railTabs.join(',')) paintTabbar();
    }).catch(function () {});
  }
  function tabbarOn() { return Boolean(tabMedia && tabMedia.matches); }
  /* The iPhone Duo's front screen keeps Safari's own controls in a column
     at its right, so the page is narrower than the screen: there the bar
     stands upright at the right edge, in that column's line (the user,
     2026-10-27: "it should be at the right as portrait tabs"). The head
     script's `ADSPACE_TABSIDE` decides it before first paint. */
  function sideOn() { return tabbarOn() && typeof window.ADSPACE_TABSIDE === 'function' && window.ADSPACE_TABSIDE(); }
  function wearBar() {
    document.documentElement.classList.toggle('has-tabbar', tabbarOn());
    document.documentElement.classList.toggle('tabbar-side', sideOn());
    shellLine();
  }
  /* The app shell (css/portal.css): under the tab bar the console's content
     is the page's one scroll owner, so the confidentiality line, which
     scrolls away with the page, stands at the top of that content; signed
     out, or at a desk, it stands above the console, where the page put it. */
  function shellLine() {
    var line = $('confLine'), con = $('console'), main = con && con.querySelector('.console-main');
    if (!line || !main) return;
    var inShell = tabbarOn() && !con.hidden;
    if (inShell && line.parentNode !== main) main.insertBefore(line, main.firstChild);
    else if (!inShell && line.parentNode === main) document.body.insertBefore(line, document.body.firstChild);
  }
  if (window.MutationObserver && $('console')) new MutationObserver(shellLine).observe($('console'), { attributes: true, attributeFilter: ['hidden'] });
  function paintTabbar() {
    var bar = $('tabBar');
    if (!bar) return;
    wearBar();
    var open = navItems().filter(function (b) { return !b.hidden; });
    /* Analytics is an occasional tool: it waits under More, never a tab,
       however few sections the person holds (2026-10-25, review 3). */
    var isAn = function (b) { return b.getAttribute('data-section') === 'analytics'; };
    var main = open.filter(function (b) { return !isAn(b); });
    /* Arrange sections, Settings and the Activity record are marks at the
       rail's foot, so the bar holds sections alone. */
    /* The rail's foot (the Handbook's mark, Settings', the Activity
       record's) is reached through More, so More is drawn whenever one
       of them is (2026-11-11). */
    var foot = ['handbookOpen', 'settingsOpen', 'delReqOpen', 'activityOpen'].some(function (id) { var m = $(id); return m && !m.hidden; });
    var room = main.length < open.length || foot ? Math.min(4, main.length) : open.length <= 5 ? 5 : 4;
    /* The bar is the person's own, in their order (`tabPick`): the
       Dashboard in its place, a section they can no longer open left out;
       none chosen, the Dashboard first, then the rail's first sections. */
    var isOv = function (b) { return b.getAttribute('data-section') === 'overview'; };
    var ov = main.filter(isOv);
    var rest = main.filter(function (b) { return !isOv(b); });
    tabRoom = room - ov.length;
    var keys = tabPick(rest.map(function (b) { return b.getAttribute('data-section'); }), tabRoom, railTabs, ov.length > 0);
    var tabs = keys.map(function (k) { return main.filter(function (b) { return b.getAttribute('data-section') === k; })[0]; });
    var more = open.length > tabs.length || foot || !tabs.length;
    var edit = $('railEdit');
    if (edit) edit.hidden = !(open.length > 2);
    tabbed = tabs.map(function (b) { return b.getAttribute('data-section'); });
    navItems().forEach(function (b) {
      b.classList.toggle('is-tabbed', tabbed.indexOf(b.getAttribute('data-section')) > -1);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.navgroup'), function (g) {
      g.classList.toggle('is-tabbed', !g.querySelector('.navitem:not([hidden]):not(.is-tabbed)'));
    });
    var sign = tabbed.join(',') + (more ? ',more' : '');
    if (sign === bar.getAttribute('data-sign')) { paintTabOn(); return; }
    bar.setAttribute('data-sign', sign);
    bar.innerHTML = '<span class="tabbar-thumb is-snap is-none" aria-hidden="true"></span>' + tabs.map(function (b) {
      var name = b.getAttribute('data-section');
      var glyph = b.querySelector('svg');
      return '<button class="tabbar-tab" type="button" data-tab="' + esc(name) + '">' +
        (glyph ? glyph.outerHTML : '') + '<span class="tabbar-word">' + esc(TAB_WORD[name] || name) + '</span></button>';
    }).join('') + (more
      ? '<button class="tabbar-tab" id="tabMore" type="button" data-tab="more" aria-haspopup="true" aria-expanded="false" aria-controls="sidebar">' +
        TAB_MORE + '<span class="tabbar-word">More</span></button>'
      : '');
    bar.style.setProperty('--tabs', String(tabs.length + (more ? 1 : 0)));
    bar.hidden = !tabs.length && !more;
    paintTabOn();
    paintTabDot();
    paintPayWaiting();
    setDelReq(delReqWaiting);
  }
  /* The chosen tab's fill is one surface (`.tabbar-thumb`) laid on the tab
     chosen, sliding there as the choice moves (the user, 2026-10-11: "allow
     the selected … button to slide around left right"); a first placement,
     a change of size and no tab chosen snap. `x` lays it under a finger
     drawn along the bar instead, centred on the finger within the bar: the
     finger's x, or its y where the bar stands upright (`tabbar-side`). */
  function upright() { return document.documentElement.classList.contains('tabbar-side'); }
  function placeThumb(snap, x) {
    var bar = $('tabBar');
    var th = bar && bar.querySelector('.tabbar-thumb');
    if (!th) return;
    var on = bar.querySelector('.tabbar-tab.is-on');
    var any = bar.querySelector('.tabbar-tab');
    if (!any || !any.offsetWidth) return;
    var up = upright(), box = bar.getBoundingClientRect();
    var w = up ? any.offsetHeight : any.offsetWidth, left;
    if (x != null) {
      var pad = up ? any.offsetTop : any.offsetLeft;
      left = up ? Math.max(pad, Math.min(x - box.top - bar.clientTop - w / 2, bar.clientHeight - pad - w))
        : Math.max(pad, Math.min(x - box.left - bar.clientLeft - w / 2, bar.clientWidth - pad - w));
    } else if (on) {
      left = up ? on.offsetTop : on.offsetLeft;
    } else {
      th.classList.add('is-none');
      return;
    }
    if (snap || th.classList.contains('is-none') || !th.__placed) th.classList.add('is-snap');
    th.style.setProperty('--tw', w + 'px');
    th.style.setProperty('--tx', left + 'px');
    th.classList.remove('is-none');
    th.__placed = true;
    if (th.classList.contains('is-snap')) {
      void th.offsetWidth;
      requestAnimationFrame(function () { th.classList.remove('is-snap'); });
    }
  }
  /* My Work's red dot (the user, 2026-10-11): something waits on you there
     (an extension asked of you, a report to review, a draft or a request
     to answer: My Work's Waiting for you), as My Work last read it. */
  var tabWaiting = 0;
  function paintTabDot() {
    /* The rail's Dashboard row counts it too, where Waiting for you
       stands since the revamp (2026-11-13). */
    var row = document.querySelector('.navitem[data-section="overview"]');
    if (row) {
      var n = row.querySelector('.nav-n');
      if (tabWaiting && !n) { n = document.createElement('b'); n.className = 'nav-n'; row.appendChild(n); }
      if (n && !tabWaiting) n.remove();
      else if (n) { n.textContent = String(tabWaiting); n.setAttribute('aria-label', tabWaiting + ' waiting for you'); }
    }
    var bar = $('tabBar');
    var t = bar && bar.querySelector('.tabbar-tab[data-tab="overview"]');
    if (!t) return;
    var dot = t.querySelector('.tabbar-dot');
    if (tabWaiting && !dot) {
      dot = document.createElement('span');
      dot.className = 'tabbar-dot';
      dot.innerHTML = '<span class="sr">, ' + tabWaiting + ' waiting for you</span>';
      t.appendChild(dot);
    } else if (dot && !tabWaiting) dot.remove();
    else if (dot) dot.querySelector('.sr').textContent = ', ' + tabWaiting + ' waiting for you';
  }
  /* Creator payment details waiting for a decision (the user, 2026-11-13:
     "it doesnt prompt notification … could it have like a reddot"): the
     Creator Campaigns row and the Creators tab count them, red, read once
     on sign-in and again whenever the Creators List reads them. */
  var payWaiting = 0;
  function paintPayWaiting() {
    var word = 'Payment details to review: ' + payWaiting;
    var row = document.querySelector('.navitem[data-section="campaigns"]');
    if (row) {
      var n = row.querySelector('.nav-n');
      if (payWaiting && !n) { n = document.createElement('b'); n.className = 'nav-n is-err'; row.appendChild(n); }
      if (n && !payWaiting) n.remove();
      else if (n) { n.textContent = String(payWaiting); n.setAttribute('aria-label', word); }
    }
    var tab = $('tabRoster');
    if (tab) {
      var c = tab.querySelector('.tab-n');
      if (payWaiting && !c) { c = document.createElement('span'); c.className = 'tab-n is-err'; tab.appendChild(c); }
      if (c && !payWaiting) c.remove();
      else if (c) { c.textContent = String(payWaiting); c.setAttribute('aria-label', word); }
    }
    var bar = $('tabBar');
    var t = bar && bar.querySelector('.tabbar-tab[data-tab="campaigns"]');
    if (!t) return;
    var dot = t.querySelector('.tabbar-dot');
    if (payWaiting && !dot) {
      dot = document.createElement('span');
      dot.className = 'tabbar-dot';
      dot.innerHTML = '<span class="sr"></span>';
      t.appendChild(dot);
    }
    if (dot && !payWaiting) dot.remove();
    else if (dot) dot.querySelector('.sr').textContent = ', ' + word;
  }
  function setPayWaiting(states) {
    var n = 0;
    Object.keys(states || {}).forEach(function (k) { if (states[k] === 'pending') n++; });
    payWaiting = n;
    paintPayWaiting();
  }
  function readPayWaiting() {
    if (!may('campaigns.creators', 'view')) return;
    db.rpc('creator_pay_states').then(function (r) { if (!r.error) setPayWaiting(r.data); }).catch(function () {});
  }
  /* The chosen tab is the section on screen; one the bar does not hold
     chooses More, as an iPhone app does. My records (the account menu)
     chooses none. */
  function paintTabOn() {
    var bar = $('tabBar');
    if (!bar) return;
    var moreOpen = rail && rail.isOpen() && document.documentElement.classList.contains('has-tabbar');
    var inBar = tabbed.indexOf(section) > -1;
    Array.prototype.forEach.call(bar.querySelectorAll('.tabbar-tab'), function (t) {
      var name = t.getAttribute('data-tab');
      var on = moreOpen ? name === 'more'
        : name === 'more' ? (!inBar && section !== 'mine' && (section === 'settings' || navItems().some(function (b) { return !b.hidden && b.getAttribute('data-section') === section; })))
        : name === section;
      t.classList.toggle('is-on', on);
      if (on && name !== 'more') t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    placeThumb(false);
  }
  (function () {
    var bar = $('tabBar');
    if (!bar) return;
    /* A finger drawn along the bar carries the chosen fill with it, the tab
       under it read in ink; let go, and the tab it rests on is pressed. A
       press that barely moves is an ordinary tap. */
    var drag = null, swallow = false;
    /* Along the bar: across it at the foot, down it where it stands upright. */
    function along(e) { return upright() ? e.clientY : e.clientX; }
    function tabAt(x) {
      var best = null, gap = Infinity, up = upright();
      Array.prototype.forEach.call(bar.querySelectorAll('.tabbar-tab'), function (t) {
        var r = t.getBoundingClientRect(), d = Math.abs(x - (up ? r.top + r.height / 2 : r.left + r.width / 2));
        if (d < gap) { gap = d; best = t; }
      });
      return best;
    }
    function nearOnly(t) {
      Array.prototype.forEach.call(bar.querySelectorAll('.tabbar-tab'), function (x) { x.classList.toggle('is-near', x === t); });
    }
    /* My Work held down adds a task (the user, 2026-10-11: quick actions):
       half a second still under the finger opens My Work with Add task's
       sheet, and the tap that would follow is swallowed. A move or a lift
       before then is a tap or a drag as ever. */
    var hold = null;
    function letGo() { if (hold) { clearTimeout(hold); hold = null; } }
    bar.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag = { id: e.pointerId, x: along(e), moved: false };
      letGo();
      var t = e.target.closest && e.target.closest('.tabbar-tab[data-tab="work"]');
      if (t && window.ADspaceOps && ADspaceOps.add && may('ops', 'work')) {
        hold = setTimeout(function () {
          hold = null;
          if (!drag || drag.moved) return;
          drag = null;
          swallow = true;
          setTimeout(function () { swallow = false; }, 600);
          if (navigator.vibrate) { try { navigator.vibrate(10); } catch (x) {} }
          if (rail.isOpen()) rail.shut();
          if (!t.classList.contains('is-on')) visitSection('work');
          setTimeout(function () { ADspaceOps.add(); }, 0);
        }, 500);
      }
    });
    bar.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest('.tabbar-tab')) e.preventDefault(); });
    bar.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.abs(along(e) - drag.x) < 8) return;
      letGo();
      if (!drag.moved) {
        drag.moved = true;
        bar.classList.add('is-drag');
        try { bar.setPointerCapture(e.pointerId); } catch (x) {}
      }
      placeThumb(true, along(e));
      nearOnly(tabAt(along(e)));
    });
    function endDrag(e, go) {
      if (!drag || e.pointerId !== drag.id) return;
      var was = drag;
      drag = null;
      if (!was.moved) return;
      bar.classList.remove('is-drag');
      nearOnly(null);
      try { bar.releasePointerCapture(e.pointerId); } catch (x) {}
      swallow = true;
      setTimeout(function () { swallow = false; }, 0);
      var t = go ? tabAt(along(e)) : null;
      if (t && !t.classList.contains('is-on')) choose(t);
      else placeThumb(false);
    }
    bar.addEventListener('pointerup', function (e) { letGo(); endDrag(e, true); });
    bar.addEventListener('pointercancel', function (e) { letGo(); endDrag(e, false); });
    if (window.ResizeObserver) new ResizeObserver(function () { placeThumb(true); }).observe(bar);
    /* The bar never shrinks or moves on scroll (the user, 2026-12-01: "keep
       bar fixed"): iOS drew a resizing fixed bar away from its foot. */
    function choose(t) {
      var name = t.getAttribute('data-tab');
      if (name === 'more') { rail.isOpen() ? rail.shut() : rail.open(); return; }
      if (rail.isOpen()) rail.shut();
      railPress(name);
    }
    bar.addEventListener('click', function (e) {
      if (swallow) { e.preventDefault(); e.stopPropagation(); return; }
      var t = e.target.closest('.tabbar-tab');
      if (t) choose(t);
    });
    /* Arrange sections (the rail's foot; under the tab bar, More's): the
       rail's groups as lists, each section dragged by its grip (or moved
       with the arrow keys on it) within its group, and a switch a row for
       the tab bar: on for the sections the bar holds (the first ones while
       none is chosen, following a drag), up to TAB_PICKS, a fourth refused
       on its row. Over them, the Tab bar order group: the bar's tabs in the bar's
       order, the Dashboard among them, moved the same way (2026-11-22); a
       section turned on joins its end, turned off leaves it. Save keeps the
       order and the bar for the rail and the bar alike; Reset puts the
       standard back in the sheet. */
    var roTabs = null;
    var RO_X = window.ADspaceIcons.glyph('x');
    var RO_GRIP = window.ADspaceIcons.glyph('handle');
    var roBox = null;
    function roSheet() {
      if (roBox) return roBox;
      roBox = document.createElement('div');
      roBox.className = 'sheet'; roBox.id = 'railSheet'; roBox.hidden = true;
      roBox.innerHTML = '<div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="railSheetH" data-narrow="560">' +
        '<div class="sheet-head"><h3 id="railSheetH">Arrange sections</h3>' +
        '<button class="iconbtn" type="button" data-a="x" aria-label="Close">' + RO_X + '</button></div>' +
        '<div class="sheet-body"><div id="railLists"></div><div class="msg ro-msg" id="railMsg" role="status"></div></div>' +
        '<div class="sheet-foot">' +
          '<button class="btn btn-primary" type="button" id="railSave">Save</button>' +
          '<button class="btn" type="button" id="railReset">Reset</button>' +
          '<button class="btn btn-quiet" type="button" id="railCancel">Cancel</button>' +
        '</div></div>';
      document.body.appendChild(roBox);
      roBox.querySelector('[data-a="x"]').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('railCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
      $('railReset').addEventListener('click', function () { roTabs = null; roFill(railStd ? [].concat.apply([], railStd) : []); });
      $('railSave').addEventListener('click', roSave);
      var lists = $('railLists');
      /* A switch turns a section on or off for the tab bar; turned on past
         TAB_PICKS it stays off and its row says why. */
      lists.addEventListener('click', function (e) {
        var sw = e.target.closest('.ro-switch');
        if (!sw) return;
        var row = sw.closest('.ro-row'), k = row.getAttribute('data-k');
        if (!roTabs) roTabs = roShown();
        var at = roTabs.indexOf(k);
        Array.prototype.forEach.call(lists.querySelectorAll('.ro-why'), function (w) { w.textContent = ''; });
        if (at > -1) roTabs.splice(at, 1);
        else if (roTabs.filter(function (x) { return x !== 'overview'; }).length >= TAB_PICKS) { row.querySelector('.ro-why').textContent = 'The tab bar holds up to three sections. Turn one off first.'; return; }
        else roTabs.push(k);
        roMarks();
      });
      /* The drag: a press on a grip carries its row; the row moves before
         the first row whose middle is below the hand, within its own list. */
      var drag = null;
      lists.addEventListener('pointerdown', function (e) {
        var g = e.target.closest('.ro-grip');
        if (!g || (e.pointerType === 'mouse' && e.button !== 0)) return;
        e.preventDefault();
        var row = g.closest('.ro-row');
        drag = { row: row, list: row.parentNode, id: e.pointerId };
        row.classList.add('is-drag');
        try { g.setPointerCapture(e.pointerId); } catch (x) {}
      });
      lists.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var rows = Array.prototype.filter.call(drag.list.children, function (r) { return r !== drag.row; });
        var before = null;
        for (var i = 0; i < rows.length; i++) {
          var q = rows[i].getBoundingClientRect();
          if (e.clientY < q.top + q.height / 2) { before = rows[i]; break; }
        }
        if (before !== drag.row.nextElementSibling || (!before && drag.list.lastElementChild !== drag.row)) {
          drag.list.insertBefore(drag.row, before);
          roMarks(drag.list);
        }
      });
      function drop() {
        if (!drag) return;
        drag.row.classList.remove('is-drag');
        var moved = drag.list;
        drag = null;
        roMarks(moved);
      }
      lists.addEventListener('pointerup', drop);
      lists.addEventListener('pointercancel', drop);
      lists.addEventListener('keydown', function (e) {
        var g = e.target.closest('.ro-grip');
        if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        var row = g.closest('.ro-row');
        if (e.key === 'ArrowUp' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
        else if (e.key === 'ArrowDown' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
        else return;
        g.focus();
        roMarks(row.parentNode);
      });
      return roBox;
    }
    function roFill(order) {
      var lists = $('railLists');
      lists.innerHTML = '<section class="fsec ro-sec ro-bar"><h4 class="fsec-h"><span id="roHtab">Tab bar order</span></h4>' +
        '<div class="ro-list ro-tablist" id="roTabList" role="list" aria-labelledby="roHtab"></div></section>' + railGroups().map(function (g, n) {
        var label = g.querySelector('.sidebar-label');
        var items = Array.prototype.filter.call(g.querySelectorAll('.navitem[data-section]'), function (b) { return !b.hidden; });
        if (order) items.sort(function (x, y) {
          var ix = order.indexOf(x.getAttribute('data-section')), iy = order.indexOf(y.getAttribute('data-section'));
          return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy);
        });
        if (!items.length) return '';
        return '<section class="fsec ro-sec"><h4 class="fsec-h"><span id="roH' + n + '">' + esc(label ? label.textContent.trim() : '') + '</span><small aria-hidden="true">Tab bar</small></h4>' +
          '<div class="ro-list" role="list" aria-labelledby="roH' + n + '">' + items.map(function (b) {
            var k = b.getAttribute('data-section'), w = b.querySelector('span'), glyph = b.querySelector('svg');
            var name = (w && w.textContent.trim()) || k;
            return '<div class="ro-row" role="listitem" data-k="' + esc(k) + '">' +
              '<span class="ro-glyph">' + (glyph ? glyph.outerHTML : '') + '</span>' +
              '<span class="ro-name">' + esc(name) + '</span>' +
              '<button class="switch ro-switch" type="button" role="switch" aria-checked="false" aria-label="' + esc(name) + ' in the tab bar"></button>' +
              '<button class="iconbtn ro-grip" type="button" aria-label="Move ' + esc(name) + '" aria-keyshortcuts="ArrowUp ArrowDown">' + RO_GRIP + '</button>' +
              '<span class="msg err ro-why" role="status"></span></div>';
          }).join('') + '</div></section>';
      }).join('');
      roMarks();
    }
    /* The bar's tabs in the bar's order, decided as the bar decides them
       (`tabPick`): the person's arrangement, else the Dashboard, then the
       first rows as the sheet reads them. */
    function roOv() { return navItems().some(function (b) { return !b.hidden && b.getAttribute('data-section') === 'overview'; }); }
    function roShown() {
      return tabPick(roOrder(), tabRoom, roTabs || [], roOv());
    }
    /* A row of the Tab bar order group: the section's glyph and name, its grip. */
    function roTabRow(k) {
      var b = document.querySelector('.navitem[data-section="' + k + '"]');
      var w = b && b.querySelector('span'), glyph = b && b.querySelector('svg');
      var name = (w && w.textContent.trim()) || k;
      return '<div class="ro-row ro-tabrow" role="listitem" data-t="' + esc(k) + '">' +
        '<span class="ro-glyph">' + (glyph ? glyph.outerHTML : '') + '</span>' +
        '<span class="ro-name">' + esc(name) + '</span>' +
        '<button class="iconbtn ro-grip" type="button" aria-label="Move ' + esc(name) + ' in the tab bar" aria-keyshortcuts="ArrowUp ArrowDown">' + RO_GRIP + '</button></div>';
    }
    /* After a change: a move inside the Tab bar order group is the bar's new
       order; anything else redraws the group from the bar as it now reads.
       The switches follow either way. */
    function roMarks(moved) {
      var tl = $('roTabList');
      var on;
      if (moved && moved === tl) {
        roTabs = Array.prototype.map.call(tl.querySelectorAll('.ro-tabrow'), function (r) { return r.getAttribute('data-t'); });
        on = roTabs;
      } else {
        on = roShown();
        if (tl && on.join(',') !== Array.prototype.map.call(tl.querySelectorAll('.ro-tabrow'), function (r) { return r.getAttribute('data-t'); }).join(',')) {
          tl.innerHTML = on.map(roTabRow).join('');
        }
      }
      Array.prototype.forEach.call($('railLists').querySelectorAll('.ro-row[data-k]'), function (r) {
        r.querySelector('.ro-switch').setAttribute('aria-checked', String(on.indexOf(r.getAttribute('data-k')) > -1));
      });
    }
    function roOrder() {
      return Array.prototype.map.call($('railLists').querySelectorAll('.ro-row[data-k]'), function (r) { return r.getAttribute('data-k'); });
    }
    function roSave() {
      var btn = $('railSave'), m = $('railMsg');
      var list = roOrder();
      var std = [].concat.apply([], railStd || []).filter(function (k) { return list.indexOf(k) > -1; });
      var send = list.join(',') === std.join(',') ? [] : list;
      /* A choice the standard would make anyway is kept as none, so the
         bar goes on following the order. */
      var tabs = roTabs ? roShown() : [];
      if (tabs.join(',') === tabPick(list, tabRoom, [], roOv()).join(',')) tabs = [];
      var tabsMoved = tabs.join(',') !== railTabs.join(',');
      m.textContent = ''; m.className = 'msg ro-msg';
      btn.disabled = true;
      var said = function (r) {
        return r.error ? (/PGRST202|Could not find the function/i.test((r.error.code || '') + ' ' + (r.error.message || ''))
          ? window.ADspaceWords.line.notYet : 'Not saved. Please try again.')
          : (r.data && r.data.error) ? 'Not saved. Please try again.' : '';
      };
      db.rpc('rail_order_set', { p_sections: send }).then(function (r) {
        var why = said(r);
        if (why || !tabsMoved) return { why: why };
        keepRail(send, railTabs);
        return db.rpc('rail_tabs_set', { p_tabs: tabs }).then(function (t) { return { why: said(t) }; });
      }).then(function (o) {
        btn.disabled = false;
        if (o.why) { m.textContent = o.why; m.className = 'msg ro-msg err'; paintTabbar(); return; }
        keepRail(send, tabs);
        paintTabbar();
        window.ADspaceSheet.clean();
        window.ADspaceSheet.close();
      }).catch(function () { btn.disabled = false; m.textContent = 'Not saved. Please try again.'; m.className = 'msg ro-msg err'; });
    }
    var edit = $('railEdit');
    if (edit) edit.addEventListener('click', function () {
      if (rail.isOpen()) rail.shut();
      roSheet();
      $('railMsg').textContent = '';
      roTabs = railTabs.length ? railTabs.slice() : null;
      roFill(null);
      if (roTabs) roTabs = roShown();
      window.ADspaceSheet.show(roBox, { opener: tabbarOn() ? $('tabMore') : edit });
    });
    function follow() {
      var was = document.documentElement.classList.contains('has-tabbar');
      var side = upright();
      if ((was !== tabbarOn() || side !== sideOn()) && rail.isOpen()) rail.shut();
      paintTabbar();
    }
    if (tabMedia) {
      if (tabMedia.addEventListener) tabMedia.addEventListener('change', follow);
      else if (tabMedia.addListener) tabMedia.addListener(follow);
    }
    /* Turned or unfolded, the bar follows the page's new shape. */
    window.addEventListener('resize', function () { if (upright() !== sideOn()) follow(); });
    wearBar();
    /* The keyboard: a field that takes typing hides the bar under a finger,
       and it returns once nothing is typed in. A select, a date or a time
       opens the system's own picker and leaves the bar where it is: the card
       above it moved while the calendar was open and jumped back under the
       finger reaching for its button (2026-10-15). */
    var touch = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
    var typingOff = 0;
    function typing(el) {
      if (!el || !el.matches) return false;
      if (el.isContentEditable || el.matches('textarea')) return true;
      return el.matches('input') && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden|date|time|datetime-local|month|week)$/i.test(el.type || '');
    }
    document.addEventListener('focusin', function (e) {
      if (!touch || !touch.matches || !typing(e.target)) return;
      clearTimeout(typingOff);
      document.body.classList.add('is-typing');
    });
    document.addEventListener('focusout', function () {
      clearTimeout(typingOff);
      typingOff = setTimeout(function () {
        if (!typing(document.activeElement)) document.body.classList.remove('is-typing');
      }, 120);
    });
  })();

  /* Which section of the console is on screen. The rail decides; neither
     section knows the other exists, which is the point of the shell. */
  /* Clients is the root of the model: a content set and a campaign both hang
     off one, so the console opens on the list rather than on work whose owner
     has not been established yet. */
  var section = 'clients';
  var SECTION_TITLE = {
    overview: 'Dashboard',
    analytics: 'Analytics',
    clients: 'Clients',
    whatsapp: 'Messages',
    work: 'My Work',
    review: 'Content Review',
    scripts: 'Video Scripts',
    campaigns: 'Creators',
    links: 'Short Links',
    register: 'Documents',
    suppliers: 'Suppliers',
    reports: 'Reports',
    services: 'Services',
    team: 'Team',
    hiring: 'Hiring',
    handbook: 'Handbook',
    noaccess: 'No access',
    mine: 'My records',
    settings: 'Settings'
  };
  /* WHAT EACH SECTION IS FOR, in one line, while the team is new to it.
     This portal carries no explanatory copy, and the user asked for exactly
     this on 2026-09-22: the portal is opening to the whole team and most of
     them do not yet know what the sections are. So it is the instruction
     pattern the creator page and the draft step already use: the line opens
     by itself the first three times a section is entered and then retires
     behind its `?` in the command bar, where anybody can open it again. Not
     a `title`, because a tooltip is unreachable on a phone. */
  /* ONE LINE A ROUTE, IN OFFICIAL REGISTER: what the section holds and what
     it is for, and nothing about how to use it. The first pass wrote two
     sentences a route, half of them naming the panes inside a record, which
     is an explanation of the product rather than of the section. The user
     sent them back on 2026-09-22 as too long; each is one sentence now. */
  var INTRO = {
    overview:  'Your own work today, and the figures of each section you manage.',
    analytics: 'Trends across sales, clients and operations: what changed and what to expect next.',
    clients:   'Every client and lead, from first enquiry to active engagement.',
    whatsapp:  'Every WhatsApp message and email the portal has sent, and the delivery status of each.',
    work:      'Tasks owed to clients and to the team, ordered by when they are due.',
    review:    'Content sets prepared for client approval.',
    scripts:   'Video scripts by content month, published to the client and used by the crew on the shoot.',
    campaigns: 'Creator campaigns, from selection through to posting.',
    links:     'Short links for slides, print and QR codes, served from ' + AGENCY.link_domain + '.',
    register:  'Every document issued through the portal, and its reference.',
    suppliers: 'The suppliers ' + AGENCY.trading_name + ' pays, and the details each one submitted.',
    reports:   'Client reports, from first draft to the version the client reads.',
    services:  'The Rate Card every quotation is priced from.',
    team:      'Colleagues, their reviews, the company\'s assets and health check-ins.',
    hiring:    'Candidates, from application to their first day.',
    handbook:  'The Employee Handbook, SOPs, policies and templates the team works by.',
    noaccess:  'The sections your account can open.',
    mine:      'Your own reviews, recognitions, HR Letters and health check-ins.',
    settings:  'The agency profile, portal switches, business figures and templates.'
  };
  var INTRO_SHOWS = 3;
  /* FIRST-VISIT GUIDES (js/guide.js; the user, 2026-10-07: first time users
     do not know what each section is for). Two or three steps a section,
     each on a control the section draws; a step whose control this person
     cannot see is left out. Opened once by itself, and again from the ⓘ. */
  /* Each guide's places on the screen, in the order of its steps. The words
     are the template store's (restructure release 16, `guide.{key}`): the
     guide's name its subject and a step a paragraph, read once signed in
     (`ADspaceTpl.set('guide')`, `guideWords`). Nothing is offered until
     they are read; a step with no paragraph is left out. */
  var GUIDE_AT = {
    analytics: { at: [
      '#anlTabs',
      '#anlPeriod',
      '.anl-changed'] },
    overview: { at: [
      '#ovwToday .ovw-today-row',
      '#ovwAsk',
      '#ovwPages',
      '#ovwPeriod',
      '#ovwLead',
      '#ovwAttention .ovw-att-row'] },
    work: { at: [
      '#workViews',
      '#workNew',
      '#workList .task-stage .state-select'] },
    clients: { at: [
      '#crmNew',
      '#crmList .crm-row:not(.crm-head)',
      '#crmBar .cmdbar-chips, #crmBar .cmdbar-filters'] },
    whatsapp: { at: [
      '#msgViews',
      '#waNew',
      '#waList .wam-row:not(.crm-head)',
      '#waQueue'] },
    review: { at: [
      '#clientCards .cr-client-row',
      '#crFind'] },
    scripts: { at: [
      '#vsNew',
      '#vsList .vs-row:not(.crm-head)'] },
    campaigns: { at: [
      '#showAddCamp',
      '#campSectionTabs',
      '#campCards .camp-row'] },
    register: { at: [
      '#regCreate',
      '#regList .serial-copy'] },
    suppliers: { at: [
      '#supNew',
      '#supList button.sup-row'] },
    'team.hiring': { at: [
      '#hirAdd',
      '#hirList button.hir-row'] },
    reports: { at: [
      '#rhNew',
      '#rhTabs',
      '#rhMoreBtn'] },
    links: { at: [
      '#showAddLink',
      '#linkList .crm-group-head'] },
    services: { at: [
      '#svcAdd',
      '#svcList .svc-row:not(.crm-head)'] },
    team: { at: [
      '#teamTabs',
      '#teamAdd'] },
    handbook: { at: [
      '#hbAdd',
      '#hbList .hb-row:not(.crm-head)'] },
    mine: { at: ['#mineViews'] },
    /* A screen of its own inside a section (2026-10-10; the user: "the
       entire portal of these sections"): a tab, a report's step, a sheet.
       Keyed by guideKey(), each met once. */
    settings: { at: [
      '#setList .stg-nav, #setList .stg-index, #setList .stg-title',
      '#setList .stg-row .btn',
      '#setList .stg-row .switch'] },
    'whatsapp.templates': { within: '#waTplSheet', at: [
      '#waTplList .wat-row [data-a="edit"]',
      '#waTplList .wat-row .switch'] },
    'whatsapp.compose': { within: '#waCompose', at: [
      '#waTo',
      '#waTpl',
      '#waSend'] },
    phone: { at: [
      '#tabBar .tabbar-tab:not(#tabMore)',
      '#tabMore',
      '#acctBtn'] },
    arrange: { within: '#railSheet', at: [
      '#railLists .ro-grip',
      '#railLists .ro-switch',
      '#railSave'] },
    'mine.health': { at: [
      '#mineHealthBox .health-termbox',
      '#mineHealthBox [data-a="agree"]'] },
    'mine.checkin': { at: [
      '#mineHealthBox [data-a="checkin"]',
      '#mineHealthBox [data-a="talk"]',
      '#mineHealthBox [data-a="withdraw"]'] },
    'team.health': { at: [
      '#healthKpis',
      '#healthTrend',
      '#teamHealthBox .health-prow'] },
    'reports.entry': { at: [
      '#rhEdit .rp-steps',
      '#rhEdit .rp-head [data-a="pdf"]',
      '#rhEdit .rp-stepfoot [data-a="next"]'] },
    'reports.text': { at: [
      '#rhEdit .rp-aidraft [data-a="aidraft"]',
      '#rhEdit .rp-ainotes > summary',
      '#rhEdit .rp-ailang'] },
    'reports.review': { at: [
      '#rhEdit [data-a="confirm"]',
      '#rhEdit [data-a="publish"]',
      '#rhEdit [data-a="return"]'] },
    /* Batch 2 (2026-11-21): the screens inside Creator Campaigns, Messages,
       the Dashboard and Analytics, each met once. */
    'campaigns.record': { at: [
      '#campTabs',
      '#campCopy',
      '#campPublish'] },
    'campaigns.roster': { at: [
      '#showAddCreator',
      '#rosterList .crm-group-head',
      '#rosterList .cr-row:not(.crm-head)'] },
    'campaigns.payments': { at: [
      '#cpqList .crm-group-head',
      '#cpqList .cpq-act .btn',
      '#cpqRead'] },
    'whatsapp.email': { at: [
      '#emlList .eml-row:not(.crm-head)',
      '#emlMonth',
      '#emlNew'] },
    'overview.team': { at: [
      '#ovwStages',
      '#ovwPeople button.ovw-tr',
      '#ovwClientsMonth button.ovw-tr'] },
    'analytics.tab': { at: [
      '#anlBody .anl-page .ovw-kpi',
      '#anlBody .anl-page .anl-verdict',
      '#anlBody .anl-fold-head',
      '#anlBody .anl-ai [data-a="write"]'] },
    'reports.check': { at: [
      '#rhEdit .rp-aicheck',
      '#rhEdit [data-a="submit"]'] }
  };
  var GUIDES = {};
  function guideWords(words) {
    Object.keys(GUIDE_AT).forEach(function (k) {
      var w = words && words['guide.' + k];
      if (!w) return;
      var text = window.ADspaceTpl.fill(w.body, { 'verification link': AGENCY.verify_url }).text.split(/\n\n+/);
      var g = { name: w.subject, steps: GUIDE_AT[k].at.map(function (at, i) { return { at: at, text: text[i] || '' }; })
        .filter(function (st) { return st.text.trim(); }) };
      if (GUIDE_AT[k].within) g.within = GUIDE_AT[k].within;
      GUIDES[k] = g;
    });
  }
  function loadGuides() {
    need('tpl').then(function () { return window.ADspaceTpl.set('guide'); }).then(function (words) {
      if (!words) return;
      guideWords(words);
      guideHere(true);
    }).catch(function () {});
  }

  /* The screen on show, for its guide: a route, else a tab, a report's step
     or a sheet open over it. Read from the page each time it is asked. */
  function shownSheet(id) { var e = $(id); return !!e && !e.hidden; }
  function guideKey() {
    if (shownSheet('railSheet')) return 'arrange';
    if (shownSheet('waCompose')) return 'whatsapp.compose';
    if (shownSheet('waTplSheet')) return 'whatsapp.templates';
    var q = new URLSearchParams(location.search);
    if (section === 'mine' && q.get('view') === 'health') {
      return document.querySelector('#mineHealthBox [data-a="agree"]') ? 'mine.health' : 'mine.checkin';
    }
    if (section === 'team' && q.get('tab') === 'health') return 'team.health';
    if (section === 'hiring') return q.get('candidate') ? '' : 'team.hiring';
    if (section === 'reports') {
      var on = document.querySelector('#rhEdit:not([hidden]) .rp-step.is-on');
      if (!on) return q.get('report') ? '' : 'reports';
      var k = on.getAttribute('data-step');
      if (k === 'check' && document.querySelector('#rhEdit [data-a="confirm"], #rhEdit [data-a="publish"]')) return 'reports.review';
      return k === 'text' ? 'reports.text' : k === 'check' ? 'reports.check' : 'reports.entry';
    }
    if (section === 'campaigns') {
      if (shownSheet('campWork')) return 'campaigns.record';
      if (shownSheet('payView')) return 'campaigns.payments';
      if (shownSheet('rosterView')) return shownSheet('rosterList') ? 'campaigns.roster' : '';
    }
    if (section === 'whatsapp' && shownSheet('emlPane')) return 'whatsapp.email';
    if (section === 'overview' && document.querySelector('#ovwPages .tab.is-on[data-page="summary"]')) return 'overview.team';
    if (section === 'analytics') {
      var t0 = document.querySelector('#anlTabs .tab');
      if (t0 && !t0.classList.contains('is-on')) return 'analytics.tab';
    }
    return section;
  }
  var guideAt = null;
  /* Offered as a screen first appears: on a route, a tab or a step moved to
     in the address, and as a sheet with a guide opens. A phone meets its
     tab bar's guide first, then the screen's. */
  function guideHere(force) {
    var key = guideKey();
    if (!force && key === guideAt) return;
    guideAt = key;
    var G = window.ADspaceGuide;
    if (!G) return;
    G.leave();
    if (!(meLoaded && me)) return;
    var mine = key && GUIDES[key];
    if (document.documentElement.classList.contains('has-tabbar') && !G.seen('phone') && !(mine && mine.within)) {
      G.offer('phone', Object.assign({}, GUIDES.phone, {
        then: function () { if (guideAt === key && mine) G.offer(key, mine); }
      }));
      return;
    }
    if (mine) G.offer(key, mine);
  }
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = history[m];
    history[m] = function () {
      var r = orig.apply(this, arguments);
      setTimeout(function () { guideHere(false); }, 0);
      return r;
    };
  });
  window.addEventListener('popstate', function () { setTimeout(function () { guideHere(false); }, 0); });
  /* A sheet opened, a tab or a report's step drawn, Health agreed to: the
     screen changes without the address, so the page is read again a moment
     after it settles. Only a change of screen offers anything. */
  var guideT = 0;
  try {
    new MutationObserver(function () {
      clearTimeout(guideT);
      guideT = setTimeout(function () { guideHere(false); }, 150);
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  } catch (e) {}
  function offerGuide() { guideHere(true); }
  function introSeen(name) {
    try { return Number(localStorage.getItem('adspace-hint-intro-' + name) || 0); } catch (e) { return INTRO_SHOWS; }
  }
  /* THE LINE IS A SURFACE THAT COMES FROM THE CONTROL THAT OPENS IT, not a
     block inserted under each route's command bar. A block there could only
     be reached from the directory: open a client, a campaign or a task and
     the bar is off the screen, so the one control that explains the section
     did nothing at all. It hangs off the section's name now, at every width
     and in every state of every route, and is placed by the one copy of where
     a panel opens. */
  function aboutOpen(on) {
    var pop = $('sectionAbout'), btn = $('sectionTitle');
    if (!pop || !btn) return;
    /* Show me around: the section's guide again, where a step of it is on
       the screen (a record hides the list's controls). */
    if (on && $('sectionGuide')) $('sectionGuide').hidden = !(window.ADspaceGuide && (window.ADspaceGuide.can(GUIDES[guideKey()]) || window.ADspaceGuide.can(GUIDES[section])));
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) ADspaceMenu.pop(btn, pop, 'left');
  }
  function aboutIsOpen() { var p = $('sectionAbout'); return p && !p.hidden; }
  /* IT OPENS WHEN IT IS ASKED FOR, AND NEVER BY ITSELF. As a line in the flow
     it could open on arrival and cost one row; as a surface over the page it
     would land on the command bar underneath it, which is the row somebody
     came to use. While a route is new the title's glyph carries the action
     colour instead, so the invitation is on the control and the screen is
     still the person's; after three visits even that retires. */
  function paintIntro(name) {
    var pop = $('sectionAbout'), btn = $('sectionTitle');
    if (!pop || !btn) return;
    aboutOpen(false);
    offerGuide(name);
    if (!INTRO[name]) { btn.classList.remove('is-new'); return; }
    $('sectionAboutText').textContent = INTRO[name];
    var seen = introSeen(name);
    // Counted once per visit, not once per repaint.
    if (seen < INTRO_SHOWS) {
      try { localStorage.setItem('adspace-hint-intro-' + name, String(seen + 1)); } catch (e) {}
    }
    btn.classList.toggle('is-new', seen < INTRO_SHOWS);
  }
  /* The section's name opens and shuts it, wherever on the route you are. */
  $('sectionTitle').addEventListener('click', function (e) {
    e.stopPropagation();
    aboutOpen(!aboutIsOpen());
  });
  $('sectionAboutHide').addEventListener('click', function () {
    try { localStorage.setItem('adspace-hint-intro-' + section, String(INTRO_SHOWS)); } catch (e) {}
    $('sectionTitle').classList.remove('is-new');
    aboutOpen(false);
  });
  $('sectionAbout').addEventListener('click', function (e) { e.stopPropagation(); });
  if ($('sectionGuide')) $('sectionGuide').addEventListener('click', function () {
    aboutOpen(false);
    var k = guideKey(), G = window.ADspaceGuide;
    if (G && !(GUIDES[k] && G.open(k, GUIDES[k]))) G.open(section, GUIDES[section]);
  });
  document.addEventListener('click', function () { if (aboutIsOpen()) aboutOpen(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && aboutIsOpen()) { aboutOpen(false); $('sectionTitle').focus(); }
  });
  ADspaceMenu.onScroll(function () { aboutOpen(false); });

  /* The first section this person is allowed, for when the one asked for is
     not: the Overview, then the rail's own order, My Work first (it was left
     out, so a colleague whose day is My Work landed on Clients, or on the
     Handbook with My Work alone; audit, 2026-10-03). A colleague who holds
     no section meets No access, which says to ask an admin; the Handbook
     is a mark at the rail's foot, never a section's floor (2026-11-11). */
  function firstAllowed() {
    var order = ['overview', 'work', 'review', 'scripts', 'reports', 'whatsapp', 'clients', 'campaigns', 'suppliers', 'register', 'services', 'links', 'team', 'hiring'];
    for (var i = 0; i < order.length; i++) if (sectionAllowed(order[i])) return order[i];
    return 'noaccess';
  }
  /* HANDBOOK ACKNOWLEDGED (2026-11-11; the user: everyone reads the
     Handbook's required files before the portal opens): the files due are
     read beside me(), and while any is due the console holds the colleague
     on the Handbook, its rail and tab bar put away (`body.hb-gate`). */
  var hbDue = null, hbFailed = false, wkDue = null;
  /* A read that fails keeps the gate up with Try again, never opens the
     portal (audit 2026-11-11); a database without the function has no gate.
     The Welcome Kit (2026-11-17, release H2 step E1) is the gate's first
     step for a colleague made from a candidate, before the files. */
  function loadDue() {
    var hb = db.rpc('handbook_due').then(function (r) {
      var gone = r.error && (r.error.code === 'PGRST202' || r.error.code === '42883');
      hbFailed = Boolean(r.error && !gone);
      hbDue = !r.error && r.data && r.data.due ? r.data.due : [];
    }, function () { hbFailed = true; hbDue = []; });
    var wk = db.rpc('welcome_kit_mine').then(function (r) {
      var gone = r.error && (r.error.code === 'PGRST202' || r.error.code === '42883');
      if (r.error && !gone) hbFailed = true;
      wkDue = !r.error && r.data && r.data.due ? r.data.kit : null;
    }, function () { hbFailed = true; wkDue = null; });
    return Promise.all([hb, wk]);
  }
  function hbGated() {
    var admin = me && (me.is_admin || me.role === 'admin' || me.system);
    return Boolean(me && !admin && (wkDue || (moduleOn('handbook') && (hbFailed || (hbDue && hbDue.length)))));
  }
  function wearGate() { document.body.classList.toggle('hb-gate', hbGated()); }

  var enterLater = '';

  /* The line under the section's name (v3, 2026-11-12): what the section
     holds, each part a figure and its words (14 open, 2 late), a late part
     in red words. Drawn only for the section on screen; a section draws it
     again whenever its own figures move. */
  var countsFor = null;
  function counts(name, parts) {
    if (name !== section || !$('sectionCounts')) return;
    countsFor = name;
    $('sectionCounts').innerHTML = (parts || []).filter(function (p) { return p && p[0] != null; }).map(function (p) {
      return '<span class="console-count' + (p[2] === 'late' ? ' is-late' : '') + '"><b>' + esc(String(p[0])) + '</b> ' + esc(p[1]) + '</span>';
    }).join('');
  }

  /* ON DEMAND (2026-11-22; the user: a first visit fetched every section's
     script, 1.9 MB in 83 requests). Each section's script, and the helpers
     it calls, are listed in admin/index.html (`#lazyScripts`: its address
     with its ?v= stamp, `first` what it reads as it loads, `uses` what it
     calls later) and fetched here only when the section, one of its records
     or something calling it (search, the Assistant, the bell, a deep link)
     first asks. `need(keys, whole)` answers once each has run: `whole`
     brings everything the scripts call, else only what they read as they
     load. Scripts run in the page's own order (`async = false`), so one is
     never run before what it reads; a fetch that fails is let go, so the
     next ask fetches it again. `need('*')` fetches them all. */
  /* The loader itself is js/chrome.js's, one copy for every page. */
  var C = window.ADspaceChrome;
  function need(keys, whole) { return C.need(keys, whole); }
  function needHeld(keys, whole) { return C.needHeld(keys, whole); }
  function needThen(keys, whole, fn) { return C.needThen(keys, whole, fn); }
  /* The scripts each section draws with. The Dashboard reads only a
     helper or two of each (a source's name, a status's words, the sales
     figures), so it fetches those scripts alone, each where its card is
     drawn for this colleague; every other section brings all it calls. */
  function sectionJs(name) {
    var m = function (k, l) { return !meLoaded || may(k, l); };
    var J = {
      overview: [[m('reports', 'view') && 'smreport', m('clients.billing', 'manage') && 'invoices', m('clients', 'view') && 'crm', 'sales',
        m('team.performance', 'view') && 'perf'].filter(Boolean), false],
      analytics: [['analytics'], true],
      clients: [['crm'], true], services: [['crm'], true],
      team: [['team', 'perf'], true], hiring: [['hiring'], true], mine: [['perf'], true],
      reports: [['reports'], true], register: [['register'], true],
      suppliers: [['suppliers'], true], handbook: [['handbook'], true],
      settings: [['settings'], true], scripts: [['scripts'], true],
      campaigns: [['campaigns'], true], links: [['namecard'], true]
    }[name];
    return J || [[], false];
  }
  function needSection(name) { var j = sectionJs(name); return need(j[0], j[1]); }
  function whenSection(names, fn) {
    var all = [].concat(names).map(sectionJs);
    var held = all.every(function (j) { return needHeld(j[0], j[1]); });
    if (held) { fn(); return Promise.resolve(); }
    return Promise.all(all.map(function (j) { return need(j[0], j[1]); })).then(fn);
  }
  /* A section whose scripts are still on their way is drawn as the
     console's own skeleton (`#consoleBoot`), its Still loading… line after
     the wait; one that could not be fetched says so with Try again. */
  var BOOT_SKEL = '';
  var fetchSeq = 0;
  function sectionHeld(name) {
    var j = sectionJs(name), con = $('console'), box = $('consoleBoot');
    if (needHeld(j[0], j[1])) {
      if (con) con.classList.remove('is-fetching');
      if (box) box.removeAttribute('aria-busy');
      return true;
    }
    var seq = ++fetchSeq;
    if (box && !BOOT_SKEL) BOOT_SKEL = box.innerHTML;
    if (box && BOOT_SKEL) box.innerHTML = BOOT_SKEL;
    if (con) con.classList.add('is-fetching');
    if (box) box.setAttribute('aria-busy', 'true');
    if (box && window.ADspaceState && ADspaceState.stillLoading) ADspaceState.stillLoading(box.querySelector('.skel'));
    need(j[0], j[1]).then(function () {
      if (seq !== fetchSeq || section !== name) return;
      if (box) box.removeAttribute('aria-busy');
      showSection(name);
    }).catch(function () {
      if (seq !== fetchSeq || section !== name || !box) return;
      box.removeAttribute('aria-busy');
      box.removeAttribute('aria-hidden');
      /* A script that did not arrive is a connection that failed: said in
         the offline line's words (js/state.js reads it so). */
      window.ADspaceState.failLine(box, SECTION_TITLE[name], 'Failed to fetch', function () {
        box.setAttribute('aria-hidden', 'true');
        showSection(name);
      });
    });
    return false;
  }

  /* An address from Hiring's time as Team's tab (a notice, a bookmark, a
     page's link) opens Hiring, its candidate and pane kept, whoever opens
     it (HIRING SECTION, 2026-12-09). */
  var hiringHook = null;
  function hiringAddress(name) {
    var q = new URLSearchParams(location.search);
    if (name !== 'team' || q.get('tab') !== 'hiring') return name;
    var hc = q.get('candidate'), ht = q.get('ctab');
    history.replaceState(null, '', '/admin/?s=hiring' + (hc ? '&candidate=' + encodeURIComponent(hc) : '') + (hc && ht ? '&ctab=' + encodeURIComponent(ht) : ''));
    return 'hiring';
  }
  function showSection(name) {
    name = hiringAddress(name);
    if (!SECTION_TITLE[name]) name = 'clients';
    if (meLoaded && !sectionAllowed(name)) name = firstAllowed();
    if (hbGated()) name = 'handbook';
    wearGate();
    section = name;
    $('sectionOverview').hidden  = name !== 'overview';
    $('sectionAnalytics').hidden = name !== 'analytics';
    $('sectionClients').hidden   = name !== 'clients';
    $('sectionWhatsApp').hidden  = name !== 'whatsapp';
    $('sectionWork').hidden      = name !== 'work';
    $('sectionReview').hidden    = name !== 'review';
    $('sectionScripts').hidden   = name !== 'scripts';
    $('sectionCampaigns').hidden = name !== 'campaigns';
    $('sectionLinks').hidden     = name !== 'links';
    $('sectionRegister').hidden  = name !== 'register';
    $('sectionSuppliers').hidden = name !== 'suppliers';
    $('sectionReports').hidden   = name !== 'reports';
    $('sectionServices').hidden  = name !== 'services';
    $('sectionTeam').hidden      = name !== 'team';
    $('sectionHiring').hidden    = name !== 'hiring';
    $('sectionMine').hidden      = name !== 'mine';
    $('sectionHandbook').hidden  = name !== 'handbook';
    $('sectionNoAccess').hidden  = name !== 'noaccess';
    $('sectionSettings').hidden  = name !== 'settings';
    $('sectionTitle').querySelector('.console-title-word').textContent = SECTION_TITLE[name];
    /* The breadcrumb: the rail's group the section sits in (Work, Partners,
       Company),
       none for the Dashboard, Analytics or a mark at the rail's foot. */
    var crumbOf = document.querySelector('.navitem[data-section="' + name + '"]');
    var crumbWord = crumbOf && crumbOf.closest('.navgroup') && crumbOf.closest('.navgroup').querySelector('.sidebar-label');
    if ($('sectionCrumb')) {
      $('sectionCrumb').textContent = crumbWord ? crumbWord.textContent : '';
      $('sectionCrumb').hidden = !crumbWord;
    }
    /* A section's counts are its own: another section's never stand under
       this one's name while it reads. */
    if ($('sectionCounts') && countsFor !== name) { $('sectionCounts').innerHTML = ''; countsFor = null; }
    if ($('sectionAboutName')) $('sectionAboutName').textContent = SECTION_TITLE[name];
    $('sectionTitle').setAttribute('aria-label', SECTION_TITLE[name] + ', about this section');
    paintIntro(name);
    /* Content Review's list was read once; a client's name, handles or logo
       changed on the record since then are read again on the way in. */
    if (name === 'review' && meLoaded && !state.client && state.reviewClients) loadClients();
    // The tab said Content Review Internal whichever section you were in.
    document.title = SECTION_TITLE[name] + ' · ' + AGENCY.trading_name + ' Digital Portal';
    navItems().forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-section') === name);
    });
    ['settings', 'handbook'].forEach(function (k) {
      var mark = $(k + 'Open');
      if (!mark) return;
      mark.classList.toggle('is-on', name === k);
      if (name === k) mark.setAttribute('aria-current', 'page'); else mark.removeAttribute('aria-current');
    });
    showActivityLink();
    if (!sectionHeld(name)) return;
    // Campaigns reads the address before it writes it, because on a reload the
    // address is the only record of which campaign or tab was open. Writing
    // first, with nothing open yet, blanked exactly the part it needed.
    if (name === 'campaigns') {
      // Not loaded yet: leave the address alone and enter once it is.
      if (!window.ADspaceCampaigns) { enterLater = 'campaigns'; return; }
      window.ADspaceCampaigns.enter();
      return;
    }
    if (name === 'overview') {
      if (!window.ADspaceOverview) { enterLater = 'overview'; return; }
      window.ADspaceOverview.enter();
      return;
    }
    if (name === 'analytics') {
      if (!window.ADspaceAnalytics) { enterLater = 'analytics'; return; }
      window.ADspaceAnalytics.enter();
      return;
    }
    if (name === 'clients') {
      if (!window.ADspaceCRM) { enterLater = 'clients'; return; }
      window.ADspaceCRM.enter();
      return;
    }
    if (name === 'team') {
      if (!window.ADspaceTeam || !window.ADspacePerf) { enterLater = 'team'; return; }
      window.ADspacePerf.enterTeam();
      setUrl();
      return;
    }
    if (name === 'hiring') {
      /* Hiring's script hands in its entry when it loads (`hiringReady`). */
      if (!hiringHook) { enterLater = 'hiring'; return; }
      hiringHook.enter();
      setUrl();
      return;
    }
    if (name === 'mine') {
      if (!window.ADspacePerf) { enterLater = 'mine'; return; }
      window.ADspacePerf.enterMine();
      setUrl();
      return;
    }
    if (name === 'reports') {
      if (!window.ADspaceReports) { enterLater = 'reports'; return; }
      window.ADspaceReports.enterHub();
      setUrl();
      return;
    }
    if (name === 'register') {
      if (!window.ADspaceRegister) { enterLater = 'register'; return; }
      window.ADspaceRegister.enter();
      setUrl();
      return;
    }
    if (name === 'suppliers') {
      if (!window.ADspaceSuppliers) { enterLater = 'suppliers'; return; }
      window.ADspaceSuppliers.enter();
      setUrl();
      return;
    }
    /* My Work reads the address before it writes it, as Campaigns does: on a
       reload the address is the only record of which task was open, and
       writing first would blank the one thing it needs. */
    if (name === 'work') {
      if (!window.ADspaceOps) { enterLater = 'work'; return; }
      window.ADspaceOps.enter();
      return;
    }
    if (name === 'services') {
      if (!window.ADspaceCRM) { enterLater = 'services'; return; }
      window.ADspaceCRM.enterServices();
      setUrl();
      return;
    }
    if (name === 'handbook') {
      if (!window.ADspaceHandbook) { enterLater = 'handbook'; return; }
      window.ADspaceHandbook.enter();
      setUrl();
      return;
    }
    if (name === 'settings') {
      if (!window.ADspaceSettings) { enterLater = 'settings'; return; }
      window.ADspaceSettings.enter();
      setUrl();
      return;
    }
    /* Video Scripts reads the address before it writes it: a video open on a
       reload is named only there. */
    if (name === 'scripts') {
      if (!window.ADspaceScripts) { enterLater = 'scripts'; return; }
      window.ADspaceScripts.enter();
      return;
    }
    /* WhatsApp reads its tab from the address before it writes it. */
    if (name === 'whatsapp' && window.ADspaceWhatsApp) {
      window.ADspaceWhatsApp.enter();
      setUrl();
      return;
    }
    setUrl();
    if (name === 'links') { loadLinks(); restoreScroll(); }
  }

  /* Every `.navitem` that names a section, which is what this function is
     asked for: `applyAccess` puts each one's `data-section` to the ladder, so
     a `.navitem` without one is a question the ladder cannot answer. The rail
     carries a row that is not a section (the Activity record at its foot) and
     that row is a `.railrow`, not a `.navitem` — the selector states the
     requirement rather than trusting the markup to keep it. */
  function navItems() {
    return Array.prototype.slice.call(document.querySelectorAll('.navitem[data-section]'));
  }
  /* A section reached from the rail, or from a link inside the console, is a
     visit: it opens at its top (the user, 2026-10-09: Clients opened halfway
     down after Reports was scrolled), and the list's own restore leaves it
     there. Back from a record still returns to the list's place. */
  var visitAt = 0;
  /* A section's ⋯ › Settings opens its own card (QR's change 3, the
     Settings train, 2026-12-06): `data-set-card="page:card"` on the item,
     drawn by its `data-need` for those who may edit that card. The
     address is replaced, as every move between sections. */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-set-card]');
    if (!b || b.disabled || !settingsAllowed()) return;
    var v = b.getAttribute('data-set-card').split(':');
    history.replaceState(null, '', '/admin/?s=settings&tab=' + encodeURIComponent(v[0]) + '&card=' + encodeURIComponent(v[1] || ''));
    visitSection('settings');
  });
  /* A section's working tool (the Settings review R3, QR 2026-12-09):
     Task templates on My Work's ⋯, Interview scorecards and Voice
     questions on Hiring's, Print QR sheet on Assets'; each the sheet it
     opened from Settings, drawn by its `data-need`. */
  /* Each tool's script names it here as it loads (`ADspaceAdmin.tool`), so
     the shell names no script fetched on demand. */
  var TOOLS = {};
  function tool(key, fn) { TOOLS[key] = fn; }
  function openTool(key, opener) { var f = TOOLS[key]; if (f) f(opener); return Boolean(f); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-tool]');
    if (!b || b.disabled) return;
    var m = b.closest('.kmenu');
    if (m) { m.hidden = true; var mb = m.parentNode && m.parentNode.querySelector('[aria-expanded]'); if (mb) mb.setAttribute('aria-expanded', 'false'); }
    openTool(b.getAttribute('data-tool'), b);
  });
  function visitSection(name) {
    visitAt = Date.now();
    window.ADspaceChrome.scrollTo(0);
    showSection(name);
  }
  /* A press on the section already open, from the rail, the tab bar or a
     mark at the rail's foot, goes back to its list, as an iPhone's tab bar
     does (the user, 2026-11-19: "return to the list like iPhone"): the
     record open is left by its own Back, a record inside a record one Back
     at a time, so each keeps what its Back asks first (unsaved work); on
     the list already, the list goes to its top. Only a person's press
     does this: the bell and search, which write the address of a record
     before they open the section, still open that record. */
  function railPress(name) {
    if (!meLoaded || name !== section) { visitSection(name); return; }
    var main = document.querySelector('.console-main'), last = null;
    for (var i = 0; i < 4; i++) {
      /* A Back is the record's `.backlink` or a page's own Back drawn as a
         button (`data-back`: Settings' Back to Settings on a phone). */
      var back = main && [].filter.call(main.querySelectorAll('button.backlink, button[data-back]'), function (b) {
        return b.offsetParent && !b.disabled && !b.closest('.sheet');
      })[0];
      /* A Back still on screen after its press asked something first, or
         answers later: it is never pressed twice. */
      if (!back || back === last) break;
      last = back;
      back.click();
    }
    if (!i) window.ADspaceChrome.scrollTo(0, true);
  }
  navItems().forEach(function (b) {
    b.addEventListener('click', function () { railPress(b.getAttribute('data-section')); });
  });

  /* A tab that has been in the background long enough is thrown away by the
     browser and rebuilt from scratch when you return. The address bar already
     carries the client and the set; this carries how far down the page you
     were, so coming back lands where you left rather than at the top. */
  var PLACE = 'adspace.place';
  var pendingScroll = 0;

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  var scrollTimer = null;
  window.ADspaceChrome.onScroll(function () {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      if (!state.client || !personScrolled) return;
      try {
        sessionStorage.setItem(PLACE, JSON.stringify({
          client: clientKey(state.client),
          set: state.batch ? state.batch.id : null,
          y: Math.round(window.ADspaceChrome.scrollY()),
          drawer: false
        }));
      } catch (e) { /* private browsing */ }
    }, 180);
  });

  function readPlace() {
    try { return JSON.parse(sessionStorage.getItem(PLACE) || 'null'); }
    catch (e) { return null; }
  }

  /* Called once the lists that make the page tall have rendered, so the
     position it scrolls to actually exists. */
  function settleScroll() {
    if (!pendingScroll) return;
    var y = pendingScroll;
    requestAnimationFrame(function () {
      window.ADspaceChrome.scrollTo(y);
      // A second pass after images size themselves, which is what moves things.
      setTimeout(function () { if (pendingScroll) { window.ADspaceChrome.scrollTo(y); pendingScroll = 0; } }, 260);
    });
  }

  // 2. The address bar remembers the client and set you are working on, so a
  //    reload or a reopened tab lands back in the same place.
  /* The address bar is where you are: the section, and whatever is open
     inside it. A refresh, a reopened tab or a pasted link all land there.
     What you were typing is not here; that is the form's own memory. */
  /* A client's address is its slug, the readable one the Clients section
     writes. Older links carrying a UUID still resolve, so nothing shared
     before this stops working. Kept here, js/crm.js asking these, since
     Content Review reads an address before (or without) js/crm.js being
     fetched (ON DEMAND, 2026-11-22). */
  var CLIENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function clientKey(c) { return (c && (c.slug || c.id)) || ''; }
  /* Asked of the right column either way, because Postgres refuses a
     non-UUID against a uuid column. */
  function clientByKey(key, then) {
    if (!key) { then(null); return; }
    db.from('clients').select(API.CLIENT_COLS).eq(CLIENT_UUID.test(key) ? 'id' : 'slug', key).single()
      .then(function (r) {
        if (r.error || !r.data) { then(null); return; }
        API.withBilling(r.data).then(function () { then(r.data); });
      }, function () { then(null); });
  }

  /* While a section's scripts are on their way the address is the only
     record of the client, task or tab asked for: it is left alone until
     the section draws (ON DEMAND, 2026-11-22). */
  function addressHeld() { var j = sectionJs(section); return !needHeld(j[0], j[1]); }
  function setUrl() { if (addressHeld()) return; history.replaceState(null, '', urlOf(queryNow())); }

  function queryNow() {
    var q = [];
    /* A client's own address reads as Clients from `client=` alone; the bare
       list names itself, because `/admin/` is a manager's Overview
       (2026-09-28), and a refresh on the list must stay on the list. */
    if (section !== 'clients' || !(window.ADspaceCRM && window.ADspaceCRM.urlState().client)) {
      /* The Dashboard's address reads `s=dashboard` (the user, 2026-10-11);
         the route stays `overview` inside, and `s=overview` still opens it. */
      q.push('s=' + (section === 'overview' ? 'dashboard' : section));
    }
    if (section === 'review') {
      // The same readable address the Clients section uses.
      if (state.client) q.push('client=' + encodeURIComponent(clientKey(state.client)));
      if (state.batch)  q.push('set=' + state.batch.id);
    } else if (section === 'campaigns' && window.ADspaceCampaigns) {
      var sub = window.ADspaceCampaigns.urlState();
      Object.keys(sub).forEach(function (k) { if (sub[k]) q.push(k + '=' + encodeURIComponent(sub[k])); });
    } else if (section === 'clients' && window.ADspaceCRM) {
      var crm = window.ADspaceCRM.urlState();
      Object.keys(crm).forEach(function (k) { if (crm[k]) q.push(k + '=' + encodeURIComponent(crm[k])); });
    } else if (section === 'work' && window.ADspaceOps) {
      var w = window.ADspaceOps.urlState();
      Object.keys(w).forEach(function (k) { if (w[k]) q.push(k + '=' + encodeURIComponent(w[k])); });
    } else if (section === 'reports' && window.ADspaceReports) {
      var rp = window.ADspaceReports.urlState();
      Object.keys(rp).forEach(function (k) { if (rp[k]) q.push(k + '=' + encodeURIComponent(rp[k])); });
    } else if (section === 'analytics' && window.ADspaceAnalytics) {
      var an = window.ADspaceAnalytics.urlState();
      Object.keys(an).forEach(function (k) { if (an[k]) q.push(k + '=' + encodeURIComponent(an[k])); });
    } else if (section === 'overview' && window.ADspaceOverview && window.ADspaceOverview.urlState) {
      var ov = window.ADspaceOverview.urlState();
      Object.keys(ov).forEach(function (k) { if (ov[k]) q.push(k + '=' + encodeURIComponent(ov[k])); });
    } else if (section === 'hiring' && hiringHook) {
      var hi = hiringHook.urlState();
      Object.keys(hi).forEach(function (k) { if (hi[k]) q.push(k + '=' + encodeURIComponent(hi[k])); });
    } else if (section === 'team' && window.ADspacePerf) {
      var pf = window.ADspacePerf.urlState();
      Object.keys(pf).forEach(function (k) { if (pf[k]) q.push(k + '=' + encodeURIComponent(pf[k])); });
    } else if (section === 'scripts' && window.ADspaceScripts) {
      var vs = window.ADspaceScripts.urlState();
      Object.keys(vs).forEach(function (k) { if (vs[k]) q.push(k + '=' + encodeURIComponent(vs[k])); });
    } else if (section === 'whatsapp' && window.ADspaceWhatsApp) {
      var wa = window.ADspaceWhatsApp.urlState();
      Object.keys(wa).forEach(function (k) { if (wa[k]) q.push(k + '=' + encodeURIComponent(wa[k])); });
    } else if (section === 'settings' && window.ADspaceSettings && window.ADspaceSettings.urlState) {
      var st = window.ADspaceSettings.urlState();
      Object.keys(st).forEach(function (k) { if (st[k]) q.push(k + '=' + encodeURIComponent(st[k])); });
    } else if (section === 'services' && window.ADspaceCRM && window.ADspaceCRM.svcState) {
      var sv = window.ADspaceCRM.svcState();
      Object.keys(sv).forEach(function (k) { if (sv[k]) q.push(k + '=' + encodeURIComponent(sv[k])); });
    } else if (section === 'suppliers' && window.ADspaceSuppliers) {
      var spl = window.ADspaceSuppliers.urlState();
      Object.keys(spl).forEach(function (k) { if (spl[k]) q.push(k + '=' + encodeURIComponent(spl[k])); });
    } else if (section === 'mine' && window.ADspacePerf && window.ADspacePerf.mineState) {
      var mn = window.ADspacePerf.mineState();
      Object.keys(mn).forEach(function (k) { if (mn[k]) q.push(k + '=' + encodeURIComponent(mn[k])); });
    }
    return q;
  }

  /* Most of the address is a note of where you are: it is replaced, so the
     browser's Back button still leaves the console rather than walking every
     repaint. A local navigation inside a record is different — it is a move a
     person made, so it pushes an entry and Back and Forward walk the panes. */
  function pushUrl() {
    if (addressHeld()) return;
    var before = location.pathname + location.search;
    var after = urlOf(queryNow());
    if (after !== before) history.pushState(null, '', after);
  }
  function urlOf(q) { return '/admin/' + (q.length ? '?' + q.join('&') : ''); }

  /* Scroll, per address. Review has its own richer memory tied to the client;
     this is the plain one the other sections use. */
  var SCROLL = 'adspace.admin.scroll:';
  var scrollSaveTimer = null;
  /* A list opens at its top on a new visit and on a refresh; only Back and
     Forward return to where it was (the user, 2026-10-08: "it starts at
     slightly lower every refreshes or new visit"). Bars drawn above the list
     while it loads (the announcement, upgrade mode) pushed the page down,
     and that pushed place was saved and restored again, a little lower each
     time; nothing is saved until the person scrolls. */
  var navType = (function () {
    try { var n = performance.getEntriesByType('navigation')[0]; return n ? n.type : ''; } catch (e) { return ''; }
  })();
  var bootScroll = navType !== 'back_forward';
  var personScrolled = false;
  ['wheel', 'touchmove', 'keydown', 'mousedown'].forEach(function (ev) {
    window.addEventListener(ev, function () { personScrolled = true; bootScroll = false; }, { passive: true, capture: true });
  });
  /* Back and Forward return to the place, even straight after a visit. */
  window.addEventListener('popstate', function () { bootScroll = false; visitAt = 0; });
  window.ADspaceChrome.onScroll(function () {
    if (section === 'review' || !personScrolled) return;
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(function () {
      try { sessionStorage.setItem(SCROLL + location.search, String(window.ADspaceChrome.scrollY())); } catch (e) {}
    }, 200);
  });
  function restoreScroll(record) {
    if (record !== true && (bootScroll || Date.now() - visitAt < 4000)) return;
    var y = 0;
    try { y = Number(sessionStorage.getItem(SCROLL + location.search) || 0); } catch (e) {}
    if (!y) return;
    // The content arrives after the call, so try now and again once it has.
    window.ADspaceChrome.scrollTo(y);
    setTimeout(function () { window.ADspaceChrome.scrollTo(y); }, 260);
  }

  function restoreView() {
    var params = new URLSearchParams(location.search);
    // Read the address before anything writes to it: showSection rewrites the
    // address from state, and state does not know about these yet.
    var clientId = params.get('client');
    var setId = params.get('set');
    /* A client's address carries no `s=` (Clients writes none), so it is read
       as Clients before the landing page is asked: a refresh inside a record
       stays inside it (2026-09-28). */
    var where = params.get('s') || (params.get('client') ? 'clients' : firstAllowed());
    if (where === 'dashboard') where = 'overview';
    /* Hiring is its own section (HIRING SECTION, 2026-12-09): an address or
       a notice from its time as Team's tab opens it, its candidate and pane
       kept. */
    if (where === 'team' && params.get('tab') === 'hiring') {
      where = 'hiring';
      var hc = params.get('candidate'), ht = params.get('ctab');
      history.replaceState(null, '', '?s=hiring' + (hc ? '&candidate=' + encodeURIComponent(hc) : '') + (hc && ht ? '&ctab=' + encodeURIComponent(ht) : ''));
    }
    if (!SECTION_TITLE[where]) where = firstAllowed();

    if (where !== 'review') {
      // Content Review still needs its list painted for when they come back;
      // switched off, it is never read (MODULES AND PLAN LIMITS).
      $('clientsView').hidden = false;
      if (moduleOn('review')) loadClients();
      showSection(where);
      return;
    }

    showSection('review');
    if (!clientId) { showClients(); return; }

    var place = readPlace();
    var samePlace = place && place.client === clientId;
    if (samePlace) pendingScroll = place.y || 0;

    clientByKey(clientId, function (c) {
      if (!c) { showClients(); return; }
      openClient(c);
      if (samePlace && place.drawer) openDrawer(true);
      if (!setId) return;
      db.from('batches').select('*').eq('id', setId).single().then(function (bt) {
        if (!bt.error && bt.data) openBatch(bt.data, true);
      });
    });
  }

  // ---- Clients ------------------------------------------------------------
  function showClients() {
    $('clientsView').hidden = false;
    $('workspace').hidden = true;
    state.client = null; state.batch = null;
    setUrl();
    loadClients();
  }

  /* Only active clients belong here. The CRM also holds leads and past
     clients, and none of those have content to review. A client removed from
     this section stays a client; they are simply not listed here. */
  /* Loading, empty and failed are said one way across the console. */
  var UI = window.ADspaceState;
  var skeleton = UI.skeleton, failLine = UI.failLine;

  var crFind = '';
  function loadClients() {
    var box = $('clientCards');
    if (!state.reviewClients) skeleton(box, 3);
    /* Every Active client in one read: those in Content Review are listed,
       the rest are what Enable client offers (the user, 2026-10-12). */
    db.from('clients').select(API.CLIENT_COLS).eq('stage', 'active')
      .order('name').then(function (r) {
      if (r.error) {
        state.reviewClients = null; state.reviewOff = [];
        paintEnable();
        failLine(box, 'Clients', r.error.message, loadClients);
        settleScroll();
        return;
      }
      state.reviewClients = (r.data || []).filter(function (c) { return !c.review_hidden; });
      state.reviewOff = (r.data || []).filter(function (c) { return c.review_hidden; });
      paintEnable();
      state.reviewSets = null;
      paintReviewClients();
      settleScroll();
      readSets(state.reviewClients);
    });
  }

  /* Every client's sets in one read for the whole list, in pages of a
     thousand. A read a client, again on every paint and every key typed in
     the search, was a sixth of the portal's API traffic (2026-10-09). */
  function readSets(list) {
    var ids = list.map(function (c) { return c.id; });
    var got = [];
    function page(from) {
      db.from('batches').select('id, client_id, published, title, period, created_at').in('client_id', ids)
        .order('id').range(from, from + 999).then(function (b) {
        if (state.reviewClients !== list) return;
        if (b.error) { state.reviewSets = 'error'; paintSets(); return; }
        got = got.concat(b.data || []);
        if ((b.data || []).length === 1000 && from < 19000) { page(from + 1000); return; }
        var m = {};
        got.forEach(function (x) {
          var k = m[x.client_id] || (m[x.client_id] = { n: 0, live: 0 });
          k.n++; if (x.published) k.live++;
          /* The client's latest set: the newest content month, then the
             newest made (v3, 2026-11-12). */
          var key = String(x.period || '') + '|' + String(x.created_at || '');
          if (!k.latest || key > k.latestKey) { k.latest = x; k.latestKey = key; }
        });
        state.reviewSets = m;
        paintSets();
        /* The change requests waiting, counted for every set in one read of
           the posts and one of their decisions (2026-10-14). A read that
           fails says nothing rather than claiming none. */
        var batchClient = {};
        got.forEach(function (x) { batchClient[x.id] = x.client_id; });
        setCounts(got.map(function (x) { return x.id; })).then(function (by) {
          if (state.reviewClients !== list || state.reviewSets !== m) return;
          Object.keys(by).forEach(function (bid) {
            var k = m[batchClient[bid]];
            if (!k) return;
            if (by[bid].n_changes) k.changes = (k.changes || 0) + by[bid].n_changes;
            if (k.latest && k.latest.id === bid) k.latestCounts = by[bid];
          });
          paintSets();
        }).catch(function () {});
      }).catch(function () {
        if (state.reviewClients !== list) return;
        state.reviewSets = 'error'; paintSets();
      });
    }
    if (ids.length) page(0); else state.reviewSets = {};
  }

  /* Where each set's posts stand, counted by the database in one request
     (`review_set_counts`, as My Work and the Dashboard ask it; the third
     audit, item 8): never a read of every post and decision. Keyed by set. */
  function setCounts(batchIds) {
    if (!batchIds.length) return Promise.resolve({});
    return window.ADspaceAPI.readPages(function () { return db.rpc('review_set_counts', { p_sets: batchIds }).order('set_id'); }).then(function (r) {
      if (r.error) throw r.error;
      var out = {};
      (r.data || []).forEach(function (x) { out[x.set_id] = x; });
      return out;
    });
  }
  function changesChip(n) {
    return n ? '<span class="chip-state is-danger cr-changes">' + n + (n === 1 ? ' change requested' : ' changes requested') + '</span>' : '';
  }

  /* A one line answer to "where does this client stand?" A read that failed
     is not a client with nothing on it: "No content sets" over a fault sends
     somebody to build a set that is already there. */
  function setsLine(id) {
    var s = state.reviewSets;
    if (!s) return '<span class="muted">Loading…</span>';
    if (s === 'error') return '<span class="is-warn">Could not load the sets. Refresh the page.</span>';
    var k = s[id];
    if (!k) return '<span class="muted">No sets</span>';
    return '<span>' + esc(k.n + ' set' + (k.n === 1 ? '' : 's') + ' · ' + k.live + ' published') + '</span>' + changesChip(k.changes);
  }
  /* A client's latest set on its card (v3, 2026-11-12): its name and
     month, and where its posts stand as one bar, approved green, changes
     requested red, waiting on the client amber, the rest grey, with its
     words beside it. */
  function latestHtml(id) {
    var s = state.reviewSets, k = s && s !== 'error' ? s[id] : null;
    if (!k || !k.latest) return '';
    var x = k.latest, c = k.latestCounts;
    var month = x.period ? window.ADspaceClock.month(x.period + '-01') : 'Ad hoc';
    var html = '<span class="cr-latest-name"><b>' + esc(x.title || 'Untitled set') + '</b><small>' + esc(month) + '</small></span>';
    if (!x.published) return html + '<span class="cr-latest-state"><span class="chip-state is-off">Draft</span></span>';
    if (!c) return html;
    var n = Number(c.n_posts) || 0, ok = Number(c.n_approved) || 0, ch = Number(c.n_changes) || 0, wait = Number(c.n_undecided) || 0;
    var segs = '', cap = Math.min(n, 24), scale = n ? cap / n : 0;
    var a = Math.round(ok * scale), r = Math.round(ch * scale), w = Math.round(wait * scale);
    for (var i = 0; i < cap; i++) segs += '<i class="' + (i < a ? 'is-ok' : i < a + r ? 'is-late' : i < a + r + w ? 'is-wait' : '') + '"></i>';
    var word = ch ? ['is-danger', 'Changes requested'] : wait ? ['is-warn', 'Waiting on client'] : n && ok === n ? ['is-ok', 'Approved'] : ['is-off', 'Published'];
    return html + (n ? '<span class="cr-latest-bar" aria-hidden="true">' + segs + '</span>' : '') +
      '<span class="cr-latest-state"><span class="chip-state ' + word[0] + '">' + word[1] + '</span>' +
      '<small>' + esc(n + (n === 1 ? ' post' : ' posts') + ' · ' + ok + ' approved') + '</small></span>';
  }
  function paintSets() {
    var box = $('clientCards');
    /* The line under Content Review's name: the clients listed, those
       whose latest set has changes requested, and those waiting on the
       client (v3, 2026-11-12). */
    var s = state.reviewSets;
    if (s && s !== 'error' && state.reviewClients) {
      var ch = 0, wait = 0;
      state.reviewClients.forEach(function (c) {
        var k = s[c.id], x = k && k.latestCounts;
        if (!x) return;
        if (Number(x.n_changes)) ch++; else if (Number(x.n_undecided)) wait++;
      });
      var n = state.reviewClients.length;
      counts('review', [[n, n === 1 ? 'client' : 'clients'], ch ? [ch, 'with changes requested', 'late'] : null, wait ? [wait, 'waiting on clients'] : null]);
    }
    Array.prototype.forEach.call(box.querySelectorAll('.cr-client-row[data-id]'), function (row) {
      var sub = row.querySelector('[data-role="sub"]');
      if (sub) sub.innerHTML = setsLine(row.getAttribute('data-id'));
      var lt = row.querySelector('[data-role="latest"]');
      if (lt) lt.innerHTML = latestHtml(row.getAttribute('data-id'));
    });
  }

  function paintReviewClients() {
    var box = $('clientCards');
    var all = state.reviewClients || [];
    var rows = !crFind ? all : all.filter(function (c) {
      return (String(c.name || '') + ' ' + String(c.client_code || '')).toLowerCase().indexOf(crFind) >= 0;
    });
    var count = $('crCount');
    if (count) {
      count.textContent = !all.length ? ''
        : rows.length === all.length ? all.length + (all.length === 1 ? ' client' : ' clients')
        : rows.length + ' of ' + all.length;
    }
    box.innerHTML = '';
    if (!all.length) { UI.emptyLine(box, (state.reviewOff || []).length ? 'No clients in Content Review.' : 'No active clients.'); return; }
    if (!rows.length) {
      UI.emptyLine(box, 'No matches.', 'Clear search', function () {
        crFind = ''; if ($('crFind')) $('crFind').value = ''; paintReviewClients();
      });
      return;
    }
    /* One register, not a grid of tiles, drawn as the one directory shape
       every console route takes: a heading with the count over a card with
       its own header row. A card per client answered "which clients are
       there" and nothing else; a tile cannot be read down a column. */
    /* A card a client (v3, the user, 2026-11-12, "build both"): its
       latest set and where that set's posts stand read at a glance, the
       sets line and the access code under it. */
    var GRP = window.ADspaceGroup;
    var table = document.createElement('div');
    table.className = 'cr-cards';
    var sec = GRP.section({
      route: 'review', key: 'clients', name: 'Clients', count: rows.length,
      shut: false, table: function () { return table; }
    });

    rows.forEach(function (c) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'cr-client-row cr-card';
      row.setAttribute('data-id', c.id);
      /* The client's logo before the name, as the Clients list draws it
         (the user, 2026-11-10): every row here is a client, and a logo is
         found faster than a name is read. A VIC's ring carries the crown. */
      var vic = !!vicOf(c.id);
      row.innerHTML =
        '<span class="cr-card-head">' + clientMark(c, c.id) +
          '<span class="cl-who"><span class="cl-name">' + esc(c.name) +
            (vic ? '<span class="sr">, VIC, Very Important Client</span>' : '') + '</span>' +
            (c.client_code ? '<small class="crm-c-code">' + esc(c.client_code) + '</small>' : '') + '</span>' +
          /* An access code is the exception, so the card says nothing where
             there is none. */
          (c.passcode ? '<span class="tone">Access code</span>' : '') +
          '<span class="cr-card-go" aria-hidden="true">' + GO_CHEV + '</span></span>' +
        '<span class="cr-latest" data-role="latest">' + latestHtml(c.id) + '</span>' +
        '<span class="cr-card-sets" data-role="sub">' + setsLine(c.id) + '</span>';
      row.addEventListener('click', function () { openClient(c); });
      table.appendChild(row);
    });
    box.appendChild(sec);
  }

  var GO_CHEV = window.ADspaceIcons.glyph('chevron');

  if ($('crFind')) $('crFind').addEventListener('input', function () {
    crFind = this.value.trim().toLowerCase();
    paintReviewClients();
  });

  /* Label, tone, and which section of the portal the action belongs to, so the
     record can be filtered the way the sidebar is. */
  var ACTION_LABEL = {
    /* A deleted task takes its own events with it, so the only record of the
       deletion is here. Filed under My Work, which is the section it is about. */
    'ops.deleted':           ['Task deleted', 'is-danger', 'ops'],
    'ops.month_deleted':     ['Month deleted', 'is-danger', 'ops'],
    /* An admin setting the next task number. */
    'ops.numbering':         ['Numbering changed', '', 'ops'],
    'ops.trip_closed':       ['Trip closed automatically', '', 'ops'],
    /* A change a colleague confirmed through the Assistant (2026-11-13),
       filed under the section it changed, beside that section's own line. */
    'assistant.task':        ['Changed through the Assistant', '', 'ops'],
    'assistant.call':        ['Changed through the Assistant', '', 'clients'],
    'assistant.report':      ['Changed through the Assistant', '', 'reports'],
    'assistant.meeting':     ['Changed through the Assistant', '', 'ops'],
    'assistant.campaign':    ['Changed through the Assistant', '', 'campaigns'],
    'assistant.set':         ['Changed through the Assistant', '', 'review'],
    'assistant.whatsapp':    ['Sent through the Assistant', '', 'whatsapp'],
    /* Release 3's acts (2026-11-30), each its own line. */
    'assistant.extension':   ['Extension decided through the Assistant', '', 'ops'],
    'assistant.stage':       ['Task moved through the Assistant', '', 'ops'],
    'assistant.taken':       ['Task taken through the Assistant', '', 'ops'],
    'assistant.checklist':   ['Checklist item ticked through the Assistant', '', 'ops'],
    'assistant.followup':    ['Follow-up done through the Assistant', '', 'clients'],
    'assistant.client':      ['Client stage changed through the Assistant', '', 'clients'],
    /* A run a colleague scheduled through the Assistant, or cancelled. */
    'assistant.schedule':    ['Scheduled through the Assistant', '', 'ops'],
    'client.added':          ['Client added', 'is-ok', 'clients'],
    'team.added':            ['Team member added', 'is-ok', 'team'],
    'team.changed':          ['Access changed', 'is-warn', 'team'],
    'team.edited':           ['Team member edited', '', 'team'],
    'team.invited':          ['Invitation sent', '', 'team'],
    'team.revealed':         ['Personal detail shown', '', 'team'],
    'team.group_added':      ['Role added', 'is-ok', 'team'],
    'team.group_changed':    ['Role changed', 'is-warn', 'team'],
    'team.group_removed':    ['Role removed', 'is-danger', 'team'],
    /* Company assets (2026-12-05): each act on the register, under Team. */
    'asset.added':           ['Asset added', 'is-ok', 'team'],
    'asset.edited':          ['Asset edited', '', 'team'],
    'asset.deleted':         ['Asset deleted', 'is-danger', 'team'],
    'asset.assigned':        ['Asset assigned', '', 'team'],
    'asset.returned':        ['Asset returned', '', 'team'],
    'asset.acknowledged':    ['Asset acknowledged', 'is-ok', 'team'],
    'asset.undone':          ['Asset change undone', 'is-warn', 'team'],
    'asset.file':            ['Asset file changed', '', 'team'],
    'asset.type':            ['Asset types changed', 'is-warn', 'team'],
    /* Shared equipment loans (release 1b): taken out, returned, undone. */
    'asset.loaned':          ['Equipment taken out', '', 'team'],
    'asset.loan_returned':   ['Equipment returned', '', 'team'],
    'asset.loan_undone':     ['Equipment change undone', 'is-warn', 'team'],
    /* Release 2 (2026-12-06): damage reports, decisions, payments,
       repairs, disposal and the yearly check. */
    'asset.reported':        ['Damage reported', 'is-warn', 'team'],
    'asset.report_edited':   ['Damage report edited', '', 'team'],
    'asset.report_deleted':  ['Damage report deleted', 'is-danger', 'team'],
    'asset.recommended':     ['Damage recommendation made', '', 'team'],
    'asset.decided':         ['Damage decision made', '', 'team'],
    'asset.reverted':        ['Damage decision reverted', 'is-warn', 'team'],
    'asset.accepted':        ['Damage decision accepted', 'is-ok', 'team'],
    'asset.disputed':        ['Damage decision disputed', 'is-warn', 'team'],
    'asset.paid':            ['Damage payment recorded', '', 'team'],
    'asset.deducted':        ['Salary deductions marked as deducted', '', 'team'],
    'asset.repair':          ['Asset repair changed', '', 'team'],
    'asset.repaired':        ['Asset repaired', 'is-ok', 'team'],
    'asset.disposed':        ['Asset disposal changed', 'is-warn', 'team'],
    'asset.check':           ['Yearly asset check', '', 'team'],
    'client.removed':        ['Client removed', 'is-danger', 'review'],
    'client.deleted':        ['Client deleted', 'is-danger', 'clients'],
    'client.delete_refused': ['Incorrect delete code', 'is-danger', 'clients'],
    'review.removed':        ['Removed from review', 'is-warn', 'review'],
    'client.edited':         ['Client edited', '', 'clients'],
    'client.stage':          ['Stage changed', '', 'clients'],
    'client.billing':        ['Billing updated', '', 'clients'],
    'client.brand':          ['Brand updated', '', 'clients'],
    'client.quotation':      ['Quotation', '', 'clients'],
    'client.work_order':     ['Work order', '', 'clients'],
    /* A prospect's or client's own step on a quotation link (QUOTATION LINK
       ACTIVITY, 2026-11-25), each line opening to its visit. */
    'quotation.requested':   ['Quotation requested', '', 'clients'],
    'quotation.opened':      ['Quotation link opened', '', 'clients'],
    'quotation.changes':     ['Changes requested', '', 'clients'],
    'quotation.withdrawn':   ['Change request withdrawn', '', 'clients'],
    'quotation.declined':    ['Quotation declined', '', 'clients'],
    'quotation.signed':      ['Quotation signed', 'is-ok', 'clients'],
    'client.service':        ['Service added', 'is-ok', 'clients'],
    'client.service_changed': ['Service changed', '', 'clients'],
    'client.service_removed': ['Service removed', 'is-danger', 'clients'],
    'client.service_restored': ['Service restored', 'is-ok', 'clients'],
    'client.service_deleted': ['Service deleted', 'is-danger', 'clients'],
    'report.created':        ['Report started', 'is-ok', 'reports'],
    'report.submitted':      ['Report submitted', '', 'reports'],
    'report.returned':       ['Report returned', 'is-warn', 'reports'],
    'report.reassigned':     ['Reviewer changed', '', 'reports'],
    'report.confirmed':      ['Report confirmed', 'is-ok', 'reports'],
    'report.published':      ['Report published', 'is-ok', 'reports'],
    'report.revised':        ['Report revised', '', 'reports'],
    'report.unpublished':    ['Report unpublished', 'is-warn', 'reports'],
    'report.deleted':        ['Report deleted', 'is-danger', 'reports'],
    'report.version_deleted': ['Version deleted', 'is-danger', 'reports'],
    /* Every save and every Draft with AI, filed by the page (2026-10-01). */
    'report.saved':          ['Report saved', '', 'reports'],
    /* The Handbook (2026-10-01): its files and their versions. */
    'handbook.added':        ['File added', 'is-ok', 'handbook'],
    'handbook.edited':       ['File edited', '', 'handbook'],
    'handbook.version':      ['New version', '', 'handbook'],
    'handbook.archived':     ['File archived', 'is-warn', 'handbook'],
    'handbook.restored':     ['File restored', '', 'handbook'],
    'handbook.deleted':      ['File deleted', 'is-danger', 'handbook'],
    /* Video Scripts (2026-10-09): written, shared, decided by the client,
       ticked on the day. */
    'script.created':        ['Script started', 'is-ok', 'scripts'],
    'script.saved':          ['Script saved', '', 'scripts'],
    'script.shared':         ['Script published', 'is-ok', 'scripts'],
    'script.unshared':       ['Script unpublished', 'is-warn', 'scripts'],
    'script.approved':       ['Script approved', 'is-ok', 'scripts'],
    'script.changes':        ['Changes requested', 'is-warn', 'scripts'],
    'script.shot':           ['Scene shot', '', 'scripts'],
    'script.link':           ['Script link reset', 'is-warn', 'scripts'],
    'script.deleted':        ['Script deleted', 'is-danger', 'scripts'],
    'report.ai_drafted':     ['AI used', '', 'reports'],
    'report.ai_failed':      ['AI failed', 'is-warn', 'reports'],
    /* The Report audit's reading of Meta (2026-10-09), filed by the database. */
    'report.audited':        ['Report audit', '', 'reports'],
    'document.issued':       ['Document issued', 'is-ok', 'register'],
    'document.voided':       ['Document voided', 'is-danger', 'register'],
    'document.restored':     ['Document restored', 'is-ok', 'register'],
    'document.deleted':      ['Document deleted', 'is-danger', 'register'],
    'document.reissued':     ['Document reissued', '', 'register'],
    /* A document template made, changed, removed or restored (2026-12-02). */
    'document.template':     ['Document template changed', '', 'register'],
    'register.added':        ['Document logged', 'is-ok', 'register'],
    'register.edited':       ['Document edited', '', 'register'],
    /* A supplier (2026-10-18), filed by the database under Suppliers. */
    'supplier.added':        ['Supplier added', 'is-ok', 'suppliers'],
    'supplier.edited':       ['Supplier edited', '', 'suppliers'],
    'supplier.approved':     ['Supplier approved', 'is-ok', 'suppliers'],
    'supplier.deleted':      ['Supplier deleted', 'is-danger', 'suppliers'],
    'service.added':         ['Rate Card service added', 'is-ok', 'services'],
    'service.changed':       ['Rate Card service changed', '', 'services'],
    'service.off':           ['Rate Card service set inactive', 'is-warn', 'services'],
    'service.on':            ['Rate Card service set active', 'is-ok', 'services'],
    'service.deleted':       ['Rate Card service deleted', 'is-danger', 'services'],
    'service.published':     ['Rate Card published', 'is-ok', 'services'],
    'client.touch':          ['Call or visit logged', '', 'clients'],
    /* WhatsApp (2026-10-10): a message sent by hand, and a purpose's
       template chosen or switched. */
    'wa.sent':               ['Sent on WhatsApp', '', 'whatsapp'],
    'wa.template':           ['Template changed', '', 'whatsapp'],
    'email.sent':            ['Email sent', '', 'whatsapp'],
    'client.review_on':      ['Added to review', 'is-ok', 'clients'],
    'contact.portal_on':     ['Portal enabled', 'is-ok', 'clients'],
    'contact.portal_off':    ['Portal revoked', 'is-warn', 'clients'],
    'contact.portal_invite': ['Invitation sent', '', 'clients'],
    'contact.deleted':       ['Contact deleted', 'is-danger', 'clients'],
    'request.raised':        ['Request raised', 'is-warn', 'clients'],
    'request.added':         ['Request recorded', '', 'clients'],
    'request.deleted':       ['Request deleted', 'is-danger', 'clients'],
    'request.changed':       ['Request changed', '', 'clients'],
    'request.replied':       ['Request answered', '', 'clients'],
    'contact.added':         ['Contact added', 'is-ok', 'clients'],
    'contact.edited':        ['Contact edited', '', 'clients'],
    'contact.restored':      ['Contact restored', 'is-ok', 'clients'],
    'client.touch_edited':   ['Call or visit edited', '', 'clients'],
    'client.touch_removed':  ['Call or visit removed', 'is-warn', 'clients'],
    'client.touch_deleted':  ['Call or visit deleted', 'is-danger', 'clients'],
    'client.touch_restored': ['Call or visit restored', 'is-ok', 'clients'],
    'client.action_done':    ['Action done', 'is-ok', 'clients'],
    'client.action_reopened':['Action reopened', 'is-warn', 'clients'],
    'contact.primary':       ['Primary contact set', '', 'clients'],
    'contact.removed':       ['Contact removed', 'is-danger', 'clients'],
    'set.deleted':           ['Content set deleted', 'is-danger', 'review'],
    'post.deleted':          ['Post deleted', 'is-danger', 'review'],
    'set.published':         ['Published', 'is-ok', 'review'],
    'set.withdrawn':         ['Unpublished', 'is-warn', 'review'],
    'link.reset':            ['Access link reset', 'is-warn', 'review'],
    'reapproval.requested':  ['Resent for approval', 'is-warn', 'review'],
    /* What a client and a creator did, not only what we did. The record is
       what answers a dispute, and it held one side of every conversation:
       a client approved a post and the portal kept the verdict in `reviews`
       alone, which no screen reads as a history. These carry the name the
       person typed as the actor, so the row says who, what and when. */
    'review.approved':       ['Approved', 'is-ok', 'review'],
    'review.unconfirmed':    ['Confirmation reverted', 'is-warn', 'review'],
    'review.changes':        ['Changes requested', 'is-warn', 'review'],
    'request.withdrawn':     ['Request withdrawn', 'is-warn', 'clients'],
    'request.reinstated':    ['Request reinstated', '', 'clients'],
    // Short links. Named apart from link.reset above, which is the client's
    // access link and a different thing entirely.
    'shortlink.created':     ['Link created', 'is-ok', 'links'],
    'shortlink.updated':     ['Link changed', 'is-warn', 'links'],
    'shortlink.deleted':     ['Link deleted', 'is-danger', 'links'],
    'shortlink.imported':    ['Links imported', 'is-ok', 'links'],
    // Creator campaigns and the creators list behind them.
    'campaign.created':      ['Campaign created', 'is-ok', 'campaigns'],
    'campaign.edited':       ['Campaign edited', '', 'campaigns'],
    'campaign.opened':       ['Published', 'is-ok', 'campaigns'],
    'campaign.closed':       ['Unpublished', 'is-warn', 'campaigns'],
    'campaign.deleted':      ['Campaign deleted', 'is-danger', 'campaigns'],
    'campaign.locked':       ['Selection accepted', 'is-ok', 'campaigns'],
    'campaign.keyed':        ['Picked for client', '', 'campaigns'],
    'campaign.unkeyed':      ['Selection undone', 'is-warn', 'campaigns'],
    'campaign.offered':      ['Creators offered', '', 'campaigns'],
    'campaign.unoffered':    ['Creators removed', 'is-warn', 'campaigns'],
    'campaign.rate':         ['Rate changed', 'is-warn', 'campaigns'],
    'campaign.stage':        ['Stage changed', '', 'campaigns'],
    'campaign.task_linked':  ['Task linked', '', 'campaigns'],
    'campaign.task_unlinked': ['Task unlinked', '', 'campaigns'],
    'campaign.unbooked':     ['Back to options', 'is-warn', 'campaigns'],
    'campaign.withdrawn':    ['Creator withdrawn', 'is-danger', 'campaigns'],
    'campaign.whatsapp':     ['Sent on WhatsApp', '', 'campaigns'],
    'campaign.confirmed':    ['Selection confirmed', 'is-ok', 'campaigns'],
    'campaign.submitted':    ['Draft submitted', '', 'campaigns'],
    'campaign.rated':        ['Booking rated', '', 'campaigns'],
    'campaign.replaced':     ['Creator replaced', 'is-danger', 'campaigns'],
    'campaign.reinstated':   ['Creator reinstated', 'is-ok', 'campaigns'],
    'campaign.invoice':      ['Invoice number set', '', 'campaigns'],
    'campaign.invoice_file': ['Invoice uploaded', 'is-ok', 'campaigns'],
    'campaign.invoice_removed': ['Invoice removed', 'is-warn', 'campaigns'],
    'campaign.bulk':         ['Dates applied', '', 'campaigns'],
    'campaign.dates':        ['Schedule updated', '', 'campaigns'],
    'creator.added':         ['Creator added', 'is-ok', 'campaigns'],
    'creator.updated':       ['Creator edited', '', 'campaigns'],
    'creator.removed':       ['Creator removed', 'is-danger', 'campaigns'],
    'creator.off':           ['Creator inactive', 'is-warn', 'campaigns'],
    'creator.on':            ['Creator active', 'is-ok', 'campaigns'],
    'creator.links':         ['Links updated', '', 'campaigns'],
    'creator.links_self':    ['Creator updated links', 'is-warn', 'campaigns'],
    'creator.links_restored': ['Links restored', 'is-ok', 'campaigns'],
    'creator.code':          ['Portal link reset', 'is-warn', 'campaigns'],
    /* Written for months and never named here, so each row landed in the
       record with no label and no section: a tag a function writes is
       always one this map names. */
    'qr.created':            ['QR code created', 'is-ok', 'links'],
    'qr.revoked':            ['QR code revoked', 'is-warn', 'links'],
    'qr.restored':           ['QR code restored', 'is-ok', 'links'],
    'document.signed':       ['Letter signed', 'is-ok', 'register'],
    'document.unsigned':     ['Signature cleared', 'is-warn', 'register'],
    'document.verified':     ['Letter verified', 'is-ok', 'register'],
    'document.superseded':   ['Letter replaced', 'is-warn', 'register'],
    'campaign.review':       ['Draft reviewed', '', 'campaigns'],
    'campaign.results':      ['Results entered', '', 'campaigns'],
    'service.override':      ['Price overridden', 'is-warn', 'clients'],
    /* Content Review wrote nothing for the everyday acts on a set. */
    'set.created':           ['Set created', 'is-ok', 'review'],
    'set.renamed':           ['Set renamed', '', 'review'],
    'set.month':             ['Content month changed', '', 'review'],
    'set.task_linked':       ['Task linked', '', 'review'],
    'set.task_unlinked':     ['Task unlinked', '', 'review'],
    'post.added':            ['Posts added', 'is-ok', 'review'],
    'post.edited':           ['Post edited', '', 'review'],
    'post.combined':         ['Posts combined into a carousel', '', 'review'],
    'post.split':            ['Carousel split into posts', '', 'review'],
    'post.restored':         ['Posts restored', '', 'review'],
    'client.handles':        ['Handles updated', '', 'review'],
    'client.profile':        ['Settings updated', '', 'review'],
    'client.drive':          ['Drive folder set', '', 'review'],
    'drive.imported':        ['Imported from Drive', 'is-ok', 'review'],
    /* A file the team handed in for a creator, from the console. */
    'campaign.file_added':   ['Draft uploaded', '', 'campaigns'],
    'campaign.file_hidden':  ['File hidden from the client', '', 'campaigns'],
    'campaign.file_shown':   ['File restored for the client', '', 'campaigns'],
    'campaign.file_deleted': ['Approved file deleted', '', 'campaigns'],
    'campaign.qc':           ['Quality checked', '', 'campaigns']
  };
  /* ROUTINE ENTRIES (ACTIVITY KEPT BY KIND, 2026-11-28; the user: "keep 7
     only"): the everyday steps the Activity record keeps for the routine
     months (Settings, Records kept, 3), every other tag the key months
     (36). `activity_routine()` in SQL restates this list and
     `tests/actkeepsql.js` holds the two equal; a tag on neither is key,
     the safe side. Saves and drafts, stage moves, messages and notices
     sent, links opened, schedules and everyday edits to a set or a
     booking; never money, a document, a delete, access, Settings, a
     client's or a creator's decision. */
  var ACTION_ROUTINE = [
    'assistant.call', 'assistant.campaign', 'assistant.checklist', 'assistant.client', 'assistant.followup', 'assistant.meeting',
    'assistant.report', 'assistant.schedule', 'assistant.set', 'assistant.stage', 'assistant.taken',
    'assistant.task', 'assistant.whatsapp',
    'campaign.bulk', 'campaign.closed', 'campaign.dates', 'campaign.file_added', 'campaign.file_hidden',
    'campaign.file_shown', 'campaign.keyed', 'campaign.offered', 'campaign.opened', 'campaign.qc',
    'campaign.rated', 'campaign.results', 'campaign.stage', 'campaign.task_linked', 'campaign.task_unlinked',
    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp',
    'client.action_done', 'client.action_reopened', 'client.drive', 'client.handles', 'client.review_on',
    'client.stage', 'client.touch', 'client.touch_edited', 'client.touch_restored',
    'creator.links', 'creator.links_restored', 'creator.links_self',
    'document.verified', 'drive.imported', 'email.sent', 'ops.trip_closed',
    'post.added', 'post.edited', 'quotation.opened', 'reapproval.requested',
    'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed', 'report.created',
    'report.reassigned', 'report.returned', 'report.revised', 'report.saved', 'report.submitted',
    'script.created', 'script.saved', 'script.shot',
    'set.created', 'set.month', 'set.published', 'set.renamed', 'set.task_linked', 'set.task_unlinked', 'set.withdrawn',
    'wa.sent'];
  /* The same order as the rail, because they are the same sections and a
     person who has learned one sequence should not have to learn a second.
     All sections leads, being the view somebody lands on (never Everything). */
  var ACT_SECTION = { all: 'All sections',
                      ops: 'My Work', review: 'Content Review', scripts: 'Video Scripts', reports: 'Reports', whatsapp: 'Messages',
                      clients: 'Clients', campaigns: 'Creators', suppliers: 'Suppliers',
                      register: 'Documents', hr: 'HR Letters', services: 'Services', links: 'Short Links',
                      team: 'Team', performance: 'Performance', handbook: 'Handbook' };
  /* The steps of a review, read through perf_activity(): when, the step,
     whose month, who. Never a score, a grade or a dispute's words. */
  var PERF_STEP = { released: 'Review shared', disputed: 'Query raised', decided: 'Query answered',
                    acknowledged: 'Review acknowledged', finalised: 'Review finalised', reopened: 'Review reopened',
                    returned: 'Reverted to draft', printed: 'Record downloaded', deleted: 'Record deleted',
                    opened: 'Review opened', 'self.saved': 'Self-rating saved',
                    /* Recognition (2026-11-22): every step, whose month it is. */
                    'recognition.given': 'Recognition given', 'recognition.withdrawn': 'Recognition withdrawn',
                    'recognition.restored': 'Recognition restored', 'recognition.confirmed': 'Recognition confirmed',
                    'recognition.declined': 'Recognition declined', 'recognition.reverted': 'Recognition decision reverted' };

  /* The section only appears for people on the viewer list. The database
     enforces this too, so hiding it here is convenience rather than the
     control itself. */
  var maySeeActivity = false;

  function gateActivity() {
    /* The record has parts now, so a group may hold none of the section and
       one of its parts: the link is drawn where any part is readable, and the
       Section select offers only the parts held. */
    maySeeActivity = may('activity', 'view') || may('team.performance', 'view') || PARTS.activity.some(function (k) {
      return may('activity.' + k, 'view');
    });
    showActivityLink();
  }

  /* The record covers the whole portal, not one section of it, so it is
     offered wherever you are. Hiding it is convenience; the database is what
     actually refuses. */
  function showActivityLink() {
    $('activityOpen').hidden = !maySeeActivity;
    if ($('settingsOpen')) $('settingsOpen').hidden = !(meLoaded && sectionAllowed('settings'));
    if ($('handbookOpen')) $('handbookOpen').hidden = !(meLoaded && sectionAllowed('handbook'));
    if ($('delReqOpen')) {
      var drWas = $('delReqOpen').hidden;
      $('delReqOpen').hidden = !(meLoaded && isAdminMe() && window.ADspaceDelReq);
      if (drWas && !$('delReqOpen').hidden) readDelReq();
    }
    if (meLoaded) paintTabbar();
  }

  /* The build this console is running, at the rail's foot: the
     deploy's day in Malaysia, then the commit, as one token (261117.7506;
     the user, 2026-11-17: shorter).
     /version.json is written by the Pages build itself; read raw (no build
     ran) or not at all, the line stays hidden. */
  function showVersion() {
    var box = $('appVersion');
    if (!box || !window.fetch) return;
    fetch('/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || /[{}%]/.test(v.commit + v.built)) return;
      var at = new Date(v.built);
      if (isNaN(at)) return;
      var sha = String(v.commit || '').slice(0, 7);
      if (!build.loaded) build.loaded = buildOf(v);
      var ver = new Date(at.getTime() + window.ADspaceClock.OFFSET).toISOString().slice(2, 10).replace(/-/g, '');
      /* The line shows the commit's first four characters (2026-12-03: the
         user, read at a glance as the hash begins; room for the Handbook's
         mark, 2026-11-11); its name and hover hold all seven. */
      box.textContent = ver + (/^[0-9a-f]{7}$/.test(sha) ? '.' + sha.slice(0, 4) : '');
      box.setAttribute('aria-label', 'Refresh app, ' + ver + (/^[0-9a-f]{7}$/.test(sha) ? '.' + sha : ''));
      box.title = box.getAttribute('aria-label');
      box.hidden = false;
    }).catch(function () {});
  }
  /* ===== The latest build (2026-11-17; the user: "ok build it", so that
     everyone ends up on the same merged build). Every minute the console's
     check runs (js/maintenance.js `often`), it also reads /version.json:
     Pages answers it, so it is no line Supabase meters. A build newer than
     the one this page loaded draws #buildBar (A new version is available.,
     Refresh) and nothing more: the colleague refreshes when they choose
     (review 2026-11-17: an unsaved commentary was lost to a refresh made
     by itself). The build an admin requires (`build_require`, Settings:
     Portal, answered by `page_pulse` as `build`) is stricter: a console
     below it, on screen, refreshes within the minute once idle, once for
     that build (a page still below it after one refresh waits for Refresh
     now), its bar saying so. Idle is nothing open over the page (a sheet, a
     question, a menu, a popover, the finder, the guide), no field holding
     the caret, no request out, and nothing the page would warn about on
     leaving (each page's own beforeunload guard, asked with a probe: a
     held file, an upload, a script being edited, a draft being written).
     Read raw (no build in version.json), nothing happens. A refresh is
     Refresh app's (js/refresh.js), so the installed app takes its new
     files too, and nobody is signed out. */
  var build = { loaded: null, live: null, min: null, timer: null };
  function buildOf(v) {
    if (!v || /[{}%]/.test(String(v.commit) + String(v.built))) return null;
    var t = Date.parse(v.built), c = String(v.commit || '').toLowerCase();
    return isNaN(t) || !/^[0-9a-f]{7,40}$/.test(c) ? null : { commit: c, built: t };
  }
  function buildNewer() { return !!(build.loaded && build.live && build.live.built > build.loaded.built); }
  function buildBelow() {
    var m = build.min;
    return !!(build.loaded && m && m.commit && Date.parse(m.built) > build.loaded.built);
  }
  function seenOn(el) { return el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'; }
  function consoleIdle() {
    var over = document.querySelectorAll('.sheet:not([hidden]), .kmenu:not([hidden]), .popcard:not([hidden]), ' +
      '.picker:not([hidden]), .guidecard, .canvas:not([hidden]), .bulkbar:not([hidden])');
    for (var i = 0; i < over.length; i++) if (seenOn(over[i])) return false;
    var a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return false;
    if (window.ADspaceAPI && ADspaceAPI.loading && ADspaceAPI.loading.busy > 0) return false;
    var probe;
    try { probe = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(probe); } catch (e) { return false; }
    return !probe.defaultPrevented;
  }
  function buildRefresh(auto) {
    try {
      var last = Number(sessionStorage.getItem('adspace-build-reload')) || 0;
      if (Date.now() - last < 3 * 60000) return;
      /* One refresh by itself for each build required, never a loop. */
      if (auto && sessionStorage.getItem('adspace-build-for') === build.min.commit) return;
      sessionStorage.setItem('adspace-build-reload', String(Date.now()));
      if (auto) sessionStorage.setItem('adspace-build-for', build.min.commit);
    } catch (e) {}
    var b = $('appVersion');
    if (b && !b.hidden) { b.click(); return; }
    if (window.ADspaceRefresh) window.ADspaceRefresh.hard(); else location.reload();
  }
  function buildCheck() {
    if (buildBelow() && document.visibilityState === 'visible' && consoleIdle()) buildRefresh(true);
  }
  function paintBuild() {
    var bar = $('buildBar');
    if (!bar) return;
    var below = buildBelow(), on = below || buildNewer();
    bar.hidden = !on;
    if (on) {
      $('buildWord').textContent = below ? 'A new version is required. The console will refresh when no form is open.'
                                         : 'A new version is available.';
      $('buildGo').textContent = below ? 'Refresh now' : 'Refresh';
    }
    if (below && !build.timer) build.timer = setInterval(buildCheck, 5000);
    if (!below && build.timer) { clearInterval(build.timer); build.timer = null; }
    if (below) buildCheck();
  }
  function readBuild() {
    if (!build.loaded || !window.fetch) return;
    fetch('/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      var b = buildOf(v);
      if (!b) return;
      build.live = b;
      paintBuild();
    }).catch(function () {});
  }
  function takeBuildMin(m) {
    build.min = m && m.commit && m.built ? m : null;
    paintBuild();
    if (window.ADspaceSettings && ADspaceSettings.buildChanged) ADspaceSettings.buildChanged(build.min);
  }
  if ($('buildGo')) $('buildGo').addEventListener('click', function () {
    try { sessionStorage.removeItem('adspace-build-reload'); } catch (e) {}
    buildRefresh();
  });
  if (window.ADspaceMaintenance && window.ADspaceMaintenance.often) {
    window.ADspaceMaintenance.often('build', function (m) { takeBuildMin(m); }, function () {
      if (!me) return;
      db.rpc('build_state').then(function (r) { if (r && !r.error && r.data && !r.data.error) takeBuildMin(r.data.min); }).catch(function () {});
    }, { each: readBuild });
  }
  showVersion();
  /* A press on the build refreshes the app (the user, 2026-10-12: "refresh
     app build on tapping the text"): the installed app has no reload
     button, and this also takes an old copy off the phone (js/refresh.js)
     and keeps the sign-in. */
  /* Five presses within three seconds open Screen check instead
     (js/screencheck.js, 2026-11-30): the refresh waits SCREEN_GAP after
     each press, so a run of presses never reloads before the fifth. */
  var verTaps = [], verTimer = 0, SCREEN_GAP = 800;
  if ($('appVersion')) $('appVersion').addEventListener('click', function () {
    /* The press says it is at work until the page reloads (2026-11-10):
       the line turns its ring and the loading line runs under the head. */
    var b = $('appVersion'), now = Date.now();
    verTaps = verTaps.filter(function (t) { return now - t < 3000; });
    verTaps.push(now);
    clearTimeout(verTimer);
    if (verTaps.length >= 5) {
      verTaps = [];
      if (b.classList.contains('is-busy')) {
        b.classList.remove('is-busy');
        b.removeAttribute('aria-busy');
        if (window.ADspaceAPI && ADspaceAPI.loading) ADspaceAPI.loading.end();
      }
      need('screencheck').then(function () { window.ADspaceScreenCheck.open(b); }).catch(function () {});
      return;
    }
    if (!b.classList.contains('is-busy')) {
      b.classList.add('is-busy');
      b.setAttribute('aria-busy', 'true');
      if (window.ADspaceAPI && ADspaceAPI.loading) ADspaceAPI.loading.begin();
    }
    verTimer = setTimeout(function () {
      if (window.ADspaceRefresh) window.ADspaceRefresh.hard(); else location.reload();
    }, SCREEN_GAP);
  });

  function shutActivity() { $('activitySheet').hidden = true; }

  if ($('settingsOpen')) $('settingsOpen').addEventListener('click', function () {
    if (rail && rail.isOpen && rail.isOpen()) rail.shut();
    railPress('settings');
  });
  /* The Handbook is a mark at the rail's foot (2026-11-11), beside
     Settings', not a section of the rail. */
  if ($('handbookOpen')) $('handbookOpen').addEventListener('click', function () {
    if (rail && rail.isOpen && rail.isOpen()) rail.shut();
    railPress('handbook');
  });
  if ($('noAccessHandbook')) $('noAccessHandbook').addEventListener('click', function () { visitSection('handbook'); });
  /* Delete requests (2026-11-17): a mark at the rail's foot for an admin,
     red while any request waits; read with the sign-in reads and again
     after each decision (js/delreq.js hands the count back). */
  var delReqWaiting = 0;
  function readDelReq() {
    if (window.ADspaceDelReq && window.ADspaceDelReq.count) window.ADspaceDelReq.count().then(setDelReq);
  }
  function setDelReq(n) {
    delReqWaiting = Number(n) || 0;
    var b = $('delReqOpen'), d = b && b.querySelector('.railfoot-dot');
    var word = delReqWaiting ? ', ' + delReqWaiting + ' waiting' : '';
    if (d) { d.hidden = !delReqWaiting; d.querySelector('.sr').textContent = word; }
    var more = $('tabMore'), md = more && more.querySelector('.tabbar-dot');
    if (more && delReqWaiting && !md) { md = document.createElement('span'); md.className = 'tabbar-dot'; md.innerHTML = '<span class="sr"></span>'; more.appendChild(md); }
    if (md && !delReqWaiting) md.remove();
    else if (md) md.querySelector('.sr').textContent = ', Delete requests' + word;
  }
  if ($('delReqOpen')) $('delReqOpen').addEventListener('click', function () {
    if (rail && rail.isOpen && rail.isOpen()) rail.shut();
    window.ADspaceDelReq.open();
  });
  $('activityOpen').addEventListener('click', function () {
    $('activitySheet').hidden = false;
    loadActivity();
  });
  $('activityClose').addEventListener('click', shutActivity);
  $('activitySheet').addEventListener('click', function (e) {
    if (e.target === $('activitySheet')) shutActivity();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') shutActivity();
  });

  /* Filtered by section and grouped by day. Sixty rows in one unbroken column
     was a scroll with no landmarks in it; a date heading gives the eye
     somewhere to stop, and the Section select answers "what happened in
     campaigns" without reading past everything else. */
  var actFilter = 'all';
  var actRows = [];

  function sectionOf(action) { return (ACTION_LABEL[action] || [])[2] || 'other'; }
  /* An HR letter's history is its own part (HR HISTORY APART, 2026-10-24):
     a Documents tag filed under subject HR. */
  function sectionOfRow(a) {
    if (a._section) return a._section;
    var s = sectionOf(a.action);
    return s === 'register' && a.subject === 'HR' ? 'hr' : s;
  }
  function monthLong(p) {
    return ADspaceClock.month(String(p).slice(0, 7), { long: true }) || String(p);
  }

  function paintActivity() {
    var box = $('activityList');
    /* Performance's steps stand beside the log only as far back as the log
       is read (the last days first, then each earlier page). */
    var rows = actRows.filter(function (a) {
      return (actFilter === 'all' || sectionOfRow(a) === actFilter) &&
        (a._section !== 'performance' || !actFloor || String(a.created_at) >= actFloor);
    });
    if ($('activitySection').value !== actFilter) $('activitySection').value = actFilter;
    var R = window.ADspaceRecords;
    if (!rows.length) {
      box.innerHTML = '<div class="empty">' + esc(actMore() ? R.none(actPage && actPage.days) :
        'Nothing recorded' + (actFilter === 'all' ? '' : ' in ' + ACT_SECTION[actFilter]) + '.') + '</div>';
    } else {
      /* One line an entry, a heading a day, runs folded (js/records.js). */
      R.paint(box, rows.map(recordOf));
    }
    /* The list ends where its read did: Show more reads the next page of
       the same section (ACT-1, 2026-10-22; the last days first,
       2026-11-28). */
    if (actMore()) {
      var b = R.earlier(box, readOlder);
      if (b) b.id = 'activityOlder';
    }
  }
  /* A tag that is read on its own is never folded into the entry beside it:
     Performance, an HR document, a void or a delete, billing, money and
     access. */
  var STICKY = /deleted|voided|removed|billing|\.rate$|invoice|team\.changed|group_|numbering|withdrawn|replaced/;
  /* A client's decision on a draft and a creator's hand-in are each read on
     their own: three change requests sent in one minute were one line with
     three notes joined (the user, 2026-09-27: "combined is hard to read"). */
  var OWN_LINE = /^campaign\.(review|submitted)$/;
  function stickyOf(a) {
    return a._section === 'performance' || a.subject === 'HR' || STICKY.test(a.action || '') ||
      OWN_LINE.test(a.action || '');
  }
  /* What a line is about, for the fold: its subject, and for a document its
     reference as well, because one client holds many documents and the
     subject alone folded three references into one line (2026-09-27). */
  function keyOf(a) {
    var act = a.action || '';
    if (BOOKING.test(act)) {
      /* A booking's line names its creator first ("恩比 · back to …"), and
         one campaign holds many creators: the fold keys on both. */
      var who = String(a.detail || '').split(' \u00b7 ')[0].trim();
      return (a.subject || '') + '|' + who;
    }
    if (!/^(register|document)\./.test(act)) return null;
    var ref = String(a.detail || '').split(/ \u00b7 |: /)[0].trim();
    return (a.subject || '') + '|' + ref;
  }
  var BOOKING = /^campaign\.(stage|file_added|qc|dates|unbooked|reinstated|keyed|unkeyed|review)$/;
  /* Words the first row already says are not said again on the second:
     "quality checked by Alex Doe" under Alex Doe's Quality checked, and
     "schedule updated" under Schedule updated. Read off rows written before
     the words were dropped as well. */
  function detailOf(a) {
    var d = String(a.detail || '');
    if (a.action === 'campaign.qc') d = d.replace(/ \u00b7 quality checked by [^\u00b7]*?(?= \u00b7 |$)/, '');
    if (a.action === 'campaign.dates') d = d.replace(/ \u00b7 schedule updated$/, '');
    return d;
  }
  /* A line's facts (QUOTATION LINK ACTIVITY, 2026-11-25): written by a
     function alone (`activity_log.meta`), read when the line is opened:
     the reference, who, the device, the place, the time to the second and
     the visit's reference. A caller's address is never among them. */
  var FACT_WHO = { 'quotation.requested': 'Requested by', 'quotation.signed': 'Signed by' };
  function placeOf(m) {
    var c = String(m.country || '').toUpperCase(), name = '';
    if (/^[A-Z]{2}$/.test(c)) {
      try { name = new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch (e) { name = c; }
    }
    return [String(m.city || ''), name].filter(Boolean).join(', ');
  }
  function factsOf(a) {
    var m = a.meta;
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    var at = a.created_at ? ADspaceClock.date(a.created_at) + ', ' + ADspaceClock.clock(a.created_at, { sec: true }) + ' (' + ADspaceClock.GMT + ')' : '';
    var f = [['Reference', m.ref], [FACT_WHO[a.action] || 'Contact', m.name], ['Email', m.email],
      ['Device', m.device], ['Location', placeOf(m)], ['Time', at], ['Visit reference', m.session]]
      .filter(function (x) { return x[1] != null && String(x[1]) !== ''; })
      .map(function (x) { return [x[0], String(x[1])]; });
    return f.length ? f : null;
  }
  function recordOf(a) {
    var meta = a._section === 'performance' ? [PERF_STEP[a.kind] || a.kind, ''] : (ACTION_LABEL[a.action] || [String(a.action || '').replace(/[._]/g, ' '), '']);
    var detail = detailOf(a), lead = '', rest = detail;
    /* A booking's entry names its creator first; where the page is the
       campaign's own, the creator is what the entry is about (`lead`), and
       the rest is what changed. */
    if (BOOKING.test(a.action || '')) {
      var parts = detail.split(' \u00b7 ');
      lead = parts[0]; rest = parts.slice(1).join(' \u00b7 ');
    }
    return { at: a.created_at, who: a._who || whoIs(a.actor_id, a.actor) || 'System', what: meta[0], on: a.subject || '',
             key: keyOf(a), detail: detail, lead: lead, rest: rest,
             tone: meta[1] === 'is-danger' ? 'is-danger' : '', sticky: stickyOf(a), facts: factsOf(a) };
  }

  /* The sections a reader may open in the record (its part, or Performance's
     grant), All sections first, in the rail's order: one select where a
     strip of fourteen tabs scrolled sideways (2026-10-11). */
  function actOffered(k) {
    if (k === 'all') return true;
    if (k === 'performance') return may('team.performance', 'view');
    if (k === 'hr') return may('activity.hr', 'view') && may('register.hr', 'view');
    return may('activity.' + k, 'view');
  }
  function fillActSections() {
    var sel = $('activitySection');
    sel.innerHTML = Object.keys(ACT_SECTION).filter(actOffered).map(function (k) {
      return '<option value="' + k + '">' + esc(ACT_SECTION[k]) + '</option>';
    }).join('');
    sel.value = actFilter;
  }
  /* `input` and `change` both fire; only a value that moved repaints. */
  ['input', 'change'].forEach(function (ev) {
    $('activitySection').addEventListener(ev, function () {
      var v = $('activitySection').value;
      if (!v || v === actFilter) return;
      actFilter = v;
      readActivity();
    });
  });

  /* Each section is read on its own (its tags, `actionsOf`), newest first,
     a page at a time: the newest 200 of every section filtered in the page
     left a quiet section (Handbook, Documents) reading Nothing recorded
     while its rows stood older than the 200th of the busy ones (ACT-1,
     2026-10-22). It opens on the last days (`ADspaceRecords.pager`). */
  var ACT_PAGE = 200, actSeq = 0, actPage = null, actFloor = null;
  function actionsOf(k) {
    return Object.keys(ACTION_LABEL).filter(function (a) { return ACTION_LABEL[a][2] === k; });
  }
  function actQuery() {
    var q = db.from('activity_log').select('*');
    if (actFilter === 'hr') q = q.in('action', actionsOf('register')).eq('subject', 'HR');
    else if (actFilter !== 'all') q = q.in('action', actionsOf(actFilter));
    return q;
  }
  /* Performance alone reads no log: its own steps, the last days first. */
  function actMore() {
    var older = actRows.some(function (a) { return a._section === 'performance' && actFloor && String(a.created_at) < actFloor; });
    return !!(actPage && actPage.more) || older;
  }
  /* Performance's steps come from their own function, read only where the
     part is held and the view takes them, and join the rest by time. A
     refused or missing read of them leaves the other sections as they are. */
  function perfRead() {
    if (!(actFilter === 'all' || actFilter === 'performance') || !may('team.performance', 'view')) return Promise.resolve([]);
    return db.rpc('perf_activity', { p_limit: 200 }).then(function (r) {
      var d = (r && r.data) || {};
      return (r && r.error) || d.error ? [] : (d.rows || []).map(function (x) {
        return { created_at: x.at, kind: x.kind, _section: 'performance',
                 _who: x.actor_name || x.actor || (x.auto ? 'Automatic' : ''),
                 subject: [x.member, x.period ? monthLong(x.period) : ''].filter(Boolean).join(' · '), detail: '' };
      });
    }).catch(function () { return []; });
  }
  function byTime(x, y) { return String(y.created_at).localeCompare(String(x.created_at)); }
  /* A read that fails is said with Try again, never Access denied in an
     empty line, never a page left on Loading (ACT-2, 2026-10-22). */
  function actFailed(why) {
    actPage = null; actRows = [];
    window.ADspaceState.failLine($('activityList'), 'The Activity record', why, readActivity);
  }
  function readActivity() {
    var seq = ++actSeq;
    window.ADspaceState.skeleton($('activityList'), 6);
    var pg = actPage = actFilter === 'performance' ? null : window.ADspaceRecords.pager(actQuery, ACT_PAGE);
    actFloor = pg ? pg.floor : new Date(Date.now() - window.ADspaceRecords.days() * 864e5).toISOString();
    Promise.all([pg ? pg.first() : Promise.resolve({ data: [] }), perfRead()]).then(function (both) {
      if (seq !== actSeq) return;
      var r = both[0] || {};
      if (r.error) { actFailed(r.error.message); return; }
      if (pg) actFloor = pg.floor;
      actRows = (r.data || []).concat(both[1] || []).sort(byTime);
      paintActivity();
    }).catch(function (e) {
      if (seq === actSeq) actFailed(e && e.message);
    });
  }
  function readOlder(btn) {
    var seq = actSeq, pg = actPage;
    if (!pg) { actFloor = null; paintActivity(); return; }
    pg.next().then(function (r) {
      if (seq !== actSeq) return;
      if (r.error) { btn.disabled = false; actFailed(r.error.message); return; }
      actFloor = pg.floor;
      actRows = actRows.concat(r.data || []).sort(byTime);
      paintActivity();
    }).catch(function (e) { if (seq === actSeq) actFailed(e && e.message); });
  }
  function loadActivity() {
    // Opening it from a section starts on that section, since that is almost
    // always what the question was about.
    actFilter = ACT_SECTION[section] && actOffered(section) ? section : 'all';
    fillActSections();
    readActivity();
  }

  /* Creating a client used to happen here, and separately inside Creator
     Campaigns, so the same company could be entered twice with neither place
     owning the record. A client is a company and belongs to the CRM; this
     section publishes their deliverables. */
  /* Enable client puts an Active client not yet in Content Review into it,
     its existing sets and link unchanged: the act Enable Content Review is on
     the client's record, offered here as well (the user, 2026-10-12: Add
     client read as making a new client). Drawn only while one is waiting. */
  function paintEnable() {
    var b = $('crEnable');
    if (b) b.hidden = !(state.reviewOff || []).length || !may('review.settings', 'work');
  }
  $('crEnable').addEventListener('click', function () {
    var btn = this, off = (state.reviewOff || []).slice();
    if (!off.length) return;
    var F = window.ADspaceForm;
    off.sort(F.byClient);
    var choices = off.map(function (c) { return [c.id, F.named(c.client_code, c.name)]; });
    window.ADspaceConfirm.ask({
      title: 'Enable Content Review',
      go: 'Enable',
      field: { label: 'Client', choices: choices }
    }, function (id) {
      var c = off.filter(function (x) { return x.id === id; })[0];
      if (!c) return;
      btn.disabled = true;
      setReviewHidden(c, false, 'clientMsg', function () {
        btn.disabled = false;
        loadClients();
        undoHere(c.name + ' added to Content Review.', function () {
          setReviewHidden(c, true, 'clientMsg', loadClients);
        }, $('clientMsg'));
      }, function () { btn.disabled = false; });
    });
  });

  function openClient(c) {
    state.client = c;
    state.batch = null;
    $('clientsView').hidden = true;
    $('workspace').hidden = false;
    $('workspace').classList.remove('is-set');
    $('setPanel').hidden = true;
    paintHead(c);
    msg('wsMsg', '');

    $('clientLink').value = shareUrl(c);
    $('openLink').href = reviewUrl(c);
    openDrawer(false);
    fillProfile(c);
    /* The handles and the logo are the client's Brand alone (2026-10-29);
       the head shows them as the record holds them now, so the row is read
       again on open, and an access code somebody has already changed is
       left as they typed it. */
    var before = { pass: c.passcode };
    db.from('clients').select(API.CLIENT_COLS).eq('id', c.id).single().then(function (r) {
      if (!r || r.error || !r.data || state.client !== c) return;
      Object.assign(c, r.data);
      fillProfile(c, before);
      paintHead(c);
    }, function () {});
    msg('profileMsg', '');
    linkLock($('wsLinkLock'), 'review', c.id, Boolean(c.passcode), 'review.settings');
    setUrl();
    loadBatches();
    if (!pendingScroll) window.ADspaceChrome.scrollTo(0);
  }

  /* The access code from the row. With `was`, it is only refilled while it
     still holds what it was filled with, so a fresh read never throws away
     what somebody has typed. */
  function fillProfile(c, was) {
    var el = $('ePass');
    if (el && !(was && el.value !== (was.pass || ''))) el.value = c.passcode || '';
    paintLock();
  }

  /* Back from a set is the client; back from the client is the list. */
  $('backToClients').addEventListener('click', function () {
    if (state.batch) closeBatch(); else showClients();
  });
  function closeBatch() {
    state.batch = null;
    $('setPanel').hidden = true;
    $('workspace').classList.remove('is-set');
    if (window.ADspaceSheet.isOpen($('assetSheet'))) window.ADspaceSheet.close();
    setUrl();
    loadBatches();
    window.ADspaceChrome.scrollTo(0);
  }

  /* The access code is a sheet from the head's ⋯ (2026-09-28; the handles
     and logo left it for Brand, 2026-10-29). */
  function openDrawer(open) {
    var sh = $('crSettingsSheet');
    if (open) { msg('profileMsg', ''); window.ADspaceSheet.show(sh, { opener: $('wsMenuBtn') }); }
    else if (window.ADspaceSheet.isOpen(sh)) window.ADspaceSheet.close();
  }

  $('advancedToggle').addEventListener('click', function () { shutWsMenu(); openDrawer(true); });
  $('crSettingsCancel').addEventListener('click', function () { openDrawer(false); });
  $('crSettingsClose').addEventListener('click', function () { openDrawer(false); });
  /* Save shuts the sheet once saved; a refusal keeps it open, said under
     the field. */
  $('crSettingsSave').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    saveProfile(function (fine, said) {
      btn.disabled = false;
      if (!fine) return;
      openDrawer(false);
      msg('wsMsg', said || 'Saved.', said === 'No change.' ? '' : 'ok');
    });
  });

  /* The head's ⋯: Set access code (Show access code at View), Reset link, Remove. */
  function shutWsMenu() {
    $('wsMenu').hidden = true;
    $('wsMenuBtn').setAttribute('aria-expanded', 'false');
  }
  $('wsMenuBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var open = $('wsMenu').hidden;
    shutWsMenu();
    if (!open) return;
    $('wsMenu').hidden = false;
    this.setAttribute('aria-expanded', 'true');
    window.ADspaceMenu.place(this, $('wsMenu'));
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#wsMenu, #wsMenuBtn')) shutWsMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('wsMenu').hidden) { shutWsMenu(); $('wsMenuBtn').focus(); }
  });
  window.ADspaceMenu.onScroll(shutWsMenu);

  /* The head: the client's logo or initials, the name, and their handles. */
  function paintHead(c) {
    var mark = $('wsMark');
    var initials = window.ADspaceState.initials(c.name);
    if (c.logo_url) {
      mark.className = 'rec-mark has-logo';
      mark.innerHTML = '<img src="' + esc(c.logo_url) + '" alt="">';
      mark.querySelector('img').addEventListener('error', function () {
        mark.className = 'rec-mark'; mark.textContent = initials;
      });
    } else { mark.className = 'rec-mark'; mark.textContent = initials; }
    mark.classList.toggle('is-vic', Boolean(vicOf(c.id)));
    $('wsClientName').textContent = c.name || '';
    if ($('wsVicTag')) $('wsVicTag').innerHTML = vicTag(c.id);
    $('wsMeta').textContent = [
      c.handle_ig ? 'Instagram @' + String(c.handle_ig).replace(/^@/, '') : '',
      c.handle_tiktok ? 'TikTok @' + String(c.handle_tiktok).replace(/^@/, '') : '',
      c.handle_fb ? 'Facebook ' + c.handle_fb : '',
      c.handle_xhs ? 'rednote ' + c.handle_xhs : ''
    ].filter(Boolean).join(' · ');
  }

  /* Whether the link needs a code is worth seeing without opening the drawer. */
  function paintLock() {
    $('wsLock').hidden = !state.client.passcode;
  }

  var PASS_SHORT = 'Enter an access code of at least 6 characters.';

  /* The access code is edited here, and clearing the field removes it. */
  function saveProfile(done) {
    var pass = $('ePass').value.trim();
    /* A new code is six characters at least; one already set keeps working
       until it is changed (passcode_long_enough). */
    if (pass && pass !== (state.client.passcode || '') && pass.length < 6) {
      msg('profileMsg', PASS_SHORT, 'err');
      $('ePass').focus();
      done(false);
      return;
    }
    var had = Boolean(state.client.passcode);
    if ((pass || null) === (state.client.passcode || null)) { done(true, 'No change.'); return; }
    db.from('clients').update({ passcode: pass || null })
      .eq('id', state.client.id).select('id').then(function (r) {
        if (r.error) {
          msg('profileMsg', /passcode-short/.test(r.error.message || '') ? PASS_SHORT : r.error.message, 'err');
          done(false);
          return;
        }
        if (!(r.data || []).length) { msg('profileMsg', 'Not saved. The database refused the request.', 'err'); done(false); return; }
        logAction('client.profile', state.client,
          !had && pass ? 'access code added' : had && !pass ? 'access code removed' : 'access code updated');
        state.client.passcode = pass || null;
        paintLock();
        done(true, !had ? 'Access code added.' : !pass ? 'Access code removed.' : 'Access code updated.');
      });
  }

  $('resetLink').addEventListener('click', function () {
    shutWsMenu();
    window.ADspaceConfirm.ask({
      title: 'Reset link?',
      body: 'The current link for ' + state.client.name + ' stops working immediately. '
          + 'Send the new link to the client.',
      go: 'Reset link',
      tone: 'warn'
    }, function () {
      var next = window.ADspaceAPI.accessToken();
      db.from('clients').update({ access_token: next }).eq('id', state.client.id)
        .select('id').then(function (r) {
          if (r.error) { msg('wsMsg', r.error.message, 'err'); return; }
          if (!(r.data || []).length) { msg('wsMsg', 'Not saved. The database refused the request.', 'err'); return; }
          logAction('link.reset', state.client, 'Previous link no longer opens');
          state.client.access_token = next;
          $('clientLink').value = shareUrl(state.client);
          $('openLink').href = reviewUrl(state.client);
          msg('wsMsg', 'New link issued. The previous link is no longer valid.', 'ok');
        });
    });
  });

  /* Deleting a client takes every set, post and approval with it, and two
     confirm boxes are two reflexes. It takes something typed instead.

     The code itself is never in this file. Anything here is served to the
     browser and readable by anyone who opens the page, so a code kept here
     would not be a code at all. It lives in the database, behind a table the
     browser cannot read, and the deletion runs as a function on the server
     that compares it there. This side only asks the question and passes the
     answer along; it never learns whether the answer was right until the
     server says so, and a browser that skipped the question outright would be
     refused all the same. */
  /* Remove takes the client off this list and closes their review link, and
     nothing else: every set, post and approval is kept (audit, 2026-10-03; it
     deleted them all, with no way back). Undo puts the client back at once,
     and Enable Content Review on the client's record does the same later,
     with the same link. The company, its contacts and its log stay in
     Clients, where they belong. */
  $('deleteClient').addEventListener('click', function () {
    shutWsMenu();
    var c = state.client;
    window.ADspaceConfirm.ask({
      title: 'Remove from Content Review?',
      body: c.name + ' leaves this list and its review link stops opening. Every content set is kept.',
      go: 'Remove',
      tone: 'warn'
    }, function () {
      setReviewHidden(c, true, 'wsMsg', function () {
        showClients();
        undoHere(c.name + ' removed from Content Review.', function () {
          setReviewHidden(c, false, 'clientMsg', loadClients);
        }, $('clientMsg'));
      });
    });
  });
  /* One write for both ways, taking the row back: a refused update is a 204
     with nothing in it, and is named, never filed. */
  function setReviewHidden(c, hide, msgId, then, fail) {
    var no = function (t) { msg(msgId, t, 'err'); if (fail) fail(); };
    db.from('clients').update({ review_hidden: hide }).eq('id', c.id).select('id').then(function (u) {
      if (u.error) { no(u.error.message); return; }
      if (!u.data || !u.data.length) { no('Not saved. The database refused the request.'); return; }
      c.review_hidden = hide;
      logAction(hide ? 'review.removed' : 'client.review_on', c.name, '');
      then();
    }).catch(function (e) { no((e && e.message) || String(e)); });
  }
  /* The way back, drawn where the act lands: one line and Undo, eight
     seconds, under `host`; one bar a host, each its own clock. The one copy
     every console script draws it with (`ADspaceAdmin.undoHere`,
     2026-10-26). */
  function undoHere(text, undo, host, ms) {
    if (!host || !host.parentNode) return null;
    var bar = host.parentNode.querySelector(':scope > .undobar-here');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'undobar undobar-here';
      host.parentNode.insertBefore(bar, host.nextSibling);
    }
    var shut = function () { clearTimeout(bar.undoTimer); if (bar.parentNode) bar.parentNode.removeChild(bar); };
    bar.hidden = false;
    bar.innerHTML = '<span>' + esc(text) + '</span><button class="btn btn-sm" type="button">Undo</button>';
    bar.querySelector('button').addEventListener('click', function () { shut(); undo(); });
    clearTimeout(bar.undoTimer);
    /* Eight seconds, or the act's own window where it states one (Keep in
       talent pool and Not proceed: 30 seconds, the user, 2026-11-20). */
    bar.undoTimer = setTimeout(shut, ms || 8000);
    return bar;
  }

  /* A message copied to send on WhatsApp by hand (EVERY SEND IN
     MESSAGES, 2026-12-01): every copy of words meant for a person goes
     through here, copied as `ADspaceCopy.later` copies them and, once
     copied, filed in Messages' WhatsApp tab as Copied (`wa_copy_note`: by
     whom, to whom, what, when). `words` a string or a promise of one (null
     copies nothing); `note` { purpose, client, contact, quotation,
     feedback, to_name }. Answers a promise of whether it was copied; a
     filing the database refused is said on the console, never in the way
     of the copy. */
  /* A block of words read in a list (a drafted message, a notice) shows
     its first lines, cut on a line, with Show more under it to read it
     whole (2026-12-06, QR: a drafted reminder in Needs you today cut mid
     line with no way to the rest). The words are `.clamp` (`--clamp`
     lines, 3 unless set), never padded themselves: a padding under them
     shows the next line's top. `clamp(host)` measures each and adds or
     hides its toggle; a hidden one is measured again on the next call and
     on a resize. One copy for every list of this shape. */
  var CLAMP_MORE = 'Show more', CLAMP_LESS = 'Show less';
  function clamp(host) {
    (host || document).querySelectorAll('.clamp').forEach(function (t) {
      var more = t.nextElementSibling;
      if (!more || !more.classList.contains('clamp-more')) {
        more = document.createElement('button');
        more.type = 'button';
        more.className = 'linkbtn clamp-more';
        more.setAttribute('aria-expanded', 'false');
        more.hidden = true;
        more.innerHTML = '<span class="clamp-more-word">' + CLAMP_MORE + '</span>' + window.ADspaceIcons.glyph('chevdown', 'ovgo-chev clamp-more-chev');
        t.parentNode.insertBefore(more, t.nextSibling);
      }
      if (t.classList.contains('is-open')) { more.hidden = false; return; }
      if (!t.clientHeight) return;
      more.hidden = t.scrollHeight <= t.clientHeight + 1;
    });
  }
  document.addEventListener('click', function (e) {
    var more = e.target.closest && e.target.closest('.clamp-more');
    if (!more) return;
    var t = more.previousElementSibling;
    if (!t || !t.classList.contains('clamp')) return;
    e.stopPropagation();
    var open = t.classList.toggle('is-open');
    more.setAttribute('aria-expanded', open ? 'true' : 'false');
    more.querySelector('.clamp-more-word').textContent = open ? CLAMP_LESS : CLAMP_MORE;
  }, true);
  var clampWait = 0;
  window.addEventListener('resize', function () {
    if (clampWait) return;
    clampWait = requestAnimationFrame(function () { clampWait = 0; clamp(document); });
  });
  function waCopy(btn, words, note) {
    var text = Promise.resolve(words);
    return window.ADspaceCopy.later(btn, text).then(function (copied) {
      if (!copied) return false;
      return text.then(function (t) {
        var n = note || {};
        return db.rpc('wa_copy_note', { p: { purpose: n.purpose, client: n.client || null, contact: n.contact || null,
          quotation: n.quotation || null, feedback: n.feedback || null, to_name: n.to_name || null, text: t } })
          .then(function (r) { if (r.error || (r.data || {}).error) console.warn('wa_copy_note', (r.error && r.error.message) || r.data.error); })
          .catch(function (e) { console.warn('wa_copy_note', (e && e.message) || e); });
      }).then(function () { return true; });
    });
  }

  /* A message copied for WhatsApp from a button that does not show its
     words asks first, showing them exactly as they will be copied
     (PREVIEW BEFORE SEND, 2026-12-06); Copy copies inside its own press
     and files the copy (`waCopy`). o = { words, note, title }. */
  function waCopyAsk(o) {
    var text = Promise.resolve(o.words);
    window.ADspaceConfirm.ask({ title: o.title || 'Copy message?', go: 'Copy', wait: true,
      mail: function (get, host) { text.then(function (t) { window.ADspaceMailView.words(host, t); }); } },
      function (v, b) {
        return waCopy(b, text, o.note).then(function (copied) { return copied ? '' : window.ADspaceWords.line.notCopied; });
      });
  }
  /* `mail_cancel`: '' once cancelled, else why not. */
  function mailCancel(x) {
    var W = window.ADspaceWords.line;
    var WHY = { sent: W.mailTooLate, denied: 'You do not have permission to cancel this email. Please ask an admin.' };
    return db.rpc('mail_cancel', { p_source: x.source, p_id: x.id }).then(function (r) {
      var d = r.data || {};
      return r.error ? (/function|schema cache/i.test(r.error.message || '') ? W.notYet : r.error.message) : d.error ? (WHY[d.error] || W.mailTooLate) : '';
    }).catch(function (e) { return (e && e.message) || String(e); });
  }
  /* Undo send (2026-11-28): the bar under `host` for an email's window
     (`send_undo_seconds`), naming who it goes to; Undo is `mailCancel`.
     `after(cancelled)` runs once the database has answered. */
  function mailUndo(q, name, host, after) {
    var list = (Array.isArray(q) ? q : [q]).filter(function (x) { return x && x.source && x.id; });
    if (!list.length || !host) return null;
    var W = window.ADspaceWords.line, secs = Number(list[0].seconds) || 60, now = Date.now();
    /* A second email sent while the first's bar stands joins it (unslop,
       2026-11-29: the second bar took the first one's Undo away): one bar
       naming how many go, its Undo cancelling every one still waiting. */
    var held = host.parentNode && host.parentNode.querySelector(':scope > .undobar-here');
    var prior = held && held.__mail ? held.__mail.filter(function (x) { return x.until > now; }) : [];
    var mine = prior.concat(list.map(function (x) { return { source: x.source, id: x.id, name: name, until: now + secs * 1000 }; }));
    var say = function (t, tone) { host.hidden = !t; host.textContent = t || ''; host.className = 'msg' + (t && tone ? ' ' + tone : ''); };
    var draw = function (left, ms) {
      var bar = undoHere(left.length > 1 ? W.mailsQueued(left.length, Math.ceil(ms / 1000)) : W.mailQueued(left[0].name, Math.ceil(ms / 1000)), function () {
        Promise.all(left.map(mailCancel)).then(function (why) {
          var bad = why.filter(Boolean);
          say(bad.length ? bad[0] : W.mailUndone, bad.length ? 'err' : 'ok');
          if (after) after(!bad.length);
        });
      }, host, ms);
      if (!bar) return null;
      bar.__mail = left;
      bar.__redraw = function (rest) { var t = Date.now(), live = rest.filter(function (x) { return x.until > t; }); return live.length ? draw(live, Math.max.apply(null, live.map(function (x) { return x.until; })) - t) : null; };
      left.forEach(function (x) { mailBars[x.source + ':' + x.id] = bar; });
      /* The first to go leaves the count when it goes. */
      clearTimeout(bar.__tick);
      var first = Math.min.apply(null, left.map(function (x) { return x.until; }));
      if (left.length > 1 && first < Date.now() + ms - 500) bar.__tick = setTimeout(function () {
        if (bar.parentNode && !bar.hidden && bar.__mail === left) bar.__redraw(left);
      }, first - Date.now() + 50);
      return bar;
    };
    return draw(mine, secs * 1000);
  }
  /* An email cancelled elsewhere (its sheet, its record) leaves its bar;
     a bar naming other emails still waiting stays for them. */
  var mailBars = {};
  function mailUndoShut(source, id) {
    var bar = mailBars[source + ':' + id];
    delete mailBars[source + ':' + id];
    if (!bar || !bar.parentNode) return;
    var rest = (bar.__mail || []).filter(function (x) { return !(x.source === source && x.id === id); });
    if (rest.length && bar.__redraw && bar.__redraw(rest)) return;
    clearTimeout(bar.undoTimer); bar.parentNode.removeChild(bar);
  }

  $('copyLink').addEventListener('click', function () {
    window.ADspaceCopy.to(this, $('clientLink').value);
  });
  $('copySetLink').addEventListener('click', function () {
    if (state.client && state.batch) window.ADspaceCopy.to(this, shareUrl(state.client, state.batch));
  });

  /* ---- Write with AI waits for the client's brand (2026-10-12) -------------
     The user, 2026-10-12: no caption, script or analysis is written for a
     client whose brand is not written down. `ai_brand_ready` answers what
     the client still lacks (the Content brief's Audience, Content pillars
     and Tone of voice; a confirmed Brand analysis), and the press stops
     there with one line saying so and a way to the client's Brand. The
     functions refuse the same (`no-brief`, `no-analysis`), so a page loaded
     before this asks nothing it may not. */
  var BRIEF_PART = { audience: 'Audience', pillars: 'Content pillars', tone: 'Tone of voice' };
  function brandWords(code, missing) {
    if (code === 'no-brief') {
      var a = (missing && missing.length ? missing : ['audience', 'pillars', 'tone']).map(function (k) { return BRIEF_PART[k] || k; });
      return 'Fill in the client\'s Content brief first: ' + (a.length < 2 ? a[0] : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]) + '.';
    }
    if (code === 'no-analysis') return 'Confirm a Brand analysis for this client first.';
    return '';
  }
  /* Resolves null where the client is ready, else { code, text }. */
  function brandGate(clientId, needAnalysis) {
    return db.rpc('ai_brand_ready', { p_client: clientId }).then(function (r) {
      if (r.error) return { code: 'needs-update', text: /function|schema cache|PGRST20/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message };
      var d = r.data || {};
      if (d.error) return { code: d.error, text: 'You do not have access to this client. Please ask an admin.' };
      if ((d.missing || []).length) return { code: 'no-brief', text: brandWords('no-brief', d.missing) };
      if (needAnalysis && !d.analysis) return { code: 'no-analysis', text: brandWords('no-analysis') };
      return null;
    });
  }
  /* The line under the button: what is missing, then Open Brand where the
     colleague reads Clients (the brief and the analysis live there). */
  function brandSay(box, text, clientId) {
    if (!box) return;
    box.className = box.className.replace(/\s*\b(err|ok|warn)\b/g, '') + ' warn';
    box.textContent = text;
    if (clientId && may('clients', 'view')) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'linkbtn';
      b.innerHTML = 'Open Brand' + window.ADspaceIcons.glyph('chevron', 'ovgo-chev');
      b.addEventListener('click', function () {
        location.href = '/admin/?s=clients&client=' + encodeURIComponent(clientId) + '&tab=brand';
      });
      box.appendChild(document.createTextNode(' '));
      box.appendChild(b);
    }
  }

  /* ---- Write caption (2026-10-08) ------------------------------------------
     Beside a post's caption fields (Add assets, and a saved post's Edit), at
     Content Review: Sets at Work. A short question first: the main language
     (the main contact's preferred one), 中文 (on where the set or the post
     holds Chinese), XHS Safe Mode on a rednote post (off until ticked: the
     user applies it only when confirmed) and notes (kept in this browser,
     else the brief of a task naming the set). The caption-draft function's
     words go into the fields; nothing is saved until the post's own Save,
     and Undo puts the earlier words back. */
  var CAP_SAID = {
    'needs-update': window.ADspaceWords.line.notYet,
    'ai-not-set-up': 'Write with AI is not set up yet. Please contact an admin.',
    'ai-key': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-busy': 'The AI service is busy. Please try again in a minute.',
    'ai-credit': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-model': 'Write with AI is not available at the moment. Please contact an admin.',
    'ai-failed': 'No caption was returned. Please try again.',
    'ai-incomplete': 'No caption was returned. Please try again.',
    'denied': 'You do not have permission to change content sets. Please ask an admin.',
    'not-found': 'This set no longer exists.'
  };
  /* The caption's language, one choice (2026-10-10). */
  var CAP_LANGS = [['en', 'English'], ['ms', 'Bahasa Melayu'], ['zh', '中文'], ['en_zh', 'English and 中文']];
  var CAP_HANDLE = { instagram: 'handle_ig', facebook: 'handle_fb', tiktok: 'handle_tiktok', xhs: 'handle_xhs' };
  var capKnown = { lang: {}, brief: {} };
  var AI_GLYPH = (window.ADspaceConfirm && window.ADspaceConfirm.ai && window.ADspaceConfirm.ai.glyph) || '';
  function capIdle(b) { if (b) { b.disabled = false; b.innerHTML = AI_GLYPH + 'Write with AI'; } }
  function capButton() {
    return may('review.sets', 'work')
      ? '<div class="capwrite"><button class="btn btn-sm btn-icon" data-f="capwrite" data-gate="ai:caption" type="button">' + AI_GLYPH + 'Write with AI</button></div>' +
        '<div class="msg capmsg" data-m="cap" role="status"></div>'
      : '';
  }
  function capClock(iso) {
    return ADspaceClock.clock(iso);
  }
  function capLimit(d) {
    d = d || {};
    if (d.scope === 'stopped' || d.limit === 0) return 'Captions with AI are turned off for you. An admin can turn them on.';
    return 'You have used your ' + (d.limit || 20) + ' captions for today.' + (d.next ? ' Resets at ' + capClock(d.next) + '.' : '');
  }
  function capNotes(key, v) {
    var k = 'adspace-caption-notes:' + key;
    try {
      if (v === undefined) return localStorage.getItem(k) || '';
      if (v) localStorage.setItem(k, v); else localStorage.removeItem(k);
    } catch (e) {}
    return '';
  }
  /* What the question opens with: the main contact's language, whether the
     set holds Chinese, and the brief of a task naming the set. Each read is
     its own; a refused one leaves its default. */
  function capPrefill(client, set) {
    var lang = capKnown.lang[client.id] != null ? Promise.resolve(capKnown.lang[client.id])
      : db.from('client_contacts').select('lang, is_primary').eq('client_id', client.id).is('archived_at', null).then(function (r) {
          var list = r.error ? [] : (r.data || []);
          var main = list.filter(function (x) { return x.is_primary; })[0] || list[0];
          return (capKnown.lang[client.id] = main && main.lang ? main.lang : 'en');
        }, function () { return 'en'; });
    var brief = capKnown.brief[set.id] != null ? Promise.resolve(capKnown.brief[set.id])
      : db.rpc('ops_record_tasks', { p_type: 'set', p_ref: set.id }).then(function (r) {
          var ids = (!r.error && Array.isArray(r.data) ? r.data : []).map(function (t) { return t.id; }).slice(0, 20);
          if (!ids.length) return (capKnown.brief[set.id] = '');
          return db.from('ops_tasks').select('id, description').in('id', ids).then(function (q) {
            var by = {};
            (q.error ? [] : (q.data || [])).forEach(function (t) { by[t.id] = String(t.description || '').trim(); });
            return (capKnown.brief[set.id] = ids.map(function (id) { return by[id] || ''; }).filter(Boolean)[0] || '');
          });
        }).then(null, function () { return ''; });
    return Promise.all([lang, brief]).then(function (a) { return { lang: a[0], brief: a[1] }; });
  }
  /* `o`: { btn, placement, title, notesKey, now: { caption },
     put(words) → the row's .capwrite after the words are in the field }.
     One caption a post (the user, 2026-10-10: "one post only allowed one
     caption … make it as a language option"): the language is asked once,
     English and 中文 being one caption in both. */
  function writeCaption(o) {
    var client = state.client, set = state.batch;
    if (!client || !set || !may('review.sets', 'work')) return;
    var say = function (anchor, text, kind) {
      var m = anchor && anchor.parentNode && anchor.parentNode.querySelector('[data-m="cap"]');
      if (m) { m.textContent = text || ''; m.className = 'msg capmsg' + (kind ? ' ' + kind : ''); }
    };
    var wrapOf = function (b) { return b && b.closest('.capwrite'); };
    var plat = String(o.placement || 'instagram:feed').split(':')[0];
    var btn = o.btn;
    btn.disabled = true;
    say(wrapOf(btn), '');
    var capLine = function (b) { var w = wrapOf(b); return w && w.parentNode && w.parentNode.querySelector('[data-m="cap"]'); };
    Promise.all([db.rpc('ai_caption_left'), capPrefill(client, set), brandGate(client.id, true)]).then(function (a) {
      btn.disabled = false;
      if (a[2]) { brandSay(capLine(btn), a[2].text, client.id); return; }
      var r = a[0], pre = a[1], left = r.data || {};
      if (r.error || left.error) {
        say(wrapOf(btn), r.error ? (/function|schema cache/i.test(r.error.message) ? CAP_SAID['needs-update'] : r.error.message)
          : (CAP_SAID[left.error] || left.error), 'err');
        return;
      }
      if (!left.left) { say(wrapOf(btn), capLimit(left), 'err'); return; }
      var had = !!String(o.now.caption || '').trim();
      var fields = [
        { name: 'lang', label: 'Caption language', choices: CAP_LANGS,
          value: ['en', 'ms', 'zh'].indexOf(pre.lang) > -1 ? pre.lang : 'en' }
      ];
      if (plat === 'xhs') fields.push({ name: 'safe', label: window.ADspaceAPI.platformWord('xhs') + ' Safe Mode', tick: true, value: false });
      fields.push({ name: 'notes', label: 'Notes for the caption', rows: 3, required: false,
        placeholder: 'What the post is about, the offer, the call to action',
        value: capNotes(o.notesKey) || pre.brief });
      window.ADspaceConfirm.ask({
        title: 'Write with AI',
        body: (had ? 'Replaces the words in the caption. ' : '') + left.left + (left.left === 1 ? ' caption' : ' captions') + ' left today.',
        go: 'Write', fields: fields
      }, function (v) {
        capNotes(o.notesKey, String(v.notes || '').trim());
        btn.disabled = true;
        btn.innerHTML = AI_GLYPH + 'Writing';
        var before = { caption: o.now.caption || '' };
        db.functions.invoke('caption-draft', { body: {
          set_id: set.id, placement: o.placement, title: o.title || '', notes: String(v.notes || '').trim(),
          lang: CAP_LANGS.some(function (x) { return x[0] === v.lang; }) ? v.lang : 'en', safe: plat === 'xhs' && v.safe === 'on'
        } }).then(function (res) {
          var d = res && res.data;
          if (res.error || !d || d.error || !d.draft) { var x = new Error((d && d.error) || 'ai-failed'); x.d = d; throw x; }
          /* {brand} and {handle} come back as written and are filled here. */
          var handle = String(client[CAP_HANDLE[plat]] || '').trim().replace(/^@/, '');
          var fill = function (t) {
            return String(t || '').replace(/\{\s*brand\s*\}/gi, client.name || '')
              .replace(/\{\s*handle\s*\}/gi, handle ? '@' + handle : (client.name || ''));
          };
          var words = { caption: fill(d.draft.caption), ai: true };
          var at = o.put(words);
          var b2 = at && at.querySelector('[data-f="capwrite"]');
          capIdle(b2);
          if (btn !== b2) capIdle(btn);
          var line = at && at.parentNode && at.parentNode.querySelector('[data-m="cap"]');
          say(at, '');
          if (line) undoHere('Written by AI. Read before saving.', function () { o.put({ caption: before.caption, ai: false }); }, line);
        }).catch(function (e) {
          capIdle(btn);
          var code = e && e.message;
          if (code === 'no-brief' || code === 'no-analysis') { brandSay(capLine(btn), brandWords(code, e.d && e.d.missing), client.id); return; }
          say(wrapOf(btn), code === 'ai-limit' ? capLimit(e.d) : (CAP_SAID[code] || code || CAP_SAID['ai-failed']), 'err');
        });
      });
    }).catch(function (e) {
      btn.disabled = false;
      say(wrapOf(btn), (e && e.message) || String(e), 'err');
    });
  }


  // ---- Content sets -------------------------------------------------------
  /* A set's content month (`batches.period`, YYYY-MM; empty is Ad hoc;
     2026-10-10). This month is Malaysia's. */
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function ymNow() { return ADspaceClock.today().slice(0, 7); }
  function ymAdd(ym, n) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + String(m + 1).padStart(2, '0'); }
  function ymWord(ym) { return /^\d{4}-\d{2}$/.test(ym || '') ? MON3[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4) : 'Ad hoc'; }
  /* The client's content months in My Work by period, each its id: a set
     names its month by id (2026-11-28, restructure release 5). A reader
     who may not see them gets none, and the set's period finds its month
     in the database. */
  function clientMonths(cid) {
    if (!db || !cid || !may('ops', 'view')) return Promise.resolve(null);
    return db.from('ops_engagements').select('id, period').eq('client_id', cid).then(function (r) {
      if (!r || r.error) return null;
      var by = {};
      (r.data || []).forEach(function (e) { by[e.period] = e.id; });
      return by;
    }).catch(function () { return null; });
  }

  /* The client's sets by content month, newest first, the newest open and
     Ad hoc last (2026-10-10, the user: a client's sets grow without end);
     a row a set, its state at the right, its post count under it. The
     posts are counted in one read for every set (a read a row was a line
     Supabase logs and meters). */
  function loadBatches() {
    db.from('batches').select('*').eq('client_id', state.client.id)
      .order('created_at', { ascending: false }).then(function (r) {
        var box = $('batchCards');
        box.innerHTML = '';
        if (r.error) { failLine(box, 'Content sets', r.error.message, loadBatches); return; }
        if (!r.data.length) {
          box.innerHTML = '<div class="crm-table softpanel cr-sets"><div class="empty">No content sets.</div></div>';
          return;
        }
        var sets = r.data, byMonth = {}, months = [];
        sets.forEach(function (b) {
          var k = /^\d{4}-\d{2}$/.test(b.period || '') ? b.period : 'adhoc';
          if (!byMonth[k]) { byMonth[k] = []; months.push(k); }
          byMonth[k].push(b);
        });
        months.sort(function (a, z) { return a === 'adhoc' ? 1 : z === 'adhoc' ? -1 : z.localeCompare(a); });
        var subs = {}, chg = {};
        /* A shut month draws its rows when opened, from what was read. */
        var subHtml = function (id) {
          return esc(subs[id] || 'Loading…') + (chg[id] ? '<span class="sep">·</span>' + changesChip(chg[id]) : '');
        };
        var GRP = window.ADspaceGroup;
        /* Within a month, a set the client asked changes on first, then
           drafts, then what is published; each newest first (2026-11-03). The
           counts arrive after the rows, which then take their places. */
        var setOrder = function (list) {
          var rank = function (b) { return chg[b.id] ? 0 : b.published ? 2 : 1; };
          return list.map(function (b, i) { return [rank(b), i, b]; })
            .sort(function (a, z) { return (a[0] - z[0]) || (a[1] - z[1]); }).map(function (x) { return x[2]; });
        };
        months.forEach(function (k, i) {
          box.appendChild(GRP.section({
            route: 'review-sets', key: k, name: k === 'adhoc' ? 'Ad hoc' : ymWord(k), count: byMonth[k].length,
            shut: GRP.shut('review-sets', k, i > 0, months.length === 1),
            table: function () {
              var t = document.createElement('div');
              t.className = 'crm-table softpanel cr-sets';
              setOrder(byMonth[k]).forEach(function (b) {
                var card = document.createElement('button');
                card.className = 'set-row' + (state.batch && state.batch.id === b.id ? ' is-on' : '');
                card.type = 'button';
                card.innerHTML =
                  '<span class="set-row-top"><b>' + esc(b.title) + '</b>' +
                    '<span class="tone ' + (b.published ? 'is-ok' : 'is-off') + '">' + (b.published ? 'Published' : 'Draft') + '</span></span>' +
                  '<span class="set-row-sub" data-role="sub">' + subHtml(b.id) + '</span>';
                card.setAttribute('data-set', b.id);
                card.addEventListener('click', function () { openBatch(b); });
                t.appendChild(card);
              });
              return t;
            }
          }));
        });
        /* A count that could not be read is not a count of nothing: it
           said "0 posts" over a failed request and the set looked empty.
           One request counts each set's posts and its change requests. */
        setCounts(sets.map(function (b) { return b.id; })).then(function (by) {
          sets.forEach(function (b) {
            var n = by[b.id] ? by[b.id].n_posts : 0;
            subs[b.id] = n + (n === 1 ? ' post' : ' posts');
            chg[b.id] = by[b.id] ? by[b.id].n_changes : 0;
          });
          paintSubs(false);
          Array.prototype.forEach.call(box.querySelectorAll('.cr-sets'), function (t) {
            var rows = Array.prototype.slice.call(t.querySelectorAll(':scope > [data-set]'));
            var byId = {};
            rows.forEach(function (r) { byId[r.getAttribute('data-set')] = r; });
            setOrder(sets.filter(function (b) { return byId[b.id]; })).forEach(function (b) { t.appendChild(byId[b.id]); });
          });
        }).catch(function () {
          sets.forEach(function (b) { subs[b.id] = 'Could not load the posts. Refresh the page.'; });
          paintSubs(true);
        });
        function paintSubs(failed) {
          Array.prototype.forEach.call(box.querySelectorAll('[data-set]'), function (row) {
            var sub = row.querySelector('[data-role="sub"]');
            if (!sub) return;
            sub.innerHTML = subHtml(row.getAttribute('data-set'));
            sub.className = 'set-row-sub' + (failed ? ' is-warn' : '');
          });
        }
      });
  }

  /* The name a new set needs is not on the screen yet, so the field grows out
     of the button that needs it and that button confirms it. Seeded with the
     month, which is what nearly every set is called. */
  var addSetAsk = window.ADspaceAsk.inline($('addBatch'), {
    label: 'Content set name', placeholder: 'Content set name',
    value: function () { return thisMonth(); },
    save: function (title) { makeBatch(title); }
  });
  $('addBatch').addEventListener('click', function () {
    addSetAsk.press();
  });
  function makeBatch(title) {
    var cid = state.client.id, now = ymNow();
    clientMonths(cid).then(function (months) {
      return db.from('batches').insert({
        client_id: cid, title: title, published: false, period: now, engagement_id: (months && months[now]) || null
      }).select().single();
    }).then(function (r) {
      if (r.error) { msg('setsMsg', r.error.message, 'err'); return; }
      logAction('set.created', state.client.name + ' — ' + title, '');
      loadBatches();
      openBatch(r.data);
    }).catch(function (e) { msg('setsMsg', (e && e.message) || String(e), 'err'); });
  }

  function openBatch(b, quiet) {
    state.batch = b;
    state.setPostN = null;
    setUrl();
    state.drafts = state.pendingBy[b.id] || readStoredDrafts();
    $('setPanel').hidden = false;
    $('workspace').classList.add('is-set');
    $('driveUrl').value = state.client.drive_folder || '';
    $('mediaUrl').value = '';
    $('drivePicker').hidden = true;
    msg('driveMsg', '');
    paintSetHeader();
    loadSetTasks(b);
    renderDrafts();
    loadBatches();
    loadPosts();

    if (state.drafts.length) {
      msg('setMsg', state.drafts.length + (state.drafts.length === 1 ? ' file is' : ' files are') +
        ' waiting to be added to this set.', 'ok');
    }
    if (!quiet) window.ADspaceChrome.scrollTo(0);
  }

  /* The tasks in My Work that name this set (the user, 2026-09-27: "it
     works like a backlinks kind"). The panel is drawn only where one does;
     a failed read leaves it out rather than saying none. */
  function loadSetTasks(b) {
    var box = $('setTasks'), O = window.ADspaceOps;
    if (!box) return;
    box.hidden = true;
    if (!O || !O.recordTasks) return;
    O.recordTasks('set', b.id, function (rows) {
      if (!state.batch || state.batch.id !== b.id || !rows || !rows.length) return;
      $('setTaskList').innerHTML = O.recordTaskRows(rows);
      box.hidden = false;
    });
  }

  function paintSetHeader() {
    var live = state.batch.published;
    /* The last word holds the rename pen beside it, so the pen never wraps
       alone onto a line of its own (2026-10-27, REV-9). */
    var tt = String(state.batch.title || ''), cut = tt.replace(/\s+$/, '').lastIndexOf(' ');
    $('setTitle').innerHTML = cut > 0 ? esc(tt.slice(0, cut + 1)) + '<span class="rec-tail">' + esc(tt.slice(cut + 1)) + '</span>'
      : '<span class="rec-tail">' + esc(tt) + '</span>';

    var chip = $('setState');
    chip.textContent = live ? 'Published' : 'Draft';
    chip.className = 'chip ' + (live ? 'is-ok' : 'is-off');

    // Publishing is the positive action, taking it back is a step in reverse,
    // so they should not look the same.
    $('publishLabel').textContent = live ? 'Unpublish' : 'Publish';
    // A paper plane to send it out, an eye struck through to take it back.
    $('publishIcon').innerHTML = live
      ? '<path d="m3 3 18 18"/><path d="M10.6 5.1A9.6 9.6 0 0 1 12 5c5 0 9 4.5 9 7a12 12 0 0 1-2.4 3.4"/>' +
        '<path d="M6.5 7.6C4.3 9.1 3 11.2 3 12c0 2.5 4 7 9 7a9.7 9.7 0 0 0 4.2-1"/>' +
        '<path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'
      : '<path d="M21 3 10.5 13.5"/><path d="M21 3l-6.8 18-3.7-7.5L3 9.8z"/>';
    $('publishSet').className = 'btn btn-icon ' + (live ? 'btn-warn' : 'btn-go');
    // The set's own link, drawn while the client can see the set.
    $('copySetLink').hidden = !live;
    paintSetActs();

    // The standing state belongs beside the title. #setMsg is kept free for
    // things that just happened, so one does not overwrite the other.
    /* The client first: the set's page names whose it is (2026-10-20, REV-2). */
    $('setNote').textContent = (state.client && state.client.name ? state.client.name + ' · ' : '') + ymWord(state.batch.period) + ' · ' + (live
      ? 'Visible to the client on their review link.'
      : 'Not visible to the client.');
    msg('setMsg', '');
  }

  /* An empty set has nothing to publish (2026-10-14): Publish leaves it,
     and Add assets is then the set's one primary, tonal again once a post
     is in. Unknown until the posts are read, so a full set never moves. The
     set's ⋯ is drawn only while one of its items can be pressed. */
  function paintSetActs() {
    if (!state.batch) return;
    var empty = state.setPostN === 0;
    $('publishSet').hidden = empty && !state.batch.published;
    $('addAssets').className = 'btn btn-sm' + (empty ? ' btn-primary' : '');
    /* Two posts or more can be put in the order the client reads them. */
    $('arrangePosts').hidden = !(state.setPostN > 1);
    $('setMenuWrap').hidden = !menuLive($('setMenu'));
    /* A row holding nothing to press keeps no gap under the head. */
    var acts = document.querySelector('#setPanel .setbar-actions');
    if (acts) acts.hidden = ($('publishSet').hidden || !needOk('review.sets:work')) && $('copySetLink').hidden;
  }
  $('publishSet').addEventListener('click', function () {
    var next = !state.batch.published;
    if (!next) { setPublished(false); return; }

    // Sending is the commitment, so this is where a missing caption is worth flagging.
    db.from('posts').select('caption, caption_zh').eq('batch_id', state.batch.id).then(function (r) {
      var posts = r.data || [];
      if (!posts.length) { msg('setMsg', 'Add at least one post before publishing.', 'err'); return; }
      var blank = posts.filter(function (p) { return !p.caption && !p.caption_zh; }).length;
      var warn = blank
        ? ' ' + blank + ' of ' + posts.length + ' ' + (blank === 1 ? 'has' : 'have')
          + ' no caption.'
        : '';
      window.ADspaceConfirm.ask({
        title: 'Publish?',
        body: posts.length + ' post' + (posts.length === 1 ? '' : 's') + ' become'
            + (posts.length === 1 ? 's' : '') + ' visible to ' + state.client.name
            + ' immediately.' + warn,
        go: 'Publish'
      }, function () { setPublished(true); });
    });
  });

  function setPublished(next) {
    db.from('batches').update({ published: next }).eq('id', state.batch.id).select('id').then(function (r) {
      if (r.error) { msg('setMsg', r.error.message, 'err'); return; }
      if (!(r.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
      logAction(next ? 'set.published' : 'set.withdrawn',
        state.client.name + ' — ' + state.batch.title);
      state.batch.published = next;
      paintSetHeader();
      /* Confirm internally and the client's progress hang off a published
         set, so the posts are read again with it (2026-10-14). */
      loadPosts();
      /* Unpublish asks nothing and its way back is drawn where it happened:
         Undo publishes the set again (2026-10-20, REV-1). */
      if (next) msg('setMsg', 'Published.', 'ok');
      else {
        msg('setMsg', '');
        undoHere('Unpublished. The client no longer sees this set.', function () { setPublished(true); }, $('setMsg'));
      }
      loadBatches();
    });
  }

  function shutSetMenu() {
    $('setMenu').hidden = true;
    $('setMenuBtn').setAttribute('aria-expanded', 'false');
  }
  $('setMenuBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var open = $('setMenu').hidden;
    shutSetMenu();
    if (!open) return;
    $('setMenu').hidden = false;
    this.setAttribute('aria-expanded', 'true');
    window.ADspaceMenu.place(this, $('setMenu'));
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#setMenu, #setMenuBtn')) shutSetMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('setMenu').hidden) { shutSetMenu(); $('setMenuBtn').focus(); }
  });
  window.ADspaceMenu.onScroll(shutSetMenu);

  /* Adding assets is a sheet over the set: upload, Drive or a link, the
     pending files, then Add to set, which shuts it. */
  $('addAssets').addEventListener('click', function () {
    window.ADspaceSheet.show($('assetSheet'), { opener: this });
  });
  $('assetClose').addEventListener('click', function () { window.ADspaceSheet.close(); });


  /* ===== Pair covers (2026-10-03). A set made before covers were paired
     holds its covers and videos side by side and nothing ties them: the
     files were stored under random names, and a cover carries no caption.
     The set's order is the one clue (a cover is uploaded just before its
     video), so each unpaired cover is proposed the first free video after
     it, shown side by side, and changed by its select; Save writes only what
     the sheet holds. Each cover can be paired again later from its ⋯. */
  function paintPairSheet() {
    var v = state.postView;
    var posts = (v && v.posts || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    var videos = videosOf(posts);
    var isVideo = {};
    videos.forEach(function (x) { isVideo[x.id] = true; });
    /* A video a paired cover holds is neither proposed nor offered; a cover
       whose video was deleted waits again. */
    var held = {};
    posts.forEach(function (p) { if (p.platform === 'cover' && p.cover_for && isVideo[p.cover_for]) held[p.cover_for] = true; });
    var free = videos.filter(function (x) { return !held[x.id]; });
    var taken = {};
    var covers = posts.filter(function (p) { return p.platform === 'cover' && !(p.cover_for && isVideo[p.cover_for]); });
    var opts = function (sel) {
      return '<option value="">No video</option>' + free.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === sel ? ' selected' : '') + '>' + esc(x.label) + '</option>';
      }).join('');
    };
    /* The first free video after the cover (every pair the team has made
       has its video right after its cover), else the nearest one before it
       (a cover added after its video). */
    var propose = function (c) {
      var pos = c.position || 0, after = null, before = null;
      free.forEach(function (x) {
        if (taken[x.id]) return;
        if ((x.pos || 0) > pos) { if (!after) after = x; }
        else before = x;
      });
      return after || before;
    };
    /* The two side by side at 9:16, large enough to judge a match by eye;
       the video plays in place. */
    /* Each cover named by its place in the set, so two covers read apart
       (2026-10-20, REV-6). */
    var coverTile = function (m, c) {
      return '<figure class="pairtile"><span class="pairtile-pic">' + (m ? thumbOf(m) : '') + '</span>' +
        '<figcaption>Post ' + (posts.indexOf(c) + 1) + ' · Cover</figcaption></figure>';
    };
    var videoTile = function (x) {
      return '<figure class="pairtile is-video"><span class="pairtile-pic">' +
        (x ? '<video controls muted playsinline preload="metadata">' +
          ADspaceMedia.sources(x.media.url).replace(/src="([^"#]+)"/g, 'src="$1#t=0.1"') + '</video>' : '') +
        '</span><figcaption>' + (x ? 'Video ' + x.n : 'No video') + '</figcaption></figure>';
    };
    $('pairList').innerHTML = covers.map(function (c, i) {
      var next = propose(c);
      if (next) taken[next.id] = true;
      var id = 'pairSel' + i;
      return '<div class="paircard" data-cover="' + esc(c.id) + '">' +
        '<div class="paircard-media">' + coverTile((c.media || [])[0], c) +
          '<span class="pairlink" aria-hidden="true">' + window.ADspaceIcons.glyph('link') + '</span>' +
          videoTile(next) + '</div>' +
        '<div class="paircard-ctl">' +
          '<label class="field-label" for="' + id + '">Video</label>' +
          '<select class="select" id="' + id + '" data-nodraft>' + opts(next ? next.id : '') + '</select>' +
          '<label class="tickline"><input type="checkbox" data-pair' + (next ? ' checked' : ' disabled') + '> Pair</label>' +
        '</div>' +
      '</div>';
    }).join('');
    Array.prototype.forEach.call($('pairList').querySelectorAll('.paircard'), function (card) {
      var sel = card.querySelector('select'), tick = card.querySelector('[data-pair]');
      sel.addEventListener('change', function () {
        var x = videos.filter(function (y) { return y.id === sel.value; })[0];
        var tmp = document.createElement('div');
        tmp.innerHTML = videoTile(x);
        var old = card.querySelector('.pairtile.is-video');
        old.parentNode.replaceChild(tmp.firstChild, old);
        tick.disabled = !x;
        tick.checked = !!x;
        pairCount();
      });
      tick.addEventListener('change', pairCount);
    });
    pairCount();
    msg('pairMsg', '', '');
    return covers.length;
  }
  /* What Pair will write: the ticked covers that name a video. */
  function pairPicks() {
    return Array.prototype.slice.call($('pairList').querySelectorAll('.paircard')).map(function (l) {
      var t = l.querySelector('[data-pair]');
      return { cover: l.getAttribute('data-cover'), video: t.checked ? l.querySelector('select').value : '' };
    }).filter(function (x) { return x.video; });
  }
  function pairCount() {
    var n = pairPicks().length;
    $('pairSave').textContent = n ? 'Pair ' + n : 'Pair';
    $('pairSave').disabled = !n;
  }
  $('pairCovers').addEventListener('click', function () {
    if (!paintPairSheet()) return;
    window.ADspaceSheet.show($('pairSheet'), { opener: this });
  });
  $('pairClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  $('pairCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
  function setCovers(picks, then) {
    return Promise.all(picks.map(function (x) {
      return db.from('posts').update({ cover_for: x.video || null }).eq('id', x.cover).select('id')
        .then(function (r) { return !r.error && (r.data || []).length; })
        .catch(function () { return false; });
    })).then(then);
  }
  $('pairSave').addEventListener('click', function () {
    var btn = this;
    var picks = pairPicks();
    var seen = {}, twice = picks.some(function (x) { if (seen[x.video]) return true; seen[x.video] = true; return false; });
    if (twice) { msg('pairMsg', 'One video is chosen for two covers. Give each cover its own video.', 'err'); return; }
    if (!picks.length) { window.ADspaceSheet.close(); return; }
    btn.disabled = true;
    msg('pairMsg', 'Saving…', '');
    setCovers(picks, function (out) {
      btn.disabled = false;
      var done = picks.filter(function (x, i) { return out[i]; });
      var ok = done.length, bad = out.length - ok;
      var subject = state.client.name + ' — ' + (state.batch.title || '');
      if (ok) logAction('post.edited', subject, 'Covers paired: ' + ok);
      if (bad) { msg('pairMsg', bad + (bad === 1 ? ' cover was' : ' covers were') + ' not paired. The database refused the request.', 'err'); loadPosts(); return; }
      window.ADspaceSheet.close();
      msg('setMsg', ok + (ok === 1 ? ' cover paired.' : ' covers paired.'), 'ok');
      loadPosts();
      /* The way back, over the posts it changed. */
      undoHere(ok + (ok === 1 ? ' cover paired.' : ' covers paired.'), function () {
        setCovers(done.map(function (x) { return { cover: x.cover, video: null }; }), function (o2) {
          var back = o2.filter(Boolean).length;
          if (back) logAction('post.edited', subject, 'Covers unpaired: ' + back);
          msg('setMsg', back === done.length ? 'Pairing undone.' : 'Not undone. The database refused the request.', back === done.length ? 'ok' : 'err');
          loadPosts();
        });
      }, $('postStages'));
    });
  });
  $('deleteSet').addEventListener('click', function () {
    shutSetMenu();
    var b = state.batch;
    db.from('posts').select('id').eq('batch_id', b.id).then(function (r) {
      var n = (r.data || []).length;
      window.ADspaceConfirm.ask({
        title: 'Delete',
        body: n + ' post' + (n === 1 ? '' : 's') + ' in "' + b.title
            + '" and their approval records will be deleted.'
            + (b.published ? ' This set is published to the client.' : '')
            + ' This cannot be undone.',
        go: 'Delete',
        tone: 'danger',
        field: { label: 'Type the set name to confirm', placeholder: b.title, match: b.title, need: 'Type the set name to confirm.', mismatch: 'The set name does not match.' }
      }, function () {

      /* `.select()` so the answer says what was removed. A delete the database
         refuses returns no error at all — PostgREST answers 204 and the row
         simply stays — so without this the panel closed, nothing was said, and
         the set was still in the list underneath. A refusal is a sentence on
         the screen, never a success nobody can tell from one. */
      db.from('batches').delete().eq('id', b.id).select('id').then(function (res) {
        if (res.error) { msg('setMsg', res.error.message, 'err'); return; }
        if (!(res.data || []).length) {
          msg('setMsg', 'Not deleted. The database refused the request.', 'err');
          return;
        }
        logAction('set.deleted', state.client.name + ' — ' + b.title,
          n + ' post' + (n === 1 ? '' : 's') + (b.published ? ', was published' : ', was draft'));
        state.batch = null;
        clearDrafts();
        $('setPanel').hidden = true;
        loadBatches();
      });
      });
    });
  });

  /* The title is already on the screen, so the pen edits it where it sits and
     becomes the tick that saves it. It used to open a browser prompt, which is
     a window over the page asking for a value the page was already showing. */
  $('renameSet').addEventListener('click', function () {
    var btn = this;
    window.ADspaceAsk.rename($('setTitle'), btn, {
      label: 'Content set name', max: 120,
      saveLabel: 'Save name',
      save: function (title) {
        db.from('batches').update({ title: title }).eq('id', state.batch.id).select('id').then(function (r) {
          if (r.error) { msg('setMsg', r.error.message, 'err'); return; }
          if (!(r.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
          logAction('set.renamed', state.client.name + ' — ' + title, 'was ' + (state.batch.title || ''));
          state.batch.title = title;
          paintSetHeader();
          loadBatches();
        });
      }
    });
  });

  // ---- Uploading ----------------------------------------------------------
  var drop = $('drop'), fileInput = $('fileInput');
  /* The picker offers only what sign-upload signs (2026-10-22, REV-2): an
     SVG or a TIFF was taken, then refused at Add to set. */
  if (API && API.uploadAccept) fileInput.setAttribute('accept', API.uploadAccept(['image', 'video']));
  drop.addEventListener('click', function () { fileInput.click(); });
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('is-over'); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault(); drop.classList.remove('is-over');
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', function () { handleFiles(fileInput.files); fileInput.value = ''; });

  /* Reads the real pixel size so we can guess the placement instead of asking. */
  function probe(file) {
    return probeBlob(file, file.type || '');
  }

  /* Reads the real pixel size, and for a video grabs a still as well. The still
     becomes the poster, so the client sees the frame straight away and the
     video itself is not fetched until they press play. */
  function probeBlob(blob, mime) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var isVideo = String(mime).indexOf('video') === 0;
      var node = document.createElement(isVideo ? 'video' : 'img');
      var settled = false;
      var done = function (w, h, poster) {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        resolve({ width: w || 0, height: h || 0, isVideo: isVideo,
                  mime: mime || null, poster: poster || null });
      };
      // A file the browser cannot decode must not hold the batch up.
      setTimeout(function () { done(node.videoWidth || 0, node.videoHeight || 0); }, 15000);

      if (isVideo) {
        node.preload = 'metadata';
        node.muted = true;
        node.playsInline = true;
        node.onloadedmetadata = function () {
          var w = node.videoWidth, h = node.videoHeight;
          node.onseeked = function () {
            grabFrame(node, w, h).then(function (poster) { done(w, h, poster); },
                                       function () { done(w, h); });
          };
          // A little way in, so the still is not the black frame most edits open on.
          try { node.currentTime = Math.min(1, (node.duration || 2) / 3); }
          catch (e) { done(w, h); }
        };
      } else {
        node.onload = function () { done(node.naturalWidth, node.naturalHeight); };
      }
      node.onerror = function () { done(0, 0); };
      node.src = url;
    });
  }

  /* One frame as a small JPEG. Capped at 720 across, which is plenty for a
     poster and keeps it to a few tens of kilobytes. */
  function grabFrame(video, w, h) {
    return new Promise(function (resolve, reject) {
      if (!w || !h) { reject(); return; }
      var scale = Math.min(1, 720 / Math.max(w, h));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      try {
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch (e) { reject(); return; }
      canvas.toBlob(function (b) { b ? resolve(b) : reject(); }, 'image/jpeg', 0.72);
    });
  }

  /* An MP4 only starts playing once the player has read its moov atom. Most
     exports leave it at the end of the file, which means the whole video has to
     arrive before the first frame does. Reading the box order tells us which
     kind we have, so the team can re-export rather than hand a client a video
     that takes a minute to start. */
  function hasFastStart(file) {
    if (!/mp4|quicktime|m4v/i.test(file.type || '')) return Promise.resolve(true);
    var offset = 0;
    var steps = 0;
    function readBox() {
      if (steps++ > 12 || offset + 8 > file.size) return Promise.resolve(true);
      return file.slice(offset, offset + 16).arrayBuffer().then(function (buf) {
        var view = new DataView(buf);
        if (buf.byteLength < 8) return true;
        var size = view.getUint32(0);
        var type = String.fromCharCode(view.getUint8(4), view.getUint8(5),
                                       view.getUint8(6), view.getUint8(7));
        if (type === 'moov') return true;
        if (type === 'mdat') return false;
        if (size === 1) {                       // 64-bit size follows the type
          if (buf.byteLength < 16) return true;
          size = Number(view.getBigUint64(8));
        }
        if (!size || size < 8) return true;
        offset += size;
        return readBox();
      }, function () { return true; });         // unreadable is not a verdict
    }
    return readBox();
  }

  function guessPlacement(info) {
    if (!info.width || !info.height) return 'instagram:feed';
    var ratio = info.width / info.height;
    if (ratio < 0.62) return info.isVideo ? 'instagram:reel' : 'instagram:story';  // 9:16
    if (info.isVideo) return 'instagram:reel';
    return 'instagram:feed';                                                       // 4:5, 1:1, landscape
  }

  /* A picture for Content Review is drawn down before it is held or sent
     (2026-11-03: 4500px PNGs, 8 MB a slide, drew grey on the client's
     page): past `s3.reviewImageMax` on its longer side, or past 2 MB, it
     becomes that size, a JPEG at 0.88, or a PNG where it holds
     transparency. Done in the browser: nothing is paid for. A GIF, a video
     or a picture the browser cannot draw goes as it came. */
  function fitImage(blob, name) {
    var mime = String(blob.type || '').toLowerCase();
    if (!/^image\/(png|jpeg|webp)$/.test(mime)) return Promise.resolve(blob);
    var max = ((window.ADSPACE_CONFIG || {}).s3 || {}).reviewImageMax || 2160;
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        var k = Math.min(1, max / Math.max(w, h));
        if (k === 1 && blob.size <= 2 * 1024 * 1024) { URL.revokeObjectURL(url); resolve(blob); return; }
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * k));
        cv.height = Math.max(1, Math.round(h * k));
        var cx = cv.getContext('2d');
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var clear = false;
        if (mime !== 'image/jpeg') {
          try {
            var px = cx.getImageData(0, 0, cv.width, cv.height).data;
            for (var i = 3; i < px.length; i += 16) { if (px[i] < 255) { clear = true; break; } }
          } catch (e) { clear = true; }
        }
        var type = clear ? 'image/png' : 'image/jpeg';
        cv.toBlob(function (b) {
          /* Past the limit it is always drawn down; within it (only heavy),
             never sent heavier than it came. */
          if (!b || (k === 1 && b.size >= blob.size)) { resolve(blob); return; }
          var stem = String(name || blob.name || 'image').replace(/\.[a-z0-9]+$/i, '');
          var out;
          try { out = new File([b], stem + (clear ? '.png' : '.jpg'), { type: type }); }
          catch (e) { out = b; out.name = stem + (clear ? '.png' : '.jpg'); }
          resolve(out);
        }, type, 0.88);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(blob); };
      img.src = url;
    });
  }

  /* A picked file stays in the browser: it is previewed from the device and
     goes up to storage only when Add to set is pressed, so a file removed or
     discarded before then costs nothing and leaves nothing behind in S3. */
  function handleFiles(files) {
    if (!files || !files.length) return;
    if (!state.batch) { msg('setMsg', 'Select a content set first.', 'err'); return; }
    if (state.uploading) return;

    var cap = capMB() * 1024 * 1024;
    var all = Array.prototype.slice.call(files);
    var queue = all.filter(function (f) { return f.size <= cap; });
    var toobig = all.filter(function (f) { return f.size > cap; });

    if (toobig.length) {
      msg('setMsg', toobig.map(function (f) { return overCap(f.name); }).join(' '), 'err');
      if (!queue.length) return;
    } else {
      msg('setMsg', '');
    }

    state.lastDropCount = queue.length;
    var slow = [];
    runPool(queue, function (picked) {
      return fitImage(picked, picked.name).then(function (file) { return probe(file).then(function (info) {
        return hasFastStart(file).then(function (fast) {
          if (!fast) slow.push(file.name);
          return { file: file, info: info };
        });
      }); });
    }, 3).then(function (list) {
      // Added in the order they were chosen, not the order they were read.
      list.forEach(function (x) {
        state.drafts.push(draftOf(localMedia(x.file, x.info, extFor(x.file.type, x.file.name)), x.info));
      });
      renderDrafts();
      if (slow.length) {
        msg('setMsg', slow.join(', ') + ': not web-optimised, so playback waits for the full download. ' +
          'Export it again with Fast Start turned on.', 'err');
      }
    });
  }

  /* A file held in the browser until Add to set: previewed from an object URL
     on this device, carried with what it needs to go up later. */
  function localMedia(blob, info, ext, extra) {
    var m = {
      url: URL.createObjectURL(blob),
      type: info.isVideo ? 'video' : 'image',
      width: info.width || null,
      height: info.height || null,
      mime: info.mime || blob.type || null,
      poster: info.poster ? URL.createObjectURL(info.poster) : null,
      local: { file: blob, ext: ext, posterBlob: info.poster || null }
    };
    if (extra) Object.keys(extra).forEach(function (k) { m[k] = extra[k]; });
    return m;
  }

  function draftOf(media, info) {
    return {
      placement: guessPlacement(info),
      media: [media],
      caption: '', title: '', ai: false,
      /* Which reel a cover is for (2026-10-03): its own key, and the key of
         the reel draft it belongs to, matched by name on arrival. */
      key: 'd' + Math.random().toString(36).slice(2, 10),
      name: (media.local && media.local.file && media.local.file.name) || (info && info.name) || '',
      coverFor: null
    };
  }

  /* A cover and its reel go up together and show as one card. A cover finds
     its reel by name first (`launch.mp4` and `launch-cover.jpg`, or
     `launch_thumb.png`), else the first video after it that has no cover yet
     (the team uploads a cover just before its video: every pair made so far
     has its video right after its cover), else the nearest one before it. A
     pick by hand is kept. */
  function isCoverDraft(d) { return d.placement === 'cover:image'; }
  function isReelDraft(d) { return d.media.length === 1 && d.media[0].type === 'video'; }
  function stemOf(name) {
    return String(name || '').toLowerCase().replace(/\.[a-z0-9]+$/, '')
      .replace(/[\s._-]*(cover|thumb|thumbnail|poster)[\s._-]*\d*$/, '').replace(/[\s._-]+$/, '');
  }
  function autoPair() {
    var reels = state.drafts.filter(isReelDraft);
    var taken = {};
    state.drafts.forEach(function (d) {
      if (!isCoverDraft(d)) { d.coverFor = null; return; }
      if (d.coverFor && reels.some(function (r) { return r.key === d.coverFor; })) taken[d.coverFor] = true;
      else d.coverFor = null;
    });
    var open = function (d) { return isCoverDraft(d) && !d.coverFor && !d.pairedByHand; };
    /* Every name first, so a cover named for its reel is never beaten to it
       by a cover that only sits next to it. */
    state.drafts.forEach(function (d) {
      if (!open(d)) return;
      var stem = stemOf(d.name);
      var got = stem && reels.filter(function (r) { return !taken[r.key] && stemOf(r.name) === stem; })[0];
      if (got) { d.coverFor = got.key; taken[got.key] = true; }
    });
    /* Then the order: the first free video after the cover, else the nearest
       one before it. */
    state.drafts.forEach(function (d, i) {
      if (!open(d)) return;
      var near = null, j, r;
      for (j = i + 1; j < state.drafts.length && !near; j++) {
        r = state.drafts[j];
        if (isReelDraft(r) && !taken[r.key]) near = r;
      }
      for (j = i - 1; j >= 0 && !near; j--) {
        r = state.drafts[j];
        if (isReelDraft(r) && !taken[r.key]) near = r;
      }
      if (near) { d.coverFor = near.key; taken[near.key] = true; }
    });
  }

  function hasLocal() {
    return state.drafts.some(function (d) {
      return d.media.some(function (m) { return m.local; });
    });
  }

  function dropLocal(m) {
    if (!m || !m.local) return;
    try { URL.revokeObjectURL(m.url); } catch (e) {}
    if (m.poster && m.local.posterBlob) { try { URL.revokeObjectURL(m.poster); } catch (e) {} }
  }

  /* Add to set: every file still on this device goes up, a few at a time, with
     one bar for the lot and Cancel beside it. A file that finishes is kept (its
     draft now points at storage), so a retry sends only what is left. */
  function uploadPending() {
    var items = [];
    state.drafts.forEach(function (d) {
      d.media.forEach(function (m) { if (m.local) items.push(m); });
    });
    if (!items.length) return Promise.resolve();

    state.uploading = true;
    state.cancelled = false;
    paintSaving(true);
    var done = 0;
    var total = items.reduce(function (n, m) { return n + (m.local.file.size || 0); }, 0);
    var sent = items.map(function () { return 0; });
    var word = items.length === 1 ? 'file' : 'files';
    function tick() {
      var n = sent.reduce(function (a, b) { return a + b; }, 0);
      showProgress('Uploading ' + items.length + ' ' + word + ' · ' +
        done + ' of ' + items.length + ' complete', total ? n / total : 0, 'save');
    }
    tick();

    // Every file runs to its end, success or not, before the answer: a retry
    // must never send a file that is still on its way.
    var firstError = null;
    return runPool(items, function (m, i) {
      if (state.cancelled) return null;
      var file = m.local.file;
      return storeBlob(file, m.local.ext, m.mime || file.type, function (frac) {
        sent[i] = frac * (file.size || 0);
        tick();
      }).then(function (url) {
        return storePoster(m.local.posterBlob).then(function (posterUrl) {
          if (m.driveId) {
            // Remembered even if the post is later deleted, so a re-import is free.
            // The copy drawn down takes the place of a heavier one kept before.
            db.from('drive_assets').upsert({
              client_id: state.client.id, drive_id: m.driveId, url: url,
              mime_type: m.mime || null, width: m.width || null, height: m.height || null,
              bytes: file.size || null, poster_url: posterUrl || null
            }, { onConflict: 'client_id,drive_id' }).then(function () {}, function () {});
          }
          dropLocal(m);
          m.url = url;
          m.poster = posterUrl || null;
          delete m.local;
          sent[i] = file.size || 0;
          done++;
          tick();
          saveDrafts();
        });
      }).catch(function (e) {
        sent[i] = 0;
        if (!firstError) firstError = e;
      });
    }, 3).then(function () {
      state.uploading = false;
      paintSaving(false);
      showProgress(null, 0, 'save');
      var left = items.filter(function (m) { return m.local; }).length;
      if (!left) return;
      renderDrafts();
      if (state.cancelled) {
        throw new Error('Upload cancelled. ' + (items.length - left) + ' of ' + items.length +
          ' uploaded; nothing was added to the set.');
      }
      var text = (firstError && firstError.message) || 'Upload failed.';
      if (/payload|too large|exceeded/i.test(text)) {
        text = window.ADspaceWords.en.uploadTooLarge.replace('{n}', capMB().toLocaleString('en-GB'));
      }
      throw new Error(text + ' ' + left + ' of ' + items.length +
        ' not uploaded. Add them to the set again to send the rest.');
    });
  }

  function paintSaving(on) {
    $('saveDrafts').disabled = on;
    $('saveDrafts').textContent = on ? 'Uploading…' : 'Add to set';
    $('clearDrafts').textContent = on ? 'Cancel' : 'Discard all';
    $('draftZone').classList.toggle('is-busy', on);
  }

  function cancelUpload() {
    state.cancelled = true;
    state.xhrs.slice().forEach(function (x) { try { x.abort(); } catch (e) {} });
  }

  function mb(bytes) {
    var v = bytes / 1024 / 1024;
    return v < 1 ? v.toFixed(1) : v.toFixed(0);   // 0.4 MB should not read as 0 MB
  }

  function usingS3() { return Boolean(cfg.s3 && cfg.s3.enabled); }
  /* The size a file may be, where it goes: S3's own cap (sign-upload holds
     the same) or Supabase storage's. Refused at the pick, the file named
     (2026-10-22, REV-1), never after an upload began. */
  function capMB() { return usingS3() ? ((cfg.s3 && cfg.s3.maxUploadMB) || 1024) : (cfg.maxUploadMB || 50); }
  function overCap(name) {
    return window.ADspaceWords.en.uploadSize.replace('{file}', name).replace('{n}', capMB().toLocaleString('en-GB'));
  }

  /* "MP4 · 1080 x 1920", so it is obvious what was actually imported. */
  /* Carousel order decides which slide Instagram shows first and sizes the
     whole post, so it has to be changeable when the guess is wrong. */
  function slidesNode(media, onChange) {
    var wrap = el2('div', 'slides');
    media.forEach(function (m, i) {
      var chip = el2('div', 'slide-chip');
      chip.innerHTML =
        thumbOf(m) +
        '<i>' + (i + 1) + '</i>' +
        '<span class="slide-move">' +
          '<button type="button" data-d="-1"' + (i === 0 ? ' disabled' : '') + '>&#8249;</button>' +
          '<button type="button" data-d="1"' + (i === media.length - 1 ? ' disabled' : '') + '>&#8250;</button>' +
        '</span>';
      chip.querySelectorAll('button').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var to = i + Number(btn.dataset.d);
          if (to < 0 || to >= media.length) return;
          var moved = media.splice(i, 1)[0];
          media.splice(to, 0, moved);
          onChange();
        });
      });
      wrap.appendChild(chip);
    });
    return wrap;
  }

  /* Runs `work` over `items` a few at a time. One upload rarely fills the
     office line on its own, so several in flight finish the batch far sooner
     than one after another. Results come back in the original order. */
  function runPool(items, work, limit) {
    var out = new Array(items.length);
    var next = 0;
    function lane() {
      if (next >= items.length) return Promise.resolve();
      var i = next++;
      return Promise.resolve(work(items[i], i)).then(function (r) {
        out[i] = r;
        return lane();
      });
    }
    var lanes = [];
    for (var i = 0; i < Math.min(limit || 3, items.length); i++) lanes.push(lane());
    return Promise.all(lanes).then(function () { return out; });
  }

  function el2(tag, cls) {
    var n = document.createElement(tag);
    n.className = cls;
    return n;
  }

  function fileLabel(m) {
    if (!m) return '';
    var ext = extFor(m.mime, m.url || '').toUpperCase();
    var size = m.width && m.height ? m.width + ' x ' + m.height : '';
    return [ext, size].filter(Boolean).join(' · ');
  }

  /* A draft whose files are already in storage (a link, a Drive file copied
     before, or one sent by an Add to set that stopped part way) is kept in
     this browser, so a reload never costs an upload. A file still on the
     device cannot be kept across a reload: it lives in memory for this set. */
  function draftKey() { return 'adspace_drafts_' + (state.batch ? state.batch.id : 'none'); }

  function saveDrafts() {
    if (state.batch) {
      if (state.drafts.length) state.pendingBy[state.batch.id] = state.drafts;
      else delete state.pendingBy[state.batch.id];
    }
    var stored = state.drafts.filter(function (d) {
      return !d.media.some(function (m) { return m.local; });
    });
    try {
      if (stored.length) localStorage.setItem(draftKey(), JSON.stringify(stored));
      else localStorage.removeItem(draftKey());
    } catch (e) { /* private mode, carry on without it */ }
  }

  function readStoredDrafts() {
    try {
      var raw = localStorage.getItem(draftKey());
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  /* One place that knows where files live. S3 behind CloudFront when it is set
     up, Supabase storage otherwise. Returns the URL to save on the post. */
  /* The content type is authoritative, the filename is not. A video named
     .jpg, or a Drive file with no extension at all, must not decide how the
     file is stored or how the client's browser is told to play it. */
  var MIME_EXT = {
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
    'video/x-m4v': 'm4v', 'video/mpeg': 'mpg', 'video/x-matroska': 'mkv',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif',
    'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip'
  };

  function extFor(mimeType, name) {
    var byMime = MIME_EXT[String(mimeType || '').toLowerCase().split(';')[0].trim()];
    if (byMime) return byMime;

    var fromName = String(name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (fromName && fromName.length <= 5 && /\./.test(String(name || ''))) return fromName;

    /* Then the file's own type (2026-10-18): one the map does not hold
       keeps its subtype, so sign-upload signs it as itself or refuses it in
       words, never stores it as a picture. */
    var sub = String(mimeType || '').toLowerCase().split(';')[0].trim().split('/')[1] || '';
    sub = sub.replace(/^x-/, '').replace(/\+.*$/, '').replace(/[^a-z0-9]/g, '');
    if (sub) return sub;

    // Last resort, a file with no type at all: keep video and image apart.
    return String(mimeType || '').indexOf('video') === 0 ? 'mp4' : 'jpg';
  }

  /* sign-upload's answer, or its refusal in the team's words: the reason
     is read from the non-2xx body where supabase-js leaves it (2026-10-17). */
  function signedUpload(r) {
    if (!r.error && r.data && r.data.uploadUrl) return r;
    return API.fnRefusal(r).then(function (code) {
      if (code === 'bad_extension') throw new Error(window.ADspaceWords.en.uploadType);
      if (code === 'too_large') throw new Error(window.ADspaceWords.en.uploadTooLarge.replace('{n}', capMB().toLocaleString('en-GB')));
      if (code) throw new Error('The upload was refused. Please try again, or contact an admin.');
      var m = (r.error && r.error.message) || '';
      var hint = /failed to send|fetch/i.test(m)
        ? 'Uploads are not available at the moment. Please contact an admin.'
        : 'Please try again.';
      throw new Error('The upload could not be started. ' + hint);
    });
  }

  function storePoster(blob) {
    if (!blob) return Promise.resolve(null);
    return storeBlob(blob, 'jpg', 'image/jpeg').then(function (url) { return url; },
                                                     function () { return null; });
  }

  function storeFile(file, onProgress) {
    return storeBlob(file, extFor(file.type, file.name), file.type, onProgress);
  }

  /* fetch() cannot report how much of a body has gone out, so a 40 MB video
     looks frozen until it lands. XHR can, and it is the same request. */
  /* `headers`: any further header the PUT was signed with (a sealed copy's
     `x-amz-checksum-sha256`, 2026-11-24), sent exactly as signed. */
  function putToS3(url, blob, contentType, onProgress, headers) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      state.xhrs.push(xhr);
      var forget = function () { state.xhrs = state.xhrs.filter(function (x) { return x !== xhr; }); };
      xhr.open('PUT', url, true);
      xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream');
      // filenames are random and never reused, so this is safe to cache hard
      xhr.setRequestHeader('Cache-Control', 'public, max-age=31536000, immutable');
      Object.keys(headers || {}).forEach(function (k) { xhr.setRequestHeader(k, headers[k]); });
      if (onProgress) {
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable) onProgress(e.loaded / e.total);
        };
      }
      xhr.onload = function () {
        forget();
        if (xhr.status >= 200 && xhr.status < 300) { if (onProgress) onProgress(1); resolve(); }
        else reject(new Error('The upload was refused (error ' + xhr.status + '). Please try again.'));
      };
      xhr.onerror = function () {
        forget();
        reject(new Error('The connection was lost during the upload. Please try again.'));
      };
      xhr.onabort = function () { forget(); reject(new Error('cancelled')); };
      xhr.send(blob);
    });
  }

  /* `ref` names what the upload is for and its record (sign-upload signs
     nothing else, audit P1): a content set's file unless it says otherwise. */
  function storeBlob(blob, ext, contentType, onProgress, clientId, ref) {
    var cid = clientId || state.client.id;
    ref = ref || { purpose: 'review', batchId: state.batch && state.batch.id };
    if (!usingS3()) {
      var path = cid + '/' + crypto.randomUUID() + '.' + (ext || 'bin');
      return db.storage.from(cfg.storageBucket)
        .upload(path, blob, { cacheControl: '31536000', contentType: contentType || undefined })
        .then(function (r) {
          if (r.error) throw r.error;
          return db.storage.from(cfg.storageBucket).getPublicUrl(path).data.publicUrl;
        });
    }

    // Ask our own function to sign one upload, then send the file straight to
    // S3. The file never passes through Supabase, so there is no size ceiling.
    return db.functions.invoke(cfg.s3.functionName || 'sign-upload', {
      body: Object.assign({ ext: ext || 'bin', clientId: cid, size: blob.size }, ref)
    }).then(signedUpload).then(function (r) {

      /* The type sign-upload signed into the PUT, sent back exactly (2026-10-17). */
      return putToS3(r.data.uploadUrl, blob, r.data.contentType || contentType, onProgress).then(function () {
        // The file is in the bucket, but that does not prove CloudFront serves it
        // at the URL we are about to save. What this catches is a misconfigured
        // distribution, which is the same for every file, so one check a session
        // is enough. Reading every upload back meant downloading it a second
        // time. Held as a promise rather than a flag so uploads running side by
        // side share the one check instead of each starting their own.
        /* With the media pass on, the file is read with the pass: asked first
           where it is not fresh, and asked again once (taking away cookies
           another page left on the client's folder) before the file is
           called unserved (2026-10-12). */
        if (!state.storageCheck) {
          var M = window.ADspaceMedia, url = r.data.publicUrl;
          state.storageCheck = (M && M.ready ? M.ready() : Promise.resolve())
            .then(function () { return probeUrl(url); })
            .then(function (info) {
              if (info.ok || !M || !M.renew) return info;
              return M.renew(url).then(function () { return probeUrl(url); });
            })
            .then(function (info) {
              if (info.ok) return true;
              state.storageCheck = null;   // a later upload may be worth retrying
              /* Behind the media pass a refusal says more about this browser's
                 cookies than about the distribution, and S3 has already taken
                 the file: the post is kept, and the file draws once the pass
                 holds (2026-10-12). */
              if (M && M.renew && (cfg.s3 || {}).privateMedia) return true;
              throw new Error(
                'The file was uploaded but could not be opened. Refresh the page and add the ' +
                'files again. If this persists, please contact an admin.');
            });
        }
        return state.storageCheck.then(function () { return r.data.publicUrl; });
      });
    });
  }

  /* A client's logo kept in our own storage (2026-10-03): a Facebook
     profile picture's address expires, so the mark broke on every mockup
     after a while. The picture is drawn down to 800px on its longer side in
     its own format (a PNG keeps its transparency) and stored under the
     client's folder like any upload; the address saved is ours and never
     expires. */
  function uploadLogo(file, clientId) {
    if (!file || !clientId) return Promise.reject(new Error('Choose an image.'));
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return Promise.reject(new Error('Choose a PNG, JPEG or WebP image.'));
    if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error('Choose an image under 10 MB.'));
    var png = file.type !== 'image/jpeg';
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k));
        cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) {
          if (!b) { reject(new Error('That image could not be read. Choose another image.')); return; }
          resolve(b);
        }, png ? 'image/png' : 'image/jpeg', 0.9);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That image could not be read. Choose another image.')); };
      img.src = url;
    }).then(function (b) {
      return storeBlob(b, png ? 'png' : 'jpg', png ? 'image/png' : 'image/jpeg', null, clientId, { purpose: 'logo' });
    });
  }
  /* One wiring for every logo field: the Upload button beside it opens its
     file picker, and the stored address is written into the field, which
     the sheet's own Save then keeps. */
  function wireLogoUpload(btnId, fileId, fieldId, msgId, clientOf) {
    var btn = $(btnId), file = $(fileId);
    if (!btn || !file) return;
    btn.addEventListener('click', function () { file.value = ''; file.click(); });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      var c = clientOf();
      if (!f || !c) return;
      btn.disabled = true;
      msg(msgId, 'Uploading…');
      uploadLogo(f, c.id).then(function (u) {
        btn.disabled = false;
        var field = $(fieldId);
        field.value = u;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        msg(msgId, 'Uploaded. Save to keep it.', 'ok');
      }).catch(function (e) {
        btn.disabled = false;
        msg(msgId, (e && e.message) || 'Not uploaded.', 'err');
      });
    });
  }

  window.__hasFastStart = hasFastStart;   // used by the test harness

  /* A link already served from somewhere: nothing to upload. The real pixel
     size is kept so the client's preview frame matches the file before it
     has finished loading. */
  function pushDraft(url, info, quiet) {
    state.drafts.push(draftOf({
      url: url,
      type: info.isVideo ? 'video' : 'image',
      width: info.width || null,
      height: info.height || null,
      mime: info.mime || null,
      poster: info.posterUrl || null
    }, info));
    if (!quiet) renderDrafts();
  }

  /* Large videos can live anywhere that serves the file directly, such as
     the CDN. We read the dimensions off the URL the same way. */
  function probeUrl(url) {
    return new Promise(function (resolve) {
      var settled = false;
      var finish = function (r) { if (!settled) { settled = true; resolve(r); } };
      setTimeout(function () { finish({ ok: false }); }, 12000);

      var v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = function () {
        finish({ width: v.videoWidth, height: v.videoHeight, isVideo: true,
                 mime: null, ok: v.videoWidth > 0 });
      };
      v.onerror = function () {
        var i = new Image();
        i.onload = function () {
          finish({ width: i.naturalWidth, height: i.naturalHeight, isVideo: false,
                   mime: null, ok: true });
        };
        i.onerror = function () { finish({ ok: false }); };
        i.src = url;
      };
      v.src = url;
    });
  }

  /* The link's own Enter adds the link; Add to set is the foot's, never
     pressed from here (data-noenter keeps js/sheet.js's away). */
  $('mediaUrl').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    $('addMediaUrl').click();
  });
  $('addMediaUrl').addEventListener('click', function () {
    var url = $('mediaUrl').value.trim();
    if (!url) return;
    if (!state.batch) { msg('setMsg', 'Select a content set first.', 'err'); return; }

    // A Drive link is a normal thing to paste here, so handle it rather than refuse it.
    if (isDriveLink(url)) { handleDriveLink(url); return; }

    if (!/^https:\/\//i.test(url)) {
      msg('setMsg', 'Enter a link that starts with https://.', 'err');
      return;
    }
    msg('setMsg', 'Verifying the link…');
    probeUrl(url).then(function (info) {
      if (!info.ok) {
        msg('setMsg', 'The link could not be loaded. Use a link that points directly to the file.', 'err');
        return;
      }
      pushDraft(url, info);
      $('mediaUrl').value = '';
      msg('setMsg', 'Asset added.', 'ok');
    });
  });

  function handleDriveLink(url) {
    if (!driveKey()) {
      msg('setMsg', 'Drive import is not set up yet. Please contact an admin.', 'err');
      return;
    }

    // A folder belongs in the Drive section, so send it there and load it.
    var folder = driveFolderId(url);
    if (folder) {
      $('mediaUrl').value = '';
      $('driveUrl').value = url;
      msg('setMsg', '');
      $('driveLoad').click();
      return;
    }

    var fileId = driveFileId(url);
    if (!fileId) {
      msg('setMsg', 'That Drive link does not name a file. Use Share in Drive and copy the link.', 'err');
      return;
    }

    msg('setMsg', 'Retrieving file details from Drive…');
    driveMeta(fileId).then(function (f) {
      if (!/^(image|video)\//.test(f.mimeType)) {
        msg('setMsg', f.name + ' is not an image or a video.', 'err');
        return;
      }
      if (f.size > capMB() * 1024 * 1024) {
        msg('setMsg', overCap(f.name), 'err');
        return;
      }
      msg('setMsg', 'Reading ' + f.name + ' from Drive…');
      return copyDriveFile(f).then(function (res) {
        state.drafts.push(res.draft);
        renderDrafts();
        $('mediaUrl').value = '';
        msg('setMsg', f.name + ' ready. Add the caption, then add it to the set.', 'ok');
      });
    }).catch(function (e) {
      if (e.name === 'AbortError') {
        msg('setMsg', 'Reading that file from Drive took too long. Please try again.', 'err');
      } else if (/uploaded to s3|upload was refused|upload could not be started|lost during the upload|could not be opened/i.test(e.message || '')) {
        // A storage problem, not a Drive one. Do not muddy it with sharing advice.
        msg('setMsg', e.message, 'err');
      } else {
        msg('setMsg', 'Could not read that file from Drive. ' + e.message +
          ' Check it is shared as Anyone with the link.', 'err');
      }
    });
  }

  // ---- Google Drive import -------------------------------------------------
  // Creative uploads to Drive, so the portal reads that folder directly rather
  // than making anyone download and re-upload. Files are copied into our own
  // storage once, so a client link never depends on a Drive folder staying put.
  var DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
  var driveFiles = [];

  function driveKey() { return (cfg.googleApiKey || '').trim(); }

  function driveFileId(url) {
    var m = String(url).match(/\/file\/d\/([A-Za-z0-9_-]{10,})/) ||
            String(url).match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    return m ? m[1] : null;
  }

  function isDriveLink(url) {
    return /^https?:\/\/(?:[a-z0-9-]+\.)*drive\.google\.com\//i.test(String(url).trim());
  }

  /* Reads bytes with progress, so a large video does not look like it has hung. */
  function fetchWithProgress(url, onProgress) {
    return driveFetch(url, 600000).then(function (r) {
      if (!r.ok) throw new Error('Drive refused the file (error ' + r.status + ').');
      var total = Number(r.headers.get('content-length')) || 0;
      if (!r.body || !total) return r.blob();

      var reader = r.body.getReader();
      var chunks = [];
      var got = 0;
      return (function pump() {
        return reader.read().then(function (res) {
          if (res.done) return new Blob(chunks);
          chunks.push(res.value);
          got += res.value.length;
          if (onProgress) onProgress(got / total);
          return pump();
        });
      })();
    });
  }

  /* Reads a Drive file into this browser, to go up to our own storage with the
     rest at Add to set. If we have copied this Drive file before, reuse it:
     re-importing after a mistake should not upload again and pay for a second
     copy in S3. */
  function copyDriveFile(f, onProgress) {
    return db.from('drive_assets')
      .select('url, poster_url, bytes').eq('client_id', state.client.id).eq('drive_id', f.id).limit(1)
      .then(function (r) {
        var hit = (r.data || [])[0];
        /* A picture kept before pictures were drawn down (over 2 MB) is
           read again and drawn down, never reused (2026-11-03). */
        var heavy = hit && !f.isVideo && !(hit.bytes && hit.bytes <= 2 * 1024 * 1024);
        if (hit && window.ADspaceWords.absUrl(hit.url) && !heavy) {
          if (onProgress) onProgress(1);
          return { url: hit.url, reused: true, poster: hit.poster_url || null };
        }
        return fetchWithProgress(
          DRIVE_API + '/' + f.id + '?alt=media&key=' + encodeURIComponent(driveKey()), onProgress)
          .then(function (raw) {
            return f.isVideo ? raw : fitImage(new Blob([raw], { type: f.mimeType || raw.type }), f.name);
          })
          .then(function (blob) {
            /* A picture drawn down takes its new type and size. */
            if (!f.isVideo && blob.type && blob.type !== f.mimeType) f.mimeType = blob.type;
            // The bytes are already here, so the poster costs nothing extra.
            return probeBlob(blob, f.mimeType).then(function (shot) {
              if (!f.isVideo && shot.width) { f.width = shot.width; f.height = shot.height; }
              if (!f.width)  f.width = shot.width;
              if (!f.height) f.height = shot.height;
              return { blob: blob, shot: shot };
            });
          });
      })
      .then(function (res) {
        // The caller adds it, so a batch import can keep the chosen order even
        // though the reads finish out of order.
        var info = { width: f.width, height: f.height, isVideo: f.isVideo, mime: f.mimeType };
        res.draft = draftOf(res.blob
          ? localMedia(res.blob, { width: f.width, height: f.height, isVideo: f.isVideo,
              mime: f.mimeType, poster: res.shot.poster }, extFor(f.mimeType, f.name), { driveId: f.id })
          : {
              url: res.url,
              type: f.isVideo ? 'video' : 'image',
              width: f.width || null,
              height: f.height || null,
              mime: f.mimeType || null,
              poster: res.poster || null,
              driveId: f.id
            }, info);
        return res;
      });
  }

  function driveMeta(id) {
    var fields = 'id,name,mimeType,size,imageMediaMetadata(width,height),' +
                 'videoMediaMetadata(width,height)';
    return driveFetch(DRIVE_API + '/' + id + '?key=' + encodeURIComponent(driveKey()) +
                      '&fields=' + encodeURIComponent(fields) + '&supportsAllDrives=true')
      .then(function (r) {
        return r.json().then(function (body) {
          if (r.status !== 200) {
            throw new Error((body.error && body.error.message) || ('Drive refused the request (error ' + r.status + ').'));
          }
          var m = body.imageMediaMetadata || body.videoMediaMetadata || {};
          return {
            id: body.id, name: body.name || 'file', mimeType: body.mimeType || '',
            size: Number(body.size) || 0,
            width: m.width || 0, height: m.height || 0,
            isVideo: String(body.mimeType || '').indexOf('video') === 0
          };
        });
      });
  }

  function driveFolderId(url) {
    var m = String(url).match(/\/folders\/([A-Za-z0-9_-]{10,})/) ||
            String(url).match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    return m ? m[1] : null;
  }

  function driveFetch(url, ms) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 30000);
    return fetch(url, { signal: ctrl.signal }).finally(function () { clearTimeout(timer); });
  }

  /* Drive ids already used by this client, so last month's files are not
     imported a second time by accident. */
  function alreadyImported() {
    return db.from('batches').select('id').eq('client_id', state.client.id)
      .then(function (r) {
        var ids = (r.data || []).map(function (b) { return b.id; });
        if (!ids.length) return {};
        return db.from('posts').select('media').in('batch_id', ids).then(function (p) {
          var seen = {};
          (p.data || []).forEach(function (post) {
            (post.media || []).forEach(function (m) { if (m.driveId) seen[m.driveId] = true; });
          });
          return seen;
        });
      }).catch(function () { return {}; });
  }

  $('driveLoad').addEventListener('click', function () {
    var url = $('driveUrl').value.trim();
    var id = driveFolderId(url);
    if (!id) {
      msg('driveMsg', 'Enter a Drive folder link. It contains ' +
        '/folders/ followed by the folder\'s ID.', 'err');
      return;
    }
    msg('driveMsg', 'Reading folder contents…');
    $('drivePicker').hidden = true;

    var fields = 'files(id,name,mimeType,size,imageMediaMetadata(width,height),' +
                 'videoMediaMetadata(width,height))';
    var q = encodeURIComponent("'" + id + "' in parents and trashed=false");
    var listUrl = DRIVE_API + '?q=' + q + '&key=' + encodeURIComponent(driveKey()) +
      '&fields=' + encodeURIComponent(fields) +
      '&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true';

    driveFetch(listUrl).then(function (r) {
      return r.json().then(function (body) { return { status: r.status, body: body }; });
    }).then(function (res) {
      if (res.status !== 200) {
        msg('driveMsg', (res.body.error && res.body.error.message) ||
          ('Drive refused the request (error ' + res.status + ')') +
          '. Check the folder is shared as Anyone with the link.', 'err');
        return;
      }
      var files = (res.body.files || []).filter(function (f) {
        return /^(image|video)\//.test(f.mimeType);
      });
      if (!files.length) {
        msg('driveMsg', 'That folder contains no images or videos.', 'err');
        return;
      }

      // remember the folder so next month is one click
      db.from('clients').update({ drive_folder: url }).eq('id', state.client.id).select('id')
        .then(function (r) {
          if (r.error || !(r.data || []).length) return;
          if (state.client.drive_folder !== url) logAction('client.drive', state.client, url);
          state.client.drive_folder = url;
        });

      return alreadyImported().then(function (seen) {
        driveFiles = files.map(function (f) {
          var m = f.imageMediaMetadata || f.videoMediaMetadata || {};
          return {
            id: f.id, name: f.name, mimeType: f.mimeType,
            size: Number(f.size) || 0,
            width: m.width || 0, height: m.height || 0,
            isVideo: f.mimeType.indexOf('video') === 0,
            done: Boolean(seen[f.id]),
            pick: !seen[f.id]
          };
        });
        renderDriveFiles();
        var fresh = driveFiles.filter(function (f) { return !f.done; }).length;
        // Neutral: nothing has happened yet. Green is kept for the import
        // actually finishing, so it means the same thing everywhere.
        msg('driveMsg', files.length + ' file' + (files.length === 1 ? '' : 's') + ' found' +
          (fresh ? ', ' + fresh + ' to import.' : '. All of them are already uploaded.'));
      });
    }).catch(function (e) {
      msg('driveMsg', e.name === 'AbortError'
        ? 'Reading the folder took too long. Please try again.'
        : 'Could not reach Google Drive. Please try again.', 'err');
    });
  });

  function renderDriveFiles() {
    var box = $('driveFiles');
    box.innerHTML = '';
    $('drivePicker').hidden = false;

    driveFiles.forEach(function (f, i) {
      var card = document.createElement('label');
      card.className = 'dfile' + (f.done ? ' is-done' : '');
      // Drive knows the pixel size of an image but often not of a video, and
      // "size unknown" beside a figure in megabytes read as a contradiction.
      var spec = [f.width ? f.width + ' x ' + f.height : '', f.size ? mb(f.size) + ' MB' : '']
        .filter(Boolean).join(' \u00b7 ');
      card.innerHTML =
        '<input type="checkbox"' + (f.pick ? ' checked' : '') + (f.done ? ' disabled' : '') + '>' +
        '<span class="dfile-img"><img loading="lazy" alt="">' +
          '<i>' + esc(extFor(f.mimeType, f.name).toUpperCase()) + '</i></span>' +
        '<span class="dfile-meta"><b>' + esc(f.name) + '</b>' +
          '<span class="dfile-status status ' +
            (f.done ? 'status-approved' : 'status-pending') + '">' +
            (f.done ? 'Imported' : 'Not imported') + '</span>' +
          (spec ? '<span class="muted">' + spec + '</span>' : '') +
        '</span>';
      // Drive has no thumbnail for every file. Fall back to the file type
      // rather than leaving a browser's broken image icon on screen.
      var thumb = card.querySelector('img');
      thumb.addEventListener('error', function () {
        card.querySelector('.dfile-img').classList.add('is-blank');
      });
      thumb.src = 'https://drive.google.com/thumbnail?id=' + f.id + '&sz=w400';
      card.querySelector('input').addEventListener('change', function (e) {
        driveFiles[i].pick = e.target.checked;
      });
      box.appendChild(card);
    });
  }

  $('driveAll').addEventListener('click', function () {
    driveFiles.forEach(function (f) { if (!f.done) f.pick = true; });
    renderDriveFiles();
  });
  $('driveNone').addEventListener('click', function () {
    driveFiles.forEach(function (f) { f.pick = false; });
    renderDriveFiles();
  });

  /* Two bars: reading from Drive at the top of the sheet, and Add to set's
     upload beside the button that started it. */
  function showProgress(label, fraction, which) {
    var ids = which === 'save'
      ? ['saveProgress', 'saveLabel', 'savePct', 'saveFill']
      : ['driveProgress', 'progressLabel', 'progressPct', 'progressFill'];
    var box = $(ids[0]);
    if (label === null) { box.hidden = true; return; }
    box.hidden = false;
    $(ids[1]).textContent = label;
    var pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
    $(ids[2]).textContent = pct + '%';
    $(ids[3]).style.width = pct + '%';
  }

  $('driveImport').addEventListener('click', function () {
    if (!state.batch) { msg('driveMsg', 'Select a content set first.', 'err'); return; }
    var picked = driveFiles.filter(function (f) { return f.pick && !f.done; });
    if (!picked.length) { msg('driveMsg', 'No assets selected.', 'err'); return; }

    var cap = capMB() * 1024 * 1024;
    var toobig = picked.filter(function (f) { return f.size > cap; });
    var queue = picked.filter(function (f) { return f.size <= cap; });

    if (toobig.length) {
      msg('driveMsg', toobig.map(function (f) { return overCap(f.name); }).join(' '), 'err');
      if (!queue.length) return;
    }

    var done = 0;
    var reused = 0;
    var total = queue.reduce(function (n, f) { return n + (f.size || 0); }, 0);
    var moved = queue.map(function () { return 0; });
    showProgress('Preparing…', 0);

    function tick() {
      var n = moved.reduce(function (a, b) { return a + b; }, 0);
      showProgress('Reading ' + queue.length + ' file' + (queue.length === 1 ? '' : 's') +
        ' from Drive · ' + done + ' of ' + queue.length + ' complete', total ? n / total : 0);
    }

    runPool(queue, function (f, i) {
      return copyDriveFile(f, function (frac) {
        moved[i] = frac * (f.size || 0);
        tick();
      }).then(function (res) {
        if (res.reused) reused++;
        f.done = true; f.pick = false;
        moved[i] = f.size || 0;
        done++;
        tick();
        return res;
      });
    }, 3)
      .then(function (results) {
        showProgress(null);
        results.forEach(function (r) { state.drafts.push(r.draft); });
        renderDrafts();
        renderDriveFiles();
        if (!toobig.length) {
          msg('driveMsg', done + (done === 1 ? ' file is' : ' files are') + ' ready' +
            (reused ? ', ' + reused + ' of them already uploaded' : '') +
            '. Add the caption, then add them to the set.', 'ok');
        }
      })
      .catch(function (e) {
        showProgress(null);
        msg('driveMsg', e.name === 'AbortError'
          ? 'Reading a file from Drive took too long. Large videos take longer, so try fewer at a time.'
          : e.message, 'err');
      });
  });

  function renderDrafts() {
    autoPair();
    saveDrafts();
    var box = $('drafts');
    box.innerHTML = '';
    $('draftActions').hidden = state.drafts.length === 0;
    $('draftZone').hidden = state.drafts.length === 0;

    var images = state.drafts.filter(function (d) { return d.media[0].type === 'image'; });
    var canCombine = state.drafts.length > 1 && images.length === state.drafts.length;
    $('combineBar').hidden = !canCombine;
    if (canCombine) {
      $('combineText').textContent =
        state.drafts.length + ' images added. Add them as separate posts or as one carousel.';
    }

    state.drafts.forEach(function (d, i) {
      var isXhs = d.placement.indexOf('xhs') === 0;
      var row = document.createElement('div');
      row.className = 'draft';

      var opts = PLACEMENTS.map(function (p) {
        return '<option value="' + p[0] + '"' + (p[0] === d.placement ? ' selected' : '') + '>' +
          p[1] + '</option>';
      }).join('');

      row.innerHTML =
        '<div class="draft-media">' +
          d.media.map(function (m) {
            /* A file still on this device plays from it; where the browser
               cannot decode it (an iPhone's HEVC in Chrome) the still read
               from it stands in. */
            return m.type === 'video'
              ? ADspaceMedia.tag(m.url, 'muted' + (m.poster ? ' poster="' + esc(m.poster) + '"' : ''))
              : '<img src="' + esc(m.url) + '" alt="">';
          }).join('') +
          (d.media.length > 1 ? '<i>' + d.media.length + ' slides</i>' : '') +
        '</div>' +
        '<div class="draft-body">' +
          '<div class="draft-top">' +
            '<select class="select" data-f="placement" aria-label="Placement">' + opts + '</select>' +
            '<span class="filetag">' + esc(fileLabel(d.media[0])) + '</span>' +
            '<button class="linkbtn" data-f="remove" type="button">Remove</button>' +
          '</div>' +
          (isCoverDraft(d) ? coverForField(d) : '') +
          (isXhs ? '<input class="input" data-f="title" placeholder="Note title 标题" value="' +
                   esc(d.title) + '">' : '') +
          '<textarea class="textarea" data-f="caption" placeholder="Caption" aria-label="Caption">' +
            esc(d.caption) + '</textarea>' +
          capButton() +
        '</div>';

      if (d.media.length > 1) {
        var body = row.querySelector('.draft-body');
        var strip = slidesNode(d.media, function () { saveDrafts(); renderDrafts(); });
        var hint = el2('div', 'slide-hint');
        hint.textContent = d.placement === 'facebook:multi'
          ? 'Photo 1 takes the largest tile.'
          : 'Slide 1 is the cover and sets the carousel shape.';
        body.insertBefore(strip, body.children[1] || null);
        body.insertBefore(hint, strip.nextSibling);
      }

      row.querySelector('[data-f="placement"]').addEventListener('change', function (e) {
        d.placement = e.target.value; renderDrafts();
      });
      row.querySelector('[data-f="remove"]').addEventListener('click', function () {
        if (state.uploading) return;
        d.media.forEach(dropLocal);
        state.drafts.splice(i, 1); renderDrafts();
      });
      var cap = row.querySelector('[data-f="caption"]');
      cap.addEventListener('input', function (e) { d.caption = e.target.value; queueSave(); });
      var capw = row.querySelector('[data-f="capwrite"]');
      if (capw) capw.addEventListener('click', function () {
        writeCaption({ btn: capw, placement: d.placement, title: d.title, notesKey: state.batch.id + ':' + d.key,
          now: { caption: d.caption },
          put: function (w) {
            d.caption = w.caption || '';
            d.ai = !!w.ai;
            var at = state.drafts.indexOf(d);
            renderDrafts();
            var nr = at > -1 ? $('drafts').children[at] : null;
            return nr && nr.querySelector('.capwrite');
          } });
      });
      var title = row.querySelector('[data-f="title"]');
      if (title) title.addEventListener('input', function (e) { d.title = e.target.value; queueSave(); });
      var cf = row.querySelector('[data-f="coverfor"]');
      if (cf) cf.addEventListener('change', function (e) {
        d.coverFor = e.target.value || null; d.pairedByHand = true; renderDrafts();
      });

      box.appendChild(row);
    });
  }

  /* A cover's reel, as a choice among the videos being added (each named by
     its place and file), or none. */
  function coverForField(d) {
    var n = 0;
    var opts = state.drafts.map(function (r) {
      if (!isReelDraft(r)) return '';
      n++;
      var taken = state.drafts.some(function (o) { return o !== d && isCoverDraft(o) && o.coverFor === r.key; });
      if (taken && d.coverFor !== r.key) return '';
      return '<option value="' + r.key + '"' + (d.coverFor === r.key ? ' selected' : '') + '>' +
        esc('Video ' + n + (r.name ? ' · ' + r.name : '')) + '</option>';
    }).join('');
    return '<label class="draft-pair"><span class="field-label">Cover for</span>' +
      '<select class="select" data-f="coverfor"><option value="">No video</option>' + opts + '</select></label>';
  }

  $('combineBtn').addEventListener('click', function () {
    if (state.uploading) return;
    var merged = {
      placement: 'instagram:carousel',
      media: state.drafts.reduce(function (all, d) { return all.concat(d.media); }, []),
      caption: state.drafts.map(function (d) { return d.caption; }).filter(Boolean)[0] || '',
      title: '', ai: state.drafts.some(function (d) { return d.ai && d.caption; })
    };
    state.drafts = [merged];
    renderDrafts();
  });

  $('clearDrafts').addEventListener('click', function () {
    // While Add to set is uploading, this is its Cancel.
    if (state.uploading) { cancelUpload(); return; }
    if (!state.drafts.length) { clearDrafts(); return; }
    window.ADspaceConfirm.ask({
      title: 'Discard these files?',
      body: 'The ' + state.drafts.length + (state.drafts.length === 1 ? ' file' : ' files')
          + ' waiting to be added will be discarded.',
      go: 'Discard',
      tone: 'danger'
    }, clearDrafts);
  });

  var saveTimer = null;
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDrafts, 400);   // typing should not hit storage on every key
  }

  function clearDrafts() {
    state.drafts.forEach(function (d) { d.media.forEach(dropLocal); });
    state.drafts = [];
    try { localStorage.removeItem(draftKey()); } catch (e) {}
    renderDrafts();
    msg('setMsg', '');
    if (state.batch) paintSetHeader();
  }

  $('saveDrafts').addEventListener('click', function () {
    if (!state.drafts.length || state.uploading) return;
    msg('setMsg', '');
    /* A caption written with AI is declared read before it is kept
       (2026-10-10), once for every such caption in the set. */
    var ai = state.drafts.filter(function (d) { return d.ai && String(d.caption || '').trim(); }).length;
    var go = function () {
      uploadPending().then(function () { return addPosts(ai); }).catch(function (e) {
        msg('setMsg', (e && e.message) || 'Upload failed.', 'err');
      });
    };
    if (ai && window.ADspaceConfirm.ai) window.ADspaceConfirm.ai.declare(ai === 1 ? 'caption' : 'set of captions', 'Confirm and add', go);
    else go();
  });

  /* Every file is in storage by now, so the posts are written in one insert. */
  function addPosts(ai) {
    return db.from('posts').select('position').eq('batch_id', state.batch.id)
      .order('position', { ascending: false }).limit(1).then(function (r) {
        var next = (r.data && r.data.length ? r.data[0].position : -1) + 1;
        var rows = state.drafts.map(function (d, i) {
          var parts = d.placement.split(':');
          return {
            batch_id: state.batch.id,
            platform: parts[0], format: parts[1],
            handle: null,   // the client's per platform account name is used instead
            title: d.title || null,
            caption: d.caption || null,
            media: d.media,
            position: next + i
          };
        });
        db.from('posts').insert(rows).select('id, position').then(function (res) {
          if (res.error) { msg('setMsg', res.error.message, 'err'); return; }
          /* Each cover names its reel once both rows exist. */
          var idAt = {};
          (res.data || []).forEach(function (x) { idAt[x.position] = x.id; });
          var keyAt = {};
          state.drafts.forEach(function (d, i) { keyAt[d.key] = next + i; });
          var pairs = [];
          state.drafts.forEach(function (d, i) {
            if (isCoverDraft(d) && d.coverFor && idAt[next + i] && idAt[keyAt[d.coverFor]]) {
              pairs.push(db.from('posts').update({ cover_for: idAt[keyAt[d.coverFor]] }).eq('id', idAt[next + i]).select('id'));
            }
          });
          if (pairs.length) Promise.all(pairs).then(function (out) {
            var bad = out.filter(function (o) { return o.error || !o.data || !o.data.length; }).length;
            if (bad) msg('setMsg', bad + (bad === 1 ? ' cover was added without its video. Pair it' : ' covers were added without their videos. Pair them') + ' from the ⋯ menu.', 'warn');
            loadPosts();
          }).catch(function () {
            msg('setMsg', 'Covers were added without their videos. Pair them from the ⋯ menu.', 'warn');
            loadPosts();
          });
          logAction('post.added', state.client.name + ' — ' + (state.batch.title || ''),
            rows.length + (rows.length === 1 ? ' post' : ' posts') +
            (ai ? ' · ' + ai + (ai === 1 ? ' caption' : ' captions') + ' written with AI, read and confirmed' : ''));
          clearDrafts();
          if (window.ADspaceSheet.isOpen($('assetSheet'))) window.ADspaceSheet.close();
          msg('setMsg', rows.length + ' post' + (rows.length === 1 ? '' : 's') + ' added.', 'ok');
          loadPosts();
          loadBatches();
        });
      });
  }

  // ---- Saved posts --------------------------------------------------------
  /* Once a post is in the set it is shown as settled rather than as a form.
     Editing is deliberate, so a stray click cannot change what a client sees. */
  /* The strip, the covers line and the progress belong to the set they were
     counted for (the user, 2026-10-06: opening another client's set still
     showed the last one's counts, since a set with no posts never redrew
     them). They are cleared on a new set, and an answer for a set no longer
     open is thrown away. */
  function clearPostView() {
    state.postView = null;
    state.postPick = null;
    state.postShown = [];
    if ($('postBulk')) $('postBulk').hidden = true;
    $('postStages').hidden = true;
    $('postStages').innerHTML = '';
    $('pairNote').hidden = true;
    $('setProgressBlock').hidden = true;
  }
  function loadPosts(then) {
    if (!state.batch) return;
    var bid = state.batch.id;
    if (!state.postView || state.postView.batch !== bid) {
      clearPostView();
      $('postList').innerHTML = '';
      $('savedCount').textContent = '';
    }
    var here = function () { return state.batch && state.batch.id === bid; };
    db.from('posts').select('*').eq('batch_id', bid).order('position')
      .then(function (r) {
        if (!here()) return;
        var box = $('postList');
        box.innerHTML = '';
        /* A failed read used to print "Nothing added yet." over a set that
           was full, which is the one message that makes somebody add a post
           twice. */
        if (r.error) {
          $('savedCount').textContent = '';
          failLine(box, 'Posts', r.error.message, loadPosts);
          settleScroll();
          return;
        }
        var n = (r.data || []).length;
        state.setPostN = n;
        paintSetActs();
        $('savedCount').textContent = n
          ? n + ' post' + (n === 1 ? '' : 's')
          : 'No posts.';
        $('setProgressBlock').hidden = true;
        if (!n) { clearPostView(); settleScroll(); return; }

        var ids = r.data.map(function (p) { return p.id; });
        /* The decision on the round on show, what was asked of the round
           before it, and the rounds kept (POST REVISIONS, 2026-09-30). A
           database from before the rounds answers without them, and the page
           reads every decision as the first round's. */
        Promise.all([
          db.from('reviews').select('*').in('post_id', ids).order('created_at', { ascending: false }),
          db.from('post_versions').select('*').in('post_id', ids).order('round', { ascending: false })
        ]).then(function (both) {
            if (!here()) return;
            var rev = both[0], vers = both[1];
            var latest = {}, asked = {}, kept = {}, earlier = {};
            var byId = {};
            r.data.forEach(function (p) { byId[p.id] = p; });
            (rev.data || []).forEach(function (x) {
              var p = byId[x.post_id];
              /* A team approval taken back is kept but no longer stands. */
              if (!p || x.undone_at) return;
              var round = x.round || 1, now = p.round || 1;
              if (round === now && (!p.review_reset_at || x.created_at > p.review_reset_at)) {
                if (!latest[x.post_id]) latest[x.post_id] = x;
                /* A request on this round that an approval since replaced:
                   kept in sight, so the team knows what was asked. */
                else if (latest[x.post_id].decision === 'approved' && x.decision === 'changes' && !earlier[x.post_id]) earlier[x.post_id] = x;
              } else if (round === now - 1 && x.decision === 'changes' && !asked[x.post_id]) {
                asked[x.post_id] = x;
              }
            });
            (vers.error ? [] : vers.data || []).forEach(function (v) {
              (kept[v.post_id] = kept[v.post_id] || []).push(v);
            });
            state.postView = { batch: bid, posts: r.data, latest: latest, asked: asked, kept: kept, earlier: earlier };
            paintPostStages(true);
            paintProgress(r.data, latest, !rev.error);
            settleScroll();
            if (typeof then === 'function') then();
          });
      });
  }

  /* The set's posts by stage, as the view strip with each stage's count in
     its tab: a set of thirty mixed outcomes is a work list, not one long
     scroll (the user, 2026-09-30). Opens on Changes requested while there is
     any, else All; the choice is kept per set while the page is open. */
  var POST_STAGES = [['pending', 'Pending'], ['changes', 'Changes requested'], ['approved', 'Approved'], ['all', 'All']];
  /* A stage's count wears its chip's tone where it counts any. */
  var STAGE_TONE = { pending: 'is-warn', changes: 'is-err', approved: 'is-ok' };
  var postStageBy = {};
  function stageWord(s) {
    /* On a phone the longest stage takes its short word, so all four fit the
       column's width without scrolling (the user, 2026-09-30). */
    return s[0] === 'changes'
      ? '<span class="tab-long">' + s[1] + '</span><span class="tab-short">Changes</span>'
      : s[1];
  }
  /* A post is named by its place in the set (2026-10-14): thirty posts with
     no caption all read Instagram Feed, so a question named none of them. */
  function postName(p) {
    var list = (state.postView && state.postView.posts) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === p.id) return 'Post ' + (i + 1) + ' \u00b7 ' + MK.label(p);
    return MK.label(p);
  }
  function postStageOf(review) {
    return !review ? 'pending' : review.decision === 'approved' ? 'approved' : 'changes';
  }
  /* The set's videos, named by their place in it, for a cover to belong to.
     Named by what tells one video from the next: its title, else the first
     words of its caption, else its file, else its placement (the user,
     2026-10-03: thirty reels all read Instagram Reels). */
  function videosOf(posts) {
    var vn = 0, videos = [];
    (posts || []).forEach(function (p) {
      var m0 = (p.media || [])[0];
      if (p.platform !== 'cover' && (p.media || []).length === 1 && m0 && m0.type === 'video') {
        var said = String(p.title || '').trim() ||
          String(p.caption || '').split(/\n/)[0].trim() || String(m0.name || '').trim();
        if (said.length > 48) said = said.slice(0, 47).replace(/\s+\S*$/, '') + '…';
        vn++; videos.push({ id: p.id, n: vn, pos: p.position, media: m0, label: 'Video ' + vn + ' · ' + (said || MK.label(p)) });
      }
    });
    return videos;
  }

  function paintPostStages(fresh) {
    var v = state.postView, box = $('postList'), strip = $('postStages');
    if (!v || !state.batch || v.batch !== state.batch.id) return;
    var counts = { pending: 0, changes: 0, approved: 0, all: v.posts.length };
    v.posts.forEach(function (p) { counts[postStageOf(v.latest[p.id])]++; });
    var id = state.batch.id;
    var decided = counts.changes + counts.approved > 0;
    var pick = postStageBy[id];
    if (!pick || (pick !== 'all' && !counts[pick])) pick = counts.changes ? 'changes' : 'all';
    if (!decided && !state.batch.published) pick = 'all';
    postStageBy[id] = pick;
    /* A set nobody has decided on yet has one stage, so the strip would
       only restate the count. */
    strip.hidden = !decided;
    strip.innerHTML = POST_STAGES.map(function (s) {
      var on = s[0] === pick;
      return '<button class="tab' + (on ? ' is-on' : '') + '" type="button" role="tab" data-stage="' + s[0] + '"' +
        ' aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' + stageWord(s) +
        ' <span class="tab-n' + (counts[s[0]] && STAGE_TONE[s[0]] ? ' ' + STAGE_TONE[s[0]] : '') + '">' + counts[s[0]] + '</span></button>';
    }).join('');
    box.innerHTML = '';
    var videos = videosOf(v.posts);
    var isVideo = {}, coversOf = {}, holder = {};
    videos.forEach(function (x) { isVideo[x.id] = x; });
    /* A cover is paired while the video it names is still a video in this
       set; one whose video was deleted waits again, as it reads. */
    var paired = function (p) { return p.platform === 'cover' && p.cover_for && isVideo[p.cover_for]; };
    v.posts.forEach(function (p) { if (paired(p) && !holder[p.cover_for]) holder[p.cover_for] = p.id; });
    /* Covers waiting for a video say so on the page, with the way to pair
       them beside the count (the user, 2026-10-03: the ⋯ hid it). */
    var waiting = videos.length ? v.posts.filter(function (p) { return p.platform === 'cover' && !paired(p); }).length : 0;
    $('pairNote').hidden = !waiting;
    $('pairNoteText').textContent = waiting + (waiting === 1 ? ' cover has no video' : ' covers have no video');
    /* A video and the cover paired with it are one linked card: the video,
       then its cover attached under it in one frame, each still its own row
       with its own state, ⋯ and notes (the user, 2026-10-03: a line of text
       naming the video read as complicated). The pair shows while either
       half is in the chosen stage; the other half stays in sight, faded, so
       the two are never parted. */
    var shown = function (p) { return pick === 'all' || postStageOf(v.latest[p.id]) === pick; };
    var rowOf = function (p, inPair) {
      return savedRow(p, v.latest[p.id], { asked: v.asked[p.id], kept: v.kept[p.id] || [],
        earlier: (v.earlier || {})[p.id], videos: videos, inPair: inPair, holder: holder });
    };
    v.posts.forEach(function (p) { if (paired(p)) (coversOf[p.cover_for] = coversOf[p.cover_for] || []).push(p); });
    v.posts.forEach(function (p) {
      if (paired(p)) return;
      var covers = coversOf[p.id];
      if (!covers) { if (shown(p)) box.appendChild(rowOf(p, false)); return; }
      var halves = [p].concat(covers);
      if (!halves.some(shown)) return;
      var g = document.createElement('div');
      g.className = 'saved-pair';
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', isVideo[p.id].label + ' with its cover');
      halves.forEach(function (h) {
        var r = rowOf(h, true);
        if (!shown(h)) r.classList.add('is-aside');
        g.appendChild(r);
      });
      box.appendChild(g);
    });
    state.postShown = v.posts.filter(shown).map(function (p) { return p.id; });
    paintPostBulk();
    if (!box.children.length) UI.emptyLine(box, 'No posts.');
  }
  $('postStages').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.tab');
    if (!b || !state.batch) return;
    postStageBy[state.batch.id] = b.getAttribute('data-stage');
    paintPostStages();
  });
  $('postStages').addEventListener('keydown', function (e) {
    var tabs = Array.prototype.slice.call(this.querySelectorAll('.tab'));
    var i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    var to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    to = (to + tabs.length) % tabs.length;
    postStageBy[state.batch.id] = tabs[to].getAttribute('data-stage');
    paintPostStages();
    var again = this.querySelector('.tab[data-stage="' + postStageBy[state.batch.id] + '"]');
    if (again) again.focus();
  });

  /* Where the client's review of a published set stands, in the rail: how
     many are approved, and how many came back with changes. Drawn only once
     the set is published and the decisions could be read. */
  function paintProgress(posts, latest, read) {
    var block = $('setProgressBlock');
    if (!read || !state.batch || !state.batch.published) { block.hidden = true; return; }
    var n = posts.length, ok = 0, ch = 0;
    posts.forEach(function (p) {
      var d = latest[p.id];
      if (d && d.decision === 'approved') ok++;
      else if (d) ch++;
    });
    var pct = n ? Math.round(ok / n * 100) : 0;
    $('setProgress').innerHTML =
      '<p class="railpct"><b>' + ok + ' of ' + n + ' approved</b></p>' +
      '<span class="railbar"><span class="railbar-fill' + (pct >= 100 ? ' is-done' : '') + '" style="width:' + pct + '%"></span></span>' +
      (ch ? '<p class="setprog-note"><span class="tone is-danger">' + ch + (ch === 1 ? ' change requested' : ' changes requested') + '</span></p>' : '');
    block.hidden = false;
  }

  // The ⋯ this portal draws everywhere a row hides its rarer actions.
  var DOTS = window.ADspaceIcons.glyph('more');

  /* Its marks by name from the one set (js/icons.js). */
  var ICON = { pencil: 'pen', trash: 'trash', redo: 'rotate', copy: 'copy', tick: 'check', qr: 'qr', out: 'out' };

  /* The rail's own drawing for a section, for a list that mixes sections
     (the bell, search, Waiting for you), so a line says where it will take
     you in the shape the rail already taught (2026-10-08). Read from the
     rail itself: one copy of every glyph. My records lives in the account
     menu, Settings to its mark at the rail's foot (2026-10-28: its search
     group drew none), and the Creators List and My Work answer to their
     rail rows. */
  var GLYPH_OF = { ops: 'work', creators: 'campaigns' };
  function sectionGlyph(key) {
    var el = key === 'mine' ? document.querySelector('#myPerf svg')
      : key === 'settings' ? document.querySelector('#settingsOpen svg')
      : document.querySelector('.navitem[data-section="' + (GLYPH_OF[key] || key) + '"] svg');
    if (!el) return '';
    var g = el.cloneNode(true);
    g.removeAttribute('width'); g.removeAttribute('height');
    g.setAttribute('aria-hidden', 'true');
    return g.outerHTML;
  }

  /* A round mark with the action named for anyone who cannot see the shape. */
  function iconBtn(name, action, label, tone) {
    return '<button class="iconbtn' + (tone ? ' ' + tone : '') + '" data-a="' + action +
      '" type="button" title="' + label + '" aria-label="' + label + '">' +
      window.ADspaceIcons.glyph(ICON[name]) + '</button>';
  }

  /* THE BUSINESS FIGURES (2026-10-05): follow-up limits, SST, the term
     percentages and the report deadline are settings an admin changes from a
     day on (`app_settings_set`, today or later, so an issued letter keeps
     the figures of its day). One sheet for every group of them: From, then
     each figure as it stands today; only what changed is sent; the page
     reads the figures again and repaints. `spec`: { title, keys: [[key,
     label, kind]], msg (an element id), done }. Kinds: hours, days, pct
     (0 to 100), adj (-100 to 100), every (0 to 24 hours), ahead (0 to 30
     days) and week (0 to 168 hours), where 0 sends or asks none; fx (the
     ringgit to one Singapore dollar, four decimals) may stay unset. */
  var SET_BOUND = { hours: [1, 720, true], days: [1, 365, true], due: [1, 60, true], pct: [0, 100, false], adj: [-100, 100, false], usd: [0, 1000, false], allow: [0, 5, false],
    every: [0, 24, true], ahead: [0, 30, true], quote: [1, 90, true], week: [0, 168, true], keep: [6, 120, true], leave: [1, 60, true],
    rm: [0, 10000, false], share: [1, 100, false], share0: [0, 100, false], pay: [1, 90, true], fx: [0.5, 10, false, 4, true], away: [1, 30, true],
    month: [202308, 209912, true], chg: [1, 50, true], churn: [1, 100, true], recur: [1, 12, true], rtop: [1, 10, true], reply: [1, 10, true], cap: [0, 500, true], back: [0, 365, true], lateby: [0, 30, false, 1], idle: [0, 365, true], reveal: [10, 600, true], ktries: [3, 50, true], kmins: [5, 1440, true],
    clock: [0, 2345, true], lunch: [0, 180, true], weekend: [0, 2, true],
    caph: [1, 80, true], near: [50, 100, true], taskh: [0.5, 40, false, 1], hcrem: [0, 14, true], onoff: [0, 1, true],
    lat: [-90, 90, false, 6], lng: [-180, 180, false, 6], accm: [5, 500, true],
    /* The ranges app_settings_set holds (2026-11-25: months, orad and remh
       were missing, so their sheets refused nothing and threw at Save). */
    loand: [0, 60, true], months: [1, 24, true], keepc: [1, 36, true], actw: [1, 90, true], actr: [1, 36, true], actk: [12, 120, true], jobk: [1, 90, true], undos: [10, 300, true], orad: [20, 1000, true], remh: [1, 12, true], inv: [1, 14, true], vrem: [1, 6, true], vwrap: [15, 120, true], vclose: [5, 60, true], link: [7, 90, true],
    sback: [0, 30, true], adreq: [1, 100, true], reuse: [0, 120, true],
    /* Morning watch (2026-12-01): its time a jittered :11 or :41, its limits. */
    mclock: [511, 1141, true], wquiet: [3, 90, true], wref: [0, 10, true],
    /* Team email reminders (2026-12-05): the half hours of the morning, the
       urgent email's wait, the default as 2 nopush, 1 on, 0 off. */
    tclock: [600, 1100, true], urgh: [1, 168, true], tmdef: [0, 2, true],
    /* The database plan, as app_settings_set holds it (2026-12-07). */
    dbmb: [100, 1000000, true], dbal: [10, 100, true],
    /* Company assets, release 2 (2026-12-06): % by cause in whole figures,
       the dispute window, the deduction's months, the check's month and days. */
    pcti: [0, 100, true], dispw: [1, 30, true], dmon: [1, 24, true], chkm: [0, 12, true], chkd: [7, 90, true] };
  /* WORKING HOURS (2026-11-20, the user: "Give working hours a setting",
     "by default 10am to 7pm monday to friday, Saturday and sunday on
     demand"): a weekday's start and end as HHMM (1000, 1900), the lunch in
     minutes and the weekend as 0 Closed, 1 On demand, 2 the weekday's
     hours. The team's alone: the Welcome Kit reads them; the front door's
     Service hours never do. */
  function clockOfSetting(v) {
    v = Number(v);
    if (isNaN(v)) return '';
    var h = Math.floor(v / 100), m = v % 100;
    return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
  }
  function lunchOfSetting(v) {
    v = Number(v) || 0;
    if (!v) return 'None';
    var h = Math.floor(v / 60), m = v % 60;
    return [h ? h + (h === 1 ? ' hour' : ' hours') : '', m ? m + ' minutes' : ''].filter(Boolean).join(' ');
  }
  var WEEKEND_WORD = ['Closed', 'On demand', 'Weekday hours'];
  function weekendOfSetting(v) { return WEEKEND_WORD[Number(v)] || ''; }
  function clockChoices() {
    var out = [];
    for (var t = 600; t <= 2330; t += (t % 100 ? 70 : 30)) out.push([String(t), clockOfSetting(t)]);
    return out;
  }
  /* A choice that takes its row whole: the weekend's segment and the
     lunch under it, the week's two times side by side above them; the
     voice reminder, whose unit (days before Complete by) a half row cut. */
  var SET_WHOLE = { weekend: true, lunch: true, onoff: true, vrem: true };
  /* Morning watch's time: the half hours of the morning, each at a jittered
     minute (:11, :41) so the morning run never meets the hour's rush. */
  function watchChoices() {
    var out = [];
    for (var t = 511; t <= 1141; t += (t % 100 === 11 ? 30 : 70)) out.push([String(t), clockOfSetting(t)]);
    return out;
  }
  var SET_CHOICES = {
    month: monthChoices,
    clock: clockChoices,
    mclock: watchChoices,
    lunch: function () { return [0, 30, 45, 60, 90, 120].map(function (n) { return [String(n), lunchOfSetting(n)]; }); },
    weekend: function () { return WEEKEND_WORD.map(function (w, i) { return [String(i), w]; }); },
    onoff: function () { return [['1', 'On'], ['0', 'Off']]; },
    tclock: function () { var out = []; for (var t = 600; t <= 1100; t += (t % 100 ? 70 : 30)) out.push([String(t), clockOfSetting(t)]); return out; },
    tmdef: function () { return window.ADspaceWords.line.mailRemind.map(function (c) { return [String(TMDEF[c[0]]), c[1]]; }); }
  };
  /* A colleague's reminder choice as Settings stores its default. */
  var TMDEF = { nopush: 2, on: 1, off: 0 };
  function tmdefWord(v) {
    var hit = window.ADspaceWords.line.mailRemind.filter(function (c) { return TMDEF[c[0]] === Number(v); })[0];
    return hit ? hit[1] : '';
  }
  /* The hours in force on a day (`at`, today where none): the week's, the
     weekend's and the lunch in words, the Settings row's value line, and
     the Welcome Kit's lines as "Label: value" facts. */
  function workHours(at) {
    var MON = window.ADspaceMoney, get = function (k) { return MON && MON.setting ? MON.setting(k, at) : null; };
    var s = get('work_start'), e = get('work_end'), we = get('work_weekend'), l = get('work_lunch_min');
    if (s == null || e == null) return null;
    var week = clockOfSetting(s) + ' to ' + clockOfSetting(e);
    var end = Number(we) === 2 ? week : Number(we) === 0 ? 'Closed' : 'On demand';
    var lunch = Number(l) ? lunchOfSetting(l) : '';
    return { week: week, weekend: end, lunch: lunch,
      row: ['Mon to Fri ' + week, 'Sat and Sun ' + (Number(we) === 2 ? week : end.toLowerCase()), lunch ? 'Lunch ' + lunch : '']
        .filter(Boolean).map(function (x) { return x.replace(/ /g, '\u00a0'); }).join(' · '),
      lines: ['Monday to Friday: ' + week, 'Saturday and Sunday: ' + end].concat(lunch ? ['Lunch: ' + lunch] : []) };
  }
  /* A month held as YYYYMM (Analytics counts from), in words: Sept 2026. */
  function monthOfSetting(v) {
    v = Number(v);
    return v ? ADspaceClock.month(Math.floor(v / 100) + '-' + String(v % 100).padStart(2, '0') + '-01') : '';
  }
  /* The months a YYYYMM setting offers: the agency's registration to now. */
  function monthChoices() {
    var out = [], k = ADspaceClock.today().slice(0, 7);
    while (k >= '2023-08') { out.push([k.replace('-', ''), monthOfSetting(k.replace('-', ''))]); k = ADspaceClock.addMonths(k, -1); }
    return out;
  }
  /* Tax and terms, one list for the Services bar and the Settings page:
     eight figures read as three sections (2026-10-14, audit SET-4). The
     details form's days are the Settings page's Clients group (SET-9). */
  var TAX_KEYS = [['sst_pct', AGENCY.tax_label, 'pct', 'Tax and validity'],
    ['quote_valid_days', 'Quotation valid for', 'quote', 'Tax and validity'],
    /* A term takes the longest commitment it has reached (the user,
       2026-11-17): under 3 months, then 3, 6, 12, 18 and 24 months. */
    /* Each term reads its range (the Settings review, 2026-11-26). */
    ['term_1_3', 'Under 3 months', 'adj', 'Terms under a year'], ['term_4_5', '3 to 5 months', 'adj', 'Terms under a year'],
    ['term_6_11', '6 to 11 months', 'adj', 'Terms under a year'],
    ['term_12_23', '12 to 17 months', 'adj', 'Terms of a year or more'], ['term_18_23', '18 to 23 months', 'adj', 'Terms of a year or more'],
    ['term_24', '24 months', 'adj', 'Terms of a year or more'],
    /* A Singapore client's quotation is priced in S$ at this rate (2026-10-15). */
    ['fx_sgd', AGENCY.currency_sign + ' per S$1', 'fx', 'Singapore'],
    /* A website prospect ready to proceed is contacted within these working
       days (2026-10-26). */
    ['quote_reply_days', 'Contact a prospect ready to proceed within', 'reply', 'Quotation portal'],
    /* Details asked of a website prospect: their reply window, then the
       days after it before the request closes as Not quoted (2026-11-27). */
    ['quote_details_days', 'Details reply within', 'reply', 'Quotation portal'],
    ['quote_details_close_days', 'Close after Reply by', 'due', 'Quotation portal'],
    /* How ad spend works (2026-11-27): when the next month's prepaid budget
       is requested, and the fee on a budget billed on the quotation's
       payment terms; /quote/ and the PDF print both. */
    ['ad_prepay_pct', 'Next month\'s budget requested at', 'adreq', 'Advertising budget'],
    ['ad_credit_fee_pct', 'Agency Credit Term Fee', 'pct', 'Advertising budget']];
  /* Every sheet of Business settings, one list (2026-10-22, SET2-4): the
     Settings page's rows and every other door to the same figures (My
     Work's ⋯ Due dates, the Services bar's Tax and terms) read it, so a
     sheet asks and says the same from wherever it is opened. A key is
     [key, label, bound, section, its name in a line, its value in a line].
     More than five read as sections (audit SET-4, 2026-10-14). A figure
     changed from a later day is said on its row in these words (SET-1). */
  function setPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function setSigned(n) { return (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n) + '%'; }
  function per(u) { return function (v) { return setPlural(v, u, u + 's'); }; }
  function pctOf(v) { return v + '%'; }
  var SET_TAX_WORD = { sst_pct: [AGENCY.tax_label, pctOf], quote_valid_days: ['Quotation valid', per('day')], quote_reply_days: ['Contact within', per('working day')],
    quote_details_days: ['Details reply within', per('working day')], quote_details_close_days: ['Close after Reply by', per('day')],
    term_1_3: ['Under 3 months', setSigned], term_4_5: ['3 to 5 months', setSigned], term_6_11: ['6 to 11 months', setSigned],
    term_12_23: ['12 to 17 months', setSigned], term_18_23: ['18 to 23 months', setSigned], term_24: ['24 months', setSigned],
    fx_sgd: ['S$1', function (v) { return AGENCY.currency_sign + ' ' + v; }],
    ad_prepay_pct: ['Next month\'s budget requested at', function (v) { return v + '% spent'; }], ad_credit_fee_pct: ['Agency Credit Term Fee', pctOf] };
  /* A figure's field as the sheet asks it (2026-11-25, the user: units and
     ranges in the labels wrapped and broke the columns): the label a noun
     alone (its key's own, one copy), the unit inside the box (`unit`, or a
     currency `pre`), the range said by the refusal (SET_BOUND), and what 0
     does as one line under the field (`zero`). */
  var SET_FIELD = {
    sst_pct: [null, '', '%'], quote_valid_days: [null, '', 'days'],
    /* Under the section's heading (Terms under a year), a term's length
       alone, so three stand across on a phone. */
    term_1_3: [null, '', '%'], term_4_5: [null, '', '%'], term_6_11: [null, '', '%'],
    term_12_23: [null, '', '%'], term_18_23: [null, '', '%'], term_24: [null, '', '%'],
    quote_reply_days: [null, '', 'working days'],
    ad_prepay_pct: [null, '', '% spent'], ad_credit_fee_pct: [null, '', '%'],
    quote_details_days: [null, '', 'working days'], quote_details_close_days: [null, '', 'days'],
    details_form_days: [null, '', 'days'],
    feedback_quiet_months: [null, '', 'months'], feedback_reuse_minutes: [null, '', 'minutes', '0 turns this off.'],
    lead_followup_hours: [null, '', 'hours'], proposal_followup_days: [null, '', 'days'],
    vic_lead_followup_hours: [null, '', 'hours'], vic_proposal_followup_days: [null, '', 'days'],
    report_due_days: [null, '', 'days'],
    revision_due_days: [null, '', 'working days'],
    approval_reminder_days: [null, '', 'days'],
    task_past_days: [null, '', 'days back', '0 allows none.'],
    stage_back_days: [null, '', 'days back', '0 allows none.'],
    priority_urgent_hours: [null, '', 'hours'], priority_high_hours: [null, '', 'hours'], priority_medium_hours: [null, '', 'hours'],
    task_remind_hours: [null, '', 'hours', '0 turns this off.'],
    team_mail_urgent_hours: [null, '', 'hours'],
    watch_quiet_days: [null, '', 'days'], watch_wait_days: [null, '', 'days'], watch_refresh_day: [null, '', 'per day', '0 turns Refresh off.'],
    watch_client_wait_before_post_days: [null, '', 'working days before the post date'],
    task_start_days: [null, '', 'days before the due date', '0 turns this off.'],
    ai_price_in: [null, 'US$'], ai_price_out: [null, 'US$'], ai_price_search: [null, 'US$'], ai_price_image: [null, 'US$'],
    plan_db_mb: [null, '', 'MB'], plan_db_alert_pct: [null, '', '%'],
    /* The home currency, the profile's (2026-12-07). */
    asset_deduct_max: [null, AGENCY.currency_sign],
    reach_allowance_pct: [null, '', '%'],
    bench_cpr_low: [null, AGENCY.currency_sign], bench_cpr_mid: [null, AGENCY.currency_sign], bench_cpr_high: [null, AGENCY.currency_sign], bench_cpr_top: [null, AGENCY.currency_sign],
    bench_msg_min: [null, AGENCY.currency_sign], bench_msg_target: [null, AGENCY.currency_sign], bench_msg_max: [null, AGENCY.currency_sign],
    bench_form_min: [null, AGENCY.currency_sign], bench_form_target: [null, AGENCY.currency_sign], bench_form_max: [null, AGENCY.currency_sign],
    bench_cpm_min: [null, AGENCY.currency_sign], bench_cpm_max: [null, AGENCY.currency_sign],
    bench_cpl_rise: [null, '', '%'], bench_reels_share: [null, '', '%'],
    bench_ad_spend_pct: [null, '', '%'], bench_adset_daily: [null, AGENCY.currency_sign],
    abroad_days: [null, '', 'days'], abroad_remind_hours: [null, '', 'hours', '0 turns this off.'],
    outstation_office_lat: [null, '', '', '', 'decimal'], outstation_office_lng: [null, '', '', '', 'decimal'],
    outstation_office_radius_m: [null, '', 'm'],
    outstation_accuracy_m: [null, '', 'm'], outstation_keep_months: [null, '', 'months'],
    outstation_remind_hours: [null, '', 'hours without activity'],
    session_idle_days: [null, '', 'days unused', '0 turns this off.'],
    reveal_seconds: [null, '', 'seconds'],
    key_tries_max: [null, '', 'attempts'], key_tries_minutes: [null, '', 'minutes'],
    leave_notice_days: [null, '', 'days ahead'],
    hiring_invite_days: [null, '', 'days apart'], hiring_reply_days: [null, '', 'days'],
    hiring_decision_days: [null, '', 'working days'], hiring_link_days: [null, '', 'days'], voice_complete_days: [null, '', 'days'],
    voice_remind_days: [null, '', 'days before Complete by'],
    voice_wrap_s: [null, '', 'seconds left'], voice_close_s: [null, '', 'seconds left'],
    hiring_pool_months: [null, '', 'months'], hiring_keep_months: [null, '', 'months'],
    health_cap_default: [null, '', 'hours'], health_near_pct: [null, '', '%'],
    health_task_hours: [null, '', 'hours', '', 'decimal'],
    health_remind_days: [null, '', 'days', '0 turns this off.'],
    health_keep_months: [null, '', 'months'], health_leaver_months: [null, '', 'months'],
    activity_window_days: [null, '', 'days'], activity_routine_months: [null, '', 'months'], activity_keep_months: [null, '', 'months'], jobs_keep_days: [null, '', 'days'],
    send_undo_seconds: [null, '', 'seconds'],
    creator_pay_days_myr: [null, '', 'working days'], creator_pay_days_other: [null, '', 'working days'],
    timely_pct: [null, '', '%'], timely_late_days: [null, '', 'days', '', 'decimal'],
    wa_repeat_hours: [null, '', 'hours', '0 turns this off.'],
    quote_wa_day: [null, '', '', '0 turns this off.'],
    analytics_change_pct: [null, '', '%'], analytics_churn_pct: [null, '', '%'],
    cash_recurring_months: [null, '', 'months in a row'], cash_risk_days: [null, '', 'days'], cash_risk_late_pct: [null, '', '%'], cash_risk_top: [null, '', 'payers'],
    fx_sgd: [null, '', '', '', 'decimal']
  };
  function setLabel(k) { return k[1]; }
  /* A figure named out of its sheet: a short label (Low, Tier 1 from) with
     its section (Messaging cost per result, Low). */
  function setName(k) { return k[3] && k[1].length <= 14 ? k[3] + ', ' + k[1] : k[1]; }
  function setValue(k, v) { var u = setUnit(k); return (u.pre ? u.pre + ' ' : '') + v + (u.unit === '%' ? '%' : u.unit ? ' ' + u.unit : ''); }
  function setUnit(k) { var f = SET_FIELD[k[0]] || []; return { pre: f[1] || '', unit: f[2] || '', zero: f[3] || '', mode: f[4] || '' }; }
  /* A range in the reader's words: 1,000 for 1000, the unit after it. */
  function setRange(k) {
    var b = SET_BOUND[k[2]] || [], u = setUnit(k), num = function (n) { return Number(n).toLocaleString('en-GB'); };
    return (u.pre ? u.pre + ' ' : '') + num(b[0]) + ' to ' + (u.pre ? u.pre + ' ' : '') + num(b[1]) + (u.unit === '%' ? '%' : u.unit ? ' ' + u.unit : '');
  }
  var SETTING_SHEETS = {
    details: { title: 'Details forms', keys: [['details_form_days', 'Link open for', 'quote', '', 'Open', per('day')]] },
    /* Client feedback (2026-11-24): how long since a client was last asked before the Dashboard counts it. */
    feedback: { title: 'Client feedback', keys: [['feedback_quiet_months', 'Ask for feedback every', 'months', '', 'Not asked within', per('month')],
      /* An email soon after a WhatsApp copy, by the same colleague to the
         same contact, sends that request (2026-11-30). */
      ['feedback_reuse_minutes', 'Same feedback request by email within', 'reuse', '', 'Same feedback request by email within', per('minute')]] },
    followup: { title: 'Follow-up limits', keys: [['lead_followup_hours', 'Lead follow-up limit', 'hours', 'Every client', 'Lead', per('hour')],
      ['proposal_followup_days', 'Proposal follow-up limit', 'days', 'Every client', 'Proposal', per('day')],
      /* A VIC's own, shorter (2026-10-15). */
      ['vic_lead_followup_hours', 'VIC lead follow-up limit', 'hours', 'VIC clients', 'VIC lead', per('hour')],
      ['vic_proposal_followup_days', 'VIC proposal follow-up limit', 'days', 'VIC clients', 'VIC proposal', per('day')]] },
    /* One line on the terms, under the last, its row's width (the Settings review,
       2026-11-26). */
    tax: { title: 'Tax and terms', keys: TAX_KEYS.map(function (k) { return k.concat(SET_TAX_WORD[k[0]]); }),
      notes: { term_24: 'A positive figure adds to the price. A negative figure is a discount.' } },
    /* Deadlines (the Settings review R1, QR 2026-12-09): the due dates
       and the priority deadlines, one sheet, each part under its heading. */
    due: { title: 'Deadlines', keys: [['report_due_days', 'Report due', 'due', 'Due dates', 'Report', per('day')],
      ['revision_due_days', 'Client revision due', 'due', 'Due dates', 'Revision', per('working day')],
      ['approval_reminder_days', 'Approval reminder after', 'due', 'Due dates', 'Approval reminder', per('day')],
      /* How far back a new task's dates may go (2026-11-10). */
      ['task_past_days', 'Past dates on new tasks', 'back', 'Due dates', 'Past dates', per('day')],
      /* How far back a stage move may be dated (2026-11-19). */
      ['stage_back_days', 'Past dates on stage moves', 'sback', 'Due dates', 'Past dates on stage moves', per('day')],
      ['priority_urgent_hours', 'Urgent', 'hours', 'Priority deadlines', 'Urgent', per('hour')],
      ['priority_high_hours', 'High', 'hours', 'Priority deadlines', 'High', per('hour')],
      ['priority_medium_hours', 'Medium', 'hours', 'Priority deadlines', 'Medium', per('hour')]] },
    /* Morning watch (2026-12-01): the Dashboard's Needs you today, found
       each working morning at its time; a client with no contact and a
       content set waiting on the client join it after their days. */
    watch: { title: 'Morning watch', keys: [['watch_on', 'Morning watch', 'onoff', '', 'Morning watch', function (v) { return Number(v) ? 'on' : 'off'; }],
      ['watch_at', 'Time on working days', 'mclock', '', 'At', clockOfSetting],
      ['watch_quiet_days', 'Client with no contact after', 'wquiet', '', 'Client with no contact after', per('day')],
      ['watch_wait_days', 'Content set waiting on the client after', 'away', '', 'Content set waiting after', per('day')],
      ['watch_refresh_day', 'Refreshes per colleague per day', 'wref', '', 'Refreshes', function (v) { return v + ' per day'; }],
      /* A post still with the client this close to its day is urgent for
         its person in charge (QR, 2026-12-09). */
      ['watch_client_wait_before_post_days', 'Post waiting on the client', 'wref', '', 'Post waiting on the client', function (v) { return setPlural(v, 'working day', 'working days') + ' before the post date'; }]] },
    /* Shared equipment loans (COMPANY ASSETS 1B, 2026-12-05): a loan out
       longer than this tells the colleague and HR; 0 tells no one. */
    /* Loans and yearly check (the Settings review R2): the shared
       equipment's two timings, one sheet. */
    astloans: { title: 'Loans and yearly check', keys: [['asset_loan_days', 'Overdue after', 'loand', 'Loans', 'Overdue after', per('day')],
      ['asset_check_month', 'Opens in month', 'chkm', 'Yearly check', 'Opens in month', function (v) { return Number(v) ? window.ADspaceClock.LONG[Number(v) - 1] : 'never'; }],
      ['asset_check_days', 'Days to answer', 'chkd', 'Yearly check', 'Days to answer', per('day')]],
      notes: { asset_loan_days: '0 turns this off.', asset_check_month: '0 turns this off.' } },
    /* Damage and loss (COMPANY ASSETS 2, 2026-12-06): what the colleague
       pays by cause, capped at the current value; who decides; the dispute
       window; the salary deduction's limits; the yearly check. */
    /* Charges and deductions (the Settings review R1): what the colleague
       pays by cause, the dispute window and the salary deduction's limits,
       one sheet. */
    astpay: { title: 'Damage and loss', keys: [['asset_pay_wear', 'Fair wear', 'pcti', 'Colleague pays, by cause', 'Fair wear', pctOf],
      ['asset_pay_accident', 'Accident', 'pcti', 'Colleague pays, by cause', 'Accident', pctOf],
      ['asset_pay_negligence', 'Negligence', 'pcti', 'Colleague pays, by cause', 'Negligence', pctOf],
      ['asset_pay_loss', 'Loss', 'pcti', 'Colleague pays, by cause', 'Loss', pctOf],
      ['asset_dispute_days', 'From the decision', 'dispw', 'Dispute window', 'Dispute window', per('day')],
      ['asset_deduct_months', 'Maximum months', 'dmon', 'Salary deduction', 'Maximum months', per('month')],
      ['asset_deduct_max', 'Maximum per month', 'rm', 'Salary deduction', 'Maximum per month', function (v) { return AGENCY.currency_sign + ' ' + v; }]],
      notes: { asset_pay_loss: 'Percentage of the cost, up to the current value.',
        asset_deduct_max: 'Never above half of monthly wages with every other deduction (Employment Act 1955). That limit cannot be raised.' } },
    nudge: { title: 'Reminders', keys: [['task_remind_hours', 'Reminder every', 'every', 'Tasks', 'Every', per('hour')],
      ['task_start_days', 'Reminder for tasks not started', 'ahead', 'Tasks', 'Not started', per('day')],
      ['team_mail_on', 'Team email reminders', 'onoff', 'Team email', 'Team email reminders', function (v) { return Number(v) ? 'on' : 'off'; }],
      ['team_mail_at', 'Time on working days', 'tclock', 'Team email', 'At', clockOfSetting],
      ['team_mail_urgent_hours', 'Urgent email after', 'urgh', 'Team email', 'Urgent email after', per('hour')],
      ['team_mail_default', 'Default for each colleague', 'tmdef', 'Team email', 'Default', tmdefWord]] },
    prices: { title: 'AI prices', keys: [['ai_price_in', 'Input price per million tokens', 'usd', '', 'Input tokens', function (v) { return 'US$ ' + v + ' per million'; }],
      ['ai_price_out', 'Output price per million tokens', 'usd', '', 'Output tokens', function (v) { return 'US$ ' + v + ' per million'; }],
      ['ai_price_search', 'Price per 1,000 web searches', 'usd', '', 'Web searches', function (v) { return 'US$ ' + v + ' per 1,000'; }],
      /* A scene picture's price, read by AI usage (Saved settings = every display, 2026-12-07). */
      ['ai_price_image', 'Price per scene picture', 'usd', '', 'Scene pictures', function (v) { return 'US$ ' + v + ' per picture'; }]] },
    /* The database plan Usage measures against (2026-12-07: shown, never editable). */
    dbplan: { title: 'Database plan', keys: [['plan_db_mb', 'Size', 'dbmb', '', 'Database plan', function (v) { return v + ' MB'; }],
      ['plan_db_alert_pct', 'Alert at', 'dbal', '', 'Alert at', pctOf]] },
    /* The Meta Malaysia benchmarks the Brand analysis weighs a budget
       against (2026-10-15, the client analysis playbook). */
    /* The reach allowance the report audit reads with the benchmarks
       (the Settings review R1): its own heading in the one sheet. */
    bench: { title: 'Ad benchmarks', keys: [
      ['reach_allowance_pct', 'Allowed difference from Meta\'s reach', 'allow', 'Reach', 'Reach within', pctOf],
      ['bench_cpr_low', 'Tier 1 from', 'rm', 'Property cost per result', 'Tier 1 from ' + AGENCY.currency_sign, String],
      ['bench_cpr_mid', 'Tier 2 from', 'rm', 'Property cost per result', 'Tier 2 from ' + AGENCY.currency_sign, String],
      ['bench_cpr_high', 'Tier 3 from', 'rm', 'Property cost per result', 'Tier 3 from ' + AGENCY.currency_sign, String],
      ['bench_cpr_top', 'Tier 3 up to', 'rm', 'Property cost per result', 'Tier 3 up to ' + AGENCY.currency_sign, String],
      ['bench_msg_min', 'Low', 'rm', 'Messaging cost per result', 'Messaging low ' + AGENCY.currency_sign, String],
      ['bench_msg_target', 'Target', 'rm', 'Messaging cost per result', 'Messaging target ' + AGENCY.currency_sign, String],
      ['bench_msg_max', 'High', 'rm', 'Messaging cost per result', 'Messaging high ' + AGENCY.currency_sign, String],
      ['bench_form_min', 'Low', 'rm', 'Lead form cost per result', 'Lead form low ' + AGENCY.currency_sign, String],
      ['bench_form_target', 'Target', 'rm', 'Lead form cost per result', 'Lead form target ' + AGENCY.currency_sign, String],
      ['bench_form_max', 'High', 'rm', 'Lead form cost per result', 'Lead form high ' + AGENCY.currency_sign, String],
      ['bench_cpm_min', 'Cost per 1,000 impressions, low', 'rm', 'Market', 'Impressions low ' + AGENCY.currency_sign, String],
      ['bench_cpm_max', 'Cost per 1,000 impressions, high', 'rm', 'Market', 'Impressions high ' + AGENCY.currency_sign, String],
      ['bench_cpl_rise', 'Yearly rise in cost per lead', 'adj', 'Market', 'Cost per lead rise', pctOf],
      ['bench_reels_share', 'Reels share of impressions', 'share0', 'Market', 'Reels share', pctOf],
      ['bench_ad_spend_pct', 'Ad spend share of the budget', 'share', 'Budget rules', 'Ad spend', pctOf],
      ['bench_adset_daily', 'Minimum daily budget per ad set', 'rm', 'Budget rules', 'Ad set daily ' + AGENCY.currency_sign, String]] },
    /* How long health data is kept (2026-10-18, Team audit 12): PDPA 2010. */
    /* The longest an overseas approval runs, and how often a waiting request
       reminds the admins (2026-10-24). */
    /* A colleague's sign-in unused this long is signed out each night
       (2026-11-20, `team_sessions_idle_end`). */
    /* OUTSTATION RECORD (2026-11-23): the office every trip starts and
       ends at, the worst location a trip accepts and how long a trip is kept. */
    outstation: { title: 'Outstation', keys: [['outstation_office_lat', 'Latitude', 'lat', 'Office pin', 'Office latitude', String],
      ['outstation_office_lng', 'Longitude', 'lng', 'Office pin', 'Office longitude', String],
      /* OUTSTATION CHECK-OUT AT THE OFFICE (2026-11-25): the radius with
         the pin it draws round, one section (it stood under a second Office
         pin heading). */
      ['outstation_office_radius_m', 'Office radius', 'orad', 'Office pin', 'Office radius', function (v) { return v + ' m'; }],
      ['outstation_accuracy_m', 'Location accuracy', 'accm', 'Trips', 'Location within', function (v) { return v + ' m'; }],
      ['outstation_remind_hours', 'Reminder for open trips', 'remh', 'Trips', 'Reminder every', function (v) { return setPlural(v, 'hour', 'hours'); }]],
      /* The office pin from where the colleague stands (the Settings
         review, 2026-11-26): a quiet button under the longitude. */
      acts: { outstation_office_lng: ['Use this device\'s location', function (get, say, btn) {
        if (!navigator.geolocation) { say('This device cannot share its location.', 'err'); return; }
        btn.disabled = true; say('Finding this device\'s location…');
        navigator.geolocation.getCurrentPosition(function (p) {
          btn.disabled = false;
          var put = function (name, v) { var x = get(name); x.value = String(Math.round(v * 1e6) / 1e6); x.dispatchEvent(new Event('input', { bubbles: true })); };
          put('outstation_office_lat', p.coords.latitude); put('outstation_office_lng', p.coords.longitude);
          say('Filled from this device, accurate to ' + Math.round(p.coords.accuracy) + ' m. Save to keep it.', 'ok');
        }, function () { btn.disabled = false; say('The location could not be read. Allow location for this site and try again.', 'err'); },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      }] } },
    leavenotice: { title: 'Leave notice', keys: [['leave_notice_days', 'Apply for leave at least', 'leave', '', 'Leave notice', function (v) { return setPlural(v, 'day', 'days') + ' ahead'; }]] },
    /* Sign-in and devices (the Settings review R1): how long an unused
       sign-in lasts, and the longest an overseas approval runs and how
       often a waiting request reminds the admins (2026-10-24). */
    idle: { title: 'Sign-in and devices', keys: [['session_idle_days', 'Signed out after', 'idle', 'Signed-in devices', 'After', function (v) { return setPlural(v, 'day', 'days') + ' unused'; }],
      ['abroad_days', 'Longest approval period', 'away', 'Overseas approval', 'Up to', per('day')],
      ['abroad_remind_hours', 'Reminder every', 'every', 'Overseas approval', 'Reminder every', per('hour')],
      /* A connection that opens links or types codes matching nothing (KEY
         TRIES, 2026-12-10). */
      ['key_tries_max', 'Locked after', 'ktries', 'Invalid links and codes', 'Locked after', function (v) { return setPlural(v, 'attempt', 'attempts'); }],
      ['key_tries_minutes', 'Locked for', 'kmins', 'Invalid links and codes', 'Locked for', per('minute')]] },
    /* Hidden personal details (2026-11-25): how long a value shown on an
       employee record stays shown (js/personnel.js). */
    reveal: { title: 'Hidden personal details', keys: [['reveal_seconds', 'Hidden again after', 'reveal', '', 'Hidden again after', function (v) { return setPlural(v, 'second', 'seconds'); }]] },
    hiring: { title: 'Time limits', keys: [['hiring_invite_days', 'Interview times at most', 'inv', '', 'Interview times within', per('day')],
      ['hiring_reply_days', 'Interview reply time', 'inv', '', 'Interview reply time', per('day')],
      ['hiring_decision_days', 'Decision due after the interview', 'away', '', 'Decision time', per('working day')],
      ['hiring_link_days', 'Candidate link open', 'link', '', 'Candidate link open', per('day')]] },
    /* Voice screening's timings, on its one card (the Settings train,
       2026-12-06, item 12), out of Hiring's Time limits. */
    voicetime: { title: 'Voice screening timings', keys: [['voice_complete_days', 'Complete within', 'away', '', 'Complete within', per('day')],
      ['voice_remind_days', 'Reminder', 'vrem', '', 'Reminder', function (v) { return setPlural(v, 'day', 'days') + ' before'; }],
      ['voice_wrap_s', 'Call wrap-up starts at', 'vwrap', '', 'Call wrap-up starts at', function (v) { return setPlural(v, 'second', 'seconds') + ' left'; }],
      ['voice_close_s', 'Call ends at', 'vclose', '', 'Call ends at', function (v) { return setPlural(v, 'second', 'seconds') + ' left'; }]],
      /* A call closes after it wraps up (2026-12-01-voice-wrap-up.sql). */
      check: function (v) { return Number(v.voice_close_s) < Number(v.voice_wrap_s) ? '' : 'Enter fewer seconds for Call ends at than for Call wrap-up starts at.'; } },
    /* When a colleague is asked to check in (the Health redesign,
       2026-11-22): weekly while their planned work this week is near
       their weekly capacity, else monthly. */
    healthcheck: { title: 'Health check-ins', keys: [['health_cap_default', 'Default weekly capacity', 'caph', '', 'Default capacity', per('hour')],
      ['health_near_pct', 'Near capacity', 'near', '', 'Near capacity', pctOf],
      ['health_task_hours', 'Default hours per task', 'taskh', '', 'Per task', per('hour')],
      ['health_remind_days', 'Check-in reminder after', 'hcrem', '', 'Reminder', per('day')],
      ['health_alert', 'Heavy workload notice', 'onoff', '', 'Heavy workload notice', function (v) { return Number(v) ? 'on' : 'off'; }]] },
    /* The Activity record's lists and how long it keeps a routine entry and
       an important one, and the automatic runs' history (ACTIVITY KEPT BY
       KIND, 2026-11-28). */
    /* Data kept (the Settings review R2, QR 2026-12-09; PDPA 2010): every
       retention period one sheet, each part under its heading: the
       Activity record's, health data's (2026-10-18), candidates' and
       trips'. */
    actkeep: { title: 'Data retention', keys: [['activity_window_days', 'Activity lists show the last', 'actw', 'Activity', 'Lists show', per('day')],
      ['activity_routine_months', 'Routine activity kept for', 'actr', 'Activity', 'Routine activity', per('month')],
      ['activity_keep_months', 'Important activity kept for', 'actk', 'Activity', 'Important activity', per('month')],
      ['jobs_keep_days', 'Automatic run history kept for', 'jobk', 'Activity', 'Automatic runs', per('day')],
      ['health_keep_months', 'Check-ins kept for', 'keep', 'Health', 'Check-ins', per('month')],
      ['health_leaver_months', 'Leavers\' health data kept for', 'leave', 'Health', 'Leavers', per('month')],
      ['hiring_pool_months', 'Talent pool kept for', 'months', 'Candidates', 'Talent pool kept', per('month')],
      ['hiring_keep_months', 'Closed candidates kept for', 'keepc', 'Candidates', 'Closed candidates kept', per('month')],
      ['outstation_keep_months', 'Trips kept for', 'keep', 'Trips', 'Trips kept', per('month')]],
      notes: { activity_routine_months: 'Saves, stage moves, messages sent, links opened and other everyday steps.',
        activity_keep_months: 'Everything else, including money, documents, deletions, access, Settings and client decisions.' } },
    /* How long an email a colleague's act queued waits for Undo
       (2026-11-28; a decision's email to a candidate first). */
    sendundo: { title: 'Undo before sending', keys: [['send_undo_seconds', 'Undo before sending', 'undos', '', 'Undo', per('second')]] },
    /* When a creator is paid after their post (2026-11-09, Creator R3). */
    creatorpay: { title: 'Creator payments', keys: [['creator_pay_days_myr', 'Payment time in ' + AGENCY.currency, 'pay', '', AGENCY.currency, per('working day')],
      ['creator_pay_days_other', 'Payment time in other currencies', 'pay', '', 'Other currencies', per('working day')]] },
    /* Delivery against the due date (2026-11-18): the Dashboard's and
       Analytics' targets for work on time or early and its lateness. */
    timely: { title: 'Delivery targets', keys: [['timely_pct', 'On time or early, at least', 'share', '', 'On time', pctOf],
      ['timely_late_days', 'Average lateness at most', 'lateby', '', 'Average lateness', per('day')]] },
    resend: { title: 'Repeat messages', keys: [['wa_repeat_hours', 'Ask before sending again within', 'week', '', 'Asks again within', per('hour')]] },
    /* The quotation website's WhatsApp a day (2026-10-29, the audit's
       finding 3): past it the quotation is made, the message not sent. */
    quotewa: { title: 'Quotation portal on WhatsApp', keys: [['quote_wa_day', 'WhatsApp messages per day', 'cap', '', 'On WhatsApp', per('quotation')]] },
    /* Before this month the portal held clients typed in later, never the
       leads that came to nothing (2026-10-25). */
    /* When a figure reads better or worse, and when churn is an alert
       (2026-10-25). */
    /* Working hours (2026-11-20): the week's, the weekend's and the lunch,
       read by the Welcome Kit at the colleague's first day. */
    hours: { title: 'Working hours', keys: [['work_start', 'Monday to Friday, start', 'clock', '', 'Start', clockOfSetting],
      ['work_end', 'Monday to Friday, end', 'clock', '', 'End', clockOfSetting],
      ['work_weekend', 'Saturday and Sunday', 'weekend', '', 'Saturday and Sunday', function (v) { return weekendOfSetting(v).toLowerCase(); }],
      ['work_lunch_min', 'Lunch', 'lunch', '', 'Lunch', lunchOfSetting]],
      check: function (v) { return Number(v.work_end) > Number(v.work_start) ? '' : 'Choose an end time after the start time.'; } },
    analytics: { title: 'Analytics', keys: [['analytics_from', 'Count leads and clients from', 'month', '', 'Counts from', monthOfSetting],
      ['analytics_change_pct', 'Minimum change to report', 'chg', '', 'Change counted from', pctOf],
      ['analytics_churn_pct', 'Quarterly churn alert', 'churn', '', 'Churn alert', pctOf],
      ['cash_recurring_months', 'Cash flow: recurring after', 'recur', '', 'Recurring after', function (v) { return v + ' months in a row'; }],
      ['cash_risk_days', 'Cash flow: high risk from average days late', 'days', '', 'High risk from', function (v) { return v + ' days late'; }],
      ['cash_risk_late_pct', 'Cash flow: high risk from share of invoices paid late', 'churn', '', 'High risk from', function (v) { return v + '% paid late'; }],
      ['cash_risk_top', 'Cash flow: high-risk payers highlighted', 'rtop', '', 'Highlighted', function (v) { return 'up to ' + v; }]] }
  };
  /* A figure in words, as the Settings row says it ("SST 6%"): the key's
     own short name and format where the Settings page gives them (k[4],
     k[5]), else its label and its kind's unit (2026-10-20, SET-5). */
  var SET_UNIT = { pct: '%', adj: '%', allow: '%', share: '%', hours: ' hours', days: ' days', due: ' days', back: ' days', quote: ' days',
    week: ' hours', every: ' hours', ahead: ' days', keep: ' months', leave: ' months', chg: '%', churn: '%', cap: ' per day' };
  function setWord(k, v) {
    if (v == null || v === '') return 'not set';
    if (k[5]) return (k[4] ? k[4] + ' ' : '') + k[5](v);
    var name = String(k[1]).replace(/\s*\(([^()]*)\)\s*$/, function (all, u) { return ['%', AGENCY.currency_sign, 'US$', 'days', 'hours'].indexOf(u) > -1 ? '' : all; });
    var u = SET_UNIT[k[2]] || '';
    if (k[2] === 'rm') return name + ' ' + AGENCY.currency_sign + ' ' + v;
    if (k[2] === 'usd') return name + ' US$' + v;
    return name + ' ' + v + (/^ /.test(u) && name.indexOf(u.trim()) >= 0 ? '' : u);
  }
  function editSettings(spec, opener) {
    var MON = window.ADspaceMoney;
    if (!may('team.settings', 'work') || !MON) return;
    var day = ADspaceClock.today();
    /* A key may name its section (`k[3]`): more than five figures read as
       sections of two to five under their headings (DESIGN.md §4), each
       section's own pairs side by side. A figure already changed from a
       later day says so under its field (2026-10-14, audit SET-1). */
    var runs = {};
    spec.keys.forEach(function (k) { var s = k[3] || ''; runs[s] = (runs[s] || 0) + 1; });
    var seen = {}, prev = null, shown = {};
    /* Figures sit side by side only where every label of the section
       stands on one line in its column (2026-11-25: a label that wrapped
       pushed its neighbour's field down); a section of longer labels runs
       one figure a row, each filling it. A latitude and its longitude stay
       a pair, the radius under them. */
    var short = {}, tiny = {};
    spec.keys.forEach(function (k) {
      var s = k[3] || '', n = setLabel(k).length;
      short[s] = (short[s] !== false) && n <= 24;
      tiny[s] = (tiny[s] !== false) && n <= 14;
    });
    /* Every figure here is dated in app_settings, so each sheet asks the
       day it applies from (the Settings review, 2026-11-26: From read as
       a sender). */
    /* A part saved by its own function rides in the same sheet (the
       Settings review R1, 2026-12-09: Voice screening's settings with its
       timings, Creator payments with its sheet): `more.fields` before the
       figures (`at: 'start'`, Applies from then heading the figures under
       `more.head`) or after them, `more.check` and `more.save` its own. */
    var more = spec.more || null;
    var dated = { name: 'from', label: 'Applies from', type: 'date', value: day, min: day, required: true };
    if (more && more.at === 'start' && more.head) dated.head = more.head;
    var fields = [dated].concat(spec.keys.map(function (k) {
      var s = k[3] || '', at = seen[s] = (seen[s] || 0) + 1, n = runs[s];
      /* A named section of three short figures runs three across, so the
         sheet fits a phone (2026-10-15, ux-audit SET-10). */
      var pairOnly = k[2] === 'lat' || k[2] === 'lng';
      var third = Boolean(s) && n === 3 && tiny[s] && !spec.keys.some(function (x) { return (x[3] || '') === s && (x[2] === 'lat' || x[2] === 'lng'); });
      var next = MON.next ? MON.next(k[0]) : null;
      var cur = MON.setting(k[0]), opt = SET_BOUND[k[2]] && SET_BOUND[k[2]][4], u = setUnit(k);
      shown[k[0]] = cur == null ? '' : String(cur);
      var whole = SET_BOUND[k[2]] && SET_BOUND[k[2]][2];
      var f = { name: k[0], label: setLabel(k), type: 'text', inputMode: u.mode || (whole ? 'numeric' : 'decimal'), unit: u.unit, pre: u.pre,
        value: cur == null ? '' : String(cur), required: !opt,
        choices: SET_CHOICES[k[2]] ? SET_CHOICES[k[2]]() : undefined, seg: k[2] === 'weekend' || k[2] === 'onoff' || undefined,
        half: pairOnly || (!third && short[s] && n > 1 && !(n % 2 && at === n) && !SET_WHOLE[k[2]]), third: third,
        note: next ? 'From ' + ADspaceClock.date(next.from) + ': ' + setWord(k, next.value) : (u.zero || (spec.notes && spec.notes[k[0]]) || ''),
        act: spec.acts && spec.acts[k[0]] };
      /* A planned change is withdrawn from its own note (2026-10-20, SET-1):
         From moves to its day and the figure to the one in force the day
         before, which app_settings_set reads as a withdrawal. */
      if (next) f.noteAct = ['Withdraw', function (get) {
        var fr = get('from');
        fr.value = next.from; fr.dispatchEvent(new Event('input', { bubbles: true }));
        var x = get(k[0]), was = MON.setting(k[0], ADspaceClock.addDays(next.from, -1));
        x.value = was == null ? '' : String(was); x.dispatchEvent(new Event('input', { bubbles: true }));
        return setName(k) + ' stays at ' + setValue(k, was) + ' from ' + ADspaceClock.date(next.from) + '. Save to withdraw the change.';
      }];
      if (s && s !== prev) f.head = s;
      prev = s;
      return f;
    }));
    if (more) fields = more.at === 'start' ? more.fields.concat(fields) : fields.concat(more.fields);
    window.ADspaceConfirm.ask({
      title: spec.title, go: 'Save', fields: fields, focus: more && more.at === 'start' ? undefined : spec.keys[0] && spec.keys[0][0], wait: true,
      /* Each figure the person has not touched shows the value in force on
         the From day, so a day with a planned change opens on that change
         (2026-10-20, SET-1). */
      change: function (name, get) {
        if (name !== 'from') return;
        var at = get('from').value;
        if (!at) return;
        spec.keys.forEach(function (k) {
          var x = get(k[0]);
          if (!x || x.value !== shown[k[0]]) return;
          var w = MON.setting(k[0], at);
          x.value = shown[k[0]] = w == null ? '' : String(w);
        });
      },
      check: function (v) {
        if (!v.from || v.from < day) return 'Choose an Applies from date of today or later.';
        for (var i = 0; i < spec.keys.length; i++) {
          var k = spec.keys[i], b = SET_BOUND[k[2]], x = String(v[k[0]] == null ? '' : v[k[0]]).trim(), n = Number(x);
          var dp = Math.pow(10, b[3] || 2);
          if (x === '' && b[4] && MON.setting(k[0]) == null) continue;
          if (x === '' || isNaN(n) || n < b[0] || n > b[1] || (b[2] && n % 1) || Math.abs(Math.round(n * dp) - n * dp) > 1e-6) {
            /* The range as the reader reads it, its unit after it (Enter 20
               to 1,000 m for Office radius.). */
            return setName(k) + ': enter ' + (b[2] ? 'a whole number from ' : '') + setRange(k) + '.';
          }
        }
        return (spec.check && spec.check(v)) || (more && more.check ? more.check(v) : '');
      }
    }, function (v) {
      var vals = {};
      spec.keys.forEach(function (k) {
        /* Only a figure that differs from the one in force on the From day
           is sent: one left as it showed never overwrites a change already
           set from that day (2026-10-19), and one typed back to the figure
           before a planned change withdraws it (2026-10-20, SET-1). */
        var x = String(v[k[0]] == null ? '' : v[k[0]]).trim(), at = MON.setting(k[0], v.from);
        if (x === '' || (at != null && Number(x) === Number(at))) return;
        vals[k[0]] = Number(x);
      });
      /* The part saved by its own function answers null for no change,
         '' once saved, or its refusal, said in the sheet. */
      var rest = function (figs) {
        return (more ? Promise.resolve(more.save(v)) : Promise.resolve(null)).then(function (e) {
          if (e) return e;
          if (!figs && e == null) { if (spec.msg) msg(spec.msg, 'No change.', 'mute'); return ''; }
          if (!figs) { if (spec.msg) msg(spec.msg, 'Saved.', 'ok'); if (spec.done) spec.done(); }
          return figs ? figs() : '';
        });
      };
      if (!Object.keys(vals).length) return rest(null);
      /* A save that only puts back the figures in force before a planned
         change withdraws it, and says so (2026-10-27, SET-8). */
      var withdrawn = Object.keys(vals).every(function (key) {
        var nx = MON.next ? MON.next(key) : null, was = nx && MON.setting(key, ADspaceClock.addDays(nx.from, -1));
        return nx && nx.from === v.from && was != null && Number(vals[key]) === Number(was);
      });
      /* The sheet stays open until the database answers, and a refusal is
         said in it with every figure kept (the overnight review, 2026-11-10:
         a From day that passed at midnight lost what was typed). */
      return db.rpc('app_settings_set', { p_from: v.from, p_values: vals }).then(function (r) {
        var d = r.data || {};
        if (r.error || d.error) {
          return r.error ? (/function|schema cache/i.test(r.error.message) ? window.ADspaceWords.line.notYet : r.error.message)
            : d.error === 'past' ? 'Choose an Applies from date of today or later.' : d.error === 'denied' ? window.ADspaceWords.line.noSettings
            : d.error === 'bad-value' ? (function (k) { return k ? setName(k) + ': enter ' + setRange(k) + '.' : 'Enter each figure within its allowed range.'; })(spec.keys.filter(function (x) { return x[0] === d.key; })[0])
            : d.error === 'bad-hours' ? 'Choose an end time after the start time.' : d.error;
        }
        /* Saved: a failed read of the figures afterwards never reads as a
           failed save. */
        return MON.load(true).catch(function () {}).then(function () {
          var after = function () {
            var word = ADspaceClock.date(v.from);
            if (spec.msg) msg(spec.msg, withdrawn ? 'Planned change withdrawn.' : 'Saved. Applies from ' + word + '.', 'ok');
            if (spec.done) spec.done();
            return '';
          };
          return rest(after);
        });
      }).catch(function (e) { return String((e && e.message) || e); });
    });
  }

  /* A link locked after wrong access codes (second audit, item 4): read once
     as its record opens, and only while the link has an access code; said
     under the link, with Clear for whoever may change the link. The page
     says it to the client as a lock, never as a link unknown. */
  var UNLOCK_SAID = {
    denied: 'Not cleared. You do not have permission to change this link. Please ask an admin.',
    'client-scope': 'Not cleared. You do not have access to this client. Please ask an admin.',
    'not-found': 'Not cleared. This link no longer exists. Refresh the page.'
  };
  function linkLock(box, kind, id, hasPass, need) {
    if (!box) return;
    var mine = kind + ':' + id;
    box.setAttribute('data-for', mine);
    box.hidden = true;
    box.innerHTML = '';
    if (!hasPass || !id || !may(need, 'view')) return;
    db.rpc('link_lock_state', { p_kind: kind, p_id: id }).then(function (r) {
      var d = r && r.data;
      if (box.getAttribute('data-for') !== mine || !d || d.error || !d.locked) return;
      var C = window.ADspaceClock;
      var when = C.clock(d.until, { space: true }) + (C.day(d.until) === C.today() ? '' : ', ' + C.date(d.until));
      var who = d.all ? 'new visitors' : (d.addresses === 1 ? '1 network' : d.addresses + ' networks');
      box.innerHTML = '<span class="msg warn">Locked for ' + who + ' until ' + esc(when) + ' after incorrect access codes.</span>' +
        (may(need, 'work') ? '<button class="btn btn-sm" type="button">Clear</button>' : '');
      box.hidden = false;
      var b = box.querySelector('button');
      if (!b) return;
      b.addEventListener('click', function () {
        b.disabled = true;
        db.rpc('link_lock_clear', { p_kind: kind, p_id: id }).then(function (x) {
          var a = (x && x.data) || {};
          if (box.getAttribute('data-for') !== mine) return;
          if ((x && x.error) || !a.ok) {
            b.disabled = false;
            var line = box.querySelector('.msg');
            line.className = 'msg err';
            line.textContent = UNLOCK_SAID[a.error] || (x && x.error ? x.error.message : 'Not cleared. The database refused the request.');
            return;
          }
          box.innerHTML = '<span class="msg ok">Cleared.</span>';
        }).catch(function (e) { b.disabled = false; box.querySelector('.msg').textContent = String((e && e.message) || e); });
      });
    }).catch(function () {});
  }

  /* Who a section's pickers offer (2026-11-24): the ids of the colleagues
     who may work it (`team_pickable`), asked once a visit; null where the
     answer is missing, and then every colleague is offered. */
  var pickAsked = {};
  function pickable(section) {
    if (!pickAsked[section]) {
      pickAsked[section] = db.rpc('team_pickable', { p_section: section }).then(function (r) {
        return r && !r.error && Array.isArray(r.data) ? r.data : null;
      }).catch(function () { return null; });
    }
    return pickAsked[section];
  }
  /* The colleagues a picker offers: those who may work, and the one already
     chosen whatever their access. */
  function pickFrom(team, ids, keep) {
    if (!ids) return team;
    return team.filter(function (m) { return ids.indexOf(m.id) > -1 || (keep && (m.id === keep || m.name === keep)); });
  }
  /* Figures hidden (the user, 2026-11-25): one eye in the bar of every
     section that shows figures (the Dashboard, Analytics, Clients and its
     Overdue invoices and Payments, the Creators List and Creators'
     Payments, Suppliers and its Payments) hides every figure and amount
     they draw as dots, for a screen read where others can see it. One
     choice a device for every section (`adspace-figs-hidden`), kept over a
     reload and followed by every open tab. What hides is one list in
     `css/console.css` under `:root.figs-off`: each box kept unseen with
     dots over it, so nothing moves and a screen reader is read none of
     it. A bar holds the eye as markup (`.figs-eye`) or asks for it
     (`figsEye()`); this one listener answers every press. */
  var FIGS_KEY = 'adspace-figs-hidden';
  function figsHidden() {
    try { return localStorage.getItem(FIGS_KEY) === '1'; } catch (e) { return false; }
  }
  function figsGlyph(off) {
    var I = window.ADspaceIcons, A = window.ADspaceActs;
    return off ? (A ? A.glyph('hide') : '') : (I ? I.svg('eye') : '');
  }
  function figsWord(off) { return off ? 'Show figures' : 'Hide figures'; }
  function figsPaint(b, off) {
    b.innerHTML = figsGlyph(off);
    b.setAttribute('aria-pressed', off ? 'true' : 'false');
    b.setAttribute('aria-label', figsWord(off));
    b.title = figsWord(off);
  }
  function figsWear() {
    var off = figsHidden();
    document.documentElement.classList.toggle('figs-off', off);
    Array.prototype.forEach.call(document.querySelectorAll('.figs-eye'), function (b) { figsPaint(b, off); });
    /* A name that carries figures (`data-figs-say`) gives way to its bare
       words (`data-figs-bare`) while they are hidden. */
    Array.prototype.forEach.call(document.querySelectorAll('[data-figs-say]'), function (el) {
      el.setAttribute('aria-label', el.getAttribute(off ? 'data-figs-bare' : 'data-figs-say'));
    });
  }
  /* The eye as markup, for a bar a section draws itself. */
  function figsEye() {
    var off = figsHidden();
    return '<button class="iconbtn btn-sm figs-eye" type="button" aria-pressed="' + off + '" aria-label="' + figsWord(off) +
      '" title="' + figsWord(off) + '">' + figsGlyph(off) + '</button>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.figs-eye');
    if (!b) return;
    var off = !figsHidden();
    try { if (off) localStorage.setItem(FIGS_KEY, '1'); else localStorage.removeItem(FIGS_KEY); } catch (x) {}
    figsWear();
  });
  figsWear();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', figsWear);
  window.addEventListener('storage', function (e) { if (!e.key || e.key === FIGS_KEY) figsWear(); });

  /* Creator Campaigns lives in its own file, because this one is long enough.
     It needs the same marks, the same activity record and the same idea of who
     is signed in, so those are lent rather than written twice. */
  /* A record's live channel (Supabase Realtime, the console's alone): private,
     a ping and presence, never a value (docs/rules/mechanisms.md). */
  function live(topic, o) {
    var A = window.ADspaceAPI, c = A && A.client;
    if (!c || typeof c.channel !== 'function') return null;
    o = o || {};
    var ch = c.channel(topic, { config: { private: true, broadcast: { self: false }, presence: { key: String(o.key || '') } } });
    var joined = false, gone = false, want = null;
    if (o.onPing) ch.on('broadcast', { event: 'changed' }, function (m) { if (!gone) o.onPing((m && m.payload) || {}); });
    if (o.onPresence) ch.on('presence', { event: 'sync' }, function () { if (!gone) o.onPresence(ch.presenceState() || {}); });
    var auth = c.realtime && typeof c.realtime.setAuth === 'function'
      ? Promise.resolve().then(function () { return c.realtime.setAuth(); }).catch(function () { return null; }) : Promise.resolve();
    auth.then(function () {
      if (gone) return;
      ch.subscribe(function (status) {
        joined = status === 'SUBSCRIBED';
        if (joined && want) Promise.resolve(ch.track(want)).catch(function () { return null; });
        if (o.onState) o.onState(status);
      });
    });
    return {
      track: function (meta) {
        want = meta;
        return joined ? Promise.resolve(ch.track(meta)).catch(function () { return null; }) : Promise.resolve(null);
      },
      close: function () {
        if (gone) return;
        gone = true;
        try { c.removeChannel(ch); } catch (e) { /* already closed */ }
      }
    };
  }

  /* One cell of every export a spreadsheet opens (a CSV download, a copy
     for payroll): a tab or a line break read as a space, and a value that
     would start a formula (=, +, -, @ after any leading space) led by a
     quote, so it is read as words. */
  function cell(v) {
    var s = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ');
    return /^\s*[=+\-@]/.test(s) ? '\'' + s : s;
  }
  /* A row of a CSV file: each cell as above, quoted where it holds a comma
     or a quote. */
  function csvRow(r) {
    return r.map(function (v) { var s = cell(v); return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
  }
  window.ADspaceAdmin = {
    cell: cell, csvRow: csvRow,
    GRANTED: OPS_GRANTED,
    figsEye: figsEye,
    figsHidden: figsHidden,
    undoHere: undoHere,
    linkMenu: linkMenu,
    mailUndo: mailUndo,
    mailCancel: mailCancel,
    waCopy: waCopy,
    waCopyAsk: waCopyAsk,
    clamp: clamp,
    mailUndoShut: mailUndoShut,
    /* The latest build (2026-11-17): what this page loaded, what Pages
       serves now, and the build required. */
    build: function () { return { loaded: build.loaded, live: build.live, min: build.min }; },
    buildMin: takeBuildMin,
    counts: counts,
    /* My Work's count of what waits on this colleague, for the tab bar's dot. */
    waiting: function (n) { tabWaiting = Number(n) || 0; paintTabDot(); },
    delReqWaiting: function (n) { setDelReq(n); }, openTool: openTool, tool: tool,
    /* The Creators List's payment details standing, for the rail's count. */
    payStates: setPayWaiting,
    payWaiting: readPayWaiting,
    linkLock: linkLock,
    wireLogoUpload: wireLogoUpload,
    editSettings: editSettings,
    TAX_KEYS: TAX_KEYS,
    SETTING_SHEETS: SETTING_SHEETS, SET_BOUND: SET_BOUND,
    monthOfSetting: monthOfSetting,
    workHours: workHours,
    clockWord: clockOfSetting,
    /* Write with AI waits for the client's brand (2026-10-12). */
    shortLink: shortLink,
    brandGate: brandGate,
    brandSay: brandSay,
    brandWords: brandWords,
    isAdmin: isAdminMe,
    ICON: ICON,
    glyph: sectionGlyph,
    isSystem: isSystem,
    choosable: choosable,
    letterable: letterable,
    /* MODULES AND PLAN LIMITS: whether a module is on; the System account's
       own read of the modules and limits (null for anyone else); and a
       fresh read after a switch, the rail and every control redrawn. */
    moduleOn: moduleOn,
    /* The module an access key belongs to, for a screen tagging a part of
       another section (`data-module`, hidden by the one rule above). */
    moduleOf: moduleOf,
    modules: function () { return MODS.detail; },
    reloadModules: function () {
      return loadModules().then(function () { applyAccess(); gateActivity(); wearGate(); });
    },
    isSuper: isSuperMe,
    isSystemMe: isSystemMe,
    refHeads: refHeads,
    takesTasks: takesTasks,
    /* Very Important Clients (2026-10-15): the one read and the one tag. */
    vic: vicOf,
    vicTag: vicTag,
    /* The crown alone, for a mark worn on a tile (Waiting for you, 2026-11-04). */
    vicCrown: CROWN,
    vicBadge: vicBadge,
    clientMark: clientMark,
    onTravelDevice: onTravelDevice,
    avatar: avatar,
    vicFirst: vicFirst,
    vicByName: vicByName,
    vicReload: loadVic,
    depts: depts,
    deptName: deptName,
    deptOf: deptOf,
    deptsReload: loadDepts,
    sources: sources,
    sourceName: sourceName,
    sourceOptions: sourceOptions,
    sourcesReload: loadSources,
    jobLists: jobLists,
    jobListsReload: jobListsReload,
    positionOptions: positionOptions,
    hold: hold,
    /* The one list of what each logged action is called. The client record's
       Activity pane reads it rather than keeping a second copy that would
       drift from the activity record's own. */
    actionLabel: ACTION_LABEL,
    actionRoutine: ACTION_ROUTINE,
    /* One activity row as one record line, the same words everywhere. */
    record: recordOf,
    log: logAction,
    actor: function () { return actor; },
    actorName: function () { return (me && me.name) || actor; },
    /* The client record and a campaign draw their own activity excerpt, so
       they resolve a logged address through the same map rather than keeping
       a second one that would answer differently. */
    whoName: whoName,
    whoIs: whoIs,
    // The signed PUT to S3, so an invoice PDF travels the same road as media.
    putToS3: putToS3,
    // A file's extension as sign-upload reads it: its type first, then its name, then its type's own name.
    extFor: extFor,
    // sign-upload's answer, or its refusal in the team's words.
    signedUpload: signedUpload,
    // Where you are, and how far down. The address bar is shared property.
    setUrl: setUrl,
    pushUrl: pushUrl,
    restoreScroll: restoreScroll,
    // Campaigns announces itself once its script has run; if the rail asked
    // for it before then, enter now.
    campaignsReady: function () {
      if (enterLater !== 'campaigns' || section !== 'campaigns') return;
      enterLater = '';
      window.ADspaceCampaigns.enter();
    },
    crmReady: function () {
      if (enterLater === 'services' && section === 'services') {
        enterLater = '';
        window.ADspaceCRM.enterServices();
        return;
      }
      if (enterLater !== 'clients' || section !== 'clients') return;
      enterLater = '';
      window.ADspaceCRM.enter();
    },
    hiringReady: function (hook) {
      hiringHook = hook;
      if (enterLater !== 'hiring' || section !== 'hiring') return;
      enterLater = '';
      hook.enter();
    },
    teamReady: function () {
      if (enterLater !== 'team' || section !== 'team' || !window.ADspacePerf) return;
      enterLater = '';
      window.ADspacePerf.enterTeam();
    },
    perfReady: function () {
      if (enterLater === 'mine' && section === 'mine') { enterLater = ''; window.ADspacePerf.enterMine(); return; }
      if (enterLater !== 'team' || section !== 'team' || !window.ADspaceTeam) return;
      enterLater = '';
      window.ADspacePerf.enterTeam();
    },
    /* Hiring (2026-11-16): Team's tab is offered for the part or a place on a candidate. */
    hiringOk: function () { return hiringOk(); },
    scriptsReady: function () {
      if (enterLater !== 'scripts' || section !== 'scripts') return;
      enterLater = '';
      window.ADspaceScripts.enter();
    },
    settingsReady: function () {
      if (enterLater !== 'settings' || section !== 'settings') return;
      enterLater = '';
      window.ADspaceSettings.enter();
      setUrl();
    },
    /* HANDBOOK ACKNOWLEDGED: the required files still due, and the gate
       lifted once each is acknowledged, onto the first section held. */
    handbookDue: function () { return hbDue || []; },
    welcomeDue: function () { return wkDue; },
    welcomeDone: function () { wkDue = null; },
    handbookFailed: function () { return hbFailed && hbGated(); },
    handbookRetry: function (done) {
      loadDue().then(function () {
        if (!hbGated()) { wearGate(); paintTabbar(); visitSection(firstAllowed()); }
        if (done) done();
      });
    },
    handbookCleared: function () {
      hbDue = [];
      wearGate();
      paintTabbar();
      visitSection(firstAllowed());
    },
    handbookReady: function () {
      if (enterLater !== 'handbook' || section !== 'handbook') return;
      enterLater = '';
      window.ADspaceHandbook.enter();
    },
    reportsReady: function () {
      if (enterLater !== 'reports' || section !== 'reports') return;
      enterLater = '';
      window.ADspaceReports.enterHub();
    },
    analyticsReady: function () {
      if (enterLater !== 'analytics' || section !== 'analytics') return;
      enterLater = '';
      window.ADspaceAnalytics.enter();
    },
    overviewReady: function () {
      if (enterLater !== 'overview' || section !== 'overview') return;
      enterLater = '';
      window.ADspaceOverview.enter();
    },
    opsReady: function () {
      if (enterLater !== 'work' || section !== 'work') return;
      enterLater = '';
      window.ADspaceOps.enter();
    },
    // The signed-in person's team row, for sections that gate on it.
    me: function () { return me; },
    /* Who is at the screen: the admin while viewing as a colleague (the
       viewer's trace names them, never the colleague). */
    viewer: function () { return realMe || me; },
    viewingAs: function () { return realMe ? me : null; },
    viewAsOk: viewAsOk,
    viewAs: viewAsStart,
    live: live,
    /* Open a section from outside the rail: the bell opens the task a row
       names, after writing the address the section reads on entry. */
    show: function (name) { visitSection(name); },
    /* ON DEMAND (2026-11-22): a section's scripts, fetched on first ask. */
    pickable: pickable, pickFrom: pickFrom,
    need: need, needThen: needThen, needSection: needSection, whenSection: whenSection,
    settingsAllowed: settingsAllowed,
    clientKey: clientKey, clientByKey: clientByKey, analyticsTab: analyticsTab, analyticsOn: analyticsOn,
    /* ===== Console search (js/search.js) =====
       Land where the address says, the way a reload does: a content set is
       reached through its client, which only this file opens. */
    restore: function () { restoreView(); },
    /* ===== end console search ===== */
    may: may,
    /* Whether a send by hand may go now, and why not (SEND SWITCHES). */
    gateState: gateState,
    gateWhy: function (el) { whyOpen(el); },
    autoOff: autoOff,
    gateLearn: gateLearn,
    /* Whether a route opens for this person (the Assistant's Open, 2026-11-19). */
    sectionAllowed: function (name) { return sectionAllowed(name); },
    upgradeState: function () { return upgrade; },
    upgradeWindow: upgradeWindow, upgradeRead: function () { readUpgrade(); },
    parts: PARTS
  };

  /* Pending, approved, changes requested. The dot is what you scan for; the
     word is what makes it mean something. */
  /* The client's decision as the portal's chip (`.status-*`): warn while
     it waits, rose for changes requested, green once approved. A word,
     never a coloured dot. */
  function statusMark(review) {
    var kind = !review ? 'pending'
             : review.decision === 'approved' ? 'approved' : 'changes';
    var word = kind === 'pending' ? 'Pending'
             /* "requested" gives way on a narrow pane, as the stage strip's
                tab does, so the placement's name keeps its one line. */
             : kind === 'approved' ? 'Approved' : 'Changes<span class="chip-more"> requested</span>';
    return '<span class="tone ' + (kind === 'approved' ? 'is-ok' : kind === 'changes' ? 'is-danger' : 'is-warn') + '">' + word + '</span>';
  }

  function shutPostMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#postList .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#postList .kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#postList .kmenu, #postList .kmenu-btn')) shutPostMenus();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutPostMenus(); });
  window.ADspaceMenu.onScroll(shutPostMenus);

  /* The client's edit to the copy, kept on their request as a suggestion:
     what they would have it read, and Accept caption to make it the next
     round's copy without retyping (2026-09-30). */
  function suggestHtml(review) {
    if (!review || review.decision !== 'changes') return '';
    var cap = review.suggested_caption, zh = review.suggested_caption_zh;
    if (cap == null && zh == null) return '';
    return '<div class="saved-suggest">' +
      '<span class="saved-suggest-h">Suggested caption</span>' +
      (cap != null ? '<p class="saved-suggest-t">' + esc(cap) + '</p>' : '') +
      (zh != null ? '<p class="saved-suggest-t">' + esc(zh) + '</p>' : '') +
      '<button class="btn btn-sm" data-a="accept" data-need="review.sets:work" type="button">Accept caption</button>' +
      '</div>';
  }
  /* The rounds this post replaced, for the team alone: the client's page
     never carries them. Folded, newest first, each opening its file. */
  function keptHtml(kept) {
    if (!kept || !kept.length) return '';
    return '<details class="saved-kept"><summary>Earlier rounds (' + kept.length + ')</summary>' +
      kept.map(function (v) {
        var vm = (v.media || [])[0] || {};
        return '<div class="saved-kept-row">' +
          '<span class="saved-kept-n">Round ' + v.round + '</span>' +
          '<span class="saved-kept-t">' + esc((v.caption || v.caption_zh || '').slice(0, 90)) + '</span>' +
          (vm.url ? '<a class="plink" href="' + esc(vm.url) + '" target="_blank" rel="noopener">' + esc(fileLabel(vm) || 'File') + '</a>' : '') +
          '</div>';
      }).join('') + '</details>';
  }

  /* A video's thumbnail in the console: its cover frame where the upload
     kept one, else the first frame asked for by a media fragment. A bare
     <video> draws nothing on iPhone Safari until it plays, which left every
     reel an empty box (the user, 2026-10-01). */
  function thumbOf(m) {
    if (m.type !== 'video') return '<img src="' + esc(m.url || '') + '" alt="" data-thumb="image">';
    if (m.poster) return '<img src="' + esc(m.poster) + '" alt="" data-thumb="video">';
    return ADspaceMedia.still(m.url).replace('<video ', '<video data-thumb="video" ');
  }
  /* A thumbnail whose file fails, after the media pass's one retry (which
     holds the event until its answer), is a shaded tile with its kind's
     glyph, never the browser's broken picture (2026-10-22, REV-5). */
  var MISS = { image: 'image', video: 'video' };
  document.addEventListener('error', function (e) {
    var t = e.target, box = t && t.nodeType === 1 ? (t.tagName === 'SOURCE' ? t.parentNode : t) : null;
    if (!box || !box.getAttribute || !box.getAttribute('data-thumb')) return;
    if (t.tagName === 'SOURCE' && t !== box.lastElementChild) return;
    var tile = document.createElement('span');
    tile.className = 'thumb-miss';
    tile.innerHTML = window.ADspaceIcons.glyph(MISS[box.getAttribute('data-thumb')] || MISS.image);
    if (box.parentNode) box.parentNode.replaceChild(tile, box);
  }, true);

  function coverWord(p, videos) {
    var v = (videos || []).filter(function (x) { return x.id === p.cover_for; })[0];
    return v ? 'Cover for ' + v.label : 'No video';
  }

  var CONFIRM_SAID = {
    denied: 'You do not have permission to do this. Please ask an admin.',
    'no-post': 'This post no longer exists.',
    'not-published': 'Publish the set first. The client sees only a published set.',
    'already-approved': 'Already approved.',
    'not-confirmed': 'There is nothing to revert on this post. Refresh the page.',
    decided: 'The client has already decided on this round. Refresh the page.',
    'no-note': 'Enter the changes.',
    'too-long': 'Shorten the changes to 2,000 characters.'
  };
  function confirmSaid(e) {
    var k = String(e || '');
    if (/review_((revert_)?confirm|record_changes)/.test(k) && /(does not exist|Could not find)/i.test(k)) return window.ADspaceWords.line.notYet;
    return CONFIRM_SAID[k] || k || 'Not saved.';
  }

  /* SELECT POSTS (the user, 2026-10-06: Select where many items are acted
     on): the set's ⋯ turns each post shown into its tick, at the right edge
     where its ⋯ was; the bar under the stage strip counts them and offers
     what the ticked posts can take, each as one post takes it: Confirm
     internally (a published set; posts not approved), Request re-approval
     (posts the client approved), Delete (the count typed back). */
  function setPostPicking(on) {
    state.postPick = on ? {} : null;
    state.postPickN = 0;
    msg('postBulkMsg', '');
    if (state.postView) paintPostStages(); else paintPostBulk();
  }
  function pickedPosts() {
    var v = state.postView;
    return v ? v.posts.filter(function (p) { return state.postPick && state.postPick[p.id]; }) : [];
  }
  function postConfirmable(p) { var r = state.postView && state.postView.latest[p.id]; return !r || r.decision !== 'approved'; }
  /* A post of pictures alone, a cover aside: what a carousel is made of. */
  function postPictures(p) {
    var m = p.media || [];
    return p.platform !== 'cover' && m.length > 0 && m.every(function (x) { return x && x.type === 'image'; });
  }
  function postReaskable(p) { var r = state.postView && state.postView.latest[p.id]; return Boolean(r && r.decision === 'approved' && r.source !== 'team'); }
  function paintPostBulk() {
    var bar = $('postBulk');
    if (!bar) return;
    bar.hidden = !state.postPick || !state.postView;
    if (bar.hidden) return;
    var ids = state.postShown || [];
    Object.keys(state.postPick).forEach(function (id) { if (ids.indexOf(id) < 0) delete state.postPick[id]; });
    var n = Object.keys(state.postPick).length;
    $('postBulkCount').textContent = n + ' selected';
    var all = $('postBulkAll');
    all.checked = n > 0 && n === ids.length;
    all.indeterminate = n > 0 && n < ids.length;
    all.setAttribute('aria-label', n && n === ids.length ? 'Clear selection' : 'Select every post shown');
    /* An act is drawn once a ticked post can take it, never greyed. */
    var picked = pickedPosts();
    $('postBulkCombine').hidden = picked.length < 2 || !picked.every(postPictures);
    $('postBulkConfirm').hidden = !(state.batch && state.batch.published) || !picked.some(postConfirmable);
    $('postBulkReask').hidden = !picked.some(postReaskable);
    $('postBulkDelete').hidden = !n;
  }
  /* One post after another, so a refusal is named against its post. */
  function eachPost(list, act) {
    var out = { ok: [], bad: [] };
    return list.reduce(function (pr, p) {
      return pr.then(function () {
        return Promise.resolve(act(p)).then(function (err) { (err ? out.bad : out.ok).push({ p: p, err: err }); })
          .catch(function (e) { out.bad.push({ p: p, err: (e && e.message) || String(e) }); });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function postsWord(n) { return n + (n === 1 ? ' post' : ' posts'); }
  function badPosts(out) {
    return out.bad.length ? out.bad.length + ' not: ' + out.bad.slice(0, 3).map(function (x) {
      return postName(x.p) + ' (' + x.err + ')';
    }).join(', ') + (out.bad.length > 3 ? '…' : '') + '.' : '';
  }
  function bulkPostConfirm() {
    var list = pickedPosts().filter(postConfirmable);
    if (!list.length) return;
    var who = (state.client && state.client.name) || 'the client';
    window.ADspaceConfirm.ask({
      title: 'Confirm ' + postsWord(list.length) + ' internally?',
      body: 'Each is approved on the client\u2019s behalf. Their review page reads Confirmed by ' + who + '.',
      go: 'Confirm'
    }, function () {
      eachPost(list, function (p) {
        return db.rpc('review_confirm', { p_post: p.id }).then(function (res) {
          var d = (res && res.data) || {};
          return res.error || d.error ? confirmSaid(res.error ? res.error.message : d.error) : null;
        });
      }).then(function (out) {
        state.postPick = null;
        loadPosts();
        msg('postBulkMsg', badPosts(out), out.bad.length ? 'warn' : '');
        if (!out.ok.length) return;
        undoHere(postsWord(out.ok.length) + ' confirmed internally.', function () {
          eachPost(out.ok.map(function (x) { return x.p; }), function (p) {
            return db.rpc('review_revert_confirm', { p_post: p.id }).then(function (res) {
              var d = (res && res.data) || {};
              return res.error || d.error ? confirmSaid(res.error ? res.error.message : d.error) : null;
            });
          }).then(function (back) {
            loadPosts();
            msg('postBulkMsg', back.bad.length ? badPosts(back) : 'Confirmation reverted.', back.bad.length ? 'warn' : 'ok');
          });
        }, $('postBulk'));
      });
    });
  }
  function bulkPostReask() {
    var list = pickedPosts().filter(postReaskable);
    if (!list.length) return;
    window.ADspaceConfirm.ask({
      title: 'Request re-approval for ' + postsWord(list.length) + '?', go: 'Request re-approval',
      field: { label: 'Reason', rows: 3, need: 'Enter a reason.',
        placeholder: 'The client reads this.' }
    }, function (why) {
      eachPost(list, function (p) {
        return db.from('posts').update({ review_reset_at: new Date().toISOString(), review_reset_note: why })
          .eq('id', p.id).select('id').then(function (r) {
            if (r.error) return r.error.message;
            if (!(r.data || []).length) return 'refused';
            logAction('reapproval.requested', state.client.name + ' \u2014 ' + postName(p), why);
            return null;
          });
      }).then(function (out) {
        state.postPick = null;
        loadPosts();
        msg('postBulkMsg', ((out.ok.length ? 'Re-approval requested for ' + postsWord(out.ok.length) + '. ' : '') + badPosts(out)).trim(),
          out.bad.length ? 'warn' : 'ok');
      });
    });
  }
  function bulkPostDelete() {
    var list = pickedPosts();
    var n = list.length;
    if (!n) return;
    window.ADspaceConfirm.ask({
      title: 'Delete ' + postsWord(n),
      body: (n === 1 ? 'It will be removed from the client\'s review page, with its approval record.' : 'They will be removed from the client\'s review page, with their approval records.') + ' This cannot be undone.',
      go: 'Delete', tone: 'danger',
      fields: [{ name: 'n', label: 'Type ' + n + ' to confirm', match: String(n), mismatch: 'Type ' + n + ' to confirm.' }]
    }, function () {
      eachPost(list, function (p) {
        return db.from('posts').delete().eq('id', p.id).select('id').then(function (r) {
          if (r.error) return r.error.message;
          if (!(r.data || []).length) return 'Not deleted. The database refused the request.';
          logAction('post.deleted', state.client.name + ' \u2014 ' + state.batch.title, postName(p));
          return null;
        });
      }).then(function (out) {
        state.postPick = null;
        loadPosts(); loadBatches();
        msg('postBulkMsg', ((out.ok.length ? postsWord(out.ok.length) + ' deleted. ' : '') + badPosts(out)).trim(),
          out.bad.length ? 'warn' : 'ok');
      });
    });
  }
  /* COMBINE AND SPLIT (QR, 2026-12-08): saved posts joined into one
     carousel from the Select bar, and a carousel taken apart from its ⋯,
     each one act of the database (`post_combine`, `post_split`) whose Undo
     puts back the rows it kept (`post_restore`), never the page's copy. */
  function placeName(key) {
    var hit = PLACEMENTS.filter(function (x) { return x[0] === key; })[0];
    return hit ? hit[1] : key;
  }
  function postById(id) {
    var list = (state.postView && state.postView.posts) || [];
    return list.filter(function (x) { return x.id === id; })[0] || null;
  }
  function combineSaid(e, d, act) {
    var k = String(e || '');
    if (/post_(combine|split|restore)/.test(k) && /(does not exist|Could not find)/i.test(k)) return window.ADspaceWords.line.notYet;
    var q = d && d.post && postById(d.post), who = q ? postName(q) : 'A post';
    if (k === 'denied') return 'You do not have permission to ' + act + '. Please ask an admin.';
    if (k === 'no-post') return 'This post no longer exists. Refresh the page.';
    if (k === 'too-few') return 'Select at least two posts.';
    if (k === 'two-sets') return 'Select posts from one set.';
    if (k === 'not-image') return who + ' is a video. Only picture posts can be combined.';
    if (k === 'cover') return who + ' is a cover image. Only picture posts can be combined.';
    if (k === 'no-carousel') return who + ' cannot hold slides. Start the selection with an Instagram, Facebook or rednote post.';
    if (k === 'approved') return who + ' is approved. Withdraw its approval first.';
    if (k === 'live') return who + ' is scheduled or live in My Work. Move its task back first.';
    if (k === 'one-slide') return who + ' has one slide and cannot be split.';
    if (k === 'too-many') {
      var place = placeName(d.placement);
      return (/^[aeiou]/i.test(place) ? 'An ' : 'A ') + place + ' takes up to ' + d.max + ' slides. Select fewer posts.';
    }
    if (k === 'moved') return 'Not undone. A post was changed by someone else. Refresh the page.';
    if (k === 'no-undo') return 'Not undone. The time to undo this has passed.';
    return act === 'undo this' ? 'Not undone.' : 'Not saved.';
  }
  function postRestore(undo, at) {
    db.rpc('post_restore', { p_undo: undo }).then(function (res) {
      var d = (res && res.data) || {};
      if (res.error || d.error) { msg(at, combineSaid(res.error ? res.error.message : d.error, d, 'undo this'), 'err'); loadPosts(); return; }
      loadPosts(); loadBatches();
      msg(at, 'Undone.', 'ok');
    }).catch(function (e) { msg(at, (e && e.message) || 'Not undone.', 'err'); });
  }
  function bulkPostCombine() {
    var list = pickedPosts().slice().sort(function (a, b) { return state.postPick[a.id] - state.postPick[b.id]; });
    if (list.length < 2) return;
    var btn = $('postBulkCombine');
    btn.disabled = true;
    msg('postBulkMsg', '');
    db.rpc('post_combine', { p_ids: list.map(function (p) { return p.id; }) }).then(function (res) {
      btn.disabled = false;
      var d = (res && res.data) || {};
      if (res.error || d.error) { msg('postBulkMsg', combineSaid(res.error ? res.error.message : d.error, d, 'combine posts'), 'err'); return; }
      state.postPick = null;
      loadPosts(); loadBatches();
      undoHere(postsWord(list.length) + ' combined into one carousel.', function () { postRestore(d.undo, 'postBulkMsg'); }, $('postBulk'));
    }).catch(function (e) { btn.disabled = false; msg('postBulkMsg', (e && e.message) || 'Not saved.', 'err'); });
  }
  function postSplit(p) {
    db.rpc('post_split', { p_id: p.id }).then(function (res) {
      var d = (res && res.data) || {};
      if (res.error || d.error) { msg('setMsg', combineSaid(res.error ? res.error.message : d.error, d, 'split posts'), 'err'); return; }
      var name = postName(p);
      loadPosts(function () {
        var at = document.querySelector('#postList .saved[data-post="' + p.id + '"]');
        undoHere(name + ' split into ' + d.posts + ' posts.', function () { postRestore(d.undo, 'setMsg'); }, at || $('setMsg'));
      });
      loadBatches();
    }).catch(function (e) { msg('setMsg', (e && e.message) || 'Not saved.', 'err'); });
  }
  $('postBulkCombine').addEventListener('click', bulkPostCombine);
  $('selectPosts').addEventListener('click', function () { shutSetMenu(); setPostPicking(true); });

  /* Arrange posts (the user, 2026-11-03: "allow rearrange … now it follows
     per upload sequence", a Drive import taking the folder's order): the
     set's posts as a list, a row dragged by its grip or moved with the arrow
     keys on it, as Arrange sections is. Save writes `position` for each post
     whose place moved, the order the client's page reads them in, and
     draws Undo over the posts. Nothing about a post changes but its place,
     so no decision is touched. */
  var apBox = null;
  function apSheet() {
    if (apBox) return apBox;
    apBox = document.createElement('div');
    apBox.className = 'sheet'; apBox.id = 'postArrangeSheet'; apBox.hidden = true;
    apBox.innerHTML = '<div class="sheet-card formsheet" role="dialog" aria-modal="true" aria-labelledby="apSheetH" data-narrow="560">' +
      '<div class="sheet-head"><h3 id="apSheetH">Arrange posts</h3>' +
      '<button class="iconbtn" type="button" data-a="x" aria-label="Close">' + window.ADspaceIcons.glyph('x') + '</button></div>' +
      '<div class="sheet-body"><div class="ro-list ap-list" id="apList" role="list" aria-label="Posts"></div><div class="msg ro-msg" id="apMsg" role="status"></div></div>' +
      '<div class="sheet-foot">' +
        '<button class="btn btn-primary" type="button" id="apSave">Save</button>' +
        '<button class="btn btn-quiet" type="button" id="apCancel">Cancel</button>' +
      '</div></div>';
    document.body.appendChild(apBox);
    apBox.querySelector('[data-a="x"]').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('apCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('apSave').addEventListener('click', apSave);
    var list = $('apList');
    var drag = null;
    list.addEventListener('pointerdown', function (e) {
      var g = e.target.closest('.ro-grip');
      if (!g || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      var row = g.closest('.ro-row');
      drag = { row: row, id: e.pointerId };
      row.classList.add('is-drag');
      try { g.setPointerCapture(e.pointerId); } catch (x) {}
    });
    list.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var rows = Array.prototype.filter.call(list.children, function (r) { return r !== drag.row; });
      var before = null;
      for (var i = 0; i < rows.length; i++) {
        var q = rows[i].getBoundingClientRect();
        if (e.clientY < q.top + q.height / 2) { before = rows[i]; break; }
      }
      if (before !== drag.row.nextElementSibling || (!before && list.lastElementChild !== drag.row)) {
        list.insertBefore(drag.row, before);
        apNumbers();
      }
    });
    function drop() { if (!drag) return; drag.row.classList.remove('is-drag'); drag = null; apNumbers(); }
    list.addEventListener('pointerup', drop);
    list.addEventListener('pointercancel', drop);
    list.addEventListener('keydown', function (e) {
      var g = e.target.closest('.ro-grip');
      if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      var row = g.closest('.ro-row');
      if (e.key === 'ArrowUp' && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
      else if (e.key === 'ArrowDown' && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
      else return;
      g.focus();
      apNumbers();
    });
    return apBox;
  }
  function apNumbers() {
    Array.prototype.forEach.call($('apList').children, function (r, i) { r.querySelector('.ap-n').textContent = String(i + 1); });
  }
  function apSave() {
    var posts = (state.postView && state.postView.posts) || [];
    var byId = {};
    posts.forEach(function (p) { byId[p.id] = p; });
    var order = Array.prototype.map.call($('apList').children, function (r) { return r.getAttribute('data-id'); });
    var was = posts.map(function (p) { return { id: p.id, position: p.position }; });
    var moves = order.map(function (id, i) { return { id: id, position: i }; })
      .filter(function (x) { return byId[x.id] && byId[x.id].position !== x.position; });
    if (!moves.length || order.join() === posts.map(function (p) { return p.id; }).join()) { window.ADspaceSheet.close(); return; }
    var btn = $('apSave'), m = $('apMsg');
    m.textContent = ''; m.className = 'msg ro-msg';
    btn.disabled = true;
    apWrite(moves).then(function (bad) {
      btn.disabled = false;
      if (bad) { m.textContent = bad; m.className = 'msg ro-msg err'; loadPosts(); return; }
      var moved = order.filter(function (id, i) { return posts[i] && posts[i].id !== id; }).length;
      logAction('post.edited', state.client.name + ' — ' + (state.batch.title || ''), 'Posts arranged: ' + moved + ' moved');
      window.ADspaceSheet.clean();
      window.ADspaceSheet.close();
      loadPosts();
      undoHere('Posts arranged.', function () {
        apWrite(was.filter(function (x) { return order.indexOf(x.id) !== -1; })).then(function (b) {
          if (b) msg('setMsg', b, 'err');
          else logAction('post.edited', state.client.name + ' — ' + (state.batch.title || ''), 'Posts arranged: order undone');
          loadPosts();
        }).catch(function (e) { msg('setMsg', (e && e.message) || 'Not saved.', 'err'); });
      }, $('postList'));
    }).catch(function (e) { btn.disabled = false; m.textContent = (e && e.message) || 'Not saved.'; m.className = 'msg ro-msg err'; });
  }
  /* Each post's own write, read back (a refused update answers no row). */
  function apWrite(rows) {
    return Promise.all(rows.map(function (x) {
      return db.from('posts').update({ position: x.position }).eq('id', x.id).select('id').then(function (r) {
        return r.error ? r.error.message : (r.data || []).length ? '' : 'Not saved. The database refused the request.';
      });
    })).then(function (said) { return said.filter(Boolean)[0] || ''; });
  }
  $('arrangePosts').addEventListener('click', function () {
    shutSetMenu();
    var posts = (state.postView && state.postView.posts) || [];
    if (posts.length < 2) return;
    apSheet();
    $('apMsg').textContent = '';
    $('apList').innerHTML = posts.map(function (p, i) {
      var name = MK.label(p) + (String(p.title || '').trim() ? ' · ' + p.title.trim() : '');
      return '<div class="ro-row ap-row" role="listitem" data-id="' + esc(p.id) + '">' +
        '<span class="ap-n">' + (i + 1) + '</span>' +
        '<span class="ap-thumb">' + ((p.media || [])[0] ? thumbOf(p.media[0]) : '') + '</span>' +
        '<span class="ro-name">' + esc(name) + ((p.media || []).length > 1 ? ' <span class="ap-meta">' + p.media.length + ' slides</span>' : '') + '</span>' +
        '<button class="iconbtn ro-grip" type="button" aria-label="Move ' + esc(name) + '" aria-keyshortcuts="ArrowUp ArrowDown">' + window.ADspaceIcons.glyph('handle') + '</button></div>';
    }).join('');
    window.ADspaceSheet.show(apBox, { opener: $('setMenuBtn') });
  });
  /* The set's content month: last month, this month and the next six, the
     month it holds, or Ad hoc; filed from and to (2026-10-10). */
  $('setMonth').addEventListener('click', function () {
    shutSetMenu();
    var b = state.batch, now = ymNow(), opts = [];
    for (var i = -1; i <= 6; i++) opts.push(ymAdd(now, i));
    if (b.period && opts.indexOf(b.period) < 0) opts.unshift(b.period);
    clientMonths(b.client_id).then(function (months) {
    window.ADspaceConfirm.ask({
      title: 'Content month', go: 'Save',
      field: { label: 'Month', required: false, choices: opts.map(function (m) {
        return [m, ymWord(m) + (!months || months[m] ? '' : ' · ' + window.ADspaceWords.line.notInWork)];
      }).concat([['', 'Ad hoc']]), value: b.period || '' }
    }, function (v) {
      var next = v || null;
      if ((b.period || null) === next) return;
      db.from('batches').update({ period: next, engagement_id: (next && months && months[next]) || null }).eq('id', b.id).select('id, period').then(function (r) {
        if (r.error) { msg('setMsg', r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
        logAction('set.month', state.client.name + ' — ' + b.title, 'Content month: ' + ymWord(b.period) + ' → ' + ymWord(next));
        b.period = next;
        paintSetHeader();
        msg('setMsg', 'Saved.', 'ok');
        loadBatches();
      }).catch(function (e) { msg('setMsg', (e && e.message) || String(e), 'err'); });
    });
    });
  });
  $('postBulkDone').addEventListener('click', function () { setPostPicking(false); });
  $('postBulkConfirm').addEventListener('click', bulkPostConfirm);
  $('postBulkReask').addEventListener('click', bulkPostReask);
  $('postBulkDelete').addEventListener('click', bulkPostDelete);
  $('postBulkAll').addEventListener('change', function () {
    var on = this.checked;
    state.postPick = {};
    if (on) (state.postShown || []).forEach(function (id) { state.postPick[id] = ++state.postPickN; });
    paintPostStages();
  });

  function savedRow(p, review, extra) {
    extra = extra || {};
    var row = document.createElement('div');
    row.className = 'saved';
    row.setAttribute('data-post', p.id);
    row.addEventListener('click', function (e) {
      if (!state.postPick || row.classList.contains('is-editing')) return;
      if (e.target.closest && e.target.closest('input, button, a, textarea, select, label, video')) return;
      var t = row.querySelector('.saved-pick input');
      if (!t) return;
      t.checked = !t.checked;
      t.dispatchEvent(new Event('change'));
    });
    var m = (p.media || [])[0] || {};
    var round = p.round || 1;
    /* A change after the client decided is the next round (the database
       keeps the one it replaces), so the edit form says so before it saves. */
    var decided = !!review;

    function paintRead() {
      row.classList.remove('is-editing');
      row.innerHTML =
        '<div class="saved-thumb">' +
          thumbOf(m) + '</div>' +
        /* The placement with the client's decision at the right of its line,
           then the file, then the copy: one row, and its acts in one ⋯
           (2026-09-28; the pencil and the bin had a line of their own). */
        '<div class="saved-body">' +
          '<span class="saved-top"><b>' + postName(p) + '</b>' + statusMark(review) + '</span>' +
          '<span class="saved-meta">' +
            (round > 1 ? '<span class="saved-round">Revision ' + round + '</span><span class="sep">·</span>' : '') +
            /* A video's number in the set, the one the cover's choice names. */
            ((extra.videos || []).filter(function (x) { return x.id === p.id; }).map(function (x) {
              return '<span>Video ' + x.n + '</span><span class="sep">·</span>';
            })[0] || '') +
            '<span class="spec">' + esc(fileLabel(m)) + '</span>' +
            /* Inside its video's card the cover needs no words for whose it is. */
            (p.platform === 'cover' && !extra.inPair ? '<span class="sep">·</span><span>' + esc(coverWord(p, extra.videos)) + '</span>' : '') +
            '</span>' +
          // A post with no copy yet says nothing rather than saying "No caption".
          ((p.caption || p.caption_zh)
            ? '<span class="muted">' + esc((p.caption || p.caption_zh).slice(0, 90)) + '</span>'
            : '') +
          (review && review.decision === 'changes' && review.note
            ? '<span class="saved-note"><span class="saved-note-who">' + esc([review.reviewer, ADspaceClock.date(review.created_at)].filter(Boolean).join(' \u00b7 ')) +
                ':</span> ' + esc(review.note) + '</span>' : '') +
          (review && review.decision === 'approved' && review.source === 'team'
            ? '<span class="saved-asked">Confirmed internally by ' + esc(review.reviewer || 'the team') + '</span>' : '') +
          /* The request this approval replaced, kept in sight. */
          (review && review.decision === 'approved' && extra.earlier
            ? '<span class="saved-asked">Earlier request: ' +
                esc([extra.earlier.note, extra.earlier.suggested_caption != null || extra.earlier.suggested_caption_zh != null ? 'caption edit' : '']
                  .filter(Boolean).join(' · ') || 'no note') + '</span>' : '') +
          suggestHtml(review) +
          /* What this round answers, while the client has not decided on it. */
          (!review && extra.asked && extra.asked.note
            ? '<span class="saved-asked">Asked: ' + esc(extra.asked.note) + '</span>' : '') +
          keptHtml(extra.kept) +
          (p.review_reset_note
            ? '<span class="saved-note is-warn">Sent back: ' + esc(p.review_reset_note) + '</span>'
            : '') +
        '</div>' +
        (state.postPick
          ? '<label class="saved-actions saved-pick"><input class="trow-pick" type="checkbox"' + (state.postPick[p.id] ? ' checked' : '') +
              ' aria-label="Select ' + esc(postName(p)) + '"></label>'
          : '<div class="saved-actions">' +
          '<button class="kmenu-btn" data-a="menu" type="button" aria-haspopup="true" aria-expanded="false" aria-label="More for ' + esc(postName(p)) + '">' + DOTS + '</button>' +
          '<div class="kmenu" data-menu hidden role="menu">' +
            '<button class="kmenu-item" data-g="2" data-a="edit" data-need="review.sets:work" type="button" role="menuitem">Edit</button>' +
            (p.platform === 'cover' && (extra.videos || []).length
              ? '<button class="kmenu-item" data-g="2" data-a="pair" data-need="review.sets:work" type="button" role="menuitem">Pair with video</button>' : '') +
            /* A carousel of two slides or more, not yet approved, is taken
               apart into a post a slide (QR, 2026-12-08). */
            ((p.media || []).length > 1 && (!review || review.decision !== 'approved')
              ? '<button class="kmenu-item" data-g="2" data-a="split" data-need="review.sets:work" type="button" role="menuitem">Split into posts</button>' : '') +
            /* The client said yes by word of mouth: the team approves the
               round on show for them (the user, 2026-10-01). Its way back is
               Revert confirmation; a client's own approval is asked again. */
            /* Only on a set the client can see: an unpublished one has
               nothing for them to have agreed to. */
            ((!review || review.decision !== 'approved') && state.batch && state.batch.published
              ? '<button class="kmenu-item" data-g="4" data-a="confirm" data-need="review.sets:work" type="button" role="menuitem">Confirm internally</button>' : '') +
            /* The client's changes sent on WhatsApp, kept on the post they
               are about (the content loop, 2026-11-10). */
            (!review && state.batch && state.batch.published
              ? '<button class="kmenu-item" data-g="4" data-a="changes" data-need="review.sets:work" type="button" role="menuitem">Add changes</button>' : '') +
            (review && review.decision === 'approved' && review.source === 'team'
              ? '<button class="kmenu-item" data-g="4" data-a="unconfirm" data-need="review.sets:work" type="button" role="menuitem">Revert confirmation</button>' : '') +
            (review && review.decision === 'approved' && review.source !== 'team'
              ? '<button class="kmenu-item" data-g="3" data-a="reask" data-need="review.sets:work" type="button" role="menuitem">Request re-approval</button>' : '') +
            '<button class="kmenu-item is-danger" data-g="6" data-a="del" data-need="review.sets:manage" type="button" role="menuitem">Delete</button>' +
          '</div>' +
        '</div>');

      /* Picking (Select posts, 2026-10-07): the row is ticked, not acted on. */
      row.classList.toggle('is-picking', Boolean(state.postPick));
      row.classList.toggle('is-picked', Boolean(state.postPick && state.postPick[p.id]));
      if (state.postPick) {
        var tick = row.querySelector('.saved-pick input');
        tick.addEventListener('change', function () {
          if (!state.postPick) return;
          /* Each tick keeps its turn: a carousel's slides follow it. */
          if (tick.checked) state.postPick[p.id] = ++state.postPickN; else delete state.postPick[p.id];
          row.classList.toggle('is-picked', tick.checked);
          paintPostBulk();
        });
        return;
      }

      var mbtn = row.querySelector('[data-a="menu"]'), menu = row.querySelector('[data-menu]');
      /* A change asked for is answered by an edit, so Edit stands on the row
         while it waits, and leaves the ⋯ (an act is offered once). */
      if (review && review.decision === 'changes' && needOk('review.sets:work')) {
        var inMenu = menu.querySelector('[data-a="edit"]');
        if (inMenu) inMenu.remove();
        row.querySelector('.saved-body').insertAdjacentHTML('beforeend', '<button class="btn btn-sm saved-edit" data-a="edit" data-need="review.sets:work" type="button" ' +
          'aria-label="Edit ' + esc(postName(p)) + '">Edit</button>');
      }
      /* A ⋯ whose every item is withheld is not drawn (2026-10-14). */
      if (!menuLive(menu)) { mbtn.remove(); menu.remove(); mbtn = null; }
      if (mbtn) mbtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.hidden;
        shutPostMenus();
        if (!open) return;
        menu.hidden = false;
        mbtn.setAttribute('aria-expanded', 'true');
        window.ADspaceMenu.place(mbtn, menu);
      });
      var editBtn = row.querySelector('[data-a="edit"]');
      if (editBtn) editBtn.addEventListener('click', function () { shutPostMenus(); paintEdit(); });
      /* A cover's video, chosen again or cleared: the client's page shows the
         two as one card with a tab each. Not a revision: the file is the same. */
      var splitBtn = row.querySelector('[data-a="split"]');
      if (splitBtn) splitBtn.addEventListener('click', function () { shutPostMenus(); postSplit(p); });
      var pairBtn = row.querySelector('[data-a="pair"]');
      if (pairBtn) pairBtn.addEventListener('click', function () {
        shutPostMenus();
        /* A video another cover already holds is not offered: the client's
           page shows one cover a reel, so a second would stand alone there. */
        var holder = extra.holder || {};
        var choices = [['', 'No video']].concat((extra.videos || []).filter(function (x) {
          return !holder[x.id] || holder[x.id] === p.id;
        }).map(function (x) { return [x.id, x.label]; }));
        window.ADspaceConfirm.ask({
          title: 'Pair with video',
          body: 'The client sees the cover and its video as one card, each decided on its own.',
          go: 'Save',
          field: { label: 'Video', choices: choices, value: p.cover_for || '', required: false }
        }, function (val) {
          var to = (val && typeof val === 'object' ? val[0] : val) || null;
          db.from('posts').update({ cover_for: to }).eq('id', p.id).select('id').then(function (res) {
            if (res.error) { msg('setMsg', res.error.message, 'err'); return; }
            if (!(res.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
            logAction('post.edited', state.client.name + ' — ' + (state.batch.title || ''),
              'Cover image: ' + (to ? 'paired with ' + coverWord({ cover_for: to }, extra.videos).replace(/^Cover for /, '') : 'unpaired'));
            msg('setMsg', 'Saved.', 'ok');
            loadPosts();
          }).catch(function (e) { msg('setMsg', (e && e.message) || 'Not saved.', 'err'); });
        });
      });

      /* Accepting the client's copy is an edit after their decision, so the
         database makes it the next round and keeps this one. */
      var accept = row.querySelector('[data-a="accept"]');
      if (accept) accept.addEventListener('click', function () {
        var patch = {};
        if (review.suggested_caption != null) patch.caption = review.suggested_caption;
        if (review.suggested_caption_zh != null) patch.caption_zh = review.suggested_caption_zh;
        accept.disabled = true;
        db.from('posts').update(patch).eq('id', p.id).select('id').then(function (res) {
          accept.disabled = false;
          if (res.error) { msg('setMsg', res.error.message, 'err'); return; }
          if (!(res.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
          logAction('post.edited', state.client.name + ' — ' + (state.batch.title || ''),
            postName(p) + ': caption accepted from ' + (review.reviewer || 'the client'));
          loadPosts();
          /* The way back, over the posts, where it happened (2026-10-14). */
          var before = { caption: p.caption == null ? null : p.caption, caption_zh: p.caption_zh == null ? null : p.caption_zh };
          var back = {};
          Object.keys(patch).forEach(function (k) { back[k] = before[k]; });
          /* Undo puts back the caption and the round the client decided
             on (2026-10-15): the round is the database's to set, so it goes
             through `review_caption_undo`; a database without it restores
             the caption alone, as before. */
          var wasRound = p.round || 1;
          undoHere(postName(p) + ': caption accepted.', function () {
            var done = function () {
              logAction('post.edited', state.client.name + ' \u2014 ' + (state.batch.title || ''), postName(p) + ': accepted caption undone');
              loadPosts();
            };
            var plain = function () {
              return db.from('posts').update(back).eq('id', p.id).select('id').then(function (res2) {
                if (res2.error || !(res2.data || []).length) { msg('setMsg', 'Not undone. The database refused the request.', 'err'); return; }
                done();
              });
            };
            db.rpc('review_caption_undo', { p_post: p.id, p_round: wasRound,
              p_caption: 'caption' in back ? back.caption : (p.caption == null ? null : p.caption),
              p_caption_zh: 'caption_zh' in back ? back.caption_zh : (p.caption_zh == null ? null : p.caption_zh) }).then(function (r3) {
              if (r3.error && /PGRST202|Could not find the function/i.test((r3.error.code || '') + ' ' + (r3.error.message || ''))) return plain();
              var d3 = r3.data || {};
              if (r3.error || d3.error) {
                msg('setMsg', d3.error === 'moved' ? 'Not undone. The post has changed since the caption was accepted.' :
                  d3.error === 'denied' ? 'Not undone. The database refused the request.' : 'Not undone. ' + ((r3.error && r3.error.message) || d3.error), 'err');
                return;
              }
              done();
            }).catch(function (e) { msg('setMsg', (e && e.message) || 'Not undone.', 'err'); });
          }, $('postStages'));
        }).catch(function (e) { accept.disabled = false; msg('setMsg', (e && e.message) || 'Not saved.', 'err'); });
      });

      /* Confirm internally asks first, because the client's page will name
         who; Revert confirmation is the way back and never asks. */
      var conf = row.querySelector('[data-a="confirm"]');
      if (conf) conf.addEventListener('click', function () {
        shutPostMenus();
        window.ADspaceConfirm.ask({
          title: 'Confirm internally',
          body: postName(p) + ' is approved on the client\u2019s behalf. Their review page reads Confirmed by ' +
            ((state.client && state.client.name) || 'the client') + '.',
          go: 'Confirm'
        }, function () {
          db.rpc('review_confirm', { p_post: p.id }).then(function (res) {
            var d = (res && res.data) || {};
            if (res.error || d.error) { msg('setMsg', confirmSaid(res.error ? res.error.message : d.error), 'err'); return; }
            /* The way back stands at the post, where it happened
               (2026-10-20, REV-8); a post the stage strip no longer shows
               takes it in the set's line. */
            loadPosts(function () {
              var back = function () {
                db.rpc('review_revert_confirm', { p_post: p.id }).then(function (res2) {
                  var d2 = (res2 && res2.data) || {};
                  if (res2.error || d2.error) { msg('setMsg', confirmSaid(res2.error ? res2.error.message : d2.error), 'err'); return; }
                  loadPosts();
                });
              };
              var at = document.querySelector('#postList .saved[data-post="' + p.id + '"]');
              undoHere(postName(p) + ' confirmed internally.', back, at || $('setMsg'));
            });
          }).catch(function (e) { msg('setMsg', confirmSaid((e && e.message) || String(e)), 'err'); });
        });
      });
      var chg = row.querySelector('[data-a="changes"]');
      if (chg) chg.addEventListener('click', function () {
        shutPostMenus();
        window.ADspaceConfirm.ask({
          title: 'Add changes',
          body: 'The client\u2019s review page will show Changes requested with these words.',
          field: { label: 'Changes', rows: 4, need: 'Enter the changes.' },
          go: 'Save'
        }, function (note) {
          db.rpc('review_record_changes', { p_post: p.id, p_note: note }).then(function (res) {
            var d = (res && res.data) || {};
            if (res.error || d.error) { msg('setMsg', confirmSaid(res.error ? res.error.message : d.error), 'err'); return; }
            loadPosts(function () {
              var back = function () {
                db.rpc('review_revert_confirm', { p_post: p.id }).then(function (res2) {
                  var d2 = (res2 && res2.data) || {};
                  if (res2.error || d2.error) { msg('setMsg', confirmSaid(res2.error ? res2.error.message : d2.error), 'err'); return; }
                  loadPosts();
                  if (state.batch) loadSetTasks(state.batch);
                });
              };
              /* The task following the post has moved with it. */
              if (state.batch) loadSetTasks(state.batch);
              var at = document.querySelector('#postList .saved[data-post="' + p.id + '"]');
              undoHere(postName(p) + ': changes added.', back, at || $('setMsg'));
            });
          }).catch(function (e) { msg('setMsg', confirmSaid((e && e.message) || String(e)), 'err'); });
        });
      });
      var unconf = row.querySelector('[data-a="unconfirm"]');
      if (unconf) unconf.addEventListener('click', function () {
        shutPostMenus();
        db.rpc('review_revert_confirm', { p_post: p.id }).then(function (res) {
          var d = (res && res.data) || {};
          if (res.error || d.error) { msg('setMsg', confirmSaid(res.error ? res.error.message : d.error), 'err'); return; }
          msg('setMsg', 'Confirmation reverted.', 'ok');
          loadPosts();
        }).catch(function (e) { msg('setMsg', confirmSaid((e && e.message) || String(e)), 'err'); });
      });

      /* The client reads this, so it is a note and not a value: it opens under
         the control that sends it rather than in a browser window over the
         post it is about. */
      var reask = row.querySelector('[data-a="reask"]');
      if (reask) reask.addEventListener('click', function () {
        shutPostMenus();
        if (reask._ask) { reask._ask.open(); return; }
        /* The note opens under the post it is about, not inside the menu. */
        reask._ask = window.ADspaceAsk.note(row.querySelector('.saved-body'), {
          label: 'Reason', send: 'Request re-approval',
          placeholder: 'The client reads this.',
          save: function (why) {
            db.from('posts').update({
              review_reset_at: new Date().toISOString(),
              review_reset_note: why
            }).eq('id', p.id).select('id').then(function (r) {
              if (r.error) { msg('setMsg', r.error.message, 'err'); return; }
              if (!(r.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
              logAction('reapproval.requested',
                state.client.name + ' — ' + postName(p), why);
              msg('setMsg', 'Re-approval requested.', 'ok');
              loadPosts();
            });
          }
        });
        reask._ask.open();
      });
      var delBtn = row.querySelector('[data-a="del"]');
      if (delBtn) delBtn.addEventListener('click', function () {
        shutPostMenus();
        window.ADspaceConfirm.ask({
          title: 'Delete',
          body: postName(p) + ' will be removed from the client\'s review page, with its approval record. '
              + 'This cannot be undone.',
          go: 'Delete',
          tone: 'danger'
        }, function () {
          // Same as the set above: the answer was thrown away entirely here, so a
          // refused delete repainted the list with the post still in it.
          db.from('posts').delete().eq('id', p.id).select('id').then(function (r) {
            if (r.error) { msg('setMsg', r.error.message, 'err'); return; }
            if (!(r.data || []).length) {
              msg('setMsg', 'Not deleted. The database refused the request.', 'err');
              return;
            }
            logAction('post.deleted',
              state.client.name + ' — ' + state.batch.title, postName(p));
            loadPosts(); loadBatches();
          });
        });
      });
    }

    var editMedia = null;

    function paintEdit() {
      row.classList.add('is-editing');
      var current = (p.platform || 'instagram') + ':' + (p.format || 'feed');
      var opts = PLACEMENTS.map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === current ? ' selected' : '') + '>' +
          o[1] + '</option>';
      }).join('');

      row.innerHTML =
        '<div class="saved-thumb">' +
          thumbOf(m) + '</div>' +
        '<div class="saved-body">' +
          '<div class="draft-top">' +
            '<select class="select" data-f="placement" aria-label="Placement">' + opts + '</select>' +
            '<span class="filetag">' + esc(fileLabel(m)) + '</span>' +
          '</div>' +
          (current.indexOf('xhs') === 0
            ? '<input class="input" data-f="title" placeholder="Note title 标题" value="' +
              esc(p.title || '') + '">' : '') +
          '<textarea class="textarea" data-f="caption" placeholder="Caption" aria-label="Caption">' +
            esc(p.caption || '') + '</textarea>' +
          /* One caption a post (2026-10-10); a Chinese caption kept from
             before stays editable where one is held. */
          (String(p.caption_zh || '').trim()
            ? '<textarea class="textarea" data-f="caption_zh" placeholder="中文文案" aria-label="中文 caption">' +
              esc(p.caption_zh || '') + '</textarea>' : '') +
          capButton() +
          /* The revised file goes in here; it stays on this device until
             Save, like every other file picked in this section. */
          '<label class="saved-file"><span>Replace file</span>' +
            '<input class="input" type="file" data-f="file" multiple accept="' + API.uploadAccept(['image', 'video']) + '"></label>' +
          (decided ? '<span class="saved-asked">Saves as revision ' + (round + 1) + '.</span>' : '') +
          '<div class="changebox-actions">' +
            '<button class="btn btn-primary btn-sm" data-a="save" type="button">Save</button>' +
            '<button class="btn btn-sm" data-a="cancel" type="button">Cancel</button>' +
          '</div>' +
        '</div>';

      var mediaCopy = editMedia || JSON.parse(JSON.stringify(p.media || []));
      editMedia = mediaCopy;
      if (mediaCopy.length > 1) {
        var sbody = row.querySelector('.saved-body');
        var sstrip = slidesNode(mediaCopy, function () { paintEdit(); });
        sbody.insertBefore(sstrip, sbody.children[1] || null);
      }

      row.querySelector('[data-a="cancel"]').addEventListener('click', function () {
        editMedia = null;
        paintRead();
      });
      var capw = row.querySelector('[data-f="capwrite"]');
      var aiCap = false;
      if (capw) capw.addEventListener('click', function () {
        var capEl = row.querySelector('[data-f="caption"]');
        var titleNow = row.querySelector('[data-f="title"]');
        writeCaption({ btn: capw, placement: row.querySelector('[data-f="placement"]').value,
          title: titleNow ? titleNow.value : (p.title || ''), notesKey: p.id,
          now: { caption: capEl.value },
          put: function (w) {
            capEl.value = w.caption || '';
            aiCap = !!w.ai;
            capEl.dispatchEvent(new Event('input', { bubbles: true }));
            return capw.closest('.capwrite');
          } });
      });
      row.querySelector('[data-a="save"]').addEventListener('click', function () {
        /* A caption written with AI is declared read first (2026-10-10). */
        if (aiCap && String(row.querySelector('[data-f="caption"]').value || '').trim() && window.ADspaceConfirm.ai) {
          window.ADspaceConfirm.ai.declare('caption', 'Confirm and save', function () { savePost(true); });
          return;
        }
        savePost(false);
      });
      function savePost(declared) {
        var parts = row.querySelector('[data-f="placement"]').value.split(':');
        var titleEl = row.querySelector('[data-f="title"]');
        var zhField = row.querySelector('[data-f="caption_zh"]');
        var patch = {
          platform: parts[0],
          format: parts[1],
          title: titleEl ? (titleEl.value.trim() || null) : p.title,
          caption: row.querySelector('[data-f="caption"]').value || null,
          media: mediaCopy
        };
        if (zhField) patch.caption_zh = zhField.value || null;
        var picked = Array.prototype.slice.call(row.querySelector('[data-f="file"]').files || []);
        var saveBtn = row.querySelector('[data-a="save"]');
        saveBtn.disabled = true;
        saveBtn.textContent = picked.length ? 'Uploading…' : 'Saving…';
        /* A replaced file is sent at Save, then the row points at storage. */
        var upload = !picked.length ? Promise.resolve(null) : Promise.all(picked.map(function (raw) {
          return fitImage(raw, raw.name).then(function (f) { return probe(f).then(function (info) {
            return storeFile(f).then(function (url) {
              return storePoster(info.poster).then(function (poster) {
                return { url: url, type: info.isVideo ? 'video' : 'image', width: info.width || null,
                         height: info.height || null, mime: info.mime || f.type || null, poster: poster };
              });
            });
          }); });
        }));
        var moved = [];
        upload.then(function (fresh) {
          if (fresh) patch.media = fresh;
          /* What this save changes, read before it is sent. */
          moved = Object.keys(patch).filter(function (k) {
            return JSON.stringify(patch[k] == null ? null : patch[k]) !== JSON.stringify(p[k] == null ? null : p[k]);
          });
          return db.from('posts').update(patch).eq('id', p.id).select('id');
        }).then(function (res) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save';
          if (res.error) { msg('setMsg', res.error.message, 'err'); return; }
          if (!(res.data || []).length) { msg('setMsg', 'Not saved. The database refused the request.', 'err'); return; }
          /* Which fields changed, so the row says what was edited. */
          logAction('post.edited', state.client.name + ' — ' + (state.batch.title || ''),
            postName(p) + ': ' + (moved.length ? moved.map(function (k) { return k === 'media' ? 'file' : k; }).join(', ') : 'no change') +
            (decided && moved.some(function (k) { return ['media', 'caption', 'caption_zh', 'title'].indexOf(k) > -1; })
              ? ' · revision ' + (round + 1) : '') +
            (declared ? ' · caption written with AI, read and confirmed' : ''));
          editMedia = null;
          msg('setMsg', 'Post updated.', 'ok');
          loadPosts();
        }).catch(function (e) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save';
          msg('setMsg', 'Not saved. ' + ((e && e.message) || 'The upload failed.'), 'err');
        });
      }
    }

    paintRead();
    return row;
  }

  /* ---- Short Links -------------------------------------------------------
     This list is live: the link host is a Cloudflare Worker (workers/links/)
     that reads it one slug at a time through link_resolve, so a row saved here
     redirects as soon as it is saved and a row paused here stops redirecting.
     The page used to carry a "Not live yet." line under the table; the Worker
     is deployed, so that line would now be a standing fact that is false.

     The host is one value in js/config.js, read here and written into the
     field's prefix, because it was typed into this file and into the console's
     markup and the two could disagree. The old link host is retired (2026-11-26). This value decides what the next link is built with. */
  var LINK_HOST = AGENCY.link_domain;
  if ($('slugPrefix')) $('slugPrefix').textContent = LINK_HOST + '/';
  /* The host a link redirects from is a standing fact about the route, so it
     is the quiet line under the register: the team asked where these links
     live, and the field's prefix is only on screen while one is being added.
     the old link host is named because the QR codes printed before this portal
     encode it whole and keep working. */
  /* Both hosts open, because the fastest way to know a redirector is alive is
     to follow it, and the bare host answers rather than refusing: the Worker
     sends it to the website, since somebody who types it has half a URL. Drawn
     the way the Register's routenote draws /verify: the outlined chip inline
     in its sentence, in a new tab (no underlined words, 2026-09-28). */
  /* the old link host is retired (the user, 2026-11-26), so the line names the
     one host that redirects. */
  if ($('linkNote')) $('linkNote').innerHTML = 'Short links redirect from ' + hostLink(LINK_HOST) + '.';
  function hostLink(h) {
    return '<a class="plink" href="https://' + esc(h) + '" target="_blank" rel="noopener">' + esc(h) + '</a>';
  }
  var links = [], linksRead = false, linksWait = [];
  /* Every colleague's namecard slug answers on the links host too, so the
     list shows them beside the links, taken (the user, 2026-10-07: which
     slugs are in use). Null where the read failed. */
  var cards = [];
  /* The addresses the links host answers by itself (2026-10-14; the user:
     "there should have a place to see all {link host}/{slugs}"): a
     client's review link (/r/), Video Scripts (/s/), a campaign's creator
     selection (/c/) and a creator's own page (/p/), each the key its long
     link carries. Each is read only where the colleague may open its
     section; `false` where not read, null where the read failed. */
  var SYS = [
    { key: 'r', name: 'Content Review', need: ['review', 'view'], label: 'Client' },
    { key: 's', name: 'Video Scripts', need: ['scripts', 'view'], label: 'Client' },
    { key: 'c', name: 'Creator selection', need: ['campaigns.campaigns', 'view'], label: 'Campaign' },
    { key: 'p', name: 'Creator pages', need: ['campaigns.creators', 'view'], label: 'Creator' }
  ];
  var sys = {};
  var editingSlug = null;
  /* Each link's visits in the last 30 days (SHORT LINK CLICKS, 2026-11-27),
     by slug; null where the read failed, and then no count is drawn. */
  var clicks = {};

  // What a slug may be: the part after the slash, and safe in a URL as typed.
  function slugOk(s) { return /^[a-z0-9][a-z0-9._-]{2,79}$/.test(s); }

  // People paste the whole short link as often as they type the slug alone.
  function cleanSlug(s) {
    return String(s == null ? '' : s).trim()
      .replace(/^https?:\/\//i, '').replace(/^[^/]*\//, '')
      .replace(/^\/+|\/+$/g, '').toLowerCase();
  }
  /* Returns '' for anything that is not plausibly a destination. Without the
     hostname check, a stray line like "BROKEN LINE ONLY" in a pasted export
     parses as the slug "broken" pointing at "https://LINE", and a bad row
     imports silently instead of being reported. */
  function cleanTarget(u) {
    var v = String(u == null ? '' : u).trim();
    if (!v) return '';
    if (/^https?:\/\//i.test(v)) return v;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+([:/?#]|$)/i.test(v) ? 'https://' + v : '';
  }
  function shortUrl(slug) { return 'https://' + LINK_HOST + '/' + slug; }

  function loadLinks() {
    var box = $('linkList');
    box.innerHTML = '<div class="empty">Loading…</div>';
    var left = 3, failed = null;
    var settle = function () {
      if (--left) return;
      if (failed) {
        links = [];
        if (linksWait.splice(0).length) msg(listMsg(), 'Could not load the links. Please try again.', 'err');
        box.innerHTML = '<div class="softpanel"><div class="errline">' +
          '<b>Could not load the links.</b><span>' + esc(failed) + '</span>' +
          '<button class="btn btn-sm" data-a="retry" type="button">Try again</button>' +
          '</div></div>';
        box.querySelector('[data-a="retry"]').addEventListener('click', loadLinks);
        $('linkCount').textContent = '';
        return;
      }
      paintLinks();
      linksRead = true;
      linksWait.splice(0).forEach(function (f) { f(); });
    };
    db.from('links').select('*, clients(name), campaigns(title)').order('slug').then(function (r) {
      if (r.error) failed = r.error.message; else links = r.data || [];
      settle();
    }).catch(function (e) { failed = String((e && e.message) || e); settle(); });
    db.from('link_clicks').select('slug, n').gte('day', window.ADspaceClock.addDays(window.ADspaceClock.today(), -29)).then(function (r) {
      clicks = r.error ? null : {};
      if (clicks) (r.data || []).forEach(function (k) { clicks[k.slug] = (clicks[k.slug] || 0) + Number(k.n || 0); });
      settle();
    }).catch(function () { clicks = null; settle(); });
    db.from('team_members').select('id, name, card_slug, card_key, card_on, active').order('card_slug')
      .then(function (r) {
        cards = r.error ? null : (r.data || []).filter(function (t) { return t.card_slug; });
        settle();
      }).catch(function () { cards = null; settle(); });
    SYS.forEach(function (g) {
      sys[g.key] = false;
      if (!may(g.need[0], g.need[1])) return;
      left++;
      sysRead(g.key).then(function (rows) { sys[g.key] = rows; settle(); })
        .catch(function () { sys[g.key] = null; settle(); });
    });
  }
  function sysRead(k) {
    var origin = location.origin;
    var who = function (c) { return c ? (c.client_code ? c.client_code + ' · ' : '') + (c.name || '') : ''; };
    var take = function (q, map) {
      return q.then(function (r) { if (r.error) throw r.error; return (r.data || []).map(map).filter(Boolean); });
    };
    if (k === 'r') {
      return take(db.from('clients').select('id, name, client_code, access_token, review_hidden, stage').eq('stage', 'active'), function (c) {
        if (!c.access_token || c.review_hidden) return null;
        return { slug: 'r/' + c.access_token, url: origin + '/review/?k=' + c.access_token, label: who(c) };
      });
    }
    if (k === 's') {
      /* The key is withheld from the table; script_links() answers it for
         the clients the colleague may see at Video Scripts. */
      return db.rpc('script_links').then(function (r) {
        if (r.error || !r.data || r.data.error) throw r.error || new Error((r.data && r.data.error) || 'refused');
        return (r.data.links || []).filter(function (c) { return c.key; }).map(function (c) {
          return { slug: letterOf('script') + '/' + c.key, url: origin + '/script/?k=' + c.key, label: who(c) };
        });
      });
    }
    if (k === 'c') {
      return take(db.from('campaigns').select('id, title, access_token, state, clients(name, client_code)'), function (c) {
        if (!c.access_token || c.state === 'draft') return null;
        return { slug: letterOf('campaign') + '/' + c.access_token, url: origin + '/creators/?k=' + c.access_token,
                 label: (c.title || 'Untitled campaign') + (c.clients ? ' · ' + c.clients.name : ''), off: c.state === 'completed' ? 'Completed' : '' };
      });
    }
    return take(db.from('creators').select('id, name, access_code, active').not('access_code', 'is', null), function (c) {
      if (!c.access_code) return null;
      var code = String(c.access_code).toLowerCase();
      return { slug: 'p/' + code, url: origin + '/creator/?k=' + code, label: c.name || '', off: c.active === false ? 'Inactive' : '' };
    });
  }
  function sysShown(k) {
    var q = $('linkSearch').value.trim().toLowerCase();
    return (sys[k] || []).filter(function (x) {
      return !q || (x.slug + ' ' + x.label).toLowerCase().indexOf(q) > -1;
    }).sort(function (a, b) { return a.label.localeCompare(b.label); });
  }

  /* A slug is looked at far more often than it is changed, so the list is a
     table with columns rather than fifty bordered cards each holding the same
     four icons. Copy is the everyday action and stays on the row; the rest
     move into the ⋯, where this portal already puts a rare or destructive
     one. */
  function linkShown() {
    var q = $('linkSearch').value.trim().toLowerCase();
    return links.filter(function (l) {
      if (!q) return true;
      return (l.slug + ' ' + (l.target_url || '') + ' ' + (l.title || '') + ' ' +
        ((l.clients && l.clients.name) || '') + ' ' + ((l.campaigns && l.campaigns.title) || ''))
        .toLowerCase().indexOf(q) > -1;
    });
  }
  function cardShown() {
    var q = $('linkSearch').value.trim().toLowerCase();
    return (cards || []).filter(function (t) {
      return !q || (t.card_slug + ' ' + (t.name || '')).toLowerCase().indexOf(q) > -1;
    });
  }

  function paintLinks() {
    var box = $('linkList');
    var shown = linkShown();
    var cshown = cardShown();
    /* A namecard's slug is a short link on the same host, so it counts. */
    var total = links.length + (cards || []).length;
    var count = shown.length + cshown.length;
    SYS.forEach(function (g) { total += (sys[g.key] || []).length; count += sysShown(g.key).length; });
    var filtered = count !== total;

    $('linkCount').textContent = !total ? '' :
      (filtered ? count + ' of ' + total
                : total + (total === 1 ? ' link' : ' links'));

    box.innerHTML = '';
    /* A failed read of the cards is said, never drawn as none. */
    var cardsFailed = function () {
      SYS.forEach(function (g) {
        if (sys[g.key] !== null) return;
        var f = document.createElement('div');
        f.className = 'softpanel';
        f.innerHTML = '<div class="errline"><b>Could not load the ' + esc(g.name) + ' links.</b>' +
          '<button class="btn btn-sm" data-a="retry" type="button">Try again</button></div>';
        f.querySelector('[data-a="retry"]').addEventListener('click', loadLinks);
        box.appendChild(f);
      });
      if (cards !== null) return;
      var fail = document.createElement('div');
      fail.className = 'softpanel';
      fail.innerHTML = '<div class="errline"><b>Could not load the namecards.</b>' +
        '<button class="btn btn-sm" data-a="retry" type="button">Try again</button></div>';
      fail.querySelector('[data-a="retry"]').addEventListener('click', loadLinks);
      box.appendChild(fail);
    };
    if (!total) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline">' +
        '<b>No short links.</b>' +
        '<button class="btn btn-sm" data-a="first" type="button">Add link</button>' +
        '</div></div>';
      box.querySelector('[data-a="first"]').addEventListener('click', function () { openLinkForm(null, this); });
      cardsFailed();
      return;
    }
    if (!count) {
      box.innerHTML = '<div class="softpanel"><div class="emptyline">' +
        '<b>No matches.</b><button class="btn btn-sm" data-a="clear" type="button">Clear filters</button>' +
        '</div></div>';
      box.querySelector('[data-a="clear"]').addEventListener('click', function () {
        $('linkSearch').value = '';
        paintLinks();
      });
      cardsFailed();
      return;
    }

    /* Live links and paused ones, a card each, the shape every directory in
       this console takes; Paused stays shut by default and a filter opens
       both. No Status column: Live is true of nearly every row, so the
       heading stood over a cell that was empty almost always and read as
       something broken. The exception is named beside the slug, the way the
       rate card names an inactive service. */
    var GRP = window.ADspaceGroup;
    var liveRows = shown.filter(function (l) { return l.active !== false; });
    var pausedRows = shown.filter(function (l) { return l.active === false; });
    /* The colleagues' namecards sit between, open: their slugs are taken
       while the card answers, and while it is off or its colleague stood
       down (the trigger still refuses them to a new link). */
    [['live', 'Live', liveRows, false, 'Label', 'links', linkRow],
     ['cards', 'Namecards', cshown, false, 'Colleague', 'namecards', cardRow],
     ['paused', 'Paused', pausedRows, true, 'Label', 'links', linkRow]].concat(SYS.map(function (g) {
      /* The portal's own addresses come after, shut until opened: each is
         the key a client's or a creator's link carries, never typed here. */
      return ['sys-' + g.key, g.name, sysShown(g.key), true, g.label, g.key === 'p' ? 'creators' : 'links', sysRow];
    })).forEach(function (g) {
      if (!g[2].length) return;
      box.appendChild(GRP.section({
        route: 'links', key: g[0], name: g[1], count: g[2].length,
        shut: !filtered && GRP.shut('links', g[0], g[3], g[2].length === count),
        table: function () {
          var table = GRP.table('link-row', ['Short link', 'Destination', g[4], '']);
          GRP.more(table, g[2], 30, g[5], g[6]);
          return table;
        }
      }));
    });
    cardsFailed();
  }

  /* A colleague's namecard: its slug, the card's own address it answers
     with, and whose it is. Edited in Team or My namecard, never here, so
     the row copies and opens and holds no ⋯. */
  function cardRow(t) {
    var off = !t.active || t.card_on === false;
    var url = window.ADspaceCard ? window.ADspaceCard.link(t.card_key)
      : location.origin + '/card/?k=' + encodeURIComponent(t.card_key || '');
    var row = document.createElement('div');
    row.className = 'link-row is-card' + (off ? ' is-off' : '');
    row.innerHTML =
      '<span class="link-slug">/' + esc(t.card_slug) +
        (!t.active ? ' <span class="tone is-off">Inactive</span>' : off ? ' <span class="tone is-off">Card off</span>' : '') + '</span>' +
      '<span class="link-target">' + esc(url) + '</span>' +
      '<span class="link-label">' + esc(t.name || '') + '</span>' +
      '<span class="link-act">' +
        iconBtn('copy', 'copy', 'Copy short link') +
        (off ? '' : '<a class="iconbtn" data-a="open" href="' + esc(url) + '" target="_blank" rel="noopener" title="Open namecard" aria-label="Open namecard">' +
          window.ADspaceIcons.glyph('out') + '</a>') +
      '</span>';
    row.querySelector('[data-a="copy"]').addEventListener('click', function (e) {
      window.ADspaceCopy.to(e.currentTarget, shortUrl(t.card_slug));
    });
    return row;
  }

  /* An address the links host answers by itself: copied and opened here,
     changed where its record is (Reset link), so no ⋯. */
  function sysRow(x) {
    var row = document.createElement('div');
    row.className = 'link-row is-card is-sys' + (x.off ? ' is-off' : '');
    row.innerHTML =
      '<span class="link-slug">/' + esc(x.slug) + (x.off ? ' <span class="tone is-off">' + esc(x.off) + '</span>' : '') + '</span>' +
      '<span class="link-target">' + esc(x.url) + '</span>' +
      '<span class="link-label">' + esc(x.label) + '</span>' +
      '<span class="link-act">' +
        iconBtn('copy', 'copy', 'Copy short link') +
        '<a class="iconbtn" data-a="open" href="' + esc(x.url) + '" target="_blank" rel="noopener" title="Open" aria-label="Open">' +
          window.ADspaceIcons.glyph('out') + '</a>' +
      '</span>';
    row.querySelector('[data-a="copy"]').addEventListener('click', function (e) {
      window.ADspaceCopy.to(e.currentTarget, shortUrl(x.slug));
    });
    return row;
  }

  /* The label, then whose link it is and its visits in the last 30 days
     (SHORT LINK CLICKS, 2026-11-27). */
  function linkMeta(l) {
    var n = clicks && clicks[l.slug] != null ? clicks[l.slug] : (clicks ? 0 : null);
    return [l.title || '', (l.campaigns && l.campaigns.title) || (l.clients && l.clients.name) || '',
      n == null ? '' : n + (n === 1 ? ' visit' : ' visits') + ' in 30 days'].filter(Boolean).join(' \u00b7 ');
  }
  function linkRow(l) {
      var off = l.active === false;
      var row = document.createElement('div');
      row.className = 'link-row' + (off ? ' is-off' : '');
      row.innerHTML =
        // Live is true of nearly every row, so only the exception is named,
        // and it is named beside the thing it is true of.
        /* A paused link stands in the Paused card, which says it once
           (2026-10-27, LNK-10). */
        '<span class="link-slug">/' + esc(l.slug) + '</span>' +
        '<span class="link-target">' + esc(l.target_url || '') + '</span>' +
        '<span class="link-label">' + esc(linkMeta(l)) + '</span>' +
        '<span class="link-act">' +
          iconBtn('copy', 'copy', 'Copy short link') +
          /* Open tests the link as a person meets it, as a namecard's row
             does (LNK-2, 2026-10-22). */
          '<a class="iconbtn" data-a="open" href="' + esc(shortUrl(l.slug)) + '" target="_blank" rel="noopener" title="Open" aria-label="Open">' +
            window.ADspaceIcons.glyph('out') + '</a>' +
          iconBtn('qr',   'qr',   'QR codes') +
          linkMenuHtml(off) +
        '</span>';

      row.querySelector('[data-a="copy"]').addEventListener('click', function (e) {
        window.ADspaceCopy.to(e.currentTarget, shortUrl(l.slug));
      });
      row.querySelector('[data-a="qr"]').addEventListener('click', function () { openQr(l); });
      wireLinkActs(row, l, null);
      return row;
  }
  /* A link's ⋯, the one copy: the Short Links list and a client record's
     Short links part draw it (EVERY RECORD HAS ITS MENU). */
  function linkMenuHtml(off) {
    /* Every item here changes the link, so the ⋯ is drawn at Work, as
       each item is (a View group was offered Edit, audit 2026-10-03). */
    return '<button class="kmenu-btn" data-a="menu" data-need="links:work" type="button" aria-label="More actions" aria-expanded="false">' + DOTS + '</button>' +
      '<div class="kmenu" data-menu hidden>' +
        '<button class="kmenu-item" data-g="2" data-a="edit" data-need="links:work" type="button" role="menuitem">Edit</button>' +
        /* Live is a lifecycle flag flipped once in the life of a row, so
           it is a chip on the row and an item here, never a field in the
           form and never a select on every line — the shape a rate card
           line and a colleague already take. It was neither for months:
           the register banded Live and Paused and the delete sheet said
           "pause it instead", with nothing anywhere that could. */
        '<button class="kmenu-item" data-g="5" data-a="live" data-need="links:work" type="button" role="menuitem">' +
          (off ? 'Resume' : 'Pause') + '</button>' +
        '<button class="kmenu-item is-danger" data-g="6" data-a="del" data-need="links:manage" type="button" role="menuitem">Delete</button>' +
      '</div>';
  }
  /* `at` is where a link's acts answer outside the Short Links list: its
     message line (`msg`), and `done` once the link changed. */
  var linkAt = null;
  function listMsg() { return (linkAt && linkAt.msg) || 'linkListMsg'; }
  function linkChanged() { loadLinks(); if (linkAt && linkAt.done) linkAt.done(); }
  function wireLinkActs(row, l, at) {
    var off = l.active === false;
    var go = function (fn) { return function () { shutLinkMenus(); linkAt = at; fn(); }; };
    row.querySelector('[data-a="edit"]').addEventListener('click', go(function () {
      /* The clash check reads every link: Edit waits for the list. */
      if (linksRead) editLink(l); else { linksWait.push(function () { editLink(l); }); loadLinks(); }
    }));
    row.querySelector('[data-a="live"]').addEventListener('click', go(function () { setLinkLive(l, off); }));
    row.querySelector('[data-a="del"]').addEventListener('click', go(function () { removeLink(l); }));
    wireLinkMenu(row);
  }
  function linkMenu(host, l, at) {
    host.insertAdjacentHTML('beforeend', '<span class="team-act pr-act">' + linkMenuHtml(l.active === false) + '</span>');
    wireLinkActs(host, l, at || null);
  }

  function shutLinkMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('#linkList .kmenu, #crmShortLinks .kmenu'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('#linkList .kmenu-btn, #crmShortLinks .kmenu-btn'), function (b) {
      b.setAttribute('aria-expanded', 'false');
    });
  }
  function wireLinkMenu(row) {
    var btn = row.querySelector('[data-a="menu"]');
    var menu = row.querySelector('[data-menu]');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      shutLinkMenus();
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) window.ADspaceMenu.place(btn, menu);
    });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#linkList .kmenu, #linkList .kmenu-btn, #crmShortLinks .kmenu, #crmShortLinks .kmenu-btn')) shutLinkMenus();
  });
  window.ADspaceMenu.onScroll(shutLinkMenus);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutLinkMenus(); });

  function openLinkForm(link, opener) {
    if (!link) linkAt = null;
    editingSlug = link ? link.slug : null;
    $('linkFormTitle').textContent = link ? 'Edit short link' : 'Add link';
    $('saveLink').textContent = link ? 'Save' : 'Add link';  // a new record's sheet reads as the bar (2026-11-03)
    $('newSlug').value = link ? link.slug : '';
    $('newTarget').value = link ? (link.target_url || '') : '';
    $('newLinkLabel').value = link ? (link.title || '') : '';
    ownerChoices(link ? (link.campaign_id ? 'campaign:' + link.campaign_id : link.client_id ? 'client:' + link.client_id : '') : '');
    msg('linkMsg', '');
    /* The portal's one form sheet, so it opens over the register rather than
       unfolding above it, and nothing inside takes focus: a field taking
       focus on a phone raises the keyboard and zooms the page past the rest
       of the form. */
    window.ADspaceSheet.show($('addLinkBox'), { opener: opener || null });
  }
  /* Whose link it is (SHORT LINK CLICKS, 2026-11-27): a client, or one of
     the clients' campaigns, which makes the link its client's too. The
     choices are the clients and campaigns this colleague may read; one
     they may not keeps its place so a save never clears it. */
  function ownerChoices(want) {
    var sel = $('newLinkOwner');
    if (!sel) return;
    sel.innerHTML = '<option value="">Not set</option>';
    sel.value = '';
    var keep = function () {
      if (want && !sel.querySelector('option[value="' + want + '"]')) {
        var o = document.createElement('option'); o.value = want; o.textContent = 'Unchanged'; o.setAttribute('data-kept', '');
        sel.appendChild(o);
      }
      sel.value = want || '';
    };
    Promise.all([
      may('clients', 'view') ? db.from('clients').select('id, name, stage').order('name') : Promise.resolve({ data: [] }),
      may('campaigns.campaigns', 'view') ? db.from('campaigns').select('id, title, clients(name)').order('created_at', { ascending: false }) : Promise.resolve({ data: [] })
    ]).then(function (r) {
      var add = function (label, rows) {
        if (!rows.length) return;
        var g = document.createElement('optgroup'); g.label = label;
        rows.forEach(function (x) { var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; g.appendChild(o); });
        sel.appendChild(g);
      };
      /* A lead is not yet a client: its links wait until it is one. */
      add('Clients', ((r[0] && !r[0].error && r[0].data) || []).filter(function (c) { return c.stage !== 'lead'; })
        .map(function (c) { return ['client:' + c.id, c.name || '']; }));
      add('Campaigns', ((r[1] && !r[1].error && r[1].data) || []).map(function (c) {
        return ['campaign:' + c.id, (c.title || 'Untitled campaign') + (c.clients && c.clients.name ? ' \u00b7 ' + c.clients.name : '')];
      }));
      keep();
    }).catch(keep);
  }
  function shutLinkForm() {
    if (window.ADspaceSheet.isOpen($('addLinkBox'))) window.ADspaceSheet.close();
    else $('addLinkBox').hidden = true;
    editingSlug = null; msg('linkMsg', '');
  }

  function editLink(l) { openLinkForm(l); }

  function removeLink(l) {
    window.ADspaceConfirm.ask({
      title: 'Delete',
      body: 'Anywhere /' + l.slug + ' is already printed, posted or sent stops working. '
          + 'To turn it off and keep it, pause it instead. This cannot be undone.',
      go: 'Delete',
      tone: 'danger',
      field: { label: 'Type the short link to confirm', placeholder: l.slug, match: l.slug, need: 'Type the short link to confirm.', mismatch: 'The short link does not match.' }
    }, function () {
      db.from('links').delete().eq('slug', l.slug).select('slug').then(function (r) {
        if (r.error) { msg(listMsg(), r.error.message, 'err'); return; }
        if (!(r.data || []).length) { msg(listMsg(), 'Not deleted. The database refused the request.', 'err'); return; }
        logAction('shortlink.deleted', '/' + l.slug, l.target_url || '');
        linkChanged();
      });
    });
  }

  /* Pausing stops a link somebody has already printed, so it says what it
     costs before it goes; resuming is the way back and the way back never
     asks. The write takes `.select('id')`, because a policy can refuse an
     update and PostgREST answers a refused one with no error at all — a
     repaint over a row that has not changed is indistinguishable from a page
     that did not repaint. */
  function setLinkLive(l, live) {
    var run = function () {
      db.from('links').update({ active: !!live }).eq('slug', l.slug).select('slug')
        .then(function (r) {
          if (r.error) { msg(listMsg(), r.error.message, 'err'); return; }
          if (!r.data || !r.data.length) {
            msg(listMsg(), 'Not saved. The database refused the request.', 'err');
            return;
          }
          /* `shortlink.updated`, not a tag of its own: pausing is a change to
             the link, the record already names that, and a new tag would have
             to be added to `ACTION_LABEL` and to `activity_section()` in SQL
             in the same breath or it lands in the record with no word and no
             section. What happened is the detail. */
          logAction('shortlink.updated', '/' + l.slug, live ? 'Resumed' : 'Paused');
          /* The row leaves the card somebody was looking at, and Paused is
             shut by default and empties itself, so a pause would otherwise
             take the row off the screen with nothing saying where it went.
             The card it moves into is opened, and the fold is remembered the
             way any other fold is: somebody who has just paused a link is
             somebody who wants that card open. */
          window.ADspaceGroup.keep('links', live ? 'live' : 'paused', false);
          /* An earlier act's line (… added.) gives way to this one
             (2026-10-20, LNK-1). */
          var at = linkAt;
          msg(listMsg(), '');
          linkChanged();
          /* The way back where it happened (ux-audit LNK-7, 2026-10-14). */
          if (!live) undoHere('/' + l.slug + ' paused.', function () { linkAt = at; setLinkLive(l, true); }, $(listMsg()));
        });
    };
    if (live) { run(); return; }
    window.ADspaceConfirm.ask({
      title: 'Pause',
      body: '/' + l.slug + ' stops redirecting, wherever it is already printed, '
          + 'posted or sent. Resume turns it back on.',
      go: 'Pause',
      tone: 'warn'
    }, run);
  }

  $('showAddLink').addEventListener('click', function () { openLinkForm(null, this); });
  $('cancelAddLink').addEventListener('click', shutLinkForm);
  /* The close mark in the sheet's head is the same way back as Cancel. */
  if ($('linkClose')) $('linkClose').addEventListener('click', shutLinkForm);
  $('linkSearch').addEventListener('input', paintLinks);

  /* A refusal marks the field it names and takes the focus there (2026-10-27,
     LNK-9: focus stayed on Create, no field marked). */
  function linkBad(id, text) {
    msg('linkMsg', text, 'err');
    var f = $(id);
    if (f) { f.setAttribute('aria-invalid', 'true'); f.setAttribute('aria-describedby', 'linkMsg'); f.focus(); }
  }
  ['newSlug', 'newTarget'].forEach(function (id) {
    if ($(id)) $(id).addEventListener('input', function () { this.removeAttribute('aria-invalid'); });
  });
  $('saveLink').addEventListener('click', function () {
    var slug = cleanSlug($('newSlug').value);
    var target = cleanTarget($('newTarget').value);
    ['newSlug', 'newTarget'].forEach(function (id) { $(id).removeAttribute('aria-invalid'); });
    if (!slug)       { linkBad('newSlug', 'Enter the short link.'); return; }
    if (!slugOk(slug)) {
      linkBad('newSlug', 'Use at least three characters: lowercase letters, digits, dots, dashes or underscores.');
      return;
    }
    if (!target) {
      linkBad('newTarget', $('newTarget').value.trim()
        ? 'Enter a web address.'
        : 'Enter the destination.');
      return;
    }

    // Renaming a slug is a new row plus a delete, so catch the collision first.
    var clash = links.filter(function (l) { return l.slug === slug && l.slug !== editingSlug; });
    if (clash.length) { linkBad('newSlug', '/' + slug + ' is already in use. Choose another short link.'); return; }
    if ((cards || []).some(function (t) { return t.card_slug === slug; })) {
      linkBad('newSlug', '/' + slug + ' is a colleague\'s namecard. Choose another short link.'); return;
    }

    var owner = String(($('newLinkOwner') && $('newLinkOwner').value) || '').split(':');
    var body = {
      slug: slug, target_url: target,
      title: $('newLinkLabel').value.trim() || null,
      created_by: actor || null,
      client_id: owner[0] === 'client' ? owner[1] : null,
      campaign_id: owner[0] === 'campaign' ? owner[1] : null
    };
    /* Unchanged: an owner this colleague may not read stays as it was. */
    var was0 = links.filter(function (l) { return l.slug === editingSlug; })[0];
    if (was0 && $('newLinkOwner') && $('newLinkOwner').selectedOptions[0] && $('newLinkOwner').selectedOptions[0].hasAttribute('data-kept')) {
      body.client_id = was0.client_id || null; body.campaign_id = was0.campaign_id || null;
    }
    var was = editingSlug;
    var go = this;
    /* The press answers on the button while the write is out, and a write
       that never answers is said, never left as a sheet that did nothing
       (ux-audit LNK-4, 2026-10-14). */
    go.disabled = true;

    db.from('links').upsert(body, { onConflict: 'slug' }).then(function (r) {
      go.disabled = false;
      if (r.error) {
        if (/slug-taken/.test(r.error.message)) linkBad('newSlug', '/' + slug + ' is a colleague\'s namecard.');
        else msg('linkMsg', r.error.message, 'err');
        return;
      }
      if (was && was !== slug) {
        /* The old address goes once the new one stands; a refusal leaves
           both live, so it is said rather than left (audit, 2026-10-03). */
        db.from('links').delete().eq('slug', was).select('slug').then(function (d) {
          linkChanged();
          if (d.error || !(d.data || []).length) msg(listMsg(), 'Not deleted. The database refused the request.', 'err');
        }).catch(function () { linkChanged(); });
      } else {
        linkChanged();
      }
      logAction(was ? 'shortlink.updated' : 'shortlink.created', '/' + slug, target);
      shutLinkForm();
      /* The result where the list is (ux-audit LNK-6, 2026-10-14). */
      msg(listMsg(), '/' + slug + (was ? ' saved.' : ' added.'), 'ok');
    }).catch(function () {
      go.disabled = false;
      msg('linkMsg', 'Not saved. The connection was lost. Please try again.', 'err');
    });
  });

  /* ---- QR codes ----------------------------------------------------------
     A QR is a picture of a URL. Once printed it decodes to that URL forever,
     so there is no revoking the image. Each code therefore carries its own
     identity and the redirector is what turns a revoked one away:

         https://{old link host}/<slug>?q=<code>

     One slug can hold several, so a single placement can be pulled without
     taking the rest of the campaign down with it. The encoded text never
     changes for a given code, which is what makes the picture permanent. */
  var qrLink = null;
  var qrCodes = [];

  function qrUrl(slug, code) { return shortUrl(slug) + '?q=' + code; }

  function makeCode() {
    var a = new Uint8Array(5);
    crypto.getRandomValues(a);
    return Array.from(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  /* Draws into a fresh element every time. qrcodejs appends rather than
     replaces, so reusing a node stacks images on top of each other. */
  function drawQr(box, text, size) {
    box.innerHTML = '';
    if (!window.QRCode) {
      box.innerHTML = '<span class="muted">QR codes could not be loaded. Refresh the page.</span>';
      return;
    }
    new window.QRCode(box, {
      text: text, width: size, height: size,
      correctLevel: window.QRCode.CorrectLevel.H
    });
  }

  /* Print wants far more than the screen does, so the file is rendered at a
     size nobody has to look at, off screen, and thrown away after. */
  function downloadQr(slug, code, label) {
    var tmp = document.createElement('div');
    tmp.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(tmp);
    drawQr(tmp, qrUrl(slug, code), 1024);
    setTimeout(function () {
      var canvas = tmp.querySelector('canvas');
      var img = tmp.querySelector('img');
      var data = canvas ? canvas.toDataURL('image/png') : (img && img.src);
      if (data) {
        var a = document.createElement('a');
        a.href = data;
        a.download = 'qr-' + slug + (label ? '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '') + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      tmp.remove();
    }, 120);
  }

  function openQr(l) {
    qrLink = l;
    $('qrHeading').textContent = 'QR codes for /' + l.slug;
    $('qrLabel').value = '';
    msg('qrMsg', '');
    $('qrSheet').hidden = false;
    loadQrs();
  }
  function shutQr() { $('qrSheet').hidden = true; qrLink = null; }
  $('qrSheetClose').addEventListener('click', shutQr);
  $('qrSheet').addEventListener('click', function (e) {
    if (e.target === $('qrSheet')) shutQr();
  });

  function loadQrs() {
    var box = $('qrList');
    box.innerHTML = '<div class="empty">Loading…</div>';
    db.from('link_qrs').select('*').eq('slug', qrLink.slug)
      .order('created_at').then(function (r) {
        if (r.error) {
          box.innerHTML = '<div class="empty">QR codes could not be loaded. Refresh the page.</div>';
          return;
        }
        qrCodes = r.data || [];
        paintQrs();
      });
  }

  /* The timestamp is the database's to set, so a row that has not been read
     back yet simply has none. Saying nothing beats saying "Invalid Date". */
  function made(value, prefix) {
    if (!value) return '';
    var w = ADspaceClock.date(value);
    return w ? prefix + w : '';
  }

  function paintQrs() {
    var box = $('qrList');
    box.innerHTML = '';
    if (!qrCodes.length) {
      box.innerHTML = '<div class="empty">No codes.</div>';
      return;
    }
    qrCodes.forEach(function (q) {
      var card = document.createElement('div');
      card.className = 'qrrow' + (q.active ? '' : ' is-off');
      card.innerHTML =
        '<div class="qrrow-img"></div>' +
        '<div class="qrrow-body">' +
          '<b>' + esc(q.label || 'Untitled code') + '</b>' +
          (q.active ? '' : '<span class="tone is-off" style="margin-left:8px">Revoked</span>') +
          '<span class="qrrow-url">' + esc(qrUrl(q.slug, q.code)) + '</span>' +
          '<span class="muted">' +
            [made(q.created_at, 'Created '), made(q.revoked_at, 'revoked ')]
              .filter(Boolean).join(' · ') +
          '</span>' +
          '<div class="qrrow-acts">' +
            '<button class="btn btn-sm" data-q="dl" type="button">Download</button>' +
            '<button class="btn btn-sm" data-q="copy" type="button">Copy link</button>' +
            /* Red words on the tonal button, a width with its pair
               (2026-10-20, LNK-2). */
            '<button class="btn btn-sm' + (q.active ? ' btn-danger' : '') +
              '" data-q="toggle" data-need="links:work" type="button">' + (q.active ? 'Revoke' : 'Restore') + '</button>' +
          '</div>' +
        '</div>';
      drawQr(card.querySelector('.qrrow-img'), qrUrl(q.slug, q.code), 132);
      card.querySelector('[data-q="dl"]').addEventListener('click', function () {
        downloadQr(q.slug, q.code, q.label);
      });
      card.querySelector('[data-q="copy"]').addEventListener('click', function (e) {
        window.ADspaceCopy.to(e.currentTarget, qrUrl(q.slug, q.code));
      });
      card.querySelector('[data-q="toggle"]').addEventListener('click', function () { toggleQr(q); });
      box.appendChild(card);
    });
  }

  function toggleQr(q) {
    var next = !q.active;
    function save() {
      db.from('link_qrs').update({ active: next, revoked_at: next ? null : new Date().toISOString() })
        .eq('code', q.code).select('code').then(function (r) {
          if (r.error) { msg('qrMsg', r.error.message, 'err'); return; }
          if (!(r.data || []).length) { msg('qrMsg', 'Not saved. The database refused the request.', 'err'); return; }
          logAction(next ? 'qr.restored' : 'qr.revoked', '/' + q.slug, q.label || q.code);
          loadQrs();
        });
    }
    /* Reinstating asks nothing: it is the way back from this, and a way back
       that asks first is one more thing between somebody and the correction. */
    if (next) { save(); return; }
    window.ADspaceConfirm.ask({
      title: 'Revoke',
      body: 'Scans of ' + (q.label || 'this code') + ' no longer open the link. '
          + '/' + q.slug + ' keeps working, and the code can be restored here.',
      go: 'Revoke',
      tone: 'warn'
    }, save);
  }

  $('qrNew').addEventListener('click', function () {
    if (!qrLink) return;
    var row = {
      code: makeCode(), slug: qrLink.slug,
      label: ($('qrLabel').value || '').trim() || null,
      active: true,
      created_by: actor || null
    };
    var go = this;
    go.disabled = true;
    db.from('link_qrs').insert(row).then(function (r) {
      go.disabled = false;
      if (r.error) { msg('qrMsg', r.error.message, 'err'); return; }
      logAction('qr.created', '/' + qrLink.slug, row.label || row.code);
      $('qrLabel').value = '';
      msg('qrMsg', '');
      loadQrs();
    }).catch(function () {
      go.disabled = false;
      msg('qrMsg', 'Not saved. The connection was lost. Please try again.', 'err');
    });
  });

  /* A sheet like Add link (ux-audit LNK-3, 2026-10-14): it opens over the
     register and its card takes focus, never the box (the phone's keyboard). */
  function shutImport() {
    if (window.ADspaceSheet.isOpen($('importBox'))) window.ADspaceSheet.close();
    else $('importBox').hidden = true;
  }
  $('showImport').addEventListener('click', function () {
    msg('importMsg', '');
    window.ADspaceSheet.show($('importBox'), { opener: this });
  });
  $('cancelImport').addEventListener('click', shutImport);
  $('importClose').addEventListener('click', shutImport);

  /* A paste from Rebrandly is a slug, a destination, and sometimes a name.
     Splitting on tab, comma or a run of spaces covers every export shape
     without asking anyone to reformat fifty rows by hand. */
  function parseImport(text) {
    var rows = [], bad = [];
    String(text || '').split(/\r?\n/).forEach(function (line, i) {
      var raw = line.trim();
      if (!raw) return;
      var parts = raw.split(/\t|\s*,\s*|\s{2,}|\s+/);
      var slug = cleanSlug(parts.shift());
      var target = cleanTarget(parts.shift());
      var title = parts.join(' ').trim();
      if (!slug || !slugOk(slug) || !target) { bad.push(i + 1); return; }
      rows.push({ slug: slug, target_url: target, title: title || null, created_by: actor || null });
    });
    return { rows: rows, bad: bad };
  }

  $('runImport').addEventListener('click', function () {
    var parsed = parseImport($('importText').value);
    if (!parsed.rows.length) {
      msg('importMsg', 'Nothing to import. Each line needs a short link and a destination.', 'err');
      return;
    }
    // Last one wins, so a list with a repeated slug still imports cleanly.
    var seen = {};
    parsed.rows.forEach(function (r) { seen[r.slug] = r; });
    var rows = Object.keys(seen).map(function (k) { return seen[k]; });

    msg('importMsg', 'Importing ' + rows.length + '…');
    var go = this;
    go.disabled = true;
    db.from('links').upsert(rows, { onConflict: 'slug' }).then(function (r) {
      go.disabled = false;
      if (r.error) { msg('importMsg', r.error.message, 'err'); return; }
      logAction('shortlink.imported', rows.length + ' links', '');
      var note = 'Imported ' + rows.length + (rows.length === 1 ? ' link.' : ' links.');
      if (parsed.bad.length) {
        note += ' ' + parsed.bad.length + (parsed.bad.length === 1 ? ' line is' : ' lines are') +
                ' left in the box: each needs a short link and a destination.';
      }
      /* What was skipped stays in the box to be put right; the rest went. */
      var lines = String($('importText').value || '').split(/\r?\n/);
      $('importText').value = parsed.bad.map(function (n) { return lines[n - 1]; }).join('\n');
      loadLinks();
      /* Every line taken: the sheet shuts and the list says so. A line
         skipped keeps the sheet open on the lines it names. */
      if (parsed.bad.length) { msg('importMsg', note, 'warn'); return; }
      shutImport();
      msg('linkListMsg', note, 'ok');
    }).catch(function () {
      go.disabled = false;
      msg('importMsg', 'Not imported. The connection was lost. Please try again.', 'err');
    });
  });

  /* Every ⋯ in the console shuts on a press outside a menu, its head or a
     row's acts, on Escape and on a scroll that carried it from its button
     (js/campaigns.js held this for every section until it was fetched only
     for Creator Campaigns; ON DEMAND, 2026-11-22). The account menu and the
     bell keep their own. Registered last here, so it runs where it did. */
  function shutMenus() {
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu:not(.acct-menu):not(.notif-menu)'), function (m) { m.hidden = true; });
    Array.prototype.forEach.call(document.querySelectorAll('.kmenu-btn'), function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.kcard-head, .kmenu, .team-act')) shutMenus();
  });
  window.ADspaceMenu.onScroll(shutMenus);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shutMenus(); });
  /* The emailed code asked again of the person signed in, for an act that
     needs a fresh proof (an HR form's download, adding a passkey): sent to
     their sign-in address, typed back, the session proved again. Resolves
     null once proved, 'cancelled', or the words to show. */
  function reprove(email, why) {
    var db = window.ADspaceAPI && window.ADspaceAPI.client;
    return new Promise(function (resolve) {
      if (!db || !email) { resolve('Not sent. Please try again in a minute.'); return; }
      db.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } }).then(function (r) {
        if (r && r.error) { resolve('Not sent. Please try again in a minute.'); return; }
        var settled = false;
        window.ADspaceConfirm.ask({
          title: 'Verification code', go: 'Verify', wait: true,
          body: 'A code was sent to ' + email + '. ' + why,
          field: { label: 'Code', code: true, need: 'Enter the code from the email.' },
          no: function () { if (!settled) resolve('cancelled'); }
        }, function (v) {
          var code = String(v || '').replace(/\D/g, '');
          if (code.length !== window.ADspaceOtp.digits()) return Promise.resolve('Enter the code from the email.');
          return db.auth.verifyOtp({ email: email, token: code, type: 'email' }).then(function (x) {
            if (x && x.error) return 'The code is incorrect or has expired. Please request a new code.';
            settled = true; resolve(null); return '';
          });
        });
      }).catch(function () { resolve('Not sent. Please try again in a minute.'); });
    });
  }
  window.ADspaceAdmin.reprove = reprove;
  window.ADspaceAdmin.shutMenus = shutMenus;

  /* A box that takes an NRIC or a passport (`data-nric`): digits alone are
     laid out 900101-01-1234 as typed and on leaving, a letter left as typed
     (QR, 2026-12-09). */
  function nricFix(el, whole) {
    var v = el.value, next = v;
    if (whole) next = window.ADspaceWords.nric(v.trim());
    else if (/^[\d\s-]*$/.test(v)) {
      var d = v.replace(/\D/g, '').slice(0, 12);
      next = d.length > 8 ? d.slice(0, 6) + '-' + d.slice(6, 8) + '-' + d.slice(8) : d.length > 6 ? d.slice(0, 6) + '-' + d.slice(6) : d;
    }
    if (next === v) return;
    var end = el.selectionStart == null || el.selectionStart === v.length;
    el.value = next;
    try { if (end && document.activeElement === el) el.setSelectionRange(next.length, next.length); } catch (e) {}
  }
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('input[data-nric]') && !e.isComposing && !/^delete/.test(e.inputType || '')) nricFix(el, false);
  }, true);
  document.addEventListener('focusout', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('input[data-nric]')) nricFix(el, true);
  }, true);
})();

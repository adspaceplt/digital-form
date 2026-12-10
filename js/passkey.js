/* ADspacePasskey — signing in to the console with a passkey, and keeping
 * your own passkeys (asked for by the user on 2026-09-26: "we all using mac").
 *
 * A passkey is Touch ID, Face ID or the device password standing in for the
 * emailed code: no email to wait for, nothing to type, and nothing a phishing
 * page can reuse, because the browser only offers it to the portal's domain.
 * The email stays the way in for a new colleague and for a new device, so
 * this is a second button on the sign-in card and never a replacement.
 *
 * Supabase holds the passkeys (Authentication > Passkeys); nothing about them
 * is stored in the portal's own tables. The page never sees a secret: the
 * browser signs a challenge the server issued and the server checks it.
 *
 *   ADspacePasskey.on      whether this browser and this library can use one
 *   ADspacePasskey.first() the passkey-first cover, where this browser last
 *                          signed in with a passkey
 *   ADspacePasskey.open()  the Passkeys sheet, from the account menu
 *   ADspacePasskey.offer() the reminder after a sign-in, to a colleague with
 *                          no passkey (passkey_reminder)
 *   ADspacePasskey.mine(n) how many passkeys the signed-in person holds
 *   ADspacePasskey.prove() a passkey that proves the signed-in person, and
 *                          never signs anybody else in
 */
(function () {
  'use strict';

  var API = window.ADspaceAPI;
  var db = API && API.client;
  var $ = function (id) { return document.getElementById(id); };
  var esc = window.ADspaceWords.esc;

  /* The library that knows passkeys is 2.117 and later; a browser with no
     WebAuthn has nothing to offer. Where either is missing the button and
     the menu item stay hidden, and the email is the way in as it always was. */
  var on = Boolean(db && db.auth && typeof db.auth.signInWithPasskey === 'function' &&
    db.auth.passkey && window.PublicKeyCredential);


  /* The browser's and the server's answers, in our words. Pressing Cancel in
     the system's own passkey prompt is a decision, not a fault, so it says
     nothing at all. */
  function cancelled(err) {
    var code = String(err.code || ''), name = String((err.cause && err.cause.name) || err.name || '');
    return code === 'ERROR_CEREMONY_ABORTED' || /NotAllowedError|AbortError/.test(name) ||
      /not allowed|timed out|cancel/i.test(String(err.message || ''));
  }
  function said(err, act) {
    var m = String(err.message || ''), code = String(err.code || '');
    var name = String((err.cause && err.cause.name) || err.name || '');
    if (/does not support WebAuthn/i.test(m)) return 'This browser cannot use passkeys. Use your email.';
    if (err.status === 404 || /disabled|not enabled/i.test(m + ' ' + code)) {
      return 'Passkeys are not switched on. Use your email.';
    }
    if (/InvalidStateError/.test(name)) return 'This device already has a passkey for you.';
    if (/captcha/i.test(m + ' ' + code)) return window.ADspaceWords.en.captcha;
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a few minutes.';
    if (act === 'in' && /(credential|passkey)/i.test(m + ' ' + code) && /not found|unknown|invalid|no /i.test(m + ' ' + code)) {
      return 'This passkey is not recognised. Sign in with your email, then add it again.';
    }
    return act === 'in' ? 'Not signed in. Please try again.' : 'Not added. Please try again.';
  }
  function say(id, text, tone) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (text ? ' ' + (tone || 'err') : '');
  }

  // ---- Sign in ------------------------------------------------------------
  /* One sign-in with a passkey, from whichever button asked (Use passkey
     beside Continue, or Use passkey on the passkey-first cover). */
  function signInFrom(b) {
    b.disabled = true;
    say('authMsg', '');
    /* The captcha guards this door as it guards the email: where Supabase
       asks for one, the challenge is only issued with a token. */
    var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options(b, {}) : Promise.resolve({});
    go.then(function (o) {
      return db.auth.signInWithPasskey({ options: o.captchaToken ? { captchaToken: o.captchaToken } : {} });
    }).then(function (r) {
      b.disabled = false;
      if (r && r.error) { if (!cancelled(r.error)) say('authMsg', said(r.error, 'in')); return; }
      /* The console draws itself from the auth event, as after a code. */
      window.ADspaceSignin.signedIn('passkey');
    }, function (e) {
      b.disabled = false;
      if (!e || !cancelled(e)) say('authMsg', 'Not signed in. Please try again.');
    });
  }

  /* Passkey first (the user, 2026-12-02): where this browser last signed in
     with a passkey (`ADspaceSignin.lastWay`), the cover says Welcome back.
     over one row: Use email instead and Use passkey. Use email instead grows
     into the email box in place while Use passkey becomes Continue
     (js/form.js §11, the one copy of the move); Escape, or the box left
     empty, puts the row back. Continue sends the code as the email
     step's own Continue does. Every other browser meets the email step
     unchanged. */
  var inBtn = $('authPasskey');
  var firstBtn = $('authPkGo');
  var row = $('authPkStep');
  var pkEmail = $('authPkEmail');
  var ASK_WORDS = $('authSent') ? $('authSent').textContent : '';
  var filling = false;
  function first() {
    if (!firstBtn || !$('authEmailStep')) return;
    var pk = on && window.ADspaceSignin && window.ADspaceSignin.lastWay &&
      window.ADspaceSignin.lastWay() === 'passkey' && $('authCodeStep').hidden && $('authBack').hidden;
    row.hidden = !pk;
    $('authEmailStep').hidden = pk || !$('authCodeStep').hidden;
    if (pk) $('authSent').textContent = 'Welcome back.';
    else if ($('authSent').textContent === 'Welcome back.') $('authSent').textContent = ASK_WORDS;
  }
  if (inBtn && on) {
    inBtn.hidden = false;
    if (window.ADspaceSignin) window.ADspaceSignin.lastUsed({ email: $('authSend'), passkey: inBtn });
    inBtn.addEventListener('click', function () { signInFrom(inBtn); });
  }
  /* Autofill starts when the person first reaches for an email box (its
     security check is asked only then, never on a load). */
  [$('authEmail'), pkEmail].forEach(function (box) {
    if (!box || !on) return;
    ['focus', 'pointerdown'].forEach(function (ev) {
      box.addEventListener(ev, function () { if (!filling) { filling = true; autofill(false); } });
    });
  });
  if (firstBtn && row && on) {
    firstBtn.addEventListener('click', function () { signInFrom(firstBtn); });
    /* The row is js/form.js §11's: Use email instead grows into the box,
       Use passkey becomes Continue; Escape, or the box left empty, puts the
       row back, and Enter presses Continue. */
    window.ADspaceForm.grow({ host: row, opener: $('authUseEmail'), field: pkEmail, act: $('authPkSend'),
      onOpen: function () { say('authMsg', ''); } });
    /* Continue is the email step's own: the address goes into its box and
       its Continue sends the code, the code step following as ever. */
    $('authPkSend').addEventListener('click', function () {
      var v = pkEmail.value.trim();
      if (!v) { pkEmail.focus(); return; }
      if (!window.ADspaceWords.emailOk(v)) { say('authMsg', window.ADspaceWords.en.checkEmail); pkEmail.focus(); return; }
      $('authEmail').value = v;
      $('authSend').click();
    });
    first();
  }

  /* Passkey autofill (WebAuthn conditional mediation): where the browser
     offers it, the email box lists this device's passkeys for the portal
     (`autocomplete="email webauthn"`), and choosing one signs in. The call
     waits until a passkey is chosen; a modal one (either button) cancels
     it, which says nothing. A challenge that expired while it waited is
     asked again, once. */
  function autofill(again) {
    var P = window.PublicKeyCredential;
    if (!on || !$('authEmail') || !P || typeof P.isConditionalMediationAvailable !== 'function') return;
    P.isConditionalMediationAvailable().then(function (yes) {
      if (!yes) return;
      var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options($('authSend'), {}) : Promise.resolve({});
      return go.then(function (o) {
        var opt = { mediation: 'conditional' };
        if (o && o.captchaToken) opt.captchaToken = o.captchaToken;
        return db.auth.signInWithPasskey({ options: opt });
      }).then(function (r) {
        if (r && r.error) {
          if (!again && /challenge_expired/.test(String(r.error.code || '') + ' ' + String(r.error.message || ''))) { autofill(true); return; }
          if (!cancelled(r.error)) say('authMsg', said(r.error, 'in'));
          return;
        }
        if (r && r.data && r.data.session) window.ADspaceSignin.signedIn('passkey');
      });
    }).catch(function () {});
  }

  // ---- Proving it is you --------------------------------------------------
  /* A fresh proof for the person already signed in, for a page that asks
     for one (My performance). Supabase has one passkey ceremony, the
     sign-in: the browser offers every passkey this device holds for the
     portal, whichever account it belongs to, and the session is replaced by
     that account's before the call returns. On 2026-09-27 a test account
     pressed Unlock, Touch ID offered the work account's passkey, and the
     console carried on as the work account over the test account's menus.
     So a proof is three rules:
       - it is offered only to a person with a passkey of their own (`mine`);
       - the console holds its auth events while it runs (`ADspaceAdmin.hold`);
       - an answer for anybody else is revoked on this device at once, the
         person's own session is put back, and the refusal is named. Where it
         cannot be put back, the console signs out rather than carry on as
         somebody else.
     The server's lock is unchanged: it reads the proof in the session's own
     token, so a proof only ever opens the reviews of whoever made it. */
  function mine(then) {
    if (!on) { then(0); return; }
    db.auth.passkey.list().then(function (r) {
      then(r && !r.error && Array.isArray(r.data) ? r.data.length : 0);
    }).catch(function () { then(0); });
  }
  function whoOf(s) {
    var u = s && s.user;
    return u ? String(u.id || u.email || '').toLowerCase() : '';
  }
  var ELSE = 'That passkey belongs to another account. Use your own passkey or an emailed code.';
  function prove(o) {
    var hold = window.ADspaceAdmin && window.ADspaceAdmin.hold;
    var before = null, holding = false;
    var release = function () { if (holding && hold) { holding = false; hold(false); } };
    db.auth.getSession().then(function (r) {
      before = r && r.data && r.data.session;
      if (!before) return { error: { message: 'Auth session missing!' } };
      var go = window.ADspaceCaptcha ? window.ADspaceCaptcha.options(o.button, {}) : Promise.resolve({});
      return go.then(function (c) {
        if (hold) { holding = true; hold(true); }
        return db.auth.signInWithPasskey({ options: c && c.captchaToken ? { captchaToken: c.captchaToken } : {} });
      });
    }).then(function (r) {
      if (r && r.error) { release(); o.failed(r.error, cancelled(r.error)); return; }
      var after = r && r.data && r.data.session;
      if (after && whoOf(after) === whoOf(before)) { release(); o.done(); return; }
      /* Somebody else's passkey: that session ends on this device only (the
         person it belongs to stays signed in everywhere else), and the one
         that was here comes back. */
      return db.auth.signOut({ scope: 'local' }).catch(function () {}).then(function () {
        return db.auth.setSession({ access_token: before.access_token, refresh_token: before.refresh_token });
      }).then(function (s) {
        var back = s && !s.error && s.data && s.data.session && whoOf(s.data.session) === whoOf(before);
        if (!back) {
          return db.auth.signOut({ scope: 'local' }).catch(function () {}).then(function () {
            say('authMsg', 'That passkey belongs to another account. Sign in again.');
            release();
          });
        }
        release();
        o.refused(ELSE);
      }).catch(function () {
        release();
        o.refused(ELSE);
      });
    }).catch(function (e) {
      release();
      o.failed(e || {}, Boolean(e && cancelled(e)));
    });
  }

  // ---- The Passkeys sheet -------------------------------------------------
  var sheet = $('pkSheet');
  var list = $('pkList');
  var opener = null;

  function when(iso) {
    return iso && window.ADspaceClock ? ADspaceClock.date(iso) : '';
  }
  var DOTS = window.ADspaceIcons.glyph('more');
  var KEY = window.ADspaceIcons.glyph('key', 'pk-ico');

  var rows = [];
  function paint() {
    if (!rows.length) {
      list.innerHTML = '<p class="pk-empty">No passkeys.</p>';
      return;
    }
    list.innerHTML = rows.map(function (p) {
      var meta = ['Added ' + when(p.created_at), p.last_used_at ? 'Last used ' + when(p.last_used_at) : '']
        .filter(function (x) { return x && x !== 'Added '; }).join(' · ');
      return '<div class="pk-row" data-id="' + esc(p.id) + '">' + KEY +
        '<span class="pk-who"><b>' + esc(p.friendly_name || 'Passkey') + '</b>' +
          (meta ? '<small>' + esc(meta) + '</small>' : '') + '</span>' +
        '<span class="team-act pk-act"><button class="kmenu-btn" type="button" aria-label="More actions" aria-haspopup="true" aria-expanded="false">' + DOTS + '</button>' +
          '<div class="kmenu" hidden>' +
            '<button class="kmenu-item" data-g="2" data-act="rename" type="button" role="menuitem">Rename</button>' +
            '<button class="kmenu-item is-danger" data-g="6" data-soft data-act="remove" type="button" role="menuitem">Remove</button>' +
          '</div></span>' +
      '</div>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.kmenu-btn'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var menu = b.parentNode.querySelector('.kmenu');
        var open = menu.hidden;
        shutMenus();
        menu.hidden = !open;
        b.setAttribute('aria-expanded', String(open));
        if (open && window.ADspaceMenu) window.ADspaceMenu.place(b, menu);
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('.kmenu-item[data-act]'), function (it) {
      it.addEventListener('click', function () {
        var id = it.closest('.pk-row').getAttribute('data-id');
        var p = rows.filter(function (x) { return String(x.id) === id; })[0];
        shutMenus();
        if (!p) return;
        if (it.getAttribute('data-act') === 'rename') rename(p); else remove(p);
      });
    });
  }
  function shutMenus() {
    if (!list) return;
    Array.prototype.forEach.call(list.querySelectorAll('.kmenu'), function (m) {
      m.hidden = true;
      var b = m.parentNode.querySelector('.kmenu-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  document.addEventListener('click', function (e) {
    if (list && !(e.target.closest && e.target.closest('.pk-act'))) shutMenus();
  });
  if (window.ADspaceMenu) window.ADspaceMenu.onScroll(shutMenus);

  /* A read that failed is not an empty list, so it says so and offers the
     way back rather than drawing "No passkeys." over a refusal. */
  function load(then) {
    db.auth.passkey.list().then(function (r) {
      if (r.error) {
        list.innerHTML = '';
        say('pkMsg', r.error.status === 404 ? 'Passkeys are not switched on.' : 'Passkeys could not be loaded. ' + (r.error.message || ''));
        return;
      }
      rows = (r.data || []).slice().sort(function (a, b) {
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
      paint();
      if (then) then();
    }, function () { say('pkMsg', 'Passkeys could not be loaded.'); });
  }

  function open(btn) {
    if (!on || !sheet) return;
    opener = btn || null;
    say('pkMsg', '');
    list.innerHTML = '<div class="skel"><div class="skel-row"></div></div>';
    window.ADspaceSheet.show(sheet, { opener: opener });
    load();
  }
  function shut() { window.ADspaceSheet.close(); }

  /* A passkey is added only on a sign-in that proved an emailed code in
     the last fifteen minutes: otherwise the code is sent and asked here
     first (`ADspaceAdmin.reprove`), so a device signed in long ago adds none. */
  function proved() {
    return db.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session, amr = [];
      /* The sign-in's methods, as its token carries them (`amr`). */
      try {
        var part = String((s && s.access_token) || '').split('.')[1] || '';
        amr = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4))).amr || [];
      } catch (e) { amr = []; }
      var since = Math.floor(Date.now() / 1000) - 900;
      var fresh = Array.isArray(amr) && amr.some(function (a) {
        return a && (a.method === 'otp' || a.method === 'magiclink') && +a.timestamp >= since;
      });
      if (fresh) return null;
      return window.ADspaceAdmin.reprove(s && s.user && s.user.email, 'Enter it to add a passkey.');
    });
  }
  function add() {
    var b = $('pkAdd');
    b.disabled = true;
    say('pkMsg', '');
    proved().then(function (err) {
      if (err) { b.disabled = false; if (err !== 'cancelled') say('pkMsg', err); return null; }
      return register(b);
    }).catch(function () { b.disabled = false; say('pkMsg', 'Not added. Please try again.'); });
  }
  function register(b) {
    return db.auth.registerPasskey().then(function (r) {
      b.disabled = false;
      if (r && r.error) { if (!cancelled(r.error)) say('pkMsg', said(r.error, 'add')); return; }
      load(function () { say('pkMsg', 'Added. Next time, sign in with a passkey.', 'ok'); });
    }, function (e) {
      b.disabled = false;
      if (!e || !cancelled(e)) say('pkMsg', 'Not added. Please try again.');
    });
  }

  function rename(p) {
    window.ADspaceConfirm.ask({
      title: 'Rename passkey',
      go: 'Save',
      field: { label: 'Name', value: p.friendly_name || '', placeholder: 'MacBook Air', need: 'Enter a name.' }
    }, function (v) {
      db.auth.passkey.update({ passkeyId: p.id, friendlyName: v }).then(function (r) {
        if (r && r.error) { say('pkMsg', 'Not saved. ' + (r.error.message || '')); return; }
        load(function () { say('pkMsg', 'Saved.', 'ok'); });
      });
    });
  }

  /* Removing a passkey cannot be taken back, but nothing is lost with it:
     the email still signs the person in and a passkey can be added again.
     The sheet says both before it goes. */
  function remove(p) {
    window.ADspaceConfirm.ask({
      title: 'Remove passkey?',
      body: (p.friendly_name || 'This passkey') + ' will no longer sign you in. Your email still does, '
          + 'and a passkey can be added again.',
      go: 'Remove',
      tone: 'danger'
    }, function () {
      db.auth.passkey.delete({ passkeyId: p.id }).then(function (r) {
        if (r && r.error) { say('pkMsg', 'Not removed. ' + (r.error.message || '')); return; }
        load(function () { say('pkMsg', 'Removed.', 'ok'); });
      });
    });
  }

  if (sheet) {
    $('pkAdd').addEventListener('click', add);
    $('pkClose').addEventListener('click', shut);
    $('pkShut').addEventListener('click', shut);
  }

  /* ---- The reminder ----------------------------------------------------
     After every sign-in on a device that can hold a passkey, to a
     colleague with none (the user,
     2026-12-02, replacing the once-per-browser offer): the database
     answers whether to ask (`passkey_reminder`: never a shared account,
     never once they hold one, never after Do not ask again, which is kept
     for the account on every device by `passkey_reminder_off`). Not now
     waits for the next sign-in on this device: the sign-in's own id
     (`ADspaceAPI.sessionId`) is kept, so a reload of
     the same sign-in asks nothing. */
  var LATER = 'adspace-passkey-later';
  var ask = $('pkAskSheet');
  function signedAt(then) {
    Promise.resolve(API.sessionId ? API.sessionId() : '').then(function (c) { then(String(c || '')); })
      .catch(function () { then(''); });
  }
  function laterSeen(at) { try { return Boolean(at) && localStorage.getItem(LATER) === at; } catch (e) { return false; } }
  function askShut() { if (ask && !ask.hidden) window.ADspaceSheet.close(); }
  /* Only a device that holds a passkey itself (Face ID, a fingerprint, the
     device password) is reminded, as the words say. */
  function platform(then) {
    var P = window.PublicKeyCredential;
    if (!P || typeof P.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return;
    P.isUserVerifyingPlatformAuthenticatorAvailable().then(function (yes) { if (yes) then(); }, function () {});
  }
  function offer() {
    if (!on || !ask) return;
    platform(function () { signedAt(function (at) {
      if (laterSeen(at)) return;
      db.rpc('passkey_reminder').then(function (r) {
        if (!r || r.error || !r.data || r.data.ask !== true) return;
        ask.setAttribute('data-at', at);
        say('pkAskMsg', '');
        window.ADspaceSheet.show(ask, { opener: null, onClose: later });
      }).catch(function () {});
    }); });
  }
  function later() {
    var at = ask && ask.getAttribute('data-at');
    try { if (at) localStorage.setItem(LATER, at); } catch (e) {}
  }
  if (ask) {
    $('pkAskGo').addEventListener('click', function () {
      later();
      askShut();
      open(null); add();
    });
    $('pkAskLater').addEventListener('click', function () { later(); askShut(); });
    $('pkAskShut').addEventListener('click', function () { later(); askShut(); });
    $('pkAskNever').addEventListener('click', function () {
      var b = $('pkAskNever');
      b.disabled = true;
      db.rpc('passkey_reminder_off').then(function (r) {
        b.disabled = false;
        if (!r || r.error || !r.data || !r.data.ok) { say('pkAskMsg', window.ADspaceWords.notSaved); return; }
        askShut();
      }).catch(function () { b.disabled = false; say('pkAskMsg', window.ADspaceWords.notSaved); });
    });
  }

  window.ADspacePasskey = {
    mine: mine, first: first,
    prove: prove, on: on, open: open, offer: offer };
})();

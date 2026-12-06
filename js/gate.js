/* The sign-in gate (2026-12-04, the user): one copy for every page outside
 * the console that only a colleague may use (/pos first,
 * docs/rules/security.md). The page reads the console's own session
 * (js/api.js) and asks the database whether the person may open it;
 * this script does the two things around that answer, the same on every page:
 *
 *   ADspaceGate.signIn()      — signed out: straight to the console's sign-in,
 *                               /admin/?next=<this path>, no page in between
 *   ADspaceGate.refuse(title) — signed in without access: the cover, the page's
 *                               short name over two lines and Back to the portal
 *   ADspaceGate.safe(path)    — the path itself where it is a page on this
 *                               site outside /admin, else null
 *   ADspaceGate.keep()        — the console, on load: holds ?next for this tab
 *                               and takes it out of the address
 *   ADspaceGate.take()        — the console, once signed in: the path held, once
 *
 * The cover names the page and nothing it does: a refused or signed-out
 * visitor reads no word of the work behind it.
 */
(function () {
  'use strict';
  var KEY = 'adspace-next';

  /* A path on this site, never another's: one "/" then not a second, no
     backslash or control character (browsers read "/\evil" as "//evil"),
     the same origin once read, and nothing under /admin (the console is
     where the person already is). Anything else answers null and the
     person lands in the console. */
  function safe(p) {
    if (typeof p !== 'string' || p.length > 2000) return null;
    if (p.charAt(0) !== '/' || p.charAt(1) === '/') return null;
    if (/[\\\u0000-\u001f\u007f]/.test(p)) return null;
    var u;
    try { u = new URL(p, location.origin); } catch (e) { return null; }
    if (u.origin !== location.origin) return null;
    var path = u.pathname;
    try { path = decodeURIComponent(path); } catch (e) { return null; }
    if (/^\/+admin(\/|$)/i.test(path) || /[\\]/.test(path) || path.charAt(1) === '/') return null;
    return u.pathname + u.search + u.hash;
  }

  function store(v) {
    try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch (e) { /* no storage: the console */ }
  }

  function keep() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    if (!q.has('next')) return;
    store(safe(q.get('next')));
    q.delete('next');
    var rest = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch (e) { /* an old browser */ }
  }

  function take() {
    var v = null;
    try { v = sessionStorage.getItem(KEY); } catch (e) { return null; }
    store(null);
    return safe(v);
  }

  function signIn() {
    var here = safe(location.pathname + location.search + location.hash) || '';
    location.replace('/admin/' + (here ? '?next=' + encodeURIComponent(here) : ''));
  }

  function esc(s) { return window.ADspaceWords ? window.ADspaceWords.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, ''); }

  /* The cover, in the page's main column, every other part of it put away
     and out of the tab order. Its two sentences are one line of text, which
     the cover family breaks a sentence a line (js/maintenance.js). */
  function refuse(title) {
    var I = window.ADspaceIcons;
    var main = document.querySelector('main') || document.body;
    var box = document.getElementById('gateCover');
    [].forEach.call(main.children, function (el) {
      if (el !== box && el.tagName !== 'SCRIPT') { el.hidden = true; el.setAttribute('inert', ''); }
    });
    if (!box) {
      box = document.createElement('section');
      box.className = 'cover';
      box.id = 'gateCover';
      box.setAttribute('aria-labelledby', 'gateTitle');
      main.appendChild(box);
    }
    box.hidden = false;
    box.innerHTML = '<div class="cover-inner"><div class="cover-panel" data-glyph="lock">' +
      '<h2 id="gateTitle">' + esc(title) + '</h2>' +
      '<p>' + esc('Your account does not have access. Please ask an admin.') + '</p>' +
      '<div class="cover-acts"><a class="btn" id="gateBack" href="/admin/">' +
        (I ? I.glyph('back') : '') + esc('Back to the portal') + '</a></div>' +
      '</div></div>';
  }

  /* Who is signed in (2026-12-06, QR): the console's account chip at the
     end of the page's bar, with no menu, the colleague's initials disc
     (`ADspaceState.avatar`) before their name, the name giving way to the
     disc on a phone as the console's does. Drawn from the console's own
     session (`me()`), so a refused colleague still reads which account the
     cover is about; a signed-out visitor or a client's login draws none. */
  function who() {
    var A = window.ADspaceAPI, db = A && A.client, S = window.ADspaceState;
    var host = document.getElementById('chromeActions');
    if (!db || !host || !S || document.getElementById('gateWho')) return;
    db.auth.getSession().then(function (r) {
      if (!(r && r.data && r.data.session)) return null;
      return db.rpc('me');
    }).then(function (r) {
      var name = r && !r.error && r.data && r.data.name ? String(r.data.name) : '';
      if (!name || document.getElementById('gateWho')) return;
      var box = document.createElement('span');
      box.className = 'acct';
      box.id = 'gateWho';
      box.innerHTML = '<span class="acct-btn is-plain" role="img" aria-label="' + esc(name) + '" title="' + esc(name) + '">' +
        S.avatar(name) + '<span class="acct-name">' + esc(name) + '</span></span>';
      host.appendChild(box);
    }).catch(function () { /* no chip: the page works without it */ });
  }

  /* The console holds ?next before anything reads its address; every
     other page that loads the gate is a gated page, and names who is in. */
  if (/^\/admin(\/|$)/.test(location.pathname)) keep();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', who);
  else who();

  window.ADspaceGate = { safe: safe, keep: keep, take: take, signIn: signIn, refuse: refuse };
})();

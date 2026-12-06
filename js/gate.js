/* The sign-in gate (2026-12-04, the user): one copy for every page outside
 * the console that only a colleague may use (/pos first,
 * docs/rules/security.md). The page reads the console's own session
 * (js/api.js) and asks the database whether the person may open it;
 * this script does the two things around that answer, the same on every page:
 *
 *   ADspaceGate.out(title, again) — signed out: the cover with Sign in, to
 *                               /admin/?next=<this path>; `again` looks once more
 *                               when the person returns signed in from another tab
 *   ADspaceGate.signIn()      — to the console's sign-in with this path held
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

  /* The console's sign-in, holding this page's path for the way back. */
  function signInUrl() {
    var here = safe(location.pathname + location.search + location.hash) || '';
    return '/admin/' + (here ? '?next=' + encodeURIComponent(here) : '');
  }
  function signIn() { location.assign(signInUrl()); }

  function esc(s) { return window.ADspaceWords ? window.ADspaceWords.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, ''); }

  /* The cover, in the page's main column, every other part of it put away
     and out of the tab order: the lock, the page's short name, an optional
     line (two sentences break a sentence a line, js/maintenance.js) and one
     act. */
  function draw(title, line, act) {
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
      '<h2 id="gateTitle">' + esc(title) + '</h2>' + (line ? '<p>' + esc(line) + '</p>' : '') +
      '<div class="cover-acts">' + act + '</div></div></div>';
  }

  /* Signed out: the page's own cover with Sign in, never a jump to the
     console by itself (the user, 2026-12-06). `again` is the page's own
     look, asked when the person returns signed in from another tab. */
  var watching = false;
  function out(title, again) {
    draw(title, '', '<a class="btn btn-primary" id="gateSignIn" href="' + esc(signInUrl()) + '">' + esc('Sign in') + '</a>');
    if (watching || typeof again !== 'function') return;
    watching = true;
    var look = function () { if (document.visibilityState === 'visible' && document.getElementById('gateSignIn')) again(); };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
  }

  /* Signed in without access. */
  function refuse(title) {
    var I = window.ADspaceIcons;
    draw(title, 'Your account does not have access. Please ask an admin.',
      '<a class="btn" id="gateBack" href="/admin/">' + (I ? I.glyph('back') : '') + esc('Back to the portal') + '</a>');
  }

  /* The console holds ?next before anything reads its address. */
  if (/^\/admin(\/|$)/.test(location.pathname)) keep();

  window.ADspaceGate = { safe: safe, keep: keep, take: take, signIn: signIn, signInUrl: signInUrl, out: out, refuse: refuse };
})();

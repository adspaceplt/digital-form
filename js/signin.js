/* ADspaceSignin: Last used and Last signed in (2026-11-29, the user: "1&2,
 * no need history"), loaded only by the pages that sign in (admin/, client/).
 *
 *   ADspaceSignin.signedIn(method, c)  after a sign-in succeeds: the way kept
 *                                      in this browser alone, and the account's
 *                                      sign-in noted (signin_note)
 *   ADspaceSignin.lastUsed(ways)       the Last used tag on the way this device
 *                                      used last, where a page offers two
 *   ADspaceSignin.before()             the latest sign-in other than this
 *                                      session's (signin_previous), or null
 *   ADspaceSignin.line(o, zh)          its words
 * Loaded before js/api.js (a sign-in link is read off the address first).
 * Rules: docs/rules/security.md. */
(function () {
  'use strict';
  var KEY = 'adspace-signin-way:';
  function page() { return String(location.pathname || '').split('/')[1] || 'site'; }
  function lastWay() { try { return localStorage.getItem(KEY + page()) || ''; } catch (e) { return ''; } }
  function device(ua) {
    ua = String(ua == null ? (navigator.userAgent || '') : ua);
    var os = /iPhone|iPod/.test(ua) ? 'iOS'
      : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPadOS'
      : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS' : /Windows/.test(ua) ? 'Windows'
      : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    var br = /EdgA?\/|EdgiOS\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera'
      : /SamsungBrowser\//.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
      : /Chrome\/|CriOS\/|Chromium\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    return br && os ? br + ' on ' + os : (br || os);
  }
  function db(c) { return c || (window.ADspaceAPI && window.ADspaceAPI.client); }
  function signedIn(method, c) {
    try { localStorage.setItem(KEY + page(), method === 'passkey' ? 'passkey' : 'email'); } catch (e) { /* no tag */ }
    var d = db(c);
    if (!d) return Promise.resolve(false);
    return Promise.resolve(d.rpc('signin_note', { p_method: method, p_device: device() }))
      .then(function (r) { return !!(r && !r.error); })
      .catch(function () { return false; });
  }
  function before() {
    var d = db();
    if (!d) return Promise.resolve(null);
    return Promise.resolve(d.rpc('signin_previous'))
      .then(function (r) { return r && !r.error && r.data && r.data.at ? r.data : null; })
      .catch(function () { return null; });
  }
  function lastUsed(ways) {
    var shown = Object.keys(ways || {}).filter(function (k) { return ways[k] && !ways[k].hidden; });
    shown.forEach(function (k) { var t = ways[k].querySelector('.lastused'); if (t) t.remove(); });
    var way = lastWay();
    if (shown.length < 2 || shown.indexOf(way) < 0) return;
    var tag = document.createElement('span');
    tag.className = 'lastused';
    tag.textContent = /^zh/i.test(document.documentElement.lang || '') ? '上次使用' : 'Last used';
    ways[way].appendChild(tag);
  }
  function line(o, zh) {
    var C = window.ADspaceClock, how = { passkey: ['a passkey', '通行密钥'], code: ['a sign-in code', '登录验证码'], link: ['a sign-in link', '登录链接'] }[o && o.method];
    if (!o || !o.at || !how || !C) return '';
    var on = String(o.device || '').split(' on ');
    if (zh) {
      return '上次登录：' + C.date(o.at, { zh: true }) + ' ' + C.clock(o.at, { zh: true }) + '，使用' + how[1] +
        (o.device ? '，' + (on.length === 2 ? on[1] + ' 上的 ' + on[0] : o.device) : '');
    }
    return 'Last signed in: ' + C.date(o.at) + ', ' + C.clock(o.at) + ', with ' + how[0] + (o.device ? ', ' + o.device : '');
  }
  /* A sign-in link (`?token_hash=`): loaded before js/api.js, which takes
     the words out of the address and proves them; the session that proof
     leaves is noted as a link's. */
  if (/[?&]token_hash=/.test(location.search)) {
    document.addEventListener('DOMContentLoaded', function () {
      var d = db();
      if (d) d.auth.getSession().then(function (r) { if (r && r.data && r.data.session) signedIn('link'); }).catch(function () {});
    });
  }
  window.ADspaceSignin = { signedIn: signedIn, lastUsed: lastUsed, before: before, line: line, device: device };
})();

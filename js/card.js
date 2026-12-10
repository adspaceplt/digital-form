/*
 * card.js — the public namecard page (/card/?k=…). It reads one colleague's
 * card through `namecard_get` (granted to anon: name, position, mobile and
 * email, for an active colleague only) and draws it with ADspaceCard. A key
 * nobody holds, or a colleague stood down, is the portal's own cover; a
 * former colleague's, the agency's contact (2026-12-08).
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var W = (window.ADspaceWords && window.ADspaceWords.en) || {};
  var API = window.ADspaceAPI;
  var db = API && API.client;
  var key = (new URLSearchParams(location.search).get('k') || '').trim().toLowerCase();

  function cover(title, text, ways) {
    /* The notice takes every page's bar and foot; the card never does. */
    var chrome = document.getElementById('ncChrome');
    if (chrome && !document.getElementById('topbar')) {
      var tag = document.createElement('script');
      var from = chrome.content.querySelector('script');
      tag.src = from.getAttribute('src');
      tag.setAttribute('data-kicker', from.getAttribute('data-kicker'));
      document.body.insertBefore(tag, document.body.firstChild);
      document.body.classList.add('is-plain');
    }
    document.getElementById('ncHost').hidden = true;
    document.getElementById('ncCover').hidden = false;
    document.getElementById('ncCoverTitle').textContent = title;
    document.getElementById('ncCoverText').textContent = text;
    document.getElementById('ncCoverActs').hidden = !ways;
  }
  /* A namecard that opens nothing is a visitor's, never a client's: no
     account manager to name, the office's WhatsApp and website instead
     (ux-audit CARD-2, 2026-10-14). */
  var C = window.ADSPACE_CONFIG || {};
  var ORG = window.ADSPACE_ORG || {};
  if (C.quoteWhatsApp) document.getElementById('ncCoverWa').href = C.quoteWhatsApp;
  if (ORG.website) document.getElementById('ncCoverSite').href = 'https://' + String(ORG.website).replace(/^https?:\/\//, '');
  var GONE = 'This namecard is no longer available.';
  function gone() { cover(W.notFound, GONE, true); }
  /* QR, 2026-12-08: the agency's email and phone, each a link kept whole. */
  function former(d) {
    var a = d.agency || {};
    var name = a.name || AGENCY.trading_name;
    cover(d.name + ' is no longer with ' + name + '.', '', true);
    var p = document.getElementById('ncCoverText');
    var ways = [];
    if (a.email) ways.push(['mailto:' + a.email, a.email]);
    if (a.phone) ways.push(['tel:+' + String(a.phone).replace(/\D/g, ''), window.ADspaceCard ? window.ADspaceCard.phone(a.phone) : a.phone]);
    p.textContent = ways.length ? 'For any enquiry, please contact ' + name + ' at ' : '';
    ways.forEach(function (w, i) {
      if (i) p.appendChild(document.createTextNode(' or '));
      var l = document.createElement('a');
      l.href = w[0]; l.textContent = w[1]; l.style.whiteSpace = 'nowrap';
      p.appendChild(l);
    });
    if (ways.length) p.appendChild(document.createTextNode('.'));
    if (a.website) document.getElementById('ncCoverSite').href = 'https://' + String(a.website).replace(/^https?:\/\//, '');
  }

  /* A demo key holds a 0, which no real key does (js/demo.js). */
  var demo = window.ADspaceDemo && window.ADspaceDemo.on;
  if (!(demo ? /^demo0[a-z0-9]{3}$/ : /^[23456789a-z]{8}$/).test(key)) { gone(); return; }
  if (!db) { cover(W.failTitle, W.failText); return; }
  db.rpc('namecard_get', { p_key: key }).then(function (r) {
    var d = r.data;
    if (r.error || !d) { cover(W.failTitle, W.failText); return; }
    /* Too many keys matching nothing from this network (KEY TRIES 2). */
    if (d.error === 'locked') { cover(W.lockedTitle, window.ADspaceWords.lockedLine(W, d.minutes, W.keyLockedText), true); return; }
    if (d.error) { gone(); return; }
    if (d.former) { former(d); return; }
    /* {name} • eNamecard by the agency (the user, 2026-10-03), in the tab and
       for any reader that takes the title after the page has run. */
    document.title = d.name + ' • eNamecard by ' + AGENCY.trading_name;
    var og = document.querySelector('meta[property="og:title"]');
    if (og) og.setAttribute('content', document.title);
    window.ADspaceCard.mount(document.getElementById('ncHost'), d, key);
  }).catch(function () { cover(W.failTitle, W.failText); });
})();

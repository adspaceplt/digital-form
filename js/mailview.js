/* ADspaceMailView — an email as it is sent, drawn on its own white page
 * in a frame sized to it (ONE EMAIL RENDERER and PREVIEW BEFORE SEND,
 * 2026-12-06). Settings, Templates, Emails asks `mail-preview`; every send
 * sheet asks its own sender with `preview: true`, which answers the email
 * as it will go and files and sends nothing. No page draws an email of its
 * own.
 *
 *   ADspaceMailView.render(host, req, said) → Promise of the preview or null
 *     req   { family, kind, words, data, sample, fields }  mail-preview's ask
 *           { fn, body }  a sender's own send, asked with preview: true
 *     said  function (code) → the refusal in the team's words
 *   ADspaceMailView.soon(host, reqFn, said)  the same, a moment after the
 *           typing stops (reqFn answers the ask)
 *   ADspaceMailView.words(host, text)  a WhatsApp copy's words as they go
 */
(function () {
  'use strict';
  /* An email drawn by `mail-preview` through the senders' own renderer
     (ONE EMAIL RENDERER, 2026-12-06), on its own white page in a frame
     sized to it: Settings' preview and every send sheet's alike. A later
     ask for the same host replaces an earlier one still out. A send
     sheet's preview is its sender's own (PREVIEW BEFORE SEND, 2026-12-06):
     `req.fn` names the sender and `req.body` its send with `preview: true`,
     answered with the email as it will go (`preview.html`), nothing filed
     or sent; `said(code)` words a refusal. The promise answers the
     preview (its subject and recipient), or null. The frame is a picture
     of the email, sized to it, so it is no keyboard stop: focus moved
     into it and showed no ring (matrix, 2026-12-06). */
  var PV_FAIL = 'The preview could not be generated. Please try again.', PV_SEEN = {};
  function render(host, req, said) {
    if (!host) return Promise.resolve(null);
    var seq = host.mvSeq = (host.mvSeq || 0) + 1;
    var fr = host.querySelector('iframe.mail-frame');
    host.classList.add('mail-view');
    if (!fr) {
      host.innerHTML = '<iframe class="mail-frame" sandbox="allow-same-origin" tabindex="-1" title="Email preview"></iframe><p class="msg mail-frame-msg" role="status"></p>';
      fr = host.querySelector('iframe.mail-frame');
      fr.addEventListener('load', function () {
        var d = fr.contentDocument;
        if (d && d.documentElement) fr.style.height = d.documentElement.scrollHeight + 'px';
      });
    }
    var key = JSON.stringify(req);
    if (PV_SEEN[key]) { fr.hidden = false; fr.srcdoc = PV_SEEN[key].html; return Promise.resolve(PV_SEEN[key]); }
    host.setAttribute('aria-busy', 'true');
    var ask = req.fn ? window.ADspaceAPI.invokeFn(req.fn, Object.assign({}, req.body, { preview: true }))
      : window.ADspaceAPI.invokeFn('mail-preview', req);
    return ask.then(function (r) {
      var d = (r && r.data) || {}, pv = req.fn ? d.preview : d;
      var ok = !r.error && pv && pv.html;
      if (ok) PV_SEEN[key] = pv;
      if (seq !== host.mvSeq) return ok ? pv : null;
      host.removeAttribute('aria-busy');
      var m = host.querySelector('.mail-frame-msg');
      m.className = 'msg mail-frame-msg' + (ok ? '' : ' err');
      m.textContent = ok ? '' : (said && d.error && said(d.error)) || (r.why && r.why !== 'bad-request' ? r.why : PV_FAIL);
      fr.hidden = !ok;
      if (ok) fr.srcdoc = pv.html;
      return ok ? pv : null;
    });
  }
  /* A preview asked again as the sheet's words change, a moment after the
     typing stops (Settings' editor waits as long). */
  function soon(host, req, said) {
    if (!host) return;
    clearTimeout(host.mvT);
    host.mvT = setTimeout(function () { render(host, req(), said); }, 300);
  }
  /* A WhatsApp message copied by hand, its words exactly as copied, on
     the composer's own preview (`.wa-preview`). */
  function words(host, text) {
    if (!host) return;
    if (text == null) { host.innerHTML = ''; return; }
    var p = document.createElement('p');
    p.textContent = String(text);
    var box = document.createElement('div');
    box.className = 'wa-preview';
    box.setAttribute('aria-label', 'Message preview');
    box.appendChild(p);
    host.innerHTML = '';
    host.appendChild(box);
  }
  window.ADspaceMailView = { render: render, soon: soon, words: words };
})();

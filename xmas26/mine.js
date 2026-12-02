/* A guest's own drawings (XMAS2026), by the key in their thank-you
   receipt (/xmas26/mine?k=), until the links end: every drawing as a
   512 px PNG, one at a tap, or all as a zip. Each download is counted;
   nothing else is. */
(function () {
  var X = window.Xmas;
  var $ = function (id) { return document.getElementById(id); };
  var key = new URLSearchParams(location.search).get('k') || '';
  var name = '', list = [];
  $('drift').innerHTML = X.DRIFT('driftmn');
  Array.prototype.forEach.call(document.querySelectorAll('[data-mark]'), function (el) { el.innerHTML = X.wordmarkImg('ph-logo'); });
  function counted() { X.rpc('mine_downloaded', { p_key: key }).catch(function () { /* the download stands */ }); }
  function bytes(path) { return fetch(X.pic(path)).then(function (r) { if (!r.ok) throw new Error(); return r.arrayBuffer(); }); }
  X.rpc('mine', { p_key: key }).then(function (d) {
    if (!d || d.error) {
      $('title').textContent = 'Merry Christmas';
      $('line').textContent = d && d.error === 'expired' ? 'This link has expired.' : 'This link is not valid.';
      return;
    }
    name = d.name;
    /* By number, the night's order; a drawing with none last. */
    list = (d.drawings || []).slice().sort(function (a, b) { return (a.no || 1e9) - (b.no || 1e9); });
    document.title = name + '’s ornaments';
    $('title').textContent = name + '’s ornaments';
    $('line').textContent = list.length === 1 ? 'Tap your drawing to download it.' : 'Tap a drawing to download it.';
    $('grid').innerHTML = list.map(function (x, i) {
      return '<li><button type="button" data-i="' + i + '" aria-label="' + X.esc('Download drawing ' + (x.no ? X.no(x.no) : i + 1)) + '"><img src="' + X.esc(X.pic(x.thumb)) + '" alt="" loading="lazy" width="128" height="128"></button>' +
        (x.no ? '<span class="mn-no">' + X.no(x.no) + '</span>' : '') + '</li>';
    }).join('');
    $('foot').hidden = list.length < 2;
    $('all').textContent = 'Download all ' + list.length;
  }).catch(function () { $('line').textContent = 'Unable to load. Please try again.'; });
  $('grid').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var i = +b.getAttribute('data-i');
    bytes(list[i].full).then(function (buf) { X.save(new Blob([buf], { type: 'image/png' }), X.fileName(name, i + 1, list[i].no)); counted(); })
      .catch(function () { $('line').textContent = 'Not downloaded. Please try again.'; });
  });
  $('all').addEventListener('click', function () {
    var b = this, files = [], i = 0;
    b.disabled = true;
    (function next() {
      if (i >= list.length) {
        X.save(X.zip(files), X.fileName(name, 0).replace(/-00\.png$/, '.zip'));
        counted(); b.disabled = false; b.textContent = 'Download all ' + list.length; return;
      }
      b.textContent = 'Preparing ' + (i + 1) + ' of ' + list.length + '…';
      var n = i++;
      bytes(list[n].full).then(function (buf) { files.push({ name: X.fileName(name, n + 1, list[n].no), data: new Uint8Array(buf) }); })
        .catch(function () { /* left out */ }).then(next);
    })();
  });
})();

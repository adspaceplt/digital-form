/* The one QR code maker (KEYS AND LIBRARIES, 2026-12-10).
 *
 * Every QR a page draws or prints is made here, from qrcode-generator
 * (kazuhikoarase, maintained), fetched once on the first code a visit makes
 * and pinned by the hash of the file the CDN serves (tests/sql.js), so a
 * page carries this file alone until a code is shown. The text is encoded
 * as UTF-8 bytes in the smallest grid that holds it at the level asked (M
 * by default, H where a code is printed small); the code holds exactly the
 * text given.
 *
 *   ADspaceQR.load()                     the library, fetched once: a
 *                                        promise; a failed fetch is asked
 *                                        again on the next call
 *   ADspaceQR.modules(text, level)       the grid, rows of true (dark) and
 *                                        false, for a PDF to draw as squares
 *                                        (after load(); the PDF loader in
 *                                        documents.js waits for it); null where it cannot
 *                                        be made
 *   ADspaceQR.draw(box, text, size, o)   empties the box at once, then draws
 *                                        the code in it as one image of
 *                                        size × size CSS pixels, no quiet
 *                                        zone (the box pads it); o.level,
 *                                        o.dark, o.light. A promise of the
 *                                        image (null where a later draw took
 *                                        the box), refused where the library
 *                                        did not arrive.
 */
(function () {
  'use strict';
  var LEVELS = { L: 1, M: 1, Q: 1, H: 1 };
  var LIB = ['https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js', 'sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA'];
  var wait = null;

  function load() {
    if (window.qrcode) return Promise.resolve(true);
    if (wait) return wait;
    wait = new Promise(function (ok, bad) {
      var s = document.createElement('script');
      if (LIB[1]) { s.integrity = LIB[1]; s.crossOrigin = 'anonymous'; }
      s.src = LIB[0];
      s.onload = function () { if (window.qrcode) ok(true); else bad(new Error('qr')); };
      s.onerror = function () { s.remove(); bad(new Error('qr')); };
      document.head.appendChild(s);
    });
    wait.catch(function () { wait = null; });
    return wait;
  }

  function make(text, level) {
    var Q = window.qrcode;
    if (!Q || text == null || text === '') return null;
    if (Q.stringToBytesFuncs && Q.stringToBytesFuncs['UTF-8']) Q.stringToBytes = Q.stringToBytesFuncs['UTF-8'];
    try {
      var q = Q(0, LEVELS[level] ? level : 'M');
      q.addData(String(text), 'Byte');
      q.make();
      return q;
    } catch (e) { return null; }
  }

  function modules(text, level) {
    var q = make(text, level);
    if (!q) return null;
    var n = q.getModuleCount(), out = [];
    for (var r = 0; r < n; r++) {
      var row = [];
      for (var c = 0; c < n; c++) row.push(q.isDark(r, c));
      out.push(row);
    }
    return out;
  }

  /* Drawn at the device's pixel ratio on whole pixels, each module's edges
     rounded so the code fills the square exactly and stays sharp. */
  function draw(box, text, size, o) {
    if (!box) return Promise.resolve(null);
    var turn = {};
    box.innerHTML = '';
    box.__qrTurn = turn;
    return load().then(function () { return box.__qrTurn === turn ? paint(box, text, size, o || {}) : null; });
  }
  function paint(box, text, size, o) {
    var m = modules(text, o.level);
    if (!box || !m) return null;
    var css = Math.max(1, Math.round(size || 0));
    var k = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
    var px = css * k, n = m.length;
    var cv = document.createElement('canvas');
    cv.width = px; cv.height = px;
    var g = cv.getContext('2d');
    if (!g) return null;
    g.fillStyle = o.light || '#ffffff';
    g.fillRect(0, 0, px, px);
    g.fillStyle = o.dark || '#000000';
    for (var r = 0; r < n; r++) {
      var y0 = Math.round(r * px / n), y1 = Math.round((r + 1) * px / n);
      for (var c = 0; c < n; c++) {
        if (!m[r][c]) continue;
        var x0 = Math.round(c * px / n), x1 = Math.round((c + 1) * px / n);
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
    var img = document.createElement('img');
    img.width = css; img.height = css;
    img.alt = '';
    img.src = cv.toDataURL('image/png');
    box.appendChild(img);
    return img;
  }

  window.ADspaceQR = {
    load: load,
    modules: modules,
    draw: draw
  };
})();

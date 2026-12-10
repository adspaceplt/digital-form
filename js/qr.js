/* The one QR code maker (KEYS AND LIBRARIES, 2026-12-10).
 *
 * Every QR a page draws or prints is made here, from qrcode-generator
 * (kazuhikoarase, maintained; pinned and hashed on each page that loads
 * it, beside this file). The text is encoded as UTF-8 bytes in the smallest
 * grid that holds it at the level asked (M by default, H where a code is
 * printed small); the code holds exactly the text given.
 *
 *   ADspaceQR.ready()                    the library is on the page
 *   ADspaceQR.modules(text, level)       the grid, rows of true (dark) and
 *                                        false, for a PDF to draw as squares;
 *                                        null where it cannot be made
 *   ADspaceQR.draw(box, text, size, o)   empties the box and draws the code
 *                                        in it as one image of size × size
 *                                        CSS pixels, no quiet zone (the box
 *                                        pads it); o.level, o.dark, o.light.
 *                                        Answers the image, or null.
 */
(function () {
  'use strict';
  var LEVELS = { L: 1, M: 1, Q: 1, H: 1 };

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
    o = o || {};
    if (box) box.innerHTML = '';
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
    ready: function () { return !!window.qrcode; },
    modules: modules,
    draw: draw
  };
})();

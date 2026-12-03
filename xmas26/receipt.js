/* The printed receipt (XMAS2026, 2026-12-03): a guest's thank-you receipt
   laid out for an 80 mm thermal printer (72 mm printed), compact: five
   drawings a row, the night's number under each, and the receipt's code.
   The host laptop prints it from a hidden frame; Chrome opened with
   --kiosk-printing sends it to the default printer with no dialog. */
(function () {
  var X = window.Xmas;
  var esc = X.esc;

  /* Code 128, set B, as an SVG of bars. */
  var C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232',
    '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221',
    '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113',
    '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123',
    '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221',
    '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241',
    '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311',
    '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
  function barcode(text) {
    var vals = [104], sum = 104, i;
    for (i = 0; i < text.length; i++) vals.push(text.charCodeAt(i) - 32);
    for (i = 1; i < vals.length; i++) sum += vals[i] * i;
    vals.push(sum % 103, 106);
    var widths = vals.map(function (v) { return C128[v]; }).join('').split('').map(Number);
    var x = 0, rects = '', dark = true;
    widths.forEach(function (n) { if (dark) rects += '<rect x="' + x + '" y="0" width="' + n + '" height="40"/>'; x += n; dark = !dark; });
    return '<svg class="code" viewBox="0 0 ' + x + ' 40" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">' + rects + '</svg>';
  }

  var receiptNo = function (n) { return 'XMAS26-' + String(n).padStart(4, '0'); };
  var row = function (a, b, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + a + '</td><td>' + b + '</td></tr>'; };

  /* g: { name, receipt, count, winner, drawings: [{ thumb | src, no, win }] } */
  function html(g) {
    var A = window.ADspaceAgency || {};
    var now = new Date();
    var year = +new Intl.DateTimeFormat('en-US', { timeZone: X.zone, year: 'numeric' }).format(now);
    var no = receiptNo(g.receipt || 0);
    var shown = (g.drawings || []).slice(0, 40);
    var pics = shown.map(function (d) {
      return '<figure' + (d.win ? ' class="win"' : '') + '><img src="' + esc(d.src || X.pic(d.thumb)) + '" alt="">' +
        '<figcaption>' + (d.win ? '&#9733; ' : '') + esc(X.no(d.no)) + '</figcaption></figure>';
    }).join('');
    var more = (g.count || 0) - shown.length;
    var stamp = X.day(now.toISOString()) + ' ' + year + ', ' + X.time(now.toISOString());
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(no) + '</title><style>' +
      '@page{margin:0}' +
      '*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000}' +
      'body{width:72mm;margin:0 auto;padding:3mm 0 10mm;font:9pt/1.45 ui-monospace,Menlo,Consolas,"Courier New",monospace;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.c{text-align:center}.mark{display:block;height:7mm;width:auto;margin:0 auto;filter:brightness(0)}' +
      '.k{margin:2mm 0 0;font-size:10pt;font-weight:700;letter-spacing:.12em}.s{margin:0;font-size:7.5pt}' +
      'hr{border:0;margin:2mm 0}.dbl{border-top:3px double #000}.dash{border-top:1px dashed #000}' +
      'table{width:100%;border-collapse:collapse}td{padding:0;vertical-align:top}td+td{text-align:right;padding-left:2mm;word-break:break-word}' +
      '.b td+td{font-weight:700}.tot td{font-size:12pt;font-weight:700}' +
      '.pics{display:grid;grid-template-columns:repeat(5,1fr);gap:1.5mm 1mm;margin:2mm 0 0}' +
      'figure{margin:0;text-align:center}figure img{display:block;width:12.5mm;height:12.5mm;margin:0 auto;border-radius:50%;border:1px solid #000;object-fit:cover;filter:grayscale(1) contrast(1.15)}' +
      'figure.win img{border:2px solid #000}figcaption{font-size:6.5pt;line-height:1.3;margin-top:.5mm}' +
      '.msg{margin:2mm 0 0;font-size:8.5pt;text-align:center}' +
      '.code{display:block;width:56mm;height:11mm;margin:3mm auto 0}.codet{margin:1mm 0 0;font-size:8pt;letter-spacing:.25em;text-align:center}' +
      '</style></head><body>' +
      '<div class="c">' + (X.wordmark ? '<img class="mark" src="' + esc(X.wordmark) + '" alt="' + esc(X.agency) + '">' : '') +
      '<p class="k">CHRISTMAS ' + year + '</p><p class="s">THE ' + esc(String(X.agency || '').toUpperCase()) + ' CHRISTMAS TREE</p></div>' +
      '<hr class="dbl"><table>' + row('GUEST', esc(String(g.name || '').toUpperCase())) + row('RECEIPT NO.', esc(no), 'b') + row('PRINTED', esc(stamp)) + '</table>' +
      '<hr class="dash"><table>' + row('ORNAMENTS HUNG', 'x' + (g.count || 0)) + (g.winner ? row('TOP OF THE TREE', 'x1', 'b') : '') +
      row('LAUGHS SHARED', 'MANY') + row('CHRISTMAS SPIRIT', 'FULL') + '</table>' +
      '<hr class="dash"><table>' + row('TOTAL', 'PRICELESS', 'tot') + '</table><hr class="dbl">' +
      (pics ? '<div class="pics">' + pics + '</div>' : '') +
      (more > 0 ? '<p class="msg">and ' + more + ' more in your email</p>' : '') +
      '<hr class="dash"><p class="msg">Thank you for celebrating Christmas with us, ' + esc(g.name || '') + '.</p>' +
      '<p class="msg">*** MERRY CHRISTMAS ***<br>*** HAPPY NEW YEAR ' + (year + 1) + ' ***</p>' +
      barcode(no) + '<p class="codet">' + esc(no) + '</p>' +
      '<p class="msg">' + esc(String(A.website || '').toUpperCase()) + '</p>' +
      '</body></html>';
  }

  /* Prints one receipt from a hidden frame, once its pictures are in (8
     seconds at most); resolves when the print is handed over. */
  function print(g) {
    return new Promise(function (resolve) {
      var f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:80mm;height:10px;border:0;opacity:0;pointer-events:none';
      document.body.appendChild(f);
      var doc = f.contentWindow.document;
      doc.open(); doc.write(html(g)); doc.close();
      var imgs = Array.prototype.slice.call(doc.images), left = imgs.length, done = false;
      function go() {
        if (done) return; done = true;
        try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* handed over or refused alike */ }
        setTimeout(function () { f.remove(); resolve(); }, 1500);
      }
      if (!left) { setTimeout(go, 50); return; }
      imgs.forEach(function (im) {
        if (im.complete) { if (--left === 0) go(); return; }
        im.onload = im.onerror = function () { if (--left === 0) go(); };
      });
      setTimeout(go, 8000);
    });
  }

  window.XmasReceipt = { html: html, print: print };
})();

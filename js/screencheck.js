/*
 * Screen check (2026-11-30): a hidden panel that reads what the device gives
 * the page, so a layout for a screen nobody here holds (the iPhone Duo's
 * inner screen) is built from the device's own figures, never from a photo.
 * Two builds of a right-side rail were drawn from photos and missed the
 * strip the device keeps down its right and the status cluster over its top
 * right (#1671, #1672, reverted in #1673).
 *
 * Opened by five presses on the build line within three seconds (js/admin.js);
 * nothing is drawn for anyone who does not press. It shows the viewport,
 * screen, pointer, display mode and safe-area figures as they change, and
 * draws over the page an outline of the layout viewport, a band for each
 * safe-area inset with its size, and a tick every 50 points along the top
 * and right edges, so a screenshot shows where the device covers the page.
 * Copy puts every value in one block for pasting; Close takes it all away.
 */
(function () {
  var host = null, lastBtn = null, raf = 0, mqs = [];

  function mq(q) { try { return window.matchMedia(q).matches; } catch (e) { return false; } }
  function px(n) { return Math.round(n * 100) / 100; }

  function insets(probe) {
    var s = getComputedStyle(probe);
    return { top: parseFloat(s.paddingTop) || 0, right: parseFloat(s.paddingRight) || 0,
             bottom: parseFloat(s.paddingBottom) || 0, left: parseFloat(s.paddingLeft) || 0 };
  }

  function read() {
    var d = document.documentElement, v = window.visualViewport, s = window.screen || {};
    var o = s.orientation && s.orientation.type;
    var mode = ['standalone', 'fullscreen', 'minimal-ui', 'browser'].filter(function (m) { return mq('(display-mode: ' + m + ')'); })[0] || 'unknown';
    var side = null;
    try { side = typeof window.ADSPACE_TABSIDE === 'function' ? !!window.ADSPACE_TABSIDE() : null; } catch (e) { side = null; }
    var b = document.getElementById('appVersion');
    return {
      inner: [window.innerWidth, window.innerHeight],
      client: [d.clientWidth, d.clientHeight],
      vv: v ? { w: px(v.width), h: px(v.height), l: px(v.offsetLeft), t: px(v.offsetTop), scale: px(v.scale) } : null,
      screen: [s.width, s.height], avail: [s.availWidth, s.availHeight],
      dpr: window.devicePixelRatio,
      orient: (o || 'not given') + ', ' + (mq('(orientation: portrait)') ? 'portrait' : 'landscape'),
      mode: mode + (navigator.standalone ? ' (home screen)' : ''),
      pointer: mq('(pointer: coarse)') ? 'coarse' : mq('(pointer: fine)') ? 'fine' : 'none',
      anyPointer: mq('(any-pointer: coarse)') ? 'coarse' : mq('(any-pointer: fine)') ? 'fine' : 'none',
      hover: mq('(hover: hover)') ? 'hover' : 'none',
      safe: insets(host.querySelector('.sc-probe')),
      tabbar: d.classList.contains('has-tabbar'), tabside: d.classList.contains('tabbar-side'), tabsideFn: side,
      build: b ? String(b.getAttribute('aria-label') || '').replace(/^Refresh app,\s*/, '') || 'not shown' : 'not shown',
      agent: navigator.userAgent
    };
  }

  function yn(x) { return x === null ? 'not available' : x ? 'yes' : 'no'; }
  function wh(a) { return a[0] + ' × ' + a[1]; }

  /* The screen's words are plain; the copied block names each browser value
     exactly, for whoever reads the paste. */
  function rows(r) {
    var v = r.vv;
    return [
      ['Window', wh(r.inner), 'window.innerWidth × innerHeight'],
      ['Page area', wh(r.client), 'documentElement.clientWidth × clientHeight'],
      ['Visible area', v ? v.w + ' × ' + v.h : 'not available', 'visualViewport.width × height'],
      ['Visible area offset', v ? v.l + ', ' + v.t : 'not available', 'visualViewport.offsetLeft, offsetTop'],
      ['Zoom', v ? String(v.scale) : 'not available', 'visualViewport.scale'],
      ['Screen', wh(r.screen), 'screen.width × height'],
      ['Screen available', wh(r.avail), 'screen.availWidth × availHeight'],
      ['Pixel ratio', String(r.dpr), 'devicePixelRatio'],
      ['Orientation', r.orient, 'screen.orientation.type, (orientation)'],
      ['Display mode', r.mode, '(display-mode)'],
      ['Pointer', r.pointer + ', any ' + r.anyPointer, '(pointer), (any-pointer)'],
      ['Hover', r.hover, '(hover)'],
      ['Safe area top', r.safe.top + ' px', 'env(safe-area-inset-top)'],
      ['Safe area right', r.safe.right + ' px', 'env(safe-area-inset-right)'],
      ['Safe area bottom', r.safe.bottom + ' px', 'env(safe-area-inset-bottom)'],
      ['Safe area left', r.safe.left + ' px', 'env(safe-area-inset-left)'],
      ['Tab bar', yn(r.tabbar), ':root.has-tabbar'],
      ['Tab bar at the side', yn(r.tabside), ':root.tabbar-side'],
      ['Side test', yn(r.tabsideFn), 'ADSPACE_TABSIDE()'],
      ['Build', r.build, 'build'],
      ['Browser', r.agent, 'navigator.userAgent']
    ];
  }

  function text() {
    return 'Screen check\n' + rows(read()).map(function (x) { return x[2] + ': ' + x[1]; }).join('\n');
  }

  function esc(s) { return window.ADspaceWords ? ADspaceWords.esc(s) : String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  function paint() {
    raf = 0;
    if (!host) return;
    var r = read();
    host.querySelector('.sc-list').innerHTML = rows(r).map(function (x) {
      return '<div' + (x[0] === 'Browser' ? ' class="sc-wide"' : '') + '><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>';
    }).join('');
    /* A band for each inset the device keeps, labelled with its size. */
    ['top', 'right', 'bottom', 'left'].forEach(function (k) {
      var el = host.querySelector('.sc-band-' + k), n = r.safe[k];
      el.hidden = !n;
      el.textContent = n ? k + ' ' + n : '';
    });
    /* A tick every 50 points along the top and the right edges. */
    var w = r.client[0], h = r.client[1], out = [];
    for (var x = 50; x < w; x += 50) out.push('<i class="sc-tick sc-tick-x" style="left:' + x + 'px"><b>' + x + '</b></i>');
    for (var y = 50; y < h; y += 50) out.push('<i class="sc-tick sc-tick-y" style="top:' + y + 'px"><b>' + y + '</b></i>');
    host.querySelector('.sc-ruler').innerHTML = out.join('');
  }
  function later() { if (!raf) raf = requestAnimationFrame(paint); }

  function bind(on) {
    var f = on ? 'addEventListener' : 'removeEventListener';
    window[f]('resize', later);
    window[f]('orientationchange', later);
    if (window.visualViewport) { visualViewport[f]('resize', later); visualViewport[f]('scroll', later); }
    document[f]('keydown', key);
    if (on) {
      mqs = ['(orientation: portrait)', '(display-mode: standalone)', '(pointer: coarse)', '(hover: hover)'].map(function (q) {
        var m = window.matchMedia(q);
        if (m.addEventListener) m.addEventListener('change', later); else if (m.addListener) m.addListener(later);
        return m;
      });
    } else {
      mqs.forEach(function (m) { if (m.removeEventListener) m.removeEventListener('change', later); else if (m.removeListener) m.removeListener(later); });
      mqs = [];
    }
  }
  function key(e) { if (e.key === 'Escape') shut(); }

  function shut() {
    if (!host) return;
    bind(false);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    host.remove();
    host = null;
    if (lastBtn && lastBtn.focus) try { lastBtn.focus(); } catch (e) {}
  }

  function open(from) {
    lastBtn = from || null;
    if (host) { paint(); return; }
    host = document.createElement('div');
    host.className = 'sc';
    host.id = 'screenCheck';
    host.innerHTML =
      '<div class="sc-frame" aria-hidden="true"></div>' +
      '<div class="sc-probe" aria-hidden="true"></div>' +
      '<div class="sc-band sc-band-top" aria-hidden="true" hidden></div>' +
      '<div class="sc-band sc-band-right" aria-hidden="true" hidden></div>' +
      '<div class="sc-band sc-band-bottom" aria-hidden="true" hidden></div>' +
      '<div class="sc-band sc-band-left" aria-hidden="true" hidden></div>' +
      '<div class="sc-ruler" aria-hidden="true"></div>' +
      '<section class="sc-card" role="dialog" aria-label="Screen check">' +
        '<h2 class="sc-title">Screen check</h2>' +
        '<dl class="sc-list"></dl>' +
        '<div class="sc-acts"><button class="btn btn-quiet" type="button" data-sc="close">Close</button>' +
        '<button class="btn btn-primary" type="button" data-sc="copy">Copy</button></div>' +
      '</section>';
    document.body.appendChild(host);
    host.querySelector('[data-sc="close"]').addEventListener('click', shut);
    host.querySelector('[data-sc="copy"]').addEventListener('click', function () {
      if (window.ADspaceCopy) ADspaceCopy.to(this, text());
    });
    bind(true);
    paint();
    try { host.querySelector('[data-sc="close"]').focus({ preventScroll: true }); } catch (e) {}
  }

  window.ADspaceScreenCheck = { open: open, shut: shut, text: text };
})();

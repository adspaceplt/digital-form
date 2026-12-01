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
  /* Its look comes with it, set on each element (a diagnostic nobody else
     meets, so no visitor carries it in the console's sheet; the weight
     budget). The outline, bands and ticks are tints mixed from tokens (red,
     blue, ink) so they read over any screen in a screenshot; never a status
     or an action. */
  var TINT = 'color-mix(in srgb, var(--action) 24%, transparent)';
  var VEIL = 'color-mix(in srgb, var(--raised) 80%, transparent)';
  var ABS = { position: 'absolute' };
  function env(k) { return 'env(safe-area-inset-' + k + ')'; }
  var S = {
    sc: { position: 'fixed', inset: '0', zIndex: 'var(--z-picker)', pointerEvents: 'none' },
    'sc-frame': { inset: '0', outline: '1px solid var(--dot-late)', outlineOffset: '-1px' },
    'sc-probe': { visibility: 'hidden', padding: [env('top'), env('right'), env('bottom'), env('left')].join(' ') },
    'sc-band': { display: 'flex', alignItems: 'center', justifyContent: 'center', background: TINT, color: 'var(--ink)', font: '600 12px/1 var(--font)' },
    'sc-band-top': { top: '0', left: '0', right: '0', height: env('top') },
    'sc-band-bottom': { bottom: '0', left: '0', right: '0', height: env('bottom') },
    'sc-band-left': { top: '0', bottom: '0', left: '0', width: env('left'), writingMode: 'vertical-rl' },
    'sc-band-right': { top: '0', bottom: '0', right: '0', width: env('right'), writingMode: 'vertical-rl' },
    'sc-tick': { display: 'block', background: 'var(--dot-late)' },
    'sc-lab': { position: 'absolute', font: '500 11px/1 var(--font)', color: 'var(--ink)', background: VEIL, padding: '1px 2px' },
    'sc-tick-x': { top: '0', width: '1px', height: '10px' },
    'sc-tick-y': { right: '0', height: '1px', width: '10px' },
    'sc-card': { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 'min(720px, calc(100% - 96px))',
      maxHeight: 'calc(100% - 96px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', pointerEvents: 'auto',
      background: 'var(--raised)', border: '1px solid var(--line-lift)', borderRadius: 'var(--radius-lg)',
      boxShadow: 'var(--shadow-lift)', color: 'var(--ink)' },
    'sc-title': { margin: '0 0 12px', font: '600 16px/1.3 var(--font-head)' },
    'sc-list': { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(290px, 100%), 1fr))', gap: '6px 24px',
      margin: '0', minHeight: '0', overflow: 'auto', lineHeight: '1.35' },
    'sc-row': { display: 'grid', gap: '12px' },
    'sc-wide': { gridColumn: '1 / -1' },
    'sc-dt': { color: 'var(--ink-mute)' },
    'sc-dd': { margin: '0', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' },
    'sc-acts': { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px', flex: 'none' }
  };
  /* Absolute unless the map says otherwise; a phone takes the panel's
     smaller padding, type and label column. */
  function dress(root) {
    var narrow = window.innerWidth <= 640;
    var els = [root].concat(Array.prototype.slice.call(root.querySelectorAll('[class]')));
    els.forEach(function (el) {
      String(el.className).split(' ').forEach(function (c) {
        if (!S[c]) return;
        if (/^sc-(frame|probe|band|tick|card)/.test(c)) Object.assign(el.style, ABS);
        Object.assign(el.style, S[c]);
      });
    });
    var card = root.querySelector('.sc-card'), list = root.querySelector('.sc-list');
    if (card) card.style.padding = narrow ? '14px' : '18px 20px';
    if (list) list.style.fontSize = narrow ? '14px' : '15px';
    Array.prototype.forEach.call(root.querySelectorAll('.sc-row'), function (el) {
      el.style.gridTemplateColumns = 'minmax(0, ' + (narrow ? '8.5em' : '9.5em') + ') minmax(0, 1fr)';
    });
    Array.prototype.forEach.call(root.querySelectorAll('.sc-tick-x .sc-lab'), function (el) { Object.assign(el.style, { top: '11px', left: '0', transform: 'translateX(-50%)' }); });
    Array.prototype.forEach.call(root.querySelectorAll('.sc-tick-y .sc-lab'), function (el) { Object.assign(el.style, { right: '11px', top: '0', transform: 'translateY(-50%)' }); });
  }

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
    var MODES = { standalone: 'Home screen app', fullscreen: 'Full screen', 'minimal-ui': 'Minimal browser bar', browser: 'Browser' };
    var mode = Object.keys(MODES).filter(function (m) { return mq('(display-mode: ' + m + ')'); })[0];
    var side = null;
    try { side = typeof window.ADSPACE_TABSIDE === 'function' ? !!window.ADSPACE_TABSIDE() : null; } catch (e) { side = null; }
    var b = document.getElementById('appVersion');
    return {
      inner: [window.innerWidth, window.innerHeight],
      client: [d.clientWidth, d.clientHeight],
      vv: v ? { w: px(v.width), h: px(v.height), l: px(v.offsetLeft), t: px(v.offsetTop), scale: px(v.scale) } : null,
      screen: [s.width, s.height], avail: [s.availWidth, s.availHeight],
      dpr: window.devicePixelRatio,
      orient: (o || 'Not available') + ', ' + (mq('(orientation: portrait)') ? 'portrait' : 'landscape'),
      mode: (mode ? MODES[mode] : 'Not available') + (navigator.standalone && mode !== 'standalone' ? ', added to Home Screen' : ''),
      pointer: mq('(pointer: coarse)') ? 'Touch' : mq('(pointer: fine)') ? 'Mouse' : 'None',
      anyPointer: mq('(any-pointer: coarse)') ? 'touch' : mq('(any-pointer: fine)') ? 'mouse' : '',
      hover: mq('(hover: hover)'),
      safe: insets(host.querySelector('.sc-probe')),
      tabbar: d.classList.contains('has-tabbar'), tabside: d.classList.contains('tabbar-side'), tabsideFn: side,
      build: b ? String(b.getAttribute('aria-label') || '').replace(/^Refresh app,\s*/, '') || 'Not available' : 'Not available',
      agent: navigator.userAgent
    };
  }

  function yn(x) { return x === null ? 'Not available' : x ? 'Yes' : 'No'; }
  function wh(a) { return a[0] + ' × ' + a[1]; }

  /* The screen's words are plain; the copied block names each browser value
     exactly, for whoever reads the paste. */
  function rows(r) {
    var v = r.vv;
    return [
      ['Window', wh(r.inner), 'window.innerWidth × innerHeight'],
      ['Page area', wh(r.client), 'documentElement.clientWidth × clientHeight'],
      ['Visible area', v ? v.w + ' × ' + v.h : 'Not available', 'visualViewport.width × height'],
      ['Visible area position', v ? v.l + ', ' + v.t : 'Not available', 'visualViewport.offsetLeft, offsetTop'],
      ['Zoom', v ? String(v.scale) : 'Not available', 'visualViewport.scale'],
      ['Screen', wh(r.screen), 'screen.width × height'],
      ['Usable screen', wh(r.avail), 'screen.availWidth × availHeight'],
      ['Pixel ratio', String(r.dpr), 'devicePixelRatio'],
      ['Orientation', r.orient, 'screen.orientation.type, (orientation)'],
      ['Display mode', r.mode, '(display-mode)'],
      ['Pointer', r.pointer + (r.anyPointer && r.anyPointer !== r.pointer.toLowerCase() ? ', also ' + r.anyPointer : ''), '(pointer), (any-pointer)'],
      ['Hover', yn(r.hover), '(hover)'],
      ['Safe area top', r.safe.top + ' px', 'env(safe-area-inset-top)'],
      ['Safe area right', r.safe.right + ' px', 'env(safe-area-inset-right)'],
      ['Safe area bottom', r.safe.bottom + ' px', 'env(safe-area-inset-bottom)'],
      ['Safe area left', r.safe.left + ' px', 'env(safe-area-inset-left)'],
      ['Tab bar', yn(r.tabbar), ':root.has-tabbar'],
      ['Tab bar at the side', yn(r.tabside), ':root.tabbar-side'],
      ['Side tab bar rule met', yn(r.tabsideFn), 'ADSPACE_TABSIDE()'],
      ['Version', r.build, 'build'],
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
      return '<div class="sc-row' + (x[0] === 'Browser' ? ' sc-wide' : '') + '"><dt class="sc-dt">' + esc(x[0]) + '</dt><dd class="sc-dd">' + esc(x[1]) + '</dd></div>';
    }).join('');
    /* A band for each inset the device keeps, labelled with its size. */
    ['top', 'right', 'bottom', 'left'].forEach(function (k) {
      var el = host.querySelector('.sc-band-' + k), n = r.safe[k];
      el.hidden = !n;
      el.textContent = n ? k.charAt(0).toUpperCase() + k.slice(1) + ' ' + n + ' px' : '';
    });
    /* A tick every 50 points along the top and the right edges. */
    var w = r.client[0], h = r.client[1], out = [];
    for (var x = 50; x < w; x += 50) out.push('<i class="sc-tick sc-tick-x" style="left:' + x + 'px"><b class="sc-lab">' + x + '</b></i>');
    for (var y = 50; y < h; y += 50) out.push('<i class="sc-tick sc-tick-y" style="top:' + y + 'px"><b class="sc-lab">' + y + '</b></i>');
    host.querySelector('.sc-ruler').innerHTML = out.join('');
    dress(host);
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

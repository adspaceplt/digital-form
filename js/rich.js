/* Rich text for a document's body (QR, 2026-12-06, item m): one toolbar
 * on every body box the letter pen draws (Bold, Italic, Underline,
 * Bulleted list, Numbered list; Cmd/Ctrl+B, I, U). The body is kept as
 * the text the pen reads (`ADspaceDocs.bodyBlocks`): a line a line, a
 * blank line between paragraphs, a list item a line opening `1.` or `•`,
 * and inside a line only <b>, <i> and <u>. Nothing else is ever markup:
 * the editor writes those six tags and the pen reads those six alone, so a
 * plain body is unchanged and a paste keeps only those formats.
 *
 * `ADspaceRich.attach(textarea)` hides the box and draws the editor after
 * it; the box stays the value every caller reads and sets (`.value`,
 * `input` events, `.focus()`), so a sheet's own code is unchanged.
 * `ADspaceRich.insert(el, text)` puts words at the editor's caret. */
(function () {
  'use strict';
  var ITEM = /^(\d{1,3}[.)]|[-•])\s+/;
  var TAGS = /<\/?(b|i|u)>/g;
  var NATIVE = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  var esc = function (s) { return window.ADspaceWords.esc(s); };
  var plain = function (s) { return String(s || '').replace(TAGS, ''); };

  /* Text to the editor: a block a line, an item marked for its indent. */
  function lineHtml(l) {
    var h = esc(l).replace(/&lt;(\/?)(b|i|u)&gt;/g, '<$1$2>');
    return '<div' + (ITEM.test(plain(l)) ? ' class="rt-item"' : '') + '>' + (h || '<br>') + '</div>';
  }
  function toHtml(text) {
    var t = String(text || '').replace(/\r/g, '');
    return t ? t.split('\n').map(lineHtml).join('') : '';
  }

  /* The editor (or a pasted fragment) back to text: block elements are
     lines, b/strong, i/em and u (and a span styled so) their tags; every
     other element is its words alone. A list pasted keeps its items. */
  var SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|TITLE|META|LINK|HEAD|IFRAME|OBJECT|EMBED|SVG|svg|CANVAS|VIDEO|AUDIO|SELECT|BUTTON|INPUT|TEXTAREA)$/;
  var BLOCK = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE|TR|SECTION|ARTICLE)$/;
  function inline(node, st) {
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function (n) {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/ /g, ' ').replace(/[\r\n]+/g, ' '); return; }
      if (n.nodeType !== 1 || n.nodeName === 'BR' || SKIP.test(n.nodeName)) return;
      var tag = n.nodeName, css = n.style || {}, wrap = [];
      if ((tag === 'B' || tag === 'STRONG' || /^(bold|[6-9]00)$/.test(css.fontWeight)) && !st.b) wrap.push('b');
      if ((tag === 'I' || tag === 'EM' || css.fontStyle === 'italic') && !st.i) wrap.push('i');
      if ((tag === 'U' || /underline/.test(css.textDecoration || css.textDecorationLine || '')) && !st.u) wrap.push('u');
      var next = { b: st.b || wrap.indexOf('b') > -1, i: st.i || wrap.indexOf('i') > -1, u: st.u || wrap.indexOf('u') > -1 };
      var inner = inline(n, next);
      if (!inner) return;
      out += wrap.map(function (t) { return '<' + t + '>'; }).join('') + inner + wrap.slice().reverse().map(function (t) { return '</' + t + '>'; }).join('');
    });
    return out;
  }
  function lines(root) {
    var out = [], cur = null;
    var flush = function () { if (cur !== null) { out.push(cur); cur = null; } };
    var walk = function (node, list) {
      Array.prototype.forEach.call(node.childNodes, function (n) {
        if (n.nodeType === 1 && (n.nodeName === 'UL' || n.nodeName === 'OL')) { flush(); walk(n, { n: n.nodeName === 'OL' ? 1 : 0 }); return; }
        if (n.nodeType === 1 && BLOCK.test(n.nodeName)) {
          flush();
          var hasBlock = Array.prototype.some.call(n.childNodes, function (c) { return c.nodeType === 1 && (BLOCK.test(c.nodeName) || /^(UL|OL)$/.test(c.nodeName)); });
          if (hasBlock) { walk(n, null); return; }
          var t = inline(n, {}).replace(/\s+$/, '');
          if (n.nodeName === 'LI' && list) t = (list.n ? (list.n++) + '. ' : '• ') + t.replace(/^\s+/, '');
          out.push(t);
          return;
        }
        if (n.nodeType === 1 && SKIP.test(n.nodeName)) return;
        if (n.nodeType === 1 && n.nodeName === 'BR') { if (cur === null) cur = ''; flush(); return; }
        var frag = document.createElement('span'); frag.appendChild(n.cloneNode(true));
        cur = (cur || '') + inline(frag, {});
      });
      flush();
    };
    walk(root, null);
    return out;
  }
  /* A tidy text: each line's formats written one way (b outside i
     outside u, no empty or touching pairs), a {field} whole inside or
     outside a format, the list mark outside the tags, no blank lines at
     either end. */
  var FIELD = /\{[^{}]*\}/g;
  function canon(l) {
    /* A format opened inside a field opens before it; one closed inside
       closes after it. */
    l = l.replace(FIELD, function (f) {
      var open = '', close = '';
      var bare = f.replace(TAGS, function (t) { if (t.charAt(1) === '/') close += t; else open += t; return ''; });
      return open + bare + close;
    });
    var out = '', st = { b: false, i: false, u: false }, last = 0, m, depth = { b: 0, i: 0, u: 0 };
    var ORDER = ['b', 'i', 'u'];
    var to = function (want) {
      var k = 0;
      while (k < 3 && st[ORDER[k]] === want[ORDER[k]]) k++;
      if (k === 3) return;
      for (var j = 2; j >= k; j--) if (st[ORDER[j]]) out += '</' + ORDER[j] + '>';
      for (j = k; j < 3; j++) if (want[ORDER[j]]) out += '<' + ORDER[j] + '>';
      st = { b: want.b, i: want.i, u: want.u };
    };
    var put = function (t) { if (!t) return; to({ b: depth.b > 0, i: depth.i > 0, u: depth.u > 0 }); out += t; };
    var re = /<(\/?)(b|i|u)>/g;
    while ((m = re.exec(l))) { put(l.slice(last, m.index)); depth[m[2]] = Math.max(0, depth[m[2]] + (m[1] ? -1 : 1)); last = re.lastIndex; }
    put(l.slice(last));
    to({ b: false, i: false, u: false });
    return out;
  }
  function tidy(ls) {
    return ls.map(function (l) {
      return canon(l).replace(/^((?:<[biu]>)+)(\d{1,3}[.)]|[-•])\s+/, '$2 $1');
    }).join('\n').replace(/^\n+|\n+$/g, '');
  }
  function textOf(root) { return tidy(lines(root)); }

  function blockOf(ed, node) {
    while (node && node.parentNode !== ed) node = node.parentNode;
    return node && node.nodeType === 1 ? node : null;
  }
  function caretAtEnd(el) {
    var r = document.createRange(), s = window.getSelection();
    r.selectNodeContents(el); r.collapse(false); s.removeAllRanges(); s.addRange(r);
  }
  /* The mark a new item takes after this one: its number plus one, else a bullet. */
  function nextMark(t) {
    var m = /^(\d{1,3})([.)])\s/.exec(plain(t));
    return m ? (Number(m[1]) + 1) + m[2] + ' ' : '• ';
  }

  var ICON = {
    ul: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="2.5" cy="4" r="1" fill="currentColor" stroke="none"/><circle cx="2.5" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="2.5" cy="12" r="1" fill="currentColor" stroke="none"/><path d="M6 4h8M6 8h8M6 12h8" fill="none" stroke="currentColor"/></svg>',
    ol: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.6 2.6 2.8 2v4M1.6 6h2.4M1.5 10.2c.3-.6 2.4-.7 2.1.5L1.5 14h2.6M6.5 4h7.5M6.5 8h7.5M6.5 12h7.5" fill="none" stroke="currentColor"/></svg>'
  };
  var TOOLS = [
    ['bold', 'Bold', '<b>B</b>', 'B'], ['italic', 'Italic', '<i>I</i>', 'I'], ['underline', 'Underline', '<u>U</u>', 'U'],
    ['ul', 'Bulleted list', ICON.ul], ['ol', 'Numbered list', ICON.ol]
  ];
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || '');

  function attach(ta) {
    if (!ta || ta.rtEd) return ta && ta.rtEd;
    var box = document.createElement('div'), bar = document.createElement('div'), ed = document.createElement('div');
    box.className = 'rt';
    bar.className = 'rt-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Text format');
    bar.innerHTML = TOOLS.map(function (t) {
      var key = t[3] ? ' (' + (mac ? '⌘' : 'Ctrl+') + t[3] + ')' : '';
      return '<button class="iconbtn rt-tool" type="button" data-rt="' + t[0] + '" aria-label="' + t[1] + '" title="' + t[1] + key + '" aria-pressed="false">' + t[2] + '</button>';
    }).join('');
    ed.className = 'textarea rt-ed';
    ed.contentEditable = 'true';
    ed.setAttribute('role', 'textbox'); ed.setAttribute('aria-multiline', 'true');
    if (ta.getAttribute('placeholder')) ed.setAttribute('data-placeholder', ta.getAttribute('placeholder'));
    if (ta.hasAttribute('aria-required')) ed.setAttribute('aria-required', 'true');
    if (ta.hasAttribute('data-tplfield')) ed.setAttribute('data-tplfield', '');
    if (ta.getAttribute('lang')) ed.setAttribute('lang', ta.getAttribute('lang'));
    var label = ta.id && document.querySelector('label[for="' + ta.id + '"]');
    if (label) {
      if (!label.id) label.id = ta.id + 'Label';
      ed.setAttribute('aria-labelledby', label.id);
      label.addEventListener('click', function (e) { e.preventDefault(); ed.focus(); });
    }
    box.appendChild(bar); box.appendChild(ed);
    ta.parentNode.insertBefore(box, ta.nextSibling);
    ta.classList.add('rt-src'); ta.tabIndex = -1; ta.setAttribute('aria-hidden', 'true');
    ta.rtEd = ed; ed.rtSrc = ta;

    var syncing = false;
    var paint = function () { ed.innerHTML = toHtml(NATIVE.get.call(ta)); };
    /* The box answers its own value; a value set by a sheet repaints the editor. */
    Object.defineProperty(ta, 'value', { configurable: true,
      get: function () { return NATIVE.get.call(ta); },
      set: function (v) { NATIVE.set.call(ta, v); if (!syncing) paint(); } });
    ta.focus = function () { ed.focus(); caretAtEnd(ed); };
    var marks = function () {
      Array.prototype.forEach.call(ed.children, function (b) { b.classList.toggle('rt-item', ITEM.test(b.textContent.replace(/ /g, ' '))); });
    };
    var sync = function () {
      marks();
      var t = textOf(ed);
      if (!t && ed.innerHTML) ed.innerHTML = '';
      if (t === NATIVE.get.call(ta)) return;
      syncing = true; ta.value = t; syncing = false;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    var state = function () {
      Array.prototype.forEach.call(bar.querySelectorAll('[data-rt]'), function (b) {
        var k = b.getAttribute('data-rt'), on = false;
        if (k === 'bold' || k === 'italic' || k === 'underline') { try { on = document.queryCommandState(k); } catch (e) { on = false; } }
        else {
          var blk = blockOf(ed, (window.getSelection() || {}).anchorNode);
          var t = blk ? blk.textContent : '';
          on = k === 'ol' ? /^\d{1,3}[.)]\s/.test(t) : /^[-•]\s/.test(t);
        }
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('is-on', on);
      });
    };
    /* A list press marks the lines the selection covers, or takes their
       marks off where every line already carries that kind. */
    var list = function (kind) {
      var s = window.getSelection();
      if (!s.rangeCount || !ed.contains(s.anchorNode)) { ed.focus(); caretAtEnd(ed); }
      if (!ed.children.length) ed.innerHTML = '<div><br></div>';
      var r = window.getSelection().getRangeAt(0);
      var a = blockOf(ed, r.startContainer) || ed.firstChild, z = blockOf(ed, r.endContainer) || a;
      var picked = [], on = false;
      Array.prototype.forEach.call(ed.children, function (b) { if (b === a) on = true; if (on) picked.push(b); if (b === z) on = false; });
      var is = function (b) { return kind === 'ol' ? /^\d{1,3}[.)]\s/.test(b.textContent) : /^[-•]\s/.test(b.textContent); };
      var off = picked.every(is), n = 0;
      picked.forEach(function (b) {
        var first = b.firstChild;
        while (first && first.nodeType === 1 && first.nodeName !== 'BR' && first.firstChild) first = first.firstChild;
        var strip = function () {
          if (first && first.nodeType === 3) first.nodeValue = first.nodeValue.replace(ITEM, '');
        };
        strip();
        if (off) return;
        var mark = kind === 'ol' ? (++n) + '. ' : '• ';
        if (first && first.nodeType === 3) first.nodeValue = mark + first.nodeValue;
        else b.insertBefore(document.createTextNode(mark), b.firstChild);
      });
      caretAtEnd(picked[picked.length - 1]);
      sync(); state();
    };
    bar.addEventListener('mousedown', function (e) { if (e.target.closest('[data-rt]')) e.preventDefault(); });
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rt]'); if (!b) return;
      var k = b.getAttribute('data-rt');
      if (k === 'ul' || k === 'ol') { list(k); return; }
      if (!ed.contains((window.getSelection() || {}).anchorNode)) { ed.focus(); caretAtEnd(ed); }
      document.execCommand('styleWithCSS', false, false);
      document.execCommand(k, false, null);
      sync(); state();
    });
    ed.addEventListener('input', sync);
    ed.addEventListener('keyup', state);
    ed.addEventListener('mouseup', state);
    ed.addEventListener('focus', state);
    ed.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      var blk = blockOf(ed, (window.getSelection() || {}).anchorNode);
      var t = blk ? blk.textContent.replace(/ /g, ' ') : '';
      if (!ITEM.test(t)) return;
      /* Enter on an empty item ends the list; on an item, the next takes its mark. */
      if (!t.replace(ITEM, '').trim()) {
        e.preventDefault(); blk.innerHTML = '<br>'; caretAtEnd(blk); sync(); state(); return;
      }
      /* Split here and now, never a frame later: a second Enter typed
         at once meets the new item already marked. */
      e.preventDefault();
      var mark = nextMark(t);
      document.execCommand('insertParagraph', false, null);
      var nb = blockOf(ed, (window.getSelection() || {}).anchorNode);
      if (nb && nb !== blk && !ITEM.test(nb.textContent.replace(/\u00a0/g, ' '))) {
        var first = nb.firstChild;
        while (first && first.nodeType === 1 && first.nodeName !== 'BR' && first.firstChild) first = first.firstChild;
        var tn = document.createTextNode(mark);
        if (first && first.nodeType === 3) first.parentNode.insertBefore(tn, first);
        else nb.insertBefore(tn, nb.firstChild);
        var r = document.createRange(), s = window.getSelection();
        r.setStart(tn, mark.length); r.collapse(true); s.removeAllRanges(); s.addRange(r);
      }
      sync(); state();
    });
    /* A paste keeps its lines, lists, bold, italic and underline alone. */
    ed.addEventListener('paste', function (e) {
      var cd = e.clipboardData; if (!cd) return;
      e.preventDefault();
      var html = cd.getData('text/html'), text;
      if (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        text = tidy(lines(doc.body));
      } else text = String(cd.getData('text/plain') || '').replace(/\r/g, '');
      if (!text) return;
      if (text.indexOf('\n') < 0 && !/<[biu]>/.test(text)) document.execCommand('insertText', false, text);
      else document.execCommand('insertHTML', false, toHtml(text));
      sync();
    });
    paint();
    return ed;
  }
  /* Words at the editor's caret (a field's {name}), else at its end. */
  function insert(el, words) {
    var ed = el && (el.rtEd || (el.rtSrc ? el : null));
    if (!ed) return false;
    /* A press elsewhere (a field's button) may have taken the focus: the
       caret the editor last held is put back before the words go in. */
    var s = window.getSelection();
    var r = s.rangeCount && ed.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    ed.focus();
    if (r) { s.removeAllRanges(); s.addRange(r); } else caretAtEnd(ed);
    document.execCommand('insertText', false, words);
    return true;
  }
  window.ADspaceRich = { attach: attach, insert: insert, plain: plain, text: textOf, html: toHtml };
})();

/* The template store's page engine, the readers every page that shows the
 * store's words loads (docs/rules/mechanisms.md, The template store):
 *   fill(text, values)       { text, html, missing }, escaped as inserted
 *   texts(keys, lang, at)    a signed-out page's wording { say, subject }
 *   lines(keys), line(key, lang, values)   a page's consent lines
 *   set(name, lang)          one set's words in force today
 * The editor's half (names, render, said) is js/tpledit.js, loaded with
 * nothing until an editor asks for it. */
(function () {
  'use strict';
  var W = function () { return window.ADspaceWords; };
  /* A placeholder, or a block's marker naming its field ({?f}, {!f}, {/f}). */
  var FIELD = /\{\s*[?!\/]?([^{}]*)\}/g;

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }

  /* A text's optional parts, `template_blocks`' twin: {?field}…{/field}
     kept where the field has a value, {!field}…{/field} where it has none;
     blocks of different fields nest (QR, 2026-12-09). */
  var OPEN = /\{\s*([?!])([^{}]*)\}/, CLOSE = /\{\s*\/([^{}]*)\}/g;
  function blocks(text, vals) {
    var src = String(text == null ? '' : text), out = '', m;
    while ((m = OPEN.exec(src))) {
      var neg = m[1] === '!', name = norm(m[2]);
      out += src.slice(0, m.index);
      src = src.slice(m.index + m[0].length);
      CLOSE.lastIndex = 0;
      var c, end = -1, clen = 0;
      while ((c = CLOSE.exec(src))) { if (norm(c[1]) === name) { end = c.index; clen = c[0].length; break; } }
      if (end < 0) continue;
      var has = String(vals[name] == null ? '' : vals[name]).trim() !== '';
      src = has !== neg ? src.slice(0, end) + src.slice(end + clen) : src.slice(end + clen);
    }
    return (out + src).replace(CLOSE, '');
  }

  function fill(text, values) {
    var vals = {}, plain = '', html = '', missing = [], last = 0, m;
    Object.keys(values || {}).forEach(function (k) { vals[norm(k)] = values[k]; });
    var src = blocks(text, vals);
    FIELD.lastIndex = 0;
    while ((m = FIELD.exec(src))) {
      var lit = src.slice(last, m.index), k = norm(m[1]);
      var v = vals[k] == null ? '' : String(vals[k]);
      plain += lit;
      html += W().esc(lit);
      if (v.trim()) {
        plain += v;
        html += W().esc(v);
      } else {
        plain += '{' + k + '}';
        html += W().esc('{' + k + '}');
        if (missing.indexOf(k) < 0) missing.push(k);
      }
      last = FIELD.lastIndex;
    }
    plain += src.slice(last);
    html += W().esc(src.slice(last));
    return { text: plain, html: html, missing: missing };
  }

  /* The wording of the public kinds (`template_texts`: a quotation's
     terms), every key in force on a Malaysian day or none: a key the
     database does not answer rejects, so nothing is drawn with its words
     left out. Kept for the page's life by language, day and keys. */
  var BOOKS = {};
  function texts(keys, lang, at) {
    var api = window.ADspaceAPI && window.ADspaceAPI.client;
    var id = (lang || 'en') + '|' + (at || '') + '|' + keys.join(',');
    if (BOOKS[id]) return BOOKS[id];
    if (!api) return Promise.reject(new Error('no-client'));
    BOOKS[id] = api.rpc('template_texts', { p_keys: keys, p_lang: lang || 'en', p_at: at || null }).then(function (r) {
      var d = r && r.data;
      if (r.error || !d || !d.ok) throw new Error((d && d.error) || (r.error && r.error.code) || 'failed');
      var all = d.texts || {};
      var row = function (k) { if (!all[k]) throw new Error('not-found ' + k); return all[k]; };
      return {
        say: function (k, values) { return fill(row(k).body, values).text; },
        subject: function (k) { return row(k).subject; }
      };
    });
    BOOKS[id].catch(function () { delete BOOKS[id]; });
    return BOOKS[id];
  }

  /* A page's consent lines (`consent_lines`, open to a signed-out page):
     { key: { en, zh } }, the agency's names filled by the database, each
     key read once. A refusal, or a key not answered, rejects: the page
     draws its failure, never a form with nothing to agree to. */
  var held = {};
  function lines(keys) {
    var api = window.ADspaceAPI && window.ADspaceAPI.client;
    var want = keys.filter(function (k) { return !held[k]; });
    if (!want.length) return Promise.resolve(held);
    if (!api) return Promise.reject(new Error('no-client'));
    return api.rpc('consent_lines', { p_keys: want }).then(function (r) {
      var d = r.data || {};
      if (r.error || !d.ok || !d.lines) throw r.error || new Error(d.error || 'consent-lines');
      want.forEach(function (k) {
        if (!d.lines[k] || !d.lines[k].en) throw new Error('consent-line ' + k);
        held[k] = d.lines[k];
      });
      return held;
    });
  }
  /* One line held, in the language asked (English where it has none),
     its page's fields filled: { text, html, missing }. */
  function line(key, lang, values) {
    var x = held[key];
    return x ? fill(x[lang] || x.en, values) : { text: '', html: '', missing: [] };
  }

  /* A page's set of words (release 16: the guides, the performance words,
     the ad report's notes; `wording_read`), read once a page and kept. A
     read that fails is not kept, so the next asks again; it answers null,
     and the page says its words cannot be loaded, never draws without them. */
  var sets = {};
  function set(name, lang) {
    var k = name + ':' + (lang === 'zh' ? 'zh' : 'en');
    if (sets[k]) return sets[k];
    var api = window.ADspaceAPI && window.ADspaceAPI.client;
    if (!api) return Promise.resolve(null);
    sets[k] = Promise.resolve(api.rpc('wording_read', { p_set: name, p_lang: lang === 'zh' ? 'zh' : 'en' })).then(function (r) {
      var d = r && !r.error && r.data;
      if (!d || !d.ok || !d.words) { delete sets[k]; return null; }
      return d.words;
    }).catch(function () { delete sets[k]; return null; });
    return sets[k];
  }

  window.ADspaceTpl = { field: FIELD, norm: norm, blocks: blocks, fill: fill, texts: texts, lines: lines, line: line, set: set };
})();

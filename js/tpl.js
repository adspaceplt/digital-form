/* The template store's page engine (2026-11-28; restructure release 11,
 * 2026-11-28-template-store.sql). The one copy of how a page fills a
 * template: the database renders what is sent (`template_render`), this
 * previews what is typed, the same way, so the two never disagree.
 *
 *   ADspaceTpl.names(text)                 the placeholders, each once, in order
 *   ADspaceTpl.fill(text, values)          { text, html, missing }
 *   ADspaceTpl.render(key, lang, opts)     the database's render, a promise
 *   ADspaceTpl.said(res)                   a refusal in the team's words
 *   ADspaceTpl.texts(keys, lang, at)       a signed-out page's wording, a promise
 *                                          of { say(key, values), subject(key) }
 *   ADspaceTpl.lines(keys)                 a page's consent lines, read once
 *   ADspaceTpl.line(key, lang, values)     one of them filled: { text, html, missing }
 *   ADspaceTpl.set(name, lang)             one set's words in force today, a
 *                                          promise of { key: { subject, body } }
 *
 * A placeholder is `{field}`, read in any case and spacing. Each value is
 * escaped where it is inserted (ADspaceWords.esc), the words around it
 * too; a field with no value is kept as `{field}` and named in `missing`,
 * never left blank. The quotation's terms read it (release 13): the PDF
 * (js/quotepdf.js) and the quotation page (js/quote.js); the HR documents
 * fill their clauses with it (release 14: js/hrdocs.js on /careers/ and
 * the console); the consent lines a page asks agreement to are the
 * store's (`consent_lines`, release 15): the supplier, details and careers
 * pages and a colleague's employee record read them here. */
(function () {
  'use strict';
  var W = function () { return window.ADspaceWords; };
  var FIELD = /\{([^{}]*)\}/g;

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }

  function names(text) {
    var out = [];
    String(text == null ? '' : text).replace(FIELD, function (m, k) {
      k = norm(k);
      if (out.indexOf(k) < 0) out.push(k);
      return m;
    });
    return out;
  }

  function fill(text, values) {
    var src = String(text == null ? '' : text), vals = {}, plain = '', html = '', missing = [], last = 0, m;
    Object.keys(values || {}).forEach(function (k) { vals[norm(k)] = values[k]; });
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

  /* opts: record (uuid), values ({ field: value }), at (YYYY-MM-DD),
     strict (refuse a field with no value). */
  function render(key, lang, opts) {
    var o = opts || {}, api = window.ADspaceAPI && window.ADspaceAPI.client;
    if (!api) return Promise.resolve({ error: 'no-client' });
    return api.rpc('template_render', {
      p_key: key, p_lang: lang, p_record: o.record || null, p_values: o.values || null,
      p_at: o.at || null, p_strict: !!o.strict
    }).then(function (r) {
      if (r.error) return { error: r.error.code === 'PGRST202' ? 'missing' : 'failed', detail: r.error };
      return r.data || { error: 'failed' };
    });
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

  var SAID = {
    denied: 'You do not have permission to change templates. Please ask an admin.',
    'not-found': 'This template no longer exists.',
    live: 'A live version cannot be changed. Add a new version instead.',
    past: 'Choose today or a later date.',
    'bad-date': 'Choose a date.',
    'bad-subject': 'Enter a subject of 200 characters or fewer.',
    'bad-body': 'Enter a message of 20,000 characters or fewer.'
  };
  function said(res) {
    var d = res || {}, L = W().line;
    if (!d.error) return '';
    if (d.error === 'missing') return L.notYet;
    if (d.error === 'stale') return L.stale;
    if (d.error === 'unknown-field') return L.unknownField(d.field, d.fields);
    if (d.error === 'missing-field') return 'Enter a value for ' + (d.fields || []).map(function (f) { return '{' + f + '}'; }).join(', ') + '.';
    if (d.error === 'before-current') return 'Choose ' + (window.ADspaceClock ? window.ADspaceClock.date(d.from) : d.from) + ' or a later date.';
    return SAID[d.error] || W().en.notSaved;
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


  window.ADspaceTpl = { names: names, fill: fill, render: render, said: said, texts: texts, lines: lines, line: line, set: set };
})();

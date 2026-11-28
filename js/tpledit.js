/* The template store's editing half (docs/rules/mechanisms.md, The
 * template store): what an editor previews and sends, beside the readers in
 * js/tpl.js, which it needs first. No page loads it yet; an editor lists it
 * as its own on-demand script, never as a tag.
 *   ADspaceTpl.names(text)              the placeholders, each once, in order
 *   ADspaceTpl.render(key, lang, opts)  the database's render, a promise
 *   ADspaceTpl.said(res)                a refusal in the team's words */
(function () {
  'use strict';
  var T = window.ADspaceTpl;
  var W = function () { return window.ADspaceWords; };
  var FIELD = T.field, norm = T.norm;

  function names(text) {
    var out = [];
    String(text == null ? '' : text).replace(FIELD, function (m, k) {
      k = norm(k);
      if (out.indexOf(k) < 0) out.push(k);
      return m;
    });
    return out;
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

  T.names = names;
  T.render = render;
  T.said = said;
})();

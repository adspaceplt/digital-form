/* ADspaceConfirm — asking before an act, on the page.
 *
 * `js/ask.js` is the one copy of asking for ONE VALUE, and it deliberately
 * holds no sheet: where a value is all that is wanted, a field growing out of
 * the control that needs it is the lighter shape. This file is the other half,
 * and the portal's own rule says which: where an act has a CONSEQUENCE that
 * must be stated before it is agreed to, the question is a sheet, because a
 * field growing out of a button hides exactly the part that matters.
 *
 * Until now that rule was honoured in the console by `window.confirm` and
 * `window.prompt` thirty-one times over — a browser dialog, which this portal
 * has already ruled out twice in writing: it cannot be styled, it cannot be
 * translated (the buttons stay in the browser's language), and on a phone it
 * is a system sheet that takes the reader off the page they are acting on. The
 * client-facing pages were cleared of them in two earlier batches; this is the
 * console's.
 *
 * Nothing new is invented. The sheet is `.sheet` > `.sheet-card`, the same
 * component the Letter of Offer's void and delete already use, built once and
 * kept, so every question in the console is one shape. What it adds over a
 * browser dialog: the consequence reads as a line rather than as a second
 * paragraph of the title, the destructive answer is red and the way out is
 * quiet, Escape and the scrim both cancel, focus is trapped and handed back to
 * the control that opened it, and a value can be asked for in the same breath
 * as the question rather than in a second dialog after it.
 *
 *   ADspaceConfirm.ask({ title, body, go, tone }, onYes)
 *   ADspaceConfirm.ask({ …, field: { label, placeholder, rows, required } }, onYes)
 *   ADspaceConfirm.ask({ …, field: { …, match: 'HKL LIM' } }, onYes)
 *   ADspaceConfirm.ask({ …, field: { …, choices: [['a','A'], …] } }, onYes)
 *   ADspaceConfirm.ask({ …, fields: […], check: function (values) { return 'Why not' or '' } }, onYes)
 *   ADspaceConfirm.ask({ …, wait: true }, function (v) { return promiseOf('' or 'Why not') })
 *   ADspaceConfirm.ask({ …, alt: { label, run: function (v, btn) { return promiseOf('' or 'Why not') } } }, onYes)
 *   ADspaceConfirm.ask({ …, mail: function (fieldOf, host) { draw what will be sent into host } }, onYes)
 *   ADspaceConfirm.dup({ what, did, at, by, auto, to, note, go, wait, gate }, onYes)
 *
 * A field may be `tick: true` (a checkbox with its label, answering 'on' or
 * '', never required), and a field of two to four `choices` may be
 * `seg: true` (the segment, js/form.js), as a choice of two reads.
 *
 * `onYes` is called with the field's value where there is one and with `true`
 * where there is not. Cancel calls nothing: walking away is not a decision.
 */
(function () {
  'use strict';

  var sheet = null, card = null, elTitle, elBody, elFields, elDup,
      elGo, elAlt, elCancel, elClose, elMsg;
  var open = false, cb = null, opts = null, lastFocus = null;
  /* One row a field: { spec, input }. A question asks for nothing, for one
     value, or — where the act needs two things stated together, as setting a
     service line by hand needs the state and the reason — for a short list of
     them. Two sheets in a row is the fault this file exists to remove. */
  var rows = [];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fieldOf(name) {
    for (var i = 0; i < rows.length; i++) if (rows[i].spec.name === name) return rows[i].input;
    return null;
  }

  function build() {
    if (sheet) return;
    sheet = el('div', 'sheet');
    sheet.id = 'askSheet';
    sheet.hidden = true;

    card = el('div', 'sheet-card askcard');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'askSheetTitle');
    card.setAttribute('tabindex', '-1');

    var head = el('div', 'sheet-head');
    elTitle = el('h3');
    elTitle.id = 'askSheetTitle';
    elClose = el('button', 'iconbtn');
    elClose.type = 'button';
    elClose.setAttribute('aria-label', 'Close');
    elClose.innerHTML = window.ADspaceIcons.glyph('x');
    head.appendChild(elTitle);
    head.appendChild(elClose);

    var body = el('div', 'sheet-body');
    elBody = el('p', 'askline');
    elFields = el('div', 'askfields');
    elFields.hidden = true;
    /* A possible duplicate's box (`dup`): what was done before, led by the
       amber dot, its facts under it. */
    elDup = el('div', 'askdup');
    elDup.hidden = true;
    body.appendChild(elDup);
    body.appendChild(elBody);
    body.appendChild(elFields);

    var foot = el('div', 'sheet-foot askfoot');
    elGo = el('button', 'btn btn-primary');
    elGo.type = 'button';
    elGo.id = 'askGo';
    /* `alt`: a second answer beside the primary, tonal (Copy for WhatsApp
       beside Send, FEEDBACK COPIED FOR WHATSAPP, 2026-11-27): the same
       fields, checked the same way, answered as `wait` is. */
    elAlt = el('button', 'btn');
    elAlt.type = 'button';
    elAlt.id = 'askAlt';
    elAlt.hidden = true;
    elCancel = el('button', 'btn btn-quiet', 'Cancel');
    elCancel.type = 'button';
    elCancel.id = 'askCancel';
    foot.appendChild(elGo);
    foot.appendChild(elAlt);
    foot.appendChild(elCancel);

    elMsg = el('div', 'msg');

    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(foot);
    card.appendChild(elMsg);
    sheet.appendChild(card);
    document.body.appendChild(sheet);

    elCancel.addEventListener('click', cancel);
    elClose.addEventListener('click', cancel);
    elGo.addEventListener('click', function () { go(false); });
    elAlt.addEventListener('click', function () { go(true); });
    /* The scrim cancels; a press inside the card does not. */
    sheet.addEventListener('mousedown', function (e) { if (e.target === sheet) cancel(); });
    document.addEventListener('keydown', key, true);
  }

  /* Focus is trapped while the sheet is open, and handed back to the control
     that opened it on close: a question that steals focus and does not return
     it leaves a keyboard somewhere nobody chose. */
  function focusables() {
    return Array.prototype.filter.call(
      card.querySelectorAll('button, input, select, textarea, [href]'),
      function (n) { return !n.disabled && n.offsetParent !== null; });
  }

  function key(e) {
    if (!open) return;
    /* A long list's finder (js/form.js §8) opened from a field here answers
       its own keys: Enter picks, Escape shuts the finder, not the question. */
    var pk = document.getElementById('pickerBox');
    if (pk && !pk.hidden && (pk.contains(e.target) || e.key === 'Escape')) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
    /* Enter answers the question from a field, a one-line box included,
       but never while an input method is composing: there it picks the
       word (pinyin's Enter), and sending then sent half a reason. */
    /* The chord (Cmd or Ctrl + Enter) never presses a red answer, as
       js/sheet.js holds for every sheet: a delete is pressed, never chorded. */
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && opts && opts.tone === 'danger') { e.preventDefault(); return; }
    /* A possible duplicate is answered by a press on Send again alone: an
       Enter from the card, or the chord, never sends it twice. */
    if (e.key === 'Enter' && opts && opts.dup && e.target !== elGo && e.target !== elAlt) { e.preventDefault(); return; }
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229
        && e.target !== elCancel && e.target !== elClose
        && (e.target.tagName !== 'TEXTAREA' || e.target.hasAttribute('data-oneline'))) {
      e.preventDefault(); go(false); return;
    }
    if (e.key !== 'Tab') return;
    var list = focusables();
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function say(text, tone) {
    elMsg.textContent = text || '';
    elMsg.className = 'msg' + (text ? ' ' + (tone || 'err') : '');
  }

  /* A number asked for as text (a count typed back, the next task number)
     stays a field, with the number keyboard on a phone. */
  function numeric(f) {
    var digits = /^\d+$/;
    if (f.code) return true;
    return digits.test(String(f.match == null ? '' : f.match)) ||
      (f.match == null && digits.test(String(f.value == null ? '' : f.value)));
  }

  function valueOf(r) {
    if (r.input.type === 'checkbox') return r.input.checked ? 'on' : '';
    var raw = r.input.value == null ? '' : String(r.input.value);
    return r.input.tagName === 'SELECT' ? raw : raw.trim();
  }

  function go(useAlt) {
    if (!open) return;
    if (useAlt && !(opts && opts.alt)) return;
    var i, r, v;
    for (i = 0; i < rows.length; i++) {
      r = rows[i]; v = valueOf(r);
      /* The one save check (js/form.js §10): nothing typed, spaces alone,
         or a value not of the field's kind (a number, an amount, a date, an
         email, a web address) is refused with the field named. */
      var F = window.ADspaceForm, why = '';
      var need = r.spec.required !== false && !r.spec.tick;
      if (F && F.problem && !r.spec.tick) {
        why = F.problem(r.input, { required: need, label: r.spec.label ? F.nameOf(r.spec.label) : '', rawLabel: r.spec.label || '', need: r.spec.need, kind: r.spec.check });
      } else if (need && !v) why = r.spec.need || window.ADspaceWords.en.checkEnter.replace('{x}', r.spec.label || 'reason');
      if (why) {
        say(why);
        r.input.setAttribute('aria-invalid', 'true');
        r.input.focus();
        return;
      }
      r.input.removeAttribute('aria-invalid');
      if (r.spec.match && v.toLowerCase() !== String(r.spec.match).toLowerCase()) {
        say(r.spec.mismatch || 'That does not match. Enter it exactly as shown.');
        r.input.focus();
        if (r.input.select) r.input.select();
        return;
      }
    }
    var fn = useAlt ? opts.alt.run : cb, arg;
    /* A Delete pressed at Edit (js/delreq.js): the reason for the request
       is the request's, never handed to the screen's own answer. */
    var DR = window.ADspaceDelReq;
    if (DR && DR.asking()) {
      rows = rows.filter(function (x) {
        if (x.spec.name === '__reason') { DR.reason(valueOf(x)); return false; }
        if (x.spec.reasonToo) DR.reason(valueOf(x));
        return true;
      });
    }
    if (DR && DR.closed) DR.closed(true);
    if (!rows.length) arg = true;
    else if (rows.length === 1 && !rows[0].spec.name) arg = valueOf(rows[0]);
    else {
      arg = {};
      rows.forEach(function (x, n) { arg[x.spec.name || ('f' + n)] = valueOf(x); });
    }
    /* `check(values)` answers a refusal the fields cannot state alone (an
       end before its start): said in place, with the sheet and what was
       typed kept, rather than after it has closed. */
    if (opts && typeof opts.check === 'function') {
      var why = opts.check(arg);
      if (why) { say(why); if (rows[0]) rows[0].input.focus(); return; }
    }
    /* `wait`: the act answers before the question shuts (a delete the
       server refuses, a wrong delete code): `onYes` returns a promise of ''
       when done or the refusal's words, said in place with what was typed
       kept; meanwhile the answer is out and cannot be pressed twice. */
    /* The act is called within the press itself, so what it does needs
       the press (a copy to the clipboard) is still allowed to. */
    if (opts && (opts.wait || useAlt) && fn) {
      var btn = useAlt ? elAlt : elGo;
      elGo.disabled = true; elAlt.disabled = true;
      var said;
      try { said = Promise.resolve(fn(arg, btn)); } catch (e) { said = Promise.reject(e); }
      said.then(function (why) {
        elGo.disabled = false; elAlt.disabled = false;
        if (why) { say(String(why)); return; }
        shut();
      }).catch(function (e) {
        elGo.disabled = false; elAlt.disabled = false;
        say((e && e.message) || String(e));
      });
      return;
    }
    shut();
    if (fn) fn(arg);
  }

  /* Left unanswered (Cancel, the close mark, the scrim, Escape): `no` runs,
     so a caller waiting on the answer is told it will not come. */
  function cancel() {
    var no = open && opts && typeof opts.no === 'function' ? opts.no : null;
    /* A Delete asked as a request (js/delreq.js) left unanswered is no
       request: it disarms, so the next question is the screen's own. */
    if (open && window.ADspaceDelReq && window.ADspaceDelReq.closed) window.ADspaceDelReq.closed(false);
    shut();
    if (no) no();
  }

  function shut() {
    if (!open) return;
    open = false; cb = null; opts = null;
    sheet.hidden = true;
    document.body.classList.remove('is-locked');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
    lastFocus = null;
  }

  /* The duplicate's box: one entry a thing done before ({ lead, facts:
     [[label, value]] }), several where a batch holds several. */
  function paintDup(d) {
    elDup.innerHTML = '';
    var list = d ? (Array.isArray(d) ? d : [d]) : [];
    elDup.hidden = !list.length;
    list.forEach(function (x) {
      var item = el('div', 'askdup-item');
      item.appendChild(el('p', 'askdup-lead', x.lead || ''));
      var facts = (x.facts || []).filter(function (f) { return f && f[1]; });
      if (facts.length) {
        var dl = el('dl', 'askdup-facts');
        facts.forEach(function (f) { dl.appendChild(el('dt', null, f[0])); dl.appendChild(el('dd', null, f[1])); });
        item.appendChild(dl);
      }
      elDup.appendChild(item);
    });
  }

  /* A repeat asked before it goes (Sent recently, Copied recently): one
     shape on every screen. `items` asks of several at once (a batch). */
  function dup(o, onYes) {
    var L = window.ADspaceWords.line;
    var items = (o.items || [o]).map(function (x) { return L.dup(x); });
    return ask({ title: L.dupTitle, dup: items, body: o.note || '', go: o.go || L.dupGo,
      wait: o.wait, gate: o.gate, no: o.no }, onYes);
  }

  function gateOn(b, key) {
    if (key) { b.setAttribute('data-gate', key); return; }
    ['data-gate', 'data-gate-off', 'aria-disabled', 'aria-description'].forEach(function (a) { b.removeAttribute(a); });
  }

  function ask(o, onYes) {
    build();
    o = o || {};
    /* One question at a time. A second ask while one is open replaces it, so
       two sheets can never stack with the older one unreachable behind. */
    open = true; opts = o; cb = onYes || null;
    lastFocus = document.activeElement;

    elTitle.textContent = o.title || 'Confirm';
    /* `trace`: a question showing personal data (a salary) carries the
       reader's trace (js/trace.js). */
    if (o.trace) card.setAttribute('data-trace', ''); else card.removeAttribute('data-trace');
    elBody.textContent = o.body || '';
    elBody.hidden = !o.body;
    say('');

    elGo.disabled = false;
    elGo.textContent = o.go || 'Confirm';
    elGo.className = 'btn ' + (o.tone === 'danger' ? 'btn-danger'
                             : o.tone === 'warn' || o.dup ? 'btn-warn' : 'btn-primary');
    /* `dup`: a possible duplicate (2026-11-30, the user: "it should be like
       some warning (could be duplicate) look"): its title, a shaded box led
       by the amber dot saying what was done before (its channel, how long
       ago, by whom, to whom), the answer tonal and no answer the default. */
    card.classList.toggle('is-dup', !!o.dup);
    paintDup(o.dup);
    elGo.id = 'askGo';
    /* `gate` (and `alt.gate`): a send Settings can stop is drawn disabled
       with its reason, as every such act (`data-gate`, js/admin.js). */
    gateOn(elGo, o.gate);
    elAlt.hidden = !o.alt;
    card.classList.toggle('has-alt', !!o.alt);
    elAlt.disabled = false;
    elAlt.textContent = o.alt ? (o.alt.label || '') : '';
    gateOn(elAlt, o.alt && o.alt.gate);
    /* `cancel: false` is a refusal being reported rather than a question being
       asked: there is only one thing to do with it, and a Cancel beside Close
       would be two words for that one thing. */
    elCancel.hidden = o.cancel === false;
    elCancel.textContent = o.cancel || 'Cancel';

    /* The fields are rebuilt rather than reused, because the same sheet asks
       for a reason on one press and a state and a reason on the next. */
    elFields.innerHTML = '';
    rows = [];
    var specs = o.fields || (o.field ? [o.field] : []);
    /* At Edit a Delete is a request an admin approves (js/delreq.js): the
       same question, asking a reason and saying so on its button. */
    var DRq = window.ADspaceDelReq;
    if (DRq && DRq.wraps(o)) {
      specs = DRq.fields(specs);
      elTitle.textContent = DRq.title(o.title);
      elBody.textContent = DRq.body(o.body);
      elBody.hidden = false;
      elGo.textContent = DRq.go();
      elGo.className = 'btn btn-primary';
    }
    elFields.hidden = !specs.length && !o.mail;
    elFields.classList.toggle('has-half', specs.some(function (f) { return f && (f.half || f.third); }));
    elFields.classList.toggle('has-third', specs.some(function (f) { return f && f.third; }));
    specs.forEach(function (f, n) {
      var id = 'askSheetField' + n;
      /* `head` opens a section of the form with its heading (a sheet of
         more than five figures, DESIGN.md §4). */
      if (f.head) elFields.appendChild(el('h4', 'fsec-h askhead', f.head));
      /* `line` is one mute line the row's whole width, with no field (the
         online meetings already booked, under an invitation's times). */
      /* `warn` makes it the warn line, led by the amber dot (an automatic
         email that will not go, SEND SWITCHES, 2026-11-21). */
      if (f.line != null) { if (f.line) elFields.appendChild(el('p', f.warn ? 'msg warn askrow' : 'asknote askrow', f.line)); return; }
      /* `half` sets a field beside the next half one (a date and its time). */
      /* `third` sets three figures across a row (a section of three). */
      var wrap = el('div', 'askentry' + (f.half ? ' is-half' : '') + (f.third ? ' is-third' : ''));
      if (f.tick) {
        /* A tick with a lead line (the AI declaration) is one shaded block:
           the line, then its tick. */
        if (f.lead) {
          wrap.className += ' is-declare';
          var ld = el('p', 'askdeclare');
          ld.innerHTML = (f.leadMark || '') + '<span></span>';
          ld.lastChild.textContent = f.lead;
          wrap.appendChild(ld);
        }
        var tl = el('label', 'tickline');
        var tk = el('input');
        tk.type = 'checkbox';
        tk.id = id;
        tk.checked = !!f.value;
        tl.setAttribute('for', id);
        tl.appendChild(tk);
        tl.appendChild(el('span', null, f.label || ''));
        wrap.appendChild(tl);
        elFields.appendChild(wrap);
        rows.push({ spec: f, input: tk });
        return;
      }
      /* `sw` is an on or off kept with the form and saved by its Save
         (DESIGN.md §4: a button.switch, never a Yes and No pair; the
         Settings review, 2026-11-26): its value '1' or '0', its `note` one
         mute line under its name. */
      if (f.sw) {
        wrap.className += ' is-switch';
        var hv = el('input');
        hv.type = 'hidden';
        hv.value = String(f.value) === '1' ? '1' : '0';
        var nm = el('span', 'askswitch-name');
        var nmw = el('span', null, f.label || '');
        nmw.id = id + 'Name';
        nm.appendChild(nmw);
        if (f.note) nm.appendChild(el('small', null, f.note));
        var sb = el('button', 'switch');
        sb.type = 'button';
        sb.id = id;
        sb.setAttribute('role', 'switch');
        sb.setAttribute('aria-labelledby', nmw.id);
        sb.setAttribute('aria-checked', hv.value === '1' ? 'true' : 'false');
        sb.addEventListener('click', function () {
          hv.value = hv.value === '1' ? '0' : '1';
          sb.setAttribute('aria-checked', hv.value === '1' ? 'true' : 'false');
          hv.dispatchEvent(new Event('change', { bubbles: true }));
        });
        wrap.appendChild(nm);
        wrap.appendChild(sb);
        wrap.appendChild(hv);
        elFields.appendChild(wrap);
        rows.push({ spec: f, input: hv });
        return;
      }
      var lab = el('label', 'field-label', f.label || 'Reason');
      lab.setAttribute('for', id);
      var input;
      if (f.choices) {
        input = el('select', 'select');
        f.choices.forEach(function (c) {
          var op = el('option', null, c[1]);
          op.value = c[0];
          input.appendChild(op);
        });
      } else if (f.rows) {
        input = el('textarea', 'input');
        input.rows = f.rows;
      } else if (!f.type && !numeric(f)) {
        /* Words (a reason, a name typed back, a link) are a one-line box
           that wraps (js/grow.js), so a long answer is read whole rather
           than slid out of sight (the user, 2026-10-07). */
        input = el('textarea', 'input');
        input.rows = 1;
        input.setAttribute('data-oneline', '');
        input.autocomplete = 'off';
        input.spellcheck = false;
      } else {
        input = el('input', 'input');
        input.type = f.type || 'text';
        input.autocomplete = 'off';
        input.spellcheck = false;
        if (numeric(f)) input.inputMode = 'numeric';
        /* `inputMode` names the keyboard a figure wants (decimal for a
           latitude), the box drawn as ours, never the browser's spinner. */
        if (f.inputMode) input.inputMode = f.inputMode;
        /* A code from an email: the iPhone offers it from Mail. */
        if (f.code) input.autocomplete = 'one-time-code';
        if (f.min) input.min = f.min;
        if (f.max) input.max = f.max;
      }
      input.id = id;
      if (f.placeholder) input.placeholder = f.placeholder;
      if (f.value != null) input.value = f.value;
      wrap.appendChild(lab);
      /* `unit` (m, days, %) stands inside the box at its end and `pre`
         (RM, US$) at its start, so the label stays a noun on one line
         (2026-11-25, the Settings sheets). */
      if (f.unit || f.pre) {
        var ub = el('div', 'unitbox');
        if (f.pre) { var up = el('span', 'unitbox-pre', f.pre); up.setAttribute('aria-hidden', 'true'); ub.appendChild(up); ub.style.setProperty('--unit-pre', String(f.pre).length); }
        ub.appendChild(input);
        if (f.unit) { var uu = el('span', 'unitbox-unit', f.unit); uu.setAttribute('aria-hidden', 'true'); ub.appendChild(uu); ub.style.setProperty('--unit-post', String(f.unit).length); }
        /* Read aloud as its words (metres, per cent), drawn short. */
        var said = { m: 'metres', '%': 'per cent', 'US$': 'US dollars' }, ag = window.ADspaceAgency || {};
        /* The home sign read as its currency's name (the profile's). */
        try { if (ag.currency_sign && ag.currency) said[ag.currency_sign] = new Intl.DisplayNames(['en'], { type: 'currency' }).of(ag.currency).toLowerCase(); } catch (e) {}
        input.setAttribute('aria-label', (f.label || '') + (f.pre ? ', ' + (said[f.pre] || f.pre) : '') + (f.unit ? ', ' + (said[f.unit] || f.unit) : ''));
        wrap.appendChild(ub);
      } else {
        wrap.appendChild(input);
      }
      /* `note` is one mute line under the field (a figure already changed
         from a later day). */
      if (f.note) {
        var nt = el('p', 'asknote', f.note);
        nt.id = id + 'Note';
        input.setAttribute('aria-describedby', nt.id);
        /* `noteAct` [label, fn] is one act on the note (Withdraw a planned
           change): fn is handed the fields by name and answers the note's
           new words. */
        if (f.noteAct) {
          var na = el('button', 'linkbtn asknote-act', f.noteAct[0]);
          na.type = 'button';
          na.addEventListener('click', function () {
            var said = f.noteAct[1](fieldOf);
            if (said) { nt.textContent = said; }
          });
          nt.appendChild(document.createTextNode(' '));
          nt.appendChild(na);
        }
        wrap.appendChild(nt);
      }
      /* `act` [label, fn] is a quiet small button under the field (Use this
         device's location; 2026-11-26): fn is handed the fields by name
         and a line to answer on, under the button. */
      if (f.act) {
        var ab = el('button', 'btn btn-quiet btn-sm askfield-act', f.act[0]);
        ab.type = 'button';
        var am = el('p', 'msg askfield-msg', '');
        am.setAttribute('aria-live', 'polite');
        ab.addEventListener('click', function () {
          f.act[1](fieldOf, function (text, tone) { am.textContent = text || ''; am.className = 'msg askfield-msg' + (tone ? ' ' + tone : ''); }, ab);
        });
        wrap.appendChild(ab);
        wrap.appendChild(am);
      }
      elFields.appendChild(wrap);
      if (f.choices && f.seg && window.ADspaceForm && ADspaceForm.segment) {
        input.setAttribute('data-seg', '');
        /* A question's segment is its answer: a value (tests/segkind.js). */
        input.setAttribute('data-seg-value', '');
        ADspaceForm.segment(input);
      }
      /* An empty time field says what it wants: Safari otherwise draws the
         clock's own time in grey, which reads as a value already chosen. */
      if (f.hint && window.ADspaceForm && ADspaceForm.hint) {
        input.setAttribute('data-hint', f.hint);
        ADspaceForm.hint(input);
      }
      rows.push({ spec: f, input: input });
    });

    /* `preview(fieldOf)` answers [main, token, line] drawn the whole row's
       width under the fields as a shaded example (a number's first
       reference: First this month: #OS261101), read again as any field is
       typed in, so a figure's meaning never sits under one column of a
       pair (2026-11-25, the numbering sheets). */
    if (o.preview) {
      var pv = el('div', 'askpreview'), pvMain = el('p', 'askpreview-main'), pvLine = el('p', 'asknote');
      pv.setAttribute('aria-live', 'polite');
      pv.appendChild(pvMain); pv.appendChild(pvLine);
      elFields.appendChild(pv);
      var paintPreview = function () {
        var a = o.preview(fieldOf) || [];
        pvMain.textContent = a[0] || '';
        if (a[1]) { var tk = el('span', 'askpreview-token', a[1]); pvMain.appendChild(document.createTextNode(' ')); pvMain.appendChild(tk); }
        pvLine.textContent = a[2] || '';
        pvLine.hidden = !a[2];
        pv.hidden = !a[0];
      };
      paintPreview();
      rows.forEach(function (x) { x.input.addEventListener('input', paintPreview); x.input.addEventListener('change', paintPreview); });
    }
    /* `mail(fieldOf, host)` draws what the act will send, under the
       fields, before its button is pressed (PREVIEW BEFORE SEND,
       2026-12-06): the email as it goes (`ADspaceMailTpl.render` into
       `host`) or a WhatsApp copy's words; asked again as any field
       changes. */
    card.classList.toggle('askcard-mail', !!o.mail);
    if (o.mail) {
      var mh = el('div', 'askmail');
      mh.setAttribute('aria-live', 'polite');
      elFields.appendChild(mh);
      o.mail(fieldOf, mh);
      rows.forEach(function (x) {
        var again = function () { o.mail(fieldOf, mh); };
        x.input.addEventListener('change', again);
        if (!x.spec.tick && !x.spec.seg) x.input.addEventListener('input', again);
      });
    }
    /* `change(name, fieldOf)` hears every field as it is typed in (the
       Business settings sheet follows its From day). */
    if (o.change) rows.forEach(function (x) {
      if (!x.spec.name) return;
      var hear = function () { o.change(x.spec.name, fieldOf); };
      x.input.addEventListener('input', hear);
      x.input.addEventListener('change', hear);
    });

    sheet.hidden = false;
    /* A destructive question opens on the way out, not on the act: the answer
       that costs nothing is the one a stray Enter should land on. Where a
       value is wanted the field takes focus, because that is the next thing
       to do either way. */
    /* A name typed back is the one thing asked before the act, so it takes
       focus even after other fields (Delete on a colleague, 2026-10-14). */
    var typed = rows.filter(function (x) { return x.spec.match != null && !x.spec.choices; })[0] ||
                rows.filter(function (x) { return !x.spec.tick && !x.spec.seg; })[0];
    var land = (typed && typed.input) || (o.tone === 'danger' ? elCancel : o.dup ? card : elGo);
    /* `focus` names the field a sheet opens on (a sheet of figures opens on
       its first figure, never its From day); under a finger the card takes
       focus instead, so no keyboard or date picker rises unasked (a sheet
       focuses its card, never a field; 2026-10-22, SET2-6). */
    var named = o.focus ? fieldOf(o.focus) : null;
    var finger = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (named) land = finger ? card : named;
    /* Under a finger no field takes focus unasked, `focus` or not: the card
       does, so no keyboard or date picker rises over the question
       (2026-11-20, Interview held opened on its date). A name typed back
       or an emailed code keeps its field: typing it is the whole question. */
    else if (finger && typed && typed.input === land && typed.spec.match == null && !typed.spec.code) land = card;
    setTimeout(function () { try { land.focus({ preventScroll: land === card }); } catch (e) {} }, 0);
  }

  /* Content written with AI (the user, 2026-10-10: "a warning dialog for
     all AI assisted write out … if they proceed to submit or confirm, they
     declare that the contents are read and confirmed"): asked before what AI
     wrote is kept (a caption or a script saved, a report submitted), never
     for words typed by hand. The tick is the declaration; the page files it
     under the record. One copy of the words, one glyph for every AI act. */
  var AI_GLYPH = window.ADspaceIcons.glyph('sparkle', 'ai-mark');
  var AI_TICK = 'I have read and checked it, and I take responsibility for its accuracy.';
  function aiLine(what) {
    return 'This ' + what + ' was written with AI. Read it in full and check every fact, figure, name, price and claim. ' +
      'Errors in confirmed content are the responsibility of the person who confirms it, and may be raised as an issue in their performance review.';
  }
  /* The declaration is its own shaded block, the line over its tick, never
     run on into the question's own words (the user, 2026-10-10: "one whole
     chunk isnt reader friendly"). */
  function aiField(what) { return { name: 'ai_ok', label: AI_TICK, tick: true, value: false, lead: aiLine(what || 'content'), leadMark: AI_GLYPH }; }
  function aiRefused(v) { return v && v.ai_ok === 'on' ? '' : 'Tick the declaration to continue.'; }
  /* what: 'caption', 'script' or 'commentary'; go: the act's own word. */
  function declare(what, go, onYes) {
    ask({ title: 'Written with AI', go: go || 'Confirm and save',
      fields: [aiField(what)], check: aiRefused }, function () { onYes(); });
  }

  window.ADspaceConfirm = { ask: ask, dup: dup, close: shut,
    ai: { glyph: AI_GLYPH, line: aiLine, field: aiField, refused: aiRefused, declare: declare } };
}());

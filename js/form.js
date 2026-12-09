/* The form system's two moving parts, one copy of each.
 *
 * 1. A choice of two to four is a segment, not a dropdown. A dropdown hides
 *    its options behind a press; a segment shows every one and takes one.
 *    The <select> stays in the page as the source of truth — every script
 *    that reads `.value`, sets it, or listens for `change` goes on working —
 *    and the segment is drawn beside it and kept in step. The select is taken
 *    out of sight and out of the tab order; the segment is a radio group a
 *    keyboard walks with the arrow keys.
 *
 *    Opt in with `data-seg` on the select. A select whose options are filled
 *    later is redrawn when its options change.
 *
 * 2. Defaults fold under More details. A <details class="fmore"> carries the
 *    fields a person usually leaves as they are, and its summary line says
 *    what they hold ("Engagement · Normal · Standard"), so nothing is hidden
 *    and nothing is asked twice. The line follows the fields as they change.
 *
 * Asked for by the user on 2026-09-24 after the form audit ("apply site-wide
 * where possible").
 */
(function () {
  /* ---- 1. Segments ------------------------------------------------------ */
  var ID = 0;

  function labelOf(sel) {
    var l = sel.id && document.querySelector('label[for="' + sel.id + '"]');
    if (l) {
      if (!l.id) l.id = sel.id + 'Label';
      return l;
    }
    return null;
  }

  function options(sel) {
    return Array.prototype.filter.call(sel.options, function (o) { return !o.hidden; });
  }

  function paint(sel) {
    var seg = sel.__seg;
    if (!seg) return;
    var opts = options(sel);
    var keys = opts.map(function (o) { return o.value + '\u0001' + o.text + '\u0001' + (o.disabled ? 1 : 0); }).join('\u0002');
    if (seg.__keys !== keys) {
      seg.__keys = keys;
      var strip = seg.__strip;
      seg.innerHTML = opts.map(function (o) {
        return '<button type="button" ' + (strip ? 'class="acttab btn-sm" aria-pressed="false"' : 'role="radio" class="seg-opt"') + ' data-v="' +
          String(o.value).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"' +
          (o.disabled ? ' disabled' : '') + '>' +
          String(o.text).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</button>';
      }).join('');
    }
    var v = sel.value;
    Array.prototype.forEach.call(seg.children, function (b) {
      var on = b.getAttribute('data-v') === v;
      b.classList.toggle('is-on', on);
      if (seg.__strip) { b.setAttribute('aria-pressed', on ? 'true' : 'false'); return; }
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    if (!seg.__strip && !seg.querySelector('.is-on') && seg.firstElementChild) seg.firstElementChild.tabIndex = 0;
    fit(seg);
    seg.classList.toggle('is-disabled', sel.disabled);
    Array.prototype.forEach.call(seg.children, function (b) { if (sel.disabled) b.disabled = true; });
  }

  /* A segment whose words do not fit its track on one line (four options on
     a phone: "Google …", "Quotati…") falls to two columns rather than
     cutting a word, because a choice read by a sliced label is a guess, and
     to one column where two still cut (separate pills either way). It is
     measured with the track unwrapped every time, so a wider sheet puts it
     back on one line. */
  function textWidth(b) {
    var sp = document.createElement('span');
    sp.textContent = b.textContent;
    sp.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:inherit;letter-spacing:inherit';
    b.appendChild(sp);
    var w = sp.getBoundingClientRect().width;
    b.removeChild(sp);
    return w;
  }
  function fit(seg) {
    if (!seg || !seg.clientWidth || seg.__strip) return;
    seg.classList.remove('is-wrap', 'is-stack', 'is-auto');
    /* A button cutting its words with an ellipsis reports no overflow of its
       own (Chromium, 2026-10-29: "Unavaila…" read as fitting), so the words
       are measured, against the room inside the padding. */
    /* A small segment's options never shrink, so a track wider than the
       row it stands in cuts its last option at the edge instead (2026-11-17:
       Sign-in and codes at 390); a row that scrolls sideways is left so. */
    var overRow = function () {
      var par = seg.parentNode;
      if (!par || !par.getBoundingClientRect) return false;
      var cs = getComputedStyle(par);
      if (/auto|scroll/.test(cs.overflowX)) return false;
      return seg.getBoundingClientRect().right > par.getBoundingClientRect().right - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderRightWidth) || 0) + 0.5;
    };
    var cutAt = function () {
      if (overRow()) return true;
      return Array.prototype.some.call(seg.children, function (b) {
        if (b.scrollWidth > b.clientWidth + 1) return true;
        var cs = getComputedStyle(b), px = function (k) { return parseFloat(cs[k]) || 0; };
        /* Sized to its words: cut only if its track shrank it (2026-12-07). */
        if (/flex/.test(getComputedStyle(seg).display) && cs.flexGrow === '0' && cs.flexBasis === 'auto') {
          if (cs.flexShrink === '0') return false;
          var w0 = b.getBoundingClientRect().width;
          b.style.flexShrink = '0';
          var w1 = b.getBoundingClientRect().width;
          b.style.flexShrink = '';
          return w1 - w0 > 0.01;
        }
        var room = b.getBoundingClientRect().width - px('borderLeftWidth') - px('borderRightWidth') - px('paddingLeft') - px('paddingRight');
        /* Half a pixel of slack: the browser clips a word that fits by less. */
        return textWidth(b) > room - 0.5;
      });
    };
    if (!cutAt()) return;
    /* First each option takes the room its words need and the rest is shared,
       so a short word gives way to a long one on the same row (2026-10-29:
       Available, Upgrading, Unavailable at 390); only then do they wrap. */
    seg.classList.add('is-auto');
    if (!cutAt()) return;
    seg.classList.remove('is-auto');
    seg.classList.add('is-wrap');
    if (cutAt()) seg.classList.add('is-stack');
  }

  function choose(sel, v) {
    if (sel.disabled || sel.value === v) { paint(sel); return; }
    sel.value = v;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    paint(sel);
  }

  /* Keep the drawing in step with a value set from a script, which fires no
     event: the instance's own `value` and `selectedIndex` repaint after the
     browser's own setter has run. */
  function watch(sel) {
    ['value', 'selectedIndex'].forEach(function (prop) {
      var d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
      if (!d || !d.set) return;
      Object.defineProperty(sel, prop, {
        configurable: true,
        get: function () { return d.get.call(this); },
        set: function (x) { d.set.call(this, x); paint(this); }
      });
    });
    sel.addEventListener('change', function () { paint(sel); });
    if (window.MutationObserver) {
      new MutationObserver(function () { paint(sel); })
        .observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
  }

  /* `data-strip`: a switch of what is shown draws the view strip, id
     `{select id}Strip` for `data-swipe` (DESIGN.md §4, 2026-11-22). */
  function upgrade(sel) {
    if (!sel || sel.__seg) return;
    var strip = sel.hasAttribute('data-strip');
    var seg = document.createElement(strip ? 'span' : 'div');
    var box = seg;
    if (strip) {
      box = document.createElement('div');
      box.className = 'actstrip seg-strip';
      box.appendChild(seg);
      seg.className = 'cmdbar-views actviews';
      seg.id = sel.id ? sel.id + 'Strip' : 'seg' + (++ID);
      seg.setAttribute('role', 'group');
      seg.__strip = true;
    } else {
      /* A small select beside a small button is a small segment (32px, 38
         under a finger), the height of the button it sits with. */
      seg.className = 'seg' + (sel.classList.contains('select-sm') ? ' is-sm' : '');
      seg.id = 'seg' + (++ID);
      seg.setAttribute('role', 'radiogroup');
    }
    seg.__box = box;
    var l = labelOf(sel);
    if (l) seg.setAttribute('aria-labelledby', l.id);
    else if (sel.getAttribute('aria-label')) seg.setAttribute('aria-label', sel.getAttribute('aria-label'));
    sel.__seg = seg;
    sel.classList.add('seg-src');
    sel.setAttribute('aria-hidden', 'true');
    sel.tabIndex = -1;
    sel.parentNode.insertBefore(box, sel.nextSibling);
    /* The label pointed at the select; pressing it now lands on the choice. */
    if (l) l.addEventListener('click', function (e) {
      if (sel.__seg !== seg) return;
      e.preventDefault();
      var on = seg.querySelector('.is-on') || seg.firstElementChild;
      if (on) on.focus();
    });
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('.seg-opt, .acttab');
      if (!b || b.disabled || b.parentNode !== seg) return;
      choose(sel, b.getAttribute('data-v'));
      b.focus();
    });
    seg.addEventListener('keydown', function (e) {
      var keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      if (!keys[e.key]) return;
      e.preventDefault();
      var list = Array.prototype.filter.call(seg.children, function (b) { return !b.disabled; });
      var at = list.indexOf(document.activeElement);
      var next = list[(at + keys[e.key] + list.length) % list.length];
      if (next) { choose(sel, next.getAttribute('data-v')); next.focus(); }
    });
    watch(sel);
    paint(sel);
    thumb(seg);
    /* Refit when the track's width changes (a sheet opening, a phone turning),
       a frame later so the change is never made inside the observer. */
    if (window.ResizeObserver) {
      var wide = -1;
      new ResizeObserver(function () {
        var w = seg.clientWidth;
        if (w === wide) return;
        wide = w;
        requestAnimationFrame(function () { fit(seg); });
      }).observe(seg);
    }
  }

  /* A select whose options a page fills grows past four (the departments,
     2026-10-23): it stands as the select again, the segment taken away. */
  function unsegment(sel) {
    var seg = sel && sel.__seg;
    if (!seg) return;
    var box = seg.__box || seg;
    if (box.parentNode) box.parentNode.removeChild(box);
    sel.__seg = null;
    sel.classList.remove('seg-src');
    sel.removeAttribute('aria-hidden');
    sel.removeAttribute('tabindex');
  }
  /* A filled select is a segment while it holds two to four options, else
     the select (DESIGN.md §4). */
  function segFit(sel) {
    if (!sel) return;
    if (sel.options.length <= 4 || sel.hasAttribute('data-strip')) upgrade(sel); else unsegment(sel);
  }

  /* ---- 1b. The chosen option slides ------------------------------------ */
  /* Every segment track (`.seg` here, and the `.cmdbar-views` a page toggles
     itself) draws one raised surface and moves it under the option marked
     `is-on`. The page goes on setting the class as it always did; the track
     watches for it. Measured from the option's own box, less the 2px inset
     the fill always had. The first placement, a track coming out of a hidden
     sheet and a change of size snap, because only a choice should move.
     Asked for by the user on 2026-09-24 ("smooth sliding instead of very
     lagging click"). */
  function place(track, snap) {
    var on = track.querySelector(':scope > .is-on');
    var w = track.clientWidth, h = track.clientHeight;
    if (!w) { track.__thumbW = 0; return; }
    if (!on) { track.style.setProperty('--thumb-o', '0'); return; }
    var from = null;
    /* The chosen word is set heavier, so a choice can move a track's width by
       a pixel or two; that is the choice moving, not the track resizing, and
       it slides. A real change of size (a sheet opening, a wrap, a phone
       turning) snaps. */
    if (!track.__thumbW || Math.abs(track.__thumbW - w) > 8 || Math.abs((track.__thumbH || 0) - h) > 8) {
      /* Coming into view: snap, except where one sheet has just swapped for
         the other (Task / Content deliverable), where the surface starts on
         the option that was chosen a moment ago and slides to this one. */
      var opts = track.querySelectorAll(':scope > .acttab, :scope > .seg-opt, :scope > .tab');
      if (!track.__thumbW && opts.length === 2 && track.closest('.sheet.is-swap')) {
        from = opts[0] === on ? opts[1] : opts[0];
      }
      snap = true;
    }
    track.__thumbW = w;
    track.__thumbH = h;
    /* Read from the boxes as drawn, to the fraction of a pixel, so the
       surface's edge is the option's edge and not a rounding of it. */
    var tr = track.getBoundingClientRect();
    /* A sheet lifting in is scaled while it moves; the boxes are read back
       into the track's own unscaled pixels. */
    var k = track.offsetWidth ? tr.width / track.offsetWidth : 1;
    if (!k) k = 1;
    var set = function (b) {
      var r = b.getBoundingClientRect();
      /* A track that scrolls (the view strip on a phone) carries the surface
         in its own scrolled content, so the scroll offset is added back. */
      track.style.setProperty('--thumb-x', ((r.left - tr.left) / k - track.clientLeft + track.scrollLeft + 2) + 'px');
      /* An option that fills its track's height (every strip but a wrapped
         segment) takes the track's own height by the stylesheet, never a
         measured one: on an iPhone the Task / Content task surface kept a
         height read before the sheet had settled, short and against the
         top edge (the user, 2026-10-11). */
      if (Math.abs(r.height / k - track.clientHeight) < 2) {
        track.style.setProperty('--thumb-y', '2px');
        track.style.setProperty('--thumb-h', 'calc(100% - 4px)');
      } else {
        track.style.setProperty('--thumb-y', ((r.top - tr.top) / k - track.clientTop + track.scrollTop + 2) + 'px');
        track.style.setProperty('--thumb-h', Math.max(0, r.height / k - 4) + 'px');
      }
      track.style.setProperty('--thumb-w', Math.max(0, r.width / k - 4) + 'px');
      track.style.setProperty('--thumb-o', '1');
    };
    if (snap || from) {
      track.classList.add('is-snap');
      set(from || on);
      /* Read the surface's own style, so the snapped place is where the
         transition starts from rather than a value the browser never drew. */
      void getComputedStyle(track, '::before').transform;
      track.classList.remove('is-snap');
      if (from) set(on);
    } else {
      set(on);
    }
    track.classList.add('has-thumb');
    reach(track, on, snap);
  }

  /* ---- 1c. A strip wider than its row scrolls ---------------------------
     On a phone My Work's views are wider than the screen, so the strip
     scrolls sideways (the brief of 2026-09-26): the edge that has more
     beyond it fades (`is-more-start`, `is-more-end`), and a choice, or the
     page opening on one, brings the chosen view into sight. A track that
     fits carries neither class and never scrolls. */
  function edges(track) {
    var max = track.scrollWidth - track.clientWidth;
    track.classList.toggle('is-more-start', max > 1 && track.scrollLeft > 1);
    track.classList.toggle('is-more-end', max > 1 && track.scrollLeft < max - 1);
  }
  function reach(track, on, snap) {
    if (!on || track.scrollWidth <= track.clientWidth + 1) { edges(track); return; }
    var l = on.offsetLeft, r = l + on.offsetWidth, pad = 24;
    var to = track.scrollLeft;
    if (l - pad < to) to = Math.max(0, l - pad);
    else if (r + pad > to + track.clientWidth) to = r + pad - track.clientWidth;
    if (to !== track.scrollLeft) {
      var still = snap || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (track.scrollTo) track.scrollTo({ left: to, behavior: still ? 'auto' : 'smooth' });
      else track.scrollLeft = to;
    }
    edges(track);
  }

  function thumb(track) {
    if (!track || track.__thumb) return;
    track.__thumb = true;
    /* The track is the positioning box before anything is measured. */
    track.classList.add('has-thumb', 'is-snap');
    track.style.setProperty('--thumb-o', '0');
    place(track, true);
    var queued = false;
    var later = function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; place(track, false); });
    };
    /* A class moving between options is read as soon as the script that
       moved it has finished, not a frame later. The track's own class is
       left out: placing the thumb writes it, and reading that back would
       place it again for ever. */
    if (window.MutationObserver) {
      new MutationObserver(function (list) {
        var moved = false, grew = false;
        list.forEach(function (m) {
          if (m.target === track && m.type === 'attributes') return;
          if (m.type === 'attributes') moved = true; else grew = true;
        });
        if (moved) place(track, false); else if (grew) later();
      }).observe(track, { attributes: true, attributeFilter: ['class', 'hidden'], subtree: true, childList: true });
    }
    if (window.ResizeObserver) new ResizeObserver(later).observe(track);
    track.addEventListener('scroll', function () { edges(track); }, { passive: true });
  }

  /* ---- 2. More details -------------------------------------------------- */
  function summary(det) {
    var out = [];
    Array.prototype.forEach.call(det.querySelectorAll('select, input, textarea'), function (f) {
      if (f.closest('.fmore') !== det || f.type === 'hidden') return;
      /* What is not on show is not on the line, and a box that says itself
         through its tick (`data-nosum`: the repeat's rule) is left to it. */
      if (f.closest('[hidden]') || f.closest('[data-nosum]')) return;
      if (f.tagName === 'SELECT') {
        var o = f.options[f.selectedIndex];
        var t = o ? o.text : '';
        if (t && f.value !== '') out.push(t);
        else if (f.getAttribute('data-none')) out.push(f.getAttribute('data-none'));
      } else if (f.type === 'checkbox') {
        if (f.checked && f.getAttribute('data-on')) out.push(f.getAttribute('data-on'));
        else if (!f.checked && f.getAttribute('data-off')) out.push(f.getAttribute('data-off'));
      } else if (f.getAttribute('data-none') && !String(f.value || '').trim()) {
        out.push(f.getAttribute('data-none'));
      } else if (f.getAttribute('data-some') && String(f.value || '').trim()) {
        out.push(f.getAttribute('data-some'));
      }
    });
    return out.join(' · ');
  }

  function fold(det) {
    if (!det || det.__fold) return;
    det.__fold = true;
    var sum = det.querySelector('.fmore-sum');
    var paintSum = function () { if (sum) sum.textContent = summary(det); };
    det.addEventListener('change', paintSum);
    det.addEventListener('input', paintSum);
    det.addEventListener('toggle', paintSum);
    /* A segment under a shut fold was never measured (nothing inside a shut
       <details> is laid out for the observer to report), so it is fitted the
       moment the fold opens. */
    det.addEventListener('toggle', function () {
      if (!det.open) return;
      Array.prototype.forEach.call(det.querySelectorAll('.seg'), fit);
    });
    /* A value set from a script (the sheet resetting on open) fires nothing,
       so the line is read again whenever the sheet around it opens. */
    var sheet = det.closest('.sheet');
    if (sheet && window.MutationObserver) {
      new MutationObserver(paintSum).observe(sheet, { attributes: true, attributeFilter: ['hidden'] });
    }
    paintSum();
    det.__paint = paintSum;
  }

  /* ---- 3. An empty date field says what it wants ---------------------- */
  function hint(el) {
    if (!el) return;
    var box = el.__hintBox;
    if (!box) {
      if (!el.parentNode) return;
      box = document.createElement('span');
      box.className = 'datefield';
      box.setAttribute('data-hint', el.getAttribute('data-hint') || 'Select date');
      el.parentNode.insertBefore(box, el);
      box.appendChild(el);
      el.__hintBox = box;
      var read = function () { box.classList.toggle('is-empty', !el.value); };
      el.addEventListener('input', read);
      el.addEventListener('change', read);
      el.addEventListener('blur', read);
      el.__hintRead = read;
    }
    el.__hintRead();
  }

  /* ---- 4. A required field's label carries the mark ---------------------
     The field says it is required (`aria-required`, which a screen reader
     announces) and its label draws the red asterisk from that, so the mark
     and the rule the save checks are one fact written once (2026-09-26, the
     user: a red star on required items). */
  function req(el) {
    if (!el.id) return;
    var lab = document.querySelector('label[for="' + el.id + '"]');
    if (lab) lab.classList.add('is-req');
  }

  /* ---- 5. No date before the company existed --------------------------
     The agency was registered on 14 Aug 2023, so nothing this portal
     records happened before it, and a year keyed as 0003 or 20266 is a slip
     (the user, 2026-09-26). Every date, month and date-time field takes
     14 Aug 2023 as its floor and 31 Dec 2099 as its ceiling: the picker
     greys out what is outside them, and a value typed outside them is
     cleared when the field is left, or refused on Enter, with one line
     under the field saying why. A field that genuinely reaches further
     back (a date of birth) carries `data-any-date` and is left alone. A
     field whose own `min` is later (a meeting from today, an end after its
     start) keeps it; the floor only raises a lower one. */
  var FLOOR = '2023-08-14', CEIL = '2099-12-31';
  var FLOOR_WORD = window.ADspaceWords.line.dateFloor;
  function isDate(el) {
    return !!el && el.tagName === 'INPUT' && (el.__dmy || /^(date|month|datetime-local)$/.test(el.type)) &&
      !el.hasAttribute('data-any-date');
  }
  /* A DD/MM/YYYY box (§7) is a date field whose type reads text. */
  function kindOf(el) { return el.__dmy ? 'date' : el.type; }
  function bounds(type) {
    if (type === 'month') return [FLOOR.slice(0, 7), CEIL.slice(0, 7)];
    if (type === 'datetime-local') return [FLOOR + 'T00:00', CEIL + 'T23:59'];
    return [FLOOR, CEIL];
  }
  function floor(el) {
    if (!isDate(el)) return;
    var b = bounds(kindOf(el));
    if (!el.min || el.min < b[0]) el.min = b[0];
    if (!el.max || el.max > b[1]) el.max = b[1];
  }
  /* Four digit years compare as strings, and a year of any other length is
     refused outright rather than compared. */
  function dateOk(v, type) {
    if (!v) return true;
    v = String(v);
    if (type === 'month') return /^\d{4}-\d{2}$/.test(v) && v >= FLOOR.slice(0, 7) && v <= CEIL.slice(0, 7);
    if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return false;
    var d = v.slice(0, 10);
    return d >= FLOOR && d <= CEIL;
  }
  function noteHost(el) { return (el.closest && el.closest('.datefield, .sched-field, .tl-row')) || el; }
  function dateNote(el, bad, word) {
    var host = noteHost(el);
    var note = host.nextElementSibling && host.nextElementSibling.classList &&
      host.nextElementSibling.classList.contains('date-note') ? host.nextElementSibling : null;
    if (!bad) {
      if (note) note.remove();
      el.removeAttribute('aria-invalid');
      return;
    }
    el.setAttribute('aria-invalid', 'true');
    if (!note) {
      note = document.createElement('p');
      note.className = 'msg err date-note';
      note.setAttribute('role', 'alert');
      host.parentNode.insertBefore(note, host.nextSibling);
    }
    note.textContent = word || FLOOR_WORD;
  }
  function checkDate(el, clear) {
    if (!isDate(el)) return true;
    var v = el.value, ok = dateOk(v, kindOf(el)), word = '';
    /* A DD/MM/YYYY box has no picker greying out the field's own range, so
       its own min and max are held here too (a meeting from today, an end
       after its start). */
    if (ok && el.__dmy && v) {
      if (el.min && v < el.min && el.min > FLOOR) { ok = false; word = sayWord('checkDateFrom', dmyOf(el.min)); }
      else if (el.max && v > el.max && el.max < CEIL) { ok = false; word = sayWord('checkDateUpTo', dmyOf(el.max)); }
    }
    if (!ok && clear) {
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    dateNote(el, !ok, word);
    return ok;
  }
  /* Dynamic fields (a timeline date edited where it sits, a row's own
     picker) get the floor the moment they are reached. */
  document.addEventListener('focusin', function (e) { floor(e.target); }, true);
  document.addEventListener('focusout', function (e) { checkDate(e.target, true); }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !isDate(e.target)) return;
    if (!checkDate(e.target, false)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('change', function (e) {
    if (isDate(e.target) && dateOk(e.target.value, kindOf(e.target))) dateNote(e.target, false);
  }, true);

  /* §6 ROOM FOR THE CALENDAR. A date field at the foot of the window opened
     its calendar past the window's edge, under the Dock, out of reach (the
     user, 2026-09-26: Review by, the last field of a performance review).
     Before the calendar opens, the field is lifted until a calendar fits
     under it: its own scroller scrolls, and where the scroller has nothing
     left to give, a spacer at its end makes the room until the field is
     left. Never lifted past the scroller's top. A pointer press that has to
     lift opens the calendar itself (`showPicker`), because the field has
     moved out from under the pointer. A phone's picker is the system's own
     and is left alone. */
  var PICK_H = 340;
  function isPick(el) {
    return !!el && el.tagName === 'INPUT' && /^(date|month|week|time|datetime-local)$/.test(el.type) &&
      !el.disabled && !el.readOnly;
  }
  function scrollerOf(el) {
    for (var n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      var o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.clientHeight > 0) return n;
    }
    return null;
  }
  function coarse() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  function lift(el) {
    if (!(isPick(el) || (el && el.__dmy)) || coarse()) return false;
    var r = el.getBoundingClientRect();
    var need = Math.ceil(r.bottom + PICK_H - window.innerHeight);
    if (need <= 0) return false;
    var box = scrollerOf(el);
    var top = box ? box.getBoundingClientRect().top : 0;
    need = Math.min(need, Math.floor(r.top - top - 8));
    if (need <= 0) return false;
    if (!box) {
      window.ADspaceChrome.scrollTo(window.ADspaceChrome.scrollY() + need);
      return el.getBoundingClientRect().top < r.top;
    }
    var rest = box.scrollHeight - box.clientHeight - box.scrollTop;
    if (rest < need) {
      var room = box.querySelector(':scope > .pick-room');
      if (!room) {
        room = document.createElement('div');
        room.className = 'pick-room';
        room.setAttribute('aria-hidden', 'true');
        box.appendChild(room);
      }
      room.style.height = (need - rest + (parseFloat(room.style.height) || 0)) + 'px';
      room.__for = el;
      el.__room = room;
      if (rooms.indexOf(room) < 0) rooms.push(room);
    }
    box.scrollTop += need;
    return true;
  }
  /* The room goes without moving anything on the screen: only the part of it
     below what is in view is taken away, so a press already on its way to a
     button lands on it. What is still in view goes as the person scrolls
     back up, or when anything else is reached. */
  var rooms = [];
  function trim() {
    rooms = rooms.filter(function (room) {
      var box = room.parentNode;
      if (!box || room.__for === document.activeElement) return !!box;
      var h = parseFloat(room.style.height) || 0;
      var keep = Math.max(0, Math.ceil(box.scrollTop + box.clientHeight - (box.scrollHeight - h)));
      if (keep <= 0) { room.remove(); return false; }
      if (keep < h) room.style.height = keep + 'px';
      return true;
    });
  }
  function unroom(el) {
    if (el && el.__room) { el.__room = null; trim(); }
  }
  var pressed = false;
  document.addEventListener('pointerdown', function (e) {
    pressed = true;
    var el = e.target;
    if (e.pointerType !== 'mouse' || e.button !== 0 || !isPick(el) || typeof el.showPicker !== 'function') return;
    if (!lift(el)) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    try { el.showPicker(); } catch (x) {}
  }, true);
  document.addEventListener('pointerup', function () { pressed = false; }, true);
  document.addEventListener('focusin', function (e) {
    if (!pressed) lift(e.target);
  }, true);
  document.addEventListener('focusout', function (e) {
    if (isPick(e.target) || (e.target && e.target.__dmy)) unroom(e.target);
  }, true);
  document.addEventListener('scroll', function () { if (rooms.length) trim(); }, true);
  document.addEventListener('focusin', function () { if (rooms.length) setTimeout(trim, 0); }, true);

  /* §7 EVERY DATE BOX READS DD/MM/YYYY. A browser draws its own date box in
     the order of its own language, so a desk on English (US) read 10/01/2026
     for 1 October (the user, 2026-10-01: "Can all dates be DD/MM/YYYY? More
     consistent"). At a desk a date box becomes a text box in DD/MM/YYYY with
     the calendar at its right edge (the browser's own picker, opened over
     it); typing takes DD/MM/YYYY, or a date in YYYY-MM-DD, and the slashes
     come by themselves. The page still reads and writes the field's `value`
     as YYYY-MM-DD, so nothing that saves or compares a date changes. A
     phone's date box is the system's own wheel in the phone's own region
     and is left alone, as `data-native` leaves any one box. */
  var VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function isoOk(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var d = new Date(v + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }
  function dmyOf(iso) { return isoOk(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; }
  function isoOf(text) {
    text = String(text == null ? '' : text).trim();
    if (isoOk(text)) return text;
    var m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(text);
    if (!m) return '';
    var iso = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return isoOk(iso) ? iso : '';
  }
  /* Digits typed in order become DD/MM/YYYY as they arrive. */
  function shape(text) {
    if (/[^\d\/]/.test(text)) return text;
    var d = text.replace(/\D/g, '').slice(0, 8);
    if (text.indexOf('/') > -1 && !/^\d*\/?\d*\/?\d*$/.test(text)) return text;
    if (/\//.test(text) && d.length < 8) return text;
    return d.length > 4 ? d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4)
      : d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
  }
  var pick = null, pickFor = null;
  function picker() {
    if (pick) return pick;
    pick = document.createElement('input');
    pick.type = 'date';
    pick.className = 'dmy-pick';
    pick.tabIndex = -1;
    pick.setAttribute('aria-hidden', 'true');
    pick.setAttribute('data-native', '');
    /* The day is only read while Safari hands it over; the calendar is put
       away and the box filled a moment after. Changing the field's type
       inside Safari's own handing over crashed the page, which Safari then
       reloaded (the user, 2026-10-04: picking a day for upgrade mode). */
    var take = function () {
      var el = pickFor;
      if (!el) return;
      var iso = VALUE.get.call(pick);
      pickOpen = false;
      setTimeout(function () {
        shutPick();
        el.value = iso;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.focus({ preventScroll: true });
      }, 0);
    };
    pick.addEventListener('change', take);
    document.body.appendChild(pick);
    /* A press anywhere else, or Escape, puts the calendar away. */
    document.addEventListener('pointerdown', function (e) { if (pickOpen && e.target !== pick) shutPick(); }, true);
    document.addEventListener('keydown', function (e) { if (pickOpen && e.key === 'Escape') shutPick(); }, true);
    return pick;
  }
  /* Safari keeps its calendar up after a day is picked, and after the page
     moves on (the Timeline's date saved and gone, the calendar still over the
     record; the user, 2026-10-02): the hidden field is never focused, so
     nothing it sees ever closes it. Changing the field's type takes the
     calendar down in every browser; it is put back at once. */
  var pickOpen = false;
  function shutPick() {
    if (!pick) return;
    pickOpen = false;
    try { pick.blur(); pick.type = 'text'; pick.type = 'date'; } catch (x) {}
  }
  function openPick(el) {
    var p = picker();
    if (typeof p.showPicker !== 'function') return;
    lift(el);
    /* The hidden field takes the box's own place and size, and its layout is
       read before the calendar opens: Safari anchors the calendar to where
       it last laid the field out, so a first open drew it at the window's
       top left corner (the user, 2026-10-01). */
    var r = el.getBoundingClientRect();
    p.style.left = Math.round(r.left) + 'px';
    p.style.top = Math.round(r.top) + 'px';
    p.style.width = Math.round(r.width) + 'px';
    p.style.height = Math.round(r.height) + 'px';
    void p.getBoundingClientRect();
    p.min = el.min || ''; p.max = el.max || '';
    VALUE.set.call(p, el.value || '');
    pickFor = el;
    try { p.showPicker(); pickOpen = true; } catch (x) {}
  }
  function dmy(el) {
    if (!el || el.__dmy || el.tagName !== 'INPUT' || el.type !== 'date' || el.hasAttribute('data-native') || coarse()) return;
    var iso = VALUE.get.call(el);
    el.__dmy = true;
    el.type = 'text';
    el.classList.add('dmy');
    el.setAttribute('inputmode', 'numeric');
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('maxlength', '10');
    if (!el.getAttribute('placeholder')) el.setAttribute('placeholder', 'DD/MM/YYYY');
    el.__iso = isoOk(iso) ? iso : '';
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { return el.__iso || ''; },
      set: function (v) {
        var next = v ? isoOf(v) : '';
        el.__iso = next;
        VALUE.set.call(el, next ? dmyOf(next) : '');
      }
    });
    VALUE.set.call(el, dmyOf(el.__iso));
    /* The calendar is the glyph at the right edge, or the down arrow. */
    el.addEventListener('click', function (e) {
      if (el.disabled || el.readOnly) return;
      var r = el.getBoundingClientRect();
      if (e.clientX >= r.right - 36) openPick(el);
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || (e.altKey && e.key === 'ArrowDown') || e.key === 'F4') { e.preventDefault(); openPick(el); }
    });
  }
  /* A box made by a script is a DD/MM/YYYY box by the time it is reached. */
  document.addEventListener('focusin', function (e) {
    if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'date') dmy(e.target);
  }, true);
  /* What is typed is read before any page listener asks for the value. */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.__dmy) return;
    var raw = VALUE.get.call(el), shaped = isoOk(raw.trim()) ? dmyOf(raw.trim()) : shape(raw);
    if (shaped !== raw) {
      VALUE.set.call(el, shaped);
      try { el.setSelectionRange(shaped.length, shaped.length); } catch (x) {}
    }
    el.__iso = isoOf(shaped);
  }, true);
  /* A box left holding something that is not a whole date says so. */
  document.addEventListener('focusout', function (e) {
    var el = e.target;
    if (!el || !el.__dmy) return;
    var raw = VALUE.get.call(el).trim();
    if (raw && !el.__iso) { el.setAttribute('aria-invalid', 'true'); dateNote(el, true, sayWord('checkDmy')); }
  }, true);
  var dmyWatch = window.MutationObserver ? new MutationObserver(function (list) {
    list.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (n.nodeType !== 1) return;
        if (n.matches && n.matches('input[type="date"]')) dmy(n);
        if (n.querySelectorAll) Array.prototype.forEach.call(n.querySelectorAll('input[type="date"]'), dmy);
      });
    });
  }) : null;

  /* A number with a known shape takes only what it can hold (the user,
     2026-11-09: "it says 12 digits but you never lock"): `data-shape`
     spells it, # a digit, X a letter or digit (in capitals), anything else
     a separator laid in by itself; what does not fit is never typed. The
     caret keeps its place among the characters typed. */
  function shapeOf(pattern, raw) {
    var slots = pattern.replace(/[^#X]/g, ''), keep = [];
    String(raw || '').toUpperCase().split('').forEach(function (ch) {
      var s = slots.charAt(keep.length);
      if (s === '#' ? /\d/.test(ch) : s === 'X' ? /[A-Z0-9]/.test(ch) : false) keep.push(ch);
    });
    var out = '', i = 0;
    for (var p = 0; p < pattern.length && i < keep.length; p++) {
      var c = pattern.charAt(p);
      if (c === '#' || c === 'X') out += keep[i++];
      else out += c;
    }
    return out;
  }
  function holdShape(el) {
    if (el.__shape) return;
    el.__shape = true;
    var pattern = el.getAttribute('data-shape');
    el.maxLength = pattern.length;
    var fix = function () {
      var v = el.value, at = el.selectionStart == null ? v.length : el.selectionStart;
      var before = shapeOf(pattern, v.slice(0, at)).replace(/[^A-Z0-9]/g, '').length;
      var next = shapeOf(pattern, v);
      if (next === v) return;
      el.value = next;
      var n = 0, pos = 0;
      while (pos < next.length && n < before) { if (/[A-Z0-9]/.test(next.charAt(pos))) n++; pos++; }
      try { if (document.activeElement === el) el.setSelectionRange(pos, pos); } catch (e) {}
    };
    el.addEventListener('input', function (e) { if (!e.isComposing) fix(); });
    if (el.value) fix();
  }

  /* A box that takes an NRIC or a passport (`data-nric`): an NRIC is laid
     out XXXXXX-XX-XXXX as typed and on leaving (`ADspaceWords.nric`), a
     passport left as typed (QR, 2026-12-09). */
  function nricFix(el, whole) {
    var W = window.ADspaceWords, v = el.value, next = whole ? W.nric(v.trim()) : W.nricTyped(v);
    if (next === v) return;
    var end = el.selectionStart == null || el.selectionStart === v.length;
    el.value = next;
    try { if (end && document.activeElement === el) el.setSelectionRange(next.length, next.length); } catch (e) {}
  }
  /* Listened for on the document, so a box drawn later is held too. */
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('input[data-nric]') && !e.isComposing && !/^delete/.test(e.inputType || '')) nricFix(el, false);
  }, true);
  document.addEventListener('focusout', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('input[data-nric]')) nricFix(el, true);
  }, true);
  function holdNric(el) { if (el.value) nricFix(el, true); }

  function scan(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('input[type="date"], input[type="month"], input[type="datetime-local"]'), floor);
    Array.prototype.forEach.call((root || document).querySelectorAll('input[type="date"]'), dmy);
    Array.prototype.forEach.call((root || document).querySelectorAll('[aria-required="true"]'), req);
    Array.prototype.forEach.call((root || document).querySelectorAll('input[data-hint]'), hint);
    Array.prototype.forEach.call((root || document).querySelectorAll('input[data-shape]'), holdShape);
    Array.prototype.forEach.call((root || document).querySelectorAll('input[data-nric]'), holdNric);
    Array.prototype.forEach.call((root || document).querySelectorAll('select[data-seg]'), upgrade);
    Array.prototype.forEach.call((root || document).querySelectorAll('details.fmore'), fold);
    /* Every strip slides: the view strips, a record's panes and a route's
       tabs are one control (2026-09-27). */
    Array.prototype.forEach.call((root || document).querySelectorAll('.cmdbar-views, .rectabs, .tabrow'), thumb);
  }

  /* A refusal that focuses a field under a shut More details has to open it
     first: a field inside a closed fold cannot take focus, so the caret would
     go nowhere and the message would name a field nobody can see. */
  function reveal(el) {
    var d = el && el.closest && el.closest('details');
    while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
    if (el && el.__seg) el = el.__seg.querySelector('.is-on') || el.__seg.firstElementChild;
    if (el && el.focus) el.focus();
  }

  /* A formal name is a proper noun, so it takes title case: Service
     Agreement, Letter of Offer, Pre-advertising Checklist (the user,
     2026-09-26). Articles, short prepositions and conjunctions stay lower
     after the first word; a word already carrying a capital past its first
     letter (HR, NRIC, AP01, iPhone) is left as typed; a hyphenated word
     capitalises its first part only, so a prefix does not shout. Labels,
     buttons and messages stay in sentence case: this is for names. */
  var SMALL = { a: 1, an: 1, and: 1, as: 1, at: 1, but: 1, by: 1, for: 1, in: 1, nor: 1,
                of: 1, on: 1, or: 1, per: 1, the: 1, to: 1, via: 1, with: 1 };
  function title(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().split(' ').map(function (w, i) {
      if (!w) return w;
      if (/[A-Z]/.test(w.slice(1)) || /\d/.test(w)) return w;
      var low = w.toLowerCase();
      if (i > 0 && SMALL[low]) return low;
      return low.charAt(0).toUpperCase() + low.slice(1);
    }).join(' ');
  }

  /* A client or a colleague offered in a select is named code first
     (`AC190 · Brand`, `AD014 · Sam Doe`), so the codes stand in one column and
     typing a code finds the line (the user, 2026-09-26). Without a code the
     name stands alone. */
  function named(code, name) {
    code = String(code == null ? '' : code).trim();
    name = String(name == null ? '' : name);
    return code ? code + ' · ' + name : name;
  }
  /* A picker runs in code order, A to Z, digits as numbers (AC99 before
     AC100), so a code is found where it is expected (the user, 2026-09-26);
     anyone without a code follows, by name. `sequence('client_code')`,
     `sequence('staff_code')`. The Clients list itself stays newest first. */
  function sequence(key) {
    return function (a, b) {
      var ca = String((a && a[key]) || ''), cb = String((b && b[key]) || '');
      if (ca && !cb) return -1;
      if (!ca && cb) return 1;
      return (ca && cb ? ca.localeCompare(cb, 'en', { numeric: true, sensitivity: 'base' }) : 0) ||
        String((a && a.name) || '').localeCompare(String((b && b.name) || ''), 'en', { sensitivity: 'base' });
    };
  }

  /* §8 A LONG LIST IS SEARCHED. A browser's own dropdown finds a line only by
     the start of its label, and every client and colleague reads code first,
     so a name typed found nothing (the user, 2026-10-02). A select of ten
     options or more opens a finder instead of the browser's list: a field
     over the options, matched anywhere in the label by every word typed, so
     "like", "132" and "AC132" each find `AC132 · Example Noodle House`. The
     select stays in the page, drawn and focused as before, and remains the
     source of truth: a pick sets its value and fires `input` and `change`,
     so no page changes. At a desk the finder hangs under the field; on a
     phone it is a sheet of the screen's height. A select opts out with
     `data-nofind`; a segment, a multiple, a stage select (`.state-select`,
     a move with its own questions) and a disabled one never open it. */
  var FIND_AT = 10;
  var findBox = null, findSel = null, findAct = -1, findRows = [];
  function findable(sel, any) {
    if (!sel || sel.tagName !== 'SELECT' || sel.multiple || sel.size > 1 || sel.disabled) return false;
    if (sel.__seg || sel.hasAttribute('data-seg') || sel.hasAttribute('data-nofind') || sel.classList.contains('state-select')) return false;
    if (any) return true;
    var n = 0;
    for (var i = 0; i < sel.options.length; i++) if (!sel.options[i].hidden) n++;
    return n >= FIND_AT;
  }
  function phoneFind() {
    return window.innerWidth <= 640 || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  function foldText(s) {
    s = String(s || '').toLowerCase();
    return s.normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g, '') : s;
  }
  function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function findLabel(sel) {
    var l = sel.id && document.querySelector('label[for="' + sel.id + '"]');
    var t = l ? l.textContent : (sel.getAttribute('aria-label') || '');
    return t.replace(/\*/g, '').replace(/\s+/g, ' ').trim() || 'Choose';
  }
  function findShell() {
    if (findBox) return findBox;
    findBox = document.createElement('div');
    findBox.className = 'picker';
    findBox.id = 'pickerBox';
    findBox.hidden = true;
    findBox.setAttribute('role', 'dialog');
    findBox.setAttribute('aria-labelledby', 'pickerTitle');
    findBox.innerHTML =
      '<div class="picker-head"><h3 id="pickerTitle"></h3>' +
        '<button class="iconbtn" type="button" id="pickerClose" aria-label="Close">' + window.ADspaceIcons.glyph('x') + '</button></div>' +
      '<div class="picker-field">' + window.ADspaceIcons.glyph('search') +
        '<input class="input" id="pickerQ" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" data-nodraft ' +
        'role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="pickerList" aria-labelledby="pickerTitle" placeholder="Name or code"></div>' +
      '<ul class="picker-list" id="pickerList" role="listbox" aria-labelledby="pickerTitle"></ul>';
    document.body.appendChild(findBox);
    var q = findBox.querySelector('#pickerQ');
    q.addEventListener('input', function () { findPaint(q.value); });
    q.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      var live = findRows.filter(function (r) { return !r.off; });
      var at = live.indexOf(findRows[findAct]);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!live.length) return;
        at = e.key === 'ArrowDown' ? Math.min(live.length - 1, at + 1) : Math.max(0, at - 1);
        findMark(findRows.indexOf(live[at]));
      } else if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        if (!live.length) return;
        at = e.key === 'PageDown' ? Math.min(live.length - 1, at + 8) : Math.max(0, at - 8);
        findMark(findRows.indexOf(live[at]));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (findRows[findAct] && !findRows[findAct].off) findPick(findRows[findAct]);
      }
    });
    /* Escape and Tab belong to the finder while it is open: a sheet or a ⋯
       under it listens on the document first, so the finder answers on the
       window, before them. */
    window.addEventListener('keydown', function (e) {
      if (findBox.hidden) return;
      if (e.key !== 'Escape' && !(e.key === 'Tab' && findBox.contains(e.target))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      findClose(true);
    }, true);
    /* A press inside the finder is not a press elsewhere (the filters card,
       a ⋯ menu). */
    findBox.addEventListener('click', function (e) { e.stopPropagation(); });
    var list = findBox.querySelector('#pickerList');
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest('[data-i]');
      if (!li) return;
      var r = findRows[+li.getAttribute('data-i')];
      if (r && !r.off) findPick(r);
    });
    list.addEventListener('mousemove', function (e) {
      var li = e.target.closest('[data-i]');
      if (li && +li.getAttribute('data-i') !== findAct && !findRows[+li.getAttribute('data-i')].off) findMark(+li.getAttribute('data-i'), true);
    });
    findBox.querySelector('#pickerClose').addEventListener('click', function () { findClose(true); });
    document.addEventListener('pointerdown', function (e) {
      if (findBox.hidden || findBox.contains(e.target) || e.target === findSel) return;
      findClose(false);
    }, true);
    window.addEventListener('resize', function () { if (!findBox.hidden) findPlace(); });
    document.addEventListener('scroll', function (e) {
      if (findBox.hidden || findBox.classList.contains('is-full') || findBox.contains(e.target)) return;
      findPlace();
    }, true);
    return findBox;
  }
  function findPaint(text) {
    var terms = foldText(text).split(/\s+/).filter(Boolean);
    var list = findBox.querySelector('#pickerList'), html = '', group = null, shown = 0;
    findRows.forEach(function (r, i) {
      r.hit = !terms.length || terms.every(function (t) { return r.key.indexOf(t) > -1; });
      if (!r.hit) return;
      if (r.group !== group) {
        group = r.group;
        if (group) html += '<li class="picker-group" role="presentation">' + escHtml(group) + '</li>';
      }
      shown++;
      html += '<li class="picker-opt' + (r.on ? ' is-on' : '') + (r.off ? ' is-off' : '') + '" role="option" id="pickerOpt' + i + '" data-i="' + i + '"' +
        ' aria-selected="' + (r.on ? 'true' : 'false') + '"' + (r.off ? ' aria-disabled="true"' : '') + '>' +
        '<span>' + escHtml(r.text) + '</span>' +
        (r.on ? window.ADspaceIcons.glyph('check') : '') + '</li>';
    });
    list.innerHTML = html || '<li class="picker-none" role="presentation">No matches.</li>';
    var first = -1, onAt = -1;
    findRows.forEach(function (r, i) {
      if (!r.hit || r.off) return;
      if (first < 0) first = i;
      if (r.on && onAt < 0) onAt = i;
    });
    findMark(terms.length ? first : (onAt > -1 ? onAt : first));
    return shown;
  }
  function findMark(i, byPointer) {
    findAct = i;
    var q = findBox.querySelector('#pickerQ');
    Array.prototype.forEach.call(findBox.querySelectorAll('.picker-opt.is-act'), function (li) { li.classList.remove('is-act'); });
    var li = i > -1 && findBox.querySelector('#pickerOpt' + i);
    if (li) {
      li.classList.add('is-act');
      q.setAttribute('aria-activedescendant', li.id);
      if (!byPointer) {
        var list = findBox.querySelector('#pickerList');
        var top = li.offsetTop, bot = top + li.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top - 4;
        else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight + 4;
      }
    } else q.removeAttribute('aria-activedescendant');
  }
  function findPlace() {
    if (!findSel || !findBox) return;
    var full = phoneFind();
    findBox.classList.toggle('is-full', full);
    if (full) { findBox.style.cssText = ''; return; }
    var r = findSel.getBoundingClientRect();
    if (!r.width && !r.height) { findClose(false); return; }
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var w = Math.min(Math.max(r.width, 300), vw - 32);
    var left = Math.max(16, Math.min(r.left, vw - 16 - w));
    var below = vh - r.bottom - 12, above = r.top - 12;
    var up = below < 260 && above > below;
    var room = Math.max(160, Math.min(400, up ? above : below));
    findBox.style.left = left + 'px';
    findBox.style.width = w + 'px';
    findBox.style.maxHeight = room + 'px';
    if (up) { findBox.style.top = ''; findBox.style.bottom = (vh - r.top + 4) + 'px'; }
    else { findBox.style.bottom = ''; findBox.style.top = (r.bottom + 4) + 'px'; }
  }
  function findOpen(sel, typed, any) {
    if (!findable(sel, any)) return false;
    findShell();
    findSel = sel;
    var cur = sel.value;
    findRows = [];
    Array.prototype.forEach.call(sel.options, function (o) {
      if (o.hidden || (o.value === '' && /^(choose|select)\b/i.test(o.text))) return;
      var g = o.parentNode && o.parentNode.tagName === 'OPTGROUP' ? o.parentNode.label : '';
      findRows.push({ value: o.value, text: o.text, key: foldText(o.text), group: g, on: o.value === cur && o.selected, off: o.disabled });
    });
    findBox.querySelector('#pickerTitle').textContent = findLabel(sel);
    var q = findBox.querySelector('#pickerQ');
    /* A list of names alone says so (`data-find-hint`); most hold a name and
       a code. */
    q.setAttribute('placeholder', sel.getAttribute('data-find-hint') || 'Name or code');
    q.value = typed || '';
    findBox.hidden = false;
    findPlace();
    findPaint(q.value);
    sel.setAttribute('aria-expanded', 'true');
    q.focus({ preventScroll: true });
    if (typed) q.setSelectionRange(q.value.length, q.value.length);
    return true;
  }
  function findClose(back) {
    if (!findBox || findBox.hidden) return;
    findBox.hidden = true;
    var sel = findSel;
    findSel = null;
    if (sel) {
      sel.setAttribute('aria-expanded', 'false');
      /* A phone would open the browser's own list on a focused select. */
      if (back && !phoneFind()) sel.focus({ preventScroll: true });
    }
  }
  function findPick(r) {
    var sel = findSel;
    findClose(true);
    if (!sel || sel.value === r.value) return;
    sel.value = r.value;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /* The browser's list is held back on the press that would open it. */
  function findPress(e) {
    var sel = e.target;
    if (!findable(sel) || (e.button && e.button !== 0)) return;
    e.preventDefault();
    if (findSel === sel && !findBox.hidden) return;
    if (!phoneFind()) sel.focus({ preventScroll: true });
    findOpen(sel, '');
  }
  document.addEventListener('mousedown', findPress, true);
  /* A tap, not a scroll that began on the field. */
  var tapAt = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches && e.touches[0];
    tapAt = t && findable(e.target) ? { x: t.clientX, y: t.clientY, el: e.target } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) {
    var t = e.changedTouches && e.changedTouches[0];
    if (!tapAt || !t || tapAt.el !== e.target) return;
    var far = Math.abs(t.clientX - tapAt.x) > 10 || Math.abs(t.clientY - tapAt.y) > 10;
    tapAt = null;
    if (far) return;
    findPress(e);
  }, { capture: true, passive: false });
  document.addEventListener('click', function (e) {
    /* A touch screen that sends no touchend (or a stylus) reaches the select
       by click; the finder opens unless it already has. */
    if (phoneFind() && findable(e.target) && (!findBox || findBox.hidden)) { e.preventDefault(); findOpen(e.target, ''); }
  }, true);
  document.addEventListener('keydown', function (e) {
    var sel = e.target;
    if (!findable(sel) || e.ctrlKey || e.metaKey || e.isComposing) return;
    var opens = e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'F4';
    var typed = !e.altKey && e.key.length === 1 && e.key !== ' ';
    if (!opens && !typed) return;
    e.preventDefault();
    findOpen(sel, typed ? e.key : '');
  }, true);
  /* A value set while the finder is open (a script, a test's selectOption)
     closes it on the new value. */
  document.addEventListener('change', function (e) { if (findSel && e.target === findSel && findBox && !findBox.hidden) findClose(false); }, true);

  /* ---- 10. A save refuses what its record cannot stand on --------------
     One check for every form (the user, 2026-11-22: required fields could
     be left empty and the record still saved). A field marked required
     (`aria-required`, or `required`) refuses nothing typed, spaces alone
     included; a field of a kind refuses a value that is not of it, empty or
     not: a number (`type=number`, or `data-check="number"`), an amount
     (`data-check="amount"`, a number above 0), a date (the floor of §5 and
     the field's own min and max), an email (`ADspaceWords.emailOk`), a phone
     (`data-check="phone"`, or `type=tel` with the tel keyboard or autofill,
     7 to 15 digits) and a web address
     (`type=url`, `inputmode=url` or `data-check="url"`,
     `ADspaceWords.absUrl`); a whole number where the field steps by one. A field's own
     `min` and `max` hold a number too.
     It runs before the save itself: a press on a sheet's foot primary, a
     form's submit, or a button marked `data-check-save` (its scope the
     nearest `[data-check-scope]`, form, sheet card or `.pane-form`) is
     held while a field in its scope is wrong, the first wrong field
     focused (its fold opened first, §reveal) and one line under it naming
     what to enter. A page that saves without a press (an Enter it answers
     itself) asks `ADspaceForm.check(scope)` first. A button marked
     `data-nocheck` is never held, nor a field so marked asked; one marked `data-check-partial` (a save
     that keeps what is there on purpose: Billing's details before Active, a
     script's draft) is held only for a value of the wrong kind, never for
     one left empty. One marked `data-check-own` names its own empty fields
     more fully than a label can (My Work's New: Post 1 needs its Draft due,
     Due date and Post date.) and is held, as partial, for a wrong kind
     alone. Hidden and disabled fields are not asked. The question sheet
     (js/confirm.js) asks `problem` of each of its fields. */
  function W2() { return window.ADspaceWords || {}; }
  function zhPage() { return /^zh/i.test(document.documentElement.lang || ''); }
  function sayWord(key, x) {
    var W = W2(), set = (zhPage() ? W.zh : W.en) || {};
    var w = set[key] || (W.en || {})[key] || key;
    return typeof w === 'function' ? w(x) : String(w).replace('{x}', x == null ? '' : x);
  }
  /* The field's own name, as its label reads it: an official term keeps
     its capitals (Registered Company Name), a plain label is lowered (the
     client name). */
  function nameOf(el, keep) {
    var t = el.getAttribute('data-check-name') || '';
    if (!t) {
      var lab = el.id && document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(el.id) : el.id) + '"]');
      if (!lab && el.closest) lab = el.closest('label');
      if (!lab && el.getAttribute('aria-labelledby')) lab = document.getElementById(el.getAttribute('aria-labelledby').split(' ')[0]);
      t = lab ? lab.textContent : (el.getAttribute('aria-label') || '');
    }
    return plainName(t, keep);
  }
  var NAMELESS = { to: 'recipient', cc: 'copy' };
  function plainName(t, keep) {
    /* A unit in brackets after the name (Revenue (RM)) is no part of it. */
    var ag = window.ADspaceAgency || {}, units = ['s$', '%', 'sgd', String(ag.currency_sign || '').toLowerCase(), String(ag.currency || '').toLowerCase()];
    t = String(t || '').replace(/\s*\(([^()]*)\)\s*$/, function (all, u) { return units.indexOf(u.toLowerCase()) > -1 ? '' : all; }).replace(/\s+/g, ' ').replace(/[\s*:：?？]+$/, '').replace(/\s*\((optional|可选)\)$/i, '').trim();
    if (zhPage() || keep) return t;
    /* To is asked as the recipient. */
    if (NAMELESS[t.toLowerCase()]) return NAMELESS[t.toLowerCase()];
    var words = t.split(' ');
    /* Lowered only where the label is plain: its first word capitalised
       alone and no other word carrying a capital. */
    var plain = /^[A-Z][a-z]/.test(words[0] || '') && words.slice(1).every(function (w) { return w === w.toLowerCase(); });
    return plain ? t.charAt(0).toLowerCase() + t.slice(1) : t;
  }
  function kindToCheck(el) {
    var k = el.getAttribute('data-check');
    if (k) return k;
    if (isDate(el)) return 'date';
    var t = el.tagName === 'INPUT' ? (el.type || 'text') : '';
    if (t === 'number') return 'number';
    if (t === 'email') return 'email';
    /* A tel box asked for its number keyboard alone (a PIN) is no phone:
       a phone says so by its keyboard or its autofill. */
    if (t === 'tel' && (el.getAttribute('inputmode') === 'tel' || /^tel/.test(el.getAttribute('autocomplete') || ''))) return 'phone';
    if (t === 'url') return 'url';
    /* A box laid out for an address (inputmode url) holds one. */
    if (el.getAttribute('inputmode') === 'url') return 'url';
    return '';
  }
  /* A paste into a box of a kind (an email, a phone, a web address, a
     number) is kept clean as typed and in the check (2026-12-07): the
     hidden marks of a Contacts or WhatsApp copy out, odd spaces, dashes
     and full-width forms plain. Words, dates and selects are untouched. */
  function plain(v) {
    return String(v == null ? '' : v)
      .replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]/g, '')
      .replace(/[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g, ' ')
      .replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, '-')
      .replace(/[\uff01-\uff5e]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); });
  }
  var PLAIN_KINDS = { email: 1, phone: 1, url: 1, number: 1, amount: 1, whole: 1 };
  function plainKind(el, kind) {
    if (!el || el.tagName !== 'INPUT' || el.type === 'number' || el.__dmy) return false;
    if (PLAIN_KINDS[kind || kindToCheck(el)]) return true;
    return /^(email|tel|url)$/.test(el.type) || /^(email|tel|url|numeric|decimal)$/.test(el.getAttribute('inputmode') || '') ||
      /^(email|tel|url)/.test(el.getAttribute('autocomplete') || '');
  }
  function keepPlain(e) {
    var el = e.target;
    if (e.isComposing || !plainKind(el)) return;
    var v = el.value, next = plain(v);
    if (next === v) return;
    var at = el.selectionStart == null ? v.length : el.selectionStart, keep = plain(v.slice(0, at)).length;
    el.value = next;
    try { if (document.activeElement === el) el.setSelectionRange(keep, keep); } catch (x) {}
  }
  document.addEventListener('input', keepPlain, true);
  document.addEventListener('change', keepPlain, true);
  function isRequired(el) {
    return el.getAttribute('aria-required') === 'true' || el.required === true;
  }
  /* A number as typed: commas and a currency's spaces allowed (1,234.50). */
  function numOf(v) {
    var s = String(v).replace(/[,\s]/g, '').replace(/^(rm|s\$|\$)/i, '');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }
  function problem(el, o) {
    o = o || {};
    if (!el) return '';
    var req = o.required != null ? !!o.required : isRequired(el);
    var kind = o.kind || kindToCheck(el);
    var name = o.label || nameOf(el);
    var raw;
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (!req) return '';
      if (el.type === 'radio' && el.name && el.form) {
        var any = Array.prototype.some.call(el.form.querySelectorAll('input[type="radio"][name="' + el.name + '"]'), function (r) { return r.checked; });
        return any ? '' : (o.need || sayWord('checkChoose', name));
      }
      return el.checked ? '' : (o.need || sayWord('checkTick', name));
    }
    /* A DD/MM/YYYY box holding part of a date reads empty as a value. */
    if (el.__dmy) {
      var shown = VALUE.get.call(el).trim();
      if (shown && !el.__iso) return sayWord('checkDmy');
    }
    if (el.validity && el.validity.badInput) return sayWord(kind === 'amount' ? 'checkAmount' : 'checkNumber');
    raw = el.value == null ? '' : String(el.value);
    if (plainKind(el, kind) && plain(raw) !== raw) { raw = plain(raw); el.value = raw; }
    var v = el.tagName === 'SELECT' ? raw : raw.trim();
    if (!v) {
      if (!req) return '';
      if (o.need) return o.need;
      /* A date whose label names no date (From, Until) is asked as one:
         Choose a date for From. */
      if (kind === 'date' && !/date|day|month|日期|日|月/i.test(name)) return sayWord('checkChooseDate', o.rawLabel ? plainName(o.rawLabel, true) : nameOf(el, true));
      var choose = el.tagName === 'SELECT' || kind === 'date' || el.__seg || el.type === 'file';
      return sayWord(choose ? 'checkChoose' : 'checkEnter', name);
    }
    if (kind === 'number' || kind === 'amount' || kind === 'whole') {
      var n = numOf(v);
      if (isNaN(n)) return sayWord(kind === 'amount' ? 'checkAmount' : 'checkNumber');
      if (kind === 'amount' && n <= 0) return sayWord('checkAmount');
      var lo = el.getAttribute('min'), hi = el.getAttribute('max');
      var whole = el.getAttribute('step') === '1' || el.getAttribute('data-check') === 'whole';
      /* A number held both ways names its range whole: Enter a whole
         number from 0 to 200. */
      if (lo !== null && lo !== '' && hi !== null && hi !== '' && !isNaN(Number(lo)) && !isNaN(Number(hi)) &&
          (n < Number(lo) || n > Number(hi) || (whole && n !== Math.floor(n)))) {
        return sayWord(whole ? 'checkWholeRange' : 'checkRange', null).replace('{a}', lo).replace('{b}', hi);
      }
      if (lo !== null && lo !== '' && !isNaN(Number(lo)) && n < Number(lo)) return sayWord('checkFrom', lo);
      if (hi !== null && hi !== '' && !isNaN(Number(hi)) && n > Number(hi)) return sayWord('checkUpTo', hi);
      /* A count steps by one: a whole number (`step="1"`, `data-check="whole"`). */
      if ((el.getAttribute('step') === '1' || el.getAttribute('data-check') === 'whole') && n !== Math.floor(n)) return sayWord('checkWhole');
      return '';
    }
    if (kind === 'date') {
      if (!dateOk(v, kindOf(el))) return FLOOR_WORD;
      if (el.min && v < el.min && el.min > FLOOR) return sayWord('checkDateFrom', dmyOf(el.min));
      if (el.max && v > el.max && el.max < CEIL) return sayWord('checkDateUpTo', dmyOf(el.max));
      return '';
    }
    if (kind === 'email') return W2().emailOk && !W2().emailOk(v) ? sayWord('checkEmail') : '';
    if (kind === 'url') return W2().absUrl && !W2().absUrl(v) ? sayWord('checkUrl') : '';
    if (kind === 'phone') {
      var d = v.replace(/\D/g, '');
      return /^[\d\s()+\-.]+$/.test(v) && d.length >= 7 && d.length <= 15 ? '' : sayWord('checkPhone');
    }
    return '';
  }
  /* Asked or not: a field the person cannot see or reach is not asked,
     but one inside a shut fold is (the fold opens to it). */
  function asked(el) {
    if (el.disabled || el.readOnly && !el.__dmy) return false;
    if (el.closest('[hidden], [inert], [data-nocheck]')) return false;
    if (el.type === 'hidden') return false;
    var seen = el.__seg || el.__hintBox || el;
    if (seen.getClientRects().length) return true;
    var d = el.closest('details');
    return !!(d && !d.open && d.getClientRects().length);
  }
  /* A row of a list that grows (`data-check-group`: an agreement's ad
     accounts) asks its required fields only once it is in use: one of them
     holds a value. A row left holding a default alone (a start date) is no
     row, as the form reads it. */
  function unused(el) {
    var g = el.closest && el.closest('[data-check-group]');
    if (!g) return false;
    return !Array.prototype.some.call(g.querySelectorAll('[aria-required="true"], [required]'), function (f) {
      return String(f.value == null ? '' : f.value).trim() !== '';
    });
  }
  var CHECKED = '[aria-required="true"], [required], [data-check], input[type="number"], input[type="email"], input[type="tel"], input[type="url"], input[type="date"], input[type="month"], input[type="datetime-local"], input.dmy';
  function firstWrong(scope, partial) {
    if (!scope || !scope.querySelectorAll) return null;
    var list = scope.querySelectorAll(CHECKED);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !asked(el)) continue;
      var why = problem(el, partial || unused(el) ? { required: false } : null);
      if (why) return { el: el, why: why };
    }
    return null;
  }
  function noteOf(el) {
    var host = noteHost(el.__seg || el);
    var n = host.nextElementSibling;
    return n && n.classList && n.classList.contains('check-note') ? n : null;
  }
  function unsay(el) {
    var n = noteOf(el);
    if (n) n.remove();
    if (el.__checkSaid) { el.removeAttribute('aria-invalid'); el.__checkSaid = false; }
  }
  function sayAt(el, why) {
    var host = noteHost(el.__seg || el);
    var n = noteOf(el);
    if (!n) {
      n = document.createElement('p');
      n.className = 'msg err check-note';
      n.setAttribute('role', 'alert');
      n.id = (el.id || 'field') + 'Check';
      host.parentNode.insertBefore(n, host.nextSibling);
    }
    n.textContent = why;
    el.setAttribute('aria-invalid', 'true');
    el.__checkSaid = true;
    var was = el.getAttribute('aria-describedby') || '';
    if ((' ' + was + ' ').indexOf(' ' + n.id + ' ') < 0) el.setAttribute('aria-describedby', (was + ' ' + n.id).trim());
  }
  function refuse(hit) {
    reveal(hit.el);
    sayAt(hit.el, hit.why);
    var f = hit.el.__seg ? (hit.el.__seg.querySelector('.is-on') || hit.el.__seg.firstElementChild) : hit.el;
    try { f.focus({ preventScroll: false }); } catch (e) { try { f.focus(); } catch (x) {} }
    if (f.scrollIntoView) { try { f.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  /* `check(scope)`: true when every field in it may be saved; otherwise the
     first wrong one is focused and named, and false. */
  function check(scope, partial) {
    var hit = firstWrong(scope, partial);
    if (!hit) return true;
    refuse(hit);
    return false;
  }
  /* What a press saves: a sheet's foot primary saves its card, a submit its
     form, a marked button its scope. */
  function saveScope(b) {
    if (!b || b.hasAttribute('data-nocheck') || b.disabled) return null;
    if (b.hasAttribute('data-check-save')) {
      return b.closest('[data-check-scope]') || b.form || b.closest('.sheet-card, .pane-form, form');
    }
    if (b.closest('.sheet-foot') && b.matches('.btn-primary, .btn-go') && !b.closest('#askSheet')) {
      return b.closest('[data-check-scope]') || b.closest('.sheet-card');
    }
    if (b.form && (b.type === 'submit')) return b.form;
    return null;
  }
  window.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('button, input[type="submit"]') : null;
    var scope = saveScope(b);
    if (!scope) return;
    var hit = firstWrong(scope, b.hasAttribute('data-check-partial') || b.hasAttribute('data-check-own'));
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    refuse(hit);
  }, true);
  window.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || f.hasAttribute('data-nocheck') || (e.submitter && e.submitter.hasAttribute('data-nocheck'))) return;
    var hit = firstWrong(f);
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    refuse(hit);
  }, true);
  /* The line goes once the field is changed. */
  document.addEventListener('input', function (e) { if (e.target && e.target.__checkSaid) unsay(e.target); }, true);
  document.addEventListener('change', function (e) { if (e.target && e.target.__checkSaid) unsay(e.target); }, true);

  /* ---- 11. A button grows into a field in place --------------------------
     Its neighbour turns into the act (the user, 2026-12-02): the console's
     passkey-first sign-in, the command bar's search, Content Review's
     Request changes, My Work's Add remark. The look is `.xrow`
     (css/portal.css); the rules, docs/rules/form.md.
       ADspaceForm.grow({ host, opener, field, act, cls ('is-open'), back,
         scope (where focus counts as inside; the host), keep() (stay open
         while empty), clear (empty on Escape; true), onOpen, onShut })
       → { open(), shut(force), isOpen() } */
  function controls(el) {
    return el.matches('button, input, textarea, select, a') ? [el] : Array.prototype.slice.call(el.querySelectorAll('button'));
  }
  function swapTab(host, open) {
    Array.prototype.forEach.call(host.querySelectorAll('.xrow-a'), function (el) {
      controls(el).forEach(function (c) { c.tabIndex = open ? -1 : 0; });
    });
    Array.prototype.forEach.call(host.querySelectorAll('.xrow-b'), function (el) {
      controls(el).forEach(function (c) { c.tabIndex = open ? 0 : -1; });
    });
  }

  function grow(o) {
    var host = o.host, field = o.field, opener = o.opener, act = o.act || null;
    var cls = o.cls || 'is-open';
    if (!host || !field) return null;
    var slots = Boolean(host.querySelector('.xrow-a, .xrow-b'));

    function isOpen() { return host.classList.contains(cls); }
    function open() {
      if (!isOpen()) {
        host.classList.add(cls);
        if (opener) opener.setAttribute('aria-expanded', 'true');
        if (slots) swapTab(host, true);
        if (o.onOpen) o.onOpen();
        refit(true);
      }
      focusField();
    }
    function refit(start) {
      if (field.tagName !== 'TEXTAREA' || !window.ADspaceGrow) return;
      if (start) host.classList.add('is-growing');
      var done = false;
      function fit() {
        if (done) return;
        done = true;
        host.removeEventListener('transitionend', end, true);
        host.classList.remove('is-growing');
        window.ADspaceGrow.fit(field);
      }
      function end(e) { if (/flex-grow|max-width/.test(e.propertyName)) fit(); }
      host.addEventListener('transitionend', end, true);
      setTimeout(fit, 420);
    }
    function focusField() {
      try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); }
      if (document.activeElement === field) return;
      field.style.transition = 'none';
      void getComputedStyle(field).visibility;
      try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); }
      field.style.transition = '';
    }
    function shut(force) {
      if (!isOpen()) return;
      if (!force && (String(field.value || '').trim() || (o.keep && o.keep()))) return;
      host.classList.remove(cls);
      if (opener) opener.setAttribute('aria-expanded', 'false');
      if (slots) swapTab(host, false);
      if (o.onShut) o.onShut();
    }
    function empty() {
      if (!field.value) return;
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (opener) {
      opener.setAttribute('aria-expanded', 'false');
      opener.addEventListener('click', open);
    }
    if (slots) swapTab(host, false);
    field.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!isOpen()) return;
        e.preventDefault();
        e.stopPropagation();
        if (o.clear !== false) empty();
        shut(true);
        var back = o.back || opener;
        if (back && !back.hidden) back.focus();
      } else if (e.key === 'Enter' && act && field.tagName === 'INPUT' && !e.isComposing) {
        e.preventDefault();
        act.click();
      }
    });
    field.addEventListener('blur', function () {
      setTimeout(function () {
        if ((o.scope || host).contains(document.activeElement)) return;
        shut(false);
      }, o.wait == null ? 120 : o.wait);
    });
    return { open: open, shut: shut, isOpen: isOpen };
  }


  window.ADspaceForm = {
    title: title,
    named: named,
    sequence: sequence,
    byStaff: sequence('staff_code'),
    byClient: sequence('client_code'),
    reveal: reveal,
    segment: upgrade,
    segFit: segFit,
    paint: paint,
    fold: fold,
    refresh: function (det) { if (det && det.__paint) det.__paint(); },
    scan: scan,
    thumb: thumb,
    /* A value set from a script fires nothing, so a page that sets one reads
       the field again through this. */
    hint: hint,
    /* The date floor: set it on a field a script made or whose `min` a
       script cleared, and ask whether a value is inside it. */
    floor: floor,
    dateOk: dateOk,
    /* A date as the date boxes write it: 01/10/2026. */
    dmy: dmyOf,
    /* Open the finder on a select at once, however short its list: a value
       changed in place opens its choices at the first press (My Work's
       Assigned to; the user, 2026-11-13: "it requires a second click"). */
    find: function (sel) { return findOpen(sel, '', true); },
    FLOOR: FLOOR,
    /* §10: the one save check. */
    check: check,
    problem: problem,
    plain: plain,
    nameOf: plainName,
    firstWrong: firstWrong,
    say: sayAt,
    unsay: unsay,
    /* §11: a button grows into a field. */
    grow: grow
  };
  function start() {
    scan();
    if (dmyWatch && document.body) dmyWatch.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

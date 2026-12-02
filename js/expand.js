/*
 * A button that grows into a field in place, its neighbour turning into the
 * act (the user, 2026-12-02: "less is more"). One copy for every row that
 * does it: the console's passkey-first sign-in, the command bar's search,
 * Content Review's Request changes and My Work's Add remark.
 *
 *   ADspaceExpand.wire({
 *     host:   the row (`.xrow`), which takes the state class while open
 *     opener: the button that grows into the field (none where the page
 *             opens it itself, `back` then taking focus on Escape)
 *     field:  the input or textarea it becomes
 *     act:    the button the neighbour becomes (Enter in an input presses it)
 *     cls:    the state class (`is-open`; the command bar keeps `is-searching`)
 *     keep:   function () { true while the row must stay open with the
 *             field empty (a caption still being edited) }
 *     clear:  true to empty the field on Escape (the default)
 *     scope:  where focus counts as still in the row (the host by default;
 *             the command bar's field alone, so a filter beside it is leaving)
 *     onOpen, onShut
 *   }) → { open(), shut(force), isOpen() }
 *
 * The row's look is `.xrow` (css/portal.css): slots of two controls each,
 * `.xrow-a` at rest and `.xrow-b` open, laid over one another, so the row
 * keeps its top and height and the two never overlap; the growing slot is
 * `.xrow-grow`, a slot that only the open row holds `.xrow-late`. Widths
 * move on `--t-slow` and `--ease`, and the one reduced-motion block makes
 * the move instant. A host that lays its own geometry (the command bar)
 * keeps it and takes only the behaviour from here.
 *
 * Behaviour, the same everywhere:
 * · the opener opens it and focuses the field;
 * · Escape empties the field and puts the row back, focus on the opener;
 * · leaving the field empty (a press elsewhere, Tab away) puts it back;
 * · the controls of the state not shown leave the tab order.
 */
(function () {
  'use strict';

  /* A slot's control may sit in a box of its own (the review's name box
     round Approve): its buttons are what leave the tab order. */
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

  function wire(o) {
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
    /* A box that grows with its words (js/grow.js) is measured again once
       the row has its width: measured half way, a one-line placeholder
       wrapped and stood the box two lines tall. */
    function refit(start) {
      if (field.tagName !== 'TEXTAREA' || !window.ADspaceGrow) return;
      /* Until then it is one control high, as the button it replaces
         (`.xrow.is-growing`): js/grow.js measures it as it takes focus. */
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
    /* At once, inside the press (a phone only raises its keyboard then).
       Where the field is not yet shown (motion reduced, whose rule turns
       its instant show into a hundredth of a millisecond), its show is made
       instant for the moment it takes focus. */
    function focusField() {
      try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); }
      if (document.activeElement === field) return;
      field.style.transition = 'none';
      void getComputedStyle(field).visibility;
      try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); }
      field.style.transition = '';
    }
    /* `force` shuts with words still in the field (a send that went). */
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
    /* Leaving it empty puts the row back; a press on the act, or anywhere
       else inside the row, is not leaving. The wait lets the press land. */
    field.addEventListener('blur', function () {
      setTimeout(function () {
        if ((o.scope || host).contains(document.activeElement)) return;
        shut(false);
      }, o.wait == null ? 120 : o.wait);
    });
    return { open: open, shut: shut, isOpen: isOpen };
  }

  window.ADspaceExpand = { wire: wire };
})();

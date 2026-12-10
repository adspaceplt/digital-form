/* The code from an email, typed as one box a digit (the user, 2026-11-11:
   "can the sign in code do the 8 digits fields"). One field stays the
   value, the page's own `input[data-otp]`: it sits over a row of boxes,
   unseen, so typing, pasting, the iPhone's code from Mail and a screen
   reader all meet a plain field; the boxes draw what it holds. The number
   of digits is `ADSPACE_CONFIG.signCodeDigits` (Supabase's OTP length).
   A whole code arriving (the last digit typed, a paste, the iPhone's code)
   presses the field's Enter, which each page answers by checking it.
   A code of another shape names its own: `data-otp-len` its length and
   `data-otp-chars="alnum"` letters and digits, kept in capitals (a
   creator's access code, 2026-11-22). */
(function () {
  'use strict';
  function digits() {
    var n = +((window.ADSPACE_CONFIG || {}).signCodeDigits);
    return n >= 4 && n <= 10 ? n : 8;
  }
  var DESC = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

  function mount(inp) {
    if (!inp || inp.__otp) return;
    var k = +inp.getAttribute('data-otp-len') || digits();
    var alnum = inp.getAttribute('data-otp-chars') === 'alnum';
    inp.__otp = true;
    /* Letters and digits may be pasted as printed (7K2M-9PQR): room for the dash. */
    inp.maxLength = alnum ? k * 2 : k;
    inp.removeAttribute('placeholder');
    var box = document.createElement('div');
    box.className = 'otp';
    box.style.setProperty('--otp-n', k);
    inp.parentNode.insertBefore(box, inp);
    var cells = document.createElement('div');
    cells.className = 'otp-cells';
    cells.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < k; i++) {
      var s = document.createElement('span');
      s.className = 'otp-cell';
      cells.appendChild(s);
    }
    box.appendChild(cells);
    box.appendChild(inp);
    inp.classList.add('otp-input');
    var last = '';
    function paint() {
      var raw = DESC.get.call(inp), v = (alnum ? raw.toUpperCase().replace(/[^A-Z0-9]/g, '') : raw.replace(/\D/g, '')).slice(0, k);
      if (v !== raw) DESC.set.call(inp, v);
      var on = document.activeElement === inp;
      for (var i = 0; i < k; i++) {
        var c = cells.children[i];
        c.textContent = v.charAt(i);
        c.classList.toggle('is-on', on && i === Math.min(v.length, k - 1));
      }
      box.classList.toggle('is-invalid', inp.getAttribute('aria-invalid') === 'true');
      box.hidden = inp.hidden;
      return v;
    }
    /* A page that empties the field (a new code sent) draws the boxes empty. */
    Object.defineProperty(inp, 'value', {
      configurable: true,
      get: function () { return DESC.get.call(inp); },
      set: function (x) { DESC.set.call(inp, x); last = paint(); }
    });
    /* Nothing is pressed while an input method composes (pinyin's keys
       reach the field as input); its end is read as the input it was. */
    function took(e) {
      var v = paint();
      if (e && e.isComposing) return;
      if (v.length === k && v !== last) {
        last = v;
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }
      last = v;
    }
    inp.addEventListener('input', took);
    inp.addEventListener('compositionend', function () { took(); });
    ['focus', 'blur', 'select', 'keyup', 'click'].forEach(function (e) { inp.addEventListener(e, paint); });
    /* Hiding the field hides its boxes. */
    new MutationObserver(paint).observe(inp, { attributes: true, attributeFilter: ['hidden', 'aria-invalid'] });
    last = paint();
  }

  function all() { Array.prototype.forEach.call(document.querySelectorAll('input[data-otp-boxes]'), mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
  /* The emailed code asked again of the person signed in, for an act that
     needs a fresh proof (an HR form's download, adding a passkey): sent to
     their sign-in address, typed back, the session proved again. Resolves
     null once proved, 'cancelled', or the words to show. */
  function reprove(email, why) {
    var db = window.ADspaceAPI && window.ADspaceAPI.client;
    return new Promise(function (resolve) {
      if (!db || !email) { resolve('Not sent. Please try again in a minute.'); return; }
      db.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } }).then(function (r) {
        if (r && r.error) { resolve('Not sent. Please try again in a minute.'); return; }
        var settled = false;
        window.ADspaceConfirm.ask({
          title: 'Verification code', go: 'Verify', wait: true,
          body: 'A code was sent to ' + email + '. ' + why,
          field: { label: 'Code', code: true, need: 'Enter the code from the email.' },
          no: function () { if (!settled) resolve('cancelled'); }
        }, function (v) {
          var code = String(v || '').replace(/\D/g, '');
          if (code.length !== digits()) return Promise.resolve('Enter the code from the email.');
          return db.auth.verifyOtp({ email: email, token: code, type: 'email' }).then(function (x) {
            if (x && x.error) return 'The code is incorrect or has expired. Please request a new code.';
            settled = true; resolve(null); return '';
          });
        });
      }).catch(function () { resolve('Not sent. Please try again in a minute.'); });
    });
  }

  window.ADspaceOtp = { mount: mount, digits: digits, reprove: reprove };
})();

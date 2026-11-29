/* The candidate's voice screening screens on /careers/ (VOICE SCREENING,
 * release 2, 2026-11-29; docs/rules/hiring.md): fetched by js/careers.js
 * (`#lazyScripts` `screening`, with js/voice.js) only when the screening HR
 * sent is open or waits on written answers. English alone, light only.
 *
 *   ADspaceScreening.paint(o)   o: { d (careers_read's answer), view
 *                               ('intro' or 'written'), key, db, root, reach,
 *                               load, mark, W, T } from the page
 */
(function () {
  var root, reach, load, db, key, MARK, W, T;
  var esc = window.ADspaceWords.esc;
  var $ = function (id) { return document.getElementById(id); };
  /* VOICE SCREENING, release 2 (2026-11-29; docs/rules/hiring.md): the
     screening HR sent at New, taken here by voice (js/voice.js), in English
     alone. Voice is the default: written answers only with the health
     declaration ticked (stored as its time alone, never a detail), or by
     themselves where something technical stops the call (no microphone or
     one refused, a call dropped twice, the month's minutes used, voice
     switched off, no result in time, voice-start refusing a link). The page
     sends voice-start the page's key, the choice and the ticks alone; what
     the database answers (`careers_read` `screen`) holds no score, English
     assessment, summary or transcript. */
  var VS = {
    title: 'Voice screening', d: null, view: '', consent: false, health: false, stream: null, ctl: null, drops: 0, limit: 0,
    STATE: { connecting: ['Connecting', 'is-warn'], listening: ['Listening', 'is-ok'], speaking: ['Interviewer speaking', 'is-ok'], reconnecting: ['Reconnecting', 'is-warn'] },
    WHY: {
      'no-mic': 'Your microphone could not be used, so the screening continues in writing.',
      dropped: 'The call ended early twice, so the screening continues in writing.',
      cap: 'Voice screening is not available right now, so the screening continues in writing.',
      off: 'Voice screening is not available right now, so the screening continues in writing.',
      timeout: 'Your call could not be completed, so the screening continues in writing.'
    }
  };
  function vsSay(t, kind) { t = reach(t); var m = $('vsMsg'); if (m) { m.textContent = t || ''; m.className = 'msg' + (t ? ' ' + (kind || 'err') : ''); } }
  function vsClock(sec) { sec = Math.max(0, Math.floor(sec)); var m = Math.floor(sec / 60), x = sec % 60; return m + ':' + (x < 10 ? '0' : '') + x; }
  function vsTick() { return '<input type="checkbox" id="vsTick">' + MARK; }
  /* The flow's three steps before a call, counted as /details/ counts its own. */
  function vsStep(n) {
    return '<div class="qs-progress"><span>' + esc((W.stepOf || 'Step {n} of {m}').replace('{n}', n).replace('{m}', 3)) + '</span>' +
      '<div class="qs-track"><i style="width:' + Math.round(n / 3 * 100) + '%"></i></div></div>';
  }
  function vsTop(title, lead) {
    return '<div class="qs-top"><h1 class="qs-title">' + esc(title) + '</h1>' + (lead ? '<p class="qs-lead">' + esc(lead) + '</p>' : '') + '</div>';
  }
  function vsFoot(back, go, goId) {
    return '<div class="qs-foot">' + (back ? '<button class="btn qs-back" type="button" id="' + back[1] + '">' + esc(back[0]) + '</button>' : '') +
      '<button class="btn btn-primary" type="button" id="' + goId + '">' + esc(go) + '</button></div>';
  }
  function vsPaint(view) {
    var d = VS.d, s = d.screen || {}, h, ft = '';
    if (VS.view === 'mic' && view !== 'mic' && window.ADspaceVoice) window.ADspaceVoice.stopMeter();
    VS.view = view;
    if (view === 'intro') {
      h = vsStep(1) + vsTop(VS.title, 'Dear ' + d.name + ', the next step for the position of ' + d.position + ' is a short voice screening in English.') +
        '<dl class="ovfacts cr-facts"><div><dt>Length</dt><dd>Up to ' + esc(s.minutes) + ' minutes</dd></div>' +
        '<div><dt>Questions</dt><dd>' + esc(s.of) + '</dd></div><div><dt>Language</dt><dd>English</dd></div></dl>' +
        (s.again ? '<p class="msg warn" id="vsAgain">Your last call ended early. You can call once more.</p>' : '') +
        '<section class="qs-sec"><h2 class="qs-sec-h">Before you start</h2><ol class="qs-steps">' +
          ['Find a quiet place.', 'Use a device with a microphone.', 'Answer each question by speaking. The interviewer will guide you.'].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol></section>';
      ft = vsFoot(['Answer in writing', 'vsWrite'], W.stepNext || 'Continue', 'vsNext');
    } else if (view === 'consent') {
      h = vsStep(2) + vsTop('Your consent', '') +
        '<label class="qs-consent">' + vsTick() + '<span class="qs-text">' + T.line('consent.careers-voice', 'en').html + '</span></label>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack || 'Back', 'vsBack'], W.stepNext || 'Continue', 'vsNext');
    } else if (view === 'mic') {
      h = vsStep(3) + vsTop('Check your microphone', 'Allow the microphone when your browser asks, then say a few words.') +
        '<section class="qs-sec"><div class="qs-track" aria-hidden="true"><i id="vsLevel" style="width:0%"></i></div>' +
        '<div><span class="chip-state is-off" id="vsMicState">Not checked</span></div></section>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack || 'Back', 'vsBack'], VS.stream ? 'Start screening' : 'Allow microphone', VS.stream ? 'vsGo' : 'vsAllow');
    } else if (view === 'call') {
      h = vsTop(VS.title, 'Speak naturally. Stay on this page until the call ends.') +
        '<section class="qs-sec" aria-live="polite"><div><span class="chip-state is-warn" id="vsState">Connecting</span></div>' +
        '<dl class="ovfacts cr-facts"><div><dt>Time</dt><dd><span id="vsTime">0:00</span> of ' + esc(vsClock(VS.limit)) + '</dd></div></dl>' +
        '<div class="qs-track" aria-hidden="true"><i id="vsBar" style="width:0%"></i></div></section>';
      ft = '<div class="qs-foot"><button class="btn" type="button" id="vsMute" aria-pressed="false">Mute</button>' +
        '<button class="btn" type="button" id="vsEnd">End call</button></div>';
    } else if (view === 'health') {
      h = vsTop('Answer in writing', 'Written answers are for candidates who cannot take a voice screening for a health reason. No details are needed.') +
        '<label class="qs-consent">' + vsTick() + '<span class="qs-text">' + T.line('consent.careers-health', 'en').html + '</span></label>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack || 'Back', 'vsBack'], W.stepNext || 'Continue', 'vsNext');
    } else if (view === 'written') {
      h = vsTop('Written answers', 'Dear ' + d.name + ', please answer each question below in English.') +
        (s.why && VS.WHY[s.why] ? '<p class="msg warn" id="vsWhy">' + esc(VS.WHY[s.why]) + '</p>' : '') +
        '<div class="qs-form">' + (s.questions || []).map(function (q, n) {
          return '<div class="field"><label class="field-label" for="vsA' + n + '">' + esc((n + 1) + '. ' + q) + '</label>' +
            '<textarea class="textarea" id="vsA' + n + '" rows="4" maxlength="2000"></textarea></div>';
        }).join('') + '</div>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = '<div class="qs-foot"><button class="btn btn-primary" type="button" id="vsSend">Submit answers</button></div>';
    }
    root().innerHTML = '<div class="qs-step cr-page cr-screen" data-view="' + view + '" data-shown>' + h + '</div>' + ft;
    vsWire(view);
  }
  function vsWire(view) {
    var go = function (id, f) { var b = $(id); if (b) b.addEventListener('click', f); };
    var tick = $('vsTick');
    if (tick) {
      tick.checked = view === 'consent' ? VS.consent : VS.health;
      tick.addEventListener('change', function () { if (view === 'consent') VS.consent = tick.checked; else VS.health = tick.checked; vsSay(''); });
    }
    if (view === 'intro') {
      go('vsNext', function () { vsPaint('consent'); });
      go('vsWrite', function () { vsPaint('health'); });
    } else if (view === 'consent') {
      go('vsBack', function () { vsPaint('intro'); });
      go('vsNext', function () { if (!VS.consent) { vsSay('Please tick the box to agree.'); return; } vsPaint('mic'); });
    } else if (view === 'mic') {
      go('vsBack', function () { vsPaint('consent'); });
      go('vsAllow', function () { vsMic(this); });
      go('vsGo', function () { vsStart(this); });
      if (VS.stream) vsMeter();
    } else if (view === 'health') {
      go('vsBack', function () { vsPaint('intro'); });
      go('vsNext', function () {
        if (!VS.health) { vsSay('Please tick the box to continue.'); return; }
        var b = this; b.disabled = true;
        vsAsk({ choice: 'written', health: true }).then(function (a) { if (a) load(); else b.disabled = false; });
      });
    } else if (view === 'call') {
      go('vsMute', function () {
        var on = this.getAttribute('aria-pressed') !== 'true';
        this.setAttribute('aria-pressed', String(on)); this.textContent = on ? 'Unmute' : 'Mute';
        if (VS.ctl) VS.ctl.mute(on);
      });
      go('vsEnd', function () { this.disabled = true; if (VS.ctl) VS.ctl.end(); });
    } else if (view === 'written') {
      go('vsSend', function () { vsAnswer(this); });
    }
  }
  /* voice-start, as the page asks it: the key, the choice and the ticks
     alone. A refusal the page can act on is said; the screening gone or
     the link ended reads the page again. */
  function vsAsk(body) {
    body.key = key;
    return db.functions.invoke('voice-start', { body: body }).then(function (r) {
      var a = r.data || {};
      if (r.error || a.error === 'failed') { vsSay(W.notSentAdspace || 'Not sent. Please try again.'); return null; }
      if (a.error === 'not-open' || a.error === 'expired' || a.error === 'not-found' || a.error === 'answered' || a.error === 'calling') { load(); return null; }
      if (a.error === 'empty') { vsSay('Please answer question ' + a.position + '.'); return null; }
      if (a.error === 'too-long') { vsSay('Please shorten your answer to question ' + a.position + ' to 2,000 characters.'); return null; }
      if (a.error) { vsSay(W.notSentAdspace || 'Not sent. Please try again.'); return null; }
      return a;
    }).catch(function () { vsSay(W.notSentAdspace || 'Not sent. Please try again.'); return null; });
  }
  /* No microphone, one refused, or a browser that cannot hold a call: the
     screening moves to written answers by itself. */
  function vsNoMic() {
    return vsAsk({ choice: 'no-mic' }).then(function (a) { if (a) load(); });
  }
  function vsMic(b) {
    b.disabled = true;
    Promise.resolve(window.ADspaceVoice || null).then(function (V) {
      if (!V) { b.disabled = false; vsSay(W.failTextAdspace || 'Please try again.'); return null; }
      if (!V.supported()) return { ok: false };
      return V.mic();
    }).then(function (m) {
      if (!m) return;
      if (!m.ok) { vsNoMic(); return; }
      VS.stream = m.stream;
      vsPaint('mic');
    });
  }
  function vsMeter() {
    var heard = false;
    window.ADspaceVoice.mic(function (lv) {
      var bar = $('vsLevel'), st = $('vsMicState');
      if (!bar || !st) return;
      bar.style.width = Math.round(lv * 100) + '%';
      if (lv > 0.08 && !heard) { heard = true; st.className = 'chip-state is-ok'; st.textContent = 'Microphone working'; }
      else if (!heard) { st.className = 'chip-state is-warn'; st.textContent = 'Say a few words'; }
    });
  }
  function vsStart(b) {
    if (b) b.disabled = true;
    vsAsk({ choice: 'voice', consent: true }).then(function (a) {
      if (!a) { if (b) b.disabled = false; return; }
      if (a.mode !== 'voice' || !a.signed_url) { vsDone(); load(); return; }
      VS.limit = Number(a.limit_s) || 600;
      if (VS.view !== 'call') vsPaint('call');
      VS.ctl = window.ADspaceVoice.call({ url: a.signed_url, vars: a.dynamic_variables, limit: VS.limit, stream: VS.stream, on: {
        state: function (st) { var x = VS.STATE[st], e = $('vsState'); if (x && e) { e.textContent = x[0]; e.className = 'chip-state ' + x[1]; } },
        tick: function (sec) {
          var t = $('vsTime'), bar = $('vsBar');
          if (t) t.textContent = vsClock(sec);
          if (bar) bar.style.width = Math.min(100, Math.round(sec / VS.limit * 100)) + '%';
        },
        end: function (kind) {
          VS.ctl = null;
          /* A call that dropped is called again once; the second time the
             database moves the screening to written answers. */
          if (kind === 'drop' && VS.drops < 2) {
            VS.drops++;
            var e = $('vsState'); if (e) { e.textContent = VS.STATE.reconnecting[0]; e.className = 'chip-state is-warn'; }
            vsStart(null);
            return;
          }
          vsDone(); load();
        } } });
    });
  }
  function vsDone() { if (window.ADspaceVoice) window.ADspaceVoice.release(); VS.stream = null; }
  function vsAnswer(b) {
    var n = ((VS.d.screen || {}).questions || []).length, out = [];
    for (var i = 0; i < n; i++) {
      var v = ($('vsA' + i).value || '').trim();
      if (!v) { vsSay('Please answer question ' + (i + 1) + '.'); $('vsA' + i).focus(); return; }
      out.push(v);
    }
    b.disabled = true;
    vsAsk({ choice: 'answer', answers: out }).then(function (a) { if (a) load(); else b.disabled = false; });
  }
  window.ADspaceScreening = {
    paint: function (o) {
      root = o.root; reach = o.reach; load = o.load; db = o.db; key = o.key; MARK = o.mark; W = o.W; T = o.T;
      VS.d = o.d;
      vsPaint(o.view);
    }
  };
})();

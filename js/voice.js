/* The voice screening in the browser (VOICE SCREENING, release 2,
 * 2026-11-29; docs/rules/hiring.md, docs/VOICE-SETUP.md): one copy, on the
 * candidate's page (/careers/) alone, fetched (`#lazyScripts`) only when the
 * screening HR sent is open or waits on written answers: the call
 * (`ADspaceVoice`) and the screens (`ADspaceScreening`, below).
 *
 * A plain WebSocket to the signed link voice-start minted server-side (no
 * widget, no SDK, no script from a CDN): the microphone's sound sent as
 * 16-bit PCM, the agent's played back as it arrives. The browser sends four
 * kinds of message and nothing else (tests/voicecand.js):
 *   - the call's start, carrying the dynamic variable `screen_token` alone
 *     (the agent takes no client override: no prompt, first message,
 *     language or text-only switch is ever sent);
 *   - the microphone's sound (`user_audio_chunk`), silence while muted;
 *   - the answer to a ping (`pong`);
 *   - the interviewer's two updates on the clock (`contextual_update`,
 *     2026-12-01): at Wrap up at seconds left, no further question; at Close
 *     at, close now. The agent cannot see the clock; the limit's hard stop
 *     stays behind them.
 * Never a name, an email, a CV or a salary: the page holds none to send.
 *
 *   ADspaceVoice.supported()          the browser can hold a call
 *   ADspaceVoice.context()            the one AudioContext of the screening,
 *                                     made (at 16 kHz where the browser can)
 *                                     and resumed inside a press, so Safari
 *                                     never holds it suspended; kept across
 *                                     reconnects, closed by release()
 *   ADspaceVoice.mic(onLevel)         asks for the microphone once: resolves
 *                                     { ok, stream } or { ok: false, why }
 *                                     ('no-mic', 'denied'); onLevel(0..1)
 *                                     while the check stands
 *   ADspaceVoice.call(o)              { url, vars, limit, wrap, close, stream, muted, on: {
 *                                     state(s), tick(sec), end(kind) } }:
 *                                     s is connecting, listening or
 *                                     speaking; kind is done (the agent
 *                                     ended it), limit, user or drop (the
 *                                     page reconnects once, then asks to try
 *                                     again). Returns { mute(b), end() }.
 */
(function () {
  var Ctx = window.AudioContext || window.webkitAudioContext;
  function supported() {
    return !!(window.WebSocket && Ctx && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  /* The microphone, asked once; the stream is kept for the call so the
     browser never asks twice. */
  var held = null, meter = null, shared = null;
  function context() {
    if (!shared || shared.state === 'closed') {
      try { shared = new Ctx({ sampleRate: 16000 }); } catch (e) { shared = new Ctx(); }
    }
    if (shared.resume) shared.resume();
    return shared;
  }
  function stopMeter() { if (meter) { meter.stop(); meter = null; } }
  function mic(onLevel) {
    if (!supported()) return Promise.resolve({ ok: false, why: 'no-mic' });
    var got = held && held.getAudioTracks().some(function (t) { return t.readyState === 'live'; })
      ? Promise.resolve(held)
      : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    return got.then(function (stream) {
      held = stream;
      if (onLevel) {
        stopMeter();
        var ctx = context(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), buf, raf = 0, live = true;
        an.fftSize = 512; buf = new Uint8Array(an.fftSize); src.connect(an);
        var step = function () {
          if (!live) return;
          an.getByteTimeDomainData(buf);
          var peak = 0;
          for (var i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
          onLevel(Math.min(1, peak / 64));
          raf = requestAnimationFrame(step);
        };
        step();
        meter = { stop: function () { live = false; cancelAnimationFrame(raf); try { src.disconnect(); } catch (e) {} } };
      }
      return { ok: true, stream: stream };
    }).catch(function (e) {
      var n = e && e.name;
      return { ok: false, why: n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError' ? 'denied' : 'no-mic' };
    });
  }
  function release() {
    stopMeter();
    if (held) held.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
    held = null;
    if (shared) try { shared.close(); } catch (e) {}
    shared = null;
  }

  /* Bytes to base64 and back, in pieces a long array survives. */
  function b64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(t) {
    var s = atob(t), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  /* The sound's format as ElevenLabs names it: pcm_16000, ulaw_8000. */
  function rateOf(f, d) { var m = /_(\d{4,6})$/.exec(String(f || '')); return m ? Number(m[1]) : d; }
  /* G.711 µ-law to linear. */
  function ulaw(u) {
    u = ~u & 0xff;
    var t = ((u & 0x0f) << 3) + 0x84;
    t <<= (u & 0x70) >> 4;
    return ((u & 0x80) ? 0x84 - t : t - 0x84) / 32768;
  }

  /* The interviewer's two updates on the clock, the words the agent's prompt
     obeys at once (docs/VOICE-SETUP.md). */
  var NUDGE = {
    wrap: 'Time is nearly up: do not ask another question; finish the current answer, then close.',
    close: 'Close now: thank them in one sentence, say the hiring team will be in touch, and end the call.'
  };
  /* The four messages the browser sends: nothing else ever leaves it. */
  var SEND = {
    start: function (vars) {
      return { type: 'conversation_initiation_client_data', dynamic_variables: { screen_token: String((vars && vars.screen_token) || '') } };
    },
    audio: function (b) { return { user_audio_chunk: b }; },
    pong: function (id) { return { type: 'pong', event_id: id }; },
    nudge: function (k) { return { type: 'contextual_update', text: NUDGE[k] }; }
  };

  function call(o) {
    var on = o.on || {}, ws, ctx, src, proc, sink, timer = 0, wait = 0, quiet = 0;
    var muted = Boolean(o.muted), over = false, began = 0, told = {}, inRate = 16000, outFmt = 'pcm_16000', playhead = 0, playing = [];
    var say = function (s) { if (on.state) on.state(s); };
    var put = function (m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
    function finish(kind) {
      if (over) return;
      over = true;
      clearInterval(timer); clearTimeout(wait); clearTimeout(quiet);
      try { if (proc) proc.disconnect(); if (src) src.disconnect(); if (sink) sink.disconnect(); } catch (e) {}
      if (ws && ws.readyState < 2) try { ws.close(1000); } catch (e) {}
      stop();
      /* The context and the microphone stay for the reconnect. */
      if (kind !== 'drop') release();
      if (on.end) on.end(kind);
    }
    function stop() {
      playing.forEach(function (n) { try { n.stop(); } catch (e) {} });
      playing = []; playhead = 0;
    }
    function play(t) {
      if (!ctx) return;
      var bytes = unb64(t), rate = rateOf(outFmt, 16000), n, data, i, buf, node;
      if (/^ulaw/.test(outFmt)) { n = bytes.length; data = new Float32Array(n); for (i = 0; i < n; i++) data[i] = ulaw(bytes[i]); }
      else { n = bytes.length >> 1; data = new Float32Array(n); var v = new DataView(bytes.buffer); for (i = 0; i < n; i++) data[i] = v.getInt16(i * 2, true) / 32768; }
      if (!n) return;
      buf = ctx.createBuffer(1, n, rate); buf.getChannelData(0).set(data);
      node = ctx.createBufferSource(); node.buffer = buf; node.connect(ctx.destination);
      var at = Math.max(ctx.currentTime, playhead); node.start(at); playhead = at + buf.duration;
      playing.push(node); say('speaking');
      node.onended = function () { playing = playing.filter(function (x) { return x !== node; }); if (!playing.length && !over) say('listening'); };
    }
    /* The microphone's frames at the agent's rate as 16-bit PCM: the
       context runs at 16 kHz where the browser can; else each window of
       samples is averaged, never picked, so nothing aliases. */
    function capture() {
      src = ctx.createMediaStreamSource(o.stream);
      proc = (ctx.createScriptProcessor || ctx.createJavaScriptNode).call(ctx, 4096, 1, 1);
      sink = ctx.createGain(); sink.gain.value = 0;
      proc.onaudioprocess = function (e) {
        if (over || !began) return;
        var x = e.inputBuffer.getChannelData(0), ratio = ctx.sampleRate / inRate, n = Math.floor(x.length / ratio), pcm = new Int16Array(n);
        for (var i = 0; i < n; i++) {
          var a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio)), s = 0;
          if (!muted) { for (var j = a; j < b; j++) s += x[j]; s /= (b - a); }
          pcm[i] = s < 0 ? Math.max(-1, s) * 0x8000 : Math.min(1, s) * 0x7fff;
        }
        put(SEND.audio(b64(new Uint8Array(pcm.buffer))));
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
    }
    say('connecting');
    try {
      ctx = o.ctx || context();
      ws = new WebSocket(o.url);
    } catch (e) { setTimeout(function () { finish('drop'); }, 0); return { mute: function () {}, end: function () {} }; }
    /* No start answered within 15 seconds is a call that dropped. */
    wait = setTimeout(function () { if (!began) finish('drop'); }, 15000);
    ws.onopen = function () { put(SEND.start(o.vars)); };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || over) return;
      if (m.type === 'conversation_initiation_metadata') {
        var md = m.conversation_initiation_metadata_event || {};
        outFmt = md.agent_output_audio_format || outFmt;
        inRate = rateOf(md.user_input_audio_format, 16000);
        began = Date.now(); clearTimeout(wait);
        try { capture(); } catch (e) { finish('drop'); return; }
        say('listening');
        timer = setInterval(function () {
          var sec = Math.floor((Date.now() - began) / 1000);
          if (on.tick) on.tick(sec);
          /* Wrap up, then close, at their seconds left (voice-start's
             wrap_s and close_s); each once a call. */
          ['wrap', 'close'].forEach(function (k) {
            if (o.limit && o[k] > 0 && !told[k] && sec >= o.limit - o[k]) { told[k] = true; put(SEND.nudge(k)); }
          });
          if (o.limit && sec >= o.limit) finish('limit');
        }, 1000);
      } else if (m.type === 'audio' && m.audio_event && m.audio_event.audio_base_64) {
        play(m.audio_event.audio_base_64);
      } else if (m.type === 'interruption') {
        stop(); say('listening');
      } else if (m.type === 'ping' && m.ping_event) {
        var id = m.ping_event.event_id, d = Number(m.ping_event.ping_ms) || 0;
        if (d > 0) setTimeout(function () { put(SEND.pong(id)); }, Math.min(d, 2000)); else put(SEND.pong(id));
      }
    };
    ws.onerror = function () { /* onclose follows and decides */ };
    /* Closed by the agent after its last words (a clean close once the call
       began): done, once what it is still saying has played. Anything
       else: a call that dropped. */
    ws.onclose = function (ev) {
      if (over) return;
      if (began && ev && ev.code === 1000) {
        var left = ctx ? Math.max(0, playhead - ctx.currentTime) : 0;
        quiet = setTimeout(function () { finish('done'); }, Math.min(6000, left * 1000 + 300));
      } else finish('drop');
    };
    return {
      mute: function (b) { muted = Boolean(b); },
      end: function () { finish('user'); }
    };
  }

  window.ADspaceVoice = { supported: supported, context: context, mic: mic, call: call, release: release, stopMeter: stopMeter, SEND: SEND };
})();

/* The screens (ADspaceScreening), English alone, light only.
 *
 *   ADspaceScreening.paint(d, reach, load)   careers_read's answer, the
 *                               page's line filler and its reload (the key
 *                               read from the address as the page reads it)
 */
(function () {
  var reach, load, key = (new URLSearchParams(location.search).get('k') || '').trim().toLowerCase(), T = window.ADspaceTpl, db = window.ADspaceAPI.client;
  var W = window.ADspaceWords.of({ en: {} }).en;
  var root = function () { return $('crRoot'); };
  var MARK = '<span class="qs-mark" aria-hidden="true">' + window.ADspaceIcons.glyph('check', '', 'width="12" height="12"') + '</span>';
  var esc = window.ADspaceWords.esc;
  var $ = function (id) { return document.getElementById(id); };
  /* VOICE SCREENING, release 2 (2026-11-29; docs/rules/hiring.md): the
     screening HR sent at New, taken here by voice (js/voice.js), in English
     alone. Voice is the default: written answers only with the health
     declaration ticked (stored as its time alone, never a detail). Where
     something technical stops the call (no microphone or one refused, a
     call dropped twice, the month's minutes used, voice switched off, no
     result in time, voice-start refusing a link) the candidate is asked to
     try voice again until its Complete by, never moved to writing (release
     3, `trouble`). Once the recording is live (`record`, consent version 4)
     the screening starts only with its consent; declining it reads
     `declined`, and the candidate may come back and consent. The page
     sends voice-start the page's key, the choice and the ticks alone; what
     the database answers (`careers_read` `screen`) holds no score, English
     assessment, summary or transcript. */
  var VS = {
    title: 'Voice screening', d: null, view: '', consent: false, self: false, health: false, stream: null, ctl: null, drops: 0, limit: 0, muted: false, ended: false,
    STATE: { connecting: ['Connecting', 'is-warn'], listening: ['Listening', 'is-ok'], speaking: ['Interviewer speaking', 'is-ok'], reconnecting: ['Reconnecting', 'is-warn'] },
    /* A technical fault: try voice again (release 3). */
    TROUBLE: {
      'no-mic': 'Your microphone could not be used. Please try again on a device with a microphone.',
      dropped: 'Your call ended early. Please try again later or on another device.',
      cap: 'Voice screening is not available at the moment. Please try again later.',
      off: 'Voice screening is not available at the moment. Please try again later.',
      timeout: 'Your last call could not be completed. Please try again.'
    },
    /* Written answers a technical fault gave before release 3. */
    WHY: {
      'no-mic': 'Your microphone could not be used, so the screening will continue in writing.',
      dropped: 'The call ended early twice, so the screening will continue in writing.',
      cap: 'Voice screening is not available at the moment, so the screening will continue in writing.',
      off: 'Voice screening is not available at the moment, so the screening will continue in writing.',
      timeout: 'Your call could not be completed, so the screening will continue in writing.'
    }
  };
  function vsSay(t, kind) { t = reach(t); var m = $('vsMsg'); if (m) { m.textContent = t || ''; m.className = 'msg' + (t ? ' ' + (kind || 'err') : ''); } }
  function vsClock(sec) { sec = Math.max(0, Math.floor(sec)); var m = Math.floor(sec / 60), x = sec % 60; return m + ':' + (x < 10 ? '0' : '') + x; }
  function vsTick() { return '<input type="checkbox" id="vsTick">' + MARK; }
  var I = window.ADspaceIcons, C = window.ADspaceClock;
  /* The flow's three steps before a call, counted as /details/ counts its
     own (the one step track and step head, js/icons.js). */
  function vsStep(n) { return I.stepTrack(n, 3, W.stepOf.replace('{n}', n).replace('{m}', 3)); }
  function vsTop(title, lead) {
    return '<div class="qs-top"><h1 class="qs-title">' + esc(title) + '</h1>' + (lead ? '<p class="qs-lead">' + esc(lead) + '</p>' : '') + '</div>';
  }
  function vsHead(glyph, title, lead) { return I.stepHead(glyph, title, lead ? esc(lead) : ''); }
  /* Complete by, on Malaysia's clock: 6 Dec 2026, 11:59pm. */
  function vsDue(iso) { return C.date(iso).replace(/ /g, '\u00a0') + ', ' + C.clock(iso); }
  function vsTime(text, id) {
    return '<p class="qs-note qs-time"' + (id ? ' id="' + id + '" aria-live="off"' : '') + '>' + I.svg('clock') + '<span>' + esc(text) + '</span></p>';
  }
  /* What was typed, kept in this browser while the clock runs, so a
     refresh keeps it; gone once sent. */
  var DRAFT = 'adspace-screen-' + key;
  function vsKeep(v) { try { if (v) sessionStorage.setItem(DRAFT, JSON.stringify(v)); else sessionStorage.removeItem(DRAFT); } catch (e) {} }
  function vsKept() { try { return JSON.parse(sessionStorage.getItem(DRAFT) || '[]') || []; } catch (e) { return []; } }
  function vsFoot(back, go, goId) {
    return '<div class="qs-foot">' + (back ? '<button class="btn qs-back" type="button" id="' + back[1] + '">' + esc(back[0]) + '</button>' : '') +
      '<button class="btn btn-primary" type="button" id="' + goId + '">' + esc(go) + '</button></div>';
  }
  function vsPaint(view) {
    var d = VS.d, s = d.screen || {}, h, ft = '';
    if (VS.view === 'mic' && view !== 'mic' && window.ADspaceVoice) window.ADspaceVoice.stopMeter();
    VS.view = view;
    if (view === 'intro') {
      h = vsStep(1) + vsTop(VS.title, 'Dear ' + d.name + ', the next step for the position of ' + d.position + ' is a short voice screening.') +
        '<dl class="ovfacts cr-facts"><div><dt>Length</dt><dd>Up to ' + esc(s.minutes) + ' minutes</dd></div>' +
        '<div><dt>Questions</dt><dd>' + esc(s.of) + '</dd></div><div><dt>Language</dt><dd>English</dd></div></dl>' +
        (s.used ? '<p class="msg warn" id="vsUsed">' + esc('Every call for this screening has been used. ' + reach(W.contactAdspace)) + '</p>'
          : VS.TROUBLE[s.trouble || (VS.dropped ? 'dropped' : '')] ? '<p class="msg warn" id="vsTrouble">' + esc(VS.TROUBLE[s.trouble || 'dropped']) + '</p>'
          : s.again ? '<p class="msg warn" id="vsAgain">Your last call ended early. Please start again.</p>' : '') +
        '<section class="qs-sec"><h2 class="qs-sec-h">Before you start</h2>' + I.stepCards([
          { glyph: 'pin', line: 'Find a quiet place.' }, { glyph: 'device', line: 'Use a device with a microphone.' },
          { glyph: 'chat', line: 'Answer each question by speaking. The interviewer will guide you.' }]) + '</section>' +
        (s.due_at ? vsTime('Complete by ' + vsDue(s.due_at)) : '');
      /* A question already asked closes written answers (`asked`); every
         call used closes the call (`used`): neither act is drawn. */
      ft = s.used ? (s.asked ? '' : '<div class="qs-foot"><button class="btn qs-back" type="button" id="vsWrite">Answer in writing</button></div>')
        : vsFoot(s.asked ? null : ['Answer in writing', 'vsWrite'], W.stepNext, 'vsNext');
    } else if (view === 'consent') {
      h = vsStep(2) + vsHead('shield', 'Your consent', s.record ? 'The screening is recorded and starts only with your consent.' : '') +
        /* The name check's confirmation (29 Nov): the record's first name alone. */
        '<label class="qs-consent" id="vsSelfRow"><input type="checkbox" id="vsSelf">' + MARK + '<span class="qs-text">' +
          esc('This screening is for ' + String(d.name || '').trim().split(/\s+/)[0] + '. Continue only if this is you.') + '</span></label>' +
        '<label class="qs-consent">' + vsTick() + '<span class="qs-text">' + T.line('consent.careers-voice', 'en').html + '</span></label>' +
        /* Declining the recording (release 3): never a way to written answers. */
        (s.record ? '<div><button class="btn btn-sm btn-quiet" type="button" id="vsDecline">I do not consent</button></div>' : '') +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack, 'vsBack'], W.stepNext, 'vsNext');
    } else if (view === 'declined') {
      h = vsHead('shield', 'Consent needed', 'You may return and give your consent before the screening closes.') +
        (s.due_at ? vsTime('Complete by ' + vsDue(s.due_at)) : '') + '<p class="msg" id="vsMsg"></p>';
      ft = '<div class="qs-foot"><button class="btn btn-primary" type="button" id="vsReview">Give consent</button></div>';
    } else if (view === 'mic') {
      h = vsStep(3) + vsHead('device', 'Check your microphone', 'Allow the microphone when your browser asks, then say a few words.') +
        /* The live level: a short meter in the status green beside its
           status, apart from the steps' progress track. */
        '<section class="qs-sec"><div style="display:flex;align-items:center;gap:12px">' +
          '<span class="chip-state is-off" id="vsMicState">Not checked</span>' +
          '<span class="qs-track" style="flex:0 0 96px" aria-hidden="true"><i id="vsLevel" style="width:0%;background:var(--dot-ok)"></i></span></div></section>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack, 'vsBack'], VS.stream ? 'Start screening' : 'Allow microphone', VS.stream ? 'vsGo' : 'vsAllow');
    } else if (view === 'call') {
      h = vsHead('chat', VS.title, 'Speak naturally. Stay on this page until the call ends.') +
        '<section class="qs-sec" aria-live="polite"><div><span class="chip-state is-warn" id="vsState">Connecting</span></div>' +
        '<dl class="ovfacts cr-facts"><div><dt>Time</dt><dd><span id="vsTime">0:00</span> of ' + esc(vsClock(VS.limit)) + '</dd></div></dl>' +
        '<div class="qs-track" aria-hidden="true"><i id="vsBar" style="width:0%"></i></div></section>';
      ft = '<div class="qs-foot"><button class="btn" type="button" id="vsMute" aria-pressed="false">Mute</button>' +
        '<button class="btn" type="button" id="vsEnd">End call</button></div>';
    } else if (view === 'health') {
      h = vsHead('pen', 'Answer in writing', 'Written answers are for candidates who cannot take a voice screening for a health reason. No details are needed.') +
        '<label class="qs-consent">' + vsTick() + '<span class="qs-text">' + T.line('consent.careers-health', 'en').html + '</span></label>' +
        '<p class="qs-note" id="vsHealthNote">' + window.ADspaceWords.note(T.line('consent.careers-health-note', 'en').text) + '</p>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = vsFoot([W.stepBack, 'vsBack'], W.stepNext, 'vsNext');
    } else if (view === 'written' && !s.questions) {
      /* The clock starts at Start: the questions are shown from then. */
      h = vsHead('pen', 'Written answers', 'Dear ' + d.name + ', you will have ' + s.written_minutes + ' minutes to answer ' + s.of + ' questions in English. The timer will start when you begin.') +
        (s.why && VS.WHY[s.why] ? '<p class="msg warn" id="vsWhy">' + esc(VS.WHY[s.why]) + '</p>' : '') +
        '<dl class="ovfacts cr-facts"><div><dt>Time limit</dt><dd>' + esc(s.written_minutes) + ' minutes</dd></div>' +
        '<div><dt>Questions</dt><dd>' + esc(s.of) + '</dd></div></dl>' +
        '<p class="qs-note">Your answers will be submitted automatically when the time runs out.</p>' +
        (s.due_at ? vsTime('Complete by ' + vsDue(s.due_at)) : '') + '<p class="msg" id="vsMsg"></p>';
      ft = '<div class="qs-foot"><button class="btn btn-primary" type="button" id="vsBegin">' + esc(W.stepStart) + '</button></div>';
    } else if (view === 'written') {
      var kept = vsKept();
      h = vsHead('pen', 'Written answers', 'Dear ' + d.name + ', please answer each question below in English.') +
        (s.why && VS.WHY[s.why] ? '<p class="msg warn" id="vsWhy">' + esc(VS.WHY[s.why]) + '</p>' : '') +
        vsTime('Time left ' + vsClock((new Date(s.ends_at) - Date.now()) / 1000), 'vsLeft') +
        '<div class="qs-form">' + s.questions.map(function (q, n) {
          return '<div class="field"><label class="field-label" for="vsA' + n + '">' + esc((n + 1) + '. ' + q) + '</label>' +
            '<textarea class="textarea" id="vsA' + n + '" rows="4" maxlength="2000">' + esc(kept[n] || '') + '</textarea></div>';
        }).join('') + '</div>' +
        '<p class="msg" id="vsMsg"></p>';
      ft = '<div class="qs-foot"><button class="btn btn-primary" type="button" id="vsSend">Submit answers</button></div>';
    } else if (view === 'expired') {
      /* The cover (js/maintenance.js draws its glyph). */
      root().innerHTML = '<section class="cover" data-shown><div class="cover-inner"><div class="cover-panel" data-glyph="hourglass">' +
        '<h2>Screening expired</h2><p>' + esc((s.due_at ? 'This screening was to be completed by ' + vsDue(s.due_at) + '. ' : '') + reach(W.contactAdspace)) + '</p></div></div></section>';
      return;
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
    var self = $('vsSelf');
    if (self) {
      self.checked = VS.self;
      self.addEventListener('change', function () { VS.self = self.checked; vsSay(''); });
    }
    if (view === 'intro') {
      go('vsNext', function () { vsPaint('consent'); });
      go('vsWrite', function () { vsPaint('health'); });
    } else if (view === 'consent') {
      go('vsBack', function () { vsPaint('intro'); });
      go('vsNext', function () { if (!VS.consent || !VS.self) { vsSay(W.tickToContinue); return; } vsPaint('mic'); });
      go('vsDecline', function () {
        var b = this; b.disabled = true;
        vsAsk({ choice: 'decline' }).then(function (a) { if (a) load(); else b.disabled = false; });
      });
    } else if (view === 'declined') {
      go('vsReview', function () { VS.consent = false; vsPaint('consent'); });
    } else if (view === 'mic') {
      /* Back lets the microphone go. */
      go('vsBack', function () { vsDone(); vsPaint('consent'); });
      go('vsAllow', function () { vsMic(this); });
      go('vsGo', function () { vsStart(this); });
      if (VS.stream) vsMeter();
    } else if (view === 'health') {
      go('vsBack', function () { vsPaint('intro'); });
      go('vsNext', function () {
        if (!VS.health) { vsSay(W.tickToContinue); return; }
        var b = this; b.disabled = true;
        vsAsk({ choice: 'written', health: true }).then(function (a) { if (a) load(); else b.disabled = false; });
      });
    } else if (view === 'call') {
      go('vsMute', function () {
        VS.muted = this.getAttribute('aria-pressed') !== 'true';
        this.setAttribute('aria-pressed', String(VS.muted)); this.textContent = VS.muted ? 'Unmute' : 'Mute';
        if (VS.ctl) VS.ctl.mute(VS.muted);
      });
      /* During a reconnect there is no call to end: the reconnect sees
         `ended` and calls no more. */
      /* End asks first (QR, 9 Dec): the call cannot be started again, and
         a press meant for Mute ended it. Keep talking leaves the call as
         it was, the microphone's state included; the call ending by
         itself meanwhile takes the question down (vsFinished). */
      go('vsEnd', function () {
        var b = this;
        window.ADspaceConfirm.ask({ title: 'End the screening?', body: 'You will not be able to start it again.',
          go: 'End', tone: 'danger', cancel: 'Continue' }, function () {
          b.disabled = true; VS.ended = true; if (VS.ctl) VS.ctl.end();
        });
      });
    } else if (view === 'written') {
      go('vsBegin', function () {
        var b = this; b.disabled = true;
        vsAsk({ choice: 'begin' }).then(function (a) {
          if (!a) { b.disabled = false; return; }
          VS.d.screen.questions = a.questions; VS.d.screen.ends_at = a.ends_at; vsPaint('written');
        });
      });
      if ($('vsSend')) { go('vsSend', function () { vsAnswer(this, Date.now() >= new Date(VS.d.screen.ends_at).getTime()); }); vsClockRun(); }
    }
  }
  /* voice-start, as the page asks it: the key, the choice and the ticks
     alone. A refusal the page can act on is said; the screening gone or
     the link ended reads the page again. */
  function vsAsk(body) {
    body.key = key;
    return db.functions.invoke('voice-start', { body: body }).then(function (r) {
      var a = r.data || {};
      if (r.error || a.error === 'failed') { vsSay(W.notSentAdspace); return null; }
      if (a.error === 'not-open' || a.error === 'expired' || a.error === 'not-found' || a.error === 'answered' || a.error === 'calling' ||
          a.error === 'late' || a.error === 'not-started' || a.error === 'consent-changed' || a.error === 'need-consent' ||
          a.error === 'asked' || a.error === 'tries-used' || a.error === 'locked') { vsStop(); vsDone(); load(); return null; }
      if (a.error === 'empty') { vsSay('Please answer question ' + a.position + '.'); return null; }
      if (a.error === 'too-long') { vsSay('Please shorten your answer to question ' + a.position + ' to 2,000 characters.'); return null; }
      if (a.error) { vsSay(W.notSentAdspace); return null; }
      return a;
    }).catch(function () { vsSay(W.notSentAdspace); return null; });
  }
  /* No microphone, one refused, or a browser that cannot hold a call: the
     candidate is asked to try again (release 3). */
  function vsNoMic() {
    return vsAsk({ choice: 'no-mic' }).then(function (a) { if (a) load(); });
  }
  function vsMic(b) {
    var V = window.ADspaceVoice;
    b.disabled = true;
    if (!V.supported()) { vsNoMic(); return; }
    V.context();
    V.mic().then(function (m) {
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
    /* The one audio context, made and resumed inside the press (Safari);
       a reconnect reuses it. */
    var ctx = window.ADspaceVoice.context();
    if (b) b.disabled = true;
    var ask = { choice: 'voice', consent: true };
    /* The recording's consent, sent only where the page showed it. */
    if ((VS.d.screen || {}).record) ask.record = true;
    vsAsk(ask).then(function (a) {
      if (VS.ended) { vsFinished(); return; }
      if (!a) { if (b) b.disabled = false; return; }
      if (a.mode !== 'voice' || !a.signed_url) { vsDone(); load(); return; }
      VS.limit = Number(a.limit_s) || 600;
      if (VS.view !== 'call') vsPaint('call');
      VS.ctl = window.ADspaceVoice.call({ url: a.signed_url, vars: a.dynamic_variables, limit: VS.limit, wrap: Number(a.wrap_s) || 0, close: Number(a.close_s) || 0, stream: VS.stream, ctx: ctx, muted: VS.muted, on: {
        state: function (st) { var x = VS.STATE[st], e = $('vsState'); if (x && e) { e.textContent = x[0]; e.className = 'chip-state ' + x[1]; } },
        tick: function (sec) {
          var t = $('vsTime'), bar = $('vsBar');
          if (t) t.textContent = vsClock(sec);
          if (bar) bar.style.width = Math.min(100, Math.round(sec / VS.limit * 100)) + '%';
        },
        end: function (kind) {
          VS.ctl = null;
          /* A call that dropped is called again once; the second time the
             candidate is asked to try again (release 3). */
          if (kind === 'drop' && VS.drops < 1 && !VS.ended) {
            VS.drops++;
            var e = $('vsState'); if (e) { e.textContent = VS.STATE.reconnecting[0]; e.className = 'chip-state is-warn'; }
            vsStart(null);
            return;
          }
          if (kind === 'drop' && !VS.ended) { VS.dropped = true; vsDone(); load(); return; }
          vsFinished();
        } } });
    });
  }
  function vsDone() {
    if (window.ADspaceVoice) window.ADspaceVoice.release(); VS.stream = null;
    if (window.ADspaceConfirm) window.ADspaceConfirm.close();
  }
  /* A call ended (by the agent, its limit or End call): done here at once.
     The page reads it open again until the call's result arrives, a
     refresh then offering the call left (`again`). */
  function vsFinished() {
    var d = VS.d, I = window.ADspaceIcons, A = window.ADspaceAgency || {};
    vsDone(); VS.view = 'ended';
    root().innerHTML = I.received({ title: 'Screening completed', line: 'Thank you, ' + d.name + '.',
      note: A.trading_name + ' will contact you by email about the next step.',
      steps: [{ state: 'done', title: 'Application received' }, { state: 'done', title: VS.title },
        { state: 'now', glyph: 'search', title: W.rcvByAdspace, now: W.rcvNow }, { glyph: 'calendar', title: 'Interview' }, { glyph: 'scale', title: 'Decision' }] });
  }
  /* The written answers' clock: the time left each second, kept typed
     words, and at zero what was typed is sent as it stands. */
  function vsStop() { clearInterval(VS.clock); VS.clock = 0; }
  function vsTyped() {
    var n = ((VS.d.screen || {}).questions || []).length, out = [];
    for (var i = 0; i < n; i++) out.push((($('vsA' + i) || {}).value || '').trim());
    return out;
  }
  function vsClockRun() {
    vsStop();
    var end = new Date(VS.d.screen.ends_at).getTime(), left = $('vsLeft');
    Array.prototype.forEach.call(document.querySelectorAll('.cr-screen textarea'), function (x) { x.addEventListener('input', function () { vsKeep(vsTyped()); }); });
    VS.clock = setInterval(function () {
      var sec = (end - Date.now()) / 1000, span = left && left.querySelector('span');
      if (span) span.textContent = 'Time left ' + vsClock(sec);
      /* The last minute is read out to a screen reader. */
      if (left && sec <= 60) left.setAttribute('aria-live', 'polite');
      if (sec <= 0) { vsStop(); vsAnswer($('vsSend'), true); }
    }, 1000);
  }
  function vsAnswer(b, atLimit) {
    var out = vsTyped();
    if (!atLimit) for (var i = 0; i < out.length; i++) {
      if (!out[i]) { vsSay('Please answer question ' + (i + 1) + '.'); $('vsA' + i).focus(); return; }
    }
    if (b) b.disabled = true;
    vsAsk({ choice: 'answer', answers: out, at_limit: atLimit === true }).then(function (a) {
      if (a) { vsStop(); vsKeep(null); load(); } else if (b) b.disabled = false;
    });
  }
  /* The page's answer, its line filler and its reload; the two
     consent lines read first, so a screen never draws without them. */
  window.ADspaceScreening = {
    paint: function (d, rch, ld) {
      reach = rch; load = ld; VS.d = d;
      return T.lines(['consent.careers-voice', 'consent.careers-health', 'consent.careers-health-note']).then(function () {
        vsPaint(d.screen.state === 'expired' ? 'expired' : d.screen.state === 'written' ? 'written' : d.screen.state === 'declined' ? 'declined' : 'intro');
      });
    }
  };
})();

/* The voice screening's call in the browser (VOICE SCREENING, release 2,
 * 2026-11-29; docs/rules/hiring.md, docs/VOICE-SETUP.md): one copy, on the
 * candidate's page (/careers/) alone.
 *
 * A plain WebSocket to the signed link voice-start minted server-side (no
 * widget, no SDK, no script from a CDN): the microphone's sound sent as
 * 16-bit PCM, the agent's played back as it arrives. The browser sends three
 * kinds of message and nothing else (tests/voicecand.js):
 *   - the call's start, carrying the dynamic variable `screen_token` alone
 *     (the agent takes no client override: no prompt, first message,
 *     language or text-only switch is ever sent);
 *   - the microphone's sound (`user_audio_chunk`), silence while muted;
 *   - the answer to a ping (`pong`).
 * Never a name, an email, a CV or a salary: the page holds none to send.
 *
 *   ADspaceVoice.supported()          the browser can hold a call
 *   ADspaceVoice.mic(onLevel)         asks for the microphone once: resolves
 *                                     { ok, stream } or { ok: false, why }
 *                                     ('no-mic', 'denied'); onLevel(0..1)
 *                                     while the check stands
 *   ADspaceVoice.call(o)              { url, vars, limit, stream, on: {
 *                                     state(s), tick(sec), end(kind) } }:
 *                                     s is connecting, listening or
 *                                     speaking; kind is done (the agent
 *                                     ended it), limit, user or drop (the
 *                                     page reconnects once, then written
 *                                     answers). Returns { mute(b), end() }.
 */
(function () {
  var Ctx = window.AudioContext || window.webkitAudioContext;
  function supported() {
    return !!(window.WebSocket && Ctx && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  /* The microphone, asked once; the stream is kept for the call so the
     browser never asks twice. */
  var held = null, meter = null;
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
        var ctx = new Ctx(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), buf, raf = 0, live = true;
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
        meter = { stop: function () { live = false; cancelAnimationFrame(raf); try { ctx.close(); } catch (e) {} } };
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

  /* The three messages the browser sends: nothing else ever leaves it. */
  var SEND = {
    start: function (vars) {
      return { type: 'conversation_initiation_client_data', dynamic_variables: { screen_token: String((vars && vars.screen_token) || '') } };
    },
    audio: function (b) { return { user_audio_chunk: b }; },
    pong: function (id) { return { type: 'pong', event_id: id }; }
  };

  function call(o) {
    var on = o.on || {}, ws, ctx, src, proc, sink, timer = 0, wait = 0, quiet = 0;
    var muted = false, over = false, began = 0, inRate = 16000, outFmt = 'pcm_16000', playhead = 0, playing = [];
    var say = function (s) { if (on.state) on.state(s); };
    var put = function (m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
    function finish(kind) {
      if (over) return;
      over = true;
      clearInterval(timer); clearTimeout(wait); clearTimeout(quiet);
      try { if (proc) proc.disconnect(); if (src) src.disconnect(); } catch (e) {}
      if (ws && ws.readyState < 2) try { ws.close(1000); } catch (e) {}
      stop();
      try { if (ctx) ctx.close(); } catch (e) {}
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
    /* The microphone's frames, taken down to the agent's rate as 16-bit PCM. */
    function capture() {
      src = ctx.createMediaStreamSource(o.stream);
      proc = (ctx.createScriptProcessor || ctx.createJavaScriptNode).call(ctx, 4096, 1, 1);
      sink = ctx.createGain(); sink.gain.value = 0;
      proc.onaudioprocess = function (e) {
        if (over || !began) return;
        var x = e.inputBuffer.getChannelData(0), ratio = ctx.sampleRate / inRate, n = Math.floor(x.length / ratio), pcm = new Int16Array(n);
        for (var i = 0; i < n; i++) {
          var s = muted ? 0 : x[Math.floor(i * ratio)];
          pcm[i] = s < 0 ? Math.max(-1, s) * 0x8000 : Math.min(1, s) * 0x7fff;
        }
        put(SEND.audio(b64(new Uint8Array(pcm.buffer))));
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
    }
    say('connecting');
    try {
      ctx = new Ctx();
      if (ctx.resume) ctx.resume();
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

  window.ADspaceVoice = { supported: supported, mic: mic, call: call, release: release, stopMeter: stopMeter, SEND: SEND };
})();

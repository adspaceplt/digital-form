/*
 * The signing page (/sign/?k=…; DOCUMENT TEMPLATE SIGNING, 2026-12-05; the
 * user approved the mockup on 5 Dec): a client's own page for a document
 * issued from a template and sent for signature.
 *
 *   open     the document as the PDF draws it (js/letters.js), Download PDF,
 *            and beside it Sign this document: full name, designation, the
 *            signature (drawn on the one pad, ADspaceSeal.pad, or typed),
 *            the agreement, then Send code (the doc-sign function, behind
 *            Turnstile); the code is typed in six boxes (js/otp.js) and
 *            signs it (`doc_sign_finish`).
 *   signed   who signed and when, the track Issued, Signed, Sealed, and
 *            the document as signed; sealed, the sealed copy kept
 *            (sign-download `docSignKey`).
 * An online signature is the signature alone: no chop is asked or named.
 * The link reads its key alone and nothing else.
 */
(function () {
  'use strict';
  var API = window.ADspaceAPI, db = API && API.client, W = window.ADspaceWords;
  var AG = window.ADspaceAgency || {}, ORG = window.ADSPACE_ORG || {};
  var C = window.ADspaceClock, I = window.ADspaceIcons;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return W.esc(s); }
  function root() { return $('sgRoot'); }
  var KEY = (/[?&]k=([a-z0-9]{12})(?:&|$)/.exec(location.search) || [])[1] || '';
  var R = null, SG = { step: 1, path: '', mode: 'draw', text: '', name: '', role: '', agree: false, sentTo: '' };

  /* The page's words (English; a client page's own, as /verify/'s). */
  var T = {
    title: 'Sign this document', step: 'Step {n} of 2', name: 'Full name', role: 'Designation', sig: 'Signature', clear: 'Clear',
    typeIn: 'Type instead', drawIn: 'Draw instead', padHint: 'Sign here', typedPh: 'Type your full name',
    agree: 'I have read this document and sign it for {c}.', send: 'Send code', sending: 'Sending…',
    codeTitle: 'Confirm with the code', codeL: 'Enter the code sent to {e}.', resendQ: 'Did not receive it?', resend: 'Send again',
    resendIn: 'Send again ({s}s)', resent: 'A new code has been sent.', back: 'Back', go: 'Sign', going: 'Signing…',
    rec: 'The time, IP address and device will be recorded with your signature.',
    codeNote: 'A 6-digit code will be sent to {e} to confirm your signature.',
    lead: 'From {a}, for {c}.', ref: 'Reference', issued: 'Issued', by: 'Signed by', dl: 'Download PDF', dlSealed: 'Download sealed copy',
    doneT: 'Document signed', doneP: 'Signed by {n} on {d} at {t} ({z}).', doneNote: '{a} will email you the sealed copy once it is confirmed.',
    sealedT: 'Document sealed', sealedNote: 'Keep the sealed copy for your records.',
    tIssued: 'Issued', tSigned: 'Signed', tSealed: 'Sealed', tWait: 'Awaiting {a}',
    voidT: 'Document no longer valid', voidP: 'This document has been withdrawn. Please contact {a}.',
    say: { name: 'Enter your full name.', role: 'Enter your designation.', sig: 'Draw your signature in the box, or type your name.', agree: 'Tick to confirm you have read the document.',
      code: 'Enter the 6-digit code.', wrong: 'The code is incorrect. {n} attempts remaining.', expired: 'The code has expired. Please request a new code.',
      locked: 'Too many attempts. Please request a new code.', many: window.ADspaceWords.en.codesMany, any: 'The request could not be completed. Please try again.',
      captcha: window.ADspaceWords.en.captcha }
  };
  /* A document issued in Chinese is read and signed in Chinese. */
  var ZH = {
    title: '签署本文件', step: '第{n}步，共2步', name: '全名', role: '职位', sig: '签名', clear: '清除',
    typeIn: '改为输入', drawIn: '改为手写', padHint: '请在此签名', typedPh: '请输入您的全名',
    agree: '本人已阅读本文件，并代表{c}签署。', send: '发送验证码', sending: '发送中…',
    codeTitle: '验证码确认', codeL: '请输入发送至 {e} 的验证码。', resendQ: '没有收到？', resend: '重新发送',
    resendIn: '重新发送（{s}秒）', resent: '新的验证码已发送。', back: '返回', go: '签署', going: '签署中…',
    rec: '签署时间、IP 地址及设备将与您的签名一并记录。',
    codeNote: '6位验证码将发送至 {e}，以确认您的签名。',
    lead: '由{a}发出，致{c}。', ref: '编号', issued: '签发日期', by: '签署人', dl: '下载 PDF', dlSealed: '下载封存副本',
    doneT: '文件已签署', doneP: '由{n}于{d} {t}（{z}）签署。', doneNote: '{a}确认后，将以电邮发送封存副本给您。',
    sealedT: '文件已封存', sealedNote: '请保存封存副本以备查阅。',
    tIssued: '签发', tSigned: '已签署', tSealed: '已封存', tWait: '等待{a}确认',
    voidT: '文件已失效', voidP: '本文件已撤回。请联系{a}。',
    say: { name: '请输入您的全名。', role: '请输入您的职位。', sig: '请在框内手写签名，或输入您的姓名。', agree: '请勾选，确认您已阅读本文件。',
      code: '请输入6位验证码。', wrong: '验证码不正确，还可尝试{n}次。', expired: '验证码已过期，请重新获取。',
      locked: '尝试次数过多，请重新获取验证码。', many: window.ADspaceWords.zh.codesMany, any: '请求未能完成，请重试。',
      captcha: window.ADspaceWords.zh.captcha }
  };
  function f(s, v) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v[k] == null ? m : v[k]; }); }
  function say(id, text, tone) { var m = $(id); if (m) { m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (tone || 'err') : ''); } }
  function dayOf(iso) { return iso ? C.date(String(iso).slice(0, 10)) : ''; }

  function cover(title, text, glyph) {
    root().innerHTML = '<section class="cover" data-shown><div class="cover-inner"><div class="cover-panel" data-glyph="' + (glyph || 'alert') + '">' +
      '<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p></div></div></section>';
    if (window.ADspaceMaintenance && window.ADspaceMaintenance.glyphs) window.ADspaceMaintenance.glyphs(root());
  }

  function read() {
    if (!KEY || !db) { cover(W.en.notFound, W.en.notFoundText, 'linkoff'); return Promise.resolve(); }
    return Promise.resolve(db.rpc('doc_sign_read', { p_key: KEY, p_device: window.ADspaceSeal.device() })).then(function (r) {
      var d = r.data || {};
      if (r.error) { cover(W.en.failTitle, W.en.failText); return; }
      /* Too many links matching nothing from this network (KEY TRIES 2). */
      if (d.error === 'locked') { cover(W.en.lockedTitle, W.lockedLine(W.en, d.minutes, W.en.keyLockedText), 'lock'); return; }
      if (d.error) { cover(W.en.notFound, W.en.notFoundText, 'linkoff'); return; }
      if (d.state === 'void') { cover(T.voidT, f(T.voidP, { a: AG.trading_name }), 'block'); return; }
      R = d;
      if ((d.doc && d.doc.languages || [])[0] === 'zh') { T = ZH; document.documentElement.lang = 'zh'; }
      if (d.state === 'open') paintOpen(); else paintDone();
    }).catch(function () { cover(W.en.failTitle, W.en.failText); });
  }

  /* The document as the PDF draws it: the same pen and the same file
     Download hands over. */
  function docOf() {
    var d = {}, k;
    for (k in R.doc) d[k] = R.doc[k];
    if (R.signed) d.signedBy = { name: R.signed.name, designation: R.signed.designation, on: R.signed.at, signature: R.signed.signature };
    return d;
  }
  var drawn = null;
  function pdf() {
    if (drawn) return drawn;
    drawn = window.ADspaceChrome.need(['letters']).then(function () { return window.ADspaceLetters.render(docOf()); })
      .then(function (bytes) { return new Blob([bytes], { type: 'application/pdf' }); });
    drawn.catch(function () { drawn = null; });
    return drawn;
  }
  function paintPages() {
    var host = $('sgPaper');
    if (!host) return;
    pdf().then(function (blob) {
      host.innerHTML = '';
      window.ADspaceDocs.paintPages(host, blob, URL.createObjectURL(blob), R.doc.kind);
    }).catch(function () { host.innerHTML = '<p class="msg err">' + esc(W.line.pdfFail) + '</p>'; });
  }
  function download(btn) {
    var tab = window.ADspaceDocs && window.ADspaceDocs.tabFor ? window.ADspaceDocs.tabFor() : null;
    btn.disabled = true;
    pdf().then(function (blob) {
      btn.disabled = false;
      window.ADspaceDocs.save(blob, String(R.doc.serial).replace(/\//g, '-') + '.pdf', tab);
    }).catch(function () { btn.disabled = false; if (tab) try { tab.close(); } catch (e) {} say('sgDlMsg', W.line.pdfFail); });
  }
  function sealedCopy(btn) {
    var tab = window.ADspaceDocs && window.ADspaceDocs.tabFor ? window.ADspaceDocs.tabFor() : null;
    btn.disabled = true;
    window.ADspaceChrome.need(['documents']).then(function () {
      return db.functions.invoke('sign-download', { body: { docSignKey: KEY } });
    }).then(function (r) {
      var b = r && r.data;
      if (r.error || !b || typeof b.size !== 'number' || !b.size) throw new Error('unread');
      btn.disabled = false;
      window.ADspaceDocs.save(b.type === 'application/pdf' ? b : new Blob([b], { type: 'application/pdf' }), String(R.doc.serial).replace(/\//g, '-') + '.pdf', tab);
    }).catch(function () { btn.disabled = false; if (tab) try { tab.close(); } catch (e) {} say('sgDlMsg', T.say.any); });
  }

  // ---- Open: read and sign ----------------------------------------------------
  function head() {
    var sg = R.doc.signatory || {};
    return '<h1 class="sg-title">' + esc(R.doc.kind) + '</h1>' +
      '<p class="sg-lead">' + esc(f(T.lead, { a: ORG.name || AG.legal_name || AG.trading_name, c: R.company || '' })) + '</p>' +
      '<dl class="sg-facts"><dt>' + esc(T.ref) + '</dt><dd>' + esc(R.doc.serial) + '</dd>' +
      '<dt>' + esc(T.issued) + '</dt><dd>' + esc(dayOf(R.doc.issued_at)) + '</dd>' +
      (sg.name ? '<dt>' + esc(T.by) + '</dt><dd>' + esc([sg.name, sg.designation].filter(Boolean).join(', ')) + '</dd>' : '') + '</dl>';
  }
  function paperHtml() {
    return '<div class="sg-doc"><div class="sg-doc-acts"><button class="btn btn-sm" type="button" data-a="dl">' + I.glyph('download') + esc(T.dl) + '</button></div>' +
      '<div class="sg-paper" id="sgPaper" aria-busy="true"></div><p class="msg" id="sgDlMsg" role="status"></p></div>';
  }
  function sideHtml() {
    var steps = '<div class="sg-steps" aria-label="' + esc(f(T.step, { n: SG.step })) + '"><span class="is-on"></span><span' + (SG.step === 2 ? ' class="is-on"' : '') + '></span></div>';
    if (SG.step === 2) {
      return '<h2 id="sgHead" tabindex="-1">' + esc(T.codeTitle) + '</h2>' + steps +
        '<label class="field-label" for="sgCode">' + esc(f(T.codeL, { e: SG.sentTo || R.email })) + '</label>' +
        '<input class="input" id="sgCode" data-otp-boxes data-otp-len="6" inputmode="numeric" autocomplete="one-time-code" aria-describedby="sgCodeMsg">' +
        '<p class="msg" id="sgCodeMsg" role="status"></p>' +
        '<div class="sg-resend"><span>' + esc(T.resendQ) + '</span><button class="btn btn-quiet btn-sm" type="button" data-a="resend">' + esc(T.resend) + '</button></div>' +
        '<div class="sg-cf" data-cf></div>' +
        '<div class="sg-pair"><button class="btn" type="button" data-a="back">' + esc(T.back) + '</button><button class="btn btn-primary" type="button" data-a="finish">' + esc(T.go) + '</button></div>' +
        '<p class="sg-note">' + esc(T.rec) + '</p>';
    }
    var sig = SG.mode === 'type'
      ? '<input class="input" id="sgTyped" value="' + esc(SG.text) + '" autocomplete="off" placeholder="' + esc(T.typedPh) + '" aria-labelledby="sgSigL">'
      : '<div class="qs-pad" id="sgPad" role="img" aria-labelledby="sgSigL"><span class="qs-pad-line" aria-hidden="true"></span>' +
        '<span class="qs-pad-hint" aria-hidden="true"' + (SG.path ? ' hidden' : '') + '>' + esc(T.padHint) + '</span>' +
        I.drawing('0 0 300 100', '<path d="' + esc(SG.path) + '"/>', 'preserveAspectRatio="none" aria-hidden="true"') + '</div>';
    return '<h2 id="sgHead" tabindex="-1">' + esc(T.title) + '</h2>' + steps +
      '<div class="sg-field"><label class="field-label" for="sgName">' + esc(T.name) + '</label><input class="input" id="sgName" autocomplete="name" value="' + esc(SG.name) + '" maxlength="80" aria-required="true"></div>' +
      '<div class="sg-field"><label class="field-label" for="sgRole">' + esc(T.role) + '</label><input class="input" id="sgRole" autocomplete="organization-title" value="' + esc(SG.role) + '" maxlength="80" aria-required="true"></div>' +
      '<div class="sg-field"><div class="qs-sig-head"><span class="field-label" id="sgSigL">' + esc(T.sig) + '</span><span class="qs-sig-acts">' +
        (SG.mode === 'draw' ? '<button class="btn btn-quiet btn-sm" type="button" data-a="clear"' + (SG.path ? '' : ' hidden') + '>' + esc(T.clear) + '</button>' : '') +
        '<button class="btn btn-quiet btn-sm" type="button" data-a="mode">' + esc(SG.mode === 'draw' ? T.typeIn : T.drawIn) + '</button></span></div>' + sig +
        '<p class="msg" id="sgSigMsg" role="status"></p></div>' +
      '<label class="sg-consent"><input type="checkbox" id="sgAgree"' + (SG.agree ? ' checked' : '') + '><span>' + esc(f(T.agree, { c: R.company || '' })) + '</span></label>' +
      '<p class="msg" id="sgAgreeMsg" role="status"></p><div class="sg-cf" data-cf></div>' +
      '<button class="btn btn-primary sg-go" type="button" data-a="code">' + esc(T.send) + '</button>' +
      '<p class="msg" id="sgSideMsg" role="status"></p>' +
      '<p class="sg-note">' + esc(f(T.codeNote, { e: R.email })) + '</p>';
  }
  function paintOpen() {
    root().innerHTML = '<div class="sg-main"><div class="sg-read">' + head() + paperHtml() + '</div>' +
      '<aside class="sg-side" id="sgSide">' + sideHtml() + '</aside></div>';
    wireSide();
    paintPages();
  }
  function paintSide(focus) {
    $('sgSide').innerHTML = sideHtml();
    wireSide();
    if (focus) { var h = $('sgHead'); if (h) h.focus({ preventScroll: false }); }
  }
  function wireSide() {
    if (SG.step === 1 && SG.mode === 'draw') {
      window.ADspaceSeal.pad($('sgPad'), SG, function () {
        say('sgSigMsg', '');
        var c = $('sgSide').querySelector('[data-a="clear"]'); if (c) c.hidden = !SG.path;
      });
    }
    if (SG.step === 2) {
      var inp = $('sgCode');
      if (window.ADspaceOtp) window.ADspaceOtp.mount(inp);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish($('sgSide').querySelector('[data-a="finish"]')); } });
      setTimeout(function () { inp.focus(); }, 0);
      tick();
    }
  }
  function keep() {
    if (SG.step !== 1) return;
    SG.name = ($('sgName') || {}).value || ''; SG.role = ($('sgRole') || {}).value || '';
    SG.agree = Boolean($('sgAgree') && $('sgAgree').checked);
    if ($('sgTyped')) SG.text = $('sgTyped').value;
  }
  /* Every field asked at once, each refusal under its own field. */
  function check() {
    keep();
    var first = null, bad = function (id, msgId, word) { if (!first) first = $(id); if (msgId) say(msgId, word); return true; };
    say('sgSigMsg', ''); say('sgAgreeMsg', ''); say('sgSideMsg', '');
    if (SG.name.trim().length < 2) bad('sgName', 'sgSideMsg', T.say.name);
    else if (SG.role.trim().length < 2) bad('sgRole', 'sgSideMsg', T.say.role);
    if (SG.mode === 'type' ? SG.text.trim().length < 2 : !/L/.test(SG.path)) bad(SG.mode === 'type' ? 'sgTyped' : 'sgPad', 'sgSigMsg', T.say.sig);
    if (!SG.agree) bad('sgAgree', 'sgAgreeMsg', T.say.agree);
    if (first) { if (first.focus) first.focus(); return false; }
    return true;
  }
  var sentAt = 0, timer = null;
  function tick() {
    clearInterval(timer);
    var run = function () {
      var b = $('sgSide') && $('sgSide').querySelector('[data-a="resend"]');
      if (!b) { clearInterval(timer); return; }
      var left = Math.ceil((sentAt + 60000 - Date.now()) / 1000);
      b.disabled = left > 0;
      b.textContent = left > 0 ? f(T.resendIn, { s: left }) : T.resend;
      if (left <= 0) clearInterval(timer);
    };
    run(); timer = setInterval(run, 1000);
  }
  function refusal(e) {
    return e === 'too-many' ? T.say.many : e === 'captcha' ? T.say.captcha : e === 'bad-agree' ? T.say.agree : e === 'bad-signature' ? T.say.sig
      : e === 'bad-signer_name' ? T.say.name : e === 'bad-signer_designation' ? T.say.role : T.say.any;
  }
  function sendCode(btn, again) {
    if (!again && !check()) return;
    var label = btn.textContent;
    btn.disabled = true; if (!again) btn.textContent = T.sending;
    var host = $('sgSide').querySelector('[data-cf]');
    var payload = { signer: { name: SG.name.trim(), designation: SG.role.trim() },
      signature: SG.mode === 'type' ? { type: 'typed', text: SG.text.trim() } : { type: 'drawn', path: SG.path },
      agree: 'true', device: window.ADspaceSeal.device() };
    Promise.resolve(window.ADspaceCaptcha ? window.ADspaceCaptcha.token(host) : null).then(function (token) {
      return db.functions.invoke('doc-sign', { body: { action: 'code', key: KEY, payload: payload, token: token || '' } });
    }).then(function (r) {
      var d = (r && r.data) || {};
      btn.disabled = false; if (!again) btn.textContent = label;
      if (r.error || d.error || !d.ok) {
        if (d.error === 'signed' || d.error === 'void' || d.error === 'not-found') { read(); return; }
        say(again ? 'sgCodeMsg' : 'sgSideMsg', refusal(d.error)); return;
      }
      SG.sentTo = d.email || R.email; sentAt = Date.now();
      if (again) { say('sgCodeMsg', T.resent, 'ok'); tick(); return; }
      SG.step = 2; paintSide(true);
    }).catch(function () { btn.disabled = false; if (!again) btn.textContent = label; say(again ? 'sgCodeMsg' : 'sgSideMsg', T.say.any); });
  }
  function finish(btn) {
    var code = String(($('sgCode') || {}).value || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) { say('sgCodeMsg', T.say.code); return; }
    if (btn.disabled) return;
    btn.disabled = true; btn.textContent = T.going;
    Promise.resolve(db.rpc('doc_sign_finish', { p_key: KEY, p_code: code })).then(function (r) {
      var d = (r && r.data) || {};
      if (r.error || d.error || !d.ok) {
        btn.disabled = false; btn.textContent = T.go;
        if (d.error === 'signed' || d.error === 'void') { read(); return; }
        say('sgCodeMsg', d.error === 'wrong' ? f(T.say.wrong, { n: d.left }) : d.error === 'code-expired' || d.error === 'no-code' ? T.say.expired
          : d.error === 'locked' ? T.say.locked : T.say.any);
        return;
      }
      drawn = null;
      read().then(function () { window.scrollTo(0, 0); });
    }).catch(function () { btn.disabled = false; btn.textContent = T.go; say('sgCodeMsg', T.say.any); });
  }

  // ---- Signed, then sealed --------------------------------------------------------
  function paintDone() {
    var s = R.signed || {}, sealed = R.state === 'sealed';
    var at = s.at ? f(T.doneP, { n: s.name || '', d: dayOf(C.day(s.at)), t: C.clock(s.at), z: C.GMT }) : '';
    root().innerHTML = '<div class="sg-done">' + I.received({
      title: sealed ? T.sealedT : T.doneT, line: at,
      note: sealed ? T.sealedNote : '', ref: R.doc.serial,
      steps: [
        { state: 'done', glyph: 'plane', title: T.tIssued, sub: esc(dayOf(R.doc.issued_at)) },
        { state: 'done', glyph: 'pen', title: T.tSigned, sub: s.at ? esc(dayOf(C.day(s.at)) + ', ' + C.clock(s.at)) : '' },
        sealed ? { state: 'done', glyph: 'lock', title: T.tSealed, sub: esc(dayOf(C.day(R.sealed_at))) }
          : { state: 'now', glyph: 'lock', title: T.tSealed, now: f(T.tWait, { a: AG.trading_name }) }],
      foot: '<button class="btn btn-primary" type="button" data-a="' + (sealed ? 'sealed' : 'dl') + '">' + I.glyph('download') + esc(sealed ? T.dlSealed : T.dl) + '</button>' +
        '<p class="msg" id="sgDlMsg" role="status"></p>'
    }) + '</div>';
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('#sgRoot [data-a]');
    if (!a) return;
    var act = a.getAttribute('data-a');
    if (act === 'dl') download(a);
    else if (act === 'sealed') sealedCopy(a);
    else if (act === 'code') sendCode(a, false);
    else if (act === 'resend') sendCode(a, true);
    else if (act === 'finish') finish(a);
    else if (act === 'back') { SG.step = 1; paintSide(true); }
    else if (act === 'clear') { SG.path = ''; paintSide(false); }
    else if (act === 'mode') { keep(); SG.mode = SG.mode === 'draw' ? 'type' : 'draw'; paintSide(false); }
  });
  document.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('#sgSide')) keep(); });
  document.addEventListener('change', function (e) { if (e.target.id === 'sgAgree') { keep(); if (SG.agree) say('sgAgreeMsg', ''); } });
  read();
})();

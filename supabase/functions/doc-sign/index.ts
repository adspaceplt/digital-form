/*
 * doc-sign — a document from a template signed online (DOCUMENT TEMPLATE
 * SIGNING, 2026-12-05; the user approved the signing page on 5 Dec).
 *
 *   send  { action: 'send', document, email? }  a colleague's Send for
 *         signature: `doc_sign_send` asked as the caller (Documents at
 *         Work) makes the link's key and files the send; the request's
 *         words are the template's (`doc_sign_mail` 'request', Settings ›
 *         Templates › Emails), sent from the clients' sender with the link
 *         as its one button, filed in Messages' Email log.
 *   code  { action: 'code', key, payload, token }  the signing page: the
 *         signer, designation and signature checked by `doc_sign_code`
 *         (the service role's alone, with the caller's address relayed),
 *         the six-digit code emailed to the address the link was sent to,
 *         never answered to the page, in the Verification code template's
 *         words. The page then signs with `doc_sign_finish` (anon).
 *   copy  { action: 'copy', document }  a colleague's Email signed copy
 *         once sealed (`doc_sign_copy_ok` as the caller): the link, which
 *         then hands over the sealed copy.
 *   send or copy with preview: true  the email as it will go, before the
 *         press (`doc_sign_preview`, PREVIEW BEFORE SEND, 2026-12-06):
 *         nothing filed or sent. → { ok, preview: { subject, to, html } }
 *
 * Cloudflare Turnstile guards `code` as it guards quote-request: with
 * TURNSTILE_SECRET unset every code is refused (`captcha`).
 *
 * Deploy:  with ../_shared/cors.ts, ../_shared/mail.ts, ../_shared/module.ts
 *          (and what mail.ts imports).
 * Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (the
 *          platform's); TURNSTILE_SECRET; RESEND_API_KEY.
 * Verify JWT: OFF. The signing page's caller has no account; `send` and
 *          `copy` check the caller themselves.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';
import { moduleOff } from '../_shared/module.ts';
import { callerEmail, codeEmail, fileSent, resend, sender } from '../_shared/mail.ts';
import { renderMail } from '../_shared/mailrender.ts';
import { callerPlace } from '../_shared/caller.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

async function human(token: string, ip: string | null): Promise<boolean> {
  const key = secret('TURNSTILE_SECRET');
  if (!key) { console.error('doc-sign: TURNSTILE_SECRET is not set; refusing'); return false; }
  if (!token) return false;
  const form = new FormData();
  form.append('secret', key);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(15000) });
    const a = await r.json();
    return Boolean(a && a.success);
  } catch (e) {
    console.error('doc-sign: siteverify failed', String((e as Error)?.name || e));
    return false;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  if (await moduleOff('register')) return json({ error: 'module-off' }, 200, origin);

  let body: { action?: string; document?: string; email?: string; key?: string; payload?: unknown; token?: string } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (!secret('RESEND_API_KEY')) {
    console.error('doc-sign: RESEND_API_KEY is not set; no email can be sent');
    return json({ error: 'failed' }, 200, origin);
  }

  /* A colleague's send: the request to sign, or the signed copy. */
  if (body.action === 'send' || body.action === 'copy') {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'denied' }, 401, origin);
    const id = String(body.document ?? '');
    if (!UUID.test(id)) return json({ error: 'bad-request' }, 400, origin);
    const asMe = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const kind = body.action === 'send' ? 'request' : 'copy';
    /* The email as it will go, before the press (PREVIEW BEFORE SEND,
       2026-12-06): `doc_sign_preview`'s checks and words, the same
       renderer; nothing filed, no key made, nothing sent. */
    if ((body as Record<string, unknown>).preview === true) {
      const pv = await asMe.rpc('doc_sign_preview', { p_doc: id, p_kind: kind, p_email: body.email ? String(body.email) : null });
      const m = (pv.data || {}) as Record<string, string>;
      if (pv.error) return json({ error: /function|schema cache/i.test(pv.error.message) ? 'needs-update' : 'failed' }, 200, origin);
      if (m.error) return json({ error: m.error }, 200, origin);
      const { html } = await renderMail('docsign', kind, { subject: m.subject, body: m.body, button: m.button }, { url: m.url });
      return json({ ok: true, preview: { subject: m.subject, to: m.to, to_name: m.to_name || null, html } }, 200, origin);
    }
    const ok = kind === 'request'
      ? await asMe.rpc('doc_sign_send', { p_doc: id, p_email: body.email ? String(body.email) : null })
      : await asMe.rpc('doc_sign_copy_ok', { p_doc: id });
    const d0 = (ok.data || {}) as Record<string, string>;
    if (ok.error) { console.error('doc-sign: check failed', ok.error.message); return json({ error: 'failed' }, 200, origin); }
    if (d0.error) return json({ error: d0.error }, 200, origin);
    const r = await admin.rpc('doc_sign_mail', { p_doc: id, p_kind: kind });
    const m = (r.data || {}) as Record<string, string>;
    if (r.error || m.error) return json({ error: (m && m.error) || 'failed' }, 200, origin);
    const { html } = await renderMail('docsign', kind, { subject: m.subject, body: m.body, button: m.button }, { url: m.url });
    const who = await sender('clients');
    const msg = { from: who.from, reply_to: who.reply_to, to: [m.to], subject: m.subject, html, text: m.body + '\n\n' + m.url };
    const sent = await resend(msg, 'doc-sign-' + kind + '-' + id + '-' + Date.now(), secret('RESEND_API_KEY'));
    await fileSent({ kind: kind === 'request' ? 'doc_sign_request' : 'doc_sign_copy', client: m.client || '', to: m.to,
      to_name: m.to_name || '', subject: m.subject, body: m.body, reference: m.ref, ref: id, by: callerEmail(auth),
      status: sent.status, provider: sent.provider, error: sent.error });
    if (sent.status === 'failed') return json({ error: 'not-sent' }, 200, origin);
    return json({ ok: true, email: m.to, status: sent.status }, 200, origin);
  }

  /* The signing page's code. */
  if (body.action === 'code') {
    if (typeof body.key !== 'string' || !body.payload || typeof body.payload !== 'object') return json({ error: 'bad-request' }, 400, origin);
    const xff = (req.headers.get('X-Forwarded-For') || '').split(',');
    const ip = (req.headers.get('CF-Connecting-IP') || '').trim() || xff[xff.length - 1].trim() || null;
    if (!(await human(String(body.token || ''), ip))) return json({ error: 'captcha' }, 200, origin);
    /* The caller's own address rides beside the relay secret, the only way
       request_ip() takes it: codes are counted against the person asking. */
    const relay: Record<string, string> = {};
    if (ip && /^[0-9A-Fa-f.:]{3,45}$/.test(ip)) {
      const { data: rs } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
      if (rs && rs.value) {
        relay['x-adspace-ip'] = ip; relay['x-adspace-relay'] = String(rs.value);
        const country = (req.headers.get('CF-IPCountry') || '').trim();
        if (/^[A-Z]{2}$/.test(country)) relay['x-adspace-country'] = country;
      }
    }
    const signer = Object.keys(relay).length
      ? createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { global: { headers: relay } })
      : admin;
    const r = await signer.rpc('doc_sign_code', { p_key: body.key, p_payload: body.payload });
    if (r.error) { console.error('doc-sign: doc_sign_code failed', r.error.message); return json({ error: 'failed' }, 200, origin); }
    const d = (r.data || {}) as Record<string, string>;
    if (d.error) return json({ error: d.error }, 200, origin);
    const tpl = await admin.rpc('code_email_template_read');
    const mail = await codeEmail(tpl.error ? null : (tpl.data as Record<string, string> | null),
      { name: d.name, code: d.code, minutes: 15, purpose: 'to sign the document ' + d.ref });
    const who = await sender('clients');
    const sent = await resend({ from: who.from, reply_to: who.reply_to, to: [d.email], subject: mail.subject, html: mail.html, text: mail.text },
      String(d.id), secret('RESEND_API_KEY'));
    if (sent.status === 'failed') { console.error('doc-sign: code not sent', sent.error); return json({ error: 'failed' }, 200, origin); }
    return json({ ok: true, email: d.shown }, 200, origin);
  }
  return json({ error: 'bad-request' }, 400, origin);
});

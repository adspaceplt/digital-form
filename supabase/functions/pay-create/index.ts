/*
 * pay-create (PAYMENTS AT /POS, 2026-12-04): a colleague's acts on a
 * payment link, from /pos/. Every act is asked of the database as the
 * caller first (Clients: Billing at Work, an admin always), and only then
 * made at HitPay, Bukku or Resend:
 *
 *   create   { mode: 'invoice' | 'custom', invoice?, amount?, client?, name?,
 *              email?, methods[], hours }   pos_open, HitPay, pos_attach
 *   cancel   { id }   HitPay's request deleted, then pos_cancel
 *   reopen   { id }   a cancelled link opened again (Undo): a new HitPay
 *                     request under the same reference, with the ways to
 *                     pay still switched on
 *
 * A way to pay HitPay refuses (422 on payment_methods.{n}) is switched off
 * in Settings (pos_method_refused) and the refusal names it (method-off).
 *   email    { id, to? }   the link emailed (the template's words)
 *   receipt  { id }   the receipt sent again
 *   retry    { id }   the Bukku record tried again
 *   accounts {}       Bukku's bank and cash accounts, for Settings
 *
 * Nothing here marks a payment paid: pay-hook alone, on HitPay's signed
 * webhook. The amount sent to HitPay is the database's.
 *
 * Verify JWT is off, as every portal function that checks its caller
 * itself: the database answers as the caller. A refusal the person can act
 * on answers 200 with { error }.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { cors, json } from '../_shared/cors.ts';
import { callerEmail } from '../_shared/mail.ts';
import { secret, service, hitpayReady, hitpay, requestLink, recordInBukku, sendMail, mailOf } from '../_shared/pos.ts';
import { callerPlace } from '../_shared/caller.ts';
import { publicKey } from '../_shared/keys.ts';

const HOURS = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();

/* HitPay refused a link. A way to pay it has not switched on is switched
   off in Settings (filed), so it is never sent again, and the refusal
   names it; any other refusal is HitPay's own. */
async function refusal(svc: ReturnType<typeof service>, method: string | null): Promise<Record<string, unknown>> {
  if (!method) return { error: 'hitpay-refused' };
  const off = await svc.rpc('pos_method_refused', { p_method: method });
  if (off.error) console.error('pay-create: way to pay not switched off', off.error.message);
  return { error: 'method-off', method };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(),
    { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } }, auth: { persistSession: false } });
  const svc = service();
  const action = String(body.action || '');
  const id = String(body.id || '');

  try {
    if (action === 'accounts') {
      const me = await db.rpc('bukku_config');
      if (me.error) return json({ error: 'needs-update' }, 200, origin);
      if (me.data && me.data.error) return json({ error: me.data.error }, 200, origin);
      if (!secret('BUKKU_TOKEN') || !secret('BUKKU_SUBDOMAIN')) return json({ error: 'bukku-not-set-up' }, 200, origin);
      const base = (secret('BUKKU_API') || 'https://api.bukku.my').replace(/\/+$/, '');
      const res = await fetch(base + '/v2/lists', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'Authorization': 'Bearer ' + secret('BUKKU_TOKEN'), 'Company-Subdomain': secret('BUKKU_SUBDOMAIN').replace(/\.bukku\.my$/i, ''),
          'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ lists: ['accounts'], params: {} })
      });
      if (res.status === 401 || res.status === 403) return json({ error: 'bukku-token' }, 200, origin);
      const out = await res.json().catch(() => null) as Record<string, any> | null;
      const list: any[] = [];
      const walk = (xs: any[]) => {
        for (const a of xs || []) {
          if (!a) continue;
          if (a.id && /bank|cash|current_assets/.test(String(a.type || '')) && !a.is_archived)
            list.push({ id: Number(a.id), code: String(a.code || ''), name: String(a.name || '').slice(0, 120) });
          if (Array.isArray(a.children)) walk(a.children);
        }
      };
      const top = out && out.accounts;
      walk(Array.isArray(top) ? top : ((top && (top.items || top.data)) || []));
      list.sort((x, y) => (x.code || x.name).localeCompare(y.code || y.name, 'en', { numeric: true }));
      return json({ ok: true, accounts: list }, 200, origin);
    }

    if (!hitpayReady() && (action === 'create' || action === 'reopen' || action === 'cancel')) {
      return json({ error: 'not-set-up' }, 200, origin);
    }

    if (action === 'create') {
      const p = {
        mode: String(body.mode || ''), invoice: body.invoice == null ? null : String(body.invoice),
        amount: body.amount == null ? null : String(body.amount), client: body.client ? String(body.client) : null,
        name: body.name ? String(body.name) : null, email: body.email ? String(body.email) : null,
        methods: Array.isArray(body.methods) ? body.methods.map(String) : [], hours: Number(body.hours) || 0
      };
      const o = await db.rpc('pos_open', { p });
      if (o.error) return json({ error: /function|schema cache/i.test(o.error.message) ? 'needs-update' : 'failed' }, 200, origin);
      const d = (o.data || {}) as Record<string, any>;
      if (d.error) return json(d, 200, origin);
      const made = await requestLink({ ref: d.ref, amount: Number(d.amount), methods: d.methods, hours: Number(d.hours),
        email: d.email, name: d.name, invoice_no: d.invoice_no });
      if ('refused' in made) {
        await svc.rpc('pos_unmade', { p_id: d.id });
        return json(await refusal(svc, made.refused), 200, origin);
      }
      const at = await svc.rpc('pos_attach', { p_id: d.id, p_hitpay: made.id, p_url: made.url, p_expires: HOURS(Number(d.hours)), p_by: d.by });
      if (at.error || (at.data && at.data.error)) {
        console.error('pay-create: link not filed', at.error ? at.error.message : JSON.stringify(at.data));
        await hitpay('DELETE', '/v1/payment-requests/' + encodeURIComponent(made.id));
        await svc.rpc('pos_unmade', { p_id: d.id });
        return json({ error: 'not-filed' }, 200, origin);
      }
      return json({ ok: true, payment: at.data.payment }, 200, origin);
    }

    const act = ['cancel', 'reopen', 'email', 'receipt', 'retry'].includes(action) ? action : '';
    if (!act || !/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad-request' }, 400, origin);
    /* The email as it will go, before Send (PREVIEW BEFORE SEND,
       2026-12-06): the payment's own words and link; the address typed is
       not kept, nothing is sent or filed. */
    if (act === 'email' && body.preview === true) {
      const c0 = await db.rpc('pos_check', { p_id: id, p_act: act });
      if (c0.error) return json({ error: /function|schema cache/i.test(c0.error.message) ? 'needs-update' : 'failed' }, 200, origin);
      if (c0.data && c0.data.error) return json(c0.data, 200, origin);
      const built = await mailOf(svc, id, 'link', callerEmail(auth), true);
      if (typeof built === 'string') return json({ error: built }, 200, origin);
      return json({ ok: true, preview: { subject: built.m.subject, to: body.to ? String(body.to) : built.m.to || null, html: built.html } }, 200, origin);
    }
    if (act === 'email' && body.to) {
      const set = await db.rpc('pos_payer_email', { p_id: id, p_email: String(body.to) });
      if (set.error) return json({ error: 'failed' }, 200, origin);
      if (set.data && set.data.error) return json(set.data, 200, origin);
    }
    const c = await db.rpc('pos_check', { p_id: id, p_act: act });
    if (c.error) return json({ error: /function|schema cache/i.test(c.error.message) ? 'needs-update' : 'failed' }, 200, origin);
    const k = (c.data || {}) as Record<string, any>;
    if (k.error) return json(k, 200, origin);

    if (act === 'cancel') {
      const del = await hitpay('DELETE', '/v1/payment-requests/' + encodeURIComponent(String(k.hitpay)));
      /* A request HitPay no longer holds is gone either way; one it refuses
         to delete has been paid meanwhile, and the webhook will say so. */
      if (!(del.status >= 200 && del.status < 300) && del.status !== 404) {
        return json({ error: del.status === 0 ? 'hitpay-unreachable' : 'paid-meanwhile' }, 200, origin);
      }
      const x = await db.rpc('pos_cancel', { p_id: id });
      if (x.error) return json({ error: 'failed' }, 200, origin);
      return json(x.data, 200, origin);
    }
    if (act === 'reopen') {
      const pay = k.payment || {};
      /* Only the ways to pay still switched on: one HitPay refused since
         the link was made is never sent again. */
      const on = await svc.rpc('pos_methods_on');
      const methods = (Array.isArray(k.methods) ? k.methods : []).filter((m: string) => !Array.isArray(on.data) || on.data.includes(m));
      if (!methods.length) return json({ error: 'method-off', method: (k.methods || [])[0] || null }, 200, origin);
      const made = await requestLink({ ref: pay.ref, amount: Number(pay.amount), methods, hours: Number(pay.hours),
        email: k.email, name: pay.client, invoice_no: pay.invoice_no });
      if ('refused' in made) return json(await refusal(svc, made.refused), 200, origin);
      const at = await svc.rpc('pos_attach', { p_id: id, p_hitpay: made.id, p_url: made.url, p_expires: HOURS(Number(pay.hours)), p_by: k.me });
      if (at.error || (at.data && at.data.error)) {
        await hitpay('DELETE', '/v1/payment-requests/' + encodeURIComponent(made.id));
        return json({ error: 'not-filed' }, 200, origin);
      }
      return json({ ok: true, payment: at.data.payment }, 200, origin);
    }
    if (act === 'retry') {
      const err = await recordInBukku(svc, id);
      const g = await db.rpc('pos_get', { p_id: id });
      return json(err ? { error: err, payment: g.data && g.data.payment } : { ok: true, payment: g.data && g.data.payment }, 200, origin);
    }
    /* email, receipt: by hand, so the send switch for emails a colleague
       sends holds them. */
    if (!k.hand) return json({ error: 'email-off' }, 200, origin);
    const err = await sendMail(svc, id, act === 'email' ? 'link' : 'receipt', callerEmail(auth));
    return json(err ? { error: err === 'auto-off' ? 'email-off' : err } : { ok: true }, 200, origin);
  } catch (e) {
    console.error('pay-create:', action, String((e as Error).message || e));
    return json({ error: 'failed' }, 200, origin);
  }
});

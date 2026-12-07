/*
 * Payments at /pos (2026-12-04): the one copy of how the portal talks to
 * HitPay, checks its webhook's signature, records a paid invoice in Bukku
 * and sends a payment's two emails. Shared by pay-create (a colleague's
 * acts) and pay-hook (HitPay's webhook), sent with each in the same
 * deploy call.
 *
 * Secrets (Supabase › Edge Functions › Secrets, never the page or repo):
 *   HITPAY_API_KEY   the business API key
 *   HITPAY_SALT      the webhook endpoint's salt
 *   HITPAY_MODE      sandbox (unset) or live
 *   BUKKU_TOKEN, BUKKU_SUBDOMAIN (and BUKKU_API for a test account), as
 *   bukku-sync; RESEND_API_KEY.
 *
 * Paid is decided by the database's `pos_paid` alone, called by pay-hook
 * once the signature verifies and HitPay's own record of the request,
 * fetched back here, reads completed. Nothing here trusts a page.
 */
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { resend, sender, fileSent } from './mail.ts';
import { renderMail } from './mailrender.ts';
import { agency } from './agency.ts';

export function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

export function service(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}

// ---- HitPay -----------------------------------------------------------------
export function hitpayReady(): boolean { return Boolean(secret('HITPAY_API_KEY') && secret('HITPAY_SALT')); }
function hitpayBase(): string {
  return secret('HITPAY_MODE').toLowerCase() === 'live' ? 'https://api.hit-pay.com' : 'https://api.sandbox.hit-pay.com';
}

/* One call to HitPay's API: a form body where one is sent. Answers the
   status and the parsed answer, never throws for a refusal. */
export async function hitpay(method: string, path: string, form?: [string, string][]): Promise<{ status: number; data: any }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(hitpayBase() + path, {
      method, signal: ctl.signal,
      headers: {
        'X-BUSINESS-API-KEY': secret('HITPAY_API_KEY'),
        'X-Requested-With': 'XMLHttpRequest',
        'Accept': 'application/json',
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
      },
      body: form ? new URLSearchParams(form).toString() : undefined
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { status: res.status, data };
  } catch (e) {
    console.error('pos: HitPay unreachable', String((e as Error).message || e));
    return { status: 0, data: null };
  } finally { clearTimeout(timer); }
}

/* HitPay's expiry words for the link's hours. */
const AFTER: Record<number, string> = { 24: '24 hours', 168: '7 days', 720: '30 days' };

/* A payment request for a link the database has filed: its amount, methods
   and reference are the database's answer, never the page's. */
export async function requestLink(p: { ref: string; amount: number; methods: string[]; hours: number; email?: string | null;
  name?: string | null; invoice_no?: string | null }): Promise<{ id: string; url: string } | { refused: string | null }> {
  const form: [string, string][] = [
    ['amount', Number(p.amount).toFixed(2)], ['currency', await agency('currency')], ['reference_number', p.ref],
    ['purpose', (p.invoice_no ? 'Invoice ' + p.invoice_no + ' · ' : '') + p.ref],
    ['allow_repeated_payments', 'false'], ['send_email', 'false'], ['send_sms', 'false'],
    ['expires_after', AFTER[p.hours] || '24 hours']
  ];
  for (const m of p.methods) form.push(['payment_methods[]', m]);
  if (p.email) form.push(['email', p.email]);
  if (p.name) form.push(['name', String(p.name).slice(0, 80)]);
  const r = await hitpay('POST', '/v1/payment-requests', form);
  const id = r.data && String(r.data.id || ''), url = r.data && String(r.data.url || '');
  if (r.status >= 200 && r.status < 300 && id && /^https:\/\//.test(url)) return { id, url };
  console.error('pos: HitPay refused a link', r.status, JSON.stringify(r.data || {}).slice(0, 300));
  return { refused: r.status === 422 ? refusedMethod(r.data, p.methods) : null };
}

/* The way to pay a 422 names (`payment_methods.{n}`, the n-th sent), when
   that is what HitPay refused: the business has not switched it on. */
export function refusedMethod(data: any, sent: string[]): string | null {
  const errs = data && data.errors && typeof data.errors === 'object' ? data.errors : {};
  for (const k of Object.keys(errs)) {
    const m = /^payment_methods\.(\d+)$/.exec(k);
    if (m && sent[Number(m[1])]) return sent[Number(m[1])];
  }
  return null;
}

/* Hex HMAC-SHA256 of the raw body under the salt, compared in constant
   time with the header HitPay sent. */
export async function signatureOk(raw: string, given: string): Promise<boolean> {
  const salt = secret('HITPAY_SALT');
  /* A refused signature names its reason in the function's log, never the
     header, the salt or the body: a wrong salt reads mismatch. */
  const no = (why: string) => { console.error('pay-hook: signature refused,', why); return false; };
  if (!salt) return no('salt not set');
  if (!given) return no('header missing');
  if (!/^[0-9a-f]{64}$/i.test(given)) return no('header not 64 hex characters');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const want = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = given.toLowerCase();
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0 || no('mismatch');
}

/* HitPay's own record of a request: completed, and its succeeded payment's
   amount, currency, method and fee as HitPay states them. */
export async function readBack(id: string): Promise<{ completed: boolean; amount: string; currency: string; payment_id: string;
  method: string; fee: string } | null> {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) return null;
  const r = await hitpay('GET', '/v1/payment-requests/' + encodeURIComponent(id));
  if (r.status !== 200 || !r.data) return null;
  const pays: any[] = Array.isArray(r.data.payments) ? r.data.payments : [];
  const ok = pays.find((p) => /^succeeded/.test(String(p && p.status || '')));
  return {
    completed: String(r.data.status || '') === 'completed' && Boolean(ok),
    amount: String((ok && ok.amount) || ''), currency: String((ok && ok.currency) || r.data.currency || ''),
    payment_id: String((ok && ok.id) || ''), method: String((ok && ok.payment_type) || ''),
    fee: ok && ok.fees != null && String(ok.fees) !== '' ? String(ok.fees) : ''
  };
}

// ---- Bukku ------------------------------------------------------------------
/* A paid invoice's payment recorded in Bukku as a draft against the
   invoice, deposited to the account Settings names: claimed once by the
   database, its result filed on the row (a failure offers Retry). */
export async function recordInBukku(svc: SupabaseClient, id: string): Promise<string> {
  const t = await svc.rpc('pos_bukku_take', { p_id: id });
  const d = (t.data || {}) as Record<string, any>;
  if (t.error || d.error) return String(d.error || 'failed');
  if (!secret('BUKKU_TOKEN') || !secret('BUKKU_SUBDOMAIN')) {
    await svc.rpc('pos_bukku_done', { p_id: id, p_ok: false, p_bukku: null, p_error: 'bukku-not-set-up' });
    return 'bukku-not-set-up';
  }
  const body = {
    contact_id: Number(d.contact_id), date: String(d.date), currency_code: await agency('currency'), exchange_rate: 1, amount: Number(d.amount),
    description: 'HitPay ' + String(d.ref), remarks: String(d.ref),
    link_items: [{ target_transaction_id: Number(d.invoice), apply_amount: Number(d.amount) }],
    deposit_items: [{ account_id: Number(d.account), amount: Number(d.amount), number: String(d.ref) }],
    status: 'draft'
  };
  let ok = false, bk: number | null = null, err = '';
  try {
    const base = (secret('BUKKU_API') || 'https://api.bukku.my').replace(/\/+$/, '');
    const res = await fetch(base + '/sales/payments', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + secret('BUKKU_TOKEN'), 'Company-Subdomain': secret('BUKKU_SUBDOMAIN').replace(/\.bukku\.my$/i, ''),
        'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
    });
    const out = await res.json().catch(() => null) as Record<string, any> | null;
    bk = Number(out && out.transaction && out.transaction.id) || null;
    ok = res.ok && Boolean(bk);
    if (!ok) {
      const errs = out && out.errors && typeof out.errors === 'object' ? Object.values(out.errors).flat().map(String).slice(0, 3).join(' ') : '';
      err = res.status === 401 || res.status === 403 ? 'bukku-token' : (errs || String((out && out.message) || res.status));
    }
  } catch (e) { err = 'bukku-unreachable'; console.error('pos: Bukku unreachable', String((e as Error).message || e)); }
  await svc.rpc('pos_bukku_done', { p_id: id, p_ok: ok, p_bukku: bk, p_error: ok ? null : err });
  return ok ? '' : err;
}

// ---- Email ------------------------------------------------------------------
/* A payment's link or receipt, its words the template's (`pos_mail`),
   sent from the finance sender and filed in Messages. `by` is the
   colleague who pressed Email, else none (the receipt goes by itself). */
/* A payment email built as it goes (PREVIEW BEFORE SEND, 2026-12-06): the
   words `pos_mail` fills and the one renderer; sendMail sends it, and
   pay-create's preview shows it before the press. */
export async function mailOf(svc: SupabaseClient, id: string, kind: 'link' | 'receipt', by: string, preview = false): Promise<{ m: Record<string, any>; html: string } | string> {
  const r = await svc.rpc('pos_mail', { p_id: id, p_kind: kind });
  const m = (r.data || {}) as Record<string, any>;
  if (r.error || m.error) return 'not-found';
  if (!m.to && !preview) return 'no-email';
  /* The receipt sent by itself is held by Automatic emails; one a colleague
     sends again is held by the caller's own switch, checked before. */
  if (kind === 'receipt' && !by && !m.auto) return 'auto-off';
  if (kind === 'link' && !m.url) return 'state';
  const { html } = await renderMail('pos', kind, { subject: String(m.subject), body: String(m.body), button: String(m.button || '') }, { url: String(m.url || '') });
  return { m, html };
}
export async function sendMail(svc: SupabaseClient, id: string, kind: 'link' | 'receipt', by: string): Promise<string> {
  const built = await mailOf(svc, id, kind, by);
  if (typeof built === 'string') return built;
  const { m, html } = built;
  const who = await sender('finance');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String(m.to)], reply_to: who.reply_to, subject: String(m.subject), html,
    text: String(m.body) + (kind === 'link' ? '\n\n' + String(m.url) : '')
  };
  const key = 'pos-' + kind + '-' + id + (kind === 'link' ? '-' + Date.now() : '');
  const { status, provider, error } = await resend(msg, key, secret('RESEND_API_KEY'));
  await fileSent({ kind: kind === 'link' ? 'pos_link' : 'pos_receipt', client: m.client || '', to: m.to, to_name: m.to_name || '',
    subject: m.subject, body: m.body, reference: m.ref, by, status, provider, error });
  if (kind === 'receipt') await svc.rpc('pos_receipt_done', { p_id: id, p_status: status });
  return status === 'sent' ? '' : status === 'unknown' ? 'not-confirmed' : 'not-sent';
}

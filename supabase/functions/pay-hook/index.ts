/*
 * pay-hook (PAYMENTS AT /POS, 2026-12-04): HitPay's webhook, registered in
 * HitPay › Developers › Webhooks for payment_request.completed at
 * https://{project}.supabase.co/functions/v1/pay-hook.
 *
 * A payment is marked paid only when all three hold:
 *   1. the Hitpay-Signature header is the hex HMAC-SHA256 of the raw body
 *      under HITPAY_SALT (compared in constant time);
 *   2. HitPay's own record of the request, fetched back with the API key,
 *      reads completed with a succeeded payment;
 *   3. that payment's amount and currency are the ones the database stored
 *      at creation (`pos_paid` refuses any other, the row reading Check
 *      payment).
 * `pos_paid` marks a link once: a second webhook changes nothing, and the
 * Bukku record and the receipt follow the first alone. The payer's return
 * page marks nothing.
 *
 * Verify JWT is off: HitPay sends no Supabase token. Every answer is 200
 * once the signature verifies, so HitPay does not retry what was handled;
 * 401 where it does not.
 */
import { service, signatureOk, readBack, recordInBukku, sendMail } from '../_shared/pos.ts';

const ok = (b: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok({ error: 'method' }, 405);
  const raw = await req.text();
  if (raw.length > 200000) return ok({ error: 'too-large' }, 413);
  if (!(await signatureOk(raw, req.headers.get('Hitpay-Signature') ?? ''))) return ok({ error: 'signature' }, 401);
  let body: Record<string, any> = {};
  try { body = JSON.parse(raw); } catch { return ok({ error: 'bad-request' }); }
  /* The request's id: the body is the payment request, or holds it. */
  const reqId = String(body.payment_request_id || (body.payment_request && body.payment_request.id) || body.id || '');
  if (!reqId) return ok({ ok: true, ignored: 'no-request' });
  const back = await readBack(reqId);
  if (!back) return ok({ error: 'not-read' }, 503);
  if (!back.completed) return ok({ ok: true, ignored: 'not-completed' });
  const svc = service();
  const p = await svc.rpc('pos_paid', { p: { hitpay_id: reqId, amount: back.amount, currency: back.currency,
    payment_id: back.payment_id, method: back.method, fee: back.fee } });
  if (p.error) { console.error('pay-hook: not filed', p.error.message); return ok({ error: 'not-filed' }, 503); }
  const d = (p.data || {}) as Record<string, any>;
  if (d.error) { console.error('pay-hook:', d.error, reqId); return ok({ ok: true, refused: d.error }); }
  if (d.again) return ok({ ok: true, again: true });
  if (d.bukku) {
    const err = await recordInBukku(svc, String(d.id));
    if (err) console.error('pay-hook: Bukku', err);
  }
  if (d.receipt) {
    const err = await sendMail(svc, String(d.id), 'receipt', '');
    if (err) console.error('pay-hook: receipt', err);
  }
  return ok({ ok: true });
});

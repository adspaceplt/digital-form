/*
 * push-send — delivers the queued notifications (`push_outbox`) to the
 * devices that follow them, and makes the sender's keys on its first run.
 *
 * The database wakes it after a write commits (`push_kick`, through pg_net,
 * once a transaction), carrying the wake secret kept in `app_secrets` as
 * `x-adspace-wake`; the function asks the database whether it is
 * (`wake_secret_ok`) and refuses any other caller before the queue is
 * touched (the third audit, item 17). It takes what is queued and sends it.
 * A call with nothing queued does nothing.
 *
 * Keys: the first run makes the VAPID pair and keeps it in `app_secrets`
 * (`push_set_keys`); only the public half ever leaves the database. The
 * function reads the database with the platform's own service role key, so
 * there is no secret to set.
 *
 * Deploy:  supabase functions deploy push-send
 * Turn OFF "Verify JWT": the database's wake carries no token.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { send, vapidKeys } from './webpush.js';
import { agencyProfile } from '../_shared/agency.ts';
import { secretKey } from '../_shared/keys.ts';

const TTL = 86400;          // a day: a phone off for longer gets nothing stale
const ROUNDS = 5;           // at most 5 × 50 messages a wake; the next wake takes the rest
const BUDGET = 90000;       // no message is started after 90 seconds: one left claimed and unsent is sent once by a later wake

/* The push services the database accepts (push_endpoint_ok). Checked again
   here so this function never posts anywhere else, whatever a row holds. */
const HOST_OK = /^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; lang: string };
type Msg = { id: string; message: Record<string, { title?: string; body?: string }>; url: string; tag: string | null; subs: Sub[] };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(),
    { auth: { persistSession: false } });
  const given = req.headers.get('x-adspace-wake') || '';
  const woken = given.length >= 32 ? await db.rpc('wake_secret_ok', { p_given: given }) : null;
  if (!woken || woken.error || woken.data !== true) return json({ error: 'denied' }, 401);

  let { data: keys, error } = await db.rpc('push_keys');
  if (error) return json({ error: 'push-not-set-up', reason: error.message });
  if (!keys?.public || !keys?.private) {
    const made = await vapidKeys();
    const r = await db.rpc('push_set_keys', { p_public: made.publicKey, p_private: made.privateJwk });
    if (r.error) return json({ error: 'push-keys', reason: r.error.message });
    keys = r.data;
  }
  const pair = { publicKey: keys.public as string, privateJwk: keys.private as string };
  /* The agency's name titles a notice that carries none, and its general
     mailbox is the sender's contact (VAPID subject): the profile's, read
     once a wake (_shared/agency.ts). */
  const ag = await agencyProfile();
  const SUBJECT = 'mailto:' + (ag.email || '');

  let sent = 0, failed = 0, messages = 0;
  const began = Date.now();
  rounds:
  for (let round = 0; round < ROUNDS; round++) {
    if (Date.now() - began > BUDGET) break;
    const { data: batch, error: e } = await db.rpc('push_claim', { p_limit: 50 });
    if (e) return json({ error: 'push-claim', reason: e.message, sent, failed });
    if (!Array.isArray(batch) || !batch.length) break;
    for (const m of batch as Msg[]) {
      /* Past the budget the rest of the batch stays claimed, unsent: a later
         wake takes it in five minutes, and nothing is sent twice. */
      if (Date.now() - began > BUDGET) break rounds;
      let ok = 0, bad = 0;
      const dead: string[] = [];
      await Promise.all((m.subs || []).map(async (s) => {
        let host = '';
        try { host = new URL(s.endpoint).hostname; } catch (_) { /* refused below */ }
        if (!s.endpoint.startsWith('https://') || !HOST_OK.test(host)) { bad++; dead.push(s.id); return; }
        const words = m.message?.[s.lang] || m.message?.en || {};
        try {
          const r = await send(s, { title: words.title || ag.trading_name || '', body: words.body || '', url: m.url, tag: m.tag },
            pair, SUBJECT, TTL);
          if (r.status >= 200 && r.status < 300) ok++;
          else {
            bad++;
            // The push service no longer knows the device: it unsubscribed,
            // or the browser's data was cleared.
            if (r.status === 404 || r.status === 410) dead.push(s.id);
          }
        } catch (_) { bad++; }
      }));
      /* Closed, asked once more where the first answer failed: a message
         left claimed is taken back in five minutes and every device told
         again (the review of 2026-11-25). */
      const close = () => db.rpc('push_done', { p_outbox: m.id, p_sent: ok, p_failed: bad, p_dead: dead })
        .then((r) => r.error ? r.error.message : '', (e) => String(e));
      let notClosed = await close();
      if (notClosed) notClosed = await close();
      if (notClosed) console.error('push-send: message not closed', m.id, notClosed);
      sent += ok; failed += bad; messages++;
    }
  }
  return json({ ok: true, messages, sent, failed });
});

/*
 * voice-start — a candidate's voice screening begins here (VOICE SCREENING,
 * release 1, 2026-11-29; 2026-11-29-voice-screening.sql, docs/VOICE-SETUP.md).
 *
 * Called from the candidate's own page (/careers/?k=, release 2) with their
 * page's key and their choice:
 *   - `voice` with `consent` (and `record` where the page showed consent
 *     version 4, the recording's: `voice-record` to the database): the
 *     database (`voice_start`, the service role's alone) checks the
 *     screening is open, the switch, the agent and the month's minutes (no
 *     overage), and opens the call; this function then mints ElevenLabs'
 *     signed link server-side (the key never reaches the browser) and
 *     answers it with the call's own token as a dynamic variable, nothing
 *     else. The agent takes no client override (docs/VOICE-SETUP.md §2):
 *     the set's words reach it through voice-tool's get_screening. A
 *     technical fault here, or the database's, answers `retry` with its
 *     reason (release 3): the candidate tries voice again, never written
 *     answers by itself (`voice_start_failed`); a page that showed the
 *     earlier consent reads `consent-changed` and loads again;
 *   - `decline`: the recording's consent declined (release 3); the
 *     screening waits for the candidate's consent until its Complete by;
 *   - `written` with `health`: the declaration alone, its time, never a
 *     detail (PDPA);
 *   - `no-mic`: the browser found no microphone: `retry` (release 3);
 *   - `begin`: the written answers' clock starts (once, `voice_written_minutes`)
 *     and the questions are answered;
 *   - `answer` with `answers` (release 2): the written answers, once, an
 *     answer a question (`voice_answer`, the service role's), `at_limit`
 *     when the page sends what was typed as the time ran out.
 * A call still open within its limit is one that dropped: `voice` again
 * counts the drop and opens a new call, the page reconnecting once; a
 * second drop asks the candidate to try again.
 * The answer holds what the call needs and nothing about the candidate:
 * never their name, email, CV or salary (tests/voicefn.js).
 *
 * Deploy:  supabase functions deploy voice-start (with ../_shared/cors.ts)
 * Secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the platform's);
 *          ELEVENLABS_API_KEY (unset: every call answers `retry`, voice off).
 * Verify JWT: OFF. The candidate has no account; their page's key is the
 * access, as `careers_read`.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';
import { moduleOff } from '../_shared/module.ts';
import { agencyProfile, fillAgencyAll } from '../_shared/agency.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

/* A call's token: 32 random bytes, base64url; kept hashed by the database. */
function token(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return 'vt_' + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signedUrl(agent: string): Promise<string | null> {
  const key = secret('ELEVENLABS_API_KEY');
  if (!key) { console.error('voice-start: ELEVENLABS_API_KEY is not set'); return null; }
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=' + encodeURIComponent(agent), {
      headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) { console.error('voice-start: signed link refused', r.status); return null; }
    const a = await r.json();
    const u = String(a && a.signed_url || '');
    return /^wss:\/\/[^\s"'<>]+$/.test(u) ? u : null;
  } catch (e) {
    console.error('voice-start: signed link failed', String((e as Error)?.name || e));
    return null;
  }
}

// deno-lint-ignore no-explicit-any
async function callerHeaders(req: Request, admin: any): Promise<Record<string, string>> {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  if (!/^[0-9A-Fa-f.:]{3,45}$/.test(ip)) return {};
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
  return data && data.value ? { 'x-adspace-ip': ip, 'x-adspace-relay': String(data.value) } : {};
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'bad-request' }, 405, origin);
  if (await moduleOff('hiring')) return json({ error: 'module-off' }, 200, origin);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const key = String(body.key || '');
  const choice = String(body.choice || '');
  if (!/^[a-z0-9]{8}$/.test(key) || !['voice', 'written', 'no-mic', 'answer', 'begin', 'decline'].includes(choice)) return json({ error: 'bad-request' }, 400, origin);

  /* The candidate's own address rides beside the relay secret, the only
     way request_ip() takes it, so a key that matches nothing is counted
     against the person who sent it, never this function's own address,
     which every candidate shares (KEY TRIES, 2026-12-10). */
  const admin = createClient(secret('SUPABASE_URL'), secret('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const db = createClient(secret('SUPABASE_URL'), secret('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false }, global: { headers: await callerHeaders(req, admin) }
  });
  if (choice === 'answer') {
    const answers = Array.isArray(body.answers) ? body.answers.slice(0, 10).map((x) => String(x ?? '').slice(0, 4000)) : null;
    if (!answers) return json({ error: 'bad-request' }, 400, origin);
    /* Sent at the time limit: what was typed, as it stands. */
    const a = await db.rpc('voice_answer', { p_key: key, p_answers: answers, p_at_limit: body.at_limit === true });
    if (a.error) { console.error('voice-start: voice_answer failed', a.error.code || ''); return json({ error: 'failed' }, 500, origin); }
    const ad = (a.data || {}) as Record<string, unknown>;
    return json(ad.error ? { error: ad.error, position: ad.position ?? null } : { ok: true }, 200, origin);
  }
  /* The written answers begun: their clock starts once, and the questions
     reach the page from then. */
  if (choice === 'begin') {
    const g = await db.rpc('voice_start', { p_key: key, p_choice: 'begin' });
    if (g.error) { console.error('voice-start: begin failed', g.error.code || ''); return json({ error: 'failed' }, 500, origin); }
    const gd = (g.data || {}) as Record<string, unknown>;
    if (gd.error) return json({ error: gd.error }, 200, origin);
    return json({ ok: true, mode: 'written', ends_at: gd.ends_at, questions: Array.isArray(gd.questions) ? fillAgencyAll(gd.questions, await agencyProfile()) : [] }, 200, origin);
  }
  const tok = choice === 'voice' ? token() : null;
  const r = await db.rpc('voice_start', {
    p_key: key, p_choice: choice === 'voice' && body.record === true ? 'voice-record' : choice,
    p_consent: body.consent === true, p_health: body.health === true, p_token: tok
  });
  const d = (r.data || {}) as Record<string, unknown>;
  if (r.error) { console.error('voice-start: voice_start failed', r.error.code || ''); return json({ error: 'failed' }, 500, origin); }
  if (d.error) return json({ error: d.error }, 200, origin);
  if (d.mode === 'declined') return json({ ok: true, mode: 'declined' }, 200, origin);
  if (d.mode === 'retry') return json({ ok: true, mode: 'retry', why: d.why || null }, 200, origin);
  if (d.mode !== 'voice') return json({ ok: true, mode: 'written', why: d.why || null }, 200, origin);

  const url = await signedUrl(String(d.agent || ''));
  if (!url) {
    await db.rpc('voice_start_failed', { p_screen: d.screen });
    return json({ ok: true, mode: 'retry', why: 'off' }, 200, origin);
  }
  /* The link and the call's token alone: the agent takes no client
     override, and reads the set's words through voice-tool. The page's
     two updates fall at wrap_s and close_s seconds left (2026-12-01). */
  return json({
    ok: true, mode: 'voice', signed_url: url, limit_s: d.limit_s, wrap_s: d.wrap_s ?? null, close_s: d.close_s ?? null,
    dynamic_variables: { screen_token: tok }
  }, 200, origin, { 'Cache-Control': 'no-store' });
});

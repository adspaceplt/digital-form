/*
 * voice-hook — ElevenLabs' post-call webhook (VOICE SCREENING, release 1,
 * 2026-11-29; docs/VOICE-SETUP.md §4).
 *
 * The body is read raw and its `ElevenLabs-Signature` (`t=<unix
 * seconds>,v0=<hex HMAC SHA-256 of "t.body">`, keyed by the webhook's
 * secret) checked before anything in it is believed; a missing, wrong or
 * stale signature (over 30 minutes) is refused. Then:
 *   - `post_call_transcription`: the transcript, the summary and the
 *     English assessment (the agent's data collection: fluency, clarity,
 *     grammar, comprehension, english_comment) filed by `voice_hook` (the
 *     service role's alone) against the call's token
 *     (`conversation_initiation_client_data.dynamic_variables.screen_token`);
 *   - `call_initiation_failure`: filed as a drop;
 *   - anything else (audio is never asked for) is answered 200 and read no
 *     further.
 * Idempotent by the conversation id (`voice_calls`): ElevenLabs retries a
 * delivery not answered 200, and a second is answered `same`.
 *
 * Deploy:  supabase functions deploy voice-hook
 * Secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (the platform's);
 *          ELEVENLABS_WEBHOOK_SECRET (unset: every delivery is refused).
 * Verify JWT: OFF. ElevenLabs calls with no session.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
function text(body: string, status: number) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
const TOLERANCE_S = 30 * 60;

async function signed(raw: Uint8Array, header: string | null): Promise<boolean> {
  const key = secret('ELEVENLABS_WEBHOOK_SECRET');
  if (!key || !header) return false;
  const parts: Record<string, string> = {};
  for (const p of header.split(',')) { const i = p.indexOf('='); if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }
  const t = parts.t || '', given = (parts.v0 || '').toLowerCase();
  if (!/^\d{9,12}$/.test(t) || !/^[0-9a-f]{64}$/.test(given)) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const pre = new TextEncoder().encode(t + '.');
  const msg = new Uint8Array(pre.length + raw.length);
  msg.set(pre, 0); msg.set(raw, pre.length);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
  const want = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('');
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return text('Method not allowed', 405);
  const raw = new Uint8Array(await req.arrayBuffer());
  if (!secret('ELEVENLABS_WEBHOOK_SECRET')) { console.error('voice-hook: ELEVENLABS_WEBHOOK_SECRET is not set; refusing'); return text('Forbidden', 403); }
  if (!(await signed(raw, req.headers.get('ElevenLabs-Signature')))) return text('Forbidden', 403);
  let body: Record<string, any> = {};
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return text('ok', 200); }
  const kind = body.type === 'post_call_transcription' ? 'transcription' : body.type === 'call_initiation_failure' ? 'failure' : '';
  const data = (body.data && typeof body.data === 'object') ? body.data : {};
  const conv = String(data.conversation_id || '');
  if (!kind || !conv) return text('ok', 200);
  const tok = data.conversation_initiation_client_data?.dynamic_variables?.screen_token;
  /* What the database reads, and nothing else: no audio, no metadata
     beyond the call's length. */
  const keep = {
    metadata: { call_duration_secs: Number(data.metadata?.call_duration_secs) || 0 },
    transcript: Array.isArray(data.transcript)
      ? data.transcript.map((x: Record<string, unknown>) => ({ role: x?.role === 'agent' ? 'agent' : 'user', message: String(x?.message ?? '') }))
      : [],
    analysis: {
      transcript_summary: String(data.analysis?.transcript_summary ?? ''),
      data_collection_results: data.analysis?.data_collection_results && typeof data.analysis.data_collection_results === 'object'
        ? data.analysis.data_collection_results : {}
    }
  };
  const db = createClient(secret('SUPABASE_URL'), secret('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const r = await db.rpc('voice_hook', { p_token: typeof tok === 'string' ? tok : null, p_conv: conv.slice(0, 120), p_kind: kind, p_data: keep });
  /* A failure to file is answered 500, so ElevenLabs delivers it again. */
  if (r.error) { console.error('voice-hook: voice_hook failed', r.error.code || ''); return text('failed', 500); }
  return text('ok', 200);
});

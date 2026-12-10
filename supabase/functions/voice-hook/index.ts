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
 *   - anything else (the audio delivery is never asked for: the recording
 *     is read below, through the API) is answered 200 and read no further.
 * Idempotent by the conversation id (`voice_calls`): ElevenLabs retries a
 * delivery not answered 200, and a second is answered `same`.
 *
 * Then, on every delivery, first or repeated (release 3, the user's
 * decisions of 29 Nov): `voice_call_after` answers whether the call's
 * audio is kept (the candidate consented to the recording, consent version
 * 4, and the call filed a result) and under which key, the database's
 * alone (`private/voice/{screen id}.mp3`), and whether the provider's copy
 * is still to be deleted. The audio is read from ElevenLabs' API, put in
 * the private bucket with the upload key (`voice_audio_filed`), and then
 * the conversation is deleted at ElevenLabs (`voice_purged`), every call's,
 * recorded or not. A step that fails is answered 500, so ElevenLabs
 * delivers again and the step is tried again; the audio is never read
 * twice once stored. HR alone plays it (sign-download, `voice_recording_key`).
 *
 * Deploy:  supabase functions deploy voice-hook
 * Secrets: SUPABASE_URL and the secret key (`_shared/keys.ts`) (the platform's);
 *          ELEVENLABS_WEBHOOK_SECRET (unset: every delivery is refused);
 *          ELEVENLABS_API_KEY (the audio read and the delete; unset, both
 *          wait and the result is filed alone);
 *          AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, S3_BUCKET, S3_REGION
 *          (sign-upload's: PutObject on private/*).
 * Verify JWT: OFF. ElevenLabs calls with no session.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { secretKey } from '../_shared/keys.ts';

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

const API = 'https://api.elevenlabs.io/v1/convai/conversations/';
const KEY = /^private\/voice\/[0-9a-f-]{36}\.mp3$/;

/* A request held only until its answer begins (15 seconds; 20 for S3);
   the body then reads at its own pace. A call cut off answers null. */
async function held(url: string, init: RequestInit, ms: number, aws?: AwsClient): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return aws ? await aws.fetch(url, { ...init, signal: ctl.signal }) : await fetch(url, { ...init, signal: ctl.signal });
  } catch (e) {
    console.error('voice-hook: no answer', String((e as Error)?.name || e));
    return null;
  } finally {
    clearTimeout(t);
  }
}

/* The call's audio from ElevenLabs: its bytes, 'none' (no audio kept for
   it: asked twice, five seconds apart, as it may still be written), or
   'retry'. */
async function audioOf(conv: string, key: string): Promise<Uint8Array | 'none' | 'retry'> {
  for (let i = 0; i < 2; i++) {
    const r = await held(API + encodeURIComponent(conv) + '/audio', { headers: { 'xi-api-key': key } }, 15000);
    if (!r) return 'retry';
    if (r.ok) {
      try { const b = new Uint8Array(await r.arrayBuffer()); return b.length ? b : 'none'; } catch { return 'retry'; }
    }
    if (r.status !== 404) { console.error('voice-hook: audio refused', r.status); return 'retry'; }
    if (i === 0) await new Promise((ok) => setTimeout(ok, 5000));
  }
  return 'none';
}

/* The audio into the private bucket, under the database's key alone. */
async function store(objectKey: string, bytes: Uint8Array): Promise<boolean> {
  if (!KEY.test(objectKey)) return false;
  const bucket = secret('S3_BUCKET'), region = secret('S3_REGION');
  if (!bucket || !region || !secret('AWS_ACCESS_KEY_ID')) { console.error('voice-hook: S3 is not set up'); return false; }
  const aws = new AwsClient({ accessKeyId: secret('AWS_ACCESS_KEY_ID'), secretAccessKey: secret('AWS_SECRET_ACCESS_KEY'), region, service: 's3' });
  const r = await held(`https://${bucket}.s3.${region}.amazonaws.com/${objectKey}`,
    { method: 'PUT', body: bytes, headers: { 'Content-Type': 'audio/mpeg' } }, 20000, aws);
  if (!r || !r.ok) { console.error('voice-hook: S3 refused the recording', r ? r.status : 'timeout'); return false; }
  return true;
}

/* The provider's copy deleted: done, or gone already. */
async function purge(conv: string, key: string): Promise<boolean> {
  const r = await held(API + encodeURIComponent(conv), { method: 'DELETE', headers: { 'xi-api-key': key } }, 15000);
  if (r && (r.ok || r.status === 404)) return true;
  console.error('voice-hook: delete refused', r ? r.status : 'timeout');
  return false;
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
  const db = createClient(secret('SUPABASE_URL'), secretKey(), { auth: { persistSession: false } });
  const r = await db.rpc('voice_hook', { p_token: typeof tok === 'string' ? tok : null, p_conv: conv.slice(0, 120), p_kind: kind, p_data: keep });
  /* A failure to file is answered 500, so ElevenLabs delivers it again. */
  if (r.error) { console.error('voice-hook: voice_hook failed', r.error.code || ''); return text('failed', 500); }

  /* The recording and the provider's copy (release 3). */
  const after = await db.rpc('voice_call_after', { p_conv: conv.slice(0, 120) });
  if (after.error || !after.data) { console.error('voice-hook: voice_call_after failed', after.error?.code || ''); return text('failed', 500); }
  const a = after.data as { record?: boolean; purge?: boolean; key?: string };
  const api = secret('ELEVENLABS_API_KEY');
  if (!api) { if (a.record || a.purge) console.error('voice-hook: ELEVENLABS_API_KEY is not set; the recording and the delete wait'); return text('ok', 200); }
  if (a.record) {
    const got = await audioOf(conv, api);
    if (got === 'retry') return text('failed', 500);
    if (got === 'none') await db.rpc('voice_audio_filed', { p_conv: conv.slice(0, 120), p_state: 'none' });
    else {
      if (!(await store(String(a.key || ''), got))) return text('failed', 500);
      const f = await db.rpc('voice_audio_filed', { p_conv: conv.slice(0, 120), p_state: 'stored' });
      if (f.error) { console.error('voice-hook: voice_audio_filed failed', f.error.code || ''); return text('failed', 500); }
    }
  }
  if (a.purge) {
    if (!(await purge(conv, api))) return text('failed', 500);
    await db.rpc('voice_purged', { p_conv: conv.slice(0, 120) });
  }
  return text('ok', 200);
});

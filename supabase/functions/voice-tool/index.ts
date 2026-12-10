/*
 * voice-tool — the tools the screening agent calls during a call
 * (VOICE SCREENING, release 1, 2026-11-29; docs/VOICE-SETUP.md §2).
 *
 *   get_screening  answers the warm-up first (its steps, its reassurance
 *                  words and its minutes, 2026-12-01: one for every set),
 *                  then the set's opening line, the interviewer's
 *                  instructions, the tone, the number of questions and the
 *                  answering time limit: the agent takes no client
 *                  override, so the role's words reach it here, server-side;
 *   next_question  answers the next question of the set in turn, its
 *                  follow-up and its good-answer guidance, or done; from
 *                  Wrap up at seconds before the call's limit, done with
 *                  `wrap` (2026-12-01: no further question, then close);
 *   record_answer  keeps the agent's short note of the answer and its
 *                  rating from 1 to 5 against the guidance.
 *
 * Each call carries the call's own token (`screen_token`, the dynamic
 * variable voice-start handed the browser) and the tool's secret header;
 * both are checked, the token by the database (`voice_tool`, the service
 * role's alone, kept hashed and open only while the call is). The answer
 * holds the set's and the warm-up's words alone, the title of the role
 * applied for the one candidate fact (the warm-up's {position}): never the
 * candidate's name, email, CV or salary (tests/voicefn.js). A refusal reads as the agent's cue to end the
 * call politely, never the database's words.
 *
 * Deploy:  supabase functions deploy voice-tool
 * Secrets: SUPABASE_URL and the secret key (`_shared/keys.ts`) (the platform's);
 *          ELEVENLABS_TOOL_SECRET (the value of the tools' `x-voice-secret`
 *          header; unset, every call is refused).
 * Verify JWT: OFF. ElevenLabs calls with no session.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { moduleOff } from '../_shared/module.ts';
import { agencyProfile, fillAgencyAll } from '../_shared/agency.ts';
import { secretKey } from '../_shared/keys.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
/* Compared in constant time, so the answer's timing says nothing. */
function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return answer({ error: 'bad-request' }, 405);
  const want = secret('ELEVENLABS_TOOL_SECRET');
  if (!want) { console.error('voice-tool: ELEVENLABS_TOOL_SECRET is not set; refusing'); return answer({ error: 'not-open' }, 403); }
  if (!same(String(req.headers.get('x-voice-secret') || '').trim(), want)) return answer({ error: 'not-open' }, 403);
  /* Hiring switched off ends a call in progress, as a screening closed does. */
  if (await moduleOff('hiring')) return answer({ error: 'module-off', end_call: true });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return answer({ error: 'bad-request' }, 400); }
  const action = String(body.action || new URL(req.url).searchParams.get('action') || '');
  if (!['get_screening', 'next_question', 'record_answer'].includes(action)) return answer({ error: 'bad-action' }, 400);
  const args: Record<string, unknown> = {};
  if (action === 'record_answer') {
    args.position = Number(body.position);
    args.note = String(body.note || '').slice(0, 4000);
    if (body.rating !== undefined && body.rating !== null && body.rating !== '') args.rating = Number(body.rating);
  }
  const db = createClient(secret('SUPABASE_URL'), secretKey(), { auth: { persistSession: false } });
  const r = await db.rpc('voice_tool', { p_token: String(body.screen_token || ''), p_action: action, p_args: args });
  if (r.error) { console.error('voice-tool: voice_tool failed', r.error.code || ''); return answer({ error: 'failed' }, 500); }
  /* The set's words keep the agency's fields; the agent reads them filled. */
  const d = fillAgencyAll(r.data || {}, await agencyProfile()) as Record<string, unknown>;
  if (d.error) return answer({ error: d.error, end_call: d.error === 'not-open' });
  /* The set's words, and nothing but what the agent asks with. */
  if (action === 'get_screening') {
    /* The warm-up first (2026-12-01): the agent completes it before the
       first question; its minutes are its own, beside the answering time. */
    const w = (d.warmup || null) as Record<string, unknown> | null;
    return answer({
      warmup: w ? { steps: w.steps, words: w.words, minutes: w.minutes } : null,
      opening: d.opening, instructions: d.rules, tone: d.tone || null, questions: d.of, limit_minutes: d.limit_minutes,
    });
  }
  if (action === 'next_question') {
    /* From Wrap up at seconds before the call's limit: done, with `wrap`;
       the agent asks nothing more and closes (2026-12-01). */
    return answer(d.done ? (d.wrap ? { done: true, wrap: true, of: d.of } : { done: true, of: d.of })
      : { done: false, position: d.position, of: d.of, question: d.question, follow_up: d.follow_up || null, guidance: d.guidance || null });
  }
  return answer({ ok: true, position: d.position, of: d.of });
});

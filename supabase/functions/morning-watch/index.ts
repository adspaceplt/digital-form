/*
 * morning-watch — the suggestions on the Dashboard's Needs you today card
 * (MORNING WATCH, 2026-12-01; 2026-12-01-morning-watch.sql).
 *
 * What needs a colleague is found by the database as plain data
 * (`morning_watch_detect`), never here. This function asks Claude for one
 * suggested next action an item, chosen from the acts the item allows (Open,
 * Move to the next step, Request an extension, Mark the follow-up done, a
 * message drafted for the colleague to copy), and keeps the answer on the
 * row. Nothing is sent or saved for the colleague: each act is the
 * Assistant's own card (js/agent.js) or a copy, confirmed by them.
 *
 *   POST { action: 'drain' }    the database's morning wake alone
 *                               (`x-adspace-wake`, `wake_secret_ok`; anyone
 *                               else 401): every row detected today, ten
 *                               at a time
 *   POST { action: 'refresh' }  a colleague's Refresh (their session):
 *                               `morning_watch_refresh` as them (its
 *                               limit, their switches), then their row
 *
 * Each row is claimed by `morning_watch_claim` (service role), which counts
 * an Assistant question and renders the prompt (`ai.morning-watch.system`,
 * the template store) as its colleague; the answer goes back through
 * `morning_watch_done`. What Claude is sent: each item's kind, the record's
 * and the client's names, why it needs the colleague and its days; an email
 * address or a number in them is masked. No contact, amount or address.
 *
 * Secrets: ANTHROPIC_API_KEY, WATCH_MODEL (else AGENT_MODEL), plus the
 * platform's SUPABASE_URL, the publishable key (`_shared/keys.ts`) and the secret key (`_shared/keys.ts`).
 * Deploy with Verify JWT off, as every console function.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { cors, json } from '../_shared/cors.ts';
import { callerPlace } from '../_shared/caller.ts';
import { publicKey, secretKey } from '../_shared/keys.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
const text = (v: unknown, n: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const scrub = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
  .replace(/(\+?\d[\d\s-]{7,}\d)/g, '[number]');

/* The acts each kind of item allows; any other answer is Open. */
const ACTS: Record<string, string[]> = {
  task_late: ['open', 'move', 'extension'],
  task_today: ['open', 'move'],
  next_action: ['open', 'done', 'message'],
  lead_followup: ['open', 'message'],
  client_quiet: ['open', 'message'],
  set_waiting: ['open', 'message'],
  invoice_overdue: ['open', 'message'],
  report_late: ['open']
};
const ALL_ACTS = ['open', 'move', 'extension', 'done', 'message'];
const REASONS = ['client_request', 'scope_change', 'capacity', 'pending_assets', 'pending_confirmation', 'correction'];
const optEnum = (list: string[]) => ({ anyOf: [{ type: 'string', enum: list }, { type: 'null' }] });
const optText = { anyOf: [{ type: 'string' }, { type: 'null' }] };

// deno-lint-ignore no-explicit-any
type Row = { id: string; press: string; prompt: string; version: number; today: string; colleague: string; items: any[]; error?: string };

function toolFor(keys: string[]) {
  return {
    name: 'submit_suggestions', strict: true,
    description: 'Submit one suggested next action for each item.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['items'],
      properties: { items: { type: 'array', items: {
        type: 'object', additionalProperties: false,
        required: ['key', 'act', 'say', 'due_date', 'reason', 'message'],
        properties: {
          key: { type: 'string', enum: keys },
          act: { type: 'string', enum: ALL_ACTS },
          say: { type: 'string', description: 'The suggested next action, one short sentence.' },
          due_date: { ...optText, description: 'For extension: the new due date, YYYY-MM-DD.' },
          reason: { ...optEnum(REASONS), description: 'For extension: why.' },
          message: { ...optText, description: 'For message: the words the colleague may send, never sent here.' }
        } } } }
    }
  };
}

/* Claude's answer held to each item: its act one the item allows, an
   extension a valid later day with a reason, a message words alone. */
// deno-lint-ignore no-explicit-any
function tidy(answer: any, row: Row): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const byKey: Record<string, { kind: string }> = {};
  row.items.forEach((i) => { byKey[String(i.key)] = i; });
  const latest = new Date(Date.parse(row.today + 'T00:00:00Z') + 60 * 864e5).toISOString().slice(0, 10);
  for (const a of (answer && Array.isArray(answer.items) ? answer.items : [])) {
    const key = text(a && a.key, 200), it = byKey[key];
    if (!it || out[key]) continue;
    let act = text(a.act, 20);
    if ((ACTS[it.kind] || ['open']).indexOf(act) < 0) act = 'open';
    const say = text(a.say, 200);
    const d: Record<string, string> = { act, say };
    if (act === 'extension') {
      const due = text(a.due_date, 10), why = text(a.reason, 40);
      if (/^\d{4}-\d{2}-\d{2}$/.test(due) && due >= row.today && due <= latest && REASONS.indexOf(why) >= 0) { d.due = due; d.reason = why; }
      else d.act = 'open';
    }
    if (act === 'message') {
      const m = text(a.message, 700);
      if (m) d.message = m; else d.act = 'open';
    }
    if (d.say || d.act !== 'open') out[key] = d;
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function draft(svc: any, row: Row): Promise<{ ok: boolean; error?: string }> {
  const model = secret('WATCH_MODEL') || secret('AGENT_MODEL');
  const close = (ok: boolean, drafts: unknown, i = 0, o = 0, m = '') =>
    svc.rpc('morning_watch_done', { p_id: row.id, p_press: row.press, p_ok: ok, p_drafts: drafts, p_in: i, p_out: o, p_model: m || model });
  if (!secret('ANTHROPIC_API_KEY') || !model) { await close(false, null); return { ok: false, error: 'ai-not-set-up' }; }
  const items = row.items.map((i) => ({
    key: i.key, kind: i.kind, record: scrub(text(i.title, 160)), client: i.client ? scrub(text(i.client, 160)) : null,
    days: typeof i.days === 'number' ? i.days : null, due: i.due || null, stage: i.stage || null,
    posts: i.posts ?? undefined, decided: i.decided ?? undefined, acts: ACTS[i.kind] || ['open']
  }));
  const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY'), maxRetries: 1 });
  try {
    const res = await client.messages.create({
      model, max_tokens: 4000,
      system: [{ type: 'text', text: row.prompt, cache_control: { type: 'ephemeral' } }],
      tools: [toolFor(items.map((i) => String(i.key)))], tool_choice: { type: 'auto' },
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: 'Today is ' + row.today + '. The colleague is ' + (text(row.colleague, 60) || 'a colleague') +
        '. What needs them today follows as JSON.\n\n' + JSON.stringify(items) }]
    } as unknown as Anthropic.MessageCreateParamsNonStreaming, { timeout: 90000 });
    // deno-lint-ignore no-explicit-any
    const u: any = res.usage || {};
    const tin = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    // deno-lint-ignore no-explicit-any
    const use = (res.content as any[]).find((b) => b.type === 'tool_use' && b.name === 'submit_suggestions');
    const drafts = tidy(use && use.input, row);
    const ok = Object.keys(drafts).length > 0;
    await close(ok, drafts, tin, u.output_tokens || 0, res.model || model);
    return ok ? { ok } : { ok, error: 'ai-incomplete' };
  } catch (e) {
    const err = e as { status?: number; message?: string };
    console.error('morning-watch: Claude API refused', err.status, err.message || '');
    await close(false, null);
    return { ok: false, error: err.status === 429 || err.status === 529 ? 'ai-busy' : 'ai-failed' };
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);
  const body = await req.json().catch(() => ({}));
  const svc = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());

  if (body && body.action === 'drain') {
    const ok = await svc.rpc('wake_secret_ok', { p_given: req.headers.get('x-adspace-wake') || '' });
    if (ok.error || ok.data !== true) return json({ error: 'denied' }, 401, origin);
    let done = 0;
    for (let round = 0; round < 20; round++) {
      const c = await svc.rpc('morning_watch_claim', { p_id: null });
      const rows = (c.error ? [] : c.data || []) as Row[];
      if (!rows.length) break;
      const run = rows.filter((r) => !r.error);
      await Promise.all(run.map((r) => draft(svc, r)));
      done += run.length;
    }
    return json({ ok: true, drafted: done }, 200, origin);
  }

  if (body && body.action === 'refresh') {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(),
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
    const r = await db.rpc('morning_watch_refresh');
    if (r.error) return json({ error: 'needs-update' }, 200, origin);
    const got = (r.data || {}) as Record<string, unknown>;
    if (got.error) return json(got, 200, origin);
    let said: { ok: boolean; error?: string } = { ok: true };
    if (Number(got.items) > 0) {
      const c = await svc.rpc('morning_watch_claim', { p_id: got.id });
      const row = (c.error ? [] : c.data || [])[0] as Row | undefined;
      if (row && row.error) said = { ok: false, error: row.error };
      else if (row) said = await draft(svc, row);
    }
    const read = await db.rpc('morning_watch_read');
    return json({ ...(read.data || {}), left: got.left, ai: said.ok ? undefined : said.error }, 200, origin);
  }
  return json({ error: 'bad-request' }, 400, origin);
});

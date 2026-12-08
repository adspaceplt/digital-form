/*
 * portal-agent — the console's Assistant (2026-11-13; the user: "ok approve,
 * all colleagues, build all phases").
 *
 * A colleague asks in words from the Ask panel (js/agent.js). The page holds
 * the conversation and posts it whole each time; this function asks Claude
 * with a fixed set of tools and hands back Claude's answer. It runs no tool
 * itself: every tool Claude asks for is run by the page through the
 * colleague's own sign-in (the same reads the screens make, under the same
 * policies), and a tool that would change something only proposes it; the
 * page shows it as a card and nothing is written until the colleague's
 * Confirm, through the function the screen uses.
 *
 * Every question is counted by the database before Claude is asked
 * (`ai_agent_claim`, any active colleague); each later step of the same
 * question names its press (`ai_agent_turn`: the caller's own, under half
 * an hour, twelve steps at most); each step's tokens are added
 * (`ai_agent_tokens`) and the question marked done or failed
 * (`ai_draft_done`).
 *
 * What Claude reads is what the colleague may read. A client's name and its
 * work go to Claude (the user approved it for the assistant, 2026-11-13); a
 * contact's email or number never does: the page's tools leave them out,
 * and an email or number typed into a question is masked here.
 *
 * Secrets: ANTHROPIC_API_KEY, AGENT_MODEL (unset, claude-opus-5-5), plus
 * the platform's SUPABASE_URL and SUPABASE_ANON_KEY. Deploy with Verify JWT
 * off, as every console function.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { cors, json } from '../_shared/cors.ts';
import { prompts, promptRefusal } from '../_shared/prompts.ts';

/* The answer once ready, the connection held open by a space every few
   seconds meanwhile (JSON allows leading whitespace). */
function held(work: Promise<unknown>, origin: string | null) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(ctl) {
      const tick = setInterval(() => { try { ctl.enqueue(enc.encode(' ')); } catch { /* closed */ } }, 8000);
      work.then((b) => b, (e) => { console.error('portal-agent: failed', String((e as Error)?.message || e)); return { error: 'ai-failed' }; })
        .then((b) => { clearInterval(tick); ctl.enqueue(enc.encode(JSON.stringify(b))); ctl.close(); });
    }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
}
/* The answer as it is written (R4, 2026-11-30), asked with stream: true:
   one JSON line an event, {"t":"start"} first, {"t":"text","d":…} as words
   arrive, {"t":"tool","name":…} as a read is asked for, and {"t":"end",…}
   last, holding what held() would have sent. A blank line every few seconds
   keeps the connection open. The page's Stop cancels the stream, which
   stops the request to Claude. */
// deno-lint-ignore no-explicit-any
function streamed(run: (emit: (ev: Record<string, unknown>) => void) => Promise<any>, ctl: AbortController, origin: string | null) {
  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    start(c) {
      const put = (ev: unknown) => { if (open) { try { c.enqueue(enc.encode(JSON.stringify(ev) + '\n')); } catch { open = false; } } };
      const tick = setInterval(() => { if (open) { try { c.enqueue(enc.encode('\n')); } catch { open = false; } } }, 8000);
      put({ t: 'start' });
      run((ev) => put(ev)).then((b) => b, (e) => { console.error('portal-agent: failed', String((e as Error)?.message || e)); return { error: 'ai-failed' }; })
        .then((b) => { clearInterval(tick); put(Object.assign({ t: 'end' }, b)); if (open) { open = false; try { c.close(); } catch { /* gone */ } } });
    },
    cancel() { open = false; ctl.abort(); }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', ...cors(origin) } });
}
function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
/* An email or a phone number in a question or a tool's answer: a number is
   nine digits or more, or a Singapore number's 4 and 4. A date, a time, a
   moment and a record's id are set aside first and put back as they were
   (review 2026-11-24: "30-11-2026 10am" and "2026-11-30 14:00" read as
   [number], and every id in a tool's answer would have). */
const KEEP = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b\d{1,2}(?::\d{2})+\s?(?:[ap]\.?m\.?)?|\b\d{1,2}\s?[ap]\.?m\b/gi;
const scrub = (s: string) => {
  const kept: string[] = [];
  return s
    .replace(KEEP, (m) => { kept.push(m); return '⟦' + (kept.length - 1) + '⟧'; })
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\+?\d(?:[\s-]?\d){8,14}/g, '[number]')
    .replace(/\b[3689]\d{3}[\s-]?\d{4}\b/g, '[number]')
    .replace(/⟦(\d+)⟧/g, (m, i) => kept[Number(i)] ?? m);
};

/* ---- What Claude is told ------------------------------------------------- */
const SYSTEM = 'ai.portal-agent.system';
/* The prompt in force, kept for five minutes in this instance so a
   question's later steps do not read the store again; a new version
   published reaches every question within that time. Only a caller the
   database counts (ai_agent_claim, ai_agent_turn) is ever answered. */
const PROMPT_TTL = 5 * 60 * 1000;
let promptHeld: { text: string; version: number; at: number } | null = null;

/* ---- The tools: the page runs every one ----------------------------------- */
const str = { type: 'string' };
const opt = { type: ['string', 'null'] };
const day = { type: 'string', description: 'A date as YYYY-MM-DD, in the agency\'s time zone.' };
const optDay = { type: ['string', 'null'], description: 'A date as YYYY-MM-DD, in the agency\'s time zone, or null.' };
// A nullable choice: strict tools refuse an enum on a type list, so it is one of the words or null.
function optEnum(values: string[]) { return { anyOf: [{ type: 'string', enum: values }, { type: 'null' }] }; }
/* Strict is kept to the changes drawn as a card: Claude's API takes 20 strict
   tools a request and 16 nullable fields across them (2026-11-13). The reads,
   and propose_schedule (13 nullable fields), go unenforced: the page checks
   their input itself. tests/agent.js counts both limits. */
const LOOSE = new Set(['find_clients', 'client_summary', 'list_tasks', 'waiting_on_me', 'list_reports',
  'find_colleagues', 'client_months', 'list_sets', 'list_campaigns', 'find_contacts', 'propose_schedule',
  // Every other section (2026-11-19): reads alone, never strict.
  'overdue_invoices', 'client_billing', 'list_quotations', 'creator_payments', 'find_creators', 'creator_bookings',
  'find_suppliers', 'dashboard_figures', 'find_documents', 'list_scripts', 'find_links', 'activity_record',
  'message_log', 'handbook', 'search_portal',
  // One read for a question asked whole (R2, 2026-11-30).
  'list_clients', 'client_overview', 'sets_waiting', 'follow_ups', 'my_day', 'task_detail', 'team_workload',
  /* Release 3's changes (2026-11-30): the strict tools already hold 15 of
     the 16 nullable fields, so these seven are checked on the page, as
     propose_schedule is. */
  'propose_decide_extension', 'propose_next_stage', 'propose_edit_task', 'propose_take_task', 'propose_tick_item',
  'propose_followup_done', 'propose_meeting_not_needed']);
function tool(name: string, description: string, props: Record<string, unknown>) {
  return { name, description, ...(LOOSE.has(name) ? {} : { strict: true }),
    input_schema: { type: 'object', additionalProperties: false, required: Object.keys(props), properties: props } };
}
const TOOLS = [
  tool('find_clients', 'Find clients and leads by name or Client ID. Returns each with its stage, Person in charge and Sales by.',
    { query: str }),
  tool('client_summary', 'One client: its stage and since when, Person in charge, Sales by, industry, market, next action, open tasks, the last calls and visits, and reports this quarter.',
    { client_id: str }),
  tool('list_tasks', 'Tasks in My Work. To find a task by what it is about (its title, code, number, description or brief), give query: it searches every task the colleague may see, open, finished or cancelled, whatever whose and show say, every word matching. Without query: whose is me, everyone (needs the whole team view) or person (with person_id); show is open, past_due (open with a due date passed), due_this_week or done_this_month.',
    { query: opt, whose: { type: 'string', enum: ['me', 'everyone', 'person'] }, person_id: opt, client_id: opt,
      show: { type: 'string', enum: ['open', 'past_due', 'due_this_week', 'done_this_month'] } }),
  tool('waiting_on_me', 'What waits on this colleague\'s decision: extension requests asked of them, reports they review.', {}),
  tool('list_reports', 'Reports, newest month first. status any, draft, review, confirmed or published; period a month as YYYY-MM or null.',
    { client_id: opt, status: { type: 'string', enum: ['any', 'draft', 'review', 'confirmed', 'published'] }, period: opt }),
  tool('find_colleagues', 'Colleagues who take tasks, by name or Employee ID. Use it to fill an owner.', { query: str }),
  tool('propose_add_task', 'Propose an everyday task (not a content post). The colleague confirms it on a card. client_id null for internal work; owner_id null for the colleague asking.',
    { title: str, client_id: opt, owner_id: opt, due_date: day,
      priority: { type: 'string', enum: ['normal', 'medium', 'high', 'urgent'] }, description: opt }),
  tool('propose_reassign_task', 'Propose giving a task to another colleague.', { task_id: str, owner_id: str }),
  tool('propose_due_date', 'Propose moving a task\'s Due date. Where the colleague may not move it, it is asked of the person who set it.',
    { task_id: str, due_date: day,
      reason: { type: 'string', enum: ['client_request', 'scope_change', 'capacity', 'pending_assets', 'pending_confirmation', 'correction'] },
      note: opt }),
  tool('propose_log_call', 'Propose logging a call, visit, meeting, WhatsApp, email or note with a client.',
    { client_id: str, kind: { type: 'string', enum: ['call', 'visit', 'meeting', 'whatsapp', 'email', 'note'] },
      happened_on: day, with: opt, summary: str, next_action: opt, next_on: optDay }),
  tool('propose_remark', 'Propose adding a remark to a task.', { task_id: str, text: str }),
  tool('propose_mark_sent', 'Propose marking a published report as sent to the client on a day.', { report_id: str, sent_on: day }),
  tool('client_months', 'A client\'s content months in My Work, newest first: each month as YYYY-MM, whether it is open, and its meeting.', { client_id: str }),
  tool('list_sets', 'A client\'s content sets in Content Review, newest first: Draft or Published, and how many posts are approved, have changes requested or are not decided.', { client_id: str }),
  tool('list_campaigns', 'Creator campaigns, newest first, of one client or all.', { client_id: opt }),
  tool('find_contacts', 'A client\'s contacts: name, role, the primary contact, and whether WhatsApp can reach them.', { client_id: str }),
  tool('propose_meeting', 'Propose booking a client month\'s meeting. month as YYYY-MM, a month the client has; time as HH:MM, in the agency\'s time zone; minutes 15 to 240; channel google_meet (the shared calendar makes the link) or onsite; led_by a person_id or null for the colleague asking.',
    { client_id: str, month: str, date: day, time: str, minutes: { type: 'integer' },
      channel: { type: 'string', enum: ['google_meet', 'onsite'] }, led_by: opt }),
  tool('propose_campaign', 'Propose creating a creator campaign as a draft for an Active client. creators is how many creators it books. person_in_charge a person_id or null for the colleague asking. format and deliverable null for Site visit and Video.',
    { client_id: str, title: str, creators: { type: 'integer' }, person_in_charge: opt,
      format: optEnum(['site_visit', 'event', 'seeding', 'tenant_trail']),
      deliverable: optEnum(['video', 'graphic']) }),
  tool('propose_publish_set', 'Propose publishing a content set, so the client sees it on their review link.', { set_id: str }),
  tool('propose_unpublish_set', 'Propose unpublishing a content set, so the client no longer sees it.', { set_id: str }),
  tool('propose_whatsapp', 'Propose sending a WhatsApp template to a client\'s contact. purpose approval (a reminder that a set or a creator\'s draft waits; ref the set_id or the booking), feedback (asks an Active client for feedback), representative (introduces a lead\'s Sales by colleague) or message (template names the approved template). The card shows the message as it will read.',
    { contact_id: str, purpose: { type: 'string', enum: ['approval', 'feedback', 'representative', 'message'] }, ref: opt, template: opt }),
  tool('propose_schedule', 'Propose doing something later, at a date and time (the agency\'s time zone). kind reminder (message is what to be reminded of; client_id, task_id or report_id what it opens), mark_sent (report_id), add_task (task_title, client_id, owner_id, due_date, priority, message as the brief), publish_set or unpublish_set (set_id), whatsapp (contact_id, purpose approval, feedback or representative, ref). title is a short name for the list. condition null, or set_undecided (set_id or ref), report_not_sent (report_id) or task_open (task_id). Fields a kind does not use are null.',
    { kind: { type: 'string', enum: ['reminder', 'mark_sent', 'add_task', 'publish_set', 'unpublish_set', 'whatsapp'] },
      date: day, time: str, title: str, message: opt, client_id: opt, task_id: opt, report_id: opt, set_id: opt,
      contact_id: opt, purpose: optEnum(['approval', 'feedback', 'representative']), ref: opt,
      task_title: opt, owner_id: opt, due_date: optDay,
      priority: optEnum(['normal', 'medium', 'high', 'urgent']),
      condition: optEnum(['set_undecided', 'report_not_sent', 'task_open']) }),
  tool('propose_decide_extension', 'Approve or decline an extension asked of this colleague (see waiting_on_me).',
    { task_id: str, decision: { type: 'string', enum: ['approve', 'decline'] } }),
  tool('propose_next_stage', 'Move a task to the next step My Work offers.',
    { task_id: str }),
  tool('propose_edit_task', 'Change a task title, brief or priority (urgent, high, medium, normal).',
    { task_id: str, field: { type: 'string', enum: ['title', 'brief', 'priority'] }, value: str }),
  tool('propose_take_task', 'Take a task offered to the team (Open to take).',
    { task_id: str }),
  tool('propose_tick_item', 'Tick a checklist item, named by its words or id.',
    { task_id: str, item: str }),
  tool('propose_followup_done', 'Mark a client follow-up done, by follow_up_id or its words.',
    { client_id: str, follow_up: str }),
  tool('propose_client_stage', 'Suggest moving a lead to another sale stage: lead, contacted or proposal (Proposal sent). The colleague moves it with one press on the card. Active, Paused and Past are set on the client\'s record (open_page).',
    { client_id: str, stage: { type: 'string', enum: ['lead', 'contacted', 'proposal'] } }),
  tool('propose_meeting_not_needed', 'Mark a client content month (YYYY-MM) as needing no meeting.',
    { client_id: str, month: str }),
  tool('overdue_invoices', 'Invoices overdue in Bukku, the most overdue first, with amount, due date and days overdue; given client_id, that client\'s unpaid invoices, due or not. Clients: Billing access.',
    { client_id: opt }),
  tool('client_billing', 'A client\'s billing: its registered company name, the currency it is billed in, whether SST applies, and whether its billing details are complete or which are missing. Never its numbers or addresses.',
    { client_id: str }),
  tool('list_quotations', 'Quotations, newest first, of one client or all: reference, where each stands (Valid until, Awaiting review, Ready to proceed, Signed, In review, Accepted, Expired, Revised, Cancelled, Declined, Withdrawn), and the monthly and one-time totals incl. SST.',
    { client_id: opt }),
  tool('creator_payments', 'Creator Campaigns: Payments. Creators\' payment details to review, bookings ready to bill, bills in draft, bills awaiting payment (late where past their pay-by day) and bills paid since paid_from (YYYY-MM-DD, or null for the start of last month). Amounts only where the colleague may see them.',
    { paid_from: optDay }),
  tool('find_creators', 'The Creators List: by name or Creator ID (query), platform (rednote, Instagram, TikTok, Facebook; xhs, IG and FB too), and rate (min_rate, max_rate, a number in RM). Inactive creators only with include_inactive.',
    { query: opt, platform: opt, min_rate: { type: ['number', 'null'] }, max_rate: { type: ['number', 'null'] }, include_inactive: { type: ['boolean', 'null'] } }),
  tool('creator_bookings', 'One creator\'s bookings (find the creator_id with find_creators): each job reference, campaign, step, post date, pay-by day, fee and where its payment stands.',
    { creator_id: str }),
  tool('find_suppliers', 'Suppliers by name, Supplier ID or contact person: kind, status, payment term and currency. Never bank details or contact numbers.',
    { query: opt }),
  tool('dashboard_figures', 'The Dashboard\'s figures for a period (today, yday, d7, d14, month, last, quarter, lastq, year), against the period before: Delivered, On time, work late now and the oldest, each colleague\'s open, late, delivered and on-time work, and New leads, Won, Lost leads and Churned. person_id narrows to one colleague (leads by Sales by).',
    { period: str, person_id: opt }),
  tool('find_documents', 'Documents and Letters of Offer, newest first: by reference, title or recipient (query), or one client\'s.',
    { query: opt, client_id: opt }),
  tool('list_scripts', 'Video Scripts, newest first: by code or title (query), or one client\'s; each with its month, Draft or Published, shoot day and venue.',
    { query: opt, client_id: opt }),
  tool('find_links', 'Short Links: by its short name, title or where it goes; Live or Paused.', { query: opt }),
  tool('activity_record', 'The Activity record, newest first: who changed what, over the last days (1 to 90, null for 14), matching query in what it is about or its detail, or by one colleague (person_id).',
    { query: opt, days: { type: ['integer', 'null'] }, person_id: opt }),
  tool('message_log', 'Messages: the WhatsApp or Email log of a month (YYYY-MM, null for this month): to whom, for which client or supplier, what, who sent it and its status (Sent, Delivered, Read or Opened, Failed or Bounced). query narrows it.',
    { channel: { type: 'string', enum: ['whatsapp', 'email'] }, month: opt, query: opt }),
  tool('handbook', 'The Handbook: its documents, each with its category and whether it must be read. query (the question\'s key words) also searches each document\'s words and returns the passages that hold them: answer from those passages and name the document. doc_id reads one document\'s words whole. words_stored false: only its title and summary are known.',
    { query: opt, doc_id: opt }),
  tool('search_portal', 'Find a record by its name or code across every section the colleague may read, as console search does. Use it when no other tool fits. Each result has a key to open with open_page kind result.',
    { query: str }),
  tool('list_clients', 'Every client or lead, filtered; counts by stage.',
    { stage: { type: ['string', 'null'], description: 'any, leads, lead, contacted, proposal, active, paused or past.' },
      person_id: { type: ['string', 'null'], description: 'A colleague in charge or Sales by.' }, industry: opt, market: opt,
      past_follow_up: { type: ['boolean', 'null'], description: 'Leads past their follow-up time alone.' } }),
  tool('client_overview', 'Everything about one client in one read.',
    { client_id: str }),
  tool('sets_waiting', 'Published sets still waiting on clients, longest waiting first.',
    { client_id: opt }),
  tool('follow_ups', 'Stale leads and late or due next actions, by whose.',
    { whose: optEnum(['me', 'everyone', 'person']), person_id: opt }),
  tool('my_day', 'The asker\'s late and due tasks, approvals, meetings, follow-ups.', {}),
  tool('task_detail', 'One task whole: people, dates, brief, remarks, extensions.',
    { task_id: str }),
  tool('team_workload', 'Each colleague\'s open, late and due-this-week tasks; needs the team view.',
    { person_id: opt }),
  tool('open_page', 'Offer the colleague a button that opens a page: a record (client with pane overview, calls, services, billing, brand, engagements; client_month with id the client_id; task; report; set; script; campaign; creator; supplier), a search_portal result (kind result, id its key), or a section (kind section, id one of dashboard, analytics, my_work, clients, overdue_invoices, content_review, video_scripts, creator_campaigns, creators, creator_payments, reports, whatsapp, email_log, documents, suppliers, short_links, services, team, hiring, handbook, settings, my_records, activity_record).',
    { kind: { type: 'string', enum: ['client', 'client_month', 'task', 'report', 'set', 'script', 'campaign', 'creator', 'supplier', 'result', 'section', 'my_work', 'dashboard'] },
      id: opt, pane: opt, label: str })
];
/* The module each tool reads or changes (MODULES AND PLAN LIMITS, release 3,
   2026-11-30): a tool of a module switched off in Settings › System is
   neither offered to Claude nor its answer passed on. A tool of no module
   (colleagues, the Dashboard, the Activity record, search, open_page,
   propose_schedule, whose kinds the page checks one by one) is always
   offered. tests/agent.js holds every tool to one entry here or to NO_MODULE. */
const TOOL_MODULE: Record<string, string> = {
  find_clients: 'clients', client_summary: 'clients', find_contacts: 'clients', client_billing: 'clients',
  list_clients: 'clients', client_overview: 'clients', follow_ups: 'clients', propose_log_call: 'clients',
  propose_followup_done: 'clients', propose_client_stage: 'clients',
  list_tasks: 'ops', waiting_on_me: 'ops', propose_add_task: 'ops', propose_reassign_task: 'ops',
  propose_due_date: 'ops', propose_remark: 'ops', client_months: 'ops', propose_meeting: 'ops',
  propose_decide_extension: 'ops', propose_next_stage: 'ops', propose_edit_task: 'ops', propose_take_task: 'ops',
  propose_tick_item: 'ops', propose_meeting_not_needed: 'ops', my_day: 'ops', task_detail: 'ops', team_workload: 'ops',
  list_reports: 'reports', propose_mark_sent: 'reports',
  list_sets: 'review', propose_publish_set: 'review', propose_unpublish_set: 'review', sets_waiting: 'review',
  list_campaigns: 'campaigns', propose_campaign: 'campaigns', creator_payments: 'campaigns',
  find_creators: 'campaigns', creator_bookings: 'campaigns',
  propose_whatsapp: 'whatsapp', message_log: 'whatsapp',
  overdue_invoices: 'bukku', list_quotations: 'services', find_suppliers: 'suppliers',
  find_documents: 'register', list_scripts: 'scripts', find_links: 'links', handbook: 'handbook'
};
const NO_MODULE = new Set(['find_colleagues', 'propose_schedule', 'dashboard_figures', 'activity_record',
  'search_portal', 'open_page']);
/* The tools offered: those of a module that is on. The tools and the
   instructions are cached; the last tool offered carries the mark. */
// deno-lint-ignore no-explicit-any
function offered(off: Set<string>): any[] {
  const list = TOOLS.filter((t) => !off.has(TOOL_MODULE[t.name]));
  return list.map((t, i) => i === list.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t);
}
/* A tool result for a tool of a module switched off since it was asked:
   the page's read is refused by the database too, and nothing it brought
   back is passed on. */
// deno-lint-ignore no-explicit-any
function withheld(messages: any[], off: Set<string>): any[] {
  if (!off.size) return messages;
  const names: Record<string, string> = {};
  for (const m of messages) {
    if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const b of m.content) if (b.type === 'tool_use') names[String(b.id)] = String(b.name);
  }
  return messages.map((m) => m.role !== 'user' || !Array.isArray(m.content) ? m : {
    role: m.role,
    // deno-lint-ignore no-explicit-any
    content: m.content.map((b: any) => b.type === 'tool_result' && off.has(TOOL_MODULE[names[b.tool_use_id]])
      ? { type: 'tool_result', tool_use_id: b.tool_use_id, content: '{"error":"module-off"}', is_error: true } : b)
  });
}

/* ---- The conversation the page sends ---------------------------------------
   Only what a conversation can hold: user and assistant turns, text, the
   assistant's own blocks back unchanged, and tool results. */
const BLOCKS = new Set(['text', 'tool_use', 'tool_result', 'thinking', 'redacted_thinking']);
// deno-lint-ignore no-explicit-any
function clean(messages: any): any[] | null {
  if (!Array.isArray(messages) || !messages.length || messages.length > 80) return null;
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null;
    if (typeof m.content === 'string') {
      out.push({ role: m.role, content: m.role === 'user' ? scrub(m.content.slice(0, 4000)) : m.content.slice(0, 8000) });
      continue;
    }
    if (!Array.isArray(m.content) || !m.content.length) return null;
    // deno-lint-ignore no-explicit-any
    const blocks = m.content.map((b: any) => {
      if (!b || !BLOCKS.has(b.type)) return null;
      if (m.role === 'user' && b.type === 'text') return { type: 'text', text: scrub(String(b.text || '').slice(0, 4000)) };
      if (b.type === 'tool_result') {
        /* Whole or not at all: the page cuts its answer by rows
           (js/agent.js fit), so one past the bound is refused as too long,
           never cut mid-JSON. */
        const c = typeof b.content === 'string'
          ? (b.content.length > 30000 ? '{"error":"too-long","hint":"Ask with a narrower filter."}' : scrub(b.content)) : '';
        return { type: 'tool_result', tool_use_id: String(b.tool_use_id || ''), content: c, ...(b.is_error ? { is_error: true } : {}) };
      }
      return b;
    });
    if (blocks.some((b: unknown) => b == null)) return null;
    out.push({ role: m.role, content: blocks });
  }
  if (out[0].role !== 'user' || out[out.length - 1].role !== 'user') return null;
  return out;
}

/* The words a conversation holds in all, its tool results and the
   assistant's own blocks included: each step may carry up to 400 KB and a
   question twelve steps, so the whole is held to a size before Claude is
   asked (audit 2026-11-15). */
const MAX_CHARS = 120000;
// deno-lint-ignore no-explicit-any
function sizeOf(messages: any[]): number {
  let n = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') { n += m.content.length; continue; }
    for (const b of m.content) {
      if (typeof b.text === 'string') n += b.text.length;
      if (typeof b.thinking === 'string') n += b.thinking.length;
      if (typeof b.data === 'string') n += b.data.length;
      if (typeof b.content === 'string') n += b.content.length;
      if (b.input != null) n += JSON.stringify(b.input).length;
    }
  }
  return n;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);
  if (!secret('ANTHROPIC_API_KEY')) return json({ error: 'ai-not-set-up', missing: ['ANTHROPIC_API_KEY'] }, 200, origin);
  const model = secret('AGENT_MODEL') || 'claude-opus-5-5';

  const raw = await req.text().catch(() => '');
  if (!raw || raw.length > 400000) return json({ error: 'bad-request' }, 400, origin);
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const messages = clean(body.messages);
  if (!messages || sizeOf(messages) > MAX_CHARS) return json({ error: 'bad-request' }, 400, origin);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });

  /* The modules switched off, as the page reads them (the caller's own
     read): their tools are not offered. A read that fails offers every
     tool; the database still refuses each read of a module that is off. */
  const mods = await db.rpc('modules_read').then((r) => r, () => ({ data: null, error: true }));
  // deno-lint-ignore no-explicit-any
  const on = ((mods.data || {}) as any).on || {};
  const off = new Set(Object.keys(on).filter((k) => on[k] === false));
  const tools = offered(off);
  const asked = withheld(messages, off);

  /* Its prompts from the template store, before a press is counted. */
  if (!promptHeld || Date.now() - promptHeld.at > PROMPT_TTL) {
    const v: Record<string, number> = {};
    let P: Record<string, string>;
    try { P = await prompts(db, [SYSTEM], v); }
    catch (e) { const no = promptRefusal(e); if (no) return json(no, 200, origin); throw e; }
    promptHeld = { text: P[SYSTEM], version: v[SYSTEM] || 0, at: Date.now() };
  }
  const system = promptHeld.text, promptVersion = promptHeld.version;
  /* A new question is counted; a step of one already counted names it. */
  let pressId = typeof body.press === 'string' ? body.press : '';
  let left: unknown = null;
  if (!pressId) {
    const claim = await db.rpc('ai_agent_claim');
    if (claim.error) return json({ error: 'needs-update' }, 200, origin);
    const got = (claim.data || {}) as Record<string, unknown>;
    if (got.error) return json(got, 200, origin);
    pressId = String(got.id || '');
    left = got.left;
  } else {
    const turn = await db.rpc('ai_agent_turn', { p_press: pressId });
    if (turn.error) return json({ error: 'needs-update' }, 200, origin);
    const got = (turn.data || {}) as Record<string, unknown>;
    if (got.error) return json(got, 200, origin);
  }
  const done = (ok: boolean) => db.rpc('ai_draft_done', { p_id: pressId, p_ok: ok }).then(() => null, () => null);

  const live = body.stream === true, ctl = new AbortController();
  const ask = async (emit: ((ev: Record<string, unknown>) => void) | null) => {
    const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY') });
    let input = 0, output = 0, usedModel = model;
    // deno-lint-ignore no-explicit-any
    let res: any = null;
    const params = {
      // The prompt is cached with the tools before it: the same for every question.
      model, max_tokens: 6000, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      tools, tool_choice: { type: 'auto' },
      // Each step resends the whole conversation: cached, so a step pays for what is new.
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      messages: asked
    };
    try {
      if (emit) {
        // deno-lint-ignore no-explicit-any
        const st: any = client.beta.messages.stream(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming, { timeout: 110000, signal: ctl.signal });
        for await (const ev of st) {
          if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') emit({ t: 'tool', name: ev.content_block.name });
          else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) emit({ t: 'text', d: ev.delta.text });
        }
        res = await st.finalMessage();
      } else {
        res = await client.beta.messages.create(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, { timeout: 110000 });
      }
      // deno-lint-ignore no-explicit-any
      const u: any = res.usage || {};
      input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      output = u.output_tokens || 0;
      usedModel = res.model || usedModel;
    } catch (e) {
      const err = e as { status?: number; name?: string; message?: string; error?: { error?: { message?: string } } };
      const msg = err.error?.error?.message || err.message || '';
      console.error('portal-agent: Claude API refused', err.status, msg);
      /* Our own timeout cut off a request the model was already running
         (audit 2026-11-15): it is counted as incomplete, never failed, so a
         long run cannot be asked again without limit. One token marks it
         (ai_draft_done reads a row with input as incomplete); a refusal (a
         status) or a request that never left stays failed. */
      /* Stopped by the colleague: incomplete, as a timeout is. */
      if (ctl.signal.aborted || (!err.status && (err.name === 'APIConnectionTimeoutError' || err.name === 'APIUserAbortError' || /timed? ?out/i.test(msg)))) {
        await db.rpc('ai_agent_tokens', { p_press: pressId, p_in: 1, p_out: 0, p_model: usedModel }).then(() => null, () => null);
      }
      await done(false);
      console.error('portal-agent: prompt version', promptVersion);
      if (ctl.signal.aborted) return { error: 'stopped' };
      return { error: err.status === 401 || err.status === 403 ? 'ai-key' : err.status === 429 || err.status === 529 ? 'ai-busy'
        : /credit balance/i.test(msg) ? 'ai-credit' : err.status === 404 ? 'ai-model' : /timed? ?out/i.test(msg) ? 'ai-slow' : 'ai-failed' };
    }
    await db.rpc('ai_agent_tokens', { p_press: pressId, p_in: input, p_out: output, p_model: usedModel }).then(() => null, () => null);
    if (res.stop_reason === 'refusal') { await done(false); return { error: 'ai-refused' }; }
    if (res.stop_reason !== 'tool_use') await done(true);
    return { press: pressId, left, stop: res.stop_reason, content: res.content, prompt: promptVersion };
  };
  return live ? streamed(ask, ctl, origin) : held(ask(null), origin);
});

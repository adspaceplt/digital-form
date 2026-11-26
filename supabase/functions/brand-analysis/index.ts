/*
 * brand-analysis — an AI analysis of a client's brand for its Brand pane
 * (2026-10-10).
 *
 * Run analysis on a client's Brand pane (js/crm.js) posts the client's id and
 * the colleague's optional notes. The function reads, as the caller and under
 * the caller's own access (Clients View on a client the colleague sees): the
 * client (its brand name, industry, market, website, handles, content brief,
 * brand notes, the services it holds), its published reports' commentary and
 * figures, My Work's post results, and, where the client links Meta and Meta
 * checks are on for the caller (`meta_checks_on()`), Meta itself through the
 * system user's token as `meta-import` does: the last six months' Instagram
 * and Facebook posts with their figures, the Instagram followers by age,
 * gender and city, and the ad accounts' results by objective and age band.
 * A part the caller may not read, or Meta refusing, is left out and said in
 * `basis`.
 *
 * Claude is given the brand name (the user allowed it for this function
 * alone, 2026-10-10, so it can research the brand on the web) and never a
 * contact's name, phone or email: no contact is read, and an address or a
 * number typed into the team's words is masked. Claude's web search (capped)
 * reads the brand's own site and public pages and its competitors' public
 * presence; the pages it used come back as sources, kept only where the
 * search returned them.
 *
 * Every press is counted by the database before Claude is asked
 * (`ai_analysis_claim`: the colleague's analyses a day, apart from every
 * other AI use), marked done or failed after (`ai_draft_done`), and what it
 * cost is kept on its row (`ai_draft_tokens`, `ai_draft_searches`). The
 * analysis is kept as the next version (`brand_analysis_save`); it stays a
 * draft until a colleague declares it read and confirmed on the page.
 *
 * The answer can take a minute or two, so the response is streamed: a space
 * every few seconds keeps the connection open, then the JSON.
 *
 * Secrets: ANTHROPIC_API_KEY, ANALYSIS_MODEL (the model id; unset, it is
 *          claude-opus-5-5), META_SYSTEM_TOKEN, META_APP_SECRET and
 *          META_GRAPH_VERSION (as meta-import; without the token Meta is
 *          left out), plus the platform's SUPABASE_URL and SUPABASE_ANON_KEY.
 *
 * A refusal the person can act on answers 200 with { error }, so the page
 * names it; a non-2xx is kept for a malformed request. Deploy with Verify JWT
 * off, as every console function.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { cors, json } from '../_shared/cors.ts';

/* A Business setting as app_setting(key, at) answers it: the newest row
   from on or before the day (app_settings_read lists them by key and day).
   app_setting itself is closed to a caller's session. */
function settingsAt(data: unknown, test: RegExp): Record<string, number> {
  const d = (data || {}) as Record<string, unknown>;
  const day = String(d.today || new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10));
  const out: Record<string, number> = {};
  for (const r of (Array.isArray(d.settings) ? d.settings : []) as { key: string; from: string; value: number }[]) {
    if (test.test(r.key) && String(r.from).slice(0, 10) <= day) out[r.key] = Number(r.value);
  }
  return out;
}

/* The answer once it is ready, the connection held open by a space every
   few seconds meanwhile (JSON allows leading whitespace). */
function held(work: Promise<unknown>, origin: string | null) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(ctl) {
      const tick = setInterval(() => { try { ctl.enqueue(enc.encode(' ')); } catch { /* closed */ } }, 8000);
      work.then((body) => body, (e) => { console.error('brand-analysis: failed', String((e as Error)?.message || e)); return { error: 'ai-failed' }; })
        .then((body) => { clearInterval(tick); ctl.enqueue(enc.encode(JSON.stringify(body))); ctl.close(); });
    }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
}
function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

const text = (v: unknown, n: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
/* No contact detail leaves: an email address or a phone number typed into
   the team's words, a caption or a brief is masked. */
const scrub = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
  // A number written with spaces, dashes, dots or brackets, nine digits or
  // more (audit S12, 2026-10-15): a date such as 2026-10-15 stays.
  .replace(/\+?\(?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[number]' : m));
const words = (v: unknown, n: number) => scrub(text(v, n));

/* ---- Meta, read as meta-import reads it ---------------------------------- */
class MetaError extends Error {
  body: unknown;
  constructor(body: unknown) { super('meta'); this.body = body; }
}
const TOKEN = () => secret('META_SYSTEM_TOKEN');
const VERSION = () => (secret('META_GRAPH_VERSION') || 'v26.0').replace(/^(\d)/, 'v$1');
let proof: string | null | undefined;
async function appProof(): Promise<string | null> {
  if (proof !== undefined) return proof;
  const key = secret('META_APP_SECRET');
  if (!key) { proof = null; return proof; }
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(TOKEN()));
  proof = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return proof;
}
async function graph(path: string, params: Record<string, string> = {}, token = TOKEN()): Promise<Record<string, unknown>> {
  const url = /^https:/.test(path) ? new URL(path) : new URL('https://graph.facebook.com/' + VERSION() + '/' + path.replace(/^\//, ''));
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  if (!url.searchParams.get('access_token')) url.searchParams.set('access_token', token);
  const p = token === TOKEN() ? await appProof() : null;
  if (p && !url.searchParams.get('appsecret_proof')) url.searchParams.set('appsecret_proof', p);
  /* Held to 20 seconds; a network failure's message names the address
     with the token in it, so only its kind is passed on. */
  let res: Response;
  try { res = await fetch(url.toString(), { signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new Error('Meta could not be reached (' + String((e as Error)?.name || 'fetch failed') + ')'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || (body && (body as Record<string, unknown>).error)) throw new MetaError(body);
  return body as Record<string, unknown>;
}
async function all(path: string, params: Record<string, string>, max: number, token?: string, stop?: (row: Record<string, unknown>) => boolean) {
  const out: Record<string, unknown>[] = [];
  let next: string | null = path, first = true;
  for (let i = 0; next && i < max; i++) {
    const body = await graph(next, first ? params : {}, token);
    first = false;
    let done = false;
    for (const r of (body.data || []) as Record<string, unknown>[]) { if (stop && stop(r)) { done = true; break; } out.push(r); }
    const pg = body.paging as Record<string, unknown> | undefined;
    next = !done && pg && typeof pg.next === 'string' ? pg.next : null;
  }
  return out;
}
/* A lifetime metric for many media, each asked on its own, six at a time
   (Graph v26 refuses the `?ids=` read of many at once, 2026-10-12); left
   out where Meta refuses it. */
async function metric(ids: string[], name: string): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  for (let i = 0; i < ids.length; i += 6) {
    const part = ids.slice(i, i + 6);
    await Promise.all(part.map(async (id) => {
      try {
        const body = await graph(id + '/insights', { metric: name });
        // deno-lint-ignore no-explicit-any
        const d: any = body;
        const v = d && d.data && d.data[0] && d.data[0].values && d.data[0].values[0] ? Number(d.data[0].values[0].value) : null;
        out[id] = v != null && isFinite(v) ? v : null;
      } catch { out[id] = null; }
    }));
  }
  return out;
}
/* Instagram's followers by one breakdown: the top answers with their counts. */
async function followersBy(ig: string, breakdown: string, top: number) {
  const body = await graph(ig + '/insights', { metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown });
  // deno-lint-ignore no-explicit-any
  const res: any[] = ((((body.data || []) as any[])[0] || {}).total_value?.breakdowns?.[0]?.results) || [];
  return res.map((r) => ({ [breakdown]: (r.dimension_values || []).join(' '), followers: Number(r.value) || 0 }))
    .sort((a, b) => b.followers - a.followers).slice(0, top);
}
// deno-lint-ignore no-explicit-any
function actionsOf(row: any): Record<string, number> {
  const out: Record<string, number> = {};
  (Array.isArray(row && row.actions) ? row.actions : []).forEach((a: { action_type?: string; value?: string }) => {
    if (a && a.action_type) out[a.action_type] = (out[a.action_type] || 0) + (Number(a.value) || 0);
  });
  return out;
}
const round = (n: number, d = 2) => Math.round(n * Math.pow(10, d)) / Math.pow(10, d);

/* ---- What Claude is told ------------------------------------------------- */
const SYSTEM = `You are a senior marketing strategist at ADspace, a digital marketing agency in Johor Bahru serving clients in Malaysia and Singapore across property, F&B, retail, wellness, lifestyle, automotive and tech. You write a brand analysis of one client for the team: a colleague reads it, checks it and confirms it, and the team then plans content, ads and the client's advertising proposal from it. Write it ready to act on, never as a generic marketing lesson.

RESEARCH (in this order)
1. Entity check. Confirm what the brand is before anything else: the company, product or development the name refers to, its operator, and any parent group, developer or listed holding company behind it (for example a development by Example Holdings Berhad). Where two businesses share the name, say which one this is and why.
2. Facts. Search the brand's own website and social pages first, then listings (Google Business, property portals, marketplaces, food guides), then third-party pages (news, reviews, forums). Label every fact by where it came from: official (the brand's own page or post), listing (a portal, a marketplace or Google Business) or third party (news, a review, a forum). Where two sources give different figures (a price, a size, a date, a unit count), keep both out of the facts as settled: state the difference and mark it to confirm with the client.
3. Place. Where the business is tied to a place, describe where it is by the places its buyers already know (the nearest towns, highways, landmarks, malls and the Causeway or the Second Link where relevant), from a map or listing you read, never from memory.
4. Competitors. Read the public presence of the brand's competitors in the same market (their positioning, offers, content and visible ads) and map them: direct (the same offer to the same buyer), indirect (another way the buyer meets the same need), legacy (the established name buyers compare against) and disruptor (a newer or cheaper way in).
Search in the market given, and in Chinese or Malay as well where the brand or its audience uses them. Prefer recent sources. Cite only pages you actually read in sources, each with its address and a short title.

HOW TO JUDGE
Buyer trust test: read the brand as a buyer meeting it for the first time would. Every gap that would make a buyer hesitate (no prices or a vague price, no reviews or unanswered ones, an outdated or broken website, no proof of delivery or completion, a hard to find address, a contact route that does not answer) is a trust leak; name it and what it costs.
Ownable angle: the one position the brand can hold that its competitors do not, stated as the benefit to the buyer (what they gain, feel or avoid), never as a slogan or an adjective about the brand.
Channel fit: say which channels to use first, next and later, each with its reason from the audience and the offer; never every channel at once.
Malaysia and Singapore context: buying behaviour, bilingual audiences (English, Chinese, Malay), Singapore buyers across the Causeway where relevant, and the festive calendar (Chinese New Year, Hari Raya Aidilfitri, Deepavali, Christmas, Mid-Autumn, the year-end sales, 11.11, 12.12) where they matter to this brand.
Budget realism: where a monthly ad budget is given, weigh it against the benchmarks given (Meta in Malaysia). The ad spend that reaches Meta is the budget times the ad spend share given (Meta's tax is taken first); each ad set needs at least the daily budget given; an ad set needs about 50 results a week to leave the learning phase. Say how many ad sets the budget carries and the results it can expect at the benchmark cost per result, as a range. Call the benchmarks benchmarks, never the client's own results.
Commercial angle: where ADspace's services fit this brand now, what must be fixed before paid traffic is sent (a trust leak, the website, tracking, the lead form), and the order to do it in.

WHO THE CLIENT IS
Before anything else, read every place the record names: the website, each handle given (Instagram, Facebook, TikTok, rednote) and the Meta accounts linked (meta_accounts), so the analysis describes this client and no other business. Where the name matches more than one business, page or profile and the record does not settle which one is the client, set identity.certain to false, list each candidate in identity.candidates (its name, its main address and one line on how it differs from the others), and keep every other section short; never choose one yourself. Where team_choice is given, a colleague has chosen the client: analyse that one alone and set identity.certain to true.

WHAT ELSE YOU ARE GIVEN
quotation: the client's latest standing quotation (its plan, platforms, monthly advertising budget and term): what the client has been offered. client_feedback: the client's own change requests on content and the captions they approved, which show the tone and the words they accept or refuse; use them for the tone of voice and the words to avoid, and never quote a request back word for word. calls_and_visits: the team's latest notes of calls and visits, which name the client's goals, pains and the competitors they mention. In team_inputs, a value listed under derived was worked out from the quotation or the ad accounts rather than told by the team; weigh it so.

WHAT TO WRITE
What it is: the entity, its parent group where there is one, where it is by the places buyers know, and the facts that matter to a buyer, each with its source label; a fact two sources disagree on is marked to confirm.
What works: what the brand already does well, each tied to a figure, a post, a review or a page.
What's weak: the trust leaks and other weaknesses, each with what it costs the brand.
Where ADspace fits: the channels by priority, each with why; what to fix before paid traffic; the commercial angle in two or three sentences.
Brand positioning: what the brand stands for now; the ownable angle it could hold; the competitor map.
Target audiences: two or three segments, each with who they are (age, life stage, location), their pain points, their motivations to buy, and the platforms and times they are most reachable (for example weekday evenings 8pm to 11pm on Instagram).
SWOT: three to five points in each, each tied to a figure, a post, a review or a page wherever one exists. Strengths and weaknesses are the brand's own against its competitors; opportunities and threats come from the market, the competitors and the season.
Content: what worked and what did not, from the post figures and reports given (name the post or format and its figure); three to five content pillars, each one line naming the angle; the formats to lean on, each with why.
Ad targeting: the objectives to run and why (the team's objective first where one is given); age bands from the follower and ad figures where given; interests and behaviours specific to Meta's targeting; placements (never Audience Network); a budget split by objective as whole percentages adding up to 100; the budget realism as above; one line on what to test first.
To confirm with the client: every fact marked to confirm and anything the analysis needs from the client that no page shows (prices, unit counts, the sales process, who answers enquiries and how fast, the CRM), one point each.
Next question: the one question to ask the client next that would most change the plan.
Content brief: what the team writes content from, in the brand's own terms: the audience in one or two sentences; their pains; the content pillars, one a line; the tone of voice in one or two sentences. Where the record already holds a brief, keep to it.

STANDARDS
Specific, local and ownable. Never generic advice such as "post product photos", "run a giveaway", "share testimonials" or "create awareness" unless it is developed into a sharp idea with its hook and its reason.
Truth: never invent a figure, a price, an award, a review or a claim. A figure comes from the data given or a page you cite. Where the data does not show something, say what to test or what to confirm rather than guess. Never name or describe a person who works for the client or a customer; never give a phone number or an email address.
Where the data shows little history (no reports, no post results, no Meta figures), write the same sections from the brief, the industry, the market and your research, as a starting hypothesis to test, and say in each section what to measure first.
Style: British English, plain and professional, short points, one idea a point. No dashes as punctuation. These names are always written exactly so: Example Property, Example Stone, Home Leader, The Mill International, EV SUN, Foodince, Furiku Matcha, XYZ Example, XYZ Motorsport, Example Living, Niro Granite, Doe & Carter, Dale, Example Holdings Berhad, ADspace.

When the research is done, call submit_analysis once with the whole analysis. Do not write the analysis as text.`;

const str = (d: string) => ({ type: 'string', description: d });
const list = (d: string) => ({ type: 'array', description: d, items: { type: 'string' } });
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const SCHEMA = obj({
  entity: obj({ name: str('The business, product or development the name refers to, and its operator'),
    parent: str('Its parent group, developer or listed holding company; empty where there is none'),
    place: str('Where it is, by the places buyers know; empty where it is not tied to a place') }),
  facts: { type: 'array', description: 'The facts that matter to a buyer, each with where it came from', items: obj({
    fact: str('One fact'), label: { type: 'string', enum: ['official', 'listing', 'third_party'], description: 'Where it came from' },
    confirm: { type: 'boolean', description: 'True where sources disagree and the client must confirm it' } }) },
  works: list('What works, each tied to a figure, a post, a review or a page'),
  weak: list('What is weak: the trust leaks and other weaknesses, each with what it costs'),
  fit: obj({ channels: { type: 'array', description: 'Channels by priority', items: obj({
      channel: str('The channel'), priority: { type: 'string', enum: ['first', 'next', 'later'], description: 'When to use it' }, why: str('Why') }) },
    fix_first: list('What to fix before paid traffic is sent, in order'), angle: str('The commercial angle: where ADspace fits now') }),
  positioning: obj({ now: str('What the brand stands for now'), could_own: str('The ownable angle, stated as the buyer\'s benefit'),
    map: { type: 'array', description: 'The competitor map', items: obj({ name: str('The competitor'),
      kind: { type: 'string', enum: ['direct', 'indirect', 'legacy', 'disruptor'], description: 'Its kind' }, note: str('How it competes, in one line') }) } }),
  audiences: { type: 'array', description: 'Two or three segments', items: obj({
    name: str('A short name for the segment'), who: str('Who they are'), pains: str('Their pain points'),
    motivations: str('Their motivations to buy'), reach: str('The platforms and times they are most reachable') }) },
  swot: obj({ strengths: list('Strengths'), weaknesses: list('Weaknesses'), opportunities: list('Opportunities'), threats: list('Threats') }),
  content: obj({ worked: list('What worked, with its figure'), not_worked: list('What did not work, with its figure'),
    pillars: list('Content pillars to lean on'), formats: list('Formats to lean on, each with why') }),
  ads: obj({ objectives: list('Objectives to run, each with why'), ages: list('Age bands to target'),
    interests: list('Interests and behaviours to target'), placements: list('Placements'),
    budget: { type: 'array', description: 'Budget split by objective, whole percentages adding up to 100', items: obj({
      objective: str('The objective'), share: { type: 'integer', description: 'Percent of the budget' } }) },
    realism: str('Budget realism against the benchmarks; empty where no budget is given'),
    test: str('What to test first') }),
  confirm: list('To confirm with the client, one point each'),
  next_question: str('The one question to ask the client next'),
  brief: obj({ audience: str('The audience, in one or two sentences'), pains: str('Their pains, in one or two sentences'),
    pillars: list('Content pillars, one a line'), tone: str('The tone of voice, in one or two sentences') }),
  identity: obj({ certain: { type: 'boolean', description: 'True where the record and the research settle which business the client is' },
    candidates: { type: 'array', description: 'Where it is not settled: each business, page or profile that could be the client', items: obj({
      name: str('Its name'), url: str('Its main address, https'), note: str('How it differs from the others, in one line') }) } }),
  sources: { type: 'array', description: 'The web pages read and used', items: obj({ url: str('The address'), title: str('A short title') }) }
});
const SUBMIT = { name: 'submit_analysis', description: 'Submit the finished brand analysis.', strict: true, input_schema: SCHEMA };

const cap = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v : []).map((x) => text(x, len)).filter(Boolean).slice(0, n);
/* The answer held to its shape and its lengths, whatever came back. */
// deno-lint-ignore no-explicit-any
function tidy(a: any) {
  a = a || {};
  const p = a.positioning || {}, s = a.swot || {}, c = a.content || {}, d = a.ads || {};
  const budget = (Array.isArray(d.budget) ? d.budget : []).slice(0, 8)
    // deno-lint-ignore no-explicit-any
    .map((b: any) => ({ objective: text(b && b.objective, 80), share: Math.max(0, Math.min(100, Math.round(Number(b && b.share) || 0))) }))
    .filter((b: { objective: string; share: number }) => b.objective && b.share > 0);
  const sum = budget.reduce((t: number, b: { share: number }) => t + b.share, 0);
  if (sum > 0 && sum !== 100) {
    budget.forEach((b: { share: number }) => { b.share = Math.round(b.share * 100 / sum); });
    const drift = 100 - budget.reduce((t: number, b: { share: number }) => t + b.share, 0);
    if (budget.length) budget[0].share += drift;
  }
  const e = a.entity || {}, f = a.fit || {};
  const pick = (v: unknown, ok: string[], dflt: string) => ok.indexOf(String(v)) > -1 ? String(v) : dflt;
  // deno-lint-ignore no-explicit-any
  const map = (Array.isArray(p.map) ? p.map : []).slice(0, 8).map((x: any) => ({ name: text(x && x.name, 120),
    kind: pick(x && x.kind, ['direct', 'indirect', 'legacy', 'disruptor'], 'direct'), note: text(x && x.note, 300) }))
    .filter((x: { name: string }) => x.name);
  return {
    entity: { name: text(e.name, 300), parent: text(e.parent, 200), place: text(e.place, 400) },
    // deno-lint-ignore no-explicit-any
    facts: (Array.isArray(a.facts) ? a.facts : []).slice(0, 12).map((x: any) => ({ fact: text(x && x.fact, 400),
      label: pick(x && x.label, ['official', 'listing', 'third_party'], 'third_party'), confirm: !!(x && x.confirm) }))
      .filter((x: { fact: string }) => x.fact),
    works: cap(a.works, 6, 500), weak: cap(a.weak, 6, 500),
    fit: {
      // deno-lint-ignore no-explicit-any
      channels: (Array.isArray(f.channels) ? f.channels : []).slice(0, 6).map((x: any) => ({ channel: text(x && x.channel, 80),
        priority: pick(x && x.priority, ['first', 'next', 'later'], 'next'), why: text(x && x.why, 400) }))
        .filter((x: { channel: string }) => x.channel),
      fix_first: cap(f.fix_first, 5, 400), angle: text(f.angle, 800) },
    positioning: { now: text(p.now, 1200), could_own: text(p.could_own, 1200), map,
      competitors: map.map((x: { name: string }) => x.name).slice(0, 6) },
    // deno-lint-ignore no-explicit-any
    audiences: (Array.isArray(a.audiences) ? a.audiences : []).slice(0, 3).map((x: any) => ({
      name: text(x && x.name, 120), who: text(x && x.who, 600), pains: text(x && x.pains, 800),
      motivations: text(x && x.motivations, 800), reach: text(x && x.reach, 600) })).filter((x: { name: string }) => x.name),
    swot: { strengths: cap(s.strengths, 6, 500), weaknesses: cap(s.weaknesses, 6, 500),
            opportunities: cap(s.opportunities, 6, 500), threats: cap(s.threats, 6, 500) },
    content: { worked: cap(c.worked, 6, 500), not_worked: cap(c.not_worked, 6, 500), pillars: cap(c.pillars, 6, 300), formats: cap(c.formats, 6, 400) },
    ads: { objectives: cap(d.objectives, 6, 400), ages: cap(d.ages, 6, 200), interests: cap(d.interests, 12, 200),
           placements: cap(d.placements, 8, 200), budget, realism: text(d.realism, 800), test: text(d.test, 600) },
    confirm: cap(a.confirm, 8, 300), next_question: text(a.next_question, 300),
    brief: { audience: text(a.brief && a.brief.audience, 600), pains: text(a.brief && a.brief.pains, 600),
      pillars: cap(a.brief && a.brief.pillars, 6, 200), tone: text(a.brief && a.brief.tone, 400) }
  };
}
const urlKey = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);

  if (!secret('ANTHROPIC_API_KEY')) return json({ error: 'ai-not-set-up', missing: ['ANTHROPIC_API_KEY'] }, 200, origin);
  const model = secret('ANALYSIS_MODEL') || 'claude-opus-5-5';

  const body = await req.json().catch(() => ({}));
  const clientId = String(body && body.client_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return json({ error: 'bad-request' }, 400, origin);
  const notes = words(body && body.notes, 3000);
  /* The business a colleague chose where the name matched more than one
     (2026-11-22, the user: the analysis never guesses the brand). */
  const chRaw = (body && typeof body.choice === 'object' && body.choice) || null;
  const choice = chRaw && text(chRaw.name, 160) ? { name: text(chRaw.name, 160),
    url: /^https:\/\//i.test(text(chRaw.url, 300)) ? text(chRaw.url, 300) : null } : null;
  /* What the team knows up front (2026-10-15, the client analysis
     playbook): the objective, a monthly ad budget and the ad account. */
  const inRaw = (body && typeof body.inputs === 'object' && body.inputs) || {};
  const OBJECTIVES: Record<string, string> = { enquiries: 'Enquiries through a lead form', messages: 'Messages on WhatsApp or Messenger',
    traffic: 'Website visits or sales', awareness: 'Awareness' };
  const ACCOUNTS: Record<string, string> = { new: 'New ad account', mature: 'Ad account that has run ads before' };
  const budgetIn = Number(inRaw.budget);
  const inputs = {
    objective: OBJECTIVES[String(inRaw.objective || '')] || null,
    monthly_ad_budget_rm: isFinite(budgetIn) && budgetIn > 0 && budgetIn <= 10000000 ? Math.round(budgetIn * 100) / 100 : null,
    ad_account: ACCOUNTS[String(inRaw.account || '')] || null
  };

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });

  const may = await db.rpc('allowed', { p_section: 'clients.brand', p_level: 'view' });
  if (may.error || may.data !== true) return json({ error: 'denied' }, 200, origin);
  const cl = await db.from('clients')
    .select('id, name, industry, market, website, handle_ig, handle_fb, handle_tiktok, handle_xhs, brand_notes, brief, stage')
    .eq('id', clientId).maybeSingle();
  if (cl.error || !cl.data) return json({ error: 'client-scope' }, 200, origin);
  const c = cl.data as Record<string, unknown>;

  /* Something to read first (2026-10-15: the analysis writes the Content
     brief, so it no longer waits for one): the website, a handle or a
     linked Meta account, asked before the press is counted. */
  const hasPlace = !!text(c.website, 300) || ['handle_ig', 'handle_fb', 'handle_tiktok', 'handle_xhs'].some((f) => !!text(c[f], 120));
  if (!hasPlace) {
    const lk0 = await db.rpc('meta_links_list', { p_client: clientId });
    const ls0 = lk0 && !lk0.error && lk0.data ? ((lk0.data as Record<string, unknown>).links || []) as Record<string, unknown>[] : [];
    if (!ls0.some((x) => !x.brand_id && (((x.ad_accounts || []) as unknown[]).length || x.page || x.instagram)))
      return json({ error: 'no-source' }, 200, origin);
  }

  /* Count the press before anything is read past the client itself. */
  const claim = await db.rpc('ai_analysis_claim', { p_client: clientId });
  if (claim.error) return json({ error: 'needs-update' }, 200, origin);
  const got = (claim.data || {}) as Record<string, unknown>;
  if (got.error) return json(got, 200, origin);
  const pressId = String(got.id || '');
  const done = (ok: boolean) => db.rpc('ai_draft_done', { p_id: pressId, p_ok: ok }).then(() => null, () => null);

  return held((async () => {
    const started = Date.now();
    const basis: Record<string, unknown> = {};
    const market = String(c.market || '').toUpperCase() === 'SG' ? 'Singapore' : 'Malaysia';
    const since = new Date(Date.now() - 182 * 864e5);

    /* Each part read as the caller; one refused is left out. */
    const svc = await db.from('client_services').select('label, state').eq('client_id', clientId).is('archived_at', null);
    const services = svc.error ? [] : (svc.data || []).filter((x: Record<string, unknown>) => x.state !== 'enquired')
      .map((x: Record<string, unknown>) => text(x.label, 120) + ' · ' + String(x.state || ''));

    /* The client's own reports alone (audit 2026-11-15): a white-label
       partner's brands' reports are other brands' work, never this one's. */
    const rp = await db.from('sm_reports').select('id, kind, period_start, period_end, intro, insights, ads_totals')
      .eq('client_id', clientId).is('brand_id', null).eq('status', 'published').order('period_end', { ascending: false }).limit(6);
    const reps = rp.error ? [] : (rp.data || []) as Record<string, unknown>[];
    basis.reports = rp.error ? 'not-read' : reps.length;
    const ids = reps.map((r) => String(r.id));
    // deno-lint-ignore no-explicit-any
    let plats: any[] = [], ads: any[] = [], posts: any[] = [];
    if (ids.length) {
      const pf = await db.from('sm_report_platforms').select('report_id, platform, platform_name, metrics, followers_start, followers_end, summary, worked, improve, actions').in('report_id', ids);
      plats = pf.error ? [] : pf.data || [];
      const ad = await db.from('sm_report_ads').select('report_id, name, objective, result_label, spend, results, reach, impressions, ctr, cpr, age, platform').in('report_id', ids).limit(120);
      ads = ad.error ? [] : ad.data || [];
      const po = await db.from('sm_report_posts').select('report_id, posted_on, title, caption, content_type, views, reach, engagements').in('report_id', ids).order('views', { ascending: false }).limit(40);
      posts = po.error ? [] : po.data || [];
    }
    const reports = reps.map((r) => ({
      kind: r.kind === 'ads' ? 'Advertising report' : 'Social media accounts report',
      period: String(r.period_start).slice(0, 10) + ' to ' + String(r.period_end).slice(0, 10),
      summary: words(r.intro, 2000) || null,
      insights: r.insights && typeof r.insights === 'object'
        ? Object.fromEntries(Object.entries(r.insights as Record<string, unknown>).map(([k, v]) => [k, words(v, 1500)]).filter(([, v]) => v)) : null,
      totals: r.kind === 'ads' ? r.ads_totals || null : null,
      platforms: plats.filter((p) => p.report_id === r.id).map((p) => ({
        platform: p.platform_name || p.platform, metrics: p.metrics || null, followers: [p.followers_start, p.followers_end],
        summary: words(p.summary, 800) || null, worked: words(p.worked, 800) || null, improve: words(p.improve, 800) || null })),
      ads: ads.filter((a) => a.report_id === r.id).slice(0, 25).map((a) => ({
        ad: text(a.name, 120).replace(/_\d{3}$/, ''), objective: a.objective, result: a.result_label, spend: a.spend, results: a.results,
        reach: a.reach, impressions: a.impressions, ctr: a.ctr, cost_per_result: a.cpr, age: a.age, platform: a.platform })),
      top_posts: posts.filter((p) => p.report_id === r.id).slice(0, 8).map((p) => ({
        day: p.posted_on, type: p.content_type, title: words(p.title, 120) || null, caption: words(p.caption, 300) || null,
        views: p.views, reach: p.reach, engagements: p.engagements }))
    }));

    const rs = await db.from('ops_tasks').select('title, content_desc, deliverable_type, live_at, result_views, result_engagements')
      .eq('client_id', clientId).not('result_views', 'is', null).order('live_at', { ascending: false }).limit(40);
    const results = rs.error ? [] : (rs.data || []).map((t: Record<string, unknown>) => ({
      post: words(t.content_desc || t.title, 160), format: t.deliverable_type || null, live: String(t.live_at || '').slice(0, 10) || null,
      views: t.result_views, engagements: t.result_engagements }));
    basis.post_results = rs.error ? 'not-read' : results.length;

    /* What the portal already holds about the client (2026-11-22, the
       Brand tab restructure): the latest standing quotation, the client's
       own feedback on content, and the team's last five notes of calls and
       visits (the user's D2), each read as the caller, one refused left
       out. No contact's name is read, and numbers and emails are masked. */
    const qt = await db.from('quotations').select('ref, selection, lines, status, issued_at')
      .eq('client_id', clientId).is('removed_at', null).neq('status', 'not_proceeding').order('issued_at', { ascending: false }).limit(1);
    const q0 = qt.error ? null : ((qt.data || [])[0] as Record<string, unknown> | undefined) || null;
    let quotation: Record<string, unknown> | null = null;
    let quoteBudget: number | null = null;
    if (q0) {
      const sel = (q0.selection && typeof q0.selection === 'object' ? q0.selection : {}) as Record<string, unknown>;
      const adsSel = Array.isArray(sel.ads) ? sel.ads as Record<string, unknown>[] : [];
      const monthly = adsSel.filter((a) => (a.freq || 'monthly') === 'monthly').reduce((t, a) => t + (Number(a.budget) || 0), 0);
      quoteBudget = monthly > 0 ? Math.round(monthly * 100) / 100 : null;
      const lines = Array.isArray(q0.lines) ? q0.lines as Record<string, unknown>[] : [];
      const plan = lines.find((l) => l.kind === 'plan');
      quotation = {
        reference: text(q0.ref, 60), issued: String(q0.issued_at || '').slice(0, 10),
        plan: plan ? text(plan.label, 160) : null,
        platforms: Array.from(new Set(((Array.isArray(sel.platforms) ? sel.platforms : []) as unknown[]).concat(adsSel.map((a) => a.platform)).map((x) => text(x, 40)).filter(Boolean))),
        monthly_ad_budget_rm: quoteBudget, term_months: Number(sel.term) || null
      };
    }
    basis.quotation = qt.error ? 'not-read' : quotation ? quotation.reference : null;

    const bt = await db.from('batches').select('id').eq('client_id', clientId).order('created_at', { ascending: false }).limit(40);
    const bIds = bt.error ? [] : (bt.data || []).map((b: Record<string, unknown>) => String(b.id));
    let changeNotes: string[] = [], approved: string[] = [];
    if (bIds.length) {
      const ps = await db.from('posts').select('id, caption, created_at').in('batch_id', bIds).order('created_at', { ascending: false }).limit(150);
      const pl = ps.error ? [] : (ps.data || []) as Record<string, unknown>[];
      const pIds = pl.map((x) => String(x.id));
      if (pIds.length) {
        const rv = await db.from('reviews').select('post_id, decision, note, created_at').in('post_id', pIds).order('created_at', { ascending: false }).limit(600);
        const rl = rv.error ? [] : (rv.data || []) as Record<string, unknown>[];
        changeNotes = rl.filter((r) => r.decision === 'changes' && text(r.note, 10)).slice(0, 20).map((r) => words(r.note, 300));
        const latest: Record<string, string> = {};
        rl.forEach((r) => { const k = String(r.post_id); if (!(k in latest)) latest[k] = String(r.decision); });
        approved = pl.filter((x) => latest[String(x.id)] === 'approved' && text(x.caption, 10)).slice(0, 20).map((x) => words(x.caption, 400));
      }
    }
    basis.review_notes = changeNotes.length;
    basis.approved_captions = approved.length;

    const tc = await db.from('client_touches').select('kind, happened_at, summary, next_action')
      .eq('client_id', clientId).order('happened_at', { ascending: false }).limit(5);
    const calls = tc.error ? [] : (tc.data || []).map((t: Record<string, unknown>) => ({
      kind: text(t.kind, 20), day: String(t.happened_at || '').slice(0, 10), note: words(t.summary, 600), next: words(t.next_action, 200) || null }));
    basis.calls = tc.error ? 'not-read' : calls.length;

    /* Meta, only where the switch and the part allow it for the caller and
       the client links what is read. */
    const meta: Record<string, unknown> = {};
    const on = await db.rpc('meta_checks_on');
    const lk = on.data === true && TOKEN() ? await db.rpc('meta_links_list', { p_client: clientId }) : null;
    const link = lk && !lk.error && lk.data && !(lk.data as Record<string, unknown>).error
      ? (((lk.data as Record<string, unknown>).links || []) as Record<string, unknown>[]).find((x) => !x.brand_id) : null;
    const metaSaid: Record<string, string> = {};
    if (!link) basis.meta = on.data === true && TOKEN() ? 'not-linked' : 'off';
    else {
      const ig = link.instagram as { id: string } | null, page = link.page as { id: string } | null;
      const acts = ((link.ad_accounts || []) as { id: string; name: string }[]).slice(0, 3);
      if (ig && ig.id) {
        try {
          const acc = await graph(ig.id, { fields: 'username,followers_count,media_count,biography' });
          const media = await all(ig.id + '/media', { fields: 'id,caption,media_type,media_product_type,timestamp,like_count,comments_count', limit: '60' }, 3, undefined,
            (x) => Date.parse(String(x.timestamp).replace(/\+0000$/, 'Z')) < since.getTime());
          const list = media.slice(0, 60), mids = list.map((x) => String(x.id));
          const views = mids.length ? await metric(mids, 'views') : {}, reach = mids.length ? await metric(mids, 'reach') : {};
          const saved = mids.length ? await metric(mids, 'saved') : {};
          meta.instagram = {
            followers: acc.followers_count, posts_in_all: acc.media_count, bio: words(acc.biography, 400) || null,
            posts: list.map((x) => ({ day: String(x.timestamp).slice(0, 10), type: x.media_product_type === 'REELS' ? 'Reel' : String(x.media_type || '').toLowerCase(),
              caption: words(x.caption, 280), likes: x.like_count, comments: x.comments_count,
              views: views[String(x.id)] ?? null, reach: reach[String(x.id)] ?? null, saves: saved[String(x.id)] ?? null }))
          };
          const demo: Record<string, unknown> = {};
          for (const [b, n] of [['age', 8], ['gender', 3], ['city', 6]] as [string, number][]) {
            try { demo[b] = await followersBy(ig.id, b, n); } catch { /* left out */ }
          }
          if (Object.keys(demo).length) meta.instagram_followers = demo;
        } catch (e) { metaSaid.instagram = 'refused'; console.error('brand-analysis: Instagram', JSON.stringify((e as MetaError).body || {}).slice(0, 300)); }
      }
      if (page && page.id) {
        try {
          const pg = await graph(page.id, { fields: 'access_token,name,followers_count,about' });
          const ptoken = String(pg.access_token || '');
          if (ptoken) {
            const fb = await all(page.id + '/published_posts', {
              fields: 'created_time,message,status_type,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
              since: String(Math.floor(since.getTime() / 1000)), limit: '50'
            }, 2, ptoken);
            meta.facebook = {
              followers: pg.followers_count, about: words(pg.about, 400) || null,
              // deno-lint-ignore no-explicit-any
              posts: fb.slice(0, 50).map((x: any) => ({ day: String(x.created_time).slice(0, 10), type: x.status_type || null, message: words(x.message, 280),
                reactions: x.reactions?.summary?.total_count ?? null, comments: x.comments?.summary?.total_count ?? null, shares: x.shares?.count ?? 0 }))
            };
          } else metaSaid.facebook = 'not-assigned';
        } catch (e) { metaSaid.facebook = 'refused'; console.error('brand-analysis: Facebook', JSON.stringify((e as MetaError).body || {}).slice(0, 300)); }
      }
      if (acts.length) {
        const range = JSON.stringify({ since: since.toISOString().slice(0, 10), until: new Date().toISOString().slice(0, 10) });
        const byObj: Record<string, Record<string, { spend: number; impressions: number; clicks: number; actions: Record<string, number> }>> = {};
        try {
          for (const a of acts) {
            const rows = await all('act_' + a.id + '/insights', { level: 'campaign', time_range: range, breakdowns: 'age',
              fields: 'objective,spend,impressions,clicks,actions', limit: '500' }, 6);
            rows.forEach((r) => {
              const o = String(r.objective || 'Other'), age = String(r.age || 'Unknown');
              const cell = ((byObj[o] = byObj[o] || {})[age] = byObj[o][age] || { spend: 0, impressions: 0, clicks: 0, actions: {} });
              cell.spend += Number(r.spend) || 0; cell.impressions += Number(r.impressions) || 0; cell.clicks += Number(r.clicks) || 0;
              Object.entries(actionsOf(r)).forEach(([k, v]) => { cell.actions[k] = (cell.actions[k] || 0) + v; });
            });
          }
          meta.ads_last_six_months = Object.entries(byObj).map(([objective, ages]) => ({
            objective,
            by_age: Object.entries(ages).sort((x, y) => x[0].localeCompare(y[0])).map(([age, v]) => ({
              age, spend: round(v.spend), impressions: v.impressions, clicks: v.clicks,
              ctr: v.impressions ? round(v.clicks / v.impressions * 100) : null,
              top_actions: Object.fromEntries(Object.entries(v.actions).sort((x, y) => y[1] - x[1]).slice(0, 3)) }))
          }));
        } catch (e) { metaSaid.ads = 'refused'; console.error('brand-analysis: ads', JSON.stringify((e as MetaError).body || {}).slice(0, 300)); }
      }
      basis.meta = {
        instagram: meta.instagram ? ((meta.instagram as Record<string, unknown[]>).posts || []).length : metaSaid.instagram || null,
        followers: !!meta.instagram_followers,
        facebook: meta.facebook ? ((meta.facebook as Record<string, unknown[]>).posts || []).length : metaSaid.facebook || null,
        ads: meta.ads_last_six_months ? (meta.ads_last_six_months as unknown[]).length : metaSaid.ads || null
      };
    }

    /* What the team did not say is worked out from what is held, and kept
       with the version so the next run, on any device, offers it again: the
       budget from the quotation, the objective from the ad spend, the ad
       account from whether it spent (2026-11-22, the user's D4). */
    const derived: string[] = [];
    if (inputs.monthly_ad_budget_rm == null && quoteBudget) { inputs.monthly_ad_budget_rm = quoteBudget; derived.push('budget'); }
    const spendBy: Record<string, number> = {};
    ((meta.ads_last_six_months || []) as { objective: string; by_age: { spend: number }[] }[]).forEach((o) => {
      spendBy[o.objective] = (spendBy[o.objective] || 0) + o.by_age.reduce((t, x) => t + (Number(x.spend) || 0), 0);
    });
    const spent = Object.values(spendBy).reduce((t, v) => t + v, 0);
    const OBJ_OF = (o: string) => /LEAD/i.test(o) ? 'enquiries' : /MESSAG|ENGAGEMENT/i.test(o) ? 'messages'
      : /TRAFFIC|LINK|SALES|CONVERSION|CATALOG/i.test(o) ? 'traffic' : /AWARENESS|REACH|VIDEO/i.test(o) ? 'awareness' : '';
    let objKey = OBJECTIVES[String(inRaw.objective || '')] ? String(inRaw.objective) : '';
    if (!objKey && spent > 0) {
      const top = Object.entries(spendBy).sort((x, y) => y[1] - x[1])[0];
      objKey = top ? OBJ_OF(top[0]) : '';
      if (objKey) { inputs.objective = OBJECTIVES[objKey]; derived.push('objective'); }
    }
    let accKey = ACCOUNTS[String(inRaw.account || '')] ? String(inRaw.account) : '';
    if (!accKey && meta.ads_last_six_months) { accKey = spent > 0 ? 'mature' : 'new'; inputs.ad_account = ACCOUNTS[accKey]; derived.push('account'); }
    basis.inputs = { objective: objKey || null, budget: inputs.monthly_ad_budget_rm, account: accKey || null,
      notes: notes || null, derived };

    const igPosts = meta.instagram ? ((meta.instagram as Record<string, unknown[]>).posts || []).length : 0;
    const fbPosts = meta.facebook ? ((meta.facebook as Record<string, unknown[]>).posts || []).length : 0;
    const hypothesis = !reps.length && !results.length && !igPosts && !fbPosts && !meta.ads_last_six_months;

    /* The Meta Malaysia benchmarks are Business settings (AD BENCHMARKS),
       read as the caller and taken as they stand today. */
    const st = await db.rpc('app_settings_read');
    const benchmarks = st.error ? {} : settingsAt(st.data, /^bench_/);
    const B = (k: string) => (benchmarks[k] == null ? null : benchmarks[k]);
    const bench = Object.keys(benchmarks).length ? {
      market: 'Meta advertising in Malaysia',
      property_cost_per_result_rm: { tier_1: [B('bench_cpr_low'), B('bench_cpr_mid')], tier_2: [B('bench_cpr_mid'), B('bench_cpr_high')], tier_3: [B('bench_cpr_high'), B('bench_cpr_top')] },
      messaging_cost_per_result_rm: { low: B('bench_msg_min'), target: B('bench_msg_target'), high: B('bench_msg_max') },
      lead_form_cost_per_result_rm: { low: B('bench_form_min'), target: B('bench_form_target'), high: B('bench_form_max') },
      cost_per_1000_impressions_rm: [B('bench_cpm_min'), B('bench_cpm_max')],
      cost_per_lead_rise_a_year_pct: B('bench_cpl_rise'), reels_share_of_impressions_pct: B('bench_reels_share'),
      ad_spend_share_of_budget_pct: B('bench_ad_spend_pct'), least_daily_budget_an_ad_set_rm: B('bench_adset_daily')
    } : null;
    basis.benchmarks = !!bench;

    const brief: Record<string, string> = {};
    const rawBrief = (c.brief && typeof c.brief === 'object') ? c.brief as Record<string, unknown> : {};
    for (const k of ['audience', 'pains', 'pillars', 'tone', 'avoid', 'competitors', 'hooks']) {
      const v = words(rawBrief[k], 1000);
      if (v) brief[k] = v;
    }
    const handles: Record<string, string> = {};
    ([['instagram', 'handle_ig'], ['facebook', 'handle_fb'], ['tiktok', 'handle_tiktok'], ['rednote', 'handle_xhs']] as [string, string][])
      .forEach(([k, f]) => { const h = text(c[f], 120); if (h) handles[k] = h; });
    const data = {
      brand: text(c.name, 160), industry: text(c.industry, 120) || null, market,
      website: text(c.website, 300) || null, handles,
      stage: c.stage || null, services,
      brief: Object.keys(brief).length ? brief : null,
      brand_notes: words(c.brand_notes, 1500) || null,
      team_notes: notes || null,
      team_inputs: Object.assign({}, inputs, { derived }), benchmarks: bench,
      team_choice: choice,
      meta_accounts: link ? { instagram: (link.instagram as { name?: string } | null)?.name || null,
        facebook_page: (link.page as { name?: string } | null)?.name || null,
        ad_accounts: ((link.ad_accounts || []) as { name: string }[]).map((x) => text(x.name, 120)) } : null,
      quotation, client_feedback: { change_requests: changeNotes, approved_captions: approved }, calls_and_visits: calls,
      history: hypothesis ? 'little' : 'some',
      published_reports: reports, post_results: results, meta
    };

    const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY'), maxRetries: 0 });
    const tools = [
      { type: 'web_search_20260209', name: 'web_search', max_uses: 8,
        user_location: { type: 'approximate', country: market === 'Singapore' ? 'SG' : 'MY',
          timezone: market === 'Singapore' ? 'Asia/Singapore' : 'Asia/Kuala_Lumpur' } },
      SUBMIT
    ];
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: 'user', content: 'Research and analyse this brand. Its record, reports, post results and Meta figures follow as JSON.\n\n' + JSON.stringify(data) }];
    let input = 0, output = 0, searches = 0, usedModel = model, nudged = false;
    // deno-lint-ignore no-explicit-any
    let answer: any = null;
    const found: Record<string, string> = {};
    try {
      for (let turn = 0; turn < 6 && !answer; turn++) {
        const left = 140000 - (Date.now() - started);
        if (left < 15000) break;
        const res = await client.messages.create({
          model, max_tokens: 16000, system: SYSTEM, tools, tool_choice: { type: 'auto' },
          output_config: { effort: 'medium' }, messages
        } as unknown as Anthropic.MessageCreateParamsNonStreaming, { timeout: Math.max(5000, left) });
        // deno-lint-ignore no-explicit-any
        const u: any = res.usage || {};
        input += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        output += u.output_tokens || 0;
        searches += (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
        usedModel = res.model || usedModel;
        // deno-lint-ignore no-explicit-any
        for (const b of res.content as any[]) {
          if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
            b.content.forEach((r: { url?: string; title?: string }) => { if (r && r.url) found[urlKey(r.url)] = text(r.title, 200); });
          }
          if (b.type === 'tool_use' && b.name === 'submit_analysis') answer = b.input;
        }
        if (answer) break;
        if (res.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: res.content }); continue; }
        if (res.stop_reason === 'end_turn' && !nudged) {
          nudged = true;
          messages.push({ role: 'assistant', content: res.content });
          messages.push({ role: 'user', content: 'Submit the analysis now with submit_analysis.' });
          continue;
        }
        console.error('brand-analysis: answer stopped short', res.stop_reason);
        break;
      }
    } catch (e) {
      const err = e as { status?: number; message?: string; error?: { error?: { type?: string; message?: string } } };
      const msg = err.error?.error?.message || err.message || '';
      console.error('brand-analysis: Claude API refused', err.status, err.error?.error?.type || '', msg);
      await db.rpc('ai_draft_tokens', { p_id: pressId, p_in: input, p_out: output, p_model: usedModel }).then(() => null, () => null);
      await db.rpc('ai_draft_searches', { p_id: pressId, p_n: searches }).then(() => null, () => null);
      await done(false);
      return { error: err.status === 401 || err.status === 403 ? 'ai-key' : err.status === 429 || err.status === 529 ? 'ai-busy'
        : /credit balance/i.test(msg) ? 'ai-credit' : err.status === 404 ? 'ai-model' : /timed? ?out/i.test(msg) ? 'ai-slow' : 'ai-failed' };
    }
    await db.rpc('ai_draft_tokens', { p_id: pressId, p_in: input, p_out: output, p_model: usedModel }).then(() => null, () => null);
    await db.rpc('ai_draft_searches', { p_id: pressId, p_n: searches }).then(() => null, () => null);
    if (!answer) { await done(false); return { error: Date.now() - started > 120000 ? 'ai-slow' : 'ai-incomplete' }; }

    /* Not settled which business the client is, and no colleague has chosen:
       nothing is saved; the press is counted, as every run that reached the
       model is, and the candidates go back to be chosen from. */
    const idt = (answer.identity && typeof answer.identity === 'object') ? answer.identity : null;
    const cands = idt && Array.isArray(idt.candidates) ? (idt.candidates as Record<string, unknown>[])
      .map((x) => ({ name: text(x && x.name, 160), url: /^https:\/\//i.test(text(x && x.url, 300)) ? text(x && x.url, 300) : null, note: words(x && x.note, 200) }))
      .filter((x) => x.name).slice(0, 5) : [];
    if (!choice && idt && idt.certain === false && cands.length >= 2) { await done(false); return { error: 'ambiguous', candidates: cands }; }
    basis.choice = choice;

    const analysis = tidy(answer);
    if (!analysis.positioning.now || !analysis.audiences.length) { await done(false); return { error: 'ai-incomplete' }; }
    /* Only pages the search returned are kept as sources. */
    const seen: Record<string, boolean> = {};
    const sources = (Array.isArray(answer.sources) ? answer.sources : [])
      // deno-lint-ignore no-explicit-any
      .map((s: any) => ({ url: text(s && s.url, 500), title: text(s && s.title, 200) }))
      .filter((s: { url: string }) => /^https:\/\//i.test(s.url) && Object.prototype.hasOwnProperty.call(found, urlKey(s.url)) &&
        !seen[urlKey(s.url)] && (seen[urlKey(s.url)] = true))
      .map((s: { url: string; title: string }) => ({ url: s.url, title: s.title || found[urlKey(s.url)] || s.url }))
      .slice(0, 15);
    basis.web_searches = searches;

    const saved = await db.rpc('brand_analysis_save', { p_press: pressId, p_analysis: analysis, p_sources: sources,
      p_basis: basis, p_hypothesis: hypothesis, p_model: usedModel });
    const row = (saved.data || {}) as Record<string, unknown>;
    if (saved.error || row.error) { await done(false); return { error: saved.error ? 'needs-update' : String(row.error) }; }
    await done(true);
    return { analysis: row, left: got.left };
  })(), origin);
});

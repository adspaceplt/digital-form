/*
 * report-draft — drafts a report's commentary from the report's own figures.
 *
 * Write draft on a report's Commentary step (js/reports.js) posts the
 * report's id here. The function reads the report as the caller, under the
 * caller's own access (a colleague with Reports at Work, the report still a
 * draft), builds a summary of its figures and sends only that to the Claude
 * API: the period, the account totals, the previous period, each ad or
 * post's figures, the notes the colleague typed for this draft, and the
 * client's last finished report's commentary. The client's name is masked
 * as {brand} wherever the team's words carry it, and the drafts name the
 * client by {brand}, filled with the brand's name only once the answer is
 * back (`brandIn`); no contact, image or
 * billing detail leaves the database. The answer is four fields of text,
 * which the page puts in the fields for the team to edit; nothing is saved
 * here and nothing is published.
 *
 * With `mode: 'check'` (Check and submit, 2026-10-04) it reads the
 * commentary as it stands, drafted or written by hand, against the same
 * figures, and answers what does not hold: a figure that is not in the
 * data, a claim the figures contradict, a comparison across result types or
 * platforms, a word against our own work. The findings and the text read
 * are kept (`ai_check_done`), so the reviewer sees the same check. A report
 * in draft or in review may be checked; nothing in it is changed.
 *
 * With `mode: 'next'` (an Advertising Report's Next batch step, 2026-11-13)
 * it suggests up to six things to make next (winning, tiring, clicks
 * without results, a new idea, an evergreen), from the report's ads and,
 * where Meta checks are on and the client links an ad account, each ad's
 * frequency, CTR, spend and results by day over the period's last 14 days
 * (meta-import `daily`, asked as the caller). Every number a suggestion
 * quotes is checked against the figures sent: a point quoting another is
 * dropped, as analytics-read drops one. Its own AI use (`ai_next_claim`).
 *
 * Every call's input and output tokens and model are kept on its own
 * `ai_drafts` row (`ai_draft_tokens`, 2026-10-08), drafted or failed, so the
 * AI usage page can price the month.
 *
 * Secrets: ANTHROPIC_API_KEY and REPORT_DRAFT_MODEL (the model id), set in
 *          the Supabase dashboard (docs/REPORT-DRAFT-SETUP.md), plus the
 *          platform's SUPABASE_URL and SUPABASE_ANON_KEY.
 *
 * A refusal the person can act on (not set up, not allowed, not a draft,
 * nothing to write about) answers 200 with { error }, so the page names it;
 * a non-2xx is kept for a malformed request.
 *
 * Deploy with Verify JWT off, as for meet-create: the preflight carries no
 * Authorization header, and this function asks the database about the
 * caller itself.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { cors, json } from '../_shared/cors.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

/* The answer once ready, the connection held open by a space every few
   seconds meanwhile (JSON allows leading whitespace), as checklist-draft
   holds it (review 2026-11-24: a long draft outran the gateway's idle
   limit and the page read a failure while the model still ran). */
const AI_TIMEOUT = 130000;
function held(work: Promise<Response>, origin: string | null) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(ctl) {
      const tick = setInterval(() => { try { ctl.enqueue(enc.encode(' ')); } catch { /* closed */ } }, 8000);
      work.then((r) => r.text(), (e) => { console.error('report-draft: failed', String((e as Error)?.message || e)); return JSON.stringify({ error: 'ai-failed' }); })
        .then((t) => { clearInterval(tick); ctl.enqueue(enc.encode(t)); ctl.close(); });
    }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
}
/* Our own timeout cut off a request the model was already running: it is
   counted as incomplete, never failed, so a long run cannot be pressed
   again without limit. One token marks it (ai_draft_tokens turns a failed
   row with input into incomplete). */
function timedOut(e: unknown): boolean {
  const err = e as { status?: number; name?: string; message?: string; error?: { error?: { message?: string } } };
  const msg = err.error?.error?.message || err.message || '';
  return !err.status && (err.name === 'APIConnectionTimeoutError' || /timed? ?out/i.test(msg));
}
// deno-lint-ignore no-explicit-any
function markSlow(db: any, id: string, spent: Anthropic.Message[]): Promise<null> {
  if (spent.length || !id) return Promise.resolve(null);
  return db.rpc('ai_draft_tokens', { p_id: id, p_in: 1, p_out: 0, p_model: secret('REPORT_DRAFT_MODEL') || null }).then(() => null, () => null);
}

/* The fields each kind of report holds, in the page's own keys. */
const FIELDS: Record<string, [string, string][]> = {
  ads: [['intro', 'Summary: two or three sentences on the month'], ['worked', 'What worked: one point a line'],
        ['fix', 'Areas to improve: one point a line'], ['focus', 'Focus for next month: one point a line']],
  social: [['intro', 'Summary: two or three sentences on the month'], ['performed_well', 'Key findings: one point a line'],
           ['underperformed', 'Areas to improve: one point a line'], ['next_actions', 'Next steps: one point a line']]
};

/* The words a report never uses (the user, 2026-10-07): none that call the
   work we made for the client bad ("cannot say things like Creative is
   bad, since we're the one providing creatives"), and none that make it
   read too good to be true ("Totally no errors our services always perfect
   ... It sounds fake and unreal"): no praise a figure does not carry, no
   comfort phrase in place of a figure. The draft keeps to them and the
   check finds them, in English and in Chinese. */
const AVOID = `Never said of our creative, design, copy, caption, content plan or targeting: bad, poor, weak, boring, unclear, confusing, failed, flopped, useless or a mistake; never "wasted" of spend. In Chinese: 素材差, 创意差, 文案不吸引, 没有吸引力, 失败, 浪费, 白花. Judge the result instead, with its figure.
Never as praise: excellent, outstanding, exceptional, remarkable, impressive, amazing, incredible, perfect, flawless, seamless, phenomenal, a huge success, all goals achieved, every ad performed well, no issues, as always, consistently strong. In Chinese: 完美, 卓越, 出色, 优异, 非常成功, 圆满成功, 全面提升, 毫无问题, 零失误, 一如既往, 持续优秀. Give the figure instead.
Never as comfort in place of a figure: room to grow, valuable insights, valuable learnings, a learning opportunity, a clear signal, laid a strong foundation, positive momentum, despite the challenges. In Chinese: 仍有提升空间, 宝贵经验, 学习机会, 打下坚实基础, 积极势头, 尽管面临挑战. Say what fell short, by how much, and what we will change.
No word that colours a figure up or down, before or around it: only, just, merely, a mere, as few as, barely, a whopping, as many as, unfortunately, sadly, thankfully, encouragingly. In Chinese: 仅, 仅仅, 仅有, 只, 只有, 才, 高达, 足足, 竟, 竟然, 遗憾, 可惜, 幸好. Give the figure plainly ("278 views and 10 engagements", "获得278次观看与10次互动").
A rank or a place (first, second, third, the most viewed, the cheapest, 第一, 第二, 居首) is said only as the data's own rank fields give it (rank_views, rank_engagements, cost_rank, roas_rank), never worked out by reading the figures.
An ad with not_ranked true recorded minimal delivery and is left out of the ranking: never call it the cheapest or the dearest, never judge the work by it, and never write "ad error", "Ad Error", "error", "marked", "flagged", 广告错误, 错误 or 标记 of it, nor say the team marked it, even where the notes use those words: those words are internal. Where it needs a mention, say so in the draft's own language, never the other: in English "its delivery was too limited to compare"; in Chinese "投放量有限，暂不纳入比较".
Never compare one ad with another by name as a multiple or a gap (two times, double, three times, RM 5.90 more than, 两倍, 三倍, 高出, 比…高), and never call an ad's cost the worst or the highest (最差, 最高); read it against its objective's cost per result (group_cost_per_result) instead.`;

/* What every draft keeps to (the user, 2026-10-01): only what a client
   needs, short, and never a word against the work we made for them; nor,
   since 2026-10-07, a word that makes the month read better than its
   figures: candid both ways, so the client can believe the good news. */
const SHARED = `

HONEST BOTH WAYS
The report is a partner's: as plain about what fell short as about what worked, so the client can trust both. Never write as if every ad worked, nothing went wrong or results are always strong: that reads as fake. Never write a good month down either: give each result its figure and its real weight.
A month weaker than the one before is called weaker, with its figures, in the summary, never left for the reader to find.
What worked: the figure, then the choice behind it (the offer we led with, the hook, the format, the audience we picked). Praise only what a figure shows, in plain words ("the strongest", "the lowest cost per lead", "rose by 18%").
What fell short: an optimisation the client can see we are on, never a verdict. Give the ad's own figure, read against its objective's cost per result (group_cost_per_result) or the previous period, then what we will change ("2609_Facilities generated 6 leads at RM 38.90 each, above the RM 23.41 average for Leads; we will rework the offer and test a new opening"). Never measure an ad against the best one by name, never as a multiple or a gap ("two times", "nearly three times", "RM 5.90 higher than", "两倍", "高出"), never "the worst", "the most expensive" or "最高" of an ad's cost, and never call the month's results poor: say what will be refined. An ad within about a fifth of its objective's cost per result is working as planned and is not an area to improve. Areas to improve names what truly delivered least, even in a good month, and never invents a shortfall.
Judge the result, never the work: we made the creatives, copy, captions, content plan, schedule and targeting, so never call them bad or blame them; say what the audience did and what we will change.
Where the figures show why, say so; where they do not, say that plainly ("the figures do not point to a single cause") and what we will test to find out. Never explain a shortfall away with a reason the notes do not give: no blaming the client (their product, price, stock or reply time), the platform, the algorithm or the season unless the notes say so.
When the notes say something went wrong on our side (a late launch, a broken link, an ad paused in error, a budget set wrongly), say so in one plain sentence, with what it affected where the figures show it and what we have done about it. Never hide it, never dramatise it, never invent one.
Never promise a result ("this will double the leads"); say what we will test or change.

WORDS
Plain words for a shortfall, always with its figure: lower, fell, fewer, cost more, below, did not reach, short of, the least efficient, weaker than. In Chinese: 下降, 减少, 低于, 未达到, 成本较高, 不及, 较弱, 未达预期.
${AVOID}

BRAND
Where a brand analysis is given, the team has confirmed it: frame the next steps for its positioning and its audiences, and keep to its pillars. Never quote it, and never let it outweigh the month's own figures.

LENGTH
Write only what the client needs to understand the month and the next step; the tables already show every figure, so a point repeats a figure only to explain a decision. Pick the few ads or posts that matter most, never one point per ad. Each point is one sentence of at most 35 words; a sub-point only where it is essential, at most one under a point. Keep to the counts given for each field.`;

const ZH = `

LANGUAGE
This replaces the British English named above: write every field in Simplified Chinese for a business owner in Malaysia or Singapore: formal, natural written business Chinese (书面语), composed in Chinese and never translated word for word from English. The agency is 我们. Name the client by the placeholder {brand}, written exactly so with its braces (it is replaced with the brand's own name): "{brand}本月的潜在客户成本下降". Never 贵公司, 貴公司, 贵司, 貴司, 贵品牌, 貴品牌, 贵方, 贵企业 or 您公司: these honorifics read stiff to a Malaysian or Singaporean business owner. Use 您 sparingly, never in place of {brand}. Keep ad names, post titles and abbreviations such as CTR exactly as given; platforms as Facebook, Instagram, TikTok and 小红书. Money as RM 12.23 (S$ for SGD), numbers with thousands separators, dates as 2026年9月16日. Full-width Chinese punctuation. One point a line, as in English.
TONE IN CHINESE (the team, 2026-10-16): smooth and easy to read, as a trusted account manager writes to the business owner, never a stiff audit report. Short, flowing sentences with natural connectives (所以, 因此, 接下来, 另外); plain words over report jargon. Avoid 鉴于, 综上所述, 据此, 予以, 系, 其中, 该数据, 该广告, 遭到, 不足以评估 and chains of 的. A cost per result is an average and reads as one (the user, 2026-11-17: "每次" alone read oddly): 平均每次对话成本 RM 19.72, 每条潜在客户平均成本 RM 43.29, 平均花费 RM 19.72 获得一次对话; never a bare 每次 RM 19.72 after a count. Spend reads 广告花费 RM 2,784.65, reach 触及 36,834 人, CTR 点击率 4.53%.
Example: "2610W1_Steps 带来 2 次消息对话，平均每次对话成本 RM 23.90，高于消息类广告 RM 15.20 的平均成本。接下来我们会调整开头的画面，看看能否把成本降下来。"`;
/* Said at the head of the request as well as in the system's last part: an
   instruction at the end of a long English prompt, beside notes typed in
   English, was outweighed and a 中文 press came back in English
   (2026-11-17). */
const ZH_ASK = 'Write every field in Simplified Chinese (简体中文), whatever language the notes and figures are in. ';
/* Enough Chinese to read as a Chinese draft: more Han characters than
   Latin letters, figures, names and codes left aside. */
function readsChinese(t: string): boolean {
  const han = (t.match(/[一-鿿]/g) || []).length;
  const latin = (t.replace(/"[a-z_]+"\s*:/g, '').replace(/\{brand\}|[A-Za-z0-9_]*\d[A-Za-z0-9_]*|CTR|RM|S\$|Facebook|Instagram|TikTok|Meta/g, '').match(/[A-Za-z]/g) || []).length;
  return han > 0 && han * 2 >= latin;
}

/* The house style, taken from the team's approved ads reports (the user,
   2026-10-01) and tightened where those reports were loosest: a reason for
   every fix, an action with a time for every recommendation, like compared
   only with like. The example is invented; no client's words are here. */
const SYSTEM = `You draft the commentary of a monthly social media advertising report that ADspace, a digital marketing agency in Johor Bahru and Singapore, sends its client. A colleague reads your draft, corrects it and sends it; write it ready to send.

VOICE
Formal, corporate and client-facing British English (optimisation, prioritising), written for a business owner who is busy and not a marketer: complete sentences, measured, candid and confident, never casual, never hype, never defensive, never generic. No contractions, no slang, no internal shorthand. Use the words of a formal business report: generated, delivered or recorded, never brought or got; the lowest cost per result, never the cheapest or the dearest; maintained visibility for {brand}, never kept {brand} visible. The agency is "we". Name the client by the placeholder {brand}, written exactly so with its braces (it is replaced with the brand's own name): "{brand}'s cost per lead fell", "reach for {brand} rose". Never "your company", "your business", "the client" or "the brand"; "you" and "your" only where a sentence plainly needs them, and never as the only way the client is named. Every point gives the figure, then what it means for the client ("showing that", "indicating that"), then, where it applies, what we will do about it.

TRUTH
Every figure comes from the data given. Never invent a number, a cause, an audience, a benchmark or a plan. A reason is stated only when the team's notes give it (a budget moved to Google Ads, a form changed, an ad paused, unspent budget carried forward); otherwise describe what the figures show and call it what it is ("suggests", "indicates"). Next month's budget, dates and new creatives are mentioned only when the notes give them. Where a figure is missing, say nothing about it.

READING THE FIGURES
by_objective holds each objective's spend, results and cost_per_result for the period, every ad counted: a cost per result for an objective is said only from it (or previous.by_objective for the period before), never worked out from the ads. Each ad carries cost_rank, its place by cost per result among the ads of its platform, objective and result type (1 is the lowest cost; out of ads_in_group), worked out for you: say an ad had the lowest or the second-lowest cost per result only from it, and never name an ad the highest cost; each also carries group_cost_per_result, its objective's own cost per result, the measure for an ad that cost more. Each ad is priced only by the result its objective was set to get: a leads ad by its cost per lead, a messaging ad by its cost per messaging conversation, a traffic ad by its cost per link click, an awareness ad by its reach and cost per 1,000 people reached. Compare cost per result only between ads counting the same result. CTR shows interest in clicking. Hook rate is how many stopped on the opening; hold rate is how many kept watching after it. A strong hook with a weak hold means the opening works and the middle loses people; a weak hook means few stopped on the opening, so the opening is what we change first. An age split leaning away from the intended audience is worth a sub-point. Spend lower but reach higher is better delivery; say so. A Sales ad may carry purchase_value and roas (its purchase value over its amount spent, both as Meta reports them) with roas_rank (1 is the highest, out of ads_with_roas): for a Sales objective the return is the measure the client reads first, so say what the ads returned (a ROAS of 3.25x, written with the x) and which returned most only from roas_rank; give a Sales objective's own ROAS as its purchase values added up over what those ads spent; never add ROAS across objectives or platforms, never work out a ROAS the data does not give, and where purchase values are given say once that they are as Meta reports them.
Where the account figures hold by_ad_account, the ads ran from several ad accounts: impressions and spend are their sum, reach is each account's own, so never add reach across ad accounts or state one total reach.
Where the ads run on both Meta and TikTok, each ad names its platform and the account figures are given per platform: treat them as two platforms, never add reach or results across them, and compare cost per result only within one platform. On TikTok the hook rate is 2-second views over impressions and the hold rate 6-second views over 2-second views.

FIELDS
Summary (intro): one paragraph of two or three sentences. Total spend for the period and its change against the previous period in percent, with the reason when the notes give one; how results, cost per result and reach moved against the previous period where it is given, said plainly whichever way they went; which objective took most of the budget and why; the strongest ad with its result count, cost per result and CTR. Lead with the client's goal when the notes name one.
What worked (worked): two to four points, one a line, grouped by objective, strongest first; each names the ad, its result count, cost per result and the one or two rates that explain it, then what that shows. A line starting with "- " is a sub-point under the line above, for a second ad in the same objective or a caveat.
Areas to improve (fix): one to three points, one a line, on the ads that delivered least: the figure that shows it, read against its objective's cost per result or the previous period, what its own rates suggest about the audience, and what we will change (pause, rework the offer, retarget, a new opening). If one step covers several ads, say so once.
Focus for next month (focus): two or three points: how the budget splits across objectives (in percent where the notes or the data support it), which ads continue and where, what new creatives or audiences we will test, and the next period's dates and budget when the notes give them. Each point says "We will".

FORM
Ads are named exactly as in the data. Money as RM 12.23 (S$ for SGD). Percentages to two decimals for CTR and change, one or none for rates. Dates as 16 Sept to 15 Oct 2026. No dashes as punctuation, no emoji, no exclamation marks, no numbering or bullet characters (the report numbers the lines). Explain a platform term in plain words the first time it appears (ad recall lift: people Meta estimates would remember the ad). When last month's commentary is given, follow up on what it promised: say whether what we tested worked.

EXAMPLE (invented brand, figures and notes, for tone and shape only; the notes said part of the budget moved to Google Ads)
intro: September spend was RM 2,140.50, 12.40% lower than August, as part of the budget moved to Google Ads, while reach rose to 182,300 people. Leads took 70% of the budget and generated 64 leads, down from 81, at RM 23.41 each against RM 21.12 in August, so the month delivered fewer enquiries at a higher cost. 2609_OpenHouse was the strongest ad, with 31 leads at RM 14.20 each and a CTR of 3.85%.
worked: 2609_OpenHouse generated 31 leads at RM 14.20 per lead with the highest CTR of 3.85%, showing that the open house offer is the clearest reason to enquire.
- Its hold rate of 11.20% was also the strongest, so viewers stayed for the details as well as the opening.
For Awareness, 2608_Skyline reached 96,400 people at RM 2.05 per 1,000 reached, maintaining visibility for {brand} at a low cost.
fix: 2609_Facilities generated 6 leads at RM 38.90 each, above the RM 23.41 average for Leads; 31% stopped for its opening but fewer went on to enquire, so we will refine the offer before running it again.
Messaging cost RM 9.80 per conversation against RM 6.40 in August; the figures do not point to a single cause, so we will test a broader audience to find out.
focus: We will keep about 80% of the budget on Leads and 20% on Awareness.
We will continue 2609_OpenHouse and pause 2609_Facilities until its new cut is ready.`;

/* The accounts report keeps the same voice and truth, read platform by
   platform (the user, 2026-10-01: each platform's algorithm works
   differently), with remarks on each platform's top posts and the content
   to plan next. */
const SOCIAL_SYSTEM = `You draft the commentary of a monthly social media accounts report that ADspace, a digital marketing agency in Johor Bahru and Singapore, sends its client. A colleague reads your draft, corrects it and sends it; write it ready to send.

VOICE
Formal, corporate and client-facing British English, written for a busy business owner who is not a marketer: complete sentences, measured, candid and confident, never casual, never hype, never defensive, never generic. No contractions, no slang, no internal shorthand. Use the words of a formal business report: generated, delivered or recorded, never brought or got. The agency is "we". Name the client by the placeholder {brand}, written exactly so with its braces (it is replaced with the brand's own name). Never "your company", "your business", "the client" or "the brand"; "you" and "your" only where a sentence plainly needs them. Every point gives the figure, then what it means for the client, then, where it applies, what we will do.

TRUTH
Every figure comes from the data given. Never invent a number, a cause, an audience or a benchmark. A reason is stated only when the team's notes give it; otherwise describe what the figures show ("suggests", "indicates"). Compare with the previous period only where its figures are given. Recommendations may draw on how each platform works (TikTok rewards watch time and a strong first two seconds; Instagram Reels reach beyond followers while carousels earn saves; rednote rewards saves, searchable titles and an authentic first-person voice; Facebook rewards shares and community conversation), but never present that as a measured result.

READ EACH PLATFORM ON ITS OWN
Platforms are never ranked against each other and their figures are never added into one judgement: each has its own audience and algorithm. Compare a post only with posts on the same platform. Each post carries its place on its platform, worked out for you: rank_views and rank_engagements (1 is the highest; equal figures share a place) out of posts_on_platform. Say a post's place only from these.

FIELDS
intro: one paragraph of two or three sentences across the whole report: what the month achieved on each platform in one clause each, the standout result, and the direction for next month.
platforms (one entry for each ref given):
  summary: one sentence, the platform's month in a line.
  worked: two or three points, one a line, on what performed and why as far as the figures show (formats, topics, timing, hooks).
  improve: one or two points, one a line, on what fell short or grew least on this platform: its figure and against what, what it suggests about the audience, and what we will change.
  actions: two or three points, one a line, each starting "We will": the content we will plan for next month on this platform (formats, themes, series, posting rhythm, hooks, captions or keywords), built on what worked.
posts (one entry for each ref given): remark: one sentence on why the post stood out on its platform, from its figures, its format and its caption (the hook, the topic, the offer), never inventing what the data does not show.

FORM
Posts are named by their title or date as in the data. Numbers with thousands separators. Dates as 12 Sept 2026. No dashes as punctuation, no emoji, no exclamation marks, no numbering or bullet characters. When last month's commentary is given, follow up on what it promised.`;

/* The check (the user, 2026-10-04): the commentary read against the
   figures before it goes for review. Only what is wrong is listed; style is
   the writer's. */
const CHECK = `You check the commentary of a monthly social media report that ADspace, a digital marketing agency in Johor Bahru and Singapore, is about to send its client. A colleague wrote it, by hand or from a draft, and reads your findings before submitting it. You are given the report's figures as JSON and the commentary as parts, each with a ref and the place it sits.

LIST ONLY WHAT IS WRONG
1. A figure that is not in the data or does not match it: a count, an amount, a percentage, a change against the previous period, a currency, a date or period, an ad or post name.
2. A claim the figures contradict or do not support: a rise that is a fall, the best or the strongest that is not, a result credited to the wrong ad, post, objective or platform, a place (first, second, third, the cheapest) that is not the rank the data gives (rank_views, rank_engagements, cost_rank, roas_rank), or a ROAS or purchase value that is not the data's.
3. A comparison the figures do not allow: cost per result compared between different result types; platforms ranked against each other or their figures added into one judgement; a post compared with a post on another platform.
4. A word against our own work: the creatives, copy, captions, content plan, schedule and targeting are ours, so calling any of them bad, poor, weak, unclear, ineffective, a mistake or a problem, or blaming them for a result, is a finding.
5. A word or phrase from these lists, in English or Chinese; the fix gives the plain words and the figure instead:
${AVOID}
6. A picture brighter than the figures: praise or certainty they do not support; every ad or platform said to have done well, or nothing said to have gone wrong, while one fell short; a fall described as good news; a summary that reads as all good while a main figure (results, cost per result, reach or views) got worse against the previous period. The fix says it plainly with its figure, no harsher than the figures.
7. A result blamed on the client's own business (their product, price, stock or reply time): even where true it reads as blame in a report from us; the fix says what the figures show and what we will do.
Nothing else: never comment on style, tone, length, order or any other word choice, never on a reason, plan or budget the figures cannot show (the writer may know it), and never on a figure the data does not hold one way or the other. When every part holds, return no findings.

EACH FINDING
ref: the part it is in. quote: the exact words that are wrong, copied from the part, at most 30 words. issue: one sentence in plain British English naming what the figures show, with the figure. fix: the corrected words, ready to paste in place of the quote, in the part's own language and voice; empty where the words should simply go.
The client is named {brand} in the commentary: keep {brand} exactly as it is in a quote and a fix.
At most 10 findings, the most serious first. No dashes as punctuation, no emoji.`;

/* The Next batch (2026-11-13, the user's mockup "Ads report · Next
   batch"): what to make next, from what this period's ads did. Each
   suggestion names the report's own ad where it concerns one, says why in
   one line of figures the data holds, and gives two or three points the
   team can act on; the plan and the reason are written for the client,
   since a suggestion added to the commentary is printed on the Next Batch
   page. */
const NEXT = `You suggest the next batch of advertising creatives for a client of ADspace, a digital marketing agency in Johor Bahru and Singapore, from one period's Advertising Report. A colleague reads your suggestions, picks some and adds them to the report's commentary, which the client reads.

WHAT YOU ARE GIVEN
The report's figures as JSON: each ad (ref, name, objective, result type, spend, results, cost per result, CTR, reach, the objective's own cost per result as group_cost_per_result, cost_rank), the objectives' totals, the period before where held, the team's notes (team_notes), the client's confirmed brand analysis where there is one, and, where Meta was read (meta_daily), each ad's frequency, CTR, spend and results day by day over the period's last 14 days, by its ref.

THE KINDS
winning: an ad whose cost per result is at or below its objective's (group_cost_per_result) with results to show for it; suggest versions of it that keep what worked.
tiring: an ad whose frequency rose across the 14 days while its CTR fell or its cost per result rose (meta_daily only); suggest a new visual or angle and when to stop the old one.
no_results: an ad that drew clicks (a CTR or link clicks) but no results, or results well below its objective; suggest a change to the ending, the offer or the step after the click.
idea: something new to try, from the team's notes, the brand analysis and what the best ads share; no ref.
evergreen: a creative that can run all year, from what has held up across the period; no ref.
Give one to six suggestions, the most useful first, never two for one ad, and only kinds the data supports: no tiring without meta_daily, no winning without results.

EACH SUGGESTION
kind: one of the kinds. ref: the ad's ref from the data, or empty for an idea or an evergreen. title: what to make, at most 10 words ("Make three versions of 2610W2_Sale"). evidence: one line, for the team, the figures that support it separated by " · ", at most 25 words. plan: what we will do, one short sentence the client reads, at most 15 words. why: the reason, one short phrase the client reads, with its figure where there is one, at most 12 words. points: two or three steps, each one sentence of at most 25 words.

FIGURES
Quote only figures that appear in the data, written as they appear (money as RM 12.30, or S$ for SGD; a percentage as given). Never work out a new figure: no new percentages, differences, averages or projections. Every number you write is checked against the data and a point quoting a number it does not hold is removed; a suggestion whose title, evidence, plan or reason quotes one is removed whole.

VOICE
Formal, plain British English, no contractions, no hype. The agency is "we". Name the client by the placeholder {brand}, written exactly so with its braces. Ad names exactly as given. No dashes as punctuation, no emoji.`;

/* ---- Every number quoted is the figures' own ---------------------------------- */
/* The numbers the figures hold, as a reader may write them: the value, it
   rounded to a whole and to one and two places, a fraction as a percentage,
   and the small counts any sentence uses (analytics-read's reading). */
function numbersOf(figures: unknown): Set<string> {
  const out = new Set<string>();
  const add = (v: number) => {
    if (!isFinite(v)) return;
    [v, Math.abs(v)].forEach((x) => {
      [0, 1, 2].forEach((d) => out.add(String(Number(x.toFixed(d)))));
      out.add(String(Math.round(x)));
      if (Math.abs(x) <= 1) [0, 1].forEach((d) => out.add(String(Number((x * 100).toFixed(d)))));
    });
  };
  const walk = (v: unknown): void => {
    if (typeof v === 'number') add(v);
    else if (typeof v === 'string') (v.match(/\d[\d,]*(?:\.\d+)?/g) || []).forEach((s) => add(Number(s.replace(/,/g, ''))));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
  };
  walk(figures);
  for (let i = 0; i <= 10; i++) out.add(String(i));
  for (let y = 2020; y <= 2040; y++) out.add(String(y));
  return out;
}
function quotesOnly(s: string, known: Set<string>): boolean {
  return (s.match(/\d[\d,]*(?:\.\d+)?/g) || []).every((n) => known.has(String(Number(n.replace(/,/g, '')))));
}
const NEXT_KINDS = ['winning', 'tiring', 'no_results', 'idea', 'evergreen'];

/* What a press cost, kept on its own row (`ai_draft_tokens`, 2026-10-08):
   every token read, cached or not, and every token written, across every
   call the press made (a draft and its own check), so the AI usage page
   can price the month. Never fails the answer. */
// deno-lint-ignore no-explicit-any
function keepTokens(db: any, id: string, spent: Anthropic.Message[]): Promise<null> {
  let input = 0, output = 0;
  spent.forEach((res) => {
    const u = (res && res.usage || {}) as unknown as Record<string, number | null | undefined>;
    input += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    output += u.output_tokens || 0;
  });
  return db.rpc('ai_draft_tokens', { p_id: id, p_in: input, p_out: output, p_model: spent[0] && spent[0].model || null })
    .then(() => null, () => null);
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
}
/* The team's creator code ending a name (_222) is the team's, never the client's. */
function adName(s: unknown): string { return String(s ?? '').trim().replace(/[\s_-]+(\d)\1\1$/, ''); }

/* The client named by the brand itself (the user, 2026-10-07: "avoid using
   贵公司 / 貴司 all these very strong chinese wordings. use brand name to
   mention our client straight. also applies into english"): {brand} is
   filled with the name, and a Chinese honorific that slipped through is put
   back to the name too. With no name held, {brand} reads 品牌 or the brand. */
function brandIn(s: string, name: string): string {
  const zh = /[一-鿿]/.test(s);
  const n = name || (zh ? '品牌' : 'the brand');
  return s.replace(/\{\s*brand\s*\}/gi, n)
    .replace(/(贵|貴)(公司|司|品牌|企业|企業|方)|您公司/g, n);
}

/* The parts of the commentary as they stand, each with the place a reader
   finds it: the report's own fields, each platform's block and each top
   post's remark. The same map is kept with the findings (`basis`), so the
   page can tell when the commentary has changed since. */
const LABEL: Record<string, string> = {
  intro: 'Summary', worked: 'What worked', fix: 'Areas to improve', focus: 'Focus for next month',
  performed_well: 'Key findings', underperformed: 'Areas to improve', next_actions: 'Next steps'
};
const PLAT: [string, string][] = [['summary', 'Summary line'], ['worked', 'What worked'], ['improve', 'Areas to improve'], ['actions', 'Focus for next month']];
const PLAT_WORD: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', xhs: 'rednote', rednote: 'rednote' };

/* The check itself: the parts read against the figures, the findings as
   the model gives them (ref, quote, issue, fix), or null where no answer
   came back. Used by Check, and by every draft on its own words before it
   is returned (the user, 2026-10-09: "draft with AI already should have
   taken note of" what the check flags). */
async function askCheck(client: Anthropic, data: Record<string, unknown>, parts: { ref: string; where: string; text: string }[],
  mask: (s: string) => string, maxTokens: number, spent: Anthropic.Message[], timeout = AI_TIMEOUT): Promise<Record<string, unknown>[] | null> {
  const refs = parts.map((p) => p.ref);
  const str = (d: string) => ({ type: 'string', description: d });
  const schema = { type: 'object', additionalProperties: false, required: ['findings'], properties: {
    findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ref', 'quote', 'issue', 'fix'],
      properties: { ref: { type: 'string', enum: refs }, quote: str('The exact words that are wrong'),
        issue: str('What the figures show, one sentence'), fix: str('The corrected words, or empty') } } } } };
  const res = await client.messages.create({
    model: secret('REPORT_DRAFT_MODEL'),
    max_tokens: maxTokens,
    system: CHECK,
    output_config: { format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: 'Check this commentary against the report\'s figures.\n\nFIGURES\n' + JSON.stringify(data) +
      '\n\nCOMMENTARY\n' + JSON.stringify(parts.map((p) => ({ ref: p.ref, place: p.where, text: mask(p.text) }))) }]
  } as Anthropic.MessageCreateParamsNonStreaming, { timeout: Math.max(5000, timeout) });
  spent.push(res);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.type === 'text' ? b.text : '').join('');
  let got: Record<string, unknown> | null = null;
  try { got = JSON.parse(text); } catch { got = null; }
  if (!got || !Array.isArray(got.findings)) return null;
  return (got.findings as Record<string, unknown>[]).filter((f) => refs.includes(String(f.ref)));
}

/* A word that colours a figure, taken out where it stands before a figure
   (仅以278次观看, 只获得1次, only 278 views, only one conversation, only a
   single lead): the plain figure is the house style, and the check flags
   the word. Never 不仅, "not only" or "the only". */
function plainFigures(t: string): string {
  return t
    .replace(/(?<!不)(仅仅|仅有|仅|只有|只)(?=(?:以|有|获得|取得|录得|收获|带来|吸引|达到|达|为)?\s*[0-9０-９一二两三四五六七八九十])/g, '')
    .replace(/(?<!\b(?:not|the)\s)\b(only|just|merely|a mere|a whopping|as few as|barely)\s+(?=(?:RM|S\$)?\s?[0-9]|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a single|a handful)\b)/gi, '');
}

// deno-lint-ignore no-explicit-any
async function runCheck(db: any, id: string, kind: string, r: Record<string, unknown>, data: Record<string, unknown>,
  mask: (s: string) => string, origin: string | null, forName: string) {
  const parts: { ref: string; where: string; text: string }[] = [];
  const add = (ref: string, where: string, v: unknown) => {
    const t = String(v ?? '').replace(/\r/g, '').trim();
    if (t) parts.push({ ref, where, text: t.slice(0, 4000) });
  };
  const ins = (r.insights || {}) as Record<string, unknown>;
  add('intro', 'Summary', r.intro);
  (kind === 'ads' ? ['worked', 'fix', 'focus'] : ['performed_well', 'underperformed', 'next_actions'])
    .forEach((k) => add(k, LABEL[k], ins[k]));
  if (kind !== 'ads') {
    const pf = await db.from('sm_report_platforms').select('id, platform, group_label, summary, worked, improve, actions').eq('report_id', id).order('position', { ascending: true });
    const ps = await db.from('sm_report_posts').select('id, title, posted_on, platform_id, notable').eq('report_id', id).not('notable', 'is', null).order('position', { ascending: true });
    if (pf.error || ps.error) return json({ error: 'not-found' }, 200, origin);
    const platName: Record<string, string> = {};
    (pf.data as Record<string, unknown>[]).forEach((p) => {
      const name = String(p.group_label || PLAT_WORD[String(p.platform)] || p.platform || 'Platform');
      platName[String(p.id)] = name;
      PLAT.forEach(([k, w]) => add('p:' + p.id + ':' + k, name + ' · ' + w, p[k]));
    });
    (ps.data as Record<string, unknown>[]).forEach((p) => {
      add('n:' + p.id, (platName[String(p.platform_id)] ? platName[String(p.platform_id)] + ' · ' : '') + 'Top post' +
        (p.title ? ': ' + String(p.title).slice(0, 60) : p.posted_on ? ', ' + p.posted_on : ''), p.notable);
    });
  }
  if (!parts.length) return json({ error: 'no-text' }, 200, origin);
  const basis: Record<string, string> = {};
  parts.forEach((p) => { basis[p.ref] = p.text; });

  const claim = await db.rpc('ai_check_claim', { p_report: id });
  if (claim.error) return json({ error: 'needs-update' }, 200, origin);
  const got = (claim.data || {}) as Record<string, unknown>;
  if (got.error) return json(got, 200, origin);
  const pressId = String(got.id || '');
  const done = (ok: boolean, result: unknown) => db.rpc('ai_check_done', { p_id: pressId, p_ok: ok, p_result: result, p_basis: ok ? basis : null })
    .then(() => null, () => null);

  const spent: Anthropic.Message[] = [];
  try {
    const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY'), maxRetries: 0 });
    const got2 = await askCheck(client, data, parts, mask, 16000, spent);
    if (!got2) {
      console.error('report-draft check: no findings came back');
      await done(false, null);
      return json({ error: 'ai-incomplete' }, 200, origin);
    }
    const clean = (v: unknown, n: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
    const findings = got2.slice(0, 10)
      .map((f) => ({ ref: String(f.ref), where: parts.find((p) => p.ref === String(f.ref))!.where,
        quote: brandIn(clean(f.quote, 400), forName), issue: brandIn(clean(f.issue, 600), forName), fix: brandIn(clean(f.fix, 1200), forName) }))
      .filter((f) => f.issue);
    const result = { findings };
    await done(true, result);
    return json({ check: result, basis, left: got.left }, 200, origin);
  } catch (e) {
    const err = e as { status?: number; message?: string; error?: { error?: { type?: string; message?: string } } };
    const status = err.status;
    const type = err.error?.error?.type || '';
    const said = err.error?.error?.message || err.message || '';
    console.error('report-draft check: Claude API refused', status, type, said);
    await done(false, null);
    const slow = timedOut(e);
    if (slow) await markSlow(db, pressId, spent);
    const code = status === 401 || status === 403 ? 'ai-key'
      : status === 429 || status === 529 ? 'ai-busy'
      : /credit balance/i.test(said) ? 'ai-credit'
      : status === 404 || type === 'not_found_error' ? 'ai-model'
      : slow ? 'ai-slow' : 'ai-failed';
    return json({ error: code }, 200, origin);
  } finally {
    if (spent.length) await keepTokens(db, pressId, spent);
  }
}

/* The Next batch: Meta read as the caller where it may be, the press
   counted, Claude asked for up to six suggestions by structured output,
   and every number each quotes held to the figures sent. */
// deno-lint-ignore no-explicit-any
async function runNext(db: any, id: string, data: Record<string, unknown>, origin: string | null, forName: string, lang: string, auth: string) {
  const ads = (data.ads || []) as Record<string, unknown>[];
  const refs = ads.map((a) => String(a.ref));
  /* The press is counted before Meta is asked (review 2026-11-24): a
     refused or spent day never reads Meta for nothing. */
  const claim = await db.rpc('ai_next_claim', { p_report: id });
  if (claim.error) return json({ error: 'needs-update' }, 200, origin);
  const got = (claim.data || {}) as Record<string, unknown>;
  if (got.error) return json(got, 200, origin);
  const pressId = String(got.id || '');
  const done = (ok: boolean) => db.rpc('ai_draft_done', { p_id: pressId, p_ok: ok }).then(() => null, () => null);
  /* Meta's days (meta-import `daily`), asked as the caller: off, not
     linked or refused, the suggestions read the report alone, and the
     answer says why. */
  let source: Record<string, unknown> = { meta: false, ads: ads.length };
  const started = Date.now();
  try {
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/functions/v1/meta-import', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth, apikey: Deno.env.get('SUPABASE_ANON_KEY') || '' },
      body: JSON.stringify({ action: 'daily', report_id: id }), signal: AbortSignal.timeout(20000)
    });
    const m = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (res.ok && Array.isArray(m.ads)) {
      const daily: Record<string, unknown> = {};
      (m.ads as { row: string; days: unknown[] }[]).forEach((x) => { if (refs.includes(String(x.row))) daily[String(x.row)] = x.days; });
      data.meta_daily = { since: m.since, until: m.until, ads: daily };
      source = { meta: true, ads: Object.keys(daily).length, since: m.since, until: m.until, read_at: m.read_at };
    } else source = { meta: false, ads: ads.length, why: String(m.error || 'meta-failed') };
  } catch (e) {
    console.error('report-draft next: meta-import not read', String(e));
    source = { meta: false, ads: ads.length, why: 'meta-failed' };
  }


  const str = (d: string) => ({ type: 'string', description: d });
  const schema = { type: 'object', additionalProperties: false, required: ['suggestions'], properties: {
    suggestions: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['kind', 'ref', 'title', 'evidence', 'plan', 'why', 'points'],
      properties: { kind: { type: 'string', enum: NEXT_KINDS }, ref: { type: 'string', enum: refs.concat(['']) },
        title: str('What to make, at most 10 words'), evidence: str('The supporting figures, one line'),
        plan: str('What we will do, one short sentence for the client'), why: str('The reason, one short phrase for the client'),
        points: { type: 'array', items: str('One step, one sentence') } } } } } };
  const spent: Anthropic.Message[] = [];
  try {
    const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY'), maxRetries: 0 });
    const res = await client.messages.create({
      model: secret('REPORT_DRAFT_MODEL'),
      max_tokens: 12000,
      system: NEXT + '\n\n' + AVOID + (lang === 'zh' ? ZH.replace(/every field/, 'every suggestion') : ''),
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: (lang === 'zh' ? ZH_ASK : '') + 'Suggest the next batch for this report. Its figures follow as JSON.\n\n' + JSON.stringify(data) }]
    } as Anthropic.MessageCreateParamsNonStreaming, { timeout: Math.max(5000, AI_TIMEOUT - (Date.now() - started)) });
    spent.push(res);
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.type === 'text' ? b.text : '').join('');
    let ans: Record<string, unknown> | null = null;
    try { ans = JSON.parse(text); } catch { ans = null; }
    if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens' || !ans || !Array.isArray(ans.suggestions)) {
      console.error('report-draft next: no suggestions came back', res.stop_reason);
      await done(false);
      return json({ error: 'ai-incomplete' }, 200, origin);
    }
    /* The refs are ids, never figures: their digits are not counted. */
    const known = numbersOf(JSON.parse(JSON.stringify(data, (k, v) => k === 'ref' ? undefined : v)));
    const line = (v: unknown, n: number) => plainFigures(brandIn(String(v ?? '').replace(/\s+/g, ' ').trim(), forName)).slice(0, n);
    let dropped = 0;
    const seen = new Set<string>();
    const items = (ans.suggestions as Record<string, unknown>[]).map((x) => {
      const kind = String(x.kind), ref = refs.includes(String(x.ref)) ? String(x.ref) : '';
      if (NEXT_KINDS.indexOf(kind) < 0) return null;
      if (ref && seen.has(ref)) return null;
      const title = line(x.title, 120), evidence = line(x.evidence, 300), plan = line(x.plan, 200), why = line(x.why, 160);
      if (!title || ![title, evidence, plan, why].every((t) => quotesOnly(t, known))) { dropped++; return null; }
      const points = (Array.isArray(x.points) ? x.points : []).map((p) => line(p, 300)).filter((p) => {
        if (!p) return false;
        if (quotesOnly(p, known)) return true;
        dropped++; return false;
      }).slice(0, 3);
      if (!points.length) return null;
      if (ref) seen.add(ref);
      return { kind, row: ref || null, title, evidence, plan, why, points };
    }).filter(Boolean).slice(0, 6);
    if (dropped) console.log('report-draft next: left out', dropped, 'quoting a figure the data does not hold');
    if (!items.length) { await done(false); return json({ error: 'ai-incomplete' }, 200, origin); }
    await done(true);
    return json({ next: { items, source, dropped }, left: got.left }, 200, origin);
  } catch (e) {
    const err = e as { status?: number; message?: string; error?: { error?: { type?: string; message?: string } } };
    const status = err.status;
    const type = err.error?.error?.type || '';
    const said = err.error?.error?.message || err.message || '';
    console.error('report-draft next: Claude API refused', status, type, said);
    await done(false);
    const slow = timedOut(e);
    if (slow) await markSlow(db, pressId, spent);
    const code = status === 401 || status === 403 ? 'ai-key'
      : status === 429 || status === 529 ? 'ai-busy'
      : /credit balance/i.test(said) ? 'ai-credit'
      : status === 404 || type === 'not_found_error' ? 'ai-model'
      : slow ? 'ai-slow' : 'ai-failed';
    return json({ error: code }, 200, origin);
  } finally {
    if (spent.length) await keepTokens(db, pressId, spent);
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);

  const missing = ['ANTHROPIC_API_KEY', 'REPORT_DRAFT_MODEL'].filter((k) => !secret(k));
  if (missing.length) return json({ error: 'ai-not-set-up', missing }, 200, origin);

  const body = await req.json().catch(() => ({}));
  const id = String(body && body.report_id || '');
  const check = body && body.mode === 'check';
  const next = body && body.mode === 'next';
  /* What the team knows and the figures cannot show: reasons, changes made,
     the goal, next month's budget. Typed on the page, never stored. */
  /* The language the client reads: English, or Chinese written as Chinese. */
  const lang = body && body.lang === 'zh' ? 'zh' : 'en';
  const notes = String(body && body.notes || '').replace(/\r/g, '').trim().slice(0, 2000);
  /* The accounts report names the platforms and top posts its Commentary
     step shows, so the draft answers for exactly those. */
  const wantPlat = Array.isArray(body && body.platforms) ? (body.platforms as unknown[]).map(String).slice(0, 20) : [];
  const wantPost = Array.isArray(body && body.posts) ? (body.posts as unknown[]).map(String).slice(0, 60) : [];
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad-request' }, 400, origin);

  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: auth } } });

  const may = await db.rpc('allowed', { p_section: 'reports', p_level: 'work' });
  if (may.error || may.data !== true) return json({ error: 'denied' }, 200, origin);

  const rep = await db.from('sm_reports')
    .select('id, kind, status, period_start, period_end, first_month, ads_totals, client_id, intro, insights, brand_name, brand_id')
    .eq('id', id).maybeSingle();
  if (rep.error || !rep.data) return json({ error: 'not-found' }, 200, origin);
  const r = rep.data as Record<string, unknown>;
  if (check ? r.status !== 'draft' && r.status !== 'review' : r.status !== 'draft') {
    return json({ error: check ? 'not-open' : 'not-draft' }, 200, origin);
  }
  const kind = r.kind === 'ads' ? 'ads' : 'social';

  /* The currency follows the client's market, as the page's money does. */
  const cl = await db.from('clients').select('market, name').eq('id', r.client_id as string).maybeSingle();
  const crow = (cl.data || {}) as Record<string, unknown>;
  const currency = String(crow.market || '').toUpperCase() === 'SG' ? 'SGD' : 'MYR';
  /* The client's name never leaves: wherever the team's words carry it (or
     a white-label report's brand), it reads as {brand}, and the answer's
     {brand} is filled with the name the report is for once it is back. */
  const cname = String(crow.name || '').trim();
  const bname = String(r.brand_name || '').trim();
  const forName = bname || cname;
  const mask = (s: string) => [bname, cname].filter((n) => n.length > 1).reduce((t, n) =>
    t.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '{brand}'), s);
  /* No contact detail leaves (audit 2026-11-15): an email address or a
     phone number the team typed into an account's words, an audience or a
     caption is masked, as brand-analysis masks it. */
  const scrub = (s: string) => s
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\+?\(?\d[\d\s().-]{6,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[number]' : m));
  const hide = (s: string) => scrub(mask(s));
  /* A white-label brand's report (audit 2026-11-15) reads only that brand's
     earlier commentary, and the client's own reads only the client's own:
     another brand's words would carry its name unmasked. */
  const brandId = r.brand_id ? String(r.brand_id) : null;

  const data: Record<string, unknown> = { kind, period: { start: r.period_start, end: r.period_end }, currency };
  const targets: { platforms: string[]; posts: string[] } = { platforms: [], posts: [] };
  /* The team's notes carry what a colleague typed, a number or an email
     too, so they are hidden as every other typed word is (review
     2026-11-24). */
  if (notes) data.team_notes = hide(notes);

  /* The client's latest confirmed brand analysis (2026-10-10): its
     positioning, audiences and pillars, masked as the rest; none where no
     analysis is confirmed or the database is older. */
  /* A white-label brand's report takes none (audit 2026-11-15): the
     analysis is the partner's own brand, never the brand the report covers. */
  const ba = brandId ? { error: null, data: null }
    : await db.rpc('brand_analysis_brief', { p_client: r.client_id as string });
  // deno-lint-ignore no-explicit-any
  const maskDeep = (v: any): any => typeof v === 'string' ? mask(v).slice(0, 800)
    : Array.isArray(v) ? v.slice(0, 6).map(maskDeep)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x)])) : v;
  const brandAnalysis = !ba.error && ba.data && typeof ba.data === 'object' ? maskDeep(ba.data) : null;
  if (brandAnalysis && !check) data.brand_analysis = brandAnalysis;

  /* Last period's commentary, so this month follows up on what was said. */
  const keys = FIELDS[kind].map(([k]) => k);
  const prevQ = db.from('sm_reports')
    .select('period_start, period_end, intro, insights')
    .eq('client_id', r.client_id as string).eq('kind', r.kind as string);
  const prev = check ? { error: null, data: null } : await (brandId ? prevQ.eq('brand_id', brandId) : prevQ.is('brand_id', null))
    .neq('status', 'draft').lt('period_end', r.period_start as string)
    .order('period_end', { ascending: false }).limit(1).maybeSingle();
  if (!prev.error && prev.data) {
    const p = prev.data as Record<string, unknown>;
    const ins = (p.insights || {}) as Record<string, unknown>;
    const said: Record<string, string> = {};
    keys.forEach((k) => {
      const v = k === 'intro' ? [p.intro, ins.executive_summary].filter(Boolean).join('\n\n') : ins[k];
      if (typeof v === 'string' && v.trim()) said[k] = mask(v.trim()).slice(0, 1500);
    });
    if (Object.keys(said).length) data.last_period_commentary = { start: p.period_start, end: p.period_end, ...said };
  }
  if (kind === 'ads') {
    const ads = await db.from('sm_report_ads')
      .select('id, name, objective, result_label, audience, starts_on, ends_on, results, reach, impressions, spend, ctr, cpr, hook_rate, hold_rate, avg_play, age, retention, platform, ad_error, purchase_value')
      .eq('report_id', id).order('position', { ascending: true });
    if (ads.error) return json({ error: 'not-found' }, 200, origin);
    if (!(ads.data || []).length) return json({ error: 'no-ads' }, 200, origin);
    const t = (r.ads_totals || {}) as Record<string, unknown>;
    data.first_month = !!r.first_month;
    data.account = { reach: num(t.reach), impressions: num(t.impressions), spend: num(t.spend) };
    // Two ad accounts or more (2026-11-17): impressions and spend are their
    // sum, and reach is each account's own, never added across accounts.
    const accts = (t.accounts || {}) as Record<string, Record<string, unknown>>;
    if (Object.keys(accts).length > 1) {
      data.account = { impressions: num(t.impressions), spend: num(t.spend),
        by_ad_account: Object.keys(accts).map((k) => ({ reach: num(accts[k].reach), impressions: num(accts[k].impressions), spend: num(accts[k].spend) })) };
    }
    if (!r.first_month && t.prev_start) {
      data.previous = { start: t.prev_start, end: t.prev_end, reach: num(t.prev_reach),
        impressions: num(t.prev_impressions), spend: num(t.prev_spend), by_objective: t.prev_groups || null };
    }
    // Meta and TikTok in one report (2026-10-05): each platform's figures
    // apart, since reach is never added across platforms.
    const tk = (t.tiktok || {}) as Record<string, unknown>;
    if ((ads.data as Record<string, unknown>[]).some((a) => a.platform === 'tiktok')) {
      data.account = { meta: data.account, tiktok: { reach: num(tk.reach), impressions: num(tk.impressions), spend: num(tk.spend) } };
      if (data.previous) {
        data.previous = { ...data.previous as Record<string, unknown>,
          tiktok: { reach: num(tk.prev_reach), impressions: num(tk.prev_impressions), spend: num(tk.prev_spend) } };
      }
    }
    /* Each ad's place by cost per result among its platform, objective and
       result type, worked out here so neither the draft nor the check
       counts it (the user, 2026-10-09). */
    const adRows = ads.data as Record<string, unknown>[];
    const cprOf = (a: Record<string, unknown>) => num(a.cpr) ?? (num(a.spend) !== null && num(a.results) ? num(a.spend)! / num(a.results)! : null);
    /* An ad that brought nothing carries no result type: it is counted with
       the one its objective's other ads count (2026-11-13). */
    const labelOf = (a: Record<string, unknown>) => {
      if (a.result_label) return String(a.result_label);
      const ls = Array.from(new Set(adRows.filter((b) => b.result_label && (b.platform || 'meta') === (a.platform || 'meta') && b.objective === a.objective).map((b) => String(b.result_label))));
      return ls.length === 1 ? ls[0] : '';
    };
    const groupOf = (a: Record<string, unknown>) => [a.platform || 'meta', a.objective || '', labelOf(a)].join('|');
    /* An ad the team marked (2026-10-16, `ad_error`) is never ranked, as
       the PDF leaves it out; its reason stays with the team. */
    const marked = (a: Record<string, unknown>) => !!String(a.ad_error || '').trim();
    /* The objective's own cost per result (its spend over its results, the
       marked ads left out), so a shortfall is read against the objective,
       never against its best ad (the user, 2026-10-16). */
    /* Every ad that spent counts, a result left empty as none: an ad that
       spent and brought nothing is part of what the objective cost
       (2026-11-13: Example Stone's Leads read S$11.62 a lead, not S$12.19,
       with two ads that brought no lead left out). */
    const groupAvg = (a: Record<string, unknown>) => {
      const g = adRows.filter((b) => !marked(b) && groupOf(b) === groupOf(a) && num(b.spend) !== null);
      const res = g.reduce((t, b) => t + (num(b.results) || 0), 0), sp = g.reduce((t, b) => t + num(b.spend)!, 0);
      return g.length > 1 && res ? Math.round(sp / res * 100) / 100 : null;
    };
    /* The period's own figures by objective, every ad included as the
       report's Results by objective adds them, so the summary never works
       one out (2026-11-13). */
    const byObjective: Record<string, Record<string, unknown>> = {};
    adRows.forEach((a) => {
      const k = [a.platform || 'meta', a.objective || '', labelOf(a)].join(' · ');
      const o = byObjective[k] || (byObjective[k] = { spend: 0, results: 0 });
      o.spend = Math.round(((o.spend as number) + (num(a.spend) || 0)) * 100) / 100;
      o.results = (o.results as number) + (num(a.results) || 0);
    });
    Object.values(byObjective).forEach((o) => {
      o.cost_per_result = (o.results as number) ? Math.round((o.spend as number) / (o.results as number) * 100) / 100 : null;
    });
    data.by_objective = byObjective;
    const rankAd = (a: Record<string, unknown>) => {
      const mine = cprOf(a);
      const peers = adRows.filter((b) => !marked(b) && groupOf(b) === groupOf(a) && num(b.results) && cprOf(b) !== null);
      if (marked(a)) return { cost_rank: null, ads_in_group: peers.length, not_ranked: true };
      if (mine === null || !num(a.results)) return { cost_rank: null, ads_in_group: peers.length };
      return { cost_rank: 1 + peers.filter((b) => cprOf(b)! < mine - 0.0001).length, ads_in_group: peers.length,
        group_cost_per_result: groupAvg(a) };
    };
    /* A Sales ad's ROAS, purchase value over amount spent, both as Meta
       reports them (2026-10-25), and its place by ROAS among its platform's
       Sales ads holding one, highest first, worked out here as cost_rank is. */
    const roasOf = (a: Record<string, unknown>) => a.objective === 'sales' && num(a.purchase_value) !== null && num(a.spend)
      ? Math.round(num(a.purchase_value)! / num(a.spend)! * 100) / 100 : null;
    const roasRank = (a: Record<string, unknown>) => {
      const mine = roasOf(a);
      if (mine === null || marked(a)) return {};
      const peers = adRows.filter((b) => !marked(b) && (b.platform || 'meta') === (a.platform || 'meta') && roasOf(b) !== null);
      return { purchase_value: num(a.purchase_value), roas: mine, roas_rank: 1 + peers.filter((b) => roasOf(b)! > mine).length, ads_with_roas: peers.length };
    };
    data.ads = adRows.map((a) => ({
      ...rankAd(a), ...roasRank(a), ...(next ? { ref: a.id } : {}),
      ad: mask(adName(a.name)), platform: a.platform === 'tiktok' ? 'TikTok' : 'Meta', objective: a.objective, result: a.result_label,
      audience: typeof a.audience === 'string' ? hide(a.audience) : a.audience,
      ran: a.starts_on ? [a.starts_on, a.ends_on] : null,
      results: num(a.results), reach: num(a.reach), impressions: num(a.impressions), spend: num(a.spend),
      ctr_pct: num(a.ctr), cost_per_result: num(a.cpr) ?? (num(a.spend) !== null && num(a.results) ? Math.round(num(a.spend)! / num(a.results)! * 100) / 100 : null),
      hook_rate_pct: num(a.hook_rate), hold_rate_pct: num(a.hold_rate), avg_play_s: num(a.avg_play),
      age_split_pct: a.age && Object.keys(a.age as object).length ? a.age : null,
      retention_pct: a.retention && Object.keys(a.retention as object).length ? a.retention : null
    }));
  } else {
    const pf = await db.from('sm_report_platforms').select('*').eq('report_id', id);
    const ps = await db.from('sm_report_posts')
      .select('id, platform_id, posted_on, title, caption, content_type, views, reach, impressions, interactions, engagements, likes, comments, shares, saves')
      .eq('report_id', id).order('position', { ascending: true });
    if (pf.error || ps.error) return json({ error: 'not-found' }, 200, origin);
    if (!(ps.data || []).length) return json({ error: 'no-posts' }, 200, origin);
    /* An account's figures without its handle or notes. Its words (summary,
       worked, improve, actions, the metric notes the PDF prints, its group
       and platform name) are masked as a post's are; growth_reason, the
       team's own reason for overriding the follower growth, never leaves
       (audit 2026-11-15). */
    data.accounts = (pf.data as Record<string, unknown>[]).map((p) => {
      const out: Record<string, unknown> = {};
      Object.keys(p).forEach((k) => {
        if (/^(id|report_id|handle|account_name|name|url|notes?|reason|growth_reason|created_at|position)$/.test(k)) return;
        if (p[k] !== null && p[k] !== '') out[k] = typeof p[k] === 'string' ? hide(p[k] as string) : p[k];
      });
      out.ref = p.id;
      out.platform = p.group_label ? hide(String(p.group_label)) : p.platform;
      return out;
    });
    /* Each post's place on its own platform by views and by engagements,
       worked out here so neither the draft nor the check counts it (the
       user, 2026-10-09: a draft said second where the figures say third). */
    const postRows = ps.data as Record<string, unknown>[];
    const engOf = (p: Record<string, unknown>) => num(p.engagements) ?? num(p.interactions);
    const placeOf = (p: Record<string, unknown>, f: (x: Record<string, unknown>) => number | null) => {
      const mine = f(p);
      if (mine === null) return null;
      return 1 + postRows.filter((q) => q.platform_id === p.platform_id && (f(q) ?? -1) > mine).length;
    };
    data.posts = postRows.map((p) => {
      const out: Record<string, unknown> = {
        rank_views: placeOf(p, (x) => num(x.views)), rank_engagements: placeOf(p, engOf),
        posts_on_platform: postRows.filter((q) => q.platform_id === p.platform_id).length
      };
      Object.keys(p).forEach((k) => {
        if (k === 'id' || p[k] === null || p[k] === '') return;
        const v = typeof p[k] === 'string' ? hide(p[k] as string) : p[k];
        out[k === 'platform_id' ? 'account_ref' : k] = k === 'caption' ? String(v).slice(0, 800) : v;
      });
      out.ref = p.id;
      return out;
    });
    const platIds = new Set((pf.data as Record<string, unknown>[]).map((p) => String(p.id)));
    const postIds = new Set((ps.data as Record<string, unknown>[]).map((p) => String(p.id)));
    targets.platforms = wantPlat.filter((x) => platIds.has(x));
    targets.posts = wantPost.filter((x) => postIds.has(x));
    data.platforms_to_write = targets.platforms;
    data.posts_to_remark = targets.posts;
  }

  if (check) return held(runCheck(db, id, kind, r, data, mask, origin, forName), origin);
  if (next) {
    if (kind !== 'ads') return json({ error: 'wrong-kind' }, 200, origin);
    return held(runNext(db, id, data, origin, forName, lang, auth), origin);
  }

  const fields = kind === 'ads' ? FIELDS.ads : [FIELDS.social[0]];
  const str = (d: string) => ({ type: 'string', description: d });
  const properties: Record<string, unknown> = Object.fromEntries(fields.map(([k, d]) => [k, str(d)]));
  if (kind !== 'ads' && targets.platforms.length) {
    properties.platforms = { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['ref', 'summary', 'worked', 'improve', 'actions'],
      properties: { ref: { type: 'string', enum: targets.platforms }, summary: str('One sentence'), worked: str('What worked, one point a line'),
        improve: str('Areas to improve, one point a line'), actions: str('Focus for next month: the content we will plan, one point a line') } } };
  }
  if (kind !== 'ads' && targets.posts.length) {
    properties.posts = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ref', 'remark'],
      properties: { ref: { type: 'string', enum: targets.posts }, remark: str('Why the post stood out, one or two sentences') } } };
  }
  const schema = { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };

  /* Every press is counted by the database once the report has something
     to draft from and before Claude is asked: a report has one draft and
     drafting it again is an admin's (5 a report in 24 hours); 20 a
     colleague and 60 the team in 24 hours. A press that fails is marked
     failed and not counted. */
  const claim = await db.rpc('ai_draft_claim', { p_report: id });
  if (claim.error) return json({ error: 'needs-update' }, 200, origin);
  const got = (claim.data || {}) as Record<string, unknown>;
  if (got.error) return json(got, 200, origin);
  const pressId = String(got.id || '');
  const done = (ok: boolean) => db.rpc('ai_draft_done', { p_id: pressId, p_ok: ok }).then(() => null, () => null);

  const started = Date.now();
  const spent: Anthropic.Message[] = [];
  return held((async () => { try {
    const client = new Anthropic({ apiKey: secret('ANTHROPIC_API_KEY'), maxRetries: 0 });
    /* Each ask within what is left of the press's time, never a fresh
       limit of its own, so a re-ask or the self-check never outruns the
       function (the review of 2026-11-25). */
    const left = () => Math.max(5000, AI_TIMEOUT - (Date.now() - started));
    /* The answer is held to the schema by structured output, never a forced
       tool call: newer models refuse `tool_choice` of type tool. The model
       may think first, so the budget leaves room for that. */
    const ask = (again: boolean) => client.messages.create({
      model: secret('REPORT_DRAFT_MODEL'),
      max_tokens: 16000,
      system: (lang === 'zh' ? ZH_ASK + '\n\n' : '') + (kind === 'ads' ? SYSTEM : SOCIAL_SYSTEM) + SHARED + (lang === 'zh' ? ZH : ''),
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: (again ? 'The last answer was written in English. ' : '') + (lang === 'zh' ? ZH_ASK : '') + 'Draft the commentary for this report. The report\'s figures follow as JSON, with the team\'s notes (team_notes), last period\'s commentary (last_period_commentary), and for an accounts report the platforms to write for (platforms_to_write) and the posts to remark on (posts_to_remark), where there are any.\n\n' + JSON.stringify(data) }]
    } as Anthropic.MessageCreateParamsNonStreaming, { timeout: left() });
    let res = await ask(false);
    spent.push(res);
    /* A 中文 press that came back in English is asked once more, inside the
       same press and its time (2026-11-17). */
    if (lang === 'zh' && res.stop_reason === 'end_turn') {
      const t0 = res.content.filter((b) => b.type === 'text').map((b) => b.type === 'text' ? b.text : '').join('');
      if (!readsChinese(t0) && Date.now() - started < 60000) { res = await ask(true); spent.push(res); }
    }
    if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') {
      console.error('report-draft: answer stopped short', res.stop_reason);
      await done(false);
      return json({ error: 'ai-incomplete' }, 200, origin);
    }
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.type === 'text' ? b.text : '').join('');
    let draft: Record<string, unknown> | null = null;
    try { draft = JSON.parse(text); } catch { draft = null; }
    if (!draft || typeof draft !== 'object') {
      console.error('report-draft: no draft in the answer', res.stop_reason);
      await done(false);
      return json({ error: 'ai-incomplete' }, 200, origin);
    }
    const clean = (v: unknown) => brandIn(String(v ?? '').replace(/\r/g, '').trim(), forName);
    const out: Record<string, unknown> = {};
    for (const [k] of fields) {
      if (typeof draft[k] !== 'string') { await done(false); return json({ error: 'ai-incomplete' }, 200, origin); }
      out[k] = clean(draft[k]);
    }
    if (Array.isArray(draft.platforms)) {
      out.platforms = (draft.platforms as Record<string, unknown>[]).filter((x) => targets.platforms.includes(String(x.ref)))
        .map((x) => ({ ref: String(x.ref), summary: clean(x.summary), worked: clean(x.worked), improve: clean(x.improve), actions: clean(x.actions) }));
    }
    if (Array.isArray(draft.posts)) {
      out.posts = (draft.posts as Record<string, unknown>[]).filter((x) => targets.posts.includes(String(x.ref)))
        .map((x) => ({ ref: String(x.ref), remark: clean(x.remark) }));
    }
    /* The draft is read by the figures check before it is handed over, and
       what the check would flag is put right in it, so a draft and its check
       agree (the user, 2026-10-09). Part of the same press, never one of the
       day's checks; skipped where the draft itself took long, so the press
       stays inside the function's time. Then the words that colour a figure
       are taken out wherever they still stand. */
    const parts: { ref: string; where: string; text: string }[] = [];
    const put = (ref: string, where: string, v: unknown) => { const t = String(v ?? '').trim(); if (t) parts.push({ ref, where, text: t }); };
    for (const [k] of fields) put(k, LABEL[k] || k, out[k]);
    ((out.platforms || []) as Record<string, string>[]).forEach((pl) => PLAT.forEach(([k, w]) => put('p:' + pl.ref + ':' + k, w, pl[k])));
    ((out.posts || []) as Record<string, string>[]).forEach((pp) => put('n:' + pp.ref, 'Top post', pp.remark));
    let fixed = 0;
    if (parts.length && Date.now() - started < 70000) {
      const found = await askCheck(client, data, parts, mask, 8000, spent, left()).catch((e) => { console.error('report-draft: self-check failed', String(e)); return null; });
      (found || []).forEach((f) => {
        const ref = String(f.ref), quote = brandIn(String(f.quote ?? '').trim(), forName), fix = brandIn(String(f.fix ?? '').trim(), forName);
        if (!quote) return;
        const swap = (t: string) => {
          if (t.indexOf(quote) < 0) return t;
          fixed++;
          const u = t.replace(quote, fix);
          return fix ? u : u.replace(/[ \t]{2,}/g, ' ').replace(/ ([,.;:，。；：])/g, '$1');
        };
        let m: RegExpExecArray | null;
        if ((m = /^p:(.+):(summary|worked|improve|actions)$/.exec(ref))) {
          const pl = ((out.platforms || []) as Record<string, string>[]).find((x) => x.ref === m![1]);
          if (pl) pl[m[2]] = swap(pl[m[2]]);
        } else if ((m = /^n:(.+)$/.exec(ref))) {
          const pp = ((out.posts || []) as Record<string, string>[]).find((x) => x.ref === m![1]);
          if (pp) pp.remark = swap(pp.remark);
        } else if (typeof out[ref] === 'string') out[ref] = swap(out[ref] as string);
      });
    }
    for (const [k] of fields) out[k] = plainFigures(String(out[k]));
    ((out.platforms || []) as Record<string, string>[]).forEach((pl) => PLAT.forEach(([k]) => { pl[k] = plainFigures(pl[k]); }));
    ((out.posts || []) as Record<string, string>[]).forEach((pp) => { pp.remark = plainFigures(pp.remark); });
    if (fixed) console.log('report-draft: the self-check put right', fixed, 'points');
    await done(true);
    return json({ draft: out, left: got.left }, 200, origin);
  } catch (e) {
    /* The API's own type and message go to the function's log (never the
       key, which the SDK does not echo), so a refusal can be named. */
    const err = e as { status?: number; message?: string; error?: { error?: { type?: string; message?: string } } };
    const status = err.status;
    const type = err.error?.error?.type || '';
    const said = err.error?.error?.message || err.message || '';
    console.error('report-draft: Claude API refused', status, type, said);
    await done(false);
    const slow = timedOut(e);
    if (slow) await markSlow(db, pressId, spent);
    const code = status === 401 || status === 403 ? 'ai-key'
      : status === 429 || status === 529 ? 'ai-busy'
      : /credit balance/i.test(said) ? 'ai-credit'
      : status === 404 || type === 'not_found_error' ? 'ai-model'
      : slow ? 'ai-slow' : 'ai-failed';
    return json({ error: code }, 200, origin);
  } finally {
    if (spent.length) await keepTokens(db, pressId, spent);
  } })(), origin);
});

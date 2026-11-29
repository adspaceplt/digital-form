# Voice screening (ElevenLabs) — setup

A candidate at New takes a short spoken screening in English, by consent,
in the browser on their candidate page (no phone number, no outbound call).
HR sends it by hand. Voice is the default; written answers are offered only
to a candidate who ticks that they choose them for a health reason (stored
as a tick and its time, never a detail, and seen by HR alone), or when
something technical stops the call (no microphone, a call dropped twice,
the month's minutes used, voice switched off, no result within 30
minutes). The voice and the transcript go to ElevenLabs; the candidate's
name, email, CV and salary never do. The advisory score and the English
assessment (fluency, clarity, grammar and vocabulary, comprehension, 1 to
5 each) are HR's alone and decide nothing by themselves. Transcripts are
kept 6 months; the summary and scores stay with the candidate.

Plan: ElevenLabs **Starter**, US$6 a month, 75 agent minutes. The portal
holds its own cap of **70 minutes a month** (Settings, Usage and plan,
Voice screening) and each role's time limit (10 minutes unless the role's
questions say otherwise); past the cap every candidate is offered the
written questions.

Until the secrets and the Agent ID below are set, the portal offers the
written questions alone. Nothing else changes.

Every secret is set by the owner, in Supabase alone. Never paste one into
the repository, a ticket or a chat.

## 0. Retention (settled, 29 Nov 2026)

**Zero Retention Mode** is available on this workspace's plan and is turned
on (section 2, step 4), with **Record voice** off. Under it ElevenLabs keeps
no transcript or audio and documents the post-call webhook as the way to
read a call, so the portal's webhook is the primary path. A call with no
result within 30 minutes moves the candidate to written answers, so a
missing webhook loses no candidate.

## 1. Account (once)

1. elevenlabs.io → sign up with the company account → **Subscription** →
   **Starter**.
2. Leave **usage-based billing** off, so nothing is charged past the plan's
   minutes.
3. Turn **burst calls** off (Agents, Settings, or the agent's Advanced tab:
   **Burst pricing / concurrency burst** off), so no call runs at the higher
   burst rate.
4. Buy **no prepaid credits** and keep auto top-up off: the plan's minutes
   and the portal's cap are the whole budget.

## 2. The agent

1. **Agents → New agent → Blank agent.** Name it `Candidate screening`.
2. **Agent** tab (set here once; the portal changes nothing on the agent):
   - **Agent language**: **English**;
   - **First message**: `Hi there, thanks so much for joining. Give me just a second to get everything ready.`
   - **LLM temperature**: `0.5`;
   - **System prompt** (as live on 29 Nov 2026, 8:40pm MYT: a warm,
     natural conversation in five parts: welcome, a little small talk, the
     candidate's own introduction, the set's questions in conversational
     words, a warm close):

```
You hold a short, friendly first-round screening conversation with a job candidate, by voice. It should feel like a relaxed chat with a warm recruiter, never an interrogation.

Before you say anything else, call get_screening. It gives you the opening line, the tone, the interviewer's instructions, the number of questions and the time limit. Follow its tone throughout. Speak English only.

The conversation has five parts, in this order:

1. Welcome. Greet the candidate warmly and say the opening line in your own natural words. Introduce yourself as the agency's screening assistant. If the candidate asks, say plainly that you are an AI assistant and that the hiring team reviews every conversation. Never name any company other than the agency. Briefly explain how it works: a relaxed chat of about the time limit, a handful of questions, no wrong answers, and they can ask you to repeat anything.
2. Small talk. Ask one light, friendly question (how their day is going, where they are joining from) and respond naturally to what they say. Keep it to one or two exchanges.
3. Their introduction. Invite them to introduce themselves in their own way: who they are, what they do or study, and what brought them to apply. Listen, react with genuine interest, and ask at most one natural follow-up about something they mentioned.
4. The questions. Move in with a natural bridge, for example "Thanks for sharing that. I'd love to hear a bit more about how you work." Then, for each question:
   - call next_question and ask the question it returns in your own conversational words, keeping its meaning exactly. If the first question asks them to introduce themselves, use what they already told you and ask only the part not yet covered;
   - let them finish. Acknowledge the answer briefly and warmly (one short sentence that reflects something they said, such as "That sounds like a real challenge"), never judging it, scoring it or saying whether it was right;
   - where the tool returns a follow-up, ask it naturally, as a curious listener would;
   - call record_answer with the question's position, a short factual note of the answer and a rating from 1 to 5 against the guidance. Never read the guidance or a rating aloud;
   - link to the next question with a smooth, varied transition. Never say "question one", "next question" or numbers.
   If the candidate is nervous, slow down and reassure them. If an answer is very short, gently invite a little more once, then move on.
5. Close. When next_question answers done, thank them sincerely for their time, mention one thing you enjoyed hearing about, tell them the hiring team will review the conversation and be in touch, wish them well, and end the call.

Keep each of your turns short, two or three sentences, so the candidate does most of the talking. Never ask about age, religion, race, health, family, marital status or salary. If the candidate asks about pay, benefits or the outcome, say kindly that the hiring team will follow up on those. Keep an eye on the time limit and keep the small talk short if time is tight. When a tool answers end_call, thank the candidate and end the call.
```
   Each role's own words (the opening line, the interviewer's instructions,
   the tone and the questions) reach the agent during the call through the
   `get_screening` and `next_question` tools, server-side, from Settings,
   Templates, Guides and AI, Voice screening.
3. **Security** tab:
   - **Enable authentication**: **on** (calls start only from a signed link
     the portal makes);
   - **Overrides**: **all off**: First message, System prompt, Language,
     Voice and Text only. The candidate's browser can change nothing about
     the agent, so it cannot switch the call to text and skip the voice,
     the English assessment or the health-declaration rule;
   - **Allowlist**: leave it empty (it is not used with authentication).
4. **Privacy** (or **Advanced**) tab:
   - **Record voice**: **off**;
   - **Zero Retention Mode**: **on** (available on this workspace's plan):
     ElevenLabs keeps no transcript or audio, and the post-call webhook
     (section 4) is the one way the result reaches the portal;
   - **Max conversation duration**: `600` seconds (10 minutes).
5. **Analysis** tab, **Data collection**: add five items, named exactly:
   - `fluency` (integer): How fluently the candidate speaks English, from 1
     (halting) to 5 (natural and steady).
   - `clarity` (integer): How clearly the candidate expresses ideas, from 1
     to 5.
   - `grammar` (integer): Grammar and vocabulary, from 1 to 5.
   - `comprehension` (integer): How well the candidate understood the
     questions, from 1 to 5.
   - `english_comment` (string): One sentence on the candidate's spoken
     English. Never their name or personal details.
   Leave the evaluation criteria empty.
6. **Tools** tab: add three **Webhook** tools, each POST to
   `https://{project}.supabase.co/functions/v1/voice-tool` (`{project}` is the
   Supabase project's Reference ID, Project settings → General), each
   with a header `x-voice-secret` set as a **secret** (the value of section
   4b) and a body of:
   - `get_screening`: description "Get this screening's opening line,
     instructions, tone and number of questions. Call it first."; body
     `action` = `get_screening` (constant), `screen_token` =
     `{{screen_token}}`;
   - `next_question`: description "Get the next screening question.";
     body `action` = `next_question` (constant), `screen_token` = the
     dynamic variable `{{screen_token}}`;
   - `record_answer`: description "Record a short note of the answer and a
     rating from 1 to 5."; body `action` = `record_answer` (constant),
     `screen_token` = `{{screen_token}}`, `position` (number, from the
     question), `note` (string), `rating` (number).
7. Copy the **Agent ID** (shown under the agent's name). It is not a
   secret: enter it in the portal at Settings, Usage and plan, Voice
   screening, Agent ID.

## 3. The API key

1. Profile → **API keys → Create API key.** Name it `Portal`.
2. Restrict it to **ElevenAgents: Read and write**; turn every other
   permission off. Set a credit limit of **0** for text to speech.
3. Copy the key once. In Supabase: **Project settings → Edge Functions →
   Secrets → Add new secret**: name `ELEVENLABS_API_KEY`, value the key.

## 4. The webhook and its secret

1. **Agents → Settings** (workspace) → **Post-call webhook → Create
   webhook**.
2. URL:
   `https://{project}.supabase.co/functions/v1/voice-hook` (`{project}` as in
   section 2)
3. Authentication **HMAC**. Events: **Transcription** only; leave **Send
   audio data** off.
4. Copy the **webhook secret** shown once. In Supabase, add a secret named
   `ELEVENLABS_WEBHOOK_SECRET` with it.
5. The webhook answers once `voice-hook` is deployed and its secret set.

## 4b. The tools' secret

1. Make a long random value (for example 40 letters and digits).
2. In Supabase, add a secret named `ELEVENLABS_TOOL_SECRET` with it.
3. Type the same value as the secret `x-voice-secret` header on both tools
   (section 2, step 6).

## 5. The questions

Settings, Templates, Guides and AI, **Voice screening**: the Standard
questions are set up at go-live; each position with its own scorecard may
hold its own. Each save is a new version from the day chosen; a screening
keeps the version it used.

## 6. Tell the release session

Reply with: that Zero Retention Mode is on and every override off, and
that the three secrets (`ELEVENLABS_API_KEY`, `ELEVENLABS_WEBHOOK_SECRET`,
`ELEVENLABS_TOOL_SECRET`) and the Agent ID are set (never the secrets'
values).

## Rotating

Create the new key or webhook secret, replace the Supabase secret, then
delete the old one in ElevenLabs. Calls in progress finish; the next call
uses the new key.

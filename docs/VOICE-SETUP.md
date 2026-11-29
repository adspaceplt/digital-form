# Voice screening (ElevenLabs) — setup

A candidate at New may take a short spoken screening, by consent, in place of
the written questions (an equal choice). HR sends it by hand. The voice and the
transcript go to ElevenLabs; the candidate's name, email, CV and salary never
do. The advisory score is HR's alone. Transcripts are kept 6 months; the
summary and scores stay with the candidate. English only.

Plan: ElevenLabs **Starter**, US$6 a month, 75 agent minutes. The portal holds
its own cap of **70 minutes a month** and **10 minutes a call** (Settings, once
release 1 ships); past the cap every candidate is offered the written
questions.

Until the secrets below are set, the portal offers the written questions
alone. Nothing else changes.

Every secret is set by the owner, in Supabase alone. Never paste one into
the repository, a ticket or a chat.

## 0. Confirm before release 1 is built (held, 29 Nov 2026)

ElevenLabs documents post-call webhooks as delivered under **Zero Retention
Mode**, but that mode is for selected Enterprise customers and is not on
Starter. Starter's nearest setting is **Data Retention: 0 days**
(scheduled deletion), and ElevenLabs does not document whether the post-call
webhook is still sent with it. Release 1 waits on one of:

1. A test call on Starter with retention at 0 and the webhook pointed at a
   test receiver, showing the `post_call_transcription` payload arrives with
   its transcript and analysis; or
2. ElevenLabs support confirming it in writing; or
3. Your choice of a short retention instead (for example 1 day), accepting
   that ElevenLabs keeps the call for that day.

## 1. Account (once)

1. elevenlabs.io → sign up with the company account → **Subscription** →
   **Starter**.
2. Leave **usage-based billing** off, so nothing is charged past the plan's
   minutes.

## 2. The agent

1. **Agents → New agent → Blank agent.** Name it `Candidate screening`.
2. **Agent** tab: language **English**; leave the first message and the
   system prompt as they are (the portal sends both at each call from
   Settings, Templates, once release 1 ships).
3. **Security** tab:
   - turn on **Enable authentication** (calls start only from a signed link
     the portal makes);
   - turn on **overrides** for **First message** and **System prompt**;
   - leave the allowlist empty (it is not used with authentication).
4. **Advanced** tab:
   - **Max conversation duration**: `600` seconds (10 minutes);
   - **Data Retention**: transcripts `0` days and audio `0` days, as
     section 0 settles; tick **apply to existing data**;
   - **Zero Retention Mode**: turn it on only if your workspace offers it.
5. **Analysis** tab: leave the evaluation criteria and data collection
   empty; the portal fills them once release 1 ships.
6. Copy the **Agent ID** (shown under the agent's name). It is not a secret;
   it is entered in Settings once release 1 ships.

## 3. The API key

1. Profile → **API keys → Create API key.** Name it `ADspace portal`.
2. Restrict it to **ElevenAgents: Read and write**; turn every other
   permission off. Set a credit limit of **0** for text to speech.
3. Copy the key once. In Supabase: **Project settings → Edge Functions →
   Secrets → Add new secret**: name `ELEVENLABS_API_KEY`, value the key.

## 4. The webhook and its secret

1. **Agents → Settings** (workspace) → **Post-call webhook → Create
   webhook**.
2. URL:
   `https://hwwuigvdfubuymchsvyx.supabase.co/functions/v1/voice-hook`
3. Authentication **HMAC**. Events: **Transcription** only; leave **Send
   audio data** off.
4. Copy the **webhook secret** shown once. In Supabase, add a secret named
   `ELEVENLABS_WEBHOOK_SECRET` with it.
5. The webhook may fail until release 1's `voice-hook` is deployed; that is
   expected.

## 5. Tell the release session

Reply with: the Agent ID, which of section 0's three you chose, and that the
two secrets are set (never their values).

## Rotating

Create the new key or webhook secret, replace the Supabase secret, then
delete the old one in ElevenLabs. Calls in progress finish; the next call
uses the new key.

-- ===========================================================================
-- LETTER OF OFFER WORDING (2026-11-28)
-- ===========================================================================
-- WHY: restructure release 12, part 2 (docs/MAP.md §G; DESIGN.md §7, layer
-- 3; the coordinator's brief through the user, 28 Nov: "(a)"). The Letter of
-- Offer's sentences (the greeting, the opening, the commitment line, the
-- validity, the request to sign, the closing and the acceptance) were
-- literals in js/documents.js: a change of wording needed a deploy, and an
-- install inherited this agency's. They move into the template store word
-- for word; nothing is rewritten. The page keeps which sentence applies (a
-- term or a plan, one-time items or none, a named contact or none) and
-- every label (Description, Rate, Amount, TERMS, Name, Designation, Date).
-- A client letter's words were already the database's (`doc_types`), so
-- js/letters.js moves nothing.
-- WHAT IT CHANGES
--   * `template_fields`: the kind `letter` and its fields (name, company,
--     months, total, date, number); `template_fields_all` lists it.
--   * Seed: 15 templates of kind `letter`, English, version 1, live from
--     2026-01-01 (before the first letter was issued, so every letter
--     already issued redraws as it went out), each only where its key holds
--     no English version. The words are those js/documents.js printed,
--     already in the public repository.
--   * `letter_wording(p_at)`: every `letter` template in force on a day,
--     { key: { subject, body, version } }, for a colleague (`is_team()`)
--     drawing the letter or a client signed in to its portal
--     (`portal_clients()`) downloading its own: the words are those
--     printed on every letter.
-- ORDER: this file, then the pages (js/documents.js; admin/ and client/
--   fetching js/tpl.js before it). An open tab draws with the words it
--   carries until it loads anew. A page before this file refuses to draw
--   (The PDF could not be generated. Please try again.), never a letter
--   short of a sentence.
-- ROLLBACK: the pages first (revert js/documents.js, admin/index.html,
--   client/index.html), then run template_fields and template_fields_all
--   from their last definitions before this band; drop function
--   public.letter_wording(date); the seeded rows are live and kept by
--   templates_guard (a rollback that must take them out disables the
--   trigger for that statement). Safe to run twice.

-- LETTER OF OFFER WORDING -----------------------------------------------------

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'sender name', 'agency', 'agency legal name']
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name', 'agency', 'agency legal name']
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name', 'agency', 'agency legal name']
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices', 'agency', 'agency legal name']
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes', 'agency', 'agency legal name']
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link', 'agency', 'agency legal name']
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose']
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button']
    when 'feedback' then array['contact name', 'client name', 'link']
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link']
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

create or replace function public.template_fields_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object(
    'supplier', to_jsonb(public.template_fields('supplier')),
    'client', to_jsonb(public.template_fields('client')),
    'free', to_jsonb(public.template_fields('free')),
    'invoice', to_jsonb(public.template_fields('invoice')),
    'creator-details', to_jsonb(public.template_fields('creator-details')),
    'creator-booking', to_jsonb(public.template_fields('creator-booking')),
    'meeting', to_jsonb(public.template_fields('meeting')),
    'code', to_jsonb(public.template_fields('code')),
    'candidate', to_jsonb(public.template_fields('candidate')),
    'feedback', to_jsonb(public.template_fields('feedback')),
    'quote', to_jsonb(public.template_fields('quote')),
    'hr-document', to_jsonb(public.template_fields('hr-document')),
    'consent', to_jsonb(public.template_fields('consent')),
    'guide', to_jsonb(public.template_fields('guide')),
    'performance', to_jsonb(public.template_fields('performance')),
    'ad-report', to_jsonb(public.template_fields('ad-report')),
    'letter', to_jsonb(public.template_fields('letter'))) end $$;
revoke all on function public.template_fields_all() from public, anon;
grant execute on function public.template_fields_all() to authenticated;

/* The Letter of Offer's words in force on a day: a key each, for a
   colleague or a client signed in to its portal. */
create or replace function public.letter_wording(p_at date)
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (public.is_team() or exists (select 1 from public.portal_clients())) then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'words', coalesce((
      select jsonb_object_agg(k.key, jsonb_build_object('subject', t.subject, 'body', t.body, 'version', t.version))
        from (select distinct x.key from public.templates x
               where x.kind = 'letter' and x.language = 'en' and x.status = 'live') k
        cross join lateral public.template_in_force(k.key, 'en', coalesce(p_at, (now() at time zone 'Asia/Kuala_Lumpur')::date)) t
       where t.id is not null), '{}'::jsonb)) end $$;
revoke all on function public.letter_wording(date) from public, anon;
grant execute on function public.letter_wording(date) to authenticated;

/* The seed: each sentence where its key holds no English version. */
insert into public.templates (key, kind, language, version, subject, body, status, effective_from, sample)
select x.key, 'letter', 'en', 1, '', x.body, 'live', date '2026-01-01', false
  from (values
    ('letter.offer.dear', 'Dear {name},'),
    ('letter.offer.dear-none', 'Dear Sir/Madam,'),
    ('letter.offer.intro', 'Thank you for your interest in our marketing services. Further to our discussion, we are pleased to set out below the services and fees proposed for {company}.'),
    ('letter.offer.your-company', 'your company'),
    ('letter.offer.term', 'Fees are billed monthly in advance for a minimum term of {months} months, a total of {total}.'),
    ('letter.offer.term-once', 'Fees are billed monthly in advance for a minimum term of {months} months, a total of {total}, one-time items included.'),
    ('letter.offer.plan', 'Fees are billed monthly in advance for a minimum term of {months} months, a total of {total} over the months stated for each service.'),
    ('letter.offer.plan-once', 'Fees are billed monthly in advance for a minimum term of {months} months, a total of {total} over the months stated for each service, one-time items included.'),
    ('letter.offer.valid', 'This offer is valid until {date}.'),
    ('letter.offer.ask', 'Kindly confirm your acceptance by signing below and returning a copy of this letter to us.'),
    ('letter.offer.closing', 'Yours sincerely,'),
    ('letter.offer.accept-title', 'Acceptance of Offer'),
    ('letter.offer.accept', 'By signing below, the Client accepts Letter of Offer {number}, dated {date}, including the services, fees, and terms set out in this document.'),
    ('letter.offer.accept-for', 'Confirmed and accepted for and on behalf of {company}'),
    ('letter.offer.sign-label', 'Authorised signatory and company stamp')
  ) as x (key, body)
 where not exists (select 1 from public.templates t where t.key = x.key and t.language = 'en');

-- END OF LETTER OF OFFER WORDING ------------------------------------------------

select public.functions_tidy();

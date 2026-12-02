-- ===========================================================================
-- VOICE SCREENING EXPIRED, ONE WORD (2026-12-02)
-- ===========================================================================
-- WHY (the tone sweep of the voice screening's words, 1 Dec, after the user
-- rejected "Not reached"): the candidate's page says Screening expired and
-- HR reads Expired, but the closing email said "Voice screening closed" and
-- the reminder "The screening will close after this time". One word per
-- thing: expired.
--
-- WHAT IT CHANGES
--   * `hiring_email_templates` `screen_expired`: the subject and body as
--     seeded move to "expired"; a template HR has reworded is left as it is.
--   * `screen_reminder`: "will close after this time" → "will expire after
--     this time", where those words still stand.
--
-- ORDER: this file, then hiring-mail (its Email log names), then the pages.
-- Each step alone sends the same email under either name; nothing is lost.
--
-- ROLLBACK: the same updates the other way (expired → closed, expire →
-- close) on the same words; hiring-mail's previous version.
-- ===========================================================================

-- VOICE SCREENING EXPIRED -------------------------------------------------------

update public.hiring_email_templates
   set subject = replace(subject, 'Voice screening closed: ', 'Voice screening expired: ')
 where kind = 'screen_expired' and position('Voice screening closed: ' in subject) = 1;
update public.hiring_email_templates
   set body = replace(body, 'closed on {reply by} (Malaysia time), as it was not completed.', 'expired on {reply by} (Malaysia time), as it was not completed.')
 where kind = 'screen_expired' and position('closed on {reply by} (Malaysia time), as it was not completed.' in body) > 0;
update public.hiring_email_templates
   set body = replace(body, 'The screening will close after this time.', 'The screening will expire after this time.')
 where kind = 'screen_reminder' and position('The screening will close after this time.' in body) > 0;

-- END OF VOICE SCREENING EXPIRED ------------------------------------------------

select public.functions_tidy();

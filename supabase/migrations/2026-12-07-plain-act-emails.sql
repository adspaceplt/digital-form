-- ===========================================================================
-- PLAIN ACT IN EMAILS (2026-12-07)
-- ===========================================================================
-- WHY (QR, 7 Dec: "corporate professional tone", a message never names the
-- control or describes the click): four emails a client or supplier reads
-- told them which button to use or where to look. Each now states the act
-- alone, never a control or a place on the screen.
--
-- WHAT IT CHANGES (words only, each where it still holds the seed's words;
-- wording a colleague changed in Settings, Templates is left as it is):
--   * `invoice_send_template`: "To view or download the invoice, please
--     select View PDF above." reads "The invoice is available to view and
--     download in this email."
--   * `templates` `client.quotation` (en): a version 3, live from today, its
--     version 2's words but "1. Open the quotation with the button below."
--     reading "1. Open the quotation." (a live version is kept as it
--     went live, `templates_guard`).
--   * `supplier_email_templates` `request`: "1. Open the form with the
--     button below." reads "1. Open the form."
--   * `pos_email_templates` `link` (en): "Please pay {amount} using the
--     button below." reads "Please make payment of {amount} through the
--     payment link provided."
--
-- ORDER: this file alone; no page reads these words. An email already sent
-- keeps its words. Safe to run twice (each replace finds nothing the second
-- time).
--
-- ROLLBACK: each replace run the other way round; for the quotation, a
-- version 4 holding version 2's words, live from that day.
-- ===========================================================================

update public.invoice_send_template set
  body = replace(body, 'To view or download the invoice, please select View PDF above.', 'The invoice is available to view and download in this email.'),
  updated_at = now()
 where id = 1 and position('To view or download the invoice, please select View PDF above.' in body) > 0;

insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
select t.key, t.kind, t.language, 3, t.subject,
  replace(t.body, E'1. Open the quotation with the button below.\n', E'1. Open the quotation.\n'),
  'live', (now() at time zone public.agency_tz())::date, now()
  from public.templates t
 where t.key = 'client.quotation' and t.language = 'en' and t.version = 2 and t.status = 'live'
   and position(E'1. Open the quotation with the button below.\n' in t.body) > 0
   and not exists (select 1 from public.templates x where x.key = 'client.quotation' and x.language = 'en' and x.version >= 3);

update public.supplier_email_templates set
  body = replace(body, E'1. Open the form with the button below.\n', E'1. Open the form.\n')
 where purpose = 'request' and position(E'1. Open the form with the button below.\n' in body) > 0;

update public.pos_email_templates set
  body = replace(body, 'Please pay {amount} using the button below.', 'Please make payment of {amount} through the payment link provided.')
 where kind = 'link' and lang = 'en' and position('Please pay {amount} using the button below.' in body) > 0;

-- END OF PLAIN ACT IN EMAILS ------------------------------------------------

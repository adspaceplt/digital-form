-- SIGN-OUT 2, INVOICE READ (2026-12-10): a campaign's invoice file is read
-- by Campaigns finance alone
--
-- WHY (follow-up to the whole-portal security audit of 10 Dec; QR approved
-- it): `campaigns.invoice_url` was readable at Campaigns View.
--
-- WHAT IT GUARANTEES: a browser reads every column of `campaigns` but
-- `invoice_url`; whether a file is held is `invoice_file`, and the file is
-- reached through `campaign_invoice_file` (Campaigns finance at View) and
-- sign-download, or by a client's own link through `get_campaign`.
--
-- ORDER: after `2026-12-10-sign-out-2.sql`, the pages that read
-- `invoice_file` and sign-download asking `campaign_invoice_file`. An old
-- open tab from before those pages reads the campaigns as `*` and is
-- refused until it is refreshed (the console's latest build line asks it
-- to). Safe to run twice.
--
-- ROLLBACK: grant select on table public.campaigns to authenticated;

/* The column withheld from a browser: every other column granted. */
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'campaigns' and column_name <> 'invoice_url';
  revoke select on table public.campaigns from anon, authenticated;
  execute format('grant select (%s) on table public.campaigns to authenticated', cols);
end $$;

select public.functions_tidy();

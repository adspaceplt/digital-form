-- LINK RESET ENDS DEVICES (2026-12-10): a device stops following a link once the link no longer opens for it,
-- and a copied Drive file's address is a web address alone
--
-- WHY (whole-portal security audit of 10 Dec, high): a client's device turned
-- on with a campaign's selection link kept receiving notifications after a
-- colleague reset the link, and each notification opens the link by its
-- current key, so a former holder got the new key back. A passcode added
-- and a client moved to Past left devices the same way; so did a creator's
-- code reset or a creator set inactive.
--
-- WHAT: three triggers end the devices of a link the moment it closes, by
-- whatever path it closes (the reset, a passcode, the client's stage, the
-- creator's code or Active), so no function needs to remember it:
--   * campaigns_push_end: the selection key changed, or a passcode set or
--     changed: the campaign's client devices go.
--   * clients_push_end: the client moved to Past: every device following
--     one of its campaigns goes.
--   * creators_push_end: the creator's code changed, or the creator set
--     inactive: the creator's devices go.
-- The holder who still has the link turns notifications on again from the
-- page (push_target admits only a link that opens).
--
-- Also (the same audit, high): `drive_assets.url` and `poster_url` take an
-- https address alone (`drive_assets_url_check`, `drive_assets_poster_check`),
-- as every stored address drawn on a page is held twice; the draft list
-- escapes the address it draws (js/admin.js). Every live row already reads so.
--
-- ORDER: pages first, then this file. No edge function changes. An open tab
-- meets nothing new: every address it copies is https already. Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists campaigns_push_end on public.campaigns;
--   drop trigger if exists clients_push_end on public.clients;
--   drop trigger if exists creators_push_end on public.creators;
--   drop function if exists public.campaigns_push_end();
--   drop function if exists public.clients_push_end();
--   drop function if exists public.creators_push_end();
--   alter table public.drive_assets drop constraint if exists drive_assets_url_check;
--   alter table public.drive_assets drop constraint if exists drive_assets_poster_check;

alter table public.drive_assets drop constraint if exists drive_assets_url_check;
alter table public.drive_assets add constraint drive_assets_url_check
  check (url ~ '^https://[^\s"''<>`\\]+$');
alter table public.drive_assets drop constraint if exists drive_assets_poster_check;
alter table public.drive_assets add constraint drive_assets_poster_check
  check (poster_url is null or poster_url ~ '^https://[^\s"''<>`\\]+$');

create or replace function public.campaigns_push_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.access_token is distinct from old.access_token
     or (new.passcode is distinct from old.passcode and coalesce(new.passcode, '') <> '') then
    delete from public.push_subscriptions s where s.campaign_id = new.id;
  end if;
  return null;
end $$;
revoke all on function public.campaigns_push_end() from public, anon, authenticated;
drop trigger if exists campaigns_push_end on public.campaigns;
create trigger campaigns_push_end after update on public.campaigns
  for each row execute function public.campaigns_push_end();

create or replace function public.clients_push_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.stage = 'past' and old.stage is distinct from 'past' then
    delete from public.push_subscriptions s
     where s.campaign_id in (select c.id from public.campaigns c where c.client_id = new.id);
  end if;
  return null;
end $$;
revoke all on function public.clients_push_end() from public, anon, authenticated;
drop trigger if exists clients_push_end on public.clients;
create trigger clients_push_end after update on public.clients
  for each row execute function public.clients_push_end();

create or replace function public.creators_push_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.access_code is distinct from old.access_code or (old.active and not new.active) then
    delete from public.push_subscriptions s where s.creator_id = new.id;
  end if;
  return null;
end $$;
revoke all on function public.creators_push_end() from public, anon, authenticated;
drop trigger if exists creators_push_end on public.creators;
create trigger creators_push_end after update on public.creators
  for each row execute function public.creators_push_end();

select public.functions_tidy();

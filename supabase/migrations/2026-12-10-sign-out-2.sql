-- SIGN-OUT 2 (2026-12-10): a passkey is added only after a fresh code, an
-- invoice file is opened only at Campaigns finance, and a request relayed
-- without a country is held as abroad
--
-- WHY (follow-up to the whole-portal security audit of 10 Dec, live
-- settings pass; QR approved it): the page asked for a fresh code before a
-- passkey was added, the server did not; a campaign's invoice file was
-- opened at Campaigns View; an edge function's call that relayed no
-- country was judged by the function's own.
--
-- LAYERS (DESIGN.md §7): identity (a passkey belongs to the login that
-- proved its code); presentation untouched; no agency value, wording or
-- business figure typed (the fifteen minutes are the page's own window,
-- `js/passkey.js` `proved`, held the same on both sides).
--
-- WHAT IT GUARANTEES
--   1. Passkeys: Supabase Auth saves a passkey only for a login holding a
--      session that proved an emailed code (or link) in the last fifteen
--      minutes (`passkey_add_guard`, before insert on
--      `auth.webauthn_credentials`); a passkey's use is untouched.
--      Ending a colleague's sessions already ends their passkeys
--      (`team_second_factors_end`, ACCESS AND SIGN-IN HOLDS).
--   2. Invoices: whether a campaign holds an invoice file is its own column
--      (`campaigns.invoice_file`, derived); the file's address is answered
--      to Campaigns finance at View, in the caller's client scope
--      (`campaign_invoice_file`), which sign-download asks for the console.
--      The column read itself is withdrawn by the next file
--      (`2026-12-10-sign-out-2-invoice-read.sql`), once the pages read
--      `invoice_file`.
--   3. Overseas hold: a call an edge function makes as the caller, which
--      relays no country beside the relay secret, is held as abroad
--      (`request_place`, asked by `team_place_ok`); a browser's call reads
--      Cloudflare's country as before; a call with no request at all (a
--      scheduled job) is not held. `request_country()` itself is unchanged,
--      so what a signed page records is unchanged.
--   4. Supabase's own notices of a password set or a login's address moved
--      are filed in the Email log (`auth_users_mail_note`, kind
--      `auth_code`), the address change's under the address it left; the
--      notices of a sign-in or verification method added or removed are
--      not filed: the database cannot tell them from the portal's own
--      writes (docs/rules/messages.md).
--
-- ORDER: this file, then the pages and sign-download (any order between
-- them), then `2026-12-10-sign-out-2-invoice-read.sql`. An old open tab
-- meets nothing new from this file: it still reads `invoice_url`; a
-- passkey added from it without a fresh code is refused as Not added.
-- Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists passkey_add_guard on auth.webauthn_credentials;
--   drop function if exists public.passkey_add_guard();
--   drop function if exists public.campaign_invoice_file(uuid);
--   alter table public.campaigns drop column if exists invoice_file;
--   restate team_place_ok from supabase/schema.sql before this release
--   (git show <the commit before this release>:supabase/schema.sql), then
--   drop function if exists public.request_place();
--   restate auth_users_mail_note from the same schema.

/* A passkey is saved only for a login that proved an emailed code (or
   link) in the last fifteen minutes on a session still standing: a device
   signed in long ago, or a token taken from one, adds none. Asked by name,
   so a database without Auth's tables stands. */
create or replace function public.passkey_add_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ok boolean := false;
begin
  if to_regclass('auth.mfa_amr_claims') is null or to_regclass('auth.sessions') is null then return new; end if;
  execute 'select exists (select 1 from auth.sessions s join auth.mfa_amr_claims a on a.session_id = s.id
                           where s.user_id = $1 and a.authentication_method in (''otp'', ''magiclink'')
                             and a.created_at >= now() - interval ''15 minutes'')'
     into v_ok using new.user_id;
  if v_ok then return new; end if;
  raise exception 'passkey-needs-code' using errcode = '42501';
end $$;
revoke all on function public.passkey_add_guard() from public, anon, authenticated;
do $$
begin
  if to_regclass('auth.webauthn_credentials') is not null then
    execute 'drop trigger if exists passkey_add_guard on auth.webauthn_credentials';
    execute 'create trigger passkey_add_guard before insert on auth.webauthn_credentials
               for each row execute function public.passkey_add_guard()';
  end if;
end $$;

/* Whether a campaign holds an invoice file, readable at Campaigns View;
   the file itself is Campaigns finance's. */
alter table public.campaigns add column if not exists invoice_file boolean
  generated always as (invoice_url is not null) stored;
comment on column public.campaigns.invoice_file is
  'derived: whether an invoice file is held, from invoice_url (read through campaign_invoice_file)';

/* The invoice file's address and the campaign's client, for sign-download
   acting as the caller: Campaigns finance at View, in the caller's client
   scope. */
create or replace function public.campaign_invoice_file(p_campaign uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c  public.campaigns;
begin
  if me.id is null or not public.allowed('campaigns.campaigns', 'view') or not public.allowed('campaigns.finance', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into c from public.campaigns x where x.id = p_campaign;
  if c.id is null or not (public.client_scope_free('view') or public.client_scope_ok('client', c.client_id, 'view')) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if c.invoice_url is null then return jsonb_build_object('error', 'none'); end if;
  return jsonb_build_object('ok', true, 'url', c.invoice_url, 'client_id', c.client_id);
end $$;
revoke all on function public.campaign_invoice_file(uuid) from public, anon;
grant execute on function public.campaign_invoice_file(uuid) to authenticated;

/* The country the overseas hold reads. A call an edge function makes as
   the caller (the relay header, or supabase-js from the functions' own
   runtime) is judged by the country relayed beside the relay secret, and
   one relayed without it is unknown, never the function's own. Every other
   call reads request_country(). */
create or replace function public.request_place()
returns text
language plpgsql stable set search_path = public as $$
declare
  h json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
begin
  if nullif(h ->> 'x-adspace-relay', '') is not null or coalesce(h ->> 'x-client-info', '') ~* '^supabase-js-deno' then
    return upper(left(coalesce(public.request_relayed('country'), 'XX'), 2));
  end if;
  return public.request_country();
end $$;
revoke all on function public.request_place() from public, anon, authenticated;

create or replace function public.team_place_ok(p_admin boolean, p_member uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_admin, false)
      or public.team_home_country(public.request_place())
      or exists (select 1 from public.team_abroad a
                  where a.team_member_id = p_member and a.status = 'approved'
                    and a.until >= (now() at time zone public.agency_tz())::date)
$$;
revoke all on function public.team_place_ok(boolean, uuid) from public, anon, authenticated;

/* Supabase's own notices of a password set or an address moved are filed
   in the Email log as its sign-in codes are. */
create or replace function public.auth_users_mail_note()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n      jsonb := to_jsonb(new);
  o      jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_mail text := lower(btrim(coalesce(new.email, '')));
  v_what text;
  v_team public.team_members;
  v_k    public.client_contacts;
begin
  if v_mail = '' then return new; end if;
  if n ->> 'invited_at' is not null
     and (n ->> 'invited_at' is distinct from o ->> 'invited_at' or (n ->> 'invited_at')::timestamptz > now() - interval '1 minute') then
    return new;
  end if;
  v_what := case
    when n ->> 'recovery_sent_at' is not null and n ->> 'recovery_sent_at' is distinct from o ->> 'recovery_sent_at' then 'Sign-in code'
    when n ->> 'confirmation_sent_at' is not null and n ->> 'confirmation_sent_at' is distinct from o ->> 'confirmation_sent_at' then 'Sign-in code'
    when n ->> 'email_change_sent_at' is not null and n ->> 'email_change_sent_at' is distinct from o ->> 'email_change_sent_at' then 'Email change confirmation'
    when n ->> 'reauthentication_sent_at' is not null and n ->> 'reauthentication_sent_at' is distinct from o ->> 'reauthentication_sent_at' then 'Verification code'
    /* Supabase's own notices (SIGN-OUT 2): nothing in the portal sets a
       password or moves a login's address, so each change is one notice
       sent, the address change's to the address it left. */
    when tg_op = 'UPDATE' and coalesce(n ->> 'encrypted_password', '') <> ''
         and n ->> 'encrypted_password' is distinct from o ->> 'encrypted_password' then 'Password changed notice'
    when tg_op = 'UPDATE' and coalesce(o ->> 'email', '') <> '' and lower(btrim(o ->> 'email')) <> v_mail then 'Email address changed notice'
  end;
  if v_what is null then return new; end if;
  if v_what = 'Email address changed notice' then v_mail := lower(btrim(o ->> 'email')); end if;
  select t.* into v_team from public.team_members t
   where t.auth_user_id = new.id or (t.auth_user_id is null and lower(btrim(t.email)) = v_mail)
   order by (t.auth_user_id = new.id) desc nulls last, t.active desc nulls last limit 1;
  if v_team.id is null then
    select k.* into v_k from public.client_contacts k
     where k.archived_at is null and (k.auth_user_id = new.id or lower(btrim(k.email)) = v_mail)
     order by (k.auth_user_id = new.id) desc nulls last limit 1;
  end if;
  insert into public.system_emails (kind, client_id, to_email, to_name, subject, status, sent_at)
  values ('auth_code', v_k.client_id, v_mail,
          coalesce(v_team.name, nullif(btrim(coalesce(v_k.salutation, '') || ' ' || coalesce(v_k.name, '')), '')),
          v_what, 'sent', now());
  return new;
exception when others then
  raise warning 'sign-in email not filed: %', sqlerrm;
  return new;
end $$;
revoke all on function public.auth_users_mail_note() from public, anon, authenticated;

select public.functions_tidy();

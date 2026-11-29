-- ===========================================================================
-- A REQUEST NUMBER STEPS UP WHEN A MONTH'S CODES RUN OUT (2026-11-29)
-- ===========================================================================
-- WHY: the user, 29 Nov 2026: a request number draws from one width of
-- letters (Settings, Request number, width 3: 7,986 codes a month), and a
-- month holding them all refused every public submission. It now steps up
-- by itself, with no alert.
-- WHAT IT CHANGES
--   * `public_request_ref(at)` draws from tiers, in order, from the
--     Settings width (`id_formats` `request` width, 3 to 6): that width in
--     letters (BCDFGHJKLMNPQRSTVWXZ), then the same width in letters and
--     digits (2 to 9, never 0 or 1; a code holding at least one digit),
--     then one wider, and so on to 6 letters and digits, the last. A tier
--     is left only once every code in it is held. The month is part of the
--     code, so each month starts again at the first tier.
--   * Each tier is walked as before (every code once, a random first code
--     and a random step prime to the count), against the month's held
--     codes read once into a set under the lock, so a full tier is passed
--     in milliseconds.
--   * The deny list holds a code containing a denied word, its digits read
--     as the letters they look like (2 Z, 5 S, 6 G, 7 T, 8 B, 9 G).
--   * The five `request_ref` checks take a digit in the code
--     (`[A-Z2-9]{3,6}`), each dropped and added again by its own name.
--   * Codes already issued are untouched; one draw at a time (the advisory
--     lock), the tables checked and the shape are unchanged.
-- ORDER: this file alone; no page or function changes (search reads a
--   code with digits already). An old open tab meets nothing new. Safe to
--   run twice.
-- ROLLBACK: restate `public_request_ref` as 2026-11-28-country-profile.sql
--   states it (one width of letters), then, only while no issued code
--   holds a digit, put each check back to `[A-Z]{3,6}`:
--   `alter table public.{table} drop constraint if exists {table}_request_ref_check,
--   add constraint {table}_request_ref_check check (request_ref is null or
--   request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z]{3,6}$');` for
--   client_detail_forms, supplier_forms, hiring_candidates, client_requests
--   and feedback_responses.
-- ===========================================================================

-- A REQUEST NUMBER STEPS UP WHEN A MONTH'S CODES RUN OUT ----------------------

/* A code may hold a digit (2 to 9) once a month's letters are used. */
alter table public.client_detail_forms drop constraint if exists client_detail_forms_request_ref_check,
  add constraint client_detail_forms_request_ref_check check (request_ref is null or request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');
alter table public.supplier_forms drop constraint if exists supplier_forms_request_ref_check,
  add constraint supplier_forms_request_ref_check check (request_ref is null or request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');
alter table public.hiring_candidates drop constraint if exists hiring_candidates_request_ref_check,
  add constraint hiring_candidates_request_ref_check check (request_ref is null or request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');
alter table public.client_requests drop constraint if exists client_requests_request_ref_check,
  add constraint client_requests_request_ref_check check (request_ref is null or request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');
alter table public.feedback_responses drop constraint if exists feedback_responses_request_ref_check,
  add constraint feedback_responses_request_ref_check check (request_ref is null or request_ref ~ '^ADP/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');

/* One generator for every public submission: consonants first, so it never
   spells a word nor tells how many came in; a month whose codes of one tier
   are all held steps to the next (letters, then letters and digits, then
   one wider), from the Settings width to 6 letters and digits. */
create or replace function public.public_request_ref(p_at timestamptz)
returns text language plpgsql volatile set search_path = public, extensions as $$
declare
  letters constant text := 'BCDFGHJKLMNPQRSTVWXZ';
  mixed constant text := 'BCDFGHJKLMNPQRSTVWXZ23456789';
  deny constant text[] := array['FCK', 'FKN', 'SHT', 'KKK', 'XXX', 'WTF', 'STD', 'NGR', 'PKM', 'BBW', 'DCK', 'CNT', 'PSS', 'TTS'];
  f public.id_formats;
  v_n int; v_w int; v_tier int; v_set text; v_len int; v_deny text; v_held jsonb;
  v_total bigint; v_at bigint; v_step bigint; v_x bigint; v_seen bigint;
  v_out text; v_head text; v_bytes bytea; v_i int;
begin
  -- One draw at a time until the caller's transaction ends, so two
  -- submissions in the same moment never take one number.
  perform pg_advisory_xact_lock(hashtext('public_request_ref'));
  select * into f from public.id_formats where kind = 'request';
  v_n := greatest(3, least(6, coalesce(f.width, 3)));
  v_head := 'ADP/' || coalesce(nullif(f.prefix, ''), 'REQ') || to_char(p_at at time zone public.agency_tz(), 'YYMM') || '-';
  v_deny := array_to_string(deny, '|');
  -- Every code the month holds, wherever one is held, read once.
  select coalesce(jsonb_object_agg(u.code, true), '{}'::jsonb) into v_held
    from (select substr(h.ref, length(v_head) + 1) as code
            from (select q.ref from public.quotations q
                  union all select q.request_ref from public.quotations q
                  union all select k.ref from public.quotation_refs_kept k
                  union all select d.request_ref from public.client_detail_forms d
                  union all select s.request_ref from public.supplier_forms s
                  union all select c.request_ref from public.hiring_candidates c
                  union all select r.request_ref from public.client_requests r
                  union all select b.request_ref from public.feedback_responses b) h
           where left(h.ref, length(v_head)) = v_head
           group by 1) u;
  -- The tiers: each width from the Settings one to 6, letters, then
  -- letters and digits.
  for v_tier in 0 .. (6 - v_n) * 2 + 1 loop
    v_w := v_n + v_tier / 2;
    v_set := case when v_tier % 2 = 0 then letters else mixed end;
    v_len := length(v_set);
    v_total := power(v_len, v_w)::bigint;
    -- The order: a random first code, a random step prime to the count.
    v_bytes := gen_random_bytes(8);
    v_at := 0; v_step := 0;
    for v_i in 0..3 loop
      v_at := v_at * 256 + get_byte(v_bytes, v_i);
      v_step := v_step * 256 + get_byte(v_bytes, v_i + 4);
    end loop;
    v_at := v_at % v_total;
    v_step := 1 + v_step % (v_total - 1);
    while gcd(v_step, v_total) <> 1 loop v_step := 1 + v_step % (v_total - 1); end loop;
    v_seen := 0;
    while v_seen < v_total loop
      v_seen := v_seen + 1;
      v_out := ''; v_x := v_at;
      for v_i in 1..v_w loop
        v_out := v_out || substr(v_set, 1 + (v_x % v_len)::int, 1);
        v_x := v_x / v_len;
      end loop;
      v_at := (v_at + v_step) % v_total;
      -- A code of letters alone belongs to the tier before.
      continue when v_tier % 2 = 1 and v_out !~ '[2-9]';
      continue when translate(v_out, '256789', 'ZSGTBG') ~ v_deny;
      continue when v_held ? v_out;
      return v_head || v_out;
    end loop;
  end loop;
  raise exception 'public_request_ref: no free number';
end $$;
revoke all on function public.public_request_ref(timestamptz) from public, anon, authenticated;

-- END OF A REQUEST NUMBER STEPS UP WHEN A MONTH'S CODES RUN OUT ---------------

select public.functions_tidy();

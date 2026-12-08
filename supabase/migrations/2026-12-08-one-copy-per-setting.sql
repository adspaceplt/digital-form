-- ===========================================================================
-- ONE COPY PER SETTING (2026-12-08)
-- ===========================================================================
-- WHY: release 10 of the second sweep (QR approved, 8 Dec 2026): each
-- business setting lives only in its settings row (app_settings,
-- perf_settings). 160 typed fallbacks in 107 functions
-- (`coalesce(app_setting(…), n)`, `voice_setting(key, n)`) stood beside
-- the rows, and 6 of them disagreed with live (task_remind_hours 3 vs 24,
-- task_start_days 2 vs 0, team_mail_at 830 vs 930, watch_at 741 vs 911,
-- watch_refresh_day 3 vs 10, asset_loan_days 0 vs 3). Live always won: every
-- key these functions read holds a row, so no answer changes today.
-- LAYERS (DESIGN.md §7): business figures (layer 2/4), read by the functions
-- that apply them.
-- WHAT IT CHANGES
--   * `app_setting_must(key, at)` and `perf_setting_must(key, at)`: the
--     figure in force, as `app_setting` / `perf_setting` read it; a key
--     with no row refuses, "This feature is not available yet. Please contact an
--     admin." (detail `not-set-up`, hint the key), never a number typed in
--     its place. Closed to every caller (helpers).
--   * Every function that typed a fallback reads the must form instead;
--     nothing else in them moves.
--   * `voice_setting(text, numeric)` no longer reads its second argument
--     (the typed figure): its callers read `app_setting_must`, and it stays
--     only for an older band replayed over this one.
-- NOT CHANGED: `app_setting` and `perf_setting` still answer null for a
-- key with no row (`term_18_23` unset takes 12's; `fx_sgd` unset is no
-- rate); the schema's first-run seeds keep their figures (a seed is a new
-- company's first row, never a fallback).
-- ORDER: this file, then the pages (money.js answers null for a key with no
-- row; an old tab still holding FIRST reads the same live rows). Safe to run
-- twice.
-- ROLLBACK: restate each function below from supabase/schema.sql as it
-- stood before this file (git, the parent of this release's merge), with
-- `voice_setting` first; then drop `app_setting_must(text, date)` and
-- `perf_setting_must(text, date)`.
-- ===========================================================================

create or replace function public.app_setting_must(p_key text, p_at date)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_val numeric := public.app_setting(p_key, p_at);
begin
  if v_val is null then
    raise exception 'This feature is not available yet. Please contact an admin.'
      using errcode = 'P0001', detail = 'not-set-up', hint = p_key;
  end if;
  return v_val;
end
$$;
revoke all on function public.app_setting_must(text, date) from public, anon, authenticated;

create or replace function public.perf_setting_must(p_key text, p_at date)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_val numeric := public.perf_setting(p_key, p_at);
begin
  if v_val is null then
    raise exception 'This feature is not available yet. Please contact an admin.'
      using errcode = 'P0001', detail = 'not-set-up', hint = p_key;
  end if;
  return v_val;
end
$$;
revoke all on function public.perf_setting_must(text, date) from public, anon, authenticated;

create or replace function public.issue_letter(
  p_client    uuid,
  p_services  uuid[],
  p_idem      text,
  p_subtotal  numeric,
  p_tax       numeric,
  p_total     numeric,
  p_deal      jsonb   default '{}'::jsonb,
  p_replaces  uuid    default null,
  p_renewal   boolean default false,
  /* A reference somebody typed. Blank is the ordinary case and the counter
     below makes the number; where one is typed it is checked against every
     document that stands and the counter is not advanced, so filling a gap
     by hand never costs the next letter its place in the sequence. */
  p_serial    text    default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who    text := lower(auth.jwt() ->> 'email');
  cl     public.clients%rowtype;
  ct     public.client_contacts%rowtype;
  me     public.team_members%rowtype;
  v_ym   text;
  v_seq  int;
  v_try  int;
  v_no   text;
  v_id   uuid;
  v_lines jsonb;
  v_n    int;
  v_bad  int;
  v_old  public.client_documents%rowtype;
  v_term int;
  v_each numeric;
  v_etax numeric;
  v_once numeric;
  v_otax numeric;
  v_sub  numeric;
  v_tax  numeric;
  v_tot  numeric;
  v_pct  numeric;
  v_qid  uuid;
  v_q    public.quotations%rowtype;
  v_tp   numeric;
  v_tadj boolean;
  v_qterm int;
  v_msub numeric;
  v_span numeric;
  v_even boolean;
  v_qt   jsonb;
  v_month boolean;
  v_terms jsonb;
  v_ent  public.billing_entities%rowtype;
  v_ect  public.client_contacts%rowtype;
  v_on   date := public.doc_day_of(p_deal ->> 'date');
begin
  if not public.allowed('clients.documents') then
    return jsonb_build_object('error', 'not-allowed');
  end if;
  /* The letter's own date (2026-11-12, the user: a letter may be
     backdated): its reference's month, the SST and the rate in force, and
     the quotation still standing on that day; today where none is chosen. */
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  v_on := coalesce(v_on, (timezone(public.agency_tz(), now()))::date);
  if p_client is null or p_services is null or array_length(p_services, 1) is null then
    return jsonb_build_object('error', 'no-lines');
  end if;

  select * into cl from public.clients where id = p_client;
  if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;

  -- Bill to (2026-10-29): a billing entity of this client other than its
  -- main, named in the deal, is the one the letter bills: its registered
  -- name, numbers, address and finance email stand in for the client's in
  -- the snapshot, and its billing contact is the letter's Attn where one is
  -- set and live. None named is the main entity, the client's own billing.
  if nullif(btrim(coalesce(p_deal ->> 'entity', '')), '') is not null then
    if (p_deal ->> 'entity') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return jsonb_build_object('error', 'bad-entity');
    end if;
    select e.* into v_ent from public.billing_entities e
      join public.client_entities ce on ce.entity_id = e.id and ce.client_id = p_client
     where e.id = (p_deal ->> 'entity')::uuid;
    if v_ent.id is null then return jsonb_build_object('error', 'bad-entity'); end if;
    if coalesce(btrim(v_ent.legal_name), '') = '' or coalesce(btrim(v_ent.company_no), '') = ''
       or coalesce(btrim(v_ent.billing_address), '') = '' then
      return jsonb_build_object('error', 'entity-incomplete');
    end if;
    cl.legal_name := v_ent.legal_name; cl.company_no := v_ent.company_no;
    cl.company_no_old := v_ent.company_no_old; cl.tin := v_ent.tin; cl.sst_no := v_ent.sst_no;
    cl.finance_email := v_ent.finance_email; cl.billing_address := v_ent.billing_address;
  end if;

  -- The letter's own terms, one point a line, kept with what it was issued
  -- with and printed under TERMS after the term and the validity
  -- (2026-10-23): ten at most, each 1 to 400 characters.
  v_terms := coalesce((select jsonb_agg(btrim(t)) from jsonb_array_elements_text(
               case when jsonb_typeof(p_deal -> 'terms') = 'array' then p_deal -> 'terms' else '[]'::jsonb end) t
             where btrim(t) <> ''), '[]'::jsonb);
  if jsonb_array_length(v_terms) > 10
     or exists (select 1 from jsonb_array_elements_text(v_terms) t where length(t) > 400) then
    return jsonb_build_object('error', 'bad-terms');
  end if;

  -- The Client ID is what the serial is built from, so there is no letter
  -- without one. Staff enter it on the record; nothing invents it. A typed
  -- reference needs no code, because nothing is being built.
  v_no := nullif(btrim(coalesce(p_serial, '')), '');
  if v_no is null and coalesce(btrim(cl.client_code), '') = '' then
    return jsonb_build_object('error', 'no-client-code');
  end if;

  -- The same submission, pressed twice, is one letter. Answered before any
  -- number is reserved, so a double click cannot spend a serial either.
  if coalesce(btrim(p_idem), '') <> '' then
    select * into v_old from public.client_documents
      where client_id = p_client and idem_key = btrim(p_idem) limit 1;
    if v_old.id is not null then
      return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'number', v_old.number);
    end if;
  end if;

  -- A typed reference is checked before anything is written: the same shape
  -- the Register accepts, and refused where a document still holds it.
  if v_no is not null then
    if v_no !~ '^[A-Za-z0-9/._-]{3,40}$' then
      return jsonb_build_object('error', 'serial-shape');
    end if;
    if public.serial_taken(v_no) then
      return jsonb_build_object('error', 'serial-taken');
    end if;
  end if;

  -- Every id must be this client's own live line, and in a state this letter
  -- may carry: To quote always, Confirmed only on a deliberate renewal.
  select count(*) into v_bad from unnest(p_services) s(id)
    left join public.client_services cs
      on cs.id = s.id and cs.client_id = p_client and cs.archived_at is null
    where cs.id is null
       or (cs.state = 'confirmed' and not p_renewal)
       or cs.state not in ('quoted', 'confirmed');
  if v_bad > 0 then return jsonb_build_object('error', 'bad-lines'); end if;

  -- The lines are held while this letter is made (2026-11-07): two
  -- presses on the same lines take them in turn, so the second reads the
  -- first one's letter below and is refused, never a second live letter.
  perform 1 from public.client_services where id = any(p_services) order by id for update;

  -- A line already on a live letter is not offered again by accident. The way
  -- through is to void that letter, or to name it as the one being replaced.
  select count(*) into v_bad
    from public.client_document_services m
    join public.client_documents d on d.id = m.document_id
   where m.service_id = any(p_services)
     and d.voided_at is null
     and d.superseded_by is null
     and d.verified_at is null
     and (p_replaces is null or d.id <> p_replaces);
  if v_bad > 0 then return jsonb_build_object('error', 'already-quoted'); end if;

  if p_replaces is not null then
    -- The letter replaced is held while it is read (2026-11-08, audit 5):
    -- two Replace presses at once on one letter, ticking different lines,
    -- each read it live and both issued. The second now waits and reads it
    -- replaced.
    select * into v_old from public.client_documents
      where id = p_replaces and client_id = p_client
      for update;
    if v_old.id is null then return jsonb_build_object('error', 'no-replaces'); end if;
    if v_old.verified_at is not null then return jsonb_build_object('error', 'replaces-verified'); end if;
    -- A letter already replaced, or void, is no longer the live one: a
    -- second Replace would leave two letters on its lines (2026-11-07).
    if v_old.superseded_by is not null then return jsonb_build_object('error', 'superseded'); end if;
    if v_old.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  end if;

  select * into ct from public.client_contacts
    where client_id = p_client and archived_at is null
    order by (id = cl.bill_contact_id) desc, is_primary desc, name limit 1;
  -- The brand's billing contact for the entity billed (the one named, else
  -- its primary): its own choice, else the entity's shared one, else its
  -- live main contact (2026-10-31).
  v_ect := public.entity_contact(coalesce(v_ent.id, public.client_main_entity(p_client)), p_client);
  if v_ect.id is not null then ct := v_ect; end if;
  select * into me from public.team_members where auth_user_id = auth.uid() and active limit 1;

  -- A letter is signed by a person. issued_by is this row's name, so a team
  -- row named "Superadmin" printed that word under the issuer's name on a client's
  -- letterhead. Refuse rather than draw a permission as a signatory.
  if not public.issuer_name_ok(me.name) then
    return jsonb_build_object('error', 'issuer-name', 'name', coalesce(me.name, ''));
  end if;

  -- The snapshot is built from the stored rows, never from what the browser
  -- sent: the words on a letter are the words the record held at that moment.
  select jsonb_agg(jsonb_build_object(
           'label', cs.label, 'unit', coalesce(cs.unit, ''), 'note', coalesce(cs.note, ''),
           'detail', coalesce(cs.detail, ''), 'state', cs.state,
           'qty', cs.qty, 'rate', cs.rate,
           'tenure', greatest(1, coalesce(cs.tenure, 1)),
           'start_on', coalesce(cs.start_on, ''),
           -- The line's own answer to whether its term prices it. Written into
           -- the snapshot because the letter is redrawn from it, and a letter
           -- must print the same figure every time it is drawn. A snapshot
           -- taken before this key existed carries none, which money.js reads
           -- as on, so those letters redraw as they were issued.
           'term_adjust', coalesce(cs.term_adjust, false),
           -- And the percentage that tick applies, so a later rate card can
           -- never move a figure this letter printed. Null on a line quoted
           -- before the column existed, which money.js reads as that card.
           'term_pct', cs.term_pct,
           'tax', cl.sst_applies is not false,
           -- The line's own tax code and its rate as issued (2026-10-22);
           -- none is the client's SST, as before.
           'tax_code', cs.tax_code,
           'tax_pct', (select t.rate from public.tax_codes t where t.id = cs.tax_code_id),
           'service_id', cs.id)
           order by cs.created_at)
    into v_lines
    from public.client_services cs
   where cs.id = any(p_services);
  if v_lines is null then return jsonb_build_object('error', 'no-lines'); end if;
  /* A line's tax code is one the team holds and offers (2026-10-22). */
  if exists (select 1 from public.client_services cs
              where cs.id = any(p_services) and cs.tax_code is not null
                and not exists (select 1 from public.tax_codes t where t.id = cs.tax_code_id and t.active)) then
    return jsonb_build_object('error', 'bad-tax');
  end if;

  /* The price is the database's (audit S4, 2026-10-10), worked as the
     letter draws it (js/documents.js priceOf, js/money.js rateFor): each
     line's rate with its term on it, rounded to the cent. Where every line
     of more than a month shares one term, those lines are priced by the
     month and times the term, and a line of one month is a one-off item
     with its own SST (2026-10-15: a one-off item beside them no longer
     turns the letter into one whole total); otherwise every line is its
     whole amount. SST at the rate in force today unless the client is
     exempt. The page's figures are kept only where they agree to the sen,
     so a line changed since the sheet opened, or a figure typed in a
     browser, is refused (`stale`) and the sheet reads the lines again. */
  select case when count(distinct greatest(1, coalesce(cs.tenure, 1)))
                     filter (where greatest(1, coalesce(cs.tenure, 1)) > 1) = 1
              then max(greatest(1, coalesce(cs.tenure, 1))) else 0 end
    into v_term
    from public.client_services cs where cs.id = any(p_services);
  /* A letter whose every line came from one quotation is priced as that
     quotation was (audit F, 2026-10-17), exactly as `quote_price` and
     `quote_adjust` total it (2026-10-17, the review's finding 7): a line
     the quotation bills by the month (`quotation_offer` ticks its term) is
     a monthly line whatever months Build quote gave it, its percentage
     taken once on their subtotal; a line with no term is one-off; SST at
     the quotation's rate. The page's figures are held to the same price
     (js/documents.js priceOf). */
  select case when count(*) filter (where cs.quotation_id is null) = 0
                   and count(distinct cs.quotation_id) = 1 then min(cs.quotation_id::text)::uuid end,
         coalesce(bool_and(greatest(1, coalesce(cs.tenure, 1)) = 1) filter (where not coalesce(cs.term_adjust, false)), true),
         coalesce(max(cs.term_pct) filter (where coalesce(cs.term_adjust, false)), 0)
    into v_qid, v_tadj, v_tp
    from public.client_services cs where cs.id = any(p_services);
  /* Only while the quotation still stands (2026-10-17, the review's
     finding 2): unexpired by Malaysia's day and not removed. A renewal, or a
     letter replacing one after the quotation lapsed, is priced on today's
     rates, as any other letter. */
  if v_qid is not null and v_tadj and not coalesce(p_renewal, false) then
    select * into v_q from public.quotations q
     where q.id = v_qid and q.removed_at is null
       and q.valid_until >= v_on;
  end if;
  if v_q.id is not null then
    /* As quote_adjust totals it: the monthly lines' subtotal of quantity ×
       rate, the percentage once on it; where every one runs the quotation's
       term, a month's excl. SST, its SST rounded once, times the term; where
       Build quote gave a line months of its own, the whole span (each line's
       amount × its months) with the percentage and SST taken once on it.
       One-off lines and their SST apart. */
    v_qterm := greatest(1, coalesce((v_q.totals->>'term')::int, 1));
    v_pct := case when cl.sst_applies is false then 0
                  else coalesce((v_q.totals->>'sst_pct')::numeric, 0) end;
    /* The lines as the quotation reads them (a line with its term ticked is
       monthly, on its own months), totalled by the one calculation every
       quotation shares (2026-10-18). */
    v_qt := public.quote_totals(
      (select coalesce(jsonb_agg(jsonb_build_object(
                'basis', case when coalesce(cs.term_adjust, false) then 'month' else 'once' end,
                'qty', coalesce(cs.qty, 0), 'rate', coalesce(cs.rate, 0),
                'months', greatest(1, coalesce(cs.tenure, 1)),
                /* each line its own percentage, as the quotation priced it
                   (2026-11-24); one with none takes the largest held */
                'pct', case when coalesce(cs.term_adjust, false) then cs.term_pct end,
                'sst', (select t.rate from public.tax_codes t where t.id = cs.tax_code_id))), '[]'::jsonb)
         from public.client_services cs where cs.id = any(p_services)),
      v_qterm, v_tp, v_pct);
    v_month := jsonb_typeof(v_qt->'month') = 'object';
    v_once := coalesce((v_qt->'once'->>'subtotal')::numeric, 0);
    v_otax := coalesce((v_qt->'once'->>'sst')::numeric, 0);
    if not v_month then
      v_sub := round(v_once, 2);
      v_tax := v_otax;
    elsif (v_qt->>'even')::boolean then
      v_each := (v_qt->'month'->>'excl')::numeric;
      v_etax := (v_qt->'month'->>'sst')::numeric;
      /* As the page totals it (js/documents.js quotePrice): a month incl.
         SST rounded, times the term, beside the one-off items incl. SST
         (2026-11-07: 1.5 × 333.33 for 12 months is 6,480.00, never
         6,479.94). */
      v_sub := round(round(v_each * v_qterm, 2) + v_once, 2);
      v_tax := v_etax * v_qterm + v_otax;
      v_tot := round(round(v_each + v_etax, 2) * v_qterm, 2) + round(v_once + v_otax, 2);
    else
      v_sub := (v_qt->>'span_excl')::numeric + round(v_once, 2);
      v_tax := (v_qt->>'span_incl')::numeric + round(v_once, 2) + v_otax - v_sub;
    end if;
    if not (v_month and (v_qt->>'even')::boolean) then v_tot := v_sub + v_tax; end if;
    /* The letter keeps what it was priced on, so a redraw prints the same:
       the quotation, its SST and its term (a snapshot with no `quote_term`
       was priced before this, and redraws as it was). */
    select jsonb_agg(l.e || jsonb_build_object('quotation_id', v_qid, 'quote_sst', v_pct, 'quote_term', v_qterm) order by l.n)
      into v_lines from jsonb_array_elements(v_lines) with ordinality l(e, n);
  else
    v_pct := case when cl.sst_applies is false then 0
                  else public.app_setting_must('sst_pct', v_on) end;
    /* Each line at its own SST rate (2026-10-22): its tax code's, else the
       client's. The SST is worked a rate at a time, rounded once each, so
       a letter on one rate prices as it always did. */
    with x as (
      select greatest(1, coalesce(cs.tenure, 1)) as n,
             coalesce(cs.qty, 0) *
             round(coalesce(cs.rate, 0) *
               case when cs.term_adjust is false then 1
                    when cs.term_pct is not null then 1 + cs.term_pct / 100
                    else case greatest(1, coalesce(cs.tenure, 1))
                           when 3 then 1 / 0.9 when 12 then 0.95 when 24 then 0.9 else 1 end
               end, 2) as v,
             coalesce((select t.rate from public.tax_codes t where t.id = cs.tax_code_id), v_pct) as r
        from public.client_services cs where cs.id = any(p_services)
    ), y as (
      select r,
             coalesce(sum(v) filter (where v_term > 0 and n = v_term), 0) as e,
             coalesce(sum(v * n) filter (where v_term = 0 or n <> v_term), 0) as o
        from x group by r
    )
    select coalesce(sum(e), 0), coalesce(sum(o), 0),
           coalesce(sum(round(e * r) / 100), 0), coalesce(sum(round(o * r) / 100), 0)
      into v_each, v_once, v_etax, v_otax
      from y;
    v_sub := round(v_each * greatest(v_term, 1), 2) + round(v_once, 2);
    v_tax := round(v_etax * greatest(v_term, 1), 2) + v_otax;
    v_tot := round(round(v_each + v_etax, 2) * greatest(v_term, 1), 2) + round(v_once + v_otax, 2);
  end if;
  if abs(coalesce(p_subtotal, -1) - v_sub) > 0.01 or abs(coalesce(p_tax, -1) - v_tax) > 0.01
     or abs(coalesce(p_total, -1) - v_tot) > 0.01 then
    return jsonb_build_object('error', 'stale', 'subtotal', v_sub, 'tax', v_tax, 'total', v_tot);
  end if;

  -- A typed reference spends no sequence number: the counter is the office's
  -- record of how many letters it has issued this month, and a person filling
  -- a gap by hand has not issued one more.
  if v_no is null then
    -- The month is Malaysian, because the office that numbers the letter is.
    v_ym := to_char(v_on, 'YYMM');

    -- The counter still advances on every automatic issue, and the upsert's
    -- row lock is what makes the scan below safe: a second issuer blocks here
    -- until the first has committed its letter, so the two never read the same
    -- gap as free. What the counter gives is a bound to scan within, not the
    -- number itself.
    insert into public.client_document_seq (client_id, ym, next_val)
         values (p_client, v_ym, 2)
    on conflict (client_id, ym)
      do update set next_val = public.client_document_seq.next_val + 1
      returning next_val - 1 into v_seq;

    -- The lowest free slot, not the counter's own value. A letter removed
    -- releases its reference (serial_taken stopped counting removed letters on
    -- 2026-09-20), and without this the automatic path still counted upward
    -- past the gap: a client whose first two letters were issued in testing
    -- and removed started at 03 for ever. The counter is at least the number
    -- of letters issued this month, so a free slot exists at or below it
    -- unless somebody has typed references over the same range by hand; the
    -- cap covers that and refuses rather than looping.
    --
    -- Two digits is the floor, not the ceiling: the hundredth letter of a month
    -- widens to three rather than wrapping. Not lpad(): Postgres pads AND
    -- truncates to the width it is given, so lpad('100', 2, '0') is '10' and the
    -- hundredth letter would collide with the tenth.
    v_try := 1;
    loop
      v_no := 'AQL/' || cl.client_code || '/' || v_ym ||
              case when v_try < 100 then lpad(v_try::text, 2, '0') else v_try::text end;
      exit when not public.serial_taken(v_no);
      v_try := v_try + 1;
      if v_try > greatest(v_seq, 1) + 200 then
        return jsonb_build_object('error', 'no-serial');
      end if;
    end loop;
  end if;

  insert into public.client_documents
    (client_id, kind, number, issued_at, market, subtotal, tax, total,
     bill_to, lines, issued_by, client_code, idem_key)
  values
    (p_client, 'offer', v_no, v_on,
     public.client_bill_market(cl.market, cl.bill_sgd),
     -- the database's own figures, never the page's: the sen allowed
     -- above is for the stale check alone (2026-11-24)
     round(v_sub, 2), round(v_tax, 2), round(v_tot, 2),
     jsonb_build_object(
       'name', coalesce(cl.name, ''), 'legal_name', coalesce(cl.legal_name, ''),
       'address', coalesce(cl.billing_address, ''), 'regno', coalesce(cl.company_no, ''),
       'regno_old', coalesce(cl.company_no_old, ''), 'tin', coalesce(cl.tin, ''),
       'sst_no', coalesce(cl.sst_no, ''), 'sst_applies', cl.sst_applies is not false,
       'contact', coalesce(ct.name, ''), 'contact_role', coalesce(ct.role, ''),
       'contact_salutation', coalesce(ct.salutation, ''),
       -- A Singapore client billed in RM: its market and the rate in force,
       -- so the letter reads its figure in S$ beside it, as issued.
       'market', coalesce(cl.market, 'MY'),
       'fx_sgd', case when cl.market = 'SG' and not cl.bill_sgd then public.app_setting('fx_sgd', v_on) end,
       'phone', coalesce(ct.phone, ''), 'email', coalesce(ct.email, ''),
       'finance_email', coalesce(cl.finance_email, ''),
       'client_code', cl.client_code,
       'entity_id', v_ent.id,
       'owner', coalesce(p_deal ->> 'owner', ''), 'source', coalesce(p_deal ->> 'source', ''),
       'industry', coalesce(p_deal ->> 'industry', ''), 'stage', coalesce(p_deal ->> 'stage', ''),
       'enquiry', coalesce(p_deal ->> 'enquiry', ''),
       'terms', v_terms,
       -- The validity is one of the points typed (2026-10-23): a letter
       -- sent with it in its terms prints none of its own.
       'terms_own', coalesce(p_deal ->> 'terms_own', '') = 'true'),
     v_lines, coalesce(me.name, who), cl.client_code, nullif(btrim(p_idem), ''))
  returning id into v_id;

  insert into public.client_document_services (document_id, service_id)
    select v_id, s.id from unnest(p_services) s(id)
    on conflict do nothing;

  if p_replaces is not null then
    update public.client_documents set superseded_by = v_id where id = p_replaces;
    insert into public.activity_log (actor, action, subject, detail)
    values (who, 'document.superseded', cl.name, v_old.number || ' replaced by ' || v_no);
  end if;

  select count(*) into v_n from public.client_document_services where document_id = v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (who, 'document.issued', cl.name, v_no || ' · ' || v_n || ' line' || case when v_n = 1 then '' else 's' end);

  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_no);
exception
  when unique_violation then
    -- Two presses that raced past the idempotency read: the loser reads the
    -- winner's letter back rather than making a second one.
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.client_documents
        where client_id = p_client and idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then
        return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'number', v_old.number);
      end if;
    end if;
    -- A typed reference two people sent at once: the loser is told the
    -- reference is spent rather than that "two letters were issued at once",
    -- which names a cause they cannot act on.
    if nullif(btrim(coalesce(p_serial, '')), '') is not null then
      return jsonb_build_object('error', 'serial-taken');
    end if;
    return jsonb_build_object('error', 'clash');
end $$;

create or replace function public.ops_tasks_revision_due()
returns trigger
language plpgsql security definer set search_path = public as $$
declare v_day date; v_due timestamptz;
begin
  if new.stage_key <> 'revision_client' or old.stage_key is not distinct from new.stage_key then return null; end if;
  v_day := (now() at time zone public.agency_tz())::date;
  v_due := ((public.ops_add_business_days(v_day::timestamp at time zone public.agency_tz(),
              public.app_setting_must('revision_due_days', v_day)::integer)
             at time zone public.agency_tz())::date::timestamp) at time zone 'UTC';
  if new.current_final_due_at is not null and new.current_final_due_at >= v_due then return null; end if;
  update public.ops_tasks set current_final_due_at = v_due, updated_at = now() where id = new.id;
  perform public.ops_log(new.id, 'due_changed',
    jsonb_build_object('kind', 'final', 'value', new.current_final_due_at),
    jsonb_build_object('kind', 'final', 'value', v_due),
    jsonb_build_object('reason', 'client_request', 'note', 'The client asked for changes.', 'auto', true));
  return null;
end $$;

create or replace function public.perf_points_at(p_severity integer, p_repeated boolean, p_late boolean,
                                                 p_vic boolean, p_at date)
returns numeric
language sql stable security definer set search_path = public as $$
  select (- coalesce(case p_severity when 1 then public.perf_setting('ded_l1', p_at) when 2 then public.perf_setting('ded_l2', p_at)
                                    when 3 then public.perf_setting('ded_l3', p_at) when 4 then public.perf_setting('ded_l4', p_at) end, 0)
          - case when p_repeated then public.perf_setting('ded_repeat', p_at) else 0 end
          - case when p_late then public.perf_setting('ded_late', p_at) else 0 end)
         * case when p_vic then public.perf_setting_must('ded_vic', p_at) else 1 end
$$;

create or replace function public.campaign_options_posted()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_day date; v_cur text; v_days int;
begin
  if new.state is distinct from 'posted' or old.state in ('posted', 'completed') then return new; end if;
  begin
    v_day := coalesce((select min(p.published_at) from public.option_posts p where p.option_id = new.id),
                      (now() at time zone public.agency_tz())::date);
    select r.currency into v_cur from public.creator_pay_requests r
     where r.creator_id = new.creator_id and r.status = 'approved' order by r.decided_at desc limit 1;
    v_days := public.app_setting_must(case when coalesce(v_cur, public.agency('currency')) = public.agency('currency') then 'creator_pay_days_myr' else 'creator_pay_days_other' end, v_day)::int;
    new.posted_on := coalesce(new.posted_on, v_day);
    new.pay_by := coalesce(new.pay_by,
      (public.ops_add_business_days((new.posted_on::timestamp at time zone public.agency_tz()), v_days) at time zone public.agency_tz())::date);
  exception when others then
    return new;
  end;
  return new;
end $$;

create or replace function public.quote_tax_snap(p_snap jsonb, p_client uuid, p_at date)
returns jsonb
language sql stable set search_path = public as $$
  select jsonb_set(coalesce(p_snap, '{}'::jsonb), '{settings}',
           coalesce(p_snap->'settings', '{}'::jsonb) || jsonb_build_object('sst_pct',
             case when exists (select 1 from public.clients c where c.id = p_client and c.sst_applies is false) then 0
                  else public.app_setting_must('sst_pct', p_at) end))
$$;

create or replace function public.hiring_reply_by(p_invited timestamptz, p_slots timestamptz[])
returns timestamptz language sql stable security definer set search_path = public as $$
  select least(public.hiring_day_end(p_invited, public.app_setting_must('hiring_reply_days',
           (p_invited at time zone public.agency_tz())::date)::int),
         (select max(s) from unnest(p_slots) s));
$$;

create or replace function public.perf_recognitions_mine()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_gate jsonb; v_me public.team_members;
begin
  v_gate := public.perf_mine_gate();
  if v_gate is not null then return v_gate; end if;
  v_me := public.ops_me();
  return jsonb_build_object(
    'received', coalesce((select jsonb_agg(public.perf_recognition_json(r) order by r.created_at desc)
                            from public.perf_recognitions r
                           where r.team_member_id = v_me.id and r.status <> 'withdrawn'), '[]'::jsonb),
    'given', coalesce((select jsonb_agg(public.perf_recognition_json(r) order by r.created_at desc)
                         from public.perf_recognitions r
                        where r.giver_id = v_me.id and r.status <> 'withdrawn'), '[]'::jsonb),
    'confirm', public.perf_setting_must('rec_confirm', public.perf_today()) <> 0);
end $$;

create or replace function public.perf_recognition_give(p_to uuid, p_category text, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_gate jsonb; v_me public.team_members; v_to public.team_members; v_note text := btrim(coalesce(p_note, ''));
  v_today date := public.perf_today(); x public.perf_recognitions; v_on boolean;
begin
  v_gate := public.perf_mine_gate();
  if v_gate is not null then return v_gate; end if;
  v_me := public.ops_me();
  -- one press at a time a giver: two at once passed the same-press and
  -- daily checks together (2026-11-24)
  perform pg_advisory_xact_lock(hashtext('rec:' || coalesce(v_me.id::text, '')));
  if p_to is null then return jsonb_build_object('error', 'bad-colleague'); end if;
  if p_to = v_me.id then return jsonb_build_object('error', 'own'); end if;
  select * into v_to from public.team_members t
   where t.id = p_to and t.active and not coalesce(t.system, false) and t.removed_at is null;
  if v_to.id is null then return jsonb_build_object('error', 'bad-colleague'); end if;
  if p_category is null or p_category not in ('helped', 'effort', 'praise') then
    return jsonb_build_object('error', 'bad-category');
  end if;
  if char_length(v_note) < 3 then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(v_note) > 500 then return jsonb_build_object('error', 'too-long'); end if;
  -- The same press again: the first answer stands.
  select * into x from public.perf_recognitions r
   where r.giver_id = v_me.id and r.team_member_id = p_to and r.category = p_category and r.note = v_note
     and r.status <> 'withdrawn' and r.created_at > now() - interval '10 minutes'
   order by r.created_at desc limit 1;
  if x.id is not null then
    return jsonb_build_object('ok', true, 'again', true, 'recognition', public.perf_recognition_json(x));
  end if;
  if (select count(*) from public.perf_recognitions r
       where r.giver_id = v_me.id and r.given_on = v_today) >= 10 then
    return jsonb_build_object('error', 'too-many');
  end if;
  v_on := public.perf_setting_must('rec_confirm', v_today) <> 0;
  insert into public.perf_recognitions (giver_id, team_member_id, category, note, given_on, status, period, decided_at)
  values (v_me.id, p_to, p_category, v_note, v_today,
          case when v_on then 'waiting' else 'confirmed' end,
          case when v_on then null else public.perf_recognition_month(p_to, v_today, v_today) end,
          case when v_on then null else now() end)
  returning * into x;
  perform public.perf_log((select r.id from public.perf_reviews r
                            where r.team_member_id = x.team_member_id and r.period = coalesce(x.period, date_trunc('month', x.given_on)::date)),
    x.team_member_id, 'recognition.given', jsonb_build_object('recognition', x.id, 'category', x.category,
      'period', coalesce(x.period, date_trunc('month', x.given_on)::date), 'confirmed', not v_on));
  perform public.perf_notify(x.team_member_id, 'perf.recognition',
    v_me.name || ' recognised you: ' || case x.category when 'helped' then 'Helped a colleague'
                                                       when 'effort' then 'Extra effort' else 'Client praise' end || '.',
    'recognition:' || x.id || ':given');
  return jsonb_build_object('ok', true, 'recognition', public.perf_recognition_json(x));
end $$;

create or replace function public.health_daily(p_today date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today  date := coalesce(p_today, public.health_today());
  v_days   integer := public.app_setting_must('health_remind_days', coalesce(p_today, public.health_today()))::integer;
  v_alert  boolean := public.app_setting_must('health_alert', coalesce(p_today, public.health_today())) = 1;
  v_hol    boolean := public.public_holiday_on(coalesce(p_today, public.health_today())) is not null;
  v_p      jsonb;
  v_end    date;
  m        record;
  a        record;
  n        integer := 0;
begin
  for m in select t.id, t.name from public.team_members t
            where t.active and not coalesce(t.system, false) order by t.id loop
    v_p := public.health_period(m.id, v_today);
    v_end := (v_p ->> 'end')::date;
    if v_days > 0 and not v_hol and (v_p ->> 'due')::boolean and public.health_agreed(m.id)
       and v_today >= (v_p ->> 'start')::date + v_days and v_today <= v_end then
      insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
      values (m.id, null, 'health.remind',
              'Check in on your health by ' || public.register_day(v_end) || ' (' || trim(to_char(v_end, 'FMDay')) || ').',
              null, 'health.remind.' || m.id || '.' || (v_p ->> 'start'))
      on conflict (dedupe_key) do nothing;
      if found then n := n + 1; end if;
    end if;
    if v_alert and coalesce((v_p #>> '{load,heavy}')::boolean, false) then
      for a in select t.id from public.team_members t
                where t.active and t.id <> m.id and not coalesce(t.system, false)
                  and (coalesce(t.is_admin, false) or t.role = 'admin') loop
        insert into public.ops_notifications (team_member_id, task_id, kind, title, body, link, dedupe_key)
        values (a.id, null, 'health.load', 'Check in with ' || m.name || '.',
                'Their work this week is near their weekly capacity.',
                'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=health',
                'health.load.' || m.id || '.' || (v_p #>> '{load,week}') || '.' || a.id)
        on conflict (dedupe_key) do nothing;
        n := n + 1;
      end loop;
    end if;
  end loop;
  return n;
end $$;

create or replace function public.meta_checks_on()
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_setting_must('meta_checks', (now() at time zone public.agency_tz())::date) = 1
     and public.ops_granted('reports.meta', 'work')
$$;

create or replace function public.ops_priority_by(p_set timestamptz, p_level smallint)
returns timestamptz
language sql stable security definer set search_path = public as $$
  select p_set + make_interval(hours => public.app_setting_must(
           'priority_' || case p_level when 1 then 'urgent' when 2 then 'high' else 'medium' end || '_hours',
           (p_set at time zone public.agency_tz())::date)::integer)
   where p_level in (1, 2, 4) and p_set is not null
$$;

create or replace function public.client_details_link(p_client uuid, p_reset boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_cl   public.clients;
  v_f    public.client_detail_forms;
  v_key  text;
  v_days int;
begin
  if me.id is null or not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  select * into v_f from public.client_detail_forms f
   where f.client_id = p_client and f.voided_at is null and f.submitted_at is null and f.expires_at > now()
   order by f.created_at desc limit 1;
  if v_f.id is not null and not coalesce(p_reset, false) then
    return jsonb_build_object('ok', true, 'id', v_f.id, 'key', v_f.access_key, 'expires_at', v_f.expires_at);
  end if;
  update public.client_detail_forms f set voided_at = now()
   where f.client_id = p_client and f.voided_at is null and f.submitted_at is null;
  loop
    v_key := public.new_link_key();
    exit when not exists (select 1 from public.client_detail_forms f where f.access_key = v_key);
  end loop;
  v_days := public.app_setting_must('details_form_days', (now() at time zone public.agency_tz())::date)::int;
  insert into public.client_detail_forms (client_id, access_key, created_by, expires_at)
  values (p_client, v_key, (select t.id from public.team_members t where t.id = me.id), now() + make_interval(days => v_days))
  returning * into v_f;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.edited', v_cl.name,
          case when coalesce(p_reset, false) then 'Details form link reset' else 'Details form link created' end);
  return jsonb_build_object('ok', true, 'id', v_f.id, 'key', v_f.access_key, 'expires_at', v_f.expires_at);
end $$;

create or replace function public.supplier_link(p_id uuid, p_reset boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  f     public.supplier_forms;
  v_key text;
  v_days int;
  v_purpose text;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into s from public.suppliers x where x.id = p_id;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_purpose := case when s.status = 'pending' then 'details' else 'update' end;
  select * into f from public.supplier_forms x
   where x.supplier_id = p_id and x.voided_at is null and x.submitted_at is null and x.expires_at > now()
   order by x.created_at desc limit 1;
  if f.id is not null and not coalesce(p_reset, false) then
    return jsonb_build_object('ok', true, 'id', f.id, 'key', f.access_key, 'expires_at', f.expires_at, 'purpose', f.purpose);
  end if;
  update public.supplier_forms x set voided_at = now()
   where x.supplier_id = p_id and x.voided_at is null and x.submitted_at is null;
  loop
    v_key := public.new_link_key();
    exit when not exists (select 1 from public.supplier_forms x where x.access_key = v_key);
  end loop;
  v_days := public.app_setting_must('details_form_days', (now() at time zone public.agency_tz())::date)::int;
  insert into public.supplier_forms (supplier_id, access_key, created_by, expires_at, purpose)
  values (p_id, v_key, me.id, now() + make_interval(days => v_days), v_purpose)
  returning * into f;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', coalesce(s.name, s.code),
          s.code || ' · ' || case when v_purpose = 'update' then 'Update link' else 'Details form link' end ||
          case when coalesce(p_reset, false) then ' reset' else ' created' end);
  return jsonb_build_object('ok', true, 'id', f.id, 'key', f.access_key, 'expires_at', f.expires_at, 'purpose', f.purpose);
end $$;

create or replace function public.abroad_state()
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare
  t public.team_members := public.abroad_who();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_admin boolean;
  a public.team_abroad;
begin
  if t.id is null then return jsonb_build_object('team', false); end if;
  v_admin := t.is_admin or t.role = 'admin';
  select * into a from public.team_abroad x where x.team_member_id = t.id order by x.asked_at desc limit 1;
  return jsonb_build_object(
    'team', true, 'admin', v_admin, 'country', public.request_country(),
    'held', not public.team_place_ok(v_admin, t.id),
    'today', v_today,
    'days', public.app_setting_must('abroad_days', v_today)::int,
    'request', case when a.id is null then null else jsonb_build_object(
      'id', a.id, 'status', case when a.status = 'approved' and a.until < v_today then 'expired' else a.status end,
      'until', a.until, 'country', a.country, 'reason', a.reason, 'note', a.note,
      'asked_at', a.asked_at, 'decided_at', a.decided_at) end);
end $$;

create or replace function public.abroad_list()
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object(
    'today', v_today,
    'days', public.app_setting_must('abroad_days', v_today)::int,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'member', a.team_member_id, 'name', m.name, 'code', m.staff_code,
        'country', a.country, 'reason', a.reason, 'until', a.until, 'note', a.note,
        'status', case when a.status = 'approved' and a.until < v_today then 'expired' else a.status end,
        'asked_at', a.asked_at, 'decided_at', a.decided_at,
        'decided_by', (select d.name from public.team_members d where d.id = a.decided_by))
        order by (a.status = 'waiting') desc, (a.status = 'approved' and a.until >= v_today) desc, a.asked_at desc)
      from public.team_abroad a join public.team_members m on m.id = a.team_member_id
     where a.status = 'waiting' or (a.status = 'approved' and a.until >= v_today)
        or a.asked_at > now() - interval '90 days'), '[]'::jsonb));
end $$;

create or replace function public.abroad_decide(p_id uuid, p_approve boolean, p_until date default null, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int := public.app_setting_must('abroad_days', (now() at time zone public.agency_tz())::date)::int;
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), '');
  a public.team_abroad; v_name text;
begin
  if not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.team_abroad x where x.id = p_id for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if a.status <> 'waiting' then return jsonb_build_object('error', 'not-waiting'); end if;
  if char_length(coalesce(v_note, '')) > 300 then return jsonb_build_object('error', 'too-long'); end if;
  if coalesce(p_approve, false) and (p_until is null or p_until < v_today or p_until > v_today + v_days) then
    return jsonb_build_object('error', 'bad-until', 'max', v_today + v_days);
  end if;
  update public.team_abroad
     set status = case when p_approve then 'approved' else 'declined' end,
         until = case when p_approve then p_until else until end,
         note = v_note, decided_by = v_me.id, decided_at = now()
   where id = a.id;
  select m.name into v_name from public.team_members m where m.id = a.team_member_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Overseas access',
    coalesce(v_name, 'A colleague') || ': ' ||
    case when p_approve then 'approved until ' || public.register_day(p_until) else 'declined' end ||
    case when a.country <> '' then ' · from ' || a.country else '' end ||
    case when v_note is not null then ' · ' || v_note else '' end);
  insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
  values (a.team_member_id, 'abroad.decided',
    case when p_approve then 'Overseas access approved until ' || public.register_day(p_until)
         else 'Overseas access declined' end,
    v_note, 'abroad.decided:' || a.id)
  on conflict (dedupe_key) do nothing;
  return public.abroad_list();
end $$;

create or replace function public.abroad_request(p_reason text, p_until date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.team_members := public.abroad_who();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int := public.app_setting_must('abroad_days', (now() at time zone public.agency_tz())::date)::int;
  v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  v_country text := public.request_country();
  v_id uuid;
begin
  if t.id is null then return jsonb_build_object('error', 'denied'); end if;
  if t.is_admin or t.role = 'admin' then return jsonb_build_object('error', 'admin'); end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then return jsonb_build_object('error', 'bad-reason'); end if;
  if p_until is null or p_until < v_today or p_until > v_today + v_days then
    return jsonb_build_object('error', 'bad-until', 'max', v_today + v_days);
  end if;
  select x.id into v_id from public.team_abroad x
   where x.team_member_id = t.id and x.status = 'waiting' order by x.asked_at desc limit 1 for update;
  if v_id is null then
    insert into public.team_abroad (team_member_id, country, reason, until)
    values (t.id, v_country, v_reason, p_until) returning id into v_id;
  else
    update public.team_abroad set country = v_country, reason = v_reason, until = p_until, asked_at = now(), reminded_at = null
     where id = v_id;
  end if;
  insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
  select m.id, 'abroad.request', 'Overseas access requested · ' || t.name,
         case when v_country <> '' then 'From ' || v_country || ' · ' else '' end ||
         'until ' || public.register_day(p_until) || ' · ' || v_reason,
         'abroad:' || v_id || ':' || m.id || ':' || to_char(now() at time zone public.agency_tz(), 'YYYYMMDDHH24MI')
    from public.team_members m
   where m.active and (m.is_admin or m.role = 'admin')
  on conflict (dedupe_key) do nothing;
  return public.abroad_state();
end $$;

create or replace function public.abroad_remind()
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_hours numeric := public.app_setting_must('abroad_remind_hours', (now() at time zone public.agency_tz())::date);
  v_today date := (now() at time zone public.agency_tz())::date;
  v_n int := 0;
  r record;
begin
  if v_hours <= 0 then return 0; end if;
  for r in
    select x.id, x.country, x.reason, x.until, t.name
      from public.team_abroad x join public.team_members t on t.id = x.team_member_id
     where x.status = 'waiting' and t.active and x.until >= v_today
       and greatest(x.asked_at, coalesce(x.reminded_at, x.asked_at)) <= now() - make_interval(mins => (v_hours * 60)::int)
     order by x.asked_at
     for update of x skip locked
  loop
    update public.team_abroad set reminded_at = now() where id = r.id;
    insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
    select m.id, 'abroad.request', 'Overseas access waiting · ' || r.name,
           case when r.country <> '' then 'From ' || r.country || ' · ' else '' end ||
           'until ' || public.register_day(r.until) || ' · ' || r.reason,
           'abroad:' || r.id || ':remind:' || m.id || ':' || to_char(now() at time zone public.agency_tz(), 'YYYYMMDDHH24MI')
      from public.team_members m
     where m.active and (m.is_admin or m.role = 'admin')
    on conflict (dedupe_key) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.quote_reply_by(p_at timestamptz)
returns timestamptz
language sql stable security definer set search_path = public as $$
  select public.ops_add_business_days(p_at,
    public.app_setting_must('quote_reply_days', (p_at at time zone public.agency_tz())::date)::int)
$$;

create or replace function public.report_links_on()
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_setting_must('report_post_links', (now() at time zone public.agency_tz())::date) = 1
$$;

create or replace function public.quote_wa_allowed(p_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_cap numeric := public.app_setting_must('quote_wa_day', v_today);
  v_sent integer;
begin
  if v_cap <= 0 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('quote-web-wa-day', 0));
  -- p_id is kept for the signature; every message counts, a resend included.
  select count(*) into v_sent from public.wa_outbox o
    join public.quotations q on q.id = o.ref_id and q.source = 'website'
   where o.purpose = 'quote_ready' and o.state <> 'failed'
     and o.created_at >= (v_today::timestamp at time zone public.agency_tz());
  return v_sent < v_cap;
end $$;

create or replace function public.auto_send_set(p_kind text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_key   text := case p_kind when 'email' then 'auto_email_on' when 'whatsapp' then 'auto_whatsapp_on' end;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_key is null then return jsonb_build_object('error', 'bad-kind'); end if;
  v_was := public.app_setting_must(v_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.app_settings (key, from_date, value, set_by, set_at)
  values (v_key, v_today, v_to, me.id, now())
  on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          case p_kind when 'email' then 'Automatic emails: ' else 'Automatic WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wa_sent_recently(p_to_kind text, p_to uuid, p_purpose text, p_ref uuid, p_template text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_prep  jsonb;
  v_hours numeric := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  v_ref   uuid;
  v_tpl   text := coalesce(nullif(btrim(p_template), ''), '');
  w       public.wa_outbox;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  v_prep := public.wa_compose_prepare(p_to_kind, p_to, p_purpose, p_ref);
  if v_prep ? 'error' then return v_prep; end if;
  if v_hours <= 0 then return jsonb_build_object('ok', true, 'recent', false, 'hours', 0); end if;
  v_ref := case when p_purpose in ('feedback', 'representative') then (v_prep ->> 'client_id')::uuid
                when p_purpose = 'message' then null else p_ref end;
  select * into w from public.wa_outbox x
   where x.to_kind = p_to_kind and x.to_id = p_to
     and x.state in ('queued', 'sending', 'sent', 'unknown')
     and x.created_at > now() - make_interval(hours => v_hours::int)
     and ((x.purpose = p_purpose
           and x.ref_id is not distinct from v_ref
           and (p_purpose <> 'message' or x.template = v_tpl))
       -- a feedback request, a representative or a plain message: the same
       -- template to the same person, whatever purpose it was filed under
       or (p_purpose in ('feedback', 'representative', 'message') and v_tpl <> '' and x.template = v_tpl))
   order by x.created_at desc limit 1;
  if w.id is null then return jsonb_build_object('ok', true, 'recent', false, 'hours', v_hours); end if;
  return jsonb_build_object('ok', true, 'recent', true, 'hours', v_hours, 'at', w.created_at,
    'by', case when w.created_by = 'system' then null else w.created_by end, 'to', w.to_name, 'state', w.state);
end $$;

create or replace function public.ai_draft_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day timestamptz := public.ai_draft_day();
  v_month timestamptz := now() - interval '30 days';
  -- This calendar month in Malaysia, for what the calls cost.
  v_cal timestamptz := date_trunc('month', now() at time zone public.agency_tz()) at time zone public.agency_tz();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_uses constant text[] := array['drafts', 'checks', 'caption', 'script', 'picture', 'analysis', 'checklist', 'analytics', 'agent', 'next'];
begin
  if not public.ops_granted('reports.ai', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object(
    'limits', (select jsonb_object_agg(u, public.ai_cap(null, u)) from unnest(v_uses || array['per_report']) u),
    'cost', (select jsonb_build_object(
        'since', v_cal,
        'price_in', public.app_setting('ai_price_in', v_today),
        'price_out', public.app_setting('ai_price_out', v_today),
        'price_search', public.app_setting_must('ai_price_search', v_today),
        'price_image', public.app_setting_must('ai_price_image', v_today),
        'uses', count(*),
        'untracked', count(*) filter (where c.input_tokens is null),
        'input', coalesce(sum(c.input_tokens), 0),
        'output', coalesce(sum(c.output_tokens), 0),
        'searches', coalesce(sum(c.web_searches), 0),
        'usd', round(coalesce(sum(c.usd), 0), 2),
        'by', coalesce((select jsonb_object_agg(p.purpose, p.x) from (
            select c2.purpose, jsonb_build_object('uses', count(*), 'input', coalesce(sum(c2.input_tokens), 0),
                     'output', coalesce(sum(c2.output_tokens), 0), 'searches', coalesce(sum(c2.web_searches), 0),
                     'usd', round(coalesce(sum(c2.usd), 0), 2)) as x
              from (select d.purpose, d.input_tokens, d.output_tokens, d.web_searches,
                           (coalesce(d.input_tokens, 0) * public.app_setting('ai_price_in', (d.created_at at time zone public.agency_tz())::date)
                          + coalesce(d.output_tokens, 0) * public.app_setting('ai_price_out', (d.created_at at time zone public.agency_tz())::date)) / 1000000.0
                          + coalesce(d.web_searches, 0) * public.app_setting_must('ai_price_search', (d.created_at at time zone public.agency_tz())::date) / 1000.0
                          + case when d.purpose = 'picture' and coalesce(d.model, '') like 'gemini%' then public.app_setting_must('ai_price_image', (d.created_at at time zone public.agency_tz())::date) else 0 end as usd
                      from public.ai_drafts d where d.created_at >= v_cal and (d.outcome <> 'failed' or d.input_tokens is not null)) c2
             group by c2.purpose) p), '{}'::jsonb))
      from (select d.input_tokens, d.output_tokens, d.web_searches,
                   (coalesce(d.input_tokens, 0) * public.app_setting('ai_price_in', (d.created_at at time zone public.agency_tz())::date)
                  + coalesce(d.output_tokens, 0) * public.app_setting('ai_price_out', (d.created_at at time zone public.agency_tz())::date)) / 1000000.0
                  + coalesce(d.web_searches, 0) * public.app_setting_must('ai_price_search', (d.created_at at time zone public.agency_tz())::date) / 1000.0
                  + case when d.purpose = 'picture' and coalesce(d.model, '') like 'gemini%' then public.app_setting_must('ai_price_image', (d.created_at at time zone public.agency_tz())::date) else 0 end as usd
              from public.ai_drafts d where d.created_at >= v_cal and (d.outcome <> 'failed' or d.input_tokens is not null)) c),
    'resets_at', v_day + interval '1 day',
    'people', coalesce((select jsonb_agg(s.x order by s.x ->> 'name') from (
      select jsonb_build_object(
        'id', t.id, 'name', t.name, 'code', t.staff_code, 'group', g.name, 'group_slug', t.role,
        'admin', coalesce(t.is_admin, false) or t.role = 'admin',
        'used', jsonb_build_object('drafts', u.drafts, 'checks', u.checks, 'caption', u.caption, 'script', u.script, 'picture', u.picture,
                                   'analysis', u.analysis, 'checklist', u.checklist, 'analytics', u.analytics, 'agent', u.agent, 'next', u.nxt),
        'cap', (select jsonb_object_agg(k, public.ai_cap(t.id, k)) from unnest(v_uses) k),
        'own', coalesce((select jsonb_object_agg(split_part(l.scope, ':', 2), l.daily) from public.ai_draft_limits l
                          where l.scope like t.id::text || ':%' and l.daily is not null), '{}'::jsonb),
        'month', (select count(*) from public.ai_drafts d where d.team_member_id = t.id and d.created_at > v_month and d.outcome <> 'failed')) as x
        from public.team_members t
        left join public.team_roles g on g.slug = t.role
        cross join lateral (
          select count(*) filter (where d.purpose = 'draft') as drafts, count(*) filter (where d.purpose = 'check') as checks,
                 count(*) filter (where d.purpose = 'caption') as caption, count(*) filter (where d.purpose = 'script') as script,
                 count(*) filter (where d.purpose = 'picture') as picture,
                 count(*) filter (where d.purpose = 'analysis') as analysis, count(*) filter (where d.purpose = 'checklist') as checklist,
                 count(*) filter (where d.purpose = 'analytics') as analytics,
                 count(*) filter (where d.purpose = 'agent') as agent,
                 count(*) filter (where d.purpose = 'next') as nxt
            from public.ai_drafts d where d.team_member_id = t.id and d.created_at >= v_day and d.outcome <> 'failed') u
       -- Every active colleague may ask the assistant (the user, 2026-11-13:
       -- "all colleagues"), so every one is offered a limit.
       where t.active
    ) s), '[]'::jsonb));
end $$;

create or replace function public.careers_pool(p_key text, p_yes boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_months int := public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' or p_yes is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  if c.stage <> 'pool' or c.pool_consent is distinct from 'asked' then return jsonb_build_object('error', 'not-open'); end if;
  if p_yes then
    update public.hiring_candidates set pool_consent = 'yes', pool_until = now() + make_interval(months => v_months),
      last_step_at = now(), updated_at = now() where id = c.id;
  else
    update public.hiring_candidates set pool_consent = 'no', stage = 'closed', last_step_at = now(), updated_at = now() where id = c.id;
  end if;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.decided', case when p_yes then 'Agreed to the talent pool' else 'Declined the talent pool' end);
  perform public.hiring_tell(c.id, 'hiring.pool', case when p_yes then 'A candidate agreed to the talent pool' else 'A candidate declined the talent pool' end,
    c.position || '.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.careers_doc_of(p_key text, p_doc uuid)
returns public.hiring_docs language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; d public.hiring_docs;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' or p_doc is null then return null; end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null;
  if c.id is null or c.last_step_at + make_interval(days => v_days) <= now() then return null; end if;
  select * into d from public.hiring_docs where id = p_doc and candidate_id = c.id and state in ('sent', 'signed', 'confirmed', 'declined');
  return d;
end $$;

create or replace function public.portal_on(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.app_setting_must(p_key, (now() at time zone public.agency_tz())::date) = 1
$$;

create or replace function public.portal_switch_set(p_key text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_key is null or p_key not in ('ai_on', 'email_on', 'whatsapp_on') then return jsonb_build_object('error', 'bad-key'); end if;
  v_was := public.app_setting_must(p_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.app_settings (key, from_date, value, set_by, set_at)
  values (p_key, v_today, v_to, me.id, now())
  on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Portal switches',
          case p_key when 'ai_on' then 'AI: ' when 'email_on' then 'Email: ' else 'WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.auto_send_on(p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.portal_on(case p_kind when 'email' then 'email_on' else 'whatsapp_on' end)
     and public.app_setting_must(case p_kind when 'email' then 'auto_email_on' else 'auto_whatsapp_on' end,
                                     (now() at time zone public.agency_tz())::date) = 1
$$;

create or replace function public.usage_month_of(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public as $$
  /* One month's use, Malaysia's days [p_from, p_to). */
  with a as (
    select count(*) as runs, coalesce(sum(d.input_tokens), 0) as tin, coalesce(sum(d.output_tokens), 0) as tout,
           coalesce(sum((coalesce(d.input_tokens, 0) * public.app_setting_must('ai_price_in', (d.created_at at time zone public.agency_tz())::date)
                       + coalesce(d.output_tokens, 0) * public.app_setting_must('ai_price_out', (d.created_at at time zone public.agency_tz())::date)) / 1000000.0
                       + coalesce(d.web_searches, 0) * public.app_setting_must('ai_price_search', (d.created_at at time zone public.agency_tz())::date) / 1000.0
                       + case when d.purpose = 'picture' and coalesce(d.model, '') like 'gemini%'
                              then public.app_setting_must('ai_price_image', (d.created_at at time zone public.agency_tz())::date) else 0 end), 0) as usd
      from public.ai_drafts d
     where d.created_at >= p_from::timestamp at time zone public.agency_tz()
       and d.created_at < p_to::timestamp at time zone public.agency_tz()
  ), m as (
    select (select count(*) from public.client_emails e where e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.creator_emails e where e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.supplier_emails e where e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.system_emails e where e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz()) as emails,
           (select count(*) from public.wa_outbox w where w.created_at >= p_from::timestamp at time zone public.agency_tz() and w.created_at < p_to::timestamp at time zone public.agency_tz()) as whatsapp
  )
  select jsonb_build_object('ai_runs', a.runs, 'ai_tokens_in', a.tin, 'ai_tokens_out', a.tout, 'ai_usd', round(a.usd::numeric, 2),
                            'emails', m.emails, 'whatsapp', m.whatsapp)
    from a, m
$$;

create or replace function public.usage_report(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_m date;
  v_size bigint := pg_database_size(current_database());
  v_limit numeric;
begin
  if not public.ops_granted('team.settings', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_m := date_trunc('month', least(coalesce(p_month, v_today), v_today))::date;
  v_limit := public.app_setting_must('plan_db_mb', v_today);
  return jsonb_build_object(
    'month', v_m,
    'this', public.usage_month_of(v_m, least((v_m + interval '1 month')::date, v_today + 1)),
    'last', public.usage_month_of((v_m - interval '1 month')::date, v_m),
    'db', jsonb_build_object('bytes', v_size, 'limit_mb', v_limit,
            'alert_pct', public.app_setting_must('plan_db_alert_pct', v_today),
            'pct', round(v_size / (v_limit * 1048576.0) * 100, 1),
            'tables', coalesce((select jsonb_agg(jsonb_build_object('name', t.relname, 'bytes', t.b) order by t.b desc)
                                  from (select c.relname, pg_total_relation_size(c.oid) as b
                                          from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                         where n.nspname = 'public' and c.relkind = 'r'
                                         order by 2 desc limit 5) t), '[]'::jsonb)),
    's3', (select jsonb_build_object('ran_at', s.ran_at, 'files', s.listed, 'bytes', s.listed_bytes)
             from public.s3_sweeps s where coalesce(s.failed, 0) = 0 and s.listed is not null
            order by s.ran_at desc limit 1));
end $$;

create or replace function public.usage_watch(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (p_now at time zone public.agency_tz())::date;
  v_m date := date_trunc('month', v_today)::date;
  v_last jsonb;
  v_size bigint := pg_database_size(current_database());
  v_limit numeric := public.app_setting_must('plan_db_mb', v_today);
  v_alert numeric := public.app_setting_must('plan_db_alert_pct', v_today);
  v_pct numeric;
  v_told int := 0;
  v_n int;
  v_words text;
begin
  v_pct := round(v_size / (v_limit * 1048576.0) * 100, 1);
  if extract(day from v_today) = 1 then
    v_last := public.usage_month_of((v_m - interval '1 month')::date, v_m);
    v_words := concat_ws(' · ',
      'Database ' || round(v_size / 1048576.0) || ' MB of ' || v_limit || ' MB',
      'AI ' || (v_last ->> 'ai_runs') || case when (v_last ->> 'ai_runs')::int = 1 then ' run' else ' runs' end
            || ', about US$ ' || to_char((v_last ->> 'ai_usd')::numeric, 'FM999,990.00'),
      (v_last ->> 'emails') || case when (v_last ->> 'emails')::int = 1 then ' email' else ' emails' end,
      (v_last ->> 'whatsapp') || case when (v_last ->> 'whatsapp')::int = 1 then ' WhatsApp message' else ' WhatsApp messages' end) || '.';
    insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
    select t.id, 'usage.month', 'Usage for ' || (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sept','Oct','Nov','Dec'])[extract(month from (v_m - interval '1 month'))::int] || ' ' || extract(year from (v_m - interval '1 month'))::int, v_words,
           'usage.month.' || to_char(v_m, 'YYYY-MM') || '.' || t.id
      from public.team_members t
     where t.active and t.is_admin
    on conflict (dedupe_key) do nothing;
    get diagnostics v_n = row_count; v_told := v_told + v_n;
  end if;
  if v_pct >= v_alert then
    insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
    select t.id, 'usage.limit', 'Database nearly full',
           'The database holds ' || round(v_size / 1048576.0) || ' MB of the database plan''s ' || v_limit || ' MB (' || v_pct || '%). Upgrade the plan or remove data that is no longer needed.',
           'usage.limit.' || to_char(v_m, 'YYYY-MM') || '.' || t.id
      from public.team_members t
     where t.active and t.is_admin
    on conflict (dedupe_key) do nothing;
    get diagnostics v_n = row_count; v_told := v_told + v_n;
  end if;
  return jsonb_build_object('db_pct', v_pct, 'told', v_told);
end $$;

create or replace function public.ops_timeliness(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare
  out jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date;
  v_to date;
  v_live boolean;
  v_all boolean := public.ops_granted('ops.all', 'view');
begin
  if not public.ops_granted('ops.reports', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '800 days' then
    return jsonb_build_object('error', 'bad-range');
  end if;
  v_from := (p_from at time zone public.agency_tz())::date;
  v_to := ((p_to - interval '1 microsecond') at time zone public.agency_tz())::date;
  v_live := p_to >= now() - interval '10 minutes';

  with
  base as (
    select t.id, t.task_no, t.title, t.client_id, t.created_at, t.completed_at, t.engagement_id,
           (t.current_final_due_at at time zone public.agency_tz())::date as due_d,
           case t.source_type when 'report_ads' then 'ads' when 'report_social' then 'social'
                else case when w.key = 'task' then 'task' else 'content' end end as kind,
           (select a.team_member_id from public.ops_task_assignees a
             where a.task_id = t.id and a.responsibility = 'owner'
             order by a.ended_at nulls first, a.assigned_at desc limit 1) as owner_id,
           (select min(e.created_at) from public.ops_task_events e
              join public.ops_workflow_stages s on s.workflow_id = t.workflow_id and s.key = e.to_value ->> 'stage_key'
             where e.task_id = t.id and e.event_type = 'stage_changed' and s.stage_group = 'client_review') as review_at
      from public.ops_tasks t
      join public.ops_workflows w on w.id = t.workflow_id
     where t.cancelled_at is null and t.archived_at is null
       and t.created_at < p_to
       and (t.completed_at is null or t.completed_at >= p_from - interval '120 days')
       and public.ops_task_in_scope(t.id)
  ),
  /* A month's report is delivered the day it was marked sent: the first
     version sent of the month's own report (never one on request). */
  rep as (
    select b.id, min(r.sent_on) as sent_on, max(s.ends) as span_end
      from base b
      join public.ops_engagements e on e.id = b.engagement_id
      cross join lateral public.ops_month_span(e.period, e.start_day) s
      left join public.sm_reports r
        on r.client_id = b.client_id and r.kind = b.kind and r.brand_id is null and not r.on_request
       and r.period_end between s.starts and s.ends and r.sent_on is not null
     where b.kind in ('ads', 'social')
     group by b.id
  ),
  items as (
    select b.*,
           case when b.kind in ('ads', 'social') then coalesce(rp.sent_on, (b.completed_at at time zone public.agency_tz())::date)
                else (coalesce(b.review_at, b.completed_at) at time zone public.agency_tz())::date end as done_d,
           case when b.kind in ('ads', 'social') then rp.span_end
                else (b.created_at at time zone public.agency_tz())::date end as start_d
      from base b
      left join rep rp on rp.id = b.id
  ),
  meas as (
    select x.*,
           case when x.due_d is null then null when x.diff < 0 then 'early' when x.diff = 0 then 'day' else 'late' end as said,
           to_char(coalesce(x.done_d, x.due_d), 'YYYY-MM') as mon,
           case when not x.open and x.start_d is not null then greatest(x.done_d - x.start_d, 0) end as turn
      from (
        select i.*, i.done_d - i.due_d as diff, false as open
          from items i
         where i.done_d between v_from and v_to
        union all
        /* Not delivered and past its due date: late by the days so far. */
        select i.*, v_today - i.due_d as diff, true as open
          from items i
         where i.done_d is null and i.due_d is not null and i.due_d < v_today
           and (i.due_d between v_from and v_to or v_live)
      ) x
  ),
  agg as (
    select grouping(m.owner_id) as g_o, grouping(m.kind) as g_k, grouping(m.mon) as g_m,
           m.owner_id, m.kind, m.mon,
           jsonb_build_object(
             'n', count(m.said),
             'early', count(*) filter (where m.said = 'early'),
             'on_day', count(*) filter (where m.said = 'day'),
             'late', count(*) filter (where m.said = 'late'),
             'late_open', count(*) filter (where m.said = 'late' and m.open),
             'delivered', count(*) filter (where not m.open),
             'late_days', round(avg(m.diff) filter (where m.said = 'late'), 1),
             'lateness', round(avg(greatest(m.diff, 0)) filter (where m.said is not null), 1),
             'lead_days', round(avg(-m.diff) filter (where m.said = 'early'), 1),
             'turn_days', round((percentile_cont(0.5) within group (order by m.turn))::numeric, 1),
             'turn_p90', round((percentile_cont(0.9) within group (order by m.turn))::numeric, 1)) as f
      from meas m
     group by grouping sets ((), (m.owner_id), (m.kind), (m.mon))
  )
  select jsonb_build_object(
           'from', p_from, 'to', p_to,
           'target', jsonb_build_object('pct', public.app_setting_must('timely_pct', v_today),
                                        'late_days', public.app_setting_must('timely_late_days', v_today)),
           'team', coalesce((select a.f from agg a where a.g_o = 1 and a.g_k = 1 and a.g_m = 1), '{}'::jsonb),
           'kinds', coalesce((select jsonb_agg(a.f || jsonb_build_object('kind', a.kind) order by a.kind)
                                from agg a where a.g_k = 0), '[]'::jsonb),
           'months', coalesce((select jsonb_agg(a.f || jsonb_build_object('month', a.mon) order by a.mon)
                                 from agg a where a.g_m = 0), '[]'::jsonb),
           'people', case when v_all then coalesce((
               select jsonb_agg(a.f || jsonb_build_object('team_member_id', a.owner_id, 'name', coalesce(tm.name, 'Unassigned'))
                                order by coalesce(tm.name, 'Unassigned'))
                 from agg a left join public.team_members tm on tm.id = a.owner_id
                where a.g_o = 0), '[]'::jsonb) end,
           'worst', case when v_all then coalesce((
               select jsonb_agg(q.x order by q.d desc, q.due) from (
                 select jsonb_build_object('task_id', m.id, 'task_no', m.task_no, 'title', m.title,
                          'client', c.name, 'owner', tm.name, 'owner_id', m.owner_id, 'kind', m.kind,
                          'due', m.due_d, 'delivered', m.done_d, 'open', m.open, 'days', m.diff) as x,
                        m.diff as d, m.due_d as due
                   from meas m
                   left join public.clients c on c.id = m.client_id
                   left join public.team_members tm on tm.id = m.owner_id
                  where m.said = 'late'
                  order by m.diff desc, m.due_d
                  limit 8) q), '[]'::jsonb) end)
    into out;
  return out;
end $$;

create or replace function public.ops_move_day(p_task uuid, p_on date, p_after timestamptz, p_window boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_back integer := public.app_setting_must('stage_back_days', v_today)::integer;
  v_floor timestamptz;
  v_at timestamptz;
begin
  if p_on > v_today then return jsonb_build_object('error', 'future-day'); end if;
  if p_window and p_on < v_today - v_back then
    return jsonb_build_object('error', 'too-early', 'days', v_back);
  end if;
  select greatest(t.created_at, coalesce(p_after, t.created_at)) into v_floor
    from public.ops_tasks t where t.id = p_task;
  if v_floor is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_on < (v_floor at time zone public.agency_tz())::date then
    return jsonb_build_object('error', 'before-last',
      'day', public.register_day((v_floor at time zone public.agency_tz())::date));
  end if;
  v_at := (p_on + time '18:00') at time zone public.agency_tz();
  if v_at <= v_floor then v_at := v_floor + interval '1 second'; end if;
  return jsonb_build_object('at', v_at);
end $$;

create or replace function public.ops_task_move_redate(p_event uuid, p_on date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m      public.team_members;
  ev     public.ops_task_events;
  v_admin boolean;
  v_prev timestamptz;
  v_next timestamptz;
  v_day  jsonb;
  v_at   timestamptz;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_back integer := public.app_setting_must('stage_back_days', v_today)::integer;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  select * into ev from public.ops_task_events e where e.id = p_event and e.event_type = 'stage_changed';
  if ev.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.ops_may_see_task(ev.task_id) or not public.allowed('ops', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  v_admin := public.ops_granted('ops.override', 'work');
  /* A colleague dates again a move of their own made inside the window; an
     admin any move. */
  if not v_admin and (ev.actor_id is distinct from m.id
       or (ev.recorded_at at time zone public.agency_tz())::date < v_today - v_back) then
    return jsonb_build_object('error', 'not-yours');
  end if;
  perform 1 from public.ops_tasks t where t.id = ev.task_id for update;
  select max(e.created_at) into v_prev from public.ops_task_events e
   where e.task_id = ev.task_id and e.event_type = 'stage_changed' and e.created_at < ev.created_at;
  select min(e.created_at) into v_next from public.ops_task_events e
   where e.task_id = ev.task_id and e.event_type = 'stage_changed' and e.created_at > ev.created_at;
  v_day := public.ops_move_day(ev.task_id, p_on, v_prev, not v_admin);
  if v_day ? 'error' then return v_day; end if;
  v_at := (v_day ->> 'at')::timestamptz;
  if v_next is not null and v_at >= v_next then
    if p_on > (v_next at time zone public.agency_tz())::date then
      return jsonb_build_object('error', 'after-next',
        'day', public.register_day((v_next at time zone public.agency_tz())::date));
    end if;
    v_at := v_next - interval '1 second';
  end if;
  if v_at = ev.created_at then return public.ops_task_json(ev.task_id); end if;
  /* The rows of the same move (one press, one recorded moment) and the
     task's stamps it set follow it. */
  update public.ops_tasks t set
    first_draft_submitted_at = case when t.first_draft_submitted_at = ev.created_at then v_at else t.first_draft_submitted_at end,
    delivered_at = case when t.delivered_at = ev.created_at then v_at else t.delivered_at end,
    completed_at = case when t.completed_at = ev.created_at then v_at else t.completed_at end,
    cancelled_at = case when t.cancelled_at = ev.created_at then v_at else t.cancelled_at end
   where t.id = ev.task_id;
  update public.ops_task_events e
     set created_at = v_at,
         detail = case when e.id = ev.id then e.detail || jsonb_build_object('dated', p_on) else e.detail end
   where e.task_id = ev.task_id and e.recorded_at = ev.recorded_at and e.created_at = ev.created_at
     and e.event_type in ('stage_changed', 'stage_skipped', 'delivered', 'completed');
  perform public.ops_log(ev.task_id, 'move_dated',
    jsonb_build_object('at', ev.created_at, 'event', ev.id),
    jsonb_build_object('at', v_at, 'stage_key', ev.to_value ->> 'stage_key'), '{}'::jsonb);
  return public.ops_task_json(ev.task_id);
end $$;

create or replace function public.hiring_decide_by_at(p_at timestamptz, p_n int)
returns timestamptz language sql stable security definer set search_path = public as $$
  select (public.hiring_workday_add((p_at at time zone public.agency_tz())::date,
           coalesce(p_n, public.app_setting_must('hiring_decision_days', (p_at at time zone public.agency_tz())::date)::int))
          + time '18:00') at time zone public.agency_tz();
$$;

create or replace function public.manual_send_on(p_channel text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_channel in ('email', 'whatsapp') and public.portal_on(p_channel || '_on')
     and public.app_setting_must(case p_channel when 'email' then 'client_email_on' else 'client_wa_on' end,
                                     (now() at time zone public.agency_tz())::date) = 1
$$;

create or replace function public.manual_send_set(p_channel text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_key   text := case p_channel when 'email' then 'client_email_on' when 'whatsapp' then 'client_wa_on' end;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_key is null then return jsonb_build_object('error', 'bad-kind'); end if;
  v_was := public.app_setting_must(v_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.app_settings (key, from_date, value, set_by, set_at)
  values (v_key, v_today, v_to, me.id, now())
  on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          case p_channel when 'email' then 'Send by email: ' else 'Send on WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.health_load(p_member uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_m     public.team_members;
  v_ws    date := public.health_week(p_day);
  v_cap   integer;
  v_near  numeric := public.app_setting_must('health_near_pct', p_day);
  v_each  integer := round(public.app_setting_must('health_task_hours', p_day) * 60)::integer;
  v_load  integer := 0; v_late integer := 0; v_n integer := 0; v_nl integer := 0; v_ne integer := 0;
begin
  select * into v_m from public.team_members t where t.id = p_member;
  if v_m.id is null then return null; end if;
  v_cap := coalesce(v_m.capacity_minutes_week,
                    round(public.app_setting_must('health_cap_default', p_day) * 60)::integer);
  select coalesce(sum(x.mins), 0), coalesce(sum(x.mins) filter (where x.day < p_day), 0),
         count(*), count(*) filter (where x.day < p_day), count(*) filter (where x.est is null)
    into v_load, v_late, v_n, v_nl, v_ne
    from (select t.estimate_minutes as est, coalesce(t.estimate_minutes, v_each) as mins,
                 (case when t.first_draft_submitted_at is null and t.current_first_draft_due_at is not null
                       then t.current_first_draft_due_at else t.current_final_due_at end
                  at time zone public.agency_tz())::date as day
            from public.ops_tasks t
           where t.completed_at is null and t.cancelled_at is null and t.archived_at is null
             and exists (select 1 from public.ops_task_assignees a
                          where a.task_id = t.id and a.team_member_id = p_member
                            and a.responsibility = 'owner' and a.ended_at is null)) x
   where x.day is not null and x.day <= v_ws + 6;
  return jsonb_build_object('week', v_ws, 'week_end', v_ws + 6,
    'measured', not (coalesce(v_m.is_admin, false) or v_m.role = 'admin' or coalesce(v_m.system, false) or v_cap <= 0),
    'cap', v_cap, 'load', v_load, 'late', v_late, 'tasks', v_n, 'late_tasks', v_nl, 'no_estimate', v_ne,
    'pct', case when v_cap > 0 then round(v_load * 100.0 / v_cap) end,
    'near', v_near,
    'heavy', not (coalesce(v_m.is_admin, false) or v_m.role = 'admin' or coalesce(v_m.system, false) or v_cap <= 0)
             and v_load * 100.0 >= v_cap * v_near);
end $$;

create or replace function public.outstation_reading_error(p_lat numeric, p_lng numeric, p_accuracy numeric, p_read_at timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_limit numeric := public.app_setting_must('outstation_accuracy_m', (now() at time zone public.agency_tz())::date);
begin
  if p_lat is null or p_lng is null or p_accuracy is null or p_read_at is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 or p_accuracy < 0
     or p_read_at > now() + interval '2 minutes' or p_read_at < now() - interval '10 minutes' then
    return jsonb_build_object('error', 'bad-location');
  end if;
  if p_accuracy > v_limit then return jsonb_build_object('error', 'vague', 'limit', v_limit, 'accuracy', round(p_accuracy)); end if;
  return null;
end $$;

create or replace function public.outstation_prune()
returns integer
language plpgsql security definer set search_path = public as $$
declare v_months integer := public.app_setting_must('outstation_keep_months', (now() at time zone public.agency_tz())::date)::integer;
  v_n integer;
begin
  delete from public.outstation_trips t
   where t.state = 'closed' and t.ended_at < now() - make_interval(months => v_months);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.careers_pick(p_key text, p_slot int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  i public.hiring_interviews;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  -- A decision taken closes the choice (review 2026-11-24).
  if c.stage not in ('new', 'invited', 'interview') then return jsonb_build_object('error', 'not-open'); end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state = 'invited'
   order by invited_at desc limit 1 for update;
  if i.id is null then return jsonb_build_object('error', 'not-open'); end if;
  if i.reply_by <= now() then return jsonb_build_object('error', 'reply-passed'); end if;
  if p_slot is null or p_slot < 1 or p_slot > cardinality(i.slots) then return jsonb_build_object('error', 'bad-slot'); end if;
  if i.slots[p_slot] < now() then return jsonb_build_object('error', 'slot-past'); end if;
  update public.hiring_interviews set state = 'picked', picked = p_slot, picked_at = now(), updated_at = now() where id = i.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.interview', 'Time chosen: ' || public.hiring_when(i.slots[p_slot]));
  perform public.hiring_tell(c.id, 'hiring.picked', 'A candidate chose an interview time',
    c.position || ' · ' || public.hiring_when(i.slots[p_slot]) || '. Approve it to send the confirmation.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.careers_none(p_key text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  i public.hiring_interviews;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  if char_length(coalesce(p_note, '')) > 300 then return jsonb_build_object('error', 'too-long'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  -- A decision taken closes the choice (review 2026-11-24).
  if c.stage not in ('new', 'invited', 'interview') then return jsonb_build_object('error', 'not-open'); end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state = 'invited'
   order by invited_at desc limit 1 for update;
  if i.id is null then return jsonb_build_object('error', 'not-open'); end if;
  if i.reply_by <= now() then return jsonb_build_object('error', 'reply-passed'); end if;
  update public.hiring_interviews set state = 'none', candidate_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now() where id = i.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.interview', 'New times requested');
  perform public.hiring_tell(c.id, 'hiring.none', 'A candidate requested new interview times',
    c.position || '. Send new times from the candidate''s Interview tab.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quote_catalogue()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_card jsonb := public.quote_card();
  v_svc jsonb;
  v_text jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_names constant jsonb := '{"meta":"Meta","tiktok":"TikTok","rednote":"rednote","linkedin":"LinkedIn"}';
begin
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_svc := coalesce(v_card->'snapshot'->'services', '[]'::jsonb);
  v_text := coalesce(v_card->'snapshot'->'text', '{}'::jsonb);
  return jsonb_build_object(
    'version', v_card->>'version',
    'valid_days', public.app_setting_must('quote_valid_days', v_today)::int,
    'terms', to_jsonb(public.quote_web_terms()),
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', s->>'slug', 'plan', s->'spec'->>'plan', 'ads', coalesce((s->'spec'->>'ads')::boolean, false),
        'platforms', (s->'spec'->>'platforms')::int, 'contents', (s->'spec'->>'contents')::int,
        'mix', s->'spec'->'mix', 'ad_budget', (s->'spec'->>'ad_budget')::numeric, 'best_for', s->'spec'->>'best_for',
        'included', coalesce((select jsonb_agg(btrim(d)) from unnest(string_to_array(coalesce(v_text->>
            case when coalesce((s->'spec'->>'ad_budget')::numeric, 0) > 0 then 'plans_ads_included' else 'plans_included' end, ''), E'\n')) d
           where btrim(d) <> ''), '[]'::jsonb))
        order by s->'spec'->>'plan')
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'plan' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'platforms', coalesce((select jsonb_agg(s->'spec'->>'platform'
        order by array_position(array['meta', 'tiktok', 'rednote', 'linkedin'], s->'spec'->>'platform'))
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'platform' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'contents', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name', 'kind', s->'spec'->>'kind',
        'piece', public.quote_piece_class(s->'spec'->>'kind'))
        order by (s->>'rate')::numeric)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'content' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(b order by b) from (
        select distinct (s->'spec'->>'budget')::numeric b from jsonb_array_elements(v_svc) s
         where s->'spec'->>'role' in ('ads', 'booster') and s->>'rate' is not null
           and coalesce((s->>'active')::boolean, true)) z), '[]'::jsonb),
    'verify', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        -- the platform it verifies: its own, else the platform its name names
        'platform', coalesce(s->'spec'->>'platform', (select k from jsonb_each_text(v_names) n(k, w)
                                                        where s->>'name' ~* ('\m' || w || '\M') limit 1))))
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'verify' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'koc', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        'creators', (s->'spec'->>'creators')::int) order by (s->'spec'->>'creators')::int nulls last)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'koc' and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'kol', (select s->>'slug' from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'kol' and coalesce((s->>'active')::boolean, true) limit 1),
    'files', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        'covers', public.quote_file_covers(s)) order by (s->>'rate')::numeric)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'addon' and public.quote_web_once_ok(s) and s->>'rate' is not null
       and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    -- Whether the card prices a translation, never its rate.
    'translation', exists (select 1 from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'language' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)));
end $$;

create or replace function public.outstation_check_out_office(
  p_trip uuid, p_lat numeric, p_lng numeric, p_accuracy numeric, p_read_at timestamptz, p_note text, p_rating integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_t public.outstation_trips; v_last public.outstation_stops; v_err jsonb; v_day date := (now() at time zone public.agency_tz())::date;
  v_lat numeric := public.app_setting('outstation_office_lat', v_day); v_lng numeric := public.app_setting('outstation_office_lng', v_day);
  v_radius numeric := public.app_setting_must('outstation_office_radius_m', v_day);
begin
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_t := public.outstation_own_trip(p_trip);
  if v_t.id is null then return jsonb_build_object('error', 'no-trip'); end if;
  if v_t.state <> 'open' then return jsonb_build_object('error', 'closed'); end if;
  if length(coalesce(p_note, '')) > 2000 then return jsonb_build_object('error', 'too-long'); end if;
  if p_rating is not null and p_rating not between 1 and 5 then return jsonb_build_object('error', 'bad-rating'); end if;
  v_err := public.outstation_reading_error(p_lat, p_lng, p_accuracy, p_read_at);
  if v_err is not null then return v_err; end if;
  if v_lat is null or v_lng is null or public.outstation_metres(p_lat, p_lng, v_lat, v_lng) > v_radius then
    return jsonb_build_object('error', 'not-office', 'radius', v_radius);
  end if;
  select * into v_last from public.outstation_stops s where s.trip_id = v_t.id order by s.seq desc limit 1 for update;
  if not exists (select 1 from public.outstation_photos p where p.stop_id = v_last.id and p.removed_at is null) then
    return jsonb_build_object('error', 'no-photo');
  end if;
  update public.outstation_stops set left_at = now(), left_how = 'office' where id = v_last.id;
  perform public.outstation_file_visit(v_last.id);
  update public.outstation_trips
     set state = 'closed', ended_at = now(), end_lat = p_lat, end_lng = p_lng, end_accuracy_m = p_accuracy,
         end_note = nullif(btrim(coalesce(p_note, '')), ''), rating = p_rating, updated_at = now()
   where id = v_t.id;
  return jsonb_build_object('ok', true, 'trip', public.outstation_trip_json(v_t.id));
end $$;

create or replace function public.hiring_invite(p_id uuid, p_slots timestamptz[], p_minutes int, p_mode text, p_note text, p_idem text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  i public.hiring_interviews;
  v_days int := public.app_setting_must('hiring_invite_days', (now() at time zone public.agency_tz())::date)::int;
  v_slots timestamptz[];
  v_round int;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_idem, '') !~ '^[A-Za-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtext('hiring_invite:' || p_idem));
  select * into i from public.hiring_interviews where idem = p_idem;
  if i.id is not null then return jsonb_build_object('ok', true, 'id', i.id, 'again', true); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage in ('hired', 'closed') then return jsonb_build_object('error', 'closed'); end if;
  select array_agg(distinct s order by s) into v_slots from unnest(coalesce(p_slots, '{}')) s where s is not null;
  if v_slots is null or cardinality(v_slots) < 1 or cardinality(v_slots) > 3 then return jsonb_build_object('error', 'bad-slots'); end if;
  if v_slots[1] < now() + interval '1 hour' then return jsonb_build_object('error', 'slot-past'); end if;
  if v_slots[cardinality(v_slots)] > now() + interval '60 days' then return jsonb_build_object('error', 'slot-far'); end if;
  if (v_slots[cardinality(v_slots)] at time zone public.agency_tz())::date - (v_slots[1] at time zone public.agency_tz())::date >= v_days then
    return jsonb_build_object('error', 'slot-window', 'days', v_days);
  end if;
  if coalesce(p_minutes, 0) not in (30, 45, 60, 90) then return jsonb_build_object('error', 'bad-minutes'); end if;
  if coalesce(p_mode, '') not in ('online', 'office') then return jsonb_build_object('error', 'bad-mode'); end if;
  if char_length(coalesce(p_note, '')) > 500 then return jsonb_build_object('error', 'too-long'); end if;
  update public.hiring_interviews set state = 'replaced', updated_at = now()
   where candidate_id = c.id and state in ('invited', 'picked', 'none');
  /* New times cancel a confirmed interview not yet held (the page takes its
     Meet off and tells the candidate first; 2026-11-20). */
  update public.hiring_interviews set state = 'cancelled', updated_at = now()
   where candidate_id = c.id and state = 'confirmed' and held_at is null;
  select coalesce(max(round), 0) + 1 into v_round from public.hiring_interviews where candidate_id = c.id and state <> 'replaced';
  insert into public.hiring_interviews (candidate_id, round, slots, minutes, mode, note, idem, invited_by)
  values (c.id, least(v_round, 20), v_slots, p_minutes, p_mode, nullif(btrim(coalesce(p_note, '')), ''), p_idem, me.id)
  returning * into i;
  -- Where its interviews now leave it: Invited, or Interview while one
  -- confirmed stands (a held round); a confirmed one just cancelled no
  -- longer holds it at Interview (2026-11-26).
  update public.hiring_candidates set stage = case when stage in ('new', 'pool', 'invited', 'interview') then public.hiring_interview_stage(id, 'invited') else stage end,
    last_step_at = now(), updated_at = now() where id = c.id;
  perform public.hiring_log(c.id, 'candidate.invited', cardinality(v_slots) || case when cardinality(v_slots) = 1 then ' time' else ' times' end
    || ' · ' || case p_mode when 'online' then 'Google Meet' else 'At the office' end || ' · ' || p_minutes || ' minutes');
  return jsonb_build_object('ok', true, 'id', i.id);
end $$;

create or replace function public.quotation_resend(p_id uuid, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  t  public.wa_templates;
  o  public.wa_outbox;
  k  public.client_contacts;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_hours numeric;
  v_wa text;
  v_name text;
  v_greet text;
  v_team boolean;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- A draft goes nowhere until it is confirmed (QUOTATIONS CONFIRMED, 2026-11-26).
  if q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
  v_team := q.source <> 'website';
  if not v_team and q.access_key is null then return jsonb_build_object('error', 'bad-quotation'); end if;
  if not v_team and q.released_at is null then return jsonb_build_object('error', 'not-sent'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if q.valid_until is not null and q.valid_until < v_today then return jsonb_build_object('error', 'expired'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  if v_team and q.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  select * into t from public.wa_templates x where x.purpose = 'quote_ready' and x.active and x.name <> '';
  if t.purpose is null then return jsonb_build_object('error', 'wa-off'); end if;
  if v_team then
    select * into k from public.client_contacts x
     where x.client_id = q.client_id and x.archived_at is null and x.is_primary
     order by x.created_at limit 1;
    v_wa := public.wa_number(case when btrim(coalesce(k.whatsapp, '')) <> '' and btrim(k.whatsapp) !~ '^@' then k.whatsapp else k.phone end);
    v_name := coalesce(nullif(btrim(coalesce(k.name, '')), ''), q.brand);
    v_greet := public.contact_greeting(k.salutation, v_name);
  else
    v_wa := public.quote_website_number(q.contact->>'whatsapp');
    v_name := coalesce(nullif(btrim(q.contact->>'name'), ''), q.brand);
    v_greet := public.contact_greeting(q.contact->>'salutation', v_name);
  end if;
  if v_wa is null or v_wa !~ '^(60|65)[0-9]{8,10}$' then return jsonb_build_object('error', 'no-number'); end if;
  v_hours := public.app_setting_must('wa_repeat_hours', v_today);
  if v_hours > 0 and not coalesce(p_again, false) then
    select * into o from public.wa_outbox x
     where x.purpose = 'quote_ready' and x.ref_id = q.id and x.state <> 'failed'
       and x.created_at > now() - make_interval(secs => v_hours * 3600)
     order by x.created_at desc limit 1;
    if o.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', o.created_at,
        'by', case when coalesce(o.created_by, 'system') = 'system' then null else o.created_by end));
    end if;
  end if;
  if not v_team and not public.quote_wa_allowed(q.id) then
    return jsonb_build_object('error', 'wa-limit', 'cap', public.app_setting_must('quote_wa_day', v_today));
  end if;
  -- A team's quotation takes its link the first time it is sent.
  if q.access_key is null then
    update public.quotations set access_key = public.new_link_key() where id = q.id returning * into q;
  end if;
  perform public.wa_enqueue('quote_ready', v_wa, v_name,
    jsonb_build_array(v_greet, coalesce(q.contact->>'brand', q.brand), q.ref),
    'quotation', q.id, q.client_id, q.access_key);
  update public.wa_outbox x set created_by = me.name
   where x.purpose = 'quote_ready' and x.ref_id = q.id and x.created_at = now() and x.created_by = 'system';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || case when v_team then ' link sent on WhatsApp to ' || v_name else ' sent again to the prospect on WhatsApp' end);
  return jsonb_build_object('ok', true, 'key', q.access_key);
end $$;

create or replace function public.hiring_outcome_mail_claim()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v jsonb; v_stuck uuid[];
begin
  -- A send still marked going out after 10 minutes never answered: it is
  -- marked not confirmed, filed, and told by the morning check
  -- (RETENTION AND JOBS HELD).
  with stuck as (
    update public.hiring_candidates c set outcome_mail = 'unknown', outcome_mail_at = now()
     where c.outcome_mail = 'sending' and coalesce(c.outcome_mail_at, c.updated_at) < now() - interval '10 minutes'
    returning c.id)
  select coalesce(array_agg(x.id), '{}') into v_stuck from stuck x;
  perform public.hiring_log(x, 'candidate.email', 'Decision sent to the candidate, but its delivery could not be verified.')
    from unnest(v_stuck) x;
  with due as (
    select c.id from public.hiring_candidates c
     where c.outcome_mail = 'queued' and c.outcome_mail_due <= now() and c.outcome in ('pool', 'not')
       and c.removed_at is null and c.link_key is not null
     order by c.outcome_mail_due limit 20 for update skip locked),
  took as (
    update public.hiring_candidates c set outcome_mail = 'sending', outcome_mail_due = null, outcome_mail_at = now() from due where c.id = due.id
    returning c.id, c.outcome, c.email, c.name, c.position, c.link_key)
  -- Closed at Did not attend: the missed interview's own email (2026-11-26).
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', case when x.mid is not null then 'missed' else t.outcome end,
      'to', t.email, 'name', t.name, 'position', t.position, 'key', t.link_key,
      'months', public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int,
      'when', (select public.hiring_when(m.slots[m.picked]) from public.hiring_interviews m where m.id = x.mid),
      'contact', case when x.mid is not null then public.mail_sender('careers')->>'reply_to' end,
      'system', true)), '[]'::jsonb) into v
    from took t cross join lateral (select public.hiring_closed_missed(t.id) as mid) x;
  return v;
end $$;

create or replace function public.quote_details_state(p public.quotations)
returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.details_asked_at is null then 'none'
    when p.details_at is not null then 'received'
    when now() > p.details_due + make_interval(days => public.app_setting_must('quote_details_close_days',
           (p.details_due at time zone public.agency_tz())::date)::int) then 'closed'
    when now() > p.details_due then 'late'
    else 'asked' end
$$;

create or replace function public.quotation_release(p_id uuid, p_whatsapp boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int;
  v_wa text;
  v_name text;
  v_queued boolean := false;
  v_on boolean;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_whatsapp and not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if q.source <> 'website' then return jsonb_build_object('error', 'bad-quotation'); end if;
  if q.released_at is not null then return jsonb_build_object('ok', true, 'again', true, 'valid_until', q.valid_until); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  -- A prospect marked Do not contact is not messaged (audit 2026-10-30);
  -- publishing sends them nothing.
  if coalesce(p_whatsapp, true) and q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  -- The day's WhatsApp messages for website quotations are held to
  -- `quote_wa_day` (counted under one lock); at the limit nothing changes and
  -- Publish still shows the rates.
  if coalesce(p_whatsapp, true) and not public.quote_wa_allowed(q.id) then
    return jsonb_build_object('error', 'wa-limit', 'cap', public.app_setting_must('quote_wa_day', v_today));
  end if;
  -- Valid for its own days (Build quote's Valid for), else the Business
  -- setting, from the day it is shown, as the prospect first sees it.
  v_days := coalesce((public.quote_extras(jsonb_build_object('valid', q.selection->'valid'))->>'valid_days')::int, public.app_setting_must('quote_valid_days', v_today))::int;
  -- Send quotation is a request's confirmation: it takes its reference
  -- now (QUOTATIONS CONFIRMED, 2026-11-26); one confirmed before keeps its.
  update public.quotations
     set released_at = now(), released_by = me.name, valid_until = v_today + v_days,
         ref = case when confirmed_at is null then public.quote_ref(brand, now()) else ref end,
         confirmed_at = coalesce(confirmed_at, now()), confirmed_by = coalesce(confirmed_by, me.name)
   where id = q.id returning * into q;
  if coalesce(p_whatsapp, true) then
    v_wa := public.quote_website_number(q.contact->>'whatsapp');
    v_name := coalesce(nullif(btrim(q.contact->>'name'), ''), q.brand);
    -- Sent on WhatsApp only where its template is on: wa_enqueue says nothing
    -- when it is off (audit 2026-10-30).
    select exists (select 1 from public.wa_templates x where x.purpose = 'quote_ready' and x.active and x.name <> '') into v_on;
    begin
      if v_on and v_wa ~ '^(60|65)[0-9]{8,10}$' then
        perform public.wa_enqueue('quote_ready', v_wa, v_name,
          jsonb_build_array(public.contact_greeting(q.contact->>'salutation', v_name),
                            coalesce(q.contact->>'brand', q.brand), q.ref),
          'quotation', q.id, q.client_id, q.access_key);
        v_queued := true;
      end if;
    exception when others then v_queued := false;
    end;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || case when coalesce(p_whatsapp, true)
                        then ' sent to the prospect' || case when v_queued then ' on WhatsApp' else '' end
                        else ' published on the quotation link' end ||
          ' · valid until ' || public.register_day(q.valid_until));
  return jsonb_build_object('ok', true, 'valid_until', q.valid_until, 'whatsapp', v_queued);
end $$;

create or replace function public.creator_bill_auto_on()
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_setting_must('creator_bill_on_completed', (now() at time zone public.agency_tz())::date) = 1
$$;

create or replace function public.team_sessions_idle_end(p_now timestamptz default now())
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_days integer := public.app_setting_must('session_idle_days', (p_now at time zone public.agency_tz())::date)::integer;
  v_n    integer := 0;
begin
  if v_days > 0 then
    delete from auth.sessions s
     where greatest(s.updated_at, s.refreshed_at at time zone 'UTC', s.created_at) < p_now - make_interval(days => v_days)
       and exists (select 1 from public.team_members t
                    where t.auth_user_id = s.user_id and t.erased_at is null)
       and not exists (select 1 from public.team_members t
                        where t.auth_user_id = s.user_id and coalesce(t.system, false));
    get diagnostics v_n = row_count;
    if v_n > 0 then
      insert into public.activity_log (actor, action, subject, detail)
      values ('system', 'team.changed', 'Signed-in devices',
              v_n || case when v_n = 1 then ' device was' else ' devices were' end || ' signed out after ' || v_days ||
              case when v_days = 1 then ' day' else ' days' end || ' unused.');
    end if;
  end if;
  perform public.job_beat('session-idle', true,
    case when v_days > 0 then v_n || ' signed out' else 'off' end);
  return v_n;
end $$;

create or replace function public.jobs_prune(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_runs integer := 0; v_notes integer := 0;
  v_days integer := greatest(public.app_setting_must('jobs_keep_days', (p_now at time zone public.agency_tz())::date)::integer, 1);
begin
  if to_regclass('cron.job_run_details') is not null then
    delete from cron.job_run_details d where d.end_time < p_now - make_interval(days => v_days);
    get diagnostics v_runs = row_count;
  end if;
  /* A colleague's notice (notice_id) stays: Notices read its copies. */
  delete from public.ops_notifications n
   where n.notice_id is null
     and ((n.read_at is not null and n.created_at < p_now - interval '90 days')
       or (n.read_at is null and n.created_at < p_now - interval '180 days'));
  get diagnostics v_notes = row_count;
  return jsonb_build_object('job_runs', v_runs, 'notices', v_notes);
end $$;

create or replace function public.mail_queue_put(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_src  text := p->>'source';
  v_log  uuid := nullif(p->>'log_id', '')::uuid;
  v_by   uuid;
  v_secs int := greatest(0, least(600, public.app_setting_must('send_undo_seconds', (now() at time zone public.agency_tz())::date)::int));
  q      public.mail_queue;
begin
  if v_src is null or v_log is null or jsonb_typeof(p->'msg') <> 'object' or coalesce(p->>'idem', '') = '' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  v_by := case v_src
    when 'supplier' then (select e.sent_by from public.supplier_emails e where e.id = v_log)
    when 'client' then (select e.sent_by from public.client_emails e where e.id = v_log)
    when 'manual' then (select e.sent_by from public.team_emails e where e.id = v_log)
    when 'invoice' then (select e.sent_by from public.invoice_emails e where e.id = v_log)
    when 'feedback' then (select e.sent_by from public.feedback_requests e where e.id = v_log)
    else (select t.id from public.team_members t where t.auth_user_id = nullif(p->>'by', '')::uuid limit 1) end;
  insert into public.mail_queue (source, log_id, close, msg, idem, to_name, what, send_at, queued_by)
  values (v_src, v_log, coalesce(p->'close', '{}'::jsonb), p->'msg', p->>'idem', left(nullif(p->>'to_name', ''), 200),
          left(nullif(p->>'what', ''), 200), now() + make_interval(secs => v_secs), v_by)
  on conflict (source, log_id) do nothing
  returning * into q;
  if q.id is null then return jsonb_build_object('error', 'already'); end if;
  perform public.mail_queue_mark(q, 'queued');
  perform public.mail_queue_note(q, 'queued', (select t.name from public.team_members t where t.id = v_by));
  return jsonb_build_object('ok', true, 'queue', q.id, 'source', v_src, 'id', v_log, 'seconds', v_secs, 'send_at', q.send_at);
end $$;

create or replace function public.client_email_prepare(p_kind text, p_ref uuid, p_contact uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  c      public.clients;
  q      public.quotations;
  o      public.client_documents;
  d      public.documents;
  k      public.client_contacts;
  t      public.templates;
  v_cid  uuid;
  v_ref  text;
  v_tit  text;
  v_day  date;
  v_val  date;
  v      jsonb;
  ppl    jsonb;
  hours  numeric;
  r      public.client_emails;
  v_cc   text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_kind not in ('quotation', 'offer', 'letter') then return jsonb_build_object('error', 'bad-request'); end if;
  if not public.client_email_may(p_kind, 'work') or not public.allowed('clients.contacts', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind = 'quotation' then
    select * into q from public.quotations x where x.id = p_ref;
    if q.id is null or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
    if q.status = 'not_proceeding' then return jsonb_build_object('error', 'void'); end if;
    if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'unreleased'); end if;
    if q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
    if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
    v_cid := q.client_id; v_ref := q.ref; v_tit := 'Quotation';
    v_day := (q.issued_at at time zone public.agency_tz())::date; v_val := q.valid_until;
  elsif p_kind = 'offer' then
    select * into o from public.client_documents x where x.id = p_ref;
    if o.id is null or o.kind not in ('offer', 'intent', 'cover') then return jsonb_build_object('error', 'not-found'); end if;
    if o.voided_at is not null or o.superseded_by is not null then return jsonb_build_object('error', 'void'); end if;
    v_cid := o.client_id; v_ref := o.number; v_tit := 'Letter of Offer'; v_day := o.issued_at;
  else
    select * into d from public.documents x where x.id = p_ref and x.family = 'client';
    if d.id is null or d.client_id is null then return jsonb_build_object('error', 'not-found'); end if;
    if d.voided_at is not null then return jsonb_build_object('error', 'void'); end if;
    if d.source <> 'portal' then return jsonb_build_object('error', 'no-file'); end if;
    v_cid := d.client_id; v_ref := d.serial; v_tit := coalesce(nullif(d.kind, ''), 'Letter'); v_day := d.issued_at;
  end if;
  select * into c from public.clients x where x.id = v_cid;
  if c.id is null or not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  t := public.template_in_force('client.' || p_kind, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'needs-update'); end if;

  /* The client's contacts holding an email, the billing contact first, then
     the primary, then by name. */
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', public.contact_named(x.salutation, x.name),
           'email', btrim(x.email), 'role', x.role, 'billing', coalesce(x.id = c.bill_contact_id, false), 'primary', x.is_primary)
           order by (x.id = c.bill_contact_id) desc nulls last, x.is_primary desc, x.name), '[]'::jsonb)
    into ppl
    from public.client_contacts x
   where x.client_id = c.id and x.archived_at is null and coalesce(btrim(x.email), '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  if jsonb_array_length(ppl) = 0 then return jsonb_build_object('error', 'no-email'); end if;
  if p_contact is not null then
    select * into k from public.client_contacts x
     where x.id = p_contact and x.client_id = c.id and x.archived_at is null
       and coalesce(btrim(x.email), '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
    if k.id is null then return jsonb_build_object('error', 'bad-contact'); end if;
  else
    select * into k from public.client_contacts x where x.id = (ppl->0->>'id')::uuid;
  end if;
  -- The finance email and registered name are Billing's (audit 2026-11-04).
  v_cc := case when public.allowed('clients.billing', 'view') then nullif(btrim(coalesce(c.finance_email, '')), '') end;
  if v_cc is not null and (lower(v_cc) = lower(btrim(k.email)) or v_cc !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then v_cc := null; end if;

  v := jsonb_build_object(
    'contact name', public.contact_named(k.salutation, k.name),
    'client name', c.name,
    'company name', coalesce(case when public.allowed('clients.billing', 'view') then nullif(c.legal_name, '') end, c.name),
    'document title', v_tit, 'document reference', v_ref,
    'document date', case when v_day is null then '' else to_char(v_day, 'FMDD FMMonth YYYY') end,
    'valid until', case when v_val is null then '' else to_char(v_val, 'FMDD FMMonth YYYY') end,
    'sender name', coalesce(me.name, ''));
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 then
    select * into r from public.client_emails x
     where x.kind = p_kind and x.ref_id = p_ref and x.status not in ('failed', 'cancelled')
       and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
  end if;
  return jsonb_build_object('ok', true,
    'client_id', c.id, 'client', c.name,
    'contacts', ppl,
    'to', jsonb_build_object('id', k.id, 'name', public.contact_named(k.salutation, k.name), 'email', btrim(k.email)),
    'cc', v_cc,
    'reply_to', nullif(btrim(coalesce(me.email, '')), ''),
    'values', v,
    'subject', public.supplier_email_fill(t.subject, v),
    'body', public.supplier_email_fill(t.body, v),
    'document', jsonb_build_object('id', p_ref, 'kind', p_kind, 'serial', v_ref, 'title', v_tit),
    'recent', case when r.id is null then null else jsonb_build_object('at', r.created_at, 'to', r.to_email,
      'by', (select m.name from public.team_members m where m.id = r.sent_by)) end);
end $$;

create or replace function public.hiring_retention()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int := public.app_setting_must('hiring_link_days', v_today)::int;
  v_keep int := public.app_setting_must('hiring_keep_months', v_today)::int;
  v_n int;
  v_ids uuid[];
begin
  select coalesce(array_agg(c.id), '{}') into v_ids from public.hiring_candidates c
   where c.stage <> 'hired' and (
         (c.stage = 'pool' and c.pool_consent = 'yes' and c.pool_until < now())
      or (c.stage = 'pool' and c.pool_consent = 'asked' and c.outcome_at + make_interval(days => v_days) < now())
      or (c.stage = 'closed' and coalesce(c.outcome_at, c.updated_at) + make_interval(months => v_keep) < now())
      or (c.removed_at is not null and c.removed_at + make_interval(months => v_keep) < now()));
  -- Their offer's and contract's signing steps go with them (RETENTION AND
  -- JOBS HELD): the steps name the document, never the candidate, so the
  -- cascade never reached them.
  delete from public.signing_steps g
   where g.doc_kind = 'hiring_doc'
     and g.doc_id in (select d.id from public.hiring_docs d where d.candidate_id = any(v_ids));
  -- The candidates deleted, never the files filed (audit 2026-11-29, 16).
  with gone as (
    delete from public.hiring_candidates c
     where c.id = any(v_ids)
    returning c.cv_path),
  filed as (
    insert into public.hiring_files_gone (path) select g.cv_path from gone g where g.cv_path is not null
    on conflict (path) do nothing)
  select count(*) into v_n from gone;
  return v_n;
end $$;

create or replace function public.careers_read(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_contact text := public.mail_sender('careers')->>'reply_to';
  c public.hiring_candidates;
  i public.hiring_interviews;
  m public.hiring_interviews;
  v_state text;
  v_missed jsonb;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() and not (c.stage = 'pool' and c.pool_consent = 'yes') then
    return jsonb_build_object('error', 'expired', 'contact', v_contact);
  end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state <> 'replaced'
   order by invited_at desc limit 1;
  v_state := case when i.id is null then null else public.hiring_interview_state(i) end;
  /* Interview missed (2026-11-26): its time, while no later interview has
     been confirmed and the candidate is still in the running, or where it
     closed the application. */
  select * into m from public.hiring_interviews where candidate_id = c.id and state = 'missed'
   order by invited_at desc limit 1;
  v_missed := case when m.id is not null
      and not exists (select 1 from public.hiring_interviews j where j.candidate_id = c.id and j.invited_at > m.invited_at and j.state = 'confirmed')
      and ((c.stage in ('new', 'invited', 'interview') and c.outcome is null) or public.hiring_closed_missed(c.id) = m.id)
    then jsonb_strip_nulls(jsonb_build_object('at', m.slots[m.picked], 'closed', case when c.outcome = 'not' then true end)) end;
  return jsonb_strip_nulls(jsonb_build_object('missed', v_missed,
    /* The voice screening at New (VOICE SCREENING, release 2). */
    'screen', public.careers_screen_of(c.id))) || jsonb_build_object('ok', true, 'contact', v_contact, 'name', c.name, 'position', c.position, 'stage',
    case when c.stage = 'new' or (c.stage = 'pool' and c.outcome is null) then 'received' else c.stage end, 'received_at', c.created_at,
    'request_ref', c.request_ref,
    'pool_declined', case when c.outcome = 'pool' and c.pool_consent = 'no' then true end,
    'pool', case when c.stage = 'pool' and c.outcome = 'pool' then jsonb_strip_nulls(jsonb_build_object('consent', c.pool_consent,
      'until', c.pool_until, 'months', public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int)) end,
    'interview', case when i.id is null or c.stage in ('pool', 'closed') or i.state = 'missed' then null
      /* Cancelled: the state alone, never its time or link (2026-11-20). */
      when i.state = 'cancelled' then case when c.stage in ('new', 'invited', 'interview') and c.outcome is null
        then jsonb_build_object('state', 'cancelled') end
      /* A time chosen, not yet confirmed: the time, its length and online or
         at the office alone, never the note or a link (2026-11-22). */
      when v_state = 'picked' then jsonb_strip_nulls(jsonb_build_object('state', v_state, 'minutes', i.minutes, 'mode', i.mode,
        'at', i.slots[i.picked]))
      else jsonb_strip_nulls(jsonb_build_object(
      'state', v_state, 'slots', case when v_state = 'invited' then to_jsonb(i.slots) end, 'minutes', i.minutes,
      'mode', i.mode, 'note', i.note, 'at', case when i.picked is not null then i.slots[i.picked] end,
      'reply_by', case when v_state = 'invited' then i.reply_by end,
      'link', case when i.state = 'confirmed' and i.held_at is null then i.meeting_link end,
      /* Moved by the team (2026-11-22): the time it held before, while the
         interview is confirmed and not yet held. */
      'was', case when i.state = 'confirmed' and i.held_at is null then i.moved_from end,
      'held', case when i.held_at is not null then true end,
      'decide_by', case when i.held_at is not null and c.outcome is null then c.decide_by end,
      /* Past it with no decision: the careers mailbox to contact (2026-11-20). */
      'contact', case when i.held_at is not null and c.outcome is null and c.decide_by <= now() then v_contact end)) end,
    'docs', case when c.stage in ('offer', 'hired') then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', d.id, 'kind', d.kind,
        'serial', d.serial, 'state', case when d.state = 'sent' and d.reply_by <= now() then 'expired' else d.state end,
        'sent_at', d.sent_at, 'reply_by', d.reply_by, 'signed_at', d.signed_at)) order by d.sent_at)
      from public.hiring_docs d where d.candidate_id = c.id and d.state in ('sent', 'signed', 'confirmed', 'declined')), '[]'::jsonb) end);
end $$;

create or replace function public.hiring_outcome_mail_prepare(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v_missed uuid;
begin
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.outcome not in ('pool', 'not') then return jsonb_build_object('error', 'no-email'); end if;
  -- Closed at Did not attend: the missed interview's own email (2026-11-26).
  v_missed := public.hiring_closed_missed(c.id);
  return jsonb_build_object('id', c.id, 'kind', case when v_missed is not null then 'missed' else c.outcome end,
    'to', c.email, 'name', c.name, 'position', c.position, 'key', c.link_key,
    'months', public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int,
    'when', (select public.hiring_when(m.slots[m.picked]) from public.hiring_interviews m where m.id = v_missed),
    'contact', case when v_missed is not null then public.mail_sender('careers')->>'reply_to' end,
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;

create or replace function public.hiring_outcome_mail_queue(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_role text := public.hiring_role(p_id); c public.hiring_candidates;
  v_secs integer := greatest(public.app_setting_must('send_undo_seconds', (now() at time zone public.agency_tz())::date)::integer, 10);
begin
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.outcome is null or c.outcome not in ('pool', 'not') then return jsonb_build_object('error', 'no-email'); end if;
  if c.outcome_mail in ('sent', 'sending') then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.hiring_candidates set outcome_mail = 'queued', outcome_mail_at = null,
    outcome_mail_due = now() + make_interval(secs => v_secs), updated_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'due', now() + make_interval(secs => v_secs), 'seconds', v_secs);
end $$;

create or replace function public.voice_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_month date := date_trunc('month', now() at time zone public.agency_tz())::date;
begin
  if not (public.ops_granted('team.settings', 'work') or public.ops_granted('team.hiring', 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'month', v_month,
    'used_s', coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'reserved_s', public.voice_month_seconds() - coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'calls', (select count(*) from public.voice_calls v where v.month = v_month),
    'cap_min', public.app_setting_must('voice_month_minutes', null),
    'wait_min', public.app_setting_must('voice_wait_minutes', null),
    'keep_months', public.app_setting_must('voice_keep_months', null),
    'written_min', public.app_setting_must('voice_written_minutes', null),
    'on', public.app_setting_must('voice_on', null) = 1,
    'agent', (select a.agent_id from public.voice_agents a where a.active),
    'plan_min', (select l.value from public.plan_limits l where l.key = 'voice_minutes_month'));
end $$;

create or replace function public.careers_screen_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; v_state text;
begin
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if not coalesce(public.voice_candidate_live(c), false) then return null; end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by (x.state in ('sent', 'calling', 'written', 'declined') and public.voice_screen_state(x) <> 'expired'
     and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = x.id and a.source = 'written')) desc,
     x.sent_at desc limit 1;
  if s.id is null or (c.stage <> 'new' and public.voice_screen_state(s) = 'expired') then return null; end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  v_state := case
    when public.voice_screen_state(s) = 'expired' then 'expired'
    when s.state = 'written' and exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then 'done'
    when s.state = 'written' then 'written'
    when s.state = 'done' then 'done'
    /* Declined the recording: the candidate may come back and consent
       until its Complete by (release 3). */
    when s.state = 'declined' then 'declined'
    /* A call open within its limit and two minutes is one the page left
       (a refresh, a closed tab): the call left is offered, as voice_start
       allows it; past that its result or the wait decides. */
    when s.state = 'calling' and s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then 'done'
    else 'open' end;
  return jsonb_strip_nulls(jsonb_build_object('state', v_state, 'of', n, 'minutes', (v_set ->> 'limit')::int,
    'again', case when v_state = 'open' and (s.drops > 0 or s.state = 'calling') then true end,
    'why', case when v_state = 'written' then s.written_why end,
    /* A technical fault, the candidate asked to try voice again (release
       3): never written answers by itself. */
    'trouble', case when v_state = 'open' then s.trouble end,
    /* The call is recorded once consent version 4 is live. */
    'record', case when v_state in ('open', 'declined') and public.voice_recording_live() then true end,
    'due_at', case when v_state in ('open', 'written', 'expired', 'declined') then s.due_at end,
    'written_minutes', case when v_state = 'written' then coalesce(s.written_limit_s / 60,
      public.app_setting_must('voice_written_minutes', null)::int) end,
    'ends_at', case when v_state = 'written' then s.written_started_at + make_interval(secs => s.written_limit_s) end,
    'questions', case when v_state = 'written' and s.written_started_at is not null then (select jsonb_agg(q ->> 'q' order by o)
      from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)) end));
end $$;

create or replace function public.voice_answer(p_key text, p_answers jsonb, p_at_limit boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; k int; v text;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_limit boolean := coalesce(p_at_limit, false);
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
   order by x.sent_at desc limit 1 for update;
  if s.id is null or not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-open'); end if;
  if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
    return jsonb_build_object('error', 'answered');
  end if;
  if s.written_started_at is null then return jsonb_build_object('error', 'not-started'); end if;
  /* The limit and two minutes' grace for the page's last send. */
  if now() > s.written_started_at + make_interval(secs => s.written_limit_s + 120) then return jsonb_build_object('error', 'late'); end if;
  if v_limit and now() < s.written_started_at + make_interval(secs => s.written_limit_s - 120) then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) <> n then
    return jsonb_build_object('error', 'bad-request');
  end if;
  for k in 0 .. n - 1 loop
    if jsonb_typeof(p_answers -> k) is distinct from 'string' then return jsonb_build_object('error', 'bad-request'); end if;
    v := btrim(p_answers ->> k);
    if v = '' and not v_limit then return jsonb_build_object('error', 'empty', 'position', k + 1); end if;
    if char_length(v) > 2000 then return jsonb_build_object('error', 'too-long', 'position', k + 1); end if;
  end loop;
  for k in 0 .. n - 1 loop
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, k + 1, v_set -> 'questions' -> k ->> 'q', nullif(btrim(p_answers ->> k), ''), null, 'written')
    on conflict (screen_id, position) do update
      set question = excluded.question, answer = excluded.answer, rating = null, source = 'written', updated_at = now();
  end loop;
  update public.hiring_screens set written_at_limit = v_limit, updated_at = now() where id = s.id;
  perform public.hiring_log(c.id, 'voice.answered', case when v_limit then 'Written answers submitted at the time limit' else 'Written answers received' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.voice_screen_send(p_candidate uuid, p_set uuid, p_due date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me(); c public.hiring_candidates; v public.voice_sets; t public.templates; v_id uuid;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_due date := coalesce(p_due, v_today + public.app_setting_must('voice_complete_days', null)::int);
begin
  /* HR and the candidate's Owner arrange every round (the user, 29 Nov, 10:10pm). */
  if me.id is null or coalesce(public.hiring_role(p_candidate), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-live'); end if;
  /* Never in the past, nor past the candidate's link. */
  if v_due < v_today or v_due > v_today + public.app_setting_must('hiring_link_days', v_today)::int then
    return jsonb_build_object('error', 'bad-due');
  end if;
  /* One past its Complete by is filed expired, so HR may send again. */
  perform public.voice_screen_expire(s.id) from public.hiring_screens s
   where s.candidate_id = c.id and s.state in ('sent', 'written', 'declined') and public.voice_screen_state(s) = 'expired';
  if exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling', 'declined')) then
    return jsonb_build_object('error', 'open');
  end if;
  if p_set is null then return jsonb_build_object('error', 'pick-set'); end if;
  select * into v from public.voice_sets x where x.id = p_set and x.removed_at is null;
  if v.id is null then return jsonb_build_object('error', 'no-set'); end if;
  t := public.template_in_force('voice.' || v.id::text, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'no-set'); end if;
  insert into public.hiring_screens (candidate_id, set_id, template_id, sent_by_id, sent_by, due_at)
  values (c.id, v.id, t.id, me.id, me.name, public.voice_due_end(v_due)) returning id into v_id;
  perform public.hiring_log(c.id, 'voice.sent', 'Voice screening sent (' || v.name || ', version ' || t.version || '), complete by ' || public.register_day(v_due));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.voice_expire(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; v_wait int := public.app_setting_must('voice_wait_minutes', null)::int;
begin
  for r in select s.id from public.hiring_screens s
            where s.state = 'calling' and s.call_started_at < p_now - make_interval(mins => v_wait) loop
    perform public.voice_trouble(r.id, 'timeout');
    n := n + 1;
  end loop;
  for r in select s.id from public.hiring_screens s
            where s.state in ('sent', 'written', 'declined') and public.voice_screen_state(s, p_now) = 'expired' loop
    perform public.voice_screen_expire(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.voice_retention(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare v_keep int := greatest(public.app_setting_must('voice_keep_months', null)::int, 1); v_ids uuid[]; n int;
begin
  select coalesce(array_agg(s.id), '{}') into v_ids from public.hiring_screens s
   where s.transcript_gone_at is null and s.state not in ('sent', 'calling')
     and coalesce(s.result_at, s.written_at, s.updated_at) < p_now - make_interval(months => v_keep);
  delete from public.hiring_screen_answers a where a.screen_id = any(v_ids);
  /* The recording's key goes too; the file itself is expired by the
     bucket's own rule on private/voice/ (docs/S3-STORAGE.md §8). */
  update public.hiring_screens set transcript = null, health_at = null, name_given = null, transcript_gone_at = p_now,
         recording_gone_at = case when recording_key is not null then p_now else recording_gone_at end, recording_key = null, updated_at = now()
   where id = any(v_ids);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.voice_remind_due(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare
  n int;
  v_days int := public.app_setting_must('voice_remind_days', null)::int;
  v_today date := (p_now at time zone public.agency_tz())::date;
begin
  update public.hiring_screens s set remind_mail = 'queued', remind_mail_at = p_now
    from public.hiring_candidates c
   where c.id = s.candidate_id and s.remind_mail is null
     and public.voice_remind_open(s, c, p_now)
     and (s.due_at at time zone public.agency_tz())::date - v_days <= v_today
     and (s.sent_at at time zone public.agency_tz())::date < (s.due_at at time zone public.agency_tz())::date - v_days;
  get diagnostics n = row_count;
  if n > 0 then perform public.hiring_mail_kick(); end if;
  return n;
end $$;

create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_sets jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_role text := public.hiring_role(p_candidate);
  v_hr boolean := v_role = 'admin';
  v_manage boolean := v_role in ('admin', 'owner');
begin
  if v_role is null then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* The sets that may be sent: each with a version in force. */
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'version', f.version,
           'count', jsonb_array_length(f.body::jsonb -> 'questions'), 'limit', (f.body::jsonb ->> 'limit')::int)
           order by v.standard desc, lower(v.name)), '[]'::jsonb)
    into v_sets
    from public.voice_sets v
    cross join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f
   where v.removed_at is null and f.id is not null;
  return jsonb_build_object('ok', true,
    'can_send', v_manage and public.voice_candidate_live(c) and jsonb_array_length(v_sets) > 0
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling', 'declined')
        and public.voice_screen_state(s) <> 'expired'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening open ends when the candidate is closed, hired or
           removed, derived on every read (later rounds, 29 Nov). */
        'state', case when s.state in ('sent', 'calling', 'declined') and not public.voice_candidate_live(c) then 'ended' else public.voice_screen_state(s) end,
        /* Declined the recording, and a technical fault the candidate is
           asked to retry (release 3): a state, read by everyone on the
           candidate. */
        'declined_at', s.declined_at, 'trouble', s.trouble, 'trouble_at', s.trouble_at, 'troubles', s.troubles,
        'why', s.written_why,
        'sent_at', s.sent_at, 'sent_by', s.sent_by, 'sent_by_id', s.sent_by_id,
        'mail', s.mail, 'mail_at', s.mail_at, 'due_at', s.due_at, 'expired_at', s.expired_at,
        'set', jsonb_build_object('id', s.set_id, 'name', coalesce(v.name, t.subject), 'position', coalesce(v.name, t.subject),
          'version', t.version, 'from', t.effective_from,
          'weights', (t.body::jsonb) -> 'english', 'count', jsonb_array_length((t.body::jsonb) -> 'questions')))
        /* The results: everyone on the candidate (the user, 30 Nov). */
        || jsonb_build_object(
          'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
          'written_started_at', s.written_started_at, 'written_limit_s', s.written_limit_s, 'at_limit', s.written_at_limit,
          'summary', s.summary, 'score', s.score, 'english', s.english,
          'initiative', s.initiative, 'initiative_comment', s.initiative_comment,
          'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
          'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
              'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
              from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb))
        /* The health declaration and the name check: HR's alone. */
        || case when v_hr then jsonb_build_object('health', s.health_at is not null, 'health_at', s.health_at,
          'name_given', s.name_given, 'name_match', s.name_match,
          /* The recording (release 3): HR's alone, whether one is kept,
             never its key or a link (sign-download signs one at Play). */
          'recording', s.recording_key is not null, 'recording_at', s.recording_at,
          'recording_gone_at', s.recording_gone_at, 'recorded', s.recording_consent_at is not null) else '{}'::jsonb end
        order by s.sent_at desc)
      from public.hiring_screens s join public.templates t on t.id = s.template_id
      left join public.voice_sets v on v.id = s.set_id
     where s.candidate_id = c.id), '[]'::jsonb))
    || case when v_manage then jsonb_build_object('has_set', jsonb_array_length(v_sets) > 0, 'sets', v_sets,
         'suggested', public.voice_set_suggested(c.id),
         /* Send's Complete by: prefilled, never before today nor past the link. */
         'due_default', v_today + public.app_setting_must('voice_complete_days', null)::int,
         'due_max', v_today + public.app_setting_must('hiring_link_days', v_today)::int) else '{}'::jsonb end;
end $$;

create or replace function public.hiring_decide_by_suggest()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if not public.module_on('hiring') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'at', public.hiring_decide_by_at(now(), null), 'latest', public.hiring_decide_by_at(now(), 30),
    'days', public.app_setting_must('hiring_decision_days', (now() at time zone public.agency_tz())::date)::int);
end $$;

create or replace function public.quote_details_mail_begin(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_ds  text;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
  v_to  text;
  v_ct  uuid;
  v_id  uuid;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  v_ds := public.quote_details_state(q);
  if v_ds not in ('asked', 'late') or q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  v_to := lower(btrim(coalesce(q.contact->>'email', '')));
  if not (v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then return jsonb_build_object('error', 'no-email'); end if;
  w := public.quote_details_words(q.id, array(select jsonb_array_elements_text(q.details_ask->'fields')),
    q.details_ask->>'note', q.details_due, 'email');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject'; v_b := w->>'body'; v_btn := w->>'button';
  select k.id into v_ct from public.client_contacts k
   where k.client_id = q.client_id and k.archived_at is null and lower(btrim(coalesce(k.email, ''))) = v_to
   order by k.is_primary desc, k.created_at limit 1;
  insert into public.client_emails (client_id, kind, ref_id, reference, contact_id, to_email, reply_to, subject, body, sent_by)
  values (q.client_id, 'details', q.id, q.ref, v_ct, v_to, public.mail_sender('clients')->>'reply_to', v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to_email', v_to,
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'),
    'subject', v_s, 'body', v_b, 'button', v_btn, 'key', q.access_key);
end $$;

create or replace function public.quotation_details_ask(p_id uuid, p_fields text[], p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  q      public.quotations;
  v_f    text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due  timestamptz;
  w      jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.source <> 'website' or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  select coalesce(array_agg(distinct x), '{}') into v_f from unnest(coalesce(p_fields, '{}')) x;
  if exists (select 1 from unnest(v_f) x where x not in ('registration', 'industry', 'online', 'commence')) then
    return jsonb_build_object('error', 'bad-fields');
  end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(v_f));
  if v_note is not null and (length(v_note) > 500 or v_note ~* public.quote_link_like()) then return jsonb_build_object('error', 'bad-note'); end if;
  if cardinality(v_f) = 0 and v_note is null then return jsonb_build_object('error', 'bad-fields'); end if;
  v_due := public.ops_add_business_days(now(),
    public.app_setting_must('quote_details_days', (now() at time zone public.agency_tz())::date)::int);
  update public.quotations x
     set details_ask = jsonb_build_object('fields', to_jsonb(v_f), 'note', v_note),
         details_asked_at = now(), details_asked_by = me.name, details_due = v_due, details_at = null, details = null
   where x.id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand, q.ref || ' · Details asked: ' ||
          replace(substr(public.quote_details_lines(v_f, v_note, false), 3), E'\n• ', ', ') ||
          ' · Reply by ' || public.register_day((v_due at time zone public.agency_tz())::date));
  -- The same words as the email, for WhatsApp by hand.
  w := public.quote_details_words(q.id, v_f, v_note, v_due, 'whatsapp');
  return jsonb_build_object('ok', true, 'due', v_due, 'key', q.access_key, 'text', w->>'text');
end $$;

create or replace function public.quote_details_words(p_id uuid, p_fields text[], p_note text, p_due timestamptz, p_channel text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_f   text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due timestamptz := coalesce(p_due, public.ops_add_business_days(now(),
    public.app_setting_must('quote_details_days', (now() at time zone public.agency_tz())::date)::int));
  v_zh  boolean;
  v_t   public.quote_email_templates;
  v_link text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_channel is null or p_channel not in ('email', 'whatsapp') then return jsonb_build_object('error', 'bad-request'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(coalesce(p_fields, '{}')));
  -- Every email in English (the user, 2026-11-28); a WhatsApp copy in the
  -- prospect's own language.
  v_zh := p_channel = 'whatsapp' and coalesce(q.contact->>'lang', 'en') = 'zh';
  select * into v_t from public.quote_email_templates x where x.kind = 'details' and x.lang = case when v_zh then 'zh' else 'en' end;
  if v_t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_link := 'https://' || public.agency('portal_domain') || '/quote/?q=' || q.access_key;
  v_s := public.agency_fill(v_t.subject); v_b := public.agency_fill(v_t.body); v_btn := public.agency_fill(v_t.button);
  if p_channel = 'whatsapp' then v_b := coalesce(v_b, ''); end if;
  foreach v_k in array array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(q.contact->>'salutation', q.contact->>'name')
      when 'brand' then coalesce(q.contact->>'brand', q.brand) when 'reference' then q.ref
      when 'details' then public.quote_details_lines(v_f, v_note, v_zh)
      when 'reply by' then public.quote_day_word((v_due at time zone public.agency_tz())::date, v_zh)
      else v_link end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    return jsonb_build_object('ok', true, 'text', v_b || E'\n\n' || v_link, 'key', q.access_key);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'key', q.access_key,
    'to_email', lower(btrim(coalesce(q.contact->>'email', ''))),
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'));
end $$;

create or replace function public.invoice_mail_begin(p_purpose text, p_actor uuid, p_client uuid, p_contact bigint, p_name text,
  p_email text, p_invoices jsonb, p_cc boolean, p_subject text, p_body text, p_again boolean, p_to text, p_ccs text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members;
  t      public.invoice_email_template;
  v_tpl  public.invoice_send_template;
  rcp    jsonb;
  opts   jsonb;
  pick   jsonb;
  inv    jsonb;
  hours  numeric;
  r      public.invoice_emails;
  v_n    int;
  v_k    int;
  v_m    int;
  v_d    int;
  v_to   text;
  v_cc   text;
  v_who  text;
  v_nm   boolean;
  v_co   text;
  v_tot  text;
  v_nos  text;
  v_list text[];
  v_vals jsonb;
  v_s    text;
  v_b    text;
  v_id   uuid;
begin
  select * into me from public.team_members x where x.id = p_actor and x.active;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok_of(me.id, 'email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_purpose is null or p_purpose not in ('reminder', 'invoice') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-request'); end if;
  if jsonb_typeof(p_invoices) <> 'array' or jsonb_array_length(p_invoices) < 1 or jsonb_array_length(p_invoices) > 50 then
    return jsonb_build_object('error', 'bad-invoices');
  end if;
  for inv in select value from jsonb_array_elements(p_invoices) loop
    if btrim(coalesce(inv->>'number', '')) = '' or coalesce(inv->>'number', '') !~ '^[^[:cntrl:]]{1,60}$' or coalesce(inv->>'currency', '') !~ '^[A-Z]{3}$'
       or (inv->>'amount') is null or (inv->>'amount')::numeric <= 0
       or (coalesce(inv->>'link', '') <> '' and inv->>'link' !~ '^https://[a-z0-9-]+\.bukku\.my/[A-Za-z0-9/_-]+$') then
      return jsonb_build_object('error', 'bad-invoices');
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('invoice-mail:' || p_contact::text, 0));
  select * into r from public.invoice_emails x
   where x.bukku_contact = p_contact and x.status = 'sending' and x.created_at > now() - interval '10 minutes'
   order by x.created_at desc limit 1;
  if r.id is not null then return jsonb_build_object('error', 'sending'); end if;
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 and not coalesce(p_again, false) then
    select * into r from public.invoice_emails x
     where x.bukku_contact = p_contact and x.purpose = p_purpose and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
    if r.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', r.created_at, 'to', r.to_email,
        'by', (select m.name from public.team_members m where m.id = r.sent_by)));
    end if;
  end if;
  rcp := case when p_client is null then null else public.invoice_recipient_for(p_client, p_contact) end;
  /* The addresses chosen on the sheet: the client's own, nothing typed. */
  if p_to is not null or p_ccs is not null then opts := public.invoice_recipient_options(p_client, p_contact); end if;
  if p_to is not null then
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(p_to)) limit 1;
    if pick is null then return jsonb_build_object('error', 'bad-recipient'); end if;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
    v_nm := pick->>'name' is not null;
  else
    v_to := coalesce(rcp->>'email', nullif(btrim(coalesce(p_email, '')), ''));
    v_who := coalesce(rcp->>'name', 'Sir or Madam');
    v_nm := rcp->>'name' is not null;
  end if;
  if v_to is null or v_to !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then return jsonb_build_object('error', 'no-email'); end if;
  if p_ccs is not null then
    select count(*), count(o.e), count(distinct lower(o.e)), count(*) filter (where lower(o.e) = lower(v_to)),
           string_agg(o.e, ', ' order by o.i)
      into v_k, v_m, v_d, v_n, v_cc
      from (select a.i, (select x->>'email' from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(a.v)) limit 1) as e
              from unnest(p_ccs) with ordinality as a (v, i)
             where nullif(btrim(coalesce(a.v, '')), '') is not null) o;
    if v_k > 5 or v_m <> v_k or v_d <> v_m or v_n > 0 then return jsonb_build_object('error', 'bad-copy'); end if;
  else
    v_cc := case when coalesce(p_cc, false) and lower(coalesce(rcp->>'cc', '')) <> lower(v_to) then rcp->>'cc' end;
  end if;
  v_co := coalesce(rcp->>'company', nullif(btrim(coalesce(p_name, '')), ''), 'Client');
  v_n := jsonb_array_length(p_invoices);
  select string_agg(public.invoice_money(s.amt, s.cur), ' and ' order by s.cur) into v_tot
    from (select x->>'currency' as cur, sum((x->>'amount')::numeric) as amt
            from jsonb_array_elements(p_invoices) x group by x->>'currency') s;
  select array_agg(x->>'number' order by o) into v_list from jsonb_array_elements(p_invoices) with ordinality as a (x, o);
  v_nos := case when v_n = 1 then v_list[1]
                else array_to_string(v_list[1:v_n - 1], ', ') || ' and ' || v_list[v_n] end;
  v_vals := jsonb_build_object('contact name', v_who, 'client', v_co, 'invoice no', v_nos, 'count', v_n::text,
    'total', v_tot, 'sign off', case when v_nm then 'Yours sincerely' else 'Yours faithfully' end);
  if p_purpose = 'invoice' then
    select * into v_tpl from public.invoice_send_template x where x.id = 1;
    t.subject_one := v_tpl.subject_one; t.subject_many := v_tpl.subject_many; t.body := v_tpl.body;
    t.legal := v_tpl.legal; t.disclaimer := v_tpl.disclaimer;
  else
    select * into t from public.invoice_email_template x where x.id = 1;
  end if;
  v_s := btrim(regexp_replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_subject, '')), ''),
           case when v_n = 1 then t.subject_one else t.subject_many end), v_vals), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_body, '')), ''), t.body), v_vals), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  insert into public.invoice_emails (client_id, bukku_contact, client_name, invoices, to_email, cc_email, subject, body, sent_by, purpose)
  values (p_client, p_contact, v_co, p_invoices, v_to, nullif(v_cc, ''), v_s, v_b, me.id, p_purpose)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'subject', v_s, 'body', v_b,
    'legal', public.agency_fill(t.legal), 'disclaimer', public.agency_fill(t.disclaimer));
end $$;

create or replace function public.morning_watch_on()
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_setting_must('watch_on', (now() at time zone public.agency_tz())::date) = 1
     and coalesce(m.ai_on, false) and m.active and not coalesce(m.system, false)
     and coalesce(public.ai_cap(m.id, 'agent'), 0) > 0
    from (select (public.ops_me()).*) m
   where m.id is not null
$$;

create or replace function public.morning_watch_due()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_at numeric := public.app_setting_must('watch_at', v_today);
  v_was text := current_setting('request.jwt.claims', true);
  m record;
  n integer := 0;
begin
  if public.app_setting_must('watch_on', v_today) <> 1 or not public.is_working_day(v_today) then return 0; end if;
  if to_char(now() at time zone public.agency_tz(), 'HH24MI')::numeric < v_at then return 0; end if;
  if exists (select 1 from public.job_beats b where b.job = 'morning-watch'
              and (b.ran_at at time zone public.agency_tz())::date = v_today) then
    /* Rows the function has not answered yet (a wake lost, a run cut short)
       wake it again, for two hours after the morning run. */
    if exists (select 1 from public.job_beats b where b.job = 'morning-watch' and b.ran_at > now() - interval '2 hours')
       and exists (select 1 from public.morning_watch w where w.day = v_today and jsonb_array_length(w.items) > 0
                    and (w.state = 'detected' or (w.state = 'drafting' and w.made_at < now() - interval '10 minutes'))) then
      perform public.morning_watch_kick();
    end if;
    return 0;
  end if;
  perform public.job_beat('morning-watch', true, null);
  for m in select t.id, t.email, t.auth_user_id from public.team_members t
            where t.active and coalesce(t.ai_on, false) and not coalesce(t.system, false) and t.auth_user_id is not null
              and not exists (select 1 from public.morning_watch w where w.team_member_id = t.id and w.day = v_today)
            order by t.id loop
    perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
    if coalesce(public.morning_watch_on(), false) then
      perform public.morning_watch_store(false);
      n := n + 1;
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
  perform public.job_beat('morning-watch', true, n || ' colleagues');
  if n > 0 then perform public.morning_watch_kick(); end if;
  return n;
end $$;

create or replace function public.morning_watch_refresh()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_max integer := public.app_setting_must('watch_refresh_day', v_today)::integer;
  v_row public.morning_watch;
begin
  if v_me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not coalesce(public.morning_watch_on(), false) then return jsonb_build_object('error', 'off'); end if;
  perform pg_advisory_xact_lock(hashtext('morning_watch:' || v_me.id));
  if coalesce((select w.refreshes from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today), 0) >= v_max then
    return jsonb_build_object('error', 'refresh-limit', 'limit', v_max);
  end if;
  if exists (select 1 from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today
              and w.state = 'drafting' and w.made_at > now() - interval '3 minutes') then
    return jsonb_build_object('error', 'busy');
  end if;
  v_row := public.morning_watch_store(true);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'items', jsonb_array_length(v_row.items),
    'left', greatest(v_max - v_row.refreshes, 0));
end $$;

create or replace function public.privacy_retention(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_wa integer := 0; v_act integer := 0; v_hc integer := 0; v_hl integer := 0; v_lt integer := 0; v_vt integer := 0; v_vd integer := 0; v_vc integer := 0; v_hm integer := 0; v_qc integer := 0;
  v_fh integer := 0; v_qh integer := 0; v_vn integer := 0; v_vs integer := 0; v_mw integer := 0;
  v_today date := (p_now at time zone public.agency_tz())::date;
  v_keep integer := public.app_setting_must('health_keep_months', (p_now at time zone public.agency_tz())::date)::integer;
  v_left integer := public.app_setting_must('health_leaver_months', (p_now at time zone public.agency_tz())::date)::integer;
  v_act_routine integer := greatest(public.app_setting_must('activity_routine_months', (p_now at time zone public.agency_tz())::date)::integer, 1);
  v_act_keep integer := greatest(public.app_setting_must('activity_keep_months', (p_now at time zone public.agency_tz())::date)::integer, 12);
  v_act_r integer := 0;
  v_gone uuid[];
begin
  update public.wa_outbox o
     set to_number = '', to_name = null, params = '[]'::jsonb, button = null
   where o.created_at < p_now - interval '12 months'
     and o.state not in ('queued', 'sending')
     and (o.to_number <> '' or o.to_name is not null or o.params <> '[]'::jsonb or o.button is not null);
  get diagnostics v_wa = row_count;
  /* The Activity record by kind (ACTIVITY KEPT BY KIND, 2026-11-28): a
     routine entry (`activity_routine`) after the routine months, every
     entry after the key months, each a setting. */
  delete from public.activity_log a
   where public.activity_routine(a.action) and a.created_at < p_now - make_interval(months => v_act_routine);
  get diagnostics v_act_r = row_count;
  delete from public.activity_log a where a.created_at < p_now - make_interval(months => v_act_keep);
  get diagnostics v_act = row_count;
  v_act := v_act + v_act_r;
  delete from public.health_checkins k where k.half < v_today - make_interval(months => v_keep);
  get diagnostics v_hc = row_count;
  delete from public.health_moods k where k.period_start < v_today - make_interval(months => v_keep);
  get diagnostics v_hm = row_count;
  v_hc := v_hc + v_hm;
  select coalesce(array_agg(m.id), '{}') into v_gone from public.team_members m
   where not m.active and coalesce(m.removed_at, m.expired_at, m.inactive_at) < p_now - make_interval(months => v_left);
  if array_length(v_gone, 1) > 0 then
    delete from public.health_checkins k where k.team_member_id = any(v_gone);
    get diagnostics v_hl = row_count;
    delete from public.health_moods k where k.team_member_id = any(v_gone);
    get diagnostics v_hm = row_count;
    v_hl := v_hl + v_hm;
    delete from public.health_talks t where t.team_member_id = any(v_gone) or t.with_id = any(v_gone);
    delete from public.health_log l where l.team_member_id = any(v_gone);
    delete from public.health_consents c where c.team_member_id = any(v_gone);
  end if;
  -- A caller's address against a link's passcode, once it has had nothing
  -- to say for 30 days and holds no lock (audit 2026-10-18, item 14).
  delete from public.link_tries t
   where greatest(t.last_at, coalesce(t.ok_at, t.last_at)) < p_now - interval '30 days'
     and coalesce(t.locked_until, t.last_at) < p_now;
  get diagnostics v_lt = row_count;
  -- A caller's address against /verify/, once its hour began 30 days ago.
  delete from public.verify_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vt = row_count;
  -- And against /verify/'s details (VERIFY DETAILS, 2026-11-20).
  delete from public.verify_detail_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vd = row_count;
  -- And a check's address hash, 30 days after its day; the document's
  -- total stays (VERIFY CHECKS COUNTED, 2026-11-21).
  delete from public.verify_checks v where v.day < v_today - 30;
  get diagnostics v_vc = row_count;
  -- A caller's hourly count on /feedback/ and /quote/, a day after its
  -- hour (ADDRESSES LET GO, 2026-11-25): the count is read for the hour
  -- alone, so nothing older is needed.
  delete from public.feedback_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_fh = row_count;
  delete from public.quote_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_qh = row_count;
  -- And against /verify/'s name check, once its count began 30 days ago
  -- and it holds no lock.
  delete from public.verify_name_caller_tries v
   where v.since < p_now - interval '30 days'
     and coalesce(v.locked_until, v.since) < p_now;
  get diagnostics v_vn = row_count;
  -- And where a colleague copied a quotation's link, 30 days after the copy
  -- (QUOTATION COPIER'S OPENING, 2026-11-25).
  update public.quotation_link_copies c set ip = null where c.ip is not null and c.at < p_now - interval '30 days';
  get diagnostics v_qc = row_count;
  -- A voice screening's transcript, answers and health declaration after
  -- `voice_keep_months` (VOICE SCREENING, 2026-11-29); the summary and
  -- the scores stay.
  v_vs := public.voice_retention(p_now);
  -- Morning watch's rows, 30 days after their day (MORNING WATCH, 2026-12-01).
  delete from public.morning_watch w where w.day < v_today - 30;
  get diagnostics v_mw = row_count;
  return jsonb_build_object('whatsapp_cleared', v_wa, 'activity_removed', v_act, 'activity_routine_removed', v_act_r,
    'health_checkins_removed', v_hc + v_hl, 'health_leavers', coalesce(array_length(v_gone, 1), 0),
    'link_tries_removed', v_lt, 'verify_tries_removed', v_vt, 'verify_detail_tries_removed', v_vd,
    'verify_checks_removed', v_vc, 'quotation_copiers_cleared', v_qc, 'feedback_hits_removed', v_fh, 'quote_hits_removed', v_qh,
    'verify_name_tries_removed', v_vn, 'voice_transcripts_removed', v_vs, 'morning_watch_removed', v_mw);
end $$;

create or replace function public.feedback_mail_begin(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind in ('quick', 'review')
     and (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again);
  if r ? 'error' then return r; end if;
  select * into v_cl from public.clients c where c.id = p_client;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  w := public.feedback_mail_words(p_client, p_kind, 'email', v_ct.id, r->>'key');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject';
  v_b := w->>'body';
  v_btn := w->>'button';
  -- The subject as sent, for the Email log (FEEDBACK IN THE EMAIL LOG).
  update public.feedback_requests q set mail_status = 'sending', mail_subject = v_s where q.id = (r->>'id')::uuid;
  return r || jsonb_build_object('subject', v_s, 'body', v_b, 'button', v_btn, 'lang', 'en');
end $$;

create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_limit int; v_cap int; v_agent text; v_rec boolean := public.voice_recording_live(); v_warm uuid;
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  if p_choice = 'begin' then
    select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
     order by x.sent_at desc limit 1 for update;
    if s.id is null or not public.voice_candidate_live(c) or s.state <> 'written' or public.voice_screen_state(s) <> 'written' then
      return jsonb_build_object('error', 'not-open');
    end if;
    if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
      return jsonb_build_object('error', 'answered');
    end if;
    if s.written_started_at is null then
      update public.hiring_screens
         set written_started_at = now(), written_limit_s = public.app_setting_must('voice_written_minutes', null)::int * 60, updated_at = now()
       where id = s.id returning * into s;
    end if;
    select x.body::jsonb into v_set from public.templates x where x.id = s.template_id;
    return jsonb_build_object('ok', true, 'mode', 'written', 'ends_at', s.written_started_at + make_interval(secs => s.written_limit_s),
      'questions', (select jsonb_agg(q ->> 'q' order by o) from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)));
  end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state in ('sent', 'calling', 'declined') for update;
  if s.id is null or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  select * into t from public.templates x where x.id = s.template_id;
  v_set := t.body::jsonb;
  /* Declined the recording (release 3): the screening cannot start
     without it, and it is never a way to written answers; the candidate
     may come back and consent until its Complete by. HR decides. */
  if p_choice = 'decline' then
    if s.state = 'calling' or not public.voice_recording_live() then return jsonb_build_object('error', 'bad-choice'); end if;
    if s.state = 'sent' then
      update public.hiring_screens set state = 'declined', declined_at = now(), updated_at = now() where id = s.id;
      insert into public.hiring_events (candidate_id, actor, action, detail)
      values (c.id, 'System', 'voice.declined', 'Voice screening recording consent declined');
    end if;
    return jsonb_build_object('ok', true, 'mode', 'declined', 'screen', s.id);
  end if;
  if p_choice = 'written' then
    if s.state = 'declined' then return jsonb_build_object('error', 'need-consent'); end if;
    /* The declaration alone, its time; never a detail (PDPA). */
    if not coalesce(p_health, false) then return jsonb_build_object('error', 'need-declaration'); end if;
    /* A call the page left still files its result (voice_hook). */
    update public.hiring_screens set state = 'written', health_at = now(), written_at = now(),
           prev_token_hash = coalesce(token_hash, prev_token_hash), token_hash = null, updated_at = now()
     where id = s.id;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.written', 'Voice screening moved to written answers');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id);
  end if;
  /* A technical fault asks the candidate to try voice again (release 3):
     never written answers by itself. */
  if p_choice = 'no-mic' then
    perform public.voice_trouble(s.id, 'no-mic');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'no-mic');
  end if;
  if p_choice is null or p_choice not in ('voice', 'voice-record') then return jsonb_build_object('error', 'bad-choice'); end if;
  /* Recording live (consent version 4): the call starts only from a page
     that showed it (`voice-record`); a page that showed the earlier
     consent reads the page again (`consent-changed`). */
  if v_rec and p_choice <> 'voice-record' then return jsonb_build_object('error', 'consent-changed'); end if;
  if not coalesce(p_consent, false) then return jsonb_build_object('error', 'need-consent'); end if;
  if s.state = 'calling' then
    if s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then
      return jsonb_build_object('error', 'calling');
    end if;
    /* The call dropped and the page reconnects: a drop, its token kept
       until the next call replaces it. */
    update public.hiring_screens set state = 'sent', drops = drops + 1, updated_at = now() where id = s.id returning * into s;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.dropped', 'Voice screening call ended early');
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'bad-token'); end if;
  select a.agent_id into v_agent from public.voice_agents a where a.active;
  if public.app_setting_must('voice_on', null) <> 1 or v_agent is null then
    perform public.voice_trouble(s.id, 'off');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'off');
  end if;
  /* The warm-up the call uses (kept from the first call), its allowance
     added to the set's answering time: the warm-up never takes the
     candidate's time to answer. */
  v_warm := coalesce(s.warmup_id, (public.template_in_force('voice.warmup', 'en', (now() at time zone public.agency_tz())::date)).id);
  v_limit := ((v_set ->> 'limit')::int + public.voice_warmup_minutes(v_warm)) * 60;
  v_cap := (public.app_setting_must('voice_month_minutes', null) * 60)::int;
  if public.voice_month_seconds() + v_limit > v_cap then
    perform public.voice_trouble(s.id, 'cap');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'cap');
  end if;
  /* The token before it is kept, so a reconnected call's result is still
     filed (voice_hook). */
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit, trouble = null,
         warmup_id = v_warm,
         recording_consent_at = case when v_rec then now() else recording_consent_at end,
         prev_token_hash = coalesce(token_hash, prev_token_hash),
         token_hash = encode(digest(p_token, 'sha256'), 'hex'), updated_at = now()
   where id = s.id;
  /* The set's words reach the agent through voice-tool's get_screening,
     never the browser: the agent takes no client override. */
  /* The page's two nudges (2026-12-01): Wrap up at and Close at, seconds
     left of the call's limit. */
  return jsonb_build_object('ok', true, 'mode', 'voice', 'screen', s.id, 'agent', v_agent, 'limit_s', v_limit,
    'wrap_s', public.app_setting_must('voice_wrap_s', null)::int, 'close_s', public.app_setting_must('voice_close_s', null)::int);
end $$;

create or replace function public.voice_tool(p_token text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare s public.hiring_screens; v_set jsonb; n int; v_pos int; q jsonb; v_note text; v_rate int; v_warm jsonb; v_role text; v_wrap int;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'not-open'); end if;
  select * into s from public.hiring_screens x
   where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') and x.state = 'calling' for update;
  if s.id is null then return jsonb_build_object('error', 'not-open'); end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if p_action = 'get_screening' then
    /* The warm-up first: its steps and words, the role the candidate
       applied for (its title alone, from their application) in place of
       {position}, and its own minutes beside the answering time. */
    select t.body::jsonb into v_warm from public.templates t where t.id = s.warmup_id;
    select c.position into v_role from public.hiring_candidates c where c.id = s.candidate_id;
    return jsonb_build_object('ok', true,
      'warmup', case when v_warm is not null then jsonb_build_object(
        'steps', public.voice_warmup_fill(v_warm ->> 'steps', v_role),
        'words', public.voice_warmup_fill(v_warm ->> 'words', v_role),
        'minutes', (v_warm ->> 'minutes')::int) end,
      'opening', v_set ->> 'opening', 'rules', v_set ->> 'rules',
      'tone', nullif(v_set ->> 'tone', ''), 'of', n, 'limit_minutes', (v_set ->> 'limit')::int);
  elsif p_action = 'next_question' then
    select coalesce(max(a.position), 0) + 1 into v_pos from public.hiring_screen_answers a where a.screen_id = s.id;
    if v_pos > n then return jsonb_build_object('ok', true, 'done', true, 'of', n); end if;
    /* Time nearly up (2026-12-01): from Wrap up at seconds before the call's
       limit, counted from the call's start on the server's clock, no
       further question; each one left is recorded as not reached. */
    v_wrap := public.app_setting_must('voice_wrap_s', null)::int;
    if s.call_started_at is not null
       and now() >= s.call_started_at + make_interval(secs => greatest(coalesce(s.limit_s, 600) - v_wrap, 0)) then
      insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
      select s.id, x.o::int, x.q ->> 'q', null, null, 'unreached'
        from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)
       where x.o >= v_pos
      on conflict (screen_id, position) do nothing;
      return jsonb_build_object('ok', true, 'done', true, 'wrap', true, 'of', n);
    end if;
    q := v_set -> 'questions' -> (v_pos - 1);
    return jsonb_build_object('ok', true, 'done', false, 'position', v_pos, 'of', n,
      'question', q ->> 'q', 'follow_up', nullif(q ->> 'follow', ''), 'guidance', nullif(q ->> 'good', ''));
  elsif p_action = 'record_answer' then
    v_pos := case when jsonb_typeof(p_args -> 'position') = 'number' then (p_args ->> 'position')::numeric::int end;
    if v_pos is null or v_pos not between 1 and n then return jsonb_build_object('error', 'bad-position'); end if;
    v_note := left(btrim(coalesce(p_args ->> 'note', '')), 4000);
    v_rate := case when jsonb_typeof(p_args -> 'rating') = 'number' and (p_args ->> 'rating')::numeric between 1 and 5
                   then round((p_args ->> 'rating')::numeric)::int end;
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, v_pos, v_set -> 'questions' -> (v_pos - 1) ->> 'q', nullif(v_note, ''), v_rate, 'voice')
    on conflict (screen_id, position) do update set answer = excluded.answer, rating = excluded.rating, source = excluded.source, updated_at = now();
    return jsonb_build_object('ok', true, 'position', v_pos, 'of', n);
  end if;
  return jsonb_build_object('error', 'bad-action');
end $$;

create or replace function public.outstation_remind()
returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
  v_hours numeric := public.app_setting_must('outstation_remind_hours', (now() at time zone public.agency_tz())::date);
begin
  for r in
    select t.id, t.ref, t.driver_id, t.reminded_at,
           (select public.outstation_last_activity(s.id) from public.outstation_stops s where s.trip_id = t.id order by s.seq desc limit 1) as last_at
      from public.outstation_trips t
     where t.state = 'open'
     for update of t skip locked
  loop
    continue when r.last_at is null
      or greatest(r.last_at, coalesce(r.reminded_at, r.last_at)) + make_interval(mins => round(v_hours * 60)::int) > now();
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.driver_id, 'outstation', 'Your trip is still open. Check out?', coalesce(r.ref, 'Outstation trip'),
            'https://' || public.agency('portal_domain') || '/admin/?s=work&view=outstation',
            'outstation.open.' || r.id::text || case when r.reminded_at is null then '' else '.' || floor(extract(epoch from now()) / 60)::bigint::text end)
    on conflict (dedupe_key) do nothing;
    update public.outstation_trips set reminded_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.team_mail_mode(p_member uuid)
returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select p.mode from public.team_mail_prefs p where p.member_id = p_member),
    case public.app_setting_must('team_mail_default', (now() at time zone public.agency_tz())::date)
      when 1 then 'on' when 0 then 'off' else 'nopush' end)
$$;

create or replace function public.team_mail_wanted(p_member uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_setting_must('team_mail_on', (now() at time zone public.agency_tz())::date) = 1
     and public.auto_send_on('email')
     and case public.team_mail_mode(p_member)
           when 'on' then true
           when 'nopush' then not exists (select 1 from public.push_subscriptions s
                                           where s.audience = 'team' and s.target = p_member)
           else false end
$$;

create or replace function public.team_mail_pref()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true,
    'mode', public.team_mail_mode(me.id),
    'own', exists (select 1 from public.team_mail_prefs p where p.member_id = me.id),
    'on', public.app_setting_must('team_mail_on', (now() at time zone public.agency_tz())::date) = 1);
end $$;

create or replace function public.asset_loan_late(p_out timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select public.app_setting_must('asset_loan_days', null) > 0
     and (p_out at time zone public.agency_tz())::date + public.app_setting_must('asset_loan_days', null)::int
         < (now() at time zone public.agency_tz())::date
$$;

create or replace function public.asset_loans_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'days', public.app_setting_must('asset_loan_days', null),
    'out', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.out_at)
                       from public.asset_loans l where l.back_at is null), '[]'::jsonb),
    'back', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.back_at desc)
                        from (select * from public.asset_loans x where x.back_at > now() - interval '30 days'
                               order by x.back_at desc limit 200) l), '[]'::jsonb),
    'shared', (select count(*) from public.assets a join public.asset_types t on t.id = a.type_id where t.grp = 'gear'));
end $$;

create or replace function public.assets_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_reports jsonb;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select coalesce(jsonb_agg(x.j order by x.c desc), '[]'::jsonb) into v_reports
    from (select public.asset_report_json(r, false) as j, r.created_at as c from public.asset_reports r) x
   where x.j ->> 'state' <> 'closed';
  return jsonb_build_object('ok', true,
    'rows', coalesce((select jsonb_agg(public.asset_json(a.id) order by t.sort, lower(a.name), a.ref)
                        from public.assets a join public.asset_types t on t.id = a.type_id), '[]'::jsonb),
    'reports', v_reports,
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'grp', t.grp, 'life', t.life_years)
                                order by t.sort, lower(t.name)) from public.asset_types t), '[]'::jsonb),
    'people', public.asset_people(),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name))
                             from public.suppliers s where s.status <> 'inactive'), '[]'::jsonb),
    'terms', (select jsonb_build_object('version', (public.asset_terms_now() ->> 'version')::int)),
    'decide_two', public.app_setting_must('asset_decide_two', null) = 1,
    'next_ref', public.id_ref_next('asset'));
end $$;

create or replace function public.asset_report_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.asset_reports;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'row', public.asset_report_json(r, true), 'asset', public.asset_json(r.asset_id),
    'decide_two', public.app_setting_must('asset_decide_two', null) = 1,
    'pays', jsonb_build_object('wear', public.app_setting('asset_pay_wear', null), 'accident', public.app_setting('asset_pay_accident', null),
      'negligence', public.app_setting('asset_pay_negligence', null), 'loss', public.app_setting('asset_pay_loss', null)),
    'limits', jsonb_build_object('months', public.app_setting('asset_deduct_months', null), 'max', public.app_setting('asset_deduct_max', null)),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'supplier', x.supplier_name, 'cost', x.cost, 'sent_on', x.sent_on,
                            'done_on', x.done_on) order by x.sent_on desc) from public.asset_repairs x where x.report_id = r.id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'made_by', f.made_by,
                          'created_at', f.created_at, 'removed_at', f.removed_at) order by f.created_at)
                         from public.asset_files f where f.report_id = r.id), '[]'::jsonb));
end $$;

create or replace function public.asset_check_make(p_year int, p_by text, p_by_id uuid)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  c public.asset_checks;
  r record;
begin
  insert into public.asset_checks (year, opened_on, due_on, opened_by, opened_by_id)
  values (p_year, v_today, v_today + public.app_setting_must('asset_check_days', null)::int, p_by, p_by_id)
  on conflict (year) do nothing
  returning * into c;
  if c.id is null then return null; end if;
  for r in select h.member_id, max(h.member_name) as member_name,
                  jsonb_agg(jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name) order by lower(a.name)) as held
             from public.asset_assignments h join public.assets a on a.id = h.asset_id
             join public.team_members t on t.id = h.member_id
            where h.returned_on is null and t.active and t.removed_at is null and not coalesce(t.system, false)
            group by h.member_id loop
    insert into public.asset_check_answers (check_id, member_id, member_name, held) values (c.id, r.member_id, r.member_name, r.held);
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.check', 'Yearly check ' || p_year, 'Confirm the assets you hold by ' || public.register_day(c.due_on) || '.',
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.check:' || c.id::text || ':' || r.member_id::text)
    on conflict (dedupe_key) do nothing;
  end loop;
  return c.id;
end $$;

create or replace function public.asset_due_run()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_link text := 'https://' || public.agency('portal_domain') || '/admin/';
  v_ver int := (public.asset_terms_now() ->> 'version')::int;
  v_month int := public.app_setting_must('asset_check_month', null)::int;
  r record;
  n int := 0;
  v_late int := 0;
  v_check uuid;
begin
  for r in select h.id, h.member_id, h.due_back, a.name as asset_name
             from public.asset_assignments h join public.assets a on a.id = h.asset_id
            where h.returned_on is null and h.due_back = v_today + 1 and h.member_id is not null loop
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.return_due', 'Due back tomorrow: ' || r.asset_name, 'Return it by ' || public.team_mail_day(r.due_back) || '.',
            v_link || '?s=mine&view=assets', 'asset.return_due:' || r.id::text || ':' || r.due_back::text)
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  if v_ver is not null then
    for r in select distinct h.member_id from public.asset_assignments h
              where h.returned_on is null and h.member_id is not null and h.acked_at is not null
                and not exists (select 1 from public.asset_terms_acks k where k.member_id = h.member_id and k.version = v_ver) loop
      insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
      values (r.member_id, 'asset.terms', 'Asset terms, version ' || v_ver, 'The asset terms have changed. Read them and acknowledge.',
              v_link || '?s=mine&view=assets', 'asset.terms:' || r.member_id::text || ':' || v_ver)
      on conflict (dedupe_key) do nothing;
    end loop;
  end if;
  /* A loan past the setting's days: the colleague holding it and whoever
     works Team › Assets are told once, read once the item is back. */
  for r in select l.id, l.out_to, l.out_to_name, l.out_at, a.name as asset_name, a.ref
             from public.asset_loans l join public.assets a on a.id = l.asset_id
            where l.back_at is null and public.asset_loan_late(l.out_at) loop
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select x.id, 'asset.loan_overdue', 'Overdue: ' || r.asset_name,
           case when x.id = r.out_to then 'Taken out on ' || public.team_mail_day((r.out_at at time zone public.agency_tz())::date) || '. Return it to its place.'
                else r.ref || ' · taken out by ' || r.out_to_name || ' on ' || public.team_mail_day((r.out_at at time zone public.agency_tz())::date) || '.' end,
           case when x.id = r.out_to then v_link || '?s=mine&view=assets' else v_link || '?s=team&tab=assets&aview=loans' end,
           'asset.loan_overdue:' || r.id::text || ':' || x.id::text
      from public.team_members x
     where x.active and x.removed_at is null and not coalesce(x.system, false)
       and (x.id = r.out_to or public.allowed_of(x.id, 'team.assets', 'work'))
    on conflict (dedupe_key) do nothing;
    v_late := v_late + 1;
  end loop;
  /* A decision's notice stays until its dispute window ends. */
  update public.ops_notifications o set read_at = now()
    from public.asset_reports ar
   where o.read_at is null and o.dedupe_key like 'asset.decided:' || ar.id::text || '%'
     and ar.decided_at is not null and (ar.decided_at at time zone public.agency_tz())::date + coalesce(ar.window_days, 7) < v_today;
  /* The yearly check opens in its month, once a year. */
  if v_month between 1 and 12 and extract(month from v_today)::int = v_month then
    v_check := public.asset_check_make(extract(year from v_today)::int, 'Portal', null);
    if v_check is not null then
      insert into public.activity_log (actor, action, subject, detail)
      values ('Portal', 'asset.check', 'Yearly check ' || extract(year from v_today)::int, 'Yearly check opened');
    end if;
  end if;
  perform public.job_beat('asset-due', true, n || ' due tomorrow, ' || v_late || ' loans overdue');
  return jsonb_build_object('ok', true, 'due', n, 'late', v_late, 'check', v_check);
end $$;

create or replace function public.team_mail_due()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_now numeric := to_char(now() at time zone public.agency_tz(), 'HH24MI')::numeric;
  v_at numeric := public.app_setting_must('team_mail_at', v_today);
  v_hours numeric := greatest(public.app_setting_must('team_mail_urgent_hours', v_today), 1);
  v_was text := current_setting('request.jwt.claims', true);
  v_daily boolean;
  v_urgent boolean;
  v_items jsonb;
  m record;
  u record;
  n integer := 0;
  v_m integer;
begin
  /* Kept 30 days: a daily email, and an urgent one once its colleague has
     left. An urgent row still standing is what keeps its item to one email:
     it goes only once the item has cleared (below, as the colleague). */
  delete from public.team_mails x where x.created_at < now() - interval '30 days'
     and x.state not in ('queued', 'sending')
     and (x.kind = 'digest' or not exists (select 1 from public.team_members t where t.id = x.member_id and t.active));
  if public.app_setting_must('team_mail_on', v_today) <> 1 or not public.is_working_day(v_today)
     or not public.auto_send_on('email') then
    return 0;
  end if;
  v_daily := v_now >= v_at and not exists (select 1 from public.job_beats b where b.job = 'team-mail'
                                             and (b.ran_at at time zone public.agency_tz())::date = v_today);
  v_urgent := v_now >= public.app_setting_must('work_start', v_today)
          and v_now < public.app_setting_must('work_end', v_today);
  if v_daily then perform public.job_beat('team-mail', true, null); end if;
  if v_daily or v_urgent then
    for m in select t.id, t.email, t.auth_user_id from public.team_members t
              where t.active and not coalesce(t.system, false) and t.auth_user_id is not null
                and coalesce(btrim(t.email), '') <> ''
              order by t.id loop
      /* One colleague's fault is theirs alone: their pass is undone and
         the run goes on to the next. */
      begin
        if not public.team_mail_wanted(m.id) then continue; end if;
        v_m := 0;
        perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
        /* The whole list once a day; the urgent check reads what is to
           acknowledge alone. */
        v_items := case when v_daily then public.team_mail_detect() else public.team_mail_ack_detect() end;
        if v_daily and jsonb_array_length(v_items) > 0 then
          insert into public.team_mails (member_id, kind, day, items) values (m.id, 'digest', v_today, v_items)
          on conflict do nothing;
          if found then v_m := v_m + 1; end if;
        end if;
        if v_urgent then
          for u in select i from jsonb_array_elements(v_items) i
                    where i ->> 'group' = 'ack' and not coalesce((i ->> 'opened')::boolean, false)
                      and (i ->> 'since')::timestamptz <= now() - make_interval(hours => v_hours::integer) loop
            insert into public.team_mails (member_id, kind, day, item_key, items)
            values (m.id, 'urgent', v_today, u.i ->> 'key', jsonb_build_array(u.i))
            on conflict do nothing;
            if found then v_m := v_m + 1; end if;
          end loop;
        end if;
        /* An urgent email past 30 days whose item no longer waits. */
        delete from public.team_mails x where x.member_id = m.id and x.kind = 'urgent'
           and x.created_at < now() - interval '30 days' and x.state not in ('queued', 'sending')
           and not exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'key' = x.item_key);
        n := n + v_m;
      exception when others then
        raise warning 'team-mail: % not checked: %', m.id, sqlerrm;
      end;
    end loop;
    perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
  end if;
  if v_daily then perform public.job_beat('team-mail', true, n || ' emails'); end if;
  if n > 0 or exists (select 1 from public.team_mails x where x.state = 'queued'
                        or (x.state = 'sending' and x.claimed_at < now() - interval '10 minutes')) then
    perform public.team_mail_kick();
  end if;
  return n;
end $$;

create or replace function public.feedback_request(p_client uuid, p_kind text, p_again boolean default false,
  p_channel text default 'email')
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_cl   public.clients;
  v_ct   public.client_contacts;
  v_mgr  public.team_members;
  v_key  text;
  v_req  public.feedback_requests;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('quick', 'review') then return jsonb_build_object('error', 'bad-kind'); end if;
  if p_channel is null or p_channel not in ('email', 'whatsapp') then return jsonb_build_object('error', 'bad-channel'); end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if v_cl.stage in ('lead', 'contacted', 'proposal') then return jsonb_build_object('error', 'not-active'); end if;
  -- An email needs the primary contact's address; a copy for WhatsApp
  -- needs the contact alone (their name and language).
  select * into v_ct from public.client_contacts k
   where k.client_id = p_client and k.is_primary and k.archived_at is null
     and (p_channel = 'whatsapp' or nullif(btrim(coalesce(k.email, '')), '') is not null)
   limit 1;
  if v_ct.id is null then
    return jsonb_build_object('error', case when p_channel = 'whatsapp' then 'no-primary' else 'no-contact' end);
  end if;
  perform pg_advisory_xact_lock(hashtext('feedback_request:' || p_client::text || ':' || p_kind));
  -- None while one is still going out, and none again within the repeat
  -- hours unless asked again, whichever way either went.
  if exists (select 1 from public.feedback_requests r where r.client_id = p_client and r.kind = p_kind
              and r.mail_status = 'sending' and r.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  -- The same colleague emailing the same form to the same contact soon
  -- after copying it for WhatsApp (`feedback_reuse_minutes`, 0 off) sends
  -- that request: its link, its row, the channel both, never a second.
  if p_channel = 'email' then
    select * into v_req from public.feedback_requests r
     where r.client_id = p_client and r.kind = p_kind and r.channel = 'whatsapp'
       and r.closed_at is null and r.answered_at is null and r.mail_status is null
       and r.sent_by = me.id and r.contact_id = v_ct.id
       and r.created_at > now() - make_interval(mins => public.app_setting_must('feedback_reuse_minutes', (now() at time zone public.agency_tz())::date)::int)
     order by r.created_at desc limit 1;
    if v_req.id is not null then
      update public.feedback_requests r set channel = 'both', sent_to_email = nullif(lower(btrim(coalesce(v_ct.email, ''))), '')
       where r.id = v_req.id
      returning * into v_req;
      return jsonb_build_object('ok', true, 'id', v_req.id, 'key', v_req.access_key, 'kind', v_req.kind,
        'to_name', v_req.sent_to_name, 'to_email', v_req.sent_to_email, 'lang', coalesce(v_ct.lang, 'en'),
        'manager', v_req.manager_name, 'created_at', v_req.created_at, 'channel', v_req.channel, 'reused', true);
    end if;
  end if;
  select * into v_req from public.feedback_requests r
   where r.client_id = p_client and r.kind = p_kind and coalesce(r.mail_status, 'sent') not in ('failed', 'sending')
     and r.closed_reason is distinct from 'withdrawn'
     and r.created_at > now() - make_interval(hours => public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date)::int)
   order by r.created_at desc limit 1;
  if v_req.id is not null and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent',
      jsonb_build_object('at', v_req.created_at, 'by', v_req.sent_by_name, 'to', v_req.sent_to_name,
        'channel', v_req.channel));
  end if;
  v_req := null;
  /* The manager named to the client is its Person in charge as every
     client page names one (client_rep: never a system account, a leaver
     or a name typed; 2026-12-06), else nobody. */
  select * into v_mgr from public.team_members m where m.id = public.client_rep(p_client, 'service');
  update public.feedback_requests r set closed_at = now(), closed_reason = 'replaced'
   where r.client_id = p_client and r.kind = p_kind and r.closed_at is null;
  loop
    v_key := public.new_link_key() || public.new_link_key();
    exit when not exists (select 1 from public.feedback_requests r where r.access_key = v_key);
  end loop;
  insert into public.feedback_requests (client_id, kind, access_key, sent_by, sent_by_name, contact_id,
    sent_to_name, sent_to_email, manager_id, manager_name, channel)
  values (p_client, p_kind, v_key, me.id, me.name, v_ct.id, v_ct.name, nullif(lower(btrim(coalesce(v_ct.email, ''))), ''),
    v_mgr.id, v_mgr.name, p_channel)
  returning * into v_req;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.edited', v_cl.name,
          (case p_kind when 'quick' then 'Service rating' else 'Performance review' end)
          || ' requested from ' || v_ct.name
          || case when p_channel = 'whatsapp' then ', copied for WhatsApp' else '' end);
  return jsonb_build_object('ok', true, 'id', v_req.id, 'key', v_req.access_key, 'kind', v_req.kind,
    'to_name', v_req.sent_to_name, 'to_email', v_req.sent_to_email, 'lang', coalesce(v_ct.lang, 'en'),
    'manager', v_req.manager_name, 'created_at', v_req.created_at, 'channel', v_req.channel);
end $$;

create or replace function public.feedback_figures(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_from  timestamptz;
  v_to    timestamptz;
  v_prev  timestamptz;
  v_quiet int;
begin
  if me.id is null or not public.allowed('clients', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then return jsonb_build_object('error', 'bad-period'); end if;
  v_from := p_from::timestamp at time zone public.agency_tz();
  v_to   := (p_to + 1)::timestamp at time zone public.agency_tz();
  v_prev := (p_from - (p_to - p_from + 1))::timestamp at time zone public.agency_tz();
  v_quiet := public.app_setting_must('feedback_quiet_months', (now() at time zone public.agency_tz())::date)::int;
  return jsonb_build_object('ok', true,
    'rating', (select round(avg(s.score)::numeric, 1) from public.feedback_responses s
                where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'rating_n', (select count(*) from public.feedback_responses s
                  where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'nps', (select round(100.0 * (count(*) filter (where s.band = 'high') - count(*) filter (where s.band = 'low')) / nullif(count(*), 0))
              from public.feedback_responses s
             where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'nps_n', (select count(*) from public.feedback_responses s
               where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'low_open', (select count(*) from public.feedback_responses s
                  left join public.ops_tasks t on t.id = s.followup_task_id
                  where s.band = 'low' and t.completed_at is null and public.client_seen(s.client_id, 'view')),
    'low_oldest', (select min(s.submitted_at) from public.feedback_responses s
                    left join public.ops_tasks t on t.id = s.followup_task_id
                    where s.band = 'low' and t.completed_at is null and public.client_seen(s.client_id, 'view')),
    'quiet_months', v_quiet,
    'quiet', (select count(*) from public.clients c
               where c.stage = 'active' and not c.is_test and public.client_seen(c.id, 'view')
                 and not exists (select 1 from public.feedback_requests r where r.client_id = c.id
                                  and r.created_at >= (now() - make_interval(months => v_quiet)))),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.manager_id, 'name', p.manager_name,
               'requested', p.requested, 'answered', p.answered, 'rating', p.rating, 'nps', p.nps,
               'manager_score', case when public.feedback_sees_manager(p.manager_id) then p.mgr end,
               'manager_max', case when public.feedback_sees_manager(p.manager_id) then
                 (select x.scale_max from public.feedback_questions x where x.kind = 'quick' and x.key = 'manager') end,
               'manager_before', case when public.feedback_sees_manager(p.manager_id) then p.mgr_before end)
             order by p.manager_name)
        from (
          select r.manager_id, max(r.manager_name) as manager_name,
                 count(*) filter (where r.created_at >= v_from and r.created_at < v_to) as requested,
                 count(s.id) filter (where s.submitted_at >= v_from and s.submitted_at < v_to) as answered,
                 round(avg(s.score) filter (where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to)::numeric, 1) as rating,
                 round(100.0 * (count(*) filter (where s.kind = 'review' and s.band = 'high' and s.submitted_at >= v_from and s.submitted_at < v_to)
                              - count(*) filter (where s.kind = 'review' and s.band = 'low' and s.submitted_at >= v_from and s.submitted_at < v_to))
                       / nullif(count(*) filter (where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to), 0)) as nps,
                 round(avg(s.manager_score) filter (where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to)::numeric, 1) as mgr,
                 round(avg(s.manager_score) filter (where s.kind = 'quick' and s.submitted_at >= v_prev and s.submitted_at < v_from)::numeric, 1) as mgr_before
            from public.feedback_requests r
            left join public.feedback_responses s on s.request_id = r.id
           where r.manager_id is not null and public.client_seen(r.client_id, 'view')
             and r.created_at >= v_prev and r.created_at < v_to
           group by r.manager_id
        ) p
       where p.requested > 0 or p.answered > 0), '[]'::jsonb));
end $$;

create or replace function public.morning_watch_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_max integer := public.app_setting_must('watch_refresh_day', v_today)::integer;
  v_row public.morning_watch;
  v_items jsonb;
begin
  if v_me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not coalesce(public.morning_watch_on(), false) then return jsonb_build_object('ok', true, 'on', false); end if;
  select * into v_row from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today;
  v_items := case when v_row.id is null then public.morning_watch_detect() else v_row.items end;
  return jsonb_build_object('ok', true, 'on', true, 'day', v_today,
    'state', coalesce(v_row.state, 'none'), 'made_at', v_row.made_at, 'drafted_at', v_row.drafted_at,
    'at', public.app_setting_must('watch_at', v_today),
    'left', greatest(v_max - coalesce(v_row.refreshes, 0), 0),
    'items', (select coalesce(jsonb_agg(i order by n), '[]'::jsonb) from jsonb_array_elements(v_items) with ordinality e(i, n)
               where public.morning_watch_kind_ok(i ->> 'kind')
                 and not exists (select 1 from public.clients c where c.is_test and c.id::text = i ->> 'client_id')));
end $$;

create or replace function public.ops_tasks_nudge(p_at timestamptz default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_at    timestamptz := coalesce(p_at, now());
  v_local timestamp := coalesce(p_at, now()) at time zone public.agency_tz();
  v_today date := (coalesce(p_at, now()) at time zone public.agency_tz())::date;
  v_every integer;
  v_start integer;
  v_from integer;
  v_to integer;
  v_mins integer;
  m record;
  v_title text;
  v_body text;
  v_parts text[];
  v_last timestamptz;
  n integer := 0;
begin
  -- Nothing on a public holiday (RETENTION AND JOBS HELD).
  if public.public_holiday_on(v_today) is not null then return 0; end if;
  v_every := public.app_setting_must('task_remind_hours', v_today)::integer;
  v_start := public.app_setting_must('task_start_days', v_today)::integer;
  -- Within the team's working hours (Settings, Working hours: HHMM), never
  -- typed (SAVED SETTINGS READ, 2026-12-07); the job runs every hour.
  v_from := public.app_setting_must('work_start', v_today)::integer;
  v_to := public.app_setting_must('work_end', v_today)::integer;
  v_mins := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
  if v_every <= 0 or extract(isodow from v_today) > 5
     or v_mins < (v_from / 100) * 60 + v_from % 100 or v_mins >= (v_to / 100) * 60 + v_to % 100 then
    return 0;
  end if;
  for m in
    with floors as (
      select workflow_id, min(position) as at
        from public.ops_workflow_stages
       where stage_group = 'client_review'
       group by workflow_id
    ),
    pfloors as (
      select workflow_id,
             coalesce(min(position) filter (where stage_group = 'client_review'),
                      min(position) filter (where stage_group = 'internal_review')) as at
        from public.ops_workflow_stages
       group by workflow_id
    ),
    mine as (
      select a.team_member_id as member, k.id, a.assigned_at, k.priority_level, (c.vic_at is not null) as vic,
             public.ops_serial(k.task_no) || ' · ' || public.ops_title(k) as label,
             coalesce(c.name, 'Internal') as client,
             s.stage_group, s.position, f.at as review_at, pf.at as prio_at,
             public.ops_priority_by(coalesce(k.priority_at, k.created_at), k.priority_level) as prio_by,
             (k.current_final_due_at at time zone public.agency_tz())::date as due_day,
             (coalesce(k.current_first_draft_due_at, k.current_final_due_at) at time zone public.agency_tz())::date as first_day
        from public.ops_task_assignees a
        join public.ops_tasks k on k.id = a.task_id
        join public.team_members tm on tm.id = a.team_member_id
        join public.ops_workflow_stages s on s.id = k.stage_id
        left join public.clients c on c.id = k.client_id
        left join floors f on f.workflow_id = k.workflow_id
        left join pfloors pf on pf.workflow_id = k.workflow_id
       where a.responsibility = 'owner' and a.ended_at is null
         and tm.active and not coalesce(tm.system, false)
         and k.completed_at is null and k.cancelled_at is null and k.archived_at is null
         and coalesce(s.stage_group, '') <> 'cancelled'
    ),
    sorted as (
      select x.*,
             (x.prio_by is not null and (x.prio_at is null or x.position < x.prio_at
                                         or x.stage_group in ('kiv', 'blocked'))) as prio_runs,
             (x.review_at is null or x.position < x.review_at) as short_of_review
        from mine x
    ),
    sized as (
      select y.*,
             /* When it became overdue: the earlier of its priority's deadline
                and the end of its due day. */
             least(case when y.prio_runs and y.prio_by < v_at then y.prio_by end,
                   case when y.due_day < v_today and y.short_of_review
                        then (y.due_day + 1)::timestamp at time zone public.agency_tz() end) as late_at,
             case
        when (y.due_day < v_today and y.short_of_review) or (y.prio_runs and y.prio_by < v_at) then 1
        when y.prio_runs and y.priority_level = 1 then 2
        when (y.due_day = v_today and y.short_of_review)
          or (y.prio_runs and (y.prio_by at time zone public.agency_tz())::date = v_today) then 3
        when v_start > 0 and y.stage_group in ('intake', 'ready')
          and ((y.first_day is not null and y.first_day <= v_today + v_start)
            or (y.first_day is null and y.assigned_at <= v_at - make_interval(days => v_start))) then 4
      end as bucket
        from sorted y
    )
    select z.member,
           count(*) as total,
           count(*) filter (where z.bucket = 1) as late,
           count(*) filter (where z.bucket = 2) as urgent,
           count(*) filter (where z.bucket = 3) as today,
           count(*) filter (where z.bucket = 4) as idle,
           count(*) filter (where z.vic) as vic,
           max(z.late_at) filter (where z.vic and z.bucket = 1) as vic_late_at,
           (array_agg(z.id order by not z.vic, z.bucket, coalesce(z.due_day, z.first_day), z.label))[1] as first_id,
           (array_agg(z.bucket order by not z.vic, z.bucket, coalesce(z.due_day, z.first_day), z.label))[1] as first_bucket,
           (array_agg(z.client order by not z.vic, z.bucket, coalesce(z.due_day, z.first_day), z.label))[1] as first_client,
           (array_agg(z.prio_by order by not z.vic, z.bucket, coalesce(z.due_day, z.first_day), z.label))[1] as first_by,
           (array_agg(z.label order by not z.vic, z.bucket, coalesce(z.due_day, z.first_day), z.label))[1:3] as labels
      from sized z
     where z.bucket is not null
     group by z.member
     order by z.member
  loop
    /* Within the window nothing is sent, but a VIC client's task that has
       become overdue since this colleague's last reminder is told at once. */
    select max(o.created_at) into v_last from public.ops_notifications o
     where o.team_member_id = m.member and o.kind = 'tasks.nudge';
    if v_last > v_at - make_interval(mins => v_every * 60 - 10)
       and (m.vic_late_at is null or m.vic_late_at <= v_last) then
      continue;
    end if;
    if m.total = 1 then
      v_title := m.labels[1] || case m.first_bucket when 1 then ' is overdue.' when 2 then ' is Urgent.'
                                                  when 3 then ' is due today.' else ' has not started.' end;
      v_body := m.first_client || case when m.first_bucket = 2 and m.first_by is not null then
        ' · deliver by ' || to_char(m.first_by at time zone public.agency_tz(), 'FMHH12:MIam') || ', ' ||
        public.register_day((m.first_by at time zone public.agency_tz())::date) || '.' else '' end;
    else
      v_parts := array_remove(array[
        case when m.vic > 0 then m.vic || ' for VIC clients' end,
        case when m.late > 0 then m.late || ' overdue' end,
        case when m.urgent > 0 then m.urgent || ' Urgent' end,
        case when m.today > 0 then m.today || ' due today' end,
        case when m.idle > 0 then m.idle || ' not started' end], null);
      v_title := m.total || ' tasks need attention: ' || array_to_string(v_parts, ', ') || '.';
      v_body := array_to_string(m.labels, '; ') ||
                case when m.total > 3 then '; and ' || (m.total - 3) || ' more.' else '.' end;
    end if;
    insert into public.ops_notifications (team_member_id, task_id, kind, title, body, created_at, dedupe_key)
    values (m.member, case when m.total = 1 then m.first_id end, 'tasks.nudge', v_title, v_body, v_at,
            'tasks.nudge.' || m.member || '.' || to_char(v_local, 'YYYY-MM-DD-HH24'))
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.ops_tasks_remind(p_today date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, (now() at time zone public.agency_tz())::date);
  m record;
  v_open boolean;
  v_made boolean;
  v_from integer;
  v_mins integer;
  n integer := 0;
begin
  if extract(isodow from v_today) > 5 or public.public_holiday_on(v_today) is not null then return 0; end if;
  -- Sent once a day from the team's working-day start (Settings, Working
  -- hours), never a typed noon; the job runs every hour and the day's key
  -- sends it once (SAVED SETTINGS READ, 2026-12-07).
  if p_today is null then
    v_from := public.app_setting_must('work_start', v_today)::integer;
    v_mins := extract(hour from now() at time zone public.agency_tz())::integer * 60
            + extract(minute from now() at time zone public.agency_tz())::integer;
    if v_mins < (v_from / 100) * 60 + v_from % 100 then return 0; end if;
  end if;
  for m in select t.id from public.team_members t
            where t.active and not coalesce(t.is_admin, false) and coalesce(t.role, '') <> 'admin'
              and public.ops_takes_tasks(t.id)
            order by t.id loop
    v_open := exists (select 1 from public.ops_task_assignees a
                        join public.ops_tasks k on k.id = a.task_id
                       where a.team_member_id = m.id and a.responsibility = 'owner' and a.ended_at is null
                         and k.completed_at is null and k.cancelled_at is null and k.archived_at is null);
    v_made := exists (select 1 from public.ops_tasks k where k.created_by = m.id);
    if v_open and v_made then continue; end if;
    insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
    values (m.id, null, 'tasks.empty',
            case when not v_open then 'No open tasks are assigned to you. Add the tasks you are working on in My Work.'
                 else 'Add the tasks you are working on in My Work.' end,
            null, 'tasks.remind.' || m.id || '.' || v_today)
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.in_work_hours(p_at timestamptz default null)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_working_day((coalesce(p_at, now()) at time zone public.agency_tz())::date)
     and (extract(hour from coalesce(p_at, now()) at time zone public.agency_tz()) * 60
          + extract(minute from coalesce(p_at, now()) at time zone public.agency_tz()))
         between (s.v_from / 100) * 60 + s.v_from % 100 and (s.v_to / 100) * 60 + s.v_to % 100 - 1
    from (select public.app_setting_must('work_start', (coalesce(p_at, now()) at time zone public.agency_tz())::date)::integer as v_from,
                 public.app_setting_must('work_end', (coalesce(p_at, now()) at time zone public.agency_tz())::date)::integer as v_to) s;
$$;

create or replace function public.my_hr_remind(p_today date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today    date := coalesce(p_today, public.health_today());
  v_before   integer := public.perf_setting_must('remind_before_days', coalesce(p_today, public.health_today()))::integer;
  v_again    integer := public.perf_setting_must('remind_again_days', coalesce(p_today, public.health_today()))::integer;
  v_month    date := date_trunc('month', coalesce(p_today, public.health_today()))::date;
  v_hol      boolean := public.public_holiday_on(coalesce(p_today, public.health_today())) is not null;
  v_hdays    integer := public.app_setting_must('health_remind_days', coalesce(p_today, public.health_today()))::integer;
  v_last     date;
  v_after    boolean;
  v_p        jsonb;
  v_start    date;
  v_end      date;
  v_self     boolean;
  v_health   boolean;
  v_title    text;
  m          record;
  n          integer := 0;
begin
  v_last := (v_month - interval '1 month')::date;
  v_after := extract(day from v_today) = 1 or (v_again > 0 and extract(day from v_today) = 1 + v_again);
  if not v_after and v_before <= 0 then return 0; end if;
  for m in select t.id from public.team_members t
            where t.active and not coalesce(t.system, false) order by t.id loop
    v_self := false; v_health := false;
    if v_after and public.perf_reviewed(m.id) then
      v_self := public.perf_self_open(m.id, v_last) is null
                and not exists (select 1 from public.perf_self_ratings s
                                 where s.team_member_id = m.id and s.period = v_last);
    end if;
    /* The check-in's last reminder: the days before its period ends, never
       more than the period has, so a short period is reminded on its first
       day at the latest. */
    if v_before > 0 and not v_hol and public.health_agreed(m.id) then
      v_p := public.health_period(m.id, v_today);
      v_start := (v_p ->> 'start')::date;
      v_end := (v_p ->> 'end')::date;
      v_health := coalesce((v_p ->> 'due')::boolean, false)
                  and v_today = v_end - least(v_before, v_end - v_start)
                  and v_today <> v_start + v_hdays;
    end if;
    if not (v_self or v_health) then continue; end if;
    if v_self and v_health then
      v_title := 'Rate yourself for ' || public.perf_month_word(v_last) || ' and check in on your health by '
                 || public.register_day(v_end) || ' (' || trim(to_char(v_end, 'FMDay')) || ').';
    elsif v_self then
      v_title := 'Rate yourself for ' || public.perf_month_word(v_last) || '.';
    else
      v_title := 'Check in on your health by ' || public.register_day(v_end) || ' (' || trim(to_char(v_end, 'FMDay')) || ').';
    end if;
    insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
    values (m.id, null, case when v_self then 'perf.remind' else 'health.remind' end,
            v_title, null, 'myhr.remind.' || m.id || '.' || v_today)
    on conflict (dedupe_key) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function public.perf_calc(r public.perf_reviews)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  base numeric; raw_ded numeric; ded numeric; fin numeric; l3 boolean; l4 boolean;
  g text; cap integer; rk integer; prev public.perf_reviews; prev_g text; ok boolean;
  complete boolean; path text; ads boolean; bd text; bc text; bm text;
  rank_of constant text := 'ABCDE';
  v_cap numeric;
  v_rpts numeric; v_rcap numeric; v_rn integer; raw_rec numeric; rec numeric;
  v_tg jsonb;
begin
  if r.status = 'final' and r.result is not null then return r.result; end if;
  complete := r.s_output is not null and r.s_accuracy is not null and r.s_delivery is not null
          and r.s_client is not null and r.s_comms is not null and r.s_initiative is not null;
  base := coalesce(r.s_output, 0) + coalesce(r.s_accuracy, 0) + coalesce(r.s_delivery, 0)
        + coalesce(r.s_client, 0) + coalesce(r.s_comms, 0) + coalesce(r.s_initiative, 0);
  /* Each issue's points exactly as the settings give them (two decimals,
     times the VIC multiplier), the month's total rounded once, to the 0.1
     step the scores take, before the cap. */
  select round(coalesce(sum(public.perf_points_at(severity, repeated, late, vic, r.period)), 0), 1),
         coalesce(bool_or(severity = 3), false), coalesce(bool_or(severity = 4), false)
    into raw_ded, l3, l4
    from public.perf_breaches
   where team_member_id = r.team_member_id and period = r.period and voided_at is null;
  v_cap := public.perf_setting('ded_cap', r.period);
  ded := greatest(raw_ded, -v_cap);
  /* Recognitions (2026-11-22): each confirmed one counted in the month adds
     the month's points, held to its limit; a limit of 0 adds none. */
  v_rpts := public.perf_setting_must('rec_points', r.period);
  v_rcap := public.perf_setting_must('rec_cap', r.period);
  select count(*) into v_rn from public.perf_recognitions x
   where x.team_member_id = r.team_member_id and x.period = r.period and x.status = 'confirmed';
  raw_rec := round(v_rn * v_rpts, 1);
  rec := least(raw_rec, v_rcap);
  fin := greatest(0, least(100, base + ded + rec));
  g := public.perf_grade_at(fin, r.period);
  cap := case when l4 then 4 when l3 then 2 else 0 end;
  rk := greatest(position(g in rank_of), cap);
  g := substr(rank_of, rk, 1);

  select * into prev from public.perf_reviews
   where team_member_id = r.team_member_id and period = (r.period - interval '1 month')::date
     and status <> 'draft';
  if prev.id is not null then
    prev_g := (public.perf_calc(prev)) ->> 'grade';
  end if;
  ok := (g in ('A', 'B') or (g = 'C' and prev_g is distinct from 'C')) and not l3 and not l4;
  path := case when g = 'E' or l3 or l4 then 'accountability' when g = 'D' then 'development' end;

  ads := coalesce((select runs_ads from public.perf_people where team_member_id = r.team_member_id), false);
  /* The rates' targets are the month's Performance settings (2026-12-07,
     QR's E4): budget pacing is a variance, lower is better, amber within
     twice its target. */
  v_tg := jsonb_build_object('posting', public.perf_setting('target_posting', r.period),
                             'timeline', public.perf_setting('target_timeline', r.period),
                             'satisfaction', public.perf_setting('target_satisfaction', r.period),
                             'pacing', public.perf_setting('target_pacing', r.period),
                             'sla', public.perf_setting('target_sla', r.period));
  bd := (select b from unnest(array[public.perf_band(r.r_posting, (v_tg ->> 'posting')::numeric),
                                    public.perf_band(r.r_timeline, (v_tg ->> 'timeline')::numeric)]) b
          where b is not null order by position(b in 'green amber red') desc limit 1);
  bc := (select b from unnest(array[public.perf_band(r.r_satisfaction, (v_tg ->> 'satisfaction')::numeric),
                                    case when ads and r.r_pacing is not null then
                                      case when r.r_pacing <= (v_tg ->> 'pacing')::numeric then 'green'
                                           when r.r_pacing <= (v_tg ->> 'pacing')::numeric * 2 then 'amber' else 'red' end end]) b
          where b is not null order by position(b in 'green amber red') desc limit 1);
  bm := public.perf_band(r.r_sla, (v_tg ->> 'sla')::numeric);

  return jsonb_build_object(
    'complete', complete, 'base', base, 'deduction', ded, 'deduction_raw', raw_ded,
    'recognition', rec, 'recognition_raw', raw_rec, 'recognitions', v_rn,
    'rec_points', v_rpts, 'rec_cap', v_rcap,
    'final', fin, 'cap', v_cap,
    'points', jsonb_build_object('1', public.perf_setting('ded_l1', r.period), '2', public.perf_setting('ded_l2', r.period),
                                 '3', public.perf_setting('ded_l3', r.period), '4', public.perf_setting('ded_l4', r.period),
                                 'repeat', public.perf_setting('ded_repeat', r.period), 'late', public.perf_setting('ded_late', r.period),
                                 'vic', public.perf_setting('ded_vic', r.period)),
    'raw_grade', public.perf_grade_at(fin, r.period), 'grade', g,
    'bands', jsonb_build_object('A', public.perf_setting('grade_a', r.period), 'B', public.perf_setting('grade_b', r.period),
                                'C', public.perf_setting('grade_c', r.period), 'D', public.perf_setting('grade_d', r.period)),
    'targets', v_tg,
    'grade_word', public.perf_grade_word(g),
    'capped', case when rk > position(public.perf_grade_at(fin, r.period) in rank_of) then (case when l4 then 'D' else 'B' end) end,
    'l3', l3, 'l4', l4, 'review', l4,
    'eligible', ok, 'previous_grade', prev_g,
    'path', path,
    'suggested', jsonb_build_object(
      'delivery', case bd when 'green' then 15 when 'amber' then 12 when 'red' then 7.5 end,
      'delivery_band', bd,
      'client', case bc when 'green' then 20 when 'amber' then 16 when 'red' then 10 end,
      'client_band', bc,
      'comms', case bm when 'green' then 15 when 'amber' then 12 when 'red' then 7.5 end,
      'comms_band', bm));
end $$;

create or replace function public.quotation_make(p_client uuid, p_sel jsonb, p_idem text, p_source text,
                                                 p_by text, p_contact jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_c public.clients;
  v_on date := case when p_source = 'console' and jsonb_typeof(p_sel) = 'object' then public.doc_day_of(p_sel->>'date') end;
  v_card jsonb;
  v_p jsonb;
  v_q public.quotations;
  v_now timestamptz := now();
  v_days int;
  v_fx numeric;
  v_x jsonb;
  v_b jsonb;
  v_sel jsonb := case when jsonb_typeof(p_sel) is distinct from 'object' then p_sel
                      when p_source = 'console' then p_sel - 'client' - 'date'
                      else p_sel - 'edits' - 'client' - 'date' end;
begin
  if p_idem is not null then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if v_q.id is not null then return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true); end if;
  end if;
  /* The quotation's own date (2026-11-12, the user: a document may be
     backdated): its reference's month, its validity, and the SST and terms
     in force; a team's alone, today where none is chosen. */
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  -- the Rate Card chosen in Build quote, else the one live on the date (2026-11-15)
  v_card := public.quote_card(v_on, case when p_source = 'console' then nullif(btrim(coalesce(p_sel->>'card', '')), '') end);
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, p_source = 'console'), v_fx);
  if v_p ? 'error' then return v_p; end if;
  /* The advertising budget and the payment terms (2026-11-12): a team's
     own; a website quotation takes none and NET 7. */
  v_x := public.quote_extras(case when p_source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if p_source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  /* A quotation holds at least one priced line (2026-10-29): a selection of
     items quoted on request alone (a KOL campaign, a custom creator list)
     made a quotation with no line and no figure. */
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_days := coalesce((v_x->>'valid_days')::int, public.app_setting_must('quote_valid_days', (v_now at time zone public.agency_tz())::date))::int;
  begin
  insert into public.quotations (ref, client_id, brand, version, version_id, selection, lines, totals, source,
                                 issued_at, valid_until, made_by, contact, idem, access_key, request_ref)
  values (case when p_source = 'website' then public.quote_request_ref(v_now) else public.quote_draft_ref(v_now) end, v_c.id, v_c.name, v_card->>'version', (v_card->>'id')::uuid, v_sel,
          v_p->'lines', v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x, p_source,
          v_now, (v_now at time zone public.agency_tz())::date + v_days, p_by, p_contact, p_idem,
          case when p_source = 'website' then public.new_link_key() end, null)
  returning * into v_q;
  -- A website request keeps the number its sender was given, after its
  -- reference is issued at Send quotation (QUOTATIONS CONFIRMED, 2026-11-26).
  if p_source = 'website' then update public.quotations set request_ref = ref where id = v_q.id returning * into v_q; end if;
  -- Two presses at once with one key: the second answers the first's.
  exception when unique_violation then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if p_idem is null or v_q.id is null then raise; end if;
    return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true);
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(p_by, 'Website'), 'client.quotation', v_c.name,
          v_q.ref || case when p_source = 'website' then ' requested · ' else ' drafted · ' end || coalesce('Monthly incl. SST ' || case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end ||
            to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00'), 'one-time') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'key', v_q.access_key);
end $$;

create or replace function public.supplier_email_prepare(p_supplier uuid, p_purpose text, p_document uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  d     public.documents;
  f     public.supplier_forms;
  t     public.supplier_email_templates;
  v     jsonb;
  hours numeric;
  r     public.supplier_emails;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into s from public.suppliers x where x.id = p_supplier;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into t from public.supplier_email_templates x where x.purpose = p_purpose;
  if t.purpose is null then return jsonb_build_object('error', 'bad-purpose'); end if;
  if coalesce(s.email, '') = '' then return jsonb_build_object('error', 'no-email'); end if;
  if p_purpose = 'approved' and s.status <> 'active' then return jsonb_build_object('error', 'not-active'); end if;
  -- A details request goes with the supplier's open form alone, while the
  -- supplier waits to be approved (SUPPLIER DETAILS REQUEST, 2026-11-29).
  if p_purpose = 'request' then
    if s.status <> 'pending' then return jsonb_build_object('error', 'not-pending'); end if;
    select * into f from public.supplier_forms x
     where x.supplier_id = s.id and x.purpose = 'details' and x.voided_at is null and x.submitted_at is null
       and x.expires_at > now()
     order by x.created_at desc limit 1;
    if f.id is null then return jsonb_build_object('error', 'no-form'); end if;
  end if;
  if p_purpose = 'document' then
    select * into d from public.documents x where x.id = p_document and x.supplier_id = s.id;
    if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'bad-document'); end if;
  end if;
  v := jsonb_build_object(
    'supplier name', coalesce(s.name, s.code), 'supplier id', s.code,
    'contact name', coalesce(s.contact_name, ''), 'designation', coalesce(s.designation, ''),
    'payment term', coalesce(s.payment_term, ''),
    'currency', case s.currency when 'SGD' then 'SGD' else public.agency('currency') end,
    'document title', coalesce(d.kind, ''), 'document reference', coalesce(d.serial, ''),
    'document date', case when d.issued_at is null then ''
      else to_char(d.issued_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'reply by', case when f.id is null then ''
      else to_char(f.expires_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'sender name', coalesce(me.name, ''));
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 then
    select * into r from public.supplier_emails x
     where x.supplier_id = s.id and x.purpose = p_purpose and x.document_id is not distinct from d.id
       and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
  end if;
  return jsonb_build_object('ok', true,
    'to', jsonb_build_object('name', coalesce(s.contact_name, coalesce(s.name, s.code)), 'email', s.email),
    'cc', nullif(coalesce(s.finance_email, ''), s.email),
    'values', v,
    'subject', public.supplier_email_fill(t.subject, v),
    'body', public.supplier_email_fill(t.body, v),
    'key', f.access_key,
    'document', case when d.id is null then null else jsonb_build_object('id', d.id, 'serial', d.serial, 'kind', d.kind) end,
    'recent', case when r.id is null then null else jsonb_build_object('at', r.created_at, 'to', r.to_email,
      'by', (select m.name from public.team_members m where m.id = r.sent_by)) end);
end $$;

create or replace function public.asset_report_decide(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  c jsonb;
  a public.assets;
  v_days int := public.app_setting_must('asset_dispute_days', null)::int;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if public.app_setting_must('asset_decide_two', null) = 1 and r.rec_at is null then
    return jsonb_build_object('error', 'not-recommended');
  end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set outcome = c->>'outcome', cause = c->>'cause', cost = (c->>'cost')::numeric, pct = (c->>'pct')::numeric,
         amount = (c->>'amount')::numeric, how = c->>'how', months = (c->>'months')::int, note = c->>'note',
         decided_by = me.name, decided_by_id = me.id, decided_at = now(), window_days = v_days, updated_at = now()
   where id = r.id returning * into r;
  select * into a from public.assets x where x.id = r.asset_id;
  if r.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.decided', 'Decision: ' || a.name,
            case when r.amount > 0 then 'You pay ' || public.agency('currency_sign') || ' ' || to_char(r.amount, 'FM999,999,990.00') || '. Accept or dispute by ' ||
                   public.register_day(v_today + v_days) || '.'
                 else public.asset_decision_word(c) || '.' end,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.decided:' || r.id::text || ':' || extract(epoch from r.decided_at)::bigint::text)
    on conflict (dedupe_key) do nothing;
  end if;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.recommended:' || r.id::text || '%' or dedupe_key like 'asset.reported:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.decided', r.ref, public.asset_decision_word(c) ||
          case when r.rec_at is null then '' when (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months) then ', as HR recommended' else ', changed from HR''s recommendation' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quotation_edit(p_id uuid, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_q public.quotations;
  v_c public.clients;
  v_on date := public.doc_day_of(p_sel->>'date');
  v_card jsonb;
  v_ref text;
  v_was_ref text;
  v_p jsonb;
  v_fx numeric;
  v_now timestamptz := now();
  v_days int;
  v_v jsonb;
  v_sel jsonb;
  v_was numeric;
  v_is numeric;
  v_cur text;
  v_n int;
  v_doc text;
  v_x jsonb;
  v_b jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-request'); end if;
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  v_card := public.quote_card(v_on, nullif(btrim(coalesce(p_sel->>'card', '')), ''));
  select * into v_q from public.quotations where id = p_id for update;
  if v_q.id is null or not public.client_scope_ok('client', v_q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if v_q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  if v_q.signed_at is not null or v_q.reviewed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if v_q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = v_q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if v_q.sent_out_at is not null or v_q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  -- A quotation a letter or service lines came from keeps its figures
  -- (2026-11-07), as its removal is refused then: Edit makes its revision.
  select count(*) into v_n from public.client_services s where s.quotation_id = v_q.id;
  if v_n > 0 then return jsonb_build_object('error', 'lines', 'count', v_n); end if;
  select d.number into v_doc from public.client_documents d
   where d.lines @> jsonb_build_array(jsonb_build_object('quotation_id', v_q.id::text))
   order by d.created_at limit 1;
  if v_doc is not null then return jsonb_build_object('error', 'letter', 'number', v_doc); end if;
  select * into v_c from public.clients where id = v_q.client_id;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  -- As the team builds it: a colleague is saving, so their edits, names,
  -- descriptions and its one brand are kept on a website request too
  -- (COLLEAGUE'S SAVE ON A WEBSITE REQUEST, 2026-11-27); the public page
  -- itself never adjusts nor sends brands (quotation_make).
  v_sel := p_sel - 'client' - 'date';
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, true), v_fx);
  if v_p ? 'error' then return v_p; end if;
  v_x := public.quote_extras(case when v_q.source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if v_q.source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_was := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  -- Valid for its own days (Build quote's Valid for), website requests
  -- too, else the Business setting (QUOTATION VALID FOR ITS OWN DAYS).
  v_v := public.quote_extras(jsonb_build_object('valid', v_sel->'valid'));
  if v_v ? 'error' then return v_v; end if;
  v_days := coalesce((v_v->>'valid_days')::int, public.app_setting_must('quote_valid_days', (v_now at time zone public.agency_tz())::date))::int;
  /* A team's quotation dated into another month takes that month's
     reference (it has not been sent); the one it held is kept, never
     issued again. */
  v_ref := v_q.ref; v_was_ref := v_q.ref;
  if v_q.source = 'console' and v_q.ref !~ ('^[A-Z]{1,6}/[A-Z]{1,6}' || to_char(v_on, 'YYMM') || '-') then
    -- A draft moved to another month takes that month's draft reference and
    -- spends no number (QUOTATIONS CONFIRMED, 2026-11-26).
    if v_q.confirmed_at is null then
      v_ref := public.quote_draft_ref(v_now);
    else
      v_ref := public.quote_ref(v_q.brand, v_now);
      insert into public.quotation_refs_kept (ref) values (v_q.ref) on conflict do nothing;
    end if;
  end if;
  update public.quotations
     set ref = v_ref, version = v_card->>'version', version_id = (v_card->>'id')::uuid, selection = v_sel,
         lines = v_p->'lines', totals = v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x,
         -- A team's quotation is dated when it is made ready; a website one
         -- keeps the day it was asked for (its validity runs from its send).
         issued_at = case when v_q.source = 'console' then v_now else issued_at end,
         -- A website quotation already sent runs from the day it was sent.
         valid_until = case when v_q.source <> 'console' and v_q.released_at is not null
                            then (v_q.released_at at time zone public.agency_tz())::date + v_days
                            else (v_now at time zone public.agency_tz())::date + v_days end
   where id = v_q.id
  returning * into v_q;
  v_is := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  v_cur := case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_c.name,
          case when v_ref <> v_was_ref then v_was_ref || ' → ' else '' end || v_q.ref || ' edited · ' ||
          coalesce(v_cur || to_char(v_was, 'FM999,999,990.00'), 'not set') || ' → ' ||
          coalesce(v_cur || to_char(v_is, 'FM999,999,990.00'), 'not set') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref);
end $$;

create or replace function public.hiring_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_role text := public.hiring_role(p_id);
  v_hr boolean := public.hiring_hr();
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'role', v_role, 'hr', v_role = 'admin' and v_hr,
    'candidate', public.hiring_row(c, v_role) || jsonb_strip_nulls(jsonb_build_object(
      'email', case when v_role in ('admin', 'owner') then c.email end,
      'phone', case when v_role in ('admin', 'owner') then c.phone end, 'cv_url', c.cv_url, 'cv_path', c.cv_path, 'cv_name', c.cv_name,
      'note', case when v_role in ('admin', 'owner') then c.note end, 'updated_at', c.updated_at,
      'link_key', case when v_role = 'admin' then c.link_key end,
      'link_ends', case when v_role = 'admin' then c.last_step_at + make_interval(days => v_days) end)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', p.role,
                          'designation', t.designation) order by (p.role <> 'owner'), t.name)
                          from public.hiring_people p join public.team_members t on t.id = p.team_member_id
                         where p.candidate_id = c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('actor', e.actor, 'action', e.action, 'detail', e.detail,
                          'created_at', e.created_at, 'mail_kind', e.mail_kind)) order by e.created_at desc)
                          from (select * from public.hiring_events e where e.candidate_id = c.id
                                   /* The history: HR whole; Hiring at Edit without the
                                      documents and the hire; the Owner without the link
                                      too; an Interviewer none (2026-11-29, 2026-12-07). */
                                   and ((v_role = 'admin' and v_hr) or (v_role in ('admin', 'owner')
                                     and e.action not in ('candidate.document', 'candidate.hired')
                                     and (v_role = 'admin' or e.action <> 'candidate.link')
                                     and e.mail_kind is distinct from 'hiring_expired'
                                     and not (e.action = 'candidate.email'
                                              and e.detail ~ '^(Employment (Offer|Contract)|Confirmation of|Expiry notice)')))
                                 order by e.created_at desc limit 100) e), '[]'::jsonb));
end $$;

create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'feedback_reuse_minutes', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days',
    'voice_wrap_s', 'voice_close_s',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'leave_notice_days',
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default', 'asset_loan_days',
    'asset_pay_wear', 'asset_pay_accident', 'asset_pay_negligence', 'asset_pay_loss', 'asset_decide_two', 'asset_dispute_days',
    'asset_deduct_months', 'asset_deduct_max', 'asset_check_month', 'asset_check_days',
    'cash_recurring_months', 'cash_risk_days', 'cash_risk_late_pct', 'cash_risk_top'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'feedback_reuse_minutes' and (v_v < 0 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'voice_remind_days' and (v_v < 1 or v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wrap_s' and (v_v < 15 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_close_s' and (v_v < 5 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_at' and (v_v < 600 or v_v > 1100 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 30)))
       or (v_k = 'team_mail_urgent_hours' and (v_v < 1 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_default' and v_v not in (0, 1, 2))
       or (v_k = 'asset_loan_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k like 'asset\_pay\_%' and (v_v < 0 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'asset_dispute_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_max' and (v_v < 0 or v_v > 10000))
       or (v_k = 'asset_check_month' and (v_v < 0 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'asset_check_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'leave_notice_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_recurring_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_days' and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_late_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_top' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  /* A voice call closes after it wraps up: Close at fewer seconds left than
     Wrap up at, as the two stand on the From day. */
  if (p_values ? 'voice_wrap_s' or p_values ? 'voice_close_s')
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting_must('voice_close_s', p_from))
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting_must('voice_wrap_s', p_from)) then
    return jsonb_build_object('error', 'bad-value', 'key', case when p_values ? 'voice_close_s' then 'voice_close_s' else 'voice_wrap_s' end);
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then 'SST' when 'term_1_3' then 'Under 3 months' when 'term_4_5' then '3-month commitment'
        when 'term_6_11' then '6-month commitment' when 'term_12_23' then '12-month commitment' when 'term_18_23' then '18-month commitment' when 'term_24' then '24-month commitment'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'feedback_reuse_minutes' then 'Same feedback request by email within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in ' || public.agency('currency') when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Time to complete voice screening'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'voice_wrap_s' then 'Call wrap-up starts at' when 'voice_close_s' then 'Call ends at'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        when 'team_mail_on' then 'Team email reminders' when 'team_mail_at' then 'Team email reminders time'
        when 'team_mail_urgent_hours' then 'Urgent team email after' when 'team_mail_default' then 'Team email reminders default'
        when 'asset_loan_days' then 'Loans overdue after'
        when 'asset_pay_wear' then 'Colleague pays for fair wear' when 'asset_pay_accident' then 'Colleague pays for an accident'
        when 'asset_pay_negligence' then 'Colleague pays for negligence' when 'asset_pay_loss' then 'Colleague pays for a loss'
        when 'asset_decide_two' then 'HR recommends before an admin decides' when 'asset_dispute_days' then 'Dispute window'
        when 'asset_deduct_months' then 'Salary deduction, maximum months' when 'asset_deduct_max' then 'Salary deduction, maximum per month'
        when 'asset_check_month' then 'Yearly check month' when 'asset_check_days' then 'Yearly check, days to answer'
        when 'leave_notice_days' then 'Leave notice'
        when 'cash_recurring_months' then 'Cash flow: recurring after' when 'cash_risk_days' then 'Cash flow: high risk from average days late'
        when 'cash_risk_late_pct' then 'Cash flow: high risk from share paid late' when 'cash_risk_top' then 'Cash flow: high-risk payers highlighted'
        else 'Report due' end;
      v_pre := case when v_k in ('fx_sgd', 'asset_deduct_max') then public.agency('currency_sign') || ' ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then public.agency('currency_sign') || ' ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days', 'asset_loan_days', 'asset_dispute_days', 'asset_check_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('voice_wrap_s', 'voice_close_s') then ' seconds left'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k = 'asset_deduct_months' then ' months'
        when v_k = 'cash_recurring_months' then ' months in a row'
        when v_k = 'cash_risk_days' then ' days'
        when v_k = 'cash_risk_top' then ' payers'
        when v_k = 'asset_check_month' then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_default' then case when v_v = 1 then 'On' when v_v = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at', 'team_mail_at', 'team_mail_default') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;

create or replace function public.payments_cash_flow(p_currency text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date;
  v_y1 date;
  v_m0 date;
  v_m1 date;
  v_wk0 date;
  v_end date;
  v_scope jsonb;
  v_all boolean;
  v_cur text;
  v_curs jsonb;
  v_docs jsonb;
  v_how jsonb;
  v_weeks jsonb;
  v_later jsonb;
  v_months jsonb;
  v_cats jsonb;
  v_late jsonb;
  v_tot jsonb;
  v_age jsonb;
  v_age_prev jsonb;
  v_age_by jsonb;
  v_dso jsonb;
  v_past jsonb;
  v_med numeric;
  v_read timestamptz;
  v_in jsonb;
  v_out jsonb;
  v_exp jsonb;
  v_rec integer := greatest(1, public.app_setting_must('cash_recurring_months', null))::integer;
  v_rdays numeric := public.app_setting_must('cash_risk_days', null);
  v_rpct numeric := public.app_setting_must('cash_risk_late_pct', null);
begin
  if me.id is null or not public.allowed('clients.billing', 'manage') or not public.analytics_on() then
    return jsonb_build_object('error', 'denied');
  end if;
  v_scope := public.invoice_scope();
  if v_scope ? 'error' then return jsonb_build_object('error', v_scope ->> 'error'); end if;
  v_all := coalesce((v_scope ->> 'all')::boolean, false);
  v_from := (v_today - interval '24 months')::date;
  v_y1 := (v_today - interval '12 months')::date;
  v_m0 := (date_trunc('month', v_today) - interval '11 months')::date;
  v_m1 := date_trunc('month', v_today)::date;
  v_wk0 := v_today - (extract(isodow from v_today)::integer - 1);
  v_end := v_wk0 + 91;

  /* Every invoice of the caller's clients, read once. A payer is its client,
     else its Bukku contact. */
  select coalesce(jsonb_agg(jsonb_build_object('doc', x.doc_id, 'payer', coalesce(x.client_id::text, 'c' || x.contact_id),
           'client', x.client_id, 'name', coalesce(x.client_name, x.payer), 'slug', x.slug, 'doc_date', x.doc_date, 'due', x.due,
           'amount', x.amount, 'balance', x.balance, 'paid_on', x.paid_on, 'currency', x.currency,
           'overdue', x.overdue, 'overdue_from', x.overdue_from, 'terms', x.terms)), '[]'::jsonb)
    into v_docs
    from public.payment_docs(v_scope, v_from) x;

  /* Every document of ours (an open bill a row an instalment). */
  select coalesce(jsonb_agg(jsonb_build_object('src', b.source, 'key', b.source || ':' || coalesce(b.contact_id::text, b.category, ''),
           'due', coalesce((t ->> 'due')::date, b.due), 'doc_date', b.doc_date,
           'amt', coalesce((t ->> 'open')::numeric, 0), 'late', coalesce((t ->> 'due')::date < v_today, false),
           'currency', b.currency, 'paid_on', b.paid_on, 'amount', b.amount, 'category', b.category, 'balance', b.balance)), '[]'::jsonb)
    into v_out
    from public.payments_book(v_today) b
    left join lateral jsonb_array_elements(case when b.balance > 0 then b.terms else '[]'::jsonb end) t on true
   where b.source <> 'client' and (b.balance > 0 or coalesce(b.paid_on, b.doc_date) >= least(v_m0, v_today - 120))
     and (v_all or (b.source in ('creator', 'supplier') and b.client_id is not null and public.client_seen(b.client_id, 'view')));

  select coalesce(jsonb_agg(c.currency order by c.currency <> public.agency('currency'), c.currency), '[]'::jsonb) into v_curs
    from (select d ->> 'currency' as currency from jsonb_array_elements(v_docs) d
          union select o ->> 'currency' from jsonb_array_elements(v_out) o) c
   where c.currency is not null;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? public.agency('currency') or jsonb_array_length(v_curs) = 0 then public.agency('currency')
                else v_curs ->> 0 end;

  /* How each payer pays, over the invoices paid in full in 12 months: days
     past the due date (early counts none), days from invoice to paid, and
     how many were paid late. */
  select coalesce(jsonb_object_agg(h.payer, jsonb_build_object('late', h.late, 'days', h.days, 'paid', h.paid, 'paid_late', h.paid_late, 'term', h.term)), '{}'::jsonb)
    into v_how
    from (select d.payer, round(avg(greatest(0, d.paid_on - d.due)), 1) as late, round(avg(greatest(0, d.paid_on - d.doc_date)), 1) as days,
                 count(*) as paid, count(*) filter (where d.paid_on > d.due) as paid_late, round(avg(d.due - d.doc_date)) as term
            from jsonb_to_recordset(v_docs) as d(payer text, doc_date date, due date, amount numeric, balance numeric, paid_on date, currency text)
           where d.currency = v_cur and d.balance <= 0 and d.paid_on > v_y1
           group by d.payer) h;

  /* Expected in: each open instalment on its due date moved by its payer's
     own average days late (an overdue one not yet expected lands this
     week), and the invoices a payer billed every month of the last
     `cash_recurring_months` full months, expected again on its usual day at
     its usual amount (the median month), from this month where not yet
     billed, collected after its usual days to pay. */
  select coalesce(jsonb_agg(jsonb_build_object('at', greatest(v_wk0, (t ->> 'due')::date + coalesce(round((v_how -> d.payer ->> 'late')::numeric)::integer, 0)),
           'amt', (t ->> 'open')::numeric, 'late', (t ->> 'due')::date < v_today, 'kind', 'due')), '[]'::jsonb)
    into v_in
    from jsonb_to_recordset(v_docs) as d(payer text, balance numeric, currency text, terms jsonb)
    cross join lateral jsonb_array_elements(d.terms) t
   where d.balance > 0 and d.currency = v_cur and (t ->> 'open')::numeric > 0;

  with d as (
    select * from jsonb_to_recordset(v_docs) as d(payer text, doc_date date, amount numeric, currency text) where d.currency = v_cur
  ), mon as (
    select d.payer, date_trunc('month', d.doc_date)::date as m, sum(d.amount) as amt, min(extract(day from d.doc_date)) as day
      from d where d.doc_date >= (v_m1 - make_interval(months => v_rec))::date and d.doc_date < v_m1
     group by 1, 2
  ), rec as (
    select mon.payer, percentile_cont(0.5) within group (order by mon.amt) as amt,
           percentile_cont(0.5) within group (order by mon.day)::integer as day
      from mon group by mon.payer having count(*) >= v_rec
  ), ahead as (
    select rec.payer, rec.amt,
           greatest(v_today, least((g.m + (rec.day - 1))::date, (g.m + interval '1 month' - interval '1 day')::date)) as billed
      from rec
     cross join lateral (select (v_m1 + make_interval(months => k))::date as m from generate_series(0, 4) k) g
     where not (g.m = v_m1 and exists (select 1 from d where d.payer = rec.payer and d.doc_date >= v_m1))
  )
  select v_in || coalesce(jsonb_agg(jsonb_build_object('at', a.billed + coalesce(round((v_how -> a.payer ->> 'days')::numeric)::integer,
                      round((v_how -> a.payer ->> 'term')::numeric)::integer, 0), 'amt', round(a.amt::numeric, 2), 'late', false, 'kind', 'expected')), '[]'::jsonb)
    into v_in
    from ahead a;

  /* Expected out: each open bill on its due date, every creator booking
     posted with its fee and no bill yet on its Pay by, and the bills and
     expenses a vendor (or an expense account) took every month of the last
     `cash_recurring_months`, again on its usual day after its usual days
     to pay. Payroll never enters the portal. */
  with o as (
    select * from jsonb_to_recordset(v_out) as o(src text, key text, doc_date date, paid_on date, amount numeric, currency text)
     where o.currency = v_cur
  ), mon as (
    select o.src, o.key, date_trunc('month', o.doc_date)::date as m, sum(o.amount) as amt, min(extract(day from o.doc_date)) as day
      from o where o.doc_date >= (v_m1 - make_interval(months => v_rec))::date and o.doc_date < v_m1
     group by 1, 2, 3
  ), lag as (
    select o.key, round(avg(greatest(0, o.paid_on - o.doc_date)))::integer as days from o where o.paid_on is not null group by o.key
  ), rec as (
    select mon.src, mon.key, percentile_cont(0.5) within group (order by mon.amt) as amt,
           percentile_cont(0.5) within group (order by mon.day)::integer as day
      from mon group by mon.src, mon.key having count(*) >= v_rec
  )
  select coalesce(jsonb_agg(jsonb_build_object('src', r.src, 'at',
           greatest(v_today, least((g.m + (r.day - 1))::date, (g.m + interval '1 month' - interval '1 day')::date)) + coalesce(l.days, 0),
           'amt', round(r.amt::numeric, 2))), '[]'::jsonb)
    into v_exp
    from rec r
    left join lag l on l.key = r.key
   cross join lateral (select (v_m1 + make_interval(months => k))::date as m from generate_series(0, 4) k) g
   where v_all and not (g.m = v_m1 and exists (select 1 from o where o.key = r.key and o.doc_date >= v_m1));
  select v_exp || coalesce(jsonb_agg(jsonb_build_object('src', 'creator', 'at', greatest(v_wk0, coalesce(op.pay_by, op.posted_on)),
           'amt', f.amount, 'booked', true)), '[]'::jsonb)
    into v_exp
    from public.campaign_options op
    join public.campaigns m on m.id = op.campaign_id
    join public.creator_fees f on f.option_id = op.id
   where op.state in ('posted', 'completed') and op.posted_on is not null and f.currency = v_cur and f.amount > 0
     and not exists (select 1 from public.creator_bills y where y.option_id = op.id and not y.gone)
     and (v_all or public.client_seen(m.client_id, 'view'));

  with wk as (
    select g as n, v_wk0 + g * 7 as start from generate_series(0, 12) g
  ), i as (
    select at, amt, late, kind from jsonb_to_recordset(v_in) as ci(at date, amt numeric, late boolean, kind text)
  ), o as (
    select case when late then v_wk0 else due end as at, amt, late, src, 'due' as kind
      from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text) where currency = v_cur and amt > 0
    union all
    select greatest(v_wk0, at), amt, false, src, case when booked then 'booked' else 'expected' end
      from jsonb_to_recordset(v_exp) as ce(src text, at date, amt numeric, booked boolean)
  ), w as (
    select wk.n, wk.start,
           coalesce((select sum(i.amt) from i where i.at >= wk.start and i.at < wk.start + 7), 0) as cin,
           coalesce((select sum(i.amt) from i where i.kind = 'expected' and i.at >= wk.start and i.at < wk.start + 7), 0) as cin_x,
           coalesce((select sum(i.amt) from i where i.late and i.at >= wk.start and i.at < wk.start + 7), 0) as cin_late,
           coalesce((select sum(o.amt) from o where o.at >= wk.start and o.at < wk.start + 7), 0) as cout,
           coalesce((select sum(o.amt) from o where o.kind = 'expected' and o.at >= wk.start and o.at < wk.start + 7), 0) as cout_x,
           coalesce((select sum(o.amt) from o where o.late and o.at >= wk.start and o.at < wk.start + 7), 0) as cout_late,
           coalesce((select sum(o.amt) from o where o.src = 'supplier' and o.at >= wk.start and o.at < wk.start + 7), 0) as sup,
           coalesce((select sum(o.amt) from o where o.src = 'creator' and o.at >= wk.start and o.at < wk.start + 7), 0) as cre,
           coalesce((select sum(o.amt) from o where o.src = 'other' and o.at >= wk.start and o.at < wk.start + 7), 0) as oth,
           coalesce((select sum(o.amt) from o where o.src = 'expense' and o.at >= wk.start and o.at < wk.start + 7), 0) as xp
      from wk
  ), wc as (
    select w.*, sum(w.cin - w.cout) over (order by w.n) as closing from w
  )
  select jsonb_agg(jsonb_build_object('start', w.start, 'in', w.cin, 'in_expected', w.cin_x, 'in_overdue', w.cin_late,
           'out', w.cout, 'out_expected', w.cout_x, 'out_overdue', w.cout_late,
           'suppliers', w.sup, 'creators', w.cre, 'other', w.oth, 'expenses', w.xp,
           'closing', w.closing) order by w.n),
         jsonb_build_object(
           'in', coalesce((select sum(i.amt) from i where i.at >= v_end and i.kind = 'due'), 0),
           'out', coalesce((select sum(o.amt) from o where o.at >= v_end and o.kind <> 'expected'), 0))
    into v_weeks, v_later
    from wc w;

  /* What stands open today, the Dashboard's tiles and the tab's head. */
  select jsonb_build_object(
      'receivable', coalesce((select sum((t ->> 'open')::numeric) from jsonb_to_recordset(v_docs) as d(balance numeric, currency text, terms jsonb)
                                cross join lateral jsonb_array_elements(d.terms) t where d.balance > 0 and d.currency = v_cur), 0),
      'receivable_overdue', coalesce((select sum(d.overdue) from jsonb_to_recordset(v_docs) as d(balance numeric, currency text, overdue numeric)
                                       where d.balance > 0 and d.currency = v_cur), 0),
      'payable', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(amt numeric, currency text) where currency = v_cur), 0),
      'payable_overdue', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(amt numeric, late boolean, currency text) where currency = v_cur and late), 0),
      'suppliers', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'supplier'), 0),
      'creators', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'creator'), 0),
      'other', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'other'), 0))
    into v_tot;

  /* The last 13 weeks as paid, the reference for the 13 ahead. */
  select jsonb_build_object(
      'in', coalesce((select sum(d.amount) from jsonb_to_recordset(v_docs) as d(amount numeric, balance numeric, paid_on date, currency text)
                       where d.currency = v_cur and d.balance <= 0 and d.paid_on >= v_wk0 - 91 and d.paid_on < v_wk0), 0),
      'out', coalesce((select sum(o.amount) from jsonb_to_recordset(v_out) as o(amount numeric, balance numeric, paid_on date, currency text)
                        where o.currency = v_cur and coalesce(o.balance, 0) <= 0 and o.paid_on >= v_wk0 - 91 and o.paid_on < v_wk0), 0))
    into v_past;

  /* Receivables by age, by how far each open instalment is past its date:
     today, and as they stood 30 days ago (an invoice since paid at its
     whole amount, one still open at its balance). */
  with t as (
    select d.doc, d.payer, d.client, d.name, d.slug, (x ->> 'due')::date as due, (x ->> 'open')::numeric as amt
      from jsonb_to_recordset(v_docs) as d(doc bigint, payer text, client uuid, name text, slug text, balance numeric, currency text, terms jsonb)
     cross join lateral jsonb_array_elements(d.terms) x
     where d.balance > 0 and d.currency = v_cur and (x ->> 'open')::numeric > 0
  ), b as (
    select t.*, case when v_today - t.due <= 0 then 0 when v_today - t.due <= 30 then 1 when v_today - t.due <= 60 then 2
                     when v_today - t.due <= 90 then 3 else 4 end as k from t
  )
  select (select jsonb_agg(jsonb_build_object('amount', coalesce((select sum(b.amt) from b where b.k = g), 0),
                   'count', (select count(distinct b.doc) from b where b.k = g)) order by g) from generate_series(0, 4) g),
         coalesce((select jsonb_agg(c.j order by c.o desc, c.total desc) from (
           select jsonb_build_object('client', min(b.client::text), 'name', min(b.name), 'slug', min(b.slug), 'total', sum(b.amt),
                    'count', count(distinct b.doc), 'oldest', min(b.due) filter (where b.k > 0),
                    'ages', jsonb_build_array(coalesce(sum(b.amt) filter (where b.k = 0), 0), coalesce(sum(b.amt) filter (where b.k = 1), 0),
                      coalesce(sum(b.amt) filter (where b.k = 2), 0), coalesce(sum(b.amt) filter (where b.k = 3), 0), coalesce(sum(b.amt) filter (where b.k = 4), 0))) as j,
                  coalesce(sum(b.amt) filter (where b.k > 0), 0) as o, sum(b.amt) as total
             from b group by b.payer) c), '[]'::jsonb)
    into v_age, v_age_by;

  with p as (
    select d.due, case when d.balance > 0 then d.balance else d.amount end as amt
      from jsonb_to_recordset(v_docs) as d(doc_date date, due date, amount numeric, balance numeric, paid_on date, currency text)
     where d.currency = v_cur and d.doc_date <= v_today - 30 and (d.balance > 0 or d.paid_on > v_today - 30)
  ), b as (
    select p.amt, case when v_today - 30 - p.due <= 0 then 0 when v_today - 30 - p.due <= 30 then 1 when v_today - 30 - p.due <= 60 then 2
                       when v_today - 30 - p.due <= 90 then 3 else 4 end as k from p
  )
  select jsonb_agg(coalesce((select sum(b.amt) from b where b.k = g), 0) order by g) into v_age_prev from generate_series(0, 4) g;

  /* Days to collect (DSO), each month end of the last 11 and today: what
     stood unpaid then over the 90 days' invoicing before it, times 90. */
  with pt as (
    select (date_trunc('month', v_today) - make_interval(months => k) - interval '1 day')::date as at from generate_series(0, 10) k
    union all select v_today
  ), d as (
    select * from jsonb_to_recordset(v_docs) as d(doc_date date, amount numeric, balance numeric, paid_on date, currency text) where d.currency = v_cur
  )
  select jsonb_agg(jsonb_build_object('at', pt.at, 'owed', x.owed, 'billed', x.billed,
           'dso', case when x.billed > 0 then round(x.owed / x.billed * 90, 1) end) order by pt.at)
    into v_dso
    from pt
   cross join lateral (select
           coalesce((select sum(case when d.balance > 0 then d.balance else d.amount end) from d
                      where d.doc_date <= pt.at and (d.balance > 0 or d.paid_on > pt.at)), 0) as owed,
           coalesce((select sum(d.amount) from d where d.doc_date > pt.at - 90 and d.doc_date <= pt.at), 0) as billed) x;

  /* Twelve months of what was paid: an invoice or a bill once paid in full,
     on the day it was; an expense on its date. Invoiced on each invoice's
     date. A document's row is counted once (the out rows repeat a bill's
     terms, so a paid one, which holds none, stands once). */
  with m as (
    select (v_m0 + make_interval(months => g))::date as m from generate_series(0, 11) g
  ), inv as (
    select * from jsonb_to_recordset(v_docs) as d(amount numeric, paid_on date, doc_date date, balance numeric, currency text) where d.currency = v_cur
  ), paid as (
    select src, paid_on, amount from jsonb_to_recordset(v_out) as co(src text, currency text, paid_on date, amount numeric, balance numeric)
     where currency = v_cur and coalesce(balance, 0) <= 0 and paid_on is not null
  )
  select jsonb_agg(jsonb_build_object('month', m.m,
           'invoiced', coalesce((select sum(inv.amount) from inv where inv.doc_date >= m.m and inv.doc_date < (m.m + interval '1 month')::date), 0),
           'in', coalesce((select sum(inv.amount) from inv where inv.balance <= 0 and inv.paid_on >= m.m and inv.paid_on < (m.m + interval '1 month')::date), 0),
           'suppliers', coalesce((select sum(p.amount) from paid p where p.src = 'supplier' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'creators', coalesce((select sum(p.amount) from paid p where p.src = 'creator' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'other', coalesce((select sum(p.amount) from paid p where p.src = 'other' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'expenses', coalesce((select sum(p.amount) from paid p where p.src = 'expense' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0))
           order by m.m)
    into v_months from m;

  /* The other bills' and expenses' categories over the 12 months, as Bukku
     names the account (never payroll), the largest first. */
  select coalesce(jsonb_agg(jsonb_build_object('category', c.category, 'amount', c.amount, 'count', c.n) order by c.amount desc, c.category), '[]'::jsonb)
    into v_cats
    from (select coalesce(category, '') as category, sum(amount) as amount, count(*) as n
            from jsonb_to_recordset(v_out) as co(src text, currency text, paid_on date, amount numeric, category text, balance numeric)
           where currency = v_cur and src in ('other', 'expense') and coalesce(balance, 0) <= 0 and paid_on >= v_m0
           group by coalesce(category, '')) c;

  /* Slowest payers: each payer's 12 months against the settings. A point
     each for average days late at `cash_risk_days` or more, a share paid
     late at `cash_risk_late_pct` or more, and an overdue amount older than
     `cash_risk_days`: two or more with money still owed is High risk, else
     one or more Watch. The median
     payer's days late is the reference. */
  select percentile_cont(0.5) within group (order by (h.value ->> 'late')::numeric) into v_med from jsonb_each(v_how) h;
  with p as (
    select d.payer, min(d.client::text) as client, min(d.name) as name, min(d.slug) as slug,
           coalesce(sum(d.overdue) filter (where d.balance > 0), 0) as overdue, min(d.overdue_from) filter (where d.balance > 0 and d.overdue > 0) as oldest,
           coalesce(sum(d.balance) filter (where d.balance > 0), 0) as open
      from jsonb_to_recordset(v_docs) as d(payer text, client uuid, name text, slug text, balance numeric, currency text, overdue numeric, overdue_from date)
     where d.currency = v_cur
     group by d.payer
  ), s as (
    select p.*, (v_how -> p.payer ->> 'late')::numeric as late, (v_how -> p.payer ->> 'paid')::integer as paid,
           case when coalesce((v_how -> p.payer ->> 'paid')::numeric, 0) > 0
                then round((v_how -> p.payer ->> 'paid_late')::numeric * 100 / (v_how -> p.payer ->> 'paid')::numeric) end as late_pct
      from p
  ), r as (
    select s.*, (case when s.late >= v_rdays then 1 else 0 end) + (case when s.late_pct >= v_rpct then 1 else 0 end)
              + (case when s.oldest is not null and v_today - s.oldest > v_rdays then 1 else 0 end) as pts
      from s where coalesce(s.late, 0) > 0 or s.overdue > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('client', r.client, 'name', r.name, 'slug', r.slug, 'days_late', r.late, 'paid', coalesce(r.paid, 0),
           'late_pct', r.late_pct, 'overdue', r.overdue, 'oldest', r.oldest, 'open', r.open,
           'risk', case when r.pts >= 2 and r.open > 0 then 'high' when r.pts >= 1 then 'watch' end)
           order by (r.pts >= 2 and r.open > 0) desc, r.pts desc, r.overdue desc, r.late desc nulls last, r.name), '[]'::jsonb)
    into v_late
    from (select * from r order by (r.pts >= 2 and r.open > 0) desc, r.pts desc, r.overdue desc, r.late desc nulls last, r.name limit 12) r;

  select max(m.read_at) into v_read from public.bukku_doc_marks m;
  return jsonb_build_object('ok', true, 'today', v_today, 'currency', v_cur, 'currencies', v_curs, 'all', v_all,
    'totals', v_tot, 'weeks', v_weeks, 'later', v_later, 'past', v_past, 'months', v_months, 'categories', v_cats, 'late', v_late,
    'late_median', v_med, 'ageing', v_age, 'ageing_prev', v_age_prev, 'ageing_by', v_age_by, 'dso', v_dso,
    'opening', null, 'bank', false, 'recurring_months', v_rec,
    'read_at', v_read);
end $$;

create or replace function public.health_team(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; h date; e text; d date := public.health_today(); w0 date;
begin
  m := public.ops_me();
  e := public.health_check(p_token);
  if e is not null then return jsonb_build_object('error', e); end if;
  h := public.health_half(d);
  w0 := public.health_week(d) - 77;
  return jsonb_build_object('half', h, 'half_end', public.health_half_end(h), 'today', d,
    'people', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'staff_code', t.staff_code, 'designation', t.designation,
        'department', t.department_id, 'role', t.role,
        'consent', case when c.team_member_id is null then null else jsonb_build_object(
          'agreed_at', c.agreed_at, 'withdrawn_at', c.withdrawn_at,
          'current', c.wording >= public.health_wording_now()) end,
        'period', public.health_period(t.id, d) - 'current'
                  || jsonb_build_object('current', case when public.health_agreed(t.id)
                       then public.health_period(t.id, d) -> 'current' end),
        'moods', case when public.health_agreed(t.id) then coalesce((
            select jsonb_agg(public.health_mood_json(x) order by x.created_at desc)
              from (select * from public.health_moods k
                     where k.team_member_id = t.id and k.updated_at >= c.agreed_at
                     order by k.created_at desc limit 26) x), '[]'::jsonb) else '[]'::jsonb end,
        'checkins', case when public.health_agreed(t.id) then coalesce((
            select jsonb_agg(public.health_checkin_json(x) order by x.half desc)
              from (select * from public.health_checkins k
                     where k.team_member_id = t.id and k.updated_at >= c.agreed_at
                     order by k.half desc limit 12) x), '[]'::jsonb) else '[]'::jsonb end)
        order by t.staff_code nulls last, t.name)
        from public.team_members t
        left join public.health_consents c on c.team_member_id = t.id
       where t.active), '[]'::jsonb),
    /* What the team reads together never names a colleague: a week, or a
       band, of fewer than 3 check-ins is sent without its average. */
    'trend', (select jsonb_agg(jsonb_build_object('week', wk.w, 'n', coalesce(s.n, 0),
                'avg', case when coalesce(s.n, 0) >= 3 then s.avg end) order by wk.w)
                from generate_series(w0, public.health_week(d), interval '7 days') wk0(x)
                cross join lateral (select wk0.x::date as w) wk
                left join (select public.health_week(greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date)) as w,
                                  count(*)::integer as n, round(avg(k.mood), 1) as avg
                             from public.health_moods k
                             join public.health_consents c2 on c2.team_member_id = k.team_member_id
                             join public.team_members t2 on t2.id = k.team_member_id and t2.active
                            where public.health_agreed(k.team_member_id) and k.updated_at >= c2.agreed_at
                              and greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date) >= w0
                            group by 1) s on s.w = wk.w),
    'bands', (select jsonb_agg(jsonb_build_object('band', b.band, 'n', coalesce(s.n, 0),
                'avg', case when coalesce(s.n, 0) >= 3 then s.avg end) order by b.band)
                from (values (1), (2), (3)) b(band)
                left join (select case when k.load_minutes * 100.0 < k.cap_minutes * 50 then 1
                                       when k.load_minutes * 100.0 < k.cap_minutes * public.app_setting_must('health_near_pct', d) then 2
                                       else 3 end as band,
                                  count(*)::integer as n, round(avg(k.mood), 1) as avg
                             from public.health_moods k
                             join public.health_consents c2 on c2.team_member_id = k.team_member_id
                             join public.team_members t2 on t2.id = k.team_member_id and t2.active
                            where public.health_agreed(k.team_member_id) and k.updated_at >= c2.agreed_at
                              and k.cap_minutes > 0 and k.load_minutes is not null
                              and greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date) >= w0
                            group by 1) s on s.band = b.band),
    'talks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'from', f.name, 'from_id', k.team_member_id, 'with', w.name, 'with_id', k.with_id,
        'status', k.status, 'at', k.created_at, 'closed_at', k.closed_at)
        order by (k.status = 'open') desc, k.created_at desc)
        from public.health_talks k
        join public.team_members f on f.id = k.team_member_id
        join public.team_members w on w.id = k.with_id
       where k.status <> 'withdrawn' and k.created_at > now() - interval '90 days'
         and public.health_agreed(k.team_member_id)), '[]'::jsonb));
end $$;

create or replace function public.morning_watch_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_quiet integer := greatest(public.app_setting_must('watch_quiet_days', v_today)::integer, 1);
  v_wait integer := greatest(public.app_setting_must('watch_wait_days', v_today)::integer, 1);
  v_items jsonb := '[]'::jsonb;
  v_owed jsonb;
  v_tasks uuid[] := '{}';
  v_rep jsonb;
begin
  if v_me.id is null then return '[]'::jsonb; end if;
  if public.morning_watch_kind_ok('task_late') then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb), coalesce(array_agg(x.tid), '{}') into v_items, v_tasks from (
      select t.id as tid, jsonb_build_object('key', 'task:' || t.id, 'kind', case when public.ops_task_late(t.id) then 'task_late' else 'task_today' end,
        'id', t.id, 'title', left(coalesce(t.code || ' ', '') || t.title, 160), 'client', c.name, 'client_id', t.client_id,
        'days', case when public.ops_task_late(t.id) and t.current_final_due_at is not null
                     then greatest(v_today - (t.current_final_due_at at time zone public.agency_tz())::date, 0) else 0 end,
        'due', (t.current_final_due_at at time zone public.agency_tz())::date,
        'open', jsonb_build_object('kind', 'task', 'id', t.id)) as j
        from public.ops_tasks t
        join public.ops_task_assignees a on a.task_id = t.id and a.team_member_id = v_me.id
         and a.responsibility = 'owner' and a.ended_at is null
        left join public.clients c on c.id = t.client_id
       where t.completed_at is null and not coalesce(c.is_test, false) and t.cancelled_at is null and t.archived_at is null
         and (public.ops_task_late(t.id)
              or (t.current_final_due_at at time zone public.agency_tz())::date = v_today)) x;
  end if;
  if public.morning_watch_kind_ok('lead_followup') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'lead:' || c.id, 'kind', 'lead_followup',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'stage', c.stage,
        'days', floor(extract(epoch from now() - c.stage_since - make_interval(hours => l.hrs)) / 86400)::integer,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select case
          when c.stage = 'lead' then public.app_setting_must(case when c.vic_at is not null then 'vic_lead_followup_hours' else 'lead_followup_hours' end, v_today)
          else public.app_setting_must(case when c.vic_at is not null then 'vic_proposal_followup_days' else 'proposal_followup_days' end, v_today) * 24
        end::integer as hrs) l
     where c.stage in ('lead', 'proposal') and not c.is_test and (c.sales_by = v_me.id or c.owner_id = v_me.id)
       and c.stage_since is not null and l.hrs > 0 and c.stage_since + make_interval(hours => l.hrs) <= now()), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('next_action') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'touch:' || x.id, 'kind', 'next_action',
        'id', x.id, 'title', left(x.next_action, 160), 'client', c.name, 'client_id', c.id,
        'days', v_today - x.next_at, 'due', x.next_at,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.client_touches x join public.clients c on c.id = x.client_id
     where x.by_whom_id = v_me.id and not c.is_test and x.archived_at is null and x.done_at is null
       and x.next_action is not null and x.next_at <= v_today), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('client_quiet') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'quiet:' || c.id, 'kind', 'client_quiet',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'days', v_today - q.last_day,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select greatest((select max(x.happened_at) from public.client_touches x
                                            where x.client_id = c.id and x.archived_at is null),
                                          (c.stage_since at time zone public.agency_tz())::date) as last_day) q
     where c.stage = 'active' and not c.is_test and c.owner_id = v_me.id and q.last_day is not null
       and q.last_day <= v_today - v_quiet), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('set_waiting') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'set:' || b.id, 'kind', 'set_waiting',
        'id', b.id, 'title', b.title, 'client', c.name, 'client_id', c.id,
        'days', v_today - (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date,
        'posts', w.n_posts, 'decided', w.n_approved + w.n_changes,
        'open', jsonb_build_object('kind', 'set', 'id', b.id, 'client_id', c.id)))
      from public.review_sets_waiting() w
      join public.batches b on b.id = w.set_id
      join public.clients c on c.id = b.client_id
     where c.owner_id = v_me.id and not c.is_test
       and (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date <= v_today - v_wait), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('invoice_overdue') then
    /* Read from the one book (2026-12-01, CASH FLOW): a client's invoice
       whether its contact is linked to the client or to one of its
       companies, overdue by the one rule (`payments_due`). */
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'invoice:' || d.doc_id, 'kind', 'invoice_overdue',
        'id', d.doc_id, 'title', coalesce(nullif(d.number, ''), 'Invoice'), 'client', c.name, 'client_id', c.id,
        'days', v_today - d.overdue_from, 'due', d.overdue_from, 'amount', d.overdue, 'currency', d.currency,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'billing')))
      from public.payments_book(v_today) d
      join public.clients c on c.id = d.client_id
     where d.source = 'client' and d.overdue > 0 and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('report_late') then
    v_owed := public.sm_reports_owed_items(null);
    v_rep := coalesce((select jsonb_agg(jsonb_build_object('key', 'report:' || coalesce(r ->> 'report_id', (r ->> 'client_id') || ':' || (r ->> 'kind')),
        'kind', 'report_late', 'id', r ->> 'report_id', 'title', case r ->> 'kind' when 'ads' then 'Advertising Report' else 'Accounts Report' end,
        'client', c.name, 'client_id', c.id, 'task', r ->> 'task_id', 'unsent', coalesce((r ->> 'unsent')::boolean, false),
        'due', ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date,
        'days', greatest(v_today - ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date, 0),
        'open', case when r ->> 'report_id' is not null then jsonb_build_object('kind', 'report', 'id', r ->> 'report_id')
                     when r ->> 'task_id' is not null then jsonb_build_object('kind', 'task', 'id', r ->> 'task_id')
                     else jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug) end))
      from jsonb_array_elements(case when jsonb_typeof(v_owed -> 'items') = 'array' then v_owed -> 'items' else '[]'::jsonb end) r
      join public.clients c on c.id = (r ->> 'client_id')::uuid
     where (r ->> 'late')::boolean and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
    /* A late report task of the caller's is said once, as its report. */
    v_items := coalesce((select jsonb_agg(i) from jsonb_array_elements(v_items) i
                          where not (i ->> 'kind' in ('task_late', 'task_today')
                                     and exists (select 1 from jsonb_array_elements(v_rep) x where x ->> 'task' = i ->> 'id'))), '[]'::jsonb) || v_rep;
  end if;
  /* A report owed past its due day leads, and is never cut by the seven:
     the client's person in charge sends it by then (QR, 2026-12-09). */
  return coalesce((select jsonb_agg(i order by n)
    from (select i, row_number() over (order by case when i ->> 'kind' = 'report_late' then 0 else 1 end,
                   case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as n,
                 row_number() over (partition by i ->> 'kind' = 'report_late'
                   order by case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as k
            from jsonb_array_elements(v_items) i) s
   where s.i ->> 'kind' = 'report_late' or s.k <= 7), '[]'::jsonb);
end $$;

/* Kept for an older band replayed over this one: the figure is the
   setting's row, the second argument never read. */
create or replace function public.voice_setting(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select public.app_setting_must(p_key, null)
$$;
revoke all on function public.voice_setting(text, numeric) from public, anon, authenticated;

-- END OF ONE COPY PER SETTING

select public.functions_tidy();

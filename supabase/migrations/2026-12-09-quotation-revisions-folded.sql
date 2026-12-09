-- ===========================================================================
-- EVERY -R QUOTATION FOLDED INTO ITS ONE NUMBER (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026: every quotation carrying -R1, -R2 returns to its base
-- serial; each R becomes an entry in that one quotation's history (its
-- content as it stood, its day, who); one quotation a family stays in the
-- list, the others become its history, never deleted. Every old -R
-- reference, Document ID and client link keeps finding the same quotation.
-- WHAT IT CHANGES (data alone; no function)
--   For each family whose latest quotation reads `{base}-R{n}` and is not
--   revised further:
--   * `quotation_versions`: R0 the first quotation, R1 to Rn each revision,
--     in the order they were issued, each with its own reference, Document
--     ID, day and colleague, and what changed from the one before.
--   * the earlier rows step aside: ref `{base}/R{k}` (no reference form a
--     person types), `merged_into` the latest; nothing is deleted, their
--     links still open the latest (`quote_shown` follows `replaces`).
--   * the latest takes `{base}`, `revision` n, `revised_at` its own
--     confirmation; where it was never sent it takes the family's sending
--     and, holding no link of its own, the first quotation's link key.
--   * the old -R references are kept (`quotation_refs_kept`), so no
--     document takes one again.
-- ORDER: after 2026-12-09-quotation-one-number.sql and the pages. Safe to
-- run twice (a family once folded no longer reads -R).
-- ROLLBACK: for each folded family, from its `quotation_versions` rows: the
-- latest's ref back to its last version's ref, revision 0, revised_at null;
-- each folded row's ref back to its version's ref, merged_into null; then
-- delete those `quotation_versions` rows and the kept references.
-- ===========================================================================

-- EVERY -R QUOTATION FOLDED ---------------------------------------------------

do $fold$
declare
  h public.quotations;
  r public.quotations;
  p public.quotations;
  v_chain uuid[];
  v_root text;
  v_len int;
  v_key text;
  i int;
begin
  for h in select q.* from public.quotations q
            where q.ref ~ '-R[0-9]+$' and q.merged_into is null
              and not exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null)
            order by q.issued_at
  loop
    with recursive up as (
      select q.id, q.replaces, 0 as d from public.quotations q where q.id = h.id
      union all
      select x.id, x.replaces, up.d + 1 from public.quotations x join up on x.id = up.replaces where up.d < 50)
    select array_agg(u.id order by u.d desc) into v_chain from up u;
    v_len := array_length(v_chain, 1);
    select x.ref into v_root from public.quotations x where x.id = v_chain[1];
    if v_len < 2 or v_root ~ '-R[0-9]+$' then continue; end if;
    p := null;
    for i in 1 .. v_len loop
      select * into r from public.quotations x where x.id = v_chain[i];
      -- Each version is kept under the one quotation that stays.
      r.id := h.id;
      perform public.quote_version_add(r, i - 1, coalesce(r.confirmed_at, r.released_at, r.issued_at),
        coalesce(r.confirmed_by, r.released_by, r.made_by), coalesce(r.confirmed_by_id, r.released_by_id, r.made_by_id),
        case when p.id is null then null else public.quote_version_summary(to_jsonb(p), to_jsonb(r)) end);
      p := r;
    end loop;
    insert into public.quotation_refs_kept (ref)
    select x.ref from public.quotations x where x.id = any (v_chain) and x.id <> v_chain[1]
    on conflict do nothing;
    for i in 1 .. v_len - 1 loop
      update public.quotations set ref = v_root || '/R' || (i - 1), merged_into = h.id where id = v_chain[i];
    end loop;
    v_key := null;
    if h.access_key is null then
      select x.access_key into v_key from public.quotations x
       where x.id = any (v_chain) and x.access_key is not null order by array_position(v_chain, x.id) limit 1;
      update public.quotations set access_key = null where access_key = v_key;
    end if;
    update public.quotations
       set ref = v_root, revision = v_len - 1, revised_at = coalesce(h.confirmed_at, h.issued_at),
           access_key = coalesce(h.access_key, v_key),
           sent_out_at = coalesce(h.sent_out_at, (select max(x.sent_out_at) from public.quotations x where x.id = any (v_chain)))
     where id = h.id;
    insert into public.activity_log (actor, action, subject, detail)
    values ('System', 'client.quotation', h.brand, h.ref || ' → ' || v_root || ' · Earlier versions kept in its history.');
  end loop;
end $fold$;

-- END OF EVERY -R QUOTATION FOLDED

select public.functions_tidy();

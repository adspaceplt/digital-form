-- ===========================================================================
-- TONE SWEEP 10, CLIENT WORDS (2026-12-06)
-- ===========================================================================
-- WHY: /quote/ names the field Business Registration No. and Registered
-- Company Name; the email asking a prospect for their details says the
-- same (商业注册号码及公司注册名称).
--
-- WHAT IT CHANGES (words only): `quote_details_lines`.
-- ORDER: the pages, then this file. An email already sent keeps its words.
-- Rollback: run again the country profile band's `quote_details_lines`
-- (2026-11-28-country-profile.sql), its last restatement. Safe to run twice.
-- ===========================================================================

create or replace function public.quote_details_lines(p_fields text[], p_note text, p_zh boolean)
returns text
language sql immutable set search_path = public as $$
  select string_agg('• ' || x.w, E'\n' order by x.o) from (
    select f.o, case f.k
      when 'registration' then case when p_zh then '商业注册号码及公司注册名称' else 'Business Registration No. and Registered Company Name' end
      when 'industry' then case when p_zh then '行业' else 'Industry' end
      when 'online' then case when p_zh then '网站或社交媒体账号' else 'Website or social media account' end
      when 'commence' then case when p_zh then '计划开始时间' else 'Planned commencement' end end as w
      from unnest(p_fields) with ordinality as f (k, o)
    union all
    select 99, btrim(p_note) where nullif(btrim(coalesce(p_note, '')), '') is not null
  ) x where x.w is not null
$$;

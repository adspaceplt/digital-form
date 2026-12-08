-- ===========================================================================
-- POST COMBINE AND SPLIT (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026 ("build combine", "make combine both sides ok"): saved
-- posts could be combined into one carousel only in Add assets' pending
-- tray, before Add to set. A set held five single-picture posts that should
-- have been one carousel, and nothing could join them once saved, nor take
-- a saved carousel apart.
-- LAYERS (DESIGN.md §7): identity (posts by id; `post_undo` keeps the rows
-- an act replaced, by its set's id) and presentation (the set's Select bar
-- and a post's ⋯ call these alone).
-- WHAT IT CHANGES
--   * `post_undo`: the rows a combine or split replaced, kept by the
--     database so Undo never rests on the page's memory (RLS on, no policy,
--     no grant; a row lives 30 days, pruned at the next act, and is used
--     once).
--   * `post_carousel_max(platform, format)`: the most slides a carousel of
--     its placement holds (Instagram 20, Facebook 10, rednote 18); null
--     where a placement has no carousel.
--   * `post_combine(p_ids)`: the ticked posts, in the order given, become
--     the first one: its slides are every post's pictures in that order, its
--     placement its platform's carousel (Instagram carousel; a Facebook post
--     its multi-photo post, a multi-photo post or carousel ad as it was; a
--     rednote note), its caption its own else the first another holds; the
--     others are deleted. Refused `denied`, `too-few` (under two), `no-post`,
--     `two-sets`, `not-image` (a video or no file), `cover`, `no-carousel`
--     (TikTok), `approved` (the decision standing on its round), `live` (its
--     My Work task scheduled or live), `too-many` (`max`, `placement`). The
--     refusal names the post (`post`). Filed `post.combined`.
--   * `post_split(p_id)`: a carousel of two slides or more becomes a post a
--     slide in the same place in the set: the first keeps its id, caption
--     and title with slide 1; each later slide a new post after it, with no
--     caption; a carousel's placement becomes its platform's feed post (a
--     rednote note stays a note). Refused `denied`, `no-post`, `one-slide`,
--     `approved`, `live`. Filed `post.split`.
--   * `post_restore(p_undo)`: Undo of either. Puts back every post as it
--     was (media, captions, round, decisions, kept rounds, place, its My
--     Work link) and deletes the posts the act made. Refused `denied`,
--     `no-undo` (used, expired or never made), `moved` (a post the act wrote
--     changed or was decided on since). Filed `post.restored`.
--   * `activity_section`: the three tags under Content Review.
-- ORDER: this file first, then the pages (an open tab offers neither act
-- until it reloads). Safe to run twice.
-- ROLLBACK: drop function post_restore(uuid), post_split(uuid),
-- post_combine(uuid[]), post_carousel_max(text, text); drop table
-- post_undo; restate `activity_section` from schema.sql as it stood before
-- this file (the three tags out). Lines already filed read as their tag.

create table if not exists public.post_undo (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batches(id) on delete cascade,
  kind        text not null check (kind in ('combine', 'split')),
  snapshot    jsonb not null,
  made_ids    uuid[] not null default '{}',
  kept_id     uuid,
  kept_version integer,
  made_by_id  uuid references public.team_members(id) on delete set null,
  made_at     timestamptz not null default now()
);
alter table public.post_undo enable row level security;
revoke all on table public.post_undo from public, anon, authenticated;
create index if not exists post_undo_made_idx on public.post_undo (made_at);

create or replace function public.post_carousel_max(p_platform text, p_format text)
returns integer
language sql immutable parallel safe set search_path = public as $$
  select case coalesce(p_platform, '') || ':' || coalesce(p_format, '')
    when 'instagram:carousel' then 20
    when 'facebook:carousel'  then 10
    when 'facebook:multi'     then 10
    when 'xhs:note'           then 18
  end
$$;
revoke all on function public.post_carousel_max(text, text) from public, anon, authenticated;

/* A post the client approved on its round on show, or whose My Work task
   is scheduled or live, is not taken apart or joined: its next step is
   Request re-approval, Revert confirmation, or its task moved back. */
create or replace function public.post_fixed(p_post uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (
      select 1 from public.posts p
       cross join lateral (
         select r.decision from public.reviews r
          where r.post_id = p.id and r.round = p.round and r.undone_at is null
            and (p.review_reset_at is null or r.created_at > p.review_reset_at)
          order by r.created_at desc limit 1) d
       where p.id = p_post and d.decision = 'approved') then 'approved'
    when exists (
      select 1 from public.ops_task_links k join public.ops_tasks t on t.id = k.task_id
       where k.post_id = p_post and k.archived_at is null
         and t.stage_key in ('scheduled', 'live')) then 'live'
  end
$$;
revoke all on function public.post_fixed(uuid) from public, anon, authenticated;

/* The rows an act replaces, as they stand, for `post_restore`. */
create or replace function public.post_snapshot(p_batch uuid, p_ids uuid[])
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'posts', coalesce((select jsonb_agg(to_jsonb(p)) from public.posts p where p.id = any(p_ids)), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(to_jsonb(r)) from public.reviews r where r.post_id = any(p_ids)), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(to_jsonb(v)) from public.post_versions v where v.post_id = any(p_ids)), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'post_id', k.post_id))
                         from public.ops_task_links k where k.post_id = any(p_ids)), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position))
                             from public.posts q where q.batch_id = p_batch), '[]'::jsonb))
$$;
revoke all on function public.post_snapshot(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.post_combine(p_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       public.team_members;
  v_ids    uuid[];
  v_first  public.posts%rowtype;
  v_p      public.posts%rowtype;
  v_batch  uuid;
  v_fmt    text;
  v_max    integer;
  v_n      integer;
  v_media  jsonb := '[]'::jsonb;
  v_cap    text;
  v_cap_zh text;
  v_title  text;
  v_why    text;
  v_snap   jsonb;
  v_undo   uuid;
  v_set    text;
  v_client uuid;
  v_cname  text;
  v_slides integer;
  i        integer;
begin
  if not public.allowed('review.sets', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into me from public.ops_me();
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  /* Each post once, in the order given. */
  select array_agg(u.x order by u.o) into v_ids
    from (select distinct on (x) x, o from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as w(x, o)
           where x is not null order by x, o) u;
  if coalesce(array_length(v_ids, 1), 0) < 2 then return jsonb_build_object('error', 'too-few'); end if;
  perform 1 from public.posts q where q.id = any(v_ids) order by q.id for update;
  if (select count(*) from public.posts q where q.id = any(v_ids)) <> array_length(v_ids, 1) then
    return jsonb_build_object('error', 'no-post');
  end if;
  if (select count(distinct q.batch_id) from public.posts q where q.id = any(v_ids)) > 1 then
    return jsonb_build_object('error', 'two-sets');
  end if;
  select * into v_first from public.posts q where q.id = v_ids[1];
  v_batch := v_first.batch_id;
  for i in 1 .. array_length(v_ids, 1) loop
    select * into v_p from public.posts q where q.id = v_ids[i];
    if v_p.platform = 'cover' then
      return jsonb_build_object('error', 'cover', 'post', v_p.id);
    end if;
    if jsonb_array_length(coalesce(v_p.media, '[]'::jsonb)) = 0
       or exists (select 1 from jsonb_array_elements(v_p.media) m where coalesce(m ->> 'type', '') <> 'image') then
      return jsonb_build_object('error', 'not-image', 'post', v_p.id);
    end if;
    v_why := public.post_fixed(v_p.id);
    if v_why is not null then return jsonb_build_object('error', v_why, 'post', v_p.id); end if;
  end loop;
  v_fmt := case
    when v_first.platform = 'instagram' then 'carousel'
    when v_first.platform = 'facebook' and v_first.format in ('multi', 'carousel') then v_first.format
    when v_first.platform = 'facebook' then 'multi'
    when v_first.platform = 'xhs' then 'note'
  end;
  v_max := public.post_carousel_max(v_first.platform, v_fmt);
  if v_max is null then return jsonb_build_object('error', 'no-carousel', 'post', v_first.id); end if;
  select coalesce(sum(jsonb_array_length(q.media)), 0) into v_n from public.posts q where q.id = any(v_ids);
  if v_n > v_max then
    return jsonb_build_object('error', 'too-many', 'max', v_max, 'slides', v_n,
                              'placement', v_first.platform || ':' || v_fmt);
  end if;

  v_snap := public.post_snapshot(v_batch, v_ids);
  for i in 1 .. array_length(v_ids, 1) loop
    select * into v_p from public.posts q where q.id = v_ids[i];
    v_media := v_media || v_p.media;
    if v_cap is null then v_cap := nullif(btrim(coalesce(v_p.caption, '')), ''); end if;
    if v_cap_zh is null then v_cap_zh := nullif(btrim(coalesce(v_p.caption_zh, '')), ''); end if;
    if v_title is null then v_title := nullif(btrim(coalesce(v_p.title, '')), ''); end if;
  end loop;
  update public.posts q
     set format = v_fmt, media = v_media,
         caption = case when v_cap is null then q.caption else coalesce(nullif(btrim(coalesce(q.caption, '')), ''), v_cap) end,
         caption_zh = case when v_cap_zh is null then q.caption_zh else coalesce(nullif(btrim(coalesce(q.caption_zh, '')), ''), v_cap_zh) end,
         title = case when v_title is null then q.title else coalesce(nullif(btrim(coalesce(q.title, '')), ''), v_title) end
   where q.id = v_first.id;
  delete from public.posts q where q.id = any(v_ids[2:]);

  delete from public.post_undo u where u.made_at < now() - interval '30 days';
  insert into public.post_undo (batch_id, kind, snapshot, made_ids, kept_id, kept_version, made_by_id)
  values (v_batch, 'combine', v_snap, '{}'::uuid[], v_first.id,
          (select q.content_version from public.posts q where q.id = v_first.id), me.id)
  returning id into v_undo;

  select b.title, b.client_id, c.name into v_set, v_client, v_cname
    from public.batches b join public.clients c on c.id = b.client_id where b.id = v_batch;
  v_slides := jsonb_array_length(v_media);
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (coalesce(nullif(auth.jwt() ->> 'email', ''), me.name), me.id, 'post.combined', v_cname,
          coalesce(v_set, '') || ' · ' || array_length(v_ids, 1) || ' posts combined into one ' ||
          v_first.platform || ' ' || v_fmt || ' of ' || v_slides || ' slides', v_client);
  return jsonb_build_object('ok', true, 'undo', v_undo, 'post', v_first.id,
                            'removed', array_length(v_ids, 1) - 1, 'slides', v_slides,
                            'placement', v_first.platform || ':' || v_fmt);
end $$;
revoke all on function public.post_combine(uuid[]) from public, anon;
grant execute on function public.post_combine(uuid[]) to authenticated;

create or replace function public.post_split(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       public.team_members;
  v_p      public.posts%rowtype;
  v_why    text;
  v_n      integer;
  v_fmt    text;
  v_snap   jsonb;
  v_made   uuid[] := '{}'::uuid[];
  v_new    uuid;
  v_undo   uuid;
  v_set    text;
  v_client uuid;
  v_cname  text;
  i        integer;
begin
  if not public.allowed('review.sets', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into me from public.ops_me();
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into v_p from public.posts q where q.id = p_id for update;
  if v_p.id is null then return jsonb_build_object('error', 'no-post'); end if;
  v_n := jsonb_array_length(coalesce(v_p.media, '[]'::jsonb));
  if v_n < 2 then return jsonb_build_object('error', 'one-slide', 'post', v_p.id); end if;
  v_why := public.post_fixed(v_p.id);
  if v_why is not null then return jsonb_build_object('error', v_why, 'post', v_p.id); end if;
  perform 1 from public.posts q where q.batch_id = v_p.batch_id order by q.id for update;

  v_snap := public.post_snapshot(v_p.batch_id, array[v_p.id]);
  v_fmt := case when v_p.platform = 'xhs' then v_p.format
                when v_p.format in ('carousel', 'multi') then 'feed'
                else v_p.format end;
  update public.posts q set format = v_fmt, media = jsonb_build_array(v_p.media -> 0) where q.id = v_p.id;
  for i in 1 .. v_n - 1 loop
    insert into public.posts (batch_id, platform, format, handle, media, position)
    values (v_p.batch_id, v_p.platform, v_fmt, v_p.handle, jsonb_build_array(v_p.media -> i), v_p.position)
    returning id into v_new;
    v_made := v_made || v_new;
  end loop;
  /* The slides stand where the carousel stood, in its order; every post
     after it moves down. */
  update public.posts q set position = o.n
    from (select x.id, row_number() over (order by x.position, x.k, x.created_at, x.id) as n
            from (select q2.id, q2.position, q2.created_at,
                         coalesce(array_position(v_made, q2.id), 0) as k
                    from public.posts q2 where q2.batch_id = v_p.batch_id) x) o
   where q.id = o.id and q.position is distinct from o.n;

  delete from public.post_undo u where u.made_at < now() - interval '30 days';
  insert into public.post_undo (batch_id, kind, snapshot, made_ids, kept_id, kept_version, made_by_id)
  values (v_p.batch_id, 'split', v_snap, v_made, v_p.id,
          (select q.content_version from public.posts q where q.id = v_p.id), me.id)
  returning id into v_undo;

  select b.title, b.client_id, c.name into v_set, v_client, v_cname
    from public.batches b join public.clients c on c.id = b.client_id where b.id = v_p.batch_id;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (coalesce(nullif(auth.jwt() ->> 'email', ''), me.name), me.id, 'post.split', v_cname,
          coalesce(v_set, '') || ' · ' || v_p.platform || ' ' || v_p.format || ' of ' || v_n ||
          ' slides split into ' || v_n || ' posts', v_client);
  return jsonb_build_object('ok', true, 'undo', v_undo, 'post', v_p.id, 'made', to_jsonb(v_made), 'posts', v_n);
end $$;
revoke all on function public.post_split(uuid) from public, anon;
grant execute on function public.post_split(uuid) to authenticated;

create or replace function public.post_restore(p_undo uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       public.team_members;
  v_u      public.post_undo%rowtype;
  v_k      public.posts%rowtype;
  v_set    text;
  v_client uuid;
  v_cname  text;
begin
  if not public.allowed('review.sets', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into me from public.ops_me();
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into v_u from public.post_undo u where u.id = p_undo for update;
  if v_u.id is null then return jsonb_build_object('error', 'no-undo'); end if;
  perform 1 from public.posts q where q.batch_id = v_u.batch_id order by q.id for update;
  /* What the act wrote stands as it wrote it, undecided since. */
  select * into v_k from public.posts q where q.id = v_u.kept_id;
  if v_k.id is null or v_k.content_version is distinct from v_u.kept_version
     or exists (select 1 from public.reviews r where r.post_id = v_k.id and r.created_at > v_u.made_at)
     or (select count(*) from public.posts q where q.id = any(v_u.made_ids)) <> coalesce(array_length(v_u.made_ids, 1), 0)
     or exists (select 1 from public.posts q where q.id = any(v_u.made_ids) and q.content_version <> 1)
     or exists (select 1 from public.reviews r where r.post_id = any(v_u.made_ids))
     or exists (select 1 from jsonb_array_elements(v_u.snapshot -> 'posts') s
                 where (s ->> 'id')::uuid <> v_u.kept_id
                   and exists (select 1 from public.posts q where q.id = (s ->> 'id')::uuid)) then
    return jsonb_build_object('error', 'moved');
  end if;

  delete from public.posts q where q.id = any(v_u.made_ids) or q.id = v_u.kept_id;
  insert into public.posts
  select * from jsonb_populate_recordset(null::public.posts, v_u.snapshot -> 'posts');
  insert into public.reviews
  select * from jsonb_populate_recordset(null::public.reviews, v_u.snapshot -> 'reviews');
  /* A decision's round is stamped from its post as it is written; a
     decision on an earlier round takes back its own. */
  update public.reviews r set round = s.round, reviewer = s.reviewer
    from jsonb_populate_recordset(null::public.reviews, v_u.snapshot -> 'reviews') s
   where r.id = s.id and (r.round is distinct from s.round or r.reviewer is distinct from s.reviewer);
  insert into public.post_versions
  select * from jsonb_populate_recordset(null::public.post_versions, v_u.snapshot -> 'versions');
  update public.ops_task_links k set post_id = (s ->> 'post_id')::uuid
    from jsonb_array_elements(v_u.snapshot -> 'links') s
   where k.id = (s ->> 'id')::uuid and k.post_id is null;
  update public.posts q set position = (s ->> 'position')::integer
    from jsonb_array_elements(v_u.snapshot -> 'positions') s
   where q.id = (s ->> 'id')::uuid and q.position is distinct from (s ->> 'position')::integer;
  delete from public.post_undo u where u.id = v_u.id;

  select b.title, b.client_id, c.name into v_set, v_client, v_cname
    from public.batches b join public.clients c on c.id = b.client_id where b.id = v_u.batch_id;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (coalesce(nullif(auth.jwt() ->> 'email', ''), me.name), me.id, 'post.restored', v_cname,
          coalesce(v_set, '') || ' · ' || case v_u.kind when 'combine' then 'combined carousel' else 'split carousel' end ||
          ' undone, ' || jsonb_array_length(v_u.snapshot -> 'posts') ||
          case when jsonb_array_length(v_u.snapshot -> 'posts') = 1 then ' post' else ' posts' end || ' restored', v_client);
  return jsonb_build_object('ok', true, 'posts', jsonb_array_length(v_u.snapshot -> 'posts'));
end $$;
revoke all on function public.post_restore(uuid) from public, anon;
grant execute on function public.post_restore(uuid) to authenticated;

/* The record files the three acts under Content Review. */
create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'document.sealed', 'document.sent', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.combined', 'post.deleted', 'post.edited', 'post.restored', 'post.split',
                    'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed',
                    'asset.acknowledged', 'asset.added', 'asset.assigned', 'asset.deleted', 'asset.edited',
                    'asset.file', 'asset.returned', 'asset.type', 'asset.undone',
                    'asset.reported', 'asset.report_edited', 'asset.report_deleted', 'asset.recommended', 'asset.decided',
                    'asset.reverted', 'asset.accepted', 'asset.disputed', 'asset.paid', 'asset.deducted', 'asset.repair',
                    'asset.repaired', 'asset.disposed', 'asset.check',
                    'asset.loaned', 'asset.loan_returned', 'asset.loan_undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;
-- END OF POST COMBINE AND SPLIT

select public.functions_tidy();

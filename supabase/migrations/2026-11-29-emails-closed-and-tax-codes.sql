-- ===========================================================================
-- EMAILS CLOSED AND TAX CODES CARRIED — the audit of 2026-11-29 (2026-11-29)
-- ===========================================================================
-- WHY: the repository audit of 2026-11-29, findings 2, 3, 5 and 6 (approved
-- by the user, 2026-11-29): a queued email whose sender's close refused
-- (the colleague who queued it no longer active) stood at Sending and was
-- later read Not confirmed although it went; a quotation line's chosen tax
-- code never reached Bukku; a queue that stopped sending told nobody; and a
-- feedback request's or a candidate's email the drain never closed stood at
-- Sending for good.
-- WHAT IT CHANGES
--   * `mail_queue_settle` (helper, closed): the email's own row set to what
--     Resend answered where it still reads Sending, for every source.
--   * `mail_queue_close`: when the sender's own close refuses, the row is
--     settled and the Activity record (or the candidate's history) filed.
--   * `mail_sweep`: an email the queue claimed and never closed settles its
--     own row Not confirmed (feedback requests and candidates' emails too).
--   * `mail_queue_kick`: a wake that could not be made is recorded
--     (`job_beat('mail-queue-kick', false, …)`), never swallowed.
--   * `jobs_watch`: the morning alert counts queued emails waiting more than
--     15 minutes past their time, emails the queue closed Not sent or Not
--     confirmed since its last run, and a wake refused.
--   * `quotation_cycle_lines`: a line's tax code is read from `tax_code`
--     (the quotation's own word), else `tax`.
-- ORDER: this file, then bukku-sync and the pages (neither depends on it).
--   An open tab meets the same answers throughout.
-- ROLLBACK: run the five functions' earlier bands again (mail_queue_close,
--   mail_queue_kick and mail_sweep: UNDO SEND; jobs_watch: COUNTRY ON THE
--   AGENCY PROFILE; quotation_cycle_lines: QUOTATION ADVERTISING PER BRAND),
--   then `drop function public.mail_queue_settle(public.mail_queue, text,
--   text, text); delete from public.job_beats where job = 'mail-queue-kick';`.
--   Safe to run twice.
-- ===========================================================================

-- EMAILS CLOSED AND TAX CODES CARRIED ----------------------------------------

/* The email's own row closed straight, where it still reads Sending: the
   drain's fallback when the sender's close refuses, and the sweep's when a
   claimed email was never closed. A feedback request that did not go is
   withdrawn, as its close does; a candidate's email sets its step's word. */
create or replace function public.mail_queue_settle(q public.mail_queue, p_status text, p_provider text, p_error text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  v_pid text := nullif(p_provider, '');
  v_err text := left(nullif(p_error, ''), 480);
  v_at  timestamptz := case when p_status = 'sent' then now() end;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return; end if;
  if q.source = 'supplier' then
    update public.supplier_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'client' then
    update public.client_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'manual' then
    update public.team_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'invoice' then
    update public.invoice_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'feedback' then
    update public.feedback_requests x set mail_status = p_status, mail_provider = v_pid, mail_error = v_err, mailed_at = v_at,
      closed_at = case when p_status = 'failed' and x.closed_at is null then now() else x.closed_at end,
      closed_reason = case when p_status = 'failed' and x.closed_at is null then 'withdrawn' else x.closed_reason end
     where x.id = q.log_id and x.mail_status = 'sending';
  elsif q.source = 'system' then
    update public.system_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
    -- A candidate's step reads Queued until its email is closed (the claim
    -- moves its log alone).
    if q.close->>'fn' = 'interview' then
      update public.hiring_interviews i set
        invite_mail = case when q.close->>'kind' = 'invite' and i.invite_mail in ('queued', 'sending') then p_status else i.invite_mail end,
        confirm_mail = case when q.close->>'kind' = 'confirm' and i.confirm_mail in ('queued', 'sending') then p_status else i.confirm_mail end,
        reschedule_mail = case when q.close->>'kind' = 'rescheduled' and i.reschedule_mail in ('queued', 'sending') then p_status else i.reschedule_mail end,
        cancel_mail = case when q.close->>'kind' = 'cancelled' and i.cancel_mail in ('queued', 'sending') then p_status else i.cancel_mail end,
        held_mail = case when q.close->>'kind' in ('held', 'moved') and i.held_mail in ('queued', 'sending') then p_status else i.held_mail end,
        updated_at = now()
       where i.id = (q.close->>'ref')::uuid;
    elsif q.close->>'fn' = 'doc' then
      update public.hiring_docs d set mail = p_status, mail_at = now() where d.id = (q.close->>'ref')::uuid and d.mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'confirmed' then
      update public.hiring_docs d set confirm_mail = p_status, confirm_mail_at = now() where d.id = (q.close->>'ref')::uuid and d.confirm_mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'outcome' then
      update public.hiring_candidates c set outcome_mail = p_status, outcome_mail_at = now(), updated_at = now()
       where c.id = (q.close->>'ref')::uuid and c.outcome_mail in ('queued', 'sending');
    end if;
  end if;
end $$;
revoke all on function public.mail_queue_settle(public.mail_queue, text, text, text) from public, anon, authenticated;

create or replace function public.mail_queue_close(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  q   public.mail_queue;
  m   public.team_members;
  r   jsonb;
  was text := current_setting('request.jwt.claims', true);
  hdr text := current_setting('request.headers', true);
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into q from public.mail_queue x where x.id = p_id and x.status = 'sending' for update;
  if q.id is null then return jsonb_build_object('error', 'not-claimed'); end if;
  update public.mail_queue x set status = p_status, provider_id = nullif(p_provider, ''), error = left(nullif(p_error, ''), 480),
    closed_at = now(), msg = '{}'::jsonb where x.id = q.id;
  select * into m from public.team_members t where t.id = q.queued_by;
  if q.source = 'invoice' then
    r := public.invoice_email_done(q.log_id, p_status, p_provider, p_error);
  else
    -- Acting as the colleague who queued it: their own close, their access.
    perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
    perform set_config('request.headers', '{}', true);
    r := case q.source
      when 'supplier' then public.supplier_email_done(q.log_id, p_status, p_provider, p_error)
      when 'client' then public.client_email_done(q.log_id, p_status, p_provider, p_error)
      when 'manual' then public.email_new_done(q.log_id, p_status, p_provider, p_error)
      when 'feedback' then public.feedback_mail_done(q.log_id, p_status, p_provider, p_error)
      else null end;
    if q.source = 'system' then
      update public.system_emails x set status = p_status, provider_id = nullif(p_provider, ''), error = left(nullif(p_error, ''), 480),
        sent_at = case when p_status = 'sent' then now() end
       where x.id = q.log_id and x.status = 'sending';
      r := case q.close->>'fn'
        when 'interview' then public.hiring_mail_done((q.close->>'ref')::uuid, q.close->>'kind', p_status, p_error)
        when 'doc' then public.hiring_doc_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        when 'confirmed' then public.hiring_confirmed_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        when 'outcome' then public.hiring_outcome_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        else jsonb_build_object('ok', true) end;
    end if;
    perform set_config('request.jwt.claims', coalesce(was, ''), true);
    perform set_config('request.headers', coalesce(hdr, ''), true);
  end if;
  -- A close refused (the colleague who queued it no longer active, their
  -- access gone, the row moved on) still sets the email's own row straight,
  -- as the invoice close always has: it went, or it did not.
  if r is null or r ? 'error' then
    perform public.mail_queue_settle(q, p_status, p_provider, p_error);
    perform public.mail_queue_note(q, case p_status when 'sent' then 'sent' when 'failed' then 'not sent' else 'not confirmed' end, m.name);
    return jsonb_build_object('ok', true, 'closed', r, 'settled', true);
  end if;
  return jsonb_build_object('ok', true, 'closed', r);
end $$;
revoke all on function public.mail_queue_close(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.mail_queue_close(uuid, text, text, text) to service_role;

create or replace function public.mail_queue_kick()
returns void language plpgsql security definer set search_path = public as $$
declare v_url text;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    perform public.job_beat('mail-queue-kick', false, 'pg_net is not installed');
    return;
  end if;
  -- The project's address from Vault (`project_url`, as s3-sweep reads it).
  execute 'select v.decrypted_secret from vault.decrypted_secrets v where v.name = $1' into v_url using 'project_url';
  if nullif(v_url, '') is null then
    perform public.job_beat('mail-queue-kick', false, 'project_url is not set in Vault');
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url || '/functions/v1/supplier-mail', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  -- Recorded, never swallowed: the morning check of scheduled jobs names it
  -- (the database's words stay in job_beats, never in the notice).
  perform public.job_beat('mail-queue-kick', false, left(sqlerrm, 300));
end $$;
revoke all on function public.mail_queue_kick() from public, anon, authenticated;

create or replace function public.mail_sweep()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  n integer := 0;
  k integer;
  v_q public.mail_queue;
begin
  update public.invoice_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.supplier_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.client_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.team_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.creator_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- A row left at Sending may stand in the sheet: never tried again by itself
  -- (audit 2026-11-15), so the bank details are never added twice.
  update public.creator_sheet_rows x set status = 'failed', tries = 5,
         error = 'Not confirmed. Check the sheet before adding the row again.'
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- An email the shared queue claimed and never closed: not confirmed,
  -- never sent again by itself (UNDO SEND, 2026-11-28). Its own row reads
  -- so whatever its sender: a feedback request, a candidate's email and
  -- the step that sent it as much as the four logs above.
  for v_q in select * from public.mail_queue x where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes' loop
    perform public.mail_queue_settle(v_q, 'unknown', null, 'unknown: not closed');
  end loop;
  update public.mail_queue x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed'), msg = '{}'::jsonb, closed_at = now()
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
revoke all on function public.mail_sweep() from public, anon, authenticated;

create or replace function public.jobs_watch(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_jobs jsonb := '[]'::jsonb;
  v_runs integer := 0;
  v_self integer := 0;
  v_sweeps integer := 0;
  v_quiet boolean := false;
  v_words text;
  v_day text := to_char(p_now at time zone public.agency_tz(), 'YYYY-MM-DD');
  v_told integer := 0;
  v_rules integer := 0;
  v_wa integer := 0;
  v_agent integer := 0;
  v_mail integer := 0;
  v_hire integer := 0;
  v_qlate integer := 0;
  v_qfail integer := 0;
  v_kick text;
  v_bukku text;
  v_names text;
  v_task uuid;
  v_since timestamptz := p_now - interval '24 hours';
  v_last timestamptz;
begin
  if to_regclass('cron.job_run_details') is not null then
    /* Back to this check's own last successful run, so a morning whose
       check failed is reported by the next: at least 24 hours, at most
       seven days. */
    select max(d.start_time) into v_last
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
     where j.jobname = 'jobs-watch' and d.status = 'succeeded' and d.start_time < p_now - interval '1 minute';
    v_since := greatest(p_now - interval '7 days', least(p_now - interval '24 hours', coalesce(v_last, p_now - interval '24 hours')));
    select coalesce(jsonb_agg(jsonb_build_object('job', x.name, 'failed', x.n) order by x.n desc, x.name), '[]'::jsonb),
           coalesce(sum(x.n), 0)::int
      into v_jobs, v_runs
      from (select coalesce(j.jobname, 'job ' || d.jobid) as name, count(*)::int as n
              from cron.job_run_details d
              left join cron.job j on j.jobid = d.jobid
             where d.status = 'failed' and d.start_time >= v_since and d.start_time < p_now
             group by 1) x;
    select coalesce(sum((e ->> 'failed')::int), 0)::int into v_self
      from jsonb_array_elements(v_jobs) e where e ->> 'job' = 'jobs-watch';
    /* The S3 report's job posts to its edge function and succeeds either
       way: a report that never arrived is a failure too. */
    v_quiet := exists (select 1 from cron.job j where j.jobname = 's3-sweep-daily' and j.active)
           and not exists (select 1 from public.s3_sweeps s where s.ran_at >= p_now - interval '26 hours' and s.ran_at < p_now);
  end if;
  select count(*)::int into v_sweeps from public.s3_sweeps s
   where s.mode = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;
  /* The WhatsApp messages the portal sends by itself (a reminder, a
     booking): one Meta refused, or that could not be sent at all. An
     expired token fails every one, and nobody sees it otherwise. */
  select count(*)::int into v_wa
    from (select coalesce(o.failed_at, case when o.state = 'failed' then coalesce(o.sent_at, o.claimed_at, o.created_at) end) as at
            from public.wa_outbox o where o.created_by = 'system') w
   where w.at >= v_since and w.at < p_now;
  /* What colleagues scheduled through the Assistant that could not be done
     (each colleague is told of their own at the run). */
  select count(*)::int into v_agent from public.agent_schedules s
   where s.state = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;

  /* Each repeat rule that could not make its task, named: its client (else
     Internal), the rule or its task, and the task number. */
  select count(*)::int,
         string_agg(w.label, '; ' order by w.at) filter (where w.n <= 5),
         (array_agg(w.task order by w.at) filter (where w.task is not null))[1]
    into v_rules, v_names, v_task
    from (select coalesce(c.name, 'Internal') || ': ' || coalesce(nullif(btrim(x.name), ''), public.ops_title(t), 'Repeating task')
                 || coalesce(' (' || public.ops_serial(t.task_no) || ')', '') as label,
                 x.last_error_at as at, t.id as task,
                 row_number() over (order by x.last_error_at) as n
            from public.ops_recurring_rules x
            left join public.ops_tasks t on t.id = x.source_task_id
            left join public.clients c on c.id = coalesce(case when t.id is not null then case when t.scope = 'client' then t.client_id end
                                                              else x.client_id end, x.client_id)
           where x.active and x.last_error_at >= v_since and x.last_error_at < p_now) w;

  /* The creator emails the portal sends by itself that failed or were not
     confirmed, and the nightly Bukku read: its job only wakes an edge
     function and succeeds either way, so the run writes a beat when it ends
     (`job_beats`), and none in 26 hours, or one that failed, is told
     (audit 2026-11-15). */
  select count(*)::int into v_mail from public.creator_emails e
   where e.status in ('failed', 'unknown', 'bounced') and e.created_at >= v_since and e.created_at < p_now;
  -- And the candidate emails the portal sends by itself (RETENTION AND JOBS HELD).
  select (select count(*) from public.hiring_candidates c
           where c.outcome_mail in ('failed', 'unknown') and c.outcome_mail_at >= v_since and c.outcome_mail_at < p_now)
       + (select count(*) from public.hiring_docs d
           where d.expire_mail in ('failed', 'unknown') and d.expire_mail_at >= v_since and d.expire_mail_at < p_now)
    into v_hire;
  /* The emails colleagues sent through the queue (UNDO SEND): one still
     waiting a quarter of an hour past its time (the drain is not woken), one
     the drain closed Not sent or Not confirmed, and the wake itself refused. */
  select count(*)::int into v_qlate from public.mail_queue q
   where q.status = 'queued' and q.send_at < p_now - interval '15 minutes';
  select count(*)::int into v_qfail from public.mail_queue q
   where q.status in ('failed', 'unknown') and q.closed_at >= v_since and q.closed_at < p_now;
  select 'emails waiting to send could not be sent' into v_kick
    from public.job_beats b where b.job = 'mail-queue-kick' and not b.ok and b.ran_at >= v_since and b.ran_at < p_now;
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job j where j.jobname = 'bukku-read-nightly' and j.active) then
    select case when b.job is null or b.ran_at < p_now - interval '26 hours' then 'the nightly read from Bukku did not run'
                when not b.ok then 'the nightly read from Bukku failed: ' || coalesce(b.detail, 'no reason given') end
      into v_bukku
      from (select 1) one left join public.job_beats b on b.job = 'bukku-nightly';
    end if;
  end if;
  if v_runs = 0 and v_sweeps = 0 and not v_quiet and v_rules = 0 and v_wa = 0 and v_agent = 0 and v_mail = 0 and v_hire = 0 and v_bukku is null
     and v_qlate = 0 and v_qfail = 0 and v_kick is null then
    return jsonb_build_object('failed', 0, 'told', 0);
  end if;
  v_words := concat_ws('; ',
    case when v_self > 0 then 'the morning check of scheduled jobs failed ' || v_self ||
                              case when v_self = 1 then ' time' else ' times' end end,
    nullif((select string_agg((e ->> 'job') || ' failed ' || (e ->> 'failed') ||
                              case when (e ->> 'failed')::int = 1 then ' time' else ' times' end, '; ')
              from jsonb_array_elements(v_jobs) e where e ->> 'job' <> 'jobs-watch'), ''),
    case when v_sweeps > 0 then 'the S3 report was filed as failed' end,
    case when v_quiet then 'the S3 report did not arrive' end,
    case when v_wa > 0 then v_wa || case when v_wa = 1 then ' automatic WhatsApp message' else ' automatic WhatsApp messages' end
                            || ' failed to send' end,
    v_bukku,
    v_kick,
    case when v_qlate > 0 then v_qlate || case when v_qlate = 1 then ' email is' else ' emails are' end
                               || ' more than 15 minutes late to send' end,
    case when v_qfail > 0 then v_qfail || case when v_qfail = 1 then ' email from a colleague was not sent or not confirmed'
                                              else ' emails from colleagues were not sent or not confirmed' end end,
    case when v_mail > 0 then v_mail || case when v_mail = 1 then ' creator email was not sent or not confirmed'
                                            else ' creator emails were not sent or not confirmed' end end,
    case when v_hire > 0 then v_hire || case when v_hire = 1 then ' candidate email was not sent or not confirmed'
                                            else ' candidate emails were not sent or not confirmed' end end,
    case when v_agent > 0 then v_agent || case when v_agent = 1 then ' scheduled Assistant action' else ' scheduled Assistant actions' end
                               || ' could not be done' end,
    case when v_rules > 0 then v_rules || case when v_rules = 1 then ' repeating task could' else ' repeating tasks could' end
                               || ' not be made: ' || v_names
                               || case when v_rules > 5 then ' and ' || (v_rules - 5) || ' more' else '' end end) || '.';
  insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
  select t.id, v_task, 'jobs.failed',
         case when v_since < p_now - interval '25 hours' then 'Scheduled jobs failed since the last check'
              else 'Scheduled jobs failed in the last 24 hours' end,
         v_words, 'jobs.failed.' || v_day || '.' || t.id
    from public.team_members t
   where t.active
     and (t.is_admin
          or (not exists (select 1 from public.team_members o where o.active and o.is_admin)
              and public.level_rank(t.access ->> 'team') >= 3))
  on conflict (dedupe_key) do nothing;
  get diagnostics v_told = row_count;
  return jsonb_build_object('failed', v_runs + v_sweeps + case when v_quiet then 1 else 0 end + v_rules + v_wa + v_agent + v_mail + v_hire
      + case when v_bukku is null then 0 else 1 end + v_qlate + v_qfail + case when v_kick is null then 0 else 1 end,
    'queued_late', v_qlate, 'queue_failed', v_qfail, 'queue_kick', v_kick, 'whatsapp', v_wa, 'creator_mail', v_mail, 'candidate_mail', v_hire, 'bukku', v_bukku,
    'assistant', v_agent, 'jobs', v_jobs, 'self', v_self, 'since', v_since, 'sweeps', v_sweeps, 'sweep_missing', v_quiet,
    'repeats', v_rules, 'told', v_told);
end $$;
revoke all on function public.jobs_watch(timestamptz) from public, anon, authenticated;

create or replace function public.quotation_cycle_lines(p_id uuid, p_cycle int, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q public.quotations;
  v_out jsonb := '[]'::jsonb;
  e jsonb;
  v_months int; v_month boolean; v_pct numeric; v_rate numeric; v_unit numeric;
  v_sst numeric; v_tax text; v_sku text;
  g record; v_last int; v_amt numeric; v_q numeric;
begin
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null then return v_out; end if;
  if p_kind = 'budget' then
    for e in select x from jsonb_array_elements(coalesce(q.totals->'ads', '[]'::jsonb)) x loop
      v_month := coalesce(e->>'freq', 'monthly') = 'monthly';
      v_months := greatest(1, coalesce((e->>'months')::int, 1));
      if (v_month and p_cycle <= v_months) or (not v_month and p_cycle = 1) then
        v_unit := round(coalesce((e->>'budget')::numeric, (e->>'amount')::numeric, 0), 2);
        if v_unit > 0 then
          -- a brand's own budget named after its brand (QUOTATION ADVERTISING PER BRAND)
          v_out := v_out || jsonb_build_object('label', public.quote_line_label(q.totals, jsonb_build_object('brand', e->'brand', 'label', 'Advertising budget · ' ||
            case lower(coalesce(e->>'platform', '')) when 'meta' then 'Meta' when 'tiktok' then 'TikTok' when 'google' then 'Google'
              when 'xhs' then 'rednote' when 'rednote' then 'rednote' else initcap(coalesce(e->>'platform', 'Other')) end)),
            'qty', 1, 'unit', v_unit, 'sst', 0);
        end if;
      end if;
    end loop;
    return v_out;
  end if;
  for e in select x from jsonb_array_elements(coalesce(q.lines, '[]'::jsonb)) x loop
    if coalesce((e->>'in_plan')::boolean, false) then continue; end if;
    v_month := e->>'basis' = 'month';
    v_months := greatest(1, coalesce((e->>'months')::int, (q.totals->>'term')::int, 1));
    if not ((v_month and p_cycle <= v_months) or (not v_month and p_cycle = 1)) then continue; end if;
    v_rate := coalesce((e->>'rate')::numeric, 0);
    v_pct := case when v_month then coalesce((e->>'pct')::numeric, (q.totals->>'term_pct')::numeric, 0) else 0 end;
    v_unit := round(v_rate * (1 + v_pct / 100), 2);
    v_sst := coalesce((e->>'tax_pct')::numeric, (e->>'sst')::numeric, (q.totals->>'sst_pct')::numeric, 0);
    v_tax := null;
    -- The line's chosen tax code (`tax_code`, the quotation's own word;
    -- `tax`, an older line's).
    if coalesce(nullif(e->>'tax_code', ''), e->>'tax', '') <> '' then
      select t.bukku_id into v_tax from public.tax_codes t where t.code = coalesce(nullif(e->>'tax_code', ''), e->>'tax');
    end if;
    if v_tax is null and v_sst > 0 then
      select t.bukku_id into v_tax from public.tax_codes t
       where t.active and t.rate = v_sst and t.bukku_id is not null
       order by (t.code ilike 'SV%') desc, t.code limit 1;
    end if;
    v_sku := null;
    if coalesce(e->>'slug', '') <> '' then
      select nullif(btrim(s.sku), '') into v_sku from public.services s where s.slug = e->>'slug';
    end if;
    v_out := v_out || jsonb_strip_nulls(jsonb_build_object('label', public.quote_line_label(q.totals, e),
      'qty', coalesce((e->>'qty')::numeric, 1), 'unit', v_unit, 'sst', v_sst, 'tax', v_tax, 'sku', v_sku,
      'pct', case when v_pct <> 0 then v_pct end, 'month', v_month,
      '_g', case when v_month and v_pct <> 0 then v_sst::text || '|' || v_pct::text end,
      '_v', coalesce((e->>'qty')::numeric, 1) * v_rate));
  end loop;
  for g in
    select x->>'_g' as k, max((x->>'pct')::numeric) as p, sum((x->>'_v')::numeric) as gsub,
           sum((x->>'qty')::numeric * (x->>'unit')::numeric) as billed, max(i) as last
      from jsonb_array_elements(v_out) with ordinality t(x, i)
     where x ? '_g' group by x->>'_g'
  loop
    v_amt := g.gsub + round(g.gsub * g.p / 100, 2) - g.billed;
    if v_amt <> 0 then
      v_last := g.last::int - 1;
      v_q := (v_out->v_last->>'qty')::numeric;
      v_amt := round(v_q * (v_out->v_last->>'unit')::numeric + v_amt, 2);
      v_out := jsonb_set(v_out, array[v_last::text], (v_out->v_last) || jsonb_build_object('qty', 1, 'unit', v_amt,
        'label', case when v_q <> 1 then trim(to_char(v_q, 'FM999990.##')) || ' × ' else '' end || (v_out->v_last->>'label')));
    end if;
  end loop;
  select coalesce(jsonb_agg((x - '_g') - '_v' order by i), '[]'::jsonb) into v_out
    from jsonb_array_elements(v_out) with ordinality t(x, i);
  return v_out;
end $$;
revoke all on function public.quotation_cycle_lines(uuid, integer, text) from public, anon, authenticated;

-- END OF EMAILS CLOSED AND TAX CODES CARRIED ---------------------------------

select public.functions_tidy();

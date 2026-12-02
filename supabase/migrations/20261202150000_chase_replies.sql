-- The chase reads replies (spec module 5: "Replies are read: a promised date
-- snoozes reminders until then; an attachment is filed as a roster; anything
-- else goes to a person").
--
--   * chase_replies: one row per email a job's contact sends after a chase
--     email went out for that job. The row carries what was read from it: a
--     promised date offered to the office as a one-click snooze (never taken
--     on its own), and which attached files were filed as rosters.
--   * A reply from a contact with more than one open job has no job until a
--     person picks one.
--   * jobs.chase_snoozed_until: the daily clock drafts no chase step for a
--     job through that date.

alter table public.jobs
  add column chase_snoozed_until date,
  add column chase_snoozed_by    uuid references public.profiles(id) on delete set null,
  add column chase_snoozed_at    timestamptz;

-- Where an emailed roster came from, so one attachment is filed once.
alter table public.roster_files add column source_ref text check (source_ref is null or length(source_ref) <= 300);
create unique index roster_files_source_ref_key on public.roster_files (company_id, source_ref) where source_ref is not null;

create table public.chase_replies (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  message_id         uuid not null unique references public.support_messages(id) on delete cascade,
  conversation_id    uuid not null references public.support_conversations(id) on delete cascade,
  job_id             uuid references public.jobs(id) on delete cascade,
  candidate_job_ids  uuid[] not null default '{}',
  from_address       text not null,
  received_at        timestamptz not null,
  -- Reading the words for a promised date.
  read_status        text not null default 'pending' check (read_status in ('pending', 'done', 'failed', 'off')),
  read_attempts      int not null default 0,
  promised_date      date,
  promised_quote     text check (promised_quote is null or length(promised_quote) <= 400),
  suggestion         text not null default 'none' check (suggestion in ('none', 'suggested', 'accepted', 'dismissed')),
  decided_by         uuid references public.profiles(id) on delete set null,
  decided_at         timestamptz,
  -- Filing the attachments as rosters.
  file_status        text not null default 'pending' check (file_status in ('pending', 'done', 'none', 'failed')),
  file_attempts      int not null default 0,
  filed_count        int not null default 0,
  created_at         timestamptz not null default now(),
  check (suggestion = 'none' or promised_date is not null)
);
create index chase_replies_job_idx on public.chase_replies (job_id, received_at desc);
create index chase_replies_company_open_idx on public.chase_replies (company_id, created_at desc);
create index chase_replies_conversation_idx on public.chase_replies (conversation_id);
create index chase_replies_decided_by_idx on public.chase_replies (decided_by);
create index jobs_chase_snoozed_by_idx on public.jobs (chase_snoozed_by) where chase_snoozed_by is not null;

alter table public.chase_replies enable row level security;
grant select on public.chase_replies to authenticated;   -- written by the server job and the functions below
grant all on public.chase_replies to service_role;

create policy chase_replies_select on public.chase_replies for select to authenticated
  using (company_id = private.current_company_id() and private.is_staff());

-- The jobs an address could be writing about: it is a contact on the job, the
-- job is being planned with a photo day still ahead, and a chase email for
-- that job has gone out.
create or replace function private.chase_jobs_for(p_company uuid, p_address text, p_today date)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct j.id), '{}')
  from public.jobs j
  join public.job_contacts jc on jc.job_id = j.id
  join public.contacts c on c.id = jc.contact_id
  where j.company_id = p_company and j.status = 'planning'
    and c.email is not null
    and lower(btrim(p_address)) = any (regexp_split_to_array(lower(btrim(c.email)), '[,;[:space:]]+'))
    and exists (select 1 from public.photo_days pd
                where pd.job_id = j.id and pd.status = 'scheduled' and pd.date >= p_today)
    and exists (select 1 from public.clock_log l
                join public.agent_actions a on a.id = l.action_id
                where l.company_id = p_company and l.job_id = j.id and l.kind like 'chase.%' and a.status = 'sent')
$$;
revoke all on function private.chase_jobs_for(uuid, text, date) from public;

-- Server only. Makes a row for each recent inbound email from such a contact
-- that has none yet, and returns how many it made. A conversation with no job
-- yet is tied to the job when there is exactly one.
create or replace function public.chase_replies_scan(p_company uuid, p_today date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  r      record;
  v_jobs uuid[];
  v_job  uuid;
  v_made int := 0;
begin
  if auth.uid() is not null then
    raise exception 'reply reading runs from the server only';
  end if;
  for r in
    select m.id, m.conversation_id, m.from_address, m.sent_at, (m.attachments is null) as unchecked,
           coalesce(jsonb_array_length(m.attachments), 0) as files
    from public.support_messages m
    where m.company_id = p_company and m.direction = 'in' and m.from_address is not null
      and m.created_at > now() - interval '14 days'
      and not exists (select 1 from public.chase_replies x where x.message_id = m.id)
    order by m.sent_at
    limit 500
  loop
    v_jobs := private.chase_jobs_for(p_company, r.from_address, p_today);
    continue when cardinality(v_jobs) = 0;
    -- Wait for the sync to say what came with the message.
    continue when r.unchecked;
    v_job := case when cardinality(v_jobs) = 1 then v_jobs[1] end;
    insert into public.chase_replies (company_id, message_id, conversation_id, job_id, candidate_job_ids,
                                      from_address, received_at, file_status)
    values (p_company, r.id, r.conversation_id, v_job, v_jobs, lower(btrim(r.from_address)), r.sent_at,
            case when r.files = 0 then 'none' else 'pending' end)
    on conflict (message_id) do nothing;
    if found then
      v_made := v_made + 1;
      if v_job is not null then
        update public.support_conversations c
        set job_id = v_job, organization_id = coalesce(c.organization_id, (select org_id from public.jobs where id = v_job))
        where c.id = r.conversation_id and c.job_id is null;
      end if;
    end if;
  end loop;
  return v_made;
end;
$$;
revoke all on function public.chase_replies_scan(uuid, date) from public, anon, authenticated;
grant execute on function public.chase_replies_scan(uuid, date) to service_role;

-- Server only. Reading a reply spends from the same daily and monthly cap as
-- Ask SNAP. Returns {run_id} or {stop}.
create or replace function public.chase_read_begin(p_company uuid, p_reply uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day   numeric := private.setting_number(p_company, 'agent.daily_budget_usd', 0);
  v_month numeric := private.setting_number(p_company, 'agent.monthly_budget_usd', null);
  v_spend record;
  v_id    uuid;
begin
  if auth.uid() is not null then
    raise exception 'reply reading runs from the server only';
  end if;
  if v_day <= 0 then return jsonb_build_object('stop', 'off'); end if;
  select * into v_spend from private.agent_spend(p_company);
  if coalesce(v_spend.today, 0) >= v_day then return jsonb_build_object('stop', 'day'); end if;
  if v_month is not null and coalesce(v_spend.month, 0) >= v_month then
    return jsonb_build_object('stop', 'month');
  end if;
  insert into public.agent_runs (company_id, trigger, status, input)
  values (p_company, 'chase_reply', 'running', jsonb_build_object('reply_id', p_reply))
  returning id into v_id;
  return jsonb_build_object('run_id', v_id);
end;
$$;
revoke all on function public.chase_read_begin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chase_read_begin(uuid, uuid) to service_role;

-- "Snooze until then": the office accepts the suggestion.
create or replace function public.chase_snooze_accept(p_reply uuid)
returns date language plpgsql security definer set search_path = '' as $$
declare
  v public.chase_replies%rowtype;
begin
  select * into v from public.chase_replies where id = p_reply and company_id = private.current_company_id() for update;
  if v.id is null or not private.can_edit_ops() then
    raise exception 'you cannot snooze this job''s reminders';
  end if;
  if v.job_id is null then raise exception 'pick the job this reply is about first'; end if;
  if v.suggestion <> 'suggested' then raise exception 'that suggestion is no longer open'; end if;
  update public.jobs set chase_snoozed_until = v.promised_date, chase_snoozed_by = auth.uid(), chase_snoozed_at = now()
  where id = v.job_id;
  update public.chase_replies set suggestion = 'accepted', decided_by = auth.uid(), decided_at = now() where id = v.id;
  -- Older open suggestions for the job are settled by this one.
  update public.chase_replies set suggestion = 'dismissed', decided_by = auth.uid(), decided_at = now()
  where job_id = v.job_id and suggestion = 'suggested' and id <> v.id;
  return v.promised_date;
end;
$$;
revoke all on function public.chase_snooze_accept(uuid) from public, anon;
grant execute on function public.chase_snooze_accept(uuid) to authenticated;

create or replace function public.chase_suggestion_dismiss(p_reply uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_ops() then raise exception 'you cannot dismiss this suggestion'; end if;
  update public.chase_replies set suggestion = 'dismissed', decided_by = auth.uid(), decided_at = now()
  where id = p_reply and company_id = private.current_company_id() and suggestion = 'suggested';
  if not found then raise exception 'that suggestion is no longer open'; end if;
end;
$$;
revoke all on function public.chase_suggestion_dismiss(uuid) from public, anon;
grant execute on function public.chase_suggestion_dismiss(uuid) to authenticated;

-- Reminders start again for a job.
create or replace function public.chase_snooze_clear(p_job uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_ops() then raise exception 'you cannot change this job''s reminders'; end if;
  update public.jobs set chase_snoozed_until = null, chase_snoozed_by = auth.uid(), chase_snoozed_at = now()
  where id = p_job and company_id = private.current_company_id() and chase_snoozed_until is not null;
  if not found then raise exception 'this job''s reminders are not snoozed'; end if;
end;
$$;
revoke all on function public.chase_snooze_clear(uuid) from public, anon;
grant execute on function public.chase_snooze_clear(uuid) to authenticated;

-- A reply from a contact with more than one open job: a person says which
-- job it is about, or that it is about none of them (p_job null).
create or replace function public.chase_reply_assign(p_reply uuid, p_job uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.chase_replies%rowtype;
begin
  select * into v from public.chase_replies where id = p_reply and company_id = private.current_company_id() for update;
  if v.id is null or not private.can_edit_ops() then
    raise exception 'you cannot place this reply';
  end if;
  if v.job_id is not null or cardinality(v.candidate_job_ids) = 0 then
    raise exception 'that reply is already placed';
  end if;
  if p_job is null then
    update public.chase_replies
    set candidate_job_ids = '{}', suggestion = case when suggestion = 'suggested' then 'dismissed' else suggestion end,
        file_status = case when file_status = 'pending' then 'none' else file_status end,
        decided_by = auth.uid(), decided_at = now()
    where id = v.id;
    return;
  end if;
  if not (p_job = any (v.candidate_job_ids)) then
    raise exception 'that job is not one this contact could be writing about';
  end if;
  update public.chase_replies set job_id = p_job where id = v.id;
  update public.support_conversations c
  set job_id = p_job, organization_id = coalesce(c.organization_id, (select org_id from public.jobs where id = p_job))
  where c.id = v.conversation_id and c.job_id is null;
end;
$$;
revoke all on function public.chase_reply_assign(uuid, uuid) from public, anon;
grant execute on function public.chase_reply_assign(uuid, uuid) to authenticated;

-- The daily clock, unchanged except that a snoozed job's chase waits (no log
-- row is written, so the step due on the day the snooze ends is drafted then).
create or replace function public.clock_due(p_company uuid, p_today date)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_items     jsonb := '[]'::jsonb;
  v_remind    int := private.setting_number(p_company, 'holds.reminder_days', 5)::int;
  v_weeks_due int := private.setting_number(p_company, 'chase.weeks_due', 3)::int;
  v_assignee  uuid;
  v_steps     text[] := array['request', 'reminder', 'due_soon', 'at_risk'];
  v_weeks     int[];
  r           record;
  v_imported  boolean;
  v_step      int;
  v_missing   text[];
  v_key       text;
begin
  if auth.uid() is not null then
    raise exception 'the daily clock runs from the server only';
  end if;
  v_weeks := array[
    private.setting_number(p_company, 'chase.weeks_request', 8)::int,
    private.setting_number(p_company, 'chase.weeks_reminder', 5)::int,
    private.setting_number(p_company, 'chase.weeks_due_soon', 4)::int,
    private.setting_number(p_company, 'chase.weeks_at_risk', 3)::int];
  select (value #>> '{}')::uuid into v_assignee from public.settings
  where company_id = p_company and key = 'chase.call_assignee' and jsonb_typeof(value) = 'string';

  -- 1. Lapsed holds release. The date goes back on the board.
  for r in
    select h.id, h.job_id from public.date_holds h
    where h.company_id = p_company and h.status = 'held' and h.expires_on < p_today
  loop
    perform public.release_hold(r.id, 'Hold lapsed with no answer', 'no_reply');
    insert into public.clock_log (company_id, key, kind, job_id, outcome, run_on)
    values (p_company, 'release:' || r.id, 'hold.release', r.job_id, 'released', p_today)
    on conflict (company_id, key) do nothing;
  end loop;

  -- 2. Reminders before a hold releases, once per window (an extension
  --    moves expires_on, so it earns a new reminder).
  for r in
    select h.id, h.job_id, h.expires_on, j.org_id
    from public.date_holds h join public.jobs j on j.id = h.job_id
    where h.company_id = p_company and h.status = 'held'
      and h.expires_on - p_today <= v_remind
  loop
    v_key := 'hold_reminder:' || r.id || ':' || r.expires_on;
    if not exists (select 1 from public.clock_log where company_id = p_company and key = v_key) then
      v_items := v_items || jsonb_build_object('kind', 'holds.remind', 'key', v_key, 'job_id', r.job_id,
        'org_id', r.org_id, 'hold_id', r.id, 'expires_on', r.expires_on);
    end if;
  end loop;

  -- 3. The chase, on each confirmed job's own clock. Jobs imported from
  --    Notion are planned in Notion until cutover, so they stay out unless
  --    the company turns chase.include_imported on. They are skipped with no
  --    log row, so the right step is drafted once they are let in.
  select coalesce((select value = 'true'::jsonb from public.settings
                   where company_id = p_company and key = 'chase.include_imported'), false)
    into v_imported;

  for r in
    select j.id as job_id, j.org_id, j.name, min(pd.date) as first_date
    from public.jobs j join public.photo_days pd on pd.job_id = j.id
    where j.company_id = p_company and j.status = 'planning' and pd.date >= p_today
      and pd.status = 'scheduled'
      and (v_imported or j.notion_page_id is null)
      and (j.chase_snoozed_until is null or j.chase_snoozed_until < p_today)
    group by j.id
  loop
    -- The latest step whose time has come.
    v_step := null;
    for i in reverse 4..1 loop
      if r.first_date - p_today <= v_weeks[i] * 7 then
        v_step := i;
        exit;
      end if;
    end loop;
    continue when v_step is null;
    v_key := 'chase:' || r.job_id || ':' || v_steps[v_step];
    continue when exists (select 1 from public.clock_log where company_id = p_company and key = v_key);

    -- Earlier steps never sent are skipped, not sent late.
    for i in 1..v_step - 1 loop
      insert into public.clock_log (company_id, key, kind, job_id, outcome, run_on)
      values (p_company, 'chase:' || r.job_id || ':' || v_steps[i], 'chase.' || v_steps[i], r.job_id, 'skipped', p_today)
      on conflict (company_id, key) do nothing;
    end loop;

    v_missing := coalesce(private.job_missing(r.job_id), '{}');
    if cardinality(v_missing) = 0 then
      insert into public.clock_log (company_id, key, kind, job_id, outcome, missing, run_on)
      values (p_company, v_key, 'chase.' || v_steps[v_step], r.job_id, 'not_needed', v_missing, p_today);
      continue;
    end if;

    if v_steps[v_step] = 'due_soon' and not exists (
         select 1 from public.clock_log where company_id = p_company and key = 'chase:' || r.job_id || ':call') then
      insert into public.tasks (company_id, job_id, org_id, title, notes, assignee_id, due_on)
      values (p_company, r.job_id, r.org_id, 'Call ' || r.name || ' about what is missing',
              'Still missing: ' || array_to_string(v_missing, ', ') || '. Due ' ||
              to_char(r.first_date - v_weeks_due * 7, 'Mon DD') || '.',
              v_assignee, p_today + 1);
      insert into public.clock_log (company_id, key, kind, job_id, outcome, missing, run_on)
      values (p_company, 'chase:' || r.job_id || ':call', 'chase.call', r.job_id, 'task', v_missing, p_today);
    end if;

    v_items := v_items || jsonb_build_object('kind', 'chase.' || v_steps[v_step], 'key', v_key,
      'job_id', r.job_id, 'org_id', r.org_id, 'first_date', r.first_date,
      'due_on', r.first_date - v_weeks_due * 7, 'missing', to_jsonb(v_missing));
  end loop;

  return v_items;
end;
$$;
revoke all on function public.clock_due(uuid, date) from public, anon, authenticated;
grant execute on function public.clock_due(uuid, date) to service_role;

-- The owner's morning brief: one short post a day on Owner home, written by
-- the assistant from figures the platform already holds.
--
--   owner_briefs   one row per writing. The daily job writes version 1 for a
--                  day; an owner or admin may ask for it to be written again
--                  (a new style, say), which adds a version and keeps the old
--                  ones. The facts the model was given are kept beside the
--                  words, so a brief can always be checked against them.
--
-- Settings (owner and admin edit them in Settings):
--   brief.enabled    the daily job writes a brief
--   brief.style      which house style it is written in
--   brief.direction  the owner's own "write it like this" note
--   brief.model      the model that writes it (falls back to agent.model)
--
-- Every writing is a row in agent_runs with its cost, so it counts against
-- the same daily and monthly caps as Ask SNAP. Owner and admin read briefs;
-- nobody writes the table directly.

create table public.owner_briefs (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  brief_date  date not null,
  version     int not null default 1 check (version between 1 and 20),
  style       text not null check (style ~ '^[a-z_]{1,40}$'),
  headline    text not null check (length(btrim(headline)) between 1 and 200),
  body        text not null check (length(btrim(body)) between 1 and 20000),
  facts       jsonb not null default '{}'::jsonb,
  run_id      uuid references public.agent_runs(id) on delete set null,
  model       text,
  cost_usd    numeric(10, 4) not null default 0,
  -- Who asked for this writing; null when the daily job wrote it.
  asked_by    uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (company_id, brief_date, version)
);
create index owner_briefs_recent_idx on public.owner_briefs (company_id, brief_date desc, version desc);

alter table public.owner_briefs enable row level security;
revoke all on public.owner_briefs from anon, authenticated;
grant select on public.owner_briefs to authenticated;
grant all on public.owner_briefs to service_role;

create policy owner_briefs_select on public.owner_briefs for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_owner_or_admin()));

insert into public.settings (company_id, key, value)
select id, 'brief.enabled', 'true'::jsonb from public.companies
on conflict (company_id, key) do nothing;
insert into public.settings (company_id, key, value)
select id, 'brief.style', '"newsletter"'::jsonb from public.companies
on conflict (company_id, key) do nothing;

-- How many writings one day may have: the morning one and five more.
create or replace function private.owner_brief_max_versions()
returns int language sql immutable set search_path = '' as $$ select 6 $$;
revoke all on function private.owner_brief_max_versions() from public;

-- Opens a run for one writing. Returns the run id, or the reason there is
-- none: 'off' (switched off, or no spending cap), 'day' or 'month' (cap
-- reached), 'done' (the daily job already wrote today's), 'limit' (the day
-- has all its versions), 'busy' (one is being written now).
create or replace function private.owner_brief_open(p_company uuid, p_date date, p_asker uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day     numeric := private.setting_number(p_company, 'agent.daily_budget_usd', 0);
  v_month   numeric := private.setting_number(p_company, 'agent.monthly_budget_usd', null);
  v_enabled boolean;
  v_spend   record;
  v_have    int;
  v_id      uuid;
begin
  if p_company is null or p_date is null then raise exception 'a brief needs a company and a day'; end if;
  -- One opening at a time per company, so two calls cannot both pass the checks.
  perform pg_advisory_xact_lock(hashtextextended('owner_brief:' || p_company::text, 0));

  if p_asker is null then
    select value = 'true'::jsonb into v_enabled from public.settings where company_id = p_company and key = 'brief.enabled';
    if not coalesce(v_enabled, false) then return jsonb_build_object('stop', 'off'); end if;
  end if;
  if v_day <= 0 then return jsonb_build_object('stop', 'off'); end if;

  select count(*) into v_have from public.owner_briefs where company_id = p_company and brief_date = p_date;
  if p_asker is null and v_have > 0 then return jsonb_build_object('stop', 'done'); end if;
  if v_have >= private.owner_brief_max_versions() then return jsonb_build_object('stop', 'limit'); end if;

  -- A run that never reported back stops counting as running after five minutes.
  update public.agent_runs set status = 'failed', error = 'no result was recorded', finished_at = now()
  where company_id = p_company and trigger = 'owner_brief' and status = 'running'
    and started_at < now() - interval '5 minutes';
  if exists (select 1 from public.agent_runs
             where company_id = p_company and trigger = 'owner_brief' and status = 'running') then
    return jsonb_build_object('stop', 'busy');
  end if;

  select * into v_spend from private.agent_spend(p_company);
  if coalesce(v_spend.today, 0) >= v_day then return jsonb_build_object('stop', 'day'); end if;
  if v_month is not null and coalesce(v_spend.month, 0) >= v_month then
    return jsonb_build_object('stop', 'month');
  end if;

  insert into public.agent_runs (company_id, trigger, status, input)
  values (p_company, 'owner_brief', 'running', jsonb_build_object('date', p_date, 'asked_by', p_asker))
  returning id into v_id;
  return jsonb_build_object('run_id', v_id);
end;
$$;
revoke all on function private.owner_brief_open(uuid, date, uuid) from public;

-- Closes a run with what it cost and, when it worked, saves the brief as the
-- day's next version. Returns the brief's id, or null for a failed run.
create or replace function private.owner_brief_close(
  p_company uuid, p_asker uuid, p_run uuid, p_ok boolean, p_date date, p_style text,
  p_headline text, p_body text, p_facts jsonb, p_model text,
  p_input_tokens int, p_output_tokens int, p_cost_usd numeric, p_error text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_version int;
  v_id      uuid;
begin
  if p_cost_usd is null or p_cost_usd < 0 or p_cost_usd > 5 then raise exception 'that cost is out of range'; end if;
  perform pg_advisory_xact_lock(hashtextextended('owner_brief:' || p_company::text, 0));

  update public.agent_runs
     set status = case when p_ok then 'succeeded' else 'failed' end,
         model = p_model,
         input_tokens = greatest(coalesce(p_input_tokens, 0), 0),
         output_tokens = greatest(coalesce(p_output_tokens, 0), 0),
         cost_usd = p_cost_usd,
         error = left(p_error, 500),
         finished_at = now()
   where id = p_run and company_id = p_company and trigger = 'owner_brief' and status = 'running'
     and (input ->> 'date')::date = p_date
     and (input ->> 'asked_by') is not distinct from p_asker::text;
  if not found then raise exception 'that brief is not being written'; end if;
  if not p_ok then return null; end if;

  select coalesce(max(version), 0) + 1 into v_version
    from public.owner_briefs where company_id = p_company and brief_date = p_date;
  insert into public.owner_briefs (company_id, brief_date, version, style, headline, body, facts, run_id, model, cost_usd, asked_by)
  values (p_company, p_date, v_version, p_style, btrim(p_headline), btrim(p_body), coalesce(p_facts, '{}'::jsonb), p_run, p_model, p_cost_usd, p_asker)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.owner_brief_close(uuid, uuid, uuid, boolean, date, text, text, text, jsonb, text, int, int, numeric, text) from public;

-- The daily job (no signed-in person).
create or replace function public.owner_brief_begin_server(p_company uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then raise exception 'the morning brief is written from the server only'; end if;
  return private.owner_brief_open(p_company, p_date, null);
end;
$$;
revoke all on function public.owner_brief_begin_server(uuid, date) from public, anon, authenticated;
grant execute on function public.owner_brief_begin_server(uuid, date) to service_role;

create or replace function public.owner_brief_finish_server(
  p_company uuid, p_run uuid, p_ok boolean, p_date date, p_style text,
  p_headline text, p_body text, p_facts jsonb, p_model text,
  p_input_tokens int, p_output_tokens int, p_cost_usd numeric, p_error text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then raise exception 'the morning brief is written from the server only'; end if;
  return private.owner_brief_close(p_company, null, p_run, p_ok, p_date, p_style, p_headline, p_body, p_facts, p_model,
                                   p_input_tokens, p_output_tokens, p_cost_usd, p_error);
end;
$$;
revoke all on function public.owner_brief_finish_server(uuid, uuid, boolean, date, text, text, text, jsonb, text, int, int, numeric, text) from public, anon, authenticated;
grant execute on function public.owner_brief_finish_server(uuid, uuid, boolean, date, text, text, text, jsonb, text, int, int, numeric, text) to service_role;

-- "Write it again", pressed by an owner or admin on Owner home.
create or replace function public.owner_brief_begin(p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_me      uuid := (select auth.uid());
  v_today   date;
begin
  if v_company is null or v_me is null or not private.is_owner_or_admin() then
    raise exception 'the brief is for the owner and admins';
  end if;
  select (now() at time zone c.time_zone)::date into v_today from public.companies c where c.id = v_company;
  if p_date is distinct from v_today then raise exception 'only today''s brief can be written again'; end if;
  return private.owner_brief_open(v_company, p_date, v_me);
end;
$$;
revoke all on function public.owner_brief_begin(date) from public, anon;
grant execute on function public.owner_brief_begin(date) to authenticated;

create or replace function public.owner_brief_finish(
  p_run uuid, p_ok boolean, p_date date, p_style text,
  p_headline text, p_body text, p_facts jsonb, p_model text,
  p_input_tokens int, p_output_tokens int, p_cost_usd numeric, p_error text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_me      uuid := (select auth.uid());
begin
  if v_company is null or v_me is null or not private.is_owner_or_admin() then
    raise exception 'the brief is for the owner and admins';
  end if;
  return private.owner_brief_close(v_company, v_me, p_run, p_ok, p_date, p_style, p_headline, p_body, p_facts, p_model,
                                   p_input_tokens, p_output_tokens, p_cost_usd, p_error);
end;
$$;
revoke all on function public.owner_brief_finish(uuid, boolean, date, text, text, text, jsonb, text, int, int, numeric, text) from public, anon;
grant execute on function public.owner_brief_finish(uuid, boolean, date, text, text, text, jsonb, text, int, int, numeric, text) to authenticated;

-- Orders and money per day for one company, for the daily job. A signed-in
-- person uses order_daily_totals, which RLS scopes to their company.
create or replace function public.order_daily_totals_for(p_company uuid, p_from date, p_to date)
returns table (order_date date, orders int, prepay_orders int, gross numeric, net_pay numeric)
language sql stable security definer set search_path = '' as $$
  select o.order_date,
         count(*)::int,
         (count(*) filter (where o.order_type = 'prepay'))::int,
         coalesce(sum(o.total), 0),
         coalesce(sum(o.net_pay), 0)
    from public.captura_orders o
   where o.company_id = p_company
     and o.order_date between p_from and p_to
     and o.order_type <> 'internal'
   group by o.order_date
$$;
revoke all on function public.order_daily_totals_for(uuid, date, date) from public, anon, authenticated;
grant execute on function public.order_daily_totals_for(uuid, date, date) to service_role;

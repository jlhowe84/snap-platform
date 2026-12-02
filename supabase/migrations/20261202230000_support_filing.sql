-- =============================================================================
-- Support desk: filing. What a conversation is about, how the writer sounds,
-- and which orders it concerns.
--
-- A server job reads each new customer conversation once and records three
-- observations: a category from the company's list ("About"), the writer's
-- sentiment, and the order numbers they wrote. A person's choice of category
-- always wins: once someone picks one, the server never changes it.
--
-- The reading spends from the same daily and monthly cap as Ask SNAP.
--
-- Nothing here adds a table. The new columns live on support_conversations
-- and are covered by its existing policies; the guard below keeps people from
-- writing the observations.
-- =============================================================================

alter table public.support_conversations
  add column category_by   text check (category_by in ('ai', 'person')),
  add column sentiment     text check (sentiment in ('positive', 'neutral', 'upset')),
  add column order_numbers text[] not null default '{}',
  add column file_status   text not null default 'pending' check (file_status in ('pending', 'done', 'failed')),
  add column file_attempts int not null default 0,
  add column filed_at      timestamptz;

-- A category already on a conversation was typed by a person.
update public.support_conversations set category_by = 'person' where category is not null;

create index support_conversations_to_file_idx on public.support_conversations (company_id, last_message_at desc)
  where file_status = 'pending';

-- People may change the assignee, status, category, league and job. The mail
-- facts and the observations are the server's. A person changing the category
-- is recorded, so the server leaves it alone from then on.
create or replace function private.guard_support_conversation()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- pg_trigger_depth() is 1 for a direct update. The message trigger
  -- updates from depth 2, and is the only other writer.
  if auth.uid() is not null and pg_trigger_depth() = 1 then
    if (
       new.id, new.company_id, new.mailbox, new.gmail_thread_id, new.subject, new.customer_email,
       new.customer_name, new.first_message_at, new.last_message_at, new.last_inbound_at,
       new.first_response_at, new.created_at,
       new.sentiment, new.order_numbers, new.file_status, new.file_attempts, new.filed_at
     ) is distinct from (
       old.id, old.company_id, old.mailbox, old.gmail_thread_id, old.subject, old.customer_email,
       old.customer_name, old.first_message_at, old.last_message_at, old.last_inbound_at,
       old.first_response_at, old.created_at,
       old.sentiment, old.order_numbers, old.file_status, old.file_attempts, old.filed_at
     ) then
      raise exception 'only the assignee, status, category, league and job of a conversation can be changed';
    end if;
    if new.category is distinct from old.category then
      new.category_by := 'person';
    else
      new.category_by := old.category_by;
    end if;
  end if;
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at := now();
    new.closed_by := auth.uid();
  elsif new.status <> 'closed' then
    new.closed_at := null;
    new.closed_by := null;
  else
    new.closed_at := old.closed_at;
    new.closed_by := old.closed_by;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_support_conversation() from public;

-- The one-way key the order ledger keeps in place of a buyer's email
-- (lib/orders/map.ts buyerKey builds the same value).
create or replace function private.buyer_key(p_company uuid, p_email text)
returns text language sql immutable set search_path = '' as $$
  select case when p_email is null or position('@' in p_email) = 0 then null
    else left(encode(sha256(convert_to(p_company::text || ':' || lower(trim(p_email)), 'UTF8')), 'hex'), 16) end
$$;
revoke all on function private.buyer_key(uuid, text) from public;

-- The orders a conversation concerns: the numbers the customer wrote that are
-- in the ledger ("written"), then the latest orders bought with the
-- customer's email address ("address"). With the job and league of each.
create or replace function private.support_orders(p_conversation uuid)
returns table (
  order_id bigint, source text, order_date date, order_type text, status text, fulfillment text,
  delivery text, total numeric, refunded numeric, gallery_title text,
  job_id uuid, job_name text, org_id uuid, org_name text
) language sql stable security definer set search_path = '' as $$
  with c as (
    select sc.company_id, sc.order_numbers, private.buyer_key(sc.company_id, sc.customer_email) as key
    from public.support_conversations sc where sc.id = p_conversation
  ), picked as (
    select o.*, case when o.order_id::text = any (c.order_numbers) then 'written' else 'address' end as source
    from c join public.captura_orders o on o.company_id = c.company_id
    where o.order_id::text = any (c.order_numbers) or (c.key is not null and o.buyer_key = c.key)
  )
  select p.order_id, p.source, p.order_date, p.order_type, p.status, p.fulfillment, p.delivery, p.total, p.refunded,
         g.title, j.id, j.name, org.id, org.name
  from picked p
  left join public.captura_galleries g on g.company_id = p.company_id and g.gallery_id = p.gallery_id
  left join lateral (
    -- A gallery held by more than one job names no job.
    select (array_agg(jl.job_id))[1] as job_id from public.job_links jl
    where jl.company_id = p.company_id and jl.captura_gallery_id = p.gallery_id
    having count(*) = 1
  ) l on true
  left join public.jobs j on j.id = l.job_id
  left join public.organizations org on org.id = j.org_id
  order by (p.source = 'written') desc, p.ordered_at desc
  limit 8
$$;
revoke all on function private.support_orders(uuid) from public;

-- For the people who work the desk. The support role cannot read the order
-- ledger itself; this shows only the orders tied to a conversation they can open.
create or replace function public.support_conversation_orders(p_conversation uuid)
returns table (
  order_id bigint, source text, order_date date, order_type text, status text, fulfillment text,
  delivery text, total numeric, refunded numeric, gallery_title text,
  job_id uuid, job_name text, org_id uuid, org_name text
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() or not exists (
    select 1 from public.support_conversations sc
    where sc.id = p_conversation and sc.company_id = private.current_company_id()
  ) then
    raise exception 'that conversation was not found';
  end if;
  return query select * from private.support_orders(p_conversation);
end;
$$;
revoke all on function public.support_conversation_orders(uuid) from public, anon;
grant execute on function public.support_conversation_orders(uuid) to authenticated;

-- Server only. Filing a conversation spends from the same daily and monthly
-- cap as Ask SNAP. Returns {run_id} or {stop}.
create or replace function public.support_file_begin(p_company uuid, p_conversation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day   numeric := private.setting_number(p_company, 'agent.daily_budget_usd', 0);
  v_month numeric := private.setting_number(p_company, 'agent.monthly_budget_usd', null);
  v_spend record;
  v_id    uuid;
begin
  if auth.uid() is not null then
    raise exception 'filing runs from the server only';
  end if;
  if v_day <= 0 then return jsonb_build_object('stop', 'off'); end if;
  select * into v_spend from private.agent_spend(p_company);
  if coalesce(v_spend.today, 0) >= v_day then return jsonb_build_object('stop', 'day'); end if;
  if v_month is not null and coalesce(v_spend.month, 0) >= v_month then
    return jsonb_build_object('stop', 'month');
  end if;
  insert into public.agent_runs (company_id, trigger, status, input)
  values (p_company, 'support_file', 'running', jsonb_build_object('conversation_id', p_conversation))
  returning id into v_id;
  return jsonb_build_object('run_id', v_id);
end;
$$;
revoke all on function public.support_file_begin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.support_file_begin(uuid, uuid) to service_role;

-- Server only. Records what was observed. The category is written only when
-- nobody has chosen one. When every order found points at one job and the
-- conversation has none, it is tied to that job and its league.
create or replace function public.support_file_finish(
  p_company uuid, p_conversation uuid, p_category text, p_sentiment text, p_orders text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_jobs uuid[];
begin
  if auth.uid() is not null then
    raise exception 'filing runs from the server only';
  end if;
  update public.support_conversations set
    category      = case when category is null and category_by is null then nullif(trim(p_category), '') else category end,
    category_by   = case when category is null and category_by is null and nullif(trim(p_category), '') is not null then 'ai' else category_by end,
    sentiment     = p_sentiment,
    order_numbers = coalesce((select array_agg(distinct n) from unnest(p_orders) n where n ~ '^\d{4,14}$'), '{}'),
    file_status   = 'done',
    file_attempts = file_attempts + 1,
    filed_at      = now()
  where id = p_conversation and company_id = p_company;

  select array_agg(distinct o.job_id) into v_jobs from private.support_orders(p_conversation) o where o.job_id is not null;
  if coalesce(array_length(v_jobs, 1), 0) = 1 then
    update public.support_conversations set
      job_id = v_jobs[1],
      organization_id = coalesce(organization_id, (select j.org_id from public.jobs j where j.id = v_jobs[1]))
    where id = p_conversation and company_id = p_company and job_id is null;
  end if;
end;
$$;
revoke all on function public.support_file_finish(uuid, uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.support_file_finish(uuid, uuid, text, text, text[]) to service_role;

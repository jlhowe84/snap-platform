-- =============================================================================
-- Support desk: planning mail and customer support, told apart.
--
-- Every conversation has a kind. "planning" is mail with a league about
-- planning a photo day; "customer" is everything else (parents, orders).
-- The server guesses: a conversation is planning when one of its inbound
-- messages was written to the planning address (the name before the @ of the
-- mail.from_planning setting, at any domain), or when the writer is a contact
-- on a job. A planning conversation is also tied to that contact's job (the
-- one with the next photo day ahead, else the most recent), unless a job is
-- already set.
--
-- The guess only ever moves customer to planning, and never touches a
-- conversation whose kind a person has set by hand.
-- =============================================================================

alter table public.support_conversations
  add column kind text not null default 'customer' check (kind in ('customer', 'planning')),
  add column kind_set_by uuid references public.profiles(id) on delete set null,
  add column kind_set_at timestamptz;
create index support_conversations_kind_idx on public.support_conversations (company_id, kind, status, last_message_at desc);
create index support_conversations_kind_set_by_idx on public.support_conversations (kind_set_by);

-- A person changing the kind is recorded as that person; nobody can write
-- the record of who set it.
create or replace function private.support_kind_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.kind is distinct from old.kind then
    new.kind_set_by := auth.uid();
    new.kind_set_at := now();
  else
    new.kind_set_by := old.kind_set_by;
    new.kind_set_at := old.kind_set_at;
  end if;
  return new;
end;
$$;
revoke all on function private.support_kind_stamp() from public;
create trigger support_conversations_kind_stamp before update on public.support_conversations
  for each row execute function private.support_kind_stamp();

create or replace function private.support_classify(p_conv uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c        public.support_conversations%rowtype;
  v_name   text;
  v_to     boolean := false;
  v_job    uuid;
begin
  select * into c from public.support_conversations where id = p_conv;
  if c.id is null or c.kind_set_by is not null then
    return;
  end if;

  select nullif(split_part(lower(trim(s.value #>> '{}')), '@', 1), '') into v_name
  from public.settings s
  where s.company_id = c.company_id and s.key = 'mail.from_planning' and jsonb_typeof(s.value) = 'string';
  if v_name is not null then
    select exists (
      select 1
      from public.support_messages m, unnest(m.to_addresses || m.cc_addresses) a
      where m.conversation_id = c.id and m.direction = 'in'
        and split_part(lower(trim(a)), '@', 1) = v_name
    ) into v_to;
  end if;

  if c.customer_email is not null then
    select jc.job_id into v_job
    from public.contacts k
    join public.job_contacts jc on jc.contact_id = k.id and jc.company_id = k.company_id
    left join lateral (
      select min(d.date) filter (where d.date >= current_date) as next_day, max(d.date) as last_day
      from public.photo_days d where d.job_id = jc.job_id
    ) pd on true
    where k.company_id = c.company_id and lower(c.customer_email) = any (private.email_addresses(k.email))
    order by pd.next_day asc nulls last, pd.last_day desc nulls last, jc.job_id
    limit 1;
  end if;

  if v_to or v_job is not null then
    update public.support_conversations
    set kind = 'planning', job_id = coalesce(job_id, v_job),
        organization_id = coalesce(organization_id, (select j.org_id from public.jobs j where j.id = coalesce(job_id, v_job)))
    where id = c.id and (kind <> 'planning' or (job_id is null and v_job is not null));
  end if;
end;
$$;
revoke all on function private.support_classify(uuid) from public;

create or replace function private.support_message_kind()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.support_classify(new.conversation_id);
  return new;
end;
$$;
revoke all on function private.support_message_kind() from public;
-- Named to run after support_messages_added, which stamps the conversation.
create trigger support_messages_kind after insert on public.support_messages
  for each row when (new.direction = 'in') execute function private.support_message_kind();

-- Looks at every conversation again, for an owner or admin: after the
-- planning address changes, older mail written to it becomes planning mail.
create or replace function public.support_reclassify()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_before integer;
  v_after  integer;
  r        record;
begin
  if not private.is_owner_or_admin() then
    raise exception 'only an owner or admin can sort the support desk again';
  end if;
  select count(*) into v_before from public.support_conversations
  where company_id = private.current_company_id() and kind = 'planning';
  for r in select id from public.support_conversations
           where company_id = private.current_company_id() and kind = 'customer' and kind_set_by is null loop
    perform private.support_classify(r.id);
  end loop;
  select count(*) into v_after from public.support_conversations
  where company_id = private.current_company_id() and kind = 'planning';
  return v_after - v_before;
end;
$$;
revoke all on function public.support_reclassify() from public, anon;
grant execute on function public.support_reclassify() to authenticated;

-- The conversations already stored.
do $$
declare r record;
begin
  for r in select id from public.support_conversations loop
    perform private.support_classify(r.id);
  end loop;
end;
$$;

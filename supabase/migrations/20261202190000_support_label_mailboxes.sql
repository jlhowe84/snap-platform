-- =============================================================================
-- Support desk: mail read from a person's own mailbox through their label
-- (setting mail.label_mailboxes) is planning mail. The classifier gains that
-- one rule; nothing else changes.
-- =============================================================================

create or replace function private.support_classify(p_conv uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c        public.support_conversations%rowtype;
  v_name   text;
  v_to     boolean := false;
  v_label  boolean := false;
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

  -- Read from a person's own mailbox through their label: they put it on the
  -- planning desk by labeling it.
  select exists (
    select 1
    from public.settings s, jsonb_array_elements(s.value) e
    where s.company_id = c.company_id and s.key = 'mail.label_mailboxes' and jsonb_typeof(s.value) = 'array'
      and lower(trim(e->>'mailbox')) = lower(c.mailbox)
  ) into v_label;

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

  if v_to or v_label or v_job is not null then
    update public.support_conversations
    set kind = 'planning', job_id = coalesce(job_id, v_job),
        organization_id = coalesce(organization_id, (select j.org_id from public.jobs j where j.id = coalesce(job_id, v_job)))
    where id = c.id and (kind <> 'planning' or (job_id is null and v_job is not null));
  end if;
end;
$$;
revoke all on function private.support_classify(uuid) from public;

-- =============================================================================
-- Production steps: who does a step by default, and steps that only some jobs
-- need. Starting production gives each task its step's owner and leaves out a
-- step the job's delivery method rules out. A job whose delivery method is
-- not set yet gets the step, so nothing is skipped by a missing answer.
-- =============================================================================

alter table public.playbook_steps
  add column default_assignee_id uuid references public.profiles(id) on delete set null,
  add column only_delivery public.delivery_method;

create index playbook_steps_default_assignee_idx on public.playbook_steps (default_assignee_id) where default_assignee_id is not null;

create or replace function public.start_production(p_job uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_last date;
  v_delivery public.delivery_method;
  v_added int;
begin
  if v_company is null or not private.can_edit_ops() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.jobs where id = p_job and company_id = v_company and status in ('planning', 'in_production')) then
    raise exception 'this job cannot start production' using errcode = '22023';
  end if;
  select max(date) into v_last from public.photo_days where job_id = p_job;
  select delivery_method into v_delivery from public.jobs where id = p_job;

  update public.jobs
     set status = 'in_production', production_started_at = coalesce(production_started_at, now())
   where id = p_job;

  insert into public.tasks (company_id, job_id, playbook_step_id, title, due_on, assignee_id, created_by)
  select v_company, p_job, s.id, s.name,
         case when v_last is not null and s.offset_days is not null then v_last + s.offset_days end,
         -- Only a person who is still active in this company is given the task.
         (select pr.id from public.profiles pr where pr.id = s.default_assignee_id and pr.company_id = v_company and pr.active),
         auth.uid()
    from public.playbook_steps s
    join public.playbooks p on p.id = s.playbook_id
   where p.company_id = v_company and p.kind = 'production' and p.active and s.active
     and (s.only_delivery is null or v_delivery is null or s.only_delivery = v_delivery)
     and not exists (select 1 from public.tasks t where t.job_id = p_job and t.playbook_step_id = s.id)
   order by s.position;
  get diagnostics v_added = row_count;
  return v_added;
end $$;

revoke all on function public.start_production(uuid) from public, anon;
grant execute on function public.start_production(uuid) to authenticated;

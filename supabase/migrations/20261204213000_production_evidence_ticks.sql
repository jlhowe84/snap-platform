-- =============================================================================
-- Production steps that tick themselves. A production step may carry an
-- evidence rule ({"kind": "import_done"} or {"kind": "nas_copy_done"}); when
-- the iMac helper's report first shows that thing is true for a job, the job's
-- open task for that step is finished with nobody's name on it and the counts
-- it was judged on. It happens once, when the evidence first turns true, so a
-- person who presses Undo afterwards is not overruled by the next report.
-- =============================================================================

alter table public.playbook_steps
  add constraint playbook_steps_evidence_rule_kind check (
    evidence_rule is null
    or (jsonb_typeof(evidence_rule) = 'object' and evidence_rule->>'kind' in ('import_done', 'nas_copy_done'))
  );

create or replace function private.tick_production_evidence(p_job uuid, p_kind text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_done int;
begin
  update public.tasks t
     set status = 'done',
         completed_at = now(),
         completed_by = null,
         evidence = case p_kind
                      when 'import_done' then jsonb_build_object(
                        'kind', p_kind, 'images', e.import_images_max, 'parts', jsonb_array_length(e.import_parts))
                      else jsonb_build_object(
                        'kind', p_kind, 'images', coalesce(e.nas_session_images, e.upload_images, 0))
                    end
    from public.playbook_steps s
    join public.playbooks p on p.id = s.playbook_id,
         public.job_folder_evidence e
   where t.job_id = p_job
     and t.playbook_step_id = s.id
     and p.kind = 'production'
     and s.evidence_rule->>'kind' = p_kind
     and e.job_id = p_job
     and t.status in ('todo', 'in_progress', 'waiting')
     and case p_kind when 'import_done' then e.import_done_at is not null
                     when 'nas_copy_done' then e.upload_done_at is not null
                     else false end;
  get diagnostics v_done = row_count;
  return v_done;
end $$;
revoke all on function private.tick_production_evidence(uuid, text) from public, anon, authenticated;

create or replace function private.job_folder_evidence_ticks()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.import_done_at is not null and (tg_op = 'INSERT' or old.import_done_at is null) then
    perform private.tick_production_evidence(new.job_id, 'import_done');
  end if;
  if new.upload_done_at is not null and (tg_op = 'INSERT' or old.upload_done_at is null) then
    perform private.tick_production_evidence(new.job_id, 'nas_copy_done');
  end if;
  return null;
end $$;

create trigger job_folder_evidence_ticks
  after insert or update on public.job_folder_evidence
  for each row execute function private.job_folder_evidence_ticks();

-- Starting production also ticks what the helper had already seen, for a job
-- whose photos were imported before anyone pressed Start.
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
  if v_added > 0 then
    perform private.tick_production_evidence(p_job, 'import_done');
    perform private.tick_production_evidence(p_job, 'nas_copy_done');
  end if;
  return v_added;
end $$;

revoke all on function public.start_production(uuid) from public, anon;
grant execute on function public.start_production(uuid) to authenticated;

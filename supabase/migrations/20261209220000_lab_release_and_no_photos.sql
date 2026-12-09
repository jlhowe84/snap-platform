-- Lab release day and the no-photos check on its step.
--
--   playbook_steps.panel        'no_photos' marks the production step the
--                               "prepay orders with no photos" check is shown
--                               under.
--   playbook_steps.lab_release  marks the step where a job's orders are
--                               released to the lab. Its task's due date is the
--                               planned release day: it shows on the calendar
--                               and the owner home, and the step's owner gets a
--                               notice that morning.
--   tasks.due_reminded_on       the day the release-day notice last went out,
--                               so a second run the same day does nothing and a
--                               moved date is reminded again.
--
-- Which steps carry the marks is company data, set outside this migration.

alter table public.playbook_steps drop constraint if exists playbook_steps_panel_check;
alter table public.playbook_steps
  add constraint playbook_steps_panel_check check (panel is null or panel in ('team_qa', 'comp_board', 'no_photos'));

alter table public.playbook_steps add column lab_release boolean not null default false;
alter table public.tasks add column due_reminded_on date;

alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check
  check (kind in ('task.assigned', 'date.changed', 'queue.at_risk', 'makeup.booked', 'makeup.upcoming', 'support.note', 'support.answered', 'lab.release_due'));
alter table public.notice_mutes drop constraint notice_mutes_kind_check;
alter table public.notice_mutes add constraint notice_mutes_kind_check
  check (kind in ('task.assigned', 'date.changed', 'queue.at_risk', 'makeup.booked', 'makeup.upcoming', 'support.note', 'support.answered', 'lab.release_due'));

-- The release-day notice, called by the daily job: the owner of each open
-- lab release step due today gets one notice. Returns how many steps it
-- covered.
create or replace function public.lab_release_reminders(p_company uuid, p_today date)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
  r       record;
begin
  for r in
    select t.id, t.assignee_id, t.job_id, j.name as job
    from public.tasks t
    join public.playbook_steps s on s.id = t.playbook_step_id and s.lab_release
    join public.jobs j on j.id = t.job_id
    where t.company_id = p_company
      and t.due_on = p_today
      and t.status in ('todo', 'in_progress', 'waiting')
      and t.assignee_id is not null
      and t.due_reminded_on is distinct from p_today
  loop
    perform private.notify(p_company, r.assignee_id, 'lab.release_due',
      'Release orders to the lab today: ' || r.job,
      'Today is the planned release day for this job.',
      '/production/' || r.job_id);
    update public.tasks set due_reminded_on = p_today where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.lab_release_reminders(uuid, date) from public, anon, authenticated;
grant execute on function public.lab_release_reminders(uuid, date) to service_role;

-- =============================================================================
-- "Check the team folders now". The iMac helper checks a job's team folders by
-- itself, but only every 5 minutes and only once the files have looked the same
-- at two checks, so a person who has just finished downloading cut-outs waits
-- up to 10 minutes with nothing on screen. This lets the office ask for a check
-- of one job and see it happen.
--
--   helper_run_requests    one row each time someone presses the button. The
--                          helper's one-minute run sees it, says it has started,
--                          checks that job's team folders at once and says how
--                          it ended (summary: counts only, as in the log).
--   helper_devices         nas_mounted / nas_checked_at: whether the NAS was
--                          mounted at the helper's last one-minute look, so
--                          the board can say why nothing is being checked.
--   helper_status()        the newest connected computer's last sign of life,
--                          version and NAS state, for the office roles (the
--                          devices table itself stays owner and admin only).
--
-- Requests: read and added by the office roles (each in their own name);
-- everything after that is written by the server when the helper reports.
-- =============================================================================

create table public.helper_run_requests (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  job_id        uuid not null references public.jobs(id) on delete cascade,
  requested_by  uuid references public.profiles(id) on delete set null,
  requested_at  timestamptz not null default now(),
  state         text not null default 'requested' check (state in ('requested', 'running', 'finished', 'failed')),
  device_id     uuid references public.helper_devices(id) on delete set null,
  started_at    timestamptz,
  finished_at   timestamptz,
  summary       text check (summary is null or char_length(summary) <= 500)
);
create index helper_run_requests_job_idx on public.helper_run_requests (job_id, requested_at desc);
create index helper_run_requests_company_idx on public.helper_run_requests (company_id, state, requested_at desc);
create index helper_run_requests_requested_by_idx on public.helper_run_requests (requested_by);
create index helper_run_requests_device_idx on public.helper_run_requests (device_id);

alter table public.helper_run_requests enable row level security;
revoke all on public.helper_run_requests from anon, authenticated;
grant select on public.helper_run_requests to authenticated;
-- Asking is the only thing a signed-in person does; the rest keeps its defaults.
grant insert (company_id, job_id, requested_by) on public.helper_run_requests to authenticated;
grant all on public.helper_run_requests to service_role;
create policy helper_run_requests_select on public.helper_run_requests for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));
create policy helper_run_requests_insert on public.helper_run_requests for insert to authenticated
  with check (
    company_id = (select private.current_company_id())
    and (select private.can_edit_ops())
    and requested_by = (select auth.uid())
    and exists (select 1 from public.jobs j where j.id = job_id and j.company_id = (select private.current_company_id()))
  );

alter table public.helper_devices
  add column nas_mounted boolean,
  add column nas_checked_at timestamptz;

create or replace function public.helper_status()
returns table (last_seen_at timestamptz, last_version text, nas_mounted boolean, nas_checked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.last_seen_at, d.last_version, d.nas_mounted, d.nas_checked_at
  from public.helper_devices d
  where d.company_id = private.current_company_id()
    and private.can_edit_ops()
    and d.revoked_at is null
  order by d.last_seen_at desc nulls last
  limit 1
$$;
revoke all on function public.helper_status() from public, anon;
grant execute on function public.helper_status() to authenticated;

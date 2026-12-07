-- =============================================================================
-- Team folder QA (production step "QA Team png folders & rename coach images
-- with TOP_"). Once a job's team cut-outs are on the NAS, the iMac helper
-- checks the TEAMS/PNG folders: duplicated people, coaches typed as players,
-- very small or empty teams, file names that do not parse. It adds TOP_ to
-- coach files, builds a contact sheet beside them, and reports the list here.
-- Images never leave the NAS; the list holds team and person names only.
--
--   playbook_steps.panel   'team_qa' marks the production step the list is
--                          shown under. The helper checks a job while that
--                          step is open on it.
--   job_team_qa            the latest check for each job: counts, how many
--                          coach files were renamed, the contact sheet.
--   job_qa_findings        one row per thing to look into. source says who
--                          found it (the helper now; a visual check and people
--                          later). The office ticks a line off when it is dealt
--                          with; a later check drops lines that no longer hold.
--
-- Read by the office roles. Written by the server when the helper reports;
-- the office may only tick a finding off or back on.
-- =============================================================================

alter table public.playbook_steps
  add column panel text check (panel is null or panel in ('team_qa'));

create table public.job_team_qa (
  job_id          uuid primary key references public.jobs(id) on delete cascade,
  company_id      uuid not null references public.companies(id) on delete cascade,
  device_id       uuid references public.helper_devices(id) on delete set null,
  folder          text not null,
  teams           int not null default 0 check (teams >= 0),
  cutouts         int not null default 0 check (cutouts >= 0),
  -- Coach files given TOP_ by the helper, over every check of this job.
  renamed         int not null default 0 check (renamed >= 0),
  -- Pages in the contact sheet in <job folder>/TEAMS/QA; null until one is made.
  sheets          int check (sheets is null or sheets >= 0),
  sheets_problem  text check (sheets_problem is null or char_length(sheets_problem) <= 400),
  checked_at      timestamptz not null default now()
);
create index job_team_qa_company_idx on public.job_team_qa (company_id);
create index job_team_qa_device_idx on public.job_team_qa (device_id);

alter table public.job_team_qa enable row level security;
revoke all on public.job_team_qa from anon, authenticated;
grant select on public.job_team_qa to authenticated;
grant all on public.job_team_qa to service_role;
create policy job_team_qa_select on public.job_team_qa for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));

create table public.job_qa_findings (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  job_id       uuid not null references public.jobs(id) on delete cascade,
  source       text not null default 'helper' check (source in ('helper', 'visual', 'person')),
  severity     text not null check (severity in ('fix', 'check', 'note')),
  kind         text not null check (kind ~ '^[a-z_]{1,40}$'),
  team         text not null default '' check (char_length(team) <= 200),
  detail       text not null check (length(btrim(detail)) between 1 and 500),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references public.profiles(id) on delete set null,
  unique (job_id, source, kind, team, detail)
);
create index job_qa_findings_company_idx on public.job_qa_findings (company_id);
create index job_qa_findings_resolved_by_idx on public.job_qa_findings (resolved_by);

alter table public.job_qa_findings enable row level security;
revoke all on public.job_qa_findings from anon, authenticated;
grant select on public.job_qa_findings to authenticated;
-- Ticking a line off is the only change a signed-in person makes.
grant update (resolved_at, resolved_by) on public.job_qa_findings to authenticated;
grant all on public.job_qa_findings to service_role;
create policy job_qa_findings_select on public.job_qa_findings for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));
create policy job_qa_findings_update on public.job_qa_findings for update to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()))
  with check (company_id = (select private.current_company_id()) and (resolved_by is null or resolved_by = (select auth.uid())));

-- =============================================================================
-- Teams board (production step "Team Composites"). One row per team of a job,
-- so whoever builds the team composites can see, next to each team: how many
-- people Captura says belong in the composite, how many cut-outs are in the
-- team's folder on the NAS, and which finished composite files have been
-- saved. This takes over the fall Comp Board page.
--
--   playbook_steps.panel   'comp_board' marks the production step the board
--                          is shown under. The helper lists a job's team
--                          folders while that step is open on it.
--   job_comp_boards        one row per job: when Captura and the folder were
--                          last read, and the files in TEAMS/JPEG whose names
--                          match no team.
--   job_comp_teams         one row per team. Counts come from Captura (the
--                          server reads the gallery) and from the iMac helper
--                          (cut-outs, composite file names). People type the
--                          graphic name, sponsors and notes, and tick a team
--                          done.
--
-- This piece holds names and counts only; no images. Read by the desk roles
-- (owner, admin, office, support). Written by the server; a desk person may
-- change only the typed fields and the done tick, and only in their own name.
-- =============================================================================

alter table public.playbook_steps drop constraint if exists playbook_steps_panel_check;
alter table public.playbook_steps
  add constraint playbook_steps_panel_check check (panel is null or panel in ('team_qa', 'comp_board'));

create table public.job_comp_boards (
  job_id           uuid primary key references public.jobs(id) on delete cascade,
  company_id       uuid not null references public.companies(id) on delete cascade,
  device_id        uuid references public.helper_devices(id) on delete set null,
  folder           text check (folder is null or char_length(folder) <= 200),
  -- When the gallery was last read, and why the last read failed (if it did).
  captura_at       timestamptz,
  captura_problem  text check (captura_problem is null or char_length(captura_problem) <= 400),
  -- When the helper last listed TEAMS/PNG and TEAMS/JPEG.
  folder_at        timestamptz,
  -- Files in TEAMS/JPEG whose names match no team: [{"name": "...", "saved_at": "..."}].
  unmatched        jsonb not null default '[]'::jsonb check (jsonb_typeof(unmatched) = 'array')
);
create index job_comp_boards_company_idx on public.job_comp_boards (company_id);
create index job_comp_boards_device_idx on public.job_comp_boards (device_id);

alter table public.job_comp_boards enable row level security;
revoke all on public.job_comp_boards from anon, authenticated;
grant select on public.job_comp_boards to authenticated;
grant all on public.job_comp_boards to service_role;
create policy job_comp_boards_select on public.job_comp_boards for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));

create table public.job_comp_teams (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  job_id        uuid not null references public.jobs(id) on delete cascade,
  -- The Captura team name; the team's PNG folder and composite file carry the same name.
  name          text not null check (length(btrim(name)) between 1 and 200),
  -- From Captura. Null until the gallery has been read; in_captura is false
  -- for a folder on the NAS that matches no team in the gallery.
  in_captura    boolean not null default false,
  captura_group text check (captura_group is null or char_length(captura_group) <= 80),
  players       int check (players is null or players >= 0),
  coaches       int check (coaches is null or coaches >= 0),
  -- Everyone with a team pose image: the number that belongs in the composite.
  expected      int check (expected is null or expected >= 0),
  -- People with photos but no team pose, and names that appear twice: ["First Last", ...].
  no_pose       jsonb not null default '[]'::jsonb check (jsonb_typeof(no_pose) = 'array'),
  duplicates    jsonb not null default '[]'::jsonb check (jsonb_typeof(duplicates) = 'array'),
  -- From the helper. Null when the team has no folder in TEAMS/PNG.
  cutouts       int check (cutouts is null or cutouts >= 0),
  -- Finished composites in TEAMS/JPEG named after the team: [{"name": "...", "saved_at": "..."}].
  files         jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  -- Typed by people.
  graphic_name  text check (graphic_name is null or char_length(graphic_name) <= 200),
  sponsors      text check (sponsors is null or char_length(sponsors) <= 500),
  notes         text check (notes is null or char_length(notes) <= 2000),
  done_at       timestamptz,
  done_by       uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (job_id, name)
);
create index job_comp_teams_company_idx on public.job_comp_teams (company_id);
create index job_comp_teams_done_by_idx on public.job_comp_teams (done_by);

alter table public.job_comp_teams enable row level security;
revoke all on public.job_comp_teams from anon, authenticated;
grant select on public.job_comp_teams to authenticated;
-- The typed fields and the done tick are the only changes a signed-in person makes.
grant update (graphic_name, sponsors, notes, done_at, done_by) on public.job_comp_teams to authenticated;
grant all on public.job_comp_teams to service_role;
create policy job_comp_teams_select on public.job_comp_teams for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));
create policy job_comp_teams_update on public.job_comp_teams for update to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()))
  with check (company_id = (select private.current_company_id()) and (done_by is null or done_by = (select auth.uid())));

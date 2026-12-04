-- =============================================================================
-- Posing samples: a gallery of example poses per sport, for the crew on the day.
--
--   * posing_galleries: one gallery per sport (or group of sports). `sports`
--     lists the job sports it is the default for.
--   * posing_samples: the pictures in a gallery, in order, each with an
--     optional short title and a description. A sample with no picture yet is
--     a placeholder.
--   * jobs.posing_gallery_id / posing_off: the office's choice for one job.
--     Neither set means "match the job's sport".
--   * field_view(): now carries the job's gallery, so crew see it on the day
--     page without reading the tables themselves.
--
-- Pictures live in a private bucket with no policies. The server hands the
-- office a one-time upload link and signs short links for reading.
-- =============================================================================

create table public.posing_galleries (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  -- The job sports this gallery is the default for, as typed on jobs.
  sports      text[] not null default '{}' check (cardinality(sports) <= 20),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index posing_galleries_name_idx on public.posing_galleries (company_id, lower(btrim(name)));

create table public.posing_samples (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  gallery_id    uuid not null references public.posing_galleries(id) on delete cascade,
  position      int not null default 0,
  title         text check (char_length(title) <= 80),
  description   text check (char_length(description) <= 1000),
  -- Empty until a picture is uploaded. Always inside the gallery's own folder.
  storage_path  text check (
    storage_path is null
    or (position('..' in storage_path) = 0
        and left(storage_path, length(company_id::text) + length(gallery_id::text) + 2) = company_id::text || '/' || gallery_id::text || '/')
  ),
  mime_type     text check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes    int check (size_bytes > 0 and size_bytes <= 10485760),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((storage_path is null) = (mime_type is null) and (storage_path is null) = (size_bytes is null))
);
create index posing_samples_gallery_idx on public.posing_samples (gallery_id, position);
create index posing_samples_company_idx on public.posing_samples (company_id);

-- A sample belongs to the same company as its gallery.
create or replace function private.posing_sample_company()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.posing_galleries g where g.id = new.gallery_id and g.company_id = new.company_id) then
    raise exception 'that gallery belongs to another company';
  end if;
  return new;
end;
$$;
revoke all on function private.posing_sample_company() from public;
create trigger posing_samples_company before insert or update of gallery_id, company_id on public.posing_samples
  for each row execute function private.posing_sample_company();

create trigger posing_galleries_updated_at before update on public.posing_galleries
  for each row execute function private.set_updated_at();
create trigger posing_samples_updated_at before update on public.posing_samples
  for each row execute function private.set_updated_at();
create trigger posing_galleries_log after insert or update or delete on public.posing_galleries
  for each row execute function private.log_row_change();
create trigger posing_samples_log after insert or update or delete on public.posing_samples
  for each row execute function private.log_row_change();

-- RLS: staff read; owner, admin and office keep the galleries. Crew read
-- nothing here: the day page hands them the one gallery for their photo day.
alter table public.posing_galleries enable row level security;
alter table public.posing_samples enable row level security;
grant select, insert, update, delete on public.posing_galleries, public.posing_samples to authenticated;
grant all on public.posing_galleries, public.posing_samples to service_role;

do $$
declare
  t text;
begin
  foreach t in array array['posing_galleries', 'posing_samples'] loop
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (company_id = (select private.current_company_id()) and (select private.is_staff()))$p$, t);
    execute format($p$create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (company_id = (select private.current_company_id()) and (select private.can_edit_ops()))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$I for update to authenticated
      using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()))
      with check (company_id = (select private.current_company_id()) and (select private.can_edit_ops()))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated
      using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()))$p$, t);
  end loop;
end;
$$;

-- The office's choice on a job. Both empty: use the gallery for the job's sport.
alter table public.jobs
  add column posing_gallery_id uuid references public.posing_galleries(id) on delete set null,
  add column posing_off boolean not null default false;
create index jobs_posing_gallery_idx on public.jobs (posing_gallery_id) where posing_gallery_id is not null;

-- A job can only point at a gallery of its own company.
create or replace function private.job_posing_company()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.posing_gallery_id is not null and not exists (
    select 1 from public.posing_galleries g where g.id = new.posing_gallery_id and g.company_id = new.company_id
  ) then
    raise exception 'that gallery belongs to another company';
  end if;
  return new;
end;
$$;
revoke all on function private.job_posing_company() from public;
create trigger jobs_posing_company before insert or update of posing_gallery_id, company_id on public.jobs
  for each row execute function private.job_posing_company();

-- The gallery that matches a list of sports: the job's first sport that has
-- one wins. Letter case and stray spaces do not matter.
create or replace function private.posing_gallery_for_sports(p_company uuid, p_sports text[])
returns uuid language sql stable security definer set search_path = '' as $$
  select g.id
  from unnest(p_sports) with ordinality as s(sport, n)
  join public.posing_galleries g
    on g.company_id = p_company and g.active
   and exists (select 1 from unnest(g.sports) gs where lower(btrim(gs)) = lower(btrim(s.sport)))
  order by s.n, g.name
  limit 1
$$;
revoke all on function private.posing_gallery_for_sports(uuid, text[]) from public;
grant execute on function private.posing_gallery_for_sports(uuid, text[]) to authenticated, service_role;

-- The gallery a job shows: none when switched off, the office's pick when it
-- is still in use, otherwise the one for the job's sport.
create or replace function private.job_posing_gallery(p_job public.jobs)
returns uuid language sql stable security definer set search_path = '' as $$
  select case when p_job.posing_off then null else coalesce(
    (select g.id from public.posing_galleries g
     where g.id = p_job.posing_gallery_id and g.company_id = p_job.company_id and g.active),
    private.posing_gallery_for_sports(p_job.company_id, p_job.sports)) end
$$;
revoke all on function private.job_posing_gallery(public.jobs) from public;
grant execute on function private.job_posing_gallery(public.jobs) to authenticated, service_role;

-- For the job page: the gallery this job gets when left on "match the sport".
create or replace function public.job_posing_default(p_job_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select private.posing_gallery_for_sports(j.company_id, j.sports)
  from public.jobs j
  where j.id = p_job_id and j.company_id = private.current_company_id() and private.is_staff()
$$;
revoke all on function public.job_posing_default(uuid) from public, anon;
grant execute on function public.job_posing_default(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('posing-samples', 'posing-samples', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- The crew's photo day view, with the posing gallery added. Everything else is unchanged.
create or replace function public.field_view(p_photo_day uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_day public.photo_days%rowtype;
  v_job public.jobs%rowtype;
  v_staff boolean;
  v_crew uuid;
begin
  select * into v_day from public.photo_days where id = p_photo_day;
  if v_day.id is null or v_day.company_id <> private.current_company_id() then
    return null;
  end if;
  v_staff := private.is_staff();
  v_crew := private.my_crew_member_id();
  if not v_staff and not exists (
    select 1 from public.shifts s where s.photo_day_id = v_day.id and s.crew_member_id = v_crew and s.status = 'filled'
  ) then
    return null;
  end if;
  select * into v_job from public.jobs where id = v_day.job_id;

  return jsonb_build_object(
    'staff', v_staff,
    'day', jsonb_build_object(
      'id', v_day.id, 'date', v_day.date, 'status', v_day.status, 'start_time', v_day.start_time, 'end_time', v_day.end_time,
      'label', v_day.label, 'location_name', v_day.location_name, 'address', v_day.address, 'city', v_day.city,
      'state', v_day.state, 'zip', v_day.zip, 'location_details', v_day.location_details, 'indoor', v_day.indoor,
      'alt_indoor_location', v_day.alt_indoor_location, 'notes', v_day.notes, 'stations', v_day.stations),
    'job', jsonb_build_object(
      'id', v_job.id, 'name', v_job.name, 'sports', v_job.sports, 'team_photo_type', v_job.team_photo_type,
      'expected_teams', v_job.expected_teams, 'expected_subjects', v_job.expected_subjects, 'notes', v_job.notes),
    -- From the coordinator's planning form: how to find the league on arrival and who to ask for.
    'planning', (
      select jsonb_build_object(
               'arrival_notes', nullif(btrim(pf.answers ->> 'arrival_notes'), ''),
               'contact_name', nullif(btrim(pf.answers ->> 'day_of_contact_name'), ''),
               'contact_phone', nullif(btrim(pf.answers ->> 'day_of_contact_phone'), ''))
      from public.planning_forms pf where pf.job_id = v_job.id),
    -- The posing samples for this job, in the order the office set. Null when the job shows none.
    'posing', (
      select jsonb_build_object(
               'gallery', g.name,
               'samples', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ps.id, 'title', ps.title, 'description', ps.description, 'path', ps.storage_path)
                                  order by ps.position, ps.created_at, ps.id)
                 from public.posing_samples ps where ps.gallery_id = g.id), '[]'::jsonb))
      from public.posing_galleries g where g.id = private.job_posing_gallery(v_job)),
    'crew', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', c.full_name, 'position', s.position, 'station', s.station,
               'start_time', s.start_time, 'end_time', s.end_time, 'me', c.id = v_crew,
               'phone', case when v_staff then c.phone end)
             order by s.position, s.station nulls last, c.full_name)
      from public.shifts s join public.crew_members c on c.id = s.crew_member_id
      where s.photo_day_id = v_day.id and s.status = 'filled'), '[]'::jsonb),
    'kits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', k.code, 'station', o.station, 'status', o.status,
               'cameras', (select coalesce(jsonb_agg(coalesce(b.letter || ' ', '') || coalesce(b.model, '') order by b.letter), '[]'::jsonb)
                           from public.camera_bodies b where b.kit_id = k.id and b.active))
             order by o.station nulls last, k.code)
      from public.kit_checkouts o join public.kits k on k.id = o.kit_id
      where o.photo_day_id = v_day.id), '[]'::jsonb),
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object('name', ct.full_name, 'role', jc.role, 'phone', ct.phone, 'email', ct.email) order by ct.full_name)
      from public.job_contacts jc join public.contacts ct on ct.id = jc.contact_id
      where jc.job_id = v_job.id), '[]'::jsonb),
    'schedule', coalesce((
      select jsonb_agg(jsonb_build_object(
               'station', sl.station, 'starts_at', sl.starts_at, 'minutes', sl.minutes, 'kind', sl.kind,
               'label', coalesce(t.name || coalesce(' (' || t.division || ')', ''), sl.label), 'players', t.player_count)
             order by sl.starts_at, sl.station)
      from public.schedules sc join public.schedule_slots sl on sl.schedule_id = sc.id
      left join public.teams t on t.id = sl.team_id
      where sc.photo_day_id = v_day.id), '[]'::jsonb),
    'checklist', coalesce((
      select jsonb_agg(jsonb_build_object('section', i.section, 'name', i.name, 'outdoor_only', i.outdoor_only) order by i.position, i.name)
      from public.kit_checklist_items i
      where i.company_id = v_day.company_id and i.active
        and (not i.outdoor_only or v_day.indoor is distinct from true)), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.field_view(uuid) from public, anon;
grant execute on function public.field_view(uuid) to authenticated;

-- A starting gallery for every sport the company's jobs already name, each
-- with three placeholders to replace. Runs once; a company with no jobs gets none.
with sports as (
  select distinct on (j.company_id, lower(btrim(s))) j.company_id, btrim(s) as sport
  from public.jobs j, unnest(j.sports) s
  where btrim(s) <> ''
  order by j.company_id, lower(btrim(s)), btrim(s)
), made as (
  insert into public.posing_galleries (company_id, name, sports)
  select company_id, left(sport, 80), array[sport] from sports
  on conflict do nothing
  returning id, company_id
)
insert into public.posing_samples (company_id, gallery_id, position, title, description)
select m.company_id, m.id, n, 'Sample ' || n, 'Placeholder. Add a picture and a short note for the crew.'
from made m, generate_series(1, 3) n;

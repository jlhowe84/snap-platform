-- League logo on file, and the planning answers the crew needs on the day.
--
--   * organization_logos: one logo per league, kept until the league sends a
--     new one. The portal shows it to the coordinator, who confirms it is
--     still the one to use or uploads a replacement.
--   * set_league_logo() and confirm_league_logo(): the only way the row is
--     written, so a coordinator can never point it at another league's file.
--   * field_view(): now carries the arrival notes and the contact on the day
--     from the planning form. Crew cannot read planning_forms themselves.

create or replace function private.is_org_coordinator(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_role('coordinator')
     and exists (
       select 1 from public.job_coordinators c
       join public.jobs j on j.id = c.job_id
       where j.org_id = p_org_id and c.profile_id = auth.uid()
         and j.company_id = private.current_company_id()
     )
$$;
revoke all on function private.is_org_coordinator(uuid) from public;
grant execute on function private.is_org_coordinator(uuid) to authenticated, service_role;

create table public.organization_logos (
  org_id        uuid primary key references public.organizations(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  storage_path  text not null,
  file_name     text not null check (length(file_name) between 1 and 200),
  mime_type     text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf')),
  size_bytes    int not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by   uuid references public.profiles(id) on delete set null,
  uploaded_at   timestamptz not null default now(),
  -- The last time someone from the league (or the office) said this is still the logo to use.
  confirmed_by  uuid references public.profiles(id) on delete set null,
  confirmed_at  timestamptz not null default now()
);
create index organization_logos_company_idx on public.organization_logos (company_id);

create trigger organization_logos_log after insert or update or delete on public.organization_logos
  for each row execute function private.log_row_change();

alter table public.organization_logos enable row level security;
grant select on public.organization_logos to authenticated;   -- written only by the two functions below
grant all on public.organization_logos to service_role;

-- Staff see every league's logo; a coordinator sees the logo of a league they coordinate a job for.
create policy organization_logos_select on public.organization_logos for select to authenticated
  using (company_id = (select private.current_company_id())
         and ((select private.is_staff()) or (select private.is_org_coordinator(org_id))));

-- Records a newly uploaded logo for the job's league. Returns the path of
-- the file it replaces, if any, so the server can remove it.
create or replace function public.set_league_logo(p_job_id uuid, p_path text, p_file_name text, p_mime text, p_size int)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs%rowtype;
  v_old text;
begin
  select * into v_job from public.jobs where id = p_job_id and company_id = private.current_company_id();
  if v_job.id is null or not (private.can_edit_ops() or private.is_job_coordinator(p_job_id)) then
    raise exception 'you cannot change this league''s logo';
  end if;
  if v_job.org_id is null then
    raise exception 'this job is not linked to a league';
  end if;
  if p_path is null or position('..' in p_path) > 0
     or left(p_path, length(v_job.company_id::text || '/' || v_job.org_id::text || '/')) <> v_job.company_id::text || '/' || v_job.org_id::text || '/' then
    raise exception 'that file does not belong to this league';
  end if;

  select storage_path into v_old from public.organization_logos where org_id = v_job.org_id;
  insert into public.organization_logos (org_id, company_id, storage_path, file_name, mime_type, size_bytes, uploaded_by, confirmed_by)
  values (v_job.org_id, v_job.company_id, p_path, left(btrim(p_file_name), 200), p_mime, p_size, auth.uid(), auth.uid())
  on conflict (org_id) do update
    set storage_path = excluded.storage_path, file_name = excluded.file_name, mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes, uploaded_by = excluded.uploaded_by, uploaded_at = now(),
        confirmed_by = excluded.confirmed_by, confirmed_at = now();
  return case when v_old is distinct from p_path then v_old end;
end;
$$;
revoke all on function public.set_league_logo(uuid, text, text, text, int) from public, anon;
grant execute on function public.set_league_logo(uuid, text, text, text, int) to authenticated;

-- "Yes, this is still our logo."
create or replace function public.confirm_league_logo(p_job_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs%rowtype;
begin
  select * into v_job from public.jobs where id = p_job_id and company_id = private.current_company_id();
  if v_job.id is null or not (private.can_edit_ops() or private.is_job_coordinator(p_job_id)) then
    raise exception 'you cannot confirm this league''s logo';
  end if;
  update public.organization_logos set confirmed_by = auth.uid(), confirmed_at = now() where org_id = v_job.org_id;
  if not found then
    raise exception 'there is no logo on file to confirm';
  end if;
end;
$$;
revoke all on function public.confirm_league_logo(uuid) from public, anon;
grant execute on function public.confirm_league_logo(uuid) to authenticated;

-- Logos live in a private bucket with no policies. The server hands out a
-- short link after the caller has passed the RLS read above.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('league-logos', 'league-logos', false, 10485760,
            array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf'])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- The crew's photo day view, with the planning answers added. Everything else is unchanged.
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

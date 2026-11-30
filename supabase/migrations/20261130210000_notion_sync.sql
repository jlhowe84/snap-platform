-- =============================================================================
-- Notion sync. Until cutover the team still adds jobs to the Notion Jobs
-- database, one row per photo day. A scheduled server job reads those rows
-- and brings the new ones into Jobs and Photo days. It is one way: nothing is
-- ever written to Notion.
--
--   notion_job_rows  every Notion row the platform knows, and the photo day
--                    it became. A row listed here never comes in twice, so
--                    combining jobs or deleting a photo day here is not undone
--                    by the next sync.
--   notion_changes   what changed in Notion on a row already here. Nothing is
--                    overwritten: a person accepts or dismisses each change.
--
-- The sync is off unless setting notion.sync_enabled is true.
-- =============================================================================

create table public.notion_job_rows (
  company_id      uuid not null references public.companies(id) on delete cascade,
  notion_page_id  text not null check (notion_page_id ~ '^[0-9a-f]{32}$'),
  job_id          uuid references public.jobs(id) on delete set null,
  photo_day_id    uuid references public.photo_days(id) on delete set null,
  seen            jsonb,          -- the values last read from Notion
  note            text,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  missing_since   timestamptz,    -- no longer in Notion's list
  primary key (company_id, notion_page_id)
);
create index notion_job_rows_day_idx on public.notion_job_rows (photo_day_id);
create index notion_job_rows_job_idx on public.notion_job_rows (job_id);

create table public.notion_changes (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  notion_page_id  text not null,
  job_id          uuid references public.jobs(id) on delete cascade,
  photo_day_id    uuid references public.photo_days(id) on delete cascade,
  field           text not null check (field in (
                    'date', 'start_time', 'end_time', 'location_name', 'address',
                    'city', 'state', 'zip', 'status', 'removed')),
  old_value       text,
  new_value       text,
  status          text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  decided_by      uuid references public.profiles(id) on delete set null,
  foreign key (company_id, notion_page_id)
    references public.notion_job_rows (company_id, notion_page_id) on delete cascade
);
create unique index notion_changes_pending_idx
  on public.notion_changes (company_id, notion_page_id, field) where status = 'pending';
create index notion_changes_company_idx on public.notion_changes (company_id, status, created_at desc);
create index notion_changes_job_idx on public.notion_changes (job_id);
create index notion_changes_day_idx on public.notion_changes (photo_day_id);
create index notion_changes_decided_by_idx on public.notion_changes (decided_by);

alter table public.notion_job_rows enable row level security;
alter table public.notion_changes enable row level security;
grant select on public.notion_job_rows, public.notion_changes to authenticated;
grant all on public.notion_job_rows, public.notion_changes to service_role;

-- Office roles read both. Only the server job and the functions below write.
create policy notion_job_rows_select on public.notion_job_rows for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));
create policy notion_changes_select on public.notion_changes for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));

-- Notion's Status column as a job status and lab.
create or replace function private.notion_job_status(p text)
returns public.job_status language sql immutable set search_path = '' as $$
  select case p
    when 'In Production' then 'in_production'
    when 'Marco' then 'at_lab' when 'Alkit' then 'at_lab'
    when 'Delivered' then 'delivered' when 'Complete' then 'complete'
    when 'Archived' then 'archived' when 'Cancelled' then 'cancelled'
    else 'planning' end::public.job_status
$$;
create or replace function private.notion_job_lab(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'Marco' then 'marco' when 'Alkit' then 'alkit' end
$$;

-- Brings one new Notion row in, all or nothing. With p_job the row becomes a
-- photo day on that job (the same league, name and season); without it the
-- row becomes a new job. Called by the server job only. Calling it again for
-- the same row changes nothing.
create or replace function public.notion_add_row(p_company uuid, p_row jsonb, p_job uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_page   text := p_row ->> 'page_id';
  v_job    uuid := p_job;
  v_day    uuid;
  v_date   date := nullif(p_row ->> 'date', '')::date;
  v_status text := p_row ->> 'status';
begin
  if v_page is null or v_page !~ '^[0-9a-f]{32}$' then
    raise exception 'a Notion row needs its page id';
  end if;
  if v_date is null then
    raise exception 'a Notion row needs a date before it comes in';
  end if;
  select coalesce((select d.job_id from public.photo_days d where d.id = r.photo_day_id), r.job_id)
    into v_job
  from public.notion_job_rows r
  where r.company_id = p_company and r.notion_page_id = v_page;
  if found then
    return v_job;
  end if;
  v_job := p_job;

  if v_job is not null then
    perform 1 from public.jobs where id = v_job and company_id = p_company;
    if not found then raise exception 'job not found'; end if;
  else
    select id into v_job from public.jobs where company_id = p_company and notion_page_id = v_page;
    if v_job is null then
      insert into public.jobs (
        company_id, org_id, name, job_type, status, lab, production_stage, sports,
        expected_teams, expected_subjects, delivery_method, team_photo_type, sponsors, promo,
        coupon, imported_planning_stage, notion_page_id)
      values (
        p_company,
        (select o.id from public.organizations o
         where o.company_id = p_company and o.notion_page_id = p_row ->> 'account_page_id'),
        coalesce(nullif(btrim(p_row ->> 'name'), ''), '(no name in Notion)'),
        case p_row ->> 'job_type' when 'Event' then 'event' else 'photo_day' end,
        private.notion_job_status(v_status),
        private.notion_job_lab(v_status),
        case p_row ->> 'production_stage'
          when 'Import' then 'import' when 'Editing' then 'editing' when 'Upload' then 'upload'
          when 'Composites' then 'composites' when 'Gallery Prep' then 'gallery_prep'
          when 'QA/Marketing' then 'qa_marketing' when 'Complete' then 'complete'
        end::public.production_stage,
        coalesce(array(select jsonb_array_elements_text(coalesce(p_row -> 'sports', '[]'::jsonb))), '{}'),
        nullif(p_row ->> 'expected_teams', '')::numeric::int,
        nullif(p_row ->> 'expected_subjects', '')::numeric::int,
        case p_row ->> 'delivery'
          when 'League Delivery' then 'league_delivery'::public.delivery_method
          when 'Mailer' then 'mailer'::public.delivery_method end,
        case p_row ->> 'team_format'
          when 'Composite Team' then 'composite' when 'Traditional Team' then 'traditional' end,
        case p_row ->> 'sponsors' when 'Yes' then true when 'No' then false end,
        nullif(p_row ->> 'promo', ''),
        nullif(p_row ->> 'coupon', ''),
        nullif(p_row ->> 'planning_stage', ''),
        v_page)
      returning id into v_job;

      insert into public.job_links (job_id, company_id, captura_gallery_id, online_shop_url, notion_page_url)
      values (v_job, p_company,
              nullif(p_row ->> 'captura_id', '')::numeric::bigint,
              nullif(p_row ->> 'shop_url', ''),
              'https://app.notion.com/p/' || v_page)
      on conflict (job_id) do nothing;
    end if;
  end if;

  insert into public.photo_days (
    company_id, job_id, date, start_time, end_time, location_name, address, city, state, zip,
    location_details, indoor, alt_indoor_location)
  values (
    p_company, v_job, v_date,
    nullif(p_row ->> 'start_time', '')::time,
    nullif(p_row ->> 'end_time', '')::time,
    nullif(p_row ->> 'location_name', ''),
    nullif(p_row ->> 'address', ''),
    nullif(p_row ->> 'city', ''),
    nullif(p_row ->> 'state', ''),
    nullif(p_row ->> 'zip', ''),
    nullif(p_row ->> 'location_details', ''),
    case p_row ->> 'inside' when 'Inside' then true when 'Outside' then false end,
    nullif(p_row ->> 'alt_indoor', ''))
  returning id into v_day;

  insert into public.notion_job_rows (company_id, notion_page_id, job_id, photo_day_id, seen)
  values (p_company, v_page, v_job, v_day, p_row -> 'seen');

  insert into public.job_contacts (job_id, contact_id, company_id)
  select v_job, c.id, p_company
  from jsonb_array_elements_text(coalesce(p_row -> 'contact_page_ids', '[]'::jsonb)) u
  join public.contacts c on c.company_id = p_company and c.notion_page_id = u
  on conflict do nothing;

  return v_job;
end;
$$;
revoke all on function public.notion_add_row(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.notion_add_row(uuid, jsonb, uuid) to service_role;

-- A person decides a change. Accepting a time, place or status writes it to
-- the photo day or job. A new date, a cancellation or a removed row is never
-- written here: those go through Change date on the job page, so the date
-- change steps are not skipped, and the change is then dismissed.
create or replace function public.notion_change_decide(p_change uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  c         public.notion_changes%rowtype;
  v_job     uuid;
begin
  if v_company is null or not private.can_edit_ops() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into c from public.notion_changes
  where id = p_change and company_id = v_company and status = 'pending'
  for update;
  if not found then
    raise exception 'that change is no longer waiting';
  end if;

  if p_accept then
    if c.field in ('date', 'removed') or (c.field = 'status' and c.new_value = 'Cancelled') then
      raise exception 'use Change date on the job page for this one, then dismiss it here';
    end if;
    if c.field = 'status' then
      v_job := coalesce((select d.job_id from public.photo_days d where d.id = c.photo_day_id), c.job_id);
      if v_job is null then raise exception 'the job is no longer here'; end if;
      update public.jobs
      set status = private.notion_job_status(c.new_value),
          lab = coalesce(private.notion_job_lab(c.new_value), lab)
      where id = v_job and company_id = v_company;
    else
      if c.photo_day_id is null then raise exception 'the photo day is no longer here'; end if;
      update public.photo_days set
        start_time    = case when c.field = 'start_time' then nullif(c.new_value, '')::time else start_time end,
        end_time      = case when c.field = 'end_time' then nullif(c.new_value, '')::time else end_time end,
        location_name = case when c.field = 'location_name' then nullif(c.new_value, '') else location_name end,
        address       = case when c.field = 'address' then nullif(c.new_value, '') else address end,
        city          = case when c.field = 'city' then nullif(c.new_value, '') else city end,
        state         = case when c.field = 'state' then nullif(c.new_value, '') else state end,
        zip           = case when c.field = 'zip' then nullif(c.new_value, '') else zip end
      where id = c.photo_day_id and company_id = v_company;
    end if;
  end if;

  update public.notion_changes
  set status = case when p_accept then 'accepted' else 'dismissed' end,
      decided_at = now(), decided_by = auth.uid()
  where id = c.id;
end;
$$;
revoke all on function public.notion_change_decide(uuid, boolean) from public, anon;
grant execute on function public.notion_change_decide(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The rows already here. The one-time import of 2026-11-17 left its Notion
-- rows in private.notion_staging; each is tied to the photo day it became.
-- Jobs combined since then lost their own Notion id, so those rows are found
-- by league and date. A row with no photo day left (deleted here, or never
-- dated) is still listed, so the sync does not bring it back.
-- ---------------------------------------------------------------------------
do $$
declare
  s      record;
  v_job  uuid;
  v_day  uuid;
  v_org  uuid;
  v_date date;
  v_time boolean;
begin
  for s in
    select st.page_id, st.props, j.company_id as job_company, j.id as job_id,
           (select c.id from public.companies c order by c.created_at limit 1) as only_company,
           (select count(*) from public.companies) as companies
    from private.notion_staging st
    left join public.jobs j on j.notion_page_id = st.page_id
    where st.source = 'jobs'
      and coalesce(private.notion_text(st.props, 'Job Type'), '') <> 'Photo Booth'
    order by st.props ->> 'date:Date:start', st.page_id
  loop
    -- The staging table carries no company; it was loaded for the one company
    -- that existed. Skip rather than guess when there is more than one.
    if s.job_company is null and s.companies <> 1 then continue; end if;
    v_job := s.job_id;
    v_day := null;
    v_date := left(nullif(s.props ->> 'date:Date:start', ''), 10)::date;
    v_time := coalesce((s.props ->> 'date:Date:is_datetime')::int, 0) = 1;

    if v_date is not null then
      if v_job is not null then
        select d.id into v_day from public.photo_days d
        where d.job_id = v_job and coalesce(d.original_date, d.date) = v_date
          and not exists (select 1 from public.notion_job_rows r where r.photo_day_id = d.id)
        order by d.created_at limit 1;
      end if;
      if v_day is null then
        select o.id into v_org from public.organizations o
        where o.notion_page_id = private.notion_id((private.notion_list(s.props -> 'Account'))[1]);
        select d.id, d.job_id into v_day, v_job
        from public.photo_days d
        join public.jobs j on j.id = d.job_id
        where j.org_id = v_org and coalesce(d.original_date, d.date) = v_date
          and not exists (select 1 from public.notion_job_rows r where r.photo_day_id = d.id)
        order by (lower(j.name) = lower(coalesce(private.notion_text(s.props, 'Name'), ''))) desc, d.created_at
        limit 1;
        if v_day is null then v_job := s.job_id; end if;
      end if;
    end if;

    insert into public.notion_job_rows (company_id, notion_page_id, job_id, photo_day_id, seen, note)
    values (
      coalesce(s.job_company, s.only_company), s.page_id, v_job, v_day,
      jsonb_build_object(
        'date', v_date::text,
        'start_time', to_char(case when v_time then substring(s.props ->> 'date:Date:start' from 12 for 5)::time
                                   else private.parse_clock(private.notion_text(s.props, 'Start Time')) end, 'HH24:MI'),
        'end_time', to_char(case when v_time and nullif(s.props ->> 'date:Date:end', '') is not null
                                 then substring(s.props ->> 'date:Date:end' from 12 for 5)::time end, 'HH24:MI'),
        'location_name', private.notion_text(s.props, 'Location Name'),
        'address', private.notion_text(s.props, 'Location Address'),
        'city', private.notion_text(s.props, 'Location City'),
        'state', private.notion_text(s.props, 'Location State'),
        'zip', private.notion_text(s.props, 'Location Zip'),
        'status', private.notion_text(s.props, 'Status')),
      case when v_day is null then 'From the 2026-11-17 import; no photo day matches it now.' end)
    on conflict do nothing;
  end loop;
end $$;

insert into public.integration_status (company_id, integration, enabled)
select id, 'notion_sync', false from public.companies
on conflict do nothing;

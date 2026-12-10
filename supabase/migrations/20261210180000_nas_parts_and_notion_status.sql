-- 1. The job page's folder panel showed only the PHOTO IMPORT folders, which
--    are empty once the job is on the NAS, so TEAMS read "0 images" while the
--    NAS copy held the composites (Flyers Youth, 2026-12-10). From helper
--    1.7.0 the report carries the folders of the NAS copy too: every file in
--    each, and in each folder directly inside it (TEAMS: JPEG, PNG, PSD, QA).
alter table public.job_folder_evidence add column nas_parts jsonb;

-- 2. A status typed in Notion is no longer written to a job whose production
--    was started here: the production steps own that status, and "Complete"
--    from Notion took a job off the board with a step still open. The sync
--    stops offering such changes; this refuses one that was already waiting.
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
      if exists (select 1 from public.jobs where id = v_job and production_started_at is not null) then
        raise exception 'production for this job runs on the production board, which sets its status; dismiss this one';
      end if;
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

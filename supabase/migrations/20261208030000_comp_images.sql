-- =============================================================================
-- Composite pictures on the Teams board (Josh, 2026-12-07: finished team
-- composites may be copied off the NAS as web-size pictures, so the count can
-- be checked by eye beside the numbers; cut-outs, originals and QA contact
-- sheets stay on the NAS).
--
--   job_comp_images    one row per finished composite in a job's TEAMS/JPEG
--                      folder: the file's name, when it was saved, and where
--                      its web-size copy sits in the private bucket. The iMac
--                      helper sends the copy; a re-saved file replaces it; a
--                      file that is gone from the folder is removed here too.
--   team-composites    the private bucket. Nothing in it is ever public: the
--                      server hands a picture only to a signed-in desk person
--                      of the same company.
--   settings           production.composite_keep_days: days after a job's
--                      close-out that its pictures are removed (30).
--
-- Read by the desk roles (owner, admin, office, support). Written only by the
-- server.
-- =============================================================================

create table public.job_comp_images (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  job_id       uuid not null references public.jobs(id) on delete cascade,
  -- The file's name in TEAMS/JPEG; the board files it under its team by name.
  name         text not null check (length(btrim(name)) between 1 and 255 and name !~ '[/\\]'),
  -- Where the copy is in the bucket: <company>/<job>/<id>.jpg. No names in it.
  path         text not null check (char_length(path) <= 300),
  bytes        int not null check (bytes > 0),
  -- When the file on the NAS was last saved, as the helper saw it.
  saved_at     timestamptz not null,
  uploaded_at  timestamptz not null default now(),
  unique (job_id, name)
);
create index job_comp_images_company_idx on public.job_comp_images (company_id);

alter table public.job_comp_images enable row level security;
revoke all on public.job_comp_images from anon, authenticated;
grant select on public.job_comp_images to authenticated;
grant all on public.job_comp_images to service_role;
create policy job_comp_images_select on public.job_comp_images for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('team-composites', 'team-composites', false, 4194304, array['image/jpeg'])
    on conflict (id) do nothing;
  end if;
end;
$$;

insert into public.settings (company_id, key, value)
select c.id, 'production.composite_keep_days', '30'::jsonb from public.companies c
on conflict (company_id, key) do nothing;

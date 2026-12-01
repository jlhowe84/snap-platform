-- The office can put a league's logo on file from the Leagues pages, for the
-- logos SNAP already holds. That is not the league saying the logo is right,
-- so an office upload leaves confirmed_at empty: the league is still shown
-- the logo in its portal and asked whether it is the one to use.

alter table public.organization_logos alter column confirmed_at drop not null;
alter table public.organization_logos alter column confirmed_at drop default;

create or replace function public.set_league_logo_office(p_org_id uuid, p_path text, p_file_name text, p_mime text, p_size int)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_old text;
begin
  select company_id into v_company from public.organizations
  where id = p_org_id and company_id = private.current_company_id();
  if v_company is null or not private.can_edit_ops() then
    raise exception 'you cannot change this league''s logo';
  end if;
  if p_path is null or position('..' in p_path) > 0
     or left(p_path, length(v_company::text || '/' || p_org_id::text || '/')) <> v_company::text || '/' || p_org_id::text || '/' then
    raise exception 'that file does not belong to this league';
  end if;

  select storage_path into v_old from public.organization_logos where org_id = p_org_id;
  insert into public.organization_logos (org_id, company_id, storage_path, file_name, mime_type, size_bytes, uploaded_by, confirmed_by, confirmed_at)
  values (p_org_id, v_company, p_path, left(btrim(p_file_name), 200), p_mime, p_size, auth.uid(), null, null)
  on conflict (org_id) do update
    set storage_path = excluded.storage_path, file_name = excluded.file_name, mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes, uploaded_by = excluded.uploaded_by, uploaded_at = now(),
        confirmed_by = null, confirmed_at = null;
  return case when v_old is distinct from p_path then v_old end;
end;
$$;
revoke all on function public.set_league_logo_office(uuid, text, text, text, int) from public, anon;
grant execute on function public.set_league_logo_office(uuid, text, text, text, int) to authenticated;

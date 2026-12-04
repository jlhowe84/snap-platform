-- =============================================================================
-- Notices are for the office. Photo crew get their shifts and pay, and the
-- emails and texts about them; they do not get in-app notices.
--
-- Every notice is written by private.notify. It now also requires the person
-- to hold an owner, admin, office or support role, so a task or a note that
-- names someone who is crew only writes no notice. Someone who is crew and
-- also office keeps getting theirs.
--
-- Notices already written for crew-only people are removed (there is no page
-- for them to read them on any more), along with the kinds they switched off.
-- =============================================================================

create or replace function private.notify(
  p_company uuid, p_profile uuid, p_kind text, p_title text, p_detail text, p_href text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_profile is null or p_profile = auth.uid() then
    return;
  end if;
  insert into public.notices (company_id, profile_id, kind, title, detail, href)
  select p_company, p.id, p_kind, left(p_title, 200), left(p_detail, 500), p_href
  from public.profiles p
  where p.id = p_profile and p.company_id = p_company and p.active
    and exists (select 1 from public.profile_roles r
                where r.profile_id = p.id and r.company_id = p_company
                  and r.role in ('owner', 'admin', 'office', 'support'))
    and not exists (select 1 from public.notice_mutes m where m.profile_id = p.id and m.kind = p_kind);
end;
$$;
revoke all on function private.notify(uuid, uuid, text, text, text, text) from public;

delete from public.notices n
 where not exists (select 1 from public.profile_roles r
                   where r.profile_id = n.profile_id and r.company_id = n.company_id
                     and r.role in ('owner', 'admin', 'office', 'support'));
delete from public.notice_mutes m
 where not exists (select 1 from public.profile_roles r
                   where r.profile_id = m.profile_id and r.company_id = m.company_id
                     and r.role in ('owner', 'admin', 'office', 'support'));

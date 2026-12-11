-- Contacts on jobs, and a contact book.
--
--   * job_contacts.is_primary: the main contact for the job. One per job,
--     kept by the app the same way a league keeps one main contact.
--   * job_contacts.gets_email: whether the job's emails (the chase, a date
--     change notice, delivery) go to this person. A field manager can be
--     listed on a job without being written to.
--   * contacts.merged_notion_page_ids: the Notion pages of contacts that were
--     merged into this one, so the Notion sync does not add them again.
--   * merge_contacts(keep, other): two records of one person become one.

alter table public.job_contacts
  add column is_primary boolean not null default false,
  add column gets_email boolean not null default true;

alter table public.contacts
  add column merged_notion_page_ids text[] not null default '{}';

-- A job with one contact: that person is its main contact.
update public.job_contacts jc set is_primary = true
where (select count(*) from public.job_contacts x where x.job_id = jc.job_id) = 1;

-- A job with several: the league's main contact, when they are on the job.
update public.job_contacts jc set is_primary = true
from public.jobs j
join public.organization_contacts oc on oc.org_id = j.org_id and oc.is_primary and oc.ended_on is null
where j.id = jc.job_id and oc.contact_id = jc.contact_id
  and not exists (select 1 from public.job_contacts x where x.job_id = jc.job_id and x.is_primary);

-- ---------------------------------------------------------------------------
-- Merging two contacts. Everything the other record is linked to moves to
-- the one that is kept, the kept record takes the details it lacked, what
-- it could not take is written into its notes, and the other record is
-- removed. It cannot be undone.
-- ---------------------------------------------------------------------------
create or replace function private.merge_contacts_inner(p_company uuid, p_keep uuid, p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_keep  public.contacts%rowtype;
  v_other public.contacts%rowtype;
  v_left  text;
begin
  if p_keep is null or p_other is null or p_keep = p_other then
    raise exception 'pick two different contacts' using errcode = '22023';
  end if;
  perform 1 from public.contacts where id in (p_keep, p_other) and company_id = p_company order by id for update;
  select * into v_keep from public.contacts where id = p_keep and company_id = p_company;
  select * into v_other from public.contacts where id = p_other and company_id = p_company;
  if v_keep.id is null or v_other.id is null then
    raise exception 'no such contact' using errcode = '22023';
  end if;

  -- Leagues. Where both are on a league, the kept link takes the better of the two.
  update public.organization_contacts k set
    role       = coalesce(k.role, o.role),
    is_primary = k.is_primary or o.is_primary,
    started_on = least(k.started_on, o.started_on),
    ended_on   = case when k.ended_on is null or o.ended_on is null then null else greatest(k.ended_on, o.ended_on) end
  from public.organization_contacts o
  where k.contact_id = p_keep and o.contact_id = p_other and o.org_id = k.org_id;
  delete from public.organization_contacts o
  where o.contact_id = p_other
    and exists (select 1 from public.organization_contacts k where k.contact_id = p_keep and k.org_id = o.org_id);
  update public.organization_contacts set contact_id = p_keep where contact_id = p_other;

  -- Jobs, the same way.
  update public.job_contacts k set
    is_primary = k.is_primary or o.is_primary,
    gets_email = k.gets_email or o.gets_email
  from public.job_contacts o
  where k.contact_id = p_keep and o.contact_id = p_other and o.job_id = k.job_id;
  delete from public.job_contacts o
  where o.contact_id = p_other
    and exists (select 1 from public.job_contacts k where k.contact_id = p_keep and k.job_id = o.job_id);
  update public.job_contacts set contact_id = p_keep where contact_id = p_other;

  update public.portal_links set contact_id = p_keep where contact_id = p_other;
  update public.touchpoints set contact_id = p_keep where contact_id = p_other;

  -- What the kept record already has and the other says differently is kept as a note.
  v_left := concat_ws(', ',
    case when v_other.full_name is distinct from v_keep.full_name then 'name ' || v_other.full_name end,
    case when nullif(btrim(v_other.email), '') is not null and nullif(btrim(v_keep.email), '') is not null
              and lower(btrim(v_other.email)) <> lower(btrim(v_keep.email)) then 'email ' || btrim(v_other.email) end,
    case when nullif(btrim(v_other.phone), '') is not null and nullif(btrim(v_keep.phone), '') is not null
              and regexp_replace(v_other.phone, '\D', '', 'g') <> regexp_replace(v_keep.phone, '\D', '', 'g') then 'phone ' || btrim(v_other.phone) end);

  -- The other record goes first, so its Notion page can pass to the kept one.
  delete from public.contacts where id = p_other;

  update public.contacts c set
    email             = coalesce(nullif(btrim(c.email), ''), nullif(btrim(v_other.email), '')),
    phone             = coalesce(nullif(btrim(c.phone), ''), nullif(btrim(v_other.phone), '')),
    role_title        = coalesce(nullif(btrim(c.role_title), ''), nullif(btrim(v_other.role_title), '')),
    preferred_channel = coalesce(c.preferred_channel, v_other.preferred_channel),
    active_state      = coalesce(c.active_state, v_other.active_state),
    years_active      = (select coalesce(array_agg(distinct y order by y), '{}') from unnest(c.years_active || v_other.years_active) y),
    notion_page_id    = coalesce(c.notion_page_id, v_other.notion_page_id),
    merged_notion_page_ids = (
      select coalesce(array_agg(distinct p), '{}')
      from unnest(c.merged_notion_page_ids || v_other.merged_notion_page_ids
                  || case when c.notion_page_id is not null and v_other.notion_page_id is not null then array[v_other.notion_page_id] else '{}'::text[] end) p),
    notes = nullif(concat_ws(E'\n\n', nullif(btrim(c.notes), ''), nullif(btrim(v_other.notes), ''),
      case when v_left <> '' then 'Merged on ' || to_char(now(), 'Mon FMDD, YYYY') || ' with a second record: ' || v_left || '.' end), '')
  where c.id = p_keep;
end $$;

revoke all on function private.merge_contacts_inner(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.merge_contacts_inner(uuid, uuid, uuid) to service_role;

create or replace function public.merge_contacts(p_keep uuid, p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_company uuid := private.current_company_id();
begin
  if v_company is null or not private.can_edit_ops() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.merge_contacts_inner(v_company, p_keep, p_other);
end $$;

revoke all on function public.merge_contacts(uuid, uuid) from public, anon;
grant execute on function public.merge_contacts(uuid, uuid) to authenticated;

-- =============================================================================
-- Crew group texts: one group text per photo day, with everyone on the day
-- who said yes to texts. The office starts it from the photo day; the first
-- message carries the link to the day's page, and every reply reaches the
-- whole group, so crew can talk before the day and when they arrive.
--
--   text_groups          one group per start. A photo day has at most one
--                        that is waiting or open. `test` and `sent_to` record
--                        what the sender did: in test mode the group is made
--                        of the test numbers, not the crew.
--   text_group_members   the crew the group is for, with the number each said
--                        yes at. `left_at` is set when someone replies STOP.
--   text_group_messages  what was said, both ways.
--
-- The office reads all three and writes none directly. Starting a group,
-- posting to it and closing it go through functions that check the role and
-- pick the crew here, so nobody is added who has not agreed. The carrier work
-- (lib/sms/groups.ts) runs as the server and fills in what happened.
--
-- A group shows each person's number to the others, which the first opt-in
-- wording (crew-v1) did not say. Only someone who said yes on their shifts
-- page to a later wording is put in a group.
-- =============================================================================

create table public.text_groups (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  photo_day_id  uuid not null references public.photo_days(id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'open', 'closed', 'failed')),
  first_body    text not null check (length(first_body) between 1 and 1000),
  test          boolean not null default false,
  sender_phone  text check (sender_phone ~ '^\+1[2-9][0-9]{9}$'),
  sent_to       text[] not null default '{}',
  provider_id   text unique,
  note          text,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  opened_at     timestamptz,
  closed_at     timestamptz
);
create index text_groups_day_idx on public.text_groups (photo_day_id, created_at desc);
create unique index text_groups_one_live_per_day on public.text_groups (photo_day_id) where status in ('pending', 'open');

create table public.text_group_members (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  group_id        uuid not null references public.text_groups(id) on delete cascade,
  crew_member_id  uuid references public.crew_members(id) on delete set null,
  name            text not null check (length(name) between 1 and 200),
  phone           text not null check (phone ~ '^\+1[2-9][0-9]{9}$'),
  participant_id  text,
  left_at         timestamptz,
  created_at      timestamptz not null default now(),
  unique (group_id, phone)
);

create table public.text_group_messages (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  group_id        uuid not null references public.text_groups(id) on delete cascade,
  direction       text not null check (direction in ('out', 'in')),
  status          text not null check (status in ('logged', 'sent', 'failed', 'received')),
  author_name     text check (length(author_name) <= 200),
  from_phone      text check (from_phone ~ '^\+1[2-9][0-9]{9}$'),
  crew_member_id  uuid references public.crew_members(id) on delete set null,
  profile_id      uuid references public.profiles(id) on delete set null,
  body            text not null check (length(body) between 1 and 1600),
  note            text,
  provider_id     text unique,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  check ((direction = 'in') = (status = 'received'))
);
create index text_group_messages_group_idx on public.text_group_messages (group_id, created_at);

alter table public.text_groups enable row level security;
alter table public.text_group_members enable row level security;
alter table public.text_group_messages enable row level security;
revoke all on public.text_groups, public.text_group_members, public.text_group_messages from anon, authenticated;
grant select on public.text_groups, public.text_group_members, public.text_group_messages to authenticated;
grant all on public.text_groups, public.text_group_members, public.text_group_messages to service_role;

create policy text_groups_select on public.text_groups for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));
create policy text_group_members_select on public.text_group_members for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));
create policy text_group_messages_select on public.text_group_messages for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.can_edit_ops()));

-- Everyone on a filled shift of the day, once each, with whether they can be
-- in a group text: 'ok', or why not ('no_answer', 'said_no', 'old_wording').
create or replace function private.text_group_crew(p_photo_day_id uuid)
returns table (crew_member_id uuid, full_name text, phone text, reason text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.full_name,
         case when a.opted_in then a.phone end,
         case
           when a.opted_in is null then 'no_answer'
           when not a.opted_in then 'said_no'
           when not exists (
             select 1 from public.sms_consents g
             where g.crew_member_id = c.id and g.opted_in and g.source = 'crew_page' and g.wording_version <> 'crew-v1'
           ) then 'old_wording'
           else 'ok'
         end
  from public.crew_members c
  left join lateral (
    select s.opted_in, s.phone from public.sms_consents s
    where s.crew_member_id = c.id
    order by s.created_at desc, s.id desc
    limit 1
  ) a on true
  where c.id in (
    select sh.crew_member_id from public.shifts sh
    where sh.photo_day_id = p_photo_day_id and sh.status = 'filled' and sh.crew_member_id is not null
  )
  order by c.full_name, c.id
$$;
revoke all on function private.text_group_crew(uuid) from public;
grant execute on function private.text_group_crew(uuid) to service_role;

-- The same list for the office, for the photo day's page.
create or replace function public.text_group_crew(p_photo_day_id uuid)
returns table (crew_member_id uuid, full_name text, phone text, reason text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_ops() then
    raise exception 'only the office sees who can be in a group text' using errcode = '42501';
  end if;
  if not exists (select 1 from public.photo_days d where d.id = p_photo_day_id and d.company_id = private.current_company_id()) then
    raise exception 'that photo day was not found';
  end if;
  return query select * from private.text_group_crew(p_photo_day_id);
end;
$$;
revoke all on function public.text_group_crew(uuid) from public, anon;
grant execute on function public.text_group_crew(uuid) to authenticated;

-- Start a group for a photo day. It waits ('pending') for the server to open
-- it with the carrier. Returns the new group's id.
create or replace function public.start_text_group(p_photo_day_id uuid, p_first_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_body    text := btrim(coalesce(p_first_body, ''));
  v_id      uuid;
  v_count   integer;
begin
  if not private.can_edit_ops() then
    raise exception 'only the office starts a group text' using errcode = '42501';
  end if;
  if not exists (select 1 from public.photo_days d where d.id = p_photo_day_id and d.company_id = v_company) then
    raise exception 'that photo day was not found';
  end if;
  if v_body = '' or length(v_body) > 1000 then
    raise exception 'the first message must be 1 to 1000 characters';
  end if;
  -- A group that never finished opening (the server stopped part way) must
  -- not block the day for good.
  update public.text_groups g
  set status = 'failed', note = 'did not finish opening', closed_at = now()
  where g.photo_day_id = p_photo_day_id and g.status = 'pending' and g.created_at < now() - interval '2 minutes';
  if exists (select 1 from public.text_groups g where g.photo_day_id = p_photo_day_id and g.status in ('pending', 'open')) then
    raise exception 'this photo day already has a group text';
  end if;
  select count(*) into v_count from private.text_group_crew(p_photo_day_id) c where c.reason = 'ok';
  -- The carrier allows ten in a group, and the company's number is one of them.
  if v_count > 9 then
    raise exception 'a group text holds 9 crew at most, and % are on this day', v_count;
  end if;
  insert into public.text_groups (company_id, photo_day_id, first_body, created_by)
  values (v_company, p_photo_day_id, v_body, auth.uid())
  returning id into v_id;
  insert into public.text_group_members (company_id, group_id, crew_member_id, name, phone)
  select v_company, v_id, c.crew_member_id, c.full_name, c.phone
  from private.text_group_crew(p_photo_day_id) c
  where c.reason = 'ok'
  on conflict (group_id, phone) do nothing;
  return v_id;
end;
$$;
revoke all on function public.start_text_group(uuid, text) from public, anon;
grant execute on function public.start_text_group(uuid, text) to authenticated;

-- Say something in an open group as the office. The message is logged; the
-- server sends it. Returns the new message's id.
create or replace function public.post_text_group_message(p_group_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_body    text := btrim(coalesce(p_body, ''));
  v_id      uuid;
begin
  if not private.can_edit_ops() then
    raise exception 'only the office posts to a group text' using errcode = '42501';
  end if;
  if not exists (select 1 from public.text_groups g where g.id = p_group_id and g.company_id = v_company and g.status = 'open') then
    raise exception 'that group text is not open';
  end if;
  if v_body = '' or length(v_body) > 1000 then
    raise exception 'a message must be 1 to 1000 characters';
  end if;
  insert into public.text_group_messages (company_id, group_id, direction, status, author_name, profile_id, body)
  values (v_company, p_group_id, 'out', 'logged',
          (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()), auth.uid(), v_body)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.post_text_group_message(uuid, text) from public, anon;
grant execute on function public.post_text_group_message(uuid, text) to authenticated;

-- Close a group: nothing more is sent to it. The server then closes it with
-- the carrier.
create or replace function public.close_text_group(p_group_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_ops() then
    raise exception 'only the office closes a group text' using errcode = '42501';
  end if;
  update public.text_groups g
  set status = case when g.status = 'pending' then 'failed' else 'closed' end,
      closed_at = now(),
      note = case when g.status = 'pending' then 'closed before it was opened' else g.note end
  where g.id = p_group_id and g.company_id = private.current_company_id() and g.status in ('pending', 'open');
  if not found then
    raise exception 'that group text is not open';
  end if;
end;
$$;
revoke all on function public.close_text_group(uuid) from public, anon;
grant execute on function public.close_text_group(uuid) to authenticated;

-- A crew member's own answer now also says whether it covers group texts, so
-- their shifts page can ask someone who said yes to the first wording again.
create or replace function public.my_text_consent()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'opted_in', s.opted_in, 'phone', s.phone, 'at', s.created_at,
    'group_texts', s.opted_in and exists (
      select 1 from public.sms_consents g
      where g.crew_member_id = s.crew_member_id and g.opted_in and g.source = 'crew_page' and g.wording_version <> 'crew-v1'
    ))
  from public.sms_consents s
  where s.crew_member_id = private.my_crew_member_id()
  order by s.created_at desc, s.id desc
  limit 1
$$;

-- The numbers a group text goes to while texts are in test mode. Empty holds
-- every group text. Owner and admin type them in Settings.
insert into public.settings (company_id, key, value)
select c.id, 'sms.test_group', '[]'::jsonb from public.companies c
on conflict (company_id, key) do nothing;

-- =============================================================================
-- Support desk: blocked senders.
--
-- Anyone who works the desk can block the sender of a conversation: that one
-- address, or everyone at its domain. Mail from a blocked sender is no longer
-- brought in (the sync reads this list), and the conversations already here
-- from that sender are closed and hidden. Nothing is deleted, here or in
-- Gmail, so a block can be undone.
--
-- A domain used by the public (gmail.com and the like), the company's own
-- addresses, and anyone on file as a league contact cannot be blocked.
-- =============================================================================

create table public.support_blocked_senders (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  kind         text not null check (kind in ('address', 'domain')),
  value        text not null check (value = lower(trim(value)) and length(value) between 3 and 254),
  blocked_by   uuid references public.profiles(id) on delete set null,
  blocked_at   timestamptz not null default now(),
  hidden_count int not null default 0,
  unique (company_id, kind, value)
);
create index support_blocked_senders_by_idx on public.support_blocked_senders (blocked_by);

alter table public.support_blocked_senders enable row level security;
revoke all on public.support_blocked_senders from anon, authenticated;
grant select on public.support_blocked_senders to authenticated;
grant all on public.support_blocked_senders to service_role;
-- Staff read the list. Rows change only through the two functions below.
create policy support_blocked_senders_select on public.support_blocked_senders for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));
create trigger support_blocked_senders_log after insert or update or delete on public.support_blocked_senders
  for each row execute function private.log_row_change();

alter table public.support_conversations add column blocked_at timestamptz;
create index support_conversations_blocked_idx on public.support_conversations (company_id) where blocked_at is not null;

create or replace function private.support_sender_blocked(p_company uuid, p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.support_blocked_senders b
    where b.company_id = p_company
      and ((b.kind = 'address' and b.value = lower(trim(p_email)))
        or (b.kind = 'domain' and b.value = split_part(lower(trim(p_email)), '@', 2)))
  )
$$;
revoke all on function private.support_sender_blocked(uuid, text) from public;

-- Mail domains shared by the public: blocking one would block customers.
create or replace function private.public_mail_domains()
returns text[] language sql immutable set search_path = '' as $$
  select array['gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'rocketmail.com', 'outlook.com', 'hotmail.com',
    'live.com', 'msn.com', 'aol.com', 'icloud.com', 'me.com', 'mac.com', 'comcast.net', 'verizon.net', 'att.net',
    'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net', 'optonline.net', 'earthlink.net', 'proton.me',
    'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com', 'yandex.com', 'duck.com']
$$;
revoke all on function private.public_mail_domains() from public;

-- The company's own addresses: its mailboxes, the addresses it sends as, and
-- the ones listed as its own.
create or replace function private.support_own_addresses(p_company uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct lower(trim(a))) filter (where a like '%_@_%'), '{}')
  from (
    select jsonb_array_elements_text(s.value) as a from public.settings s
    where s.company_id = p_company and s.key in ('mail.mailboxes', 'support.own_addresses') and jsonb_typeof(s.value) = 'array'
    union all
    select s.value #>> '{}' from public.settings s
    where s.company_id = p_company and s.key in ('mail.from_planning', 'mail.from_support', 'mail.test_recipient') and jsonb_typeof(s.value) = 'string'
    union all
    select e ->> 'mailbox' from public.settings s, jsonb_array_elements(s.value) e
    where s.company_id = p_company and s.key = 'mail.label_mailboxes' and jsonb_typeof(s.value) = 'array'
  ) x
$$;
revoke all on function private.support_own_addresses(uuid) from public;

-- The guard keeps people from hiding or showing a conversation by hand: the
-- blocked mark changes only inside the block and unblock functions.
create or replace function private.guard_support_block()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and new.blocked_at is distinct from old.blocked_at
     and coalesce(current_setting('snap.support_block', true), '') <> '1' then
    raise exception 'a conversation is hidden only by blocking its sender';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_support_block() from public;
create trigger support_conversations_block_guard before update on public.support_conversations
  for each row execute function private.guard_support_block();

-- Blocks the sender of a conversation. p_scope is 'address' or 'domain'.
-- Returns how many conversations were hidden.
create or replace function public.support_block_sender(p_conversation uuid, p_scope text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_email   text;
  v_domain  text;
  v_value   text;
  v_own     text[];
  v_count   integer;
begin
  if v_company is null or not private.is_staff() then
    raise exception 'only the support desk can block a sender';
  end if;
  if p_scope not in ('address', 'domain') then
    raise exception 'block one address or one domain';
  end if;
  select lower(trim(c.customer_email)) into v_email from public.support_conversations c
  where c.id = p_conversation and c.company_id = v_company;
  if v_email is null or v_email not like '%_@_%' then
    raise exception 'this conversation has no sender address to block';
  end if;
  v_domain := split_part(v_email, '@', 2);
  v_value  := case p_scope when 'address' then v_email else v_domain end;
  v_own    := private.support_own_addresses(v_company);

  if p_scope = 'domain' and v_domain = any (private.public_mail_domains()) then
    raise exception 'that domain is used by the public; block the one address';
  end if;
  if v_email = any (v_own) or (p_scope = 'domain' and exists (select 1 from unnest(v_own) a where split_part(a, '@', 2) = v_domain)) then
    raise exception 'that is one of the company''s own addresses';
  end if;
  if exists (
    select 1 from public.contacts k, unnest(private.email_addresses(k.email)) a
    where k.company_id = v_company and (a = v_email or (p_scope = 'domain' and split_part(a, '@', 2) = v_domain))
  ) then
    raise exception 'a league contact uses that %; it cannot be blocked', p_scope;
  end if;

  insert into public.support_blocked_senders (company_id, kind, value, blocked_by)
  values (v_company, p_scope, v_value, auth.uid())
  on conflict (company_id, kind, value) do nothing;

  perform set_config('snap.support_block', '1', true);
  with hidden as (
    update public.support_conversations c set blocked_at = now(), status = 'closed'
    where c.company_id = v_company and c.blocked_at is null and c.customer_email is not null
      and ((p_scope = 'address' and lower(trim(c.customer_email)) = v_value)
        or (p_scope = 'domain' and split_part(lower(trim(c.customer_email)), '@', 2) = v_value))
    returning 1
  )
  select count(*) into v_count from hidden;
  perform set_config('snap.support_block', '', true);

  update public.support_blocked_senders set hidden_count = hidden_count + v_count
  where company_id = v_company and kind = p_scope and value = v_value;
  return v_count;
end;
$$;
revoke all on function public.support_block_sender(uuid, text) from public, anon;
grant execute on function public.support_block_sender(uuid, text) to authenticated;

-- Lifts a block. Conversations no remaining block covers come back, closed.
-- Returns how many came back.
create or replace function public.support_unblock_sender(p_block uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_count   integer;
begin
  if v_company is null or not private.is_staff() then
    raise exception 'only the support desk can unblock a sender';
  end if;
  delete from public.support_blocked_senders where id = p_block and company_id = v_company;
  if not found then
    raise exception 'that block was not found';
  end if;
  perform set_config('snap.support_block', '1', true);
  with shown as (
    update public.support_conversations c set blocked_at = null
    where c.company_id = v_company and c.blocked_at is not null
      and not private.support_sender_blocked(v_company, c.customer_email)
    returning 1
  )
  select count(*) into v_count from shown;
  perform set_config('snap.support_block', '', true);
  return v_count;
end;
$$;
revoke all on function public.support_unblock_sender(uuid) from public, anon;
grant execute on function public.support_unblock_sender(uuid) to authenticated;

-- =============================================================================
-- Copy blocks: text or HTML the office copies out of the platform and pastes
-- somewhere else while working a production step, such as the gallery welcome
-- message pasted into Captura when a gallery goes live.
--
--   copy_blocks                   a named block of wording kept in Settings.
--                                 Fill-ins like [COUPONCODE] and [DATE] are
--                                 filled from the job when the block is shown.
--   playbook_steps.copy_block_id  the block shown under a step on the job's
--                                 production page. Chosen per step in
--                                 Settings, so a renamed, moved or new step
--                                 can carry one without a code change.
--   jobs.coupon_expires_on        the day the job's coupon code stops working.
--
-- Staff read blocks; owner and admin change them, as they do the steps.
-- =============================================================================

create table public.copy_blocks (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  body        text not null check (char_length(btrim(body)) between 1 and 20000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index copy_blocks_name_idx on public.copy_blocks (company_id, lower(btrim(name)));

create trigger copy_blocks_updated_at before update on public.copy_blocks
  for each row execute function private.set_updated_at();
create trigger copy_blocks_log after insert or update or delete on public.copy_blocks
  for each row execute function private.log_row_change();

alter table public.copy_blocks enable row level security;
revoke all on public.copy_blocks from anon, authenticated;
grant select, insert, update, delete on public.copy_blocks to authenticated;
grant all on public.copy_blocks to service_role;

create policy copy_blocks_select on public.copy_blocks for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));
create policy copy_blocks_insert on public.copy_blocks for insert to authenticated
  with check (company_id = (select private.current_company_id()) and (select private.is_owner_or_admin()));
create policy copy_blocks_update on public.copy_blocks for update to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_owner_or_admin()))
  with check (company_id = (select private.current_company_id()));
create policy copy_blocks_delete on public.copy_blocks for delete to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_owner_or_admin()));

alter table public.playbook_steps
  add column copy_block_id uuid references public.copy_blocks(id) on delete set null;
create index playbook_steps_copy_block_idx on public.playbook_steps (copy_block_id) where copy_block_id is not null;

-- A step can only show a block of its own company.
create or replace function private.playbook_steps_copy_block_company()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.copy_block_id is not null and not exists (
    select 1 from public.copy_blocks b where b.id = new.copy_block_id and b.company_id = new.company_id
  ) then
    raise exception 'that copy block belongs to another company';
  end if;
  return new;
end;
$$;
revoke all on function private.playbook_steps_copy_block_company() from public;

create trigger playbook_steps_copy_block_company before insert or update of copy_block_id, company_id on public.playbook_steps
  for each row execute function private.playbook_steps_copy_block_company();

alter table public.jobs add column coupon_expires_on date;

-- Days from the day a gallery goes live that a coupon is offered to end on.
insert into public.settings (company_id, key, value)
select c.id, 'production.coupon_expiry_days', '5'::jsonb
  from public.companies c
on conflict (company_id, key) do nothing;

-- =============================================================================
-- Pay matches StaffMate (module 7 done-when line). Checked against StaffMate's
-- 11/17 to 11/28 payroll report:
--   * hours are rounded to two decimals before the rate is applied
--     (3:50 is 3.83 hours, so $18 an hour is $68.94, not $69.00);
--   * mileage can be a flat dollar amount instead of miles at the company rate;
--   * office can change the rate on one line, and add a line by hand for work
--     that is not a platform shift (for example a Party Booths event).
-- =============================================================================

alter table public.pay_lines
  add column mileage_amount numeric(9,2) check (mileage_amount >= 0);

comment on column public.pay_lines.mileage_amount is
  'A flat mileage dollar amount. When set, mileage is this amount and miles are ignored for pay.';

alter table public.pay_lines
  add constraint pay_lines_position_len check (char_length(position) <= 60);

-- Mileage: the flat amount when there is one, otherwise miles at the company
-- rate. Everything else is unchanged.
create or replace function private.pay_line_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_cents numeric;
begin
  select c.company_id into new.company_id from public.crew_members c where c.id = new.crew_member_id;
  if new.company_id is null then
    raise exception 'crew member not found';
  end if;
  if new.mileage_amount is not null then
    new.mileage := new.mileage_amount;
  elsif tg_op = 'INSERT' or new.miles is distinct from old.miles or old.mileage_amount is not null then
    select coalesce((s.value #>> '{}')::numeric, 0) into v_cents
    from public.settings s where s.company_id = new.company_id and s.key = 'pay.mileage_cents_per_mile';
    new.mileage := round(new.miles * coalesce(v_cents, 0) / 100, 2);
  elsif new.mileage is distinct from old.mileage then
    new.mileage := old.mileage;
  end if;
  if new.status in ('approved', 'paid') and (tg_op = 'INSERT' or old.status = 'pending') then
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.status = 'pending' then
    new.approved_by := null;
    new.approved_at := null;
  end if;
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status <> 'paid') then
    new.paid_at := now();
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;
revoke all on function private.pay_line_stamp() from public;

-- Hours rounded to two decimals first, then the rate, the way StaffMate does it.
create or replace function public.create_pay_lines(p_from date, p_to date)
returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_count integer;
begin
  if not private.is_owner_or_admin() then
    raise exception 'only the owner and admins can add pay';
  end if;
  insert into public.pay_lines (company_id, crew_member_id, shift_id, work_date, position, description, rate, unit, hours, base, note)
  select s.company_id, s.crew_member_id, s.id, d.date, s.position, j.name, r.amount, r.unit, h.hours,
         case when r.unit = 'shift' then r.amount
              when r.unit = 'hour' and h.hours is not null then round(r.amount * h.hours, 2)
              else 0 end,
         case when r.id is null then 'No pay rate for this position yet.'
              when r.unit = 'hour' and h.hours is null then 'Hourly rate but the shift has no times: enter the hours.' end
  from public.shifts s
  join public.photo_days d on d.id = s.photo_day_id
  join public.jobs j on j.id = s.job_id
  left join public.pay_rates r on r.crew_member_id = s.crew_member_id and r.position = s.position
  cross join lateral (
    select case when r.unit = 'hour' and s.start_time is not null and s.end_time is not null
                then round((extract(epoch from (s.end_time - s.start_time)) / 3600)::numeric, 2) end as hours
  ) h
  where s.company_id = private.current_company_id()
    and s.status = 'filled'
    and d.status = 'scheduled'
    and d.date between p_from and p_to
    and not exists (select 1 from public.pay_lines p where p.shift_id = s.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.create_pay_lines(date, date) from public, anon;
grant execute on function public.create_pay_lines(date, date) to authenticated;

-- =============================================================================
-- Clarity (Josh, 11/30): every line keeps the standard it started from, any
-- change off the standard carries a reason, and every change is written to a
-- history that nobody can edit. A paid line stays final.
-- =============================================================================

-- The person's rate for the position when the line was made. A hand-added
-- line has no standard, so its own rate stands in.
alter table public.pay_lines add column standard_rate numeric(8,2);

alter table public.pay_lines
  add constraint pay_lines_reason_when_off_standard check (
    nullif(btrim(note), '') is not null
    or (rate is not distinct from standard_rate and mileage_amount is null and adjustment = 0)
  );

create or replace function public.create_pay_lines(p_from date, p_to date)
returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_count integer;
begin
  if not private.is_owner_or_admin() then
    raise exception 'only the owner and admins can add pay';
  end if;
  insert into public.pay_lines (company_id, crew_member_id, shift_id, work_date, position, description, rate, standard_rate, unit, hours, base, note)
  select s.company_id, s.crew_member_id, s.id, d.date, s.position, j.name, r.amount, r.amount, r.unit, h.hours,
         case when r.unit = 'shift' then r.amount
              when r.unit = 'hour' and h.hours is not null then round(r.amount * h.hours, 2)
              else 0 end,
         case when r.id is null then 'No pay rate for this position yet.'
              when r.unit = 'hour' and h.hours is null then 'Hourly rate but the shift has no times: enter the hours.' end
  from public.shifts s
  join public.photo_days d on d.id = s.photo_day_id
  join public.jobs j on j.id = s.job_id
  left join public.pay_rates r on r.crew_member_id = s.crew_member_id and r.position = s.position
  cross join lateral (
    select case when r.unit = 'hour' and s.start_time is not null and s.end_time is not null
                then round((extract(epoch from (s.end_time - s.start_time)) / 3600)::numeric, 2) end as hours
  ) h
  where s.company_id = private.current_company_id()
    and s.status = 'filled'
    and d.status = 'scheduled'
    and d.date between p_from and p_to
    and not exists (select 1 from public.pay_lines p where p.shift_id = s.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.create_pay_lines(date, date) from public, anon;
grant execute on function public.create_pay_lines(date, date) to authenticated;

-- The history. Kept when a pending line is removed, so a removal is on record too.
create table public.pay_line_changes (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  pay_line_id     uuid references public.pay_lines(id) on delete set null,
  crew_member_id  uuid references public.crew_members(id) on delete set null,
  work_date       date not null,
  what            text not null check (char_length(what) <= 40),
  old_value       text check (char_length(old_value) <= 200),
  new_value       text check (char_length(new_value) <= 200),
  reason          text check (char_length(reason) <= 500),
  changed_by      uuid references public.profiles(id) on delete set null,
  changed_at      timestamptz not null default clock_timestamp()
);
create index pay_line_changes_line_idx on public.pay_line_changes (pay_line_id, changed_at);
create index pay_line_changes_company_date_idx on public.pay_line_changes (company_id, work_date);
create index pay_line_changes_crew_idx on public.pay_line_changes (crew_member_id);
create index pay_line_changes_changed_by_idx on public.pay_line_changes (changed_by);

create or replace function private.pay_line_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.pay_lines;
begin
  if tg_op = 'DELETE' then
    r := old;
    insert into public.pay_line_changes (company_id, pay_line_id, crew_member_id, work_date, what, old_value, reason, changed_by)
    values (r.company_id, null, r.crew_member_id, r.work_date, 'removed', r.total::text, r.description, auth.uid());
    return old;
  end if;
  r := new;
  if tg_op = 'INSERT' then
    insert into public.pay_line_changes (company_id, pay_line_id, crew_member_id, work_date, what, new_value, reason, changed_by)
    values (r.company_id, r.id, r.crew_member_id, r.work_date,
            case when r.shift_id is null then 'added by hand' else 'added from shift' end, r.total::text, r.note, auth.uid());
    return new;
  end if;
  insert into public.pay_line_changes (company_id, pay_line_id, crew_member_id, work_date, what, old_value, new_value, reason, changed_by)
  select r.company_id, r.id, r.crew_member_id, r.work_date, c.what, c.o, c.n, r.note, auth.uid()
  from (values
    ('rate', old.rate::text, new.rate::text),
    ('hours', old.hours::text, new.hours::text),
    ('miles', old.miles::text, new.miles::text),
    ('mileage amount', old.mileage_amount::text, new.mileage_amount::text),
    ('adjustment', old.adjustment::text, new.adjustment::text),
    ('status', old.status, new.status)
  ) as c(what, o, n)
  where c.o is distinct from c.n;
  return new;
end;
$$;
revoke all on function private.pay_line_history() from public;

create trigger pay_lines_history after insert or update or delete on public.pay_lines
  for each row execute function private.pay_line_history();

alter table public.pay_line_changes enable row level security;
grant select on public.pay_line_changes to authenticated;
grant all on public.pay_line_changes to service_role;
create policy pay_line_changes_select on public.pay_line_changes for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_owner_or_admin()));

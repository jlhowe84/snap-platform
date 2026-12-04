-- How many days a job may sit in one production stage before the board calls
-- it stuck. A setting like the other planning numbers; owner and admin change
-- it in Settings.
insert into public.settings (company_id, key, value)
select c.id, 'production.stuck_days', '5'::jsonb from public.companies c
on conflict (company_id, key) do nothing;

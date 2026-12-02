-- Faster pages for staff.
--
-- 1. The "can this person see this job" check ran once for every row read
--    (about half a millisecond each), so a list of a few hundred jobs or photo
--    days spent most of its time on it. For staff the answer is the same for
--    every row of their own company, so that case is now answered once per
--    question. Coordinators are still checked job by job, exactly as before.
-- 2. The orders shown on a support conversation scanned every order. It now
--    looks them up by order number and by buyer key through indexes.
--
-- Nobody sees more or less than before. Safe to run twice.

drop policy if exists jobs_select on public.jobs;
create policy jobs_select on public.jobs for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(jobs.id))
  ));

drop policy if exists agreement_signatures_select on public.agreement_signatures;
create policy agreement_signatures_select on public.agreement_signatures for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(agreement_signatures.job_id))
  ));

drop policy if exists date_holds_select on public.date_holds;
create policy date_holds_select on public.date_holds for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(date_holds.job_id))
  ));

drop policy if exists job_contacts_select on public.job_contacts;
create policy job_contacts_select on public.job_contacts for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(job_contacts.job_id))
  ));

drop policy if exists job_links_select on public.job_links;
create policy job_links_select on public.job_links for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(job_links.job_id))
  ));

drop policy if exists photo_days_select on public.photo_days;
create policy photo_days_select on public.photo_days for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(photo_days.job_id))
  ));

drop policy if exists planning_forms_select on public.planning_forms;
create policy planning_forms_select on public.planning_forms for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(planning_forms.job_id))
  ));

drop policy if exists roster_files_select on public.roster_files;
create policy roster_files_select on public.roster_files for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(roster_files.job_id))
  ));

drop policy if exists roster_versions_select on public.roster_versions;
create policy roster_versions_select on public.roster_versions for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(roster_versions.job_id))
  ));

drop policy if exists schedule_slots_select on public.schedule_slots;
create policy schedule_slots_select on public.schedule_slots for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(schedule_slots.job_id))
  ));

drop policy if exists schedules_select on public.schedules;
create policy schedules_select on public.schedules for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(schedules.job_id))
  ));

drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(teams.job_id))
  ));

drop policy if exists job_messages_select on public.job_messages;
create policy job_messages_select on public.job_messages for select to authenticated
  using ((
    (company_id = (select private.current_company_id()) and (select private.is_staff()))
    or (select private.can_see_job(job_messages.job_id))
  ) and ((select private.is_staff()) or not internal));

create index if not exists captura_orders_buyer_idx on public.captura_orders (company_id, buyer_key) where buyer_key is not null;

create or replace function private.support_orders(p_conversation uuid)
returns table(order_id bigint, source text, order_date date, order_type text, status text, fulfillment text, delivery text, total numeric, refunded numeric, gallery_title text, job_id uuid, job_name text, org_id uuid, org_name text)
language sql stable security definer set search_path to ''
as $function$
  with c as (
    select sc.company_id, sc.order_numbers, private.buyer_key(sc.company_id, sc.customer_email) as key,
           (select coalesce(array_agg(n::bigint), '{}') from unnest(sc.order_numbers) n where n ~ '^[0-9]{1,18}$') as ids
    from public.support_conversations sc where sc.id = p_conversation
  ), picked as (
    select o.*, 'written' as source
    from c join public.captura_orders o on o.company_id = c.company_id and o.order_id = any (c.ids)
    union all
    select o.*, 'address' as source
    from c join public.captura_orders o on o.company_id = c.company_id and o.buyer_key = c.key
    where c.key is not null and not (o.order_id = any (c.ids))
  )
  select p.order_id, p.source, p.order_date, p.order_type, p.status, p.fulfillment, p.delivery, p.total, p.refunded,
         g.title, j.id, j.name, org.id, org.name
  from picked p
  left join public.captura_galleries g on g.company_id = p.company_id and g.gallery_id = p.gallery_id
  left join lateral (
    -- A gallery held by more than one job names no job.
    select (array_agg(jl.job_id))[1] as job_id from public.job_links jl
    where jl.company_id = p.company_id and jl.captura_gallery_id = p.gallery_id
    having count(*) = 1
  ) l on true
  left join public.jobs j on j.id = l.job_id
  left join public.organizations org on org.id = j.org_id
  order by (p.source = 'written') desc, p.ordered_at desc
  limit 8
$function$;

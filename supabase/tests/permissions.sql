-- =============================================================================
-- Permission tests: every table from every role (spec: tests that must pass
-- before any phase exits). Runs in one transaction and rolls back, so it can
-- run against any database that has the migrations, including the hosted one.
--   Local:   scripts/test-db.sh
--   Hosted:  run this file in the Supabase SQL editor (it leaves no trace).
-- Output: one NOTICE per passing check; the first failure raises and stops.
-- =============================================================================
begin;

create schema t;
grant usage on schema t to authenticated, anon;

-- Who is acting. Fixture ids are fixed so failures are easy to read.
create table t.who (name text primary key, id uuid);
grant select on t.who to authenticated, anon;

create function t.login(p_name text) returns void language plpgsql as $$
declare v uuid;
begin
  reset role;
  if p_name = 'anon' then
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    return;
  end if;
  select id into v from t.who where name = p_name;
  if v is null then raise exception 'no fixture user %', p_name; end if;
  perform set_config('request.jwt.claim.sub', v::text, true);
  set local role authenticated;
end $$;

create function t.ok(p_label text) returns void language plpgsql as $$
begin raise notice 'ok   %', p_label; end $$;

create function t.count_is(p_sql text, p_expected bigint, p_label text) returns void language plpgsql as $$
declare n bigint;
begin
  execute p_sql into n;
  if n is distinct from p_expected then
    raise exception 'FAIL %: expected %, got %', p_label, p_expected, n;
  end if;
  perform t.ok(p_label);
end $$;

create function t.fails(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    perform t.ok(p_label || ' (refused: ' || left(sqlerrm, 60) || ')');
    return;
  end;
  raise exception 'FAIL %: statement was allowed', p_label;
end $$;

create function t.works(p_sql text, p_label text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform t.ok(p_label);
end $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Fixtures (as the migration owner, RLS bypassed)
-- ---------------------------------------------------------------------------
insert into public.companies (id, slug, name) values
  ('a0000000-0000-0000-0000-00000000000a', 'test-a', 'Test Company A'),
  ('b0000000-0000-0000-0000-00000000000b', 'test-b', 'Test Company B');
select private.seed_company_defaults('a0000000-0000-0000-0000-00000000000a');
select private.seed_company_defaults('b0000000-0000-0000-0000-00000000000b');

insert into t.who values
  ('owner',    '10000000-0000-0000-0000-000000000001'),
  ('admin',    '10000000-0000-0000-0000-000000000002'),
  ('office',   '10000000-0000-0000-0000-000000000003'),
  ('support',  '10000000-0000-0000-0000-000000000004'),
  ('crew',     '10000000-0000-0000-0000-000000000005'),
  ('coord',    '10000000-0000-0000-0000-000000000006'),
  ('outsider', '10000000-0000-0000-0000-000000000007'),
  ('owner_b',  '10000000-0000-0000-0000-000000000008');

-- Invites first, so the sign-up trigger assigns company and roles.
insert into public.staff_invites (company_id, email, roles) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@test.invalid',   '{owner}'),
  ('a0000000-0000-0000-0000-00000000000a', 'admin@test.invalid',   '{admin}'),
  ('a0000000-0000-0000-0000-00000000000a', 'office@test.invalid',  '{office}'),
  ('a0000000-0000-0000-0000-00000000000a', 'support@test.invalid', '{support}'),
  ('a0000000-0000-0000-0000-00000000000a', 'crew@test.invalid',    '{crew}'),
  ('a0000000-0000-0000-0000-00000000000a', 'coord@test.invalid',   '{coordinator}'),
  ('b0000000-0000-0000-0000-00000000000b', 'ownerb@test.invalid',  '{owner}');

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@test.invalid'),
  ('10000000-0000-0000-0000-000000000002', 'admin@test.invalid'),
  ('10000000-0000-0000-0000-000000000003', 'office@test.invalid'),
  ('10000000-0000-0000-0000-000000000004', 'support@test.invalid'),
  ('10000000-0000-0000-0000-000000000005', 'crew@test.invalid'),
  ('10000000-0000-0000-0000-000000000006', 'coord@test.invalid'),
  ('10000000-0000-0000-0000-000000000007', 'outsider@test.invalid'),
  ('10000000-0000-0000-0000-000000000008', 'ownerb@test.invalid');

insert into public.organizations (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'League A1'),
  ('20000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'League B1');
insert into public.contacts (id, company_id, full_name, email) values
  ('30000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Contact A1', 'c@test.invalid');
insert into public.organization_contacts (company_id, org_id, contact_id) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a1');
insert into public.organization_terms (org_id, company_id, delivery_method) values
  ('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'mailer');
insert into public.league_notes (company_id, org_id, body) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'A lesson');
insert into public.jobs (id, company_id, org_id, name) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Job A1'),
  ('40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Job A2'),
  ('40000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-0000000000b1', 'Job B1');
insert into public.prepay_photo_cases (company_id, order_id, gallery_id, job_id, reason, player) values
  ('a0000000-0000-0000-0000-00000000000a', 9001, 501, '40000000-0000-0000-0000-0000000000a1', 'no_images', 'Test Player');
insert into public.job_notes (company_id, job_id, body) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'A note on job A1');
insert into public.photo_days (company_id, job_id, date) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '2027-04-17'),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '2027-04-24'),
  ('b0000000-0000-0000-0000-00000000000b', '40000000-0000-0000-0000-0000000000b1', '2027-04-24');
insert into public.job_links (job_id, company_id, captura_gallery_id) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 123);
insert into public.job_contacts (job_id, contact_id, company_id) values
  ('40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a');
insert into public.job_coordinators (job_id, profile_id, company_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-00000000000a');
insert into public.crew_members (company_id, profile_id, full_name, positions, level) values
  ('a0000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000005', 'Crew A', '{photographer}', 2),
  ('a0000000-0000-0000-0000-00000000000a', null, 'Crew A two', '{poser}', 3);
insert into public.playbooks (id, company_id, key, name, kind) values
  ('50000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'planning_test', 'Planning', 'planning');
insert into public.playbook_steps (company_id, playbook_id, position, name) values
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a1', 1, 'Send planning form');
insert into public.tasks (company_id, job_id, title) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Task A1');

-- Wave A: booking and planning
insert into public.season_offers (company_id, org_id, season, stage, tier) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Spring 2027', 'offered', 'top'),
  ('b0000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-0000000000b1', 'Spring 2027', 'offered', 'other');
insert into public.date_holds (company_id, job_id, photo_day_id, expires_on)
  select company_id, job_id, id, date '2027-01-01' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1';
insert into public.leads (company_id, org_name) values ('a0000000-0000-0000-0000-00000000000a', 'Lead A');
insert into public.touchpoints (company_id, org_id, channel, direction, summary) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'call', 'out', 'Offered spring');
insert into public.agreement_versions (id, company_id, version, title, status) values
  ('60000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 1, 'Agreement v1', 'active'),
  ('60000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 2, 'Agreement v2', 'draft'),
  ('60000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 1, 'Agreement B', 'active');
update public.agreement_versions set sections =
  '[{"key": "fees", "title": "Fees", "body": "Fee terms", "initial": true},
    {"key": "weather", "title": "Weather", "body": "Weather terms", "initial": false}]'
  where id = '60000000-0000-0000-0000-0000000000a1';
insert into public.agreement_signatures (id, company_id, job_id, version_id, signer_name, signer_email) values
  ('61000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '60000000-0000-0000-0000-0000000000a1', 'Contact A1', 'c@test.invalid');
insert into public.planning_forms (job_id, company_id, sent_at) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', now()),
  ('40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', now());
insert into public.organization_logos (org_id, company_id, storage_path, file_name, mime_type, size_bytes, confirmed_at) values
  ('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a',
   'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/old.png', 'old.png', 'image/png', 1000, now() - interval '400 days'),
  ('20000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b',
   'b0000000-0000-0000-0000-00000000000b/20000000-0000-0000-0000-0000000000b1/b.png', 'b.png', 'image/png', 1000, now());
insert into public.teams (id, company_id, job_id, name, source) values
  ('70000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Tigers', 'roster'),
  ('70000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Lions', 'roster'),
  ('70000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', 'Hawks', 'roster');
insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, source) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/roster.csv', 'roster.csv', 'text/csv', 1200, 'email');
insert into public.roster_versions (company_id, job_id, version, status) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 1, 'needs_answers');
insert into public.schedules (id, company_id, job_id, photo_day_id)
  select case when job_id = '40000000-0000-0000-0000-0000000000a1' then '80000000-0000-0000-0000-0000000000a1'::uuid
              else '80000000-0000-0000-0000-0000000000a2'::uuid end,
         company_id, job_id, id
  from public.photo_days where company_id = 'a0000000-0000-0000-0000-00000000000a';
insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', 1, '09:00', 15, '70000000-0000-0000-0000-0000000000a1');
insert into public.portal_links (company_id, job_id, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'hash-a1', now() + interval '60 days');
insert into public.job_messages (company_id, job_id, author_kind, body, internal) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'staff', 'Welcome', false),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'staff', 'Office only', true);

-- Wave B: support desk. One conversation with a parent in company A, one in B.
insert into public.support_conversations (id, company_id, mailbox, gmail_thread_id, subject, customer_email, customer_name) values
  ('c0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-a1', 'Where is my order', 'parent@test.invalid', 'Pat Parent'),
  ('c0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'help@b.invalid', 'thread-b1', 'Other company', 'someone@test.invalid', 'Some One');
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'in', 'msg-a1', 'parent@test.invalid', 'I ordered two weeks ago.', '2027-01-04 15:00+00'),
  ('b0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-0000000000b1', 'in', 'msg-b1', 'someone@test.invalid', 'Hello.', '2027-01-04 15:00+00');
insert into public.chase_replies (id, company_id, message_id, conversation_id, job_id, candidate_job_ids, from_address, received_at, read_status, promised_date, promised_quote, suggestion, file_status)
  select 'e1000000-0000-0000-0000-0000000000a1', m.company_id, m.id, m.conversation_id, '40000000-0000-0000-0000-0000000000a1',
         '{40000000-0000-0000-0000-0000000000a1}', 'parent@test.invalid', m.sent_at, 'done', current_date + 3, 'by Friday', 'suggested', 'none'
  from public.support_messages m where m.gmail_message_id = 'msg-a1';
insert into public.support_saved_replies (company_id, title, body) values
  ('a0000000-0000-0000-0000-00000000000a', 'Order status', 'Your order is on its way.');
insert into public.support_sync_state (company_id, mailbox, history_id) values
  ('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', '100');

-- Lab invoices. One in company A with one order of two lines, one in B.
insert into public.lab_invoices (id, company_id, lab, invoice_number, invoice_date, subtotal, tax, total) values
  ('d0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Lab', '1001', '2027-04-10', 8.00, 0.48, 8.48),
  ('d0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'Lab', '1001', '2027-04-10', 5.00, 0.30, 5.30);
insert into public.lab_invoice_orders (id, company_id, invoice_id, position, reference, customer_name, captura_order_number, products, shipping, tax, total) values
  ('e0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a1', 1, '2027 League A1', 'Pat Parent', '70000001', 2.50, 5.50, 0.48, 8.48),
  ('e0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-0000000000b1', 1, '2027 League B1', 'Some One', '70000002', 5.00, 0, 0.30, 5.30);
insert into public.lab_invoice_items (company_id, invoice_id, order_id, position, description, extended, shipping) values
  ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 1, 'Magnet', 2.50, false),
  ('a0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-0000000000a1', 'e0000000-0000-0000-0000-0000000000a1', 2, 'Shipping', 5.50, true);
insert into public.lab_invoice_skips (company_id, gmail_message_id, mailbox, reason) values
  ('a0000000-0000-0000-0000-00000000000a', 'msg-skip', 'help@test.invalid', 'No PDF was attached.');
insert into public.lab_invoice_sync_state (company_id, mailbox) values
  ('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid');

-- Order ledger. Gallery 123 is Job A1's; two orders in A (one prepay, one
-- internal), one in B.
insert into public.captura_galleries (company_id, gallery_id, title) values
  ('a0000000-0000-0000-0000-00000000000a', 123, '2027 League A1'),
  ('b0000000-0000-0000-0000-00000000000b', 456, '2027 League B1');
insert into public.captura_orders (company_id, order_id, gallery_id, ordered_at, order_date, order_type, status, total, refunded, net_pay, buyer_key) values
  ('a0000000-0000-0000-0000-00000000000a', 90000001, 123, '2027-03-01 15:00+00', '2027-03-01', 'prepay', 'placed', 40.00, 0, 36.00, '5af7f1d1f0ec006a'),
  ('a0000000-0000-0000-0000-00000000000a', 90000002, 123, '2027-03-02 15:00+00', '2027-03-02', 'internal', 'placed', 1.00, 0, 0, null),
  ('b0000000-0000-0000-0000-00000000000b', 90000003, 456, '2027-03-02 15:00+00', '2027-03-02', 'gallery', 'refunded', 25.00, 25.00, 22.00, null);
insert into public.captura_order_sync (company_id, next_from) values
  ('a0000000-0000-0000-0000-00000000000a', '2027-01-01');

-- Knowledge base. One article in company A, one in B.
insert into public.kb_articles (id, company_id, shelf, section, title, body) values
  ('f0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'answers', 'Ordering', 'When will my order arrive?', 'Orders ship from the lab within two weeks.'),
  ('f0000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'answers', 'Ordering', 'Shipping', 'Other company answer.');

-- Staffing. Five shifts in company A (one only for Level 1, one a draft), one in B.
insert into public.crew_members (id, company_id, full_name, positions, level) values
  ('91000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'Crew B', '{photographer}', 1);
insert into public.shifts (id, company_id, job_id, photo_day_id, position, status, open_level, start_time, end_time)
  select v.id::uuid, d.company_id, d.job_id, d.id, v.pos, v.st::public.shift_status, v.lvl, '09:00', '13:00'
  from (values ('90000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-0000000000a1', 'photographer', 'open', 1),
               ('90000000-0000-0000-0000-0000000000a2', '40000000-0000-0000-0000-0000000000a1', 'photographer', 'open', null),
               ('90000000-0000-0000-0000-0000000000a3', '40000000-0000-0000-0000-0000000000a1', 'poser', 'open', null),
               ('90000000-0000-0000-0000-0000000000a4', '40000000-0000-0000-0000-0000000000a1', 'photographer', 'draft', null),
               ('90000000-0000-0000-0000-0000000000a5', '40000000-0000-0000-0000-0000000000a2', 'photographer', 'open', null),
               ('90000000-0000-0000-0000-0000000000b1', '40000000-0000-0000-0000-0000000000b1', 'photographer', 'open', null))
       as v(id, job, pos, st, lvl)
  join public.photo_days d on d.job_id = v.job::uuid;
insert into public.pay_rates (company_id, crew_member_id, position, amount, unit)
  select company_id, id, positions[1], 100, 'shift' from public.crew_members where company_id = 'a0000000-0000-0000-0000-00000000000a';

-- Gear. Two kits in company A, a body in kit A, kit A going to job A1's day.
insert into public.kits (id, company_id, code) values
  ('92000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'A'),
  ('92000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'B'),
  ('92000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'A');
insert into public.kit_checklist_items (company_id, section, name, position, outdoor_only) values
  ('a0000000-0000-0000-0000-00000000000a', 'Camera', 'Camera body', 1, false),
  ('a0000000-0000-0000-0000-00000000000a', 'Outdoor', 'Tent', 2, true);
insert into public.camera_bodies (company_id, serial, letter, model, kit_id) values
  ('a0000000-0000-0000-0000-00000000000a', '1111111', 'A', 'Test body', '92000000-0000-0000-0000-0000000000a1');

-- One morning brief for company A.
insert into public.owner_briefs (company_id, brief_date, style, headline, body) values
  ('a0000000-0000-0000-0000-00000000000a', '2026-03-01', 'newsletter', 'A quiet Sunday', 'Nothing needs you today.');

-- Posing samples. Company A has a soccer gallery (two samples) and a hockey one; company B has one.
insert into public.copy_blocks (id, company_id, name, body) values
  ('95000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Gallery welcome message', '<p>Use [COUPONCODE] by [DATE].</p>'),
  ('95000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'Welcome', 'Use [COUPONCODE].');
insert into public.posing_galleries (id, company_id, name, sports) values
  ('94000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Soccer', '{Soccer}'),
  ('94000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'Hockey', '{Ice Hockey,Field Hockey}'),
  ('94000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b', 'Soccer', '{Soccer}');
insert into public.posing_samples (company_id, gallery_id, position, title, description) values
  ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000a1', 2, 'Team', 'Tall in the back'),
  ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000a1', 1, 'Individual', 'Ball on the hip'),
  ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000a2', 1, 'Stick', 'Stick across the knees'),
  ('b0000000-0000-0000-0000-00000000000b', '94000000-0000-0000-0000-0000000000b1', 1, 'B', 'B');
insert into public.kit_checkouts (company_id, job_id, photo_day_id, kit_id, station)
  select company_id, job_id, id, '92000000-0000-0000-0000-0000000000a1', 1 from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1';

insert into public.crew_private (crew_member_id, company_id, address)
  select id, company_id, '1 Test Lane, Town' from public.crew_members where full_name = 'Crew A';

-- Public pages. Job A1's page is published; the knowledge base answer is on
-- the help center.
insert into public.day_pages (job_id, company_id, slug, published, what_to_wear) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'job-a1-x7k2p', true, 'Full uniform'),
  ('40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'job-a2-q9m4z', false, null);
update public.kb_articles set on_help_center = true;

-- ---------------------------------------------------------------------------
-- Sign-up and invites
-- ---------------------------------------------------------------------------
select t.count_is($$select count(*) from public.profile_roles where company_id = 'a0000000-0000-0000-0000-00000000000a'$$, 6, 'invites assign one role each in company A');
select t.count_is($$select count(*) from public.profiles where id = '10000000-0000-0000-0000-000000000007' and company_id is null$$, 1, 'a sign-in with no invite gets no company');
select t.count_is($$select count(*) from public.profile_roles where profile_id = '10000000-0000-0000-0000-000000000007'$$, 0, 'and no roles');

-- ---------------------------------------------------------------------------
-- Reads, table by table, role by role
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  -- table, expected rows for: owner admin office support crew coord outsider owner_b
  cases text[][] := array[
    array['organizations',         '1','1','1','1','0','0','0','1'],
    array['contacts',              '1','1','1','1','0','0','0','0'],
    array['organization_contacts', '1','1','1','1','0','0','0','0'],
    array['organization_terms',    '1','1','1','1','0','0','0','0'],
    array['organization_logos',    '1','1','1','1','0','1','0','1'],
    array['league_notes',          '1','1','1','1','0','0','0','0'],
    array['jobs',                  '2','2','2','2','0','1','0','1'],
    array['job_notes',             '1','1','1','1','0','0','0','0'],
    array['prepay_photo_cases',    '1','1','1','0','0','0','0','0'],
    array['photo_days',            '2','2','2','2','0','1','0','1'],
    array['job_links',             '1','1','1','1','0','1','0','0'],
    array['job_contacts',          '1','1','1','1','0','1','0','0'],
    array['job_coordinators',      '1','1','1','1','0','1','0','0'],
    array['crew_members',          '2','2','2','2','1','0','0','1'],
    array['playbooks',             '1','1','1','1','0','0','0','0'],
    array['playbook_steps',        '1','1','1','1','0','0','0','0'],
    array['tasks',                 '1','1','1','1','0','0','0','0'],
    array['settings',              '9','9','9','9','0','0','0','9'],
    array['action_types',          '19','19','19','19','0','0','0','19'],
    array['integration_status',    '9','9','9','9','0','0','0','9'],
    array['agent_runs',            '0','0','0','0','0','0','0','0'],
    array['companies',             '1','1','1','1','1','1','0','1'],
    array['staff_invites',         '6','6','0','0','0','0','0','1'],
    array['season_offers',         '1','1','1','1','0','0','0','1'],
    array['date_holds',            '1','1','1','1','0','1','0','0'],
    array['leads',                 '1','1','1','1','0','0','0','0'],
    array['touchpoints',           '1','1','1','1','0','0','0','0'],
    array['agreement_versions',    '2','2','2','2','0','1','0','1'],
    array['agreement_signatures',  '1','1','1','1','0','1','0','0'],
    array['planning_forms',        '2','2','2','2','0','1','0','0'],
    array['teams',                 '3','3','3','3','0','2','0','0'],
    array['roster_files',          '1','1','1','1','0','1','0','0'],
    array['roster_versions',       '1','1','1','1','0','1','0','0'],
    array['schedules',             '2','2','2','2','0','1','0','0'],
    array['schedule_slots',        '1','1','1','1','0','1','0','0'],
    array['portal_links',          '1','1','1','0','0','0','0','0'],
    array['job_messages',          '2','2','2','2','0','1','0','0'],
    array['agent_events',          '2','2','2','2','0','0','0','0'],
    array['clock_log',             '0','0','0','0','0','0','0','0'],
    array['date_capacity',         '2','2','2','2','0','1','0','1'],
    array['photo_day_readiness',   '2','2','2','2','0','1','0','1'],
    array['chase_replies',         '1','1','1','1','0','0','0','0'],
    array['support_conversations', '1','1','1','1','0','0','0','1'],
    array['support_blocked_senders','0','0','0','0','0','0','0','0'],
    array['support_messages',      '1','1','1','1','0','0','0','1'],
    array['support_saved_replies', '1','1','1','1','0','0','0','0'],
    array['lab_invoices',          '1','1','1','0','0','0','0','1'],
    array['lab_invoice_orders',    '1','1','1','0','0','0','0','1'],
    array['lab_invoice_items',     '2','2','2','0','0','0','0','0'],
    array['lab_invoice_skips',     '1','1','1','0','0','0','0','0'],
    array['lab_invoice_sync_state','1','1','1','0','0','0','0','0'],
    array['kb_articles',           '1','1','1','1','0','0','0','1'],
    array['shifts',                '5','5','5','5','0','0','0','1'],
    array['shift_responses',       '0','0','0','0','0','0','0','0'],
    array['pay_rates',             '2','2','0','0','1','0','0','0'],
    array['pay_lines',             '0','0','0','0','0','0','0','0'],
    array['pay_line_changes',      '0','0','0','0','0','0','0','0'],
    array['kits',                  '2','2','2','2','0','0','0','1'],
    array['kit_checklist_items',   '2','2','2','2','0','0','0','0'],
    array['posing_galleries',      '2','2','2','2','0','0','0','1'],
    array['copy_blocks',           '1','1','1','1','0','0','0','1'],
    array['owner_briefs',          '1','1','0','0','0','0','0','0'],
    array['posing_samples',        '3','3','3','3','0','0','0','1'],
    array['camera_bodies',         '1','1','1','1','0','0','0','0'],
    array['kit_checkouts',         '1','1','1','1','0','0','0','0'],
    array['crew_private',          '1','1','0','0','0','0','0','0'],
    array['day_pages',             '2','2','2','2','0','0','0','0'],
    array['captura_galleries',     '1','1','1','0','0','0','0','1'],
    array['captura_orders',        '2','2','2','0','0','0','0','1'],
    array['captura_order_sync',    '1','1','1','0','0','0','0','0'],
    array['kb_article_versions',   '1','1','1','1','0','0','0','1']
  ];
  who text[] := array['owner','admin','office','support','crew','coord','outsider','owner_b'];
  i int; k int;
begin
  for i in 1 .. array_length(cases, 1) loop
    for k in 1 .. 8 loop
      perform t.login(who[k]);
      perform t.count_is(format('select count(*) from public.%I', cases[i][1]),
                         cases[i][k + 1]::bigint, format('%s sees %s rows of %s', who[k], cases[i][k + 1], cases[i][1]));
    end loop;
  end loop;
  reset role;
end $$;

-- Nobody outside the server can empty a table (TRUNCATE skips RLS).
reset role;
select t.count_is($$select count(*) from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated')
    and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')$$, 0, 'no TRUNCATE, TRIGGER or REFERENCES for app roles');
select t.count_is($$select count(*) from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'$$, 0, 'anon holds no table privileges');

-- Anonymous visitors reach nothing.
select t.login('anon');
select t.fails($$select count(*) from public.organizations$$, 'anon cannot read organizations');
select t.fails($$select count(*) from public.jobs$$, 'anon cannot read jobs');
select t.fails($$select count(*) from public.contacts$$, 'anon cannot read contacts');
select t.fails($$select count(*) from public.profiles$$, 'anon cannot read profiles');

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
select t.login('office');
select t.works($$insert into public.organizations (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', 'New league')$$, 'office adds a league');
select t.fails($$insert into public.organizations (company_id, name) values ('b0000000-0000-0000-0000-00000000000b', 'Sneaky')$$, 'office cannot add a league to another company');
select t.count_is($$with u as (update public.organizations set short_name = 'NL', active = false where name = 'New league' returning 1) select count(*) from u$$, 1, 'office edits a league''s details');
select t.count_is($$with u as (update public.contacts set phone = '215-555-0100' returning 1) select count(*) from u$$, 1, 'office edits a league contact');
select t.count_is($$with u as (update public.organization_contacts set role = 'President' returning 1) select count(*) from u$$, 1, 'office edits a contact''s role at a league');
select t.count_is($$with d as (delete from public.organizations where name = 'New league' returning 1) select count(*) from d$$, 0, 'office cannot delete a league');
select t.count_is($$with u as (update public.settings set value = '5' where key = 'capacity.stations_per_date' returning 1) select count(*) from u$$, 0, 'office cannot change settings');
select t.fails($$insert into public.staff_invites (company_id, email, roles) values ('a0000000-0000-0000-0000-00000000000a', 'x@test.invalid', '{office}')$$, 'office cannot invite');
select t.count_is($$with u as (update public.action_types set autonomy_level = 3 where key = 'messages.send' returning 1) select count(*) from u$$, 0, 'office cannot change autonomy');
select t.fails($$insert into public.agent_pauses (company_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 'office pause')$$, 'office cannot pause the agent');

select t.login('support');
select t.fails($$insert into public.organizations (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', 'Support league')$$, 'support cannot add a league');
select t.count_is($$with u as (update public.jobs set name = 'x' returning 1) select count(*) from u$$, 0, 'support cannot edit jobs');
select t.count_is($$with u as (update public.organizations set name = 'x' returning 1) select count(*) from u$$, 0, 'support cannot edit a league');
select t.count_is($$with u as (update public.contacts set full_name = 'x' returning 1) select count(*) from u$$, 0, 'support cannot edit a league contact');
select t.works($$update public.tasks set status = 'done' where title = 'Task A1'$$, 'support can work a task');

select t.login('crew');
select t.fails($$insert into public.jobs (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', 'Crew job')$$, 'crew cannot add jobs');
select t.count_is($$with u as (update public.crew_members set level = 1 returning 1) select count(*) from u$$, 0, 'crew cannot change their own level');

select t.login('coord');
select t.count_is($$with u as (update public.jobs set name = 'Renamed' returning 1) select count(*) from u$$, 0, 'coordinator cannot edit the job (Wave A opens roster, schedule, teams, logo)');
select t.fails($$insert into public.job_coordinators (job_id, profile_id, company_id) values ('40000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-00000000000a')$$, 'coordinator cannot link themselves to another job');

select t.login('admin');
select t.works($$update public.settings set value = '10' where key = 'capacity.stations_per_date'$$, 'admin changes a setting');
select t.fails($$insert into public.profile_roles (profile_id, company_id, role) values ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-00000000000a', 'owner')$$, 'admin cannot grant owner');
select t.fails($$insert into public.staff_invites (company_id, email, roles) values ('a0000000-0000-0000-0000-00000000000a', 'y@test.invalid', '{admin}')$$, 'admin cannot invite an admin');
select t.works($$insert into public.profile_roles (profile_id, company_id, role) values ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-00000000000a', 'support')$$, 'admin grants support');
select t.count_is($$with u as (update public.action_types set autonomy_level = 2 where key = 'messages.send' returning 1) select count(*) from u$$, 0, 'admin cannot change autonomy');
select t.works($$insert into public.agent_pauses (company_id, action_type_key, reason) values ('a0000000-0000-0000-0000-00000000000a', 'messages.send', 'admin pause')$$, 'admin pauses one action type');
select t.count_is($$select public.agent_is_paused('a0000000-0000-0000-0000-00000000000a', 'messages.send')::int$$, 1, 'the pause covers that action type');
select t.count_is($$select public.agent_is_paused('a0000000-0000-0000-0000-00000000000a', 'chase.request')::int$$, 0, 'and no other type');
select t.count_is($$with u as (update public.agent_pauses set lifted_at = now() where reason = 'admin pause' returning 1) select count(*) from u$$, 0, 'admin cannot lift a pause');

select t.login('owner');
select t.works($$insert into public.profile_roles (profile_id, company_id, role) values ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'office')$$, 'owner grants a role');
select t.works($$update public.action_types set autonomy_level = 2 where key = 'messages.send'$$, 'owner changes autonomy');
select t.count_is($$with u as (update public.agent_pauses set lifted_at = now() where reason = 'admin pause' returning 1) select count(*) from u$$, 1, 'owner lifts a pause');
select t.count_is($$select public.agent_is_paused('a0000000-0000-0000-0000-00000000000a', 'messages.send')::int$$, 0, 'a lifted pause no longer applies');
select t.fails($$update public.profiles set company_id = 'b0000000-0000-0000-0000-00000000000b' where id = '10000000-0000-0000-0000-000000000001'$$, 'nobody moves themselves to another company');
select t.fails($$insert into public.activity_log (company_id, actor_kind, action, table_name) values ('a0000000-0000-0000-0000-00000000000a', 'person', 'x', 'x')$$, 'the activity log cannot be written directly');
select t.fails($$update public.activity_log set action = 'x'$$, 'the activity log cannot be edited');

-- ---------------------------------------------------------------------------
-- Wave A writes: booking
-- ---------------------------------------------------------------------------
select t.login('support');
select t.works($$insert into public.leads (company_id, org_name, source) values ('a0000000-0000-0000-0000-00000000000a', 'Phone lead', 'phone')$$, 'support logs a new inquiry');
select t.works($$insert into public.touchpoints (company_id, channel, direction, summary) values ('a0000000-0000-0000-0000-00000000000a', 'call', 'in', 'Asked about spring')$$, 'support logs a call');
select t.fails($$insert into public.season_offers (company_id, org_id, season) values ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Fall 2027')$$, 'support cannot make a season offer');
select t.fails($$insert into public.portal_links (company_id, job_id, token_hash, expires_at) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'x', now())$$, 'support cannot mint a portal link');

select t.login('crew');
select t.fails($$insert into public.leads (company_id, org_name) values ('a0000000-0000-0000-0000-00000000000a', 'Crew lead')$$, 'crew cannot log a lead');

select t.login('office');
select t.works($$insert into public.season_offers (company_id, org_id, season) values ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Fall 2027')$$, 'office makes a season offer');
select t.fails($$insert into public.season_offers (company_id, org_id, season) values ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Autumn 2027')$$, 'a season must read like Spring 2027');
select t.fails($$insert into public.touchpoints (company_id, channel, direction, summary, actor_kind) values ('a0000000-0000-0000-0000-00000000000a', 'note', 'internal', 'x', 'agent')$$, 'people cannot log a touchpoint as the agent');
select t.count_is($$with u as (update public.agreement_versions set title = 'Edited' returning 1) select count(*) from u$$, 0, 'office cannot edit the agreement');
select t.count_is($$select stations_used from public.date_capacity where date = '2027-04-17'$$, 2, 'capacity counts the stations booked on a date');
select t.works($$update public.jobs set status = 'released' where id = '40000000-0000-0000-0000-0000000000a2'$$, 'office releases a lapsed hold');
select t.count_is($$select count(*) from public.date_capacity where date = '2027-04-24'$$, 0, 'a released date frees its stations');

select t.login('admin');
select t.works($$update public.agreement_versions set title = 'Agreement v2 (draft)' where version = 2$$, 'admin edits a draft agreement');
select t.fails($$update public.agreement_versions set title = 'Rewrite' where version = 1$$, 'a signed agreement version cannot change');
select t.fails($$delete from public.agreement_versions where version = 1$$, 'a signed agreement version cannot be deleted');

select t.login('owner');
select t.fails($$insert into public.agreement_signatures (company_id, job_id, version_id, signer_name, signer_email) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', 'Fake', 'f@test.invalid')$$, 'nobody signs through the API, not even the owner');

reset role;
select t.works($$update public.agreement_signatures set pdf_path = 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/agreement.pdf' where id = '61000000-0000-0000-0000-0000000000a1'$$, 'the server files the signed PDF');
select t.fails($$update public.agreement_signatures set signer_name = 'Someone else' where id = '61000000-0000-0000-0000-0000000000a1'$$, 'a signature cannot be changed');
select t.fails($$delete from public.agreement_signatures where id = '61000000-0000-0000-0000-0000000000a1'$$, 'a signature cannot be removed');

-- ---------------------------------------------------------------------------
-- Wave A writes: the coordinator portal surface
-- ---------------------------------------------------------------------------
select t.login('coord');
select t.count_is($$with u as (update public.planning_forms set answers = '{"picture_day_contact": "Pat"}', submitted_at = now(), submitted_by = auth.uid() where job_id = '40000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 1, 'coordinator submits the planning form');
select t.count_is($$with u as (update public.planning_forms set answers = '{}' where job_id = '40000000-0000-0000-0000-0000000000a2' returning 1) select count(*) from u$$, 0, 'coordinator cannot touch another job''s form');
select t.fails($$update public.planning_forms set sent_at = null where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 'coordinator cannot change when the form was sent');
-- League logo: still logged in as the coordinator of job A1.
select t.fails($$insert into public.organization_logos (org_id, company_id, storage_path, file_name, mime_type, size_bytes) values ('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'x', 'x.png', 'image/png', 10)$$, 'nobody writes a logo row directly');
select t.fails($$update public.organization_logos set storage_path = 'elsewhere'$$, 'a coordinator cannot repoint the logo');
select t.works($$select public.confirm_league_logo('40000000-0000-0000-0000-0000000000a1')$$, 'coordinator confirms the logo on file');
select t.count_is($$select count(*) from public.organization_logos where org_id = '20000000-0000-0000-0000-0000000000a1' and confirmed_by = auth.uid() and confirmed_at > now() - interval '1 minute'$$, 1, 'the confirmation is recorded');
select t.fails($$select public.confirm_league_logo('40000000-0000-0000-0000-0000000000a2')$$, 'coordinator cannot confirm through a job that is not theirs');
select t.fails($$select public.set_league_logo('40000000-0000-0000-0000-0000000000a1', 'b0000000-0000-0000-0000-00000000000b/20000000-0000-0000-0000-0000000000b1/b.png', 'b.png', 'image/png', 1000)$$, 'a logo path outside the league is refused');
select t.fails($$select public.set_league_logo('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/../x.png', 'x.png', 'image/png', 1000)$$, 'a logo path that climbs out is refused');
select t.fails($$select public.set_league_logo('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/new.exe', 'new.exe', 'application/x-msdownload', 1000)$$, 'a logo of the wrong type is refused');
select t.count_is($$select count(*) from (select public.set_league_logo('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/new.png', 'new.png', 'image/png', 2000) as old) x where old = 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/old.png'$$, 1, 'coordinator replaces the logo and gets the old file back to remove');
select t.count_is($$select count(*) from public.organization_logos where file_name = 'new.png' and uploaded_by = auth.uid()$$, 1, 'the new logo is on file');
select t.fails($$select public.set_league_logo_office('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/c.png', 'c.png', 'image/png', 1000)$$, 'a coordinator cannot use the office logo upload');
select t.login('support');
select t.fails($$select public.set_league_logo_office('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/s.png', 's.png', 'image/png', 1000)$$, 'support cannot upload a league logo');
select t.login('office');
select t.fails($$select public.set_league_logo_office('20000000-0000-0000-0000-0000000000b1', 'b0000000-0000-0000-0000-00000000000b/20000000-0000-0000-0000-0000000000b1/o.png', 'o.png', 'image/png', 1000)$$, 'the office cannot set another company''s league logo');
select t.fails($$select public.set_league_logo_office('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/o.png', 'o.png', 'image/png', 1000)$$, 'an office logo path outside the league is refused');
select t.count_is($$select count(*) from (select public.set_league_logo_office('20000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/office.png', 'office.png', 'image/png', 3000) as old) x where old = 'a0000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/new.png'$$, 1, 'the office replaces a league logo and gets the old file back to remove');
select t.count_is($$select count(*) from public.organization_logos where file_name = 'office.png' and confirmed_at is null and confirmed_by is null$$, 1, 'an office upload does not count as the league confirming it');
select t.login('coord');
select t.works($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/r2.xlsx', 'r2.xlsx', 'application/vnd.ms-excel', 5000, auth.uid())$$, 'coordinator uploads a roster');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a2/r.csv', 'r.csv', 'text/csv', 10, auth.uid())$$, 'coordinator cannot upload to another job');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/r3.csv', 'r3.csv', 'text/csv', 10, '10000000-0000-0000-0000-000000000003')$$, 'coordinator cannot upload as someone else');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/big.pdf', 'big.pdf', 'application/pdf', 30000000, auth.uid())$$, 'a roster file over 25 MB is refused');
select t.works($$insert into public.teams (id, company_id, job_id, name, source) values ('70000000-0000-0000-0000-0000000000a4', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Bears', 'coordinator')$$, 'coordinator adds a team');
select t.fails($$insert into public.teams (company_id, job_id, name, source) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Wolves', 'office')$$, 'coordinator cannot add a team as the office');
select t.fails($$update public.teams set tc_number = '12' where id = '70000000-0000-0000-0000-0000000000a1'$$, 'coordinator cannot set team card numbers');
select t.works($$update public.teams set coach_name = 'Coach Lee' where id = '70000000-0000-0000-0000-0000000000a1'$$, 'coordinator fills in a coach');
select t.count_is($$with d as (delete from public.teams where id = '70000000-0000-0000-0000-0000000000a2' returning 1) select count(*) from d$$, 0, 'coordinator cannot delete a team from the roster');
select t.works($$insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', 1, '09:00', 15, '70000000-0000-0000-0000-0000000000a2')$$, 'coordinator places a team');
select t.fails($$insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', 2, '10:00', 15, '70000000-0000-0000-0000-0000000000a3')$$, 'a slot cannot use another job''s team');
select t.fails($$insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '80000000-0000-0000-0000-0000000000a2', 1, '10:00', 15, '70000000-0000-0000-0000-0000000000a3')$$, 'coordinator cannot schedule another job');
select t.count_is($$select count(*) from public.schedule_problems('80000000-0000-0000-0000-0000000000a1')$$, 2, 'the scheduler names an overlap and a team with no slot');
select t.fails($$select public.submit_schedule('80000000-0000-0000-0000-0000000000a1')$$, 'an incomplete schedule cannot be submitted');
select t.fails($$update public.schedules set status = 'submitted' where id = '80000000-0000-0000-0000-0000000000a1'$$, 'coordinator cannot mark a schedule submitted directly');
select t.fails($$update public.schedules set stations = 6 where id = '80000000-0000-0000-0000-0000000000a1'$$, 'coordinator cannot add stations');
select t.works($$update public.schedule_slots set station = 2 where team_id = '70000000-0000-0000-0000-0000000000a2'$$, 'coordinator moves a team to station 2');
select t.works($$insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '80000000-0000-0000-0000-0000000000a1', 1, '09:15', 15, '70000000-0000-0000-0000-0000000000a4')$$, 'coordinator places the last team');
select t.works($$update public.schedule_slots set team_id = case team_id when '70000000-0000-0000-0000-0000000000a2' then '70000000-0000-0000-0000-0000000000a4'::uuid else '70000000-0000-0000-0000-0000000000a2'::uuid end where team_id in ('70000000-0000-0000-0000-0000000000a2', '70000000-0000-0000-0000-0000000000a4')$$, 'coordinator swaps two teams between slots');
select t.works($$update public.schedule_slots set team_id = case team_id when '70000000-0000-0000-0000-0000000000a2' then '70000000-0000-0000-0000-0000000000a4'::uuid else '70000000-0000-0000-0000-0000000000a2'::uuid end where team_id in ('70000000-0000-0000-0000-0000000000a2', '70000000-0000-0000-0000-0000000000a4')$$, 'coordinator swaps them back');
select t.count_is($$select count(*) from public.schedule_problems('80000000-0000-0000-0000-0000000000a1')$$, 0, 'the schedule is complete');
select t.works($$select public.submit_schedule('80000000-0000-0000-0000-0000000000a1')$$, 'coordinator submits a complete schedule');
select t.fails($$insert into public.job_messages (company_id, job_id, author_id, author_kind, body, internal) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', auth.uid(), 'coordinator', 'psst', true)$$, 'coordinator cannot post an internal note');
select t.fails($$insert into public.job_messages (company_id, job_id, author_id, author_kind, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', auth.uid(), 'staff', 'I am staff')$$, 'coordinator cannot post as staff');
select t.works($$insert into public.job_messages (company_id, job_id, author_id, author_kind, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', auth.uid(), 'coordinator', 'Roster attached')$$, 'coordinator posts a message');
select t.count_is($$select count(*) from public.photo_day_readiness where agreement_signed and planning_form = 'submitted' and roster = 'received' and schedule = 'submitted' and captura_gallery$$, 1, 'readiness shows what the coordinator finished');
select t.fails($$insert into public.date_holds (company_id, job_id, photo_day_id, expires_on) select company_id, job_id, id, current_date from public.photo_days$$, 'coordinator cannot place a hold');

select t.login('office');
select t.count_is($$select count(*) from public.agent_events where kind in ('planning_form.submitted', 'roster.uploaded', 'schedule.submitted', 'portal.message')$$, 5, 'portal actions wake the agent');
select t.fails($$insert into public.agent_events (company_id, kind) values ('a0000000-0000-0000-0000-00000000000a', 'test.event')$$, 'people cannot write agent events');
select t.works($$update public.schedules set stations = 3 where id = '80000000-0000-0000-0000-0000000000a2'$$, 'office changes stations');
-- ---------------------------------------------------------------------------
-- Wave A: portal links and signing
-- ---------------------------------------------------------------------------
reset role;
insert into public.contacts (id, company_id, full_name, email) values
  ('30000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'Coord Person', 'COORD@test.invalid'),
  ('30000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'Office Person', 'office@test.invalid'),
  ('30000000-0000-0000-0000-0000000000a4', 'a0000000-0000-0000-0000-00000000000a', 'New Person', 'new@test.invalid'),
  ('30000000-0000-0000-0000-0000000000a5', 'a0000000-0000-0000-0000-00000000000a', 'Two Addresses', 'First@test.invalid; second@test.invalid'),
  ('30000000-0000-0000-0000-0000000000a6', 'a0000000-0000-0000-0000-00000000000a', 'Hides Staff', 'other@test.invalid; office@test.invalid');
insert into public.portal_links (company_id, job_id, contact_id, token_hash, expires_at, revoked_at) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a5', 'hash-two', now() + interval '30 days', null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a6', 'hash-staff-second', now() + interval '30 days', null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '30000000-0000-0000-0000-0000000000a2', 'hash-a2', now() + interval '30 days', null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a3', 'hash-staff', now() + interval '30 days', null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a4', 'hash-old', now() - interval '1 day', null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a4', 'hash-revoked', now() + interval '30 days', now());

select t.count_is($$select count(*) from public.portal_link_lookup('hash-a2') where profile_id = '10000000-0000-0000-0000-000000000006' and email = 'coord@test.invalid'$$, 1, 'the server finds a live link and its person');
select t.count_is($$select count(*) from public.portal_link_lookup('hash-old')$$, 0, 'an expired link finds nothing');
select t.count_is($$select count(*) from public.portal_link_lookup('hash-revoked')$$, 0, 'a revoked link finds nothing');
select t.count_is($$select count(*) from public.portal_link_lookup('no-such-hash')$$, 0, 'an unknown token finds nothing');
select t.fails($$select * from public.portal_link_lookup('hash-staff')$$, 'a portal link never opens a staff account');
select t.count_is($$select count(*) from public.portal_link_lookup('hash-two') where email = 'first@test.invalid'$$, 1, 'a contact with two addresses signs in with the first');
select t.fails($$select * from public.portal_link_lookup('hash-staff-second')$$, 'a staff address anywhere in the field blocks the link');
select t.count_is($$select count(*) from unnest(private.email_addresses('A@x.org;  b@y.org, <c@z.org> nope')) a$$, 3, 'an email field splits into its addresses');
select t.fails($$select public.portal_admit((select id from public.portal_links where token_hash = 'hash-a2'), '10000000-0000-0000-0000-000000000003')$$, 'a link cannot admit a different person');

select t.login('coord');
select t.fails($$select * from public.portal_link_lookup('hash-a2')$$, 'people cannot look up portal links');
select t.fails($$select public.portal_admit((select id from public.portal_links limit 1), auth.uid())$$, 'people cannot admit themselves');

reset role;
select t.works($$select public.portal_admit((select id from public.portal_links where token_hash = 'hash-a2'), '10000000-0000-0000-0000-000000000006')$$, 'the server admits the coordinator to the job on their link');
select t.count_is($$select count(*) from public.portal_links where token_hash = 'hash-a2' and last_used_at is not null$$, 1, 'the link records its use');

select t.login('coord');
select t.count_is($$select count(*) from public.jobs$$, 2, 'the coordinator now sees both of their jobs');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', 'Coord Person', '{"fees": "CP"}')$$, 'a released date cannot be signed');

reset role;
update public.jobs set status = 'held' where id = '40000000-0000-0000-0000-0000000000a2';
insert into public.date_holds (company_id, job_id, photo_day_id, offer_id, expires_on)
  select pd.company_id, pd.job_id, pd.id, o.id, current_date + 14
  from public.photo_days pd, public.season_offers o
  where pd.job_id = '40000000-0000-0000-0000-0000000000a2' and o.company_id = 'a0000000-0000-0000-0000-00000000000a' and o.season = 'Spring 2027';

select t.login('office');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', 'Office Person', '{"fees": "OP"}')$$, 'the office cannot sign for a league');

select t.login('coord');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a2', 'Coord Person', '{"fees": "CP"}')$$, 'a draft agreement cannot be signed');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', 'Coord Person', '{}')$$, 'every section that needs initials must be initialled');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', ' ', '{"fees": "CP"}')$$, 'a signature needs a typed name');
select t.fails($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a1', '60000000-0000-0000-0000-0000000000a1', 'Coord Person', '{"fees": "CP"}')$$, 'the same agreement cannot be signed twice for a job');
select t.works($$select public.sign_agreement('40000000-0000-0000-0000-0000000000a2', '60000000-0000-0000-0000-0000000000a1', 'Coord Person', '{"fees": "CP"}', '203.0.113.9', 'test agent')$$, 'the coordinator signs');
select t.count_is($$select count(*) from public.agreement_signatures where job_id = '40000000-0000-0000-0000-0000000000a2' and signer_email = 'coord@test.invalid' and initials ->> 'fees' = 'CP'$$, 1, 'the signature records the signer and initials');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a2' and status = 'planning'$$, 1, 'signing moves the job from held to planning');
select t.count_is($$select count(*) from public.date_holds where job_id = '40000000-0000-0000-0000-0000000000a2' and status = 'confirmed'$$, 1, 'signing confirms the hold');

select t.login('office');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2027' and stage = 'confirmed'$$, 1, 'signing confirms the season offer');
select t.count_is($$select count(*) from public.touchpoints where actor_kind = 'contact' and channel = 'portal'$$, 1, 'signing is logged as a touchpoint');
select t.count_is($$select count(*) from public.agent_events where kind = 'agreement.signed' and job_id = '40000000-0000-0000-0000-0000000000a2'$$, 1, 'signing wakes the agent');

-- ---------------------------------------------------------------------------
-- Wave A: season board and holds
-- ---------------------------------------------------------------------------
reset role;
insert into public.organizations (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'League A2');
insert into public.jobs (id, company_id, org_id, name, expected_subjects, expected_teams) values
  ('40000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2', 'Job A3', 300, 24);
insert into public.photo_days (company_id, job_id, date, start_time, location_name) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a3', '2027-05-01', '09:00', 'Field A3');

select t.login('support');
select t.fails($$select public.build_season_board('Spring 2028')$$, 'support cannot build the season board');
select t.login('coord');
select t.fails($$select public.build_season_board('Spring 2028')$$, 'a coordinator cannot build the season board');

select t.login('office');
select t.fails($$select public.build_season_board('Spring 28')$$, 'the season must read like Spring 2028');
select t.count_is($$select public.build_season_board('Spring 2028')$$, 2, 'the board gets an offer for each league that ran last spring');
select t.count_is($$select public.build_season_board('Spring 2028')$$, 0, 'building again adds nothing new');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a2' and priority_rank = 1 and tier = 'top'$$, 1, 'the bigger league ranks first and is top tier');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1' and priority_rank = 2 and tier = 'other'$$, 1, 'the smaller league ranks second');

select t.works($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a2'), '2028-04-15', 2::smallint)$$, 'office holds last year''s weekend for the top league');
select t.count_is($$select count(*) from public.jobs j join public.photo_days pd on pd.job_id = j.id
  where j.name = 'League A2 Spring 2028' and j.status = 'held' and j.expected_subjects = 300
    and pd.date = '2028-04-15' and pd.location_name = 'Field A3' and pd.start_time = '09:00'$$, 1, 'the held job and photo day copy last season''s details');
select t.count_is($$select count(*) from public.date_holds h join public.jobs j on j.id = h.job_id
  where j.name = 'League A2 Spring 2028' and h.status = 'held' and h.expires_on = current_date + 21$$, 1, 'a top-tier hold lasts 21 days');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2028' and stage = 'held' and offered_at is not null$$, 1, 'the offer moves to held');
select t.fails($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a2'), '2028-04-22')$$, 'a league cannot hold two dates in one season');
select t.fails($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1'), '2028-09-02')$$, 'a hold must fall in the offer''s season');
select t.fails($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1'), '2028-04-15', 9::smallint)$$, 'a date with no stations left is refused');
select t.fails($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1'), '2028-04-15', 9::smallint, true)$$, 'the office cannot overbook a date');
select t.works($$select public.hold_date((select id from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1'), '2028-04-15', 2::smallint)$$, 'a second league shares the date while stations remain');
select t.count_is($$select stations_used from public.date_capacity where date = '2028-04-15'$$, 4, 'capacity shows both holds');
select t.count_is($$select count(*) from public.date_holds h join public.jobs j on j.id = h.job_id
  where j.name = 'League A1 Spring 2028' and h.expires_on = current_date + 14$$, 1, 'an other-tier hold lasts 14 days');
select t.count_is($$select count(*) from public.job_contacts jc join public.jobs j on j.id = jc.job_id where j.name = 'League A1 Spring 2028'$$, 1, 'the league''s contact carries over to the held job');
select t.fails($$select public.extend_hold((select h.id from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A1 Spring 2028'))$$, 'the office cannot extend a hold');

select t.login('admin');
select t.count_is($$select (public.extend_hold((select h.id from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A1 Spring 2028'), 7) - current_date)$$, 21, 'an admin extends a hold by a week');

select t.login('support');
select t.fails($$select public.release_hold((select h.id from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A1 Spring 2028'))$$, 'support cannot release a hold');

select t.login('office');
select t.fails($$select public.release_hold((select h.id from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A1 Spring 2028'), 'x', 'confirmed')$$, 'a release cannot mark the offer confirmed');
select t.works($$select public.release_hold((select h.id from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A1 Spring 2028'), 'Two touches, no reply', 'no_reply')$$, 'office releases a hold after no reply');
select t.count_is($$select count(*) from public.jobs where name = 'League A1 Spring 2028' and status = 'released'$$, 1, 'the released job is marked released');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2028' and org_id = '20000000-0000-0000-0000-0000000000a1' and stage = 'no_reply'$$, 1, 'the offer records no reply');
select t.count_is($$select stations_used from public.date_capacity where date = '2028-04-15'$$, 2, 'the released stations are free again');
select t.count_is($$select count(*) from public.touchpoints where summary like 'Hold released: Two touches%'$$, 1, 'the release is on the league timeline');

-- ---------------------------------------------------------------------------
-- Wave A: the daily clock and the approval queue
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claim.sub', '', true);
select private.seed_clock_defaults('a0000000-0000-0000-0000-00000000000a');

select t.login('owner');
select t.fails($$select public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date)$$, 'even the owner cannot run the daily clock');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Holds: nothing due on day one, a reminder five days before, release after.
select t.count_is($$select jsonb_array_length(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date))$$, 0, 'nothing is due the day a hold is placed');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date + 16)) e where e ->> 'kind' = 'holds.remind'$$, 1, 'a hold reminder is due five days before release');
insert into public.clock_log (company_id, key, kind, outcome, run_on)
select 'a0000000-0000-0000-0000-00000000000a', e ->> 'key', 'holds.remind', 'queued', current_date + 16
from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date + 16)) e where e ->> 'kind' = 'holds.remind';
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date + 17)) e where e ->> 'kind' = 'holds.remind'$$, 0, 'a reminder goes out once per hold window');
select t.count_is($$select count(*) from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A2 Spring 2028' and h.status = 'held'$$, 1, 'the hold stands through its last day');
select t.works($$select public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date + 22)$$, 'the clock runs the day after a hold lapses');
select t.count_is($$select count(*) from public.date_holds h join public.jobs j on j.id = h.job_id where j.name = 'League A2 Spring 2028' and h.status = 'held'$$, 0, 'a lapsed hold is released');
select t.count_is($$select count(*) from public.jobs where name = 'League A2 Spring 2028' and status = 'released'$$, 1, 'the lapsed job is released');
select t.count_is($$select count(*) from public.season_offers where season = 'Spring 2028' and stage = 'no_reply'$$, 2, 'the lapsed offer records no reply');
select t.count_is($$select count(*) from public.touchpoints where summary like 'Hold released: Hold lapsed%' and actor_kind = 'system'$$, 1, 'the timeline shows the platform released it');

-- The chase, on each job's own clock. Job A2 shoots 2027-04-24.
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2027-02-26')) e where e ->> 'kind' like 'chase.%'$$, 0, 'no chase before eight weeks out');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2027-02-27')) e
  where e ->> 'kind' = 'chase.request' and e ->> 'job_id' = '40000000-0000-0000-0000-0000000000a2'
    and e ->> 'due_on' = '2027-04-03' and e -> 'missing' ? 'roster' and not e -> 'missing' ? 'agreement'$$, 1, 'eight weeks out the request is due, listing only what is missing');
insert into public.clock_log (company_id, key, kind, job_id, outcome, run_on)
values ('a0000000-0000-0000-0000-00000000000a', 'chase:40000000-0000-0000-0000-0000000000a2:request', 'chase.request', '40000000-0000-0000-0000-0000000000a2', 'queued', '2027-02-27');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2027-02-28')) e where e ->> 'job_id' = '40000000-0000-0000-0000-0000000000a2'$$, 0, 'a chase step is drafted once');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2027-03-27')) e
  where e ->> 'kind' = 'chase.due_soon' and e ->> 'job_id' = '40000000-0000-0000-0000-0000000000a2'$$, 1, 'four weeks out the due-in-one-week note is due');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a2' and title like 'Call %' and due_on = '2027-03-28'$$, 1, 'four weeks out a call task is created');
select t.count_is($$select count(*) from public.clock_log where key = 'chase:40000000-0000-0000-0000-0000000000a2:reminder' and outcome = 'skipped'$$, 1, 'a step whose day passed is skipped, not sent late');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2027-03-28')) e where e ->> 'kind' = 'chase.due_soon' and e ->> 'job_id' = '40000000-0000-0000-0000-0000000000a2'$$, 1, 'an undrafted step stays due until it is logged');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a2' and title like 'Call %'$$, 1, 'the call task is created once');

select t.count_is($$select count(*) from public.clock_log where key = 'chase:40000000-0000-0000-0000-0000000000a1:request' and outcome = 'not_needed'$$, 1, 'a job with nothing missing gets no chase');

-- The queue: staff decide, the streak counts clean approvals.
insert into public.agent_actions (id, company_id, action_type_key, actor_kind, status, draft) values
  ('70000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"subject": "S", "body": "B"}'),
  ('70000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"subject": "S", "body": "B"}'),
  ('70000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'chase.at_risk', 'system', 'proposed', '{"subject": "S", "body": "B"}'),
  ('70000000-0000-0000-0000-0000000000a4', 'a0000000-0000-0000-0000-00000000000a', 'chase.reminder', 'system', 'proposed', '{"subject": "S", "body": "B"}');
insert into public.clock_log (company_id, key, kind, outcome, run_on) values ('a0000000-0000-0000-0000-00000000000a', 'test:visible', 'chase.request', 'queued', current_date);

select t.login('coord');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a1', true)$$, 'a coordinator cannot decide a queued action');
select t.count_is($$select count(*) from public.clock_log$$, 0, 'a coordinator cannot read the clock log');
select t.login('crew');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a1', true)$$, 'crew cannot decide a queued action');
select t.login('owner_b');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a1', true)$$, 'another company cannot decide this company''s action');

select t.login('support');
select t.count_is($$select count(*) from public.clock_log where key = 'test:visible'$$, 1, 'staff read the clock log');
select t.fails($$insert into public.clock_log (company_id, key, kind, outcome, run_on) values ('a0000000-0000-0000-0000-00000000000a', 'x', 'x', 'queued', current_date)$$, 'staff cannot write the clock log');
select t.count_is($$select (public.decide_action('70000000-0000-0000-0000-0000000000a1', true) = 'approved')::int$$, 1, 'support approves a chase draft');
select t.count_is($$select clean_streak from public.action_types where key = 'chase.request'$$, 1, 'a clean approval grows the streak');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a1', false)$$, 'an action is decided once');
select t.count_is($$select (public.decide_action('70000000-0000-0000-0000-0000000000a2', true, '{"subject": "S", "body": "Edited"}') = 'edited')::int$$, 1, 'an approval with changes is recorded as edited');
select t.count_is($$select clean_streak from public.action_types where key = 'chase.request'$$, 0, 'an edit resets the streak');
select t.count_is($$select count(*) from public.agent_actions where id = '70000000-0000-0000-0000-0000000000a2' and draft ->> 'body' = 'Edited' and decided_by = '10000000-0000-0000-0000-000000000004'$$, 1, 'the edited draft and who decided are kept');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a3', true)$$, 'support cannot decide a date-at-risk note');
select t.login('office');
select t.fails($$select public.decide_action('70000000-0000-0000-0000-0000000000a3', true)$$, 'the office cannot decide a date-at-risk note');
select t.count_is($$select (public.decide_action('70000000-0000-0000-0000-0000000000a4', false, null, 'Called them instead') = 'rejected')::int$$, 1, 'the office rejects a draft with a note');
select t.login('admin');
select t.count_is($$select (public.decide_action('70000000-0000-0000-0000-0000000000a3', true) = 'approved')::int$$, 1, 'an admin decides a date-at-risk note');

-- ---------------------------------------------------------------------------
-- League money terms
-- ---------------------------------------------------------------------------
select t.login('support');
select t.count_is($$with u as (update public.organization_terms set sponsorship = 'x' where org_id = '20000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 0, 'support cannot change league money terms');
select t.login('office');
select t.count_is($$with u as (update public.organization_terms set sponsorship = '$500 a season', rebate = '10% of sales' where org_id = '20000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 1, 'the office records league money terms');
select t.login('support');
select t.count_is($$select count(*) from public.organization_terms where org_id = '20000000-0000-0000-0000-0000000000a1' and rebate = '10% of sales'$$, 1, 'support reads league money terms');
select t.login('coord');
select t.count_is($$select count(*) from public.organization_terms$$, 0, 'a coordinator never sees league money terms');
select t.login('crew');
select t.count_is($$select count(*) from public.organization_terms$$, 0, 'crew never see league money terms');

-- ---------------------------------------------------------------------------
-- Wave A: planning form, roster paths and the scheduler helpers
-- ---------------------------------------------------------------------------
select t.login('coord');
select t.works($$select public.save_planning_form('40000000-0000-0000-0000-0000000000a1', '{"setup": "indoors"}', false)$$, 'coordinator saves planning answers');
select t.fails($$select public.save_planning_form('40000000-0000-0000-0000-0000000000a3', '{"setup": "indoors"}', false)$$, 'coordinator cannot fill in another job''s form');
select t.fails($$select public.save_planning_form('40000000-0000-0000-0000-0000000000a1', '[]', false)$$, 'planning answers must be an object');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a3/x.csv', 'x.csv', 'text/csv', 10, auth.uid())$$, 'a roster row cannot point at another job''s file');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/x.exe', 'x.exe', 'application/octet-stream', 10, auth.uid())$$, 'a roster file of another type is refused');
select t.count_is($$select count(*) from public.schedules where id = public.open_schedule((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1'))$$, 1, 'opening a schedule twice returns the same one');
select t.fails($$select public.open_schedule((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a3'))$$, 'coordinator cannot open another job''s schedule');
select t.fails($$select public.set_schedule_status('80000000-0000-0000-0000-0000000000a1', 'complete')$$, 'coordinator cannot mark a schedule complete');
select t.works($$update public.schedule_slots set minutes = 10 where team_id = '70000000-0000-0000-0000-0000000000a4'$$, 'coordinator changes a slot after submitting');
select t.count_is($$select count(*) from public.schedules where id = '80000000-0000-0000-0000-0000000000a1' and status = 'started' and submitted_at is null$$, 1, 'a change after submitting reopens the schedule');
select t.works($$select public.submit_schedule('80000000-0000-0000-0000-0000000000a1')$$, 'coordinator submits again');
select t.login('office');
select t.works($$select public.set_schedule_status('80000000-0000-0000-0000-0000000000a1', 'complete')$$, 'office marks the schedule complete');
select t.works($$update public.schedule_slots set minutes = 15 where team_id = '70000000-0000-0000-0000-0000000000a4'$$, 'office edits a slot');
select t.count_is($$select count(*) from public.schedules where id = '80000000-0000-0000-0000-0000000000a1' and status = 'complete'$$, 1, 'an office edit leaves the schedule complete');
select t.fails($$select public.set_schedule_status('80000000-0000-0000-0000-0000000000a1', 'submitted')$$, 'only complete or started can be set');
select t.works($$insert into public.teams (company_id, job_id, name, source) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Late Team', 'office')$$, 'office adds a late team');
select t.count_is($$select count(*) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1' and (tc_number is null or tc_number !~ '^[0-9]+$')$$, 0, 'every team on the job has a team card number');
select t.count_is($$select count(*) - count(distinct tc_number) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 0, 'no two teams on a job share a team card number');
select t.count_is($$select count(*) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1' and name = 'Late Team' and tc_number::int = (select max(tc_number::int) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1')$$, 1, 'a late team takes the next team card number');
select t.count_is($$select count(*) from public.schedules where id = '80000000-0000-0000-0000-0000000000a1' and status = 'started'$$, 1, 'a new team reopens a complete schedule');
select t.count_is($$select count(*) from public.planning_due('40000000-0000-0000-0000-0000000000a1') where weeks_due = 3 and deadline_days = 10$$, 1, 'the planning dates read from settings');
select t.login('crew');
select t.fails($$select public.save_planning_form('40000000-0000-0000-0000-0000000000a1', '{}', true)$$, 'crew cannot fill in a planning form');

-- ---------------------------------------------------------------------------
-- The finished roster file: office only, this job's file only
-- ---------------------------------------------------------------------------
select t.login('coord');
select t.fails($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/standard/x.csv', '[{"group":"U8 - Tigers - Smith","name":"Tigers","division":"U8","coach":"Coach Smith","sponsor":null,"players":11},{"group":"U8 - Lions - Jones","name":"Lions","division":"U8","coach":"Coach Jones","sponsor":"Pizza Place","players":9}]', 20)$$, 'coordinator cannot import a finished roster');
select t.login('crew');
select t.fails($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/standard/x.csv', '[{"group":"U8 - Tigers - Smith","name":"Tigers","division":"U8","coach":"Coach Smith","sponsor":null,"players":11},{"group":"U8 - Lions - Jones","name":"Lions","division":"U8","coach":"Coach Jones","sponsor":"Pizza Place","players":9}]', 20)$$, 'crew cannot import a finished roster');
select t.login('office');
select t.fails($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a3/standard/x.csv', '[{"group":"U8 - Tigers - Smith","name":"Tigers","division":"U8","coach":"Coach Smith","sponsor":null,"players":11},{"group":"U8 - Lions - Jones","name":"Lions","division":"U8","coach":"Coach Jones","sponsor":"Pizza Place","players":9}]', 20)$$, 'a roster import cannot point at another job''s file');
select t.fails($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/standard/x.csv', '{}', 20)$$, 'a roster import needs a list of teams');
select t.works($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/standard/x.csv', '[{"group":"U8 - Tigers - Smith","name":"Tigers","division":"U8","coach":"Coach Smith","sponsor":null,"players":11},{"group":"U8 - Lions - Jones","name":"Lions","division":"U8","coach":"Coach Jones","sponsor":"Pizza Place","players":9}]', 20)$$, 'office imports a finished roster');
select t.count_is($$select count(*) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1' and source = 'roster' and roster_group is not null$$, 2, 'the roster''s teams are on the job');
select t.count_is($$select count(*) from public.photo_day_readiness where job_id = '40000000-0000-0000-0000-0000000000a1' and roster = 'standardized'$$, 1, 'the roster reads as standardized');
select t.works($$select public.import_standard_roster('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/standard/y.csv', '[{"group":"U8 - Tigers - Smith","name":"Tigers","division":"U8","coach":"Coach Smith","sponsor":null,"players":12}]', 20)$$, 'office imports a newer roster');
select t.count_is($$select count(*) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1' and roster_group = 'U8 - Lions - Jones'$$, 0, 'a team the new roster dropped is removed');
select t.count_is($$select count(*) from public.teams where job_id = '40000000-0000-0000-0000-0000000000a1' and roster_group = 'U8 - Tigers - Smith' and player_count = 12$$, 1, 'a team in both rosters is updated, not doubled');
select t.count_is($$select count(*) from public.roster_versions where job_id = '40000000-0000-0000-0000-0000000000a1' and status = 'ready'$$, 1, 'only the newest roster is the ready one');
select t.count_is($$select count(*) from public.roster_versions where job_id = '40000000-0000-0000-0000-0000000000a1' and status = 'superseded' and csv_path like '%/standard/x.csv'$$, 1, 'the earlier roster is superseded');
select t.count_is($$select count(*) from public.roster_versions where job_id = '40000000-0000-0000-0000-0000000000a1' and csv_path like '%/standard/x.csv' and diff is null$$, 1, 'a first roster has nothing to compare against');
select t.count_is($$select count(*) from public.roster_versions where job_id = '40000000-0000-0000-0000-0000000000a1' and status = 'ready' and diff -> 'removed' -> 0 ->> 'name' = 'Lions' and (diff -> 'removed' -> 0 ->> 'kept')::boolean = false and jsonb_array_length(diff -> 'added') = 0$$, 1, 'a newer roster records the team it dropped');
select t.count_is($$select count(*) from public.roster_versions where job_id = '40000000-0000-0000-0000-0000000000a1' and status = 'ready' and diff -> 'changed' -> 0 ->> 'name' = 'Tigers' and (diff -> 'changed' -> 0 ->> 'from')::int = 11 and (diff -> 'changed' -> 0 ->> 'to')::int = 12$$, 1, 'a newer roster records a head count that moved');

-- Ask SNAP: staff only, one question at a time each, stopped at the day's cap.
select t.login('coord');
select t.fails($$select public.ask_snap_begin('How many jobs are in planning?')$$, 'a coordinator cannot use Ask SNAP');
select t.fails($$select public.ask_snap_status()$$, 'a coordinator cannot read Ask SNAP spend');
select t.login('office');
select t.count_is($$select count(*) from (select public.ask_snap_begin('How many jobs are in planning?') as r) s where r ->> 'stop' = 'off'$$, 1, 'Ask SNAP is off until a cap is set');
select t.login('admin');
select t.works($$insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'agent.daily_budget_usd', '1')$$, 'admin sets the daily cap');
select t.login('office');
select t.fails($$select public.ask_snap_finish((public.ask_snap_begin('q') ->> 'run_id')::uuid, true, 'm', 'a', 1, 10, 10, 9, null)$$, 'a question cannot record an absurd cost');
select t.works($$select public.ask_snap_finish((public.ask_snap_begin('How many jobs are in planning?') ->> 'run_id')::uuid, true, 'm', 'Two.', 1, 100, 20, 0.4, null)$$, 'office asks and the run is recorded');
select t.count_is($$select count(*) from (select public.ask_snap_begin('still thinking') as r) s where r ->> 'run_id' is not null$$, 1, 'office asks again under the cap');
select t.count_is($$select count(*) from (select public.ask_snap_begin('a second at once') as r) s where r ->> 'stop' = 'busy'$$, 1, 'one question at a time per person');
select t.login('support');
select t.fails($$select public.ask_snap_finish(gen_random_uuid(), true, 'm', 'a', 0, 0, 0, 0, null)$$, 'nobody closes a question that is not theirs');
select t.works($$select public.ask_snap_finish((public.ask_snap_begin('Who has not sent a roster?') ->> 'run_id')::uuid, true, 'm', 'Nobody.', 2, 100, 20, 0.7, null)$$, 'support asks');
select t.count_is($$select count(*) from (select public.ask_snap_begin('one more') as r) s where r ->> 'stop' = 'day'$$, 1, 'the daily cap stops the next question');
select t.count_is($$select count(*) from public.agent_runs$$, 0, 'support cannot read the run log');
select t.login('crew');
select t.fails($$select public.ask_snap_begin('one more')$$, 'crew cannot use Ask SNAP');
select t.login('admin');
select t.count_is($$select count(*) from public.agent_runs where trigger = 'ask_snap'$$, 3, 'admin reads every Ask SNAP run');
select t.count_is($$select count(*) from (select public.ask_snap_status() as r) s where (r ->> 'spent_today')::numeric = 1.1 and (r ->> 'daily_cap')::numeric = 1$$, 1, 'the status shows the day''s spend and cap');

-- ---------------------------------------------------------------------------
-- The Wave A exit line, start to finish on one league: a held date, a signed
-- agreement, a complete schedule in the portal, and the chase on the right days.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.organizations (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a9', 'a0000000-0000-0000-0000-00000000000a', 'League A9');
insert into public.season_offers (company_id, org_id, season, stage, tier) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a9', 'Spring 2029', 'offered', 'other');

select t.login('office');
select t.works($$select public.hold_date((select id from public.season_offers where season = 'Spring 2029'), '2029-04-14', 1::smallint)$$, 'exit: the office holds a date for the league');
select t.count_is($$select count(*) from public.jobs where name = 'League A9 Spring 2029' and status = 'held'$$, 1, 'exit: the job starts as held');

reset role;
insert into public.portal_links (company_id, job_id, contact_id, token_hash, expires_at)
  select 'a0000000-0000-0000-0000-00000000000a', id, '30000000-0000-0000-0000-0000000000a2', 'hash-a9', now() + interval '30 days'
  from public.jobs where name = 'League A9 Spring 2029';
select t.works($$select public.portal_admit((select id from public.portal_links where token_hash = 'hash-a9'), '10000000-0000-0000-0000-000000000006')$$, 'exit: the coordinator opens the portal link');

select t.login('coord');
select t.works($$select public.sign_agreement((select id from public.jobs where name = 'League A9 Spring 2029'), '60000000-0000-0000-0000-0000000000a1', 'Coord Person', '{"fees": "CP"}')$$, 'exit: the coordinator signs the agreement');
select t.count_is($$select count(*) from public.jobs where name = 'League A9 Spring 2029' and status = 'planning'$$, 1, 'exit: the signed job moves to planning');

reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2029-02-16')) e where e ->> 'job_id' = (select id from public.jobs where name = 'League A9 Spring 2029')::text$$, 0, 'exit: no chase the day before eight weeks out');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2029-02-17')) e
  where e ->> 'kind' = 'chase.request' and e ->> 'job_id' = (select id from public.jobs where name = 'League A9 Spring 2029')::text and e ->> 'due_on' = '2029-03-24'
    and e -> 'missing' = '["planning_form", "roster", "schedule"]'$$, 1, 'exit: eight weeks out the request is drafted for the form, roster and schedule');

select t.login('coord');
select t.works($$select public.save_planning_form((select id from public.jobs where name = 'League A9 Spring 2029'), '{"setup": "outdoors"}', true)$$, 'exit: the coordinator submits the planning form');
select t.login('office');
select t.works($$select public.import_standard_roster((select id from public.jobs where name = 'League A9 Spring 2029'), 'a0000000-0000-0000-0000-00000000000a/' || (select id from public.jobs where name = 'League A9 Spring 2029')::text || '/standard/final.csv', '[{"group":"U10 - Bears - Lee","name":"Bears","division":"U10","coach":"Coach Lee","sponsor":null,"players":12},{"group":"U10 - Wolves - Diaz","name":"Wolves","division":"U10","coach":"Coach Diaz","sponsor":null,"players":11}]', 23)$$, 'exit: the office uploads the finished roster');

select t.login('coord');
select t.works($$select public.open_schedule((select id from public.photo_days where job_id = (select id from public.jobs where name = 'League A9 Spring 2029')))$$, 'exit: the coordinator opens the schedule');
select t.fails($$select public.submit_schedule((select id from public.schedules where job_id = (select id from public.jobs where name = 'League A9 Spring 2029')))$$, 'exit: a schedule with unplaced teams cannot be submitted');
select t.works($$insert into public.schedule_slots (company_id, job_id, schedule_id, station, starts_at, minutes, team_id)
  select s.company_id, s.job_id, s.id, 1, time '09:00' + (row_number() over (order by tm.name) - 1) * interval '15 minutes', 15, tm.id
  from public.schedules s join public.teams tm on tm.job_id = s.job_id where s.job_id = (select id from public.jobs where name = 'League A9 Spring 2029')$$, 'exit: the coordinator places both teams');
select t.works($$select public.submit_schedule((select id from public.schedules where job_id = (select id from public.jobs where name = 'League A9 Spring 2029')))$$, 'exit: the coordinator submits the schedule');
select t.login('office');
select t.works($$select public.set_schedule_status((select id from public.schedules where job_id = (select id from public.jobs where name = 'League A9 Spring 2029')), 'complete')$$, 'exit: the office approves the schedule');
select t.count_is($$select count(*) from public.photo_day_readiness where job_id = (select id from public.jobs where name = 'League A9 Spring 2029')
  and agreement_signed and planning_form = 'submitted' and roster = 'standardized' and schedule = 'complete'$$, 1, 'exit: the photo day reads as ready on every step');

reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2029-03-10')) e where e ->> 'job_id' = (select id from public.jobs where name = 'League A9 Spring 2029')::text$$, 0, 'exit: five weeks out nothing is chased once everything is in');
select t.count_is($$select count(*) from public.clock_log where key = 'chase:' || (select id from public.jobs where name = 'League A9 Spring 2029')::text || ':reminder' and outcome = 'not_needed'$$, 1, 'exit: the clock records that no reminder was needed');

-- Imported jobs stay out of the chase until the company lets them in.
insert into public.jobs (id, company_id, org_id, name, status, notion_page_id)
select '40000000-0000-0000-0000-0000000000b7', 'a0000000-0000-0000-0000-00000000000a', org_id, 'League A imported Spring 2030', 'planning', 'notion-test-b7'
from public.jobs where id = '40000000-0000-0000-0000-0000000000a2';
insert into public.photo_days (company_id, job_id, date) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000b7', '2030-05-04');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2030-03-09')) e where e ->> 'job_id' = '40000000-0000-0000-0000-0000000000b7'$$, 0, 'an imported job gets no chase');
select t.count_is($$select count(*) from public.clock_log where job_id = '40000000-0000-0000-0000-0000000000b7'$$, 0, 'a skipped imported job leaves no clock log row');
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'chase.include_imported', 'true'::jsonb);
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2030-03-09')) e where e ->> 'kind' = 'chase.request' and e ->> 'job_id' = '40000000-0000-0000-0000-0000000000b7'$$, 1, 'with the setting on, an imported job is chased');

-- The date change cascade: one action, owner or admin only.
insert into public.clock_log (company_id, key, kind, job_id, outcome, run_on)
values ('a0000000-0000-0000-0000-00000000000a', 'chase:40000000-0000-0000-0000-0000000000b7:request', 'chase.request', '40000000-0000-0000-0000-0000000000b7', 'queued', '2030-03-09');
insert into public.agent_actions (id, company_id, action_type_key, actor_kind, status, draft, record_refs) values
  ('70000000-0000-0000-0000-0000000000d1', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"subject": "S", "body": "B"}', '{"job_id": "40000000-0000-0000-0000-0000000000b7"}');

select t.login('office');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-05-11', 'Field closed')$$, 'office cannot move a photo day');
select t.fails($$update public.photo_days set date = '2030-05-11' where job_id = '40000000-0000-0000-0000-0000000000b7'$$, 'a date cannot be moved by editing the photo day');
select t.works($$update public.photo_days set notes = 'Park behind the gym' where job_id = '40000000-0000-0000-0000-0000000000b7'$$, 'office can still edit other photo day details');

select t.login('owner');
select t.fails($$update public.photo_days set status = 'cancelled' where job_id = '40000000-0000-0000-0000-0000000000b7'$$, 'even the owner cannot cancel by editing the photo day');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-05-11', '  ')$$, 'a date change needs a reason');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', null, 'Rain')$$, 'a reschedule needs a new date');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-05-04', 'Rain')$$, 'a reschedule to the same date is refused');
select t.works($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-05-11', 'Field closed')$$, 'the owner moves a photo day');
select t.count_is($$select count(*) from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7' and date = '2030-05-11' and original_date = '2030-05-04' and status = 'scheduled'$$, 1, 'the new date is set and the original date is kept');
select t.count_is($$select count(*) from public.date_changes where job_id = '40000000-0000-0000-0000-0000000000b7' and kind = 'reschedule' and from_date = '2030-05-04' and to_date = '2030-05-11' and reason = 'Field closed' and notice_id is null$$, 1, 'the change is recorded with its reason');
select t.count_is($$select count(*) from public.date_capacity where date = '2030-05-04'$$, 0, 'the old date frees its stations');
select t.count_is($$select stations_used from public.date_capacity where date = '2030-05-11'$$, 2, 'the new date takes them');
select t.count_is($$select count(*) from public.clock_log where job_id = '40000000-0000-0000-0000-0000000000b7' and key = 'chase:40000000-0000-0000-0000-0000000000b7:request'$$, 0, 'the chase clock restarts');
select t.count_is($$select count(*) from public.clock_log where job_id = '40000000-0000-0000-0000-0000000000b7' and key like '%:before:%'$$, 1, 'the old chase step keeps its row');
select t.count_is($$select count(*) from public.agent_actions where id = '70000000-0000-0000-0000-0000000000d1' and status = 'rejected' and decision_note like 'Withdrawn%'$$, 1, 'a chase draft written for the old date is withdrawn');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000b7' and (title like 'Update Captura:%' or title like 'Update the calendar:%')$$, 2, 'tasks are left for Captura and the calendar');
select t.count_is($$select count(*) from public.touchpoints where job_id = '40000000-0000-0000-0000-0000000000b7' and summary like 'Photo day moved from Sat May 04, 2030 to Sat May 11, 2030: Field closed'$$, 1, 'the league timeline shows the move');

-- A full date refuses the move unless the owner overrides.
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'capacity.stations_per_date', '3'::jsonb)
on conflict (company_id, key) do update set value = excluded.value;
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2027-04-17', 'Try a full date')$$, 'a full date refuses the move');
update public.settings set value = '10'::jsonb where company_id = 'a0000000-0000-0000-0000-00000000000a' and key = 'capacity.stations_per_date';

select t.works($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'postpone', null, 'Rain')$$, 'the owner postpones a photo day');
select t.count_is($$select count(*) from public.date_capacity where date = '2030-05-11'$$, 0, 'a postponed day frees its stations');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'postpone', null, 'Rain again')$$, 'a postponed day cannot be postponed twice');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2030-04-20')) e where e ->> 'job_id' = '40000000-0000-0000-0000-0000000000b7'$$, 0, 'a postponed day gets no chase');

select t.login('admin');
select t.works($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-05-18', 'Rain date', '{"to": ["c@example.com"], "subject": "New date", "body": "We moved."}')$$, 'an admin sets the new date with a notice');
select t.count_is($$select count(*) from public.agent_actions a join public.date_changes c on c.notice_id = a.id where c.job_id = '40000000-0000-0000-0000-0000000000b7' and a.action_type_key = 'dates.notify' and a.status = 'proposed' and a.draft ->> 'subject' = 'New date'$$, 1, 'the coordinator notice waits in the approval queue');
select t.count_is($$select count(*) from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7' and date = '2030-05-18' and original_date = '2030-05-04' and status = 'scheduled'$$, 1, 'the first date stays the original after a second move');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', '2030-03-23')) e where e ->> 'kind' = 'chase.request' and e ->> 'job_id' = '40000000-0000-0000-0000-0000000000b7'$$, 1, 'the chase starts again from the new date');

select t.login('support');
select t.count_is($$select count(*) from public.date_changes where job_id = '40000000-0000-0000-0000-0000000000b7'$$, 3, 'staff read the date changes');
select t.login('coord');
select t.count_is($$select count(*) from public.date_changes$$, 0, 'a coordinator cannot read the date changes');
select t.login('owner_b');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'cancel', null, 'Not mine')$$, 'another company cannot change this photo day');

select t.login('owner');
select t.works($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'cancel', null, 'League folded')$$, 'the owner cancels a photo day');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000b7' and status = 'cancelled'$$, 1, 'a job with every photo day cancelled is cancelled');
select t.fails($$select public.change_photo_day((select id from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000b7'), 'reschedule', '2030-06-01', 'Back on')$$, 'a cancelled photo day cannot be moved');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Notices: one line for the person it needs, readable only by them.
select t.login('support');
select t.count_is($$select count(*) from public.notices where kind = 'date.changed'$$, 0, 'support gets no notice of a date change');
select t.login('office');
select t.count_is($$select count(*) from public.notices where kind = 'date.changed' and href = '/jobs/40000000-0000-0000-0000-0000000000b7'$$, 4, 'office is told of each date change');
select t.count_is($$select count(*) from public.notices where profile_id <> '10000000-0000-0000-0000-000000000003'$$, 0, 'a person reads only their own notices');
select t.fails($$insert into public.notices (company_id, profile_id, kind, title) values ('a0000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000003', 'task.assigned', 'x')$$, 'nobody writes a notice by hand');
select t.fails($$update public.notices set title = 'changed' where kind = 'date.changed'$$, 'a notice cannot be reworded');
select t.works($$update public.notices set read_at = now() where kind = 'date.changed'$$, 'a person marks their notices read');
select t.count_is($$select count(*) from public.notices where read_at is null and kind = 'date.changed'$$, 0, 'read notices stay read');

-- A task from someone else tells the assignee; your own does not.
select t.works($$insert into public.tasks (company_id, title, assignee_id, due_on) values ('a0000000-0000-0000-0000-00000000000a', 'Send the donation check', '10000000-0000-0000-0000-000000000002', '2030-01-07')$$, 'office gives the admin a task');
select t.works($$insert into public.tasks (company_id, title, assignee_id) values ('a0000000-0000-0000-0000-00000000000a', 'My own reminder', '10000000-0000-0000-0000-000000000003')$$, 'office makes a task for themselves');
select t.count_is($$select count(*) from public.notices where kind = 'task.assigned'$$, 0, 'a task you gave yourself makes no notice');
select t.login('admin');
select t.count_is($$select count(*) from public.notices where kind = 'task.assigned' and title = 'Send the donation check' and detail = 'Due Mon Jan 07' and href = '/tasks'$$, 1, 'the admin is told of the task');
select t.count_is($$select count(*) from public.notices where kind = 'date.changed'$$, 3, 'an admin hears of date changes they did not make');

-- Turning a kind off.
select t.works($$insert into public.notice_mutes (profile_id, company_id, kind) values ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'task.assigned')$$, 'a person turns a kind of notice off');
select t.fails($$insert into public.notice_mutes (profile_id, company_id, kind) values ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-00000000000a', 'task.assigned')$$, 'a person cannot turn notices off for someone else');
select t.login('office');
select t.works($$insert into public.tasks (company_id, title, assignee_id) values ('a0000000-0000-0000-0000-00000000000a', 'Deliver the buttons', '10000000-0000-0000-0000-000000000002')$$, 'office gives the admin another task');
select t.login('admin');
select t.count_is($$select count(*) from public.notices where kind = 'task.assigned'$$, 1, 'a kind turned off makes no new notice');

-- A date-at-risk note tells owners and admins only.
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.agent_actions (company_id, action_type_key, actor_kind, status, draft) values
  ('a0000000-0000-0000-0000-00000000000a', 'chase.at_risk', 'system', 'proposed', '{"subject": "Your date is at risk", "body": "B"}');
select t.login('owner');
select t.count_is($$select count(*) from public.notices where kind = 'queue.at_risk' and detail = 'Your date is at risk' and href = '/queue'$$, 1, 'the owner is told a date-at-risk note is waiting');
select t.login('office');
select t.count_is($$select count(*) from public.notices where kind = 'queue.at_risk'$$, 0, 'office is not told of a date-at-risk note');
select t.login('coord');
select t.count_is($$select count(*) from public.notices$$, 0, 'a coordinator has no notices');
select t.fails($$insert into public.notice_mutes (profile_id, company_id, kind) values ((select auth.uid()), 'a0000000-0000-0000-0000-00000000000a', 'task.assigned')$$, 'a coordinator cannot set notice choices');
select t.login('owner_b');
select t.count_is($$select count(*) from public.notices$$, 0, 'another company sees none of these notices');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Sending an approved draft: server only, once, and never while paused.
insert into public.agent_actions (id, company_id, action_type_key, actor_kind, status, draft) values
  ('70000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"to": ["c@example.com"], "subject": "S", "body": "B"}'),
  ('70000000-0000-0000-0000-0000000000c2', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"to": ["c@example.com"], "subject": "S", "body": "B"}'),
  ('70000000-0000-0000-0000-0000000000c3', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"to": ["c@example.com"], "subject": "S", "body": "B"}');
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'a draft nobody approved cannot be sent');
select t.login('support');
select t.works($$select public.decide_action('70000000-0000-0000-0000-0000000000c1', true)$$, 'support approves a draft to send');
select t.works($$select public.decide_action('70000000-0000-0000-0000-0000000000c2', true)$$, 'support approves a second draft');
select t.works($$select public.decide_action('70000000-0000-0000-0000-0000000000c3', false)$$, 'support rejects a third draft');
select t.login('owner');
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'even the owner cannot start a send from a signed-in session');
select t.fails($$select public.action_send_finish('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1', true)$$, 'even the owner cannot mark a message sent');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c3')$$, 'a rejected draft cannot be sent');
select t.fails($$select public.action_send_begin('b0000000-0000-0000-0000-00000000000b', '70000000-0000-0000-0000-0000000000c1')$$, 'a send cannot be started for another company');
select t.fails($$select public.action_send_finish('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1', true)$$, 'a send that was not started cannot be finished');
select t.works($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'the server starts sending an approved draft');
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'a draft being sent cannot be started twice');
select t.count_is($$select (public.action_send_finish('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1', false, null, 'Gmail said no') = 'failed')::int$$, 1, 'a send that failed is recorded as failed');
select t.count_is($$select count(*) from public.agent_actions where id = '70000000-0000-0000-0000-0000000000c1' and error = 'Gmail said no' and not result ? 'send_started_at'$$, 1, 'the failure keeps its reason');
select t.works($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'a failed send can be tried again');
select t.count_is($$select (public.action_send_finish('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1', true, '{"message_id": "m1", "test_mode": true}') = 'sent')::int$$, 1, 'a finished send is recorded as sent');
select t.count_is($$select count(*) from public.agent_actions where id = '70000000-0000-0000-0000-0000000000c1' and status = 'sent' and result ->> 'message_id' = 'm1' and error is null$$, 1, 'the sent message keeps its record');
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c1')$$, 'a sent message cannot be sent again');
insert into public.agent_pauses (company_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 'send test');
select t.fails($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c2')$$, 'the pause switch stops an approved send');
update public.agent_pauses set lifted_at = now() where company_id = 'a0000000-0000-0000-0000-00000000000a' and reason = 'send test';
select t.works($$select public.action_send_begin('a0000000-0000-0000-0000-00000000000a', '70000000-0000-0000-0000-0000000000c2')$$, 'with the pause lifted the send starts');

select t.login('owner');   -- the never-list checks below run as the owner

-- ---------------------------------------------------------------------------
-- The never list (enforced in the database, whoever asks)
-- ---------------------------------------------------------------------------
select t.fails($$update public.action_types set kind = 'propose' where key = 'money.refund'$$, 'a never action cannot be moved off the list');
select t.fails($$update public.action_types set autonomy_level = 3 where key = 'money.discount'$$, 'a never action cannot earn autonomy');
select t.fails($$delete from public.action_types where key = 'job.cancel'$$, 'a never action cannot be deleted');
select t.fails($$insert into public.agent_actions (company_id, action_type_key, actor_kind, actor_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'money.refund', 'person', '10000000-0000-0000-0000-000000000001', 'proposed')$$, 'a refund cannot even be proposed');
select t.fails($$insert into public.agent_actions (company_id, action_type_key, actor_kind, actor_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'photo_day.postpone', 'person', '10000000-0000-0000-0000-000000000001', 'executed')$$, 'a postponement cannot be executed through the queue');
select t.works($$insert into public.agent_actions (company_id, action_type_key, actor_kind, actor_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'money.refund', 'person', '10000000-0000-0000-0000-000000000001', 'flagged')$$, 'a refund can be flagged for a person');
select t.fails($$insert into public.agent_actions (company_id, action_type_key, actor_kind, actor_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'messages.send', 'agent', null, 'sent')$$, 'people cannot record actions as the agent');

reset role;
-- The pause switch stops an agent send (service role path).
insert into public.agent_pauses (company_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 'test');
select t.fails($$insert into public.agent_actions (company_id, action_type_key, actor_kind, status) values ('a0000000-0000-0000-0000-00000000000a', 'messages.send', 'agent', 'sent')$$, 'a paused agent cannot send');
update public.agent_pauses set lifted_at = now() where company_id = 'a0000000-0000-0000-0000-00000000000a';
select t.works($$insert into public.agent_actions (company_id, action_type_key, actor_kind, status) values ('a0000000-0000-0000-0000-00000000000a', 'messages.send', 'agent', 'sent')$$, 'after the pause lifts the agent can send (test mode still rewrites the address)');

-- ---------------------------------------------------------------------------
-- Secrets and server-only functions
-- ---------------------------------------------------------------------------
select private.set_integration_secret('a0000000-0000-0000-0000-00000000000a', 'captura', '{"k":"v"}');
select t.count_is($$select count(*) from (select public.integration_secret('a0000000-0000-0000-0000-00000000000a', 'captura')) x$$, 1, 'the server reads a secret');
select t.login('owner');
select t.fails($$select public.integration_secret('a0000000-0000-0000-0000-00000000000a', 'captura')$$, 'even the owner cannot read a secret through the API');
select t.fails($$select private.import_notion('a0000000-0000-0000-0000-00000000000a')$$, 'the import cannot be run through the API');
select t.fails($$select * from private.notion_staging$$, 'the import staging table is not reachable');

-- Activity log captured the writes above.
select t.login('office');
select t.count_is($$select count(*) from public.activity_log where table_name = 'organizations' and action = 'insert' and actor_kind = 'person' and row_id is not null and company_id = 'a0000000-0000-0000-0000-00000000000a' and changes ->> 'name' = 'New league'$$, 1, 'the league office added is in the activity log');
select t.login('crew');
select t.count_is($$select count(*) from public.activity_log$$, 0, 'crew cannot read the activity log');

-- ---------------------------------------------------------------------------
-- Wave B: the support desk. Staff work conversations; the mail is the server's.
-- ---------------------------------------------------------------------------
reset role;
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'new' and last_inbound_at = '2027-01-04 15:00+00' and first_response_at is null$$, 1, 'mail in stamps the conversation');
select t.login('support');
select t.fails($$select count(*) from public.support_sync_state$$, 'people cannot read the mail sync state');
select t.works($$update public.support_conversations set assignee_id = '10000000-0000-0000-0000-000000000004', status = 'open', category = 'order' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'support takes a conversation');
select t.works($$update public.support_conversations set job_id = (select id from public.jobs where company_id = 'a0000000-0000-0000-0000-00000000000a' order by name limit 1) where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'support attaches a conversation to a job by hand');
select t.works($$update public.support_conversations set job_id = null where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'support removes a conversation from its job');
select t.fails($$update public.support_conversations set customer_email = 'else@test.invalid' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'the mail facts of a conversation cannot be changed');
select t.fails($$update public.support_conversations set company_id = 'b0000000-0000-0000-0000-00000000000b' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'a conversation cannot be moved to another company');
select t.fails($$delete from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'a conversation cannot be deleted');
select t.works($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'note', '10000000-0000-0000-0000-000000000004', 'Checked Captura: shipped.')$$, 'support adds a note');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'note', '10000000-0000-0000-0000-000000000003', 'As someone else')$$, 'a note cannot be written in another name');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, author_id, from_address, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'out', '10000000-0000-0000-0000-000000000004', 'help@test.invalid', 'Pretend reply')$$, 'people cannot write mail rows by hand');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000b1', 'note', '10000000-0000-0000-0000-000000000004', 'Wrong company')$$, 'a note cannot be added to another company''s conversation');
select t.fails($$update public.support_messages set body_text = 'changed' where direction = 'in'$$, 'a message cannot be reworded');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'open' and first_response_at is null$$, 1, 'a note does not count as a reply');

-- Notes for a teammate: the desk names a desk member, who is told; answering closes it.
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text, for_profile_id) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'note', '10000000-0000-0000-0000-000000000004', 'x', '10000000-0000-0000-0000-000000000003')$$, 'a note names a person only through the checked path');
select t.works($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000003', 'Did the reprint ship?')$$, 'support leaves a note for the office');
select t.fails($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000005', 'x')$$, 'crew cannot be named on a note');
select t.fails($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000008', 'x')$$, 'a person of another company cannot be named on a note');
select t.fails($$select public.support_note_for('c0000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-000000000003', 'x')$$, 'a note cannot be left on another company''s conversation');
select t.works($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', 'Please refund order 12', true, '2027-02-01')$$, 'support leaves a note with a task for the owner');
select t.count_is($$select count(*) from public.tasks where support_conversation_id = 'c0000000-0000-0000-0000-0000000000a1' and assignee_id = '10000000-0000-0000-0000-000000000001' and due_on = '2027-02-01' and title = 'Please refund order 12'$$, 1, 'the task is on the owner''s list and points at the conversation');
select t.count_is($$select count(*) from public.support_messages where conversation_id = 'c0000000-0000-0000-0000-0000000000a1' and for_profile_id is not null and answered_at is null$$, 2, 'both notes are waiting');
select t.login('crew');
select t.fails($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000003', 'x')$$, 'crew cannot leave a note');
select t.login('coord');
select t.fails($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000003', 'x')$$, 'a coordinator cannot leave a note');
select t.fails($$select public.support_note_answered((select id from public.support_messages limit 1))$$, 'a coordinator cannot mark a note answered');
select t.login('office');
select t.count_is($$select count(*) from public.notices where kind = 'support.note' and href = '/support/c0000000-0000-0000-0000-0000000000a1' and detail = 'Did the reprint ship?'$$, 1, 'the office is told of the note');
select t.works($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'note', '10000000-0000-0000-0000-000000000003', 'Yes, shipped Monday.')$$, 'the office answers with a note');
select t.count_is($$select count(*) from public.support_messages where conversation_id = 'c0000000-0000-0000-0000-0000000000a1' and for_profile_id = '10000000-0000-0000-0000-000000000003' and answered_by = '10000000-0000-0000-0000-000000000003'$$, 1, 'a note back from the person named answers it');
select t.login('owner');
select t.count_is($$select count(*) from public.notices where kind = 'task.assigned' and href = '/support/c0000000-0000-0000-0000-0000000000a1'$$, 1, 'the owner is told of the task, with a link to the conversation');
select t.count_is($$select count(*) from public.notices where kind = 'support.note'$$, 0, 'a note with a task makes one notice, not two');
select t.works($$update public.tasks set status = 'done', completed_by = '10000000-0000-0000-0000-000000000001', completed_at = now() where support_conversation_id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'the owner finishes the task');
select t.count_is($$select count(*) from public.support_messages where conversation_id = 'c0000000-0000-0000-0000-0000000000a1' and for_profile_id is not null and answered_at is null$$, 0, 'a finished task answers its note');
select t.login('support');
select t.count_is($$select count(*) from public.notices where kind = 'support.answered' and href = '/support/c0000000-0000-0000-0000-0000000000a1'$$, 2, 'the person who asked is told of each answer');
select t.works($$select public.support_note_for('c0000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000002', 'One more thing')$$, 'support leaves a note for the admin');
select t.works($$select public.support_note_answered((select id from public.support_messages where conversation_id = 'c0000000-0000-0000-0000-0000000000a1' and for_profile_id = '10000000-0000-0000-0000-000000000002'))$$, 'anyone on the desk marks a note answered');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'open' and first_response_at is null$$, 1, 'notes for a teammate do not count as a reply');
select t.works($$update public.support_conversations set status = 'closed' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'support closes a conversation');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and closed_by = '10000000-0000-0000-0000-000000000004' and closed_at is not null$$, 1, 'closing records who and when');
select t.works($$insert into public.support_saved_replies (company_id, title, body, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'Gallery link', 'Here is your gallery link.', '10000000-0000-0000-0000-000000000004')$$, 'support saves a reply');
select t.fails($$delete from public.support_saved_replies$$, 'a saved reply is switched off, not deleted');

select t.login('crew');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'note', '10000000-0000-0000-0000-000000000005', 'crew note')$$, 'crew cannot add a note');
select t.works($$update public.support_conversations set status = 'open'$$, 'a crew update touches nothing');
select t.login('coord');
select t.fails($$insert into public.support_saved_replies (company_id, title, body, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'x', 'y', '10000000-0000-0000-0000-000000000006')$$, 'a coordinator cannot save a reply');
select t.login('owner_b');
select t.works($$update public.support_conversations set status = 'open' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'another company''s update touches nothing');

-- Mail from the server: a reply stamps the first response, new mail reopens.
reset role;
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'closed'$$, 1, 'the conversation is still closed after the others tried');
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'out', 'msg-a2', 'help@test.invalid', 'It shipped Monday.', '2027-01-04 16:30+00');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and first_response_at = '2027-01-04 16:30+00' and status = 'closed'$$, 1, 'the first reply stamps the response time');
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'in', 'msg-a3', 'parent@test.invalid', 'It still has not arrived.', '2027-01-06 14:00+00');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'open' and closed_at is null and closed_by is null and last_inbound_at = '2027-01-06 14:00+00'$$, 1, 'new mail from the customer reopens a closed conversation');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, body_text) values ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'in', 'msg-a3', 'again')$$, 'the same mail cannot be stored twice');
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'out', 'msg-a4', 'help@test.invalid', 'A new one is on its way.', '2027-01-06 15:00+00');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'waiting_customer'$$, 1, 'a reply that arrives from the mailbox leaves the conversation waiting on the customer');
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'in', 'msg-a5', 'parent@test.invalid', 'Thank you.', '2027-01-06 16:00+00');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and status = 'open'$$, 1, 'the customer writing again reopens it');

-- Mail in: only the server stores a thread, once, and a thread with no mail
-- from outside stays out of the queue.
select t.login('owner');
select t.fails($$select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-x', 'Hi', '[]'::jsonb)$$, 'people cannot store mail');
select t.fails($$select public.support_sync_mark('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid')$$, 'people cannot move the sync point');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select count(*) from (select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-out', 'Your photo day', '[{"id":"g-out-1","direction":"out","from_address":"help@test.invalid","to":["c@test.invalid"],"body":"Details","sent_at":"2027-02-01T15:00:00Z"}]'::jsonb) as r) q where r->>'conversation_id' is null$$, 1, 'a thread with only our own mail is not a conversation');
select t.count_is($$select count(*) from (select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-staff', 'Missing photo', '[{"id":"g-staff-1","direction":"out","from_address":"orders@test.invalid","from_name":"Staff","to":["parent9@test.invalid"],"body":"Did your child attend?","sent_at":"2027-02-01T15:00:00Z"}]'::jsonb, 'Parent9@test.invalid') as r) q where (r->>'created')::boolean and (r->>'added')::int = 1$$, 1, 'mail a staff member started from a shared address is stored');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-staff' and customer_email = 'parent9@test.invalid' and status = 'waiting_customer' and last_inbound_at is null$$, 1, 'a staff-started conversation waits on the customer');
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-staff', 'Missing photo', '[{"id":"g-staff-1","direction":"out","from_address":"orders@test.invalid","to":["parent9@test.invalid"],"body":"Did your child attend?","sent_at":"2027-02-01T15:00:00Z"},{"id":"g-staff-2","direction":"in","from_address":"parent9@test.invalid","from_name":"Parent Nine","to":["orders@test.invalid"],"body":"Yes","sent_at":"2027-02-01T16:00:00Z"}]'::jsonb)->>'added')::int$$, 1, 'the customer''s answer joins the staff-started conversation');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-staff' and customer_email = 'parent9@test.invalid' and status = 'open'$$, 1, 'the answer opens it for the desk');
select t.count_is($$select count(*) from (select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-staff-bad', 'x', '[{"id":"g-staff-9","direction":"out","from_address":"orders@test.invalid","to":["x"],"body":"x","sent_at":"2027-02-01T15:00:00Z"}]'::jsonb, 'not an address') as r) q where r->>'conversation_id' is null$$, 1, 'a staff-started thread needs a real customer address');
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'Help@test.invalid', 'thread-in', '  Picture day question ', '[{"id":"g-in-2","direction":"out","from_address":"help@test.invalid","to":["c@test.invalid"],"body":"Reply","sent_at":"2027-02-02T16:00:00Z"},{"id":"g-in-1","direction":"in","from_address":"C@test.invalid","from_name":"Contact A1","to":["Help@test.invalid"],"body":"When is it?","sent_at":"2027-02-02T15:00:00Z"}]'::jsonb)->>'added')::int$$, 2, 'the server stores a thread with its messages');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and mailbox = 'help@test.invalid' and subject = 'Picture day question' and customer_email = 'c@test.invalid' and organization_id = '20000000-0000-0000-0000-0000000000a1' and status = 'waiting_customer' and first_response_at = '2027-02-02 16:00+00' and first_message_at = '2027-02-02 15:00+00'$$, 1, 'the conversation knows its customer, league and times');
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-in', 'Picture day question', '[{"id":"g-in-1","direction":"in","from_address":"c@test.invalid","body":"When is it?","sent_at":"2027-02-02T15:00:00Z"},{"id":"g-in-3","direction":"in","from_address":"c@test.invalid","body":"Thanks","sent_at":"2027-02-03T15:00:00Z"}]'::jsonb)->>'added')::int$$, 1, 'reading a thread again adds only the new mail');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id in ('thread-in', 'thread-out')$$, 1, 'a thread is one conversation');

-- Planning mail and customer support. Still the server here.
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and kind = 'planning' and job_id in (select job_id from public.job_contacts where contact_id = '30000000-0000-0000-0000-0000000000a1')$$, 1, 'mail from a job contact is planning mail, tied to the job');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and kind = 'customer' and job_id is null$$, 1, 'mail from a parent is customer support');
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-plan-0', 'Dates', '[{"id":"g-plan-0","direction":"in","from_address":"stranger0@test.invalid","to":["planning@test.invalid"],"body":"Hi","sent_at":"2027-02-04T15:00:00Z"}]'::jsonb)->>'added')::int$$, 1, 'mail arrives before a planning address is set');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-plan-0' and kind = 'customer'$$, 1, 'with no planning address set, a stranger''s mail is customer support');
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'mail.from_planning', '"Planning@test.invalid"'::jsonb);
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-plan-1', 'Dates', '[{"id":"g-plan-1","direction":"in","from_address":"stranger1@test.invalid","to":["someone@test.invalid"],"cc":["PLANNING@other.invalid"],"body":"Hi","sent_at":"2027-02-04T15:00:00Z"}]'::jsonb)->>'added')::int$$, 1, 'mail arrives written to the planning address');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-plan-1' and kind = 'planning' and job_id is null and kind_set_by is null$$, 1, 'mail written to the planning address is planning mail');
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'mail.label_mailboxes', '[{"mailbox":"Planner@test.invalid","label":"Platform"}]'::jsonb);
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'planner@test.invalid', 'thread-label-1', 'Field map', '[{"id":"g-label-1","direction":"in","from_address":"stranger2@test.invalid","to":["planner@test.invalid"],"body":"Map attached","sent_at":"2027-02-05T15:00:00Z"}]'::jsonb)->>'added')::int$$, 1, 'a labeled thread from a person''s own mailbox is stored');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-label-1' and mailbox = 'planner@test.invalid' and kind = 'planning'$$, 1, 'mail read through a person''s label is planning mail');
select t.login('crew');
select t.fails($$select public.support_reclassify()$$, 'crew cannot sort the support desk again');
select t.login('support');
select t.fails($$select public.support_reclassify()$$, 'support cannot sort the support desk again');
select t.works($$update public.support_conversations set kind = 'customer', kind_set_by = '10000000-0000-0000-0000-000000000001' where gmail_thread_id = 'thread-in'$$, 'support moves a conversation to customer support');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and kind = 'customer' and kind_set_by = '10000000-0000-0000-0000-000000000004' and kind_set_at is not null$$, 1, 'the move is recorded as the person who made it');
select t.works($$update public.support_conversations set kind_set_by = null, kind_set_at = null where gmail_thread_id = 'thread-in'$$, 'an update that tries to clear who set the kind runs');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and kind_set_by = '10000000-0000-0000-0000-000000000004'$$, 1, 'who set the kind cannot be cleared by a person');
select t.fails($$update public.support_conversations set kind = 'other' where gmail_thread_id = 'thread-in'$$, 'a conversation is planning or customer, nothing else');
select t.login('owner');
select t.count_is($$select public.support_reclassify()$$, 1, 'an owner sorts the desk again: the older mail to the planning address moves');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-plan-0' and kind = 'planning'$$, 1, 'older mail written to the planning address is now planning mail');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and kind = 'customer'$$, 1, 'a kind set by hand is left alone');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.works($$select public.support_sync_mark('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', '2027-02-03 00:00+00')$$, 'the server records the sync point');
select t.works($$select public.support_sync_mark('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', null, 'Gmail GET failed (500)')$$, 'the server records a failed run');
select t.count_is($$select count(*) from public.support_sync_state where mailbox = 'help@test.invalid' and last_synced_at = '2027-02-03 00:00+00' and last_error is not null$$, 1, 'a failed run keeps the last good point');

-- Attachments: the server records what came with a message; people cannot,
-- and a note carries no files.
select t.count_is($$select count(*) from public.support_messages where gmail_message_id = 'g-in-1' and attachments is null$$, 1, 'mail starts with attachments not yet looked at');
select t.count_is($$select public.support_set_attachments('a0000000-0000-0000-0000-00000000000a', '[{"id":"g-in-1","attachments":[{"part":"1","name":"kid.jpg","type":"image/jpeg","size":500000,"inline":false}]},{"id":"g-in-3","attachments":[]}]'::jsonb)$$, 2, 'the server records what came with each message');
select t.count_is($$select count(*) from public.support_messages where gmail_message_id = 'g-in-1' and attachments->0->>'name' = 'kid.jpg'$$, 1, 'the file list is on the message');
select t.count_is($$select public.support_set_attachments('a0000000-0000-0000-0000-00000000000a', '[{"id":"g-in-1","attachments":[]}]'::jsonb)$$, 1, 'the list follows the mailbox when read again');
select t.count_is($$select public.support_set_attachments('b0000000-0000-0000-0000-00000000000b', '[{"id":"g-in-3","attachments":[{"part":"1","name":"x","type":"a/b","size":1}]}]'::jsonb)$$, 0, 'another company cannot change the list');
select t.login('owner');
select t.fails($$select public.support_set_attachments('a0000000-0000-0000-0000-00000000000a', '[]'::jsonb)$$, 'people cannot record attachments');
select t.fails($$insert into public.support_messages (company_id, conversation_id, direction, body_text, author_id, attachments) select 'a0000000-0000-0000-0000-00000000000a', id, 'note', 'x', auth.uid(), '[]'::jsonb from public.support_conversations where gmail_thread_id = 'thread-in'$$, 'a note carries no files');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- A website form: read again with the person as the writer, the stored
-- message and the conversation follow, and nothing counts as new mail.
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-form', 'Form', '[{"id":"g-form-1","direction":"in","from_address":"site@test.invalid","from_name":"Site","body":"Email: parent9@test.invalid","sent_at":"2027-02-04T15:00:00Z"}]'::jsonb);
select t.count_is($$select (public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-form', 'Form', '[{"id":"g-form-1","direction":"in","from_address":"Parent9@test.invalid","body":"Email: parent9@test.invalid","sent_at":"2027-02-04T15:00:00Z"}]'::jsonb)->>'added')::int$$, 0, 'a corrected writer is not new mail');
select t.count_is($$select count(*) from public.support_conversations c join public.support_messages m on m.conversation_id = c.id where c.gmail_thread_id = 'thread-form' and c.customer_email = 'parent9@test.invalid' and c.customer_name is null and m.from_address = 'parent9@test.invalid' and m.from_name is null$$, 1, 'the conversation follows the corrected writer');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id = 'thread-in' and customer_email = 'c@test.invalid'$$, 1, 'other conversations keep their customer');

-- Quiet senders: untouched conversations made only of automatic notices go.
select t.login('owner');
select t.fails($$select public.support_drop_quiet('a0000000-0000-0000-0000-00000000000a', array['no-reply@orders.invalid'])$$, 'people cannot clear the queue');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-q1', 'Order received', '[{"id":"g-q1","direction":"in","from_address":"no-reply@orders.invalid","body":"Receipt","sent_at":"2027-02-05T15:00:00Z"}]'::jsonb);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-q2', 'Order received', '[{"id":"g-q2","direction":"in","from_address":"no-reply@orders.invalid","body":"Receipt","sent_at":"2027-02-05T15:00:00Z"},{"id":"g-q3","direction":"in","from_address":"parent2@test.invalid","body":"Wrong pose","sent_at":"2027-02-05T16:00:00Z"}]'::jsonb);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-q3', 'Order received', '[{"id":"g-q4","direction":"in","from_address":"no-reply@orders.invalid","body":"Receipt","sent_at":"2027-02-05T15:00:00Z"}]'::jsonb);
update public.support_conversations set status = 'open' where gmail_thread_id = 'thread-q3';
select t.count_is($$select public.support_drop_quiet('a0000000-0000-0000-0000-00000000000a', array[' No-Reply@orders.invalid '])$$, 1, 'only the untouched notice is cleared');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id in ('thread-q1', 'thread-q2', 'thread-q3', 'thread-in', 'thread-a1')$$, 4, 'answered and worked conversations stay');
select t.count_is($$select public.support_drop_quiet('a0000000-0000-0000-0000-00000000000a', '{}'::text[])$$, 0, 'an empty list clears nothing');

-- Quiet rules: a sender is cleared only where the subject matches.
select t.login('owner');
select t.fails($$select public.support_drop_quiet_rules('a0000000-0000-0000-0000-00000000000a', '[]'::jsonb)$$, 'people cannot clear the queue by rule');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-r1', 'Lab Invoice 123', '[{"id":"g-r1","direction":"in","from_address":"rep@lab.invalid","body":"Invoice","sent_at":"2027-02-06T15:00:00Z"}]'::jsonb);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-r2', 'Question about your order', '[{"id":"g-r2","direction":"in","from_address":"rep@lab.invalid","body":"Call me","sent_at":"2027-02-06T15:00:00Z"}]'::jsonb);
select public.support_ingest('a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-r3', 'Re: Lab Invoice 124', '[{"id":"g-r3","direction":"in","from_address":"parent3@test.invalid","body":"What is this","sent_at":"2027-02-06T15:00:00Z"}]'::jsonb);
select t.count_is($$select public.support_drop_quiet_rules('a0000000-0000-0000-0000-00000000000a', '[{"from":" Rep@lab.invalid ","subject":"lab invoice"},{"from":"rep@lab.invalid"}]'::jsonb)$$, 1, 'only the matching untouched invoice is cleared');
select t.count_is($$select count(*) from public.support_conversations where gmail_thread_id in ('thread-r1', 'thread-r2', 'thread-r3')$$, 2, 'other mail from that sender and other senders stay');

-- ---------------------------------------------------------------------------
-- Lab invoices: the server stores them, the office reads and matches them.
-- ---------------------------------------------------------------------------
select t.login('office');
-- Order ledger: people read, only the server writes; totals leave internal orders out.
select t.login('office');
select t.fails($$insert into public.captura_orders (company_id, order_id, ordered_at, order_date) values ('a0000000-0000-0000-0000-00000000000a', 1, now(), current_date)$$, 'people cannot add an order by hand');
select t.fails($$update public.captura_orders set total = 0$$, 'people cannot change an order');
select t.fails($$delete from public.captura_orders$$, 'people cannot delete an order');
select t.count_is($$select orders from public.order_gallery_totals(null, null, 123)$$, 1, 'gallery totals leave internal orders out');
select t.count_is($$select internal_orders from public.order_gallery_totals() where gallery_id = 123$$, 1, 'and count them apart');
select t.count_is($$select count(*) from public.order_gallery_totals() where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 1, 'a gallery takes its job from the job links');
select t.count_is($$select count(*) from public.order_gallery_totals() where gallery_id = 456$$, 0, 'another company''s galleries stay out of the totals');
select t.count_is($$select sum(orders) from public.order_daily_totals('2027-03-01', '2027-03-31')$$, 1, 'daily totals leave internal orders out');
select t.works($$select public.link_gallery_to_job(777, '40000000-0000-0000-0000-0000000000a2')$$, 'office links a gallery to a job');
select t.count_is($$select count(*) from public.job_links where captura_gallery_id = 777 and job_id = '40000000-0000-0000-0000-0000000000a2'$$, 1, 'the job now holds the gallery');
select t.works($$select public.unlink_gallery_job('40000000-0000-0000-0000-0000000000a2')$$, 'office takes one job off its gallery');
select t.count_is($$select count(*) from public.job_links where captura_gallery_id = 777$$, 0, 'that job no longer holds the gallery');
select t.works($$select public.link_gallery_to_job(777, '40000000-0000-0000-0000-0000000000a2')$$, 'office links it again');
select t.works($$select public.link_gallery_to_job(123, '40000000-0000-0000-0000-0000000000a2')$$, 'a second job can share a gallery');
select t.count_is($$select count(*) from public.job_links where captura_gallery_id = 123$$, 2, 'linking a second job leaves the first in place');
select t.works($$select public.link_gallery_to_job(777, '40000000-0000-0000-0000-0000000000a2')$$, 'office moves the job back');
select t.works($$select public.link_gallery_to_job(777, null)$$, 'office clears a gallery link');
select t.count_is($$select count(*) from public.job_links where captura_gallery_id = 777$$, 0, 'no job holds the gallery after clearing');
-- Two photo days kept as two jobs can share one gallery: still one line, and
-- it names the job with the earlier photo day.
insert into public.job_links (job_id, company_id, captura_gallery_id) values ('40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 123)
  on conflict (job_id) do update set captura_gallery_id = 123;
select t.count_is($$select count(*) from public.order_gallery_totals() where gallery_id = 123$$, 1, 'a gallery shared by two jobs is one line');
select t.count_is($$select count(*) from public.order_gallery_totals() where gallery_id = 123 and job_id = '40000000-0000-0000-0000-0000000000a1'$$, 1, 'and it names the job with the earlier photo day');
update public.job_links set captura_gallery_id = null where job_id = '40000000-0000-0000-0000-0000000000a2';
select t.login('support');
select t.fails($$select public.link_gallery_to_job(777, null)$$, 'support cannot link galleries');
select t.fails($$select public.unlink_gallery_job('40000000-0000-0000-0000-0000000000a1')$$, 'support cannot unlink a job');
select t.count_is($$select count(*) from public.order_gallery_totals()$$, 0, 'support sees no order totals');
select t.login('anon');
select t.fails($$select * from public.order_gallery_totals()$$, 'anon cannot read order totals');
select t.login('owner');
select t.fails($$select public.stamp_captura_galleries('a0000000-0000-0000-0000-00000000000a', array[123]::bigint[])$$, 'only the server stamps gallery dates');
select t.login('office');
select t.fails($$insert into public.lab_invoices (company_id, lab, invoice_number, invoice_date) values ('a0000000-0000-0000-0000-00000000000a', 'Lab', '9', '2027-04-10')$$, 'people cannot write an invoice by hand');
select t.fails($$update public.lab_invoices set total = 0$$, 'people cannot change an invoice');
select t.fails($$update public.lab_invoice_orders set order_net_pay = 1000$$, 'people cannot change what an order earned');
select t.fails($$delete from public.lab_invoices$$, 'people cannot delete an invoice');
select t.fails($$select public.lab_invoice_store('a0000000-0000-0000-0000-00000000000a', '{"lab":"Lab","invoice_number":"9","invoice_date":"2027-04-10"}'::jsonb)$$, 'people cannot store an invoice');
select t.fails($$select public.lab_invoices_link('a0000000-0000-0000-0000-00000000000a')$$, 'people cannot run the job matching');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select public.lab_invoice_store('a0000000-0000-0000-0000-00000000000a', '{"lab":"Lab","invoice_number":"1002","invoice_date":"2027-04-11","subtotal":"14.54","tax":"0.85","total":"15.39","mailbox":"Help@test.invalid","gmail_message_id":"g-inv-2","orders":[{"captura_order_number":"70000003","reference":"2027 League A1","customer_name":"Sam Sample","products":1.64,"shipping":5.5,"tax":0.42,"total":7.56,"items":[{"description":"Package","org_qty":2,"each_qty":1,"unit_price":0.82,"extended":1.64,"taxed":true},{"description":"Shipping","extended":5.5,"shipping":true}]},{"captura_order_number":"70000001","reference":"2027 League A1","products":1.9,"shipping":5.5,"tax":0.43,"total":7.83,"items":[{"description":"Remake","extended":1.9},{"description":"Shipping","extended":5.5,"shipping":true}]}]}'::jsonb)::int$$, 1, 'the server stores an invoice with two orders');
select t.count_is($$select public.lab_invoice_store('a0000000-0000-0000-0000-00000000000a', '{"lab":"Lab","invoice_number":"1002","invoice_date":"2027-04-11","total":"99"}'::jsonb)::int$$, 0, 'the same invoice number is not stored twice');
select t.count_is($$select count(*) from public.lab_invoices i where invoice_number = '1002' and total = 15.39 and mailbox = 'help@test.invalid' and (select count(*) from public.lab_invoice_orders o where o.invoice_id = i.id) = 2$$, 1, 'an invoice keeps each of its orders');
select t.count_is($$select count(*) from public.lab_invoice_items it join public.lab_invoice_orders o on o.id = it.order_id where o.captura_order_number = '70000003'$$, 2, 'each item line belongs to its order');
-- Captura answered for both orders of the first invoice's PO and the new one.
update public.lab_invoice_orders set captura_found = true, captura_checked_at = now(), order_total = 30, order_fees = 3.29, order_net_pay = 26.71 where captura_order_number = '70000001' and company_id = 'a0000000-0000-0000-0000-00000000000a';
update public.lab_invoice_orders set captura_found = true, captura_checked_at = now(), order_total = 20, order_fees = 2.19, order_net_pay = 17.81, captura_gallery_id = 555001 where captura_order_number = '70000003';
update public.job_links set captura_gallery_id = 555001 where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.count_is($$select public.lab_invoices_link('a0000000-0000-0000-0000-00000000000a')$$, 3, 'every order of the lab job name gains the job');
select t.count_is($$select count(*) from public.lab_invoice_orders where company_id = 'a0000000-0000-0000-0000-00000000000a' and job_id = '40000000-0000-0000-0000-0000000000a1' and captura_gallery_id = 555001$$, 3, 'the gallery and the job are shared across a lab job name');
select t.count_is($$select count(*) from public.lab_invoice_orders where company_id = 'b0000000-0000-0000-0000-00000000000b' and job_id is not null$$, 0, 'another company''s orders are left alone');

select t.login('support');
select t.fails($$select public.lab_assign_reference('2027 League A1', null)$$, 'support cannot match invoices to a job');
select t.count_is($$select count(*) from public.lab_cost_summary()$$, 0, 'support sees no lab costs');
select t.count_is($$select count(*) from public.lab_gallery_totals()$$, 0, 'support sees no lab costs by gallery');
select t.login('office');
-- A PO the lab charged for twice counts its earnings once and both charges.
select t.count_is($$select count(*) from public.lab_cost_summary() where reference = '2027 League A1' and year = 2027 and invoices = 2 and orders = 3 and total = 23.87 and priced = 3 and order_total = 50 and fees = 5.48 and net_pay = 44.52 and priced_lab_total = 23.87 and job_name is not null$$, 1, 'the office sees lab costs and earnings added up by job and year');
select t.count_is($$select sum(lab_orders) from public.lab_gallery_totals()$$, 3, 'the office sees every lab order counted under a gallery');
select t.count_is($$select (sum(lab_total) * 100)::bigint from public.lab_gallery_totals()$$, 2387, 'and what the lab charged adds up across galleries');
select t.fails($$select public.lab_assign_reference('2027 League A1', '40000000-0000-0000-0000-0000000000b1')$$, 'invoices cannot be matched to another company''s job');
select t.count_is($$select public.lab_assign_reference('2027 League A1', null)$$, 3, 'the office clears a match');
select t.count_is($$select public.lab_assign_reference('2027 League A1', '40000000-0000-0000-0000-0000000000a1')$$, 3, 'the office matches a lab job name to a job');
select t.login('owner_b');
select t.count_is($$select public.lab_assign_reference('2027 League A1', null)$$, 0, 'another company''s match touches nothing');
select t.count_is($$select count(*) from public.lab_cost_summary()$$, 1, 'another company sees only its own lab costs');
select t.count_is($$select coalesce(sum(lab_orders), 0) - (select count(*) from public.lab_invoice_orders) from public.lab_gallery_totals()$$, 0, 'and only its own lab orders by gallery');
select t.login('anon');
select t.fails($$select * from public.lab_gallery_totals()$$, 'anon cannot read lab costs by gallery');

-- Knowledge base.
select t.login('support');
select t.count_is($$select count(*) from public.kb_search('when does my order arrive')$$, 1, 'support finds an article by its words');
select t.count_is($$with u as (update public.kb_articles set body = 'changed' returning 1) select count(*) from u$$, 0, 'support cannot edit an article');
select t.fails($$insert into public.kb_articles (company_id, title, body) values ('a0000000-0000-0000-0000-00000000000a', 'x', 'y')$$, 'support cannot add an article');
select t.login('office');
select t.works($$update public.kb_articles set body = 'Orders ship from the lab within ten business days.', version = 40, created_by = '10000000-0000-0000-0000-000000000004' where id = 'f0000000-0000-0000-0000-0000000000a1'$$, 'office edits an article');
select t.count_is($$select count(*) from public.kb_articles where id = 'f0000000-0000-0000-0000-0000000000a1' and version = 2 and created_by is null and updated_by = '10000000-0000-0000-0000-000000000003'$$, 1, 'an edit counts the next version and records who');
select t.count_is($$select count(*) from public.kb_article_versions where article_id = 'f0000000-0000-0000-0000-0000000000a1'$$, 2, 'the earlier wording is kept as a version');
select t.works($$update public.kb_articles set position = 5 where id = 'f0000000-0000-0000-0000-0000000000a1'$$, 'office reorders an article');
select t.count_is($$select count(*) from public.kb_article_versions where article_id = 'f0000000-0000-0000-0000-0000000000a1'$$, 2, 'reordering is not a new version');
select t.works($$insert into public.kb_articles (company_id, shelf, title, body, created_by) values ('a0000000-0000-0000-0000-00000000000a', 'handbook', 'Loading the van', 'Check the list.', '10000000-0000-0000-0000-000000000001')$$, 'office adds an article');
select t.count_is($$select count(*) from public.kb_articles where title = 'Loading the van' and created_by = '10000000-0000-0000-0000-000000000003'$$, 1, 'a new article is in the writer''s own name');
select t.fails($$insert into public.kb_articles (company_id, title, body) values ('b0000000-0000-0000-0000-00000000000b', 'x', 'y')$$, 'office cannot add an article to another company');
select t.works($$update public.kb_articles set company_id = 'b0000000-0000-0000-0000-00000000000b' where id = 'f0000000-0000-0000-0000-0000000000a1'$$, 'moving an article is ignored');
select t.count_is($$select count(*) from public.kb_articles where id = 'f0000000-0000-0000-0000-0000000000a1' and company_id = 'a0000000-0000-0000-0000-00000000000a'$$, 1, 'the article stays in its company');
select t.fails($$delete from public.kb_articles where id = 'f0000000-0000-0000-0000-0000000000a1'$$, 'an article is retired, not deleted');
select t.fails($$insert into public.kb_article_versions (company_id, article_id, version, shelf, title, body, status) values ('a0000000-0000-0000-0000-00000000000a', 'f0000000-0000-0000-0000-0000000000a1', 9, 'answers', 'x', 'y', 'published')$$, 'versions cannot be written by hand');
select t.fails($$update public.kb_article_versions set body = 'rewritten'$$, 'versions cannot be rewritten');
select t.works($$update public.kb_articles set status = 'retired' where id = 'f0000000-0000-0000-0000-0000000000a1'$$, 'office retires an article');
select t.count_is($$select count(*) from public.kb_search('when does my order arrive')$$, 0, 'a retired article is not found');
select t.login('coord');
select t.count_is($$select count(*) from public.kb_search('order')$$, 0, 'a coordinator finds nothing in the knowledge base');
select t.login('owner_b');
select t.count_is($$select count(*) from public.kb_search('shipping')$$, 1, 'another company finds only its own articles');

-- Staffing.
select t.login('crew');
select t.count_is($$select count(*) from public.crew_shift_board()$$, 2, 'crew see only the open shifts for their position and Level');
select t.count_is($$with u as (update public.shifts set status = 'filled', crew_member_id = (select id from public.crew_members limit 1) returning 1) select count(*) from u$$, 0, 'crew cannot fill a shift by hand');
select t.fails($$insert into public.shift_responses (shift_id, crew_member_id, company_id, response) values ('90000000-0000-0000-0000-0000000000a2', (select id from public.crew_members limit 1), 'a0000000-0000-0000-0000-00000000000a', 'accepted')$$, 'crew cannot write an answer by hand');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000a1', true) r where r = 'no_longer_open'$$, 1, 'crew cannot take a shift before their Level''s wave');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000a2', true) r where r = 'accepted'$$, 1, 'crew accept an open shift');
select t.count_is($$select count(*) from public.shifts where status = 'filled' and filled_by = 'crew' and filled_at is not null$$, 1, 'the accepted shift is theirs and stamped');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000a5', false) r where r = 'declined'$$, 1, 'crew decline a shift');
select t.count_is($$select count(*) from public.crew_shift_board() where kind = 'mine'$$, 1, 'their shift is on their board');
select t.count_is($$select count(*) from public.crew_shift_board() where kind = 'offered'$$, 0, 'a declined shift leaves their board');
select t.count_is($$select count(*) from public.shift_responses$$, 2, 'crew read their own answers');
select t.count_is($$select count(*) from public.pay_rates$$, 1, 'crew read their own pay rate');
select t.login('crew');
select t.fails($$select public.respond_to_shift('90000000-0000-0000-0000-0000000000b1', true)$$, 'crew cannot answer another company''s shift');
select t.login('office');
select t.works($$update public.shifts set open_level = 2 where id = '90000000-0000-0000-0000-0000000000a1'$$, 'office opens the next wave');
select t.login('crew');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000a1', true) r where r = 'no_longer_open'$$, 1, 'one shift per person per photo day');
-- A second place on the same date (one league, several gyms): a shift there
-- that overlaps the one they hold is refused, one after it ends is not.
reset role;
insert into public.photo_days (id, company_id, job_id, date) values
  ('41000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '2027-04-17');
insert into public.shifts (id, company_id, job_id, photo_day_id, position, status, start_time, end_time) values
  ('90000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '41000000-0000-0000-0000-0000000000c1', 'photographer', 'open', '12:00', '16:00'),
  ('90000000-0000-0000-0000-0000000000c2', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '41000000-0000-0000-0000-0000000000c1', 'photographer', 'open', '08:00', null);
select t.login('crew');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000c1', true) r where r = 'conflict'$$, 1, 'crew cannot take a shift that overlaps one they hold at another place that day');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000c2', true) r where r = 'conflict'$$, 1, 'a shift with no end time counts as the whole day');
reset role;
select t.count_is($$select count(*) from public.shifts where photo_day_id = '41000000-0000-0000-0000-0000000000c1' and status = 'open'$$, 2, 'the refused shifts stay open');
update public.shifts set start_time = '13:00', end_time = '16:00' where id = '90000000-0000-0000-0000-0000000000c1';
select t.login('crew');
select t.count_is($$select count(*) from public.respond_to_shift('90000000-0000-0000-0000-0000000000c1', true) r where r = 'accepted'$$, 1, 'a shift that starts when theirs ends can be taken');
reset role;
delete from public.photo_days where id = '41000000-0000-0000-0000-0000000000c1';
select t.login('crew');
select t.login('support');
select t.count_is($$with u as (update public.shifts set open_level = null returning 1) select count(*) from u$$, 0, 'support cannot change shifts');
select t.fails($$select public.respond_to_shift('90000000-0000-0000-0000-0000000000a3', true)$$, 'support cannot answer a shift');
select t.login('office');
select t.works($$update public.shifts set status = 'filled', filled_by = 'office', crew_member_id = (select id from public.crew_members where full_name = 'Crew A two') where id = '90000000-0000-0000-0000-0000000000a3'$$, 'office assigns crew directly');
select t.fails($$update public.shifts set status = 'filled', filled_by = 'office', crew_member_id = '91000000-0000-0000-0000-0000000000b1' where id = '90000000-0000-0000-0000-0000000000a4'$$, 'office cannot assign another company''s crew');
select t.fails($$update public.shifts set status = 'filled' where id = '90000000-0000-0000-0000-0000000000a4'$$, 'a filled shift needs a person');
select t.fails($$insert into public.pay_rates (company_id, crew_member_id, position, amount) select company_id, id, 'office', 20 from public.crew_members limit 1$$, 'office cannot set pay rates');
select t.login('office');
reset role;
insert into public.action_types (company_id, key, description, kind, autonomy_level)
  values ('a0000000-0000-0000-0000-00000000000a', 'crew.notify', 'Crew notice', 'propose', 1);
select t.login('office');
select t.works($$insert into public.agent_actions (company_id, action_type_key, actor_kind, actor_id, status, draft) values ('a0000000-0000-0000-0000-00000000000a', 'crew.notify', 'person', '10000000-0000-0000-0000-000000000003', 'proposed', '{"to": ["crew@test.invalid"], "subject": "You''re on", "body": "Booked."}')$$, 'office queues a crew notice for approval');
reset role;
delete from public.agent_actions where action_type_key = 'crew.notify';
delete from public.action_types where key = 'crew.notify';
select t.login('admin');
select t.works($$insert into public.pay_rates (company_id, crew_member_id, position, amount, unit) select company_id, id, 'office', 20, 'hour' from public.crew_members where full_name = 'Crew A two'$$, 'admin sets a pay rate');
select t.count_is($$select count(*) from public.activity_log where table_name = 'pay_rates'$$, 0, 'pay never reaches the activity log');
reset role;
select set_config('app.date_change', '1', true);
update public.photo_days set status = 'postponed' where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.login('crew');
select t.count_is($$select count(*) from public.crew_shift_board()$$, 0, 'a postponed day leaves the crew board');
reset role;
update public.photo_days set status = 'scheduled' where job_id = '40000000-0000-0000-0000-0000000000a1';
select set_config('app.date_change', '', true);
-- Pay lines.
reset role;
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'pay.mileage_cents_per_mile', '50')
  on conflict (company_id, key) do update set value = excluded.value;
select t.login('office');
select t.fails($$select public.create_pay_lines('2027-01-01', '2027-12-31')$$, 'office cannot add pay');
select t.login('admin');
select t.count_is($$select public.create_pay_lines('2027-01-01', '2027-12-31')$$, 2, 'admin adds a pay line for each filled shift');
select t.count_is($$select public.create_pay_lines('2027-01-01', '2027-12-31')$$, 0, 'and never twice');
select t.count_is($$select count(*) from public.pay_lines where base = 100 and unit = 'shift' and created_by = '10000000-0000-0000-0000-000000000002'$$, 2, 'each line is priced from the person''s rate');
select t.works($$update public.pay_lines set miles = 31, mileage = 999 where position = 'photographer'$$, 'admin enters miles');
select t.count_is($$select count(*) from public.pay_lines where position = 'photographer' and mileage = 15.50 and total = 115.50$$, 1, 'mileage comes from the company rate');
select t.works($$update public.pay_lines set status = 'paid' where position = 'photographer'$$, 'admin marks a line paid');
select t.count_is($$select count(*) from public.pay_lines where status = 'paid' and approved_by is not null and paid_at is not null$$, 1, 'payment is stamped');
select t.count_is($$with u as (update public.pay_lines set adjustment = 5 where status = 'paid' returning 1) select count(*) from u$$, 0, 'a paid line cannot change');
select t.count_is($$with u as (delete from public.pay_lines where status = 'paid' returning 1) select count(*) from u$$, 0, 'a paid line cannot be removed');
select t.fails($$update public.pay_lines set mileage_amount = 22.78, miles = 0 where status = 'pending'$$, 'a flat mileage amount needs a reason');
select t.fails($$update public.pay_lines set rate = 80 where status = 'pending'$$, 'a rate off the standard needs a reason');
select t.works($$update public.pay_lines set mileage_amount = 22.78, miles = 0, note = 'Parking' where status = 'pending'$$, 'admin enters a flat mileage amount with a reason');
select t.count_is($$select count(*) from public.pay_lines where status = 'pending' and mileage = 22.78 and total = 122.78$$, 1, 'a flat amount is paid instead of miles');
select t.works($$update public.pay_lines set mileage = 999 where status = 'pending'$$, 'mileage itself cannot be typed over');
select t.count_is($$select count(*) from public.pay_lines where status = 'pending' and mileage = 22.78$$, 1, 'mileage stays as figured');
select t.works($$update public.pay_lines set mileage_amount = null, miles = 10 where status = 'pending'$$, 'admin goes back to miles');
select t.count_is($$select count(*) from public.pay_lines where status = 'pending' and mileage = 5.00$$, 1, 'mileage is miles at the company rate again');
select t.works($$insert into public.pay_lines (company_id, crew_member_id, work_date, description, position, rate, standard_rate, unit, hours, base, mileage_amount, note) select company_id, id, '2027-02-01', 'Booth event', 'Photo Booth Attendant', 35, 35, 'hour', 3.5, 122.50, 100, 'Booth mileage' from public.crew_members where full_name = 'Crew A two'$$, 'admin adds a pay line by hand');
select t.count_is($$select count(*) from public.pay_lines where shift_id is null and total = 222.50 and company_id = 'a0000000-0000-0000-0000-00000000000a'$$, 1, 'a hand-added line counts toward pay');
select t.works($$delete from public.pay_lines where shift_id is null$$, 'and can be removed while pending');
select t.count_is($$select count(*) from public.pay_line_changes where what = 'mileage amount' and new_value = '22.78' and reason = 'Parking' and changed_by is not null$$, 1, 'each change is in the history with its reason and who made it');
select t.count_is($$select count(*) from public.pay_line_changes where what in ('added by hand', 'removed', 'added from shift')$$, 4, 'lines added and removed are in the history');
select t.count_is($$select count(*) from public.pay_line_changes where what = 'status' and new_value = 'paid'$$, 1, 'payment is in the history');
select t.fails($$update public.pay_line_changes set reason = 'x'$$, 'nobody edits the history');
select t.fails($$delete from public.pay_line_changes$$, 'nobody removes the history');
select t.login('office');
select t.count_is($$select count(*) from public.pay_lines$$, 0, 'office sees no pay');
select t.count_is($$select count(*) from public.pay_line_changes$$, 0, 'office sees no pay history');
select t.login('crew');
select t.count_is($$select count(*) from public.pay_lines$$, 1, 'crew see their own pay');
select t.count_is($$with u as (update public.pay_lines set adjustment = 500 returning 1) select count(*) from u$$, 0, 'crew cannot change their pay');
select t.login('owner_b');
select t.count_is($$select count(*) from public.pay_lines$$, 0, 'another company sees no pay');
select t.count_is($$select count(*) from public.pay_line_changes$$, 0, 'another company sees no pay history');
select t.login('coord');
select t.count_is($$select count(*) from public.crew_shift_board()$$, 0, 'a coordinator has no shift board');
select t.fails($$select public.respond_to_shift('90000000-0000-0000-0000-0000000000a4', true)$$, 'a coordinator cannot answer a shift');

-- Gear and the field view.
select t.login('support');
select t.fails($$insert into public.kit_checkouts (company_id, job_id, photo_day_id, kit_id) select company_id, job_id, id, '92000000-0000-0000-0000-0000000000a2' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a2'$$, 'support cannot send a kit out');
select t.login('office');
select t.works($$insert into public.kit_checkouts (company_id, job_id, photo_day_id, kit_id) select company_id, job_id, id, '92000000-0000-0000-0000-0000000000a1' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a2'$$, 'office plans a kit for another date');
select t.fails($$insert into public.kit_checkouts (company_id, job_id, photo_day_id, kit_id) select company_id, job_id, id, '92000000-0000-0000-0000-0000000000b1' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 'office cannot send another company''s kit');
reset role;
insert into public.photo_days (id, company_id, job_id, date) values ('93000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '2027-04-17');
select t.login('office');
select t.fails($$insert into public.kit_checkouts (company_id, job_id, photo_day_id, kit_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '93000000-0000-0000-0000-0000000000a1', '92000000-0000-0000-0000-0000000000a1')$$, 'a kit cannot go to two photo days on one date');
reset role;
delete from public.photo_days where id = '93000000-0000-0000-0000-0000000000a1';
select t.login('office');
select t.works($$update public.kit_checkouts set status = 'out' where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 'office sends a kit out');
select t.count_is($$select count(*) from public.kit_checkouts where status = 'out' and out_by = '10000000-0000-0000-0000-000000000003' and out_at is not null$$, 1, 'who took it out is recorded');
select t.works($$update public.kit_checkouts set status = 'back', missing = '{Tent}', issues = 'Flash cracked' where job_id = '40000000-0000-0000-0000-0000000000a1'$$, 'office checks a kit back in');
select t.count_is($$select count(*) from public.kits where code = 'A' and status = 'needs_service'$$, 1, 'a kit back short or broken needs service');
select t.count_is($$with d as (delete from public.kit_checkouts where status = 'back' returning 1) select count(*) from d$$, 0, 'a checkout that went out stays on record');
select t.count_is($$with d as (delete from public.kits where code = 'B' returning 1) select count(*) from d$$, 0, 'office cannot delete a kit');
select t.login('crew');
select t.count_is($$select count(*) from public.kits$$, 0, 'crew read no gear tables');
reset role;
create temporary table fv_days on commit drop as select id, job_id from public.photo_days where company_id = 'a0000000-0000-0000-0000-00000000000a';
grant select on fv_days to authenticated;
select t.login('crew');
select t.count_is($$select count(*) from fv_days where job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(id) is not null$$, 1, 'crew open the field view for the day they work');
select t.count_is($$select count(*) from fv_days where job_id = '40000000-0000-0000-0000-0000000000a2' and public.field_view(id) is not null$$, 0, 'crew cannot open a day they do not work');
select t.count_is($$select count(*) from fv_days d, jsonb_array_elements(public.field_view(d.id) -> 'crew') c where d.job_id = '40000000-0000-0000-0000-0000000000a1' and c ->> 'phone' is not null$$, 0, 'crew do not see each other''s phone numbers');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and jsonb_array_length(public.field_view(d.id) -> 'kits') = 1 and jsonb_array_length(public.field_view(d.id) -> 'contacts') = 1$$, 1, 'the field view carries the kits and the league contact');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and (public.field_view(d.id) -> 'planning') ? 'arrival_notes' and (public.field_view(d.id) -> 'planning') ? 'contact_phone'$$, 1, 'the field view carries the planning answers for the crew');
-- Posing samples on the day page, and who keeps the galleries.
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(d.id) -> 'posing' = 'null'::jsonb$$, 1, 'a job with no sport shows no posing samples');
reset role;
update public.jobs set sports = '{Lacrosse, soccer }' where id = '40000000-0000-0000-0000-0000000000a1';
select t.login('crew');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(d.id) #>> '{posing,gallery}' = 'Soccer' and public.field_view(d.id) #>> '{posing,samples,0,title}' = 'Individual' and jsonb_array_length(public.field_view(d.id) #> '{posing,samples}') = 2$$, 1, 'crew see the gallery for the job''s sport, in order');
select t.count_is($$select count(*) from public.posing_galleries$$, 0, 'crew read no gallery tables');
select t.count_is($$select count(*) from public.posing_samples$$, 0, 'crew read no samples directly');
select t.fails($$insert into public.posing_galleries (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', 'Crew gallery')$$, 'crew cannot add a gallery');
select t.login('support');
select t.fails($$insert into public.posing_samples (company_id, gallery_id, title) values ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000a1', 'x')$$, 'support cannot add a sample');
select t.count_is($$with u as (update public.posing_samples set title = 'x' returning 1) select count(*) from u$$, 0, 'support cannot edit a sample');
select t.count_is($$with d as (delete from public.posing_galleries returning 1) select count(*) from d$$, 0, 'support cannot delete a gallery');
select t.count_is($$select count(*) from public.jobs where public.job_posing_default(id) = '94000000-0000-0000-0000-0000000000a1'$$, 1, 'staff can ask which gallery a job''s sport gives');
select t.login('coord');
select t.count_is($$select count(*) from public.jobs where public.job_posing_default(id) is not null$$, 0, 'a coordinator cannot ask');
select t.fails($$insert into public.posing_galleries (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', 'Coord gallery')$$, 'a coordinator cannot add a gallery');
select t.login('office');
select t.works($$update public.jobs set posing_gallery_id = '94000000-0000-0000-0000-0000000000a2' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'office picks another gallery for a job');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(d.id) #>> '{posing,gallery}' = 'Hockey'$$, 1, 'the office''s pick wins over the sport');
select t.fails($$update public.jobs set posing_gallery_id = '94000000-0000-0000-0000-0000000000b1' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'a job cannot use another company''s gallery');
select t.works($$update public.posing_galleries set active = false where id = '94000000-0000-0000-0000-0000000000a2'$$, 'office switches a gallery off');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(d.id) #>> '{posing,gallery}' = 'Soccer'$$, 1, 'a gallery switched off falls back to the sport');
select t.works($$update public.jobs set posing_off = true where id = '40000000-0000-0000-0000-0000000000a1'$$, 'office turns posing samples off for a job');
select t.count_is($$select count(*) from fv_days d where d.job_id = '40000000-0000-0000-0000-0000000000a1' and public.field_view(d.id) -> 'posing' = 'null'::jsonb$$, 1, 'a job with samples off shows none');
select t.works($$insert into public.posing_samples (company_id, gallery_id, position, title, storage_path, mime_type, size_bytes) values ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000a1', 3, 'Photo', 'a0000000-0000-0000-0000-00000000000a/94000000-0000-0000-0000-0000000000a1/x.jpg', 'image/jpeg', 1000)$$, 'office adds a sample with a picture');
select t.fails($$update public.posing_samples set storage_path = 'b0000000-0000-0000-0000-00000000000b/94000000-0000-0000-0000-0000000000b1/x.jpg' where title = 'Photo'$$, 'a sample cannot point at another gallery''s folder');
select t.fails($$insert into public.posing_samples (company_id, gallery_id, title) values ('a0000000-0000-0000-0000-00000000000a', '94000000-0000-0000-0000-0000000000b1', 'x')$$, 'a sample cannot join another company''s gallery');
select t.fails($$insert into public.posing_galleries (company_id, name) values ('b0000000-0000-0000-0000-00000000000b', 'Sneaky')$$, 'office cannot add a gallery to another company');
select t.fails($$insert into public.posing_galleries (company_id, name) values ('a0000000-0000-0000-0000-00000000000a', ' soccer')$$, 'two galleries cannot share a name');
select t.count_is($$with d as (delete from public.posing_samples where title = 'Photo' returning 1) select count(*) from d$$, 1, 'office removes a sample');
select t.count_is($$with d as (delete from public.posing_galleries where id = '94000000-0000-0000-0000-0000000000a2' returning 1) select count(*) from d$$, 1, 'office removes a gallery');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and posing_gallery_id is null$$, 1, 'and the job that picked it lets go');
reset role;
update public.jobs set sports = '{}', posing_off = false where id = '40000000-0000-0000-0000-0000000000a1';
select t.login('office');
select t.count_is($$select count(*) from fv_days where public.field_view(id) is null$$, 0, 'staff open any day''s field view');
select t.login('coord');
select t.count_is($$select count(*) from fv_days where public.field_view(id) is not null$$, 0, 'a coordinator has no field view');
select t.login('owner_b');
select t.count_is($$select count(*) from fv_days where public.field_view(id) is not null$$, 0, 'another company has no field view of these days');

-- ---------------------------------------------------------------------------
-- The public photo day page and the help center.
-- ---------------------------------------------------------------------------
reset role;
update public.kb_articles set status = 'published' where id = 'f0000000-0000-0000-0000-0000000000a1';
select t.login('anon');
select t.fails($$select count(*) from public.day_pages$$, 'anon cannot read the page table');
select t.count_is($$select count(*) where public.public_day_page('job-a1-x7k2p') ->> 'what_to_wear' = 'Full uniform'$$, 1, 'anyone with the link opens a published page');
select t.count_is($$select count(*) where public.public_day_page('job-a2-q9m4z') is null$$, 1, 'an unpublished page shows nothing');
select t.count_is($$select count(*) where public.public_day_page('nope-nope') is null$$, 1, 'an unknown link shows nothing');
select t.count_is($$select count(*) from jsonb_array_elements(public.public_day_page('job-a1-x7k2p') -> 'days') d where d -> 'teams' = 'null'::jsonb$$, 1, 'team times stay hidden until the schedule is submitted');
select t.count_is($$select count(*) where public.public_day_page('job-a1-x7k2p')::text ~* '(coach|contact|email|phone|notes|roster)'$$, 0, 'the page carries no coaches, contacts, notes or rosters');
select t.count_is($$select count(*) from public.public_help_articles('test-a')$$, 1, 'the help center lists answers marked for it');
select t.count_is($$select count(*) from public.public_help_articles('test-a', 'arrive order')$$, 1, 'the help center search finds the answer');
select t.count_is($$select count(*) from public.public_help_articles('test-a', 'zebra')$$, 0, 'a search with no match finds nothing');
select t.count_is($$select count(*) from public.public_help_articles('nobody')$$, 0, 'an unknown company has no help center');
select t.count_is($$select count(*) where public.public_company('test-a') ->> 'name' = 'Test Company A'$$, 1, 'the help center header has the company name');
reset role;
update public.schedules set status = 'submitted' where id = '80000000-0000-0000-0000-0000000000a1';
update public.kb_articles set on_help_center = false where id = 'f0000000-0000-0000-0000-0000000000a1';
select t.login('anon');
select t.count_is($$select count(*) from jsonb_array_elements(public.public_day_page('job-a1-x7k2p') -> 'days') d, jsonb_array_elements(d -> 'teams') tm where tm ->> 'team' = 'Tigers' and tm ->> 'time' = '09:00:00'$$, 1, 'a submitted schedule shows team names and times');
select t.count_is($$select count(*) from public.public_help_articles('test-a')$$, 0, 'an answer taken off the help center disappears');
select t.login('support');
select t.fails($$insert into public.day_pages (job_id, company_id, slug) values ('40000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'job-a2-other')$$, 'support cannot make a public page');
select t.count_is($$with u as (update public.day_pages set published = true returning 1) select count(*) from u$$, 0, 'support cannot publish a page');
select t.login('office');
select t.works($$update public.day_pages set published = true where job_id = '40000000-0000-0000-0000-0000000000a2'$$, 'office publishes a page');
select t.count_is($$select count(*) from public.day_pages where job_id = '40000000-0000-0000-0000-0000000000a2' and published_at is not null and updated_by = '10000000-0000-0000-0000-000000000003'$$, 1, 'publishing is stamped with when and who');
select t.fails($$insert into public.day_pages (job_id, company_id, slug) values ('40000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-00000000000a', 'job-b1-steal')$$, 'a page cannot point at another company''s job');
select t.fails($$insert into public.day_pages (job_id, company_id, slug) values ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Bad Slug!')$$, 'a page slug is lowercase words and dashes');
select t.login('coord');
select t.count_is($$select count(*) from public.day_pages$$, 0, 'a coordinator does not manage the public page');
select t.login('owner_b');
select t.count_is($$with u as (update public.day_pages set published = false returning 1) select count(*) from u$$, 0, 'another company cannot touch the page');
reset role;

-- Crew home addresses: owner and admin only.
select t.login('admin');
select t.works($$insert into public.crew_private (crew_member_id, company_id, address) select id, company_id, '2 Test Road, Town' from public.crew_members where full_name = 'Crew A two'$$, 'admin saves a home address');
select t.fails($$insert into public.crew_private (crew_member_id, company_id, address) values ('91000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-00000000000a', '3 Other Way, Town')$$, 'a home cannot point at another company''s crew');
select t.login('office');
select t.fails($$insert into public.crew_private (crew_member_id, company_id, address) select id, company_id, '4 Test Road, Town' from public.crew_members where full_name = 'Crew A'$$, 'office cannot save a home address');
select t.login('crew');
select t.count_is($$select count(*) from public.crew_private$$, 0, 'crew do not read home addresses');
select t.count_is($$select count(*) from (select public.my_crew_details() d) x where d ->> 'address' = '1 Test Lane, Town' and d ->> 'full_name' = 'Crew A'$$, 1, 'a crew member reads their own details');
select t.works($$select public.save_my_crew_details('555-0142', 'Town', 'PA', '9 New Street, Town', 'Sam', '555-0143')$$, 'a crew member updates their own details');
select t.fails($$select public.save_my_crew_details('555-0142', 'Town', 'PA', 'x', null, null)$$, 'a home address has to be a real one');
select t.count_is($$select count(*) from public.crew_private$$, 0, 'crew still cannot read the private table');
select t.login('office');
select t.fails($$select public.save_my_crew_details('1', 'a', 'b', '9 Other Street, Town', null, null)$$, 'only crew use the own-details save');
select t.count_is($$select count(*) from (select public.my_crew_details() d) x where d is not null$$, 0, 'someone who is not crew has no own details');
select t.login('admin');
select t.count_is($$select count(*) from public.crew_private p join public.crew_members c on c.id = p.crew_member_id where c.full_name = 'Crew A' and p.address = '9 New Street, Town' and p.emergency_name = 'Sam' and p.self_updated_at is not null and c.phone = '555-0142'$$, 1, 'the admin sees what the crew member saved');
select t.count_is($$select count(*) from public.crew_private where address = '2 Test Road, Town' and self_updated_at is null$$, 1, 'another crew member''s details are untouched');
select t.works($$update public.crew_private set address = '1 Test Lane, Town', emergency_name = null, emergency_phone = null where address = '9 New Street, Town'$$, 'the admin can set it back');
select t.login('crew');
reset role;
select t.count_is($$select count(*) from public.activity_log where table_name in ('crew_homes', 'crew_private')$$, 0, 'home addresses never reach the activity log');

-- Profiles: emergency contact is private; the office assigns someone straight to a day.
select t.login('admin');
select t.works($$update public.crew_private set emergency_name = 'Pat', emergency_phone = '555-0100' where address = '1 Test Lane, Town'$$, 'admin saves an emergency contact');
select t.works($$insert into public.crew_private (crew_member_id, company_id) select id, company_id from public.crew_members where full_name = 'Crew A two' on conflict (crew_member_id) do nothing$$, 'a private row can have no address');
select t.login('office');
select t.count_is($$select count(*) from public.crew_private$$, 0, 'office cannot read emergency contacts');
select t.works($$update public.crew_members set phone = '555-0199' where full_name = 'Crew A two'$$, 'office edits a crew member''s details');
select t.works($$insert into public.shifts (company_id, job_id, photo_day_id, position, status, crew_member_id, filled_by) select company_id, job_id, id, 'poser', 'filled', (select id from public.crew_members where full_name = 'Crew A two'), 'office' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a2'$$, 'office assigns someone straight to a day');
select t.count_is($$select count(*) from public.shifts s join public.photo_days d on d.id = s.photo_day_id where d.job_id = '40000000-0000-0000-0000-0000000000a2' and s.status = 'filled' and s.filled_at is not null$$, 1, 'a direct assignment is filled and stamped');
select t.login('support');
select t.fails($$insert into public.shifts (company_id, job_id, photo_day_id, position, status, crew_member_id, filled_by) select company_id, job_id, id, 'poser', 'filled', (select id from public.crew_members where full_name = 'Crew A'), 'office' from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a2'$$, 'support cannot assign staff');
reset role;
-- Combining jobs: photo days kept as separate jobs become one job.
insert into public.jobs (id, company_id, org_id, name, status) values
  ('4f000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Job A3', 'planning'),
  ('4f000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Job A4', 'cancelled');
insert into public.photo_days (id, company_id, job_id, date) values
  ('4f100000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', '4f000000-0000-0000-0000-000000000001', '2027-05-01'),
  ('4f100000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', '4f000000-0000-0000-0000-000000000002', '2027-05-02');
insert into public.job_links (job_id, company_id, captura_gallery_id) values
  ('4f000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 888);
insert into public.job_contacts (job_id, contact_id, company_id) values
  ('4f000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a');
insert into public.shifts (company_id, job_id, photo_day_id, position, status) values
  ('a0000000-0000-0000-0000-00000000000a', '4f000000-0000-0000-0000-000000000002', '4f100000-0000-0000-0000-000000000002', 'poser', 'draft');
insert into public.tasks (company_id, job_id, title) values
  ('a0000000-0000-0000-0000-00000000000a', '4f000000-0000-0000-0000-000000000002', 'Task of the absorbed job');
insert into public.job_notes (company_id, job_id, body) values
  ('a0000000-0000-0000-0000-00000000000a', '4f000000-0000-0000-0000-000000000002', 'Note of the absorbed job');
select t.login('support');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '4f000000-0000-0000-0000-000000000002')$$, 'support cannot combine jobs');
select t.login('coord');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '4f000000-0000-0000-0000-000000000002')$$, 'a coordinator cannot combine jobs');
select t.login('office');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '4f000000-0000-0000-0000-000000000001')$$, 'a job cannot be combined with itself');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000b1')$$, 'another company''s job cannot be combined');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000002', '4f000000-0000-0000-0000-000000000001')$$, 'a cancelled job cannot absorb a live one');
select t.fails($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000a1')$$, 'a job with planning of its own is not absorbed');
select t.works($$select public.combine_jobs('4f000000-0000-0000-0000-000000000001', '4f000000-0000-0000-0000-000000000002')$$, 'office combines two jobs of one league');
select t.count_is($$select count(*) from public.jobs where id = '4f000000-0000-0000-0000-000000000002'$$, 0, 'the absorbed job is gone');
select t.count_is($$select count(*) from public.photo_days where job_id = '4f000000-0000-0000-0000-000000000001'$$, 2, 'the kept job holds both photo days');
select t.count_is($$select count(*) from public.photo_days where id = '4f100000-0000-0000-0000-000000000002' and status = 'cancelled' and label = 'Job A4'$$, 1, 'a cancelled job''s day stays cancelled and keeps its name');
select t.count_is($$select count(*) from public.shifts where photo_day_id = '4f100000-0000-0000-0000-000000000002' and job_id = '4f000000-0000-0000-0000-000000000001'$$, 1, 'shifts follow their photo day');
select t.count_is($$select count(*) from public.tasks where title = 'Task of the absorbed job' and job_id = '4f000000-0000-0000-0000-000000000001'$$, 1, 'tasks move to the kept job');
select t.count_is($$select count(*) from public.job_links where job_id = '4f000000-0000-0000-0000-000000000001' and captura_gallery_id = 888$$, 1, 'the kept job takes the gallery it lacked');
select t.count_is($$select count(*) from public.job_contacts where job_id = '4f000000-0000-0000-0000-000000000001'$$, 1, 'contacts come along');
select t.count_is($$select count(*) from public.jobs where id = '4f000000-0000-0000-0000-000000000001' and notes like 'Combined with Job A4 (May 2, 2027)%'$$, 1, 'the kept job notes what was combined');
select t.count_is($$select count(*) from public.job_notes where body = 'Note of the absorbed job' and job_id = '4f000000-0000-0000-0000-000000000001'$$, 1, 'notes move to the kept job');

-- Job notes: a dated log. Office writes as themselves; an entry is removed
-- only by its author or by an owner or admin.
select t.works($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Office wrote this')$$, 'office adds a job note');
select t.count_is($$select count(*) from public.job_notes where body = 'Office wrote this' and author_id = '10000000-0000-0000-0000-000000000003'$$, 1, 'the note carries its author');
select t.fails($$insert into public.job_notes (company_id, job_id, body, author_id) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'As someone else', '10000000-0000-0000-0000-000000000001')$$, 'a note cannot be written in another person''s name');
select t.fails($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000b1', 'Wrong company')$$, 'a note cannot go on another company''s job');
select t.fails($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', '   ')$$, 'an empty note is refused');
select t.fails($$update public.job_notes set body = 'Rewritten' where body = 'Office wrote this'$$, 'a note cannot be rewritten');
select t.login('support');
select t.fails($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Support note')$$, 'support cannot add a job note');
select t.login('coord');
select t.fails($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Coordinator note')$$, 'a coordinator cannot add a job note');
select t.login('admin');
select t.works($$insert into public.job_notes (company_id, job_id, body) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Admin wrote this')$$, 'admin adds a job note');
select t.login('office');
delete from public.job_notes where body = 'Admin wrote this';
select t.login('admin');
select t.count_is($$select count(*) from public.job_notes where body = 'Admin wrote this'$$, 1, 'office cannot delete another person''s note');
delete from public.job_notes where body = 'Office wrote this';
select t.count_is($$select count(*) from public.job_notes where body = 'Office wrote this'$$, 0, 'an admin can delete anyone''s note');
reset role;

-- Production board: tasks from the production playbook, and the stage worked out from them.
select set_config('request.jwt.claim.sub', '', true);
insert into public.playbooks (id, company_id, key, name, kind) values
  ('50000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'production_test', 'Production', 'production'),
  ('50000000-0000-0000-0000-0000000000b2', 'b0000000-0000-0000-0000-00000000000b', 'production_test', 'Production', 'production');
insert into public.playbook_steps (company_id, playbook_id, position, name, stage, offset_days) values
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a2', 1, 'Data entry', null, 7),
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a2', 2, 'Import photos', 'Import', 2),
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a2', 3, 'Upload and sort', 'Upload', 6),
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a2', 4, 'Release orders', 'QA/Marketing', 14),
  ('b0000000-0000-0000-0000-00000000000b', '50000000-0000-0000-0000-0000000000b2', 1, 'Other company step', 'Import', 2);
update public.jobs set status = 'planning', production_stage = null, delivery_method = 'mailer' where id = '40000000-0000-0000-0000-0000000000a1';
-- A step only league delivery jobs need, and default owners: one in the company, one from another company.
insert into public.playbook_steps (company_id, playbook_id, position, name, stage, offset_days, only_delivery) values
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-0000000000a2', 5, 'Coach orders', 'QA/Marketing', 10, 'league_delivery');
update public.playbook_steps set default_assignee_id = '10000000-0000-0000-0000-000000000003' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Import photos';
update public.playbook_steps set default_assignee_id = '10000000-0000-0000-0000-000000000008' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Upload and sort';
select t.login('support');
select t.fails($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 'support cannot start production');
select t.login('owner_b');
select t.fails($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 'another company cannot start production on the job');
select t.login('anon');
select t.fails($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 'anon cannot start production');
select t.login('office');
select t.count_is($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 4, 'the office starts production and the job gains its own company''s steps');
select t.count_is($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 0, 'starting again adds nothing');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Coach orders'$$, 0, 'a step only league delivery jobs need is left off a mailer job');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos' and assignee_id = '10000000-0000-0000-0000-000000000003'$$, 1, 'a task starts with its step''s default owner');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Upload and sort' and assignee_id is null$$, 1, 'a default owner from another company is not given the task');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and status = 'in_production' and production_stage = 'import' and production_started_at is not null$$, 1, 'the job is in production at the first open stage');
select t.count_is($$select count(*) from public.tasks t join public.playbook_steps s on s.id = t.playbook_step_id where t.job_id = '40000000-0000-0000-0000-0000000000a1' and s.name = 'Import photos' and t.due_on = (select max(date) + 2 from public.photo_days where job_id = t.job_id)$$, 1, 'due dates count from the last photo day');
update public.tasks set status = 'done' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos';
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and production_stage = 'upload'$$, 1, 'closing a stage''s tasks moves the job to the next stage');
update public.tasks set status = 'done' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Release orders';
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and production_stage = 'upload' and status = 'in_production'$$, 1, 'a later task done early does not skip an open stage');
update public.tasks set status = 'done' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Upload and sort';
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and production_stage = 'complete' and status = 'at_lab'$$, 1, 'with every staged task done the job is complete and at the lab, even with an unstaged task open');
update public.tasks set status = 'todo' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Upload and sort';
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and production_stage = 'upload' and status = 'in_production'$$, 1, 'reopening a task brings the job back into production');
select t.fails($$select public.start_production('40000000-0000-0000-0000-0000000000b1')$$, 'the office cannot start production on another company''s job');
reset role;
-- Lab release day: the step's owner is told on the morning of the planned day.
select set_config('request.jwt.claim.sub', '', true);
update public.playbook_steps set lab_release = true where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Release orders';
update public.tasks set status = 'todo', due_on = '2027-04-02', assignee_id = '10000000-0000-0000-0000-000000000003' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Release orders';
select t.count_is($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-01')$$, 0, 'no release notice before the planned day');
select t.count_is($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-02')$$, 1, 'the release notice goes out on the planned day');
select t.count_is($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-02')$$, 0, 'the release notice goes out once');
select t.count_is($$select count(*) from public.notices where kind = 'lab.release_due' and profile_id = '10000000-0000-0000-0000-000000000003' and href = '/production/40000000-0000-0000-0000-0000000000a1'$$, 1, 'the step''s owner is told it is release day');
update public.tasks set due_on = '2027-04-05' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Release orders';
select t.count_is($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-05')$$, 1, 'a moved release day is reminded again');
update public.tasks set status = 'done' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Release orders';
select t.count_is($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-05')$$, 0, 'a finished step is not reminded');
select t.login('office');
select t.fails($$select public.lab_release_reminders('a0000000-0000-0000-0000-00000000000a', '2027-04-02')$$, 'a signed-in person cannot run the release reminder');
reset role;

-- ---------------------------------------------------------------------------
-- Prepay orders with no photos
-- ---------------------------------------------------------------------------
select t.login('office');
select t.works($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, job_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 9002, 501, '40000000-0000-0000-0000-0000000000a1', 'no_player')$$, 'office records an order with no photos');
select t.fails($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 9002, 501, 'no_images')$$, 'one order is listed once');
select t.fails($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, job_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 9003, 501, '40000000-0000-0000-0000-0000000000b1', 'no_images')$$, 'a case cannot point at another company''s job');
select t.fails($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, reason) values ('b0000000-0000-0000-0000-00000000000b', 9004, 501, 'no_images')$$, 'office cannot record a case for another company');
select t.fails($$update public.prepay_photo_cases set status = 'emailed' where order_id = 9001$$, 'a case takes only the known statuses');
select t.works($$update public.prepay_photo_cases set status = 'makeup_booked', note = 'Booked for Tuesday' where order_id = 9001$$, 'office moves a case along');
delete from public.prepay_photo_cases where order_id = 9002;
select t.count_is($$select count(*) from public.prepay_photo_cases where order_id = 9002$$, 1, 'office cannot delete a case');
select t.login('support');
update public.prepay_photo_cases set status = 'closed' where order_id = 9001;
select t.fails($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 9005, 501, 'no_images')$$, 'support cannot record a case');
select t.login('coord');
select t.fails($$insert into public.prepay_photo_cases (company_id, order_id, gallery_id, reason) values ('a0000000-0000-0000-0000-00000000000a', 9006, 501, 'no_images')$$, 'a coordinator cannot record a case');
select t.login('owner_b');
update public.prepay_photo_cases set status = 'closed' where order_id = 9001;
select t.login('admin');
select t.count_is($$select count(*) from public.prepay_photo_cases where order_id = 9001 and status = 'makeup_booked'$$, 1, 'support and another company cannot change a case');
delete from public.prepay_photo_cases where order_id = 9002;
select t.count_is($$select count(*) from public.prepay_photo_cases where order_id = 9002$$, 0, 'an admin can delete a case');
reset role;
-- ---------------------------------------------------------------------------
-- Makeup and retake bookings
-- ---------------------------------------------------------------------------
select t.login('office');
select t.works($$insert into public.makeup_bookings (company_id, date, start_time, player, source) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '10:00', 'Test Player', 'staff')$$, 'office books a makeup');
select t.fails($$insert into public.makeup_bookings (company_id, date, start_time, player) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '10:00', 'Second Player')$$, 'one seat of a time is booked once');
select t.works($$insert into public.makeup_bookings (company_id, date, start_time, seat, player, kind) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '10:00', 2, 'Second Player', 'retake')$$, 'a second seat of the same time can be booked');
select t.fails($$insert into public.makeup_bookings (company_id, date, start_time, player) values ('b0000000-0000-0000-0000-00000000000b', '2027-03-01', '11:00', 'Other Company')$$, 'office cannot book for another company');
select t.fails($$insert into public.makeup_bookings (company_id, date, start_time, player, job_id) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '11:10', 'Wrong Job', '40000000-0000-0000-0000-0000000000b1')$$, 'a booking cannot point at another company''s job');
select t.fails($$update public.makeup_bookings set status = 'maybe' where player = 'Test Player'$$, 'a booking takes only the known statuses');
select t.works($$update public.makeup_bookings set status = 'cancelled', cancelled_by = 'staff' where player = 'Test Player'$$, 'office cancels a booking');
select t.works($$insert into public.makeup_bookings (company_id, date, start_time, player) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '10:00', 'Third Player')$$, 'a cancelled booking frees its seat');
select t.count_is($$select count(*) from public.notices where kind = 'makeup.booked'$$, 0, 'the person who booked gets no notice of it');
delete from public.makeup_bookings where player = 'Third Player';
select t.count_is($$select count(*) from public.makeup_bookings where player = 'Third Player'$$, 1, 'office cannot delete a booking');
select t.fails($$select public.makeup_reminders('a0000000-0000-0000-0000-00000000000a', '2027-03-01')$$, 'a signed-in person cannot run the morning reminder');
select t.login('support');
select t.count_is($$select count(*) from public.makeup_bookings$$, 3, 'support reads the bookings');
select t.fails($$insert into public.makeup_bookings (company_id, date, start_time, player) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '12:00', 'By Support')$$, 'support cannot book');
update public.makeup_bookings set status = 'done' where player = 'Third Player';
select t.login('crew');
select t.count_is($$select count(*) from public.makeup_bookings$$, 0, 'crew see no bookings');
select t.login('coord');
select t.count_is($$select count(*) from public.makeup_bookings$$, 0, 'a coordinator sees no bookings');
select t.login('anon');
select t.fails($$select count(*) from public.makeup_bookings$$, 'anon cannot read bookings');
select t.fails($$insert into public.makeup_bookings (company_id, date, start_time, player) values ('a0000000-0000-0000-0000-00000000000a', '2027-03-01', '12:10', 'By Anon')$$, 'anon cannot book straight into the table');
select t.login('owner_b');
select t.count_is($$select count(*) from public.makeup_bookings$$, 0, 'another company sees no bookings');
select t.login('admin');
select t.count_is($$select count(*) from public.makeup_bookings where player = 'Third Player' and status = 'booked'$$, 1, 'support cannot change a booking');
select t.count_is($$select count(*) from public.notices where kind = 'makeup.booked' and title like '% booked: %'$$, 3, 'an admin is told of each booking');
select t.count_is($$select count(*) from public.notices where kind = 'makeup.booked' and title = 'Makeup cancelled: Test Player' and href = '/production/makeups?date=2027-03-01'$$, 1, 'an admin is told of a cancelled booking');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select public.makeup_reminders('a0000000-0000-0000-0000-00000000000a', '2027-03-01')$$, 2, 'the morning reminder covers the day''s open bookings');
select t.count_is($$select public.makeup_reminders('a0000000-0000-0000-0000-00000000000a', '2027-03-01')$$, 0, 'the reminder goes out once a day');
select t.login('office');
select t.count_is($$select count(*) from public.notices where kind = 'makeup.upcoming' and title = '2 makeups and retakes today'$$, 1, 'the office is reminded of today''s bookings');
select t.login('admin');
delete from public.makeup_bookings where player = 'Third Player';
select t.count_is($$select count(*) from public.makeup_bookings where player = 'Third Player'$$, 0, 'an admin can delete a booking');
reset role;
-- Crew texts: a crew member answers for their own texts; the office reads the
-- answers and the log; nobody writes either table directly.
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'sms.privacy_url', '"https://example.test/privacy"'::jsonb)
on conflict (company_id, key) do update set value = excluded.value;
select t.login('crew');
select t.fails($$select public.set_my_text_consent(true, '555-0142', 'crew-v1')$$, 'opting in needs a full US mobile number');
select t.works($$select public.set_my_text_consent(true, '+12155550142', 'crew-v1')$$, 'a crew member opts in to texts');
select t.count_is($$select count(*) from (select public.my_text_consent() d) x where (d ->> 'opted_in')::boolean and d ->> 'phone' = '+12155550142'$$, 1, 'a crew member reads their own answer');
select t.count_is($$select count(*) from public.settings$$, 0, 'crew still cannot read settings');
select t.count_is($$select count(*) from (select public.text_policy_links() d) x where d ->> 'privacy_url' = 'https://example.test/privacy' and d ->> 'terms_url' is null and not d ? 'test_recipient'$$, 1, 'a crew member reads the policy links and nothing else from settings');
select t.count_is($$select count(*) from public.sms_consents$$, 0, 'crew do not read the consent table');
select t.fails($$insert into public.sms_consents (company_id, crew_member_id, opted_in, source, wording_version) select company_id, id, false, 'crew_page', 'x' from public.crew_members$$, 'crew cannot write consent rows directly');
select t.fails($$select public.log_crew_text(id, 'crew.added', 'Hi', null) from public.crew_members$$, 'crew cannot log a text');
select t.login('office');
select t.fails($$select public.set_my_text_consent(true, '+12155550199', 'crew-v1')$$, 'only crew answer for their own texts');
select t.count_is($$select count(*) from public.sms_consents where opted_in and phone = '+12155550142'$$, 1, 'the office sees the answer');
select t.fails($$insert into public.sms_consents (company_id, crew_member_id, opted_in, source, wording_version) select company_id, id, false, 'crew_page', 'x' from public.crew_members where full_name = 'Crew A'$$, 'the office cannot write consent rows');
select t.count_is($$select count(*) from (select public.log_crew_text(id, 'crew.added', 'You are on a shift', null) v from public.crew_members where full_name = 'Crew A') x where v is not null$$, 1, 'the office logs a text for a crew member who said yes');
select t.count_is($$select count(*) from (select public.log_crew_text(id, 'crew.added', 'You are on a shift', null) v from public.crew_members where full_name = 'Crew A two') x where v is null$$, 1, 'no text is logged for someone who never said yes');
select t.fails($$select public.log_crew_text(id, 'crew.party', 'x', null) from public.crew_members where full_name = 'Crew A'$$, 'a text needs a known kind');
select t.count_is($$select count(*) from (select public.log_crew_text(id, 'crew.offer', 'Shift open', null, 'offer:day1') v from public.crew_members where full_name = 'Crew A') x where v is not null$$, 1, 'an offer text is logged with its key');
select t.count_is($$select count(*) from (select public.log_crew_text(id, 'crew.offer', 'Shift open', null, 'offer:day1') v from public.crew_members where full_name = 'Crew A') x where v is null$$, 1, 'the same offer is logged only once');
select t.count_is($$select count(*) from public.text_messages where status = 'logged' and to_phone = '+12155550142' and sent_at is null$$, 2, 'the texts are logged, not sent');
select t.fails($$update public.text_messages set status = 'sent'$$, 'the office cannot mark a text sent');
select t.login('support');
select t.count_is($$select count(*) from public.text_messages$$, 0, 'support do not read the texts log');
reset role;
create temp table crew_a_id as select id from public.crew_members where full_name = 'Crew A';
grant select on crew_a_id to authenticated;
select t.login('owner_b');
select t.count_is($$select count(*) from public.text_messages$$, 0, 'another company sees no texts');
select t.fails($$select public.log_crew_text((select id from crew_a_id), 'crew.added', 'x', null)$$, 'another company cannot log a text for this crew');
select t.login('crew');
select t.works($$select public.set_my_text_consent(false, null, 'crew-v1')$$, 'a crew member opts out');
select t.count_is($$select count(*) from (select public.my_text_consent() d) x where not (d ->> 'opted_in')::boolean and d ->> 'phone' is null$$, 1, 'the opt-out is their answer now');
select t.login('office');
select t.count_is($$select count(*) from (select public.log_crew_text(id, 'crew.removed', 'You are off a shift', null) v from public.crew_members where full_name = 'Crew A') x where v is null$$, 1, 'no text is logged after an opt-out');
select t.count_is($$select count(*) from public.sms_consents$$, 2, 'both answers are kept');
reset role;
-- Crew group texts: the office starts, posts to and closes a group for a photo
-- day; the database picks the crew (only those who said yes to a wording that
-- mentions group texts); nobody writes the tables directly.
insert into public.photo_days (id, company_id, job_id, date) values ('9a000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '2027-09-18');
insert into public.shifts (company_id, job_id, photo_day_id, position, status, crew_member_id, filled_by)
select d.company_id, d.job_id, d.id, 'photographer', 'filled', c.id, 'office'
from public.photo_days d, public.crew_members c
where d.id = '9a000000-0000-0000-0000-0000000000a1' and c.full_name = 'Crew A'
  and not exists (select 1 from public.shifts s where s.photo_day_id = d.id and s.crew_member_id = c.id and s.status = 'filled');
insert into public.shifts (company_id, job_id, photo_day_id, position, status, crew_member_id, filled_by)
select d.company_id, d.job_id, d.id, 'poser', 'filled', c.id, 'office'
from public.photo_days d, public.crew_members c
where d.id = '9a000000-0000-0000-0000-0000000000a1' and c.full_name = 'Crew A two'
  and not exists (select 1 from public.shifts s where s.photo_day_id = d.id and s.crew_member_id = c.id and s.status = 'filled');
select t.login('office');
select t.count_is($$select count(*) from public.text_group_crew('9a000000-0000-0000-0000-0000000000a1') where full_name = 'Crew A' and reason = 'said_no' and phone is null$$, 1, 'someone who said no is left out of a group text');
select t.count_is($$select count(*) from public.text_group_crew('9a000000-0000-0000-0000-0000000000a1') where full_name = 'Crew A two' and reason = 'no_answer'$$, 1, 'someone who never answered is left out of a group text');
select t.login('crew');
select t.works($$select public.set_my_text_consent(true, '+12155550142', 'crew-v1')$$, 'a crew member says yes to the first wording again');
select t.fails($$select * from public.text_group_crew('9a000000-0000-0000-0000-0000000000a1')$$, 'crew cannot list who is in a group text');
select t.fails($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', 'Hello crew')$$, 'crew cannot start a group text');
select t.login('office');
select t.count_is($$select count(*) from public.text_group_crew('9a000000-0000-0000-0000-0000000000a1') where full_name = 'Crew A' and reason = 'old_wording'$$, 1, 'a yes to the wording without group texts is not enough');
select t.login('crew');
select t.count_is($$select count(*) from (select public.my_text_consent() d) x where (d ->> 'opted_in')::boolean and not (d ->> 'group_texts')::boolean$$, 1, 'their own answer says it does not cover group texts yet');
select t.works($$select public.set_my_text_consent(true, '+12155550142', 'crew-v2')$$, 'a crew member says yes to the wording with group texts');
select t.count_is($$select count(*) from (select public.my_text_consent() d) x where (d ->> 'group_texts')::boolean$$, 1, 'their own answer now covers group texts');
select t.login('office');
select t.count_is($$select count(*) from public.text_group_crew('9a000000-0000-0000-0000-0000000000a1') where full_name = 'Crew A' and reason = 'ok' and phone = '+12155550142'$$, 1, 'now they can be in a group text');
select t.fails($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', '')$$, 'a group text needs a first message');
select t.works($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', 'Hello crew')$$, 'the office starts a group text');
select t.count_is($$select count(*) from public.text_groups where photo_day_id = '9a000000-0000-0000-0000-0000000000a1' and status = 'pending' and not test and provider_id is null$$, 1, 'the group waits for the server to open it');
select t.count_is($$select count(*) from public.text_group_members m join public.text_groups g on g.id = m.group_id where g.photo_day_id = '9a000000-0000-0000-0000-0000000000a1' and m.name = 'Crew A' and m.phone = '+12155550142'$$, 1, 'only crew who said yes are in the group');
select t.count_is($$select count(*) from public.text_group_members$$, 1, 'nobody else is in the group');
select t.fails($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', 'Hello again')$$, 'a photo day has one group text at a time');
select t.fails($$select public.post_text_group_message(id, 'Hi') from public.text_groups$$, 'nothing is posted to a group that is not open');
select t.fails($$update public.text_groups set status = 'open'$$, 'the office cannot mark a group open');
select t.fails($$insert into public.text_group_members (company_id, group_id, name, phone) select company_id, id, 'X', '+12155550143' from public.text_groups$$, 'the office cannot add a number to a group directly');
select t.fails($$insert into public.text_group_messages (company_id, group_id, direction, status, body) select company_id, id, 'out', 'sent', 'x' from public.text_groups$$, 'the office cannot write group messages directly');
reset role;
update public.text_groups set status = 'open', opened_at = now() where photo_day_id = '9a000000-0000-0000-0000-0000000000a1';
select t.login('office');
select t.works($$select public.post_text_group_message(id, 'See you at 8') from public.text_groups$$, 'the office posts to an open group');
select t.count_is($$select count(*) from public.text_group_messages where direction = 'out' and status = 'logged' and body = 'See you at 8' and profile_id is not null$$, 1, 'the message is logged for the server to send');
select t.fails($$update public.text_group_messages set status = 'sent'$$, 'the office cannot mark a group message sent');
select t.login('support');
select t.count_is($$select count(*) from public.text_groups$$, 0, 'support do not read group texts');
select t.count_is($$select count(*) from public.text_group_messages$$, 0, 'support do not read group messages');
select t.fails($$select public.close_text_group(id) from (select '00000000-0000-0000-0000-000000000000'::uuid id) x$$, 'support cannot close a group text');
select t.login('crew');
select t.count_is($$select count(*) from public.text_groups$$, 0, 'crew do not read the group tables');
select t.count_is($$select count(*) from public.text_group_members$$, 0, 'crew do not read who is in a group');
reset role;
create temp table group_a_id as select id from public.text_groups where photo_day_id = '9a000000-0000-0000-0000-0000000000a1';
grant select on group_a_id to authenticated;
select t.login('owner_b');
select t.count_is($$select count(*) from public.text_groups$$, 0, 'another company sees no group texts');
select t.count_is($$select count(*) from public.text_group_members$$, 0, 'another company sees nobody in a group');
select t.count_is($$select count(*) from public.text_group_messages$$, 0, 'another company sees no group messages');
select t.fails($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', 'Hello')$$, 'another company cannot start a group for this day');
select t.fails($$select public.post_text_group_message((select id from group_a_id), 'Hello')$$, 'another company cannot post to this group');
select t.fails($$select public.close_text_group((select id from group_a_id))$$, 'another company cannot close this group');
select t.login('admin');
select t.works($$select public.close_text_group((select id from group_a_id))$$, 'an admin closes a group text');
select t.count_is($$select count(*) from public.text_groups where status = 'closed' and closed_at is not null$$, 1, 'the group is closed');
select t.works($$select public.start_text_group('9a000000-0000-0000-0000-0000000000a1', 'Hello again')$$, 'a new group can start once the old one is closed');
select t.login('crew');
select t.works($$select public.set_my_text_consent(false, null, 'crew-v2')$$, 'the crew member opts out again');
reset role;
-- Agent test set: only an owner or admin reads or adds cases and runs; a case
-- is copied from a conversation that has a reply from us.
insert into public.support_messages (company_id, conversation_id, direction, gmail_message_id, from_address, body_text, sent_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'out', 'msg-a1-eval', 'help@test.invalid', 'Your order shipped on Monday.', '2027-01-08 15:00+00');
select t.login('office');
select t.fails($$select public.add_eval_case_from_conversation('c0000000-0000-0000-0000-0000000000a1')$$, 'the office cannot add to the test set');
select t.login('owner');
select t.works($$select public.add_eval_case_from_conversation('c0000000-0000-0000-0000-0000000000a1', 'Order status')$$, 'the owner adds a conversation to the test set');
select t.count_is($$select count(*) from public.eval_cases where title = 'Order status' and expected ->> 'approved_reply' = 'Your order shipped on Monday.' and jsonb_array_length(input -> 'messages') >= 1 and not exists (select 1 from jsonb_array_elements(input -> 'messages') m where m ->> 'body_text' = 'Your order shipped on Monday.')$$, 1, 'the case holds the conversation before the reply, and the reply as the answer');
select t.works($$select public.add_eval_case_from_conversation('c0000000-0000-0000-0000-0000000000a1')$$, 'adding the same conversation again refreshes it');
select t.count_is($$select count(*) from public.eval_cases$$, 1, 'one case per conversation');
select t.fails($$select public.add_eval_case_from_conversation('c0000000-0000-0000-0000-0000000000b1')$$, 'another company''s conversation cannot be added');
select t.works($$insert into public.eval_runs (company_id, model, judge_model, case_ids) select company_id, 'claude-haiku-5-5', 'claude-haiku-5-5', array[id] from public.eval_cases$$, 'the owner starts a run');
select t.login('admin');
select t.count_is($$select count(*) from public.eval_cases$$, 1, 'an admin reads the test set');
select t.count_is($$select count(*) from public.eval_runs$$, 1, 'an admin reads the runs');
select t.login('office');
select t.count_is($$select count(*) from public.eval_cases$$, 0, 'the office does not read the test set');
select t.count_is($$select count(*) from public.eval_runs$$, 0, 'the office does not read the runs');
select t.fails($$insert into public.eval_runs (company_id, model, judge_model) values ('a0000000-0000-0000-0000-00000000000a', 'x', 'x')$$, 'the office cannot start a run');
select t.login('support');
select t.count_is($$select count(*) from public.eval_cases$$, 0, 'support do not read the test set');
select t.login('crew');
select t.count_is($$select count(*) from public.eval_cases$$, 0, 'crew do not read the test set');
select t.login('coord');
select t.count_is($$select count(*) from public.eval_cases$$, 0, 'coordinators do not read the test set');
select t.login('owner_b');
select t.count_is($$select count(*) from public.eval_cases$$, 0, 'another company sees no cases');
select t.count_is($$select count(*) from public.eval_runs$$, 0, 'another company sees no runs');
select t.login('anon');
select t.fails($$select count(*) from public.eval_cases$$, 'anonymous visitors cannot read the test set');
reset role;
-- Delivery and close-out: delivered_at is stamped once; obligations belong to
-- the office roles only.
update public.jobs set status = 'at_lab', delivered_at = null where id = '40000000-0000-0000-0000-0000000000a1';
select t.login('office');
select t.works($$update public.jobs set status = 'delivered' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'the office marks a job delivered');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and delivered_at is not null$$, 1, 'delivering a job stamps the day it was delivered');
select t.works($$insert into public.job_obligations (company_id, job_id, kind, title, amount, term_key) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'rebate', '20% Rebate', 120.50, 'rebate:20% Rebate')$$, 'the office adds an obligation');
select t.fails($$insert into public.job_obligations (company_id, job_id, kind, title, term_key) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'rebate', 'Again', 'rebate:20% Rebate')$$, 'one obligation per league term on a job');
select t.fails($$insert into public.job_obligations (company_id, job_id, kind, title) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000b1', 'rebate', 'Wrong job')$$, 'an obligation cannot point at another company''s job');
select t.fails($$update public.job_obligations set status = 'closed' where title = '20% Rebate'$$, 'closing needs a closed time');
select t.works($$update public.job_obligations set status = 'closed', closed_at = now(), closed_note = 'Check 1041' where title = '20% Rebate'$$, 'the office closes an obligation with a note');
select t.login('owner');
select t.count_is($$select count(*) from public.job_obligations$$, 1, 'the owner reads obligations');
select t.login('support');
select t.count_is($$select count(*) from public.job_obligations$$, 0, 'support do not read obligations');
select t.fails($$insert into public.job_obligations (company_id, job_id, kind, title) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'charge', 'Support adds')$$, 'support cannot add obligations');
select t.login('crew');
select t.count_is($$select count(*) from public.job_obligations$$, 0, 'crew do not read obligations');
select t.login('coord');
select t.count_is($$select count(*) from public.job_obligations$$, 0, 'coordinators do not read obligations');
select t.login('owner_b');
select t.count_is($$select count(*) from public.job_obligations$$, 0, 'another company sees no obligations');
select t.login('anon');
select t.fails($$select count(*) from public.job_obligations$$, 'anonymous visitors cannot read obligations');
reset role;
-- iMac helper: owners and admins connect computers; the office reads folder
-- evidence; only the server writes it.
insert into public.job_folder_evidence (job_id, company_id, folder, import_images) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '27 Job A1', 120);
select t.login('owner');
select t.works($$insert into public.helper_devices (company_id, name, token_hash) values ('a0000000-0000-0000-0000-00000000000a', 'Production iMac', repeat('a', 64))$$, 'the owner connects a helper');
select t.works($$update public.helper_devices set revoked_at = now() where name = 'Production iMac'$$, 'the owner disconnects a helper');
select t.fails($$update public.job_folder_evidence set import_images = 0$$, 'nobody signed in writes folder evidence');
select t.login('office');
select t.count_is($$select count(*) from public.helper_devices$$, 0, 'the office does not see helper devices');
select t.fails($$insert into public.helper_devices (company_id, name, token_hash) values ('a0000000-0000-0000-0000-00000000000a', 'Office', repeat('b', 64))$$, 'the office cannot connect a helper');
select t.count_is($$select count(*) from public.job_folder_evidence$$, 1, 'the office reads folder evidence');
select t.works($$update public.jobs set nas_folder = '27 A1 short' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'the office sets a job''s folder name');
select t.fails($$update public.jobs set nas_folder = '../etc' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'a folder name cannot hold a path');
select t.login('support');
select t.count_is($$select count(*) from public.job_folder_evidence$$, 0, 'support do not read folder evidence');
select t.login('crew');
select t.count_is($$select count(*) from public.job_folder_evidence$$, 0, 'crew do not read folder evidence');
select t.count_is($$select count(*) from public.helper_devices$$, 0, 'crew do not see helper devices');
select t.login('coord');
select t.count_is($$select count(*) from public.job_folder_evidence$$, 0, 'coordinators do not read folder evidence');
select t.login('owner_b');
select t.count_is($$select count(*) from public.job_folder_evidence$$, 0, 'another company sees no folder evidence');
select t.count_is($$select count(*) from public.helper_devices$$, 0, 'another company sees no helpers');
reset role;
-- Production steps that tick themselves from the helper's evidence.
select set_config('request.jwt.claim.sub', '', true);
update public.playbook_steps set evidence_rule = '{"kind":"import_done"}' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Import photos';
update public.playbook_steps set evidence_rule = '{"kind":"nas_copy_done"}' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Upload and sort';
select t.fails($$update public.playbook_steps set evidence_rule = '{"kind":"anything"}' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry'$$, 'a step takes only the known evidence rules');
update public.tasks set status = 'todo', completed_at = null where job_id = '40000000-0000-0000-0000-0000000000a1' and title in ('Import photos', 'Upload and sort');
update public.job_folder_evidence set import_images = 130, import_images_max = 130 where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos' and status = 'todo'$$, 1, 'a report with nothing finished ticks nothing');
update public.job_folder_evidence set import_done_at = now() where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos' and status = 'done' and completed_by is null and completed_at is not null and evidence->>'kind' = 'import_done' and (evidence->>'images')::int = 130$$, 1, 'the import step ticks itself when the helper first sees the import done');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Upload and sort' and status = 'todo'$$, 1, 'a step with another rule is left alone');
update public.tasks set status = 'todo', completed_at = null where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos';
update public.job_folder_evidence set reported_at = now(), import_images = 131 where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos' and status = 'todo'$$, 1, 'a later report does not overrule an undo');
update public.tasks set status = 'done' where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Import photos';
update public.job_folder_evidence set upload_done_at = now(), nas_session_images = 130 where job_id = '40000000-0000-0000-0000-0000000000a1';
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title = 'Upload and sort' and status = 'done' and evidence->>'kind' = 'nas_copy_done'$$, 1, 'the NAS copy step ticks itself');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and production_stage = 'complete'$$, 1, 'a step that ticks itself moves the job on like any other');
-- A job whose photos were imported before production started.
delete from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and playbook_step_id is not null;
update public.jobs set status = 'planning', production_stage = null, production_started_at = null where id = '40000000-0000-0000-0000-0000000000a1';
select t.login('office');
select t.count_is($$select public.start_production('40000000-0000-0000-0000-0000000000a1')$$, 4, 'production starts again on the emptied job');
select t.count_is($$select count(*) from public.tasks where job_id = '40000000-0000-0000-0000-0000000000a1' and title in ('Import photos', 'Upload and sort') and status = 'done' and completed_by is null$$, 2, 'starting production ticks what the helper had already seen');
select t.login('anon');
select t.fails($$select count(*) from public.helper_devices$$, 'anonymous visitors cannot read helpers');
select t.fails($$select count(*) from public.job_folder_evidence$$, 'anonymous visitors cannot read folder evidence');
-- Team folder QA: the server writes what the helper found; the office reads
-- it and may only tick a finding off.
reset role;
insert into public.job_team_qa (job_id, company_id, folder, teams, cutouts, renamed) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '27 Job A1', 2, 20, 3);
insert into public.job_qa_findings (company_id, job_id, severity, kind, team, detail) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'fix', 'duplicate', 'U10 Blue', 'Smith-Al is here twice'),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'check', 'small', 'U8 Red', '2 players, 1 coach');
select t.fails($$update public.playbook_steps set panel = 'anything' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry'$$, 'a step takes only the known panels');
select t.login('office');
select t.count_is($$select count(*) from public.job_team_qa$$, 1, 'the office reads the team QA check');
select t.count_is($$select count(*) from public.job_qa_findings$$, 2, 'the office reads QA findings');
select t.works($$update public.job_qa_findings set resolved_at = now(), resolved_by = (select id from t.who where name = 'office') where kind = 'small'$$, 'the office ticks a finding off');
select t.fails($$update public.job_qa_findings set resolved_by = (select id from t.who where name = 'owner') where kind = 'small'$$, 'a finding cannot be ticked off in another person''s name');
select t.fails($$update public.job_qa_findings set detail = 'changed' where kind = 'small'$$, 'the office cannot rewrite a finding');
select t.fails($$insert into public.job_qa_findings (company_id, job_id, severity, kind, detail) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'note', 'small', 'made up')$$, 'nobody signed in adds a finding');
select t.fails($$delete from public.job_qa_findings$$, 'nobody signed in deletes findings');
select t.fails($$update public.job_team_qa set renamed = 0$$, 'nobody signed in writes the team QA check');
select t.login('owner');
select t.count_is($$select count(*) from public.job_qa_findings where resolved_at is not null$$, 1, 'the owner reads QA findings');
select t.login('support');
select t.count_is($$select count(*) from public.job_team_qa$$, 0, 'support do not read the team QA check');
select t.count_is($$select count(*) from public.job_qa_findings$$, 0, 'support do not read QA findings');
select t.login('crew');
select t.count_is($$select count(*) from public.job_team_qa$$, 0, 'crew do not read the team QA check');
select t.count_is($$select count(*) from public.job_qa_findings$$, 0, 'crew do not read QA findings');
select t.count_is($$with u as (update public.job_qa_findings set resolved_at = now() returning 1) select count(*) from u$$, 0, 'crew cannot tick findings off');
select t.login('coord');
select t.count_is($$select count(*) from public.job_team_qa$$, 0, 'coordinators do not read the team QA check');
select t.count_is($$select count(*) from public.job_qa_findings$$, 0, 'coordinators do not read QA findings');
select t.login('owner_b');
select t.count_is($$select count(*) from public.job_team_qa$$, 0, 'another company sees no team QA check');
select t.count_is($$select count(*) from public.job_qa_findings$$, 0, 'another company sees no QA findings');
select t.login('anon');
select t.fails($$select count(*) from public.job_team_qa$$, 'anonymous visitors cannot read the team QA check');
select t.fails($$select count(*) from public.job_qa_findings$$, 'anonymous visitors cannot read QA findings');
-- Check the team folders now: the office asks in their own name; only the
-- server writes what the helper answers.
reset role;
insert into public.helper_devices (company_id, name, token_hash, last_seen_at, last_version, nas_mounted, nas_checked_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'Production iMac 2', repeat('c', 64), now(), '1.6.0', false, now());
select t.login('office');
select t.works($$insert into public.helper_run_requests (company_id, job_id, requested_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'office'))$$, 'the office asks for a check of the team folders');
select t.count_is($$select count(*) from public.helper_run_requests where state = 'requested'$$, 1, 'the office reads the request');
select t.fails($$insert into public.helper_run_requests (company_id, job_id, requested_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'owner'))$$, 'a check cannot be asked for in another person''s name');
select t.fails($$insert into public.helper_run_requests (company_id, job_id, requested_by, state) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'office'), 'finished')$$, 'a request cannot be added already finished');
select t.fails($$update public.helper_run_requests set state = 'finished'$$, 'nobody signed in writes how a check ended');
select t.fails($$delete from public.helper_run_requests$$, 'nobody signed in deletes a request');
select t.count_is($$select count(*) from public.helper_status() where nas_mounted = false and last_version = '1.6.0'$$, 1, 'the office reads whether the NAS is mounted');
select t.login('owner');
select t.count_is($$select count(*) from public.helper_run_requests$$, 1, 'the owner reads requests');
select t.login('support');
select t.count_is($$select count(*) from public.helper_run_requests$$, 0, 'support do not read requests');
select t.fails($$insert into public.helper_run_requests (company_id, job_id, requested_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'support'))$$, 'support cannot ask for a check');
select t.count_is($$select count(*) from public.helper_status()$$, 0, 'support do not read the helper''s state');
select t.login('crew');
select t.count_is($$select count(*) from public.helper_run_requests$$, 0, 'crew do not read requests');
select t.fails($$insert into public.helper_run_requests (company_id, job_id, requested_by) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'crew'))$$, 'crew cannot ask for a check');
select t.count_is($$select count(*) from public.helper_status()$$, 0, 'crew do not read the helper''s state');
select t.login('coord');
select t.count_is($$select count(*) from public.helper_run_requests$$, 0, 'coordinators do not read requests');
select t.count_is($$select count(*) from public.helper_status()$$, 0, 'coordinators do not read the helper''s state');
select t.login('owner_b');
select t.count_is($$select count(*) from public.helper_run_requests$$, 0, 'another company sees no requests');
select t.fails($$insert into public.helper_run_requests (company_id, job_id, requested_by) values ('b0000000-0000-0000-0000-00000000000b', '40000000-0000-0000-0000-0000000000a1', (select id from t.who where name = 'owner_b'))$$, 'another company cannot ask for a check of this company''s job');
select t.count_is($$select count(*) from public.helper_status()$$, 0, 'another company does not read this helper''s state');
select t.login('anon');
select t.fails($$select count(*) from public.helper_run_requests$$, 'anonymous visitors cannot read requests');
select t.fails($$select * from public.helper_status()$$, 'anonymous visitors cannot read the helper''s state');
-- Teams board: the server writes counts and file names; the desk roles read
-- them and may change only the typed fields and the done tick.
reset role;
insert into public.job_comp_boards (job_id, company_id, folder, unmatched) values
  ('40000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '27 Job A1', '[{"name": "Stray.jpg", "saved_at": "2026-12-08T15:00:00Z"}]');
insert into public.job_comp_teams (company_id, job_id, name, in_captura, players, coaches, expected, cutouts) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'U10 Blue', true, 12, 2, 14, 15),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'U8 Red', true, 9, 1, 10, 10);
select t.works($$update public.playbook_steps set panel = 'comp_board' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry'$$, 'a step can carry the Teams board');
update public.playbook_steps set panel = null where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry';
select t.login('office');
select t.count_is($$select count(*) from public.job_comp_teams$$, 2, 'the office reads the Teams board');
select t.count_is($$select count(*) from public.job_comp_boards$$, 1, 'the office reads the board''s folder check');
select t.works($$update public.job_comp_teams set done_at = now(), done_by = (select id from t.who where name = 'office'), sponsors = 'Main Street Pizza' where name = 'U8 Red'$$, 'the office ticks a team done and types a sponsor');
select t.fails($$update public.job_comp_teams set done_by = (select id from t.who where name = 'owner') where name = 'U8 Red'$$, 'a team cannot be ticked done in another person''s name');
select t.fails($$update public.job_comp_teams set cutouts = 14 where name = 'U10 Blue'$$, 'the office cannot rewrite a count');
select t.fails($$update public.job_comp_teams set name = 'Renamed' where name = 'U10 Blue'$$, 'the office cannot rename a team');
select t.fails($$insert into public.job_comp_teams (company_id, job_id, name) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Made up')$$, 'nobody signed in adds a team');
select t.fails($$delete from public.job_comp_teams$$, 'nobody signed in deletes a team');
select t.fails($$update public.job_comp_boards set unmatched = '[]'$$, 'nobody signed in writes the folder check');
select t.login('support');
select t.count_is($$select count(*) from public.job_comp_teams where done_at is not null$$, 1, 'support read the Teams board');
select t.works($$update public.job_comp_teams set notes = 'Coach asked for the sponsor logo' where name = 'U10 Blue'$$, 'support type a note on a team');
select t.login('crew');
select t.count_is($$select count(*) from public.job_comp_teams$$, 0, 'crew do not read the Teams board');
select t.count_is($$select count(*) from public.job_comp_boards$$, 0, 'crew do not read the folder check');
select t.count_is($$with u as (update public.job_comp_teams set done_at = now() returning 1) select count(*) from u$$, 0, 'crew cannot tick a team done');
select t.login('coord');
select t.count_is($$select count(*) from public.job_comp_teams$$, 0, 'coordinators do not read the Teams board');
select t.count_is($$select count(*) from public.job_comp_boards$$, 0, 'coordinators do not read the folder check');
select t.login('owner_b');
select t.count_is($$select count(*) from public.job_comp_teams$$, 0, 'another company sees no Teams board');
select t.count_is($$select count(*) from public.job_comp_boards$$, 0, 'another company sees no folder check');
select t.login('anon');
select t.fails($$select count(*) from public.job_comp_teams$$, 'anonymous visitors cannot read the Teams board');
select t.fails($$select count(*) from public.job_comp_boards$$, 'anonymous visitors cannot read the folder check');
-- Composite pictures: only the server writes a row; the desk roles read them.
reset role;
insert into public.job_comp_images (company_id, job_id, name, path, bytes, saved_at) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'U8 Red.jpg', 'a0000000-0000-0000-0000-00000000000a/40000000-0000-0000-0000-0000000000a1/p1.jpg', 240000, '2026-12-08T15:00:00Z');
select t.login('office');
select t.count_is($$select count(*) from public.job_comp_images$$, 1, 'the office reads the composite pictures');
select t.fails($$insert into public.job_comp_images (company_id, job_id, name, path, bytes, saved_at) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Made up.jpg', 'x/y/z.jpg', 1, now())$$, 'nobody signed in adds a composite picture');
select t.fails($$update public.job_comp_images set path = 'elsewhere.jpg'$$, 'nobody signed in points a picture at another file');
select t.fails($$delete from public.job_comp_images$$, 'nobody signed in deletes a composite picture');
select t.login('support');
select t.count_is($$select count(*) from public.job_comp_images$$, 1, 'support read the composite pictures');
select t.login('crew');
select t.count_is($$select count(*) from public.job_comp_images$$, 0, 'crew do not read composite pictures');
select t.login('coord');
select t.count_is($$select count(*) from public.job_comp_images$$, 0, 'coordinators do not read composite pictures');
select t.login('owner_b');
select t.count_is($$select count(*) from public.job_comp_images$$, 0, 'another company sees no composite pictures');
select t.login('anon');
select t.fails($$select count(*) from public.job_comp_images$$, 'anonymous visitors cannot read composite pictures');
-- Composite proofs: the server sends them and records the answer; the desk
-- roles read them and may only close a link, in their own name.
reset role;
insert into public.comp_proofs (id, company_id, job_id, token_hash, recipient_email, expires_at) values
  ('95000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', repeat('a', 64), 'coach@example.com', now() + interval '14 days'),
  ('95000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', repeat('b', 64), 'league@example.com', now() + interval '14 days');
insert into public.comp_proof_items (company_id, proof_id, job_id, team_name, file_name, path) values
  ('a0000000-0000-0000-0000-00000000000a', '95000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-0000000000a1', 'U8 Red', 'U8 Red.jpg', 'a/b/proofs/c/d.jpg');
select t.fails($$insert into public.comp_proofs (company_id, job_id, token_hash, recipient_email, expires_at) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'not-a-hash', 'x@example.com', now())$$, 'a proof keeps only the hash of its link');
select t.fails($$update public.comp_proofs set decision = 'approved' where id = '95000000-0000-0000-0000-0000000000a1'$$, 'an answer always carries when it was given');
select t.login('office');
select t.count_is($$select count(*) from public.comp_proofs$$, 2, 'the office reads the proofs');
select t.count_is($$select count(*) from public.comp_proof_items$$, 1, 'the office reads what a proof holds');
select t.fails($$insert into public.comp_proofs (company_id, job_id, token_hash, recipient_email, expires_at) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', repeat('c', 64), 'x@example.com', now())$$, 'nobody signed in makes a proof by hand');
select t.fails($$update public.comp_proofs set decision = 'approved', decided_at = now()$$, 'nobody signed in answers a proof');
select t.fails($$update public.comp_proofs set recipient_email = 'other@example.com'$$, 'nobody signed in points a proof at another address');
select t.fails($$update public.comp_proofs set expires_at = now() + interval '1 year'$$, 'nobody signed in stretches a link');
select t.fails($$update public.comp_proof_items set note = 'made up'$$, 'nobody signed in writes the recipient''s note');
select t.fails($$delete from public.comp_proofs$$, 'nobody signed in deletes a proof');
select t.fails($$update public.comp_proofs set revoked_at = now(), revoked_by = (select id from t.who where name = 'owner') where id = '95000000-0000-0000-0000-0000000000a1'$$, 'a link cannot be closed in another person''s name');
select t.works($$update public.comp_proofs set revoked_at = now(), revoked_by = (select id from t.who where name = 'office') where id = '95000000-0000-0000-0000-0000000000a1'$$, 'the office closes a proof''s link');
select t.count_is($$with u as (update public.comp_proofs set revoked_at = now(), revoked_by = (select id from t.who where name = 'office') where id = '95000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 0, 'a closed link is not closed again');
select t.login('support');
select t.count_is($$select count(*) from public.comp_proofs where revoked_at is not null$$, 1, 'support read the proofs');
select t.works($$update public.comp_proofs set revoked_at = now(), revoked_by = (select id from t.who where name = 'support') where id = '95000000-0000-0000-0000-0000000000a2'$$, 'support close a proof''s link');
select t.login('crew');
select t.count_is($$select count(*) from public.comp_proofs$$, 0, 'crew do not read proofs');
select t.count_is($$select count(*) from public.comp_proof_items$$, 0, 'crew do not read what a proof holds');
select t.login('coord');
select t.count_is($$select count(*) from public.comp_proofs$$, 0, 'coordinators do not read proofs');
select t.count_is($$select count(*) from public.comp_proof_items$$, 0, 'coordinators do not read what a proof holds');
select t.login('owner_b');
select t.count_is($$select count(*) from public.comp_proofs$$, 0, 'another company sees no proofs');
select t.count_is($$select count(*) from public.comp_proof_items$$, 0, 'another company sees no proof items');
select t.login('anon');
select t.fails($$select count(*) from public.comp_proofs$$, 'anonymous visitors cannot read proofs');
select t.fails($$select count(*) from public.comp_proof_items$$, 'anonymous visitors cannot read proof items');
-- ---------------------------------------------------------------------------
-- Notion sync: the server job adds rows; office reads and decides changes.
-- ---------------------------------------------------------------------------
reset role;
select t.works($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1","name":"Notion League","date":"2027-05-08","start_time":"09:00","status":"Alkit","sports":["Soccer"],"seen":{"date":"2027-05-08"}}'::jsonb)$$, 'a new Notion row becomes a job');
select t.count_is($$select count(*) from public.jobs where notion_page_id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1' and status = 'at_lab' and lab = 'alkit' and sports = '{Soccer}'$$, 1, 'with its status, lab and sport');
select t.works($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1","name":"Notion League","date":"2027-05-08"}'::jsonb)$$, 'the same row can be sent again');
select t.count_is($$select count(*) from public.photo_days d join public.jobs j on j.id = d.job_id where j.notion_page_id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'$$, 1, 'and still makes one photo day');
select t.works($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2","name":"Job A1","date":"2027-05-09","start_time":"09:00"}'::jsonb, '40000000-0000-0000-0000-0000000000a1')$$, 'a row for a job already here becomes a photo day on it');
select t.count_is($$select count(*) from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1' and date = '2027-05-09'$$, 1, 'the photo day is on that job');
select t.count_is($$select count(*) from public.jobs where notion_page_id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2'$$, 0, 'and no second job is made');
select t.fails($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3","name":"No date"}'::jsonb)$$, 'a row with no date does not come in');
select t.fails($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa4","name":"Wrong company","date":"2027-05-09"}'::jsonb, '40000000-0000-0000-0000-0000000000b1')$$, 'a row cannot land on another company''s job');
insert into public.notion_changes (id, company_id, notion_page_id, job_id, photo_day_id, field, old_value, new_value)
select v.id::uuid, r.company_id, r.notion_page_id, r.job_id, r.photo_day_id, v.field, v.old_value, v.new_value
from public.notion_job_rows r,
     (values ('94000000-0000-0000-0000-0000000000a1', 'start_time', '09:00', '10:30'),
             ('94000000-0000-0000-0000-0000000000a2', 'date', '2027-05-09', '2027-05-16'),
             ('94000000-0000-0000-0000-0000000000a3', 'status', 'Planning', 'Marco'),
             ('94000000-0000-0000-0000-0000000000a4', 'city', null, 'Harleysville')) v(id, field, old_value, new_value)
where r.notion_page_id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2';

select t.login('office');
select t.count_is($$select count(*) from public.notion_job_rows$$, 2, 'office reads the Notion rows');
select t.count_is($$select count(*) from public.notion_changes where status = 'pending'$$, 4, 'office reads the changes waiting');
select t.fails($$insert into public.notion_job_rows (company_id, notion_page_id) values ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9')$$, 'office cannot write Notion rows');
select t.fails($$update public.notion_changes set status = 'accepted'$$, 'a change is decided only through its function');
select t.fails($$select public.notion_add_row('a0000000-0000-0000-0000-00000000000a', '{"page_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5","name":"By hand","date":"2027-05-09"}'::jsonb)$$, 'a signed-in person cannot run the server''s add');
select t.works($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a1', true)$$, 'office accepts a new start time');
select t.count_is($$select count(*) from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1' and date = '2027-05-09' and start_time = '10:30'$$, 1, 'the photo day takes the new time');
select t.fails($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a1', true)$$, 'a change is decided once');
select t.fails($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a2', true)$$, 'a new date is not written from this list');
select t.count_is($$select count(*) from public.photo_days where job_id = '40000000-0000-0000-0000-0000000000a1' and date = '2027-05-16'$$, 0, 'the date did not move');
select t.works($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a2', false)$$, 'office dismisses the date change');
select t.works($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a3', true)$$, 'office accepts a new status');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and status = 'at_lab' and lab = 'marco'$$, 1, 'the job takes the status and lab');
select t.count_is($$select count(*) from public.notion_changes where decided_by = '10000000-0000-0000-0000-000000000003'$$, 3, 'each decision carries who made it');
select t.login('support');
select t.count_is($$select count(*) from public.notion_job_rows$$, 0, 'support does not read Notion rows');
select t.count_is($$select count(*) from public.notion_changes$$, 0, 'support does not read Notion changes');
select t.fails($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a4', true)$$, 'support cannot decide a change');
select t.login('crew');
select t.count_is($$select count(*) from public.notion_changes$$, 0, 'crew do not read Notion changes');
select t.login('coord');
select t.count_is($$select count(*) from public.notion_job_rows$$, 0, 'coordinators do not read Notion rows');
select t.count_is($$select count(*) from public.notion_changes$$, 0, 'coordinators do not read Notion changes');
select t.login('owner_b');
select t.count_is($$select count(*) from public.notion_job_rows$$, 0, 'another company sees no Notion rows');
select t.count_is($$select count(*) from public.notion_changes$$, 0, 'another company sees no Notion changes');
select t.fails($$select public.notion_change_decide('94000000-0000-0000-0000-0000000000a4', true)$$, 'another company cannot decide a change');
select t.login('anon');
select t.fails($$select count(*) from public.notion_job_rows$$, 'anonymous visitors cannot read Notion rows');
select t.fails($$select count(*) from public.notion_changes$$, 'anonymous visitors cannot read Notion changes');

-- ---------------------------------------------------------------------------
-- The chase reads replies
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claim.sub', '', true);
-- Two jobs being planned for one contact, each with a chase email sent, and a
-- third whose chase was only drafted.
insert into public.jobs (id, company_id, org_id, name, status) values
  ('4c000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Chase job 1', 'planning'),
  ('4c000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Chase job 2', 'planning'),
  ('4c000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', 'Chase job 3', 'planning');
insert into public.photo_days (company_id, job_id, date)
  select 'a0000000-0000-0000-0000-00000000000a', id, current_date + 30 from public.jobs where id::text like '4c000000-%';
insert into public.contacts (id, company_id, full_name, email) values
  ('3c000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'Two Jobs', 'Two.Jobs@test.invalid; second@test.invalid'),
  ('3c000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'One Job', 'one.job@test.invalid'),
  ('3c000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'Drafted Only', 'drafted@test.invalid');
insert into public.job_contacts (job_id, contact_id, company_id) values
  ('4c000000-0000-0000-0000-0000000000a1', '3c000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a'),
  ('4c000000-0000-0000-0000-0000000000a2', '3c000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a'),
  ('4c000000-0000-0000-0000-0000000000a2', '3c000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a'),
  ('4c000000-0000-0000-0000-0000000000a3', '3c000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a');
insert into public.agent_actions (id, company_id, action_type_key, actor_kind, status, draft) values
  ('7c000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'sent', '{"subject": "S", "body": "B"}'),
  ('7c000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'sent', '{"subject": "S", "body": "B"}'),
  ('7c000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'chase.request', 'system', 'proposed', '{"subject": "S", "body": "B"}');
insert into public.clock_log (company_id, key, kind, job_id, outcome, action_id, run_on) values
  ('a0000000-0000-0000-0000-00000000000a', 'chase:4c1:request', 'chase.request', '4c000000-0000-0000-0000-0000000000a1', 'queued', '7c000000-0000-0000-0000-0000000000a1', current_date),
  ('a0000000-0000-0000-0000-00000000000a', 'chase:4c2:request', 'chase.request', '4c000000-0000-0000-0000-0000000000a2', 'queued', '7c000000-0000-0000-0000-0000000000a2', current_date),
  ('a0000000-0000-0000-0000-00000000000a', 'chase:4c3:request', 'chase.request', '4c000000-0000-0000-0000-0000000000a3', 'queued', '7c000000-0000-0000-0000-0000000000a3', current_date);
insert into public.support_conversations (id, company_id, mailbox, gmail_thread_id, subject, customer_email) values
  ('cc000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-c1', 'Re: roster', 'two.jobs@test.invalid'),
  ('cc000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-c2', 'Re: roster', 'one.job@test.invalid');
insert into public.support_messages (id, company_id, conversation_id, direction, gmail_message_id, from_address, body_text, attachments) values
  ('ec000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'cc000000-0000-0000-0000-0000000000a1', 'in', 'msg-c1', 'two.jobs@test.invalid', 'By Friday.', '[]'),
  ('ec000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'cc000000-0000-0000-0000-0000000000a2', 'in', 'msg-c2', 'One.Job@test.invalid', 'Attached.', '[{"part": "1", "name": "r.csv", "type": "text/csv", "size": 900, "inline": false}]'),
  ('ec000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'cc000000-0000-0000-0000-0000000000a2', 'in', 'msg-c3', 'drafted@test.invalid', 'Hello.', '[]'),
  ('ec000000-0000-0000-0000-0000000000a4', 'a0000000-0000-0000-0000-00000000000a', 'cc000000-0000-0000-0000-0000000000a2', 'in', 'msg-c4', 'one.job@test.invalid', 'Not looked at yet.', null),
  ('ec000000-0000-0000-0000-0000000000a5', 'a0000000-0000-0000-0000-00000000000a', 'cc000000-0000-0000-0000-0000000000a2', 'out', 'msg-c5', 'help@test.invalid', 'Our reply.', '[]');

select t.login('owner');
select t.fails($$select public.chase_replies_scan('a0000000-0000-0000-0000-00000000000a', current_date)$$, 'even the owner cannot run the reply scan');
select t.fails($$select public.chase_read_begin('a0000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-0000000000a1')$$, 'nor start a reply reading');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select t.count_is($$select public.chase_replies_scan('a0000000-0000-0000-0000-00000000000a', current_date)$$, 2, 'the scan finds replies from contacts whose job has a chase email sent');
select t.count_is($$select public.chase_replies_scan('a0000000-0000-0000-0000-00000000000a', current_date)$$, 0, 'and finds each one once');
select t.count_is($$select count(*) from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1' and job_id is null and cardinality(candidate_job_ids) = 2 and file_status = 'none'$$, 1, 'a contact on two open jobs is left for a person to place');
select t.count_is($$select count(*) from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a2' and job_id = '4c000000-0000-0000-0000-0000000000a2' and file_status = 'pending'$$, 1, 'a contact on one open job is placed, with files to file');
select t.count_is($$select count(*) from public.support_conversations where id = 'cc000000-0000-0000-0000-0000000000a2' and job_id = '4c000000-0000-0000-0000-0000000000a2' and organization_id is not null$$, 1, 'and the conversation is tied to the job');
select t.count_is($$select count(*) from public.chase_replies where message_id in ('ec000000-0000-0000-0000-0000000000a3', 'ec000000-0000-0000-0000-0000000000a4', 'ec000000-0000-0000-0000-0000000000a5')$$, 0, 'a drafted-only chase, an unchecked message and our own mail are left alone');
select t.count_is($$select count(*) from (select public.chase_read_begin('a0000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-0000000000a1') as b) x where (b ? 'run_id') or (b ? 'stop')$$, 1, 'the server starts a reading, or is told the cap stops it');
update public.chase_replies set read_status = 'done', promised_date = current_date + 2, promised_quote = 'By Friday', suggestion = 'suggested'
  where message_id = 'ec000000-0000-0000-0000-0000000000a1';
insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, source, source_ref) values
  ('a0000000-0000-0000-0000-00000000000a', '4c000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a/4c000000-0000-0000-0000-0000000000a2/email/r.csv', 'r.csv', 'text/csv', 900, 'email', 'gmail:msg-c2:1');
select t.fails($$insert into public.roster_files (company_id, job_id, storage_path, file_name, mime_type, size_bytes, source, source_ref) values ('a0000000-0000-0000-0000-00000000000a', '4c000000-0000-0000-0000-0000000000a2', 'x', 'r.csv', 'text/csv', 900, 'email', 'gmail:msg-c2:1')$$, 'one emailed attachment is filed once');

select t.login('support');
select t.count_is($$select count(*) from public.chase_replies$$, 3, 'support reads the replies');
select t.fails($$select public.chase_snooze_accept('e1000000-0000-0000-0000-0000000000a1')$$, 'support cannot snooze reminders');
select t.fails($$select public.chase_suggestion_dismiss('e1000000-0000-0000-0000-0000000000a1')$$, 'support cannot dismiss a suggestion');
select t.fails($$select public.chase_reply_assign((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'), '4c000000-0000-0000-0000-0000000000a1')$$, 'support cannot place a reply');
select t.login('coord');
select t.fails($$select public.chase_snooze_accept('e1000000-0000-0000-0000-0000000000a1')$$, 'a coordinator cannot snooze reminders');
select t.login('owner_b');
select t.fails($$select public.chase_snooze_accept('e1000000-0000-0000-0000-0000000000a1')$$, 'another company cannot accept a suggestion');
select t.fails($$select public.chase_snooze_clear('4c000000-0000-0000-0000-0000000000a1')$$, 'another company cannot touch a snooze');

select t.login('office');
select t.fails($$update public.chase_replies set suggestion = 'accepted'$$, 'nobody writes a reply row directly');
select t.fails($$select public.chase_snooze_accept((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'))$$, 'a reply with no job cannot be accepted');
select t.fails($$select public.chase_reply_assign((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'), '40000000-0000-0000-0000-0000000000a1')$$, 'a reply cannot be placed on a job the contact is not on');
select t.works($$select public.chase_reply_assign((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'), '4c000000-0000-0000-0000-0000000000a1')$$, 'the office places the reply on a job');
select t.fails($$select public.chase_reply_assign((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'), '4c000000-0000-0000-0000-0000000000a2')$$, 'a placed reply cannot be moved');
select t.count_is($$select count(*) from (select public.chase_snooze_accept((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1')) as d) x where d = current_date + 2$$, 1, 'the office accepts the snooze');
select t.count_is($$select count(*) from public.jobs where id = '4c000000-0000-0000-0000-0000000000a1' and chase_snoozed_until = current_date + 2 and chase_snoozed_by = auth.uid()$$, 1, 'the job is snoozed through the promised date');
select t.fails($$select public.chase_snooze_accept((select id from public.chase_replies where message_id = 'ec000000-0000-0000-0000-0000000000a1'))$$, 'a suggestion is accepted once');
select t.works($$select public.chase_suggestion_dismiss('e1000000-0000-0000-0000-0000000000a1')$$, 'the office dismisses a suggestion');
select t.count_is($$select count(*) from public.jobs where id = '40000000-0000-0000-0000-0000000000a1' and chase_snoozed_until is not null$$, 0, 'a dismissed suggestion snoozes nothing');

-- The clock leaves a snoozed job alone, and picks it up the day after.
reset role;
select set_config('request.jwt.claim.sub', '', true);
delete from public.clock_log where key in ('chase:4c1:request', 'chase:4c2:request');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date)) e where e ->> 'job_id' = '4c000000-0000-0000-0000-0000000000a1'$$, 0, 'no chase step is due for a snoozed job');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date)) e where e ->> 'job_id' = '4c000000-0000-0000-0000-0000000000a2' and e ->> 'kind' like 'chase.%'$$, 1, 'while the job that is not snoozed is chased');
select t.count_is($$select count(*) from jsonb_array_elements(public.clock_due('a0000000-0000-0000-0000-00000000000a', current_date + 3)) e where e ->> 'job_id' = '4c000000-0000-0000-0000-0000000000a1' and e ->> 'kind' like 'chase.%'$$, 1, 'the chase picks up the day after the promised date');
select t.login('office');
select t.works($$select public.chase_snooze_clear('4c000000-0000-0000-0000-0000000000a1')$$, 'the office starts reminders again');
select t.fails($$select public.chase_snooze_clear('4c000000-0000-0000-0000-0000000000a1')$$, 'a job that is not snoozed has nothing to clear');

-- ---------------------------------------------------------------------------
-- Support desk filing: the observations are the server's; a person's choice
-- of category wins.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claim.sub', '', true);
update public.support_conversations set category = null, category_by = null where id = 'c0000000-0000-0000-0000-0000000000a1';
update public.job_links set captura_gallery_id = 123 where job_id = '40000000-0000-0000-0000-0000000000a1';
update public.support_conversations set job_id = null, organization_id = null where id = 'c0000000-0000-0000-0000-0000000000a1';
select t.works($$select public.support_file_finish('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'Order status', 'upset', '{90000002,abc,90000002}')$$, 'the server files a conversation');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and category = 'Order status' and category_by = 'ai' and sentiment = 'upset' and order_numbers = '{90000002}' and file_status = 'done' and filed_at is not null$$, 1, 'the category, sentiment and order numbers are recorded');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and job_id = '40000000-0000-0000-0000-0000000000a1' and organization_id is not null$$, 1, 'orders that point at one job tie the conversation to it');
select t.count_is($$select count(*) from public.agent_runs r where r.trigger = 'support_file'$$, 0, 'nothing is spent with no cap set');
select t.count_is($$select count(*) from (select public.support_file_begin('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1') as b) x where b ? 'stop' or b ? 'run_id'$$, 1, 'filing asks the spending cap first');
select t.login('support');
select t.count_is($$select count(*) from public.captura_orders$$, 0, 'support still cannot read the order ledger');
select t.count_is($$select count(*) from public.support_conversation_orders('c0000000-0000-0000-0000-0000000000a1') where order_id = 90000002 and source = 'written' and job_name is not null$$, 1, 'support sees the order the customer wrote');
select t.count_is($$select count(*) from public.support_conversation_orders('c0000000-0000-0000-0000-0000000000a1') where order_id = 90000001 and source = 'address'$$, 1, 'and the order bought with the customer''s address');
select t.fails($$select * from public.support_conversation_orders('c0000000-0000-0000-0000-0000000000b1')$$, 'not the orders of another company''s conversation');
select t.fails($$select public.support_file_finish('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'Other', 'neutral', '{}')$$, 'people cannot file as the server');
select t.fails($$select public.support_file_begin('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1')$$, 'people cannot start a filing run');
select t.fails($$update public.support_conversations set sentiment = 'positive' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'people cannot write the sentiment');
select t.fails($$update public.support_conversations set order_numbers = '{1234}' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'people cannot write the order numbers');
select t.works($$update public.support_conversations set category = 'Refund or cancel', category_by = 'ai' where id = 'c0000000-0000-0000-0000-0000000000a1'$$, 'support changes the category');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and category = 'Refund or cancel' and category_by = 'person'$$, 1, 'which is recorded as a person''s choice');
select t.login('crew');
select t.fails($$select * from public.support_conversation_orders('c0000000-0000-0000-0000-0000000000a1')$$, 'crew cannot see a conversation''s orders');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select public.support_file_finish('a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-0000000000a1', 'Order status', 'neutral', '{}');
select t.count_is($$select count(*) from public.support_conversations where id = 'c0000000-0000-0000-0000-0000000000a1' and category = 'Refund or cancel' and category_by = 'person' and sentiment = 'neutral'$$, 1, 'the server never changes a person''s category');

-- ---------------------------------------------------------------------------
-- Blocked senders: the desk blocks and unblocks; conversations are hidden,
-- never deleted.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.support_conversations (id, company_id, mailbox, gmail_thread_id, subject, customer_email) values
  ('cb000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-blk1', 'Grow your business', 'sales@promo.invalid'),
  ('cb000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-blk2', 'Last chance', 'deals@promo.invalid'),
  ('cb000000-0000-0000-0000-0000000000a3', 'a0000000-0000-0000-0000-00000000000a', 'help@test.invalid', 'thread-blk3', 'Question', 'parent@gmail.com');
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'mail.mailboxes', '["help@test.invalid"]')
  on conflict (company_id, key) do update set value = excluded.value;
select t.login('crew');
select t.fails($$select public.support_block_sender('cb000000-0000-0000-0000-0000000000a1', 'address')$$, 'crew cannot block a sender');
select t.login('owner_b');
select t.fails($$select public.support_block_sender('cb000000-0000-0000-0000-0000000000a1', 'address')$$, 'another company cannot block this sender');
select t.login('support');
select t.fails($$insert into public.support_blocked_senders (company_id, kind, value) values ('a0000000-0000-0000-0000-00000000000a', 'address', 'x@y.invalid')$$, 'a block is not written by hand');
select t.fails($$update public.support_conversations set blocked_at = now() where id = 'cb000000-0000-0000-0000-0000000000a1'$$, 'a conversation is not hidden by hand');
select t.fails($$select public.support_block_sender('cb000000-0000-0000-0000-0000000000a3', 'domain')$$, 'a public mail domain cannot be blocked');
select t.fails($$select public.support_block_sender('c0000000-0000-0000-0000-0000000000a1', 'domain')$$, 'the company''s own domain cannot be blocked');
select t.count_is($$select count(*) from (select public.support_block_sender('cb000000-0000-0000-0000-0000000000a1', 'address') as n) x where n = 1$$, 1, 'support blocks one address');
select t.count_is($$select count(*) from public.support_conversations where id = 'cb000000-0000-0000-0000-0000000000a1' and blocked_at is not null and status = 'closed'$$, 1, 'its conversation is closed and hidden');
select t.count_is($$select count(*) from public.support_conversations where id = 'cb000000-0000-0000-0000-0000000000a2' and blocked_at is null$$, 1, 'another address at the domain is untouched');
select t.count_is($$select count(*) from (select public.support_block_sender('cb000000-0000-0000-0000-0000000000a2', 'domain') as n) x where n = 1$$, 1, 'support blocks the whole domain');
select t.count_is($$select count(*) from public.support_blocked_senders where blocked_by = auth.uid()$$, 2, 'the list shows who blocked what');
select t.count_is($$select count(*) from (select public.support_unblock_sender((select id from public.support_blocked_senders where kind = 'address')) as n) x where n = 0$$, 1, 'lifting the address block shows nothing while the domain is blocked');
select t.count_is($$select count(*) from (select public.support_unblock_sender((select id from public.support_blocked_senders where kind = 'domain')) as n) x where n = 2$$, 1, 'lifting the domain block brings both back');
select t.count_is($$select count(*) from public.support_conversations where id in ('cb000000-0000-0000-0000-0000000000a1', 'cb000000-0000-0000-0000-0000000000a2') and blocked_at is null and status = 'closed'$$, 2, 'they come back closed');
select t.fails($$delete from public.support_blocked_senders$$, 'a block is not deleted by hand');

-- Email signatures live on the profile: yours to change, or an owner's or admin's.
select t.login('support');
select t.count_is($$with u as (update public.profiles set signature_html = '<div>Sam</div>' where id = auth.uid() returning 1) select count(*) from u$$, 1, 'support saves their own signature');
select t.count_is($$with u as (update public.profiles set signature_html = '<div>x</div>' where id <> auth.uid() returning 1) select count(*) from u$$, 0, 'support cannot change another person''s signature');
select t.fails($$update public.profiles set signature_html = repeat('x', 9000) where id = auth.uid()$$, 'a signature has a length limit');
select t.login('admin');
select t.count_is($$with u as (update public.profiles set signature_html = '<div>Team</div>' where id = '10000000-0000-0000-0000-000000000004' returning 1) select count(*) from u$$, 1, 'an admin sets a team member''s signature');
-- Crew sign-in mail (invite and reset links, emailed codes) belongs to the server alone.
reset role;
insert into public.crew_signin_mail (company_id, crew_member_id, kind, token_hash, expires_at)
  select company_id, id, 'invite', 'signin-hash-1', now() + interval '7 days' from public.crew_members where full_name = 'Crew A';
select t.login('owner');
select t.fails($$select count(*) from public.crew_signin_mail$$, 'the owner cannot read sign-in links');
select t.login('office');
select t.fails($$insert into public.crew_signin_mail (company_id, crew_member_id, kind) select company_id, id, 'code' from public.crew_members limit 1$$, 'office cannot write sign-in mail rows');
select t.login('crew');
select t.fails($$select count(*) from public.crew_signin_mail$$, 'crew cannot read sign-in links');
select t.fails($$update public.crew_signin_mail set used_at = null$$, 'crew cannot reopen a used link');
select t.count_is($$with u as (update public.crew_members set login_invited_at = now() returning 1) select count(*) from u$$, 0, 'crew cannot mark themselves invited');
select t.login('anon');
select t.fails($$select count(*) from public.crew_signin_mail$$, 'anon cannot read sign-in links');
reset role;
select t.fails($$insert into public.crew_signin_mail (company_id, crew_member_id, kind) select company_id, id, 'invite' from public.crew_members limit 1$$, 'a link row needs its hash and an end date');
-- Notices are for the office: a task given to someone who is crew only writes none.
select t.login('office');
select t.works($$insert into public.tasks (company_id, title, assignee_id) select 'a0000000-0000-0000-0000-00000000000a', 'Bring the spare backdrop', id from t.who where name = 'crew'$$, 'office gives a crew member a task');
reset role;
select t.count_is($$select count(*) from public.notices n join t.who w on w.id = n.profile_id where w.name = 'crew'$$, 0, 'crew get no notices');
select t.count_is($$select count(*) from public.notices n where not exists (select 1 from public.profile_roles r where r.profile_id = n.profile_id and r.role in ('owner', 'admin', 'office', 'support'))$$, 0, 'every notice belongs to someone in the office');
-- The name on the team photo and the sponsor: one value on the schedule's
-- team and the board's team, linked by name; locked for the coordinator once
-- the composite is done.
reset role;
insert into public.teams (id, company_id, job_id, name, division, sponsor, source) values
  ('70000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Comets', 'U9', 'Corner Deli', 'roster'),
  ('70000000-0000-0000-0000-0000000000c2', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'AA', 'U11', null, 'roster'),
  ('70000000-0000-0000-0000-0000000000c3', 'a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'AA', 'U12', null, 'roster');
insert into public.job_comp_teams (company_id, job_id, name, in_captura, graphic_name) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'U9 - Comets', true, 'The Comets'),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'AA', true, null),
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'U12-AA', true, null);
select t.count_is($$select count(*) from public.job_comp_teams where name = 'U9 - Comets' and team_id = '70000000-0000-0000-0000-0000000000c1' and sponsors = 'Corner Deli'$$, 1, 'a board team finds its schedule team and takes its sponsor');
select t.count_is($$select count(*) from public.teams where id = '70000000-0000-0000-0000-0000000000c1' and graphic_name = 'The Comets'$$, 1, 'a name typed on the board reaches the schedule team');
select t.count_is($$select count(*) from public.job_comp_teams where name = 'AA' and team_id is not null$$, 0, 'a bare name shared by two divisions is not guessed at');
select t.count_is($$select count(*) from public.job_comp_teams where name = 'U12-AA' and team_id = '70000000-0000-0000-0000-0000000000c3'$$, 1, 'division and name match whatever the punctuation');
select t.login('coord');
select t.works($$update public.teams set graphic_name = 'Comets 9U', sponsor = 'Corner Deli and Bakery' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'coordinator sets the name on the team photo and the sponsor');
select t.fails($$update public.teams set names_locked_at = null, tc_number = '9' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'coordinator cannot touch the lock or the team card number');
select t.fails($$insert into public.teams (company_id, job_id, name, source, names_locked_at) values ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a1', 'Locked from birth', 'coordinator', now())$$, 'coordinator cannot add a team that is already locked');
reset role;
select t.count_is($$select count(*) from public.job_comp_teams where name = 'U9 - Comets' and graphic_name = 'Comets 9U' and sponsors = 'Corner Deli and Bakery'$$, 1, 'what the coordinator typed shows on the board');
select t.login('support');
select t.works($$update public.job_comp_teams set sponsors = 'Corner Deli', done_at = now(), done_by = (select id from t.who where name = 'support') where name = 'U9 - Comets'$$, 'support correct the sponsor and tick the team done');
reset role;
select t.count_is($$select count(*) from public.teams where id = '70000000-0000-0000-0000-0000000000c1' and sponsor = 'Corner Deli' and names_locked_at is not null$$, 1, 'the board''s change and the lock reach the schedule team');
select t.login('coord');
select t.fails($$update public.teams set graphic_name = 'Too late' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'coordinator cannot rename the team photo once the composite is done');
select t.fails($$update public.teams set sponsor = 'Too late' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'coordinator cannot change the sponsor once the composite is done');
select t.works($$update public.teams set coach_name = 'Sam Lee' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'coordinator can still change the coach');
select t.login('office');
select t.works($$update public.teams set graphic_name = 'Comets' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'the office can change a locked name');
select t.works($$update public.job_comp_teams set done_at = null, done_by = null where name = 'U9 - Comets'$$, 'the office takes the tick back');
select t.login('coord');
select t.works($$update public.teams set graphic_name = 'Comets!' where id = '70000000-0000-0000-0000-0000000000c1'$$, 'with the tick gone the coordinator can change the name again');
select t.works($$update public.teams set division = 'U13' where id = '70000000-0000-0000-0000-0000000000c3'$$, 'coordinator moves a team to another division');
reset role;
select t.count_is($$select count(*) from public.job_comp_teams where name = 'U9 - Comets' and graphic_name = 'Comets!'$$, 1, 'the board shows the coordinator''s later change');
reset role;

-- ---------------------------------------------------------------------------
-- Copy blocks: wording shown under a production step, kept by owner and admin
-- ---------------------------------------------------------------------------
select t.login('office');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', 'Office block', 'x')$$, 'the office cannot add a copy block');
select t.count_is($$with u as (update public.copy_blocks set body = 'changed' returning 1) select count(*) from u$$, 0, 'the office cannot change a copy block');
select t.count_is($$with d as (delete from public.copy_blocks returning 1) select count(*) from d$$, 0, 'the office cannot remove a copy block');
select t.count_is($$with u as (update public.playbook_steps set copy_block_id = '95000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 0, 'the office cannot choose a step''s copy block');
select t.works($$update public.jobs set coupon = 'RIVER10', coupon_expires_on = '2027-01-15' where id = '40000000-0000-0000-0000-0000000000a1'$$, 'the office sets a job''s coupon code and expiry date');
select t.login('support');
select t.count_is($$with u as (update public.jobs set coupon_expires_on = '2027-02-01' where id = '40000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from u$$, 0, 'support cannot change a coupon''s expiry date');
select t.login('crew');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', 'Crew block', 'x')$$, 'crew cannot add a copy block');
select t.login('coord');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', 'Coord block', 'x')$$, 'a coordinator cannot add a copy block');
select t.login('anon');
select t.fails($$select count(*) from public.copy_blocks$$, 'anonymous visitors cannot read copy blocks');
select t.login('admin');
select t.works($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', 'Lab note', 'Order for [JOB]')$$, 'an admin adds a copy block');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', ' lab NOTE', 'x')$$, 'two copy blocks cannot share a name');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('a0000000-0000-0000-0000-00000000000a', 'Empty', '  ')$$, 'a copy block needs some wording');
select t.fails($$insert into public.copy_blocks (company_id, name, body) values ('b0000000-0000-0000-0000-00000000000b', 'Sneaky', 'x')$$, 'an admin cannot add a copy block to another company');
select t.works($$update public.playbook_steps set copy_block_id = '95000000-0000-0000-0000-0000000000a1' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry'$$, 'an admin shows a copy block under a step');
select t.fails($$update public.playbook_steps set copy_block_id = '95000000-0000-0000-0000-0000000000b1' where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry'$$, 'a step cannot show another company''s copy block');
select t.works($$update public.copy_blocks set body = '<p>[COUPONCODE] until [DATE]</p>' where id = '95000000-0000-0000-0000-0000000000a1'$$, 'an admin changes the wording');
select t.login('owner');
select t.count_is($$with d as (delete from public.copy_blocks where id = '95000000-0000-0000-0000-0000000000a1' returning 1) select count(*) from d$$, 1, 'the owner removes a copy block');
select t.count_is($$select count(*) from public.playbook_steps where playbook_id = '50000000-0000-0000-0000-0000000000a2' and name = 'Data entry' and copy_block_id is null$$, 1, 'and the step that showed it lets go');
reset role;
-- ---------------------------------------------------------------------------
-- The owner's morning brief: owner and admin read it, the server writes it,
-- and an owner or admin may ask for today's to be written again
-- ---------------------------------------------------------------------------
select t.login('office');
select t.fails($$insert into public.owner_briefs (company_id, brief_date, style, headline, body) values ('a0000000-0000-0000-0000-00000000000a', '2026-03-02', 'newsletter', 'Mine', 'x')$$, 'nobody writes a brief into the table by hand');
select t.fails($$select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'))$$, 'the office cannot ask for a brief');
select t.fails($$select public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', '2026-03-02')$$, 'a signed-in person cannot call the daily job''s door');
select t.fails($$select * from public.order_daily_totals_for('a0000000-0000-0000-0000-00000000000a', '2026-01-01', '2026-12-31')$$, 'nor read another door''s order totals');
select t.login('crew');
select t.fails($$select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'))$$, 'crew cannot ask for a brief');
select t.login('coord');
select t.fails($$select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'))$$, 'a coordinator cannot ask for a brief');
select t.login('anon');
select t.fails($$select count(*) from public.owner_briefs$$, 'anonymous visitors cannot read briefs');
select t.login('admin');
select t.fails($$update public.owner_briefs set headline = 'Edited'$$, 'an admin cannot edit a brief');
select t.fails($$delete from public.owner_briefs$$, 'or remove one');
select t.works($$insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'agent.daily_budget_usd', '50') on conflict (company_id, key) do update set value = excluded.value$$, 'an admin raises the daily cap');
select t.fails($$select public.owner_brief_begin('2026-03-01')$$, 'only today''s brief can be written again');
reset role;
select set_config('request.jwt.claim.sub', '', true);
-- The daily job.
select t.count_is($$select count(*) from (select public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', '2026-03-02') as r) s where r ->> 'stop' = 'off'$$, 1, 'the daily job writes nothing for a company with no brief setting');
insert into public.settings (company_id, key, value) values ('a0000000-0000-0000-0000-00000000000a', 'brief.enabled', 'false');
select t.count_is($$select count(*) from (select public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', '2026-03-02') as r) s where r ->> 'stop' = 'off'$$, 1, 'the daily job writes nothing while the brief is switched off');
update public.settings set value = 'true' where company_id = 'a0000000-0000-0000-0000-00000000000a' and key = 'brief.enabled';
select t.count_is($$select count(*) from (select public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', '2026-03-01') as r) s where r ->> 'stop' = 'done'$$, 1, 'the daily job does not write a day twice');
select t.fails($$select public.owner_brief_finish_server('a0000000-0000-0000-0000-00000000000a', (public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) ->> 'run_id')::uuid, true, (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), 'newsletter', 'Hi', 'Body', '{}', 'm', 10, 10, 9, null)$$, 'a brief cannot record an absurd cost');
select t.works($$select public.owner_brief_finish_server('a0000000-0000-0000-0000-00000000000a', (public.owner_brief_begin_server('a0000000-0000-0000-0000-00000000000a', (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) ->> 'run_id')::uuid, true, (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), 'newsletter', 'Good morning', 'Two things today.', '{"today":"x"}', 'm', 900, 300, 0.002, null)$$, 'the daily job writes today''s brief');
select t.count_is($$select count(*) from public.owner_briefs where company_id = 'a0000000-0000-0000-0000-00000000000a' and brief_date = (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a') and version = 1 and asked_by is null and cost_usd = 0.002$$, 1, 'it is version 1, with its cost');
select t.count_is($$select count(*) from public.agent_runs where company_id = 'a0000000-0000-0000-0000-00000000000a' and trigger = 'owner_brief' and status = 'succeeded' and cost_usd = 0.002$$, 1, 'and its run counts toward the spending cap');
-- Writing it again.
select t.login('owner');
select t.count_is($$select count(*) from (select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) as r) s where r ->> 'run_id' is not null$$, 1, 'the owner asks for today''s brief again');
select t.count_is($$select count(*) from (select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) as r) s where r ->> 'stop' = 'busy'$$, 1, 'one writing at a time');
select t.login('admin');
select t.fails($$select public.owner_brief_finish((select id from public.agent_runs where trigger = 'owner_brief' and status = 'running'), true, (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), 'bullets', 'Not mine', 'x', '{}', 'm', 1, 1, 0.001, null)$$, 'an admin cannot close the owner''s writing');
select t.login('owner');
select t.works($$select public.owner_brief_finish((select id from public.agent_runs where trigger = 'owner_brief' and status = 'running'), true, (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), 'bullets', 'Quick hits', '- One thing', '{}', 'm', 900, 200, 0.001, null)$$, 'the owner''s second version is saved');
select t.count_is($$select count(*) from public.owner_briefs where brief_date = (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a') and version = 2 and style = 'bullets' and asked_by = '10000000-0000-0000-0000-000000000001'$$, 1, 'as version 2, and the first is kept');
select t.works($$select public.owner_brief_finish((public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) ->> 'run_id')::uuid, false, (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), 'bullets', null, null, null, 'm', 0, 0, 0, 'api 500')$$, 'a failed writing is recorded and saves no brief');
select t.count_is($$select count(*) from public.owner_briefs where brief_date = (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')$$, 2, 'so the day still has two versions');
reset role;
insert into public.owner_briefs (company_id, brief_date, version, style, headline, body)
select 'a0000000-0000-0000-0000-00000000000a', (select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a'), g, 'newsletter', 'v', 'b' from generate_series(3, 6) g;
select t.login('owner');
select t.count_is($$select count(*) from (select public.owner_brief_begin((select (now() at time zone time_zone)::date from public.companies where id = 'a0000000-0000-0000-0000-00000000000a')) as r) s where r ->> 'stop' = 'limit'$$, 1, 'a day holds six versions and no more');
select t.login('owner_b');
select t.count_is($$select count(*) from public.owner_briefs$$, 0, 'another company''s owner sees none of them');
reset role;
-- Contacts on jobs and merging two records of one person.
insert into public.contacts (id, company_id, full_name, email, phone, notion_page_id) values
  ('3f000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'Pat Keeper', null, '215-555-0100', 'notion-keep'),
  ('3f000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'Patricia Keeper', 'pat@test.invalid', '(215) 555-0100', 'notion-other');
insert into public.organization_contacts (company_id, org_id, contact_id, role, is_primary, ended_on) values
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', '3f000000-0000-0000-0000-000000000001', null, false, '2026-01-01'),
  ('a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', '3f000000-0000-0000-0000-000000000002', 'President', false, null);
insert into public.job_contacts (job_id, contact_id, company_id, is_primary, gets_email) values
  ('40000000-0000-0000-0000-0000000000a1', '3f000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', false, false),
  ('40000000-0000-0000-0000-0000000000a1', '3f000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', false, true),
  ('40000000-0000-0000-0000-0000000000a2', '3f000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', true, true);
insert into public.portal_links (company_id, job_id, contact_id, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-0000000000a2', '3f000000-0000-0000-0000-000000000002', 'hash-merge', now() + interval '30 days');
select t.login('support');
select t.fails($$select public.merge_contacts('3f000000-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000002')$$, 'support cannot merge contacts');
update public.job_contacts set gets_email = false where contact_id = '3f000000-0000-0000-0000-000000000002';
select t.count_is($$select count(*) from public.job_contacts where contact_id = '3f000000-0000-0000-0000-000000000002' and gets_email$$, 2, 'support cannot change who a job emails');
select t.login('coord');
select t.fails($$select public.merge_contacts('3f000000-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000002')$$, 'a coordinator cannot merge contacts');
select t.login('owner_b');
select t.fails($$select public.merge_contacts('3f000000-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000002')$$, 'another company cannot merge these contacts');
select t.login('office');
select t.fails($$select public.merge_contacts('3f000000-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000001')$$, 'a contact cannot be merged with itself');
select t.works($$update public.job_contacts set role = 'president', is_primary = true where job_id = '40000000-0000-0000-0000-0000000000a1' and contact_id = '3f000000-0000-0000-0000-000000000002'$$, 'office sets a job contact''s role and main contact');
select t.works($$select public.merge_contacts('3f000000-0000-0000-0000-000000000001', '3f000000-0000-0000-0000-000000000002')$$, 'office merges two contacts');
select t.count_is($$select count(*) from public.contacts where id = '3f000000-0000-0000-0000-000000000002'$$, 0, 'the other record is gone');
select t.count_is($$select count(*) from public.contacts where id = '3f000000-0000-0000-0000-000000000001' and email = 'pat@test.invalid' and phone = '215-555-0100' and notion_page_id = 'notion-keep' and merged_notion_page_ids = array['notion-other'] and notes like '%name Patricia Keeper%' and notes not like '%phone%'$$, 1, 'the kept record takes what it lacked and notes the rest');
select t.count_is($$select count(*) from public.organization_contacts where contact_id = '3f000000-0000-0000-0000-000000000001' and role = 'President' and ended_on is null$$, 1, 'one league link is left, still active');
select t.count_is($$select count(*) from public.job_contacts where contact_id = '3f000000-0000-0000-0000-000000000001'$$, 2, 'the kept record is on both jobs once');
select t.count_is($$select count(*) from public.job_contacts where contact_id = '3f000000-0000-0000-0000-000000000001' and job_id = '40000000-0000-0000-0000-0000000000a1' and is_primary and gets_email$$, 1, 'a shared job keeps main contact and emails from either record');
select t.count_is($$select count(*) from public.portal_links where token_hash = 'hash-merge' and contact_id = '3f000000-0000-0000-0000-000000000001'$$, 1, 'portal links follow the kept record');
reset role;
do $$ begin raise notice 'ALL PERMISSION TESTS PASSED'; end $$;
rollback;

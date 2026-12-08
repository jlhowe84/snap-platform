-- =============================================================================
-- Composite proofs (Josh, 2026-12-07). Now and then a coach or league contact
-- is sent a proof of one or more team composites: an email with their own
-- link, where they see a watermarked picture of each composite beside the
-- team's names, can leave a note on each, and press Approve or Request changes.
--
--   comp_proofs        one proof sent to one address: who, when, by whom, the
--                      link (only its hash), when it ends, whether it was
--                      opened, and the answer.
--   comp_proof_items   the composites in it. Each holds its own watermarked
--                      copy in the private team-composites bucket (made when
--                      the proof is sent, so the proof shows what was sent
--                      even after the composite is saved again), the team's
--                      names as they were then, and the recipient's note.
--
-- The link signs nobody in and opens nothing but its own proof. Read by the
-- desk roles (owner, admin, office, support). Written only by the server,
-- except that a desk person may close (revoke) a link.
-- =============================================================================

create table public.comp_proofs (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  job_id           uuid not null references public.jobs(id) on delete cascade,
  token_hash       text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  recipient_email  text not null check (char_length(recipient_email) between 3 and 254),
  recipient_name   text check (char_length(recipient_name) <= 200),
  -- What the sender wrote to go with it.
  message          text check (char_length(message) <= 2000),
  sent_by          uuid references public.profiles(id) on delete set null,
  sent_at          timestamptz not null default now(),
  -- True when mail was in test mode: the email went only to the test address.
  emailed_test     boolean not null default false,
  conversation_id  uuid references public.support_conversations(id) on delete set null,
  expires_at       timestamptz not null,
  revoked_at       timestamptz,
  revoked_by       uuid references public.profiles(id) on delete set null,
  first_opened_at  timestamptz,
  last_opened_at   timestamptz,
  decision         text check (decision in ('approved', 'changes')),
  decided_at       timestamptz,
  decision_note    text check (char_length(decision_note) <= 4000),
  check ((decision is null) = (decided_at is null))
);
create index comp_proofs_job_idx on public.comp_proofs (job_id, sent_at desc);
create index comp_proofs_company_idx on public.comp_proofs (company_id);

create table public.comp_proof_items (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  proof_id    uuid not null references public.comp_proofs(id) on delete cascade,
  job_id      uuid not null references public.jobs(id) on delete cascade,
  team_id     uuid references public.job_comp_teams(id) on delete set null,
  team_name   text not null check (char_length(team_name) between 1 and 255),
  file_name   text not null check (char_length(file_name) between 1 and 255),
  -- The watermarked copy: <company>/<job>/proofs/<proof>/<item>.jpg. Null once removed.
  path        text check (char_length(path) <= 300),
  position    int not null default 0,
  -- [{ "name": "...", "type": "player" | "coach" }] as Captura had the team when the proof was sent.
  roster      jsonb not null default '[]'::jsonb check (jsonb_typeof(roster) = 'array'),
  -- What the recipient wrote about this composite.
  note        text check (char_length(note) <= 2000)
);
create index comp_proof_items_proof_idx on public.comp_proof_items (proof_id, position);
create index comp_proof_items_team_idx on public.comp_proof_items (team_id);
create index comp_proof_items_job_idx on public.comp_proof_items (job_id);
create index comp_proof_items_company_idx on public.comp_proof_items (company_id);

alter table public.comp_proofs enable row level security;
alter table public.comp_proof_items enable row level security;
revoke all on public.comp_proofs, public.comp_proof_items from anon, authenticated;
grant select on public.comp_proofs, public.comp_proof_items to authenticated;
grant update (revoked_at, revoked_by) on public.comp_proofs to authenticated;
grant all on public.comp_proofs, public.comp_proof_items to service_role;

create policy comp_proofs_select on public.comp_proofs for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));
create policy comp_proof_items_select on public.comp_proof_items for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()));
-- Closing a link, in the closer's own name. A closed link is not opened again; a new proof is sent instead.
create policy comp_proofs_revoke on public.comp_proofs for update to authenticated
  using (company_id = (select private.current_company_id()) and (select private.is_staff()) and revoked_at is null)
  with check (company_id = (select private.current_company_id()) and revoked_at is not null and revoked_by = (select auth.uid()));

insert into public.settings (company_id, key, value)
select c.id, s.key, s.value
  from public.companies c,
       (values ('production.proof_link_days', '14'::jsonb), ('production.proof_quiet_days', '3'::jsonb)) s(key, value)
on conflict (company_id, key) do nothing;

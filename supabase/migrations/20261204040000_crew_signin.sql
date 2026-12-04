-- =============================================================================
-- Crew sign-in by email. The office signs in with Google Workspace; photo crew
-- have their own email addresses, so they get an invite email with a link to
-- choose a password, and can also ask for a one-time code or a password reset.
--
-- Only people on the crew list get any of this: the office invites a crew
-- member from their record, and the server refuses everyone else.
--
-- crew_members.login_invited_at   when the sign-in invite was last emailed
-- crew_members.login_invited_by   who sent it (a profile id; no foreign key, so
--                                 crew and profiles keep one relationship)
-- crew_members.login_invite_test  true when mail was in test mode, so the
--                                 invite went only to the test address
--
-- crew_signin_mail is the server's own record of every sign-in email: the
-- hash of an invite or reset link (the link itself is only ever in the email),
-- when it stops working and when it was used, and one row per emailed code so
-- nobody can be flooded with them. Read and written by the service role only.
-- =============================================================================

alter table public.crew_members
  add column if not exists login_invited_at timestamptz,
  add column if not exists login_invited_by uuid,
  add column if not exists login_invite_test boolean not null default false;

create table if not exists public.crew_signin_mail (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  crew_member_id uuid not null references public.crew_members(id) on delete cascade,
  kind           text not null check (kind in ('invite', 'reset', 'code')),
  token_hash     text unique,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz,
  used_at        timestamptz,
  wrong_tries    integer not null default 0,
  check ((kind = 'code') = (token_hash is null)),
  check (kind = 'code' or expires_at is not null)
);
create index if not exists crew_signin_mail_crew_idx
  on public.crew_signin_mail (crew_member_id, created_at desc);

-- The server only: no grant and no policy for signed-in people.
alter table public.crew_signin_mail enable row level security;
revoke all on public.crew_signin_mail from anon, authenticated;
grant all on public.crew_signin_mail to service_role;

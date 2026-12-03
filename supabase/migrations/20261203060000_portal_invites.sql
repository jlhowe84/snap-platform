-- =============================================================================
-- Portal invites. A portal link can now be emailed to its contact from the job
-- page (the New email page writes it, one email and one link per person).
-- These two columns record that, so the job page and Today can say "invite
-- emailed, not opened yet" and flag one that sits unopened.
--
-- emailed_at    when the link was emailed to its contact
-- emailed_test  true when mail was in test mode, so the email went only to the
--               test address and the contact has not seen the link
--
-- No policy changes: the columns ride on portal_links' existing policies.
-- =============================================================================

alter table public.portal_links
  add column if not exists emailed_at timestamptz,
  add column if not exists emailed_test boolean not null default false;

create index if not exists portal_links_emailed_idx
  on public.portal_links (company_id, emailed_at)
  where emailed_at is not null and last_used_at is null and revoked_at is null;

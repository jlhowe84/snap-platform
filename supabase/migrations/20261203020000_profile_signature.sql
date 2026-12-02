-- =============================================================================
-- A person's email signature.
--
-- Kept on the person's profile as cleaned HTML (the server rebuilds it from
-- an allow-list before saving, lib/mail/rich.ts). It is put at the bottom of
-- the reply box and the new email form for that person to see and edit.
--
-- No new policy is needed: profiles already let a person change their own
-- row, and an owner or admin change anyone's in their company.
-- =============================================================================

alter table public.profiles
  add column signature_html text check (signature_html is null or length(signature_html) <= 8000);

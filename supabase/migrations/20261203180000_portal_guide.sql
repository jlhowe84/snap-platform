-- =============================================================================
-- Coordinator guides: PDFs the company uploads once, sent with every portal invite.
--
-- The file sits in a private bucket under the company's own folder. The bucket
-- has no policies: the server hands an owner or admin a one-time upload link,
-- and reads the file back itself when an invite is sent. Nothing else changes.
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('company-files', 'company-files', false, 5242880, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end;
$$;

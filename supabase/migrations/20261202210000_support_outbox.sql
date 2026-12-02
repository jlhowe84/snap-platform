-- =============================================================================
-- Support desk: files attached to mail sent from the desk.
--
-- A file waits in a private bucket between the browser and the email it goes
-- out on. The bucket has no policies: the server hands out a one-time upload
-- link to a path under the company and the person, reads the file back when
-- the email is sent, and removes it afterwards. Nothing else changes.
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('support-outbox', 'support-outbox', false, 10485760, array[
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
      'text/csv', 'text/plain',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'
    ])
    on conflict (id) do nothing;
  end if;
end;
$$;

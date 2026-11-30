-- iMac helper: compare the NAS session with the PHOTO IMPORT session (Josh,
-- 2026-11-30). The upload bar was the most images ever seen in the whole
-- PHOTO IMPORT job folder, which also counts FINAL JPEGS and TEAMS, so a
-- complete NAS session could never reach it. Keep the most originals ever
-- seen in the PHOTO IMPORT session and compare against that.
alter table public.job_folder_evidence
  add column session_images_max int not null default 0 check (session_images_max >= 0);

update public.job_folder_evidence set session_images_max = session_images;

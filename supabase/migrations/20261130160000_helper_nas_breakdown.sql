-- The NAS line on the job page shows the Capture One session's originals and
-- FINAL JPEGS separately (Josh, 2026-11-30). The upload counts as done when the
-- NAS session holds at least as many originals as PHOTO IMPORT did. Null until
-- a helper of version 1.1.0 or later reports the job.
alter table public.job_folder_evidence
  add column nas_session_exists boolean,
  add column nas_session_images int,
  add column nas_final_images   int;

-- Jobs marked "on the NAS" from the whole-folder total are checked once more
-- under the new rule.
update public.job_folder_evidence set upload_done_at = null where nas_session_images is null;

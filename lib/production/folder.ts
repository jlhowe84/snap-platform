// Whether a job in production has its folder on the production computer yet.
// Pure: the pages read the job and what the helper last reported, and this
// decides what to say. A folder that is late is the first sign the helper has
// stopped, so it is said out loud instead of waiting for someone to notice.

import type { Problem } from "@/lib/today/health";

export type FolderJob = { id: string; name: string; status: string; production_started_at: string | null };

export type FolderEvidence = {
  import_exists: boolean | null;
  folder_created_at: string | null;
  upload_exists: boolean | null;
  import_done_at: string | null;
  upload_done_at: string | null;
};

/** The helper checks every 5 minutes; three missed checks is no longer "any minute now". */
export const FOLDER_LATE_MINUTES = 15;

export type FolderState =
  | { kind: "made" }
  /** Asked for and not seen yet. `late` once it has waited past FOLDER_LATE_MINUTES. */
  | { kind: "waiting"; minutes: number; late: boolean };

/**
 * Null when there is nothing to say: the job is not in production, its
 * production was never started from the board, or its images are already
 * imported or on the NAS (a folder made by hand, or one long since moved on).
 */
export function folderState(job: FolderJob, e: FolderEvidence | undefined, now: Date): FolderState | null {
  if (job.status !== "in_production" || !job.production_started_at) return null;
  if (e?.import_exists || e?.folder_created_at) return { kind: "made" };
  if (e?.import_done_at || e?.upload_done_at || e?.upload_exists) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(job.production_started_at).getTime()) / 60_000));
  return { kind: "waiting", minutes, late: minutes >= FOLDER_LATE_MINUTES };
}

/** "20 minutes", "3 hours", "2 days". */
export function waitedLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${Math.floor(hours / 24)} days`;
}

/** The jobs whose folder is late, longest wait first. */
export function lateFolders(jobs: FolderJob[], evidence: Map<string, FolderEvidence>, now: Date): { job: FolderJob; minutes: number }[] {
  const out: { job: FolderJob; minutes: number }[] = [];
  for (const job of jobs) {
    const s = folderState(job, evidence.get(job.id), now);
    if (s?.kind === "waiting" && s.late) out.push({ job, minutes: s.minutes });
  }
  return out.sort((a, b) => b.minutes - a.minutes);
}

/** One line for Today, or none. */
export function folderProblems(jobs: FolderJob[], evidence: Map<string, FolderEvidence>, now: Date): Problem[] {
  const late = lateFolders(jobs, evidence, now);
  if (!late.length) return [];
  const first = late[0];
  const who = late.length === 1 ? `${first.job.name} has` : `${late.length} jobs have`;
  return [
    {
      key: "folders",
      text: `${who} waited ${waitedLabel(first.minutes)} for a job folder. The helper on the production computer may have stopped.`,
      href: "/production",
    },
  ];
}

import { z } from "zod";

// The job's message thread: one conversation shared by the league's
// coordinators (in the portal) and the office (on the job page). RLS decides
// who may read and write; this file only shapes rows for the two screens.

export const MESSAGE_MAX = 5000;

export const MessageInput = z.object({
  jobId: z.uuid(),
  body: z.string().trim().min(1).max(MESSAGE_MAX),
});

export type MessageRow = {
  id: string;
  job_id?: string;
  author_id: string | null;
  author_kind: string;
  body: string;
  internal: boolean;
  created_at: string;
  profiles?: { full_name: string | null } | null;
};

export type ThreadItem = {
  id: string;
  who: string;
  mine: boolean;
  fromLeague: boolean;
  internal: boolean;
  body: string;
  at: string;
};

type ThreadViewer = { id: string; staff: boolean; companyName: string | null };

/**
 * Oldest first, with the name each side should see. A coordinator sees the
 * office as the company, never a staff member's name, and never sees an
 * office-only note even if one reaches this function.
 */
export function shapeThread(rows: MessageRow[], viewer: ThreadViewer): ThreadItem[] {
  const office = viewer.companyName ?? "The office";
  return rows
    .filter((r) => viewer.staff || !r.internal)
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((r) => {
      const fromLeague = r.author_kind === "coordinator";
      const mine = !!r.author_id && r.author_id === viewer.id;
      const name = r.profiles?.full_name?.trim() || null;
      const who = mine
        ? "You"
        : fromLeague
          ? (name ?? "League coordinator")
          : viewer.staff && r.author_kind === "staff"
            ? (name ?? office)
            : office;
      return { id: r.id, who, mine, fromLeague, internal: r.internal, body: r.body, at: r.created_at };
    });
}

/** True when the last thing said in the shared thread came from the league. */
export function waitingOnOffice(rows: Pick<MessageRow, "author_kind" | "internal" | "created_at">[]): boolean {
  const shared = rows.filter((r) => !r.internal);
  if (!shared.length) return false;
  const last = shared.reduce((a, b) => (b.created_at > a.created_at ? b : a));
  return last.author_kind === "coordinator";
}

/**
 * From recent shared messages across jobs: the jobs whose last message came
 * from the league, longest waiting first.
 */
export function jobsWaitingOnOffice<T extends Pick<MessageRow, "author_kind" | "created_at"> & { job_id: string }>(rows: T[]): T[] {
  const last = new Map<string, T>();
  for (const r of rows) {
    const seen = last.get(r.job_id);
    if (!seen || r.created_at > seen.created_at) last.set(r.job_id, r);
  }
  return [...last.values()]
    .filter((r) => r.author_kind === "coordinator")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Tasks page: put tasks that belong to the same job under one heading.
 * Groups keep the order their first task arrives in (the page sorts by due
 * date), so the job with the soonest task comes first. Tasks with no job
 * share one group, placed where its first task falls.
 */
export type TaskGroup<T> = { key: string; jobId: string | null; jobName: string | null; tasks: T[] };

export function groupTasksByJob<T extends { job_id: string | null }>(
  tasks: T[],
  jobName: (task: T) => string | null,
): TaskGroup<T>[] {
  const groups = new Map<string, TaskGroup<T>>();
  for (const t of tasks) {
    const key = t.job_id ?? "none";
    let g = groups.get(key);
    if (!g) {
      g = { key, jobId: t.job_id, jobName: t.job_id ? (jobName(t) ?? "A job") : null, tasks: [] };
      groups.set(key, g);
    }
    g.tasks.push(t);
  }
  return [...groups.values()];
}

/** The line beside a group's name: how many, how many late, and the next due day. */
export function groupSummary(tasks: { due_on: string | null }[], today: string, formatDate: (d: string) => string): string {
  const late = tasks.filter((t) => t.due_on && t.due_on < today).length;
  const next = tasks.map((t) => t.due_on).filter((d): d is string => !!d && d >= today).sort()[0];
  return [
    `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`,
    late ? `${late} late` : null,
    next ? `next due ${formatDate(next)}` : null,
  ].filter(Boolean).join(" · ");
}

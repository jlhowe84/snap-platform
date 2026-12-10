/**
 * Tasks page: put tasks under headings, by job or by due day. Groups keep the
 * order their first task arrives in (the page sorts by due date), so the most
 * pressing heading comes first.
 */
export type TaskGroup<T> = { key: string; jobId: string | null; title: string; tasks: T[] };

/** One heading per job. Tasks with no job share one, placed where its first task falls. */
export function groupTasksByJob<T extends { job_id: string | null }>(
  tasks: T[],
  jobName: (task: T) => string | null,
): TaskGroup<T>[] {
  const groups = new Map<string, TaskGroup<T>>();
  for (const t of tasks) {
    const key = t.job_id ?? "none";
    let g = groups.get(key);
    if (!g) {
      g = { key, jobId: t.job_id, title: t.job_id ? (jobName(t) ?? "A job") : "Not tied to a job", tasks: [] };
      groups.set(key, g);
    }
    g.tasks.push(t);
  }
  return [...groups.values()];
}

/** The day after an ISO date, or any number of days away from it. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** One heading per due day: Late first, then Today, Tomorrow, each later day, and No due date last. */
export function groupTasksByDay<T extends { due_on: string | null }>(
  tasks: T[],
  today: string,
  formatDate: (d: string) => string,
): TaskGroup<T>[] {
  const tomorrow = addDays(today, 1);
  const groups = new Map<string, TaskGroup<T>>();
  for (const t of tasks) {
    const d = t.due_on;
    const key = !d ? "day:none" : d < today ? "day:late" : `day:${d}`;
    let g = groups.get(key);
    if (!g) {
      const title = !d ? "No due date" : d < today ? "Late" : d === today ? "Today" : d === tomorrow ? "Tomorrow" : formatDate(d);
      g = { key, jobId: null, title, tasks: [] };
      groups.set(key, g);
    }
    g.tasks.push(t);
  }
  const rank = (k: string) => (k === "day:late" ? "0" : k === "day:none" ? "9" : `1${k}`);
  return [...groups.values()].sort((a, b) => rank(a.key).localeCompare(rank(b.key)));
}

/** The line beside a job's name: how many, how many late, and the next due day. */
export function groupSummary(tasks: { due_on: string | null }[], today: string, formatDate: (d: string) => string): string {
  const late = tasks.filter((t) => t.due_on && t.due_on < today).length;
  const next = tasks.map((t) => t.due_on).filter((d): d is string => !!d && d >= today).sort()[0];
  return [
    `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`,
    late ? `${late} late` : null,
    next ? `next due ${formatDate(next)}` : null,
  ].filter(Boolean).join(" · ");
}

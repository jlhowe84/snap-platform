import type { Metadata } from "next";
import Link from "next/link";
import { OFFICE_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { formatDate, todayIn } from "@/lib/dates";
import { AutoDate, AutoSelect } from "@/components/auto-submit";
import { SubmitButton } from "@/components/submit-button";
import { groupSummary, groupTasksByDay, groupTasksByJob } from "@/lib/task-groups";
import { assignTask, setTaskDue, setTaskStatus } from "./actions";
import { BulkBar } from "./bulk-bar";
import { DoneCheck } from "./done-check";
import { NewTask } from "./new-task";
import { TaskSection } from "./task-section";

export const metadata: Metadata = { title: "Tasks" };

const VIEWS = { mine: "Mine", unassigned: "Unassigned", all: "Everyone's", done: "Done" } as const;
type View = keyof typeof VIEWS;
const STATUS: Record<string, string> = { todo: "To do", in_progress: "In progress", waiting: "Waiting", done: "Done", cancelled: "Cancelled" };
const quiet = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent";
const box = "rounded-lg border bg-surface px-2 py-1 text-sm";
// On a phone the date and the person share one line, half each.
const half = "min-w-0 flex-1 basis-0 sm:flex-none sm:basis-auto";
// iPhone Safari gives a date box a width and height of its own, which pushed
// it under the person box. Plain appearance, no minimum width and one fixed
// height keep both boxes inside their half and the same size.
const wide = "block h-9 w-full min-w-0 max-w-full sm:inline-block sm:h-auto sm:w-auto";
const plain = "appearance-none text-left sm:appearance-auto";

type JobBit = { name: string; production_started_at: string | null } | null;

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const viewer = await requireStaff();
  const sp = await searchParams;
  const view: View = typeof sp.view === "string" && sp.view in VIEWS ? (sp.view as View) : "mine";
  // Open tasks can be read by job or by due day; finished ones stay by job.
  const byDay = sp.by === "day" && view !== "done";
  const supabase = await createClient();
  const today = todayIn(viewer.timeZone);
  const href = (v: View, day: boolean) => {
    const q = new URLSearchParams();
    if (v !== "mine") q.set("view", v);
    if (day && v !== "done") q.set("by", "day");
    return q.size ? `/tasks?${q}` : "/tasks";
  };

  let query = supabase
    .from("tasks")
    .select("id, title, notes, status, due_on, completed_at, assignee_id, job_id, support_conversation_id, jobs(name, production_started_at)")
    .limit(200);
  if (view === "done") query = query.eq("status", "done").order("completed_at", { ascending: false });
  else {
    query = query.in("status", ["todo", "in_progress", "waiting"]).order("due_on", { nullsFirst: false }).order("created_at");
    if (view === "mine") query = query.eq("assignee_id", viewer.id);
    if (view === "unassigned") query = query.is("assignee_id", null);
  }
  const [{ data: tasks }, { data: staff }, { data: jobRows }] = await Promise.all([
    query,
    supabase.from("profiles").select("id, full_name, email, active, profile_roles(role)").eq("active", true).order("full_name"),
    // Jobs a new task can be tied to: the ones still being worked.
    supabase.from("jobs").select("id, name").in("status", ["held", "planning", "in_production", "at_lab", "delivered"]).order("name").limit(500),
  ]);
  const people = (staff ?? [])
    .filter((p) => (p.profile_roles as { role: string }[]).some((r) => r.role !== "coordinator"))
    .map((p) => ({ id: p.id, name: p.full_name ?? p.email }));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));

  const list = tasks ?? [];
  const jobOf = (t: (typeof list)[number]) => t.jobs as JobBit;
  // Sections only earn their place when some task belongs to a job, or by day.
  const grouped = byDay || list.some((t) => t.job_id);
  const groups = !grouped ? [] : byDay ? groupTasksByDay(list, today, formatDate) : groupTasksByJob(list, (t) => jobOf(t)?.name ?? null);

  // Production progress for the jobs on the page: steps finished out of all steps.
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const inProduction = [...new Set(list.filter((t) => t.job_id && jobOf(t)?.production_started_at).map((t) => t.job_id!))];
  const progress = new Map<string, { done: number; total: number }>();
  if (!byDay && inProduction.length) {
    const { data: steps } = await supabase
      .from("tasks")
      .select("job_id, status, playbook_steps!inner(playbooks!inner(kind))")
      .in("job_id", inProduction)
      .eq("playbook_steps.playbooks.kind", "production")
      .neq("status", "cancelled")
      .limit(5000);
    for (const s of steps ?? []) {
      const p = progress.get(s.job_id!) ?? { done: 0, total: 0 };
      p.total += 1;
      if (s.status === "done") p.done += 1;
      progress.set(s.job_id!, p);
    }
  }

  /** One task line. Inside a job's section the job is already named above. */
  const row = (t: (typeof list)[number], showJob: boolean) => {
    const done = t.status === "done";
    const late = !done && !!t.due_on && t.due_on < today;
    const job = jobOf(t);
    const under = [
      t.notes,
      // On Mine every task is yours, so the name would only repeat.
      view === "mine" ? null : t.assignee_id ? (nameOf.get(t.assignee_id) ?? "Someone") : "Nobody yet",
    ].filter(Boolean).join(" · ");
    const jobLink = showJob && job && t.job_id ? { href: `/jobs/${t.job_id}`, name: job.name } : null;
    return (
      <li key={t.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        {!done && <DoneCheck id={t.id} title={t.title} />}
        {/* On a phone the name takes the whole line beside the box, and the
            date and person sit on a line of their own under it. */}
        <div className="min-w-0 flex-1 basis-[calc(100%-2.25rem)] sm:basis-0">
          <p className={cx("font-medium", done && "text-muted line-through")}>
            {t.title}
            {/* On a phone Late sits by the name, so the date keeps its room. */}
            {late && <span className="ml-2 text-xs font-semibold text-risk sm:hidden">Late</span>}
          </p>
          {(jobLink || under) && (
            <p className="text-muted">
              {jobLink && <Link href={jobLink.href} title="Open the job" className="hover:text-accent hover:underline">{jobLink.name}</Link>}
              {jobLink && under ? " · " : null}
              {under}
            </p>
          )}
          {t.support_conversation_id && <Link href={`/support/${t.support_conversation_id}`} className="text-xs text-accent hover:underline">Open the conversation</Link>}
        </div>
        <div className={"flex w-full flex-wrap items-center gap-2 sm:w-auto"}>
          {!done && t.status !== "todo" && <Pill>{STATUS[t.status]}</Pill>}
          {done ? (
            <>
              {t.due_on && <Pill tone="muted">Due {formatDate(t.due_on)}</Pill>}
              <form action={setTaskStatus.bind(null, t.id, "todo")}><SubmitButton className={quiet}>Reopen</SubmitButton></form>
            </>
          ) : (
            <>
              {late && <span className="hidden text-xs font-semibold text-risk sm:inline">Late</span>}
              <form action={setTaskDue.bind(null, t.id)} className={half}>
                <AutoDate
                  key={String(t.due_on ?? "")}
                  name="due_on"
                  defaultValue={t.due_on ?? ""}
                  aria-label={late ? "Due date, late" : "Due date"}
                  title={late ? `Was due ${formatDate(t.due_on)}. Saves when you pick a day.` : "Due date: saves when you pick a day"}
                  className={cx(box, wide, plain, late ? "border-risk text-risk" : "border-line")}
                />
              </form>
              <form action={assignTask.bind(null, t.id)} className={half}>
                <AutoSelect key={String(t.assignee_id ?? "")} name="assignee_id" defaultValue={t.assignee_id ?? ""} aria-label="Assigned to" title="Assigned to: saves when you choose" className={cx(box, wide, "border-line")}>
                  <option value="">Nobody yet</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </AutoSelect>
              </form>
            </>
          )}
        </div>
      </li>
    );
  };

  const tab = (on: boolean) => cx("rounded-full border px-3 py-1", on ? "border-accent text-accent" : "border-line text-muted hover:text-text");

  return (
    <>
      <PageHeader eyebrow="Today" title="Tasks">
        <NewTask people={people} me={viewer.id} jobs={jobRows ?? []} />
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <nav aria-label="Whose tasks" className="flex flex-wrap gap-2">
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <Link key={v} href={href(v, byDay)} aria-current={v === view ? "page" : undefined} className={tab(v === view)}>
              {VIEWS[v]}
            </Link>
          ))}
        </nav>
        {view !== "done" && (
          <nav aria-label="Group by" className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Group</span>
            <Link href={href(view, false)} aria-current={!byDay ? "true" : undefined} className={tab(!byDay)}>By job</Link>
            <Link href={href(view, true)} aria-current={byDay ? "true" : undefined} className={tab(byDay)}>By due day</Link>
          </nav>
        )}
      </div>

      <Card title={`${VIEWS[view]} (${list.length})`}>
        {list.length === 0 ? (
          <Empty>{view === "mine" ? "Nothing assigned to you." : "Nothing here."}</Empty>
        ) : grouped ? (
          <div className="space-y-3">
            {groups.map((g) => {
              const started = !!g.jobId && inProduction.includes(g.jobId);
              const count = `${g.tasks.length} ${g.tasks.length === 1 ? "task" : "tasks"}`;
              return (
                <TaskSection
                  key={g.key}
                  id={g.key}
                  title={g.title}
                  summary={view === "done" ? `${g.tasks.length} done` : byDay ? count : groupSummary(g.tasks, today, formatDate)}
                  late={view !== "done" && g.tasks.some((t) => t.due_on && t.due_on < today)}
                  progress={g.jobId ? progress.get(g.jobId) : undefined}
                  links={g.jobId ? [
                    { href: `/jobs/${g.jobId}`, label: "Open the job" },
                    // The production view is for the office, once production has started.
                    ...(started && office ? [{ href: `/production/${g.jobId}`, label: "Production" }] : []),
                  ] : []}
                >
                  {g.jobId && view !== "done" && g.tasks.length > 1 && <BulkBar taskIds={g.tasks.map((t) => t.id)} people={people} />}
                  <ul className="divide-y divide-line">{g.tasks.map((t) => row(t, byDay))}</ul>
                </TaskSection>
              );
            })}
          </div>
        ) : (
          <ul className="divide-y divide-line">{list.map((t) => row(t, true))}</ul>
        )}
      </Card>
    </>
  );
}

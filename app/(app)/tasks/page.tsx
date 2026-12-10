import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { formatDate, todayIn } from "@/lib/dates";
import { AutoDate, AutoSelect } from "@/components/auto-submit";
import { assignTask, setTaskDue, setTaskStatus } from "./actions";
import { NewTask } from "./new-task";
import { JobSection } from "./job-section";
import { groupSummary, groupTasksByJob } from "@/lib/task-groups";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Tasks" };

const VIEWS = { mine: "Mine", unassigned: "Unassigned", all: "Everyone's", done: "Done" } as const;
type View = keyof typeof VIEWS;
const STATUS: Record<string, string> = { todo: "To do", in_progress: "In progress", waiting: "Waiting", done: "Done", cancelled: "Cancelled" };
const quiet = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent";

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const viewer = await requireStaff();
  const sp = await searchParams;
  const view: View = typeof sp.view === "string" && sp.view in VIEWS ? (sp.view as View) : "mine";
  const supabase = await createClient();
  const today = todayIn(viewer.timeZone);

  let query = supabase
    .from("tasks")
    .select("id, title, notes, status, due_on, completed_at, assignee_id, job_id, support_conversation_id, jobs(name)")
    .limit(200);
  if (view === "done") query = query.eq("status", "done").order("completed_at", { ascending: false });
  else {
    query = query.in("status", ["todo", "in_progress", "waiting"]).order("due_on", { nullsFirst: false }).order("created_at");
    if (view === "mine") query = query.eq("assignee_id", viewer.id);
    if (view === "unassigned") query = query.is("assignee_id", null);
  }
  const [{ data: tasks }, { data: staff }] = await Promise.all([
    query,
    supabase.from("profiles").select("id, full_name, email, active, profile_roles(role)").eq("active", true).order("full_name"),
  ]);
  const people = (staff ?? [])
    .filter((p) => (p.profile_roles as { role: string }[]).some((r) => r.role !== "coordinator"))
    .map((p) => ({ id: p.id, name: p.full_name ?? p.email }));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));

  const list = tasks ?? [];
  // Sections only earn their place when some task belongs to a job.
  const grouped = list.some((t) => t.job_id);
  const groups = grouped ? groupTasksByJob(list, (t) => (t.jobs as { name: string } | null)?.name ?? null) : [];

  /** One task line. Inside a job's section the job is already named above. */
  const row = (t: (typeof list)[number], showJob: boolean) => {
    const late = t.status !== "done" && t.due_on && t.due_on < today;
    const job = t.jobs as { name: string } | null;
    return (
      <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div className="min-w-0 flex-1">
          <p className={cx("font-medium", t.status === "done" && "text-muted line-through")}>{t.title}</p>
          <p className="text-muted">
            {[
              showJob && job && t.job_id ? job.name : null,
              t.notes,
              t.assignee_id ? (nameOf.get(t.assignee_id) ?? "Someone") : "Nobody yet",
            ].filter(Boolean).join(" · ")}
          </p>
          {showJob && t.job_id && <Link href={`/jobs/${t.job_id}`} className="text-xs text-accent hover:underline">Open the job</Link>}
          {t.support_conversation_id && <Link href={`/support/${t.support_conversation_id}`} className="text-xs text-accent hover:underline">Open the conversation</Link>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {t.status !== "done" && t.status !== "todo" && <Pill>{STATUS[t.status]}</Pill>}
          {t.due_on && <Pill tone={late ? "risk" : "muted"}>{late ? "Was due" : "Due"} {formatDate(t.due_on)}</Pill>}
          {t.status === "done" ? (
            <form action={setTaskStatus.bind(null, t.id, "todo")}><SubmitButton className={quiet}>Reopen</SubmitButton></form>
          ) : (
            <>
              <form action={setTaskDue.bind(null, t.id)}>
                <AutoDate key={String(t.due_on ?? "")} name="due_on" defaultValue={t.due_on ?? ""} aria-label="Due date" title="Due date: saves when you pick a day" className="rounded-lg border border-line bg-surface px-2 py-1 text-sm" />
              </form>
              <form action={assignTask.bind(null, t.id)}>
                <AutoSelect key={String(t.assignee_id ?? "")} name="assignee_id" defaultValue={t.assignee_id ?? ""} aria-label="Assigned to" title="Assigned to: saves when you choose" className="rounded-lg border border-line bg-surface px-2 py-1 text-sm">
                  <option value="">Nobody yet</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </AutoSelect>
              </form>
              <form action={setTaskStatus.bind(null, t.id, "done")}>
                <SubmitButton className="rounded-lg bg-accent px-3 py-1 text-sm font-semibold text-accent-ink hover:brightness-110">Done</SubmitButton>
              </form>
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      <PageHeader eyebrow="Today" title="Tasks" />
      <Card title="New task" className="mb-6">
        <NewTask people={people} me={viewer.id} />
      </Card>

      <nav className="mb-4 flex flex-wrap gap-2 text-sm">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link
            key={v}
            href={v === "mine" ? "/tasks" : `/tasks?view=${v}`}
            className={cx("rounded-full border px-3 py-1", v === view ? "border-accent text-accent" : "border-line text-muted hover:text-text")}
          >
            {VIEWS[v]}
          </Link>
        ))}
      </nav>

      <Card title={`${VIEWS[view]} (${list.length})`}>
        {list.length === 0 ? (
          <Empty>{view === "mine" ? "Nothing assigned to you." : "Nothing here."}</Empty>
        ) : grouped ? (
          <div className="space-y-3">
            {groups.map((g) => (
              <JobSection
                key={g.key}
                id={g.key}
                title={g.jobName ?? "Not tied to a job"}
                summary={view === "done" ? `${g.tasks.length} done` : groupSummary(g.tasks, today, formatDate)}
                late={view !== "done" && g.tasks.some((t) => t.due_on && t.due_on < today)}
                href={g.jobId ? `/jobs/${g.jobId}` : undefined}
              >
                <ul className="divide-y divide-line">{g.tasks.map((t) => row(t, false))}</ul>
              </JobSection>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-line">{list.map((t) => row(t, true))}</ul>
        )}
      </Card>
    </>
  );
}

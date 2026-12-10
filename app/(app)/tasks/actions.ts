"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/task-groups";

// Tasks are written as the signed-in person: any staff role may add and work
// tasks in their own company (RLS), and only owner and admin may delete.

export type TaskState = { ok: boolean; message: string } | null;

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const New = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.preprocess(blank, z.string().trim().max(2000).optional()),
  due_on: z.preprocess(blank, z.iso.date().optional()),
  assignee_id: z.preprocess(blank, z.uuid().optional()),
  job_id: z.preprocess(blank, z.uuid().optional()),
});

function refresh() {
  revalidatePath("/");
  revalidatePath("/tasks");
}

export async function addTask(_prev: TaskState, form: FormData): Promise<TaskState> {
  const viewer = await requireStaff();
  const t = New.safeParse({ title: form.get("title"), notes: form.get("notes"), due_on: form.get("due_on"), assignee_id: form.get("assignee_id"), job_id: form.get("job_id") });
  if (!t.success || !viewer.companyId) return { ok: false, message: "A task needs a title." };
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert({
    company_id: viewer.companyId,
    title: t.data.title,
    notes: t.data.notes ?? null,
    due_on: t.data.due_on ?? null,
    assignee_id: t.data.assignee_id ?? null,
    job_id: t.data.job_id ?? null,
    created_by: viewer.id,
  });
  if (error) return { ok: false, message: "The task could not be added." };
  refresh();
  return { ok: true, message: "Added." };
}

const Status = z.enum(["todo", "in_progress", "waiting", "done", "cancelled"]);

export async function setTaskStatus(taskId: string, status: z.infer<typeof Status>) {
  const viewer = await requireStaff();
  if (!z.uuid().safeParse(taskId).success || !Status.safeParse(status).success) return;
  const closed = status === "done";
  const supabase = await createClient();
  await supabase
    .from("tasks")
    .update({ status, completed_at: closed ? new Date().toISOString() : null, completed_by: closed ? viewer.id : null })
    .eq("id", taskId);
  refresh();
}

export async function assignTask(taskId: string, form: FormData) {
  await requireStaff();
  const who = z.preprocess(blank, z.uuid().optional()).safeParse(form.get("assignee_id"));
  if (!z.uuid().safeParse(taskId).success || !who.success) return;
  const supabase = await createClient();
  await supabase.from("tasks").update({ assignee_id: who.data ?? null }).eq("id", taskId);
  refresh();
}

/** Move a task's due date, or clear it with an empty date. */
export async function setTaskDue(taskId: string, form: FormData) {
  await requireStaff();
  const due = z.preprocess(blank, z.iso.date().optional()).safeParse(form.get("due_on"));
  if (!z.uuid().safeParse(taskId).success || !due.success) return;
  const supabase = await createClient();
  await supabase.from("tasks").update({ due_on: due.data ?? null }).eq("id", taskId);
  refresh();
}

const Ids = z.array(z.uuid()).min(1).max(200);
const OPEN = ["todo", "in_progress", "waiting"] as const;

/**
 * Whole-job change: move every dated, open task in the list by a number of
 * days (minus moves them earlier). Tasks with no date stay without one.
 */
export async function shiftTasksDue(taskIds: string[], _prev: TaskState, form: FormData): Promise<TaskState> {
  await requireStaff();
  const ids = Ids.safeParse(taskIds);
  const days = z.coerce.number().int().min(-365).max(365).safeParse(form.get("days"));
  if (!ids.success || !days.success || days.data === 0) return { ok: false, message: "Enter a number of days, such as 2 or -1." };
  const supabase = await createClient();
  const { data: rows, error } = await supabase.from("tasks").select("id, due_on").in("id", ids.data).in("status", [...OPEN]).not("due_on", "is", null);
  if (error) return { ok: false, message: "The dates could not be moved." };
  // One write per new date, so tasks that share a day move together.
  const byDate = new Map<string, string[]>();
  for (const r of rows ?? []) {
    const next = addDays(r.due_on!, days.data);
    byDate.set(next, [...(byDate.get(next) ?? []), r.id]);
  }
  const results = await Promise.all([...byDate].map(([due_on, list]) => supabase.from("tasks").update({ due_on }).in("id", list)));
  refresh();
  if (results.some((r) => r.error)) return { ok: false, message: "Some dates could not be moved. Check the list." };
  const n = rows?.length ?? 0;
  if (!n) return { ok: false, message: "None of these tasks has a date to move." };
  const by = Math.abs(days.data);
  return { ok: true, message: `Moved ${n} ${n === 1 ? "date" : "dates"} ${by} ${by === 1 ? "day" : "days"} ${days.data > 0 ? "later" : "earlier"}.` };
}

/** Whole-job change: hand every open task in the list to one person, or to nobody. */
export async function assignTasks(taskIds: string[], _prev: TaskState, form: FormData): Promise<TaskState> {
  await requireStaff();
  const ids = Ids.safeParse(taskIds);
  const who = z.preprocess(blank, z.uuid().optional()).safeParse(form.get("assignee_id"));
  if (!ids.success || !who.success) return { ok: false, message: "Choose who the tasks are for." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").update({ assignee_id: who.data ?? null }).in("id", ids.data).in("status", [...OPEN]).select("id");
  refresh();
  if (error) return { ok: false, message: "The tasks could not be handed over." };
  const n = data?.length ?? 0;
  return { ok: true, message: `${n} ${n === 1 ? "task" : "tasks"} handed over.` };
}

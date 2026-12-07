"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Production board actions, written as the signed-in person. The database
// works the job's stage out from its tasks; nothing here sets a stage.

function refresh(jobId: string) {
  revalidatePath("/production");
  revalidatePath(`/production/${jobId}`);
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/tasks");
  revalidatePath("/");
}

export async function startProduction(jobId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success) return;
  const supabase = await createClient();
  await supabase.rpc("start_production", { p_job: jobId });
  refresh(jobId);
}

export async function finishTask(jobId: string, taskId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(taskId).success) return;
  const supabase = await createClient();
  await supabase
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString(), completed_by: viewer.id })
    .eq("id", taskId)
    .eq("job_id", jobId);
  refresh(jobId);
}

/** Undo: a finished step goes back to open, and the job's stage follows it back. */
export async function reopenTask(jobId: string, taskId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(taskId).success) return;
  const supabase = await createClient();
  await supabase.from("tasks").update({ status: "todo", completed_at: null, completed_by: null }).eq("id", taskId).eq("job_id", jobId).eq("status", "done");
  refresh(jobId);
}

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const Details = z.object({
  assignee_id: z.preprocess(blank, z.uuid().optional()),
  notes: z.preprocess(blank, z.string().trim().max(2000).optional()),
});

/** Who does one step on this job, and a note on it. */
export async function saveTaskDetails(jobId: string, taskId: string, form: FormData) {
  await requireStaff(OFFICE_ROLES);
  const d = Details.safeParse({ assignee_id: form.get("assignee_id"), notes: form.get("notes") });
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(taskId).success || !d.success) return;
  const supabase = await createClient();
  if (d.data.assignee_id) {
    // Only someone on the staff of this company can be given a step; RLS shows no one else.
    const { data: person } = await supabase.from("profiles").select("id").eq("id", d.data.assignee_id).eq("active", true).maybeSingle();
    if (!person) return;
  }
  await supabase
    .from("tasks")
    .update({ assignee_id: d.data.assignee_id ?? null, notes: d.data.notes ?? null })
    .eq("id", taskId)
    .eq("job_id", jobId);
  refresh(jobId);
}

/** The lab's work for the job has been delivered. Only a job at the lab moves. */
export async function markDelivered(jobId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success) return;
  const supabase = await createClient();
  await supabase.from("jobs").update({ status: "delivered" }).eq("id", jobId).eq("status", "at_lab");
  refresh(jobId);
}

/** Tick one team QA finding off as dealt with, or put it back. */
export async function setFindingResolved(jobId: string, findingId: string, resolved: boolean) {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(findingId).success) return;
  const supabase = await createClient();
  await supabase
    .from("job_qa_findings")
    .update(resolved ? { resolved_at: new Date().toISOString(), resolved_by: viewer.id } : { resolved_at: null, resolved_by: null })
    .eq("id", findingId)
    .eq("job_id", jobId);
  revalidatePath("/production");
  revalidatePath(`/production/${jobId}`);
}

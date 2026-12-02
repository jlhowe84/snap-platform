"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fileReply } from "@/lib/chase/replies";

// What the office does with a league's reply to a chase email. Each step is
// checked again in the database as the signed-in person.

function refresh(jobId?: string | null) {
  revalidatePath("/");
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

/** "Snooze until then": the job's reminders wait through the promised date. */
export async function acceptSnooze(replyId: string, jobId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(replyId).success) return;
  const supabase = await createClient();
  await supabase.rpc("chase_snooze_accept", { p_reply: replyId });
  refresh(jobId);
}

export async function dismissSuggestion(replyId: string, jobId: string | null) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(replyId).success) return;
  const supabase = await createClient();
  await supabase.rpc("chase_suggestion_dismiss", { p_reply: replyId });
  refresh(jobId);
}

/** Reminders start again. */
export async function clearSnooze(jobId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success) return;
  const supabase = await createClient();
  await supabase.rpc("chase_snooze_clear", { p_job: jobId });
  refresh(jobId);
}

/** A reply that could be about more than one job: the office says which, or none. */
export async function placeReply(replyId: string, form: FormData) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const choice = String(form.get("job") ?? "");
  const jobId = choice === "none" ? null : choice;
  if (!z.uuid().safeParse(replyId).success || (jobId !== null && !z.uuid().safeParse(jobId).success) || !viewer.companyId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("chase_reply_assign", { p_reply: replyId, p_job: jobId as string });
  if (error) return;
  // The database has just checked this person and this job, so the attached
  // files can now be filed on it (the mailbox is read with the server's key).
  if (jobId) await fileReply(createAdminClient(), viewer.companyId, replyId).catch(() => 0);
  refresh(jobId);
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DESK_ROLES, OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { canAskForRun } from "@/lib/helper/run";
import { refreshCompCounts } from "@/lib/production/comp-refresh";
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

/** When one open step on this job is due; an empty date clears it. Saved as soon as the day is picked. */
export async function saveTaskDue(jobId: string, taskId: string, form: FormData) {
  await requireStaff(OFFICE_ROLES);
  const due = z.preprocess(blank, z.iso.date().optional()).safeParse(form.get("due_on"));
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(taskId).success || !due.success) return;
  const supabase = await createClient();
  await supabase.from("tasks").update({ due_on: due.data ?? null }).eq("id", taskId).eq("job_id", jobId).neq("status", "done");
  refresh(jobId);
}

export type CouponDetailsState = { ok: boolean; message: string } | null;

const CouponDetails = z.object({
  coupon: z.preprocess(blank, z.string().trim().max(40).regex(/^[A-Za-z0-9_-]+$/).optional()),
  expires_on: z.preprocess(blank, z.iso.date().optional()),
});

/** The job's coupon code and the day it stops working, as shown under a step with a copy block. */
export async function saveCouponDetails(jobId: string, _prev: CouponDetailsState, form: FormData): Promise<CouponDetailsState> {
  await requireStaff(OFFICE_ROLES);
  const d = CouponDetails.safeParse({ coupon: form.get("coupon"), expires_on: form.get("expires_on") });
  if (!z.uuid().safeParse(jobId).success || !d.success) {
    return { ok: false, message: "A coupon code is letters and numbers only, up to 40, and the expiry needs a real date." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .update({ coupon: d.data.coupon ? d.data.coupon.toUpperCase() : null, coupon_expires_on: d.data.expires_on ?? null })
    .eq("id", jobId)
    .select("id");
  if (error || !data?.length) return { ok: false, message: "The coupon details could not be saved." };
  refresh(jobId);
  return { ok: true, message: "Saved." };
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

/** Tick one team's composite done on the Teams board, or put it back. */
export async function setTeamDone(jobId: string, teamId: string, done: boolean) {
  const viewer = await requireStaff(DESK_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(teamId).success) return;
  const supabase = await createClient();
  await supabase
    .from("job_comp_teams")
    .update(done ? { done_at: new Date().toISOString(), done_by: viewer.id } : { done_at: null, done_by: null })
    .eq("id", teamId)
    .eq("job_id", jobId);
  revalidatePath("/production");
  revalidatePath(`/production/${jobId}`);
  revalidatePath(`/production/${jobId}/teams`);
}

const TeamFields = z.object({
  graphic_name: z.string().trim().max(200),
  sponsors: z.string().trim().max(500),
  notes: z.string().trim().max(2000),
});

/** Save what people type on a team's row: the name on the composite, sponsors, notes. */
export async function saveTeamFields(jobId: string, teamId: string, form: FormData) {
  await requireStaff(DESK_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(teamId).success) return;
  const parsed = TeamFields.safeParse({
    graphic_name: form.get("graphic_name") ?? "",
    sponsors: form.get("sponsors") ?? "",
    notes: form.get("notes") ?? "",
  });
  if (!parsed.success) return;
  const supabase = await createClient();
  await supabase
    .from("job_comp_teams")
    .update({ graphic_name: parsed.data.graphic_name || null, sponsors: parsed.data.sponsors || null, notes: parsed.data.notes || null })
    .eq("id", teamId)
    .eq("job_id", jobId);
  revalidatePath(`/production/${jobId}/teams`);
}

/** Read the job's teams from Captura again. */
export async function refreshTeamCounts(jobId: string) {
  const viewer = await requireStaff(DESK_ROLES);
  if (!z.uuid().safeParse(jobId).success) return;
  // The job must be one this person can see; the read itself runs as the server.
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (!job) return;
  await refreshCompCounts(viewer.companyId, jobId);
  revalidatePath("/production");
  revalidatePath(`/production/${jobId}`);
  revalidatePath(`/production/${jobId}/teams`);
}

export type ProofFormState = { ok: boolean; message: string } | null;

/** Send a proof of the picked teams' composites to one address, from the Teams board. */
export async function sendProof(jobId: string, _prev: ProofFormState, form: FormData): Promise<ProofFormState> {
  const viewer = await requireStaff(DESK_ROLES);
  if (!viewer.companyId || !z.uuid().safeParse(jobId).success) return { ok: false, message: "That job was not found." };
  const { ProofRequest } = await import("@/lib/production/proofs");
  const parsed = ProofRequest.safeParse({
    email: form.get("email") ?? "",
    name: form.get("name") ?? "",
    message: form.get("message") ?? "",
    teams: form.getAll("team").filter((v): v is string => typeof v === "string"),
  });
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { ok: false, message: field === "teams" ? "Tick at least one team to include." : field === "email" ? "Type the email address to send it to." : "Check the name and note: they are too long." };
  }
  // The job must be one this person can see; the send itself runs on the server.
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, message: "That job was not found." };
  const { sendCompProof } = await import("@/lib/production/proof-send");
  const { liveSiteUrl } = await import("@/lib/site-url");
  const { headers } = await import("next/headers");
  const result = await sendCompProof({ companyId: viewer.companyId, authorId: viewer.id, jobId, request: parsed.data, baseUrl: liveSiteUrl(await headers()) });
  revalidatePath(`/production/${jobId}/teams`);
  revalidatePath(`/production/${jobId}`);
  revalidatePath("/support");
  if (!result.ok) return { ok: false, message: `Not sent. ${result.message}` };
  const what = result.teams === 1 ? "1 team" : `${result.teams} teams`;
  return {
    ok: true,
    message: result.testMode
      ? `Test mode: the proof of ${what} went only to the test address, not to ${result.sentTo}. The link in it works, so you can try it.`
      : `Proof of ${what} sent to ${result.sentTo}.`,
  };
}

/** Close a proof's link, so it stops showing the pictures. */
export async function revokeProof(jobId: string, proofId: string) {
  const viewer = await requireStaff(DESK_ROLES);
  if (!z.uuid().safeParse(jobId).success || !z.uuid().safeParse(proofId).success) return;
  const supabase = await createClient();
  await supabase.from("comp_proofs").update({ revoked_at: new Date().toISOString(), revoked_by: viewer.id }).eq("id", proofId).eq("job_id", jobId).is("revoked_at", null);
  revalidatePath(`/production/${jobId}/teams`);
  revalidatePath(`/production/${jobId}`);
}

/**
 * Ask the iMac helper to check one job's team folders now. Nothing is added
 * while an earlier request is still on its way, so pressing twice asks once.
 */
export async function requestTeamCheck(jobId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(jobId).success) return;
  const supabase = await createClient();
  const [{ data: last }, { data: helper }] = await Promise.all([
    supabase
      .from("helper_run_requests")
      .select("state, requested_at, started_at, finished_at, summary")
      .eq("job_id", jobId)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("helper_status"),
  ]);
  if (canAskForRun(last ?? null, helper?.[0] ?? null, Date.now())) {
    await supabase.from("helper_run_requests").insert({ company_id: viewer.companyId, job_id: jobId, requested_by: viewer.id });
  }
  revalidatePath(`/production/${jobId}`);
  revalidatePath(`/production/${jobId}/teams`);
}

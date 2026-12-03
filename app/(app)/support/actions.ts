"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SUPPORT_ROLES, isSupportKind, isSupportStatus } from "@/lib/support/labels";
import { unfilledNotes } from "@/lib/support/saved";
import { splitAddresses } from "@/lib/mail/addresses";
import { OUTBOX_MAX_BYTES, outboxMime } from "@/lib/support/outbox-types";

// The support desk. People work a conversation (who has it, where it stands,
// what it is about) and add notes. RLS and a database guard keep the mail
// itself out of reach. Mail leaves only through lib/mail (reply, compose).

export type SupportState = { ok: boolean; message: string } | null;

/** Reads new mail from the support mailbox now. Read only. */
export async function checkMail(): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const { runSupportSync } = await import("@/lib/support/sync");
  try {
    const results = await runSupportSync(viewer.companyId);
    revalidatePath("/support");
    if (results.length === 0) return { ok: false, message: "No support mailbox is set up yet." };
    const failed = results.find((r) => r.error && !r.partial);
    if (failed) return { ok: false, message: `Could not read the mailbox. ${failed.error}` };
    const added = results.reduce((n, r) => n + r.messages, 0);
    const more = results.some((r) => r.partial);
    const found = added === 0 ? "No new mail." : `${added} new ${added === 1 ? "message" : "messages"}.`;
    return { ok: true, message: more ? `${found} There is more to read. Check again.` : found };
  } catch {
    return { ok: false, message: "Could not read the mailbox." };
  }
}

const Work = z.object({
  status: z.string(),
  assignee: z.union([z.literal(""), z.uuid()]),
  category: z.string().trim().max(60),
});

export async function saveConversation(id: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  const parsed = Work.safeParse({
    status: form.get("status"),
    assignee: form.get("assignee") ?? "",
    category: form.get("category") ?? "",
  });
  if (!conversationId.success || !parsed.success) return { ok: false, message: "Check the fields and try again." };
  const status = parsed.data.status;
  if (!isSupportStatus(status)) return { ok: false, message: "Check the fields and try again." };

  const supabase = await createClient();
  if (parsed.data.assignee) {
    // Only someone who can open the support desk can hold a conversation.
    const { data: roles } = await supabase.from("profile_roles").select("role").eq("profile_id", parsed.data.assignee);
    if (!(roles ?? []).some((r) => (SUPPORT_ROLES as readonly string[]).includes(r.role))) {
      return { ok: false, message: "That person does not work the support desk." };
    }
  }
  const { data, error } = await supabase
    .from("support_conversations")
    .update({
      status,
      assignee_id: parsed.data.assignee || null,
      category: parsed.data.category || null,
    })
    .eq("id", conversationId.data)
    .select("id");
  if (error || !data?.length) return { ok: false, message: "Could not save. Try again." };
  revalidatePath("/support");
  revalidatePath(`/support/${conversationId.data}`);
  return { ok: true, message: "Saved." };
}

/** Moves a conversation between planning mail and customer support. The database records who moved it. */
export async function moveConversation(id: string, kind: string) {
  await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().parse(id);
  if (!isSupportKind(kind)) return;
  const supabase = await createClient();
  await supabase.from("support_conversations").update({ kind }).eq("id", conversationId);
  revalidatePath("/support");
  revalidatePath(`/support/${conversationId}`);
}

export async function takeConversation(id: string) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().parse(id);
  const supabase = await createClient();
  await supabase.from("support_conversations").update({ assignee_id: viewer.id }).eq("id", conversationId);
  revalidatePath("/support");
  revalidatePath(`/support/${conversationId}`);
}

export async function addNote(id: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  const body = z.string().trim().min(1).max(5000).safeParse(form.get("body"));
  if (!conversationId.success || !body.success) return { ok: false, message: "Write a note first (5,000 characters at most)." };
  const forWhom = form.get("for");
  const supabase = await createClient();
  // A note for a teammate: the server checks who can be named, tells them, and adds the task when asked.
  if (typeof forWhom === "string" && forWhom !== "") {
    const who = z.uuid().safeParse(forWhom);
    const due = z.iso.date().safeParse(form.get("due_on"));
    const task = form.get("task") === "on";
    if (!who.success) return { ok: false, message: "Pick a person from the list." };
    const { error } = await supabase.rpc("support_note_for", {
      p_conversation: conversationId.data, p_for: who.data, p_body: body.data, p_task: task, p_due: task && due.success ? due.data : undefined,
    });
    if (error) return { ok: false, message: "Could not save the note. Try again." };
    revalidatePath(`/support/${conversationId.data}`);
    revalidatePath("/support");
    revalidatePath("/tasks");
    return { ok: true, message: task ? "Note added and task given." : "Note added. They have been told." };
  }
  const { error } = await supabase.from("support_messages").insert({
    company_id: viewer.companyId,
    conversation_id: conversationId.data,
    direction: "note",
    author_id: viewer.id,
    body_text: body.data,
  });
  if (error) return { ok: false, message: "Could not save the note. Try again." };
  revalidatePath(`/support/${conversationId.data}`);
  revalidatePath("/support");
  return { ok: true, message: "Note added." };
}

/** Marks a note left for a teammate as answered. */
export async function markNoteAnswered(conversationId: string, messageId: string) {
  await requireStaff(SUPPORT_ROLES);
  if (!z.uuid().safeParse(conversationId).success || !z.uuid().safeParse(messageId).success) return;
  const supabase = await createClient();
  await supabase.rpc("support_note_answered", { p_message: messageId });
  revalidatePath(`/support/${conversationId}`);
  revalidatePath("/support");
}

const Waiting = z.array(z.object({ path: z.string().min(1).max(400), name: z.string().min(1).max(200) })).max(8);

/** The files the form says are waiting, or null when the field is not what the form writes. */
function waitingFiles(form: FormData) {
  const raw = form.get("files");
  if (raw === null || raw === "") return [];
  try {
    const parsed = Waiting.safeParse(JSON.parse(String(raw)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The formatted version of a message, cleaned, or null when it is plain. */
async function formatted(form: FormData, field: string) {
  const raw = String(form.get(`${field}_html`) ?? "");
  if (!raw.trim() || raw.length > 200_000) return null;
  const { cleanHtml, hasFormatting, richToText } = await import("@/lib/mail/rich");
  const clean = cleanHtml(raw);
  return hasFormatting(clean) ? { html: clean, text: richToText(clean) } : null;
}

export type AttachStart = { ok: true; path: string; token: string; mime: string } | { ok: false; message: string };

/** Gives the browser a one-time link to upload one file that will go out on an email. */
export async function startAttachment(file: { name: string; size: number }): Promise<AttachStart> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const parsed = z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().positive().max(OUTBOX_MAX_BYTES) }).safeParse(file);
  if (!parsed.success) return { ok: false, message: "That file is empty or over 10 MB." };
  if (!outboxMime(parsed.data.name)) return { ok: false, message: "That kind of file cannot be sent from here." };
  try {
    const { outboxUploadLink } = await import("@/lib/support/outbox");
    return { ok: true, ...(await outboxUploadLink(viewer.companyId, viewer.id, parsed.data.name)) };
  } catch {
    return { ok: false, message: "The upload could not start. Try again." };
  }
}

/** Removes a waiting file the person took off the email. */
export async function removeAttachment(path: string) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  if (typeof path !== "string" || path.length > 400) return;
  const { removeOutboxFiles } = await import("@/lib/support/outbox");
  await removeOutboxFiles(viewer.companyId, viewer.id, [path]);
}

const AFTER = ["waiting_customer", "open", "closed"] as const;

/**
 * Sends a reply to the customer from the conversation's mailbox. While test
 * mode is on it goes to the test address only and is kept as a note.
 */
/**
 * Attaches a conversation to a job by hand, or removes it from its job. The
 * league follows the job. RLS decides which jobs and conversations the person
 * can reach.
 */
export async function attachJob(id: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  if (!conversationId.success) return { ok: false, message: "That conversation was not found." };
  const supabase = await createClient();
  let change: { job_id: string | null; organization_id?: string | null };
  if (form.get("remove") === "1") {
    change = { job_id: null };
  } else {
    const jobId = z.uuid().safeParse(form.get("job"));
    if (!jobId.success) return { ok: false, message: "Pick a job from the list first." };
    const { data: job } = await supabase.from("jobs").select("id, org_id").eq("id", jobId.data).maybeSingle();
    if (!job) return { ok: false, message: "That job was not found." };
    change = { job_id: job.id, organization_id: job.org_id };
  }
  const { data, error } = await supabase.from("support_conversations").update(change).eq("id", conversationId.data).select("id, job_id");
  if (error || !data?.length) return { ok: false, message: "The job could not be saved. Try again." };
  revalidatePath(`/support/${conversationId.data}`);
  revalidatePath("/support");
  if (change.job_id) revalidatePath(`/jobs/${change.job_id}`);
  return { ok: true, message: change.job_id ? "Attached to the job." : "Removed from the job." };
}

/** Closes a conversation without sending anything. */
export async function closeConversation(id: string): Promise<SupportState> {
  await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  if (!conversationId.success) return { ok: false, message: "That conversation was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("support_conversations")
    .update({ status: "closed" })
    .eq("id", conversationId.data)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, message: "The conversation could not be closed." };
  revalidatePath("/support");
  revalidatePath(`/support/${conversationId.data}`);
  return { ok: true, message: "Conversation closed. Nothing was sent." };
}

export async function sendReply(id: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  const body = z.string().trim().min(1).max(20000).safeParse(form.get("body"));
  const after = z.enum(AFTER).safeParse(form.get("after") ?? "waiting_customer");
  if (!conversationId.success || !body.success || !after.success) {
    return { ok: false, message: "Write a reply first (20,000 characters at most)." };
  }
  // A note left for the person to fill in must never reach a customer.
  const notes = unfilledNotes(body.data);
  if (notes.length > 0) {
    return { ok: false, message: `Not sent. Fill in or remove ${notes.join(", ")} first.` };
  }
  // RLS decides whether this person can see the conversation at all.
  const supabase = await createClient();
  const { data: mine } = await supabase.from("support_conversations").select("id").eq("id", conversationId.data).maybeSingle();
  if (!mine) return { ok: false, message: "That conversation was not found." };

  const waiting = waitingFiles(form);
  if (!waiting) return { ok: false, message: "The attachments could not be read. Remove them and attach them again." };
  const { loadOutboxFiles, removeOutboxFiles } = await import("@/lib/support/outbox");
  const files = await loadOutboxFiles(viewer.companyId, viewer.id, waiting);
  if (!files.ok) return files;
  const rich = await formatted(form, "body");

  const { sendSupportReply } = await import("@/lib/mail/reply");
  const result = await sendSupportReply({
    companyId: viewer.companyId,
    authorId: viewer.id,
    conversationId: conversationId.data,
    body: rich?.text || body.data,
    html: rich?.html ?? null,
    attachments: files.files,
  });
  revalidatePath(`/support/${conversationId.data}`);
  if (!result.ok) return result;
  // The email has left with its files; the waiting copies are no longer needed.
  await removeOutboxFiles(viewer.companyId, viewer.id, waiting.map((f) => f.path));
  if (result.testMode) {
    // Nothing reached the customer, so the conversation stays where it is,
    // unless the person asked to close it.
    if (after.data === "closed") {
      await supabase.from("support_conversations").update({ status: "closed" }).eq("id", conversationId.data);
      revalidatePath("/support");
    }
    return {
      ok: true,
      message: `Test mode is on, so this went only to ${result.sentTo.join(", ")}. The customer did not get it.${after.data === "closed" ? " The conversation is closed." : ""}`,
    };
  }
  await supabase.from("support_conversations").update({ status: after.data }).eq("id", conversationId.data);
  revalidatePath("/support");
  return { ok: true, message: after.data === "closed" ? "Reply sent and conversation closed." : "Reply sent." };
}

const Compose = z.object({
  job: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20000),
});

/**
 * Sends a new planning email to a job's contacts, from the planning address.
 * While test mode is on it goes to the test address only. It starts a
 * planning conversation tied to the job.
 */
export async function composeEmail(_prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const parsed = Compose.safeParse({ job: form.get("job"), subject: form.get("subject") ?? "", body: form.get("body") ?? "" });
  if (!parsed.success) return { ok: false, message: "Write a subject and a message first." };
  const to = [...form.getAll("to").map(String), ...splitAddresses(String(form.get("other") ?? ""))];
  if (to.length === 0) return { ok: false, message: "Pick at least one person to send to." };
  const notes = unfilledNotes(parsed.data.body);
  if (notes.length > 0) return { ok: false, message: `Not sent. Fill in or remove ${notes.join(", ")} first.` };
  // RLS decides whether this person can see the job at all.
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id").eq("id", parsed.data.job).maybeSingle();
  if (!job) return { ok: false, message: "That job was not found." };

  const waiting = waitingFiles(form);
  if (!waiting) return { ok: false, message: "The attachments could not be read. Remove them and attach them again." };
  const { loadOutboxFiles, removeOutboxFiles } = await import("@/lib/support/outbox");
  const files = await loadOutboxFiles(viewer.companyId, viewer.id, waiting);
  if (!files.ok) return files;
  const rich = await formatted(form, "body");

  const { sendPlanningEmail } = await import("@/lib/mail/compose");
  const result = await sendPlanningEmail({
    companyId: viewer.companyId,
    authorId: viewer.id,
    jobId: job.id,
    to,
    subject: parsed.data.subject,
    body: rich?.text || parsed.data.body,
    html: rich?.html ?? null,
    attachments: files.files,
  });
  if (!result.ok) return result;
  await removeOutboxFiles(viewer.companyId, viewer.id, waiting.map((f) => f.path));
  revalidatePath("/support");
  revalidatePath(`/jobs/${job.id}`);
  if (result.conversationId) redirect(`/support/${result.conversationId}`);
  return { ok: true, message: "Email sent." };
}

const Invite = z.object({
  job: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20000),
  contacts: z.array(z.uuid()).min(1).max(5),
});

/**
 * Sends a portal invite from the New email page: one email and one fresh
 * portal link for each person picked. Making a portal link is office work,
 * so this asks for an office role, the same as the job page's link maker.
 */
export async function sendInvite(_prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const picked = form.getAll("contact").map(String);
  if (picked.length === 0) return { ok: false, message: "Pick at least one person to invite." };
  const parsed = Invite.safeParse({ job: form.get("job"), subject: form.get("subject") ?? "", body: form.get("body") ?? "", contacts: picked });
  if (!parsed.success) return { ok: false, message: picked.length > 5 ? "Invite 5 people at most at one time." : "Write a subject and a message first." };
  const rich = await formatted(form, "body");
  const body = rich?.text || parsed.data.body;
  const { inviteProblem, withoutInviteBlanks } = await import("@/lib/portal/invite");
  const problem = inviteProblem(body);
  if (problem) return { ok: false, message: `Not sent. ${problem}` };
  const notes = unfilledNotes(withoutInviteBlanks(body));
  if (notes.length > 0) return { ok: false, message: `Not sent. Fill in or remove ${notes.join(", ")} first.` };
  // RLS decides whether this person can see the job at all.
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id").eq("id", parsed.data.job).maybeSingle();
  if (!job) return { ok: false, message: "That job was not found." };

  const waiting = waitingFiles(form);
  if (!waiting) return { ok: false, message: "The attachments could not be read. Remove them and attach them again." };
  const { loadOutboxFiles, removeOutboxFiles } = await import("@/lib/support/outbox");
  const files = await loadOutboxFiles(viewer.companyId, viewer.id, waiting);
  if (!files.ok) return files;
  // The company's coordinator guides ride along unless the sender unticked them.
  const attachments = [...files.files];
  const { GUIDE_KINDS, GUIDE_LABEL } = await import("@/lib/portal/guide-types");
  for (const kind of GUIDE_KINDS) {
    if (form.get(GUIDE_LABEL[kind].field) !== "on") continue;
    const { guideAttachment } = await import("@/lib/portal/guide");
    const guide = await guideAttachment(viewer.companyId, kind);
    if (!guide) return { ok: false, message: `Not sent. The ${GUIDE_LABEL[kind].name.toLowerCase()} could not be read. Untick it, or add it again in Settings, Messages.` };
    attachments.push(guide);
  }
  const { OUTBOX_MAX_BYTES } = await import("@/lib/support/outbox-types");
  if (attachments.reduce((n, f) => n + f.content.byteLength, 0) > OUTBOX_MAX_BYTES) return { ok: false, message: "Not sent. The attachments and guides are over 10 MB together." };

  const { sendPortalInvites } = await import("@/lib/mail/invite");
  const { liveSiteUrl } = await import("@/lib/site-url");
  const { headers } = await import("next/headers");
  const result = await sendPortalInvites({
    companyId: viewer.companyId,
    authorId: viewer.id,
    jobId: job.id,
    contactIds: parsed.data.contacts,
    subject: parsed.data.subject,
    body,
    html: rich?.html ?? null,
    attachments,
    baseUrl: liveSiteUrl(await headers()),
  });
  if (!result.ok) return result;
  await removeOutboxFiles(viewer.companyId, viewer.id, waiting.map((f) => f.path));
  revalidatePath("/support");
  revalidatePath(`/jobs/${job.id}`);
  revalidatePath("/");
  const names = result.sent.map((p) => p.name).join(", ");
  const trouble = result.failed.map((f) => `${f.name}: ${f.message}`).join(" ");
  if (trouble) return { ok: false, message: `Sent to ${names}, each with their own link. Not everything went through. ${trouble}` };
  return {
    ok: true,
    message: result.testMode
      ? `Test mode is on, so ${result.sent.length === 1 ? "this" : "these"} went only to the test address. ${names} did not get ${result.sent.length === 1 ? "it" : "them"}. Each test email holds a working link you can try in a private window.`
      : `Invite sent to ${names}${result.sent.length > 1 ? ", each with their own link" : ""}.`,
  };
}

export type DraftState = { ok: true; draft: string; found: string[] } | { ok: false; message: string };

/** Writes a suggested reply for the reply box. Nothing is sent or saved. */
export async function draftReply(id: string): Promise<DraftState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  if (!conversationId.success) return { ok: false, message: "That conversation was not found." };
  const { draftSupportReply } = await import("@/lib/support/draft");
  return draftSupportReply(viewer, conversationId.data);
}

const Saved = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(10000),
  category: z.string().trim().max(60),
});

export async function saveSavedReply(id: string | null, _prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const parsed = Saved.safeParse({ title: form.get("title"), body: form.get("body"), category: form.get("category") ?? "" });
  if (!parsed.success) return { ok: false, message: "A saved reply needs a title and some text." };
  const row = { title: parsed.data.title, body: parsed.data.body, category: parsed.data.category || null };
  const supabase = await createClient();
  if (id) {
    const replyId = z.uuid().safeParse(id);
    if (!replyId.success) return { ok: false, message: "That saved reply was not found." };
    const { data, error } = await supabase.from("support_saved_replies").update(row).eq("id", replyId.data).select("id");
    if (error || !data?.length) return { ok: false, message: "Could not save. Try again." };
  } else {
    const { error } = await supabase.from("support_saved_replies").insert({ ...row, company_id: viewer.companyId, created_by: viewer.id });
    if (error) return { ok: false, message: "Could not save. Try again." };
  }
  revalidatePath("/support/replies");
  return { ok: true, message: "Saved." };
}

export async function setSavedReplyActive(id: string, active: boolean) {
  await requireStaff(SUPPORT_ROLES);
  const replyId = z.uuid().parse(id);
  const supabase = await createClient();
  await supabase.from("support_saved_replies").update({ active }).eq("id", replyId);
  revalidatePath("/support/replies");
}

/**
 * Blocks the sender of a conversation: that address, or everyone at its
 * domain. The database checks what may be blocked, hides the sender's
 * conversations and records who did it.
 */
export async function blockSender(id: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  await requireStaff(SUPPORT_ROLES);
  const conversationId = z.uuid().safeParse(id);
  const scope = form.get("scope");
  if (!conversationId.success || (scope !== "address" && scope !== "domain")) return { ok: false, message: "Choose what to block." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("support_block_sender", { p_conversation: conversationId.data, p_scope: scope });
  if (error) {
    const { blockProblem } = await import("@/lib/support/blocked");
    return { ok: false, message: blockProblem(error.message) };
  }
  revalidatePath("/support");
  redirect("/support/blocked?done=1");
}

export async function unblockSender(blockId: string) {
  await requireStaff(SUPPORT_ROLES);
  const supabase = await createClient();
  await supabase.rpc("support_unblock_sender", { p_block: z.uuid().parse(blockId) });
  revalidatePath("/support");
  revalidatePath("/support/blocked");
}

/**
 * Saves an email signature: your own, or (for an owner or admin) someone
 * else's. The HTML is rebuilt from the allow-list before it is stored, and
 * RLS has the last word on whose row may change.
 */
export async function saveSignature(personId: string, _prev: SupportState, form: FormData): Promise<SupportState> {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const id = z.uuid().safeParse(personId);
  if (!id.success) return { ok: false, message: "That person was not found." };
  const { ADMIN_ROLES, hasAnyRole } = await import("@/lib/auth");
  if (id.data !== viewer.id && !hasAnyRole(viewer, ADMIN_ROLES)) return { ok: false, message: "Only an owner or admin can change someone else's signature." };
  const raw = String(form.get("signature_html") ?? "");
  if (raw.length > 100_000) return { ok: false, message: "That signature is too long." };
  const { cleanHtml, richToText } = await import("@/lib/mail/rich");
  const clean = cleanHtml(raw);
  const empty = !richToText(clean).trim();
  if (!empty && clean.length > 8000) return { ok: false, message: "That signature is too long. Shorten it and save again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ signature_html: empty ? null : clean }).eq("id", id.data).select("id");
  if (error || !data?.length) return { ok: false, message: "The signature could not be saved." };
  revalidatePath("/support");
  return { ok: true, message: empty ? "Signature removed." : "Signature saved." };
}

export type JobOption = { id: string; label: string };

/** Every job the person can see, newest photo day first, for attaching a conversation by hand. */
export async function jobChoices(): Promise<JobOption[]> {
  await requireStaff(SUPPORT_ROLES);
  const supabase = await createClient();
  const [{ data: allJobs }, { data: jobDays }] = await Promise.all([
    supabase.from("jobs").select("id, name, organizations(name)").limit(3000),
    supabase.from("photo_days").select("job_id, date").order("date").limit(10000),
  ]);
  const firstDay = new Map<string, string>();
  for (const d of jobDays ?? []) if (!firstDay.has(d.job_id)) firstDay.set(d.job_id, d.date);
  const monthOf = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" });
  return (allJobs ?? [])
    .map((j) => {
      const day = firstDay.get(j.id) ?? null;
      const org = (j.organizations as { name: string } | null)?.name;
      const name = org && !j.name.toLowerCase().includes(org.toLowerCase()) ? `${org}: ${j.name}` : j.name;
      return { id: j.id, day, label: day ? `${name} (${monthOf.format(new Date(`${day}T00:00:00Z`))})` : `${name} (no photo day)` };
    })
    .sort((a, b) => (b.day ?? "0").localeCompare(a.day ?? "0") || a.label.localeCompare(b.label))
    .map(({ id, label }) => ({ id, label }));
}

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { allowedMailboxes, createGmailClient, loadServiceAccount } from "@/lib/gmail/client";
import { guardMail, mailSettingsFrom, MailBlockedError } from "./guard";
import { buildMime, type MailAttachment, isPlainAddress, toRaw } from "./mime";
import { attachedNote, emailHtml } from "./rich";
import { fromAddress } from "./from";
import { senderName } from "./reply";

// A new planning email a person writes to a job's contacts. It runs on the
// server with the service role, after the caller has checked the signed-in
// person may work the support desk and can see the job. Like every send, the
// recipients pass lib/mail/guard.ts.
//
// The email leaves from the shared mailbox as the planning address, in the
// writer's name, and starts a planning conversation tied to the job.
//
// Live: the conversation keeps the Gmail thread, so the contact's reply
// lands in it at the next mail sync.
//
// Test mode: the email goes only to the test recipient. The conversation is
// kept with a note that says so. It keeps the Gmail thread too, so the tester
// can answer the test email and see that answer arrive here the way a
// contact's would (lib/support/parse.ts counts the tester as the contact on
// such a thread).

export type ComposeResult =
  | { ok: true; testMode: boolean; sentTo: string[]; conversationId: string | null }
  | { ok: false; message: string; /** The mail left, but it could not be saved here. */ sent?: true };

export const COMPOSE_MAX_TO = 5;
export const COMPOSE_MAX_SUBJECT = 200;
export const COMPOSE_MAX_BODY = 20_000;

export async function sendPlanningEmail(input: {
  companyId: string;
  authorId: string;
  jobId: string;
  to: string[];
  subject: string;
  body: string;
  /** The formatted version, already cleaned (lib/mail/rich.ts). */
  html?: string | null;
  attachments?: MailAttachment[];
}): Promise<ComposeResult> {
  const body = input.body.replace(/\r\n/g, "\n").trim();
  const subject = input.subject.replace(/[\r\n]+/g, " ").trim();
  const to = [...new Set(input.to.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (!subject || subject.length > COMPOSE_MAX_SUBJECT) return { ok: false, message: "Write a subject first (200 characters at most)." };
  if (!body || body.length > COMPOSE_MAX_BODY) return { ok: false, message: "Write a message first (20,000 characters at most)." };
  if (to.length === 0) return { ok: false, message: "Pick at least one person to send to." };
  if (to.length > COMPOSE_MAX_TO) return { ok: false, message: `Send to ${COMPOSE_MAX_TO} addresses at most.` };
  if (to.some((a) => !isPlainAddress(a))) return { ok: false, message: "One of the addresses is not an email address." };

  const attachments = input.attachments ?? [];
  const admin = createAdminClient();
  const [{ data: job }, { data: rows }, { data: author }, { data: company }, { data: people }] = await Promise.all([
    admin.from("jobs").select("id, org_id").eq("id", input.jobId).eq("company_id", input.companyId).maybeSingle(),
    admin
      .from("settings")
      .select("key, value")
      .eq("company_id", input.companyId)
      .in("key", ["mail.test_mode", "mail.test_recipient", "mail.mailboxes", "mail.from_planning", "mail.from_support"]),
    admin.from("profiles").select("full_name").eq("id", input.authorId).eq("company_id", input.companyId).maybeSingle(),
    admin.from("companies").select("name").eq("id", input.companyId).maybeSingle(),
    admin.from("job_contacts").select("contacts(full_name, email)").eq("job_id", input.jobId).eq("company_id", input.companyId),
  ]);
  if (!job) return { ok: false, message: "That job was not found." };

  const settings = mailSettingsFrom(rows ?? []);
  if (settings.testMode && !settings.testRecipient) {
    return { ok: false, message: "No test address is set yet, so nothing was sent." };
  }
  const boxes = allowedMailboxes(rows ?? []);
  const mailbox = boxes[0]?.toLowerCase();
  if (!mailbox) return { ok: false, message: "No mailbox is set up to send from." };

  let sa;
  try {
    sa = await loadServiceAccount(input.companyId);
  } catch {
    return { ok: false, message: "The Workspace key could not be read." };
  }
  if (!sa) return { ok: false, message: "No Workspace key is stored yet." };

  try {
    const from = fromAddress(rows ?? [], "planning", mailbox);
    const guarded = guardMail({ to, subject }, settings);
    const gmail = createGmailClient(sa, mailbox, boxes);
    const sent = await gmail.sendRaw(
      toRaw(buildMime({ from, fromName: senderName(author?.full_name, company?.name), to: guarded.to, subject: guarded.subject, body, html: input.html ? emailHtml(input.html) : null, attachments })),
    );

    // The first address is who the conversation is with; a contact's name is
    // shown when the address is theirs.
    const known = (people ?? [])
      .map((p) => p.contacts as { full_name: string; email: string | null } | null)
      .find((c) => (c?.email ?? "").toLowerCase().includes(to[0]));
    const { data: conversation, error: convError } = await admin
      .from("support_conversations")
      .insert({
        company_id: input.companyId,
        mailbox,
        gmail_thread_id: sent.threadId,
        subject,
        customer_email: to[0],
        customer_name: known?.full_name ?? null,
        status: "waiting_customer",
        kind: "planning",
        job_id: job.id,
        organization_id: job.org_id,
        assignee_id: input.authorId,
      })
      .select("id")
      .single();
    // The mail left; say so, so nobody sends it twice.
    const saved = { ok: false as const, sent: true as const, message: "The email was sent, but it could not be saved here. Do not send it again." };
    if (convError || !conversation) return saved;

    const stored = settings.testMode
      ? await admin.from("support_messages").insert({
          company_id: input.companyId,
          conversation_id: conversation.id,
          direction: "note",
          author_id: input.authorId,
          body_text: `Test email. It went only to ${guarded.to.join(", ")}; ${to.join(", ")} did not get it. A reply to it from ${guarded.to.join(", ")} will show here as if the contact had answered.\n\n${body}${attachedNote(attachments)}`,
        })
      : await admin.from("support_messages").insert({
          company_id: input.companyId,
          conversation_id: conversation.id,
          direction: "out",
          gmail_message_id: sent.id,
          from_address: from,
          to_addresses: guarded.to,
          body_text: body,
          author_id: input.authorId,
        });
    if (stored.error) return saved;
    return { ok: true, testMode: settings.testMode, sentTo: guarded.to, conversationId: conversation.id };
  } catch (e) {
    const message =
      e instanceof MailBlockedError
        ? e.message
        : e instanceof Error && /^(Gmail|Google) /.test(e.message)
          ? `${e.message}.`
          : "The email could not be sent.";
    return { ok: false, message };
  }
}

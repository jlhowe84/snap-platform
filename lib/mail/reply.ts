import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { allowedMailboxes, createGmailClient, loadServiceAccount } from "@/lib/gmail/client";
import { guardMail, testThreadSubject, mailSettingsFrom, MailBlockedError } from "./guard";
import { buildMime, type MailAttachment, isPlainAddress, replySubject, toRaw } from "./mime";
import { firstNameOf } from "@/lib/support/saved";
import { attachedNote, emailHtml } from "./rich";
import { fromAddress, replyKind } from "./from";
import { labeledMailboxes, openLabeledMailbox } from "@/lib/gmail/labeled";

// A support reply written by a person. It runs on the server with the service
// role, after the caller has checked the signed-in person may work the
// support desk. Like every send, the recipient passes lib/mail/guard.ts.
//
// Live: the reply goes to the customer from the conversation's own mailbox,
// inside the same Gmail thread, and is stored as an "out" message in the
// sender's name. The later mail sync meets the same Gmail id and skips it.
//
// Test mode: the reply goes only to the test recipient, outside the
// customer's thread, and is stored as a staff note that says so. The
// conversation's reply times and status are left alone, because the customer
// did not get anything.

export type ReplyResult =
  | { ok: true; testMode: boolean; sentTo: string[] }
  | { ok: false; message: string };

const MAX_BODY = 20_000;

export async function sendSupportReply(input: {
  companyId: string;
  authorId: string;
  conversationId: string;
  body: string;
  /** The formatted version, already cleaned (lib/mail/rich.ts). */
  html?: string | null;
  attachments?: MailAttachment[];
}): Promise<ReplyResult> {
  const body = input.body.replace(/\r\n/g, "\n").trim();
  if (!body || body.length > MAX_BODY) return { ok: false, message: "Write a reply first (20,000 characters at most)." };

  const attachments = input.attachments ?? [];
  const admin = createAdminClient();
  const [{ data: conversation }, { data: rows }, { data: author }, { data: company }] = await Promise.all([
    admin
      .from("support_conversations")
      .select("id, mailbox, gmail_thread_id, subject, customer_email")
      .eq("id", input.conversationId)
      .eq("company_id", input.companyId)
      .maybeSingle(),
    admin
      .from("settings")
      .select("key, value")
      .eq("company_id", input.companyId)
      .in("key", ["mail.test_mode", "mail.test_recipient", "mail.mailboxes", "mail.from_planning", "mail.from_support", "mail.label_mailboxes"]),
    admin.from("profiles").select("full_name").eq("id", input.authorId).eq("company_id", input.companyId).maybeSingle(),
    admin.from("companies").select("name").eq("id", input.companyId).maybeSingle(),
  ]);
  if (!conversation) return { ok: false, message: "That conversation was not found." };
  const to = conversation.customer_email?.trim().toLowerCase();
  if (!to || !isPlainAddress(to)) return { ok: false, message: "This conversation has no address to reply to." };

  const settings = mailSettingsFrom(rows ?? []);
  if (settings.testMode && !settings.testRecipient) {
    return { ok: false, message: "No test address is set yet, so nothing was sent." };
  }
  const boxes = allowedMailboxes(rows ?? []);
  // A conversation read from a person's own mailbox through their label is
  // never answered from that mailbox. The reply leaves from the shared
  // mailbox as the planning address, as a new email that still answers
  // theirs, so the next reply comes to the platform.
  const labeled = labeledMailboxes(rows ?? [], boxes).find((l) => l.mailbox === conversation.mailbox.toLowerCase()) ?? null;
  const mailbox = labeled ? (boxes[0] ?? "") : conversation.mailbox.toLowerCase();
  if (!boxes.includes(mailbox)) return { ok: false, message: "This conversation's mailbox is no longer set up to send from." };

  let sa;
  try {
    sa = await loadServiceAccount(input.companyId);
  } catch {
    return { ok: false, message: "The Workspace key could not be read." };
  }
  if (!sa) return { ok: false, message: "No Workspace key is stored yet." };

  try {
    const gmail = createGmailClient(sa, mailbox, boxes);
    // Answer from the address the person wrote to (planning or support).
    const { data: lastIn } = await admin
      .from("support_messages")
      .select("to_addresses, cc_addresses, from_address")
      .eq("conversation_id", conversation.id)
      .eq("direction", "in")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const from = fromAddress(rows ?? [], labeled ? "planning" : replyKind(rows ?? [], [...(lastIn?.to_addresses ?? []), ...(lastIn?.cc_addresses ?? [])]), mailbox);
    const guarded = guardMail({ to: [to], subject: replySubject(conversation.subject) }, settings);

    // A live reply joins the customer's thread. In test mode a reply joins a
    // thread only when the tester is the one answering in it (a test email the
    // platform sent, then answered from the test address), so the whole loop
    // can be tried; any other test reply stays a separate email.
    let inReplyTo: string | null = null;
    let threadId: string | undefined;
    const testThread =
      settings.testMode &&
      !labeled &&
      !!conversation.gmail_thread_id &&
      !!settings.testRecipient &&
      lastIn?.from_address?.toLowerCase() === settings.testRecipient.toLowerCase();
    // The test email's subject is "[TEST to ...] subject"; an answer has to
    // carry the same words after "Re:" or mail apps start a new thread.
    if (testThread) guarded.subject = testThreadSubject(conversation.subject, [to], settings);
    if ((!settings.testMode || testThread) && conversation.gmail_thread_id) {
      // The thread lives in the labeled person's mailbox, not the one sending.
      if (!labeled) threadId = conversation.gmail_thread_id;
      const { data: last } = await admin
        .from("support_messages")
        .select("gmail_message_id")
        .eq("conversation_id", conversation.id)
        .eq("direction", "in")
        .not("gmail_message_id", "is", null)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last?.gmail_message_id) {
        inReplyTo = labeled
          ? await openLabeledMailbox(sa, labeled).then((r) => r.messageIdHeader(last.gmail_message_id!)).catch(() => null)
          : await gmail.messageIdHeader(last.gmail_message_id).catch(() => null);
      }
    }

    const sent = await gmail.sendRaw(
      toRaw(buildMime({ from, fromName: senderName(author?.full_name, company?.name), to: guarded.to, subject: guarded.subject, body, html: input.html ? emailHtml(input.html) : null, attachments, inReplyTo })),
      threadId,
    );

    const stored = settings.testMode
      ? await admin.from("support_messages").insert({
          company_id: input.companyId,
          conversation_id: conversation.id,
          direction: "note",
          author_id: input.authorId,
          body_text: `Test reply. It went only to ${guarded.to.join(", ")}; the customer did not get it.\n\n${body}${attachedNote(attachments)}`,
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
    if (stored.error) {
      // The mail left; say so, so nobody sends it twice.
      return { ok: false, message: "The reply was sent, but it could not be saved here. Do not send it again; check for new mail in a few minutes." };
    }
    return { ok: true, testMode: settings.testMode, sentTo: guarded.to };
  } catch (e) {
    const message =
      e instanceof MailBlockedError
        ? e.message
        : e instanceof Error && /^(Gmail|Google) /.test(e.message)
          ? `${e.message}.`
          : "The reply could not be sent.";
    return { ok: false, message };
  }
}

/**
 * The name a customer sees beside the support address: the person who
 * answered and the company, like "John at SNAP Photo". The address stays the
 * shared mailbox, so the customer's next message comes back to the queue.
 */
export function senderName(fullName: string | null | undefined, companyName: string | null | undefined): string | null {
  const first = firstNameOf(fullName);
  const company = (companyName ?? "").trim();
  if (first && company) return `${first} at ${company}`;
  return first || company || null;
}

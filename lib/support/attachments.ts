import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { allowedMailboxes, createGmailClient, loadServiceAccount, type GmailPart } from "@/lib/gmail/client";
import { labeledMailboxes, openLabeledMailbox } from "@/lib/gmail/labeled";
import { htmlBody } from "./parse";

// Fetching one file that came with a support message. The file stays in the
// mailbox; this reads it when a signed-in member of staff opens it. The
// caller has already shown, through the person's own session, that they may
// see the message.

function findPartById(part: GmailPart | undefined, id: string): GmailPart | null {
  if (!part) return null;
  if (part.partId === id) return part;
  for (const child of part.parts ?? []) {
    const hit = findPartById(child, id);
    if (hit) return hit;
  }
  return null;
}

export async function fetchAttachment(input: {
  companyId: string;
  mailbox: string;
  gmailMessageId: string;
  part: string;
}): Promise<Uint8Array | null> {
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("settings")
    .select("key, value")
    .eq("company_id", input.companyId)
    .in("key", ["mail.mailboxes", "mail.label_mailboxes"]);
  const boxes = allowedMailboxes(rows ?? []);
  const mailbox = input.mailbox.toLowerCase();
  const labeled = labeledMailboxes(rows ?? [], boxes).find((l) => l.mailbox === mailbox);
  if (!boxes.includes(mailbox) && !labeled) return null;
  const sa = await loadServiceAccount(input.companyId);
  if (!sa) return null;
  if (labeled) {
    // A person's own mailbox: only a message in a thread carrying their label is read.
    const reader = await openLabeledMailbox(sa, labeled);
    const found = await reader.message(input.gmailMessageId);
    const partKey = found ? findPartById(found.payload, input.part)?.body?.attachmentId : null;
    return partKey ? reader.attachment(input.gmailMessageId, partKey) : null;
  }
  const gmail = createGmailClient(sa, input.mailbox, boxes);
  // The mailbox hands out a fresh key for a file on every read, so the
  // message is read again to find the key for this part.
  const message = await gmail.getMessage(input.gmailMessageId);
  const key = findPartById(message.payload, input.part)?.body?.attachmentId;
  if (!key) return null;
  return gmail.getAttachment(input.gmailMessageId, key);
}

/**
 * The HTML of one support message, as the sender designed it, read from the
 * mailbox when a member of staff asks for it. Null when the message has no
 * HTML version or its mailbox may no longer be read.
 */
export async function fetchOriginalHtml(input: { companyId: string; mailbox: string; gmailMessageId: string }): Promise<string | null> {
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("settings")
    .select("key, value")
    .eq("company_id", input.companyId)
    .in("key", ["mail.mailboxes", "mail.label_mailboxes"]);
  const boxes = allowedMailboxes(rows ?? []);
  const mailbox = input.mailbox.toLowerCase();
  const labeled = labeledMailboxes(rows ?? [], boxes).find((l) => l.mailbox === mailbox);
  if (!boxes.includes(mailbox) && !labeled) return null;
  const sa = await loadServiceAccount(input.companyId);
  if (!sa) return null;
  if (labeled) {
    const reader = await openLabeledMailbox(sa, labeled);
    return htmlBody((await reader.message(input.gmailMessageId))?.payload);
  }
  return htmlBody((await createGmailClient(sa, input.mailbox, boxes).getMessage(input.gmailMessageId)).payload);
}

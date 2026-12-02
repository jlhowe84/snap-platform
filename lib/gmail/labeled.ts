import "server-only";

import { createGmailClient, type GmailMessage, type GmailThread, type ServiceAccount } from "./client";
import { isPlainAddress } from "@/lib/mail/mime";

// Reading one person's mailbox, but only the conversations that person has
// marked with a label of their own. The Workspace grant could open the whole
// mailbox, so everything here goes through one narrow reader:
//
//   - the label must be one the person made (never Inbox, Sent or another
//     label Gmail itself keeps),
//   - a thread is read only when at least one of its messages carries it,
//   - a message or a file is read only when its thread passes that check,
//   - nothing is ever sent, labelled, marked read or moved.
//
// Which mailboxes and labels are settings (mail.label_mailboxes), never code.

export type LabeledMailbox = { mailbox: string; label: string };

type Row = { key: string; value: unknown };

/** The labeled mailboxes in settings. A mailbox the platform already reads whole is left out. */
export function labeledMailboxes(rows: Row[], wholeMailboxes: string[] = []): LabeledMailbox[] {
  const v = rows.find((r) => r.key === "mail.label_mailboxes")?.value;
  if (!Array.isArray(v)) return [];
  const whole = new Set(wholeMailboxes.map((m) => m.toLowerCase()));
  const seen = new Set<string>();
  const out: LabeledMailbox[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const mailbox = String((x as { mailbox?: unknown }).mailbox ?? "").trim().toLowerCase();
    const label = cleanLabel((x as { label?: unknown }).label);
    if (!isPlainAddress(mailbox) || !label || whole.has(mailbox) || seen.has(mailbox)) continue;
    seen.add(mailbox);
    out.push({ mailbox, label });
  }
  return out;
}

/** A label name as a person types it, or null. */
export function cleanLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const label = value.replace(/\s+/g, " ").trim();
  return label.length >= 1 && label.length <= 60 ? label : null;
}

/** The id of the person's own label with this name. Labels Gmail keeps itself never match. */
export function pickUserLabel(labels: { id: string; name: string; type?: string }[], name: string): string | null {
  const want = name.trim().toLowerCase();
  return labels.find((l) => l.type === "user" && l.name.trim().toLowerCase() === want)?.id ?? null;
}

/** True when at least one message in the thread carries the label. */
export function threadCarries(thread: GmailThread, labelId: string): boolean {
  return (thread.messages ?? []).some((m) => (m.labelIds ?? []).includes(labelId));
}

/** How far back labeled threads are looked for, by their newest message. */
export const LABEL_LOOKBACK_DAYS = 60;
const MAX_THREADS = 100;

export async function openLabeledMailbox(sa: ServiceAccount, lm: LabeledMailbox, fetchImpl: typeof fetch = fetch) {
  const gmail = createGmailClient(sa, lm.mailbox, [lm.mailbox], fetchImpl);
  const labelId = pickUserLabel((await gmail.labels()).labels ?? [], lm.label);
  if (!labelId) throw new Error(`Gmail label "${lm.label}" was not found in that mailbox`);

  const thread = async (id: string): Promise<GmailThread | null> => {
    const t = await gmail.getThread(id);
    return threadCarries(t, labelId) ? t : null;
  };
  /** One message, only when its thread carries the label. */
  const message = async (id: string): Promise<GmailMessage | null> => {
    const m = await gmail.getMessage(id);
    if ((m.labelIds ?? []).includes(labelId)) return m;
    return m.threadId && (await thread(m.threadId)) ? m : null;
  };

  return {
    /** Ids of the threads that carry the label, newest first, up to a fixed count. */
    threadIds: async (): Promise<string[]> => {
      const ids: string[] = [];
      let page: string | undefined;
      do {
        const list = await gmail.listLabelThreads(labelId, `newer_than:${LABEL_LOOKBACK_DAYS}d -in:chats`, page);
        for (const t of list.threads ?? []) ids.push(t.id);
        page = list.nextPageToken;
      } while (page && ids.length < MAX_THREADS);
      return ids.slice(0, MAX_THREADS);
    },
    thread,
    message,
    attachment: async (messageId: string, attachmentId: string) =>
      (await message(messageId)) ? gmail.getAttachment(messageId, attachmentId) : null,
    messageIdHeader: async (messageId: string) => ((await message(messageId)) ? gmail.messageIdHeader(messageId) : null),
  };
}

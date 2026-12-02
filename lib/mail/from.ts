import { isPlainAddress } from "./mime";

// The address people see in the From line. The platform signs in to one
// mailbox (mail.mailboxes) and can send as other addresses that mailbox owns
// in Gmail ("Send mail as"). Which address a message carries depends on who
// it is for:
//
//   planning  league coordinators and contacts: reminders, portal links,
//             agreements, anything about planning a photo day
//   support   parents and everyone else: support replies, booking
//             confirmations, notices
//
// The addresses are settings, never code. With a setting empty, mail leaves
// from the mailbox's own address, as before. If Gmail does not know the
// address as one of the mailbox's own, Gmail itself puts the mailbox's
// address back, so a wrong setting cannot send as a stranger.

export type MailKind = "planning" | "support";

export const MAIL_FROM_KEYS: Record<MailKind, string> = {
  planning: "mail.from_planning",
  support: "mail.from_support",
};

type Row = { key: string; value: unknown };

/** The saved address for one kind, lower case, or null. */
export function savedFrom(rows: Row[], kind: MailKind): string | null {
  const v = rows.find((r) => r.key === MAIL_FROM_KEYS[kind])?.value;
  if (typeof v !== "string") return null;
  const address = v.trim().toLowerCase();
  return isPlainAddress(address) ? address : null;
}

/** The From address for one kind of mail: the saved one, else the mailbox itself. */
export function fromAddress(rows: Row[], kind: MailKind, mailbox: string): string {
  return savedFrom(rows, kind) ?? mailbox.toLowerCase();
}

/** Every saved From address. Mail from these is the company speaking. */
export function fromAddresses(rows: Row[]): string[] {
  return [...new Set((["planning", "support"] as const).map((k) => savedFrom(rows, k)).filter((a): a is string => a !== null))];
}

/**
 * Drafts the office approves in the queue are planning mail to a league,
 * except the kinds written to parents or for the support desk.
 */
export function mailKindForAction(actionTypeKey: string): MailKind {
  return /^(support|parent|prepay|makeup)\./.test(actionTypeKey) ? "support" : "planning";
}

const localPart = (address: string) => address.trim().toLowerCase().split("@")[0];

/**
 * A support reply answers from the address the person wrote to: when their
 * last message was addressed to the planning address (at any of the
 * company's domains), the reply leaves from it; otherwise from support.
 */
export function replyKind(rows: Row[], lastInboundTo: string[]): MailKind {
  const planning = savedFrom(rows, "planning");
  if (!planning) return "support";
  const name = localPart(planning);
  return lastInboundTo.some((a) => localPart(a) === name) ? "planning" : "support";
}

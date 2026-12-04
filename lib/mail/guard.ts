// Every outgoing email passes through here. While the company's
// mail.test_mode setting is true (the default, and the rule for the whole
// prototype phase), every recipient is replaced by mail.test_recipient and the
// original addresses go into the subject line, so nothing reaches a customer.
// The single exception is guardSigninMail, below.

export type OutgoingMail = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
};

export type MailSettings = {
  testMode: boolean;
  testRecipient: string | null;
};

export class MailBlockedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "MailBlockedError";
  }
}

export function guardMail<T extends OutgoingMail>(mail: T, settings: MailSettings): T {
  if (!settings.testMode) return mail;
  if (!settings.testRecipient) {
    throw new MailBlockedError("Test mode is on and no test recipient is set, so nothing can be sent.");
  }
  const original = [...mail.to, ...(mail.cc ?? []), ...(mail.bcc ?? [])];
  return {
    ...mail,
    to: [settings.testRecipient],
    cc: [],
    bcc: [],
    subject: `[TEST to ${original.join(", ") || "nobody"}] ${mail.subject}`,
  };
}

/**
 * The one exception to test mode (Josh, 2026-12-04): a sign-in code or a
 * password reset link goes to the crew member's own address even while test
 * mode is on. It is safe to let through because of who can get one, which
 * lib/crew-signin/server.ts decides before it calls this: an active crew
 * member the office has invited (or who has signed in), who has just asked
 * for it on the sign-in page. It is one message to one address, never a
 * customer. Anything that is not exactly that shape gets the ordinary guard.
 * Sign-in invites are not covered: the office sends those, and they are held
 * to the test address like all other mail.
 */
export function guardSigninMail<T extends OutgoingMail>(mail: T, settings: MailSettings): T {
  const alone = mail.to.length === 1 && !(mail.cc?.length) && !(mail.bcc?.length);
  return alone ? mail : guardMail(mail, settings);
}

/**
 * The subject of an answer inside a test thread. The test email went out as
 * "[TEST to x] subject", so the answer is "Re: [TEST to x] subject": the same
 * words after "Re:", which is what mail apps need to keep one thread.
 */
export function testThreadSubject(subject: string, to: string[], settings: MailSettings): string {
  const base = subject.replace(/[\r\n]+/g, " ").replace(/^(\s*re:\s*)+/i, "").trim() || "(no subject)";
  return `Re: ${guardMail({ to, subject: base }, settings).subject}`;
}

/** Reads the settings rows as stored (jsonb values). Missing means test mode on. */
export function mailSettingsFrom(rows: { key: string; value: unknown }[]): MailSettings {
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const mode = get("mail.test_mode");
  const recipient = get("mail.test_recipient");
  return {
    testMode: mode !== false,
    testRecipient: typeof recipient === "string" && recipient.includes("@") ? recipient : null,
  };
}

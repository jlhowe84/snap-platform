// A portal invite: an email a person sends from a job that explains the
// portal and carries the coordinator's own link. Pure helpers, so the compose
// page, the sender, the job page and Today all read an invite the same way.

/** Days an emailed link may sit unopened before the office is told. */
export const INVITE_QUIET_DAYS = 7;

/** The two blanks that are filled per person when an invite is sent. */
export const INVITE_CONTACT = "{contact}";
export const INVITE_LINK = "{portal_link}";

export type InviteKind = "invite" | "reminder";
export const INVITE_MESSAGE: Record<InviteKind, string> = { invite: "portal.invite", reminder: "portal.invite_reminder" };

export function inviteKind(value: unknown): InviteKind | null {
  if (value === "reminder") return "reminder";
  return value === "1" || value === "invite" ? "invite" : null;
}

/** Why an invite cannot go as written, or null. */
export function inviteProblem(body: string): string | null {
  if (!body.includes(INVITE_LINK)) return `Keep ${INVITE_LINK} in the message. It becomes each person's own link when the email is sent.`;
  return null;
}

/** Fill one person's copy. Works on plain text and on cleaned HTML alike. */
export function fillInvite(text: string, who: { firstName: string | null; url: string }): string {
  return text.split(INVITE_CONTACT).join(who.firstName || "there").split(INVITE_LINK).join(who.url);
}

/** The same body with the per-person blanks taken out, for checks that look for unfilled notes. */
export function withoutInviteBlanks(body: string): string {
  return body.split(INVITE_CONTACT).join("").split(INVITE_LINK).join("");
}

export type InviteLink = {
  contact_id: string | null;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  emailed_at: string | null;
  emailed_test: boolean;
};

export type InviteStatus = {
  /** When the newest invite was emailed to this person, if one was. */
  emailedAt: string | null;
  /** That invite was a test: it went to the test address, not to the person. */
  test: boolean;
  /** The person has opened the portal with any of their links. */
  opened: boolean;
  /** Emailed for real, still open, never opened, and quiet for the set number of days. */
  quiet: boolean;
  /** Whole days since the newest invite was emailed. */
  daysSince: number | null;
};

/**
 * Where one contact stands, from every link they hold for a job. Opening any
 * link counts as opened: a person who got in with an older link does not need
 * a nudge about a newer one.
 */
export function inviteStatus(links: InviteLink[], now: Date, quietDays = INVITE_QUIET_DAYS): InviteStatus {
  const opened = links.some((l) => !!l.last_used_at);
  const emailed = links.filter((l) => !!l.emailed_at).sort((a, b) => b.emailed_at!.localeCompare(a.emailed_at!));
  const newest = emailed[0] ?? null;
  // A real invite whose link still works is what a nudge is about.
  const live = emailed.find((l) => !l.emailed_test && !l.revoked_at && l.expires_at > now.toISOString()) ?? null;
  const daysSince = live ? Math.floor((now.getTime() - new Date(live.emailed_at!).getTime()) / 86_400_000) : null;
  return {
    emailedAt: newest?.emailed_at ?? null,
    test: newest?.emailed_test ?? false,
    opened,
    quiet: !opened && daysSince !== null && daysSince >= quietDays,
    daysSince,
  };
}

/** Group a job's (or many jobs') links by contact and keep the quiet ones. */
export function quietInvites<T extends InviteLink & { job_id: string }>(links: T[], now: Date, quietDays = INVITE_QUIET_DAYS) {
  const groups = new Map<string, T[]>();
  for (const l of links) {
    if (!l.contact_id) continue;
    const key = `${l.job_id}:${l.contact_id}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const out: { jobId: string; contactId: string; status: InviteStatus; link: T }[] = [];
  for (const group of groups.values()) {
    const status = inviteStatus(group, now, quietDays);
    if (status.quiet) out.push({ jobId: group[0].job_id, contactId: group[0].contact_id!, status, link: group[0] });
  }
  return out.sort((a, b) => (b.status.daysSince ?? 0) - (a.status.daysSince ?? 0));
}

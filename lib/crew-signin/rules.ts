// Crew sign-in by email: the rules that need no database, so they can be
// tested on their own. The office signs in with Google; crew get an invite
// link to choose a password, and may ask for a code or a reset by email.

export type SigninMailKind = "invite" | "reset" | "code";

/** An invite link works for a week; a reset link and a code for an hour. */
export const INVITE_DAYS = 7;
export const RESET_MINUTES = 60;
/** Supabase's own lifetime for a one-time code (Auth, Email, "Email OTP Expiration"). */
export const CODE_MINUTES = 60;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

/** Why a password cannot be used, or null. */
export function passwordProblem(password: string, again?: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  // bcrypt reads 72 bytes and no more, so anything longer would be cut silently.
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return `Use ${PASSWORD_MAX} characters or fewer.`;
  if (!password.trim()) return "A password cannot be all spaces.";
  if (again !== undefined && again !== password) return "The two passwords do not match.";
  return null;
}

export function cleanEmail(value: unknown): string | null {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) && email.length <= 254 ? email : null;
}

/** A code is six digits; people paste it with spaces or a dash. */
export function cleanCode(value: unknown): string | null {
  const code = String(value ?? "").replace(/[\s-]/g, "");
  return /^\d{6,8}$/.test(code) ? code : null;
}

// How often the sign-in page may email one person. An invite is sent by the
// office, so it has its own, looser limit.
const LIMITS: Record<SigninMailKind, { gapSeconds: number; perHour: number }> = {
  code: { gapSeconds: 60, perHour: 5 },
  reset: { gapSeconds: 60, perHour: 5 },
  invite: { gapSeconds: 20, perHour: 10 },
};

/** Whether another email of this kind may go now, given when the earlier ones went. */
export function maySend(kind: SigninMailKind, earlier: (string | Date)[], now = new Date()): boolean {
  const { gapSeconds, perHour } = LIMITS[kind];
  const ages = earlier.map((t) => (now.getTime() - new Date(t).getTime()) / 1000).filter((s) => s >= 0);
  if (ages.some((s) => s < gapSeconds)) return false;
  return ages.filter((s) => s < 3600).length < perHour;
}

/** A code stops being accepted after this many wrong tries; the person asks for a new one. */
export const CODE_TRIES = 5;

export function linkExpiry(kind: "invite" | "reset", now = new Date()): Date {
  return new Date(now.getTime() + (kind === "invite" ? INVITE_DAYS * 86_400_000 : RESET_MINUTES * 60_000));
}

export type CrewSigninFacts = {
  active: boolean;
  email: string | null;
  profile_id: string | null;
  login_invited_at: string | null;
  login_invite_test?: boolean;
};

export type CrewSigninStatus = "inactive" | "no_email" | "signed_in" | "invited" | "invited_test" | "not_invited";

/** Where a crew member stands, for the office. */
export function signinStatus(c: CrewSigninFacts): CrewSigninStatus {
  if (c.profile_id) return "signed_in";
  if (!c.active) return "inactive";
  if (!cleanEmail(c.email)) return "no_email";
  if (c.login_invited_at) return c.login_invite_test ? "invited_test" : "invited";
  return "not_invited";
}

export const SIGNIN_STATUS_LABEL: Record<CrewSigninStatus, string> = {
  inactive: "Archived",
  no_email: "No email on file",
  signed_in: "Has signed in",
  invited: "Invited, not signed in yet",
  invited_test: "Test invite only",
  not_invited: "Not invited",
};

/** The office may email an invite to anyone active with an email who has not signed in. */
export function canInvite(c: CrewSigninFacts): boolean {
  const s = signinStatus(c);
  return s === "not_invited" || s === "invited" || s === "invited_test";
}

/**
 * The sign-in page emails a code or a reset only to someone the office has
 * let in: an active crew member who was invited or has already signed in.
 */
export function mayAskForSigninMail(c: CrewSigninFacts): boolean {
  return c.active && !!cleanEmail(c.email) && (!!c.profile_id || !!c.login_invited_at);
}

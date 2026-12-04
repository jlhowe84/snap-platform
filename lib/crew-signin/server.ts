import "server-only";

import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIn } from "@/lib/dates";
import { mailSettingsFrom } from "@/lib/mail/guard";
import { sendSystemMail } from "@/lib/mail/system";
import { renderMessage } from "@/lib/messages/catalog";
import { savedMessages } from "@/lib/messages/server";
import { hashPortalToken, looksLikePortalToken, newPortalToken } from "@/lib/portal/token";
import { firstNameOf } from "@/lib/staffing/notices";
import {
  canInvite,
  cleanEmail,
  CODE_MINUTES,
  CODE_TRIES,
  linkExpiry,
  mayAskForSigninMail,
  maySend,
  RESET_MINUTES,
  type SigninMailKind,
} from "./rules";

// Crew sign-in by email. Everything here runs with the service role because
// the person is not signed in yet (or, for an invite, because the office may
// not write sign-in records themselves). Each entry point decides who it will
// serve before it touches anything: an invite needs an office person and a
// crew member of their company; a code or a reset needs a crew member the
// office has already let in. Nobody else gets an account or an email.
//
// All mail goes through sendSystemMail and the mail guard. While test mode is
// on, an invite goes to the test address only. A code or a reset goes to the
// crew member's own address even then (guardSigninMail in lib/mail/guard.ts):
// it only ever goes to someone the office invited who has just asked for it.

type Admin = SupabaseClient<Database>;

type Crew = {
  id: string;
  company_id: string;
  full_name: string;
  email: string | null;
  active: boolean;
  profile_id: string | null;
  login_invited_at: string | null;
  login_invite_test: boolean;
};

const CREW_COLUMNS = "id, company_id, full_name, email, active, profile_id, login_invited_at, login_invite_test";

const likeExact = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

async function profileByEmail(admin: Admin, email: string) {
  const { data } = await admin.from("profiles").select("id, company_id, active").ilike("email", likeExact(email)).limit(1).maybeSingle();
  return data;
}

/**
 * Lets a crew member in before they have an account: an open staff invite
 * with the crew role, which the database applies the moment their account
 * appears (by this invite's link, a code, or Google with the same address).
 */
async function ensureOpenInvite(admin: Admin, crew: Crew, email: string, by: string | null) {
  const { data: open } = await admin
    .from("staff_invites")
    .select("id")
    .eq("company_id", crew.company_id)
    .ilike("email", likeExact(email))
    .is("used_at", null)
    .limit(1);
  if (open?.length) return;
  await admin.from("staff_invites").insert({ company_id: crew.company_id, email, roles: ["crew"], invited_by: by });
}

/**
 * Makes sure the crew member has an account in their company with the crew
 * role and their crew record linked to it. Returns the account id, or null
 * when they cannot be let in (switched off, or the address belongs to an
 * account at another company).
 */
async function ensureCrewAccess(admin: Admin, crew: Crew, opts: { by?: string | null; create: boolean }): Promise<string | null> {
  const email = cleanEmail(crew.email);
  if (!email || !crew.active) return null;

  let profile = await profileByEmail(admin, email);
  if (!profile) {
    await ensureOpenInvite(admin, crew, email, opts.by ?? null);
    if (!opts.create) return null;
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name: crew.full_name },
    });
    if (error || !created.user) return null;
    profile = await profileByEmail(admin, email);
    if (!profile) return null;
  }
  if (!profile.active) return null;
  if (profile.company_id && profile.company_id !== crew.company_id) return null;
  if (!profile.company_id) {
    const { error } = await admin.from("profiles").update({ company_id: crew.company_id }).eq("id", profile.id);
    if (error) return null;
  }

  const { data: roles } = await admin.from("profile_roles").select("role").eq("profile_id", profile.id).eq("company_id", crew.company_id);
  if (!(roles ?? []).some((r) => r.role === "crew")) {
    // The database links the crew record with the same email when the role lands.
    const { error } = await admin.from("profile_roles").insert({ profile_id: profile.id, company_id: crew.company_id, role: "crew", granted_by: opts.by ?? null });
    if (error) return null;
  }
  if (!crew.profile_id) {
    const { data: taken } = await admin.from("crew_members").select("id").eq("profile_id", profile.id).limit(1);
    if (!taken?.length) await admin.from("crew_members").update({ profile_id: profile.id }).eq("id", crew.id).is("profile_id", null);
  }
  return profile.id;
}

/**
 * An account somebody else may have opened in this person's name (a sign-up
 * with their address that was never confirmed) could still hold that
 * stranger's password. Before any code or link goes to the real person, the
 * password is replaced with one nobody knows.
 */
async function scrubUnconfirmed(admin: Admin, userId: string) {
  const { data } = await admin.auth.admin.getUserById(userId);
  if (data?.user && !data.user.email_confirmed_at) {
    await admin.auth.admin.updateUserById(userId, { password: randomBytes(32).toString("base64url"), email_confirm: true });
  }
}

async function companyFacts(admin: Admin, companyId: string) {
  const [{ data: company }, { data: rows }, saved] = await Promise.all([
    admin.from("companies").select("name, time_zone").eq("id", companyId).maybeSingle(),
    admin.from("settings").select("key, value").eq("company_id", companyId).in("key", ["mail.test_mode", "mail.test_recipient"]),
    savedMessages(admin, companyId),
  ]);
  return {
    name: company?.name ?? "",
    timeZone: company?.time_zone ?? "America/New_York",
    mail: mailSettingsFrom(rows ?? []),
    saved,
  };
}

async function earlierMail(admin: Admin, crewId: string, kind: SigninMailKind) {
  const { data } = await admin
    .from("crew_signin_mail")
    .select("created_at")
    .eq("crew_member_id", crewId)
    .eq("kind", kind)
    .gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  return (data ?? []).map((r) => r.created_at);
}

/** The crew member the sign-in page may email, by the address typed there. */
async function crewForSigninMail(admin: Admin, email: string): Promise<Crew | null> {
  const { data } = await admin.from("crew_members").select(CREW_COLUMNS).ilike("email", likeExact(email)).eq("active", true).limit(5);
  return (data ?? []).find((c) => mayAskForSigninMail(c)) ?? null;
}

export type InviteResult = { ok: true; test: boolean; testRecipient: string | null } | { ok: false; reason: "not_found" | "cannot" | "wait" | "mail" };

/** The office emails a crew member their link to choose a password. */
export async function sendCrewInvite(input: { companyId: string; crewId: string; by: string; origin: string }): Promise<InviteResult> {
  const admin = createAdminClient();
  const { data: crew } = await admin.from("crew_members").select(CREW_COLUMNS).eq("id", input.crewId).eq("company_id", input.companyId).maybeSingle();
  if (!crew) return { ok: false, reason: "not_found" };
  const email = cleanEmail(crew.email);
  if (!email || !canInvite(crew)) return { ok: false, reason: "cannot" };
  if (!maySend("invite", await earlierMail(admin, crew.id, "invite"))) return { ok: false, reason: "wait" };

  // Access first, so the same address also works with Google from now on.
  await ensureCrewAccess(admin, crew, { by: input.by, create: false });

  const facts = await companyFacts(admin, crew.company_id);
  const { token, hash } = newPortalToken();
  const expires = linkExpiry("invite");
  const { data: row, error } = await admin
    .from("crew_signin_mail")
    .insert({ company_id: crew.company_id, crew_member_id: crew.id, kind: "invite", token_hash: hash, expires_at: expires.toISOString() })
    .select("id")
    .single();
  if (error || !row) return { ok: false, reason: "mail" };

  const words = renderMessage(
    "crew.signin_invite",
    {
      first_name: firstNameOf(crew.full_name) ?? "there",
      link: `${input.origin}/welcome/${token}`,
      link_expires: formatDate(todayIn(facts.timeZone, expires), { weekday: true }) ?? "",
      email,
      signin_page: `${input.origin}/login`,
      company: facts.name,
    },
    facts.saved,
  );
  const sent = await sendSystemMail(crew.company_id, { to: [email], subject: words.subject, body: words.body });
  if (!sent) {
    await admin.from("crew_signin_mail").delete().eq("id", row.id);
    return { ok: false, reason: "mail" };
  }
  await admin
    .from("crew_members")
    .update({ login_invited_at: new Date().toISOString(), login_invited_by: input.by, login_invite_test: facts.mail.testMode })
    .eq("id", crew.id);
  return { ok: true, test: facts.mail.testMode, testRecipient: facts.mail.testRecipient };
}

/**
 * The sign-in page asks for a one-time code. Says nothing about whether the
 * address is known: the page shows the same words either way.
 */
export async function sendSigninCode(emailTyped: string): Promise<void> {
  const email = cleanEmail(emailTyped);
  if (!email) return;
  const admin = createAdminClient();
  const crew = await crewForSigninMail(admin, email);
  if (!crew) return;
  if (!maySend("code", await earlierMail(admin, crew.id, "code"))) return;
  const userId = await ensureCrewAccess(admin, crew, { create: true });
  if (!userId) return;
  await scrubUnconfirmed(admin, userId);

  const { data: generated, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const code = generated?.properties?.email_otp;
  if (error || !code) return;
  await admin.from("crew_signin_mail").insert({ company_id: crew.company_id, crew_member_id: crew.id, kind: "code" });

  const facts = await companyFacts(admin, crew.company_id);
  const words = renderMessage(
    "crew.signin_code",
    { first_name: firstNameOf(crew.full_name) ?? "there", code, minutes: String(CODE_MINUTES), company: facts.name },
    facts.saved,
  );
  await sendSystemMail(crew.company_id, { to: [email], subject: words.subject, body: words.body, signin: true });
}

/**
 * Whether a typed code may be tried, and a way to record how the try went.
 * A code that has been guessed wrong too often is not tried again.
 */
export async function codeAttempt(emailTyped: string): Promise<{ record: (ok: boolean) => Promise<void> } | null> {
  const email = cleanEmail(emailTyped);
  if (!email) return null;
  const admin = createAdminClient();
  const crew = await crewForSigninMail(admin, email);
  if (!crew) return null;
  const { data: row } = await admin
    .from("crew_signin_mail")
    .select("id, wrong_tries")
    .eq("crew_member_id", crew.id)
    .eq("kind", "code")
    .is("used_at", null)
    .gte("created_at", new Date(Date.now() - CODE_MINUTES * 60_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row || row.wrong_tries >= CODE_TRIES) return null;
  return {
    record: async (ok) => {
      await admin
        .from("crew_signin_mail")
        .update(ok ? { used_at: new Date().toISOString() } : { wrong_tries: row.wrong_tries + 1 })
        .eq("id", row.id);
    },
  };
}

/** The sign-in page's Forgot password. Says nothing about whether the address is known. */
export async function sendPasswordReset(emailTyped: string, origin: string): Promise<void> {
  const email = cleanEmail(emailTyped);
  if (!email) return;
  const admin = createAdminClient();
  const crew = await crewForSigninMail(admin, email);
  if (!crew) return;
  if (!maySend("reset", await earlierMail(admin, crew.id, "reset"))) return;

  const { token, hash } = newPortalToken();
  const { data: row, error } = await admin
    .from("crew_signin_mail")
    .insert({ company_id: crew.company_id, crew_member_id: crew.id, kind: "reset", token_hash: hash, expires_at: linkExpiry("reset").toISOString() })
    .select("id")
    .single();
  if (error || !row) return;

  const facts = await companyFacts(admin, crew.company_id);
  const words = renderMessage(
    "crew.password_reset",
    { first_name: firstNameOf(crew.full_name) ?? "there", link: `${origin}/welcome/${token}`, minutes: String(RESET_MINUTES), company: facts.name },
    facts.saved,
  );
  const sent = await sendSystemMail(crew.company_id, { to: [email], subject: words.subject, body: words.body, signin: true });
  if (!sent) await admin.from("crew_signin_mail").delete().eq("id", row.id);
}

type OpenLink = { id: string; kind: "invite" | "reset"; crew: Crew; email: string };

async function openLink(admin: Admin, token: string): Promise<OpenLink | null> {
  if (!looksLikePortalToken(token)) return null;
  const { data: row } = await admin
    .from("crew_signin_mail")
    .select("id, kind, expires_at, used_at, crew_member_id")
    .eq("token_hash", hashPortalToken(token))
    .maybeSingle();
  if (!row || row.used_at || !row.expires_at || new Date(row.expires_at) <= new Date()) return null;
  if (row.kind !== "invite" && row.kind !== "reset") return null;
  const { data: crew } = await admin.from("crew_members").select(CREW_COLUMNS).eq("id", row.crew_member_id).maybeSingle();
  const email = cleanEmail(crew?.email);
  if (!crew || !crew.active || !email) return null;
  return { id: row.id, kind: row.kind, crew, email };
}

/** What the choose-a-password page shows for a link, or null when the link is no good. */
export async function peekSigninLink(token: string): Promise<{ kind: "invite" | "reset"; firstName: string | null; email: string } | null> {
  const link = await openLink(createAdminClient(), token);
  return link ? { kind: link.kind, firstName: firstNameOf(link.crew.full_name), email: link.email } : null;
}

/**
 * Sets the password a crew member chose on their link, and closes the link
 * and any older ones. Returns the address to sign in with.
 */
export async function redeemSigninLink(token: string, password: string): Promise<{ email: string } | null> {
  const admin = createAdminClient();
  const link = await openLink(admin, token);
  if (!link) return null;
  const userId = await ensureCrewAccess(admin, link.crew, { create: true });
  if (!userId) return null;
  const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) return null;
  await admin
    .from("crew_signin_mail")
    .update({ used_at: new Date().toISOString() })
    .eq("crew_member_id", link.crew.id)
    .in("kind", ["invite", "reset"])
    .is("used_at", null);
  return { email: link.email };
}

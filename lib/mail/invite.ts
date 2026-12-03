import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { firstName } from "@/lib/clock/drafts";
import { firstAddress } from "@/lib/mail/addresses";
import { fillInvite, INVITE_LINK, inviteProblem } from "@/lib/portal/invite";
import { newPortalToken, portalLinkExpiry } from "@/lib/portal/token";
import { COMPOSE_MAX_TO, sendPlanningEmail } from "./compose";
import type { MailAttachment } from "./mime";

// A portal invite a person sends from a job. Every person picked gets their
// own email with their own fresh link, because a link signs its holder in as
// that one contact. Links a contact already holds are left alone; only Revoke
// closes a link.
//
// Each email goes through sendPlanningEmail, so it passes the mail guard,
// leaves from the planning address and starts a planning conversation with
// that person on the job. In test mode the email goes only to the test
// address; the link is still made (so the tester can try it) and is marked
// as a test, so nobody is told the contact was invited.

export type InviteResult =
  | { ok: true; testMode: boolean; sent: { name: string; conversationId: string | null }[]; failed: { name: string; message: string }[] }
  | { ok: false; message: string };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function sendPortalInvites(input: {
  companyId: string;
  authorId: string;
  jobId: string;
  contactIds: string[];
  subject: string;
  body: string;
  html?: string | null;
  attachments?: MailAttachment[];
  /** The live site, where the links open. */
  baseUrl: string;
}): Promise<InviteResult> {
  const ids = [...new Set(input.contactIds)];
  if (ids.length === 0) return { ok: false, message: "Pick at least one person to invite." };
  if (ids.length > COMPOSE_MAX_TO) return { ok: false, message: `Invite ${COMPOSE_MAX_TO} people at most at one time.` };
  const problem = inviteProblem(input.body);
  if (problem) return { ok: false, message: problem };

  const admin = createAdminClient();
  const { data: job } = await admin.from("jobs").select("id, org_id").eq("id", input.jobId).eq("company_id", input.companyId).maybeSingle();
  if (!job) return { ok: false, message: "That job was not found." };

  // Only people on the job or on its league can be invited to its portal.
  const [{ data: onJob }, { data: onLeague }, { data: days }] = await Promise.all([
    admin.from("job_contacts").select("contacts(id, full_name, email)").eq("job_id", job.id).eq("company_id", input.companyId),
    job.org_id
      ? admin.from("organization_contacts").select("contacts(id, full_name, email)").eq("org_id", job.org_id).eq("company_id", input.companyId).is("ended_on", null)
      : Promise.resolve({ data: [] as { contacts: unknown }[] }),
    admin.from("photo_days").select("date").eq("job_id", job.id).order("date", { ascending: false }).limit(1),
  ]);
  type Person = { id: string; full_name: string; email: string | null };
  const known = new Map<string, Person>();
  for (const row of [...(onJob ?? []), ...(onLeague ?? [])]) {
    const c = row.contacts as Person | null;
    if (c && !known.has(c.id)) known.set(c.id, c);
  }
  const people: { person: Person; email: string }[] = [];
  for (const id of ids) {
    const person = known.get(id);
    const email = firstAddress(person?.email);
    if (!person || !email) return { ok: false, message: "One of the people picked is not a contact with an email address on this job or its league." };
    people.push({ person, email });
  }
  // Two contacts that share an address would sign in as the same person.
  if (new Set(people.map((p) => p.email.toLowerCase())).size !== people.length) {
    return { ok: false, message: "Two of the people picked share an email address. Pick one of them." };
  }

  const site = input.baseUrl.replace(/\/+$/, "");
  const expires = portalLinkExpiry(days?.[0]?.date).toISOString();
  // A formatted body can only be used when the link blank came through whole.
  const html = input.html && input.html.includes(INVITE_LINK) ? input.html : null;

  const sent: { name: string; conversationId: string | null }[] = [];
  const failed: { name: string; message: string }[] = [];
  let testMode = false;

  for (const { person, email } of people) {
    const { token, hash } = newPortalToken();
    const { data: link, error } = await admin
      .from("portal_links")
      .insert({ company_id: input.companyId, job_id: job.id, contact_id: person.id, token_hash: hash, expires_at: expires, created_by: input.authorId })
      .select("id")
      .single();
    if (error || !link) {
      failed.push({ name: person.full_name, message: "The portal link could not be made." });
      continue;
    }
    const url = `${site}/p/${token}`;
    const first = firstName(person.full_name);
    const result = await sendPlanningEmail({
      companyId: input.companyId,
      authorId: input.authorId,
      jobId: job.id,
      to: [email],
      subject: input.subject,
      body: fillInvite(input.body, { firstName: first, url }),
      html: html ? fillInvite(html, { firstName: first ? escapeHtml(first) : null, url: `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>` }) : null,
      attachments: input.attachments,
    });
    if (!result.ok && !result.sent) {
      // Nothing left, so the link was never handed to anyone: take it back.
      await admin.from("portal_links").delete().eq("id", link.id).eq("company_id", input.companyId);
      failed.push({ name: person.full_name, message: result.message });
      // A problem with the setup would stop every other email the same way.
      if (sent.length === 0) break;
      continue;
    }
    if (result.ok) testMode = result.testMode;
    await admin
      .from("portal_links")
      .update({ emailed_at: new Date().toISOString(), emailed_test: result.ok ? result.testMode : false })
      .eq("id", link.id)
      .eq("company_id", input.companyId);
    sent.push({ name: person.full_name, conversationId: result.ok ? result.conversationId : null });
    if (!result.ok) failed.push({ name: person.full_name, message: result.message });
  }

  if (sent.length === 0) return { ok: false, message: failed[0]?.message ?? "Nothing was sent." };
  return { ok: true, testMode, sent, failed };
}

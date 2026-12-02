import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/dates";
import { buildAgreementPdf } from "./pdf";
import { asSections } from "./sections";
import { agreementCopyWords, agreementFilename } from "./copy";
import { renderMessage } from "@/lib/messages/catalog";
import { savedMessages } from "@/lib/messages/server";
import { sendSystemMail } from "@/lib/mail/system";
import { todayIn } from "@/lib/dates";
import { newPortalToken, portalLinkExpiry } from "@/lib/portal/token";

export const AGREEMENT_BUCKET = "agreements";

// Builds the signed agreement PDF from the stored records and files it in the
// private bucket. Server job (service role): the caller has already checked
// that the person may see this signature. Safe to call twice.
export async function fileAgreementPdf(signatureId: string): Promise<string> {
  const admin = createAdminClient();
  const { data: sig, error } = await admin
    .from("agreement_signatures")
    .select("*, agreement_versions(version, title, sections), jobs(name, companies(name))")
    .eq("id", signatureId)
    .single();
  if (error || !sig) throw new Error("signature not found");
  if (sig.pdf_path) return sig.pdf_path;

  const { data: days } = await admin.from("photo_days").select("date").eq("job_id", sig.job_id).order("date");
  const version = sig.agreement_versions as { version: number; title: string; sections: unknown } | null;
  const job = sig.jobs as { name: string; companies: { name: string } | null } | null;

  const bytes = await buildAgreementPdf({
    companyName: job?.companies?.name ?? "",
    jobName: job?.name ?? "",
    photoDays: (days ?? []).map((d) => formatDate(d.date, { weekday: true })),
    version: version?.version ?? 0,
    title: version?.title ?? "Agreement",
    sections: asSections(version?.sections),
    signerName: sig.signer_name,
    signerEmail: sig.signer_email,
    initials: (sig.initials ?? {}) as Record<string, string>,
    signedAt: sig.signed_at,
    ipAddress: (sig.ip_address as string | null) ?? null,
    signatureId: sig.id,
  });

  const path = `${sig.company_id}/${sig.job_id}/${sig.id}.pdf`;
  const { error: uploadError } = await admin.storage
    .from(AGREEMENT_BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (uploadError) throw new Error(`could not store the PDF: ${uploadError.message}`);
  const { error: updateError } = await admin.from("agreement_signatures").update({ pdf_path: path }).eq("id", sig.id);
  if (updateError) throw new Error(`could not record the PDF: ${updateError.message}`);
  return path;
}

/** A five-minute download link, for someone who has already passed an RLS read. */
export async function agreementDownloadUrl(path: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(AGREEMENT_BUCKET).createSignedUrl(path, 300, { download: true });
  if (error || !data) throw new Error("could not make a download link");
  return data.signedUrl;
}

/**
 * Emails the signer a copy of what they signed, with the PDF attached. It
 * goes through the mail guard like every other message, so in test mode it
 * reaches the test address only. The email carries a fresh portal link for
 * the signer when they are one of the job's contacts. Returns whether it
 * went; never throws, so a mail problem cannot undo a signature.
 */
export async function emailAgreementCopy(signatureId: string, siteUrl?: string): Promise<boolean> {
  try {
    const path = await fileAgreementPdf(signatureId);
    const admin = createAdminClient();
    const { data: sig } = await admin
      .from("agreement_signatures")
      .select("company_id, job_id, signer_name, signer_email, signed_at, jobs(name, organizations(name), companies(name, time_zone))")
      .eq("id", signatureId)
      .single();
    if (!sig?.signer_email) return false;
    const { data: file, error } = await admin.storage.from(AGREEMENT_BUCKET).download(path);
    if (error || !file) return false;
    const { data: days } = await admin.from("photo_days").select("date").eq("job_id", sig.job_id).eq("status", "scheduled").order("date");
    const portalLink = siteUrl ? await signerPortalLink(admin, sig, siteUrl).catch(() => null) : null;
    const job = sig.jobs as { name: string; organizations: { name: string } | null; companies: { name: string; time_zone: string } | null } | null;
    const league = job?.organizations?.name ?? job?.name ?? "your league";
    const message = renderMessage(
      "agreement.signed_copy",
      agreementCopyWords({
        signerName: sig.signer_name,
        league,
        company: job?.companies?.name ?? "",
        photoDays: (days ?? []).map((d) => d.date),
        signedOn: todayIn(job?.companies?.time_zone ?? "America/New_York", new Date(sig.signed_at)),
        portalLink,
      }),
      await savedMessages(admin, sig.company_id),
    );
    return await sendSystemMail(sig.company_id, {
      to: [sig.signer_email],
      as: "planning",
      subject: message.subject,
      body: message.body,
      attachments: [{ filename: agreementFilename(league), contentType: "application/pdf", content: new Uint8Array(await file.arrayBuffer()) }],
    });
  } catch {
    return false;
  }
}

/**
 * A fresh portal link for the signer, as the other coordinator emails carry.
 * Only for one of the job's own contacts, matched by email: a link signs its
 * holder in as that contact, so it is never made for any other address.
 */
async function signerPortalLink(
  admin: ReturnType<typeof createAdminClient>,
  sig: { company_id: string; job_id: string; signer_email: string },
  siteUrl: string,
): Promise<string | null> {
  const email = sig.signer_email.trim().toLowerCase();
  const [{ data: people }, { data: days }] = await Promise.all([
    admin.from("job_contacts").select("contacts(id, email)").eq("job_id", sig.job_id),
    admin.from("photo_days").select("date").eq("job_id", sig.job_id).order("date", { ascending: false }).limit(1),
  ]);
  const contact = (people ?? [])
    .map((p) => p.contacts as { id: string; email: string | null } | null)
    .find((c) => c?.email?.trim().toLowerCase() === email);
  if (!contact) return null;
  const { token, hash } = newPortalToken();
  const { error } = await admin.from("portal_links").insert({
    company_id: sig.company_id,
    job_id: sig.job_id,
    contact_id: contact.id,
    token_hash: hash,
    expires_at: portalLinkExpiry(days?.[0]?.date).toISOString(),
  });
  if (error) return null;
  return `${siteUrl.replace(/\/+$/, "")}/p/${token}`;
}

import { formatDate } from "@/lib/dates";
import { firstName } from "@/lib/clock/drafts";
import { safeFilename } from "@/lib/mail/mime";

// The words for the email that carries the signer's copy of the agreement,
// and the attachment's name. Pure, so it can be tested without a database.

export function agreementCopyWords(a: { signerName: string; league: string; company: string; photoDays: string[]; signedOn: string; portalLink?: string | null }): Record<string, string> {
  const days = a.photoDays.map((d) => formatDate(d, { weekday: true })).filter(Boolean);
  return {
    contact: firstName(a.signerName) ?? "there",
    league: a.league,
    company: a.company,
    signed_on: formatDate(a.signedOn, { weekday: true }) ?? "",
    photo_day: days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}` : (days[0] ?? "the date we are holding for you"),
    // No link could be made (the signer is not one of the job's contacts): point them at the one they have.
    portal_link: a.portalLink || "open it with the same link you used to sign",
  };
}

export function agreementFilename(league: string) {
  return safeFilename(`Photo day agreement - ${league}.pdf`);
}

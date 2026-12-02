// Blocking a sender from the support desk. The database decides what may be
// blocked (public.support_block_sender); this file only shapes the choices
// the button offers.

/** Mail domains shared by the public. Mirrors private.public_mail_domains() in the database; a test fails if they drift. */
export const PUBLIC_MAIL_DOMAINS = [
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "rocketmail.com", "outlook.com", "hotmail.com",
  "live.com", "msn.com", "aol.com", "icloud.com", "me.com", "mac.com", "comcast.net", "verizon.net", "att.net",
  "sbcglobal.net", "bellsouth.net", "cox.net", "charter.net", "optonline.net", "earthlink.net", "proton.me",
  "protonmail.com", "gmx.com", "mail.com", "zoho.com", "yandex.com", "duck.com",
] as const;

/** The domain of an address when blocking all of it can be offered, else null. */
export function blockableDomain(email: string | null | undefined): string | null {
  const e = email?.trim().toLowerCase() ?? "";
  const at = e.lastIndexOf("@");
  if (at < 1 || at === e.length - 1) return null;
  const domain = e.slice(at + 1);
  return (PUBLIC_MAIL_DOMAINS as readonly string[]).includes(domain) ? null : domain;
}

/** The database's refusal, in words for the person. */
export function blockProblem(message: string | undefined): string {
  const m = message ?? "";
  if (m.includes("league contact")) return "A league contact uses that address or domain, so it cannot be blocked.";
  if (m.includes("own addresses")) return "That is one of the company's own addresses.";
  if (m.includes("used by the public")) return "That domain is used by the public. Block the one address instead.";
  if (m.includes("no sender address")) return "This conversation has no sender address to block.";
  return "The sender could not be blocked. Try again.";
}

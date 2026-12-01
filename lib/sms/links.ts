// The privacy policy and terms shown beside the shift texts consent box. The
// public addresses and the wording are settings rows; only a plain https
// address becomes a link, and the wording is shown as text, never as HTML.

export type Policy = { url: string | null; text: string | null };
export type Policies = { privacy: Policy; terms: Policy };

export const POLICY_TEXT_MAX = 30000;

/** A typed or stored value as an https address, or null when it is not one. */
export function publicPageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const typed = value.trim();
  if (!typed || typed.length > 300) return null;
  try {
    const url = new URL(typed);
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** A page's wording as stored, or null when there is none. */
export function policyText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, POLICY_TEXT_MAX) : null;
}

/** What text_policy_links() returned, checked again before it is shown. */
export function policiesFrom(data: unknown): Policies {
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    privacy: { url: publicPageUrl(d.privacy_url), text: policyText(d.privacy_text) },
    terms: { url: publicPageUrl(d.terms_url), text: policyText(d.terms_text) },
  };
}

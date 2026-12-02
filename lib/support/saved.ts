// Saved replies can hold a few blanks that are filled in when one is put into
// the reply box. Unknown blanks are left as written so nobody sends a reply
// with a silent gap.

export const SAVED_REPLY_BLANKS = ["{first_name}", "{my_name}", "{signature}"] as const;

export function firstNameOf(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // An address or a company name is not a first name.
  return /^[\p{L}'-]{2,30}$/u.test(first) ? first : "";
}

/**
 * `hasSignature` says the sender's signature already sits at the bottom of
 * the reply box, so {signature} is simply taken out. Without one it becomes
 * the sender's name.
 */
export function fillSavedReply(body: string, who: { customerName?: string | null; myName?: string | null; hasSignature?: boolean }): string {
  const first = firstNameOf(who.customerName) || "there";
  const mine = firstNameOf(who.myName);
  const signed = who.hasSignature ? "" : (who.myName ?? "").trim() || "{signature}";
  return body
    .replaceAll("{first_name}", first)
    .replaceAll("{my_name}", mine || "{my_name}")
    .replaceAll("{signature}", signed)
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

/**
 * Notes left for the person to fill in: anything in [square brackets] (a
 * drafted reply marks what it did not know that way, sometimes over several
 * lines), a bracket left open or closed on its own, and any saved reply blank
 * still in {curly braces}. A reply holding one is not sent.
 */
export function unfilledNotes(body: string): string[] {
  const short = (text: string) => {
    const one = text.replace(/\s+/g, " ");
    return one.length > 60 ? `${one.slice(0, 57)}...]` : one;
  };
  const found = (body.match(/\[[^\[\]]*\]|\{[a-z_]{2,30}\}/g) ?? []).filter((n) => n.length > 2).map(short);
  // A bracket with no partner is still a note someone began.
  const rest = body.replace(/\[[^\[\]]*\]/g, "");
  if (/[\[\]]/.test(rest)) found.push("a stray [ or ]");
  return [...new Set(found)].slice(0, 5);
}

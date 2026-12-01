// Shared by list pages (server) and their search boxes (browser), so it lives
// outside the client files: a server page cannot call a client export.

/** Lowercase, with accents and punctuation dropped, so "st marys" finds "St. Mary's". */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Every word typed has to appear somewhere in the row's words. */
export function matches(words: string, query: string) {
  const terms = plain(query).split(" ").filter(Boolean);
  return terms.every((t) => words.includes(t));
}

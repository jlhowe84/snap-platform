// The portal guide: one PDF a company uploads, sent with its portal invites.
// Shared by the browser and the server, so both apply the same limits.

export const GUIDE_BUCKET = "company-files";
/** Small on purpose: it rides on every invite beside anything a person attaches. */
export const GUIDE_MAX_BYTES = 5 * 1024 * 1024;

/** Whether a file name is one the guide can be: a PDF. */
export function isGuideName(name: string) {
  return /\.pdf$/i.test(name.trim());
}

const STAMP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/;

/** The name the file was uploaded with, from the name it is kept under. */
export function guideDisplayName(stored: string) {
  return stored.replace(STAMP, "") || "portal-guide.pdf";
}

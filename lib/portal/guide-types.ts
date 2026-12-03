// The coordinator guides: PDFs a company uploads once, sent with its portal
// invites. One explains the portal, the other the planning of a photo day.
// Shared by the browser and the server, so both apply the same limits.

export const GUIDE_KINDS = ["portal", "planning"] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];

export const GUIDE_LABEL: Record<GuideKind, { name: string; about: string; field: string }> = {
  portal: { name: "Portal guide", about: "Explains the portal to a league's coordinator.", field: "guide_portal" },
  planning: { name: "Planning guide", about: "Explains how a photo day is planned and what to expect, from booking to delivery.", field: "guide_planning" },
};

export function isGuideKind(value: unknown): value is GuideKind {
  return typeof value === "string" && (GUIDE_KINDS as readonly string[]).includes(value);
}

export const GUIDE_BUCKET = "company-files";
/** Small on purpose: both ride on every invite beside anything a person attaches. */
export const GUIDE_MAX_BYTES = 5 * 1024 * 1024;

/** Whether a file name is one the guide can be: a PDF. */
export function isGuideName(name: string) {
  return /\.pdf$/i.test(name.trim());
}

const STAMP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/;

/** The name the file was uploaded with, from the name it is kept under. */
export function guideDisplayName(stored: string) {
  return stored.replace(STAMP, "") || "guide.pdf";
}

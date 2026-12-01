// What a league logo may be. The bucket and the table enforce the same list;
// this copy lets the page say no before uploading.

export const LOGO_MAX_BYTES = 10 * 1024 * 1024;

export const LOGO_TYPES: Record<string, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WebP",
  "image/svg+xml": "SVG",
  "application/pdf": "PDF",
};

const BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

export const LOGO_ACCEPT = Object.keys(BY_EXTENSION).map((e) => `.${e}`).join(",");

/** Browsers report types unevenly, so the extension decides. */
export function logoMime(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return BY_EXTENSION[ext] ?? null;
}

/** A PDF cannot be shown as a picture; everything else can. */
export function logoShowsInline(mime: string) {
  return mime !== "application/pdf" && mime in LOGO_TYPES;
}

/**
 * Has the league been asked about its logo for this job yet? A logo counts as
 * settled for a job once it was uploaded or confirmed after the job was made,
 * so each new season's job asks again whether the logo is still the one to use.
 */
export function logoSettledFor(jobCreatedAt: string, logo: { confirmed_at: string | null } | null | undefined) {
  // An office upload has no confirmation yet: the league is still asked.
  return !!logo?.confirmed_at && Date.parse(logo.confirmed_at) >= Date.parse(jobCreatedAt);
}

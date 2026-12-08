// Copy blocks: wording kept in Settings that the office copies out of a
// production step and pastes somewhere else (the gallery welcome message into
// Captura). A block is plain text or HTML with fill-ins in square brackets,
// filled from the job when the block is shown. No network and no database here.

export type CopyField = { token: string; what: string; sample: string };

export const COPY_FIELDS: CopyField[] = [
  { token: "[COUPONCODE]", what: "The job's coupon code", sample: "RIVER10" },
  { token: "[DATE]", what: "The day the coupon expires, written out", sample: "January 15, 2027" },
  { token: "[JOB]", what: "The job's name", sample: "Riverside Soccer Spring 2027" },
  { token: "[LEAGUE]", what: "The league's name", sample: "Riverside Soccer Club" },
];

export type CopyFacts = {
  coupon: string | null;
  /** A calendar date, YYYY-MM-DD. */
  expiresOn: string | null;
  job: string | null;
  league: string | null;
};

/** What a fill-in is called when the job has nothing to put in it. */
const MISSING: Record<string, string> = {
  "[COUPONCODE]": "the coupon code",
  "[DATE]": "the coupon's expiry date",
  "[JOB]": "the job's name",
  "[LEAGUE]": "the league's name",
};

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A block with a tag in it is pasted as HTML, so what is filled in is escaped. */
export function isHtml(body: string): boolean {
  return /<\/?[a-z][^>]*>/i.test(body);
}

/** "January 15, 2027". A calendar date has no time zone, so it is read in UTC. */
export function longDate(date: string | null): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(d);
}

function values(f: CopyFacts): Record<string, string | null> {
  return {
    "[COUPONCODE]": f.coupon?.trim() || null,
    "[DATE]": longDate(f.expiresOn),
    "[JOB]": f.job?.trim() || null,
    "[LEAGUE]": f.league?.trim() || null,
  };
}

/** The fill-ins a block uses, in the order of COPY_FIELDS. */
export function fieldsUsed(body: string): string[] {
  return COPY_FIELDS.map((f) => f.token).filter((t) => body.includes(t));
}

/**
 * Words in square capitals that are not a fill-in the platform knows, such as
 * a mistyped [COUPON]. They are left as written; the editor points them out.
 */
export function unknownFields(body: string): string[] {
  const known = new Set(COPY_FIELDS.map((f) => f.token));
  return [...new Set(body.match(/\[[A-Z][A-Z_]{1,30}\]/g) ?? [])].filter((t) => !known.has(t));
}

export type Filled = {
  /** The block with every fill-in the job could answer filled in. */
  text: string;
  /** What the job still lacks, in plain words. Empty means ready to copy. */
  missing: string[];
  html: boolean;
};

export function fillBlock(body: string, facts: CopyFacts): Filled {
  const html = isHtml(body);
  const v = values(facts);
  const missing: string[] = [];
  let text = body;
  for (const token of fieldsUsed(body)) {
    const value = v[token];
    if (!value) {
      missing.push(MISSING[token]);
      continue;
    }
    text = text.split(token).join(html ? escapeHtml(value) : value);
  }
  return { text, missing, html };
}

/** A block as the editor previews it: every fill-in given its sample. */
export function sampleBlock(body: string): string {
  const html = isHtml(body);
  return COPY_FIELDS.reduce((t, f) => t.split(f.token).join(html ? escapeHtml(f.sample) : f.sample), body);
}

export const COPY_BLOCK_NAME_MAX = 80;
export const COPY_BLOCK_BODY_MAX = 20000;

/** Days a coupon runs from the day the gallery goes live, unless the company's setting says otherwise. */
export const COUPON_DAYS_DEFAULT = 5;
export const COUPON_DAYS_SETTING = "production.coupon_expiry_days";

export function couponDays(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 90 ? value : COUPON_DAYS_DEFAULT;
}

/** A calendar date some days after another, both YYYY-MM-DD. */
export function daysAfter(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

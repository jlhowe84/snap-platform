import { z } from "zod";

// New-league leads and logged calls: the shapes the forms post and the words
// the screens use. Pure, so it can be tested without a database.

export const LEAD_SOURCES = ["email", "website", "phone", "referral", "other"] as const;
export const LEAD_STATUSES = ["new", "qualified", "offered", "won", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_SOURCE_LABEL: Record<(typeof LEAD_SOURCES)[number], string> = {
  email: "Email",
  website: "Website",
  phone: "Phone",
  referral: "Referral",
  other: "Other",
};

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  qualified: "Qualified",
  offered: "Offered",
  won: "Won",
  lost: "Lost",
};

/** Leads still being worked show on the season board; won and lost drop off it. */
export function isOpenLead(status: string) {
  return status === "new" || status === "qualified" || status === "offered";
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const count = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 100_000), "not a count");

export const LeadInput = z.object({
  org_name: z.string().trim().min(2).max(200),
  contact_name: text(200),
  contact_email: text(320).refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "not an email"),
  contact_phone: text(40),
  teams: count,
  participants: count,
  sports: z
    .string()
    .max(300)
    .transform((v) => [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 12)),
  preferred_dates: text(500),
  heard_from: text(300),
  source: z.enum(LEAD_SOURCES),
  notes: text(4000),
});
export type LeadValues = z.infer<typeof LeadInput>;

/** Reads the lead form. Returns the values, or the first problem in plain words. */
export function parseLead(form: { get(name: string): unknown }): { ok: true; lead: LeadValues } | { ok: false; message: string } {
  const str = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v : "";
  };
  const parsed = LeadInput.safeParse({
    org_name: str("org_name"),
    contact_name: str("contact_name"),
    contact_email: str("contact_email"),
    contact_phone: str("contact_phone"),
    teams: str("teams"),
    participants: str("participants"),
    sports: str("sports"),
    preferred_dates: str("preferred_dates"),
    heard_from: str("heard_from"),
    source: str("source") || "other",
    notes: str("notes"),
  });
  if (parsed.success) return { ok: true, lead: parsed.data };
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  const message =
    field === "org_name"
      ? "Give the league or organization a name."
      : field === "contact_email"
        ? "That email address does not look right."
        : field === "teams" || field === "participants"
          ? "Teams and players are whole numbers."
          : "One of the fields is too long.";
  return { ok: false, message };
}

/** The questions every new league is asked, and which ones this lead still lacks. */
export function leadGaps(lead: { teams: number | null; participants: number | null; sports: string[]; preferred_dates: string | null; heard_from: string | null }): string[] {
  const gaps: string[] = [];
  if (lead.teams == null) gaps.push("teams");
  if (lead.participants == null) gaps.push("players");
  if (!lead.sports.length) gaps.push("sport");
  if (!lead.preferred_dates) gaps.push("preferred dates");
  if (!lead.heard_from) gaps.push("how they heard of us");
  return gaps;
}

export const CallInput = z.object({
  direction: z.enum(["in", "out"]),
  who: text(200),
  about: z.string().trim().min(2).max(1000),
  outcome: text(1000),
});

/** One line for the timeline: who called whom, about what. */
export function callSummary(call: { direction: "in" | "out"; who: string | null; about: string }) {
  const who = call.who ?? "the league";
  return `${call.direction === "in" ? `Call from ${who}` : `Called ${who}`}: ${call.about}`;
}

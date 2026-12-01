import { z } from "zod";

// What the office may change by hand on a league and on the people linked to
// it, and the rules each value must pass. The forms and the actions both read
// from here.

export type Parsed<T> = { ok: true; values: T } | { ok: false; message: string };

export const ORG_TYPES = ["league", "club", "swim_team", "school", "single_team", "other"] as const;
export const ORG_TYPE_LABEL: Record<(typeof ORG_TYPES)[number], string> = {
  league: "League", club: "Club", swim_team: "Swim team", school: "School", single_team: "Single team", other: "Other",
};

/** The sales stages as they were kept in Notion. Other wording is allowed. */
export const RELATIONSHIPS = ["Lead", "Prospect", "Customer", "Past customer", "Lost"] as const;

export const CHANNELS = ["email", "text", "phone"] as const;
export const CHANNEL_LABEL: Record<(typeof CHANNELS)[number], string> = { email: "Email", text: "Text", phone: "Phone call" };

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const text = (max: number) => z.preprocess(blank, z.string().trim().max(max).nullable());
const list = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))] : []),
    z.array(z.string().max(60)).max(max),
  );
const email = z.preprocess(blank, z.email().max(200).nullable());

/** A web address as typed: "league.org" is saved as "https://league.org". */
const website = z.preprocess(
  (v) => {
    if (typeof v !== "string" || v.trim() === "") return null;
    const s = v.trim();
    return /^https?:\/\//i.test(s) ? s : `https://${s}`;
  },
  z.string().max(300).refine((s) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s), "url").nullable(),
);

const LeagueEdit = z.object({
  name: z.string().trim().min(2).max(160),
  short_name: text(60),
  org_type: z.enum(ORG_TYPES),
  relationship: text(60),
  active: z.preprocess((v) => v === "yes", z.boolean()),
  sports: list(10),
  seasons: list(8),
  size_note: text(200),
  website,
  email,
  phone: text(40),
  address: text(300),
  history: text(4000),
});
export type LeagueEditValues = z.infer<typeof LeagueEdit>;

const LEAGUE_FIELD: Record<string, string> = {
  name: "The league needs a name, 2 to 160 characters.",
  short_name: "The short name holds up to 60 characters.",
  sports: "List up to 10 sports, separated by commas.",
  seasons: "List up to 8 seasons, separated by commas.",
  website: "The website could not be read. It looks like league.org.",
  email: "Check the league's email address.",
  phone: "The phone number holds up to 40 characters.",
  history: "The history holds up to 4,000 characters.",
};

export function parseLeagueEdit(input: Record<string, unknown>): Parsed<LeagueEditValues> {
  const parsed = LeagueEdit.safeParse(input);
  if (!parsed.success) {
    const key = String(parsed.error.issues[0]?.path[0] ?? "");
    return { ok: false, message: LEAGUE_FIELD[key] ?? "One of the details is too long or could not be read." };
  }
  return { ok: true, values: parsed.data };
}

const PersonEdit = z.object({
  full_name: z.string().trim().min(2).max(160),
  role: text(80),
  email,
  phone: text(40),
  preferred_channel: z.preprocess(blank, z.enum(CHANNELS).nullable()),
  is_primary: z.preprocess((v) => v === "on" || v === "yes", z.boolean()),
});
export type PersonEditValues = z.infer<typeof PersonEdit>;

const PERSON_FIELD: Record<string, string> = {
  full_name: "The person needs a name.",
  email: "Check the email address.",
  phone: "The phone number holds up to 40 characters.",
};

export function parsePersonEdit(input: Record<string, unknown>): Parsed<PersonEditValues> {
  const parsed = PersonEdit.safeParse(input);
  if (!parsed.success) {
    const key = String(parsed.error.issues[0]?.path[0] ?? "");
    return { ok: false, message: PERSON_FIELD[key] ?? "One of the details is too long or could not be read." };
  }
  return { ok: true, values: parsed.data };
}

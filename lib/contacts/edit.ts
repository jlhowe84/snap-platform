import { z } from "zod";
import { CHANNELS, type Parsed } from "@/lib/leagues/edit";
import { splitAddresses } from "@/lib/mail/addresses";

// The contact book: what the office may change on a person and on their place
// on a job, and the rules each value must pass. The forms and the actions
// both read from here.

/** What a person does on a job. Saved as written here; shown with a capital. */
export const JOB_ROLES = ["coordinator", "president", "day-of contact", "billing", "board member", "other"] as const;
export type JobRole = (typeof JOB_ROLES)[number];

export function roleLabel(role: string | null | undefined): string {
  const r = (role ?? "").trim();
  return r ? r[0].toUpperCase() + r.slice(1) : "";
}

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const text = (max: number) => z.preprocess(blank, z.string().trim().max(max).nullable());
const tick = z.preprocess((v) => v === "on" || v === "yes" || v === true, z.boolean());

/** One address or several ("a@x.org, b@x.org"), saved separated by commas. */
const emails = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? v.split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean) : null),
  z.array(z.email().max(200)).min(1).max(5).nullable(),
).transform((list) => (list ? [...new Set(list.map((a) => a.toLowerCase()))].join(", ") : null));

const Person = z.object({
  full_name: z.string().trim().min(2).max(160),
  email: emails,
  phone: text(40),
  role_title: text(80),
  preferred_channel: z.preprocess(blank, z.enum(CHANNELS).nullable()),
  notes: text(4000),
});
export type ContactValues = z.infer<typeof Person>;

const OnJob = z.object({
  role: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.enum(JOB_ROLES)),
  is_primary: tick,
  gets_email: tick,
});
export type JobContactValues = z.infer<typeof OnJob>;

const FIELD: Record<string, string> = {
  full_name: "The person needs a name.",
  email: "Check the email address. Several addresses are separated by commas.",
  phone: "The phone number holds up to 40 characters.",
  role_title: "The title holds up to 80 characters.",
  notes: "The notes hold up to 4,000 characters.",
  role: "Pick the person's role on this job.",
};

function read<T>(schema: z.ZodType<T>, input: Record<string, unknown>): Parsed<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const key = String(parsed.error.issues[0]?.path[0] ?? "");
    return { ok: false, message: FIELD[key] ?? "One of the details is too long or could not be read." };
  }
  return { ok: true, values: parsed.data };
}

/** A person's own details, as kept in the contact book. */
export const parseContact = (input: Record<string, unknown>) => read(Person, input);

/** A person's place on one job: role, main contact, and whether the job's emails reach them. */
export const parseJobContact = (input: Record<string, unknown>) => read(OnJob, input);

/** Name, email and phone only: the short form used on the job page. */
export const parseContactBasics = (input: Record<string, unknown>) => read(Person.pick({ full_name: true, email: true, phone: true }), input);

// ---------------------------------------------------------------------------
// Possible duplicates: two records that share an email address or a name.
// ---------------------------------------------------------------------------

export type BookPerson = { id: string; full_name: string; email: string | null };
export type Twin = { id: string; why: "email" | "name" };

const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** For each person who looks like another record, the other records and why. */
export function findTwins(people: BookPerson[]): Map<string, Twin[]> {
  const byEmail = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, key: string, id: string) => {
    if (!key) return;
    const list = map.get(key);
    if (list) {
      if (!list.includes(id)) list.push(id);
    } else map.set(key, [id]);
  };
  for (const p of people) {
    for (const a of splitAddresses(p.email)) push(byEmail, a.toLowerCase(), p.id);
    push(byName, nameKey(p.full_name), p.id);
  }
  const twins = new Map<string, Twin[]>();
  const pair = (ids: string[], why: Twin["why"]) => {
    if (ids.length < 2) return;
    for (const id of ids) {
      const list = twins.get(id) ?? [];
      for (const other of ids) {
        if (other !== id && !list.some((t) => t.id === other)) list.push({ id: other, why });
      }
      twins.set(id, list);
    }
  };
  // Email first, so a pair that shares both is listed as the stronger match.
  for (const ids of byEmail.values()) pair(ids, "email");
  for (const ids of byName.values()) pair(ids, "name");
  return twins;
}

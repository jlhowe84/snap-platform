// The Notion sync's decisions: which rows are new, where each new row goes,
// and what changed on rows already here. Pure, so it can be tested without
// Notion or a database.

import { seasonForDate } from "@/lib/season";
import { SEEN_FIELDS, type NotionJobRow, type Seen, type SeenField } from "./shape";

export const NOTION_SETTING_KEYS = ["notion.sync_enabled", "notion.jobs_database_id", "notion.look_back_days"];
const DEFAULT_LOOK_BACK_DAYS = 45;

export function notionSettings(rows: { key: string; value: unknown }[]) {
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  const db = get("notion.jobs_database_id");
  const back = get("notion.look_back_days");
  return {
    // Off unless an owner or admin turns it on; it goes off for good at cutover.
    enabled: get("notion.sync_enabled") === true,
    databaseId: typeof db === "string" && /^[0-9a-f]{32}$/.test(db.replace(/-/g, "").toLowerCase()) ? db.replace(/-/g, "").toLowerCase() : null,
    lookBackDays: typeof back === "number" && back >= 1 && back <= 365 ? Math.floor(back) : DEFAULT_LOOK_BACK_DAYS,
  };
}

/** A Notion row the platform already knows. */
export type KnownRow = {
  page_id: string;
  job_id: string | null;
  photo_day_id: string | null;
  seen: Partial<Seen> | null;
  missing_since: string | null;
};

/** A job already in the platform, with what the sync matches and compares. */
export type KnownJob = {
  id: string;
  org_id: string | null;
  org_page_id: string | null;
  name: string;
  status: string;
  lab: string | null;
  /** When production was started here. From then on the production board owns the job's status. */
  production_started_at?: string | null;
  days: KnownDay[];
};
export type KnownDay = {
  id: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** Where a new row goes: a job already here, or a new job (rows sharing a key share it). */
export type Add = { row: NotionJobRow; jobId: string | null; newJobKey: string | null };
export type Change = { page_id: string; job_id: string | null; photo_day_id: string | null; field: SeenField | "removed"; old_value: string | null; new_value: string | null };
export type Plan = {
  adds: Add[];
  changes: Change[];
  /** Rows to stamp as seen, with the values read this time. */
  seen: { page_id: string; seen: Seen }[];
  /** Rows already here that Notion no longer lists. */
  missing: string[];
  /** Rows left out, and why. */
  skipped: { booth: number; noDate: number };
};

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** Notion's Status column as the platform's job status and lab. */
export function notionStatus(status: string | null): { status: string; lab: string | null } {
  switch (status) {
    case "In Production":
      return { status: "in_production", lab: null };
    case "Marco":
      return { status: "at_lab", lab: "marco" };
    case "Alkit":
      return { status: "at_lab", lab: "alkit" };
    case "Delivered":
      return { status: "delivered", lab: null };
    case "Complete":
      return { status: "complete", lab: null };
    case "Archived":
      return { status: "archived", lab: null };
    case "Cancelled":
      return { status: "cancelled", lab: null };
    default:
      return { status: "planning", lab: null };
  }
}

function sameSeasonJob(jobs: KnownJob[], row: NotionJobRow): KnownJob | null {
  if (!row.account_page_id || !row.date) return null;
  const season = seasonForDate(row.date);
  const name = norm(row.name);
  return (
    jobs.find(
      (j) =>
        j.org_page_id === row.account_page_id &&
        norm(j.name) === name &&
        !["cancelled", "released", "archived"].includes(j.status) &&
        j.days.some((d) => seasonForDate(d.date) === season),
    ) ?? null
  );
}

/** Does the platform already hold this value? Then there is nothing to decide. */
function platformHas(field: SeenField, value: string | null, job: KnownJob | null, day: KnownDay | null): boolean {
  if (field === "status") {
    if (!job) return false;
    // Once production is started here, the status follows the production
    // steps. A status typed in Notion would take the job off the board with
    // steps still open (Flyers Youth, 2026-12-08), so it is never offered.
    if (job.production_started_at) return true;
    const want = notionStatus(value);
    // Planning in Notion says nothing about held, offered or booked here.
    if (want.status === "planning") return true;
    return job.status === want.status && (want.lab === null || job.lab === want.lab);
  }
  if (!day) return false;
  if (field === "start_time" || field === "end_time") return hhmm(day[field]) === value;
  return norm(day[field]) === norm(value);
}

export function planNotionSync(input: {
  rows: NotionJobRow[];
  known: KnownRow[];
  jobs: KnownJob[];
  today: string;
  /** Rows dated before this were not asked for, so their absence means nothing. */
  from: string;
}): Plan {
  const known = new Map(input.known.map((k) => [k.page_id, k]));
  const jobOfDay = new Map<string, { job: KnownJob; day: KnownDay }>();
  const jobById = new Map(input.jobs.map((j) => [j.id, j]));
  for (const job of input.jobs) for (const day of job.days) jobOfDay.set(day.id, { job, day });

  const plan: Plan = { adds: [], changes: [], seen: [], missing: [], skipped: { booth: 0, noDate: 0 } };
  const returned = new Set<string>();
  // New jobs this run makes, so two new rows of one league, name and season share one.
  const fresh = new Map<string, string>();

  const rows = [...input.rows].sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9") || a.page_id.localeCompare(b.page_id));
  for (const row of rows) {
    returned.add(row.page_id);
    if (row.job_type === "Photo Booth") {
      plan.skipped.booth += 1;
      continue;
    }
    const k = known.get(row.page_id);
    if (!k) {
      if (!row.date) {
        plan.skipped.noDate += 1;
        continue;
      }
      const match = sameSeasonJob(input.jobs, row);
      if (match) {
        plan.adds.push({ row, jobId: match.id, newJobKey: null });
        continue;
      }
      const key = row.account_page_id ? `${row.account_page_id}|${norm(row.name)}|${seasonForDate(row.date)}` : `page|${row.page_id}`;
      if (!fresh.has(key)) fresh.set(key, row.page_id);
      plan.adds.push({ row, jobId: null, newJobKey: key });
      continue;
    }

    plan.seen.push({ page_id: row.page_id, seen: row.seen });
    const at = k.photo_day_id ? jobOfDay.get(k.photo_day_id) : undefined;
    const job = at?.job ?? (k.job_id ? (jobById.get(k.job_id) ?? null) : null);
    const day = at?.day ?? null;
    // A row whose photo day was deleted here stays deleted; nothing to compare.
    if (!job) continue;
    for (const field of SEEN_FIELDS) {
      const now = row.seen[field];
      const before = k.seen?.[field] ?? null;
      if ((now ?? null) === (before ?? null)) continue;
      if (field === "date") {
        if (!now || !day || day.date === now) continue;
      } else if (platformHas(field, now, job, day)) continue;
      if (field !== "status" && field !== "date" && !day) continue;
      plan.changes.push({ page_id: row.page_id, job_id: job.id, photo_day_id: day?.id ?? null, field, old_value: before, new_value: now });
    }
  }

  for (const k of input.known) {
    if (returned.has(k.page_id) || k.missing_since) continue;
    const at = k.photo_day_id ? jobOfDay.get(k.photo_day_id) : undefined;
    const date = k.seen?.date ?? null;
    // Only an upcoming day that the list should have held counts as removed.
    if (!at || !date || date < input.from || at.day.date < input.today) continue;
    if (["cancelled", "released", "archived"].includes(at.job.status)) continue;
    plan.missing.push(k.page_id);
    plan.changes.push({ page_id: k.page_id, job_id: at.job.id, photo_day_id: at.day.id, field: "removed", old_value: date, new_value: null });
  }
  return plan;
}

import { describe, expect, it } from "vitest";
import { notionSettings, notionStatus, planNotionSync, type KnownJob, type KnownRow } from "@/lib/notion/plan";
import { jobRow, localParts, notionId, parseClock, type NotionJobRow, type NotionPage } from "@/lib/notion/shape";

const TZ = "America/New_York";
const P1 = "41e823c046f6801dad83e5a6d38dd2e0";
const P2 = "41e823c046f680a9af88dae85ccbc5c6";
const P3 = "421823c046f68069bd99f309d40276f4";
const ORG = "2fd823c046f68132b76fd150ceb0a321";

function page(id: string, props: Record<string, unknown>): NotionPage {
  return { id, properties: props };
}
const titleProp = (s: string) => ({ type: "title", title: [{ plain_text: s }] });
const textProp = (s: string) => ({ type: "rich_text", rich_text: s ? [{ plain_text: s }] : [] });
const select = (s: string | null) => ({ type: "select", select: s ? { name: s } : null });
const dateProp = (start: string | null, end: string | null = null) => ({ type: "date", date: start ? { start, end } : null });

function row(over: Partial<NotionJobRow> & { page_id: string }): NotionJobRow {
  const base = {
    name: "League Soccer",
    job_type: "Photo Day",
    status: "Planning",
    date: "2027-04-12",
    start_time: "16:00",
    end_time: "20:00",
    location_name: null,
    address: null,
    city: null,
    state: null,
    zip: null,
    location_details: null,
    inside: null,
    alt_indoor: null,
    sports: [],
    expected_teams: null,
    expected_subjects: null,
    delivery: null,
    team_format: null,
    sponsors: null,
    promo: null,
    coupon: null,
    planning_stage: null,
    production_stage: null,
    captura_id: null,
    shop_url: null,
    account_page_id: ORG as string | null,
    contact_page_ids: [],
    ...over,
  };
  return {
    ...base,
    seen: {
      date: base.date,
      start_time: base.start_time,
      end_time: base.end_time,
      location_name: base.location_name,
      address: base.address,
      city: base.city,
      state: base.state,
      zip: base.zip,
      status: base.status,
    },
  };
}

function job(over: Partial<KnownJob> = {}): KnownJob {
  return {
    id: "job-1",
    org_id: "org-1",
    org_page_id: ORG,
    name: "League Soccer",
    status: "planning",
    lab: null,
    days: [{ id: "day-1", date: "2027-04-10", start_time: "16:00:00", end_time: "20:00:00", location_name: null, address: null, city: null, state: null, zip: null }],
    ...over,
  };
}

const known = (over: Partial<KnownRow> = {}): KnownRow => ({ page_id: P1, job_id: "job-1", photo_day_id: "day-1", seen: row({ page_id: P1, date: "2027-04-10" }).seen, missing_since: null, ...over });

describe("reading a Notion page", () => {
  it("takes a page id with or without dashes, or from an address", () => {
    expect(notionId("41e823c0-46f6-801d-ad83-e5a6d38dd2e0")).toBe(P1);
    expect(notionId(`https://app.notion.com/p/${P1}`)).toBe(P1);
    expect(notionId("not an id")).toBeNull();
  });

  it("turns a date and time into the company's day and clock time", () => {
    expect(localParts("2026-12-04T01:00:00.000Z", TZ)).toEqual({ date: "2026-12-03", time: "20:00" });
    expect(localParts("2027-01-23T07:00:00.000-05:00", TZ)).toEqual({ date: "2027-01-23", time: "07:00" });
    expect(localParts("2026-12-16", TZ)).toEqual({ date: "2026-12-16", time: null });
    expect(localParts(null, TZ)).toEqual({ date: null, time: null });
  });

  it("reads typed start times", () => {
    expect(parseClock("5:00 PM")).toBe("17:00");
    expect(parseClock("12 am")).toBe("00:00");
    expect(parseClock("17:30")).toBe("17:30");
    expect(parseClock("soon")).toBeNull();
  });

  it("reads a jobs row", () => {
    const r = jobRow(
      page("41e823c0-46f6-801d-ad83-e5a6d38dd2e0", {
        Name: titleProp("Downingtown Thunder Wrestling"),
        "Job Type": select("Photo Day"),
        Status: select("Planning"),
        Date: dateProp("2026-12-03T21:00:00.000Z", "2026-12-04T01:00:00.000Z"),
        "Location Name": textProp("High School"),
        Sport: { type: "multi_select", multi_select: [{ name: "Wrestling" }] },
        Account: { type: "relation", relation: [{ id: "2fd823c0-46f6-8132-b76f-d150ceb0a321" }] },
        "Captura Job ID": { type: "number", number: 12345 },
        "Flyer URL": { type: "formula", formula: { type: "string", string: "x" } },
      }),
      TZ,
    );
    expect(r).toMatchObject({
      page_id: P1,
      name: "Downingtown Thunder Wrestling",
      date: "2026-12-03",
      start_time: "16:00",
      end_time: "20:00",
      location_name: "High School",
      sports: ["Wrestling"],
      account_page_id: ORG,
      captura_id: 12345,
    });
    expect(r?.seen.status).toBe("Planning");
  });

  it("falls back to the typed start time on a date with no time", () => {
    const r = jobRow(page(P2, { Name: titleProp("X"), Date: dateProp("2026-12-16"), "Start Time": textProp("5:30 PM") }), TZ);
    expect(r).toMatchObject({ date: "2026-12-16", start_time: "17:30", end_time: null });
  });
});

describe("settings", () => {
  it("is off unless switched on, and needs a database id", () => {
    expect(notionSettings([])).toMatchObject({ enabled: false, databaseId: null, lookBackDays: 45 });
    expect(notionSettings([{ key: "notion.sync_enabled", value: "true" }]).enabled).toBe(false);
    expect(
      notionSettings([
        { key: "notion.sync_enabled", value: true },
        { key: "notion.jobs_database_id", value: "4D90C659-0b3a-4dfc-a830-b93214b9128c" },
      ]),
    ).toMatchObject({ enabled: true, databaseId: "4d90c6590b3a4dfca830b93214b9128c" });
  });
});

describe("planning a sync", () => {
  const base = { today: "2026-11-30", from: "2026-10-16" };

  it("makes a new job for a row not seen before", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1, name: "New League" })], known: [], jobs: [job()] });
    expect(plan.adds).toHaveLength(1);
    expect(plan.adds[0]).toMatchObject({ jobId: null });
    expect(plan.changes).toEqual([]);
  });

  it("adds a photo day to the job of the same league, name and season", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P2, date: "2027-04-12" })], known: [], jobs: [job()] });
    expect(plan.adds[0]).toMatchObject({ jobId: "job-1", newJobKey: null });
  });

  it("keeps a different name or another season as its own job", () => {
    const plan = planNotionSync({
      ...base,
      rows: [row({ page_id: P2, name: "League Soccer Girls" }), row({ page_id: P3, date: "2027-10-09" })],
      known: [],
      jobs: [job()],
    });
    expect(plan.adds.map((a) => a.jobId)).toEqual([null, null]);
    expect(new Set(plan.adds.map((a) => a.newJobKey)).size).toBe(2);
  });

  it("puts several new rows of one league, name and season on one new job", () => {
    const plan = planNotionSync({
      ...base,
      rows: [row({ page_id: P1, date: "2027-04-12" }), row({ page_id: P2, date: "2027-04-13" }), row({ page_id: P3, date: "2027-04-14" })],
      known: [],
      jobs: [],
    });
    expect(plan.adds).toHaveLength(3);
    expect(new Set(plan.adds.map((a) => a.newJobKey)).size).toBe(1);
  });

  it("never joins rows that have no league", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1, account_page_id: null }), row({ page_id: P2, account_page_id: null })], known: [], jobs: [] });
    expect(new Set(plan.adds.map((a) => a.newJobKey)).size).toBe(2);
  });

  it("does not attach to a cancelled job", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P2 })], known: [], jobs: [job({ status: "cancelled" })] });
    expect(plan.adds[0].jobId).toBeNull();
  });

  it("skips booth rows and rows with no date", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1, job_type: "Photo Booth" }), row({ page_id: P2, date: null })], known: [], jobs: [] });
    expect(plan.adds).toEqual([]);
    expect(plan.skipped).toEqual({ booth: 1, noDate: 1 });
  });

  it("never adds a row it already knows, even when its photo day was deleted here", () => {
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1 })], known: [known({ photo_day_id: null, job_id: null })], jobs: [job()] });
    expect(plan.adds).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it("lists a change in Notion without touching the platform", () => {
    const plan = planNotionSync({
      ...base,
      rows: [row({ page_id: P1, date: "2027-04-17", start_time: "17:00", location_name: "Field 2" })],
      known: [known()],
      jobs: [job()],
    });
    expect(plan.adds).toEqual([]);
    expect(plan.changes.map((c) => [c.field, c.old_value, c.new_value])).toEqual([
      ["date", "2027-04-10", "2027-04-17"],
      ["start_time", "16:00", "17:00"],
      ["location_name", null, "Field 2"],
    ]);
    expect(plan.seen[0].seen.date).toBe("2027-04-17");
  });

  it("stays quiet when nothing changed in Notion, whatever the platform holds", () => {
    const j = job();
    j.days[0].start_time = "09:00:00";
    j.days[0].location_name = "Edited here";
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1, date: "2027-04-10" })], known: [known()], jobs: [j] });
    expect(plan.changes).toEqual([]);
  });

  it("stays quiet when the platform already has the new value", () => {
    const j = job();
    j.days[0].start_time = "17:00:00";
    const plan = planNotionSync({ ...base, rows: [row({ page_id: P1, date: "2027-04-10", start_time: "17:00" })], known: [known()], jobs: [j] });
    expect(plan.changes).toEqual([]);
  });

  it("lists a status that moved on, and ignores a move back to planning", () => {
    const moved = planNotionSync({ ...base, rows: [row({ page_id: P1, date: "2027-04-10", status: "Alkit" })], known: [known()], jobs: [job()] });
    expect(moved.changes.map((c) => [c.field, c.new_value])).toEqual([["status", "Alkit"]]);
    const same = planNotionSync({ ...base, rows: [row({ page_id: P1, date: "2027-04-10", status: "Alkit" })], known: [known()], jobs: [job({ status: "at_lab", lab: "alkit" })] });
    expect(same.changes).toEqual([]);
    const back = planNotionSync({
      ...base,
      rows: [row({ page_id: P1, date: "2027-04-10" })],
      known: [known({ seen: { ...known().seen, status: "Alkit" } })],
      jobs: [job({ status: "held" })],
    });
    expect(back.changes).toEqual([]);
  });

  it("flags an upcoming row Notion no longer lists, once", () => {
    const first = planNotionSync({ ...base, rows: [], known: [known()], jobs: [job()] });
    expect(first.missing).toEqual([P1]);
    expect(first.changes.map((c) => c.field)).toEqual(["removed"]);
    const again = planNotionSync({ ...base, rows: [], known: [known({ missing_since: "2026-11-30T00:00:00Z" })], jobs: [job()] });
    expect(again.changes).toEqual([]);
  });

  it("does not flag old rows the list never asked for", () => {
    const j = job();
    j.days[0].date = "2026-09-12";
    const plan = planNotionSync({ ...base, rows: [], known: [known({ seen: { ...known().seen, date: "2026-09-12" } })], jobs: [j] });
    expect(plan.changes).toEqual([]);
  });
});

describe("a job whose production runs here", () => {
  it("is never offered a status from Notion", () => {
    const plan = planNotionSync({
      today: "2026-11-30",
      from: "2026-10-16",
      rows: [row({ page_id: P1, date: "2027-04-10", status: "Complete" })],
      known: [known()],
      jobs: [job({ status: "in_production", production_started_at: "2027-04-11T15:00:00Z" })],
    });
    expect(plan.changes).toEqual([]);
  });
});

describe("Notion status", () => {
  it("maps the lab names to at the lab", () => {
    expect(notionStatus("Marco")).toEqual({ status: "at_lab", lab: "marco" });
    expect(notionStatus("Alkit")).toEqual({ status: "at_lab", lab: "alkit" });
    expect(notionStatus(null)).toEqual({ status: "planning", lab: null });
  });
});

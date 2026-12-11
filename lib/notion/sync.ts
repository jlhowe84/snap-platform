import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/dates";
import { shiftDay } from "@/lib/orders/plan";
import { createNotionClient, loadNotionToken, type NotionClient } from "./client";
import { NOTION_SETTING_KEYS, notionSettings, planNotionSync, type KnownJob, type KnownRow } from "./plan";
import { accountRow, contactRow, jobRow, type NotionJobRow, type Seen } from "./shape";

// Brings new rows of the Notion Jobs database into Jobs and Photo days. A
// server job, so it uses the service role, and it only reads Notion. Running
// it twice is harmless: a Notion row is recorded once under its page id.
//
//   - A row not seen before becomes a photo day: on the job of the same
//     league, name and season when there is one, otherwise on a new job.
//   - A row already here is never overwritten. What changed in Notion since
//     the last run is listed for a person to accept or dismiss.
//   - A row Notion no longer lists is flagged, never deleted.

const BUDGET_MS = 45_000;
const MAX_PAGES = 20;
// Leagues and contacts read from Notion in one run; the rest wait for the next.
const MAX_LOOKUPS = 40;

export type NotionSyncResult = {
  company: string;
  read: number;
  addedJobs: number;
  addedDays: number;
  changes: number;
  removed: number;
  noDate: number;
  error: string | null;
};

type Admin = ReturnType<typeof createAdminClient>;

async function loadState(admin: Admin, companyId: string) {
  const [known, jobs, days, orgs] = await Promise.all([
    admin.from("notion_job_rows").select("notion_page_id, job_id, photo_day_id, seen, missing_since").eq("company_id", companyId).limit(10000),
    admin.from("jobs").select("id, org_id, name, status, lab, production_started_at").eq("company_id", companyId).limit(10000),
    admin
      .from("photo_days")
      .select("id, job_id, date, start_time, end_time, location_name, address, city, state, zip")
      .eq("company_id", companyId)
      .limit(20000),
    admin.from("organizations").select("id, notion_page_id").eq("company_id", companyId).not("notion_page_id", "is", null).limit(10000),
  ]);
  for (const r of [known, jobs, days, orgs]) if (r.error) throw new Error(`Could not read the platform's jobs: ${r.error.message}`);

  const pageOfOrg = new Map((orgs.data ?? []).map((o) => [o.id, o.notion_page_id]));
  const byJob = new Map<string, KnownJob>();
  for (const j of jobs.data ?? []) {
    byJob.set(j.id, { id: j.id, org_id: j.org_id, org_page_id: j.org_id ? (pageOfOrg.get(j.org_id) ?? null) : null, name: j.name, status: j.status, lab: j.lab, production_started_at: j.production_started_at, days: [] });
  }
  for (const d of days.data ?? []) byJob.get(d.job_id)?.days.push(d);
  const knownRows: KnownRow[] = (known.data ?? []).map((k) => ({
    page_id: k.notion_page_id,
    job_id: k.job_id,
    photo_day_id: k.photo_day_id,
    seen: (k.seen ?? null) as Partial<Seen> | null,
    missing_since: k.missing_since,
  }));
  return { knownRows, jobs: [...byJob.values()], orgPages: new Set(pageOfOrg.values()) };
}

/** Makes sure the leagues and contacts the new rows point at exist here. */
async function bringPeople(admin: Admin, notion: NotionClient, companyId: string, rows: NotionJobRow[], orgPages: Set<string | null>, deadline: number) {
  let lookups = 0;
  const wantedOrgs = [...new Set(rows.map((r) => r.account_page_id).filter((p): p is string => !!p && !orgPages.has(p)))];
  for (const pageId of wantedOrgs) {
    if (lookups >= MAX_LOOKUPS || Date.now() >= deadline) break;
    lookups += 1;
    const a = accountRow(await notion.page(pageId));
    const { error } = await admin
      .from("organizations")
      .upsert({ company_id: companyId, ...a, notion_page_id: pageId, active: true }, { onConflict: "company_id,notion_page_id", ignoreDuplicates: true });
    if (error) throw new Error(`Could not add a league: ${error.message}`);
  }

  const contactPages = [...new Set(rows.flatMap((r) => r.contact_page_ids))];
  if (!contactPages.length) return;
  const { data: have, error } = await admin.from("contacts").select("notion_page_id").eq("company_id", companyId).in("notion_page_id", contactPages);
  if (error) throw new Error(`Could not read contacts: ${error.message}`);
  const haveSet = new Set((have ?? []).map((c) => c.notion_page_id));
  // A Notion contact that was merged into another record here is not added again.
  const { data: merged } = await admin.from("contacts").select("merged_notion_page_ids").eq("company_id", companyId).overlaps("merged_notion_page_ids", contactPages);
  for (const m of merged ?? []) for (const pageId of m.merged_notion_page_ids ?? []) haveSet.add(pageId);
  for (const pageId of contactPages) {
    if (haveSet.has(pageId)) continue;
    if (lookups >= MAX_LOOKUPS || Date.now() >= deadline) break;
    lookups += 1;
    const c = contactRow(await notion.page(pageId));
    const { error: e } = await admin
      .from("contacts")
      .upsert({ company_id: companyId, ...c, notion_page_id: pageId }, { onConflict: "company_id,notion_page_id", ignoreDuplicates: true });
    if (e) throw new Error(`Could not add a contact: ${e.message}`);
  }
}

/** Ties each new row's contacts to its league, as the first import did. */
async function linkContacts(admin: Admin, companyId: string, rows: NotionJobRow[]) {
  const pairs = rows.filter((r) => r.account_page_id && r.contact_page_ids.length);
  if (!pairs.length) return;
  const [{ data: orgs }, { data: contacts }] = await Promise.all([
    admin.from("organizations").select("id, notion_page_id").eq("company_id", companyId).in("notion_page_id", [...new Set(pairs.map((r) => r.account_page_id!))]),
    admin.from("contacts").select("id, notion_page_id, role_title").eq("company_id", companyId).in("notion_page_id", [...new Set(pairs.flatMap((r) => r.contact_page_ids))]),
  ]);
  const org = new Map((orgs ?? []).map((o) => [o.notion_page_id, o.id]));
  const contact = new Map((contacts ?? []).map((c) => [c.notion_page_id, c]));
  const links = new Map<string, { company_id: string; org_id: string; contact_id: string; role: string | null }>();
  for (const r of pairs) {
    const orgId = org.get(r.account_page_id!);
    if (!orgId) continue;
    for (const p of r.contact_page_ids) {
      const c = contact.get(p);
      if (c) links.set(`${orgId}|${c.id}`, { company_id: companyId, org_id: orgId, contact_id: c.id, role: c.role_title });
    }
  }
  if (links.size) await admin.from("organization_contacts").upsert([...links.values()], { onConflict: "org_id,contact_id", ignoreDuplicates: true });
}

export async function runNotionSync(onlyCompanyId?: string, budgetMs = BUDGET_MS): Promise<NotionSyncResult[]> {
  const admin = createAdminClient();
  let q = admin.from("companies").select("id, time_zone");
  if (onlyCompanyId) q = q.eq("id", onlyCompanyId);
  const { data: companies, error } = await q;
  if (error) throw new Error(`Could not list companies: ${error.message}`);

  const results: NotionSyncResult[] = [];
  for (const company of companies ?? []) {
    const { data: settingRows } = await admin.from("settings").select("key, value").eq("company_id", company.id).in("key", NOTION_SETTING_KEYS);
    const settings = notionSettings(settingRows ?? []);
    // Off means off, for the schedule and for the button alike.
    if (!settings.enabled) continue;

    const result: NotionSyncResult = { company: company.id, read: 0, addedJobs: 0, addedDays: 0, changes: 0, removed: 0, noDate: 0, error: null };
    results.push(result);
    const deadline = Date.now() + budgetMs;
    const timeZone = company.time_zone || "America/New_York";
    const today = todayIn(timeZone);
    const from = shiftDay(today, -settings.lookBackDays);

    try {
      if (!settings.databaseId) throw new Error("The Notion Jobs database is not set.");
      const token = await loadNotionToken(company.id);
      if (!token) throw new Error("No Notion key is stored.");
      const notion = createNotionClient(token);

      const rows: NotionJobRow[] = [];
      let cursor: string | null = null;
      let complete = false;
      for (let page = 0; page < MAX_PAGES && Date.now() < deadline; page += 1) {
        const got = await notion.rowsFrom(settings.databaseId, from, cursor);
        for (const p of got.rows) {
          if (p.archived || p.in_trash) continue;
          const row = jobRow(p, timeZone);
          if (row) rows.push(row);
        }
        cursor = got.next;
        if (!cursor) {
          complete = true;
          break;
        }
      }
      if (!complete) throw new Error("Notion's list was not read to the end. The next run tries again.");
      result.read = rows.length;

      const state = await loadState(admin, company.id);
      const plan = planNotionSync({ rows, known: state.knownRows, jobs: state.jobs, today, from });
      result.noDate = plan.skipped.noDate;

      // New rows. Leagues and contacts first, so each job lands on its league.
      const addRows = plan.adds.map((a) => a.row);
      await bringPeople(admin, notion, company.id, addRows, state.orgPages, deadline);
      const madeJobs = new Map<string, string>();
      for (const add of plan.adds) {
        const target = add.jobId ?? (add.newJobKey ? (madeJobs.get(add.newJobKey) ?? null) : null);
        const { data: jobId, error: e } = await admin.rpc("notion_add_row", { p_company: company.id, p_row: add.row, p_job: target ?? undefined });
        if (e) throw new Error(`Could not add "${add.row.name ?? "a Notion row"}": ${e.message}`);
        result.addedDays += 1;
        if (!target) {
          result.addedJobs += 1;
          if (add.newJobKey && jobId) madeJobs.set(add.newJobKey, jobId);
        }
      }
      await linkContacts(admin, company.id, addRows);

      // Rows already here: list what changed, then remember what was read.
      const now = new Date().toISOString();
      // A status change still waiting for a job whose production has since
      // started here is withdrawn: the production board owns that status now.
      const started = state.jobs.filter((j) => j.production_started_at).map((j) => j.id);
      if (started.length) await admin.from("notion_changes").delete().eq("company_id", company.id).eq("field", "status").eq("status", "pending").in("job_id", started);
      for (const c of plan.changes) {
        await admin.from("notion_changes").delete().eq("company_id", company.id).eq("notion_page_id", c.page_id).eq("field", c.field).eq("status", "pending");
        const { error: e } = await admin.from("notion_changes").insert({ company_id: company.id, notion_page_id: c.page_id, job_id: c.job_id, photo_day_id: c.photo_day_id, field: c.field, old_value: c.old_value, new_value: c.new_value });
        if (e) throw new Error(`Could not record a change: ${e.message}`);
        if (c.field === "removed") result.removed += 1;
        else result.changes += 1;
      }
      for (const s of plan.seen) {
        const { error: e } = await admin.from("notion_job_rows").update({ seen: s.seen, last_seen_at: now, missing_since: null }).eq("company_id", company.id).eq("notion_page_id", s.page_id);
        if (e) throw new Error(`Could not save what was read: ${e.message}`);
      }
      if (plan.missing.length) {
        await admin.from("notion_job_rows").update({ missing_since: now }).eq("company_id", company.id).in("notion_page_id", plan.missing);
      }
    } catch (e) {
      result.error = e instanceof Error ? e.message.slice(0, 300) : "Notion could not be read.";
    }
  }
  return results;
}

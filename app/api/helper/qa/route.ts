import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { helperFrom } from "@/lib/helper/auth";
import { findingKey, findingRows, HelperQaReport } from "@/lib/helper/qa";

// The iMac helper reports its check of one job's team cut-out folders: counts,
// how many coach files it renamed, and the list of things to look into (team
// and person names from the file names; never images). The list replaces the
// helper's earlier one for the job: a line that still holds keeps its tick, a
// line that no longer holds is dropped. Lines from other sources are untouched.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const device = await helperFrom(request);
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = HelperQaReport.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad report" }, { status: 400 });
  const { job: j, version } = parsed.data;
  const admin = createAdminClient();
  const now = new Date().toISOString();

  const { data: job } = await admin.from("jobs").select("id").eq("company_id", device.company_id).eq("id", j.id).maybeSingle();
  if (!job) return NextResponse.json({ error: "unknown job" }, { status: 404 });

  const [{ data: prev }, { data: before }] = await Promise.all([
    admin.from("job_team_qa").select("renamed, sheets, sheets_problem").eq("job_id", j.id).maybeSingle(),
    admin.from("job_qa_findings").select("id, kind, team, detail").eq("job_id", j.id).eq("source", "helper").limit(5000),
  ]);

  const { error } = await admin.from("job_team_qa").upsert({
    job_id: j.id,
    company_id: device.company_id,
    device_id: device.id,
    folder: j.folder,
    teams: j.teams,
    cutouts: j.cutouts,
    renamed: (prev?.renamed ?? 0) + j.renamed,
    // A report that says nothing about the sheet leaves what was known.
    sheets: j.sheets === undefined ? (prev?.sheets ?? null) : j.sheets,
    sheets_problem: j.sheets_problem === undefined ? (prev?.sheets_problem ?? null) : j.sheets_problem,
    checked_at: now,
  });
  if (error) return NextResponse.json({ error: "could not record the check" }, { status: 500 });

  const rows = findingRows(j.findings);
  const had = new Map((before ?? []).map((f) => [findingKey(f), f.id]));
  const keep = new Set(rows.map(findingKey));
  const added = rows.filter((r) => !had.has(findingKey(r)));
  const gone = [...had].filter(([key]) => !keep.has(key)).map(([, id]) => id);
  if (added.length) {
    const { error: addError } = await admin
      .from("job_qa_findings")
      .insert(added.map((r) => ({ ...r, company_id: device.company_id, job_id: j.id, source: "helper" })));
    if (addError) return NextResponse.json({ error: "could not record the findings" }, { status: 500 });
  }
  for (let i = 0; i < gone.length; i += 200) {
    await admin.from("job_qa_findings").delete().eq("job_id", j.id).eq("source", "helper").in("id", gone.slice(i, i + 200));
  }

  await admin.from("helper_devices").update({ last_seen_at: now, last_version: version }).eq("id", device.id);
  return NextResponse.json({ findings: rows.length, added: added.length, dropped: gone.length });
}

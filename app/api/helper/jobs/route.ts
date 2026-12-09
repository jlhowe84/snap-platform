import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/dates";
import { helperFrom } from "@/lib/helper/auth";
import { defaultFolderName, helperJobs } from "@/lib/helper/evidence";
import { RUN_PICKUP_MINUTES } from "@/lib/helper/run";

// The iMac helper asks here each run which job folders to make and which to
// count, and whose team cut-out folders to check. It gets job ids and folder
// names only. From helper 1.6.0 the one-minute run also says whether the NAS
// is mounted (?nas=1 or 0) and is told which jobs someone asked to have
// checked now.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const device = await helperFrom(request);
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data: company } = await admin.from("companies").select("time_zone").eq("id", device.company_id).single();
  const today = todayIn(company?.time_zone ?? "America/New_York");
  const nas = request.nextUrl.searchParams.get("nas");
  const now = new Date();
  const [{ data: rows, error }, { data: evidence }, { data: qaTasks }, { data: asked }] = await Promise.all([
    admin
      .from("jobs")
      .select("id, name, status, nas_folder, production_started_at, photo_days(date)")
      .eq("company_id", device.company_id)
      .in("status", ["in_production", "at_lab", "delivered"])
      .limit(1000),
    admin.from("job_folder_evidence").select("job_id, import_done_at, upload_done_at").eq("company_id", device.company_id),
    // Jobs whose team QA step is still open: the helper checks their cut-out
    // folders. Jobs whose Team composites step is open: it lists their folders.
    admin
      .from("tasks")
      .select("job_id, playbook_steps!inner(panel)")
      .eq("company_id", device.company_id)
      .in("playbook_steps.panel", ["team_qa", "comp_board"])
      .in("status", ["todo", "in_progress", "waiting"])
      .limit(1000),
    // Checks a person asked for and no run has taken yet, oldest first.
    admin
      .from("helper_run_requests")
      .select("id, job_id, jobs!inner(name, nas_folder, photo_days(date))")
      .eq("company_id", device.company_id)
      .eq("state", "requested")
      .gte("requested_at", new Date(now.getTime() - RUN_PICKUP_MINUTES * 60_000).toISOString())
      .order("requested_at")
      .limit(20),
  ]);
  if (error) return NextResponse.json({ error: "could not list jobs" }, { status: 500 });
  const jobs = helperJobs(
    (rows ?? []).map((r) => ({ ...r, days: (r.photo_days ?? []).map((d) => d.date) })),
    new Map((evidence ?? []).map((e) => [e.job_id, e])),
    {
      connectedAt: device.created_at,
      today,
      qa: new Set((qaTasks ?? []).filter((t) => t.playbook_steps.panel === "team_qa").map((t) => t.job_id).filter((id): id is string => !!id)),
      teams: new Set((qaTasks ?? []).filter((t) => t.playbook_steps.panel === "comp_board").map((t) => t.job_id).filter((id): id is string => !!id)),
    },
  );
  const runs = (asked ?? []).map((r) => ({
    id: r.id,
    job_id: r.job_id,
    folder: r.jobs.nas_folder?.trim() || defaultFolderName(r.jobs.name, (r.jobs.photo_days ?? []).map((d) => d.date).sort()[0] ?? null, today),
  }));
  await admin
    .from("helper_devices")
    .update({ last_seen_at: now.toISOString(), ...(nas === "1" || nas === "0" ? { nas_mounted: nas === "1", nas_checked_at: now.toISOString() } : {}) })
    .eq("id", device.id);
  return NextResponse.json({ jobs, runs });
}

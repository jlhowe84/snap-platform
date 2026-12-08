import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { helperFrom } from "@/lib/helper/auth";
import { HelperTeamsReport } from "@/lib/production/comp-board";
import { applyHelperTeams, refreshCompCounts } from "@/lib/production/comp-refresh";

// The iMac helper lists one job's team folders for the Teams board: how many
// cut-outs each folder in TEAMS/PNG holds, and the names of the finished
// composites in TEAMS/JPEG. Names and counts only; no images.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const device = await helperFrom(request);
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = HelperTeamsReport.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad report" }, { status: 400 });
  const { job: j, version } = parsed.data;
  const admin = createAdminClient();

  const { data: job } = await admin.from("jobs").select("id").eq("company_id", device.company_id).eq("id", j.id).maybeSingle();
  if (!job) return NextResponse.json({ error: "unknown job" }, { status: 404 });

  // The first listing of a job also brings in Captura's teams, so the board
  // has both sides before anyone opens it.
  const { data: board } = await admin.from("job_comp_boards").select("captura_at").eq("job_id", j.id).maybeSingle();
  if (!board?.captura_at) await refreshCompCounts(device.company_id, j.id);

  const result = await applyHelperTeams(admin, device, j);
  await admin.from("helper_devices").update({ last_seen_at: new Date().toISOString(), last_version: version }).eq("id", device.id);
  return NextResponse.json(result);
}

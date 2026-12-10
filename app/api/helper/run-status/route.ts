import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { helperFrom } from "@/lib/helper/auth";
import { HelperRunStatus } from "@/lib/helper/run";

// The iMac helper says where a check someone asked for stands: started, then
// finished or failed with one line of counts. "started" also claims the
// request, so two runs never take the same one.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const device = await helperFrom(request);
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = HelperRunStatus.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad status" }, { status: 400 });
  const { id, state, summary, version } = parsed.data;
  const admin = createAdminClient();
  const now = new Date().toISOString();

  const change =
    state === "started"
      ? admin
          .from("helper_run_requests")
          .update({ state: "running", started_at: now, device_id: device.id })
          .eq("id", id)
          .eq("company_id", device.company_id)
          .eq("state", "requested")
      : admin
          .from("helper_run_requests")
          .update({ state, finished_at: now, summary: summary || null, device_id: device.id })
          .eq("id", id)
          .eq("company_id", device.company_id)
          .in("state", ["requested", "running"]);
  const { data, error } = await change.select("id");
  if (error) return NextResponse.json({ error: "could not record it" }, { status: 500 });
  // Unknown, another company's, or already taken or ended: the helper leaves it alone.
  if (!data?.length) return NextResponse.json({ error: "not waiting" }, { status: 409 });

  await admin.from("helper_devices").update({ last_seen_at: now, last_version: version }).eq("id", device.id);
  return NextResponse.json({ ok: true });
}

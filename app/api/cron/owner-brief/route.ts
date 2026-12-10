import { NextResponse, type NextRequest } from "next/server";
import { isCronCall } from "@/lib/cron/auth";
import { runOwnerBriefs } from "@/lib/brief/run";

// Vercel Cron calls this twice each morning with "Authorization: Bearer
// $CRON_SECRET" (once for each side of the clock change; the job waits for
// 5 AM company time and writes a day's brief once). It reads figures and
// writes one post for Owner home. It sends nothing to anyone.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!isCronCall(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const result = await runOwnerBriefs();
    return NextResponse.json({ ok: result.failed === 0, ...result });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

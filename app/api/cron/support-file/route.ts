import { NextResponse, type NextRequest } from "next/server";
import { isCronCall } from "@/lib/cron/auth";
import { runSupportFiling } from "@/lib/support/filing";

// Vercel Cron calls this every ten minutes, a few minutes after the support
// mailbox sync. It labels customer conversations that have not been filed
// yet: what each is about, how the writer sounds and the order numbers they
// wrote. It sends nothing. The answer carries counts only, never mail.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!isCronCall(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const results = await runSupportFiling();
    return NextResponse.json({
      ok: results.every((r) => r.failed === 0),
      companies: results.map((r) => ({ filed: r.filed, failed: r.failed, stopped: r.stopped })),
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

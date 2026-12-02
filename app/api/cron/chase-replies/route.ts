import { NextResponse, type NextRequest } from "next/server";
import { isCronCall } from "@/lib/cron/auth";
import { runChaseReplies } from "@/lib/chase/replies";

// Vercel Cron calls this every ten minutes, a few minutes after the support
// mailbox sync. It looks at new mail from league contacts whose job has a
// chase email out: attached rosters are filed on the job, and a promised date
// becomes a suggestion for the office. It sends nothing and snoozes nothing.
// The answer carries counts only, never mail.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!isCronCall(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const results = await runChaseReplies();
    return NextResponse.json({
      ok: results.every((r) => r.errors.length === 0),
      companies: results.map((r) => ({ found: r.found, filed: r.filed, read: r.read, suggested: r.suggested, errors: r.errors.length })),
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

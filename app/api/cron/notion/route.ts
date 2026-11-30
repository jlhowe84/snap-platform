import { NextResponse, type NextRequest } from "next/server";
import { isCronCall } from "@/lib/cron/auth";
import { recordIntegrationRuns } from "@/lib/integrations/status";
import { runNotionSync } from "@/lib/notion/sync";

// Vercel Cron calls this a few times a day. It brings new rows of the Notion
// Jobs database into Jobs and Photo days for companies whose
// notion.sync_enabled setting is true. It only reads Notion. The answer
// carries counts only.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!isCronCall(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const results = await runNotionSync();
    await recordIntegrationRuns("notion_sync", results);
    return NextResponse.json({
      ok: results.every((r) => !r.error),
      companies: results.map((r) => ({ read: r.read, jobs: r.addedJobs, days: r.addedDays, changes: r.changes, removed: r.removed, failed: !!r.error })),
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { helperFrom } from "@/lib/helper/auth";
import { COMP_IMAGE_MAX_BYTES, isCompositeName, isJpeg } from "@/lib/production/comp-board";
import { markTeamDoneForFile, storeCompImage } from "@/lib/production/comp-images";

// The iMac helper sends a web-size copy of one finished team composite from a
// job's TEAMS/JPEG folder, for the Teams board. The body is the JPEG itself;
// the job, the file's name and when it was saved ride in the address. Only a
// connected helper may call this, only for a job of its own company, and only
// with a real JPEG under the size limit.
export const dynamic = "force-dynamic";

const Query = z.object({ job: z.uuid(), name: z.string().refine(isCompositeName), saved_at: z.iso.datetime({ offset: true }) });

export async function POST(request: NextRequest) {
  const device = await helperFrom(request);
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = Query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  if (Number(request.headers.get("content-length") ?? 0) > COMP_IMAGE_MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > COMP_IMAGE_MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  if (!isJpeg(bytes)) return NextResponse.json({ error: "not a JPEG" }, { status: 415 });

  const admin = createAdminClient();
  const { data: job } = await admin.from("jobs").select("id").eq("company_id", device.company_id).eq("id", q.data.job).maybeSingle();
  if (!job) return NextResponse.json({ error: "unknown job" }, { status: 404 });

  const stored = await storeCompImage(admin, device, { jobId: job.id, name: q.data.name, savedAt: q.data.saved_at, bytes });
  if ("error" in stored) return NextResponse.json(stored, { status: 500 });
  const done = stored.first ? await markTeamDoneForFile(admin, job.id, q.data.name) : false;
  if (done) {
    revalidatePath("/production");
    revalidatePath(`/production/${job.id}`);
    revalidatePath(`/production/${job.id}/teams`);
  }
  return NextResponse.json({ stored: true, done });
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DESK_ROLES, getViewer, hasAnyRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { COMP_IMAGE_BUCKET } from "@/lib/production/comp-board";

// One composite picture for the Teams board. The row is read as the signed-in
// person, so the database decides whether they may see it (same company, desk
// role); only then does the server fetch the file from the private bucket.
// The picture is never public and never cached by anything shared.
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: RouteContext<"/production/[id]/teams/image/[imageId]">) {
  const { id, imageId } = await params;
  const viewer = await getViewer();
  if (!viewer?.companyId || !hasAnyRole(viewer, DESK_ROLES)) return new NextResponse(null, { status: 404 });
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(imageId).success) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  const { data: row } = await supabase.from("job_comp_images").select("path").eq("id", imageId).eq("job_id", id).maybeSingle();
  if (!row) return new NextResponse(null, { status: 404 });
  const { data: file } = await createAdminClient().storage.from(COMP_IMAGE_BUCKET).download(row.path);
  if (!file) return new NextResponse(null, { status: 404 });
  return new NextResponse(file, {
    headers: {
      "Content-Type": "image/jpeg",
      // The address carries the save time, so a re-saved composite is a new address.
      "Cache-Control": "private, max-age=3600",
      "X-Robots-Tag": "noindex",
      "Content-Disposition": "inline",
    },
  });
}

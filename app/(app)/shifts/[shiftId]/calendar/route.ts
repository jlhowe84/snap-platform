import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { liveSiteUrl } from "@/lib/site-url";
import { shiftIcs, type CalendarShift } from "@/lib/staffing/ics";

// One of my own coming shifts as a calendar file, for "Add to calendar" on
// My shifts. The shift is read through crew_shift_board(), which only returns
// the signed-in crew member's shifts, so nobody can fetch someone else's.
export async function GET(request: NextRequest, ctx: RouteContext<"/shifts/[shiftId]/calendar">) {
  const viewer = await getViewer();
  if (!viewer?.companyId) return new NextResponse("Sign in first", { status: 401 });
  const { shiftId } = await ctx.params;
  if (!z.uuid().safeParse(shiftId).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("crew_shift_board");
  if (error) return new NextResponse("Could not load your shifts", { status: 500 });
  const rows = (data ?? []) as (CalendarShift & { kind: string; photo_day_id: string })[];
  const shift = rows.find((r) => r.shift_id === shiftId && r.kind === "mine");
  if (!shift) return new NextResponse("Not found", { status: 404 });
  const site = liveSiteUrl(request.headers);
  const body = shiftIcs(shift, {
    timeZone: viewer.timeZone,
    company: viewer.companyName,
    dayUrl: `${site}/field/${shift.photo_day_id}`,
    host: new URL(site).host,
  });
  return new NextResponse(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="shift-${shift.date}.ics"`,
      "cache-control": "no-store",
    },
  });
}

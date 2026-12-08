import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { proofPicture } from "@/lib/production/proof-send";

// One watermarked picture of a proof, for whoever holds the proof's link, and
// only while the link has not ended or been closed. Never the board's picture.
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, ctx: RouteContext<"/proof/[token]/image/[itemId]">) {
  const { token, itemId } = await ctx.params;
  if (!z.uuid().safeParse(itemId).success) return new NextResponse(null, { status: 404 });
  const file = await proofPicture(token, itemId);
  if (!file) return new NextResponse(null, { status: 404 });
  return new NextResponse(file, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, noimageindex",
      "Content-Disposition": "inline",
      "Referrer-Policy": "no-referrer",
    },
  });
}

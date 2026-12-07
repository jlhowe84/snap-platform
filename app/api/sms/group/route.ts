import { NextResponse, type NextRequest } from "next/server";
import { receiveGroupMessage } from "@/lib/sms/groups";
import { signedCarrierPost } from "@/lib/sms/webhook";

// Twilio posts each new message in a crew group text here (the platform asks
// it to when it opens the group). Only a signed request is read. A message
// from someone's phone is kept for the office to read on the photo day's
// staffing page; a STOP-type reply also records that person's "no" to texts.
// Nothing is sent from here.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const signed = await signedCarrierPost(request);
  if ("refuse" in signed) return signed.refuse;
  const result = await receiveGroupMessage(signed.params).catch(() => "ignored" as const);
  return NextResponse.json({ result });
}

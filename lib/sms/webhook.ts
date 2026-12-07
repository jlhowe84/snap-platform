import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { twilioKeys, validTwilioSignature } from "./twilio";

// What every carrier webhook does first: only a request signed with the
// account's auth token, for this account, is read.

function publicUrl(request: NextRequest) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}${url.pathname}${url.search}`;
}

/** The posted fields of a signed carrier request, or the response that refuses it. */
export async function signedCarrierPost(request: NextRequest): Promise<{ params: Record<string, string> } | { refuse: NextResponse }> {
  const keys = twilioKeys();
  if (!keys) return { refuse: NextResponse.json({ error: "texts are not set up" }, { status: 404 }) };
  const form = await request.formData().catch(() => null);
  if (!form) return { refuse: NextResponse.json({ error: "bad request" }, { status: 400 }) };
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;
  if (!validTwilioSignature(keys.authToken, publicUrl(request), params, request.headers.get("x-twilio-signature"))) {
    return { refuse: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  }
  if (params.AccountSid !== keys.accountSid) return { refuse: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  return { params };
}

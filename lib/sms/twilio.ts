import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// The carrier. Keys live in Vercel environment variables, never in code:
// TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_MESSAGING_SERVICE_SID (the
// Messaging Service registered for the company's text campaign).

export type TwilioKeys = { accountSid: string; authToken: string; serviceSid: string };

export function twilioKeys(): TwilioKeys | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";
  const serviceSid = process.env.TWILIO_MESSAGING_SERVICE_SID ?? "";
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid) || authToken.length < 16 || !/^MG[0-9a-f]{32}$/i.test(serviceSid)) return null;
  return { accountSid, authToken, serviceSid };
}

export type TwilioResult = { ok: true; sid: string } | { ok: false; error: string };

export async function sendTwilio(keys: TwilioKeys, to: string, body: string): Promise<TwilioResult> {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${keys.accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keys.accountSid}:${keys.authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, MessagingServiceSid: keys.serviceSid, Body: body }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res) return { ok: false, error: "could not reach the carrier" };
  const json = (await res.json().catch(() => null)) as { sid?: unknown; message?: unknown; code?: unknown } | null;
  if (!res.ok || typeof json?.sid !== "string") {
    const why = typeof json?.message === "string" ? json.message.slice(0, 200) : `status ${res.status}`;
    return { ok: false, error: `carrier refused: ${why}` };
  }
  return { ok: true, sid: json.sid };
}

/**
 * Twilio signs each webhook: base64 HMAC-SHA1, keyed by the auth token, of the
 * full URL followed by every posted field name and value, sorted by name.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function validTwilioSignature(authToken: string, url: string, params: Record<string, string>, given: string | null): boolean {
  if (!given) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// ---------------------------------------------------------------------------
// Group texts. A group text runs as a Twilio Conversation: the company's
// number joins as the platform's own participant (its "projected address"),
// each phone joins by its number, and every message reaches the whole group.
// US and Canada numbers only, ten in a group counting the company's number.
// ---------------------------------------------------------------------------

/** The name the platform posts under in a group. Never shown on a phone. */
export const GROUP_IDENTITY = "platform";

type Fields = Record<string, string> | [string, string][];
export type CarrierResult<T> = ({ ok: true } & T) | { ok: false; error: string };

async function twilioCall(keys: TwilioKeys, method: "GET" | "POST" | "DELETE", url: string, fields?: Fields) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keys.accountSid}:${keys.authToken}`).toString("base64")}`,
      ...(fields ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: fields ? new URLSearchParams(fields) : undefined,
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res) return { ok: false as const, error: "could not reach the carrier" };
  const json = res.status === 204 ? {} : ((await res.json().catch(() => null)) as Record<string, unknown> | null);
  if (!res.ok || !json) {
    const why = typeof json?.message === "string" ? json.message.slice(0, 200) : `status ${res.status}`;
    return { ok: false as const, error: `carrier refused: ${why}` };
  }
  return { ok: true as const, json };
}

const CONVERSATIONS = "https://conversations.twilio.com/v1/Conversations";

/** The company's own numbers: every number in the registered Messaging Service. */
export async function serviceNumbers(keys: TwilioKeys): Promise<CarrierResult<{ numbers: string[] }>> {
  const res = await twilioCall(keys, "GET", `https://messaging.twilio.com/v1/Services/${keys.serviceSid}/PhoneNumbers?PageSize=50`);
  if (!res.ok) return res;
  const list = Array.isArray(res.json.phone_numbers) ? (res.json.phone_numbers as { phone_number?: unknown }[]) : [];
  const numbers = list.map((n) => n.phone_number).filter((n): n is string => typeof n === "string" && /^\+1[2-9]\d{9}$/.test(n));
  return { ok: true, numbers: numbers.sort() };
}

function sidOf(res: Awaited<ReturnType<typeof twilioCall>>): CarrierResult<{ sid: string }> {
  if (!res.ok) return res;
  return typeof res.json.sid === "string" ? { ok: true, sid: res.json.sid } : { ok: false, error: "carrier refused: no id came back" };
}

export async function createConversation(keys: TwilioKeys, name: string) {
  return sidOf(await twilioCall(keys, "POST", CONVERSATIONS, { FriendlyName: name.slice(0, 250), MessagingServiceSid: keys.serviceSid }));
}

/** The platform joins as itself, speaking from one of the company's numbers. */
export async function joinAsCompany(keys: TwilioKeys, conversation: string, companyNumber: string) {
  return sidOf(
    await twilioCall(keys, "POST", `${CONVERSATIONS}/${conversation}/Participants`, {
      Identity: GROUP_IDENTITY,
      "MessagingBinding.ProjectedAddress": companyNumber,
    }),
  );
}

export async function addPhone(keys: TwilioKeys, conversation: string, phone: string) {
  return sidOf(await twilioCall(keys, "POST", `${CONVERSATIONS}/${conversation}/Participants`, { "MessagingBinding.Address": phone }));
}

export async function removeParticipant(keys: TwilioKeys, conversation: string, participant: string) {
  return twilioCall(keys, "DELETE", `${CONVERSATIONS}/${conversation}/Participants/${participant}`);
}

/** Ask the carrier to post each new message in the group to the platform. */
export async function watchConversation(keys: TwilioKeys, conversation: string, url: string) {
  return sidOf(
    await twilioCall(keys, "POST", `${CONVERSATIONS}/${conversation}/Webhooks`, [
      ["Target", "webhook"],
      ["Configuration.Method", "POST"],
      ["Configuration.Filters", "onMessageAdded"],
      ["Configuration.Url", url],
    ]),
  );
}

export async function sayInConversation(keys: TwilioKeys, conversation: string, body: string) {
  return sidOf(await twilioCall(keys, "POST", `${CONVERSATIONS}/${conversation}/Messages`, { Author: GROUP_IDENTITY, Body: body }));
}

/** Closed: nothing more can be said in it, and its people are free to be in a new group. */
export async function closeConversation(keys: TwilioKeys, conversation: string) {
  return sidOf(await twilioCall(keys, "POST", `${CONVERSATIONS}/${conversation}`, { State: "closed" }));
}

export async function deleteConversation(keys: TwilioKeys, conversation: string) {
  return twilioCall(keys, "DELETE", `${CONVERSATIONS}/${conversation}`);
}

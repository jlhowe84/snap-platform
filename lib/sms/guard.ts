// Every outgoing text passes through here, the way mail passes through
// lib/mail/guard.ts. Texts go nowhere unless sms.enabled is true and the
// carrier keys are set. While sms.test_mode is true (the default) every text
// goes to sms.test_recipient instead, marked with who it was for.

import { toUsMobile } from "./phone";
import { toGsm } from "./text";

export type SmsSettings = { enabled: boolean; testMode: boolean; testRecipient: string | null; testGroup: string[] };

/** Reads the settings rows as stored (jsonb values). Missing means off, and test mode on. */
export function smsSettingsFrom(rows: { key: string; value: unknown }[]): SmsSettings {
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const recipient = get("sms.test_recipient");
  return {
    enabled: get("sms.enabled") === true,
    testMode: get("sms.test_mode") !== false,
    testRecipient: typeof recipient === "string" ? toUsMobile(recipient) : null,
    testGroup: testGroupFrom(get("sms.test_group")),
  };
}

/** The test group as stored: US numbers, once each, nine at most. */
export function testGroupFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const numbers = value.map((v) => (typeof v === "string" ? toUsMobile(v) : null)).filter((v): v is string => !!v);
  return [...new Set(numbers)].slice(0, GROUP_MAX);
}

/** A group text holds ten numbers, and the company's own is one of them. */
export const GROUP_MAX = 9;

export type TextPlan =
  | { send: true; to: string; body: string; test: boolean }
  | { send: false; reason: string };

/**
 * What to do with one logged text. `optedInPhone` is the crew member's answer
 * at send time: someone who said no after the text was logged gets nothing.
 */
export function planText(
  text: { to_phone: string; body: string; created_at: string },
  optedInPhone: string | null,
  settings: SmsSettings,
  hasKeys: boolean,
  now: Date,
  firstName?: string | null,
): TextPlan {
  if (!settings.enabled) return { send: false, reason: "texts are off" };
  if (!hasKeys) return { send: false, reason: "the carrier keys are not set" };
  if (optedInPhone !== text.to_phone) return { send: false, reason: "no longer opted in at this number" };
  // A text logged while sending was off is stale by the time it is switched on.
  if (now.getTime() - new Date(text.created_at).getTime() > 6 * 60 * 60 * 1000) {
    return { send: false, reason: "too old to send" };
  }
  if (!settings.testMode) return { send: true, to: text.to_phone, body: text.body, test: false };
  if (!settings.testRecipient) return { send: false, reason: "test mode is on and no test number is set" };
  const who = firstName?.trim() ? firstName.trim() : text.to_phone;
  return { send: true, to: settings.testRecipient, body: toGsm(`TEST for ${who}: ${text.body}`), test: true };
}

export type GroupPlan =
  | { send: true; phones: string[]; test: boolean; firstBody: string }
  | { send: false; reason: string };

/**
 * Who a group text really goes to. Live, it is the crew who said yes, and a
 * group needs two of them. In test mode it is the test group instead, and the
 * first message says who it was for, so no crew phone is ever in a test.
 */
export function planGroup(
  members: { name: string; phone: string }[],
  firstBody: string,
  settings: SmsSettings,
  hasKeys: boolean,
): GroupPlan {
  if (!settings.enabled) return { send: false, reason: "texts are off" };
  if (!hasKeys) return { send: false, reason: "the carrier keys are not set" };
  const phones = [...new Set(members.map((m) => m.phone))];
  if (settings.testMode) {
    if (!settings.testGroup.length) return { send: false, reason: "test mode is on and no test group numbers are set" };
    const who = members.length ? members.map((m) => m.name.trim().split(/\s+/)[0]).join(", ") : "nobody yet";
    return { send: true, phones: settings.testGroup, test: true, firstBody: `TEST for ${who}: ${firstBody}` };
  }
  if (phones.length < 2) return { send: false, reason: "a group text needs at least two crew who said yes to texts" };
  if (phones.length > GROUP_MAX) return { send: false, reason: `a group text holds ${GROUP_MAX} crew at most` };
  return { send: true, phones, test: false, firstBody };
}

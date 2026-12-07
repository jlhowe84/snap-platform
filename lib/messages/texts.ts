// Crew text messages, written from the catalog. A text is three parts: the
// company's name, the wording a company can edit, and how to stop. The first
// and last are fixed because carriers expect them on every message. Pure: no
// network and no database, so the Messages page previews a text exactly as
// the server writes it.

import { gsmLength, segments, toGsm } from "@/lib/sms/text";
import { messageDef, readTemplate, settingKeyOf, templateProblem, type MessageDef, type SavedMessages } from "./catalog";

export const TEXT_ENDING = "Reply STOP to opt out.";
/** Two segments. A longer text is billed as three or more. */
export const TEXT_MAX = 306;
/** The most a company can type for the middle of a text. */
export const TEXT_BODY_MAX = 280;

/** How a text goes out, for the Messages page. A text is never reworded one copy at a time. */
export const TEXT_SENDS: Record<MessageDef["sends"], { pill: string; note: string }> = {
  auto: { pill: "Sends on its own", note: "It goes out as a text without waiting for approval, to crew who said yes to texts." },
  queue: { pill: "With the email", note: "It goes out as a text when the office sends the matching email from the approval queue, to crew who said yes to texts." },
  compose: { pill: "With the email", note: "It goes out as a text with the matching email, to crew who said yes to texts." },
};

const GROUP_SENDS = { pill: "Group text", note: "It goes to the photo day's group text when the office presses the button on the staffing page, to crew who said yes to texts." };

/** How this text goes out. A group text goes when the office presses its button, with no email. */
export function textSends(def: MessageDef) {
  return def.key.startsWith("text.crew.group_") ? GROUP_SENDS : TEXT_SENDS[def.sends];
}

const FIELD = /\{([A-Za-z_]+)\}/g;

export function textOpening(company: string | null | undefined) {
  return `${company?.trim() || "Shifts"}:`;
}

/**
 * One line, with the gaps an empty field leaves closed up: "a, , b" reads
 * "a, b", "a, ." reads "a." and "()" goes.
 */
function tidy(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/,(\s*,)+/g, ",")
    .replace(/\s*,\s*([.!?:;])/g, "$1")
    .replace(/\s+([,.!?;])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The whole text for a middle and its facts, in plain text characters. */
export function fillText(company: string | null | undefined, body: string, words: Record<string, string>): string {
  const middle = tidy(body.replace(FIELD, (all, name: string) => (name in words ? words[name] : all)));
  return toGsm(`${textOpening(company)} ${middle} ${TEXT_ENDING}`);
}

/**
 * Write a crew text: the company's saved wording when there is one. If that
 * wording runs past two texts with these facts, the original is used instead.
 */
export function renderText(key: string, company: string | null | undefined, words: Record<string, string>, saved?: SavedMessages | null): string {
  const def = messageDef(key);
  if (!def || def.channel !== "text") throw new Error(`unknown text: ${key}`);
  const body = readTemplate(def, saved?.[settingKeyOf(def)]).body;
  const text = fillText(company, body, words);
  if (body === def.body || gsmLength(text) <= TEXT_MAX) return text;
  return fillText(company, def.body, words);
}

/** The text with every field at its longest, to check a wording always fits. */
export function longestText(def: MessageDef, company: string | null | undefined, body: string): string {
  const words = Object.fromEntries(def.fields.map((f) => [f.name, "x".repeat(f.max ?? f.sample.length)]));
  return fillText(company, body, words);
}

/** How long a wording may get: two texts, or as long as the original gets if that is more. */
export function textLimit(def: MessageDef, company: string | null | undefined) {
  return Math.max(TEXT_MAX, gsmLength(longestText(def, company, def.body)));
}

/** Why a text's wording cannot be saved, or null. */
export function textProblem(def: MessageDef, company: string | null | undefined, body: string): string | null {
  const basic = templateProblem(def, "", body);
  if (basic) return basic;
  if (body.length > TEXT_BODY_MAX) return `The wording can be up to ${TEXT_BODY_MAX} characters.`;
  const longest = gsmLength(longestText(def, company, body));
  const limit = textLimit(def, company);
  if (longest > limit) return `With long names this text could reach ${longest} characters. Shorten it by ${longest - limit} so it stays within two texts.`;
  return null;
}

/** Characters the wording uses that a text cannot carry (emoji and the like), once each. */
export function droppedCharacters(body: string): string[] {
  return [...new Set([...body].filter((ch) => !/\s/.test(ch) && toGsm(`a${ch}a`) === "aa"))];
}

export function textStats(text: string) {
  return { length: gsmLength(text), texts: segments(text) };
}

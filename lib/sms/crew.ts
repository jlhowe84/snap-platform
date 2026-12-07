// The wording crew agree to when they opt in to texts, and the facts that go
// into each text. The wording of a text is in the message catalog
// (lib/messages/catalog.ts, written by lib/messages/texts.ts), where a company
// can edit it; every text still starts with the company's name, ends with how
// to stop, and stays in the GSM character set (lib/sms/text).

import { formatDate, formatTime } from "@/lib/dates";
import { POSITION_LABEL } from "@/lib/staffing/plan";
import type { SavedMessages } from "@/lib/messages/catalog";
import { renderText } from "@/lib/messages/texts";

/** Bump when the opt-in wording changes, so each answer records what was shown. */
export const CONSENT_VERSION = "crew-v2";

export function consentWording(company: string | null): string {
  const name = company?.trim() || "the company";
  return (
    `Text me about my ${name} shifts: when I am added to or taken off a shift, when a new shift opens to me, ` +
    `and a reminder the day before I work. I may also be put in a group text with the crew of a day I work, ` +
    `where everyone in the group sees each other's mobile number and replies. ` +
    `Message frequency varies. Message and data rates may apply. ` +
    `Reply STOP to stop at any time or HELP for help. Saying yes is not a condition of working with ${name}.`
  );
}

export type CrewTextFacts = {
  kind: "added" | "removed";
  company: string | null;
  jobName: string;
  date: string;
  position: string;
  startTime: string | null;
  endTime: string | null;
  link: string;
};

const MAX_JOB = 40;

const roleOf = (position: string) => (POSITION_LABEL[position] ?? position).toLowerCase();

/** One text, at most two segments, for a crew member put on or taken off a shift. */
export function crewShiftText(f: CrewTextFacts, saved?: SavedMessages | null): string {
  const role = roleOf(f.position);
  const date = formatDate(f.date, { weekday: true }) ?? f.date;
  const times = [formatTime(f.startTime), formatTime(f.endTime)].filter(Boolean).join(" to ");
  return renderText(
    `text.crew.${f.kind}`,
    f.company,
    { role, Role: capital(role), date, shift: times ? `${date}, ${times}` : date, job: shorten(f.jobName), link: f.link },
    saved,
  );
}

function capital(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export type DayBeforeFacts = {
  company: string | null;
  jobName: string;
  position: string;
  startTime: string | null;
  endTime: string | null;
  place: string | null;
  link: string;
};

/** The reminder the morning before a shift, with a link to the day's page. */
export function crewDayBeforeText(f: DayBeforeFacts, saved?: SavedMessages | null): string {
  const role = roleOf(f.position);
  const times = [formatTime(f.startTime), formatTime(f.endTime)].filter(Boolean).join(" to ");
  const place = f.place && f.place.length > 60 ? `${f.place.slice(0, 57).trimEnd()}...` : f.place;
  return renderText("text.crew.day_before", f.company, { role, Role: capital(role), job: shorten(f.jobName), times, place: place ?? "", link: f.link }, saved);
}

export type OfferFacts = {
  company: string | null;
  jobName: string;
  date: string;
  positions: string[];
  link: string;
};

/** A shift on a day has opened to this crew member; first to take it gets it. */
export function crewOfferText(f: OfferFacts, saved?: SavedMessages | null): string {
  const roles = [...new Set(f.positions)].map(roleOf);
  const date = formatDate(f.date, { weekday: true }) ?? f.date;
  return renderText(
    "text.crew.offer",
    f.company,
    { shift_is: roles.length === 1 ? `A ${roles[0]} shift is` : "Shifts are", date, job: shorten(f.jobName), link: f.link },
    saved,
  );
}

function shorten(job: string) {
  return job.length > MAX_JOB ? `${job.slice(0, MAX_JOB - 3).trimEnd()}...` : job;
}

export type OpenShift = { position: string; open_level: number | null };
export type OfferCrew = { id: string; positions: string[]; level: number | null };

/** The open positions a crew member could take, given the Levels the shifts are open to. */
export function offersFor(crew: OfferCrew, open: OpenShift[]): string[] {
  return open
    .filter((s) => crew.positions.includes(s.position))
    .filter((s) => s.open_level == null || (crew.level != null && crew.level <= s.open_level))
    .map((s) => s.position);
}


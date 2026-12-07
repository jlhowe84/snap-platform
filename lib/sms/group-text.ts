// Group texts for a photo day: the wording of the two messages the platform
// writes itself, and the small rules the page and the server share. Pure: no
// network and no database.

import { formatDate, formatTime } from "@/lib/dates";
import type { SavedMessages } from "@/lib/messages/catalog";
import { renderText } from "@/lib/messages/texts";

export type GroupDayFacts = {
  company: string | null;
  jobName: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  place: string | null;
  link: string;
};

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text);

/** The first message of a group: which day this is and the link to its page. */
export function groupStartText(f: GroupDayFacts, saved?: SavedMessages | null): string {
  return renderText(
    "text.crew.group_start",
    f.company,
    {
      job: cut(f.jobName, 40),
      date: formatDate(f.date, { weekday: true }) ?? f.date,
      times: [formatTime(f.startTime), formatTime(f.endTime)].filter(Boolean).join(" to "),
      place: f.place ? cut(f.place, 60) : "",
      link: f.link,
    },
    saved,
  );
}

/** The last message of a group that is being replaced because the crew changed. */
export function groupMovedText(f: Pick<GroupDayFacts, "company" | "jobName" | "date">, saved?: SavedMessages | null): string {
  return renderText("text.crew.group_moved", f.company, { job: cut(f.jobName, 40), date: formatDate(f.date, { weekday: true }) ?? f.date }, saved);
}

/** What the office typed, as the group sees it: every message comes from the company's number, so it says who wrote it. */
export function officeLine(authorName: string | null | undefined, body: string): string {
  const first = authorName?.trim().split(/\s+/)[0];
  return first ? `${first}: ${body}` : body;
}

/** One name for a set of phones, whatever order they come in. */
export function phonesKey(phones: string[]): string {
  return [...new Set(phones)].sort().join(",");
}

/** True when the crew who can be in the group are no longer the people in it. */
export function crewChanged(eligibleCrewIds: string[], memberCrewIds: (string | null)[]): boolean {
  const now = new Set(eligibleCrewIds);
  const then = new Set(memberCrewIds.filter((id): id is string => !!id));
  return now.size !== then.size || [...now].some((id) => !then.has(id));
}

export type LeftOutReason = "no_answer" | "said_no" | "old_wording";

/** Why someone on the day is not in its group text, in the office's words. */
export const LEFT_OUT: Record<LeftOutReason, string> = {
  no_answer: "has not answered about texts on their shifts page",
  said_no: "said no to texts",
  old_wording: "said yes before group texts were added, and needs to say yes again on their shifts page",
};

/** The first number in the pool that is not already holding an open group of exactly these phones. */
export function freeNumber(pool: string[], phones: string[], open: { sender_phone: string | null; sent_to: string[] }[]): string | null {
  const key = phonesKey(phones);
  const taken = new Set(open.filter((g) => g.sender_phone && phonesKey(g.sent_to) === key).map((g) => g.sender_phone));
  return pool.find((n) => !taken.has(n)) ?? null;
}

/** A reply as it is kept: the words, or a note that it was a picture. */
export function replyBody(body: string | null | undefined, hasMedia: boolean): string {
  const text = (body ?? "").trim().slice(0, 1600);
  return text || (hasMedia ? "(sent a picture)" : "(empty message)");
}

// Staffing rules with no database, so they can be tested on their own.

export const SHIFT_POSITIONS = ["photographer", "poser", "coordinator", "photo_attendant"] as const;
export type ShiftPosition = (typeof SHIFT_POSITIONS)[number];

export const POSITION_LABEL: Record<string, string> = {
  photographer: "Photographer",
  poser: "Poser",
  coordinator: "Coordinator",
  photo_attendant: "Photo attendant",
  office: "Office",
};

export const SHIFT_STATUSES = ["draft", "open", "filled", "cancelled"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const SHIFT_STATUS_LABEL: Record<ShiftStatus, string> = {
  draft: "Not published",
  open: "Open",
  filled: "Filled",
  cancelled: "Cancelled",
};

export function isPosition(v: unknown): v is ShiftPosition {
  return typeof v === "string" && (SHIFT_POSITIONS as readonly string[]).includes(v);
}

export type PlannedShift = { position: ShiftPosition; station: number | null };

/**
 * The shifts a photo day needs. Photographers, posers and attendants are per
 * station (numbered 1 to n); coordinators cover the whole day.
 */
export function planShifts(counts: Record<ShiftPosition, number>, stations: number): PlannedShift[] {
  const out: PlannedShift[] = [];
  for (const position of SHIFT_POSITIONS) {
    const n = Math.max(0, Math.min(40, Math.floor(counts[position] ?? 0)));
    for (let i = 0; i < n; i++) {
      const perStation = position !== "coordinator" && n === stations;
      out.push({ position, station: perStation ? i + 1 : null });
    }
  }
  return out;
}

/** The starting counts for a day with this many stations. */
export function defaultCounts(stations: number): Record<ShiftPosition, number> {
  return { photographer: stations, poser: stations, coordinator: 1, photo_attendant: 0 };
}

/** The Level the next wave opens to; null means everyone. Level 1 is asked first. */
export function nextWave(openLevel: number | null): number | null {
  if (openLevel == null) return null;
  return openLevel >= 5 ? null : openLevel + 1;
}

export function waveLabel(status: ShiftStatus, openLevel: number | null): string {
  if (status !== "open") return SHIFT_STATUS_LABEL[status];
  if (openLevel == null) return "Open to everyone";
  return openLevel === 1 ? "Open to Level 1" : `Open to Levels 1 to ${openLevel}`;
}

export type CrewChoice = {
  id: string;
  full_name: string;
  positions: string[];
  level: number | null;
  active: boolean;
};

/**
 * Who the office can put on a shift: active crew who work that position, Level
 * 1 first, with a note when they already hold a shift on that photo day.
 */
export function crewForShift(
  crew: CrewChoice[],
  position: string,
  busyOnDay: Set<string>,
): (CrewChoice & { busy: boolean })[] {
  return crew
    .filter((c) => c.active && c.positions.includes(position))
    .map((c) => ({ ...c, busy: busyOnDay.has(c.id) }))
    .sort((a, b) => Number(a.busy) - Number(b.busy) || (a.level ?? 9) - (b.level ?? 9) || a.full_name.localeCompare(b.full_name));
}

export type ShiftCount = { status: ShiftStatus };

export function staffingSummary(shifts: ShiftCount[]) {
  const live = shifts.filter((s) => s.status !== "cancelled");
  const filled = live.filter((s) => s.status === "filled").length;
  const drafts = live.filter((s) => s.status === "draft").length;
  return { total: live.length, filled, open: live.length - filled - drafts, drafts };
}

export type ShiftTime = { date: string; start_time: string | null; end_time: string | null };

/**
 * The shift a crew member already holds that an open one would clash with:
 * same date and the times overlap. A shift missing a start or end time counts
 * as the whole day, the same rule respond_to_shift() enforces in the database.
 */
export function clashingShift<T extends ShiftTime>(offer: ShiftTime, held: T[]): T | null {
  return (
    held.find(
      (h) =>
        h.date === offer.date &&
        (!h.start_time || !h.end_time || !offer.start_time || !offer.end_time || (h.start_time < offer.end_time && offer.start_time < h.end_time)),
    ) ?? null
  );
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** True when two times of day are the same; "17:45" and "17:45:00" are. */
export function sameTime(a: string | null | undefined, b: string | null | undefined): boolean {
  return hhmm(a) === hhmm(b);
}

export type ShiftHours = { status: string; start_time: string | null; end_time: string | null };

/**
 * A shift whose own times no longer match the photo day's, as happens when the
 * day's times change after its shifts were made. A shift with no times of its
 * own follows the day, a cancelled shift is left alone, and a day with no
 * times has nothing to match.
 */
export function offDayTimes(shift: ShiftHours, day: { start_time: string | null; end_time: string | null }): boolean {
  if (shift.status === "cancelled" || !day.start_time || !day.end_time) return false;
  if (!shift.start_time && !shift.end_time) return false;
  return !sameTime(shift.start_time, day.start_time) || !sameTime(shift.end_time, day.end_time);
}

/** What a crew member's answer means, in words for their phone. */
export function responseMessage(result: string): { ok: boolean; message: string } {
  switch (result) {
    case "accepted":
      return { ok: true, message: "It's yours. It is on your schedule below." };
    case "declined":
      return { ok: true, message: "Got it. That shift is off your list." };
    case "already_yours":
      return { ok: true, message: "That shift is already yours." };
    case "conflict":
      return { ok: false, message: "You already have a shift at that time that day, so this one stays open for someone else." };
    default:
      return { ok: false, message: "Someone else took that shift, or it is no longer open." };
  }
}

/**
 * Open shifts gathered by photo day, in the order they came: My shifts shows
 * one card per day with a button for each position, not a card per position.
 */
export function offersByDay<T extends { photo_day_id: string }>(offers: T[]): T[][] {
  const days = new Map<string, T[]>();
  for (const o of offers) {
    const day = days.get(o.photo_day_id);
    if (day) day.push(o);
    else days.set(o.photo_day_id, [o]);
  }
  return [...days.values()];
}

export type DayStep = { id: string; date: string; start_time: string | null };

/** Photo days in the order the office works them: date, then start time (days with no time last), then id so ties never flip. */
export function sortDays<T extends DayStep>(days: T[]): T[] {
  return [...days].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.start_time == null ? (b.start_time == null ? 0 : 1) : b.start_time == null ? -1 : a.start_time.localeCompare(b.start_time)) ||
      a.id.localeCompare(b.id),
  );
}

/** The photo day just before and just after this one among `days`. The day itself need not be in the list (a cancelled day still steps to its neighbours). */
export function dayNeighbours<T extends DayStep>(day: DayStep, days: T[]): { prev: T | null; next: T | null } {
  const self = { id: day.id, date: day.date, start_time: day.start_time };
  const sorted = sortDays<DayStep>([...days.filter((d) => d.id !== day.id), self]);
  const at = sorted.findIndex((d) => d.id === day.id);
  return { prev: (sorted[at - 1] as T | undefined) ?? null, next: (sorted[at + 1] as T | undefined) ?? null };
}

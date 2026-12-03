// Photo-day dates are plain calendar dates ("YYYY-MM-DD") with no time zone.
// Format them in UTC so a date never shifts by a day on the server or in a
// browser west of Greenwich.

export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatDate(iso: string | null | undefined, opts: { weekday?: boolean } = {}) {
  if (!iso) return "No date";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: opts.weekday ? "short" : undefined,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

export function formatRange(first: string | null, last: string | null) {
  if (!first) return "No date yet";
  if (!last || last === first) return formatDate(first, { weekday: true });
  return `${formatDate(first)} to ${formatDate(last)}`;
}

/** "13:30:00" to "1:30 PM". */
export function formatTime(t: string | null | undefined) {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const hour = ((h + 11) % 12) + 1;
  return `${hour}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export function daysBetween(fromIso: string, toIso: string) {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * The instant a calendar date starts in a time zone: midnight there, as a
 * Date. Used to ask the database for "since yesterday" in company time.
 */
export function startOfDayIn(timeZone: string, isoDate: string): Date {
  const guess = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  // How far the zone's wall clock is from UTC at about that moment.
  const offsetAt = (at: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(at);
    const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second")) - at.getTime();
  };
  const first = new Date(guess.getTime() - offsetAt(guess));
  // Asked again at the answer, so a day the clocks change still lands on midnight.
  return new Date(guess.getTime() - offsetAt(first));
}

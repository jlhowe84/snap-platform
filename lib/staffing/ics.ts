// One shift as a calendar file (.ics), so a crew member can put it on their
// own phone calendar. Apple, Google and Outlook calendars all open this file.

import { POSITION_LABEL } from "./plan";

export type CalendarShift = {
  shift_id: string;
  position: string;
  station: number | null;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  date: string;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  job_name: string;
};

/** Escape a text value: backslash, semicolon, comma and line breaks. */
function text(v: string) {
  return v.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 bytes are folded, with a space starting each continuation. */
function fold(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * The instant a wall-clock time on a calendar date happens in a time zone.
 * Sent as UTC so no calendar app has to know the zone's rules.
 */
export function instantIn(timeZone: string, isoDate: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = isoDate.slice(0, 10).split("-").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, m);
  const offsetAt = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at));
    const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second")) - at;
  };
  const first = wall - offsetAt(wall);
  // Asked again at the answer, so a day the clocks change still lands right.
  return new Date(wall - offsetAt(first));
}

function nextDay(isoDate: string) {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The calendar file for one shift. With both times it is a timed event; a
 * shift missing a start or end time becomes an all-day event on its date.
 * The id stays the same for a shift, so adding it twice does not make two.
 */
export function shiftIcs(s: CalendarShift, opts: { timeZone: string; company: string | null; dayUrl: string; host: string; now?: Date }): string {
  const role = POSITION_LABEL[s.position] ?? s.position;
  const where = [s.location_name, s.address, s.city, s.state].filter(Boolean).join(", ");
  const details = [
    `${role}${s.station != null ? `, station ${s.station}` : ""}`,
    s.notes,
    `Crew, kits, schedule and contact: ${opts.dayUrl}`,
  ].filter(Boolean) as string[];
  const day = s.date.slice(0, 10).replace(/-/g, "");
  const when =
    s.start_time && s.end_time && s.end_time > s.start_time
      ? [`DTSTART:${stamp(instantIn(opts.timeZone, s.date, s.start_time))}`, `DTEND:${stamp(instantIn(opts.timeZone, s.date, s.end_time))}`]
      : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay(s.date).replace(/-/g, "")}`];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${text(opts.company ?? "Photo day")}//Crew shifts//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:shift-${s.shift_id}@${opts.host}`,
    `DTSTAMP:${stamp(opts.now ?? new Date())}`,
    ...when,
    `SUMMARY:${text(`${s.job_name} (${role})`)}`,
    where && `LOCATION:${text(where)}`,
    `DESCRIPTION:${text(details.join("\n"))}`,
    `URL:${opts.dayUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean) as string[];
  return lines.map(fold).join("\r\n") + "\r\n";
}

// The Photo Days list: which days to show, how they group into weeks, and
// what each day's crew line says. No database here, so it can be tested alone.

import { POSITION_LABEL, SHIFT_POSITIONS } from "@/lib/staffing/plan";

export const VIEWS = ["upcoming", "past", "all"] as const;
export type View = (typeof VIEWS)[number];

export type ListFilters = {
  view: View;
  /** "YYYY-MM"; when set it replaces the view. */
  month: string | null;
  crew: string | null;
  q: string;
  needsStaff: boolean;
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

export function parseFilters(params: Params): ListFilters {
  const view = one(params.view);
  const month = one(params.month);
  const crew = one(params.crew);
  return {
    view: (VIEWS as readonly string[]).includes(view) ? (view as View) : "upcoming",
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null,
    crew: /^[0-9a-f-]{36}$/i.test(crew) ? crew : null,
    q: one(params.q).slice(0, 80),
    needsStaff: one(params.needs) === "1",
  };
}

/** The address of the list with these filters, leaving out anything at its default. */
export function listHref(f: Partial<ListFilters>): string {
  const p = new URLSearchParams();
  if (f.month) p.set("month", f.month);
  else if (f.view && f.view !== "upcoming") p.set("view", f.view);
  if (f.crew) p.set("crew", f.crew);
  if (f.q) p.set("q", f.q);
  if (f.needsStaff) p.set("needs", "1");
  const s = p.toString();
  return s ? `/photo-days?${s}` : "/photo-days";
}

/** First and last calendar date to load; null means no limit on that side. */
export function dateWindow(f: Pick<ListFilters, "view" | "month">, today: string): { from: string | null; to: string | null } {
  if (f.month) {
    const [y, m] = f.month.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${f.month}-01`, to: `${f.month}-${String(last).padStart(2, "0")}` };
  }
  if (f.view === "upcoming") return { from: today, to: null };
  if (f.view === "past") return { from: null, to: addDays(today, -1) };
  return { from: null, to: null };
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The Monday of the week a date falls in, so a Saturday and Sunday stay together. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}

export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** Every month that has a photo day, newest first. */
export function monthsWithDays(dates: string[]): string[] {
  return [...new Set(dates.map((d) => d.slice(0, 7)))].sort().reverse();
}

export type ShiftRow = {
  position: string;
  status: string;
  station: number | null;
  crew_members: { id: string; full_name: string } | null;
};

export type CrewLine = {
  /** People on the day, grouped by position in the usual order. */
  groups: { position: string; label: string; people: { id: string; name: string; published: boolean }[] }[];
  total: number;
  assigned: number;
  /** Shifts with nobody on them yet. */
  open: number;
  /** Shifts the crew cannot see yet. */
  unpublished: number;
};

const ORDER: readonly string[] = [...SHIFT_POSITIONS, "office"];

function plural(label: string, n: number) {
  return n === 1 ? label : `${label}s`;
}

export function crewLine(shifts: ShiftRow[]): CrewLine {
  const live = shifts.filter((s) => s.status !== "cancelled");
  const byPosition = new Map<string, { id: string; name: string; published: boolean; station: number | null }[]>();
  for (const s of live) {
    if (!s.crew_members) continue;
    const list = byPosition.get(s.position) ?? [];
    list.push({ id: s.crew_members.id, name: s.crew_members.full_name, published: s.status !== "draft", station: s.station });
    byPosition.set(s.position, list);
  }
  const positions = [...byPosition.keys()].sort((a, b) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const groups = positions.map((position) => {
    const people = byPosition
      .get(position)!
      .sort((a, b) => (a.station ?? 99) - (b.station ?? 99) || a.name.localeCompare(b.name))
      .map(({ id, name, published }) => ({ id, name, published }));
    return { position, label: plural(POSITION_LABEL[position] ?? position, people.length), people };
  });
  const assigned = live.filter((s) => s.crew_members).length;
  return {
    groups,
    total: live.length,
    assigned,
    open: live.length - assigned,
    unpublished: live.filter((s) => s.status === "draft").length,
  };
}

export type StaffState = { tone: "ok" | "warn" | "info" | "muted"; label: string };

/** The one-glance staffing state of a day. Past days are never called short. */
export function staffState(line: CrewLine, past: boolean): StaffState {
  if (!line.total) return { tone: "muted", label: past ? "No crew recorded" : "No shifts yet" };
  if (line.open) return past ? { tone: "muted", label: `${line.open} unfilled` } : { tone: "warn", label: `${line.open} open` };
  if (line.unpublished && !past) return { tone: "info", label: "Not published" };
  return { tone: "ok", label: past ? `${line.assigned} crew` : "Fully staffed" };
}

/** A coming day that still needs the office: no shifts, an empty one, or unpublished ones. */
export function needsStaff(line: CrewLine): boolean {
  return !line.total || line.open > 0 || line.unpublished > 0;
}

export type DayFacts = {
  jobName: string;
  label: string | null;
  location_name: string | null;
  address: string | null;
  city: string | null;
  shifts: ShiftRow[];
};

/** Free-text search over the job, the place and the crew names. */
export function matchesSearch(day: DayFacts, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [day.jobName, day.label, day.location_name, day.address, day.city, ...day.shifts.map((s) => s.crew_members?.full_name)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((word) => hay.includes(word));
}

export function hasCrew(shifts: ShiftRow[], crewId: string): boolean {
  return shifts.some((s) => s.status !== "cancelled" && s.crew_members?.id === crewId);
}

export function groupByWeek<T extends { date: string }>(days: T[]): { week: string; days: T[] }[] {
  const out: { week: string; days: T[] }[] = [];
  for (const d of days) {
    const week = weekStart(d.date);
    const last = out[out.length - 1];
    if (last?.week === week) last.days.push(d);
    else out.push({ week, days: [d] });
  }
  return out;
}

/** A Google Maps search link for a place, or null when there is nothing to search for. */
export function mapsHref(parts: (string | null | undefined)[]): string | null {
  const text = parts.filter(Boolean).join(", ");
  return text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : null;
}

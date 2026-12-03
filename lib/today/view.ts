// Pure helpers for the Today page: which sections lead for which role, how
// coming photo days are grouped, and how a wait is worded. Kept free of the
// database so they can be tested.

import { daysBetween } from "@/lib/dates";
import { hoursBetween, waitLabel } from "@/lib/owner/view";

/** Who the page is laid out for. A person with several roles gets the widest. */
export type Focus = "owner" | "office" | "support";

export function focusFor(roles: readonly string[]): Focus {
  if (roles.includes("owner") || roles.includes("admin")) return "owner";
  if (roles.includes("office")) return "office";
  return "support";
}

export type Section = "today" | "needs" | "tiles" | "notes" | "tasks" | "replies" | "leagues" | "days";

/**
 * The order of the main sections. Everyone gets the same sections their role
 * may see; what changes is what comes first. A section a role cannot see
 * (the owner's needs, for one) simply shows nothing.
 */
const ORDER: Record<Focus, Section[]> = {
  // The owner: today, then the few things that need the owner, then the rest.
  owner: ["today", "needs", "tiles", "notes", "tasks", "replies", "leagues", "days"],
  // The office: today, what waits, then leagues and the coming days.
  office: ["today", "needs", "tiles", "notes", "replies", "leagues", "days", "tasks"],
  // Support: what waits and what teammates asked first.
  support: ["tiles", "notes", "tasks", "today", "needs", "replies", "leagues", "days"],
};

export function sectionOrder(focus: Focus): Section[] {
  return ORDER[focus];
}

/** "oldest 3 hours": how long the oldest of a waiting pile has waited. */
export function oldestLabel(oldestIso: string | null | undefined, now: Date): string | null {
  if (!oldestIso) return null;
  return `oldest ${waitLabel(hoursBetween(oldestIso, now))}`;
}

/** "tomorrow", "in 5 days": how far off a calendar date is. */
export function daysOutLabel(today: string, date: string): string {
  const n = daysBetween(today, date);
  if (n <= 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

/** The Saturday that ends the week a date falls in (weeks run Sunday to Saturday). */
export function weekEnd(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (6 - d.getUTCDay()));
  return d.toISOString().slice(0, 10);
}

export type DayGroup<T> = { key: "this_week" | "next_week" | "later"; label: string; days: T[] };

/**
 * Coming photo days in three groups: the rest of this week, next week, and
 * later. Empty groups are left out. Days keep the order they came in.
 */
export function groupDays<T extends { date: string }>(days: T[], today: string): DayGroup<T>[] {
  const endThis = weekEnd(today);
  const endNext = weekEnd(shift(endThis, 1));
  const groups: DayGroup<T>[] = [
    { key: "this_week", label: "This week", days: days.filter((d) => d.date <= endThis) },
    { key: "next_week", label: "Next week", days: days.filter((d) => d.date > endThis && d.date <= endNext) },
    { key: "later", label: "Later", days: days.filter((d) => d.date > endNext) },
  ];
  return groups.filter((g) => g.days.length > 0);
}

function shift(date: string, by: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** The day before a calendar date. */
export function dayBefore(date: string): string {
  return shift(date, -1);
}

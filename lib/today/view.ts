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

export type Section = "today" | "needs" | "tiles" | "production" | "notes" | "tasks" | "replies" | "leagues" | "days";

/**
 * The order of the main sections. Everyone gets the same sections their role
 * may see; what changes is what comes first. A section a role cannot see
 * (the owner's needs, for one) simply shows nothing.
 */
const ORDER: Record<Focus, Section[]> = {
  // The owner: today, then the few things that need the owner, then the rest.
  owner: ["today", "needs", "tiles", "notes", "tasks", "production", "replies", "leagues", "days"],
  // The office: today, what waits, then leagues and the coming days.
  office: ["today", "needs", "tiles", "notes", "production", "replies", "leagues", "days", "tasks"],
  // Support: what waits and what teammates asked first.
  support: ["tiles", "notes", "tasks", "today", "needs", "production", "replies", "leagues", "days"],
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

export type Deadline = { key: string; date: string; title: string; detail: string; href: string };

/**
 * Money owed and date holds as one list of dates to keep, soonest first.
 * Late ones lead because their date is already behind today.
 */
export function deadlines(
  owed: { id: string; title: string; due_on: string | null; amount: number | null; direction: string; job_id: string; jobName: string | null }[],
  holds: { id: string; expires_on: string; job_id: string; jobName: string | null }[],
): Deadline[] {
  const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });
  return [
    ...owed
      .filter((o) => !!o.due_on)
      .map((o) => ({
        key: `owed:${o.id}`,
        date: o.due_on!,
        title: o.title,
        detail: [o.jobName, o.amount === null ? "amount not set" : `${money(Number(o.amount))} ${o.direction === "owed_in" ? "owed to SNAP" : "to pay"}`].filter(Boolean).join(" · "),
        href: "/obligations",
      })),
    ...holds.map((h) => ({
      key: `hold:${h.id}`,
      date: h.expires_on,
      title: "Date hold runs out",
      detail: h.jobName ?? "Job",
      href: `/jobs/${h.job_id}`,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

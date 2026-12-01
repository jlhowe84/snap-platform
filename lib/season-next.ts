// Who is next in line for a date that opened up when a hold was released.
// Worked out from the season ranking: there is no waiting list. Pure, so it
// can be tested without a database.

export type ReleasedDate = {
  /** The photo day's date. */
  date: string;
  stations: number;
  releasedAt: string;
  /** The league that gave the date up. It is not offered its own date back. */
  orgId: string | null;
};

export type WaitingLeague = {
  offerId: string;
  orgId: string;
  name: string;
  /** Place on the season board; a smaller number picks first. Unranked go last. */
  rank: number | null;
  /** The date this league would be offered: last season's equivalent weekend. */
  wantedDate: string | null;
};

export type OpenDate = {
  date: string;
  stations: number;
  releasedAt: string;
  /** In order; the first is next in line. */
  next: (WaitingLeague & { sameWeekend: boolean })[];
};

const byRank = (a: WaitingLeague, b: WaitingLeague) =>
  (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name);

/**
 * For each released date that is still ahead and still has room, the leagues
 * without a date in ranking order. A league whose own weekend this is goes
 * to the front, since it is the date it would have been offered anyway.
 */
export function nextInLine(
  released: ReleasedDate[],
  waiting: WaitingLeague[],
  opts: { today: string; hasRoom: (date: string) => boolean; limit?: number },
): OpenDate[] {
  const limit = opts.limit ?? 3;
  const latest = new Map<string, ReleasedDate[]>();
  for (const r of released) {
    if (r.date < opts.today || !opts.hasRoom(r.date)) continue;
    latest.set(r.date, [...(latest.get(r.date) ?? []), r]);
  }
  return [...latest.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => {
      const gaveUp = new Set(rows.map((r) => r.orgId));
      const candidates = waiting.filter((w) => !gaveUp.has(w.orgId));
      const same = candidates.filter((w) => w.wantedDate === date).sort(byRank);
      const rest = candidates.filter((w) => w.wantedDate !== date).sort(byRank);
      return {
        date,
        stations: rows.reduce((sum, r) => sum + r.stations, 0),
        releasedAt: rows.map((r) => r.releasedAt).sort().at(-1)!,
        next: [...same.map((w) => ({ ...w, sameWeekend: true })), ...rest.map((w) => ({ ...w, sameWeekend: false }))].slice(0, limit),
      };
    });
}

import { formatDate, todayIn } from "@/lib/dates";

// The production activity feed: the steps finished lately, newest first and
// grouped by day in the company's time zone. No network and no database here.

export type FeedItem = {
  id: string;
  title: string;
  job_id: string;
  job_name: string;
  completed_at: string;
  /** Null when no person pressed Done (a step the platform ticked from evidence). */
  completed_by: string | null;
};

export type FeedDay = { date: string; label: string; items: FeedItem[] };

export type Feed = {
  days: FeedDay[];
  today: number;
  /** Today's steps by who finished them, most first. A null id is the platform. */
  todayBy: { id: string | null; count: number }[];
};

function shift(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildFeed(items: FeedItem[], timeZone: string, today: string): Feed {
  const sorted = [...items].sort((a, b) => b.completed_at.localeCompare(a.completed_at));
  const days: FeedDay[] = [];
  for (const item of sorted) {
    const date = todayIn(timeZone, new Date(item.completed_at));
    const last = days.at(-1);
    if (last?.date === date) last.items.push(item);
    else days.push({ date, label: date === today ? "Today" : date === shift(today, -1) ? "Yesterday" : formatDate(date, { weekday: true }), items: [item] });
  }
  const todays = days.find((d) => d.date === today)?.items ?? [];
  const counts = new Map<string | null, number>();
  for (const i of todays) counts.set(i.completed_by, (counts.get(i.completed_by) ?? 0) + 1);
  return {
    days,
    today: todays.length,
    todayBy: [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count),
  };
}

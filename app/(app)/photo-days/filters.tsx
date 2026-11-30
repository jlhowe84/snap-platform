"use client";

import { useRef } from "react";

const field =
  "min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none";

/**
 * The filter row. Picking a month, a person or the tick box applies at once;
 * the search box applies on Enter.
 */
export function Filters({
  view,
  month,
  crew,
  q,
  needsStaff,
  months,
  people,
}: {
  view: string;
  month: string | null;
  crew: string | null;
  q: string;
  needsStaff: boolean;
  months: { value: string; label: string }[];
  people: { id: string; name: string }[];
}) {
  const form = useRef<HTMLFormElement>(null);
  const apply = () => form.current?.requestSubmit();
  return (
    <form ref={form} action="/photo-days" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center">
      {!month && view !== "upcoming" && <input type="hidden" name="view" value={view} />}
      <input type="search" name="q" defaultValue={q} placeholder="Search league, place or crew" aria-label="Search league, place or crew" className={field} />
      <select name="crew" defaultValue={crew ?? ""} onChange={apply} aria-label="Crew member" className={field}>
        <option value="">Everyone</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <select name="month" defaultValue={month ?? ""} onChange={apply} aria-label="Month" className={field}>
        <option value="">Any month</option>
        {months.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="needs" value="1" defaultChecked={needsStaff} onChange={apply} className="h-5 w-5 accent-[var(--color-accent)]" />
        Needs staff
      </label>
    </form>
  );
}

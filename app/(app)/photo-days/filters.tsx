"use client";

import { useRef } from "react";

const field =
  "min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none";

// The browser draws a select's arrow hard against the right edge, so the arrow
// is drawn here instead, set in from the edge.
function Pick({ children, ...props }: React.ComponentProps<"select">) {
  return (
    <span className="relative block min-w-0">
      <select {...props} className={`${field} appearance-none pr-10`}>
        {children}
      </select>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  );
}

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
      <Pick name="crew" defaultValue={crew ?? ""} onChange={apply} aria-label="Crew member">
        <option value="">Everyone</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Pick>
      <Pick name="month" defaultValue={month ?? ""} onChange={apply} aria-label="Month">
        <option value="">Any month</option>
        {months.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </Pick>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="needs" value="1" defaultChecked={needsStaff} onChange={apply} className="h-5 w-5 accent-[var(--color-accent)]" />
        Needs staff
      </label>
    </form>
  );
}

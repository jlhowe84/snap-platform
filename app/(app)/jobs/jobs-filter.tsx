"use client";

const field = "min-h-12 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none sm:min-h-0";

/** Season dropdown and search for the Jobs list. Picking a season reloads the list at once. */
export function JobsFilter({ seasons, season, current, q }: { seasons: string[]; season: string; current: string; q: string }) {
  return (
    <form action="/jobs" className="flex flex-wrap gap-2">
      <select
        key={season}
        name="season"
        defaultValue={season}
        aria-label="Season"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={field}
      >
        <option value="all">All seasons</option>
        {seasons.map((s) => (
          <option key={s} value={s}>
            {s}
            {s === current ? " (now)" : ""}
          </option>
        ))}
      </select>
      <input name="q" type="search" defaultValue={q} placeholder="Search jobs or leagues" aria-label="Search jobs or leagues" className={field + " w-56"} />
    </form>
  );
}

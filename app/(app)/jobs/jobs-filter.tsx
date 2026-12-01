"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Empty } from "@/components/ui";
import { matches } from "@/lib/search-words";

const field = "min-h-12 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none sm:min-h-0";

/** Season dropdown for the Jobs list. Picking a season reloads the list at once. */
export function SeasonPicker({ seasons, season, current }: { seasons: string[]; season: string; current: string }) {
  return (
    <form action="/jobs">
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
    </form>
  );
}

export type JobRow = { id: string; words: string; node: ReactNode };

/** The Jobs list with a search box that narrows it as you type. */
export function JobSearch({ rows, season, initial }: { rows: JobRow[]; season: string | null; initial: string }) {
  const [query, setQuery] = useState(initial);
  const shown = useMemo(() => new Set(rows.filter((r) => matches(r.words, query)).map((r) => r.id)), [rows, query]);
  const typed = query.trim();
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 px-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder="Search jobs by name, league or sport"
          aria-label="Search jobs"
          autoComplete="off"
          className={field + " w-full max-w-md"}
        />
        <p className="text-sm text-muted" aria-live="polite">
          {typed ? `${shown.size} of ${rows.length} jobs` : `${rows.length} jobs`}
          {season ? ` in ${season}` : ""}
        </p>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} hidden={!shown.has(r.id)}>
            {r.node}
          </li>
        ))}
      </ul>
      {shown.size === 0 && (
        <Empty>
          {typed ? `No job matches "${typed}"` : "No jobs"}
          {season ? ` in ${season}. ` : ". "}
          {season && (
            <Link href={`/jobs?season=all${typed ? `&q=${encodeURIComponent(typed)}` : ""}`} className="text-accent hover:underline">
              {typed ? "Search all seasons" : "Show all seasons"}
            </Link>
          )}
        </Empty>
      )}
    </>
  );
}

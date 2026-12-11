"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Empty } from "@/components/ui";
import { matches } from "@/lib/search-words";

export type ContactRow = { id: string; words: string; node: ReactNode };

/** The contact book with a search box that narrows it as you type. */
export function ContactSearch({ rows }: { rows: ContactRow[] }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => new Set(rows.filter((r) => matches(r.words, query)).map((r) => r.id)), [rows, query]);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 px-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder="Search by name, email, phone or league"
          aria-label="Search contacts"
          autoComplete="off"
          autoFocus
          className="min-h-12 w-full max-w-md rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none sm:min-h-0"
        />
        <p className="text-sm text-muted" aria-live="polite">
          {query.trim() ? `${shown.size} of ${rows.length} people` : `${rows.length} ${rows.length === 1 ? "person" : "people"}`}
        </p>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} hidden={!shown.has(r.id)} className="hover:bg-surface-2 [&[hidden]]:hidden">
            {r.node}
          </li>
        ))}
      </ul>
      {shown.size === 0 && <Empty>Nobody matches &ldquo;{query.trim()}&rdquo;.</Empty>}
    </>
  );
}

"use client";

import { useMemo, useState } from "react";
import { matches, plain } from "@/lib/search-words";

export type PickPerson = { id: string; name: string; detail: string; group?: string };

/**
 * Finds one person in a long list by typing. Used inside a form: the person
 * picked is sent as `name` (their id). Nothing is listed until something is
 * typed, unless the list is short.
 */
export function ContactPicker({ people, name = "contact_id", placeholder = "Type a name, email or league" }: { people: PickPerson[]; name?: string; placeholder?: string }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<PickPerson | null>(null);
  const rows = useMemo(() => people.map((p) => ({ p, words: plain(`${p.name} ${p.detail} ${p.group ?? ""}`) })), [people]);
  const typed = query.trim().length >= 2;
  const found = useMemo(() => (typed || people.length <= 8 ? rows.filter((r) => matches(r.words, query)).slice(0, 12) : []), [rows, query, typed, people.length]);

  if (picked) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent bg-bg px-3 py-2 text-sm">
        <input type="hidden" name={name} value={picked.id} />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{picked.name}</span>
          {picked.detail && <span className="block text-muted [overflow-wrap:anywhere]">{picked.detail}</span>}
        </span>
        <button type="button" onClick={() => setPicked(null)} className="min-h-9 text-sm text-accent hover:underline">
          Change
        </button>
      </div>
    );
  }
  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        placeholder={placeholder}
        aria-label="Find a person"
        autoComplete="off"
        className="min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none sm:min-h-0"
      />
      {found.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {found.map(({ p }) => (
            <li key={p.id}>
              <button type="button" onClick={() => setPicked(p)} className="flex min-h-12 w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left text-sm hover:bg-surface-2">
                <span className="font-medium">{p.name}</span>
                <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{[p.group, p.detail].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {typed && found.length === 0 && <p className="mt-2 text-sm text-muted">Nobody in the contact book matches that.</p>}
    </div>
  );
}

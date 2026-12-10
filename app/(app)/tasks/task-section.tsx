"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

const KEY = "snap.tasks.closedSections";

function readClosed(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * One group of tasks on the Tasks page (a job, or a due day), under a heading
 * that opens and closes. Sections start open; one that someone closes stays
 * closed in that browser until they open it again.
 */
export function TaskSection({ id, title, summary, links = [], progress, late, children }: {
  id: string;
  title: string;
  summary: string;
  /** Shown at the right of the heading, such as Open the job and Production. */
  links?: { href: string; label: string }[];
  /** Production steps finished out of all of the job's steps. */
  progress?: { done: number; total: number };
  late?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current && readClosed().includes(id)) ref.current.open = false;
  }, [id]);

  return (
    <details
      ref={ref}
      open
      className="group rounded-lg border border-line"
      onToggle={(e) => {
        const open = e.currentTarget.open;
        try {
          const closed = readClosed().filter((x) => x !== id);
          if (!open) closed.push(id);
          window.localStorage.setItem(KEY, JSON.stringify(closed.slice(-200)));
        } catch {
          // Private windows may refuse storage; the section still toggles.
        }
      }}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2.5 hover:bg-bg/60 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 20 20" aria-hidden className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90">
          <path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="font-semibold">{title}</span>
        <span className={late ? "text-sm text-risk" : "text-sm text-muted"}>{summary}</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {progress && progress.total > 0 && (
            <span className="flex items-center gap-2 text-xs text-muted" title="Production steps finished">
              <span
                role="progressbar"
                aria-label="Production steps finished"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.done}
                className="h-1.5 w-24 overflow-hidden rounded-full bg-line"
              >
                <span className="block h-full rounded-full bg-ok" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
              </span>
              {progress.done} of {progress.total} steps
            </span>
          )}
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-accent hover:text-accent">
              {l.label}
            </Link>
          ))}
        </span>
      </summary>
      <div className="border-t border-line px-3">{children}</div>
    </details>
  );
}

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
 * One job's tasks on the Tasks page, under a heading that opens and closes.
 * Sections start open; a section someone closes stays closed in that browser
 * until they open it again.
 */
export function JobSection({ id, title, summary, href, late, children }: {
  id: string;
  title: string;
  summary: string;
  href?: string;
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
        {href && (
          <Link href={href} className="ml-auto text-xs text-accent hover:underline">
            Open the job
          </Link>
        )}
      </summary>
      <div className="border-t border-line px-3">{children}</div>
    </details>
  );
}

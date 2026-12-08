"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const small = "inline-flex min-h-8 shrink-0 items-center rounded-md border border-line px-2 text-xs text-muted hover:border-accent hover:text-accent print:hidden";

/** Copies the team name exactly as the composite file must be named. */
export function CopyName({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={small + (copied ? " border-ok text-ok" : "")}
      aria-label={`Copy team name: ${name}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(name);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // No clipboard here (an old browser, or the page is not focused): the name is on the row to select by hand.
        }
      }}
    >
      {copied ? "Copied" : "Copy name"}
    </button>
  );
}

/** Asks the server for the board again every half minute, so saved composites appear by themselves. */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      const el = document.activeElement;
      // Never while someone is typing in a field.
      if (document.hidden || (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"))) return;
      router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="min-h-12 rounded-lg border border-line px-3 text-sm text-muted hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5 print:hidden">
      Print sheet
    </button>
  );
}

const field = "w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-base focus:border-accent focus:outline-none sm:text-sm print:border-0 print:p-0";

/** The typed fields of one team. They save when the person leaves a field they changed. */
export function TeamFields({
  action,
  graphicName,
  sponsors,
  notes,
  canEdit,
}: {
  action: (form: FormData) => Promise<void>;
  graphicName: string;
  sponsors: string;
  notes: string;
  canEdit: boolean;
}) {
  const dirty = useRef(false);
  const [saved, setSaved] = useState(false);
  return (
    <form
      action={async (form) => {
        await action(form);
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
      }}
      onChange={() => (dirty.current = true)}
      onBlur={(e) => {
        if (!dirty.current) return;
        dirty.current = false;
        e.currentTarget.requestSubmit();
      }}
      className="flex flex-col gap-1.5"
    >
      <label className="flex flex-col gap-0.5 text-[11px] uppercase tracking-wider text-muted">
        Graphic name
        <input name="graphic_name" defaultValue={graphicName} maxLength={200} placeholder="Team name on the composite" disabled={!canEdit} className={field} />
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] uppercase tracking-wider text-muted">
        Sponsors
        <input name="sponsors" defaultValue={sponsors} maxLength={500} placeholder="Sponsor names" disabled={!canEdit} className={field} />
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] uppercase tracking-wider text-muted">
        Notes
        <input name="notes" defaultValue={notes} maxLength={2000} disabled={!canEdit} className={field} />
      </label>
      <p aria-live="polite" className="h-4 text-xs text-ok print:hidden">
        {saved ? "Saved" : ""}
      </p>
    </form>
  );
}

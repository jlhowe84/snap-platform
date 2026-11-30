"use client";

import { useActionState, useState, useTransition } from "react";
import { useToast } from "@/components/toast";
import { acceptAll, decideChange, syncNotionNow, type NotionState } from "./actions";

const BUTTON = "rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60";

export function SyncNow() {
  const [state, setState] = useState<NotionState>(null);
  const [pending, start] = useTransition();
  useToast(state);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {state && (
        <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>
          {state.message}
        </p>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setState(await syncNotionNow()))}
        className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
      >
        {pending ? "Reading Notion…" : "Sync from Notion now"}
      </button>
    </div>
  );
}

/** Accept and Dismiss for one change. A change that needs the job page gets Dismiss only. */
export function Decide({ id, canAccept }: { id: string; canAccept: boolean }) {
  const [state, action, pending] = useActionState<NotionState, FormData>(decideChange, null);
  useToast(state);
  return (
    <form action={action} className="flex flex-wrap gap-2">
      <input type="hidden" name="change" value={id} />
      {canAccept && (
        <button name="accept" value="1" disabled={pending} className={BUTTON}>
          Accept
        </button>
      )}
      <button name="accept" value="0" disabled={pending} className={BUTTON}>
        Dismiss
      </button>
    </form>
  );
}

export function AcceptAll({ kind, label }: { kind: "place" | "status"; label: string }) {
  const [state, action, pending] = useActionState<NotionState, FormData>(acceptAll, null);
  useToast(state);
  return (
    <form action={action}>
      <input type="hidden" name="kind" value={kind} />
      <button disabled={pending} className={BUTTON}>
        {pending ? "Updating…" : label}
      </button>
    </form>
  );
}

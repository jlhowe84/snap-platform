"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/submit-button";
import { rewriteBrief, type RewriteState } from "./brief-actions";

/** Pick a style and have today's brief written again as a new version. */
export function RewriteForm({ styles, current, first }: { styles: { key: string; name: string }[]; current: string; first: boolean }) {
  const [state, action, pending] = useActionState<RewriteState, FormData>(rewriteBrief, null);
  useToast(state);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <label className="sr-only" htmlFor="brief-style">Style</label>
      <select id="brief-style" name="style" defaultValue={current} className="rounded-lg border border-line bg-surface px-2.5 py-1.5">
        {styles.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
      </select>
      <button
        disabled={pending}
        aria-busy={pending || undefined}
        className="rounded-lg border border-line px-3 py-1.5 font-medium hover:border-accent hover:text-accent disabled:opacity-60 aria-busy:cursor-progress"
      >
        {pending && <Spinner />}
        {pending ? "Writing" : first ? "Write today's brief" : "Write it again"}
      </button>
    </form>
  );
}

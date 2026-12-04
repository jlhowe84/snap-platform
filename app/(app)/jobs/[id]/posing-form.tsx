"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { savePosingChoice, type PosingChoiceState } from "./posing-actions";

/** The office's pick of posing gallery for one job. */
export function PosingChoiceForm({
  jobId,
  value,
  galleries,
  sportMatch,
}: {
  jobId: string;
  value: string;
  galleries: { id: string; name: string; samples: number }[];
  /** The gallery the job's sport gives, if there is one. */
  sportMatch: string | null;
}) {
  const [state, action, pending] = useActionState<PosingChoiceState, FormData>(savePosingChoice.bind(null, jobId), null);
  useToast(state);
  return (
    <form action={action} className="space-y-3">
      <label className="block min-w-0 text-xs text-muted">
        Gallery the crew see
        <select
          name="gallery"
          defaultValue={value}
          key={value}
          className="mt-1 min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none sm:min-h-0"
        >
          <option value="auto">Match the sport ({sportMatch ?? "no gallery for it yet"})</option>
          {galleries.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} ({g.samples} sample{g.samples === 1 ? "" : "s"})
            </option>
          ))}
          <option value="none">None for this job</option>
        </select>
      </label>
      <button disabled={pending} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60 sm:min-h-0">
        {pending ? "Saving…" : "Save"}
      </button>
      {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
    </form>
  );
}

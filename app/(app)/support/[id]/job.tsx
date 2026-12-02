"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { attachJob, jobChoices, type JobOption, type SupportState } from "../actions";

/** Attaches the conversation to a job by hand, changes the job, or removes it. */
export function AttachJob({ id, jobId }: { id: string; jobId: string | null }) {
  const [open, setOpen] = useState(false);
  // The list of jobs is fetched when the picker opens, so the page itself stays light.
  const [jobs, setJobs] = useState<JobOption[] | null>(null);
  const [loading, startLoading] = useTransition();
  const show = () => {
    setOpen(true);
    if (!jobs) startLoading(async () => setJobs(await jobChoices()));
  };
  const [find, setFind] = useState("");
  const [state, action, pending] = useActionState<SupportState, FormData>(async (prev, form) => {
    const result = await attachJob(id, prev, form);
    if (result?.ok) setOpen(false);
    return result;
  }, null);
  const shown = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const all = jobs ?? [];
    const hits = words.length ? all.filter((j) => words.every((w) => j.label.toLowerCase().includes(w))) : all;
    return hits.slice(0, 100);
  }, [find, jobs]);

  if (!open) {
    return (
      <button type="button" onClick={show} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-accent hover:text-accent">
        {jobId ? "Change job" : "Attach to a job"}
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 space-y-2 rounded-lg border border-line bg-surface-2 p-3 text-sm">
      <label className="block">
        <span className="text-xs text-muted">Find a job by league, name or month</span>
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder="Type to narrow the list"
          autoComplete="off"
          className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2"
        />
      </label>
      <label className="block">
        <span className="text-xs text-muted">Job</span>
        <select name="job" defaultValue={jobId ?? ""} size={Math.min(8, Math.max(3, shown.length))} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1">
          {shown.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
        {shown.length === 0 && <span className="text-xs text-muted">{loading || !jobs ? "Loading jobs…" : "No job matches."}</span>}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending || shown.length === 0} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Saving…" : "Attach"}
        </button>
        {jobId && (
          <button name="remove" value="1" disabled={pending} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-risk hover:text-risk disabled:opacity-60">
            Remove from job
          </button>
        )}
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-bg">
          Cancel
        </button>
      </div>
      {state && !state.ok && <p role="alert" className="text-risk">{state.message}</p>}
    </form>
  );
}

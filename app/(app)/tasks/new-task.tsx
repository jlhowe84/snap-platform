"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/toast";
import { addTask, type TaskState } from "./actions";

const input = "rounded-lg border border-line bg-surface px-3 py-2 text-sm";

/**
 * New task: one button until it is wanted, then the form. A task can be tied
 * to a job, which puts it under that job's heading. The form stays open after
 * adding, for entering a few in a row.
 */
export function NewTask({ people, me, jobs }: {
  people: { id: string; name: string }[];
  me: string;
  jobs: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<TaskState, FormData>(addTask, null);
  useToast(state);
  const [open, setOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      form.current?.reset();
      form.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus();
    }
  }, [state]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">
        New task
      </button>
    );
  }

  return (
    <section className="w-full rounded-xl border border-line bg-surface p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold uppercase tracking-wider text-muted">New task</h2>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-muted hover:text-accent">Close</button>
      </div>
      <form ref={form} action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted">
          Task
          <input name="title" required maxLength={200} autoFocus placeholder="Send the donation check" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Due
          <input name="due_on" type="date" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          For
          <select key={String(me)} name="assignee_id" defaultValue={me} className={input}>
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Job
          <select name="job_id" defaultValue="" className={input + " max-w-64"}>
            <option value="">No job</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.name}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted">
          Notes
          <input name="notes" maxLength={2000} className={input} />
        </label>
        <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Adding…" : "Add task"}
        </button>
        {state && !state.ok && <p className="w-full text-sm text-risk" role="alert">{state.message}</p>}
      </form>
    </section>
  );
}

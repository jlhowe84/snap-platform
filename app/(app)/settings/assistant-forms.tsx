"use client";

import { useActionState, useTransition } from "react";
import { toast, useToast } from "@/components/toast";
import { LEVELS, MAX_SELECTABLE_LEVEL } from "@/lib/settings/assistant";
import { pauseAssistant, resumeAssistant, saveAutonomy, type AssistantState } from "./assistant-actions";

const button = "min-h-12 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60 sm:min-h-0";

/** Pause everything, with an optional reason. */
export function PauseAllForm() {
  const [state, action, pending] = useActionState<AssistantState, FormData>(pauseAssistant.bind(null, null), null);
  useToast(state);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <label className="sr-only" htmlFor="pause-reason">Reason (optional)</label>
      <input
        id="pause-reason"
        name="reason"
        maxLength={500}
        placeholder="Reason (optional)"
        className="min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-base text-text focus:border-accent focus:outline-none sm:min-h-0 sm:w-72 sm:text-sm"
      />
      <button disabled={pending} className={`${button} bg-risk text-white hover:brightness-110`}>
        {pending ? "Pausing…" : "Pause everything"}
      </button>
    </form>
  );
}

/** Pause one action type. */
export function PauseOneButton({ actionKey }: { actionKey: string }) {
  const [state, action, pending] = useActionState<AssistantState, FormData>(pauseAssistant.bind(null, actionKey), null);
  useToast(state);
  return (
    <form action={action}>
      <button disabled={pending} className="flex min-h-12 items-center text-sm text-muted hover:text-risk hover:underline disabled:opacity-60 sm:min-h-0">
        {pending ? "Pausing…" : "Pause"}
      </button>
    </form>
  );
}

/** Resume everything (no key) or one action type. Shown to the owner only. */
export function ResumeButton({ actionKey, label = "Resume" }: { actionKey: string | null; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await resumeAssistant(actionKey);
          if (result) toast(result.ok, result.message);
        })
      }
      className={actionKey === null ? `${button} bg-accent text-accent-ink hover:brightness-110` : "flex min-h-12 items-center text-sm text-accent hover:underline disabled:opacity-60 sm:min-h-0"}
    >
      {pending ? "Resuming…" : label}
    </button>
  );
}

/** The owner picks a level; it saves when the choice changes. */
export function LevelSelect({ actionKey, level, name }: { actionKey: string; level: number; name: string }) {
  const [state, action, pending] = useActionState<AssistantState, FormData>(saveAutonomy.bind(null, actionKey), null);
  useToast(state);
  return (
    <form action={action}>
      <label className="sr-only" htmlFor={`level-${actionKey}`}>Level for {name}</label>
      <select
        id={`level-${actionKey}`}
        key={level}
        name="level"
        defaultValue={level}
        disabled={pending}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="min-h-12 rounded-lg border border-line bg-bg px-2 py-1.5 text-base text-text focus:border-accent focus:outline-none sm:min-h-0 sm:text-sm"
      >
        {LEVELS.map((l) => (
          <option key={l.level} value={l.level} disabled={l.level > MAX_SELECTABLE_LEVEL && l.level !== level}>
            {l.level} {l.name}
            {l.level > MAX_SELECTABLE_LEVEL ? " (not yet)" : ""}
          </option>
        ))}
      </select>
    </form>
  );
}

"use client";

import { useActionState, useState } from "react";
import { useToast } from "@/components/toast";
import { matchShiftsToDay, updateShiftTimes, type StaffingState } from "../actions";

const input = "rounded-lg border border-line bg-surface-2 px-2 py-1 text-sm";
const quiet = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-60";

/**
 * A shift's times, with a way to change them. `off` marks times that differ
 * from the photo day's. `name` is the person on the shift, who gets a notice.
 */
export function ShiftTimes({
  dayId,
  shiftId,
  start,
  end,
  shown,
  off,
  name,
  what,
}: {
  dayId: string;
  shiftId: string;
  start: string | null;
  end: string | null;
  shown: string;
  off: boolean;
  name: string | null;
  what: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<StaffingState, FormData>(updateShiftTimes.bind(null, dayId, shiftId), null);
  useToast(state);
  // A save that worked closes the form; a refusal leaves it open with the reason.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok) setOpen(false);
  }

  if (!open) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span className={off ? "text-warn" : undefined}>{shown}</span>
        {off && <span className="text-xs text-warn">not the day&apos;s times</span>}
        <button type="button" onClick={() => setOpen(true)} aria-label={`Change times for ${what}`} className="text-xs underline underline-offset-2 hover:text-accent">
          Change times
        </button>
      </p>
    );
  }
  return (
    <form action={action} className="mt-1 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <input name="start_time" type="time" defaultValue={start?.slice(0, 5) ?? ""} aria-label="Start" className={input} />
        <span className="text-sm text-muted">to</span>
        <input name="end_time" type="time" defaultValue={end?.slice(0, 5) ?? ""} aria-label="End" className={input} />
        <button disabled={pending} className={quiet}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted underline underline-offset-2 hover:text-text">Never mind</button>
      </div>
      <p className="text-xs text-muted">
        {name ? `${name} gets a notice of the change, through the approval queue.` : "Leave both blank and the shift follows the photo day."}
      </p>
      {state && !state.ok && <p role="alert" className="text-xs text-risk">{state.message}</p>}
    </form>
  );
}

/** One button that moves every shift with other times to the photo day's times. */
export function MatchDayTimes({ dayId, count, times, filled }: { dayId: string; count: number; times: string; filled: number }) {
  const [state, action, pending] = useActionState<StaffingState, FormData>(matchShiftsToDay.bind(null, dayId), null);
  useToast(state);
  return (
    <form action={action} className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/60 bg-warn/10 p-4">
      <div>
        <p className="font-semibold">
          {count} shift{count === 1 ? " has" : "s have"} different times from the photo day
        </p>
        <p className="text-sm text-muted">
          The day is now {times}.
          {filled > 0 && ` The ${filled === 1 ? "person" : `${filled} people`} already on ${filled === 1 ? "it gets a notice" : "them each get a notice"} of the change, through the approval queue.`}
        </p>
        {state && !state.ok && <p role="alert" className="mt-1 text-sm text-risk">{state.message}</p>}
      </div>
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Updating…" : `Update ${count === 1 ? "it" : `all ${count}`} to ${times}`}
      </button>
    </form>
  );
}

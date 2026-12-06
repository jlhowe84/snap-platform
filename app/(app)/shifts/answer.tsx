"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { answerShift, passOnShifts, type ShiftAnswer } from "./actions";

export type OfferChoice = { shiftId: string; label: string; notes: string | null };

function Take({ choice, busy }: { choice: OfferChoice; busy: boolean }) {
  const [taken, take, taking] = useActionState<ShiftAnswer, FormData>(answerShift.bind(null, choice.shiftId, true), null);
  useToast(taken);
  return (
    <form action={take}>
      <button disabled={taking || busy} className="w-full rounded-lg bg-accent px-4 py-3 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {taking ? "Taking it…" : choice.label}
      </button>
      {choice.notes && <p className="mt-1 text-sm text-muted">{choice.notes}</p>}
      {taken && !taken.ok && <p role="status" className="mt-1 text-sm text-risk">{taken.message}</p>}
    </form>
  );
}

// The answer to one photo day's open shifts: a button for each position the
// person can take, and one "Can't" that passes on the whole day.
export function Answer({ choices }: { choices: OfferChoice[] }) {
  const [passed, pass, passing] = useActionState<ShiftAnswer, FormData>(passOnShifts.bind(null, choices.map((c) => c.shiftId)), null);
  useToast(passed);
  return (
    <div className="mt-3">
      <p className="mb-2 text-sm text-muted">{choices.length > 1 ? "Tap the position you'll take:" : "Tap to take it:"}</p>
      <div className="space-y-2">
        {choices.map((c) => (
          <Take key={c.shiftId} choice={c} busy={passing} />
        ))}
        <form action={pass}>
          <button disabled={passing} className="w-full rounded-lg border border-line px-4 py-3 text-base hover:bg-surface-2 disabled:opacity-60">
            {passing ? "…" : choices.length > 1 ? "Can't work this day" : "Can't"}
          </button>
        </form>
      </div>
      {passed && <p role="status" className={passed.ok ? "mt-2 text-sm text-muted" : "mt-2 text-sm text-risk"}>{passed.message}</p>}
    </div>
  );
}

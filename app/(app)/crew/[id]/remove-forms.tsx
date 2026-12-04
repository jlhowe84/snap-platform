"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { SubmitButton } from "@/components/submit-button";
import { archiveCrew, deleteCrew, restoreCrew, type PayState } from "../actions";

const quiet = "rounded-lg border border-line px-3 py-2 text-sm hover:bg-surface-2 disabled:opacity-60";

export function ArchiveButton({ crewId, name, comingShifts }: { crewId: string; name: string; comingShifts: number }) {
  const shifts =
    comingShifts > 0
      ? ` Their ${comingShifts} coming shift${comingShifts === 1 ? "" : "s"} will open again to be filled.`
      : "";
  return (
    <form action={archiveCrew.bind(null, crewId)}>
      <ConfirmButton ask={`Archive ${name}? They leave the crew list, get no offers and cannot sign in.${shifts}`} yes="Archive" className={quiet}>
        Archive
      </ConfirmButton>
    </form>
  );
}

export function RestoreButton({ crewId }: { crewId: string }) {
  return (
    <form action={restoreCrew.bind(null, crewId)}>
      <SubmitButton className={quiet}>Restore to crew</SubmitButton>
    </form>
  );
}

export function DeleteButton({ crewId, name }: { crewId: string; name: string }) {
  const [state, action] = useActionState<PayState, FormData>(() => deleteCrew(crewId), null);
  return (
    <form action={action} className="space-y-2">
      <ConfirmButton ask={`Delete ${name} for good? This cannot be undone.`} yes="Delete" className={`${quiet} text-risk`}>
        Delete
      </ConfirmButton>
      {state && !state.ok && <p role="status" className="text-sm text-risk">{state.message}</p>}
    </form>
  );
}

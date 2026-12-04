"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { inviteCrewToSignIn, inviteManyToSignIn, type PayState } from "./actions";

const primary = "rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60";
const ghost = "rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:bg-surface-2 disabled:opacity-60";

/** One crew member's invite button, on their record. */
export function InviteButton({ crewId, again }: { crewId: string; again: boolean }) {
  const [state, action, busy] = useActionState<PayState, FormData>(inviteCrewToSignIn.bind(null, crewId), null);
  useToast(state);
  return (
    <form action={action}>
      <button className={again ? ghost : primary} disabled={busy}>
        {busy ? "Sending…" : again ? "Send the invite again" : "Send sign-in invite"}
      </button>
    </form>
  );
}

export type InviteRow = { id: string; name: string; email: string; status: string; ticked: boolean };

/** The list of crew who can be invited, with a tick for each. */
export function InviteManyForm({ rows }: { rows: InviteRow[] }) {
  const [state, action, busy] = useActionState<PayState, FormData>(inviteManyToSignIn, null);
  useToast(state);
  return (
    <form action={action}>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-3 px-2 py-3 md:grid-cols-[auto_1.2fr_1.6fr_1fr]">
              <input type="checkbox" name="crew" value={r.id} defaultChecked={r.ticked} className="h-4 w-4 accent-[var(--color-accent)]" />
              <span className="font-medium">{r.name}</span>
              <span className="col-start-2 break-all text-sm text-muted md:col-start-auto">{r.email}</span>
              <span className="col-start-2 text-sm text-muted md:col-start-auto">{r.status}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className={primary} disabled={busy}>{busy ? "Sending, one at a time…" : "Send invites to everyone ticked"}</button>
        {state && <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>}
      </div>
    </form>
  );
}

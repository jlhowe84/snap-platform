"use client";

import { useActionState, useState } from "react";
import { blockSender, type SupportState } from "../actions";

const choice = "w-full rounded-lg border border-line px-3 py-2 text-left text-sm hover:border-risk hover:text-risk disabled:opacity-60";

/** Blocks whoever wrote this conversation, after a second click on what to block. */
export function BlockSender({ id, email, domain }: { id: string; email: string; domain: string | null }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<SupportState, FormData>(blockSender.bind(null, id), null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-risk hover:text-risk">
        Block sender
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 space-y-2 rounded-lg border border-risk/40 bg-surface-2 p-3 text-sm">
      <p>
        Mail from a blocked sender is no longer brought in, and their conversations here are closed and hidden. Nothing is deleted, and a block
        can be lifted under Blocked senders.
      </p>
      <button name="scope" value="address" disabled={pending} className={choice}>
        Block <span className="font-semibold [overflow-wrap:anywhere]">{email}</span>
      </button>
      {domain && (
        <button name="scope" value="domain" disabled={pending} className={choice}>
          Block everyone at <span className="font-semibold [overflow-wrap:anywhere]">{domain}</span>
        </button>
      )}
      <button type="button" disabled={pending} onClick={() => setOpen(false)} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-bg">
        Cancel
      </button>
      {state && !state.ok && <p role="alert" className="text-risk">{state.message}</p>}
    </form>
  );
}

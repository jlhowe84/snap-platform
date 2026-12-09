"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { ConfirmButton } from "@/components/confirm-button";
import { decideDraft, groupDecide, quickDecide, runClockNow, sendNow, type QueueState } from "./actions";

const field = "w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-accent focus:outline-none";

export function DraftForm({
  id,
  to,
  subject,
  body,
  canDecide,
}: {
  id: string;
  to: string[];
  subject: string;
  body: string;
  canDecide: boolean;
}) {
  const [state, action, pending] = useActionState<QueueState, FormData>(decideDraft, null);
  useToast(state);
  if (state?.ok) return <p className="text-sm text-ok">{state.message}</p>;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="block text-xs text-muted">
        To
        <input name="to" defaultValue={to.join(", ")} className={field} placeholder="No email on file" />
      </label>
      <label className="block text-xs text-muted">
        Subject
        <input name="subject" defaultValue={subject} required className={field} />
      </label>
      <label className="block text-xs text-muted">
        Message
        <textarea name="body" defaultValue={body} required rows={Math.min(16, body.split("\n").length + 2)} className={field} />
      </label>
      {canDecide ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            name="intent"
            value="approve"
            disabled={pending}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
          >
            Approve
          </button>
          <ConfirmButton
            name="intent"
            value="reject"
            ask="Reject this draft? It will not be sent."
            yes="Yes, reject"
            disabled={pending}
            className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2 disabled:opacity-60"
          >
            Reject
          </ConfirmButton>
          <input name="note" placeholder="Note (optional)" className={`${field} max-w-xs`} />
        </div>
      ) : (
        <p className="text-xs text-muted">An owner or admin decides this one.</p>
      )}
      {state && !state.ok && <p className="text-xs text-risk">{state.message}</p>}
    </form>
  );
}

/**
 * The tick and the X at the right of a closed line. The tick approves the
 * draft as written and sends it; the X rejects it, and asks first because a
 * rejected draft does not come back. To change the wording, open the line.
 */
export function QuickDecide({ id, subject }: { id: string; subject: string }) {
  const [state, action, pending] = useActionState<QueueState, FormData>(quickDecide, null);
  useToast(state);
  const round = "grid size-9 shrink-0 place-items-center rounded-full border disabled:opacity-60";
  const icon = { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  return (
    <form action={action} className="flex shrink-0 flex-wrap items-center justify-end gap-2 py-1.5 pr-3 peer-open:hidden">
      <input type="hidden" name="id" value={id} />
      <button
        name="intent"
        value="approve"
        disabled={pending}
        aria-busy={pending || undefined}
        title="Approve as written and send"
        aria-label={`Approve as written and send: ${subject}`}
        className={`${round} border-ok/50 text-ok hover:bg-ok hover:text-white aria-busy:cursor-progress`}
      >
        <svg {...icon}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </button>
      <ConfirmButton
        name="intent"
        value="reject"
        ask="Reject this draft? It will not be sent."
        yes="Yes, reject"
        disabled={pending}
        title="Reject"
        aria-label={`Reject: ${subject}`}
        className={`${round} border-risk/50 text-risk hover:bg-risk hover:text-white`}
      >
        <svg {...icon}><path d="M6 6l12 12M18 6L6 18" /></svg>
      </ConfirmButton>
    </form>
  );
}

/** Beside a job's name: approve or reject every draft waiting under it. */
export function GroupDecide({ ids, name }: { ids: string[]; name: string }) {
  const [state, action, pending] = useActionState<QueueState, FormData>(groupDecide, null);
  useToast(state);
  const n = ids.length;
  const small = "rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-60";
  return (
    <form action={action} className="ml-auto flex flex-wrap items-center justify-end gap-2 font-normal">
      {ids.map((id) => (
        <input key={id} type="hidden" name="id" value={id} />
      ))}
      <button
        name="intent"
        value="approve"
        disabled={pending}
        aria-busy={pending || undefined}
        aria-label={`Approve all ${n} as written for ${name}`}
        className={`${small} border-ok/50 text-ok hover:bg-ok hover:text-white aria-busy:cursor-progress`}
      >
        {pending ? "Working…" : `Approve all ${n}`}
      </button>
      <ConfirmButton
        name="intent"
        value="reject"
        ask={`Reject all ${n} for ${name}? They will not be sent.`}
        yes="Yes, reject all"
        disabled={pending}
        aria-label={`Reject all ${n} for ${name}`}
        className={`${small} border-risk/50 text-risk hover:bg-risk hover:text-white`}
      >
        Reject all
      </ConfirmButton>
    </form>
  );
}

export function RunClockButton() {
  const [state, action, pending] = useActionState<QueueState, FormData>(runClockNow, null);
  useToast(state);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <button disabled={pending} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-60">
        {pending ? "Checking…" : "Check what is due today"}
      </button>
      {state && <p className={state.ok ? "text-xs text-ok" : "text-xs text-risk"}>{state.message}</p>}
    </form>
  );
}

export function SendButton({ id, retry }: { id: string; retry: boolean }) {
  const [state, action, pending] = useActionState<QueueState, FormData>(sendNow, null);
  useToast(state);
  if (state?.ok) return <p className="text-xs text-ok">{state.message}</p>;
  return (
    <form action={action} className="mt-1">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="rounded-lg border border-line px-2 py-1 text-xs hover:bg-surface-2 disabled:opacity-60">
        {pending ? "Sending…" : retry ? "Try sending again" : "Send now"}
      </button>
      {state && !state.ok && <p className="mt-1 text-xs text-risk">{state.message}</p>}
    </form>
  );
}

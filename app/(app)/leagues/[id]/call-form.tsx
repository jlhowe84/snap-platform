"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { logCall, type CallState } from "./actions";

const field = "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none";

export function CallForm({ orgId, people }: { orgId: string; people: string[] }) {
  const [state, action, pending] = useActionState<CallState, FormData>(logCall.bind(null, orgId), null);
  useToast(state);
  return (
    <details className="text-sm" key={state?.ok ? "saved" : "form"}>
      <summary className="inline-flex cursor-pointer rounded-lg border border-line px-3 py-1.5 font-medium hover:bg-surface-2">Log a call</summary>
      <form action={action} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs text-muted">
          Who called whom
          <select name="direction" defaultValue="in" className={field}>
            <option value="in">They called us</option>
            <option value="out">We called them</option>
          </select>
        </label>
        <label className="block text-xs text-muted">
          Who was on the call
          <input name="who" list="call-people" maxLength={200} className={field} />
          <datalist id="call-people">
            {people.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <label className="block text-xs text-muted sm:col-span-2">
          What it was about
          <input name="about" required minLength={2} maxLength={1000} className={field} />
        </label>
        <label className="block text-xs text-muted sm:col-span-2">
          Outcome
          <input name="outcome" maxLength={1000} placeholder="What was agreed or what happens next" className={field} />
        </label>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button
            disabled={pending}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save call"}
          </button>
          {state && !state.ok && <p className="text-xs text-risk">{state.message}</p>}
        </div>
      </form>
    </details>
  );
}

"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { LEAD_SOURCES, LEAD_SOURCE_LABEL } from "@/lib/leads/shape";
import { addLead, type LeadState } from "./lead-actions";

const field = "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none";

/** The same questions for every new league, so each one is qualified the same way. */
export function LeadForm() {
  const [state, action, pending] = useActionState<LeadState, FormData>(addLead, null);
  useToast(state);
  return (
    <details className="text-sm" key={state?.ok ? state.message : "form"}>
      <summary className="cursor-pointer font-medium text-accent hover:underline">Add a new league</summary>
      <form action={action} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-xs text-muted sm:col-span-2 lg:col-span-1">
          League or organization
          <input name="org_name" required maxLength={200} className={field} />
        </label>
        <label className="block text-xs text-muted">
          Contact name
          <input name="contact_name" maxLength={200} className={field} />
        </label>
        <label className="block text-xs text-muted">
          How it came in
          <select name="source" defaultValue="phone" className={field}>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>
                {LEAD_SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-muted">
          Email
          <input name="contact_email" type="email" maxLength={320} className={field} />
        </label>
        <label className="block text-xs text-muted">
          Phone
          <input name="contact_phone" maxLength={40} className={field} />
        </label>
        <label className="block text-xs text-muted">
          Sport or sports
          <input name="sports" maxLength={300} placeholder="Soccer, Flag football" className={field} />
        </label>
        <label className="block text-xs text-muted">
          Teams
          <input name="teams" inputMode="numeric" className={field} />
        </label>
        <label className="block text-xs text-muted">
          Players
          <input name="participants" inputMode="numeric" className={field} />
        </label>
        <label className="block text-xs text-muted">
          Preferred dates
          <input name="preferred_dates" maxLength={500} placeholder="A Saturday in early May" className={field} />
        </label>
        <label className="block text-xs text-muted">
          How they heard of us
          <input name="heard_from" maxLength={300} className={field} />
        </label>
        <label className="block text-xs text-muted sm:col-span-2">
          Notes
          <input name="notes" maxLength={4000} className={field} />
        </label>
        <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-3">
          <button
            disabled={pending}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Add lead"}
          </button>
          {state && <p className={state.ok ? "text-xs text-ok" : "text-xs text-risk"}>{state.message}</p>}
        </div>
      </form>
    </details>
  );
}

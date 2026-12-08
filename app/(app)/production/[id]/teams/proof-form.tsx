"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { ProofFormState } from "../../actions";

const field = "mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-2 text-base focus:border-accent focus:outline-none sm:text-sm";

/** Pick teams, type one address, send. Each proof is its own email and its own link. */
export function ProofForm({
  action,
  teams,
  contacts,
  linkDays,
}: {
  action: (prev: ProofFormState, form: FormData) => Promise<ProofFormState>;
  teams: { id: string; name: string }[];
  contacts: { name: string; email: string }[];
  linkDays: number;
}) {
  const [state, send] = useActionState(action, null);
  return (
    <form action={send} className="mt-3 grid gap-4 lg:grid-cols-2">
      <fieldset className="min-w-0">
        <legend className="text-sm font-semibold">Teams to include</legend>
        <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
          {teams.map((t) => (
            <li key={t.id}>
              <label className="flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
                <input type="checkbox" name="team" value={t.id} defaultChecked={teams.length === 1} className="h-4 w-4 accent-[var(--color-accent)]" />
                <span className="[overflow-wrap:anywhere]">{t.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="min-w-0 space-y-3">
        <label className="block text-sm">
          <span className="font-semibold">Send to (email)</span>
          <input type="email" name="email" required maxLength={254} list="proof-contacts" autoComplete="off" className={field} />
          <datalist id="proof-contacts">
            {contacts.map((c) => (
              <option key={c.email} value={c.email}>
                {c.name}
              </option>
            ))}
          </datalist>
        </label>
        <label className="block text-sm">
          <span className="font-semibold">Their name</span> <span className="text-muted">(optional)</span>
          <input type="text" name="name" maxLength={200} className={field} />
        </label>
        <label className="block text-sm">
          <span className="font-semibold">Note to go with it</span> <span className="text-muted">(optional)</span>
          <textarea name="message" rows={2} maxLength={2000} className={field} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton className="min-h-12 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-2">Send proof</SubmitButton>
          <p className="text-xs text-muted">They get a watermarked copy and their own link, good for {linkDays} days.</p>
        </div>
        {state && (
          <p role="status" className={state.ok ? "text-sm text-ok" : "text-sm text-risk"}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}

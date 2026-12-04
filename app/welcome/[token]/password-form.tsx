"use client";

import { useActionState } from "react";
import { PASSWORD_MIN } from "@/lib/crew-signin/rules";
import { choosePassword, type WelcomeState } from "./actions";

const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-base";
const label = "block text-xs font-semibold uppercase tracking-[0.14em] text-muted";

export function PasswordForm({ token, email }: { token: string; email: string }) {
  const [state, action, busy] = useActionState<WelcomeState, FormData>(choosePassword.bind(null, token), null);
  return (
    <form action={action} className="mt-6 space-y-4">
      {/* Lets a password manager save the password under the right address. */}
      <input type="email" name="email" value={email} readOnly autoComplete="username" className="hidden" />
      <label className={label}>
        New password
        <input name="password" type="password" required minLength={PASSWORD_MIN} autoComplete="new-password" className={field} />
      </label>
      <label className={label}>
        Type it again
        <input name="again" type="password" required minLength={PASSWORD_MIN} autoComplete="new-password" className={field} />
      </label>
      <p className="text-xs text-muted">At least {PASSWORD_MIN} characters.</p>
      <button
        disabled={busy}
        className="w-full rounded-lg bg-accent px-4 py-3 font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save and sign in"}
      </button>
      {state && <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>}
    </form>
  );
}

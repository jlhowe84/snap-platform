"use client";

import { useActionState, useState } from "react";
import { checkCode, emailCode, emailReset, signInWithPassword, type SigninState } from "./actions";

const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-base";
const label = "block text-xs font-semibold uppercase tracking-[0.14em] text-muted";
const primary = "w-full rounded-lg border border-line bg-surface-2 px-4 py-3 font-semibold transition hover:border-accent disabled:opacity-60";
const link = "text-sm text-muted underline-offset-4 hover:text-text hover:underline";

type Mode = "password" | "code" | "forgot";

function Note({ state }: { state: SigninState }) {
  if (!state) return null;
  return <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>;
}

/** Crew sign in with their own email: a password, or a code sent to them. */
export function CrewSignin({ next }: { next: string }) {
  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [pw, pwAction, pwBusy] = useActionState<SigninState, FormData>(signInWithPassword, null);
  const [sent, sendAction, sendBusy] = useActionState<SigninState, FormData>(emailCode, null);
  const [checked, checkAction, checkBusy] = useActionState<SigninState, FormData>(checkCode, null);
  const [reset, resetAction, resetBusy] = useActionState<SigninState, FormData>(emailReset, null);

  const emailField = (
    <label className={label}>
      Email
      <input
        name="email"
        type="email"
        required
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
      />
    </label>
  );

  if (mode === "code") {
    const waiting = sent?.step === "code";
    return (
      <div className="space-y-4">
        {!waiting ? (
          <form action={sendAction} className="space-y-4">
            {emailField}
            <button className={primary} disabled={sendBusy}>{sendBusy ? "Sending…" : "Email me a code"}</button>
            <Note state={sent} />
          </form>
        ) : (
          <form action={checkAction} className="space-y-4">
            <input type="hidden" name="email" value={sent.email ?? email} />
            <input type="hidden" name="next" value={next} />
            <Note state={checked ?? sent} />
            <label className={label}>
              Code from the email
              <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} autoFocus className={field + " tracking-[0.3em]"} />
            </label>
            <button className={primary} disabled={checkBusy}>{checkBusy ? "Checking…" : "Sign in"}</button>
          </form>
        )}
        {waiting && (
          <form action={sendAction}>
            <input type="hidden" name="email" value={sent.email ?? email} />
            <button className={link} disabled={sendBusy}>{sendBusy ? "Sending…" : "Send a new code"}</button>
          </form>
        )}
        <button type="button" className={link} onClick={() => setMode("password")}>Use a password instead</button>
      </div>
    );
  }

  if (mode === "forgot") {
    return (
      <div className="space-y-4">
        <form action={resetAction} className="space-y-4">
          {emailField}
          <button className={primary} disabled={resetBusy}>{resetBusy ? "Sending…" : "Email me a link"}</button>
          <Note state={reset} />
        </form>
        <button type="button" className={link} onClick={() => setMode("password")}>Back to sign in</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form action={pwAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        {emailField}
        <label className={label}>
          Password
          <input name="password" type="password" required autoComplete="current-password" className={field} />
        </label>
        <button className={primary} disabled={pwBusy}>{pwBusy ? "Signing in…" : "Sign in"}</button>
        <Note state={pw} />
      </form>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
        <button type="button" className={link} onClick={() => setMode("code")}>Email me a code instead</button>
        <button type="button" className={link} onClick={() => setMode("forgot")}>Forgot password</button>
      </div>
    </div>
  );
}

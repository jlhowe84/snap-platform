"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";

export type MessageState = { ok: boolean; message: string } | null;

/**
 * One box to write in. Give it a server action already bound to its job.
 * `allowInternal` adds the office-only tick box (the job page).
 */
export function MessageForm({
  action,
  placeholder,
  allowInternal = false,
}: {
  action: (prev: MessageState, form: FormData) => Promise<MessageState>;
  placeholder: string;
  allowInternal?: boolean;
}) {
  const [state, formAction, pending] = useActionState<MessageState, FormData>(action, null);
  useToast(state);
  return (
    <form action={formAction} className="space-y-2">
      <label className="sr-only" htmlFor="message-body">Message</label>
      <textarea
        id="message-body"
        name="body"
        required
        maxLength={5000}
        rows={3}
        placeholder={placeholder}
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-base text-text focus:border-accent focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="min-h-12 rounded-lg bg-accent px-4 py-2 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0 sm:text-sm">
          {pending ? "Sending…" : "Send"}
        </button>
        {allowInternal && (
          <label className="flex min-h-12 items-center gap-2 text-sm text-muted sm:min-h-0">
            <input type="checkbox" name="internal" className="h-4 w-4 accent-[var(--color-accent)]" />
            Office only (the league does not see it)
          </label>
        )}
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { saveMailFrom, type MailFromState } from "./actions";

const FIELDS = [
  { name: "planning", label: "Planning mail to leagues", hint: "Reminders, portal links, agreements and replies to mail sent to this address." },
  { name: "support", label: "Support and everything else", hint: "Support replies, booking confirmations and notices to parents." },
] as const;

export function MailFromForm({ mailbox, values }: { mailbox: string; values: { planning: string; support: string } }) {
  const [state, action, pending] = useActionState<MailFromState, FormData>(saveMailFrom, null);
  useToast(state);
  return (
    <form action={action} className="space-y-4 text-sm">
      <p className="text-muted">
        The platform signs in to {mailbox || "the shared mailbox"} and can send as other addresses that mailbox owns. Add each address under
        &quot;Send mail as&quot; in that mailbox&apos;s Gmail settings first; until then Gmail sends from the mailbox&apos;s own address. Leave a box
        empty to use the mailbox&apos;s own address.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.name} className="flex flex-col gap-1">
            <span className="font-medium">{f.label}</span>
            <input
              name={f.name}
              type="email"
              defaultValue={values[f.name]}
              placeholder={mailbox}
              autoComplete="off"
              className="rounded-lg border border-line bg-surface px-3 py-2"
            />
            <span className="text-xs text-muted">{f.hint}</span>
          </label>
        ))}
      </div>
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Saving…" : "Save addresses"}
      </button>
    </form>
  );
}

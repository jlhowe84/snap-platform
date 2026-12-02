"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { saveMailFrom, type MailFromState } from "./actions";

const FIELDS = [
  { name: "planning", label: "Planning mail to leagues", hint: "Reminders, portal links, agreements and replies to mail sent to this address." },
  { name: "support", label: "Support and everything else", hint: "Support replies, booking confirmations and notices to parents." },
] as const;

export function MailFromForm({
  mailbox,
  values,
  labeled,
}: {
  mailbox: string;
  values: { planning: string; support: string };
  labeled: { mailbox: string; label: string };
}) {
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
      <fieldset className="space-y-2 border-t border-line pt-4">
        <legend className="sr-only">Planning mail sent to one person</legend>
        <p className="font-medium">Planning mail sent to one person</p>
        <p className="text-muted">
          Leagues sometimes write to one person directly. That person puts a Gmail label on the conversation, and the platform reads only the
          conversations carrying it, nothing else in their mailbox. They appear on the Planning desk, and replies leave from the planning address
          above. Leave both boxes empty to switch this off.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Their mailbox</span>
            <input name="label_mailbox" type="email" defaultValue={labeled.mailbox} autoComplete="off" className="rounded-lg border border-line bg-surface px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Gmail label</span>
            <input name="label_name" defaultValue={labeled.label} placeholder="Platform" maxLength={60} autoComplete="off" className="rounded-lg border border-line bg-surface px-3 py-2" />
            <span className="text-xs text-muted">A label that person made in Gmail, spelled the same way.</span>
          </label>
        </div>
      </fieldset>
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Saving…" : "Save addresses"}
      </button>
    </form>
  );
}

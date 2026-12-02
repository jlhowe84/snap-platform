"use client";

import { useActionState, useState } from "react";
import { RichText } from "@/components/rich-text";
import type { OutboxFile } from "@/lib/support/outbox-types";
import { AttachFiles } from "../attach";
import { composeEmail, type SupportState } from "../actions";

const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm normal-case tracking-normal text-text";
const label = "block text-xs font-semibold uppercase tracking-[0.14em] text-muted";

export function ComposeForm({
  jobId,
  people,
  from,
  testMode,
  testTo,
  signature,
}: {
  jobId: string;
  people: { name: string; email: string; where: string }[];
  from: string | null;
  testMode: boolean;
  testTo: string | null;
  signature: string;
}) {
  const [state, action, pending] = useActionState<SupportState, FormData>(composeEmail, null);
  const [files, setFiles] = useState<OutboxFile[]>([]);
  const [text, setText] = useState("");
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="job" value={jobId} />
      <fieldset>
        <legend className={label}>Send to</legend>
        {people.length === 0 ? (
          <p className="mt-1 text-sm text-muted">This job has no contact with an email address. Type an address below.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {people.map((p, i) => (
              <li key={p.email}>
                <label className="flex min-h-8 items-center gap-2 text-sm">
                  <input type="checkbox" name="to" value={p.email} defaultChecked={i === 0} className="size-4" />
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted">{p.email} · {p.where}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <label className={label}>
        Another address (optional)
        <input name="other" type="text" inputMode="email" autoComplete="off" maxLength={300} className={field} />
      </label>
      <label className={label}>
        Subject
        <input name="subject" type="text" required maxLength={200} className={field} />
      </label>
      <div>
        <p className={`${label} mb-1`}>Message</p>
        <RichText name="body" label="Message" rows={12} onText={setText} signature={signature || undefined} />
      </div>
      <AttachFiles files={files} onChange={setFiles} />
      <p className="text-sm text-muted">
        {from ? `It leaves from ${from} in your name.` : "It leaves from the shared mailbox in your name."} The first person
        picked is who the conversation is with; replies come back to Planning mail on this job.
      </p>
      {testMode && (
        <p className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          Test mode is on. {testTo ? `This will go only to ${testTo}.` : "No test address is set, so nothing will be sent."}
        </p>
      )}
      {state && !state.ok && (
        <p role="alert" className="rounded-lg border border-risk/40 bg-risk/5 px-3 py-2 text-sm">{state.message}</p>
      )}
      <button disabled={pending || !text.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Sending…" : "Send email"}
      </button>
    </form>
  );
}

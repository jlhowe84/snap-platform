"use client";

import { useActionState, useState } from "react";
import { RichText, startingHtml } from "@/components/rich-text";
import type { OutboxFile } from "@/lib/support/outbox-types";
import { AttachFiles } from "../attach";
import { composeEmail, sendInvite, type SupportState } from "../actions";

const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm normal-case tracking-normal text-text";
const label = "block text-xs font-semibold uppercase tracking-[0.14em] text-muted";

export function ComposeForm({
  jobId,
  people,
  from,
  testMode,
  testTo,
  signature,
  invite,
}: {
  jobId: string;
  people: { id: string; name: string; email: string; where: string }[];
  from: string | null;
  testMode: boolean;
  testTo: string | null;
  signature: string;
  /** A portal invite: the wording to start from, and who is ticked. Each person gets their own email and link. */
  invite?: { subject: string; body: string; picked: string[]; reminder: boolean; expires: string | null; guides: { field: string; label: string; file: string }[] } | null;
}) {
  const [state, action, pending] = useActionState<SupportState, FormData>(invite ? sendInvite : composeEmail, null);
  const [files, setFiles] = useState<OutboxFile[]>([]);
  const [text, setText] = useState("");
  if (invite && state?.ok) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-lg border border-ok/40 bg-ok/5 px-3 py-2 text-sm">{state.message}</p>
        <a href={`/jobs/${jobId}#portal`} className="inline-block rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">Back to the job</a>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="job" value={jobId} />
      <fieldset>
        <legend className={label}>Send to</legend>
        {people.length === 0 ? (
          <p className="mt-1 text-sm text-muted">
            {invite ? "This job has no contact with an email address. Add one to the job first: a portal link signs in as a contact." : "This job has no contact with an email address. Type an address below."}
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {people.map((p, i) => (
              <li key={invite ? p.id : p.email}>
                <label className="flex min-h-8 items-center gap-2 text-sm">
                  {invite ? (
                    <input type="checkbox" name="contact" value={p.id} defaultChecked={invite.picked.includes(p.id)} className="size-4" />
                  ) : (
                    <input type="checkbox" name="to" value={p.email} defaultChecked={i === 0} className="size-4" />
                  )}
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted">{p.email} · {p.where}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      {invite ? (
        <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm">
          Each person ticked gets their own email with their own portal link, made when you press send{invite.expires ? ` and open until ${invite.expires}` : ""}.
          Links they already hold keep working. In the message, <code>{"{contact}"}</code> becomes each person&apos;s first name and{" "}
          <code>{"{portal_link}"}</code> becomes their link, so leave those two as they are.
        </p>
      ) : (
        <label className={label}>
          Another address (optional)
          <input name="other" type="text" inputMode="email" autoComplete="off" maxLength={300} className={field} />
        </label>
      )}
      <label className={label}>
        Subject
        <input name="subject" type="text" required maxLength={200} defaultValue={invite?.subject} className={field} />
      </label>
      <div>
        <p className={`${label} mb-1`}>Message</p>
        <RichText
          name="body"
          label="Message"
          rows={invite ? 18 : 12}
          onText={setText}
          signature={signature || undefined}
          initialHtml={invite ? startingHtml(invite.body, signature || undefined) : undefined}
        />
      </div>
      <AttachFiles files={files} onChange={setFiles} />
      {invite &&
        (invite.guides.length > 0 ? (
          <div>
            {invite.guides.map((g) => (
              <label key={g.field} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name={g.field} defaultChecked className="size-4" />
                <span>
                  Attach the {g.label} <span className="text-muted">({g.file})</span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">No coordinator guide is on file, so none is attached. An owner or admin can add one in Settings, Messages.</p>
        ))}
      <p className="text-sm text-muted">
        {from ? `It leaves from ${from} in your name.` : "It leaves from the shared mailbox in your name."} {invite
          ? "Each person gets their own conversation; replies come back to Planning mail on this job."
          : "The first person picked is who the conversation is with; replies come back to Planning mail on this job."}
      </p>
      {testMode && (
        <p className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          Test mode is on. {testTo ? `This will go only to ${testTo}${invite ? ", one email for each person ticked, each with a working link you can try" : ""}.` : "No test address is set, so nothing will be sent."}
        </p>
      )}
      {state && !state.ok && (
        <p role="alert" className="rounded-lg border border-risk/40 bg-risk/5 px-3 py-2 text-sm">{state.message}</p>
      )}
      <button disabled={pending || !text.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Sending…" : invite ? (invite.reminder ? "Send reminder" : "Send invite") : "Send email"}
      </button>
    </form>
  );
}

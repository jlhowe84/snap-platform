"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { useToast } from "@/components/toast";
import { Pill } from "@/components/ui";
import { closeGroupText, postGroupText, startGroupText, updateGroupText, type StaffingState } from "../actions";

export type GroupTextView = {
  dayId: string;
  /** Why a group cannot start right now, or null when it can. */
  blocked: string | null;
  testMode: boolean;
  testGroup: string[];
  included: { id: string; name: string }[];
  leftOut: { id: string; name: string; why: string }[];
  group: {
    id: string;
    status: "pending" | "open" | "closed" | "failed";
    test: boolean;
    note: string | null;
    from: string;
    people: { name: string; left: boolean }[];
    changed: boolean;
  } | null;
  messages: { id: string; mine: boolean; who: string; body: string; at: string; problem: string | null }[];
};

const quiet = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-60";
const primary = "rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60";

function names(list: string[]) {
  return list.length ? list.join(", ") : "nobody yet";
}

/** The photo day's group text: start it, read it, post to it, replace it when the crew changes, close it. */
export function GroupText({ view }: { view: GroupTextView }) {
  const { dayId, group } = view;
  const [started, start, starting] = useActionState<StaffingState, FormData>(startGroupText.bind(null, dayId), null);
  const [posted, post, posting] = useActionState<StaffingState, FormData>(postGroupText.bind(null, dayId, group?.id ?? ""), null);
  const [closed, close] = useActionState<StaffingState, FormData>(closeGroupText.bind(null, dayId, group?.id ?? ""), null);
  const [updated, update] = useActionState<StaffingState, FormData>(updateGroupText.bind(null, dayId, group?.id ?? ""), null);
  useToast(started);
  useToast(posted);
  useToast(closed);
  useToast(updated);
  const open = group?.status === "open";
  const last = [started, posted, closed, updated].filter(Boolean).at(-1) ?? null;

  const who = (
    <div className="space-y-1 text-sm">
      {view.testMode ? (
        <p>
          <Pill tone="warn">Test mode</Pill>{" "}
          {view.testGroup.length
            ? `A group started now goes to the test numbers (${view.testGroup.join(", ")}), not the crew.`
            : "No test group numbers are set, so a group cannot start. An owner or admin adds them in Settings, Integrations, Crew texts."}
        </p>
      ) : (
        <p>
          <span className="text-muted">Would be in the group:</span> {names(view.included.map((c) => c.name))}
        </p>
      )}
      {view.leftOut.length > 0 && (
        <ul className="text-muted">
          {view.leftOut.map((c) => (
            <li key={c.id}>
              {c.name} is left out: {c.why}.
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {!open && (
        <>
          <p className="text-sm text-muted">
            One text thread for everyone on this day who said yes to texts. The first message has the link to the day&apos;s page, and every reply
            reaches the whole group. It comes from the company&apos;s number, and replies show here.
          </p>
          {group?.status === "failed" && <p className="text-sm text-risk">The last try did not start: {group.note ?? "no reason was recorded"}.</p>}
          {group?.status === "closed" && <p className="text-sm text-muted">The last group text for this day is closed. Its messages are below.</p>}
          {who}
          <form action={start}>
            {view.blocked ? (
              <p className="text-sm text-muted">{view.blocked}</p>
            ) : (
              <ConfirmButton
                ask={view.testMode ? `Start a test group text with ${view.testGroup.length} test number${view.testGroup.length === 1 ? "" : "s"}?` : `Start a group text with ${names(view.included.map((c) => c.name))}?`}
                yes="Start it"
                disabled={starting}
                className={primary}
              >
                Start group text
              </ConfirmButton>
            )}
          </form>
        </>
      )}

      {open && group && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Pill tone={group.test ? "warn" : "ok"}>{group.test ? "Open, test group" : "Open"}</Pill>
            <span className="text-muted">from {group.from}</span>
            <form action={close} className="ml-auto">
              <ConfirmButton ask="Close this group text? Nothing more will be sent to it." yes="Close it" className={quiet}>
                Close group
              </ConfirmButton>
            </form>
          </div>
          <p className="text-sm">
            <span className="text-muted">{group.test ? "Stands in for:" : "In the group:"}</span>{" "}
            {group.people.length
              ? group.people.map((p, i) => (
                  <span key={i} className={p.left ? "text-muted line-through" : undefined}>
                    {i > 0 && ", "}
                    {p.name}
                    {p.left && " (left)"}
                  </span>
                ))
              : "nobody yet"}
          </p>
          {group.changed && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/50 bg-warn/10 p-3">
              <div className="text-sm">
                <p className="font-semibold">The crew has changed since this group started</p>
                <p className="text-muted">
                  A phone keeps a group to the people it started with. Updating closes this group with a note and starts a new one with:{" "}
                  {names(view.included.map((c) => c.name))}.
                </p>
              </div>
              <form action={update}>
                <ConfirmButton ask="Close this group and start a new one with the crew now on the day?" yes="Update it" className={primary}>
                  Update group
                </ConfirmButton>
              </form>
            </div>
          )}
          {view.leftOut.length > 0 && (
            <ul className="text-sm text-muted">
              {view.leftOut.map((c) => (
                <li key={c.id}>
                  {c.name} is left out: {c.why}.
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {view.messages.length > 0 && (
        <ol className="max-h-96 space-y-2 overflow-y-auto rounded-xl border border-line bg-surface-2 p-3">
          {view.messages.map((m) => (
            <li key={m.id} className={m.mine ? "ml-auto max-w-[85%] text-right" : "max-w-[85%]"}>
              <p className="text-xs text-muted">
                {m.who} · {m.at}
              </p>
              <p className={`inline-block whitespace-pre-wrap rounded-xl px-3 py-1.5 text-left text-sm [overflow-wrap:anywhere] ${m.mine ? "bg-accent/15" : "bg-surface"}`}>{m.body}</p>
              {m.problem && <p className="text-xs text-risk">Not sent: {m.problem}</p>}
            </li>
          ))}
        </ol>
      )}

      {open && (
        <form action={post} className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Message to the group</span>
            <textarea name="body" required maxLength={1000} rows={2} placeholder="Write to the group. It goes out with your first name in front." className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
          </label>
          <button disabled={posting} className={primary}>
            {posting ? "Sending…" : "Send to group"}
          </button>
        </form>
      )}
      {last && <p role="status" className={`text-sm ${last.ok ? "text-muted" : "text-risk"}`}>{last.message}</p>}
    </div>
  );
}

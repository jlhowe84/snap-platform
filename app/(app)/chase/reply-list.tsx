import Link from "next/link";
import { Pill } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatDate, todayIn } from "@/lib/dates";
import type { OpenReply } from "@/lib/chase/open";
import { acceptSnooze, dismissSuggestion, placeReply } from "./actions";

const BTN = "rounded-lg border border-line px-2.5 py-1 hover:border-accent hover:text-accent";

/** Replies waiting on a person. `showJob` adds the job's name, for lists that span jobs. */
export function ReplyList({ replies, timeZone, canAct, showJob }: { replies: OpenReply[]; timeZone: string; canAct: boolean; showJob?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {replies.map((r) => (
        <li key={r.id} className="py-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0">
              {showJob && r.jobId && (
                <Link href={`/jobs/${r.jobId}#readiness`} className="font-medium hover:text-accent">
                  {r.jobName ?? "Job"}
                </Link>
              )}
              {showJob && r.jobId && " · "}
              <span className={showJob && r.jobId ? "text-muted" : "font-medium"}>{r.from}</span>
              <span className="text-muted"> replied {formatDate(todayIn(timeZone, new Date(r.receivedAt)))}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {r.filed > 0 && <Pill tone="ok">{r.filed} roster file{r.filed === 1 ? "" : "s"} filed</Pill>}
              <Link href={`/support/${r.conversationId}`} className="text-accent hover:underline">
                Read the email
              </Link>
            </div>
          </div>

          {r.jobId === null ? (
            <div className="mt-2">
              <p className="text-muted">This contact has more than one job being planned. Which one is this about?</p>
              {canAct && (
                <form action={placeReply.bind(null, r.id)} className="mt-2 flex flex-wrap items-center gap-2">
                  <select name="job" required defaultValue="" className="rounded-lg border border-line bg-surface px-2 py-1">
                    <option value="" disabled>
                      Pick the job
                    </option>
                    {r.candidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="none">None of these</option>
                  </select>
                  <SubmitButton className={BTN}>Save</SubmitButton>
                </form>
              )}
            </div>
          ) : (
            r.suggested &&
            r.promisedDate && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 text-muted">
                  Promised by <span className="text-text">{formatDate(r.promisedDate, { weekday: true })}</span>
                  {r.quote && <>: &ldquo;{r.quote}&rdquo;</>}
                </p>
                {canAct && (
                  <div className="flex items-center gap-2">
                    <form action={acceptSnooze.bind(null, r.id, r.jobId)}>
                      <SubmitButton className="rounded-lg bg-accent px-2.5 py-1 font-semibold text-accent-ink hover:brightness-110">
                        Snooze reminders until {formatDate(r.promisedDate)}
                      </SubmitButton>
                    </form>
                    <form action={dismissSuggestion.bind(null, r.id, r.jobId)}>
                      <SubmitButton className={BTN}>Dismiss</SubmitButton>
                    </form>
                  </div>
                )}
              </div>
            )
          )}
        </li>
      ))}
    </ul>
  );
}

"use client";

import { SubmitButton } from "@/components/submit-button";
import { toast } from "@/components/toast";
import { assignTasks, shiftTasksDue } from "./actions";

const field = "rounded-lg border border-line bg-surface px-2 py-1 text-sm";
const button = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-60";

/**
 * Changes for every task in one job's section at once: move all the dates by
 * a number of days, or hand them all to one person. Tucked behind a line so
 * it is not pressed by accident.
 */
export function BulkBar({ taskIds, people }: { taskIds: string[]; people: { id: string; name: string }[] }) {
  // The result is shown from here and not from form state: handing tasks to
  // someone else can take this whole section off the page before it answers.
  const say = (r: { ok: boolean; message: string } | null) => {
    if (r) toast(r.ok, r.message);
  };
  const move = async (form: FormData) => say(await shiftTasksDue(taskIds, null, form));
  const give = async (form: FormData) => say(await assignTasks(taskIds, null, form));
  const n = taskIds.length;

  return (
    <details className="border-b border-line py-2 text-sm">
      <summary className="cursor-pointer text-xs text-muted hover:text-accent">
        Change all {n} {n === 1 ? "task" : "tasks"} here
      </summary>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 pb-1 pt-3">
        <form action={move} className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            Move every date by
            <input name="days" type="number" required min={-365} max={365} step={1} placeholder="2" aria-label="Days to move" className={field + " w-20"} />
            days
          </label>
          <SubmitButton className={button}>Move dates</SubmitButton>
          <span className="text-xs text-muted">Use a minus for earlier, such as -1.</span>
        </form>
        <form action={give} className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            Give all to
            <select name="assignee_id" defaultValue="" aria-label="Give all to" className={field}>
              <option value="">Nobody yet</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <SubmitButton className={button}>Hand over</SubmitButton>
        </form>
      </div>
    </details>
  );
}

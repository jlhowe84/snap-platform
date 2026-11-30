"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { addManualPayLine, addPayLines, type PayRunState } from "./actions";
import { isSystemNote } from "@/lib/staffing/pay";

export function AddPay({ from, to }: { from: string; to: string }) {
  const [state, action, pending] = useActionState<PayRunState, FormData>(addPayLines, null);
  useToast(state);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Adding…" : "Add pay for shifts worked in these dates"}
      </button>
      {state && <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>}
    </form>
  );
}

const field = "mt-1 block rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm";
const lab = "text-xs font-semibold uppercase tracking-[0.14em] text-muted";

export function AddManualPay({ crew, defaultDate }: { crew: { id: string; full_name: string }[]; defaultDate: string }) {
  const [state, action, pending] = useActionState<PayRunState, FormData>(addManualPayLine, null);
  useToast(state);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className={lab}>
        Person
        <select name="crew_id" required className={field} defaultValue="">
          <option value="" disabled>Choose</option>
          {crew.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </select>
      </label>
      <label className={lab}>Date<input type="date" name="work_date" required defaultValue={defaultDate} className={field} /></label>
      <label className={lab}>Event<input name="description" required maxLength={300} className={`${field} w-56`} /></label>
      <label className={lab}>Position<input name="position" maxLength={60} className={`${field} w-40`} /></label>
      <label className={lab}>Rate ${" "}<input name="rate" type="number" step="0.01" min={0} required className={`${field} w-24`} /></label>
      <label className={lab}>
        Per
        <select name="unit" defaultValue="hour" className={field}><option value="hour">Hour</option><option value="shift">Shift</option></select>
      </label>
      <label className={lab}>Hours<input name="hours" type="number" step="0.01" min={0} max={24} className={`${field} w-20`} /></label>
      <label className={lab}>Miles<input name="miles" type="number" step="0.1" min={0} className={`${field} w-20`} /></label>
      <label className={lab}>Or mileage ${" "}<input name="mileage_amount" type="number" step="0.01" min={0} className={`${field} w-24`} /></label>
      <label className={lab}>Reason<input name="note" maxLength={500} placeholder="Needed for mileage $ or an adjustment" className={`${field} w-64`} /></label>
      <button disabled={pending} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60">
        {pending ? "Adding…" : "Add line"}
      </button>
      {state && <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>}
    </form>
  );
}

type Line = {
  id: string;
  unit: string | null;
  rate: number | null;
  hours: number | null;
  miles: number;
  mileage_amount: number | null;
  adjustment: number;
  note: string | null;
};

/** One pending or approved line's numbers, with a reason when it is off the standard. */
export function LineEditor({ line, save }: { line: Line; save: (prev: PayRunState, form: FormData) => Promise<PayRunState> }) {
  const [state, action, pending] = useActionState<PayRunState, FormData>(save, null);
  useToast(state);
  const cell = "w-20 rounded-md border border-line bg-surface-2 px-2 py-1 text-sm";
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <label className="text-muted">Rate $ <input name="rate" type="number" step="0.01" min={0} defaultValue={line.rate ?? ""} className={cell} /></label>
      {line.unit !== "shift" && (
        <label className="text-muted">Hours <input name="hours" type="number" step="0.01" min={0} max={24} defaultValue={line.hours ?? ""} className={cell} /></label>
      )}
      <label className="text-muted" title="Round trip: home to the photo day and back">Miles <input name="miles" type="number" step="0.1" min={0} defaultValue={line.miles} className={cell} /></label>
      <label className="text-muted" title="A flat mileage amount. When filled in, it is paid instead of the miles.">or mileage $ <input name="mileage_amount" type="number" step="0.01" min={0} defaultValue={line.mileage_amount ?? ""} className={cell} /></label>
      <label className="text-muted">Adjust $ <input name="adjustment" type="number" step="0.01" defaultValue={line.adjustment} className={cell} /></label>
      <input name="note" defaultValue={isSystemNote(line.note) ? "" : (line.note ?? "")} placeholder="Reason for any change" maxLength={500} className="w-48 rounded-md border border-line bg-surface-2 px-2 py-1 text-sm" />
      <button disabled={pending} className="rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-60">
        {pending ? "Saving…" : "Save"}
      </button>
      {state && !state.ok && <p role="alert" className="basis-full text-sm text-risk">{state.message}</p>}
    </form>
  );
}

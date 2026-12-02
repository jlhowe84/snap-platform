"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { saveSupportFiling, type SupportFilingState } from "./actions";

export function SupportFilingForm({ categories, autoFile, orderUrl }: { categories: string[]; autoFile: boolean; orderUrl: string }) {
  const [state, action, pending] = useActionState<SupportFilingState, FormData>(saveSupportFiling, null);
  useToast(state);
  return (
    <form action={action} className="space-y-4 text-sm">
      <p className="text-muted">
        Each customer conversation is read once when it arrives. The assistant picks what it is about from this list, notes how the writer sounds
        and finds the order numbers they wrote. Anyone on the desk can change the pick, and a person&apos;s choice is never changed back. It uses the
        Ask SNAP spending cap and stops with the pause switch.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-medium">What a conversation can be about</span>
        <textarea
          name="categories"
          rows={Math.max(6, categories.length + 1)}
          defaultValue={categories.join("\n")}
          className="rounded-lg border border-line bg-surface px-3 py-2"
        />
        <span className="text-xs text-muted">One per line. Reports count conversations by these, so change the list rarely.</span>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="auto_file" defaultChecked={autoFile} className="h-4 w-4" />
        <span className="font-medium">File new conversations automatically</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Link to an order</span>
        <input
          name="order_url"
          type="url"
          defaultValue={orderUrl}
          placeholder="https://…/{order}"
          autoComplete="off"
          className="rounded-lg border border-line bg-surface px-3 py-2"
        />
        <span className="text-xs text-muted">
          Optional. Paste the address of an order&apos;s page in Captura with {"{order}"} in place of the order number, and order numbers on a
          conversation become links to it.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        {state && <p role="status" className={state.ok ? "text-sm text-ok" : "text-sm text-risk"}>{state.message}</p>}
      </div>
    </form>
  );
}

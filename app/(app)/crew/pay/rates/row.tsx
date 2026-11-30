"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import type { PayState } from "../../actions";

const POSITIONS = ["photographer", "poser", "coordinator", "photo_attendant"] as const;

/** One person's hourly rates, edited in place. */
export function RateRow({
  name,
  href,
  level,
  rates,
  off,
  changed,
  save,
}: {
  name: string;
  href: string;
  level: number | null;
  rates: Record<string, number | null>;
  off: Record<string, boolean>;
  changed: string | null;
  save: (prev: PayState, form: FormData) => Promise<PayState>;
}) {
  const [state, action, pending] = useActionState<PayState, FormData>(save, null);
  useToast(state);
  return (
    <tr className="align-middle">
      <td className="px-3 py-2">
        <a href={href} className="font-medium hover:text-accent">{name}</a>
        <p className="text-xs text-muted">{level ? `Level ${level}` : "No level"}{changed ? ` · ${changed}` : ""}</p>
      </td>
      {POSITIONS.map((p) => (
        <td key={p} className="px-2 py-2">
          <input
            form={`rates-${href}`}
            name={p}
            type="number"
            step="0.01"
            min={0}
            defaultValue={rates[p] ?? ""}
            aria-label={`${name} ${p.replace("_", " ")} rate`}
            title={off[p] ? "Has a rate but this position is not ticked on their crew page" : undefined}
            className={`w-20 rounded-md border bg-surface-2 px-2 py-1 text-sm ${off[p] ? "border-warn" : "border-line"}`}
          />
        </td>
      ))}
      <td className="px-3 py-2 text-right">
        <form id={`rates-${href}`} action={action}>
          <button disabled={pending} className="rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-60">
            {pending ? "Saving…" : "Save"}
          </button>
        </form>
      </td>
    </tr>
  );
}

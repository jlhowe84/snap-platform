"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { saveBriefSettings, type BriefSettingsState } from "./brief-actions";

type Style = { key: string; name: string; hint: string };
type Model = { id: string; label: string };

export function BriefSettingsForm({
  enabled,
  style,
  direction,
  model,
  styles,
  models,
  maxDirection,
}: {
  enabled: boolean;
  style: string;
  direction: string;
  model: string;
  styles: Style[];
  models: Model[];
  maxDirection: number;
}) {
  const [state, action, pending] = useActionState<BriefSettingsState, FormData>(saveBriefSettings, null);
  useToast(state);
  return (
    <form action={action} className="space-y-5 text-sm">
      <p className="text-muted">
        Each morning at about 6:00 the assistant writes a short post at the top of Owner home: what needs you, the week&apos;s photo days, orders,
        support and production, each with a link. It is written from the platform&apos;s own figures, is seen by owners and admins only, and is
        never emailed or sent anywhere. It uses the Ask SNAP spending cap.
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="h-4 w-4" />
        <span className="font-medium">Write a brief every morning</span>
      </label>

      <fieldset className="space-y-2">
        <legend className="font-medium">Style</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {styles.map((s) => (
            <label key={s.key} className="flex cursor-pointer gap-3 rounded-lg border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-accent/10">
              <input type="radio" name="style" value={s.key} defaultChecked={s.key === style} className="mt-0.5 h-4 w-4" />
              <span>
                <span className="block font-medium">{s.name}</span>
                <span className="block text-xs text-muted">{s.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="font-medium">Write it like this</span>
        <textarea
          name="direction"
          rows={3}
          maxLength={maxDirection}
          defaultValue={direction}
          placeholder="For example: Open with the money. Keep it dry and a little funny. Call me Josh. End with a one-line pep talk."
          className="rounded-lg border border-line bg-surface px-3 py-2"
        />
        <span className="text-xs text-muted">
          Your own note on voice and format, added on top of the style. It can change how the brief reads, never its figures or links.
        </span>
      </label>

      <label className="flex flex-col gap-1 sm:max-w-sm">
        <span className="font-medium">Written by</span>
        <select name="model" defaultValue={model} className="rounded-lg border border-line bg-surface px-3 py-2">
          <option value="">The assistant&apos;s usual model</option>
          {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <span className="text-xs text-muted">A stronger writer costs more per brief. Each brief shows what it cost.</span>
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

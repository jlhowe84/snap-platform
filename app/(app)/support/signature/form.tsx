"use client";

import { useActionState } from "react";
import { RichText } from "@/components/rich-text";
import { useToast } from "@/components/toast";
import { saveSignature, type SupportState } from "../actions";

export function SignatureForm({ personId, current }: { personId: string; current: string }) {
  const [state, action, pending] = useActionState<SupportState, FormData>(saveSignature.bind(null, personId), null);
  useToast(state);
  return (
    <form action={action} className="space-y-3">
      <RichText name="signature" label="Signature" rows={6} initialHtml={current} />
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Saving…" : "Save signature"}
        </button>
        {state && <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>{state.message}</p>}
      </div>
    </form>
  );
}

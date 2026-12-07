"use client";

import { useActionState } from "react";
import { useToast } from "@/components/toast";
import { saveTextPolicyLinks, saveTextTestGroup, saveTextTestNumber, type TextLinksState, type TextNumberState } from "./actions";

export type TextsStatus = {
  enabled: boolean;
  testMode: boolean;
  testNumber: string;
  /** The test group's numbers, one per line. */
  testGroup: string;
  keysSet: boolean;
  webhookUrl: string;
  policies: { name: "privacy" | "terms"; label: string; url: string; text: string }[];
  counts: { logged: number; sent: number; skipped: number; failed: number };
};

const row = "flex items-center justify-between gap-3 py-2";

export function CrewTexts({ status }: { status: TextsStatus }) {
  const [saved, save, saving] = useActionState<TextNumberState, FormData>(saveTextTestNumber, null);
  useToast(saved);
  const [groupSaved, saveGroup, savingGroup] = useActionState<TextNumberState, FormData>(saveTextTestGroup, null);
  useToast(groupSaved);
  const [linksSaved, saveLinks, savingLinks] = useActionState<TextLinksState, FormData>(saveTextPolicyLinks, null);
  useToast(linksSaved);
  const c = status.counts;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">
        Shift texts go only to crew who said yes on their shifts page. Each text is logged first; it is sent only when texts are switched on and the
        carrier keys are set. In test mode every text goes to the test number instead.
      </p>
      <dl className="divide-y divide-line">
        <div className={row}>
          <dt>Sending</dt>
          <dd>{status.enabled ? "On" : "Off (texts are logged, not sent)"}</dd>
        </div>
        <div className={row}>
          <dt>Carrier keys (Twilio)</dt>
          <dd>{status.keysSet ? "Set" : "Not set in Vercel"}</dd>
        </div>
        <div className={row}>
          <dt>Mode</dt>
          <dd>{status.testMode ? `Test: to ${status.testNumber || "no number yet"}` : "Live: to each crew member"}</dd>
        </div>
        <div className={row}>
          <dt>Last 30 days</dt>
          <dd>
            {c.logged} waiting, {c.sent} sent, {c.skipped} skipped, {c.failed} failed
          </dd>
        </div>
      </dl>
      <form action={save} className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">Test number</span>
          <input
            name="number"
            type="tel"
            defaultValue={status.testNumber}
            placeholder="(215) 555-0142"
            className="min-h-12 w-full max-w-xs rounded-lg border border-line bg-surface px-3 py-2 text-base md:min-h-0 md:text-sm"
          />
        </label>
        <button disabled={saving} className="min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 md:min-h-0">
          {saving ? "Saving…" : "Save test number"}
        </button>
      </form>
      {saved && <p role="status" className={saved.ok ? "text-ok" : "text-risk"}>{saved.message}</p>}
      <form action={saveGroup} className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">Test group numbers</span>
          <textarea
            name="numbers"
            rows={3}
            defaultValue={status.testGroup}
            placeholder={"(215) 555-0142\n(215) 555-0143"}
            className="w-full max-w-xs rounded-lg border border-line bg-surface px-3 py-2 text-base md:text-sm"
          />
          <span className="mt-1 block text-xs text-muted">
            In test mode a photo day&apos;s group text goes to these phones in place of the crew. One number per line; two or more make a real group.
          </span>
        </label>
        <button disabled={savingGroup} className="min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 md:min-h-0">
          {savingGroup ? "Saving…" : "Save test group"}
        </button>
      </form>
      {groupSaved && <p role="status" className={groupSaved.ok ? "text-ok" : "text-risk"}>{groupSaved.message}</p>}
      <form action={saveLinks} className="space-y-3">
        <p className="text-muted">
          Crew can open these two pages beside the consent box on their shifts page. Keep the wording the same as the public page, since carriers
          expect both pages to be public.
        </p>
        {status.policies.map((p) => (
          <fieldset key={p.name} className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">{p.label} page address</span>
              <input
                name={`${p.name}_url`}
                type="url"
                defaultValue={p.url}
                placeholder="https://"
                maxLength={300}
                className="min-h-12 w-full max-w-xl rounded-lg border border-line bg-surface px-3 py-2 text-base md:min-h-0 md:text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted">{p.label} wording</span>
              <textarea
                name={`${p.name}_text`}
                defaultValue={p.text}
                rows={6}
                className="w-full max-w-xl rounded-lg border border-line bg-surface px-3 py-2 text-base md:text-sm"
              />
            </label>
          </fieldset>
        ))}
        <button disabled={savingLinks} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent disabled:opacity-60 md:min-h-0">
          {savingLinks ? "Saving…" : "Save pages"}
        </button>
        {linksSaved && <p role="status" className={linksSaved.ok ? "text-ok" : "text-risk"}>{linksSaved.message}</p>}
      </form>
      <p className="text-muted">
        For STOP and START replies, set the Messaging Service&apos;s incoming message address in Twilio to:
        <span className="mt-1 block select-all break-all rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-xs">{status.webhookUrl}</span>
      </p>
    </div>
  );
}

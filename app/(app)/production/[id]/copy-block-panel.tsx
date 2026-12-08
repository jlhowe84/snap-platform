"use client";

import { useActionState, useState } from "react";
import { useToast } from "@/components/toast";
import { saveCouponDetails, type CouponDetailsState } from "../actions";

export type CopyBlockData = {
  name: string;
  /** The block filled in for this job, as far as the job can answer. */
  text: string;
  html: boolean;
  /** What the job still lacks, in plain words. */
  missing: string[];
  /** Whether the block uses the coupon code or its expiry date. */
  usesCoupon: boolean;
  coupon: string | null;
  expiresOn: string | null;
  /** The expiry date written out, when one is saved. */
  expiresLong: string | null;
  /** The date offered when none is saved: so many days from today. */
  suggestedOn: string;
  suggestedLong: string;
  suggestedDays: number;
};

const field = "rounded-lg border border-line bg-bg px-3 py-2 text-base focus:border-accent focus:outline-none sm:text-sm";
const small = "min-h-12 rounded-lg border border-line px-3 text-xs hover:border-accent hover:text-accent disabled:opacity-60 sm:min-h-0 sm:py-1.5";

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (what: string, value: string) =>
    navigator.clipboard.writeText(value).then(
      () => {
        setCopied(what);
        setTimeout(() => setCopied((c) => (c === what ? null : c)), 2500);
      },
      () => setCopied(null),
    );
  return { copied, copy };
}

/**
 * A copy block under a production step: the wording from Settings filled in
 * for this job, with the coupon code and its expiry date beside it. It folds
 * away; an open step starts unfolded. Nothing is copied while a fill-in is
 * still empty, so a half-filled message cannot be pasted by mistake.
 */
export function CopyBlockPanel({ jobId, data, open, canWork }: { jobId: string; data: CopyBlockData; open: boolean; canWork: boolean }) {
  const { copied, copy } = useCopy();
  const [preview, setPreview] = useState(false);
  const [state, action, saving] = useActionState<CouponDetailsState, FormData>(saveCouponDetails.bind(null, jobId), null);
  useToast(state);
  const ready = data.missing.length === 0;

  return (
    <details open={open} className="mt-3 rounded-lg border border-line bg-bg/40">
      <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:min-h-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">{data.name}</span>
        {ready ? (
          <span className="rounded-full border border-ok/40 px-2 py-0.5 text-xs text-ok">Ready to copy</span>
        ) : (
          <span className="rounded-full border border-warn/40 px-2 py-0.5 text-xs text-warn">Needs {data.missing.join(" and ")}</span>
        )}
      </summary>
      <div className="space-y-3 border-t border-line p-3">
        {data.usesCoupon && (
          <>
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted">Coupon code</dt>
                <dd className="flex items-center gap-2">
                  {data.coupon ? (
                    <>
                      <span className="font-mono text-base font-semibold">{data.coupon}</span>
                      <button type="button" onClick={() => copy("code", data.coupon!)} className={small}>
                        {copied === "code" ? "Copied" : "Copy"}
                      </button>
                    </>
                  ) : (
                    <span className="text-warn">Not set</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Expires</dt>
                <dd>{data.expiresLong ?? <span className="text-warn">Not set</span>}</dd>
              </div>
            </dl>
            {canWork && (
              <>
                {!data.expiresOn && (
                  <form action={action} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="coupon" value={data.coupon ?? ""} />
                    <input type="hidden" name="expires_on" value={data.suggestedOn} />
                    <button disabled={saving} className="min-h-12 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0 sm:py-2">
                      Set expiry to {data.suggestedLong}
                    </button>
                    <span className="text-xs text-muted">
                      {data.suggestedDays} {data.suggestedDays === 1 ? "day" : "days"} from today
                    </span>
                  </form>
                )}
                <details open={!data.coupon}>
                  <summary className="inline-flex min-h-12 cursor-pointer items-center text-xs text-muted hover:text-accent sm:min-h-0">Change the code or the date</summary>
                  <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-xs text-muted">
                      Coupon code
                      <input name="coupon" defaultValue={data.coupon ?? ""} maxLength={40} className={`${field} w-40 font-mono uppercase`} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted">
                      Expires
                      <input name="expires_on" type="date" defaultValue={data.expiresOn ?? ""} className={field} />
                    </label>
                    <button disabled={saving} className={small + " sm:py-2"}>
                      {saving ? "Saving…" : "Save"}
                    </button>
                  </form>
                </details>
              </>
            )}
          </>
        )}

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">{data.html ? "HTML to paste" : "Text to paste"}</p>
            <div className="flex flex-wrap gap-2">
              {data.html && (
                <button type="button" onClick={() => setPreview((p) => !p)} aria-pressed={preview} className={small}>
                  {preview ? "Show the code" : "Preview"}
                </button>
              )}
              <button
                type="button"
                disabled={!ready}
                onClick={() => copy("block", data.text)}
                className="min-h-12 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50 sm:min-h-0 sm:py-1.5"
              >
                {copied === "block" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
          {preview && data.html ? (
            // The block is the company's own wording, but it is still shown in a
            // sealed frame: no scripts, no access to this page.
            <iframe title={`${data.name} preview`} sandbox="" srcDoc={data.text} className="h-64 w-full rounded border border-line bg-white" />
          ) : (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-bg px-3 py-2 font-mono text-xs">{data.text}</pre>
          )}
          {!ready && <p className="mt-1 text-xs text-warn">Add {data.missing.join(" and ")} above, then copy.</p>}
          <p role="status" aria-live="polite" className="sr-only">
            {copied ? "Copied" : ""}
          </p>
        </div>
      </div>
    </details>
  );
}

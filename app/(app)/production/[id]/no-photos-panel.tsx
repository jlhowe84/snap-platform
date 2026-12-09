import Link from "next/link";
import { Pill } from "@/components/ui";
import type { OfferState } from "@/lib/production/offer-state";
import { CaseList, type CaseRow } from "../no-photos/case-list";
import { CheckNoPhotos } from "../no-photos/forms";

export type NoPhotosData = {
  /** Whether the job has a Captura gallery to read. */
  hasGallery: boolean;
  cases: CaseRow[];
  offers: OfferState;
  /** When the check last listed anything, already formatted. */
  lastCheck: string | null;
};

/**
 * The "prepay orders with no photos" check, under the step it belongs to:
 * the same button and list as on the job page.
 */
export function NoPhotosPanel({ jobId, data, canWork }: { jobId: string; data: NoPhotosData; canWork: boolean }) {
  const open = data.cases.filter((c) => !c.cleared_at).length;
  return (
    <section className="mt-2 rounded-lg border border-line bg-bg p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Prepay orders with no photos
          {data.cases.length > 0 && <Pill tone={open ? "warn" : "ok"}>{open ? `${open} open` : "None open"}</Pill>}
        </h3>
        <Link href="/production/no-photos" className="text-xs text-accent hover:underline">
          All jobs
        </Link>
      </div>
      {data.hasGallery ? (
        <>
          <p className="my-2 text-xs text-muted">
            Once the images are assigned, the check reads the gallery in Captura and lists every prepay order whose player has no photos. It sends nothing; a
            makeup offer you draft here waits in the approval queue.
            {data.lastCheck ? ` Last listed ${data.lastCheck}.` : ""}
          </p>
          {canWork && <CheckNoPhotos jobId={jobId} checkedBefore={data.cases.length > 0} />}
          {data.cases.length > 0 && (
            <div className="mt-2">
              <CaseList cases={data.cases} offers={data.offers} />
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs text-muted">
          This job has no Captura gallery number yet, so there is nothing to check.{" "}
          <Link href={`/jobs/${jobId}`} className="text-accent hover:underline">
            Add it under Links on the job page
          </Link>
          .
        </p>
      )}
    </section>
  );
}

import Link from "next/link";
import { cx } from "@/components/ui";
import { countState, filesOf, summarize } from "@/lib/production/comp-board";

export type CompPanelData = {
  teams: { name: string; expected: number | null; cutouts: number | null; files: unknown; done_at: string | null }[];
  folderAt: string | null;
  unmatched: unknown;
  /** Proofs sent for this job, by state. */
  proofs?: { waiting: number; quiet: number; changes: number; approved: number };
};

/**
 * The Teams board in short, shown under the Team composites step: how many
 * teams are done, which counts do not match, and the way in to the board.
 * The step itself is finished by a person, once every team is ticked.
 */
export function CompPanel({ jobId, data, when }: { jobId: string; data: CompPanelData; when: (iso: string) => string }) {
  const s = summarize(data.teams);
  const off = data.teams
    .map((t) => ({ name: t.name, c: countState(t.expected, t.cutouts) }))
    .filter((t) => t.c.state === "more" || t.c.state === "fewer");
  const stray = filesOf(data.unmatched).length;
  const open = (
    <Link href={`/production/${jobId}/teams`} className="inline-flex min-h-12 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-2">
      Open Teams board
    </Link>
  );
  if (!s.teams) {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg/40 p-3">
        <p className="text-xs text-muted">No teams yet. The board fills from Captura and from the TEAMS folder on the NAS.</p>
        {open}
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-lg border border-line bg-bg/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-2">
          <Figure value={`${s.done} / ${s.teams}`} label="Teams done" />
          <Figure value={String(s.saved)} label="Composites saved" />
          <Figure value={String(s.toCheck)} label="Counts to check" warn={s.toCheck > 0} />
        </dl>
        {open}
      </div>
      {off.length > 0 && (
        <p className="mt-2 text-xs text-warn">
          {off.slice(0, 6).map((t) => `${t.name}: ${t.c.label.toLowerCase()}`).join(" · ")}
          {off.length > 6 ? ` · and ${off.length - 6} more` : ""}
        </p>
      )}
      <p className="mt-1 text-xs text-muted">
        {stray > 0 ? `${stray} ${stray === 1 ? "file" : "files"} in TEAMS/JPEG ${stray === 1 ? "matches" : "match"} no team · ` : ""}
        {data.folderAt ? `Folder checked by the iMac ${when(data.folderAt)}` : "The iMac has not listed the TEAMS folder yet"}
      </p>
      {data.proofs && data.proofs.waiting + data.proofs.changes + data.proofs.approved > 0 && (
        <p className={cx("mt-1 text-xs", data.proofs.changes || data.proofs.quiet ? "text-warn" : "text-muted")}>
          Proofs:{" "}
          {[
            data.proofs.changes ? `${data.proofs.changes} with changes requested` : "",
            data.proofs.waiting ? `${data.proofs.waiting} waiting for an answer${data.proofs.quiet ? ` (${data.proofs.quiet} quiet too long)` : ""}` : "",
            data.proofs.approved ? `${data.proofs.approved} approved` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {s.done === s.teams && <p className="mt-2 text-xs text-ok">Every team is ticked. Finish this step when you are ready.</p>}
    </div>
  );
}

function Figure({ value, label, warn }: { value: string; label: string; warn?: boolean }) {
  return (
    <div>
      <dd className={cx("font-display text-xl font-semibold", warn && "text-warn")}>{value}</dd>
      <dt className="text-xs text-muted">{label}</dt>
    </div>
  );
}

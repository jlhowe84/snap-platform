import { Pill, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { openCounts, QA_KIND_LABEL, QA_SEVERITIES, QA_SEVERITY_LABEL, sheetPath, type QaKind } from "@/lib/helper/qa";
import { setFindingResolved } from "../actions";
import { TeamCheck } from "./team-check";

export type TeamQaCheck = { folder: string; teams: number; cutouts: number; renamed: number; sheets: number | null; sheets_problem: string | null; checked_at: string };
export type TeamQaFinding = { id: string; source: string; severity: string; kind: string; team: string; detail: string; resolved_at: string | null; resolved_by: string | null };

const SOURCE_LABEL: Record<string, string> = { visual: "Visual check", person: "Added by hand" };
const tick = "min-h-12 shrink-0 rounded-lg border border-line px-3 text-xs text-muted hover:border-accent hover:text-accent sm:min-h-0 sm:py-1";

/**
 * What the iMac helper found in the job's team cut-out folders, shown under
 * the QA step. The step itself is still ticked by a person, after going
 * through this list.
 */
export function TeamQa({
  jobId,
  check,
  findings,
  nameOf,
  when,
  canWork,
  timeZone,
}: {
  jobId: string;
  check: TeamQaCheck | null;
  findings: TeamQaFinding[];
  nameOf: Map<string, string>;
  when: (iso: string) => string;
  canWork: boolean;
  timeZone: string;
}) {
  if (!check) {
    return (
      <>
        <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          The iMac helper checks the team folders once the cut-outs are in TEAMS/PNG on the NAS and have stopped changing. Nothing from it yet.
        </p>
        <TeamCheck jobId={jobId} timeZone={timeZone} canWork={canWork} />
      </>
    );
  }
  const open = openCounts(findings);
  return (
    <div className="mt-3 rounded-lg border border-line bg-bg/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Team folder check</p>
        {open.fix > 0 && <Pill tone="risk">{open.fix} to fix</Pill>}
        {open.check > 0 && <Pill tone="warn">{open.check} to check</Pill>}
        {open.fix + open.check === 0 && <Pill tone="ok">Nothing left to fix</Pill>}
      </div>
      <p className="mt-1.5 text-xs text-muted">
        {check.cutouts.toLocaleString("en-US")} cut-outs in {check.teams} {check.teams === 1 ? "team" : "teams"} · checked {when(check.checked_at)}
        {check.renamed > 0 ? ` · ${check.renamed} coach ${check.renamed === 1 ? "file" : "files"} renamed with TOP_` : " · no coach files needed TOP_"}
      </p>
      <p className="mt-1 text-xs text-muted">
        {check.sheets ? (
          <>
            Contact sheet ({check.sheets} {check.sheets === 1 ? "page" : "pages"}) on the NAS: <code className="break-all text-text">{sheetPath(check.folder)}</code>
          </>
        ) : (
          (check.sheets_problem ?? "The contact sheet is not made yet.")
        )}
      </p>
      {findings.length === 0 && <p className="mt-3 text-sm">The file names show nothing to look into. Jersey, uniform and age still need a look at the contact sheet.</p>}
      {QA_SEVERITIES.map((sev) => {
        const rows = findings.filter((f) => f.severity === sev);
        if (!rows.length) return null;
        return (
          <section key={sev} className="mt-3">
            <h3 className={cx("text-xs font-semibold", sev === "fix" ? "text-risk" : sev === "check" ? "text-warn" : "text-muted")}>{QA_SEVERITY_LABEL[sev]}</h3>
            <ul className="mt-1 divide-y divide-line">
              {rows.map((f) => (
                <li key={f.id} className="flex items-start gap-3 py-2">
                  <div className={cx("min-w-0 flex-1 text-sm", f.resolved_at && "text-muted line-through decoration-line")}>
                    <p>
                      {f.team && <span className="font-medium">{f.team}: </span>}
                      <span className="break-words">{f.detail}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted no-underline">
                      {QA_KIND_LABEL[f.kind as QaKind] ?? SOURCE_LABEL[f.source] ?? "Note"}
                      {f.resolved_at ? ` · dealt with by ${f.resolved_by ? (nameOf.get(f.resolved_by) ?? "someone") : "someone"}, ${when(f.resolved_at)}` : ""}
                    </p>
                  </div>
                  {canWork && (
                    <form action={setFindingResolved.bind(null, jobId, f.id, !f.resolved_at)}>
                      <SubmitButton className={tick}>{f.resolved_at ? "Put back" : "Dealt with"}</SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="mt-3 text-xs text-muted">
        Fix duplicates and wrong types in Workflow, then export the team again. The helper checks the folders again when the files change, and drops what no longer holds.
      </p>
      <TeamCheck jobId={jobId} timeZone={timeZone} canWork={canWork} />
    </div>
  );
}

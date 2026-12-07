// Team folder QA: what the iMac helper may report about a job's TEAMS/PNG
// folders, how serious each kind of finding is, and the words for the board
// and the job view. No network and no database here; tested on its own.
//
// The helper sends team and person names taken from the cut-out file names
// (Josh, 2026-12-07: the issue list lives on the platform, the images and
// the contact sheet stay on the NAS).

import { z } from "zod";

export const QA_SEVERITIES = ["fix", "check", "note"] as const;
export type QaSeverity = (typeof QA_SEVERITIES)[number];

/** Every kind the helper sends, with how it is filed. */
export const QA_KINDS = {
  duplicate: "fix",
  in_two_teams: "fix",
  typed_wrong: "fix",
  unparsed: "fix",
  rename_skipped: "check",
  small: "check",
  empty: "check",
  coach_two_teams: "note",
} as const satisfies Record<string, QaSeverity>;
export type QaKind = keyof typeof QA_KINDS;

export const QA_KIND_LABEL: Record<QaKind, string> = {
  duplicate: "Same person twice in a team",
  in_two_teams: "Player in more than one team",
  typed_wrong: "Coach typed as a player in Workflow",
  unparsed: "File name does not follow Last-First-type-frame",
  rename_skipped: "Coach file not renamed",
  small: "Very small team",
  empty: "Empty team folder",
  coach_two_teams: "Coach on more than one team (usually fine)",
};

export const QA_SEVERITY_LABEL: Record<QaSeverity, string> = {
  fix: "Fix before composites",
  check: "Check",
  note: "Notes",
};

const Count = z.number().int().min(0).max(1_000_000);
const FolderName = z.string().min(1).max(200).refine((s) => !/[/:]/.test(s) && !s.startsWith("."), "not a folder name");

export const HelperQaReport = z.object({
  version: z.string().max(40),
  job: z.object({
    id: z.uuid(),
    folder: FolderName,
    teams: Count,
    cutouts: Count,
    /** Coach files given TOP_ in this check. */
    renamed: Count,
    findings: z
      .array(
        z.object({
          kind: z.enum(Object.keys(QA_KINDS) as [QaKind, ...QaKind[]]),
          team: z.string().max(200).default(""),
          detail: z.string().trim().min(1).max(500),
        }),
      )
      .max(1000),
    /** Pages in the contact sheet; left out when this report is not about the sheet. */
    sheets: Count.nullable().optional(),
    sheets_problem: z.string().max(400).nullable().optional(),
  }),
});
export type HelperQaReport = z.infer<typeof HelperQaReport>;

export type FindingRow = { kind: string; team: string; detail: string; severity: QaSeverity };

/** The helper's findings as rows, one per (kind, team, detail). */
export function findingRows(findings: HelperQaReport["job"]["findings"]): FindingRow[] {
  const seen = new Set<string>();
  const out: FindingRow[] = [];
  for (const f of findings) {
    const key = findingKey(f);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: f.kind, team: f.team, detail: f.detail, severity: QA_KINDS[f.kind] });
  }
  return out;
}

export function findingKey(f: { kind: string; team: string; detail: string }) {
  return JSON.stringify([f.kind, f.team, f.detail]);
}

export type QaCounts = Record<QaSeverity, number>;

/** How many findings are still open, by how serious. */
export function openCounts(findings: { severity: string; resolved_at: string | null }[]): QaCounts {
  const n: QaCounts = { fix: 0, check: 0, note: 0 };
  for (const f of findings) if (!f.resolved_at && f.severity in n) n[f.severity as QaSeverity]++;
  return n;
}

/** "QA: 3 to fix, 2 to check" for a board card; null when the helper has not checked the job. */
export function qaLine(checked: boolean, n: QaCounts): string | null {
  if (!checked) return null;
  const parts = [n.fix ? `${n.fix} to fix` : null, n.check ? `${n.check} to check` : null].filter(Boolean);
  return parts.length ? `QA: ${parts.join(", ")}` : "QA: nothing to fix";
}

/** The contact sheet's place on the NAS, for a person to open in Finder. */
export function sheetPath(folder: string) {
  return `SNAP Photo/PHOTOS/${folder}/TEAMS/QA/Team cut-out contact sheet.pdf`;
}

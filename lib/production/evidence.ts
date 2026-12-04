// Production steps that tick themselves: the rules a step can carry and the
// words for them. The database does the ticking (migration
// 20261204213000); this file only names the rules and reads what was stored.

export const EVIDENCE_KINDS = ["import_done", "nas_copy_done"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** For the choice in Settings: "Ticks itself when ..." */
export const EVIDENCE_WHEN: Record<EvidenceKind, string> = {
  import_done: "the iMac helper sees the photos imported",
  nas_copy_done: "the iMac helper sees the copy on the NAS",
};

export function evidenceKind(rule: unknown): EvidenceKind | null {
  const kind = rule && typeof rule === "object" && !Array.isArray(rule) ? (rule as Record<string, unknown>).kind : null;
  return (EVIDENCE_KINDS as readonly unknown[]).includes(kind) ? (kind as EvidenceKind) : null;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** What a step was ticked on, from the task's stored evidence. Null when there is nothing to say. */
export function tickedOn(evidence: unknown): string | null {
  const kind = evidenceKind(evidence);
  if (!kind) return null;
  const e = evidence as Record<string, unknown>;
  const images = count(e.images);
  const n = images === null ? null : `${images.toLocaleString("en-US")} ${images === 1 ? "image" : "images"}`;
  if (kind === "import_done") {
    const parts = count(e.parts);
    if (!n) return "The iMac helper saw the import finished";
    return parts ? `${n} from ${parts} ${parts === 1 ? "card" : "cards"} in PHOTO IMPORT` : `${n} in PHOTO IMPORT`;
  }
  return n ? `${n} on the NAS, matching the import` : "The iMac helper saw the copy on the NAS";
}

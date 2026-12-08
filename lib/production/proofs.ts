import { z } from "zod";

// Composite proofs, the parts with no server in them: what state a proof is
// in, what the recipient may send back, and how a proof reads on the board.

export const PROOF_LINK_DAYS_SETTING = "production.proof_link_days";
export const PROOF_LINK_DAYS = 14;
export const PROOF_QUIET_DAYS_SETTING = "production.proof_quiet_days";
export const PROOF_QUIET_DAYS = 3;
export const PROOF_MAX_ITEMS = 30;

export type ProofState = "open" | "approved" | "changes" | "revoked" | "expired";

export type ProofFacts = { expires_at: string; revoked_at: string | null; decision: string | null };

/** An answer stands even after the link ends; a closed or ended link with no answer is just that. */
export function proofState(p: ProofFacts, now: Date = new Date()): ProofState {
  if (p.decision === "approved" || p.decision === "changes") return p.decision;
  if (p.revoked_at) return "revoked";
  if (Date.parse(p.expires_at) <= now.getTime()) return "expired";
  return "open";
}

/** The recipient can still look and answer. */
export function proofCanAnswer(p: ProofFacts, now: Date = new Date()) {
  return proofState(p, now) === "open";
}

/** The link still shows the pictures: until it ends or is closed, answered or not. */
export function proofCanView(p: ProofFacts, now: Date = new Date()) {
  return !p.revoked_at && Date.parse(p.expires_at) > now.getTime();
}

/** Sent, not answered, and quiet for longer than the setting: worth a nudge. */
export function proofIsQuiet(p: ProofFacts & { sent_at: string; emailed_test?: boolean }, quietDays: number, now: Date = new Date()) {
  return proofState(p, now) === "open" && !p.emailed_test && now.getTime() - Date.parse(p.sent_at) > quietDays * 86_400_000;
}

export const PROOF_STATE_LABEL: Record<ProofState, string> = {
  open: "Waiting for an answer",
  approved: "Approved",
  changes: "Changes requested",
  revoked: "Link closed",
  expired: "Link ended, no answer",
};

export type ProofRosterName = { name: string; type: "player" | "coach" };

export function rosterOf(value: unknown): ProofRosterName[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    return typeof o.name === "string" && o.name ? [{ name: o.name, type: o.type === "coach" ? ("coach" as const) : ("player" as const) }] : [];
  });
}

/** What the person sending a proof types. */
export const ProofRequest = z.object({
  email: z.string().trim().toLowerCase().min(3).max(254),
  name: z.string().trim().max(200),
  message: z.string().trim().max(2000),
  teams: z.array(z.uuid()).min(1).max(PROOF_MAX_ITEMS),
});

/** What the recipient sends back. */
export const ProofAnswer = z.object({
  decision: z.enum(["approved", "changes"]),
  note: z.string().trim().max(4000),
  notes: z.record(z.uuid(), z.string().trim().max(2000)),
});

/** A whole number setting within bounds, else the default. */
export function daysSetting(value: unknown, fallback: number, max: number) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
}

/** "U10 Blue", "U10 Blue and U8 Green", "U10 Blue, U8 Green and 2 more". */
export function teamList(names: string[]) {
  const n = [...new Set(names)];
  if (n.length <= 1) return n[0] ?? "";
  if (n.length === 2) return `${n[0]} and ${n[1]}`;
  if (n.length === 3) return `${n[0]}, ${n[1]} and ${n[2]}`;
  return `${n[0]}, ${n[1]} and ${n.length - 2} more`;
}

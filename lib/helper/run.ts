// "Check the team folders now": a person asks, the iMac helper's one-minute
// run picks the request up, says it has started and says how it ended. This
// file is the part with no network and no database: what the helper may send,
// and what the page should say about a request. Tested on its own.

import { z } from "zod";

/** The first helper that looks for requests. Older ones never answer, so the button is not offered. */
export const RUN_MIN_VERSION = "1.6.0";
/** The helper looks every minute; after this long with no pick-up the page says so. */
export const RUN_SLOW_MINUTES = 3;
/** A request nobody picked up in this long is dropped, so a Mac that wakes hours later does not start a check nobody is waiting for. */
export const RUN_PICKUP_MINUTES = 30;
/** The helper stops its own check after 15 minutes; with no word after this long it is taken as lost. */
export const RUN_LOST_MINUTES = 20;
/** The helper looks every minute; quiet for this long means it is asleep, off or stopped. */
export const HELPER_QUIET_MINUTES = 10;

export const HelperRunStatus = z.object({
  version: z.string().max(40),
  id: z.uuid(),
  state: z.enum(["started", "finished", "failed"]),
  /** Counts and plain words only, as in the helper's log. */
  summary: z.string().trim().max(500).nullable().optional(),
});
export type HelperRunStatus = z.infer<typeof HelperRunStatus>;

export function versionAtLeast(version: string | null | undefined, min: string): boolean {
  const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map((n) => Number.parseInt(n, 10));
  if (!version || !/^\d+\.\d+/.test(version)) return false;
  const a = parts(version);
  const b = parts(min);
  for (let i = 0; i < 3; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}

export type RunRow = { state: string; requested_at: string; started_at: string | null; finished_at: string | null; summary: string | null };
export type HelperState = { last_seen_at: string | null; last_version: string | null; nas_mounted: boolean | null; nas_checked_at: string | null };

export type RunPhase = "none" | "waiting" | "slow" | "dropped" | "running" | "lost" | "finished" | "failed";

const MIN = 60_000;

/** Where a job's newest request stands. "live" means the page should keep asking for news. */
export function runPhase(run: RunRow | null, nowMs: number): { phase: RunPhase; live: boolean } {
  if (!run) return { phase: "none", live: false };
  if (run.state === "finished" || run.state === "failed") return { phase: run.state, live: false };
  if (run.state === "running") {
    const since = Date.parse(run.started_at ?? run.requested_at);
    return nowMs - since > RUN_LOST_MINUTES * MIN ? { phase: "lost", live: false } : { phase: "running", live: true };
  }
  const age = nowMs - Date.parse(run.requested_at);
  if (age > RUN_PICKUP_MINUTES * MIN) return { phase: "dropped", live: false };
  return { phase: age > RUN_SLOW_MINUTES * MIN ? "slow" : "waiting", live: true };
}

export type HelperTrouble = "not_connected" | "old_version" | "quiet" | "nas";

/**
 * Why a check may not happen, worst first. "nas" is only reported from a
 * recent look: an old "not mounted" says nothing about now.
 */
export function helperTrouble(helper: HelperState | null, nowMs: number): HelperTrouble[] {
  if (!helper || !helper.last_seen_at) return ["not_connected"];
  const out: HelperTrouble[] = [];
  if (!versionAtLeast(helper.last_version, RUN_MIN_VERSION)) out.push("old_version");
  const quiet = nowMs - Date.parse(helper.last_seen_at) > HELPER_QUIET_MINUTES * MIN;
  if (quiet) out.push("quiet");
  if (!quiet && helper.nas_mounted === false) out.push("nas");
  return out;
}

/** A person may ask when nothing is on its way and a helper that understands requests is connected. */
export function canAskForRun(run: RunRow | null, helper: HelperState | null, nowMs: number): boolean {
  const trouble = helperTrouble(helper, nowMs);
  return !runPhase(run, nowMs).live && !trouble.includes("not_connected") && !trouble.includes("old_version");
}

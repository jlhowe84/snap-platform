// Whether the background jobs that feed the platform are running. Pure: the
// page reads the facts and this decides what, if anything, is worth a line.
// Silent when all is well.

import { hoursBetween, waitLabel } from "@/lib/owner/view";

export type SyncFact = {
  key: string;
  /** What it is, in the office's words: "Support mail", "The order sync". */
  name: string;
  /** Where a person can look or press the button that runs it by hand. */
  href: string;
  /** Switched on in Settings. A sync that is off is never a problem. */
  on: boolean;
  lastSuccessAt: string | null;
  /** The last error, cleared by the next good run. */
  lastError: string | null;
  /** How many hours without a good run before it counts as stalled. */
  staleAfterHours: number;
};

export type Problem = { key: string; text: string; href: string };

/** The schedule each sync runs on, with room for one missed run or more. */
export const STALE_AFTER: Record<"gmail" | "captura" | "google_drive" | "notion_sync", number> = {
  gmail: 1, // every 10 minutes
  captura: 13, // four times a day
  google_drive: 3, // twice an hour
  notion_sync: 14, // five times between morning and evening
};

/** The settings that switch each background sync on, by the name its runs are recorded under. */
export const SYNCS: { key: keyof typeof STALE_AFTER; setting: string; name: string; href: string; officeOnly: boolean }[] = [
  { key: "gmail", setting: "support.sync_enabled", name: "Support mail", href: "/support", officeOnly: false },
  { key: "captura", setting: "orders.sync_enabled", name: "The order sync", href: "/orders", officeOnly: true },
  { key: "google_drive", setting: "lab.invoices_enabled", name: "Lab invoice pickup", href: "/lab", officeOnly: true },
  { key: "notion_sync", setting: "notion.sync_enabled", name: "The Notion job sync", href: "/jobs/notion", officeOnly: true },
];

export function syncProblems(facts: SyncFact[], now: Date): Problem[] {
  const out: Problem[] = [];
  for (const f of facts) {
    if (!f.on) continue;
    if (f.lastError) {
      out.push({ key: f.key, text: `${f.name} hit an error on its last run.`, href: f.href });
      continue;
    }
    if (!f.lastSuccessAt) {
      out.push({ key: f.key, text: `${f.name} is switched on but has not run yet.`, href: f.href });
      continue;
    }
    const hours = hoursBetween(f.lastSuccessAt, now);
    if (hours >= f.staleAfterHours) out.push({ key: f.key, text: `${f.name} last ran ${waitLabel(hours)} ago.`, href: f.href });
  }
  return out;
}

export type HelperFact = { name: string; lastSeenAt: string | null; photoImport?: unknown; nas?: unknown; problem?: unknown };

/** The iMac only reports while it is awake, so a quiet weekend is not a problem. */
export const HELPER_QUIET_HOURS = 72;
/** With a job waiting for its folder, six missed checks in a row is. */
export const HELPER_QUIET_MINUTES_WHEN_WAITING = 30;

export function helperProblems(devices: HelperFact[], now: Date, opts: { folderWaiting?: boolean } = {}): Problem[] {
  const out: Problem[] = [];
  for (const d of devices) {
    // A helper that was set up but never reported is still being installed.
    if (!d.lastSeenAt) continue;
    const hours = hoursBetween(d.lastSeenAt, now);
    const minutes = Math.max(0, Math.floor((now.getTime() - new Date(d.lastSeenAt).getTime()) / 60_000));
    if (hours >= HELPER_QUIET_HOURS) {
      out.push({ key: `helper:${d.name}`, text: `The helper on ${d.name} has not reported for ${waitLabel(hours)}.`, href: "/settings" });
    } else if (opts.folderWaiting && minutes >= HELPER_QUIET_MINUTES_WHEN_WAITING) {
      const wait = hours < 1 ? `${minutes} minutes` : waitLabel(hours);
      out.push({
        key: `helper:${d.name}`,
        text: `The helper on ${d.name} has not reported for ${wait}, and a job is waiting for its folder. Restart it on that computer.`,
        href: "/settings",
      });
    } else if (d.photoImport === false) {
      out.push({ key: `helper:${d.name}`, text: `The helper on ${d.name} cannot find the PHOTO IMPORT folder.`, href: "/settings" });
    } else if (d.nas === false) {
      out.push({ key: `helper:${d.name}`, text: `The helper on ${d.name} says the NAS is not mounted.`, href: "/settings" });
    } else if (typeof d.problem === "string" && d.problem.includes("was stopped after")) {
      // From helper 1.2.0: a check that got stuck and was ended.
      out.push({ key: `helper:${d.name}`, text: `The helper on ${d.name} got stuck: ${d.problem}.`, href: "/settings" });
    }
  }
  return out;
}

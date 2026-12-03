// Pure helpers for the owner home: what needs the owner first, and which
// coming photo days are at risk. Kept free of the database so they can be
// tested.

export type Need = { key: string; title: string; detail: string; href: string; weight: number };

/** The owner home shows at most three things that need the owner. */
export const MAX_NEEDS = 3;

/** The heaviest needs first, never more than three, and none with no weight. */
export function pickNeeds(candidates: Need[], max = MAX_NEEDS): Need[] {
  return candidates
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key))
    .slice(0, max);
}

export type NeedFacts = {
  /** The order sync's last error, if it has one. */
  syncError: boolean;
  /** The sync is switched on and has not run in its usual window. */
  syncStale: boolean;
  /** Whole hours since the sync last ran, or null if it never has. */
  syncHours: number | null;
  /** Photo days in the next 7 days with something missing, soonest worry first. */
  thisWeek: { name: string; dateLabel: string }[];
  drafts: number;
  draftHours: number;
  /** Open customer conversations, and how long the oldest has waited. */
  supportOpen: number;
  supportUnassigned: number;
  supportHours: number;
  labToCheck: number;
  lateTasks: number;
  openTasks: number;
  /** Where the list of days at risk lives, from the page showing the needs. */
  risksHref: string;
};

/** Everything that could need the owner, weighed. pickNeeds takes the top three. */
export function ownerNeeds(f: NeedFacts): Need[] {
  return [
    {
      key: "sync",
      title: f.syncError ? "The order sync hit an error" : "The order sync has not run lately",
      detail: f.syncError ? "Orders may be behind. Open Orders and press Check for new orders." : `Last run ${f.syncHours === null ? "never" : `${waitLabel(f.syncHours)} ago`}.`,
      href: "/orders",
      weight: f.syncError || f.syncStale ? 100 : 0,
    },
    {
      key: "week",
      title: `${f.thisWeek.length} photo day${f.thisWeek.length === 1 ? "" : "s"} this week with something missing`,
      detail: f.thisWeek.slice(0, 2).map((d) => `${d.name} (${d.dateLabel})`).join(", "),
      href: f.risksHref,
      weight: f.thisWeek.length ? 80 + f.thisWeek.length : 0,
    },
    {
      key: "drafts",
      title: `${f.drafts} draft${f.drafts === 1 ? "" : "s"} waiting for a decision`,
      detail: `The oldest has waited ${waitLabel(f.draftHours)}.`,
      href: "/queue",
      weight: f.drafts ? 40 + Math.min(30, Math.floor(f.draftHours / 24) * 5) : 0,
    },
    {
      key: "support",
      title: `Support: the oldest message has waited ${waitLabel(f.supportHours)}`,
      detail: `${f.supportOpen} open, ${f.supportUnassigned} with nobody assigned.`,
      href: "/support",
      weight: f.supportOpen && f.supportHours >= 24 ? 50 + Math.min(40, Math.floor(f.supportHours / 24) * 5) : 0,
    },
    {
      key: "lab",
      title: `${f.labToCheck} lab invoice${f.labToCheck === 1 ? "" : "s"} to check`,
      detail: "The reader could not make the numbers add up.",
      href: "/lab/invoices",
      weight: f.labToCheck ? 30 : 0,
    },
    {
      key: "tasks",
      title: `${f.lateTasks} task${f.lateTasks === 1 ? "" : "s"} past due`,
      detail: `${f.openTasks} open in all.`,
      href: "/tasks",
      weight: f.lateTasks ? 20 + Math.min(20, f.lateTasks) : 0,
    },
  ];
}

export type ReadyRow = { agreement_signed: boolean | null; planning_form: string | null; roster: string | null; schedule: string | null };

/** What a photo day still lacks, in the office's words. */
export function missingFor(r: ReadyRow | undefined): string[] {
  if (!r) return [];
  return [
    !r.agreement_signed && "agreement",
    r.planning_form !== "submitted" && "form",
    (!r.roster || r.roster === "not_received") && "roster",
    r.schedule !== "submitted" && r.schedule !== "complete" && "schedule",
  ].filter((x): x is string => !!x);
}

export type RiskDay = { id: string; jobId: string; name: string; date: string; daysOut: number; missing: string[]; crewOpen: number; noCrew: boolean };

/**
 * How worried to be about one coming photo day: more missing pieces and
 * fewer days left both raise it. Zero means nothing is missing.
 */
export function riskScore(d: Pick<RiskDay, "daysOut" | "missing" | "crewOpen" | "noCrew">): number {
  const gaps = d.missing.length + (d.noCrew ? 1 : 0) + (d.crewOpen > 0 ? 1 : 0);
  if (!gaps) return 0;
  const urgency = d.daysOut <= 3 ? 4 : d.daysOut <= 7 ? 3 : d.daysOut <= 14 ? 2 : 1;
  return gaps * urgency;
}

/** Whole hours between two instants, never negative. */
export function hoursBetween(fromIso: string, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - new Date(fromIso).getTime()) / 3_600_000));
}

/** "3 hours", "2 days": a wait in the largest unit that fits. */
export function waitLabel(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

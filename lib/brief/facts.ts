// What the morning brief is written from: a small, fixed set of figures the
// platform already holds, each with the page that shows it. Pure: the reader
// in ./gather.ts fills it in and the tests build it by hand.
//
// Money and waits are given as finished wording ("$4,210", "2 days") so the
// model repeats them and never does arithmetic.

export type BriefFacts = {
  date: string;
  dateLabel: string;
  company: string;
  /** The first name to greet, when the owner's profile has one. */
  owner: string | null;
  needsYou: { title: string; detail: string; link: string }[];
  photoDays: {
    /** Photo days in the next 7 days, soonest first. */
    thisWeek: { job: string; when: string; missing: string[]; crew: string; link: string }[];
    thisWeekCount: number;
    /** Photo days in the next 21 days with something missing. */
    atRiskNext21Days: number;
    link: string;
  };
  /** Null when the order ledger could not be read. */
  orders: {
    yesterday: { orders: number; gross: string };
    last7Days: { orders: number; gross: string };
    same7DaysLastYear: { orders: number; gross: string } | null;
    /** "up 12%", "down 4%", "level", or null when last year is not known. */
    versusLastYear: string | null;
    lastRead: string | null;
    link: string;
  } | null;
  support: { open: number; unassigned: number; oldestWait: string | null; link: string };
  queue: { drafts: number; oldestWait: string | null; link: string };
  tasks: {
    open: number;
    pastDue: number;
    dueInNext3Days: { title: string; job: string | null; due: string; link: string }[];
    link: string;
  };
  labReleases: { job: string; due: string; link: string }[];
  labInvoicesToCheck: { count: number; link: string };
  /** Background jobs that failed or stalled. Empty when all is well. */
  problems: { text: string; link: string }[];
};

/** Every link the facts carry. A brief may link to these and nothing else. */
export function allowedLinks(facts: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "link" && typeof x === "string" && isInternalPath(x)) out.add(x);
        else walk(x);
      }
    }
  };
  walk(facts);
  return out;
}

/** A path inside the platform: starts with one slash, no scheme, no host. */
export function isInternalPath(href: string): boolean {
  return /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%]*$/.test(href);
}

/** True when there is nothing at all to report, so the day needs no model call. */
export function isQuietDay(f: BriefFacts): boolean {
  return (
    !f.needsYou.length && !f.photoDays.thisWeekCount && !f.photoDays.atRiskNext21Days &&
    (!f.orders || (f.orders.yesterday.orders === 0 && f.orders.last7Days.orders === 0)) &&
    !f.support.open && !f.queue.drafts && !f.tasks.open && !f.labReleases.length &&
    !f.labInvoicesToCheck.count && !f.problems.length
  );
}

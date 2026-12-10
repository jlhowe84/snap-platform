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
    thisWeek: { job: string; when: string; missing: string[]; crew: string; note: string | null; link: string }[];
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
  /** The customer support desk: parents and customers writing in. */
  support: {
    open: number;
    unassigned: number;
    oldestWait: string | null;
    newSinceYesterday: number;
    /** What the open conversations are about, most common first. */
    topics: { topic: string; open: number }[];
    /** How many open conversations were filed as upset or frustrated. */
    unhappy: number;
    /** The conversations that have waited longest for an answer. */
    longestWaiting: MailItem[];
    link: string;
  };
  /** The planning desk: leagues and coordinators writing about their photo day. */
  planningMail: { open: number; oldestWait: string | null; newSinceYesterday: number; longestWaiting: MailItem[]; link: string };
  /** Where leagues stand on getting ready. */
  planning: {
    /** Leagues whose last portal message has no answer from the office. */
    portalMessagesWaiting: { job: string; wait: string; link: string }[];
    /** Replies to reminder emails that need a person: a promised date to accept, or a job to pick. */
    reminderRepliesToDecide: { count: number; link: string };
    /** Held dates that lapse in the next 7 days. */
    holdsLapsing: { job: string; lapses: string; link: string }[];
    sinceYesterday: { agreementsSigned: number; planningFormsIn: number; rosterFilesReceived: number; link: string };
    /** Money owed either way, past due or due in the next 14 days. */
    moneyDue: { title: string; job: string | null; due: string; amount: string | null; direction: string; link: string }[];
  };
  queue: { drafts: number; oldestWait: string | null; link: string };
  tasks: {
    open: number;
    pastDue: number;
    dueInNext3Days: { title: string; job: string | null; due: string; link: string }[];
    link: string;
  };
  production: {
    jobsInProduction: number;
    readyToStart: number;
    atLab: number;
    /** Jobs that have sat in one stage longer than the company allows. */
    stuck: { job: string; stage: string; days: number; link: string }[];
    prepayOrdersWithNoPhotos: { count: number; link: string };
    proofsWaitingOnCoaches: { count: number; link: string };
    makeups: { today: number; next7Days: number; link: string };
    link: string;
  };
  crew: { payLinesToApprove: number; link: string };
  labReleases: { job: string; due: string; link: string }[];
  labInvoicesToCheck: { count: number; link: string };
  /** Background jobs that failed or stalled. Empty when all is well. */
  problems: { text: string; link: string }[];
};

export type MailItem = { subject: string; from: string | null; about: string | null; wait: string; link: string };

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
    !f.support.open && !f.support.newSinceYesterday && !f.planningMail.open && !f.planningMail.newSinceYesterday &&
    !f.planning.portalMessagesWaiting.length && !f.planning.reminderRepliesToDecide.count && !f.planning.holdsLapsing.length &&
    !f.planning.moneyDue.length && !f.planning.sinceYesterday.agreementsSigned && !f.planning.sinceYesterday.planningFormsIn &&
    !f.planning.sinceYesterday.rosterFilesReceived &&
    !f.queue.drafts && !f.tasks.open && !f.labReleases.length && !f.labInvoicesToCheck.count &&
    !f.production.jobsInProduction && !f.production.readyToStart && !f.production.atLab &&
    !f.production.prepayOrdersWithNoPhotos.count && !f.production.proofsWaitingOnCoaches.count &&
    !f.production.makeups.today && !f.production.makeups.next7Days && !f.crew.payLinesToApprove && !f.problems.length
  );
}

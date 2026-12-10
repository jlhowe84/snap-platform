// The column beside the morning brief: the day's figures at a glance, what
// moved since the brief before, and the past briefs by year, month and day.
// Pure. A brief's facts are read back from storage, and older briefs were
// saved with fewer fields, so every figure is read defensively and one that
// is missing is simply left out.

import { isInternalPath } from "./facts";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const at = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((x, k) => obj(x)?.[k], v);
const num = (v: unknown, path: string): number | null => {
  const x = at(v, path);
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};
const str = (v: unknown, path: string): string | null => {
  const x = at(v, path);
  return typeof x === "string" && x.trim() ? x.trim().slice(0, 120) : null;
};
const link = (v: unknown, path: string, fallback: string): string => {
  const x = at(v, path);
  return typeof x === "string" && isInternalPath(x) ? x : fallback;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export type Glance = { label: string; value: string; note: string | null; href: string };

/** The handful of figures the brief was written from, each with its page. */
export function briefGlance(facts: unknown): Glance[] {
  const out: Glance[] = [];
  const add = (label: string, value: string | null, note: string | null, href: string) => {
    if (value !== null) out.push({ label, value, note, href });
  };
  const n = (path: string) => {
    const x = num(facts, path);
    return x === null ? null : x.toLocaleString("en-US");
  };
  const orders = num(facts, "orders.yesterday.orders");
  add("Orders yesterday", str(facts, "orders.yesterday.gross"), orders === null ? null : plural(orders, "order"), link(facts, "orders.link", "/orders"));
  add("Last 7 days", str(facts, "orders.last7Days.gross"), str(facts, "orders.versusLastYear") ? `${str(facts, "orders.versusLastYear")} on last year` : null, link(facts, "orders.link", "/orders"));
  const wait = str(facts, "support.oldestWait");
  add("Support open", n("support.open"), wait ? `oldest ${wait}` : null, link(facts, "support.link", "/support"));
  const mailWait = str(facts, "planningMail.oldestWait");
  add("Planning mail", n("planningMail.open"), mailWait ? `oldest ${mailWait}` : null, link(facts, "planningMail.link", "/support?kind=planning"));
  const risk = num(facts, "photoDays.atRiskNext21Days");
  add("Photo days this week", n("photoDays.thisWeekCount"), risk ? `${risk} at risk in 21 days` : null, link(facts, "photoDays.link", "/owner#risks"));
  const lab = num(facts, "production.atLab");
  add("In production", n("production.jobsInProduction"), lab ? `${lab.toLocaleString("en-US")} at the lab` : null, link(facts, "production.link", "/production"));
  const draftWait = str(facts, "queue.oldestWait");
  add("Drafts to decide", n("queue.drafts"), draftWait ? `oldest ${draftWait}` : null, link(facts, "queue.link", "/queue"));
  const late = num(facts, "tasks.pastDue");
  add("Tasks open", n("tasks.open"), late ? `${late.toLocaleString("en-US")} past due` : null, link(facts, "tasks.link", "/tasks"));
  return out;
}

export type Change = { text: string; href: string; tone: "worse" | "better" | "same" };

// Counts worth comparing from one brief to the next. For all of them, more is worse.
const COUNTS: { path: string; link: string; fallback: string; name: (n: number) => string }[] = [
  { path: "support.open", link: "support.link", fallback: "/support", name: () => "Open support" },
  { path: "support.unassigned", link: "support.link", fallback: "/support", name: () => "Support with nobody on it" },
  { path: "planningMail.open", link: "planningMail.link", fallback: "/support?kind=planning", name: () => "Open planning mail" },
  { path: "photoDays.atRiskNext21Days", link: "photoDays.link", fallback: "/owner#risks", name: () => "Photo days at risk" },
  { path: "queue.drafts", link: "queue.link", fallback: "/queue", name: () => "Drafts to decide" },
  { path: "tasks.pastDue", link: "tasks.link", fallback: "/tasks", name: () => "Tasks past due" },
  { path: "production.prepayOrdersWithNoPhotos.count", link: "production.prepayOrdersWithNoPhotos.link", fallback: "/production/no-photos", name: () => "Prepay orders with no photos" },
  { path: "crew.payLinesToApprove", link: "crew.link", fallback: "/pay", name: () => "Pay lines to approve" },
  { path: "labInvoicesToCheck.count", link: "labInvoicesToCheck.link", fallback: "/lab/invoices", name: () => "Lab invoices to check" },
];

type WeekDay = { job: string; missing: string[]; link: string };
function weekDays(facts: unknown): WeekDay[] {
  const rows = at(facts, "photoDays.thisWeek");
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => {
    const job = str(r, "job");
    const href = at(r, "link");
    const missing = at(r, "missing");
    if (!job || typeof href !== "string" || !isInternalPath(href) || !Array.isArray(missing)) return [];
    return [{ job, link: href, missing: missing.filter((m): m is string => typeof m === "string").map((m) => m.slice(0, 30)) }];
  });
}

const list = (words: string[]) => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/**
 * What moved between the brief before and this one: counts that went up or
 * down, leagues still missing the same pieces, and what has since come in.
 * Worse first. Empty when there is no earlier brief to compare with.
 */
export function briefChanges(now: unknown, before: unknown, max = 6): Change[] {
  if (!obj(now) || !obj(before)) return [];
  const out: Change[] = [];

  for (const c of COUNTS) {
    const a = num(before, c.path);
    const b = num(now, c.path);
    if (a === null || b === null || a === b) continue;
    out.push({ text: `${c.name(b)} went from ${a.toLocaleString("en-US")} to ${b.toLocaleString("en-US")}.`, href: link(now, c.link, c.fallback), tone: b > a ? "worse" : "better" });
  }

  // The same job, by its link, on both mornings. One line a job, however many days it has.
  const was = new Map<string, Set<string>>();
  for (const d of weekDays(before)) was.set(d.link, new Set([...(was.get(d.link) ?? []), ...d.missing]));
  const seen = new Set<string>();
  for (const d of weekDays(now)) {
    const old = was.get(d.link);
    if (!old || seen.has(d.link)) continue;
    seen.add(d.link);
    const today = new Set(weekDays(now).filter((x) => x.link === d.link).flatMap((x) => x.missing));
    const still = [...today].filter((m) => old.has(m));
    const arrived = [...old].filter((m) => !today.has(m));
    if (arrived.length) out.push({ text: `${d.job}: the ${list(arrived)} ${arrived.length === 1 ? "is" : "are"} in.`, href: d.link, tone: "better" });
    if (still.length) out.push({ text: `${d.job} is still missing its ${list(still)}.`, href: d.link, tone: "same" });
  }

  const rank = { worse: 0, same: 1, better: 2 };
  return out.sort((x, y) => rank[x.tone] - rank[y.tone]).slice(0, max);
}

export type ArchiveDay = { day: string; headline: string; takes: number };
export type ArchiveMonth = { key: string; name: string; days: ArchiveDay[] };
export type ArchiveYear = { year: string; count: number; months: ArchiveMonth[] };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Briefs grouped by year, then month, newest first. Rows arrive newest first, one per take. */
export function briefArchive(rows: { brief_date: string; headline: string }[]): ArchiveYear[] {
  const days = new Map<string, ArchiveDay>();
  for (const r of rows) {
    const d = days.get(r.brief_date);
    if (d) d.takes++;
    else days.set(r.brief_date, { day: r.brief_date, headline: r.headline, takes: 1 });
  }
  const years: ArchiveYear[] = [];
  for (const d of [...days.values()].sort((a, b) => b.day.localeCompare(a.day))) {
    const year = d.day.slice(0, 4);
    const key = d.day.slice(0, 7);
    let y = years.at(-1);
    if (!y || y.year !== year) years.push((y = { year, count: 0, months: [] }));
    let m = y.months.at(-1);
    if (!m || m.key !== key) y.months.push((m = { key, name: MONTHS[Number(key.slice(5)) - 1] ?? key, days: [] }));
    m.days.push(d);
    y.count++;
  }
  return years;
}

/**
 * One month as calendar weeks, Sunday first: null for the blanks before the
 * 1st and after the last day, otherwise the date.
 */
export function monthGrid(key: string): (string | null)[][] {
  const [y, m] = key.split("-").map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= length; d++) cells.push(`${key}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// The three lists below are the brief's own facts laid out to scan: the same
// people, leagues and dates the brief talks about, each with its page.

const rows = (facts: unknown, path: string): unknown[] => {
  const x = at(facts, path);
  return Array.isArray(x) ? x : [];
};
const href = (row: unknown): string | null => {
  const x = at(row, "link");
  return typeof x === "string" && isInternalPath(x) ? x : null;
};

export type WeekRow = { job: string; when: string; crew: string | null; missing: string[]; note: string | null; href: string; tone: "worse" | "same" | "better" };

/** This week's photo days as the brief saw them, soonest first. */
export function briefWeek(facts: unknown, max = 8): WeekRow[] {
  return rows(facts, "photoDays.thisWeek")
    .flatMap((r): WeekRow[] => {
      const job = str(r, "job");
      const when = str(r, "when");
      const link = href(r);
      if (!job || !when || !link) return [];
      const m = at(r, "missing");
      const missing = Array.isArray(m) ? m.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 30)) : [];
      const crew = str(r, "crew");
      const short = !!crew && crew !== "fully staffed";
      return [{ job, when, crew, missing, note: str(r, "note"), href: link, tone: missing.length ? "worse" : short ? "same" : "better" }];
    })
    .slice(0, max);
}

export type WaitRow = { who: string; what: string; wait: string; desk: string; href: string };

/** The people and leagues who have waited longest for an answer, across support, planning mail and the portal. */
export function briefWaiting(facts: unknown, max = 7): WaitRow[] {
  const mail = (path: string, desk: string) =>
    rows(facts, path).flatMap((r): WaitRow[] => {
      const wait = str(r, "wait");
      const link = href(r);
      const subject = str(r, "subject");
      if (!wait || !link || !subject) return [];
      return [{ who: str(r, "from") ?? "Someone", what: subject, wait, desk, href: link }];
    });
  const portal = rows(facts, "planning.portalMessagesWaiting").flatMap((r): WaitRow[] => {
    const job = str(r, "job");
    const wait = str(r, "wait");
    const link = href(r);
    return job && wait && link ? [{ who: job, what: "Portal message with no answer", wait, desk: "Portal", href: link }] : [];
  });
  // Each list arrives longest wait first; take from each in turn so no desk crowds out another.
  const lists = [mail("planningMail.longestWaiting", "Planning mail"), portal, mail("support.longestWaiting", "Support")];
  const out: WaitRow[] = [];
  for (let i = 0; out.length < max && lists.some((l) => l[i]); i++) for (const l of lists) if (l[i] && out.length < max) out.push(l[i]);
  return out;
}

export type DueRow = { what: string; job: string | null; due: string; kind: string; href: string };

/** What comes due soon: tasks, lab releases, money owed and held dates about to lapse. */
export function briefDue(facts: unknown, max = 8): DueRow[] {
  const take = (path: string, kind: string, what: (r: unknown) => string | null, due: string): DueRow[] =>
    rows(facts, path).flatMap((r) => {
      const w = what(r);
      const d = str(r, due);
      const link = href(r);
      return w && d && link ? [{ what: w, job: str(r, "job"), due: d, kind, href: link }] : [];
    });
  const money = (r: unknown) => {
    const title = str(r, "title");
    const amount = str(r, "amount");
    return title ? (amount ? `${title}, ${amount}` : title) : null;
  };
  return [
    ...take("labReleases", "Lab release", () => "Orders go to the lab", "due"),
    ...take("planning.holdsLapsing", "Held date", () => "Held date lapses", "lapses"),
    ...take("planning.moneyDue", "Money", money, "due"),
    ...take("tasks.dueInNext3Days", "Task", (r) => str(r, "title"), "due"),
  ].slice(0, max);
}

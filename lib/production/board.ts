import { daysBetween } from "@/lib/dates";
import { STAGES } from "@/lib/labels";
import type { Database } from "@/lib/database.types";

// The production board, worked out from jobs and their production tasks.
// No network and no database here.

type Stage = Database["public"]["Enums"]["production_stage"];

export type BoardJob = {
  id: string;
  name: string;
  status: string;
  lab: string | null;
  production_stage: Stage | null;
  production_stage_since: string | null;
  production_started_at: string | null;
  /** Photo day dates, any order. */
  days: string[];
};

export type BoardTask = {
  id: string;
  job_id: string;
  title: string;
  status: string;
  due_on: string | null;
  position: number;
  /** Who the step is given to, when the page read it. */
  assignee_id?: string | null;
  /** The step's evidence rule, when it ticks itself. */
  rule?: unknown;
};

export type BoardCard = {
  job: BoardJob;
  lastDay: string | null;
  total: number;
  done: number;
  /** The first open task in playbook order. */
  next: BoardTask | null;
  /** Open tasks past their due date. */
  late: number;
  /** Whole days since the job reached its stage, when the platform saw it happen. */
  daysInStage: number | null;
  /** The job was marked Delivered or Complete with production steps still open. */
  closedEarly: boolean;
};

export type Board = {
  /** Jobs whose photo days are over and whose production has not started. */
  ready: BoardCard[];
  stages: { stage: Stage; cards: BoardCard[] }[];
  atLab: BoardCard[];
};

const OPEN = new Set(["todo", "in_progress", "waiting"]);

/**
 * A job whose production was started here, marked Delivered or Complete by
 * hand (or from Notion) while its stage says steps are still open. It stays
 * on the board, flagged, so it cannot drop out of sight (Flyers Youth,
 * 2026-12-10).
 */
export function closedEarly(j: Pick<BoardJob, "status" | "production_stage" | "production_started_at">): boolean {
  return (j.status === "delivered" || j.status === "complete") && !!j.production_started_at && !!j.production_stage && j.production_stage !== "complete";
}

/** Jobs whose production steps the board shows. */
export function isWorking(j: Pick<BoardJob, "status" | "production_stage" | "production_started_at">): boolean {
  return j.status === "in_production" || closedEarly(j);
}
export const WORK_STAGES = STAGES.filter((s) => s !== "complete");

function card(job: BoardJob, tasks: BoardTask[], today: string): BoardCard {
  const mine = tasks.filter((t) => t.status !== "cancelled").sort((a, b) => a.position - b.position);
  const open = mine.filter((t) => OPEN.has(t.status));
  const lastDay = job.days.length ? [...job.days].sort().at(-1)! : null;
  return {
    job,
    lastDay,
    total: mine.length,
    done: mine.length - open.length,
    next: open[0] ?? null,
    late: open.filter((t) => t.due_on && t.due_on < today).length,
    daysInStage: job.production_stage_since ? Math.max(0, daysBetween(job.production_stage_since.slice(0, 10), today)) : null,
    closedEarly: closedEarly(job),
  };
}

// Longest wait first; jobs with nothing to go on sort by photo day.
const byWait = (a: BoardCard, b: BoardCard) =>
  (b.daysInStage ?? -1) - (a.daysInStage ?? -1) || (a.lastDay ?? "9").localeCompare(b.lastDay ?? "9") || a.job.name.localeCompare(b.job.name);

export function buildBoard(jobs: BoardJob[], tasks: BoardTask[], today: string): Board {
  const tasksOf = new Map<string, BoardTask[]>();
  for (const t of tasks) tasksOf.set(t.job_id, [...(tasksOf.get(t.job_id) ?? []), t]);
  const cards = jobs.map((j) => card(j, tasksOf.get(j.id) ?? [], today));

  const ready = cards
    .filter((c) => c.job.status === "planning" && c.lastDay !== null && c.lastDay <= today)
    .sort((a, b) => a.lastDay!.localeCompare(b.lastDay!));
  const working = cards.filter((c) => isWorking(c.job));
  const stages = WORK_STAGES.map((stage) => ({
    stage,
    // A job in production with no stage yet waits at the first one.
    cards: working.filter((c) => (c.job.production_stage ?? WORK_STAGES[0]) === stage || (stage === WORK_STAGES.at(-1) && c.job.production_stage === "complete")).sort(byWait),
  }));
  const atLab = cards
    .filter((c) => c.job.status === "at_lab")
    .sort((a, b) => (a.lastDay ?? "9").localeCompare(b.lastDay ?? "9") || a.job.name.localeCompare(b.job.name));
  return { ready, stages, atLab };
}

/** What the filter bar narrows the board to. Every part is optional. */
export type BoardFilter = {
  /** A person's id, or NO_ONE for jobs whose next step is given to nobody. */
  who: string | null;
  late: boolean;
  stuck: boolean;
  lab: string | null;
};

export const NO_ONE = "none";
/** Days in one stage before a job is called stuck, unless the company's setting says otherwise. */
export const STUCK_DAYS_DEFAULT = 5;
export const STUCK_DAYS_SETTING = "production.stuck_days";

export function isStuck(c: BoardCard, stuckDays: number): boolean {
  return c.daysInStage !== null && c.daysInStage >= stuckDays;
}

/**
 * The board with only the cards the filter keeps. Whose, past due and stuck
 * are about work in hand, so they narrow the stage columns only; the lab
 * narrows the lab column too. Jobs ready to start are never hidden: nobody
 * owns them yet.
 */
export function filterBoard(board: Board, f: BoardFilter, stuckDays: number): Board {
  const keep = (c: BoardCard) =>
    (f.who === null || (f.who === NO_ONE ? c.next !== null && !c.next.assignee_id : c.next?.assignee_id === f.who)) &&
    (!f.late || c.late > 0) &&
    (!f.stuck || isStuck(c, stuckDays)) &&
    (f.lab === null || c.job.lab === f.lab);
  return {
    ready: board.ready,
    stages: board.stages.map((s) => ({ stage: s.stage, cards: s.cards.filter(keep) })),
    atLab: f.lab === null ? board.atLab : board.atLab.filter((c) => c.job.lab === f.lab),
  };
}

export function filterIsOn(f: BoardFilter): boolean {
  return f.who !== null || f.late || f.stuck || f.lab !== null;
}

import { STAGES } from "@/lib/labels";
import type { Database } from "@/lib/database.types";

// One job's production steps, laid out for the job production view: grouped
// by stage in playbook order, each marked done, next or to do. No network
// and no database here.

type Stage = Database["public"]["Enums"]["production_stage"];
type Delivery = Database["public"]["Enums"]["delivery_method"];

export type ViewTask = {
  id: string;
  title: string;
  status: string;
  due_on: string | null;
  notes: string | null;
  assignee_id: string | null;
  completed_at: string | null;
  completed_by: string | null;
  /** What a step that ticked itself was judged on, as stored on the task. */
  evidence?: unknown;
  /** The step's evidence rule, when it has one. */
  rule?: unknown;
  /** What is shown under the step on the job view ("team_qa"), when anything. */
  panel?: string | null;
  /** True on the step where the job's orders are released to the lab. */
  labRelease?: boolean;
  position: number;
  /** The step's stage as the playbook writes it ("Gallery Prep"), or null. */
  stage: string | null;
};

/** A step in use that this job has no task for. */
export type ViewStep = { id: string; name: string; position: number; stage: string | null; only_delivery: Delivery | null };

export type StepState = "done" | "next" | "todo";

export type ViewRow = { task: ViewTask; state: StepState; late: boolean };
export type SkippedRow = { step: ViewStep; reason: string };

export type ViewGroup = {
  /** null is the group of steps that have no stage and do not hold the job back. */
  stage: Exclude<Stage, "complete"> | null;
  rows: ViewRow[];
  skipped: SkippedRow[];
  done: number;
  /** When the last step of a finished group was finished. */
  finishedAt: string | null;
};

export type JobView = {
  groups: ViewGroup[];
  total: number;
  done: number;
  /** The first open staged step in playbook order: the one that moves the job on. */
  nextId: string | null;
};

const OPEN = new Set(["todo", "in_progress", "waiting"]);
const WORK = STAGES.filter((s): s is Exclude<Stage, "complete"> => s !== "complete");

/** The same reading of a step's stage text as the database's production_stage_of. */
export function stageOf(text: string | null): Exclude<Stage, "complete"> | null {
  const key = (text ?? "").replace(/[^A-Za-z]/g, "").toLowerCase();
  const found = { import: "import", editing: "editing", upload: "upload", composites: "composites", galleryprep: "gallery_prep", qamarketing: "qa_marketing" }[key];
  return (found as Exclude<Stage, "complete"> | undefined) ?? null;
}

const DELIVERY_WORDS: Record<Delivery, string> = { league_delivery: "league delivery", mailer: "mailer" };

export function buildJobView(tasks: ViewTask[], missing: ViewStep[], delivery: Delivery | null, today: string): JobView {
  const live = tasks.filter((t) => t.status !== "cancelled").sort((a, b) => a.position - b.position);
  const next = live.find((t) => OPEN.has(t.status) && stageOf(t.stage) !== null) ?? null;
  // A step is called skipped only when the job's delivery method rules it out;
  // any other step without a task is simply not on this job yet.
  const skippedSteps = missing.filter((s) => s.only_delivery !== null && delivery !== null && s.only_delivery !== delivery);

  const groups: ViewGroup[] = [null, ...WORK].map((stage) => {
    const rows: ViewRow[] = live
      .filter((t) => stageOf(t.stage) === stage)
      .map((t) => ({
        task: t,
        state: t.status === "done" ? "done" : t.id === next?.id ? "next" : "todo",
        late: OPEN.has(t.status) && !!t.due_on && t.due_on < today,
      }));
    const skipped = skippedSteps
      .filter((s) => stageOf(s.stage) === stage)
      .sort((a, b) => a.position - b.position)
      .map((step) => ({ step, reason: `Not needed: only for ${DELIVERY_WORDS[step.only_delivery!]} jobs` }));
    const done = rows.filter((r) => r.state === "done").length;
    const stamps = rows.map((r) => r.task.completed_at).filter((s): s is string => !!s).sort();
    return { stage, rows, skipped, done, finishedAt: rows.length > 0 && done === rows.length ? (stamps.at(-1) ?? null) : null };
  });

  return {
    groups: groups.filter((g) => g.rows.length > 0 || g.skipped.length > 0),
    total: live.length,
    done: live.filter((t) => t.status === "done").length,
    nextId: next?.id ?? null,
  };
}

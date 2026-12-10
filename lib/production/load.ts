import "server-only";

import type { createClient } from "@/lib/supabase/server";
import { buildBoard, isWorking, type Board, type BoardJob, type BoardTask } from "./board";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Reads the production board as the signed-in person: every job between its
 * last photo day and delivery, with the production tasks of the jobs being
 * worked on. The production page and Today both show it, so it is read in
 * one place.
 */
export async function loadBoard(supabase: Client, today: string): Promise<{ jobs: BoardJob[]; working: string[]; board: Board }> {
  const { data: jobRows } = await supabase
    .from("jobs")
    .select("id, name, status, lab, production_stage, production_stage_since, production_started_at, photo_days(date)")
    // Also a job marked Delivered or Complete while its stage says steps are still open: it stays on the board, flagged.
    .or("status.in.(planning,in_production,at_lab),and(status.in.(delivered,complete),production_started_at.not.is.null,production_stage.neq.complete)")
    .limit(2000);
  const jobs: BoardJob[] = (jobRows ?? []).map((j) => ({ ...j, days: (j.photo_days ?? []).map((d) => d.date) }));
  const working = jobs.filter(isWorking).map((j) => j.id);
  const { data: taskRows } = working.length
    ? await supabase
        .from("tasks")
        .select("id, job_id, title, status, due_on, assignee_id, playbook_steps!inner(position, evidence_rule, playbooks!inner(kind))")
        .in("job_id", working)
        .eq("playbook_steps.playbooks.kind", "production")
        .limit(10000)
    : { data: [] };
  const tasks: BoardTask[] = (taskRows ?? []).map((t) => ({
    id: t.id,
    job_id: t.job_id!,
    title: t.title,
    status: t.status,
    due_on: t.due_on,
    assignee_id: t.assignee_id,
    rule: t.playbook_steps.evidence_rule,
    position: Number(t.playbook_steps.position),
  }));
  return { jobs, working, board: buildBoard(jobs, tasks, today) };
}

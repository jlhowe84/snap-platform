import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, Pill, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { AutoDate } from "@/components/auto-submit";
import { daysBetween, formatDate, todayIn } from "@/lib/dates";
import { STAGES, STAGE_LABEL } from "@/lib/labels";
import { EVIDENCE_WHEN, evidenceKind, tickedOn } from "@/lib/production/evidence";
import { buildJobView, type ViewRow, type ViewStep, type ViewTask } from "@/lib/production/job-view";
import { FoldersCard } from "../../jobs/[id]/folders-card";
import { finishTask, reopenTask, saveTaskDetails, saveTaskDue, startProduction } from "../actions";
import { TeamQa, type TeamQaCheck, type TeamQaFinding } from "./team-qa";
import { PROOF_QUIET_DAYS, proofIsQuiet, proofState } from "@/lib/production/proofs";
import { CompPanel, type CompPanelData } from "./comp-panel";
import { CopyBlockPanel, type CopyBlockData } from "./copy-block-panel";
import { NoPhotosPanel, type NoPhotosData } from "./no-photos-panel";
import { loadOfferStates } from "@/lib/production/offer-state";
import { COUPON_DAYS_SETTING, couponDays, daysAfter, fieldsUsed, fillBlock, longDate } from "@/lib/production/copy-block";

export const metadata: Metadata = { title: "Job production" };

const LAB_LABEL: Record<string, string> = { marco: "Marco", alkit: "Alkit", skylab: "Skylab" };
const primary = "min-h-12 rounded-lg bg-accent px-5 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-2";
const quiet = "min-h-12 rounded-lg border border-line px-3 text-sm text-muted hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5";
const field = "rounded-lg border border-line bg-bg px-3 py-2 text-base focus:border-accent focus:outline-none sm:text-sm";

/**
 * One job's production from start to lab: every step in playbook order,
 * grouped by stage, with who finished each one and when. Finishing a step
 * here is the same as pressing Done on the board.
 */
export default async function JobProductionPage({ params }: PageProps<"/production/[id]">) {
  const { id } = await params;
  const viewer = await requireStaff(OFFICE_ROLES);
  const supabase = await createClient();
  const today = todayIn(viewer.timeZone);

  const { data: job } = await supabase
    .from("jobs")
    .select("id, name, status, lab, delivery_method, nas_folder, production_stage, production_stage_since, production_started_at, coupon, coupon_expires_on, organizations(name), photo_days(date)")
    .eq("id", id)
    .maybeSingle();
  if (!job) notFound();

  const [{ data: taskRows }, { data: stepRows }, { data: staff }, { data: links }, { data: qaCheck }, { data: qaRows }, { data: compBoard }, { data: compTeams },
    { data: compProofs }, { data: couponDaysRow },
  ] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, status, due_on, notes, assignee_id, completed_at, completed_by, evidence, playbook_step_id, playbook_steps!inner(position, stage, evidence_rule, panel, lab_release, playbooks!inner(kind), copy_blocks(name, body))")
      .eq("job_id", id)
      .eq("playbook_steps.playbooks.kind", "production")
      .limit(500),
    supabase
      .from("playbook_steps")
      .select("id, name, position, stage, only_delivery, playbooks!inner(kind, active)")
      .eq("active", true)
      .eq("playbooks.kind", "production")
      .eq("playbooks.active", true)
      .limit(500),
    supabase.from("profiles").select("id, full_name, email, active, profile_roles(role)").order("full_name"),
    supabase.from("job_links").select("captura_gallery_id").eq("job_id", id).maybeSingle(),
    supabase.from("job_team_qa").select("folder, teams, cutouts, renamed, sheets, sheets_problem, checked_at").eq("job_id", id).maybeSingle(),
    supabase
      .from("job_qa_findings")
      .select("id, source, severity, kind, team, detail, resolved_at, resolved_by")
      .eq("job_id", id)
      .order("team")
      .order("detail")
      .limit(2000),
    supabase.from("job_comp_boards").select("folder_at, unmatched").eq("job_id", id).maybeSingle(),
    supabase.from("job_comp_teams").select("name, expected, cutouts, files, done_at").eq("job_id", id).limit(2000),
    supabase.from("comp_proofs").select("sent_at, emailed_test, expires_at, revoked_at, decision").eq("job_id", id).limit(200),
    supabase.from("settings").select("value").eq("key", COUPON_DAYS_SETTING).maybeSingle(),
  ]);
  // The no-photos check lists by gallery, as the job page does.
  const { data: photoCases } = links?.captura_gallery_id
    ? await supabase
        .from("prepay_photo_cases")
        .select("id, order_id, reason, player, team, order_date, total, status, note, cleared_at, last_checked_at")
        .eq("gallery_id", links.captura_gallery_id)
        .order("cleared_at", { ascending: true, nullsFirst: true })
        .order("player")
    : { data: null };
  const lastCheck = (photoCases ?? []).reduce<string | null>((m, c) => (!m || c.last_checked_at > m ? c.last_checked_at : m), null);
  const stillOpen = (photoCases ?? []).filter((c) => !c.cleared_at && ["open", "offered", "makeup_booked"].includes(c.status)).length;

  // A step's copy block, filled in for this job. The date offered when none
  // is saved counts from today, the day the gallery is being put live.
  const expiryDays = couponDays(couponDaysRow?.value);
  const suggestedOn = daysAfter(today, expiryDays);
  const copyBlocks = new Map<string, CopyBlockData>();
  for (const t of taskRows ?? []) {
    const block = t.playbook_steps.copy_blocks;
    if (!block) continue;
    const filled = fillBlock(block.body, { coupon: job.coupon, expiresOn: job.coupon_expires_on, job: job.name, league: job.organizations?.name ?? null });
    const used = fieldsUsed(block.body);
    copyBlocks.set(t.id, {
      name: block.name,
      text: filled.text,
      html: filled.html,
      missing: filled.missing,
      usesCoupon: used.includes("[COUPONCODE]") || used.includes("[DATE]"),
      coupon: job.coupon,
      expiresOn: job.coupon_expires_on,
      expiresLong: longDate(job.coupon_expires_on),
      suggestedOn,
      suggestedLong: longDate(suggestedOn) ?? suggestedOn,
      suggestedDays: expiryDays,
    });
  }
  const proofStates = (compProofs ?? []).map((p) => ({ state: proofState(p), quiet: proofIsQuiet(p, PROOF_QUIET_DAYS) }));
  const comp: CompPanelData = {
    teams: compTeams ?? [],
    folderAt: compBoard?.folder_at ?? null,
    unmatched: compBoard?.unmatched ?? [],
    proofs: {
      waiting: proofStates.filter((p) => p.state === "open").length,
      quiet: proofStates.filter((p) => p.quiet).length,
      changes: proofStates.filter((p) => p.state === "changes").length,
      approved: proofStates.filter((p) => p.state === "approved").length,
    },
  };

  const tasks: ViewTask[] = (taskRows ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    due_on: t.due_on,
    notes: t.notes,
    assignee_id: t.assignee_id,
    completed_at: t.completed_at,
    completed_by: t.completed_by,
    evidence: t.evidence,
    rule: t.playbook_steps.evidence_rule,
    panel: t.playbook_steps.panel,
    labRelease: t.playbook_steps.lab_release,
    position: Number(t.playbook_steps.position),
    stage: t.playbook_steps.stage,
  }));
  const used = new Set((taskRows ?? []).map((t) => t.playbook_step_id));
  const missing: ViewStep[] = (stepRows ?? [])
    .filter((s) => !used.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, position: Number(s.position), stage: s.stage, only_delivery: s.only_delivery }));
  const view = buildJobView(tasks, missing, job.delivery_method, today);

  // Anyone whose name may show on a finished step, and the staff a step can be given to.
  const nameOf = new Map((staff ?? []).map((p) => [p.id, p.full_name ?? p.email]));
  const people = (staff ?? [])
    .filter((p) => p.active && (p.profile_roles as { role: string }[]).some((r) => r.role !== "coordinator" && r.role !== "crew"))
    .map((p) => ({ id: p.id, name: p.full_name ?? p.email }));

  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const when = (iso: string) => stamp.format(new Date(iso)).replace(", ", " at ");
  const days = (job.photo_days ?? []).map((d) => d.date).sort();
  const lastDay = days.at(-1) ?? null;
  const noPhotos: NoPhotosData = {
    hasGallery: !!links?.captura_gallery_id,
    cases: photoCases ?? [],
    offers: photoCases?.length ? await loadOfferStates(supabase) : {},
    lastCheck: lastCheck ? when(lastCheck) : null,
  };
  // Without a step that carries the check, it keeps its own card at the side.
  const checkOnStep = tasks.some((t) => t.panel === "no_photos" && t.status !== "cancelled");
  const stageIndex = job.production_stage ? STAGES.indexOf(job.production_stage) : -1;
  const inStage = job.production_stage_since ? Math.max(0, daysBetween(job.production_stage_since.slice(0, 10), today)) : null;
  const working = job.status === "in_production";
  const canStart = (job.status === "planning" && lastDay !== null && lastDay <= today) || (working && view.total === 0);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/production" className="text-muted hover:text-text">
          ← Production
        </Link>
      </p>
      <PageHeader eyebrow="Production" title={job.name}>
        <Link href={`/jobs/${job.id}`} className={quiet + " inline-flex items-center text-text"}>
          Open job
        </Link>
      </PageHeader>
      <p className="-mt-3 mb-6 text-sm text-muted">
        {lastDay ? `Photo day ${formatDate(lastDay)}` : "No photo day"}
        {` · Lab: ${job.lab ? (LAB_LABEL[job.lab] ?? job.lab) : "not set"}`}
        {job.production_started_at ? ` · Production started ${when(job.production_started_at)}` : ""}
      </p>

      {view.total === 0 ? (
        <Card title="Production steps">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {canStart ? "This job has no production steps yet. Starting production adds them." : "This job has no production steps."}
            </p>
            {canStart && (
              <form action={startProduction.bind(null, job.id)}>
                <SubmitButton className={primary}>{job.status === "planning" ? "Start production" : "Add the steps"}</SubmitButton>
              </form>
            )}
          </div>
        </Card>
      ) : (
        <>
          <section className="mb-6 rounded-xl border border-line bg-surface p-4">
            <p className="mb-3 text-sm font-medium">
              {view.done} of {view.total} steps done
              {working && stageIndex >= 0 && job.production_stage !== "complete" && (
                <span className="text-muted">
                  {" · in "}
                  {STAGE_LABEL[job.production_stage!]}
                  {inStage === null ? "" : inStage === 0 ? " since today" : ` for ${inStage} ${inStage === 1 ? "day" : "days"}`}
                </span>
              )}
              {job.production_stage === "complete" && <span className="text-muted"> · every stage is finished</span>}
            </p>
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {STAGES.filter((s) => s !== "complete").map((s, i) => {
                const state = stageIndex < 0 ? "todo" : i < stageIndex ? "done" : i === stageIndex ? "now" : "todo";
                return (
                  <li key={s} className="text-xs">
                    <span className={cx("mb-1.5 block h-1.5 rounded-full", state === "done" ? "bg-ok" : state === "now" ? "bg-accent" : "bg-line")} />
                    <span className={state === "todo" ? "text-muted" : undefined}>{STAGE_LABEL[s]}</span>
                    <span className="sr-only">{state === "done" ? ", finished" : state === "now" ? ", current stage" : ", not started"}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-3">
            <div className="min-w-0 space-y-4 xl:col-span-2">
              {view.groups.map((g) => (
                <section key={g.stage ?? "alongside"} className="overflow-hidden rounded-xl border border-line bg-surface">
                  <h2 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-surface-2/40 px-4 py-2.5">
                    <span className="font-display text-base font-semibold uppercase tracking-wider">{g.stage ? STAGE_LABEL[g.stage] : "Alongside"}</span>
                    <span className="text-xs text-muted">
                      {g.stage === null
                        ? "These do not hold the job back"
                        : g.finishedAt
                          ? `Finished ${when(g.finishedAt)}`
                          : `${g.done} of ${g.rows.length} done`}
                    </span>
                  </h2>
                  <ul className="divide-y divide-line">
                    {g.rows.map((r) => (
                      <StepRow
                        key={r.task.id}
                        jobId={job.id}
                        row={r}
                        people={people}
                        nameOf={nameOf}
                        when={when}
                        canWork={working || job.status === "at_lab"}
                        timeZone={viewer.timeZone}
                        qa={r.task.panel === "team_qa" ? { check: qaCheck ?? null, findings: qaRows ?? [] } : null}
                        comp={r.task.panel === "comp_board" ? comp : null}
                        noPhotos={r.task.panel === "no_photos" ? noPhotos : null}
                        openNoPhotos={r.task.labRelease ? stillOpen : 0}
                        copyBlock={copyBlocks.get(r.task.id) ?? null}
                      />
                    ))}
                    {g.skipped.map((s) => (
                      <li key={s.step.id} className="flex items-start gap-3 px-4 py-3 text-sm text-muted">
                        <Dot state="skip" />
                        <div className="min-w-0 flex-1">
                          <p>{s.step.name}</p>
                          <p className="mt-0.5 text-xs">{s.reason}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="min-w-0 space-y-6">
              <FoldersCard job={job} firstDay={days[0] ?? null} timeZone={viewer.timeZone} />
              {!checkOnStep && (
                <Card title="Prepay orders with no photos">
                  <NoPhotosPanel jobId={job.id} data={noPhotos} canWork={working || job.status === "at_lab"} />
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Dot({ state }: { state: "done" | "next" | "todo" | "skip" }) {
  if (state === "done") {
    return (
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ok" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cx("mt-0.5 h-5 w-5 shrink-0 rounded-full border-2", state === "next" ? "border-accent" : state === "skip" ? "border-dashed border-line" : "border-line")}
    />
  );
}

function StepRow({
  jobId,
  row: { task: t, state, late },
  people,
  nameOf,
  when,
  canWork,
  timeZone,
  qa,
  comp,
  copyBlock,
  noPhotos,
  openNoPhotos,
}: {
  jobId: string;
  row: ViewRow;
  people: { id: string; name: string }[];
  nameOf: Map<string, string>;
  when: (iso: string) => string;
  canWork: boolean;
  timeZone: string;
  /** The team folder check, on the step it belongs to. */
  qa: { check: TeamQaCheck | null; findings: TeamQaFinding[] } | null;
  /** The Teams board's summary, on the step it belongs to. */
  comp: CompPanelData | null;
  /** The step's copy block from Settings, filled in for this job. */
  copyBlock: CopyBlockData | null;
  /** The prepay orders with no photos check, on the step it belongs to. */
  noPhotos: NoPhotosData | null;
  /** On the lab release step: how many no-photo orders still need a makeup or refund. */
  openNoPhotos: number;
}) {
  const owner = t.assignee_id ? (nameOf.get(t.assignee_id) ?? "Someone") : "No one yet";
  const rule = evidenceKind(t.rule);
  // A finished step with nobody's name and stored evidence ticked itself.
  const ticked = state === "done" && !t.completed_by ? tickedOn(t.evidence) : null;
  return (
    <li className={cx("px-4 py-3 text-sm", state === "next" && "bg-accent/5")}>
      <div className="flex items-start gap-3">
        <Dot state={state} />
        <div className="min-w-0 flex-1">
          <p className={cx("font-medium", state === "todo" && "text-muted")}>
            <span className="sr-only">{state === "done" ? "Done: " : state === "next" ? "Next: " : "To do: "}</span>
            {t.title}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            {state === "done" ? (
              <span>
                {t.completed_by ? (nameOf.get(t.completed_by) ?? "Someone") : ticked ? "Ticked itself" : "Finished"}
                {t.completed_at ? ` · ${when(t.completed_at)}` : ""}
              </span>
            ) : (
              <>
                <span>{owner}</span>
                {t.due_on && (
                  <span className={late ? "text-risk" : undefined}>
                    {t.labRelease ? (late ? "release was planned for " : "release planned for ") : late ? "was due " : "due "}
                    {formatDate(t.due_on)}
                  </span>
                )}
                {t.labRelease && !t.due_on && <span>no release day set</span>}
              </>
            )}
          </p>
          {ticked && <p className="mt-0.5 text-xs text-ok">{ticked}</p>}
          {state !== "done" && rule && <p className="mt-0.5 text-xs text-muted">Ticks itself when {EVIDENCE_WHEN[rule]}.</p>}
          {t.notes && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-surface-2 px-3 py-2 text-xs">{t.notes}</p>}
          {state !== "done" && openNoPhotos > 0 && (
            <p className="mt-1 text-xs text-warn">
              {openNoPhotos} prepay {openNoPhotos === 1 ? "order has" : "orders have"} no photos and still {openNoPhotos === 1 ? "needs" : "need"} a makeup or a refund.
            </p>
          )}
          {noPhotos && <NoPhotosPanel jobId={jobId} data={noPhotos} canWork={canWork} />}
          {comp && <CompPanel jobId={jobId} data={comp} when={when} />}
          {copyBlock && <CopyBlockPanel jobId={jobId} data={copyBlock} open={state !== "done"} canWork={canWork} />}
          {qa && (qa.check || state !== "done") && <TeamQa jobId={jobId} check={qa.check} findings={qa.findings} nameOf={nameOf} when={when} canWork={canWork} timeZone={timeZone} />}
          {canWork && (
            <details className="mt-2">
              <summary className="inline-flex min-h-12 cursor-pointer items-center text-xs text-muted hover:text-accent sm:min-h-0">
                {state === "done" ? "Note" : "Owner, due date and note"}
              </summary>
              {state !== "done" && (
                <form action={saveTaskDue.bind(null, jobId, t.id)} className="mt-2 max-w-lg">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    {t.labRelease ? "Planned release day (saves when you pick a day; clear it for none)" : "Due date (saves when you pick a day; clear it for none)"}
                    <AutoDate key={String(t.due_on ?? "")} name="due_on" defaultValue={t.due_on ?? ""} className={field + " max-w-48"} />
                  </label>
                </form>
              )}
              <form action={saveTaskDetails.bind(null, jobId, t.id)} className="mt-2 flex max-w-lg flex-col gap-2">
                <label className="flex flex-col gap-1 text-xs text-muted">
                  Who does it
                  <select name="assignee_id" defaultValue={t.assignee_id ?? ""} className={field}>
                    <option value="">No one yet</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">
                  Note
                  <textarea name="notes" rows={2} maxLength={2000} defaultValue={t.notes ?? ""} className={field + " resize-y"} />
                </label>
                <div>
                  <SubmitButton className={quiet + " text-text"}>Save</SubmitButton>
                </div>
              </form>
            </details>
          )}
        </div>
        {late && state !== "done" && <Pill tone="risk">Past due</Pill>}
        {canWork && state === "done" && (
          <form action={reopenTask.bind(null, jobId, t.id)}>
            <SubmitButton className={quiet}>Undo</SubmitButton>
          </form>
        )}
        {canWork && state !== "done" && (
          <form action={finishTask.bind(null, jobId, t.id)}>
            <SubmitButton className={state === "next" ? primary : quiet + " text-text"}>Done</SubmitButton>
          </form>
        )}
      </div>
    </li>
  );
}

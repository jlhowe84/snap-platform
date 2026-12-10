import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, PageHeader, Pill, Stat, Table, cx } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { SubmitButton } from "@/components/submit-button";
import { formatDate, startOfDayIn, todayIn } from "@/lib/dates";
import { shiftDay } from "@/lib/orders/plan";
import { STAGE_LABEL } from "@/lib/labels";
import { filterBoard, filterIsOn, isStuck, NO_ONE, STUCK_DAYS_DEFAULT, STUCK_DAYS_SETTING, WORK_STAGES, type BoardCard, type BoardFilter } from "@/lib/production/board";
import { buildFeed, type FeedItem } from "@/lib/production/feed";
import { evidenceKind } from "@/lib/production/evidence";
import { evidenceLine } from "@/lib/helper/evidence";
import { openCounts, qaLine } from "@/lib/helper/qa";
import { compLine, summarize } from "@/lib/production/comp-board";
import { loadBoard } from "@/lib/production/load";
import { folderState, lateFolders, waitedLabel, type FolderState } from "@/lib/production/folder";
import { finishTask, markDelivered, startProduction } from "./actions";

export const metadata: Metadata = { title: "Production" };

const LAB_LABEL: Record<string, string> = { marco: "Marco", alkit: "Alkit", skylab: "Skylab" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How far back the activity feed looks. */
const FEED_DAYS = 7;
const chip = "inline-flex min-h-12 items-center rounded-full border px-3 text-sm sm:min-h-0 sm:py-1";
const chipOn = "border-accent bg-accent font-semibold text-accent-ink";
const chipOff = "border-line text-muted hover:border-accent hover:text-text";
const primary = "min-h-12 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-1.5";
const quiet = "min-h-12 rounded-lg border border-line px-4 text-sm font-semibold hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5";

/**
 * The production board: every job between its last photo day and delivery.
 * A job's stage comes from its production tasks, so the way to move a job is
 * to finish its next task.
 */
export default async function ProductionPage({ searchParams }: PageProps<"/production">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const showAll = sp.all === "1";
  const table = sp.view === "table";
  const viewer = await requireStaff(OFFICE_ROLES);
  const whoParam = one(sp.who);
  const labParam = one(sp.lab);
  const filter: BoardFilter = {
    who: whoParam === "me" ? viewer.id : whoParam === NO_ONE || (whoParam && UUID.test(whoParam)) ? whoParam : null,
    late: sp.late === "1",
    stuck: sp.stuck === "1",
    lab: labParam && labParam in LAB_LABEL ? labParam : null,
  };
  // A link to this page with some of the filters changed; null or false takes one off.
  const link = (change: Record<string, string | null>) => {
    const now: Record<string, string | null> = {
      who: filter.who === viewer.id ? "me" : filter.who,
      late: filter.late ? "1" : null,
      stuck: filter.stuck ? "1" : null,
      lab: filter.lab,
      view: table ? "table" : null,
      all: showAll ? "1" : null,
      ...change,
    };
    const q = new URLSearchParams(Object.entries(now).filter((e): e is [string, string] => !!e[1])).toString();
    return q ? `/production?${q}` : "/production";
  };
  const supabase = await createClient();
  const today = todayIn(viewer.timeZone);

  const { jobs, working, board: whole } = await loadBoard(supabase, today);

  const feedSince = startOfDayIn(viewer.timeZone, shiftDay(today, -(FEED_DAYS - 1))).toISOString();
  const [{ data: stuckRow }, { data: staff }, { data: doneRows }] = await Promise.all([
    supabase.from("settings").select("value").eq("key", STUCK_DAYS_SETTING).maybeSingle(),
    supabase.from("profiles").select("id, full_name, email"),
    supabase
      .from("tasks")
      .select("id, title, job_id, completed_at, completed_by, jobs(name), playbook_steps!inner(playbooks!inner(kind))")
      .eq("status", "done")
      .eq("playbook_steps.playbooks.kind", "production")
      .gte("completed_at", feedSince)
      .order("completed_at", { ascending: false })
      .limit(60),
  ]);
  const stuckDays = typeof stuckRow?.value === "number" && stuckRow.value >= 1 ? stuckRow.value : STUCK_DAYS_DEFAULT;
  const nameOf = new Map((staff ?? []).map((p) => [p.id, p.full_name ?? p.email]));
  const firstName = (id: string) => (nameOf.get(id) ?? "Someone").split(" ")[0];
  const feed = buildFeed(
    (doneRows ?? [])
      .filter((t) => t.job_id && t.completed_at)
      .map((t): FeedItem => ({ id: t.id, title: t.title, job_id: t.job_id!, job_name: t.jobs?.name ?? "A job", completed_at: t.completed_at!, completed_by: t.completed_by })),
    viewer.timeZone,
    today,
  );
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, hour: "numeric", minute: "2-digit" });

  const board = filterBoard(whole, filter, stuckDays);
  const allCards = whole.stages.flatMap((s) => s.cards);
  const shownCards = board.stages.flatMap((s) => s.cards);
  // The people chips: me first, then everyone else who owns a next step on the board.
  const owners = [...new Set(allCards.map((c) => c.next?.assignee_id).filter((id): id is string => !!id && id !== viewer.id))].sort((a, b) =>
    firstName(a).localeCompare(firstName(b)),
  );
  const unowned = allCards.some((c) => c.next && !c.next.assignee_id);
  const labsInUse = [...new Set([...allCards, ...whole.atLab].map((c) => c.job.lab).filter((l): l is string => !!l))].sort();

  const { count: noPhotos } = await supabase
    .from("prepay_photo_cases")
    .select("id", { count: "exact", head: true })
    .is("cleared_at", null)
    .in("status", ["open", "offered", "makeup_booked"]);

  const { count: makeups } = await supabase.from("makeup_bookings").select("id", { count: "exact", head: true }).eq("status", "booked").gte("date", today);

  // What the iMac helper has seen: imports and NAS copies, shown on each card.
  const { data: seenRows } = working.length
    ? await supabase
        .from("job_folder_evidence")
        .select("job_id, import_exists, folder_created_at, upload_exists, import_done_at, upload_done_at, import_images, upload_images")
        .in("job_id", working)
    : { data: [] };
  const folderSeen = new Map((seenRows ?? []).map((r) => [r.job_id, r]));
  // The helper's team folder check: what is still open on each job.
  const [{ data: qaChecks }, { data: qaOpen }] = working.length
    ? await Promise.all([
        supabase.from("job_team_qa").select("job_id").in("job_id", working),
        supabase.from("job_qa_findings").select("job_id, severity, resolved_at").in("job_id", working).is("resolved_at", null).in("severity", ["fix", "check"]).limit(5000),
      ])
    : [{ data: [] }, { data: [] }];
  // The Teams board: how far each job's team composites are.
  const { data: compRows } = working.length
    ? await supabase.from("job_comp_teams").select("job_id, expected, cutouts, files, done_at").in("job_id", working).limit(10000)
    : { data: [] };
  const compLines = new Map(working.map((id) => [id, compLine(summarize((compRows ?? []).filter((t) => t.job_id === id)))]));
  const qaChecked = new Set((qaChecks ?? []).map((r) => r.job_id));
  const qaLines = new Map(working.map((id) => [id, qaLine(qaChecked.has(id), openCounts((qaOpen ?? []).filter((f) => f.job_id === id)))]));
  // A folder that never came is the first sign the helper has stopped.
  const now = new Date();
  const lateFolder = lateFolders(jobs, folderSeen, now);

  const inProduction = allCards.length;
  const late = allCards.filter((c) => c.late > 0).length;
  const stuck = allCards.filter((c) => isStuck(c, stuckDays)).length;
  // Columns with no jobs are hidden so the board is only as wide as it needs to be.
  const emptyColumns = [
    ...(whole.ready.length ? [] : ["Ready to start"]),
    ...board.stages.filter((s) => !s.cards.length).map((s) => STAGE_LABEL[s.stage]),
    ...(board.atLab.length ? [] : ["At the lab"]),
  ];
  const columnCount = board.stages.length + 2;
  const labs = [...new Set(board.atLab.map((c) => c.job.lab ?? ""))].sort();

  return (
    <>
      <PageHeader eyebrow="Jobs" title="Production">
        <Link href="/production/makeups" className={quiet + " inline-flex items-center"}>
          Makeups and retakes{makeups ? ` (${makeups})` : ""}
        </Link>
      </PageHeader>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Ready to start" value={whole.ready.length} hint="Photo days over, production not started" />
        <Stat
          label="In production"
          value={inProduction}
          hint={[late ? `${late} with a step past due` : "None past due", stuck ? `${stuck} stuck ${stuckDays} days or more` : null].filter(Boolean).join(" · ")}
        />
        <Stat label="At the lab" value={whole.atLab.length} hint="Released and not yet delivered" />
        <Link href="/production/no-photos" className="rounded-xl hover:ring-1 hover:ring-accent">
          <Stat label="Orders with no photos" value={noPhotos ?? 0} hint="Prepay orders waiting on a makeup or refund" />
        </Link>
      </div>

      {lateFolder.length > 0 && (
        <p role="alert" className="mb-6 rounded-lg border border-risk/40 bg-risk/10 px-4 py-3 text-sm">
          <span className="font-medium">
            {lateFolder.length === 1 ? `${lateFolder[0].job.name} has` : `${lateFolder.length} jobs have`} waited {waitedLabel(lateFolder[0].minutes)} for a job
            folder.
          </span>{" "}
          The helper on the production computer makes it within 5 minutes, so the helper may have stopped. Restart it on that computer; the folder is made on its
          next check.
        </p>
      )}

      <nav aria-label="Filter the board" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/40 p-2">
        <span className="px-1 text-xs font-semibold uppercase tracking-wider text-muted">Whose</span>
        <Chip href={link({ who: null })} on={filter.who === null}>Everyone</Chip>
        <Chip href={link({ who: "me" })} on={filter.who === viewer.id}>Mine</Chip>
        {owners.map((id) => (
          <Chip key={id} href={link({ who: id })} on={filter.who === id}>{firstName(id)}</Chip>
        ))}
        {(unowned || filter.who === NO_ONE) && <Chip href={link({ who: NO_ONE })} on={filter.who === NO_ONE}>No one</Chip>}
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <span className="px-1 text-xs font-semibold uppercase tracking-wider text-muted">Show only</span>
        <Chip href={link({ late: filter.late ? null : "1" })} on={filter.late}>Past due</Chip>
        <Chip href={link({ stuck: filter.stuck ? null : "1" })} on={filter.stuck}>Stuck</Chip>
        {labsInUse.length > 1 && (
          <>
            <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
            <span className="px-1 text-xs font-semibold uppercase tracking-wider text-muted">Lab</span>
            <Chip href={link({ lab: null })} on={filter.lab === null}>All</Chip>
            {labsInUse.map((l) => (
              <Chip key={l} href={link({ lab: l })} on={filter.lab === l}>{LAB_LABEL[l] ?? l}</Chip>
            ))}
          </>
        )}
        <span className="ml-auto flex items-center gap-2">
          {filterIsOn(filter) && (
            <span className="text-sm text-muted">
              {shownCards.length} of {inProduction} in production ·{" "}
              <Link href={link({ who: null, late: null, stuck: null, lab: null })} className="text-accent hover:underline">
                Clear
              </Link>
            </span>
          )}
          <Chip href={link({ view: null })} on={!table}>Board</Chip>
          <Chip href={link({ view: "table" })} on={table}>Table</Chip>
        </span>
      </nav>

      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="min-w-0 flex-1">
      {table ? (
        shownCards.length ? (
          <div className="rounded-xl border border-line bg-surface">
            <Table head={["Job", "Stage", "Next step", "Owner", "Due", "In stage", "Steps"]}>
              {board.stages.flatMap(({ stage, cards }) =>
                cards.map((c) => (
                  <tr key={c.job.id}>
                    <td className="px-3 py-2.5">
                      <Link href={`/production/${c.job.id}`} className="font-medium hover:text-accent">
                        {c.job.name}
                      </Link>
                      <span className="block text-xs text-muted">
                        {c.lastDay ? formatDate(c.lastDay) : "No photo day"}
                        {c.job.lab ? ` · ${LAB_LABEL[c.job.lab] ?? c.job.lab}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{STAGE_LABEL[stage]}</td>
                    <td className="px-3 py-2.5">{c.next?.title ?? (c.total ? "Every step is done" : "No steps yet")}</td>
                    <td className="px-3 py-2.5">{c.next ? (c.next.assignee_id ? firstName(c.next.assignee_id) : "No one") : ""}</td>
                    <td className={cx("px-3 py-2.5", c.next?.due_on && c.next.due_on < today && "text-risk")}>{c.next?.due_on ? formatDate(c.next.due_on) : ""}</td>
                    <td className={cx("px-3 py-2.5", isStuck(c, stuckDays) && "text-warn")}>
                      {c.daysInStage === null ? "" : c.daysInStage === 0 ? "Today" : `${c.daysInStage} ${c.daysInStage === 1 ? "day" : "days"}`}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{c.total ? `${c.done} of ${c.total}` : ""}</td>
                  </tr>
                )),
              )}
            </Table>
          </div>
        ) : (
          <Empty>{filterIsOn(filter) ? "No job in production matches these filters." : "No jobs are in production."}</Empty>
        )
      ) : (
      <>
      {/* One row of columns on a wide screen, each scrolling on its own; the
          columns stack on a phone, where a sideways board is hard to use. */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:overflow-x-auto md:pb-4">
        <Column title="Ready to start" count={board.ready.length} showEmpty={showAll}>
          {board.ready.map((c) => (
            <li key={c.job.id} className="rounded-lg border border-line bg-surface p-3 text-sm">
              <Link href={`/jobs/${c.job.id}`} className="font-medium hover:text-accent">
                {c.job.name}
              </Link>
              <p className="mt-0.5 text-muted">Last photo day {formatDate(c.lastDay)}</p>
              <form action={startProduction.bind(null, c.job.id)} className="mt-3">
                <SubmitButton className={primary + " w-full"}>Start production</SubmitButton>
              </form>
            </li>
          ))}
        </Column>

        {board.stages.map(({ stage, cards }) => (
          <Column key={stage} title={STAGE_LABEL[stage]} count={cards.length} showEmpty={showAll}>
            {cards.map((c) => (
              <StageCard
                key={c.job.id}
                card={c}
                seen={folderSeen.get(c.job.id)}
                folder={folderState(c.job, folderSeen.get(c.job.id), now)}
                owner={c.next?.assignee_id ? firstName(c.next.assignee_id) : null}
                stuck={isStuck(c, stuckDays)}
                qa={qaLines.get(c.job.id) ?? null}
                teams={stage === "composites" ? (compLines.get(c.job.id) ?? null) : null}
              />
            ))}
          </Column>
        ))}

        <Column title="At the lab" count={board.atLab.length} showEmpty={showAll}>
          {labs.map((lab) => {
            const rows = board.atLab.filter((c) => (c.job.lab ?? "") === lab);
            return (
              <li key={lab || "none"}>
                <details className="rounded-lg border border-line bg-surface">
                  <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-3 text-sm font-medium hover:text-accent">
                    <span>{lab ? (LAB_LABEL[lab] ?? lab) : "No lab set"}</span>
                    <span className="text-muted">{rows.length}</span>
                  </summary>
                  <ul className="divide-y divide-line border-t border-line px-3">
                    {rows.map((c) => (
                      <li key={c.job.id} className="py-3 text-sm">
                        <Link href={`/jobs/${c.job.id}`} className="font-medium hover:text-accent">
                          {c.job.name}
                        </Link>
                        <p className="mt-0.5 text-muted">
                          {c.lastDay ? `Photo day ${formatDate(c.lastDay)}` : "No photo day"}
                          {c.daysInStage !== null ? ` · at the lab ${c.daysInStage} ${c.daysInStage === 1 ? "day" : "days"}` : ""}
                        </p>
                        <form action={markDelivered.bind(null, c.job.id)} className="mt-2">
                          <ConfirmButton ask="Mark this job delivered?" className={quiet}>
                            Mark delivered
                          </ConfirmButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </Column>
      </div>
      {!showAll && emptyColumns.length === columnCount && (
        <Empty>{filterIsOn(filter) ? "Nothing matches these filters." : "No jobs are in production or at the lab."}</Empty>
      )}
      {emptyColumns.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
          {!showAll && emptyColumns.length < columnCount && <span>Nothing in: {emptyColumns.join(", ")}.</span>}
          <Link
            href={link({ all: showAll ? null : "1" })}
            className="inline-flex min-h-12 items-center rounded-lg border border-line px-3 font-semibold text-text hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5"
          >
            {showAll ? "Hide empty columns" : "Show all columns"}
          </Link>
        </p>
      )}
      <p className="mt-3 text-xs text-muted">
        A job moves to the next column when the steps of its stage are done, and to At the lab when its last step is done. Press Done on a card to finish
        its next step, or open the job to see every step.
      </p>
      </>
      )}
      </div>

      <aside aria-label="Activity" className="rounded-xl border border-line bg-surface p-4 xl:w-80 xl:shrink-0">
        <h2 className="flex items-baseline justify-between gap-2 font-display text-base font-semibold uppercase tracking-wider">
          <span>Activity</span>
          <span className="font-sans text-xs font-normal normal-case tracking-normal text-muted">Last {FEED_DAYS} days</span>
        </h2>
        <p className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-md bg-surface-2 px-2 py-1">
            {feed.today} {feed.today === 1 ? "step" : "steps"} done today
          </span>
          {feed.todayBy.map((p) => (
            <span key={p.id ?? "platform"} className="rounded-md bg-surface-2 px-2 py-1">
              {p.id ? firstName(p.id) : "Ticked itself"} {p.count}
            </span>
          ))}
        </p>
        {feed.days.length ? (
          feed.days.map((d) => (
            <section key={d.date} className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{d.label}</h3>
              <ul className="space-y-3">
                {d.items.map((i) => (
                  <li key={i.id} className="text-sm">
                    <p>
                      <span className="font-medium">{i.completed_by ? firstName(i.completed_by) : "Ticked itself"}</span>
                      <span className="text-muted">{i.completed_by ? " finished " : ": "}</span>
                      {i.title}
                    </p>
                    <p className="text-xs text-muted">
                      <Link href={`/production/${i.job_id}`} className="hover:text-accent">
                        {i.job_name}
                      </Link>
                      {" · "}
                      {clock.format(new Date(i.completed_at))}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="mt-4 text-sm text-muted">No production steps were finished in the last {FEED_DAYS} days.</p>
        )}
      </aside>
      </div>
    </>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: ReactNode }) {
  return (
    <Link href={href} aria-current={on ? "true" : undefined} className={cx(chip, on ? chipOn : chipOff)}>
      {children}
    </Link>
  );
}

/** One column of the board: a heading with its count, then its cards. */
function Column({ title, count, showEmpty, children }: { title: string; count: number; showEmpty: boolean; children: ReactNode }) {
  // An empty column is left off the board unless every column was asked for.
  if (!count && !showEmpty) return null;
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-line bg-surface-2/40 md:max-h-[calc(100dvh-16rem)] md:w-72 md:shrink-0">
      <h2 className="flex items-baseline justify-between gap-2 border-b border-line px-3 py-3 font-display text-base font-semibold uppercase tracking-wider text-muted">
        <span>{title}</span>
        <span className="rounded-full border border-line px-2 text-sm">{count}</span>
      </h2>
      {count ? <ul className="space-y-3 p-3 md:overflow-y-auto">{children}</ul> : <p className="p-3 text-sm text-muted">No jobs here.</p>}
    </section>
  );
}

type FolderSeen = { import_done_at: string | null; upload_done_at: string | null; import_images: number; upload_images: number | null };

function StageCard({
  card: c,
  seen,
  folder,
  owner,
  stuck,
  qa,
  teams,
}: {
  card: BoardCard;
  seen?: FolderSeen;
  folder: FolderState | null;
  owner: string | null;
  stuck: boolean;
  /** "QA: 3 to fix, 2 to check" from the helper's team folder check. */
  qa: string | null;
  /** "Teams 12 of 21, 2 to check" from the Teams board, while the job is at Composites. */
  teams: string | null;
}) {
  const at = WORK_STAGES.indexOf((c.job.production_stage === "complete" ? WORK_STAGES.at(-1)! : (c.job.production_stage ?? WORK_STAGES[0])) as (typeof WORK_STAGES)[number]);
  return (
    <li className={cx("rounded-lg border bg-surface p-3 text-sm", c.late > 0 ? "border-risk/50" : stuck ? "border-warn/50" : "border-line")}>
      <Link href={`/production/${c.job.id}`} className="font-medium hover:text-accent">
        {c.job.name}
      </Link>
      <p className="mt-0.5 text-muted">
        {c.lastDay ? `Photo day ${formatDate(c.lastDay)}` : "No photo day"}
        {c.total ? ` · ${c.done} of ${c.total} steps done` : ""}
      </p>
      {c.total > 0 && (
        <div className="mt-2 flex gap-1" role="img" aria-label={`Stage ${at + 1} of ${WORK_STAGES.length}`}>
          {WORK_STAGES.map((s, i) => (
            <span key={s} className={cx("h-1.5 flex-1 rounded-full", i < at ? "bg-ok" : i === at ? "bg-accent" : "bg-line")} />
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {c.daysInStage !== null && <Pill tone={stuck ? "warn" : "muted"}>{c.daysInStage === 0 ? "Here since today" : `Here ${c.daysInStage} ${c.daysInStage === 1 ? "day" : "days"}`}</Pill>}
        {c.closedEarly && <Pill tone="risk">Marked {c.job.status === "delivered" ? "Delivered" : "Complete"}, steps still open</Pill>}
        {c.late > 0 && <Pill tone="risk">{c.late} past due</Pill>}
        {folder?.kind === "made" && !seen?.import_done_at && <Pill tone="ok">Folder made</Pill>}
        {folder?.kind === "waiting" &&
          (folder.late ? <Pill tone="risk">No folder yet, {waitedLabel(folder.minutes)}</Pill> : <Pill>Folder: waiting for the iMac</Pill>)}
        {seen?.import_done_at && <Pill tone="ok">Imported</Pill>}
        {seen?.upload_done_at && <Pill tone="ok">On the NAS</Pill>}
        {teams && <Pill tone={teams.includes("to check") ? "warn" : "info"}>{teams}</Pill>}
        {qa && <Pill tone={qa.includes("to fix") ? "risk" : qa.includes("to check") ? "warn" : "ok"}>{qa}</Pill>}
      </div>
      {c.total === 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted">No production tasks on this job yet.</p>
          <form action={startProduction.bind(null, c.job.id)}>
            <SubmitButton className={quiet}>Add the tasks</SubmitButton>
          </form>
        </div>
      ) : c.next ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="min-w-0 flex-1">
            <span className="block text-xs uppercase tracking-wider text-muted">Next</span>
            {c.next.title}
            <span className="block text-muted">
              {owner ?? "No one yet"}
              {c.next.due_on ? ` · due ${formatDate(c.next.due_on)}` : ""}
            </span>
            {evidenceKind(c.next.rule) && (
              <span className="mt-1 block rounded-md bg-surface-2 px-2 py-1 text-xs text-muted">Ticks itself. {evidenceLine(seen ?? null)}</span>
            )}
          </p>
          <form action={finishTask.bind(null, c.job.id, c.next.id)}>
            <SubmitButton className={primary}>Done</SubmitButton>
          </form>
        </div>
      ) : (
        <p className="mt-3 text-muted">Every task is done.</p>
      )}
    </li>
  );
}

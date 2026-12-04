import { Fragment, type ReactNode } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireStaff, hasAnyRole, ADMIN_ROLES, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { daysBetween, formatDate, formatTime, startOfDayIn, todayIn } from "@/lib/dates";
import { setTaskStatus } from "./tasks/actions";
import { markRead } from "./notices/actions";
import { SubmitButton } from "@/components/submit-button";
import { jobsWaitingOnOffice } from "@/lib/portal/messages";
import { openReplies } from "@/lib/chase/open";
import { INVITE_QUIET_DAYS, quietInvites } from "@/lib/portal/invite";
import { ReplyList } from "./chase/reply-list";
import { hoursBetween, missingFor, ownerNeeds, pickNeeds, riskScore } from "@/lib/owner/view";
import { dayBefore, daysOutLabel, deadlines, focusFor, groupDays, oldestLabel, sectionOrder, type Section } from "@/lib/today/view";
import { STALE_AFTER, helperProblems, syncProblems, type SyncFact } from "@/lib/today/health";
import { loadBoard } from "@/lib/production/load";
import { folderProblems } from "@/lib/production/folder";
import { CASE_WAITING } from "@/lib/production/no-photos";
import { STAGE_LABEL } from "@/lib/labels";
import { shiftDay } from "@/lib/orders/plan";
import { KIND_LABEL, type Kind } from "@/lib/makeups/schedule";
import type { DayTotal } from "@/lib/orders/view";

const OPEN_TASKS = ["todo", "in_progress", "waiting"] as const;
const QUIET = "rounded-lg border border-line px-2.5 py-1 hover:border-accent hover:text-accent";
/** The settings that switch each background sync on, by the name its runs are recorded under. */
const SYNCS: { key: keyof typeof STALE_AFTER; setting: string; name: string; href: string; officeOnly: boolean }[] = [
  { key: "gmail", setting: "support.sync_enabled", name: "Support mail", href: "/support", officeOnly: false },
  { key: "captura", setting: "orders.sync_enabled", name: "The order sync", href: "/orders", officeOnly: true },
  { key: "google_drive", setting: "lab.invoices_enabled", name: "Lab invoice pickup", href: "/lab", officeOnly: true },
  { key: "notion_sync", setting: "notion.sync_enabled", name: "The Notion job sync", href: "/jobs/notion", officeOnly: true },
];
/** How many coming photo days the list shows before it points at the full page. */
const DAYS_SHOWN = 12;
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 ? 0 : 2 });
const none = <T,>(data: T) => Promise.resolve({ data, count: 0 as number | null });

/**
 * Today: what is happening today, what waits on someone, and what changed
 * since yesterday. One page for the desk, laid out for the role of the person
 * looking (lib/today/view.ts). Every read runs as that person, so RLS decides
 * what comes back, and reads a role cannot make are skipped.
 */
export default async function TodayPage() {
  const viewer = await requireStaff();
  // Crew with no office role live on their shifts page.
  if (!hasAnyRole(viewer, ["owner", "admin", "office", "support"])) redirect("/shifts");
  const supabase = await createClient();
  const today = todayIn(viewer.timeZone);
  const now = new Date();
  const admin = hasAnyRole(viewer, ADMIN_ROLES);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const focus = focusFor(viewer.roles);
  const yesterday = dayBefore(today);
  const since = startOfDayIn(viewer.timeZone, yesterday).toISOString();

  const [
    { data: days },
    { data: makeupsToday },
    { data: myTasks },
    { count: unassigned },
    { data: oldestTask },
    { count: drafts },
    { data: oldestDraft },
    { count: needReply },
    { data: oldestMail },
    { data: notesForMe },
    { data: answers },
    { data: recentMessages },
    chaseReplies,
    // Since yesterday.
    { count: newMail },
    { count: makeupsBooked },
    { count: tasksDone },
    { count: signed },
    { count: rosterFiles },
    { count: formsIn },
    { data: orderDays },
    // Production, deadlines and health.
    production,
    { count: noPhotos },
    { count: makeupsWeek },
    { data: owedRows },
    { data: holdRows },
    { count: invoicesToCheck },
    { data: syncRows },
    { data: syncSettings },
    { data: helpers },
  ] = await Promise.all([
    supabase
      .from("photo_days")
      .select("id, date, start_time, end_time, location_name, city, stations, job_id, jobs(name, organizations(name)), shifts(status)")
      .gte("date", today)
      .eq("status", "scheduled")
      .order("date")
      .order("start_time", { nullsFirst: false })
      .limit(80),
    supabase
      .from("makeup_bookings")
      .select("id, start_time, player, kind, league, team")
      .eq("date", today)
      .eq("status", "booked")
      .order("start_time")
      .limit(60),
    supabase
      .from("tasks")
      .select("id, title, due_on, job_id, support_conversation_id, jobs(name)")
      .eq("assignee_id", viewer.id)
      .in("status", OPEN_TASKS)
      .order("due_on", { nullsFirst: false })
      .order("created_at")
      .limit(12),
    supabase.from("tasks").select("id", { count: "exact", head: true }).is("assignee_id", null).in("status", OPEN_TASKS),
    supabase.from("tasks").select("created_at").is("assignee_id", null).in("status", OPEN_TASKS).order("created_at").limit(1).maybeSingle(),
    supabase.from("agent_actions").select("id", { count: "exact", head: true }).eq("status", "proposed"),
    supabase.from("agent_actions").select("created_at").eq("status", "proposed").order("created_at").limit(1).maybeSingle(),
    supabase.from("support_conversations").select("id", { count: "exact", head: true }).in("status", ["new", "open"]),
    supabase
      .from("support_conversations")
      .select("last_inbound_at")
      .in("status", ["new", "open"])
      .not("last_inbound_at", "is", null)
      .order("last_inbound_at")
      .limit(1)
      .maybeSingle(),
    // Notes a teammate left for this person that nobody has answered yet.
    supabase
      .from("support_messages")
      .select("id, body_text, sent_at, author_id, conversation_id, support_conversations(subject)")
      .eq("for_profile_id", viewer.id)
      .is("answered_at", null)
      .order("sent_at")
      .limit(20),
    // Answers to notes this person left, not yet read.
    supabase
      .from("notices")
      .select("id, title, detail, href, created_at")
      .eq("profile_id", viewer.id)
      .eq("kind", "support.answered")
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(10),
    // Leagues whose last portal message has no answer yet. Office-only notes do not count as an answer.
    office
      ? supabase.from("job_messages").select("job_id, author_kind, created_at, jobs(name)").eq("internal", false).order("created_at", { ascending: false }).limit(400)
      : none(null),
    // Replies to chase emails with a promised date to accept, or a job to pick (RLS: staff only).
    openReplies(supabase),
    supabase.from("support_conversations").select("id", { count: "exact", head: true }).gte("created_at", since),
    supabase.from("makeup_bookings").select("id", { count: "exact", head: true }).gte("created_at", since).neq("status", "cancelled").eq("imported", false),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("status", "done").gte("completed_at", since),
    office ? supabase.from("agreement_signatures").select("id", { count: "exact", head: true }).gte("signed_at", since) : none(null),
    office ? supabase.from("roster_files").select("id", { count: "exact", head: true }).gte("uploaded_at", since) : none(null),
    office ? supabase.from("planning_forms").select("job_id", { count: "exact", head: true }).gte("submitted_at", since) : none(null),
    office ? supabase.rpc("order_daily_totals", { p_from: yesterday, p_to: today }) : none(null),
    office ? loadBoard(supabase, today) : Promise.resolve(null),
    office
      ? supabase.from("prepay_photo_cases").select("id", { count: "exact", head: true }).is("cleared_at", null).in("status", [...CASE_WAITING])
      : none(null),
    supabase.from("makeup_bookings").select("id", { count: "exact", head: true }).eq("status", "booked").gte("date", today).lte("date", shiftDay(today, 7)),
    // Money owed with a date in the next two weeks, or already past it.
    office
      ? supabase
          .from("job_obligations")
          .select("id, title, due_on, amount, direction, job_id, jobs(name)")
          .eq("status", "open")
          .lte("due_on", shiftDay(today, 14))
          .order("due_on")
          .limit(40)
      : none(null),
    office
      ? supabase.from("date_holds").select("id, job_id, expires_on, jobs(name)").eq("status", "held").lte("expires_on", shiftDay(today, 7)).order("expires_on").limit(40)
      : none(null),
    office ? supabase.from("lab_invoices").select("id", { count: "exact", head: true }).eq("needs_check", true) : none(null),
    supabase.from("integration_status").select("integration, last_success_at, last_error").in("integration", SYNCS.map((x) => x.key)),
    supabase.from("settings").select("key, value").in("key", SYNCS.map((x) => x.setting)),
    admin ? supabase.from("helper_devices").select("name, last_seen_at, last_report").is("revoked_at", null) : none(null),
  ]);

  const todays = (days ?? []).filter((d) => d.date === today);
  const coming = (days ?? []).filter((d) => d.date > today);
  const soon = (days ?? []).filter((d) => daysBetween(today, d.date) <= 14);
  const authorIds = [...new Set((notesForMe ?? []).map((n) => n.author_id).filter((x): x is string => !!x))];

  // Second round: what depends on the first. The owner's extra reads ride along.
  const [{ data: ready }, { data: notionRows }, { data: authors }, { data: sync }, { count: lateTasks }, { count: openTasks }, { data: customerMail }, { data: folderRows }] =
    await Promise.all([
      soon.length
        ? supabase.from("photo_day_readiness").select("photo_day_id, agreement_signed, planning_form, roster, schedule").in("photo_day_id", soon.map((d) => d.id))
        : none([]),
      // Jobs still planned in Notion have nothing to show here yet; that is not a gap.
      office && soon.length
        ? supabase.from("notion_job_rows").select("job_id").in("job_id", [...new Set(soon.map((d) => d.job_id))])
        : none([]),
      authorIds.length ? supabase.from("profiles").select("id, full_name").in("id", authorIds) : none([]),
      admin ? supabase.from("captura_order_sync").select("last_run_at, last_error").maybeSingle() : none(null),
      admin ? supabase.from("tasks").select("id", { count: "exact", head: true }).in("status", OPEN_TASKS).lt("due_on", today) : none(null),
      admin ? supabase.from("tasks").select("id", { count: "exact", head: true }).in("status", OPEN_TASKS) : none(null),
      // Customer support only: planning mail has no reply-time target.
      admin
        ? supabase.from("support_conversations").select("last_inbound_at, assignee_id").eq("kind", "customer").in("status", ["new", "open"]).limit(2000)
        : none(null),
      // What the helper has seen of the jobs in production, to notice a folder that never came.
      office && production?.working.length
        ? supabase.from("job_folder_evidence").select("job_id, import_exists, folder_created_at, upload_exists, import_done_at, upload_done_at").in("job_id", production.working)
        : none([]),
    ]);

  const switchedOn = new Map((syncSettings ?? []).map((x) => [x.key, x.value === true]));
  const ranBy = new Map((syncRows ?? []).map((r) => [r.integration, r]));
  const syncFacts: SyncFact[] = SYNCS.filter((x) => office || !x.officeOnly).map((x) => ({
    key: x.key,
    name: x.name,
    href: x.href,
    on: switchedOn.get(x.setting) ?? false,
    lastSuccessAt: ranBy.get(x.key)?.last_success_at ?? null,
    lastError: ranBy.get(x.key)?.last_error ?? null,
    staleAfterHours: STALE_AFTER[x.key],
  }));
  // A job folder that is late is the first sign the helper has stopped.
  const folderJobs = (production?.jobs ?? []).filter((j) => j.status === "in_production");
  const folderEvidence = new Map((folderRows ?? []).map((r) => [r.job_id, r]));
  const lateFolderLines = folderProblems(folderJobs, folderEvidence, now);
  const problems = [
    ...syncProblems(syncFacts, now),
    ...lateFolderLines,
    ...helperProblems(
      (helpers ?? []).map((h) => {
        const report = (h.last_report ?? {}) as { photo_import?: unknown; nas?: unknown; problem?: unknown };
        return { name: h.name, lastSeenAt: h.last_seen_at, photoImport: report.photo_import, nas: report.nas, problem: report.problem };
      }),
      now,
      { folderWaiting: lateFolderLines.length > 0 },
    ),
  ];

  const board = production?.board ?? null;
  const boardColumns = board
    ? [
        { label: "Ready to start", count: board.ready.length, late: 0 },
        ...board.stages.map((x) => ({ label: STAGE_LABEL[x.stage], count: x.cards.length, late: x.cards.filter((c) => c.late > 0).length })),
        { label: "At the lab", count: board.atLab.length, late: 0 },
      ]
    : [];
  const boardJobs = boardColumns.reduce((n, c) => n + c.count, 0);
  const boardLate = boardColumns.reduce((n, c) => n + c.late, 0);

  const due = deadlines(
    (owedRows ?? []).map((o) => ({ ...o, jobName: (o.jobs as { name: string } | null)?.name ?? null })),
    (holdRows ?? []).map((h) => ({ ...h, jobName: (h.jobs as { name: string } | null)?.name ?? null })),
  );
  // Invoices the reader could not make add up. Skipped emails are left to the Lab costs page: they never clear.
  const labPapers = invoicesToCheck ?? 0;

  const readyBy = new Map((ready ?? []).map((r) => [r.photo_day_id, r]));
  const inNotion = new Set((notionRows ?? []).map((r) => r.job_id));
  const authorName = new Map((authors ?? []).map((p) => [p.id, p.full_name]));
  const leagueWaiting = jobsWaitingOnOffice(recentMessages ?? []);

  // Portal invites that were emailed and have sat unopened. A person decides
  // what to do about each: nothing is sent on its own.
  const { data: unopened } = office
    ? await supabase
        .from("portal_links")
        .select("job_id, contact_id, created_at, expires_at, last_used_at, revoked_at, emailed_at, emailed_test, contacts(full_name), jobs(name, status)")
        .not("emailed_at", "is", null)
        .eq("emailed_test", false)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .limit(500)
    : { data: [] };
  const quietJobs = [...new Set((unopened ?? []).map((l) => l.job_id))];
  // Getting in with any link counts, so a contact who used an older one is left alone.
  const { data: usedLinks } = quietJobs.length
    ? await supabase
        .from("portal_links")
        .select("job_id, contact_id, created_at, expires_at, last_used_at, revoked_at, emailed_at, emailed_test")
        .in("job_id", quietJobs)
        .not("last_used_at", "is", null)
        .limit(1000)
    : { data: [] };
  const quiet = quietInvites(
    [
      ...(unopened ?? []).filter((l) => !["cancelled", "released", "archived", "complete"].includes((l.jobs as { status: string } | null)?.status ?? "")),
      ...(usedLinks ?? []).map((l) => ({ ...l, contacts: null, jobs: null })),
    ],
    new Date(),
  );

  const crewOf = (d: { shifts: { status: string }[] | null }) => {
    const live = (d.shifts ?? []).filter((x) => x.status !== "cancelled");
    return {
      total: live.length,
      filled: live.filter((x) => x.status === "filled").length,
      drafts: live.filter((x) => x.status === "draft").length,
    };
  };
  const toPublish = soon.reduce((n, d) => n + crewOf(d).drafts, 0);
  const toFill = soon.reduce((n, d) => n + crewOf(d).total - crewOf(d).filled - crewOf(d).drafts, 0);
  const noCrew = soon.filter((d) => crewOf(d).total === 0).length;
  const crewGaps = toPublish + toFill + noCrew;

  const jobName = (d: { jobs: unknown }) => (d.jobs as { name: string; organizations: { name: string } | null } | null)?.name ?? "Job";
  const crewPill = (d: { id: string; shifts: { status: string }[] | null }) => {
    const c = crewOf(d);
    const pill = (
      <Pill tone={!c.total ? "warn" : c.filled === c.total ? "ok" : c.drafts ? "warn" : "info"}>
        {!c.total ? "No shifts yet" : `Crew ${c.filled} of ${c.total}${c.drafts ? `, ${c.drafts} not published` : ""}`}
      </Pill>
    );
    // Only the office can open the staffing page.
    return office ? <Link href={`/staffing/${d.id}`}>{pill}</Link> : pill;
  };
  const planningPill = (d: { id: string; job_id: string }) => {
    const gaps = missingFor(readyBy.get(d.id) ?? undefined);
    if (!gaps.length) return <Pill tone="ok">Planning in</Pill>;
    // Nothing at all on a job that Notion still plans is expected, not a gap.
    if (gaps.length === 4 && inNotion.has(d.job_id)) return <span className="text-xs text-muted">Planned in Notion</span>;
    return <Pill tone="warn">Missing {gaps.join(", ")}</Pill>;
  };

  // The owner's top needs, by the same rules as Owner home.
  let needs: ReturnType<typeof pickNeeds> = [];
  if (admin) {
    const syncHours = sync?.last_run_at ? hoursBetween(sync.last_run_at, now) : null;
    const syncOn = switchedOn.get("orders.sync_enabled") ?? false;
    const waitingMail = customerMail ?? [];
    const oldestCustomer = waitingMail.map((c) => c.last_inbound_at).filter((x): x is string => !!x).sort()[0] ?? null;
    const weekRisks = (days ?? [])
      .map((d) => {
        const c = crewOf(d);
        const day = {
          name: jobName(d),
          date: d.date,
          daysOut: daysBetween(today, d.date),
          missing: missingFor(readyBy.get(d.id) ?? undefined),
          crewOpen: c.total - c.filled,
          noCrew: c.total === 0,
        };
        return { ...day, score: riskScore(day) };
      })
      .filter((d) => d.daysOut <= 7 && d.score > 0)
      .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
    needs = pickNeeds(
      ownerNeeds({
        syncError: !!sync?.last_error,
        syncStale: syncOn && (syncHours === null || syncHours > 13),
        syncHours,
        thisWeek: weekRisks.map((d) => ({ name: d.name, dateLabel: formatDate(d.date) })),
        drafts: drafts ?? 0,
        draftHours: oldestDraft?.created_at ? hoursBetween(oldestDraft.created_at, now) : 0,
        supportOpen: waitingMail.length,
        supportUnassigned: waitingMail.filter((c) => !c.assignee_id).length,
        supportHours: oldestCustomer ? hoursBetween(oldestCustomer, now) : 0,
        labToCheck: invoicesToCheck ?? 0,
        lateTasks: lateTasks ?? 0,
        openTasks: openTasks ?? 0,
        risksHref: "/owner#risks",
      }),
    );
  }

  const orderTotals = ((orderDays ?? []) as DayTotal[]).reduce(
    (t, d) => ({ orders: t.orders + d.orders, gross: t.gross + (Number(d.gross) || 0) }),
    { orders: 0, gross: 0 },
  );
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, weekday: "short", hour: "numeric", minute: "2-digit" });
  const groups = groupDays(coming.slice(0, DAYS_SHOWN), today);
  const notesCount = (notesForMe?.length ?? 0) + (answers?.length ?? 0);

  const sections: Record<Section, ReactNode> = {
    today: (
      <Card
        key="today"
        title="Happening today"
        action={<Link href="/calendar" className="text-sm text-accent hover:underline">Calendar</Link>}
      >
        {todays.length || makeupsToday?.length ? (
          <div className="space-y-4">
            {todays.length > 0 && (
              <ul className="divide-y divide-line">
                {todays.map((d) => {
                  const org = (d.jobs as { organizations: { name: string } | null } | null)?.organizations?.name;
                  return (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                      <div className="min-w-0">
                        <p className="text-sm text-accent">
                          {formatTime(d.start_time) ?? "Time to confirm"}
                          {d.end_time ? ` to ${formatTime(d.end_time)}` : ""}
                        </p>
                        <Link href={`/jobs/${d.job_id}`} className="font-medium hover:text-accent">{jobName(d)}</Link>
                        <p className="text-sm text-muted">
                          {[org, d.location_name, d.city, d.stations > 1 && `${d.stations} stations`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        {crewPill(d)}
                        <Link href={`/field/${d.id}`} className={QUIET}>Day view</Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {makeupsToday && makeupsToday.length > 0 && (
              <div>
                <p className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">
                    {makeupsToday.length} makeup and retake session{makeupsToday.length === 1 ? "" : "s"} at the studio
                  </span>
                  <Link href="/production/makeups" className="text-accent hover:underline">Open Makeups</Link>
                </p>
                <ul className="divide-y divide-line">
                  {makeupsToday.slice(0, 8).map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="text-accent">{formatTime(m.start_time)}</span> {m.player}
                        <span className="text-muted">{[m.league, m.team].filter(Boolean).length ? ` · ${[m.league, m.team].filter(Boolean).join(", ")}` : ""}</span>
                      </span>
                      <Pill>{KIND_LABEL[m.kind as Kind] ?? m.kind}</Pill>
                    </li>
                  ))}
                </ul>
                {makeupsToday.length > 8 && <p className="mt-1 text-xs text-muted">And {makeupsToday.length - 8} more.</p>}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">
            No photo days or makeups today.
            {coming[0] ? ` Next photo day: ${jobName(coming[0])}, ${formatDate(coming[0].date, { weekday: true })} (${daysOutLabel(today, coming[0].date)}).` : ""}
          </p>
        )}
      </Card>
    ),

    needs:
      admin && needs.length > 0 ? (
        <Card key="needs" title="Needs you" action={<Link href="/owner" className="text-sm text-accent hover:underline">Owner home</Link>}>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {needs.map((n) => (
              <li key={n.key}>
                <Link href={n.href} className="block h-full rounded-xl border border-accent/50 bg-accent/10 p-4 transition-colors hover:border-accent">
                  <p className="font-medium">{n.title}</p>
                  {n.detail && <p className="mt-1 text-sm text-muted">{n.detail}</p>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null,

    // What needs someone. Each tile opens the page where it gets done.
    tiles: (
      <div key="tiles" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Need href="/support" count={needReply ?? 0} label="Support waiting for a reply" oldest={needReply ? oldestLabel(oldestMail?.last_inbound_at, now) : null} />
        <Need href="/queue" count={drafts ?? 0} label="Drafts waiting for a decision" oldest={drafts ? oldestLabel(oldestDraft?.created_at, now) : null} />
        <Need
          href="/tasks?view=unassigned"
          count={unassigned ?? 0}
          label="Tasks nobody has picked up"
          oldest={unassigned ? oldestLabel(oldestTask?.created_at, now) : null}
        />
        {office && (
          <Need
            href="/staffing"
            count={crewGaps}
            label={
              crewGaps
                ? [toPublish && `${toPublish} shifts to publish`, toFill && `${toFill} to fill`, noCrew && `${noCrew} days with no shifts`].filter(Boolean).join(", ") +
                  ", next 14 days"
                : "Crew gaps, next 14 days"
            }
          />
        )}
      </div>
    ),

    production:
      office && board ? (
        <Card key="production" title="Production" action={<Link href="/production" className="text-sm text-accent hover:underline">Open the board</Link>}>
          {boardJobs ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {boardColumns
                .filter((c) => c.count > 0)
                .map((c) => (
                  <li key={c.label} className="rounded-lg border border-line p-3">
                    <p className="font-display text-2xl font-semibold leading-none">{c.count}</p>
                    <p className="mt-1 text-sm text-muted">{c.label}</p>
                    {c.late > 0 && <p className="mt-1 text-xs text-risk">{c.late} with late tasks</p>}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No jobs are in production or at the lab.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {boardLate > 0 && <Pill tone="risk">{boardLate} job{boardLate === 1 ? "" : "s"} with late tasks</Pill>}
            <Link href="/production/no-photos">
              <Pill tone={noPhotos ? "warn" : "muted"}>{noPhotos ?? 0} prepay order{noPhotos === 1 ? "" : "s"} with no photos</Pill>
            </Link>
            <Link href="/production/makeups">
              <Pill tone={makeupsWeek ? "info" : "muted"}>{makeupsWeek ?? 0} makeup{makeupsWeek === 1 ? "" : "s"} and retakes booked, next 7 days</Pill>
            </Link>
          </div>
        </Card>
      ) : null,

    notes:
      notesCount > 0 ? (
        <Card key="notes" title={`Notes for you (${notesCount})`} action={<Link href="/notices" className="text-sm text-accent hover:underline">All notices</Link>}>
          <ul className="divide-y divide-line">
            {(notesForMe ?? []).map((n) => {
              const subject = (n.support_conversations as { subject: string } | null)?.subject ?? "Conversation";
              return (
                <li key={n.id} className="py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/support/${n.conversation_id}`} className="min-w-0 font-medium hover:text-accent">{subject}</Link>
                    <Pill tone="warn">Waiting on you, {stamp.format(new Date(n.sent_at))}</Pill>
                  </div>
                  <p className="mt-1 line-clamp-2 text-muted">
                    {(n.author_id && authorName.get(n.author_id)) || "A teammate"}: {n.body_text}
                  </p>
                </li>
              );
            })}
            {(answers ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone="ok">Answered</Pill>
                    {a.href ? <Link href={a.href} className="font-medium hover:text-accent">{a.title}</Link> : <span className="font-medium">{a.title}</span>}
                  </p>
                  {a.detail && <p className="mt-1 line-clamp-2 text-muted">{a.detail}</p>}
                </div>
                <form action={markRead.bind(null, a.id)}>
                  <SubmitButton className={QUIET}>Got it</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null,

    tasks: (
      <Card key="tasks" title={`My tasks (${myTasks?.length ?? 0})`} action={<Link href="/tasks" className="text-sm text-accent hover:underline">All tasks</Link>}>
        {myTasks?.length ? (
          <ul className="divide-y divide-line">
            {myTasks.map((t) => {
              const late = !!t.due_on && t.due_on < today;
              const job = t.jobs as { name: string } | null;
              return (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{t.title}</p>
                    {t.support_conversation_id ? (
                      <Link href={`/support/${t.support_conversation_id}`} className="text-muted hover:text-accent">Open the conversation</Link>
                    ) : (
                      t.job_id && job && <Link href={`/jobs/${t.job_id}`} className="text-muted hover:text-accent">{job.name}</Link>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {t.due_on && <Pill tone={late ? "risk" : "muted"}>{late ? "Was due" : "Due"} {formatDate(t.due_on)}</Pill>}
                    <form action={setTaskStatus.bind(null, t.id, "done")}>
                      <SubmitButton className={QUIET}>Done</SubmitButton>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Nothing assigned to you right now.</Empty>
        )}
      </Card>
    ),

    replies:
      chaseReplies.length > 0 ? (
        <Card key="replies" title={`League replies to look at (${chaseReplies.length})`}>
          <ReplyList replies={chaseReplies} timeZone={viewer.timeZone} canAct={office} showJob />
        </Card>
      ) : null,

    leagues:
      leagueWaiting.length > 0 || quiet.length > 0 ? (
        <Fragment key="leagues">
          {leagueWaiting.length > 0 ? (
        <Card title={`Leagues waiting for a reply (${leagueWaiting.length})`}>
          <ul className="divide-y divide-line">
            {leagueWaiting.map((m) => (
              <li key={m.job_id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <Link href={`/jobs/${m.job_id}#conversation`} className="font-medium hover:text-accent">
                  {(m.jobs as { name: string } | null)?.name ?? "Job"}
                </Link>
                <Pill tone="warn">Wrote in the portal {formatDate(todayIn(viewer.timeZone, new Date(m.created_at)))}</Pill>
              </li>
            ))}
          </ul>
        </Card>
          ) : null}
          {quiet.length > 0 && (
            <Card title={`Portal invites not opened (${quiet.length})`}>
              <p className="mb-2 text-sm text-muted">
                Emailed {INVITE_QUIET_DAYS} or more days ago and the link has not been used. Send a reminder, or call.
              </p>
              <ul className="divide-y divide-line">
                {quiet.map((q) => (
                  <li key={`${q.jobId}:${q.contactId}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                    <span>
                      <Link href={`/jobs/${q.jobId}#portal`} className="font-medium hover:text-accent">
                        {(q.link.jobs as { name: string } | null)?.name ?? "Job"}
                      </Link>
                      <span className="text-muted"> · {(q.link.contacts as { full_name: string } | null)?.full_name ?? "Contact"}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <Pill tone="warn">Sent {q.status.daysSince} days ago</Pill>
                      <Link href={`/support/new?job=${q.jobId}&invite=reminder&contact=${q.contactId}`} className="font-semibold text-accent hover:underline">
                        Send a reminder
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </Fragment>
      ) : null,

    days: (
      <Card
        key="days"
        title="Next photo days"
        action={office ? <Link href="/photo-days" className="text-sm text-accent hover:underline">All photo days</Link> : undefined}
      >
        {groups.length ? (
          <div className="space-y-5">
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                  {g.label} ({g.days.length})
                </h3>
                <ul className="divide-y divide-line">
                  {g.days.map((d) => {
                    const org = (d.jobs as { organizations: { name: string } | null } | null)?.organizations?.name;
                    const near = daysBetween(today, d.date) <= 14;
                    return (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <div className="min-w-0">
                          <Link href={`/jobs/${d.job_id}`} className="font-medium hover:text-accent">{jobName(d)}</Link>
                          <p className="text-sm text-muted">{[org, d.location_name, d.city].filter(Boolean).join(" · ")}</p>
                        </div>
                        <div className="text-right text-sm">
                          <p>
                            {formatDate(d.date, { weekday: true })} <span className="text-muted">· {daysOutLabel(today, d.date)}</span>
                          </p>
                          <p className="text-muted">{formatTime(d.start_time) ?? "Time to confirm"}</p>
                        </div>
                        {near && (
                          <div className="flex w-full flex-wrap items-center gap-2">
                            {planningPill(d)}
                            {crewPill(d)}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {coming.length > DAYS_SHOWN && (
              <p className="text-xs text-muted">
                Showing the next {DAYS_SHOWN}. {office ? "The rest are on Photo days." : "The rest are on the Calendar."}
              </p>
            )}
          </div>
        ) : (
          <Empty>{todays.length ? "No more photo days on the calendar after today." : "No photo days on the calendar from today on."}</Empty>
        )}
      </Card>
    ),
  };

  return (
    <>
      <PageHeader eyebrow={formatDate(today, { weekday: true })} title={`Hi, ${firstName(viewer.name)}`} />

      {/* Says nothing while every sync is running. */}
      {problems.length > 0 && (
        <ul className="mb-6 space-y-1 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm" aria-label="Something is not running">
          {problems.map((p) => (
            <li key={p.key}>
              <Link href={p.href} className="hover:text-accent">
                <span className="font-medium text-warn">Check:</span> {p.text}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">{sectionOrder(focus).map((s) => sections[s])}</div>

        <div className="min-w-0 space-y-6">
          {office && (
            <Card title="Coming due" action={<Link href="/obligations" className="text-sm text-accent hover:underline">Owed</Link>}>
              {due.length || labPapers ? (
                <ul className="divide-y divide-line text-sm">
                  {due.slice(0, 8).map((d) => {
                    const late = d.date < today;
                    return (
                      <li key={d.key}>
                        <Link href={d.href} className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:text-accent">
                          <span className="min-w-0">
                            <span className="font-medium">{d.title}</span>
                            <span className="block text-muted">{d.detail}</span>
                          </span>
                          <Pill tone={late ? "risk" : daysBetween(today, d.date) <= 3 ? "warn" : "muted"}>
                            {late ? `Was due ${formatDate(d.date)}` : d.date === today ? "Today" : formatDate(d.date)}
                          </Pill>
                        </Link>
                      </li>
                    );
                  })}
                  {labPapers > 0 && (
                    <li>
                      <Link href="/lab/invoices?check=1" className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:text-accent">
                        <span className="font-medium">Lab invoices to check</span>
                        <span className="text-muted">{labPapers}</span>
                      </Link>
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nothing owed or held is due in the next two weeks.</p>
              )}
              {due.length > 8 && <p className="mt-2 text-xs text-muted">And {due.length - 8} more on Owed and the Calendar.</p>}
            </Card>
          )}
          <Card title="Since yesterday">
            <ul className="divide-y divide-line text-sm">
              {office && (
                <Since
                  href="/orders"
                  label="Orders"
                  value={orderTotals.orders}
                  hint={orderTotals.orders ? usd(orderTotals.gross) : undefined}
                />
              )}
              <Since href="/support" label="New conversations" value={newMail ?? 0} />
              {office && <Since href="/jobs" label="Agreements signed" value={signed ?? 0} />}
              {office && <Since href="/jobs" label="Planning forms in" value={formsIn ?? 0} />}
              {office && <Since href="/jobs" label="Roster files received" value={rosterFiles ?? 0} />}
              <Since href="/production/makeups" label="Makeups and retakes booked" value={makeupsBooked ?? 0} />
              <Since href="/tasks?view=done" label="Tasks finished" value={tasksDone ?? 0} />
            </ul>
            <p className="mt-3 text-xs text-muted">
              Counted from the start of {formatDate(yesterday, { weekday: true })}.
              {office ? " Orders are as of the last order sync." : ""}
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}

/** One thing waiting: a count that opens the page where it gets done. */
function Need({ href, count, label, oldest }: { href: string; count: number; label: string; oldest?: string | null }) {
  return (
    <Link
      href={href}
      className={
        "rounded-xl border p-4 transition-colors hover:border-accent " +
        (count ? "border-accent/50 bg-accent/10" : "border-line bg-surface")
      }
    >
      <p className={"font-display text-4xl font-semibold leading-none " + (count ? "" : "text-muted")}>{count}</p>
      <p className="mt-2 text-sm text-muted">{label}</p>
      {oldest && <p className="mt-1 text-xs text-accent">{oldest}</p>}
    </Link>
  );
}

/** One line of what changed: a count that opens where it lives. */
function Since({ href, label, value, hint }: { href: string; label: string; value: number; hint?: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-3 py-2.5 hover:text-accent">
        <span className={value ? "" : "text-muted"}>{label}</span>
        <span className="flex items-baseline gap-2">
          {hint && <span className="text-xs text-muted">{hint}</span>}
          <span className={"font-display text-2xl font-semibold leading-none " + (value ? "" : "text-muted")}>{value}</span>
        </span>
      </Link>
    </li>
  );
}

function firstName(name: string) {
  return name.includes("@") ? name.split("@")[0] : name.split(" ")[0];
}

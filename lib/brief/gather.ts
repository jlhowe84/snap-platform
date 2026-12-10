import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { daysBetween, formatDate, startOfDayIn } from "@/lib/dates";
import { STAGE_LABEL } from "@/lib/labels";
import { jobsWaitingOnOffice } from "@/lib/portal/messages";
import { buildBoard, isStuck, STUCK_DAYS_DEFAULT, STUCK_DAYS_SETTING, type BoardJob, type BoardTask } from "@/lib/production/board";
import { CASE_WAITING } from "@/lib/production/no-photos";
import { shiftDay } from "@/lib/orders/plan";
import { change, yearBefore, type DayTotal } from "@/lib/orders/view";
import { hoursBetween, missingFor, ownerNeeds, pickNeeds, riskScore, waitLabel } from "@/lib/owner/view";
import { STALE_AFTER, SYNCS, syncProblems, type SyncFact } from "@/lib/today/health";
import type { BriefFacts, MailItem } from "./facts";

// Reads the brief's facts for one company. Every read names the company, so
// it is right for the daily job (service role, no RLS) and for an owner
// pressing "Write it again" (their own session, where RLS agrees).

type Db = SupabaseClient<Database>;
const OPEN_TASKS = ["todo", "in_progress", "waiting"] as const;
const OPEN_MAIL = ["new", "open"] as const;
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 ? 0 : 2 });

export type GatherArgs = {
  db: Db;
  companyId: string;
  companyName: string;
  timeZone: string;
  today: string;
  now: Date;
  /** Orders per day between two dates, for this company. */
  orderTotals: (from: string, to: string) => Promise<DayTotal[] | null>;
};

function sum(days: DayTotal[], from: string, to: string) {
  let orders = 0;
  let gross = 0;
  for (const d of days) {
    if (d.order_date < from || d.order_date > to) continue;
    orders += d.orders;
    gross += Number(d.gross) || 0;
  }
  return { orders, gross: Math.round(gross * 100) / 100 };
}

type MailRow = { id: string; subject: string | null; customer_name: string | null; category: string | null; sentiment: string | null; last_inbound_at: string | null; assignee_id: string | null };

/** One desk's open mail: how much, how long the oldest has waited, and the few that have waited longest. */
function desk(rows: MailRow[], now: Date, show: number) {
  const waited = rows.filter((r) => r.last_inbound_at).sort((x, y) => x.last_inbound_at!.localeCompare(y.last_inbound_at!));
  const hours = waited.length ? hoursBetween(waited[0].last_inbound_at!, now) : 0;
  const longest: MailItem[] = waited.slice(0, show).map((r) => ({
    subject: (r.subject ?? "").trim().slice(0, 100) || "No subject",
    from: r.customer_name?.trim().slice(0, 60) || null,
    about: r.category,
    wait: waitLabel(hoursBetween(r.last_inbound_at!, now)),
    link: `/support/${r.id}`,
  }));
  return { open: rows.length, hours, oldestWait: waited.length ? waitLabel(hours) : null, longest };
}

export async function gatherBriefFacts(a: GatherArgs): Promise<BriefFacts> {
  const { db, companyId: c, today, now } = a;
  const horizon = shiftDay(today, 21);
  const yesterday = shiftDay(today, -1);
  const weekFrom = shiftDay(today, -7);
  const since = startOfDayIn(a.timeZone, yesterday).toISOString();
  const mailCols = "id, subject, customer_name, category, sentiment, last_inbound_at, assignee_id";
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: a.timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  const [
    { data: owners },
    { data: sync },
    { data: oldestOrder },
    recent,
    before,
    { data: coming },
    { count: drafts },
    { data: oldestDraft },
    { data: openSupport },
    { count: labToCheck },
    { data: settings },
    { data: syncRows },
    { count: openTasks },
    { count: lateTasks },
    { data: dueSoon },
    { data: labReleases },
    { data: planningMail },
    { count: newSupport },
    { count: newPlanningMail },
    { data: portalMessages },
    { data: replies },
    { data: holds },
    { count: signed },
    { count: formsIn },
    { count: rosterFiles },
    { data: money },
    { data: boardJobs },
    { count: noPhotos },
    { count: proofsOut },
    { count: makeupsToday },
    { count: makeupsWeek },
    { count: payWaiting },
    { data: stuckSetting },
  ] = await Promise.all([
    db.from("profile_roles").select("profiles!profile_roles_profile_id_fkey(full_name, active)").eq("company_id", c).eq("role", "owner").order("granted_at").limit(5),
    db.from("captura_order_sync").select("history_done, last_run_at, last_error").eq("company_id", c).maybeSingle(),
    db.from("captura_orders").select("order_date").eq("company_id", c).order("order_date").limit(1).maybeSingle(),
    a.orderTotals(weekFrom, yesterday),
    a.orderTotals(yearBefore(weekFrom), yearBefore(yesterday)),
    db
      .from("photo_days")
      .select("id, date, job_id, jobs(name), shifts(status)")
      .eq("company_id", c)
      .gte("date", today)
      .lte("date", horizon)
      .eq("status", "scheduled")
      .order("date")
      .limit(200),
    db.from("agent_actions").select("id", { count: "exact", head: true }).eq("company_id", c).eq("status", "proposed"),
    db.from("agent_actions").select("created_at").eq("company_id", c).eq("status", "proposed").order("created_at").limit(1).maybeSingle(),
    db.from("support_conversations").select(mailCols).eq("company_id", c).eq("kind", "customer").in("status", OPEN_MAIL).limit(2000),
    db.from("lab_invoices").select("id", { count: "exact", head: true }).eq("company_id", c).eq("needs_check", true),
    db.from("settings").select("key, value").eq("company_id", c).in("key", SYNCS.map((x) => x.setting)),
    db.from("integration_status").select("integration, last_success_at, last_error").eq("company_id", c).in("integration", SYNCS.map((x) => x.key)),
    db.from("tasks").select("id", { count: "exact", head: true }).eq("company_id", c).in("status", OPEN_TASKS),
    db.from("tasks").select("id", { count: "exact", head: true }).eq("company_id", c).in("status", OPEN_TASKS).lt("due_on", today),
    db
      .from("tasks")
      .select("id, title, due_on, job_id, playbook_step_id, jobs(name)")
      .eq("company_id", c)
      .in("status", OPEN_TASKS)
      .gte("due_on", today)
      .lte("due_on", shiftDay(today, 3))
      .order("due_on")
      .limit(8),
    db
      .from("tasks")
      .select("id, due_on, job_id, jobs!inner(name, status), playbook_steps!inner(lab_release)")
      .eq("company_id", c)
      .eq("playbook_steps.lab_release", true)
      .eq("jobs.status", "in_production")
      .in("status", OPEN_TASKS)
      .not("due_on", "is", null)
      .lte("due_on", shiftDay(today, 3))
      .order("due_on")
      .limit(10),
    db.from("support_conversations").select(mailCols).eq("company_id", c).eq("kind", "planning").in("status", OPEN_MAIL).limit(2000),
    db.from("support_conversations").select("id", { count: "exact", head: true }).eq("company_id", c).eq("kind", "customer").gte("created_at", since),
    db.from("support_conversations").select("id", { count: "exact", head: true }).eq("company_id", c).eq("kind", "planning").gte("created_at", since),
    // Leagues whose last portal message has no answer. Office-only notes do not count as an answer.
    db.from("job_messages").select("job_id, author_kind, created_at, jobs(name)").eq("company_id", c).eq("internal", false).order("created_at", { ascending: false }).limit(400),
    // Replies to reminder emails with a promised date to accept, or a job to pick.
    db.from("chase_replies").select("id, job_id, suggestion, candidate_job_ids").eq("company_id", c).or("suggestion.eq.suggested,job_id.is.null").limit(50),
    db.from("date_holds").select("id, job_id, expires_on, jobs(name)").eq("company_id", c).eq("status", "held").lte("expires_on", shiftDay(today, 7)).order("expires_on").limit(8),
    db.from("agreement_signatures").select("id", { count: "exact", head: true }).eq("company_id", c).gte("signed_at", since),
    db.from("planning_forms").select("job_id", { count: "exact", head: true }).eq("company_id", c).gte("submitted_at", since),
    db.from("roster_files").select("id", { count: "exact", head: true }).eq("company_id", c).gte("uploaded_at", since),
    db.from("job_obligations").select("id, title, due_on, amount, direction, job_id, jobs(name)").eq("company_id", c).eq("status", "open").lte("due_on", shiftDay(today, 14)).order("due_on").limit(8),
    db.from("jobs").select("id, name, status, lab, production_stage, production_stage_since, production_started_at, photo_days(date)").eq("company_id", c).in("status", ["planning", "in_production", "at_lab"]).limit(2000),
    db.from("prepay_photo_cases").select("id", { count: "exact", head: true }).eq("company_id", c).is("cleared_at", null).in("status", [...CASE_WAITING]),
    db.from("comp_proofs").select("id", { count: "exact", head: true }).eq("company_id", c).is("decided_at", null).is("revoked_at", null).gt("expires_at", now.toISOString()),
    db.from("makeup_bookings").select("id", { count: "exact", head: true }).eq("company_id", c).eq("status", "booked").eq("date", today),
    db.from("makeup_bookings").select("id", { count: "exact", head: true }).eq("company_id", c).eq("status", "booked").gte("date", today).lte("date", shiftDay(today, 7)),
    db.from("pay_lines").select("id", { count: "exact", head: true }).eq("company_id", c).eq("status", "pending"),
    db.from("settings").select("value").eq("company_id", c).eq("key", STUCK_DAYS_SETTING).maybeSingle(),
  ]);

  const bJobs: BoardJob[] = (boardJobs ?? []).map((j) => ({ ...j, days: (j.photo_days ?? []).map((d) => d.date) }));
  const working = bJobs.filter((j) => j.status === "in_production").map((j) => j.id);
  const comingJobs = [...new Set((coming ?? []).map((d) => d.job_id))];
  const [{ data: ready }, { data: notionRows }, { data: taskRows }] = await Promise.all([
    coming?.length
      ? db.from("photo_day_readiness").select("photo_day_id, agreement_signed, planning_form, roster, schedule").eq("company_id", c).in("photo_day_id", coming.map((d) => d.id))
      : { data: [] },
    // Jobs still planned in Notion have nothing to show here yet; that is not a gap.
    comingJobs.length ? db.from("notion_job_rows").select("job_id").eq("company_id", c).in("job_id", comingJobs) : { data: [] },
    working.length
      ? db
          .from("tasks")
          .select("id, job_id, title, status, due_on, playbook_steps!inner(position, playbooks!inner(kind))")
          .eq("company_id", c)
          .in("job_id", working)
          .eq("playbook_steps.playbooks.kind", "production")
          .limit(10000)
      : { data: [] },
  ]);
  const readyBy = new Map((ready ?? []).map((r) => [r.photo_day_id, r]));
  const inNotion = new Set((notionRows ?? []).map((r) => r.job_id));

  const bTasks: BoardTask[] = (taskRows ?? []).map((t) => ({ id: t.id, job_id: t.job_id!, title: t.title, status: t.status, due_on: t.due_on, position: Number(t.playbook_steps.position) }));
  const board = buildBoard(bJobs, bTasks, today);
  const stuckDays = typeof stuckSetting?.value === "number" && stuckSetting.value > 0 ? stuckSetting.value : STUCK_DAYS_DEFAULT;
  const stuck = board.stages
    .flatMap((s) => s.cards.filter((card) => isStuck(card, stuckDays)).map((card) => ({ job: card.job.name, stage: STAGE_LABEL[s.stage] ?? s.stage, days: card.daysInStage ?? 0, link: `/production/${card.job.id}` })))
    .sort((x, y) => y.days - x.days);

  const days = (coming ?? []).map((d) => {
    const live = (d.shifts ?? []).filter((s) => s.status !== "cancelled");
    const gaps = missingFor(readyBy.get(d.id));
    const notion = gaps.length === 4 && inNotion.has(d.job_id);
    const day = {
      id: d.id,
      jobId: d.job_id,
      name: (d.jobs as { name: string } | null)?.name ?? "Job",
      date: d.date,
      daysOut: daysBetween(today, d.date),
      missing: notion ? [] : gaps,
      note: notion ? "still planned in Notion, so the platform has nothing to check yet" : null,
      crewOpen: live.filter((s) => s.status !== "filled").length,
      noCrew: live.length === 0,
    };
    return { ...day, score: riskScore(day) };
  });
  const risks = days.filter((d) => d.score > 0);
  const week = days.filter((d) => d.daysOut <= 7);
  const weekRisks = risks.filter((d) => d.daysOut <= 7).sort((x, y) => y.score - x.score || x.date.localeCompare(y.date));

  const flags = new Map((settings ?? []).map((s) => [s.key, s.value === true]));
  const syncHours = sync?.last_run_at ? hoursBetween(sync.last_run_at, now) : null;
  const syncOn = flags.get("orders.sync_enabled") ?? false;

  const waiting = openSupport ?? [];
  const customer = desk(waiting, now, 5);
  const planning = desk(planningMail ?? [], now, 4);
  const supportHours = customer.hours;
  const topics = new Map<string, number>();
  for (const r of waiting) if (r.category) topics.set(r.category, (topics.get(r.category) ?? 0) + 1);
  const leagueWaiting = jobsWaitingOnOffice(portalMessages ?? []);
  const toDecide = (replies ?? []).filter((r) => r.suggestion === "suggested" || (r.job_id === null && r.candidate_job_ids.length > 0)).length;
  const unassigned = waiting.filter((x) => !x.assignee_id).length;
  const draftHours = oldestDraft?.created_at ? hoursBetween(oldestDraft.created_at, now) : 0;

  const needs = pickNeeds(
    ownerNeeds({
      syncError: !!sync?.last_error,
      syncStale: syncOn && (syncHours === null || syncHours > 13),
      syncHours,
      thisWeek: weekRisks.map((d) => ({ name: d.name, dateLabel: formatDate(d.date) })),
      drafts: drafts ?? 0,
      draftHours,
      supportOpen: waiting.length,
      supportUnassigned: unassigned,
      supportHours,
      labToCheck: labToCheck ?? 0,
      lateTasks: lateTasks ?? 0,
      openTasks: openTasks ?? 0,
      risksHref: "/owner#risks",
    }),
  );

  // Money. Last year is only quoted when the ledger reaches back that far.
  let orders: BriefFacts["orders"] = null;
  if (recent) {
    const y = sum(recent, yesterday, yesterday);
    const w = sum(recent, shiftDay(today, -7), yesterday);
    const historyOk = !!sync?.history_done && !!oldestOrder?.order_date && oldestOrder.order_date <= yearBefore(weekFrom);
    const b = before && historyOk ? sum(before, yearBefore(weekFrom), yearBefore(yesterday)) : null;
    const pct = b ? change(w.gross, b.gross) : null;
    orders = {
      yesterday: { orders: y.orders, gross: usd(y.gross) },
      last7Days: { orders: w.orders, gross: usd(w.gross) },
      same7DaysLastYear: b ? { orders: b.orders, gross: usd(b.gross) } : null,
      versusLastYear: pct === null ? null : pct > 0 ? `up ${pct}%` : pct < 0 ? `down ${Math.abs(pct)}%` : "level",
      lastRead: sync?.last_run_at ? stamp.format(new Date(sync.last_run_at)) : null,
      link: "/orders",
    };
  }

  const ranBy = new Map((syncRows ?? []).map((r) => [r.integration, r]));
  const syncFacts: SyncFact[] = SYNCS.map((x) => ({
    key: x.key,
    name: x.name,
    href: x.href,
    on: flags.get(x.setting) ?? false,
    lastSuccessAt: ranBy.get(x.key)?.last_success_at ?? null,
    lastError: ranBy.get(x.key)?.last_error ?? null,
    staleAfterHours: STALE_AFTER[x.key],
  }));

  const owner = (owners ?? [])
    .map((o) => o.profiles as { full_name: string | null; active: boolean } | null)
    .find((p) => p?.active && p.full_name?.trim());
  const when = (date: string, out: number) => `${formatDate(date, { weekday: true })} (${out === 0 ? "today" : out === 1 ? "tomorrow" : `in ${out} days`})`;

  return {
    date: today,
    dateLabel: formatDate(today, { weekday: true }),
    company: a.companyName,
    owner: owner?.full_name?.trim().split(/\s+/)[0] ?? null,
    needsYou: needs.map((n) => ({ title: n.title, detail: n.detail, link: n.href })),
    photoDays: {
      thisWeek: week.slice(0, 12).map((d) => ({
        job: d.name,
        when: when(d.date, d.daysOut),
        missing: d.missing,
        note: d.note,
        crew: d.noCrew ? "no shifts set up" : d.crewOpen > 0 ? `${d.crewOpen} shift${d.crewOpen === 1 ? "" : "s"} open` : "fully staffed",
        link: `/jobs/${d.jobId}`,
      })),
      thisWeekCount: week.length,
      atRiskNext21Days: risks.length,
      link: "/owner#risks",
    },
    orders,
    support: {
      open: customer.open,
      unassigned,
      oldestWait: customer.oldestWait,
      newSinceYesterday: newSupport ?? 0,
      topics: [...topics].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([topic, open]) => ({ topic, open })),
      unhappy: waiting.filter((r) => r.sentiment === "upset").length,
      longestWaiting: customer.longest,
      link: "/support",
    },
    planningMail: { open: planning.open, oldestWait: planning.oldestWait, newSinceYesterday: newPlanningMail ?? 0, longestWaiting: planning.longest, link: "/support?kind=planning" },
    planning: {
      portalMessagesWaiting: leagueWaiting.slice(0, 6).map((m) => ({
        job: (m.jobs as { name: string } | null)?.name ?? "Job",
        wait: waitLabel(hoursBetween(m.created_at, now)),
        link: `/jobs/${m.job_id}`,
      })),
      reminderRepliesToDecide: { count: toDecide, link: "/" },
      holdsLapsing: (holds ?? []).map((h) => {
        const gap = daysBetween(today, h.expires_on);
        return { job: (h.jobs as { name: string } | null)?.name ?? "Job", lapses: gap < 0 ? `lapsed ${formatDate(h.expires_on)}` : when(h.expires_on, gap), link: `/jobs/${h.job_id}` };
      }),
      sinceYesterday: { agreementsSigned: signed ?? 0, planningFormsIn: formsIn ?? 0, rosterFilesReceived: rosterFiles ?? 0, link: "/season" },
      moneyDue: (money ?? []).map((m) => {
        const gap = daysBetween(today, m.due_on!);
        return {
          title: m.title.slice(0, 100),
          job: (m.jobs as { name: string } | null)?.name ?? null,
          due: gap < 0 ? `was due ${formatDate(m.due_on!)}` : when(m.due_on!, gap),
          amount: m.amount === null ? null : usd(Number(m.amount)),
          direction: m.direction,
          link: "/obligations",
        };
      }),
    },
    queue: { drafts: drafts ?? 0, oldestWait: drafts ? waitLabel(draftHours) : null, link: "/queue" },
    tasks: {
      open: openTasks ?? 0,
      pastDue: lateTasks ?? 0,
      dueInNext3Days: (dueSoon ?? []).map((t) => ({
        title: t.title.slice(0, 120),
        job: (t.jobs as { name: string } | null)?.name ?? null,
        due: when(t.due_on!, daysBetween(today, t.due_on!)),
        link: t.job_id ? (t.playbook_step_id ? `/production/${t.job_id}` : `/jobs/${t.job_id}`) : "/tasks",
      })),
      link: "/tasks",
    },
    production: {
      jobsInProduction: working.length,
      readyToStart: board.ready.length,
      atLab: board.atLab.length,
      stuck: stuck.slice(0, 6),
      prepayOrdersWithNoPhotos: { count: noPhotos ?? 0, link: "/production/no-photos" },
      proofsWaitingOnCoaches: { count: proofsOut ?? 0, link: "/production" },
      makeups: { today: makeupsToday ?? 0, next7Days: makeupsWeek ?? 0, link: "/production/makeups" },
      link: "/production",
    },
    crew: { payLinesToApprove: payWaiting ?? 0, link: "/pay" },
    labReleases: (labReleases ?? []).map((r) => {
      const gap = daysBetween(today, r.due_on!);
      return {
        job: r.jobs.name,
        due: gap < 0 ? `was due ${formatDate(r.due_on!)}` : when(r.due_on!, gap),
        link: `/production/${r.job_id}`,
      };
    }),
    labInvoicesToCheck: { count: labToCheck ?? 0, link: "/lab/invoices" },
    problems: syncProblems(syncFacts, now).map((p) => ({ text: p.text, link: p.href })),
  };
}

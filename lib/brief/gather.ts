import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { daysBetween, formatDate } from "@/lib/dates";
import { shiftDay } from "@/lib/orders/plan";
import { change, yearBefore, type DayTotal } from "@/lib/orders/view";
import { hoursBetween, missingFor, ownerNeeds, pickNeeds, riskScore, waitLabel } from "@/lib/owner/view";
import { STALE_AFTER, SYNCS, syncProblems, type SyncFact } from "@/lib/today/health";
import type { BriefFacts } from "./facts";

// Reads the brief's facts for one company. Every read names the company, so
// it is right for the daily job (service role, no RLS) and for an owner
// pressing "Write it again" (their own session, where RLS agrees).

type Db = SupabaseClient<Database>;
const OPEN_TASKS = ["todo", "in_progress", "waiting"] as const;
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

export async function gatherBriefFacts(a: GatherArgs): Promise<BriefFacts> {
  const { db, companyId: c, today, now } = a;
  const horizon = shiftDay(today, 21);
  const yesterday = shiftDay(today, -1);
  const weekFrom = shiftDay(today, -7);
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
    db.from("support_conversations").select("id, last_inbound_at, assignee_id").eq("company_id", c).eq("kind", "customer").in("status", ["new", "open"]).limit(2000),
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
  ]);

  const { data: ready } = coming?.length
    ? await db.from("photo_day_readiness").select("photo_day_id, agreement_signed, planning_form, roster, schedule").eq("company_id", c).in("photo_day_id", coming.map((d) => d.id))
    : { data: [] };
  const readyBy = new Map((ready ?? []).map((r) => [r.photo_day_id, r]));

  const days = (coming ?? []).map((d) => {
    const live = (d.shifts ?? []).filter((s) => s.status !== "cancelled");
    const day = {
      id: d.id,
      jobId: d.job_id,
      name: (d.jobs as { name: string } | null)?.name ?? "Job",
      date: d.date,
      daysOut: daysBetween(today, d.date),
      missing: missingFor(readyBy.get(d.id)),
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
  const oldestInbound = waiting.map((x) => x.last_inbound_at).filter((x): x is string => !!x).sort()[0] ?? null;
  const supportHours = oldestInbound ? hoursBetween(oldestInbound, now) : 0;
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
        crew: d.noCrew ? "no shifts set up" : d.crewOpen > 0 ? `${d.crewOpen} shift${d.crewOpen === 1 ? "" : "s"} open` : "fully staffed",
        link: `/jobs/${d.jobId}`,
      })),
      thisWeekCount: week.length,
      atRiskNext21Days: risks.length,
      link: "/owner#risks",
    },
    orders,
    support: { open: waiting.length, unassigned, oldestWait: waiting.length && oldestInbound ? waitLabel(supportHours) : null, link: "/support" },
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

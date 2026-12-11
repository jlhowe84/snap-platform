import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff, hasAnyRole, ADMIN_ROLES, OFFICE_ROLES } from "@/lib/auth";
import { liveSiteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, ReadinessStrip, StatusDot } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { startProduction } from "../../production/actions";
import { RosterCheck } from "./roster-check";
import { readRosterDiff } from "@/lib/rosters/diff";
import { formatDate, formatTime, todayIn } from "@/lib/dates";
import { MoneyTermsList } from "@/components/money-terms";
import { openReplies } from "@/lib/chase/open";
import { ReplyList } from "../../chase/reply-list";
import { clearSnooze } from "../../chase/actions";
import { logoUrl } from "@/lib/logos/files";
import { LOGO_TYPES, logoSettledFor, logoShowsInline } from "@/lib/logos/types";
import { OfficeLogoUpload } from "../../leagues/logo-upload";
import { seasonForDate } from "@/lib/season";
import { DELIVERY_LABEL, STAGES, STAGE_LABEL, STATUS_LABEL, STATUS_TONE } from "@/lib/labels";
import { answerRows, readAnswers } from "@/lib/planning/form";
import { formatBytes, ROSTER_TYPES } from "@/lib/rosters/types";
import { toClock, toMinutes } from "@/lib/schedule/layout";
import { DATE_CHANGE_LABEL, type DateChangeKind } from "@/lib/jobs/date-change";
import { buildSetupValues, CAPTURA_TAG, readTemplates, setupProgress, stepDueOn, WELCOME_TEMPLATES_KEY } from "@/lib/captura/setup";
import { CapturaSetup } from "./captura-setup";
import { AddDayForm } from "./add-day-form";
import { ChangeDateForm } from "./change-date-form";
import { FreshLink, PortalLinkForm } from "./portal-link-form";
import { inviteStatus } from "@/lib/portal/invite";
import { StandardRosterUpload } from "./standard-roster";
import { revokeContactLinks, revokePortalLink } from "./portal-actions";
import { JobContacts, type JobContact } from "./contacts-card";
import type { PickPerson } from "@/components/contact-picker";
import { DeleteDay } from "./delete-day";
import { DayPageForm } from "./day-page-form";
import { AssignDirect } from "../../staffing/[dayId]/assign-direct";
import { POSITION_LABEL } from "@/lib/staffing/plan";
import { headers } from "next/headers";
import { nextStep } from "@/lib/jobs/next-step";
import { JumpBar } from "./jump-bar";
import { MessageThread } from "@/components/message-thread";
import { MessageForm } from "@/components/message-form";
import { shapeThread, waitingOnOffice } from "@/lib/portal/messages";
import { postJobMessage } from "./conversation-actions";
import { DeliveryCard } from "./delivery-card";
import { FoldersCard } from "./folders-card";
import { AddNoteForm, DeleteNote } from "./notes-form";
import { CombineForm } from "./combine-form";
import { ConfirmButton } from "@/components/confirm-button";
import { DayEditor, JobDetailsEditor, LinksEditor } from "./edit-forms";
import { PosingChoiceForm } from "./posing-form";
import { posingChoice } from "@/lib/posing/types";
import { CheckNoPhotos } from "../../production/no-photos/forms";
import { CaseList } from "../../production/no-photos/case-list";
import { loadOfferStates } from "@/lib/production/offer-state";
import { jobShopUrl } from "@/lib/captura/shape";
import { JOB_TYPE_LABEL, LAB_LABEL, PROGRAM_LABEL, SALE_MODE_LABEL, TEAM_PHOTO_LABEL, VENUE_LABEL } from "@/lib/jobs/edit";

const READY: Record<string, string> = {
  not_sent: "not sent", sent: "sent", submitted: "submitted",
  not_received: "not received", received: "received", standardized: "standardized", uploaded: "in Captura",
  not_started: "not started", link_sent: "link sent", started: "started", complete: "complete",
};
const CHASE: Record<string, string> = {
  "chase.request": "Request", "chase.reminder": "Reminder", "chase.due_soon": "Due in one week",
  "chase.at_risk": "Date at risk", "chase.call": "Call task",
};
const CHASE_OUTCOME: Record<string, string> = {
  queued: "drafted", skipped: "skipped", not_needed: "not needed", task: "created", released: "released",
};

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const viewer = await requireStaff();
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const canChangeDates = hasAnyRole(viewer, ADMIN_ROLES);
  const { id } = await params;
  const supabase = await createClient();

  const { data: job } = await supabase
    .from("jobs")
    .select("*, organizations(id, name)")
    .eq("id", id)
    .maybeSingle();
  if (!job) notFound();

  // Other jobs of the same league, nearest photo day first: candidates to
  // combine when photo days were entered as separate jobs.
  const { data: leagueJobs } = job.org_id
    ? await supabase.from("jobs").select("id, name, status, photo_days(date)").eq("org_id", job.org_id).neq("id", id).limit(200)
    : { data: [] as { id: string; name: string; status: string; photo_days: { date: string }[] }[] };

  const [{ data: days }, { data: links }, { data: contacts }, { data: tasks }] = await Promise.all([
    supabase.from("photo_days").select("*").eq("job_id", id).order("date").order("start_time"),
    supabase.from("job_links").select("*").eq("job_id", id).maybeSingle(),
    supabase.from("job_contacts").select("role, is_primary, gets_email, contacts(id, full_name, email, phone)").eq("job_id", id).order("is_primary", { ascending: false }),
    supabase.from("tasks").select("id, title, status, due_on, playbook_step_id, completed_at").eq("job_id", id).order("due_on"),
  ]);
  const [{ data: setupSteps }, { data: welcomeSetting }] = await Promise.all([
    supabase
      .from("playbook_steps")
      .select("id, name, stage, offset_days, playbooks!inner(kind, active)")
      .eq("active", true)
      .eq("playbooks.kind", "planning")
      .eq("playbooks.active", true)
      .contains("tags", [CAPTURA_TAG])
      .order("position"),
    supabase.from("settings").select("value").eq("key", WELCOME_TEMPLATES_KEY).maybeSingle(),
  ]);
  // The job's Captura orders, from the order ledger (office roles only).
  const { data: orderRows } =
    office && links?.captura_gallery_id
      ? await supabase.rpc("order_gallery_totals", { p_gallery: links.captura_gallery_id })
      : { data: null };
  const orderTotals = orderRows?.[0] ?? null;
  const { data: dateChanges } = await supabase
    .from("date_changes")
    .select("id, kind, from_date, to_date, reason, created_at, profiles!date_changes_decided_by_fkey(full_name)")
    .eq("job_id", id)
    .order("created_at", { ascending: false });
  const dayIds = (days ?? []).map((d) => d.id);
  const dayDates = [...new Set((days ?? []).map((d) => d.date))];
  const [{ data: dayShifts }, { data: crewList }, { data: busyThatDate }] = await Promise.all([
    dayIds.length
      ? supabase
          .from("shifts")
          .select("id, photo_day_id, position, status, crew_member_id, crew_members!shifts_crew_member_id_fkey(full_name)")
          .in("photo_day_id", dayIds)
          .neq("status", "cancelled")
      : Promise.resolve({ data: [] }),
    office ? supabase.from("crew_members").select("id, full_name, level, positions").eq("active", true).order("full_name") : Promise.resolve({ data: [] }),
    office && dayDates.length
      ? supabase.from("shifts").select("crew_member_id, photo_days!inner(date)").in("photo_days.date", dayDates).eq("status", "filled")
      : Promise.resolve({ data: [] }),
  ]);
  const busyOn = (date: string) =>
    new Set((busyThatDate ?? []).filter((b) => b.photo_days?.date === date).map((b) => b.crew_member_id).filter((v): v is string => !!v));
  const { data: dayPage } = await supabase
    .from("day_pages")
    .select("slug, published, published_at, show_team_times, what_to_wear, what_to_bring, note")
    .eq("job_id", id)
    .maybeSingle();
  // Shown for copying to parents and coordinators, so it is the live site's address.
  const origin = liveSiteUrl(await headers());
  const [{ data: holds }, { data: signatures }, { data: portalLinks }] = await Promise.all([
    supabase.from("date_holds").select("photo_day_id, status, expires_on").eq("job_id", id),
    supabase.from("agreement_signatures").select("id, signer_name, signed_at").eq("job_id", id).order("signed_at", { ascending: false }),
    supabase
      .from("portal_links")
      .select("id, contact_id, created_at, expires_at, last_used_at, revoked_at, emailed_at, emailed_test, contacts(full_name)")
      .eq("job_id", id)
      .order("created_at", { ascending: false }),
  ]);
  // Replies to the chase that are waiting on a person, and whether reminders are snoozed.
  const chaseReplies = await openReplies(supabase, { jobId: id });
  const snoozed = !!job.chase_snoozed_until && job.chase_snoozed_until >= todayIn(viewer.timeZone);
  // The league's logo: one per league, shown here so the job has it at hand.
  const { data: logo } = job.org_id
    ? await supabase.from("organization_logos").select("storage_path, file_name, mime_type, uploaded_at, confirmed_at").eq("org_id", job.org_id).maybeSingle()
    : { data: null };
  const logoLink = logo ? await logoUrl(logo.storage_path, logo.file_name) : null;
  // Posing samples: the galleries in use, how many samples each holds, and the one this job's sport gives.
  const [{ data: posingRows }, { data: posingDefault }] = await Promise.all([
    supabase.from("posing_galleries").select("id, name, posing_samples(count)").eq("active", true).order("name"),
    supabase.rpc("job_posing_default", { p_job_id: id }),
  ]);
  const posingGalleries = (posingRows ?? []).map((g) => ({ id: g.id, name: g.name, samples: (g.posing_samples as { count: number }[])[0]?.count ?? 0 }));
  const posingValue = posingChoice(job, posingGalleries.map((g) => g.id));
  const posingShown = posingValue === "none" ? null : posingGalleries.find((g) => g.id === (posingValue === "auto" ? posingDefault : posingValue)) ?? null;
  const [{ data: moneyTerms }, { data: minSetting }, { data: readiness }, { data: clock }] = await Promise.all([
    job.org_id
      ? supabase.from("organization_terms").select("sponsorship, rebate, parent_discount, other_terms").eq("org_id", job.org_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("settings").select("value").eq("key", "photo_day.min_players").maybeSingle(),
    supabase.from("photo_day_readiness").select("*").eq("job_id", id).order("date"),
    supabase.from("clock_log").select("id, kind, outcome, run_on").eq("job_id", id).like("kind", "chase.%").order("created_at"),
  ]);
  const [{ data: planningForm }, { data: rosterFiles }, { count: teamCount }, { data: finishedRoster }] = await Promise.all([
    supabase.from("planning_forms").select("answers, submitted_at").eq("job_id", id).maybeSingle(),
    supabase.from("roster_files").select("id, file_name, mime_type, size_bytes, source, uploaded_at").eq("job_id", id).order("uploaded_at", { ascending: false }),
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("job_id", id),
    supabase
      .from("roster_versions")
      .select("version, status, subject_count, team_count, created_at, diff")
      .eq("job_id", id)
      .in("status", ["ready", "uploaded"])
      .not("csv_path", "is", null)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  // Mail tied to this job (planning mail, and customer conversations attached by hand or by an order), newest first.
  // Only the support desk's roles can open one.
  const { data: planningMail } = office
    ? await supabase
        .from("support_conversations")
        .select("id, subject, customer_name, customer_email, status, last_message_at, kind")
        .eq("job_id", id)
        .is("blocked_at", null)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(8)
    : { data: null };
  const [{ data: schedules }, { data: scheduleSlots }, { data: scheduleTeams }] = await Promise.all([
    supabase.from("schedules").select("id, photo_day_id, status, stations").eq("job_id", id),
    supabase.from("schedule_slots").select("id, schedule_id, station, starts_at, minutes, kind, team_id, label").eq("job_id", id),
    supabase.from("teams").select("id, name, division, coach_name").eq("job_id", id),
  ]);
  const teamById = new Map((scheduleTeams ?? []).map((t) => [t.id, t]));
  const planningRows = answerRows(readAnswers(planningForm?.answers));
  const emailContacts = (contacts ?? [])
    .map((c) => c.contacts as { id: string; full_name: string; email: string | null } | null)
    .filter((c): c is { id: string; full_name: string; email: string } => !!c?.email)
    .map((c) => ({ id: c.id, name: c.full_name, email: c.email }));
  // The Contacts card: who is on the job, and for the office the people who
  // could be added, this league's first.
  const jobContacts: JobContact[] = (contacts ?? []).flatMap((c) => {
    const p = c.contacts as { id: string; full_name: string; email: string | null; phone: string | null } | null;
    return p ? [{ id: p.id, fullName: p.full_name, email: p.email, phone: p.phone, role: c.role, isPrimary: c.is_primary, getsEmail: c.gets_email }] : [];
  });
  const { data: bookRows } = office
    ? await supabase
        .from("contacts")
        .select("id, full_name, email, phone, organization_contacts(org_id, is_primary, ended_on, organizations(name))")
        .order("full_name")
        .limit(5000)
    : { data: null };
  const onJob = new Set(jobContacts.map((c) => c.id));
  const here = (r: NonNullable<typeof bookRows>[number]) => r.organization_contacts.find((o) => o.org_id === job.org_id && !o.ended_on);
  const contactBook = (bookRows ?? [])
    .filter((r) => !onJob.has(r.id))
    .map((r) => ({
      id: r.id,
      name: r.full_name,
      detail: [r.email, r.phone].filter(Boolean).join(" · "),
      group: here(r) ? "This league" : (r.organization_contacts.find((o) => !o.ended_on)?.organizations as { name: string } | null)?.name,
      rank: here(r)?.is_primary ? 0 : here(r) ? 1 : 2,
    }))
    .sort((a, b) => a.rank - b.rank)
    .map((p): PickPerson => ({ id: p.id, name: p.name, detail: p.detail, group: p.group }));
  const leagueMainRow = (bookRows ?? []).filter((r) => here(r)).sort((a, b) => Number(!!here(b)?.is_primary) - Number(!!here(a)?.is_primary))[0];
  const leagueMain = leagueMainRow?.full_name ?? null;
  const nowIso = new Date().toISOString();
  const minPlayers = typeof minSetting?.value === "number" ? minSetting.value : 50;

  const liveDays = (days ?? []).filter((d) => d.status === "scheduled");
  const today = todayIn(viewer.timeZone);
  const { data: jobNotes } = office
    ? await supabase.from("job_notes").select("id, body, author_id, created_at, profiles(full_name)").eq("job_id", id).order("created_at", { ascending: false })
    : { data: null };
  // The conversation shared with the league's portal, plus office-only notes in it.
  const { data: messageRows } = await supabase
    .from("job_messages")
    .select("id, author_id, author_kind, body, internal, created_at, profiles(full_name)")
    .eq("job_id", id)
    .order("created_at", { ascending: false })
    .limit(200);
  const thread = shapeThread(messageRows ?? [], { id: viewer.id, staff: true, companyName: viewer.companyName });
  const leagueWaiting = waitingOnOffice(messageRows ?? []);
  const noteStamp = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const isAdmin = hasAnyRole(viewer, ["owner", "admin"]);
  const progress = setupProgress(setupSteps ?? [], tasks ?? []);
  const setupRows = (setupSteps ?? []).map((s) => {
    const due = stepDueOn(liveDays[0]?.date, s.offset_days);
    return { id: s.id, name: s.name, stage: s.stage, due: due ? formatDate(due) : null, late: !!due && due < today, done: progress.doneIds.has(s.id) };
  });
  const setupValues = buildSetupValues({
    coupon: job.coupon,
    promo: job.promo,
    sports: job.sports,
    days: liveDays,
    templates: readTemplates(welcomeSetting?.value),
  });

  const liveLinks = (portalLinks ?? []).filter((l) => !l.revoked_at && l.expires_at > nowIso);
  // One row per contact: their newest open link and how many they hold.
  const linkHolders: { link: (typeof liveLinks)[number]; count: number }[] = [];
  for (const l of liveLinks) {
    const row = l.contact_id ? linkHolders.find((h) => h.link.contact_id === l.contact_id) : undefined;
    if (!row) linkHolders.push({ link: l, count: 1 });
    else {
      // Links arrive newest first, so the row already holds the newest one.
      row.count += 1;
      if (l.last_used_at && (!row.link.last_used_at || l.last_used_at > row.link.last_used_at)) {
        row.link = { ...row.link, last_used_at: l.last_used_at };
      }
    }
  }
  const oldLinks = (portalLinks ?? []).filter((l) => l.revoked_at || l.expires_at <= nowIso);
  // Where each contact stands with their invite: emailed, opened, or quiet too long.
  const inviteOf = (contactId: string | null) =>
    inviteStatus((portalLinks ?? []).filter((l) => l.contact_id === contactId), new Date(nowIso));
  const holderInvites = linkHolders.map((h) => inviteOf(h.link.contact_id));
  const portalOpened = (portalLinks ?? []).some((l) => !!l.last_used_at);
  const realInvites = holderInvites.filter((i) => i.emailedAt && !i.test);
  const newestInvite = realInvites.map((i) => i.emailedAt!).sort().at(-1) ?? null;

  // The next coming photo day, and the one thing this job is waiting on.
  const comingDay = liveDays.find((d) => d.date >= today) ?? null;
  const comingReady = comingDay ? (readiness ?? []).find((r) => r.photo_day_id === comingDay.id) : null;
  const untouchedHere = !signatures?.length && !planningForm && !rosterFiles?.length && !schedules?.length;
  const step = nextStep({
    status: job.status,
    day: comingDay
      ? {
          id: comingDay.id,
          date: comingDay.date,
          agreement_signed: comingReady?.agreement_signed ?? false,
          planning_form: comingReady?.planning_form ?? null,
          roster: comingReady?.roster ?? null,
          schedule: comingReady?.schedule ?? null,
        }
      : null,
    hasFinishedRoster: !!finishedRoster,
    shifts: (dayShifts ?? []).filter((x) => x.photo_day_id === comingDay?.id).map((x) => x.status),
    setup: { done: progress.done, total: progress.total },
    plannedElsewhere: !!links?.notion_page_url && untouchedHere,
    invite: {
      emailedOn: newestInvite ? formatDate(todayIn(viewer.timeZone, new Date(newestInvite))) : null,
      opened: portalOpened,
      // Quiet only when every real invite is: one person getting in is enough.
      quiet: realInvites.length > 0 && realInvites.every((v) => v.quiet),
    },
  });
  const ownFirstDay = days?.[0]?.date ?? null;
  const dayGap = (iso: string | null) => (iso && ownFirstDay ? Math.abs(Date.parse(iso) - Date.parse(ownFirstDay)) : Number.MAX_SAFE_INTEGER);
  const siblings = (leagueJobs ?? [])
    .map((j) => {
      const dates = (j.photo_days ?? []).map((d) => d.date).sort();
      const status = STATUS_LABEL[j.status as keyof typeof STATUS_LABEL] ?? j.status;
      return { id: j.id, first: dates[0] ?? null, label: `${j.name} · ${dates.length ? dates.map((d) => formatDate(d)).join(", ") : "no photo day yet"} · ${status}` };
    })
    .sort((x, y) => dayGap(x.first) - dayGap(y.first))
    .map(({ id: jobId, label }) => ({ id: jobId, label }));

  const { data: photoCases } =
    office && links?.captura_gallery_id
      ? await supabase
          .from("prepay_photo_cases")
          .select("id, order_id, reason, player, team, order_date, total, status, note, cleared_at, last_checked_at")
          .eq("gallery_id", links.captura_gallery_id)
          .order("cleared_at", { ascending: true, nullsFirst: true })
          .order("player")
      : { data: null };
  const openCases = (photoCases ?? []).filter((c) => !c.cleared_at);
  const offerStates = photoCases?.length ? await loadOfferStates(supabase) : {};
  const lastCheck = (photoCases ?? []).reduce<string | null>((m, c) => (!m || c.last_checked_at > m ? c.last_checked_at : m), null);

  const { data: leagueList } = office
    ? await supabase.from("organizations").select("id, name, active").order("name").limit(2000)
    : { data: null };
  const leagueOptions = (leagueList ?? []).filter((l) => l.active || l.id === job.org_id).map((l) => ({ id: l.id, name: l.name }));

  const sections = [
    ["days", "Photo days"],
    ["readiness", "Readiness"],
    ["schedule", "Schedule"],
    ["planning", "Planning"],
    ["captura", "Captura"],
    ["tasks", "Tasks"],
    ["conversation", "Conversation"],
    ...(office && links?.captura_gallery_id ? ([["nophotos", "No photos"]] as const) : []),
    ...(office ? ([["notes", "Notes"]] as const) : []),
    ["details", "Details"],
    ["portal", "Portal"],
    ["parents", "Parent page"],
    ["contacts", "Contacts"],
  ] as const;

  const season = seasonForDate(days?.[0]?.date);
  const stageIndex = job.production_stage ? STAGES.indexOf(job.production_stage) : -1;
  // Production can start once the last photo day is here; a job already in
  // production without the platform's tasks can be given them.
  const lastDay = days?.length ? days[days.length - 1].date : null;
  const canStartProduction =
    office &&
    !job.production_started_at &&
    ((job.status === "planning" && lastDay !== null && lastDay <= todayIn(viewer.timeZone)) || job.status === "in_production");

  return (
    <>
      <PageHeader back={{ href: "/jobs", label: "Jobs" }} eyebrow={[season, job.organizations?.name].filter(Boolean).join(" · ") || "Job"} title={job.name}>
        <StatusDot tone={STATUS_TONE[job.status]} label={STATUS_LABEL[job.status]} />
        {office && (
          <a href="#details" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
            Edit job
          </a>
        )}
      </PageHeader>

      {step && (
        <div
          className={
            "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 " +
            (step.waitsOn === "office" ? "border-accent/60 bg-accent/10" : "border-line bg-surface")
          }
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              {step.waitsOn === "office" ? "Next step" : step.waitsOn === "league" ? "Waiting on the league" : "Ready"}
              {comingDay ? ` · ${formatDate(comingDay.date, { weekday: true })}` : ""}
            </p>
            <p className="mt-1">{step.text}</p>
          </div>
          {step.href &&
            (step.href.startsWith("#") ? (
              <a href={step.href} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
                Go there
              </a>
            ) : (
              <Link href={step.href} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110">
                Open staffing
              </Link>
            ))}
        </div>
      )}

      <JumpBar sections={sections} />

      {(stageIndex >= 0 || canStartProduction) && (
        <Card
          className="mb-6"
          title="Production"
          action={
            office ? (
              <Link href={job.production_started_at ? `/production/${job.id}` : "/production"} className="text-sm text-accent hover:underline">
                {job.production_started_at ? "Every production step" : "Production board"}
              </Link>
            ) : undefined
          }
        >
          {stageIndex >= 0 && (
            <>
              <ReadinessStrip steps={STAGES.map((s) => STAGE_LABEL[s])} current={stageIndex} />
              <p className="mt-2 text-sm text-muted">
                Current stage: {STAGE_LABEL[job.production_stage!]}
                {job.production_started_at ? ". The stage follows the production tasks below: finish a stage's tasks and the job moves on." : ""}
              </p>
            </>
          )}
          {canStartProduction && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {job.status === "planning"
                  ? "The photo days are over. Starting production gives this job its production tasks."
                  : "This job has no production tasks from the platform yet."}
              </p>
              <form action={startProduction.bind(null, job.id)}>
                <SubmitButton className="min-h-12 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-1.5">
                  {job.status === "planning" ? "Start production" : "Add the production tasks"}
                </SubmitButton>
              </form>
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Card id="days" title={`Photo days (${days?.length ?? 0})`}>
            {days?.length ? (
              <ul className="divide-y divide-line">
                {days.map((d) => (
                  <li key={d.id} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium">
                        {formatDate(d.date, { weekday: true })}
                        {d.label ? <span className="text-muted"> · {d.label}</span> : null}
                      </p>
                      <p className="text-sm text-muted">
                        {[formatTime(d.start_time), formatTime(d.end_time)].filter(Boolean).join(" to ") || "Time to confirm"}
                      </p>
                    </div>
                    <p className="text-sm text-muted">
                      {[d.location_name, d.address, d.city, d.state].filter(Boolean).join(", ") || "Location to confirm"}
                    </p>
                    {(d.location_details || d.notes) && (
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">
                        {[d.location_details, d.notes].filter(Boolean).join("\n")}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Pill>{d.stations} {d.stations === 1 ? "station" : "stations"}</Pill>
                      {d.indoor === true && <Pill tone="info">Indoor</Pill>}
                      {d.indoor === false && <Pill>Outdoor</Pill>}
                      {d.alt_indoor_location && <Pill>Rain plan: {d.alt_indoor_location}</Pill>}
                      {d.status === "postponed" && <Pill tone="warn">Postponed, new date to come</Pill>}
                      {d.status === "cancelled" && <Pill tone="risk">Cancelled</Pill>}
                      {d.original_date && d.original_date !== d.date && (
                        <Pill tone="warn">Moved from {formatDate(d.original_date)}</Pill>
                      )}
                    </div>
                    {(() => {
                      const here = (dayShifts ?? []).filter((x) => x.photo_day_id === d.id);
                      const filled = here.filter((x) => x.status === "filled");
                      return here.length ? (
                        <p className="mt-2 text-sm">
                          <span className="text-muted">Staff ({filled.length} of {here.length} filled): </span>
                          {filled.length
                            ? filled.map((x) => `${x.crew_members?.full_name ?? "Someone"} (${POSITION_LABEL[x.position] ?? x.position})`).join(", ")
                            : "nobody yet"}
                        </p>
                      ) : null;
                    })()}
                    {office && d.status !== "cancelled" && (
                      <div className="mt-2 space-y-2">
                        <AssignDirect
                          dayId={d.id}
                          crew={(crewList ?? []).map((c) => ({ ...c, busy: busyOn(d.date).has(c.id) }))}
                        />
                        <div className="flex flex-wrap gap-x-5 gap-y-1">
                          <Link href={`/staffing/${d.id}`} className="inline-block text-sm text-accent hover:underline">Staffing for this day</Link>
                          <Link href={`/staffing/${d.id}#group-text`} className="inline-block text-sm text-accent hover:underline">Group text the crew</Link>
                        </div>
                      </div>
                    )}
                    {office && <DayEditor jobId={id} day={d} />}
                    {canChangeDates && d.status !== "cancelled" && !["released", "cancelled"].includes(job.status) && (
                      <ChangeDateForm jobId={id} photoDayId={d.id} postponed={d.status === "postponed"} />
                    )}
                    {office && (days?.length ?? 0) > 1 && (
                      <DeleteDay jobId={id} photoDayId={d.id} date={formatDate(d.date, { weekday: true })} />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No photo days yet.</Empty>
            )}
            {office && !["released", "cancelled"].includes(job.status) && (
              <AddDayForm jobId={id} defaults={days?.length ? days[days.length - 1] : null} />
            )}
            {dateChanges?.length ? (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-xs uppercase tracking-wide text-muted">Date changes</p>
                <ul className="space-y-2 text-sm">
                  {dateChanges.map((c) => (
                    <li key={c.id}>
                      <span className="font-medium">{DATE_CHANGE_LABEL[c.kind as DateChangeKind] ?? c.kind}</span>{" "}
                      {c.kind === "reschedule"
                        ? `from ${formatDate(c.from_date)} to ${formatDate(c.to_date)}`
                        : `(was ${formatDate(c.from_date)})`}
                      <span className="text-muted">
                        {" "}
                        · {c.reason} · {(c.profiles as { full_name: string | null } | null)?.full_name ?? "Staff"},{" "}
                        {formatDate(c.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <Card id="readiness" title="Planning readiness">
            {readiness?.length ? (
              <ul className="space-y-3 text-sm">
                {readiness.map((r) => (
                  <li key={r.photo_day_id} className="flex flex-wrap items-center gap-2">
                    <span className="w-28 text-muted">{formatDate(r.date)}</span>
                    <Pill tone={r.agreement_signed ? "ok" : "warn"}>Agreement {r.agreement_signed ? "signed" : "not signed"}</Pill>
                    <Pill tone={r.planning_form === "submitted" ? "ok" : "warn"}>Form {READY[r.planning_form ?? ""] ?? r.planning_form}</Pill>
                    <Pill tone={r.roster === "not_received" ? "warn" : "ok"}>Roster {READY[r.roster ?? ""] ?? r.roster}</Pill>
                    <Pill tone={r.schedule === "submitted" || r.schedule === "complete" ? "ok" : "warn"}>
                      Schedule {READY[r.schedule ?? ""] ?? r.schedule}
                    </Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No photo day yet.</Empty>
            )}
            {snoozed && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm">
                <p>
                  Reminders are snoozed through <span className="font-medium">{formatDate(job.chase_snoozed_until, { weekday: true })}</span>, the day the league promised.
                </p>
                {office && (
                  <form action={clearSnooze.bind(null, id)}>
                    <SubmitButton className="rounded-lg border border-line px-2.5 py-1 hover:border-accent hover:text-accent">Start reminders again</SubmitButton>
                  </form>
                )}
              </div>
            )}
            {chaseReplies.length > 0 && (
              <div className="mt-3 rounded-lg border border-accent/60 bg-accent/10 px-3 py-1">
                <ReplyList replies={chaseReplies} timeZone={viewer.timeZone} canAct={office} />
              </div>
            )}
            {clock && clock.length > 0 && (
              <p className="mt-3 text-xs text-muted">
                Chase so far:{" "}
                {clock.map((c) => `${CHASE[c.kind] ?? c.kind} ${CHASE_OUTCOME[c.outcome] ?? c.outcome} ${formatDate(c.run_on)}`).join(" · ")}
              </p>
            )}
          </Card>

          <Card
            id="schedule"
            title="Schedule"
            action={<Link href={`/portal/${id}/schedule`} className="text-sm text-accent hover:underline">Open the scheduler</Link>}
          >
            {schedules?.length ? (
              <div className="space-y-5">
                {(days ?? []).map((d) => {
                  const sc = schedules.find((x) => x.photo_day_id === d.id);
                  if (!sc) return null;
                  const final = sc.status === "submitted" || sc.status === "complete";
                  const rows = (scheduleSlots ?? [])
                    .filter((x) => x.schedule_id === sc.id)
                    .sort((a, b) => toMinutes(a.starts_at) - toMinutes(b.starts_at) || a.station - b.station);
                  return (
                    <section key={sc.id}>
                      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium">{formatDate(d.date, { weekday: true })}</span>
                        <Pill tone={final ? "ok" : "warn"}>
                          {sc.status === "complete" ? "Approved" : sc.status === "submitted" ? "Submitted, waiting for approval" : (READY[sc.status] ?? sc.status)}
                        </Pill>
                        {final && (
                          <a href={`/portal/${id}/schedule/csv?day=${d.id}`} className="text-accent hover:underline">Download CSV</a>
                        )}
                      </p>
                      {final ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="text-xs uppercase tracking-wider text-muted">
                              <tr>
                                <th className="py-1 pr-4 font-semibold">Time</th>
                                <th className="py-1 pr-4 font-semibold">Station</th>
                                <th className="py-1 pr-4 font-semibold">Team</th>
                                <th className="py-1 pr-4 font-semibold">Division</th>
                                <th className="py-1 font-semibold">Coach</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {rows.map((x) => {
                                const t = x.team_id ? teamById.get(x.team_id) : undefined;
                                return (
                                  <tr key={x.id} className={x.kind === "break" ? "text-muted" : undefined}>
                                    <td className="whitespace-nowrap py-1.5 pr-4">
                                      {formatTime(x.starts_at)} to {formatTime(toClock(toMinutes(x.starts_at) + x.minutes))}
                                    </td>
                                    <td className="py-1.5 pr-4">{x.station}</td>
                                    <td className="py-1.5 pr-4">{x.kind === "break" ? x.label || "Break" : (t?.name ?? x.label ?? "Team removed")}</td>
                                    <td className="py-1.5 pr-4">{t?.division ?? ""}</td>
                                    <td className="py-1.5">{t?.coach_name ?? ""}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-sm text-muted">
                          {rows.length} {rows.length === 1 ? "slot" : "slots"} so far. The full schedule shows here once it is submitted.
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            ) : (
              <Empty>No schedule started yet.</Empty>
            )}
          </Card>

          <Card
            id="planning"
            title="Planning details"
            action={
              <span className="flex gap-3 text-sm">
                <Link href={`/portal/${id}/planning`} className="text-accent hover:underline">Form</Link>
                <Link href={`/portal/${id}/rosters`} className="text-accent hover:underline">Rosters</Link>
                <Link href={`/portal/${id}/schedule`} className="text-accent hover:underline">Schedule</Link>
              </span>
            }
          >
            {planningRows.length ? (
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
                {planningRows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-muted">{row.label}</dt>
                    <dd className="whitespace-pre-wrap">{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <Empty>No planning answers yet.</Empty>
            )}
            {planningForm && !planningForm.submitted_at && planningRows.length > 0 && (
              <p className="mt-2 text-xs text-warn">Saved as a draft, not sent yet.</p>
            )}
            <h3 className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">
              Roster files ({rosterFiles?.length ?? 0}) · {teamCount ?? 0} teams
            </h3>
            {rosterFiles?.length ? (
              <ul className="divide-y divide-line text-sm">
                {rosterFiles.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <a href={`/portal/${id}/rosters/${f.id}`} className="font-medium text-accent hover:underline">{f.file_name}</a>
                    <span className="text-muted">
                      {ROSTER_TYPES[f.mime_type] ?? "File"} · {formatBytes(f.size_bytes)} · {formatDate(f.uploaded_at.slice(0, 10))} · {f.source}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">None received.</p>
            )}
            <h3 className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">Finished roster</h3>
            {finishedRoster ? (
              <p className="mb-2 text-sm">
                <a href={`/jobs/${id}/roster`} className="font-medium text-accent hover:underline">Download the SNAP roster CSV</a>
                <span className="text-muted">
                  {" "}· version {finishedRoster.version} · {finishedRoster.team_count ?? 0} teams · {finishedRoster.subject_count ?? 0} players ·{" "}
                  {formatDate(finishedRoster.created_at.slice(0, 10))}
                </span>
              </p>
            ) : null}
            {finishedRoster && (
              <RosterCheck
                players={finishedRoster.subject_count}
                teams={finishedRoster.team_count}
                expectedPlayers={job.expected_subjects}
                expectedTeams={job.expected_teams}
                diff={readRosterDiff(finishedRoster.diff)}
              />
            )}
            {finishedRoster ? null : (
              <p className="mb-2 text-sm text-muted">
                Not uploaded yet. Process the league&apos;s files into the SNAP roster format, then upload the CSV here. Its teams fill the schedule.
              </p>
            )}
            {office && <StandardRosterUpload jobId={id} hasOne={!!finishedRoster} />}
          </Card>
          <Card id="captura" title={`Captura setup (${progress.done} of ${progress.total})`}>
            <p className="mb-3 text-sm text-muted">
              Done by hand in Captura. Tick each step as you finish it; the platform does not change anything in Captura.
            </p>
            <CapturaSetup jobId={id} steps={setupRows} values={setupValues} coupon={job.coupon} canEdit={office} />
          </Card>
          <Card id="tasks" title="Tasks">
            {tasks?.length ? (
              <ul className="divide-y divide-line">
                {tasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between py-2 text-sm">
                    <span>{t.title}</span>
                    <span className="text-muted">{t.due_on ? formatDate(t.due_on) : t.status}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No tasks yet. Playbook tasks start in Phase 1.</Empty>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          {office && links?.captura_gallery_id && (
            <Card
              id="nophotos"
              title={`Prepay orders with no photos (${openCases.length})`}
              action={<Link href="/production/no-photos" className="text-sm text-accent hover:underline">All jobs</Link>}
            >
              <p className="mb-3 text-sm text-muted">
                Once this job&apos;s images are uploaded and assigned, the check reads the gallery in Captura and lists every prepay order whose
                player has no photos. The check sends nothing; a makeup offer you draft here waits in the approval queue.
                {lastCheck ? ` Last listed ${noteStamp.format(new Date(lastCheck))}.` : ""}
              </p>
              <CheckNoPhotos jobId={id} checkedBefore={!!photoCases?.length} />
              {photoCases?.length ? <div className="mt-3"><CaseList cases={photoCases} offers={offerStates} /></div> : null}
            </Card>
          )}
          <Card
            id="conversation"
            title={`Conversation with the league (${thread.filter((m) => !m.internal).length})`}
            action={leagueWaiting ? <Pill tone="warn">League is waiting for a reply</Pill> : undefined}
          >
            <MessageThread items={thread} timeZone={viewer.timeZone} empty="No messages yet. What you post here shows in the league's portal, and what they write there shows here." />
            {office && (
              <div className="mt-4 border-t border-line pt-4">
                <MessageForm action={postJobMessage.bind(null, id)} placeholder="Write to the league. They read it in their portal." allowInternal />
              </div>
            )}
            <p className="mt-3 text-xs text-muted">Posting here does not send an email. The league sees it the next time they open their portal link.</p>
          </Card>
          {office && (
            <Card id="notes" title={`Notes (${jobNotes?.length ?? 0})`}>
              <AddNoteForm key={jobNotes?.[0]?.id ?? "first"} jobId={id} />
              {jobNotes?.length ? (
                <ul className="mt-4 divide-y divide-line border-t border-line">
                  {jobNotes.map((n) => (
                    <li key={n.id} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-x-3">
                        <p className="text-xs text-muted">
                          {n.profiles?.full_name ?? "Someone"} · {noteStamp.format(new Date(n.created_at))}
                        </p>
                        {(n.author_id === viewer.id || isAdmin) && <DeleteNote jobId={id} noteId={n.id} />}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{n.body}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {job.notes && (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="mb-1 text-xs uppercase tracking-wide text-muted">Earlier notes</p>
                  <p className="whitespace-pre-wrap break-words text-sm text-muted">{job.notes}</p>
                </div>
              )}
              <p className="mt-3 text-xs text-muted">Office only. Leagues and parents never see these.</p>
            </Card>
          )}
          <Card id="details" title="Details">
            {(() => {
              const facts = (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <Detail label="League">
                {job.organizations ? (
                  <Link className="hover:text-accent" href={`/leagues/${job.organizations.id}`}>
                    {job.organizations.name}
                  </Link>
                ) : (
                  "Not linked yet"
                )}
              </Detail>
              <Detail label="Type">
                {[JOB_TYPE_LABEL[job.job_type as keyof typeof JOB_TYPE_LABEL] ?? job.job_type, PROGRAM_LABEL[job.program as keyof typeof PROGRAM_LABEL], VENUE_LABEL[job.venue as keyof typeof VENUE_LABEL], SALE_MODE_LABEL[job.sale_mode as keyof typeof SALE_MODE_LABEL]].filter(Boolean).join(" · ")}
              </Detail>
              <Detail label="Lab">{job.lab ? (LAB_LABEL[job.lab as keyof typeof LAB_LABEL] ?? job.lab) : "Not set"}</Detail>
              <Detail label="Sports">{job.sports.join(", ") || "None"}</Detail>
              <Detail label="Teams">{job.expected_teams ?? "Unknown"}</Detail>
              <Detail label="Subjects">
                {job.expected_subjects ?? "Unknown"}
                {job.expected_subjects != null && job.expected_subjects < minPlayers && (
                  <span className="ml-2"><Pill tone="warn">Under the {minPlayers}-player minimum</Pill></span>
                )}
              </Detail>
              <Detail label="Delivery">{job.delivery_method ? DELIVERY_LABEL[job.delivery_method] : "Not set"}</Detail>
              <Detail label="Team photo">{job.team_photo_type ? (TEAM_PHOTO_LABEL[job.team_photo_type as keyof typeof TEAM_PHOTO_LABEL] ?? job.team_photo_type) : "Not set"}</Detail>
              <Detail label="Sponsors">{job.sponsors == null ? "Unknown" : job.sponsors ? "Yes" : "No"}</Detail>
              {job.coupon && <Detail label="Coupon">{job.coupon}</Detail>}
              {job.promo && <Detail label="Promo">{job.promo}</Detail>}
              {job.imported_planning_stage && <Detail label="Notion stage">{job.imported_planning_stage}</Detail>}
            </dl>
              );
              return office ? <JobDetailsEditor job={job} leagues={leagueOptions}>{facts}</JobDetailsEditor> : facts;
            })()}
          </Card>

          <Card
            id="posing"
            title="Posing samples"
            action={office ? <Link href="/posing" className="text-sm text-accent hover:underline">Manage galleries</Link> : undefined}
          >
            <p className="mb-3 text-sm">
              {posingShown ? (
                <>
                  The crew see the <span className="font-semibold">{posingShown.name}</span> gallery ({posingShown.samples} sample{posingShown.samples === 1 ? "" : "s"}) on their photo day page.
                </>
              ) : posingValue === "none" ? (
                "Switched off for this job. The crew see no posing samples."
              ) : (
                <span className="text-muted">No gallery matches this job&apos;s sport ({job.sports.join(", ") || "none listed"}), so the crew see no posing samples.</span>
              )}
            </p>
            {office && <PosingChoiceForm jobId={id} value={posingValue} galleries={posingGalleries} sportMatch={posingGalleries.find((g) => g.id === posingDefault)?.name ?? null} />}
          </Card>

          <Card
            id="logo"
            title="League logo"
            action={job.organizations ? <Link href={`/leagues/${job.organizations.id}`} className="text-sm text-accent hover:underline">League</Link> : undefined}
          >
            {!job.org_id ? (
              <Empty>This job is not linked to a league, so it has no logo.</Empty>
            ) : logo ? (
              <>
                {logoLink && logoShowsInline(logo.mime_type) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoLink} alt={`${job.organizations?.name ?? "League"} logo`} className="max-h-40 max-w-full rounded-lg border border-line bg-white object-contain p-3" />
                )}
                <p className="mt-2 text-sm">
                  {logoLink ? (
                    <a href={logoLink} className="text-accent hover:underline">
                      Download {logo.file_name}
                    </a>
                  ) : (
                    logo.file_name
                  )}{" "}
                  <span className="text-muted">({LOGO_TYPES[logo.mime_type] ?? "file"})</span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>On file since {formatDate(logo.uploaded_at.slice(0, 10))}</span>
                  {logoSettledFor(job.created_at, logo) ? (
                    <Pill tone="ok">Confirmed for this job</Pill>
                  ) : (
                    <Pill tone="muted">Not yet confirmed by the league for this job</Pill>
                  )}
                </p>
              </>
            ) : (
              <Empty>No logo on file. The league is asked for it in the portal.</Empty>
            )}
            {office && job.org_id && (
              <div className="mt-3">
                <OfficeLogoUpload orgId={job.org_id} label={logo ? "Upload a new logo" : "Upload a logo"} />
              </div>
            )}
          </Card>

          <Card
            title="League money terms"
            action={job.organizations ? <Link href={`/leagues/${job.organizations.id}`} className="text-sm text-accent hover:underline">{office ? "Edit on league" : "League"}</Link> : undefined}
          >
            <MoneyTermsList terms={moneyTerms} />
          </Card>
          <Card title="Booking">
            <ul className="space-y-2 text-sm">
              {(holds ?? []).map((h) => (
                <li key={h.photo_day_id} className="flex justify-between gap-3">
                  <span className="text-muted">Hold</span>
                  <span>
                    {h.status === "held" ? `Held until ${formatDate(h.expires_on)}` : h.status === "confirmed" ? "Confirmed" : "Released"}
                  </span>
                </li>
              ))}
              <li className="flex justify-between gap-3">
                <span className="text-muted">Agreement</span>
                {signatures?.[0] ? (
                  <a href={`/portal/${id}/agreement/pdf`} className="text-accent hover:underline">
                    Signed by {signatures[0].signer_name}, {formatDate(signatures[0].signed_at.slice(0, 10))}
                  </a>
                ) : (
                  <span>Not signed</span>
                )}
              </li>
            </ul>
          </Card>

          <Card id="portal" title="Coordinator portal" action={<Link href={`/portal/${id}`} className="text-sm text-accent hover:underline">View as staff</Link>}>
            {office && (
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <Link
                  href={`/support/new?job=${id}&invite=1`}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110"
                >
                  Email portal invite
                </Link>
                <p className="min-w-0 flex-1 text-sm text-muted">
                  Opens an email that explains the portal, ready to edit and send. Each person you pick gets their own link.
                </p>
              </div>
            )}
            {office && (
              <details className="text-sm">
                <summary className="cursor-pointer text-xs text-muted hover:text-text">Make a link to copy and hand over yourself</summary>
                <div className="mt-3">
                  <PortalLinkForm jobId={id} contacts={emailContacts} />
                </div>
              </details>
            )}
            {linkHolders.length > 0 && (
              <ul className="mt-4 divide-y divide-line text-sm">
                {linkHolders.map(({ link: l, count }, i) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 py-3">
                    <div className="mr-auto">
                      <p>{(l.contacts as { full_name: string } | null)?.full_name ?? "Contact"}</p>
                      <p className="text-xs text-muted">
                        {count > 1 ? `${count} links open, the newest until ` : "Open until "}
                        {formatDate(l.expires_at.slice(0, 10))}
                        {l.last_used_at ? ` · last used ${formatDate(l.last_used_at.slice(0, 10))}` : " · not used yet"}
                      </p>
                      {holderInvites[i].emailedAt && (
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                          {holderInvites[i].test ? "Test invite sent" : "Invite emailed"}{" "}
                          {formatDate(todayIn(viewer.timeZone, new Date(holderInvites[i].emailedAt!)))}
                          {holderInvites[i].test && " (it went only to the test address)"}
                          {!holderInvites[i].test && holderInvites[i].opened && <Pill tone="ok">Opened</Pill>}
                          {!holderInvites[i].test && !holderInvites[i].opened && !holderInvites[i].quiet && <Pill>Not opened yet</Pill>}
                          {holderInvites[i].quiet && <Pill tone="warn">Not opened in {holderInvites[i].daysSince} days</Pill>}
                        </p>
                      )}
                    </div>
                    {office && l.contact_id && holderInvites[i].emailedAt && !holderInvites[i].opened && (
                      <Link
                        href={`/support/new?job=${id}&invite=reminder&contact=${l.contact_id}`}
                        className={holderInvites[i].quiet ? "px-2 py-2 text-sm font-semibold text-accent hover:underline" : "px-2 py-2 text-sm text-muted hover:text-accent hover:underline"}
                      >
                        Send a reminder
                      </Link>
                    )}
                    {office && l.contact_id && (
                      <form action={revokeContactLinks.bind(null, id, l.contact_id)}>
                        <ConfirmButton
                          ask={count > 1 ? `Revoke all ${count} of this contact's links? They will need a new one to get back in.` : "Revoke this link? The coordinator will need a new one to get back in."}
                          className="px-2 py-2 text-sm text-risk hover:underline"
                        >
                          Revoke
                        </ConfirmButton>
                      </form>
                    )}
                    {office && !l.contact_id && (
                      <form action={revokePortalLink.bind(null, id, l.id)}>
                        <ConfirmButton ask="Revoke this link?" className="px-2 py-2 text-sm text-risk hover:underline">
                          Revoke
                        </ConfirmButton>
                      </form>
                    )}
                    {office && l.contact_id && <FreshLink jobId={id} contactId={l.contact_id} />}
                  </li>
                ))}
              </ul>
            )}
            {oldLinks.length > 0 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-xs text-muted hover:text-text">
                  {oldLinks.length} older link{oldLinks.length === 1 ? "" : "s"} (revoked or expired)
                </summary>
                <ul className="mt-2 space-y-1 text-xs text-muted">
                  {oldLinks.map((l) => (
                    <li key={l.id}>
                      {(l.contacts as { full_name: string } | null)?.full_name ?? "Contact"} ·{" "}
                      {l.revoked_at ? `revoked ${formatDate(l.revoked_at.slice(0, 10))}` : "expired"}
                      {l.last_used_at ? ` · last used ${formatDate(l.last_used_at.slice(0, 10))}` : " · never used"}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Card>

          <Card
            id="parents"
            title="Parent photo day page"
            action={dayPage?.published ? <a href={`/day/${dayPage.slug}`} target="_blank" rel="noreferrer" className="text-sm text-accent hover:underline">Open</a> : undefined}
          >
            {dayPage ? (
              <p className="mb-3 break-all text-sm">
                {dayPage.published ? <Pill tone="ok">Live</Pill> : <Pill>Off</Pill>}{" "}
                <span className="text-muted">{origin}/day/{dayPage.slug}</span>
              </p>
            ) : (
              <p className="mb-3 text-sm text-muted">
                One public page per job for parents: dates, place, what to wear and bring, the prepay link and coupon, and team times once the
                schedule is in. Never player names.
              </p>
            )}
            {office && <DayPageForm jobId={id} page={dayPage ?? null} />}
          </Card>

          {office && (
            <Card title="Mail" action={<Link href={`/support/new?job=${id}`} className="text-sm font-semibold text-accent hover:underline">New email</Link>}>
              {(planningMail?.length ?? 0) === 0 && <p className="text-sm text-muted">No mail for this job yet.</p>}
              <ul className="divide-y divide-line text-sm">
                {planningMail!.map((m) => (
                  <li key={m.id}>
                    <Link href={`/support/${m.id}`} className="block py-2 hover:text-accent">
                      <span className="block truncate font-medium">{m.subject}</span>
                      <span className="block text-xs text-muted">
                        {m.customer_name ?? m.customer_email ?? "Unknown sender"}
                        {m.last_message_at ? ` · ${new Date(m.last_message_at).toLocaleDateString("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric" })}` : ""}
                        {m.kind === "customer" ? " · customer support" : ""}
                        {m.status === "new" || m.status === "open" ? " · needs a reply" : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Links">
            {(() => {
              const list = (
            <ul className="space-y-2 text-sm">
              <LinkRow label="Captura gallery" value={links?.captura_gallery_id ? String(links.captura_gallery_id) : null} />
              <LinkRow label="Online shop" href={jobShopUrl(links)} text={jobShopUrl(links)?.replace(/^https:\/\//, "")} />
              <LinkRow label="Notion page" href={links?.notion_page_url} />
              <LinkRow label="Drive folder" href={links?.drive_folder_url} />
            </ul>
              );
              return office ? <LinksEditor jobId={id} links={links ?? null}>{list}</LinksEditor> : list;
            })()}
          </Card>

          {orderTotals && (
            <Card title="Orders">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <Detail label="Orders">
                  {orderTotals.orders.toLocaleString("en-US")}
                  {orderTotals.orders ? ` (${Math.round((orderTotals.prepay_orders / orderTotals.orders) * 100)}% prepay)` : ""}
                </Detail>
                <Detail label="Gross">{money.format(Number(orderTotals.gross))}</Detail>
                <Detail label="Net pay">{money.format(Number(orderTotals.net_pay))}</Detail>
                <Detail label="Buyers">{orderTotals.buyers.toLocaleString("en-US")}</Detail>
                <Detail label="Refunded">{Number(orderTotals.refunded) ? money.format(Number(orderTotals.refunded)) : "None"}</Detail>
                <Detail label="Last order">{formatDate(orderTotals.last_order_on)}</Detail>
              </dl>
              <p className="mt-3 text-xs text-muted">
                From the order ledger. <Link href="/orders" className="underline hover:text-accent">All orders</Link>
              </p>
            </Card>
          )}

          {office && ["in_production", "at_lab", "delivered"].includes(job.status) && <FoldersCard job={job} firstDay={days?.[0]?.date ?? null} timeZone={viewer.timeZone} />}

          {office && ["in_production", "at_lab", "delivered", "complete"].includes(job.status) && <DeliveryCard job={job} timeZone={viewer.timeZone} />}

          <Card id="contacts" title="Contacts" action={<Link href="/contacts" className="text-sm text-accent hover:underline">Contact book</Link>}>
            <JobContacts jobId={id} contacts={jobContacts} book={contactBook} leagueMain={jobContacts.length ? null : leagueMain} canEdit={office} />
          </Card>

          {office && siblings.length > 0 && (
            <Card title="Combine jobs">
              <p className="mb-3 text-sm text-muted">
                {job.organizations?.name ?? "This league"} has {siblings.length === 1 ? "another job" : `${siblings.length} other jobs`}. If one of them is really another photo day of this job, bring it in here.
              </p>
              <CombineForm jobId={id} others={siblings} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function LinkRow({ label, href, value, text }: { label: string; href?: string | null; value?: string | null; text?: string | null }) {
  return (
    <li className="flex justify-between gap-3">
      <span className="text-muted">{label}</span>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="truncate text-accent hover:underline">
          {text ?? "Open"}
        </a>
      ) : (
        <span>{value ?? "None"}</span>
      )}
    </li>
  );
}

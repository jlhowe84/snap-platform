import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, Pill, cx } from "@/components/ui";
import { formatDate, formatTime, todayIn } from "@/lib/dates";
import { planningDates } from "@/lib/planning/dates";
import { MessageThread } from "@/components/message-thread";
import { MessageForm } from "@/components/message-form";
import { shapeThread } from "@/lib/portal/messages";
import { postPortalMessage } from "./message-actions";
import { logoSettledFor } from "@/lib/logos/types";

/** `due` is the date shown beside a step that is still open. */
type Step = { title: string; detail: string; state: "done" | "todo" | "later"; due?: string | null; href?: string; cta?: string };

export default async function PortalJob({ params }: PageProps<"/portal/[jobId]">) {
  const viewer = await requirePortalViewer();
  const today = todayIn(viewer.timeZone);
  const { jobId } = await params;
  const supabase = await createClient();

  const { data: job } = await supabase.from("jobs").select("id, name, status, org_id, created_at").eq("id", jobId).maybeSingle();
  if (!job) notFound();

  const [{ data: days }, { data: holds }, { data: signatures }, { data: readiness }, { data: due }, { data: messages }] = await Promise.all([
    supabase.from("photo_days").select("id, date, original_date, status, start_time, end_time, location_name, city, state").eq("job_id", jobId).order("date"),
    supabase.from("date_holds").select("photo_day_id, status, expires_on").eq("job_id", jobId),
    supabase.from("agreement_signatures").select("id, signer_name, signed_at").eq("job_id", jobId).order("signed_at", { ascending: false }).limit(1),
    supabase.from("photo_day_readiness").select("*").eq("job_id", jobId),
    supabase.rpc("planning_due", { p_job_id: jobId }),
    // RLS leaves office-only notes out for a coordinator. The newest 200 are plenty for one job.
    supabase
      .from("job_messages")
      .select("id, author_id, author_kind, body, internal, created_at, profiles(full_name)")
      .eq("job_id", jobId)
      .eq("internal", false)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  // One logo per league, kept between seasons. Each job asks once whether it is still right.
  const { data: logo } = job.org_id
    ? await supabase.from("organization_logos").select("confirmed_at").eq("org_id", job.org_id).maybeSingle()
    : { data: null };
  const logoDone = logoSettledFor(job.created_at, logo);
  const thread = shapeThread(messages ?? [], { id: viewer.id, staff: viewer.staff, companyName: viewer.companyName });

  const signature = signatures?.[0];
  const released = job.status === "released" || job.status === "cancelled";
  const held = (holds ?? []).filter((h) => h.status === "held");
  const firstExpiry = held.map((h) => h.expires_on).sort()[0];
  const r = readiness?.[0];
  // A job with several photo days is done when every day's schedule is in.
  const scheduleDone = !!readiness?.length && readiness.every((x) => x.schedule === "submitted" || x.schedule === "complete");
  const dates = planningDates(days?.[0]?.date ?? null, due?.[0]?.weeks_due, due?.[0]?.deadline_days);

  const steps: Step[] = [
    {
      title: "Confirm your date",
      detail: signature
        ? `Signed by ${signature.signer_name} on ${formatDate(signature.signed_at.slice(0, 10))}.`
        : firstExpiry
          ? `We are holding your date until ${formatDate(firstExpiry)}. Read and sign the agreement to confirm it.`
          : "Read and sign the photo day agreement.",
      state: signature ? "done" : "todo",
      due: firstExpiry,
      href: `/portal/${jobId}/agreement`,
      cta: signature ? "View agreement" : "Read and sign",
    },
    {
      title: "Planning form",
      detail: r?.planning_form === "submitted" ? "Received. Thank you." : "Tell us about your teams, fields and picture day contact.",
      state: r?.planning_form === "submitted" ? "done" : signature ? "todo" : "later",
      due: dates.askBy,
      href: signature ? `/portal/${jobId}/planning` : undefined,
      cta: r?.planning_form === "submitted" ? "View or change" : "Fill in",
    },
    {
      title: "Rosters",
      detail:
        r && r.roster !== "not_received"
          ? "Received."
          : "Upload your rosters in any format: spreadsheet, PDF or a photo.",
      state: r && r.roster !== "not_received" ? "done" : signature ? "todo" : "later",
      due: dates.askBy,
      href: signature ? `/portal/${jobId}/rosters` : undefined,
      cta: r && r.roster !== "not_received" ? "Add or view" : "Upload",
    },
    {
      title: "Picture day schedule",
      detail: scheduleDone
        ? "Submitted."
        : "Place each team in a time slot.",
      state: scheduleDone ? "done" : signature ? "todo" : "later",
      due: dates.askBy,
      href: signature ? `/portal/${jobId}/schedule` : undefined,
      cta: scheduleDone ? "View or change" : "Build",
    },
    ...(job.org_id
      ? [
          {
            title: "League logo",
            detail: logoDone
              ? "On file. Thank you."
              : logo
                ? "We have a logo on file from before. Tell us if it is still the one to use."
                : "Send us your league logo. We keep it for future seasons.",
            state: logoDone ? ("done" as const) : signature ? ("todo" as const) : ("later" as const),
            href: signature ? `/portal/${jobId}/logo` : undefined,
            cta: logoDone ? "View or change" : logo ? "Check it" : "Upload",
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader eyebrow="Photo day" title={job.name} />

      {released && (
        <p className="mb-6 rounded-lg border border-risk/40 p-4 text-sm text-risk">
          This date is no longer held for you. Reply to our last email if you would still like a photo day.
        </p>
      )}

      <Card title="When and where" className="mb-6">
        <ul className="divide-y divide-line">
          {(days ?? []).map((d) => {
            const hold = holds?.find((h) => h.photo_day_id === d.id);
            return (
              <li key={d.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                <div>
                  <p className="font-medium">{formatDate(d.date, { weekday: true })}</p>
                  <p className="text-sm text-muted">
                    {[formatTime(d.start_time), formatTime(d.end_time)].filter(Boolean).join(" to ") || "Times to confirm"}
                    {" · "}
                    {[d.location_name, d.city, d.state].filter(Boolean).join(", ") || "Location to confirm"}
                  </p>
                </div>
                {d.status === "postponed" ? (
                  <Pill tone="warn">Postponed, new date to come</Pill>
                ) : d.status === "cancelled" ? (
                  <Pill tone="risk">Cancelled</Pill>
                ) : (
                  <>
                    {d.original_date && d.original_date !== d.date && <Pill tone="warn">Moved from {formatDate(d.original_date)}</Pill>}
                    {hold?.status === "held" && <Pill tone="warn">Held until {formatDate(hold.expires_on)}</Pill>}
                    {hold?.status === "confirmed" && <Pill tone="ok">Confirmed</Pill>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {!released && signature && dates.deadline && !(r && r.roster !== "not_received" && scheduleDone) && (
        <p className="mb-4 text-sm text-muted">
          Your roster and schedule are due {formatDate(dates.askBy, { weekday: true })}. The last day we can take them is{" "}
          {formatDate(dates.deadline, { weekday: true })}.
        </p>
      )}

      {!released && (
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li
              key={s.title}
              className={cx(
                "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4",
                s.state === "later" && "opacity-60",
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  className={cx(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    s.state === "done" ? "bg-ok text-bg" : "bg-surface-2 text-muted",
                  )}
                  aria-hidden
                >
                  {s.state === "done" ? "✓" : i + 1}
                </span>
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {s.title}
                    {s.state === "todo" && s.due && <Pill tone={s.due < today ? "risk" : "warn"}>{s.due < today ? "Was due" : "Due"} {formatDate(s.due)}</Pill>}
                  </p>
                  <p className="text-sm text-muted">{s.state === "later" ? "Opens once your date is confirmed." : s.detail}</p>
                </div>
              </div>
              {s.href && (
                <Link
                  href={s.href}
                  className={cx(
                    "rounded-lg px-4 py-2.5 text-base font-semibold",
                    s.state === "done" ? "border border-line hover:bg-surface-2" : "bg-accent text-accent-ink hover:brightness-110",
                  )}
                >
                  {s.cta}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}

      <Card id="messages" title={`Messages${thread.length ? ` (${thread.length})` : ""}`} className="mt-6">
        <MessageThread
          items={thread}
          timeZone={viewer.timeZone}
          empty={`Have a question about your photo day? Write to ${viewer.companyName ?? "us"} here and we will answer in this same place.`}
        />
        <div className="mt-4 border-t border-line pt-4">
          <MessageForm
            action={postPortalMessage.bind(null, jobId)}
            placeholder={viewer.staff ? "Write to the league. They read it here in their portal." : "Write your question or note here."}
          />
        </div>
      </Card>
    </>
  );
}

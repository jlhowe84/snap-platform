import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { OFFICE_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { SUPPORT_ROLES } from "@/lib/support/labels";
import { splitAddresses } from "@/lib/mail/addresses";
import { todayIn } from "@/lib/dates";
import { ComposeForm } from "./compose-form";
import { cleanHtml } from "@/lib/mail/rich";
import { formatDate } from "@/lib/dates";
import { renderMessage, MESSAGE_SETTING_KEYS } from "@/lib/messages/catalog";
import { INVITE_CONTACT, INVITE_LINK, INVITE_MESSAGE, inviteKind } from "@/lib/portal/invite";
import { portalLinkExpiry } from "@/lib/portal/token";

export const metadata: Metadata = { title: "New planning email" };

// A new planning email to a job's contacts. Pick the job first; the people
// on it (and on its league) are offered as recipients.
//
// With ?invite=1 (or ?invite=reminder) it is a portal invite: the message
// starts from the wording in Settings, Messages, and each person ticked gets
// their own email and their own portal link.
export default async function NewEmailPage({ searchParams }: { searchParams: Promise<{ job?: string; invite?: string; contact?: string }> }) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const params = await searchParams;
  const asked = z.uuid().safeParse(params.job);
  // Making a portal link is office work, the same as on the job page.
  const kind = hasAnyRole(viewer, OFFICE_ROLES) ? inviteKind(params.invite) : null;
  const supabase = await createClient();

  if (!asked.success) {
    // Jobs with a photo day today or later, soonest first.
    const { data: days } = await supabase
      .from("photo_days")
      .select("date, jobs!inner(id, name)")
      .gte("date", todayIn(viewer.timeZone))
      .order("date")
      .limit(400);
    const jobs = new Map<string, string>();
    for (const d of days ?? []) {
      const j = d.jobs as { id: string; name: string } | null;
      if (j && !jobs.has(j.id)) jobs.set(j.id, j.name);
    }
    return (
      <>
        <PageHeader eyebrow="Leagues · Planning mail" title="New email" back={{ href: "/support?kind=planning", label: "Planning mail" }} />
        <Card title="Which job is this about?">
          {jobs.size === 0 ? (
            <Empty>No job has a photo day ahead. Open a job from the Jobs page and use New email there.</Empty>
          ) : (
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                Job
                <select name="job" required className="mt-1 block w-80 max-w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm normal-case tracking-normal text-text">
                  {[...jobs].map(([id, name]) => (
                    <option key={id} value={id}>{name}</option>
                  ))}
                </select>
              </label>
              <button className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">Continue</button>
            </form>
          )}
          <p className="mt-3 text-sm text-muted">
            Jobs with a photo day ahead are listed. For another job, open it from <Link href="/jobs" className="text-accent hover:underline">Jobs</Link> and use New email on its page.
          </p>
        </Card>
      </>
    );
  }

  const { data: job } = await supabase.from("jobs").select("id, name, org_id").eq("id", asked.data).maybeSingle();
  if (!job) {
    return (
      <>
        <PageHeader eyebrow="Leagues · Planning mail" title="New email" back={{ href: "/support?kind=planning", label: "Planning mail" }} />
        <Card><Empty>That job was not found.</Empty></Card>
      </>
    );
  }
  const [{ data: onJob }, { data: onLeague }, { data: settings }] = await Promise.all([
    supabase.from("job_contacts").select("contacts(id, full_name, email)").eq("job_id", job.id),
    job.org_id
      ? supabase.from("organization_contacts").select("ended_on, contacts(id, full_name, email)").eq("org_id", job.org_id).is("ended_on", null)
      : Promise.resolve({ data: [] as { contacts: unknown }[] }),
    supabase.from("settings").select("key, value").in("key", ["mail.test_mode", "mail.test_recipient", "mail.from_planning"]),
  ]);
  type Person = { id: string; full_name: string; email: string | null } | null;
  const seen = new Set<string>();
  const people: { id: string; name: string; email: string; where: string }[] = [];
  for (const [list, where] of [[onJob ?? [], "On this job"], [onLeague ?? [], "League contact"]] as const) {
    for (const row of list) {
      const c = row.contacts as Person;
      // An invite goes to the one address the portal link signs in with: the contact's first.
      for (const email of kind ? splitAddresses(c?.email).slice(0, 1) : splitAddresses(c?.email)) {
        const key = email.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        people.push({ id: c!.id, name: c!.full_name, email: key, where });
      }
    }
  }
  const setting = (key: string) => (settings ?? []).find((s) => s.key === key)?.value;
  const testMode = setting("mail.test_mode") !== false;
  const testTo = typeof setting("mail.test_recipient") === "string" ? (setting("mail.test_recipient") as string) : null;
  const from = typeof setting("mail.from_planning") === "string" ? (setting("mail.from_planning") as string) : null;

  const { data: me } = await supabase.from("profiles").select("signature_html").eq("id", viewer.id).maybeSingle();
  const signature = me?.signature_html ? cleanHtml(me.signature_html) : "";

  let invite: { subject: string; body: string; picked: string[]; reminder: boolean; expires: string | null; guides: { field: string; label: string; file: string }[] } | null = null;
  if (kind) {
    const today = todayIn(viewer.timeZone);
    const [{ data: days }, { data: saved }, { data: league }, { data: company }] = await Promise.all([
      supabase.from("photo_days").select("date, status").eq("job_id", job.id).order("date"),
      supabase.from("settings").select("key, value").in("key", MESSAGE_SETTING_KEYS),
      job.org_id ? supabase.from("organizations").select("name").eq("id", job.org_id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("companies").select("name").eq("id", viewer.companyId).maybeSingle(),
    ]);
    const live = (days ?? []).filter((d) => d.status === "scheduled");
    const coming = live.find((d) => d.date >= today) ?? live.at(-1) ?? null;
    const expires = formatDate(portalLinkExpiry((days ?? []).at(-1)?.date).toISOString().slice(0, 10), { weekday: true });
    // The company's coordinator guides on file ride along unless they are unticked.
    const { portalGuides } = await import("@/lib/portal/guide");
    const { GUIDE_LABEL } = await import("@/lib/portal/guide-types");
    const guides = (await portalGuides(viewer.companyId)).map((g) => ({ field: GUIDE_LABEL[g.kind].field, label: GUIDE_LABEL[g.kind].name.toLowerCase(), file: g.name }));
    // "a short portal guide and a planning guide", or nothing when none is on file.
    const guideWords = guides.map((g, i) => (i === 0 ? `a short ${g.label}` : `a ${g.label}`)).join(" and ");
    const message = renderMessage(
      INVITE_MESSAGE[kind],
      {
        // These two stay as blanks: they are filled for each person when the email is sent.
        contact: INVITE_CONTACT,
        portal_link: INVITE_LINK,
        league: league?.name ?? job.name,
        photo_day: coming ? (formatDate(coming.date, { weekday: true }) ?? "your photo day") : "a date we are still setting",
        link_expires: expires ?? "",
        guides: guideWords,
        company: company?.name ?? "",
      },
      Object.fromEntries((saved ?? []).map((r) => [r.key, r.value])),
    );
    const wanted = z.uuid().safeParse(params.contact);
    const picked = wanted.success && people.some((p) => p.id === wanted.data) ? [wanted.data] : people.slice(0, 1).map((p) => p.id);
    // With no signature on file, the email still needs a name at the bottom.
    const body = signature ? message.body : `${message.body}\n\nThank you,\n${viewer.name || (company?.name ?? "")}`.trimEnd();
    invite = { subject: message.subject, body, picked, reminder: kind === "reminder", expires: expires ?? null, guides };
  }

  return (
    <>
      <PageHeader
        eyebrow="Leagues · Planning mail"
        title={invite ? (invite.reminder ? "Portal invite reminder" : "Portal invite") : "New email"}
        back={{ href: `/jobs/${job.id}${invite ? "#portal" : ""}`, label: job.name }}
      />
      <div className="max-w-3xl">
        <Card title={`To the contacts of ${job.name}`}>
          <ComposeForm jobId={job.id} people={people} from={from} testMode={testMode} testTo={testTo} signature={signature} invite={invite} />
        </Card>
      </div>
    </>
  );
}

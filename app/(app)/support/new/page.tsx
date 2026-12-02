import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { SUPPORT_ROLES } from "@/lib/support/labels";
import { splitAddresses } from "@/lib/mail/addresses";
import { todayIn } from "@/lib/dates";
import { ComposeForm } from "./compose-form";
import { cleanHtml } from "@/lib/mail/rich";

export const metadata: Metadata = { title: "New planning email" };

// A new planning email to a job's contacts. Pick the job first; the people
// on it (and on its league) are offered as recipients.
export default async function NewEmailPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const asked = z.uuid().safeParse((await searchParams).job);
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
    supabase.from("job_contacts").select("contacts(full_name, email)").eq("job_id", job.id),
    job.org_id
      ? supabase.from("organization_contacts").select("ended_on, contacts(full_name, email)").eq("org_id", job.org_id).is("ended_on", null)
      : Promise.resolve({ data: [] as { contacts: unknown }[] }),
    supabase.from("settings").select("key, value").in("key", ["mail.test_mode", "mail.test_recipient", "mail.from_planning"]),
  ]);
  type Person = { full_name: string; email: string | null } | null;
  const seen = new Set<string>();
  const people: { name: string; email: string; where: string }[] = [];
  for (const [list, where] of [[onJob ?? [], "On this job"], [onLeague ?? [], "League contact"]] as const) {
    for (const row of list) {
      const c = row.contacts as Person;
      for (const email of splitAddresses(c?.email)) {
        const key = email.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        people.push({ name: c!.full_name, email: key, where });
      }
    }
  }
  const setting = (key: string) => (settings ?? []).find((s) => s.key === key)?.value;
  const testMode = setting("mail.test_mode") !== false;
  const testTo = typeof setting("mail.test_recipient") === "string" ? (setting("mail.test_recipient") as string) : null;
  const from = typeof setting("mail.from_planning") === "string" ? (setting("mail.from_planning") as string) : null;

  const { data: me } = await supabase.from("profiles").select("signature_html").eq("id", viewer.id).maybeSingle();
  const signature = me?.signature_html ? cleanHtml(me.signature_html) : "";

  return (
    <>
      <PageHeader eyebrow="Leagues · Planning mail" title="New email" back={{ href: `/jobs/${job.id}`, label: job.name }} />
      <div className="max-w-3xl">
        <Card title={`To the contacts of ${job.name}`}>
          <ComposeForm jobId={job.id} people={people} from={from} testMode={testMode} testTo={testTo} signature={signature} />
        </Card>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ADMIN_ROLES, OFFICE_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import type { PickPerson } from "@/components/contact-picker";
import { findTwins, roleLabel } from "@/lib/contacts/edit";
import { formatDate } from "@/lib/dates";
import { CHANNEL_LABEL } from "@/lib/leagues/edit";
import { splitAddresses } from "@/lib/mail/addresses";
import { inviteStatus } from "@/lib/portal/invite";
import { createClient } from "@/lib/supabase/server";
import { ContactEditor, DeleteContact, MergeAnother, MergeTwin } from "../forms";

export const metadata: Metadata = { title: "Contact" };

const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : null);

// One person: their details, where they are linked, and how mail with them stands.
export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: person } = await supabase.from("contacts").select("*").eq("id", id).maybeSingle();
  if (!person) notFound();
  const addresses = splitAddresses(person.email).map((a) => a.toLowerCase());

  const [{ data: leagues }, { data: jobs }, { data: links }, { data: mail }, { data: everyone }] = await Promise.all([
    supabase
      .from("organization_contacts")
      .select("id, org_id, role, is_primary, started_on, ended_on, organizations(name)")
      .eq("contact_id", id)
      .order("ended_on", { ascending: false, nullsFirst: true }),
    supabase.from("job_contacts").select("job_id, role, is_primary, gets_email, jobs(name, status, photo_days(date))").eq("contact_id", id),
    supabase.from("portal_links").select("job_id, contact_id, created_at, emailed_at, emailed_test, last_used_at, revoked_at, expires_at").eq("contact_id", id),
    addresses.length
      ? supabase
          .from("support_conversations")
          .select("id, subject, status, kind, last_message_at")
          .in("customer_email", addresses)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(15)
      : Promise.resolve({ data: [] as { id: string; subject: string; status: string; kind: string; last_message_at: string | null }[] }),
    supabase.from("contacts").select("id, full_name, email, phone").order("full_name").limit(5000),
  ]);

  const others = (everyone ?? []).filter((c) => c.id !== id);
  const byId = new Map((everyone ?? []).map((c) => [c.id, c]));
  const twins = (findTwins(everyone ?? []).get(id) ?? []).flatMap((t) => {
    const c = byId.get(t.id);
    return c ? [{ ...c, why: t.why }] : [];
  });
  const mergeChoices: PickPerson[] = office ? others.map((c) => ({ id: c.id, name: c.full_name, detail: [c.email, c.phone].filter(Boolean).join(" · ") })) : [];

  const now = new Date();
  const jobRows = (jobs ?? [])
    .map((j) => {
      const job = j.jobs as { name: string; status: string; photo_days: { date: string }[] } | null;
      const dates = (job?.photo_days ?? []).map((d) => d.date).sort();
      const mine = (links ?? []).filter((l) => l.job_id === j.job_id);
      return { ...j, name: job?.name ?? "Job", status: job?.status ?? "", first: dates[0] ?? null, invite: mine.length ? inviteStatus(mine, now) : null, links: mine.length };
    })
    .sort((a, b) => (b.first ?? "").localeCompare(a.first ?? ""));
  const unlinked = !(leagues ?? []).length && !jobRows.length;

  return (
    <>
      <PageHeader back={{ href: "/contacts", label: "Contacts" }} eyebrow={person.role_title ?? "Contact"} title={person.full_name} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card title="Details">
            {(() => {
              const facts = (
                <dl className="space-y-2 text-sm">
                  {(
                    [
                      ["Email", person.email],
                      ["Phone", person.phone],
                      ["Title", person.role_title],
                      ["Best way to reach them", person.preferred_channel ? CHANNEL_LABEL[person.preferred_channel as keyof typeof CHANNEL_LABEL] : null],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="flex flex-wrap justify-between gap-x-4">
                      <dt className="text-muted">{k}</dt>
                      <dd className="[overflow-wrap:anywhere]">{v || "Not set"}</dd>
                    </div>
                  ))}
                  {person.notes && <p className="whitespace-pre-wrap border-t border-line pt-2 text-muted">{person.notes}</p>}
                </dl>
              );
              return office ? (
                <ContactEditor
                  person={{ id, fullName: person.full_name, email: person.email, phone: person.phone, roleTitle: person.role_title, preferredChannel: person.preferred_channel, notes: person.notes }}
                >
                  {facts}
                </ContactEditor>
              ) : (
                facts
              );
            })()}
          </Card>

          <Card title="Leagues">
            {leagues?.length ? (
              <ul className="space-y-3 text-sm">
                {leagues.map((l) => (
                  <li key={l.id}>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <Link href={`/leagues/${l.org_id}`} className="hover:text-accent hover:underline">{(l.organizations as { name: string } | null)?.name ?? "League"}</Link>
                      {l.is_primary && <Pill tone="accent">Main contact</Pill>}
                      {l.ended_on && <Pill>Ended {formatDate(l.ended_on)}</Pill>}
                    </p>
                    {l.role && <p className="text-muted">{l.role}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Not on a league. Add them from a league&rsquo;s People card.</Empty>
            )}
          </Card>

          {office && (
            <Card title="Duplicates and merging">
              {twins.length ? (
                <ul className="mb-2 space-y-3 text-sm">
                  {twins.map((t) => (
                    <li key={t.id}>
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <Link href={`/contacts/${t.id}`} className="hover:text-accent hover:underline">{t.full_name}</Link>
                        <Pill tone="warn">{t.why === "email" ? "Same email" : "Same name"}</Pill>
                      </p>
                      <p className="text-muted [overflow-wrap:anywhere]">{[t.email, t.phone].filter(Boolean).join(" · ") || "No email or phone"}</p>
                      <MergeTwin keepId={id} keepName={person.full_name} twin={{ id: t.id, name: t.full_name }} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mb-2 text-sm text-muted">No other record shares this person&rsquo;s name or email.</p>
              )}
              <MergeAnother keepId={id} keepName={person.full_name} people={mergeChoices} />
              {unlinked && hasAnyRole(viewer, ADMIN_ROLES) && <DeleteContact id={id} name={person.full_name} />}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Jobs">
            {jobRows.length ? (
              <ul className="space-y-3 text-sm">
                {jobRows.map((j) => (
                  <li key={j.job_id}>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <Link href={`/jobs/${j.job_id}#contacts`} className="hover:text-accent hover:underline">{j.name}</Link>
                      {j.is_primary && <Pill tone="accent">Main</Pill>}
                      {!j.gets_email && <Pill>No job emails</Pill>}
                    </p>
                    <p className="text-muted">
                      {[
                        roleLabel(j.role),
                        j.first ? formatDate(j.first) : "No photo day yet",
                        j.status.replace(/_/g, " "),
                        j.invite
                          ? j.invite.opened
                            ? "Portal opened"
                            : j.invite.emailedAt
                              ? `Portal invite sent ${day(j.invite.emailedAt)}${j.invite.test ? " (test)" : ""}, not opened`
                              : "Portal link made, not emailed"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Not on a job. Add them from a job&rsquo;s Contacts card.</Empty>
            )}
          </Card>

          <Card title="Email conversations">
            {mail?.length ? (
              <ul className="space-y-3 text-sm">
                {mail.map((m) => (
                  <li key={m.id}>
                    <Link href={`/support/${m.id}`} className="font-medium hover:text-accent hover:underline">{m.subject || "No subject"}</Link>
                    <p className="text-muted">{[m.kind === "planning" ? "Planning" : "Support", m.status.replace(/_/g, " "), day(m.last_message_at)].filter(Boolean).join(" · ")}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{addresses.length ? "No conversations with this person's address yet." : "No email address on file, so no conversations can be matched."}</Empty>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

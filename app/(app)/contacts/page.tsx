import type { Metadata } from "next";
import Link from "next/link";
import { hasAnyRole, requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, Empty, PageHeader, Pill } from "@/components/ui";
import { findTwins } from "@/lib/contacts/edit";
import { plain } from "@/lib/search-words";
import { ContactSearch } from "./contact-search";

export const metadata: Metadata = { title: "Contacts" };

const SHOW = [
  ["all", "Everyone"],
  ["no-email", "No email"],
  ["unlinked", "Not on a league or job"],
  ["duplicates", "Possible duplicates"],
] as const;
type Show = (typeof SHOW)[number][0];

// The contact book: every league person and job contact in one list. The
// office edits; support reads. Crew and coordinators never see it (RLS).
export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const params = await searchParams;
  const show: Show = SHOW.find(([key]) => key === params.show)?.[0] ?? "all";
  const supabase = await createClient();

  const { data: people, error } = await supabase
    .from("contacts")
    .select("id, full_name, email, phone, role_title, organization_contacts(org_id, role, is_primary, ended_on, organizations(name)), job_contacts(job_id)")
    .order("full_name")
    .limit(5000);

  const all = people ?? [];
  const twins = findTwins(all);
  const linked = (p: (typeof all)[number]) => p.organization_contacts.length > 0 || p.job_contacts.length > 0;
  const counts: Record<Show, number> = {
    all: all.length,
    "no-email": all.filter((p) => !p.email?.trim()).length,
    unlinked: all.filter((p) => !linked(p)).length,
    duplicates: all.filter((p) => twins.has(p.id)).length,
  };
  const listed = all.filter((p) =>
    show === "no-email" ? !p.email?.trim() : show === "unlinked" ? !linked(p) : show === "duplicates" ? twins.has(p.id) : true,
  );

  return (
    <>
      <PageHeader eyebrow="Jobs" title="Contacts">
        {office && <ButtonLink href="/contacts/new">New contact</ButtonLink>}
      </PageHeader>
      <nav className="mb-4 flex flex-wrap gap-2">
        {SHOW.map(([key, label]) => (
          <Link
            key={key}
            href={key === "all" ? "/contacts" : `/contacts?show=${key}`}
            className={
              "rounded-full border px-3 py-1 text-sm " +
              (show === key ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:text-text")
            }
          >
            {label} ({counts[key]})
          </Link>
        ))}
      </nav>
      <Card>
        {error ? (
          <Empty>Could not load the contact book: {error.message}</Empty>
        ) : !listed.length ? (
          <Empty>{show === "all" ? "No contacts yet." : "Nobody fits this filter."}</Empty>
        ) : (
          <ContactSearch
            key={show}
            rows={listed.map((p) => {
              const leagues = p.organization_contacts
                .filter((o) => !o.ended_on)
                .map((o) => ({ name: (o.organizations as { name: string } | null)?.name ?? "League", role: o.role, main: o.is_primary }));
              const past = p.organization_contacts.length - leagues.length;
              const jobs = p.job_contacts.length;
              const node = (
                <Link href={`/contacts/${p.id}`} className="grid min-w-0 gap-1 px-2 py-3 md:grid-cols-[1.4fr_1.6fr_1.8fr_12rem] md:items-center md:gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.full_name}</p>
                    <p className="truncate text-sm text-muted">{leagues[0]?.role ?? p.role_title ?? ""}</p>
                  </div>
                  <p className="min-w-0 text-sm text-muted [overflow-wrap:anywhere]">
                    {leagues.length ? leagues.map((l) => l.name).join(", ") : past ? "Past league contact" : "No league"}
                  </p>
                  <p className="min-w-0 text-sm text-muted [overflow-wrap:anywhere]">{[p.email, p.phone].filter(Boolean).join(" · ") || "No email or phone"}</p>
                  <div className="flex flex-wrap items-center gap-1 md:justify-end">
                    {twins.has(p.id) && <Pill tone="warn">Possible duplicate</Pill>}
                    <span className="text-sm text-muted">
                      {jobs} job{jobs === 1 ? "" : "s"}
                    </span>
                  </div>
                </Link>
              );
              return {
                id: p.id,
                words: plain([p.full_name, p.email, p.phone, p.phone?.replace(/\D/g, ""), p.role_title, ...leagues.map((l) => `${l.name} ${l.role ?? ""}`)].filter(Boolean).join(" ")),
                node,
              };
            })}
          />
        )}
      </Card>
    </>
  );
}

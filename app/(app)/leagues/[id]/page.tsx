import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff, hasAnyRole, OFFICE_ROLES } from "@/lib/auth";
import { MoneyTermsForm } from "./terms-form";
import { CallForm } from "./call-form";
import { AddPerson, LeagueDetailsEditor, PersonEditor } from "./edit-forms";
import { ORG_TYPE_LABEL } from "@/lib/leagues/edit";
import { logoUrl } from "@/lib/logos/files";
import { OfficeLogoUpload } from "../logo-upload";
import { LOGO_TYPES, logoShowsInline } from "@/lib/logos/types";
import { MoneyTermsList } from "@/components/money-terms";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, Empty, PageHeader, Pill, StatusDot } from "@/components/ui";
import { formatDate, formatRange } from "@/lib/dates";
import { OFFER_STAGE_LABEL, STATUS_LABEL, STATUS_TONE } from "@/lib/labels";

const CHANNEL_LABEL: Record<string, string> = {
  email: "email", call: "call", text: "text", portal: "portal", meeting: "meeting", note: "note",
};

export default async function LeaguePage({ params }: PageProps<"/leagues/[id]">) {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const { id } = await params;
  const supabase = await createClient();

  const { data: org } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  if (!org) notFound();

  const [{ data: jobs }, { data: people }, { data: offers }, { data: timeline }, { data: terms }] = await Promise.all([
    supabase
      .from("job_overview")
      .select("id, name, season, first_date, last_date, status")
      .eq("org_id", id)
      .order("first_date", { ascending: false, nullsFirst: true }),
    supabase
      .from("organization_contacts")
      .select("id, role, is_primary, contacts(id, full_name, email, phone, preferred_channel)")
      .eq("org_id", id)
      .is("ended_on", null)
      .order("is_primary", { ascending: false })
      .order("created_at"),
    supabase
      .from("season_offers")
      .select("id, season, stage, tier, priority_rank")
      .eq("org_id", id)
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("touchpoints")
      .select("id, channel, direction, summary, outcome, actor_kind, occurred_at, profiles(full_name), contacts(full_name)")
      .eq("org_id", id)
      .order("occurred_at", { ascending: false })
      .limit(25),
    supabase
      .from("organization_terms")
      .select("sponsorship, rebate, parent_discount, other_terms")
      .eq("org_id", id)
      .maybeSingle(),
  ]);
  const { data: logo } = await supabase
    .from("organization_logos")
    .select("storage_path, file_name, mime_type, uploaded_at, confirmed_at")
    .eq("org_id", id)
    .maybeSingle();
  const logoLink = logo ? await logoUrl(logo.storage_path, logo.file_name) : null;
  const money = terms ?? { sponsorship: null, rebate: null, parent_discount: null, other_terms: null };

  return (
    <>
      <PageHeader back={{ href: "/leagues", label: "Leagues" }} eyebrow={org.relationship ?? "League"} title={org.name}>
        {!org.active && <Pill tone="warn">Inactive</Pill>}
        <ButtonLink href={`/jobs/new?org=${org.id}`} variant="ghost">New job</ButtonLink>
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
        <Card title={`Jobs (${jobs?.length ?? 0})`}>
          {jobs?.length ? (
            <ul className="divide-y divide-line">
              {jobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className="flex flex-wrap items-center justify-between gap-2 px-2 py-3 hover:bg-surface-2">
                    <div>
                      <p className="font-medium">{j.name}</p>
                      <p className="text-sm text-muted">{formatRange(j.first_date, j.last_date)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Pill>{j.season ?? "No date yet"}</Pill>
                      {j.status && <StatusDot tone={STATUS_TONE[j.status]} label={STATUS_LABEL[j.status]} />}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No jobs linked to this league yet.</Empty>
          )}
        </Card>
        <Card title="Timeline">
          <div className="mb-4">
            <CallForm orgId={id} people={(people ?? []).map((p) => (p.contacts as { full_name: string } | null)?.full_name).filter((n): n is string => !!n)} />
          </div>
          {timeline?.length ? (
            <ol className="space-y-3 text-sm">
              {timeline.map((t) => {
                const who =
                  t.actor_kind === "system"
                    ? "Platform"
                    : t.actor_kind === "agent"
                      ? "SNAP agent"
                      : t.actor_kind === "contact"
                        ? ((t.contacts as { full_name: string } | null)?.full_name ?? "League contact")
                        : ((t.profiles as { full_name: string | null } | null)?.full_name ?? "Staff");
                return (
                  <li key={t.id} className="flex gap-3">
                    <span className="w-24 shrink-0 text-xs text-muted">{formatDate(t.occurred_at.slice(0, 10))}</span>
                    <span>
                      {t.summary}
                      <span className="text-xs text-muted"> · {who}, {CHANNEL_LABEL[t.channel] ?? t.channel}</span>
                      {t.outcome && <span className="block text-xs text-muted">Outcome: {t.outcome}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty>Nothing logged yet. Holds, signatures, calls and emails show here.</Empty>
          )}
        </Card>
        </div>
        <div className="space-y-6">
          <Card title="About">
            {(() => {
              const facts = (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  {org.short_name && (
                    <>
                      <dt className="text-muted">Short name</dt>
                      <dd>{org.short_name}</dd>
                    </>
                  )}
                  <dt className="text-muted">Type</dt>
                  <dd>{ORG_TYPE_LABEL[org.org_type]}</dd>
                  <dt className="text-muted">Sports</dt>
                  <dd>{org.sports.join(", ") || "None listed"}</dd>
                  <dt className="text-muted">Seasons</dt>
                  <dd>{org.seasons.join(", ") || "None listed"}</dd>
                  {org.size_note && (
                    <>
                      <dt className="text-muted">Size</dt>
                      <dd>{org.size_note}</dd>
                    </>
                  )}
                  {org.website && (
                    <>
                      <dt className="text-muted">Website</dt>
                      <dd className="truncate">
                        <a className="text-accent hover:underline" href={org.website} target="_blank" rel="noreferrer">
                          {org.website.replace(/^https?:\/\//, "")}
                        </a>
                      </dd>
                    </>
                  )}
                  {org.email && (
                    <>
                      <dt className="text-muted">Email</dt>
                      <dd className="truncate">{org.email}</dd>
                    </>
                  )}
                  {org.phone && (
                    <>
                      <dt className="text-muted">Phone</dt>
                      <dd>{org.phone}</dd>
                    </>
                  )}
                  {org.address && (
                    <>
                      <dt className="text-muted">Address</dt>
                      <dd>{org.address}</dd>
                    </>
                  )}
                  {org.history && (
                    <>
                      <dt className="text-muted">History</dt>
                      <dd className="whitespace-pre-wrap">{org.history}</dd>
                    </>
                  )}
                </dl>
              );
              return office ? <LeagueDetailsEditor org={org}>{facts}</LeagueDetailsEditor> : facts;
            })()}
          </Card>
          <Card title="Logo">
            {logo ? (
              <>
                {logoLink && logoShowsInline(logo.mime_type) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoLink} alt={`${org.name} logo`} className="max-h-40 max-w-full rounded-lg border border-line bg-white object-contain p-3" />
                )}
                <p className="mt-2 text-sm">
                  {logoLink ? (
                    <a href={logoLink} className="text-accent hover:underline">
                      {logo.file_name}
                    </a>
                  ) : (
                    logo.file_name
                  )}{" "}
                  <span className="text-muted">({LOGO_TYPES[logo.mime_type] ?? "file"})</span>
                </p>
                <p className="text-xs text-muted">
                  Uploaded {formatDate(logo.uploaded_at.slice(0, 10))} ·{" "}
                  {logo.confirmed_at ? `last confirmed by the league ${formatDate(logo.confirmed_at.slice(0, 10))}` : "not yet confirmed by the league"}
                </p>
              </>
            ) : (
              <Empty>No logo on file. The league is asked for it in the portal.</Empty>
            )}
            {office && (
              <div className="mt-3">
                <OfficeLogoUpload orgId={id} label={logo ? "Upload a new logo" : "Upload a logo"} hint />
              </div>
            )}
          </Card>
          <Card title="Money terms">
            <p className="mb-3 text-xs text-muted">
              Agreed with this league only. Kept out of the standard agreement and shown on each of its jobs.
            </p>
            {office ? <MoneyTermsForm orgId={id} terms={money} /> : <MoneyTermsList terms={money} />}
          </Card>
          <Card title="Season offers">
            {offers?.length ? (
              <ul className="space-y-2 text-sm">
                {offers.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2">
                    <Link href={`/season?season=${encodeURIComponent(o.season)}`} className="hover:text-accent">
                      {o.season}
                    </Link>
                    <span className="flex items-center gap-2">
                      {o.tier === "top" && <Pill tone="accent">Top tier</Pill>}
                      <Pill>{OFFER_STAGE_LABEL[o.stage]}</Pill>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Not on a season board yet.</Empty>
            )}
          </Card>
          <Card title="People">
            {people?.length ? (
              <ul className="space-y-3 text-sm">
                {people.map((p) => {
                  const c = p.contacts as { id: string; full_name: string; email: string | null; phone: string | null; preferred_channel: string | null } | null;
                  const shown = (
                    <>
                      <p className="font-medium">
                        {c ? <Link href={`/contacts/${c.id}`} className="hover:text-accent hover:underline">{c.full_name}</Link> : null} {p.is_primary && <Pill tone="accent">Primary</Pill>}
                      </p>
                      <p className="text-muted [overflow-wrap:anywhere]">{[p.role, c?.email, c?.phone].filter(Boolean).join(" · ")}</p>
                    </>
                  );
                  return (
                    <li key={p.id}>
                      {office && c ? (
                        <PersonEditor
                          orgId={id}
                          person={{ linkId: p.id, role: p.role, isPrimary: p.is_primary, fullName: c.full_name, email: c.email, phone: c.phone, preferredChannel: c.preferred_channel }}
                        >
                          {shown}
                        </PersonEditor>
                      ) : (
                        shown
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>No contacts linked yet.</Empty>
            )}
            {office && <AddPerson orgId={id} />}
          </Card>
        </div>
      </div>
    </>
  );
}

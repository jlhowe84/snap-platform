import type { Metadata } from "next";
import Link from "next/link";
import { hasAnyRole, requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, Empty, PageHeader, Pill } from "@/components/ui";
import { logoThumbUrls } from "@/lib/logos/files";
import { logoShowsInline } from "@/lib/logos/types";
import { OfficeLogoUpload } from "./logo-upload";
import { LeagueSearch } from "./league-search";
import { plain } from "@/lib/leagues/search";

export const metadata: Metadata = { title: "Leagues" };

const FILTERS = ["Spring", "Summer", "Fall", "Winter"] as const;

export default async function LeaguesPage({ searchParams }: PageProps<"/leagues">) {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const params = await searchParams;
  const season = FILTERS.find((f) => f === params.season) ?? null;
  const showAll = params.all === "1";
  const supabase = await createClient();

  let query = supabase
    .from("organizations")
    .select("id, name, short_name, org_type, relationship, active, sports, seasons, website, jobs(count)")
    .order("name");
  if (season) query = query.contains("seasons", [season]);
  if (!showAll) query = query.eq("active", true);
  const { data: orgs, error } = await query;

  // Logos on file, with a short-lived picture link for each one that can be shown.
  const { data: logos } = await supabase.from("organization_logos").select("org_id, storage_path, file_name, mime_type");
  const logoOf = new Map((logos ?? []).map((l) => [l.org_id, l]));
  const thumbs = await logoThumbUrls((logos ?? []).filter((l) => logoShowsInline(l.mime_type)).map((l) => l.storage_path));

  const qs = (next: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { season, all: showAll ? "1" : null, ...next };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/leagues?${s}` : "/leagues";
  };

  return (
    <>
      <PageHeader eyebrow="Jobs" title={season ? `${season} leagues` : "Leagues"}>
        {office && <ButtonLink href="/leagues/new">New league</ButtonLink>}
      </PageHeader>
      <nav className="mb-4 flex flex-wrap gap-2">
        <Tab href={qs({ season: null })} active={!season} label="Any season" />
        {FILTERS.map((f) => (
          <Tab key={f} href={qs({ season: f })} active={season === f} label={f} />
        ))}
        <span className="mx-2 w-px bg-line" />
        <Tab href={qs({ all: showAll ? null : "1" })} active={showAll} label="Include inactive" />
      </nav>
      <Card>
        {error ? (
          <Empty>Could not load leagues: {error.message}</Empty>
        ) : !orgs?.length ? (
          <Empty>No leagues yet. They arrive with the Notion accounts import.</Empty>
        ) : (
          <LeagueSearch
            rows={orgs.map((o) => {
              const logo = logoOf.get(o.id);
              const jobCount = (o.jobs as unknown as { count: number }[] | null)?.[0]?.count ?? 0;
              const node = (
                <>
                  <Link
                    href={`/leagues/${o.id}`}
                    className="grid min-w-0 flex-1 gap-1 px-2 py-3 md:grid-cols-[2fr_1.5fr_1fr_auto] md:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{o.name}</p>
                      <p className="text-sm text-muted">{o.relationship ?? o.org_type}</p>
                    </div>
                    <p className="text-sm text-muted">{o.sports.join(", ") || "No sports listed"}</p>
                    <div className="flex flex-wrap gap-1">
                      {o.seasons.map((s) => (
                        <Pill key={s} tone={s === season ? "accent" : "muted"}>
                          {s}
                        </Pill>
                      ))}
                    </div>
                    <p className="text-sm text-muted">
                      {jobCount} job{jobCount === 1 ? "" : "s"}
                      {!o.active && " · inactive"}
                    </p>
                  </Link>
                  <div className="flex w-40 shrink-0 items-center justify-end gap-2 pr-2">
                    {logo &&
                      (thumbs.get(logo.storage_path) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbs.get(logo.storage_path)} alt={`${o.name} logo`} className="h-9 w-9 rounded border border-line bg-white object-contain p-0.5" />
                      ) : (
                        <span className="text-xs text-muted" title={logo.file_name}>
                          On file
                        </span>
                      ))}
                    {office ? (
                      <OfficeLogoUpload orgId={o.id} label={logo ? "Replace" : "Add logo"} compact />
                    ) : (
                      !logo && <span className="text-xs text-muted">No logo</span>
                    )}
                  </div>
                </>
              );
              return { id: o.id, words: plain([o.name, o.short_name, o.sports.join(" "), o.seasons.join(" "), o.relationship ?? o.org_type].filter(Boolean).join(" ")), node };
            })}
          />
        )}
      </Card>
    </>
  );
}

function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={
        "rounded-full border px-3 py-1 text-sm " +
        (active ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:text-text")
      }
    >
      {label}
    </Link>
  );
}

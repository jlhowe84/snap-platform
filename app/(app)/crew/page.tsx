import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff, hasAnyRole, ADMIN_ROLES, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card, Empty, PageHeader, Pill } from "@/components/ui";
import { POSITION_LABEL } from "@/lib/staffing/plan";
import { crewPhotoUrls } from "@/lib/staffing/photos";

export const metadata: Metadata = { title: "Crew" };

export default async function CrewPage({ searchParams }: PageProps<"/crew">) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const params = await searchParams;
  const showArchived = params.archived === "1";
  // "1" to "5", or "none" for crew with no Level; anything else shows everyone.
  const level = typeof params.level === "string" && /^([1-5]|none)$/.test(params.level) ? params.level : null;
  const href = (next: string | null, archived = showArchived) => {
    const p = new URLSearchParams();
    if (archived) p.set("archived", "1");
    if (next) p.set("level", next);
    const q = p.toString();
    return q ? `/crew?${q}` : "/crew";
  };
  const supabase = await createClient();
  const { data: all, error } = await supabase
    .from("crew_members")
    .select("id, full_name, email, phone, city, state, positions, level, active, photo_path")
    .order("active", { ascending: false })
    .order("full_name");
  const archivedCount = (all ?? []).filter((c) => !c.active).length;
  const shown = (all ?? []).filter((c) => c.active !== showArchived);
  const inLevel = (key: string) => shown.filter((c) => (key === "none" ? c.level == null : c.level === Number(key)));
  const crew = level ? inLevel(level) : shown;
  // Only Levels someone is on get a tab.
  const tabs = ["1", "2", "3", "4", "5", "none"].map((key) => ({ key, count: inLevel(key).length })).filter((t) => t.count > 0 || t.key === level);
  const photos = await crewPhotoUrls(crew.map((c) => c.photo_path));

  return (
    <>
      <PageHeader eyebrow="People" title={showArchived ? "Archived crew" : "Crew"}>
        {hasAnyRole(viewer, ADMIN_ROLES) && <ButtonLink href="/crew/pay" variant="ghost">Crew pay</ButtonLink>}
        <ButtonLink href="/crew/sign-in" variant="ghost">Crew sign-in</ButtonLink>
        <ButtonLink href="/crew/new">Add crew member</ButtonLink>
      </PageHeader>
      {(all ?? []).length > 0 && (
        <nav aria-label="Filter crew" className="mb-4 flex flex-wrap gap-2">
          <Tab href={href(null)} active={!level} label={`All (${shown.length})`} />
          {tabs.map((t) => (
            <Tab key={t.key} href={href(t.key)} active={level === t.key} label={`${t.key === "none" ? "No Level" : `Level ${t.key}`} (${t.count})`} />
          ))}
          {(archivedCount > 0 || showArchived) && (
            <>
              <span className="mx-2 w-px bg-line" />
              <Tab href={href(null, !showArchived)} active={showArchived} label={`Archived (${archivedCount})`} />
            </>
          )}
        </nav>
      )}
      <Card>
        {error ? (
          <Empty>Could not load crew: {error.message}</Empty>
        ) : !crew.length ? (
          <Empty>{level ? "Nobody here is on that Level." : showArchived ? "Nobody is archived." : "No crew yet. Add the first with Add crew member."}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {crew.map((c) => (
              <li key={c.id} className="grid gap-1 px-2 py-3 md:grid-cols-[1.5fr_2fr_1fr] md:items-center">
                <div className="flex items-center gap-3">
                  {c.photo_path && photos.get(c.photo_path) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photos.get(c.photo_path)} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-muted">
                      {c.full_name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div>
                  <p className="font-medium">
                    <Link href={`/crew/${c.id}`} className="hover:text-accent">{c.full_name}</Link> {!c.active && <Pill>Archived</Pill>}
                  </p>
                  <p className="text-sm text-muted">{[c.city, c.state].filter(Boolean).join(", ")}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {c.positions.map((p) => (
                    <Pill key={p}>{POSITION_LABEL[p] ?? p}</Pill>
                  ))}
                  {c.level != null && <Pill tone="accent">Level {c.level}</Pill>}
                </div>
                <p className="text-sm text-muted">{[c.email, c.phone].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        "rounded-full border px-3 py-1 text-sm " +
        (active ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:text-text")
      }
    >
      {label}
    </Link>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { briefStyle } from "@/lib/brief/styles";
import { BriefPost, type BriefRow } from "../brief-card";

export const metadata: Metadata = { title: "Past briefs" };

/** How many days the list reaches back. */
const DAYS_LISTED = 90;

/**
 * Every morning brief that was written, newest first. Picking a day shows
 * each take written for it, so styles can be compared side by side. Owner
 * and admin only; RLS returns nothing to anyone else.
 */
export default async function PastBriefsPage({ searchParams }: PageProps<"/owner/briefs">) {
  const viewer = await requireStaff(ADMIN_ROLES);
  const sp = await searchParams;
  const supabase = await createClient();
  const picked = typeof sp.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : null;

  const { data: rows } = await supabase
    .from("owner_briefs")
    .select("id, brief_date, version, style, headline, created_at")
    .order("brief_date", { ascending: false })
    .order("version", { ascending: false })
    .limit(DAYS_LISTED * 6);

  // One line per day: its latest take, and how many takes it has.
  const days = new Map<string, { headline: string; style: string; takes: number }>();
  for (const r of rows ?? []) {
    const d = days.get(r.brief_date);
    if (d) d.takes++;
    else days.set(r.brief_date, { headline: r.headline, style: r.style, takes: 1 });
  }
  const shown = picked ?? [...days.keys()][0] ?? null;

  const { data: takes } = shown
    ? await supabase
        .from("owner_briefs")
        .select("id, brief_date, version, style, headline, body, facts, cost_usd, created_at")
        .eq("brief_date", shown)
        .order("version", { ascending: false })
    : { data: [] };

  return (
    <>
      <PageHeader title="Past briefs" back={{ href: "/owner", label: "Owner home" }} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {takes?.length ? (
            (takes as BriefRow[]).map((b) => (
              <section key={b.id} className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                <BriefPost brief={b} timeZone={viewer.timeZone} versions={takes.length} />
              </section>
            ))
          ) : (
            <Card>
              <Empty>{picked ? `No brief was written for ${formatDate(picked, { weekday: true })}.` : "No brief has been written yet. The first one arrives tomorrow morning."}</Empty>
            </Card>
          )}
        </div>
        <Card title="By day">
          {days.size ? (
            <ul className="divide-y divide-line text-sm">
              {[...days.entries()].slice(0, DAYS_LISTED).map(([day, d]) => (
                <li key={day}>
                  <Link href={`/owner/briefs?day=${day}`} className={day === shown ? "block py-2.5 text-accent" : "block py-2.5 hover:text-accent"} aria-current={day === shown ? "page" : undefined}>
                    <span className="block font-medium">{d.headline}</span>
                    <span className="block text-xs text-muted">
                      {formatDate(day, { weekday: true })} · {briefStyle(d.style).name}{d.takes > 1 ? ` · ${d.takes} takes` : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing here yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}

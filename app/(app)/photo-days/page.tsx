import type { Metadata } from "next";
import Link from "next/link";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, PageHeader } from "@/components/ui";
import { todayIn } from "@/lib/dates";
import {
  crewLine,
  dateWindow,
  groupByWeek,
  hasCrew,
  listHref,
  matchesSearch,
  monthLabel,
  monthsWithDays,
  needsStaff,
  parseFilters,
  type ShiftRow,
  type View,
} from "@/lib/photo-days/list";
import { Filters } from "./filters";
import { WeekList, type ListDay } from "./day-list";

export const metadata: Metadata = { title: "Photo days" };

const LIMIT = 400;
const VIEW_LABEL: Record<View, string> = { upcoming: "Upcoming", past: "Past", all: "All" };

// Every photo day in one list: when, where, and who is working it. It shows
// crew names, so it is for the same people who can open Staffing.
export default async function PhotoDaysPage({ searchParams }: PageProps<"/photo-days">) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const filters = parseFilters(await searchParams);
  const today = todayIn(viewer.timeZone);
  const window = dateWindow(filters, today);
  const upcoming = !filters.month && filters.view === "upcoming";
  const supabase = await createClient();

  let query = supabase
    .from("photo_days")
    .select(
      "id, date, start_time, end_time, label, location_name, address, city, state, zip, stations, indoor, status, jobs!inner(id, name, status, expected_subjects), shifts(position, status, station, crew_members!shifts_crew_member_id_fkey(id, full_name))",
    )
    .neq("jobs.status", "cancelled")
    // Coming days run forward from today; anything looking back runs newest first.
    .order("date", { ascending: upcoming })
    .order("start_time", { ascending: true, nullsFirst: false })
    .limit(LIMIT);
  if (window.from) query = query.gte("date", window.from);
  if (window.to) query = query.lte("date", window.to);
  // A cancelled day is history; a released or archived job has no coming days to staff.
  if (upcoming) query = query.neq("status", "cancelled").not("jobs.status", "in", "(released,archived)");

  const [{ data: rows, error }, { data: dateRows }, { data: crew }] = await Promise.all([
    query,
    supabase.from("photo_days").select("date").order("date", { ascending: false }).limit(5000),
    supabase.from("crew_members").select("id, full_name, active").order("full_name"),
  ]);

  const loaded: ListDay[] = (rows ?? []).map((r) => ({
    id: r.id,
    date: r.date,
    start_time: r.start_time,
    end_time: r.end_time,
    label: r.label,
    location_name: r.location_name,
    address: r.address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    stations: r.stations,
    indoor: r.indoor,
    status: r.status,
    job: { id: r.jobs.id, name: r.jobs.name, expected_subjects: r.jobs.expected_subjects },
    shifts: (r.shifts ?? []) as ShiftRow[],
  }));

  const days = loaded.filter(
    (d) =>
      (!filters.crew || hasCrew(d.shifts, filters.crew)) &&
      (!filters.needsStaff || (d.date >= today && d.status !== "cancelled" && needsStaff(crewLine(d.shifts)))) &&
      matchesSearch({ jobName: d.job.name, label: d.label, location_name: d.location_name, address: d.address, city: d.city, shifts: d.shifts }, filters.q),
  );
  const weeks = groupByWeek(days);
  const short = loaded.filter((d) => d.date >= today && d.status !== "cancelled" && needsStaff(crewLine(d.shifts))).length;

  // Only people who are active, plus whoever is already picked, go in the list.
  const people = (crew ?? []).filter((c) => c.active || c.id === filters.crew).map((c) => ({ id: c.id, name: c.full_name }));
  const picked = people.find((p) => p.id === filters.crew)?.name ?? null;
  const months = monthsWithDays((dateRows ?? []).map((r) => r.date)).map((m) => ({ value: m, label: monthLabel(m) }));
  const filtered = !!(filters.crew || filters.q || filters.needsStaff);

  return (
    <>
      <PageHeader eyebrow="Jobs" title="Photo days" />

      <nav className="mb-3 flex flex-wrap items-center gap-2" aria-label="Which photo days">
        {(Object.keys(VIEW_LABEL) as View[]).map((v) => {
          const active = !filters.month && filters.view === v;
          return (
            <Link
              key={v}
              href={listHref({ ...filters, month: null, view: v })}
              aria-current={active ? "page" : undefined}
              className={
                "inline-flex min-h-9 items-center rounded-full border px-4 py-1 text-sm " +
                (active ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:text-text")
              }
            >
              {VIEW_LABEL[v]}
            </Link>
          );
        })}
        {filters.month && <span className="rounded-full border border-accent bg-accent px-4 py-1.5 text-sm text-accent-ink">{monthLabel(filters.month)}</span>}
      </nav>

      <div className="mb-4">
        {/* Keyed by the address so the boxes always show the filters in force. */}
        <Filters key={listHref(filters)} view={filters.view} month={filters.month} crew={filters.crew} q={filters.q} needsStaff={filters.needsStaff} months={months} people={people} />
      </div>

      <p className="mb-4 text-sm text-muted">
        {days.length} photo day{days.length === 1 ? "" : "s"}
        {picked ? ` with ${picked}` : ""}
        {filters.q ? ` matching "${filters.q}"` : ""}
        {!filters.needsStaff && short > 0 && (
          <>
            {" · "}
            <Link href={listHref({ ...filters, needsStaff: true })} className="text-warn underline-offset-2 hover:underline">
              {short} still need staff
            </Link>
          </>
        )}
        {filtered && (
          <>
            {" · "}
            <Link href={listHref({ view: filters.view, month: filters.month })} className="underline-offset-2 hover:text-accent hover:underline">
              Clear filters
            </Link>
          </>
        )}
      </p>

      {error ? (
        <Empty>Could not load photo days: {error.message}</Empty>
      ) : !weeks.length ? (
        <Empty>{filtered ? "No photo days match these filters." : upcoming ? "No photo days coming up." : "No photo days here."}</Empty>
      ) : (
        <div className="space-y-6">
          {weeks.map((w) => (
            <WeekList key={w.week} week={w.week} days={w.days} today={today} highlight={filters.crew} />
          ))}
        </div>
      )}
      {loaded.length === LIMIT && <p className="mt-4 text-sm text-muted">Showing the first {LIMIT} photo days. Pick a month to see the rest.</p>}
    </>
  );
}

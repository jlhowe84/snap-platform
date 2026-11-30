import Link from "next/link";
import { Pill } from "@/components/ui";
import { formatDate, formatTime } from "@/lib/dates";
import { crewLine, mapsHref, staffState, type ShiftRow } from "@/lib/photo-days/list";

export type ListDay = {
  id: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  label: string | null;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  stations: number;
  indoor: boolean | null;
  status: string;
  job: { id: string; name: string; expected_subjects: number | null };
  shifts: ShiftRow[];
};

function weekday(iso: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(new Date(`${iso}T00:00:00Z`));
}

/** One week of photo days: a row each on a wide screen, a stacked card each on a phone. */
export function WeekList({ week, days, today, highlight }: { week: string; days: ListDay[]; today: string; highlight: string | null }) {
  return (
    <section aria-label={`Week of ${formatDate(week)}`}>
      <h2 className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <span className="font-display text-lg font-semibold uppercase tracking-wider text-muted">Week of {formatDate(week)}</span>
        <span className="text-sm text-muted">
          {days.length} photo day{days.length === 1 ? "" : "s"}
        </span>
      </h2>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {days.map((d) => (
          <DayRow key={d.id} day={d} today={today} highlight={highlight} />
        ))}
      </ul>
    </section>
  );
}

function DayRow({ day: d, today, highlight }: { day: ListDay; today: string; highlight: string | null }) {
  const past = d.date < today;
  const line = crewLine(d.shifts);
  const state = staffState(line, past);
  const times = [formatTime(d.start_time), formatTime(d.end_time)].filter(Boolean).join(" to ");
  const place = [d.address, d.city, d.state].filter(Boolean).join(", ");
  const map = mapsHref([d.location_name, d.address, d.city, d.state, d.zip]);
  const facts = [
    `${d.stations} station${d.stations === 1 ? "" : "s"}`,
    d.job.expected_subjects ? `${d.job.expected_subjects.toLocaleString("en-US")} players expected` : null,
    d.indoor == null ? null : d.indoor ? "Indoor" : "Outdoor",
  ].filter(Boolean);

  return (
    <li className="grid grid-cols-1 gap-3 p-4 md:grid-cols-[9.5rem_minmax(0,1fr)_minmax(0,1.2fr)] md:gap-5">
      <div className="min-w-0">
        <p className="font-medium">
          {formatDate(d.date)}
          {d.date === today && (
            <>
              {" "}
              <Pill tone="accent">Today</Pill>
            </>
          )}
        </p>
        <p className="text-sm text-muted">{weekday(d.date)}</p>
        <p className="text-sm">{times || <span className="text-muted">Times to confirm</span>}</p>
      </div>

      <div className="min-w-0">
        <p className="[overflow-wrap:anywhere]">
          <Link href={`/jobs/${d.job.id}`} className="font-medium underline-offset-2 hover:text-accent hover:underline">
            {d.job.name}
          </Link>
          {d.label && <span className="text-muted"> · {d.label}</span>}
          {d.status === "postponed" && (
            <>
              {" "}
              <Pill tone="warn">Postponed</Pill>
            </>
          )}
          {d.status === "cancelled" && (
            <>
              {" "}
              <Pill tone="risk">Cancelled</Pill>
            </>
          )}
        </p>
        <p className="text-sm [overflow-wrap:anywhere]">{d.location_name ?? (place ? null : <span className="text-muted">Location to confirm</span>)}</p>
        {place && (
          <p className="text-sm text-muted [overflow-wrap:anywhere]">
            {map ? (
              <a href={map} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-accent hover:underline">
                {place}
              </a>
            ) : (
              place
            )}
          </p>
        )}
        <p className="mt-1 text-xs text-muted">{facts.join(" · ")}</p>
      </div>

      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <Pill tone={state.tone}>{state.label}</Pill>
          {!past && line.open > 0 && line.unpublished > 0 && <Pill tone="info">{line.unpublished} not published</Pill>}
          <Link href={`/staffing/${d.id}`} className="ml-auto inline-flex min-h-8 items-center text-sm text-muted underline-offset-2 hover:text-accent hover:underline">
            {past ? "Open staffing" : line.total ? "Edit staffing" : "Add shifts"}
          </Link>
        </div>
        {line.groups.length > 0 && (
          <dl className="space-y-0.5 text-sm">
            {line.groups.map((g) => (
              <div key={g.position} className="[overflow-wrap:anywhere]">
                <dt className="inline text-muted">{g.label}: </dt>
                <dd className="inline">
                  {g.people.map((p, i) => (
                    <span key={`${p.id}-${i}`}>
                      {i > 0 && ", "}
                      <span className={p.id === highlight ? "font-semibold text-accent" : undefined}>{p.name}</span>
                      {!p.published && !past && <span className="text-muted"> (not published)</span>}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  );
}

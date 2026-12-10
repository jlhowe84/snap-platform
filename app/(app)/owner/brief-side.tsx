import Link from "next/link";
import { formatDate } from "@/lib/dates";
import { monthGrid, type ArchiveYear, type Change, type DueRow, type Glance, type WaitRow, type WeekRow } from "@/lib/brief/side";

const HEAD = "text-xs font-semibold uppercase tracking-[0.18em] text-muted";
const dayHref = (day: string, today: string) => (day === today ? "/owner" : `/owner?brief=${day}`);
const TONE = { worse: "bg-warn", better: "bg-ok", same: "bg-line" } as const;
const TONE_WORD = { worse: "Up", better: "Better", same: "No change" } as const;

function DayList({ days, shown, today }: { days: { day: string; headline: string; takes: number }[]; shown: string | null; today: string }) {
  return (
    <ul className="mt-1 space-y-0.5 border-l border-line pl-3">
      {days.map((d) => (
        <li key={d.day}>
          <Link
            href={dayHref(d.day, today)}
            aria-current={d.day === shown ? "page" : undefined}
            className={`block rounded py-1 text-sm leading-snug hover:text-accent ${d.day === shown ? "text-accent" : ""}`}
          >
            <span className="tabular-nums text-muted">{formatDate(d.day, { weekday: true }).replace(/, \d{4}$/, "")}</span>{" "}
            <span className="font-medium">{d.headline}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One month as a small calendar: a day with a brief is a link to it. */
function MonthCalendar({ monthKey, name, year, days, shown, today }: { monthKey: string; name: string; year: string; days: Map<string, string>; shown: string | null; today: string }) {
  return (
    <table className="mt-2 w-full max-w-[17.5rem] table-fixed border-collapse text-center text-sm" aria-label={`${name} ${year}`}>
      <thead>
        <tr className="text-xs text-muted">
          {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => (
            <th key={d} scope="col" className="pb-1 font-normal"><abbr title={d} className="no-underline">{d[0]}</abbr></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {monthGrid(monthKey).map((week, i) => (
          <tr key={i}>
            {week.map((day, k) => {
              if (!day) return <td key={k} />;
              const n = Number(day.slice(8));
              const headline = days.get(day);
              const ring = day === today ? " ring-1 ring-line" : "";
              return (
                <td key={k} className="p-0.5">
                  {headline ? (
                    <Link
                      href={dayHref(day, today)}
                      title={headline}
                      aria-label={`${formatDate(day, { weekday: true })}: ${headline}`}
                      aria-current={day === shown ? "page" : undefined}
                      className={`mx-auto flex size-8 items-center justify-center rounded-full font-semibold tabular-nums ${day === shown ? "bg-accent text-accent-ink" : `bg-accent/10 text-accent hover:bg-accent/20${ring}`}`}
                    >
                      {n}
                    </Link>
                  ) : (
                    <span className={`mx-auto flex size-8 items-center justify-center rounded-full tabular-nums text-muted/70${ring}`}>{n}</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Panel({ id, title, more, children }: { id: string; title: string; more?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={id} className={HEAD}>{title}</h3>
        {more && <Link href={more.href} className="text-xs text-muted hover:text-accent">{more.label}</Link>}
      </div>
      {children}
    </section>
  );
}

const ROWS = "mt-3 divide-y divide-line border-y border-line text-sm";
const ROW = "group flex items-baseline justify-between gap-3 py-2";

/**
 * Beside the brief: the day's figures, what moved since the brief before,
 * the week's photo days, who has waited longest, what comes due, and every
 * past brief by year, month and day. All of it is the shown brief's own
 * saved facts. It sits to the right on a wide screen and below the brief on
 * a narrow one.
 */
export function BriefSide({
  glance,
  changes,
  comparedWith,
  week,
  waiting,
  due,
  archive,
  shown,
  today,
}: {
  glance: Glance[];
  changes: Change[];
  /** The date of the brief the changes are measured from, when there is one. */
  comparedWith: string | null;
  week: WeekRow[];
  waiting: WaitRow[];
  due: DueRow[];
  archive: ArchiveYear[];
  shown: string | null;
  today: string;
}) {
  // The month on show as a calendar: the one the brief being read belongs to, else this month.
  const openKey = (shown ?? today).slice(0, 7);
  const openYear = openKey.slice(0, 4);
  const openMonth = archive.find((y) => y.year === openYear)?.months.find((m) => m.key === openKey);
  const openName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" }).format(new Date(`${openKey}-01T00:00:00Z`));
  const total = archive.reduce((n, y) => n + y.count, 0);

  return (
    <aside aria-label="Beside the brief" className="content-start space-y-8 border-t border-line pt-6 2xl:border-l 2xl:border-t-0 2xl:pl-8 2xl:pt-0">
      {glance.length > 0 && (
        <Panel id="brief-glance" title="At a glance">
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-2 min-[1800px]:grid-cols-4">
            {glance.map((g) => (
              <li key={g.label}>
                <Link href={g.href} className="block h-full rounded-xl border border-line px-3 py-2 hover:border-accent">
                  <span className="block text-xs text-muted">{g.label}</span>
                  <span className="block font-display text-xl font-semibold tabular-nums leading-tight">{g.value}</span>
                  {g.note && <span className="block text-xs text-muted">{g.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-8 sm:grid-cols-2 2xl:grid-cols-1 min-[1800px]:grid-cols-2">
        <div className="min-w-0 space-y-8">
          <Panel id="brief-week" title="Photo days this week" more={{ href: "/photo-days", label: "All photo days" }}>
            {week.length ? (
              <ul className={ROWS}>
                {week.map((d, i) => (
                  <li key={i}>
                    <Link href={d.href} className="group flex gap-2.5 py-2">
                      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${TONE[d.tone]}`} />
                      <span className="min-w-0">
                        <span className="block font-medium group-hover:text-accent">{d.job}</span>
                        <span className="block text-xs text-muted">
                          {d.when}
                          {d.crew ? ` · ${d.crew}` : ""}
                        </span>
                        {d.missing.length > 0 && <span className="block text-xs text-warn">Missing {d.missing.join(", ")}</span>}
                        {d.note && <span className="block text-xs text-muted">Still planned in Notion</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">No photo days in the next 7 days.</p>
            )}
          </Panel>

          <Panel id="brief-due" title="Coming due" more={{ href: "/tasks", label: "All tasks" }}>
            {due.length ? (
              <ul className={ROWS}>
                {due.map((d, i) => (
                  <li key={i}>
                    <Link href={d.href} className={ROW}>
                      <span className="min-w-0">
                        <span className="block group-hover:text-accent">{d.what}</span>
                        <span className="block text-xs text-muted">{d.kind}{d.job ? ` · ${d.job}` : ""}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted">{d.due}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Nothing comes due in the next few days.</p>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-8">
          <Panel id="brief-changes" title="Since the last brief">
            {comparedWith ? (
              changes.length ? (
                <>
                  <ul className="mt-3 space-y-2 text-sm">
                    {changes.map((c, i) => (
                      <li key={i} className="flex gap-2.5">
                        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${TONE[c.tone]}`} />
                        <span>
                          <span className="sr-only">{TONE_WORD[c.tone]}: </span>
                          <Link href={c.href} className="hover:text-accent">{c.text}</Link>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-muted">Compared with the brief of {formatDate(comparedWith, { weekday: true })}.</p>
                </>
              ) : (
                <p className="mt-3 text-sm text-muted">Nothing the brief counts has moved since {formatDate(comparedWith, { weekday: true })}.</p>
              )
            ) : (
              <p className="mt-3 text-sm text-muted">Once there are two briefs, what changed between them shows here.</p>
            )}
          </Panel>

          <Panel id="brief-waiting" title="Waiting longest" more={{ href: "/support", label: "Support desk" }}>
            {waiting.length ? (
              <ul className={ROWS}>
                {waiting.map((w, i) => (
                  <li key={i}>
                    <Link href={w.href} className={ROW}>
                      <span className="min-w-0">
                        <span className="block truncate group-hover:text-accent">{w.what}</span>
                        <span className="block truncate text-xs text-muted">{w.desk} · {w.who}</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium tabular-nums">{w.wait}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Nobody is waiting on an answer.</p>
            )}
          </Panel>

          <Panel id="brief-archive" title="Past briefs" more={total > 0 ? { href: "/owner/briefs", label: "Compare takes" } : undefined}>
            <p className="mt-3 text-sm font-semibold">{openName} {openYear}</p>
            <MonthCalendar monthKey={openKey} name={openName} year={openYear} days={new Map((openMonth?.days ?? []).map((d) => [d.day, d.headline]))} shown={shown} today={today} />
            {!openMonth && <p className="mt-2 text-xs text-muted">No brief this month yet.</p>}

            <div className="mt-4 space-y-1 text-sm">
              {archive.map((y) => {
                const months = y.months.filter((m) => m.key !== openKey);
                if (!months.length) return null;
                const list = months.map((m) => (
                  <details key={m.key}>
                    <summary className="cursor-pointer rounded py-1 hover:text-accent">
                      {m.name} <span className="text-xs text-muted">· {m.days.length}</span>
                    </summary>
                    <DayList days={m.days} shown={shown} today={today} />
                  </details>
                ));
                // The year on show lists its months straight away; other years fold up.
                return y.year === openYear ? (
                  <div key={y.year}>{list}</div>
                ) : (
                  <details key={y.year}>
                    <summary className="cursor-pointer rounded py-1 font-semibold hover:text-accent">
                      {y.year} <span className="text-xs font-normal text-muted">· {y.count}</span>
                    </summary>
                    <div className="pl-3">{list}</div>
                  </details>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>
    </aside>
  );
}

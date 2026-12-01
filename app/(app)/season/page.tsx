import Link from "next/link";
import { requireStaff, hasAnyRole, OFFICE_ROLES, ADMIN_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { formatDate, todayIn } from "@/lib/dates";
import { equivalentDate, isSeasonLabel, outreachSeason, seasonRange, shiftSeason } from "@/lib/season";
import { extendHold, setOfferStage } from "./actions";
import { BuildBoardButton, DraftOffersButton, HoldForm, ReleaseForm } from "./forms";
import { SubmitButton } from "@/components/submit-button";
import { LEAD_SOURCE_LABEL, LEAD_STATUS_LABEL, isOpenLead, leadGaps } from "@/lib/leads/shape";
import { setLeadStatus } from "./lead-actions";
import { LeadForm } from "./lead-form";
import { nextInLine } from "@/lib/season-next";

type Basis = { subjects?: number | null; teams?: number | null; last_date?: string | null; from_season?: string };

const COLUMNS = [
  { key: "not_offered", title: "To offer" },
  { key: "offered", title: "Offered" },
  { key: "held", title: "Held" },
  { key: "confirmed", title: "Confirmed" },
  { key: "closed", title: "Declined or no reply" },
] as const;

export default async function SeasonBoardPage({ searchParams }: PageProps<"/season">) {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const admin = hasAnyRole(viewer, ADMIN_ROLES);
  const today = todayIn(viewer.timeZone);
  const sp = await searchParams;
  const season = isSeasonLabel(sp.season) ? sp.season : outreachSeason(today);
  const range = seasonRange(season);
  const supabase = await createClient();

  const [{ data: offers }, { data: holds }, { data: capacity }, { data: setting }, { data: minSetting }, { data: leadRows }, { data: releasedRows }] = await Promise.all([
    supabase
      .from("season_offers")
      .select("id, org_id, stage, tier, priority_rank, priority_basis, offered_at, responded_at, organizations(name)")
      .eq("season", season)
      .order("priority_rank", { ascending: true, nullsFirst: false }),
    supabase
      .from("date_holds")
      .select("id, offer_id, job_id, status, expires_on, photo_days(date, stations)")
      .in("status", ["held", "confirmed"]),
    supabase
      .from("date_capacity")
      .select("date, stations_used, stations_held, jobs")
      .gte("date", range.start)
      .lte("date", range.end)
      .order("date"),
    supabase.from("settings").select("value").eq("key", "capacity.stations_per_date").maybeSingle(),
    supabase.from("settings").select("value").eq("key", "photo_day.min_players").maybeSingle(),
    // New leagues are not tied to a season until they are offered a date.
    supabase
      .from("leads")
      .select("id, org_id, org_name, contact_name, contact_email, contact_phone, teams, participants, sports, preferred_dates, heard_from, source, status, notes, created_at")
      .in("status", ["new", "qualified", "offered"])
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("date_holds")
      .select("released_at, photo_days!inner(date, stations), jobs(org_id)")
      .eq("status", "released")
      .gte("photo_days.date", range.start)
      .lte("photo_days.date", range.end)
      .limit(200),
  ]);
  const leads = (leadRows ?? []).filter((l) => isOpenLead(l.status));
  const minPlayers = typeof minSetting?.value === "number" ? minSetting.value : 50;

  const perDate = typeof setting?.value === "number" ? setting.value : 10;
  const holdByOffer = new Map((holds ?? []).filter((h) => h.offer_id).map((h) => [h.offer_id!, h]));
  const column = (stage: string) => (stage === "declined" || stage === "no_reply" ? "closed" : stage);
  const list = offers ?? [];

  // Dates that came free when a hold was released, and who is next for each,
  // worked out from the ranking: leagues on this board with no date yet.
  const usedByDate = new Map((capacity ?? []).map((d) => [d.date, d.stations_used ?? 0]));
  const openDates = nextInLine(
    (releasedRows ?? []).map((h) => {
      const day = h.photo_days as unknown as { date: string; stations: number };
      return { date: day.date, stations: day.stations, releasedAt: h.released_at ?? "", orgId: (h.jobs as { org_id: string | null } | null)?.org_id ?? null };
    }),
    list
      .filter((o) => o.stage === "not_offered" || o.stage === "offered")
      .map((o) => {
        const last = ((o.priority_basis ?? {}) as Basis).last_date;
        return {
          offerId: o.id,
          orgId: o.org_id,
          name: (o.organizations as { name: string } | null)?.name ?? "League",
          rank: o.priority_rank,
          wantedDate: last ? equivalentDate(last) : null,
        };
      }),
    { today, hasRoom: (date) => (usedByDate.get(date) ?? 0) < perDate },
  );

  return (
    <>
      <PageHeader eyebrow="Jobs · Season board" title={season}>
        <Link href={`/season?season=${encodeURIComponent(shiftSeason(season, -1))}`} className="text-sm text-muted hover:text-text">
          ← {shiftSeason(season, -1)}
        </Link>
        <Link href={`/season?season=${encodeURIComponent(shiftSeason(season, 1))}`} className="text-sm text-muted hover:text-text">
          {shiftSeason(season, 1)} →
        </Link>
      </PageHeader>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-sm text-muted">
          Returning leagues from {shiftSeason(season, -4)}, biggest first, so they get first pick of dates. The top
          share of the list holds a date for longer. Holds release on their own when they lapse.
        </p>
        {office && (
          <div className="flex flex-wrap items-start gap-3">
            {list.some((o) => o.stage === "not_offered") && (
              <DraftOffersButton season={season} label="Draft offers for everyone to offer" />
            )}
            <BuildBoardButton season={season} />
          </div>
        )}
      </div>

      <Card title={`Dates taken (${perDate} stations a date)`} className="mb-6">
        {capacity?.length ? (
          <ul className="flex flex-wrap gap-2">
            {capacity.map((d) => {
              const used = d.stations_used ?? 0;
              const full = used >= perDate;
              return (
                <li
                  key={d.date}
                  className={`rounded-lg border px-3 py-2 text-xs ${full ? "border-risk/60" : "border-line"}`}
                  title={`${d.jobs} job(s), ${d.stations_held ?? 0} stations on hold`}
                >
                  <p className="font-medium">{formatDate(d.date, { weekday: true })}</p>
                  <p className={full ? "text-risk" : "text-muted"}>
                    {used} of {perDate}
                    {d.stations_held ? ` (${d.stations_held} held)` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>No dates taken in {season} yet.</Empty>
        )}
      </Card>

      {openDates.length > 0 && (
        <Card title={`Dates that opened up (${openDates.length})`} className="mb-6">
          <p className="mb-3 text-xs text-muted">
            A hold on each of these dates was released. Next in line comes from the ranking: the leagues on this board
            with no date yet, with a league whose own weekend it is first.
          </p>
          <ul className="divide-y divide-line">
            {openDates.map((d) => (
              <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-medium">{formatDate(d.date, { weekday: true })}</p>
                  <p className="text-xs text-muted">
                    {d.stations} station{d.stations === 1 ? "" : "s"} freed, released {formatDate(d.releasedAt.slice(0, 10))}
                  </p>
                </div>
                {d.next.length ? (
                  <ol className="space-y-1 text-right">
                    {d.next.map((l, i) => (
                      <li key={l.offerId} className={i === 0 ? "" : "text-xs text-muted"}>
                        {i === 0 && <span className="text-muted">Next in line: </span>}
                        <a href={`#offer-${l.offerId}`} className={i === 0 ? "font-medium hover:text-accent" : "hover:text-text"}>
                          {l.rank ? `#${l.rank} ` : ""}
                          {l.name}
                        </a>
                        {l.sameWeekend && <span className="text-xs text-muted"> (their weekend last year)</span>}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-muted">No league on the board is waiting for a date.</p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={`New leagues (${leads.length})`} className="mb-6">
        <p className="mb-3 text-xs text-muted">
          Inquiries from leagues we have not photographed before. Each one is asked the same questions: teams, players,
          sport, preferred dates and how they heard of us.
        </p>
        {leads.length ? (
          <ul className="mb-4 divide-y divide-line">
            {leads.map((l) => {
              const gaps = leadGaps(l);
              return (
                <li key={l.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {l.org_id ? (
                        <Link href={`/leagues/${l.org_id}`} className="hover:text-accent">
                          {l.org_name}
                        </Link>
                      ) : (
                        l.org_name
                      )}
                      <Pill tone={l.status === "new" ? "warn" : undefined}>{LEAD_STATUS_LABEL[l.status as keyof typeof LEAD_STATUS_LABEL]}</Pill>
                      <Pill>{LEAD_SOURCE_LABEL[l.source as keyof typeof LEAD_SOURCE_LABEL] ?? l.source}</Pill>
                    </p>
                    <p className="text-muted">
                      {[l.contact_name, l.contact_email, l.contact_phone].filter(Boolean).join(" · ") || "No contact details yet"}
                    </p>
                    <p className="text-muted">
                      {[
                        l.teams != null ? `${l.teams} teams` : null,
                        l.participants != null ? `${l.participants} players` : null,
                        l.sports.join(", ") || null,
                        l.preferred_dates ? `wants ${l.preferred_dates}` : null,
                        l.heard_from ? `heard from ${l.heard_from}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {l.participants != null && l.participants < minPlayers && (
                      <p className="mt-1"><Pill tone="warn">Under {minPlayers} players</Pill></p>
                    )}
                    {gaps.length > 0 && <p className="mt-1 text-xs text-warn">Still to ask: {gaps.join(", ")}</p>}
                    {l.notes && <p className="mt-1 text-xs text-muted">{l.notes}</p>}
                    <p className="mt-1 text-xs text-muted">Came in {formatDate(l.created_at.slice(0, 10))}</p>
                  </div>
                  {office && (
                    <div className="flex flex-wrap gap-3 text-xs text-muted">
                      {l.status === "new" && (
                        <form action={setLeadStatus.bind(null, l.id, "qualified")}>
                          <SubmitButton className="hover:text-text">Qualified</SubmitButton>
                        </form>
                      )}
                      {l.status !== "offered" && (
                        <form action={setLeadStatus.bind(null, l.id, "offered")}>
                          <SubmitButton className="hover:text-text">Offered a date</SubmitButton>
                        </form>
                      )}
                      <form action={setLeadStatus.bind(null, l.id, "won")}>
                        <SubmitButton className="hover:text-text">Won</SubmitButton>
                      </form>
                      <form action={setLeadStatus.bind(null, l.id, "lost")}>
                        <SubmitButton className="hover:text-text">Lost</SubmitButton>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-muted">No open leads.</p>
        )}
        <LeadForm />
      </Card>

      {list.length === 0 ? (
        <Empty>
          No leagues on the {season} board yet.{" "}
          {office ? "Add returning leagues to start it." : "The office starts the board."}
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {COLUMNS.map((col) => {
            const items = list.filter((o) => column(o.stage) === col.key);
            return (
              <section key={col.key} className="min-w-0 space-y-3">
                <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted">
                  {col.title} <span className="text-text">{items.length}</span>
                </h2>
                {items.map((o) => {
                  const basis = (o.priority_basis ?? {}) as Basis;
                  const hold = holdByOffer.get(o.id);
                  const day = hold?.photo_days as { date: string; stations: number } | null | undefined;
                  const org = o.organizations as { name: string } | null;
                  const suggested = basis.last_date ? equivalentDate(basis.last_date) : range.start;
                  const daysLeft = hold ? Math.round((Date.parse(hold.expires_on) - Date.parse(today)) / 86_400_000) : null;
                  return (
                    <article key={o.id} id={`offer-${o.id}`} className="scroll-mt-24 rounded-xl border border-line bg-surface p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/leagues/${o.org_id}`} className="font-medium hover:text-accent">
                          {org?.name ?? "League"}
                        </Link>
                        {o.priority_rank && <span className="text-xs text-muted">#{o.priority_rank}</span>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {o.tier === "top" && <Pill tone="accent">Top tier</Pill>}
                        {basis.subjects ? <Pill>{basis.subjects} players</Pill> : null}
                        {basis.teams ? <Pill>{basis.teams} teams</Pill> : null}
                        {basis.subjects != null && basis.subjects < minPlayers && (
                          <Pill tone="warn">Under {minPlayers} players</Pill>
                        )}
                      </div>
                      {basis.last_date && (
                        <p className="mt-2 text-xs text-muted">Last time {formatDate(basis.last_date, { weekday: true })}</p>
                      )}

                      {hold && day && (
                        <p className="mt-2 text-xs">
                          <Link href={`/jobs/${hold.job_id}`} className="hover:text-accent">
                            {formatDate(day.date, { weekday: true })}, {day.stations} stations
                          </Link>
                          {hold.status === "held" && daysLeft !== null && (
                            <span className={daysLeft <= 5 ? " text-warn" : " text-muted"}>
                              {" "}
                              · releases {formatDate(hold.expires_on)}
                            </span>
                          )}
                        </p>
                      )}

                      {office && (o.stage === "not_offered" || o.stage === "offered" || o.stage === "no_reply" || o.stage === "declined") && (
                        <HoldForm
                          offerId={o.id}
                          suggestedDate={suggested >= range.start && suggested <= range.end ? suggested : range.start}
                          stations={2}
                          minDate={range.start}
                          maxDate={range.end}
                          canOverride={admin}
                        />
                      )}

                      {office && o.stage === "not_offered" && (
                        <DraftOffersButton season={season} offerId={o.id} label="Draft the offer email" />
                      )}
                      {office && (
                        <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
                          {o.stage === "not_offered" && (
                            <form action={setOfferStage.bind(null, o.id, "offered")}>
                              <SubmitButton className="hover:text-text">Mark offered</SubmitButton>
                            </form>
                          )}
                          {(o.stage === "not_offered" || o.stage === "offered") && (
                            <form action={setOfferStage.bind(null, o.id, "declined")}>
                              <SubmitButton className="hover:text-text">Declined</SubmitButton>
                            </form>
                          )}
                          {(o.stage === "declined" || o.stage === "no_reply") && (
                            <form action={setOfferStage.bind(null, o.id, "offered")}>
                              <SubmitButton className="hover:text-text">Reopen</SubmitButton>
                            </form>
                          )}
                          {admin && hold?.status === "held" && (
                            <form action={extendHold.bind(null, hold.id)}>
                              <SubmitButton className="hover:text-text">Extend 7 days</SubmitButton>
                            </form>
                          )}
                        </div>
                      )}
                      {office && hold?.status === "held" && <ReleaseForm holdId={hold.id} />}
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

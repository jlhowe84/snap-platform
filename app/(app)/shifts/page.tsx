import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { formatDate, formatTime } from "@/lib/dates";
import { POSITION_LABEL, clashingShift, offersByDay } from "@/lib/staffing/plan";
import { consentWording } from "@/lib/sms/crew";
import { formatUsMobile, toUsMobile } from "@/lib/sms/phone";
import { Answer } from "./answer";
import { TextsCard, type ShownPolicy, type TextConsent } from "./texts";
import { policiesFrom } from "@/lib/sms/links";
import { KbText } from "@/components/kb-text";

export const metadata: Metadata = { title: "My shifts" };

type Row = {
  shift_id: string;
  kind: string;
  position: string;
  station: number | null;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  photo_day_id: string;
  date: string;
  location_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  indoor: boolean | null;
  job_name: string;
};

const times = (s: Row) => [formatTime(s.start_time), formatTime(s.end_time)].filter(Boolean).join(" to ");
const role = (s: Row) => `${POSITION_LABEL[s.position] ?? s.position}${s.station != null ? ` · station ${s.station}` : ""}`;

function Place({ s }: { s: Row }) {
  const where = [s.location_name, s.address, s.city, s.state].filter(Boolean).join(", ");
  const map = s.address || s.location_name ? `https://maps.google.com/?q=${encodeURIComponent(where)}` : null;
  if (!where) return null;
  return (
    <p className="mt-1 text-sm text-muted">
      {map ? <a href={map} className="underline-offset-2 hover:underline">{where}</a> : where}
      {s.indoor != null && ` · ${s.indoor ? "indoors" : "outdoors"}`}
    </p>
  );
}

function Shift({ s, children }: { s: Row; children?: React.ReactNode }) {
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{formatDate(s.date, { weekday: true })}</p>
      <p className="mt-1 text-lg font-semibold">{s.job_name}</p>
      <p className="text-sm">{[role(s), times(s)].filter(Boolean).join(" · ")}</p>
      <Place s={s} />
      {s.notes && <p className="mt-1 text-sm text-muted">{s.notes}</p>}
      {children}
    </li>
  );
}

// One photo day's open shifts on a single card: the day and place once, then
// a button for each position this person can take. When every position has
// the same hours they are shown once at the top; otherwise on each button.
function OfferDay({ day }: { day: Row[] }) {
  const first = day[0];
  const sameTimes = day.every((s) => times(s) === times(first));
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{formatDate(first.date, { weekday: true })}</p>
      <p className="mt-1 text-lg font-semibold">{first.job_name}</p>
      {sameTimes && times(first) && <p className="text-sm">{times(first)}</p>}
      <Place s={first} />
      <Answer
        choices={day.map((s) => ({
          shiftId: s.shift_id,
          label: sameTimes ? role(s) : [role(s), times(s)].filter(Boolean).join(" · "),
          notes: s.notes,
        }))}
      />
    </li>
  );
}

// The crew phone page: offers open to me, then my coming shifts.
export default async function ShiftsPage() {
  const viewer = await requireStaff(["crew"]);
  const supabase = await createClient();
  const [{ data, error }, { data: consentData }, { data: details }, { data: linkData }] = await Promise.all([
    supabase.rpc("crew_shift_board"),
    supabase.rpc("my_text_consent"),
    supabase.rpc("my_crew_details"),
    supabase.rpc("text_policy_links"),
  ]);
  const rows = (data ?? []) as Row[];
  const consent = (consentData ?? null) as TextConsent;
  const phoneOnFile = (details as { phone?: string | null } | null)?.phone ?? "";
  const stored = policiesFrom(linkData);
  const policies: ShownPolicy[] = ([["Privacy Policy", stored.privacy], ["Terms & Conditions", stored.terms]] as const)
    .filter(([, p]) => p.url || p.text)
    .map(([title, p]) => ({ title, url: p.url, body: p.text ? <KbText body={p.text} /> : null }));
  const texts = (
    <TextsCard
      consent={consent}
      wording={consentWording(viewer.companyName)}
      phoneOnFile={consent?.phone ? formatUsMobile(consent.phone) : toUsMobile(phoneOnFile) ? formatUsMobile(toUsMobile(phoneOnFile)) : phoneOnFile}
      phoneShown={formatUsMobile(consent?.phone)}
      policies={policies}
    />
  );
  const mine = rows.filter((r) => r.kind === "mine");
  // A person cannot be in two places at once, so an open shift that overlaps
  // one they already hold is left off the list. The database refuses it too
  // (respond_to_shift). If the held shift is taken away, the open one returns.
  const offered = rows.filter((r) => r.kind === "offered" && !clashingShift(r, mine));
  const offerDays = offersByDay(offered);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader eyebrow="Crew" title="My shifts">
        <Link href="/shifts/me" className="inline-flex min-h-12 items-center rounded-lg border border-line px-3 text-sm hover:bg-surface-2">
          My details
        </Link>
      </PageHeader>
      {error && <Empty>Could not load your shifts. Try again in a minute.</Empty>}
      {!consent && texts}
      <section className="mb-8">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wider text-muted">
          Open shifts {offerDays.length > 0 && <Pill tone="accent">{offerDays.length}</Pill>}
        </h2>
        {offerDays.length ? (
          <ul className="space-y-3">
            {offerDays.map((day) => (
              <OfferDay key={day[0].photo_day_id} day={day} />
            ))}
          </ul>
        ) : (
          <Empty>Nothing open for you right now. New shifts show up here when they are published.</Empty>
        )}
      </section>
      <Card title="Your schedule">
        {mine.length ? (
          <ul className="space-y-3">
            {mine.map((s) => (
              <Shift key={s.shift_id} s={s}>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/field/${s.photo_day_id}`} className="inline-block rounded-lg border border-line px-3 py-2 text-sm hover:bg-surface-2">
                    View details
                  </Link>
                  {/* A plain link: the calendar file opens in the phone's own calendar. */}
                  <a href={`/shifts/${s.shift_id}/calendar`} className="inline-block rounded-lg border border-line px-3 py-2 text-sm hover:bg-surface-2">
                    Add to calendar
                  </a>
                </div>
              </Shift>
            ))}
          </ul>
        ) : (
          <Empty>No shifts booked yet.</Empty>
        )}
        <p className="mt-3 text-xs text-muted">Can&apos;t make a shift you took? Call or text the office so they can find someone.</p>
      </Card>
      {consent && <div className="mt-8">{texts}</div>}
    </div>
  );
}

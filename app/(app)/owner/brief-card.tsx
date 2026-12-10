import Link from "next/link";
import { allowedLinks } from "@/lib/brief/facts";
import { BRIEF_STYLES, briefStyle } from "@/lib/brief/styles";
import { formatDate } from "@/lib/dates";
import { BriefText } from "./brief-text";
import { RewriteForm } from "./rewrite-form";
import { BriefSide } from "./brief-side";
import { BriefHost } from "./brief-host";
import type { ArchiveYear, Change, DueRow, Glance, WaitRow, WeekRow } from "@/lib/brief/side";

export type BriefRow = {
  id: string;
  brief_date: string;
  version: number;
  style: string;
  headline: string;
  body: string;
  facts: unknown;
  cost_usd: number;
  created_at: string;
};

const cost = (n: number) => (n <= 0 ? "no cost" : n < 0.01 ? "under 1 cent" : `${n.toLocaleString("en-US", { style: "currency", currency: "USD" })}`);

/** One brief, set like a short post: date line, headline, words, small print. */
export function BriefPost({ brief, timeZone, versions }: { brief: BriefRow; timeZone: string; versions?: number }) {
  const wrote = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(brief.created_at));
  return (
    <article>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
        Morning brief · {formatDate(brief.brief_date, { weekday: true })}
      </p>
      <h2 className="mt-2 font-display text-3xl font-semibold leading-tight sm:text-4xl">{brief.headline}</h2>
      <div className="mt-4">
        <BriefText body={brief.body} links={allowedLinks(brief.facts)} />
      </div>
      <p className="mt-5 text-xs text-muted">
        Written at {wrote} by your assistant from the platform&apos;s own figures · {briefStyle(brief.style).name} · {cost(Number(brief.cost_usd))}
        {versions && versions > 1 ? ` · take ${brief.version} of ${versions}` : ""}
      </p>
    </article>
  );
}

/** The brief at the top of Owner home, with the way to try another style. */
export function BriefCard({
  brief,
  versions,
  timeZone,
  enabled,
  style,
  today,
  picked,
  side,
  host,
}: {
  brief: BriefRow | null;
  versions: number;
  timeZone: string;
  enabled: boolean;
  style: string;
  today: string;
  /** The past day being read, when the owner picked one. */
  picked: string | null;
  side: { glance: Glance[]; changes: Change[]; comparedWith: string | null; week: WeekRow[]; waiting: WaitRow[]; due: DueRow[]; archive: ArchiveYear[] };
  /** True when the brief host trial is connected (its API key is set). */
  host: boolean;
}) {
  const styles = BRIEF_STYLES.map((s) => ({ key: s.key, name: s.name }));
  const isToday = brief?.brief_date === today;
  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-6 sm:p-8">
      {picked && picked !== today && (
        <p className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent/10 px-4 py-2.5 text-sm">
          <span>{brief ? `You are reading the brief from ${formatDate(picked, { weekday: true })}.` : `No brief was written for ${formatDate(picked, { weekday: true })}.`}</span>
          <Link href="/owner" className="font-medium text-accent hover:underline">Back to today</Link>
        </p>
      )}
      <div className="grid gap-8 2xl:grid-cols-[minmax(0,44rem)_minmax(0,1fr)]">
      <div className="min-w-0">
      {brief ? (
        <BriefPost brief={brief} timeZone={timeZone} versions={isToday ? versions : undefined} />
      ) : (
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Morning brief</p>
          <h2 className="mt-2 font-display text-3xl font-semibold leading-tight">Your first brief is on its way</h2>
          <p className="mt-3 max-w-[60ch] text-sm text-muted">
            {enabled
              ? "Each morning at about 6:00 your assistant writes a short post here: what needs you, the week's photo days, orders, support and production, each with a link. You can have today's written now."
              : "The morning brief is switched off. Turn it on in Settings, under Morning brief, or have one written now."}
          </p>
        </div>
      )}
      {brief && !isToday && !picked && (
        <p className="mt-3 text-sm text-warn">This is the latest brief on file. Today&apos;s has not been written yet.</p>
      )}
      </div>
      <BriefSide {...side} shown={brief?.brief_date ?? picked} today={today} />
      </div>
      {host && brief && !(picked && picked !== today) && (
        <div className="mt-6">
          <BriefHost />
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {picked && picked !== today ? <span className="text-sm text-muted">Writing again is for today&apos;s brief.</span> : <RewriteForm styles={styles} current={isToday && brief ? brief.style : style} first={!isToday} />}
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/owner/briefs" className="text-muted hover:text-accent">Past briefs</Link>
          <Link href="/settings?tab=assistant#brief" className="text-muted hover:text-accent">Style and settings</Link>
        </p>
      </div>
    </section>
  );
}

import type { Metadata } from "next";
import { PublicShell } from "@/components/public-shell";
import { SubmitButton } from "@/components/submit-button";
import { formatDate } from "@/lib/dates";
import { loadProofPage } from "@/lib/production/proof-send";
import { proofCanView, proofState, rosterOf } from "@/lib/production/proofs";
import { answer } from "./actions";

// What a proof's link opens: the watermarked composites, the names on each
// team, a note box for each, and Approve or Request changes. No sign-in; the
// link is the key, and it opens this one proof only.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Team photo proof", robots: { index: false, follow: false }, referrer: "no-referrer" };

const box = "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-base focus:border-accent focus:outline-none";

export default async function ProofPage({ params, searchParams }: PageProps<"/proof/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const page = await loadProofPage(token);

  if (!page || !proofCanView(page.proof)) {
    return (
      <PublicShell companyName={page?.company?.name ?? null} companySlug={null} kicker="Team photo proof">
        <h1 className="font-display text-3xl font-semibold uppercase tracking-wide">This proof is no longer open</h1>
        <p className="mt-3 text-muted">
          {page?.proof.decision
            ? "Your answer was received, thank you. The link has now ended."
            : "The link has ended or was closed. If you still need to see the proof, reply to the email it came in and we will send a new one."}
        </p>
      </PublicShell>
    );
  }

  const { proof, items, league, company } = page;
  const state = proofState(proof);
  const open = state === "open";
  const multi = items.length > 1;

  return (
    <PublicShell companyName={company?.name ?? null} companySlug={null} kicker="Team photo proof">
      <h1 className="font-display text-3xl font-semibold uppercase tracking-wide [overflow-wrap:anywhere]">{league}</h1>
      <p className="mt-2 text-muted">
        {proof.recipient_name ? `${proof.recipient_name}, please` : "Please"} look over {multi ? "these team photos" : "this team photo"} before we print: faces, names, spelling and anyone missing.
        {open ? ` The link works until ${formatDate(proof.expires_at, { weekday: true })}.` : ""}
      </p>
      {proof.message && <p className="mt-4 whitespace-pre-wrap rounded-xl border border-line bg-surface p-4 text-sm">{proof.message}</p>}

      {state === "approved" && (
        <p role="status" className="mt-5 rounded-xl border border-ok/40 bg-ok/10 p-4 font-semibold text-ok">
          Approved. Thank you, we have your answer.
        </p>
      )}
      {state === "changes" && (
        <p role="status" className="mt-5 rounded-xl border border-warn/40 bg-warn/10 p-4 font-semibold text-warn">
          Changes requested. Thank you, we have your notes and will be in touch.
        </p>
      )}
      {sp.problem && open && (
        <p role="alert" className="mt-5 rounded-xl border border-risk/40 bg-risk/10 p-4 text-sm text-risk">
          That did not go through. Notes can be up to 2,000 characters each. Please try again.
        </p>
      )}

      <form action={answer.bind(null, token)} className="mt-6 space-y-8">
        {items.map((item) => {
          const roster = rosterOf(item.roster);
          const players = roster.filter((p) => p.type === "player");
          const coaches = roster.filter((p) => p.type === "coach");
          return (
            <section key={item.id} aria-label={item.team_name} className="rounded-xl border border-line bg-surface p-4">
              <h2 className="font-display text-xl font-semibold [overflow-wrap:anywhere]">{item.team_name}</h2>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/proof/${token}/image/${item.id}`} alt={`Proof of the team photo for ${item.team_name}`} draggable={false} className="mt-3 w-full rounded-lg border border-line" />
              {roster.length > 0 && (
                <div className="mt-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Names we have for this team</p>
                  {players.length > 0 && <p className="mt-1">{players.map((p) => p.name).join(", ")}</p>}
                  {coaches.length > 0 && (
                    <p className="mt-1">
                      <span className="text-muted">{coaches.length === 1 ? "Coach: " : "Coaches: "}</span>
                      {coaches.map((p) => p.name).join(", ")}
                    </p>
                  )}
                </div>
              )}
              {open ? (
                <label className="mt-3 block text-sm">
                  <span className="font-semibold">Anything to fix on this one?</span>
                  <textarea name={`note:${item.id}`} rows={2} maxLength={2000} className={box} />
                </label>
              ) : (
                item.note && (
                  <p className="mt-3 whitespace-pre-wrap text-sm">
                    <span className="font-semibold">Your note: </span>
                    {item.note}
                  </p>
                )
              )}
            </section>
          );
        })}

        {open ? (
          <section className="rounded-xl border border-accent/40 bg-surface p-4">
            <label className="block text-sm">
              <span className="font-semibold">Anything else we should know?</span>
              <textarea name="note" rows={3} maxLength={4000} className={box} />
            </label>
            <div className="mt-4 flex flex-wrap gap-3">
              <SubmitButton name="decision" value="approved" className="min-h-12 rounded-lg bg-accent px-5 text-base font-semibold text-accent-ink hover:brightness-110">
                {multi ? "Approve all" : "Approve"}
              </SubmitButton>
              <SubmitButton name="decision" value="changes" className="min-h-12 rounded-lg border border-line px-5 text-base font-semibold hover:border-accent">
                Request changes
              </SubmitButton>
            </div>
            <p className="mt-3 text-xs text-muted">Your answer and notes go to {company?.name ?? "the studio"}. You can answer once.</p>
          </section>
        ) : (
          proof.decision_note && (
            <p className="whitespace-pre-wrap rounded-xl border border-line bg-surface p-4 text-sm">
              <span className="font-semibold">Your note: </span>
              {proof.decision_note}
            </p>
          )
        )}
      </form>
      <p className="mt-8 text-xs text-muted">These pictures are proofs, marked so they cannot be used as finished photos. Please do not share them.</p>
    </PublicShell>
  );
}

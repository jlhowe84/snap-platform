import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DESK_ROLES, OFFICE_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, Pill, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { STAGE_LABEL } from "@/lib/labels";
import { closestTeam, countState, filesOf, namesOf, summarize, teamsFromGallery, type RosterPerson } from "@/lib/production/comp-board";
import { countsAreStale, refreshCompCounts } from "@/lib/production/comp-refresh";
import { daysSetting, PROOF_LINK_DAYS, PROOF_LINK_DAYS_SETTING, PROOF_QUIET_DAYS, PROOF_QUIET_DAYS_SETTING, PROOF_STATE_LABEL, proofIsQuiet, proofState, type ProofState } from "@/lib/production/proofs";
import { refreshTeamCounts, revokeProof, saveTeamFields, sendProof, setTeamDone } from "../../actions";
import { ProofForm } from "./proof-form";
import { TeamCheck } from "../team-check";
import { AutoRefresh, CompositePicture, CopyName, PrintButton, TeamFields } from "./parts";

export const metadata: Metadata = { title: "Teams" };

const quiet = "min-h-12 rounded-lg border border-line px-3 text-sm text-muted hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5 print:hidden";
const FILTERS = [
  ["all", "All"],
  ["todo", "To do"],
  ["check", "To check"],
  ["done", "Done"],
] as const;

/**
 * The Teams board for one job: every team with the number Captura expects in
 * its composite, the cut-outs in its folder on the NAS, the composite files
 * saved under its name, and a done tick. Open beside Photoshop while the
 * team composites are built; it asks for fresh numbers by itself.
 */
export default async function TeamsBoardPage({ params, searchParams }: PageProps<"/production/[id]/teams">) {
  const { id } = await params;
  const sp = await searchParams;
  const show = FILTERS.some(([k]) => k === sp.show) ? (sp.show as (typeof FILTERS)[number][0]) : "all";
  const rosterId = typeof sp.roster === "string" ? sp.roster : null;
  const viewer = await requireStaff(DESK_ROLES);
  const office = hasAnyRole(viewer, OFFICE_ROLES);
  const supabase = await createClient();

  const { data: job } = await supabase
    .from("jobs")
    .select("id, name, status, production_stage, job_links(captura_gallery_id)")
    .eq("id", id)
    .maybeSingle();
  if (!job) notFound();

  let { data: board } = await supabase.from("job_comp_boards").select("folder, captura_at, captura_problem, folder_at, unmatched").eq("job_id", id).maybeSingle();
  // First visit, or numbers older than half an hour: read Captura before showing them.
  if (!board?.captura_problem && countsAreStale(board?.captura_at ?? null)) {
    await refreshCompCounts(viewer.companyId, id);
    ({ data: board } = await supabase.from("job_comp_boards").select("folder, captura_at, captura_problem, folder_at, unmatched").eq("job_id", id).maybeSingle());
  }

  const [{ data: teamRows }, { data: findings }, { data: staff }, { data: pictures }, { data: proofRows }, { data: proofSettings }, { data: jobPeople }] = await Promise.all([
    supabase
      .from("job_comp_teams")
      .select("id, name, in_captura, players, coaches, expected, no_pose, duplicates, cutouts, files, graphic_name, sponsors, notes, done_at, done_by, team_id")
      .eq("job_id", id)
      .limit(2000),
    // The team folder QA list is the office's; support see the board without it.
    office
      ? supabase.from("job_qa_findings").select("id, severity, team, detail").eq("job_id", id).is("resolved_at", null).in("severity", ["fix", "check"]).limit(2000)
      : Promise.resolve({ data: [] as { id: string; severity: string; team: string; detail: string }[] }),
    supabase.from("profiles").select("id, full_name, email"),
    supabase.from("job_comp_images").select("id, name, saved_at").eq("job_id", id).limit(5000),
    supabase
      .from("comp_proofs")
      .select("id, recipient_email, recipient_name, sent_by, sent_at, emailed_test, expires_at, revoked_at, first_opened_at, decision, decided_at, decision_note, comp_proof_items(id, team_id, team_name, note, position)")
      .eq("job_id", id)
      .order("sent_at", { ascending: false })
      .limit(200),
    supabase.from("settings").select("key, value").in("key", [PROOF_LINK_DAYS_SETTING, PROOF_QUIET_DAYS_SETTING]),
    supabase.from("job_contacts").select("contacts(full_name, email)").eq("job_id", id).limit(200),
  ]);
  const setting = (k: string) => proofSettings?.find((r) => r.key === k)?.value;
  const linkDays = daysSetting(setting(PROOF_LINK_DAYS_SETTING), PROOF_LINK_DAYS, 90);
  const quietDays = daysSetting(setting(PROOF_QUIET_DAYS_SETTING), PROOF_QUIET_DAYS, 60);
  const proofs = (proofRows ?? []).map((p) => ({ ...p, state: proofState(p), quiet: proofIsQuiet(p, quietDays), items: [...(p.comp_proof_items ?? [])].sort((a, b) => a.position - b.position) }));
  // The newest proof that includes a team is the one its row speaks of.
  const proofOfTeam = new Map<string, (typeof proofs)[number]>();
  for (const p of proofs) for (const i of p.items) if (i.team_id && !proofOfTeam.has(i.team_id)) proofOfTeam.set(i.team_id, p);
  const proofTone: Record<ProofState, "ok" | "warn" | "muted"> = { approved: "ok", changes: "warn", open: "muted", revoked: "muted", expired: "muted" };
  const contactChoices = (jobPeople ?? []).flatMap((r) => {
    const c = r.contacts as { full_name: string; email: string | null } | null;
    const email = c?.email?.split(/[,;\s]+/).find((a) => a.includes("@"));
    return c && email ? [{ name: c.full_name, email: email.toLowerCase() }] : [];
  });
  // A picture belongs to the file of the same name; the save time in its address makes a re-save a new picture.
  const pictureOf = new Map((pictures ?? []).map((p) => [p.name, `/production/${id}/teams/image/${p.id}?v=${Date.parse(p.saved_at)}`]));
  const teams = [...(teamRows ?? [])].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
  const proofTeams = teams.filter((t) => filesOf(t.files).some((f) => pictureOf.has(f.name))).map((t) => ({ id: t.id, name: t.name }));
  const nameOf = new Map((staff ?? []).map((p) => [p.id, p.full_name ?? p.email]));
  const sum = summarize(teams);
  const openQa = findings ?? [];
  const unmatched = filesOf(board?.unmatched);
  const canWork = job.status === "in_production" || job.status === "at_lab";

  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const when = (iso: string) => stamp.format(new Date(iso)).replace(", ", " at ");
  const isCheck = (t: (typeof teams)[number]) => ["more", "fewer"].includes(countState(t.expected, t.cutouts).state);
  const shown = teams.filter((t) => (show === "todo" ? !t.done_at : show === "done" ? !!t.done_at : show === "check" ? isCheck(t) : true));
  const countOf = { all: teams.length, todo: teams.length - sum.done, check: sum.toCheck, done: sum.done };

  // The roster of one team, read live from Captura when asked for.
  let roster: { team: string; people: RosterPerson[] | null } | null = null;
  const rosterTeam = rosterId ? teams.find((t) => t.id === rosterId) : null;
  if (rosterTeam) {
    roster = { team: rosterTeam.name, people: null };
    const links = Array.isArray(job.job_links) ? job.job_links[0] : job.job_links;
    if (links?.captura_gallery_id) {
      try {
        const { createCapturaClient, loadCapturaCredentials } = await import("@/lib/captura/client");
        const creds = await loadCapturaCredentials(viewer.companyId);
        if (creds) {
          const all = teamsFromGallery(await createCapturaClient(creds).getGallery(links.captura_gallery_id));
          roster.people = all.find((t) => t.name.trim().toLowerCase() === rosterTeam.name.trim().toLowerCase())?.roster ?? [];
        }
      } catch {
        roster.people = null;
      }
    }
  }
  const href = (q: Record<string, string | null>) => {
    const p = new URLSearchParams();
    if (show !== "all") p.set("show", show);
    for (const [k, v] of Object.entries(q)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    const s = p.toString();
    return `/production/${id}/teams${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <AutoRefresh />
      <PageHeader eyebrow={job.production_stage ? `Production · ${STAGE_LABEL[job.production_stage]}` : "Production"} title={`${job.name}: teams`} back={office ? { href: `/production/${id}`, label: job.name } : { href: `/jobs/${id}`, label: job.name }}>
        <form action={refreshTeamCounts.bind(null, id)} className="print:hidden">
          <SubmitButton className={quiet}>Refresh counts</SubmitButton>
        </form>
        <PrintButton />
      </PageHeader>
      <p className="-mt-3 mb-5 text-sm text-muted">
        {board?.captura_at ? `Counts from Captura ${when(board.captura_at)}` : "Not read from Captura yet"}
        {" · "}
        {board?.folder_at ? `Folder checked by the iMac ${when(board.folder_at)}` : "The iMac has not listed this job's TEAMS folder yet"}
      </p>
      {office && job.status === "in_production" && (
        <div className="-mt-3 mb-5">
          <TeamCheck jobId={id} timeZone={viewer.timeZone} canWork />
        </div>
      )}
      {board?.captura_problem && <p className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">{board.captura_problem} Then press Refresh counts.</p>}

      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <Tile value={`${sum.done} / ${sum.teams}`} label="Teams done" />
        <Tile value={String(sum.saved)} label="Composites saved" />
        <Tile value={String(sum.toCheck)} label="Counts to check" warn={sum.toCheck > 0} />
        {office && <Tile value={String(openQa.length)} label="Open QA findings" warn={openQa.length > 0} />}
        <nav aria-label="Show" className="ml-auto flex flex-wrap gap-1.5">
          {FILTERS.map(([k, label]) => (
            <Link
              key={k}
              href={`/production/${id}/teams${k === "all" ? "" : `?show=${k}`}`}
              aria-current={show === k ? "true" : undefined}
              className={cx("inline-flex min-h-10 items-center rounded-full border px-3 text-xs sm:min-h-0 sm:py-1", show === k ? "border-accent text-accent" : "border-line text-muted hover:text-text")}
            >
              {label} {countOf[k]}
            </Link>
          ))}
        </nav>
      </div>

      <Card className="mb-4 print:hidden" id="proofs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Proofs</h2>
          <p className="text-xs text-muted">For the odd time a coach or league contact should check a composite before print.</p>
        </div>
        {proofs.length > 0 && (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {proofs.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="[overflow-wrap:anywhere]">
                    <span className="font-semibold">{p.recipient_name ? `${p.recipient_name} (${p.recipient_email})` : p.recipient_email}</span>{" "}
                    <Pill tone={p.quiet ? "warn" : proofTone[p.state]}>{p.quiet ? `No answer in ${quietDays} days` : PROOF_STATE_LABEL[p.state]}</Pill>
                    {p.emailed_test && <> <Pill tone="muted">Test: went to the test address only</Pill></>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {[...new Set(p.items.map((i) => i.team_name))].join(", ")} · sent {when(p.sent_at)}
                    {p.sent_by ? ` by ${nameOf.get(p.sent_by) ?? "someone"}` : ""} · {p.first_opened_at ? `opened ${when(p.first_opened_at)}` : "not opened yet"}
                    {p.decided_at ? ` · answered ${when(p.decided_at)}` : p.state === "open" ? ` · link ends ${when(p.expires_at)}` : ""}
                  </p>
                  {p.decision_note && <p className="mt-1 whitespace-pre-wrap text-xs">Note: {p.decision_note}</p>}
                  {p.items
                    .filter((i) => i.note)
                    .map((i) => (
                      <p key={i.id} className="mt-1 whitespace-pre-wrap text-xs">
                        {i.team_name}: {i.note}
                      </p>
                    ))}
                </div>
                {p.state === "open" && (
                  <form action={revokeProof.bind(null, id, p.id)}>
                    <SubmitButton className={quiet}>Close link</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {proofTeams.length === 0 ? (
          <p className="mt-3 text-sm text-muted">A proof can be sent once a team has a composite picture on this board.</p>
        ) : (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-accent">Send a proof</summary>
            <ProofForm action={sendProof.bind(null, id)} teams={proofTeams} contacts={contactChoices} linkDays={linkDays} />
          </details>
        )}
      </Card>

      {unmatched.length > 0 && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          <p className="font-semibold">
            {unmatched.length === 1 ? "1 file in TEAMS/JPEG matches no team" : `${unmatched.length} files in TEAMS/JPEG match no team`}
          </p>
          <ul className="mt-1 space-y-0.5">
            {unmatched.map((f) => {
              const near = closestTeam(f.name, teams.map((t) => t.name));
              return (
                <li key={f.name} className="break-all">
                  {f.name}
                  {near ? <span className="text-text"> · closest team: {near}</span> : null}
                  {pictureOf.has(f.name) && (
                    <span className="mt-1 block">
                      <CompositePicture src={pictureOf.get(f.name)!} name={f.name} caption={`saved ${when(f.saved_at)}`} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-xs">Rename the file to the team name (use Copy name) and it will file itself.</p>
        </div>
      )}

      {roster && (
        <Card title={`Roster: ${roster.team}`} className="mb-4">
          {roster.people === null ? (
            <p className="text-sm text-muted">The roster could not be read from Captura just now.</p>
          ) : roster.people.length === 0 ? (
            <p className="text-sm text-muted">Captura has nobody with photos on this team.</p>
          ) : (
            <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {roster.people.map((p, i) => (
                <li key={i} className="min-w-0">
                  <span className="font-medium">{p.name}</span> <span className="text-xs text-muted">{p.type}</span>
                  {!p.pose && <span className="ml-1 text-xs text-warn">no team pose</span>}
                  <span className="block break-all text-xs text-muted">{p.files.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 print:hidden">
            <Link href={href({ roster: null })} className="text-sm text-muted hover:text-accent">
              Close roster
            </Link>
          </p>
        </Card>
      )}

      {teams.length === 0 ? (
        <Card title="Teams">
          <p className="text-sm text-muted">
            No teams yet. They appear once Captura has subjects with photos in this job&apos;s gallery, or once the iMac sees folders in TEAMS/PNG on the NAS.
          </p>
        </Card>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {shown.length === 0 && <li className="px-4 py-6 text-sm text-muted">No teams under this filter.</li>}
          {shown.map((t) => {
            const count = countState(t.expected, t.cutouts);
            const files = filesOf(t.files);
            const noPose = namesOf(t.no_pose);
            const dups = namesOf(t.duplicates);
            const qa = openQa.filter((f) => f.team.trim().toLowerCase() === t.name.trim().toLowerCase());
            return (
              <li key={t.id} className={cx("grid gap-4 px-4 py-4 text-sm lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]", t.done_at && "bg-bg/40")}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className={cx("font-display text-lg font-semibold [overflow-wrap:anywhere]", t.done_at && "text-muted")}>{t.name}</h2>
                    <CopyName name={t.name} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {t.in_captura
                      ? `${t.players ?? 0} ${t.players === 1 ? "player" : "players"} · ${t.coaches ?? 0} ${t.coaches === 1 ? "coach" : "coaches"}`
                      : "A folder on the NAS that matches no team in Captura"}
                  </p>
                  <p className="mt-1.5 text-xs">
                    {files.length === 0 ? (
                      <span className="text-muted">Composite not saved yet</span>
                    ) : (
                      files.map((f) => (
                        <span key={f.name} className="mr-3 inline-block break-all">
                          <span className="text-ok">Saved</span> {f.name} <span className="text-muted">· {when(f.saved_at)}</span>
                        </span>
                      ))
                    )}
                  </p>
                  {files.some((f) => pictureOf.has(f.name)) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {files.map((f) => {
                        const src = pictureOf.get(f.name);
                        return src ? <CompositePicture key={f.name} src={src} name={f.name} caption={`saved ${when(f.saved_at)}`} /> : null;
                      })}
                    </div>
                  )}
                  {files.length > 1 && <p className="mt-0.5 text-xs text-muted">Split across {files.length} composites: count across all of them.</p>}
                  {noPose.length > 0 && <p className="mt-1.5 text-xs text-warn">No team pose: {noPose.join(", ")}</p>}
                  {dups.length > 0 && <p className="mt-1 text-xs text-warn">Same name twice: {dups.join(", ")}</p>}
                  {qa.map((f) => (
                    <p key={f.id} className={cx("mt-1 text-xs", f.severity === "fix" ? "text-risk" : "text-warn")}>
                      QA, {f.severity === "fix" ? "fix before composites" : "check"}: {f.detail}
                    </p>
                  ))}
                  {proofOfTeam.has(t.id) &&
                    (() => {
                      const p = proofOfTeam.get(t.id)!;
                      const note = p.items.find((i) => i.team_id === t.id)?.note;
                      return (
                        <p className={cx("mt-1.5 text-xs", p.state === "approved" ? "text-ok" : p.state === "changes" || p.quiet ? "text-warn" : "text-muted")}>
                          Proof: {PROOF_STATE_LABEL[p.state].toLowerCase()} · {p.recipient_name ?? p.recipient_email}
                          {note ? ` · "${note}"` : ""}
                        </p>
                      );
                    })()}
                  {t.done_at && (
                    <p className="mt-1.5 text-xs text-muted">
                      {t.done_by ? `Done by ${nameOf.get(t.done_by) ?? "someone"}` : "Done when the composite arrived"} · {when(t.done_at)}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex gap-5">
                    <Num value={t.expected} label="Expected" />
                    <Num value={t.cutouts} label="Cut-outs" warn={count.state === "more" || count.state === "fewer"} />
                  </div>
                  <p className="mt-1.5">
                    <Pill tone={count.state === "match" ? "ok" : count.state === "unknown" ? "muted" : "warn"}>{count.label}</Pill>
                  </p>
                </div>

                <TeamFields action={saveTeamFields.bind(null, id, t.id)} graphicName={t.graphic_name ?? ""} sponsors={t.sponsors ?? ""} notes={t.notes ?? ""} canEdit={canWork} shared={!!t.team_id} />

                <div className="flex items-start gap-2 print:hidden lg:flex-col lg:items-stretch">
                  {t.in_captura && (
                    <Link href={href({ roster: t.id })} className={quiet + " inline-flex items-center justify-center"}>
                      Roster
                    </Link>
                  )}
                  {canWork && (
                    <form action={setTeamDone.bind(null, id, t.id, !t.done_at)}>
                      <SubmitButton className={t.done_at ? quiet + " w-full" : "min-h-12 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110 sm:min-h-0 sm:py-1.5"}>
                        {t.done_at ? "Undo" : "Mark done"}
                      </SubmitButton>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Tile({ value, label, warn }: { value: string; label: string; warn?: boolean }) {
  return (
    <div className="min-w-32 rounded-xl border border-line bg-surface px-4 py-2.5">
      <p className={cx("font-display text-2xl font-semibold", warn && "text-warn")}>{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function Num({ value, label, warn }: { value: number | null; label: string; warn?: boolean }) {
  return (
    <div>
      <p className={cx("font-display text-2xl font-semibold leading-none", warn && "text-warn")}>{value ?? "–"}</p>
      <p className="mt-1 text-[11px] text-muted">{label}</p>
    </div>
  );
}

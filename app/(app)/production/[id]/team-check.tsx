import { Spinner, SubmitButton } from "@/components/submit-button";
import { createClient } from "@/lib/supabase/server";
import { canAskForRun, helperTrouble, runPhase, RUN_MIN_VERSION } from "@/lib/helper/run";
import { requestTeamCheck } from "../actions";
import { AutoRefresh } from "./teams/parts";

const button = "min-h-12 shrink-0 rounded-lg border border-line px-3 text-sm text-text hover:border-accent hover:text-accent sm:min-h-0 sm:py-1.5";

/**
 * "Check the team folders now" with what became of the last request, and a
 * plain line when the iMac cannot do it (NAS not mounted, helper quiet or too
 * old). While a request is on its way the page asks for news every 5 seconds.
 * For the office roles; it reads nothing for anyone else.
 */
export async function TeamCheck({ jobId, timeZone, canWork }: { jobId: string; timeZone: string; canWork: boolean }) {
  const supabase = await createClient();
  const [{ data: run }, { data: status }] = await Promise.all([
    supabase
      .from("helper_run_requests")
      .select("state, requested_at, started_at, finished_at, summary")
      .eq("job_id", jobId)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("helper_status"),
  ]);
  const helper = status?.[0] ?? null;
  const now = new Date().getTime();
  const { phase, live } = runPhase(run ?? null, now);
  const trouble = helperTrouble(helper, now);
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const when = (iso: string | null | undefined) => (iso ? stamp.format(new Date(iso)).replace(", ", " at ") : "an unknown time");
  const minutes = (iso: string) => Math.max(1, Math.round((now - Date.parse(iso)) / 60_000));

  return (
    <div className="mt-3 rounded-lg border border-line bg-surface-2/40 p-3 text-sm print:hidden" aria-live="polite">
      {live && <AutoRefresh seconds={5} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {phase === "none" && <p className="text-muted">The iMac checks by itself every 5 minutes. Finished downloading the cut-outs? Ask for a check now.</p>}
          {phase === "waiting" && (
            <p>
              <Spinner />
              Asked {when(run!.requested_at)}. Waiting for the iMac to pick it up, usually within a minute.
            </p>
          )}
          {phase === "slow" && (
            <p className="text-warn">
              <Spinner />
              Asked {minutes(run!.requested_at)} minutes ago and the iMac has not picked it up yet. It was last heard from {when(helper?.last_seen_at)}.
            </p>
          )}
          {phase === "running" && (
            <p>
              <Spinner />
              <span className="font-medium">Running on the iMac</span> since {when(run!.started_at)}. The result shows here when it ends.
            </p>
          )}
          {phase === "finished" && (
            <p>
              <span className="font-medium text-ok">Finished {when(run!.finished_at)}.</span> {run!.summary ?? ""}
            </p>
          )}
          {phase === "failed" && (
            <p>
              <span className="font-medium text-risk">Did not finish, {when(run!.finished_at)}.</span> {run!.summary ?? "The iMac gave no reason."}
            </p>
          )}
          {phase === "dropped" && <p className="text-warn">The check asked for {when(run!.requested_at)} was never picked up by the iMac, so it was dropped.</p>}
          {phase === "lost" && <p className="text-warn">The check that started {when(run!.started_at)} never reported back. Ask again.</p>}
        </div>
        {canWork && canAskForRun(run ?? null, helper, now) && (
          <form action={requestTeamCheck.bind(null, jobId)}>
            <SubmitButton className={button}>{phase === "none" ? "Check now" : "Check again"}</SubmitButton>
          </form>
        )}
      </div>
      {trouble.includes("not_connected") && <p className="mt-2 text-xs text-warn">No iMac helper is connected, so nothing checks the team folders. Connect one in Settings, Integrations.</p>}
      {trouble.includes("old_version") && (
        <p className="mt-2 text-xs text-warn">
          The helper on the iMac is version {helper?.last_version ?? "unknown"}. Checking on request needs {RUN_MIN_VERSION}; until it is updated the iMac still checks by itself.
        </p>
      )}
      {trouble.includes("quiet") && (
        <p className="mt-2 text-xs text-warn">The iMac helper was last heard from {when(helper?.last_seen_at)}. The iMac may be asleep or off, or the helper stopped.</p>
      )}
      {trouble.includes("nas") && (
        <p className="mt-2 text-xs text-risk">
          The NAS is not mounted on the iMac (looked {when(helper?.nas_checked_at)}), so the helper cannot see any team folder. Open SNAP Photo in Finder on the iMac to mount it.
        </p>
      )}
    </div>
  );
}

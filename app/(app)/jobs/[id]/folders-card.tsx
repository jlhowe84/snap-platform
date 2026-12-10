import { Card, Pill } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { defaultFolderName, type NasPart } from "@/lib/helper/evidence";
import { todayIn } from "@/lib/dates";
import { FolderNameForm } from "./folders";

/**
 * What the iMac helper last saw for this job, in two places kept apart: the
 * working folder in PHOTO IMPORT on the iMac, and the copy on the NAS. Once
 * the job is on the NAS the work happens there, so empty PHOTO IMPORT folders
 * are left out and the NAS folders (TEAMS and so on) are listed with the
 * folders inside them.
 */
export async function FoldersCard({
  job,
  firstDay,
  timeZone,
}: {
  job: { id: string; name: string; nas_folder: string | null };
  firstDay: string | null;
  timeZone: string;
}) {
  const supabase = await createClient();
  const { data: e } = await supabase.from("job_folder_evidence").select("*").eq("job_id", job.id).maybeSingle();
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const folder = job.nas_folder ?? defaultFolderName(job.name, firstDay, todayIn(timeZone));
  const parts = ((e?.import_parts ?? []) as { name: string; images: number }[]).filter((p) => p.name);
  const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("en-US");
  const nasParts = (Array.isArray(e?.nas_parts) ? (e.nas_parts as unknown as NasPart[]) : []).filter((p) => p?.name);
  const onNas = !!e?.upload_exists;
  // On the NAS, the PHOTO IMPORT folders that hold nothing say nothing.
  const importParts = onNas ? parts.filter((p) => p.images > 0) : parts;
  const files = (x: number) => `${n(x)} ${x === 1 ? "file" : "files"}`;
  const head = "pt-2 text-xs font-medium uppercase tracking-wide text-muted first:pt-0";

  return (
    <Card id="folders" title="Folders on the iMac">
      <div className="space-y-3 text-sm">
        <p>
          <span className="text-muted">Folder </span>
          <span className="font-mono text-xs">{folder}</span>
        </p>
        {e ? (
          <>
            <p className="flex flex-wrap gap-2">
              <Pill tone={e.import_done_at ? "ok" : "muted"}>{e.import_done_at ? `Import done ${stamp.format(new Date(e.import_done_at))}` : "Import not done"}</Pill>
              <Pill tone={e.upload_done_at ? "ok" : "muted"}>{e.upload_done_at ? `On the NAS ${stamp.format(new Date(e.upload_done_at))}` : "Not on the NAS yet"}</Pill>
            </p>
            <ul className="space-y-1">
              <li className={head}>On the iMac, PHOTO IMPORT</li>
              {!e.import_exists && <li className={onNas ? "text-muted" : "text-warn"}>{onNas ? "The folder is no longer in PHOTO IMPORT." : "The folder is not in PHOTO IMPORT."}</li>}
              {importParts.map((p) => (
                <li key={p.name} className="flex justify-between gap-3">
                  <span className="truncate text-muted">{p.name}</span>
                  <span className="tabular-nums">{n(p.images)} images</span>
                </li>
              ))}
              {e.import_exists && onNas && parts.length > importParts.length && (
                <li className="text-xs text-muted">
                  {importParts.length ? "The other folders here are empty." : "The folders beside the session are empty here."} The work is on the NAS.
                </li>
              )}
              {(e.import_exists || !e.nas_session_exists) && (
                <li className="flex justify-between gap-3">
                  <span className="text-muted">Capture One session</span>
                  <span>{e.session_exists ? `${n(e.session_images)} images` : "Not found"}</span>
                </li>
              )}
              <li className={head}>On the NAS, PHOTOS</li>
              {e.upload_exists === null ? (
                <li className="flex justify-between gap-3">
                  <span className="text-muted">Job folder</span>
                  <span>NAS not mounted</span>
                </li>
              ) : !e.upload_exists ? (
                <li className="flex justify-between gap-3">
                  <span className="text-muted">Job folder</span>
                  <span>Not there</span>
                </li>
              ) : !e.nas_session_exists ? (
                // No session in the NAS copy (or a helper before 1.1.0): one total for the whole folder.
                <li className="flex justify-between gap-3">
                  <span className="text-muted">Whole folder</span>
                  <span>{`${n(e.upload_images)} images${e.upload_receipt ? ", receipt" : ""}`}</span>
                </li>
              ) : (
                <>
                  <li className="flex justify-between gap-3">
                    <span className="text-muted">Session originals</span>
                    <span>{`${n(e.nas_session_images)} images`}</span>
                  </li>
                  <li className="flex justify-between gap-3">
                    <span className="text-muted">FINAL JPEGS</span>
                    <span>{`${n(e.nas_final_images)} images${e.upload_receipt ? ", receipt" : ""}`}</span>
                  </li>
                </>
              )}
              {onNas &&
                nasParts.map((p) => (
                  <li key={p.name}>
                    <div className="flex justify-between gap-3">
                      <span className="truncate text-muted">{p.name}</span>
                      <span className="tabular-nums">{files(p.files)}</span>
                    </div>
                    {(p.subs ?? []).some((x) => x.files > 0) && (
                      <p className="pl-3 text-xs text-muted">
                        {(p.subs ?? []).map((x) => `${x.name} ${n(x.files)}`).join(" · ")}
                      </p>
                    )}
                  </li>
                ))}
              {onNas && e.nas_parts === null && (
                <li className="text-xs text-muted">TEAMS and the other NAS folders are listed once the iMac helper is version 1.7.0 or later.</li>
              )}
            </ul>
            <p className="text-xs text-muted">Last report {stamp.format(new Date(e.reported_at))}. Most originals seen in the PHOTO IMPORT session: {n(e.session_images_max ?? 0)}.</p>
          </>
        ) : (
          <p className="text-muted">No report from the iMac helper for this job yet.</p>
        )}
        <FolderNameForm jobId={job.id} current={job.nas_folder} />
      </div>
    </Card>
  );
}

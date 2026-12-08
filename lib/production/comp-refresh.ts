import "server-only";

import { createCapturaClient, loadCapturaCredentials } from "@/lib/captura/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { dropMissingCompImages } from "./comp-images";
import { autoDoneLapses, fileTeams, filesOf, teamsFromGallery, type CompFile, type HelperTeamsReport } from "./comp-board";

// Server-side writes for the Teams board. Counts come from two places that
// know nothing of each other: Captura (who is on each team) and the iMac
// helper (what is in the team folders). Each updates only its own columns,
// and both file teams by name, as the folders and the composite files do.

type Admin = ReturnType<typeof createAdminClient>;
const key = (name: string) => name.trim().toLowerCase();

/** A row nobody has touched and nothing points to any more. */
function isEmpty(r: { in_captura: boolean; cutouts: number | null; files: unknown; graphic_name: string | null; sponsors: string | null; notes: string | null; done_at: string | null }) {
  return !r.in_captura && r.cutouts == null && !filesOf(r.files).length && !r.graphic_name && !r.sponsors && !r.notes && !r.done_at;
}

/** Captura counts never read, or read more than half an hour ago. */
export function countsAreStale(capturaAt: string | null) {
  return !capturaAt || Date.now() - Date.parse(capturaAt) > 30 * 60_000;
}

const ROW = "id, name, in_captura, cutouts, files, graphic_name, sponsors, notes, done_at, done_by";

/**
 * Reads the job's gallery from Captura and writes each team's counts. Returns
 * the problem in plain words when it could not, and records it on the board.
 */
export async function refreshCompCounts(companyId: string, jobId: string): Promise<string | null> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const fail = async (problem: string) => {
    await admin.from("job_comp_boards").upsert({ job_id: jobId, company_id: companyId, captura_problem: problem }, { onConflict: "job_id" });
    return problem;
  };
  const { data: job } = await admin.from("jobs").select("id, job_links(captura_gallery_id)").eq("company_id", companyId).eq("id", jobId).maybeSingle();
  if (!job) return "This job was not found.";
  const links = Array.isArray(job.job_links) ? job.job_links[0] : job.job_links;
  const galleryId = links?.captura_gallery_id;
  if (!galleryId) return fail("This job has no Captura gallery id yet. Add it under the job's links.");
  const creds = await loadCapturaCredentials(companyId);
  if (!creds) return fail("Captura is not connected (Settings, Integrations).");
  let teams;
  try {
    teams = teamsFromGallery(await createCapturaClient(creds).getGallery(galleryId));
  } catch {
    return fail("Captura did not answer. The counts shown are from the last read.");
  }

  const [{ data: before }, { data: planned }] = await Promise.all([
    admin.from("job_comp_teams").select(ROW).eq("job_id", jobId).limit(2000),
    admin.from("teams").select("name, sponsor").eq("job_id", jobId).not("sponsor", "is", null).limit(2000),
  ]);
  const had = new Map((before ?? []).map((r) => [key(r.name), r]));
  const sponsorOf = new Map((planned ?? []).map((t) => [key(t.name), t.sponsor?.trim() || null]));
  const seen = new Set<string>();
  for (const t of teams) {
    const k = key(t.name);
    seen.add(k);
    const row = had.get(k);
    const counts = { in_captura: true, captura_group: t.group || null, players: t.players, coaches: t.coaches, expected: t.expected, no_pose: t.noPose, duplicates: t.duplicates };
    if (row) await admin.from("job_comp_teams").update(counts).eq("id", row.id);
    // A sponsor captured in planning fills the field once; people's typing is never overwritten.
    else await admin.from("job_comp_teams").insert({ ...counts, company_id: companyId, job_id: jobId, name: t.name, sponsors: sponsorOf.get(k) ?? null });
  }
  for (const r of before ?? []) {
    if (seen.has(key(r.name))) continue;
    if (isEmpty({ ...r, in_captura: false })) await admin.from("job_comp_teams").delete().eq("id", r.id);
    else if (r.in_captura) await admin.from("job_comp_teams").update({ in_captura: false, players: null, coaches: null, expected: null, no_pose: [], duplicates: [] }).eq("id", r.id);
  }
  await admin.from("job_comp_boards").upsert({ job_id: jobId, company_id: companyId, captura_at: now, captura_problem: null }, { onConflict: "job_id" });
  return null;
}

/** Writes the helper's listing: cut-outs per team folder, and the composites saved under each team's name. */
export async function applyHelperTeams(admin: Admin, device: { id: string; company_id: string }, job: HelperTeamsReport["job"]) {
  const now = new Date().toISOString();
  const { data: before } = await admin.from("job_comp_teams").select(ROW).eq("job_id", job.id).limit(2000);
  const rows = new Map((before ?? []).map((r) => [key(r.name), r]));

  const cutouts = new Map((job.teams ?? []).map((t) => [key(t.name), t]));
  for (const t of job.teams ?? []) {
    if (rows.has(key(t.name))) continue;
    // A folder that matches no team known so far: shown as such until Captura names it.
    const { data: made } = await admin
      .from("job_comp_teams")
      .insert({ company_id: device.company_id, job_id: job.id, name: t.name, cutouts: t.cutouts })
      .select(ROW)
      .single();
    if (made) rows.set(key(made.name), made);
  }
  const { byTeam, unmatched } = fileTeams([...rows.values()].map((r) => r.name), job.files);
  for (const r of rows.values()) {
    const files = (byTeam.get(r.name) ?? []) as CompFile[];
    // A tick the platform made when the composite arrived goes when the composite does.
    const lapsed = autoDoneLapses({ done_at: r.done_at, done_by: r.done_by, hadFiles: filesOf(r.files).length > 0 }, files.length);
    const next = { cutouts: cutouts.get(key(r.name))?.cutouts ?? null, files, ...(lapsed ? { done_at: null } : {}) };
    if (isEmpty({ ...r, ...next })) {
      await admin.from("job_comp_teams").delete().eq("id", r.id);
      continue;
    }
    if (lapsed || next.cutouts !== r.cutouts || JSON.stringify(next.files) !== JSON.stringify(filesOf(r.files))) {
      await admin.from("job_comp_teams").update(next).eq("id", r.id);
    }
  }
  await admin
    .from("job_comp_boards")
    .upsert({ job_id: job.id, company_id: device.company_id, device_id: device.id, folder: job.folder, folder_at: now, unmatched }, { onConflict: "job_id" });
  // A composite deleted or renamed on the NAS takes its picture with it.
  await dropMissingCompImages(admin, job.id, job.files.map((f) => f.name));
  return { teams: job.teams?.length ?? 0, files: job.files.length, unmatched: unmatched.length };
}

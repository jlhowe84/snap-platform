import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { COMP_IMAGE_BUCKET, KEEP_DAYS_DEFAULT, KEEP_DAYS_SETTING, jobsToPurge, teamForFile } from "./comp-board";

// Web-size copies of finished team composites, for the Teams board (Josh,
// 2026-12-07). They are pictures of children, so: one private bucket, paths
// with no names in them, written only by the server from the iMac helper,
// handed out only by the board's own picture route to a signed-in desk person
// of the same company, and removed some days after the job closes out.

type Admin = ReturnType<typeof createAdminClient>;

/** Stores one composite's copy, replacing an earlier save of the same file. */
export async function storeCompImage(
  admin: Admin,
  device: { company_id: string },
  input: { jobId: string; name: string; savedAt: string; bytes: Uint8Array },
): Promise<{ id: string; first: boolean } | { error: string }> {
  const { data: had } = await admin.from("job_comp_images").select("id, path").eq("job_id", input.jobId).eq("name", input.name).maybeSingle();
  const id = had?.id ?? crypto.randomUUID();
  const path = had?.path ?? `${device.company_id}/${input.jobId}/${id}.jpg`;
  const { error: upError } = await admin.storage.from(COMP_IMAGE_BUCKET).upload(path, input.bytes, { contentType: "image/jpeg", upsert: true });
  if (upError) return { error: "could not store the picture" };
  const row = { id, company_id: device.company_id, job_id: input.jobId, name: input.name, path, bytes: input.bytes.length, saved_at: input.savedAt, uploaded_at: new Date().toISOString() };
  const { error } = await admin.from("job_comp_images").upsert(row, { onConflict: "job_id,name" });
  if (error) return { error: "could not record the picture" };
  return { id, first: !had };
}

/**
 * A team's composite arriving marks the team done (Josh, 2026-12-08). Only the
 * first picture of a file does it, and only for a team not yet ticked, so a
 * person's Undo is not overruled when the same file is saved again. The tick
 * carries no name, which is how the board knows the platform made it.
 */
export async function markTeamDoneForFile(admin: Admin, jobId: string, fileName: string): Promise<boolean> {
  const { data: teams } = await admin.from("job_comp_teams").select("id, name").eq("job_id", jobId).limit(2000);
  const name = teamForFile((teams ?? []).map((t) => t.name), fileName);
  const team = (teams ?? []).find((t) => t.name === name);
  if (!team) return false;
  const { data } = await admin
    .from("job_comp_teams")
    .update({ done_at: new Date().toISOString(), done_by: null })
    .eq("id", team.id)
    .is("done_at", null)
    .select("id");
  return !!data?.length;
}

async function removeRows(admin: Admin, rows: { id: string; path: string }[]) {
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    // The file first: a row with no file shows a gap, a file with no row would stay for ever.
    const { error } = await admin.storage.from(COMP_IMAGE_BUCKET).remove(part.map((r) => r.path));
    if (!error) await admin.from("job_comp_images").delete().in("id", part.map((r) => r.id));
  }
  return rows.length;
}

/** Removes the pictures of files that are no longer in the job's TEAMS/JPEG folder. */
export async function dropMissingCompImages(admin: Admin, jobId: string, namesInFolder: string[]) {
  const { data } = await admin.from("job_comp_images").select("id, path, name").eq("job_id", jobId).limit(5000);
  const keep = new Set(namesInFolder);
  return removeRows(admin, (data ?? []).filter((r) => !keep.has(r.name)));
}

/** The daily clean-up, for every company: board pictures and proof copies alike. Returns how many were removed. */
export async function purgeOldCompImages(now = new Date()): Promise<number> {
  const admin = createAdminClient();
  const [{ data: pictures }, { data: proofItems }] = await Promise.all([
    admin.from("job_comp_images").select("id, path, job_id, uploaded_at").order("uploaded_at").limit(20000),
    admin.from("comp_proof_items").select("id, path, job_id, comp_proofs(sent_at)").not("path", "is", null).limit(20000),
  ]);
  const rows = pictures ?? [];
  const copies = (proofItems ?? []).map((i) => ({ id: i.id, path: i.path as string, job_id: i.job_id, at: (i.comp_proofs as { sent_at: string } | null)?.sent_at ?? now.toISOString() }));
  if (!rows.length && !copies.length) return 0;
  // The oldest picture or proof copy of each job, for jobs that never close out.
  const oldest = new Map<string, string>();
  for (const r of [...rows.map((p) => ({ job_id: p.job_id, at: p.uploaded_at })), ...copies]) {
    const had = oldest.get(r.job_id);
    if (!had || r.at < had) oldest.set(r.job_id, r.at);
  }
  const [{ data: jobs }, { data: settings }] = await Promise.all([
    admin.from("jobs").select("id, company_id, closed_out_at").in("id", [...oldest.keys()]),
    admin.from("settings").select("company_id, value").eq("key", KEEP_DAYS_SETTING),
  ]);
  const keepOf = new Map((settings ?? []).map((s) => [s.company_id, Number(s.value)]));
  const due = new Set<string>();
  for (const companyId of new Set((jobs ?? []).map((j) => j.company_id))) {
    const keep = keepOf.get(companyId);
    const days = Number.isFinite(keep) && (keep as number) >= 1 ? (keep as number) : KEEP_DAYS_DEFAULT;
    for (const id of jobsToPurge((jobs ?? []).filter((j) => j.company_id === companyId), oldest, days, now)) due.add(id);
  }
  let removed = await removeRows(admin, rows.filter((r) => due.has(r.job_id)));
  // A proof keeps its record (who answered what); only its pictures go.
  const gone = copies.filter((c) => due.has(c.job_id));
  for (let i = 0; i < gone.length; i += 100) {
    const part = gone.slice(i, i + 100);
    const { error } = await admin.storage.from(COMP_IMAGE_BUCKET).remove(part.map((c) => c.path));
    if (!error) {
      await admin.from("comp_proof_items").update({ path: null }).in("id", part.map((c) => c.id));
      removed += part.length;
    }
  }
  return removed;
}

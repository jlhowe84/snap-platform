"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { portalJob } from "@/lib/portal/job";
import { logoObject, logoPrefix, logoUploadLink, removeLogoObject } from "@/lib/logos/files";
import { LOGO_MAX_BYTES, logoMime } from "@/lib/logos/types";

const Start = z.object({ name: z.string().min(1).max(200), size: z.number().int().positive().max(LOGO_MAX_BYTES) });

export type StartResult = { ok: true; path: string; token: string; mime: string } | { ok: false; message: string };
export type LogoState = { ok: boolean; message: string } | null;

/** The job's league, read as the signed-in person so RLS decides. */
async function leagueOf(jobId: string) {
  const ctx = await portalJob(jobId);
  if (!ctx?.canEdit) return null;
  const { data } = await ctx.supabase.from("jobs").select("org_id").eq("id", jobId).maybeSingle();
  if (!data?.org_id) return null;
  return { ...ctx, orgId: data.org_id };
}

// Step 1: check the person and the file, then hand the browser a one-time
// upload link. The file goes straight to storage.
export async function startLogoUpload(jobId: string, file: { name: string; size: number }): Promise<StartResult> {
  const ctx = await leagueOf(jobId);
  if (!ctx) return { ok: false, message: "Logo uploads are not open for this photo day." };
  const parsed = Start.safeParse(file);
  if (!parsed.success) return { ok: false, message: "That file is over 10 MB." };
  const mime = logoMime(parsed.data.name);
  if (!mime) return { ok: false, message: "We can take PNG, JPG, WebP, SVG or PDF files." };
  try {
    const link = await logoUploadLink(ctx.job.company_id, ctx.orgId, parsed.data.name);
    return { ok: true, ...link, mime };
  } catch {
    return { ok: false, message: "The upload could not start. Try again." };
  }
}

// Step 2: record what landed. The database function checks the person and
// the path again; size and type come from storage, not from the browser.
export async function finishLogoUpload(jobId: string, path: string, name: string): Promise<{ ok: boolean; message: string }> {
  const ctx = await leagueOf(jobId);
  if (!ctx) return { ok: false, message: "Logo uploads are not open for this photo day." };
  if (!path.startsWith(logoPrefix(ctx.job.company_id, ctx.orgId)) || path.includes("..")) {
    return { ok: false, message: "That upload does not belong to this league." };
  }
  const object = await logoObject(path);
  if (!object) {
    await removeLogoObject(path);
    return { ok: false, message: "The file did not arrive, or is not a logo file we can take. Try again." };
  }
  const { data: replaced, error } = await ctx.supabase.rpc("set_league_logo", {
    p_job_id: jobId,
    p_path: path,
    p_file_name: name.slice(0, 200),
    p_mime: object.mime,
    p_size: object.size,
  });
  if (error) {
    await removeLogoObject(path);
    return { ok: false, message: "The logo could not be saved. Try again." };
  }
  if (replaced) await removeLogoObject(replaced).catch(() => undefined);
  revalidatePath(`/portal/${jobId}`);
  revalidatePath(`/portal/${jobId}/logo`);
  return { ok: true, message: "Received. Thank you." };
}

/** "Yes, this is still our logo." */
export async function confirmLogo(jobId: string): Promise<LogoState> {
  const ctx = await leagueOf(jobId);
  if (!ctx) return { ok: false, message: "This step is not open for this photo day." };
  const { error } = await ctx.supabase.rpc("confirm_league_logo", { p_job_id: jobId });
  if (error) return { ok: false, message: "That could not be saved. Try again." };
  revalidatePath(`/portal/${jobId}`);
  revalidatePath(`/portal/${jobId}/logo`);
  return { ok: true, message: "Thank you. We will keep using this logo." };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { logoObject, logoPrefix, logoUploadLink, removeLogoObject } from "@/lib/logos/files";
import { LOGO_MAX_BYTES, logoMime } from "@/lib/logos/types";

// The office puts a league's logo on file. The league is still asked in its
// portal whether it is the one to use; an office upload is not a confirmation.

const Start = z.object({ orgId: z.uuid(), name: z.string().min(1).max(200), size: z.number().int().positive().max(LOGO_MAX_BYTES) });

export type OfficeStart = { ok: true; path: string; token: string; mime: string } | { ok: false; message: string };

/** The league, read as the signed-in person so RLS decides. */
async function league(orgId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(orgId).success) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("id, company_id").eq("id", orgId).maybeSingle();
  return data ? { supabase, org: data } : null;
}

export async function startOfficeLogoUpload(orgId: string, file: { name: string; size: number }): Promise<OfficeStart> {
  const parsed = Start.safeParse({ orgId, ...file });
  if (!parsed.success) return { ok: false, message: "That file is over 10 MB." };
  const ctx = await league(orgId);
  if (!ctx) return { ok: false, message: "That league could not be found." };
  const mime = logoMime(parsed.data.name);
  if (!mime) return { ok: false, message: "Use a PNG, JPG, WebP, SVG or PDF file." };
  try {
    const link = await logoUploadLink(ctx.org.company_id, ctx.org.id, parsed.data.name);
    return { ok: true, ...link, mime };
  } catch {
    return { ok: false, message: "The upload could not start. Try again." };
  }
}

export async function finishOfficeLogoUpload(orgId: string, path: string, name: string): Promise<{ ok: boolean; message: string }> {
  const ctx = await league(orgId);
  if (!ctx) return { ok: false, message: "That league could not be found." };
  if (typeof path !== "string" || !path.startsWith(logoPrefix(ctx.org.company_id, ctx.org.id)) || path.includes("..")) {
    return { ok: false, message: "That upload does not belong to this league." };
  }
  const object = await logoObject(path);
  if (!object) {
    await removeLogoObject(path);
    return { ok: false, message: "The file did not arrive, or is not a logo file. Try again." };
  }
  const { data: replaced, error } = await ctx.supabase.rpc("set_league_logo_office", {
    p_org_id: ctx.org.id,
    p_path: path,
    p_file_name: String(name).slice(0, 200),
    p_mime: object.mime,
    p_size: object.size,
  });
  if (error) {
    await removeLogoObject(path);
    return { ok: false, message: "The logo could not be saved. Try again." };
  }
  if (replaced) await removeLogoObject(replaced).catch(() => undefined);
  revalidatePath("/leagues");
  revalidatePath(`/leagues/${ctx.org.id}`);
  revalidatePath("/jobs/[id]", "page");
  return { ok: true, message: "Saved." };
}

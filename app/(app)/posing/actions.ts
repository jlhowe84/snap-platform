"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { posingObject, posingPrefix, posingUploadLink, removePosingObjects } from "@/lib/posing/files";
import { GalleryForm, POSING_MAX_BYTES, SampleForm, posingMime } from "@/lib/posing/types";

// The office keeps the posing galleries. Every row is written as the
// signed-in person, so RLS has the last word; only the picture files go
// through the server, which hands out one-time upload links.

export type PosingState = { ok: boolean; message: string } | null;

const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
const GALLERY_PROBLEM = "A gallery needs a name, up to 80 letters.";

function refresh(galleryId?: string) {
  revalidatePath("/posing");
  if (galleryId) revalidatePath(`/posing/${galleryId}`);
  revalidatePath("/jobs/[id]", "page");
  revalidatePath("/field/[dayId]", "page");
}

/** The gallery, read as the signed-in office person so RLS decides. */
async function gallery(galleryId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(galleryId).success) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("posing_galleries").select("id, company_id").eq("id", galleryId).maybeSingle();
  return data ? { supabase, gallery: data } : null;
}

export async function addGallery(_prev: PosingState, form: FormData): Promise<PosingState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const parsed = GalleryForm.safeParse({ ...fields(form), active: true });
  if (!parsed.success) return { ok: false, message: GALLERY_PROBLEM };
  const supabase = await createClient();
  // With no sports typed, the gallery is the default for the sport it is named after.
  const sports = parsed.data.sports.length ? parsed.data.sports : [parsed.data.name];
  const { data, error } = await supabase
    .from("posing_galleries")
    .insert({ company_id: viewer.companyId, name: parsed.data.name, sports })
    .select("id")
    .maybeSingle();
  if (error?.code === "23505") return { ok: false, message: "There is already a gallery with that name." };
  if (error || !data) return { ok: false, message: "The gallery could not be added." };
  refresh();
  redirect(`/posing/${data.id}`);
}

export async function saveGallery(galleryId: string, _prev: PosingState, form: FormData): Promise<PosingState> {
  const ctx = await gallery(galleryId);
  if (!ctx) return { ok: false, message: "That gallery could not be found." };
  const parsed = GalleryForm.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: GALLERY_PROBLEM };
  const { data, error } = await ctx.supabase.from("posing_galleries").update(parsed.data).eq("id", galleryId).select("id");
  if (error?.code === "23505") return { ok: false, message: "There is already a gallery with that name." };
  if (error || !data?.length) return { ok: false, message: "The gallery could not be saved." };
  refresh(galleryId);
  return { ok: true, message: "Saved." };
}

export async function removeGallery(galleryId: string) {
  const ctx = await gallery(galleryId);
  if (!ctx) return;
  const { data: samples } = await ctx.supabase.from("posing_samples").select("storage_path").eq("gallery_id", galleryId);
  const { data, error } = await ctx.supabase.from("posing_galleries").delete().eq("id", galleryId).select("id");
  if (error || !data?.length) return;
  await removePosingObjects((samples ?? []).map((s) => s.storage_path)).catch(() => undefined);
  refresh();
  redirect("/posing");
}

export type UploadStart = { ok: true; path: string; token: string } | { ok: false; message: string };

const Start = z.object({ name: z.string().min(1).max(300), size: z.number().int().positive().max(POSING_MAX_BYTES), mime: z.string() });

/** A one-time link for one picture. `mime` is what the browser will send after shrinking it. */
export async function startSampleUpload(galleryId: string, file: { name: string; size: number; mime: string }): Promise<UploadStart> {
  const parsed = Start.safeParse(file);
  if (!parsed.success) return { ok: false, message: "That picture is over 10 MB." };
  const fromName = posingMime(parsed.data.name);
  if (!fromName) return { ok: false, message: "Use a JPG, PNG or WebP picture." };
  const ctx = await gallery(galleryId);
  if (!ctx) return { ok: false, message: "That gallery could not be found." };
  const mime = parsed.data.mime === "image/jpeg" ? "image/jpeg" : fromName;
  try {
    return { ok: true, ...(await posingUploadLink(ctx.gallery.company_id, ctx.gallery.id, mime)) };
  } catch {
    return { ok: false, message: "The upload could not start. Try again." };
  }
}

/** Records an uploaded picture: on an existing sample (taking the old picture's place) or as a new one at the end. */
export async function finishSampleUpload(galleryId: string, path: string, sampleId: string | null): Promise<{ ok: boolean; message: string }> {
  const ctx = await gallery(galleryId);
  if (!ctx) return { ok: false, message: "That gallery could not be found." };
  if (typeof path !== "string" || !path.startsWith(posingPrefix(ctx.gallery.company_id, ctx.gallery.id)) || path.includes("..")) {
    return { ok: false, message: "That upload does not belong to this gallery." };
  }
  const object = await posingObject(path);
  if (!object) {
    await removePosingObjects([path]).catch(() => undefined);
    return { ok: false, message: "The picture did not arrive, or is not a picture. Try again." };
  }
  const picture = { storage_path: path, mime_type: object.mime, size_bytes: object.size };

  if (sampleId) {
    if (!z.uuid().safeParse(sampleId).success) return { ok: false, message: "That sample could not be found." };
    const { data: old } = await ctx.supabase.from("posing_samples").select("storage_path").eq("id", sampleId).eq("gallery_id", galleryId).maybeSingle();
    const { data, error } = await ctx.supabase.from("posing_samples").update(picture).eq("id", sampleId).eq("gallery_id", galleryId).select("id");
    if (error || !data?.length) {
      await removePosingObjects([path]).catch(() => undefined);
      return { ok: false, message: "The picture could not be saved. Try again." };
    }
    if (old?.storage_path && old.storage_path !== path) await removePosingObjects([old.storage_path]).catch(() => undefined);
  } else {
    const { data: last } = await ctx.supabase
      .from("posing_samples").select("position").eq("gallery_id", galleryId).order("position", { ascending: false }).limit(1).maybeSingle();
    const { error } = await ctx.supabase.from("posing_samples").insert({
      company_id: ctx.gallery.company_id,
      gallery_id: galleryId,
      position: (last?.position ?? 0) + 1,
      ...picture,
    });
    if (error) {
      await removePosingObjects([path]).catch(() => undefined);
      return { ok: false, message: "The picture could not be saved. Try again." };
    }
  }
  refresh(galleryId);
  return { ok: true, message: "Picture saved." };
}

export async function saveSample(sampleId: string, _prev: PosingState, form: FormData): Promise<PosingState> {
  await requireStaff(OFFICE_ROLES);
  const parsed = SampleForm.safeParse(fields(form));
  if (!z.uuid().safeParse(sampleId).success || !parsed.success) {
    return { ok: false, message: "A title can be up to 80 letters and a description up to 1,000." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("posing_samples").update(parsed.data).eq("id", sampleId).select("gallery_id");
  if (error || !data?.length) return { ok: false, message: "The sample could not be saved." };
  refresh(data[0].gallery_id);
  return { ok: true, message: "Saved." };
}

export async function removeSample(sampleId: string) {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(sampleId).success) return;
  const supabase = await createClient();
  const { data, error } = await supabase.from("posing_samples").delete().eq("id", sampleId).select("gallery_id, storage_path");
  if (error || !data?.length) return;
  await removePosingObjects([data[0].storage_path]).catch(() => undefined);
  refresh(data[0].gallery_id);
}

export async function moveSample(sampleId: string, direction: "up" | "down") {
  await requireStaff(OFFICE_ROLES);
  if (!z.uuid().safeParse(sampleId).success || !["up", "down"].includes(direction)) return;
  const supabase = await createClient();
  const { data: sample } = await supabase.from("posing_samples").select("id, gallery_id").eq("id", sampleId).maybeSingle();
  if (!sample) return;
  const { data: all } = await supabase
    .from("posing_samples").select("id, position").eq("gallery_id", sample.gallery_id).order("position").order("created_at").order("id");
  const ordered = all ?? [];
  const i = ordered.findIndex((s) => s.id === sampleId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ordered.length) return;
  // Renumber the whole list 1..n with the two swapped, so equal positions cannot leave a move with no effect.
  [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  for (const [n, s] of ordered.entries()) {
    if (s.position !== n + 1) await supabase.from("posing_samples").update({ position: n + 1 }).eq("id", s.id);
  }
  refresh(sample.gallery_id);
}

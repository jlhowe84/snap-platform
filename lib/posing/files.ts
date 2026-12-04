import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { POSING_BUCKET, POSING_MAX_BYTES, POSING_MIMES } from "./types";

// The bucket is private with no policies. Every link below is made by the
// server after the caller has passed an RLS read (or the field view's own
// check) as the signed-in person.

export function posingPrefix(companyId: string, galleryId: string) {
  return `${companyId}/${galleryId}/`;
}

/** A one-time link the browser uploads one picture to. */
export async function posingUploadLink(companyId: string, galleryId: string, mime: string) {
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${posingPrefix(companyId, galleryId)}${randomUUID()}.${ext}`;
  const { data, error } = await createAdminClient().storage.from(POSING_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("could not start the upload");
  return { path, token: data.token };
}

/** What actually landed in the bucket, so the row records the truth. */
export async function posingObject(path: string): Promise<{ size: number; mime: string } | null> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await createAdminClient()
    .storage.from(POSING_BUCKET)
    .list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 5 });
  if (error) return null;
  const hit = data?.find((o) => o.name === path.slice(slash + 1));
  const size = Number(hit?.metadata?.size);
  const mime = String(hit?.metadata?.mimetype ?? "");
  if (!hit || !Number.isFinite(size) || size <= 0 || size > POSING_MAX_BYTES || !POSING_MIMES.includes(mime)) return null;
  return { size, mime };
}

export async function removePosingObjects(paths: (string | null | undefined)[]) {
  const real = paths.filter((p): p is string => !!p);
  if (real.length) await createAdminClient().storage.from(POSING_BUCKET).remove(real);
}

/**
 * Picture links for many samples at once, keyed by path. They last six hours:
 * the crew keep the day page open through a shoot.
 */
export async function posingUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const real = [...new Set(paths.filter((p): p is string => !!p))];
  if (!real.length) return out;
  const { data } = await createAdminClient().storage.from(POSING_BUCKET).createSignedUrls(real, 6 * 60 * 60);
  for (const row of data ?? []) if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
  return out;
}

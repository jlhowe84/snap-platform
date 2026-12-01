import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "./types";

export const LOGO_BUCKET = "league-logos";

// The bucket is private with no policies. Every link below is made by the
// server after the caller has passed an RLS read as the signed-in person, and
// the row itself is written only by set_league_logo() in the database.

export function logoPrefix(companyId: string, orgId: string) {
  return `${companyId}/${orgId}/`;
}

function safeName(name: string) {
  const cleaned = name.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(-80);
  return cleaned || "logo";
}

/** A one-time link the browser uploads one file to. */
export async function logoUploadLink(companyId: string, orgId: string, fileName: string) {
  const path = `${logoPrefix(companyId, orgId)}${randomUUID()}-${safeName(fileName)}`;
  const { data, error } = await createAdminClient().storage.from(LOGO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("could not start the upload");
  return { path, token: data.token };
}

/** What actually landed in the bucket, so the row records the truth. */
export async function logoObject(path: string): Promise<{ size: number; mime: string } | null> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await createAdminClient()
    .storage.from(LOGO_BUCKET)
    .list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 5 });
  if (error) return null;
  const hit = data?.find((o) => o.name === path.slice(slash + 1));
  const size = Number(hit?.metadata?.size);
  const mime = String(hit?.metadata?.mimetype ?? "");
  if (!hit || !Number.isFinite(size) || size <= 0 || size > LOGO_MAX_BYTES || !(mime in LOGO_TYPES)) return null;
  return { size, mime };
}

export async function removeLogoObject(path: string) {
  await createAdminClient().storage.from(LOGO_BUCKET).remove([path]);
}

/**
 * A five-minute link to the logo, for someone who has already passed an RLS
 * read of its row. Always a download: an SVG is never opened as a page.
 */
export async function logoUrl(path: string, fileName: string): Promise<string | null> {
  const { data, error } = await createAdminClient().storage.from(LOGO_BUCKET).createSignedUrl(path, 300, { download: fileName });
  if (error || !data) return null;
  return data.signedUrl;
}

/** Five-minute picture links for many logos at once, keyed by path. For lists the office sees. */
export async function logoThumbUrls(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const { data } = await createAdminClient().storage.from(LOGO_BUCKET).createSignedUrls(paths, 300, { download: true });
  for (const row of data ?? []) if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
  return out;
}

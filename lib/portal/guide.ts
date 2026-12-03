import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeFilename, type MailAttachment } from "@/lib/mail/mime";
import { GUIDE_BUCKET, GUIDE_KINDS, GUIDE_MAX_BYTES, guideDisplayName, isGuideName, type GuideKind } from "./guide-types";

// Each guide is one PDF for the company, kept in a private bucket with no
// policies. Owner and admin upload it from Settings, Messages; the server
// reads it back when a portal invite is sent. The newest file in a guide's
// folder is the guide, and older ones are removed when a new one lands.

function folder(companyId: string, kind: GuideKind) {
  return `${companyId}/${kind}-guide`;
}

export type PortalGuide = { kind: GuideKind; path: string; name: string; size: number; uploadedAt: string | null };

/** One of the company's guides, or null when it has not been uploaded. */
export async function portalGuide(companyId: string, kind: GuideKind): Promise<PortalGuide | null> {
  const { data, error } = await createAdminClient().storage.from(GUIDE_BUCKET).list(folder(companyId, kind), { limit: 20 });
  if (error || !data) return null;
  const files = data
    .filter((o) => isGuideName(o.name) && Number(o.metadata?.size) > 0)
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  const newest = files[0];
  if (!newest) return null;
  return { kind, path: `${folder(companyId, kind)}/${newest.name}`, name: guideDisplayName(newest.name), size: Number(newest.metadata?.size), uploadedAt: newest.created_at ?? null };
}

/** A one-time link the browser uploads the PDF to. */
export async function guideUploadLink(companyId: string, kind: GuideKind, fileName: string) {
  if (!isGuideName(fileName)) throw new Error("type");
  const path = `${folder(companyId, kind)}/${randomUUID()}-${safeFilename(fileName).replace(/ /g, "-")}`;
  const { data, error } = await createAdminClient().storage.from(GUIDE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("could not start the upload");
  return { path, token: data.token };
}

/** After an upload: checks the file landed and is the right size, then clears the older ones. */
export async function settleGuide(companyId: string, kind: GuideKind, path: string): Promise<boolean> {
  const prefix = `${folder(companyId, kind)}/`;
  if (!path.startsWith(prefix) || !/^[A-Za-z0-9._-]+$/.test(path.slice(prefix.length))) return false;
  const admin = createAdminClient();
  const { data } = await admin.storage.from(GUIDE_BUCKET).list(folder(companyId, kind), { limit: 20 });
  const name = path.slice(prefix.length);
  const hit = data?.find((o) => o.name === name);
  const size = Number(hit?.metadata?.size);
  if (!hit || !Number.isFinite(size) || size <= 0 || size > GUIDE_MAX_BYTES || hit.metadata?.mimetype !== "application/pdf") {
    await admin.storage.from(GUIDE_BUCKET).remove([path]);
    return false;
  }
  const older = (data ?? []).filter((o) => o.name !== name).map((o) => `${prefix}${o.name}`);
  if (older.length) await admin.storage.from(GUIDE_BUCKET).remove(older);
  return true;
}

export async function removeGuide(companyId: string, kind: GuideKind) {
  const admin = createAdminClient();
  const { data } = await admin.storage.from(GUIDE_BUCKET).list(folder(companyId, kind), { limit: 20 });
  const all = (data ?? []).map((o) => `${folder(companyId, kind)}/${o.name}`);
  if (all.length) await admin.storage.from(GUIDE_BUCKET).remove(all);
}

/** A five-minute link to read the guide, for staff who are already signed in. */
export async function guideUrl(guide: PortalGuide): Promise<string | null> {
  const { data, error } = await createAdminClient().storage.from(GUIDE_BUCKET).createSignedUrl(guide.path, 300, { download: guide.name });
  if (error || !data) return null;
  return data.signedUrl;
}

/** The guide as a file for an email, or null when there is none or it cannot be read. */
export async function guideAttachment(companyId: string, kind: GuideKind): Promise<MailAttachment | null> {
  const guide = await portalGuide(companyId, kind);
  if (!guide || guide.size > GUIDE_MAX_BYTES) return null;
  const { data, error } = await createAdminClient().storage.from(GUIDE_BUCKET).download(guide.path);
  if (error || !data) return null;
  const content = new Uint8Array(await data.arrayBuffer());
  if (content.byteLength === 0) return null;
  return { filename: safeFilename(guide.name), contentType: "application/pdf", content };
}

/** Every guide the company has on file, in the order they are listed. */
export async function portalGuides(companyId: string): Promise<PortalGuide[]> {
  const found = await Promise.all(GUIDE_KINDS.map((kind) => portalGuide(companyId, kind)));
  return found.filter((g): g is PortalGuide => g !== null);
}

import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MailAttachment } from "@/lib/mail/mime";
import { safeFilename } from "@/lib/mail/mime";
import { OUTBOX_MAX_BYTES, OUTBOX_MAX_FILES, outboxMime } from "./outbox-types";

export const OUTBOX_BUCKET = "support-outbox";

// Where a file waits between the browser and the email it goes out on. The
// bucket is private with no policies: the server hands the browser a one-time
// upload link, and reads the file back itself when the email is sent. Every
// path starts with the company and the person, and nobody can name a path
// outside their own. A file is removed once its email has left; anything
// older than a day is cleared the next time the person attaches something.

export function outboxPrefix(companyId: string, userId: string) {
  return `${companyId}/${userId}/`;
}

/** A one-time link the browser uploads one file to. */
export async function outboxUploadLink(companyId: string, userId: string, fileName: string) {
  const mime = outboxMime(fileName);
  if (!mime) throw new Error("type");
  const admin = createAdminClient();
  void clearOld(companyId, userId);
  const path = `${outboxPrefix(companyId, userId)}${randomUUID()}-${safeFilename(fileName).replace(/ /g, "-")}`;
  const { data, error } = await admin.storage.from(OUTBOX_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("could not start the upload");
  return { path, token: data.token, mime };
}

async function clearOld(companyId: string, userId: string) {
  try {
    const admin = createAdminClient();
    const folder = outboxPrefix(companyId, userId).slice(0, -1);
    const { data } = await admin.storage.from(OUTBOX_BUCKET).list(folder, { limit: 100 });
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const old = (data ?? []).filter((o) => o.created_at && Date.parse(o.created_at) < cutoff).map((o) => `${folder}/${o.name}`);
    if (old.length) await admin.storage.from(OUTBOX_BUCKET).remove(old);
  } catch {
    // Clearing is housekeeping; an upload never fails because of it.
  }
}

/** Whether a path is one this person could have been given. */
export function ownsOutboxPath(companyId: string, userId: string, path: string) {
  const prefix = outboxPrefix(companyId, userId);
  return path.startsWith(prefix) && /^[A-Za-z0-9._-]+$/.test(path.slice(prefix.length));
}

export async function removeOutboxFiles(companyId: string, userId: string, paths: string[]) {
  const mine = paths.filter((p) => ownsOutboxPath(companyId, userId, p));
  if (mine.length) await createAdminClient().storage.from(OUTBOX_BUCKET).remove(mine);
}

export type OutboxLoad = { ok: true; files: MailAttachment[] } | { ok: false; message: string };

/**
 * Reads the person's waiting files for one email. `named` is what the form
 * says each file is called; the content type comes from that name's ending,
 * never from the browser.
 */
export async function loadOutboxFiles(companyId: string, userId: string, named: { path: string; name: string }[]): Promise<OutboxLoad> {
  if (named.length === 0) return { ok: true, files: [] };
  if (named.length > OUTBOX_MAX_FILES) return { ok: false, message: `Attach ${OUTBOX_MAX_FILES} files at most.` };
  const files: MailAttachment[] = [];
  let total = 0;
  for (const f of named) {
    const mime = outboxMime(f.name);
    if (!ownsOutboxPath(companyId, userId, f.path) || !mime) return { ok: false, message: "One of the attached files cannot be sent. Remove it and attach it again." };
    const { data, error } = await createAdminClient().storage.from(OUTBOX_BUCKET).download(f.path);
    if (error || !data) return { ok: false, message: "An attached file is no longer here. Remove it and attach it again." };
    const content = new Uint8Array(await data.arrayBuffer());
    total += content.byteLength;
    if (content.byteLength === 0 || total > OUTBOX_MAX_BYTES) return { ok: false, message: "The attachments are over 10 MB together." };
    files.push({ filename: safeFilename(f.name), contentType: mime, content });
  }
  return { ok: true, files };
}

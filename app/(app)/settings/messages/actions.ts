"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { messageDef, settingKeyOf, templateProblem } from "@/lib/messages/catalog";
import { textProblem } from "@/lib/messages/texts";

export type MessageState = { ok: boolean; message: string } | null;

// Owner and admin change the wording of an email the platform writes. Each
// message is one settings row, written as the signed-in person, so RLS has
// the last word. Only messages in the catalog can be saved, and only with
// fields that message has. Who a message goes to is not set here.
async function write(key: string, value: { subject: string; body: string } | { body: string } | Record<string, never>): Promise<boolean> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const def = messageDef(key);
  if (!def || !viewer.companyId) return false;
  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .upsert({ company_id: viewer.companyId, key: settingKeyOf(def), value, updated_by: viewer.id }, { onConflict: "company_id,key" });
  revalidatePath("/settings/messages");
  revalidatePath(`/settings/messages/${key}`);
  return !error;
}

export async function saveMessage(key: string, _prev: MessageState, form: FormData): Promise<MessageState> {
  const def = messageDef(key);
  if (!def) return { ok: false, message: "That message was not found." };
  if (def.channel === "text") return saveText(key, form);
  const subject = String(form.get("subject") ?? "").trim();
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  const problem = templateProblem(def, subject, body);
  if (problem) return { ok: false, message: problem };
  if (!(await write(key, { subject, body }))) return { ok: false, message: "The wording could not be saved." };
  return { ok: true, message: "Saved. The next one that goes out uses this wording." };
}

// A crew text has no subject, and only its middle is saved: the company's
// name in front and how to stop at the end are added when it is written.
async function saveText(key: string, form: FormData): Promise<MessageState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const def = messageDef(key)!;
  const body = String(form.get("body") ?? "").replace(/\s+/g, " ").trim();
  const problem = textProblem(def, viewer.companyName, body);
  if (problem) return { ok: false, message: problem };
  if (!(await write(key, { body }))) return { ok: false, message: "The wording could not be saved." };
  return { ok: true, message: "Saved. The next text that goes out uses this wording." };
}

/** Back to the wording the platform started with. */
export async function resetMessage(key: string): Promise<MessageState> {
  if (!messageDef(key)) return { ok: false, message: "That message was not found." };
  if (!(await write(key, {}))) return { ok: false, message: "The wording could not be reset." };
  return { ok: true, message: "Back to the original wording." };
}

// The coordinator guides: PDFs the company uploads, sent with every portal
// invite. Owner and admin only. The browser uploads straight to a one-time link.

export type GuideStart = { ok: true; path: string; token: string } | { ok: false; message: string };

export async function startGuideUpload(kind: string, file: { name: string; size: number }): Promise<GuideStart> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { GUIDE_MAX_BYTES, isGuideKind, isGuideName } = await import("@/lib/portal/guide-types");
  if (!isGuideKind(kind)) return { ok: false, message: "That guide was not found." };
  const parsed = z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().positive().max(GUIDE_MAX_BYTES) }).safeParse(file);
  if (!parsed.success) return { ok: false, message: "That file is empty or over 5 MB." };
  if (!isGuideName(parsed.data.name)) return { ok: false, message: "The guide has to be a PDF." };
  try {
    const { guideUploadLink } = await import("@/lib/portal/guide");
    return { ok: true, ...(await guideUploadLink(viewer.companyId, kind, parsed.data.name)) };
  } catch {
    return { ok: false, message: "The upload could not start. Try again." };
  }
}

export async function finishGuideUpload(kind: string, path: string): Promise<MessageState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { isGuideKind } = await import("@/lib/portal/guide-types");
  if (!isGuideKind(kind) || typeof path !== "string" || path.length > 400) return { ok: false, message: "The upload did not arrive. Try again." };
  const { settleGuide } = await import("@/lib/portal/guide");
  const ok = await settleGuide(viewer.companyId, kind, path);
  revalidatePath("/settings/messages");
  return ok
    ? { ok: true, message: "Saved. Portal invites and reminders now carry this guide." }
    : { ok: false, message: "That file could not be used. It has to be a PDF of 5 MB or less." };
}

export async function removePortalGuide(kind: string): Promise<MessageState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { isGuideKind } = await import("@/lib/portal/guide-types");
  if (!isGuideKind(kind)) return { ok: false, message: "That guide was not found." };
  const { removeGuide } = await import("@/lib/portal/guide");
  await removeGuide(viewer.companyId, kind);
  revalidatePath("/settings/messages");
  return { ok: true, message: "Removed. Portal invites go out without it." };
}

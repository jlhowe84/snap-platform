"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff, ADMIN_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { chaseOrderProblem, EDITABLE_KEYS } from "@/lib/settings/editable";

const InviteSchema = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  roles: z.array(z.enum(["admin", "office", "support", "crew"])).min(1),
});

export type InviteState = { ok: boolean; message: string } | null;

// Admins invite staff. The database refuses an admin granting owner or admin,
// so this form only offers the roles an admin may give.
export async function inviteStaff(_prev: InviteState, form: FormData): Promise<InviteState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const parsed = InviteSchema.safeParse({ email: form.get("email"), roles: form.getAll("roles") });
  if (!parsed.success) return { ok: false, message: "Enter an email and pick at least one role." };

  const supabase = await createClient();
  const { error } = await supabase.from("staff_invites").insert({
    company_id: viewer.companyId,
    email: parsed.data.email,
    roles: parsed.data.roles,
    invited_by: viewer.id,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/settings");
  return { ok: true, message: `Invited ${parsed.data.email}. They can sign in with Google now.` };
}

// Owner and admin change the roles a team member holds. The rows are written
// as the signed-in person, so RLS has the last word on who may grant what.
export async function saveRoles(profileId: string, _prev: InviteState, form: FormData): Promise<InviteState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId || !z.uuid().safeParse(profileId).success) return { ok: false, message: "That person was not found." };
  const { roleChange } = await import("@/lib/team/roles");
  const supabase = await createClient();
  const { data: rows } = await supabase.from("profile_roles").select("role").eq("profile_id", profileId).eq("company_id", viewer.companyId);
  const current = (rows ?? []).map((r) => r.role);
  if (!current.some((r) => r !== "coordinator")) return { ok: false, message: "That person was not found." };
  const change = roleChange({ viewerRoles: viewer.roles, self: profileId === viewer.id, current, wanted: form.getAll("roles").map(String) });
  if ("problem" in change) return { ok: false, message: change.problem };
  if (!change.add.length && !change.remove.length) return { ok: true, message: "Nothing changed." };

  // Add before removing, so a failure never leaves the person with less than they had.
  if (change.add.length) {
    const { error } = await supabase
      .from("profile_roles")
      .insert(change.add.map((role) => ({ profile_id: profileId, company_id: viewer.companyId!, role, granted_by: viewer.id })));
    if (error) return { ok: false, message: "The roles could not be saved." };
  }
  if (change.remove.length) {
    const { error } = await supabase.from("profile_roles").delete().eq("profile_id", profileId).eq("company_id", viewer.companyId).in("role", change.remove);
    if (error) return { ok: false, message: "The new roles were added, but the old ones could not be removed." };
  }
  revalidatePath("/settings");
  return { ok: true, message: "Roles saved." };
}

export type CapturaTestState ={ ok: boolean; message: string } | null;

// One read-only call to Captura (the first gallery in the account) to prove
// the stored credentials work. Records the outcome on integration_status.
// Never prints credentials; errors carry only the HTTP status.
export async function testCapturaConnection(): Promise<CapturaTestState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { loadCapturaCredentials, createCapturaClient } = await import("@/lib/captura/client");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const admin = createAdminClient();
  const now = new Date().toISOString();

  let result: CapturaTestState;
  try {
    const creds = await loadCapturaCredentials(viewer.companyId);
    if (!creds) {
      result = { ok: false, message: "No Captura credentials are stored yet." };
    } else {
      const page = await createCapturaClient(creds).listGalleries({ start: 1, end: 1 });
      const count = Array.isArray(page) ? page.length : Array.isArray((page as { data?: unknown[] })?.data) ? (page as { data: unknown[] }).data.length : null;
      await admin.from("integration_status").upsert({
        company_id: viewer.companyId,
        integration: "captura",
        enabled: true,
        last_success_at: now,
        last_error: null,
        details: { test: "list galleries", returned: count },
      });
      result = { ok: true, message: "Captura answered. The connection works (read-only)." };
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    await admin.from("integration_status").upsert({
      company_id: viewer.companyId,
      integration: "captura",
      last_error_at: now,
      last_error: message,
    });
    result = { ok: false, message };
  }
  revalidatePath("/settings");
  return result;
}

export type GmailTestState = { ok: boolean; message: string } | null;

// Signs in as each allowed mailbox and reads its profile (address and message
// count, no message content). Records the outcome on integration_status.
export async function testGmailConnection(): Promise<GmailTestState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { loadServiceAccount, allowedMailboxes, createGmailClient } = await import("@/lib/gmail/client");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const admin = createAdminClient();
  const now = new Date().toISOString();

  let result: GmailTestState;
  try {
    const sa = await loadServiceAccount(viewer.companyId);
    const { data: rows } = await admin
      .from("settings")
      .select("key, value")
      .eq("company_id", viewer.companyId)
      .eq("key", "mail.mailboxes");
    const boxes = allowedMailboxes(rows ?? []);
    if (!sa) {
      result = { ok: false, message: "No Workspace key is stored yet." };
    } else if (!boxes.length) {
      result = { ok: false, message: "No mailboxes are listed in mail.mailboxes." };
    } else {
      const seen: string[] = [];
      for (const box of boxes) {
        const p = await createGmailClient(sa, box, boxes).profile();
        seen.push(`${p.emailAddress} (${p.messagesTotal.toLocaleString("en-US")} messages)`);
      }
      await admin.from("integration_status").upsert({
        company_id: viewer.companyId,
        integration: "gmail",
        enabled: true,
        last_success_at: now,
        last_error: null,
        details: { test: "profile", mailboxes: boxes.length },
      });
      result = { ok: true, message: `Gmail answered for ${seen.join(", ")}. Read-only check.` };
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    await admin.from("integration_status").upsert({
      company_id: viewer.companyId,
      integration: "gmail",
      last_error_at: now,
      last_error: message,
    });
    result = { ok: false, message };
  }
  revalidatePath("/settings");
  return result;
}

export type SettingsState = { ok: boolean; message: string } | null;

// Owner and admin change the numbers the platform plans by. Only the keys in
// lib/settings/editable.ts are accepted, each inside its own range; the row is
// written as the signed-in person, so RLS has the last word.
export async function saveCompanySettings(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const values: Record<string, number> = {};
  for (const [key, spec] of EDITABLE_KEYS) {
    const n = z.coerce.number().int().min(spec.min).max(spec.max).safeParse(form.get(key));
    if (!n.success) return { ok: false, message: `${spec.label} must be a whole number from ${spec.min} to ${spec.max}.` };
    values[key] = n.data;
  }
  const problem = chaseOrderProblem(values);
  if (problem) return { ok: false, message: problem };

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .upsert(Object.entries(values).map(([key, value]) => ({ company_id: viewer.companyId!, key, value })), { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The settings could not be saved." };
  revalidatePath("/settings");
  return { ok: true, message: "Saved." };
}

export type DriveState = { ok: boolean; message: string } | null;

// The Drive folder the lab's invoice PDFs are filed in. An owner or admin
// pastes the folder's link; only its id is kept. The row is written as the
// signed-in person, so RLS has the last word.
export async function saveInvoiceFolder(_prev: DriveState, form: FormData): Promise<DriveState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { folderIdFrom } = await import("@/lib/drive/client");
  const id = folderIdFrom(String(form.get("folder") ?? ""));
  if (!id) return { ok: false, message: "Paste the folder's link from Google Drive." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .upsert({ company_id: viewer.companyId, key: "lab.invoice_drive_folder", value: id }, { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The folder could not be saved." };
  revalidatePath("/settings");
  return { ok: true, message: "Saved. Use the test to make sure the platform can add files there." };
}

// Reads the shared folder's name and whether files may be added. Nothing is
// written to Drive and no file is opened.
export async function testDriveFolder(): Promise<DriveState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { loadServiceAccount } = await import("@/lib/gmail/client");
  const { createDriveClient, driveProblem, folderIdFrom } = await import("@/lib/drive/client");
  const supabase = await createClient();
  const { data: row } = await supabase.from("settings").select("value").eq("key", "lab.invoice_drive_folder").maybeSingle();
  const id = typeof row?.value === "string" ? folderIdFrom(row.value) : null;
  if (!id) return { ok: false, message: "Save the folder's link first." };
  try {
    const sa = await loadServiceAccount(viewer.companyId!);
    if (!sa) return { ok: false, message: "No Workspace key is stored yet." };
    const folder = await createDriveClient(sa, id).root();
    if (folder.mimeType !== "application/vnd.google-apps.folder") return { ok: false, message: "That link is a file, not a folder." };
    if (folder.capabilities?.canAddChildren === false) {
      return { ok: false, message: `The platform can see "${folder.name}" but may not add files. Share it as Content manager.` };
    }
    return { ok: true, message: `The platform can add files to "${folder.name}".` };
  } catch (e) {
    return { ok: false, message: driveProblem(e) };
  }
}

// The number crew texts go to while texts are in test mode. Only a US mobile
// number is accepted; an empty box clears it, which holds every text.
export type TextNumberState = { ok: boolean; message: string } | null;

export async function saveTextTestNumber(_prev: TextNumberState, form: FormData): Promise<TextNumberState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { toUsMobile, formatUsMobile } = await import("@/lib/sms/phone");
  const typed = String(form.get("number") ?? "").trim();
  const number = typed ? toUsMobile(typed) : null;
  if (typed && !number) return { ok: false, message: "Enter a US mobile number, area code first." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .upsert({ company_id: viewer.companyId, key: "sms.test_recipient", value: number }, { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The number could not be saved." };
  revalidatePath("/settings");
  return number
    ? { ok: true, message: `Saved. In test mode every crew text goes to ${formatUsMobile(number)}.` }
    : { ok: true, message: "Cleared. In test mode no text goes anywhere." };
}

// The numbers a crew group text goes to while texts are in test mode, in
// place of the crew. One number per line or separated by commas; an empty box
// clears them, which holds every group text.
export async function saveTextTestGroup(_prev: TextNumberState, form: FormData): Promise<TextNumberState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { toUsMobile, formatUsMobile } = await import("@/lib/sms/phone");
  const { GROUP_MAX } = await import("@/lib/sms/guard");
  const typed = String(form.get("numbers") ?? "").split(/[\n,;]+/).map((n) => n.trim()).filter(Boolean);
  const numbers = typed.map((n) => toUsMobile(n));
  const bad = typed.find((_, i) => !numbers[i]);
  if (bad) return { ok: false, message: `"${bad.slice(0, 40)}" is not a US mobile number. Enter each with its area code.` };
  const list = [...new Set(numbers as string[])];
  if (list.length > GROUP_MAX) return { ok: false, message: `A group text holds ${GROUP_MAX} numbers at most.` };
  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .upsert({ company_id: viewer.companyId, key: "sms.test_group", value: list }, { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The numbers could not be saved." };
  revalidatePath("/settings");
  return list.length
    ? { ok: true, message: `Saved. In test mode a group text goes to ${list.map(formatUsMobile).join(", ")}.` }
    : { ok: true, message: "Cleared. In test mode no group text starts." };
}

// The privacy policy and terms shown beside the shift texts consent box: each
// page's public https address and its wording. An empty box clears it.
export type TextLinksState = { ok: boolean; message: string } | null;

export async function saveTextPolicyLinks(_prev: TextLinksState, form: FormData): Promise<TextLinksState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { publicPageUrl, policyText, POLICY_TEXT_MAX } = await import("@/lib/sms/links");
  const rows: { company_id: string; key: string; value: string | null }[] = [];
  for (const [name, label] of [["privacy", "privacy policy"], ["terms", "terms"]] as const) {
    const typed = String(form.get(`${name}_url`) ?? "").trim();
    const url = typed ? publicPageUrl(typed) : null;
    if (typed && !url) return { ok: false, message: `The ${label} link must be a full address that starts with https://` };
    const wording = String(form.get(`${name}_text`) ?? "");
    if (wording.trim().length > POLICY_TEXT_MAX) return { ok: false, message: `The ${label} wording is too long to save.` };
    rows.push({ company_id: viewer.companyId, key: `sms.${name}_url`, value: url });
    rows.push({ company_id: viewer.companyId, key: `sms.${name}_text`, value: policyText(wording) });
  }
  const supabase = await createClient();
  const { error } = await supabase.from("settings").upsert(rows, { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The pages could not be saved." };
  revalidatePath("/settings");
  revalidatePath("/shifts");
  return { ok: true, message: "Saved. Crew can open both pages beside the shift texts consent box." };
}

// The addresses people see in the From line: one for planning mail to
// leagues, one for support and everything else. An empty box goes back to
// the mailbox's own address. The mailbox must own the address in Gmail
// ("Send mail as"); otherwise Gmail puts the mailbox's address back.
export type MailFromState = { ok: boolean; message: string } | null;

export async function saveMailFrom(_prev: MailFromState, form: FormData): Promise<MailFromState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { MAIL_FROM_KEYS } = await import("@/lib/mail/from");
  const { isPlainAddress } = await import("@/lib/mail/mime");
  const rows: { company_id: string; key: string; value: string | null }[] = [];
  for (const kind of ["planning", "support"] as const) {
    const typed = String(form.get(kind) ?? "").trim().toLowerCase();
    if (typed && !isPlainAddress(typed)) return { ok: false, message: `The ${kind} address is not an email address.` };
    rows.push({ company_id: viewer.companyId, key: MAIL_FROM_KEYS[kind], value: typed || null });
  }
  // One person's own mailbox, read only where they put this label on a conversation.
  const { cleanLabel } = await import("@/lib/gmail/labeled");
  const labeledBox = String(form.get("label_mailbox") ?? "").trim().toLowerCase();
  const label = cleanLabel(String(form.get("label_name") ?? ""));
  if (labeledBox && !isPlainAddress(labeledBox)) return { ok: false, message: "The labeled mailbox is not an email address." };
  if (labeledBox && !label) return { ok: false, message: "Enter the Gmail label to read in that mailbox." };
  const supabase = await createClient();
  const { error } = await supabase.from("settings").upsert(
    [...rows, { company_id: viewer.companyId, key: "mail.label_mailboxes", value: labeledBox && label ? [{ mailbox: labeledBox, label }] : [] }],
    { onConflict: "company_id,key" },
  );
  if (error) return { ok: false, message: "The addresses could not be saved." };
  // Mail already stored that was written to the planning address moves to the planning desk.
  const { data: moved } = await supabase.rpc("support_reclassify");
  revalidatePath("/settings");
  revalidatePath("/support");
  const extra = typeof moved === "number" && moved > 0 ? ` ${moved} stored ${moved === 1 ? "conversation" : "conversations"} moved to planning mail.` : "";
  return { ok: true, message: `Saved. New mail leaves from these addresses.${extra}` };
}

export type SupportFilingState = { ok: boolean; message: string } | null;

// The support desk's "About" list and whether new conversations are filed
// automatically.
export async function saveSupportFiling(_prev: SupportFilingState, form: FormData): Promise<SupportFilingState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const { cleanCategories, CATEGORIES_MAX } = await import("@/lib/support/file-read");
  const lines = String(form.get("categories") ?? "").split(/\r?\n/);
  if (lines.filter((l) => l.trim()).length > CATEGORIES_MAX) return { ok: false, message: `Keep the list to ${CATEGORIES_MAX} lines at most.` };
  const categories = cleanCategories(lines);
  if (categories.length < 2) return { ok: false, message: "List at least two things a conversation can be about, one per line." };
  const supabase = await createClient();
  const { error } = await supabase.from("settings").upsert(
    [
      { company_id: viewer.companyId, key: "support.categories", value: categories },
      { company_id: viewer.companyId, key: "support.auto_file", value: form.get("auto_file") === "on" },
    ],
    { onConflict: "company_id,key" },
  );
  if (error) return { ok: false, message: "The support desk settings could not be saved." };
  revalidatePath("/settings");
  revalidatePath("/support");
  return { ok: true, message: "Saved." };
}

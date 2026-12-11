"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ADMIN_ROLES, OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { parseContact } from "@/lib/contacts/edit";
import { splitAddresses } from "@/lib/mail/addresses";
import { createClient } from "@/lib/supabase/server";

export type BookState = { ok: boolean; message: string } | null;

const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
const isId = (v: unknown): v is string => z.uuid().safeParse(v).success;

/** A person's details show on their leagues and jobs too, so those pages are refreshed with the book. */
function refresh(contactId?: string) {
  revalidatePath("/contacts");
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/leagues", "layout");
  revalidatePath("/jobs", "layout");
}

// A new person in the contact book, linked to nothing yet. They go on a league
// from the league page and on a job from the job page.
export async function createContact(_prev: BookState, form: FormData): Promise<BookState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId) return { ok: false, message: "Your account is not set up for this yet." };
  const parsed = parseContact(fields(form));
  if (!parsed.ok) return parsed;

  const supabase = await createClient();
  if (form.get("allow_same") !== "on") {
    for (const address of splitAddresses(parsed.values.email)) {
      const { data: same } = await supabase.from("contacts").select("full_name").ilike("email", `%${address.replace(/[%_\\]/g, "\\$&")}%`).limit(1);
      if (same?.length) return { ok: false, message: `${same[0].full_name} is already in the contact book with ${address}.` };
    }
  }
  const { data, error } = await supabase.from("contacts").insert({ company_id: viewer.companyId, ...parsed.values }).select("id").single();
  if (error || !data) return { ok: false, message: "The person could not be saved." };
  refresh();
  redirect(`/contacts/${data.id}`);
}

export async function saveContact(contactId: string, _prev: BookState, form: FormData): Promise<BookState> {
  await requireStaff(OFFICE_ROLES);
  if (!isId(contactId)) return { ok: false, message: "That person was not found." };
  const parsed = parseContact(fields(form));
  if (!parsed.ok) return parsed;
  const supabase = await createClient();
  const { data, error } = await supabase.from("contacts").update(parsed.values).eq("id", contactId).select("id");
  if (error || !data?.length) return { ok: false, message: "The person could not be saved." };
  refresh(contactId);
  return { ok: true, message: "Contact saved." };
}

// Two records of one person become one: `keepId` stays and takes everything
// `otherId` was linked to. It cannot be undone.
export async function mergeContact(keepId: string, _prev: BookState, form: FormData): Promise<BookState> {
  await requireStaff(OFFICE_ROLES);
  const otherId = form.get("contact_id");
  if (!isId(keepId)) return { ok: false, message: "That person was not found." };
  if (!isId(otherId)) return { ok: false, message: "Pick the record to merge in." };
  if (otherId === keepId) return { ok: false, message: "Pick a different record: that one is this person." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_contacts", { p_keep: keepId, p_other: otherId });
  if (error) return { ok: false, message: "The two records could not be merged." };
  refresh(keepId);
  return { ok: true, message: "Merged. This record now holds both." };
}

// Only a person linked to no league and no job can be deleted, and only by an
// owner or admin. Everyone else is taken off a league or a job instead.
export async function deleteContact(contactId: string): Promise<BookState> {
  await requireStaff(ADMIN_ROLES);
  if (!isId(contactId)) return { ok: false, message: "That person was not found." };
  const supabase = await createClient();
  const [{ count: leagues }, { count: jobs }] = await Promise.all([
    supabase.from("organization_contacts").select("id", { count: "exact", head: true }).eq("contact_id", contactId),
    supabase.from("job_contacts").select("job_id", { count: "exact", head: true }).eq("contact_id", contactId),
  ]);
  if (leagues || jobs) return { ok: false, message: "This person is linked to a league or a job. Take them off those first, or merge them into another record." };
  const { data, error } = await supabase.from("contacts").delete().eq("id", contactId).select("id");
  if (error || !data?.length) return { ok: false, message: "The person could not be deleted." };
  refresh();
  redirect("/contacts");
}

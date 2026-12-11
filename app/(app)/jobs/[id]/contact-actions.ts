"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { parseContactBasics, parseJobContact, roleLabel } from "@/lib/contacts/edit";
import { splitAddresses } from "@/lib/mail/addresses";
import { createClient } from "@/lib/supabase/server";

export type ContactState = { ok: boolean; message: string } | null;

type Supabase = Awaited<ReturnType<typeof createClient>>;

const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
const isId = (v: unknown): v is string => z.uuid().safeParse(v).success;

function refresh(jobId: string, contactId?: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/contacts");
  if (contactId) revalidatePath(`/contacts/${contactId}`);
}

/** One main contact per job: the others step down when a new one is named. */
async function onlyPrimary(supabase: Supabase, jobId: string, contactId: string) {
  await supabase.from("job_contacts").update({ is_primary: false }).eq("job_id", jobId).eq("is_primary", true).neq("contact_id", contactId);
}

/** A job's first contact is its main contact without anyone ticking the box. */
async function jobHasNone(supabase: Supabase, jobId: string) {
  const { count } = await supabase.from("job_contacts").select("contact_id", { count: "exact", head: true }).eq("job_id", jobId);
  return !count;
}

async function link(
  supabase: Supabase,
  companyId: string,
  jobId: string,
  contactId: string,
  place: { role: string; is_primary: boolean; gets_email: boolean },
): Promise<ContactState> {
  const first = await jobHasNone(supabase, jobId);
  const is_primary = place.is_primary || first;
  const { error } = await supabase
    .from("job_contacts")
    .insert({ job_id: jobId, contact_id: contactId, company_id: companyId, role: place.role, is_primary, gets_email: place.gets_email });
  if (error) {
    return { ok: false, message: error.code === "23505" ? "That person is already on this job." : "The person could not be added to this job." };
  }
  if (is_primary) await onlyPrimary(supabase, jobId, contactId);
  refresh(jobId, contactId);
  return { ok: true, message: "Added to this job." };
}

// Someone already in the contact book goes on the job.
export async function addExistingContact(jobId: string, _prev: ContactState, form: FormData): Promise<ContactState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const contactId = form.get("contact_id");
  if (!viewer.companyId || !isId(jobId)) return { ok: false, message: "That job was not found." };
  if (!isId(contactId)) return { ok: false, message: "Pick a person first." };
  const place = parseJobContact(fields(form));
  if (!place.ok) return place;

  const supabase = await createClient();
  const [{ data: job }, { data: contact }] = await Promise.all([
    supabase.from("jobs").select("id").eq("id", jobId).maybeSingle(),
    supabase.from("contacts").select("id").eq("id", contactId).maybeSingle(),
  ]);
  if (!job) return { ok: false, message: "That job was not found." };
  if (!contact) return { ok: false, message: "That person was not found." };
  return link(supabase, viewer.companyId, jobId, contactId, place.values);
}

// A brand-new person: saved to the contact book, added to the job's league
// (Josh, 12/11), and put on the job.
export async function addNewContact(jobId: string, _prev: ContactState, form: FormData): Promise<ContactState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !isId(jobId)) return { ok: false, message: "That job was not found." };
  const input = fields(form);
  const person = parseContactBasics(input);
  if (!person.ok) return person;
  const place = parseJobContact(input);
  if (!place.ok) return place;

  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id, org_id").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, message: "That job was not found." };

  // Someone with the same address is the same person: pick them, do not copy them.
  for (const address of splitAddresses(person.values.email)) {
    const { data: same } = await supabase.from("contacts").select("full_name").ilike("email", `%${address.replace(/[%_\\]/g, "\\$&")}%`).limit(1);
    if (same?.length) {
      return { ok: false, message: `${same[0].full_name} is already in the contact book with ${address}. Find them under "Someone in the contact book".` };
    }
  }

  const { data: contact, error } = await supabase
    .from("contacts")
    .insert({ company_id: viewer.companyId, ...person.values, role_title: roleLabel(place.values.role) })
    .select("id")
    .single();
  if (error || !contact) return { ok: false, message: "The person could not be saved." };
  if (job.org_id) {
    await supabase
      .from("organization_contacts")
      .insert({ company_id: viewer.companyId, org_id: job.org_id, contact_id: contact.id, role: roleLabel(place.values.role) });
    revalidatePath(`/leagues/${job.org_id}`);
  }
  return link(supabase, viewer.companyId, jobId, contact.id, place.values);
}

// The empty card's one click: the league's main contact becomes the job's.
export async function addLeagueMain(jobId: string): Promise<ContactState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !isId(jobId)) return { ok: false, message: "That job was not found." };
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id, org_id").eq("id", jobId).maybeSingle();
  if (!job?.org_id) return { ok: false, message: "This job has no league to take a contact from." };
  const { data: main } = await supabase
    .from("organization_contacts")
    .select("contact_id")
    .eq("org_id", job.org_id)
    .is("ended_on", null)
    .order("is_primary", { ascending: false })
    .order("created_at")
    .limit(1);
  if (!main?.[0]) return { ok: false, message: "The league has no people on file yet." };
  return link(supabase, viewer.companyId, jobId, main[0].contact_id, { role: "coordinator", is_primary: true, gets_email: true });
}

// A person's place on this job, and their own name, email and phone. Those
// three belong to the person, so they change everywhere the person is listed.
export async function saveJobContact(jobId: string, contactId: string, _prev: ContactState, form: FormData): Promise<ContactState> {
  await requireStaff(OFFICE_ROLES);
  if (!isId(jobId) || !isId(contactId)) return { ok: false, message: "That person was not found." };
  const input = fields(form);
  const person = parseContactBasics(input);
  if (!person.ok) return person;
  const place = parseJobContact(input);
  if (!place.ok) return place;

  const supabase = await createClient();
  const { data: row } = await supabase.from("job_contacts").select("contact_id").eq("job_id", jobId).eq("contact_id", contactId).maybeSingle();
  if (!row) return { ok: false, message: "That person is no longer on this job." };

  const { data: saved, error } = await supabase.from("contacts").update(person.values).eq("id", contactId).select("id");
  if (error || !saved?.length) return { ok: false, message: "The person could not be saved." };
  const { error: placeError } = await supabase.from("job_contacts").update(place.values).eq("job_id", jobId).eq("contact_id", contactId);
  if (placeError) return { ok: false, message: "The person's role on this job could not be saved." };
  if (place.values.is_primary) await onlyPrimary(supabase, jobId, contactId);
  refresh(jobId, contactId);
  return { ok: true, message: "Contact saved." };
}

// Off this job only. The person stays in the contact book and on their league.
export async function removeJobContact(jobId: string, contactId: string): Promise<ContactState> {
  await requireStaff(OFFICE_ROLES);
  if (!isId(jobId) || !isId(contactId)) return { ok: false, message: "That person was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("job_contacts").delete().eq("job_id", jobId).eq("contact_id", contactId).select("contact_id");
  if (error || !data?.length) return { ok: false, message: "The person could not be removed." };
  refresh(jobId, contactId);
  return { ok: true, message: "Removed from this job." };
}

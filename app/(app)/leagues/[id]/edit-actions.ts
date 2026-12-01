"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { todayIn } from "@/lib/dates";
import { parseLeagueEdit, parsePersonEdit } from "@/lib/leagues/edit";
import { createClient } from "@/lib/supabase/server";

export type EditState = { ok: boolean; message: string } | null;

const fields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
const isId = (v: string) => z.uuid().safeParse(v).success;

function refresh(orgId: string) {
  revalidatePath(`/leagues/${orgId}`);
  for (const p of ["/leagues", "/jobs", "/season"]) revalidatePath(p);
}

// The office changes a league's details by hand. Writes run as the signed-in
// person, so RLS decides who may, and the change lands in the audit log.
// The Notion sync only adds leagues it has not seen; it never writes over one.
export async function saveLeagueDetails(orgId: string, _prev: EditState, form: FormData): Promise<EditState> {
  await requireStaff(OFFICE_ROLES);
  if (!isId(orgId)) return { ok: false, message: "That league was not found." };
  const parsed = parseLeagueEdit(fields(form));
  if (!parsed.ok) return parsed;

  const supabase = await createClient();
  const { data: same } = await supabase
    .from("organizations")
    .select("id")
    .ilike("name", parsed.values.name.replace(/[%_\\]/g, "\\$&"))
    .neq("id", orgId)
    .limit(1);
  if (same?.length) return { ok: false, message: "Another league already has that name." };

  const { data, error } = await supabase.from("organizations").update(parsed.values).eq("id", orgId).select("id");
  if (error || !data?.length) return { ok: false, message: "The details could not be saved." };
  refresh(orgId);
  return { ok: true, message: "League details saved." };
}

/** One main contact per league: the others step down when a new one is named. */
async function onlyPrimary(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, linkId: string) {
  await supabase.from("organization_contacts").update({ is_primary: false }).eq("org_id", orgId).eq("is_primary", true).neq("id", linkId);
}

// A person linked to the league: their own details and their role here.
// The name, email and phone belong to the person, so they change everywhere
// that person is listed.
export async function savePerson(orgId: string, linkId: string, _prev: EditState, form: FormData): Promise<EditState> {
  await requireStaff(OFFICE_ROLES);
  if (!isId(orgId) || !isId(linkId)) return { ok: false, message: "That person was not found." };
  const parsed = parsePersonEdit(fields(form));
  if (!parsed.ok) return parsed;
  const { role, is_primary, ...person } = parsed.values;

  const supabase = await createClient();
  const { data: link } = await supabase.from("organization_contacts").select("id, contact_id").eq("id", linkId).eq("org_id", orgId).maybeSingle();
  if (!link) return { ok: false, message: "That person was not found." };

  const { data: saved, error } = await supabase.from("contacts").update(person).eq("id", link.contact_id).select("id");
  if (error || !saved?.length) return { ok: false, message: "The person could not be saved." };
  const { error: linkError } = await supabase.from("organization_contacts").update({ role, is_primary }).eq("id", linkId);
  if (linkError) return { ok: false, message: "The person's role could not be saved." };
  if (is_primary) await onlyPrimary(supabase, orgId, linkId);
  refresh(orgId);
  return { ok: true, message: "Person saved." };
}

export async function addPerson(orgId: string, _prev: EditState, form: FormData): Promise<EditState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !isId(orgId)) return { ok: false, message: "That league was not found." };
  const parsed = parsePersonEdit(fields(form));
  if (!parsed.ok) return parsed;
  const { role, is_primary, ...person } = parsed.values;

  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("id", orgId).maybeSingle();
  if (!org) return { ok: false, message: "That league was not found." };

  const { data: contact, error } = await supabase
    .from("contacts")
    .insert({ company_id: viewer.companyId, ...person })
    .select("id")
    .single();
  if (error || !contact) return { ok: false, message: "The person could not be added." };
  const { data: link, error: linkError } = await supabase
    .from("organization_contacts")
    .insert({ company_id: viewer.companyId, org_id: orgId, contact_id: contact.id, role, is_primary })
    .select("id")
    .single();
  if (linkError || !link) return { ok: false, message: "The person could not be linked to this league." };
  if (is_primary) await onlyPrimary(supabase, orgId, link.id);
  refresh(orgId);
  return { ok: true, message: "Person added." };
}

// Taking someone off a league ends their role today. The person and the
// history stay, so past emails and calls still show who they were with.
export async function endPerson(orgId: string, linkId: string): Promise<EditState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !isId(orgId) || !isId(linkId)) return { ok: false, message: "That person was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_contacts")
    .update({ ended_on: todayIn(viewer.timeZone), is_primary: false })
    .eq("id", linkId)
    .eq("org_id", orgId)
    .select("id");
  if (error || !data?.length) return { ok: false, message: "The person could not be removed." };
  refresh(orgId);
  return { ok: true, message: "Removed from this league." };
}

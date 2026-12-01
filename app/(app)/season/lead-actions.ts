"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LEAD_STATUSES, parseLead } from "@/lib/leads/shape";

export type LeadState = { ok: boolean; message: string } | null;

// A new-league inquiry, typed in by whoever took it. Support may log one;
// the database lets only the office move it along afterwards.
export async function addLead(_prev: LeadState, form: FormData): Promise<LeadState> {
  const viewer = await requireStaff([...OFFICE_ROLES, "support"]);
  if (!viewer.companyId) return { ok: false, message: "Your account is not linked to a company." };
  const parsed = parseLead(form);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const supabase = await createClient();
  const { error } = await supabase.from("leads").insert({ company_id: viewer.companyId, ...parsed.lead });
  if (error) return { ok: false, message: "The lead could not be saved. Try again." };
  revalidatePath("/season");
  return { ok: true, message: `Added ${parsed.lead.org_name} to new leagues.` };
}

export async function setLeadStatus(leadId: string, status: string) {
  await requireStaff(OFFICE_ROLES);
  const id = z.uuid().parse(leadId);
  const next = z.enum(LEAD_STATUSES).parse(status);
  const supabase = await createClient();
  await supabase.from("leads").update({ status: next }).eq("id", id);
  revalidatePath("/season");
}

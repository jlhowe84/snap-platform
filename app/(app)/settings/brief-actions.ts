"use server";

import { revalidatePath } from "next/cache";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isPricedModel } from "@/lib/ask/pricing";
import { BRIEF_STYLES, cleanDirection, MAX_DIRECTION } from "@/lib/brief/styles";

export type BriefSettingsState = { ok: boolean; message: string } | null;

// The morning brief's switch, style, the owner's own note and its model.
// Owner and admin only; the database's settings policy says the same.
export async function saveBriefSettings(_prev: BriefSettingsState, form: FormData): Promise<BriefSettingsState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const style = String(form.get("style") ?? "");
  if (!BRIEF_STYLES.some((s) => s.key === style)) return { ok: false, message: "Pick a style from the list." };
  const typed = String(form.get("direction") ?? "");
  if (typed.trim().length > MAX_DIRECTION) return { ok: false, message: `Keep the note under ${MAX_DIRECTION} characters.` };
  const model = String(form.get("model") ?? "");
  if (model && !isPricedModel(model)) return { ok: false, message: "Pick a model from the list." };

  const supabase = await createClient();
  const rows = [
    { key: "brief.enabled", value: form.get("enabled") === "on" },
    { key: "brief.style", value: style },
    { key: "brief.direction", value: cleanDirection(typed) },
    // Empty means "the assistant's usual model".
    { key: "brief.model", value: model },
  ].map((r) => ({ ...r, company_id: viewer.companyId!, updated_by: viewer.id }));
  const { error } = await supabase.from("settings").upsert(rows, { onConflict: "company_id,key" });
  if (error) return { ok: false, message: "The brief settings could not be saved." };
  revalidatePath("/settings");
  revalidatePath("/owner");
  return { ok: true, message: "Saved. Tomorrow's brief will use this. To see it now, press Write it again on Owner home." };
}

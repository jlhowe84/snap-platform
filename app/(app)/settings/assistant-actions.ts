"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { levelProblem } from "@/lib/settings/assistant";

export type AssistantState = { ok: boolean; message: string } | null;

const Key = z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+)+$/);

function refresh() {
  revalidatePath("/settings");
  revalidatePath("/queue");
}

// Pause everything (no key) or one action type. Owner and admin. While a
// pause is open the database refuses every send it covers, and the daily
// clock drafts nothing for it.
export async function pauseAssistant(key: string | null, _prev: AssistantState, form: FormData): Promise<AssistantState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const parsedKey = key === null ? null : Key.safeParse(key);
  if (parsedKey && !parsedKey.success) return { ok: false, message: "That action was not found." };
  const reason = String(form.get("reason") ?? "").trim().slice(0, 500) || null;
  const supabase = await createClient();
  const scope = parsedKey ? parsedKey.data : null;
  let open = supabase.from("agent_pauses").select("id").is("lifted_at", null).limit(1);
  open = scope ? open.eq("action_type_key", scope) : open.is("action_type_key", null);
  const { data: already } = await open;
  if (already?.length) return { ok: true, message: "Already paused." };
  const { error } = await supabase
    .from("agent_pauses")
    .insert({ company_id: viewer.companyId, action_type_key: scope, reason, paused_by: viewer.id });
  if (error) return { ok: false, message: "The pause could not be saved. Nothing changed." };
  refresh();
  return { ok: true, message: scope ? "Paused. Nothing of this kind will send or be drafted." : "Everything is paused. Nothing will send or be drafted." };
}

// Resume: only the owner. Lifts every open pause on the same scope.
export async function resumeAssistant(key: string | null): Promise<AssistantState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.roles.includes("owner")) return { ok: false, message: "Only the owner can resume." };
  const parsedKey = key === null ? null : Key.safeParse(key);
  if (parsedKey && !parsedKey.success) return { ok: false, message: "That action was not found." };
  const supabase = await createClient();
  let q = supabase
    .from("agent_pauses")
    .update({ lifted_at: new Date().toISOString(), lifted_by: viewer.id })
    .is("lifted_at", null);
  q = parsedKey ? q.eq("action_type_key", parsedKey.data) : q.is("action_type_key", null);
  const { data, error } = await q.select("id");
  if (error) return { ok: false, message: "The pause could not be lifted." };
  refresh();
  return { ok: true, message: data?.length ? "Resumed." : "It was not paused." };
}

// Autonomy level for one action type: only the owner. The database refuses
// anyone else and refuses to raise anything on the never list.
export async function saveAutonomy(key: string, _prev: AssistantState, form: FormData): Promise<AssistantState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.roles.includes("owner")) return { ok: false, message: "Only the owner can change a level." };
  const parsed = z.object({ key: Key, level: z.coerce.number() }).safeParse({ key, level: form.get("level") });
  if (!parsed.success) return { ok: false, message: "Pick a level from the list." };
  const supabase = await createClient();
  const { data: type } = await supabase.from("action_types").select("kind, autonomy_level").eq("key", parsed.data.key).maybeSingle();
  if (!type) return { ok: false, message: "That action was not found." };
  const problem = levelProblem(type.kind, parsed.data.level);
  if (problem) return { ok: false, message: problem };
  if (type.autonomy_level === parsed.data.level) return { ok: true, message: "Nothing changed." };
  const { data, error } = await supabase
    .from("action_types")
    .update({ autonomy_level: parsed.data.level, updated_by: viewer.id })
    .eq("key", parsed.data.key)
    .select("key");
  if (error || !data?.length) return { ok: false, message: "The level could not be saved." };
  refresh();
  return { ok: true, message: "Level saved." };
}

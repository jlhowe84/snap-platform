import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Archiving and deleting crew. Archive is the everyday step: the person leaves
 * the lists, gets no offers and cannot sign in, and everything they did stays.
 * Delete is only for a record with nothing behind it (a duplicate, a test
 * entry, someone added by mistake), because deleting takes their pay lines and
 * answers with it.
 */
export type CrewHistory = {
  shifts: number;
  payLines: number;
  responses: number;
  texts: number;
  signedIn: boolean;
};

/** Why this person cannot be deleted, in the office's words. Empty means they can. */
export function deleteBlockers(h: CrewHistory): string[] {
  const out: string[] = [];
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (h.shifts > 0) out.push(n(h.shifts, "shift", "shifts"));
  if (h.payLines > 0) out.push(n(h.payLines, "pay line", "pay lines"));
  if (h.responses > 0) out.push(n(h.responses, "answer to a shift offer", "answers to shift offers"));
  if (h.texts > 0) out.push(n(h.texts, "text", "texts"));
  if (h.signedIn) out.push("a sign-in");
  return out;
}

export function canDelete(h: CrewHistory): boolean {
  return deleteBlockers(h).length === 0;
}

/** "3 shifts, 2 pay lines and a sign-in" */
export function listWords(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** What is on record for this person. Only the owner and admins can count pay (RLS). */
export async function crewHistory(supabase: SupabaseClient<Database>, crewId: string): Promise<CrewHistory> {
  const count = { count: "exact" as const, head: true };
  const [shifts, payLines, responses, texts, me] = await Promise.all([
    supabase.from("shifts").select("id", count).eq("crew_member_id", crewId),
    supabase.from("pay_lines").select("id", count).eq("crew_member_id", crewId),
    supabase.from("shift_responses").select("shift_id", count).eq("crew_member_id", crewId),
    supabase.from("text_messages").select("id", count).eq("crew_member_id", crewId),
    supabase.from("crew_members").select("profile_id").eq("id", crewId).maybeSingle(),
  ]);
  return {
    shifts: shifts.count ?? 0,
    payLines: payLines.count ?? 0,
    responses: responses.count ?? 0,
    texts: texts.count ?? 0,
    signedIn: !!me.data?.profile_id,
  };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { recordIntegrationRuns } from "@/lib/integrations/status";
import { createClient } from "@/lib/supabase/server";

// Notion sync, the person's side: ask for a sync now, and decide what
// changed in Notion on rows already here.

export type NotionState = { ok: boolean; message: string } | null;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Reads Notion now and brings in rows not seen before. */
export async function syncNotionNow(): Promise<NotionState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const { runNotionSync } = await import("@/lib/notion/sync");
  try {
    const results = await runNotionSync(viewer.companyId, 40_000);
    await recordIntegrationRuns("notion_sync", results);
    revalidatePath("/jobs");
    revalidatePath("/jobs/notion");
    const r = results[0];
    if (!r) return { ok: false, message: "The Notion sync is switched off." };
    if (r.error) return { ok: false, message: r.error };
    const parts = [
      r.addedDays ? `${count(r.addedDays, "photo day", "photo days")} added (${count(r.addedJobs, "new job", "new jobs")})` : "Nothing new in Notion",
      r.changes || r.removed ? `${count(r.changes + r.removed, "change", "changes")} to look at` : null,
      r.noDate ? `${count(r.noDate, "row has", "rows have")} no date yet` : null,
    ].filter(Boolean);
    return { ok: true, message: `${parts.join(". ")}.` };
  } catch {
    return { ok: false, message: "Notion could not be read." };
  }
}

const Decide = z.object({ change: z.uuid(), accept: z.enum(["1", "0"]) });

/** Accepts or dismisses one change. */
export async function decideChange(_prev: NotionState, form: FormData): Promise<NotionState> {
  await requireStaff(OFFICE_ROLES);
  const parsed = Decide.safeParse({ change: form.get("change"), accept: form.get("accept") });
  if (!parsed.success) return { ok: false, message: "That change could not be read." };
  const supabase = await createClient();
  const accept = parsed.data.accept === "1";
  const { error } = await supabase.rpc("notion_change_decide", { p_change: parsed.data.change, p_accept: accept });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/jobs/notion");
  revalidatePath("/jobs");
  return { ok: true, message: accept ? "Updated from Notion." : "Dismissed. The platform keeps its own value." };
}

const All = z.object({ kind: z.enum(["place", "status"]) });
const PLACE = ["start_time", "end_time", "location_name", "address", "city", "state", "zip"];

/** Accepts every waiting time and place change, or every status change. */
export async function acceptAll(_prev: NotionState, form: FormData): Promise<NotionState> {
  await requireStaff(OFFICE_ROLES);
  const parsed = All.safeParse({ kind: form.get("kind") });
  if (!parsed.success) return { ok: false, message: "That could not be read." };
  const supabase = await createClient();
  let q = supabase.from("notion_changes").select("id").eq("status", "pending").limit(500);
  q = parsed.data.kind === "place" ? q.in("field", PLACE) : q.eq("field", "status").neq("new_value", "Cancelled");
  const { data, error } = await q;
  if (error) return { ok: false, message: error.message };
  let done = 0;
  for (const c of data ?? []) {
    const { error: e } = await supabase.rpc("notion_change_decide", { p_change: c.id, p_accept: true });
    if (e) return { ok: false, message: `${done} updated, then one failed: ${e.message}` };
    done += 1;
  }
  revalidatePath("/jobs/notion");
  revalidatePath("/jobs");
  return { ok: true, message: `${count(done, "change", "changes")} updated from Notion.` };
}

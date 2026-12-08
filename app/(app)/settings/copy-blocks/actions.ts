"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { COPY_BLOCK_BODY_MAX, COPY_BLOCK_NAME_MAX } from "@/lib/production/copy-block";

// Owner and admin keep the copy blocks: wording the office copies out of a
// production step. Every write is made as the signed-in person, so RLS has
// the last word. Which step shows a block is chosen on the step, in
// Settings, Planning steps.

export type BlockState = { ok: boolean; message: string } | null;

const Block = z.object({
  name: z.string().trim().min(1).max(COPY_BLOCK_NAME_MAX),
  // Kept as typed, line breaks and all: it is pasted somewhere else as is.
  body: z.string().max(COPY_BLOCK_BODY_MAX).refine((b) => b.trim().length > 0),
});
const PROBLEM = `A copy block needs a name (up to ${COPY_BLOCK_NAME_MAX} characters) and some wording (up to ${COPY_BLOCK_BODY_MAX.toLocaleString("en-US")}).`;

function read(form: FormData) {
  return Block.safeParse({ name: form.get("name"), body: String(form.get("body") ?? "").replace(/\r\n/g, "\n") });
}

function refresh() {
  revalidatePath("/settings/copy-blocks");
  revalidatePath("/settings/steps");
  revalidatePath("/production", "layout");
}

const taken = (code: string | undefined) => code === "23505";

export async function addBlock(_prev: BlockState, form: FormData): Promise<BlockState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const parsed = read(form);
  if (!viewer.companyId || !parsed.success) return { ok: false, message: PROBLEM };
  const supabase = await createClient();
  const { error } = await supabase.from("copy_blocks").insert({ company_id: viewer.companyId, ...parsed.data });
  if (error) return { ok: false, message: taken(error.code) ? "Another copy block already has that name." : "The copy block could not be added." };
  refresh();
  return { ok: true, message: "Added. Choose it on a step under Planning steps." };
}

export async function saveBlock(blockId: string, _prev: BlockState, form: FormData): Promise<BlockState> {
  await requireStaff(ADMIN_ROLES);
  const parsed = read(form);
  if (!z.uuid().safeParse(blockId).success || !parsed.success) return { ok: false, message: PROBLEM };
  const supabase = await createClient();
  const { data, error } = await supabase.from("copy_blocks").update(parsed.data).eq("id", blockId).select("id");
  if (error) return { ok: false, message: taken(error.code) ? "Another copy block already has that name." : "The copy block could not be saved." };
  if (!data?.length) return { ok: false, message: "That copy block could not be found." };
  refresh();
  return { ok: true, message: "Saved. Steps that show it use the new wording now." };
}

/** Removing a block takes it off every step that showed it; the steps stay. */
export async function removeBlock(blockId: string): Promise<BlockState> {
  await requireStaff(ADMIN_ROLES);
  if (!z.uuid().safeParse(blockId).success) return { ok: false, message: "That copy block could not be found." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("copy_blocks").delete().eq("id", blockId).select("id");
  if (error || !data?.length) return { ok: false, message: "The copy block could not be removed." };
  refresh();
  return { ok: true, message: "Removed." };
}

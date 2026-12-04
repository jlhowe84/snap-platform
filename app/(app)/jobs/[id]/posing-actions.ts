"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readPosingChoice } from "@/lib/posing/types";

export type PosingChoiceState = { ok: boolean; message: string } | null;

// Which posing gallery the crew see for this job: the one for its sport,
// another the office picks, or none. Written as the signed-in person.
export async function savePosingChoice(jobId: string, _prev: PosingChoiceState, form: FormData): Promise<PosingChoiceState> {
  await requireStaff(OFFICE_ROLES);
  const choice = readPosingChoice(form.get("gallery"));
  if (!z.uuid().safeParse(jobId).success || !choice) return { ok: false, message: "Pick a gallery from the list." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("jobs").update(choice).eq("id", jobId).select("id");
  if (error || !data?.length) return { ok: false, message: "The gallery could not be saved." };
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/field/[dayId]", "page");
  return { ok: true, message: "Posing gallery saved." };
}

"use server";

import { revalidatePath } from "next/cache";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MessageInput } from "@/lib/portal/messages";
import type { MessageState } from "@/components/message-form";

// The office's side of the job conversation. A message the league can read,
// or an office-only note in the same thread. Nothing is emailed from here:
// the league reads it in the portal.
export async function postJobMessage(jobId: string, _prev: MessageState, form: FormData): Promise<MessageState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const parsed = MessageInput.safeParse({ jobId, body: form.get("body") ?? "" });
  if (!parsed.success) return { ok: false, message: "Write a message first. A message holds up to 5,000 characters." };
  const internal = form.get("internal") === "on";
  const supabase = await createClient();
  const { error } = await supabase.from("job_messages").insert({
    company_id: viewer.companyId,
    job_id: parsed.data.jobId,
    author_id: viewer.id,
    author_kind: "staff",
    body: parsed.data.body,
    internal,
  });
  if (error) return { ok: false, message: "The message could not be saved." };
  revalidatePath(`/jobs/${parsed.data.jobId}`);
  revalidatePath(`/portal/${parsed.data.jobId}`);
  return { ok: true, message: internal ? "Office note added." : "Message posted to the league's portal." };
}

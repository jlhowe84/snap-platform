"use server";

import { revalidatePath } from "next/cache";
import { requirePortalViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MessageInput } from "@/lib/portal/messages";
import type { MessageState } from "@/components/message-form";

// A message from the portal. A coordinator writes as the league; staff
// looking at the portal write as the office. RLS refuses anything else,
// including a message on a job this person cannot see.
export async function postPortalMessage(jobId: string, _prev: MessageState, form: FormData): Promise<MessageState> {
  const viewer = await requirePortalViewer();
  const parsed = MessageInput.safeParse({ jobId, body: form.get("body") ?? "" });
  if (!parsed.success) return { ok: false, message: "Write a message first. A message holds up to 5,000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("job_messages").insert({
    company_id: viewer.companyId,
    job_id: parsed.data.jobId,
    author_id: viewer.id,
    author_kind: viewer.staff ? "staff" : "coordinator",
    body: parsed.data.body,
  });
  if (error) return { ok: false, message: "Your message could not be sent. Please try again." };
  revalidatePath(`/portal/${parsed.data.jobId}`);
  revalidatePath(`/jobs/${parsed.data.jobId}`);
  return { ok: true, message: "Message sent." };
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { answerProof } from "@/lib/production/proof-send";
import { ProofAnswer } from "@/lib/production/proofs";

/** The recipient's answer to a proof. The link itself is the only key. */
export async function answer(token: string, form: FormData) {
  const notes: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    if (k.startsWith("note:") && typeof v === "string") notes[k.slice(5)] = v;
  }
  const parsed = ProofAnswer.safeParse({ decision: form.get("decision"), note: form.get("note") ?? "", notes });
  if (!parsed.success) redirect(`/proof/${token}?problem=1`);
  const result = await answerProof(token, parsed.data);
  if (result.jobId) {
    revalidatePath(`/production/${result.jobId}/teams`);
    revalidatePath(`/production/${result.jobId}`);
  }
  redirect(`/proof/${token}`);
}

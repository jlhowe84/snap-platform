import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// The replies waiting on a person: a promised date to accept or dismiss, or a
// reply that could be about more than one job. Read as the signed-in person,
// so RLS decides.

export type OpenReply = {
  id: string;
  jobId: string | null;
  jobName: string | null;
  conversationId: string;
  from: string;
  receivedAt: string;
  promisedDate: string | null;
  quote: string | null;
  suggested: boolean;
  filed: number;
  candidates: { id: string; name: string }[];
};

export async function openReplies(supabase: SupabaseClient<Database>, only?: { jobId: string }): Promise<OpenReply[]> {
  let q = supabase
    .from("chase_replies")
    .select("id, job_id, conversation_id, from_address, received_at, promised_date, promised_quote, suggestion, filed_count, candidate_job_ids, jobs(name)")
    .order("received_at", { ascending: false })
    .limit(50);
  q = only ? q.eq("job_id", only.jobId).eq("suggestion", "suggested") : q.or("suggestion.eq.suggested,job_id.is.null");
  const { data } = await q;
  const rows = (data ?? []).filter((r) => r.suggestion === "suggested" || (r.job_id === null && r.candidate_job_ids.length > 0));
  const ids = [...new Set(rows.filter((r) => r.job_id === null).flatMap((r) => r.candidate_job_ids))];
  const { data: jobs } = ids.length ? await supabase.from("jobs").select("id, name").in("id", ids) : { data: [] };
  const nameOf = new Map((jobs ?? []).map((j) => [j.id, j.name]));
  return rows.map((r) => ({
    id: r.id,
    jobId: r.job_id,
    jobName: (r.jobs as { name: string } | null)?.name ?? null,
    conversationId: r.conversation_id,
    from: r.from_address,
    receivedAt: r.received_at,
    promisedDate: r.promised_date,
    quote: r.promised_quote,
    suggested: r.suggestion === "suggested",
    filed: r.filed_count,
    candidates: r.job_id === null ? r.candidate_job_ids.flatMap((id) => (nameOf.has(id) ? [{ id, name: nameOf.get(id)! }] : [])) : [],
  }));
}

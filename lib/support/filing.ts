import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { costUsd, DEFAULT_MODEL, isPricedModel } from "@/lib/ask/pricing";
import { categoriesFrom, customerText, FILE_SYSTEM, fileUserPrompt, parseFiling } from "./file-read";

// Filing the support desk. A server job with no signed-in person, so it uses
// the service role. Each customer conversation from the last 90 days is read
// once: the model picks what it is about from the company's list, says how
// the writer sounds and lists the order numbers they wrote. The database
// (public.support_file_finish) records it and never changes a category a
// person chose.
//
// It sends nothing and changes no status. It spends from the Ask SNAP cap and
// stops with "pause everything". Setting support.auto_file = false turns it off.

type Admin = ReturnType<typeof createAdminClient>;

export type FilingResult = { company: string; filed: number; failed: number; stopped: string | null };

const PER_RUN = 20;
const MAX_ATTEMPTS = 3;
const BUDGET_MS = 45_000;
const WINDOW_DAYS = 90;

export async function runSupportFiling(onlyCompanyId?: string): Promise<FilingResult[]> {
  const admin = createAdminClient();
  let q = admin.from("companies").select("id");
  if (onlyCompanyId) q = q.eq("id", onlyCompanyId);
  const { data: companies, error } = await q;
  if (error) throw new Error("Could not list companies");
  const started = Date.now();
  const results: FilingResult[] = [];

  for (const company of companies ?? []) {
    const { data: rows } = await admin
      .from("settings")
      .select("key, value")
      .eq("company_id", company.id)
      .in("key", ["support.auto_file", "support.categories", "agent.model"]);
    const get = (key: string) => rows?.find((r) => r.key === key)?.value;
    if (get("support.auto_file") === false) continue;

    const result: FilingResult = { company: company.id, filed: 0, failed: 0, stopped: null };
    results.push(result);

    // The pause switch stops this like every other agent step.
    const { data: pauses } = await admin.from("agent_pauses").select("action_type_key").eq("company_id", company.id).is("lifted_at", null);
    if ((pauses ?? []).some((p) => p.action_type_key === null)) {
      result.stopped = "paused";
      continue;
    }
    const apiKey = serverEnv().ANTHROPIC_API_KEY;
    const wanted = get("agent.model");
    const model = typeof wanted === "string" ? wanted : DEFAULT_MODEL;
    if (!apiKey || !isPricedModel(model)) {
      result.stopped = "no model";
      continue;
    }
    const categories = categoriesFrom(get("support.categories"));

    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
    const { data: waiting } = await admin
      .from("support_conversations")
      .select("id, subject, file_attempts")
      .eq("company_id", company.id)
      .eq("kind", "customer")
      .eq("file_status", "pending")
      .is("blocked_at", null)
      .lt("file_attempts", MAX_ATTEMPTS)
      .not("last_inbound_at", "is", null)
      .gte("last_message_at", since)
      .order("last_message_at", { ascending: false })
      .limit(PER_RUN);

    for (const conversation of waiting ?? []) {
      if (Date.now() - started > BUDGET_MS) break;
      const outcome = await fileOne(admin, { apiKey, model, companyId: company.id, categories, conversation });
      if (outcome === "filed") result.filed++;
      else if (outcome === "failed") result.failed++;
      else {
        result.stopped = outcome;
        break;
      }
    }
  }
  return results;
}

async function fileOne(
  admin: Admin,
  a: { apiKey: string; model: string; companyId: string; categories: string[]; conversation: { id: string; subject: string; file_attempts: number } },
): Promise<"filed" | "failed" | "cap" | "off" | "error"> {
  const { conversation } = a;
  const { data: messages } = await admin
    .from("support_messages")
    .select("body_text")
    .eq("conversation_id", conversation.id)
    .eq("direction", "in")
    .order("sent_at")
    .limit(6);
  const text = customerText(conversation.subject, (messages ?? []).map((m) => m.body_text));
  const finish = (category: string | null, sentiment: string | null, orders: string[]) =>
    admin.rpc("support_file_finish", {
      p_company: a.companyId,
      p_conversation: conversation.id,
      p_category: category,
      p_sentiment: sentiment,
      p_orders: orders,
    });
  // Nothing to read: done, with nothing observed.
  if (text.length < 8) {
    await finish(null, null, []);
    return "filed";
  }

  const { data: begun, error: beginError } = await admin.rpc("support_file_begin", { p_company: a.companyId, p_conversation: conversation.id });
  const begin = (begun ?? {}) as { run_id?: string; stop?: string };
  if (beginError || (!begin.run_id && !begin.stop)) return "error";
  if (begin.stop) return begin.stop === "off" ? "off" : "cap";

  let cost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let raw = "";
  let errorNote: string | null = null;
  try {
    const client = new Anthropic({ apiKey: a.apiKey, maxRetries: 1, timeout: 20_000 });
    const response = await client.messages.create({
      model: a.model,
      max_tokens: 200,
      system: FILE_SYSTEM,
      messages: [{ role: "user", content: fileUserPrompt({ categories: a.categories, text }) }],
    });
    cost = costUsd(a.model, response.usage);
    inputTokens = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    outputTokens = response.usage.output_tokens;
    if (response.stop_reason === "refusal") errorNote = "refusal";
    else
      raw = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
  } catch (error) {
    errorNote = error instanceof Anthropic.APIError ? `api ${error.status ?? "connection"}` : "unexpected error";
  }
  const filing = errorNote ? null : parseFiling(raw, { categories: a.categories, text });
  if (!errorNote && !filing) errorNote = "unreadable answer";

  // The run is logged with its cost and no mail content.
  await admin
    .from("agent_runs")
    .update({
      status: errorNote ? "failed" : "succeeded",
      model: a.model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_usd: Math.min(Number(cost.toFixed(4)), 5),
      error: errorNote,
      finished_at: new Date().toISOString(),
    })
    .eq("id", begin.run_id!);

  if (!filing) {
    const attempts = conversation.file_attempts + 1;
    await admin
      .from("support_conversations")
      .update({ file_attempts: attempts, file_status: errorNote === "refusal" || attempts >= MAX_ATTEMPTS ? "failed" : "pending" })
      .eq("id", conversation.id);
    return "failed";
  }
  const { error } = await finish(filing.category, filing.sentiment, filing.orders);
  return error ? "failed" : "filed";
}

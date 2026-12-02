import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/dates";
import { costUsd, DEFAULT_MODEL, isPricedModel } from "@/lib/ask/pricing";
import { fetchAttachment } from "@/lib/support/attachments";
import { removeRosterObject, storeRosterBytes } from "@/lib/rosters/files";
import { ROSTER_MAX_BYTES } from "@/lib/rosters/types";
import { latestPromise, parseReading, READ_SYSTEM, readUserPrompt, replyText, rosterAttachments } from "./reply-read";

// The chase reads replies. A server job with no signed-in person, so it uses
// the service role. The database decides which emails are replies to a chase
// (public.chase_replies_scan). This file then does two things per reply:
//
//   * files attached spreadsheets, PDFs and pictures as roster uploads on the
//     job (source "email"), once each;
//   * asks the model one question, whether a day is promised, and stores a
//     checked answer as a suggestion. Nothing is snoozed until a person in
//     the office accepts it.
//
// It never sends anything, and it reads Gmail only to fetch the attachments.

type Admin = ReturnType<typeof createAdminClient>;

export type ReplyResult = { company: string; found: number; filed: number; read: number; suggested: number; errors: string[] };

const PER_RUN = 6;
const MAX_ATTEMPTS = 3;
const BUDGET_MS = 40_000;

export async function runChaseReplies(onlyCompanyId?: string): Promise<ReplyResult[]> {
  const admin = createAdminClient();
  let q = admin.from("companies").select("id, time_zone");
  if (onlyCompanyId) q = q.eq("id", onlyCompanyId);
  const { data: companies, error } = await q;
  if (error) throw new Error("Could not list companies");
  const started = Date.now();
  const results: ReplyResult[] = [];

  for (const company of companies ?? []) {
    const { data: rows } = await admin
      .from("settings")
      .select("key, value")
      .eq("company_id", company.id)
      .in("key", ["support.sync_enabled", "chase.read_replies", "agent.model"]);
    const get = (key: string) => rows?.find((r) => r.key === key)?.value;
    // Replies arrive through the support mailbox sync; with that off there is nothing to read.
    if (get("support.sync_enabled") !== true || get("chase.read_replies") === false) continue;

    const today = todayIn(company.time_zone);
    const result: ReplyResult = { company: company.id, found: 0, filed: 0, read: 0, suggested: 0, errors: [] };
    results.push(result);

    const { data: made, error: scanError } = await admin.rpc("chase_replies_scan", { p_company: company.id, p_today: today });
    if (scanError) {
      result.errors.push("scan failed");
      continue;
    }
    result.found = made ?? 0;

    // 1. File what came attached.
    const { data: toFile } = await admin
      .from("chase_replies")
      .select("id, job_id, message_id, file_attempts")
      .eq("company_id", company.id)
      .eq("file_status", "pending")
      .not("job_id", "is", null)
      .lt("file_attempts", MAX_ATTEMPTS)
      .order("created_at")
      .limit(PER_RUN);
    for (const reply of toFile ?? []) {
      if (Date.now() - started > BUDGET_MS) break;
      try {
        result.filed += await fileReply(admin, company.id, reply.id);
      } catch {
        result.errors.push("a file could not be filed");
      }
    }

    // 2. Read the words. The pause switch stops this like every other agent step.
    const { data: pauses } = await admin.from("agent_pauses").select("action_type_key").eq("company_id", company.id).is("lifted_at", null);
    if ((pauses ?? []).some((p) => p.action_type_key === null)) continue;
    const apiKey = serverEnv().ANTHROPIC_API_KEY;
    if (!apiKey) continue;
    const wanted = get("agent.model");
    const model = typeof wanted === "string" ? wanted : DEFAULT_MODEL;
    if (!isPricedModel(model)) {
      result.errors.push("the model has no recorded price");
      continue;
    }
    const { data: toRead } = await admin
      .from("chase_replies")
      .select("id, job_id, message_id, read_attempts")
      .eq("company_id", company.id)
      .eq("read_status", "pending")
      .lt("read_attempts", MAX_ATTEMPTS)
      .order("created_at")
      .limit(PER_RUN);
    for (const reply of toRead ?? []) {
      if (Date.now() - started > BUDGET_MS) break;
      const outcome = await readReply(admin, { apiKey, model, companyId: company.id, today, reply });
      if (outcome === "stop") break;
      if (outcome !== "skipped") result.read++;
      if (outcome === "suggested") result.suggested++;
    }
  }
  return results;
}

/**
 * Files the roster attachments of one reply on its job. Safe to run twice:
 * each attachment has a source_ref that can be recorded once. Returns how
 * many files were added. Also called when a person places a reply on a job.
 */
export async function fileReply(admin: Admin, companyId: string, replyId: string): Promise<number> {
  const { data: reply } = await admin
    .from("chase_replies")
    .select("id, job_id, file_status, file_attempts, filed_count, support_messages(gmail_message_id, attachments, support_conversations(mailbox))")
    .eq("id", replyId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (!reply?.job_id || reply.file_status !== "pending") return 0;
  const message = reply.support_messages as unknown as {
    gmail_message_id: string | null;
    attachments: unknown;
    support_conversations: { mailbox: string } | null;
  } | null;
  const files = rosterAttachments(message?.attachments);
  const mailbox = message?.support_conversations?.mailbox;
  if (!files.length || !message?.gmail_message_id || !mailbox) {
    await admin.from("chase_replies").update({ file_status: "none" }).eq("id", reply.id);
    return 0;
  }

  let added = 0;
  let failed = false;
  for (const file of files) {
    const ref = `gmail:${message.gmail_message_id}:${file.part}`;
    const { data: have } = await admin.from("roster_files").select("id").eq("company_id", companyId).eq("source_ref", ref).maybeSingle();
    if (have) continue;
    let path: string | null = null;
    try {
      const bytes = await fetchAttachment({ companyId, mailbox, gmailMessageId: message.gmail_message_id, part: file.part });
      if (!bytes || bytes.byteLength === 0 || bytes.byteLength > ROSTER_MAX_BYTES) {
        failed = true;
        continue;
      }
      path = await storeRosterBytes(companyId, reply.job_id, file.name, file.mime, bytes);
      const { error } = await admin.from("roster_files").insert({
        company_id: companyId,
        job_id: reply.job_id,
        storage_path: path,
        file_name: file.name.slice(0, 200),
        mime_type: file.mime,
        size_bytes: bytes.byteLength,
        source: "email",
        source_ref: ref,
      });
      if (error) {
        await removeRosterObject(path);
        // Another run filed it first: that is fine.
        if (error.code !== "23505") failed = true;
        continue;
      }
      added++;
    } catch {
      if (path) await removeRosterObject(path).catch(() => undefined);
      failed = true;
    }
  }
  const attempts = reply.file_attempts + 1;
  await admin
    .from("chase_replies")
    .update({
      filed_count: reply.filed_count + added,
      file_attempts: attempts,
      file_status: !failed ? "done" : attempts >= MAX_ATTEMPTS ? "failed" : "pending",
    })
    .eq("id", reply.id);
  return added;
}

type ReadOutcome = "suggested" | "nothing" | "failed" | "skipped" | "stop";

async function readReply(
  admin: Admin,
  a: { apiKey: string; model: string; companyId: string; today: string; reply: { id: string; job_id: string | null; message_id: string; read_attempts: number } },
): Promise<ReadOutcome> {
  const { reply } = a;
  const { data: message } = await admin.from("support_messages").select("body_text").eq("id", reply.message_id).maybeSingle();
  const text = replyText(message?.body_text);
  if (text.length < 8) {
    await admin.from("chase_replies").update({ read_status: "done" }).eq("id", reply.id);
    return "skipped";
  }
  let firstDay: string | null = null;
  if (reply.job_id) {
    const { data: days } = await admin
      .from("photo_days")
      .select("date")
      .eq("job_id", reply.job_id)
      .eq("status", "scheduled")
      .gte("date", a.today)
      .order("date")
      .limit(1);
    firstDay = days?.[0]?.date ?? null;
  }

  const { data: begun, error: beginError } = await admin.rpc("chase_read_begin", { p_company: a.companyId, p_reply: reply.id });
  const begin = (begun ?? {}) as { run_id?: string; stop?: string };
  if (beginError || (!begin.run_id && !begin.stop)) return "stop";
  if (begin.stop === "off") {
    // No spending cap is set, so the model is off: mark these so they are not asked about again.
    await admin.from("chase_replies").update({ read_status: "off" }).eq("company_id", a.companyId).eq("read_status", "pending");
    return "stop";
  }
  if (begin.stop) return "stop"; // today's or this month's cap: try again later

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
      system: READ_SYSTEM,
      messages: [{ role: "user", content: readUserPrompt({ today: a.today, text }) }],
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

  if (errorNote) {
    const attempts = reply.read_attempts + 1;
    await admin
      .from("chase_replies")
      .update({ read_attempts: attempts, read_status: errorNote === "refusal" || attempts >= MAX_ATTEMPTS ? "failed" : "pending" })
      .eq("id", reply.id);
    return "failed";
  }

  const reading = parseReading(raw, { text, today: a.today, latest: latestPromise(a.today, firstDay) });
  await admin
    .from("chase_replies")
    .update({
      read_status: "done",
      read_attempts: reply.read_attempts + 1,
      promised_date: reading?.date ?? null,
      promised_quote: reading?.quote ?? null,
      suggestion: reading ? "suggested" : "none",
    })
    .eq("id", reply.id);
  return reading ? "suggested" : "nothing";
}

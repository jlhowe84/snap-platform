"use server";

import { revalidatePath } from "next/cache";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";
import { todayIn } from "@/lib/dates";
import type { DayTotal } from "@/lib/orders/view";
import { gatherBriefFacts } from "@/lib/brief/gather";
import { BRIEF_STYLES } from "@/lib/brief/styles";
import { readBriefSettings, writeBrief, type Begin } from "@/lib/brief/write";

export type RewriteState = { ok: boolean; message: string } | null;

const STOPPED: Record<string, string> = {
  off: "The assistant has no daily spending cap, so it cannot write. Set one in Settings, Planning, under Ask SNAP.",
  day: "The assistant has reached today's spending cap. It can write again tomorrow, or raise the cap in Settings.",
  month: "The assistant has reached this month's budget.",
  limit: "Today's brief has been written six times, which is the most a day keeps. Tomorrow's will use the style you picked.",
  busy: "A brief is being written right now. Give it a moment and reload.",
};

/**
 * "Write it again": an owner or admin asks for today's brief in a style,
 * as a new version. It runs as the person who pressed it, so the database
 * checks who they are, the spending cap and the six-a-day limit.
 */
export async function rewriteBrief(_prev: RewriteState, form: FormData): Promise<RewriteState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  if (!viewer.companyId) return { ok: false, message: "No company on this account." };
  const companyId = viewer.companyId;
  const picked = String(form.get("style") ?? "");
  const supabase = await createClient();
  const saved = await readBriefSettings(supabase, companyId);
  const settings = { ...saved, style: BRIEF_STYLES.some((s) => s.key === picked) ? picked : saved.style };
  const now = new Date();
  const today = todayIn(viewer.timeZone, now);

  const outcome = await writeBrief({
    apiKey: serverEnv().ANTHROPIC_API_KEY,
    settings,
    begin: async () => {
      const { data, error } = await supabase.rpc("owner_brief_begin", { p_date: today });
      return error ? null : ((data ?? {}) as Begin);
    },
    facts: () =>
      gatherBriefFacts({
        db: supabase,
        companyId,
        companyName: viewer.companyName ?? "the company",
        timeZone: viewer.timeZone,
        today,
        now,
        orderTotals: async (from, to) => {
          const { data, error } = await supabase.rpc("order_daily_totals", { p_from: from, p_to: to });
          return error ? null : ((data ?? []) as DayTotal[]);
        },
      }),
    finish: async (f) => {
      const { error } = await supabase.rpc("owner_brief_finish", {
        p_run: f.runId,
        p_ok: f.ok,
        p_date: today,
        p_style: f.style,
        p_headline: f.headline as string,
        p_body: f.body as string,
        p_facts: f.facts,
        p_model: f.model,
        p_input_tokens: f.inputTokens,
        p_output_tokens: f.outputTokens,
        p_cost_usd: f.costUsd,
        p_error: f.error as string,
      });
      return !error;
    },
  }).catch(() => ({ status: "failed" as const, reason: "unexpected error" }));

  if (outcome.status === "stopped") return { ok: false, message: STOPPED[outcome.stop] ?? "The brief cannot be written right now." };
  if (outcome.status === "failed") {
    const message =
      outcome.reason === "no api key" ? "The assistant is not connected yet. It needs its Claude API key added in Vercel."
      : outcome.reason === "model has no recorded price" ? "The brief is set to a model with no recorded price. Pick another in Settings, Assistant, under Morning brief."
      : outcome.reason === "ran out of room" ? "The assistant ran out of room before it finished, so nothing was saved. Try again, or pick a shorter style."
      : outcome.reason === "the answer had no headline or no body" ? "The assistant's answer came back without a headline or a body, so nothing was saved. Try again."
      : outcome.reason === "refusal" ? "The assistant declined to write from today's facts, so nothing was saved. Try again, or change the note in Settings, Assistant, under Morning brief."
      : outcome.reason === "could not save" ? "The brief was written but could not be saved. Try again."
      : outcome.reason.startsWith("api 4") && outcome.reason !== "api 429" ? `Claude turned the request down (${outcome.reason.slice(4)}). Nothing was saved. Please tell the person who looks after the platform.`
      : outcome.reason.startsWith("api") ? "Claude was busy or slow to answer, so nothing was saved. Try again in a minute."
      : "The brief could not be written this time. Try again.";
    return { ok: false, message };
  }
  revalidatePath("/owner");
  revalidatePath("/owner/briefs");
  return { ok: true, message: "Here is a fresh take." };
}

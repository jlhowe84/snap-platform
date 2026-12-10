import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { costUsd, DEFAULT_MODEL, isPricedModel } from "@/lib/ask/pricing";
import { isQuietDay, type BriefFacts } from "./facts";
import { briefSystem, briefUser, parseBrief, quietBrief } from "./prompt";
import { briefStyle, cleanDirection } from "./styles";

// Writes one brief: opens a run in the database (where the spending cap, the
// one-a-day rule and the version limit are enforced), asks the model once
// with no tools, and closes the run with the words and what they cost. The
// caller supplies the two database doors, so the same steps serve the daily
// job and an owner's "Write it again".

type Db = SupabaseClient<Database>;
const MAX_TOKENS = 8000;

export type BriefSettings = { enabled: boolean; style: string; direction: string; model: string };

export async function readBriefSettings(db: Db, companyId: string): Promise<BriefSettings> {
  const { data } = await db
    .from("settings")
    .select("key, value")
    .eq("company_id", companyId)
    .in("key", ["brief.enabled", "brief.style", "brief.direction", "brief.model", "agent.model"]);
  const by = new Map((data ?? []).map((r) => [r.key, r.value]));
  const str = (k: string) => (typeof by.get(k) === "string" ? (by.get(k) as string) : "");
  return {
    enabled: by.get("brief.enabled") === true,
    style: briefStyle(by.get("brief.style")).key,
    direction: cleanDirection(by.get("brief.direction")),
    model: str("brief.model") || str("agent.model") || DEFAULT_MODEL,
  };
}

export type Begin = { run_id?: string; stop?: string };
export type FinishArgs = {
  runId: string;
  ok: boolean;
  style: string;
  headline: string | null;
  body: string | null;
  facts: Json | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  error: string | null;
};

export type WriteOutcome =
  | { status: "written"; costUsd: number }
  | { status: "stopped"; stop: string }
  | { status: "failed"; reason: string };

export async function writeBrief(a: {
  apiKey: string | undefined;
  settings: BriefSettings;
  /** Read after the run is open, so a stopped run reads nothing. */
  facts: () => Promise<BriefFacts>;
  begin: () => Promise<Begin | null>;
  finish: (f: FinishArgs) => Promise<boolean>;
}): Promise<WriteOutcome> {
  const { settings } = a;
  if (!a.apiKey) return { status: "failed", reason: "no api key" };
  if (!isPricedModel(settings.model)) return { status: "failed", reason: "model has no recorded price" };

  const begin = await a.begin();
  if (!begin || (!begin.run_id && !begin.stop)) return { status: "failed", reason: "could not start" };
  if (begin.stop) return { status: "stopped", stop: begin.stop };
  const runId = begin.run_id!;

  const style = briefStyle(settings.style);
  let cost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let parsed: { headline: string; body: string } | null = null;
  let facts: BriefFacts | null = null;
  let errorNote: string | null = null;

  try {
    facts = await a.facts();
    if (isQuietDay(facts)) {
      parsed = quietBrief(facts);
    } else {
      const client = new Anthropic({ apiKey: a.apiKey, maxRetries: 1, timeout: 50_000 });
      const response = await client.messages.create({
        model: settings.model,
        // The model thinks before it writes and that thinking is counted in
        // max_tokens, so the cap leaves room for both. Low effort keeps the
        // thinking short: the facts are already gathered and worded.
        max_tokens: MAX_TOKENS,
        output_config: { effort: "low" },
        system: briefSystem({ company: facts.company, owner: facts.owner, style, direction: settings.direction }),
        messages: [{ role: "user", content: briefUser(facts) }],
      });
      cost = costUsd(settings.model, response.usage);
      inputTokens = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
      outputTokens = response.usage.output_tokens;
      if (response.stop_reason === "refusal") errorNote = "refusal";
      // A brief that ran out of room is cut off mid-thought: never save it.
      else if (response.stop_reason === "max_tokens") errorNote = "ran out of room";
      else {
        const text = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        parsed = parseBrief(text);
        if (!parsed) errorNote = "the answer had no headline or no body";
      }
    }
  } catch (error) {
    errorNote = error instanceof Anthropic.APIError ? `api ${error.status ?? "connection"}` : "unexpected error";
  }

  const ok = !!parsed && !errorNote;
  const saved = await a.finish({
    runId,
    ok,
    style: style.key,
    headline: ok ? parsed!.headline : null,
    body: ok ? parsed!.body : null,
    facts: ok ? (facts as unknown as Json) : null,
    model: settings.model,
    inputTokens,
    outputTokens,
    costUsd: Math.min(Number(cost.toFixed(4)), 5),
    error: errorNote,
  });
  if (!ok) return { status: "failed", reason: errorNote ?? "unknown" };
  if (!saved) return { status: "failed", reason: "could not save" };
  return { status: "written", costUsd: cost };
}

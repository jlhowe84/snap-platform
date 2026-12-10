import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { todayIn } from "@/lib/dates";
import type { DayTotal } from "@/lib/orders/view";
import { gatherBriefFacts } from "./gather";
import { readBriefSettings, writeBrief, type Begin } from "./write";

/** The brief is written once the company's clock passes this hour. */
export const BRIEF_HOUR = 5;

function hourIn(timeZone: string, now: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
}

// The morning job, run by Vercel Cron (no signed-in person, so the service
// role). For each company that has the brief switched on and no brief yet
// today, it reads the facts and writes one. The database refuses a second
// brief for the same day, so an extra run does nothing.
export async function runOwnerBriefs(now: Date = new Date()): Promise<{ written: number; stopped: number; failed: number }> {
  const admin = createAdminClient();
  const apiKey = serverEnv().ANTHROPIC_API_KEY;
  const { data: companies } = await admin.from("companies").select("id, name, time_zone");
  const tally = { written: 0, stopped: 0, failed: 0 };

  for (const company of companies ?? []) {
    if (hourIn(company.time_zone, now) < BRIEF_HOUR) continue;
    const today = todayIn(company.time_zone, now);
    const settings = await readBriefSettings(admin, company.id);
    if (!settings.enabled) continue;

    const outcome = await writeBrief({
      apiKey,
      settings,
      begin: async () => {
        const { data, error } = await admin.rpc("owner_brief_begin_server", { p_company: company.id, p_date: today });
        return error ? null : ((data ?? {}) as Begin);
      },
      facts: () =>
        gatherBriefFacts({
          db: admin,
          companyId: company.id,
          companyName: company.name,
          timeZone: company.time_zone,
          today,
          now,
          orderTotals: async (from, to) => {
            const { data, error } = await admin.rpc("order_daily_totals_for", { p_company: company.id, p_from: from, p_to: to });
            return error ? null : ((data ?? []) as DayTotal[]);
          },
        }),
      finish: async (f) => {
        const { error } = await admin.rpc("owner_brief_finish_server", {
          p_company: company.id,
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

    if (outcome.status === "written") tally.written++;
    else if (outcome.status === "stopped") tally.stopped++;
    else tally.failed++;
  }
  return tally;
}

// The models an owner may pick to write the brief, with a rough price for
// one brief so the choice is an informed one. Pure.

import { costUsd, pricedModels } from "@/lib/ask/pricing";

/** A typical brief: the facts and instructions going in; a little thinking and the post coming out. */
export const TYPICAL_BRIEF = { input_tokens: 4500, output_tokens: 1500 };

const NAMES: Record<string, string> = {
  "claude-haiku-5-5": "Fast",
  "claude-sonnet-5-5": "Balanced",
  "claude-opus-5-5": "Strongest writer",
};

export function roughCost(model: string): string {
  const usd = costUsd(model, TYPICAL_BRIEF);
  if (usd < 0.01) return "under 1 cent a brief";
  const cents = Math.round(usd * 100);
  return `about ${cents} cent${cents === 1 ? "" : "s"} a brief`;
}

export function briefModelChoices(): { id: string; label: string }[] {
  return pricedModels().map((id) => ({ id, label: `${NAMES[id] ?? id} (${roughCost(id)})` }));
}

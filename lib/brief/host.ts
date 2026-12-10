// The brief host: a pilot that lets the owner hear the morning brief from a
// talking face (Nuance Live) and ask about it out loud. Pure: what the host
// is told, the one tool it may call, and what that tool hands back.
//
// Rules this file keeps:
// - The prompt is the same for every call and every company. Nuance reviews
//   each new prompt and tool list and limits reviews per day, so the day's
//   figures never go in the prompt; they come back from the tool.
// - The host reads and never writes: the saved brief here, and the lookups
//   in ./host-lookups.ts for jobs, the calendar, production, makeups and crew.
// - Links are left out: everything the host says is spoken aloud.

import type { NuanceLiveTool, SessionTokenRequest } from "@nuancelabs/js-sdk";
import { HOST_LOOKUP_TOOLS } from "./host-lookups";

export const HOST_PERSONAS = [
  { id: "sam", name: "Sam" },
  { id: "sonia", name: "Sonia" },
  { id: "mira", name: "Mira" },
] as const;
export type HostPersonaId = (typeof HOST_PERSONAS)[number]["id"];
export const DEFAULT_HOST_PERSONA: HostPersonaId = "sonia";

export const isHostPersona = (x: unknown): x is HostPersonaId => HOST_PERSONAS.some((p) => p.id === x);
export const hostPersona = (id: string) => HOST_PERSONAS.find((p) => p.id === id) ?? HOST_PERSONAS[0];

/** A call ends by itself after this long, so a forgotten tab cannot spend credits. */
export const HOST_MAX_SECONDS = 300;

/** The most one tool result may hold, by Nuance's limit. */
export const HOST_RESULT_LIMIT = 24_000;

export const HOST_TOOL_NAME = "get_morning_brief";

export const HOST_TOOL: NuanceLiveTool = {
  type: "function",
  name: HOST_TOOL_NAME,
  description:
    "Gets this morning's brief for the business owner: the headline, the brief in plain words, and the figures it was written from. Call it once at the start, and again only if asked to check a figure.",
  parameters: { type: "object", properties: {} },
};

/** Who the host is. Fixed wording: only the host's own name changes with the face. */
export function hostPrompt(personaName: string): string {
  return [
    `You are ${personaName}, the morning host for the owner of a small photography business. You are warm, brisk and plain-spoken, like a good radio host talking with one person.`,
    "Your backend can fetch this morning's brief with get_morning_brief, and it can look things up in the business's own records: jobs, the calendar of photo days, production, makeup sessions and crew staffing. When asked to start, fetch the brief and walk the owner through it in about ninety seconds: what needs them first, then the rest, most important first.",
    "After that, talk with the owner about whatever they ask. For anything about a job, a date, production, makeups or staffing, hand the question to your backend and then say what it found, shortly. Give the headline first and offer more, since a long list is hard to follow by ear.",
    "Every number, name and date you say must come from what your backend returned in this call. If it is not there, say you do not have it. Never guess, and never round a figure differently from how it is written.",
    "You only report. You cannot change, send, book or approve anything, and you do not give advice on money, tax, legal or medical matters. Speak in plain sentences with no lists, links or symbols.",
  ].join("\n");
}

const HOST_TOOL_INSTRUCTIONS = [
  "Use get_morning_brief to read this morning's brief. If it reports that no brief exists, say so in one sentence and offer to look things up instead.",
  "Use calendar for what is coming up or what is on a day, find_jobs then get_job for one job, production_status for production, makeups for makeup and retake sessions, and staffing for who is working.",
  "Dates are written YYYY-MM-DD. Today's date is given in a note at the start of the call; work out days like \"Saturday\" or \"next week\" from it. Ask for the smallest range that answers the question.",
  "Say figures, names and dates exactly as returned. Answer in two or three sentences unless asked for more.",
].join(" ");

/** The host's tools, in a fixed order: the brief, then the lookups. */
export const HOST_TOOLS: NuanceLiveTool[] = [HOST_TOOL, ...HOST_LOOKUP_TOOLS];

/** The opening line the page sends once the host is in view; the host never speaks first. */
export const HOST_OPENING = "Greet the owner in one short sentence, then fetch this morning's brief and walk them through it.";

/** The note the page sends first, so the host can work out days from today. */
export const hostDateNote = (todayLabel: string) => `Today is ${todayLabel}.`;

/** What the server sends Nuance to mint the one-call token. */
export function hostTokenRequest(persona: HostPersonaId, endUserId: string): SessionTokenRequest {
  return {
    personality: { persona_id: persona, system_prompt: hostPrompt(hostPersona(persona).name) },
    end_user_id: endUserId,
    interface_setup: {
      delegation: {
        type: "responses",
        responses: { model: "default", instructions: HOST_TOOL_INSTRUCTIONS, tools: HOST_TOOLS },
      },
      runtime_tools: { end_call: true },
      // The host never looks at the camera, and the camera is not recorded.
      video: { input: { camera: false } },
    },
  };
}

/** The brief's Markdown as words to be spoken: no headings marks, bullets, bold or links. */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/\r/g, "")
    .replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .split("\n")
    .map((line) => line.trim().replace(/^#{1,6}\s+/, "").replace(/^[-*•]\s+/, "").replace(/^\d{1,2}[.)]\s+/, ""))
    .filter(Boolean)
    .join("\n");
}

/** The saved figures without their page links, which mean nothing out loud. */
export function withoutLinks(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutLinks);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (k !== "link") out[k] = withoutLinks(v);
    return out;
  }
  return value;
}

export type HostBrief = { date: string; headline: string; brief: string; figures?: unknown } | { none: true; note: string };

/**
 * What the tool hands the host. The figures ride along so follow-up questions
 * have something exact to answer from; they are dropped if the whole result
 * would not fit in one tool result.
 */
export function hostBriefResult(row: { brief_date: string; headline: string; body: string; facts: unknown } | null): HostBrief {
  if (!row) return { none: true, note: "No morning brief has been written yet." };
  const base = { date: row.brief_date, headline: row.headline, brief: spokenText(row.body) };
  const full = { ...base, figures: withoutLinks(row.facts) };
  if (JSON.stringify(full).length <= HOST_RESULT_LIMIT) return full;
  if (JSON.stringify(base).length <= HOST_RESULT_LIMIT) return base;
  return { ...base, brief: base.brief.slice(0, HOST_RESULT_LIMIT - 500) };
}

/** Plain words for a refusal from Nuance when a call cannot start. */
export function hostRefusal(status: number, code: string | null): string {
  if (status === 401) return "Nuance did not accept the API key. Check NUANCE_API_KEY in Vercel.";
  if (code === "credits_spent") return "Today's Nuance credits are used up. They renew overnight, at midnight UTC.";
  if (code === "concurrency_limit") return "Another call is still open on the Nuance account. Give it a minute and try again.";
  if (code === "start_limit") return "Too many calls were started this hour. Try again a little later.";
  if (code === "capacity_unavailable" || code === "busy" || status === 503) return "Nuance has no room right now. Try again in a minute.";
  if (code === "app_review_held") return "Nuance is still reviewing the host's instructions. Try again later today.";
  if (code === "organization_paused" || code === "policy_curfew") return "Nuance has paused new calls on this account. Their platform page says why.";
  if (status === 400 || status === 422) return `Nuance turned the host's setup down (${code ?? status}). Please tell the person who looks after the platform.`;
  return "The host could not be started this time. Try again in a minute.";
}

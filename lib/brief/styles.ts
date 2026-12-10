// The house styles the morning brief can be written in, and the owner's own
// note on top. Pure: the Settings form, the prompt and the tests share it.

export type BriefStyle = { key: string; name: string; hint: string; guide: string };

export const BRIEF_STYLES: BriefStyle[] = [
  {
    key: "newsletter",
    name: "Newsletter",
    hint: "A headline, a short opener, three to five linked items, then one thing to do first.",
    guide:
      "Write a short morning newsletter. Open with two or three warm sentences that sum up the day. Then three to five short items, each under a small heading (a line starting with ##), each one or two sentences with its link. Close with a heading \"Do this first\" and one sentence naming the single most useful thing to do, with its link.",
  },
  {
    key: "bullets",
    name: "Quick bullets",
    hint: "No prose. One line per item, most pressing first, each with its link.",
    guide:
      "Write a tight list and nothing else: one opening sentence, then four to eight bullets (a dash per line), most pressing first. Each bullet is one plain line that starts with the number or name that matters and ends with its link. No headings.",
  },
  {
    key: "story",
    name: "Story of the day",
    hint: "Reads like a short blog post built around the one thing that matters most today.",
    guide:
      "Write a short blog post of three or four paragraphs. Pick the one thing that matters most today and build the post around it, weaving the other items in as they relate. Link names and numbers in the flow of the sentences. Finish with a one-line list under the heading \"Also on the radar\" for anything left over.",
  },
  {
    key: "scoreboard",
    name: "Scoreboard",
    hint: "Numbers first: money, photo days, support and production, a line of comment on each.",
    guide:
      "Write a scoreboard. Use four small headings (lines starting with ##): Money, Photo days, Customers, Production. Under each, lead with the figure in bold, then one sentence of comment and the link. Leave out a heading when its figures are missing. End with one sentence on what to watch.",
  },
];

export const DEFAULT_BRIEF_STYLE = "newsletter";

export function briefStyle(key: unknown): BriefStyle {
  return BRIEF_STYLES.find((s) => s.key === key) ?? BRIEF_STYLES[0];
}

/** The longest "write it like this" note the owner may save. */
export const MAX_DIRECTION = 600;

/** The owner's note, tidied: one paragraph, no control characters, capped. */
export function cleanDirection(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_DIRECTION);
}

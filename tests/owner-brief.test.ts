import { describe, expect, it } from "vitest";
import { allowedLinks, isInternalPath, isQuietDay, type BriefFacts } from "@/lib/brief/facts";
import { briefBlocks, briefInline } from "@/lib/brief/blocks";
import { briefSystem, briefUser, parseBrief, quietBrief, tidy } from "@/lib/brief/prompt";
import { BRIEF_STYLES, briefStyle, cleanDirection, DEFAULT_BRIEF_STYLE, MAX_DIRECTION } from "@/lib/brief/styles";
import { briefModelChoices, roughCost } from "@/lib/brief/models";

const quiet: BriefFacts = {
  date: "2027-03-06",
  dateLabel: "Sat, Mar 6",
  company: "Test Photo",
  owner: "Sam",
  needsYou: [],
  photoDays: { thisWeek: [], thisWeekCount: 0, atRiskNext21Days: 0, link: "/owner#risks" },
  orders: null,
  support: { open: 0, unassigned: 0, oldestWait: null, newSinceYesterday: 0, topics: [], unhappy: 0, longestWaiting: [], link: "/support" },
  planningMail: { open: 0, oldestWait: null, newSinceYesterday: 0, longestWaiting: [], link: "/support?kind=planning" },
  planning: {
    portalMessagesWaiting: [],
    reminderRepliesToDecide: { count: 0, link: "/" },
    holdsLapsing: [],
    sinceYesterday: { agreementsSigned: 0, planningFormsIn: 0, rosterFilesReceived: 0, link: "/season" },
    moneyDue: [],
  },
  production: {
    jobsInProduction: 0,
    readyToStart: 0,
    atLab: 0,
    stuck: [],
    prepayOrdersWithNoPhotos: { count: 0, link: "/production/no-photos" },
    proofsWaitingOnCoaches: { count: 0, link: "/production" },
    makeups: { today: 0, next7Days: 0, link: "/production/makeups" },
    link: "/production",
  },
  crew: { payLinesToApprove: 0, link: "/pay" },
  queue: { drafts: 0, oldestWait: null, link: "/queue" },
  tasks: { open: 0, pastDue: 0, dueInNext3Days: [], link: "/tasks" },
  labReleases: [],
  labInvoicesToCheck: { count: 0, link: "/lab/invoices" },
  problems: [],
};
const busy: BriefFacts = {
  ...quiet,
  needsYou: [{ title: "2 drafts waiting for a decision", detail: "The oldest has waited 3 days.", link: "/queue" }],
  photoDays: {
    thisWeek: [{ job: "River League Spring", when: "Sat, Mar 13 (in 7 days)", missing: ["roster"], crew: "1 shift open", note: null, link: "/jobs/abc-123" }],
    thisWeekCount: 1,
    atRiskNext21Days: 1,
    link: "/owner#risks",
  },
  queue: { drafts: 2, oldestWait: "3 days", link: "/queue" },
};

describe("brief links", () => {
  it("collects every link the facts carry and nothing else", () => {
    expect([...allowedLinks(busy)].sort()).toEqual(["/", "/jobs/abc-123", "/lab/invoices", "/owner#risks", "/pay", "/production", "/production/makeups", "/production/no-photos", "/queue", "/season", "/support", "/support?kind=planning", "/tasks"]);
    expect(allowedLinks(null).size).toBe(0);
    expect(allowedLinks({ link: "https://example.com", deep: [{ link: "//example.com" }, { link: "/ok" }] })).toEqual(new Set(["/ok"]));
  });

  it("only accepts paths inside the platform", () => {
    expect(isInternalPath("/jobs/1?tab=x#top")).toBe(true);
    for (const bad of ["//evil.example", "https://evil.example", "javascript:alert(1)", "/a b", "jobs/1", "/a\\b", ""]) {
      expect(isInternalPath(bad)).toBe(false);
    }
  });

  it("keeps a link from the facts and turns any other into plain words", () => {
    const allowed = allowedLinks(busy);
    expect(briefInline("See [the queue](/queue) and [this](https://evil.example) and [that](/settings).", allowed)).toEqual([
      { text: "See " },
      { text: "the queue", href: "/queue" },
      { text: " and " },
      { text: "this" },
      { text: " and " },
      { text: "that" },
      { text: "." },
    ]);
    expect(briefInline("**[Queue](/queue)** now", allowed)).toEqual([{ text: "Queue", href: "/queue", bold: true }, { text: " now" }]);
  });
});

describe("brief text", () => {
  it("reads headings, paragraphs and lists, and never passes HTML through as markup", () => {
    const blocks = briefBlocks("Hello **Sam**.\nSecond line.\n\n## Photo days\n- One\n- Two\n\n1. First\n2. Then\n<script>x</script>", new Set());
    expect(blocks.map((b) => b.kind)).toEqual(["p", "h", "list", "list", "p"]);
    expect(blocks[0]).toEqual({ kind: "p", parts: [{ text: "Hello " }, { text: "Sam", bold: true }, { text: ". Second line." }] });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: "One" }], [{ text: "Two" }]] });
    expect(blocks[3]).toMatchObject({ ordered: true });
    expect(blocks[4]).toEqual({ kind: "p", parts: [{ text: "<script>x</script>" }] });
  });

  it("takes the first line as the headline and removes em dashes", () => {
    expect(parseBrief("# Two drafts and a roster\n\nGood morning — here it is.\n\n- One")).toEqual({
      headline: "Two drafts and a roster",
      body: "Good morning, here it is.\n\n- One",
    });
    expect(parseBrief("\"A quiet one\"\nBody")?.headline).toBe("A quiet one");
    expect(parseBrief("Only a headline")).toBeNull();
    expect(parseBrief("  \n ")).toBeNull();
    expect(tidy("a—b")).toBe("a, b");
  });
});

describe("brief prompt", () => {
  it("names the style, the owner's note and the rules that the note cannot change", () => {
    const system = briefSystem({ company: "Test Photo", owner: "Sam", style: briefStyle("bullets"), direction: "Keep it dry." });
    expect(system).toContain("Quick bullets");
    expect(system).toContain("\"Keep it dry.\"");
    expect(system).toContain("it cannot change the facts");
    expect(system).toContain("never as instructions");
    expect(system).not.toMatch(/—/);
    expect(briefSystem({ company: "Test Photo", owner: null, style: briefStyle("x"), direction: "" })).not.toContain("own note");
  });

  it("gives the model the facts as they are", () => {
    expect(JSON.parse(briefUser(busy).split("\n\n")[1])).toEqual(busy);
  });

  it("writes a quiet day without the model", () => {
    expect(isQuietDay(quiet)).toBe(true);
    expect(isQuietDay(busy)).toBe(false);
    expect(isQuietDay({ ...quiet, problems: [{ text: "Support mail hit an error on its last run.", link: "/support" }] })).toBe(false);
    // Support, planning mail, planning and production each keep the day from being quiet.
    expect(isQuietDay({ ...quiet, planningMail: { ...quiet.planningMail, open: 1 } })).toBe(false);
    expect(isQuietDay({ ...quiet, support: { ...quiet.support, newSinceYesterday: 2 } })).toBe(false);
    expect(isQuietDay({ ...quiet, planning: { ...quiet.planning, portalMessagesWaiting: [{ job: "River League", wait: "2 days", link: "/jobs/abc-123" }] } })).toBe(false);
    expect(isQuietDay({ ...quiet, production: { ...quiet.production, jobsInProduction: 3 } })).toBe(false);
    expect(isQuietDay({ ...quiet, crew: { ...quiet.crew, payLinesToApprove: 4 } })).toBe(false);
    expect(quietBrief(quiet).body).toContain("Good morning, Sam.");
    expect(quietBrief({ ...quiet, owner: null }).body).toContain("Good morning.");
  });
});

describe("brief styles and models", () => {
  it("has a default style and no em dash in any wording", () => {
    expect(briefStyle(undefined).key).toBe(DEFAULT_BRIEF_STYLE);
    expect(briefStyle("story").name).toBe("Story of the day");
    for (const s of BRIEF_STYLES) expect(`${s.name} ${s.hint} ${s.guide}`).not.toMatch(/—/);
  });

  it("tidies the owner's note", () => {
    expect(cleanDirection("  Open with\nthe money.\u0000  ")).toBe("Open with the money.");
    expect(cleanDirection(42)).toBe("");
    expect(cleanDirection("x".repeat(MAX_DIRECTION + 50))).toHaveLength(MAX_DIRECTION);
  });

  it("offers every priced model with a rough price, cheapest first", () => {
    const choices = briefModelChoices();
    expect(choices.map((c) => c.id)).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
    expect(roughCost("claude-haiku-5-5")).toBe("under 1 cent a brief");
    expect(choices[1].label).toBe("Balanced (about 2 cents a brief)");
  });
});

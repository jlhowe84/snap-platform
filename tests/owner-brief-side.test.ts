import { describe, expect, it } from "vitest";
import { briefArchive, briefChanges, briefDue, briefGlance, briefWaiting, briefWeek, monthGrid } from "@/lib/brief/side";

const before = {
  orders: { yesterday: { orders: 20, gross: "$900" }, last7Days: { orders: 100, gross: "$5,000" }, versusLastYear: "up 12%", link: "/orders" },
  support: { open: 9, unassigned: 2, oldestWait: "1 day", link: "/support" },
  planningMail: { open: 1, oldestWait: "5 days", link: "/support?kind=planning" },
  photoDays: {
    thisWeekCount: 2,
    atRiskNext21Days: 3,
    link: "/owner#risks",
    thisWeek: [
      { job: "River League", missing: ["roster", "schedule"], link: "/jobs/a" },
      { job: "Hill Club", missing: ["form"], link: "/jobs/b" },
    ],
  },
  queue: { drafts: 2, oldestWait: "3 days", link: "/queue" },
  tasks: { open: 10, pastDue: 0, link: "/tasks" },
  production: { jobsInProduction: 4, atLab: 80, link: "/production" },
};
const now = {
  ...before,
  support: { ...before.support, open: 12 },
  queue: { drafts: 0, oldestWait: null, link: "/queue" },
  photoDays: {
    ...before.photoDays,
    thisWeek: [
      { job: "River League", missing: ["schedule"], link: "/jobs/a" },
      { job: "River League", missing: ["schedule"], link: "/jobs/a" },
      { job: "Hill Club", missing: [], link: "/jobs/b" },
      { job: "New League", missing: ["roster"], link: "/jobs/c" },
    ],
  },
};

describe("beside the brief", () => {
  it("shows the day's figures with their pages, and skips what a brief never saved", () => {
    const g = briefGlance(now);
    expect(g.find((x) => x.label === "Support open")).toEqual({ label: "Support open", value: "12", note: "oldest 1 day", href: "/support" });
    expect(g.find((x) => x.label === "Last 7 days")).toEqual({ label: "Last 7 days", value: "$5,000", note: "up 12% on last year", href: "/orders" });
    expect(g.find((x) => x.label === "In production")?.note).toBe("80 at the lab");
    // An older brief without production or planning mail simply has fewer tiles.
    const old = briefGlance({ support: { open: 4, link: "/support" } });
    expect(old.map((x) => x.label)).toEqual(["Support open"]);
    expect(briefGlance(null)).toEqual([]);
    // A stored link that is not a page inside the platform is never used.
    expect(briefGlance({ support: { open: 1, link: "https://evil.example" } })[0].href).toBe("/support");
  });

  it("says what moved since the brief before, worse first", () => {
    const c = briefChanges(now, before);
    expect(c.map((x) => x.text)).toEqual([
      "Open support went from 9 to 12.",
      "River League is still missing its schedule.",
      "Drafts to decide went from 2 to 0.",
      "River League: the roster is in.",
      "Hill Club: the form is in.",
    ]);
    expect(c[0]).toMatchObject({ href: "/support", tone: "worse" });
    expect(c[1]).toMatchObject({ href: "/jobs/a", tone: "same" });
    expect(briefChanges(now, null)).toEqual([]);
    expect(briefChanges(now, now)).toEqual([{ text: "River League is still missing its schedule.", href: "/jobs/a", tone: "same" }, { text: "New League is still missing its roster.", href: "/jobs/c", tone: "same" }]);
    expect(briefChanges(now, before, 2)).toHaveLength(2);
  });

  it("files briefs by year, month and day, one line a day", () => {
    const tree = briefArchive([
      { brief_date: "2027-01-02", headline: "Third take" },
      { brief_date: "2027-01-02", headline: "Second take" },
      { brief_date: "2026-12-31", headline: "Year end" },
      { brief_date: "2026-12-10", headline: "Tenth" },
      { brief_date: "2026-11-30", headline: "November" },
    ]);
    expect(tree.map((y) => [y.year, y.count])).toEqual([["2027", 1], ["2026", 3]]);
    expect(tree[0].months[0]).toEqual({ key: "2027-01", name: "January", days: [{ day: "2027-01-02", headline: "Third take", takes: 2 }] });
    expect(tree[1].months.map((m) => [m.name, m.days.length])).toEqual([["December", 2], ["November", 1]]);
    expect(briefArchive([])).toEqual([]);
  });

  it("lays a month out in weeks from Sunday", () => {
    const dec = monthGrid("2026-12");
    expect(dec[0]).toEqual([null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(dec.at(-1)).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null]);
    expect(monthGrid("2027-02").flat().filter(Boolean)).toHaveLength(28);
  });

  it("lists the week's photo days, who has waited longest and what comes due, from the brief's own facts", () => {
    const facts = {
      photoDays: {
        thisWeek: [
          { job: "River League", when: "Sat, Dec 12 (in 2 days)", missing: ["roster"], crew: "1 shift open", note: null, link: "/jobs/a" },
          { job: "Hill Club", when: "Tue, Dec 15 (in 5 days)", missing: [], crew: "2 shifts open", note: "still planned in Notion, so the platform has nothing to check yet", link: "/jobs/b" },
          { job: "Lake Club", when: "Wed, Dec 16 (in 6 days)", missing: [], crew: "fully staffed", note: null, link: "/jobs/c" },
          { job: "No link", when: "Wed", missing: [], crew: "", link: "https://evil.example" },
        ],
      },
      support: { longestWaiting: [{ subject: "Where is my order", from: "Pat Lee", about: "Orders", wait: "2 days", link: "/support/1" }, { subject: "Gallery code", from: null, about: null, wait: "1 day", link: "/support/2" }] },
      planningMail: { longestWaiting: [{ subject: "Field change", from: "Coach Kim", about: null, wait: "6 days", link: "/support/3" }] },
      planning: {
        portalMessagesWaiting: [{ job: "River League", wait: "3 days", link: "/jobs/a" }],
        holdsLapsing: [{ job: "Hill Club", lapses: "Mon, Dec 14 (in 4 days)", link: "/jobs/b" }],
        moneyDue: [{ title: "Rebate", job: "Lake Club", due: "was due Dec 1, 2026", amount: "$420", direction: "out", link: "/obligations" }],
      },
      labReleases: [{ job: "Lake Club", due: "Fri, Dec 11 (tomorrow)", link: "/production/c" }],
      tasks: { dueInNext3Days: [{ title: "Import photos", job: "Lake Club", due: "Thu, Dec 10 (today)", link: "/production/c" }] },
    };
    expect(briefWeek(facts).map((d) => [d.job, d.tone, d.missing.length, !!d.note])).toEqual([["River League", "worse", 1, false], ["Hill Club", "same", 0, true], ["Lake Club", "better", 0, false]]);
    // One from each desk in turn, so support does not crowd out a league.
    expect(briefWaiting(facts).map((w) => [w.desk, w.who, w.wait])).toEqual([
      ["Planning mail", "Coach Kim", "6 days"],
      ["Portal", "River League", "3 days"],
      ["Support", "Pat Lee", "2 days"],
      ["Support", "Someone", "1 day"],
    ]);
    expect(briefWaiting(facts, 2)).toHaveLength(2);
    expect(briefDue(facts).map((d) => [d.kind, d.what, d.job])).toEqual([
      ["Lab release", "Orders go to the lab", "Lake Club"],
      ["Held date", "Held date lapses", "Hill Club"],
      ["Money", "Rebate, $420", "Lake Club"],
      ["Task", "Import photos", "Lake Club"],
    ]);
    // A brief saved before these facts existed has nothing to list.
    expect([briefWeek({}), briefWaiting(null), briefDue({ tasks: {} })]).toEqual([[], [], []]);
  });
});

import { describe, expect, it } from "vitest";
import { startOfDayIn } from "@/lib/dates";
import { ownerNeeds, pickNeeds, type NeedFacts } from "@/lib/owner/view";
import { dayBefore, daysOutLabel, focusFor, groupDays, oldestLabel, sectionOrder, weekEnd } from "@/lib/today/view";

describe("today: who the page is for", () => {
  it("takes the widest role a person has", () => {
    expect(focusFor(["support", "owner"])).toBe("owner");
    expect(focusFor(["admin"])).toBe("owner");
    expect(focusFor(["office", "support", "crew"])).toBe("office");
    expect(focusFor(["support"])).toBe("support");
  });

  it("gives every role the same sections, in its own order", () => {
    const all = [...sectionOrder("owner")].sort();
    expect([...sectionOrder("office")].sort()).toEqual(all);
    expect([...sectionOrder("support")].sort()).toEqual(all);
    expect(sectionOrder("owner").slice(0, 2)).toEqual(["today", "needs"]);
    expect(sectionOrder("office")[0]).toBe("today");
    expect(sectionOrder("support").slice(0, 2)).toEqual(["tiles", "notes"]);
  });
});

describe("today: coming photo days", () => {
  // 2026-12-02 is a Wednesday.
  it("ends a week on Saturday", () => {
    expect(weekEnd("2026-12-02")).toBe("2026-12-05");
    expect(weekEnd("2026-12-05")).toBe("2026-12-05");
    expect(weekEnd("2026-12-06")).toBe("2026-12-12");
  });

  it("groups by this week, next week and later, and drops empty groups", () => {
    const days = ["2026-12-03", "2026-12-05", "2026-12-06", "2026-12-12", "2026-12-13", "2027-03-01"].map((date) => ({ date }));
    const g = groupDays(days, "2026-12-02");
    expect(g.map((x) => [x.key, x.days.length])).toEqual([["this_week", 2], ["next_week", 2], ["later", 2]]);
    expect(groupDays([{ date: "2027-03-01" }], "2026-12-02").map((x) => x.key)).toEqual(["later"]);
    expect(groupDays([], "2026-12-02")).toEqual([]);
  });

  it("words how far off a day is", () => {
    expect(daysOutLabel("2026-12-02", "2026-12-02")).toBe("today");
    expect(daysOutLabel("2026-12-02", "2026-12-03")).toBe("tomorrow");
    expect(daysOutLabel("2026-12-02", "2026-12-09")).toBe("in 7 days");
    expect(dayBefore("2026-12-01")).toBe("2026-11-30");
  });
});

describe("today: waits", () => {
  it("words the oldest wait, or nothing when there is none", () => {
    const now = new Date("2026-12-02T18:00:00Z");
    expect(oldestLabel("2026-12-02T15:00:00Z", now)).toBe("oldest 3 hours");
    expect(oldestLabel("2026-11-29T15:00:00Z", now)).toBe("oldest 3 days");
    expect(oldestLabel(null, now)).toBeNull();
  });
});

describe("start of a day in a time zone", () => {
  it("is midnight on the wall clock there, summer and winter", () => {
    expect(startOfDayIn("America/New_York", "2026-12-02").toISOString()).toBe("2026-12-02T05:00:00.000Z");
    expect(startOfDayIn("America/New_York", "2026-07-04").toISOString()).toBe("2026-07-04T04:00:00.000Z");
    expect(startOfDayIn("UTC", "2026-07-04").toISOString()).toBe("2026-07-04T00:00:00.000Z");
  });

  it("lands on midnight on the days the clocks change", () => {
    // Clocks go forward 2026-03-08 and back 2026-11-01 in New York.
    expect(startOfDayIn("America/New_York", "2026-03-08").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(startOfDayIn("America/New_York", "2026-03-09").toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(startOfDayIn("America/New_York", "2026-11-01").toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(startOfDayIn("America/New_York", "2026-11-02").toISOString()).toBe("2026-11-02T05:00:00.000Z");
  });
});

describe("owner needs", () => {
  const quiet: NeedFacts = {
    syncError: false, syncStale: false, syncHours: 2, thisWeek: [], drafts: 0, draftHours: 0,
    supportOpen: 0, supportUnassigned: 0, supportHours: 0, labToCheck: 0, lateTasks: 0, openTasks: 0, risksHref: "/owner#risks",
  };

  it("has nothing to show when all is quiet", () => {
    expect(pickNeeds(ownerNeeds(quiet))).toEqual([]);
  });

  it("puts a sync error first and keeps to three", () => {
    const picked = pickNeeds(
      ownerNeeds({ ...quiet, syncError: true, thisWeek: [{ name: "Job A", dateLabel: "Dec 4, 2026" }], drafts: 2, labToCheck: 1, lateTasks: 3, openTasks: 9 }),
    );
    expect(picked.map((n) => n.key)).toEqual(["sync", "week", "drafts"]);
    expect(picked[1].href).toBe("/owner#risks");
    expect(picked[1].detail).toBe("Job A (Dec 4, 2026)");
  });

  it("leaves support out until the oldest message has waited a day", () => {
    expect(pickNeeds(ownerNeeds({ ...quiet, supportOpen: 4, supportHours: 5 }))).toEqual([]);
    expect(pickNeeds(ownerNeeds({ ...quiet, supportOpen: 4, supportHours: 30 })).map((n) => n.key)).toEqual(["support"]);
  });
});

import { deadlines } from "@/lib/today/view";
import { helperProblems, syncProblems, type SyncFact } from "@/lib/today/health";

describe("today: coming due", () => {
  it("puts owed money and date holds in one list, soonest first, and skips owed rows with no date", () => {
    const list = deadlines(
      [
        { id: "a", title: "Rebate", due_on: "2026-12-10", amount: 412.5, direction: "owed_out", job_id: "j1", jobName: "Job One" },
        { id: "b", title: "Sponsorship", due_on: null, amount: 100, direction: "owed_out", job_id: "j1", jobName: "Job One" },
        { id: "c", title: "Facility fee", due_on: "2026-11-28", amount: null, direction: "owed_in", job_id: "j2", jobName: null },
      ],
      [{ id: "h", expires_on: "2026-12-04", job_id: "j3", jobName: "Job Three" }],
    );
    expect(list.map((d) => d.key)).toEqual(["owed:c", "hold:h", "owed:a"]);
    expect(list[0].detail).toBe("amount not set");
    expect(list[1]).toMatchObject({ title: "Date hold runs out", detail: "Job Three", href: "/jobs/j3" });
    expect(list[2].detail).toBe("Job One · $412.50 to pay");
  });
});

describe("today: health line", () => {
  const now = new Date("2026-12-02T18:00:00Z");
  const fact = (more: Partial<SyncFact>): SyncFact => ({
    key: "gmail", name: "Support mail", href: "/support", on: true, lastSuccessAt: "2026-12-02T17:55:00Z", lastError: null, staleAfterHours: 1, ...more,
  });

  it("says nothing while everything runs, and nothing about a sync that is off", () => {
    expect(syncProblems([fact({})], now)).toEqual([]);
    expect(syncProblems([fact({ on: false, lastSuccessAt: null, lastError: "boom" })], now)).toEqual([]);
  });

  it("names an error, a sync that never ran, and one that stalled", () => {
    expect(syncProblems([fact({ lastError: "401" })], now)[0].text).toBe("Support mail hit an error on its last run.");
    expect(syncProblems([fact({ lastSuccessAt: null })], now)[0].text).toBe("Support mail is switched on but has not run yet.");
    expect(syncProblems([fact({ lastSuccessAt: "2026-12-02T15:00:00Z" })], now)[0]).toEqual({ key: "gmail", text: "Support mail last ran 3 hours ago.", href: "/support" });
  });

  it("leaves a helper alone over a quiet weekend and speaks up after three days or a missing folder", () => {
    expect(helperProblems([{ name: "iMac", lastSeenAt: "2026-11-30T18:00:00Z" }], now)).toEqual([]);
    expect(helperProblems([{ name: "iMac", lastSeenAt: null }], now)).toEqual([]);
    expect(helperProblems([{ name: "iMac", lastSeenAt: "2026-11-28T18:00:00Z" }], now)[0].text).toBe("The helper on iMac has not reported for 4 days.");
    expect(helperProblems([{ name: "iMac", lastSeenAt: "2026-12-02T17:00:00Z", nas: false }], now)[0].text).toBe("The helper on iMac says the NAS is not mounted.");
  });
});

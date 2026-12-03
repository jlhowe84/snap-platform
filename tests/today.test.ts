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

import { describe, expect, it } from "vitest";
import {
  crewLine,
  dateWindow,
  groupByWeek,
  hasCrew,
  listHref,
  mapsHref,
  matchesSearch,
  monthsWithDays,
  needsStaff,
  parseFilters,
  staffState,
  weekStart,
  type ShiftRow,
} from "@/lib/photo-days/list";

const A = "11111111-1111-4111-8111-111111111111";
const shift = (position: string, status: string, name?: string, station: number | null = null, id = A): ShiftRow => ({
  position,
  status,
  station,
  crew_members: name ? { id, full_name: name } : null,
});

describe("parseFilters", () => {
  it("opens on upcoming and ignores values it does not know", () => {
    expect(parseFilters({})).toEqual({ view: "upcoming", month: null, crew: null, q: "", needsStaff: false });
    expect(parseFilters({ view: "sideways", month: "2026-13", crew: "x", needs: "yes" })).toEqual({
      view: "upcoming",
      month: null,
      crew: null,
      q: "",
      needsStaff: false,
    });
  });
  it("reads each filter", () => {
    expect(parseFilters({ view: "past", month: "2026-10", crew: A, q: " soccer ", needs: "1" })).toEqual({
      view: "past",
      month: "2026-10",
      crew: A,
      q: "soccer",
      needsStaff: true,
    });
  });
});

describe("listHref", () => {
  it("leaves out defaults, and a month replaces the view", () => {
    expect(listHref({ view: "upcoming" })).toBe("/photo-days");
    expect(listHref({ view: "past", q: "a b" })).toBe("/photo-days?view=past&q=a+b");
    expect(listHref({ view: "past", month: "2026-10", needsStaff: true })).toBe("/photo-days?month=2026-10&needs=1");
  });
});

describe("dateWindow", () => {
  it("splits at today", () => {
    expect(dateWindow({ view: "upcoming", month: null }, "2026-11-30")).toEqual({ from: "2026-11-30", to: null });
    expect(dateWindow({ view: "past", month: null }, "2026-12-01")).toEqual({ from: null, to: "2026-11-30" });
    expect(dateWindow({ view: "all", month: null }, "2026-11-30")).toEqual({ from: null, to: null });
  });
  it("covers the whole month, leap years included", () => {
    expect(dateWindow({ view: "upcoming", month: "2028-02" }, "2026-11-30")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});

describe("weeks", () => {
  it("starts the week on Monday so a weekend stays together", () => {
    expect(weekStart("2026-10-03")).toBe("2026-09-28"); // Saturday
    expect(weekStart("2026-10-04")).toBe("2026-09-28"); // Sunday
    expect(weekStart("2026-10-05")).toBe("2026-10-05"); // Monday
  });
  it("groups days in the order given", () => {
    const g = groupByWeek([{ date: "2026-10-03" }, { date: "2026-10-04" }, { date: "2026-10-10" }]);
    expect(g.map((w) => [w.week, w.days.length])).toEqual([
      ["2026-09-28", 2],
      ["2026-10-05", 1],
    ]);
  });
  it("lists months newest first, once each", () => {
    expect(monthsWithDays(["2026-09-12", "2026-10-03", "2026-09-19"])).toEqual(["2026-10", "2026-09"]);
  });
});

describe("crewLine", () => {
  const shifts = [
    shift("poser", "filled", "Pat Poser", 1, "p1"),
    shift("photographer", "filled", "Zed Two", 2, "z"),
    shift("photographer", "draft", "Ann One", 1, "a"),
    shift("photographer", "open"),
    shift("coordinator", "cancelled", "Gone Away", null, "g"),
  ];
  it("groups people by position in the usual order, by station", () => {
    const line = crewLine(shifts);
    expect(line.groups.map((g) => [g.label, g.people.map((p) => p.name)])).toEqual([
      ["Photographers", ["Ann One", "Zed Two"]],
      ["Poser", ["Pat Poser"]],
    ]);
    expect(line.groups[0].people[0].published).toBe(false);
  });
  it("counts open and unpublished shifts and ignores cancelled ones", () => {
    expect(crewLine(shifts)).toMatchObject({ total: 4, assigned: 3, open: 1, unpublished: 1 });
  });
  it("says what the day needs", () => {
    expect(staffState(crewLine(shifts), false)).toEqual({ tone: "warn", label: "1 open" });
    expect(staffState(crewLine([]), false)).toEqual({ tone: "muted", label: "No shifts yet" });
    expect(staffState(crewLine([shift("poser", "draft", "Pat")]), false)).toEqual({ tone: "info", label: "Not published" });
    expect(staffState(crewLine([shift("poser", "filled", "Pat")]), false)).toEqual({ tone: "ok", label: "Fully staffed" });
  });
  it("never calls a past day short", () => {
    expect(staffState(crewLine(shifts), true)).toEqual({ tone: "muted", label: "1 unfilled" });
    expect(staffState(crewLine([shift("poser", "filled", "Pat")]), true)).toEqual({ tone: "ok", label: "1 crew" });
    expect(staffState(crewLine([]), true).label).toBe("No crew recorded");
  });
  it("flags days with no shifts, an empty shift or unpublished shifts", () => {
    expect(needsStaff(crewLine([]))).toBe(true);
    expect(needsStaff(crewLine(shifts))).toBe(true);
    expect(needsStaff(crewLine([shift("poser", "draft", "Pat")]))).toBe(true);
    expect(needsStaff(crewLine([shift("poser", "filled", "Pat")]))).toBe(false);
  });
});

describe("search and crew filter", () => {
  const day = {
    jobName: "Fall Soccer",
    label: "Day 2",
    location_name: "Memorial Park",
    address: "1 Main St",
    city: "Harleysville",
    shifts: [shift("poser", "filled", "Pat Poser"), shift("poser", "cancelled", "Gone Away", null, "g")],
  };
  it("matches every word against job, place and crew", () => {
    expect(matchesSearch(day, "")).toBe(true);
    expect(matchesSearch(day, "soccer park")).toBe(true);
    expect(matchesSearch(day, "pat")).toBe(true);
    expect(matchesSearch(day, "soccer baseball")).toBe(false);
  });
  it("finds a person only on a live shift", () => {
    expect(hasCrew(day.shifts, A)).toBe(true);
    expect(hasCrew(day.shifts, "g")).toBe(false);
  });
});

describe("mapsHref", () => {
  it("builds a search link, or nothing when there is no place", () => {
    expect(mapsHref(["Memorial Park", null, "Harleysville"])).toBe(
      "https://www.google.com/maps/search/?api=1&query=Memorial%20Park%2C%20Harleysville",
    );
    expect(mapsHref([null, undefined])).toBeNull();
  });
});

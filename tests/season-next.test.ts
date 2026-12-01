import { describe, expect, it } from "vitest";
import { nextInLine, type ReleasedDate, type WaitingLeague } from "@/lib/season-next";

const league = (n: number, wantedDate: string | null = null, rank: number | null = n): WaitingLeague => ({
  offerId: `offer-${n}`, orgId: `org-${n}`, name: `League ${n}`, rank, wantedDate,
});
const rel = (date: string, orgId: string | null = "org-9", stations = 2, releasedAt = "2026-12-01T10:00:00Z"): ReleasedDate => ({ date, stations, releasedAt, orgId });
const open = { today: "2026-12-01", hasRoom: () => true };

describe("next in line for a released date", () => {
  it("goes by ranking", () => {
    const [d] = nextInLine([rel("2027-04-17")], [league(3), league(1), league(2)], open);
    expect(d.next.map((l) => l.name)).toEqual(["League 1", "League 2", "League 3"]);
    expect(d.next[0].sameWeekend).toBe(false);
  });

  it("puts a league whose own weekend it is first", () => {
    const [d] = nextInLine([rel("2027-04-17")], [league(1), league(4, "2027-04-17"), league(2)], open);
    expect(d.next.map((l) => [l.name, l.sameWeekend])).toEqual([["League 4", true], ["League 1", false], ["League 2", false]]);
  });

  it("does not offer the date back to the league that gave it up", () => {
    const [d] = nextInLine([rel("2027-04-17", "org-1")], [league(1), league(2)], open);
    expect(d.next.map((l) => l.name)).toEqual(["League 2"]);
  });

  it("skips past dates and dates with no room, and sorts by date", () => {
    const dates = nextInLine([rel("2027-05-08"), rel("2026-11-20"), rel("2027-04-24"), rel("2027-04-17")], [league(1)], {
      today: "2026-12-01",
      hasRoom: (d) => d !== "2027-04-24",
    });
    expect(dates.map((d) => d.date)).toEqual(["2027-04-17", "2027-05-08"]);
  });

  it("adds up stations when two holds on a date were released, and keeps unranked leagues last", () => {
    const [d] = nextInLine(
      [rel("2027-04-17", "org-8", 2, "2026-11-28T09:00:00Z"), rel("2027-04-17", "org-9", 3, "2026-11-30T09:00:00Z")],
      [league(7, null, null), league(5), league(6), league(2)],
      { ...open, limit: 4 },
    );
    expect(d.stations).toBe(5);
    expect(d.releasedAt).toBe("2026-11-30T09:00:00Z");
    expect(d.next.map((l) => l.name)).toEqual(["League 2", "League 5", "League 6", "League 7"]);
  });

  it("shows the date with nobody waiting", () => {
    expect(nextInLine([rel("2027-04-17")], [], open)).toMatchObject([{ date: "2027-04-17", next: [] }]);
  });
});

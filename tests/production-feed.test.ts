import { describe, expect, it } from "vitest";
import { buildFeed, type FeedItem } from "@/lib/production/feed";

const item = (over: Partial<FeedItem>): FeedItem => ({ id: "t", title: "Editing", job_id: "j", job_name: "Job", completed_at: "2027-04-15T15:00:00Z", completed_by: "ray", ...over });

describe("production activity feed", () => {
  it("groups by day in the company's time zone, newest first", () => {
    const f = buildFeed(
      [
        item({ id: "a", completed_at: "2027-04-15T14:00:00Z" }),
        // 2:30 AM UTC on the 15th is still the evening of the 14th in New York.
        item({ id: "b", completed_at: "2027-04-15T02:30:00Z" }),
        item({ id: "c", completed_at: "2027-04-15T18:00:00Z", completed_by: "josh" }),
        item({ id: "d", completed_at: "2027-04-12T18:00:00Z" }),
      ],
      "America/New_York",
      "2027-04-15",
    );
    expect(f.days.map((d) => d.label)).toEqual(["Today", "Yesterday", "Mon, Apr 12, 2027"]);
    expect(f.days[0].items.map((i) => i.id)).toEqual(["c", "a"]);
    expect(f.today).toBe(2);
  });

  it("counts today's steps by person, with the platform as its own line", () => {
    const f = buildFeed(
      [item({ id: "a" }), item({ id: "b" }), item({ id: "c", completed_by: "josh" }), item({ id: "d", completed_by: null })],
      "America/New_York",
      "2027-04-15",
    );
    expect(f.todayBy[0]).toEqual({ id: "ray", count: 2 });
    expect(f.todayBy).toContainEqual({ id: null, count: 1 });
  });

  it("is empty with nothing finished", () => {
    expect(buildFeed([], "America/New_York", "2027-04-15")).toEqual({ days: [], today: 0, todayBy: [] });
  });
});

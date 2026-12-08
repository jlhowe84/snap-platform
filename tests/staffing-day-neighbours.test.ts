import { describe, expect, it } from "vitest";
import { dayNeighbours, sortDays } from "@/lib/staffing/plan";

const d = (id: string, date: string, start_time: string | null = null) => ({ id, date, start_time });

describe("dayNeighbours", () => {
  const days = [d("c", "2026-12-09", "16:00:00"), d("a", "2026-12-05", "09:00:00"), d("b", "2026-12-09", "09:00:00"), d("e", "2026-12-12"), d("d", "2026-12-09")];

  it("orders by date, then start time, with untimed days last", () => {
    expect(sortDays(days).map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("steps within a date before moving to the next date", () => {
    expect(dayNeighbours(days[0], days)).toMatchObject({ prev: { id: "b" }, next: { id: "d" } });
    expect(dayNeighbours(days[4], days)).toMatchObject({ prev: { id: "c" }, next: { id: "e" } });
  });

  it("has no previous on the first day and no next on the last", () => {
    expect(dayNeighbours(days[1], days).prev).toBeNull();
    expect(dayNeighbours(days[3], days).next).toBeNull();
  });

  it("still finds neighbours for a day that is not in the list", () => {
    expect(dayNeighbours(d("x", "2026-12-09", "12:00:00"), days)).toMatchObject({ prev: { id: "b" }, next: { id: "c" } });
  });

  it("breaks ties by id so two days at the same time do not both point at each other as next", () => {
    const twins = [d("m", "2026-12-09", "09:00:00"), d("n", "2026-12-09", "09:00:00")];
    expect(dayNeighbours(twins[0], twins)).toMatchObject({ prev: null, next: { id: "n" } });
    expect(dayNeighbours(twins[1], twins)).toMatchObject({ prev: { id: "m" }, next: null });
  });
});

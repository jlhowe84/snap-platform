import { describe, expect, it } from "vitest";
import { isPaused, levelName, levelProblem, pauseState, type PauseRow } from "@/lib/settings/assistant";

const pause = (over: Partial<PauseRow> & { id: string }): PauseRow => ({
  action_type_key: null,
  reason: null,
  paused_at: "2026-12-01T10:00:00Z",
  lifted_at: null,
  ...over,
});

describe("levelProblem", () => {
  it("lets a proposing action move between observe, draft and batch approve", () => {
    expect(levelProblem("propose", 0)).toBeNull();
    expect(levelProblem("propose", 2)).toBeNull();
  });
  it("refuses auto-send until the platform can send without a person", () => {
    expect(levelProblem("propose", 3)).toMatch(/not switched on/);
    expect(levelProblem("propose", 4)).toMatch(/not switched on/);
  });
  it("refuses any level for the never list and for lookups", () => {
    expect(levelProblem("never", 1)).toMatch(/never list/);
    expect(levelProblem("read", 1)).toMatch(/always allowed/);
  });
  it("refuses a level that does not exist", () => {
    expect(levelProblem("propose", 5)).not.toBeNull();
    expect(levelProblem("propose", 1.5)).not.toBeNull();
    expect(levelProblem("propose", -1)).not.toBeNull();
  });
  it("names each level", () => {
    expect(levelName(2)).toBe("Batch approve");
    expect(levelName(9)).toBe("Level 9");
  });
});

describe("pauseState", () => {
  it("ignores pauses that were lifted", () => {
    const s = pauseState([pause({ id: "1", lifted_at: "2026-12-01T11:00:00Z" })]);
    expect(s.all).toBeNull();
    expect(isPaused(s, "chase.request")).toBe(false);
  });
  it("a pause with no action type stops every type", () => {
    const s = pauseState([pause({ id: "1" })]);
    expect(s.all?.id).toBe("1");
    expect(isPaused(s, "chase.request")).toBe(true);
    expect(isPaused(s, "anything.else")).toBe(true);
  });
  it("a pause on one type stops only that type", () => {
    const s = pauseState([pause({ id: "1", action_type_key: "chase.request" })]);
    expect(s.all).toBeNull();
    expect(isPaused(s, "chase.request")).toBe(true);
    expect(isPaused(s, "chase.reminder")).toBe(false);
  });
  it("shows the oldest open pause on a scope", () => {
    const s = pauseState([pause({ id: "2", paused_at: "2026-12-02T00:00:00Z" }), pause({ id: "1" })]);
    expect(s.all?.id).toBe("1");
  });
});

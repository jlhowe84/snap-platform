import { describe, expect, it } from "vitest";
import { addDays, groupSummary, groupTasksByDay, groupTasksByJob } from "@/lib/task-groups";

const t = (id: string, job_id: string | null, due_on: string | null = null) => ({ id, job_id, due_on });
const names: Record<string, string> = { a: "Job A", b: "Job B" };
const nameOf = (x: { job_id: string | null }) => (x.job_id ? names[x.job_id] ?? null : null);

describe("groupTasksByJob", () => {
  it("keeps tasks of one job together, groups in first-seen order", () => {
    const groups = groupTasksByJob([t("1", "a"), t("2", null), t("3", "b"), t("4", "a"), t("5", null)], nameOf);
    expect(groups.map((g) => [g.title, g.tasks.map((x) => x.id)])).toEqual([
      ["Job A", ["1", "4"]],
      ["Not tied to a job", ["2", "5"]],
      ["Job B", ["3"]],
    ]);
  });
  it("still names a job whose name cannot be read", () => {
    expect(groupTasksByJob([t("1", "zzz")], nameOf)[0].title).toBe("A job");
  });
});

describe("groupSummary", () => {
  it("counts, flags late ones and names the next due day", () => {
    const s = groupSummary([t("1", "a", "2026-12-01"), t("2", "a", "2026-12-15"), t("3", "a", "2026-12-12"), t("4", "a")], "2026-12-10", (d) => d);
    expect(s).toBe("4 tasks · 1 late · next due 2026-12-12");
  });
  it("is short when nothing is dated", () => {
    expect(groupSummary([t("1", "a")], "2026-12-10", (d) => d)).toBe("1 task");
  });
});

describe("groupTasksByDay", () => {
  it("puts late first, names today and tomorrow, and leaves undated last", () => {
    const groups = groupTasksByDay(
      [t("1", "a", "2026-12-01"), t("2", "b", "2026-12-10"), t("3", null), t("4", "a", "2026-12-11"), t("5", "b", "2026-12-20"), t("6", "b", "2026-12-05"), t("7", null, "2026-12-10")],
      "2026-12-10",
      (d) => d,
    );
    expect(groups.map((g) => [g.title, g.tasks.map((x) => x.id)])).toEqual([
      ["Late", ["1", "6"]],
      ["Today", ["2", "7"]],
      ["Tomorrow", ["4"]],
      ["2026-12-20", ["5"]],
      ["No due date", ["3"]],
    ]);
  });
});

describe("addDays", () => {
  it("crosses months and years, both ways", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

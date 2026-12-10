import { describe, expect, it } from "vitest";
import { groupSummary, groupTasksByJob } from "@/lib/task-groups";

const t = (id: string, job_id: string | null, due_on: string | null = null) => ({ id, job_id, due_on });
const names: Record<string, string> = { a: "Job A", b: "Job B" };
const nameOf = (x: { job_id: string | null }) => (x.job_id ? names[x.job_id] ?? null : null);

describe("groupTasksByJob", () => {
  it("keeps tasks of one job together, groups in first-seen order", () => {
    const groups = groupTasksByJob([t("1", "a"), t("2", null), t("3", "b"), t("4", "a"), t("5", null)], nameOf);
    expect(groups.map((g) => [g.jobName, g.tasks.map((x) => x.id)])).toEqual([
      ["Job A", ["1", "4"]],
      [null, ["2", "5"]],
      ["Job B", ["3"]],
    ]);
  });
  it("still names a job whose name cannot be read", () => {
    expect(groupTasksByJob([t("1", "zzz")], nameOf)[0].jobName).toBe("A job");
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

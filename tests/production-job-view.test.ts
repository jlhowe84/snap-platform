import { describe, expect, it } from "vitest";
import { buildJobView, stageOf, type ViewStep, type ViewTask } from "@/lib/production/job-view";

const task = (over: Partial<ViewTask>): ViewTask => ({
  id: "t",
  title: "Task",
  status: "todo",
  due_on: null,
  notes: null,
  assignee_id: null,
  completed_at: null,
  completed_by: null,
  position: 1,
  stage: null,
  ...over,
});
const step = (over: Partial<ViewStep>): ViewStep => ({ id: "s", name: "Step", position: 9, stage: "QA/Marketing", only_delivery: null, ...over });

describe("job production view", () => {
  it("reads stage names the way the database does", () => {
    expect(stageOf("Gallery Prep")).toBe("gallery_prep");
    expect(stageOf("QA/Marketing")).toBe("qa_marketing");
    expect(stageOf("Import")).toBe("import");
    expect(stageOf(null)).toBeNull();
    expect(stageOf("Something else")).toBeNull();
  });

  it("groups steps by stage in playbook order and marks the next one", () => {
    const v = buildJobView(
      [
        task({ id: "c", position: 3, stage: "Editing", due_on: "2027-04-10" }),
        task({ id: "a", position: 1, stage: null }),
        task({ id: "b", position: 2, stage: "Import", status: "done", completed_at: "2027-04-09T15:00:00Z" }),
        task({ id: "d", position: 4, stage: "Editing" }),
        task({ id: "x", position: 5, stage: "Upload", status: "cancelled" }),
      ],
      [],
      null,
      "2027-04-12",
    );
    expect(v.groups.map((g) => g.stage)).toEqual([null, "import", "editing"]);
    expect(v.total).toBe(4);
    expect(v.done).toBe(1);
    // The unstaged step is open but does not hold the job back, so it is not "next".
    expect(v.groups[0].rows[0].state).toBe("todo");
    expect(v.nextId).toBe("c");
    expect(v.groups[2].rows.map((r) => r.state)).toEqual(["next", "todo"]);
    expect(v.groups[2].rows[0].late).toBe(true);
    expect(v.groups[1].finishedAt).toBe("2027-04-09T15:00:00Z");
    expect(v.groups[2].finishedAt).toBeNull();
  });

  it("shows a step as not needed only when the delivery method rules it out", () => {
    const tasks = [task({ id: "a", stage: "QA/Marketing" })];
    const coach = step({ id: "coach", only_delivery: "league_delivery" });
    const other = step({ id: "other", position: 10 });
    const mailer = buildJobView(tasks, [coach, other], "mailer", "2027-04-12");
    expect(mailer.groups[0].skipped.map((s) => s.step.id)).toEqual(["coach"]);
    expect(mailer.groups[0].skipped[0].reason).toBe("Not needed: only for league delivery jobs");
    expect(buildJobView(tasks, [coach], null, "2027-04-12").groups[0].skipped).toHaveLength(0);
    expect(buildJobView(tasks, [coach], "league_delivery", "2027-04-12").groups[0].skipped).toHaveLength(0);
  });

  it("has no next step when every staged step is done", () => {
    const v = buildJobView([task({ id: "a", stage: "Import", status: "done" }), task({ id: "b", position: 2 })], [], null, "2027-04-12");
    expect(v.nextId).toBeNull();
  });
});

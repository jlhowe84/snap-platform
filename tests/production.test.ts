import { describe, expect, it } from "vitest";
import { buildBoard, filterBoard, filterIsOn, isStuck, NO_ONE, type BoardFilter, type BoardJob, type BoardTask } from "@/lib/production/board";

const job = (over: Partial<BoardJob>): BoardJob => ({
  id: "j1",
  name: "Job",
  status: "in_production",
  lab: null,
  production_stage: "import",
  production_stage_since: null,
  production_started_at: null,
  days: ["2027-04-10"],
  ...over,
});
const task = (over: Partial<BoardTask>): BoardTask => ({ id: "t", job_id: "j1", title: "Task", status: "todo", due_on: null, position: 1, ...over });

describe("production board", () => {
  it("puts a job in its stage with its progress and next task", () => {
    const b = buildBoard(
      [job({ production_stage: "upload", production_stage_since: "2027-04-12T15:00:00Z" })],
      [
        task({ id: "a", position: 1, status: "done" }),
        task({ id: "c", position: 3, title: "Copy", due_on: "2027-04-13" }),
        task({ id: "b", position: 2, title: "Upload", due_on: "2027-04-20" }),
        task({ id: "x", position: 4, status: "cancelled" }),
      ],
      "2027-04-15",
    );
    const upload = b.stages.find((s) => s.stage === "upload")!;
    expect(upload.cards).toHaveLength(1);
    expect(upload.cards[0]).toMatchObject({ total: 3, done: 1, late: 1, daysInStage: 3 });
    expect(upload.cards[0].next?.title).toBe("Upload");
    expect(b.stages.filter((s) => s.cards.length)).toHaveLength(1);
  });

  it("keeps a job marked Complete with steps still open in its stage column, flagged", () => {
    const b = buildBoard(
      [
        job({ id: "early", status: "complete", production_stage: "qa_marketing", production_started_at: "2027-04-10T15:00:00Z" }),
        job({ id: "closed", status: "complete", production_stage: "complete", production_started_at: "2027-04-01T15:00:00Z" }),
        job({ id: "notion", status: "complete", production_stage: "composites", production_started_at: null }),
      ],
      [task({ id: "last", job_id: "early", position: 20, title: "Release orders to Lab" })],
      "2027-04-15",
    );
    const cards = b.stages.flatMap((s) => s.cards);
    expect(cards.map((c) => c.job.id)).toEqual(["early"]);
    expect(cards[0]).toMatchObject({ closedEarly: true });
    expect(cards[0].next?.title).toBe("Release orders to Lab");
    expect(b.stages.find((s) => s.stage === "qa_marketing")!.cards).toHaveLength(1);
  });

  it("lists planning jobs whose photo days are over as ready to start", () => {
    const b = buildBoard(
      [
        job({ id: "past", status: "planning", production_stage: null, days: ["2027-04-01", "2027-04-08"] }),
        job({ id: "half", status: "planning", production_stage: null, days: ["2027-04-01", "2027-05-08"] }),
        job({ id: "none", status: "planning", production_stage: null, days: [] }),
      ],
      [],
      "2027-04-15",
    );
    expect(b.ready.map((c) => c.job.id)).toEqual(["past"]);
    expect(b.ready[0].lastDay).toBe("2027-04-08");
  });

  it("puts a job with no stage at the first one, and lab jobs apart by photo day", () => {
    const b = buildBoard(
      [
        job({ id: "new", production_stage: null }),
        job({ id: "lab2", status: "at_lab", production_stage: "complete", days: ["2027-03-20"] }),
        job({ id: "lab1", status: "at_lab", production_stage: "complete", days: ["2027-03-01"] }),
      ],
      [],
      "2027-04-15",
    );
    expect(b.stages[0].cards.map((c) => c.job.id)).toEqual(["new"]);
    expect(b.atLab.map((c) => c.job.id)).toEqual(["lab1", "lab2"]);
  });

  it("orders a stage by the longest wait", () => {
    const b = buildBoard(
      [
        job({ id: "short", production_stage_since: "2027-04-14T00:00:00Z" }),
        job({ id: "long", production_stage_since: "2027-04-02T00:00:00Z" }),
      ],
      [],
      "2027-04-15",
    );
    expect(b.stages[0].cards.map((c) => c.job.id)).toEqual(["long", "short"]);
  });

  describe("filters", () => {
    const none: BoardFilter = { who: null, late: false, stuck: false, lab: null };
    const board = buildBoard(
      [
        job({ id: "mine", lab: "alkit", production_stage_since: "2027-04-14T00:00:00Z" }),
        job({ id: "theirs", lab: "marco", production_stage_since: "2027-04-02T00:00:00Z" }),
        job({ id: "nobody", lab: "alkit", production_stage_since: "2027-04-13T00:00:00Z" }),
        job({ id: "ready", status: "planning", days: ["2027-04-10"] }),
        job({ id: "lab-a", status: "at_lab", lab: "alkit" }),
        job({ id: "lab-m", status: "at_lab", lab: "marco" }),
      ],
      [
        task({ id: "1", job_id: "mine", assignee_id: "me", due_on: "2027-04-10" }),
        task({ id: "2", job_id: "theirs", assignee_id: "ray", due_on: "2027-04-20" }),
        task({ id: "3", job_id: "nobody", assignee_id: null }),
      ],
      "2027-04-15",
    );
    const ids = (f: Partial<BoardFilter>) => filterBoard(board, { ...none, ...f }, 5).stages[0].cards.map((c) => c.job.id).sort();

    it("keeps everything when nothing is picked", () => {
      expect(ids({})).toEqual(["mine", "nobody", "theirs"]);
      expect(filterIsOn(none)).toBe(false);
      expect(filterIsOn({ ...none, stuck: true })).toBe(true);
    });

    it("narrows by who owns the next step, past due, stuck and lab", () => {
      expect(ids({ who: "me" })).toEqual(["mine"]);
      expect(ids({ who: NO_ONE })).toEqual(["nobody"]);
      expect(ids({ late: true })).toEqual(["mine"]);
      expect(ids({ stuck: true })).toEqual(["theirs"]);
      expect(ids({ lab: "alkit" })).toEqual(["mine", "nobody"]);
      expect(ids({ lab: "alkit", who: "ray" })).toEqual([]);
    });

    it("narrows the lab column by lab only and never hides jobs ready to start", () => {
      const f = filterBoard(board, { ...none, who: "me", lab: "marco" }, 5);
      expect(f.atLab.map((c) => c.job.id)).toEqual(["lab-m"]);
      expect(f.ready.map((c) => c.job.id)).toEqual(["ready"]);
      expect(filterBoard(board, { ...none, who: "me" }, 5).atLab).toHaveLength(2);
    });

    it("calls a job stuck from the set number of days", () => {
      const [card] = board.stages[0].cards.filter((c) => c.job.id === "nobody");
      expect(isStuck(card, 5)).toBe(false);
      expect(isStuck(card, 2)).toBe(true);
    });
  });
});

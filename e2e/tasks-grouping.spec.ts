import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID, USERS } from "./helpers";

// Tasks page: tasks of one job sit under that job's heading; a closed heading
// stays closed; the box at the left finishes a task and Undo brings it back;
// a whole job's dates move together; the list can be read by due day; and a
// new task can be tied to a job.
const JOB_A = "e2e00000-0000-4000-8000-0000000000b1";
const JOB_B = "e2e00000-0000-4000-8000-0000000000b2";
// A planning job, so it is offered in the New task form.
const JOB_C = "e2e00000-0000-4000-8000-0000000000b3";

test.describe("tasks grouped by job", () => {
  test.use({ storageState: "e2e/.auth/owner.json" });

  test("sections, tick with undo, whole-job changes, by due day, new task on a job", async ({ page }) => {
    const db = admin();
    const { data: me } = await db.from("profiles").select("id").eq("email", USERS.owner.email).single();
    await db.from("tasks").delete().like("title", "Grouping:%");
    await db.from("playbooks").delete().eq("key", "e2e_tasks_grouping");
    // Two production steps with no stage, so the job's own stage is left alone.
    const { data: book } = await db.from("playbooks").insert({ company_id: COMPANY_ID, key: "e2e_tasks_grouping", name: "Production", kind: "production" }).select("id").single();
    const { data: steps, error: stepError } = await db
      .from("playbook_steps")
      .insert([1, 2].map((position) => ({ company_id: COMPANY_ID, playbook_id: book!.id, position, name: `Grouping step ${position}` })))
      .select("id");
    expect(stepError).toBeNull();
    const { data: before } = await db.from("jobs").select("status, production_started_at").eq("id", JOB_A).single();
    await db.from("jobs").update({ production_started_at: new Date().toISOString() }).eq("id", JOB_A);
    const row = (title: string, job_id: string | null, due_on: string | null, more: Record<string, unknown> = {}) => ({
      company_id: COMPANY_ID, title, job_id, due_on, assignee_id: me!.id, created_by: me!.id,
      status: "todo" as const, playbook_step_id: null as string | null, completed_at: null as string | null, ...more,
    });
    const { error } = await db.from("tasks").insert([
      row("Grouping: Data Entry", JOB_A, "2020-01-02", { playbook_step_id: steps![1].id }),
      row("Grouping: Import photos done", JOB_A, "2020-01-01", { playbook_step_id: steps![0].id, status: "done", completed_at: new Date().toISOString() }),
      row("Grouping: Editing", JOB_A, "2099-01-05"),
      row("Grouping: Copy to NASTY", JOB_A, "2099-01-06"),
      row("Grouping: Import photos", JOB_B, "2099-01-03"),
      row("Grouping: Send the donation check", null, null),
    ]);
    expect(error).toBeNull();

    try {
      await page.goto("/tasks");
      const valley = page.locator("details", { hasText: "Test Valley Soccer Spring 2026" }).first();
      const ridge = page.locator("details", { hasText: "Test Ridge Baseball Spring 2026" }).first();
      const loose = page.locator("details", { hasText: "Not tied to a job" }).first();
      const heading = valley.locator("summary").first();

      await expect(heading).toContainText("1 late");
      await expect(valley.getByText("Grouping: Editing")).toBeVisible();
      await expect(valley.getByText("Grouping: Import photos", { exact: true })).toHaveCount(0);
      await expect(ridge.getByText("Grouping: Import photos")).toBeVisible();
      await expect(loose.getByText("Grouping: Send the donation check")).toBeVisible();
      // On a phone the name keeps the line to itself and the date sits under it.
      const full = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 844 });
      const phoneRow = valley.locator("li", { hasText: "Grouping: Editing" });
      const nameBox = (await phoneRow.getByText("Grouping: Editing", { exact: true }).boundingBox())!;
      const dateBox = (await phoneRow.getByLabel("Due date").boundingBox())!;
      expect(nameBox.width).toBeGreaterThan(200);
      expect(dateBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height);
      await page.setViewportSize(full);

      // Both links on the heading, and production progress for a job that has started.
      await expect(heading.getByRole("link", { name: "Open the job" })).toHaveAttribute("href", `/jobs/${JOB_A}`);
      await expect(heading.getByRole("link", { name: "Production" })).toHaveAttribute("href", `/production/${JOB_A}`);
      await expect(heading).toContainText("1 of 2 steps");
      await expect(ridge.locator("summary").first().getByRole("link", { name: "Production" })).toHaveCount(0);
      // One date box per task, marked when late; no badge repeating it, no own name on Mine.
      await expect(valley.getByLabel("Due date, late")).toHaveValue("2020-01-02");
      await expect(page.getByText(/^(Was due|Due) /)).toHaveCount(0);
      await expect(valley.locator("li").filter({ hasText: "Grouping: Editing" }).locator("p")).toHaveCount(1);
      if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT, fullPage: true });

      // Close one section: it is still closed after a reload.
      await heading.getByText("Test Valley Soccer Spring 2026").click();
      await expect(valley.getByText("Grouping: Editing")).toBeHidden();
      await page.reload();
      await expect(valley.getByText("Grouping: Editing")).toBeHidden();

      // Tick a task in another section: it leaves, the closed one stays closed, and Undo brings it back.
      await ridge.getByRole("checkbox", { name: "Done: Grouping: Import photos" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Done: Grouping: Import photos" })).toBeVisible();
      await expect(ridge).toHaveCount(0);
      await expect(valley.getByText("Grouping: Editing")).toBeHidden();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(ridge.getByText("Grouping: Import photos")).toBeVisible();

      // Whole job: move every date two days later, then hand all to the office person.
      await heading.getByText("Test Valley Soccer Spring 2026").click();
      await valley.getByText("Change all 3 tasks here").click();
      await valley.getByLabel("Days to move").fill("2");
      await valley.getByRole("button", { name: "Move dates" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Moved 3 dates 2 days later." })).toBeVisible();
      await expect(valley.locator("li").filter({ hasText: "Grouping: Editing" }).getByLabel("Due date")).toHaveValue("2099-01-07");
      await expect(valley.locator("li").filter({ hasText: "Grouping: Data Entry" }).getByLabel("Due date, late")).toHaveValue("2020-01-04");
      await valley.getByLabel("Give all to").selectOption({ label: USERS.office.name });
      await valley.getByRole("button", { name: "Hand over" }).click();
      await expect(page.getByRole("status").filter({ hasText: "3 tasks handed over." })).toBeVisible();
      await expect(valley).toHaveCount(0);
      await db.from("tasks").update({ assignee_id: me!.id }).like("title", "Grouping:%");

      // By due day: late first, each task names its job, and the choice survives a tab change.
      await page.getByRole("link", { name: "By due day" }).click();
      await expect(page).toHaveURL(/by=day/);
      const late = page.locator("details", { hasText: "Late" }).first();
      await expect(late.locator("li").filter({ hasText: "Grouping: Data Entry" })).toContainText("Test Valley Soccer Spring 2026");
      await expect(page.locator("details", { hasText: "No due date" }).getByText("Grouping: Send the donation check")).toBeVisible();
      if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace(".png", "-by-day.png"), fullPage: true });
      await page.getByRole("link", { name: "Everyone's" }).click();
      await expect(page).toHaveURL(/view=all.*by=day/);

      // New task sits behind a button and can be tied to a job.
      await page.goto("/tasks");
      await expect(page.getByLabel("Task", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "New task" }).click();
      await page.getByLabel("Task", { exact: true }).fill("Grouping: Call the coach");
      await page.locator("select[name=job_id]").selectOption({ label: "Test Hill Lacrosse Spring 2027" });
      await page.getByRole("button", { name: "Add task" }).click();
      const hill = page.locator("details", { hasText: "Test Hill Lacrosse Spring 2027" }).first();
      await expect(hill.getByText("Grouping: Call the coach")).toBeVisible();
      const { data: made } = await db.from("tasks").select("job_id").eq("title", "Grouping: Call the coach").single();
      expect(made?.job_id).toBe(JOB_C);
    } finally {
      await db.from("tasks").delete().like("title", "Grouping:%");
      await db.from("playbooks").delete().eq("key", "e2e_tasks_grouping");
      await db.from("jobs").update({ status: before!.status, production_started_at: before?.production_started_at ?? null }).eq("id", JOB_A);
    }
  });
});

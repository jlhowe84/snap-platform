import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID, USERS } from "./helpers";

// Tasks page: tasks of one job sit under that job's heading, and a heading
// someone closes stays closed after the page is loaded again.
const JOB_A = "e2e00000-0000-4000-8000-0000000000b1";
const JOB_B = "e2e00000-0000-4000-8000-0000000000b2";

test.describe("tasks grouped by job", () => {
  test.use({ storageState: "e2e/.auth/owner.json" });

  test("sections per job open, close and remember", async ({ page }) => {
    const db = admin();
    const { data: me } = await db.from("profiles").select("id").eq("email", USERS.owner.email).single();
    await db.from("tasks").delete().like("title", "Grouping:%");
    const row = (title: string, job_id: string | null, due_on: string | null) => ({
      company_id: COMPANY_ID, title, job_id, due_on, assignee_id: me!.id, created_by: me!.id,
    });
    const { error } = await db.from("tasks").insert([
      row("Grouping: Data Entry", JOB_A, "2020-01-02"),
      row("Grouping: Editing", JOB_A, "2099-01-05"),
      row("Grouping: Copy to NASTY", JOB_A, "2099-01-06"),
      row("Grouping: Import photos", JOB_B, "2099-01-03"),
      row("Grouping: Send the donation check", null, null),
    ]);
    expect(error).toBeNull();

    await page.goto("/tasks");
    const valley = page.locator("details", { hasText: "Test Valley Soccer Spring 2026" });
    const ridge = page.locator("details", { hasText: "Test Ridge Baseball Spring 2026" });
    const loose = page.locator("details", { hasText: "Not tied to a job" });

    await expect(valley.locator("summary")).toContainText("1 late");
    await expect(valley.getByText("Grouping: Editing")).toBeVisible();
    await expect(valley.getByText("Grouping: Copy to NASTY")).toBeVisible();
    await expect(valley.getByText("Grouping: Import photos")).toHaveCount(0);
    await expect(ridge.getByText("Grouping: Import photos")).toBeVisible();
    await expect(loose.getByText("Grouping: Send the donation check")).toBeVisible();
    await expect(valley.locator("summary").getByRole("link", { name: "Open the job" })).toHaveAttribute("href", `/jobs/${JOB_A}`);
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT, fullPage: true });

    // Close one section: its tasks hide, the others stay, and it is still closed after a reload.
    await valley.locator("summary").getByText("Test Valley Soccer Spring 2026").click();
    await expect(valley.getByText("Grouping: Editing")).toBeHidden();
    await expect(ridge.getByText("Grouping: Import photos")).toBeVisible();
    await page.reload();
    await expect(valley.getByText("Grouping: Editing")).toBeHidden();
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace(".png", "-closed.png"), fullPage: true });

    // Finishing a task in an open section leaves the closed one closed.
    await ridge.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("Grouping: Import photos")).toHaveCount(0);
    await expect(valley.getByText("Grouping: Editing")).toBeHidden();
    await valley.locator("summary").getByText("Test Valley Soccer Spring 2026").click();
    await expect(valley.getByText("Grouping: Editing")).toBeVisible();

    await db.from("tasks").delete().like("title", "Grouping:%");
  });
});

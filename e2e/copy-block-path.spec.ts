import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// A copy block: the owner writes the gallery welcome message in Settings and
// chooses it for a production step; on the job's production page the step
// then shows the message filled in with the job's coupon code and expiry
// date, and will not copy until both are there.
test.use({ storageState: "e2e/.auth/owner.json", ...(process.env.E2E_SHOTS ? { deviceScaleFactor: 2 } : {}) });

const JOB = "e2e00000-0000-4000-8000-0000000000b3";
const STEP = "Gallery check and go live";
const HTML = `<head>
  <style>
    body { text-align: center; font-family: sans-serif; }
    .highlight { color: #d9534f; font-weight: bold; }
  </style>
</head>
<body>
  <p>Looking to order? Use code <b><span class="highlight">[COUPONCODE]</span></b> to take <b>10% off</b>! This offer expires on [DATE].</p>
</body>`;

// The job goes back to how the fixtures left it, so the tests that count
// jobs in production (the iMac helper's) still see only their own.
let statusBefore: string | null = null;
test.afterAll(async () => {
  const db = admin();
  await db.from("tasks").delete().eq("job_id", JOB).eq("title", STEP);
  if (statusBefore) await db.from("jobs").update({ status: statusBefore as "planning", coupon: null, coupon_expires_on: null }).eq("id", JOB);
});

test("a welcome message is written in Settings, chosen for a step and copied from the job", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const db = admin();
  const { data: book, error: bookError } = await db
    .from("playbooks")
    .insert({ company_id: COMPANY_ID, key: "e2e_copy_block", name: "Production", kind: "production" })
    .select("id")
    .single();
  expect(bookError).toBeNull();
  const { data: step, error: stepError } = await db
    .from("playbook_steps")
    .insert({ company_id: COMPANY_ID, playbook_id: book!.id, position: 16, name: STEP, stage: "QA/Marketing" })
    .select("id")
    .single();
  expect(stepError).toBeNull();
  expect((await db.from("tasks").insert({ company_id: COMPANY_ID, job_id: JOB, title: STEP, status: "todo", playbook_step_id: step!.id })).error).toBeNull();
  const { data: before } = await db.from("jobs").select("status").eq("id", JOB).single();
  statusBefore = before!.status;
  expect((await db.from("jobs").update({ status: "in_production", coupon: null, coupon_expires_on: null }).eq("id", JOB)).error).toBeNull();

  // The owner writes the block.
  await page.goto("/settings");
  await page.getByRole("link", { name: "Copy blocks" }).click();
  await expect(page.getByRole("heading", { name: "Copy blocks", level: 1 })).toBeVisible();
  await page.getByLabel("Name").fill("Gallery welcome message");
  await page.getByLabel(/Wording/).fill(HTML.replace("[COUPONCODE]", "[COUPON]"));
  await expect(page.getByText(/\[COUPON\] is not a fill-in/)).toBeVisible();
  await page.getByLabel(/Wording/).fill(HTML);
  await expect(page.getByText(/is not a fill-in/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add copy block" }).click();
  await expect(page.getByText("Not shown under any step yet")).toBeVisible();

  // And chooses it for the step.
  await page.goto(`/settings/steps?list=${book!.id}`);
  await page.getByText(`1. ${STEP}`).click();
  await page.getByRole("listitem").getByLabel("Shows under the step").selectOption({ label: "Copy block: Gallery welcome message" });
  await page.getByRole("button", { name: "Save step" }).click();
  await expect(page.getByText("Copy block: Gallery welcome message").first()).toBeVisible();
  const { data: saved } = await db.from("playbook_steps").select("copy_block_id").eq("id", step!.id).single();
  expect(saved!.copy_block_id).not.toBeNull();

  // On the job, the step shows the message and says what is missing.
  await page.goto(`/production/${JOB}`);
  await expect(page.getByText("Needs the coupon code and the coupon's expiry date")).toBeVisible();
  const copy = page.getByRole("button", { name: "Copy", exact: true });
  await expect(copy).toBeDisabled();

  await page.getByLabel("Coupon code").fill("27test");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Needs the coupon's expiry date")).toBeVisible();
  await page.getByRole("button", { name: /^Set expiry to / }).click();
  await expect(page.getByText("Ready to copy")).toBeVisible();

  const { data: job } = await db.from("jobs").select("coupon, coupon_expires_on").eq("id", JOB).single();
  expect(job!.coupon).toBe("27TEST");
  expect(job!.coupon_expires_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const long = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${job!.coupon_expires_on}T00:00:00Z`));

  if (process.env.E2E_SHOTS) {
    // Let the "Saved." notes clear first.
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/copy-block-panel.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  const pasted = await page.evaluate(() => navigator.clipboard.readText());
  expect(pasted).toContain('<span class="highlight">27TEST</span>');
  expect(pasted).toContain(`This offer expires on ${long}.`);
  expect(pasted).not.toContain("[");

  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.frameLocator("iframe").getByText(/Use code 27TEST/)).toBeVisible();
  if (process.env.E2E_SHOTS) {
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/copy-block-preview.png`, fullPage: true });
    await page.goto("/settings/copy-blocks");
    await page.getByText("Gallery welcome message").first().click();
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/copy-block-settings.png`, fullPage: true });
  }
});

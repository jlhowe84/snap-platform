import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// Posing samples: the office builds a gallery for a sport, the job picks it
// up by its sport, and a crew member booked on the day swipes through it on
// a phone. The office can switch it off for one job.
const JOB = "e2e00000-0000-4000-8000-0000000000b2"; // a baseball job
const CREW = "e2e00000-0000-4000-8000-0000000000e1";

/** A small real picture, drawn in the page so the test carries no image file. */
async function picture(page: import("@playwright/test").Page, colour: string) {
  const data = await page.evaluate((c) => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 500;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 400, 500);
    return canvas.toDataURL("image/png").split(",")[1];
  }, colour);
  return Buffer.from(data, "base64");
}

test("a gallery is built, matched to the job's sport and swiped through on a phone", async ({ browser }) => {
  const db = admin();
  const { data: day } = await db.from("photo_days").select("id").eq("job_id", JOB).single();
  await db.from("shifts").insert({ company_id: COMPANY_ID, job_id: JOB, photo_day_id: day!.id, position: "photographer", status: "filled", crew_member_id: CREW });

  const office = await browser.newContext({ storageState: "e2e/.auth/office.json" });
  const page = await office.newPage();

  // Office: a new gallery named after the sport, two pictures, words on the first.
  await page.goto("/posing");
  await page.getByLabel("Gallery name").fill("Baseball");
  await page.getByRole("button", { name: "Add gallery" }).click();
  await expect(page.getByRole("heading", { name: "Baseball" })).toBeVisible();
  await page.locator('input[type="file"][multiple]').setInputFiles([
    { name: "bat.png", mimeType: "image/png", buffer: await picture(page, "#2a6") },
    { name: "team.png", mimeType: "image/png", buffer: await picture(page, "#26a") },
  ]);
  await expect(page.getByText("2 of 2")).toBeVisible();
  await page.getByLabel("Title (optional)").first().fill("Bat on the shoulder");
  await page.getByLabel("Description").first().fill("Front foot toward the camera, chin up.");
  await page.getByRole("button", { name: "Save words" }).first().click();
  await expect
    .poll(async () => (await db.from("posing_samples").select("title").eq("title", "Bat on the shoulder")).data?.length)
    .toBe(1);
  // The second picture moves to the front and back again.
  await page.getByRole("button", { name: 'Move "Sample 2" earlier' }).click();
  await expect(page.getByRole("button", { name: 'Move "Sample 1" later' })).toBeVisible();
  await page.getByRole("button", { name: 'Move "Sample 1" later' }).click();
  await expect(page.getByRole("button", { name: 'Move "Sample 2" earlier' })).toBeVisible();

  // The job: its sport gives it the gallery with nothing to set.
  await page.goto(`/jobs/${JOB}`);
  await expect(page.getByText("The crew see the Baseball gallery (2 samples)")).toBeVisible();

  // Crew, on a phone: the day page shows the samples and the viewer swipes.
  const crew = await browser.newContext({ storageState: "e2e/.auth/crew.json", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await crew.newPage();
  await phone.goto(`/field/${day!.id}`);
  await phone.getByRole("button", { name: "View samples" }).click();
  const viewer = phone.getByRole("dialog", { name: "Baseball posing samples" });
  await expect(viewer.getByText("Bat on the shoulder")).toBeVisible();
  await expect(viewer.getByText("Front foot toward the camera, chin up.")).toBeVisible();
  await expect(viewer.getByText("1 of 2")).toBeVisible();
  await expect.poll(() => viewer.locator("img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(400);
  await viewer.getByRole("button", { name: "Next sample" }).click();
  await expect(viewer.getByText("2 of 2")).toBeVisible();
  await viewer.getByRole("button", { name: "Close the samples" }).click();
  await expect(viewer).toBeHidden();

  // Office: none for this job, and the crew's page drops the section.
  await page.getByLabel("Gallery the crew see").selectOption("none");
  await page.locator("#posing").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Switched off for this job.")).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole("heading", { name: "Crew" })).toBeVisible();
  await expect(phone.getByRole("heading", { name: "Posing samples" })).toHaveCount(0);

  await crew.close();
  await office.close();
});

import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// The owner rewords a crew text on the Messages page: the opening and ending
// are fixed, the preview and the count follow the typing, wording that could
// run past two texts is refused, and the original comes back on request.
test.describe("crew text wording", () => {
  test.use({ storageState: "e2e/.auth/owner.json" });

  test("the owner edits, saves and resets the wording of a text", async ({ page }) => {
    await page.goto("/settings/messages");
    await expect(page.getByRole("heading", { name: "Crew texts" })).toBeVisible();
    await page.getByRole("link", { name: /A shift is open/ }).click();
    await expect(page).toHaveURL(/\/settings\/messages\/text\.crew\.offer/);

    await expect(page.getByText("Every text starts with")).toBeVisible();
    await expect(page.getByText("Reply STOP to opt out.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Subject")).toHaveCount(0);

    const box = page.getByLabel("Your wording");
    const save = page.getByRole("button", { name: "Save wording" });
    await expect(save).toBeDisabled();

    // Too long at its longest: refused before it can be saved.
    await box.fill(`${"Please take a look when you can. ".repeat(8)}{link}`);
    await expect(page.getByText(/stays within two texts/)).toBeVisible();
    await expect(save).toBeDisabled();

    // Without the link the text is no use.
    await box.fill("A shift opened on {date}.");
    await expect(page.getByText(/Keep \{link\}/)).toBeVisible();

    await box.fill("New shift on {date} for {job}. Grab it here: {link}");
    await expect(page.getByText(/New shift on Sat, Apr 17, 2027 for River League\. Grab it here: https:\/\/example\.com\/shifts Reply STOP to opt out\./)).toBeVisible();
    await expect(page.getByText(/sent as 1 text/)).toBeVisible();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/text-wording-editor.png`, fullPage: true });
    await save.click();
    await expect(page.getByText("Your wording", { exact: true }).first()).toBeVisible();

    const { data: row } = await admin().from("settings").select("value").eq("company_id", COMPANY_ID).eq("key", "message.text.crew.offer").single();
    expect(row?.value).toEqual({ body: "New shift on {date} for {job}. Grab it here: {link}" });

    await page.goto("/settings/messages");
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/text-wording-list.png`, fullPage: true });
    await page.getByRole("link", { name: /A shift is open/ }).click();
    await page.getByRole("button", { name: "Use the original wording" }).click();
    await page.getByRole("button", { name: "Yes, use the original" }).click();
    await expect(page.getByLabel("Your wording")).toHaveValue("{shift_is} open for you on {date}, {job}. First to take it gets it: {link}");
  });
});

import { expect, test, type Page } from "@playwright/test";

// The page shortcuts (lib/shortcuts.ts): Control and a letter on a Mac, Ctrl,
// Alt and the letter elsewhere. The browser here runs on Linux, so a test
// that wants the Mac keys says it is a Mac before the page loads.
const asMac = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));

test.describe("owner", () => {
  test.use({ storageState: "e2e/.auth/owner.json" });

  test("Control and a letter open each main page on a Mac", async ({ page }) => {
    await asMac(page);
    await page.goto("/tasks");
    const menu = page.getByRole("navigation", { name: "Main menu" });
    await expect(menu.getByRole("link", { name: /^Jobs/ })).toHaveAttribute("aria-keyshortcuts", "Control+J");
    // The key shows on hover only, not in the menu itself.
    await expect(menu.getByRole("link", { name: /^Jobs/ })).toHaveAttribute("title", "Jobs (Control+J)");
    await expect(menu.getByRole("link", { name: /^Jobs/ })).toHaveText("Jobs");
    for (const [key, path] of [["j", "/jobs"], ["d", "/photo-days"], ["p", "/production"], ["m", "/support"], ["q", "/queue"], ["s", "/staffing"], [",", "/settings"]]) {
      await page.locator("body").press(`Control+${key}`);
      await expect(page, key).toHaveURL(new RegExp(`${path}(\\?.*)?$`));
      await expect(page.getByText("Something went wrong"), key).toHaveCount(0);
    }
  });

  test("a key pressed while typing is left alone", async ({ page }) => {
    await asMac(page);
    await page.goto("/tasks");
    const search = page.getByRole("searchbox", { name: "Search everything" });
    await search.click();
    await search.press("Control+j");
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/tasks$/);
  });

  test("off a Mac the keys are Ctrl, Alt and the letter, and plain Ctrl is the browser's", async ({ page }) => {
    await page.goto("/tasks");
    await expect(page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: /^Jobs/ })).toHaveAttribute("aria-keyshortcuts", "Ctrl+Alt+J");
    await page.locator("body").press("Control+s");
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/tasks$/);
    await page.locator("body").press("Control+Alt+s");
    await expect(page).toHaveURL(/\/staffing$/);
  });
});

test.describe("office", () => {
  test.use({ storageState: "e2e/.auth/office.json" });

  test("a key for a page outside this person's menu does nothing", async ({ page }) => {
    await asMac(page);
    await page.goto("/tasks");
    await expect(page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: /^Queue/ })).toHaveAttribute("aria-keyshortcuts", "Control+Q");
    // Settings is for the owner and admins.
    await page.locator("body").press("Control+,");
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/tasks$/);
    await page.locator("body").press("Control+q");
    await expect(page).toHaveURL(/\/queue$/);
  });
});

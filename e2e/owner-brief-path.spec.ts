import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// The morning brief: a brief the daily job saved shows at the top of Owner
// home as a short post; only the links its own facts carried are links; past
// briefs keep every take; the owner picks a style and writes a note in
// Settings; and with no Claude key "Write it again" says so and saves nothing.
test.use({ storageState: "e2e/.auth/owner.json", ...(process.env.E2E_SHOTS ? { deviceScaleFactor: 2 } : {}) });

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const FACTS = {
  queue: { drafts: 2, oldestWait: "3 days", link: "/queue" },
  support: { open: 4, unassigned: 1, oldestWait: "26 hours", link: "/support" },
  orders: { link: "/orders" },
  photoDays: { link: "/owner#risks" },
};
const BODY = [
  "Good morning, Olive. Two things want you before lunch, and the rest of the week looks steady.",
  "## Decisions waiting",
  "There are **2 drafts** in [the approval queue](/queue), and the oldest has waited 3 days.",
  "## Customers",
  "Support has 4 open conversations and 1 has nobody on it. [Open the desk](/support). Do not open [this one](https://evil.example/x) or [that page](/settings).",
  "## Do this first",
  "- Clear [the queue](/queue), it is the oldest wait on the board.",
].join("\n\n");

test.beforeAll(async () => {
  const db = admin();
  await db.from("owner_briefs").delete().eq("company_id", COMPANY_ID);
  const { error } = await db.from("owner_briefs").insert([
    { company_id: COMPANY_ID, brief_date: DAY, version: 1, style: "bullets", headline: "The first take", body: "- An earlier take, kept for comparison.", facts: FACTS, cost_usd: 0.0004 },
    { company_id: COMPANY_ID, brief_date: DAY, version: 2, style: "newsletter", headline: "Two drafts and a quiet inbox", body: BODY, facts: FACTS, cost_usd: 0.0007 },
  ]);
  expect(error).toBeNull();
});
test.afterAll(async () => {
  const db = admin();
  await db.from("owner_briefs").delete().eq("company_id", COMPANY_ID);
  await db.from("settings").delete().eq("company_id", COMPANY_ID).in("key", ["brief.direction", "brief.model"]);
  await db.from("settings").upsert([{ company_id: COMPANY_ID, key: "brief.style", value: "newsletter" }, { company_id: COMPANY_ID, key: "brief.enabled", value: true }], { onConflict: "company_id,key" });
});

test("the owner reads today's brief, follows its links, and looks back at past takes", async ({ page }) => {
  await page.goto("/owner");
  const post = page.locator("article").first();
  await expect(post.getByRole("heading", { name: "Two drafts and a quiet inbox" })).toBeVisible();
  await expect(post).toContainText("Newsletter");
  await expect(post).toContainText("under 1 cent");
  await expect(post).toContainText("take 2 of 2");
  // Links the facts carried are links; anything else the text names is plain words.
  await expect(post.getByRole("link", { name: "the approval queue" })).toHaveAttribute("href", "/queue");
  await expect(post.getByRole("link", { name: "Open the desk" })).toHaveAttribute("href", "/support");
  await expect(post.getByText("this one")).toBeVisible();
  await expect(post.getByRole("link", { name: "this one" })).toHaveCount(0);
  await expect(post.getByRole("link", { name: "that page" })).toHaveCount(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief.png`, fullPage: false });

  await post.getByRole("link", { name: "the approval queue" }).click();
  await expect(page).toHaveURL(/\/queue$/);

  await page.goto("/owner");
  await page.getByRole("link", { name: "Past briefs" }).click();
  await expect(page).toHaveURL(/\/owner\/briefs$/);
  await expect(page.getByRole("heading", { name: "Two drafts and a quiet inbox" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The first take" })).toBeVisible();
  await expect(page.getByText("2 takes")).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-past.png`, fullPage: false });
});

test("the owner picks a style and writes a note in Settings", async ({ page }) => {
  await page.goto("/settings?tab=assistant");
  const card = page.locator("#brief");
  await expect(card.getByRole("heading", { name: "Morning brief" })).toBeVisible();
  await card.getByRole("radio", { name: /Story of the day/ }).check();
  await card.getByLabel("Write it like this").fill("Open with the money. Keep it dry.");
  if (process.env.E2E_SHOTS) await card.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-settings.png` });
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("status")).toContainText("Saved");

  const db = admin();
  const { data } = await db.from("settings").select("key, value").eq("company_id", COMPANY_ID).in("key", ["brief.style", "brief.direction", "brief.enabled"]);
  const by = new Map((data ?? []).map((r) => [r.key, r.value]));
  expect(by.get("brief.style")).toBe("story");
  expect(by.get("brief.direction")).toBe("Open with the money. Keep it dry.");
  expect(by.get("brief.enabled")).toBe(true);
});

test("with no Claude key, Write it again says so and saves nothing", async ({ page }) => {
  await page.goto("/owner");
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.getByText("The assistant is not connected yet.")).toBeVisible();
  const db = admin();
  const { count } = await db.from("owner_briefs").select("id", { count: "exact", head: true }).eq("company_id", COMPANY_ID);
  expect(count).toBe(2);
});

test.describe("someone in the office", () => {
  test.use({ storageState: "e2e/.auth/office.json" });
  test("does not see briefs", async ({ page }) => {
    await page.goto("/owner/briefs");
    await expect(page.getByRole("heading", { name: "Two drafts and a quiet inbox" })).toHaveCount(0);
  });
});

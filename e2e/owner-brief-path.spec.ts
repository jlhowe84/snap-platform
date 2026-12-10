import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// The morning brief: a brief the daily job saved shows at the top of Owner
// home as a short post; only the links its own facts carried are links; past
// briefs keep every take; the owner picks a style and writes a note in
// Settings; and with no Claude key "Write it again" says so and saves nothing.
test.use({ storageState: "e2e/.auth/owner.json", ...(process.env.E2E_SHOTS ? { deviceScaleFactor: 2 } : {}) });

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
// The day before, by the calendar, for the brief the changes are measured from.
const BEFORE = new Date(Date.parse(`${DAY}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const FACTS_BEFORE = {
  queue: { drafts: 2, oldestWait: "2 days", link: "/queue" },
  support: { open: 1, unassigned: 0, oldestWait: "3 hours", link: "/support" },
};
const FACTS = {
  queue: { drafts: 2, oldestWait: "3 days", link: "/queue" },
  support: {
    open: 4,
    unassigned: 1,
    oldestWait: "26 hours",
    longestWaiting: [
      { subject: "Where is my order?", from: "Pat Sample", about: "Orders", wait: "26 hours", link: "/support/00000000-0000-4000-8000-000000000001" },
      { subject: "Gallery code not working", from: "Lee Sample", about: "Gallery access", wait: "9 hours", link: "/support/00000000-0000-4000-8000-000000000002" },
    ],
    link: "/support",
  },
  planningMail: { open: 1, oldestWait: "6 days", longestWaiting: [{ subject: "Can we move to field 2?", from: "Coach Sample", about: null, wait: "6 days", link: "/support/00000000-0000-4000-8000-000000000003" }], link: "/support?kind=planning" },
  planning: {
    portalMessagesWaiting: [{ job: "Sample River League", wait: "3 days", link: "/jobs/00000000-0000-4000-8000-00000000000a" }],
    holdsLapsing: [{ job: "Sample Hill Club", lapses: "Mon, Dec 14 (in 4 days)", link: "/jobs/00000000-0000-4000-8000-00000000000b" }],
    moneyDue: [],
  },
  orders: { yesterday: { orders: 36, gross: "$1,625" }, last7Days: { orders: 134, gross: "$6,526" }, versusLastYear: "up 12%", link: "/orders" },
  photoDays: {
    thisWeekCount: 3,
    atRiskNext21Days: 2,
    thisWeek: [
      { job: "Sample River League", when: "Sat, Dec 12 (in 2 days)", missing: ["roster", "schedule"], crew: "1 shift open", note: null, link: "/jobs/00000000-0000-4000-8000-00000000000a" },
      { job: "Sample Hill Club", when: "Tue, Dec 15 (in 5 days)", missing: [], crew: "2 shifts open", note: "still planned in Notion, so the platform has nothing to check yet", link: "/jobs/00000000-0000-4000-8000-00000000000b" },
      { job: "Sample Lake Club", when: "Wed, Dec 16 (in 6 days)", missing: [], crew: "fully staffed", note: null, link: "/jobs/00000000-0000-4000-8000-00000000000c" },
    ],
    link: "/owner#risks",
  },
  production: { jobsInProduction: 1, atLab: 80, link: "/production" },
  tasks: { open: 20, pastDue: 0, dueInNext3Days: [{ title: "Import photos", job: "Sample Lake Club", due: "Thu, Dec 10 (today)", link: "/production/00000000-0000-4000-8000-00000000000c" }], link: "/tasks" },
  labReleases: [{ job: "Sample Lake Club", due: "Fri, Dec 11 (tomorrow)", link: "/production/00000000-0000-4000-8000-00000000000c" }],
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
    { company_id: COMPANY_ID, brief_date: BEFORE, version: 1, style: "newsletter", headline: "Yesterday was calmer", body: "Only one conversation was open in [support](/support).", facts: FACTS_BEFORE, cost_usd: 0.0005 },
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
  // The brief host trial stays out of sight until its API key is set.
  if (!process.env.NUANCE_API_KEY) await expect(page.getByRole("button", { name: /Hear it from a host/ })).toHaveCount(0);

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

test("beside the brief: the day's figures, what moved, and past briefs by day", async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 1000 });
  if (process.env.E2E_SHOTS) await page.context().addCookies([{ name: "theme", value: "light", url: page.url() === "about:blank" ? "http://localhost:3100" : page.url() }]);
  await page.goto("/owner");
  const side = page.getByRole("complementary", { name: "Beside the brief" });
  await expect(side.getByRole("link", { name: /Support open\s*4\s*oldest 26 hours/ })).toHaveAttribute("href", "/support");
  await expect(side.getByRole("link", { name: "Open support went from 1 to 4." })).toHaveAttribute("href", "/support");
  await expect(side).toContainText("Compared with the brief of");
  // The week, the waits and what is due are the brief's own facts, each a link.
  await expect(side.getByRole("link", { name: /Sample River League.*Missing roster, schedule/ })).toHaveAttribute("href", "/jobs/00000000-0000-4000-8000-00000000000a");
  await expect(side.getByRole("link", { name: /Can we move to field 2\?.*6 days/ })).toBeVisible();
  await expect(side.getByRole("link", { name: /Orders go to the lab.*Sample Lake Club/ })).toBeVisible();
  if (process.env.E2E_SHOTS) {
    await page.setViewportSize({ width: 2010, height: 1100 });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-side.png`, fullPage: false });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-side-1600.png`, fullPage: false });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-side-laptop.png`, fullPage: true });
    await page.setViewportSize({ width: 1700, height: 1000 });
  }

  // A day on the calendar opens that brief in place, and today is one press back.
  await side.getByRole("link", { name: /Yesterday was calmer/ }).click();
  await expect(page).toHaveURL(new RegExp(`/owner\\?brief=${BEFORE}$`));
  await expect(page.getByRole("heading", { name: "Yesterday was calmer" })).toBeVisible();
  await expect(page.getByText("You are reading the brief from")).toBeVisible();
  await expect(page.getByRole("button", { name: "Write it again" })).toHaveCount(0);
  await page.getByRole("link", { name: "Back to today" }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByRole("heading", { name: "Two drafts and a quiet inbox" })).toBeVisible();

  // On a phone the column sits below the brief.
  await page.setViewportSize({ width: 390, height: 844 });
  const post = await page.locator("article").first().boundingBox();
  const below = await side.boundingBox();
  expect(below!.y).toBeGreaterThan(post!.y + post!.height - 1);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-brief-side-phone.png`, fullPage: true });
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
  expect(count).toBe(3);
});

test.describe("someone in the office", () => {
  test.use({ storageState: "e2e/.auth/office.json" });
  test("does not see briefs", async ({ page }) => {
    await page.goto("/owner/briefs");
    await expect(page.getByRole("heading", { name: "Two drafts and a quiet inbox" })).toHaveCount(0);
  });
});

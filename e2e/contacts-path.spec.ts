import { expect, test } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";

// Contacts on a job and the contact book: the office fills an empty job from
// its league in one click, adds a brand-new person who is listed without
// getting the job's emails, finds people in the contact book, and merges two
// records of one person.
test.use({ storageState: "e2e/.auth/office.json", ...(process.env.E2E_SHOTS ? { deviceScaleFactor: 2 } : {}) });

const ORG = "e2e00000-0000-4000-8000-0000000c0a01";
const JOB = "e2e00000-0000-4000-8000-0000000c0b01";
const MAIN = "e2e00000-0000-4000-8000-0000000c0c01";
const TWIN = "e2e00000-0000-4000-8000-0000000c0c02";
const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
};

test.beforeAll(async () => {
  const db = admin();
  await db.from("jobs").delete().eq("id", JOB);
  await db.from("organizations").delete().eq("id", ORG);
  await db.from("contacts").delete().like("email", "%@contacts.e2e.test");
  const rows = [
    await db.from("organizations").insert({ id: ORG, company_id: COMPANY_ID, name: "Test Ridge Lacrosse", org_type: "league", active: true, sports: ["Lacrosse"] }),
    await db.from("contacts").insert([
      { id: MAIN, company_id: COMPANY_ID, full_name: "Morgan Main", email: "morgan@contacts.e2e.test", phone: "215-555-0101" },
      { id: TWIN, company_id: COMPANY_ID, full_name: "Morgan Main", email: "MORGAN@contacts.e2e.test", role_title: "President" },
    ]),
    await db.from("organization_contacts").insert({ company_id: COMPANY_ID, org_id: ORG, contact_id: MAIN, role: "Coordinator", is_primary: true }),
    await db.from("jobs").insert({ id: JOB, company_id: COMPANY_ID, org_id: ORG, name: "Test Ridge Lacrosse Spring 2027", status: "planning", sports: ["Lacrosse"] }),
    await db.from("photo_days").insert({ company_id: COMPANY_ID, job_id: JOB, date: "2027-04-10", stations: 1 }),
  ];
  for (const r of rows) expect(r.error).toBeNull();
});

test.afterAll(async () => {
  const db = admin();
  await db.from("jobs").delete().eq("id", JOB);
  await db.from("organizations").delete().eq("id", ORG);
  await db.from("contacts").delete().like("email", "%@contacts.e2e.test");
});

test("an empty job gets its league's main contact, then a new person who is listed but not emailed", async ({ page }) => {
  await page.goto(`/jobs/${JOB}`);
  const card = page.locator("#contacts");
  await expect(card.getByText("No contacts on this job yet.")).toBeVisible();
  await card.getByRole("button", { name: "Add Morgan Main, the league's main contact" }).click();
  await expect(card.getByRole("link", { name: "Morgan Main" })).toBeVisible();
  await expect(card.getByText("Main", { exact: true })).toBeVisible();

  // A brand-new person, listed for the day but left off the job's emails.
  await card.getByRole("button", { name: "Add a contact" }).click();
  await card.getByRole("button", { name: "A new person" }).click();
  await card.getByLabel("Name", { exact: true }).fill("Dana Dayof");
  await card.getByLabel("Email", { exact: true }).fill("dana@contacts.e2e.test");
  await card.getByLabel("Phone").fill("215-555-0102");
  await card.getByLabel("Role on this job").selectOption("day-of contact");
  await card.getByLabel(/Gets this job.s emails/).uncheck();
  await card.getByRole("button", { name: "Add to this job" }).click();
  await expect(card.getByRole("link", { name: "Dana Dayof" })).toBeVisible();
  await expect(card.getByText("No job emails")).toBeVisible();
  await expect(card.getByText("Day-of contact · dana@contacts.e2e.test · 215-555-0102")).toBeVisible();
  if (process.env.E2E_SHOTS) await card.screenshot({ path: `${process.env.E2E_SHOTS}/job-contacts.png` });
  await card.getByRole("button", { name: "Add a contact" }).click();
  if (process.env.E2E_SHOTS) await card.screenshot({ path: `${process.env.E2E_SHOTS}/job-contacts-add.png` });
  await card.getByRole("button", { name: "Cancel" }).click();

  const db = admin();
  const { data: onJob } = await db.from("job_contacts").select("role, is_primary, gets_email, contacts(full_name)").eq("job_id", JOB);
  const dana = onJob?.find((r) => (r.contacts as unknown as { full_name: string } | null)?.full_name === "Dana Dayof");
  expect(dana).toMatchObject({ role: "day-of contact", is_primary: false, gets_email: false });
  expect(onJob?.filter((r) => r.is_primary)).toHaveLength(1);
  // The new person joined the league too.
  const { data: onLeague } = await db.from("organization_contacts").select("contacts(full_name)").eq("org_id", ORG);
  expect(onLeague?.map((r) => (r.contacts as unknown as { full_name: string } | null)?.full_name).sort()).toEqual(["Dana Dayof", "Morgan Main"]);

  // The same address again is the same person: refused, with their name.
  await card.getByRole("button", { name: "Add a contact" }).click();
  await card.getByRole("button", { name: "A new person" }).click();
  await card.getByLabel("Name", { exact: true }).fill("Dana Again");
  await card.getByLabel("Email", { exact: true }).fill("dana@contacts.e2e.test");
  await card.getByRole("button", { name: "Add to this job" }).click();
  await expect(card.getByText(/Dana Dayof is already in the contact book/).first()).toBeVisible();
  await card.getByRole("button", { name: "Cancel" }).click();

  // Edit: Dana becomes the main contact, and Morgan steps down.
  const danaRow = card.locator("li", { hasText: "Dana Dayof" });
  await danaRow.getByRole("button", { name: "Edit" }).click();
  await card.getByLabel("Main contact for this job").check();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.locator("li", { hasText: "Dana Dayof" }).getByText("Main", { exact: true })).toBeVisible();
  await expect(card.locator("li", { hasText: "Morgan Main" }).getByText("Main", { exact: true })).toHaveCount(0);

  // Remove takes Dana off the job only.
  await card.locator("li", { hasText: "Dana Dayof" }).getByRole("button", { name: "Remove" }).click();
  await card.locator("li", { hasText: "Dana Dayof" }).getByRole("group").getByRole("button", { name: "Remove" }).click();
  await expect(card.getByRole("link", { name: "Dana Dayof" })).toHaveCount(0);
  const { count } = await db.from("contacts").select("id", { count: "exact", head: true }).eq("email", "dana@contacts.e2e.test");
  expect(count).toBe(1);
});

test("the contact book finds people, flags duplicates and merges two records", async ({ page }) => {
  await page.goto("/contacts");
  await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
  await page.getByLabel("Search contacts").fill("ridge lacrosse");
  await expect(page.getByRole("link", { name: /Morgan Main/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Pat Coordinator/ })).toBeHidden();
  await shot(page, "contact-book");

  await page.getByRole("link", { name: /Possible duplicates/ }).click();
  await expect(page.getByRole("link", { name: /Morgan Main/ })).toHaveCount(2);

  await page.goto(`/contacts/${MAIN}`);
  await expect(page.getByRole("heading", { name: "Morgan Main" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Test Ridge Lacrosse", exact: true })).toBeVisible();
  await expect(page.getByText("Same email")).toBeVisible();
  await shot(page, "contact-page");
  await page.getByRole("button", { name: "Merge into this record" }).click();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.getByText(/No other record shares this person.s name or email/)).toBeVisible();
  await expect(page.getByText("President").first()).toBeVisible();

  const db = admin();
  const { count } = await db.from("contacts").select("id", { count: "exact", head: true }).eq("id", TWIN);
  expect(count).toBe(0);

  // Details are edited here and saved.
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("Notes").fill("Prefers a call after 5.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Prefers a call after 5.")).toBeVisible();
});

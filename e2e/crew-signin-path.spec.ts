import { expect, test, type Browser } from "@playwright/test";
import { admin, COMPANY_ID } from "./helpers";
import { sentMail } from "./fake-gmail";

// Crew sign in with their own email. The office invites a crew member from
// their record; the crew member chooses a password on the emailed link, then
// signs in with it, with an emailed code, and after Forgot password. Mail is
// in test mode, so the invite is held to the test address; the code and the
// reset are the one exception and go to the crew member. A stranger's address
// gets no email and no account.
const CREW = "e2e00000-0000-4000-8000-0000000000e7";
const EMAIL = "nina@crew.e2e.test";
const FIRST = "first-password-1";
const SECOND = "second-password-2";

async function mailSince(before: number) {
  await expect.poll(async () => (await sentMail()).length - before, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  return (await sentMail()).slice(before);
}

async function signedOut(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  return { context, page: await context.newPage() };
}

test("crew member is invited, chooses a password, and signs in three ways", async ({ browser }) => {
  const db = admin();
  await db.from("crew_members").delete().eq("id", CREW);
  const { error } = await db.from("crew_members").insert({ id: CREW, company_id: COMPANY_ID, full_name: "Nina New", email: EMAIL, positions: ["poser"], level: 2, active: true });
  expect(error).toBeNull();

  // Before any invite, the sign-in page sends this address nothing.
  let before = (await sentMail()).length;
  const early = await signedOut(browser);
  await early.page.goto("/login");
  await early.page.getByRole("button", { name: "Email me a code instead" }).click();
  await early.page.locator('input[name="email"]').fill(EMAIL);
  await early.page.getByRole("button", { name: "Email me a code" }).click();
  await expect(early.page.getByText("a code is on its way")).toBeVisible({ timeout: 20_000 });
  expect((await sentMail()).length).toBe(before);
  expect((await db.from("profiles").select("id").eq("email", EMAIL)).data).toEqual([]);
  await early.context.close();

  // Office: send the invite from the crew member's record.
  const office = await browser.newContext({ storageState: "e2e/.auth/office.json" });
  const page = await office.newPage();
  await page.goto(`/crew/${CREW}`);
  await page.getByRole("button", { name: "Send sign-in invite" }).click();
  const [invite] = await mailSince(before);
  expect(invite.to).toBe("josh-test@e2e.test");
  expect(invite.subject).toContain(EMAIL);
  const link = invite.body.match(/http:\/\/localhost:3100\/welcome\/[A-Za-z0-9_-]{43}/)?.[0];
  expect(link).toBeTruthy();
  await expect
    .poll(async () => (await db.from("crew_members").select("login_invited_at, login_invite_test").eq("id", CREW).single()).data)
    .toMatchObject({ login_invite_test: true });
  await page.goto("/crew/sign-in");
  await expect(page.getByText("Nina New")).toBeVisible();
  await office.close();

  // Crew: open the link (twice, as a mail scanner would first), choose a password.
  const first = await signedOut(browser);
  await first.page.goto(link!);
  await first.page.goto(link!);
  await expect(first.page.getByRole("heading", { name: "Welcome, Nina" })).toBeVisible();
  await first.page.locator('input[name="password"]').fill(FIRST);
  await first.page.locator('input[name="again"]').fill(FIRST);
  await first.page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(first.page).not.toHaveURL(/\/(welcome|login|waiting)/, { timeout: 20_000 });
  const { data: linked } = await db.from("crew_members").select("profile_id").eq("id", CREW).single();
  expect(linked?.profile_id).toBeTruthy();
  const { data: roles } = await db.from("profile_roles").select("role").eq("profile_id", linked!.profile_id!);
  expect(roles?.map((r) => r.role)).toEqual(["crew"]);
  // The link is used up.
  await first.page.goto(link!);
  await expect(first.page.getByRole("heading", { name: "Link expired" })).toBeVisible();
  await first.context.close();

  // Email and password, with a wrong password first.
  const second = await signedOut(browser);
  await second.page.goto("/login?next=/shifts");
  await second.page.locator('input[name="email"]').fill(EMAIL);
  await second.page.locator('input[name="password"]').fill("not-the-password");
  await second.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(second.page.getByText("did not match")).toBeVisible({ timeout: 20_000 });
  await second.page.locator('input[name="password"]').fill(FIRST);
  await second.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(second.page).toHaveURL(/\/shifts/, { timeout: 20_000 });
  // Notices are for the office: crew have no Notices tab and no page.
  await expect(second.page.getByRole("link", { name: "My shifts" }).first()).toBeVisible();
  await expect(second.page.getByRole("link", { name: /Notices/ })).toHaveCount(0);
  await second.page.goto("/notices");
  await expect(second.page).toHaveURL(/\/shifts/, { timeout: 20_000 });
  await second.context.close();

  // An emailed code.
  before = (await sentMail()).length;
  const third = await signedOut(browser);
  await third.page.goto("/login?next=/shifts");
  await third.page.getByRole("button", { name: "Email me a code instead" }).click();
  await third.page.locator('input[name="email"]').fill(EMAIL);
  await third.page.getByRole("button", { name: "Email me a code" }).click();
  const [codeMail] = await mailSince(before);
  expect(codeMail.to).toBe(EMAIL);
  expect(codeMail.subject).not.toContain("TEST");
  const code = codeMail.body.match(/\b\d{6}\b/)?.[0];
  expect(code).toBeTruthy();
  await third.page.locator('input[name="code"]').fill("000000" === code ? "111111" : "000000");
  await third.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(third.page.getByText("That code did not work")).toBeVisible({ timeout: 20_000 });
  await third.page.locator('input[name="code"]').fill(code!);
  await third.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(third.page).toHaveURL(/\/shifts/, { timeout: 20_000 });
  await third.context.close();

  // Forgot password: a new link, a new password, and the old one stops working.
  before = (await sentMail()).length;
  const fourth = await signedOut(browser);
  await fourth.page.goto("/login");
  await fourth.page.getByRole("button", { name: "Forgot password" }).click();
  await fourth.page.locator('input[name="email"]').fill(EMAIL);
  await fourth.page.getByRole("button", { name: "Email me a link" }).click();
  const [resetMail] = await mailSince(before);
  expect(resetMail.to).toBe(EMAIL);
  const resetLink = resetMail.body.match(/http:\/\/localhost:3100\/welcome\/[A-Za-z0-9_-]{43}/)?.[0];
  expect(resetLink).toBeTruthy();
  await fourth.page.goto(resetLink!);
  await expect(fourth.page.getByRole("heading", { name: "New password" })).toBeVisible();
  await fourth.page.locator('input[name="password"]').fill(SECOND);
  await fourth.page.locator('input[name="again"]').fill(SECOND);
  await fourth.page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(fourth.page).not.toHaveURL(/\/(welcome|login|waiting)/, { timeout: 20_000 });
  await fourth.context.close();

  const fifth = await signedOut(browser);
  await fifth.page.goto("/login");
  await fifth.page.locator('input[name="email"]').fill(EMAIL);
  await fifth.page.locator('input[name="password"]').fill(FIRST);
  await fifth.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(fifth.page.getByText("did not match")).toBeVisible({ timeout: 20_000 });
  await fifth.context.close();
});

test("a stranger's address gets no email and no account", async ({ browser }) => {
  const before = (await sentMail()).length;
  const { context, page } = await signedOut(browser);
  await page.goto("/login");
  await page.getByRole("button", { name: "Forgot password" }).click();
  await page.locator('input[name="email"]').fill("stranger@nowhere.e2e.test");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByText("is on its way")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page.getByRole("button", { name: "Email me a code instead" }).click();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText("a code is on its way")).toBeVisible({ timeout: 20_000 });
  expect((await sentMail()).length).toBe(before);
  expect((await admin().from("profiles").select("id").eq("email", "stranger@nowhere.e2e.test")).data).toEqual([]);
  await context.close();
});

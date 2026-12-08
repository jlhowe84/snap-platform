import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { sentMail } from "./fake-gmail";
import { admin, COMPANY_ID } from "./helpers";
import { hashHelperKey } from "../lib/helper/evidence";

// The Teams board: while a job's Team composites step is open, the iMac
// helper lists its TEAMS folder, and the office sees each team's expected
// count beside its cut-outs and saved composite, then ticks teams done. The
// real script runs against a temporary folder standing in for the NAS.
// Captura is not reachable here, so its counts are put in as the server
// would write them.
test.use({ storageState: "e2e/.auth/office.json" });

const JOB = "e2e00000-0000-4000-8000-0000000000b6";
const KEY = `snaph_${"C".repeat(43)}`;
const FOLDER = "26 Test Creek Softball Fall";

test("helper lists the team folders and the office works the Teams board", async ({ page, browser }) => {
  const db = admin();
  const { data: book, error: bookError } = await db
    .from("playbooks")
    .insert({ company_id: COMPANY_ID, key: "e2e_production", name: "Production", kind: "production" })
    .select("id")
    .single();
  expect(bookError).toBeNull();
  const { data: step, error: stepError } = await db
    .from("playbook_steps")
    .insert({ company_id: COMPANY_ID, playbook_id: book!.id, position: 12, name: "Team Composites", stage: "Composites", panel: "comp_board" })
    .select("id")
    .single();
  expect(stepError).toBeNull();
  const { error: taskError } = await db.from("tasks").insert({ company_id: COMPANY_ID, job_id: JOB, title: "Team Composites", status: "todo", playbook_step_id: step!.id });
  expect(taskError).toBeNull();
  await db.from("jobs").update({ nas_folder: FOLDER }).eq("id", JOB);
  expect((await db.from("helper_devices").insert({ company_id: COMPANY_ID, name: "Teams iMac", token_hash: hashHelperKey(KEY) })).error).toBeNull();
  // What a Captura read would have written.
  expect(
    (
      await db.from("job_comp_teams").insert([
        { company_id: COMPANY_ID, job_id: JOB, name: "U10 Blue", in_captura: true, players: 2, coaches: 1, expected: 3, no_pose: ["Bo Jones"] },
        { company_id: COMPANY_ID, job_id: JOB, name: "U8 Green", in_captura: true, players: 1, coaches: 0, expected: 1, no_pose: [] },
      ])
    ).error,
  ).toBeNull();
  await db.from("job_comp_boards").insert({ job_id: JOB, company_id: COMPANY_ID, captura_at: new Date().toISOString() });
  // The league's schedule files the same teams as a short name in a division, and holds a sponsor already.
  expect(
    (
      await db.from("teams").insert([
        { company_id: COMPANY_ID, job_id: JOB, name: "Blue", division: "U10", source: "roster" },
        { company_id: COMPANY_ID, job_id: JOB, name: "Green", division: "U8", sponsor: "Corner Deli", source: "roster" },
      ])
    ).error,
  ).toBeNull();

  const root = mkdtempSync(join(tmpdir(), "snap-teams-"));
  const teams = join(root, "PHOTOS", FOLDER, "TEAMS");
  const old = new Date(Date.now() - 120_000);
  const save = (name: string) => {
    writeFileSync(join(teams, "JPEG", name), "x");
    utimesSync(join(teams, "JPEG", name), old, old);
  };
  mkdirSync(join(teams, "PNG", "U10 Blue"), { recursive: true });
  mkdirSync(join(teams, "PNG", "U8 Green"), { recursive: true });
  mkdirSync(join(teams, "JPEG"), { recursive: true });
  for (const n of ["Smith-Al-player-1_T.png", "Roe-Ed-player-2_T.png", "TOP_Lee-Cy-coach-3_T.png", "Poe-Jo-player-4_T.png"]) writeFileSync(join(teams, "PNG", "U10 Blue", n), "x");
  writeFileSync(join(teams, "PNG", "U8 Green", "Day-Di-player-5_T.png"), "x");
  save("U8 Green.jpg");
  // One real composite, so the helper has a picture to send.
  execFileSync("python3", ["-c", "import sys\nfrom PIL import Image\nImage.new('RGB', (3000, 2000), 'darkgreen').save(sys.argv[1], 'JPEG')", join(teams, "JPEG", "U8 Green.jpg")]);
  utimesSync(join(teams, "JPEG", "U8 Green.jpg"), old, old);
  save("U8 Gren.jpg");
  // The helper runs with its own HOME, so point it at wherever this machine keeps Pillow.
  const pillow = execFileSync("python3", ["-c", "import os, PIL; print(os.path.dirname(os.path.dirname(PIL.__file__)))"], { encoding: "utf8" }).trim();
  const env = { ...process.env, HOME: root, SNAP_PLATFORM_URL: "http://localhost:3100", SNAP_HELPER_KEY: KEY, SNAP_NAS_PHOTOS: join(root, "PHOTOS"), SNAP_PHOTO_IMPORT: join(root, "PHOTO IMPORT"), PYTHONPATH: pillow };
  execFileSync("python3", ["helper/snap-helper.py", "teams"], { env, encoding: "utf8" });

  // 1. The job view sums the board under its step.
  await page.goto(`/production/${JOB}`);
  await expect(page.getByText("U10 Blue: 1 more cut-out than expected")).toBeVisible();
  await page.getByRole("link", { name: "Open Teams board" }).click();

  // 2. The board: counts, the saved composite, the stray file and its nearest team.
  await expect(page.getByRole("heading", { name: "U10 Blue" })).toBeVisible();
  const blue = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "U10 Blue" }) });
  const green = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "U8 Green" }) });
  await expect(blue.getByText("1 more cut-out than expected")).toBeVisible();
  await expect(blue.getByText("No team pose: Bo Jones")).toBeVisible();
  await expect(blue.getByText("Composite not saved yet")).toBeVisible();
  await expect(green.getByText("Counts match")).toBeVisible();
  await expect(green.getByText("Saved U8 Green.jpg")).toBeVisible();
  await expect(page.getByText("1 file in TEAMS/JPEG matches no team")).toBeVisible();
  await expect(page.getByText("closest team: U8 Green")).toBeVisible();

  // The composite's picture is on its team, opens large, and is served only to the desk.
  const thumb = green.getByRole("button", { name: "Open the composite U8 Green.jpg" });
  await expect(thumb).toBeVisible();
  const src = await thumb.locator("img").getAttribute("src");
  expect(src).toMatch(new RegExp(`^/production/${JOB}/teams/image/[0-9a-f-]{36}\\?v=\\d+$`));
  await expect.poll(() => thumb.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1600);
  await thumb.click();
  await expect(page.getByRole("dialog", { name: "Composite U8 Green.jpg" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  const asOffice = await page.request.get(src!);
  expect(asOffice.status()).toBe(200);
  expect(asOffice.headers()["content-type"]).toBe("image/jpeg");
  expect(asOffice.headers()["cache-control"]).toContain("private");
  const crew = await browser.newContext({ storageState: "e2e/.auth/crew.json" });
  expect((await crew.request.get(src!, { maxRedirects: 0 })).status()).not.toBe(200);
  await crew.close();
  const nobody = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  expect((await nobody.request.get(src!, { maxRedirects: 0 })).status()).not.toBe(200);
  await nobody.close();
  // The file that matches no team is not a picture, so it has none.
  expect((await db.from("job_comp_images").select("name").eq("job_id", JOB)).data).toEqual([{ name: "U8 Green.jpg" }]);

  // 3. A sponsor is typed and kept; a team is ticked done in the person's name.
  //    The sponsor the schedule held is already on the board, and the board's change goes back to the schedule.
  await expect(green.getByLabel("Sponsors")).toHaveValue("Corner Deli");
  await green.getByLabel("Sponsors").fill("Main Street Pizza");
  await green.getByLabel("Notes").click();
  await expect.poll(async () => (await db.from("job_comp_teams").select("sponsors").eq("job_id", JOB).eq("name", "U8 Green").single()).data?.sponsors).toBe("Main Street Pizza");
  // The composite's arrival ticked the team by itself; U10 Blue, with no composite, is not ticked.
  await expect(green.getByText(/Done when the composite arrived/)).toBeVisible();
  await expect(blue.getByRole("button", { name: "Mark done" })).toBeVisible();
  // A person's Undo holds when the helper comes round again with the same file.
  await green.getByRole("button", { name: "Undo" }).click();
  await expect(green.getByRole("button", { name: "Mark done" })).toBeVisible();
  execFileSync("python3", ["helper/snap-helper.py", "teams"], { env, encoding: "utf8" });
  expect((await db.from("job_comp_teams").select("done_at").eq("job_id", JOB).eq("name", "U8 Green").single()).data?.done_at).toBeNull();
  await green.getByRole("button", { name: "Mark done" }).click();
  await expect(green.getByText(/Done by Oscar Office/)).toBeVisible();
  const { data: row } = await db.from("job_comp_teams").select("sponsors, done_at, cutouts").eq("job_id", JOB).eq("name", "U8 Green").single();
  expect(row).toMatchObject({ sponsors: "Main Street Pizza", cutouts: 1 });
  expect(row?.done_at).not.toBeNull();

  expect((await db.from("teams").select("sponsor, names_locked_at").eq("job_id", JOB).eq("name", "Green").single()).data).toMatchObject({ sponsor: "Main Street Pizza" });

  //    The name on the team photo is typed on the picture day schedule in the portal and shows on the board.
  await page.goto(`/portal/${JOB}/schedule`);
  const blueRow = page.getByRole("listitem").filter({ has: page.locator('input[name="name"][value="Blue"]') });
  await blueRow.getByRole("textbox", { name: "Name on team photo" }).fill("Blue Thunder");
  await blueRow.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await db.from("job_comp_teams").select("graphic_name").eq("job_id", JOB).eq("name", "U10 Blue").single()).data?.graphic_name).toBe("Blue Thunder");
  await page.goto(`/production/${JOB}/teams`);
  await expect(blue.getByLabel("Graphic name")).toHaveValue("Blue Thunder");

  // 4. The filter and the Production board's card.
  await page.getByRole("link", { name: /To check 1/ }).click();
  await expect(page.getByRole("heading", { name: "U8 Green" })).toHaveCount(0);
  await page.goto("/production");
  await expect(page.getByText("Teams 1 of 2, 1 to check")).toBeVisible();

  // 5. A proof: the office sends U8 Green to a coach; the coach opens the link
  //    with no account, sees a watermarked copy and the names, leaves a note
  //    and asks for changes; the board shows the answer.
  await page.goto(`/production/${JOB}/teams`);
  const before = (await sentMail()).length;
  await page.getByText("Send a proof").click();
  await page.locator("#proofs").getByRole("checkbox", { name: "U8 Green" }).check();
  await page.getByLabel("Send to (email)").fill("coach@league.test");
  await page.getByLabel("Their name").fill("Casey Coach");
  await page.getByLabel("Note to go with it").fill("Please check the back row.");
  await page.getByRole("button", { name: "Send proof" }).click();
  await expect(page.getByText(/Test mode: the proof of 1 team went only to the test address/)).toBeVisible({ timeout: 20_000 });
  const mail = (await sentMail()).slice(before);
  expect(mail).toHaveLength(1);
  // Mail is in test mode here: the guard sends it to the test address, never the coach.
  expect(mail[0].to).toContain("josh-test@e2e.test");
  expect(mail[0].to).not.toContain("coach@league.test");
  expect(mail[0].body).toContain("Hi Casey,");
  expect(mail[0].body).toContain("Please check the back row.");
  const link = mail[0].body.match(/http:\/\/localhost:3100(\/proof\/[A-Za-z0-9_-]{43})/)?.[1];
  expect(link).toBeTruthy();
  const { data: proof } = await db.from("comp_proofs").select("id, token_hash, emailed_test, comp_proof_items(id, path)").eq("job_id", JOB).single();
  expect(proof?.emailed_test).toBe(true);
  expect(proof?.token_hash).not.toContain(link!.slice(7));

  const coach = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const view = await coach.newPage();
  await view.goto(link!);
  await expect(view.getByRole("heading", { name: "U8 Green" })).toBeVisible();
  await expect(view.getByText("Please check the back row.")).toBeVisible();
  const proofImg = view.getByAltText("Proof of the team photo for U8 Green");
  await expect.poll(() => proofImg.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1400);
  // The link opens its own proof only: not the board, not the board's picture, not another proof's picture.
  expect((await coach.request.get(src!, { maxRedirects: 0 })).status()).not.toBe(200);
  expect((await coach.request.get(`/production/${JOB}/teams`, { maxRedirects: 0 })).status()).not.toBe(200);
  expect((await coach.request.get(`/proof/${"A".repeat(43)}/image/${proof!.comp_proof_items[0].id}`)).status()).toBe(404);
  await view.getByLabel("Anything to fix on this one?").fill("Day is spelled Dai.");
  await view.getByLabel("Anything else we should know?").fill("Otherwise great.");
  await view.getByRole("button", { name: "Request changes" }).click();
  await expect(view.getByText(/Changes requested. Thank you/)).toBeVisible();
  await expect(view.getByRole("button", { name: "Approve" })).toHaveCount(0);

  await page.reload();
  const proofs = page.locator("#proofs");
  await expect(proofs.getByText("Casey Coach (coach@league.test)")).toBeVisible();
  await expect(proofs.getByText("Changes requested")).toBeVisible();
  await expect(proofs.getByText("U8 Green: Day is spelled Dai.")).toBeVisible();
  await expect(proofs.getByText("Note: Otherwise great.")).toBeVisible();
  await expect(green.getByText(/Proof: changes requested · Casey Coach/)).toBeVisible();

  // A second proof, closed by the office before it is answered: its link shows nothing more.
  await page.getByText("Send a proof").click();
  await page.locator("#proofs").getByRole("checkbox", { name: "U8 Green" }).check();
  await page.getByLabel("Send to (email)").fill("league@league.test");
  const before2 = (await sentMail()).length;
  await page.getByRole("button", { name: "Send proof" }).click();
  await expect.poll(async () => (await sentMail()).length, { timeout: 20_000 }).toBe(before2 + 1);
  const link2 = (await sentMail())[before2].body.match(/http:\/\/localhost:3100(\/proof\/[A-Za-z0-9_-]{43})/)?.[1];
  await page.reload();
  await proofs.getByRole("button", { name: "Close link" }).click();
  await expect(proofs.getByText("Link closed")).toBeVisible();
  await view.goto(link2!);
  await expect(view.getByRole("heading", { name: "This proof is no longer open" })).toBeVisible();
  const { data: closed } = await db.from("comp_proofs").select("comp_proof_items(id)").eq("job_id", JOB).not("revoked_at", "is", null).single();
  expect((await coach.request.get(`${link2}/image/${closed!.comp_proof_items[0].id}`)).status()).toBe(404);
  await coach.close();

  // 6. A composite deleted on the NAS takes its picture with it. A person's
  //    tick stays; a tick the platform made goes with the composite.
  unlinkSync(join(teams, "JPEG", "U8 Green.jpg"));
  execFileSync("python3", ["helper/snap-helper.py", "teams"], { env, encoding: "utf8" });
  expect((await db.from("job_comp_teams").select("done_at").eq("job_id", JOB).eq("name", "U8 Green").single()).data?.done_at).not.toBeNull();
  execFileSync("python3", ["-c", "import sys\nfrom PIL import Image\nImage.new('RGB', (3000, 2000), 'darkgreen').save(sys.argv[1], 'JPEG')", join(teams, "JPEG", "U8 Green.jpg")]);
  utimesSync(join(teams, "JPEG", "U8 Green.jpg"), old, old);
  await db.from("job_comp_teams").update({ done_at: null, done_by: null }).eq("job_id", JOB).eq("name", "U8 Green");
  execFileSync("python3", ["helper/snap-helper.py", "teams"], { env, encoding: "utf8" });
  const { data: auto } = await db.from("job_comp_teams").select("done_at, done_by").eq("job_id", JOB).eq("name", "U8 Green").single();
  expect(auto?.done_at).not.toBeNull();
  expect(auto?.done_by).toBeNull();
  unlinkSync(join(teams, "JPEG", "U8 Green.jpg"));
  execFileSync("python3", ["helper/snap-helper.py", "teams"], { env, encoding: "utf8" });
  expect((await db.from("job_comp_teams").select("done_at").eq("job_id", JOB).eq("name", "U8 Green").single()).data?.done_at).toBeNull();
  expect((await db.from("job_comp_images").select("name").eq("job_id", JOB)).data).toEqual([]);
  expect((await page.request.get(src!)).status()).toBe(404);
});

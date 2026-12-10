import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { helperJobs } from "@/lib/helper/evidence";
import { canAskForRun, helperTrouble, HelperRunStatus, runPhase, versionAtLeast } from "@/lib/helper/run";
import { findingRows, HelperQaReport, openCounts, QA_KINDS, qaLine, sheetPath } from "@/lib/helper/qa";

const run = promisify(execFile);
// A 1x1 PNG, so the contact sheet has something real to open.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const JOB = "11111111-1111-4111-8111-111111111111";

describe("which jobs get a team folder check", () => {
  const row = { id: "a", name: "A", status: "in_production", nas_folder: null, production_started_at: "2026-11-01T10:00:00Z", days: ["2026-11-14"] };
  const done = new Map([["a", { import_done_at: "2026-11-15T00:00:00Z", upload_done_at: "2026-11-16T00:00:00Z" }]]);
  const opts = { connectedAt: "2026-11-20T00:00:00Z", today: "2026-11-27" };

  it("keeps a job on the list while its QA step is open, though everything else is counted", () => {
    // In production the folders are still counted, so the job page keeps up; no team check without the open step.
    expect(helperJobs([row], done, opts)).toEqual([{ id: "a", folder: "26 A", create: false, import: true, upload: true, qa: false, teams: false }]);
    expect(helperJobs([row], done, { ...opts, qa: new Set(["a"]) })).toEqual([{ id: "a", folder: "26 A", create: false, import: true, upload: true, qa: true, teams: true }]);
  });

  it("does not check a job that has left production", () => {
    expect(helperJobs([{ ...row, status: "at_lab" }], done, { ...opts, qa: new Set(["a"]) })).toEqual([]);
  });
});

describe("the QA list", () => {
  it("files each kind and drops repeats", () => {
    const rows = findingRows([
      { kind: "duplicate", team: "U10", detail: "Smith-Al is here twice" },
      { kind: "duplicate", team: "U10", detail: "Smith-Al is here twice" },
      { kind: "small", team: "U8", detail: "2 players, 1 coach" },
      { kind: "coach_two_teams", team: "", detail: "Lee Cy: A, B" },
    ]);
    expect(rows.map((r) => r.severity)).toEqual(["fix", "check", "note"]);
  });

  it("counts what is still open for the board card", () => {
    const n = openCounts([
      { severity: "fix", resolved_at: null },
      { severity: "fix", resolved_at: "2026-12-07T00:00:00Z" },
      { severity: "check", resolved_at: null },
      { severity: "note", resolved_at: null },
    ]);
    expect(qaLine(true, n)).toBe("QA: 1 to fix, 1 to check");
    expect(qaLine(true, { fix: 0, check: 0, note: 3 })).toBe("QA: nothing to fix");
    expect(qaLine(false, n)).toBeNull();
    expect(sheetPath("26 A")).toBe("SNAP Photo/PHOTOS/26 A/TEAMS/QA/Team cut-out contact sheet.pdf");
  });

  it("refuses a kind the platform does not know", () => {
    const job = { id: JOB, folder: "26 A", teams: 1, cutouts: 1, renamed: 0 };
    expect(HelperQaReport.safeParse({ version: "1.3.0", job: { ...job, findings: [{ kind: "made_up", team: "", detail: "x" }] } }).success).toBe(false);
    expect(HelperQaReport.safeParse({ version: "1.3.0", job: { ...job, folder: "../etc", findings: [] } }).success).toBe(false);
  });
});

// The real script against a folder shaped like the NAS and a stand-in platform.
describe("the helper's team folder check", () => {
  const root = mkdtempSync(join(tmpdir(), "snap-qa-"));
  const nas = join(root, "PHOTOS");
  const png = join(nas, "26 Test League", "TEAMS", "PNG");
  const reports: HelperQaReport[] = [];
  let server: Server;
  let env: NodeJS.ProcessEnv;
  const helper = (...args: string[]) => run("python3", ["helper/snap-helper.py", ...args], { env, encoding: "utf8" });

  beforeAll(async () => {
    const files: Record<string, string[]> = {
      "U10 Blue": [
        "Smith-Al-player-DSC_1_T.png",
        "Smith-Al-player-DSC_2_T.png",
        "Roe-Ed-player-DSC_3_T.png",
        "Poe-Jo-player-DSC_4_T.png",
        "Doe-Mo-player-DSC_5_T.png",
        "Lee-Head Coach Cy-coach-DSC_6_T.png",
        "Jones-Coach Bo-player-DSC_7_T.png",
        "TOP_Day-Coach Di-coach-DSC_8_T.png",
      ],
      "U10 Red": ["Roe-Ed-player-DSC_9_T.png", "Kim-Coach Lu-coach-DSC_10_T.png", "TOP_Kim-Coach Lu-coach-DSC_10_T.png", "odd file.png"],
      "U8 Green": [],
    };
    for (const [team, names] of Object.entries(files)) {
      mkdirSync(join(png, team), { recursive: true });
      for (const n of names) writeFileSync(join(png, team, n), PNG);
    }
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/api/helper/jobs") return res.end(JSON.stringify({ jobs: [{ id: JOB, folder: "26 Test League", create: false, import: false, upload: false, qa: true }] }));
        if (req.url === "/api/helper/qa") {
          const parsed = HelperQaReport.safeParse(JSON.parse(body));
          if (!parsed.success) {
            res.statusCode = 400;
            return res.end("{}");
          }
          reports.push(parsed.data);
          return res.end(JSON.stringify({ findings: parsed.data.job.findings.length }));
        }
        res.end(JSON.stringify({ recorded: 0 }));
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address() as { port: number };
    env = {
      NODE_ENV: "test",
      PATH: process.env.PATH,
      HOME: join(root, "home"),
      SNAP_PLATFORM_URL: `http://127.0.0.1:${port}`,
      SNAP_HELPER_KEY: `snaph_${"A".repeat(43)}`,
      SNAP_NAS_PHOTOS: nas,
      SNAP_PHOTO_IMPORT: join(root, "PHOTO IMPORT"),
      SNAP_HELPER_STATE: join(root, "state", "state.json"),
    };
  });

  afterAll(() => {
    server?.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("changes and sends nothing on a dry run", async () => {
    const { stdout } = await helper("qa", "--dry-run");
    expect(stdout).toContain("U10 Blue/Lee-Head Coach Cy-coach-DSC_6_T.png");
    expect(reports).toHaveLength(0);
    expect(readdirSync(join(png, "U10 Blue"))).toContain("Lee-Head Coach Cy-coach-DSC_6_T.png");
  });

  it("waits for the folders to stop changing, then renames coaches and reports the list", async () => {
    await helper("qa");
    expect(reports).toHaveLength(0);
    await helper("qa");
    expect(reports.length).toBeGreaterThanOrEqual(1);
    const first = reports[0].job;
    expect([first.teams, first.cutouts, first.renamed]).toEqual([3, 12, 2]);
    const kinds = first.findings.map((f) => f.kind).sort();
    expect(kinds).toEqual(["duplicate", "duplicate", "empty", "in_two_teams", "rename_skipped", "small", "typed_wrong", "unparsed"]);
    for (const f of first.findings) expect(f.kind in QA_KINDS).toBe(true);
    expect(first.findings.find((f) => f.kind === "in_two_teams")?.detail).toBe("Roe Ed: U10 Blue, U10 Red");

    const blue = readdirSync(join(png, "U10 Blue"));
    expect(blue).toContain("TOP_Lee-Head Coach Cy-coach-DSC_6_T.png");
    expect(blue).toContain("TOP_Jones-Coach Bo-player-DSC_7_T.png");
    expect(blue).toContain("Smith-Al-player-DSC_1_T.png");
    // Never over a file that is already there.
    expect(readdirSync(join(png, "U10 Red"))).toContain("Kim-Coach Lu-coach-DSC_10_T.png");

    // The contact sheet, or a plain word on why there is none.
    const last = reports.at(-1)!.job;
    if (last.sheets) expect(existsSync(join(nas, "26 Test League", "TEAMS", "QA", "Team cut-out contact sheet.pdf"))).toBe(true);
    else expect(last.sheets_problem).toContain("Pillow");
  });

  it("stays quiet until the files change, then checks again", async () => {
    const before = reports.length;
    await helper("qa");
    expect(reports).toHaveLength(before);
    rmSync(join(png, "U10 Blue", "Smith-Al-player-DSC_2_T.png"));
    await helper("qa");
    await helper("qa");
    expect(reports.length).toBeGreaterThan(before);
    const again = reports[before].job;
    expect(again.renamed).toBe(0);
    expect(again.findings.filter((f) => f.kind === "duplicate" && f.team === "U10 Blue")).toHaveLength(0);
  });
});

// "Check now": the one-minute run picks a request up, checks at once and says how it ended.
describe("a check someone asked for", () => {
  const root = mkdtempSync(join(tmpdir(), "snap-asked-"));
  const nas = join(root, "PHOTOS");
  const png = join(nas, "26 Asked League", "TEAMS", "PNG");
  const RUN = "22222222-2222-4222-8222-222222222222";
  const statuses: HelperRunStatus[] = [];
  const reports: HelperQaReport[] = [];
  const asks: string[] = [];
  let pending = true;
  let server: Server;
  let env: NodeJS.ProcessEnv;
  const helper = (extra: Record<string, string>, ...args: string[]) => run("python3", ["helper/snap-helper.py", ...args], { env: { ...env, ...extra }, encoding: "utf8" });

  beforeAll(async () => {
    mkdirSync(join(png, "U12 Gold"), { recursive: true });
    for (const n of ["Abel-Al-player-1_T.png", "Baker-Bo-player-2_T.png", "Cole-Cy-player-3_T.png", "Dunn-Di-player-4_T.png", "Eads-Coach Ed-coach-5_T.png"]) {
      writeFileSync(join(png, "U12 Gold", n), PNG);
    }
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url?.startsWith("/api/helper/jobs")) {
          asks.push(req.url);
          // The QA step is closed on this job: only the request makes the helper look.
          return res.end(JSON.stringify({ jobs: [], runs: pending ? [{ id: RUN, job_id: JOB, folder: "26 Asked League" }] : [] }));
        }
        if (req.url === "/api/helper/run-status") {
          const parsed = HelperRunStatus.safeParse(JSON.parse(body));
          if (!parsed.success || (parsed.data.state === "started" && !pending)) {
            res.statusCode = parsed.success ? 409 : 400;
            return res.end("{}");
          }
          if (parsed.data.state === "started") pending = false;
          statuses.push(parsed.data);
          return res.end(JSON.stringify({ ok: true }));
        }
        if (req.url === "/api/helper/qa") {
          const parsed = HelperQaReport.safeParse(JSON.parse(body));
          if (!parsed.success) {
            res.statusCode = 400;
            return res.end("{}");
          }
          reports.push(parsed.data);
        }
        res.end("{}");
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address() as { port: number };
    env = {
      NODE_ENV: "test",
      PATH: process.env.PATH,
      HOME: join(root, "home"),
      SNAP_PLATFORM_URL: `http://127.0.0.1:${port}`,
      SNAP_HELPER_KEY: `snaph_${"A".repeat(43)}`,
      SNAP_NAS_PHOTOS: nas,
      SNAP_PHOTO_IMPORT: join(root, "PHOTO IMPORT"),
      SNAP_HELPER_STATE: join(root, "state", "state.json"),
      SNAP_HELPER_SETTLE: "0.2",
    };
  });

  afterAll(() => {
    server?.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("says why when the NAS is not mounted, and tells the platform so", async () => {
    await helper({ SNAP_NAS_PHOTOS: join(root, "not mounted") }, "teams-run");
    expect(asks.at(-1)).toBe("/api/helper/jobs?nas=0");
    expect(statuses.map((s) => s.state)).toEqual(["started", "failed"]);
    expect(statuses[1].summary).toContain("NAS is not mounted");
    expect(reports).toHaveLength(0);
  });

  it("checks at the first ask, without the five-minute second look, and reports the counts", async () => {
    statuses.length = 0;
    pending = true;
    await helper({}, "teams-run");
    expect(asks.at(-1)).toBe("/api/helper/jobs?nas=1");
    expect(statuses.map((s) => s.state)).toEqual(["started", "finished"]);
    expect(statuses[1].summary).toMatch(/^5 cut-outs in 1 team, 0 to look into, 1 coach file renamed with TOP_/);
    expect(reports[0].job).toMatchObject({ id: JOB, cutouts: 5, renamed: 1 });
    expect(readdirSync(join(png, "U12 Gold"))).toContain("TOP_Eads-Coach Ed-coach-5_T.png");
    expect(existsSync(join(root, "state", "qa.lock"))).toBe(false);
  });

  it("checks again when asked again, though nothing changed, and leaves a taken request alone", async () => {
    statuses.length = 0;
    const before = reports.length;
    await helper({}, "teams-run");
    expect(statuses).toHaveLength(0);
    pending = true;
    await helper({}, "teams-run");
    expect(statuses.at(-1)?.state).toBe("finished");
    expect(statuses.at(-1)?.summary).toMatch(/^5 cut-outs in 1 team, 0 to look into/);
    expect(reports.length).toBeGreaterThan(before);
  });
});

describe("what the page says about a request", () => {
  const now = Date.parse("2026-12-09T20:00:00Z");
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const helper = { last_seen_at: ago(1), last_version: "1.6.0", nas_mounted: true, nas_checked_at: ago(1) };
  const row = { state: "requested", requested_at: ago(1), started_at: null, finished_at: null, summary: null };

  it("follows a request from asked to ended", () => {
    expect(runPhase(null, now)).toEqual({ phase: "none", live: false });
    expect(runPhase(row, now)).toEqual({ phase: "waiting", live: true });
    expect(runPhase({ ...row, requested_at: ago(5) }, now).phase).toBe("slow");
    expect(runPhase({ ...row, requested_at: ago(45) }, now)).toEqual({ phase: "dropped", live: false });
    expect(runPhase({ ...row, state: "running", started_at: ago(2) }, now)).toEqual({ phase: "running", live: true });
    expect(runPhase({ ...row, state: "running", started_at: ago(30) }, now).phase).toBe("lost");
    expect(runPhase({ ...row, state: "finished", finished_at: ago(0) }, now).phase).toBe("finished");
  });

  it("asks once while a request is on its way, and again after it ends", () => {
    expect(canAskForRun(null, helper, now)).toBe(true);
    expect(canAskForRun(row, helper, now)).toBe(false);
    expect(canAskForRun({ ...row, state: "failed" }, helper, now)).toBe(true);
    expect(canAskForRun({ ...row, requested_at: ago(45) }, helper, now)).toBe(true);
  });

  it("does not offer the button to a helper that cannot answer", () => {
    expect(canAskForRun(null, null, now)).toBe(false);
    expect(canAskForRun(null, { ...helper, last_version: "1.5.0" }, now)).toBe(false);
    expect(versionAtLeast("1.10.0", "1.6.0")).toBe(true);
    expect(versionAtLeast("2.0", "1.6.0")).toBe(true);
    expect(versionAtLeast("junk", "1.6.0")).toBe(false);
  });

  it("names what is in the way: no helper, an old one, a quiet one, the NAS", () => {
    expect(helperTrouble(null, now)).toEqual(["not_connected"]);
    expect(helperTrouble(helper, now)).toEqual([]);
    expect(helperTrouble({ ...helper, last_version: "1.5.0", nas_mounted: false }, now)).toEqual(["old_version", "nas"]);
    // An old "not mounted" says nothing about now.
    expect(helperTrouble({ ...helper, last_seen_at: ago(40), nas_mounted: false }, now)).toEqual(["quiet"]);
  });
});

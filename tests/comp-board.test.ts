import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { helperJobs } from "@/lib/helper/evidence";
import { autoDoneLapses, teamForFile, isCompositeName, isJpeg, jobsToPurge, closestTeam, compLine, countState, fileTeams, HelperTeamsReport, summarize, teamsFromGallery } from "@/lib/production/comp-board";

const run = promisify(execFile);
const JOB = "11111111-1111-4111-8111-111111111111";
const at = "2026-12-08T15:00:00Z";

describe("team counts from a Captura gallery", () => {
  const img = (...names: string[]) => names.map((filename) => ({ filename }));
  const gallery = {
    id: 1001,
    groups: [
      { id: 7, name: "U10 Tigers" },
      { id: 8, name: "U8 Comets " },
      { id: 9, name: "U12 Empty" },
    ],
    subjects: [
      { firstName: "Al", lastName: "Smith", type: "player", galleryGroups: [7], images: img("DSC_1_IND.jpg", "DSC_2_T.jpg") },
      { firstName: "Al", lastName: "Smith", type: "player", galleryGroups: [7], images: img("DSC_3_T_2.jpg") },
      { firstName: "Bo", lastName: "Jones", type: "player", galleryGroups: [7], images: img("DSC_4_IND.jpg") },
      { firstName: "Cy", lastName: "Lee", type: "coach", galleryGroups: [7, 8], images: img("DSC_5_T 1.jpg") },
      { firstName: "Di", lastName: "Day", type: "player", galleryGroups: [8], images: img("DSC_6_T.jpg") },
      { firstName: "No", lastName: "Photos", type: "player", galleryGroups: [7, 9], images: [] },
    ],
  };

  it("counts only people with photos, players and coaches apart, and expects everyone with a team pose", () => {
    const teams = teamsFromGallery(gallery);
    expect(teams.map((t) => t.name)).toEqual(["U8 Comets", "U10 Tigers"]);
    const tigers = teams[1];
    expect(tigers).toMatchObject({ players: 3, coaches: 1, expected: 3, noPose: ["Bo Jones"], duplicates: ["Al Smith"] });
    expect(teams[0]).toMatchObject({ players: 1, coaches: 1, expected: 2, noPose: [], duplicates: [] });
    expect(tigers.roster[0].type).toBe("player");
    expect(tigers.roster.at(-1)).toMatchObject({ name: "Cy Lee", type: "coach", pose: true });
  });

  it("survives a response with nothing in it", () => {
    expect(teamsFromGallery(null)).toEqual([]);
    expect(teamsFromGallery({ subjects: [{ images: [{}], galleryGroups: [3] }] })[0]).toMatchObject({ name: "Unknown team", coaches: 1, expected: 0 });
  });
});

describe("composite files and their teams", () => {
  const names = ["U10 Tigers", "U8 Comets"];
  it("files a composite under the team it is named after, a split team's second file too", () => {
    const { byTeam, unmatched } = fileTeams(names, [
      { name: "u10 tigers.JPG", saved_at: at },
      { name: "U10 Tigers_2.jpg", saved_at: at },
      { name: "U10 Tigres.jpg", saved_at: at },
    ]);
    expect(byTeam.get("U10 Tigers")?.map((f) => f.name)).toEqual(["u10 tigers.JPG", "U10 Tigers_2.jpg"]);
    expect(byTeam.has("U8 Comets")).toBe(false);
    expect(unmatched.map((f) => f.name)).toEqual(["U10 Tigres.jpg"]);
  });

  it("keeps a team whose own name ends in a number apart from a split file", () => {
    const { byTeam } = fileTeams(["U10_2", "U10"], [{ name: "U10_2.jpg", saved_at: at }]);
    expect([...byTeam.keys()]).toEqual(["U10_2"]);
  });

  it("names the nearest team for a typing slip and nothing for a stranger", () => {
    expect(closestTeam("U10 Tigres.jpg", names)).toBe("U10 Tigers");
    expect(closestTeam("League composite.jpg", names)).toBeNull();
  });
});

describe("a team marked done by its composite", () => {
  it("finds the team a file is named after, and guesses at none", () => {
    expect(teamForFile(["U8 Green", "U10 Tigers"], "u10 tigers_2.JPG")).toBe("U10 Tigers");
    expect(teamForFile(["U8 Green"], "U8 Gren.jpg")).toBeNull();
  });
  it("takes back only its own tick, and only when the last composite has gone", () => {
    const auto = { done_at: "2026-12-08T10:00:00Z", done_by: null, hadFiles: true };
    expect(autoDoneLapses(auto, 0)).toBe(true);
    expect(autoDoneLapses(auto, 1)).toBe(false);
    expect(autoDoneLapses({ ...auto, done_by: "a-person" }, 0)).toBe(false);
    expect(autoDoneLapses({ ...auto, hadFiles: false }, 0)).toBe(false);
    expect(autoDoneLapses({ ...auto, done_at: null }, 0)).toBe(false);
  });
});

describe("the words on the board", () => {
  it("says which way a count is off", () => {
    expect(countState(13, 13)).toEqual({ state: "match", label: "Counts match" });
    expect(countState(14, 15).label).toBe("1 more cut-out than expected");
    expect(countState(14, 12).label).toBe("2 fewer cut-outs than expected");
    expect(countState(null, 4).state).toBe("unknown");
    expect(countState(4, null).label).toBe("No PNG folder yet");
  });

  it("sums a job for its card", () => {
    const s = summarize([
      { expected: 13, cutouts: 13, files: [{ name: "a.jpg", saved_at: at }], done_at: at },
      { expected: 14, cutouts: 15, files: [], done_at: null },
      { expected: null, cutouts: 3, files: [], done_at: null },
    ]);
    expect(s).toEqual({ teams: 3, done: 1, saved: 1, toCheck: 1 });
    expect(compLine(s)).toBe("Teams 1 of 3, 1 to check");
    expect(compLine(summarize([]))).toBeNull();
  });
});

describe("which jobs get a teams listing", () => {
  const row = { id: "a", name: "A", status: "in_production", nas_folder: null, production_started_at: "2026-11-01T10:00:00Z", days: ["2026-11-14"] };
  const done = new Map([["a", { import_done_at: "2026-11-15T00:00:00Z", upload_done_at: "2026-11-16T00:00:00Z" }]]);
  const opts = { connectedAt: "2026-11-20T00:00:00Z", today: "2026-11-27" };

  it("lists a job while its Team composites step is open, after QA is ticked", () => {
    expect(helperJobs([row], done, { ...opts, teams: new Set(["a"]) })).toEqual([{ id: "a", folder: "26 A", create: false, import: false, upload: false, qa: false, teams: true }]);
    expect(helperJobs([{ ...row, status: "at_lab" }], done, { ...opts, teams: new Set(["a"]) })).toEqual([]);
  });
});

describe("what the helper may send", () => {
  it("takes names and counts and refuses paths", () => {
    const job = { id: JOB, folder: "26 A", teams: [{ name: "U10", cutouts: 12 }], files: [{ name: "U10.jpg", saved_at: at }] };
    expect(HelperTeamsReport.safeParse({ version: "1.4.0", job }).success).toBe(true);
    expect(HelperTeamsReport.safeParse({ version: "1.4.0", job: { ...job, teams: null } }).success).toBe(true);
    expect(HelperTeamsReport.safeParse({ version: "1.4.0", job: { ...job, files: [{ name: "../U10.jpg", saved_at: at }] } }).success).toBe(false);
    expect(HelperTeamsReport.safeParse({ version: "1.4.0", job: { ...job, teams: [{ name: "a/b", cutouts: 1 }] } }).success).toBe(false);
  });
});

// The real script against a folder shaped like the NAS and a stand-in platform.
describe("the helper's teams listing", () => {
  const root = mkdtempSync(join(tmpdir(), "snap-teams-"));
  const nas = join(root, "PHOTOS");
  const teamsDir = join(nas, "26 Test League", "TEAMS");
  const reports: HelperTeamsReport[] = [];
  const pictures: { url: URL; type: string | undefined; bytes: Buffer }[] = [];
  let server: Server;
  let env: NodeJS.ProcessEnv;
  const helper = (...args: string[]) => run("python3", ["helper/snap-helper.py", ...args], { env, encoding: "utf8" });
  const old = new Date(Date.now() - 120_000);

  beforeAll(async () => {
    mkdirSync(join(teamsDir, "PNG", "U10 Blue"), { recursive: true });
    mkdirSync(join(teamsDir, "PNG", "U8 Green"), { recursive: true });
    mkdirSync(join(teamsDir, "JPEG"), { recursive: true });
    for (const n of ["Smith-Al-player-1_T.png", "TOP_Lee-Cy-coach-2_T.png", "notes.txt"]) writeFileSync(join(teamsDir, "PNG", "U10 Blue", n), "x");
    writeFileSync(join(teamsDir, "JPEG", "U10 Blue.jpg"), "x");
    utimesSync(join(teamsDir, "JPEG", "U10 Blue.jpg"), old, old);
    writeFileSync(join(teamsDir, "JPEG", "Still saving.jpg"), "x"); // written just now
    writeFileSync(join(teamsDir, "JPEG", "Empty.jpg"), "");
    utimesSync(join(teamsDir, "JPEG", "Empty.jpg"), old, old);
    writeFileSync(join(teamsDir, "JPEG", "layers.psd"), "x");
    utimesSync(join(teamsDir, "JPEG", "layers.psd"), old, old);
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        res.setHeader("Content-Type", "application/json");
        if (req.url?.startsWith("/api/helper/composite?")) {
          pictures.push({ url: new URL(req.url, "http://x"), type: req.headers["content-type"], bytes: Buffer.concat(chunks) });
          return res.end("{}");
        }
        if (req.url?.startsWith("/api/helper/jobs")) {
          return res.end(JSON.stringify({ jobs: [
            { id: JOB, folder: "26 Test League", create: false, import: false, upload: false, qa: false, teams: true },
            { id: "22222222-2222-4222-8222-222222222222", folder: "26 Not Asked", create: false, import: false, upload: true, qa: false, teams: false },
          ] }));
        }
        if (req.url === "/api/helper/teams") {
          const parsed = HelperTeamsReport.safeParse(JSON.parse(body));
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
      // The helper runs with its own HOME, so point it at wherever this machine keeps Pillow.
      PYTHONPATH: (await run("python3", ["-c", "import os, PIL; print(os.path.dirname(os.path.dirname(PIL.__file__)))"])).stdout.trim(),
    };
  });

  afterAll(() => {
    server?.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("sends nothing on a dry run", async () => {
    const { stdout } = await helper("teams", "--dry-run");
    expect(stdout).toContain("U10 Blue.jpg");
    expect(stdout).toContain("would send a picture of U10 Blue.jpg");
    expect(reports).toHaveLength(0);
    expect(pictures).toHaveLength(0);
  });

  it("sends cut-outs per folder and only the composites that have stopped changing", async () => {
    await helper("teams");
    expect(reports).toHaveLength(1);
    const job = reports[0].job;
    expect(job.teams).toEqual([{ name: "U10 Blue", cutouts: 2 }, { name: "U8 Green", cutouts: 0 }]);
    expect(job.files.map((f) => f.name)).toEqual(["U10 Blue.jpg"]);
    expect(reports[0].version).toBe("1.6.0");
    // A file that is not a picture is listed by name but no picture of it is sent.
    expect(pictures).toHaveLength(0);
  });

  it("stays quiet while nothing changes and speaks up when a composite is saved", async () => {
    await helper("teams");
    expect(reports).toHaveLength(1);
    writeFileSync(join(teamsDir, "JPEG", "U8 Green.jpg"), "x");
    utimesSync(join(teamsDir, "JPEG", "U8 Green.jpg"), old, old);
    await helper("teams");
    expect(reports).toHaveLength(2);
    expect(reports[1].job.files.map((f) => f.name)).toContain("U8 Green.jpg");
  });

  it("sends a web-size copy of a real composite once, and again only when it is saved again", async () => {
    const file = join(teamsDir, "JPEG", "U12 Gold.jpg");
    const make = (colour: string) =>
      run("python3", ["-c", "import sys\nfrom PIL import Image\nImage.new('RGB', (3000, 2000), sys.argv[2]).save(sys.argv[1], 'JPEG')", file, colour]);
    await make("navy");
    utimesSync(file, old, old);
    await helper("teams");
    expect(pictures).toHaveLength(1);
    const sent = pictures[0];
    expect(sent.type).toBe("image/jpeg");
    expect(sent.url.searchParams.get("job")).toBe(JOB);
    expect(sent.url.searchParams.get("name")).toBe("U12 Gold.jpg");
    expect(sent.url.searchParams.get("saved_at")).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(isJpeg(sent.bytes)).toBe(true);
    // 1,600 pixels on the long side: the size is in the JPEG's frame header.
    const sof = sent.bytes.indexOf(Buffer.from([0xff, 0xc0]));
    const sof2 = sent.bytes.indexOf(Buffer.from([0xff, 0xc2]));
    const at = sof >= 0 ? sof : sof2;
    expect([sent.bytes.readUInt16BE(at + 7), sent.bytes.readUInt16BE(at + 5)]).toEqual([1600, 1067]);

    await helper("teams");
    expect(pictures).toHaveLength(1);
    await make("darkgreen");
    const later = new Date(Date.now() - 60_000);
    utimesSync(file, later, later);
    await helper("teams");
    expect(pictures).toHaveLength(2);
  });
});

describe("composite pictures on the platform", () => {
  it("takes only a plain .jpg name", () => {
    expect(isCompositeName("U10 Blue.jpg")).toBe(true);
    expect(isCompositeName("U10 Blue_2.JPEG")).toBe(true);
    expect(isCompositeName("../U10.jpg")).toBe(false);
    expect(isCompositeName("a/b.jpg")).toBe(false);
    expect(isCompositeName(".hidden.jpg")).toBe(false);
    expect(isCompositeName("U10.png")).toBe(false);
  });

  it("knows a JPEG by its first bytes, not its name", () => {
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe(true);
    expect(isJpeg(new TextEncoder().encode("<html>"))).toBe(false);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });

  it("removes pictures a set number of days after close-out, and very old ones of a job never closed", () => {
    const now = new Date("2027-03-01T12:00:00Z");
    const jobs = [
      { id: "closed-long-ago", closed_out_at: "2027-01-15T12:00:00Z" },
      { id: "closed-last-week", closed_out_at: "2027-02-22T12:00:00Z" },
      { id: "open", closed_out_at: null },
      { id: "forgotten", closed_out_at: null },
    ];
    const first = new Map([["open", "2027-02-01T12:00:00Z"], ["forgotten", "2026-08-01T12:00:00Z"], ["closed-long-ago", "2026-12-08T12:00:00Z"], ["closed-last-week", "2026-12-08T12:00:00Z"]]);
    expect(jobsToPurge(jobs, first, 30, now)).toEqual(["closed-long-ago", "forgotten"]);
    expect(jobsToPurge(jobs, first, 5, now)).toEqual(["closed-long-ago", "closed-last-week", "forgotten"]);
  });
});

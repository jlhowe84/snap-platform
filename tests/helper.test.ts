import { describe, expect, it } from "vitest";
import { defaultFolderName, evidenceDone, hashHelperKey, helperJobs, HelperReport, looksLikeHelperKey, newHelperKey } from "@/lib/helper/evidence";

describe("helper keys", () => {
  it("makes a key that only its hash identifies", () => {
    const { key, hash } = newHelperKey();
    expect(looksLikeHelperKey(key)).toBe(true);
    expect(hash).toBe(hashHelperKey(key));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(looksLikeHelperKey("snaph_short")).toBe(false);
  });
});

describe("folder names", () => {
  it("uses the first photo day's year and a safe job name", () => {
    expect(defaultFolderName("Delco Phantoms Ice Hockey", "2026-11-21", "2026-11-27")).toBe("26 Delco Phantoms Ice Hockey");
    expect(defaultFolderName("A/B: League ", null, "2027-01-03")).toBe("27 A-B- League");
  });
});

describe("which jobs the helper looks at", () => {
  const base = { nas_folder: null, days: ["2026-11-14"] };
  const opts = { connectedAt: "2026-11-20T00:00:00Z", today: "2026-11-27" };

  it("makes folders only for jobs that started production after the helper was connected", () => {
    const jobs = helperJobs(
      [
        { ...base, id: "new", name: "New", status: "in_production", production_started_at: "2026-11-25T10:00:00Z" },
        { ...base, id: "old", name: "Old", status: "in_production", production_started_at: "2026-11-01T10:00:00Z" },
      ],
      new Map(),
      opts,
    );
    expect(jobs.map((j) => [j.id, j.create, j.import, j.upload])).toEqual([
      ["new", true, true, true],
      ["old", false, true, true],
    ]);
  });

  it("stops watching once the evidence is in, and after 60 days", () => {
    const jobs = helperJobs(
      [
        { ...base, id: "lab", name: "Lab", status: "at_lab", production_started_at: null },
        { ...base, id: "done", name: "Done", status: "delivered", production_started_at: null },
        { ...base, id: "stale", name: "Stale", status: "at_lab", production_started_at: null, days: ["2026-08-01"] },
      ],
      new Map([["done", { import_done_at: "x", upload_done_at: "y" }]]),
      opts,
    );
    expect(jobs.map((j) => [j.id, j.import, j.upload])).toEqual([["lab", false, true]]);
  });

  it("keeps counting a job's folders for as long as it is in production", () => {
    const jobs = helperJobs(
      [{ ...base, id: "busy", name: "Busy", status: "in_production", production_started_at: null }],
      new Map([["busy", { import_done_at: "x", upload_done_at: "y" }]]),
      opts,
    );
    expect(jobs.map((j) => [j.id, j.import, j.upload])).toEqual([["busy", true, true]]);
  });

  it("uses the folder name the office set", () => {
    const [j] = helperJobs([{ id: "a", name: "Long League Name", status: "in_production", nas_folder: "26 Short", production_started_at: null, days: [] }], new Map(), opts);
    expect(j.folder).toBe("26 Short");
  });
});

describe("when the evidence says done", () => {
  const e = { import_parts: [{ name: "Photographer 1", images: 300 }, { name: "Photographer 2", images: 0 }], import_images: 300, import_images_max: 300, session_images: 0, upload_exists: null, upload_images: null };

  it("needs a filled part for every photographer booked", () => {
    expect(evidenceDone(e, 1).importDone).toBe(true);
    expect(evidenceDone(e, 2).importDone).toBe(false);
    expect(evidenceDone(e, 0).importDone).toBe(true);
  });

  it("counts only the Capture One session when there is one (Josh, 2026-11-30)", () => {
    const futures = { ...e, import_parts: [{ name: "FINAL JPEGS", images: 87 }, { name: "TEAMS", images: 41 }], session_exists: true };
    expect(evidenceDone({ ...futures, session_images: 0 }, 1).importDone).toBe(false);
    expect(evidenceDone({ ...futures, session_images: 179 }, 1).importDone).toBe(true);
  });

  it("falls back to the session when there are no part folders", () => {
    expect(evidenceDone({ ...e, import_parts: [], session_images: 10 }, 2).importDone).toBe(true);
  });

  it("needs the NAS to hold at least the most images seen in PHOTO IMPORT", () => {
    expect(evidenceDone({ ...e, upload_exists: true, upload_images: 299 }, 1).uploadDone).toBe(false);
    expect(evidenceDone({ ...e, import_images: 0, upload_exists: true, upload_images: 300 }, 1).uploadDone).toBe(true);
    expect(evidenceDone({ ...e, upload_exists: null, upload_images: null }, 1).uploadDone).toBe(false);
    // From helper 1.1.0 the NAS session's originals decide, not the whole folder (Josh, 2026-11-30).
    expect(evidenceDone({ ...e, upload_exists: true, upload_images: 900, nas_session_exists: true, nas_session_images: 250 }, 1).uploadDone).toBe(false);
    expect(evidenceDone({ ...e, upload_exists: true, upload_images: 900, nas_session_exists: true, nas_session_images: 300 }, 1).uploadDone).toBe(true);
    expect(evidenceDone({ ...e, import_images_max: 0, upload_exists: true, upload_images: 900, nas_session_exists: true, nas_session_images: 0 }, 1).uploadDone).toBe(false);
    // No session on the NAS: the whole folder decides, as before.
    expect(evidenceDone({ ...e, upload_exists: true, upload_images: 300, nas_session_exists: false, nas_session_images: 0 }, 1).uploadDone).toBe(true);
    // Session to session: FINAL JPEGS and TEAMS beside the PHOTO IMPORT session do not raise the bar (Futures, 2026-11-30).
    const futures = { ...e, import_images_max: 307, session_images: 179, session_images_max: 179, upload_exists: true, upload_images: 312, nas_session_exists: true };
    expect(evidenceDone({ ...futures, nas_session_images: 179 }, 1).uploadDone).toBe(true);
    expect(evidenceDone({ ...futures, nas_session_images: 150 }, 1).uploadDone).toBe(false);
  });
});

describe("reports", () => {
  it("refuses paths and file names dressed as folder names", () => {
    const job = { id: "e2e00000-0000-4000-8000-0000000000b6", folder: "../etc" };
    expect(HelperReport.safeParse({ version: "1", photo_import_found: true, nas_mounted: false, jobs: [job] }).success).toBe(false);
    expect(HelperReport.safeParse({ version: "1", photo_import_found: true, nas_mounted: false, jobs: [{ ...job, folder: "26 Good" }] }).success).toBe(true);
  });
});

import { folderProblems, folderState, waitedLabel } from "@/lib/production/folder";
import { helperProblems as quietHelper } from "@/lib/today/health";

describe("is the job folder there yet", () => {
  const now = new Date("2026-12-04T19:40:00Z");
  const job = (more: Partial<{ status: string; production_started_at: string | null }> = {}) => ({
    id: "j", name: "Flyers Youth Hockey Club", status: "in_production", production_started_at: "2026-12-04T19:10:00Z", ...more,
  });
  const seen = (more: object = {}) => ({ import_exists: false, folder_created_at: null, upload_exists: null, import_done_at: null, upload_done_at: null, ...more });

  it("waits quietly for three checks, then calls the folder late", () => {
    expect(folderState(job({ production_started_at: "2026-12-04T19:33:00Z" }), undefined, now)).toEqual({ kind: "waiting", minutes: 7, late: false });
    expect(folderState(job(), undefined, now)).toEqual({ kind: "waiting", minutes: 30, late: true });
  });

  it("says made once the helper made it or saw it", () => {
    expect(folderState(job(), seen({ folder_created_at: "2026-12-04T19:15:00Z" }), now)).toEqual({ kind: "made" });
    expect(folderState(job(), seen({ import_exists: true }), now)).toEqual({ kind: "made" });
  });

  it("says nothing for a job not started from the board, not in production, or already on the NAS", () => {
    expect(folderState(job({ production_started_at: null }), undefined, now)).toBeNull();
    expect(folderState(job({ status: "at_lab" }), undefined, now)).toBeNull();
    expect(folderState(job(), seen({ upload_exists: true }), now)).toBeNull();
  });

  it("puts one line on Today and tells the admin when the helper is quiet with a job waiting", () => {
    expect(folderProblems([job()], new Map(), now)[0].text).toBe(
      "Flyers Youth Hockey Club has waited 30 minutes for a job folder. The helper on the production computer may have stopped.",
    );
    expect(folderProblems([job({ production_started_at: "2026-12-04T19:35:00Z" })], new Map(), now)).toEqual([]);
    expect(waitedLabel(185)).toBe("3 hours");
    const imac = [{ name: "iMac", lastSeenAt: "2026-12-04T05:56:00Z" }];
    expect(quietHelper(imac, now)).toEqual([]);
    expect(quietHelper(imac, now, { folderWaiting: true })[0].text).toBe(
      "The helper on iMac has not reported for 13 hours, and a job is waiting for its folder. Restart it on that computer.",
    );
    expect(quietHelper([{ name: "iMac", lastSeenAt: "2026-12-04T19:38:00Z", problem: "the last check was stopped after 4 minutes while counting images on the NAS in 26 X" }], now)[0].text).toContain("got stuck");
  });
});
